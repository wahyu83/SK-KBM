mod auth;
mod config;
mod db;
mod error;
mod models;
mod routes;
mod services;
mod static_assets;
mod web;

use axum::extract::DefaultBodyLimit;
use axum::routing::{get, post};
use axum::Router;
use sqlx::postgres::PgPoolOptions;
use tower_http::trace::TraceLayer;

use crate::config::Config;
use crate::routes::AppState;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let _ = dotenvy::dotenv();
    let config = Config::from_env().map_err(|err| format!("Konfigurasi tidak valid: {err}"))?;

    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(&config.database_url)
        .await?;
    sqlx::migrate!("./migrations").run(&pool).await?;
    db::seed_defaults(&pool).await?;
    auth::seed_admin(&pool)
        .await
        .map_err(|err| format!("Gagal menyiapkan akun admin: {err}"))?;
    services::storage::ensure_storage_dirs(&config.storage_dir)?;

    let state = AppState {
        pool,
        config: config.clone(),
    };

    let app = Router::new()
        .route("/healthz", get(routes::auth::healthz))
        .route(
            "/login",
            get(routes::auth::login_get).post(routes::auth::login_post),
        )
        .route("/logout", post(routes::auth::logout))
        .route("/", get(routes::auth::home))
        .route("/dashboard", get(routes::dashboard::page))
        .route("/dashboard/period", post(routes::dashboard::set_period))
        .route("/rekap", get(routes::rekap::page))
        .route("/rekap/export", get(routes::rekap::export))
        .route(
            "/guru",
            get(routes::master::guru_page).post(routes::master::guru_save),
        )
        .route("/guru/delete", post(routes::master::guru_delete))
        .route("/guru/import", post(routes::master::guru_import))
        .route(
            "/kelas-mapel",
            get(routes::master::kelas_mapel_page).post(routes::master::referensi_save),
        )
        .route(
            "/kelas-mapel/delete",
            post(routes::master::referensi_delete),
        )
        .route("/kelas-mapel/import", post(routes::master::referensi_import))
        .route(
            "/penugasan",
            get(routes::penugasan::page).post(routes::penugasan::save),
        )
        .route("/penugasan/bulk", post(routes::penugasan::bulk_save))
        .route("/penugasan/delete", post(routes::penugasan::delete))
        .route(
            "/cetak-sk",
            get(routes::cetak_sk::page).post(routes::cetak_sk::generate),
        )
        .route("/arsip", get(routes::arsip::page))
        .route("/arsip/status", post(routes::arsip::update_status))
        .route(
            "/upload",
            get(routes::upload::page).post(routes::upload::upload),
        )
        .route(
            "/pengaturan",
            get(routes::pengaturan::page).post(routes::pengaturan::save),
        )
        .route(
            "/ubah-password",
            get(routes::password::page).post(routes::password::save),
        )
        .route("/portal", get(routes::portal::page))
        .route("/files/{id}/{kind}", get(routes::files::serve))
        .route("/static/{*path}", get(static_assets::serve))
        .layer(DefaultBodyLimit::max(12 * 1024 * 1024))
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(config.bind_addr).await?;
    println!("SK-KBM Rust listening on http://{}", config.bind_addr);
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
}
