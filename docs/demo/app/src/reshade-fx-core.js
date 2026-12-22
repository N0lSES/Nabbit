// ReShade .fx effects for the Video player: an effect file (ReShade's effect language, which is
// HLSL-like) read and turned into WebGL 2 shaders and passes that src/reshade-fx.js runs over the
// video. Written for Nabbit from ReShade's documented effect format; no ReShade code is used.
//
// What's understood: the preprocessor (#include, #define with arguments over one line or several,
// #if/#ifdef/#elif/#else with defined() and exists, #undef, #error, #pragma once); namespaces; uniforms
// with their settings (sliders, drags, combos, colours, checkboxes, typed-in numbers) and the timer/frame
// count sources; textures (the picture, the effect's own render targets at any size and format, pictures
// from files: LUTs); samplers with their address and filter modes; structs; functions (overloads,
// out/inout); static consts and arrays, with sizes worked out from constants; techniques with several
// passes, each with its own vertex shader or ReShade's, drawing into the picture or up to 8 of its own
// textures at once, as triangles, points or lines, with blending.
// What isn't (an effect using these says so): compute shaders and storage textures. A game's depth
// buffer reads as empty (a video has none). Mistakes are reported at their file and line.
(function (root) {
  'use strict';

  // ---------- Preprocessor ----------
  // ReShade.fxh and ReShadeUI.fxh: Nabbit's own versions of what effects use from them.
  const BUILTIN = {
    'reshade.fxh': `#pragma once
#ifndef RESHADE_DEPTH_INPUT_IS_UPSIDE_DOWN
#define RESHADE_DEPTH_INPUT_IS_UPSIDE_DOWN 0
#endif
#ifndef RESHADE_DEPTH_INPUT_IS_REVERSED
#define RESHADE_DEPTH_INPUT_IS_REVERSED 0
#endif
#ifndef RESHADE_DEPTH_INPUT_IS_LOGARITHMIC
#define RESHADE_DEPTH_INPUT_IS_LOGARITHMIC 0
#endif
#ifndef RESHADE_DEPTH_INPUT_X_SCALE
#define RESHADE_DEPTH_INPUT_X_SCALE 1
#endif
#ifndef RESHADE_DEPTH_INPUT_Y_SCALE
#define RESHADE_DEPTH_INPUT_Y_SCALE 1
#endif
#ifndef RESHADE_DEPTH_INPUT_X_OFFSET
#define RESHADE_DEPTH_INPUT_X_OFFSET 0
#endif
#ifndef RESHADE_DEPTH_INPUT_Y_OFFSET
#define RESHADE_DEPTH_INPUT_Y_OFFSET 0
#endif
#ifndef RESHADE_DEPTH_INPUT_X_PIXEL_OFFSET
#define RESHADE_DEPTH_INPUT_X_PIXEL_OFFSET 0
#endif
#ifndef RESHADE_DEPTH_INPUT_Y_PIXEL_OFFSET
#define RESHADE_DEPTH_INPUT_Y_PIXEL_OFFSET 0
#endif
#ifndef RESHADE_DEPTH_MULTIPLIER
#define RESHADE_DEPTH_MULTIPLIER 1
#endif
#ifndef RESHADE_DEPTH_LINEARIZATION_FAR_PLANE
#define RESHADE_DEPTH_LINEARIZATION_FAR_PLANE 1000.0
#endif
#define BUFFER_PIXEL_SIZE float2(BUFFER_RCP_WIDTH, BUFFER_RCP_HEIGHT)
#define BUFFER_SCREEN_SIZE float2(BUFFER_WIDTH, BUFFER_HEIGHT)
#define BUFFER_ASPECT_RATIO (BUFFER_WIDTH * BUFFER_RCP_HEIGHT)
namespace ReShade
{
  static const float AspectRatio = BUFFER_WIDTH * BUFFER_RCP_HEIGHT;
  static const float2 PixelSize = float2(BUFFER_RCP_WIDTH, BUFFER_RCP_HEIGHT);
  static const float2 ScreenSize = float2(BUFFER_WIDTH, BUFFER_HEIGHT);
  texture BackBufferTex : COLOR;
  texture DepthBufferTex : DEPTH;
  sampler BackBuffer { Texture = BackBufferTex; };
  sampler DepthBuffer { Texture = DepthBufferTex; };
  float GetLinearizedDepth(float2 texcoord) { return tex2Dlod(DepthBuffer, float4(texcoord, 0, 0)).x; }
}
void PostProcessVS(in uint id : SV_VertexID, out float4 position : SV_Position, out float2 texcoord : TEXCOORD)
{
  texcoord.x = (id == 2) ? 2.0 : 0.0;
  texcoord.y = (id == 1) ? 2.0 : 0.0;
  position = float4(texcoord * float2(2.0, -2.0) + float2(-1.0, 1.0), 0.0, 1.0);
}
`,
    'reshadeui.fxh': `#pragma once
#define __UNIFORM_INPUT_ANY ui_type = "input";
#define __UNIFORM_INPUT_BOOL1 __UNIFORM_INPUT_ANY
#define __UNIFORM_INPUT_INT1 __UNIFORM_INPUT_ANY
#define __UNIFORM_INPUT_INT2 __UNIFORM_INPUT_ANY
#define __UNIFORM_INPUT_INT3 __UNIFORM_INPUT_ANY
#define __UNIFORM_INPUT_INT4 __UNIFORM_INPUT_ANY
#define __UNIFORM_INPUT_FLOAT1 __UNIFORM_INPUT_ANY
#define __UNIFORM_INPUT_FLOAT2 __UNIFORM_INPUT_ANY
#define __UNIFORM_INPUT_FLOAT3 __UNIFORM_INPUT_ANY
#define __UNIFORM_INPUT_FLOAT4 __UNIFORM_INPUT_ANY
#define __UNIFORM_COLOR_ANY ui_type = "color";
#define __UNIFORM_COLOR_FLOAT3 __UNIFORM_COLOR_ANY
#define __UNIFORM_COLOR_FLOAT4 __UNIFORM_COLOR_ANY
#define __UNIFORM_COMBO_ANY ui_type = "combo";
#define __UNIFORM_COMBO_BOOL1 __UNIFORM_COMBO_ANY
#define __UNIFORM_COMBO_INT1 __UNIFORM_COMBO_ANY
#define __UNIFORM_LIST_ANY ui_type = "list";
#define __UNIFORM_LIST_INT1 __UNIFORM_LIST_ANY
#define __UNIFORM_RADIO_ANY ui_type = "radio";
#define __UNIFORM_RADIO_INT1 __UNIFORM_RADIO_ANY
#define __UNIFORM_SLIDER_ANY ui_type = "slider";
#define __UNIFORM_SLIDER_INT1 __UNIFORM_SLIDER_ANY
#define __UNIFORM_SLIDER_INT2 __UNIFORM_SLIDER_ANY
#define __UNIFORM_SLIDER_INT3 __UNIFORM_SLIDER_ANY
#define __UNIFORM_SLIDER_INT4 __UNIFORM_SLIDER_ANY
#define __UNIFORM_SLIDER_FLOAT1 __UNIFORM_SLIDER_ANY
#define __UNIFORM_SLIDER_FLOAT2 __UNIFORM_SLIDER_ANY
#define __UNIFORM_SLIDER_FLOAT3 __UNIFORM_SLIDER_ANY
#define __UNIFORM_SLIDER_FLOAT4 __UNIFORM_SLIDER_ANY
#define __UNIFORM_DRAG_ANY ui_type = "drag";
#define __UNIFORM_DRAG_INT1 __UNIFORM_DRAG_ANY
#define __UNIFORM_DRAG_INT2 __UNIFORM_DRAG_ANY
#define __UNIFORM_DRAG_INT3 __UNIFORM_DRAG_ANY
#define __UNIFORM_DRAG_INT4 __UNIFORM_DRAG_ANY
#define __UNIFORM_DRAG_FLOAT1 __UNIFORM_DRAG_ANY
#define __UNIFORM_DRAG_FLOAT2 __UNIFORM_DRAG_ANY
#define __UNIFORM_DRAG_FLOAT3 __UNIFORM_DRAG_ANY
#define __UNIFORM_DRAG_FLOAT4 __UNIFORM_DRAG_ANY
`,
  };

  // (where: the line in the text being read; with a file's name for what an #include brought in)
  class FxError extends Error {
    constructor(msg, line, file) { super(line ? `${file ? `${file} ` : ''}line ${line}: ${msg}` : msg); this.msg = msg; this.at = line || 0; this.file = file || null; }
  }
  const fail = (msg, line, file) => { throw new FxError(msg, line, file); };
  class Unclosed extends Error {}

  function stripComments(src) {
    let out = '', i = 0;
    const n = src.length;
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') out += '\n'; i++; } i += 2; out += ' '; continue; }
      if (c === '"') { let j = i + 1; while (j < n && src[j] !== '"' && src[j] !== '\n') { if (src[j] === '\\') j++; j++; } out += src.slice(i, j + 1); i = j + 1; continue; }
      out += c;
      i++;
    }
    return out;
  }


  // A small calculator for #if and sizes (the app's security rules allow no eval): numbers;
  // + - * / % << >> & | ^ ~ ! && || == != < > <= >= ?: and brackets.
  function calc(text) {
    const src = String(text).replace(/\s+/g, '');
    const toks = src.match(/\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|<<|>>|<=|>=|==|!=|&&|\|\||[-+*/%&|^~!<>?:()]/g) || [];
    if (toks.join('') !== src) throw new Error('bad');
    let i = 0;
    const PREC = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
    const ap = (op, a, b) => ({ '||': +(!!a || !!b), '&&': +(!!a && !!b), '|': a | b, '^': a ^ b, '&': a & b, '==': +(a === b), '!=': +(a !== b), '<': +(a < b), '>': +(a > b), '<=': +(a <= b), '>=': +(a >= b), '<<': a << b, '>>': a >> b, '+': a + b, '-': a - b, '*': a * b, '/': a / b, '%': a % b }[op]);
    function un() {
      const t = toks[i++];
      if (t === undefined) throw new Error('bad');
      if (t === '(') { const v = ex(0); if (toks[i++] !== ')') throw new Error('bad'); return v; }
      if (t === '-') return -un();
      if (t === '+') return un();
      if (t === '!') return +!un();
      if (t === '~') return ~un();
      const n = Number(t);
      if (!Number.isFinite(n)) throw new Error('bad');
      return n;
    }
    function ex(min) {
      let a = un();
      for (;;) {
        const op = toks[i];
        if (op === '?' && min === 0) { i++; const b = ex(0); if (toks[i++] !== ':') throw new Error('bad'); const c = ex(0); a = a ? b : c; continue; }
        const p = PREC[op];
        if (!p || p < min) break;
        i++;
        a = ap(op, a, ex(p + 1));
      }
      return a;
    }
    const v = ex(0);
    if (i !== toks.length) throw new Error('bad');
    return v;
  }

  // #if expressions: defined(), numbers, the usual operators; anything else unknown is 0.
  function evalIf(expr, macros, expand, line, exists, file) {
    const fl = (m) => fail(m, line, file);
    let e = expr.replace(/\bexists\s*\(?\s*"([^"]*)"\s*\)?/g, (_, f) => (exists(f) ? ' 1 ' : ' 0 '));
    e = e.replace(/\bdefined\s*\(\s*([A-Za-z_]\w*)\s*\)|\bdefined\s+([A-Za-z_]\w*)/g, (_, a, b) => (macros.has(a || b) ? ' 1 ' : ' 0 '));
    e = expand(e, line);
    e = e.replace(/\b0x[0-9a-fA-F]+\b/g, (m) => String(parseInt(m, 16)));
    e = e.replace(/(\d)[uUlLfFhH]+\b/g, '$1');
    e = e.replace(/\btrue\b/g, '1').replace(/\bfalse\b/g, '0');
    e = e.replace(/\b[A-Za-z_]\w*\b/g, '0');
    if (/[^\d\s.+\-*/%()<>=!&|^~?:]/.test(e)) fl(`can't work out "#if ${expr.trim()}"`);
    try { return !!calc(e.trim() || '0'); } catch { fl(`can't work out "#if ${expr.trim()}"`); }
    return false;
  }

  // map (if given) is filled with where each line of the result came from: [file or null, line]
  function preprocess(source, { include = () => null, defines = {}, exists = null, map = null } = {}) {
    const has = exists || ((f) => BUILTIN[f.split(/[\\/]/).pop().toLowerCase()] != null || include(f) != null);
    const macros = new Map();
    for (const [k, v] of Object.entries(defines)) macros.set(k, { body: String(v) });
    const once = new Set();
    const out = [];
    let file = null; // (the file being read: null for the effect itself)
    const emit = (text, line) => { out.push(text); if (map) map.push([file, line]); };
    // Macro expansion over a line of code (function-like macros take their arguments from the line).
    function expand(text, line, depth = 0, hide = new Set()) {
      if (depth > 64) fail('a #define expands into itself too many times', line, file);
      let res = '', i = 0;
      const n = text.length;
      while (i < n) {
        const c = text[i];
        if (c === '"') { let j = i + 1; while (j < n && text[j] !== '"') { if (text[j] === '\\') j++; j++; } res += text.slice(i, j + 1); i = j + 1; continue; }
        if (/[A-Za-z_]/.test(c)) {
          let j = i + 1;
          while (j < n && /\w/.test(text[j])) j++;
          const name = text.slice(i, j);
          const m = macros.get(name);
          if (!m || hide.has(name)) { res += name; i = j; continue; }
          if (!m.params) { res += expand(m.body, line, depth + 1, new Set([...hide, name])); i = j; continue; }
          let k = j;
          while (k < n && /\s/.test(text[k])) k++;
          if (text[k] !== '(') { res += name; i = j; continue; }
          const args = [];
          let lvl = 0, cur = '', q = k + 1;
          for (; q < n; q++) {
            const ch = text[q];
            if (ch === '"') { let j = q + 1; while (j < n && text[j] !== '"') { if (text[j] === '\\') j++; j++; } cur += text.slice(q, j + 1); q = j; continue; }
            if (ch === '(') lvl++;
            if (ch === ')') { if (lvl === 0) break; lvl--; }
            if (ch === ',' && lvl === 0) { args.push(cur); cur = ''; continue; }
            cur += ch;
          }
          if (q >= n) { if (depth === 0) throw new Unclosed(name); fail(`the macro ${name}'s brackets don't close`, line, file); }
          args.push(cur);
          if (m.params.length === 0 && args.length === 1 && !args[0].trim()) args.length = 0;
          const ex = args.map((a) => expand(a.trim(), line, depth + 1, hide));
          let body = m.body;
          body = body.replace(/(^|[^#])#\s*([A-Za-z_]\w*)/g, (all, pre, p) => { const idx = m.params.indexOf(p); return idx >= 0 ? `${pre}${JSON.stringify(args[idx].trim())}` : all; });
          body = body.replace(/"[^"]*"|\b([A-Za-z_]\w*)\b/g, (w, word) => { if (!word) return w; const idx = m.params.indexOf(word); return idx >= 0 ? ex[idx] : w; });
          body = body.replace(/\s*##\s*/g, '');
          res += expand(body, line, depth + 1, new Set([...hide, name]));
          i = q + 1;
          continue;
        }
        if (/\d/.test(c)) { let j = i; while (j < n && /[\w.]/.test(text[j])) j++; res += text.slice(i, j); i = j; continue; }
        res += c;
        i++;
      }
      return res;
    }
    function run(src, key, name, depth) {
      if (depth > 16) fail('#include goes too deep');
      const outer = file;
      file = name;
      const F = (msg, l) => fail(msg, l, file);
      // (a line ending in \ goes on to the next: joined, with empty lines after it so the count stays)
      const lines = [];
      for (const l of stripComments(src.replace(/\r\n?/g, '\n')).split('\n')) {
        const prev = lines.length ? lines[lines.length - 1] : null;
        if (prev && prev.cont) { prev.text += ` ${l.replace(/\\\s*$/, '')}`; prev.n++; prev.cont = /\\\s*$/.test(l); continue; }
        lines.push({ text: l.replace(/\\\s*$/, ''), n: 1, cont: /\\\s*$/.test(l) });
      }
      for (let k = lines.length - 1; k >= 0; k--) { const x = lines[k]; lines.splice(k, 1, x.text, ...Array(x.n - 1).fill('')); }
      const stack = [];
      const live = () => stack.every((s) => s.on);
      for (let li = 0; li < lines.length; li++) {
        const raw = lines[li], line = li + 1;
        const d = /^\s*#\s*(\w+)\s*(.*)$/.exec(raw);
        if (!d) {
          if (!live()) { emit('', line); continue; }
          // (a macro's arguments can go over several lines: those are joined onto the first)
          let text = raw, more = 0;
          for (;;) {
            try { emit(expand(text, line), line); break; } catch (e) {
              if (!(e instanceof Unclosed)) throw e;
              if (li + 1 >= lines.length || /^\s*#/.test(lines[li + 1]) || more > 64) F(`the macro ${e.message}'s brackets don't close`, line);
              text += ` ${lines[++li]}`;
              more++;
            }
          }
          for (let k = 1; k <= more; k++) emit('', line + k);
          continue;
        }
        const [, dir, rest] = d;
        emit('', line);
        if (dir === 'if' || dir === 'ifdef' || dir === 'ifndef') {
          const parentOn = live();
          let on = false;
          if (parentOn) on = dir === 'if' ? evalIf(rest, macros, expand, line, has, file) : dir === 'ifdef' ? macros.has(rest.trim()) : !macros.has(rest.trim());
          stack.push({ on, done: on, parentOn });
          continue;
        }
        if (dir === 'elif') { const s = stack[stack.length - 1]; if (!s) F('#elif without #if', line); if (s.done || !s.parentOn) s.on = false; else { s.on = evalIf(rest, macros, expand, line, has, file); s.done = s.on; } continue; }
        if (dir === 'else') { const s = stack[stack.length - 1]; if (!s) F('#else without #if', line); s.on = s.parentOn && !s.done; s.done = true; continue; }
        if (dir === 'endif') { if (!stack.pop()) F('#endif without #if', line); continue; }
        if (!live()) continue;
        if (dir === 'define') {
          const m = /^([A-Za-z_]\w*)(\(([^)]*)\))?\s*(.*)$/.exec(rest);
          if (!m) F('a #define without a name', line);
          macros.set(m[1], { body: m[4] || '', params: m[2] ? m[3].split(',').map((x) => x.trim()).filter(Boolean) : null });
          continue;
        }
        if (dir === 'undef') { macros.delete(rest.trim()); continue; }
        if (dir === 'error') F(`the effect stops itself: ${rest.trim()}`, line);
        if (dir === 'warning' || dir === 'line') continue;
        if (dir === 'pragma') { if (/^once\b/.test(rest.trim())) { if (once.has(key)) { file = outer; return; } once.add(key); } continue; }
        if (dir === 'include') {
          const m = /^["<]([^">]+)[">]/.exec(rest.trim());
          if (!m) F('#include without a file', line);
          const base = m[1].split(/[\\/]/).pop(), k = base.toLowerCase();
          if (once.has(k)) continue;
          const text = BUILTIN[k] != null ? BUILTIN[k] : include(m[1]);
          if (text == null) F(`#include "${m[1]}" isn't beside the effect`, line);
          run(text, k, base, depth + 1);
          continue;
        }
        F(`#${dir} isn't understood`, line);
      }
      if (stack.length) F('an #if without its #endif');
      file = outer;
    }
    try { run(source, '(main)', null, 0); } catch (e) { if (e instanceof FxError) e.located = true; throw e; }
    return out.join('\n');
  }

  // ---------- Tokens ----------
  const PUNCT = ['<<=', '>>=', '::', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}'];
  function tokenize(src) {
    const t = [];
    let i = 0, line = 1;
    const n = src.length;
    while (i < n) {
      const c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (/[A-Za-z_]/.test(c)) { let j = i + 1; while (j < n && /\w/.test(src[j])) j++; t.push({ k: 'id', v: src.slice(i, j), line }); i = j; continue; }
      if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1]))) {
        const m = /^(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)([uUlLfFhH]?)/.exec(src.slice(i));
        const txt = m[1], suf = m[4].toLowerCase();
        const hex = /^0x/i.test(txt);
        const isFloat = !hex && (/[.eE]/.test(txt) || suf === 'f' || suf === 'h');
        let v = hex ? String(parseInt(txt, 16)) : txt;
        if (isFloat && /^\./.test(v)) v = `0${v}`;
        if (isFloat && /\.$/.test(v)) v = `${v}0`;
        t.push({ k: 'num', v, float: isFloat, uns: suf === 'u', line });
        i += m[0].length;
        continue;
      }
      if (c === '"') { let j = i + 1, s = ''; while (j < n && src[j] !== '"') { if (src[j] === '\\') { j++; s += { n: '\n', t: '\t', 0: '\0' }[src[j]] ?? src[j]; } else s += src[j]; j++; } t.push({ k: 'str', v: s, line }); i = j + 1; continue; }
      const p = PUNCT.find((x) => src.startsWith(x, i));
      if (!p) fail(`"${c}" isn't understood`, line);
      t.push({ k: 'p', v: p, line });
      i += p.length;
    }
    t.push({ k: 'eof', v: '', line });
    return t;
  }

  // ---------- Types ----------
  // { b: 'float'|'int'|'uint'|'bool', n: rows (a vector's size), m: columns (1 unless a matrix) },
  // { s: struct (GLSL name), struct }, { sampler: true }, { v: 'void' }; arrays add { arr: length }.
  const SCALARS = { float: 'float', half: 'float', double: 'float', int: 'int', dword: 'uint', uint: 'uint', bool: 'bool', min16float: 'float', min10float: 'float', min16int: 'int', min12int: 'int', min16uint: 'uint' };
  function typeName(name) {
    if (name === 'void') return { v: 'void' };
    if (/^sampler(2D)?$/.test(name)) return { sampler: true };
    if (/^texture(2D)?$/.test(name)) return { texture: true };
    const m = /^(float|half|double|int|uint|dword|bool|min16float|min10float|min16int|min12int|min16uint)([1-4])?(?:x([1-4]))?$/.exec(name);
    if (!m) return null;
    const cols = Number(m[3] || 1);
    return { b: cols > 1 ? 'float' : SCALARS[m[1]], n: Number(m[2] || 1), m: cols };
  }
  const T = (b, n = 1, m = 1) => ({ b, n, m });
  const isScalar = (t) => !!(t && t.b && t.n === 1 && t.m === 1 && !t.arr);
  const isVec = (t) => !!(t && t.b && t.n > 1 && t.m === 1 && !t.arr);
  const isMat = (t) => !!(t && t.b && t.m > 1 && !t.arr);
  const same = (a, b) => a && b && a.b === b.b && a.n === b.n && a.m === b.m && a.s === b.s && !!a.sampler === !!b.sampler && (a.arr || 0) === (b.arr || 0) && !!a.v === !!b.v;
  const FLOAT = T('float'), INT = T('int'), BOOL = T('bool'), UINT = T('uint');
  const RANK = { bool: 0, int: 1, uint: 2, float: 3 };
  // HLSL's floatRxC (R rows of C) is held in GLSL as C… no: as its rows written as columns, matRxC
  // (R columns of C rows): HLSL's m[i] (row i) is GLSL's m[i] (column i); mul(a, b) is b * a.
  function glsl(t) {
    if (t.v) return 'void';
    if (t.sampler) return 'sampler2D';
    if (t.s) return t.s;
    if (t.m > 1) return t.n === t.m ? `mat${t.n}` : `mat${t.n}x${t.m}`;
    if (t.n === 1) return t.b;
    return `${{ float: '', int: 'i', uint: 'u', bool: 'b' }[t.b]}vec${t.n}`;
  }
  const noArr = (t) => { const c = { ...t }; delete c.arr; return c; };
  const floatLit = (v) => { const s = String(v); return /[.eE]/.test(s) ? s : `${s}.0`; };

  // ---------- Parser: the file → a tree ----------
  const STORAGE = /^(static|const|uniform|inline|extern|precise|volatile|nointerpolation|linear|centroid|noperspective|sample|row_major|column_major|groupshared|in|out|inout|snorm|unorm)$/;
  function parse(tokens) {
    let p = 0;
    const peek = (o = 0) => tokens[Math.min(p + o, tokens.length - 1)];
    const next = () => tokens[p++];
    const is = (v, o = 0) => peek(o).k !== 'str' && peek(o).v === v;
    const eat = (v) => { if (!is(v)) fail(`expected "${v}" but found "${peek().v || 'the end'}"`, peek().line); return next(); };
    const id = () => { const t = next(); if (t.k !== 'id') fail(`expected a name but found "${t.v}"`, t.line); return t.v; };
    const ns = [];
    const qualify = (name) => (ns.length ? `${ns.join('::')}::${name}` : name);
    const prog = { uniforms: [], textures: [], samplers: [], structs: [], funcs: [], globals: [], techniques: [] };
    // constants known while reading (static const globals, a function's own consts): for sizes and settings
    const consts = new Map();
    let locals = new Map(), annMode = 0;
    function qname() {
      if (is('::')) next();
      let s = id();
      while (is('::')) { next(); s += `::${id()}`; }
      return s;
    }
    const structOf = (name) => { for (let k = ns.length; k >= 0; k--) { const q = [...ns.slice(0, k), name].join('::'); const s = prog.structs.find((x) => x.name === q); if (s) return s; } return null; };
    function annotations() {
      const a = {};
      if (!is('<')) return a;
      next();
      while (!is('>')) {
        if (peek().k === 'id' && peek(1).k === 'id') next(); // (an old-style type before the name: string ui_label = …)
        const k = id();
        eat('=');
        a[k] = constValue(true);
        eat(';');
      }
      next();
      return a;
    }
    // A constant: a string, true/false, { … }, or any expression that works out to numbers (sizes like
    // BUFFER_WIDTH / 2, int2(…).x, a static const's value); a lone name otherwise (LINEAR, a texture…)
    function constValue(inAnn) {
      const t = peek();
      if (t.k === 'str') { let s = next().v; while (peek().k === 'str') s += next().v; return s; }
      if (is('{')) { next(); const arr = []; while (!is('}')) { const v = constValue(inAnn); arr.push(...(Array.isArray(v) ? v : [v])); if (is(',')) next(); } next(); return arr; }
      if (t.k === 'id' && /^(true|false)$/i.test(t.v) && !is('(', 1) && !is('::', 1)) { next(); return /^true$/i.test(t.v); }
      if (inAnn) annMode++;
      let e;
      try { e = expr(1); } finally { if (inAnn) annMode--; }
      try { return cev(e).v; } catch (x) { if (x instanceof FxError) throw x; }
      if (e.k === 'id') return e.name;
      fail('this value can\'t be worked out', t.line);
      return null;
    }
    // A size ([N] of an array): worked out now
    function sizeValue() {
      const e = expr();
      try { const r = cev(e); const v = Array.isArray(r.v) ? NaN : Math.trunc(r.v); if (!(v >= 1)) throw NC; return v; } catch (x) {
        if (x instanceof FxError) throw x;
        fail(e.k === 'id' ? `"${e.name}" isn't a constant, so it can't be an array's size` : 'an array\'s size can\'t be worked out', e.line);
      }
      return 1;
    }
    // Working out a constant expression: { v: number or [numbers], i: whole numbers (int/uint/bool) }
    const NC = new Error('not constant');
    function lookupConst(name, nsList) {
      if (!name.includes('::') && locals.has(name)) return locals.get(name);
      for (let k = nsList.length; k >= 0; k--) { const q = [...nsList.slice(0, k), name].join('::'); if (consts.has(q)) return consts.get(q); }
      return null;
    }
    const map1 = (a, f) => (Array.isArray(a) ? a.map(f) : f(a));
    const map2 = (a, b, f) => {
      if (!Array.isArray(a) && !Array.isArray(b)) return f(a, b);
      const n = Math.min(Array.isArray(a) ? a.length : 1e9, Array.isArray(b) ? b.length : 1e9);
      return Array.from({ length: n }, (_, k) => f(Array.isArray(a) ? a[k] : a, Array.isArray(b) ? b[k] : b));
    };
    const BINF = {
      '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => a % b,
      '<<': (a, b) => a << b, '>>': (a, b) => a >> b, '&': (a, b) => a & b, '|': (a, b) => a | b, '^': (a, b) => a ^ b,
      '<': (a, b) => +(a < b), '>': (a, b) => +(a > b), '<=': (a, b) => +(a <= b), '>=': (a, b) => +(a >= b), '==': (a, b) => +(a === b), '!=': (a, b) => +(a !== b),
      '&&': (a, b) => +(!!a && !!b), '||': (a, b) => +(!!a || !!b),
    };
    const MATHF = {
      abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round, trunc: Math.trunc, sqrt: Math.sqrt, exp: Math.exp, exp2: (x) => 2 ** x, log: Math.log, log2: Math.log2, log10: Math.log10,
      sin: Math.sin, cos: Math.cos, tan: Math.tan, frac: (x) => x - Math.floor(x), sign: Math.sign, rcp: (x) => 1 / x, rsqrt: (x) => 1 / Math.sqrt(x), saturate: (x) => Math.min(1, Math.max(0, x)),
      min: Math.min, max: Math.max, pow: Math.pow, fmod: (a, b) => a % b, step: (a, b) => +(b >= a), atan2: Math.atan2,
      clamp: (x, a, b) => Math.min(b, Math.max(a, x)), lerp: (a, b, t) => a + (b - a) * t,
    };
    const WHOLE = new Set(['abs', 'min', 'max', 'clamp', 'sign']);
    function typed(r, t) {
      if (!t || t.arr || !t.b) return r;
      const n = t.n * t.m;
      if (n > 1 && !Array.isArray(r.v)) r = { v: Array(n).fill(r.v), i: r.i };
      else if (n === 1 && Array.isArray(r.v)) r = { v: r.v[0], i: r.i };
      else if (n > 1 && r.v.length > n) r = { v: r.v.slice(0, n), i: r.i };
      if (t.b === 'float') return { v: r.v, i: false };
      return { v: map1(r.v, (x) => (t.b === 'bool' ? +!!x : t.b === 'uint' ? Math.trunc(x) >>> 0 : Math.trunc(x))), i: true };
    }
    function cev(e, d = 0) {
      if (!e || d > 64) throw NC;
      switch (e.k) {
        case 'num': return { v: Number(e.v), i: e.t.b !== 'float' };
        case 'bool': return { v: e.v === 'true' ? 1 : 0, i: true };
        case 'paren': return cev(e.e, d + 1);
        case 'seq': return cev(e.list[e.list.length - 1], d + 1);
        case 'un': {
          const a = cev(e.e, d + 1);
          const f = { '-': (x) => -x, '+': (x) => x, '!': (x) => +!x, '~': (x) => ~x }[e.op];
          if (!f) throw NC;
          return { v: map1(a.v, f), i: a.i || e.op === '!' };
        }
        case 'bin': {
          const a = cev(e.l, d + 1), b = cev(e.r, d + 1);
          const f = BINF[e.op];
          if (!f) throw NC;
          let v = map2(a.v, b.v, f);
          const i = (a.i && b.i) || /^(<|>|<=|>=|==|!=|&&|\|\|)$/.test(e.op);
          if (a.i && b.i && (e.op === '/' || e.op === '%')) v = map1(v, Math.trunc);
          return { v, i };
        }
        case 'cond': { const c = cev(e.c, d + 1); if (Array.isArray(c.v)) throw NC; return c.v ? cev(e.a, d + 1) : cev(e.b, d + 1); }
        case 'id': {
          const c = lookupConst(e.name, e.ns || []);
          if (!c) throw NC;
          if (c.val === undefined) { c.val = null; try { c.val = typed(cev(c.init, d + 1), c.t); } catch { c.val = null; } }
          if (!c.val) throw NC;
          return c.val;
        }
        case 'cast': return typed(cev(e.e, d + 1), e.t);
        case 'list': { const flat = []; let i = true; for (const x of e.items) { const r = cev(x, d + 1); i = i && r.i; flat.push(...(Array.isArray(r.v) ? r.v : [r.v])); } return { v: flat, i }; }
        case 'call': {
          const ct = typeName(e.name);
          if (ct && ct.b) {
            const flat = [];
            for (const a of e.args) { const r = cev(a, d + 1); flat.push(...(Array.isArray(r.v) ? r.v : [r.v])); }
            const n = ct.n * ct.m;
            const v = n === 1 ? flat[0] : flat.length === 1 ? Array(n).fill(flat[0]) : flat.slice(0, n);
            if (v === undefined || (Array.isArray(v) && v.length < n)) throw NC;
            return typed({ v, i: false }, ct);
          }
          const f = MATHF[e.name];
          if (!f || !e.args.length) throw NC;
          const as = e.args.map((a) => cev(a, d + 1));
          let v;
          if (as.length === 1) v = map1(as[0].v, f);
          else if (as.length === 2) v = map2(as[0].v, as[1].v, f);
          else v = map2(map2(as[0].v, as[1].v, (a, b) => [a, b]), as[2].v, (ab, c) => f(ab[0], ab[1], c));
          return { v, i: WHOLE.has(e.name) && as.every((a) => a.i) };
        }
        case 'field': {
          const o = cev(e.e, d + 1);
          if (!/^([xyzw]{1,4}|[rgba]{1,4}|[stpq]{1,4})$/.test(e.f)) throw NC;
          const arr = Array.isArray(o.v) ? o.v : [o.v];
          const v = [...e.f].map((c) => arr['xyzwrgbastpq'.indexOf(c) % 4]);
          if (v.some((x) => x === undefined)) throw NC;
          return { v: v.length === 1 ? v[0] : v, i: o.i };
        }
        case 'index': { const o = cev(e.e, d + 1), k = cev(e.i, d + 1); if (!Array.isArray(o.v) || Array.isArray(k.v) || o.v[k.v] === undefined) throw NC; return { v: o.v[k.v], i: o.i }; }
        default: throw NC;
      }
    }
    function skipStorage() { while (peek().k === 'id' && STORAGE.test(peek().v)) next(); }
    function readType() {
      const line = peek().line;
      const name = qname();
      const t = typeName(name);
      if (t) return t;
      if (name === 'vector' || name === 'matrix') {
        eat('<');
        const b = typeName(id());
        eat(',');
        const n = Number(next().v);
        let m = 1;
        if (name === 'matrix') { eat(','); m = Number(next().v); }
        eat('>');
        return T(b.b, n, m);
      }
      const st = structOf(name);
      if (st) return { s: mangle(st.name), struct: st };
      fail(`"${name}" isn't a type that's known`, line);
      return null;
    }
    function isTypeStart() {
      let o = 0;
      while (peek(o).k === 'id' && STORAGE.test(peek(o).v)) o++;
      const t = peek(o);
      if (t.k !== 'id') return false;
      if (typeName(t.v) || t.v === 'vector' || t.v === 'matrix') return peek(o + 1).k === 'id' || peek(o + 1).v === '<';
      return !!structOf(t.v) && peek(o + 1).k === 'id';
    }
    function semantic() { if (is(':') && peek(1).k === 'id') { next(); return id().toUpperCase(); } return null; }

    // ---- expressions ----
    function expr(minPrec = 0) {
      let left = unary();
      for (;;) {
        const t = peek();
        if (t.k !== 'p') break;
        const op = t.v;
        if (annMode && (op === '>' || op === '>>')) break;
        if (op === '?' && minPrec <= 1) { next(); const a = expr(0); eat(':'); const b = expr(1); left = { k: 'cond', c: left, a, b, line: t.line }; continue; }
        if (ASSIGN.has(op) && minPrec <= 0) { next(); const r = expr(0); left = { k: 'assign', op, l: left, r, line: t.line }; continue; }
        const prec = BIN[op];
        if (prec == null || prec < minPrec || prec < 2) break;
        next();
        const right = expr(prec + 1);
        left = { k: 'bin', op, l: left, r: right, line: t.line };
      }
      return left;
    }
    function unary() {
      const t = peek();
      if (t.k === 'p' && ['-', '+', '!', '~', '++', '--'].includes(t.v)) { next(); return { k: 'un', op: t.v, e: unary(), line: t.line }; }
      if (is('(') && peek(1).k === 'id' && is(')', 2) && (typeName(peek(1).v) || structOf(peek(1).v))) {
        next();
        const ty = readType();
        eat(')');
        return { k: 'cast', t: ty, e: unary(), line: t.line };
      }
      return postfix(primary());
    }
    function postfix(e) {
      for (;;) {
        if (is('.')) { next(); e = { k: 'field', e, f: id(), line: e.line }; continue; }
        if (is('[')) { next(); const i = expr(); eat(']'); e = { k: 'index', e, i, line: e.line }; continue; }
        if (is('++') || is('--')) { e = { k: 'post', op: next().v, e, line: e.line }; continue; }
        return e;
      }
    }
    function primary() {
      const t = peek();
      if (t.k === 'num') { next(); return { k: 'num', v: t.v, t: t.float ? FLOAT : t.uns ? UINT : INT, line: t.line }; }
      if (is('(')) { next(); const e = exprList(); eat(')'); return { k: 'paren', e, line: t.line }; }
      if (is('{')) {
        next();
        const items = [];
        while (!is('}')) { items.push(expr(1)); if (is(',')) next(); }
        next();
        return { k: 'list', items, line: t.line };
      }
      if (t.k === 'id' || is('::')) {
        if (t.v === 'true' || t.v === 'false') { next(); return { k: 'bool', v: t.v, line: t.line }; }
        const name = qname();
        if (is('(')) {
          next();
          const args = [];
          while (!is(')')) { args.push(expr(0)); if (is(',')) next(); else if (!is(')')) fail(`expected "," or ")" in a call to ${name}`, peek().line); }
          next();
          return { k: 'call', name, args, line: t.line, ns: ns.slice() };
        }
        return { k: 'id', name, line: t.line, ns: ns.slice() };
      }
      fail(`"${t.v || 'the end'}" isn't expected here`, t.line);
      return null;
    }
    function declarators(ty, line) {
      const vars = [];
      for (;;) {
        const name = id();
        let arr = null;
        if (is('[')) { next(); arr = is(']') ? 0 : sizeValue(); eat(']'); }
        const sem = semantic();
        annotations();
        let init = null;
        if (is('=')) { next(); init = expr(1); }
        if (arr === 0 && init && init.k === 'list') arr = init.items.length;
        vars.push({ name, t: arr != null ? { ...ty, arr } : ty, init, sem, line });
        if (!is(',')) break;
        next();
      }
      return vars;
    }
    function statement() {
      while (is('[')) { next(); while (!is(']')) next(); next(); } // [unroll], [loop], [branch]…
      const t = peek();
      if (is('{')) return block();
      if (is(';')) { next(); return { k: 'empty' }; }
      if (t.k === 'id') {
        switch (t.v) {
          case 'return': { next(); const e = is(';') ? null : expr(); eat(';'); return { k: 'return', e, line: t.line }; }
          case 'if': { next(); eat('('); const c = expr(); eat(')'); const a = statement(); let b = null; if (is('else')) { next(); b = statement(); } return { k: 'if', c, a, b, line: t.line }; }
          case 'for': {
            next(); eat('(');
            let init = null;
            if (!is(';')) init = isTypeStart() ? varDecl(true) : { k: 'expr', e: exprList() };
            eat(';');
            const c = is(';') ? null : expr(); eat(';');
            const step = is(')') ? null : exprList(); eat(')');
            return { k: 'for', init, c, step, body: statement(), line: t.line };
          }
          case 'while': { next(); eat('('); const c = expr(); eat(')'); return { k: 'while', c, body: statement(), line: t.line }; }
          case 'do': { next(); const body = statement(); if (!is('while')) fail('a "do" needs its "while"', peek().line); next(); eat('('); const c = expr(); eat(')'); eat(';'); return { k: 'do', c, body, line: t.line }; }
          case 'break': case 'continue': case 'discard': next(); eat(';'); return { k: t.v, line: t.line };
          case 'switch': {
            next(); eat('('); const e = expr(); eat(')'); eat('{');
            const cases = [];
            while (!is('}')) {
              const labels = [];
              while (is('case') || is('default')) { if (next().v === 'case') labels.push(expr(1)); else labels.push(null); eat(':'); }
              const body = [];
              while (!is('case') && !is('default') && !is('}')) body.push(statement());
              cases.push({ labels, body });
            }
            next();
            return { k: 'switch', e, cases, line: t.line };
          }
          default: break;
        }
        if (isTypeStart()) return varDecl();
      }
      const e = exprList();
      eat(';');
      return { k: 'expr', e, line: t.line };
    }
    // a, b (the comma operator: in for loops mostly)
    function exprList() { const e = expr(); if (!is(',')) return e; const list = [e]; while (is(',')) { next(); list.push(expr()); } return { k: 'seq', list, line: e.line }; }
    function varDecl(noSemi) {
      const line = peek().line;
      let isConst = false;
      while (peek().k === 'id' && STORAGE.test(peek().v)) { if (peek().v === 'const') isConst = true; next(); }
      const ty = readType();
      const vars = declarators(ty, line);
      if (isConst) for (const v of vars) if (v.init) locals.set(v.name, { init: v.init, t: v.t });
      if (!noSemi) eat(';');
      return { k: 'decl', vars, isConst, line };
    }
    function block() { eat('{'); const body = []; while (!is('}')) { if (peek().k === 'eof') fail('a "{" without its "}"'); body.push(statement()); } next(); return { k: 'block', body }; }

    // ---- top level ----
    function technique() {
      const line = next().line;
      const name = id();
      const ann = annotations();
      eat('{');
      const passes = [];
      while (!is('}')) {
        if (!is('pass')) fail(`expected "pass" in technique ${name}`, peek().line);
        const pl = next().line;
        const pname = peek().k === 'id' ? id() : `${passes.length}`;
        annotations();
        eat('{');
        const st = {};
        while (!is('}')) { const k = id(); eat('='); st[k] = constValue(); eat(';'); }
        next();
        passes.push({ name: pname, st, line: pl });
      }
      next();
      prog.techniques.push({ name, ann, passes, line, ns: ns.slice() });
    }
    function texture() {
      const line = next().line;
      const name = qualify(id());
      const sem = semantic();
      const ann = annotations();
      const st = {};
      if (is('{')) { next(); while (!is('}')) { const k = id(); eat('='); st[k] = constValue(); eat(';'); } next(); }
      eat(';');
      prog.textures.push({ name, sem, ann, st, line, ns: ns.slice() });
    }
    function sampler() {
      const line = next().line;
      const name = qualify(id());
      annotations();
      const st = {};
      eat('{');
      while (!is('}')) { const k = id(); eat('='); st[k] = constValue(); eat(';'); }
      next();
      eat(';');
      prog.samplers.push({ name, st, line, ns: ns.slice() });
    }
    function struct() {
      const line = next().line;
      const name = qualify(id());
      eat('{');
      const st = { name, fields: [], line };
      prog.structs.push(st);
      while (!is('}')) { skipStorage(); const ty = readType(); for (const v of declarators(ty, line)) st.fields.push(v); eat(';'); }
      next();
      if (is(';')) next();
    }
    function uniform() {
      const line = next().line;
      skipStorage();
      const ty = readType();
      const name = qualify(id());
      let arr = null;
      if (is('[')) { next(); arr = sizeValue(); eat(']'); }
      semantic();
      const ann = annotations();
      let init = null;
      if (is('=')) { next(); init = constValue(); }
      eat(';');
      prog.uniforms.push({ name, t: arr ? { ...ty, arr } : ty, ann, init, line });
    }
    function declOrFunc() {
      const line = peek().line;
      let isConst = false, isStatic = false;
      while (peek().k === 'id' && STORAGE.test(peek().v)) { const w = next().v; if (w === 'const') isConst = true; if (w === 'static') isStatic = true; }
      const ty = readType();
      const save = p;
      const name = qualify(id());
      if (is('(')) {
        next();
        const params = [];
        while (!is(')')) {
          const mods = [];
          while (peek().k === 'id' && STORAGE.test(peek().v)) mods.push(next().v);
          const pt = readType();
          const pn = id();
          let parr = null;
          if (is('[')) { next(); parr = sizeValue(); eat(']'); }
          const sem = semantic();
          let def = null;
          if (is('=')) { next(); def = expr(1); }
          params.push({ name: pn, t: parr ? { ...pt, arr: parr } : pt, out: mods.includes('out'), inout: mods.includes('inout'), sem, def });
          if (is(',')) next();
        }
        next();
        const sem = semantic();
        if (is(';')) { next(); return; }
        locals = new Map();
        for (const pr of params) locals.delete(pr.name);
        const body = block();
        prog.funcs.push({ name, ret: ty, params, sem, body, line, ns: ns.slice() });
        return;
      }
      p = save;
      for (const v of declarators(ty, line)) {
        v.name = qualify(v.name);
        v.isConst = isConst || isStatic;
        if (v.isConst && v.init) consts.set(v.name, { init: v.init, t: v.t });
        prog.globals.push(v);
      }
      eat(';');
    }
    while (peek().k !== 'eof') {
      if (is(';')) { next(); continue; }
      if (is('}') && ns.length) { next(); ns.pop(); continue; }
      if (is('namespace')) { next(); const n = id(); eat('{'); ns.push(n); continue; }
      if (is('technique')) { technique(); continue; }
      if (is('texture') || is('texture2D')) { texture(); continue; }
      if ((is('sampler') || is('sampler2D')) && peek(1).k === 'id' && (is('{', 2) || is('<', 2))) { sampler(); continue; }
      if (is('struct')) { struct(); continue; }
      if (is('storage') || is('storage2D') || is('compute')) fail('compute shaders and storage textures aren\'t supported', peek().line);
      if (is('uniform')) { uniform(); continue; }
      declOrFunc();
    }
    return prog;
  }
  const BIN = { '||': 2, '&&': 3, '|': 4, '^': 5, '&': 6, '==': 7, '!=': 7, '<': 8, '>': 8, '<=': 8, '>=': 8, '<<': 9, '>>': 9, '+': 10, '-': 10, '*': 11, '/': 11, '%': 11 };
  const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
  // Every name of the effect's is given a prefix (no clash with GLSL's words; no "__", which GLSL keeps)
  function mangle(name) { return `x${String(name).replace(/_/g, '_0').replace(/::/g, '_1')}`; }

  // ---------- The tree → GLSL (with HLSL's quiet conversions written out) ----------
  const INTR = {
    abs: 'G', acos: 'F', asin: 'F', atan: 'F', ceil: 'F', clamp: 'G', cos: 'F', cosh: 'F', degrees: 'F', exp: 'F', exp2: 'F', floor: 'F', fwidth: 'F',
    log: 'F', log2: 'F', max: 'G', min: 'G', normalize: 'F', pow: 'F', radians: 'F', reflect: 'F', round: 'F', sign: 'G', sin: 'F', sinh: 'F', smoothstep: 'F', sqrt: 'F', step: 'F', tan: 'F', tanh: 'F', trunc: 'F',
  };
  const BUILTIN_FN = new Set(['tex2D', 'tex2Dlod', 'tex2Dbias', 'tex2Dfetch', 'tex2Dsize', 'tex2Doffset', 'tex2Dlodoffset', 'tex2Dgrad', 'tex2Dgather', 'tex2DgatherR', 'tex2DgatherG', 'tex2DgatherB', 'tex2DgatherA', 'lerp', 'saturate', 'frac', 'rsqrt', 'rcp', 'atan2', 'fmod', 'mul', 'dot', 'length', 'distance', 'cross', 'min', 'max', 'clamp', 'abs', 'pow', 'exp', 'log', 'sqrt', 'floor', 'ceil', 'round']);
  function translate(prog) {
    const funcs = new Map();
    for (const f of prog.funcs) { f.g = mangle(f.name); if (!funcs.has(f.name)) funcs.set(f.name, []); funcs.get(f.name).push(f); }
    const globals = new Map();
    for (const u of prog.uniforms) globals.set(u.name, { t: u.t, g: mangle(u.name) });
    for (const s of prog.samplers) globals.set(s.name, { t: { sampler: true }, g: mangle(s.name), sampler: s });
    for (const g of prog.globals) globals.set(g.name, { t: g.t, g: mangle(g.name), global: g });
    const texOf = (s) => { const nm = String(s.st.Texture || ''); for (let k = s.ns.length; k >= 0; k--) { const q = [...s.ns.slice(0, k), nm].join('::'); const t = prog.textures.find((x) => x.name === q); if (t) return t; } return prog.textures.find((x) => x.name.split('::').pop() === nm.split('::').pop()) || null; };

    function resolve(name, scopes, nsList) {
      if (!name.includes('::')) for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].has(name)) return scopes[i].get(name);
      for (let k = nsList.length; k >= 0; k--) { const q = [...nsList.slice(0, k), name].join('::'); if (globals.has(q)) return globals.get(q); }
      return null;
    }
    function resolveFunc(name, nsList) {
      for (let k = nsList.length; k >= 0; k--) { const q = [...nsList.slice(0, k), name].join('::'); if (funcs.has(q)) return funcs.get(q); }
      return null;
    }
    // e (GLSL text, of type from) as type to
    function conv(e, from, to, lit) {
      if (!from || !to || to.v || from.v || same(from, to) || from.s || to.s || from.sampler || to.sampler || from.arr || to.arr) return e;
      if (isScalar(from) && isScalar(to)) return lit != null && to.b === 'float' ? floatLit(lit) : `${to.b}(${e})`;
      if (isScalar(from)) { const inner = from.b === to.b ? e : lit != null && to.b === 'float' ? floatLit(lit) : `${to.b}(${e})`; return `${glsl(to)}(${inner})`; }
      if (isVec(from) && isScalar(to)) return conv(`(${e}).x`, T(from.b), to);
      if (isVec(from) && isVec(to)) {
        let x = e;
        if (from.n > to.n) x = `(${e}).${'xyzw'.slice(0, to.n)}`;
        if (from.n < to.n) { const mid = from.b === to.b ? x : `${glsl(T(to.b, from.n))}(${x})`; return `${glsl(to)}(${mid}${`, ${zero(T(to.b))}`.repeat(to.n - from.n)})`; }
        if (from.b !== to.b) x = `${glsl(to)}(${x})`;
        return x;
      }
      if (isMat(from) && isMat(to)) return `${glsl(to)}(${e})`;
      if (isVec(from) && isMat(to)) return `${glsl(to)}(${e})`;
      return e;
    }
    function widest(ts) {
      let b = 'bool', n = 1, m = 1, any = false;
      for (const t of ts) {
        if (!t || !t.b) continue;
        if (RANK[t.b] > RANK[b]) b = t.b;
        if (t.n > 1 || t.m > 1) { if (!any) { n = t.n; m = t.m; any = true; } else { n = Math.min(n, t.n); m = Math.min(m, t.m); } }
      }
      return T(b, n, m);
    }
    const asT = (a, t) => conv(a.s, a.t, t, a.lit);
    let usesDepth = false;
    // (what the function being written uses: kept with it, so a function shared by passes counts in each)
    let usedSamplers = new Set(), helpers = new Set();
    function markSampler(e) {
      if (!e || e.k !== 'id') return;
      const v = resolve(e.name, [], e.ns || []);
      if (v && v.sampler) { const tx = texOf(v.sampler); if (tx && tx.sem === 'DEPTH') usesDepth = true; }
    }

    function ex(e, cx) {
      switch (e.k) {
        case 'num': return { s: e.t.b === 'float' ? floatLit(e.v) : e.t.b === 'uint' ? `${e.v}u` : e.v, t: e.t, lit: e.v };
        case 'bool': return { s: e.v, t: BOOL };
        case 'paren': { const r = ex(e.e, cx); return { ...r, s: `(${r.s})` }; }
        case 'seq': { const xs = e.list.map((x) => ex(x, cx)); const last = xs[xs.length - 1]; return { s: xs.map((x) => x.s).join(', '), t: last.t, lit: xs.length === 1 ? last.lit : undefined }; }
        case 'id': {
          const v = resolve(e.name, cx.scopes, e.ns || []);
          if (!v) fail(`"${e.name}" isn't known`, e.line);
          if (v.sampler) usedSamplers.add(v.sampler.name);
          if (v.global) cx.usedGlobals.add(v.global);
          return { s: v.g, t: v.t, lv: true };
        }
        case 'field': {
          const o = ex(e.e, cx);
          if (o.t && o.t.s) {
            const f = o.t.struct.fields.find((x) => x.name === e.f);
            if (!f) fail(`${o.t.struct.name} has no "${e.f}"`, e.line);
            return { s: `${o.s}.${mangle(f.name)}`, t: f.t, lv: o.lv };
          }
          if (o.t && o.t.b) {
            const sw = e.f;
            const mm = /^(_m[0-3][0-3])+$|^(_[1-4][1-4])+$/.exec(sw);
            if (mm && isMat(o.t)) {
              const cells = sw.match(/_m?[0-9][0-9]/g).map((c) => { const d = c.replace(/_m?/, ''); const z = /_m/.test(c) ? 0 : 1; return [Number(d[0]) - z, Number(d[1]) - z]; });
              const parts = cells.map(([r, c]) => `${o.s}[${r}][${c}]`);
              return parts.length === 1 ? { s: parts[0], t: T(o.t.b), lv: o.lv } : { s: `${glsl(T(o.t.b, parts.length))}(${parts.join(', ')})`, t: T(o.t.b, parts.length) };
            }
            if (!/^[xyzw]{1,4}$|^[rgba]{1,4}$|^[stpq]{1,4}$/.test(sw)) fail(`".${sw}" isn't understood`, e.line);
            const xs = sw.replace(/[rgbastpq]/g, (c) => ({ r: 'x', g: 'y', b: 'z', a: 'w', s: 'x', t: 'y', p: 'z', q: 'w' }[c]));
            if (isScalar(o.t)) {
              if (/[yzw]/.test(xs)) fail(`".${sw}" on a single number`, e.line);
              return { s: sw.length === 1 ? o.s : `${glsl(T(o.t.b, sw.length))}(${o.s})`, t: T(o.t.b, sw.length), lv: sw.length === 1 && o.lv };
            }
            return { s: `${o.s}.${xs}`, t: T(o.t.b, sw.length), lv: o.lv };
          }
          fail(`".${e.f}" isn't understood here`, e.line);
          return null;
        }
        case 'index': {
          const o = ex(e.e, cx), i = ex(e.i, cx);
          const idx = conv(i.s, i.t, i.t && i.t.b === 'uint' ? UINT : INT, i.lit != null && i.t.b === 'float' ? null : i.lit);
          let t;
          if (o.t.arr) t = noArr(o.t);
          else if (isMat(o.t)) t = T(o.t.b, o.t.m);
          else if (isVec(o.t)) t = T(o.t.b);
          else fail('this can\'t be indexed', e.line);
          return { s: `${o.s}[${idx}]`, t, lv: o.lv };
        }
        case 'un': {
          const o = ex(e.e, cx);
          if (e.op === '!') return isVec(o.t) ? { s: `not(${conv(o.s, o.t, T('bool', o.t.n))})`, t: T('bool', o.t.n) } : { s: `!${conv(o.s, o.t, BOOL)}`, t: BOOL };
          if (e.op === '-' && o.lit != null) return { s: `-${o.s}`, t: o.t, lit: `-${o.lit}` };
          if (e.op === '+') return o;
          if (e.op === '~') return { s: `~${o.s}`, t: o.t };
          return { s: `${e.op}${o.s}`, t: o.t };
        }
        case 'post': { const o = ex(e.e, cx); return { s: `${o.s}${e.op}`, t: o.t }; }
        case 'cast': {
          const o = ex(e.e, cx);
          if (e.t.s) { if (o.lit == null) fail('only (Struct)0 is supported as a cast to a struct', e.line); return { s: zero(e.t), t: e.t }; }
          if (isScalar(o.t) && o.lit != null) return { s: conv(o.s, o.t, e.t, o.lit), t: e.t };
          return { s: conv(o.s, o.t, e.t), t: e.t };
        }
        case 'cond': {
          const c = ex(e.c, cx), a = ex(e.a, cx), b = ex(e.b, cx);
          const t = a.t && a.t.s ? a.t : widest([a.t, b.t]);
          if (isVec(c.t)) return { s: `mix(${asT(b, t)}, ${asT(a, t)}, ${conv(c.s, c.t, T('bool', t.n))})`, t };
          return { s: `(${conv(c.s, c.t, BOOL)} ? ${asT(a, t)} : ${asT(b, t)})`, t };
        }
        case 'assign': {
          const l = ex(e.l, cx);
          if (e.op === '=' && e.r.k === 'list') return { s: `${l.s} = ${initOf(e.r, l.t, cx)}`, t: l.t };
          const r = ex(e.r, cx);
          if (e.op === '%=' && l.t.b === 'float') { helpers.add('fmod'); return { s: `${l.s} = x_fmod(${l.s}, ${asT(r, l.t)})`, t: l.t }; }
          if (e.op === '=') { if (e.r.k === 'list') return { s: `${l.s} = ${initOf(e.r, l.t, cx)}`, t: l.t }; return { s: `${l.s} = ${asT(r, l.t)}`, t: l.t }; }
          const rt = isScalar(r.t) && !isScalar(l.t) && l.t.b ? T(l.t.b) : l.t;
          if (e.op === '*=' && isMat(l.t) && isMat(r.t)) return { s: `${l.s} = matrixCompMult(${l.s}, ${r.s})`, t: l.t };
          return { s: `${l.s} ${e.op} ${asT(r, rt)}`, t: l.t };
        }
        case 'bin': return binary(e, cx);
        case 'call': return call(e, cx);
        case 'list': fail('a { } list can only start an array or a struct', e.line); return null;
        default: fail(`"${e.k}" isn't understood`, e.line); return null;
      }
    }
    function zero(t) {
      if (t.arr) { const one = noArr(t); return `${glsl(one)}[${t.arr}](${Array(t.arr).fill(zero(one)).join(', ')})`; }
      if (t.s) return `${t.s}(${t.struct.fields.map((f) => zero(f.t)).join(', ')})`;
      if (t.b === 'bool') return isScalar(t) ? 'false' : `${glsl(t)}(false)`;
      return isScalar(t) ? (t.b === 'float' ? '0.0' : t.b === 'uint' ? '0u' : '0') : `${glsl(t)}(0)`;
    }
    function binary(e, cx) {
      const a = ex(e.l, cx), b = ex(e.r, cx);
      const op = e.op;
      if (op === '&&' || op === '||') return { s: `(${conv(a.s, a.t, BOOL)} ${op} ${conv(b.s, b.t, BOOL)})`, t: BOOL };
      let t = widest([a.t, b.t]);
      if (['<<', '>>', '&', '|', '^'].includes(op) && t.b === 'float') t = T('int', t.n);
      if (t.b === 'bool' && /^[-+*/%]$/.test(op)) t = T('int', t.n, t.m);
      // (GLSL lets a number go with a vector of its kind, so only its kind changes)
      const side = (x) => (isScalar(x.t) && !isScalar(t) ? conv(x.s, x.t, T(t.b), x.lit) : conv(x.s, x.t, t, x.lit));
      if (['<', '>', '<=', '>=', '==', '!='].includes(op)) {
        if (isVec(t)) {
          const fn = { '<': 'lessThan', '>': 'greaterThan', '<=': 'lessThanEqual', '>=': 'greaterThanEqual', '==': 'equal', '!=': 'notEqual' }[op];
          return { s: `${fn}(${asT(a, t)}, ${asT(b, t)})`, t: T('bool', t.n) };
        }
        return { s: `(${side(a)} ${op} ${side(b)})`, t: BOOL };
      }
      if (op === '%' && t.b === 'float') { helpers.add('fmod'); return { s: `x_fmod(${asT(a, t)}, ${asT(b, t)})`, t }; }
      if (op === '*' && isMat(a.t) && isMat(b.t)) return { s: `matrixCompMult(${side(a)}, ${side(b)})`, t };
      return { s: `(${side(a)} ${op} ${side(b)})`, t };
    }
    function call(e, cx) {
      const n = e.name;
      const args = () => e.args.map((a) => ex(a, cx));
      const ct = typeName(n);
      if (ct && ct.b) {
        const as = args();
        if (as.length === 1 && (isScalar(as[0].t) || !isScalar(ct))) return { s: isScalar(as[0].t) ? conv(as[0].s, as[0].t, ct, as[0].lit) : `${glsl(ct)}(${as[0].s})`, t: ct };
        return { s: `${glsl(ct)}(${as.map((a) => (isScalar(a.t) ? conv(a.s, a.t, T(ct.b), a.lit) : a.t.b !== ct.b ? `${glsl(T(ct.b, a.t.n, a.t.m))}(${a.s})` : a.s)).join(', ')})`, t: ct };
      }
      const stc = (() => { const nsList = e.ns || []; for (let k = nsList.length; k >= 0; k--) { const q = [...nsList.slice(0, k), n].join('::'); const s = prog.structs.find((x) => x.name === q); if (s) return s; } return null; })();
      if (stc) { const as = args(); return { s: `${mangle(stc.name)}(${as.map((a, i) => asT(a, stc.fields[i] && stc.fields[i].t)).join(', ')})`, t: { s: mangle(stc.name), struct: stc } }; }
      let fs = resolveFunc(n, e.ns || []);
      if (fs && BUILTIN_FN.has(n) && !fs.some((f) => f.params.length >= e.args.length && f.params.slice(e.args.length).every((p) => p.def))) fs = null;
      if (fs) {
        const as = args();
        const f = pick(fs, as, e.line);
        // (an out/inout argument of another type than the parameter: through a small in-between function)
        const odd = f.params.map((p, i) => (i < as.length && (p.out || p.inout) && as[i].t && !same(as[i].t, p.t) ? as[i].t : null));
        const g = odd.some(Boolean) ? adapter(f, odd) : f;
        cx.calls.add(g);
        const out = f.params.map((p, i) => {
          if (i >= as.length) { if (!p.def) fail(`${n} needs more arguments`, e.line); return asT(ex(p.def, cx), p.t); }
          return p.out || p.inout ? as[i].s : asT(as[i], p.t);
        });
        return { s: `${g.g}(${out.join(', ')})`, t: f.ret };
      }
      const as = args();
      const A = (i) => as[i] || fail(`${n}(…) needs more arguments`, e.line);
      const g = widest(as.map((a) => a.t));
      const F = g.b === 'float' ? g : T('float', g.n, g.m);
      const allAs = (t) => as.map((a) => asT(a, t)).join(', ');
      const smp = () => { const s = A(0); if (!s.t.sampler) fail(`${n}(…) needs a sampler`, e.line); markSampler(e.args[0]); return s.s; };
      const vf = (i, k) => asT(A(i), T('float', k));
      const vi = (i, k) => conv(A(i).s, A(i).t, T('int', k), A(i).t.b === 'float' ? null : A(i).lit);
      switch (n) {
        case 'tex2D':
          if (as.length === 3) return { s: `texture(${smp()}, ${vf(1, 2)} + vec2(${vi(2, 2)}) / vec2(textureSize(${smp()}, 0)))`, t: T('float', 4) };
          if (as.length > 3) return { s: `textureGrad(${smp()}, ${vf(1, 2)}, ${vf(2, 2)}, ${vf(3, 2)})`, t: T('float', 4) }; return { s: `texture(${smp()}, ${vf(1, 2)})`, t: T('float', 4) };
        case 'tex2Dgrad': return { s: `textureGrad(${smp()}, ${vf(1, 2)}, ${vf(2, 2)}, ${vf(3, 2)})`, t: T('float', 4) };
        case 'tex2Dlod': { const c = vf(1, 4); return { s: `textureLod(${smp()}, (${c}).xy, (${c}).w)`, t: T('float', 4) }; }
        case 'tex2Dbias': { const c = vf(1, 4); return { s: `texture(${smp()}, (${c}).xy, (${c}).w)`, t: T('float', 4) }; }
        case 'tex2Dfetch': return { s: `texelFetch(${smp()}, ${vi(1, 2)}, ${as[2] ? vi(2, 1) : '0'})`, t: T('float', 4) };
        case 'tex2Dsize': return { s: `textureSize(${smp()}, ${as[1] ? vi(1, 1) : '0'})`, t: T('int', 2) };
        // (an offset in texels: GLSL's own offset functions want it fixed, which effects' loops aren't)
        case 'tex2Doffset': return { s: `texture(${smp()}, ${vf(1, 2)} + vec2(${vi(2, 2)}) / vec2(textureSize(${smp()}, 0)))`, t: T('float', 4) };
        case 'tex2Dlodoffset': { const c = vf(1, 4); return { s: `textureLod(${smp()}, (${c}).xy + vec2(${vi(2, 2)}) / vec2(textureSize(${smp()}, int((${c}).w))), (${c}).w)`, t: T('float', 4) }; }
        case 'tex2Dgather': case 'tex2DgatherR': helpers.add('gather'); return { s: `x_gather(${smp()}, ${vf(1, 2)}, 0)`, t: T('float', 4) };
        case 'tex2DgatherG': helpers.add('gather'); return { s: `x_gather(${smp()}, ${vf(1, 2)}, 1)`, t: T('float', 4) };
        case 'tex2DgatherB': helpers.add('gather'); return { s: `x_gather(${smp()}, ${vf(1, 2)}, 2)`, t: T('float', 4) };
        case 'tex2DgatherA': helpers.add('gather'); return { s: `x_gather(${smp()}, ${vf(1, 2)}, 3)`, t: T('float', 4) };
        case 'lerp': return { s: `mix(${allAs(F)})`, t: F };
        case 'saturate': return { s: `clamp(${asT(A(0), F)}, 0.0, 1.0)`, t: F };
        case 'frac': return { s: `fract(${asT(A(0), F)})`, t: F };
        case 'rsqrt': return { s: `inversesqrt(${asT(A(0), F)})`, t: F };
        case 'rcp': return { s: `(1.0 / ${asT(A(0), F)})`, t: F };
        case 'atan2': return { s: `atan(${allAs(F)})`, t: F };
        case 'fmod': helpers.add('fmod'); return { s: `x_fmod(${allAs(F)})`, t: F };
        case 'ddx': case 'ddx_fine': case 'ddx_coarse': return { s: `dFdx(${asT(A(0), F)})`, t: F };
        case 'ddy': case 'ddy_fine': case 'ddy_coarse': return { s: `dFdy(${asT(A(0), F)})`, t: F };
        case 'log10': return { s: `(log2(${asT(A(0), F)}) * 0.30102999566)`, t: F };
        case 'mad': return { s: `(${asT(A(0), F)} * ${asT(A(1), F)} + ${asT(A(2), F)})`, t: F };
        case 'dot': { const t = widest([A(0).t, A(1).t]); const ft = T('float', t.n); return { s: isScalar(ft) ? `(${asT(A(0), ft)} * ${asT(A(1), ft)})` : `dot(${asT(A(0), ft)}, ${asT(A(1), ft)})`, t: FLOAT }; }
        case 'length': return { s: isScalar(A(0).t) ? `abs(${asT(A(0), FLOAT)})` : `length(${asT(A(0), T('float', A(0).t.n))})`, t: FLOAT };
        case 'distance': return { s: `distance(${allAs(F)})`, t: FLOAT };
        case 'cross': return { s: `cross(${allAs(T('float', 3))})`, t: T('float', 3) };
        case 'refract': return { s: `refract(${asT(A(0), F)}, ${asT(A(1), F)}, ${asT(A(2), FLOAT)})`, t: F };
        case 'faceforward': return { s: `faceforward(${allAs(F)})`, t: F };
        case 'any': return { s: isScalar(A(0).t) ? `(${conv(A(0).s, A(0).t, BOOL)})` : `any(${conv(A(0).s, A(0).t, T('bool', A(0).t.n))})`, t: BOOL };
        case 'all': return { s: isScalar(A(0).t) ? `(${conv(A(0).s, A(0).t, BOOL)})` : `all(${conv(A(0).s, A(0).t, T('bool', A(0).t.n))})`, t: BOOL };
        case 'isnan': return { s: `isnan(${asT(A(0), F)})`, t: T('bool', F.n) };
        case 'isinf': return { s: `isinf(${asT(A(0), F)})`, t: T('bool', F.n) };
        case 'isfinite': return { s: `!(isnan(${asT(A(0), F)}) || isinf(${asT(A(0), F)}))`, t: BOOL };
        case 'transpose': return { s: `transpose(${A(0).s})`, t: T(A(0).t.b, A(0).t.m, A(0).t.n) };
        case 'determinant': return { s: `determinant(${A(0).s})`, t: FLOAT };
        case 'mul': {
          const a = A(0), b = A(1);
          if (isScalar(a.t) || isScalar(b.t)) return { s: `(${a.s} * ${b.s})`, t: isScalar(a.t) ? b.t : a.t };
          if (isVec(a.t) && isVec(b.t)) { const ft = T('float', Math.min(a.t.n, b.t.n)); return { s: `dot(${asT(a, ft)}, ${asT(b, ft)})`, t: FLOAT }; }
          if (isVec(a.t)) return { s: `(${b.s} * ${asT(a, T('float', b.t.n))})`, t: T('float', b.t.m) };
          if (isVec(b.t)) return { s: `(${asT(b, T('float', a.t.m))} * ${a.s})`, t: T('float', a.t.n) };
          return { s: `(${b.s} * ${a.s})`, t: T('float', a.t.n, b.t.m) };
        }
        case 'asfloat': return { s: `uintBitsToFloat(${conv(A(0).s, A(0).t, T('uint', A(0).t.n))})`, t: T('float', A(0).t.n) };
        case 'asuint': return { s: A(0).t.b === 'float' ? `floatBitsToUint(${A(0).s})` : conv(A(0).s, A(0).t, T('uint', A(0).t.n)), t: T('uint', A(0).t.n) };
        case 'asint': return { s: A(0).t.b === 'float' ? `floatBitsToInt(${A(0).s})` : conv(A(0).s, A(0).t, T('int', A(0).t.n)), t: T('int', A(0).t.n) };
        case 'clip': helpers.add('clip'); return { s: `x_clip(${asT(A(0), F)})`, t: { v: 'void' } };
        case 'sincos': return { s: `(${A(1).s} = sin(${asT(A(0), F)}), ${A(2).s} = cos(${asT(A(0), F)}))`, t: { v: 'void' } };
        case 'modf': return { s: `modf(${asT(A(0), F)}, ${A(1).s})`, t: F };
        case 'ldexp': return { s: `(${asT(A(0), F)} * exp2(${asT(A(1), F)}))`, t: F };
        case 'countbits': return { s: `bitCount(${A(0).s})`, t: T('int', A(0).t.n) };
        case 'reversebits': return { s: `bitfieldReverse(${A(0).s})`, t: A(0).t };
        case 'firstbithigh': return { s: `findMSB(${A(0).s})`, t: T('int', A(0).t.n) };
        case 'firstbitlow': return { s: `findLSB(${A(0).s})`, t: T('int', A(0).t.n) };
        default: break;
      }
      const kind = INTR[n];
      if (!kind) fail(`"${n}(…)" isn't known`, e.line);
      if (kind === 'F') return { s: `${n}(${allAs(F)})`, t: F };
      // G: as the widest argument (ints stay ints: abs, min, max, clamp, sign)
      const r = { s: `${n}(${allAs(g)})`, t: n === 'sign' && g.b === 'float' ? g : g };
      return r;
    }
    const adapters = new Map();
    function adapter(f, odd) {
      const key = `${f.g}|${odd.map((t) => (t ? `${glsl(t)}${t.arr || ''}` : '')).join(',')}`;
      if (adapters.has(key)) return adapters.get(key);
      emitFunc(f);
      const a = { g: `${f.g}_0a${adapters.size}`, name: f.name, line: f.line };
      const decl = (t, nm) => (t.arr ? `${glsl(noArr(t))} ${nm}[${t.arr}]` : `${glsl(t)} ${nm}`);
      const ps = [], pre = [], post = [], args = [];
      f.params.forEach((p, i) => {
        const mod = p.out ? 'out ' : p.inout ? 'inout ' : '';
        if (odd[i]) {
          ps.push(`${mod}${decl(odd[i], `a${i}`)}`);
          pre.push(`${decl(p.t, `t${i}`)}${p.inout ? ` = ${conv(`a${i}`, odd[i], p.t)}` : ''};`);
          post.push(`a${i} = ${conv(`t${i}`, p.t, odd[i])};`);
          args.push(`t${i}`);
        } else { ps.push(`${mod}${decl(p.t, `a${i}`)}`); args.push(`a${i}`); }
      });
      const call = `${f.g}(${args.join(', ')})`;
      const body = f.ret.v ? `${pre.join(' ')} ${call}; ${post.join(' ')}` : `${pre.join(' ')} ${glsl(f.ret)} r = ${call}; ${post.join(' ')} return r;`;
      fnText.set(a, `${glsl(f.ret)} ${a.g}(${ps.join(', ')})\n{ ${body} }`);
      fnUses.set(a, { calls: new Set([f]), globals: new Set(), samplers: new Set(), helpers: new Set() });
      fnDepth.set(a, fnDepth.get(f));
      adapters.set(key, a);
      return a;
    }
    function pick(fs, as, line) {
      const ok = fs.filter((f) => f.params.length >= as.length && f.params.slice(as.length).every((p) => p.def));
      if (!ok.length) fail(`${fs[0].name} isn't called with that many arguments`, line);
      if (ok.length === 1) return ok[0];
      const score = (f) => as.reduce((s, a, i) => s + (same(a.t, f.params[i].t) ? 0 : a.t && f.params[i].t && a.t.n === f.params[i].t.n && a.t.m === f.params[i].t.m ? 1 : 4), 0);
      return ok.slice().sort((x, y) => score(x) - score(y))[0];
    }
    function initOf(init, t, cx) {
      if (init.k === 'list') {
        if (t.arr) { const one = noArr(t); return `${glsl(one)}[${t.arr}](${init.items.map((i) => initOf(i, one, cx)).join(', ')})`; }
        if (t.s) return `${t.s}(${init.items.map((i, k) => initOf(i, t.struct.fields[k].t, cx)).join(', ')})`;
        const flat = init.items.map((i) => ex(i, cx));
        return `${glsl(t)}(${flat.map((a) => (isScalar(a.t) ? asT(a, T(t.b)) : a.s)).join(', ')})`;
      }
      const r = ex(init, cx);
      if (t.s && r.lit != null) return zero(t);
      return asT(r, t);
    }
    function st(s, cx, ind) {
      const I = '  '.repeat(ind);
      switch (s.k) {
        case 'block': { cx.scopes.push(new Map()); const out = s.body.map((b) => st(b, cx, ind + 1)).join('\n'); cx.scopes.pop(); return `${I}{\n${out}\n${I}}`; }
        case 'empty': return `${I};`;
        case 'expr': return `${I}${ex(s.e, cx).s};`;
        case 'decl': return s.vars.map((v) => {
          const g = mangle(`${v.name}_${++cx.n}`);
          const type = v.t.arr ? `${glsl(noArr(v.t))} ${g}[${v.t.arr}]` : `${glsl(v.t)} ${g}`;
          const init = v.init ? ` = ${initOf(v.init, v.t, cx)}` : v.t.s || v.t.arr ? '' : '';
          cx.scopes[cx.scopes.length - 1].set(v.name, { t: v.t, g });
          return `${I}${type}${init};`;
        }).join('\n');
        case 'return': { if (!s.e) return `${I}return;`; const r = ex(s.e, cx); return `${I}return ${cx.ret.s && r.lit != null ? zero(cx.ret) : asT(r, cx.ret)};`; }
        case 'if': { const c = ex(s.c, cx); return `${I}if (${conv(c.s, c.t, BOOL)})\n${sub(s.a, cx, ind)}${s.b ? `\n${I}else\n${sub(s.b, cx, ind)}` : ''}`; }
        case 'for': {
          cx.scopes.push(new Map());
          const init = s.init ? (s.init.k === 'decl' ? st(s.init, cx, 0).trim().replace(/;$/, '') : ex(s.init.e, cx).s) : '';
          const c = s.c ? ex(s.c, cx) : null;
          const step = s.step ? ex(s.step, cx).s : '';
          const body = sub(s.body, cx, ind);
          cx.scopes.pop();
          return `${I}for (${init}; ${c ? conv(c.s, c.t, BOOL) : ''}; ${step})\n${body}`;
        }
        case 'while': { const c = ex(s.c, cx); return `${I}while (${conv(c.s, c.t, BOOL)})\n${sub(s.body, cx, ind)}`; }
        case 'do': { const body = sub(s.body, cx, ind); const c = ex(s.c, cx); return `${I}do\n${body}\n${I}while (${conv(c.s, c.t, BOOL)});`; }
        case 'break': case 'continue': case 'discard': return `${I}${s.k};`;
        case 'switch': {
          const e = ex(s.e, cx);
          const cases = s.cases.map((c) => `${c.labels.map((l) => (l ? `${I}  case ${ex(l, cx).s}:` : `${I}  default:`)).join('\n')}\n${c.body.map((b) => st(b, cx, ind + 2)).join('\n')}`).join('\n');
          return `${I}switch (${conv(e.s, e.t, e.t.b === 'uint' ? UINT : INT)}) {\n${cases}\n${I}}`;
        }
        default: fail(`"${s.k}" isn't understood`, s.line); return '';
      }
    }
    const sub = (s, cx, ind) => (s.k === 'block' ? st(s, cx, ind) : `${'  '.repeat(ind)}{\n${st(s, cx, ind + 1)}\n${'  '.repeat(ind)}}`);

    // Functions written once each, callees before callers (as GLSL needs); globals they use.
    const fnText = new Map(), fnUses = new Map(), fnDepth = new Map();
    function emitFunc(f, stack = []) {
      if (fnText.has(f)) return;
      if (stack.includes(f)) fail(`${f.name} calls itself, which GLSL can't do`, f.line);
      const cx = { scopes: [new Map()], ret: f.ret, n: 0, calls: new Set(), usedGlobals: new Set() };
      const outer = [usedSamplers, helpers];
      usedSamplers = new Set();
      helpers = new Set();
      const ps = f.params.map((p) => {
        const g = mangle(p.name);
        cx.scopes[0].set(p.name, { t: p.t, g });
        const ty = p.t.arr ? `${glsl(noArr(p.t))} ${g}[${p.t.arr}]` : `${glsl(p.t)} ${g}`;
        return `${p.out ? 'out ' : p.inout ? 'inout ' : ''}${ty}`;
      });
      const before = usesDepth;
      usesDepth = false;
      const body = st(f.body, cx, 0);
      for (const g of cx.calls) emitFunc(g, [...stack, f]);
      const depth = [...cx.calls].some((g) => fnDepth.get(g)) || usesDepth;
      fnDepth.set(f, depth);
      usesDepth = before;
      fnUses.set(f, { calls: cx.calls, globals: cx.usedGlobals, samplers: usedSamplers, helpers });
      [usedSamplers, helpers] = outer;
      fnText.set(f, `${glsl(f.ret)} ${f.g}(${ps.join(', ')})\n${body}`);
    }
    function forEntry(name, nsList = [], what = 'pixel shader') {
      const fs = resolveFunc(name, nsList);
      if (!fs) fail(`the ${what} "${name}" isn't in the effect`);
      const entry = fs.find((f) => f.params.every((p) => p.sem || (p.t.s && p.t.struct.fields.every((x) => x.sem)))) || fs[0];
      emitFunc(entry);
      // in order: everything an entry needs, callees first
      const order = [], seen = new Set(), globalsUsed = new Set(), samplersUsed = new Set(), helpersUsed = new Set();
      const visit = (f) => { if (seen.has(f)) return; seen.add(f); const u = fnUses.get(f); for (const g of u.calls) visit(g); for (const g of u.globals) globalsUsed.add(g); for (const x of u.samplers) samplersUsed.add(x); for (const x of u.helpers) helpersUsed.add(x); order.push(f); };
      visit(entry);
      // globals: in the file's order, with what their own values use
      const gcx = { scopes: [new Map()], n: 0, calls: new Set(), usedGlobals: new Set() };
      const gl = [];
      const want = new Set(globalsUsed);
      for (let k = 0; k < 4; k++) for (const g of prog.globals) if (want.has(g) && g.init) { const before = gcx.usedGlobals.size; initOf(g.init, g.t, gcx); for (const x of gcx.usedGlobals) want.add(x); if (gcx.usedGlobals.size === before) continue; }
      for (const g of prog.globals) {
        if (!want.has(g)) continue;
        const type = g.t.arr ? `${glsl(noArr(g.t))} ${mangle(g.name)}[${g.t.arr}]` : `${glsl(g.t)} ${mangle(g.name)}`;
        const init = g.init ? initOf(g.init, g.t, gcx) : '';
        gl.push(`${g.isConst && g.init ? 'const ' : ''}${type}${init ? ` = ${init}` : ''};`);
      }
      // (global values' own uses: samplers can't be there; helpers can)
      for (const x of helpers) helpersUsed.add(x);
      helpers.clear();
      return { entry, funcs: order.map((f) => fnText.get(f)), globals: gl, usesDepth: !!fnDepth.get(entry), samplers: samplersUsed, helpers: helpersUsed };
    }
    const structText = () => prog.structs.map((s) => `struct ${mangle(s.name)} {\n${s.fields.map((f) => `  ${f.t.arr ? `${glsl(noArr(f.t))} ${mangle(f.name)}[${f.t.arr}]` : `${glsl(f.t)} ${mangle(f.name)}`};`).join('\n')}\n};`);
    return { forEntry, structText, texOf, conv, zero };
  }

  const HELPERS = {
    fmod: `float x_fmod(float a, float b) { return a - b * trunc(a / b); }
vec2 x_fmod(vec2 a, vec2 b) { return a - b * trunc(a / b); }
vec3 x_fmod(vec3 a, vec3 b) { return a - b * trunc(a / b); }
vec4 x_fmod(vec4 a, vec4 b) { return a - b * trunc(a / b); }`,
    clip: `void x_clip(float x) { if (x < 0.0) discard; }
void x_clip(vec2 x) { if (any(lessThan(x, vec2(0.0)))) discard; }
void x_clip(vec3 x) { if (any(lessThan(x, vec3(0.0)))) discard; }
void x_clip(vec4 x) { if (any(lessThan(x, vec4(0.0)))) discard; }`,
    // (the 2×2 texels a bilinear sample at uv would use, one part of each, in Direct3D's order)
    gather: `vec4 x_gather(highp sampler2D s, vec2 uv, int c) {
  ivec2 sz = textureSize(s, 0), m = sz - 1;
  ivec2 i = ivec2(floor(uv * vec2(sz) - 0.5));
  return vec4(texelFetch(s, clamp(i + ivec2(0, 1), ivec2(0), m), 0)[c], texelFetch(s, clamp(i + ivec2(1, 1), ivec2(0), m), 0)[c],
              texelFetch(s, clamp(i + ivec2(1, 0), ivec2(0), m), 0)[c], texelFetch(s, clamp(i, ivec2(0), m), 0)[c]);
}`,
  };

  // ---------- The effect: techniques and their passes, textures, samplers, settings ----------
  const FORMATS = { R8: 'u8', RG8: 'u8', RGBA8: 'u8', RGB10A2: 'u8', R16: 'f16', R16F: 'f16', RG16: 'f16', RG16F: 'f16', RGBA16: 'f16', RGBA16F: 'f16', R32F: 'f32', RG32F: 'f32', RGBA32F: 'f32', R32I: 'f32', R32U: 'f32' };
  const ADDR = { CLAMP: 'clamp', WRAP: 'repeat', REPEAT: 'repeat', MIRROR: 'mirror', BORDER: 'clamp' };
  function compile(source, opts = {}) {
    const map = [];
    try { return build(source, opts, map); } catch (e) {
      // (a line of the preprocessed text → the file and line it came from)
      if (e instanceof FxError && e.at && !e.file && !e.located && map[e.at - 1]) { const [f, l] = map[e.at - 1]; throw new FxError(e.msg, l, f); }
      throw e;
    }
  }
  function build(source, { include, exists, width = 1920, height = 1080, defines = {} }, map) {
    const pre = preprocess(source, {
      include,
      exists,
      map,
      defines: {
        __RESHADE__: 60000, __RESHADE_PERFORMANCE_MODE__: 0, __RENDERER__: 0x10000, __VENDOR__: 0x10DE, __DEVICE__: 0, __APPLICATION__: 0,
        BUFFER_WIDTH: width, BUFFER_HEIGHT: height, BUFFER_RCP_WIDTH: `(1.0 / ${width})`, BUFFER_RCP_HEIGHT: `(1.0 / ${height})`,
        BUFFER_COLOR_BIT_DEPTH: 8, BUFFER_COLOR_SPACE: 1, ...defines,
      },
    });
    const prog = parse(tokenize(pre));
    if (!prog.techniques.length) fail(/\bComputeShader\b/.test(source) ? 'its techniques all use compute shaders, which aren\'t supported' : 'there\'s no technique in this file');
    const tr = translate(prog);
    const textures = prog.textures.map((t) => ({
      name: t.name, kind: t.sem === 'COLOR' ? 'color' : t.sem === 'DEPTH' ? 'depth' : t.ann.source ? 'file' : 'target',
      w: Math.max(1, Math.round(Number(t.st.Width) || 1)), h: Math.max(1, Math.round(Number(t.st.Height) || 1)),
      format: FORMATS[String(t.st.Format || 'RGBA8').toUpperCase()] || 'u8', mips: Math.max(1, Math.round(Number(t.st.MipLevels) || 1)), source: t.ann.source ? String(t.ann.source) : null,
    }));
    const samplers = prog.samplers.map((s) => {
      const tx = tr.texOf(s);
      if (!tx) fail(`the sampler ${s.name}'s texture "${s.st.Texture}" isn't in the effect`, s.line);
      const f = (k) => (String(s.st[k] || 'LINEAR').toUpperCase() === 'POINT' ? 'nearest' : 'linear');
      return { name: s.name, g: mangle(s.name), tex: tx.name, wrapS: ADDR[String(s.st.AddressU || 'CLAMP').toUpperCase()] || 'clamp', wrapT: ADDR[String(s.st.AddressV || 'CLAMP').toUpperCase()] || 'clamp', min: f('MinFilter'), mag: f('MagFilter'), mip: f('MipFilter'), srgb: !!s.st.SRGBTexture };
    });
    const uniforms = prog.uniforms.map((u) => {
      const a = u.ann, src = a.source ? String(a.source) : null;
      const n = u.t.n || 1;
      let init = u.init == null ? [0] : Array.isArray(u.init) ? u.init : [u.init];
      init = init.map((x) => (typeof x === 'boolean' ? (x ? 1 : 0) : Number(x) || 0));
      while (init.length < n * (u.t.arr || 1)) init.push(init[init.length - 1] ?? 0);
      const num = (x, d) => (Array.isArray(x) ? Number(x[0]) : Number.isFinite(Number(x)) ? Number(x) : d);
      const isF = u.t.b === 'float';
      return {
        name: u.name, g: mangle(u.name), type: u.t.b, n, arr: u.t.arr || 0, source: src, ann: a,
        ui: {
          label: String(a.ui_label || u.name.split('::').pop()), tip: String(a.ui_tooltip || ''), type: String(a.ui_type || (u.t.b === 'bool' ? 'checkbox' : 'drag')),
          min: num(a.ui_min, u.t.b === 'bool' ? 0 : 0), max: num(a.ui_max, u.t.b === 'bool' ? 1 : isF ? 1 : 10), step: num(a.ui_step, isF ? 0.001 : 1),
          items: a.ui_items != null ? String(a.ui_items).split('\0').filter((x, i, l) => x !== '' || i < l.length - 1) : null,
          category: String(a.ui_category || ''), hidden: !!a.hidden || !!u.t.arr, units: String(a.ui_units || ''),
        },
        value: init.slice(0, n * (u.t.arr || 1)), def: init.slice(0, n * (u.t.arr || 1)),
      };
    });
    const on = (v) => v === true || v === 1 || /^true$/i.test(String(v));
    const findTex = (name, nsList) => {
      const nm = String(name).replace(/^::/, '');
      for (let k = nsList.length; k >= 0; k--) { const q = [...nsList.slice(0, k), nm].join('::'); const t = textures.find((x) => x.name === q); if (t) return t; }
      return textures.find((t) => t.name.split('::').pop() === nm.split('::').pop()) || null;
    };
    const uniformDecls = uniforms.map((u) => `uniform ${glsl(T(u.type, u.n))} ${u.g}${u.arr ? `[${u.arr}]` : ''};`);
    const head = ['#version 300 es', 'precision highp float;', 'precision highp int;'];
    // what a vertex shader hands on: by its semantic (TEXCOORD0…; the position is gl_Position)
    // (an array takes that semantic and the ones after it: TEXCOORD1, TEXCOORD2…)
    const semKey = (sem, k = 0) => { const u = String(sem || '').toUpperCase(); if (/^(SV_)?POSITION0?$|^VPOS$/.test(u)) return 'POS'; const m = /^(.*?)(\d*)$/.exec(u); return `${m[1]}${Number(m[2] || 0) + k}`; };
    const declOf = (t, nm) => (t.arr ? `${glsl(noArr(t))} ${nm}[${t.arr}]` : `${glsl(t)} ${nm}`);
    const TOPO = { TRIANGLELIST: 'triangles', TRIANGLESTRIP: 'strip', POINTLIST: 'points', LINELIST: 'lines', LINESTRIP: 'linestrip' };
    const techniques = prog.techniques.map((tq) => {
      const passes = tq.passes.map((ps) => {
        const st = ps.st;
        const where = `technique ${tq.name}, pass ${ps.name}`;
        if (st.ComputeShader) fail(`${where}: compute passes aren't supported`, ps.line);
        // render targets: RenderTarget (= RenderTarget0) … RenderTarget7
        const targets = [];
        for (let i = 0; i < 8; i++) {
          const nm = i === 0 ? (st.RenderTarget0 || st.RenderTarget) : st[`RenderTarget${i}`];
          if (!nm) continue;
          const rt = findTex(nm, tq.ns);
          if (!rt) fail(`${where}: its render target "${nm}" isn't in the effect`, ps.line);
          if (rt.kind !== 'target') fail(`${where}: "${nm}" can't be drawn into`, ps.line);
          targets[i] = rt.name;
        }
        const topo = TOPO[String(st.PrimitiveTopology || 'TRIANGLELIST').toUpperCase()];
        if (!topo) fail(`${where}: drawing "${st.PrimitiveTopology}" isn't supported`, ps.line);
        const count = Math.max(1, Math.round(Number(st.VertexCount) || 3));
        // the vertex shader: its outputs become what the pixel shader reads
        const vsName = String(st.VertexShader || 'PostProcessVS').replace(/^::/, '');
        const V = tr.forEntry(vsName, tq.ns, 'vertex shader');
        const vary = new Map(); // key → { t, from }
        const vsPre = [], vsArgs = [], vsAfter = [];
        let hasPos = false;
        const vsOut = (key, t, v, sem) => {
          if (t.arr) { for (let k = 0; k < t.arr; k++) vsOut(semKey(sem, k), noArr(t), `${v}[${k}]`); return; }
          if (key === 'POS') { hasPos = true; vsAfter.push(`gl_Position = ${tr.conv(v, t, T('float', 4))};`); return; }
          if (key === 'PSIZE0') { vsAfter.push(`gl_PointSize = ${tr.conv(v, t, FLOAT)};`); return; }
          if (!t.b || t.arr || t.m > 1) return;
          const vt = t.b === 'bool' ? T('int', t.n) : t;
          vary.set(key, { t: vt });
          vsAfter.push(`v_${key} = ${tr.conv(v, t, vt)};`);
        };
        V.entry.params.forEach((p, i) => {
          if (p.out || p.inout) {
            vsPre.push(`${declOf(p.t, `o${i}`)}${p.t.s ? ` = ${tr.zero(p.t)}` : ''};`);
            vsArgs.push(`o${i}`);
            if (p.t.s) for (const f of p.t.struct.fields) vsOut(semKey(f.sem), f.t, `o${i}.${mangle(f.name)}`, f.sem);
            else vsOut(semKey(p.sem), p.t, `o${i}`, p.sem);
            return;
          }
          const sem = String(p.sem || '').toUpperCase();
          if (/^SV_VERTEXID$|^VERTEXID$/.test(sem)) { vsArgs.push(tr.conv('gl_VertexID', INT, p.t)); return; }
          if (/^SV_INSTANCEID$/.test(sem)) { vsArgs.push(tr.conv('gl_InstanceID', INT, p.t)); return; }
          vsArgs.push(tr.zero(p.t));
        });
        let vsCall = `${V.entry.g}(${vsArgs.join(', ')})`;
        if (V.entry.ret.s) { vsPre.push(`${V.entry.ret.s} r = ${vsCall};`); vsCall = ''; for (const f of V.entry.ret.struct.fields) vsOut(semKey(f.sem), f.t, `r.${mangle(f.name)}`, f.sem); }
        else if (!V.entry.ret.v) { vsPre.push(`${glsl(V.entry.ret)} r = ${vsCall};`); vsCall = ''; vsOut(semKey(V.entry.sem || 'SV_POSITION'), V.entry.ret, 'r'); }
        if (!hasPos) fail(`${where}: the vertex shader ${vsName} gives no position`, ps.line);
        const flat = (t) => (t.b === 'float' ? '' : 'flat ');
        const vs = [
          ...head,
          ...samplers.filter((x) => V.samplers.has(x.name)).map((x) => `uniform highp sampler2D ${x.g};`),
          ...uniformDecls,
          ...[...vary].map(([k, v]) => `${flat(v.t)}out ${glsl(v.t)} v_${k};`),
          ...tr.structText(),
          ...[...V.helpers].filter((x) => x !== 'clip').map((x) => HELPERS[x]),
          ...V.globals,
          ...V.funcs,
          // (ReShade's clip space has y up and z from 0; the pictures here are held top row first)
          `void main() { gl_PointSize = 1.0; ${vsPre.join(' ')} ${vsCall ? `${vsCall};` : ''} ${vsAfter.join(' ')} gl_Position.y = -gl_Position.y; }`,
        ].join('\n');

        // the pixel shader
        const psName = String(st.PixelShader || '').replace(/^::/, '');
        if (!psName) fail(`${where}: no pixel shader`, ps.line);
        const P = tr.forEntry(psName, tq.ns);
        const pre2 = [], callArgs = [], after = [], outs = new Set();
        const outOf = (v, t) => (t.n === 4 ? tr.conv(v, t, T('float', 4)) : t.n === 3 ? `vec4(${tr.conv(v, t, T('float', 3))}, 1.0)` : t.n === 2 ? `vec4(${tr.conv(v, t, T('float', 2))}, 0.0, 1.0)` : `vec4(vec3(${tr.conv(v, t, FLOAT)}), 1.0)`);
        const target = (sem) => { const m = /^(?:SV_TARGET|COLOR)(\d?)$/.exec(String(sem || '').toUpperCase()); return m ? Number(m[1] || 0) : -1; };
        const psOut = (sem, t, v) => { const k = target(sem); if (k < 0) { if (/^SV_DEPTH$|^DEPTH0?$/i.test(String(sem))) return; fail(`${where}: the pixel shader's output "${sem}" isn't supported`, ps.line); } outs.add(k); after.push(`fragColor${k} = ${outOf(v, t)};`); };
        const inOf = (sem, t) => {
          if (t.arr) return `${glsl(noArr(t))}[${t.arr}](${Array.from({ length: t.arr }, (_, k) => inOf(semKey(sem, k), noArr(t))).join(', ')})`;
          const key = semKey(sem);
          if (key === 'POS') return tr.conv('vec4(gl_FragCoord.xy, gl_FragCoord.z, 1.0)', T('float', 4), t);
          const v = vary.get(key);
          if (v && t.b) return tr.conv(`v_${key}`, v.t, t);
          return tr.zero(t);
        };
        P.entry.params.forEach((p, i) => {
          if (p.out || p.inout) {
            pre2.push(`${declOf(p.t, `o${i}`)}${p.t.s ? ` = ${tr.zero(p.t)}` : ''};`);
            callArgs.push(`o${i}`);
            if (p.t.s) for (const f of p.t.struct.fields) psOut(f.sem, f.t, `o${i}.${mangle(f.name)}`);
            else psOut(p.sem, p.t, `o${i}`);
            return;
          }
          if (p.t.s) { callArgs.push(`${p.t.s}(${p.t.struct.fields.map((f) => inOf(f.sem, f.t)).join(', ')})`); return; }
          callArgs.push(inOf(p.sem, p.t));
        });
        let call = `${P.entry.g}(${callArgs.join(', ')})`;
        if (P.entry.ret.s) { pre2.push(`${P.entry.ret.s} r = ${call};`); call = ''; for (const f of P.entry.ret.struct.fields) psOut(f.sem, f.t, `r.${mangle(f.name)}`); }
        else if (!P.entry.ret.v) { pre2.push(`${glsl(P.entry.ret)} r = ${call};`); call = ''; psOut(P.entry.sem || 'SV_TARGET', P.entry.ret, 'r'); }
        if (!outs.size) fail(`${where}: the pixel shader gives no colour`, ps.line);
        const used = samplers.filter((x) => P.samplers.has(x.name) || V.samplers.has(x.name));
        const fs = [
          ...head,
          ...samplers.filter((x) => P.samplers.has(x.name)).map((x) => `uniform highp sampler2D ${x.g};`),
          ...uniformDecls,
          ...[...vary].map(([k, v]) => `${flat(v.t)}in ${glsl(v.t)} v_${k};`),
          ...[...outs].sort().map((k) => `layout(location = ${k}) out vec4 fragColor${k};`),
          ...tr.structText(),
          ...[...P.helpers].map((x) => HELPERS[x]),
          ...P.globals,
          ...P.funcs,
          `void main() { ${pre2.join(' ')} ${call ? `${call};` : ''} ${after.join(' ')} }`,
        ].join('\n');
        const blend = on(st.BlendEnable) || on(st.BlendEnable0) ? { op: String(st.BlendOp || st.BlendOp0 || 'ADD').toUpperCase(), src: String(st.SrcBlend || st.SrcBlend0 || 'ONE').toUpperCase(), dst: String(st.DestBlend || st.DestBlend0 || 'ZERO').toUpperCase(), opA: String(st.BlendOpAlpha || st.BlendOpAlpha0 || 'ADD').toUpperCase(), srcA: String(st.SrcBlendAlpha || st.SrcBlendAlpha0 || 'ONE').toUpperCase(), dstA: String(st.DestBlendAlpha || st.DestBlendAlpha0 || 'ZERO').toUpperCase() } : null;
        const mask = st.RenderTargetWriteMask ?? st.ColorWriteMask ?? st.RenderTargetWriteMask0 ?? st.ColorWriteMask0;
        const full = vsName === 'PostProcessVS' && V.entry.ns.length === 0 && topo === 'triangles' && count === 3;
        return {
          name: ps.name, vs, fs, target: targets[0] || null, targets: targets.length ? Array.from({ length: targets.length }, (_, k) => targets[k] || null) : [], outs: [...outs],
          topology: topo, count, full, mask: mask == null || !Number.isFinite(Number(mask)) ? 15 : Number(mask) & 15,
          samplers: used.map((x) => x.name), blend, clear: on(st.ClearRenderTargets), usesDepth: P.usesDepth || V.usesDepth, mips: st.GenerateMipMaps !== false && st.GenerateMipMaps !== 'false',
        };
      });
      return { name: tq.name, label: String(tq.ann.ui_label || tq.name), tip: String(tq.ann.ui_tooltip || ''), enabled: tq.ann.enabled === true, hidden: !!tq.ann.hidden, passes, usesDepth: passes.some((p) => p.usesDepth) };
    });
    return { techniques, textures, samplers, uniforms, animated: uniforms.some((u) => u.source && /timer|framecount|frametime|random|pingpong/.test(u.source)) };
  }

  const api = { preprocess, tokenize, parse, compile, FxError, mangle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ReshadeFxCore = api;
})(typeof window !== 'undefined' ? window : null);
