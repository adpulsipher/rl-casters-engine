// 2.6: a look at the three clips for "Make a voice pack" before anything is rented. The voice
// model copies whatever is in a clip: the room, the hiss, the music, a clipped mic. So each clip
// is checked here, on this PC: its length, its level, clipping, silence at the ends and long
// pauses, and how loud the background is under the voice. 'bad' stops Make it; 'warn' is asked
// about. WAV and MP3 are read here; other formats are passed through unchecked.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// mono samples and the rate, from a WAV (16/24/32-bit PCM or 32-bit float, any channels) or MP3
async function decode(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE') {
    let o = 12, ch = 1, rate = 0, bits = 16, fmt = 1, data = null;
    while (o + 8 <= b.length) {
      const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4);
      if (id === 'fmt ') {
        fmt = b.readUInt16LE(o + 8); ch = b.readUInt16LE(o + 10); rate = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22);
        if (fmt === 0xfffe && n >= 26) fmt = b.readUInt16LE(o + 32); // WAVE_FORMAT_EXTENSIBLE: the real format
      }
      if (id === 'data') { data = b.subarray(o + 8, Math.min(b.length, o + 8 + n)); break; }
      o += 8 + n + (n & 1);
    }
    if (!data || !rate) throw new Error('not a WAV file this can read');
    const bps = bits / 8, frames = Math.floor(data.length / (bps * ch)), x = new Float32Array(frames);
    const read = fmt === 3 && bits === 32 ? (p) => data.readFloatLE(p)
      : bits === 16 ? (p) => data.readInt16LE(p) / 32768
        : bits === 24 ? (p) => data.readIntLE(p, 3) / 8388608
          : bits === 32 ? (p) => data.readInt32LE(p) / 2147483648
            : bits === 8 ? (p) => (data.readUInt8(p) - 128) / 128 : null;
    if (!read) throw new Error(`${bits}-bit WAV`);
    for (let i = 0; i < frames; i++) { let s = 0; for (let c = 0; c < ch; c++) s += read((i * ch + c) * bps); x[i] = s / ch; }
    return { x, rate };
  }
  if (/\.mp3$/i.test(file) || b.toString('ascii', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) {
    const { MPEGDecoder } = require('mpg123-decoder');
    const dec = new MPEGDecoder();
    await dec.ready;
    try {
      const r = dec.decode(new Uint8Array(b));
      if (!r.samplesDecoded) throw new Error('could not read the MP3');
      const chs = r.channelData, x = new Float32Array(chs[0].length);
      for (let i = 0; i < x.length; i++) { let s = 0; for (const c of chs) s += c[i]; x[i] = s / chs.length; }
      return { x, rate: r.sampleRate };
    } finally { dec.free(); }
  }
  return null; // m4a, flac, ogg: not read here (decodeAny: with ffmpeg)
}

// 2.6: anything ffmpeg reads (M4A, AAC, FLAC, OGG, Opus, WMA, even a video's sound): decoded with
// ffmpeg, fetched the first time it's needed (download.ensureFfmpeg). { x, rate } at 16 kHz mono.
let ffmpegFor = null; // { modelRoot, log, onProgress }: set by whoever has a model folder
function useFfmpeg(opts) { ffmpegFor = opts; }
async function decodeAny(file, opts = ffmpegFor) {
  const s = await decode(file);
  if (s || !opts) return s;
  const exe = await require('./download').ensureFfmpeg(opts);
  return new Promise((resolve, reject) => {
    const chunks = []; let err = '';
    const p = require('child_process').spawn(exe, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vn', '-t', '60', '-f', 'f32le', '-ac', '1', '-ar', '16000', 'pipe:1'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', (c) => chunks.push(c));
    p.stderr.on('data', (c) => { err = (err + c).slice(-600); });
    p.on('error', (e) => reject(new Error(`ffmpeg: ${e.message}`)));
    p.on('exit', (code) => {
      const b = Buffer.concat(chunks);
      if (code !== 0 || b.length < 4) return reject(new Error(`ffmpeg couldn't read it${err ? ` (${err.trim().split(/\r?\n/).pop()})` : ''}`));
      const x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length - (b.length % 4))));
      resolve({ x, rate: 16000 });
    });
  });
}

const db = (e) => 10 * Math.log10(Math.max(e, 1e-12));

// one clip: { level: 'good' | 'warn' | 'bad', seconds, notes: [...] }
// 2.6: a note when a clip's tags say it came from a soundboard or a video site (not a refusal: the
// consent box is the person's own word on whose voice it is)
const SOURCES = ['soundboard', '101soundboards', 'myinstants', 'voicemod', 'youtube', 'twitch'];
function sourceTag(file) {
  try {
    const b = fs.readFileSync(file);
    const head = b.subarray(0, Math.min(b.length, 256 * 1024)), end = b.subarray(Math.max(0, b.length - 4096));
    const text = (head.toString('latin1') + head.toString('utf16le') + end.toString('latin1')).toLowerCase();
    // only in the tags: ID3 frames (MP3), LIST/INFO (WAV), Vorbis comments, MP4 metadata
    return SOURCES.find((w) => text.includes(w)) || null;
  } catch (e) { return null; }
}

async function checkClip(file) {
  const notes = [];
  let level = 'good';
  const flag = (l, t) => { notes.push(t); if (l === 'bad' || level === 'good') level = l; };
  if (!file || !fs.existsSync(file)) return { level: 'bad', notes: ['Pick a clip.'] };
  const src = sourceTag(file);
  if (src) flag('warn', `Its tags mention ${src}. Fine if it's your own voice, or the person agreed.`);
  let s;
  try { s = await decodeAny(file); } catch (e) { return { level: 'bad', notes: [`Couldn't read it (${e.message}). Save it as a WAV or MP3.`] }; }
  if (!s) return { level: 'warn', notes: [`${path.extname(file).slice(1).toUpperCase()} can't be checked here. WAV or MP3 can, and work just as well.`] };
  const { x, rate } = s;
  const seconds = x.length / rate;
  if (seconds < 5) flag('bad', `Only ${seconds.toFixed(1)} s. It needs 8 to 15 s of talking to copy the voice.`);
  else if (seconds < 8) flag('warn', `${seconds.toFixed(1)} s: a little short. 8 to 15 s copies the voice better.`);
  // (the studio only uses the first 15 s of a clip, and the words said have to match what it hears)
  else if (seconds > 30) flag('warn', `${Math.round(seconds)} s: long. The voice model only uses the first 15 s, so the words written for it should be those.`);
  else if (seconds > 16.5) flag('warn', `${Math.round(seconds)} s: the voice model only uses the first 15 s. Your best 8 to 15 s copies better.`);
  if (rate < 16000) flag('warn', `Recorded at ${rate} Hz, which sounds muffled. 24,000 Hz or more is better.`);

  // 20 ms windows: the speech level, the background under it, and where the voice is
  const w = Math.max(1, Math.round(rate * 0.02));
  const frames = [];
  let peak = 0, clipped = 0, run = 0;
  for (let i = 0; i + w <= x.length; i += w) {
    let e = 0;
    for (let k = i; k < i + w; k++) {
      e += x[k] * x[k];
      const a = Math.abs(x[k]);
      if (a > peak) peak = a;
      if (a >= 0.99) { if (++run === 3) clipped++; } else run = 0;
    }
    frames.push(e / w);
  }
  if (!frames.length) return { level: 'bad', seconds, notes: ['The clip is empty.'] };
  const top = Math.max(...frames);
  if (top < 1e-7) return { level: 'bad', seconds, notes: ['The clip is silent.'] };
  const sorted = frames.slice().sort((a, b) => a - b);
  const loud = frames.filter((e) => e >= top / 1000);
  const speech = db(loud.reduce((a, e) => a + e, 0) / loud.length);
  // the room between words: the quietest twentieth of the clip (a clean recording dips 40 dB
  // or more between words), and how full the quietest fifth is (music or a crowd never dips)
  const floor = db(sorted[Math.floor(sorted.length * 0.05)]);
  const fifth = db(sorted[Math.floor(sorted.length * 0.2)]);
  if (speech < -45) flag('bad', 'Very quiet: the voice can hardly be heard. Record closer to the mic or turn it up.');
  else if (speech < -33) flag('warn', 'Quiet. A bit closer to the mic, or turned up, gives a cleaner voice.');
  if (clipped >= 5) flag(clipped >= 40 ? 'bad' : 'warn', 'It clips: the mic was too loud and the peaks are cut off (it sounds crunchy). Record a little quieter.');
  const snr = Math.min(speech - floor, (speech - fifth) + 7);
  if (snr < 15) flag(snr < 8 ? 'bad' : 'warn', 'Lots of noise or music under the voice. The voice model would copy it into every line. Record somewhere quiet, with no music.');
  else if (snr < 25) flag('warn', 'Some background noise or hum under the voice. A quieter room gives a cleaner pack.');

  // silence: at the ends, and long pauses
  const voiced = frames.map((e) => db(e) > speech - 25);
  const first = voiced.indexOf(true), last = voiced.lastIndexOf(true);
  const lead = (first * w) / rate, tail = ((frames.length - 1 - last) * w) / rate;
  if (lead > 1.5 || tail > 1.5) flag('warn', `${lead > 1.5 ? `${lead.toFixed(1)} s of silence at the start` : ''}${lead > 1.5 && tail > 1.5 ? ' and ' : ''}${tail > 1.5 ? `${tail.toFixed(1)} s at the end` : ''}. Trim it.`);
  let gap = 0, longest = 0;
  for (let i = first; i <= last; i++) { if (voiced[i]) gap = 0; else { gap++; if (gap > longest) longest = gap; } }
  if ((longest * w) / rate > 2.5) flag('warn', `A ${((longest * w) / rate).toFixed(1)} s pause in the middle. Keep it to talking.`);
  const talk = voiced.filter(Boolean).length * w / rate;
  if (talk < 4 && seconds >= 5) flag('bad', `Only about ${talk.toFixed(1)} s of actual talking in it.`);
  return { level, seconds: Math.round(seconds * 10) / 10, notes };
}

// all three, plus the same file picked twice
async function checkClips(clips) {
  const out = {};
  const seen = new Map();
  for (const m of ['hype', 'lively', 'calm']) {
    out[m] = await checkClip(clips && clips[m]);
    try {
      const h = crypto.createHash('sha1').update(fs.readFileSync(clips[m])).digest('hex');
      if (seen.has(h)) { out[m].notes.push(`The same recording as the ${seen.get(h)} clip. Each mood needs its own (shouting a goal, an everyday call, calm analysis).`); if (out[m].level === 'good') out[m].level = 'warn'; }
      seen.set(h, m);
    } catch (e) {}
  }
  return out;
}

module.exports = { checkClip, checkClips, decode, decodeAny, useFfmpeg };
