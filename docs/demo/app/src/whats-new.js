// What's new: after an update, this version's notes (CHANGELOG.md's section, from main.js) in a window
// over the app, once. Clicking the version number (Settings, and the sidebar's) shows them again.
(() => {
  const api = window.api;
  if (!api || !api.whatsNew) return;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // The changelog's little markdown: ### headings, - bullets, **bold**, *italic*, `code`.
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>').replace(/`(.+?)`/g, '<code>$1</code>');
  function render(md) {
    const out = [];
    let list = false;
    for (const raw of String(md).split(/\r?\n/)) {
      const line = raw.trim();
      const close = () => { if (list) { out.push('</ul>'); list = false; } };
      if (!line) { close(); continue; }
      let m;
      if ((m = /^#{3,4}\s+(.*)$/.exec(line))) { close(); out.push(`<h3>${inline(m[1])}</h3>`); }
      else if ((m = /^[-*]\s+(.*)$/.exec(line))) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(m[1])}</li>`); }
      else { close(); out.push(`<p>${inline(line)}</p>`); }
    }
    if (list) out.push('</ul>');
    return out.join('');
  }
  let box = null;
  function close() {
    if (!box) return;
    box.remove();
    box = null;
    document.removeEventListener('keydown', onKey, true);
    api.whatsNewSeen().catch(() => {});
  }
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  function show(r) {
    if (box || !r || !r.notes) return;
    box = document.createElement('div');
    box.className = 'wn-back';
    box.innerHTML = `<div class="wn" role="dialog" aria-modal="true" aria-labelledby="wn-title">
      <div class="wn-head"><div><div class="wn-kick">Updated</div><h2 id="wn-title">What's new in ${esc(r.version)}</h2></div>
      <button type="button" class="wn-x" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <div class="wn-body">${render(r.notes)}</div>
      <div class="wn-foot"><button type="button" class="primary wn-ok">Got it</button></div></div>`;
    box.addEventListener('mousedown', (e) => { if (e.target === box) close(); });
    box.querySelector('.wn-x').onclick = close;
    box.querySelector('.wn-ok').onclick = close;
    document.body.append(box);
    document.addEventListener('keydown', onKey, true);
    box.querySelector('.wn-ok').focus();
  }
  // After an update: a moment after the app opens.
  setTimeout(() => api.whatsNew(false).then(show).catch(() => {}), 2500);
  // The version number: these notes again.
  const ver = document.getElementById('app-version');
  if (ver) {
    ver.style.cursor = 'pointer';
    ver.title = "What's new in this version";
    ver.setAttribute('role', 'button');
    ver.tabIndex = 0;
    const open = () => api.whatsNew(true).then((r) => { if (r) show(r); else if (window.Player && window.Player.toast) window.Player.toast('No notes for this version.'); }).catch(() => {});
    ver.addEventListener('click', open);
    ver.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  }
  window.WhatsNew = { show: () => api.whatsNew(true).then(show) };
})();
