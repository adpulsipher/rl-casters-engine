// 2.6: what's said in each clip for "Make a voice pack", written down on this PC with Whisper
// (small.en, through the same speech engine as the live voices), so nobody has to type it and the
// GPU doesn't have to. The model is downloaded the first time (about 636 MB, kept for next time).
'use strict';
const path = require('path');
const { ensureModel } = require('./download');
const { decode } = require('./cliptest');

// linear resample to 16 kHz, Whisper's rate (clips are short: plenty good for words)
function to16k(x, rate) {
  if (rate === 16000) return x;
  const n = Math.floor((x.length * 16000) / rate), out = new Float32Array(n), k = rate / 16000;
  for (let i = 0; i < n; i++) { const p = i * k, j = Math.floor(p), f = p - j; out[i] = (x[j] || 0) * (1 - f) + (x[j + 1] || 0) * f; }
  return out;
}

// { hype: 'text', ... } for the moods given; a clip it can't read is left out
async function transcribeClips(clips, { modelRoot, log = () => {}, onProgress, sherpa, url } = {}) {
  const dir = await ensureModel({ which: 'whisper', modelRoot, requireFrom: require, log, onProgress, url });
  sherpa = sherpa || require('sherpa-onnx-node');
  const rec = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      whisper: { encoder: path.join(dir, 'small.en-encoder.int8.onnx'), decoder: path.join(dir, 'small.en-decoder.int8.onnx'), language: 'en', task: 'transcribe', tailPaddings: -1 },
      tokens: path.join(dir, 'small.en-tokens.txt'), numThreads: Math.max(1, Math.min(8, require('os').cpus().length - 1)), provider: 'cpu', debug: 0,
    },
  });
  const out = {};
  for (const [mood, file] of Object.entries(clips)) {
    const a = await decode(file).catch(() => null);
    if (!a) { log(`Studio: couldn't read the ${mood} clip to write it down`); continue; }
    // (Whisper hears 30 seconds at a time: a clip is at most that)
    const x = to16k(a.x, a.rate).subarray(0, 16000 * 29.5);
    const st = rec.createStream();
    st.acceptWaveform({ samples: x, sampleRate: 16000 });
    rec.decode(st);
    const text = String(rec.getResult(st).text || '').replace(/\s+/g, ' ').trim();
    if (text) out[mood] = text;
    log(`Studio: ${mood} clip: "${text}"`);
  }
  return out;
}

module.exports = { transcribeClips, to16k };
