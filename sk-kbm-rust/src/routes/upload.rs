use axum::extract::{Multipart, Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use askama::Template;
use serde::Deserialize;
use sqlx::PgPool;

use crate::auth;
use crate::db::{self, Settings};
use crate::error::AppError;
use crate::models::{jenis_label, status_label, ArsipRow, Role, JENIS_SK};
use crate::routes::AppState;
use crate::routes::{sem_options, SemOption};
use crate::services::period::{
    format_date_short, is_valid_tahun_ajaran, normalize_semester, parse_date, parse_semester,
    today_iso,
};
use crate::services::sk_blocks::next_nomor_sk;
use crate::services::storage::{signed_key, validate_upload, write_key};
use crate::web::{base_ctx, redirect_flash, render};

#[derive(Template)]
#[template(path = "upload_sk.html")]
pub struct UploadTemplate {
    pub base: crate::web::BaseCtx,
    pub options_ta: Vec<String>,
    pub options_sem: Vec<SemOption>,
    pub options_jenis: Vec<JenisOption>,
    pub drafts: Vec<DraftView>,
    pub has_drafts: bool,
    pub next_nomor: String,
    pub today: String,
    pub uploaded_by: String,
}

#[derive(Clone, Debug)]
pub struct JenisOption {
    pub value: String,
    pub label: String,
    pub selected: bool,
}

#[derive(Clone, Debug)]
pub struct DraftView {
    pub id: String,
    pub nomor_sk: String,
    pub tahun_ajaran: String,
    pub semester: String,
    pub jenis: String,
    pub jenis_label: String,
    pub tanggal_sk: String,
    pub tanggal_display: String,
    pub status: String,
    pub status_label: String,
    pub option_label: String,
}

#[derive(Deserialize)]
pub struct UploadQuery {
    _empty: Option<String>,
}

fn jenis_options(selected: &str) -> Vec<JenisOption> {
    let selected = if selected.is_empty() { "SK_KBM" } else { selected };
    JENIS_SK
        .iter()
        .map(|value| JenisOption {
            value: value.to_string(),
            label: jenis_label(value).to_string(),
            selected: *value == selected,
        })
        .collect()
}

pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(_query): Query<UploadQuery>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum, Role::TataUsaha])?;
    let settings = Settings::load(&state.pool).await?;
    let arsip = db::load_arsip_all(&state.pool).await?;

    let mut drafts_raw: Vec<ArsipRow> = arsip
        .iter()
        .filter(|row| {
            let unsigned = row
                .signed_file_key
                .as_deref()
                .map(|k| k.trim().is_empty())
                .unwrap_or(true);
            unsigned && (row.status == "DRAFT" || row.status == "APPROVED")
        })
        .cloned()
        .collect();
    drafts_raw.sort_by(|a, b| b.tanggal_sk.cmp(&a.tanggal_sk).then_with(|| b.uploaded_at.cmp(&a.uploaded_at)));
    let draft_views: Vec<DraftView> = drafts_raw
        .into_iter()
        .take(100)
        .map(|row| DraftView {
            id: row.id,
            nomor_sk: row.nomor_sk.clone(),
            tahun_ajaran: row.tahun_ajaran.clone(),
            semester: row.semester.to_string(),
            jenis: row.jenis.clone(),
            jenis_label: jenis_label(&row.jenis).to_string(),
            tanggal_sk: row.tanggal_sk.format("%Y-%m-%d").to_string(),
            tanggal_display: format_date_short(row.tanggal_sk),
            status: row.status.clone(),
            status_label: status_label(&row.status).to_string(),
            option_label: format!(
                "{} · {} · Sem {} · {}",
                row.nomor_sk,
                row.tahun_ajaran,
                row.semester,
                status_label(&row.status)
            ),
        })
        .collect();

    let (active_ta, _) = settings.active_period();
    let mut years = vec![active_ta];
    for row in &arsip {
        let ta = row.tahun_ajaran.trim();
        if !ta.is_empty() && !years.iter().any(|y| y == ta) {
            years.push(ta.to_string());
        }
    }
    years.sort();
    years.reverse();

    let existing_numbers: Vec<String> = arsip.iter().map(|row| row.nomor_sk.clone()).collect();
    let next_nomor = next_nomor_sk(crate::services::period::today_local(), &existing_numbers);
    let has_drafts = !draft_views.is_empty();
    let base = base_ctx(&user, "upload", "Upload SK", &settings, &headers);
    render(UploadTemplate {
        base,
        options_ta: years,
        options_sem: sem_options(&settings.semester_aktif, &settings.semester_aktif),
        options_jenis: jenis_options("SK_KBM"),
        drafts: draft_views,
        has_drafts,
        next_nomor,
        today: today_iso(),
        uploaded_by: user.email.clone(),
    })
}

pub async fn upload(
    State(state): State<AppState>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum, Role::TataUsaha])?;
    let back = "/upload";

    let mut nomor = String::new();
    let mut tahun_ajaran = String::new();
    let mut semester_raw = String::new();
    let mut jenis = String::new();
    let mut tanggal_raw = String::new();
    let mut catatan = String::new();
    let mut file_name: Option<String> = None;
    let mut content_type: Option<String> = None;
    let mut file_bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart.next_field().await? {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "nomor_sk" => nomor = field.text().await.unwrap_or_default(),
            "tahun_ajaran" => tahun_ajaran = field.text().await.unwrap_or_default(),
            "semester" => semester_raw = field.text().await.unwrap_or_default(),
            "jenis" => jenis = field.text().await.unwrap_or_default(),
            "tanggal_sk" => tanggal_raw = field.text().await.unwrap_or_default(),
            "catatan" => catatan = field.text().await.unwrap_or_default(),
            "file" => {
                file_name = field.file_name().map(str::to_string);
                content_type = field.content_type().map(str::to_string);
                file_bytes = Some(field.bytes().await?.to_vec());
            }
            _ => {
                let _ = field.bytes().await;
            }
        }
    }

    nomor = nomor.trim().to_string();
    tahun_ajaran = tahun_ajaran.trim().to_string();
    let semester = normalize_semester(&semester_raw);
    let jenis = if jenis.trim().is_empty() {
        "SK_KBM".to_string()
    } else {
        jenis.trim().to_ascii_uppercase()
    };
    catatan = catatan.trim().to_string();

    if nomor.is_empty() {
        return Err(AppError::validation(back, "Nomor SK wajib diisi."));
    }
    if nomor.chars().count() > 80 {
        return Err(AppError::validation(back, "Nomor SK terlalu panjang."));
    }
    if !is_valid_tahun_ajaran(&tahun_ajaran) {
        return Err(AppError::validation(back, "Tahun ajaran tidak valid."));
    }
    if !JENIS_SK.iter().any(|value| *value == jenis) {
        return Err(AppError::validation(back, "Jenis SK tidak valid."));
    }
    let Some(tanggal) = parse_date(&tanggal_raw) else {
        return Err(AppError::validation(
            back,
            "Tanggal SK wajib diisi dengan format yang benar.",
        ));
    };
    if catatan.chars().count() > 300 {
        return Err(AppError::validation(back, "Catatan maksimal 300 karakter."));
    }
    let Some(bytes) = file_bytes else {
        return Err(AppError::validation(
            back,
            "Pilih file PDF SK yang sudah ditandatangani.",
        ));
    };
    if let Err(message) = validate_upload(content_type.as_deref(), file_name.as_deref(), &bytes) {
        return Err(AppError::validation(back, message));
    }

    let sem_i16 = parse_semester(&semester);
    let existing = db::find_arsip(&state.pool, &nomor, &tahun_ajaran, sem_i16).await?;
    let key = signed_key(&nomor);
    write_key(&state.config.storage_dir, &key, &bytes)
        .await
        .map_err(|err| AppError::Internal(format!("Gagal menyimpan PDF signed: {err}")))?;

    let updated = if let Some(row) = existing {
        let merged_catatan = merge_catatan(&row.catatan, &catatan);
        sqlx::query(
            "UPDATE arsip_dso
             SET jenis = $1, tanggal_sk = $2, status = 'SIGNED', signed_file_key = $3,
                 uploaded_by = $4, uploaded_at = now(), catatan = $5
             WHERE id = $6",
        )
        .bind(&jenis)
        .bind(tanggal)
        .bind(&key)
        .bind(&user.email)
        .bind(&merged_catatan)
        .bind(&row.id)
        .execute(&state.pool)
        .await?;
        true
    } else {
        let id = db::next_arsip_id(&state.pool).await?;
        sqlx::query(
            "INSERT INTO arsip_dso
             (id, tahun_ajaran, semester, jenis, nomor_sk, tanggal_sk, status, file_key,
              signed_file_key, uploaded_by, uploaded_at, catatan)
             VALUES ($1, $2, $3, $4, $5, $6, 'SIGNED', NULL, $7, $8, now(), $9)",
        )
        .bind(&id)
        .bind(&tahun_ajaran)
        .bind(sem_i16)
        .bind(&jenis)
        .bind(&nomor)
        .bind(tanggal)
        .bind(&key)
        .bind(&user.email)
        .bind(&catatan)
        .execute(&state.pool)
        .await?;
        false
    };

    db::audit(
        &state.pool,
        &user.email,
        "UPLOAD_SIGNED",
        &format!("{nomor} · {tahun_ajaran} semester {semester}"),
    )
    .await?;

    let message = if updated {
        "PDF bertanda tangan diunggah. Arsip status berubah menjadi SIGNED."
    } else {
        "PDF bertanda tangan diunggah dan arsip baru dibuat dengan status SIGNED."
    };
    Ok(redirect_flash("/arsip", "success", message))
}

fn merge_catatan(existing: &str, new_note: &str) -> String {
    let existing = existing.trim();
    let new_note = new_note.trim();
    if new_note.is_empty() || existing == new_note {
        return existing.to_string();
    }
    if existing.is_empty() {
        new_note.to_string()
    } else {
        format!("{existing} | {new_note}")
    }
}

async fn _unused(_pool: &PgPool) {}
