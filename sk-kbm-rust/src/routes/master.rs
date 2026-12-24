use std::collections::{HashMap, HashSet};

use axum::extract::{Form, Multipart, State};
use axum::http::HeaderMap;
use axum::response::Response;
use askama::Template;
use serde::Deserialize;
use sqlx::PgPool;

use crate::auth;
use crate::db::{self, Settings};
use crate::error::AppError;
use crate::models::{GuruRow, Role};
use crate::routes::AppState;
use crate::routes::trim_field;
use crate::services::excel;
use crate::services::period::next_id_from;
use crate::web::{base_ctx, redirect_flash, render};

#[derive(Template)]
#[template(path = "guru.html")]
pub struct GuruTemplate {
    pub base: crate::web::BaseCtx,
    pub guru: Vec<GuruRow>,
    pub next_id: String,
}

#[derive(Deserialize)]
pub struct GuruForm {
    mode: Option<String>,
    guru_id: Option<String>,
    nip: Option<String>,
    nama: Option<String>,
    jabatan: Option<String>,
    pangkat_golongan: Option<String>,
    max_jam: Option<String>,
    aktif: Option<String>,
}

#[derive(Deserialize)]
pub struct GuruDeleteForm {
    guru_id: String,
}

pub async fn guru_page(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let settings = Settings::load(&state.pool).await?;
    let guru = db::list_guru(&state.pool).await?;
    let next_id = db::next_guru_id(&state.pool).await?;
    let base = base_ctx(&user, "guru", "Data Guru", &settings, &headers);
    render(GuruTemplate {
        base,
        guru,
        next_id,
    })
}

pub async fn guru_save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<GuruForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;

    let mode = form.mode.unwrap_or_default();
    let is_edit = mode.trim() == "edit";
    let nama = trim_field(form.nama);
    let nip = trim_field(form.nip);
    let jabatan = trim_field(form.jabatan);
    let pangkat_golongan = trim_field(form.pangkat_golongan);
    let mut guru_id = trim_field(form.guru_id).to_uppercase();
    let max_jam_raw = trim_field(form.max_jam);
    let aktif = form.aktif.is_some();

    if nama.is_empty() {
        return Err(AppError::validation("/guru", "Nama guru wajib diisi."));
    }
    let max_jam: i32 = max_jam_raw
        .parse()
        .ok()
        .filter(|v| (1..=60).contains(v))
        .ok_or_else(|| {
            AppError::validation("/guru", "Maksimal jam harus berupa angka bulat 1 sampai 60.")
        })?;

    if is_edit {
        if guru_id.is_empty() {
            return Err(AppError::validation("/guru", "ID guru tidak valid."));
        }
        let existing: Option<(String,)> =
            sqlx::query_as("SELECT guru_id FROM guru WHERE upper(guru_id) = upper($1) LIMIT 1")
                .bind(&guru_id)
                .fetch_optional(&state.pool)
                .await?;
        if existing.is_none() {
            return Err(AppError::validation("/guru", "Data guru tidak ditemukan."));
        }
        sqlx::query(
            "UPDATE guru SET nip = $1, nama = $2, jabatan = $3, pangkat_golongan = $4,
                    max_jam = $5, aktif = $6
             WHERE upper(guru_id) = upper($7)",
        )
        .bind(&nip)
        .bind(&nama)
        .bind(&jabatan)
        .bind(&pangkat_golongan)
        .bind(max_jam)
        .bind(aktif)
        .bind(&guru_id)
        .execute(&state.pool)
        .await?;
        db::audit(
            &state.pool,
            &user.email,
            "UBAH_GURU",
            &format!("{guru_id} · {nama}"),
        )
        .await?;
        return Ok(redirect_flash(
            "/guru",
            "success",
            &format!("Data guru {nama} diperbarui."),
        ));
    }

    if guru_id.is_empty() {
        guru_id = db::next_guru_id(&state.pool).await?;
    }
    let duplicate: Option<(String,)> =
        sqlx::query_as("SELECT guru_id FROM guru WHERE upper(guru_id) = upper($1) LIMIT 1")
            .bind(&guru_id)
            .fetch_optional(&state.pool)
            .await?;
    if duplicate.is_some() {
        return Err(AppError::validation(
            "/guru",
            format!("ID guru \"{guru_id}\" sudah dipakai."),
        ));
    }
    sqlx::query(
        "INSERT INTO guru (guru_id, nip, nama, jabatan, pangkat_golongan, max_jam, aktif)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(&guru_id)
    .bind(&nip)
    .bind(&nama)
    .bind(&jabatan)
    .bind(&pangkat_golongan)
    .bind(max_jam)
    .bind(aktif)
    .execute(&state.pool)
    .await?;
    db::audit(
        &state.pool,
        &user.email,
        "TAMBAH_GURU",
        &format!("{guru_id} · {nama}"),
    )
    .await?;
    Ok(redirect_flash(
        "/guru",
        "success",
        &format!("Data guru {nama} ditambahkan."),
    ))
}

pub async fn guru_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<GuruDeleteForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let id = form.guru_id.trim().to_uppercase();
    if id.is_empty() {
        return Err(AppError::validation("/guru", "ID guru tidak valid."));
    }
    let existing: Option<(String, String)> = sqlx::query_as(
        "SELECT guru_id, nama FROM guru WHERE upper(guru_id) = upper($1) LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?;
    let Some((guru_id, nama)) = existing else {
        return Err(AppError::validation("/guru", "Data guru tidak ditemukan."));
    };
    let used: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM penugasan WHERE upper(guru_id) = upper($1)")
            .bind(&guru_id)
            .fetch_one(&state.pool)
            .await?;
    if used.0 > 0 {
        return Err(AppError::validation(
            "/guru",
            format!(
                "Guru ini masih memiliki {} baris penugasan. Hapus penugasannya terlebih dahulu, atau nonaktifkan guru.",
                used.0
            ),
        ));
    }
    sqlx::query("DELETE FROM guru WHERE guru_id = $1")
        .bind(&guru_id)
        .execute(&state.pool)
        .await?;
    db::audit(
        &state.pool,
        &user.email,
        "HAPUS_GURU",
        &format!("{guru_id} · {nama}"),
    )
    .await?;
    Ok(redirect_flash("/guru", "success", "Data guru dihapus."))
}

async fn read_import_multipart(
    mut multipart: Multipart,
    back: &str,
) -> Result<(String, String, Vec<u8>), AppError> {
    let mut kind = String::new();
    let mut file_name = String::new();
    let mut file_bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|err| AppError::validation(back, format!("Gagal membaca unggahan: {err}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "kind" => {
                kind = field
                    .text()
                    .await
                    .map_err(|err| AppError::validation(back, format!("Gagal membaca unggahan: {err}")))?
                    .trim()
                    .to_string();
            }
            "file" => {
                file_name = field.file_name().unwrap_or("data.xlsx").trim().to_string();
                let bytes = field
                    .bytes()
                    .await
                    .map_err(|err| AppError::validation(back, format!("Gagal membaca file: {err}")))?;
                file_bytes = Some(bytes.to_vec());
            }
            _ => {
                let _ = field.bytes().await;
            }
        }
    }

    let lower = file_name.to_lowercase();
    if !(lower.ends_with(".xlsx") || lower.ends_with(".xls")) {
        return Err(AppError::validation(
            back,
            "File harus berformat Excel (.xlsx atau .xls).",
        ));
    }
    let Some(bytes) = file_bytes else {
        return Err(AppError::validation(back, "Pilih file Excel yang akan diunggah."));
    };
    if bytes.is_empty() {
        return Err(AppError::validation(back, "File Excel kosong."));
    }
    if bytes.len() > 5 * 1024 * 1024 {
        return Err(AppError::validation(back, "Ukuran file Excel maksimal 5 MB."));
    }
    Ok((kind, file_name, bytes))
}

fn parse_excel_bool(value: &str) -> Option<bool> {
    match value.trim().to_lowercase().as_str() {
        "true" | "1" | "ya" | "y" | "yes" | "aktif" => Some(true),
        "false" | "0" | "tidak" | "t" | "no" | "nonaktif" | "non aktif" => Some(false),
        _ => None,
    }
}

fn join_import_errors(errors: &[String]) -> String {
    let mut parts: Vec<String> = errors.iter().take(5).cloned().collect();
    if errors.len() > 5 {
        parts.push(format!("dan {} baris lainnya", errors.len() - 5));
    }
    let message = parts.join("; ");
    if message.chars().count() > 450 {
        format!("{}...", message.chars().take(450).collect::<String>())
    } else {
        message
    }
}

struct ParsedGuru {
    guru_id: Option<String>,
    nip: Option<String>,
    nama: String,
    jabatan: Option<String>,
    pangkat_golongan: Option<String>,
    max_jam: Option<i32>,
    aktif: Option<bool>,
}

const GURU_COLUMNS: &[(&str, &[&str])] = &[
    ("guru_id", &["guruid", "id", "idguru", "kode", "kodeguru"]),
    ("nip", &["nip", "nuptk", "nipnuptk"]),
    ("nama", &["nama", "namaguru", "namalengkap", "namagurulengkap"]),
    ("jabatan", &["jabatan"]),
    (
        "pangkat_golongan",
        &[
            "pangkatgolongan",
            "pangkat",
            "pangkatgolonganruang",
            "golongan",
            "golonganruang",
            "pangkatgolruang",
        ],
    ),
    (
        "max_jam",
        &["maxjam", "maksimaljam", "jammaksimal", "maksjam", "maksimaljammingguan"],
    ),
    ("aktif", &["aktif", "status", "aktifstatus"]),
];

pub async fn guru_import(
    State(state): State<AppState>,
    headers: HeaderMap,
    multipart: Multipart,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let back = "/guru";
    let (_, file_name, bytes) = read_import_multipart(multipart, back).await?;
    let rows = excel::read_rows(&bytes).map_err(|msg| AppError::validation(back, msg))?;

    let header_idx = rows.iter().position(|row| {
        excel::find_header_column(row, &["nama", "namaguru", "namalengkap", "namagurulengkap"])
            .is_some()
    });
    let Some(header_idx) = header_idx else {
        return Err(AppError::validation(
            back,
            "Baris header tidak ditemukan. Baris pertama Excel harus berisi kolom: guru_id, nip, nama, jabatan, pangkat_golongan, max_jam, aktif.",
        ));
    };
    let header = &rows[header_idx];
    let mut cols: HashMap<&str, usize> = HashMap::new();
    for (key, aliases) in GURU_COLUMNS {
        if let Some(idx) = excel::find_header_column(header, aliases) {
            cols.insert(*key, idx);
        }
    }
    let cell_of = |row: &[String], key: &str| -> String {
        cols.get(key)
            .and_then(|idx| row.get(*idx))
            .map(|value| value.trim().to_string())
            .unwrap_or_default()
    };

    let existing_list = db::list_guru(&state.pool).await?;
    let existing_map: HashMap<String, GuruRow> = existing_list
        .into_iter()
        .map(|g| (g.guru_id.to_uppercase(), g))
        .collect();
    let mut ids: Vec<String> = existing_map.values().map(|g| g.guru_id.clone()).collect();

    let mut parsed: Vec<ParsedGuru> = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    let mut seen_ids: HashSet<String> = HashSet::new();

    for (offset, row) in rows.iter().enumerate().skip(header_idx + 1) {
        if row.iter().all(|cell| cell.trim().is_empty()) {
            continue;
        }
        let excel_row = offset + 1;
        let nama = cell_of(row, "nama");
        if nama.is_empty() {
            errors.push(format!("Baris {excel_row}: nama wajib diisi"));
            continue;
        }
        if nama.chars().count() > 120 {
            errors.push(format!("Baris {excel_row}: nama maksimal 120 karakter"));
            continue;
        }

        let raw_id = cell_of(row, "guru_id").to_uppercase();
        if raw_id.chars().count() > 20 {
            errors.push(format!("Baris {excel_row}: guru_id maksimal 20 karakter"));
            continue;
        }
        if !raw_id.is_empty() && !seen_ids.insert(raw_id.clone()) {
            errors.push(format!("Baris {excel_row}: guru_id {raw_id} duplikat dalam file"));
            continue;
        }

        let nip = {
            let value = cell_of(row, "nip");
            if value.chars().count() > 40 {
                errors.push(format!("Baris {excel_row}: NIP maksimal 40 karakter"));
                continue;
            }
            if value.is_empty() { None } else { Some(value) }
        };
        let jabatan = {
            let value = cell_of(row, "jabatan");
            if value.chars().count() > 120 {
                errors.push(format!("Baris {excel_row}: jabatan maksimal 120 karakter"));
                continue;
            }
            if value.is_empty() { None } else { Some(value) }
        };
        let pangkat_golongan = {
            let value = cell_of(row, "pangkat_golongan");
            if value.chars().count() > 120 {
                errors.push(format!("Baris {excel_row}: pangkat/golongan maksimal 120 karakter"));
                continue;
            }
            if value.is_empty() { None } else { Some(value) }
        };
        let max_jam = {
            let value = cell_of(row, "max_jam");
            if value.is_empty() {
                None
            } else {
                match value.parse::<i32>().ok().filter(|v| (1..=60).contains(v)) {
                    Some(number) => Some(number),
                    None => {
                        errors.push(format!(
                            "Baris {excel_row}: max_jam harus angka bulat 1 sampai 60"
                        ));
                        continue;
                    }
                }
            }
        };
        let aktif = {
            let value = cell_of(row, "aktif");
            if value.is_empty() {
                None
            } else {
                match parse_excel_bool(&value) {
                    Some(flag) => Some(flag),
                    None => {
                        errors.push(format!(
                            "Baris {excel_row}: aktif harus TRUE/FALSE, YA/TIDAK, atau 1/0"
                        ));
                        continue;
                    }
                }
            }
        };

        let guru_id = if raw_id.is_empty() {
            None
        } else {
            Some(match existing_map.get(&raw_id) {
                Some(existing) => existing.guru_id.clone(),
                None => raw_id,
            })
        };
        parsed.push(ParsedGuru {
            guru_id,
            nip,
            nama,
            jabatan,
            pangkat_golongan,
            max_jam,
            aktif,
        });
    }

    if !errors.is_empty() {
        return Err(AppError::validation(back, join_import_errors(&errors)));
    }
    if parsed.is_empty() {
        return Err(AppError::validation(back, "File Excel tidak berisi data guru."));
    }

    for item in parsed.iter_mut() {
        if item.guru_id.is_none() {
            let next = next_id_from(&ids, "G", 3);
            ids.push(next.clone());
            item.guru_id = Some(next);
        }
    }

    let mut added = 0usize;
    let mut updated = 0usize;
    let mut tx = state.pool.begin().await?;
    for item in &parsed {
        let guru_id = item.guru_id.as_deref().unwrap_or_default();
        let existing = existing_map.get(&guru_id.to_uppercase());
        let nip = item
            .nip
            .clone()
            .or_else(|| existing.map(|e| e.nip.clone()))
            .unwrap_or_default();
        let jabatan = item
            .jabatan
            .clone()
            .or_else(|| existing.map(|e| e.jabatan.clone()))
            .unwrap_or_default();
        let pangkat = item
            .pangkat_golongan
            .clone()
            .or_else(|| existing.map(|e| e.pangkat_golongan.clone()))
            .unwrap_or_default();
        let max_jam = item
            .max_jam
            .or_else(|| existing.map(|e| e.max_jam))
            .unwrap_or(24);
        let aktif = item
            .aktif
            .or_else(|| existing.map(|e| e.aktif))
            .unwrap_or(true);

        sqlx::query(
            "INSERT INTO guru (guru_id, nip, nama, jabatan, pangkat_golongan, max_jam, aktif)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (guru_id) DO UPDATE SET
               nip = EXCLUDED.nip,
               nama = EXCLUDED.nama,
               jabatan = EXCLUDED.jabatan,
               pangkat_golongan = EXCLUDED.pangkat_golongan,
               max_jam = EXCLUDED.max_jam,
               aktif = EXCLUDED.aktif",
        )
        .bind(guru_id)
        .bind(&nip)
        .bind(&item.nama)
        .bind(&jabatan)
        .bind(&pangkat)
        .bind(max_jam)
        .bind(aktif)
        .execute(&mut *tx)
        .await?;

        if existing.is_some() {
            updated += 1;
        } else {
            added += 1;
        }
    }
    tx.commit().await?;

    db::audit(
        &state.pool,
        &user.email,
        "IMPORT_GURU",
        &format!("{added} ditambahkan, {updated} diperbarui · {file_name}"),
    )
    .await?;
    Ok(redirect_flash(
        back,
        "success",
        &format!(
            "Import guru selesai: {added} ditambahkan, {updated} diperbarui dari {file_name}."
        ),
    ))
}

/* -------------------------- Kelas & Mapel -------------------------- */

#[derive(Clone, Copy)]
enum RefKind {
    Kelas,
    Mapel,
}

impl RefKind {
    fn parse(value: &str) -> Option<Self> {
        match value.trim() {
            "kelas" => Some(Self::Kelas),
            "mapel" => Some(Self::Mapel),
            _ => None,
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Kelas => "Kelas",
            Self::Mapel => "Mata pelajaran",
        }
    }

    fn max_length(self) -> usize {
        match self {
            Self::Kelas => 60,
            Self::Mapel => 80,
        }
    }

    fn table(self) -> &'static str {
        match self {
            Self::Kelas => "kelas",
            Self::Mapel => "mapel",
        }
    }

    fn penugasan_column(self) -> &'static str {
        match self {
            Self::Kelas => "kelas",
            Self::Mapel => "mapel",
        }
    }

    fn log_prefix(self) -> &'static str {
        match self {
            Self::Kelas => "KELAS",
            Self::Mapel => "MAPEL",
        }
    }
}

#[derive(Template)]
#[template(path = "kelas_mapel.html")]
pub struct KelasMapelTemplate {
    pub base: crate::web::BaseCtx,
    pub kelas: Vec<String>,
    pub mapel: Vec<String>,
    pub kelas_count: usize,
    pub mapel_count: usize,
}

#[derive(Deserialize)]
pub struct ReferensiForm {
    kind: Option<String>,
    mode: Option<String>,
    nama: Option<String>,
    original: Option<String>,
}

#[derive(Deserialize)]
pub struct ReferensiDeleteForm {
    kind: Option<String>,
    nama: Option<String>,
}

async fn list_names(pool: &PgPool, kind: RefKind) -> Result<Vec<String>, sqlx::Error> {
    let sql = match kind {
        RefKind::Kelas => "SELECT nama FROM kelas ORDER BY lower(nama)",
        RefKind::Mapel => "SELECT nama FROM mapel ORDER BY lower(nama)",
    };
    let rows: Vec<(String,)> = sqlx::query_as(sql).fetch_all(pool).await?;
    Ok(rows.into_iter().map(|(name,)| name).collect())
}

pub async fn kelas_mapel_page(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let settings = Settings::load(&state.pool).await?;
    let kelas = list_names(&state.pool, RefKind::Kelas).await?;
    let mapel = list_names(&state.pool, RefKind::Mapel).await?;
    let kelas_count = kelas.len();
    let mapel_count = mapel.len();
    let base = base_ctx(&user, "kelas-mapel", "Kelas & Mapel", &settings, &headers);
    render(KelasMapelTemplate {
        base,
        kelas,
        mapel,
        kelas_count,
        mapel_count,
    })
}

pub async fn referensi_save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<ReferensiForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let Some(kind) = RefKind::parse(&form.kind.unwrap_or_default()) else {
        return Err(AppError::validation("/kelas-mapel", "Jenis master data tidak dikenal."));
    };
    let back = "/kelas-mapel";
    let mode = form.mode.unwrap_or_default();
    let is_edit = mode.trim() == "edit";
    let nama = trim_field(form.nama);
    let original = trim_field(form.original);
    if nama.is_empty() {
        return Err(AppError::validation(back, format!("{} wajib diisi.", kind.label())));
    }
    if nama.chars().count() > kind.max_length() {
        return Err(AppError::validation(
            back,
            format!("{} maksimal {} karakter.", kind.label(), kind.max_length()),
        ));
    }
    let names = list_names(&state.pool, kind).await?;
    let duplicate = names
        .iter()
        .any(|name| name.to_lowercase() == nama.to_lowercase());

    if !is_edit {
        if duplicate {
            return Err(AppError::validation(
                back,
                format!("{} \"{nama}\" sudah ada.", kind.label()),
            ));
        }
        let sql = match kind {
            RefKind::Kelas => "INSERT INTO kelas (nama) VALUES ($1)",
            RefKind::Mapel => "INSERT INTO mapel (nama) VALUES ($1)",
        };
        sqlx::query(sql).bind(&nama).execute(&state.pool).await?;
        db::audit(
            &state.pool,
            &user.email,
            &format!("TAMBAH_{}", kind.log_prefix()),
            &nama,
        )
        .await?;
        return Ok(redirect_flash(
            back,
            "success",
            &format!("{} {nama} ditambahkan.", kind.label()),
        ));
    }

    if original.is_empty() {
        return Err(AppError::validation(back, "Data yang akan diubah tidak ditemukan."));
    }
    let existing = names
        .iter()
        .find(|name| name.trim() == original.trim())
        .cloned();
    let Some(existing) = existing else {
        return Err(AppError::validation(
            back,
            format!("{} \"{original}\" tidak ditemukan.", kind.label()),
        ));
    };
    if existing == nama {
        return Ok(redirect_flash(back, "info", "Tidak ada perubahan."));
    }
    if duplicate && existing.to_lowercase() != nama.to_lowercase() {
        return Err(AppError::validation(
            back,
            format!("{} \"{nama}\" sudah ada.", kind.label()),
        ));
    }
    let update_sql = match kind {
        RefKind::Kelas => "UPDATE kelas SET nama = $1 WHERE nama = $2",
        RefKind::Mapel => "UPDATE mapel SET nama = $1 WHERE nama = $2",
    };
    let cascade_sql = match kind {
        RefKind::Kelas => "UPDATE penugasan SET kelas = $1 WHERE lower(kelas) = lower($2)",
        RefKind::Mapel => "UPDATE penugasan SET mapel = $1 WHERE lower(mapel) = lower($2)",
    };
    let mut tx = state.pool.begin().await?;
    sqlx::query(update_sql)
        .bind(&nama)
        .bind(&existing)
        .execute(&mut *tx)
        .await?;
    sqlx::query(cascade_sql)
        .bind(&nama)
        .bind(&existing)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    db::audit(
        &state.pool,
        &user.email,
        &format!("UBAH_{}", kind.log_prefix()),
        &format!("{existing} → {nama}"),
    )
    .await?;
    Ok(redirect_flash(
        back,
        "success",
        &format!("{} diperbarui menjadi {nama}.", kind.label()),
    ))
}

pub async fn referensi_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Form(form): Form<ReferensiDeleteForm>,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let back = "/kelas-mapel";
    let Some(kind) = RefKind::parse(&form.kind.unwrap_or_default()) else {
        return Err(AppError::validation(back, "Jenis master data tidak dikenal."));
    };
    let target = form.nama.unwrap_or_default().trim().to_string();
    if target.is_empty() {
        return Err(AppError::validation(back, format!("{} tidak valid.", kind.label())));
    }
    let names = list_names(&state.pool, kind).await?;
    let Some(existing) = names.iter().find(|name| name.trim() == target).cloned() else {
        return Err(AppError::validation(
            back,
            format!("{} \"{target}\" tidak ditemukan.", kind.label()),
        ));
    };
    let count_sql = format!(
        "SELECT COUNT(*) FROM penugasan WHERE lower({}) = lower($1)",
        kind.penugasan_column()
    );
    let used: (i64,) = sqlx::query_as(&count_sql)
        .bind(&existing)
        .fetch_one(&state.pool)
        .await?;
    if used.0 > 0 {
        return Err(AppError::validation(
            back,
            format!(
                "{} ini masih dipakai pada {} baris penugasan. Hapus atau ubah penugasannya terlebih dahulu.",
                kind.label(),
                used.0
            ),
        ));
    }
    let delete_sql = match kind {
        RefKind::Kelas => "DELETE FROM kelas WHERE nama = $1",
        RefKind::Mapel => "DELETE FROM mapel WHERE nama = $1",
    };
    sqlx::query(delete_sql)
        .bind(&existing)
        .execute(&state.pool)
        .await?;
    db::audit(
        &state.pool,
        &user.email,
        &format!("HAPUS_{}", kind.log_prefix()),
        &existing,
    )
    .await?;
    Ok(redirect_flash(
        back,
        "success",
        &format!("{} {existing} dihapus.", kind.label()),
    ))
}

pub async fn referensi_import(
    State(state): State<AppState>,
    headers: HeaderMap,
    multipart: Multipart,
) -> Result<Response, AppError> {
    let user = auth::require_user(&state.pool, &headers).await?;
    auth::require_role(&user, &[Role::AdminKurikulum])?;
    let back = "/kelas-mapel";
    let (kind_raw, file_name, bytes) = read_import_multipart(multipart, back).await?;
    let Some(kind) = RefKind::parse(&kind_raw) else {
        return Err(AppError::validation(back, "Jenis master data tidak dikenal."));
    };
    let rows = excel::read_rows(&bytes).map_err(|msg| AppError::validation(back, msg))?;

    let aliases: &[&str] = match kind {
        RefKind::Kelas => &["nama", "kelas", "namakelas"],
        RefKind::Mapel => &["nama", "mapel", "matapelajaran", "namamapel"],
    };

    let first_idx = rows
        .iter()
        .position(|row| row.iter().any(|cell| !cell.trim().is_empty()));
    let Some(first_idx) = first_idx else {
        return Err(AppError::validation(back, "File Excel kosong."));
    };
    let first_row = &rows[first_idx];
    let header_col = excel::find_header_column(first_row, aliases);
    let col = header_col.unwrap_or(0);
    let data_start = if header_col.is_some() { first_idx + 1 } else { first_idx };

    let existing = list_names(&state.pool, kind).await?;
    let mut seen: HashSet<String> = existing
        .iter()
        .map(|name| name.trim().to_lowercase())
        .collect();

    let mut to_add: Vec<String> = Vec::new();
    let mut skipped = 0usize;
    let mut errors: Vec<String> = Vec::new();
    let mut total_data_rows = 0usize;

    for (offset, row) in rows.iter().enumerate().skip(data_start) {
        let Some(raw) = row.get(col) else { continue };
        let name = raw.trim().to_string();
        if name.is_empty() {
            continue;
        }
        total_data_rows += 1;
        let excel_row = offset + 1;
        if name.chars().count() > kind.max_length() {
            errors.push(format!(
                "Baris {excel_row}: {} maksimal {} karakter",
                kind.label(),
                kind.max_length()
            ));
            continue;
        }
        if !seen.insert(name.to_lowercase()) {
            skipped += 1;
            continue;
        }
        to_add.push(name);
    }

    if !errors.is_empty() {
        return Err(AppError::validation(back, join_import_errors(&errors)));
    }
    if total_data_rows == 0 {
        return Err(AppError::validation(
            back,
            format!(
                "File Excel tidak berisi data {}. Letakkan nama di kolom pertama.",
                kind.label().to_lowercase()
            ),
        ));
    }

    let added = to_add.len();
    if added > 0 {
        let insert_sql = match kind {
            RefKind::Kelas => "INSERT INTO kelas (nama) VALUES ($1)",
            RefKind::Mapel => "INSERT INTO mapel (nama) VALUES ($1)",
        };
        let mut tx = state.pool.begin().await?;
        for name in &to_add {
            sqlx::query(insert_sql)
                .bind(name)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        db::audit(
            &state.pool,
            &user.email,
            &format!("IMPORT_{}", kind.log_prefix()),
            &format!("{added} ditambahkan, {skipped} dilewati · {file_name}"),
        )
        .await?;
    }

    Ok(redirect_flash(
        back,
        "success",
        &format!(
            "Import {} selesai: {added} ditambahkan, {skipped} sudah ada dilewati.",
            kind.label().to_lowercase()
        ),
    ))
}
