// Settings → Backup (main.js backup-*; backup.js): back up now, restore, and automatic backups
// (made by main.js when one is due; the window hands over its own saved data for them).
(() => {
  const api = window.api;
  const $ = (id) => document.getElementById(id);
  if (!api || !api.backupInfo || !$('st-backup')) return;
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const local = () => { const o = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } } catch { /* none */ } return o; };
  const size = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const when = (t) => new Date(t).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const clean = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const note = $('st-bk-note'), box = $('st-bk-confirm');
  let info = null;
  function paint() {
    if (!info) return;
    $('st-bk-every').value = String(info.every);
    $('st-bk-dir').textContent = info.dir;
    $('st-bk-dir').title = info.dir;
    $('st-bk-last').textContent = info.last ? `Last backup: ${when(info.last)}${info.every ? ` · next automatic one around ${new Date(Math.max(Date.now(), info.last + info.every * 864e5)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} (the newest 5 are kept)` : ''}` : (info.every ? 'No backup yet: the first one is made in a minute.' : 'No backup yet.');
  }
  const refresh = () => api.backupInfo().then((x) => { info = x; paint(); }).catch(() => {});
  $('st-bk-every').addEventListener('change', async () => { info = await api.backupSet({ every: Number($('st-bk-every').value) }); paint(); auto(); });
  $('st-bk-pick').addEventListener('click', async () => { info = await api.backupSet({ pickDir: true }); paint(); });
  $('st-bk-open').addEventListener('click', () => api.backupOpenDir());
  $('st-bk-make').addEventListener('click', async () => {
    note.textContent = 'Backing up…';
    try {
      const r = await api.backupMake(local());
      note.textContent = r ? `Saved (${r.files} files, ${size(r.bytes)}).` : '';
      if (r) { const b = h('button', 'link-btn', 'Show it'); b.type = 'button'; b.onclick = () => api.showItem(r.file); note.append(' ', b); }
    } catch (e) { note.textContent = `Couldn't back up: ${clean(e)}`; }
    refresh();
  });
  $('st-bk-restore').addEventListener('click', async () => {
    note.textContent = '';
    box.classList.add('hidden');
    let s;
    try { s = await api.backupInspect(); } catch (e) { note.textContent = clean(e); return; }
    if (!s) return;
    box.textContent = '';
    const n = (x, one, many) => `${x.toLocaleString()} ${x === 1 ? one : many}`;
    const bits = [s.playlists && n(s.playlists, 'playlist', 'playlists'), s.rated && n(s.rated, 'rated or loved song', 'rated or loved songs'), s.loved && n(s.loved, 'loved stream', 'loved streams'), s.played && n(s.played, 'play', 'plays'), s.themes && n(s.themes, 'theme or plug-in', 'themes and plug-ins'), s.settings && 'your settings'].filter(Boolean);
    box.append(h('b', '', `Backup from ${s.made ? when(s.made) : 'an unknown date'}${s.version ? ` (Nabbit ${s.version}${s.pc ? `, ${s.pc}` : ''})` : ''}`),
      h('p', '', bits.length ? `It has ${bits.join(', ')}.` : 'It has your saved data.'),
      h('p', 'hint small', 'Restoring puts what you pick back as it was then, replacing it here. What\'s here now is backed up first (“before restore”, in the backups folder), so you can go back. Nabbit restarts to finish.'));
    // What to put back: all of it, or some parts.
    const PARTS = [['settings', 'Settings'], ['playlists', 'Playlists (with covers and notes)'], ['library', 'Ratings, loves and play counts'], ['history', 'Listening history'],
      ['window', 'Queues, streamed loves, quick picks, dislikes, lyric timings…'], ['themes', 'Themes and plug-ins'], ['other', 'Converter presets and the rest']];
    const picks = h('div', 'bk-parts');
    const boxes = [];
    for (const [k, label] of PARTS) {
      if (!(s.has || []).includes(k)) continue;
      const l = h('label', 'check');
      const c = h('input');
      c.type = 'checkbox'; c.checked = true; c.value = k;
      l.append(c, ` ${label}`);
      picks.append(l);
      boxes.push(c);
    }
    box.append(h('p', 'hint small', 'Put back:'), picks);
    const go = h('button', 'primary small', 'Restore and restart');
    go.type = 'button';
    const no = h('button', 'ghost small', 'Cancel');
    no.type = 'button';
    no.onclick = () => box.classList.add('hidden');
    go.onclick = async () => {
      go.disabled = no.disabled = true;
      go.textContent = 'Restoring…';
      const parts = boxes.filter((c) => c.checked).map((c) => c.value);
      if (!parts.length) { go.disabled = no.disabled = false; go.textContent = 'Restore and restart'; note.textContent = 'Pick something to put back.'; return; }
      try { await api.backupRestore(local(), parts.length === boxes.length ? null : parts); go.textContent = 'Restarting…'; } catch (e) { go.disabled = no.disabled = false; go.textContent = 'Restore and restart'; note.textContent = clean(e); }
    };
    const row = h('div', 'row lf-acts');
    row.append(no, go);
    box.append(row);
    box.classList.remove('hidden');
  });
  // Automatic backups: asked a minute after start and every few hours (main.js makes one when due).
  function auto() { api.backupAuto(local()).then((r) => { if (r && !r.error) refresh(); }).catch(() => {}); }
  setTimeout(auto, 60000);
  setInterval(auto, 4 * 3600000);
  refresh();
  document.querySelector('[data-tool="settings"]') && document.querySelector('[data-tool="settings"]').addEventListener('click', refresh);
})();
