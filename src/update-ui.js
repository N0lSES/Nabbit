// Updates (main.js: updater.js): a chip above the sidebar's foot when a new version is out ("Update to
// 0.3.0"), one click to download and install it (Nabbit closes and opens again on its own), and
// Settings → General → Updates (check automatically, Check now).
(() => {
  const $ = (id) => document.getElementById(id);
  const chip = $('upd-chip');
  if (!chip || !window.api || !window.api.updateState) return;
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
  let st = null;
  function paint(s) {
    if (s) st = s;
    if (!st) return;
    const avail = st.state === 'available', dl = st.state === 'downloading', inst = st.state === 'installing';
    chip.classList.toggle('hidden', !(avail || dl || inst));
    chip.disabled = dl || inst;
    chip.textContent = dl ? `Downloading ${st.total ? Math.round((st.got / st.total) * 100) : 0}%` : inst ? 'Installing… Nabbit reopens' : `Update to ${st.version}`;
    chip.removeAttribute('title');
    delete chip.dataset.tip;
    if (!avail) card.classList.add('hidden');
    chip.style.setProperty('--p', dl && st.total ? `${Math.round((st.got / st.total) * 100)}%` : '0%');
    if ($('st-updauto')) $('st-updauto').checked = st.auto;
    const go = $('st-updgo'), note = $('st-updnote');
    if (go) { go.classList.toggle('hidden', !avail); go.textContent = `Update to ${st.version}`; }
    if (note) {
      note.textContent = st.error ? st.error
        : st.state === 'checking' ? 'Checking…'
          : avail ? `Nabbit ${st.version} is out (you have ${st.current}).${st.size ? ` ${st.small ? 'Small update' : 'Full download'}: ${mb(st.size)}.` : ''}`
            : dl ? `Downloading ${mb(st.got)}${st.total ? ` of ${mb(st.total)}` : ''}…`
              : inst ? 'Installing: Nabbit closes and opens again.'
                : st.state === 'none' ? `You have the newest version (${st.current}).` : `Version ${st.current}.`;
    }
  }
  // What's new: a card above the button while you point at it (the release's notes as a list).
  const card = document.createElement('div');
  card.className = 'upd-card hidden';
  card.setAttribute('role', 'tooltip');
  document.body.append(card);
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // Markdown notes → lines: "- item" bullets, "## Heading" headings, links and **bold** as plain text.
  function noteLines(md) {
    const clean = (x) => x.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]{1,2}([^*_`]+)[*_`]{1,2}/g, '$1').trim();
    let lines = String(md || '').replace(/\r/g, '').split('\n');
    // Written on one line ("- a - b - c"): split at the dashes.
    if (lines.filter((l) => l.trim()).length <= 2 && / - /.test(md)) lines = String(md).split(/\s+-\s+/).map((x, i) => (i || /^\s*-/.test(md) ? `- ${x.replace(/^\s*-\s*/, '')}` : x));
    const out = [];
    for (const l of lines) {
      const t = l.trim();
      if (!t) continue;
      const m = t.match(/^(#{1,6})\s+(.*)$/);
      if (m) { out.push({ kind: 'head', text: clean(m[2]) }); continue; }
      const b = t.match(/^[-*•+]\s+(.*)$/) || t.match(/^\d+[.)]\s+(.*)$/);
      out.push(b ? { kind: 'item', text: clean(b[1]) } : { kind: 'text', text: clean(t) });
    }
    return out.filter((x) => x.text);
  }
  function fillCard() {
    card.textContent = '';
    card.append(h('div', 'upd-c-kind', 'Update'), h('b', 'upd-c-name', st.name || `Nabbit ${st.version}`), h('div', 'upd-c-sub', `You have ${st.current}`));
    const lines = noteLines(st.notes);
    const MAX = 9;
    if (lines.length) {
      const list = h('ul', 'upd-c-list');
      let n = 0;
      for (const l of lines) {
        if (n >= MAX) break;
        n++;
        list.append(h('li', `upd-c-${l.kind}`, l.text));
      }
      card.append(list);
      if (lines.length > MAX) card.append(h('div', 'upd-c-more', `…and ${lines.length - MAX} more on the release page`));
    }
    card.append(h('div', 'upd-c-foot', st.canInstall ? `Click to update${st.size ? ` (${mb(st.size)})` : ''}: Nabbit closes and opens again by itself.` : 'Click to open the release page.'));
  }
  function showCard() {
    if (!st || st.state !== 'available') return;
    fillCard();
    card.classList.remove('hidden');
    const r = chip.getBoundingClientRect();
    card.style.left = `${Math.max(8, Math.round(r.left))}px`;
    card.style.bottom = `${Math.round(innerHeight - r.top + 8)}px`;
  }
  chip.addEventListener('mouseenter', showCard);
  chip.addEventListener('focus', showCard);
  chip.addEventListener('mouseleave', () => card.classList.add('hidden'));
  chip.addEventListener('blur', () => card.classList.add('hidden'));
  const install = async () => { try { paint(await window.api.updateInstall()); } catch (e) { const n = $('st-updnote'); if (n) n.textContent = errText(e); } };
  chip.addEventListener('click', () => { card.classList.add('hidden'); install(); });
  if ($('st-updgo')) $('st-updgo').addEventListener('click', install);
  if ($('st-updnow')) $('st-updnow').addEventListener('click', async () => paint(await window.api.updateCheck()));
  if ($('st-updauto')) $('st-updauto').addEventListener('change', async (e) => paint(await window.api.updateAuto(e.target.checked)));
  window.api.onUpdateState(paint);
  window.api.updateState().then(paint).catch(() => {});
})();
