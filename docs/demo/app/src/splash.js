// Startup & update splash screen (src/splash.html): receives state from main.js.
(() => {
  if (!window.api || !window.api.onSplashState) return;
  const $ = (id) => document.getElementById(id);

  function paint(s) {
    if (!s) return;
    const isUpd = s.mode === 'update';
    const pct = Math.max(0, Math.min(100, Math.round(Number(s.percent) || 0)));

    document.body.classList.toggle('updating', isUpd);
    document.body.classList.toggle('error', !!s.error);

    const ver = s.version ? `v${s.version}` : '';
    if (ver) {
      $('sp-ver').textContent = ver;
      $('sp-hb-ver').textContent = ver;
    }
    $('sp-code').textContent = isUpd ? '// _UPD;' : '// _BOOT;';
    $('sp-mode').textContent = isUpd ? 'UPDATING' : 'LOADING';
    $('sp-sys').textContent = isUpd ? 'SYS.PATCH' : 'SYS.INIT';
    $('sp-msg').textContent = s.message || (isUpd ? 'Updating Nabbit…' : 'Starting Nabbit…');
    $('sp-sub').textContent = s.detail || '';
    $('sp-fill').style.width = `${pct}%`;
    $('sp-pct').textContent = `${pct}%`;
    $('sp-stage').textContent = s.stage || (isUpd ? 'PATCHING' : pct >= 100 ? 'READY' : 'INITIALIZING');
    $('sp-foot-tag').textContent = isUpd ? 'UPDATER' : 'BOOT';
  }

  window.api.onSplashState(paint);
  window.api.splashState().then(paint).catch(() => {});
})();
