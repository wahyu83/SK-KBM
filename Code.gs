/**
 * SK-KBM SMK (Sheets Edition)
 * Router Web App dan helper spreadsheet bersama.
 */

var ROLE_LABELS = {
  ADMIN_KURIKULUM: 'Admin Kurikulum',
  KEPALA_SEKOLAH: 'Kepala Sekolah',
  GURU: 'Guru',
  TATA_USAHA: 'Tata Usaha'
};

var ALL_ROLES = ['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH', 'TATA_USAHA', 'GURU'];

var PAGE_CONFIG = {
  dashboard: { file: 'Dashboard', title: 'Dashboard', roles: ['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH'] },
  rekap: { file: 'Rekap', title: 'Rekap KBM', roles: ['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH'] },
  guru: { file: 'Guru', title: 'Data Guru', roles: ['ADMIN_KURIKULUM'] },
  kelasmapel: { file: 'KelasMapel', title: 'Kelas & Mapel', roles: ['ADMIN_KURIKULUM'] },
  penugasan: { file: 'Penugasan', title: 'Data Penugasan', roles: ['ADMIN_KURIKULUM'] },
  cetak: { file: 'CetakSK', title: 'Cetak SK', roles: ['ADMIN_KURIKULUM'] },
  arsip: { file: 'ArsipDSO', title: 'Arsip DSO', roles: ['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH', 'TATA_USAHA'] },
  upload: { file: 'UploadSK', title: 'Upload SK', roles: ['ADMIN_KURIKULUM', 'TATA_USAHA'] },
  pengaturan: { file: 'Pengaturan', title: 'Pengaturan', roles: ['ADMIN_KURIKULUM'] },
  password: { file: 'UbahPassword', title: 'Ubah Password', roles: ALL_ROLES },
  portal: { file: 'PortalGuru', title: 'Portal Guru', roles: ['GURU'] }
};

var NAV_ITEMS = [
  { page: 'dashboard', label: 'Dashboard', icon: 'dashboard', group: 'main', roles: ['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH'] },
  { page: 'rekap', label: 'Rekap', icon: 'chart', group: 'main', roles: ['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH'] },
  { page: 'guru', label: 'Data Guru', icon: 'users', group: 'main', roles: ['ADMIN_KURIKULUM'] },
  { page: 'kelasmapel', label: 'Kelas & Mapel', icon: 'book', group: 'main', roles: ['ADMIN_KURIKULUM'] },
  { page: 'penugasan', label: 'Penugasan', icon: 'list', group: 'main', roles: ['ADMIN_KURIKULUM'] },
  { page: 'cetak', label: 'Cetak SK', icon: 'printer', group: 'main', roles: ['ADMIN_KURIKULUM'] },
  { page: 'arsip', label: 'Arsip DSO', icon: 'folder', group: 'main', roles: ['ADMIN_KURIKULUM', 'KEPALA_SEKOLAH', 'TATA_USAHA'] },
  { page: 'upload', label: 'Upload SK', icon: 'upload', group: 'main', roles: ['ADMIN_KURIKULUM', 'TATA_USAHA'] },
  { page: 'portal', label: 'Portal Guru', icon: 'user', group: 'main', roles: ['GURU'] },
  { page: 'pengaturan', label: 'Pengaturan', icon: 'settings', group: 'main', roles: ['ADMIN_KURIKULUM'] },
  { page: 'password', label: 'Ubah Password', icon: 'key', group: 'akun', roles: ALL_ROLES }
];

var SHEET_SCHEMA = {
  Users: ['email', 'nama', 'password', 'role', 'guru_id', 'aktif', 'updated_at'],
  Guru: ['guru_id', 'nip', 'nama', 'jabatan', 'pangkat_golongan', 'max_jam', 'aktif'],
  Kelas: ['nama'],
  Mapel: ['nama'],
  Penugasan: ['id', 'guru_id', 'nama_guru', 'mapel', 'kelas', 'jp', 'tugas_tambahan', 'tahun_ajaran', 'semester', 'catatan'],
  ArsipDSO: ['id', 'tahun_ajaran', 'semester', 'jenis', 'nomor_sk', 'tanggal_sk', 'status', 'file_id', 'signed_file_id', 'uploaded_by', 'uploaded_at', 'catatan'],
  Pengaturan: ['key', 'value'],
  Log: ['waktu', 'email', 'aksi', 'detail']
};

var DEFAULT_SETTINGS = {
  NAMA_SEKOLAH: 'SMK Negeri 1 Contoh',
  NIP_KEPSEK: '',
  NAMA_KEPSEK: '',
  TEMPLATE_DOCS_ID: '',
  FOLDER_OUTPUT_ID: '',
  FOLDER_ARSIP_ID: '',
  HASH_MODE: 'TRUE',
  PASSWORD_DEFAULT: 'admin123',
  PASSWORD_SALT: 'sk-kbm-smk',
  TAHUN_AJARAN_AKTIF: '',
  SEMESTER_AKTIF: '1'
};

var JENIS_SK = ['SK_KBM', 'SK_TUGAS_TAMBAHAN', 'LAINNYA'];
var STATUS_ARSIP = ['DRAFT', 'APPROVED', 'SIGNED'];
var BULAN_ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
var BULAN_INDONESIA = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

var __settingsCache = null;

/* ------------------------------------------------------------------ */
/* Router                                                             */
/* ------------------------------------------------------------------ */

function doGet(e) {
  var params = (e && e.parameter) || {};
  var page = String(params.page || '').trim().toLowerCase();
  var token = trimmed_(params.token || '');
  var session = getSession_(token);
  __activeToken = session ? token : '';

  if (page === 'login') {
    if (session) {
      var home = getHomePage_(session.role);
      return renderPage_(PAGE_CONFIG[home].file, templateData_(session, home));
    }
    return renderPage_('Index', templateData_(null, 'login'));
  }

  if (!session) {
    return renderPage_('Index', templateData_(null, 'login'));
  }

  if (!page) page = getHomePage_(session.role);

  var cfg = PAGE_CONFIG[page];
  if (!cfg) {
    return renderPage_('Denied', templateData_(session, 'denied', {
      title: 'Halaman tidak ditemukan',
      heading: 'Halaman tidak ditemukan',
      message: 'Alamat yang Anda buka tidak tersedia. Gunakan menu di samping untuk melanjutkan.',
      homePage: getHomePage_(session.role)
    }));
  }

  if (cfg.roles.indexOf(session.role) === -1) {
    return renderPage_('Denied', templateData_(session, 'denied', {
      title: 'Akses ditolak',
      heading: 'Akses ditolak',
      message: 'Peran Anda (' + roleLabel_(session.role) + ') tidak memiliki akses ke halaman ini.',
      homePage: getHomePage_(session.role)
    }));
  }

  return renderPage_(cfg.file, templateData_(session, page));
}

function renderPage_(file, data) {
  var t = HtmlService.createTemplateFromFile(file);
  Object.keys(data).forEach(function (key) {
    t[key] = data[key];
  });
  return t.evaluate()
    .setTitle((data.title ? data.title + ' · ' : '') + 'SK-KBM SMK')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function templateData_(session, page, extra) {
  var base = {
    session: session,
    page: page,
    title: page === 'login' ? 'Masuk' : (PAGE_CONFIG[page] ? PAGE_CONFIG[page].title : 'SK-KBM SMK'),
    schoolName: getSetting_('NAMA_SEKOLAH') || 'SMK',
    appUrlBase: getAppUrl_(),
    homePage: session ? getHomePage_(session.role) : 'login'
  };
  return Object.assign(base, extra || {});
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function getHomePage_(role) {
  if (role === 'GURU') return 'portal';
  if (role === 'TATA_USAHA') return 'arsip';
  return 'dashboard';
}

function getAppUrl_() {
  try {
    return ScriptApp.getService().getUrl() || '';
  } catch (err) {
    return '';
  }
}

function pageUrl(page, token) {
  var base = getAppUrl_();
  var activeToken = trimmed_(token === undefined ? __activeToken : token);
  var url = base ? base + '?page=' + encodeURIComponent(page) : '?page=' + encodeURIComponent(page);
  if (activeToken) url += '&token=' + encodeURIComponent(activeToken);
  return url;
}

function dispatch(fnName, args, token) {
  __activeToken = trimmed_(token);
  var name = trimmed_(fnName);
  var registry = getApiRegistry_();
  if (!Object.prototype.hasOwnProperty.call(registry, name)) {
    throw new Error('Fungsi tidak dikenal: ' + name);
  }
  return registry[name].apply(null, args || []);
}

function dispatchForm(fnName, form, token) {
  __activeToken = trimmed_(token);
  var name = trimmed_(fnName);
  if (name !== 'uploadSignedSK') {
    throw new Error('Fungsi form tidak dikenal: ' + name);
  }
  return uploadSignedSK(form);
}

function getApiRegistry_() {
  return {
    login: login,
    resumeSession: resumeSession,
    logout: logout,
    getPasswordPageData: getPasswordPageData,
    ubahPassword: ubahPassword,
    getDashboardData: getDashboardData,
    setActivePeriod: setActivePeriod,
    getPengaturanPageData: getPengaturanPageData,
    savePengaturan: savePengaturan,
    getGuruPageData: getGuruPageData,
    saveGuru: saveGuru,
    deleteGuru: deleteGuru,
    getKelasMapelPageData: getKelasMapelPageData,
    saveKelas: saveKelas,
    deleteKelas: deleteKelas,
    saveMapel: saveMapel,
    deleteMapel: deleteMapel,
    getPenugasanPageData: getPenugasanPageData,
    savePenugasan: savePenugasan,
    savePenugasanMassal: savePenugasanMassal,
    deletePenugasan: deletePenugasan,
    deletePenugasanMassal: deletePenugasanMassal,
    getPortalData: getPortalData,
    getSkPageData: getSkPageData,
    getSkPreview: getSkPreview,
    getNextNomorSK: getNextNomorSK,
    generateSK: generateSK,
    getArsipPageData: getArsipPageData,
    updateStatusArsip: updateStatusArsip,
    deleteArsipMassal: deleteArsipMassal,
    getRekapPageData: getRekapPageData,
    exportRekapPdf: exportRekapPdf,
    getUploadPageData: getUploadPageData,
    uploadSignedSK: uploadSignedSK
  };
}

function jsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/* ------------------------------------------------------------------ */
/* Shell markup                                                       */
/* ------------------------------------------------------------------ */

function sidebarHtml(session, page) {
  var mainItems = NAV_ITEMS.filter(function (item) {
    return item.group === 'main' && item.roles.indexOf(session.role) !== -1;
  });
  var accountItems = NAV_ITEMS.filter(function (item) {
    return item.group === 'akun' && item.roles.indexOf(session.role) !== -1;
  });

  function renderItem(item) {
    var active = item.page === page;
    return '<a class="nav-item' + (active ? ' is-active' : '') + '" href="' + escHtml_(pageUrl(item.page)) + '"' +
      (active ? ' aria-current="page"' : '') + '>' + navIcon_(item.icon) + '<span>' + escHtml_(item.label) + '</span></a>';
  }

  var html = '<aside class="sidebar" id="sidebar" aria-label="Navigasi utama">';
  html += '<div class="sidebar-brand">';
  html += '<span class="brand-mark" aria-hidden="true">SK</span>';
  html += '<span class="brand-text"><span class="brand-name">SK-KBM</span><span class="brand-sub">SMK</span></span>';
  html += '<button type="button" class="icon-btn sidebar-close" data-menu-close aria-label="Tutup menu">' + navIcon_('close') + '</button>';
  html += '</div>';
  html += '<nav class="nav" aria-label="Menu aplikasi">';
  html += '<span class="nav-label">Menu</span>';
  html += mainItems.map(renderItem).join('');
  if (accountItems.length) {
    html += '<div class="nav-sep" role="presentation"></div>';
    html += '<span class="nav-label">Akun</span>';
    html += accountItems.map(renderItem).join('');
  }
  html += '</nav>';
  html += '<div class="sidebar-foot">';
  html += '<span class="sidebar-school">' + escHtml_(getSetting_('NAMA_SEKOLAH') || 'SMK') + '</span>';
  html += '<span>Sistem SK KBM · v2.0</span>';
  html += '</div>';
  html += '</aside>';
  html += '<div class="sidebar-scrim" data-menu-close hidden></div>';
  return html;
}

function topbarHtml(session, page, title) {
  var initials = initialsOf_(session.nama);
  var html = '<header class="topbar">';
  html += '<button type="button" class="icon-btn menu-btn" data-menu-toggle aria-label="Buka menu" aria-controls="sidebar" aria-expanded="false">' + navIcon_('menu') + '</button>';
  html += '<div class="topbar-heading"><h1>' + escHtml_(title) + '</h1><p>' + escHtml_(getSetting_('NAMA_SEKOLAH') || 'SMK') + '</p></div>';
  html += '<div class="topbar-user">';
  html += '<span class="avatar" aria-hidden="true">' + escHtml_(initials) + '</span>';
  html += '<span class="user-meta"><strong>' + escHtml_(session.nama) + '</strong><span>' + escHtml_(roleLabel_(session.role)) + '</span></span>';
  html += '<button type="button" class="icon-btn" onclick="logoutApp()" aria-label="Keluar dari aplikasi" title="Keluar">' + navIcon_('logout') + '</button>';
  html += '</div></header>';
  return html;
}

function initialsOf_(name) {
  var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  var first = parts[0].charAt(0);
  var second = parts.length > 1 ? parts[1].charAt(0) : '';
  return (first + second).toUpperCase();
}

function navIcon_(name) {
  var paths = {
    dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3 21 2"/><path d="M16 7l3 3"/><path d="M19 4l2 2"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'
  };
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (paths[name] || paths.list) + '</svg>';
}

/* ------------------------------------------------------------------ */
/* Spreadsheet access                                                 */
/* ------------------------------------------------------------------ */

function getDb_() {
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  throw new Error('Spreadsheet database tidak ditemukan. Buka spreadsheet SK_KBM_Database lalu jalankan inisialisasi dari menu SK-KBM.');
}

function getSheet_(name) {
  var sheet = getDb_().getSheetByName(name);
  if (!sheet) {
    throw new Error('Sheet "' + name + '" belum ada. Jalankan "Inisialisasi Database" dari menu SK-KBM di spreadsheet.');
  }
  return sheet;
}

function ensureTable_(name) {
  var headers = SHEET_SCHEMA[name];
  if (!headers) throw new Error('Tabel "' + name + '" tidak dikenal.');
  var db = getDb_();
  var sheet = db.getSheetByName(name);
  if (!sheet) sheet = db.insertSheet(name);

  var current = sheet.getLastColumn() > 0
    ? getHeaders_(sheet).map(function (header) { return String(header || '').trim(); })
    : [];
  if (!current.some(function (header) { return !!header; })) current = [];

  var missing = headers.filter(function (header) { return current.indexOf(header) === -1; });
  if (!missing.length) return sheet;

  var startCol = current.length ? Math.max(sheet.getLastColumn(), 1) + 1 : 1;
  var toWrite = current.length ? missing : headers;
  sheet.getRange(1, startCol, 1, toWrite.length).setValues([toWrite]);
  var totalCols = Math.max(sheet.getLastColumn(), startCol + toWrite.length - 1);
  sheet.getRange(1, 1, 1, totalCols)
    .setFontWeight('bold')
    .setBackground('#FDE8D6')
    .setFontColor('#4B2F21');
  sheet.setFrozenRows(1);
  return sheet;
}

function getHeaders_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  return sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (header) {
    return String(header).trim();
  });
}

function readTable_(name) {
  var sheet = getSheet_(name);
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0].map(function (header) { return String(header).trim(); });
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var hasValue = row.some(function (cell) {
      return cell !== '' && cell !== null && cell !== undefined;
    });
    if (!hasValue) continue;
    var record = { _row: r + 1 };
    for (var c = 0; c < headers.length; c++) {
      if (headers[c]) record[headers[c]] = row[c];
    }
    rows.push(record);
  }
  return rows;
}

function appendRecord_(name, record) {
  var sheet = getSheet_(name);
  var headers = getHeaders_(sheet);
  var values = headers.map(function (header) {
    return record[header] === undefined || record[header] === null ? '' : record[header];
  });
  sheet.appendRow(values);
  return sheet.getLastRow();
}

function updateRecord_(name, rowIndex, patch) {
  var sheet = getSheet_(name);
  var headers = getHeaders_(sheet);
  Object.keys(patch).forEach(function (key) {
    var index = headers.indexOf(key);
    if (index === -1) return;
    sheet.getRange(rowIndex, index + 1).setValue(patch[key]);
  });
}

function deleteRecord_(name, rowIndex) {
  getSheet_(name).deleteRow(rowIndex);
}

/* ------------------------------------------------------------------ */
/* Settings                                                           */
/* ------------------------------------------------------------------ */

function getSettings_() {
  if (__settingsCache) return __settingsCache;
  var settings = Object.assign({}, DEFAULT_SETTINGS);
  try {
    readTable_('Pengaturan').forEach(function (row) {
      var key = String(row.key || '').trim();
      if (key) settings[key] = row.value;
    });
  } catch (err) {
    // Database belum siap; gunakan nilai bawaan.
  }
  __settingsCache = settings;
  return settings;
}

function getSetting_(key) {
  var settings = getSettings_();
  if (settings[key] === undefined || settings[key] === null) return '';
  return String(settings[key]).trim();
}

function saveSetting_(key, value) {
  var rows = readTable_('Pengaturan');
  var existing = null;
  rows.forEach(function (row) {
    if (String(row.key || '').trim() === key) existing = row;
  });
  if (existing) {
    updateRecord_('Pengaturan', existing._row, { value: value });
  } else {
    appendRecord_('Pengaturan', { key: key, value: value });
  }
  __settingsCache = null;
}

function getActivePeriod_() {
  var ta = getSetting_('TAHUN_AJARAN_AKTIF');
  var semester = normalizeSemester_(getSetting_('SEMESTER_AKTIF') || '1');
  if (!/^\d{4}\/\d{4}$/.test(ta)) {
    ta = currentAcademicYear_();
  } else {
    var parts = ta.split('/');
    if (Number(parts[1]) !== Number(parts[0]) + 1) ta = currentAcademicYear_();
  }
  return { tahunAjaran: ta, semester: semester };
}

function setActivePeriod(payload) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  payload = payload || {};
  var ta = trimmed_(payload.tahunAjaran);
  var semester = normalizeSemester_(payload.semester);

  if (!/^\d{4}\/\d{4}$/.test(ta)) {
    throw new Error('Tahun ajaran harus berformat 2026/2027.');
  }
  var parts = ta.split('/');
  if (Number(parts[1]) !== Number(parts[0]) + 1) {
    throw new Error('Tahun ajaran tidak valid. Contoh yang benar: 2026/2027.');
  }

  saveSetting_('TAHUN_AJARAN_AKTIF', ta);
  saveSetting_('SEMESTER_AKTIF', semester);
  logAktivitas_(session.email, 'UBAH_PERIODE_AKTIF', ta + ' semester ' + semester);
  return {
    ok: true,
    message: 'Periode aktif diubah ke ' + ta + ' semester ' + semester + '.',
    period: { tahunAjaran: ta, semester: semester }
  };
}

var EDITABLE_SETTINGS = [
  'NAMA_SEKOLAH',
  'NAMA_KEPSEK',
  'NIP_KEPSEK',
  'TEMPLATE_DOCS_ID',
  'FOLDER_OUTPUT_ID',
  'FOLDER_ARSIP_ID',
  'TAHUN_AJARAN_AKTIF',
  'SEMESTER_AKTIF',
  'HASH_MODE',
  'PASSWORD_DEFAULT',
  'PASSWORD_SALT'
];

function getPengaturanPageData() {
  requireRole_(['ADMIN_KURIKULUM']);
  var settings = {};
  EDITABLE_SETTINGS.forEach(function (key) {
    settings[key] = getSetting_(key);
  });
  return { settings: settings };
}

function savePengaturan(payload) {
  var session = requireRole_(['ADMIN_KURIKULUM']);
  payload = payload || {};

  var namaSekolah = trimmed_(payload.NAMA_SEKOLAH);
  if (!namaSekolah) throw new Error('Nama sekolah wajib diisi.');

  var ta = trimmed_(payload.TAHUN_AJARAN_AKTIF);
  if (ta) {
    if (!/^\d{4}\/\d{4}$/.test(ta)) {
      throw new Error('Tahun ajaran aktif harus berformat 2026/2027 atau dikosongkan.');
    }
    var parts = ta.split('/');
    if (Number(parts[1]) !== Number(parts[0]) + 1) {
      throw new Error('Tahun ajaran aktif tidak valid. Contoh yang benar: 2026/2027.');
    }
  }

  var hashRaw = String(payload.HASH_MODE === undefined || payload.HASH_MODE === null ? 'TRUE' : payload.HASH_MODE)
    .trim().toUpperCase();
  var hashMode = hashRaw === 'FALSE' ? 'FALSE' : 'TRUE';
  var passwordDefault = trimmed_(payload.PASSWORD_DEFAULT);
  if (!passwordDefault) throw new Error('Password default tidak boleh kosong.');

  var values = {
    NAMA_SEKOLAH: namaSekolah,
    NAMA_KEPSEK: trimmed_(payload.NAMA_KEPSEK),
    NIP_KEPSEK: trimmed_(payload.NIP_KEPSEK),
    TEMPLATE_DOCS_ID: trimmed_(payload.TEMPLATE_DOCS_ID),
    FOLDER_OUTPUT_ID: trimmed_(payload.FOLDER_OUTPUT_ID),
    FOLDER_ARSIP_ID: trimmed_(payload.FOLDER_ARSIP_ID),
    TAHUN_AJARAN_AKTIF: ta,
    SEMESTER_AKTIF: normalizeSemester_(payload.SEMESTER_AKTIF),
    HASH_MODE: hashMode,
    PASSWORD_DEFAULT: passwordDefault,
    PASSWORD_SALT: trimmed_(payload.PASSWORD_SALT) || 'sk-kbm-smk'
  };

  var changed = [];
  EDITABLE_SETTINGS.forEach(function (key) {
    if (getSetting_(key) !== values[key]) {
      saveSetting_(key, values[key]);
      changed.push(key);
    }
  });

  if (changed.length) {
    logAktivitas_(session.email, 'UBAH_PENGATURAN', changed.join(', '));
  }
  return {
    ok: true,
    message: changed.length ? 'Pengaturan disimpan.' : 'Tidak ada perubahan pengaturan.',
    settings: values
  };
}

/* ------------------------------------------------------------------ */
/* Small utilities                                                    */
/* ------------------------------------------------------------------ */

function escHtml_(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function roleLabel_(role) {
  return ROLE_LABELS[String(role || '').trim()] || String(role || '').trim() || 'Pengguna';
}

function trimmed_(value) {
  return String(value === undefined || value === null ? '' : value).trim();
}

function normBool_(value) {
  return value === true || String(value).trim().toUpperCase() === 'TRUE';
}

function numOr0_(value) {
  var number = Number(value);
  return isFinite(number) ? number : 0;
}

function toIso_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? '' : value.toISOString();
  }
  return String(value);
}

function pad2_(number) {
  return ('0' + number).slice(-2);
}

function toDateIso_(value) {
  if (value === null || value === undefined || value === '') return '';
  var date = value instanceof Date ? value : parseDateInput_(value);
  if (!date || isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.getFullYear() + '-' + pad2_(date.getMonth() + 1) + '-' + pad2_(date.getDate());
}

function todayIsoLocal_() {
  var date = new Date();
  return date.getFullYear() + '-' + pad2_(date.getMonth() + 1) + '-' + pad2_(date.getDate());
}

function normalizeSemester_(value) {
  var semester = String(value === undefined || value === null ? '' : value).trim();
  return semester === '2' ? '2' : '1';
}

function currentAcademicYear_(date) {
  var d = date ? new Date(date) : new Date();
  var month = d.getMonth() + 1;
  var year = d.getFullYear();
  return month >= 7 ? year + '/' + (year + 1) : (year - 1) + '/' + year;
}

function formatTanggalIndonesia_(value) {
  if (!value) return '';
  var d;
  if (value instanceof Date) {
    d = value;
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    var parts = String(value).split('-');
    d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  } else {
    d = new Date(value);
  }
  if (isNaN(d.getTime())) return String(value);
  return d.getDate() + ' ' + BULAN_INDONESIA[d.getMonth()] + ' ' + d.getFullYear();
}

function parseDateInput_(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  var text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    var parts = text.split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }
  var parsed = new Date(text);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function nextIdFrom_(prefix, ids, pad) {
  var max = 0;
  var pattern = new RegExp('^' + prefix + '(\\d+)$');
  ids.forEach(function (id) {
    var match = String(id || '').match(pattern);
    if (match) max = Math.max(max, Number(match[1]));
  });
  return prefix + String(max + 1).padStart(pad || 3, '0');
}

function parseJpTambahan_(text) {
  var match = String(text || '').match(/(\d+(?:[.,]\d+)?)\s*jp\b/i);
  if (!match) return 0;
  return Number(match[1].replace(',', '.')) || 0;
}

function safeFileName_(value) {
  return String(value || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_');
}

function driveViewUrl_(fileId) {
  if (!fileId) return '';
  return 'https://drive.google.com/file/d/' + encodeURIComponent(fileId) + '/view';
}

function driveDownloadUrl_(fileId) {
  if (!fileId) return '';
  return 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(fileId);
}
