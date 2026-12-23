/**
 * Arsip DSO: pencarian, approval, dan upload PDF SK bertanda tangan.
 */

function normalizeArsip(row) {
  var fileId = trimmed(row.file_id);
  var signedId = trimmed(row.signed_file_id);
  var finalId = signedId || fileId;
  return {
    id: trimmed(row.id),
    tahun_ajaran: trimmed(row.tahun_ajaran),
    semester: normalizeSemester(row.semester),
    jenis: trimmed(row.jenis) || 'SK_KBM',
    nomor_sk: trimmed(row.nomor_sk),
    tanggal_sk: toDateIso(row.tanggal_sk),
    status: trimmed(row.status).toUpperCase() || 'DRAFT',
    file_id: fileId,
    signed_file_id: signedId,
    uploaded_by: trimmed(row.uploaded_by),
    uploaded_at: toIso(row.uploaded_at),
    catatan: trimmed(row.catatan),
    hasDraft: !!fileId,
    hasSigned: !!signedId,
    final_file_id: finalId,
    viewUrl: driveViewUrl(finalId),
    downloadUrl: driveDownloadUrl(finalId),
    draftViewUrl: driveViewUrl(fileId),
    draftDownloadUrl: driveDownloadUrl(fileId),
    signedViewUrl: driveViewUrl(signedId),
    signedDownloadUrl: driveDownloadUrl(signedId)
  };
}

function buildArsipOptions() {
  var activePeriod = getActivePeriod();
  var years = {};
  years[activePeriod.tahunAjaran] = true;
  readTable('ArsipDSO').forEach(function (row) {
    var ta = trimmed(row.tahun_ajaran);
    if (ta) years[ta] = true;
  });
  return {
    tahunAjaran: Object.keys(years).sort().reverse(),
    defaultTahunAjaran: activePeriod.tahunAjaran,
    defaultSemester: activePeriod.semester,
    jenis: JENIS_SK,
    status: STATUS_ARSIP
  };
}

function arsipSortValue(row) {
  var date = parseDateInput(row.tanggal_sk) || parseDateInput(row.uploaded_at);
  return date ? date.getTime() : 0;
}

function buildArsipSearch(filter) {
  filter = filter || {};
  var ta = trimmed(filter.tahunAjaran);
  var sem = trimmed(filter.semester);
  var jenisFilter = trimmed(filter.jenis).toUpperCase();
  var statusFilter = trimmed(filter.status).toUpperCase();
  var query = trimmed(filter.query).toLowerCase();
  var limit = 300;

  var all = readTable('ArsipDSO').map(normalizeArsip).filter(function (row) {
    if (ta && row.tahun_ajaran !== ta) return false;
    if (sem && row.semester !== normalizeSemester(sem)) return false;
    if (jenisFilter && row.jenis.toUpperCase() !== jenisFilter) return false;
    if (statusFilter && row.status !== statusFilter) return false;
    if (query) {
      var haystack = [row.nomor_sk, row.catatan, row.uploaded_by, row.jenis, row.tahun_ajaran].join(' ').toLowerCase();
      if (haystack.indexOf(query) === -1) return false;
    }
    return true;
  });

  all.sort(function (a, b) {
    return arsipSortValue(b) - arsipSortValue(a);
  });

  return {
    rows: all.slice(0, limit),
    total: all.length,
    truncated: all.length > limit,
    limit: limit
  };
}

function getArsipPageData(filter) {
  var session = requireRole(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH', 'TATA_USAHA']);
  var result = buildArsipSearch(filter || {});
  return {
    rows: result.rows,
    total: result.total,
    truncated: result.truncated,
    limit: result.limit,
    options: buildArsipOptions(),
    canApprove: session.role === 'ADMIN_KURIKULUM' || session.role === 'KEPALA_SEKOLAH',
    canDelete: session.role === 'ADMIN_KURIKULUM'
  };
}

function updateStatusArsip(payload) {
  var session = requireRole(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH']);
  payload = payload || {};
  var id = trimmed(payload.id);
  var status = trimmed(payload.status).toUpperCase();

  if (!id) throw new Error('ID arsip tidak valid.');
  if (['APPROVED', 'DRAFT'].indexOf(status) === -1) {
    throw new Error('Status hanya dapat diubah ke APPROVED atau DRAFT.');
  }

  var rows = readTable('ArsipDSO');
  var existing = null;
  rows.forEach(function (row) {
    if (trimmed(row.id) === id) existing = row;
  });
  if (!existing) throw new Error('Arsip tidak ditemukan.');

  updateRecord('ArsipDSO', existing._row, { status: status });
  logAktivitas(session.email, status === 'APPROVED' ? 'APPROVE_SK' : 'KEMBALIKAN_DRAFT', trimmed(existing.nomor_sk));
  return { ok: true, message: status === 'APPROVED' ? 'SK ditandai APPROVED.' : 'SK dikembalikan ke DRAFT.' };
}

function deleteArsipMassal(ids) {
  var session = requireRole(['ADMIN_KURIKULUM']);
  var targets = {};
  var list = [];
  if (Array.isArray(ids)) {
    ids.forEach(function (item) {
      var id = trimmed(item);
      if (id && !targets[id]) {
        targets[id] = true;
        list.push(id);
      }
    });
  }
  if (!list.length) throw new Error('Pilih minimal satu arsip untuk dihapus.');

  var matched = [];
  readTable('ArsipDSO').forEach(function (row) {
    if (targets[trimmed(row.id)]) matched.push(row);
  });
  if (!matched.length) throw new Error('Arsip yang dipilih tidak ditemukan.');

  var rowNumbers = matched.map(function (row) { return row._row; }).sort(function (a, b) { return b - a; });
  var sheet = getSheet('ArsipDSO');
  var deleted = 0;
  var index = 0;
  while (index < rowNumbers.length) {
    var end = rowNumbers[index];
    var run = 1;
    while (index + run < rowNumbers.length && rowNumbers[index + run] === end - run) run += 1;
    sheet.deleteRows(end - run + 1, run);
    deleted += run;
    index += run;
  }

  var detail = matched.map(function (row) {
    return trimmed(row.nomor_sk) || trimmed(row.id);
  }).join('; ');
  logAktivitas(session.email, 'HAPUS_ARSIP_MASSAL', deleted + ' arsip: ' + detail);
  return { ok: true, message: deleted + ' arsip dihapus.', count: deleted };
}

/* ------------------------------------------------------------------ */
/* Upload SK bertanda tangan                                          */
/* ------------------------------------------------------------------ */

function nextArsipId() {
  return nextIdFrom('ARS', readTable('ArsipDSO').map(function (row) { return trimmed(row.id); }), 4);
}

function catatArsip(data) {
  var record = {
    id: nextArsipId(),
    tahun_ajaran: trimmed(data.tahun_ajaran),
    semester: normalizeSemester(data.semester),
    jenis: trimmed(data.jenis) || 'SK_KBM',
    nomor_sk: trimmed(data.nomor_sk),
    tanggal_sk: data.tanggal_sk || '',
    status: trimmed(data.status).toUpperCase() || 'DRAFT',
    file_id: trimmed(data.file_id),
    signed_file_id: trimmed(data.signed_file_id),
    uploaded_by: trimmed(data.uploaded_by),
    uploaded_at: data.uploaded_at || '',
    catatan: trimmed(data.catatan)
  };
  appendRecord('ArsipDSO', record);
  return record;
}

function getUploadPageData() {
  var session = requireRole(['ADMIN_KURIKULUM', 'TATA_USAHA']);
  var options = buildArsipOptions();

  var drafts = readTable('ArsipDSO').map(normalizeArsip).filter(function (row) {
    return !row.signed_file_id && (row.status === 'DRAFT' || row.status === 'APPROVED');
  }).sort(function (a, b) {
    return arsipSortValue(b) - arsipSortValue(a);
  }).slice(0, 100).map(function (row) {
    return {
      id: row.id,
      nomor_sk: row.nomor_sk,
      tahun_ajaran: row.tahun_ajaran,
      semester: row.semester,
      jenis: row.jenis,
      tanggal_sk: row.tanggal_sk,
      status: row.status
    };
  });

  return {
    options: options,
    drafts: drafts,
    folderReady: !!getSetting('FOLDER_ARSIP_ID'),
    nextNomor: buildNextNomorSK(new Date()),
    today: todayIsoLocal(),
    uploadedBy: session.email
  };
}

function validateArsipMeta(meta) {
  var nomorSk = trimmed(meta.nomorSk);
  var tahunAjaran = trimmed(meta.tahunAjaran);
  var semester = normalizeSemester(meta.semester);
  var jenis = trimmed(meta.jenis) || 'SK_KBM';
  var tanggal = parseDateInput(meta.tanggalSk);
  var catatan = trimmed(meta.catatan);

  if (!nomorSk) throw new Error('Nomor SK wajib diisi.');
  if (!/^\d{4}\/\d{4}$/.test(tahunAjaran)) throw new Error('Tahun ajaran tidak valid.');
  var yearParts = tahunAjaran.split('/');
  if (Number(yearParts[1]) !== Number(yearParts[0]) + 1) throw new Error('Tahun ajaran tidak valid.');
  if (JENIS_SK.indexOf(jenis) === -1) throw new Error('Jenis SK tidak valid.');
  if (!tanggal) throw new Error('Tanggal SK wajib diisi dengan format yang benar.');

  return {
    nomorSk: nomorSk,
    tahunAjaran: tahunAjaran,
    semester: semester,
    jenis: jenis,
    tanggal: tanggal,
    catatan: catatan
  };
}

/**
 * formObject adalah elemen <form> yang dikirim melalui google.script.run.
 * File PDF tersedia sebagai formObject.file (Blob).
 */
function uploadSignedSK(formObject) {
  var session = requireRole(['ADMIN_KURIKULUM', 'TATA_USAHA']);
  formObject = formObject || {};

  var meta = validateArsipMeta(formObject);
  if (!getSetting('FOLDER_ARSIP_ID')) {
    throw new Error('FOLDER_ARSIP_ID belum diisi di Sheet Pengaturan.');
  }

  var file = formObject.file;
  if (!file) throw new Error('Pilih file PDF SK yang sudah ditandatangani.');

  var contentType = String(file.getContentType ? file.getContentType() : '').toLowerCase();
  var fileName = String(file.getName ? file.getName() : '');
  if (contentType !== 'application/pdf' && !/\.pdf$/i.test(fileName)) {
    throw new Error('File harus berformat PDF.');
  }

  var bytes = file.getBytes();
  if (bytes.length > 10 * 1024 * 1024) {
    throw new Error('Ukuran file maksimal 10 MB.');
  }

  var folder;
  try {
    folder = DriveApp.getFolderById(getSetting('FOLDER_ARSIP_ID'));
  } catch (err) {
    throw new Error('Folder arsip tidak ditemukan. Periksa FOLDER_ARSIP_ID di Sheet Pengaturan.');
  }

  var arsipRows = readTable('ArsipDSO');
  var existing = null;
  arsipRows.forEach(function (row) {
    if (trimmed(row.nomor_sk).toLowerCase() === meta.nomorSk.toLowerCase() &&
      trimmed(row.tahun_ajaran) === meta.tahunAjaran &&
      normalizeSemester(row.semester) === meta.semester) {
      existing = row;
    }
  });

  var savedName = 'SIGNED_' + safeFileName(meta.nomorSk) + '.pdf';
  var saved = folder.createFile(file.setName(savedName));
  var uploadedAt = new Date();

  if (existing) {
    var mergedCatatan = trimmed(existing.catatan);
    if (meta.catatan && mergedCatatan !== meta.catatan) {
      mergedCatatan = mergedCatatan ? mergedCatatan + ' | ' + meta.catatan : meta.catatan;
    }
    updateRecord('ArsipDSO', existing._row, {
      jenis: meta.jenis,
      tanggal_sk: meta.tanggal,
      status: 'SIGNED',
      signed_file_id: saved.getId(),
      uploaded_by: session.email,
      uploaded_at: uploadedAt,
      catatan: mergedCatatan
    });
  } else {
    catatArsip({
      tahun_ajaran: meta.tahunAjaran,
      semester: meta.semester,
      jenis: meta.jenis,
      nomor_sk: meta.nomorSk,
      tanggal_sk: meta.tanggal,
      status: 'SIGNED',
      file_id: '',
      signed_file_id: saved.getId(),
      uploaded_by: session.email,
      uploaded_at: uploadedAt,
      catatan: meta.catatan
    });
  }

  logAktivitas(session.email, 'UPLOAD_SIGNED', meta.nomorSk + ' · ' + meta.tahunAjaran + ' semester ' + meta.semester);

  return {
    ok: true,
    updated: !!existing,
    fileId: saved.getId(),
    viewUrl: driveViewUrl(saved.getId()),
    downloadUrl: driveDownloadUrl(saved.getId()),
    message: existing
      ? 'PDF bertanda tangan diunggah. Arsip status berubah menjadi SIGNED.'
      : 'PDF bertanda tangan diunggah dan arsip baru dibuat dengan status SIGNED.'
  };
}
