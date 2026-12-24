/**
 * Generator SK KBM: menyusun PDF per guru, mencatat hasil
 * ke Sheet ArsipDSO.
 */

function buildNextNomorSK_(dateValue) {
  var date = parseDateInput_(dateValue) || new Date();
  var month = date.getMonth();
  var year = date.getFullYear();
  var roman = BULAN_ROMAWI[month];
  var max = 0;

  readTable_('ArsipDSO').forEach(function (row) {
    var match = trimmed_(row.nomor_sk).match(/^(\d+)\/SK-KBM\/([IVX]+)\/(\d{4})$/i);
    if (!match) return;
    if (Number(match[3]) !== year) return;
    if (String(match[2]).toUpperCase() !== roman) return;
    max = Math.max(max, Number(match[1]));
  });

  return String(max + 1).padStart(3, '0') + '/SK-KBM/' + roman + '/' + year;
}

function buildSettingsReady_() {
  return {
    folderOutput: !!getSetting_('FOLDER_OUTPUT_ID'),
    folderArsip: !!getSetting_('FOLDER_ARSIP_ID'),
    school: !!getSetting_('NAMA_SEKOLAH'),
    kepsek: !!getSetting_('NAMA_KEPSEK') && !!getSetting_('NIP_KEPSEK')
  };
}

function compareGuruId_(a, b) {
  var idA = trimmed_(a).toUpperCase();
  var idB = trimmed_(b).toUpperCase();
  var matchA = idA.match(/^(.*?)(\d+)$/);
  var matchB = idB.match(/^(.*?)(\d+)$/);
  if (matchA && matchB && matchA[1] === matchB[1]) {
    var diff = Number(matchA[2]) - Number(matchB[2]);
    if (diff !== 0) return diff;
  }
  return idA.localeCompare(idB, 'id');
}

function guruOrderOf_(guruId, guruMap) {
  var guru = guruMap ? guruMap[String(guruId || '').toUpperCase()] : null;
  return guru ? numOr0_(guru.urutan_cetak) : 0;
}

function comparePrintOrder_(orderA, idA, orderB, idB) {
  if (orderA && orderB && orderA !== orderB) return orderA - orderB;
  if (orderA && !orderB) return -1;
  if (!orderA && orderB) return 1;
  return compareGuruId_(idA, idB);
}

function sortPenugasanByGuruId_(rows, guruMap) {
  return rows.slice().sort(function (a, b) {
    var byId = comparePrintOrder_(
      guruOrderOf_(a.guru_id, guruMap), a.guru_id,
      guruOrderOf_(b.guru_id, guruMap), b.guru_id
    );
    if (byId !== 0) return byId;
    var byClass = String(a.kelas || '').localeCompare(String(b.kelas || ''), 'id');
    if (byClass !== 0) return byClass;
    return String(a.mapel || '').localeCompare(String(b.mapel || ''), 'id');
  });
}

function cleanTugasTambahanLabel_(text) {
  var value = trimmed_(text);
  if (!value) return '';
  var cleaned = value.replace(/\s*[\(\[]?\s*\d+(?:[.,]\d+)?\s*jp\s*[\)\]]?\s*$/i, '').trim();
  return cleaned || value;
}

function buildSkBlocks_(tahunAjaran, semester, rows) {
  ensureTable_('Guru');
  var source = rows || readPenugasanRows_(tahunAjaran, semester);
  var guruMap = buildGuruMap_();
  var sorted = sortPenugasanByGuruId_(source, guruMap);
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
        urutan_cetak: 0,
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
    block.total_jp_tambahan += parseJpTambahan_(row.tugas_tambahan);
    var tugas = cleanTugasTambahanLabel_(row.tugas_tambahan);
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
      block.urutan_cetak = guru.urutan_cetak || 0;
    }
    block.tugas_tambahan_text = block.tugas_tambahan.join(', ');
    block.total_jp = block.total_jp_mengajar + block.total_jp_tambahan;
    return block;
  }).sort(function (a, b) {
    return comparePrintOrder_(a.urutan_cetak, a.guru_id, b.urutan_cetak, b.guru_id);
  });
}

function buildSkPreview_(tahunAjaran, semester) {
  var guruMap = buildGuruMap_();
  var rows = readPenugasanRows_(tahunAjaran, semester);
  var blocks = buildSkBlocks_(tahunAjaran, semester, rows);
  var sortedRows = sortPenugasanByGuruId_(rows, guruMap);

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
        nip: block.nip,
        nama_guru: block.nama_guru,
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
  requireRole_(['ADMIN_KURIKULUM']);
  var options = buildPenugasanOptions_();
  var activePeriod = getActivePeriod_();
  var ta = activePeriod.tahunAjaran;
  var semester = activePeriod.semester;

  return {
    options: options,
    nextNomor: buildNextNomorSK_(new Date()),
    preview: buildSkPreview_(ta, semester),
    settingsReady: buildSettingsReady_(),
    today: todayIsoLocal_()
  };
}

function getSkPreview(payload) {
  requireRole_(['ADMIN_KURIKULUM']);
  payload = payload || {};
  var options = buildPenugasanOptions_();
  var ta = trimmed_(payload.tahunAjaran) || options.defaultTahunAjaran;
  var semester = trimmed_(payload.semester) ? normalizeSemester_(payload.semester) : options.defaultSemester;
  return {
    preview: buildSkPreview_(ta, semester),
    settingsReady: buildSettingsReady_()
  };
}

function getNextNomorSK() {
  requireRole_(['ADMIN_KURIKULUM']);
  return { nomor: buildNextNomorSK_(new Date()) };
}

function formatJpNumber_(value) {
  var number = Number(value) || 0;
  if (Math.floor(number) === number) return String(number);
  return String(Math.round(number * 100) / 100).replace('.', ',');
}

var SK_PDF_WIDTH = 595.3;
var SK_PDF_HEIGHT = 841.9;
var SK_PDF_MARGIN = 57;
var SK_PDF_FOOTER_Y = 36;
var SK_PDF_CONTENT_BOTTOM = 60;
var SK_PDF_LINE_HEIGHT = 14.2;
var SK_PDF_FONT_SIZE = 11;
var SK_PDF_BOX_PAD = 4;
var SK_PDF_TEXT_PAD = 6;
var SK_PDF_HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
];

function skPdfNum_(value) {
  return String(Math.round(Number(value) * 100) / 100);
}

function skPdfTextWidth_(text, fontSize, bold) {
  var total = 0;
  var value = String(text || '');
  for (var i = 0; i < value.length; i++) {
    var code = value.charCodeAt(i);
    if (code >= 32 && code <= 126) {
      total += SK_PDF_HELVETICA_WIDTHS[code - 32];
    } else if (code === 0x2013 || code === 0x2014) {
      total += 556;
    } else {
      total += 556;
    }
  }
  var width = total * fontSize / 1000;
  return bold ? width * 1.06 : width;
}

function skPdfEscape_(text) {
  var value = String(text === undefined || text === null ? '' : text);
  var out = '';
  for (var i = 0; i < value.length; i++) {
    var code = value.charCodeAt(i);
    if (code === 0x2013) code = 0x96;
    else if (code === 0x2014) code = 0x97;
    else if (code === 0x2018) code = 0x91;
    else if (code === 0x2019) code = 0x92;
    else if (code === 0x201c) code = 0x93;
    else if (code === 0x201d) code = 0x94;
    else if (code > 255) code = 63;
    if (code === 40 || code === 41 || code === 92) {
      out += '\\' + String.fromCharCode(code);
    } else if (code < 32 || code > 126) {
      var octal = code.toString(8);
      while (octal.length < 3) octal = '0' + octal;
      out += '\\' + octal;
    } else {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function wrapSkPdfText_(text, maxWidth, fontSize, bold) {
  var normalized = String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!normalized) return [''];
  var words = normalized.split(' ');
  var result = [];
  var current = '';

  words.forEach(function (word) {
    var candidate = current ? current + ' ' + word : word;
    if (skPdfTextWidth_(candidate, fontSize, bold) <= maxWidth) {
      current = candidate;
      return;
    }
    if (current) {
      result.push(current);
      current = '';
    }
    if (skPdfTextWidth_(word, fontSize, bold) <= maxWidth) {
      current = word;
      return;
    }
    var pieces = [''];
    for (var i = 0; i < word.length; i++) {
      var ch = word.charAt(i);
      var last = pieces[pieces.length - 1];
      if (last && skPdfTextWidth_(last + ch, fontSize, bold) > maxWidth) {
        pieces.push(ch);
      } else {
        pieces[pieces.length - 1] = last + ch;
      }
    }
    for (var j = 0; j < pieces.length - 1; j++) result.push(pieces[j]);
    current = pieces[pieces.length - 1];
  });

  if (current) result.push(current);
  return result.length ? result : [''];
}

function skPdfNewPage_() {
  return { commands: [], y: SK_PDF_HEIGHT - SK_PDF_MARGIN };
}

function skPdfAddText_(page, x, y, text, bold, size) {
  page.commands.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + skPdfNum_(size) + ' Tf ' +
    skPdfNum_(x) + ' ' + skPdfNum_(y) + ' Td (' + skPdfEscape_(text) + ') Tj ET');
}

function skPdfDrawBox_(page, lines, topY) {
  var width = SK_PDF_WIDTH - 2 * SK_PDF_MARGIN;
  var height = lines.length * SK_PDF_LINE_HEIGHT + SK_PDF_BOX_PAD * 2;
  page.commands.push('0.8 w ' + skPdfNum_(SK_PDF_MARGIN) + ' ' + skPdfNum_(topY - height) +
    ' ' + skPdfNum_(width) + ' ' + skPdfNum_(height) + ' re S');
  lines.forEach(function (line, index) {
    var baseline = topY - SK_PDF_BOX_PAD - SK_PDF_FONT_SIZE * 0.718 - index * SK_PDF_LINE_HEIGHT;
    skPdfAddText_(page, SK_PDF_MARGIN + SK_PDF_TEXT_PAD, baseline, line.text, line.bold, SK_PDF_FONT_SIZE);
  });
  return height;
}

function groupSkRowsByMapel_(rows) {
  var groups = {};
  var order = [];
  rows.forEach(function (item) {
    var mapel = trimmed_(item.mapel) || '-';
    var kelas = trimmed_(item.kelas) || '-';
    var jp = Number(item.jp) || 0;
    if (!groups[mapel]) {
      groups[mapel] = { mapel: mapel, entries: [], total: 0 };
      order.push(mapel);
    }
    var group = groups[mapel];
    var entry = group.entries.filter(function (item2) { return item2.kelas === kelas; })[0];
    if (entry) {
      entry.jp += jp;
    } else {
      group.entries.push({ kelas: kelas, jp: jp });
    }
    group.total += jp;
  });
  return order.sort(function (a, b) { return a.localeCompare(b, 'id'); }).map(function (key) {
    return groups[key];
  });
}

function formatSkMapelLine_(group) {
  var entries = group.entries;
  if (entries.length === 1) {
    return group.mapel + ' – ' + entries[0].kelas + ' – ' + formatJpNumber_(entries[0].jp) + 'JP';
  }
  var sameJp = entries.every(function (entry) { return entry.jp === entries[0].jp; });
  if (sameJp) {
    return group.mapel + ' – ' + entries.map(function (entry) { return entry.kelas; }).join(', ') +
      ' – ' + formatJpNumber_(group.total) + 'JP';
  }
  return group.mapel + ' – ' + entries.map(function (entry) {
    return entry.kelas + ' (' + formatJpNumber_(entry.jp) + 'JP)';
  }).join(', ') + ' – ' + formatJpNumber_(group.total) + 'JP';
}

function buildSkBoxLines_(block) {
  var lines = [];
  lines.push({ text: block.nama_guru || '-', bold: true });
  lines.push({ text: 'NIP. ' + (block.nip || '-') });
  lines.push({ text: 'Jabatan : ' + (block.jabatan || '-') });
  lines.push({ text: 'Pangkat / Golongan ruang : ' + (block.pangkat_golongan || '-') });
  lines.push({ text: 'Beban Mengajar' });

  groupSkRowsByMapel_(block.rows).forEach(function (group) {
    lines.push({ text: formatSkMapelLine_(group) });
  });

  lines.push({ text: 'Total Beban Mengajar ' + formatJpNumber_(block.total_jp_mengajar) + ' JP' });
  if (block.tugas_tambahan_text) {
    lines.push({ text: 'Tugas Tambahan : ' + block.tugas_tambahan_text });
    lines.push({ text: 'Beban Mengajar dan Tugas Tambahan ' + formatJpNumber_(block.total_jp) + 'JP' });
  }
  return lines;
}

function layoutSkBoxLines_(block) {
  var maxWidth = SK_PDF_WIDTH - 2 * SK_PDF_MARGIN - 2 * SK_PDF_TEXT_PAD;
  var result = [];
  buildSkBoxLines_(block).forEach(function (line) {
    wrapSkPdfText_(line.text, maxWidth, SK_PDF_FONT_SIZE, !!line.bold).forEach(function (part) {
      result.push({ text: part, bold: !!line.bold });
    });
  });
  return result;
}

function serializeSkPdf_(pages) {
  var pageEntries = [];
  var nextId = 5;
  pages.forEach(function (page) {
    pageEntries.push({ pageId: nextId++, contentId: nextId++, page: page });
  });

  var objects = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = '<< /Type /Pages /Kids [' + pageEntries.map(function (entry) {
    return entry.pageId + ' 0 R';
  }).join(' ') + '] /Count ' + pages.length + ' >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';

  pageEntries.forEach(function (entry) {
    var content = entry.page.commands.join('\n');
    objects[entry.pageId] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
      SK_PDF_WIDTH + ' ' + SK_PDF_HEIGHT + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' +
      entry.contentId + ' 0 R >>';
    objects[entry.contentId] = '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream';
  });

  var count = nextId - 1;
  var out = '%PDF-1.4\n';
  var offsets = [];
  for (var id = 1; id <= count; id++) {
    offsets[id] = out.length;
    out += id + ' 0 obj\n' + objects[id] + '\nendobj\n';
  }
  var xrefPos = out.length;
  out += 'xref\n0 ' + (count + 1) + '\n0000000000 65535 f \n';
  for (var id2 = 1; id2 <= count; id2++) {
    var offset = String(offsets[id2]);
    while (offset.length < 10) offset = '0' + offset;
    out += offset + ' 00000 n \n';
  }
  out += 'trailer\n<< /Size ' + (count + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n';
  return out;
}

function buildSkPdfString_(blocks, options) {
  options = options || {};
  var pages = [];
  var page = skPdfNewPage_();
  pages.push(page);

  var pageTop = SK_PDF_HEIGHT - SK_PDF_MARGIN;
  var pageBottom = SK_PDF_CONTENT_BOTTOM;
  var maxLinesPerPage = Math.floor((pageTop - pageBottom - 2 * SK_PDF_BOX_PAD) / SK_PDF_LINE_HEIGHT);

  function newPage() {
    page = skPdfNewPage_();
    pages.push(page);
  }

  blocks.forEach(function (block) {
    var lines = layoutSkBoxLines_(block);
    var index = 0;
    while (index < lines.length) {
      var available = page.y - pageBottom - 2 * SK_PDF_BOX_PAD;
      var fit = Math.floor(available / SK_PDF_LINE_HEIGHT);
      var remaining = lines.length - index;

      if (fit >= remaining) {
        page.y -= skPdfDrawBox_(page, lines.slice(index), page.y);
        index = lines.length;
        continue;
      }
      if (remaining <= maxLinesPerPage || fit <= 0) {
        newPage();
        continue;
      }
      page.y -= skPdfDrawBox_(page, lines.slice(index, index + fit), page.y);
      index += fit;
      newPage();
    }
  });

  var sigHeight = 22 + SK_PDF_LINE_HEIGHT * 4 + 44;
  if (page.y - sigHeight < pageBottom) newPage();
  var sigX = SK_PDF_WIDTH - SK_PDF_MARGIN - 210;
  var tanggalText = options.tanggalText || '';
  var tempatLine = options.tempat
    ? options.tempat + ', ' + tanggalText
    : tanggalText;
  page.y -= 22;
  if (tempatLine) {
    skPdfAddText_(page, sigX, page.y - SK_PDF_FONT_SIZE * 0.718, tempatLine, false, SK_PDF_FONT_SIZE);
    page.y -= SK_PDF_LINE_HEIGHT;
  }
  skPdfAddText_(page, sigX, page.y - SK_PDF_FONT_SIZE * 0.718, 'Kepala Sekolah', false, SK_PDF_FONT_SIZE);
  page.y -= SK_PDF_LINE_HEIGHT + 44;
  skPdfAddText_(page, sigX, page.y - SK_PDF_FONT_SIZE * 0.718, options.namaKepsek || '-', true, SK_PDF_FONT_SIZE);
  page.y -= SK_PDF_LINE_HEIGHT;
  skPdfAddText_(page, sigX, page.y - SK_PDF_FONT_SIZE * 0.718, 'NIP. ' + (options.nipKepsek || '-'), false, SK_PDF_FONT_SIZE);

  var totalPages = pages.length;
  var semesterLabel = normalizeSemester_(options.semester) === '2' ? 'Genap' : 'Ganjil';
  var periodFooter = options.tahunAjaran
    ? 'Tahun Pelajaran ' + options.tahunAjaran + ' · Semester ' + normalizeSemester_(options.semester) + ' (' + semesterLabel + ')'
    : '';
  pages.forEach(function (item, index) {
    var footer = 'Halaman ' + (index + 1) + ' dari ' + totalPages;
    var footerSize = 9;
    if (periodFooter) {
      skPdfAddText_(item, SK_PDF_MARGIN, SK_PDF_FOOTER_Y, periodFooter, false, footerSize);
    }
    var footerWidth = skPdfTextWidth_(footer, footerSize, false);
    skPdfAddText_(item, SK_PDF_WIDTH - SK_PDF_MARGIN - footerWidth, SK_PDF_FOOTER_Y, footer, false, footerSize);
  });

  return serializeSkPdf_(pages);
}

function buildSkPdfBlob_(blocks, options, fileName) {
  return Utilities.newBlob(buildSkPdfString_(blocks, options), 'application/pdf', fileName || 'SK_KBM.pdf');
}

/**
 * Payload: { nomorSk, tahunAjaran, semester, tanggal }
 */
function generateSK(payload) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  payload = payload || {};

  var nomorSk = trimmed_(payload.nomorSk);
  var tahunAjaran = trimmed_(payload.tahunAjaran);
  var semester = normalizeSemester_(payload.semester);
  var tanggal = parseDateInput_(payload.tanggal);

  if (!nomorSk) throw new Error('Nomor SK wajib diisi.');
  if (nomorSk.length > 80) throw new Error('Nomor SK terlalu panjang.');
  if (!/^\d{4}\/\d{4}$/.test(tahunAjaran)) throw new Error('Tahun ajaran tidak valid.');
  if (!tanggal) throw new Error('Tanggal SK tidak valid.');

  var folderId = getSetting_('FOLDER_OUTPUT_ID');
  if (!folderId) throw new Error('FOLDER_OUTPUT_ID belum diisi di Sheet Pengaturan.');

  var rows = readPenugasanRows_(tahunAjaran, semester);
  if (!rows.length) {
    throw new Error('Belum ada data penugasan untuk ' + tahunAjaran + ' semester ' + semester + '.');
  }

  var existing = null;
  readTable_('ArsipDSO').forEach(function (row) {
    if (trimmed_(row.nomor_sk).toLowerCase() === nomorSk.toLowerCase() &&
      trimmed_(row.tahun_ajaran) === tahunAjaran &&
      normalizeSemester_(row.semester) === semester) {
      existing = row;
    }
  });

  if (existing && trimmed_(existing.status).toUpperCase() === 'SIGNED') {
    throw new Error('Nomor SK ini sudah memiliki arsip bertanda tangan (SIGNED). Gunakan nomor lain.');
  }

  var folderOut;
  try {
    folderOut = DriveApp.getFolderById(folderId);
  } catch (err) {
    throw new Error('Folder output tidak ditemukan. Periksa FOLDER_OUTPUT_ID di Sheet Pengaturan.');
  }

  var safeNomor = safeFileName_(nomorSk);
  var blocks = buildSkBlocks_(tahunAjaran, semester, rows);
  var pdfBlob = buildSkPdfBlob_(blocks, {
    namaKepsek: getSetting_('NAMA_KEPSEK'),
    nipKepsek: getSetting_('NIP_KEPSEK'),
    tempat: getSetting_('TEMPAT_SK'),
    tanggalText: formatTanggalIndonesia_(tanggal),
    tahunAjaran: tahunAjaran,
    semester: semester
  }, 'SK_KBM_' + safeNomor + '.pdf');
  var pdfFile = folderOut.createFile(pdfBlob);

  var catatanBaru = 'Dibuat otomatis oleh generator SK.';
  if (existing) {
    updateRecord_('ArsipDSO', existing._row, {
      jenis: 'SK_KBM',
      tanggal_sk: tanggal,
      status: 'DRAFT',
      file_id: pdfFile.getId(),
      uploaded_by: session.email,
      uploaded_at: new Date(),
      catatan: trimmed_(existing.catatan) || catatanBaru
    });
  } else {
    catatArsip_({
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

  logAktivitas_(session.email, 'GENERATE_SK', nomorSk + ' · ' + tahunAjaran + ' semester ' + semester);

  return {
    ok: true,
    nomorSk: nomorSk,
    fileId: pdfFile.getId(),
    viewUrl: driveViewUrl_(pdfFile.getId()),
    downloadUrl: driveDownloadUrl_(pdfFile.getId()),
    message: 'SK berhasil dibuat dan dicatat sebagai DRAFT di Arsip DSO.'
  };
}
