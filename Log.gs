/**
 * Audit trail aktivitas aplikasi.
 */

function logAktivitas_(email, aksi, detail) {
  try {
    var db = getDb_();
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
    sheet.appendRow([new Date(), trimmed_(email), trimmed_(aksi), trimmed_(detail)]);
  } catch (err) {
    console.error('Gagal menulis log aktivitas: ' + (err && err.message ? err.message : err));
  }
}

function readRecentLogs_(limit) {
  try {
    var rows = readTable_('Log').map(function (row) {
      return {
        waktu: toIso_(row.waktu),
        email: trimmed_(row.email),
        aksi: trimmed_(row.aksi),
        detail: trimmed_(row.detail)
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

