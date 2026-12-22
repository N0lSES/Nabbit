// Two switches for slower PCs and slower (or metered) connections, read by the rest of the app:
//   NabbitLite.reduceFx  · Settings → Appearance → Reduce effects: animations and transitions off, no
//                          cursor effects, no dust or dancing logos (Nabbit himself still hops about).
//                          On by default on slower PCs (4 processor threads or fewer, or 4 GB or less).
//   NabbitLite.dataSaver · Settings → Streaming → Data saver: nothing is looked up online by itself when
//                          the song changes (lyrics, the cover loop, its music video, Related, Comments,
//                          other versions, Nabbit reading comments); each waits for you to ask.
// Kept on this PC; the page gets the classes lite-fx / data-saver to style by.
'use strict';
(function () {
  const slowPc = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  const get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v === '1'; } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* not kept */ } };
  const st = { reduceFx: get('nabbit.reduceFx', slowPc), dataSaver: get('nabbit.dataSaver', false) };
  // Settings → Streaming → Audio buffer: how big the pieces the sound is worked out in are. Small: the
  // visualizers move every frame; large: no crackles when the PC is busy (a little more delay). Taken
  // when Nabbit starts.
  const BUFS = ['small', 'medium', 'large'];
  let audioBuffer = (() => { try { const v = localStorage.getItem('nabbit.audioBuffer'); return BUFS.includes(v) ? v : slowPc ? 'large' : 'medium'; } catch { return 'medium'; } })();
  // Performance mode (perf.js) turns both on for as long as it lasts, without changing your settings.
  let perf = false;
  const paint = () => {
    document.documentElement.classList.toggle('lite-fx', st.reduceFx || perf);
    document.documentElement.classList.toggle('data-saver', st.dataSaver || perf);
  };
  paint();
  const subs = new Set();
  window.NabbitLite = {
    slowPc,
    get reduceFx() { return st.reduceFx || perf; },
    /** Your own Reduce effects setting (what the checkbox shows), apart from Performance mode. */
    get reduceFxSetting() { return st.reduceFx; },
    get dataSaverSetting() { return st.dataSaver; },
    get perf() { return perf; },
    set perf(v) { if (perf === !!v) return; perf = !!v; paint(); for (const f of subs) f(); },
    set reduceFx(v) { st.reduceFx = !!v; set('nabbit.reduceFx', st.reduceFx); paint(); for (const f of subs) f(); },
    get dataSaver() { return st.dataSaver || perf; },
    set dataSaver(v) { st.dataSaver = !!v; set('nabbit.dataSaver', st.dataSaver); paint(); for (const f of subs) f(); if (window.api && window.api.settingsSet) window.api.settingsSet({ dataSaver: st.dataSaver }).catch(() => {}); },
    onChange(f) { subs.add(f); },
    get audioBuffer() { return audioBuffer; },
    set audioBuffer(v) { if (BUFS.includes(v)) { audioBuffer = v; try { localStorage.setItem('nabbit.audioBuffer', v); } catch { /* not kept */ } } },
    /** The AudioContext's latencyHint for it. */
    get latencyHint() { return audioBuffer === 'small' ? 'interactive' : audioBuffer === 'large' ? 'playback' : 'balanced'; },
    /** "Data saver is on · Load …": what a panel shows instead of looking something up by itself. */
    waitNote(box, what, go) {
      box.textContent = '';
      const p = document.createElement('p');
      p.className = 'lp-nolyr lite-wait';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'link-btn'; b.textContent = `Load ${what}`;
      b.onclick = go;
      p.append('Data saver is on. ', b);
      box.append(p);
    },
  };
  // The switches in Settings (they're in the page by the time this runs, or soon after).
  const wire = () => {
    const a = document.getElementById('st-reducefx'), b = document.getElementById('st-datasaver');
    if (a && !a.dataset.wired) { a.dataset.wired = '1'; a.checked = st.reduceFx; a.addEventListener('change', () => { window.NabbitLite.reduceFx = a.checked; }); }
    if (b && !b.dataset.wired) { b.dataset.wired = '1'; b.checked = st.dataSaver; b.addEventListener('change', () => { window.NabbitLite.dataSaver = b.checked; }); }
    const c = document.getElementById('st-audiobuf'), note = document.getElementById('st-audiobuf-note');
    if (c && !c.dataset.wired) {
      c.dataset.wired = '1'; c.value = audioBuffer;
      c.addEventListener('change', () => { window.NabbitLite.audioBuffer = c.value; if (note) note.textContent = 'Changes when Nabbit restarts.'; });
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
  // The app's main side knows about Data saver too (it looks up the Discord cover for each song).
  addEventListener('load', () => { if (st.dataSaver && window.api && window.api.settingsSet) window.api.settingsSet({ dataSaver: true }).catch(() => {}); });
})();
