// Video Downloader: what to save and the downloads. One link (its card), several links or a playlist
// (a list to pick from) get the same few choices with their sizes, extras for this download, and
// "Choose exactly…" for the dropdowns. What's downloading is listed at the bottom of the page, a few at
// a time; each is an ordinary job (shown under "Now" in the Recent box too).
(() => {
  const $ = (id) => document.getElementById(id);
  if (!$('bq') || !$('vf')) return;
  const PARALLEL = 2;
  const make = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});
  const isVideo = () => !$('download').classList.contains('music');
  const onPage = () => $('download').classList.contains('active') && isVideo();
  const clean = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const clock = (s) => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
  const isYt = (u) => /^https?:\/\/([\w-]+\.)?(youtube\.com|youtu\.be)\//i.test(u || '');

  // ---------- Links ----------
  const links = (text) => [...new Set(String(text).split(/[\s,]+/).filter((s) => /^https?:\/\/\S+\.\S+/i.test(s)))];
  // A link that is a list by itself (a video that's also in a playlist: Settings decides).
  const isList = (u) => (/^https?:\/\/([\w-]+\.)?youtube\.com\/(playlist\?|@[^/?#]+\/?(videos|shorts|streams|playlists)?\/?([?#]|$)|(channel|c|user)\/)/i.test(u))
    || /^https?:\/\/([\w-]+\.)?(vimeo\.com\/(showcase|channels)\/[^/]+\/?$|dailymotion\.com\/playlist\/|bilibili\.com\/.*\/(lists|channel)\/|soundcloud\.com\/[^/]+\/sets\/|twitch\.tv\/[^/]+\/(videos|clips))/i.test(u);
  const takes = (text) => {
    const l = links(text);
    return l.length > 1 || (l.length === 1 && (isList(l[0]) || !!(window.VideoDl && window.VideoDl.wholePlaylist(l[0]))));
  };

  // ---------- The choices ----------
  // rate: MB a minute, for a list (its videos aren't looked up one by one, so their sizes are about right).
  const PICKS = [
    { key: 'best', name: 'Best', quality: 'best', max: 0, rate: 60 },
    { key: '1080', name: '1080p', quality: '1080', max: 1080, rate: 24 },
    { key: 'small', name: 'Small', quality: '720', max: 720, rate: 11 },
    { key: 'sound', name: 'Sound only', rate: 2.4 },
  ];
  const byKey = (k) => PICKS.find((p) => p.key === k) || PICKS[1];
  let pick = '1080';
  try { const s = localStorage.getItem('nabbit.videoPick'); if (PICKS.some((p) => p.key === s)) pick = s; } catch { /* 1080p */ }
  let shown = []; // the choices on the page: [{ ...PICKS[i], what, size, streams }]
  let cur = pick; // the one that's picked there (the saved one, when it's on offer)

  const formats = () => (typeof dlFormats !== 'undefined' ? dlFormats : null);
  const info = () => (typeof dlInfo !== 'undefined' ? dlInfo : null);
  const bytes = (n, about = true) => (n > 0 ? Formats.formatBytes({ bytes: n, estimated: about }) : '');
  function choicesForOne() {
    const p = formats(), seconds = (p && p.duration) || 0;
    const sound = { ...byKey('sound'), what: 'MP3', size: bytes((seconds * 320000) / 8) };
    if (!p) return [{ ...byKey('best'), what: 'MP4', size: '' }, { ...byKey('1080'), what: 'MP4', size: '' }, { ...byKey('small'), what: '720p · MP4', size: '' }, sound];
    if (!p.video.length) return [sound];
    const of = (key, max) => {
      const s = Formats.simplePick(p, max);
      const tall = s.height ? (s.height >= 2160 ? `${Math.round(s.height / 540)}K` : `${s.height}p`) : '';
      const ext = (s.merge || s.v.ext).toUpperCase();
      return { ...byKey(key), streams: s, what: [key === '1080' ? '' : tall, ext].filter(Boolean).join(' · '), size: s.size ? Formats.formatBytes(s.size) : '' };
    };
    const best = of('best', 0), out = [best], top = best.streams.height || 0;
    // Only the sizes it has: nothing taller than it is, nothing twice.
    if (top > 1080) { const m = of('1080', 1080); if (m.streams.height > 720) out.push({ ...m, name: m.streams.height === 1080 ? '1080p' : `${m.streams.height}p` }); }
    const small = of('small', top > 720 ? 720 : 480);
    if (small.streams.height && small.streams.height < top) out.push(small);
    if (p.audio.length || best.streams.v.hasAudio) out.push(sound);
    return out;
  }
  function choicesForMany() {
    const min = many.items.filter((x) => !x.off).reduce((a, x) => a + (x.duration || 0), 0) / 60;
    return PICKS.map((p) => ({ ...p, what: { best: 'MP4', 1080: 'MP4', small: '720p · MP4', sound: 'MP3' }[p.key], size: bytes(min * p.rate * 1048576) }));
  }
  function setPick(key) {
    cur = pick = key;
    try { localStorage.setItem('nabbit.videoPick', key); } catch { /* none */ }
    if (exact) seedExact();
    paintChoices();
    if (many) for (const [x, el] of rowsOf) el.querySelector('.vf-s').textContent = sizeOf(x);
  }

  // ---------- Extras, for this download only (they start as in Settings → Video Downloader) ----------
  const EXTRAS = ['subs', 'chapters', 'sb'];
  function resetExtras() {
    const s = (window.VideoDl && window.VideoDl.settings) || {};
    for (const k of EXTRAS) $(`vf-x-${k}`).checked = !!s[k];
    $('vf-x-sb-t').textContent = s.sb && s.sbMode === 'mark' ? 'Mark sponsors' : 'Cut out sponsors';
    $('vf-x-part').checked = false;
    $('vf-from').value = '0:00';
    $('vf-to').value = formats() && formats().duration ? clock(formats().duration) : '';
    partSays('');
  }
  const extras = () => Object.fromEntries(EXTRAS.map((k) => [k, $(`vf-x-${k}`).checked]));
  // "1:05", "65", "1:02:03" → seconds (null: not a time)
  function seconds(t) {
    const s = String(t).trim().replace(/\./g, ':');
    if (!/^\d{1,6}(:\d{1,2}){0,2}$/.test(s)) return null;
    return s.split(':').reduce((a, n) => a * 60 + Number(n), 0);
  }
  function partSays(text, box = null) {
    $('vf-part-err').textContent = text || 'Only this part is downloaded.';
    $('vf-part-err').classList.toggle('bad', !!text);
    for (const id of ['vf-from', 'vf-to']) $(id).classList.toggle('bad', id === box);
    if (box) $(box).focus();
  }
  // The part to get: null (all of it), or { from, to }; false when what's typed isn't one.
  function part() {
    if (many || !$('vf-x-part').checked) return null;
    const len = (formats() && formats().duration) || 0;
    const from = seconds($('vf-from').value), to = $('vf-to').value.trim() ? seconds($('vf-to').value) : null;
    if (from === null) { partSays('Type a time like 1:05.', 'vf-from'); return false; }
    if (to === null && $('vf-to').value.trim()) { partSays('Type a time like 1:05.', 'vf-to'); return false; }
    if (len && from >= len) { partSays(`It's only ${clock(len)} long.`, 'vf-from'); return false; }
    if (to !== null && to <= from) { partSays('The end has to come after the start.', 'vf-to'); return false; }
    partSays('');
    const end = to === null || (len && to >= Math.floor(len)) ? null : to;
    return !from && end === null ? null : { from, to: end === null && len ? len : end };
  }
  for (const id of ['vf-from', 'vf-to']) $(id).addEventListener('input', () => partSays(''));
  $('vf-x-part').addEventListener('change', () => { paintChoices(); if ($('vf-x-part').checked) $('vf-from').select(); });

  // ---------- Choose exactly… (the dropdowns: renderer.js) ----------
  let exact = false, exactOwn = false; // exactOwn: a dropdown was changed, so none of the choices above is it
  function seedExact() {
    exactOwn = false;
    const c = shown.find((x) => x.key === cur);
    if (c && typeof setExact === 'function') setExact(c.streams || null, c.key === 'sound');
  }
  $('vf-exact').addEventListener('click', () => { exact = !exact; if (exact) seedExact(); paint(); });
  $('dl-options').addEventListener('change', (e) => { if (e.isTrusted || exact) { exactOwn = exact; paintChoices(); } });

  // ---------- Several links, or a playlist ----------
  let many = null; // { title, items: [{ url, title, duration, thumbnail, off }], left } while a list is open
  let seq = 0;
  const rowsOf = new Map();
  const sizeOf = (x) => (x.duration ? bytes((x.duration / 60) * byKey(cur).rate * 1048576) : '');
  function rowFor(x) {
    const li = make('li', x.off ? 'off' : ''), lab = make('label'), box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !x.off });
    box.addEventListener('change', () => { x.off = !box.checked; li.classList.toggle('off', x.off); paintChoices(); });
    lab.append(box, Object.assign(make('span', 'vf-n', x.title), { title: x.title }), make('span', 'vf-d', x.duration ? clock(x.duration) : ''), make('span', 'vf-s', sizeOf(x)));
    li.append(lab);
    rowsOf.set(x, li);
    return li;
  }
  // The links are looked up three at a time; the list fills as they answer.
  async function openMany(urls, whole = false) {
    const my = ++seq, answers = new Array(urls.length).fill(null);
    many = { title: '', items: [], left: urls.length };
    exact = false;
    rowsOf.clear();
    $('vf-list').textContent = '';
    if (typeof dlState === 'function') dlState('loading', urls.length > 1 ? `Looking up ${urls.length} links…` : 'Looking up the playlist…');
    resetExtras();
    paint();
    let next = 0;
    const work = async () => {
      while (next < urls.length && my === seq) {
        const i = next++, url = urls[i];
        let r;
        try { r = await window.api.batchResolve(url, whole); } catch (e) { r = { error: clean(e), playlist: null, items: [{ url, title: url, duration: 0 }] }; }
        if (my !== seq || !many) return;
        answers[i] = r;
        many.left--;
        // (In the order the links came, whichever answered first.)
        const have = new Set();
        many.items = answers.filter(Boolean).flatMap((a) => a.items).filter((x) => x && x.url && !have.has(x.url) && have.add(x.url));
        for (const x of many.items) if (!rowsOf.has(x)) rowFor(x);
        $('vf-list').replaceChildren(...many.items.map((x) => rowsOf.get(x)));
        paint();
      }
    };
    await Promise.all([work(), work(), work()]);
    if (my !== seq || !many) return;
    const only = urls.length === 1 ? answers[0] : null;
    if (only && (only.error || !only.items.length)) {
      close();
      if (typeof dlState === 'function') dlState('error', only.error || 'That playlist is empty.');
      return paint();
    }
    many.title = (only && only.playlist) || '';
    if (typeof dlState === 'function') dlState(null);
    paint();
  }
  $('vf-all').addEventListener('click', () => {
    const off = many.items.every((x) => !x.off);
    for (const [x, li] of rowsOf) { x.off = off; li.classList.toggle('off', off); li.querySelector('input').checked = !off; }
    paintChoices();
  });
  function close() { seq++; many = null; exact = false; rowsOf.clear(); $('vf-list').textContent = ''; }

  // ---------- The page ----------
  let paintedFor = null;
  function paint() {
    const one = isVideo() && !many && !!info() && !$('dl-card').classList.contains('hidden');
    if (one && paintedFor !== info()) { paintedFor = info(); exact = false; resetExtras(); }
    if (!one) paintedFor = null;
    const list = isVideo() && !!many && many.items.length > 0;
    $('vf').classList.toggle('hidden', !one && !list);
    $('vf-go').classList.toggle('hidden', !one && !list);
    $('vf-card-acts').classList.toggle('hidden', !one);
    $('vf-many').classList.toggle('hidden', !list);
    if (one) {
      $('vf-page').classList.toggle('hidden', !info().webpageUrl);
      $('vf-pic').classList.toggle('hidden', $('dl-thumb-btn').classList.contains('hidden') || !info().thumbnail);
      $('vf-whole').classList.toggle('hidden', !(window.VideoDl && window.VideoDl.inPlaylist($('dl-url').value.trim())));
    }
    $('download').classList.toggle('exact', exact && one);
    $('vf-exact').setAttribute('aria-expanded', String(exact));
    $('vf-exact').textContent = exact ? 'Hide the exact choices' : 'Choose exactly…';
    if (one || list) paintChoices();
    const words = window.VideoSearch && window.VideoSearch.isWords($('dl-url').value) && !links($('dl-url').value).length;
    $('dl-search').textContent = !isVideo() || words ? 'Search' : 'Go';
    $('bq').classList.toggle('hidden', !onPage() || !queue.length);
  }
  function paintChoices() {
    const one = !many;
    shown = one ? choicesForOne() : choicesForMany();
    cur = shown.some((c) => c.key === pick) ? pick : shown[0].key;
    const box = $('vf-picks'), had = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    box.replaceChildren(...shown.map((c) => {
      const b = make('button', 'vf-pick'), under = make('span');
      b.type = 'button';
      b.dataset.key = c.key;
      b.setAttribute('aria-pressed', String(c.key === cur && !(exact && exactOwn)));
      under.append(make('span', '', c.what), make('span', '', c.size));
      b.append(make('b', '', c.name), under);
      b.addEventListener('click', () => setPick(c.key));
      return b;
    }));
    if (had) { const b = box.querySelector(`[data-key="${had}"]`); if (b) b.focus(); }
    // What can't be done with this one isn't offered: a sound has no subtitles, a part no chapters.
    const yt = one ? isYt(info() && info().webpageUrl) : many.items.some((x) => isYt(x.url));
    const partial = one && $('vf-x-part').checked, sound = cur === 'sound' && !(exact && exactOwn);
    $('vf-x-subs-l').classList.toggle('hidden', sound || partial);
    $('vf-x-chapters-l').classList.toggle('hidden', sound || partial);
    $('vf-x-sb-l').classList.toggle('hidden', sound || partial || !yt);
    $('vf-x-part-l').classList.toggle('hidden', !one || !!(info() && info().isLive));
    $('vf-exact').classList.toggle('hidden', !one || !formats());
    $('vf-part').classList.toggle('hidden', !partial);
    if (many) {
      const n = many.items.filter((x) => !x.off).length, all = many.items.length;
      $('vf-many-title').textContent = many.title ? `${many.title}, ${all} video${all === 1 ? '' : 's'}` : `${all} video${all === 1 ? '' : 's'}`;
      $('vf-all').textContent = n === all ? 'Pick none' : 'Pick all';
      $('vf-dl').textContent = n === 1 ? 'Download 1 video' : `Download ${n} videos`;
      $('vf-dl').disabled = !n || many.left > 0;
    } else {
      $('vf-dl').textContent = 'Download';
      $('vf-dl').disabled = exact && $('dl-go').disabled;
    }
    paintDir();
  }
  const paintDir = () => { $('vf-dir').textContent = $('dl-out').value; $('vf-dir').title = $('dl-out').value; };
  $('dl-url').addEventListener('input', paint);
  $('vf-page').addEventListener('click', () => { if (info() && info().webpageUrl) window.api.openExternal(info().webpageUrl); });
  $('vf-pic').addEventListener('click', (e) => { e.stopPropagation(); $('dl-thumb-btn').click(); });
  $('vf-whole').addEventListener('click', () => {
    const url = $('dl-url').value.trim();
    $('dl-card').classList.add('hidden');
    $('dl-options').classList.add('hidden');
    openMany([url], true);
  });
  $('vf-folder').addEventListener('click', async () => {
    const p = await window.api.pickFolder();
    if (p) { $('dl-out').value = p; paintDir(); }
  });

  // ---------- Download ----------
  const jobFor = (url, title, p, more = {}) => (p.key === 'sound'
    ? { type: 'quick', opts: { url, mode: 'music', options: { format: 'convert:mp3', kbps: 320 }, outDir: $('dl-out').value, ...more }, title: `Download · ${title}`, name: title, as: p.name }
    : { type: 'quick', opts: { url, mode: 'video', options: { quality: p.quality, container: 'mp4' }, outDir: $('dl-out').value, ...more }, title: `Download · ${title}`, name: title, as: p.name });
  $('vf-dl').addEventListener('click', () => {
    if (many) {
      const p = byKey(cur), vopts = extras();
      for (const x of many.items.filter((y) => !y.off)) add(jobFor(x.url, x.title, p, { batch: true, vopts }));
      $('dl-clear').click(); // (the box is ready for the next link)
      return pump();
    }
    if (exact) return $('dl-go').click(); // the dropdowns' own plan (renderer.js), which comes back through take()
    const i = info(), section = part();
    if (!i || section === false) return;
    const url = i.webpageUrl || $('dl-url').value.trim(), p = shown.find((c) => c.key === cur);
    const s = p.streams;
    const job = s ? {
      type: 'download', title: `Download · ${i.title}`, name: i.title, as: p.name,
      opts: { url, videoId: s.v.id, audioId: s.a ? s.a.id : null, container: s.merge, post: null, outDir: $('dl-out').value,
        weights: [s.v.size ? s.v.size.bytes : 0, s.a && s.a.size ? s.a.size.bytes : 0], vopts: extras(), section },
    } : jobFor(url, i.title, p, { vopts: extras(), section });
    start(job);
  });
  // From the dropdowns: the same job, with what's ticked.
  function take(job) {
    const section = part();
    if (section === false) return;
    start({ ...job, as: 'Exact', opts: { ...job.opts, vopts: extras(), section } });
  }
  function start(job) {
    add(job);
    $('dl-clear').click();
    pump();
  }

  // ---------- The downloads ----------
  const queue = []; // { key, type, opts, title, name, as, state: 'queued'|'running'|'done'|'err', jobId, percent, status, error, file }
  const byJob = new Map(), early = new Map();
  let paused = false, nextKey = 1;
  function add(job) { queue.push({ key: nextKey++, state: 'queued', percent: 0, ...job }); }
  async function startRow(row) {
    Object.assign(row, { state: 'running', percent: 0, status: 'Starting', error: null });
    try {
      const { id } = await window.api.runJob(row.type, row.opts, row.title);
      row.jobId = id;
      byJob.set(id, row);
      if (typeof addJob === 'function') addJob(id, row.title);
      // (Over before its number came back.)
      if (early.has(id)) { const d = early.get(id); early.delete(id); finished(d); }
    } catch (e) { row.state = 'err'; row.error = clean(e); pump(); }
    renderList();
  }
  function pump() {
    if (!paused) {
      while (queue.filter((r) => r.state === 'running').length < PARALLEL) {
        const next = queue.find((r) => r.state === 'queued');
        if (!next) break;
        startRow(next);
      }
    }
    renderList();
  }
  window.api.onProgress(({ id, percent }) => { const r = byJob.get(id); if (r) { r.percent = percent; paintRow(r); } });
  window.api.onStatus(({ id, text }) => { const r = byJob.get(id); if (r) { r.status = text; paintRow(r); } });
  function finished({ id, ok, error, output, outputs }) {
    const r = byJob.get(id);
    if (!r) { if (early.size > 50) early.clear(); early.set(id, { id, ok, error, output, outputs }); return; }
    byJob.delete(id);
    r.state = ok ? 'done' : 'err';
    r.file = ok ? (outputs || []).find((f) => typeof f === 'string') || output || null : null;
    r.error = ok ? null : (/cancel/i.test(error || '') ? 'Cancelled' : error || 'It stopped.');
    pump();
  }
  window.api.onDone(finished);
  $('bq-pause').addEventListener('click', () => {
    paused = !paused;
    $('bq-pause').textContent = paused ? 'Carry on' : 'Pause';
    $('bq-pause').title = paused ? 'Start the next ones again' : 'Let the running downloads finish, start no new ones';
    pump();
  });
  $('bq-pause').title = 'Let the running downloads finish, start no new ones';
  $('bq-clear-done').addEventListener('click', () => {
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].state === 'done' || queue[i].state === 'err') queue.splice(i, 1);
    renderList();
  });

  const rowEls = new Map();
  let dragKey = null;
  function stateText(r) {
    if (r.state === 'running') return r.percent ? `${r.status && !/^downloading/i.test(r.status) ? `${r.status} ` : ''}${Math.floor(r.percent)}%` : r.status || 'Starting';
    if (r.state === 'err') return r.error || 'It stopped.';
    return paused ? 'Paused' : 'Waiting';
  }
  function paintRow(r) {
    const el = rowEls.get(r.key);
    if (!el) return;
    el.querySelector('.bq-bar b').style.width = `${r.percent || 0}%`;
    const st = el.querySelector('.bq-state'), text = stateText(r);
    if (st.textContent !== text) st.textContent = text;
    st.title = r.state === 'err' ? text : '';
  }
  function play(r) {
    if (/\.(mp3|m4a|aac|ogg|opus|flac|wav)$/i.test(r.file)) { if (window.FileActions) return window.FileActions.play([r.file], 'now'); }
    else if (window.VideoPlayer) return window.VideoPlayer.open(r.file);
    return window.api.recentOpen(r.file);
  }
  function renderList() {
    const ol = $('bq-list'), top = ol.scrollTop;
    rowEls.clear();
    ol.replaceChildren(...queue.map((r) => {
      const li = make('li', `bq-row ${r.state}`);
      li.draggable = r.state === 'queued';
      const bar = make('span', 'bq-bar'), acts = make('span', 'bq-acts');
      bar.setAttribute('aria-hidden', 'true');
      bar.append(make('b'));
      const btn = (text, fn, label) => { const b = make('button', 'ghost', text); b.type = 'button'; if (label) b.setAttribute('aria-label', label); b.addEventListener('click', fn); acts.append(b); };
      if (r.state === 'done' && r.file) {
        btn('Play', () => play(r), `Play ${r.name}`);
        btn('Show in folder', () => window.api.showItem(r.file), `Show ${r.name} in its folder`);
      }
      if (r.state === 'err') btn('Try again', () => { r.state = 'queued'; pump(); }, `Try ${r.name} again`);
      const x = make('button', 'rc-btn', '✕');
      x.type = 'button';
      x.setAttribute('aria-label', r.state === 'running' ? `Cancel ${r.name}` : `Remove ${r.name} from this list`);
      x.title = r.state === 'running' ? 'Cancel' : 'Remove from this list';
      x.addEventListener('click', () => {
        if (r.state === 'running') { if (r.jobId) window.api.cancelJob(r.jobId); return; }
        const at = queue.indexOf(r);
        if (at >= 0) queue.splice(at, 1);
        renderList();
      });
      li.append(Object.assign(make('span', 'bq-name', r.name), { title: r.name }), make('span', 'bq-as', r.as), bar, make('span', 'bq-state'), acts, x);
      // Waiting ones: reordered by dragging.
      li.addEventListener('dragstart', (e) => { dragKey = r.key; e.dataTransfer.effectAllowed = 'move'; li.classList.add('dragging'); });
      li.addEventListener('dragend', () => { dragKey = null; li.classList.remove('dragging'); });
      li.addEventListener('dragover', (e) => { if (dragKey != null) { e.preventDefault(); li.classList.add('drop'); } });
      li.addEventListener('dragleave', () => li.classList.remove('drop'));
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = queue.findIndex((q) => q.key === dragKey), to = queue.indexOf(r);
        if (from < 0 || to < 0 || from === to) return;
        queue.splice(to, 0, ...queue.splice(from, 1));
        renderList();
      });
      rowEls.set(r.key, li);
      return li;
    }));
    for (const r of queue) paintRow(r);
    ol.scrollTop = top;
    const left = queue.filter((r) => r.state === 'queued' || r.state === 'running').length;
    $('bq-left').textContent = left ? `${left} to go` : '';
    $('bq-pause').classList.toggle('hidden', !left && !paused);
    $('bq-clear-done').classList.toggle('hidden', !queue.some((r) => r.state === 'done' || r.state === 'err'));
    $('bq').classList.toggle('hidden', !onPage() || !queue.length);
  }

  window.VideoFlow = {
    links, takes, close, paint, take,
    many: (urls) => openMany(urls),
    get busy() { return !!many; },
    pickName: () => byKey(pick).name.replace('Sound only', 'the sound'),
    // A search result, as the choice used last.
    quick(r) { add(jobFor(r.url, r.title, byKey(pick), { vopts: undefined })); pump(); },
  };
  paint();
})();
