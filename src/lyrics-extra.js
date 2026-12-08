// Lyrics translated and in Latin letters (the Lyrics panel's 文A button): under each line, its
// translation into your language, its romanization (Japanese, Korean, Chinese, Russian … written in
// Latin letters), or both. Your choice is kept, and new songs' lyrics get it too (with Data saver, only
// when you press the button). main.js asks Google Translate ('lyrics-translate'); lines that already read
// the same (lyrics in your language, or already in Latin letters) get nothing under them. Full-screen
// lyrics show them too (lyrics-full.js copies them).
(() => {
  const $ = (id) => document.getElementById(id);
  const box = $('lp-lyrics'), sum = document.querySelector('#lp-sec-lyrics > summary');
  if (!box || !sum || !window.api || !window.api.lyricsTranslate) return;
  const KEY = 'nabbit.lyricsExtra';
  const MODES = [['off', 'Off'], ['tr', 'Translation'], ['rm', 'Romanization'], ['both', 'Both']];
  let mode = 'off';
  try { mode = localStorage.getItem(KEY) || 'off'; } catch { /* default */ }
  if (!MODES.some(([v]) => v === mode)) mode = 'off';
  const to = String(navigator.language || 'en').split('-')[0].toLowerCase() || 'en';
  const LANGS = (() => { try { return new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }); } catch { return null; } })();

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'lyx-b';
  btn.textContent = '文A';
  btn.setAttribute('aria-haspopup', 'menu');
  const paintBtn = () => {
    btn.classList.toggle('on', mode !== 'off');
    btn.title = `Translation and romanization: ${MODES.find(([v]) => v === mode)[1]}`;
    btn.setAttribute('aria-label', btn.title);
  };
  paintBtn();
  // In the heading, before the full-screen button (the heading opens and closes the panel: not this).
  sum.insertBefore(btn, sum.querySelector('.fsl-open, .fsl-btn') || null);
  let menu = null;
  const closeMenu = () => { if (menu) { menu.remove(); menu = null; } };
  btn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (menu) { closeMenu(); return; }
    menu = document.createElement('div');
    menu.className = 'lp-ctx lyx-menu';
    for (const [v, label] of MODES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `lp-ctx-i${v === mode ? ' on' : ''}`;
      b.textContent = label;
      b.onclick = () => { closeMenu(); set(v, true); };
      menu.append(b);
    }
    document.body.append(menu);
    const r = btn.getBoundingClientRect();
    menu.style.left = `${Math.max(6, Math.min(innerWidth - menu.offsetWidth - 6, r.right - menu.offsetWidth))}px`;
    menu.style.top = `${Math.min(innerHeight - menu.offsetHeight - 6, r.bottom + 4)}px`;
  });
  document.addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target) && e.target !== btn) closeMenu(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  function set(v, asked) {
    mode = v;
    try { localStorage.setItem(KEY, v); } catch { /* not kept */ }
    paintBtn();
    apply(asked);
  }

  // The lines (their own text, not what's been added), and what they got.
  const linesOf = () => [...box.querySelectorAll('p.lp-ly')];
  const textOf = (p) => { const t = p.querySelector('.lp-ly-t'); return (t ? t.textContent : p.textContent).trim(); };
  const sameish = (a, b) => String(a).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === String(b).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  let got = null, gotFor = '', seq = 0;
  function clear() { for (const x of box.querySelectorAll('.lp-ly-x, .lyx-note')) x.remove(); }
  function paint() {
    clear();
    if (mode === 'off' || !got) return;
    const ps = linesOf();
    if (ps.length !== got.translation.length) return;
    const own = got.lang && got.lang.split('-')[0] === String(got.to || to).split('-')[0];
    let any = false;
    ps.forEach((p, i) => {
      const orig = textOf(p);
      if (!orig || orig === '♪') return;
      const rm = got.romanization[i], tr = got.translation[i];
      if ((mode === 'rm' || mode === 'both') && rm && !sameish(rm, orig)) { const e = document.createElement('span'); e.className = 'lp-ly-x rm'; e.textContent = rm; p.append(e); any = true; }
      if ((mode === 'tr' || mode === 'both') && tr && !own && !sameish(tr, orig)) { const e = document.createElement('span'); e.className = 'lp-ly-x tr'; e.textContent = tr; p.append(e); any = true; }
    });
    if (!any) {
      const n = document.createElement('p');
      n.className = 'lp-nolyr lyx-note';
      const lang = got.lang && LANGS ? (() => { try { return LANGS.of(got.lang); } catch { return got.lang; } })() : '';
      n.textContent = mode === 'rm' ? `Already in Latin letters${lang ? ` (${lang})` : ''}.` : `Already in your language${lang ? ` (${lang})` : ''}.`;
      box.prepend(n);
    }
  }
  async function apply(asked = false) {
    if (mode === 'off') { clear(); return; }
    const ps = linesOf();
    const lines = ps.map(textOf);
    if (!lines.some((x) => x && x !== '♪')) { clear(); return; }
    const sig = `${to}|${lines.join('\n')}`;
    if (got && gotFor === sig) { paint(); return; }
    // Data saver: only when you ask (the button), not by itself with each song.
    if (!asked && window.NabbitLite && window.NabbitLite.dataSaver) return;
    const mine = ++seq;
    btn.classList.add('busy');
    const r = await window.api.lyricsTranslate(lines.map((x) => (x === '♪' ? '' : x)), to).catch(() => null);
    if (mine !== seq) return;
    btn.classList.remove('busy');
    if (!r) { btn.title = "Couldn't reach Google Translate just now"; return; }
    if (r.error) btn.title = `Translation: ${r.error}`;
    got = r; gotFor = sig;
    paint();
  }
  // New lyrics (a new song): theirs, once they're in.
  document.addEventListener('nabbit-lyrics', () => { got = null; gotFor = ''; apply(false); });

  // ---------- Settings → Lyrics translation ----------
  const svc = $('st-lyrtr-svc'), keyIn = $('st-lyrtr-key'), urlIn = $('st-lyrtr-url'), toSel = $('st-lyrtr-to'), note = $('st-lyrtr-note');
  if (!svc || !window.api.lyricsTrGet) return;
  const CODES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'uk', 'tr', 'ar', 'hi', 'ja', 'ko', 'zh', 'id', 'vi', 'th', 'sv', 'da', 'fi', 'no', 'cs', 'el', 'he', 'ro', 'hu'];
  const nameOf = (c) => { try { return LANGS ? LANGS.of(c) : c; } catch { return c; } };
  toSel.append(new Option(`Your language (${nameOf(to)})`, ''));
  for (const c of CODES.sort((a, b) => nameOf(a).localeCompare(nameOf(b)))) toSel.append(new Option(nameOf(c), c));
  let st = { service: 'google', hasKey: false, url: '', to: '' };
  function paintSet() {
    svc.value = st.service;
    $('st-lyrtr-keyrow').classList.toggle('hidden', st.service === 'google');
    $('st-lyrtr-urlrow').classList.toggle('hidden', st.service !== 'libre');
    keyIn.placeholder = st.hasKey ? 'Saved (paste a new one to change it)' : st.service === 'libre' ? 'Its API key, if it needs one' : 'Paste your DeepL key';
    if (document.activeElement !== urlIn) urlIn.value = st.url;
    toSel.value = st.to;
    note.textContent = st.service === 'deepl' ? (st.hasKey ? 'Translations come from DeepL. Keys ending in :fx are the free plan.' : 'Get a free key at deepl.com → Sign up → API (free plan), then paste it here.')
      : st.service === 'libre' ? (st.url ? `Translations come from ${st.url}.` : 'Put your LibreTranslate server’s address.') : '';
  }
  const again = () => { got = null; gotFor = ''; if (mode !== 'off') apply(true); };
  const save = async (o) => { try { st = await window.api.lyricsTrSet(o); } catch { /* as it was */ } paintSet(); again(); };
  svc.addEventListener('change', () => save({ service: svc.value }));
  toSel.addEventListener('change', () => save({ to: toSel.value }));
  keyIn.addEventListener('change', () => { const v = keyIn.value; keyIn.value = ''; save({ key: v }); });
  urlIn.addEventListener('change', () => save({ url: urlIn.value }));
  window.api.lyricsTrGet().then((x) => { if (x && x.service) st = x; paintSet(); }).catch(() => paintSet());
})();
