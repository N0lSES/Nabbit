// Your Nabbit account, on this PC only: a username and password (the password is never kept, only a
// scrypt hash of it, for the optional lock), used as your Soulseek login too unless you pick another.
// main.js keeps it in userData\nabbit-account.json and does the signing in.
const crypto = require('crypto');

const N = 1 << 15; // scrypt cost (about 30 ms here)
const KEYLEN = 32;

/** A username Nabbit and Soulseek both take: 1–30 characters, no spaces at either end, printable. */
function cleanUser(u) {
  const s = String(u == null ? '' : u).trim();
  if (!s) return { error: 'Pick a username.' };
  if (s.length > 30) return { error: 'Usernames are at most 30 characters.' };
  if (/[\u0000-\u001f\u007f]/.test(s)) return { error: "Usernames can't have control characters." };
  return { user: s };
}
/** A password: at least 4 characters (Soulseek's own minimum is 1; 4 is a sensible floor), at most 100. */
function checkPass(p) {
  const s = String(p == null ? '' : p);
  if (s.length < 4) return 'Passwords need at least 4 characters.';
  if (s.length > 100) return 'Passwords are at most 100 characters.';
  return null;
}

function hashPass(pass, salt = crypto.randomBytes(16)) {
  const key = crypto.scryptSync(String(pass), salt, KEYLEN, { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return { salt: salt.toString('base64'), hash: key.toString('base64'), n: N };
}
function verifyPass(pass, rec) {
  if (!rec || !rec.salt || !rec.hash) return false;
  try {
    const salt = Buffer.from(rec.salt, 'base64');
    const want = Buffer.from(rec.hash, 'base64');
    const got = crypto.scryptSync(String(pass), salt, want.length, { N: Number(rec.n) || N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch { return false; }
}

/** The account file's contents, checked (anything else is dropped). */
function normalize(a) {
  if (!a || typeof a !== 'object') return null;
  const u = cleanUser(a.user);
  if (u.error) return null;
  const out = { user: u.user, created: Number(a.created) || Date.now(), lock: a.lock === true };
  if (a.pass && typeof a.pass.salt === 'string' && typeof a.pass.hash === 'string') out.pass = { salt: a.pass.salt, hash: a.pass.hash, n: Number(a.pass.n) || N };
  if (typeof a.slskUser === 'string' && a.slskUser) out.slskUser = a.slskUser.slice(0, 30);
  return out;
}

/** Wrong passwords in a row → how long to wait before the next try (ms): none for 3, then doubling, to 5 minutes. */
function lockDelay(fails) {
  if (fails < 3) return 0;
  return Math.min(5 * 60 * 1000, 2000 * 2 ** (fails - 3));
}

/** The Soulseek server's reason, turned into what to tell you. taken: the name is someone else's. */
function soulseekOutcome(err) {
  const m = String((err && err.message) || err || '');
  if (/wrong password/i.test(m)) return { taken: true, message: 'That name is already taken on Soulseek (or it\'s yours with another password).' };
  if (/username isn't allowed/i.test(m)) return { bad: true, message: "Soulseek doesn't allow that username." };
  return { offline: true, message: m || "Couldn't reach Soulseek." };
}

module.exports = { cleanUser, checkPass, hashPass, verifyPass, normalize, lockDelay, soulseekOutcome, N };
