/**
 * Autentikasi: login, logout, session, ubah password, pembatasan role.
 */

function getSession() {
  var raw = PropertiesService.getUserProperties().getProperty('session');
  if (!raw) return null;
  try {
    var session = JSON.parse(raw);
    if (!session || !session.email || !session.role) return null;
    return session;
  } catch (err) {
    return null;
  }
}

function setSession(session) {
  PropertiesService.getUserProperties().setProperty('session', JSON.stringify(Object.assign({}, session, {
    loginAt: new Date().toISOString()
  })));
}

function clearSession() {
  PropertiesService.getUserProperties().deleteProperty('session');
}

function requireSession() {
  var session = getSession();
  if (!session) {
    throw new Error('Sesi Anda sudah berakhir. Muat ulang halaman lalu masuk kembali.');
  }
  return session;
}

function requireRole(roles) {
  var session = requireSession();
  if (roles && roles.length && roles.indexOf(session.role) === -1) {
    throw new Error('Anda tidak memiliki akses untuk tindakan ini.');
  }
  return session;
}

function hashPassword(plain) {
  var salt = getSetting('PASSWORD_SALT') || 'sk-kbm-smk';
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(plain) + salt);
  return digest.map(function (byte) {
    return ('0' + (byte & 0xFF).toString(16)).slice(-2);
  }).join('');
}

function isHashMode() {
  return getSetting('HASH_MODE').toUpperCase() !== 'FALSE';
}

function findUser(email) {
  var target = trimmed(email).toLowerCase();
  if (!target) return null;
  var users = readTable('Users');
  for (var i = 0; i < users.length; i++) {
    if (trimmed(users[i].email).toLowerCase() === target) return users[i];
  }
  return null;
}

function verifyPassword(user, password) {
  if (!user) return false;
  var stored = String(user.password === undefined || user.password === null ? '' : user.password);
  return isHashMode() ? stored === hashPassword(password) : stored === String(password);
}

/**
 * Login memakai email + password dari Sheet Users.
 */
function login(email, password) {
  var target = trimmed(email).toLowerCase();
  if (!target || !password) {
    return { ok: false, message: 'Email dan password wajib diisi.' };
  }

  var user;
  try {
    user = findUser(target);
  } catch (err) {
    return {
      ok: false,
      message: 'Database belum siap. Buka spreadsheet SK_KBM_Database dan jalankan Inisialisasi Database dari menu SK-KBM.'
    };
  }

  if (!user || !normBool(user.aktif)) {
    logAktivitas(target, 'LOGIN_GAGAL', 'Akun tidak ditemukan atau tidak aktif');
    return { ok: false, message: 'Email atau password salah, atau akun tidak aktif.' };
  }

  if (!verifyPassword(user, password)) {
    logAktivitas(target, 'LOGIN_GAGAL', 'Password tidak sesuai');
    return { ok: false, message: 'Email atau password salah, atau akun tidak aktif.' };
  }

  var session = {
    email: trimmed(user.email),
    nama: trimmed(user.nama) || trimmed(user.email),
    role: trimmed(user.role),
    guruId: trimmed(user.guru_id)
  };

  if (ALL_ROLES.indexOf(session.role) === -1) {
    return { ok: false, message: 'Role akun belum diatur dengan benar. Hubungi Admin Kurikulum.' };
  }

  setSession(session);
  logAktivitas(session.email, 'LOGIN', 'Masuk ke aplikasi');
  return {
    ok: true,
    redirect: pageUrl(getHomePage(session.role)),
    session: session
  };
}

function logout() {
  var session = getSession();
  if (session) {
    logAktivitas(session.email, 'LOGOUT', 'Keluar dari aplikasi');
  }
  clearSession();
  return { ok: true, redirect: pageUrl('login') };
}

function getPasswordPageData() {
  var session = requireSession();
  var isAdmin = session.role === 'ADMIN_KURIKULUM';
  var users = [];
  if (isAdmin) {
    users = readTable('Users').map(function (user) {
      return {
        email: trimmed(user.email),
        nama: trimmed(user.nama) || trimmed(user.email),
        role: trimmed(user.role),
        roleLabel: roleLabel(user.role),
        aktif: normBool(user.aktif)
      };
    }).sort(function (a, b) {
      return a.nama.localeCompare(b.nama, 'id');
    });
  }
  return {
    me: Object.assign({}, session, { roleLabel: roleLabel(session.role) }),
    isAdmin: isAdmin,
    hashMode: isHashMode(),
    users: users
  };
}

/**
 * Mengubah password diri sendiri (wajib password lama) atau user lain (khusus admin).
 */
function ubahPassword(payload) {
  var session = requireSession();
  payload = payload || {};

  var target = trimmed(payload.emailTarget || session.email).toLowerCase();
  var passwordBaru = String(payload.passwordBaru || '');
  var konfirmasi = String(payload.konfirmasi || '');
  var passwordLama = String(payload.passwordLama || '');
  var isSelf = target === trimmed(session.email).toLowerCase();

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

  var user = findUser(target);
  if (!user) throw new Error('Pengguna tidak ditemukan di Sheet Users.');

  if (isSelf) {
    if (!passwordLama) throw new Error('Masukkan password saat ini untuk konfirmasi.');
    if (!verifyPassword(user, passwordLama)) {
      throw new Error('Password saat ini tidak sesuai.');
    }
  }

  var stored = isHashMode() ? hashPassword(passwordBaru) : passwordBaru;
  updateRecord('Users', user._row, {
    password: stored,
    updated_at: new Date()
  });

  logAktivitas(session.email, 'UBAH_PASSWORD', target + (isSelf ? ' (sendiri)' : ' (oleh admin)'));
  return { ok: true, message: 'Password berhasil diperbarui.' };
}
