// Word-by-word karaoke for the lyrics (the Lyrics panel, player-mode.js; full-screen lyrics,
// lyrics-full.js). A line: { t, text, words?: [{ t, text }], end? } (library.js parseLrc).
// Lines timed word by word (enhanced LRC: from your .lrc files or tags, or LRCLIB when it has them) fill
// each word as it's sung. Others are worked out: the line's words fill at a singing pace (about 11
// letters a second, at least 1.5 s a line), ending by the next line, so a line followed by a long
// instrumental gap doesn't crawl across it.
(() => {
  const PACE = 0.09; // seconds a letter, worked out
  const letters = (s) => String(s || '').replace(/\s+/g, '').length;

  // The line's text as word spans (.w), the spaces between kept: built in the document `doc`.
  function span(doc, line) {
    const sp = doc.createElement('span');
    const parts = line && Array.isArray(line.words) && line.words.length
      // (a word's time may cover part of a word, "beau|ti|ful": a space only where the text has one)
      ? line.words.flatMap((w) => { const tx = String(w.text); const out = tx.trim() ? [tx.trim()] : []; if (/\s$/.test(tx)) out.push(' '); return out; })
      : String((line && line.text) || '').split(/(\s+)/).filter(Boolean);
    for (const part of parts) {
      if (/^\s+$/.test(part)) { sp.append(part); continue; }
      const w = doc.createElement('span');
      w.className = 'w';
      w.textContent = part;
      sp.append(w);
    }
    return sp;
  }

  // How far the line is sung at time t (0–1 of its letters). next: the next line's time (or NaN).
  function progress(line, t, next) {
    if (!line || !Number.isFinite(t)) return 0;
    const t0 = Number(line.t);
    const gap = Number.isFinite(next) && next > t0 ? next - t0 : Infinity;
    const ws = Array.isArray(line.words) ? line.words.filter((w) => String(w.text).trim()) : [];
    if (ws.length) {
      const lens = ws.map((w) => letters(w.text));
      const total = lens.reduce((a, b) => a + b, 0) || 1;
      let done = 0;
      for (let i = 0; i < ws.length; i++) {
        const a = Number(ws[i].t);
        if (t < a) return done / total;
        const b = i + 1 < ws.length ? Number(ws[i + 1].t)
          : Number.isFinite(line.end) ? Number(line.end) : Math.min(a + lens[i] * PACE + 0.4, t0 + gap);
        if (t < b) return (done + lens[i] * Math.max(0, Math.min(1, (t - a) / Math.max(0.05, b - a)))) / total;
        done += lens[i];
      }
      return 1;
    }
    const n = letters(line.text);
    const dur = Math.max(0.2, Math.min(gap - 0.1, Math.max(1.5, n * PACE + 0.4)));
    return Math.max(0, Math.min(1, (t - t0) / dur));
  }

  // Fills el's words up to k (0–1 of its letters): words before lit (.f), the one being sung part-lit
  // (.p, --w), the rest dim. k < 0: back to plain.
  function fill(el, k) {
    const words = el.querySelectorAll('.w');
    if (k < 0) { for (const w of words) { w.classList.remove('f', 'p'); w.style.removeProperty('--w'); } el._k = null; return; }
    const total = [...words].reduce((n, w) => n + letters(w.textContent), 0) || 1;
    const upto = k * total, key = Math.round(upto * 4);
    if (el._k === key) return;
    el._k = key;
    let at = 0;
    for (const w of words) {
      const len = letters(w.textContent) || 1, a = at, b = at + len;
      at = b;
      const full = upto >= b, part = !full && upto > a;
      w.classList.toggle('f', full);
      w.classList.toggle('p', part);
      if (part) w.style.setProperty('--w', `${(((upto - a) / len) * 100).toFixed(1)}%`); else w.style.removeProperty('--w');
    }
  }

  window.LyricsKaraoke = { span, progress, fill };
})();
