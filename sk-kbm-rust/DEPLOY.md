# Deploy SK-KBM (Rust) ke VPS Debian 13 (Trixie)

Panduan ini mengasumsikan Anda deploy aplikasi di folder `sk-kbm-rust/` ke VPS Debian 13 (Trixie) dengan **binary tunggal + systemd** (metode utama, hemat resource) atau **Docker Compose** (metode alternatif).

Aplikasi ini dikompilasi menjadi **satu binary tunggal** `sk-kbm-rust` (Axum + Rustls):
- Template HTML (Askama), aset `static/css` & `static/js`, dan migrasi SQL (`migrations/`) semuanya **ter-embed di dalam binary** — tidak perlu menyalin folder `static/`, `templates/`, atau `migrations/` ke server.
- Yang dibutuhkan saat runtime hanya **PostgreSQL 16+** dan **satu folder penyimpanan yang dapat ditulis** untuk file PDF (`STORAGE_DIR`).
- Migrasi database dijalankan otomatis saat aplikasi start, begitu juga seed pengaturan dan akun admin awal.

> Default akun admin pertama: `admin@sekolah.sch.id` / `admin123`. **Segera ubah setelah login pertama.**

---

## 1. Prasyarat

- VPS Debian 13 dengan akses SSH dan user `sudo`
- Domain (opsional tapi sangat disarankan) yang A record-nya mengarah ke IP VPS, misalnya `sk.sekolah.sch.id`
- Port yang dibuka di firewall: `22` (SSH), `80` (HTTP), `443` (HTTPS)

Semua perintah dijalankan sebagai user dengan `sudo`, kecuali disebutkan lain.

### Update sistem & dasar keamanan

```bash
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y curl ca-certificates git ufw
sudo timedatectl set-timezone Asia/Jakarta
```

Aktifkan firewall (jangan lupa izinkan SSH sebelum enable):

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

> Jangan membuka port `8080` (aplikasi) dan `5432` (PostgreSQL) ke publik. Nginx akan meneruskan trafik HTTPS ke aplikasi di `127.0.0.1:8080`.

---

## 2. Metode A — Binary + systemd (disarankan)

Metode ini paling hemat storage: yang diunggah ke VPS hanya satu file binary ± 10 MB, tanpa Docker Engine maupun build cache Rust.

### 2.1 Pasang PostgreSQL

```bash
sudo apt install -y postgresql
sudo -u postgres psql <<'SQL'
CREATE ROLE sk_kbm LOGIN PASSWORD 'GANTI_DENGAN_PASSWORD_KUAT';
CREATE DATABASE sk_kbm OWNER sk_kbm;
SQL
```

PostgreSQL default Debian hanya listen di `localhost` dan port `5432`. Uji koneksi:

```bash
PGPASSWORD='GANTI_DENGAN_PASSWORD_KUAT' psql -h 127.0.0.1 -U sk_kbm -d sk_kbm -c 'select 1;'
```

### 2.2 Build binary di komputer lokal

Butuh Rust toolchain (rustup) di komputer yang sistemnya sama dengan VPS (Linux x86_64):

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
. "$HOME/.cargo/env"

cd sk-kbm-rust
cargo build --release
```

Hasilnya satu file binary `target/release/sk-kbm-rust` (± 10 MB) yang sudah berisi template, CSS/JS, dan migrasi.

> Jika komputer lokal bukan Linux x86_64 (misalnya macOS/ARM), build di VPS atau gunakan container Linux dengan target `x86_64-unknown-linux-gnu`.

### 2.3 Unggah binary & siapkan user, direktori, environment

Dari komputer lokal:

```bash
scp target/release/sk-kbm-rust USER@IP-VPS:/tmp/sk-kbm-rust
```

Di VPS:

```bash
sudo useradd --system --home /opt/sk-kbm --shell /usr/sbin/nologin skkbm || true
sudo mkdir -p /opt/sk-kbm /var/lib/sk-kbm/storage/draft /var/lib/sk-kbm/storage/signed /etc/sk-kbm

sudo install -m 755 -o skkbm -g skkbm /tmp/sk-kbm-rust /opt/sk-kbm/sk-kbm-rust
sudo chown -R skkbm:skkbm /var/lib/sk-kbm

sudo tee /etc/sk-kbm/sk-kbm.env > /dev/null <<'EOF'
DATABASE_URL=postgres://sk_kbm:GANTI_DENGAN_PASSWORD_KUAT@127.0.0.1:5432/sk_kbm
BIND_ADDR=127.0.0.1:8080
STORAGE_DIR=/var/lib/sk-kbm/storage
SESSION_TTL_HOURS=24
COOKIE_SECURE=true
EOF
sudo chmod 600 /etc/sk-kbm/sk-kbm.env
sudo chown root:root /etc/sk-kbm/sk-kbm.env
```

> Tidak perlu menyalin folder `static/`, `templates/`, atau `migrations/`. Binary bisa dijalankan dari direktori mana pun selama environment variabel di atas terisi.

### 2.4 Unit systemd

```bash
sudo tee /etc/systemd/system/sk-kbm.service > /dev/null <<'EOF'
[Unit]
Description=SK-KBM SMK (Rust)
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=skkbm
Group=skkbm
WorkingDirectory=/opt/sk-kbm
EnvironmentFile=/etc/sk-kbm/sk-kbm.env
ExecStart=/opt/sk-kbm/sk-kbm-rust
Restart=always
RestartSec=3

NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/sk-kbm

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now sk-kbm
sudo systemctl status sk-kbm --no-pager
```

Cek:

```bash
curl -i http://127.0.0.1:8080/healthz
journalctl -u sk-kbm -f
```

Aplikasi otomatis:
- menjalankan migrasi SQL yang sudah tertanam di binary
- mengisi pengaturan default
- membuat akun admin awal `admin@sekolah.sch.id` jika belum ada

Lalu lanjutkan konfigurasi Nginx di bagian [3](#3-nginx-reverse-proxy--https).

---

## 3. Nginx reverse proxy + HTTPS

Pasang Nginx dan Certbot:

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
```

Buat konfigurasi site (ganti `sk.sekolah.sch.id` dengan domain Anda):

```bash
sudo tee /etc/nginx/sites-available/sk-kbm > /dev/null <<'EOF'
server {
    listen 80;
    listen [::]:80;
    server_name sk.sekolah.sch.id;

    # Batas unggahan: PDF SK maks 10 MB, Excel maks 5 MB, body limit aplikasi 12 MB
    client_max_body_size 12m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
EOF

sudo ln -sf /etc/nginx/sites-available/sk-kbm /etc/nginx/sites-enabled/sk-kbm
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

Pastikan DNS domain sudah mengarah ke IP VPS, lalu terbitkan sertifikat HTTPS:

```bash
sudo certbot --nginx -d sk.sekolah.sch.id
```

Certbot otomatis mengubah konfigurasi Nginx ke HTTPS dan memasang timer perpanjangan. Uji perpanjangan:

```bash
sudo certbot renew --dry-run
```

Buka `https://sk.sekolah.sch.id`, login dengan akun admin awal, lalu ganti password.

---

## 4. Backup & restore

### 4.1 Backup (native)

Buat folder backup dan skrip:

```bash
sudo mkdir -p /var/backups/sk-kbm
sudo tee /usr/local/bin/sk-kbm-backup.sh > /dev/null <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
BACKUP_DIR="/var/backups/sk-kbm"
STAMP="$(date +%F-%H%M%S)"
export PGPASSWORD='GANTI_DENGAN_PASSWORD_KUAT'
mkdir -p "$BACKUP_DIR"
pg_dump -h 127.0.0.1 -U sk_kbm -d sk_kbm --format=custom > "$BACKUP_DIR/db-$STAMP.dump"
tar czf "$BACKUP_DIR/storage-$STAMP.tar.gz" -C /var/lib/sk-kbm/storage .
find "$BACKUP_DIR" -type f -mtime +14 -delete
EOF
sudo chmod 700 /usr/local/bin/sk-kbm-backup.sh
```

Jadwalkan setiap hari pukul 01:00:

```bash
sudo tee /etc/cron.d/sk-kbm-backup > /dev/null <<'EOF'
0 1 * * * root /usr/local/bin/sk-kbm-backup.sh >> /var/log/sk-kbm-backup.log 2>&1
EOF
```

### 4.2 Restore (native)

```bash
# Restore database (hentikan app dulu)
sudo systemctl stop sk-kbm
export PGPASSWORD='GANTI_DENGAN_PASSWORD_KUAT'
pg_restore -h 127.0.0.1 -U sk_kbm -d sk_kbm --clean --if-exists < /var/backups/sk-kbm/db-YYYY-MM-DD-HHMMSS.dump
sudo systemctl start sk-kbm

# Restore storage
sudo tar xzf /var/backups/sk-kbm/storage-YYYY-MM-DD-HHMMSS.tar.gz -C /var/lib/sk-kbm/storage
sudo chown -R skkbm:skkbm /var/lib/sk-kbm
```

---

## 5. Update aplikasi (native)

Build binary baru di komputer lokal, unggah, lalu restart service:

```bash
# di komputer lokal
cd sk-kbm-rust
git pull
cargo build --release
scp target/release/sk-kbm-rust USER@IP-VPS:/tmp/sk-kbm-rust
```

```bash
# di VPS
sudo systemctl stop sk-kbm
sudo install -m 755 -o skkbm -g skkbm /tmp/sk-kbm-rust /opt/sk-kbm/sk-kbm-rust
sudo systemctl start sk-kbm
sudo systemctl status sk-kbm --no-pager
```

- Migrasi database baru dijalankan otomatis saat aplikasi start.
- Data tetap aman karena tersimpan di PostgreSQL dan `/var/lib/sk-kbm/storage`.
- Lakukan backup sebelum update besar.

---

## 6. Metode B — Docker Compose (alternatif)

Gunakan metode ini bila lebih nyaman dengan Docker (misalnya tanpa Rust toolchain di lokal). Perlu storage lebih besar karena image Docker dan build cache.

> Tips hemat storage: build binary di lokal lalu ubah Dockerfile menjadi single-stage `FROM debian:bookworm-slim` + `COPY sk-kbm-rust`, sehingga tidak perlu image `rust` ± 2–3 GB di VPS.

### 6.1 Pasang Docker Engine + Compose plugin

```bash
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

Logout lalu login kembali (atau `newgrp docker`) agar grup `docker` aktif.

### 6.2 Ambil kode aplikasi

```bash
sudo mkdir -p /opt/sk-kbm
sudo chown "$USER":"$USER" /opt/sk-kbm
git clone <URL-REPO-ANDA> /opt/sk-kbm/app
cd /opt/sk-kbm/app/sk-kbm-rust
```

> Jika kode dikirim lewat `rsync`/`scp`, cukup salin isi folder `sk-kbm-rust/` ke `/opt/sk-kbm/app/sk-kbm-rust/`.

### 6.3 Siapkan konfigurasi produksi

Buat file `.env` untuk password database (jangan pakai password contoh di bawah):

```bash
cat > .env <<'EOF'
POSTGRES_PASSWORD=GANTI_DENGAN_PASSWORD_KUAT
EOF
chmod 600 .env
```

Buat `docker-compose.prod.yml` agar:
- PostgreSQL **tidak** diekspos ke publik (hanya jaringan internal Docker)
- Aplikasi hanya listen di `127.0.0.1:8080` (diakses Nginx)
- `COOKIE_SECURE=true` (wajib untuk HTTPS)
- container otomatis restart

```bash
cat > docker-compose.prod.yml <<'EOF'
services:
  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: sk_kbm
      POSTGRES_USER: sk_kbm
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - sk_kbm_pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U sk_kbm -d sk_kbm"]
      interval: 5s
      timeout: 5s
      retries: 20

  app:
    build: .
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      DATABASE_URL: postgres://sk_kbm:${POSTGRES_PASSWORD}@db:5432/sk_kbm
      BIND_ADDR: 0.0.0.0:8080
      STORAGE_DIR: /app/storage
      SESSION_TTL_HOURS: 24
      COOKIE_SECURE: "true"
    ports:
      - "127.0.0.1:8080:8080"
    volumes:
      - sk_kbm_storage:/app/storage

volumes:
  sk_kbm_pgdata:
  sk_kbm_storage:
EOF
```

> Jika untuk sementara deploy lewat HTTP tanpa TLS, ubah `COOKIE_SECURE` menjadi `"false"` agar cookie sesi tetap tersimpan di browser. Setelah HTTPS aktif, kembalikan ke `"true"`.

### 6.4 Build dan jalankan

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f app
```

Cek kesehatan aplikasi dari dalam VPS:

```bash
curl -i http://127.0.0.1:8080/healthz
# HTTP/1.1 200 OK
# ok
```

Aplikasi otomatis:
- menjalankan migrasi SQL yang sudah tertanam di binary
- mengisi pengaturan default
- membuat akun admin awal `admin@sekolah.sch.id` jika belum ada

Data tersimpan di dua volume Docker: `sk_kbm_pgdata` (database) dan `sk_kbm_storage` (file PDF). Lanjutkan ke konfigurasi Nginx di bagian [3](#3-nginx-reverse-proxy--https).

### 6.5 Backup (Docker)

```bash
sudo tee /usr/local/bin/sk-kbm-backup.sh > /dev/null <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="/var/backups/sk-kbm"
STAMP="$(date +%F-%H%M%S)"
COMPOSE_FILE="/opt/sk-kbm/app/sk-kbm-rust/docker-compose.prod.yml"

# 1. Database
docker compose -f "$COMPOSE_FILE" exec -T db \
  pg_dump -U sk_kbm -d sk_kbm --format=custom > "$BACKUP_DIR/db-$STAMP.dump"

# 2. File PDF (volume storage)
docker run --rm \
  -v sk-kbm-rust_sk_kbm_storage:/data:ro \
  -v "$BACKUP_DIR":/backup \
  alpine tar czf "/backup/storage-$STAMP.tar.gz" -C /data .

# 3. Rotasi: simpan 14 hari
find "$BACKUP_DIR" -type f -mtime +14 -delete
EOF
sudo chmod 700 /usr/local/bin/sk-kbm-backup.sh
```

> Nama volume bisa berbeda tergantung nama direktori/Compose project. Cek dengan `docker volume ls | grep storage`.

Jadwalkan setiap hari pukul 01:00 seperti pada bagian [4.1](#41-backup-native).

### 6.6 Restore (Docker)

```bash
# Restore database (hentikan app dulu)
docker compose -f /opt/sk-kbm/app/sk-kbm-rust/docker-compose.prod.yml stop app
docker compose -f /opt/sk-kbm/app/sk-kbm-rust/docker-compose.prod.yml exec -T db \
  pg_restore -U sk_kbm -d sk_kbm --clean --if-exists < /var/backups/sk-kbm/db-YYYY-MM-DD-HHMMSS.dump
docker compose -f /opt/sk-kbm/app/sk-kbm-rust/docker-compose.prod.yml start app

# Restore storage
docker run --rm \
  -v sk-kbm-rust_sk_kbm_storage:/data \
  -v /var/backups/sk-kbm:/backup:ro \
  alpine sh -c 'rm -rf /data/* && tar xzf /backup/storage-YYYY-MM-DD-HHMMSS.tar.gz -C /data'
```

### 6.7 Update aplikasi (Docker)

```bash
cd /opt/sk-kbm/app
git pull

cd sk-kbm-rust
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml logs -f app
```

- Migrasi database baru dijalankan otomatis saat container start.
- Data tetap aman karena tersimpan di volume `sk_kbm_pgdata` dan `sk_kbm_storage`.
- Lakukan backup sebelum update besar.
- Bersihkan build cache lama bila storage menipis: `docker image prune -f` / `docker builder prune -f`.

---

## 7. Troubleshooting

| Gejala | Penyebab & solusi |
|---|---|
| Nginx `502 Bad Gateway` | Aplikasi tidak jalan / port salah. Cek `journalctl -u sk-kbm -n 100` (native) atau `docker compose -f docker-compose.prod.yml logs app` (Docker). Pastikan listen `127.0.0.1:8080`. |
| Login berhasil tapi langsung logout / sesi hilang | `COOKIE_SECURE` tidak cocok: harus `true` saat diakses via HTTPS, `false` hanya saat uji HTTP langsung. |
| `413 Request Entity Too Large` saat upload | Tambahkan/naikkan `client_max_body_size 12m;` di blok Nginx lalu `sudo nginx -t && sudo systemctl reload nginx`. |
| Gagal koneksi database | Periksa `DATABASE_URL` di `/etc/sk-kbm/sk-kbm.env` (native) atau `.env`/compose (Docker), pastikan password sama dengan yang dibuat di PostgreSQL. Di Docker, host database adalah `db`, bukan `localhost`. |
| Container `db` tidak healthy | Lihat `docker compose -f docker-compose.prod.yml logs db`. Biasanya password/volume lama tidak sinkron; hapus volume hanya jika memang mau reset data. |
| File PDF tidak bisa dibuka user lain | File disimpan di storage lokal server yang sama dengan aplikasi. Pastikan volume `sk_kbm_storage` persisten dan izin folder dapat ditulis user aplikasi (`/var/lib/sk-kbm/storage` untuk native). |
| Lupa password admin | Ubah via SQL/psql atau reset hash sesuai skema auth, atau jalankan ulang dengan `PASSWORD_DEFAULT` lalu gunakan menu Ubah Password setelah bisa login. |
| Setelah update, fitur UI tidak muncul | Hard refresh browser (`Ctrl+F5`). Pastikan binary sudah diganti dan service direstart (`sudo systemctl restart sk-kbm`) atau `docker compose ... up -d --build`. |

---

## 8. Checklist setelah deploy

- [ ] `curl http://127.0.0.1:8080/healthz` membalas `ok`
- [ ] Domain dapat diakses via HTTPS dan sertifikat valid
- [ ] Login `admin@sekolah.sch.id` berhasil, lalu **ubah password**
- [ ] Isi menu **Pengaturan**: nama sekolah, nama & NIP kepsek, tempat SK
- [ ] Import data guru, kelas, mapel (bisa via Excel)
- [ ] Uji input massal penugasan dan Cetak SK sampai PDF terunduh
- [ ] Backup otomatis berjalan dan file backup tersimpan di `/var/backups/sk-kbm`
- [ ] Firewall hanya membuka `22`, `80`, `443`
