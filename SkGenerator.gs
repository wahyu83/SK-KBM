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

function sortPenugasanByGuruId(rows) {
  return rows.slice().sort(function (a, b) {
    var byId = String(a.guru_id || '').localeCompare(String(b.guru_id || ''), 'id');
    if (byId !== 0) return byId;
    var byClass = String(a.kelas || '').localeCompare(String(b.kelas || ''), 'id');
    if (byClass !== 0) return byClass;
    return String(a.mapel || '').localeCompare(String(b.mapel || ''), 'id');
  });
}

function cleanTugasTambahanLabel(text) {
  var value = trimmed(text);
  if (!value) return '';
  var cleaned = value.replace(/\s*[\(\[]?\s*\d+(?:[.,]\d+)?\s*jp\s*[\)\]]?\s*$/i, '').trim();
  return cleaned || value;
}

function buildSkBlocks(tahunAjaran, semester, rows) {
  ensureTable('Guru');
  var source = rows || readPenugasanRows(tahunAjaran, semester);
  var sorted = sortPenugasanByGuruId(source);
  var guruMap = buildGuruMap();
  var groups = {};
  var order = [];

  sorted.forEach(function (row) {
    var key = String(row.guru_id || '').toUpperCase();
    if (!groups[key]) {
      groups[key] = {
        guru_id: row.guru_id,
        nama_guru: row.nama_guru,
        nip: '',
        jabatan: '',
        pangkat_golongan: '',
        tugas_tambahan: [],
        rows: [],
        total_jp_mengajar: 0,
        total_jp_tambahan: 0,
        total_jp: 0,
        tugas_tambahan_text: ''
      };
      order.push(key);
    }
    var block = groups[key];
    block.rows.push({ mapel: row.mapel, kelas: row.kelas, jp: row.jp });
    block.total_jp_mengajar += row.jp;
    block.total_jp_tambahan += parseJpTambahan(row.tugas_tambahan);
    var tugas = cleanTugasTambahanLabel(row.tugas_tambahan);
    if (tugas && block.tugas_tambahan.indexOf(tugas) === -1) {
      block.tugas_tambahan.push(tugas);
    }
  });

  return order.map(function (key) {
    var block = groups[key];
    var guru = guruMap[String(block.guru_id || '').toUpperCase()];
    if (guru) {
      block.nama_guru = guru.nama || block.nama_guru;
      block.nip = guru.nip || '';
      block.jabatan = guru.jabatan || '';
      block.pangkat_golongan = guru.pangkat_golongan || '';
    }
    block.tugas_tambahan_text = block.tugas_tambahan.join(', ');
    block.total_jp = block.total_jp_mengajar + block.total_jp_tambahan;
    return block;
  }).sort(function (a, b) {
    return String(a.guru_id || '').localeCompare(String(b.guru_id || ''), 'id');
  });
}

function buildSkPreview(tahunAjaran, semester) {
  var rows = readPenugasanRows(tahunAjaran, semester);
  var blocks = buildSkBlocks(tahunAjaran, semester, rows);
  var sortedRows = sortPenugasanByGuruId(rows);

  return {
    tahunAjaran: tahunAjaran,
    semester: semester,
    count: rows.length,
    guruCount: blocks.length,
    totalJp: rows.reduce(function (sum, row) { return sum + row.jp; }, 0),
    rows: sortedRows.slice(0, 6).map(function (row) {
      return {
        nama_guru: row.nama_guru,
        mapel: row.mapel,
        kelas: row.kelas,
        jp: row.jp,
        tugas_tambahan: row.tugas_tambahan
      };
    }),
    blocks: blocks.slice(0, 6).map(function (block) {
      return {
        guru_id: block.guru_id,
        nama_guru: block.nama_guru,
        nip: block.nip,
        jabatan: block.jabatan,
        pangkat_golongan: block.pangkat_golongan,
        tugas_tambahan: block.tugas_tambahan_text,
        total_jp_mengajar: block.total_jp_mengajar,
        total_jp: block.total_jp,
        rowCount: block.rows.length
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

function getSemesterText(semester) {
  return normalizeSemester(semester) === '1' ? 'Ganjil' : 'Genap';
}

function buildSkFooterLine(tahunAjaran, semester) {
  var schoolName = getSetting('NAMA_SEKOLAH') || 'SMK';
  return 'Semester ' + getSemesterText(semester) + ' · Tahun Pelajaran ' + tahunAjaran + ' · ' + schoolName;
}

function applySkFooter(doc, payload) {
  var schoolName = getSetting('NAMA_SEKOLAH') || 'SMK';
  var placeholderValues = {
    nomor_sk: payload.nomorSk,
    tahun_ajaran: payload.tahunAjaran,
    semester: payload.semester,
    semester_text: getSemesterText(payload.semester),
    tanggal: formatTanggalIndonesia(payload.tanggal),
    nama_sekolah: schoolName,
    nama_kepsek: getSetting('NAMA_KEPSEK'),
    nip_kepsek: getSetting('NIP_KEPSEK')
  };

  var footer = doc.getFooter();
  if (footer) {
    Object.keys(placeholderValues).forEach(function (key) {
      replacePlaceholder(footer, key, placeholderValues[key]);
    });
    var existingText = footer.getText() || '';
    if (existingText.indexOf(payload.tahunAjaran) === -1 || existingText.indexOf(schoolName) === -1) {
      insertSkFooterParagraph(footer, buildSkFooterLine(payload.tahunAjaran, payload.semester));
    }
    return footer;
  }

  footer = doc.addFooter();
  insertSkFooterParagraph(footer, buildSkFooterLine(payload.tahunAjaran, payload.semester));
  return footer;
}

function insertSkFooterParagraph(footer, text) {
  var paragraph = footer.insertParagraph(0, text);
  paragraph.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  paragraph.setSpacingBefore(0);
  paragraph.editAsText().setFontSize(8).setForegroundColor('#7F5F4B');
  return paragraph;
}

function formatJpNumber(value) {
  var number = Number(value) || 0;
  if (Math.floor(number) === number) return String(number);
  return String(Math.round(number * 100) / 100).replace('.', ',');
}

function setCompactSpacing(paragraph) {
  paragraph.setSpacingBefore(0);
  paragraph.setSpacingAfter(0);
}

function mergeRowToSingleCell(row) {
  try {
    var guard = 0;
    while (row.getNumCells() > 1 && guard < 20) {
      row.getCell(1).merge();
      guard += 1;
    }
  } catch (err) {
    // Tetap gunakan sel pertama bila penggabungan sel tidak didukung.
  }
}

function setBoldRange(paragraph, start, end) {
  if (start < 0 || end < start) return;
  paragraph.editAsText().setBold(start, end, true);
}

function renderSkBlock(cell, block) {
  var name = block.nama_guru || '-';
  if (cell.getNumChildren() > 0) cell.clear();
  var nameParagraph = null;
  if (cell.getNumChildren() > 0) {
    var first = cell.getChild(0);
    if (first.getType() === DocumentApp.ElementType.PARAGRAPH) {
      nameParagraph = first.asParagraph();
      nameParagraph.setText(name);
    }
  }
  if (!nameParagraph) nameParagraph = cell.appendParagraph(name);
  setCompactSpacing(nameParagraph);
  nameParagraph.setBold(true);

  if (block.nip) {
    var nipParagraph = cell.appendParagraph('NIP. ' + block.nip);
    nipParagraph.setBold(false);
    setCompactSpacing(nipParagraph);
  }

  var jabatanLine = 'Jabatan: ' + (block.jabatan || '-') + ' Pangkat: ' + (block.pangkat_golongan || '-');
  var paragraph = cell.appendParagraph(jabatanLine);
  paragraph.setBold(false);
  setCompactSpacing(paragraph);
  setBoldRange(paragraph, 0, 'Jabatan: '.length - 1);
  var pangkatLabel = 'Pangkat';
  var pangkatStart = jabatanLine.indexOf(pangkatLabel + ': ');
  setBoldRange(paragraph, pangkatStart, pangkatStart + pangkatLabel.length - 1);

  var tugasLabel = 'Tugas Tambahan: ';
  paragraph = cell.appendParagraph(tugasLabel + (block.tugas_tambahan_text || '-'));
  paragraph.setBold(false);
  setCompactSpacing(paragraph);
  setBoldRange(paragraph, 0, tugasLabel.length - 1);

  var mengajarLabel = 'Tugas Mengajar : ';
  paragraph = cell.appendParagraph(mengajarLabel + 'Beban Tugas Mengajar ' + formatJpNumber(block.total_jp_mengajar) + 'JP');
  paragraph.setBold(false);
  setCompactSpacing(paragraph);
  setBoldRange(paragraph, 0, mengajarLabel.length - 1);

  var mapelGroups = {};
  var mapelOrder = [];
  block.rows.forEach(function (item) {
    var mapel = item.mapel || '-';
    if (!mapelGroups[mapel]) {
      mapelGroups[mapel] = [];
      mapelOrder.push(mapel);
    }
    mapelGroups[mapel].push(item);
  });
  mapelOrder.sort(function (a, b) { return a.localeCompare(b, 'id'); });
  mapelOrder.forEach(function (mapel) {
    var items = mapelGroups[mapel].slice().sort(function (a, b) {
      return String(a.kelas || '-').localeCompare(String(b.kelas || '-'), 'id');
    });
    var detail = items.map(function (item) {
      return (item.kelas || '-') + ' (' + formatJpNumber(item.jp) + 'JP)';
    }).join(', ');
    var line = cell.appendParagraph('– ' + mapel + ': ' + detail);
    line.setBold(false);
    setCompactSpacing(line);
  });

  var totalLabel = 'Beban Tugas Mengajar dan Tugas Tambahan: ';
  var total = cell.appendParagraph(totalLabel + formatJpNumber(block.total_jp) + 'JP');
  total.setBold(false);
  setCompactSpacing(total);
  setBoldRange(total, 0, totalLabel.length - 1);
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
    replacePlaceholder(body, 'semester_text', getSemesterText(semester));
    replacePlaceholder(body, 'tanggal', formatTanggalIndonesia(tanggal));
    replacePlaceholder(body, 'nama_sekolah', getSetting('NAMA_SEKOLAH'));
    replacePlaceholder(body, 'nama_kepsek', getSetting('NAMA_KEPSEK'));
    replacePlaceholder(body, 'nip_kepsek', getSetting('NIP_KEPSEK'));

    var tables = body.getTables();
    if (!tables.length) {
      throw new Error('Template Docs tidak memiliki tabel untuk daftar guru. Tambahkan satu tabel di template.');
    }

    var table = tables[0];
    var blocks = buildSkBlocks(tahunAjaran, semester, rows);
    if (table.getNumRows() === 0) {
      var newRow = table.appendTableRow();
      newRow.appendTableCell();
    }
    var templateRow = table.getRow(0);
    var columnCount = Math.max(templateRow.getNumCells(), 1);
    var rowTemplate = templateRow.copy();
    while (table.getNumRows() > 1) {
      table.removeRow(table.getNumRows() - 1);
    }

    blocks.forEach(function (block, index) {
      var tableRow = index === 0 ? table.getRow(0) : null;
      if (!tableRow) {
        try {
          tableRow = table.appendTableRow(rowTemplate.copy());
        } catch (err) {
          tableRow = table.appendTableRow();
          for (var col = 0; col < columnCount; col++) tableRow.appendTableCell();
        }
      }
      mergeRowToSingleCell(tableRow);
      renderSkBlock(tableRow.getCell(0), block);
    });

    applySkFooter(doc, {
      nomorSk: nomorSk,
      tahunAjaran: tahunAjaran,
      semester: semester,
      tanggal: tanggal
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
