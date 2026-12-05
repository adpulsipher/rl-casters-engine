'use strict';
// 2.6.2: where each word of a line ends, so a line that's cut stops at the end of a word (a
// caster breaking off), never halfway through one. The line's text says how its time is shared
// out: each word takes time by its syllables, and a comma or a full stop adds a breath. Each
// estimate is then pulled to the quietest moment near it in the audio: between two words the
// voice dips. With no audio to read, the estimates from the text are used as they are.

const fs = require('fs');

// the loudness of a WAV in 10 ms steps: { e: Float64Array, thr } (null: not a WAV we can read)
const energyCache = new Map();
function energyOf(file) {
  if (!file) return null;
  if (energyCache.has(file)) return energyCache.get(file);
  let out = null;
  try {
    const b = fs.readFileSync(file);
    let at = 12, sr = 24000, ch = 1, data = -1, len = 0;
    while (at + 8 <= b.length) {
      const id = b.toString('ascii', at, at + 4), n = b.readUInt32LE(at + 4);
      if (id === 'fmt ') { ch = b.readUInt16LE(at + 10) || 1; sr = b.readUInt32LE(at + 12) || 24000; }
      else if (id === 'data') { data = at + 8; len = Math.min(n, b.length - data); break; }
      at += 8 + n + (n & 1);
    }
    if (data >= 0) {
      const frame = Math.max(1, Math.round(sr * 0.01)) * ch;
      const frames = Math.floor(len / 2 / frame);
      const e = new Float64Array(frames);
      for (let f = 0; f < frames; f++) {
        let s = 0;
        for (let k = 0; k < frame; k++) { const v = b.readInt16LE(data + (f * frame + k) * 2) / 32768; s += v * v; }
        e[f] = Math.sqrt(s / frame);
      }
      const sorted = Array.from(e).sort((x, y) => x - y);
      const thr = Math.max(0.006, (sorted[Math.floor(frames * 0.8)] || 0) * 0.12);
      out = { e, thr };
    }
  } catch (err) { out = null; }
  energyCache.set(file, out);
  if (energyCache.size > 400) energyCache.delete(energyCache.keys().next().value);
  return out;
}

// syllables in a word, near enough: groups of vowels, a silent e at the end not counted
function syllables(w) {
  const s = w.toLowerCase().replace(/[^a-z]/g, '');
  if (!s) return /\d/.test(w) ? Math.max(1, String(w).replace(/\D/g, '').length) : 0;
  let n = (s.match(/[aeiouy]+/g) || []).length;
  if (n > 1 && /[^aeiouy]e$/.test(s) && !/[^aeiouy]le$/.test(s)) n--;
  return Math.max(1, n);
}

// how long a word takes, in syllables, and the breath after it
function shares(text) {
  const words = String(text || '').trim().split(/\s+/).filter((w) => /[a-z0-9]/i.test(w));
  return words.map((w) => ({ w, syl: syllables(w), rest: /[.!?]["')]*$/.test(w) ? 2 : /[,;:]["')]*$/.test(w) ? 1.2 : /[-–—]$/.test(w) ? 0.8 : 0 }));
}

// ms from the start of the line at which each word ends (the last one only when the audio shows it)
const endsCache = new Map();
function wordEnds(file, text, ms) {
  const key = `${file}|${text}|${ms}`;
  if (endsCache.has(key)) return endsCache.get(key);
  const W = shares(text);
  const out = [];
  if (W.length >= 2) {
    const E = energyOf(file);
    let a = 0, z = ms || 0;
    if (E) {
      // the speech itself: the first and last frames above the quiet level
      const { e, thr } = E;
      let i = 0, j = e.length - 1;
      while (i < e.length && e[i] < thr) i++;
      while (j > i && e[j] < thr) j--;
      a = i * 10; z = (j + 1) * 10;
      if (!ms) ms = e.length * 10;
    }
    const units = W.reduce((s, x, k) => s + x.syl + (k < W.length - 1 ? x.rest : 0), 0) || 1;
    const per = Math.max(1, z - a) / units;
    let u = 0;
    for (let k = 0; k < W.length - 1; k++) {
      u += W[k].syl;
      let t = a + u * per; // where this word should end
      const pause = W[k].rest * per;
      u += W[k].rest;
      if (E) t = snap(E, t, pause, per);
      else t += Math.min(pause, 60); // (no audio: a little into the breath, if there is one)
      out.push(Math.round(t));
    }
    // (and the end of the last word: the line may trail off in quiet after it)
    if (E) out.push(z + 20);
  }
  // (always forwards, and not inside the last 80 ms)
  const clean = [];
  for (const t of out) if ((!clean.length || t > clean[clean.length - 1] + 40) && (!ms || t < ms - 80)) clean.push(t);
  endsCache.set(key, clean);
  if (endsCache.size > 2000) endsCache.delete(endsCache.keys().next().value);
  return clean;
}

// the quietest moment near the estimate (a run of quiet first: a real gap between words), a
// little way into it so the last sound of the word is kept
function snap({ e, thr }, t, pause, per) {
  const reach = Math.max(80, Math.min(200, per * 0.6 + pause * 0.5));
  const lo = Math.max(1, Math.floor((t - reach) / 10)), hi = Math.min(e.length - 2, Math.ceil((t + reach + pause) / 10));
  if (hi <= lo) return t;
  // a gap (three quiet frames in a row) in reach: its start
  let best = null;
  for (let f = lo; f <= hi - 2; f++) {
    if (e[f] < thr && e[f + 1] < thr && e[f + 2] < thr) {
      const d = Math.abs(f * 10 - t);
      if (!best || d < best.d) best = { f, d };
      while (f <= hi && e[f] < thr) f++;
    }
  }
  if (best) return best.f * 10 + 20;
  // otherwise the deepest dip, the nearer the better
  let pick = null;
  for (let f = lo; f <= hi; f++) {
    const v = (e[f - 1] + 2 * e[f] + e[f + 1]) / 4;
    const score = v * (1 + Math.abs(f * 10 - t) / (reach * 2));
    if (!pick || score < pick.score) pick = { f, score };
  }
  return pick.f * 10 + 10;
}

// no word ends soon enough: the quietest moment in the next `within` ms (the end of a syllable
// at least), as ms from the start of the line; null with no audio to read
function dipAfter(file, pos, within = 250) {
  const E = energyOf(file);
  if (!E) return null;
  const { e } = E;
  const lo = Math.max(1, Math.ceil((pos + 20) / 10)), hi = Math.min(e.length - 2, Math.floor((pos + within) / 10));
  let pick = null;
  for (let f = lo; f <= hi; f++) { const v = (e[f - 1] + 2 * e[f] + e[f + 1]) / 4; if (!pick || v < pick.v) pick = { f, v }; }
  return pick ? pick.f * 10 + 10 : null;
}

module.exports = { wordEnds, dipAfter, energyOf, syllables, shares };
