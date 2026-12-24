use axum::extract::{Form, Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use askama::Template;
use serde::Deserialize;

use crate::auth;
use crate::db::{self, Settings};
use crate::error::AppError;
use crate::models::{ArsipRow, Role};
use crate::routes::AppState;
use crate::routes::{sem_options, trim_field, SemOption};
use crate::services::options::load_options;
use crate::services::period::{
    format_jp_number, format_tanggal_indonesia, is_valid_tahun_ajaran, normalize_semester,
    parse_date, parse_semester, today_iso, today_local,
};
use crate::services::sk_blocks::{build_blocks, next_nomor_sk, SkBlock};
use crate::services::sk_pdf::{build_sk_pdf, SkPdfOptions};
use crate::services::storage::{draft_key, write_key};
use crate::web::{base_ctx, redirect_flash, render};

#[derive(Template)]
#[template(path = "cetak_sk.html")]
pub struct CetakSkTemplate {
    pub base: crate::web::BaseCtx,
    pub options_ta: Vec<String>,
    pub options_sem: Vec<SemOption>,
    pub tahun_ajaran: String,
    pub semester: String,
    pub nomor: String,
    pub tanggal: String,
    pub preview_count: usize,
    pub preview_guru_count: usize,
    pub preview_total_jp: String,
    pub preview_blocks: Vec<PreviewBlock>,
    pub preview_rows: Vec<PreviewRow>,
    pub ready_school: bool,
    pub ready_kepsek: bool,
    pub can_generate: bool,
    pub has_result: bool,
    pub result_id: String,
    pub result_nomor: String,
    pub auto_url: String,
    pub refresh_url: String,
}

#[derive(Clone, Debug)]
pub struct PreviewBlock {
    pub guru_id: String,
    pub nama_guru: String,
    pub nip: String,
    pub total_jp_mengajar: String,
    pub total_jp: String,
    pub row_count: usize,
    pub tugas_tambahan: String,
}

#[derive(Clone, Debug)]
pub struct PreviewRow {
    pub nama_guru: String,
    pub mapel: String,
    pub kelas: String,
    pub jp: i32,
    pub tugas_tambahan: String,
}

#[derive(Deserialize)]
pub struct CetakSkQuery {
    tahun_ajaran: Option<String>,
    semester: Option<String>,
    nomor: Option<String>,
    tanggal: Option<String>,
    generated: Option<String>,
}

#[derive(Deserialize)]
pub struct GenerateForm {
    nomor: Option<String>,
    tahun_ajaran: Option<String>,
    semester: Option<String>,
    tanggal: Option<String>,
}

pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<CetakSkQuery>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let settings = Settings::load(&state.pool).await?;
    let options = load_options(&state.pool, &settings).await?;
    let tahun_ajaran = query
        .tahun_ajaran
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| options.default_tahun_ajaran.clone());
    let semester = query
        .semester
        .map(|v| normalize_semester(&v))
        .unwrap_or_else(|| options.default_semester.clone());
    let sem_i16 = parse_semester(&semester);
    let today = today_local();
    let tanggal = query
        .tanggal
        .and_then(|v| parse_date(&v))
        .unwrap_or(today);
    let tanggal_iso = tanggal.format("%Y-%m-%d").to_string();

    let arsip = db::load_arsip_all(&state.pool).await?;
    let existing_numbers: Vec<String> = arsip.iter().map(|row| row.nomor_sk.clone()).collect();
    let nomor = query
        .nomor
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| next_nomor_sk(today, &existing_numbers));

    let gurus = db::list_guru(&state.pool).await?;
    let rows = db::load_penugasan(&state.pool, Some(&tahun_ajaran), Some(sem_i16), None).await?;
    let blocks = build_blocks(&rows, &gurus);
    let preview_total: f64 = rows.iter().map(|row| row.jp as f64).sum();

    let preview_blocks = blocks
        .iter()
        .take(6)
        .map(|block: &SkBlock| PreviewBlock {
            guru_id: block.guru_id.clone(),
            nama_guru: block.nama_guru.clone(),
            nip: block.nip.clone(),
            total_jp_mengajar: format_jp_number(block.total_jp_mengajar),
            total_jp: format_jp_number(block.total_jp),
            row_count: block.rows.len(),
            tugas_tambahan: block.tugas_tambahan_text.clone(),
        })
        .collect();

    let preview_rows = rows
        .iter()
        .take(6)
        .map(|row| PreviewRow {
            nama_guru: row.nama_guru.clone(),
            mapel: row.mapel.clone(),
            kelas: row.kelas.clone(),
            jp: row.jp,
            tugas_tambahan: row.tugas_tambahan.clone(),
        })
        .collect();

    let result_row: Option<ArsipRow> = match query.generated.as_deref() {
        Some(id) if !id.trim().is_empty() => db::find_arsip_by_id(&state.pool, id.trim()).await?,
        _ => None,
    };
    let (has_result, result_id, result_nomor) = match result_row {
        Some(row) => (true, row.id, row.nomor_sk),
        None => (false, String::new(), String::new()),
    };

    let ready_school = !settings.nama_sekolah.trim().is_empty();
    let ready_kepsek = !settings.nama_kepsek.trim().is_empty() && !settings.nip_kepsek.trim().is_empty();
    let can_generate = !rows.is_empty();
    let base = base_ctx(&user, "cetak-sk", "Cetak SK", &settings, &headers);
    let ta_enc = tahun_ajaran.replace('/', "%2F");
    let auto_url = format!("/cetak-sk?tahun_ajaran={ta_enc}&semester={semester}&tanggal={tanggal_iso}");
    let refresh_url = model_refresh_url(&ta_enc, &semester, &tanggal_iso);

    render(CetakSkTemplate {
        base,
        options_ta: options.tahun_ajaran,
        options_sem: sem_options(&options.default_semester, &semester),
        tahun_ajaran,
        semester,
        nomor,
        tanggal: tanggal_iso,
        preview_count: rows.len(),
        preview_guru_count: blocks.len(),
        preview_total_jp: format_jp_number(preview_total),
        preview_blocks,
        preview_rows,
        ready_school,
        ready_kepsek,
        can_generate,
        has_result,
        result_id,
        result_nomor,
        auto_url,
        refresh_url,
    })
}

fn model_refresh_url(ta_enc: &str, semester: &str, tanggal_iso: &str) -> String {
    format!("/cetak-sk?tahun_ajaran={ta_enc}&semester={semester}&tanggal={tanggal_iso}")
}

pub async fn generate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<GenerateForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let back = "/cetak-sk";
    let nomor = trim_field(form.nomor);
    let tahun_ajaran = trim_field(form.tahun_ajaran);
    let semester = normalize_semester(&form.semester.unwrap_or_default());
    let tanggal = parse_date(&trim_field(form.tanggal));

    if nomor.is_empty() {
        return Err(AppError::validation(back, "Nomor SK wajib diisi."));
    }
    if nomor.chars().count() > 80 {
        return Err(AppError::validation(back, "Nomor SK terlalu panjang."));
    }
    if !is_valid_tahun_ajaran(&tahun_ajaran) {
        return Err(AppError::validation(back, "Tahun ajaran tidak valid."));
    }
    let Some(tanggal) = tanggal else {
        return Err(AppError::validation(back, "Tanggal SK tidak valid."));
    };
    let sem_i16 = parse_semester(&semester);

    let rows = db::load_penugasan(&state.pool, Some(&tahun_ajaran), Some(sem_i16), None).await?;
    if rows.is_empty() {
        return Err(AppError::validation(
            back,
            format!("Belum ada data penugasan untuk {tahun_ajaran} semester {semester}."),
        ));
    }

    let existing = db::find_arsip(&state.pool, &nomor, &tahun_ajaran, sem_i16).await?;
    if let Some(row) = &existing {
        if row.status.eq_ignore_ascii_case("SIGNED") {
            return Err(AppError::validation(
                back,
                "Nomor SK ini sudah memiliki arsip bertanda tangan (SIGNED). Gunakan nomor lain.",
            ));
        }
    }

    let settings = Settings::load(&state.pool).await?;
    let gurus = db::list_guru(&state.pool).await?;
    let blocks = build_blocks(&rows, &gurus);
    let options = SkPdfOptions {
        nama_kepsek: settings.nama_kepsek.clone(),
        nip_kepsek: settings.nip_kepsek.clone(),
        tempat: settings.tempat_sk.clone(),
        tanggal_text: format_tanggal_indonesia(tanggal),
        tahun_ajaran: tahun_ajaran.clone(),
        semester: semester.clone(),
    };
    let pdf = build_sk_pdf(&blocks, &options);
    let key = draft_key(&nomor);
    write_key(&state.config.storage_dir, &key, &pdf)
        .await
        .map_err(|err| AppError::Internal(format!("Gagal menyimpan PDF SK: {err}")))?;

    let catatan_default = "Dibuat otomatis oleh generator SK.";
    let arsip_id = if let Some(row) = existing {
        sqlx::query(
            "UPDATE arsip_dso
             SET jenis = 'SK_KBM', tanggal_sk = $1, status = 'DRAFT', file_key = $2,
                 uploaded_by = $3, uploaded_at = now(),
                 catatan = CASE WHEN trim(catatan) = '' THEN $4 ELSE catatan END
             WHERE id = $5",
        )
        .bind(tanggal)
        .bind(&key)
        .bind(&user.email)
        .bind(catatan_default)
        .bind(&row.id)
        .execute(&state.pool)
        .await?;
        row.id
    } else {
        let id = db::next_arsip_id(&state.pool).await?;
        sqlx::query(
            "INSERT INTO arsip_dso
             (id, tahun_ajaran, semester, jenis, nomor_sk, tanggal_sk, status, file_key,
              signed_file_key, uploaded_by, uploaded_at, catatan)
             VALUES ($1, $2, $3, 'SK_KBM', $4, $5, 'DRAFT', $6, NULL, $7, now(), $8)",
        )
        .bind(&id)
        .bind(&tahun_ajaran)
        .bind(sem_i16)
        .bind(&nomor)
        .bind(tanggal)
        .bind(&key)
        .bind(&user.email)
        .bind(catatan_default)
        .execute(&state.pool)
        .await?;
        id
    };

    db::audit(
        &state.pool,
        &user.email,
        "GENERATE_SK",
        &format!("{nomor} · {tahun_ajaran} semester {semester}"),
    )
    .await?;

    let ta_enc = tahun_ajaran.replace('/', "%2F");
    Ok(redirect_flash(
        &format!("/cetak-sk?tahun_ajaran={ta_enc}&semester={semester}&tanggal={}&generated={arsip_id}", tanggal.format("%Y-%m-%d")),
        "success",
        "SK berhasil dibuat dan dicatat sebagai DRAFT di Arsip DSO.",
    ))
}
