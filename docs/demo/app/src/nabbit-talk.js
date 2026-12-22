// Nabbit reads out comments: while a song plays, now and then he says one of its YouTube comments in
// his speech bubble (nabbit-pet.js: NabbitPet.say), without who wrote it. The best-liked ones
// first, a few a song, never the same one twice. Left out: "2025 anyone?" / "who's still listening
// in 2026" year roll-calls, like-and-subscribe bait, links, timestamps, replies to someone, and ones
// too long for a bubble. SoundCloud's comments (looked for first) are said at their moment in
// the track when it's the same recording playing. Settings → Nabbit → "Reads out comments".
(() => {
  const Y = '(?:19[5-9]\\d|20\\d\\d)';
  const ROLLCALL = [
    new RegExp(`\\b(anyone|any1|anybody|who'?s|who is|who else)\\b[^.!]*\\b${Y}\\b`, 'i'),
    new RegExp(`\\b${Y}\\b[^.!]*\\b(anyone|any1|anybody|who'?s|who)\\b`, 'i'),
    new RegExp(`\\b(listening|here|vibing|jamming|bumping)( to this)? in ${Y}\\b`, 'i'),
    new RegExp(`\\b${Y}\\b\\W*(and|&)?\\W*(i'?m )?still (listening|here|vibing|jamming|bumping)`, 'i'),
    new RegExp(`^\\W*${Y}\\W*$`),
    /\banyone (else )?(still )?(here|listening|vibing|jamming)\b/i,
    /\bwho(?:'s| is| else)?(?: is)? (?:still )?(?:here|listening|vibing)\b/i,
  ];
  const BAIT = /\b(like if|likes? (?:and|&) sub|subscribe|sub to|my channel|check out my|first comment|first!|pin me|who'?s here (?:from|after|because))\b/i;
  const count = (s) => { const m = String(s || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i); return m ? Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[String(m[2] || '').toLowerCase()] || 1)) : 0; };
  // → the words to say, or '' for one he skips.
  function speakable(c) {
    const t = String((c && c.text) || '').replace(/\s+/g, ' ').trim();
    if (t.length < 8 || t.length > 180) return '';
    if (/https?:\/\/|www\.|\.com\b/i.test(t) || /\b\d{1,2}:\d{2}\b/.test(t) || /^@/.test(t)) return '';
    if (ROLLCALL.some((re) => re.test(t)) || BAIT.test(t)) return '';
    const letters = (t.match(/\p{L}/gu) || []).length;
    if (letters < t.length * 0.4) return '';
    return t;
  }
  // → [{ text, by }] — what he may say, best liked first.
  function pick(comments, max = 12) {
    return [...(comments || [])].map((c) => ({ text: speakable(c), by: c.author || '', likes: count(c.likes), at: c.at != null ? Number(c.at) : null }))
      .filter((c) => c.text).sort((a, b) => b.likes - a.likes).slice(0, max).map(({ text, by, at }) => (at != null ? { text, by, at } : { text, by }));
  }
  const api = { speakable, pick, count };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;

  const $ = (id) => document.getElementById(id);
  let on = true;
  try { on = localStorage.getItem('nabbit.talk') !== '0'; } catch { /* on */ }
  const box = $('nb-talk');
  if (box) { box.checked = on; box.addEventListener('change', () => { on = box.checked; try { localStorage.setItem('nabbit.talk', on ? '1' : '0'); } catch { /* not kept */ } if (!on && window.NabbitPet && window.NabbitPet.hush) window.NabbitPet.hush(); }); }

  const PER_SONG = 4, PER_SONG_TIMED = 6;
  let song = '', pool = null, timed = null, fetching = false, said = 0, nextAt = 0, startedAt = 0, lastSaid = 0;
  const later = (lo, hi) => performance.now() + (lo + Math.random() * (hi - lo)) * 1000;
  async function fetchFor(id, now) {
    fetching = true;
    let r = null;
    try { r = await window.api.ytComments({ url: now.url || '', title: now.title || '', artist: String(now.artist || '').split(/\s*;\s*/)[0], duration: now.duration || 0 }); } catch { /* nothing to say */ }
    fetching = false;
    if (id !== song) return;
    // Shuffled a little among the best liked, so it's not the same one first every time.
    timed = null;
    const sameTrack = r && r.source === 'soundcloud' && ((r.trackUrl && String(now.url || '').split('?')[0] === r.trackUrl) || (r.trackDuration && now.duration && Math.abs(r.trackDuration - now.duration) <= 3));
    if (sameTrack) {
      // Each at its moment: the first 50 that fit a bubble, in the order they come in the track.
      timed = pick(r.comments, 50).filter((c) => c.at != null).sort((a, b) => a.at - b.at);
      pool = [];
    } else pool = pick(r && r.comments).sort(() => Math.random() - 0.5);
    nextAt = later(8, 20);
  }
  setInterval(() => {
    const P = window.Player, pet = window.NabbitPet;
    if (!on || !P || !pet || !pet.say || !window.api || !window.api.ytComments || document.hidden || (window.NabbitLite && window.NabbitLite.dataSaver)) return; // Data saver: he doesn't look comments up
    const id = P.songId || '', now = P.nowInfo;
    if (id !== song) { song = id; pool = null; timed = null; said = 0; startedAt = performance.now(); }
    if (!id || !now || !now.playing) return;
    // Not for songs skipped straight past: comments looked up 12 s in.
    if (!pool) { if (!fetching && performance.now() - startedAt > 12000) fetchFor(id, now); return; }
    if (timed) {
      // SoundCloud's own track: a comment when the song reaches it (not too close to the last).
      const pos = Number(now.position) || 0;
      while (timed.length && timed[0].at < pos - 2) timed.shift(); // passed (or skipped over)
      const c = timed[0];
      if (!c || c.at > pos + 0.5 || said >= PER_SONG_TIMED || pet.talking || performance.now() - lastSaid < 15000) return;
      timed.shift();
      if (pet.say(c.text)) { said++; lastSaid = performance.now(); }
      return;
    }
    if (!pool.length || said >= PER_SONG || performance.now() < nextAt || pet.talking) return;
    const c = pool.shift();
    if (pet.say(c.text)) said++;
    nextAt = later(40, 80);
  }, 1000);
  window.NabbitTalk = api;
})();
