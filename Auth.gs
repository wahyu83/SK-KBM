/**
 * Autentikasi: login, logout, session, ubah password, pembatasan role.
 */

var __activeToken = '';
var SESSION_PREFIX = 'SESSION_';
var SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function getSession_(token) {
  var key = trimmed_(token === undefined ? __activeToken : token);
  if (!key) return null;
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty(SESSION_PREFIX + key);
  if (!raw) return null;
  try {
    var record = JSON.parse(raw);
    if (!record || !record.session || !record.session.email || !record.session.role) return null;
    if (!record.expiresAt || Date.parse(record.expiresAt) <= Date.now()) {
      props.deleteProperty(SESSION_PREFIX + key);
      return null;
    }
    return record.session;
  } catch (err) {
    props.deleteProperty(SESSION_PREFIX + key);
    return null;
  }
}

function setSession_(session) {
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var props = PropertiesService.getScriptProperties();
  var now = Date.now();
  var all = props.getProperties();
  Object.keys(all).forEach(function (key) {
    if (key.indexOf(SESSION_PREFIX) !== 0) return;
    try {
      var record = JSON.parse(all[key]);
      if (!record.expiresAt || Date.parse(record.expiresAt) <= now) props.deleteProperty(key);
    } catch (err) {
      props.deleteProperty(key);
    }
  });
  props.setProperty(SESSION_PREFIX + token, JSON.stringify({
    session: Object.assign({}, session, {
      loginAt: new Date(now).toISOString()
    }),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString()
  }));
  return token;
}

function clearSession_(token) {
  var key = trimmed_(token === undefined ? __activeToken : token);
  if (key) PropertiesService.getScriptProperties().deleteProperty(SESSION_PREFIX + key);
}

function requireSession_() {
  var session = getSession_();
  if (!session) {
    throw new Error('Sesi Anda sudah berakhir. Muat ulang halaman lalu masuk kembali.');
  }
  return session;
}

function requireRole_(roles) {
  var session = requireSession_();
  if (roles && roles.length && roles.indexOf(session.role) === -1) {
    throw new Error('Anda tidak memiliki akses untuk tindakan ini.');
  }
  return session;
}

function hashPassword_(plain) {
  var salt = getSetting_('PASSWORD_SALT') || 'sk-kbm-smk';
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(plain) + salt);
  return digest.map(function (byte) {
    return ('0' + (byte & 0xFF).toString(16)).slice(-2);
  }).join('');
}

function isHashMode_() {
  return getSetting_('HASH_MODE').toUpperCase() !== 'FALSE';
}

function findUser_(email) {
  var target = trimmed_(email).toLowerCase();
  if (!target) return null;
  var users = readTable_('Users');
  for (var i = 0; i < users.length; i++) {
    if (trimmed_(users[i].email).toLowerCase() === target) return users[i];
  }
  return null;
}

function verifyPassword_(user, password) {
  if (!user) return false;
  var stored = String(user.password === undefined || user.password === null ? '' : user.password);
  return isHashMode_() ? stored === hashPassword_(password) : stored === String(password);
}

/**
 * Login memakai email + password dari Sheet Users.
 */
function login(email, password) {
  var target = trimmed_(email).toLowerCase();
  if (!target || !password) {
    return { ok: false, message: 'Email dan password wajib diisi.' };
  }

  var user;
  try {
    user = findUser_(target);
  } catch (err) {
    return {
      ok: false,
      message: 'Database belum siap. Buka spreadsheet SK_KBM_Database dan jalankan Inisialisasi Database dari menu SK-KBM.'
    };
  }

  if (!user || !normBool_(user.aktif)) {
    logAktivitas_(target, 'LOGIN_GAGAL', 'Akun tidak ditemukan atau tidak aktif');
    return { ok: false, message: 'Email atau password salah, atau akun tidak aktif.' };
  }

  if (!verifyPassword_(user, password)) {
    logAktivitas_(target, 'LOGIN_GAGAL', 'Password tidak sesuai');
    return { ok: false, message: 'Email atau password salah, atau akun tidak aktif.' };
  }

  var session = {
    email: trimmed_(user.email),
    nama: trimmed_(user.nama) || trimmed_(user.email),
    role: trimmed_(user.role),
    guruId: trimmed_(user.guru_id)
  };

  if (ALL_ROLES.indexOf(session.role) === -1) {
    return { ok: false, message: 'Role akun belum diatur dengan benar. Hubungi Admin Kurikulum.' };
  }

  var token = setSession_(session);
  logAktivitas_(session.email, 'LOGIN', 'Masuk ke aplikasi');
  return {
    ok: true,
    redirect: pageUrl(getHomePage_(session.role), token),
    token: token,
    session: session
  };
}

function resumeSession() {
  var session = getSession_(__activeToken);
  if (!session) return { ok: false };
  return {
    ok: true,
    redirect: pageUrl(getHomePage_(session.role), __activeToken),
    token: __activeToken,
    session: session
  };
}

function logout() {
  var session = getSession_(__activeToken);
  if (session) {
    logAktivitas_(session.email, 'LOGOUT', 'Keluar dari aplikasi');
  }
  clearSession_(__activeToken);
  __activeToken = '';
  return { ok: true, redirect: pageUrl('login', '') };
}

function getPasswordPageData() {
  var session = requireSession_();
  var isAdmin = session.role === 'ADMIN_KURIKULUM';
  var users = [];
  if (isAdmin) {
    users = readTable_('Users').map(function (user) {
      return {
        email: trimmed_(user.email),
        nama: trimmed_(user.nama) || trimmed_(user.email),
        role: trimmed_(user.role),
        roleLabel: roleLabel_(user.role),
        aktif: normBool_(user.aktif)
      };
    }).sort(function (a, b) {
      return a.nama.localeCompare(b.nama, 'id');
    });
  }
  return {
    me: Object.assign({}, session, { roleLabel: roleLabel_(session.role) }),
    isAdmin: isAdmin,
    hashMode: isHashMode_(),
    users: users
  };
}

/**
 * Mengubah password diri sendiri (wajib password lama) atau user lain (khusus admin).
 */
function ubahPassword(payload) {
  var session = requireSession_();
  payload = payload || {};

  var target = trimmed_(payload.emailTarget || session.email).toLowerCase();
  var passwordBaru = String(payload.passwordBaru || '');
  var konfirmasi = String(payload.konfirmasi || '');
  var passwordLama = String(payload.passwordLama || '');
  var isSelf = target === trimmed_(session.email).toLowerCase();

  if (!target) throw new Error('Pilih pengguna yang password-nya akan diubah.');
  if (!isSelf && session.role !== 'ADMIN_KURIKULUM') {
    throw new Error('Hanya Admin Kurikulum yang dapat mengubah password pengguna lain.');
  }
  if (passwordBaru.length < 6) {
    throw new Error('Password baru minimal 6 karakter.');
  }
  if (passwordBaru !== konfirmasi) {
    throw new Error('Konfirmasi password tidak sama.');
  }

  var user = findUser_(target);
  if (!user) throw new Error('Pengguna tidak ditemukan di Sheet Users.');

  if (isSelf) {
    if (!passwordLama) throw new Error('Masukkan password saat ini untuk konfirmasi.');
    if (!verifyPassword_(user, passwordLama)) {
      throw new Error('Password saat ini tidak sesuai.');
    }
  }

  var stored = isHashMode_() ? hashPassword_(passwordBaru) : passwordBaru;
  updateRecord_('Users', user._row, {
    password: stored,
    updated_at: new Date()
  });

  logAktivitas_(session.email, 'UBAH_PASSWORD', target + (isSelf ? ' (sendiri)' : ' (oleh admin)'));
  return { ok: true, message: 'Password berhasil diperbarui.' };
}
