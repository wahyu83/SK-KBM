use chrono::{DateTime, NaiveDate, Utc};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    AdminKurikulum,
    KepalaSekolah,
    TataUsaha,
    Guru,
}

impl Role {
    pub fn from_db(value: &str) -> Option<Self> {
        match value.trim() {
            "ADMIN_KURIKULUM" => Some(Self::AdminKurikulum),
            "KEPALA_SEKOLAH" => Some(Self::KepalaSekolah),
            "TATA_USAHA" => Some(Self::TataUsaha),
            "GURU" => Some(Self::Guru),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::AdminKurikulum => "ADMIN_KURIKULUM",
            Self::KepalaSekolah => "KEPALA_SEKOLAH",
            Self::TataUsaha => "TATA_USAHA",
            Self::Guru => "GURU",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::AdminKurikulum => "Admin Kurikulum",
            Self::KepalaSekolah => "Kepala Sekolah",
            Self::TataUsaha => "Tata Usaha",
            Self::Guru => "Guru",
        }
    }

    pub fn home_path(self) -> &'static str {
        match self {
            Self::Guru => "/portal",
            Self::TataUsaha => "/arsip",
            Self::AdminKurikulum | Self::KepalaSekolah => "/dashboard",
        }
    }

    pub fn can_access(self, allowed: &[Role]) -> bool {
        allowed.is_empty() || allowed.contains(&self)
    }
}

#[derive(Clone, Debug)]
pub struct SessionUser {
    pub email: String,
    pub nama: String,
    pub role: Role,
    pub guru_id: Option<String>,
}

impl SessionUser {
    pub fn role_label(&self) -> &'static str {
        self.role.label()
    }

    pub fn initials(&self) -> String {
        let parts: Vec<&str> = self.nama.split_whitespace().filter(|p| !p.is_empty()).collect();
        let mut out = String::new();
        if let Some(first) = parts.first().and_then(|p| p.chars().next()) {
            out.push(first);
        }
        if let Some(second) = parts.get(1).and_then(|p| p.chars().next()) {
            out.push(second);
        }
        if out.is_empty() {
            "?".to_string()
        } else {
            out.to_uppercase()
        }
    }
}

#[derive(Clone, Debug, sqlx::FromRow)]
pub struct GuruRow {
    pub guru_id: String,
    pub nip: String,
    pub nama: String,
    pub jabatan: String,
    pub pangkat_golongan: String,
    pub max_jam: i32,
    pub aktif: bool,
}

#[derive(Clone, Debug, sqlx::FromRow)]
pub struct PenugasanRow {
    pub id: String,
    pub guru_id: String,
    pub nama_guru: String,
    pub mapel: String,
    pub kelas: String,
    pub jp: i32,
    pub tugas_tambahan: String,
    pub tahun_ajaran: String,
    pub semester: i16,
    pub catatan: String,
}

#[derive(Clone, Debug, sqlx::FromRow)]
pub struct ArsipRow {
    pub id: String,
    pub tahun_ajaran: String,
    pub semester: i16,
    pub jenis: String,
    pub nomor_sk: String,
    pub tanggal_sk: NaiveDate,
    pub status: String,
    pub file_key: Option<String>,
    pub signed_file_key: Option<String>,
    pub uploaded_by: String,
    pub uploaded_at: DateTime<Utc>,
    pub catatan: String,
}

impl ArsipRow {
    pub fn can_approve(&self) -> bool {
        self.status == "DRAFT"
    }

    pub fn final_key(&self) -> Option<&str> {
        self.signed_file_key
            .as_deref()
            .filter(|key| !key.is_empty())
            .or_else(|| self.file_key.as_deref().filter(|key| !key.is_empty()))
    }
}

#[derive(Clone, Debug, sqlx::FromRow)]
pub struct UserRow {
    pub id: i64,
    pub email: String,
    pub nama: String,
    pub password_hash: String,
    pub role: String,
    pub guru_id: Option<String>,
    pub aktif: bool,
    pub updated_at: DateTime<Utc>,
}

#[derive(Clone, Debug, sqlx::FromRow)]
pub struct AuditRow {
    pub id: i64,
    pub waktu: DateTime<Utc>,
    pub email: String,
    pub aksi: String,
    pub detail: String,
}

pub const JENIS_SK: [&str; 3] = ["SK_KBM", "SK_TUGAS_TAMBAHAN", "LAINNYA"];
pub const STATUS_ARSIP: [&str; 3] = ["DRAFT", "APPROVED", "SIGNED"];

pub fn jenis_label(jenis: &str) -> &'static str {
    match jenis {
        "SK_KBM" => "SK KBM",
        "SK_TUGAS_TAMBAHAN" => "SK Tugas Tambahan",
        "LAINNYA" => "Lainnya",
        _ => "SK KBM",
    }
}

pub fn status_label(status: &str) -> &'static str {
    match status {
        "DRAFT" => "Draft",
        "APPROVED" => "Approved",
        "SIGNED" => "Signed",
        _ => "Draft",
    }
}
