// Jobs popup: the downloads started from the browser extension (and any others), with progress.
const $ = (id) => document.getElementById(id);
const items = new Map(); // id -> element

function fit() {
  // Grow / shrink the window to the card (the main process keeps the bottom-right corner in place).
  window.api.jobsPopupSize(Math.ceil($('card').getBoundingClientRect().height) + 2);
}

function count() {
  const all = [...items.values()];
  const running = all.filter((el) => !el.classList.contains('ok') && !el.classList.contains('err')).length;
  $('count').textContent = running ? `· ${running} running` : all.length ? '· done' : '';
  autoClose(running === 0 && all.length > 0);
}

// Closes 5 seconds after everything has finished (waits while the pointer is over the window).
let closeTimer = null;
let hovering = false;
let allDone = false;
function autoClose(done) {
  allDone = done;
  clearTimeout(closeTimer);
  closeTimer = null;
  if (done && !hovering) closeTimer = setTimeout(() => window.api.jobsPopupClose(), 5000);
}
document.documentElement.addEventListener('mouseenter', () => { hovering = true; autoClose(allDone); });
document.documentElement.addEventListener('mouseleave', () => { hovering = false; autoClose(allDone); });

function upsert(j) {
  let el = items.get(j.id);
  if (!el) {
    el = document.createElement('div');
    el.className = 'job';
    el.innerHTML = '<div class="title"><span></span></div><div class="bar"><div></div></div><div class="row"><span class="status"></span></div>';
    el.querySelector('.title > span').textContent = j.title;
    el.querySelector('.title').title = j.title;
    $('list').prepend(el);
    items.set(j.id, el);
  }
  if (j.percent != null) el.querySelector('.bar > div').style.width = `${j.percent}%`;
  if (j.done) done(j);
  else if (j.status) el.querySelector('.status').textContent = [j.status, j.percent ? `${j.percent.toFixed(0)}%` : ''].filter(Boolean).join(' · ');
  count();
  fit();
}

function done({ id, ok, output, outputs, error }) {
  const el = items.get(id);
  if (!el || el.classList.contains('ok') || el.classList.contains('err')) return;
  el.classList.add(ok ? 'ok' : 'err');
  el.querySelector('.status').textContent = ok ? (outputs && outputs.length > 1 ? `Done · ${outputs.length} files` : 'Done') : error;
  if (ok) {
    el.querySelector('.bar > div').style.width = '100%';
    if (output) {
      const b = document.createElement('button');
      b.textContent = 'Show in folder';
      b.onclick = () => window.api.showItem(output);
      el.querySelector('.row').append(b);
    }
  }
  count();
  fit();
}

window.api.onJobsSnapshot((list) => list.forEach(upsert));
window.api.onJobAdded((j) => upsert({ ...j, status: 'Starting', percent: 0 }));
window.api.onProgress(({ id, percent }) => {
  const el = items.get(id);
  if (!el || el.classList.contains('ok') || el.classList.contains('err')) return;
  el.querySelector('.bar > div').style.width = `${percent}%`;
  el.dataset.percent = percent;
  const st = el.dataset.status || '';
  el.querySelector('.status').textContent = [st, `${percent.toFixed(0)}%`].filter(Boolean).join(' · ');
});
window.api.onStatus(({ id, text }) => {
  const el = items.get(id);
  if (!el || el.classList.contains('ok') || el.classList.contains('err')) return;
  el.dataset.status = text;
  const p = Number(el.dataset.percent);
  el.querySelector('.status').textContent = [text, p ? `${p.toFixed(0)}%` : ''].filter(Boolean).join(' · ');
});
window.api.onDone(done);
window.api.onLog(() => {});
$('close').onclick = () => window.api.jobsPopupClose();
$('open').onclick = () => window.api.jobsPopupOpenApp();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.api.jobsPopupClose(); });
