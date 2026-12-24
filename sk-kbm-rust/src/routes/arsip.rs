use axum::extract::{Form, Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use askama::Template;
use serde::Deserialize;

use crate::auth;
use crate::db::{self, Settings};
use crate::error::AppError;
use crate::models::{jenis_label, status_label, ArsipRow, Role, JENIS_SK, STATUS_ARSIP};
use crate::routes::AppState;
use crate::routes::{sem_options, trim_field, SemOption};
use crate::services::period::{
    format_date_short, format_datetime_local, normalize_semester, parse_semester,
};
use crate::web::{base_ctx, redirect_flash, render};

#[derive(Template)]
#[template(path = "arsip.html")]
pub struct ArsipTemplate {
    pub base: crate::web::BaseCtx,
    pub rows: Vec<ArsipView>,
    pub total: usize,
    pub truncated: bool,
    pub limit: usize,
    pub options_ta: Vec<String>,
    pub options_sem: Vec<SemOption>,
    pub options_jenis: Vec<FilterOption>,
    pub options_status: Vec<FilterOption>,
    pub selected_ta: String,
    pub selected_semester: String,
    pub selected_jenis: String,
    pub selected_status: String,
    pub query: String,
    pub can_approve: bool,
    pub can_upload: bool,
    pub can_create: bool,
    pub reset_url: String,
}

#[derive(Clone, Debug)]
pub struct ArsipView {
    pub id: String,
    pub tahun_ajaran: String,
    pub semester: String,
    pub jenis: String,
    pub jenis_label: String,
    pub nomor_sk: String,
    pub tanggal_sk: String,
    pub status: String,
    pub status_label: String,
    pub chip_class: String,
    pub uploaded_by: String,
    pub uploaded_at: String,
    pub catatan: String,
    pub has_draft: bool,
    pub has_signed: bool,
    pub no_file: bool,
    pub final_url: String,
    pub draft_url: String,
    pub signed_url: String,
    pub can_approve: bool,
    pub is_draft: bool,
    pub is_approved: bool,
}

#[derive(Clone, Debug)]
pub struct FilterOption {
    pub value: String,
    pub label: String,
    pub selected: bool,
}

#[derive(Deserialize)]
pub struct ArsipQuery {
    tahun_ajaran: Option<String>,
    semester: Option<String>,
    jenis: Option<String>,
    status: Option<String>,
    query: Option<String>,
}

#[derive(Deserialize)]
pub struct StatusForm {
    id: Option<String>,
    status: Option<String>,
}

pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(filter): Query<ArsipQuery>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(
        &user,
        &[Role::AdminKurikulum, Role::KepalaSekolah, Role::TataUsaha],
    )?;
    let settings = Settings::load(&state.pool).await?;
    let all = db::load_arsip_all(&state.pool).await?;
    let all_for_options = all.clone();

    let selected_ta = filter.tahun_ajaran.unwrap_or_default().trim().to_string();
    let selected_semester = filter.semester.unwrap_or_default().trim().to_string();
    let selected_jenis = filter.jenis.unwrap_or_default().trim().to_ascii_uppercase();
    let selected_status = filter.status.unwrap_or_default().trim().to_ascii_uppercase();
    let query = filter.query.unwrap_or_default().trim().to_string();
    let query_lower = query.to_lowercase();

    let mut matched: Vec<ArsipRow> = all
        .into_iter()
        .filter(|row| {
            if !selected_ta.is_empty() && row.tahun_ajaran.trim() != selected_ta {
                return false;
            }
            if !selected_semester.is_empty()
                && row.semester != parse_semester(&normalize_semester(&selected_semester))
            {
                return false;
            }
            if !selected_jenis.is_empty() && !row.jenis.eq_ignore_ascii_case(&selected_jenis) {
                return false;
            }
            if !selected_status.is_empty() && !row.status.eq_ignore_ascii_case(&selected_status) {
                return false;
            }
            if !query_lower.is_empty() {
                let haystack = format!(
                    "{} {} {} {} {}",
                    row.nomor_sk, row.catatan, row.uploaded_by, row.jenis, row.tahun_ajaran
                )
                .to_lowercase();
                if !haystack.contains(&query_lower) {
                    return false;
                }
            }
            true
        })
        .collect();

    matched.sort_by(|a, b| b.tanggal_sk.cmp(&a.tanggal_sk).then_with(|| b.uploaded_at.cmp(&a.uploaded_at)));
    let total = matched.len();
    let limit = 300usize;
    let truncated = total > limit;
    let rows: Vec<ArsipView> = matched
        .into_iter()
        .take(limit)
        .map(|row| {
            let has_draft = row.file_key.as_deref().map(|k| !k.is_empty()).unwrap_or(false);
            let has_signed = row
                .signed_file_key
                .as_deref()
                .map(|k| !k.is_empty())
                .unwrap_or(false);
            let can_approve = user.role == Role::AdminKurikulum || user.role == Role::KepalaSekolah;
            let final_url = if has_signed || has_draft {
                format!("/files/{}/final?download=1", row.id)
            } else {
                String::new()
            };
            let draft_url = if has_draft {
                format!("/files/{}/draft?download=1", row.id)
            } else {
                String::new()
            };
            let signed_url = if has_signed {
                format!("/files/{}/signed?download=1", row.id)
            } else {
                String::new()
            };
            let is_draft = row.status.eq_ignore_ascii_case("DRAFT");
            let is_approved = row.status.eq_ignore_ascii_case("APPROVED");
            let chip_class = match row.status.to_ascii_uppercase().as_str() {
                "SIGNED" => "chip-success",
                "APPROVED" => "chip-warning",
                _ => "chip-neutral",
            };
            ArsipView {
                id: row.id.clone(),
                tahun_ajaran: row.tahun_ajaran.clone(),
                semester: row.semester.to_string(),
                jenis: row.jenis.clone(),
                jenis_label: jenis_label(&row.jenis).to_string(),
                nomor_sk: row.nomor_sk.clone(),
                tanggal_sk: format_date_short(row.tanggal_sk),
                status: row.status.clone(),
                status_label: status_label(&row.status).to_string(),
                chip_class: chip_class.to_string(),
                uploaded_by: row.uploaded_by.clone(),
                uploaded_at: format_datetime_local(row.uploaded_at),
                catatan: row.catatan.clone(),
                has_draft,
                has_signed,
                no_file: !has_draft && !has_signed,
                final_url,
                draft_url,
                signed_url,
                can_approve: can_approve && is_draft,
                is_draft,
                is_approved,
            }
        })
        .collect();

    let (active_ta, _) = settings.active_period();
    let mut years: Vec<String> = vec![active_ta];
    for row in &all_for_options {
        let ta = row.tahun_ajaran.trim();
        if !ta.is_empty() && !years.iter().any(|y| y == ta) {
            years.push(ta.to_string());
        }
    }
    years.sort();
    years.reverse();

    let options_jenis = filter_options(
        JENIS_SK
            .iter()
            .map(|value| (value.to_string(), jenis_label(value).to_string()))
            .collect(),
        &selected_jenis,
    );
    let options_status = filter_options(
        STATUS_ARSIP
            .iter()
            .map(|value| (value.to_string(), status_label(value).to_string()))
            .collect(),
        &selected_status,
    );

    let mut options_sem = vec![SemOption {
        value: String::new(),
        label: "Semua semester".to_string(),
        selected: selected_semester.is_empty(),
    }];
    options_sem.extend(sem_options(&settings.semester_aktif, &selected_semester).into_iter().map(|mut opt| {
        opt.selected = opt.value == selected_semester;
        opt
    }));

    let can_approve_role = user.role == Role::AdminKurikulum || user.role == Role::KepalaSekolah;
    let can_upload = user.role == Role::AdminKurikulum || user.role == Role::TataUsaha;
    let can_create = user.role == Role::AdminKurikulum;
    let base = base_ctx(&user, "arsip", "Arsip DSO", &settings, &headers);
    render(ArsipTemplate {
        base,
        rows,
        total,
        truncated,
        limit,
        options_ta: years,
        options_sem,
        options_jenis,
        options_status,
        selected_ta,
        selected_semester,
        selected_jenis,
        selected_status,
        query,
        can_approve: can_approve_role,
        can_upload,
        can_create,
        reset_url: "/arsip".to_string(),
    })
}

fn filter_options(items: Vec<(String, String)>, selected: &str) -> Vec<FilterOption> {
    items
        .into_iter()
        .map(|(value, label)| FilterOption {
            selected: value == selected,
            value,
            label,
        })
        .collect()
}

pub async fn update_status(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<StatusForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum, Role::KepalaSekolah])?;
    let back = "/arsip";
    let id = trim_field(form.id);
    let status = trim_field(form.status).to_ascii_uppercase();
    if id.is_empty() {
        return Err(AppError::validation(back, "ID arsip tidak valid."));
    }
    if status != "APPROVED" && status != "DRAFT" {
        return Err(AppError::validation(back, "Status hanya dapat diubah ke APPROVED atau DRAFT."));
    }
    let Some(row) = db::find_arsip_by_id(&state.pool, &id).await? else {
        return Err(AppError::validation(back, "Arsip tidak ditemukan."));
    };
    sqlx::query("UPDATE arsip_dso SET status = $1 WHERE id = $2")
        .bind(&status)
        .bind(&row.id)
        .execute(&state.pool)
        .await?;
    let aksi = if status == "APPROVED" {
        "APPROVE_SK"
    } else {
        "KEMBALIKAN_DRAFT"
    };
    db::audit(&state.pool, &user.email, aksi, &row.nomor_sk).await?;
    let message = if status == "APPROVED" {
        "SK ditandai APPROVED."
    } else {
        "SK dikembalikan ke DRAFT."
    };
    Ok(redirect_flash(back, "success", message))
}
