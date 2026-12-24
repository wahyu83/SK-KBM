use std::collections::HashSet;

use sqlx::PgPool;

use crate::db::Settings;
use crate::models::GuruRow;

#[derive(Clone, Debug)]
pub struct SimpleGuru {
    pub guru_id: String,
    pub nama: String,
    pub nip: String,
    pub max_jam: i32,
}

#[derive(Clone, Debug)]
pub struct PenugasanOptions {
    pub guru: Vec<SimpleGuru>,
    pub tahun_ajaran: Vec<String>,
    pub default_tahun_ajaran: String,
    pub default_semester: String,
    pub mapel: Vec<String>,
    pub kelas: Vec<String>,
}

pub async fn load_options(pool: &PgPool, settings: &Settings) -> Result<PenugasanOptions, sqlx::Error> {
    let (active_ta, active_sem) = settings.active_period();
    let guru_rows: Vec<GuruRow> = sqlx::query_as(
        "SELECT guru_id, nip, nama, jabatan, pangkat_golongan, max_jam, aktif
         FROM guru WHERE aktif = true ORDER BY lower(nama)",
    )
    .fetch_all(pool)
    .await?;

    let mut years: HashSet<String> = HashSet::new();
    years.insert(active_ta.clone());
    let penugasan_years: Vec<(String,)> =
        sqlx::query_as("SELECT DISTINCT tahun_ajaran FROM penugasan WHERE tahun_ajaran <> ''")
            .fetch_all(pool)
            .await?;
    for (year,) in penugasan_years {
        if !year.trim().is_empty() {
            years.insert(year.trim().to_string());
        }
    }
    let mut tahun_ajaran: Vec<String> = years.into_iter().collect();
    tahun_ajaran.sort();
    tahun_ajaran.reverse();

    let mut mapel_set: HashSet<String> = sqlx::query_as::<_, (String,)>("SELECT nama FROM mapel")
        .fetch_all(pool)
        .await?
        .into_iter()
        .map(|(name,)| name)
        .collect();
    let mut kelas_set: HashSet<String> = sqlx::query_as::<_, (String,)>("SELECT nama FROM kelas")
        .fetch_all(pool)
        .await?
        .into_iter()
        .map(|(name,)| name)
        .collect();
    let distinct_mapel: Vec<(String,)> =
        sqlx::query_as("SELECT DISTINCT mapel FROM penugasan WHERE mapel <> ''")
            .fetch_all(pool)
            .await?;
    for (name,) in distinct_mapel {
        mapel_set.insert(name);
    }
    let distinct_kelas: Vec<(String,)> =
        sqlx::query_as("SELECT DISTINCT kelas FROM penugasan WHERE kelas <> ''")
            .fetch_all(pool)
            .await?;
    for (name,) in distinct_kelas {
        kelas_set.insert(name);
    }
    let mut mapel: Vec<String> = mapel_set.into_iter().collect();
    mapel.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    let mut kelas: Vec<String> = kelas_set.into_iter().collect();
    kelas.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));

    Ok(PenugasanOptions {
        guru: guru_rows
            .into_iter()
            .map(|g| SimpleGuru {
                guru_id: g.guru_id,
                nama: g.nama,
                nip: g.nip,
                max_jam: g.max_jam,
            })
            .collect(),
        tahun_ajaran,
        default_tahun_ajaran: active_ta,
        default_semester: active_sem,
        mapel,
        kelas,
    })
}

pub async fn ensure_referensi(pool: &PgPool, kind: &str, value: &str) -> Result<(), sqlx::Error> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    let table = match kind {
        "kelas" => "kelas",
        "mapel" => "mapel",
        _ => return Ok(()),
    };
    let exists: Option<(String,)> = match table {
        "kelas" => {
            sqlx::query_as("SELECT nama FROM kelas WHERE lower(nama) = lower($1) LIMIT 1")
                .bind(trimmed)
                .fetch_optional(pool)
                .await?
        }
        _ => {
            sqlx::query_as("SELECT nama FROM mapel WHERE lower(nama) = lower($1) LIMIT 1")
                .bind(trimmed)
                .fetch_optional(pool)
                .await?
        }
    };
    if exists.is_some() {
        return Ok(());
    }
    match table {
        "kelas" => {
            sqlx::query("INSERT INTO kelas (nama) VALUES ($1)")
                .bind(trimmed)
                .execute(pool)
                .await?;
        }
        _ => {
            sqlx::query("INSERT INTO mapel (nama) VALUES ($1)")
                .bind(trimmed)
                .execute(pool)
                .await?;
        }
    }
    Ok(())
}
