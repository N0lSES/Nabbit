// Settings → Video Downloader (video-opts.js in the main process turns these into yt-dlp options),
// the copied-link offer above the Video Downloader, and links to a video in a playlist going to Batch
// when you'd rather have the whole playlist.
(() => {
  const api = window.api;
  const $ = (id) => document.getElementById(id);
  if (!api || !api.settingsSet || !$('vds')) return;
  const clean = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

  // SponsorBlock's categories (as video-opts.js has them); the last two can only be marked.
  const CATS = [['sponsor', 'Sponsor'], ['intro', 'Intro'], ['outro', 'Outro'], ['interaction', 'Subscribe reminder'], ['selfpromo', 'Self-promotion'],
    ['music_offtopic', 'Non-music part'], ['preview', 'Preview'], ['filler', 'Filler'], ['hook', 'Hook'], ['poi_highlight', 'Highlight'], ['chapter', 'Chapter titles']];
  const MARK_ONLY = ['poi_highlight', 'chapter'];

  let v = null; // settings.videoDl
  let st = null;

  async function save(patch) {
    try { st = await api.settingsSet({ videoDl: patch }); v = st.videoDl; } catch { /* kept as it was */ }
    paint();
  }

  function paint() {
    if (!v) return;
    $('vds-prefer').checked = v.preferVideo;
    $('vds-chap').checked = v.chapters;
    $('vds-subs').checked = v.subs;
    if (document.activeElement !== $('vds-subs-langs')) $('vds-subs-langs').value = v.subsLangs;
    $('vds-subs-auto').checked = v.subsAuto;
    $('vds-subs-more').classList.toggle('vds-off', !v.subs);
    $('vds-subs-langs').disabled = $('vds-subs-auto').disabled = !v.subs;
    $('vds-clip').value = v.clipboard;
    $('vds-sb').checked = v.sb;
    $('vds-sb-more').classList.toggle('vds-off', !v.sb);
    $('vds-sbmode').value = v.sbMode;
    $('vds-sbset').value = v.sbSet;
    $('vds-sbmode').disabled = $('vds-sbset').disabled = !v.sb;
    $('vds-sbset').options[0].textContent = v.sbMode === 'remove' ? 'Default (all but filler)' : 'Default (all)';
    const host = $('vds-cats');
    host.innerHTML = '';
    host.classList.toggle('hidden', v.sbSet !== 'custom');
    for (const [k, label] of CATS) {
      const cant = v.sbMode === 'remove' && MARK_ONLY.includes(k);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vds-chip' + (v.sbCats.includes(k) && !cant ? ' on' : '');
      b.textContent = label;
      b.disabled = !v.sb || cant;
      if (cant) b.title = "Can be marked, not cut out";
      b.setAttribute('aria-pressed', String(v.sbCats.includes(k) && !cant));
      b.onclick = () => save({ sbCats: v.sbCats.includes(k) ? v.sbCats.filter((x) => x !== k) : [...v.sbCats, k] });
      host.append(b);
    }
    $('vds-delay').checked = v.delay;
    $('vds-delay-more').classList.toggle('vds-off', !v.delay);
    $('vds-delay-batch').checked = v.delayBatchOnly;
    for (const [id, k] of [['vds-min', 'delayMin'], ['vds-max', 'delayMax'], ['vds-req', 'delayReq']]) {
      if (document.activeElement !== $(id)) $(id).value = v[k];
      $(id).disabled = !v.delay;
    }
    $('vds-delay-batch').disabled = !v.delay;
    for (const t of ['ytdlp', 'ffmpeg']) {
      const p = st && st[`${t}Custom`];
      $(`vds-${t}`).textContent = p || "Nabbit's own";
      $(`vds-${t}`).title = p || '';
      $(`vds-${t}-reset`).classList.toggle('hidden', !p);
    }
  }

  $('vds-prefer').onchange = (e) => save({ preferVideo: e.target.checked });
  $('vds-chap').onchange = (e) => save({ chapters: e.target.checked });
  $('vds-subs').onchange = (e) => save({ subs: e.target.checked });
  $('vds-subs-auto').onchange = (e) => save({ subsAuto: e.target.checked });
  $('vds-subs-langs').onchange = (e) => save({ subsLangs: e.target.value });
  $('vds-clip').onchange = (e) => save({ clipboard: e.target.value });
  $('vds-sb').onchange = (e) => save({ sb: e.target.checked });
  $('vds-sbmode').onchange = (e) => save({ sbMode: e.target.value });
  $('vds-sbset').onchange = (e) => save({ sbSet: e.target.value });
  $('vds-delay').onchange = (e) => save({ delay: e.target.checked });
  $('vds-delay-batch').onchange = (e) => save({ delayBatchOnly: e.target.checked });
  $('vds-min').onchange = () => save({ delayMin: Number($('vds-min').value), delayMax: Math.max(Number($('vds-min').value), Number($('vds-max').value)) });
  $('vds-max').onchange = () => save({ delayMax: Number($('vds-max').value) });
  $('vds-req').onchange = () => save({ delayReq: Number($('vds-req').value) });

  async function setTool(which, file) {
    $('vds-tool-err').textContent = '';
    try {
      const r = await api.customToolSet(which, file);
      if (r && r.version) $('vds-tool-err').textContent = `${which === 'ffmpeg' ? 'FFmpeg' : 'yt-dlp'} ${r.version}: in use from now on.`;
    } catch (e) { $('vds-tool-err').textContent = clean(e); }
    st = await api.settingsGet(); v = st.videoDl; paint();
  }
  for (const t of ['ytdlp', 'ffmpeg']) {
    $(`vds-${t}-pick`).onclick = async () => {
      const f = await api.pickFile([{ name: t === 'ffmpeg' ? 'FFmpeg' : 'yt-dlp', extensions: ['exe'] }, { name: 'All files', extensions: ['*'] }]);
      if (f) setTool(t, f);
    };
    $(`vds-${t}-reset`).onclick = () => setTool(t, '');
  }

  api.settingsGet().then((s) => { st = s; v = s.videoDl; paint(); }).catch(() => {});
  if (api.onSettings) api.onSettings((s) => { if (s && s.videoDl) { st = s; v = s.videoDl; paint(); } });

  // ---------- A link you copied, offered in the Video Downloader ----------
  const urlBox = $('dl-url');
  let offered = new Set(); // links already offered (or used, or dismissed): not offered again
  const empty = () => !urlBox || /^\s*(https?:\/\/)?\s*$/i.test(urlBox.value);
  const videoTab = () => {
    const t = document.querySelector('.tab.active');
    return !!t && t.dataset.tool === 'download' && t.dataset.mode === 'video' && !document.body.classList.contains('dl-batching')
      && !document.body.classList.contains('mode-player');
  };
  function hideClip() { $('dl-clip').classList.add('hidden'); }
  async function checkClip() {
    if (!v || v.clipboard === 'off' || !api.clipLink || !videoTab() || !empty()) return;
    const link = await api.clipLink().catch(() => null);
    if (!link || offered.has(link) || !videoTab() || !empty()) return;
    offered.add(link);
    if (v.clipboard === 'paste') {
      hideClip();
      urlBox.value = link;
      $('dl-form').requestSubmit();
      return;
    }
    $('dl-clip-url').textContent = link.replace(/^https?:\/\/(www\.)?/i, '');
    $('dl-clip-url').title = link;
    $('dl-clip').dataset.link = link;
    $('dl-clip').classList.remove('hidden');
  }
  $('dl-clip-go').onclick = () => { const l = $('dl-clip').dataset.link; hideClip(); if (l) { urlBox.value = l; $('dl-form').requestSubmit(); } };
  $('dl-clip-x').onclick = hideClip;
  if (urlBox) {
    urlBox.addEventListener('input', () => { if (!empty()) hideClip(); });
    // (A link typed or pasted by hand counts as used: not offered again.)
    $('dl-form').addEventListener('submit', () => { const t = urlBox.value.trim(); if (/^https?:\/\/\S+\.\S+/i.test(t)) offered.add(t); }, true);
  }
  window.addEventListener('focus', () => setTimeout(checkClip, 150));
  for (const t of document.querySelectorAll('.tab[data-tool="download"]')) t.addEventListener('click', () => setTimeout(() => { hideClip(); checkClip(); }, 50));
  setTimeout(checkClip, 1500);

  // ---------- A video in a playlist, when you'd rather have the playlist ----------
  // (dlSearch asks: with "the video, not the whole playlist" off, the link goes to Batch, every video.)
  const inPlaylist = (u) => /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com\/watch\?|youtu\.be\/)/i.test(u) && /[?&]list=[\w-]+/.test(u);
  window.VideoDl = {
    toBatch(url) {
      if (!v || v.preferVideo || !inPlaylist(url) || !window.BatchQueue) return false;
      window.BatchQueue.add([url]);
      return true;
    },
  };
})();
