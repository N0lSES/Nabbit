// The Player's right panel in tabs: Now playing (the cover, the song, Related / Samples / Comments),
// Lyrics (the whole panel for them) and Up next (the queue, in place of its pop-up). Speed stays on top.
(() => {
  const $ = (id) => document.getElementById(id);
  const now = $('lp-now');
  if (!now || !$('lp-now-body') && !now.querySelector('.lp-now-body')) return;
  const KEY = 'nabbit.npTab';
  const TABS = [['now', 'Now playing'], ['lyrics', 'Lyrics'], ['next', 'Up next']];

  // ---------- The tabs ----------
  const bar = document.createElement('div');
  bar.className = 'np-tabs';
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', 'Now playing panel');
  const btns = {};
  for (const [k, label] of TABS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'np-tab';
    b.setAttribute('role', 'tab');
    b.dataset.tab = k;
    b.textContent = label;
    b.title = label;
    b.onclick = () => set(k);
    btns[k] = b;
    bar.append(b);
  }
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const keys = TABS.map(([k]) => k);
    const i = (keys.indexOf(cur) + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length;
    set(keys[i]); btns[keys[i]].focus();
  });
  // (At the top of the panel, the speed slider under them.)
  const anchor = now.querySelector('.lp-speed') || now.querySelector('.lp-next-name') || now.querySelector('.lp-now-body');
  now.insertBefore(bar, anchor);

  let cur = 'now';
  try { cur = localStorage.getItem(KEY) || 'now'; } catch { /* now */ }
  if (!btns[cur]) cur = 'now';
  const queueOpen = () => !$('lp-un-pop').classList.contains('hidden');
  function set(k) {
    cur = k;
    try { localStorage.setItem(KEY, k); } catch { /* not kept */ }
    for (const [key] of TABS) {
      now.classList.toggle(`np-tab-${key}`, key === k);
      btns[key].classList.toggle('on', key === k);
      btns[key].setAttribute('aria-selected', String(key === k));
      btns[key].tabIndex = key === k ? 0 : -1;
    }
    // Lyrics: always open in their tab. Up next: the queue shown (and taken down when you leave it).
    if (k === 'lyrics' && $('lp-sec-lyrics')) $('lp-sec-lyrics').open = true;
    if (k === 'next' && !queueOpen()) $('lp-un-btn').click();
    if (k !== 'next' && queueOpen()) $('lp-un-btn').click();
  }
  // The "Next: …" bar at the bottom: opens the Up next tab (and back to Now playing when it's open).
  $('lp-un-btn').addEventListener('click', (e) => {
    if (e.isTrusted === false) return; // (set() opening or closing the queue)
    e.stopImmediatePropagation();
    e.preventDefault();
    set(cur === 'next' ? 'now' : 'next');
  }, true);
  set(cur);

  window.NowTabs = { set, get: () => cur };
})();
