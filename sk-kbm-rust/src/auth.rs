use std::time::Duration;

use argon2::password_hash::rand_core::OsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use axum::http::HeaderMap;
use chrono::Utc;
use rand::RngCore;
use sha2::{Digest, Sha256};
use sqlx::PgPool;

use crate::error::AppError;
use crate::models::{Role, SessionUser};
use crate::web::{get_cookie, hex_encode};

const SESSION_COOKIE: &str = "sk_kbm_session";

pub fn hash_password(plain: &str) -> Result<String, String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(plain.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|err| format!("Gagal meng-hash password: {err}"))
}

pub fn verify_password(plain: &str, stored_hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(stored_hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(plain.as_bytes(), &parsed)
        .is_ok()
}

pub fn generate_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex_encode(&bytes)
}

pub fn hash_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex_encode(&hasher.finalize())
}

pub async fn seed_admin(pool: &PgPool) -> Result<(), AppError> {
    let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users").fetch_one(pool).await?;
    if count.0 > 0 {
        return Ok(());
    }
    let password_default: Option<(String,)> = sqlx::query_as(
        "SELECT value FROM settings WHERE key = 'PASSWORD_DEFAULT' LIMIT 1",
    )
    .fetch_optional(pool)
    .await?;
    let password = password_default
        .map(|(value,)| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "admin123".to_string());
    let hash = hash_password(&password)
        .map_err(|err| AppError::Internal(err.to_string()))?;
    sqlx::query(
        "INSERT INTO users (email, nama, password_hash, role, guru_id, aktif)
         VALUES ('admin@sekolah.sch.id', 'Administrator Kurikulum', $1, 'ADMIN_KURIKULUM', NULL, true)
         ON CONFLICT (email) DO NOTHING",
    )
    .bind(hash)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn create_session(
    pool: &PgPool,
    email: &str,
    ttl_hours: i64,
) -> Result<String, AppError> {
    let token = generate_token();
    let token_hash = hash_token(&token);
    let ttl_secs = (ttl_hours.max(1) as u64) * 3600;
    let expires_at = Utc::now()
        + chrono::Duration::from_std(Duration::from_secs(ttl_secs))
            .unwrap_or_else(|_| chrono::Duration::hours(24));
    sqlx::query("DELETE FROM sessions WHERE expires_at <= now()")
        .execute(pool)
        .await?;
    sqlx::query(
        "INSERT INTO sessions (token_hash, user_email, expires_at) VALUES ($1, $2, $3)",
    )
    .bind(&token_hash)
    .bind(email)
    .bind(expires_at)
    .execute(pool)
    .await?;
    Ok(token)
}

pub async fn delete_session(pool: &PgPool, token: &str) -> Result<(), AppError> {
    let token_hash = hash_token(token);
    sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
        .bind(token_hash)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn current_session_token(headers: &HeaderMap) -> Option<String> {
    get_cookie(headers, SESSION_COOKIE).filter(|token| !token.is_empty())
}

pub async fn current_user(
    pool: &PgPool,
    headers: &HeaderMap,
) -> Result<Option<SessionUser>, AppError> {
    let Some(token) = current_session_token(headers).await else {
        return Ok(None);
    };
    let token_hash = hash_token(&token);
    let row: Option<(String, String, String, Option<String>)> = sqlx::query_as(
        "SELECT u.email, u.nama, u.role, u.guru_id
         FROM sessions s
         JOIN users u ON u.email = s.user_email
         WHERE s.token_hash = $1 AND s.expires_at > now() AND u.aktif = true
         LIMIT 1",
    )
    .bind(token_hash)
    .fetch_optional(pool)
    .await?;
    let Some((email, nama, role_text, guru_id)) = row else {
        return Ok(None);
    };
    let Some(role) = Role::from_db(&role_text) else {
        return Ok(None);
    };
    Ok(Some(SessionUser {
        email,
        nama: if nama.trim().is_empty() {
            role_text
        } else {
            nama
        },
        role,
        guru_id: guru_id.map(|g| g.trim().to_string()).filter(|g| !g.is_empty()),
    }))
}

pub async fn require_user(pool: &PgPool, headers: &HeaderMap) -> Result<SessionUser, AppError> {
    current_user(pool, headers).await?.ok_or(AppError::Unauthorized)
}

pub fn require_role(user: &SessionUser, roles: &[Role]) -> Result<(), AppError> {
    if user.role.can_access(roles) {
        Ok(())
    } else {
        Err(AppError::Forbidden(format!(
            "Peran Anda ({}) tidak memiliki akses ke halaman ini.",
            user.role_label()
        )))
    }
}
