// Lights & screens (Settings → Lights & screens): the playing song, out to your gear.
//   SignalRGB: Nabbit's effect lights your whole setup in the cover's colours, pulsing on the beat
//   (the song's tempo, sent every few seconds so it stays in step) and brighter when the music's busy.
//   SteelSeries GG: title, artist and a progress bar on OLED screens.
// main.js does the sending (lights.js); nothing is sent when the app isn't running (it stops trying
// for a minute at a time). Each can be turned off here.
(() => {
  const $ = (id) => document.getElementById(id);
  if (!window.api || !window.api.lights) return;
  const KEY = 'nabbit.lights';
  let opt = { signal: true, gs: true, orgb: false };
  try { opt = { ...opt, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* defaults */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(opt)); } catch { /* not kept */ } };
  // Which lighting gets the song (main.js: SignalRGB's effect, OpenRGB lit by Nabbit itself).
  const cfg = () => window.api.lights('cfg', { signal: opt.signal, orgb: opt.orgb }).catch(() => {});
  cfg();
  for (const [id, k] of [['st-lt-signal', 'signal'], ['st-lt-gs', 'gs'], ['st-lt-orgb', 'orgb']]) {
    const cb = $(id);
    if (!cb) continue;
    cb.checked = opt[k];
    cb.onchange = () => {
      opt[k] = cb.checked; save(); cfg(); window.api.lights('retry');
      if (k === 'gs' && !cb.checked) window.api.lights('gs-stop');
      if (k === 'orgb') { song = ''; playing = null; setTimeout(orgbNote, 2500); orgbNote(); }
    };
  }
  // ---------- OpenRGB: its settings ----------
  // An effect for all devices (Nabbit's music effects), its colours, brightness, speed and beat; typing
  // on keyboards; and per device: the same, another effect, its own built-in effect, or left alone.
  // Kept here; main.js (openrgb.js) does the lighting.
  const OKEY = 'nabbit.orgb';
  let ocfg = { effect: 'flow', colors: 'cover', color1: '#ff2a6d', color2: '#05d9e8', brightness: 1, speed: 0.35, pulse: 0.6, idleColor: '#e2231a',
    typing: 'off', typingColor: 'cover', typingCustom: '#ffffff', typingFade: 0.6, typingEverywhere: false, devices: {} };
  try { ocfg = { ...ocfg, ...JSON.parse(localStorage.getItem(OKEY) || '{}') }; } catch { /* defaults */ }
  const osave = () => { try { localStorage.setItem(OKEY, JSON.stringify(ocfg)); } catch { /* not kept */ } if (window.api.lightsOrgbCfg) window.api.lightsOrgbCfg(ocfg).catch(() => {}); };
  if (window.api.lightsOrgbCfg) window.api.lightsOrgbCfg(ocfg).catch(() => {});
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); for (const k of kids) if (k != null) n.append(k); return n; };
  const pick = (label, opts, value, on, title) => {
    const sel = el('select', { title: title || '' });
    for (const [v, t] of opts) sel.append(el('option', { value: v, textContent: t }));
    sel.value = value;
    sel.onchange = () => on(sel.value);
    return el('label', { className: 'orgb-f' }, el('span', { textContent: label }), sel);
  };
  const slide = (label, value, on, min = 0, max = 1, stepv = 0.05, fmt = (x) => `${Math.round(x * 100)} %`) => {
    const r = el('input', { type: 'range', min, max, step: stepv, value });
    const v = el('em', { textContent: fmt(Number(value)) });
    r.oninput = () => { v.textContent = fmt(Number(r.value)); };
    r.onchange = () => on(Number(r.value));
    return el('label', { className: 'orgb-f' }, el('span', { textContent: label }), r, v);
  };
  const colour = (value, on) => { const c = el('input', { type: 'color', value }); c.onchange = () => on(c.value); return c; };
  let ostatus = null, oview = '';
  function paintOrgb() {
    const box = $('st-lt-orgb-box');
    if (!box) return;
    const st = ostatus;
    box.classList.toggle('hidden', !opt.orgb);
    if (!opt.orgb) return;
    // Not built again while you're using it (a list that moves under the mouse), unless what's there changed.
    const sig = JSON.stringify([st && st.connected, st && st.devices.map((d) => d.key), st && st.keysHelper]);
    if (sig === oview && box.childElementCount) return;
    oview = sig;
    box.textContent = '';
    const effects = (st && st.effects) || [{ id: 'flow', name: 'Flow' }];
    const set = (patch) => { Object.assign(ocfg, patch); osave(); };
    const again = () => { oview = ''; paintOrgb(); };
    // All devices.
    const about = el('p', { className: 'hint small' });
    const showAbout = () => { const e = effects.find((x) => x.id === ocfg.effect); about.textContent = e && e.about ? e.about : ''; };
    showAbout();
    const custom = el('span', { className: 'orgb-cols' + (ocfg.colors === 'custom' ? '' : ' hidden') }, colour(ocfg.color1, (v) => set({ color1: v })), colour(ocfg.color2, (v) => set({ color2: v })));
    box.append(
      el('div', { className: 'orgb-h', textContent: 'Effect' }),
      el('div', { className: 'orgb-row' },
        pick('Effect', effects.map((e) => [e.id, e.name]), ocfg.effect, (v) => { set({ effect: v }); showAbout(); }),
        pick('Colours', [['cover', 'The song’s cover'], ['custom', 'My colours'], ['rainbow', 'Rainbow']], ocfg.colors, (v) => { set({ colors: v }); custom.classList.toggle('hidden', v !== 'custom'); }),
        custom),
      about,
      el('div', { className: 'orgb-row' },
        slide('Brightness', ocfg.brightness, (v) => set({ brightness: v })),
        slide('Speed', ocfg.speed, (v) => set({ speed: v })),
        slide('Beat', ocfg.pulse, (v) => set({ pulse: v }))),
      el('div', { className: 'orgb-row' }, el('label', { className: 'orgb-f' }, el('span', { textContent: 'When nothing plays' }), colour(ocfg.idleColor, (v) => set({ idleColor: v })))));
    // Typing.
    const tcustom = colour(ocfg.typingCustom, (v) => set({ typingCustom: v }));
    tcustom.classList.toggle('hidden', ocfg.typingColor !== 'custom');
    const every = el('input', { type: 'checkbox', checked: !!ocfg.typingEverywhere, disabled: !(st && st.keysHelper) });
    every.onchange = () => set({ typingEverywhere: every.checked });
    box.append(
      el('div', { className: 'orgb-h', textContent: 'Typing (keyboards)' }),
      el('div', { className: 'orgb-row' },
        pick('When you type', ((st && st.typing) || [{ id: 'off', name: 'Off' }]).map((t) => [t.id, t.name]), ocfg.typing, (v) => set({ typing: v })),
        pick('Colour', [['cover', 'The song’s'], ['white', 'White'], ['custom', 'My colour']], ocfg.typingColor, (v) => { set({ typingColor: v }); tcustom.classList.toggle('hidden', v !== 'custom'); }),
        tcustom,
        slide('Fade', ocfg.typingFade, (v) => set({ typingFade: v }), 0.2, 2, 0.1, (x) => `${x.toFixed(1)} s`)),
      el('label', { className: 'check' }, every, ' Everywhere, not only while Nabbit is in front'),
      el('p', { className: 'hint small', textContent: st && st.keysHelper
        ? 'Everywhere uses bin\\nabbit-keys.exe: it tells Nabbit only which key went down (not what you type), for the lights, and nothing is kept.'
        : 'Keys light up while Nabbit is in front. For everywhere, build the small helper in keyhook\\ (see its README): it tells Nabbit only which key went down, never what you type.' }));
    // Each device.
    if (st && st.connected && st.devices.length) {
      box.append(el('div', { className: 'orgb-h', textContent: 'Devices' }));
      for (const d of st.devices) {
        const dc = { use: 'nabbit', effect: '', brightness: 1, modeSpeed: 0.5, modeCover: true, ...(ocfg.devices[d.key] || {}) };
        const setD = (patch) => { ocfg.devices[d.key] = { ...dc, ...patch }; Object.assign(dc, patch); osave(); };
        const opts = [['nabbit:', 'Same as all'], ...effects.map((e) => [`nabbit:${e.id}`, `Nabbit: ${e.name}`]), ...d.modes.map((m) => [`device:${m.name}`, `Its own: ${m.name}`]), ['off', 'Leave it alone']];
        const cur = dc.use === 'off' ? 'off' : dc.use === 'device' ? `device:${dc.mode || ''}` : `nabbit:${dc.effect || ''}`;
        const extra = el('span', { className: 'orgb-dx' });
        const paintExtra = () => {
          extra.textContent = '';
          if (dc.use === 'device') {
            const m = d.modes.find((x) => x.name === dc.mode);
            if (m && m.speed) extra.append(slide('Speed', dc.modeSpeed, (v) => setD({ modeSpeed: v })));
            if (m && m.colors) { const cb = el('input', { type: 'checkbox', checked: dc.modeCover !== false }); cb.onchange = () => setD({ modeCover: cb.checked }); extra.append(el('label', { className: 'check' }, cb, ' The song’s colours')); }
          } else if (dc.use === 'nabbit') extra.append(slide('Brightness', dc.brightness, (v) => setD({ brightness: v })));
        };
        paintExtra();
        box.append(el('div', { className: 'orgb-dev' },
          el('div', { className: 'orgb-dn' }, el('b', { textContent: d.name }), el('span', { textContent: ` ${d.type} · ${d.leds} LED${d.leds === 1 ? '' : 's'}` })),
          pick('', opts, cur, (v) => {
            if (v === 'off') setD({ use: 'off' });
            else if (v.startsWith('device:')) setD({ use: 'device', mode: v.slice(7) });
            else setD({ use: 'nabbit', effect: v.slice(7) });
            paintExtra();
          }),
          extra));
      }
    }
    void again;
  }
  // OpenRGB: connected (and to what), or why not.
  async function orgbNote() {
    const n = $('st-lt-orgb-note');
    if (!n || !window.api.lightsOrgbStatus) return;
    let st = null;
    try { st = await window.api.lightsOrgbStatus(); } catch { st = null; }
    ostatus = st;
    paintOrgb();
    if (!st || !st.on) { n.textContent = 'In OpenRGB, open SDK Server and click Start Server (or start OpenRGB with --server), then turn this on. Nabbit lights your devices itself; turning it off gives them back their own effect.'; return; }
    n.textContent = st.connected ? `Lighting ${st.devices.length} device${st.devices.length === 1 ? '' : 's'}.${st.error ? ` ${st.error}` : ''}` : (st.error || 'Connecting to OpenRGB…');
  }
  orgbNote();
  if (window.api.onSettings) window.api.onSettings(() => orgbNote());
  // The spectrum for the Spectrum effect (about 20 times a second, only while one uses it).
  const usesSpectrum = () => ocfg.effect === 'spectrum' || Object.values(ocfg.devices || {}).some((d) => d && d.use === 'nabbit' && d.effect === 'spectrum');
  setInterval(() => {
    if (!opt.orgb || !usesSpectrum()) return;
    const b = window.PlayerFx && window.PlayerFx.bands ? window.PlayerFx.bands() : null;
    if (b) window.api.lights('bands', b).catch(() => {});
  }, 50);
  // Keys pressed while Nabbit is in front (the typing effect; only which key, for the lights).
  document.addEventListener('keydown', (e) => {
    if (!opt.orgb || ocfg.typing === 'off' || e.repeat || !e.code) return;
    window.api.lights('key', e.code).catch(() => {});
  }, true);
  const note = $('st-lt-note');
  const say = (t) => { if (note) note.textContent = t; };
  if ($('st-lt-install')) $('st-lt-install').onclick = async () => {
    try {
      const r = await window.api.lightsSignalInstall();
      say(r.signalrgbFound
        ? 'Added. Restart SignalRGB, then pick “Nabbit” in its Lighting Effects (or press “Use it now”).'
        : `Saved to ${r.path} — install SignalRGB, then pick “Nabbit” in its Lighting Effects.`);
    } catch (e) { say(`Couldn't add it: ${e.message || e}`); }
  };
  if ($('st-lt-apply')) $('st-lt-apply').onclick = () => window.api.lightsSignalApply();

  // ---------- Out to the gear ----------
  let song = '', playing = null, lastBeat = 0, lastGs = 0, lastPlay = 0, lastE = -1, eSmooth = 0, lastEAt = 0;
  const L = (kind, arg) => window.api.lights(kind, arg).catch(() => false);
  const rgb = () => opt.signal || opt.orgb; // the song's colours and beat wanted by either

  // The cover's main colours: drawn small, its pixels to main.js (lights.js picks the colours).
  function coverUrl() {
    const box = $('lp-cover');
    const m = box && /url\("?(.*?)"?\)$/.exec(getComputedStyle(box).backgroundImage || '');
    return m ? m[1] : null;
  }
  function coverPixels() {
    const src = coverUrl();
    if (!src) return Promise.resolve(null);
    const m = [null, src];
    return new Promise((resolve) => {
      const img = new Image();
      if (/^https?:/.test(m[1])) img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = c.height = 32;
          const x = c.getContext('2d', { willReadFrequently: true });
          x.drawImage(img, 0, 0, 32, 32);
          resolve(Array.from(x.getImageData(0, 0, 32, 32).data));
        } catch { resolve(null); } // a picture from elsewhere that can't be read
      };
      img.onerror = () => resolve(null);
      img.src = m[1];
    });
  }

  setInterval(async () => {
    if (!rgb() && !opt.gs) return;
    const P = window.Player;
    const now = P && P.nowInfo;
    const id = (P && P.songId) || '';
    const t = performance.now();
    if (!now) {
      if (playing !== false && song) { playing = false; if (rgb()) L('signal', 'stop'); if (opt.gs) L('gs-stop'); }
      song = '';
      return;
    }
    if (id !== song) {
      song = id; lastBeat = 0; lastGs = 0;
      // The cover takes a moment to show: its colours once it's there.
      // A picture from the web is read by main.js (the page isn't allowed to read another site's pixels,
      // so streamed songs' covers used to give no colours).
      if (rgb()) setTimeout(async () => {
        if (song !== id) return;
        const url = coverUrl();
        if (/^https:/.test(url || '')) { L('cover-url', url); return; }
        const px = await coverPixels();
        if (px && song === id) L('cover', px);
      }, 900);
    }
    if (now.playing !== playing) {
      playing = now.playing;
      if (rgb()) L('signal', playing ? 'play' : 'pause');
      lastGs = 0; lastPlay = t;
    }
    // Still playing (every 10 s): the effect goes back to its idle colour after 30 s of nothing, which a
    // song without a known tempo or a steady level could reach.
    if (rgb() && playing && t - lastPlay > 10000) { lastPlay = t; L('signal', 'play'); }
    if (rgb() && playing) {
      // The tempo now and then (and right after a song starts), so the effect's beat stays in step.
      const b = P.beat;
      if (b && t - lastBeat > 4000) { lastBeat = t; L('beat', { bpm: b.bpm, offset: b.offset, time: b.time, rate: b.rate }); }
      // How full the sound is, smoothed, about 4 times a second when it changes (needs Effects' sound
      // graph: it's up once any effect, the limiter or Even out loudness has been on).
      const fx = window.PlayerFx;
      const p = fx && fx.energy ? fx.energy() : null;
      if (p != null) {
        eSmooth += (Math.min(1, p * 2.2) - eSmooth) * 0.35;
        if (t - lastEAt > 250 && Math.abs(eSmooth - lastE) > 0.04) { lastEAt = t; lastE = eSmooth; L('energy', eSmooth); }
      }
    }
    // OLED: once a second while playing (the progress bar), every 10 s while paused (kept showing).
    if (opt.gs && t - lastGs > (playing ? 1000 : 10000)) { lastGs = t; L('gs-now', now); }
  }, 120);
})();
