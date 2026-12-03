// Samples (Player → beside the song, under Related): what the playing song samples and what samples
// it, from MusicBrainz's open database (main.js: mb-samples). Click one to play it: your own copy when
// you have it, else it's found on YouTube Music. A whole release that was sampled opens on MusicBrainz.
// Only looked up while the drop-down is open (and with Data saver, only when you ask).
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/^Dagnabbit! /, '');
  const clock = (s) => { s = Math.round(Number(s) || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
  const norm = (x) => String(x || '').toLowerCase().replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const sec = $('lp-sec-samples'), box = $('lp-samples'), sub = $('lp-smp-sub');
  if (!sec || !box) return;
  const KEY = 'nabbit.lpSamples';
  try { if (localStorage.getItem(KEY) === '1') sec.open = true; } catch { /* closed */ }
  sec.addEventListener('toggle', () => { try { localStorage.setItem(KEY, sec.open ? '1' : '0'); } catch { /* not kept */ } if (sec.open) load(); });
  const open = (url) => window.api.openExternal(url);
  const note = (text, ...more) => h('p', { className: 'lp-nolyr' }, text, ...more);
  const link = (text, url) => { const b = h('button', { type: 'button', className: 'link-btn', textContent: text }); b.onclick = () => open(url); return b; };

  let shownFor = '', seq = 0;
  async function load(force = false, fresh = false) {
    const P = window.Player;
    const id = (P && P.songId) || '';
    if (!sec.open) return;
    if (!id) { shownFor = ''; sub.textContent = 'From MusicBrainz'; box.replaceChildren(note('Play something to see its samples.')); return; }
    if (id === shownFor && !force) return;
    shownFor = id;
    if (!force && (window.NabbitLite && window.NabbitLite.dataSaver)) { ++seq; window.NabbitLite.waitNote(box, 'samples', () => load(true)); return; }
    const my = ++seq;
    const now = P.nowInfo || {};
    sub.textContent = 'From MusicBrainz';
    box.replaceChildren(note('Looking on MusicBrainz…'));
    let r;
    try {
      r = await window.api.mbSamples({ title: now.title, artist: now.artist, duration: now.duration, path: now.source === 'local' ? id : '' }, fresh);
    } catch (e) {
      if (my !== seq) return;
      const again = h('button', { type: 'button', className: 'link-btn', textContent: 'Try again' });
      again.onclick = () => load(true, true);
      box.replaceChildren(note(`${errText(e)} `, again));
      return;
    }
    if (my !== seq) return;
    paint(r, now);
  }
  function paint(r, now) {
    box.replaceChildren();
    const q = encodeURIComponent(`${now.title || ''} ${String(now.artist || '').split(/\s*;\s*/)[0]}`.trim());
    if (!r || !r.found) {
      sub.textContent = 'From MusicBrainz';
      box.append(note(`${now.title || 'This song'} isn’t on MusicBrainz (or not under this title). `, link('Search there', `https://musicbrainz.org/search?type=recording&query=${q}`)));
      return;
    }
    const n = r.samples.length, m = r.sampledBy.length;
    sub.textContent = n || m ? [n ? `${n} sample${n === 1 ? '' : 's'}` : '', m ? `sampled ${m}×` : ''].filter(Boolean).join(' · ') : 'From MusicBrainz';
    if (!n && !m) {
      box.append(note('MusicBrainz doesn’t know of any samples in this song, or of it. ', link('Add one there', r.recording.url)));
      return;
    }
    if (n) box.append(group('Samples', 'This song uses', r.samples));
    if (m) box.append(group('Sampled by', 'Songs that use this one', r.sampledBy));
    box.append(h('p', { className: 'smp-foot' }, link('See it on MusicBrainz', r.recording.url)));
    markOwned();
  }
  function group(title, hint, items) {
    const wrap = h('section', { className: 'rl-sec smp-sec' }, h('h4', { className: 'rl-h', textContent: title, title: hint }));
    const ol = h('ol', { className: 'rl-songs' });
    items.forEach((x, i) => {
      const rel = x.kind === 'release';
      const meta = [x.artist, x.year, rel ? 'whole release' : '', x.parts.length ? x.parts.join(', ') : ''].filter(Boolean).join(' · ');
      const li = h('li', { className: `rl-song smp-row${rel ? ' rel' : ''}${i >= 6 ? ' rl-x hidden' : ''}`, tabIndex: 0, title: rel ? `Open ${x.title} on MusicBrainz` : `Play ${x.title}` },
        h('span', { className: 'rl-ph smp-ph', innerHTML: rel ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h2l2-6 3 12 3-9 2 3h4"/></svg>' }),
        h('span', { className: 'rl-st' }, h('b', { textContent: x.title || 'Untitled' }), h('i', { textContent: meta })),
        h('span', { className: 'rl-d', textContent: clock(x.length) }));
      li.smp = x;
      const go = () => (rel ? open(`https://musicbrainz.org/release/${x.id}`) : play(x, li));
      li.onclick = go;
      li.onkeydown = (e) => { if (e.key === 'Enter') go(); };
      ol.append(li);
    });
    wrap.append(ol);
    if (items.length > 6) { const b = h('button', { type: 'button', className: 'link-btn rl-more', textContent: `+ ${items.length - 6} more` }); b.onclick = () => { for (const x of ol.querySelectorAll('.rl-x')) x.classList.remove('hidden'); b.remove(); }; wrap.append(b); }
    return wrap;
  }
  // Your own copy of a song, by its title and artist.
  async function ownCopy(x) {
    try {
      const { tracks } = await window.Player.library();
      const t = norm(x.title), a = norm(String(x.artist || '').split(/\s*(?:;|,|&| feat\.?| ft\.?)\s*/i)[0]);
      return (tracks || []).find((s) => norm(s.title) === t && (!a || norm(s.artist).includes(a) || norm(s.albumArtist).includes(a))) || null;
    } catch { return null; }
  }
  async function markOwned() {
    const my = seq;
    for (const li of box.querySelectorAll('.smp-row:not(.rel)')) {
      const t = await ownCopy(li.smp);
      if (my !== seq) return;
      if (!t) continue;
      li.classList.add('own');
      li.title = `Play ${li.smp.title} (yours)`;
      const ph = li.querySelector('.smp-ph');
      if (window.Player.cover) Promise.resolve(window.Player.cover(t.path)).then((u) => { if (u) { ph.innerHTML = ''; ph.style.backgroundImage = `url("${u}")`; ph.classList.add('pic'); } }).catch(() => {});
    }
  }
  async function play(x, li) {
    const own = await ownCopy(x);
    if (own) { window.Player.playTracks([own], 0); return; }
    li.classList.add('busy');
    try {
      const rows = await window.api.musicSearch(`${String(x.artist || '').split(/\s*;\s*/)[0]} ${x.title}`.trim(), 'songs', 'youtube');
      const t = norm(x.title);
      const hit = (rows || []).find((r) => r.url && norm(r.title) === t) || (rows || []).find((r) => r.url);
      if (!hit) { window.Player.toast(`Couldn’t find ${x.title} to play.`); return; }
      const item = typeof playItem === 'function' ? playItem(hit) : hit;
      window.Player.play(item, [item], 0);
    } catch (e) {
      window.Player.toast(errText(e));
    } finally { li.classList.remove('busy'); }
  }
  // The song changes: Samples follows (only while it's open).
  setInterval(() => { const id = (window.Player && window.Player.songId) || ''; if (sec.open && id !== shownFor) load(); }, 800);
  window.Samples = { reload: () => load(true, true) };
})();
