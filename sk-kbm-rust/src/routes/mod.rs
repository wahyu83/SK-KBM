use sqlx::PgPool;

use crate::config::Config;

pub mod arsip;
pub mod auth;
pub mod cetak_sk;
pub mod dashboard;
pub mod files;
pub mod master;
pub mod password;
pub mod pengaturan;
pub mod penugasan;
pub mod portal;
pub mod rekap;
pub mod upload;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Config,
}

#[derive(Clone, Debug)]
pub struct SemOption {
    pub value: String,
    pub label: String,
    pub selected: bool,
}

pub fn sem_options(default_semester: &str, selected: &str) -> Vec<SemOption> {
    let default_sem = if default_semester.trim() == "2" { "2" } else { "1" };
    let selected_sem = if selected.trim() == "2" { "2" } else { "1" };
    let _ = default_sem;
    vec![
        SemOption {
            value: "1".to_string(),
            label: "1 · Ganjil".to_string(),
            selected: selected_sem == "1",
        },
        SemOption {
            value: "2".to_string(),
            label: "2 · Genap".to_string(),
            selected: selected_sem == "2",
        },
    ]
}

pub fn trim_field(value: Option<String>) -> String {
    value.unwrap_or_default().trim().to_string()
}
