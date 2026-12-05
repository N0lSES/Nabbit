// The converter's preset editor (Converter → Edit presets…), in place of opening presets.json: the
// presets on the left, the chosen one's settings on the right, as in File Converter's settings window
// (the same settings, ranges and steps: its ConversionPresetTemplates.xaml). Saved through main.js,
// which checks every preset before presets.json is replaced.
(() => {
  const api = window.api;
  if (!api || !api.convPresetsEdit) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- What each output type can set ----------
  const TICKS = {
    mp3vbr: [65, 85, 100, 115, 130, 165, 175, 190, 225, 245],
    mp3cbr: [8, 16, 24, 32, 40, 48, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    ogg: [32, 48, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 500],
    aac: [16, 32, 48, 64, 80, 96, 112, 128, 155, 192, 224, 256, 340, 460],
  };
  const CHANNELS = { k: 'AudioChannelCount', label: 'Channels', type: 'select', options: [['0', 'Same as the original'], ['1', 'Mono'], ['2', 'Stereo']] };
  const CUSTOM = [
    { k: 'EnableFFMPEGCustomCommand', label: 'Use my own FFmpeg command (replaces every setting above)', type: 'bool' },
    { k: 'FFMPEGCustomCommand', label: 'FFmpeg options (between the input and the output)', type: 'text', mono: true, when: (s) => s.EnableFFMPEGCustomCommand === 'True', placeholder: '-c:v libx265 -crf 26 -c:a copy' },
  ];
  const SCALE = (k) => ({ k, label: 'Size', type: 'range', min: 0.05, max: 2, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` });
  const ROTATE = (k) => ({ k, label: 'Rotate', type: 'select', options: [['0', "Don't rotate"], ['90', 'Turn left (90°)'], ['180', 'Upside down (180°)'], ['270', 'Turn right (90°)']] });
  const SPEED = { k: 'VideoEncodingSpeed', label: 'Encoding speed', type: 'select', hint: 'Slower makes a smaller file at the same quality.',
    options: ['UltraFast', 'SuperFast', 'VeryFast', 'Faster', 'Fast', 'Medium', 'Slow', 'Slower', 'VerySlow'].map((v) => [v, v.replace(/([a-z])([A-Z])/g, '$1 $2')]) };
  const AUDIO_ON = { k: 'EnableAudio', label: 'Keep the sound', type: 'bool' };
  const audioBr = (ticks) => ({ k: 'AudioBitrate', label: 'Sound quality', type: 'ticks', ticks, unit: 'kbps', when: (s) => s.EnableAudio !== 'False' });
  const video = (min, max, sel, ticks, speed) => [
    { k: 'VideoQuality', label: 'Picture quality', type: 'range', min, max, step: 1, sel, hint: 'Higher is better and bigger.' },
    ...(speed ? [SPEED] : []), SCALE('VideoScale'), ROTATE('VideoRotation'), AUDIO_ON, audioBr(ticks), ...CUSTOM,
  ];
  const image = (quality) => [
    ...(quality ? [{ k: 'ImageQuality', label: 'Quality', type: 'range', min: 0, max: 100, step: 1, sel: [30, 100], hint: 'Higher is better and bigger.' }] : []),
    SCALE('ImageScale'), ROTATE('ImageRotation'),
    { k: 'ImageClampSizePowerOf2', label: 'Square, power of 2 (for game textures: 256, 512, 1024…)', type: 'bool' },
    { k: 'ImageMaximumSize', label: 'Largest side (pixels, 0 = no limit)', type: 'number', min: 0, max: 65535 },
  ];
  const MIDI_LABELS = {
    MidiTimeWindow: ['Window (ms)', 'number'], MidiHop: ['Hop between windows (ms, 0 = no overlap)', 'number'],
    MidiActivation: ['Quietest note kept (0–1 of the loudest)', 'number', 0.01], MidiNoteCount: ['Notes at once (0 = all)', 'number'],
    MidiPeaksOnly: ['Only notes louder than their neighbours', 'bool'], MidiCondense: ['Join a held note into one long note', 'bool'],
    MidiCondenseMax: ['Joined notes use their loudest velocity', 'bool'], MidiMaxNoteLength: ['Longest note (windows, 0 = no limit)', 'number'],
    MidiTranspose: ['Transpose (semitones)', 'number'], MidiMinNote: ['Lowest note (21 = A0)', 'number'], MidiMaxNote: ['Highest note (108 = C8)', 'number'],
    MidiBpm: ['Tempo (BPM)', 'number'], MidiSeparateChannels: ['One MIDI channel per audio channel', 'bool'],
    MidiVelocity: ['Velocity follows', 'select', [['Linear', 'Loudness'], ['Log', 'Decibels (quiet notes stay audible)']]],
    MidiRange: ['Decibel range (Decibels only)', 'number'], MidiMaxVelocity: ['Loudest velocity (1–127)', 'number'],
  };
  const SCHEMA = {
    mp3: [{ k: 'AudioEncodingMode', label: 'Bitrate', type: 'select', options: [['Mp3VBR', 'Variable (VBR): best size for the quality'], ['Mp3CBR', 'Constant (CBR): the same all through']] },
      { k: 'AudioBitrate', label: 'Quality', type: 'ticks', ticks: (s) => (s.AudioEncodingMode === 'Mp3CBR' ? TICKS.mp3cbr : TICKS.mp3vbr), unit: 'kbps' }, CHANNELS, ...CUSTOM],
    aac: [{ k: 'AudioBitrate', label: 'Quality', type: 'ticks', ticks: TICKS.aac, unit: 'kbps' }, CHANNELS, ...CUSTOM],
    ogg: [{ k: 'AudioBitrate', label: 'Quality', type: 'ticks', ticks: TICKS.ogg, unit: 'kbps' }, CHANNELS, ...CUSTOM],
    flac: [CHANNELS, ...CUSTOM],
    wav: [{ k: 'AudioEncodingMode', label: 'Sample size', type: 'select', options: [['Wav8', '8-bit'], ['Wav16', '16-bit (CD)'], ['Wav24', '24-bit'], ['Wav32', '32-bit']] }, CHANNELS, ...CUSTOM],
    mp4: video(0, 51, [20, 33], TICKS.aac, true),
    mkv: video(0, 51, [20, 33], TICKS.aac, true),
    mov: video(0, 51, [20, 33], TICKS.aac, true),
    webm: video(0, 63, [20, 40], TICKS.ogg, false),
    ogv: video(0, 10, [5, 8], TICKS.ogg, false),
    avi: video(0, 30, [20, 28], TICKS.mp3vbr, false),
    gif: [SCALE('VideoScale'), ROTATE('VideoRotation'), { k: 'VideoFramesPerSecond', label: 'Frames per second', type: 'range', min: 1, max: 30, step: 1, sel: [10, 20] }],
    jpg: image(true), webp: image(true), avif: image(true), png: image(false),
    ico: [], pdf: [],
  };
  const NOTE = {
    ico: 'Icons are made square, at most 256 pixels.', pdf: 'Pictures become a page at 200 dpi; Office documents are exported by Microsoft Office.',
    flac: 'FLAC is lossless: nothing to choose but the channels.',
  };
  const ACTION_LABELS = { None: 'Keep it where it is', MoveInArchiveFolder: 'Move it into a "Conversion Archives" folder beside it', Delete: 'Send it to the Recycle Bin' };
  const CAT_LABELS = { audio: 'Audio', video: 'Video', image: 'Pictures', animatedImage: 'Animated', document: 'Documents' };
  const TAGS = [['(p)', "the original's folder"], ['(f)', "the original's name"], ['(o)', 'the new extension'], ['(i)', "the original's extension"],
    ['(p:m)', 'Music'], ['(p:v)', 'Videos'], ['(p:p)', 'Pictures'], ['(p:d)', 'Documents'], ['(n:i)', 'page number'], ['(n:c)', 'page count'], ['(d:yyyy-MM-dd)', "today's date"]];

  let info = null;
  let list = [];
  let cur = 0;
  let dirty = false;
  let box = null;
  let filter = '';

  const S = () => list[cur];

  // An example result for the file name box.
  function preview(tpl, out) {
    const pad = (n) => String(n).padStart(2, '0');
    const d = new Date();
    const date = (f) => f.replace(/yyyy|yy|MM|M|dd|d|HH|H|mm|m|ss|s/g, (t) => ({ yyyy: d.getFullYear(), yy: pad(d.getFullYear() % 100), MM: pad(d.getMonth() + 1), M: d.getMonth() + 1, dd: pad(d.getDate()), d: d.getDate(), HH: pad(d.getHours()), H: d.getHours(), mm: pad(d.getMinutes()), m: d.getMinutes(), ss: pad(d.getSeconds()), s: d.getSeconds() }[t]));
    const home = 'C:\\Users\\you\\';
    const pairs = [['(path)', `${home}Downloads\\`], ['(p:documents)', `${home}Documents\\`], ['(p:music)', `${home}Music\\`], ['(p:videos)', `${home}Videos\\`], ['(p:pictures)', `${home}Pictures\\`],
      ['(p:d)', `${home}Documents\\`], ['(p:m)', `${home}Music\\`], ['(p:v)', `${home}Videos\\`], ['(p:p)', `${home}Pictures\\`], ['(p)', `${home}Downloads\\`],
      ['(filename)', 'My file'], ['(f)', 'My file'], ['(F)', 'MY FILE'], ['(outputext)', out], ['(o)', out], ['(O)', out.toUpperCase()],
      ['(inputext)', 'wav'], ['(i)', 'wav'], ['(I)', 'WAV'], ['(n:i)', '1'], ['(n:c)', '3']];
    let r = String(tpl || '');
    for (const [a, b] of pairs) r = r.split(a).join(b);
    r = r.replace(/\(d:([^)]*)\)/g, (_, f) => date(f));
    return `${r}.${out}`;
  }

  // ---------- Drawing ----------
  function drawList() {
    const ul = box.querySelector('.pe-list');
    ul.innerHTML = '';
    const q = filter.trim().toLowerCase();
    list.forEach((p, i) => {
      if (q && !`${p.name} ${p.outputType}`.toLowerCase().includes(q)) return;
      const li = document.createElement('button');
      li.type = 'button';
      li.className = 'pe-item' + (i === cur ? ' on' : '');
      li.innerHTML = `<span class="pe-iname">${esc(p.name)}</span><span class="pe-ext">.${esc(p.outputType)}</span>`;
      li.onclick = () => { cur = i; draw(); };
      ul.append(li);
    });
    if (!ul.childNodes.length) ul.innerHTML = '<p class="hint small">No presets match.</p>';
    const on = ul.querySelector('.pe-item.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }

  function field(f, s) {
    const v = s[f.k] ?? (info.defaults[S().outputType] || {})[f.k] ?? '';
    const wrap = document.createElement('div');
    wrap.className = 'pe-f' + (f.type === 'bool' ? ' pe-bool' : '');
    const off = f.when && !f.when(s);
    if (off) wrap.classList.add('pe-off');
    const set = (val) => { S().settings[f.k] = String(val); touch(); };
    if (f.type === 'bool') {
      wrap.innerHTML = `<label class="check"><input type="checkbox"${String(v).toLowerCase() === 'true' ? ' checked' : ''}${off ? ' disabled' : ''}/> ${esc(f.label)}</label>`;
      wrap.querySelector('input').onchange = (e) => { set(e.target.checked ? 'True' : 'False'); drawForm(); };
      return wrap;
    }
    const lab = document.createElement('span');
    lab.className = 'pe-lab';
    lab.textContent = f.label;
    wrap.append(lab);
    if (f.type === 'select') {
      const sel = document.createElement('select');
      sel.disabled = !!off;
      const opts = f.options.some(([o]) => o === String(v)) ? f.options : [...f.options, [String(v), String(v)]];
      sel.innerHTML = opts.map(([o, t]) => `<option value="${esc(o)}"${o === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('');
      sel.onchange = () => {
        set(sel.value);
        // Switching MP3 VBR ↔ CBR: the bitrate moved to the nearest the new mode has.
        if (f.k === 'AudioEncodingMode' && S().outputType === 'mp3') {
          const t = sel.value === 'Mp3CBR' ? TICKS.mp3cbr : TICKS.mp3vbr;
          const b = Number(S().settings.AudioBitrate) || 190;
          S().settings.AudioBitrate = String(t.reduce((a, x) => (Math.abs(x - b) < Math.abs(a - b) ? x : a), t[0]));
        }
        drawForm();
      };
      wrap.append(sel);
    } else if (f.type === 'range' || f.type === 'ticks') {
      const ticks = f.type === 'ticks' ? (typeof f.ticks === 'function' ? f.ticks(s) : f.ticks) : null;
      const row = document.createElement('div');
      row.className = 'pe-range';
      const r = document.createElement('input');
      r.type = 'range';
      r.disabled = !!off;
      const out = document.createElement('output');
      const show = (val) => { out.textContent = f.fmt ? f.fmt(Number(val)) : ticks ? `${val} ${f.unit}` : String(val); };
      if (ticks) {
        let i = ticks.indexOf(Number(v));
        if (i < 0) i = ticks.reduce((a, x, j) => (Math.abs(x - Number(v)) < Math.abs(ticks[a] - Number(v)) ? j : a), 0);
        Object.assign(r, { min: 0, max: ticks.length - 1, step: 1, value: i });
        show(ticks[i]);
        r.oninput = () => { show(ticks[r.value]); set(ticks[r.value]); };
      } else {
        Object.assign(r, { min: f.min, max: f.max, step: f.step, value: v === '' ? f.min : v });
        show(r.value);
        r.oninput = () => { const n = Number(r.value); const val = f.step < 1 ? String(Number(n.toFixed(3))) : String(n); show(val); set(val); };
      }
      if (f.sel && !ticks) {
        const a = ((f.sel[0] - f.min) / (f.max - f.min)) * 100, b = ((f.sel[1] - f.min) / (f.max - f.min)) * 100;
        r.style.setProperty('--sel', `linear-gradient(90deg, transparent ${a}%, var(--pe-sel) ${a}% ${b}%, transparent ${b}%)`);
        r.classList.add('pe-has-sel');
        r.title = `Usual range: ${f.sel[0]}–${f.sel[1]}`;
      }
      row.append(r, out);
      wrap.append(row);
    } else if (f.type === 'number') {
      const n = document.createElement('input');
      Object.assign(n, { type: 'number', min: f.min ?? '', max: f.max ?? '', step: f.step ?? 'any', value: v });
      n.disabled = !!off;
      n.oninput = () => set(n.value);
      wrap.append(n);
    } else {
      const t = document.createElement('input');
      Object.assign(t, { type: 'text', value: v, placeholder: f.placeholder || '', spellcheck: false });
      if (f.mono) t.classList.add('pe-mono');
      t.disabled = !!off;
      t.oninput = () => set(t.value);
      wrap.append(t);
    }
    if (f.hint) { const h = document.createElement('span'); h.className = 'pe-hint'; h.textContent = f.hint; wrap.append(h); }
    return wrap;
  }

  function schemaOf(type) {
    if (type === 'mid') {
      return Object.keys(info.defaults.mid || {}).map((k) => {
        const [label, t, extra] = MIDI_LABELS[k] || [k, 'text'];
        return t === 'select' ? { k, label, type: t, options: extra } : t === 'number' ? { k, label, type: t, step: extra || 1 } : { k, label, type: t };
      });
    }
    // (Only what this type has: a custom command where FFmpeg does the work.)
    const d = info.defaults[type] || {};
    return (SCHEMA[type] || []).filter((f) => f.k in d || f.k === 'AudioEncodingMode');
  }

  function drawInputs() {
    const p = S();
    const host = box.querySelector('.pe-inputs');
    host.innerHTML = '';
    const known = new Set();
    const groups = Object.entries(info.categories).map(([cat, exts]) => { exts.forEach((e) => known.add(e)); return [CAT_LABELS[cat] || cat, exts]; });
    const other = p.inputTypes.filter((e) => !known.has(e));
    if (other.length) groups.push(['Other', other]);
    for (const [label, exts] of groups) {
      const row = document.createElement('div');
      row.className = 'pe-cat';
      const all = exts.every((e) => p.inputTypes.includes(e));
      const some = exts.some((e) => p.inputTypes.includes(e));
      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'pe-cat-h' + (all ? ' all' : some ? ' some' : '');
      head.textContent = label;
      head.title = all ? `Take out every ${label.toLowerCase()} type` : `Add every ${label.toLowerCase()} type`;
      head.onclick = () => {
        p.inputTypes = all ? p.inputTypes.filter((e) => !exts.includes(e)) : [...new Set([...p.inputTypes, ...exts])];
        touch(); drawInputs();
      };
      row.append(head);
      const chips = document.createElement('div');
      chips.className = 'pe-chips';
      for (const e of exts) {
        const c = document.createElement('button');
        c.type = 'button';
        c.className = 'pe-chip' + (p.inputTypes.includes(e) ? ' on' : '');
        c.textContent = e;
        c.setAttribute('aria-pressed', String(p.inputTypes.includes(e)));
        c.onclick = () => {
          p.inputTypes = p.inputTypes.includes(e) ? p.inputTypes.filter((x) => x !== e) : [...p.inputTypes, e];
          touch(); drawInputs();
        };
        chips.append(c);
      }
      row.append(chips);
      host.append(row);
    }
    const add = document.createElement('div');
    add.className = 'pe-add-ext';
    add.innerHTML = '<input type="text" placeholder="Another extension, e.g. mka" maxlength="8" spellcheck="false" /><button type="button" class="ghost">Add</button>';
    const inp = add.querySelector('input');
    const go = () => { const e = inp.value.trim().toLowerCase().replace(/^\./, ''); if (/^[a-z0-9]{1,8}$/.test(e) && !p.inputTypes.includes(e)) { p.inputTypes.push(e); touch(); drawInputs(); } inp.value = ''; };
    add.querySelector('button').onclick = go;
    inp.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } };
    host.append(add);
  }

  function drawForm() {
    const p = S();
    const form = box.querySelector('.pe-form');
    if (!p) { form.innerHTML = '<p class="hint">No presets. Make a new one.</p>'; return; }
    const scroll = form.scrollTop;
    form.innerHTML = `
      <div class="pe-row2">
        <label class="pe-f"><span class="pe-lab">Name</span><input type="text" class="pe-name" maxlength="120" spellcheck="false" /></label>
        <label class="pe-f"><span class="pe-lab">Makes</span><select class="pe-out"></select></label>
      </div>
      <h3 class="pe-h">Converts these files</h3>
      <div class="pe-inputs"></div>
      <h3 class="pe-h">Settings</h3>
      <div class="pe-settings"></div>
      <h3 class="pe-h">Where the new file goes</h3>
      <label class="pe-f"><span class="pe-lab">File name (without the extension)</span><input type="text" class="pe-tpl pe-mono" spellcheck="false" /></label>
      <div class="pe-tags"></div>
      <p class="pe-hint pe-prev"></p>
      <p class="pe-hint">With <b>Settings → Where results go</b> set to Nabbit's folders, results made in the original's folder go there instead.</p>
      <h3 class="pe-h">Afterwards, the original</h3>
      <select class="pe-act"></select>`;
    const name = form.querySelector('.pe-name');
    name.value = p.name;
    name.oninput = () => { p.name = name.value; touch(); const it = box.querySelector('.pe-item.on .pe-iname'); if (it) it.textContent = p.name; };
    const out = form.querySelector('.pe-out');
    out.innerHTML = info.outputTypes.map((t) => `<option value="${t}"${t === p.outputType ? ' selected' : ''}>.${t}</option>`).join('');
    out.onchange = () => {
      // A new type: its own default settings (what it shares with the old type kept).
      const d = info.defaults[out.value] || {};
      const kept = {};
      for (const k of Object.keys(d)) kept[k] = k in p.settings ? p.settings[k] : d[k];
      p.outputType = out.value;
      p.settings = kept;
      touch(); drawList(); drawForm();
    };
    drawInputs();
    const set = form.querySelector('.pe-settings');
    const fields = schemaOf(p.outputType);
    if (NOTE[p.outputType]) { const n = document.createElement('p'); n.className = 'pe-hint'; n.textContent = NOTE[p.outputType]; set.append(n); }
    if (!fields.length && !NOTE[p.outputType]) set.innerHTML = '<p class="pe-hint">Nothing to set for this type.</p>';
    for (const f of fields) set.append(field(f, p.settings));
    if (['jpg', 'png', 'webp', 'avif', 'ico', 'pdf'].includes(p.outputType)) {
      const n = document.createElement('p');
      n.className = 'pe-hint';
      n.textContent = info.magick ? 'Pictures are converted with ImageMagick.' : 'Pictures are converted with ImageMagick, fetched the first time you convert one (Settings → Converter).';
      set.append(n);
    }
    const tpl = form.querySelector('.pe-tpl');
    tpl.value = p.outputFileNameTemplate;
    const prev = form.querySelector('.pe-prev');
    const showPrev = () => { prev.textContent = `e.g. ${preview(tpl.value, p.outputType)}`; };
    tpl.oninput = () => { p.outputFileNameTemplate = tpl.value; touch(); showPrev(); };
    showPrev();
    const tags = form.querySelector('.pe-tags');
    for (const [t, what] of TAGS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pe-tag';
      b.textContent = t;
      b.title = `Insert ${what}`;
      b.onclick = () => {
        const a = tpl.selectionStart ?? tpl.value.length, z = tpl.selectionEnd ?? a;
        tpl.value = tpl.value.slice(0, a) + t + tpl.value.slice(z);
        tpl.focus();
        tpl.setSelectionRange(a + t.length, a + t.length);
        tpl.oninput();
      };
      tags.append(b);
    }
    const act = form.querySelector('.pe-act');
    act.innerHTML = info.actions.map((a) => `<option value="${a}"${a === p.inputPostConversionAction ? ' selected' : ''}>${esc(ACTION_LABELS[a] || a)}</option>`).join('');
    act.onchange = () => { p.inputPostConversionAction = act.value; touch(); };
    form.scrollTop = scroll;
  }

  function draw() { drawList(); drawForm(); note(''); }
  function touch() { dirty = true; box.querySelector('.pe-save').disabled = false; note(''); }
  function note(t, bad) { const n = box.querySelector('.pe-note'); n.textContent = t; n.classList.toggle('bad', !!bad); }

  const copyOf = (p) => JSON.parse(JSON.stringify(p));
  function freeName(base) {
    let n = base, i = 2;
    while (list.some((p) => p.name.toLowerCase() === n.toLowerCase())) n = `${base} (${i++})`;
    return n;
  }

  // ---------- Opening, closing, saving ----------
  async function save() {
    try {
      const saved = await api.convPresetsSave(list);
      dirty = false;
      box.querySelector('.pe-save').disabled = true;
      note('Saved.');
      if (typeof window.loadPresets === 'function') window.loadPresets(saved);
      return true;
    } catch (e) {
      note(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true);
      return false;
    }
  }
  function close(force) {
    if (!box) return;
    if (dirty && !force && !confirm('Close without saving your changes?')) return;
    box.remove();
    box = null;
    document.removeEventListener('keydown', onKey, true);
  }
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
  };

  async function open(selectName) {
    if (box) return;
    info = await api.convPresetsEdit();
    list = info.list.map(copyOf);
    cur = Math.max(0, list.findIndex((p) => p.name === selectName));
    dirty = false;
    filter = '';
    box = document.createElement('div');
    box.className = 'wn-back pe-back';
    box.innerHTML = `<div class="wn pe" role="dialog" aria-modal="true" aria-labelledby="pe-title">
      <div class="wn-head"><div><div class="wn-kick">Converter</div><h2 id="pe-title">Presets</h2></div>
        <button type="button" class="wn-x" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <div class="pe-body">
        <div class="pe-side">
          <input type="text" class="pe-filter" placeholder="Filter presets…" spellcheck="false" aria-label="Filter presets" />
          <div class="pe-list" role="listbox" aria-label="Presets"></div>
          <div class="pe-side-acts">
            <button type="button" class="ghost pe-new" title="A new preset">New</button>
            <button type="button" class="ghost pe-dup" title="A copy of this preset">Copy</button>
            <button type="button" class="ghost pe-del" title="Delete this preset">Delete</button>
            <button type="button" class="ghost pe-up" title="Move up" aria-label="Move up">↑</button>
            <button type="button" class="ghost pe-down" title="Move down" aria-label="Move down">↓</button>
          </div>
        </div>
        <div class="pe-form"></div>
      </div>
      <div class="wn-foot pe-foot">
        <button type="button" class="link-btn dim pe-file" title="presets.json, for editing by hand">Open the presets file</button>
        <span class="pe-note hint small" role="status"></span>
        <button type="button" class="ghost pe-cancel">Close</button>
        <button type="button" class="primary pe-save" disabled>Save</button>
      </div></div>`;
    box.addEventListener('mousedown', (e) => { if (e.target === box) close(); });
    box.querySelector('.wn-x').onclick = () => close();
    box.querySelector('.pe-cancel').onclick = () => close();
    box.querySelector('.pe-save').onclick = save;
    box.querySelector('.pe-file').onclick = async () => {
      if (dirty && !confirm('Open the file without saving your changes here?')) return;
      api.convEditPresets();
      close(true);
    };
    box.querySelector('.pe-filter').oninput = (e) => { filter = e.target.value; drawList(); };
    box.querySelector('.pe-new').onclick = () => {
      const d = info.defaults.mp3 || {};
      list.splice(cur + 1, 0, { name: freeName('New preset'), outputType: 'mp3', inputTypes: [...(info.categories.audio || []), ...(info.categories.video || [])],
        inputPostConversionAction: 'None', outputFileNameTemplate: '(p)(f)', settings: { ...d } });
      cur += list.length > 1 ? 1 : 0;
      touch(); draw();
      box.querySelector('.pe-name').select();
    };
    box.querySelector('.pe-dup').onclick = () => {
      if (!S()) return;
      const c = copyOf(S());
      c.name = freeName(`${S().name} copy`);
      list.splice(cur + 1, 0, c);
      cur++;
      touch(); draw();
      box.querySelector('.pe-name').select();
    };
    box.querySelector('.pe-del').onclick = () => {
      if (!S() || list.length < 2) { note('Keep at least one preset.', true); return; }
      if (!confirm(`Delete "${S().name}"?`)) return;
      list.splice(cur, 1);
      cur = Math.min(cur, list.length - 1);
      touch(); draw();
    };
    const move = (d) => { const j = cur + d; if (j < 0 || j >= list.length) return; [list[cur], list[j]] = [list[j], list[cur]]; cur = j; touch(); drawList(); };
    box.querySelector('.pe-up').onclick = () => move(-1);
    box.querySelector('.pe-down').onclick = () => move(1);
    document.body.append(box);
    document.addEventListener('keydown', onKey, true);
    draw();
  }

  window.PresetEditor = { open };
  const btn = document.getElementById('cv-edit');
  if (btn) btn.onclick = () => open(document.getElementById('cv-preset') && document.getElementById('cv-preset').value);
})();
