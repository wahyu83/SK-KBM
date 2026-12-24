use axum::extract::{Form, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use askama::Template;
use serde::Deserialize;

use crate::auth;
use crate::db::{self, Settings};
use crate::error::AppError;
use crate::models::Role;
use crate::routes::AppState;
use crate::web::{append_set_cookie, clear_session_cookie, redirect, session_cookie};

#[derive(Template)]
#[template(path = "login.html")]
struct LoginTemplate {
    school_name: String,
    email: String,
    error: String,
    has_error: bool,
}

#[derive(Deserialize)]
pub struct LoginForm {
    email: Option<String>,
    password: Option<String>,
}

pub async fn login_get(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    if let Some(user) = auth::current_user(&state.pool, &headers).await? {
        return Ok(redirect(user.role.home_path()));
    }
    let settings = Settings::load(&state.pool).await?;
    render_login(&state, settings.nama_sekolah, String::new(), String::new(), false)
}

pub async fn login_post(
    State(state): State<AppState>,
    Form(form): Form<LoginForm>,
) -> Result<Response, AppError> {
    let settings = Settings::load(&state.pool).await?;
    let school_name = settings.nama_sekolah.clone();
    let email_input = form.email.unwrap_or_default().trim().to_lowercase();
    let password = form.password.unwrap_or_default();
    if email_input.is_empty() || password.is_empty() {
        return render_login(
            &state,
            school_name,
            email_input,
            "Email dan password wajib diisi.".to_string(),
            true,
        );
    }

    let user = db::find_user_by_email(&state.pool, &email_input).await?;
    let Some(user) = user else {
        db::audit(
            &state.pool,
            &email_input,
            "LOGIN_GAGAL",
            "Akun tidak ditemukan atau tidak aktif",
        )
        .await?;
        return render_login(
            &state,
            school_name,
            email_input,
            "Email atau password salah, atau akun tidak aktif.".to_string(),
            true,
        );
    };
    if !user.aktif {
        db::audit(
            &state.pool,
            &email_input,
            "LOGIN_GAGAL",
            "Akun tidak ditemukan atau tidak aktif",
        )
        .await?;
        return render_login(
            &state,
            school_name,
            email_input,
            "Email atau password salah, atau akun tidak aktif.".to_string(),
            true,
        );
    }
    if !auth::verify_password(&password, &user.password_hash) {
        db::audit(&state.pool, &email_input, "LOGIN_GAGAL", "Password tidak sesuai").await?;
        return render_login(
            &state,
            school_name,
            email_input,
            "Email atau password salah, atau akun tidak aktif.".to_string(),
            true,
        );
    }
    let Some(role) = Role::from_db(&user.role) else {
        return render_login(
            &state,
            school_name,
            email_input,
            "Role akun belum diatur dengan benar. Hubungi Admin Kurikulum.".to_string(),
            true,
        );
    };

    let token = auth::create_session(&state.pool, &user.email, state.config.session_ttl_hours).await?;
    db::audit(&state.pool, &user.email, "LOGIN", "Masuk ke aplikasi").await?;
    let mut response = redirect(role.home_path());
    append_set_cookie(
        &mut response,
        &session_cookie(
            &token,
            state.config.session_ttl_hours * 3600,
            state.config.cookie_secure,
        ),
    );
    Ok(response)
}

fn render_login(
    state: &AppState,
    school_name: String,
    email: String,
    error: String,
    has_error: bool,
) -> Result<Response, AppError> {
    let _ = state;
    let template = LoginTemplate {
        school_name,
        email,
        error,
        has_error,
    };
    Ok(Html(template.render()?).into_response())
}

pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    if let Some(user) = auth::current_user(&state.pool, &headers).await? {
        db::audit(&state.pool, &user.email, "LOGOUT", "Keluar dari aplikasi").await?;
    }
    if let Some(token) = auth::current_session_token(&headers).await {
        auth::delete_session(&state.pool, &token).await?;
    }
    let mut response = redirect("/login");
    append_set_cookie(&mut response, &clear_session_cookie(state.config.cookie_secure));
    Ok(response)
}

pub async fn home(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    Ok(redirect(user.role.home_path()))
}

pub async fn healthz(State(state): State<AppState>) -> Response {
    match sqlx::query("SELECT 1").execute(&state.pool).await {
        Ok(_) => (StatusCode::OK, "ok").into_response(),
        Err(err) => (
            StatusCode::SERVICE_UNAVAILABLE,
            format!("database error: {err}"),
        )
            .into_response(),
    }
}
