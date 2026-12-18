/**
 * Master data Guru.
 */

function normalizeGuru(row) {
  return {
    guru_id: trimmed(row.guru_id),
    nip: trimmed(row.nip),
    nama: trimmed(row.nama),
    jabatan: trimmed(row.jabatan),
    pangkat_golongan: trimmed(row.pangkat_golongan),
    max_jam: numOr0(row.max_jam) || 24,
    aktif: normBool(row.aktif),
    _row: row._row
  };
}

function listGuru() {
  requireRole(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH']);
  return readTable('Guru').map(normalizeGuru).sort(function (a, b) {
    return a.nama.localeCompare(b.nama, 'id');
  });
}

function generateGuruId() {
  return nextIdFrom('G', readTable('Guru').map(function (row) { return trimmed(row.guru_id); }), 3);
}

function getGuruPageData() {
  requireRole(['ADMIN_KURIKULUM']);
  ensureTable('Guru');
  return {
    guru: listGuru(),
    nextId: generateGuruId()
  };
}

/**
 * Simpan guru baru atau perubahan data guru.
 * Payload: { guru_id, nip, nama, max_jam, aktif, mode: 'create'|'edit' }
 */
function saveGuru(payload) {
  var session = requireRole(['ADMIN_KURIKULUM']);
  payload = payload || {};

  var mode = payload.mode === 'edit' ? 'edit' : 'create';
  var nama = trimmed(payload.nama);
  var nip = trimmed(payload.nip);
  var jabatan = trimmed(payload.jabatan);
  var pangkatGolongan = trimmed(payload.pangkat_golongan);
  var guruId = trimmed(payload.guru_id).toUpperCase();
  var maxJam = Number(payload.max_jam);
  var aktif = payload.aktif !== false;

  if (!nama) throw new Error('Nama guru wajib diisi.');
  if (!isFinite(maxJam) || maxJam < 1 || maxJam > 60 || Math.floor(maxJam) !== maxJam) {
    throw new Error('Maksimal jam harus berupa angka bulat 1 sampai 60.');
  }

  ensureTable('Guru');
  var gurus = readTable('Guru');
  var duplicate = gurus.filter(function (row) {
    return trimmed(row.guru_id).toUpperCase() === guruId;
  });

  if (mode === 'create') {
    if (!guruId) guruId = generateGuruId();
    if (duplicate.length) throw new Error('ID guru "' + guruId + '" sudah dipakai.');

    appendRecord('Guru', {
      guru_id: guruId,
      nip: nip,
      nama: nama,
      jabatan: jabatan,
      pangkat_golongan: pangkatGolongan,
      max_jam: maxJam,
      aktif: aktif
    });

    logAktivitas(session.email, 'TAMBAH_GURU', guruId + ' · ' + nama);
    return { ok: true, message: 'Data guru ' + nama + ' ditambahkan.', guru_id: guruId };
  }

  var existing = duplicate[0];
  if (!existing) throw new Error('Data guru tidak ditemukan.');

  var oldName = trimmed(existing.nama);
  updateRecord('Guru', existing._row, {
    nip: nip,
    nama: nama,
    jabatan: jabatan,
    pangkat_golongan: pangkatGolongan,
    max_jam: maxJam,
    aktif: aktif
  });

  // Jaga nama_guru pada baris penugasan tetap sinkron.
  if (oldName !== nama) {
    readTable('Penugasan').forEach(function (row) {
      if (trimmed(row.guru_id).toUpperCase() === guruId) {
        updateRecord('Penugasan', row._row, { nama_guru: nama });
      }
    });
  }

  logAktivitas(session.email, 'UBAH_GURU', guruId + ' · ' + nama);
  return { ok: true, message: 'Data guru ' + nama + ' diperbarui.', guru_id: guruId };
}

function deleteGuru(guruId) {
  var session = requireRole(['ADMIN_KURIKULUM']);
  var id = trimmed(guruId).toUpperCase();
  if (!id) throw new Error('ID guru tidak valid.');

  var guruRows = readTable('Guru').filter(function (row) {
    return trimmed(row.guru_id).toUpperCase() === id;
  });
  if (!guruRows.length) throw new Error('Data guru tidak ditemukan.');

  var used = readTable('Penugasan').filter(function (row) {
    return trimmed(row.guru_id).toUpperCase() === id;
  });
  if (used.length) {
    throw new Error('Guru ini masih memiliki ' + used.length + ' baris penugasan. Hapus penugasannya terlebih dahulu, atau nonaktifkan guru.');
  }

  deleteRecord('Guru', guruRows[0]._row);
  logAktivitas(session.email, 'HAPUS_GURU', id + ' · ' + trimmed(guruRows[0].nama));
  return { ok: true, message: 'Data guru dihapus.' };
}

/* ------------------------------------------------------------------ */
/* Master Kelas & Mapel                                               */
/* ------------------------------------------------------------------ */

var REFERENSI = {
  kelas: { sheet: 'Kelas', label: 'Kelas', field: 'kelas', maxLength: 60, logPrefix: 'KELAS' },
  mapel: { sheet: 'Mapel', label: 'Mata pelajaran', field: 'mapel', maxLength: 80, logPrefix: 'MAPEL' }
};

function getReferensiNames(kind) {
  var config = REFERENSI[kind];
  if (!config) throw new Error('Jenis master data tidak dikenal.');
  ensureTable(config.sheet);
  return readTable(config.sheet)
    .map(function (row) { return trimmed(row.nama); })
    .filter(function (nama) { return !!nama; })
    .sort(function (a, b) { return a.localeCompare(b, 'id'); });
}

function getKelasMapelPageData() {
  requireRole(['ADMIN_KURIKULUM']);
  return {
    kelas: getReferensiNames('kelas'),
    mapel: getReferensiNames('mapel')
  };
}

function ensureReferensiValue(kind, nama) {
  var config = REFERENSI[kind];
  var value = trimmed(nama);
  if (!value) return;
  ensureTable(config.sheet);
  var exists = readTable(config.sheet).some(function (row) {
    return trimmed(row.nama).toLowerCase() === value.toLowerCase();
  });
  if (!exists) appendRecord(config.sheet, { nama: value });
}

function saveReferensi(kind, payload) {
  var session = requireRole(['ADMIN_KURIKULUM']);
  var config = REFERENSI[kind];
  payload = payload || {};

  var mode = payload.mode === 'edit' ? 'edit' : 'create';
  var nama = trimmed(payload.nama);
  var original = trimmed(payload.original);

  if (!nama) throw new Error(config.label + ' wajib diisi.');
  if (nama.length > config.maxLength) {
    throw new Error(config.label + ' maksimal ' + config.maxLength + ' karakter.');
  }

  ensureTable(config.sheet);
  var rows = readTable(config.sheet);
  var duplicate = rows.filter(function (row) {
    return trimmed(row.nama).toLowerCase() === nama.toLowerCase();
  });

  if (mode === 'create') {
    if (duplicate.length) throw new Error(config.label + ' "' + nama + '" sudah ada.');
    appendRecord(config.sheet, { nama: nama });
    logAktivitas(session.email, 'TAMBAH_' + config.logPrefix, nama);
    return { ok: true, message: config.label + ' ' + nama + ' ditambahkan.' };
  }

  var existing = rows.filter(function (row) {
    return trimmed(row.nama) === original;
  })[0];
  if (!existing) throw new Error(config.label + ' "' + original + '" tidak ditemukan.');
  if (trimmed(existing.nama) === nama) {
    return { ok: true, message: 'Tidak ada perubahan.' };
  }
  if (duplicate.length && trimmed(existing.nama).toLowerCase() !== nama.toLowerCase()) {
    throw new Error(config.label + ' "' + nama + '" sudah ada.');
  }

  updateRecord(config.sheet, existing._row, { nama: nama });
  readTable('Penugasan').forEach(function (row) {
    if (trimmed(row[config.field]).toLowerCase() === original.toLowerCase()) {
      var patch = {};
      patch[config.field] = nama;
      updateRecord('Penugasan', row._row, patch);
    }
  });
  logAktivitas(session.email, 'UBAH_' + config.logPrefix, original + ' → ' + nama);
  return { ok: true, message: config.label + ' diperbarui menjadi ' + nama + '.' };
}

function deleteReferensi(kind, nama) {
  var session = requireRole(['ADMIN_KURIKULUM']);
  var config = REFERENSI[kind];
  var target = trimmed(nama);
  if (!target) throw new Error(config.label + ' tidak valid.');

  ensureTable(config.sheet);
  var rows = readTable(config.sheet);
  var existing = rows.filter(function (row) {
    return trimmed(row.nama) === target;
  })[0];
  if (!existing) throw new Error(config.label + ' "' + target + '" tidak ditemukan.');

  var used = readTable('Penugasan').filter(function (row) {
    return trimmed(row[config.field]).toLowerCase() === target.toLowerCase();
  });
  if (used.length) {
    throw new Error(config.label + ' ini masih dipakai pada ' + used.length + ' baris penugasan. Hapus atau ubah penugasannya terlebih dahulu.');
  }

  deleteRecord(config.sheet, existing._row);
  logAktivitas(session.email, 'HAPUS_' + config.logPrefix, target);
  return { ok: true, message: config.label + ' ' + target + ' dihapus.' };
}

function saveKelas(payload) {
  return saveReferensi('kelas', payload);
}

function saveMapel(payload) {
  return saveReferensi('mapel', payload);
}

function deleteKelas(nama) {
  return deleteReferensi('kelas', nama);
}

function deleteMapel(nama) {
  return deleteReferensi('mapel', nama);
}
