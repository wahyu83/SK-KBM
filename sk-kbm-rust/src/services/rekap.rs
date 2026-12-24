use std::collections::{HashMap, HashSet};

use crate::models::{GuruRow, PenugasanRow};
use crate::services::period::{format_jp_number, semester_label};
use crate::services::workload::parse_jp_tambahan;

#[derive(Clone, Debug)]
pub struct RekapSummary {
    pub total_kelas: usize,
    pub total_guru: usize,
    pub total_mapel: usize,
    pub total_baris: usize,
    pub total_jp: String,
    pub total_jp_tambahan: String,
    pub total_jp_efektif: String,
}

#[derive(Clone, Debug)]
pub struct RekapPerKelas {
    pub kelas: String,
    pub jumlah_mapel: usize,
    pub jumlah_guru: usize,
    pub jp: String,
    pub jumlah_baris: usize,
}

#[derive(Clone, Debug)]
pub struct RekapPerMapel {
    pub mapel: String,
    pub jumlah_kelas: usize,
    pub jumlah_guru: usize,
    pub jp: String,
    pub jumlah_baris: usize,
}

#[derive(Clone, Debug)]
pub struct RekapPerGuru {
    pub guru_id: String,
    pub nama: String,
    pub nip: String,
    pub jumlah_mapel: usize,
    pub jumlah_kelas: usize,
    pub jp_mengajar: String,
    pub jp_tambahan: String,
    pub total_jp: String,
    pub jumlah_baris: usize,
}

#[derive(Clone, Debug)]
pub struct RekapData {
    pub tahun_ajaran: String,
    pub semester: String,
    pub semester_label: String,
    pub summary: RekapSummary,
    pub per_kelas: Vec<RekapPerKelas>,
    pub per_mapel: Vec<RekapPerMapel>,
    pub per_guru: Vec<RekapPerGuru>,
}

struct KelasAgg {
    kelas: String,
    mapel: HashSet<String>,
    guru: HashSet<String>,
    jp: f64,
    baris: usize,
}

struct MapelAgg {
    mapel: String,
    kelas: HashSet<String>,
    guru: HashSet<String>,
    jp: f64,
    baris: usize,
}

struct GuruAgg {
    guru_id: String,
    nama: String,
    nip: String,
    mapel: HashSet<String>,
    kelas: HashSet<String>,
    jp_mengajar: f64,
    jp_tambahan: f64,
    baris: usize,
}

pub fn build_rekap_data(
    tahun_ajaran: &str,
    semester: &str,
    rows: &[PenugasanRow],
    gurus: &[GuruRow],
) -> RekapData {
    let guru_map: HashMap<String, &GuruRow> = gurus
        .iter()
        .map(|g| (g.guru_id.to_uppercase(), g))
        .collect();

    let mut kelas_map: HashMap<String, KelasAgg> = HashMap::new();
    let mut mapel_map: HashMap<String, MapelAgg> = HashMap::new();
    let mut guru_agg: HashMap<String, GuruAgg> = HashMap::new();
    let mut total_jp = 0.0;
    let mut total_tambahan = 0.0;

    for row in rows {
        let jp = row.jp as f64;
        let tambahan = parse_jp_tambahan(&row.tugas_tambahan);
        total_jp += jp;
        total_tambahan += tambahan;

        let kelas_label = if row.kelas.trim().is_empty() {
            "Tanpa kelas".to_string()
        } else {
            row.kelas.trim().to_string()
        };
        let kelas_key = kelas_label.to_lowercase();
        let mapel_label = if row.mapel.trim().is_empty() {
            "Tanpa mapel".to_string()
        } else {
            row.mapel.trim().to_string()
        };
        let mapel_key = mapel_label.to_lowercase();
        let guru_id = row.guru_id.trim().to_uppercase();
        let guru_label = if row.nama_guru.trim().is_empty() {
            "Tanpa guru".to_string()
        } else {
            row.nama_guru.trim().to_string()
        };
        let guru_key = if guru_id.is_empty() {
            format!("nama:{}", guru_label.to_lowercase())
        } else {
            guru_id.clone()
        };

        let kelas = kelas_map.entry(kelas_key.clone()).or_insert_with(|| KelasAgg {
            kelas: kelas_label.clone(),
            mapel: HashSet::new(),
            guru: HashSet::new(),
            jp: 0.0,
            baris: 0,
        });
        kelas.mapel.insert(mapel_key.clone());
        kelas.guru.insert(guru_key.clone());
        kelas.jp += jp;
        kelas.baris += 1;

        let mapel = mapel_map.entry(mapel_key.clone()).or_insert_with(|| MapelAgg {
            mapel: mapel_label.clone(),
            kelas: HashSet::new(),
            guru: HashSet::new(),
            jp: 0.0,
            baris: 0,
        });
        mapel.kelas.insert(kelas_key.clone());
        mapel.guru.insert(guru_key.clone());
        mapel.jp += jp;
        mapel.baris += 1;

        let guru_row = guru_agg.entry(guru_key.clone()).or_insert_with(|| {
            let info = guru_map.get(&guru_id).copied();
            GuruAgg {
                guru_id: guru_id.clone(),
                nama: guru_label.clone(),
                nip: info.map(|g| g.nip.clone()).unwrap_or_default(),
                mapel: HashSet::new(),
                kelas: HashSet::new(),
                jp_mengajar: 0.0,
                jp_tambahan: 0.0,
                baris: 0,
            }
        });
        guru_row.mapel.insert(mapel_key.clone());
        guru_row.kelas.insert(kelas_key.clone());
        guru_row.jp_mengajar += jp;
        guru_row.jp_tambahan += tambahan;
        guru_row.baris += 1;
    }

    let mut per_kelas: Vec<RekapPerKelas> = kelas_map
        .into_values()
        .map(|item| RekapPerKelas {
            kelas: item.kelas,
            jumlah_mapel: item.mapel.len(),
            jumlah_guru: item.guru.len(),
            jp: format_jp_number(item.jp),
            jumlah_baris: item.baris,
        })
        .collect();
    per_kelas.sort_by(|a, b| a.kelas.to_lowercase().cmp(&b.kelas.to_lowercase()));

    let mut per_mapel: Vec<RekapPerMapel> = mapel_map
        .into_values()
        .map(|item| RekapPerMapel {
            mapel: item.mapel,
            jumlah_kelas: item.kelas.len(),
            jumlah_guru: item.guru.len(),
            jp: format_jp_number(item.jp),
            jumlah_baris: item.baris,
        })
        .collect();
    per_mapel.sort_by(|a, b| a.mapel.to_lowercase().cmp(&b.mapel.to_lowercase()));

    let mut per_guru: Vec<(f64, RekapPerGuru)> = guru_agg
        .into_values()
        .map(|item| {
            let total = item.jp_mengajar + item.jp_tambahan;
            (
                total,
                RekapPerGuru {
                    guru_id: item.guru_id,
                    nama: item.nama,
                    nip: item.nip,
                    jumlah_mapel: item.mapel.len(),
                    jumlah_kelas: item.kelas.len(),
                    jp_mengajar: format_jp_number(item.jp_mengajar),
                    jp_tambahan: format_jp_number(item.jp_tambahan),
                    total_jp: format_jp_number(total),
                    jumlah_baris: item.baris,
                },
            )
        })
        .collect();
    per_guru.sort_by(|a, b| {
        b.0.partial_cmp(&a.0)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.1.nama.to_lowercase().cmp(&b.1.nama.to_lowercase()))
    });
    let per_guru = per_guru.into_iter().map(|(_, row)| row).collect::<Vec<_>>();

    let summary = RekapSummary {
        total_kelas: per_kelas.len(),
        total_guru: guru_agg_len(&per_guru),
        total_mapel: per_mapel.len(),
        total_baris: rows.len(),
        total_jp: format_jp_number(total_jp),
        total_jp_tambahan: format_jp_number(total_tambahan),
        total_jp_efektif: format_jp_number(total_jp + total_tambahan),
    };

    RekapData {
        tahun_ajaran: tahun_ajaran.to_string(),
        semester: semester.to_string(),
        semester_label: semester_label(semester).to_string(),
        summary,
        per_kelas,
        per_mapel,
        per_guru,
    }
}

fn guru_agg_len(per_guru: &[RekapPerGuru]) -> usize {
    per_guru.len()
}
