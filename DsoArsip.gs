/**
 * Arsip DSO: pencarian, approval, dan upload PDF SK bertanda tangan.
 */

function normalizeArsip_(row) {
  var fileId = trimmed_(row.file_id);
  var signedId = trimmed_(row.signed_file_id);
  var finalId = signedId || fileId;
  return {
    id: trimmed_(row.id),
    tahun_ajaran: trimmed_(row.tahun_ajaran),
    semester: normalizeSemester_(row.semester),
    jenis: trimmed_(row.jenis) || 'SK_KBM',
    nomor_sk: trimmed_(row.nomor_sk),
    tanggal_sk: toDateIso_(row.tanggal_sk),
    status: trimmed_(row.status).toUpperCase() || 'DRAFT',
    file_id: fileId,
    signed_file_id: signedId,
    uploaded_by: trimmed_(row.uploaded_by),
    uploaded_at: toIso_(row.uploaded_at),
    catatan: trimmed_(row.catatan),
    hasDraft: !!fileId,
    hasSigned: !!signedId,
    final_file_id: finalId,
    viewUrl: driveViewUrl_(finalId),
    downloadUrl: driveDownloadUrl_(finalId),
    draftViewUrl: driveViewUrl_(fileId),
    draftDownloadUrl: driveDownloadUrl_(fileId),
    signedViewUrl: driveViewUrl_(signedId),
    signedDownloadUrl: driveDownloadUrl_(signedId)
  };
}

function buildArsipOptions_() {
  var activePeriod = getActivePeriod_();
  var years = {};
  years[activePeriod.tahunAjaran] = true;
  readTable_('ArsipDSO').forEach(function (row) {
    var ta = trimmed_(row.tahun_ajaran);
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

function arsipSortValue_(row) {
  var date = parseDateInput_(row.tanggal_sk) || parseDateInput_(row.uploaded_at);
  return date ? date.getTime() : 0;
}

function buildArsipSearch_(filter) {
  filter = filter || {};
  var ta = trimmed_(filter.tahunAjaran);
  var sem = trimmed_(filter.semester);
  var jenisFilter = trimmed_(filter.jenis).toUpperCase();
  var statusFilter = trimmed_(filter.status).toUpperCase();
  var query = trimmed_(filter.query).toLowerCase();
  var limit = 300;

  var all = readTable_('ArsipDSO').map(normalizeArsip_).filter(function (row) {
    if (ta && row.tahun_ajaran !== ta) return false;
    if (sem && row.semester !== normalizeSemester_(sem)) return false;
    if (jenisFilter && row.jenis.toUpperCase() !== jenisFilter) return false;
    if (statusFilter && row.status !== statusFilter) return false;
    if (query) {
      var haystack = [row.nomor_sk, row.catatan, row.uploaded_by, row.jenis, row.tahun_ajaran].join(' ').toLowerCase();
      if (haystack.indexOf(query) === -1) return false;
    }
    return true;
  });

  all.sort(function (a, b) {
    return arsipSortValue_(b) - arsipSortValue_(a);
  });

  return {
    rows: all.slice(0, limit),
    total: all.length,
    truncated: all.length > limit,
    limit: limit
  };
}

function getArsipPageData(filter) {
  var session = requireRole_(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH', 'TATA_USAHA']);
  var result = buildArsipSearch_(filter || {});
  return {
    rows: result.rows,
    total: result.total,
    truncated: result.truncated,
    limit: result.limit,
    options: buildArsipOptions_(),
    canApprove: session.role === 'ADMIN_KURIKULUM' || session.role === 'KEPALA_SEKOLAH',
    canDelete: session.role === 'ADMIN_KURIKULUM'
  };
}

function updateStatusArsip(payload) {
  var session = requireRole_(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH']);
  payload = payload || {};
  var id = trimmed_(payload.id);
  var status = trimmed_(payload.status).toUpperCase();

  if (!id) throw new Error('ID arsip tidak valid.');
  if (['APPROVED', 'DRAFT'].indexOf(status) === -1) {
    throw new Error('Status hanya dapat diubah ke APPROVED atau DRAFT.');
  }

  var rows = readTable_('ArsipDSO');
  var existing = null;
  rows.forEach(function (row) {
    if (trimmed_(row.id) === id) existing = row;
  });
  if (!existing) throw new Error('Arsip tidak ditemukan.');

  updateRecord_('ArsipDSO', existing._row, { status: status });
  logAktivitas_(session.email, status === 'APPROVED' ? 'APPROVE_SK' : 'KEMBALIKAN_DRAFT', trimmed_(existing.nomor_sk));
  return { ok: true, message: status === 'APPROVED' ? 'SK ditandai APPROVED.' : 'SK dikembalikan ke DRAFT.' };
}

function deleteArsipMassal(ids) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  var targets = {};
  var list = [];
  if (Array.isArray(ids)) {
    ids.forEach(function (item) {
      var id = trimmed_(item);
      if (id && !targets[id]) {
        targets[id] = true;
        list.push(id);
      }
    });
  }
  if (!list.length) throw new Error('Pilih minimal satu arsip untuk dihapus.');

  var matched = [];
  readTable_('ArsipDSO').forEach(function (row) {
    if (targets[trimmed_(row.id)]) matched.push(row);
  });
  if (!matched.length) throw new Error('Arsip yang dipilih tidak ditemukan.');

  var rowNumbers = matched.map(function (row) { return row._row; }).sort(function (a, b) { return b - a; });
  var sheet = getSheet_('ArsipDSO');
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
    return trimmed_(row.nomor_sk) || trimmed_(row.id);
  }).join('; ');
  logAktivitas_(session.email, 'HAPUS_ARSIP_MASSAL', deleted + ' arsip: ' + detail);
  return { ok: true, message: deleted + ' arsip dihapus.', count: deleted };
}

/* ------------------------------------------------------------------ */
/* Upload SK bertanda tangan                                          */
/* ------------------------------------------------------------------ */

function nextArsipId_() {
  return nextIdFrom_('ARS', readTable_('ArsipDSO').map(function (row) { return trimmed_(row.id); }), 4);
}

function catatArsip_(data) {
  var record = {
    id: nextArsipId_(),
    tahun_ajaran: trimmed_(data.tahun_ajaran),
    semester: normalizeSemester_(data.semester),
    jenis: trimmed_(data.jenis) || 'SK_KBM',
    nomor_sk: trimmed_(data.nomor_sk),
    tanggal_sk: data.tanggal_sk || '',
    status: trimmed_(data.status).toUpperCase() || 'DRAFT',
    file_id: trimmed_(data.file_id),
    signed_file_id: trimmed_(data.signed_file_id),
    uploaded_by: trimmed_(data.uploaded_by),
    uploaded_at: data.uploaded_at || '',
    catatan: trimmed_(data.catatan)
  };
  appendRecord_('ArsipDSO', record);
  return record;
}

function getUploadPageData() {
  var session = requireRole_(['ADMIN_KURIKULUM', 'TATA_USAHA']);
  var options = buildArsipOptions_();

  var drafts = readTable_('ArsipDSO').map(normalizeArsip_).filter(function (row) {
    return !row.signed_file_id && (row.status === 'DRAFT' || row.status === 'APPROVED');
  }).sort(function (a, b) {
    return arsipSortValue_(b) - arsipSortValue_(a);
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
    folderReady: !!getSetting_('FOLDER_ARSIP_ID'),
    nextNomor: buildNextNomorSK_(new Date()),
    today: todayIsoLocal_(),
    uploadedBy: session.email
  };
}

function validateArsipMeta_(meta) {
  var nomorSk = trimmed_(meta.nomorSk);
  var tahunAjaran = trimmed_(meta.tahunAjaran);
  var semester = normalizeSemester_(meta.semester);
  var jenis = trimmed_(meta.jenis) || 'SK_KBM';
  var tanggal = parseDateInput_(meta.tanggalSk);
  var catatan = trimmed_(meta.catatan);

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
  var session = requireRole_(['ADMIN_KURIKULUM', 'TATA_USAHA']);
  formObject = formObject || {};

  var meta = validateArsipMeta_(formObject);
  if (!getSetting_('FOLDER_ARSIP_ID')) {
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
    folder = DriveApp.getFolderById(getSetting_('FOLDER_ARSIP_ID'));
  } catch (err) {
    throw new Error('Folder arsip tidak ditemukan. Periksa FOLDER_ARSIP_ID di Sheet Pengaturan.');
  }

  var arsipRows = readTable_('ArsipDSO');
  var existing = null;
  arsipRows.forEach(function (row) {
    if (trimmed_(row.nomor_sk).toLowerCase() === meta.nomorSk.toLowerCase() &&
      trimmed_(row.tahun_ajaran) === meta.tahunAjaran &&
      normalizeSemester_(row.semester) === meta.semester) {
      existing = row;
    }
  });

  var savedName = 'SIGNED_' + safeFileName_(meta.nomorSk) + '.pdf';
  var saved = folder.createFile(file.setName(savedName));
  var uploadedAt = new Date();

  if (existing) {
    var mergedCatatan = trimmed_(existing.catatan);
    if (meta.catatan && mergedCatatan !== meta.catatan) {
      mergedCatatan = mergedCatatan ? mergedCatatan + ' | ' + meta.catatan : meta.catatan;
    }
    updateRecord_('ArsipDSO', existing._row, {
      jenis: meta.jenis,
      tanggal_sk: meta.tanggal,
      status: 'SIGNED',
      signed_file_id: saved.getId(),
      uploaded_by: session.email,
      uploaded_at: uploadedAt,
      catatan: mergedCatatan
    });
  } else {
    catatArsip_({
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

  logAktivitas_(session.email, 'UPLOAD_SIGNED', meta.nomorSk + ' · ' + meta.tahunAjaran + ' semester ' + meta.semester);

  return {
    ok: true,
    updated: !!existing,
    fileId: saved.getId(),
    viewUrl: driveViewUrl_(saved.getId()),
    downloadUrl: driveDownloadUrl_(saved.getId()),
    message: existing
      ? 'PDF bertanda tangan diunggah. Arsip status berubah menjadi SIGNED.'
      : 'PDF bertanda tangan diunggah dan arsip baru dibuat dengan status SIGNED.'
  };
}
