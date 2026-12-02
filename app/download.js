'use strict';
// First-run downloads: the Pocket TTS voice model and the small speech recognizer that checks each line
// (and, in French, the Piper French voices).

const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const BASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';
// Kyutai Pocket TTS (CC-BY-4.0 weights) and a small English speech recognizer used to check each line
const MODELS = {
  voice: {
    name: 'sherpa-onnx-pocket-tts-int8-2026-01-26', url: `${BASE}/tts-models/sherpa-onnx-pocket-tts-int8-2026-01-26.tar.bz2`, mb: 98,
    keep: /^[^/]+\/(lm_flow\.int8\.onnx|lm_main\.int8\.onnx|encoder\.onnx|decoder\.int8\.onnx|text_conditioner\.onnx|vocab\.json|token_scores\.json|LICENSE|README\.md)$/,
    needed: ['lm_flow.int8.onnx', 'lm_main.int8.onnx', 'encoder.onnx', 'decoder.int8.onnx', 'text_conditioner.onnx', 'vocab.json', 'token_scores.json'],
    label: 'the voice model',
  },
  // 2.4: French live voices, Piper "upmc" (Jessica and Pierre), CC BY-SA 4.0 (only the French and English pronunciation data is kept: French spelling sends some words to English)
  voice_fr: {
    name: 'vits-piper-fr_FR-upmc-medium', url: `${BASE}/tts-models/vits-piper-fr_FR-upmc-medium.tar.bz2`, mb: 92,
    keep: /^[^/]+\/(fr_FR-upmc-medium\.onnx|tokens\.txt|MODEL_CARD|espeak-ng-data\/(?:fr_dict|en_dict|phontab|phonindex|phondata|phondata-manifest|intonations|(?:lang|voices)\/.+))$/,
    needed: ['fr_FR-upmc-medium.onnx', 'tokens.txt', 'espeak-ng-data/fr_dict', 'espeak-ng-data/en_dict', 'espeak-ng-data/phontab', 'espeak-ng-data/phondata'],
    label: 'the French voices',
  },
  checker: {
    name: 'sherpa-onnx-nemo-ctc-en-conformer-small', url: `${BASE}/asr-models/sherpa-onnx-nemo-ctc-en-conformer-small.tar.bz2`, mb: 76,
    keep: /^[^/]+\/(model\.int8\.onnx|tokens\.txt|README\.md)$/,
    needed: ['model.int8.onnx', 'tokens.txt'],
    label: 'the line checker',
  },
};

function modelReady(dir, needed) {
  return fs.existsSync(path.join(dir, '.complete')) && needed.every((f) => fs.existsSync(path.join(dir, f)));
}

async function downloadFile(url, dest, log, onProgress) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`download failed (HTTP ${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const tmp = dest + '.part';
  const out = fs.createWriteStream(tmp);
  let got = 0, lastPct = -1, lastT = 0;
  const t0 = Date.now();
  await new Promise((resolve, reject) => {
    const body = Readable.fromWeb(res.body);
    body.on('data', (c) => {
      got += c.length;
      const pct = total ? Math.floor((got / total) * 100) : -1;
      if (pct !== lastPct && Date.now() - lastT > 400) {
        lastPct = pct; lastT = Date.now();
        const mbps = got / 1e6 / Math.max(0.1, (Date.now() - t0) / 1000);
        if (onProgress) onProgress(got, total);
        process.stdout.write(`\r  Downloading: ${total ? pct + '%' : (got / 1e6).toFixed(0) + ' MB'}  (${(got / 1e6).toFixed(0)}/${(total / 1e6).toFixed(0)} MB, ${mbps.toFixed(1)} MB/s)   `);
      }
    });
    body.on('error', reject);
    out.on('error', reject);
    out.on('finish', resolve);
    body.pipe(out);
  });
  process.stdout.write('\n');
  if (total && got !== total) throw new Error('download was cut short');
  fs.renameSync(tmp, dest);
}

async function extract(archive, destDir, keep, requireFrom, log) {
  const bz2 = requireFrom('unbzip2-stream');
  const tar = requireFrom('tar-stream');
  log('  Unpacking...');
  fs.mkdirSync(destDir, { recursive: true });
  await new Promise((resolve, reject) => {
    const ex = tar.extract();
    ex.on('entry', (h, stream, next) => {
      const name = h.name.replace(/^\.\//, '');
      if (h.type === 'file' && keep.test(name)) {
        const rel = name.split('/').slice(1).join('/');
        const file = path.join(destDir, rel);
        if (!path.resolve(file).startsWith(path.resolve(destDir))) { stream.resume(); stream.on('end', next); return; }
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const w = fs.createWriteStream(file);
        stream.pipe(w);
        w.on('finish', next);
        w.on('error', reject);
      } else { stream.on('end', next); stream.resume(); }
    });
    ex.on('finish', resolve);
    ex.on('error', reject);
    const src = fs.createReadStream(archive);
    const dec = bz2();
    src.on('error', reject); dec.on('error', reject);
    src.pipe(dec).pipe(ex);
  });
}

async function ensureModel({ which, modelRoot, requireFrom, log, url, onProgress }) {
  const m = MODELS[which];
  const dir = path.join(modelRoot, m.name);
  if (modelReady(dir, m.needed)) return dir;
  fs.mkdirSync(modelRoot, { recursive: true });
  log(`First launch: downloading ${m.label} (about ${m.mb} MB, one time only).`);
  const archive = path.join(modelRoot, m.name + '.tar.bz2');
  for (let attempt = 1; ; attempt++) {
    try {
      if (!fs.existsSync(archive)) await downloadFile(url || m.url, archive, log, onProgress);
      await extract(archive, dir, m.keep, requireFrom, log);
      if (!m.needed.every((f) => fs.existsSync(path.join(dir, f)))) throw new Error('the download was missing files');
      fs.writeFileSync(path.join(dir, '.complete'), new Date().toISOString());
      try { fs.unlinkSync(archive); } catch (e) {}
      log('  Done.');
      return dir;
    } catch (e) {
      try { fs.unlinkSync(archive); } catch (e2) {}
      if (attempt >= 3) throw new Error(`Could not get ${m.label}: ${e.message}`);
      log(`  Problem (${e.message}). Retrying...`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

// 2.6: Whisper, for writing down what's said in voice pack clips, in four sizes (More > Writing
// down voice pack clips). Only the int8 files are kept, and one of the model's own test
// recordings, for "Check it".
const WHISPER = {
  'tiny.en': { mb: 118, label: 'Tiny', note: 'fastest, makes the most mistakes' },
  'base.en': { mb: 209, label: 'Base', note: 'fast' },
  'small.en': { mb: 636, label: 'Small', note: 'recommended' },
  'medium.en': { mb: 1906, label: 'Medium', note: 'most accurate, slowest' },
};
const WHISPER_DEFAULT = 'small.en';
for (const [size, w] of Object.entries(WHISPER)) {
  const esc = size.replace(/\./g, '\\.');
  MODELS[`whisper-${size}`] = {
    name: `sherpa-onnx-whisper-${size}`, url: `${BASE}/asr-models/sherpa-onnx-whisper-${size}.tar.bz2`, mb: w.mb,
    keep: new RegExp(`^[^/]+/(${esc}-encoder\\.int8\\.onnx|${esc}-decoder\\.int8\\.onnx|${esc}-tokens\\.txt|test_wavs/0\\.wav|README\\.md)$`),
    needed: [`${size}-encoder.int8.onnx`, `${size}-decoder.int8.onnx`, `${size}-tokens.txt`],
    label: `the speech recognizer for voice pack clips (Whisper ${w.label})`,
  };
}
MODELS.whisper = MODELS[`whisper-${WHISPER_DEFAULT}`];
const whisperSize = (s) => (WHISPER[s] ? s : WHISPER_DEFAULT);

// 2.6: whisper.cpp, the Whisper that runs as a program of its own (Windows): the first way voice
// pack clips are written down. Its own program from GitHub (about 8 MB) and the model from
// Hugging Face (ggml), both kept in the model folder.
const WHISPER_CPP = { version: 'v1.9.2', mb: 8 };
const GGML_MB = { 'tiny.en': 78, 'base.en': 148, 'small.en': 488, 'medium.en': 1533 };
const whisperCppDir = (modelRoot) => path.join(modelRoot, `whisper.cpp-${WHISPER_CPP.version}`);
const ggmlFile = (modelRoot, size) => path.join(modelRoot, 'whisper.cpp-models', `ggml-${whisperSize(size)}.bin`);
function whisperCppReady(modelRoot, size) {
  const bin = whisperCppDir(modelRoot);
  const m = ggmlFile(modelRoot, size);
  let ok = fs.existsSync(path.join(bin, '.complete'));
  try { ok = ok && fs.statSync(m).size > GGML_MB[whisperSize(size)] * 0.9e6; } catch (e) { ok = false; }
  return ok;
}
async function ensureWhisperCpp({ modelRoot, size, log = () => {}, onProgress, requireFrom = require }) {
  size = whisperSize(size);
  const bin = whisperCppDir(modelRoot);
  if (!fs.existsSync(path.join(bin, '.complete'))) {
    fs.mkdirSync(bin, { recursive: true });
    log(`Getting whisper.cpp ${WHISPER_CPP.version} (about ${WHISPER_CPP.mb} MB, one time only).`);
    const zipF = bin + '.zip';
    await downloadFile(`https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_CPP.version}/whisper-bin-x64.zip`, zipF, log, onProgress);
    const yauzl = requireFrom('yauzl');
    await new Promise((resolve, reject) => yauzl.open(zipF, { lazyEntries: true }, (e, z) => {
      if (e) return reject(e);
      z.on('error', reject); z.on('end', resolve);
      z.on('entry', (en) => {
        const name = path.basename(en.fileName.replace(/\\/g, '/'));
        if (!/^(whisper-cli\.exe|whisper\.dll|ggml[^/]*\.dll)$/i.test(name)) return z.readEntry();
        z.openReadStream(en, (e2, s) => {
          if (e2) return reject(e2);
          const out = fs.createWriteStream(path.join(bin, name));
          s.pipe(out); out.on('finish', () => z.readEntry()); out.on('error', reject);
        });
      });
      z.readEntry();
    }));
    try { fs.unlinkSync(zipF); } catch (e) {}
    if (!fs.existsSync(path.join(bin, 'whisper-cli.exe'))) throw new Error("whisper.cpp's download was missing whisper-cli.exe");
    fs.writeFileSync(path.join(bin, '.complete'), new Date().toISOString());
  }
  const m = ggmlFile(modelRoot, size);
  if (!whisperCppReady(modelRoot, size)) {
    fs.mkdirSync(path.dirname(m), { recursive: true });
    log(`Getting the Whisper ${WHISPER[size].label} model for whisper.cpp (about ${GGML_MB[size]} MB, one time only).`);
    await downloadFile(`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${size}.bin`, m, log, onProgress);
  }
  return { exe: path.join(bin, 'whisper-cli.exe'), model: m };
}

// 2.6: ffmpeg (Windows), only when a voice pack clip is something the casters can't read
// themselves (M4A, AAC, FLAC, OGG, Opus, WMA, a video file...): the "essentials" build from
// GitHub, about 106 MB once; only ffmpeg.exe and its license are kept. Elsewhere: ffmpeg on PATH.
const FFMPEG = { version: '8.0.1', mb: 106 };
const ffmpegDir = (modelRoot) => path.join(modelRoot, `ffmpeg-${FFMPEG.version}`);
let ffmpegBusy = null;
function ensureFfmpeg({ modelRoot, log = () => {}, onProgress, requireFrom = require }) {
  if (process.platform !== 'win32') return Promise.resolve('ffmpeg');
  const dir = ffmpegDir(modelRoot), exe = path.join(dir, 'ffmpeg.exe');
  if (fs.existsSync(path.join(dir, '.complete'))) return Promise.resolve(exe);
  // (one download at a time: the clip check and writing down both ask at once)
  ffmpegBusy = ffmpegBusy || (async () => {
    fs.mkdirSync(dir, { recursive: true });
    log(`Getting ffmpeg ${FFMPEG.version}, to read M4A and other clips (about ${FFMPEG.mb} MB, one time only).`);
    const zipF = dir + '.zip';
    await downloadFile(`https://github.com/GyanD/codexffmpeg/releases/download/${FFMPEG.version}/ffmpeg-${FFMPEG.version}-essentials_build.zip`, zipF, log, onProgress);
    const yauzl = requireFrom('yauzl');
    await new Promise((resolve, reject) => yauzl.open(zipF, { lazyEntries: true }, (e, z) => {
      if (e) return reject(e);
      z.on('error', reject); z.on('end', resolve);
      z.on('entry', (en) => {
        const name = en.fileName.replace(/\\/g, '/');
        const keep = /\/bin\/ffmpeg\.exe$/i.test(name) ? 'ffmpeg.exe' : /\/LICENSE$/i.test(name) ? 'LICENSE.txt' : null;
        if (!keep) return z.readEntry();
        z.openReadStream(en, (e2, s) => {
          if (e2) return reject(e2);
          const out = fs.createWriteStream(path.join(dir, keep));
          s.pipe(out); out.on('finish', () => z.readEntry()); out.on('error', reject);
        });
      });
      z.readEntry();
    }));
    try { fs.unlinkSync(zipF); } catch (e) {}
    if (!fs.existsSync(exe)) throw new Error("ffmpeg's download was missing ffmpeg.exe");
    fs.writeFileSync(path.join(dir, '.complete'), new Date().toISOString());
    log('  Done.');
    return exe;
  })().finally(() => { ffmpegBusy = null; });
  return ffmpegBusy;
}

module.exports = { ensureModel, modelReady, MODELS, WHISPER, WHISPER_DEFAULT, whisperSize, WHISPER_CPP, GGML_MB, ensureWhisperCpp, whisperCppReady, whisperCppDir, ggmlFile, FFMPEG, ensureFfmpeg, ffmpegDir };
