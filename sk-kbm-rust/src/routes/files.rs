use std::io::ErrorKind;

use axum::extract::{Path, Query, State};
use axum::http::header::{CONTENT_DISPOSITION, CONTENT_TYPE};
use axum::http::{HeaderMap, HeaderValue};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;

use crate::auth;
use crate::db;
use crate::error::AppError;
use crate::models::Role;
use crate::routes::AppState;
use crate::services::period::safe_file_name;
use crate::services::storage::read_key;

#[derive(Deserialize)]
pub struct FileQuery {
    download: Option<String>,
}

pub async fn serve(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, kind)): Path<(String, String)>,
    Query(query): Query<FileQuery>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    let Some(row) = db::find_arsip_by_id(&state.pool, &id).await? else {
        return Err(AppError::NotFound("Arsip tidak ditemukan.".to_string()));
    };
    let kind = kind.to_ascii_lowercase();
    if user.role == Role::Guru && kind != "signed" && kind != "final" {
        return Err(AppError::Forbidden(
            "Anda tidak memiliki akses untuk mengunduh berkas ini.".to_string(),
        ));
    }
    let key = match kind.as_str() {
        "final" => {
            if user.role == Role::Guru {
                row.signed_file_key
                    .as_deref()
                    .filter(|key| !key.is_empty())
                    .map(str::to_string)
            } else {
                row.final_key().map(str::to_string)
            }
        }
        "draft" => row.file_key.as_deref().filter(|key| !key.is_empty()).map(str::to_string),
        "signed" => row
            .signed_file_key
            .as_deref()
            .filter(|key| !key.is_empty())
            .map(str::to_string),
        _ => return Err(AppError::NotFound("Jenis berkas tidak dikenal.".to_string())),
    };
    let Some(key) = key else {
        return Err(AppError::NotFound("Berkas PDF tidak tersedia untuk arsip ini.".to_string()));
    };
    let bytes = match read_key(&state.config.storage_dir, &key).await {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == ErrorKind::NotFound => {
            return Err(AppError::NotFound("Berkas PDF tidak ditemukan di penyimpanan.".to_string()))
        }
        Err(err) => return Err(AppError::Internal(format!("Gagal membaca berkas: {err}"))),
    };
    let safe_nomor = safe_file_name(&row.nomor_sk);
    let file_name = if kind == "signed" || (kind == "final" && row.signed_file_key.is_some()) {
        format!("SIGNED_{safe_nomor}.pdf")
    } else {
        format!("SK_KBM_{safe_nomor}.pdf")
    };
    let disposition = if query.download.as_deref() == Some("1") {
        format!("attachment; filename=\"{file_name}\"")
    } else {
        format!("inline; filename=\"{file_name}\"")
    };
    let mut response_headers = HeaderMap::new();
    response_headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/pdf"));
    if let Ok(value) = HeaderValue::from_str(&disposition) {
        response_headers.insert(CONTENT_DISPOSITION, value);
    }
    Ok((response_headers, bytes).into_response())
}
