// 2.6: clips for "Make a voice pack" made from a voice pack's own lines: for an add-on when the
// clips the pack was made from are gone. Its recorded lines are already in its voice, and their
// words are known exactly, so each mood gets a few of its own lines strung together (8 to 14 s).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pack = require('./pack');

const GAP = 0.35; // seconds of quiet between lines
const MIN_S = 9, MAX_S = 14;

async function decodeMp3(buf) {
  const { MPEGDecoder } = require('mpg123-decoder');
  const dec = new MPEGDecoder();
  await dec.ready;
  try {
    const r = dec.decode(new Uint8Array(buf));
    if (!r.samplesDecoded) return null;
    const chs = r.channelData, x = new Float32Array(chs[0].length);
    for (let i = 0; i < x.length; i++) { let s = 0; for (const c of chs) s += c[i]; x[i] = s / chs.length; }
    return { x, rate: r.sampleRate };
  } finally { dec.free(); }
}

function wav(x, rate) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  return b;
}

// lines that are good to copy a voice from: no player or team name in them (said exactly as
// written), whole sentences, 2 to 6 seconds
function candidates(man, mood, loose = false) {
  const names = [...(man.players || []), ...(man.teams || []), ...((man.casters && man.casters.pbp) ? [man.casters.pbp] : [])]
    .map((n) => String(n || '').toLowerCase()).filter((n) => n.length > 1);
  const role = man.oneVoice ? null : 'pbp';
  return (man.lines || []).filter((l) => l.mood === mood && (!role || l.role === role) && l.file
    && (loose || (/[.!?]$/.test(l.text) && !/\d/.test(l.text))) && l.text.length >= (loose ? 15 : 25) && l.text.length <= 140
    && (loose || !names.some((n) => new RegExp(`(^|[^a-z0-9])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(l.text.toLowerCase()))))
    // the same choice every time for the same pack, but spread over the whole bank
    .sort((a, b) => crypto.createHash('md5').update(a.text).digest('hex').localeCompare(crypto.createHash('md5').update(b.text).digest('hex')));
}

// { clips: { hype: file, ... }, texts: { hype: '...', ... } }, written to outDir
async function clipsFromPack(zipFile, outDir, { log = () => {} } = {}) {
  const zip = await pack.openZip(zipFile);
  try {
    const entries = await pack.listEntries(zip);
    zip.removeAllListeners('end');
    const mf = entries.get('manifest.json');
    if (!mf) throw new Error('no manifest.json in the pack');
    const man = JSON.parse((await pack.readEntry(zip, mf)).toString('utf8'));
    fs.mkdirSync(outDir, { recursive: true });
    const clips = {}, texts = {};
    const seen = new Set(); // (no line in two clips)
    for (const mood of ['hype', 'lively', 'calm']) {
      const parts = [], words = [];
      let secs = 0, rate = 0;
      // (the strict choice first; a pack short of those: lines with names or numbers too)
      // (a two-voice pack's play-by-play caster has no calm lines: his lively ones then)
      const near = { hype: 'lively', lively: 'hype', calm: 'lively' }[mood];
      for (const l of [...candidates(man, mood), ...candidates(man, mood, true), ...candidates(man, near)]) {
        if (seen.has(l.file)) continue;
        seen.add(l.file);
        if (secs >= MIN_S) break;
        const e = entries.get(l.file) || entries.get(`lines/${path.basename(l.file)}`);
        if (!e) continue;
        const a = await decodeMp3(await pack.readEntry(zip, e)).catch(() => null);
        if (!a) continue;
        const len = a.x.length / a.rate;
        if (len < 1.8 || len > 6.5 || secs + len > MAX_S) continue;
        if (rate && a.rate !== rate) continue;
        rate = a.rate;
        parts.push(a.x); words.push(l.text);
        secs += len + GAP;
      }
      if (!parts.length || secs < 6) throw new Error(`the pack doesn't have enough ${mood} lines without names to make a clip from`);
      const gap = new Float32Array(Math.round(rate * GAP));
      const n = parts.reduce((s, p) => s + p.length, 0) + gap.length * (parts.length - 1);
      const x = new Float32Array(n);
      let o = 0;
      parts.forEach((p, i) => { x.set(p, o); o += p.length; if (i < parts.length - 1) o += gap.length; });
      // the same loudness for all three: peak at -1 dB
      let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
      if (peak > 0) { const g = 0.89 / peak; for (let i = 0; i < x.length; i++) x[i] *= g; }
      const file = path.join(outDir, `${mood}.wav`);
      fs.writeFileSync(file, wav(x, rate));
      clips[mood] = file; texts[mood] = words.join(' ');
      log(`Studio: ${mood} clip from the pack's own lines: ${(x.length / rate).toFixed(1)} s, ${parts.length} lines`);
    }
    return { clips, texts, name: man.name };
  } finally { try { zip.close(); } catch (e) {} }
}

module.exports = { clipsFromPack, candidates };
