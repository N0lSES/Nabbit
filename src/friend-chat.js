// Friends' chat (main.js keeps it; friends.js shows it): messages between friends' Nabbits, sent by
// their bots in #nabbit-sync (nabbit:msg, deleted once read) and kept here, in friend-chat.json:
//   { [friend id]: { m: [message…], unread } }, a message: { id, me (you sent it), at, text | song
//   { t, a, al } | emote | file { n, s, k: 'image' | 'video', e } (a picture or clip: lib/social/friend-file.js), re: { me, them } (reactions), st: 'pending' | 'sent' | 'failed' (yours) }.
// Yours stay pending till their Nabbit says it got them (nabbit:msgok); pending ones go again when they
// come online, and give up after FAIL_AFTER.
const EMOTES = ['👋', '❤️', '😂', '🔥', '👍', '🎵', '😮', '😢'];
const TEXT_MAX = 500, KEEP = 300, FAIL_AFTER = 14 * 86400000, RETRY_AFTER = 20000;

const str = (x, n) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, n) : '');
// (text keeps its line breaks: only runs of spaces close up)
const textOf = (x) => (typeof x === 'string' ? x.replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, TEXT_MAX) : '');
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// What a message says, checked (from your app or a friend's message): text, a song, or an emote. → the
// cleaned body, or null (nothing to send).
function body(d) {
  if (!d || typeof d !== 'object') return null;
  if (typeof d.emote === 'string' && EMOTES.includes(d.emote)) return { emote: d.emote };
  if (d.song && typeof d.song === 'object') {
    const s = { t: str(d.song.t, 150), a: str(d.song.a, 120), al: str(d.song.al, 120) };
    if (!s.t) return null;
    const text = textOf(d.text);
    return text ? { song: s, text } : { song: s };
  }
  const text = textOf(d.text);
  return text ? { text } : null;
}

const thread = (store, fid) => { if (!store[fid] || !Array.isArray(store[fid].m)) store[fid] = { m: [], unread: 0 }; return store[fid]; };

// Yours, new: pending till they've got it. → the message.
function addMine(store, fid, b, now = Date.now()) {
  const t = thread(store, fid);
  const m = { id: newId(), me: true, at: now, ...b, st: 'pending' };
  t.m.push(m);
  if (t.m.length > KEEP) t.m.splice(0, t.m.length - KEEP);
  return m;
}
// Theirs: the message (data from nabbit:msg; file: one that came with it, checked and saved already).
// → the message, or null (already have it, or not one).
function addTheirs(store, fid, data, now = Date.now(), file = null) {
  const words = file ? textOf(data && data.text) : '';
  const b = file ? { file, ...(words ? { text: words } : {}) } : body(data);
  const id = str(data && data.mid, 40);
  if (!b || !/^[a-z0-9]{6,40}$/.test(id)) return null;
  const t = thread(store, fid);
  if (t.m.some((m) => !m.me && m.id === id)) return null;
  // (when they sent it, if it's sensible: a resend arrives late)
  const at = Number(data.at) > now - FAIL_AFTER && Number(data.at) <= now ? Number(data.at) : now;
  const m = { id, me: false, at, ...b };
  t.m.push(m);
  t.m.sort((x, y) => x.at - y.at);
  if (t.m.length > KEEP) t.m.splice(0, t.m.length - KEEP);
  t.unread = (t.unread || 0) + 1;
  return m;
}
// They got it.
function delivered(store, fid, mid) {
  const m = ((store[fid] && store[fid].m) || []).find((x) => x.me && x.id === mid);
  if (!m || m.st === 'sent') return false;
  m.st = 'sent';
  return true;
}
// It can't get there (why: said under it).
function failed(store, fid, mid, why) {
  const m = ((store[fid] && store[fid].m) || []).find((x) => x.me && x.id === mid);
  if (!m || m.st !== 'pending') return false;
  m.st = 'failed'; m.why = str(why, 120);
  return true;
}
// Yours still waiting that should go (again) now: not sent in the last RETRY_AFTER; the ones too old
// marked failed. → [message…]
function due(store, fid, now = Date.now(), sentAt = new Map()) {
  const out = [];
  for (const m of (store[fid] && store[fid].m) || []) {
    if (!m.me || m.st !== 'pending') continue;
    if (now - m.at > FAIL_AFTER) { m.st = 'failed'; continue; }
    if (now - (sentAt.get(m.id) || 0) >= RETRY_AFTER) out.push(m);
  }
  return out;
}
// A reaction (who: 'me' or 'them'; e: an emote, or '' to take it back). → changed
function react(store, fid, mid, who, e) {
  const m = ((store[fid] && store[fid].m) || []).find((x) => x.id === mid);
  if (!m || (e && !EMOTES.includes(e))) return false;
  m.re = { ...(m.re || {}) };
  if (e) m.re[who] = e; else delete m.re[who];
  return true;
}
// What's sent for one (nabbit:msg's data).
const wire = (m) => {
  const d = { mid: m.id, at: m.at };
  if (m.emote) d.emote = m.emote;
  if (m.song) d.song = m.song;
  if (m.text) d.text = m.text;
  return d;
};
const unreadOf = (store) => Object.fromEntries(Object.entries(store).map(([k, t]) => [k, (t && t.unread) || 0]).filter(([, n]) => n));

module.exports = { EMOTES, TEXT_MAX, KEEP, FAIL_AFTER, RETRY_AFTER, body, addMine, addTheirs, delivered, failed, textOf, due, react, wire, unreadOf, newId };
