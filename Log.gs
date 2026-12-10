/**
 * Audit trail aktivitas aplikasi.
 */

function logAktivitas(email, aksi, detail) {
  try {
    var db = getDb();
    var sheet = db.getSheetByName('Log');
    if (!sheet) {
      sheet = db.insertSheet('Log');
      sheet.getRange(1, 1, 1, 4).setValues([['waktu', 'email', 'aksi', 'detail']]);
      sheet.getRange(1, 1, 1, 4)
        .setFontWeight('bold')
        .setBackground('#FDE8D6')
        .setFontColor('#4B2F21');
      sheet.setFrozenRows(1);
    }
    sheet.appendRow([new Date(), trimmed(email), trimmed(aksi), trimmed(detail)]);
  } catch (err) {
    console.error('Gagal menulis log aktivitas: ' + (err && err.message ? err.message : err));
  }
}

function readRecentLogs(limit) {
  try {
    var rows = readTable('Log').map(function (row) {
      return {
        waktu: toIso(row.waktu),
        email: trimmed(row.email),
        aksi: trimmed(row.aksi),
        detail: trimmed(row.detail)
      };
    }).filter(function (row) {
      return row.waktu || row.aksi;
    });

    rows.sort(function (a, b) {
      return new Date(b.waktu).getTime() - new Date(a.waktu).getTime();
    });

    return rows.slice(0, limit || 8);
  } catch (err) {
    return [];
  }
}

