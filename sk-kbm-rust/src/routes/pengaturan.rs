use axum::extract::{Form, State};
use axum::http::HeaderMap;
use axum::response::Response;
use askama::Template;
use serde::Deserialize;

use crate::auth;
use crate::db::{self, Settings};
use crate::error::AppError;
use crate::models::Role;
use crate::routes::AppState;
use crate::routes::{sem_options, SemOption};
use crate::services::period::{is_valid_tahun_ajaran, normalize_semester};
use crate::web::{base_ctx, redirect_flash, render};

#[derive(Template)]
#[template(path = "pengaturan.html")]
pub struct PengaturanTemplate {
    pub base: crate::web::BaseCtx,
    pub nama_sekolah: String,
    pub nama_kepsek: String,
    pub nip_kepsek: String,
    pub tempat_sk: String,
    pub tahun_ajaran_aktif: String,
    pub semester_aktif: String,
    pub options_sem: Vec<SemOption>,
    pub password_default: String,
}

#[derive(Deserialize)]
pub struct SettingsForm {
    nama_sekolah: Option<String>,
    nama_kepsek: Option<String>,
    nip_kepsek: Option<String>,
    tempat_sk: Option<String>,
    tahun_ajaran_aktif: Option<String>,
    semester_aktif: Option<String>,
    password_default: Option<String>,
}

pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let settings = Settings::load(&state.pool).await?;
    let base = base_ctx(&user, "pengaturan", "Pengaturan", &settings, &headers);
    render(PengaturanTemplate {
        base,
        options_sem: sem_options(&settings.semester_aktif, &settings.semester_aktif),
        nama_sekolah: settings.nama_sekolah,
        nama_kepsek: settings.nama_kepsek,
        nip_kepsek: settings.nip_kepsek,
        tempat_sk: settings.tempat_sk,
        tahun_ajaran_aktif: settings.tahun_ajaran_aktif,
        semester_aktif: settings.semester_aktif,
        password_default: settings.password_default,
    })
}

pub async fn save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<SettingsForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let back = "/pengaturan";

    let nama_sekolah = form.nama_sekolah.unwrap_or_default().trim().to_string();
    let nama_kepsek = form.nama_kepsek.unwrap_or_default().trim().to_string();
    let nip_kepsek = form.nip_kepsek.unwrap_or_default().trim().to_string();
    let tempat_sk = form.tempat_sk.unwrap_or_default().trim().to_string();
    let tahun_ajaran_aktif = form.tahun_ajaran_aktif.unwrap_or_default().trim().to_string();
    let semester_aktif = normalize_semester(&form.semester_aktif.unwrap_or_default());
    let password_default = form.password_default.unwrap_or_default().trim().to_string();

    if nama_sekolah.is_empty() {
        return Err(AppError::validation(back, "Nama sekolah wajib diisi."));
    }
    if !tahun_ajaran_aktif.is_empty() && !is_valid_tahun_ajaran(&tahun_ajaran_aktif) {
        return Err(AppError::validation(
            back,
            "Tahun ajaran aktif harus berformat 2026/2027 atau dikosongkan.",
        ));
    }
    if password_default.is_empty() {
        return Err(AppError::validation(back, "Password default tidak boleh kosong."));
    }

    let old = Settings::load(&state.pool).await?;
    let values = [
        ("NAMA_SEKOLAH", nama_sekolah.as_str(), old.nama_sekolah.as_str()),
        ("NAMA_KEPSEK", nama_kepsek.as_str(), old.nama_kepsek.as_str()),
        ("NIP_KEPSEK", nip_kepsek.as_str(), old.nip_kepsek.as_str()),
        ("TEMPAT_SK", tempat_sk.as_str(), old.tempat_sk.as_str()),
        (
            "TAHUN_AJARAN_AKTIF",
            tahun_ajaran_aktif.as_str(),
            old.tahun_ajaran_aktif.as_str(),
        ),
        ("SEMESTER_AKTIF", semester_aktif.as_str(), old.semester_aktif.as_str()),
        ("PASSWORD_DEFAULT", password_default.as_str(), old.password_default.as_str()),
    ];
    let mut changed = Vec::new();
    for (key, value, previous) in values {
        if value != previous {
            db::save_setting(&state.pool, key, value).await?;
            changed.push(key.to_string());
        }
    }
    if !changed.is_empty() {
        db::audit(
            &state.pool,
            &user.email,
            "UBAH_PENGATURAN",
            &changed.join(", "),
        )
        .await?;
    }
    let message = if changed.is_empty() {
        "Tidak ada perubahan pengaturan."
    } else {
        "Pengaturan disimpan."
    };
    Ok(redirect_flash(back, "success", message))
}
