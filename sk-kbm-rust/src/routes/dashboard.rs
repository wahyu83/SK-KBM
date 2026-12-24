use axum::extract::{Form, Query, State};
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
use crate::services::options::load_options;
use crate::services::period::{
    format_datetime_local, format_jp_number, is_valid_tahun_ajaran, normalize_semester,
    parse_semester,
};
use crate::services::workload::{build_beban_kerja, parse_jp_tambahan};
use crate::web::{base_ctx, redirect_flash, render};

#[derive(Template)]
#[template(path = "dashboard.html")]
pub struct DashboardTemplate {
    pub base: crate::web::BaseCtx,
    pub tahun_ajaran: String,
    pub semester: String,
    pub options_ta: Vec<String>,
    pub options_sem: Vec<SemOption>,
    pub summary: DashboardSummary,
    pub beban: Vec<BebanView>,
    pub activity: Vec<ActivityView>,
    pub setup_issues: Vec<String>,
    pub generated_at: String,
}

#[derive(Clone, Debug)]
pub struct DashboardSummary {
    pub guru_aktif: i64,
    pub guru_mengajar: usize,
    pub baris_penugasan: usize,
    pub total_jp: String,
    pub total_tambahan: String,
    pub rata_jp: String,
    pub sk_draft: i64,
    pub sk_approved: i64,
    pub sk_signed: i64,
}

#[derive(Clone, Debug)]
pub struct BebanView {
    pub guru_id: String,
    pub nama: String,
    pub nip: String,
    pub baris: i64,
    pub jp_mengajar: String,
    pub jp_tambahan: String,
    pub total_jp: String,
    pub status: String,
    pub status_label: String,
    pub progress: i64,
    pub max_jam: i32,
}

#[derive(Clone, Debug)]
pub struct ActivityView {
    pub waktu: String,
    pub email: String,
    pub action_label: String,
    pub detail: String,
}

#[derive(Deserialize)]
pub struct DashboardQuery {
    tahun_ajaran: Option<String>,
    semester: Option<String>,
}

#[derive(Deserialize)]
pub struct PeriodForm {
    tahun_ajaran: String,
    semester: String,
}

pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<DashboardQuery>,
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
    let beban_raw = build_beban_kerja(&rows, &gurus);

    let total_jp: f64 = rows.iter().map(|row| row.jp as f64).sum();
    let total_tambahan: f64 = rows
        .iter()
        .map(|row| parse_jp_tambahan(&row.tugas_tambahan))
        .sum();
    let guru_mengajar = beban_raw.len();
    let total_efektif = total_jp + total_tambahan;
    let rata_jp = if guru_mengajar > 0 {
        (total_efektif / guru_mengajar as f64 * 10.0).round() / 10.0
    } else {
        0.0
    };

    let arsip = db::load_arsip_all(&state.pool).await?;
    let mut sk_draft = 0i64;
    let mut sk_approved = 0i64;
    let mut sk_signed = 0i64;
    for row in arsip.iter().filter(|row| {
        row.tahun_ajaran.trim() == tahun_ajaran && row.semester == sem_i16
    }) {
        match row.status.as_str() {
            "DRAFT" => sk_draft += 1,
            "APPROVED" => sk_approved += 1,
            "SIGNED" => sk_signed += 1,
            _ => {}
        }
    }

    let active_gurus = gurus.iter().filter(|g| g.aktif).count() as i64;
    let summary = DashboardSummary {
        guru_aktif: active_gurus,
        guru_mengajar,
        baris_penugasan: rows.len(),
        total_jp: format_jp_number(total_jp),
        total_tambahan: format_jp_number(total_tambahan),
        rata_jp: format_jp_number(rata_jp),
        sk_draft,
        sk_approved,
        sk_signed,
    };

    let beban = beban_raw
        .into_iter()
        .map(|item| BebanView {
            guru_id: item.guru_id,
            nama: item.nama,
            nip: item.nip,
            baris: item.baris,
            jp_mengajar: format_jp_number(item.jp_mengajar),
            jp_tambahan: format_jp_number(item.jp_tambahan),
            total_jp: format_jp_number(item.total_jp),
            status: item.status.to_string(),
            status_label: item.status_label.to_string(),
            progress: item.progress,
            max_jam: item.max_jam,
        })
        .collect();

    let activity = db::recent_logs(&state.pool, 8)
        .await
        .into_iter()
        .map(|row| ActivityView {
            waktu: format_datetime_local(row.waktu),
            email: row.email,
            action_label: action_label(&row.aksi),
            detail: row.detail,
        })
        .collect();

    let mut setup_issues = Vec::new();
    if settings.nama_sekolah.trim() == "SMK Negeri 1 Contoh" || settings.nama_sekolah.trim().is_empty() {
        setup_issues.push("Nama sekolah masih memakai nilai contoh. Ubah di menu Pengaturan.".to_string());
    }
    if settings.nama_kepsek.trim().is_empty() {
        setup_issues.push("Nama Kepala Sekolah belum diisi di menu Pengaturan.".to_string());
    }
    if settings.nip_kepsek.trim().is_empty() {
        setup_issues.push("NIP Kepala Sekolah belum diisi di menu Pengaturan.".to_string());
    }
    if active_gurus == 0 {
        setup_issues.push("Belum ada data guru aktif. Tambahkan guru di menu Data Guru.".to_string());
    }

    let base = base_ctx(&user, "dashboard", "Dashboard", &settings, &headers);
    let template = DashboardTemplate {
        base,
        options_ta: options.tahun_ajaran.clone(),
        options_sem: sem_options(&options.default_semester, &semester),
        tahun_ajaran,
        semester,
        summary,
        beban,
        activity,
        setup_issues,
        generated_at: format_datetime_local(chrono::Utc::now()),
    };
    render(template)
}

pub async fn set_period(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<PeriodForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let ta = form.tahun_ajaran.trim().to_string();
    let semester = normalize_semester(&form.semester);
    if !is_valid_tahun_ajaran(&ta) {
        return Err(AppError::validation(
            "/dashboard",
            "Tahun ajaran tidak valid. Contoh yang benar: 2026/2027.",
        ));
    }
    db::save_setting(&state.pool, "TAHUN_AJARAN_AKTIF", &ta).await?;
    db::save_setting(&state.pool, "SEMESTER_AKTIF", &semester).await?;
    db::audit(
        &state.pool,
        &user.email,
        "UBAH_PERIODE_AKTIF",
        &format!("{ta} semester {semester}"),
    )
    .await?;
    Ok(redirect_flash(
        "/dashboard",
        "success",
        &format!("Periode aktif diubah ke {ta} semester {semester}."),
    ))
}

pub fn action_label(aksi: &str) -> String {
    let label = match aksi {
        "LOGIN" => "Login",
        "LOGOUT" => "Logout",
        "LOGIN_GAGAL" => "Login gagal",
        "UBAH_PASSWORD" => "Ubah password",
        "GENERATE_SK" => "Cetak SK",
        "APPROVE_SK" => "Approve SK",
        "KEMBALIKAN_DRAFT" => "Kembalikan draft",
        "UPLOAD_SIGNED" => "Upload SK signed",
        "EXPORT_REKAP" => "Export rekap PDF",
        "TAMBAH_GURU" => "Tambah guru",
        "UBAH_GURU" => "Ubah guru",
        "HAPUS_GURU" => "Hapus guru",
        "TAMBAH_KELAS" => "Tambah kelas",
        "UBAH_KELAS" => "Ubah kelas",
        "HAPUS_KELAS" => "Hapus kelas",
        "TAMBAH_MAPEL" => "Tambah mapel",
        "UBAH_MAPEL" => "Ubah mapel",
        "HAPUS_MAPEL" => "Hapus mapel",
        "TAMBAH_PENUGASAN" => "Tambah penugasan",
        "UBAH_PENUGASAN" => "Ubah penugasan",
        "HAPUS_PENUGASAN" => "Hapus penugasan",
        "UBAH_PERIODE_AKTIF" => "Ubah periode aktif",
        "UBAH_PENGATURAN" => "Ubah pengaturan",
        _ => aksi,
    };
    label.to_string()
}
