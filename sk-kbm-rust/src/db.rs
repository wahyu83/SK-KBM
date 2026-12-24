use std::collections::HashMap;

use sqlx::PgPool;

use crate::models::{AuditRow, ArsipRow, GuruRow, PenugasanRow, UserRow};
use crate::services::period::{active_period, normalize_semester, next_id_from};

pub const DEFAULT_SETTINGS: &[(&str, &str)] = &[
    ("NAMA_SEKOLAH", "SMK Negeri 1 Contoh"),
    ("NAMA_KEPSEK", ""),
    ("NIP_KEPSEK", ""),
    ("TEMPAT_SK", ""),
    ("TAHUN_AJARAN_AKTIF", ""),
    ("SEMESTER_AKTIF", "1"),
    ("PASSWORD_DEFAULT", "admin123"),
];

#[derive(Clone, Debug)]
pub struct Settings {
    pub nama_sekolah: String,
    pub nama_kepsek: String,
    pub nip_kepsek: String,
    pub tempat_sk: String,
    pub tahun_ajaran_aktif: String,
    pub semester_aktif: String,
    pub password_default: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            nama_sekolah: "SMK Negeri 1 Contoh".to_string(),
            nama_kepsek: String::new(),
            nip_kepsek: String::new(),
            tempat_sk: String::new(),
            tahun_ajaran_aktif: String::new(),
            semester_aktif: "1".to_string(),
            password_default: "admin123".to_string(),
        }
    }
}

impl Settings {
    pub async fn load(pool: &PgPool) -> Result<Self, sqlx::Error> {
        let rows: Vec<(String, String)> =
            sqlx::query_as("SELECT key, value FROM settings").fetch_all(pool).await?;
        let map: HashMap<String, String> = rows.into_iter().collect();
        let defaults = Settings::default();
        let get = |key: &str, fallback: &str| -> String {
            map.get(key)
                .cloned()
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| fallback.to_string())
        };
        Ok(Self {
            nama_sekolah: get("NAMA_SEKOLAH", &defaults.nama_sekolah),
            nama_kepsek: map.get("NAMA_KEPSEK").cloned().unwrap_or_default().trim().to_string(),
            nip_kepsek: map.get("NIP_KEPSEK").cloned().unwrap_or_default().trim().to_string(),
            tempat_sk: map.get("TEMPAT_SK").cloned().unwrap_or_default().trim().to_string(),
            tahun_ajaran_aktif: map
                .get("TAHUN_AJARAN_AKTIF")
                .cloned()
                .unwrap_or_default()
                .trim()
                .to_string(),
            semester_aktif: normalize_semester(
                map.get("SEMESTER_AKTIF").map(String::as_str).unwrap_or("1"),
            ),
            password_default: get("PASSWORD_DEFAULT", &defaults.password_default),
        })
    }

    pub fn active_period(&self) -> (String, String) {
        active_period(&self.tahun_ajaran_aktif, &self.semester_aktif)
    }
}

pub async fn seed_defaults(pool: &PgPool) -> Result<(), sqlx::Error> {
    for (key, value) in DEFAULT_SETTINGS {
        sqlx::query("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING")
            .bind(key)
            .bind(value)
            .execute(pool)
            .await?;
    }
    Ok(())
}

pub async fn save_setting(pool: &PgPool, key: &str, value: &str) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    )
    .bind(key)
    .bind(value)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn audit(
    pool: &PgPool,
    email: &str,
    aksi: &str,
    detail: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO audit_log (email, aksi, detail) VALUES ($1, $2, $3)")
        .bind(email.trim())
        .bind(aksi.trim())
        .bind(detail.trim())
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn recent_logs(pool: &PgPool, limit: i64) -> Vec<AuditRow> {
    sqlx::query_as::<_, AuditRow>(
        "SELECT id, waktu, email, aksi, detail FROM audit_log ORDER BY waktu DESC, id DESC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(pool)
    .await
    .unwrap_or_default()
}

pub async fn list_all_ids(pool: &PgPool, table: &str, column: &str) -> Result<Vec<String>, sqlx::Error> {
    let sql = match (table, column) {
        ("guru", "guru_id") => "SELECT guru_id FROM guru",
        ("penugasan", "id") => "SELECT id FROM penugasan",
        ("arsip_dso", "id") => "SELECT id FROM arsip_dso",
        _ => return Ok(Vec::new()),
    };
    let rows: Vec<(String,)> = sqlx::query_as(sql).fetch_all(pool).await?;
    Ok(rows.into_iter().map(|(id,)| id).collect())
}

pub async fn next_guru_id(pool: &PgPool) -> Result<String, sqlx::Error> {
    let ids = list_all_ids(pool, "guru", "guru_id").await?;
    Ok(next_id_from(&ids, "G", 3))
}

pub async fn next_penugasan_id(pool: &PgPool) -> Result<String, sqlx::Error> {
    let ids = list_all_ids(pool, "penugasan", "id").await?;
    Ok(next_id_from(&ids, "PG", 4))
}

pub async fn next_arsip_id(pool: &PgPool) -> Result<String, sqlx::Error> {
    let ids = list_all_ids(pool, "arsip_dso", "id").await?;
    Ok(next_id_from(&ids, "ARS", 4))
}

pub async fn list_guru(pool: &PgPool) -> Result<Vec<GuruRow>, sqlx::Error> {
    let mut rows: Vec<GuruRow> = sqlx::query_as(
        "SELECT guru_id, nip, nama, jabatan, pangkat_golongan, max_jam, aktif FROM guru",
    )
    .fetch_all(pool)
    .await?;
    rows.sort_by(|a, b| a.nama.to_lowercase().cmp(&b.nama.to_lowercase()));
    Ok(rows)
}

pub async fn load_penugasan(
    pool: &PgPool,
    tahun_ajaran: Option<&str>,
    semester: Option<i16>,
    query: Option<&str>,
) -> Result<Vec<PenugasanRow>, sqlx::Error> {
    let ta = tahun_ajaran.unwrap_or("").trim();
    let sem = semester.unwrap_or(0);
    let q = format!("%{}%", query.unwrap_or("").trim().to_lowercase());
    let rows: Vec<PenugasanRow> = sqlx::query_as(
        "SELECT p.id, p.guru_id, g.nama AS nama_guru, p.mapel, p.kelas, p.jp,
                p.tugas_tambahan, p.tahun_ajaran, p.semester, p.catatan
         FROM penugasan p
         JOIN guru g ON g.guru_id = p.guru_id
         WHERE ($1 = '' OR p.tahun_ajaran = $1)
           AND ($2 = 0 OR p.semester = $2)
           AND ($3 = '%%' OR lower(
                g.nama || ' ' || p.guru_id || ' ' || p.mapel || ' ' || p.kelas || ' ' ||
                p.tugas_tambahan || ' ' || p.catatan
           ) LIKE $3)
         ORDER BY lower(g.nama), lower(p.kelas), lower(p.mapel)",
    )
    .bind(ta)
    .bind(sem)
    .bind(q)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn load_arsip_all(pool: &PgPool) -> Result<Vec<ArsipRow>, sqlx::Error> {
    sqlx::query_as::<_, ArsipRow>(
        "SELECT id, tahun_ajaran, semester, jenis, nomor_sk, tanggal_sk, status,
                file_key, signed_file_key, uploaded_by, uploaded_at, catatan
         FROM arsip_dso",
    )
    .fetch_all(pool)
    .await
}

pub async fn find_arsip(
    pool: &PgPool,
    nomor_sk: &str,
    tahun_ajaran: &str,
    semester: i16,
) -> Result<Option<ArsipRow>, sqlx::Error> {
    sqlx::query_as::<_, ArsipRow>(
        "SELECT id, tahun_ajaran, semester, jenis, nomor_sk, tanggal_sk, status,
                file_key, signed_file_key, uploaded_by, uploaded_at, catatan
         FROM arsip_dso
         WHERE lower(nomor_sk) = lower($1) AND tahun_ajaran = $2 AND semester = $3
         LIMIT 1",
    )
    .bind(nomor_sk.trim())
    .bind(tahun_ajaran.trim())
    .bind(semester)
    .fetch_optional(pool)
    .await
}

pub async fn find_arsip_by_id(pool: &PgPool, id: &str) -> Result<Option<ArsipRow>, sqlx::Error> {
    sqlx::query_as::<_, ArsipRow>(
        "SELECT id, tahun_ajaran, semester, jenis, nomor_sk, tanggal_sk, status,
                file_key, signed_file_key, uploaded_by, uploaded_at, catatan
         FROM arsip_dso WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(pool)
    .await
}

pub async fn list_users(pool: &PgPool) -> Result<Vec<UserRow>, sqlx::Error> {
    sqlx::query_as::<_, UserRow>(
        "SELECT id, email, nama, password_hash, role, guru_id, aktif, updated_at
         FROM users ORDER BY lower(nama)",
    )
    .fetch_all(pool)
    .await
}

pub async fn find_user_by_email(pool: &PgPool, email: &str) -> Result<Option<UserRow>, sqlx::Error> {
    sqlx::query_as::<_, UserRow>(
        "SELECT id, email, nama, password_hash, role, guru_id, aktif, updated_at
         FROM users WHERE lower(email) = lower($1) LIMIT 1",
    )
    .bind(email.trim())
    .fetch_optional(pool)
    .await
}
