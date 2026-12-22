// The interface demo's library with your own music: "+ Add folder" (Player), or "Use your own music" under the
// demo. The folder is read right here in the browser (demo-tags.js); nothing is uploaded, and it's gone when the
// page is closed. base: demo.js's own sample library, which is switched off (not removed) once you add yours.
window.DemoLibrary = ({ base, listen, emit }) => {
  const AUDIO = /\.(mp3|flac|m4a|m4b|aac|ogg|oga|opus|wav)$/i, PICTURE = /^(cover|folder|front|album|albumart.*)\.(jpe?g|png|webp)$/i;
  const MOST = 5000;
  const songs = new Map();   // path → { file, track, cover: Blob | null, lyrics }
  const lrc = new Map(), art = new Map(); // a song's .lrc by its path without the ending; a folder's picture
  const urls = new Map();    // File or Blob → its address here
  const SAMPLE = ['C:\\Users\\you\\Music', 'C:\\Users\\you\\Downloads'];
  let folders = [], removed = new Set(), off = new Set(), sample = null, busy = false;
  const urlOf = (b) => { if (!urls.has(b)) urls.set(b, URL.createObjectURL(b)); return urls.get(b); };
  const toast = (t) => { if (window.Player && window.Player.toast) window.Player.toast(t); };
  const can = document.createElement('audio');
  const PLAYS = { mp3: 'audio/mpeg', flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg; codecs="opus"', wav: 'audio/wav', aac: 'audio/aac', m4a: 'audio/mp4', m4b: 'audio/mp4' };
  const plays = (ext, codec) => !!can.canPlayType(codec === 'ALAC' ? 'audio/mp4; codecs="alac"' : PLAYS[ext] || '');
  const dirOf = (p) => p.slice(0, p.lastIndexOf('\\'));

  // ---------- Picking a folder: [{ path: ['Music', 'Artist', 'song.mp3'], file }] ----------
  async function pick() {
    if (window.showDirectoryPicker) {
      let dir;
      try { dir = await window.showDirectoryPicker({ mode: 'read' }); } catch (e) { if (e && e.name === 'AbortError') return null; dir = null; }
      if (dir) {
        const out = [];
        const walk = async (d, at) => { for await (const [name, h] of d.entries()) { if (out.length > MOST * 3) return; if (h.kind === 'directory') { if (!name.startsWith('.')) await walk(h, [...at, name]); } else if (AUDIO.test(name) || PICTURE.test(name) || /\.lrc$/i.test(name)) out.push({ path: [...at, name], get: () => h.getFile() }); } };
        await walk(dir, [dir.name || 'Music']);
        return out;
      }
    }
    // (Firefox and Safari: the older way; a phone without folders: the songs themselves)
    return new Promise((resolve) => {
      const i = document.createElement('input');
      i.type = 'file'; i.multiple = true; i.webkitdirectory = true;
      if (!('webkitdirectory' in i) || /iPhone|iPad/.test(navigator.userAgent)) { i.webkitdirectory = false; i.accept = 'audio/*'; }
      i.onchange = () => resolve([...i.files].map((file) => ({ path: (file.webkitRelativePath || `Your music/${file.name}`).split('/'), get: async () => file })));
      i.oncancel = () => resolve(null);
      i.click();
    });
  }

  // What the file's name and folders say, for what its tags don't: "Artist/Album/01 - Title.mp3".
  function named(parts) {
    const s = parts[parts.length - 1].replace(/\.[^.]+$/, '').replace(/_/g, ' ');
    const m = /^(?:(\d{1,3})[\s.)-]+)?(.*)$/.exec(s), dash = m[2].split(/ - /);
    const up = parts.slice(1, -1);
    return { track: Number(m[1]) || 0, title: (dash.length > 1 ? dash.slice(1).join(' - ') : m[2]).trim() || s, artist: dash.length > 1 ? dash[0].trim() : up.length > 1 ? up[up.length - 2] : '', album: up.length > 1 ? up[up.length - 1] : '' };
  }
  async function add() {
    if (busy) { toast('Still reading the last folder'); return null; }
    const got = await pick();
    if (!got) return null;
    busy = true;
    try {
      const root = `C:\\${got.length ? got[0].path[0] : ''}`, at = (p) => `C:\\${p.join('\\')}`;
      const list = got.filter((x) => AUDIO.test(x.path[x.path.length - 1]));
      if (!list.length) { toast('No music found in that folder (MP3, FLAC, M4A, OGG, Opus or WAV)'); return null; }
      if (list.length > MOST) toast(`That's a lot of music: the demo takes the first ${MOST.toLocaleString()} songs`);
      const take = list.slice(0, MOST), fresh = new Map();
      for (const x of got) { const n = x.path[x.path.length - 1]; if (/\.lrc$/i.test(n)) lrc.set(at(x.path).replace(/\.lrc$/i, '').toLowerCase(), x.get); else if (PICTURE.test(n) && !art.has(dirOf(at(x.path)))) art.set(dirOf(at(x.path)), x.get); }
      let done = 0, next = 0;
      const one = async () => {
        while (next < take.length) {
          const x = take[next++], path = at(x.path);
          try {
            const file = await x.get(), t = await window.DemoTags.read(file).catch(() => ({})), n = named(x.path), ext = file.name.split('.').pop().toLowerCase();
            fresh.set(path, { file, cover: t.cover || null, lyrics: t.lyrics || '', track: {
              path, ext, title: t.title || n.title, artist: t.artist || n.artist || 'Unknown artist', albumArtist: t.albumArtist || t.artist || n.artist || '', album: t.album || n.album, track: t.track || n.track, disc: t.disc || 1, year: t.year || 0, genre: t.genre || '',
              duration: t.duration || 0, codec: t.codec || ext.toUpperCase(), rate: t.rate || 0, bits: t.bits || 0, kbps: t.kbps || 0, channels: t.channels || 2, size: file.size, mtime: file.lastModified,
              hasCover: !!t.cover || art.has(dirOf(path)), hasLyrics: !!t.lyrics || lrc.has(path.replace(/\.[^.]+$/, '').toLowerCase()), playable: plays(ext, t.codec), rating: 0, loved: false } });
          } catch { /* gone, or can't be read */ }
          done++;
          if (done % 5 === 0 || done === take.length) emit('lib-progress', { done, total: take.length });
        }
      };
      await Promise.all(Array.from({ length: 6 }, one));
      for (const [k, v] of fresh) songs.set(k, v);
      if (!folders.includes(root)) folders.push(root);
      off.delete(root);
      for (const d of SAMPLE) off.add(d);
      emit('lib-changed');
      const no = [...fresh.values()].filter((s) => !s.track.playable).length;
      toast(`${fresh.size.toLocaleString()} song${fresh.size === 1 ? '' : 's'} added. They stay on this computer.${no ? ` This browser can't play ${no} of them.` : ''}`);
      return all();
    } finally { busy = false; }
  }

  const all = () => [...folders, ...SAMPLE.filter((d) => !removed.has(d))];
  const inside = (p, d) => p.startsWith(`${d}\\`);
  async function get() {
    if (!sample) sample = await base.libGet();
    const every = [...[...songs.values()].map((s) => s.track), ...sample.tracks].filter((t) => all().some((d) => inside(t.path, d)));
    const counts = Object.fromEntries(all().map((d) => [d, every.filter((t) => inside(t.path, d)).length]));
    return { folders: all(), off: all().filter((d) => off.has(d)), counts, tracks: every.filter((t) => !all().some((d) => off.has(d) && inside(t.path, d))), scanning: false };
  }
  // The song's real waveform (long ones keep the sample's: they'd take too much memory to unpack here).
  const waves = new Map();
  async function wave(s) {
    if (s.track.duration > 15 * 60 || s.file.size > 120e6) return null;
    const c = new OfflineAudioContext(1, 1, 22050), b = await c.decodeAudioData(await s.file.arrayBuffer());
    const n = 1200, d = b.getChannelData(0), step = d.length / n, out = new Array(n);
    let top = 0;
    for (let i = 0; i < n; i++) { let m = 0; for (let k = Math.floor(i * step), e = Math.floor((i + 1) * step); k < e; k += 3) { const v = Math.abs(d[k]); if (v > m) m = v; } out[i] = m; if (m > top) top = m; }
    return top ? out.map((v) => v / top) : out;
  }
  const mine = (p) => songs.get(p);
  // For the button under the demo (demo/index.html).
  window.DemoAddMusic = async () => { if (window.NabbitMode) window.NabbitMode.set('player'); const b = document.querySelector('[data-v="local"]'); if (b) b.click(); document.getElementById('lib-add').click(); };

  return {
    libGet: get, libAddFolder: add, libScan: async () => { emit('lib-changed'); return true; }, onLibChanged: listen('lib-changed'), onLibProgress: listen('lib-progress'),
    libRemoveFolder: async (d) => {
      removed.add(d); folders = folders.filter((x) => x !== d);
      for (const [p, s] of songs) if (inside(p, d)) { for (const b of [s.file, s.cover]) if (b && urls.has(b)) { URL.revokeObjectURL(urls.get(b)); urls.delete(b); } songs.delete(p); waves.delete(p); }
      if (!folders.length) off.clear();
      emit('lib-changed');
      return all();
    },
    libFolderOn: async (d, on) => { if (on) off.delete(d); else off.add(d); return get(); },
    libRate: async (p, o) => { const s = mine(p); if (s) Object.assign(s.track, o); return o; },
    mediaUrl: async (p) => { const s = mine(p); return s ? urlOf(s.file) : base.mediaUrl(p); },
    libCover: async (p, ...a) => {
      const s = mine(p);
      if (!s) return base.libCover(p, ...a);
      if (!s.cover && art.has(dirOf(p))) { let f = art.get(dirOf(p)); if (typeof f === 'function') { f = f(); art.set(dirOf(p), f); } s.cover = await f; } // (one picture for the whole folder)
      return s.cover ? urlOf(s.cover) : null;
    },
    libLyrics: async (p, o) => {
      const s = mine(p);
      if (!s) return base.libLyrics(p, o);
      const side = lrc.get(p.replace(/\.[^.]+$/, '').toLowerCase());
      if (side && !s.lyrics) s.lyrics = await (await side()).text();
      return s.lyrics ? { source: 'file', text: s.lyrics } : null;
    },
    wavePeaks: async (p) => { const s = mine(p); if (!s) return base.wavePeaks(p); if (!waves.has(p)) waves.set(p, wave(s).catch(() => null)); return (await waves.get(p)) || base.wavePeaks(p); },
    djAnalyze: async (p) => (mine(p) ? null : base.djAnalyze(p)),
    libYtVideo: async (p, o) => { if (mine(p)) throw new Error('The demo can\'t look for music videos. Nabbit itself can.'); return base.libYtVideo(p, o); },
  };
};
