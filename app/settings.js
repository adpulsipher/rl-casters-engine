'use strict';
// 2.5: RL Career Casters Settings ("RL Career Casters.exe" --settings). A normal Windows
// window (settings-ui.ps1, run by the PowerShell that comes with Windows) for what used to
// mean editing config.json: the language, which voice each caster uses, how much they
// talk, the crowd. And a voice pack manager: what's here, add-ons to combine, and on
// GitHub, newer versions, packs missing lines the newest casters can say, and more packs.
//
// The window only shows things and asks; everything is done here, over its stdin/stdout,
// one JSON message a line: window -> { cmd: 'save' | 'combine' | 'check' | 'download' | 'quit' },
// casters -> { t: 'state' | 'progress' | 'checked' | 'done' | 'saved' | 'error' }.

const fs = require('fs');
const path = require('path');
const https = require('https');
const C = require('./engine/catalog');
const pack = require('./pack');
const { loadConfig, DEFAULTS, HELP } = require('./config');

const REPO = 'adpulsipher/rl-casters-engine';
const RAW = `https://raw.githubusercontent.com/${REPO}/main`;

// ------------------------------------------------------------------ what a pack covers
// The lines any pack should have: every line with no name in it, with each number, score
// and speed it can come with. (Names are recorded for the pack's own players and teams,
// a few lines each, so they aren't counted.)
function generalLines(spec) {
  const out = new Map(); // role|text -> { role, cat, text }
  for (const [cat, c] of Object.entries(spec.categories || {})) {
    if (c.fill && !(spec.domains || {})[c.fill]) continue; // a name, a team, the caster
    const values = c.fill ? spec.domains[c.fill] : [null];
    for (const tpl of c.templates || []) {
      for (const v of values) {
        const text = C.fill(tpl, c.fill ? { [c.fill]: v } : {});
        if (text) out.set(`${c.role}|${pack.norm(text)}`, { role: c.role, cat, text });
      }
    }
  }
  return out;
}
const keysOf = (lines) => new Set((lines || []).map((l) => `${l.role}|${pack.norm(l.text)}`));
// how many of the lines this bank can say the pack hasn't recorded
function missingFrom(spec, keys) {
  let n = 0;
  for (const k of generalLines(spec).keys()) if (!keys.has(k)) n++;
  return n;
}

// ------------------------------------------------------------------ the packs here
// one entry per pack (by name): its newest full zip, the add-ons that go with it, what it covers
async function scanPacks(dirs) {
  const zips = await pack.findPackZips(dirs);
  const spec = C.studioSpec();
  const byName = new Map();
  for (const z of zips.filter((x) => !x.man.addon)) {
    const k = pack.norm(z.man.name || path.basename(z.file));
    if (!byName.has(k)) byName.set(k, z); // newest first
  }
  const out = [];
  for (const main of byName.values()) {
    const addons = pack.addonsFor(main, zips);
    const all = [main, ...addons];
    const keys = new Set();
    for (const z of all) for (const k of keysOf(z.man.lines)) keys.add(k);
    const m = main.man;
    const players = new Set(all.flatMap((z) => z.man.players || []));
    const teams = new Set(all.flatMap((z) => z.man.teams || []));
    const caster = m.casters && m.casters.pbp && !/^(caster|play-by-play|analyst)$/i.test(m.casters.pbp) ? m.casters.pbp : null;
    out.push({
      name: m.name || path.basename(main.file, '.zip'), language: pack.languageOf(m), caster,
      lines: keys.size, players: players.size, teams: teams.size,
      created: m.created || null, includes: m.includes || [], source: m.source || null,
      file: main.file, addons: addons.map((a) => ({ file: a.file, created: a.man.created, lines: (a.man.lines || []).length })),
      sizes: all.map((z) => { try { return fs.statSync(z.file).size; } catch (e) { return 0; } }),
      missing: missingFrom(spec, keys),
    });
  }
  return { packs: out, zips };
}

// ------------------------------------------------------------------ the internet
function get(url, { json = false, timeout = 15000, redirects = 5 } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'RL-Career-Casters', Accept: json ? 'application/vnd.github+json' : '*/*' }, timeout }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(get(new URL(res.headers.location, url).toString(), { json, timeout, redirects: redirects - 1 }));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`${res.statusCode} from ${new URL(url).host}`)); }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        if (!json) return resolve(body);
        try { resolve(JSON.parse(body)); } catch (e) { reject(new Error(`unreadable answer from ${new URL(url).host}`)); }
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('no answer (timed out)')));
    req.on('error', reject);
  });
}

// a file, with progress; written to file.part and renamed when it's all there
function download(url, file, { onProgress, redirects = 5 } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'RL-Career-Casters' }, timeout: 60000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(download(new URL(res.headers.location, url).toString(), file, { onProgress, redirects: redirects - 1 }));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`${res.statusCode} from ${new URL(url).host}`)); }
      const total = Number(res.headers['content-length']) || 0;
      const part = file + '.part';
      const out = fs.createWriteStream(part);
      let got = 0, last = 0;
      res.on('data', (c) => {
        got += c.length;
        const now = Date.now();
        if (onProgress && now - last > 250) { last = now; onProgress(got, total); }
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => {
        if (total && got !== total) { fs.rmSync(part, { force: true }); return reject(new Error('the download was cut short')); }
        fs.renameSync(part, file);
        resolve({ file, bytes: got });
      }));
      res.on('error', (e) => { out.destroy(); reject(e); });
    });
    req.on('timeout', () => req.destroy(new Error('the download stalled')));
    req.on('error', reject);
  });
}

const newer = (a, b) => { // is version a newer than b?
  const p = (v) => String(v || '').replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
const repoOf = (page) => { const m = String(page || '').match(/github\.com\/([^/]+)\/([^/#?]+)/i); return m ? `${m[1]}/${m[2].replace(/\.git$/, '')}` : null; };

// What's new on GitHub: the casters, how many lines each pack is missing against the newest
// bank, newer releases of the packs here, and public packs that aren't here yet.
async function check({ version, packs, zips, log = () => {} }) {
  const res = { version, latest: null, latestUrl: `https://github.com/${REPO}/releases/latest`, packs: [], more: [], errors: [] };
  try {
    const rel = await get(`https://api.github.com/repos/${REPO}/releases/latest`, { json: true });
    res.latest = String(rel.tag_name || '').replace(/^v/, '') || null;
    res.latestUrl = rel.html_url || res.latestUrl;
  } catch (e) { res.errors.push(`the casters' releases: ${e.message}`); }
  let spec = null;
  try { spec = JSON.parse(await get(`${RAW}/studio/spec.json`)); } catch (e) { res.errors.push(`the newest line list: ${e.message}`); }
  let catalog = [];
  try { catalog = JSON.parse(await get(`${RAW}/windows/installer/packs.json`)); } catch (e) { res.errors.push(`the list of public voice packs: ${e.message}`); }
  const localSizes = new Set(zips.map((z) => { try { return fs.statSync(z.file).size; } catch (e) { return -1; } }));
  for (const p of packs) {
    const entry = catalog.find((c) => pack.norm(c.name) === pack.norm(p.name));
    const page = p.source || (entry && entry.page) || null;
    const out = { name: p.name, page, missingNewest: null, updates: [] };
    if (spec) {
      const keys = new Set();
      for (const z of zips.filter((x) => pack.norm(x.man.name || '') === pack.norm(p.name))) for (const k of keysOf(z.man.lines)) keys.add(k);
      out.missingNewest = missingFrom(spec, keys);
    }
    const repo = repoOf(page);
    if (repo) {
      try {
        const rels = await get(`https://api.github.com/repos/${repo}/releases?per_page=20`, { json: true });
        const since = [p.created, ...p.addons.map((a) => a.created)].filter(Boolean).sort().pop() || '';
        for (const r of rels || []) {
          if (r.draft) continue;
          for (const a of r.assets || []) {
            if (!/\.zip$/i.test(a.name) || localSizes.has(a.size)) continue;
            // only what came out after the newest part of this pack here
            if (since && String(r.published_at || '') <= since) continue;
            out.updates.push({ title: `${r.name || r.tag_name}: ${a.name}`, url: a.browser_download_url, file: a.name, bytes: a.size, published: r.published_at, page: r.html_url });
          }
        }
      } catch (e) { res.errors.push(`${p.name}: ${e.message}`); }
    }
    res.packs.push(out);
  }
  for (const c of catalog) {
    if (packs.some((p) => pack.norm(p.name) === pack.norm(c.name))) continue;
    if (localSizes.has(c.bytes)) continue;
    res.more.push({ name: c.name, about: c.about, url: c.url, file: c.file, bytes: c.bytes, page: c.page });
  }
  if (res.errors.length) log(`Settings: some checks didn't work: ${res.errors.join('; ')}`);
  return res;
}

// ------------------------------------------------------------------ config.json
// the window's choices, written back into config.json (everything else in it stays)
const KEYS = ['language', 'playByPlayPack', 'analystPack', 'playByPlay', 'twoCasters', 'chatter', 'volume', 'units', 'crowd', 'crowdVolume', 'reverb', 'reverbLevel', 'careerHub', 'checkLines', 'callMyName', 'myName', 'myNameSaid'];
function saveConfig(dataDir, choices, log = () => {}) {
  const file = path.join(dataDir, 'config.json');
  let user = {};
  try { user = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (e) { user = {}; }
  const next = { ...user };
  for (const k of KEYS) if (choices[k] !== undefined && choices[k] !== null) next[k] = choices[k];
  next._help = HELP._help; // the notes at the top stay current
  const ordered = { _help: next._help, ...Object.fromEntries(Object.entries(next).filter(([k]) => k !== '_help')) };
  fs.writeFileSync(file + '.tmp', JSON.stringify(ordered, null, 2));
  fs.renameSync(file + '.tmp', file);
  const cfg = loadConfig(dataDir, log); // read back the way the casters will
  return Object.fromEntries(KEYS.map((k) => [k, cfg[k]]));
}

// ------------------------------------------------------------------ the session
class Settings {
  constructor({ exeDir, dataDir, version, log = () => {}, send }) {
    Object.assign(this, { exeDir, dataDir, version, log, send });
    this.dirs = [exeDir, dataDir];
    this.busy = false;
  }

  async state() {
    const cfg = loadConfig(this.dataDir, this.log);
    const { packs, zips } = await scanPacks(this.dirs);
    this.packs = packs; this.zips = zips;
    return {
      t: 'state', version: this.version, folder: this.exeDir, dataFolder: this.dataDir,
      config: Object.fromEntries(KEYS.map((k) => [k, cfg[k]])),
      packs: packs.map(({ sizes, includes, ...p }) => ({ ...p, pending: p.addons.length })),
      bankLines: generalLines(C.studioSpec()).size,
    };
  }

  async handle(msg) {
    const send = this.send;
    try {
      switch (msg && msg.cmd) {
        case 'state': return send(await this.state());
        case 'save': {
          const cfg = saveConfig(this.dataDir, msg.config || {}, this.log);
          return send({ t: 'saved', config: cfg });
        }
        case 'check': {
          if (!this.packs) await this.state();
          send({ t: 'progress', op: 'check', text: 'Checking GitHub...', pct: -1 });
          const r = await check({ version: this.version, packs: this.packs, zips: this.zips, log: this.log });
          return send({ t: 'checked', ...r });
        }
        case 'combine': {
          if (this.busy) return send({ t: 'error', text: 'Wait for the last job to finish.' });
          this.busy = true;
          try {
            const lines = [];
            const r = await require('./combine').combinePacks({
              dirs: this.dirs, name: msg.name,
              log: (l) => { const s = String(l).trim(); if (s) { lines.push(s); send({ t: 'progress', op: 'combine', text: s, pct: -1 }); } },
            });
            send({ t: 'done', op: 'combine', ok: !!r, text: r ? `Combined into one pack: ${r.lines.toLocaleString('en-US')} lines. The old zips aren't used any more, so you can delete them.` : lines[lines.length - 1] || 'Nothing to combine.' });
          } catch (e) {
            send({ t: 'done', op: 'combine', ok: false, text: `Couldn't combine them: ${e.message}. Nothing was changed.` });
          } finally { this.busy = false; }
          return send(await this.state());
        }
        case 'download': {
          if (this.busy) return send({ t: 'error', text: 'Wait for the last job to finish.' });
          const name = path.basename(String(msg.file || '')).replace(/[<>:"/\\|?*]+/g, '');
          if (!/^https:\/\/(github\.com|objects\.githubusercontent\.com)\//.test(String(msg.url || '')) || !/\.zip$/i.test(name)) return send({ t: 'error', text: 'That download is not a voice pack from GitHub.' });
          this.busy = true;
          const dest = path.join(this.exeDir, name);
          try {
            const total = Number(msg.bytes) || 0;
            await download(msg.url, dest, {
              onProgress: (got, all) => {
                const n = all || total;
                send({ t: 'progress', op: 'download', text: `Downloading ${name}: ${Math.round(got / 1e6)} of ${Math.round(n / 1e6) || '?'} MB`, pct: n ? Math.min(100, Math.round((got / n) * 100)) : -1 });
              },
            });
            const man = await pack.readManifest(dest);
            if (!man) { fs.rmSync(dest, { force: true }); throw new Error('that zip is not a voice pack'); }
            send({ t: 'done', op: 'download', ok: true, text: `Downloaded "${man.name}"${man.addon ? ' (an add-on)' : ''}. The casters use it next time they start.` });
          } catch (e) {
            send({ t: 'done', op: 'download', ok: false, text: `Couldn't download it: ${e.message}` });
          } finally { this.busy = false; }
          return send(await this.state());
        }
        case 'quit': return null;
        default: return send({ t: 'error', text: `Unknown request: ${msg && msg.cmd}` });
      }
    } catch (e) {
      this.log(`Settings: ${e.stack || e.message}`);
      return send({ t: 'error', text: e.message });
    }
  }
}

// Opens the window and serves it until it closes. headless: talk JSON over this
// process's own stdin/stdout instead (tests, and builds without Windows).
async function runSettings({ exeDir, dataDir, version, log, headless = false }) {
  const { spawn } = require('child_process');
  let child = null, write, ready = false;
  const errors = [];
  if (headless || process.platform !== 'win32') {
    if (!headless) { log('The settings window needs Windows. Change config.json with a text editor instead.'); return 1; }
    write = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  } else {
    const script = path.join(__dirname, 'settings-ui.ps1');
    // no windowsHide: on Windows it also hides the first window the child shows, which here is
    // the settings window itself. PowerShell shares this (minimized) console, so no new one opens.
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', script,
      '-Icon', path.join(__dirname, 'settings.ico')], { stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdin.setDefaultEncoding('utf8');
    write = (o) => { try { child.stdin.write(JSON.stringify(o) + '\n'); } catch (e) {} };
    child.stderr.on('data', (d) => { const t = String(d).trim(); if (t) { errors.push(t); log(`Settings window: ${t}`); } });
    child.on('error', (e) => { errors.push(e.message); log(`Settings window: ${e.message}`); });
  }
  const S = new Settings({ exeDir, dataDir, version, log, send: write });
  write(await S.state());
  const input = child ? child.stdout : process.stdin;
  let buf = '';
  let chain = Promise.resolve();
  return new Promise((resolve) => {
    const finish = (code) => { resolve(code); };
    input.setEncoding('utf8');
    input.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch (e) { continue; }
        if (msg.cmd === 'ready') { ready = true; continue; }
        if (msg.cmd === 'quit') { return chain.then(() => { if (child) try { child.stdin.end(); } catch (e) {} finish(0); }); }
        chain = chain.then(() => S.handle(msg));
      }
    });
    input.on('end', () => chain.then(() => finish(0)));
    if (child) {
      // if the window never came up, say so where it can be seen (this console is minimized)
      const fail = (why) => {
        log(`The settings window did not open: ${why}`);
        if (!/settings window:/i.test(why)) showProblem(why, path.join(dataDir, 'casters.log')); // (else it showed its own box)
      };
      const slow = setTimeout(() => { if (!ready) fail(errors.join(' ') || 'it took too long to start'); }, 30000);
      child.on('exit', (code) => {
        clearTimeout(slow);
        if (!ready) fail(errors.join(' ') || `PowerShell stopped (code ${code})`);
        chain.then(() => finish(code ? 1 : 0));
      });
    }
  });
}

// a plain message box from a second PowerShell (shown normally), for when the window can't open
function showProblem(why, logFile) {
  try {
    const text = `The settings window could not open.\r\n\r\n${String(why).slice(0, 600)}\r\n\r\nThe details are in ${logFile}. You can still change the settings in config.json with Notepad.`;
    require('child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show($env:RLC_PROBLEM, "RL Career Casters", "OK", "Error")'],
    { stdio: 'ignore', env: { ...process.env, RLC_PROBLEM: text } }).on('error', () => {});
  } catch (e) {}
}

module.exports = { runSettings, Settings, showProblem, scanPacks, generalLines, missingFrom, check, saveConfig, newer, repoOf, KEYS };
