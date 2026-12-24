use askama::Template;
use axum::http::header::{HeaderMap, HeaderValue, COOKIE, SET_COOKIE};
use axum::http::StatusCode;
use axum::response::{Html, IntoResponse, Redirect, Response};

use crate::db::Settings;
use crate::error::AppError;
use crate::models::{Role, SessionUser};

#[derive(Clone, Debug)]
pub struct NavItem {
    pub href: String,
    pub label: String,
    pub icon_safe: String,
    pub active: bool,
}

#[derive(Clone, Debug)]
pub struct BaseCtx {
    pub doc_title: String,
    pub heading: String,
    pub active: String,
    pub school_name: String,
    pub user_name: String,
    pub user_role: String,
    pub user_email: String,
    pub user_initials: String,
    pub is_admin: bool,
    pub nav_main: Vec<NavItem>,
    pub nav_account: Vec<NavItem>,
    pub has_account_nav: bool,
    pub flash_kind: String,
    pub flash_message: String,
    pub has_flash: bool,
}

fn nav_defs() -> Vec<(&'static str, &'static str, &'static str, &'static str, Vec<Role>)> {
    vec![
        (
            "dashboard",
            "Dashboard",
            "dashboard",
            "main",
            vec![Role::AdminKurikulum, Role::KepalaSekolah],
        ),
        (
            "rekap",
            "Rekap",
            "chart",
            "main",
            vec![Role::AdminKurikulum, Role::KepalaSekolah],
        ),
        (
            "guru",
            "Data Guru",
            "users",
            "main",
            vec![Role::AdminKurikulum],
        ),
        (
            "kelas-mapel",
            "Kelas & Mapel",
            "book",
            "main",
            vec![Role::AdminKurikulum],
        ),
        (
            "penugasan",
            "Penugasan",
            "list",
            "main",
            vec![Role::AdminKurikulum],
        ),
        (
            "cetak-sk",
            "Cetak SK",
            "printer",
            "main",
            vec![Role::AdminKurikulum],
        ),
        (
            "arsip",
            "Arsip DSO",
            "folder",
            "main",
            vec![Role::AdminKurikulum, Role::KepalaSekolah, Role::TataUsaha],
        ),
        (
            "upload",
            "Upload SK",
            "upload",
            "main",
            vec![Role::AdminKurikulum, Role::TataUsaha],
        ),
        (
            "portal",
            "Portal Guru",
            "user",
            "main",
            vec![Role::Guru],
        ),
        (
            "pengaturan",
            "Pengaturan",
            "settings",
            "main",
            vec![Role::AdminKurikulum],
        ),
        (
            "ubah-password",
            "Ubah Password",
            "key",
            "akun",
            vec![
                Role::AdminKurikulum,
                Role::KepalaSekolah,
                Role::TataUsaha,
                Role::Guru,
            ],
        ),
    ]
}

pub fn base_ctx(
    user: &SessionUser,
    active: &str,
    heading: &str,
    settings: &Settings,
    headers: &HeaderMap,
) -> BaseCtx {
    let mut nav_main = Vec::new();
    let mut nav_account = Vec::new();
    for (key, label, icon, group, roles) in nav_defs() {
        if !user.role.can_access(&roles) {
            continue;
        }
        let item = NavItem {
            href: format!("/{key}"),
            label: label.to_string(),
            icon_safe: icon_svg(icon),
            active: key == active,
        };
        if group == "main" {
            nav_main.push(item);
        } else {
            nav_account.push(item);
        }
    }
    let (flash_kind, flash_message) = take_flash(headers);
    BaseCtx {
        doc_title: format!("{heading} · SK-KBM SMK"),
        heading: heading.to_string(),
        active: active.to_string(),
        school_name: settings.nama_sekolah.clone(),
        user_name: user.nama.clone(),
        user_role: user.role_label().to_string(),
        user_email: user.email.clone(),
        user_initials: user.initials(),
        is_admin: user.role == Role::AdminKurikulum,
        nav_main,
        has_account_nav: !nav_account.is_empty(),
        nav_account,
        has_flash: !flash_message.is_empty(),
        flash_kind,
        flash_message,
    }
}

pub fn icon_svg(name: &str) -> String {
    let paths = match name {
        "dashboard" => "<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"1.5\"/>",
        "chart" => "<line x1=\"18\" y1=\"20\" x2=\"18\" y2=\"10\"/><line x1=\"12\" y1=\"20\" x2=\"12\" y2=\"4\"/><line x1=\"6\" y1=\"20\" x2=\"6\" y2=\"14\"/>",
        "users" => "<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M22 21v-2a4 4 0 0 0-3-3.87\"/><path d=\"M16 3.13a4 4 0 0 1 0 7.75\"/>",
        "list" => "<line x1=\"8\" y1=\"6\" x2=\"21\" y2=\"6\"/><line x1=\"8\" y1=\"12\" x2=\"21\" y2=\"12\"/><line x1=\"8\" y1=\"18\" x2=\"21\" y2=\"18\"/><line x1=\"3\" y1=\"6\" x2=\"3.01\" y2=\"6\"/><line x1=\"3\" y1=\"12\" x2=\"3.01\" y2=\"12\"/><line x1=\"3\" y1=\"18\" x2=\"3.01\" y2=\"18\"/>",
        "printer" => "<path d=\"M6 9V2h12v7\"/><path d=\"M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2\"/><rect x=\"6\" y=\"14\" width=\"12\" height=\"8\" rx=\"1\"/>",
        "folder" => "<path d=\"M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z\"/>",
        "upload" => "<path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><polyline points=\"17 8 12 3 7 8\"/><line x1=\"12\" y1=\"3\" x2=\"12\" y2=\"15\"/>",
        "key" => "<circle cx=\"7.5\" cy=\"15.5\" r=\"4.5\"/><path d=\"M10.7 12.3 21 2\"/><path d=\"M16 7l3 3\"/><path d=\"M19 4l2 2\"/>",
        "user" => "<path d=\"M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2\"/><circle cx=\"12\" cy=\"7\" r=\"4\"/>",
        "book" => "<path d=\"M4 19.5A2.5 2.5 0 0 1 6.5 17H20\"/><path d=\"M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z\"/>",
        "settings" => "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z\"/>",
        _ => "<line x1=\"8\" y1=\"6\" x2=\"21\" y2=\"6\"/><line x1=\"8\" y1=\"12\" x2=\"21\" y2=\"12\"/><line x1=\"8\" y1=\"18\" x2=\"21\" y2=\"18\"/>",
    };
    format!(
        "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\">{paths}</svg>"
    )
}

pub fn render<T: Template>(tmpl: T) -> Result<Response, AppError> {
    let html = tmpl.render()?;
    Ok(Html(html).into_response())
}

pub fn redirect(path: &str) -> Response {
    Redirect::to(path).into_response()
}

pub fn redirect_flash(path: &str, kind: &str, message: &str) -> Response {
    let mut response = Redirect::to(path).into_response();
    let encoded = format!("{kind}|{}", hex_encode(message.as_bytes()));
    let cookie = format!("sk_flash={encoded}; Path=/; SameSite=Lax; Max-Age=60");
    if let Ok(value) = HeaderValue::from_str(&cookie) {
        response.headers_mut().append(SET_COOKIE, value);
    }
    response
}

pub fn take_flash(headers: &HeaderMap) -> (String, String) {
    let Some(raw) = get_cookie(headers, "sk_flash") else {
        return (String::new(), String::new());
    };
    let Some((kind, encoded)) = raw.split_once('|') else {
        return (String::new(), String::new());
    };
    let kind = match kind {
        "success" | "danger" | "warning" | "info" => kind,
        _ => "info",
    };
    let Some(bytes) = hex_decode(encoded) else {
        return (String::new(), String::new());
    };
    let message = String::from_utf8_lossy(&bytes).to_string();
    (kind.to_string(), message)
}

pub fn get_cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    let name_eq = format!("{name}=");
    for value in headers.get_all(COOKIE).iter() {
        let Ok(text) = value.to_str() else { continue };
        for part in text.split(';') {
            let part = part.trim();
            if let Some(rest) = part.strip_prefix(&name_eq) {
                return Some(rest.to_string());
            }
        }
    }
    None
}

pub fn session_cookie(token: &str, max_age: i64, secure: bool) -> String {
    let mut cookie = format!(
        "sk_kbm_session={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}"
    );
    if secure {
        cookie.push_str("; Secure");
    }
    cookie
}

pub fn clear_session_cookie(secure: bool) -> String {
    let mut cookie = "sk_kbm_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0".to_string();
    if secure {
        cookie.push_str("; Secure");
    }
    cookie
}

pub fn append_set_cookie(response: &mut Response, cookie: &str) {
    if let Ok(value) = HeaderValue::from_str(cookie) {
        response.headers_mut().append(SET_COOKIE, value);
    }
}

pub fn hex_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

pub fn hex_decode(text: &str) -> Option<Vec<u8>> {
    if text.len() % 2 != 0 {
        return None;
    }
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() / 2);
    let mut i = 0;
    while i < bytes.len() {
        let hex = std::str::from_utf8(&bytes[i..i + 2]).ok()?;
        out.push(u8::from_str_radix(hex, 16).ok()?);
        i += 2;
    }
    Some(out)
}

pub fn status_code_for_redirect() -> StatusCode {
    StatusCode::SEE_OTHER
}
