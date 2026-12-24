use std::cmp::Ordering;
use std::collections::HashMap;

use chrono::{Datelike, NaiveDate};

use crate::models::{GuruRow, PenugasanRow};
use crate::services::period::{format_jp_number, BULAN_ROMAWI};
use crate::services::workload::{clean_tugas_tambahan_label, parse_jp_tambahan};

#[derive(Clone, Debug)]
pub struct SkRow {
    pub mapel: String,
    pub kelas: String,
    pub jp: f64,
}

#[derive(Clone, Debug)]
pub struct SkBlock {
    pub guru_id: String,
    pub nip: String,
    pub nama_guru: String,
    pub jabatan: String,
    pub pangkat_golongan: String,
    pub tugas_tambahan: Vec<String>,
    pub rows: Vec<SkRow>,
    pub total_jp_mengajar: f64,
    pub total_jp_tambahan: f64,
    pub total_jp: f64,
    pub tugas_tambahan_text: String,
}

#[derive(Clone, Debug)]
pub struct SkLine {
    pub text: String,
    pub bold: bool,
}

#[derive(Clone, Debug)]
pub struct MapelEntry {
    pub kelas: String,
    pub jp: f64,
}

#[derive(Clone, Debug)]
pub struct MapelGroup {
    pub mapel: String,
    pub entries: Vec<MapelEntry>,
    pub total: f64,
}

fn split_numeric_suffix(value: &str) -> (String, Option<u64>) {
    let trimmed = value.trim().to_uppercase();
    let bytes = trimmed.as_bytes();
    let mut start = bytes.len();
    while start > 0 && bytes[start - 1].is_ascii_digit() {
        start -= 1;
    }
    if start == bytes.len() {
        return (trimmed, None);
    }
    let prefix = trimmed[..start].to_string();
    let number = trimmed[start..].parse::<u64>().ok();
    (prefix, number)
}

pub fn compare_guru_id(a: &str, b: &str) -> Ordering {
    let ua = a.trim().to_uppercase();
    let ub = b.trim().to_uppercase();
    let (pa, na) = split_numeric_suffix(&ua);
    let (pb, nb) = split_numeric_suffix(&ub);
    if pa == pb {
        if let (Some(na), Some(nb)) = (na, nb) {
            let diff = na.cmp(&nb);
            if diff != Ordering::Equal {
                return diff;
            }
        }
    }
    ua.cmp(&ub)
}

pub fn build_blocks(rows: &[PenugasanRow], gurus: &[GuruRow]) -> Vec<SkBlock> {
    let mut sorted = rows.to_vec();
    sorted.sort_by(|a, b| {
        compare_guru_id(&a.guru_id, &b.guru_id)
            .then_with(|| a.kelas.to_lowercase().cmp(&b.kelas.to_lowercase()))
            .then_with(|| a.mapel.to_lowercase().cmp(&b.mapel.to_lowercase()))
    });

    let guru_map: HashMap<String, &GuruRow> = gurus
        .iter()
        .map(|g| (g.guru_id.to_uppercase(), g))
        .collect();

    let mut blocks: Vec<SkBlock> = Vec::new();
    let mut index_by_id: HashMap<String, usize> = HashMap::new();

    for row in sorted {
        let key = row.guru_id.to_uppercase();
        let idx = match index_by_id.get(&key) {
            Some(idx) => *idx,
            None => {
                let idx = blocks.len();
                index_by_id.insert(key.clone(), idx);
                blocks.push(SkBlock {
                    guru_id: row.guru_id.clone(),
                    nip: String::new(),
                    nama_guru: row.nama_guru.clone(),
                    jabatan: String::new(),
                    pangkat_golongan: String::new(),
                    tugas_tambahan: Vec::new(),
                    rows: Vec::new(),
                    total_jp_mengajar: 0.0,
                    total_jp_tambahan: 0.0,
                    total_jp: 0.0,
                    tugas_tambahan_text: String::new(),
                });
                idx
            }
        };
        let block = &mut blocks[idx];
        block.rows.push(SkRow {
            mapel: row.mapel.trim().to_string(),
            kelas: row.kelas.trim().to_string(),
            jp: row.jp as f64,
        });
        block.total_jp_mengajar += row.jp as f64;
        block.total_jp_tambahan += parse_jp_tambahan(&row.tugas_tambahan);
        let tugas = clean_tugas_tambahan_label(&row.tugas_tambahan);
        if !tugas.is_empty() && !block.tugas_tambahan.contains(&tugas) {
            block.tugas_tambahan.push(tugas);
        }
    }

    for block in blocks.iter_mut() {
        if let Some(guru) = guru_map.get(&block.guru_id.to_uppercase()) {
            if !guru.nama.trim().is_empty() {
                block.nama_guru = guru.nama.trim().to_string();
            }
            block.nip = guru.nip.trim().to_string();
            block.jabatan = guru.jabatan.trim().to_string();
            block.pangkat_golongan = guru.pangkat_golongan.trim().to_string();
        }
        block.tugas_tambahan_text = block.tugas_tambahan.join(", ");
        block.total_jp = block.total_jp_mengajar + block.total_jp_tambahan;
    }

    blocks.sort_by(|a, b| compare_guru_id(&a.guru_id, &b.guru_id));
    blocks
}

pub fn group_rows_by_mapel(rows: &[SkRow]) -> Vec<MapelGroup> {
    let mut groups: Vec<MapelGroup> = Vec::new();
    let mut order: HashMap<String, usize> = HashMap::new();

    for item in rows {
        let mapel = if item.mapel.trim().is_empty() {
            "-".to_string()
        } else {
            item.mapel.trim().to_string()
        };
        let kelas = if item.kelas.trim().is_empty() {
            "-".to_string()
        } else {
            item.kelas.trim().to_string()
        };
        let jp = item.jp;
        let idx = match order.get(&mapel) {
            Some(idx) => *idx,
            None => {
                let idx = groups.len();
                order.insert(mapel.clone(), idx);
                groups.push(MapelGroup {
                    mapel,
                    entries: Vec::new(),
                    total: 0.0,
                });
                idx
            }
        };
        let group = &mut groups[idx];
        if let Some(entry) = group.entries.iter_mut().find(|e| e.kelas == kelas) {
            entry.jp += jp;
        } else {
            group.entries.push(MapelEntry { kelas, jp });
        }
        group.total += jp;
    }

    groups.sort_by(|a, b| a.mapel.to_lowercase().cmp(&b.mapel.to_lowercase()));
    groups
}

pub fn format_mapel_line(group: &MapelGroup) -> String {
    if group.entries.len() == 1 {
        let entry = &group.entries[0];
        return format!(
            "{} – {} – {}JP",
            group.mapel,
            entry.kelas,
            format_jp_number(entry.jp)
        );
    }
    let first_jp = group.entries.first().map(|e| e.jp).unwrap_or(0.0);
    let same_jp = group.entries.iter().all(|e| (e.jp - first_jp).abs() < f64::EPSILON);
    if same_jp {
        let classes = group
            .entries
            .iter()
            .map(|e| e.kelas.as_str())
            .collect::<Vec<_>>()
            .join(", ");
        format!(
            "{} – {} – {}JP",
            group.mapel,
            classes,
            format_jp_number(group.total)
        )
    } else {
        let classes = group
            .entries
            .iter()
            .map(|e| format!("{} ({}JP)", e.kelas, format_jp_number(e.jp)))
            .collect::<Vec<_>>()
            .join(", ");
        format!(
            "{} – {} – {}JP",
            group.mapel,
            classes,
            format_jp_number(group.total)
        )
    }
}

pub fn build_box_lines(block: &SkBlock) -> Vec<SkLine> {
    let mut lines = Vec::new();
    lines.push(SkLine {
        text: if block.nama_guru.is_empty() {
            "-".to_string()
        } else {
            block.nama_guru.clone()
        },
        bold: true,
    });
    lines.push(SkLine {
        text: format!(
            "NIP. {}",
            if block.nip.is_empty() { "-" } else { block.nip.as_str() }
        ),
        bold: false,
    });
    lines.push(SkLine {
        text: format!(
            "Jabatan : {}",
            if block.jabatan.is_empty() { "-" } else { block.jabatan.as_str() }
        ),
        bold: false,
    });
    lines.push(SkLine {
        text: format!(
            "Pangkat / Golongan ruang : {}",
            if block.pangkat_golongan.is_empty() {
                "-"
            } else {
                block.pangkat_golongan.as_str()
            }
        ),
        bold: false,
    });
    lines.push(SkLine {
        text: "Beban Mengajar".to_string(),
        bold: false,
    });

    for group in group_rows_by_mapel(&block.rows) {
        lines.push(SkLine {
            text: format_mapel_line(&group),
            bold: false,
        });
    }

    lines.push(SkLine {
        text: format!(
            "Total Beban Mengajar {} JP",
            format_jp_number(block.total_jp_mengajar)
        ),
        bold: false,
    });
    if !block.tugas_tambahan_text.is_empty() {
        lines.push(SkLine {
            text: format!("Tugas Tambahan : {}", block.tugas_tambahan_text),
            bold: false,
        });
        lines.push(SkLine {
            text: format!(
                "Beban Mengajar dan Tugas Tambahan {}JP",
                format_jp_number(block.total_jp)
            ),
            bold: false,
        });
    }
    lines
}

pub fn next_nomor_sk(date: NaiveDate, existing_numbers: &[String]) -> String {
    let roman = BULAN_ROMAWI[(date.month() - 1) as usize];
    let year = date.year();
    let mut max = 0u64;
    for number in existing_numbers {
        let parts: Vec<&str> = number.trim().split('/').collect();
        if parts.len() != 4 {
            continue;
        }
        if !parts[0].chars().all(|c| c.is_ascii_digit()) || parts[0].is_empty() {
            continue;
        }
        if !parts[1].eq_ignore_ascii_case("SK-KBM") {
            continue;
        }
        if !parts[2].chars().all(|c| matches!(c, 'I' | 'V' | 'X')) || parts[2].is_empty() {
            continue;
        }
        if parts[3].len() != 4 || !parts[3].chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        let parsed_year = parts[3].parse::<i32>().ok();
        if parsed_year != Some(year) {
            continue;
        }
        if !parts[2].eq_ignore_ascii_case(roman) {
            continue;
        }
        if let Ok(value) = parts[0].parse::<u64>() {
            max = max.max(value);
        }
    }
    format!("{:03}/SK-KBM/{}/{}", max + 1, roman, year)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_row(id: &str, guru_id: &str, mapel: &str, kelas: &str, jp: i32) -> PenugasanRow {
        PenugasanRow {
            id: id.to_string(),
            guru_id: guru_id.to_string(),
            nama_guru: "Guru".to_string(),
            mapel: mapel.to_string(),
            kelas: kelas.to_string(),
            jp,
            tugas_tambahan: String::new(),
            tahun_ajaran: "2026/2027".to_string(),
            semester: 1,
            catatan: String::new(),
        }
    }

    #[test]
    fn compares_guru_ids_naturally() {
        assert_eq!(compare_guru_id("G2", "G10"), Ordering::Less);
        assert_eq!(compare_guru_id("G001", "G001"), Ordering::Equal);
    }

    #[test]
    fn merges_classes_with_same_mapel() {
        let rows = vec![
            sample_row("1", "G1", "Bahasa Inggris", "XI TKJ 1", 4),
            sample_row("2", "G1", "Bahasa Inggris", "XI TKJ 2", 4),
            sample_row("3", "G1", "Bahasa Indonesia", "X TKJ 1", 2),
        ];
        let groups = group_rows_by_mapel(
            &rows
                .into_iter()
                .map(|r| SkRow {
                    mapel: r.mapel,
                    kelas: r.kelas,
                    jp: r.jp as f64,
                })
                .collect::<Vec<_>>(),
        );
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0].mapel, "Bahasa Indonesia");
        assert_eq!(format_mapel_line(&groups[1]), "Bahasa Inggris – XI TKJ 1, XI TKJ 2 – 8JP");
    }

    #[test]
    fn numbers_sk_per_month() {
        let date = NaiveDate::from_ymd_opt(2026, 12, 10).unwrap();
        let existing = vec![
            "001/SK-KBM/XII/2026".to_string(),
            "004/SK-KBM/XII/2026".to_string(),
            "009/SK-KBM/XI/2026".to_string(),
            "002/SK-KBM/XII/2025".to_string(),
        ];
        assert_eq!(next_nomor_sk(date, &existing), "005/SK-KBM/XII/2026");
    }
}
