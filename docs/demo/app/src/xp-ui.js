// Level, XP and loot crates (Settings → Nabbit; main.js keeps the books, xp.js). A note when you level
// up or reach a milestone; crates open here, with what came out shown on Nabbit.
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  if (!window.api || !window.api.xpGet) return;
  let view = null;

  function paint(v) {
    view = v;
    if (!$('xp-card')) return;
    $('xp-level').textContent = String(v.level);
    $('xp-fill').style.width = `${Math.round((v.into / v.need) * 100)}%`;
    $('xp-bar').setAttribute('aria-valuemax', String(v.need));
    $('xp-bar').setAttribute('aria-valuenow', String(v.into));
    $('xp-into').textContent = `${v.into.toLocaleString()} / ${v.need.toLocaleString()} XP to level ${v.level + 1}`;
    $('xp-streak').textContent = v.streak > 1 ? `${v.streak}-day streak${v.best > v.streak ? ` · best ${v.best}` : ''}` : v.best > 1 ? `Best streak ${v.best} days` : '';
    $('xp-today').textContent = `Today: ${v.today.listen}/${v.caps.listen} from listening · ${v.today.tool}/${v.caps.tool} from the Toolbox`;
    const b = $('xp-crate-b');
    b.disabled = !v.crates;
    b.classList.toggle('has', v.crates > 0);
    $('xp-crates').textContent = v.crates ? `Open a crate${v.crates > 1 ? ` (${v.crates})` : ''}` : 'No crates';
    b.title = v.crates ? (v.left ? 'Unlock something you don’t have yet' : 'Nothing left to unlock right now: your crates keep until new things arrive') : 'Reach the next level for a loot crate';
    const ol = $('xp-ms');
    ol.replaceChildren(...v.milestones.map((m) => h('li', { className: m.done ? 'done' : '' },
      h('b', { textContent: `${m.done ? '✓ ' : ''}${m.name}` }), h('span', { textContent: m.desc }), h('em', { textContent: `+${m.xp}` }))));
  }
  const load = () => window.api.xpGet().then(paint).catch(() => {});

  // Notes: level ups and milestones only (ordinary XP just fills the bar).
  function note(text, big = false) {
    const n = h('div', { className: `xp-toast${big ? ' big' : ''}`, role: 'status', textContent: text });
    document.body.append(n);
    setTimeout(() => n.classList.add('go'), big ? 4200 : 2800);
    setTimeout(() => n.remove(), big ? 4700 : 3300);
  }
  window.api.onXp((d) => {
    paint({ ...d.view, left: view ? view.left : 1 });
    for (const m of d.milestones || []) note(`Milestone: ${m}`);
    if (d.levels > 0) note(`Level ${d.view.level}! You earned ${d.levels > 1 ? `${d.levels} loot crates` : 'a loot crate'} (Settings → Nabbit)`, true);
  });

  // Opening a crate: it shakes, then what came out.
  $('xp-crate-b') && $('xp-crate-b').addEventListener('click', async () => {
    const b = $('xp-crate-b');
    if (b.disabled) return;
    b.disabled = true;
    b.classList.add('opening');
    const wait = new Promise((r) => setTimeout(r, 900));
    let r;
    try { r = await window.api.xpOpenCrate(); } catch { r = null; }
    await wait;
    b.classList.remove('opening');
    if (!r) { load(); return; }
    paint(r.view);
    if (!r.item) { note('Nothing left to unlock right now. Your crates keep until new things arrive.'); return; }
    dispatchEvent(new CustomEvent('nabbit-unlocked', { detail: r.item }));
    const what = r.item.kind === 'pet' ? 'a pet' : r.item.kind === 'furniture' ? 'furniture for his room' : 'a cosmetic';
    note(`Unlocked ${what}: ${r.item.name}${r.item.rarity !== 'common' ? ` (${r.item.rarity})` : ''}${r.item.kind === 'pet' ? ' · its art is an AI-generated placeholder for now' : ''}`, true);
  });

  load();
  addEventListener('focus', () => { if ($('xp-card') && $('xp-card').offsetParent) load(); });
  window.XP = { reload: load, get view() { return view; } };
})();
