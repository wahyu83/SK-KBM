# SK-KBM SMK (Sheets Edition)

Aplikasi web Google Apps Script untuk mengelola penugasan mengajar, mencetak SK KBM ke PDF, dan mengarsipkan SK bertanda tangan. Database memakai satu Google Spreadsheet; dokumen memakai Google Docs template dan Google Drive.

UI memakai tema **orange lembut** dengan permukaan hangat, aksen oranye, dan teks cokelat gelap. Seluruh token warna ada di `Styles.html` pada blok `:root` bila ingin disesuaikan.

## Isi proyek

```
appsscript.json     Konfigurasi Web App dan scope OAuth
Code.gs             Router halaman, helper spreadsheet, util
Auth.gs             Login, logout, session, ubah password, requireRole
Setup.gs            Inisialisasi sheet, pengaturan awal, admin pertama
Master.gs           CRUD Guru, Kelas, Mapel
PenugasanService.gs CRUD Penugasan, beban kerja, dashboard, portal guru
RekapService.gs     Rekap kelas, guru, mapel, jumlah jam, export PDF rekap
SkGenerator.gs      Generate SK: copy Docs, placeholder, ekspor PDF
DsoArsip.gs         Pencarian arsip, approval, upload PDF signed
Log.gs              Audit trail
Styles.html         Design system orange lembut
Client.html         Helper JavaScript bersama (API, toast, dialog, menu)
Index.html          Login
Dashboard.html      Dashboard beban kerja
Rekap.html          Rekap data KBM dan export PDF
Guru.html           Master data guru
KelasMapel.html     CRUD kelas dan mata pelajaran
Penugasan.html      Data penugasan
CetakSK.html        Generator SK
Pengaturan.html     Pengaturan sekolah, periode aktif, Drive, dan password
UbahPassword.html   Ubah password
UploadSK.html       Upload SK bertanda tangan
ArsipDSO.html       Arsip dan pencarian
PortalGuru.html     Portal guru
Denied.html         Halaman akses ditolak
```

> **Catatan Apps Script:** nama dasar file harus unik dalam satu project. Karena ada halaman `Penugasan.html`, modul backend-nya dinamai `PenugasanService.gs`. Jangan membuat `Penugasan.gs` bersamaan dengan `Penugasan.html`, karena editor akan menolak file kedua sebagai duplikat.

## 1. Menyiapkan spreadsheet

1. Buat Google Spreadsheet baru bernama `SK_KBM_Database`.
2. Buka **Extensions → Apps Script**.
3. Buat file sesuai daftar di atas (atau gunakan `clasp`), lalu salin seluruh isi file.
4. Simpan, lalu muat ulang spreadsheet.
5. Dari menu **SK-KBM → Inisialisasi Database**, jalankan inisialisasi.

Inisialisasi membuat sheet `Users`, `Guru`, `Kelas`, `Mapel`, `Penugasan`, `ArsipDSO`, `Pengaturan`, dan `Log`, mengisi header, nilai pengaturan awal, serta satu akun admin:

```
Email    : admin@sekolah.sch.id
Password : admin123
```

Segera masuk dan ubah password melalui halaman **Ubah Password**.

## 2. Mengisi Pengaturan

Semua key di bawah dapat diubah lewat menu **Pengaturan** di Web App (Admin Kurikulum) atau langsung di Sheet `Pengaturan`.

| Key | Contoh nilai | Keterangan |
|---|---|---|
| `NAMA_SEKOLAH` | `SMK Negeri 1 Contoh` | Kop dokumen |
| `NAMA_KEPSEK` | `Drs. Nama Kepala Sekolah, M.Pd.` | Nama penanda tangan |
| `NIP_KEPSEK` | `19700101 199501 1 001` | NIP penanda tangan |
| `TEMPLATE_DOCS_ID` | `1AbCd...` | ID Google Docs template SK |
| `FOLDER_OUTPUT_ID` | `1XyZ...` | Folder Drive untuk PDF hasil generate |
| `FOLDER_ARSIP_ID` | `1Qwe...` | Folder Drive untuk PDF bertanda tangan |
| `HASH_MODE` | `TRUE` | `TRUE` = hash SHA-256, `FALSE` = plaintext |
| `PASSWORD_DEFAULT` | `admin123` | Password awal akun baru |
| `PASSWORD_SALT` | `sk-kbm-smk` | Salt hash, jangan diubah setelah ada user |
| `TAHUN_AJARAN_AKTIF` | `2026/2027` | Tahun ajaran default di semua halaman. Kosongkan untuk memakai tahun ajaran berjalan |
| `SEMESTER_AKTIF` | `1` | Semester default (`1` Ganjil / `2` Genap). Bisa diubah lewat menu **Pengaturan** atau panel **Periode aktif** di Dashboard |

ID folder/file diambil dari URL Google Drive, misalnya:
`https://drive.google.com/drive/folders/1XyZ...` → ID-nya `1XyZ...`.

## 3. Menyiapkan template Google Docs

Template adalah file Google Docs biasa. Buat kop sekolah, logo, dan format tanda tangan seperti dokumen resmi. Di dalam body, gunakan placeholder berikut:

| Placeholder | Diganti dengan |
|---|---|
| `{{nomor_sk}}` | Nomor SK |
| `{{tahun_ajaran}}` | `2026/2027` |
| `{{semester}}` | `1` atau `2` |
| `{{semester_text}}` | `Ganjil` atau `Genap` |
| `{{tanggal}}` | Tanggal dalam format Indonesia |
| `{{nama_sekolah}}` | Dari Sheet Pengaturan |
| `{{nama_kepsek}}` | Dari Sheet Pengaturan |
| `{{nip_kepsek}}` | Dari Sheet Pengaturan |

Template **wajib memiliki satu tabel** sebagai area daftar guru. Baris dan kolom tabel template akan diganti; generator menulis satu blok per guru, diurutkan berdasarkan `guru_id`:

```
NAMA GURU, S.Pd.
NIP. 19800101 200501 1 001
Jabatan: Guru Ahli Madya Pangkat: Pembina TK.1, IV/b
Tugas Tambahan: Wakil Kepala Sekolah Bidang Kurikulum, Wali Kelas X TKJ 1
Tugas Mengajar : Beban Tugas Mengajar 8JP
– Bahasa Inggris: XI TKJ 1 (4JP), XI TKJ 2 (4JP)
Beban Tugas Mengajar dan Tugas Tambahan: 20JP
```

Jabatan dan pangkat/golongan ruang diambil dari halaman Data Guru. Total beban mengajar mencakup angka JP pada `tugas_tambahan` bila ditulis seperti `2 JP`. Tabel template boleh memiliki berapa pun kolom; sel pada tiap baris akan digabung menjadi satu sel. Placeholder diganti di body dan footer dokumen.

**Footer dokumen:** generator menambahkan baris footer `Semester Ganjil/Genap · Tahun Pelajaran {tahun_ajaran} · {nama_sekolah}` bila footer template belum memuatnya. Placeholder seperti `{{semester_text}}`, `{{tahun_ajaran}}`, dan `{{nama_sekolah}}` juga diganti bila Anda menuliskannya di footer template. Nomor halaman dinamis memakai field **Page number** Google Docs: sisipkan sekali di footer template melalui **Insert → Page number** (pilih format nomor halaman), lalu generator mempertahankannya di salinan dokumen. Jika template belum punya footer, generator tetap membuat footer metadata tanpa nomor halaman.

## 4. Deploy Web App

1. Di Apps Script, buka **Deploy → Manage deployments** lalu edit deployment yang dipakai (atau **New deployment → Web app**).
2. **Execute as**: `Me` (pemilik deployment).
3. **Who has access**: `Anyone` (agar bisa di-embed di Google Sites dan dibuka tanpa login Google).
4. Pilih versi terbaru lalu simpan. URL `/exec` tidak berubah bila mengedit deployment yang sama.

`appsscript.json` sudah diset `executeAs: USER_DEPLOYING` dan `access: ANYONE`. Karena skrip berjalan sebagai pemilik, pengunjung tidak perlu diberi akses langsung ke spreadsheet database; cukup pemilik deployment yang punya akses. Login tetap memakai Sheet `Users` (email + password), bukan akun Google.

Session aplikasi memakai token acak di URL (`&token=...`) yang juga disimpan di localStorage browser, umur 12 jam, disimpan di Script Properties (`SESSION_*`). Jangan membagikan URL yang sedang login karena token ada di query string. Logout menghapus token di server dan browser.

**Bila memakai `DOMAIN` bukan `ANYONE`:** pastikan deployment tetap versi terbaru setelah `clasp push`/edit kode; menekan tombol deploy ulang tidak otomatis mengubah versi deployment yang sudah ada.

**Embed di Google Sites:** gunakan **Insert → Embed → By URL** dan tempel URL `/exec`. Semua halaman memakai `<base target="_self">` sehingga navigasi tetap di dalam iframe; unduhan PDF membuka tab baru (`target="_blank"`).

**Penting untuk unduhan:** PDF dibuat di Drive pemilik deployment. Agar Kepala Sekolah, TU, dan Guru dapat membuka tautan unduhan, bagikan folder `FOLDER_OUTPUT_ID` dan `FOLDER_ARSIP_ID` ke pengguna terkait (misalnya seluruh domain sekolah dengan akses Viewer), atau gunakan folder bersama yang sudah di-share.

## 5. Role dan akses

| Role | Halaman |
|---|---|
| `ADMIN_KURIKULUM` | Dashboard, Rekap, Guru, Kelas & Mapel, Penugasan, Cetak SK, Arsip, Upload, Pengaturan, Ubah Password |
| `KEPALA_SEKOLAH` | Dashboard, Rekap, Arsip, Ubah Password |
| `TATA_USAHA` | Arsip, Upload SK, Ubah Password |
| `GURU` | Portal Guru, Ubah Password |

Role dan password disimpan di Sheet `Users`. Untuk Guru, isi kolom `guru_id` dengan ID dari Sheet `Guru` agar portal menampilkan penugasan pribadi.

## 6. Alur kerja

1. **Admin** menambah guru di halaman Data Guru (termasuk jabatan serta pangkat/golongan ruang), serta kelas dan mata pelajaran di halaman **Kelas & Mapel**.
2. **Admin** menambah baris penugasan (guru × mapel × kelas × JP). Nilai mapel/kelas baru yang ditambahkan dari halaman Penugasan otomatis ikut tercatat di Sheet `Kelas` / `Mapel`. Tombol **Tambah massal** memungkinkan admin memilih beberapa kelas sekaligus untuk satu guru dan mapel; setiap kelas tersimpan sebagai satu baris penugasan. Halaman Penugasan menyediakan filter guru, mapel, kelas, dan tugas tambahan (plus pencarian teks dan tombol **Reset filter**), dan baris **Jumlah total** di bawah tabel menampilkan total JP dari baris yang sedang ditampilkan. Centang kotak baris (atau centang semua di header tabel) lalu klik **Hapus terpilih** untuk menghapus beberapa baris sekaligus.
3. **Dashboard** menampilkan beban kerja. Status: hijau ≥ 24 JP, kuning 18–23 JP, merah < 18 JP. Angka JP pada `tugas_tambahan` ikut dihitung bila ditulis seperti `2 JP`.
4. **Rekap** menampilkan ringkasan kelas, guru, mata pelajaran, dan total JP terinput untuk periode terpilih. Tombol **Export PDF** membuat PDF rekap lengkap (ringkasan + rekap per kelas, mapel, guru) dan menyimpannya ke `FOLDER_OUTPUT_ID` (atau Drive root bila folder belum diisi).
5. **Admin** membuka Cetak SK, mengisi nomor/periode/tanggal, lalu mencetak. PDF berisi blok penugasan per guru (urut `guru_id`), masuk folder output, dan dicatat di Sheet `ArsipDSO` dengan status `DRAFT`.
6. **Kepala Sekolah** menandai `APPROVED` dari halaman Arsip DSO. Admin Kurikulum dapat mencentang beberapa arsip lalu klik **Hapus terpilih** untuk menghapus baris metadata di Sheet `ArsipDSO` (file PDF di Drive tetap tersimpan).
7. **TU** mencetak fisik, meminta tanda tangan, scan menjadi PDF, lalu mengunggahnya di halaman Upload SK. Status berubah menjadi `SIGNED`.
8. **Guru** mengunduh SK final dari Portal Guru.

## 7. Keamanan password

- `HASH_MODE=TRUE` (disarankan): password disimpan sebagai SHA-256 + salt. Gunakan halaman Ubah Password, jangan mengedit kolom password secara manual.
- `HASH_MODE=FALSE`: password disimpan sebagai plaintext di Sheet `Users` kolom C. Proteksi range kolom tersebut dan batasi akses spreadsheet.
- Admin dapat mengubah password pengguna lain. Perubahan password sendiri selalu meminta password lama.

## 8. Troubleshooting

| Gejala | Penyebab dan solusi |
|---|---|
| `Sheet "..." belum ada` | Jalankan **SK-KBM → Inisialisasi Database**. |
| `TEMPLATE_DOCS_ID belum diisi` | Isi Sheet `Pengaturan` dengan ID Google Docs template. |
| `Template Docs tidak ditemukan` | Pastikan akun pemilik deployment punya akses ke file template. |
| `Template Docs tidak memiliki tabel untuk daftar guru` | Tambahkan satu tabel di body template Docs sebagai area daftar guru. |
| `Nomor SK ini sudah memiliki arsip SIGNED` | Gunakan nomor lain atau unggah ulang versi bertanda tangan lewat Upload SK. |
| `File harus berformat PDF` / `maksimal 10 MB` | Validasi file dilakukan di server; kompres/scan ulang file. |
| Sesi berakhir terus | Pastikan deployment memakai versi terbaru dan URL dibuka lengkap dengan parameter `token` (jangan hapus query string). Jika localStorage browser diblokir di iframe, token tetap dipakai dari URL. |
| Login gagal setelah edit manual Sheet | Jika `HASH_MODE=TRUE`, password manual harus berupa hash. Gunakan halaman Ubah Password. |

## 9. Catatan pengembangan

- Semua operasi tulis memakai `appendRow` / `setValue` dan membaca ulang data, cocok untuk skala ≤ ±2.000 baris penugasan per semester.
- Audit trail ditulis ke Sheet `Log` (login, generate, approve, upload, CRUD).
- Setiap generate SK membuat salinan Docs sementara, mengekspor PDF, lalu memindahkan salinan Docs ke trash. PDF tetap tersimpan.
- Warna utama: `#f08a4b` (oranye lembut), latar `#fbf7f3`, teks `#4b2f21`. Ubah token di `Styles.html`.
