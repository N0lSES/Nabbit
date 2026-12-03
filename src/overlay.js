// The in-game overlay (overlay.html; main.js: overlayToggle). mini.js runs the card; here: the clock,
// and putting it away (Esc, its ✕, a click on the shade outside the card).
(() => {
  const $ = (id) => document.getElementById(id);
  const hide = () => window.api.overlayCmd('hide').catch(() => {});
  $('close').onclick = hide;
  $('open').onclick = () => window.api.overlayCmd('open').catch(() => {});
  $('shade').addEventListener('mousedown', hide);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); hide(); } });
  const tick = () => {
    const d = new Date();
    $('clock').textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    $('date').textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  };
  tick();
  setInterval(tick, 5000);
  if (window.api.onOverlayKey) window.api.onOverlayKey((k) => { $('hint').textContent = `Esc or ${k} to go back to your game`; });
})();
