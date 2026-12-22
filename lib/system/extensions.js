// Plug-ins and themes (Settings → Plug-ins & themes). Pure: reading and checking their manifests, and
// the examples Nabbit can write for you. main.js finds them in <userData>/plugins and <userData>/themes.
//
// A theme: a folder with theme.json { name, author, description, version, base: 'dark' | 'light' | 'any',
// vars: { '--bg': '#101010', … } } and, optionally, theme.css (any CSS). Applied over Nabbit's own look.
//
// A plug-in: a folder with plugin.json { id, name, version, description, author, main: 'plugin.js',
// permissions: ['network', 'player', 'notify'] } and its script. It runs in a worker of its own (no
// access to the page, your files or Nabbit's internals) and talks to Nabbit through `nabbit` (see
// PLUGIN_API below and the example). Plug-ins are off until you turn each one on.

const PERMISSIONS = {
  player: 'See what’s playing and control the music (play, pause, seek, volume, the queue)',
  library: 'Read your music library and playlists',
  video: 'See what video is on and control the video player',
  ui: 'Add buttons, menu items, keyboard shortcuts and windows to Nabbit',
  style: 'Change how Nabbit looks (CSS of its own)',
  audio: 'Hear the music as it plays (its spectrum, loudness and beat)',
  effect: 'Change how your music sounds, while its effect is on',
  visualizer: 'Draw in the visualizer, to the music’s beat and loudness',
  files: 'Open files you pick and save files where you say',
  clipboard: 'Copy text to your clipboard',
  links: 'Open web pages in your browser',
  network: 'Fetch things from the internet (https only)',
  notify: 'Show messages in Nabbit and notifications on your desktop',
  panel: 'Add a page of its own to Player mode',
  sources: 'Provide video streams for Movies & TV',
};
const ID = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

/** plugin.json → a checked manifest (throws with what's wrong). */
function pluginManifest(json, folder) {
  if (!json || typeof json !== 'object') throw new Error('plugin.json isn’t valid JSON.');
  const id = str(json.id, 64).toLowerCase() || String(folder || '').toLowerCase();
  if (!ID.test(id)) throw new Error('Its id should be lower-case letters, numbers, dots and dashes.');
  const main = str(json.main, 100) || 'plugin.js';
  if (!/^[\w.-]+\.js$/.test(main)) throw new Error('"main" should be a .js file in the plug-in’s folder.');
  const perms = (Array.isArray(json.permissions) ? json.permissions : []).map(String).filter((p) => p in PERMISSIONS);
  return { id, name: str(json.name, 60) || id, version: str(json.version, 20) || '0.0.0', description: str(json.description, 300), author: str(json.author, 60), main, permissions: [...new Set(perms)], settings: pluginSettings(json.settings) };
}
// The files of a plug-in's zip → { manifest, files } (checked; its folder in the zip, if any, taken off).
const PLUG_FILE = /^(?!.*\.\.)[\w-][\w .-]{0,80}(?:\/[\w-][\w .-]{0,80}){0,2}\.(js|json|md|txt|png|jpe?g|webp)$/i;
function readPluginZip(list) {
  let files = list.map((f) => ({ name: f.name.replace(/\\/g, '/'), data: f.data })).filter((f) => !/^__MACOSX\//.test(f.name));
  const mf = files.filter((f) => /^([^/]+\/)?plugin\.json$/i.test(f.name)).sort((a, b) => a.name.length - b.name.length)[0];
  if (!mf) throw new Error('There’s no plugin.json in that file, so it isn’t a Nabbit plug-in.');
  const top = mf.name.slice(0, -'plugin.json'.length);
  files = files.filter((f) => f.name.startsWith(top)).map((f) => ({ ...f, name: f.name.slice(top.length) })).filter((f) => PLUG_FILE.test(f.name));
  let json;
  try { json = JSON.parse(mf.data.toString('utf8').replace(/^\uFEFF/, '')); } catch { throw new Error('Its plugin.json isn’t valid JSON.'); }
  const manifest = pluginManifest(json, top.replace(/\/$/, ''));
  if (!files.some((f) => f.name === manifest.main)) throw new Error(`${manifest.main} is missing from it.`);
  return { manifest, files };
}
// Its own settings, shown under it in Settings → Plug-ins & themes: [{ key, label, type: 'toggle' | 'text' |
// 'number' | 'select' | 'color', default, options: [{ value, label }] (select), min, max, step (number) }].
const SETTING_TYPES = ['toggle', 'text', 'number', 'select', 'color'];
function pluginSettings(list) {
  const out = [];
  for (const d of Array.isArray(list) ? list.slice(0, 30) : []) {
    if (!d || typeof d !== 'object') continue;
    const key = str(d.key, 40);
    if (!/^[\w.-]{1,40}$/.test(key) || out.some((x) => x.key === key)) continue;
    const type = SETTING_TYPES.includes(d.type) ? d.type : 'text';
    const s = { key, label: str(d.label, 80) || key, type };
    if (type === 'toggle') s.default = d.default === true;
    else if (type === 'number') { s.default = Number.isFinite(+d.default) ? +d.default : 0; for (const k of ['min', 'max', 'step']) if (Number.isFinite(+d[k])) s[k] = +d[k]; }
    else if (type === 'select') {
      s.options = (Array.isArray(d.options) ? d.options : []).slice(0, 50).map((o) => (o && typeof o === 'object' ? { value: str(String(o.value ?? ''), 100), label: str(String(o.label ?? o.value ?? ''), 80) } : { value: str(String(o), 100), label: str(String(o), 80) })).filter((o) => o.value);
      if (!s.options.length) continue;
      s.default = s.options.some((o) => o.value === String(d.default)) ? String(d.default) : s.options[0].value;
    } else if (type === 'color') s.default = /^#[0-9a-f]{6}$/i.test(d.default || '') ? d.default : '#ff2a1f';
    else s.default = str(d.default == null ? '' : String(d.default), 500);
    out.push(s);
  }
  return out;
}
const VAR = /^--[a-z0-9-]{1,40}$/i;
const VALUE = /^[^;{}<>\\]{1,300}$/;
// A theme's own pictures and fonts: files in its folder (up to two sub-folders deep), served to the page as
// nbtheme://<theme id>/<file> (main.js). Only these kinds of file; nothing outside the theme's folder.
const ASSET = /^(?!.*\.\.)[\w-][\w .-]{0,80}(?:\/[\w-][\w .-]{0,80}){0,2}\.(png|jpe?g|gif|webp|avif|svg|woff2?|ttf|otf)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf' };
const assetFile = (f) => { const v = String(f || '').trim().replace(/\\/g, '/').replace(/^\.\//, ''); return ASSET.test(v) ? v : ''; };
const assetUrl = (id, f) => `nbtheme://${id}/${f.split('/').map(encodeURIComponent).join('/')}`;
const URLS = /url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi;
/** url(…)s in a theme's CSS or colours: data: kept, the theme's own files pointed at nbtheme://, anything else removed. */
function localUrls(text, id) {
  return String(text || '').replace(URLS, (m, q, u) => {
    if (/^data:/i.test(u.trim())) return m;
    const f = id ? assetFile(u) : '';
    return f ? `url("${assetUrl(id, f)}")` : 'none';
  });
}
/** theme.json → a checked theme: only CSS custom properties with plain values (url() only to its own files). */
function themeManifest(json, folder) {
  if (!json || typeof json !== 'object') throw new Error('theme.json isn’t valid JSON.');
  const id = String(folder || '').toLowerCase();
  if (!ID.test(id)) throw new Error('The theme’s folder name should be lower-case letters, numbers, dots and dashes.');
  const vars = {};
  for (const [k, v] of Object.entries(json.vars || {})) {
    const val = String(v).trim();
    if (!VAR.test(k) || !VALUE.test(val) || /expression|@import|javascript:/i.test(val)) continue;
    if (/url\s*\(/i.test(val) && [...val.matchAll(URLS)].some((m) => !assetFile(m[2]) && !/^data:/i.test(m[2]))) continue;
    vars[k] = val;
  }
  // Fonts of its own: [{ family, file, weight, style }] (or { "Family": "file.woff2" }).
  const fl = Array.isArray(json.fonts) ? json.fonts : Object.entries(json.fonts && typeof json.fonts === 'object' ? json.fonts : {}).map(([family, file]) => ({ family, file }));
  const fonts = fl.slice(0, 12).map((f) => ({ family: str(f && f.family, 60).replace(/['"\\;{}<>]/g, ''), file: assetFile(f && f.file), weight: /^\d{3}$|^(normal|bold)$/.test(String(f && f.weight)) ? String(f.weight) : '', style: f && f.style === 'italic' ? 'italic' : '' })).filter((f) => f.family && f.file && /\.(woff2?|ttf|otf)$/i.test(f.file));
  // A picture behind everything: "background": "bg.jpg" or { image, dim (0–1, how much the colour covers it), blur (px) }.
  const b = typeof json.background === 'string' ? { image: json.background } : json.background && typeof json.background === 'object' ? json.background : null;
  const img = b && assetFile(b.image);
  const background = img && !/\.(woff2?|ttf|otf)$/i.test(img) ? { image: img, dim: Math.max(0, Math.min(1, Number.isFinite(+b.dim) ? +b.dim : 0.6)), blur: Math.max(0, Math.min(40, Number(b.blur) || 0)) } : null;
  return { id, name: str(json.name, 60) || id, author: str(json.author, 60), description: str(json.description, 300), version: str(json.version, 20) || '1.0', base: ['dark', 'light'].includes(json.base) ? json.base : 'any', vars, fonts, background, css: str(json.css, 100) || 'theme.css', family: str(json.family, 60), preset: str(json.preset, 40), ai: json.ai === true };
}
/** A theme's own CSS, made safe to add: no @import (it can't fetch more), only data: and its own files in url(). */
function cleanCss(css, id) {
  return localUrls(String(css || '').slice(0, 200000).replace(/@import[^;]*;?/gi, ''), id);
}
// Reduce effects and Performance mode (html.lite-fx) still hold with a theme on: its animations, transitions
// and see-through blurs are stopped like Nabbit's own. In a layer: an !important in a layer wins over any
// unlayered one, however specific, so a theme's own "!important" can't keep them going.
const LITE = '@layer nabbit-lite { html.lite-fx, html.lite-fx *, html.lite-fx::before, html.lite-fx::after, html.lite-fx *::before, html.lite-fx *::after { animation-duration: 0s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition-duration: 0s !important; transition-delay: 0s !important; backdrop-filter: none !important; } }';
/** Everything a theme adds, as CSS: its fonts, its background picture, its colours and its own CSS. */
function themeSheet(t, css) {
  const vars = Object.entries(t.vars || {}).map(([k, v]) => `${k}: ${localUrls(v, t.id)} !important;`).join(' ');
  const out = [];
  for (const f of t.fonts || []) out.push(`@font-face { font-family: "${f.family}"; src: url("${assetUrl(t.id, f.file)}"); font-display: swap;${f.weight ? ` font-weight: ${f.weight};` : ''}${f.style ? ` font-style: ${f.style};` : ''} }`);
  out.push(`:root, body { ${vars} }`);
  if (t.background) {
    // (Not "fixed": the page itself never scrolls, and a fixed picture is repainted more often.)
    out.push(`html, html.blur { background: var(--bg) url("${assetUrl(t.id, t.background.image)}") center / cover no-repeat; }`);
    // Blurring a picture the size of the window costs on every repaint: off with Reduce effects / Performance mode.
    if (t.background.blur) out.push(`html:not(.lite-fx)::before { content: ""; position: fixed; inset: -${t.background.blur * 2}px; z-index: -1; background: inherit; filter: blur(${t.background.blur}px); }`);
    const d = Math.round(t.background.dim * 100);
    out.push(`html body { background: color-mix(in srgb, var(--bg) ${d}%, transparent) !important; }`);
    out.push(`html .titlebar, html .sidebar, html .lp-bar { background: color-mix(in srgb, var(--panel) ${Math.min(100, d + 10)}%, transparent); }`);
  }
  out.push(cleanCss(css, t.id));
  out.push(LITE);
  return out.join('\n');
}

// ---------- Examples ----------
const EXAMPLE_PLUGIN = {
  'plugin.json': JSON.stringify({
    id: 'sleep-timer', name: 'Sleep timer', version: '1.0.0', author: 'Nabbit', description: 'Stops the music after 15, 30, 45 or 60 minutes, or at the end of the song. An example of a Nabbit plug-in: open its folder to see how it works.',
    main: 'plugin.js', permissions: ['player', 'notify', 'panel'],
  }, null, 2),
  'plugin.js': `// Sleep timer: an example Nabbit plug-in. It runs in a worker of its own; \`nabbit\` is its way to Nabbit.
// Everything returns a promise. Ask for what it needs in plugin.json "permissions"; you approve them when
// you turn it on. Events come to nabbit.on(name, fn).
//
// Always
//   nabbit.command(id, title, fn)           a command in the play bar's Plug-ins menu
//   nabbit.storage.get(k) / .set(k, v) / .keys() / .remove(k)     kept for this plug-in (1 MB)
//   nabbit.settings.all() / .get(k)         its settings (plugin.json "settings": [{ key, label, type:
//                                           'toggle' | 'text' | 'number' | 'select' | 'color', default,
//                                           options, min, max, step }]), shown under it in Settings;
//                                           on('settings', all) when you change one
//   nabbit.app.mode() / .info()             which section is showing ('player', 'video', 'toolbox' …);
//                                           on('mode', { mode })
//   nabbit.bus.send(topic, data)            to every other plug-in: on('bus', { from, topic, data })
// 'player'   nabbit.player.pause() .resume() .toggle() .next() .previous() .seek(sec) .volume(0–1?)
//            .time() → { t, duration, playing }  .now() / .song() (the song, in detail)  .lyrics()
//            .play(song) .playNext(song) .addToQueue(song)   (a song from nabbit.library)
//            on('song', song)  on('state', { playing })  on('time', { t, duration }) (each second)
// 'library'  nabbit.library.songs({ q, artist, album, limit }) → [{ path, title, artist, album, … }]
//            .artists() .albums(artist?) .playlists() .playlist(idOrName)
// 'video'    nabbit.video.now() → { file, name, t, duration, playing }  .toggle() .pause() .seek(sec)
//            .list() (your videos)  .open(file)
//            on('video', now)  on('video-state', { playing, t })  on('video-time', { t, duration })
// 'ui'       nabbit.ui.button(id, { where: 'playbar' | 'video', label: '★', title })  → on('ui:button', { id })
//            nabbit.ui.menuItem(id, { where: 'song' | 'plugins', label })   → on('ui:menu', { id, song })
//            nabbit.ui.shortcut(id, 'Ctrl+Shift+L')                          → on('ui:key', { id })
//            nabbit.ui.window(id, { title, html, width, height, x, y })  .update(id, html)  .close(id)
//              its HTML: plain tags, simple style="", and forms: <input data-field="name">, <select>,
//              <textarea>, <button data-action="go">  → on('ui:action', { window, action, values })
//            nabbit.ui.canvas(id, { title, width, height }) → { canvas, ctx, scale }: draw on it
//              (an OffscreenCanvas); on('ui:pointer', { id, x, y }) when it's clicked
//            nabbit.ui.dialog({ title, text | html, buttons: ['Cancel', 'OK'] }) → { button, values }
//            nabbit.ui.remove(id)                    a button, menu item, shortcut or window
// 'effect'   nabbit.effect({ id, name, what, params, presets, make })     an effect for the Effects panel;
//            see the Next door example (Settings → Plug-ins & themes → Effect)
// 'visualizer' nabbit.visualizer({ id, name, params, setup, draw })        a visualizer; see the Tunnel example
// 'panel'    nabbit.panel(id, title) / nabbit.render(id, html)   a page in Player mode (the same HTML);
//            its buttons → on('action', { panel, action, values })
// 'style'    nabbit.style.set(css) / .clear()       CSS of its own over Nabbit's look (no internet in it)
// 'audio'    nabbit.audio.now() → { bands: [16 × 0–1], energy, pulse, rms }
//            nabbit.audio.watch(fps) / .unwatch()   → on('audio', { bands, energy, pulse, rms })
// 'files'    nabbit.files.open({ accept: '.txt,.json', as: 'text' | 'base64' }) → { name, text | base64 } or null
//            nabbit.files.save(name, text | { base64 }) → the name saved, or null (you pick where)
// 'clipboard' nabbit.clipboard.write(text)    'links' nabbit.open(httpsUrl)
// 'notify'   nabbit.toast(text)  nabbit.notify(title, body) (a desktop notification)
// 'network'  nabbit.fetch(url, { method, headers, body }) → { status, ok, text }   (https only)

let until = 0, endOfSong = false, timer = null;
function stop() {
  clearTimeout(timer);
  until = 0; endOfSong = false;
  draw();
}
function start(minutes) {
  clearTimeout(timer);
  endOfSong = false;
  until = Date.now() + minutes * 60000;
  timer = setTimeout(() => { nabbit.player.pause(); nabbit.toast('Sleep timer: goodnight'); stop(); }, minutes * 60000);
  nabbit.toast(\`Sleep timer: the music stops in \${minutes} minutes\`);
  draw();
}
function draw() {
  const left = until ? Math.max(0, Math.round((until - Date.now()) / 60000)) : 0;
  const state = endOfSong ? 'Stopping at the end of this song.' : until ? \`Stopping in \${left} minute\${left === 1 ? '' : 's'}.\` : 'Off.';
  nabbit.render('timer', \`<h3>Sleep timer</h3><p>\${state}</p>
    <p><button data-action="15">15 min</button> <button data-action="30">30 min</button> <button data-action="45">45 min</button> <button data-action="60">60 min</button></p>
    <p><button data-action="song">At the end of this song</button> <button data-action="off">Off</button></p>\`);
}
nabbit.panel('timer', 'Sleep timer');
for (const m of [15, 30, 45, 60]) nabbit.command(\`stop-\${m}\`, \`Sleep timer: \${m} minutes\`, () => start(m));
nabbit.command('stop-song', 'Sleep timer: end of this song', () => { stop(); endOfSong = true; nabbit.toast('Sleep timer: the music stops after this song'); draw(); });
nabbit.command('off', 'Sleep timer: off', () => { stop(); nabbit.toast('Sleep timer off'); });
nabbit.on('action', ({ action }) => {
  if (action === 'off') stop();
  else if (action === 'song') { stop(); endOfSong = true; draw(); }
  else start(Number(action));
});
nabbit.on('song', () => { if (endOfSong) { nabbit.player.pause(); nabbit.toast('Sleep timer: goodnight'); stop(); } });
setInterval(() => { if (until) draw(); }, 30000);
draw();
`,
};
// An effect and a visualizer to start from.
const EXAMPLE_EFFECT = {
  'plugin.json': JSON.stringify({ id: 'next-door', name: 'Next door', version: '1.0.0', author: 'Nabbit', description: 'Your music, coming through the wall. An example effect: change it as you like.', main: 'plugin.js', permissions: ['effect'] }, null, 2),
  'plugin.js': `// Next door: an example effect. Turn it on, then pick it in the Effects panel (+ Add an effect).
//
// nabbit.effect({ id, name, what, params, presets, make })
//   params    its sliders: { key, label, min, max, step, default, unit }, or a list: { key, label, options: ['a', 'b'], default }
//   presets   { name: { key: value } }: buttons over the sliders
//   make(sampleRate) → { set(p), process(L, R, n) }
//             set(p): the sliders moved (p.wall …); called once before the first sound too
//             process(L, R, n): n samples of the left and right channel (-1 to 1), changed in place
// It's called about 94 times a second, so keep it quick: no new arrays, no console.log in process().
// If it's too slow or throws, Nabbit turns it off and says so; the music plays on.

nabbit.effect({
  id: 'next-door',
  name: 'Next door',
  what: 'Music through a wall',
  params: [
    { key: 'wall', label: 'Wall', min: 0, max: 100, step: 1, default: 60, unit: '%' },
    { key: 'room', label: 'Room', min: 0, max: 100, step: 1, default: 35, unit: '%' },
    { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, default: 100, unit: '%' },
  ],
  presets: {
    'Thin wall': { wall: 35, room: 20, mix: 100 },
    'Party next door': { wall: 65, room: 40, mix: 100 },
    'Down the street': { wall: 95, room: 70, mix: 100 },
  },
  make(sampleRate) {
    // The wall: two low-pass filters for each channel. The room: a few echoes, mixed back in.
    const low = [[0, 0], [0, 0]];
    const size = Math.ceil(sampleRate * 0.12);
    const past = [new Float32Array(size), new Float32Array(size)];
    const taps = [0.023, 0.041, 0.067, 0.103].map((s) => Math.floor(s * sampleRate));
    let at = 0, a = 0.1, room = 0, mix = 1, gain = 1;
    return {
      set(p) {
        const hz = 6000 * Math.pow(0.03, p.wall / 100); // 6000 Hz down to 180 Hz
        a = 1 - Math.exp(-2 * Math.PI * hz / sampleRate);
        gain = 1 + p.wall / 100;
        room = p.room / 100;
        mix = p.mix / 100;
      },
      process(L, R, n) {
        for (let i = 0; i < n; i++) {
          for (let c = 0; c < 2; c++) {
            const ch = c ? R : L, f = low[c], buf = past[c];
            f[0] += (ch[i] - f[0]) * a;
            f[1] += (f[0] - f[1]) * a;
            let echo = 0;
            for (const t of taps) echo += buf[(at + size - t) % size];
            const wet = f[1] + echo * 0.25 * room;
            buf[at] = wet;
            ch[i] = ch[i] * (1 - mix) + wet * gain * mix;
          }
          at = (at + 1) % size;
        }
      },
    };
  },
});
`,
};
const EXAMPLE_VISUALIZER = {
  'plugin.json': JSON.stringify({ id: 'tunnel', name: 'Tunnel', version: '1.0.0', author: 'Nabbit', description: 'Rings coming at you, pushed along by the beat. An example visualizer: change it as you like.', main: 'plugin.js', permissions: ['visualizer'] }, null, 2),
  'plugin.js': `// Tunnel: an example visualizer. Turn it on, press V in the player, and pick it at the top.
//
// nabbit.visualizer({ id, name, description, params, context, setup, draw, resize })
//   params    its settings: { key, label, type: 'int' | 'range' | 'color' | 'toggle' | 'select', min, max, step, options, default }
//   context   '2d' (what you get if you leave it out), 'webgl' or 'webgl2'
//   setup(v)  once: v = { canvas, ctx, width, height, params, state } (keep your own things in v.state)
//   draw(v, a, p)  every frame. p = its settings now. a = the sound:
//             a.time, a.dt (seconds), a.playing, a.level, a.bass, a.mid, a.treble (0 to 1),
//             a.beat (0, or how hard on the frame a beat lands), a.bins(n) (n bars, low to high, 0 to 1),
//             a.wave (the waveform, -1 to 1), a.song { title, artist, album }

nabbit.visualizer({
  id: 'tunnel',
  name: 'Tunnel',
  description: 'Rings coming at you, pushed along by the beat.',
  params: [
    { key: 'rings', label: 'Rings', type: 'int', min: 4, max: 40, default: 18 },
    { key: 'speed', label: 'Speed', type: 'range', min: 0, max: 2, step: 0.05, default: 0.6 },
    { key: 'color', label: 'Color', type: 'color', default: '#ff2a1f' },
  ],
  setup(v) { v.state.z = 0; v.state.kick = 0; },
  draw(v, a, p) {
    const { ctx, width: w, height: h, state: s } = v;
    s.kick = Math.max(a.beat ? 1 : 0, s.kick - a.dt * 3);
    s.z = (s.z + a.dt * p.speed * (0.4 + a.level * 2 + s.kick * 2)) % 1;
    ctx.fillStyle = '#050506';
    ctx.fillRect(0, 0, w, h);
    const bars = a.bins(48);
    ctx.strokeStyle = p.color;
    for (let k = 0; k < p.rings; k++) {
      const z = (k + s.z) / p.rings;             // 0 far away, 1 right here
      const r = Math.pow(z, 2.2) * Math.max(w, h) * 0.75;
      ctx.globalAlpha = Math.min(1, z * 1.6);
      ctx.lineWidth = 1 + z * z * h * 0.012;
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const t = (i / 96) * Math.PI * 2 + k * 0.2;
        const bump = 1 + bars[i < 48 ? i : 95 - Math.min(95, i)] * 0.35;
        ctx.lineTo(w / 2 + Math.cos(t) * r * bump, h / 2 + Math.sin(t) * r * bump);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  },
});
`,
};
const EXAMPLES = { timer: EXAMPLE_PLUGIN, effect: EXAMPLE_EFFECT, visualizer: EXAMPLE_VISUALIZER };
function exampleTheme(vars) {
  return {
    'theme.json': JSON.stringify({ name: 'My theme', author: 'You', description: 'Your colours: change any of these, then pick it in Settings → Plug-ins & themes (Reload after saving).', version: '1.0', base: 'any', vars }, null, 2),
    'theme.css': `/* Any CSS here is added after Nabbit's own, e.g.:
.lp-np-title { letter-spacing: .05em; }

Pictures and fonts: put the files in this folder (or a folder inside it) and point at them by name:
.lp-bar { background-image: url("img/stripes.png"); }

In theme.json you can also add:
  "background": { "image": "bg.jpg", "dim": 0.6, "blur": 0 }   a picture behind everything (dim: how much
                                                              the theme's colour covers it, 0–1)
  "fonts": { "My Font": "fonts/MyFont.woff2" }                then use it: "vars": { "--display": "'My Font'" }
Nabbit's fonts are --mono (most text), --display (titles) and --pixel (small labels).
Pictures: png, jpg, gif, webp, avif, svg. Fonts: woff2, woff, ttf, otf. Nothing from the internet.
*/
`,
  };
}
// The colours a theme can set (Nabbit's own, read from the page when making an example).
const THEME_VARS = ['--bg', '--panel', '--panel-2', '--line', '--line-strong', '--text', '--muted', '--hover', '--active', '--accent', '--on-accent', '--red', '--on-red', '--ok', '--err'];

module.exports = { EXAMPLES, readPluginZip, PERMISSIONS, pluginManifest, pluginSettings, themeManifest, cleanCss, themeSheet, localUrls, assetFile, MIME, EXAMPLE_PLUGIN, exampleTheme, THEME_VARS };
