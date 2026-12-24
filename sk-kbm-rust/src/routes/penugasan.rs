use std::collections::HashSet;

use axum::body::Bytes;
use axum::extract::{Form, Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use askama::Template;
use serde::Deserialize;

use crate::auth;
use crate::db::{self, Settings};
use crate::error::AppError;
use crate::models::{PenugasanRow, Role};
use crate::routes::AppState;
use crate::routes::{sem_options, trim_field, SemOption};
use crate::services::options::{ensure_referensi, load_options, PenugasanOptions};
use crate::services::period::{
    format_jp_number, is_valid_tahun_ajaran, next_id_from, normalize_semester, parse_semester,
};
use crate::web::{base_ctx, redirect_flash, render};

#[derive(Template)]
#[template(path = "penugasan.html")]
pub struct PenugasanTemplate {
    pub base: crate::web::BaseCtx,
    pub rows: Vec<PenugasanRow>,
    pub options: PenugasanOptions,
    pub tahun_ajaran: String,
    pub semester: String,
    pub query: String,
    pub options_sem: Vec<SemOption>,
    pub total_baris: usize,
    pub total_jp: String,
    pub no_active_guru: bool,
}

#[derive(Deserialize)]
pub struct PenugasanQuery {
    tahun_ajaran: Option<String>,
    semester: Option<String>,
    query: Option<String>,
}

#[derive(Deserialize)]
pub struct PenugasanForm {
    mode: Option<String>,
    id: Option<String>,
    guru_id: Option<String>,
    mapel: Option<String>,
    kelas: Option<String>,
    jp: Option<String>,
    tugas_tambahan: Option<String>,
    tahun_ajaran: Option<String>,
    semester: Option<String>,
    catatan: Option<String>,
}

#[derive(Deserialize)]
pub struct PenugasanDeleteForm {
    id: Option<String>,
}

fn period_url(tahun_ajaran: &str, semester: &str) -> String {
    format!(
        "/penugasan?tahun_ajaran={}&semester={}",
        tahun_ajaran.replace('/', "%2F"),
        semester
    )
}

pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(filter): Query<PenugasanQuery>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let settings = Settings::load(&state.pool).await?;
    let options = load_options(&state.pool, &settings).await?;
    let tahun_ajaran = filter
        .tahun_ajaran
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| options.default_tahun_ajaran.clone());
    let semester = filter
        .semester
        .map(|v| normalize_semester(&v))
        .unwrap_or_else(|| options.default_semester.clone());
    let query = filter.query.unwrap_or_default().trim().to_string();
    let rows = db::load_penugasan(
        &state.pool,
        Some(&tahun_ajaran),
        Some(parse_semester(&semester)),
        Some(&query),
    )
    .await?;
    let total_jp: f64 = rows.iter().map(|row| row.jp as f64).sum();
    let no_active_guru = options.guru.is_empty();
    let base = base_ctx(&user, "penugasan", "Data Penugasan", &settings, &headers);
    render(PenugasanTemplate {
        base,
        total_baris: rows.len(),
        rows,
        options_sem: sem_options(&options.default_semester, &semester),
        options,
        tahun_ajaran,
        semester,
        query,
        total_jp: format_jp_number(total_jp),
        no_active_guru,
    })
}

pub async fn save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<PenugasanForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let back = "/penugasan";
    let is_edit = form.mode.unwrap_or_default().trim() == "edit";
    let guru_id = trim_field(form.guru_id).to_uppercase();
    let mapel = trim_field(form.mapel);
    let kelas = trim_field(form.kelas);
    let jp_raw = trim_field(form.jp);
    let tugas_tambahan = trim_field(form.tugas_tambahan);
    let tahun_ajaran = trim_field(form.tahun_ajaran);
    let semester = normalize_semester(&form.semester.unwrap_or_default());
    let catatan = trim_field(form.catatan);

    if guru_id.is_empty() {
        return Err(AppError::validation(back, "Pilih guru terlebih dahulu."));
    }
    if mapel.is_empty() {
        return Err(AppError::validation(back, "Mata pelajaran wajib diisi."));
    }
    if kelas.is_empty() {
        return Err(AppError::validation(back, "Kelas wajib diisi."));
    }
    let jp: i32 = jp_raw
        .parse()
        .ok()
        .filter(|v| (1..=40).contains(v))
        .ok_or_else(|| AppError::validation(back, "Jumlah JP harus angka bulat 1 sampai 40."))?;
    if !is_valid_tahun_ajaran(&tahun_ajaran) {
        return Err(AppError::validation(
            back,
            "Tahun ajaran harus berformat 2026/2027 dan tahun kedua berurutan.",
        ));
    }
    if catatan.chars().count() > 300 {
        return Err(AppError::validation(back, "Catatan maksimal 300 karakter."));
    }

    let guru: Option<(String, String, bool)> = sqlx::query_as(
        "SELECT guru_id, nama, aktif FROM guru WHERE upper(guru_id) = upper($1) LIMIT 1",
    )
    .bind(&guru_id)
    .fetch_optional(&state.pool)
    .await?;
    let Some((guru_id, guru_nama, aktif)) = guru else {
        return Err(AppError::validation(back, "Guru tidak ditemukan di data Guru."));
    };
    if !aktif {
        return Err(AppError::validation(back, "Guru tersebut sedang tidak aktif."));
    }

    ensure_referensi(&state.pool, "mapel", &mapel).await?;
    ensure_referensi(&state.pool, "kelas", &kelas).await?;

    let sem_i16 = parse_semester(&semester);
    let detail = format!("{guru_nama} · {mapel} · {kelas} · {jp} JP");
    let redirect_path = period_url(&tahun_ajaran, &semester);

    if !is_edit {
        let id = db::next_penugasan_id(&state.pool).await?;
        sqlx::query(
            "INSERT INTO penugasan
             (id, guru_id, mapel, kelas, jp, tugas_tambahan, tahun_ajaran, semester, catatan)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        )
        .bind(&id)
        .bind(&guru_id)
        .bind(&mapel)
        .bind(&kelas)
        .bind(jp)
        .bind(&tugas_tambahan)
        .bind(&tahun_ajaran)
        .bind(sem_i16)
        .bind(&catatan)
        .execute(&state.pool)
        .await?;
        db::audit(&state.pool, &user.email, "TAMBAH_PENUGASAN", &detail).await?;
        return Ok(redirect_flash(&redirect_path, "success", "Penugasan ditambahkan."));
    }

    let id = trim_field(form.id);
    if id.is_empty() {
        return Err(AppError::validation(back, "Baris penugasan tidak ditemukan."));
    }
    let exists: Option<(String,)> =
        sqlx::query_as("SELECT id FROM penugasan WHERE id = $1 LIMIT 1")
            .bind(&id)
            .fetch_optional(&state.pool)
            .await?;
    if exists.is_none() {
        return Err(AppError::validation(back, "Baris penugasan tidak ditemukan."));
    }
    sqlx::query(
        "UPDATE penugasan
         SET guru_id = $1, mapel = $2, kelas = $3, jp = $4, tugas_tambahan = $5,
             tahun_ajaran = $6, semester = $7, catatan = $8, updated_at = now()
         WHERE id = $9",
    )
    .bind(&guru_id)
    .bind(&mapel)
    .bind(&kelas)
    .bind(jp)
    .bind(&tugas_tambahan)
    .bind(&tahun_ajaran)
    .bind(sem_i16)
    .bind(&catatan)
    .bind(&id)
    .execute(&state.pool)
    .await?;
    db::audit(&state.pool, &user.email, "UBAH_PENUGASAN", &detail).await?;
    Ok(redirect_flash(&redirect_path, "success", "Penugasan diperbarui."))
}

pub async fn delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<PenugasanDeleteForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let back = "/penugasan";
    let id = trim_field(form.id);
    if id.is_empty() {
        return Err(AppError::validation(back, "ID penugasan tidak valid."));
    }
    let row: Option<(String, String, String, String, i16)> = sqlx::query_as(
        "SELECT g.nama, p.mapel, p.kelas, p.tahun_ajaran, p.semester
         FROM penugasan p JOIN guru g ON g.guru_id = p.guru_id
         WHERE p.id = $1 LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?;
    let Some((nama_guru, mapel, kelas, tahun_ajaran, semester)) = row else {
        return Err(AppError::validation(back, "Baris penugasan tidak ditemukan."));
    };
    sqlx::query("DELETE FROM penugasan WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    db::audit(
        &state.pool,
        &user.email,
        "HAPUS_PENUGASAN",
        &format!("{nama_guru} · {mapel} · {kelas}"),
    )
    .await?;
    let redirect_path = period_url(&tahun_ajaran, &semester.to_string());
    Ok(redirect_flash(&redirect_path, "success", "Baris penugasan dihapus."))
}

pub async fn bulk_save(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let back = "/penugasan";

    let mut guru_raw = String::new();
    let mut mapel = String::new();
    let mut jp_raw = String::new();
    let mut tahun_ajaran = String::new();
    let mut semester_raw = String::new();
    let mut catatan = String::new();
    let mut kelas_values: Vec<String> = Vec::new();
    for (key, value) in form_urlencoded::parse(&body) {
        let text = value.trim().to_string();
        match key.as_ref() {
            "guru_id" => guru_raw = text,
            "mapel" => mapel = text,
            "jp" => jp_raw = text,
            "tahun_ajaran" => tahun_ajaran = text,
            "semester" => semester_raw = text,
            "catatan" => catatan = text,
            "kelas" | "kelas_baru" => {
                if !text.is_empty() {
                    kelas_values.push(text);
                }
            }
            _ => {}
        }
    }
    let guru_id = guru_raw.to_uppercase();
    let semester = normalize_semester(&semester_raw);

    if guru_id.is_empty() {
        return Err(AppError::validation(back, "Pilih guru terlebih dahulu."));
    }
    if mapel.is_empty() {
        return Err(AppError::validation(back, "Mata pelajaran wajib diisi."));
    }
    if mapel.chars().count() > 80 {
        return Err(AppError::validation(back, "Mata pelajaran maksimal 80 karakter."));
    }
    let jp: i32 = jp_raw
        .parse()
        .ok()
        .filter(|v| (1..=40).contains(v))
        .ok_or_else(|| AppError::validation(back, "Jumlah JP harus angka bulat 1 sampai 40."))?;
    if !is_valid_tahun_ajaran(&tahun_ajaran) {
        return Err(AppError::validation(
            back,
            "Tahun ajaran harus berformat 2026/2027 dan tahun kedua berurutan.",
        ));
    }
    if catatan.chars().count() > 300 {
        return Err(AppError::validation(back, "Catatan maksimal 300 karakter."));
    }

    let mut kelas_list: Vec<String> = Vec::new();
    let mut seen_kelas: HashSet<String> = HashSet::new();
    for raw in &kelas_values {
        for part in raw.split(|ch: char| ch == '\n' || ch == '\r' || ch == ',' || ch == ';') {
            let name = part.trim();
            if name.is_empty() {
                continue;
            }
            if name.chars().count() > 60 {
                return Err(AppError::validation(
                    back,
                    format!("Nama kelas \"{name}\" maksimal 60 karakter."),
                ));
            }
            if seen_kelas.insert(name.to_lowercase()) {
                kelas_list.push(name.to_string());
            }
        }
    }
    if kelas_list.is_empty() {
        return Err(AppError::validation(back, "Pilih minimal satu kelas."));
    }
    if kelas_list.len() > 100 {
        return Err(AppError::validation(back, "Maksimal 100 kelas dalam satu input massal."));
    }

    let guru: Option<(String, String, bool)> = sqlx::query_as(
        "SELECT guru_id, nama, aktif FROM guru WHERE upper(guru_id) = upper($1) LIMIT 1",
    )
    .bind(&guru_id)
    .fetch_optional(&state.pool)
    .await?;
    let Some((guru_id, guru_nama, aktif)) = guru else {
        return Err(AppError::validation(back, "Guru tidak ditemukan di data Guru."));
    };
    if !aktif {
        return Err(AppError::validation(back, "Guru tersebut sedang tidak aktif."));
    }

    ensure_referensi(&state.pool, "mapel", &mapel).await?;
    for kelas in &kelas_list {
        ensure_referensi(&state.pool, "kelas", kelas).await?;
    }

    let sem_i16 = parse_semester(&semester);
    let redirect_path = period_url(&tahun_ajaran, &semester);

    let existing_rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT lower(mapel), lower(kelas) FROM penugasan
         WHERE guru_id = $1 AND tahun_ajaran = $2 AND semester = $3",
    )
    .bind(&guru_id)
    .bind(&tahun_ajaran)
    .bind(sem_i16)
    .fetch_all(&state.pool)
    .await?;
    let mut existing_set: HashSet<(String, String)> = existing_rows.into_iter().collect();
    let mapel_key = mapel.to_lowercase();
    let mut to_add: Vec<String> = Vec::new();
    let mut skipped = 0usize;
    for kelas in kelas_list {
        let key = (mapel_key.clone(), kelas.to_lowercase());
        if existing_set.contains(&key) {
            skipped += 1;
            continue;
        }
        existing_set.insert(key);
        to_add.push(kelas);
    }

    if to_add.is_empty() {
        return Ok(redirect_flash(
            &redirect_path,
            "info",
            &format!(
                "Semua kelas yang dipilih sudah memiliki penugasan {mapel} ({jp} JP) untuk {guru_nama}."
            ),
        ));
    }

    let mut ids = db::list_all_ids(&state.pool, "penugasan", "id").await?;
    let mut tx = state.pool.begin().await?;
    for kelas in &to_add {
        let id = next_id_from(&ids, "PG", 4);
        ids.push(id.clone());
        sqlx::query(
            "INSERT INTO penugasan
             (id, guru_id, mapel, kelas, jp, tugas_tambahan, tahun_ajaran, semester, catatan)
             VALUES ($1, $2, $3, $4, $5, '', $6, $7, $8)",
        )
        .bind(&id)
        .bind(&guru_id)
        .bind(&mapel)
        .bind(kelas)
        .bind(jp)
        .bind(&tahun_ajaran)
        .bind(sem_i16)
        .bind(&catatan)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;

    let added = to_add.len();
    db::audit(
        &state.pool,
        &user.email,
        "TAMBAH_PENUGASAN_MASSAL",
        &format!("{guru_nama} · {mapel} · {jp} JP · {}", to_add.join(", ")),
    )
    .await?;

    let mut message = format!(
        "{added} penugasan ditambahkan untuk {guru_nama} · {mapel} ({jp} JP per kelas)."
    );
    if skipped > 0 {
        message.push_str(&format!(" {skipped} kelas dilewati karena sudah ada."));
    }
    Ok(redirect_flash(&redirect_path, "success", &message))
}
