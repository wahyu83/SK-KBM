use std::path::{Component, Path, PathBuf};

use crate::services::period::safe_file_name;

pub const MAX_UPLOAD_BYTES: usize = 10 * 1024 * 1024;

pub fn ensure_storage_dirs(storage_dir: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(storage_dir.join("draft"))?;
    std::fs::create_dir_all(storage_dir.join("signed"))?;
    Ok(())
}

pub fn draft_key(nomor_sk: &str) -> String {
    let safe = safe_file_name(nomor_sk.trim());
    let safe = if safe.is_empty() {
        "SK_KBM".to_string()
    } else {
        safe
    };
    format!("draft/SK_KBM_{safe}.pdf")
}

pub fn signed_key(nomor_sk: &str) -> String {
    let safe = safe_file_name(nomor_sk.trim());
    let safe = if safe.is_empty() {
        "SK_KBM".to_string()
    } else {
        safe
    };
    format!("signed/SIGNED_{safe}.pdf")
}

pub async fn write_key(storage_dir: &Path, key: &str, bytes: &[u8]) -> Result<(), std::io::Error> {
    let path = resolve_key(storage_dir, key)?;
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    tokio::fs::write(path, bytes).await
}

pub async fn read_key(storage_dir: &Path, key: &str) -> Result<Vec<u8>, std::io::Error> {
    let path = resolve_key(storage_dir, key)?;
    tokio::fs::read(path).await
}

pub fn resolve_key(storage_dir: &Path, key: &str) -> Result<PathBuf, std::io::Error> {
    if key.is_empty() || key.contains('\\') {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "kunci berkas tidak valid",
        ));
    }
    let rel = Path::new(key);
    let components: Vec<Component<'_>> = rel.components().collect();
    if components.len() != 2 {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "kunci berkas tidak valid",
        ));
    }
    let first = match components[0] {
        Component::Normal(name) => name.to_str().unwrap_or(""),
        _ => "",
    };
    let second = match components[1] {
        Component::Normal(name) => name.to_str().unwrap_or(""),
        _ => "",
    };
    if (first != "draft" && first != "signed")
        || second.is_empty()
        || second.contains("..")
        || second.starts_with('.')
    {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "kunci berkas tidak valid",
        ));
    }
    Ok(storage_dir.join(rel))
}

pub fn validate_upload(
    content_type: Option<&str>,
    file_name: Option<&str>,
    bytes: &[u8],
) -> Result<(), String> {
    let ct = content_type.unwrap_or("").to_ascii_lowercase();
    let name = file_name.unwrap_or("").to_ascii_lowercase();
    if ct != "application/pdf" && !name.ends_with(".pdf") {
        return Err("File harus berformat PDF.".to_string());
    }
    if bytes.len() > MAX_UPLOAD_BYTES {
        return Err("Ukuran file maksimal 10 MB.".to_string());
    }
    if !bytes.starts_with(b"%PDF-") {
        return Err("File PDF tidak valid.".to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal() {
        let base = Path::new("/tmp/storage");
        assert!(resolve_key(base, "../etc/passwd").is_err());
        assert!(resolve_key(base, "draft/../secret.pdf").is_err());
        assert!(resolve_key(base, "other/file.pdf").is_err());
        assert!(resolve_key(base, "draft/ok.pdf").is_ok());
    }

    #[test]
    fn validates_pdf_upload() {
        let pdf = b"%PDF-1.4\n...";
        assert!(validate_upload(Some("application/pdf"), Some("sk.pdf"), pdf).is_ok());
        assert!(validate_upload(Some("text/plain"), Some("sk.txt"), pdf).is_err());
        assert!(validate_upload(Some("application/pdf"), Some("sk.pdf"), b"abc").is_err());
    }
}
