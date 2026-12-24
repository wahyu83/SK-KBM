use askama::Template;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::response::Html;

use crate::web::redirect_flash;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Sesi Anda sudah berakhir. Muat ulang halaman lalu masuk kembali.")]
    Unauthorized,
    #[error("{0}")]
    Forbidden(String),
    #[error("{0}")]
    NotFound(String),
    #[error("{message}")]
    Validation { back: String, message: String },
    #[error("{0}")]
    Internal(String),
}

impl AppError {
    pub fn validation(back: impl Into<String>, message: impl Into<String>) -> Self {
        Self::Validation {
            back: back.into(),
            message: message.into(),
        }
    }
}

impl From<sqlx::Error> for AppError {
    fn from(err: sqlx::Error) -> Self {
        Self::Internal(format!("Kesalahan database: {err}"))
    }
}

impl From<askama::Error> for AppError {
    fn from(err: askama::Error) -> Self {
        Self::Internal(format!("Kesalahan template: {err}"))
    }
}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        Self::Internal(format!("Kesalahan berkas: {err}"))
    }
}

impl From<axum::extract::multipart::MultipartError> for AppError {
    fn from(err: axum::extract::multipart::MultipartError) -> Self {
        Self::validation("/upload", format!("Gagal membaca unggahan: {err}"))
    }
}

#[derive(Template)]
#[template(path = "denied.html")]
struct DeniedTemplate {
    heading: String,
    message: String,
    home_href: String,
}

fn denied_response(status: StatusCode, heading: &str, message: String) -> Response {
    match (DeniedTemplate {
        heading: heading.to_string(),
        message,
        home_href: "/".to_string(),
    })
    .render()
    {
        Ok(html) => (status, Html(html)).into_response(),
        Err(_) => (status, Html("Akses ditolak".to_string())).into_response(),
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        match self {
            AppError::Unauthorized => crate::web::redirect("/login").into_response(),
            AppError::Forbidden(message) => {
                denied_response(StatusCode::FORBIDDEN, "Akses ditolak", message)
            }
            AppError::NotFound(message) => {
                denied_response(StatusCode::NOT_FOUND, "Halaman tidak ditemukan", message)
            }
            AppError::Validation { back, message } => {
                redirect_flash(&back, "danger", &message).into_response()
            }
            AppError::Internal(message) => {
                eprintln!("[SK-KBM] internal error: {message}");
                denied_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Terjadi kesalahan",
                    "Permintaan tidak dapat diproses saat ini. Silakan coba lagi.".to_string(),
                )
            }
        }
    }
}
