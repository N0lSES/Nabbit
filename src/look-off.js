// The little windows' look: Classic (Settings → Look → Theme preset) is what they looked like before look-win.css, so
// that sheet is switched off for it. main.js opens them with ?classic=1, and tells the ones already open when it changes.
(() => {
  const link = document.getElementById('look-css');
  window.nabbitClassic = (yes) => {
    link.disabled = !!yes;
    for (const i of document.querySelectorAll('img[data-classic]')) { i.dataset.now ||= i.getAttribute('src'); i.src = yes ? i.dataset.classic : i.dataset.now; }
  };
  if (new URLSearchParams(location.search).get('classic') !== '1') return;
  link.disabled = true; document.addEventListener('DOMContentLoaded', () => window.nabbitClassic(true));
})();
