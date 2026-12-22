// Audio Tools → Change pitch and tempo: the ffmpeg filter for a file's export. Pitch in semitones
// (cents as fractions) and tempo as a factor, each on its own: with Rubber Band when ffmpeg has it (the
// best quality), else by resampling for the pitch and atempo (WSOLA) for the rest of the tempo. record:
// like a record (pitch and tempo together, from the pitch).
'use strict';

const ratioOf = (semis) => 2 ** (Number(semis || 0) / 12);
// atempo takes 0.5..2 per pass (older ffmpeg): a factor outside that as several passes.
function atempoChain(f) {
  const out = [];
  let x = f;
  while (x > 2 + 1e-9) { out.push(2); x /= 2; }
  while (x < 0.5 - 1e-9) { out.push(0.5); x /= 0.5; }
  if (Math.abs(x - 1) > 1e-6 || !out.length) out.push(x);
  return out.map((v) => `atempo=${+v.toFixed(6)}`);
}
/** → the -af filter string, or '' when nothing changes. */
function filter({ semis = 0, tempo = 1, record = false, sr = 44100, rubberband = false } = {}) {
  const r = ratioOf(semis), t = record ? r : Math.max(0.25, Math.min(4, Number(tempo) || 1));
  const pitchOn = Math.abs(r - 1) > 1e-6, tempoOn = Math.abs(t - 1) > 1e-6;
  if (!pitchOn && !tempoOn) return '';
  if (record || (pitchOn && Math.abs(t - r) < 1e-6)) return `asetrate=${Math.round(sr * r)},aresample=${sr}`;
  if (rubberband) return `rubberband=tempo=${+t.toFixed(6)}:pitch=${+r.toFixed(6)}:pitchq=quality`;
  if (!pitchOn) return atempoChain(t).join(',');
  // Resampled to the new pitch (which also changes the tempo by r), then atempo for the rest.
  const rest = t / r;
  return [`asetrate=${Math.round(sr * r)}`, `aresample=${sr}`, ...(Math.abs(rest - 1) > 1e-6 ? atempoChain(rest) : [])].join(',');
}
// "Song (+2 st, 110 %)": what changed, for the file's name.
function label({ semis = 0, tempo = 1, record = false } = {}) {
  const parts = [];
  const s = Math.round(Number(semis || 0) * 100) / 100;
  if (s) parts.push(`${s > 0 ? '+' : '−'}${Math.abs(s)} st`);
  const t = record ? ratioOf(semis) : Number(tempo) || 1;
  if (Math.abs(t - 1) > 1e-6 && !record) parts.push(`${Math.round(t * 1000) / 10} %`);
  if (record && s) parts.push('speed');
  return parts.join(', ');
}

module.exports = { ratioOf, atempoChain, filter, label };
