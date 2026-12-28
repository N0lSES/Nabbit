// Theme presets (Settings → Appearance → Theme preset): whole looks at once — the page's colours (each
// preset is a dark or a light one of its own) and, for some, the type. Choosing one also sets its
// accent colour (change it after if you like). Nabbit: the usual black and white (with System, Light or
// Dark above). Classic: Nabbit as it was before its new look, with its red (look.js switches look.css off; System,
// Light or Dark work there too). The colours themselves are in styles.css (html[data-preset=…]).
(() => {
  const KEY = 'nabbit.preset';
  const PRESETS = [
    ['nabbit', 'Nabbit', null, ['#141414', '#ebebe6', '#8a8a86']],
    ['classic', 'Classic', '#ff2a1f', ['#0c0c0c', '#e9e9e6', '#ff2a1f']],
    ['midnight', 'Midnight', '#4cc9ff', ['#0a0e17', '#dfe6f5', '#4cc9ff']],
    ['synthwave', 'Synthwave', '#ff3ea5', ['#120a1f', '#f3e6ff', '#ff3ea5']],
    ['terminal', 'Terminal', '#39ff6a', ['#050805', '#a6f7a6', '#39ff6a']],
    ['mono', 'Mono', '#e9e9e6', ['#101010', '#d8d8d4', '#e9e9e6']],
    ['paper', 'Paper', '#d1452b', ['#efe9dc', '#1d1a14', '#d1452b']],
  ];
  let cur = 'nabbit';
  try { const v = localStorage.getItem(KEY); if (PRESETS.some((p) => p[0] === v)) cur = v; } catch { /* default */ }
  const root = document.documentElement;
  function apply() {
    const own = cur === 'nabbit' || cur === 'classic';
    if (window.NabbitLook) window.NabbitLook.block('classic', cur === 'classic');
    if (own) delete root.dataset.preset; else root.dataset.preset = cur;
    for (const b of document.querySelectorAll('#st-presets .st-preset')) { const on = b.dataset.p === cur; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
    const modes = document.getElementById('st-theme');
    if (modes) modes.classList.toggle('dim', !own); // (the presets are dark or light of their own)
  }
  function choose(id) {
    cur = id;
    try { localStorage.setItem(KEY, id); } catch { /* not kept */ }
    apply(); tell();
    // Its accent: set through the accent picker, so it's kept like one you picked.
    const p = PRESETS.find((x) => x[0] === id), pick = document.getElementById('st-accent');
    const accent = p && p[2] ? p[2] : '#c63a30';
    if (pick) { pick.value = accent; pick.dispatchEvent(new Event('input', { bubbles: true })); pick.dispatchEvent(new Event('change', { bubbles: true })); }
    if (window.nabbitGlitch) window.nabbitGlitch();
  }
  const tell = () => { if (window.api && window.api.settingsSet) window.api.settingsSet({ classic: cur === 'classic' }).catch(() => {}); }; // (the little windows)
  const box = document.getElementById('st-presets');
  if (box) for (const [id, name, , sw] of PRESETS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'st-preset'; b.dataset.p = id; b.setAttribute('role', 'radio');
    const chip = document.createElement('span'); chip.className = 'st-preset-sw';
    chip.style.background = `linear-gradient(135deg, ${sw[0]} 0 50%, ${sw[1]} 50% 78%, ${sw[2]} 78%)`;
    b.append(chip, name);
    b.addEventListener('click', () => choose(id));
    box.append(b);
  }
  apply(); if (cur === 'classic') tell();
  window.NabbitThemes = { get preset() { return cur; }, choose, list: PRESETS.map((p) => p[0]) };
})();
