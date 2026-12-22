// The Video player's picture adjustments and effects, drawn with WebGL over the video.
// The video's frame goes in as a texture; the adjustments (brightness, contrast, saturation, gamma,
// hue, warmth, sharpness) and any effects loaded from ReShade .fx files (src/reshade-fx.js turns them
// into passes) run over it, and the result is shown on a canvas in the video's place. With nothing
// changed the canvas is put away and the video shows as it is (no cost at all).
(() => {
  'use strict';

  const VS = `#version 300 es
in vec2 aPos;
uniform float uFlip;
out vec2 texcoord;
// (pictures are held top row first, as effects expect; turned over only on the way to the screen)
void main() { texcoord = aPos * 0.5 + 0.5; if (uFlip > 0.5) texcoord.y = 1.0 - texcoord.y; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  // The adjustments, in one pass. Brightness and contrast as a photo editor does them, gamma on the
  // result, saturation and hue around the picture's own grey, warmth along blue–orange; sharpness: the
  // picture minus a soft copy of itself (an unsharp mask over the 4 pixels around).
  const ADJUST = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform vec2 px;
uniform float brightness, contrast, saturation, gammaV, hue, warmth, sharpness;
in vec2 texcoord;
out vec4 color;
vec3 hueShift(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}
void main() {
  vec3 c = texture(src, texcoord).rgb;
  if (sharpness > 0.0) {
    vec3 blur = (texture(src, texcoord + vec2(px.x, 0.0)).rgb + texture(src, texcoord - vec2(px.x, 0.0)).rgb +
                 texture(src, texcoord + vec2(0.0, px.y)).rgb + texture(src, texcoord - vec2(0.0, px.y)).rgb) * 0.25;
    c += (c - blur) * sharpness * 1.5;
  }
  c += brightness;
  c = (c - 0.5) * contrast + 0.5;
  c = clamp(c, 0.0, 1.0);
  c = pow(c, vec3(1.0 / gammaV));
  if (hue != 0.0) c = hueShift(c, radians(hue));
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(grey), c, saturation);
  c += warmth * vec3(0.10, 0.02, -0.10);
  color = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
  const COPY = `#version 300 es
precision highp float;
uniform sampler2D src;
in vec2 texcoord;
out vec4 color;
void main() { color = texture(src, texcoord); }`;

  const ADJUST0 = { brightness: 0, contrast: 1, saturation: 1, gamma: 1, hue: 0, warmth: 0, sharpness: 0 };

  function create(video, canvas, opts = {}) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    const onError = opts.onError || (() => {});
    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(log || 'The shader didn\'t compile'); }
      return s;
    }
    const vs = compile(gl.VERTEX_SHADER, VS);
    // (a program: this vertex shader, or one of the effect's own (vsSrc))
    function program(fs, vsSrc) {
      const p = gl.createProgram();
      const v = vsSrc ? compile(gl.VERTEX_SHADER, vsSrc) : vs;
      const f = compile(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(p, v);
      gl.attachShader(p, f);
      gl.bindAttribLocation(p, 0, 'aPos');
      gl.linkProgram(p);
      gl.deleteShader(f);
      if (vsSrc) gl.deleteShader(v);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error(log || 'The shader didn\'t link'); }
      const loc = new Map();
      return { p, at: (n) => { if (!loc.has(n)) loc.set(n, gl.getUniformLocation(p, n)); return loc.get(n); } };
    }
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const adjustP = program(ADJUST), copyP = program(COPY);

    function tex(w, h, fmt) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      const f = fmt === 'float' ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
      if (w) gl.texImage2D(gl.TEXTURE_2D, 0, f[0], w, h, 0, f[1], f[2], null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    const target = (w, h, fmt) => { const t = tex(w, h, fmt); const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, fb, w, h }; };
    const videoTex = tex(0, 0);
    let ping = null, pong = null, size = [0, 0];
    let adjust = { ...ADJUST0 }, effects = [], frame = 0, t0 = performance.now(), last = performance.now(), vfc = 0, raf = 0, dead = false;

    const isPlain = () => Object.keys(ADJUST0).every((k) => adjust[k] === ADJUST0[k]);
    const active = () => !isPlain() || effects.some((e) => e.on);

    function resize() {
      const w = Math.max(2, Math.round(canvas.clientWidth * devicePixelRatio)), h = Math.max(2, Math.round(canvas.clientHeight * devicePixelRatio));
      if (w === size[0] && h === size[1]) return;
      size = [w, h];
      canvas.width = w;
      canvas.height = h;
      for (const t of [ping, pong]) if (t) { gl.deleteTexture(t.t); gl.deleteFramebuffer(t.fb); }
      ping = target(w, h);
      pong = target(w, h);
      for (const e of effects) if (e.resize) e.resize(gl, w, h, target);
    }
    // (effects' own programs: the same vertex shader; compiled here, so they share the GL context)
    function draw(prog, src, out, set) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fb : null);
      gl.viewport(0, 0, out ? out.w : size[0], out ? out.h : size[1]);
      gl.useProgram(prog.p);
      gl.disable(gl.BLEND);
      gl.uniform1f(prog.at('uFlip'), out ? 0 : 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src);
      gl.uniform1i(prog.at('src'), 0);
      if (set) set(prog);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    function render() {
      if (dead || !active() || !video.videoWidth) return;
      resize();
      try {
        gl.bindTexture(gl.TEXTURE_2D, videoTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      } catch (e) { onError(e); return; }
      const now = performance.now();
      const clock = { timer: now - t0, frametime: now - last, framecount: frame++ };
      last = now;
      // the video frame → adjustments (at the canvas's size) → each effect's passes → the canvas
      let a = ping, b = pong;
      const live = effects.filter((e) => e.on && e.ready !== false);
      draw(adjustP, videoTex, live.length ? a : null, (p) => {
        gl.uniform2f(p.at('px'), 1 / video.videoWidth, 1 / video.videoHeight);
        gl.uniform1f(p.at('brightness'), adjust.brightness);
        gl.uniform1f(p.at('contrast'), adjust.contrast);
        gl.uniform1f(p.at('saturation'), adjust.saturation);
        gl.uniform1f(p.at('gammaV'), adjust.gamma);
        gl.uniform1f(p.at('hue'), adjust.hue);
        gl.uniform1f(p.at('warmth'), adjust.warmth);
        gl.uniform1f(p.at('sharpness'), adjust.sharpness);
      });
      if (!live.length) return;
      for (const e of live) {
        try { e.run(gl, { src: a.t, out: b, size, clock, draw, copy: (from, to) => draw(copyP, from, to) }); [a, b] = [b, a]; } catch (err) { e.on = false; onError(err, e); }
      }
      draw(copyP, a.t, null);
    }
    // Drawn with each new frame of the video (and once more when something changes while it's paused).
    function loop() {
      if (dead) return;
      if (video.requestVideoFrameCallback) vfc = video.requestVideoFrameCallback(() => { render(); loop(); });
      else raf = requestAnimationFrame(() => { render(); loop(); });
    }
    loop();
    // (effects that move by themselves — a timer — keep drawing while paused)
    const idle = setInterval(() => { if (active() && (video.paused || video.readyState < 3) && effects.some((e) => e.on && e.animated)) render(); }, 1000 / 30);
    return {
      gl,
      target,
      program,
      setAdjust(p) { adjust = { ...ADJUST0, ...p }; render(); },
      setEffects(list) { effects = list; for (const e of effects) if (e.attach) e.attach(this); for (const e of effects) if (e.resize && size[0]) e.resize(gl, size[0], size[1], target); render(); },
      size: () => size.slice(),
      active,
      render,
      destroy() {
        dead = true;
        clearInterval(idle);
        if (vfc && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(vfc);
        cancelAnimationFrame(raf);
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      },
    };
  }
  window.VideoFx = { create, ADJUST0 };
})();
