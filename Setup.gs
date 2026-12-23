/**
 * Inisialisasi database spreadsheet: sheet, header, pengaturan awal, admin pertama.
 */

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('SK-KBM')
      .addItem('Inisialisasi Database', 'initializeDatabase')
      .addItem('Buka Web App', 'showWebAppUrl')
      .addToUi();
  } catch (err) {
    // Menu hanya tersedia saat dijalankan dari spreadsheet.
  }
}

/**
 * Membuat/melengkapi sheet, header, pengaturan, dan akun admin awal.
 * Jalankan sekali dari menu SK-KBM di spreadsheet.
 */
function initializeDatabase() {
  var db = getDb_();
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', db.getId());
  var created = [];
  var names = Object.keys(SHEET_SCHEMA);

  names.forEach(function (name) {
    var sheet = db.getSheetByName(name);
    if (!sheet) {
      sheet = db.insertSheet(name);
      created.push(name);
    }
    var headers = SHEET_SCHEMA[name];
    var current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    var empty = current.every(function (cell) {
      return cell === '' || cell === null;
    });
    if (empty) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length)
        .setFontWeight('bold')
        .setBackground('#FDE8D6')
        .setFontColor('#4B2F21');
      sheet.setFrozenRows(1);
    }
  });

  names.forEach(function (name) {
    ensureTable_(name);
  });

  __settingsCache = null;

  Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
    var existing = readTable_('Pengaturan').filter(function (row) {
      return trimmed_(row.key) === key;
    });
    if (!existing.length) {
      appendRecord_('Pengaturan', { key: key, value: DEFAULT_SETTINGS[key] });
    }
  });
  __settingsCache = null;

  var adminEmail = 'admin@sekolah.sch.id';
  var adminPassword = getSetting_('PASSWORD_DEFAULT') || 'admin123';
  var users = readTable_('Users');
  var seeded = false;

  if (!users.length) {
    appendRecord_('Users', {
      email: adminEmail,
      nama: 'Administrator Kurikulum',
      password: isHashMode_() ? hashPassword_(adminPassword) : adminPassword,
      role: 'ADMIN_KURIKULUM',
      guru_id: '',
      aktif: true,
      updated_at: new Date()
    });
    seeded = true;
  }

  var message = 'Inisialisasi selesai.';
  if (created.length) message += '\nSheet dibuat: ' + created.join(', ') + '.';
  if (seeded) {
    message += '\n\nAkun admin awal:' +
      '\nEmail: ' + adminEmail +
      '\nPassword: ' + adminPassword +
      '\n\nSegera ubah password melalui menu Ubah Password di Web App.';
  }

  try {
    SpreadsheetApp.getUi().alert('SK-KBM', message, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (err) {
    // Dipanggil dari konteks non-UI.
  }

  return {
    ok: true,
    message: message,
    created: created,
    seeded: seeded,
    adminEmail: adminEmail
  };
}

function showWebAppUrl() {
  var url = getAppUrl_();
  var message = url
    ? 'URL Web App:\n' + url
    : 'Web App belum di-deploy. Buka Extensions > Apps Script > Deploy > New deployment > Web app.';
  try {
    SpreadsheetApp.getUi().alert('SK-KBM', message, SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (err) {
    // Dipanggil dari konteks non-UI.
  }
}

/**
 * Ringkasan kelengkapan konfigurasi untuk banner dashboard.
 */
function getSetupStatus_() {
  var issues = [];

  Object.keys(SHEET_SCHEMA).forEach(function (name) {
    try {
      var sheet = getDb_().getSheetByName(name);
      if (!sheet) issues.push('Sheet "' + name + '" belum dibuat.');
    } catch (err) {
      issues.push('Sheet "' + name + '" belum dibuat.');
    }
  });

  var schoolName = getSetting_('NAMA_SEKOLAH');
  if (!schoolName || schoolName === DEFAULT_SETTINGS.NAMA_SEKOLAH) {
    issues.push('NAMA_SEKOLAH belum diisi di Sheet Pengaturan.');
  }
  if (!getSetting_('NAMA_KEPSEK')) issues.push('NAMA_KEPSEK belum diisi di Sheet Pengaturan.');
  if (!getSetting_('NIP_KEPSEK')) issues.push('NIP_KEPSEK belum diisi di Sheet Pengaturan.');
  if (!getSetting_('TEMPLATE_DOCS_ID')) issues.push('TEMPLATE_DOCS_ID belum diisi di Sheet Pengaturan.');
  if (!getSetting_('FOLDER_OUTPUT_ID')) issues.push('FOLDER_OUTPUT_ID belum diisi di Sheet Pengaturan.');
  if (!getSetting_('FOLDER_ARSIP_ID')) issues.push('FOLDER_ARSIP_ID belum diisi di Sheet Pengaturan.');

  try {
    var users = readTable_('Users');
    var active = users.filter(function (user) { return normBool_(user.aktif); });
    if (!active.length) issues.push('Belum ada pengguna aktif di Sheet Users.');
  } catch (err) {
    issues.push('Sheet Users belum dapat dibaca.');
  }

  return {
    ready: issues.length === 0,
    issues: issues
  };
}
