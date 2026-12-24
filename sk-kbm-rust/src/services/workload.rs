use std::collections::HashMap;

use crate::models::{GuruRow, PenugasanRow};

#[derive(Clone, Debug)]
pub struct WorkloadItem {
    pub guru_id: String,
    pub nama: String,
    pub nip: String,
    pub max_jam: i32,
    pub baris: i64,
    pub jp_mengajar: f64,
    pub jp_tambahan: f64,
    pub total_jp: f64,
    pub status: &'static str,
    pub status_label: &'static str,
    pub progress: i64,
}

pub fn parse_jp_tambahan(text: &str) -> f64 {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() {
                i += 1;
            }
            if i < bytes.len() && (bytes[i] == b',' || bytes[i] == b'.') {
                let sep = i;
                i += 1;
                if i < bytes.len() && bytes[i].is_ascii_digit() {
                    while i < bytes.len() && bytes[i].is_ascii_digit() {
                        i += 1;
                    }
                } else {
                    i = sep;
                }
            }
            let number_text = &text[start..i];
            let mut j = i;
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j + 1 < bytes.len()
                && (bytes[j] == b'j' || bytes[j] == b'J')
                && (bytes[j + 1] == b'p' || bytes[j + 1] == b'P')
            {
                let after = j + 2;
                let boundary = after >= bytes.len()
                    || !(bytes[after].is_ascii_alphanumeric() || bytes[after] == b'_');
                if boundary {
                    let normalized = number_text.replace(',', ".");
                    return normalized.parse::<f64>().ok().filter(|n| n.is_finite()).unwrap_or(0.0);
                }
            }
            i = start + 1;
        } else {
            i += 1;
        }
    }
    0.0
}

pub fn clean_tugas_tambahan_label(text: &str) -> String {
    let value = text.trim();
    if value.is_empty() {
        return String::new();
    }
    if let Some(cleaned) = strip_trailing_jp(value) {
        if !cleaned.is_empty() {
            return cleaned;
        }
    }
    value.to_string()
}

fn strip_trailing_jp(value: &str) -> Option<String> {
    let mut work = value.trim_end();
    if let Some(stripped) = work.strip_suffix(')').or_else(|| work.strip_suffix(']')) {
        work = stripped.trim_end();
    }
    if work.len() < 2 {
        return None;
    }
    let lower_tail = work[work.len() - 2..].to_ascii_lowercase();
    if lower_tail != "jp" {
        return None;
    }
    let mut idx = work.len() - 2;
    let mut bytes = idx;
    let b = work.as_bytes();
    while bytes > 0 && b[bytes - 1].is_ascii_whitespace() {
        bytes -= 1;
    }
    // digits (decimal part first, then digits before separator)
    let digit_end = bytes;
    while bytes > 0 && b[bytes - 1].is_ascii_digit() {
        bytes -= 1;
    }
    if bytes == digit_end {
        return None;
    }
    if bytes > 0 && (b[bytes - 1] == b'.' || b[bytes - 1] == b',') {
        let mut before = bytes - 1;
        while before > 0 && b[before - 1].is_ascii_digit() {
            before -= 1;
        }
        if before < bytes - 1 {
            bytes = before;
        }
    }
    idx = bytes;
    while idx > 0 && b[idx - 1].is_ascii_whitespace() {
        idx -= 1;
    }
    if idx > 0 && (b[idx - 1] == b'(' || b[idx - 1] == b'[') {
        idx -= 1;
    }
    let cleaned = value[..idx].trim();
    if cleaned.len() == value.len() {
        None
    } else {
        Some(cleaned.to_string())
    }
}

pub fn status_for_total(total: f64) -> (&'static str, &'static str) {
    if total >= 24.0 {
        ("green", "Terpenuhi")
    } else if total >= 18.0 {
        ("amber", "Mendekati")
    } else {
        ("red", "Kurang")
    }
}

pub fn build_beban_kerja(rows: &[PenugasanRow], gurus: &[GuruRow]) -> Vec<WorkloadItem> {
    let guru_map: HashMap<String, &GuruRow> = gurus
        .iter()
        .map(|g| (g.guru_id.to_uppercase(), g))
        .collect();

    struct Agg {
        guru_id: String,
        nama: String,
        baris: i64,
        jp_mengajar: f64,
        jp_tambahan: f64,
    }

    let mut aggregate: HashMap<String, Agg> = HashMap::new();
    let mut order: Vec<String> = Vec::new();

    for row in rows {
        let key = row.guru_id.to_uppercase();
        if !aggregate.contains_key(&key) {
            order.push(key.clone());
            aggregate.insert(
                key.clone(),
                Agg {
                    guru_id: key.clone(),
                    nama: row.nama_guru.clone(),
                    baris: 0,
                    jp_mengajar: 0.0,
                    jp_tambahan: 0.0,
                },
            );
        }
        if let Some(item) = aggregate.get_mut(&key) {
            item.baris += 1;
            item.jp_mengajar += row.jp as f64;
            item.jp_tambahan += parse_jp_tambahan(&row.tugas_tambahan);
            item.nama = row.nama_guru.clone();
        }
    }

    let mut result = Vec::new();
    for key in order {
        let item = aggregate.remove(&key).unwrap();
        let guru = guru_map.get(&key).copied();
        if let Some(g) = guru {
            if !g.aktif {
                continue;
            }
        }
        let total = item.jp_mengajar + item.jp_tambahan;
        let (status, status_label) = status_for_total(total);
        result.push(WorkloadItem {
            guru_id: item.guru_id,
            nama: item.nama,
            nip: guru.map(|g| g.nip.clone()).unwrap_or_default(),
            max_jam: guru.map(|g| g.max_jam).unwrap_or(24),
            baris: item.baris,
            jp_mengajar: item.jp_mengajar,
            jp_tambahan: item.jp_tambahan,
            total_jp: total,
            status,
            status_label,
            progress: ((total / 24.0) * 100.0).round().min(100.0) as i64,
        });
    }

    result.sort_by(|a, b| {
        b.total_jp
            .partial_cmp(&a.total_jp)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.nama.to_lowercase().cmp(&b.nama.to_lowercase()))
    });
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_jp_from_assignment_text() {
        assert_eq!(parse_jp_tambahan("Wali Kelas X RPL 1 (2 JP)"), 2.0);
        assert_eq!(parse_jp_tambahan("Wakil Kepala Sekolah 4jp"), 4.0);
        assert_eq!(parse_jp_tambahan("Koordinator 1,5 JP"), 1.5);
        assert_eq!(parse_jp_tambahan("Tanpa angka JP"), 0.0);
        assert_eq!(parse_jp_tambahan(""), 0.0);
        assert_eq!(parse_jp_tambahan("Pembina 2 jpx"), 0.0);
    }

    #[test]
    fn cleans_tugas_tambahan_suffix() {
        assert_eq!(
            clean_tugas_tambahan_label("Wali Kelas X RPL 1 (2 JP)"),
            "Wali Kelas X RPL 1"
        );
        assert_eq!(
            clean_tugas_tambahan_label("Wakil Kepala Sekolah Bidang Kurikulum"),
            "Wakil Kepala Sekolah Bidang Kurikulum"
        );
        assert_eq!(clean_tugas_tambahan_label("Koordinator 4jp"), "Koordinator");
        assert_eq!(clean_tugas_tambahan_label(""), "");
    }

    #[test]
    fn status_thresholds() {
        assert_eq!(status_for_total(24.0).0, "green");
        assert_eq!(status_for_total(23.9).0, "amber");
        assert_eq!(status_for_total(18.0).0, "amber");
        assert_eq!(status_for_total(17.9).0, "red");
    }
}
