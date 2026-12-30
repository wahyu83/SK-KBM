/**
 * Rekap penugasan: ringkasan kelas, guru, mata pelajaran, jumlah jam,
 * dan export PDF rekap.
 */

function buildRekapData_(tahunAjaran, semester) {
  var rows = readPenugasanRows_(tahunAjaran, semester);
  var guruRef = buildGuruMap_();
  var kelasAgg = {};
  var mapelAgg = {};
  var guruAgg = {};
  var tugasAgg = {};
  var totalJp = 0;
  var totalTambahan = 0;

  rows.forEach(function (row) {
    var jp = numOr0_(row.jp);
    var tambahan = parseJpTambahan_(row.tugas_tambahan);
    totalJp += jp;
    totalTambahan += tambahan;

    var kelasLabel = trimmed_(row.kelas) || 'Tanpa kelas';
    var kelasKey = kelasLabel.toLowerCase();
    var mapelLabel = trimmed_(row.mapel) || 'Tanpa mapel';
    var mapelKey = mapelLabel.toLowerCase();
    var guruId = trimmed_(row.guru_id).toUpperCase();
    var guruLabel = trimmed_(row.nama_guru) || 'Tanpa guru';
    var guruKey = guruId || ('nama:' + guruLabel.toLowerCase());

    var tugasText = trimmed_(row.tugas_tambahan);
    if (tugasText) {
      var tugasLabel = cleanTugasTambahanLabel_(tugasText) || tugasText;
      var tugasKey = tugasLabel.toLowerCase() + '|' + guruKey;
      if (!tugasAgg[tugasKey]) {
        var tugasInfo = guruId ? guruRef[guruId] : null;
        tugasAgg[tugasKey] = {
          tugas: tugasLabel,
          guru_id: guruId,
          nama: guruLabel,
          nip: tugasInfo ? tugasInfo.nip : '',
          jp: 0
        };
      }
      tugasAgg[tugasKey].jp += tambahan;
    }

    if (!kelasAgg[kelasKey]) {
      kelasAgg[kelasKey] = { kelas: kelasLabel, mapel: {}, guru: {}, jp: 0, baris: 0 };
    }
    var kelas = kelasAgg[kelasKey];
    kelas.mapel[mapelKey] = true;
    kelas.guru[guruKey] = true;
    kelas.jp += jp;
    kelas.baris += 1;

    if (!mapelAgg[mapelKey]) {
      mapelAgg[mapelKey] = { mapel: mapelLabel, kelas: {}, guru: {}, jp: 0, baris: 0 };
    }
    var mapel = mapelAgg[mapelKey];
    mapel.kelas[kelasKey] = true;
    mapel.guru[guruKey] = true;
    mapel.jp += jp;
    mapel.baris += 1;

    if (!guruAgg[guruKey]) {
      var info = guruId ? guruRef[guruId] : null;
      guruAgg[guruKey] = {
        guru_id: guruId,
        nama: guruLabel,
        nip: info ? info.nip : '',
        mapel: {},
        kelas: {},
        jp_mengajar: 0,
        jp_tambahan: 0,
        baris: 0
      };
    }
    var guruRow = guruAgg[guruKey];
    guruRow.mapel[mapelKey] = true;
    guruRow.kelas[kelasKey] = true;
    guruRow.jp_mengajar += jp;
    guruRow.jp_tambahan += tambahan;
    guruRow.baris += 1;
  });

  var perKelas = Object.keys(kelasAgg).map(function (key) {
    var item = kelasAgg[key];
    return {
      kelas: item.kelas,
      jumlahMapel: Object.keys(item.mapel).length,
      jumlahGuru: Object.keys(item.guru).length,
      jp: item.jp,
      jumlahBaris: item.baris
    };
  }).sort(function (a, b) {
    return a.kelas.localeCompare(b.kelas, 'id');
  });

  var perMapel = Object.keys(mapelAgg).map(function (key) {
    var item = mapelAgg[key];
    return {
      mapel: item.mapel,
      jumlahKelas: Object.keys(item.kelas).length,
      jumlahGuru: Object.keys(item.guru).length,
      jp: item.jp,
      jumlahBaris: item.baris
    };
  }).sort(function (a, b) {
    return a.mapel.localeCompare(b.mapel, 'id');
  });

  var perGuru = Object.keys(guruAgg).map(function (key) {
    var item = guruAgg[key];
    return {
      guru_id: item.guru_id,
      nama: item.nama,
      nip: item.nip,
      jumlahMapel: Object.keys(item.mapel).length,
      jumlahKelas: Object.keys(item.kelas).length,
      jp_mengajar: item.jp_mengajar,
      jp_tambahan: item.jp_tambahan,
      total_jp: item.jp_mengajar + item.jp_tambahan,
      jumlahBaris: item.baris
    };
  }).sort(function (a, b) {
    if (b.total_jp !== a.total_jp) return b.total_jp - a.total_jp;
    return a.nama.localeCompare(b.nama, 'id');
  });

  var perTugasTambahan = Object.keys(tugasAgg).map(function (key) {
    var item = tugasAgg[key];
    return {
      tugas: item.tugas,
      guru_id: item.guru_id,
      nama: item.nama,
      nip: item.nip,
      jp: item.jp
    };
  }).sort(function (a, b) {
    var byTugas = a.tugas.localeCompare(b.tugas, 'id');
    if (byTugas !== 0) return byTugas;
    return a.nama.localeCompare(b.nama, 'id');
  });

  var tugasUnik = {};
  perTugasTambahan.forEach(function (item) {
    tugasUnik[item.tugas.toLowerCase()] = true;
  });

  return {
    period: {
      tahunAjaran: trimmed_(tahunAjaran),
      semester: normalizeSemester_(semester)
    },
    summary: {
      totalKelas: Object.keys(kelasAgg).length,
      totalGuru: Object.keys(guruAgg).length,
      totalMapel: Object.keys(mapelAgg).length,
      totalBaris: rows.length,
      totalJp: totalJp,
      totalJpTambahan: totalTambahan,
      totalJpEfektif: totalJp + totalTambahan,
      totalTugasTambahan: Object.keys(tugasUnik).length
    },
    perKelas: perKelas,
    perMapel: perMapel,
    perGuru: perGuru,
    perTugasTambahan: perTugasTambahan
  };
}

function getRekapPageData(filter) {
  requireRole_(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH']);
  filter = filter || {};

  var options = buildPenugasanOptions_();
  var tahunAjaran = trimmed_(filter.tahunAjaran) || options.defaultTahunAjaran;
  var semester = trimmed_(filter.semester) ? normalizeSemester_(filter.semester) : options.defaultSemester;
  var data = buildRekapData_(tahunAjaran, semester);

  data.options = options;
  data.folderOutputReady = !!getSetting_('FOLDER_OUTPUT_ID');
  data.generatedAt = new Date().toISOString();
  return data;
}

function appendRekapDocTable_(body, header, rows) {
  var matrix = [header].concat(rows);
  var table = body.appendTable(matrix);
  var headerRow = table.getRow(0);

  for (var c = 0; c < headerRow.getNumCells(); c++) {
    var headerCell = headerRow.getCell(c);
    headerCell.setBackgroundColor('#FDE7D4');
    var headerParagraph = headerCell.getChild(0).asParagraph();
    headerParagraph.editAsText().setBold(true).setFontSize(9);
  }

  for (var r = 1; r < table.getNumRows(); r++) {
    var row = table.getRow(r);
    for (var i = 0; i < row.getNumCells(); i++) {
      var cell = row.getCell(i);
      var paragraph = cell.getChild(0).asParagraph();
      paragraph.editAsText().setFontSize(9);
    }
  }

  return table;
}

function appendRekapDocSection_(body, text) {
  var paragraph = body.appendParagraph(text);
  paragraph.setHeading(DocumentApp.ParagraphHeading.HEADING2);
  return paragraph;
}

function buildRekapPdfDocument_(data, schoolName, actorEmail) {
  var semesterText = data.period.semester === '1' ? 'Ganjil' : 'Genap';
  var doc = DocumentApp.create(
    'Rekap_KBM_' + safeFileName_(data.period.tahunAjaran) + '_Sem' + data.period.semester
  );

  try {
    var body = doc.getBody();
    body.clear();

    var school = body.appendParagraph(schoolName || 'SMK');
    school.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    school.editAsText().setBold(true).setFontSize(13);

    var title = body.appendParagraph('REKAP PEMBAGIAN TUGAS MENGAJAR');
    title.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    title.editAsText().setBold(true).setFontSize(15);

    var period = body.appendParagraph(
      'Tahun Ajaran ' + data.period.tahunAjaran + ' · Semester ' + data.period.semester + ' (' + semesterText + ')'
    );
    period.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    period.editAsText().setFontSize(10);

    body.appendParagraph('');

    appendRekapDocSection_(body, 'Ringkasan');
    appendRekapDocTable_(body, ['Komponen', 'Jumlah'], [
      ['Total kelas', String(data.summary.totalKelas)],
      ['Total guru', String(data.summary.totalGuru)],
      ['Total mata pelajaran', String(data.summary.totalMapel)],
      ['Baris penugasan', String(data.summary.totalBaris)],
      ['JP mengajar', String(data.summary.totalJp)],
      ['JP tugas tambahan', String(data.summary.totalJpTambahan)],
      ['Total JP terinput', String(data.summary.totalJpEfektif)]
    ]);

    body.appendParagraph('');
    appendRekapDocSection_(body, 'Rekap per kelas');
    if (data.perKelas.length) {
      appendRekapDocTable_(body, ['No', 'Kelas', 'Jumlah Mapel', 'Jumlah Guru', 'JP'],
        data.perKelas.map(function (row, index) {
          return [String(index + 1), row.kelas, String(row.jumlahMapel), String(row.jumlahGuru), String(row.jp)];
        }));
    } else {
      body.appendParagraph('Tidak ada data kelas untuk periode ini.');
    }

    body.appendParagraph('');
    appendRekapDocSection_(body, 'Rekap per mata pelajaran');
    if (data.perMapel.length) {
      appendRekapDocTable_(body, ['No', 'Mata Pelajaran', 'Jumlah Kelas', 'Jumlah Guru', 'JP'],
        data.perMapel.map(function (row, index) {
          return [String(index + 1), row.mapel, String(row.jumlahKelas), String(row.jumlahGuru), String(row.jp)];
        }));
    } else {
      body.appendParagraph('Tidak ada data mata pelajaran untuk periode ini.');
    }

    body.appendParagraph('');
    appendRekapDocSection_(body, 'Rekap per guru');
    if (data.perGuru.length) {
      appendRekapDocTable_(body,
        ['No', 'Guru', 'NIP', 'Mapel', 'Kelas', 'JP Mengajar', 'JP Tambahan', 'Total JP'],
        data.perGuru.map(function (row, index) {
          return [
            String(index + 1),
            row.nama,
            row.nip || '-',
            String(row.jumlahMapel),
            String(row.jumlahKelas),
            String(row.jp_mengajar),
            String(row.jp_tambahan),
            String(row.total_jp)
          ];
        }));
    } else {
      body.appendParagraph('Tidak ada data guru untuk periode ini.');
    }

    body.appendParagraph('');
    appendRekapDocSection_(body, 'Rekap tugas tambahan');
    if (data.perTugasTambahan.length) {
      appendRekapDocTable_(body,
        ['No', 'Tugas Tambahan', 'Guru', 'NIP', 'JP'],
        data.perTugasTambahan.map(function (row, index) {
          return [
            String(index + 1),
            row.tugas,
            row.nama,
            row.nip || '-',
            String(row.jp)
          ];
        }));
    } else {
      body.appendParagraph('Tidak ada tugas tambahan untuk periode ini.');
    }

    var now = new Date();
    var note = body.appendParagraph(
      'Dibuat ' + formatTanggalIndonesia_(now) + ' ' + pad2_(now.getHours()) + ':' + pad2_(now.getMinutes()) +
      ' oleh ' + (actorEmail || '-')
    );
    note.editAsText().setFontSize(8).setForegroundColor('#7F5F4B');

    doc.saveAndClose();
    return doc;
  } catch (err) {
    try {
      DriveApp.getFileById(doc.getId()).setTrashed(true);
    } catch (cleanupErr) {
      // Abaikan kegagalan pembersihan dokumen sementara.
    }
    throw err;
  }
}

function exportRekapPdf(filter) {
  var session = requireRole_(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH']);
  filter = filter || {};

  var options = buildPenugasanOptions_();
  var tahunAjaran = trimmed_(filter.tahunAjaran) || options.defaultTahunAjaran;
  var semester = trimmed_(filter.semester) ? normalizeSemester_(filter.semester) : options.defaultSemester;
  var data = buildRekapData_(tahunAjaran, semester);

  if (!data.summary.totalBaris) {
    throw new Error('Belum ada data penugasan untuk ' + tahunAjaran + ' semester ' + semester + '.');
  }

  var folderId = getSetting_('FOLDER_OUTPUT_ID');
  var folder = null;
  if (folderId) {
    try {
      folder = DriveApp.getFolderById(folderId);
    } catch (err) {
      throw new Error('Folder output tidak ditemukan. Periksa FOLDER_OUTPUT_ID di Sheet Pengaturan.');
    }
  }

  var fileName = 'Rekap_KBM_' + safeFileName_(tahunAjaran) + '_Sem' + semester + '_' +
    todayIsoLocal_().replace(/-/g, '') + '.pdf';
  var doc = null;
  var pdfFile = null;

  try {
    doc = buildRekapPdfDocument_(data, getSetting_('NAMA_SEKOLAH') || 'SMK', session.email);
    var pdfBlob = DriveApp.getFileById(doc.getId()).getAs(MimeType.PDF);
    pdfBlob.setName(fileName);
    var targetFolder = folder || DriveApp.getRootFolder();
    pdfFile = targetFolder.createFile(pdfBlob);
  } finally {
    if (doc) {
      try {
        DriveApp.getFileById(doc.getId()).setTrashed(true);
      } catch (cleanupErr) {
        // Abaikan kegagalan pembersihan dokumen sementara.
      }
    }
  }

  logAktivitas_(session.email, 'EXPORT_REKAP', tahunAjaran + ' semester ' + semester);

  return {
    ok: true,
    fileId: pdfFile.getId(),
    fileName: fileName,
    viewUrl: driveViewUrl_(pdfFile.getId()),
    downloadUrl: driveDownloadUrl_(pdfFile.getId()),
    message: 'PDF rekap ' + tahunAjaran + ' semester ' + semester + ' berhasil dibuat.'
  };
}
