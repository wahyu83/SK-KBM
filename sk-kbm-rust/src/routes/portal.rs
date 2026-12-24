use axum::extract::{Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use askama::Template;
use serde::Deserialize;

use crate::auth;
use crate::db::{self, Settings};
use crate::error::AppError;
use crate::models::{ArsipRow, GuruRow, PenugasanRow, Role};
use crate::routes::AppState;
use crate::services::period::{
    format_date_short, format_jp_number, normalize_semester, parse_semester,
};
use crate::services::workload::{parse_jp_tambahan, status_for_total};
use crate::web::{base_ctx, render};

#[derive(Template)]
#[template(path = "portal_guru.html")]
pub struct PortalTemplate {
    pub base: crate::web::BaseCtx,
    pub linked: bool,
    pub message: String,
    pub profile_nama: String,
    pub profile_nip: String,
    pub profile_guru_id: String,
    pub profile_max_jam: i32,
    pub email: String,
    pub periods: Vec<PeriodOption>,
    pub active_ta: String,
    pub active_sem: String,
    pub assignments: Vec<PenugasanRow>,
    pub total_baris: usize,
    pub jp_mengajar: String,
    pub jp_tambahan: String,
    pub total_jp: String,
    pub status: String,
    pub status_label: String,
    pub sk_list: Vec<PortalSkView>,
    pub has_sk: bool,
}

#[derive(Clone, Debug)]
pub struct PeriodOption {
    pub tahun_ajaran: String,
    pub semester: String,
    pub label: String,
    pub selected: bool,
}

#[derive(Clone, Debug)]
pub struct PortalSkView {
    pub id: String,
    pub nomor_sk: String,
    pub jenis_label: String,
    pub tanggal_sk: String,
    pub download_url: String,
}

#[derive(Deserialize)]
pub struct PortalQuery {
    tahun_ajaran: Option<String>,
    semester: Option<String>,
}

pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PortalQuery>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::Guru])?;
    let settings = Settings::load(&state.pool).await?;
    let base = base_ctx(&user, "portal", "Portal Guru", &settings, &headers);

    let Some(guru_id) = user.guru_id.clone() else {
        return render(PortalTemplate {
            base,
            linked: false,
            message: "Akun Anda belum ditautkan ke data guru. Hubungi Admin Kurikulum untuk mengisi kolom guru_id pada akun pengguna.".to_string(),
            profile_nama: user.nama.clone(),
            profile_nip: String::new(),
            profile_guru_id: String::new(),
            profile_max_jam: 0,
            email: user.email.clone(),
            periods: Vec::new(),
            active_ta: String::new(),
            active_sem: "1".to_string(),
            assignments: Vec::new(),
            total_baris: 0,
            jp_mengajar: "0".to_string(),
            jp_tambahan: "0".to_string(),
            total_jp: "0".to_string(),
            status: "red".to_string(),
            status_label: "Kurang".to_string(),
            sk_list: Vec::new(),
            has_sk: false,
        });
    };

    let guru: Option<GuruRow> = sqlx::query_as(
        "SELECT guru_id, nip, nama, jabatan, pangkat_golongan, max_jam, aktif
         FROM guru WHERE upper(guru_id) = upper($1) LIMIT 1",
    )
    .bind(&guru_id)
    .fetch_optional(&state.pool)
    .await?;
    let Some(guru) = guru else {
        return render(PortalTemplate {
            base,
            linked: false,
            message: format!("Data guru dengan ID {guru_id} tidak ditemukan. Hubungi Admin Kurikulum."),
            profile_nama: user.nama.clone(),
            profile_nip: String::new(),
            profile_guru_id: guru_id,
            profile_max_jam: 0,
            email: user.email.clone(),
            periods: Vec::new(),
            active_ta: String::new(),
            active_sem: "1".to_string(),
            assignments: Vec::new(),
            total_baris: 0,
            jp_mengajar: "0".to_string(),
            jp_tambahan: "0".to_string(),
            total_jp: "0".to_string(),
            status: "red".to_string(),
            status_label: "Kurang".to_string(),
            sk_list: Vec::new(),
            has_sk: false,
        });
    };

    let period_rows: Vec<(String, i16)> = sqlx::query_as(
        "SELECT DISTINCT tahun_ajaran, semester FROM penugasan
         WHERE upper(guru_id) = upper($1) AND tahun_ajaran <> ''
         ORDER BY tahun_ajaran DESC, semester DESC",
    )
    .bind(&guru.guru_id)
    .fetch_all(&state.pool)
    .await?;

    let (active_setting_ta, active_setting_sem) = settings.active_period();
    let requested_ta = query
        .tahun_ajaran
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    let (active_ta, active_sem) = if let Some(ta) = requested_ta {
        let sem = normalize_semester(&query.semester.unwrap_or_default());
        (ta, sem)
    } else {
        let in_active = period_rows.iter().any(|(ta, sem)| {
            ta == &active_setting_ta && *sem == parse_semester(&active_setting_sem)
        });
        if in_active {
            (active_setting_ta, active_setting_sem)
        } else if let Some((ta, sem)) = period_rows.first() {
            (ta.clone(), sem.to_string())
        } else {
            (active_setting_ta, active_setting_sem)
        }
    };

    let periods: Vec<PeriodOption> = period_rows
        .iter()
        .map(|(ta, sem)| PeriodOption {
            tahun_ajaran: ta.clone(),
            semester: sem.to_string(),
            label: format!("{ta} · Semester {sem}"),
            selected: ta == &active_ta && sem.to_string() == active_sem,
        })
        .collect();

    let sem_i16 = parse_semester(&active_sem);
    let assignments: Vec<PenugasanRow> = db::load_penugasan(
        &state.pool,
        Some(&active_ta),
        Some(sem_i16),
        None,
    )
    .await?
    .into_iter()
    .filter(|row| row.guru_id.eq_ignore_ascii_case(&guru.guru_id))
    .collect();

    let jp_mengajar: f64 = assignments.iter().map(|row| row.jp as f64).sum();
    let jp_tambahan: f64 = assignments
        .iter()
        .map(|row| parse_jp_tambahan(&row.tugas_tambahan))
        .sum();
    let total = jp_mengajar + jp_tambahan;
    let (status, status_label) = status_for_total(total);

    let arsip = db::load_arsip_all(&state.pool).await?;
    let sk_list: Vec<PortalSkView> = arsip
        .into_iter()
        .filter(|row: &ArsipRow| {
            row.tahun_ajaran.trim() == active_ta
                && row.semester == sem_i16
                && row.status == "SIGNED"
                && row
                    .signed_file_key
                    .as_deref()
                    .map(|key| !key.trim().is_empty())
                    .unwrap_or(false)
        })
        .map(|row| PortalSkView {
            download_url: format!("/files/{}/signed?download=1", row.id),
            id: row.id,
            nomor_sk: row.nomor_sk,
            jenis_label: crate::models::jenis_label(&row.jenis).to_string(),
            tanggal_sk: format_date_short(row.tanggal_sk),
        })
        .collect();
    let has_sk = !sk_list.is_empty();

    render(PortalTemplate {
        base,
        linked: true,
        message: String::new(),
        profile_nama: guru.nama,
        profile_nip: guru.nip,
        profile_guru_id: guru.guru_id,
        profile_max_jam: guru.max_jam,
        email: user.email.clone(),
        periods,
        active_ta,
        active_sem,
        total_baris: assignments.len(),
        jp_mengajar: format_jp_number(jp_mengajar),
        jp_tambahan: format_jp_number(jp_tambahan),
        total_jp: format_jp_number(total),
        status: status.to_string(),
        status_label: status_label.to_string(),
        assignments,
        sk_list,
        has_sk,
    })
}
