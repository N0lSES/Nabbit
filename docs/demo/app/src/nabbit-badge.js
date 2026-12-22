// Nabbit's status badge: him dancing to the song (bopping to its beat, his genre dance), asleep when
// it's paused, in his outfit (and with his pet). Two places (Settings → Discord & stream widget):
//  · Discord: an animated GIF, a loop at the song's tempo (main.js: badge-discord; made again when the
//    song's dance, tempo or his look changes).
//  · The stream widget (OBS browser source, main.js: badge-obs): his poses and the beat, live, so he
//    dances in time there too.
(() => {
  if (!window.api || !window.api.badgeDiscord) return;
  const BD = window.NabbitBadgeDance;
  if (!BD) return;
  const pet = () => window.NabbitPet;
  let sentKey = '', posesKey = '', lastObs = 0, timer = null;
  const SETTLE = 6000, GAP = 20000;
  let sentAt = 0;
  const seen = { key: '', at: 0 };

  // What he's doing now: { kind: 'dance' | 'sleep' | null, style, bpm, beat }.
  function now() {
    const P = window.Player, N = pet();
    if (!P || !N || !P.songId) return { kind: null };
    let bt = null;
    try { bt = typeof N.beat === 'function' ? N.beat() : null; } catch { bt = null; }
    const bpm = bt && bt.period > 0 ? 60000 / bt.period : (P.beat && P.beat.bpm) || 0;
    if (!P.isPlaying) return { kind: 'sleep' };
    return { kind: 'dance', style: N.danceStyle || 'groove', bpm: bpm || 110, beat: bt };
  }

  // Discord: the loop for this dance at this tempo (rounded to 5 BPM), when it changes.
  function discord(st) {
    const N = pet();
    if (!st.kind) { if (sentKey) { sentKey = ''; window.api.badgeDiscord(null); } return; }
    const bpm = BD.bucket(st.bpm);
    const key = `${st.kind}|${st.style || ''}|${st.kind === 'dance' ? bpm : 0}|${N.lookKey}`;
    // Sent only once it has settled (the tempo is still being found when a song starts, a quick pause
    // and play, skipping through songs) and at most every 20 s: each new one is a GIF made and uploaded.
    const t = Date.now();
    if (key !== seen.key) { seen.key = key; seen.at = t; }
    if (key === sentKey || t - seen.at < SETTLE || t - sentAt < GAP) return;
    sentKey = key;
    sentAt = t;
    let frames, delays;
    if (st.kind === 'sleep') {
      frames = Array.from({ length: BD.SLEEP_FRAMES }, (_, i) => BD.sleep(i));
      delays = frames.map(() => 45);
    } else {
      const l = BD.loop(st.style, bpm);
      frames = l.frames;
      // GIF times are in hundredths: kept in step over the loop (some a hundredth longer than others).
      let due = 0, had = 0;
      delays = frames.map(() => { due += l.ms / 10; const d = Math.round(due) - had; had += d; return Math.max(2, d); });
    }
    try {
      const g = N.badgeGrids(frames);
      window.api.badgeDiscord({ key, w: g.w, h: g.h, pal: g.pal, frames: g.frames, delays });
    } catch (e) { console.warn('Badge:', e.message); }
  }

  // The stream widget: his poses (when his look changes), what he's doing and the beat (as a clock time,
  // so the page can follow it), the song, and his pet. Sent every 2 s while playing, else on a change.
  function obs(st) {
    const N = pet(), P = window.Player;
    const t = Date.now();
    const out = { kind: st.kind, style: st.style || 'groove' };
    if (N.lookKey !== posesKey) {
      posesKey = N.lookKey;
      out.poses = N.badgePoses();
      const B = window.NabbitBuddy;
      const pp = B && B.id ? B.pics(B.id) : null; // (its two frames and size: not every animation)
      out.pet = pp ? { id: B.id, a: pp.a, b: pp.b, size: pp.size, move: ((window.NABBIT_PETS || []).find((p) => p.id === B.id) || {}).move || 'walk', faces: ((window.NABBIT_PETS || []).find((p) => p.id === B.id) || {}).faces || 0 } : null;
    }
    if (st.beat && st.beat.period > 0) out.beat = { at: t - (st.beat.n + st.beat.ph) * st.beat.period, period: st.beat.period };
    else if (st.kind === 'dance') out.beat = { at: t, period: 60000 / (st.bpm || 110) };
    const info = P && P.nowInfo;
    out.song = info && info.title ? { title: info.title, artist: info.artist || '' } : null;
    const key = JSON.stringify([out.kind, out.style, out.song, !!out.poses]);
    if (!out.poses && key === obs.last && t - lastObs < (st.kind === 'dance' ? 2000 : 15000)) return;
    obs.last = key;
    lastObs = t;
    window.api.badgeObs(out).catch(() => {});
  }

  // Only what's wanted (asked every few seconds): nothing at all when Discord doesn't show him and no
  // widget page is open.
  let want = { discord: true, obs: false }, wantAt = 0;
  async function tick() {
    clearTimeout(timer);
    try {
      if (Date.now() - wantAt > 5000 && window.api.badgeWanted) { wantAt = Date.now(); want = await window.api.badgeWanted().catch(() => want); }
      if (want.discord || want.obs) {
        const st = now();
        if (want.discord) discord(st); else if (sentKey) { sentKey = ''; window.api.badgeDiscord(null); }
        if (want.obs) obs(st); else posesKey = ''; // (a page opening gets his poses again)
      }
    } catch (e) { console.warn('Badge:', e.message); }
    timer = setTimeout(tick, 1000);
  }
  // His pet changed: the widget gets it next time.
  addEventListener('nabbit-unlocked', () => { posesKey = ''; });
  if (document.getElementById('nb-pet')) document.getElementById('nb-pet').addEventListener('change', () => { posesKey = ''; });
  setTimeout(tick, 4000);
})();
