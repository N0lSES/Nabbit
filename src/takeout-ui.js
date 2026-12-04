// Settings → Streaming → Google Takeout: your YouTube Music playlists, library and plays brought in
// (main.js takeout-import reads the export and names the songs; the player keeps them).
(() => {
  const $ = (id) => document.getElementById(id);
  const zip = $('st-takeout-zip'), dir = $('st-takeout-dir'), note = $('st-takeout-note');
  if (!zip || !window.api || !window.api.takeoutImport) return;
  const first = note ? note.textContent : '';
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  if (window.api.onTakeoutProgress) window.api.onTakeoutProgress((t) => { if (t && note) note.textContent = t; });
  async function run(how) {
    zip.disabled = dir.disabled = true;
    try {
      const r = await window.api.takeoutImport(how);
      if (!r) { if (note) note.textContent = first; return; }
      const made = window.Player && window.Player.importPlaylists ? window.Player.importPlaylists(r.playlists) : 0;
      if (window.Player && window.Player.importPlays && r.plays) window.Player.importPlays(r.plays);
      const c = r.counts || {};
      const msg = `Imported ${c.playlists || 0} playlist${c.playlists === 1 ? '' : 's'} (${(c.songs || 0).toLocaleString()} songs${made < (c.playlists || 0) ? `; ${c.playlists - made} added to ones imported before` : ''}) and ${(c.plays || 0).toLocaleString()} plays.`;
      if (note) note.textContent = msg;
      if (window.Player && window.Player.toast) window.Player.toast(msg);
    } catch (e) {
      if (note) note.textContent = `Couldn't import: ${errText(e)}`;
    } finally { zip.disabled = dir.disabled = false; }
  }
  zip.onclick = () => run('zip');
  dir.onclick = () => run('folder');
})();
