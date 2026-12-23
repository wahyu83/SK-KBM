/**
 * Penugasan mengajar, beban kerja, dashboard, dan portal guru.
 */

function buildGuruMap_() {
  var map = {};
  readTable_('Guru').forEach(function (row) {
    var guru = normalizeGuru_(row);
    if (guru.guru_id) map[guru.guru_id.toUpperCase()] = guru;
  });
  return map;
}

function normalizePenugasan_(row, guruMap) {
  var guruId = trimmed_(row.guru_id).toUpperCase();
  var guru = guruMap ? guruMap[guruId] : null;
  return {
    id: trimmed_(row.id),
    guru_id: guruId,
    nama_guru: guru ? guru.nama : (trimmed_(row.nama_guru) || 'Guru tidak ditemukan'),
    mapel: trimmed_(row.mapel),
    kelas: trimmed_(row.kelas),
    jp: numOr0_(row.jp),
    tugas_tambahan: trimmed_(row.tugas_tambahan),
    tahun_ajaran: trimmed_(row.tahun_ajaran),
    semester: normalizeSemester_(row.semester),
    catatan: trimmed_(row.catatan),
    _row: row._row
  };
}

function buildPenugasanOptions_() {
  var gurus = readTable_('Guru')
    .map(normalizeGuru_)
    .filter(function (guru) { return guru.aktif; })
    .map(function (guru) {
      return { guru_id: guru.guru_id, nama: guru.nama, nip: guru.nip, max_jam: guru.max_jam };
    })
    .sort(function (a, b) { return a.nama.localeCompare(b.nama, 'id'); });

  var activePeriod = getActivePeriod_();
  var years = {};
  years[activePeriod.tahunAjaran] = true;
  var mapelSet = {};
  var kelasSet = {};
  getReferensiNames_('mapel').forEach(function (nama) { mapelSet[nama] = true; });
  getReferensiNames_('kelas').forEach(function (nama) { kelasSet[nama] = true; });
  readTable_('Penugasan').forEach(function (row) {
    var ta = trimmed_(row.tahun_ajaran);
    if (ta) years[ta] = true;
    var mapel = trimmed_(row.mapel);
    if (mapel) mapelSet[mapel] = true;
    var kelas = trimmed_(row.kelas);
    if (kelas) kelasSet[kelas] = true;
  });

  var tahunAjaran = Object.keys(years).sort().reverse();

  return {
    guru: gurus,
    tahunAjaran: tahunAjaran,
    defaultTahunAjaran: activePeriod.tahunAjaran,
    defaultSemester: activePeriod.semester,
    semester: ['1', '2'],
    mapel: Object.keys(mapelSet).sort(function (a, b) { return a.localeCompare(b, 'id'); }),
    kelas: Object.keys(kelasSet).sort(function (a, b) { return a.localeCompare(b, 'id'); })
  };
}

function readPenugasanRows_(tahunAjaran, semester) {
  var guruMap = buildGuruMap_();
  var ta = trimmed_(tahunAjaran);
  var sem = normalizeSemester_(semester);

  return readTable_('Penugasan')
    .map(function (row) { return normalizePenugasan_(row, guruMap); })
    .filter(function (row) {
      if (ta && row.tahun_ajaran !== ta) return false;
      if (sem && row.semester !== sem) return false;
      return true;
    })
    .sort(function (a, b) {
      var byName = a.nama_guru.localeCompare(b.nama_guru, 'id');
      if (byName !== 0) return byName;
      var byClass = a.kelas.localeCompare(b.kelas, 'id');
      if (byClass !== 0) return byClass;
      return a.mapel.localeCompare(b.mapel, 'id');
    });
}

function listPenugasan_(filter) {
  requireRole_(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH']);
  filter = filter || {};
  var rows = readPenugasanRows_(filter.tahunAjaran, filter.semester);
  var query = trimmed_(filter.query).toLowerCase();
  if (query) {
    rows = rows.filter(function (row) {
      return [row.nama_guru, row.guru_id, row.mapel, row.kelas, row.tugas_tambahan, row.catatan]
        .join(' ').toLowerCase().indexOf(query) !== -1;
    });
  }
  return rows;
}

function getPenugasanPageData(filter) {
  requireRole_(['ADMIN_KURIKULUM']);
  filter = filter || {};
  var options = buildPenugasanOptions_();
  var tahunAjaran = trimmed_(filter.tahunAjaran) || options.defaultTahunAjaran;
  var semester = trimmed_(filter.semester) ? normalizeSemester_(filter.semester) : options.defaultSemester;
  var rows = listPenugasan_({ tahunAjaran: tahunAjaran, semester: semester, query: filter.query });

  return {
    rows: rows,
    options: options,
    filter: { tahunAjaran: tahunAjaran, semester: semester, query: trimmed_(filter.query) },
    activePeriod: getActivePeriod_(),
    totals: {
      baris: rows.length,
      jp: rows.reduce(function (sum, row) { return sum + row.jp; }, 0)
    }
  };
}

/**
 * Payload: { id, mode, guru_id, mapel, kelas, jp, tugas_tambahan, tahun_ajaran, semester, catatan }
 */
function savePenugasan(payload) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  payload = payload || {};

  var mode = payload.mode === 'edit' ? 'edit' : 'create';
  var guruId = trimmed_(payload.guru_id).toUpperCase();
  var mapel = trimmed_(payload.mapel);
  var kelas = trimmed_(payload.kelas);
  var jp = Number(payload.jp);
  var tugasTambahan = trimmed_(payload.tugas_tambahan);
  var tahunAjaran = trimmed_(payload.tahun_ajaran);
  var semester = normalizeSemester_(payload.semester);
  var catatan = trimmed_(payload.catatan);

  if (!guruId) throw new Error('Pilih guru terlebih dahulu.');
  if (!mapel) throw new Error('Mata pelajaran wajib diisi.');
  if (!kelas) throw new Error('Kelas wajib diisi.');
  if (!isFinite(jp) || jp < 1 || jp > 40 || Math.floor(jp) !== jp) {
    throw new Error('Jumlah JP harus angka bulat 1 sampai 40.');
  }
  if (!/^\d{4}\/\d{4}$/.test(tahunAjaran)) {
    throw new Error('Tahun ajaran harus berformat 2026/2027.');
  }
  var yearParts = tahunAjaran.split('/');
  if (Number(yearParts[1]) !== Number(yearParts[0]) + 1) {
    throw new Error('Tahun ajaran tidak valid. Contoh yang benar: 2026/2027.');
  }

  var guruMap = buildGuruMap_();
  var guru = guruMap[guruId];
  if (!guru) throw new Error('Guru tidak ditemukan di Sheet Guru.');
  if (!guru.aktif) throw new Error('Guru tersebut sedang tidak aktif.');

  var record = {
    guru_id: guru.guru_id,
    nama_guru: guru.nama,
    mapel: mapel,
    kelas: kelas,
    jp: jp,
    tugas_tambahan: tugasTambahan,
    tahun_ajaran: tahunAjaran,
    semester: semester,
    catatan: catatan
  };

  ensureReferensiValue_('mapel', mapel);
  ensureReferensiValue_('kelas', kelas);

  var rows = readTable_('Penugasan');

  if (mode === 'create') {
    var id = nextIdFrom_('PG', rows.map(function (row) { return trimmed_(row.id); }), 4);
    record.id = id;
    appendRecord_('Penugasan', record);
    logAktivitas_(session.email, 'TAMBAH_PENUGASAN', guru.nama + ' · ' + mapel + ' · ' + kelas + ' · ' + jp + ' JP');
    return { ok: true, message: 'Penugasan ditambahkan.', id: id };
  }

  var idTarget = trimmed_(payload.id);
  var existing = null;
  rows.forEach(function (row) {
    if (trimmed_(row.id) === idTarget) existing = row;
  });
  if (!existing) throw new Error('Baris penugasan tidak ditemukan.');

  updateRecord_('Penugasan', existing._row, record);
  logAktivitas_(session.email, 'UBAH_PENUGASAN', guru.nama + ' · ' + mapel + ' · ' + kelas + ' · ' + jp + ' JP');
  return { ok: true, message: 'Penugasan diperbarui.', id: idTarget };
}

/**
 * Payload: { guru_id, mapel, kelas: [], jp, tugas_tambahan, tahun_ajaran, semester, catatan }
 */
function savePenugasanMassal(payload) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  payload = payload || {};

  var guruId = trimmed_(payload.guru_id).toUpperCase();
  var mapel = trimmed_(payload.mapel);
  var kelasList = [];
  if (Array.isArray(payload.kelas)) {
    payload.kelas.forEach(function (item) {
      var nama = trimmed_(item);
      if (nama && kelasList.indexOf(nama) === -1) kelasList.push(nama);
    });
  }
  var jp = Number(payload.jp);
  var tugasTambahan = trimmed_(payload.tugas_tambahan);
  var tahunAjaran = trimmed_(payload.tahun_ajaran);
  var semester = normalizeSemester_(payload.semester);
  var catatan = trimmed_(payload.catatan);

  if (!guruId) throw new Error('Pilih guru terlebih dahulu.');
  if (!mapel) throw new Error('Mata pelajaran wajib diisi.');
  if (!kelasList.length) throw new Error('Pilih minimal satu kelas.');
  if (!isFinite(jp) || jp < 1 || jp > 40 || Math.floor(jp) !== jp) {
    throw new Error('Jumlah JP harus angka bulat 1 sampai 40.');
  }
  if (!/^\d{4}\/\d{4}$/.test(tahunAjaran)) {
    throw new Error('Tahun ajaran harus berformat 2026/2027.');
  }
  var yearParts = tahunAjaran.split('/');
  if (Number(yearParts[1]) !== Number(yearParts[0]) + 1) {
    throw new Error('Tahun ajaran tidak valid. Contoh yang benar: 2026/2027.');
  }

  var guruMap = buildGuruMap_();
  var guru = guruMap[guruId];
  if (!guru) throw new Error('Guru tidak ditemukan di Sheet Guru.');
  if (!guru.aktif) throw new Error('Guru tersebut sedang tidak aktif.');

  ensureReferensiValue_('mapel', mapel);
  kelasList.forEach(function (kelas) {
    ensureReferensiValue_('kelas', kelas);
  });

  var rows = readTable_('Penugasan');
  var ids = rows.map(function (row) { return trimmed_(row.id); });
  var createdIds = [];

  kelasList.forEach(function (kelas) {
    var id = nextIdFrom_('PG', ids, 4);
    ids.push(id);
    appendRecord_('Penugasan', {
      id: id,
      guru_id: guru.guru_id,
      nama_guru: guru.nama,
      mapel: mapel,
      kelas: kelas,
      jp: jp,
      tugas_tambahan: tugasTambahan,
      tahun_ajaran: tahunAjaran,
      semester: semester,
      catatan: catatan
    });
    createdIds.push(id);
  });

  logAktivitas_(session.email, 'TAMBAH_PENUGASAN_MASSAL', guru.nama + ' · ' + mapel + ' · ' + kelasList.join(', ') + ' · ' + jp + ' JP');
  return {
    ok: true,
    message: kelasList.length + ' penugasan ditambahkan.',
    count: kelasList.length,
    ids: createdIds
  };
}

function deletePenugasan(id) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  var target = trimmed_(id);
  if (!target) throw new Error('ID penugasan tidak valid.');

  var rows = readTable_('Penugasan');
  var existing = null;
  rows.forEach(function (row) {
    if (trimmed_(row.id) === target) existing = row;
  });
  if (!existing) throw new Error('Baris penugasan tidak ditemukan.');

  deleteRecord_('Penugasan', existing._row);
  logAktivitas_(session.email, 'HAPUS_PENUGASAN', trimmed_(existing.nama_guru) + ' · ' + trimmed_(existing.mapel) + ' · ' + trimmed_(existing.kelas));
  return { ok: true, message: 'Baris penugasan dihapus.' };
}

function deletePenugasanMassal(ids) {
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
  if (!list.length) throw new Error('Pilih minimal satu baris penugasan untuk dihapus.');

  var matched = [];
  readTable_('Penugasan').forEach(function (row) {
    if (targets[trimmed_(row.id)]) matched.push(row);
  });
  if (!matched.length) throw new Error('Baris penugasan yang dipilih tidak ditemukan.');

  var rowNumbers = matched.map(function (row) { return row._row; }).sort(function (a, b) { return b - a; });
  var sheet = getSheet_('Penugasan');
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
    return trimmed_(row.nama_guru) + ' · ' + trimmed_(row.mapel) + ' · ' + trimmed_(row.kelas);
  }).join('; ');
  logAktivitas_(session.email, 'HAPUS_PENUGASAN_MASSAL', deleted + ' baris: ' + detail);
  return { ok: true, message: deleted + ' penugasan dihapus.', count: deleted };
}

/* ------------------------------------------------------------------ */
/* Beban kerja                                                        */
/* ------------------------------------------------------------------ */

function buildBebanKerja_(tahunAjaran, semester) {
  var rows = readPenugasanRows_(tahunAjaran, semester);
  var aggregate = {};

  rows.forEach(function (row) {
    var key = row.guru_id;
    if (!aggregate[key]) {
      aggregate[key] = {
        guru_id: key,
        nama: row.nama_guru,
        baris: 0,
        jp_mengajar: 0,
        jp_tambahan: 0
      };
    }
    aggregate[key].baris += 1;
    aggregate[key].jp_mengajar += row.jp;
    aggregate[key].jp_tambahan += parseJpTambahan_(row.tugas_tambahan);
    aggregate[key].nama = row.nama_guru;
  });

  var guruMap = buildGuruMap_();
  var result = [];

  Object.keys(aggregate).forEach(function (key) {
    var item = aggregate[key];
    var guru = guruMap[key];
    if (guru && !guru.aktif) return;
    var total = item.jp_mengajar + item.jp_tambahan;
    result.push({
      guru_id: item.guru_id,
      nama: item.nama,
      nip: guru ? guru.nip : '',
      max_jam: guru ? guru.max_jam : 24,
      baris: item.baris,
      jp_mengajar: item.jp_mengajar,
      jp_tambahan: item.jp_tambahan,
      total_jp: total,
      status: total >= 24 ? 'green' : (total >= 18 ? 'amber' : 'red')
    });
  });

  result.sort(function (a, b) {
    if (b.total_jp !== a.total_jp) return b.total_jp - a.total_jp;
    return a.nama.localeCompare(b.nama, 'id');
  });

  return result;
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                          */
/* ------------------------------------------------------------------ */

function getDashboardData(filter) {
  var session = requireRole_(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH']);
  filter = filter || {};

  var options = buildPenugasanOptions_();
  var tahunAjaran = trimmed_(filter.tahunAjaran) || options.defaultTahunAjaran;
  var semester = trimmed_(filter.semester) ? normalizeSemester_(filter.semester) : options.defaultSemester;
  var rows = readPenugasanRows_(tahunAjaran, semester);
  var beban = buildBebanKerja_(tahunAjaran, semester);

  var totalJp = rows.reduce(function (sum, row) { return sum + row.jp; }, 0);
  var totalTambahan = rows.reduce(function (sum, row) { return sum + parseJpTambahan_(row.tugas_tambahan); }, 0);
  var guruMengajar = beban.length;
  var activeGuru = readTable_('Guru').map(normalizeGuru_).filter(function (guru) { return guru.aktif; });

  var arsipPeriod = readTable_('ArsipDSO').filter(function (row) {
    return trimmed_(row.tahun_ajaran) === tahunAjaran && normalizeSemester_(row.semester) === semester;
  });
  var skCounts = { draft: 0, approved: 0, signed: 0 };
  arsipPeriod.forEach(function (row) {
    var status = trimmed_(row.status).toUpperCase();
    if (status === 'DRAFT') skCounts.draft += 1;
    if (status === 'APPROVED') skCounts.approved += 1;
    if (status === 'SIGNED') skCounts.signed += 1;
  });

  return {
    period: { tahunAjaran: tahunAjaran, semester: semester },
    activePeriod: getActivePeriod_(),
    options: options,
    summary: {
      guruAktif: activeGuru.length,
      guruMengajar: guruMengajar,
      barisPenugasan: rows.length,
      totalJp: totalJp,
      totalTambahan: totalTambahan,
      totalEfektif: totalJp + totalTambahan,
      rataJp: guruMengajar ? Math.round(((totalJp + totalTambahan) / guruMengajar) * 10) / 10 : 0,
      sk: skCounts
    },
    beban: beban,
    activity: readRecentLogs_(8),
    setup: getSetupStatus_(),
    generatedAt: new Date().toISOString(),
    role: session.role
  };
}

/* ------------------------------------------------------------------ */
/* Portal Guru                                                        */
/* ------------------------------------------------------------------ */

function buildGuruPeriods_(guruId) {
  var periods = {};
  readTable_('Penugasan').forEach(function (row) {
    if (trimmed_(row.guru_id).toUpperCase() !== guruId) return;
    var ta = trimmed_(row.tahun_ajaran);
    var sem = normalizeSemester_(row.semester);
    if (!ta) return;
    periods[ta + '|' + sem] = { tahunAjaran: ta, semester: sem };
  });

  return Object.keys(periods).map(function (key) {
    return periods[key];
  }).sort(function (a, b) {
    if (a.tahunAjaran !== b.tahunAjaran) return a.tahunAjaran < b.tahunAjaran ? 1 : -1;
    return Number(b.semester) - Number(a.semester);
  });
}

function getPortalData(filter) {
  var session = requireRole_(['GURU']);
  filter = filter || {};

  var guruId = trimmed_(session.guruId).toUpperCase();
  if (!guruId) {
    return {
      linked: false,
      message: 'Akun Anda belum ditautkan ke data guru. Hubungi Admin Kurikulum untuk mengisi kolom guru_id pada Sheet Users.',
      profile: { nama: session.nama, email: session.email }
    };
  }

  var guruMap = buildGuruMap_();
  var guru = guruMap[guruId];
  if (!guru) {
    return {
      linked: false,
      message: 'Data guru dengan ID ' + guruId + ' tidak ditemukan. Hubungi Admin Kurikulum.',
      profile: { nama: session.nama, email: session.email }
    };
  }

  var periods = buildGuruPeriods_(guruId);
  var active = null;
  if (trimmed_(filter.tahunAjaran)) {
    var wantedTa = trimmed_(filter.tahunAjaran);
    var wantedSem = normalizeSemester_(filter.semester);
    active = { tahunAjaran: wantedTa, semester: wantedSem };
  } else {
    var activePeriod = getActivePeriod_();
    var hasActivePeriod = periods.some(function (period) {
      return period.tahunAjaran === activePeriod.tahunAjaran && period.semester === activePeriod.semester;
    });
    if (hasActivePeriod) {
      active = activePeriod;
    } else if (periods.length) {
      active = periods[0];
    } else {
      active = activePeriod;
    }
  }

  var assignments = readPenugasanRows_(active.tahunAjaran, active.semester).filter(function (row) {
    return row.guru_id === guruId;
  });

  var jpMengajar = assignments.reduce(function (sum, row) { return sum + row.jp; }, 0);
  var jpTambahan = assignments.reduce(function (sum, row) { return sum + parseJpTambahan_(row.tugas_tambahan); }, 0);
  var total = jpMengajar + jpTambahan;

  var skList = readTable_('ArsipDSO').filter(function (row) {
    return trimmed_(row.tahun_ajaran) === active.tahunAjaran &&
      normalizeSemester_(row.semester) === active.semester &&
      trimmed_(row.status).toUpperCase() === 'SIGNED' &&
      trimmed_(row.signed_file_id);
  }).map(function (row) {
    return {
      id: trimmed_(row.id),
      jenis: trimmed_(row.jenis),
      nomor_sk: trimmed_(row.nomor_sk),
      tanggal_sk: toDateIso_(row.tanggal_sk),
      signed_file_id: trimmed_(row.signed_file_id),
      viewUrl: driveViewUrl_(trimmed_(row.signed_file_id)),
      downloadUrl: driveDownloadUrl_(trimmed_(row.signed_file_id))
    };
  });

  return {
    linked: true,
    profile: {
      nama: guru.nama,
      nip: guru.nip,
      guru_id: guru.guru_id,
      max_jam: guru.max_jam,
      email: session.email
    },
    periods: periods,
    activePeriod: active,
    assignments: assignments,
    totals: {
      baris: assignments.length,
      jp_mengajar: jpMengajar,
      jp_tambahan: jpTambahan,
      total_jp: total,
      status: total >= 24 ? 'green' : (total >= 18 ? 'amber' : 'red')
    },
    sk: skList
  };
}
