use axum::extract::{Query, State};
use axum::http::header::{CONTENT_DISPOSITION, CONTENT_TYPE};
use axum::http::{HeaderMap, HeaderValue};
use axum::response::{IntoResponse, Response};
use askama::Template;
use chrono::Local;
use serde::Deserialize;

use crate::auth;
use crate::db::{self, Settings};
use crate::error::AppError;
use crate::models::Role;
use crate::routes::AppState;
use crate::routes::{sem_options, SemOption};
use crate::services::options::load_options;
use crate::services::period::{normalize_semester, parse_semester, safe_file_name, today_iso};
use crate::services::rekap::{build_rekap_data, RekapData};
use crate::services::sk_pdf::build_rekap_pdf;
use crate::web::{base_ctx, render};

#[derive(Template)]
#[template(path = "rekap.html")]
pub struct RekapTemplate {
    pub base: crate::web::BaseCtx,
    pub data: RekapData,
    pub options_ta: Vec<String>,
    pub options_sem: Vec<SemOption>,
    pub export_url: String,
    pub has_rows: bool,
}

#[derive(Deserialize)]
pub struct RekapQuery {
    tahun_ajaran: Option<String>,
    semester: Option<String>,
}

pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<RekapQuery>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum, Role::KepalaSekolah])?;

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

    let gurus = db::list_guru(&state.pool).await?;
    let rows = db::load_penugasan(&state.pool, Some(&tahun_ajaran), Some(sem_i16), None).await?;
    let has_rows = !rows.is_empty();
    let data = build_rekap_data(&tahun_ajaran, &semester, &rows, &gurus);

    let base = base_ctx(&user, "rekap", "Rekap KBM", &settings, &headers);
    let export_url = format!(
        "/rekap/export?tahun_ajaran={}&semester={}",
        tahun_ajaran.replace('/', "%2F"),
        semester
    );
    let template = RekapTemplate {
        base,
        data,
        options_ta: options.tahun_ajaran.clone(),
        options_sem: sem_options(&options.default_semester, &semester),
        export_url,
        has_rows,
    };
    render(template)
}

pub async fn export(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<RekapQuery>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum, Role::KepalaSekolah])?;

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

    let gurus = db::list_guru(&state.pool).await?;
    let rows = db::load_penugasan(&state.pool, Some(&tahun_ajaran), Some(sem_i16), None).await?;
    if rows.is_empty() {
        return Err(AppError::validation(
            "/rekap",
            format!("Belum ada data penugasan untuk {tahun_ajaran} semester {semester}."),
        ));
    }
    let data = build_rekap_data(&tahun_ajaran, &semester, &rows, &gurus);
    let pdf = build_rekap_pdf(&data, &settings.nama_sekolah, &user.email);
    db::audit(
        &state.pool,
        &user.email,
        "EXPORT_REKAP",
        &format!("{tahun_ajaran} semester {semester}"),
    )
    .await?;

    let date_suffix = Local::now().format("%Y%m%d").to_string();
    let file_name = format!(
        "Rekap_KBM_{}_Sem{}_{}.pdf",
        safe_file_name(&tahun_ajaran),
        semester,
        date_suffix
    );
    let mut response_headers = HeaderMap::new();
    response_headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/pdf"));
    if let Ok(value) = HeaderValue::from_str(&format!("attachment; filename=\"{file_name}\"")) {
        response_headers.insert(CONTENT_DISPOSITION, value);
    }
    let _ = today_iso();
    Ok((response_headers, pdf).into_response())
}
