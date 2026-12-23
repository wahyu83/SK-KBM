/**
 * Penugasan mengajar, beban kerja, dashboard, dan portal guru.
 */

function buildGuruMap() {
  var map = {};
  readTable('Guru').forEach(function (row) {
    var guru = normalizeGuru(row);
    if (guru.guru_id) map[guru.guru_id.toUpperCase()] = guru;
  });
  return map;
}

function normalizePenugasan(row, guruMap) {
  var guruId = trimmed(row.guru_id).toUpperCase();
  var guru = guruMap ? guruMap[guruId] : null;
  return {
    id: trimmed(row.id),
    guru_id: guruId,
    nama_guru: guru ? guru.nama : (trimmed(row.nama_guru) || 'Guru tidak ditemukan'),
    mapel: trimmed(row.mapel),
    kelas: trimmed(row.kelas),
    jp: numOr0(row.jp),
    tugas_tambahan: trimmed(row.tugas_tambahan),
    tahun_ajaran: trimmed(row.tahun_ajaran),
    semester: normalizeSemester(row.semester),
    catatan: trimmed(row.catatan),
    _row: row._row
  };
}

function buildPenugasanOptions() {
  var gurus = readTable('Guru')
    .map(normalizeGuru)
    .filter(function (guru) { return guru.aktif; })
    .map(function (guru) {
      return { guru_id: guru.guru_id, nama: guru.nama, nip: guru.nip, max_jam: guru.max_jam };
    })
    .sort(function (a, b) { return a.nama.localeCompare(b.nama, 'id'); });

  var activePeriod = getActivePeriod();
  var years = {};
  years[activePeriod.tahunAjaran] = true;
  var mapelSet = {};
  var kelasSet = {};
  getReferensiNames('mapel').forEach(function (nama) { mapelSet[nama] = true; });
  getReferensiNames('kelas').forEach(function (nama) { kelasSet[nama] = true; });
  readTable('Penugasan').forEach(function (row) {
    var ta = trimmed(row.tahun_ajaran);
    if (ta) years[ta] = true;
    var mapel = trimmed(row.mapel);
    if (mapel) mapelSet[mapel] = true;
    var kelas = trimmed(row.kelas);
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

function readPenugasanRows(tahunAjaran, semester) {
  var guruMap = buildGuruMap();
  var ta = trimmed(tahunAjaran);
  var sem = normalizeSemester(semester);

  return readTable('Penugasan')
    .map(function (row) { return normalizePenugasan(row, guruMap); })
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

function listPenugasan(filter) {
  requireRole(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH']);
  filter = filter || {};
  var rows = readPenugasanRows(filter.tahunAjaran, filter.semester);
  var query = trimmed(filter.query).toLowerCase();
  if (query) {
    rows = rows.filter(function (row) {
      return [row.nama_guru, row.guru_id, row.mapel, row.kelas, row.tugas_tambahan, row.catatan]
        .join(' ').toLowerCase().indexOf(query) !== -1;
    });
  }
  return rows;
}

function getPenugasanPageData(filter) {
  requireRole(['ADMIN_KURIKULUM']);
  filter = filter || {};
  var options = buildPenugasanOptions();
  var tahunAjaran = trimmed(filter.tahunAjaran) || options.defaultTahunAjaran;
  var semester = trimmed(filter.semester) ? normalizeSemester(filter.semester) : options.defaultSemester;
  var rows = listPenugasan({ tahunAjaran: tahunAjaran, semester: semester, query: filter.query });

  return {
    rows: rows,
    options: options,
    filter: { tahunAjaran: tahunAjaran, semester: semester, query: trimmed(filter.query) },
    activePeriod: getActivePeriod(),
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
  var session = requireRole(['ADMIN_KURIKULUM']);
  payload = payload || {};

  var mode = payload.mode === 'edit' ? 'edit' : 'create';
  var guruId = trimmed(payload.guru_id).toUpperCase();
  var mapel = trimmed(payload.mapel);
  var kelas = trimmed(payload.kelas);
  var jp = Number(payload.jp);
  var tugasTambahan = trimmed(payload.tugas_tambahan);
  var tahunAjaran = trimmed(payload.tahun_ajaran);
  var semester = normalizeSemester(payload.semester);
  var catatan = trimmed(payload.catatan);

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

  var guruMap = buildGuruMap();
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

  ensureReferensiValue('mapel', mapel);
  ensureReferensiValue('kelas', kelas);

  var rows = readTable('Penugasan');

  if (mode === 'create') {
    var id = nextIdFrom('PG', rows.map(function (row) { return trimmed(row.id); }), 4);
    record.id = id;
    appendRecord('Penugasan', record);
    logAktivitas(session.email, 'TAMBAH_PENUGASAN', guru.nama + ' · ' + mapel + ' · ' + kelas + ' · ' + jp + ' JP');
    return { ok: true, message: 'Penugasan ditambahkan.', id: id };
  }

  var idTarget = trimmed(payload.id);
  var existing = null;
  rows.forEach(function (row) {
    if (trimmed(row.id) === idTarget) existing = row;
  });
  if (!existing) throw new Error('Baris penugasan tidak ditemukan.');

  updateRecord('Penugasan', existing._row, record);
  logAktivitas(session.email, 'UBAH_PENUGASAN', guru.nama + ' · ' + mapel + ' · ' + kelas + ' · ' + jp + ' JP');
  return { ok: true, message: 'Penugasan diperbarui.', id: idTarget };
}

/**
 * Payload: { guru_id, mapel, kelas: [], jp, tugas_tambahan, tahun_ajaran, semester, catatan }
 */
function savePenugasanMassal(payload) {
  var session = requireRole(['ADMIN_KURIKULUM']);
  payload = payload || {};

  var guruId = trimmed(payload.guru_id).toUpperCase();
  var mapel = trimmed(payload.mapel);
  var kelasList = [];
  if (Array.isArray(payload.kelas)) {
    payload.kelas.forEach(function (item) {
      var nama = trimmed(item);
      if (nama && kelasList.indexOf(nama) === -1) kelasList.push(nama);
    });
  }
  var jp = Number(payload.jp);
  var tugasTambahan = trimmed(payload.tugas_tambahan);
  var tahunAjaran = trimmed(payload.tahun_ajaran);
  var semester = normalizeSemester(payload.semester);
  var catatan = trimmed(payload.catatan);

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

  var guruMap = buildGuruMap();
  var guru = guruMap[guruId];
  if (!guru) throw new Error('Guru tidak ditemukan di Sheet Guru.');
  if (!guru.aktif) throw new Error('Guru tersebut sedang tidak aktif.');

  ensureReferensiValue('mapel', mapel);
  kelasList.forEach(function (kelas) {
    ensureReferensiValue('kelas', kelas);
  });

  var rows = readTable('Penugasan');
  var ids = rows.map(function (row) { return trimmed(row.id); });
  var createdIds = [];

  kelasList.forEach(function (kelas) {
    var id = nextIdFrom('PG', ids, 4);
    ids.push(id);
    appendRecord('Penugasan', {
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

  logAktivitas(session.email, 'TAMBAH_PENUGASAN_MASSAL', guru.nama + ' · ' + mapel + ' · ' + kelasList.join(', ') + ' · ' + jp + ' JP');
  return {
    ok: true,
    message: kelasList.length + ' penugasan ditambahkan.',
    count: kelasList.length,
    ids: createdIds
  };
}

function deletePenugasan(id) {
  var session = requireRole(['ADMIN_KURIKULUM']);
  var target = trimmed(id);
  if (!target) throw new Error('ID penugasan tidak valid.');

  var rows = readTable('Penugasan');
  var existing = null;
  rows.forEach(function (row) {
    if (trimmed(row.id) === target) existing = row;
  });
  if (!existing) throw new Error('Baris penugasan tidak ditemukan.');

  deleteRecord('Penugasan', existing._row);
  logAktivitas(session.email, 'HAPUS_PENUGASAN', trimmed(existing.nama_guru) + ' · ' + trimmed(existing.mapel) + ' · ' + trimmed(existing.kelas));
  return { ok: true, message: 'Baris penugasan dihapus.' };
}

function deletePenugasanMassal(ids) {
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
  if (!list.length) throw new Error('Pilih minimal satu baris penugasan untuk dihapus.');

  var matched = [];
  readTable('Penugasan').forEach(function (row) {
    if (targets[trimmed(row.id)]) matched.push(row);
  });
  if (!matched.length) throw new Error('Baris penugasan yang dipilih tidak ditemukan.');

  var rowNumbers = matched.map(function (row) { return row._row; }).sort(function (a, b) { return b - a; });
  var sheet = getSheet('Penugasan');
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
    return trimmed(row.nama_guru) + ' · ' + trimmed(row.mapel) + ' · ' + trimmed(row.kelas);
  }).join('; ');
  logAktivitas(session.email, 'HAPUS_PENUGASAN_MASSAL', deleted + ' baris: ' + detail);
  return { ok: true, message: deleted + ' penugasan dihapus.', count: deleted };
}

/* ------------------------------------------------------------------ */
/* Beban kerja                                                        */
/* ------------------------------------------------------------------ */

function buildBebanKerja(tahunAjaran, semester) {
  var rows = readPenugasanRows(tahunAjaran, semester);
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
    aggregate[key].jp_tambahan += parseJpTambahan(row.tugas_tambahan);
    aggregate[key].nama = row.nama_guru;
  });

  var guruMap = buildGuruMap();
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
  var session = requireRole(['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH']);
  filter = filter || {};

  var options = buildPenugasanOptions();
  var tahunAjaran = trimmed(filter.tahunAjaran) || options.defaultTahunAjaran;
  var semester = trimmed(filter.semester) ? normalizeSemester(filter.semester) : options.defaultSemester;
  var rows = readPenugasanRows(tahunAjaran, semester);
  var beban = buildBebanKerja(tahunAjaran, semester);

  var totalJp = rows.reduce(function (sum, row) { return sum + row.jp; }, 0);
  var totalTambahan = rows.reduce(function (sum, row) { return sum + parseJpTambahan(row.tugas_tambahan); }, 0);
  var guruMengajar = beban.length;
  var activeGuru = readTable('Guru').map(normalizeGuru).filter(function (guru) { return guru.aktif; });

  var arsipPeriod = readTable('ArsipDSO').filter(function (row) {
    return trimmed(row.tahun_ajaran) === tahunAjaran && normalizeSemester(row.semester) === semester;
  });
  var skCounts = { draft: 0, approved: 0, signed: 0 };
  arsipPeriod.forEach(function (row) {
    var status = trimmed(row.status).toUpperCase();
    if (status === 'DRAFT') skCounts.draft += 1;
    if (status === 'APPROVED') skCounts.approved += 1;
    if (status === 'SIGNED') skCounts.signed += 1;
  });

  return {
    period: { tahunAjaran: tahunAjaran, semester: semester },
    activePeriod: getActivePeriod(),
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
    activity: readRecentLogs(8),
    setup: getSetupStatus(),
    generatedAt: new Date().toISOString(),
    role: session.role
  };
}

/* ------------------------------------------------------------------ */
/* Portal Guru                                                        */
/* ------------------------------------------------------------------ */

function buildGuruPeriods(guruId) {
  var periods = {};
  readTable('Penugasan').forEach(function (row) {
    if (trimmed(row.guru_id).toUpperCase() !== guruId) return;
    var ta = trimmed(row.tahun_ajaran);
    var sem = normalizeSemester(row.semester);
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
  var session = requireRole(['GURU']);
  filter = filter || {};

  var guruId = trimmed(session.guruId).toUpperCase();
  if (!guruId) {
    return {
      linked: false,
      message: 'Akun Anda belum ditautkan ke data guru. Hubungi Admin Kurikulum untuk mengisi kolom guru_id pada Sheet Users.',
      profile: { nama: session.nama, email: session.email }
    };
  }

  var guruMap = buildGuruMap();
  var guru = guruMap[guruId];
  if (!guru) {
    return {
      linked: false,
      message: 'Data guru dengan ID ' + guruId + ' tidak ditemukan. Hubungi Admin Kurikulum.',
      profile: { nama: session.nama, email: session.email }
    };
  }

  var periods = buildGuruPeriods(guruId);
  var active = null;
  if (trimmed(filter.tahunAjaran)) {
    var wantedTa = trimmed(filter.tahunAjaran);
    var wantedSem = normalizeSemester(filter.semester);
    active = { tahunAjaran: wantedTa, semester: wantedSem };
  } else {
    var activePeriod = getActivePeriod();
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

  var assignments = readPenugasanRows(active.tahunAjaran, active.semester).filter(function (row) {
    return row.guru_id === guruId;
  });

  var jpMengajar = assignments.reduce(function (sum, row) { return sum + row.jp; }, 0);
  var jpTambahan = assignments.reduce(function (sum, row) { return sum + parseJpTambahan(row.tugas_tambahan); }, 0);
  var total = jpMengajar + jpTambahan;

  var skList = readTable('ArsipDSO').filter(function (row) {
    return trimmed(row.tahun_ajaran) === active.tahunAjaran &&
      normalizeSemester(row.semester) === active.semester &&
      trimmed(row.status).toUpperCase() === 'SIGNED' &&
      trimmed(row.signed_file_id);
  }).map(function (row) {
    return {
      id: trimmed(row.id),
      jenis: trimmed(row.jenis),
      nomor_sk: trimmed(row.nomor_sk),
      tanggal_sk: toDateIso(row.tanggal_sk),
      signed_file_id: trimmed(row.signed_file_id),
      viewUrl: driveViewUrl(trimmed(row.signed_file_id)),
      downloadUrl: driveDownloadUrl(trimmed(row.signed_file_id))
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
