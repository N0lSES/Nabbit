// Video Downloader as a search bar: words instead of a link search YouTube, and the results show as a
// grid of videos; one clicked opens like a pasted link (its card and formats), with "Back to results".
(() => {
  const api = window.api;
  const $ = (id) => document.getElementById(id);
  if (!api || !api.ytSearch || !$('dl-results')) return;

  let query = '', results = [], asked = 20, seq = 0, fromResults = false, opening = false;

  // Words, not a link: spaces, or nothing that looks like a site ("https://" alone left in the box counts).
  function isWords(v) {
    const t = String(v || '').trim().replace(/^https?:\/\/(?=\S)/i, '');
    if (!t || /^https?:\/\/$/i.test(String(v).trim())) return false;
    return /\s/.test(t) || !/[.\/]/.test(t);
  }
  const words = (v) => String(v || '').trim().replace(/^https?:\/\//i, '').trim();

  const clock = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
  const views = (n) => (!n ? '' : n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B views` : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M views` : n >= 1e3 ? `${Math.round(n / 1e3)}K views` : `${n} views`);

  function showResults(on) {
    $('dl-results').classList.toggle('hidden', !on || !results.length);
    $('dl-more').classList.toggle('hidden', !on || !results.length || asked >= 60 || results.length < asked);
    $('dl-back').classList.toggle('hidden', on || !fromResults || !results.length);
  }

  function render() {
    const box = $('dl-results');
    box.innerHTML = '';
    for (const r of results) {
      const cell = document.createElement('div');
      cell.className = 'vs-cell';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vs-item';
      b.title = r.title;
      const pic = document.createElement('span');
      pic.className = 'vs-pic';
      const img = document.createElement('img');
      img.src = r.thumbnail; img.alt = ''; img.loading = 'lazy';
      img.onerror = () => img.remove();
      pic.append(img);
      const tag = r.live ? 'LIVE' : r.duration ? clock(r.duration) : r.short ? 'SHORT' : '';
      if (tag) pic.append(Object.assign(document.createElement('span'), { className: 'vs-dur' + (r.live ? ' vs-live' : ''), textContent: tag }));
      const t = Object.assign(document.createElement('span'), { className: 'vs-title', textContent: r.title });
      const sub = Object.assign(document.createElement('span'), { className: 'vs-sub', textContent: [r.channel, views(r.views)].filter(Boolean).join(' · ') });
      b.append(pic, t, sub);
      b.onclick = () => open(r);
      cell.append(b);
      // One click: as the choice used last (batch.js). Choose…: like a click on it.
      if (window.VideoFlow && !r.live) {
        const row = document.createElement('div');
        row.className = 'vs-acts';
        const get = Object.assign(document.createElement('button'), { type: 'button', className: 'vs-get', textContent: `Get ${window.VideoFlow.pickName()}` });
        get.setAttribute('aria-label', `Get ${r.title}, ${window.VideoFlow.pickName()}`);
        get.onclick = () => window.VideoFlow.quick(r);
        const more = Object.assign(document.createElement('button'), { type: 'button', className: 'vs-choose', textContent: 'Choose…' });
        more.setAttribute('aria-label', `Choose how to get ${r.title}`);
        more.onclick = () => open(r);
        row.append(get, more);
        cell.append(row);
      }
      box.append(cell);
    }
  }

  async function search(q, more = false) {
    query = words(q);
    if (window.VideoFlow) window.VideoFlow.close();
    const my = ++seq;
    if (!more) { asked = 20; results = []; fromResults = false; }
    else asked = Math.min(60, asked + 20);
    // (Whatever was open goes: a card, its formats.)
    if (typeof dlSearchSeq !== 'undefined') dlSearchSeq++;
    $('dl-card').classList.add('hidden');
    $('dl-options').classList.add('hidden');
    if (typeof dlInfo !== 'undefined') dlInfo = null;
    if (typeof updateDlBar === 'function') updateDlBar();
    showResults(more);
    if (typeof dlState === 'function') dlState('loading', more ? 'Getting more results…' : `Searching YouTube for “${query}”…`);
    $('dl-search').disabled = true;
    $('dl-more').disabled = true;
    try {
      const list = await api.ytSearch(query, asked);
      if (my !== seq) return;
      results = list;
      if (typeof dlState === 'function') dlState(list.length ? null : 'note', list.length ? null : 'No videos found. Try other words.');
      render();
      showResults(true);
    } catch (e) {
      if (my !== seq) return;
      const msg = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      if (typeof dlState === 'function') dlState(msg === 'cancelled' ? null : 'error', msg === 'cancelled' ? null : msg);
    } finally {
      if (my === seq) { $('dl-search').disabled = false; $('dl-more').disabled = false; }
    }
  }

  // A result: opened like a pasted link.
  function open(r) {
    opening = true;
    $('dl-url').value = r.url;
    if (typeof dlSearch === 'function') dlSearch();
  }

  $('dl-more').onclick = () => search(query, true);
  $('dl-back').onclick = () => {
    if (typeof dlSearchSeq !== 'undefined') dlSearchSeq++;
    if (typeof api.cancelVideoInfo === 'function') api.cancelVideoInfo();
    $('dl-card').classList.add('hidden');
    $('dl-options').classList.add('hidden');
    if (typeof dlInfo !== 'undefined') dlInfo = null;
    if (typeof updateDlBar === 'function') updateDlBar();
    if (typeof dlState === 'function') dlState(null);
    $('dl-search').disabled = false;
    $('dl-url').value = query;
    fromResults = false;
    render(); // ("Get …" names the choice used last)
    showResults(true);
  };
  // Clearing the box: the results go too.
  $('dl-clear').addEventListener('click', () => { seq++; results = []; fromResults = false; showResults(false); });

  window.VideoSearch = {
    isWords,
    search: (q) => search(q),
    // A link looked up (pasted, or a result): the results step aside (kept for "Back" when it was one).
    leave() { seq++; fromResults = opening; opening = false; $('dl-search').disabled = false; showResults(false); },
  };
})();
