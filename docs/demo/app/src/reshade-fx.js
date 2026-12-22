// ReShade effects in the Video player: loading .fx files (main.js reads them and what they include),
// running their passes over the picture (src/video-fx.js gives the GL context), and their settings in
// ⚙ → Picture. The language itself is turned into GLSL by src/reshade-fx-core.js.
(() => {
  'use strict';
  const Core = window.ReshadeFxCore;
  if (!Core) return;
  const KEY = 'vp.fx';

  // What the effect includes, and whether a file's beside it (#if exists "…"), from what main.js read
  const key = (n) => String(n).split(/[\\/]/).pop().toLowerCase();
  const finder = (src) => ({ include: (n) => src.includes[key(n)] ?? null, exists: (n) => key(n) in src.includes || key(n) in (src.images || {}) || /^reshade(ui)?\.fxh$/.test(key(n)) });

  const pools = new WeakMap();
  const poolOf = (gl) => { if (!pools.has(gl)) pools.set(gl, new Map()); return pools.get(gl); };

  // ---------- Running one technique ----------
  // eff: { id, file, tech, label, on, values: { uniform name: [numbers] }, src: { source, includes, images } }
  function runner(eff, hooks) {
    let gl = null, host = null, built = null, size = [0, 0], pending = 0;
    const r = {
      get name() { return eff.label; },
      get on() { return eff.on && !eff.error; },
      set on(v) { eff.on = !!v; },
      ready: false,
      animated: false,
      attach(h) { if (host !== h) { host = h; gl = h.gl; built = null; } },
      resize(g, w, hh) { if (w === size[0] && hh === size[1] && built) return; size = [w, hh]; clearTimeout(pending); if (!built) build(); else pending = setTimeout(build, 250); },
      run,
      rebuild: () => { if (size[0]) build(); },
      // (taken out of the list: its GL things freed)
      dispose: () => { clearTimeout(pending); if (built && gl) free(built); built = null; r.ready = false; },
    };
    function build() {
      if (!gl || !size[0]) return;
      const old = built;
      try {
        const c = Core.compile(eff.src.source, { ...finder(eff.src), width: size[0], height: size[1] });
        const tq = c.techniques.find((t) => t.name === eff.tech);
        if (!tq) throw new Error(`the technique "${eff.tech}" isn't in the file any more`);
        // its uniforms' values: kept from before where they still fit
        for (const u of c.uniforms) { const v = eff.values[u.name]; if (Array.isArray(v) && v.length === u.n) u.value = v.slice(); }
        const extCF = !!gl.getExtension('EXT_color_buffer_float');
        gl.getExtension('OES_texture_float_linear');
        const tex = new Map();
        for (const t of c.textures) {
          if (t.kind === 'color') continue;
          if (t.kind === 'depth') { tex.set(t.name, { t: solid(0) }); continue; }
          if (t.kind === 'file') { tex.set(t.name, { t: fileTex(t) }); continue; }
          const fmt = t.format !== 'u8' && extCF ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
          const levels = t.mips > 1 ? Math.min(t.mips, 1 + Math.floor(Math.log2(Math.max(t.w, t.h)))) : 1;
          // (the file's techniques share their textures, as in ReShade: one can leave something for another)
          const pool = poolOf(gl);
          const k = `${eff.file}|${t.name}|${t.w}x${t.h}|${fmt[0]}|${levels}`;
          let e = pool.get(k);
          if (!e) {
            const tx = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, tx);
            gl.texStorage2D(gl.TEXTURE_2D, levels, fmt[0], t.w, t.h);
            const fb = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            e = { t: tx, fb, w: t.w, h: t.h, levels, key: k, refs: 0, pooled: true };
            pool.set(k, e);
          }
          e.refs++;
          tex.set(t.name, e);
        }
        const samplers = new Map(c.samplers.map((s) => {
          const so = gl.createSampler();
          const W = { clamp: gl.CLAMP_TO_EDGE, repeat: gl.REPEAT, mirror: gl.MIRRORED_REPEAT };
          const levels = (tex.get(s.tex) || {}).levels || 1;
          gl.samplerParameteri(so, gl.TEXTURE_WRAP_S, W[s.wrapS]);
          gl.samplerParameteri(so, gl.TEXTURE_WRAP_T, W[s.wrapT]);
          gl.samplerParameteri(so, gl.TEXTURE_MAG_FILTER, s.mag === 'nearest' ? gl.NEAREST : gl.LINEAR);
          gl.samplerParameteri(so, gl.TEXTURE_MIN_FILTER, levels > 1 ? (s.min === 'nearest' ? (s.mip === 'nearest' ? gl.NEAREST_MIPMAP_NEAREST : gl.NEAREST_MIPMAP_LINEAR) : s.mip === 'nearest' ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR) : s.min === 'nearest' ? gl.NEAREST : gl.LINEAR);
          return [s.name, { so, tex: s.tex, g: s.g }];
        }));
        const blank = solid(0);
        const passes = tq.passes.map((p) => {
          const pass = { ...p, keeps: /\bdiscard\b|x_clip\(/.test(p.fs) || !p.full, prog: host.program(p.fs, p.vs) };
          // several render targets: a framebuffer of its own with each one attached (drawn into where
          // the pixel shader has an output for it)
          if (p.targets.length > 1 || (p.targets.length && !p.outs.includes(0))) {
            pass.fb = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, pass.fb);
            pass.bufs = p.targets.map((nm, k) => { const t = nm && tex.get(nm); if (!t) return gl.NONE; gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + k, gl.TEXTURE_2D, t.t, 0); return p.outs.includes(k) ? gl.COLOR_ATTACHMENT0 + k : gl.NONE; });
          }
          return pass;
        });
        // two pictures of its own, the screen's size, to draw the picture into and from
        const own = [0, 1].map(() => host.target(size[0], size[1]));
        built = { c, tq, tex, samplers, passes, own, blank, frame: 0 };
        eff.uniforms = c.uniforms;
        eff.usesDepth = tq.usesDepth;
        eff.error = null;
        r.animated = c.animated;
        r.ready = true;
        if (old) free(old);
        hooks.changed();
      } catch (e) {
        eff.error = String(e && e.message || e);
        r.ready = false;
        if (old) free(old);
        built = null;
        hooks.failed(eff, eff.error);
      }
    }
    function free(b) {
      for (const p of b.passes) { gl.deleteProgram(p.prog.p); if (p.fb) gl.deleteFramebuffer(p.fb); }
      gl.deleteTexture(b.blank);
      for (const t of b.tex.values()) {
        if (t.pooled) { if (--t.refs > 0) continue; poolOf(gl).delete(t.key); }
        if (t.fb) gl.deleteFramebuffer(t.fb);
        if (t.t) gl.deleteTexture(t.t);
      }
      for (const s of b.samplers.values()) gl.deleteSampler(s.so);
      for (const o of b.own) { gl.deleteFramebuffer(o.fb); gl.deleteTexture(o.t); }
    }
    function solid(v) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([v, v, v, 255]));
      return t;
    }
    // A picture from a file (a LUT and the like), as main.js read it beside the effect
    function fileTex(t) {
      const tx = solid(255);
      const url = eff.src.images[String(t.source).split(/[\\/]/).pop().toLowerCase()];
      if (!url) { hooks.note(eff, `its picture "${t.source}" wasn't found beside it`); return tx; }
      const img = new Image();
      img.onload = () => { if (!gl) return; gl.bindTexture(gl.TEXTURE_2D, tx); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); hooks.changed(); };
      img.src = url;
      return tx;
    }
    const FN = () => ({ ADD: gl.FUNC_ADD, SUBTRACT: gl.FUNC_SUBTRACT, REVSUBTRACT: gl.FUNC_REVERSE_SUBTRACT, MIN: gl.MIN, MAX: gl.MAX });
    const FAC = () => ({ ZERO: gl.ZERO, ONE: gl.ONE, SRCCOLOR: gl.SRC_COLOR, INVSRCCOLOR: gl.ONE_MINUS_SRC_COLOR, SRCALPHA: gl.SRC_ALPHA, INVSRCALPHA: gl.ONE_MINUS_SRC_ALPHA, DESTALPHA: gl.DST_ALPHA, INVDESTALPHA: gl.ONE_MINUS_DST_ALPHA, DESTCOLOR: gl.DST_COLOR, INVDESTCOLOR: gl.ONE_MINUS_DST_COLOR });
    function setUniforms(prog, b, clock) {
      for (const u of b.c.uniforms) {
        const at = prog.at(u.g);
        if (!at) continue;
        let v = u.value;
        switch (u.source) {
          case 'timer': v = [clock.timer]; break;
          case 'frametime': v = [clock.frametime]; break;
          case 'framecount': v = [clock.framecount]; break;
          case 'random': { const lo = Number(u.ann.min) || 0, hi = Number(u.ann.max) || 32767; v = [lo + Math.floor(Math.random() * (hi - lo + 1))]; break; }
          case 'pingpong': { const lo = Number(u.ann.min) || 0, hi = Number(u.ann.max) || 1, sp = Array.isArray(u.ann.step) ? Number(u.ann.step[0]) : Number(u.ann.step) || 1; const span = (hi - lo) || 1; const ph = ((clock.timer / 1000) * sp) % (2 * span); v = [ph < span ? lo + ph : hi - (ph - span), ph < span ? 1 : -1]; break; }
          case 'date': { const d = new Date(); v = [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()]; break; }
          case 'mousepoint': case 'mousedelta': v = [0, 0]; break;
          case 'overlay_open': case 'key': case 'mousebutton': case 'bufready_depth': case 'overlay_active': case 'overlay_hovered': v = [0]; break;
          default: break;
        }
        v = v.slice(0, u.n);
        while (v.length < u.n) v.push(0);
        if (u.type === 'float') gl[`uniform${u.n}fv`](at, v);
        else if (u.type === 'uint') gl[`uniform${u.n}uiv`](at, v.map((x) => Math.max(0, Math.round(x))));
        else gl[`uniform${u.n}iv`](at, v.map((x) => Math.round(x)));
      }
    }
    function run(g, ctx) {
      const b = built;
      if (!b) { ctx.copy(ctx.src, ctx.out); return; }
      let cur = ctx.src, k = 0;
      const MODE = { triangles: gl.TRIANGLES, strip: gl.TRIANGLE_STRIP, points: gl.POINTS, lines: gl.LINES, linestrip: gl.LINE_STRIP };
      for (const p of b.passes) {
        let out;
        const first = p.targets.find(Boolean);
        if (first) out = b.tex.get(first);
        else { out = b.own[k]; if (out.t === cur) { k ^= 1; out = b.own[k]; } }
        // (blending onto the picture, leaving some pixels as they were (discard), or drawing only part
        // of it (its own vertex shader): the picture first)
        if ((p.blend || p.keeps) && !first) ctx.copy(cur, out);
        gl.bindFramebuffer(gl.FRAMEBUFFER, p.fb || out.fb);
        if (p.fb) gl.drawBuffers(p.bufs);
        gl.viewport(0, 0, out.w, out.h);
        if (p.clear) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
        gl.useProgram(p.prog.p);
        gl.uniform1f(p.prog.at('uFlip'), 0);
        setUniforms(p.prog, b, ctx.clock);
        p.samplers.forEach((sn, i) => {
          const s = b.samplers.get(sn);
          const t = b.tex.get(s.tex);
          gl.activeTexture(gl.TEXTURE0 + i);
          // (a texture being drawn into can't be read in the same pass: it reads as black, as in ReShade)
          gl.bindTexture(gl.TEXTURE_2D, t ? (p.targets.includes(s.tex) ? b.blank : t.t) : cur);
          gl.bindSampler(i, s.so);
          gl.uniform1i(p.prog.at(s.g), i);
        });
        if (p.blend) {
          gl.enable(gl.BLEND);
          const F = FN(), A = FAC();
          gl.blendEquationSeparate(F[p.blend.op] ?? gl.FUNC_ADD, F[p.blend.opA] ?? gl.FUNC_ADD);
          gl.blendFuncSeparate(A[p.blend.src] ?? gl.ONE, A[p.blend.dst] ?? gl.ZERO, A[p.blend.srcA] ?? gl.ONE, A[p.blend.dstA] ?? gl.ZERO);
        } else gl.disable(gl.BLEND);
        if (p.mask !== 15) gl.colorMask(!!(p.mask & 1), !!(p.mask & 2), !!(p.mask & 4), !!(p.mask & 8));
        gl.drawArrays(MODE[p.topology] ?? gl.TRIANGLES, 0, p.count);
        gl.colorMask(true, true, true, true);
        gl.disable(gl.BLEND);
        for (let i = 0; i < p.samplers.length; i++) gl.bindSampler(i, null);
        if (p.mips) for (const nm of p.targets) { const t = nm && b.tex.get(nm); if (t && t.levels > 1) { gl.bindTexture(gl.TEXTURE_2D, t.t); gl.generateMipmap(gl.TEXTURE_2D); } }
        if (!first) { cur = out.t; k ^= 1; }
      }
      gl.activeTexture(gl.TEXTURE0);
      ctx.copy(cur, ctx.out);
    }
    return r;
  }

  // ---------- The list of effects (kept: which file, which technique, on or off, its settings) ----------
  let list = []; // { id, file, tech, label, on, values, src, error, uniforms, usesDepth, run }
  let ctx = null; // from the player: { apply, reopen, osd, api }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(list.map((e) => ({ file: e.file, tech: e.tech, label: e.label, on: e.on, values: e.values })))); } catch { /* not kept */ } };
  const hooks = {
    changed: () => { if (ctx) ctx.render(); },
    failed: (eff, msg) => { if (ctx) ctx.osd(`${eff.label} can't run: ${msg.slice(0, 140)}`); if (ctx && ctx.api.vpLog) ctx.api.vpLog(`reshade: ${eff.file} ${eff.tech}: ${msg}`); if (ctx) ctx.reopen(); },
    note: (eff, msg) => { if (ctx) ctx.osd(`${eff.label}: ${msg}`); },
  };
  function add(src, file, saved) {
    // every technique in the file (its hidden ones left out); the first one on, unless kept otherwise
    let c;
    try { c = Core.compile(src.source, { ...finder(src), width: 1280, height: 720 }); } catch (e) { return { error: String(e.message || e) }; }
    const techs = c.techniques.filter((t) => !t.hidden);
    const made = [];
    techs.forEach((t, i) => {
      const keep = saved && saved.find((x) => x.tech === t.name);
      if (saved && !keep) return;
      if (list.some((e) => e.file === file && e.tech === t.name)) return;
      const eff = { id: `${file}|${t.name}`, file, tech: t.name, label: t.label, on: keep ? keep.on : saved ? false : i === 0 || t.enabled, values: keep ? keep.values || {} : {}, src, uniforms: c.uniforms, usesDepth: t.usesDepth, error: null };
      eff.run = runner(eff, hooks);
      list.push(eff);
      made.push(eff);
    });
    return { made };
  }
  async function restore(api) {
    if (api.vpFxFolder) api.vpFxFolder().then((r) => { folderName = r ? tail(r.folder) : ''; }).catch(() => {});
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(KEY) || '[]') || []; } catch { /* none */ }
    const files = [...new Set(saved.map((s) => s.file))];
    for (const f of files) {
      const src = await api.vpFxLoad(f).catch(() => null);
      if (!src) continue;
      add(src, f, saved.filter((s) => s.file === f));
    }
    // (the kept order)
    list.sort((a, b) => saved.findIndex((s) => s.file === a.file && s.tech === a.tech) - saved.findIndex((s) => s.file === b.file && s.tech === b.tech));
  }
  const effects = () => list.map((e) => e.run);

  // ---------- In ⚙ → Picture ----------
  function rows(c) {
    ctx = c;
    const out = list.map((e, i) => ({ label: `${e.on ? '● ' : '○ '}${e.label}`, value: e.error ? 'Can\'t run' : e.on ? 'On' : 'Off', to: `fx:${i}` }));
    if (c.api.vpFxFolder) out.push({ label: '+ Add from your ReShade folder', value: folderName || 'Choose it…', to: 'fxlib' });
    out.push({ label: '+ Add one effect file (.fx)…', fn: () => pick(c) });
    return out;
  }
  let folderName = '';
  const tail = (f) => String(f || '').split(/[\\/]/).filter(Boolean).pop() || '';
  // One effect from the folder or the file picker, added (its first technique on)
  function added(c, src, r) {
    if (r.error) { c.osd(`That effect can't be read: ${r.error.slice(0, 160)}`); if (c.api.vpLog) c.api.vpLog(`reshade: ${src.file}: ${r.error}`); return false; }
    if (!r.made.length) { c.osd('Already added'); return false; }
    save();
    c.apply();
    c.osd(`Added: ${r.made.map((e) => e.label).join(', ')}`);
    return true;
  }
  // ⚙ → Picture → Add from your ReShade folder: its effects, with a filter; a click adds one
  function library(c) {
    ctx = c;
    const el = document.createElement('div');
    el.className = 'vp-sp vp-fxlib';
    const top = document.createElement('div');
    top.className = 'vp-fxlib-top';
    const where = document.createElement('span');
    where.className = 'vp-fx-note';
    const change = document.createElement('button');
    change.type = 'button';
    change.className = 'vp-fxlib-btn';
    const filter = document.createElement('input');
    filter.type = 'search';
    filter.placeholder = 'Filter effects…';
    filter.setAttribute('aria-label', 'Filter effects');
    filter.onkeydown = (ev) => { if (ev.key !== 'Escape') ev.stopPropagation(); };
    const box = document.createElement('div');
    box.className = 'vp-fxlib-list';
    top.append(where, change);
    el.append(top, filter, box);
    let all = [];
    const paint = () => {
      const q = filter.value.trim().toLowerCase();
      box.textContent = '';
      const shown = all.filter((x) => !q || `${x.name} ${x.dir}`.toLowerCase().includes(q));
      for (const x of shown.slice(0, 600)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'vp-set-row';
        const has = list.some((e) => e.file === x.file);
        const l = document.createElement('span');
        l.className = 'vp-set-l';
        l.textContent = `${has ? '✓ ' : ''}${x.name}`;
        b.append(l);
        if (x.dir) { const v = document.createElement('span'); v.className = 'vp-set-v'; v.textContent = x.dir; b.append(v); }
        b.title = x.file;
        b.onclick = async () => {
          if (has) { c.osd('Already added: its settings are under Picture'); return; }
          b.disabled = true;
          l.textContent = `${x.name} …`;
          const src = await c.api.vpFxLoad(x.file).catch((e) => { c.osd(String(e.message || e)); return null; });
          if (src && added(c, src, add(src, src.file))) { l.textContent = `✓ ${x.name}`; all = all.slice(); }
          else l.textContent = x.name;
          b.disabled = false;
          paint();
        };
        box.append(b);
      }
      if (!shown.length) { const p = document.createElement('p'); p.className = 'vp-fx-note'; p.textContent = all.length ? 'None match.' : 'No .fx effects in this folder.'; box.append(p); }
    };
    filter.oninput = paint;
    const show = (r) => {
      if (!r) {
        folderName = '';
        where.textContent = 'Pick the reshade-shaders folder (or its Shaders folder) where your effects are.';
        change.textContent = 'Choose the folder…';
        filter.hidden = true;
        all = [];
        box.textContent = '';
        return;
      }
      folderName = tail(r.folder);
      where.textContent = `${r.effects.length} effect${r.effects.length === 1 ? '' : 's'} in ${r.folder}`;
      change.textContent = 'Another folder…';
      filter.hidden = false;
      all = r.effects;
      paint();
    };
    change.onclick = async () => { const r = await c.api.vpFxFolderPick().catch((e) => { c.osd(String(e.message || e)); return null; }); if (r) { show(r); filter.focus(); } };
    where.textContent = 'Looking…';
    c.api.vpFxFolder().then((r) => { show(r); if (r) filter.focus({ preventScroll: true }); else change.focus({ preventScroll: true }); }).catch(() => show(null));
    const rows = [{ label: 'Forget this folder', fn: async () => { await c.api.vpFxFolderForget().catch(() => {}); folderName = ''; c.open('fxlib'); } }];
    return { title: 'Your ReShade folder', rows, el };
  }
  async function pick(c) {
    const src = await c.api.vpFxPick().catch((e) => { c.osd(String(e.message || e)); return null; });
    if (!src) return;
    if (added(c, src, add(src, src.file))) c.reopen();
  }
  // One effect's own view: on/off, its settings, move, remove
  function view(i, c) {
    ctx = c;
    const e = list[i];
    if (!e) return null;
    const rowsOut = [
      { label: 'On', value: e.on ? 'On' : 'Off', fn: () => { e.on = !e.on; save(); c.apply(); c.reopen(); } },
    ];
    if (i > 0) rowsOut.push({ label: 'Earlier (runs before the one above)', fn: () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; save(); c.apply(); c.open(`fx:${i - 1}`); } });
    rowsOut.push({ label: 'Settings back to the effect\'s own', off: !Object.keys(e.values).length, fn: () => { e.values = {}; for (const u of e.uniforms || []) u.value = u.def.slice(); save(); e.run.rebuild(); c.reopen(); } });
    rowsOut.push({ label: 'Remove this effect', fn: () => { const [gone] = list.splice(i, 1); save(); c.apply(); if (gone) gone.run.dispose(); c.open('picture'); } });
    const el = document.createElement('div');
    el.className = 'vp-sp vp-pic vp-fxui';
    if (e.error) { const p = document.createElement('p'); p.className = 'vp-fx-err'; p.textContent = e.error; el.append(p); }
    if (e.usesDepth) { const p = document.createElement('p'); p.className = 'vp-fx-note'; p.textContent = 'It uses a game\'s depth, which a video doesn\'t have: those parts see nothing.'; el.append(p); }
    let cat = null;
    for (const u of e.uniforms || []) {
      if (u.source || u.ui.hidden) continue;
      if (u.ui.category && u.ui.category !== cat) { cat = u.ui.category; const hd = document.createElement('div'); hd.className = 'vp-fx-cat'; hd.textContent = cat; el.append(hd); }
      el.append(control(e, u));
    }
    if (!el.children.length) { const p = document.createElement('p'); p.className = 'vp-fx-note'; p.textContent = 'It has no settings.'; el.append(p); }
    return { title: e.label, rows: rowsOut, el };
  }
  function control(e, u) {
    const set = (v) => { u.value = v; e.values[u.name] = v.slice(); save(); c2().render(); };
    const c2 = () => ctx;
    const row = document.createElement('label');
    row.className = 'vp-pic-row';
    if (u.ui.tip) row.title = u.ui.tip;
    const top = document.createElement('span');
    top.className = 'vp-pic-l';
    const name = document.createElement('span');
    name.textContent = u.ui.label;
    const val = document.createElement('em');
    top.append(name, val);
    row.append(top);
    const fmt = (x) => (u.type === 'float' ? (+x).toFixed(Math.min(4, Math.max(0, -Math.floor(Math.log10(u.ui.step || 0.01))))) : String(Math.round(x)));
    // checkbox
    if (u.type === 'bool' || u.ui.type === 'checkbox') {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!u.value[0];
      cb.onchange = () => set([cb.checked ? 1 : 0]);
      top.insertBefore(cb, name);
      return row;
    }
    // a list of choices
    if (u.ui.items && u.ui.items.length && (u.ui.type === 'combo' || u.ui.type === 'radio' || u.ui.type === 'list')) {
      const sel = document.createElement('select');
      u.ui.items.forEach((it, k) => { const o = document.createElement('option'); o.value = String(k); o.textContent = it || `${k}`; sel.append(o); });
      sel.value = String(Math.round(u.value[0]));
      sel.onchange = () => set([Number(sel.value)]);
      row.append(sel);
      return row;
    }
    // a colour
    if (u.ui.type === 'color' && u.type === 'float' && u.n >= 3) {
      const ci = document.createElement('input');
      ci.type = 'color';
      const hex = (v) => `#${v.slice(0, 3).map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('')}`;
      ci.value = hex(u.value);
      ci.oninput = () => { const h = ci.value; const v = [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255); if (u.n === 4) v.push(u.value[3] ?? 1); set(v); };
      row.append(ci);
      return row;
    }
    // typed in (ui_type "input"), one box per part
    if (u.ui.type === 'input') {
      const box = document.createElement('span');
      box.className = 'vp-fx-nums';
      for (let k = 0; k < u.n; k++) {
        const n = document.createElement('input');
        n.type = 'number';
        n.step = u.type === 'float' ? 'any' : '1';
        n.value = String(u.value[k]);
        n.setAttribute('aria-label', `${u.ui.label}${u.n > 1 ? ` ${'xyzw'[k]}` : ''}`);
        n.onchange = () => { const v = u.value.slice(); const x = Number(n.value); if (!Number.isFinite(x)) { n.value = String(v[k]); return; } v[k] = u.type === 'float' ? x : Math.round(x); set(v); };
        n.onkeydown = (ev) => ev.stopPropagation(); // (typing isn't the player's keys)
        box.append(n);
      }
      row.append(box);
      return row;
    }
    // sliders, one per part (float2 / float3…); a range that its value is outside of is widened to fit
    const parts = [];
    val.textContent = u.value.map(fmt).join(' · ');
    for (let k = 0; k < u.n; k++) {
      const r = document.createElement('input');
      r.type = 'range';
      const lo = Math.min(u.ui.min, ...u.def), hi = Math.max(u.ui.max > u.ui.min ? u.ui.max : u.ui.min + 1, ...u.def);
      Object.assign(r, { min: lo, max: hi, step: u.ui.step || (u.type === 'float' ? (hi - lo) / 200 : 1), value: u.value[k] });
      r.setAttribute('aria-label', `${u.ui.label}${u.n > 1 ? ` ${'xyzw'[k]}` : ''}`);
      r.oninput = () => { const v = u.value.slice(); v[k] = Number(r.value); val.textContent = v.map(fmt).join(' · '); set(v); };
      r.ondblclick = () => { const v = u.value.slice(); v[k] = u.def[k]; r.value = v[k]; val.textContent = v.map(fmt).join(' · '); set(v); };
      parts.push(r);
    }
    row.append(...parts);
    return row;
  }
  window.ReshadeFx = { rows, view, library, restore, effects, list: () => list, anyOn: () => list.some((e) => e.on && !e.error) };
})();
