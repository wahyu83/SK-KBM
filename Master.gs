/**
 * Master data Guru.
 */

function normalizeGuru_(row) {
  return {
    guru_id: trimmed_(row.guru_id),
    nip: trimmed_(row.nip),
    nama: trimmed_(row.nama),
    jabatan: trimmed_(row.jabatan),
    pangkat_golongan: trimmed_(row.pangkat_golongan),
    max_jam: numOr0_(row.max_jam) || 24,
    aktif: normBool_(row.aktif),
    urutan_cetak: numOr0_(row.urutan_cetak),
    _row: row._row
  };
}

function listGuru_() {
  requireRole_(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH']);
  return readTable_('Guru').map(normalizeGuru_).sort(function (a, b) {
    if (a.urutan_cetak && b.urutan_cetak && a.urutan_cetak !== b.urutan_cetak) return a.urutan_cetak - b.urutan_cetak;
    if (a.urutan_cetak && !b.urutan_cetak) return -1;
    if (!a.urutan_cetak && b.urutan_cetak) return 1;
    return a.nama.localeCompare(b.nama, 'id');
  });
}

function generateGuruId_() {
  return nextIdFrom_('G', readTable_('Guru').map(function (row) { return trimmed_(row.guru_id); }), 3);
}

function getGuruPageData() {
  requireRole_(['ADMIN_KURIKULUM']);
  ensureTable_('Guru');
  return {
    guru: listGuru_(),
    nextId: generateGuruId_()
  };
}

/**
 * Simpan guru baru atau perubahan data guru.
 * Payload: { guru_id, nip, nama, jabatan, pangkat_golongan, max_jam, aktif, urutan_cetak, mode: 'create'|'edit' }
 */
function saveGuru(payload) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  payload = payload || {};

  var mode = payload.mode === 'edit' ? 'edit' : 'create';
  var nama = trimmed_(payload.nama);
  var nip = trimmed_(payload.nip);
  var jabatan = trimmed_(payload.jabatan);
  var pangkatGolongan = trimmed_(payload.pangkat_golongan);
  var guruId = trimmed_(payload.guru_id).toUpperCase();
  var maxJam = Number(payload.max_jam);
  var aktif = payload.aktif !== false;
  var urutanRaw = trimmed_(payload.urutan_cetak);
  var urutanCetak = '';
  if (urutanRaw !== '') {
    urutanCetak = Number(urutanRaw);
    if (!isFinite(urutanCetak) || urutanCetak < 1 || urutanCetak > 999 || Math.floor(urutanCetak) !== urutanCetak) {
      throw new Error('Urutan cetak harus berupa angka bulat 1 sampai 999, atau kosongkan untuk otomatis.');
    }
  }

  if (!nama) throw new Error('Nama guru wajib diisi.');
  if (!isFinite(maxJam) || maxJam < 1 || maxJam > 60 || Math.floor(maxJam) !== maxJam) {
    throw new Error('Maksimal jam harus berupa angka bulat 1 sampai 60.');
  }

  ensureTable_('Guru');
  var gurus = readTable_('Guru');
  var duplicate = gurus.filter(function (row) {
    return trimmed_(row.guru_id).toUpperCase() === guruId;
  });

  if (mode === 'create') {
    if (!guruId) guruId = generateGuruId_();
    if (duplicate.length) throw new Error('ID guru "' + guruId + '" sudah dipakai.');

    appendRecord_('Guru', {
      guru_id: guruId,
      nip: nip,
      nama: nama,
      jabatan: jabatan,
      pangkat_golongan: pangkatGolongan,
      max_jam: maxJam,
      aktif: aktif,
      urutan_cetak: urutanCetak
    });

    logAktivitas_(session.email, 'TAMBAH_GURU', guruId + ' · ' + nama);
    return { ok: true, message: 'Data guru ' + nama + ' ditambahkan.', guru_id: guruId };
  }

  var existing = duplicate[0];
  if (!existing) throw new Error('Data guru tidak ditemukan.');

  var oldName = trimmed_(existing.nama);
  updateRecord_('Guru', existing._row, {
    nip: nip,
    nama: nama,
    jabatan: jabatan,
    pangkat_golongan: pangkatGolongan,
    max_jam: maxJam,
    aktif: aktif,
    urutan_cetak: urutanCetak
  });

  // Jaga nama_guru pada baris penugasan tetap sinkron.
  if (oldName !== nama) {
    readTable_('Penugasan').forEach(function (row) {
      if (trimmed_(row.guru_id).toUpperCase() === guruId) {
        updateRecord_('Penugasan', row._row, { nama_guru: nama });
      }
    });
  }

  logAktivitas_(session.email, 'UBAH_GURU', guruId + ' · ' + nama);
  return { ok: true, message: 'Data guru ' + nama + ' diperbarui.', guru_id: guruId };
}

function deleteGuru(guruId) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  var id = trimmed_(guruId).toUpperCase();
  if (!id) throw new Error('ID guru tidak valid.');

  var guruRows = readTable_('Guru').filter(function (row) {
    return trimmed_(row.guru_id).toUpperCase() === id;
  });
  if (!guruRows.length) throw new Error('Data guru tidak ditemukan.');

  var used = readTable_('Penugasan').filter(function (row) {
    return trimmed_(row.guru_id).toUpperCase() === id;
  });
  if (used.length) {
    throw new Error('Guru ini masih memiliki ' + used.length + ' baris penugasan. Hapus penugasannya terlebih dahulu, atau nonaktifkan guru.');
  }

  deleteRecord_('Guru', guruRows[0]._row);
  logAktivitas_(session.email, 'HAPUS_GURU', id + ' · ' + trimmed_(guruRows[0].nama));
  return { ok: true, message: 'Data guru dihapus.' };
}

/* ------------------------------------------------------------------ */
/* Master Kelas & Mapel                                               */
/* ------------------------------------------------------------------ */

var REFERENSI = {
  kelas: { sheet: 'Kelas', label: 'Kelas', field: 'kelas', maxLength: 60, logPrefix: 'KELAS' },
  mapel: { sheet: 'Mapel', label: 'Mata pelajaran', field: 'mapel', maxLength: 80, logPrefix: 'MAPEL' }
};

function getReferensiNames_(kind) {
  var config = REFERENSI[kind];
  if (!config) throw new Error('Jenis master data tidak dikenal.');
  ensureTable_(config.sheet);
  return readTable_(config.sheet)
    .map(function (row) { return trimmed_(row.nama); })
    .filter(function (nama) { return !!nama; })
    .sort(function (a, b) { return a.localeCompare(b, 'id'); });
}

function getKelasMapelPageData() {
  requireRole_(['ADMIN_KURIKULUM']);
  return {
    kelas: getReferensiNames_('kelas'),
    mapel: getReferensiNames_('mapel')
  };
}

function ensureReferensiValue_(kind, nama) {
  var config = REFERENSI[kind];
  var value = trimmed_(nama);
  if (!value) return;
  ensureTable_(config.sheet);
  var exists = readTable_(config.sheet).some(function (row) {
    return trimmed_(row.nama).toLowerCase() === value.toLowerCase();
  });
  if (!exists) appendRecord_(config.sheet, { nama: value });
}

function saveReferensi_(kind, payload) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  var config = REFERENSI[kind];
  payload = payload || {};

  var mode = payload.mode === 'edit' ? 'edit' : 'create';
  var nama = trimmed_(payload.nama);
  var original = trimmed_(payload.original);

  if (!nama) throw new Error(config.label + ' wajib diisi.');
  if (nama.length > config.maxLength) {
    throw new Error(config.label + ' maksimal ' + config.maxLength + ' karakter.');
  }

  ensureTable_(config.sheet);
  var rows = readTable_(config.sheet);
  var duplicate = rows.filter(function (row) {
    return trimmed_(row.nama).toLowerCase() === nama.toLowerCase();
  });

  if (mode === 'create') {
    if (duplicate.length) throw new Error(config.label + ' "' + nama + '" sudah ada.');
    appendRecord_(config.sheet, { nama: nama });
    logAktivitas_(session.email, 'TAMBAH_' + config.logPrefix, nama);
    return { ok: true, message: config.label + ' ' + nama + ' ditambahkan.' };
  }

  var existing = rows.filter(function (row) {
    return trimmed_(row.nama) === original;
  })[0];
  if (!existing) throw new Error(config.label + ' "' + original + '" tidak ditemukan.');
  if (trimmed_(existing.nama) === nama) {
    return { ok: true, message: 'Tidak ada perubahan.' };
  }
  if (duplicate.length && trimmed_(existing.nama).toLowerCase() !== nama.toLowerCase()) {
    throw new Error(config.label + ' "' + nama + '" sudah ada.');
  }

  updateRecord_(config.sheet, existing._row, { nama: nama });
  readTable_('Penugasan').forEach(function (row) {
    if (trimmed_(row[config.field]).toLowerCase() === original.toLowerCase()) {
      var patch = {};
      patch[config.field] = nama;
      updateRecord_('Penugasan', row._row, patch);
    }
  });
  logAktivitas_(session.email, 'UBAH_' + config.logPrefix, original + ' → ' + nama);
  return { ok: true, message: config.label + ' diperbarui menjadi ' + nama + '.' };
}

function deleteReferensi_(kind, nama) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  var config = REFERENSI[kind];
  var target = trimmed_(nama);
  if (!target) throw new Error(config.label + ' tidak valid.');

  ensureTable_(config.sheet);
  var rows = readTable_(config.sheet);
  var existing = rows.filter(function (row) {
    return trimmed_(row.nama) === target;
  })[0];
  if (!existing) throw new Error(config.label + ' "' + target + '" tidak ditemukan.');

  var used = readTable_('Penugasan').filter(function (row) {
    return trimmed_(row[config.field]).toLowerCase() === target.toLowerCase();
  });
  if (used.length) {
    throw new Error(config.label + ' ini masih dipakai pada ' + used.length + ' baris penugasan. Hapus atau ubah penugasannya terlebih dahulu.');
  }

  deleteRecord_(config.sheet, existing._row);
  logAktivitas_(session.email, 'HAPUS_' + config.logPrefix, target);
  return { ok: true, message: config.label + ' ' + target + ' dihapus.' };
}

function saveKelas(payload) {
  return saveReferensi_('kelas', payload);
}

function saveMapel(payload) {
  return saveReferensi_('mapel', payload);
}

function deleteKelas(nama) {
  return deleteReferensi_('kelas', nama);
}

function deleteMapel(nama) {
  return deleteReferensi_('mapel', nama);
}
