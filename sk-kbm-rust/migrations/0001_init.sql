CREATE TABLE guru (
    guru_id text PRIMARY KEY,
    nip text NOT NULL DEFAULT '',
    nama text NOT NULL,
    jabatan text NOT NULL DEFAULT '',
    pangkat_golongan text NOT NULL DEFAULT '',
    max_jam integer NOT NULL DEFAULT 24 CHECK (max_jam BETWEEN 1 AND 60),
    aktif boolean NOT NULL DEFAULT true
);

CREATE TABLE users (
    id bigserial PRIMARY KEY,
    email text NOT NULL UNIQUE,
    nama text NOT NULL DEFAULT '',
    password_hash text NOT NULL,
    role text NOT NULL CHECK (role IN ('ADMIN_KURIKULUM', 'KEPALA_SEKOLAH', 'TATA_USAHA', 'GURU')),
    guru_id text REFERENCES guru(guru_id) ON DELETE SET NULL,
    aktif boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE kelas (
    nama text PRIMARY KEY
);

CREATE TABLE mapel (
    nama text PRIMARY KEY
);

CREATE TABLE penugasan (
    id text PRIMARY KEY,
    guru_id text NOT NULL REFERENCES guru(guru_id) ON DELETE RESTRICT,
    mapel text NOT NULL,
    kelas text NOT NULL,
    jp integer NOT NULL CHECK (jp BETWEEN 1 AND 40),
    tugas_tambahan text NOT NULL DEFAULT '',
    tahun_ajaran text NOT NULL,
    semester smallint NOT NULL CHECK (semester IN (1, 2)),
    catatan text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX penugasan_period_idx ON penugasan (tahun_ajaran, semester);
CREATE INDEX penugasan_guru_idx ON penugasan (guru_id);

CREATE TABLE arsip_dso (
    id text PRIMARY KEY,
    tahun_ajaran text NOT NULL,
    semester smallint NOT NULL CHECK (semester IN (1, 2)),
    jenis text NOT NULL DEFAULT 'SK_KBM' CHECK (jenis IN ('SK_KBM', 'SK_TUGAS_TAMBAHAN', 'LAINNYA')),
    nomor_sk text NOT NULL,
    tanggal_sk date NOT NULL,
    status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'APPROVED', 'SIGNED')),
    file_key text,
    signed_file_key text,
    uploaded_by text NOT NULL DEFAULT '',
    uploaded_at timestamptz NOT NULL DEFAULT now(),
    catatan text NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX arsip_dso_identity_idx ON arsip_dso (lower(nomor_sk), tahun_ajaran, semester);
CREATE INDEX arsip_dso_period_idx ON arsip_dso (tahun_ajaran, semester);

CREATE TABLE settings (
    key text PRIMARY KEY,
    value text NOT NULL DEFAULT ''
);

CREATE TABLE audit_log (
    id bigserial PRIMARY KEY,
    waktu timestamptz NOT NULL DEFAULT now(),
    email text NOT NULL DEFAULT '',
    aksi text NOT NULL,
    detail text NOT NULL DEFAULT ''
);

CREATE TABLE sessions (
    token_hash text PRIMARY KEY,
    user_email text NOT NULL REFERENCES users(email) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sessions_email_idx ON sessions (user_email);
