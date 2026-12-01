// "Soulseek · lossless FLAC" and "Soulseek · MP3 320 kbps" in the Music Downloader: the song or
// album comes from Soulseek, the file-sharing network, where people share their own copies (CD rips,
// hi-res, vinyl), and from YouTube Music when Soulseek can't deliver (main.js slsk-auto).
//   SlskAuto.show(line, mode, target)  the line under the format: what's on offer (bit depth and sample
//                                      rate, or bitrate) and from how many people
//   SlskAuto.peek(mode, target)        that search's result (kept for the download)
//   SlskAuto.ensureSignedIn()          signs in first (the dialog below) → true when ready
(() => {
  const api = window.api;
  if (!api || !api.slskPeek) return;
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const LABEL = 'Soulseek · lossless FLAC';

  // ---------- Signing in ----------
  let open = null;
  async function ensureSignedIn() {
    let st = null;
    try { st = await api.slskStatus(); } catch { st = null; }
    if (st && st.configured) return true;
    return dialog();
  }
  function dialog() {
    if (open) return open;
    open = new Promise((resolve) => {
      const shade = h('div', { className: 'te-shade' });
      const user = h('input', { type: 'text', maxLength: 30, autocomplete: 'off', spellcheck: false, placeholder: 'Any name nobody has taken' });
      const pass = h('input', { type: 'password', maxLength: 100, autocomplete: 'new-password' });
      const note = h('p', { className: 'hint small te-note' });
      const go = h('button', { type: 'button', className: 'primary', textContent: 'Sign in' });
      const cancel = h('button', { type: 'button', className: 'ghost', textContent: 'Not now' });
      const li = (b, t) => h('li', {}, h('b', { textContent: b }), ` ${t}`);
      const dlg = h('div', { className: 'te-dlg ssi', role: 'dialog' },
        h('div', { className: 'te-h' }, h('b', { textContent: 'Sign in to Soulseek' }),
          h('span', { className: 'te-sub', textContent: 'Soulseek is a free file-sharing network: people share music from their own collections, often as lossless FLAC. Nabbit finds the best copy there for you.' })),
        h('p', { className: 'ssi-new' }, h('b', { textContent: 'New to Soulseek? ' }), 'Pick any username that isn’t taken and a password: your account is made the first time you sign in. No email, nothing to confirm.'),
        h('p', { className: 'ssi-warn' }, h('b', { textContent: 'Write your password down. ' }), 'There’s no email, so there’s no way to reset it. Lose it and the username is gone for good.'),
        h('div', { className: 'te-grid' }, h('label', { className: 'te-f' }, 'Username', user), h('label', { className: 'te-f' }, 'Password', pass)),
        h('div', { className: 'ssi-know' }, h('div', { className: 'ssi-kh', textContent: 'Good to know' }), h('ul', {},
          li('Speeds vary.', 'Files come straight from other people’s computers: some are fast, some slow, and some wait in their queue first.'),
          li('Quality varies.', 'Copies are what people made themselves: CD rips, hi-res downloads, vinyl recordings (with the crackle), now and then a mislabelled one. Nabbit shows what’s on offer and picks the best match.'),
          li('Some downloads fail.', 'Nabbit doesn’t share any of your files, and some people only send to users who share. When Soulseek can’t deliver, Nabbit gets the original file from YouTube Music instead.'),
          li('Your IP address is visible', 'to the people you download from, as on any peer-to-peer network.'))),
        note, h('div', { className: 'te-acts' }, cancel, go));
      const done = (ok) => { shade.remove(); dlg.remove(); removeEventListener('keydown', key, true); open = null; resolve(ok); };
      const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } else if (e.key === 'Enter' && document.activeElement !== go && document.activeElement !== cancel) { e.preventDefault(); go.click(); } };
      cancel.onclick = () => done(false);
      shade.onclick = () => done(false);
      go.onclick = async () => {
        const u = user.value.trim(), p = pass.value;
        if (!u || !p) { note.textContent = 'Type a username and a password.'; return; }
        go.disabled = true; note.textContent = 'Signing in…'; note.classList.remove('bad');
        try {
          const r = await api.slskAccount({ username: u, password: p });
          if (!r || !r.online) throw new Error('Couldn’t sign in.');
          done(true);
          if (window.Player && window.Player.toast) window.Player.toast(`Signed in to Soulseek as ${u}`);
        } catch (e) {
          let t = errText(e);
          if (/Wrong password/i.test(t)) t = 'That username is taken (or that’s the wrong password for it). Try another username.';
          note.textContent = t; note.classList.add('bad');
          go.disabled = false;
        }
      };
      addEventListener('keydown', key, true);
      document.body.append(shade, dlg);
      user.focus();
    });
    return open;
  }

  // ---------- What's on offer ----------
  // kind: 'flac' (Soulseek · lossless FLAC) or 'mp3' (Soulseek · MP3 320 kbps).
  const peeks = new Map(); // mode|kind|target → promise of the main-process answer
  const picks = new Map(); // mode|kind|target → the quality you picked (a chip's text)
  const keyOf = (mode, t, kind) => JSON.stringify([mode, kind || 'flac', t.artist || '', t.title || '', t.album || '', t.length || 0, t.tracks || 0]);
  function peek(mode, target, kind) {
    const k = keyOf(mode, target, kind);
    const c = peeks.get(k);
    if (c) return c;
    const p = api.slskPeek(mode, target, kind || 'flac').catch((e) => ({ error: errText(e) }));
    peeks.set(k, p);
    p.then((r) => { if (!r || r.error || r.signedOut) peeks.delete(k); });
    return p;
  }
  // 88.2 kHz and up: most such copies are recorded from vinyl (crackle and all): those chips say so.
  const VINYL = 88200;
  // The starting pick: the quality the most people have (more sources: faster, and less likely to fail);
  // on a tie, the better one. Any chip can be picked instead.
  const startPick = (offers) => (offers.reduce((best, o) => (!best || o.users > best.users ? o : best), null) || {}).text || '';
  /** The quality picked for this song / album ('' = none shown yet: the best there is). */
  const choice = (mode, target, kind) => picks.get(keyOf(mode, target, kind)) || '';
  let seq = 0;
  async function show(line, mode, target, fallbackText, kind = 'flac') {
    const my = ++seq;
    line.dataset.seq = String(my);
    line.classList.remove('hidden', 'warn');
    line.textContent = '';
    const paint = (...kids) => { if (line.dataset.seq === String(my)) { line.textContent = ''; line.append(...kids); } };
    const back = `YouTube Music’s original file${fallbackText ? ` (${fallbackText})` : ''}`;
    const again = () => show(line, mode, target, fallbackText, kind);
    let st = null;
    try { st = await api.slskStatus(); } catch { st = null; }
    if (!st || !st.configured) {
      const b = h('button', { type: 'button', className: 'link-btn', textContent: 'Sign in' });
      b.onclick = async () => { if (await dialog()) again(); };
      paint('Soulseek: ', b, ' to see what quality is available.');
      return;
    }
    paint(`Soulseek: looking for ${kind === 'mp3' ? 'MP3 320' : 'lossless'} copies…`);
    const r = await peek(mode, target, kind);
    if (line.dataset.seq !== String(my)) return;
    if (!r || r.error) { paint(`Soulseek: ${r && r.error ? r.error : 'couldn’t look'}. Get ${mode === 'songs' ? 'song' : 'album'} tries again, else ${back}.`); return; }
    if (r.signedOut) return again();
    if (r.none) { paint(`Soulseek: no ${kind === 'mp3' ? 'MP3 320 ' : ''}copies found, so this one comes from ${back}.`); return; }
    const offers = r.offers || [];
    const k = keyOf(mode, target, kind);
    if (!offers.some((o) => o.text === picks.get(k))) picks.set(k, startPick(offers));
    // One chip per quality, best first: "FLAC  24-bit / 96 kHz  ×2". Click one to get that copy.
    const chips = h('span', { className: 'ssa-chips', role: 'radiogroup', ariaLabel: 'Quality to download' });
    const sync = () => { for (const c of chips.children) { const on = c.dataset.q === picks.get(k); c.classList.toggle('on', on); c.setAttribute('aria-checked', String(on)); } };
    for (const o of offers) {
      const [fmt, ...rest] = String(o.text).split(' · ');
      const vinyl = o.lossless && o.rate >= VINYL;
      const who = `${o.users} ${o.users === 1 ? 'person has' : 'people have'} it like this`;
      const c = h('button', { type: 'button', className: `ssa-o${vinyl ? ' vinyl' : ''}`, role: 'radio',
        title: vinyl ? `${who}. Most ${rest.slice(-1)[0] || 'high sample rate'} copies are vinyl recordings: the record's own sound, surface noise and crackle included.` : who },
        h('b', { textContent: fmt }), rest.length ? ` ${rest.join(' / ')}` : '', vinyl ? h('em', { textContent: 'vinyl?' }) : null, h('i', { textContent: `×${o.users}` }));
      c.dataset.q = o.text;
      c.onclick = () => { picks.set(k, o.text); sync(); };
      chips.append(c);
    }
    sync();
    const sub = [mode === 'albums' && r.tracks ? `${r.tracks} files` : '', `else ${back}`].filter(Boolean).join(' · ');
    paint(h('span', { className: 'ssa-row' }, h('span', { className: 'ssa-k', textContent: 'Soulseek' }), chips, h('span'), h('span', { className: 'ssa-fb', textContent: sub })));
    line.title = `${r.users} ${r.users === 1 ? 'person shares' : 'people share'} “${r.name}”. Pick a quality; Nabbit gets a copy like that.`;
  }
  const hide = (line) => { seq++; line.dataset.seq = ''; line.classList.add('hidden'); line.textContent = ''; line.title = ''; };

  window.SlskAuto = { LABEL, ensureSignedIn, dialog, peek, show, hide, choice };
})();
