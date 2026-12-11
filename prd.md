# PRODUCT REQUIREMENTS DOCUMENT (FINAL)
## Aplikasi Cetak SK KBM untuk SMK / DSO
### Stack: Google Sheets + Google Apps Script

---

| **Nama Produk** | SK-KBM SMK (Sheets Edition) |
|---|---|
| **Versi Dokumen** | **2.0 FINAL** |
| **Tanggal** | 10 Desember 2026 |
| **Status** | **FINAL — Siap Eksekusi** |
| **Platform** | Google Workspace (Web App via Apps Script) |
| **Stack Teknologi** | **Google Sheets + Google Apps Script + Google Docs Template + Google Drive** |
| **Target Pengguna** | Admin Kurikulum, Kepala Sekolah, Guru, Tata Usaha (DSO) |
| **Estimasi MVP** | **~1–2 minggu** (1 developer) |
| **Ruang Lingkup** | **Hanya sampai cetak dokumen SK KBM + arsip DSO** (tidak menyusun jadwal) |

---

## 1. Latar Belakang & Problem Statement

### 1.1 Konteks
Penyusunan **SK Pembagian Tugas Mengajar** di SMK saat ini dilakukan manual: rekap data guru dan beban jam dilakukan di spreadsheet, lalu dokumen SK diketik ulang di Word. Proses ini memakan waktu 3–5 hari, rawan salah ketik, dan sulit dilacak versi finalnya.

**Jadwal KBM sendiri sudah disusun di luar sistem** (manual/oleh koordinator). Yang dibutuhkan aplikasi hanyalah:
1. Mengelola **data penugasan** (guru × mapel × kelas × jumlah jam × tugas tambahan).
2. **Mencetak dokumen SK KBM** dalam format PDF resmi secara otomatis.
3. **Mengarsipkan SK** yang telah ditandatangani beserta metadata untuk keperluan akreditasi.

### 1.2 Mengapa Google Sheets + Apps Script
Karena aplikasi **tidak menyusun jadwal** dan **tidak membutuhkan anti-konflik database**, seluruh alasan teknis untuk memakai PostgreSQL/Prisma hilang. Kebutuhan yang tersisa — "kelola baris data lalu cetak dokumen" — adalah kekuatan native spreadsheet. Google Sheets + Apps Script memberikan: biaya nol, tanpa server, kolaborasi bawaan, dan pemeliharaan oleh staf IT sekolah.

---

## 2. Tujuan Produk

1. Menyimpan data penugasan guru dalam spreadsheet terstruktur yang mudah diverifikasi.
2. Menghitung beban jam mengajar per guru secara otomatis.
3. Menghasilkan **dokumen SK KBM** (PDF) dari template resmi sekolah.
4. Mengarsipkan SK yang telah ditandatangani (scan PDF) dengan metadata yang dapat dicari.
5. Menyediakan **pengelolaan password admin melalui Sheet** (bukan hardcoded di Apps Script), sehingga dapat diubah tanpa menyentuh kode.

---

## 3. Ruang Lingkup

### 3.1 In Scope (Fase 1 — Final)
- Manajemen data via Google Sheets: **Guru, Penugasan, Users, Arsip DSO, Pengaturan**.
- **Halaman login** (Web App) dengan validasi terhadap Sheet `Users`.
- **Halaman pengelolaan password** — password disimpan di Sheet, dapat diubah oleh Admin tanpa membuka editor Apps Script.
- **Dashboard beban kerja guru** (hitung jam dari data Penugasan, indikator warna).
- **Generator SK KBM**: isi Google Docs template → ekspor PDF → simpan ke Drive.
- **Upload SK yang sudah ditandatangani** (PDF) ke Google Drive + catat metadata ke Sheet `ArsipDSO`.
- **Pencarian & unduh arsip DSO** berdasarkan tahun ajaran, semester, jenis, nomor SK.
- **RBAC sederhana**: Admin Kurikulum, Kepala Sekolah, Guru, Tata Usaha.
- **Portal Guru**: lihat penugasan & jam mengajar pribadi, unduh SK terkait.

### 3.2 Out of Scope
- Penyusunan jadwal / grid / drag-and-drop.
- Deteksi bentrok jadwal (tidak relevan — jadwal di luar sistem).
- Entitas Ruangan.
- Integrasi Dapodik, penilaian siswa, presensi.
- Auto-scheduling.

---

## 4. Persona & Role Pengguna

| Role | Deskripsi | Hak Akses |
|---|---|---|
| **Admin Kurikulum** | Staf penyusun data penugasan & cetak SK | Edit Sheet Penugasan, generate SK, ubah password, kelola arsip |
| **Kepala Sekolah** | Approver SK | Lihat semua data, tandai SK "Approved", unduh arsip |
| **Guru** | Pengguna | Lihat penugasan & jam pribadi, unduh SK terkait |
| **Tata Usaha (DSO)** | Pengelola arsip | Upload SK final, edit metadata arsip, unduh |

---

## 5. Arsitektur Sistem

```
┌──────────────────────────────────────────────────────────────┐
│                    Google Workspace                          │
│                                                              │
│  ┌────────────────┐   ┌────────────────┐   ┌──────────────┐  │
│  │ Google Sheets  │   │ Apps Script    │   │ Google Drive │  │
│  │ (Database)     │◄──│ (Web App +     │──►│ (File SK &   │  │
│  │                │   │  Logic)        │   │  Arsip DSO)  │  │
│  │ • Users        │   │                │   │              │  │
│  │ • Guru         │   │ • Auth.gs      │   │ • SK drafts  │  │
│  │ • Penugasan    │   │ • SkGen.gs     │   │ • SK signed  │  │
│  │ • ArsipDSO     │   │ • DsoArsip.gs  │   │ • Template   │  │
│  │ • Pengaturan   │   │ • Index.html   │   │              │  │
│  └────────────────┘   └────────┬───────┘   └──────────────┘  │
│                                │                             │
│                     ┌──────────▼──────────┐                  │
│                     │ Google Docs Template│                  │
│                     │   (SK_KBM_Template) │                  │
│                     └─────────────────────┘                  │
└──────────────────────────────────────────────────────────────┘
                                │
                                ▼
                    Browser (Web App URL)
                    - Login page
                    - Dashboard
                    - Form penugasan
                    - Tombol Cetak SK
                    - Upload arsip
```

**Alur cetak SK:**
1. Admin isi/verifikasi Sheet `Penugasan`.
2. Klik "Cetak SK" di Web App → Apps Script membaca Penugasan → salin Google Docs template → ganti placeholder (`{{nomor_sk}}`, tabel penugasan, `{{tahun_ajaran}}`, `{{tanggal}}`) → ekspor PDF → simpan ke folder Drive → catat ke Sheet `ArsipDSO` (status DRAFT).
3. Kepala Sekolah review → approve (status berubah).
4. TU cetak fisik → scan → **upload PDF bertanda tangan** ke Web App → file masuk Drive, metadata masuk Sheet `ArsipDSO` (status SIGNED).

---

## 6. Struktur Google Sheets (Database)

Satu spreadsheet bernama **`SK_KBM_Database`** dengan **5 sheet**:

### 6.1 Sheet `Users` — **menyimpan password, dapat diubah tanpa buka Apps Script**

| Kolom | Tipe | Keterangan |
|---|---|---|
| A: `email` | text | Email login (harus cocok dengan akun Google) |
| B: `nama` | text | Nama lengkap |
| C: `password` | text | **Password yang dapat diubah langsung di Sheet** |
| D: `role` | text | `ADMIN_KURIKULUM` / `KEPALA_SEKOLAH` / `GURU` / `TATA_USAHA` |
| E: `guru_id` | text | Opsional, tautan ke Sheet Guru |
| F: `aktif` | boolean | `TRUE`/`FALSE` |
| G: `updated_at` | datetime | Diisi otomatis oleh Apps Script |

> **Catatan keamanan:** Password disimpan sebagai **hash** (SHA-256 + salt) yang dihasilkan oleh Apps Script saat Admin mengubah password lewat Web App. Jika Admin mengubah manual di Sheet, password harus berupa plaintext yang akan di-hash pada login pertama — **tidak disarankan**. Solusi yang disarankan: sediakan **halaman "Ubah Password"** di Web App yang menulis hash ke Sheet. Dengan begitu, perubahan password **tetap dapat dilakukan tanpa membuka editor Apps Script** (cukup lewat Web App), dan Sheet tetap menjadi sumber kebenaran. Untuk sekolah dengan kebutuhan sederhana, **plaintext di Sheet dengan proteksi range** (hanya Admin yang boleh edit) juga dapat diterima — beri opsi konfigurasi di `Pengaturan` (`HASH_MODE = TRUE/FALSE`).

### 6.2 Sheet `Guru`

| Kolom | Keterangan |
|---|---|
| `guru_id` | ID unik (misal `G001`) |
| `nip` | NIP/NUPTK |
| `nama` | Nama lengkap |
| `max_jam` | Maksimal jam (default 24) |
| `aktif` | TRUE/FALSE |

### 6.3 Sheet `Penugasan` — inti data SK

| Kolom | Keterangan |
|---|---|
| `id` | ID baris (otomatis) |
| `guru_id` | Relasi ke Guru |
| `nama_guru` | Lookup (untuk kemudahan baca) |
| `mapel` | Nama mata pelajaran |
| `kelas` | Nama kelas (misal `X RPL 1`) |
| `jp` | Jumlah jam per minggu |
| `tugas_tambahan` | Opsional (misal "Wali Kelas X RPL 1") |
| `tahun_ajaran` | `2026/2027` |
| `semester` | 1 / 2 |
| `catatan` | Opsional |

> Tidak ada aturan unik — guru boleh muncul di banyak baris (mengajar beberapa kelas). Ini yang membuat anti-konflik database tidak diperlukan.

### 6.4 Sheet `ArsipDSO`

| Kolom | Keterangan |
|---|---|
| `id` | ID arsip |
| `tahun_ajaran` | |
| `semester` | |
| `jenis` | `SK_KBM` / `SK_TUGAS_TAMBAHAN` / `LAINNYA` |
| `nomor_sk` | Nomor SK |
| `tanggal_sk` | Tanggal penetapan |
| `status` | `DRAFT` / `APPROVED` / `SIGNED` |
| `file_id` | Google Drive File ID (draft atau signed) |
| `signed_file_id` | Drive File ID untuk PDF bertanda tangan |
| `uploaded_by` | Email pengunggah |
| `uploaded_at` | Timestamp |
| `catatan` | Opsional |

### 6.5 Sheet `Pengaturan`

| Key | Value | Keterangan |
|---|---|---|
| `NAMA_SEKOLAH` | SMK ... | Untuk kop dokumen |
| `NIP_KEPSEK` | ... | Tanda tangan |
| `NAMA_KEPSEK` | ... | |
| `TEMPLATE_DOCS_ID` | ... | ID Google Docs template SK |
| `FOLDER_OUTPUT_ID` | ... | ID folder Drive untuk PDF |
| `FOLDER_ARSIP_ID` | ... | ID folder Drive untuk arsip signed |
| `HASH_MODE` | TRUE/FALSE | Hash password atau plaintext |
| `PASSWORD_DEFAULT` | ... | Password awal user baru |

---

## 7. Kebutuhan Fungsional

### 7.1 Modul Autentikasi (FR-AUTH)

| ID | Requirement | Prioritas |
|---|---|---|
| FR-AUTH-01 | Halaman login menerima email + password, divalidasi terhadap Sheet `Users`. | Must |
| FR-AUTH-02 | Session disimpan di `PropertiesService.getUserProperties()` (bertahan antar request). | Must |
| FR-AUTH-03 | **Halaman "Ubah Password"** menulis hash baru ke Sheet `Users` — **tanpa perlu membuka editor Apps Script**. | Must |
| FR-AUTH-04 | Admin dapat mengubah password user lain lewat halaman yang sama (dengan validasi role). | Must |
| FR-AUTH-05 | Logout menghapus session. | Must |
| FR-AUTH-06 | Middleware `requireRole()` memblokir akses halaman sesuai role. | Must |

### 7.2 Modul Master Data (FR-MD)

| ID | Requirement | Prioritas |
|---|---|---|
| FR-MD-01 | Admin dapat CRUD data Guru melalui Web App (menulis ke Sheet `Guru`). | Must |
| FR-MD-02 | Data Guru juga dapat diedit langsung di Sheet (dengan proteksi range). | Must |
| FR-MD-03 | Validasi sederhana: `guru_id` unik, `nama` wajib, `max_jam` angka. | Must |

### 7.3 Modul Penugasan (FR-PG)

| ID | Requirement | Prioritas |
|---|---|---|
| FR-PG-01 | Admin dapat CRUD baris penugasan (guru, mapel, kelas, jp, tugas tambahan). | Must |
| FR-PG-02 | Form input di Web App; data tersimpan ke Sheet `Penugasan`. | Must |
| FR-PG-03 | Data Penugasan juga dapat diedit langsung di Sheet. | Must |
| FR-PG-04 | Filter per tahun ajaran & semester. | Must |
| FR-PG-05 | Import massal dari CSV/Excel (opsional, fase 2). | Could |

### 7.4 Modul Beban Kerja (FR-BK)

| ID | Requirement | Prioritas |
|---|---|---|
| FR-BK-01 | Sistem menjumlahkan `jp` per guru dari Sheet `Penugasan` (filter TA + semester). | Must |
| FR-BK-02 | Dashboard menampilkan indikator: Hijau (≥24), Kuning (18–23), Merah (<18). | Must |
| FR-BK-03 | Total jam termasuk `tugas_tambahan` (jika diisi angka JP ekuivalen). | Should |

### 7.5 Modul Cetak SK (FR-SK) — **inti aplikasi**

| ID | Requirement | Prioritas |
|---|---|---|
| FR-SK-01 | Admin klik "Cetak SK" pada halaman generator. | Must |
| FR-SK-02 | Sistem menyalin Google Docs template (`TEMPLATE_DOCS_ID`) ke folder sementara. | Must |
| FR-SK-03 | Sistem mengganti placeholder: `{{nomor_sk}}`, `{{tahun_ajaran}}`, `{{semester}}`, `{{tanggal}}`, `{{nama_sekolah}}`, `{{nama_kepsek}}`, `{{nip_kepsek}}`, dan **tabel penugasan** (daftar baris dari Sheet Penugasan). | Must |
| FR-SK-04 | Sistem mengekspor Docs ke PDF (`DriveApp`/`DocsApp`), menyimpan ke `FOLDER_OUTPUT_ID`. | Must |
| FR-SK-05 | Sistem mencatat baris baru di Sheet `ArsipDSO` dengan status `DRAFT` dan `file_id`. | Must |
| FR-SK-06 | Kepala Sekolah dapat menandai SK `APPROVED` lewat Web App. | Must |
| FR-SK-07 | Nomor SK otomatis (format: `{urut}/SK-KBM/{bulan}/{tahun}`) atau manual. | Must |
| FR-SK-08 | Template Docs dapat dikustomisasi sekolah (kop, logo, format tabel). | Must |

### 7.6 Modul Upload SK Bertanda Tangan (FR-UP) — **fitur baru**

| ID | Requirement | Prioritas |
|---|---|---|
| FR-UP-01 | TU/Admin dapat mengunggah file PDF SK yang sudah ditandatangani melalui Web App. | Must |
| FR-UP-02 | Upload menggunakan `google.script.run` dengan `File` → disimpan ke `FOLDER_ARSIP_ID`. | Must |
| FR-UP-03 | Metadata wajib: tahun ajaran, semester, jenis, nomor SK, tanggal SK. | Must |
| FR-UP-04 | Sistem mencatat `signed_file_id`, `uploaded_by`, `uploaded_at`, status `SIGNED` ke Sheet `ArsipDSO`. | Must |
| FR-UP-05 | File lama (draft) tetap tersimpan; `signed_file_id` adalah versi final. | Must |
| FR-UP-06 | Validasi tipe file (PDF) dan ukuran (maks 10 MB). | Must |

### 7.7 Modul Arsip DSO (FR-DSO)

| ID | Requirement | Prioritas |
|---|---|---|
| FR-DSO-01 | Daftar arsip dapat difilter berdasarkan TA, semester, jenis, nomor SK, status. | Must |
| FR-DSO-02 | Pencarian teks bebas pada nomor SK & catatan. | Must |
| FR-DSO-03 | Unduh file: `signed_file_id` diutamakan, fallback ke `file_id`. | Must |
| FR-DSO-04 | Log aktivitas (upload, approve, edit metadata) dicatat di Sheet `Log` (tambahan). | Should |

### 7.8 Modul Portal Guru (FR-GR)

| ID | Requirement | Prioritas |
|---|---|---|
| FR-GR-01 | Guru login dan melihat penugasan pribadi (filter `guru_id`). | Must |
| FR-GR-02 | Guru melihat total jam mengajar pribadi. | Must |
| FR-GR-03 | Guru dapat mengunduh SK terkait (jika sudah SIGNED). | Should |

---

## 8. Kebutuhan Non-Fungsional (NFR)

| ID | Kategori | Requirement |
|---|---|---|
| NFR-01 | **Performance** | Halaman Web App termuat < 3 detik. Generate SK < 30 detik (batas Apps Script 6 menit aman). |
| NFR-02 | **Usability** | Antarmuka sederhana; Admin Kurikulum dapat menggunakannya dengan pelatihan ≤ 1 jam. |
| NFR-03 | **Compatibility** | Berjalan di Chrome/Edge/Firefox modern; responsif untuk tablet. |
| NFR-04 | **Security** | Password di-hash (SHA-256 + salt) atau plaintext di Sheet dengan proteksi range (konfigurasi `HASH_MODE`). Akses Sheet dibatasi (hanya Admin & Apps Script). Upload PDF divalidasi tipe & ukuran. |
| NFR-05 | **Data Integrity** | Data Penugasan divalidasi (guru ada di Sheet Guru, jp angka positif). Tidak ada constraint unik (memang tidak dibutuhkan). |
| NFR-06 | **Audit Trail** | Setiap generate SK, approve, upload, dan edit metadata dicatat di Sheet `Log`. |
| NFR-07 | **Maintainability** | Semua kode di Apps Script; konfigurasi di Sheet `Pengaturan`; template di Google Docs terpisah. |
| NFR-08 | **Quota Awareness** | Operasi mengikuti kuota Apps Script (6 menit/eksekusi, kuota harian aman untuk frekuensi per-semester). |

---

## 9. Struktur Proyek Apps Script

```
Apps Script Project (terikat ke spreadsheet SK_KBM_Database)
├── appsscript.json          # konfigurasi webapp, scope OAuth
├── Code.gs                  # doGet/doPost, routing halaman
├── Auth.gs                  # login, logout, ubah password, requireRole
├── Master.gs                # CRUD Guru
├── PenugasanService.gs      # CRUD Penugasan, filter, hitung beban kerja
├── SkGenerator.gs           # generate SK: copy Docs, replace placeholder, export PDF
├── DsoArsip.gs              # upload PDF bertanda tangan, pencarian, unduh
├── Log.gs                   # tulis log aktivitas
├── Index.html               # halaman login
├── Dashboard.html           # dashboard beban kerja + menu
├── Penugasan.html           # form CRUD penugasan
├── CetakSK.html             # form generator SK
├── UbahPassword.html        # halaman ubah password (tanpa buka editor)
├── UploadSK.html            # form upload PDF bertanda tangan
├── ArsipDSO.html            # daftar & pencarian arsip
└── PortalGuru.html          # halaman guru
```

> **Catatan:** Apps Script tidak mengizinkan dua file dengan nama dasar sama dalam satu project. Karena ada `Penugasan.html`, modul backend-nya dinamai `PenugasanService.gs` agar tidak bentrok.

### 9.1 Contoh `Auth.gs` — ubah password tanpa menyentuh kode

```javascript
function login(email, password) {
  const sheet = SpreadsheetApp.getActive().getSheetByName('Users')
  const rows = sheet.getDataRange().getValues()
  const hashMode = getSetting('HASH_MODE') === 'TRUE'

  for (let i = 1; i < rows.length; i++) {
    const [e, nama, storedPass, role, guruId, aktif] = rows[i]
    if (e === email && aktif === true) {
      const cocok = hashMode ? hashPassword(password) === storedPass : password === storedPass
      if (cocok) {
        PropertiesService.getUserProperties().setProperty('session', JSON.stringify({ email, nama, role, guruId }))
        return { ok: true, role }
      }
    }
  }
  return { ok: false, message: 'Email atau password salah' }
}

function ubahPassword(emailTarget, passwordBaru, olehEmail) {
  const session = JSON.parse(PropertiesService.getUserProperties().getProperty('session') || '{}')
  if (!session.role) throw new Error('Belum login')
  if (session.role !== 'ADMIN_KURIKULUM' && session.email !== emailTarget) {
    throw new Error('Tidak berwenang')
  }

  const sheet = SpreadsheetApp.getActive().getSheetByName('Users')
  const rows = sheet.getDataRange().getValues()
  const hashMode = getSetting('HASH_MODE') === 'TRUE'
  const stored = hashMode ? hashPassword(passwordBaru) : passwordBaru

  for (let i = 1; i < rows.length; i++) {
    if (rows[i][0] === emailTarget) {
      sheet.getRange(i + 1, 3).setValue(stored)       // kolom C = password
      sheet.getRange(i + 1, 7).setValue(new Date())   // kolom G = updated_at
      logAktivitas(olehEmail, 'UBAH_PASSWORD', emailTarget)
      return { ok: true }
    }
  }
  return { ok: false, message: 'User tidak ditemukan' }
}

function hashPassword(plain) {
  const salt = getSetting('PASSWORD_SALT') || 'sk-kbm-smk'
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, plain + salt)
  return digest.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('')
}
```

> **Poin kunci:** password tersimpan di Sheet `Users` kolom C. Admin dapat mengubahnya lewat halaman `UbahPassword.html` (Web App) **atau** langsung mengedit Sheet (jika `HASH_MODE=FALSE`). **Tidak perlu membuka editor Apps Script sama sekali.**

### 9.2 Contoh `SkGenerator.gs` — cetak SK

```javascript
function generateSK(payload) {
  const { nomorSk, tahunAjaran, semester, tanggal } = payload
  const templateId = getSetting('TEMPLATE_DOCS_ID')
  const folderOut = DriveApp.getFolderById(getSetting('FOLDER_OUTPUT_ID'))

  // 1. Copy template
  const copy = DriveApp.getFileById(templateId).makeCopy(`SK_KBM_${nomorSk}`, folderOut)
  const doc = DocumentApp.openById(copy.getId())
  const body = doc.getBody()

  // 2. Replace placeholder teks
  body.replaceText('{{nomor_sk}}', nomorSk)
  body.replaceText('{{tahun_ajaran}}', tahunAjaran)
  body.replaceText('{{semester}}', String(semester))
  body.replaceText('{{tanggal}}', tanggal)
  body.replaceText('{{nama_sekolah}}', getSetting('NAMA_SEKOLAH'))
  body.replaceText('{{nama_kepsek}}', getSetting('NAMA_KEPSEK'))
  body.replaceText('{{nip_kepsek}}', getSetting('NIP_KEPSEK'))

  // 3. Isi tabel penugasan
  const penugasan = getPenugasan(tahunAjaran, semester)
  const table = body.getTables()[0]
  penugasan.forEach((p, idx) => {
    const row = table.appendTableRow()
    row.appendTableCell(String(idx + 1))
    row.appendTableCell(p.nama_guru)
    row.appendTableCell(p.mapel)
    row.appendTableCell(p.kelas)
    row.appendTableCell(String(p.jp))
    row.appendTableCell(p.tugas_tambahan || '-')
  })

  doc.saveAndClose()

  // 4. Export PDF
  const pdfBlob = DriveApp.getFileById(copy.getId()).getAs('application/pdf')
  const pdfFile = folderOut.createFile(pdfBlob.setName(`SK_KBM_${nomorSk}.pdf`))

  // 5. Catat ke ArsipDSO (status DRAFT)
  catatArsip({
    tahun_ajaran: tahunAjaran, semester, jenis: 'SK_KBM',
    nomor_sk: nomorSk, tanggal_sk: tanggal, status: 'DRAFT',
    file_id: pdfFile.getId(),
  })

  logAktivitas(Session.getActiveUser().getEmail(), 'GENERATE_SK', nomorSk)
  return { ok: true, fileId: pdfFile.getId(), url: pdfFile.getUrl() }
}
```

### 9.3 Contoh `DsoArsip.gs` — upload SK bertanda tangan

```javascript
function uploadSignedSK(formObject) {
  const { nomorSk, tahunAjaran, semester, jenis, tanggalSk } = formObject
  const fileBlob = formObject.fileBlob  // dari google.script.run (File)

  if (fileBlob.getContentType() !== 'application/pdf') {
    throw new Error('File harus PDF')
  }
  if (fileBlob.getBytes().length > 10 * 1024 * 1024) {
    throw new Error('Ukuran maksimal 10 MB')
  }

  const folder = DriveApp.getFolderById(getSetting('FOLDER_ARSIP_ID'))
  const saved = folder.createFile(fileBlob.setName(`SIGNED_${nomorSk}.pdf`))

  const existing = findArsip(nomorSk, tahunAjaran, semester)
  if (existing) {
    updateArsip(existing.rowIndex, {
      status: 'SIGNED',
      signed_file_id: saved.getId(),
      uploaded_by: Session.getActiveUser().getEmail(),
      uploaded_at: new Date(),
    })
  } else {
    catatArsip({
      tahun_ajaran: tahunAjaran, semester, jenis,
      nomor_sk: nomorSk, tanggal_sk: tanggalSk,
      status: 'SIGNED', signed_file_id: saved.getId(),
      uploaded_by: Session.getActiveUser().getEmail(),
      uploaded_at: new Date(),
    })
  }

  logAktivitas(Session.getActiveUser().getEmail(), 'UPLOAD_SIGNED', nomorSk)
  return { ok: true, fileId: saved.getId() }
}
```

---

## 10. Alur Pengguna Utama

### Alur Cetak SK
1. Admin Kurikulum login → verifikasi Sheet `Guru` & `Penugasan`.
2. Buka halaman **Cetak SK** → isi nomor SK, tahun ajaran, semester, tanggal.
3. Klik **"Cetak"** → Apps Script:
   - Copy template Docs.
   - Replace placeholder + isi tabel penugasan.
   - Ekspor PDF ke folder Drive.
   - Catat baris baru di Sheet `ArsipDSO` (status `DRAFT`).
4. PDF dapat diunduh dari Web App.
5. Kepala Sekolah login → buka **Arsip DSO** → tandai **`APPROVED`**.

### Alur Upload SK Bertanda Tangan
1. SK dicetak fisik → ditandatangani Kepala Sekolah.
2. TU/Admin login → buka halaman **Upload SK**.
3. Pilih file PDF hasil scan → isi metadata (nomor, tanggal, TA, semester, jenis).
4. Klik **"Unggah"** → file masuk `FOLDER_ARSIP_ID`, metadata tercatat di Sheet `ArsipDSO` (status `SIGNED`, `signed_file_id` terisi).
5. Guru dapat mengunduh versi final dari Portal Guru.

### Alur Ubah Password (tanpa editor Apps Script)
1. Admin login → buka **Ubah Password**.
2. Pilih user (atau diri sendiri) → masukkan password baru → simpan.
3. Apps Script menulis hash ke Sheet `Users` kolom C.
4. **(Alternatif)** Admin dapat langsung mengedit Sheet `Users` kolom C (jika `HASH_MODE=FALSE`) — perubahan langsung berlaku pada login berikutnya.

---

## 11. Kriteria Keberhasilan

| Metrik | Target |
|---|---|
| Waktu penyusunan SK (dari data siap hingga PDF) | **< 10 menit** |
| Kesalahan ketik pada dokumen SK | **0** (data dari Sheet, bukan ketik ulang) |
| Kelengkapan arsip SK bertanda tangan per semester | **100%** dalam 7 hari setelah penetapan |
| Kemudahan ubah password tanpa developer | **Ya** (lewat Sheet/Web App) |
| Kepuasan Admin Kurikulum | Skor **≥ 4/5** |

---

## 12. Batasan & Asumsi

- **Asumsi:** Sekolah memiliki akun Google Workspace (atau minimal akun Google dengan Drive cukup).
- **Asumsi:** Jadwal KBM disusun di luar sistem; aplikasi hanya mengelola data penugasan.
- **Batasan:** Data berskala kecil–menengah (≤ ~2.000 baris penugasan per semester) — di luar itu Sheets mulai lambat.
- **Batasan:** Kuota Apps Script (6 menit/eksekusi) — aman untuk frekuensi per-semester.
- **Batasan:** Password di Sheet memerlukan proteksi range + akses terbatas agar aman.

---

## 13. Roadmap

| Fase | Fitur | Estimasi |
|---|---|---|
| **Fase 1 (MVP)** | Auth + ubah password via Web App, CRUD Guru & Penugasan, dashboard beban kerja, generate SK PDF, upload SK bertanda tangan, arsip DSO, portal guru | **~1–2 minggu** |
| **Fase 2** | Import CSV penugasan, notifikasi email saat SK di-approve, log viewer, template SK ganda (SK Tugas Tambahan) | 1 minggu |
| **Fase 3** | Migrasi ke Node.js + PostgreSQL + Prisma jika skala tumbuh & butuh penyusunan jadwal | — |

---

## 14. Persetujuan

| Peran | Nama | Tanda Tangan | Tanggal |
|---|---|---|---|
| Product Owner | | | |
| Kepala Sekolah | | | |
| Wakil Kurikulum | | | |
| Perwakilan Guru | | | |
| Staf TU/DSO | | | |

---

**— AKHIR DOKUMEN PRD FINAL v2.0 —**

Dokumen ini menjadi acuan tunggal pengembangan **Aplikasi Cetak SK KBM SMK (Sheets + Apps Script)**. Perubahan di luar cakupan dikelola melalui *change request* pada revisi berikutnya.