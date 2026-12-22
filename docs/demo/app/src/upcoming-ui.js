// Coming soon and the watch list (Player → Nabbit Home → Coming soon; main.js: upcoming, watch-*).
// Nabbit Home builds the section (nabbit-home.js, with Upcoming.fill); this keeps the watch list (the
// artists you get a notification for when they announce something, and the day it's out), its panel,
// and the Watch button in the artist panel. A notification's click brings you to the section.
(() => {
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/^Dagnabbit! /, '');
  const toast = (m) => { if (window.Player && window.Player.toast) window.Player.toast(m); };
  let list = [], notify = true, loading = null;
  const subs = new Set();
  const emit = () => { for (const f of subs) { try { f(); } catch { /* one listener */ } } };
  function load() {
    if (!loading) loading = (window.api.watchGet ? window.api.watchGet() : Promise.resolve({ artists: [], notify: true })).then((r) => { list = r.artists || []; notify = r.notify !== false; emit(); }).catch(() => {});
    return loading;
  }
  const isWatched = (name) => list.some((x) => norm(x) === norm(name));
  async function save(next, nt = notify) {
    const r = await window.api.watchSet({ artists: next, notify: nt });
    list = r.artists; notify = r.notify;
    emit();
  }
  async function toggle(name) {
    await load();
    const on = isWatched(name);
    await save(on ? list.filter((x) => norm(x) !== norm(name)) : [...list, name]);
    toast(on ? `Not watching ${name}` : `Watching ${name}: you'll hear when they announce something`);
    return !on;
  }

  // ----- The panel: who you watch, add or remove, notifications on or off -----
  function openPanel(suggest = []) {
    document.querySelector('.wl-pop')?.remove();
    const pop = h('div', { className: 'wl-pop', role: 'dialog', ariaLabel: 'Watch list' });
    const close = () => { pop.remove(); document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onOut, true); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const onOut = (e) => { if (!pop.contains(e.target)) close(); };
    const x = h('button', { type: 'button', className: 'wl-x', ariaLabel: 'Close', textContent: '×' });
    x.onclick = close;
    const nt = h('input', { type: 'checkbox', checked: notify });
    nt.onchange = () => save(list, nt.checked).catch((e) => toast(errText(e)));
    const inp = h('input', { type: 'text', className: 'wl-in', placeholder: 'Add an artist…', maxLength: 200 });
    const add = h('button', { type: 'button', className: 'ghost small', textContent: 'Add' });
    const doAdd = async () => { const n = inp.value.trim(); if (!n) return; inp.value = ''; if (!isWatched(n)) await save([...list, n]).catch((e) => toast(errText(e))); };
    add.onclick = doAdd;
    inp.onkeydown = (e) => { if (e.key === 'Enter') doAdd(); };
    const ul = h('ul', { className: 'wl-list' }), sug = h('div', { className: 'wl-sug' });
    const paint = () => {
      ul.replaceChildren(...(list.length ? list.map((n) => {
        const rm = h('button', { type: 'button', className: 'wl-rm', title: `Stop watching ${n}`, ariaLabel: `Stop watching ${n}`, textContent: '×' });
        rm.onclick = () => save(list.filter((y) => y !== n)).catch((e) => toast(errText(e)));
        return h('li', {}, h('span', { textContent: n }), rm);
      }) : [h('li', { className: 'wl-none', textContent: 'No one yet.' })]));
      const left = suggest.filter((n) => !isWatched(n)).slice(0, 10);
      sug.replaceChildren(...(left.length ? [h('span', { className: 'wl-k', textContent: 'Your top artists' }), ...left.map((n) => { const b = h('button', { type: 'button', className: 'chip wl-chip', textContent: `+ ${n}` }); b.onclick = () => save([...list, n]).catch((e) => toast(errText(e))); return b; })] : []));
    };
    subs.add(paint);
    const _close = close;
    pop.append(h('div', { className: 'wl-head' }, h('b', { textContent: 'Watch list' }), x),
      h('p', { className: 'wl-note', textContent: 'Nabbit checks MusicBrainz every 6 hours and tells you when these artists announce a release, and again the day it’s out.' }),
      h('label', { className: 'wl-nt' }, nt, h('span', { textContent: 'Windows notifications' })),
      h('div', { className: 'wl-add' }, inp, add), ul, sug);
    document.body.append(pop);
    paint();
    setTimeout(() => { document.addEventListener('keydown', onKey, true); document.addEventListener('pointerdown', onOut, true); inp.focus(); }, 0);
    const obs = new MutationObserver(() => { if (!pop.isConnected) { subs.delete(paint); obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
    return _close;
  }

  // ----- The section's tiles (Nabbit Home gives its own tile maker) -----
  // items: from main.js upcoming. A release that's out opens on YouTube Music (found by name); one
  // still to come opens on MusicBrainz.
  async function openItem(it) {
    if (!it.out) { window.api.openExternal(`https://musicbrainz.org/release/${it.id}`); return; }
    try {
      const rows = await window.api.musicSearch(`${String(it.artist).split(/\s*(?:&|,| feat\.? )\s*/i)[0]} ${it.title}`, 'albums', 'youtube');
      const hit = (rows || []).find((r) => r.url && norm(r.title) === norm(it.title)) || null;
      if (hit && window.Sources) { window.Sources.openAlbum('youtube', hit); return; }
    } catch { /* on MusicBrainz then */ }
    window.api.openExternal(`https://musicbrainz.org/release/${it.id}`);
  }
  function cover(it) {
    const img = h('img', { src: it.cover, alt: '', loading: 'lazy' });
    img.onerror = () => { const b = h('span', { className: 'nh-blank', textContent: (it.title || '?').slice(0, 1).toUpperCase() }); img.replaceWith(b); };
    return img;
  }
  // ◉ on a tile when you watch its artist (again whenever the watch list changes).
  function mark(tileEl) {
    const it = tileEl.upItem;
    const on = !!it && String(it.artist).split(/\s*(?:&|,| x | feat\.? | and )\s*/i).some(isWatched);
    tileEl.classList.toggle('up-watched', on);
    return on;
  }
  subs.add(() => { for (const t of document.querySelectorAll('.up-tile')) mark(t); });
  function decorate(tileEl, it) {
    const art = tileEl.querySelector('.ap-art');
    if (art) art.append(h('span', { className: `up-when${it.out ? ' out' : ''}`, textContent: it.out ? 'Out now' : it.when }));
    tileEl.upItem = it;
    const watched = mark(tileEl);
    tileEl.title = `${it.title} · ${it.artist} · ${it.kind} · ${it.out ? `out ${it.date}` : `out ${it.date} (${it.when})`}${watched ? ' · you watch them' : ''}\n${it.out ? 'Open it' : 'See it on MusicBrainz'}`;
  }

  // A notification's click: to Nabbit Home's Coming soon.
  if (window.api.onOpenUpcoming) window.api.onOpenUpcoming(() => {
    if (window.Player && window.Player.toPlayer) window.Player.toPlayer();
    if (window.Sources && window.Sources.get() !== 'home') window.Sources.set('home');
    let n = 0;
    const find = () => { const s = document.querySelector('[data-part="upcoming"]'); if (s) s.scrollIntoView({ block: 'start', behavior: 'smooth' }); else if (n++ < 20) setTimeout(find, 250); };
    find();
  });

  window.Upcoming = { load, list: () => list.slice(), isWatched, toggle, openPanel, onChange: (f) => { subs.add(f); return () => subs.delete(f); }, openItem, cover, decorate };
  load();
})();
