use chrono::{Datelike, Local, NaiveDate, Timelike};

pub const BULAN_INDONESIA: [&str; 12] = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
];

pub const BULAN_SINGKAT: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];

pub const BULAN_ROMAWI: [&str; 12] = [
    "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII",
];

pub fn trim_opt(value: &str) -> String {
    value.trim().to_string()
}

pub fn normalize_semester(value: &str) -> String {
    if value.trim() == "2" {
        "2".to_string()
    } else {
        "1".to_string()
    }
}

pub fn parse_semester(value: &str) -> i16 {
    if value.trim() == "2" {
        2
    } else {
        1
    }
}

pub fn semester_label(semester: &str) -> &'static str {
    if normalize_semester(semester) == "2" {
        "Genap"
    } else {
        "Ganjil"
    }
}

pub fn is_valid_tahun_ajaran(value: &str) -> bool {
    let parts: Vec<&str> = value.trim().split('/').collect();
    if parts.len() != 2 || parts[0].len() != 4 || parts[1].len() != 4 {
        return false;
    }
    let Ok(start) = parts[0].parse::<i32>() else {
        return false;
    };
    let Ok(end) = parts[1].parse::<i32>() else {
        return false;
    };
    parts[0].chars().all(|c| c.is_ascii_digit())
        && parts[1].chars().all(|c| c.is_ascii_digit())
        && end == start + 1
}

pub fn current_academic_year(date: NaiveDate) -> String {
    let month = date.month();
    let year = date.year();
    if month >= 7 {
        format!("{year}/{}", year + 1)
    } else {
        format!("{}/{}", year - 1, year)
    }
}

pub fn active_period(
    tahun_ajaran_setting: &str,
    semester_setting: &str,
) -> (String, String) {
    let ta = if is_valid_tahun_ajaran(tahun_ajaran_setting) {
        tahun_ajaran_setting.trim().to_string()
    } else {
        current_academic_year(today_local())
    };
    let semester = normalize_semester(semester_setting);
    (ta, semester)
}

pub fn today_local() -> NaiveDate {
    Local::now().date_naive()
}

pub fn today_iso() -> String {
    today_local().format("%Y-%m-%d").to_string()
}

pub fn parse_date(value: &str) -> Option<NaiveDate> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }
    NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").ok()
}

pub fn format_tanggal_indonesia(date: NaiveDate) -> String {
    format!(
        "{} {} {}",
        date.day(),
        BULAN_INDONESIA[(date.month() - 1) as usize],
        date.year()
    )
}

pub fn format_date_short(date: NaiveDate) -> String {
    format!(
        "{} {} {}",
        date.day(),
        BULAN_SINGKAT[(date.month() - 1) as usize],
        date.year()
    )
}

pub fn format_datetime_local(dt: chrono::DateTime<chrono::Utc>) -> String {
    let local = dt.with_timezone(&Local);
    format!(
        "{} {} {} {:02}:{:02}",
        local.day(),
        BULAN_SINGKAT[(local.month() - 1) as usize],
        local.year(),
        local.hour(),
        local.minute()
    )
}

pub fn format_jp_number(value: f64) -> String {
    let rounded = (value * 100.0).round() / 100.0;
    if (rounded.fract()).abs() < f64::EPSILON {
        format!("{}", rounded as i64)
    } else {
        let text = format!("{rounded:.2}");
        let trimmed = text.trim_end_matches('0').trim_end_matches('.');
        trimmed.replace('.', ",")
    }
}

pub fn safe_file_name(value: &str) -> String {
    let mut out = String::new();
    for c in value.chars() {
        if "\\/:*?\"<>|".contains(c) {
            out.push('-');
        } else if c.is_whitespace() {
            out.push('_');
        } else {
            out.push(c);
        }
    }
    out
}

pub fn next_id_from(ids: &[String], prefix: &str, pad: usize) -> String {
    let mut max = 0u64;
    for id in ids {
        let trimmed = id.trim();
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            if !rest.is_empty() && rest.chars().all(|c| c.is_ascii_digit()) {
                if let Ok(number) = rest.parse::<u64>() {
                    max = max.max(number);
                }
            }
        }
    }
    format!("{prefix}{:0width$}", max + 1, width = pad)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_academic_year() {
        assert!(is_valid_tahun_ajaran("2026/2027"));
        assert!(!is_valid_tahun_ajaran("2026/2028"));
        assert!(!is_valid_tahun_ajaran("26/27"));
        assert!(!is_valid_tahun_ajaran(""));
    }

    #[test]
    fn formats_jp_numbers() {
        assert_eq!(format_jp_number(12.0), "12");
        assert_eq!(format_jp_number(1.5), "1,5");
        assert_eq!(format_jp_number(2.25), "2,25");
    }

    #[test]
    fn next_id_increments_highest() {
        let ids = vec!["G001".into(), "G007".into(), "X009".into()];
        assert_eq!(next_id_from(&ids, "G", 3), "G008");
    }
}
