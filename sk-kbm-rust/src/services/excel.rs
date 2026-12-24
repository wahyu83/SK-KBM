use std::io::Cursor;

use calamine::{open_workbook_auto_from_rs, Data, Reader};

pub fn read_rows(bytes: &[u8]) -> Result<Vec<Vec<String>>, String> {
    let cursor = Cursor::new(bytes);
    let mut workbook = open_workbook_auto_from_rs(cursor)
        .map_err(|err| format!("File Excel tidak dapat dibaca: {err}"))?;
    let sheets = workbook.sheet_names();
    let Some(first) = sheets.first() else {
        return Err("File Excel tidak memiliki sheet.".to_string());
    };
    let range = workbook
        .worksheet_range(first)
        .map_err(|err| format!("Sheet \"{first}\" tidak dapat dibaca: {err}"))?;
    let mut rows = Vec::new();
    for row in range.rows() {
        rows.push(row.iter().map(cell_text).collect());
    }
    Ok(rows)
}

fn cell_text(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(value) => value.trim().to_string(),
        Data::Int(value) => value.to_string(),
        Data::Float(value) => {
            if value.fract() == 0.0 && value.abs() < 1.0e15 {
                format!("{}", *value as i64)
            } else {
                let text = format!("{value}");
                text.trim_end_matches('0').trim_end_matches('.').to_string()
            }
        }
        Data::Bool(value) => {
            if *value {
                "TRUE".to_string()
            } else {
                "FALSE".to_string()
            }
        }
        Data::DateTime(value) => format!("{}", value.as_f64()),
        Data::DateTimeIso(value) => value.trim().to_string(),
        Data::DurationIso(value) => value.trim().to_string(),
        Data::Error(_) => String::new(),
    }
}

pub fn normalize_header(value: &str) -> String {
    value
        .trim()
        .to_lowercase()
        .chars()
        .filter(|ch| ch.is_alphanumeric())
        .collect()
}

pub fn find_header_column(header: &[String], aliases: &[&str]) -> Option<usize> {
    header.iter().position(|cell| {
        let normalized = normalize_header(cell);
        !normalized.is_empty() && aliases.iter().any(|alias| *alias == normalized)
    })
}
