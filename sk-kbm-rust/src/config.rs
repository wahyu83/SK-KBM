use std::env;
use std::net::SocketAddr;
use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub bind_addr: SocketAddr,
    pub storage_dir: PathBuf,
    pub session_ttl_hours: i64,
    pub cookie_secure: bool,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let database_url = env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgres://sk_kbm:sk_kbm@localhost:5433/sk_kbm".to_string());
        let bind_addr = env::var("BIND_ADDR")
            .unwrap_or_else(|_| "0.0.0.0:8080".to_string())
            .parse::<SocketAddr>()
            .map_err(|e| format!("BIND_ADDR tidak valid: {e}"))?;
        let storage_dir = PathBuf::from(
            env::var("STORAGE_DIR").unwrap_or_else(|_| "./storage".to_string()),
        );
        let session_ttl_hours = env::var("SESSION_TTL_HOURS")
            .ok()
            .and_then(|v| v.parse::<i64>().ok())
            .filter(|v| *v > 0)
            .unwrap_or(24);
        let cookie_secure = matches!(
            env::var("COOKIE_SECURE").unwrap_or_default().to_ascii_lowercase().as_str(),
            "true" | "1" | "yes"
        );

        Ok(Self {
            database_url,
            bind_addr,
            storage_dir,
            session_ttl_hours,
            cookie_secure,
        })
    }
}
