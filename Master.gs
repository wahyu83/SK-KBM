/**
 * Master data Guru.
 */

function normalizeGuru(row) {
  return {
    guru_id: trimmed(row.guru_id),
    nip: trimmed(row.nip),
    nama: trimmed(row.nama),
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
  var guruId = trimmed(payload.guru_id).toUpperCase();
  var maxJam = Number(payload.max_jam);
  var aktif = payload.aktif !== false;

  if (!nama) throw new Error('Nama guru wajib diisi.');
  if (!isFinite(maxJam) || maxJam < 1 || maxJam > 60 || Math.floor(maxJam) !== maxJam) {
    throw new Error('Maksimal jam harus berupa angka bulat 1 sampai 60.');
  }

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
