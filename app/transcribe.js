// 2.6: what's said in each clip for "Make a voice pack", written down on this PC, so nobody has to
// type it and the GPU doesn't have to.
//
// Three recognizers, tried in turn (a crash or a hang in one can't stop anything: each runs as a
// program of its own with a time limit; after the last, the studio's GPU does it):
//   whispercpp  whisper.cpp (Windows): Whisper as a program of its own, no speech engine of ours
//               involved (its program about 8 MB from GitHub, the model from Hugging Face)
//   whisper     Whisper through the live voices' speech engine (sherpa-onnx), `--transcribe`
//   checker     the line checker's recognizer, the same way: no punctuation
// The size (More > Writing down voice pack clips) is the same for both Whispers.
'use strict';
const fs = require('fs');
const path = require('path');
const { ensureModel, whisperSize, WHISPER } = require('./download');
const { decode, decodeAny } = require('./cliptest');

// linear resample to 16 kHz, the recognizers' rate (clips are short: plenty good for words)
function to16k(x, rate) {
  if (rate === 16000) return x;
  const n = Math.floor((x.length * 16000) / rate), out = new Float32Array(n), k = rate / 16000;
  for (let i = 0; i < n; i++) { const p = i * k, j = Math.floor(p), f = p - j; out[i] = (x[j] || 0) * (1 - f) + (x[j + 1] || 0) * f; }
  return out;
}

// the checker's recognizer writes "a bicycle kick you don't see that very often": a capital and a
// full stop at least
function tidy(text, engine) {
  // (Whisper's own notes on what it heard: [BLANK_AUDIO], (music), [applause])
  let t = String(text || '').replace(/\[[^\]]*\]|\((?:music|applause|laughter|silence|blank[^)]*|inaudible|cheering|crowd[^)]*)\)/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (engine === 'checker') {
    t = t.toLowerCase().replace(/\bi\b/g, 'I').replace(/\bi'(m|ll|ve|d)\b/g, "I'$1");
    t = t[0].toUpperCase() + t.slice(1);
    if (!/[.!?]$/.test(t)) t += '.';
  }
  return t;
}

function recognizer(engine, dir, sherpa, size = 'small.en') {
  const threads = Math.max(1, Math.min(4, require('os').cpus().length - 1));
  if (engine === 'checker') {
    return new sherpa.OfflineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: { nemoCtc: { model: path.join(dir, 'model.int8.onnx') }, tokens: path.join(dir, 'tokens.txt'), numThreads: threads, provider: 'cpu', debug: 0 },
    });
  }
  return new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      whisper: { encoder: path.join(dir, `${size}-encoder.int8.onnx`), decoder: path.join(dir, `${size}-decoder.int8.onnx`), language: 'en', task: 'transcribe', tailPaddings: -1 },
      tokens: path.join(dir, `${size}-tokens.txt`), numThreads: threads, provider: 'cpu', debug: 0,
    },
  });
}

// { hype: 'text', ... } for the moods given; a clip it can't read is left out. In this process:
// use transcribeApart from anything that mustn't stop.
async function transcribeClips(clips, { modelRoot, log = () => {}, onProgress, sherpa, url, engine = 'whisper', size } = {}) {
  // (ffmpeg for M4A and the like: already fetched by writeDownClips, so no download here)
  size = whisperSize(size);
  const dir = await ensureModel({ which: engine === 'checker' ? 'checker' : `whisper-${size}`, modelRoot, requireFrom: require, log, onProgress, url });
  log(`Studio: loading ${engine === 'checker' ? "the line checker's recognizer" : `Whisper ${WHISPER[size].label}`} (${dir})...`);
  sherpa = sherpa || require('sherpa-onnx-node');
  const t0 = Date.now();
  const rec = recognizer(engine, dir, sherpa, size);
  log(`Studio: loaded (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  const out = {};
  for (const [mood, file] of Object.entries(clips)) {
    log(`Studio: reading the ${mood} clip (${path.basename(file)})...`);
    const a = await decodeAny(file, { modelRoot, log, onProgress }).catch((e) => { log(`Studio: couldn't read the ${mood} clip: ${e.message}`); return null; });
    if (!a) continue;
    // (the studio uses the first 15 s of a clip, and Whisper hears at most 30 s at a time)
    const x = to16k(a.x, a.rate).subarray(0, Math.round(16000 * 15.5));
    log(`Studio: listening to the ${mood} clip (${(x.length / 16000).toFixed(1)} s)...`);
    const st = rec.createStream();
    st.acceptWaveform({ samples: x, sampleRate: 16000 });
    rec.decode(st);
    const text = tidy(rec.getResult(st).text, engine);
    if (text) out[mood] = text;
    log(`Studio: ${mood} clip: "${text}"`);
  }
  return out;
}

// a 16 kHz mono 16-bit WAV, what whisper.cpp reads
function wav16(x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  return b;
}
// Windows' "a DLL it needs is missing" (the Visual C++ runtime): said plainly
const MISSING_DLL = 3221225781; // 0xC0000135
const exitText = (code, sig) => (sig ? sig : code === MISSING_DLL ? 'it needs the Microsoft Visual C++ Redistributable (x64), from microsoft.com: install it and try again' : code === 3221225477 ? 'it crashed (access violation)' : `exit code ${code}`);

// whisper.cpp: each clip written as a WAV and run through whisper-cli, with a time limit
async function whisperCpp(clips, { modelRoot, dataDir, size, ms = 150000, stop = () => false, log = () => {}, onProgress }) {
  const d = require('./download');
  const { exe, model } = await d.ensureWhisperCpp({ modelRoot, size, log, onProgress });
  const work = path.join(dataDir || require('os').tmpdir(), 'studio');
  fs.mkdirSync(work, { recursive: true });
  const threads = Math.max(2, Math.min(8, require('os').cpus().length - 2));
  const out = {};
  for (const [mood, file] of Object.entries(clips)) {
    const a = await decodeAny(file, { modelRoot, log, onProgress }).catch((e) => { log(`Studio: couldn't read the ${mood} clip: ${e.message}`); return null; });
    if (!a) continue;
    const base = path.join(work, `heard-${process.pid}-${mood}`);
    fs.writeFileSync(base + '.wav', wav16(to16k(a.x, a.rate).subarray(0, Math.round(16000 * 15.5))));
    log(`Studio: whisper.cpp listening to the ${mood} clip...`);
    const t0 = Date.now();
    const res = await new Promise((resolve) => {
      let err = '';
      const child = require('child_process').spawn(exe, ['-m', model, '-f', base + '.wav', '-l', 'en', '-t', String(threads), '-bs', '5', '-nt', '-np', '-otxt', '-of', base], { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      child.stderr.on('data', (c) => { err = (err + c).slice(-1500); });
      const timer = setTimeout(() => { try { child.kill(); } catch (e) {} resolve({ error: `it took over ${Math.round(ms / 1000)} s` }); }, ms);
      const watch = setInterval(() => { if (stop()) { try { child.kill(); } catch (e) {} resolve({ cancel: true }); } }, 1000);
      child.on('error', (e) => { clearTimeout(timer); clearInterval(watch); resolve({ error: e.message }); });
      child.on('exit', (code, sig) => { clearTimeout(timer); clearInterval(watch); resolve(code === 0 ? {} : { error: exitText(code, sig), err }); });
    });
    let text = '';
    try { text = fs.readFileSync(base + '.txt', 'utf8'); } catch (e) {}
    for (const f of [base + '.wav', base + '.txt']) { try { fs.rmSync(f, { force: true }); } catch (e) {} }
    if (res.cancel) { const e = new Error('Cancelled.'); e.cancel = true; throw e; }
    if (res.error) {
      if (res.err) log(`Studio: whisper.cpp said: ${res.err.trim().split(/\r?\n/).slice(-4).join(' | ')}`);
      throw new Error(res.error);
    }
    text = tidy(text, 'whisper');
    if (text) out[mood] = text;
    log(`Studio: ${mood} clip (whisper.cpp, ${((Date.now() - t0) / 1000).toFixed(1)} s): "${text}"`);
  }
  return out;
}

// in a process of its own (this program, `--transcribe`), with a time limit; `stop()` true ends it
function transcribeApart(clips, { modelRoot, dataDir, engine = 'whisper', size, ms = 120000, work, stop = () => false, log = () => {} }) {
  work = work || path.join(dataDir || require('os').tmpdir(), 'studio');
  fs.mkdirSync(work, { recursive: true });
  const tag = `${process.pid}-${Date.now()}`;
  const inF = path.join(work, `listen-${tag}.json`), outF = path.join(work, `heard-${tag}.json`);
  fs.writeFileSync(inF, JSON.stringify({ clips, modelRoot, engine, size }));
  const exe = process.execPath;
  const args = [...(/node(\.exe)?$/i.test(path.basename(exe)) ? [process.argv[1]] : []), '--transcribe', inF, outF, ...(dataDir ? ['--data', dataDir] : [])];
  return new Promise((resolve, reject) => {
    let done = false;
    const end = (fn, v) => {
      if (done) return; done = true;
      clearTimeout(timer); clearInterval(watch);
      for (const f of [inF, outF]) { try { fs.rmSync(f, { force: true }); } catch (e) {} }
      fn(v);
    };
    let child;
    let err = '';
    try { child = require('child_process').spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { end(reject, e); return; }
    // (what it printed, for the log when it crashes: the speech engine prints its own errors)
    const keep = (c) => { err = (err + c).slice(-1500); };
    child.stdout.on('data', keep); child.stderr.on('data', keep);
    const timer = setTimeout(() => { try { child.kill(); } catch (e) {} end(reject, new Error(`it took over ${Math.round(ms / 1000)} s`)); }, ms);
    const watch = setInterval(() => {
      if (!stop()) return;
      try { child.kill(); } catch (e) {}
      const e = new Error('Cancelled.'); e.cancel = true; end(reject, e);
    }, 1000);
    child.on('error', (e) => end(reject, e));
    child.on('exit', (code, sig) => {
      let got = null;
      try { got = JSON.parse(fs.readFileSync(outF, 'utf8')); } catch (e) {}
      if (got) end(resolve, got);
      else {
        const said = err.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter((l) => l && !/Downloading:/.test(l)).slice(-4).join(' | ');
        if (said) log(`Studio: it printed: ${said}`);
        end(reject, new Error(`it stopped: ${exitText(code, sig)}`));
      }
    });
  });
}

// Whisper, then the line checker's recognizer: whatever each got, the other fills in
const ENGINE_NAME = { whispercpp: 'whisper.cpp', whisper: 'Whisper (speech engine)', checker: "the line checker's recognizer" };
// whisper.cpp (Windows), then the line checker's recognizer, then Whisper through the speech engine
// if it's already downloaded: whatever each got, the next fills in. `onProgress` for downloads.
async function writeDownClips(clips, { modelRoot, dataDir, size, log = () => {}, stop, onProgress, whisperMs = size === 'medium.en' ? 300000 : 150000, checkerMs = 90000 }) {
  const d = require('./download');
  const out = {};
  const left = () => Object.fromEntries(Object.entries(clips).filter(([m]) => !out[m]));
  // a clip the casters can't read themselves (M4A, FLAC, OGG...): ffmpeg first, once, here
  for (const f of Object.values(clips)) {
    let own = null;
    try { own = await decode(f); } catch (e) { own = 'bad'; }
    if (own === null) { try { await d.ensureFfmpeg({ modelRoot, log, onProgress }); } catch (e) { log(`Studio: couldn't get ffmpeg to read ${path.basename(f)} (${e.message})`); } break; }
  }
  const sherpaWhisper = d.modelReady(path.join(modelRoot, d.MODELS[`whisper-${d.whisperSize(size)}`].name), d.MODELS[`whisper-${d.whisperSize(size)}`].needed);
  const cpp = (process.env.RLCC_WHISPER_ENGINE || (process.platform === 'win32' ? 'whispercpp' : 'whisper')) === 'whispercpp';
  const order = cpp ? ['whispercpp', 'checker', ...(sherpaWhisper ? ['whisper'] : [])] : ['whisper', 'checker'];
  for (const engine of order) {
    if (!Object.keys(left()).length) break;
    if (process.env.RLCC_TRANSCRIBE_SKIP && process.env.RLCC_TRANSCRIBE_SKIP.split(',').includes(engine)) continue; // (tests)
    try {
      if (engine === 'whispercpp') Object.assign(out, await whisperCpp(left(), { modelRoot, dataDir, size, ms: whisperMs, stop, log, onProgress }));
      else Object.assign(out, await transcribeApart(left(), { modelRoot, dataDir, engine, size, ms: engine === 'checker' ? checkerMs : whisperMs, stop, log }));
    } catch (e) {
      if (e.cancel) throw e;
      log(`Studio: writing down the clips with ${ENGINE_NAME[engine]} didn't work (${e.message})`);
    }
  }
  return out;
}

module.exports = { transcribeClips, transcribeApart, writeDownClips, whisperCpp, to16k, tidy, wav16, ENGINE_NAME };
