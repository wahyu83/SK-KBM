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
use crate::web::{base_ctx, redirect_flash, render};

#[derive(Template)]
#[template(path = "ubah_password.html")]
pub struct PasswordTemplate {
    pub base: crate::web::BaseCtx,
    pub me_nama: String,
    pub me_email: String,
    pub me_role_label: String,
    pub me_initials: String,
    pub is_admin: bool,
    pub users: Vec<PasswordUser>,
    pub self_email: String,
    pub hash_note: String,
}

#[derive(Clone, Debug)]
pub struct PasswordUser {
    pub email: String,
    pub label: String,
    pub selected: bool,
}

#[derive(Deserialize)]
pub struct PasswordForm {
    email_target: Option<String>,
    password_lama: Option<String>,
    password_baru: Option<String>,
    konfirmasi: Option<String>,
}

pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    let settings = Settings::load(&state.pool).await?;
    let is_admin = user.role == Role::AdminKurikulum;
    let mut users = Vec::new();
    if is_admin {
        let rows = db::list_users(&state.pool).await?;
        for row in rows {
            let role_label = Role::from_db(&row.role)
                .map(|r| r.label().to_string())
                .unwrap_or_else(|| row.role.clone());
            let is_self = row.email.eq_ignore_ascii_case(&user.email);
            let inactive = if row.aktif { "" } else { " · Nonaktif" };
            let suffix = if is_self { " — Anda" } else { "" };
            let display_name = if row.nama.trim().is_empty() {
                row.email.clone()
            } else {
                row.nama.clone()
            };
            users.push(PasswordUser {
                label: format!(
                    "{} · {} ({}{}){}",
                    display_name, row.email, role_label, inactive, suffix
                ),
                email: row.email,
                selected: is_self,
            });
        }
    }
    let base = base_ctx(&user, "ubah-password", "Ubah Password", &settings, &headers);
    render(PasswordTemplate {
        base,
        me_nama: user.nama.clone(),
        me_email: user.email.clone(),
        me_role_label: user.role_label().to_string(),
        me_initials: user.initials(),
        is_admin,
        users,
        self_email: user.email.clone(),
        hash_note: "Password disimpan sebagai hash Argon2id di database PostgreSQL. Admin Kurikulum dapat mengubah password pengguna lain melalui halaman ini."
            .to_string(),
    })
}

pub async fn save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<PasswordForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    let back = "/ubah-password";
    let target = form
        .email_target
        .unwrap_or_default()
        .trim()
        .to_lowercase();
    let target = if target.is_empty() {
        user.email.to_lowercase()
    } else {
        target
    };
    let is_self = target == user.email.to_lowercase();
    if !is_self && user.role != Role::AdminKurikulum {
        return Err(AppError::validation(
            back,
            "Hanya Admin Kurikulum yang dapat mengubah password pengguna lain.",
        ));
    }
    let password_baru = form.password_baru.unwrap_or_default();
    let konfirmasi = form.konfirmasi.unwrap_or_default();
    let password_lama = form.password_lama.unwrap_or_default();
    if password_baru.chars().count() < 6 {
        return Err(AppError::validation(back, "Password baru minimal 6 karakter."));
    }
    if password_baru != konfirmasi {
        return Err(AppError::validation(back, "Konfirmasi password tidak sama."));
    }
    let Some(target_user) = db::find_user_by_email(&state.pool, &target).await? else {
        return Err(AppError::validation(back, "Pengguna tidak ditemukan."));
    };
    if is_self {
        if password_lama.is_empty() {
            return Err(AppError::validation(
                back,
                "Masukkan password saat ini untuk konfirmasi.",
            ));
        }
        if !auth::verify_password(&password_lama, &target_user.password_hash) {
            return Err(AppError::validation(back, "Password saat ini tidak sesuai."));
        }
    }
    let hash = auth::hash_password(&password_baru)
        .map_err(|err| AppError::Internal(err.to_string()))?;
    sqlx::query(
        "UPDATE users SET password_hash = $1, updated_at = now() WHERE lower(email) = lower($2)",
    )
    .bind(hash)
    .bind(&target_user.email)
    .execute(&state.pool)
    .await?;
    let detail = format!(
        "{} {}",
        target_user.email,
        if is_self { "(sendiri)" } else { "(oleh admin)" }
    );
    db::audit(&state.pool, &user.email, "UBAH_PASSWORD", &detail).await?;
    Ok(redirect_flash(back, "success", "Password berhasil diperbarui."))
}
