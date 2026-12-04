// What's playing, out to the mini player and the song popup (main.js: now-state). Sent when the song,
// play / pause or the cover changes, and once a second while playing (every 5 s while paused). The
// play bar's ▣ button opens and closes the mini player.
(() => {
  const $ = (id) => document.getElementById(id);
  if (!window.api || !window.api.nowState) return;
  const btn = $('lp-mini');
  if (btn) {
    btn.onclick = () => window.api.miniOpen(btn.getAttribute('aria-pressed') !== 'true');
    if (window.api.onMiniOpen) window.api.onMiniOpen((on) => { btn.setAttribute('aria-pressed', String(!!on)); btn.classList.toggle('on', !!on); });
  }
  // The cover as the player shows it. Other windows can't use every kind of picture address (your
  // server's nbcover://, a blob:), so anything but a data URL is read here into one (small, kept per
  // address); a web picture that can't be read is passed on as its address.
  const coverSrc = () => {
    const box = $('lp-cover');
    const m = box && /url\(["']?(.*?)["']?\)/.exec(getComputedStyle(box).backgroundImage || '');
    return m ? m[1] : null;
  };
  const made = new Map(); // address → data URL (or the address itself), or a promise while it's read
  function asData(src) {
    if (!src || /^data:image\//.test(src)) return src || null;
    const have = made.get(src);
    if (typeof have === 'string') return have;
    if (!have) {
      made.set(src, new Promise((resolve) => {
        const img = new Image();
        if (/^https?:/.test(src)) img.crossOrigin = 'anonymous';
        const done = (v) => { made.set(src, v); if (made.size > 40) made.delete(made.keys().next().value); resolve(v); };
        img.onload = () => {
          try {
            const k = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            done(c.toDataURL('image/jpeg', 0.86));
          } catch { done(/^(https?|nbcover):/.test(src) ? src : null); } // one that can't be read here: its address
        };
        img.onerror = () => done(/^(https?|nbcover):/.test(src) ? src : null);
        img.src = src;
      }));
    }
    return undefined; // not ready yet (sent on a later tick)
  }
  // The cover box shows nothing yet (still being found, a cover loop playing over it): the song's own
  // cover from the player, asked once per song.
  const songPics = new Map(); // song id → cover address ('' none), or a promise
  function songPic(P) {
    const id = P.songId, t = P.current;
    if (!id || !t || !P.cover) return null;
    const v = songPics.get(id);
    if (typeof v === 'string') return v || null;
    if (!v) {
      songPics.set(id, Promise.resolve(P.cover(t)).then((u) => { songPics.set(id, u || ''); }).catch(() => songPics.set(id, '')));
      if (songPics.size > 30) songPics.delete(songPics.keys().next().value);
    }
    return null;
  }
  const coverNow = () => {
    const src = coverSrc() || (window.Player ? songPic(window.Player) : null);
    const v = asData(src);
    return v === undefined ? null : v;
  };
  let sentKey = '', sentAt = 0, sentCover = null, sentFrames = '', sentId = '';
  setInterval(() => {
    const P = window.Player;
    if (!P) return;
    const now = P.nowInfo, id = P.songId || '';
    const cover = coverNow();
    const volEl = document.getElementById('lp-vol');
    const vol = volEl ? Number(volEl.value) : null, muted = !!(P.muted);
    const key = `${id}|${now ? now.playing : ''}|${cover ? cover.length : 0}|${P.loved}|${vol}|${muted}`;
    const t = performance.now();
    const due = key !== sentKey || t - sentAt > (now && now.playing ? 1000 : 5000);
    if (!due) return;
    const pet = window.NabbitPet;
    const look = pet && pet.lookKey;
    const st = now ? {
      has: true, id, title: now.title, artist: now.artist, album: now.album, position: now.position, duration: now.duration, playing: now.playing,
      beat: P.beat, liked: P.loved, viaKey: t - (P.keyAt || 0) < 4000, vol, muted,
      // The cover and Nabbit's pictures only when they change (they're large).
      ...(cover !== sentCover || id !== sentId ? { cover } : {}),
      ...(pet && pet.frames && look !== sentFrames ? { frames: pet.frames() } : {}),
    } : { has: false, vol, muted };
    sentKey = key; sentAt = t; sentCover = cover; sentId = id; if (st.frames) sentFrames = look;
    window.api.nowState(st).catch(() => {});
  }, 200);
})();
