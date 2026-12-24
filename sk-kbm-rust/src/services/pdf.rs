pub const PDF_WIDTH: f64 = 595.3;
pub const PDF_HEIGHT: f64 = 841.9;

const HELVETICA_WIDTHS: [u32; 95] = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

pub fn pdf_num(value: f64) -> String {
    let rounded = (value * 100.0).round() / 100.0;
    if rounded == 0.0 {
        "0".to_string()
    } else {
        let mut text = format!("{rounded:.2}");
        if text.contains('.') {
            text = text.trim_end_matches('0').trim_end_matches('.').to_string();
        }
        text
    }
}

pub fn text_width(text: &str, font_size: f64, bold: bool) -> f64 {
    let mut total = 0u32;
    for ch in text.chars() {
        let code = ch as u32;
        if (32..=126).contains(&code) {
            total += HELVETICA_WIDTHS[(code - 32) as usize];
        } else if code == 0x2013 || code == 0x2014 {
            total += 556;
        } else {
            total += 556;
        }
    }
    let width = total as f64 * font_size / 1000.0;
    if bold {
        width * 1.06
    } else {
        width
    }
}

pub fn escape_text(text: &str) -> String {
    let mut out = String::new();
    for ch in text.chars() {
        let mut code = ch as u32;
        code = match code {
            0x2013 => 0x96,
            0x2014 => 0x97,
            0x2018 => 0x91,
            0x2019 => 0x92,
            0x201C => 0x93,
            0x201D => 0x94,
            other if other > 255 => 63,
            other => other,
        };
        if code == 40 || code == 41 || code == 92 {
            out.push('\\');
            out.push(char::from_u32(code).unwrap_or('?'));
        } else if code < 32 || code > 126 {
            let octal = format!("{:03o}", code);
            out.push('\\');
            out.push_str(&octal);
        } else {
            out.push(char::from_u32(code).unwrap_or('?'));
        }
    }
    out
}

pub fn wrap_text(text: &str, max_width: f64, font_size: f64, bold: bool) -> Vec<String> {
    let normalized = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.is_empty() {
        return vec![String::new()];
    }
    let words: Vec<&str> = normalized.split(' ').collect();
    let mut result: Vec<String> = Vec::new();
    let mut current = String::new();

    for word in words {
        let candidate = if current.is_empty() {
            word.to_string()
        } else {
            format!("{current} {word}")
        };
        if text_width(&candidate, font_size, bold) <= max_width {
            current = candidate;
            continue;
        }
        if !current.is_empty() {
            result.push(std::mem::take(&mut current));
        }
        if text_width(word, font_size, bold) <= max_width {
            current = word.to_string();
            continue;
        }
        let mut pieces: Vec<String> = vec![String::new()];
        for ch in word.chars() {
            let last = pieces.last().unwrap().clone();
            let candidate = format!("{last}{ch}");
            if !last.is_empty() && text_width(&candidate, font_size, bold) > max_width {
                pieces.push(ch.to_string());
            } else {
                if let Some(slot) = pieces.last_mut() {
                    slot.push(ch);
                }
            }
        }
        for piece in pieces.iter().take(pieces.len().saturating_sub(1)) {
            result.push(piece.clone());
        }
        current = pieces.last().cloned().unwrap_or_default();
    }

    if !current.is_empty() {
        result.push(current);
    }
    if result.is_empty() {
        result.push(String::new());
    }
    result
}

pub fn fit_text(text: &str, max_width: f64, font_size: f64, bold: bool) -> String {
    if text_width(text, font_size, bold) <= max_width {
        return text.to_string();
    }
    let mut chars: Vec<char> = text.chars().collect();
    while !chars.is_empty() {
        chars.pop();
        let candidate = format!("{}...", chars.iter().collect::<String>());
        if text_width(&candidate, font_size, bold) <= max_width {
            return candidate;
        }
    }
    "...".to_string()
}

#[derive(Clone, Debug)]
pub struct PdfPage {
    pub commands: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct PdfDocument {
    pub pages: Vec<PdfPage>,
}

impl Default for PdfDocument {
    fn default() -> Self {
        Self::new()
    }
}

impl PdfDocument {
    pub fn new() -> Self {
        Self { pages: Vec::new() }
    }

    pub fn new_page(&mut self) -> usize {
        self.pages.push(PdfPage { commands: Vec::new() });
        self.pages.len() - 1
    }

    pub fn page_count(&self) -> usize {
        self.pages.len()
    }

    pub fn add_command(&mut self, page_index: usize, command: String) {
        if let Some(page) = self.pages.get_mut(page_index) {
            page.commands.push(command);
        }
    }

    pub fn add_text(
        &mut self,
        page_index: usize,
        x: f64,
        y: f64,
        text: &str,
        bold: bool,
        size: f64,
    ) {
        let font = if bold { "F2" } else { "F1" };
        let command = format!(
            "BT /{} {} Tf {} {} Td ({}) Tj ET",
            font,
            pdf_num(size),
            pdf_num(x),
            pdf_num(y),
            escape_text(text)
        );
        self.add_command(page_index, command);
    }

    pub fn rect_stroke(&mut self, page_index: usize, x: f64, y: f64, w: f64, h: f64) {
        self.add_command(
            page_index,
            format!(
                "0.8 w {} {} {} {} re S",
                pdf_num(x),
                pdf_num(y),
                pdf_num(w),
                pdf_num(h)
            ),
        );
    }

    pub fn rect_fill(&mut self, page_index: usize, x: f64, y: f64, w: f64, h: f64) {
        self.add_command(
            page_index,
            format!(
                "{} {} {} {} re f",
                pdf_num(x),
                pdf_num(y),
                pdf_num(w),
                pdf_num(h)
            ),
        );
    }

    pub fn set_fill_color(&mut self, page_index: usize, r: f64, g: f64, b: f64) {
        self.add_command(
            page_index,
            format!("{} {} {} rg", pdf_num(r), pdf_num(g), pdf_num(b)),
        );
    }

    pub fn set_stroke_color(&mut self, page_index: usize, r: f64, g: f64, b: f64) {
        self.add_command(
            page_index,
            format!("{} {} {} RG", pdf_num(r), pdf_num(g), pdf_num(b)),
        );
    }

    pub fn draw_line(&mut self, page_index: usize, x1: f64, y1: f64, x2: f64, y2: f64) {
        self.add_command(
            page_index,
            format!(
                "0.6 w {} {} m {} {} l S",
                pdf_num(x1),
                pdf_num(y1),
                pdf_num(x2),
                pdf_num(y2)
            ),
        );
    }

    pub fn serialize(&self) -> Vec<u8> {
        let mut page_entries: Vec<(usize, usize, &PdfPage)> = Vec::new();
        let mut next_id = 5usize;
        for page in &self.pages {
            let page_id = next_id;
            let content_id = next_id + 1;
            next_id += 2;
            page_entries.push((page_id, content_id, page));
        }

        let mut objects: Vec<Option<String>> = vec![None; next_id];
        objects[1] = Some("<< /Type /Catalog /Pages 2 0 R >>".to_string());
        objects[2] = Some(format!(
            "<< /Type /Pages /Kids [{}] /Count {} >>",
            page_entries
                .iter()
                .map(|(page_id, _, _)| format!("{page_id} 0 R"))
                .collect::<Vec<_>>()
                .join(" "),
            self.pages.len()
        ));
        objects[3] = Some(
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
                .to_string(),
        );
        objects[4] = Some(
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"
                .to_string(),
        );

        for (page_id, content_id, page) in &page_entries {
            let content = page.commands.join("\n");
            objects[*page_id] = Some(format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {} {}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {} 0 R >>",
                pdf_num(PDF_WIDTH),
                pdf_num(PDF_HEIGHT),
                content_id
            ));
            objects[*content_id] = Some(format!(
                "<< /Length {} >>\nstream\n{}\nendstream",
                content.len(),
                content
            ));
        }

        let count = next_id - 1;
        let mut out: Vec<u8> = Vec::new();
        out.extend_from_slice(b"%PDF-1.4\n");
        let mut offsets = vec![0usize; count + 1];
        for id in 1..=count {
            offsets[id] = out.len();
            let obj = objects[id].as_deref().unwrap_or("");
            out.extend_from_slice(format!("{id} 0 obj\n").as_bytes());
            out.extend_from_slice(obj.as_bytes());
            out.extend_from_slice(b"\nendobj\n");
        }
        let xref_pos = out.len();
        out.extend_from_slice(format!("xref\n0 {}\n", count + 1).as_bytes());
        out.extend_from_slice(b"0000000000 65535 f \n");
        for id in 1..=count {
            out.extend_from_slice(format!("{:010} 00000 n \n", offsets[id]).as_bytes());
        }
        out.extend_from_slice(
            format!(
                "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
                count + 1, xref_pos
            )
            .as_bytes(),
        );
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_valid_pdf_shell() {
        let mut doc = PdfDocument::new();
        let page = doc.new_page();
        doc.add_text(page, 50.0, 700.0, "Halo – Test (1)", true, 11.0);
        let bytes = doc.serialize();
        assert!(bytes.starts_with(b"%PDF-1.4"));
        assert!(bytes.ends_with(b"%%EOF\n"));
        let text = String::from_utf8_lossy(&bytes);
        assert!(text.contains("Halo \\226 Test \\(1\\)"));
    }

    #[test]
    fn wraps_long_text() {
        let lines = wrap_text(
            "Nama mata pelajaran yang sangat panjang sekali untuk diuji pembungkusannya",
            120.0,
            11.0,
            false,
        );
        assert!(lines.len() > 1);
    }
}
