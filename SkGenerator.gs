/**
 * Generator SK KBM: salin template Docs, ganti placeholder, ekspor PDF,
 * dan catat hasil ke Sheet ArsipDSO.
 */

function buildNextNomorSK(dateValue) {
  var date = parseDateInput(dateValue) || new Date();
  var month = date.getMonth();
  var year = date.getFullYear();
  var roman = BULAN_ROMAWI[month];
  var max = 0;

  readTable('ArsipDSO').forEach(function (row) {
    var match = trimmed(row.nomor_sk).match(/^(\d+)\/SK-KBM\/([IVX]+)\/(\d{4})$/i);
    if (!match) return;
    if (Number(match[3]) !== year) return;
    if (String(match[2]).toUpperCase() !== roman) return;
    max = Math.max(max, Number(match[1]));
  });

  return String(max + 1).padStart(3, '0') + '/SK-KBM/' + roman + '/' + year;
}

function buildSettingsReady() {
  return {
    template: !!getSetting('TEMPLATE_DOCS_ID'),
    folderOutput: !!getSetting('FOLDER_OUTPUT_ID'),
    folderArsip: !!getSetting('FOLDER_ARSIP_ID'),
    school: !!getSetting('NAMA_SEKOLAH'),
    kepsek: !!getSetting('NAMA_KEPSEK')
  };
}

function buildSkPreview(tahunAjaran, semester) {
  var rows = readPenugasanRows(tahunAjaran, semester);
  var guruSet = {};
  rows.forEach(function (row) { guruSet[row.guru_id] = true; });

  return {
    tahunAjaran: tahunAjaran,
    semester: semester,
    count: rows.length,
    guruCount: Object.keys(guruSet).length,
    totalJp: rows.reduce(function (sum, row) { return sum + row.jp; }, 0),
    rows: rows.slice(0, 6).map(function (row) {
      return {
        nama_guru: row.nama_guru,
        mapel: row.mapel,
        kelas: row.kelas,
        jp: row.jp,
        tugas_tambahan: row.tugas_tambahan
      };
    })
  };
}

function getSkPageData() {
  requireRole(['ADMIN_KURIKULUM']);
  var options = buildPenugasanOptions();
  var activePeriod = getActivePeriod();
  var ta = activePeriod.tahunAjaran;
  var semester = activePeriod.semester;

  return {
    options: options,
    nextNomor: buildNextNomorSK(new Date()),
    preview: buildSkPreview(ta, semester),
    settingsReady: buildSettingsReady(),
    today: todayIsoLocal()
  };
}

function getSkPreview(payload) {
  requireRole(['ADMIN_KURIKULUM']);
  payload = payload || {};
  var options = buildPenugasanOptions();
  var ta = trimmed(payload.tahunAjaran) || options.defaultTahunAjaran;
  var semester = trimmed(payload.semester) ? normalizeSemester(payload.semester) : options.defaultSemester;
  return {
    preview: buildSkPreview(ta, semester),
    settingsReady: buildSettingsReady()
  };
}

function getNextNomorSK() {
  requireRole(['ADMIN_KURIKULUM']);
  return { nomor: buildNextNomorSK(new Date()) };
}

function replacePlaceholder(body, key, value) {
  body.replaceText('\\{\\{' + key + '\\}\\}', String(value === undefined || value === null ? '' : value));
}

/**
 * Payload: { nomorSk, tahunAjaran, semester, tanggal }
 */
function generateSK(payload) {
  var session = requireRole(['ADMIN_KURIKULUM']);
  payload = payload || {};

  var nomorSk = trimmed(payload.nomorSk);
  var tahunAjaran = trimmed(payload.tahunAjaran);
  var semester = normalizeSemester(payload.semester);
  var tanggal = parseDateInput(payload.tanggal);

  if (!nomorSk) throw new Error('Nomor SK wajib diisi.');
  if (nomorSk.length > 80) throw new Error('Nomor SK terlalu panjang.');
  if (!/^\d{4}\/\d{4}$/.test(tahunAjaran)) throw new Error('Tahun ajaran tidak valid.');
  if (!tanggal) throw new Error('Tanggal SK tidak valid.');

  var templateId = getSetting('TEMPLATE_DOCS_ID');
  var folderId = getSetting('FOLDER_OUTPUT_ID');
  if (!templateId) throw new Error('TEMPLATE_DOCS_ID belum diisi di Sheet Pengaturan.');
  if (!folderId) throw new Error('FOLDER_OUTPUT_ID belum diisi di Sheet Pengaturan.');

  var rows = readPenugasanRows(tahunAjaran, semester);
  if (!rows.length) {
    throw new Error('Belum ada data penugasan untuk ' + tahunAjaran + ' semester ' + semester + '.');
  }

  var existing = null;
  readTable('ArsipDSO').forEach(function (row) {
    if (trimmed(row.nomor_sk).toLowerCase() === nomorSk.toLowerCase() &&
      trimmed(row.tahun_ajaran) === tahunAjaran &&
      normalizeSemester(row.semester) === semester) {
      existing = row;
    }
  });

  if (existing && trimmed(existing.status).toUpperCase() === 'SIGNED') {
    throw new Error('Nomor SK ini sudah memiliki arsip bertanda tangan (SIGNED). Gunakan nomor lain.');
  }

  var templateFile;
  try {
    templateFile = DriveApp.getFileById(templateId);
  } catch (err) {
    throw new Error('Template Docs tidak ditemukan. Periksa TEMPLATE_DOCS_ID di Sheet Pengaturan.');
  }
  if (templateFile.getMimeType() !== MimeType.GOOGLE_DOCS) {
    throw new Error('TEMPLATE_DOCS_ID harus menunjuk ke file Google Docs.');
  }

  var folderOut;
  try {
    folderOut = DriveApp.getFolderById(folderId);
  } catch (err) {
    throw new Error('Folder output tidak ditemukan. Periksa FOLDER_OUTPUT_ID di Sheet Pengaturan.');
  }

  var safeNomor = safeFileName(nomorSk);
  var copy = templateFile.makeCopy('SK_KBM_' + safeNomor, folderOut);
  var pdfFile = null;

  try {
    var doc = DocumentApp.openById(copy.getId());
    var body = doc.getBody();

    replacePlaceholder(body, 'nomor_sk', nomorSk);
    replacePlaceholder(body, 'tahun_ajaran', tahunAjaran);
    replacePlaceholder(body, 'semester', semester);
    replacePlaceholder(body, 'semester_text', semester === '1' ? 'Ganjil' : 'Genap');
    replacePlaceholder(body, 'tanggal', formatTanggalIndonesia(tanggal));
    replacePlaceholder(body, 'nama_sekolah', getSetting('NAMA_SEKOLAH'));
    replacePlaceholder(body, 'nama_kepsek', getSetting('NAMA_KEPSEK'));
    replacePlaceholder(body, 'nip_kepsek', getSetting('NIP_KEPSEK'));

    var tables = body.getTables();
    if (!tables.length) {
      throw new Error('Template Docs tidak memiliki tabel penugasan. Tambahkan tabel dengan 6 kolom (No, Guru, Mapel, Kelas, JP, Tugas Tambahan).');
    }

    var table = tables[0];
    if (table.getNumRows() > 0 && table.getRow(0).getNumCells() < 6) {
      throw new Error('Tabel pada template minimal harus memiliki 6 kolom.');
    }

    rows.forEach(function (row, index) {
      var tableRow = table.appendTableRow();
      tableRow.appendTableCell(String(index + 1));
      tableRow.appendTableCell(row.nama_guru);
      tableRow.appendTableCell(row.mapel);
      tableRow.appendTableCell(row.kelas);
      tableRow.appendTableCell(String(row.jp));
      tableRow.appendTableCell(row.tugas_tambahan || '-');
    });

    doc.saveAndClose();

    var pdfBlob = DriveApp.getFileById(copy.getId()).getAs(MimeType.PDF);
    pdfBlob.setName('SK_KBM_' + safeNomor + '.pdf');
    pdfFile = folderOut.createFile(pdfBlob);
  } finally {
    try {
      DriveApp.getFileById(copy.getId()).setTrashed(true);
    } catch (err) {
      // Abaikan kegagalan pembersihan file sementara.
    }
  }

  var catatanBaru = 'Dibuat otomatis oleh generator SK.';
  if (existing) {
    updateRecord('ArsipDSO', existing._row, {
      jenis: 'SK_KBM',
      tanggal_sk: tanggal,
      status: 'DRAFT',
      file_id: pdfFile.getId(),
      uploaded_by: session.email,
      uploaded_at: new Date(),
      catatan: trimmed(existing.catatan) || catatanBaru
    });
  } else {
    catatArsip({
      tahun_ajaran: tahunAjaran,
      semester: semester,
      jenis: 'SK_KBM',
      nomor_sk: nomorSk,
      tanggal_sk: tanggal,
      status: 'DRAFT',
      file_id: pdfFile.getId(),
      signed_file_id: '',
      uploaded_by: session.email,
      uploaded_at: new Date(),
      catatan: catatanBaru
    });
  }

  logAktivitas(session.email, 'GENERATE_SK', nomorSk + ' · ' + tahunAjaran + ' semester ' + semester);

  return {
    ok: true,
    nomorSk: nomorSk,
    fileId: pdfFile.getId(),
    viewUrl: driveViewUrl(pdfFile.getId()),
    downloadUrl: driveDownloadUrl(pdfFile.getId()),
    message: 'SK berhasil dibuat dan dicatat sebagai DRAFT di Arsip DSO.'
  };
}
