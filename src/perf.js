// Performance mode (Settings → Appearance, or the status bar): one switch for gaming. While it's on:
// no animations or effects (Reduce effects), nothing looked up online by itself (Data saver), Nabbit
// takes a nap (hidden), and the play bar's meters, scope and the vinyl stop drawing. Your own settings
// stay as they are; turning it off puts everything back. It can also come on by itself while a game runs
// (any Steam game, or a game from your game playlists), and goes off when you quit it.
(() => {
  const $ = (id) => document.getElementById(id);
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v === '1'; } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* not kept */ } };
  let manual = get('nabbit.perf', false), auto = get('nabbit.perfAuto', true), game = '', gameExe = '', gameWhy = '';
  const active = () => manual || (auto && !!game);

  function apply() {
    const on = active();
    document.documentElement.classList.toggle('perf-mode', on);
    if (window.NabbitLite) window.NabbitLite.perf = on;
    const a = $('st-perf'), b = $('st-perf-auto');
    if (a) a.checked = manual;
    if (b) b.checked = auto;
    const note = $('st-perf-note');
    if (note) {
      note.textContent = on && !manual ? `On now: ${game} is running (it goes off when you quit).` : on ? 'On.' : auto ? 'Off (comes on by itself while a game runs).' : 'Off.';
      // Taken for a game but isn't one: never again.
      if (on && !manual && gameWhy === 'game' && gameExe) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'link-btn'; b.textContent = `${gameExe} isn't a game`;
        b.onclick = async () => { const l = await window.api.perfLists(); await window.api.perfLists({ ignore: [...l.ignore, gameExe] }); game = ''; gameExe = ''; apply(); paintApps(); };
        note.append(' ', b);
      }
    }
    // The status bar: a reminder while it's on (click to turn it off).
    const st = $('lp-st-perf');
    if (st) { st.classList.toggle('hidden', !on); st.title = on && !manual ? `Performance mode (${game} is running): click to turn it off for now` : 'Performance mode: click to turn it off'; }
  }
  if ($('st-perf')) $('st-perf').addEventListener('change', (e) => { manual = e.target.checked; set('nabbit.perf', manual); apply(); });
  if ($('st-perf-auto')) $('st-perf-auto').addEventListener('change', (e) => { auto = e.target.checked; set('nabbit.perfAuto', auto); watch(); apply(); });
  // The status bar's reminder: off (a game's turn of it: off until that game's quit).
  const pill = $('lp-st-perf');
  if (pill) pill.addEventListener('click', () => { if (manual) { manual = false; set('nabbit.perf', false); } else game = ''; apply(); });

  function watch() { if (window.api && window.api.perfWatch) window.api.perfWatch(auto).catch(() => {}); }
  if (window.api && window.api.onPerfGame) window.api.onPerfGame((d) => { game = d && d.on ? d.name || 'A game' : ''; gameExe = (d && d.exe) || ''; gameWhy = (d && d.why) || ''; apply(); });

  // Apps that turn it on too (an editor, a stream, anything heavy), and programs it took for games.
  async function paintApps() {
    const box = $('st-perf-apps');
    if (!box || !window.api || !window.api.perfLists) return;
    let l;
    try { l = await window.api.perfLists(); } catch { return; }
    box.textContent = '';
    const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const chip = (exe, list, label) => {
      const c = h('span', 'st-perf-chip', exe.replace(/\.exe$/, ''));
      c.title = `${exe} (${label})`;
      const x = h('button', '', '✕');
      x.type = 'button'; x.setAttribute('aria-label', `Remove ${exe}`);
      x.onclick = async () => { await window.api.perfLists({ [list]: l[list].filter((e) => e !== exe) }); paintApps(); };
      c.append(x);
      return c;
    };
    const row = h('div', 'st-perf-row');
    row.append(h('span', 'st-perf-k', 'Also while these run'));
    for (const e of l.apps) row.append(chip(e, 'apps', 'turns Performance mode on'));
    const add = h('button', 'ghost small', '+ A running program…');
    add.type = 'button';
    add.onclick = () => pick(add, l);
    row.append(add);
    box.append(row);
    if (l.ignore.length) {
      const r2 = h('div', 'st-perf-row');
      r2.append(h('span', 'st-perf-k', 'Not games'));
      for (const e of l.ignore) r2.append(chip(e, 'ignore', 'never turns it on'));
      box.append(r2);
    }
  }
  async function pick(btn, l) {
    for (const m of document.querySelectorAll('.st-perf-menu')) m.remove();
    const m = document.createElement('div');
    m.className = 'lp-ctx st-perf-menu';
    m.setAttribute('role', 'menu');
    m.textContent = 'Looking…';
    document.body.append(m);
    const place = () => { const r = btn.getBoundingClientRect(), mr = m.getBoundingClientRect(); m.style.left = `${Math.max(4, Math.min(r.left, innerWidth - mr.width - 8))}px`; m.style.top = `${Math.min(r.bottom + 4, innerHeight - mr.height - 8)}px`; };
    place();
    const close = (e) => { if (!m.contains(e.target) && e.target !== btn) { m.remove(); removeEventListener('pointerdown', close, true); } };
    addEventListener('pointerdown', close, true);
    let r;
    try { r = await window.api.gamesRunning({ apps: true }); } catch { r = { procs: [] }; }
    m.textContent = '';
    const procs = (r.procs || []).filter((p) => !l.apps.includes(p.exe));
    if (!procs.length) m.append(Object.assign(document.createElement('div'), { className: 'lp-ctx-h', textContent: 'Nothing else running to add' }));
    for (const p of procs) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'lp-ctx-i'; b.setAttribute('role', 'menuitem');
      b.textContent = p.title ? `${p.title} · ${p.exe}` : p.exe;
      b.onclick = async () => { m.remove(); removeEventListener('pointerdown', close, true); await window.api.perfLists({ apps: [...l.apps, p.exe], ignore: l.ignore.filter((e) => e !== p.exe) }); paintApps(); };
      m.append(b);
    }
    place();
  }
  paintApps();
  watch();
  apply();
  window.NabbitPerf = { get on() { return active(); }, get game() { return game; }, set manual(v) { manual = !!v; set('nabbit.perf', manual); apply(); } };
})();
