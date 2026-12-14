// ReShade .fx effects (src/reshade-fx-core.js): the preprocessor, and effects in ReShade's style turned
// into GLSL with HLSL's quiet conversions written out. (That the GLSL compiles is checked in a browser:
// see the Video section's notes; here, what it says.)
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/reshade-fx-core.js');

test('preprocessor: defines with arguments, #if with defined() and sums, #include, #error', () => {
  const src = '#define A 2\n#define SQ(x) ((x) * (x))\n#if A > 1 && defined(A) && !defined(B)\nfloat v = SQ(A + 1);\n#elif 1\nwrong\n#else\nwrong\n#endif\n#include "Mine.fxh"\n';
  const out = C.preprocess(src, { include: (n) => (n === 'Mine.fxh' ? '#pragma once\nfloat w = A;' : null) });
  assert.match(out, /float v = \(\(2 \+ 1\) \* \(2 \+ 1\)\);/);
  assert.match(out, /float w = 2;/);
  assert.doesNotMatch(out, /wrong/);
  assert.throws(() => C.preprocess('#error nope'), /nope/);
  assert.throws(() => C.preprocess('#include "Missing.fxh"'), /isn't beside the effect/);
  assert.match(C.preprocess('#include "ReShade.fxh"\n'), /namespace ReShade/);
});

const fx = (body, w = 1280, h = 720) => C.compile(`#include "ReShade.fxh"\n${body}`, { width: w, height: h });
const glslOf = (r, t = 0, p = 0) => r.techniques[t].passes[p].fs;

test('an effect: its settings, its pass, HLSL turned into GLSL', () => {
  const r = fx(`uniform float Strength < ui_type = "slider"; ui_min = 0.0; ui_max = 2.0; ui_label = "How much"; > = 0.5;
uniform int Mode < ui_type = "combo"; ui_items = "One\\0Two\\0"; > = 1;
uniform float3 Tint < ui_type = "color"; > = float3(1, 0.5, 0);
float4 PS(float4 vpos : SV_Position, float2 uv : TEXCOORD) : SV_Target {
  float3 c = tex2D(ReShade::BackBuffer, uv).rgb;
  float l = dot(c, 1.0 / 3);
  float3 g = l;
  c = lerp(l, c, 1 + Strength);
  c = saturate(c * Tint) + frac(l).xxx * 0;
  return float4(c, 1);
}
technique T < ui_label = "My effect"; > { pass { VertexShader = PostProcessVS; PixelShader = PS; } }`);
  assert.strictEqual(r.techniques[0].label, 'My effect');
  const u = Object.fromEntries(r.uniforms.map((x) => [x.name, x]));
  assert.deepStrictEqual([u.Strength.ui.label, u.Strength.ui.max, u.Strength.value], ['How much', 2, [0.5]]);
  assert.deepStrictEqual(u.Mode.ui.items, ['One', 'Two']);
  assert.deepStrictEqual(u.Tint.value, [1, 0.5, 0]);
  const g = glslOf(r);
  assert.match(g, /^#version 300 es/);
  assert.match(g, /uniform highp sampler2D xReShade_1BackBuffer;/);
  assert.match(g, /dot\(xc_\d+, vec3\(\(1\.0 \/ 3\.0\)\)\)/); // (an int made a float; a number made a vector)
  assert.match(g, /vec3 xg_\d+ = vec3\(xl_\d+\);/);
  assert.match(g, /mix\(vec3\(xl_\d+\), xc_\d+, vec3\(\(1\.0 \+ xStrength\)\)\)/);
  assert.match(g, /clamp\(/);
  assert.match(g, /fract\(xl_\d+\)\)/);
  assert.match(g, /vec4 r = xPS\(vec4\(gl_FragCoord\.xy.*fragColor0 = r;/);
  // (ReShade's full-screen triangle, its y turned over: pictures are held top row first)
  assert.match(r.techniques[0].passes[0].vs, /xPostProcessVS\(uint\(gl_VertexID\), o1, o2\);.*v_TEXCOORD0 = o2;.*gl_Position\.y = -gl_Position\.y;/);
  assert.deepStrictEqual([r.techniques[0].passes[0].count, r.techniques[0].passes[0].full], [3, true]);
});

test('render targets, samplers, struct, arrays, loops, matrices, out parameters, discard', () => {
  const r = fx(`texture Half { Width = BUFFER_WIDTH / 2; Height = BUFFER_HEIGHT >> 1; Format = RGBA16F; };
sampler sHalf { Texture = Half; AddressU = WRAP; MinFilter = POINT; };
static const float W[3] = { 0.5, 0.3, 0.2 };
struct Acc { float3 s; float w; };
float4 Down(float4 p : SV_Position, float2 uv : TEXCOORD) : SV_Target { return tex2D(ReShade::BackBuffer, uv); }
void Up(float4 p : SV_Position, float2 uv : TEXCOORD, out float4 o : SV_Target0) {
  Acc a = (Acc)0;
  [unroll] for (int i = 0; i < 3; i++) { a.s += tex2Dlod(sHalf, float4(uv, 0, 0)).rgb * W[i]; a.w += W[i]; }
  float3x3 m = float3x3(1, 0, 0, 0, 1, 0, 0, 0, 1);
  if (p.x < 10) clip(-1);
  o = float4(mul(m, a.s / a.w), 1);
}
technique Two { pass { VertexShader = PostProcessVS; PixelShader = Down; RenderTarget = Half; } pass { VertexShader = PostProcessVS; PixelShader = Up; } }`, 1000, 500);
  const t = r.textures.find((x) => x.name === 'Half');
  assert.deepStrictEqual([t.w, t.h, t.format, t.kind], [500, 250, 'f16', 'target']);
  assert.deepStrictEqual(r.samplers.find((s) => s.name === 'sHalf').wrapS, 'repeat');
  const [a, b] = r.techniques[0].passes;
  assert.strictEqual(a.target, 'Half');
  assert.strictEqual(b.target, null);
  assert.match(b.fs, /struct xAcc \{/);
  assert.match(b.fs, /xAcc xa_\d+ = xAcc\(vec3\(0\), 0\.0\);/);
  assert.match(b.fs, /const float xW\[3\] = float\[3\]\(0\.5, 0\.3, 0\.2\);/);
  assert.match(b.fs, /textureLod\(xsHalf,/);
  assert.match(b.fs, /\(\(xa_\d+\.xs \/ xa_\d+\.xw\) \* xm_\d+\)/); // mul(m, v) → v * m (held transposed)
  assert.match(b.fs, /x_clip\(-1\.0\)/);
  assert.match(b.fs, /vec4 o\d; xUp\(.*o\d\); fragColor0 = o\d;/);
});

test('what can\'t be run says so', () => {
  assert.throws(() => fx('texture T { };\nstorage2D S { Texture = T; };\ntechnique X { pass { PixelShader = PS; } }'), /compute shaders/);
  assert.throws(() => fx('float4 PS(float4 p : SV_Position) : SV_Target { return nothing; }\ntechnique X { pass { VertexShader = PostProcessVS; PixelShader = PS; } }'), /"nothing" isn't known/);
  assert.throws(() => fx('float4 PS() : SV_Target { return 0; }'), /no technique/);
  const d = fx('float4 PS(float4 p : SV_Position, float2 uv : TEXCOORD) : SV_Target { return ReShade::GetLinearizedDepth(uv); }\ntechnique X { pass { VertexShader = PostProcessVS; PixelShader = PS; } }');
  assert.strictEqual(d.techniques[0].usesDepth, true);
});

test('timer and frame count settings are marked as moving by themselves', () => {
  const r = fx('uniform float Timer < source = "timer"; >;\nfloat4 PS(float4 p : SV_Position, float2 uv : TEXCOORD) : SV_Target { return frac(Timer); }\ntechnique X { pass { VertexShader = PostProcessVS; PixelShader = PS; } }');
  assert.strictEqual(r.animated, true);
  assert.strictEqual(r.uniforms[0].source, 'timer');
});

test('works where eval and Function() are blocked (the app\'s security rules)', () => {
  const real = global.Function;
  global.Function = () => { throw new EvalError('blocked'); };
  try {
    const r = fx(`#if BUFFER_WIDTH > 1000 && (2 + 3) * 2 == 10
uniform float2 W < ui_type = "drag"; ui_min = 0.0; ui_max = (BUFFER_WIDTH * 0.5); ui_step = 1.0; > = float2(0.0, 0.0);
#endif
texture T { Width = BUFFER_WIDTH >> 1; Height = BUFFER_HEIGHT / 2; };
float4 PS(float4 p : SV_Position, float2 uv : TEXCOORD) : SV_Target { return W.x; }
technique X { pass { VertexShader = PostProcessVS; PixelShader = PS; } }`);
    assert.strictEqual(r.uniforms[0].ui.max, 640);
    assert.deepStrictEqual([r.textures.find((t) => t.name === 'T').w, r.textures.find((t) => t.name === 'T').h], [640, 360]);
  } finally { global.Function = real; }
});

test('its own vertex shaders, several render targets, arrays handed on by semantic', () => {
  const r = fx(`texture A { Width = 64; Height = 64; Format = RGBA16F; };
texture B { Width = 64; Height = 64; };
void VS(in uint id : SV_VertexID, out float4 pos : SV_Position, out float2 uv : TEXCOORD0, out float4 offs[2] : TEXCOORD1) {
  PostProcessVS(id, pos, uv);
  offs[0] = uv.xyxy + float4(-1, 0, 1, 0) * BUFFER_RCP_WIDTH;
  offs[1] = uv.xyxy + float4(0, -1, 0, 1) * BUFFER_RCP_HEIGHT;
}
struct Out { float4 a : SV_Target0; float4 b : SV_Target1; };
Out PS(float4 p : SV_Position, float2 uv : TEXCOORD0, float4 offs[2] : TEXCOORD1) {
  Out o;
  o.a = tex2D(ReShade::BackBuffer, offs[0].xy);
  o.b = tex2D(ReShade::BackBuffer, offs[1].zw);
  return o;
}
float4 Show(float4 p : SV_Position, float2 uv : TEXCOORD) : SV_Target { return 1; }
technique T { pass { VertexShader = VS; PixelShader = PS; RenderTarget0 = A; RenderTarget1 = B; }
  pass { VertexShader = PostProcessVS; PixelShader = Show; PrimitiveTopology = POINTLIST; VertexCount = 10; } }`);
  const [a, b] = r.techniques[0].passes;
  assert.deepStrictEqual(a.targets, ['A', 'B']);
  assert.match(a.vs, /out vec4 v_TEXCOORD1;\nout vec4 v_TEXCOORD2;/);
  assert.match(a.vs, /vec4 o3\[2\];.*v_TEXCOORD1 = o3\[0\]; v_TEXCOORD2 = o3\[1\];/);
  assert.match(a.fs, /xPS\(.*vec4\[2\]\(v_TEXCOORD1, v_TEXCOORD2\)\).*fragColor0 = r\.xa; fragColor1 = r\.xb;/);
  assert.match(a.fs, /layout\(location = 1\) out vec4 fragColor1;/);
  assert.deepStrictEqual([b.topology, b.count, b.full], ['points', 10, false]);
});

test('what effects in the wild do: macros over several lines, #if exists, worked-out sizes, the comma operator', () => {
  const inc = { 'Common.fxh': '#pragma once\n#define HELP(text) uniform int _Help < ui_type = "radio"; ui_text = text; >;\nstatic const int2 Small = 128;\n' };
  const src = `#include "ReShade.fxh"
#include "Common.fxh"
HELP(
  "Say (hello), "
  "it's fine.")
#if exists "Common.fxh" && !exists "Missing.txt"
#define GOOD 1
#endif
static const int N = 3 * 2;
static const float K[N] = { 1, 2, 3, 4, 5, 6 };
texture T { Width = Small.x; Height = int2(BUFFER_WIDTH, BUFFER_HEIGHT).y / 4; };
sampler sT { Texture = T; };
float4 PS(float4 p : SV_Position, float2 uv : TEXCOORD) : SV_Target {
  float3 luma = (0.3, 0.3, 0.3);
  return tex2D(sT, uv.st).r * K[GOOD] + luma.x;
}
technique X { pass { VertexShader = PostProcessVS; PixelShader = PS; } }`;
  const r = C.compile(src, { include: (n) => inc[n] ?? null, width: 1280, height: 720 });
  assert.strictEqual(r.uniforms.find((u) => u.name === '_Help').ann.ui_text, 'Say (hello), it\'s fine.');
  const t = r.textures.find((x) => x.name === 'T');
  assert.deepStrictEqual([t.w, t.h], [128, 180]);
  const fs = glslOf(r);
  assert.match(fs, /const float xK\[6\]/);
  assert.match(fs, /xK\[1\]/);
  assert.match(fs, /vec3 xluma_\d+ = vec3\(\(0\.3, 0\.3, 0\.3\)\);/);
  // a mistake in an included file says where it is
  assert.throws(() => C.compile('#include "ReShade.fxh"\n#include "Bad.fxh"\nfloat4 PS(float4 p : SV_Position) : SV_Target { return f(); }\ntechnique X { pass { VertexShader = PostProcessVS; PixelShader = PS; } }', { include: () => '\n\nfloat f() { return nope; }\n' }), /Bad\.fxh line 3: "nope" isn't known/);
  assert.throws(() => C.compile('#include "ReShade.fxh"\n\nfloat4 PS(float4 p : SV_Position) : SV_Target { return nope; }\ntechnique X { pass { VertexShader = PostProcessVS; PixelShader = PS; } }'), /^Error: line 3: "nope" isn't known|line 3: "nope"/);
});
