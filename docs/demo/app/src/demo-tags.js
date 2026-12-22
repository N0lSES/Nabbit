// Reads a music file's tags, cover and length in the browser, from the few parts of the file that hold them
// (for the interface demo's "+ Add folder": demo-library.js). Nothing is sent anywhere.
//   DemoTags.read(file) → { title, artist, albumArtist, album, track, disc, year, genre, lyrics, duration, codec, rate, bits, kbps, channels, cover: Blob|null }
// MP3 (ID3v2, ID3v1), FLAC, M4A / MP4, Ogg Vorbis and Opus, WAV. Tested in test/demo-tags.test.js.
(function (root) {
  const bytes = async (f, a, b) => new Uint8Array(await f.slice(a, Math.min(b, f.size)).arrayBuffer());
  const latin = (b) => { let s = ''; for (const c of b) s += String.fromCharCode(c); return s; };
  const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const u24 = (b, i) => (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
  const u16 = (b, i) => (b[i] << 8) | b[i + 1];
  const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
  const utf8 = (b) => new TextDecoder('utf-8').decode(b);
  const num = (s) => { const n = parseInt(String(s == null ? '' : s), 10); return n > 0 ? n : 0; };
  const yearIn = (s) => { const m = /(\d{4})/.exec(String(s || '')); return m ? Number(m[1]) : 0; };
  const BIG = 24 * 1024 * 1024; // (no tag is read past this)

  // ---------- ID3v2 ----------
  const GENRES = 'Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|Alternative Rock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock'.split('|');
  const genreOf = (s) => { const m = /^\(?(\d{1,3})\)?$/.exec(String(s || '').trim()); return m ? GENRES[Number(m[1])] || '' : String(s || '').replace(/^\(\d+\)/, '').trim(); };
  function id3Text(b) { // the text of a frame's body: its encoding byte, then the words
    const enc = b[0], d = b.subarray(1);
    const s = enc === 1 ? (d[0] === 0xFE && d[1] === 0xFF ? new TextDecoder('utf-16be').decode(d) : new TextDecoder('utf-16le').decode(d)) : enc === 2 ? new TextDecoder('utf-16be').decode(d) : enc === 3 ? utf8(d) : latin(d);
    return s.replace(/\uFEFF/g, '').replace(/\0+$/, '').split('\0').filter(Boolean).join('; ').trim();
  }
  const endOfText = (b, i, enc) => { if (enc === 1 || enc === 2) { for (; i + 1 < b.length; i += 2) if (!b[i] && !b[i + 1]) return [i, i + 2]; return [b.length, b.length]; } const j = b.indexOf(0, i); return j < 0 ? [b.length, b.length] : [j, j + 1]; };
  function id3(b, out) {
    const v = b[3], size = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9];
    let d = b.subarray(10, 10 + size);
    const unsync = (x) => { const o = new Uint8Array(x.length); let n = 0; for (let i = 0; i < x.length; i++) { o[n++] = x[i]; if (x[i] === 0xFF && x[i + 1] === 0) i++; } return o.subarray(0, n); };
    if (b[5] & 0x80 && v < 4) d = unsync(d);
    let i = b[5] & 0x40 && v > 2 ? (v === 4 ? (d[0] << 21) | (d[1] << 14) | (d[2] << 7) | d[3] : u32(d, 0) + 4) : 0;
    const h = v === 2 ? 6 : 10, t = {};
    while (i + h < d.length && d[i]) {
      const id = latin(d.subarray(i, i + (v === 2 ? 3 : 4)));
      const n = v === 2 ? u24(d, i + 3) : v === 4 ? (d[i + 4] << 21) | (d[i + 5] << 14) | (d[i + 6] << 7) | d[i + 7] : u32(d, i + 4);
      if (!n || i + h + n > d.length) break;
      let x = d.subarray(i + h, i + h + n);
      if (v === 4 && d[i + 9] & 1) x = x.subarray(4);
      if (v === 4 && d[i + 9] & 2) x = unsync(x);
      i += h + n;
      if (id === 'APIC' || id === 'PIC') {
        const enc = x[0];
        let mime = 'image/jpeg', p = 1;
        if (id === 'PIC') { mime = /png/i.test(latin(x.subarray(1, 4))) ? 'image/png' : 'image/jpeg'; p = 4; } else { const e = x.indexOf(0, 1); mime = latin(x.subarray(1, e)) || mime; p = e + 1; }
        const kind = x[p], [, from] = endOfText(x, p + 1, enc);
        if (from < x.length && (!out.cover || kind === 3)) out.cover = new Blob([x.slice(from)], { type: /\//.test(mime) ? mime : `image/${mime.toLowerCase() || 'jpeg'}` });
      } else if (id === 'USLT' || id === 'ULT') { const [, from] = endOfText(x, 4, x[0]); const y = new Uint8Array(x.length - from + 1); y[0] = x[0]; y.set(x.subarray(from), 1); if (y.length > 1) out.lyrics = id3Text(y).slice(0, 60000); } else if (id[0] === 'T') t[id] = id3Text(x);
    }
    const g = (...k) => k.map((x) => t[x]).find(Boolean) || '';
    out.title = g('TIT2', 'TT2'); out.artist = g('TPE1', 'TP1'); out.albumArtist = g('TPE2', 'TP2'); out.album = g('TALB', 'TAL'); out.track = num(g('TRCK', 'TRK')); out.disc = num(g('TPOS', 'TPA'));
    out.year = yearIn(g('TDRC', 'TYER', 'TYE', 'TDRL', 'TDOR')); out.genre = genreOf(g('TCON', 'TCO').split(';')[0]);
  }

  // ---------- MP3: its first frame says how fast it runs; a Xing / Info / VBRI header, how many there are ----------
  const RATE = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  const KBPS = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
  async function mp3(f, from, out) {
    const b = await bytes(f, from, from + 65536);
    for (let i = 0; i + 200 < b.length; i++) {
      if (b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) continue;
      const v = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, br = b[i + 2] >> 4, sr = (b[i + 2] >> 2) & 3;
      if (v === 1 || layer !== 1 || !br || br === 15 || sr === 3) continue;
      const rate = RATE[v][sr], kbps = KBPS[v === 3 ? 1 : 2][br], mono = b[i + 3] >> 6 === 3, per = v === 3 ? 1152 : 576;
      const len = Math.floor((per / 8) * kbps * 1000 / rate) + ((b[i + 2] >> 1) & 1);
      if (i + len + 1 < b.length && !(b[i + len] === 0xFF && (b[i + len + 1] & 0xE0) === 0xE0)) continue; // (not really a frame)
      out.codec = 'MP3'; out.rate = rate; out.channels = mono ? 1 : 2;
      const x = i + 4 + (v === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17)), tag = latin(b.subarray(x, x + 4)), vb = latin(b.subarray(i + 36, i + 40)) === 'VBRI';
      const frames = (tag === 'Xing' || tag === 'Info') && u32(b, x + 4) & 1 ? u32(b, x + 8) : vb ? u32(b, i + 50) : 0;
      const size = f.size - from - i;
      out.duration = frames ? (frames * per) / rate : (size * 8) / (kbps * 1000);
      out.kbps = frames ? Math.round((size * 8) / out.duration / 1000) : kbps;
      return;
    }
  }

  // ---------- Vorbis comments (FLAC, Ogg) ----------
  function comments(b, out) {
    let i = 4 + le32(b, 0);
    const n = le32(b, i), t = {};
    i += 4;
    for (let k = 0; k < n && i + 4 <= b.length; k++) {
      const len = le32(b, i), s = b.subarray(i + 4, i + 4 + len), e = s.indexOf(61);
      i += 4 + len;
      if (e < 1) continue;
      const key = latin(s.subarray(0, e)).toUpperCase();
      if (key === 'METADATA_BLOCK_PICTURE') { if (!out.cover) try { flacPicture(Uint8Array.from(atob(latin(s.subarray(e + 1))), (c) => c.charCodeAt(0)), out); } catch { /* not a picture */ } continue; }
      if (len > 200000) continue;
      const v = utf8(s.subarray(e + 1)).trim();
      if (v) t[key] = t[key] ? `${t[key]}; ${v}` : v;
    }
    Object.assign(out, { title: t.TITLE || '', artist: t.ARTIST || '', albumArtist: t.ALBUMARTIST || t['ALBUM ARTIST'] || '', album: t.ALBUM || '', track: num(t.TRACKNUMBER), disc: num(t.DISCNUMBER), year: yearIn(t.DATE || t.YEAR || t.ORIGINALDATE), genre: String(t.GENRE || '').split(';')[0], lyrics: t.LYRICS || t.UNSYNCEDLYRICS || out.lyrics || '' });
  }
  function flacPicture(b, out) {
    const kind = u32(b, 0), m = u32(b, 4), mime = latin(b.subarray(8, 8 + m));
    let i = 8 + m;
    i += 4 + u32(b, i) + 16;
    const n = u32(b, i);
    if (n && (!out.cover || kind === 3)) out.cover = new Blob([b.slice(i + 4, i + 4 + n)], { type: mime || 'image/jpeg' });
  }
  async function flac(f, from, out) {
    out.codec = 'FLAC';
    for (let i = from + 4, k = 0; k < 64; k++) {
      const h = await bytes(f, i, i + 4);
      if (h.length < 4) break;
      const kind = h[0] & 127, n = u24(h, 1);
      if (kind === 0 || ((kind === 4 || kind === 6) && n < BIG)) {
        const b = await bytes(f, i + 4, i + 4 + n);
        if (kind === 0) {
          out.rate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4); out.channels = ((b[12] >> 1) & 7) + 1; out.bits = (((b[12] & 1) << 4) | (b[13] >> 4)) + 1;
          const samples = (b[13] & 15) * 4294967296 + u32(b, 14);
          if (out.rate && samples) { out.duration = samples / out.rate; out.kbps = Math.round((f.size * 8) / out.duration / 1000); }
        } else if (kind === 4) comments(b, out); else flacPicture(b, out);
      }
      i += 4 + n;
      if (h[0] & 128) break;
    }
  }

  // ---------- Ogg (Vorbis, Opus) ----------
  async function ogg(f, out) {
    const b = await bytes(f, 0, 4 * 1024 * 1024), packets = [];
    let cur = [], i = 0;
    while (i + 27 < b.length && packets.length < 2 && latin(b.subarray(i, i + 4)) === 'OggS') {
      const segs = b[i + 26];
      let p = i + 27 + segs, run = 0;
      for (let s = 0; s < segs; s++) { const n = b[i + 27 + s]; run += n; if (n < 255) { cur.push(b.subarray(p, p + run)); packets.push(cur); cur = []; p += run; run = 0; } }
      if (run) { cur.push(b.subarray(p, p + run)); p += run; }
      i = p;
    }
    const join = (a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let n = 0; for (const x of a) { o.set(x, n); n += x.length; } return o; };
    if (!packets.length) return;
    const head = join(packets[0]), opus = latin(head.subarray(0, 8)) === 'OpusHead';
    out.codec = opus ? 'Opus' : 'Vorbis'; out.channels = opus ? head[9] : head[11]; out.rate = opus ? 48000 : le32(head, 12);
    if (packets[1]) comments(join(packets[1]).subarray(opus ? 8 : 7), out);
    const from = Math.max(0, f.size - 131072), e = await bytes(f, from, f.size);
    for (let k = e.length - 27; k >= 0; k--) if (e[k] === 79 && latin(e.subarray(k, k + 4)) === 'OggS') { const g = le32(e, k + 6) + le32(e, k + 10) * 4294967296 - (opus ? head[10] | (head[11] << 8) : 0); if (g > 0 && out.rate) { out.duration = g / out.rate; out.kbps = Math.round((f.size * 8) / out.duration / 1000); } break; }
  }

  // ---------- M4A / MP4 ----------
  async function mp4(f, out) {
    let moov = null;
    for (let i = 0, k = 0; i + 8 <= f.size && k < 200; k++) {
      const h = await bytes(f, i, i + 16), id = latin(h.subarray(4, 8));
      let n = u32(h, 0);
      if (n === 1) n = u32(h, 8) * 4294967296 + u32(h, 12); else if (n === 0) n = f.size - i;
      if (n < 8) break;
      if (id === 'moov') { if (n < BIG) moov = await bytes(f, i + 8, i + n); break; }
      i += n;
    }
    if (!moov) return;
    const atoms = (b, from = 0) => { const o = []; for (let i = from; i + 8 <= b.length;) { const n = u32(b, i); if (n < 8 || i + n > b.length) break; o.push([latin(b.subarray(i + 4, i + 8)), b.subarray(i + 8, i + n)]); i += n; } return o; };
    const get = (b, ...ids) => { for (const id of ids) { const a = b && atoms(b, id === '!meta' ? 4 : 0).find(([k]) => k === id.replace('!', '')); b = a && a[1]; } return b; };
    const mv = get(moov, 'mvhd');
    if (mv) { const v = mv[0], scale = u32(mv, v ? 20 : 12), d = v ? u32(mv, 24) * 4294967296 + u32(mv, 28) : u32(mv, 16); if (scale) out.duration = d / scale; }
    out.codec = 'AAC';
    for (const [k, trak] of atoms(moov)) {
      if (k !== 'trak') continue;
      const sd = get(trak, 'mdia', 'minf', 'stbl', 'stsd'), e = sd && atoms(sd, 8)[0];
      if (!e || !/^(mp4a|alac|fLaC|Opus|ac-3|ec-3)$/.test(e[0])) continue;
      out.codec = { alac: 'ALAC', fLaC: 'FLAC', Opus: 'Opus', 'ac-3': 'AC-3', 'ec-3': 'E-AC-3' }[e[0]] || 'AAC'; out.channels = u16(e[1], 16); out.rate = u16(e[1], 24);
      if (e[0] === 'alac') { const c = get(e[1].subarray(28), 'alac'); if (c) { out.bits = c[9]; out.rate = u32(c, 24) || out.rate; } }
    }
    if (out.duration) out.kbps = Math.round((f.size * 8) / out.duration / 1000);
    const udta = get(moov, 'udta'), meta = get(udta, 'meta') || get(moov, 'meta');
    const list = meta && (atoms(meta, 4).find(([k]) => k === 'ilst') || atoms(meta, 0).find(([k]) => k === 'ilst'));
    if (!list) return;
    const t = {};
    for (const [k, a] of atoms(list[1])) { const d = get(a, 'data'); if (d) t[k] = { kind: u32(d, 0) & 0xFFFFFF, d: d.subarray(8) }; }
    const s = (k) => (t[k] ? utf8(t[k].d).trim() : '');
    Object.assign(out, { title: s('\xA9nam'), artist: s('\xA9ART'), albumArtist: s('aART'), album: s('\xA9alb'), year: yearIn(s('\xA9day')), genre: s('\xA9gen') || (t.gnre ? GENRES[u16(t.gnre.d, 0) - 1] || '' : ''), lyrics: s('\xA9lyr'), track: t.trkn ? u16(t.trkn.d, 2) : 0, disc: t.disk ? u16(t.disk.d, 2) : 0 });
    if (t.covr && t.covr.d.length) out.cover = new Blob([t.covr.d.slice()], { type: t.covr.kind === 14 ? 'image/png' : 'image/jpeg' });
  }

  function wav(b, f, out) {
    out.codec = 'PCM';
    for (let i = 12; i + 24 < b.length;) {
      const id = latin(b.subarray(i, i + 4)), n = le32(b, i + 4);
      if (id === 'fmt ') { out.channels = b[i + 10]; out.rate = le32(b, i + 12); out.bits = b[i + 22]; out.kbps = Math.round(le32(b, i + 16) / 125); }
      if (id === 'data') { if (out.kbps) out.duration = Math.min(n, f.size) / (out.kbps * 125); break; }
      i += 8 + n + (n & 1);
    }
  }

  async function read(f) {
    const out = { title: '', artist: '', albumArtist: '', album: '', track: 0, disc: 0, year: 0, genre: '', lyrics: '', duration: 0, codec: '', rate: 0, bits: 0, kbps: 0, channels: 0, cover: null };
    const h = await bytes(f, 0, 4096), is = (s, i = 0) => latin(h.subarray(i, i + s.length)) === s;
    let from = 0;
    if (is('ID3')) { from = 10 + ((h[6] << 21) | (h[7] << 14) | (h[8] << 7) | h[9]); if (from < BIG) id3(await bytes(f, 0, from), out); }
    if (latin((await bytes(f, from, from + 4))) === 'fLaC') await flac(f, from, out);
    else if (is('OggS')) await ogg(f, out);
    else if (is('ftyp', 4)) await mp4(f, out);
    else if (is('RIFF') && is('WAVE', 8)) wav(h, f, out);
    else {
      await mp3(f, from, out);
      if (!out.title && f.size > 128) { // ID3v1: the last 128 bytes
        const e = await bytes(f, f.size - 128, f.size), s = (a, b) => latin(e.subarray(a, b)).replace(/\0[\s\S]*$/, '').trim();
        if (latin(e.subarray(0, 3)) === 'TAG') Object.assign(out, { title: s(3, 33), artist: out.artist || s(33, 63), album: out.album || s(63, 93), year: out.year || yearIn(s(93, 97)), track: out.track || (!e[125] ? e[126] : 0), genre: out.genre || GENRES[e[127]] || '' });
      }
    }
    return out;
  }
  const api = { read };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DemoTags = api;
})(typeof window !== 'undefined' ? window : globalThis);
