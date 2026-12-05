// The conversion window (File Converter's main window): every file being converted, with its own bar,
// what it's doing, the time left, and Open / Show in folder when it's done. Opens when conversions
// start (from the Converter or File Explorer's right-click menu); main.js sends it only conversions.
// (Its own scope: window.api from the preload can't be declared over at the top level.)
(() => {
const $ = (id) => document.getElementById(id);
const api = window.api;
const rows = new Map(); // id -> { el, start, percent, status, done, ok, from, to }

const extOf = (p) => (/\.([a-z0-9]{1,6})$/i.exec(String(p || '')) || [])[1] || '';
const base = (p) => String(p || '').split(/[\\/]/).pop();
const fmtLeft = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.max(1, Math.round(s))}s`);

function summary() {
  const all = [...rows.values()];
  const running = all.filter((r) => !r.done);
  const failed = all.filter((r) => r.done && !r.ok).length;
  const doneN = all.length - running.length;
  $('count').textContent = all.length ? `· ${doneN} of ${all.length}` : '';
  const pct = all.length ? all.reduce((a, r) => a + (r.done ? 100 : r.percent || 0), 0) / all.length : 0;
  $('total-bar').style.width = `${pct}%`;
  // Time left for everything: the slowest running one (they run side by side).
  const lefts = running.map(left).filter((x) => x != null);
  $('total-text').textContent = !all.length ? 'Nothing converting'
    : running.length ? `${running.length} converting · ${Math.round(pct)}%${lefts.length ? ` · about ${fmtLeft(Math.max(...lefts))} left` : ''}`
    : failed ? `Done · ${failed} failed` : `Done · ${all.length} file${all.length === 1 ? '' : 's'}`;
  $('stop').disabled = !running.length;
  $('clear').disabled = !doneN;
  document.title = running.length ? `${Math.round(pct)}% · Nabbit · Converting` : 'Nabbit · Converting';
  if (!all.length && !$('list').querySelector('.empty')) $('list').innerHTML = '<p class="empty">Nothing converting.</p>';
  autoClose(all.length > 0 && !running.length && !failed);
}

// Seconds left for one file, from how fast its bar has moved (after a few seconds of it).
function left(r) {
  const p = r.percent || 0;
  const t = (Date.now() - (r.movedAt || r.start)) / 1000;
  if (p < 2 || p >= 100 || t < 3 || !r.p0Set) return null;
  const rate = (p - r.p0) / t;
  return rate > 0 ? (100 - p) / rate : null;
}

let closeT = null;
function autoClose(allDone) {
  clearTimeout(closeT);
  if (allDone && $('auto').checked) closeT = setTimeout(() => api.convWinClose(), 4000);
}

function paint(r) {
  const el = r.el;
  el.querySelector('.bar > div').style.width = `${r.done && r.ok ? 100 : r.percent || 0}%`;
  const st = el.querySelector('.status');
  if (r.done) {
    st.textContent = r.ok ? (r.outputs && r.outputs.length > 1 ? `Done · ${r.outputs.length} files` : 'Done') : (r.error || 'Failed');
    st.title = r.ok ? (r.outputs || []).join('\n') : r.error || '';
  } else {
    const l = left(r);
    st.textContent = [r.status || 'Waiting', r.percent ? `${Math.floor(r.percent)}%` : '', l != null ? `${fmtLeft(l)} left` : ''].filter(Boolean).join(' · ');
    st.title = r.status || '';
  }
  el.classList.toggle('ok', !!(r.done && r.ok));
  el.classList.toggle('err', !!(r.done && !r.ok));
  const acts = el.querySelector('.acts');
  const want = r.done ? (r.ok && r.output ? 'done' : 'none') : 'run';
  if (acts.dataset.mode !== want) {
    acts.dataset.mode = want;
    acts.innerHTML = '';
    const btn = (t, fn, title) => { const b = document.createElement('button'); b.className = 'act'; b.textContent = t; if (title) b.title = title; b.onclick = fn; acts.append(b); };
    if (want === 'run') btn('Cancel', () => api.cancelJob(r.id));
    if (want === 'done') {
      btn('Open', () => api.recentOpen(r.output), base(r.output));
      btn('Show', () => api.showItem(r.output), 'Show in folder');
    }
  }
}

function add(j) {
  if (rows.has(j.id)) return rows.get(j.id);
  const empty = $('list').querySelector('.empty');
  if (empty) empty.remove();
  const el = document.createElement('div');
  el.className = 'job';
  el.innerHTML = '<div class="ico"></div><div class="title"><span class="nm"></span><span class="to"></span></div><div class="bar"><div></div></div><div class="row"><span class="status"></span><span class="acts"></span></div>';
  const name = j.input ? base(j.input) : j.title;
  el.querySelector('.ico').textContent = extOf(j.input) || '·';
  el.querySelector('.nm').textContent = name;
  el.querySelector('.title').title = j.input || j.title;
  el.querySelector('.to').textContent = j.to ? `→ ${j.to}` : '';
  $('list').append(el);
  const r = { id: j.id, el, start: Date.now(), percent: j.percent || 0, status: j.status || 'Waiting', done: !!j.done, ok: j.ok, output: j.output, outputs: j.outputs, error: j.error };
  rows.set(j.id, r);
  paint(r);
  return r;
}

api.onConvSnapshot((list) => { for (const j of list) { const r = add(j); Object.assign(r, { percent: j.percent || 0, status: j.status, done: !!j.done, ok: j.ok, output: j.output, outputs: j.outputs, error: j.error }); paint(r); } summary(); });
api.onConvAdded((j) => { add(j); summary(); });
api.onProgress(({ id, percent }) => {
  const r = rows.get(id);
  if (!r || r.done) return;
  // (The time left is measured from when the bar first moved: waiting in line doesn't count.)
  if (!r.p0Set && percent > 0) { r.p0Set = true; r.p0 = percent; r.movedAt = Date.now(); }
  r.percent = percent;
  paint(r); summary();
});
api.onStatus(({ id, text }) => { const r = rows.get(id); if (!r || r.done) return; r.status = text; paint(r); });
api.onDone(({ id, ok, output, outputs, error }) => { const r = rows.get(id); if (!r) return; Object.assign(r, { done: true, ok, output, outputs, error }); paint(r); summary(); });

$('close').onclick = () => api.convWinClose();
$('min').onclick = () => api.convWinMin();
$('open').onclick = () => api.jobsPopupOpenApp();
$('stop').onclick = () => { for (const r of rows.values()) if (!r.done) api.cancelJob(r.id); };
$('clear').onclick = () => {
  for (const [id, r] of rows) if (r.done) { r.el.remove(); rows.delete(id); }
  api.convWinForget();
  summary();
};
try { $('auto').checked = localStorage.getItem('nabbit.convAutoClose') === '1'; } catch { /* fine */ }
$('auto').onchange = () => { try { localStorage.setItem('nabbit.convAutoClose', $('auto').checked ? '1' : '0'); } catch { /* fine */ } summary(); };
setInterval(() => { for (const r of rows.values()) if (!r.done) paint(r); summary(); }, 1000);
summary();
})();
