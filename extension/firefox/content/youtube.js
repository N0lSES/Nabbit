// YouTube: a "Download" button left of Like / Dislike under the video, plus a ♪ part that sends the
// video to the Music Downloader (audio only).
(function () {
  const style = document.createElement('style');
  style.textContent = `
    .nabbit-yt { display: inline-flex; align-items: center; height: 36px; margin-right: 8px; align-self: center; border-radius: 18px; overflow: hidden;
      background: var(--yt-spec-badge-chip-background, rgba(255,255,255,.1)); color: var(--yt-spec-text-primary, #f1f1f1);
      font: 500 14px/36px "Roboto", "Arial", sans-serif; flex: none; }
    .nabbit-yt button { all: unset; display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 14px 0 12px; cursor: pointer; color: inherit; }
    .nabbit-yt button:hover { background: var(--yt-spec-10-percent-layer, rgba(255,255,255,.2)); }
    .nabbit-yt button:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
    .nabbit-yt .nabbit-music { padding: 0 12px; border-left: 1px solid var(--yt-spec-10-percent-layer, rgba(255,255,255,.2)); font-size: 16px; }
    .nabbit-yt button[data-state="ok"] { color: #4ade80; }
    .nabbit-yt button[data-state="err"] { color: #f87171; }`;
  document.documentElement.append(style);

  // The video's own link (without playlist / timestamp parts).
  function videoUrl() {
    const u = new URL(location.href);
    const v = u.searchParams.get('v');
    if (u.pathname === '/watch' && v) return `https://www.youtube.com/watch?v=${encodeURIComponent(v)}`;
    const short = /^\/shorts\/([\w-]{6,})/.exec(u.pathname);
    if (short) return `https://www.youtube.com/shorts/${short[1]}`;
    return null;
  }

  const pageTitle = () => document.title.replace(/^\(\d+\)\s*/, '').replace(/\s+-\s+YouTube$/, '').trim();

  function make() {
    const box = document.createElement('div');
    box.className = 'nabbit-yt';
    const main = document.createElement('button');
    main.type = 'button';
    main.dataset.title = main.title = 'Download with Nabbit';
    main.innerHTML = `${NABBIT_ICON}<span class="nabbit-label">Download</span>`;
    main.addEventListener('click', () => { const url = videoUrl(); if (url) nabbitMenu(box, { url, mode: 'video', title: pageTitle() }); });
    const music = document.createElement('button');
    music.type = 'button';
    music.className = 'nabbit-music';
    music.dataset.title = music.title = 'Download audio with Nabbit';
    music.setAttribute('aria-label', music.title);
    music.innerHTML = '<span class="nabbit-label">\u266A</span>';
    music.addEventListener('click', () => { const url = videoUrl(); if (url) nabbitMenu(box, { url, mode: 'music', title: pageTitle() }); });
    // Watch later: downloaded into the app's Video section, to watch there.
    const later = document.createElement('button');
    later.type = 'button';
    later.className = 'nabbit-music nabbit-later';
    later.dataset.title = later.title = 'Watch later in Nabbit';
    later.setAttribute('aria-label', later.title);
    later.innerHTML = '<span class="nabbit-label">\u23F1</span>';
    later.addEventListener('click', async () => {
      const url = videoUrl();
      if (!url) return;
      later.dataset.state = '';
      let r = null;
      try { r = await browser.runtime.sendMessage({ type: 'later', url, title: pageTitle() }); } catch (e) { r = { ok: false, error: e.message }; }
      later.dataset.state = r && r.ok ? 'ok' : 'err';
      later.title = r && r.ok ? 'Saved for later in Nabbit' : (r && r.error) || 'Couldn’t send';
      setTimeout(() => { later.dataset.state = ''; later.title = 'Watch later in Nabbit'; }, 4000);
    });
    box.append(main, music, later);
    return box;
  }

  // Another video, on the same page: a menu still open is the last one's.
  document.addEventListener('yt-navigate-start', () => nabbitMenu.close());

  nabbitWatch(() => {
    if (!videoUrl() || !location.pathname.startsWith('/watch')) return;
    // Just before the row with Like / Dislike / Share — outside it, so tools that measure that row
    // (like Return YouTube Dislike's ratio bar) still line up with the Like button.
    const row = document.querySelector('ytd-watch-metadata #top-level-buttons-computed');
    if (!row || !row.parentElement) return;
    const prev = row.previousElementSibling;
    if (prev && prev.classList.contains('nabbit-yt')) return;
    document.querySelectorAll('.nabbit-yt').forEach((el) => el.remove());
    row.before(make());
  });
})();
