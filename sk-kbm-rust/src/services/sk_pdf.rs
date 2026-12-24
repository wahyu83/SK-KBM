use chrono::{NaiveDate, Timelike};

use crate::services::pdf::{
    fit_text, pdf_num, text_width, wrap_text, PdfDocument, PDF_HEIGHT, PDF_WIDTH,
};
use crate::services::period::{format_date_short, format_tanggal_indonesia, semester_label};
use crate::services::rekap::RekapData;
use crate::services::sk_blocks::{build_box_lines, SkBlock, SkLine};

const MARGIN: f64 = 57.0;
const FOOTER_Y: f64 = 36.0;
const CONTENT_BOTTOM: f64 = 60.0;
const LINE_HEIGHT: f64 = 14.2;
const FONT_SIZE: f64 = 11.0;
const BOX_PAD: f64 = 4.0;
const TEXT_PAD: f64 = 6.0;

#[derive(Clone, Debug, Default)]
pub struct SkPdfOptions {
    pub nama_kepsek: String,
    pub nip_kepsek: String,
    pub tempat: String,
    pub tanggal_text: String,
    pub tahun_ajaran: String,
    pub semester: String,
}

fn layout_box_lines(block: &SkBlock) -> Vec<SkLine> {
    let max_width = PDF_WIDTH - 2.0 * MARGIN - 2.0 * TEXT_PAD;
    let mut result = Vec::new();
    for line in build_box_lines(block) {
        for part in wrap_text(&line.text, max_width, FONT_SIZE, line.bold) {
            result.push(SkLine {
                text: part,
                bold: line.bold,
            });
        }
    }
    result
}

fn draw_box(doc: &mut PdfDocument, page: usize, lines: &[SkLine], top_y: f64) -> f64 {
    let width = PDF_WIDTH - 2.0 * MARGIN;
    let height = lines.len() as f64 * LINE_HEIGHT + BOX_PAD * 2.0;
    doc.rect_stroke(page, MARGIN, top_y - height, width, height);
    for (index, line) in lines.iter().enumerate() {
        let baseline = top_y
            - BOX_PAD
            - FONT_SIZE * 0.718
            - index as f64 * LINE_HEIGHT;
        doc.add_text(
            page,
            MARGIN + TEXT_PAD,
            baseline,
            &line.text,
            line.bold,
            FONT_SIZE,
        );
    }
    height
}

pub fn build_sk_pdf(blocks: &[SkBlock], options: &SkPdfOptions) -> Vec<u8> {
    let mut doc = PdfDocument::new();
    let mut page = doc.new_page();
    let page_top = PDF_HEIGHT - MARGIN;
    let page_bottom = CONTENT_BOTTOM;
    let mut page_y = page_top;
    let max_lines_per_page =
        ((page_top - page_bottom - 2.0 * BOX_PAD) / LINE_HEIGHT).floor() as i64;

    for block in blocks {
        let lines = layout_box_lines(block);
        let mut index = 0usize;
        while index < lines.len() {
            let available = page_y - page_bottom - 2.0 * BOX_PAD;
            let fit = (available / LINE_HEIGHT).floor() as i64;
            let remaining = (lines.len() - index) as i64;

            if fit >= remaining {
                let height = draw_box(&mut doc, page, &lines[index..], page_y);
                page_y -= height;
                index = lines.len();
                continue;
            }
            if remaining <= max_lines_per_page || fit <= 0 {
                page = doc.new_page();
                page_y = page_top;
                continue;
            }
            let fit_usize = fit as usize;
            let height = draw_box(&mut doc, page, &lines[index..index + fit_usize], page_y);
            page_y -= height;
            index += fit_usize;
            page = doc.new_page();
            page_y = page_top;
        }
    }

    let sig_height = 22.0 + LINE_HEIGHT * 4.0 + 44.0;
    if page_y - sig_height < page_bottom {
        page = doc.new_page();
        page_y = page_top;
    }
    let sig_x = PDF_WIDTH - MARGIN - 210.0;
    let tanggal_text = options.tanggal_text.trim();
    let tempat = options.tempat.trim();
    let tempat_line = if !tempat.is_empty() {
        if !tanggal_text.is_empty() {
            format!("{tempat}, {tanggal_text}")
        } else {
            tempat.to_string()
        }
    } else {
        tanggal_text.to_string()
    };

    page_y -= 22.0;
    if !tempat_line.is_empty() {
        doc.add_text(page, sig_x, page_y - FONT_SIZE * 0.718, &tempat_line, false, FONT_SIZE);
        page_y -= LINE_HEIGHT;
    }
    doc.add_text(
        page,
        sig_x,
        page_y - FONT_SIZE * 0.718,
        "Kepala Sekolah",
        false,
        FONT_SIZE,
    );
    page_y -= LINE_HEIGHT + 44.0;
    let nama_kepsek = if options.nama_kepsek.trim().is_empty() {
        "-"
    } else {
        options.nama_kepsek.trim()
    };
    doc.add_text(
        page,
        sig_x,
        page_y - FONT_SIZE * 0.718,
        nama_kepsek,
        true,
        FONT_SIZE,
    );
    page_y -= LINE_HEIGHT;
    let nip_kepsek = if options.nip_kepsek.trim().is_empty() {
        "-"
    } else {
        options.nip_kepsek.trim()
    };
    doc.add_text(
        page,
        sig_x,
        page_y - FONT_SIZE * 0.718,
        &format!("NIP. {nip_kepsek}"),
        false,
        FONT_SIZE,
    );

    let total_pages = doc.page_count();
    let sem = if options.semester.trim() == "2" { "2" } else { "1" };
    let sem_label = semester_label(sem);
    let period_footer = if options.tahun_ajaran.trim().is_empty() {
        String::new()
    } else {
        format!(
            "Tahun Pelajaran {} · Semester {} ({})",
            options.tahun_ajaran.trim(),
            sem,
            sem_label
        )
    };
    let footer_size = 9.0;
    for page_index in 0..total_pages {
        let footer = format!("Halaman {} dari {}", page_index + 1, total_pages);
        if !period_footer.is_empty() {
            doc.add_text(
                page_index,
                MARGIN,
                FOOTER_Y,
                &period_footer,
                false,
                footer_size,
            );
        }
        let footer_width = text_width(&footer, footer_size, false);
        doc.add_text(
            page_index,
            PDF_WIDTH - MARGIN - footer_width,
            FOOTER_Y,
            &footer,
            false,
            footer_size,
        );
    }

    doc.serialize()
}

/* ----------------------------- Recap PDF ----------------------------- */

const RECAP_MARGIN: f64 = 42.0;
const RECAP_BOTTOM: f64 = 50.0;

fn recap_new_page(doc: &mut PdfDocument) -> (usize, f64) {
    let page = doc.new_page();
    (page, PDF_HEIGHT - RECAP_MARGIN)
}

fn recap_ensure_space(
    doc: &mut PdfDocument,
    page: &mut usize,
    y: &mut f64,
    needed: f64,
) {
    if *y - needed < RECAP_BOTTOM {
        let (new_page, new_y) = recap_new_page(doc);
        *page = new_page;
        *y = new_y;
    }
}

fn recap_centered(doc: &mut PdfDocument, page: usize, y: f64, text: &str, bold: bool, size: f64) {
    let width = text_width(text, size, bold);
    let x = (PDF_WIDTH - width) / 2.0;
    doc.add_text(page, x, y, text, bold, size);
}

fn recap_line(doc: &mut PdfDocument, page: usize, y: f64, text: &str, bold: bool, size: f64) {
    doc.add_text(page, RECAP_MARGIN, y, text, bold, size);
}

fn recap_section(
    doc: &mut PdfDocument,
    page: &mut usize,
    y: &mut f64,
    title: &str,
) {
    recap_ensure_space(doc, page, y, 24.0);
    *y -= 18.0;
    recap_line(doc, *page, *y, title, true, 11.0);
    *y -= 8.0;
}

#[allow(clippy::too_many_arguments)]
fn recap_table_header(
    doc: &mut PdfDocument,
    page: usize,
    y: &mut f64,
    headers: &[&str],
    widths: &[f64],
) {
    let height = 18.0;
    doc.set_fill_color(page, 253.0 / 255.0, 231.0 / 255.0, 212.0 / 255.0);
    doc.rect_fill(page, RECAP_MARGIN, *y - height, widths.iter().sum(), height);
    doc.set_fill_color(page, 0.0, 0.0, 0.0);
    let mut x = RECAP_MARGIN;
    for (header, width) in headers.iter().zip(widths.iter()) {
        let text = fit_text(header, width - 8.0, 8.5, true);
        doc.add_text(page, x + 4.0, *y - 12.5, &text, true, 8.5);
        x += width;
    }
    doc.rect_stroke(page, RECAP_MARGIN, *y - height, widths.iter().sum(), height);
    *y -= height;
}

fn recap_draw_row(
    doc: &mut PdfDocument,
    page: usize,
    y: &mut f64,
    cells: &[String],
    widths: &[f64],
    bold: bool,
) {
    let height = 16.0;
    let mut x = RECAP_MARGIN;
    for (cell, width) in cells.iter().zip(widths.iter()) {
        let text = fit_text(cell, width - 8.0, 8.5, bold);
        doc.add_text(page, x + 4.0, *y - 11.5, &text, bold, 8.5);
        x += width;
    }
    let total_width: f64 = widths.iter().sum();
    doc.draw_line(page, RECAP_MARGIN, *y - height, RECAP_MARGIN + total_width, *y - height);
    *y -= height;
}

fn recap_table(
    doc: &mut PdfDocument,
    page: &mut usize,
    y: &mut f64,
    headers: &[&str],
    widths: &[f64],
    rows: &[Vec<String>],
) {
    let total_width: f64 = widths.iter().sum();
    recap_ensure_space(doc, page, y, 20.0 + 16.0);
    let start_page = *page;
    let start_y = *y;
    recap_table_header(doc, *page, y, headers, widths);
    for row in rows {
        if *y - 16.0 < RECAP_BOTTOM {
            let (new_page, new_y) = recap_new_page(doc);
            *page = new_page;
            *y = new_y;
            recap_table_header(doc, *page, y, headers, widths);
        }
        recap_draw_row(doc, *page, y, row, widths, false);
    }
    if rows.is_empty() {
        recap_ensure_space(doc, page, y, 18.0);
        recap_draw_row(
            doc,
            *page,
            y,
            &[vec!["Tidak ada data untuk periode ini.".to_string()].into_iter().collect::<Vec<_>>()[0].clone()]
                .into_iter()
                .chain(std::iter::repeat(String::new()).take(widths.len().saturating_sub(1)))
                .collect::<Vec<_>>(),
            widths,
            false,
        );
    }
    // outer border
    let table_bottom = *y;
    if start_page == *page {
        let _ = (total_width, start_y);
        doc.rect_stroke(*page, RECAP_MARGIN, table_bottom, total_width, start_y - table_bottom);
    } else {
        doc.rect_stroke(*page, RECAP_MARGIN, RECAP_BOTTOM, total_width, 0.0);
    }
}

fn scaled_widths(fractions: &[f64], total: f64) -> Vec<f64> {
    let sum: f64 = fractions.iter().sum();
    fractions.iter().map(|f| f / sum * total).collect()
}

pub fn build_rekap_pdf(data: &RekapData, school_name: &str, actor_email: &str) -> Vec<u8> {
    let mut doc = PdfDocument::new();
    let (mut page, mut y) = recap_new_page(&mut doc);
    let content_width = PDF_WIDTH - 2.0 * RECAP_MARGIN;

    recap_centered(
        &mut doc,
        page,
        y,
        if school_name.trim().is_empty() { "SMK" } else { school_name.trim() },
        true,
        13.0,
    );
    y -= 20.0;
    recap_centered(&mut doc, page, y, "REKAP PEMBAGIAN TUGAS MENGAJAR", true, 15.0);
    y -= 18.0;
    recap_centered(
        &mut doc,
        page,
        y,
        &format!(
            "Tahun Ajaran {} · Semester {} ({})",
            data.tahun_ajaran, data.semester, data.semester_label
        ),
        false,
        10.0,
    );
    y -= 18.0;

    recap_section(&mut doc, &mut page, &mut y, "Ringkasan");
    let summary_rows = vec![
        vec!["Total kelas".to_string(), data.summary.total_kelas.to_string()],
        vec!["Total guru".to_string(), data.summary.total_guru.to_string()],
        vec!["Total mata pelajaran".to_string(), data.summary.total_mapel.to_string()],
        vec!["Baris penugasan".to_string(), data.summary.total_baris.to_string()],
        vec!["JP mengajar".to_string(), data.summary.total_jp.clone()],
        vec!["JP tugas tambahan".to_string(), data.summary.total_jp_tambahan.clone()],
        vec!["Total JP terinput".to_string(), data.summary.total_jp_efektif.clone()],
    ];
    recap_table(
        &mut doc,
        &mut page,
        &mut y,
        &["Komponen", "Jumlah"],
        &[content_width * 0.72, content_width * 0.28],
        &summary_rows,
    );
    y -= 10.0;

    recap_section(&mut doc, &mut page, &mut y, "Rekap per kelas");
    let kelas_rows: Vec<Vec<String>> = data
        .per_kelas
        .iter()
        .enumerate()
        .map(|(i, row)| {
            vec![
                (i + 1).to_string(),
                row.kelas.clone(),
                row.jumlah_mapel.to_string(),
                row.jumlah_guru.to_string(),
                row.jp.clone(),
            ]
        })
        .collect();
    recap_table(
        &mut doc,
        &mut page,
        &mut y,
        &["No", "Kelas", "Jumlah Mapel", "Jumlah Guru", "JP"],
        &scaled_widths(&[0.6, 3.2, 1.4, 1.4, 1.0], content_width),
        &kelas_rows,
    );
    y -= 10.0;

    recap_section(&mut doc, &mut page, &mut y, "Rekap per mata pelajaran");
    let mapel_rows: Vec<Vec<String>> = data
        .per_mapel
        .iter()
        .enumerate()
        .map(|(i, row)| {
            vec![
                (i + 1).to_string(),
                row.mapel.clone(),
                row.jumlah_kelas.to_string(),
                row.jumlah_guru.to_string(),
                row.jp.clone(),
            ]
        })
        .collect();
    recap_table(
        &mut doc,
        &mut page,
        &mut y,
        &["No", "Mata Pelajaran", "Jumlah Kelas", "Jumlah Guru", "JP"],
        &scaled_widths(&[0.6, 3.2, 1.4, 1.4, 1.0], content_width),
        &mapel_rows,
    );
    y -= 10.0;

    recap_section(&mut doc, &mut page, &mut y, "Rekap per guru");
    let guru_rows: Vec<Vec<String>> = data
        .per_guru
        .iter()
        .enumerate()
        .map(|(i, row)| {
            vec![
                (i + 1).to_string(),
                row.nama.clone(),
                if row.nip.trim().is_empty() {
                    "-".to_string()
                } else {
                    row.nip.clone()
                },
                row.jumlah_mapel.to_string(),
                row.jumlah_kelas.to_string(),
                row.jp_mengajar.clone(),
                row.jp_tambahan.clone(),
                row.total_jp.clone(),
            ]
        })
        .collect();
    recap_table(
        &mut doc,
        &mut page,
        &mut y,
        &["No", "Guru", "NIP", "Mapel", "Kelas", "JP Mengajar", "JP Tambahan", "Total JP"],
        &scaled_widths(&[0.45, 2.5, 1.9, 0.75, 0.75, 1.1, 1.1, 0.9], content_width),
        &guru_rows,
    );

    let now = chrono::Local::now();
    let note = format!(
        "Dibuat {} {:02}:{:02} oleh {}",
        format_tanggal_indonesia(now.date_naive()),
        now.hour(),
        now.minute(),
        if actor_email.trim().is_empty() { "-" } else { actor_email.trim() }
    );
    recap_ensure_space(&mut doc, &mut page, &mut y, 24.0);
    y -= 16.0;
    doc.set_fill_color(page, 0.5, 0.37, 0.29);
    recap_line(&mut doc, page, y, &note, false, 8.0);
    doc.set_fill_color(page, 0.0, 0.0, 0.0);

    let total_pages = doc.page_count();
    let period_footer = format!(
        "Rekap KBM {} · Semester {} ({})",
        data.tahun_ajaran, data.semester, data.semester_label
    );
    let footer_size = 8.5;
    for page_index in 0..total_pages {
        doc.add_text(page_index, RECAP_MARGIN, 30.0, &period_footer, false, footer_size);
        let footer = format!("Halaman {} dari {}", page_index + 1, total_pages);
        let width = text_width(&footer, footer_size, false);
        doc.add_text(
            page_index,
            PDF_WIDTH - RECAP_MARGIN - width,
            30.0,
            &footer,
            false,
            footer_size,
        );
    }
    let _ = format_date_short(NaiveDate::MIN);
    let _ = pdf_num(0.0);
    doc.serialize()
}
