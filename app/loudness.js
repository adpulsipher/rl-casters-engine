// 2.5: every caster line at the same loudness. Packs are recorded at different levels (and so
// are the lines inside one), so each line is measured as it's played: the level of its speech
// (20 ms windows, the silences left out), and the gain that brings that to TARGET. A line is
// never pushed past PEAK. Mood still sets the level on top (MOOD_GAIN in speaker.js), so a hype
// line from one pack sits with a hype line from any other.
const fs = require('fs');

const TARGET_DB = -19;   // speech level of a line, in dB of full scale (where the live voices sit)
const PEAK = 0.93;       // the loudest sample a line may reach after the gain
const MIN_GAIN = 0.25, MAX_GAIN = 4;
const cache = new Map();

// a 16-bit PCM WAV's samples (mono, or the first channel), or null
function samplesOf(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') return null;
  let o = 12, ch = 1, rate = 24000, bits = 16, data = null;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); rate = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22); }
    if (id === 'data') { data = b.subarray(o + 8, Math.min(b.length, o + 8 + n)); break; }
    o += 8 + n + (n & 1);
  }
  if (!data || bits !== 16) return null;
  const n = Math.floor(data.length / (2 * ch)), x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = data.readInt16LE(i * 2 * ch) / 32768;
  return { x, rate };
}

// the speech level (dB) and peak of a line
function measure(file) {
  const s = samplesOf(file);
  if (!s || !s.x.length) return null;
  const { x, rate } = s, w = Math.max(1, Math.round(rate * 0.02));
  const frames = [];
  let peak = 0;
  for (let i = 0; i + w <= x.length; i += w) {
    let e = 0;
    for (let k = i; k < i + w; k++) { e += x[k] * x[k]; const a = Math.abs(x[k]); if (a > peak) peak = a; }
    frames.push(e / w);
  }
  if (!frames.length) return null;
  // speech: the windows within 30 dB of the loudest, and not near silence
  const top = Math.max(...frames), gate = Math.max(top / 1000, 1e-6);
  const loud = frames.filter((e) => e >= gate);
  const mean = loud.reduce((a, e) => a + e, 0) / loud.length;
  return { db: 10 * Math.log10(mean || 1e-12), peak };
}

// the gain for a line (1 when it can't be measured)
function levelGain(file) {
  if (!file) return 1;
  if (cache.has(file)) return cache.get(file);
  let g = 1;
  try {
    const m = measure(file);
    if (m) {
      g = Math.pow(10, (TARGET_DB - m.db) / 20);
      if (m.peak > 0) g = Math.min(g, PEAK / m.peak);
      g = Math.max(MIN_GAIN, Math.min(MAX_GAIN, g));
    }
  } catch (e) {}
  if (cache.size > 20000) cache.clear();
  cache.set(file, g);
  return g;
}

module.exports = { levelGain, measure, TARGET_DB };
