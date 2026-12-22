// The mini player (main.js: openMini): what's playing, from the player window (mini-state), with its
// buttons sent back (mini-cmd). Nabbit stands on its edge and dances to the beat, hops when the song
// changes and blinks when it's paused.
(() => {
  const $ = (id) => document.getElementById(id);
  const api = window.api;
  const clock = (s) => { s = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  let st = null, at = 0, song = '', frames = null, hopUntil = 0;
  const cmd = (c, a) => api.miniCmd(c, a).catch(() => {});
  $('pp').onclick = () => cmd('playpause');
  $('next').onclick = () => cmd('next');
  $('prev').onclick = () => cmd('prev');
  $('like').onclick = () => cmd('like');
  $('open').onclick = () => cmd('open');
  $('close').onclick = () => cmd('close');
  const seekAt = (x) => { const r = $('bar').getBoundingClientRect(); cmd('seek', Math.max(0, Math.min(1, (x - r.left) / r.width))); };
  $('bar').addEventListener('click', (e) => seekAt(e.clientX));
  $('bar').addEventListener('keydown', (e) => {
    if (!st || !st.duration) return;
    const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0;
    if (d) cmd('seek', (pos() + d) / st.duration);
  });
  // Volume: the slider, the speaker (mute) and the wheel anywhere on the card.
  let volHeld = 0;
  const paintVol = (v, muted) => { $('volume').value = String(v); $('volume').style.setProperty('--v', `${v}%`); $('vol').classList.toggle('muted', !!muted || v === 0); $('volume').title = `Volume ${v}%`; };
  $('volume').addEventListener('input', () => { volHeld = performance.now(); const v = Number($('volume').value); paintVol(v, false); cmd('volume', v / 100); });
  $('mute').onclick = () => cmd('mute');
  $('card').addEventListener('wheel', (e) => { e.preventDefault(); volHeld = performance.now(); const v = Math.max(0, Math.min(100, Number($('volume').value) + (e.deltaY < 0 ? 4 : -4))); paintVol(v, false); cmd('volume', v / 100); }, { passive: false });
  document.addEventListener('keydown', (e) => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); cmd('playpause'); } });

  const pos = () => (st ? Math.min(st.duration || Infinity, st.position + (st.playing ? (performance.now() - at) / 1000 : 0)) : 0);
  api.onMiniState((s) => {
    st = s; at = performance.now();
    if (s.frames) { frames = s.frames; const p = document.getElementById('pet'); if (p) p.dataset.k = ''; } // new pictures: shown now, even standing still
    const card = $('card');
    card.classList.toggle('empty', !s.has);
    document.body.classList.toggle('playing', !!s.playing);
    $('title').textContent = s.has ? s.title || 'Unknown song' : 'Nothing playing';
    $('title').title = $('title').textContent;
    $('artist').textContent = s.has ? s.artist || '' : 'Play something in Nabbit';
    const cov = $('cover');
    cov.style.backgroundImage = s.cover ? `url("${s.cover}")` : '';
    cov.classList.toggle('none', !s.cover);
    $('like').classList.toggle('hidden', !s.has || s.liked == null);
    $('like').classList.toggle('on', !!s.liked);
    $('like').setAttribute('aria-pressed', String(!!s.liked));
    // (Not while you're moving it here: the player's answer would pull the slider back.)
    if (s.vol != null && performance.now() - volHeld > 800) paintVol(Number(s.vol), s.muted);
    else if (s.vol != null) $('vol').classList.toggle('muted', !!s.muted || Number($('volume').value) === 0);
    if (s.id !== song) { if (song && s.has) hopUntil = performance.now() + 420; song = s.id; }
  });

  // Each frame: the position, and Nabbit.
  function tick(now) {
    if (st && st.has) {
      const p = pos(), d = st.duration || 0;
      $('fill').style.width = d ? `${Math.min(100, (p / d) * 100)}%` : '0%';
      $('bar').setAttribute('aria-valuenow', String(d ? Math.round((p / d) * 100) : 0));
      $('time').textContent = d ? `${clock(p)} / ${clock(d)}` : clock(p);
    } else { $('fill').style.width = '0%'; $('time').textContent = ''; }
    const pet = $('pet');
    if (frames) {
      let key = 'stand', y = 0;
      if (now < hopUntil) { const k = (hopUntil - now) / 420; key = k > 0.65 ? 'crouch' : 'air'; y = k > 0.65 ? 0 : -10 * Math.sin((1 - (k / 0.65)) * Math.PI); }
      else if (st && st.playing) {
        // On the beat: a nod (the tempo from the player; a steady bob without it).
        const b = st.beat;
        if (b && b.bpm > 0) {
          const t = b.time + ((now - at) / 1000) * (b.rate || 1);
          const phase = (((t - b.offset) * b.bpm) / 60) % 1;
          key = phase >= 0 && phase < 0.22 ? 'nod' : 'stand';
        } else key = Math.floor(now / 500) % 2 ? 'nod' : 'stand';
      } else if (now % 4200 < 140) key = 'blink';
      const url = frames[key] || frames.stand;
      if (pet.dataset.k !== key) { pet.src = url; pet.dataset.k = key; }
      pet.style.transform = `translateY(${y.toFixed(1)}px)`;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
