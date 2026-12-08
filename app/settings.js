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
function generalLines(spec, online = false) {
  const out = new Map(); // role|text -> { role, cat, text }
  for (const [cat, c] of Object.entries(spec.categories || {})) {
    if (c.fill && !(spec.domains || {})[c.fill]) continue; // a name, a team, the caster
    if (online && require('./studio').careerOnly(cat, c.fill)) continue; // (2.6: an online pack has no season lines)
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
function missingFrom(spec, keys, online = false) {
  let n = 0;
  for (const k of generalLines(spec, online).keys()) if (!keys.has(k)) n++;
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
    const real = (c) => c && c.pbp && !/^(caster|play-by-play|analyst)$/i.test(c.pbp) ? c.pbp : null;
    const caster = real(m.casters) || all.map((z) => real(z.man.casters)).find(Boolean) || null; // (2.6: or an add-on's)
    out.push({
      name: m.name || path.basename(main.file, '.zip'), language: pack.languageOf(m), caster,
      lines: keys.size, players: players.size, teams: teams.size,
      created: m.created || null, includes: m.includes || [], source: m.source || null,
      file: main.file, addons: addons.map((a) => ({ file: a.file, created: a.man.created, lines: (a.man.lines || []).length })),
      sizes: all.map((z) => { try { return fs.statSync(z.file).size; } catch (e) { return 0; } }),
      missing: missingFrom(spec, keys, !!m.online), online: !!m.online,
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
    // 2.6: the Setup in that release, for "Update now"
    const a = (rel.assets || []).find((x) => /^RL[ .]Career[ .]Casters[ .]Setup[ .].*\.exe$/i.test(x.name || ''));
    if (a) res.setup = { url: a.browser_download_url, file: a.name, bytes: a.size };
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
const KEYS = ['language', 'playByPlayPack', 'analystPack', 'moreCasters', 'playByPlay', 'twoCasters', 'chatter', 'volume', 'units', 'crowd', 'crowdVolume', 'reverb', 'reverbLevel', 'careerHub', 'checkLines', 'whisperModel', 'callMyName', 'myName', 'myNameSaid', 'rocketLeagueDir'];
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

  // ---- the voice pack studio (2.6)
  // 2.6: the Whisper size for voice pack clips: the window's pick, else config.json
  whisperSize(s) {
    const d = require('./download');
    if (s && d.WHISPER[s]) return s;
    try { return d.whisperSize(loadConfig(this.dataDir, () => {}).whisperModel); } catch (e) { return d.WHISPER_DEFAULT; }
  }
  // whisper.cpp on Windows (its own program), else Whisper through the speech engine
  whisperEngine() { return process.env.RLCC_WHISPER_ENGINE || (process.platform === 'win32' ? 'whispercpp' : 'whisper'); }
  whisperInfo() {
    const d = require('./download');
    const root = path.join(this.dataDir, 'model');
    const du = (dir) => { let n = 0; try { for (const f of fs.readdirSync(dir)) { const s = fs.statSync(path.join(dir, f)); n += s.isDirectory() ? du(path.join(dir, f)) : s.size; } } catch (e) {} return n; };
    const cpp = this.whisperEngine() === 'whispercpp';
    const models = Object.entries(d.WHISPER).map(([size, w]) => {
      if (cpp) {
        const ok = d.whisperCppReady(root, size);
        let mb = 0; try { mb = fs.statSync(d.ggmlFile(root, size)).size / 1e6; } catch (e) {}
        return { size, label: w.label, note: w.note, mb: d.GGML_MB[size], installed: ok, diskMB: ok ? Math.round(mb) : 0 };
      }
      const m = d.MODELS[`whisper-${size}`], dir = path.join(root, m.name);
      const ok = d.modelReady(dir, m.needed);
      return { size, label: w.label, note: w.note, mb: w.mb, installed: ok, diskMB: ok ? Math.round(du(dir) / 1e6) : 0 };
    });
    const ck = d.MODELS.checker;
    return { models, current: this.whisperSize(), engine: cpp ? 'whisper.cpp' : 'Whisper', checker: d.modelReady(path.join(root, ck.name), ck.needed), folder: root };
  }
  get studioDir() { const d = path.join(this.dataDir, 'studio'); fs.mkdirSync(d, { recursive: true }); return d; }
  // the names to record: the studio's own lists (with how to say each), plus anyone else in your
  // RL Career Hub world (not you, if the casters call you by name: those stay general)
  studioNames() {
    const read = (f) => {
      for (const d of [path.join(__dirname, 'studio-names'), path.join(__dirname, '..', 'studio')]) {
        try { return fs.readFileSync(path.join(d, f), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')); } catch (e) {}
      }
      return [];
    };
    const listed = (arr) => new Set(arr.map((l) => pack.norm(l.split('=')[0])));
    const basePlayers = read('players.txt'), baseTeams = read('teams.txt');
    const haveP = listed(basePlayers), haveT = listed(baseTeams);
    const cfg = loadConfig(this.dataDir, () => {});
    const me = cfg.myName ? pack.norm(cfg.myName) : null;
    let hubPlayers = [], hubTeams = [];
    try {
      const { CareerHub } = require('./hub');
      const st = new CareerHub({}).load();
      if (st) {
        hubPlayers = (st.players || []).map((p) => String(p.name || p.handle || p.tag || '').trim()).filter((n) => n && !haveP.has(pack.norm(n)) && pack.norm(n) !== me);
        hubTeams = (st.teams || []).map((x) => String(x.name || '').trim()).filter((n) => n && !haveT.has(pack.norm(n)));
      }
    } catch (e) {}
    const uniq = (a) => [...new Map(a.map((n) => [pack.norm(n), n])).values()];
    hubPlayers = uniq(hubPlayers); hubTeams = uniq(hubTeams);
    return { extraPlayers: hubPlayers, extraTeams: hubTeams, players: basePlayers.length + hubPlayers.length, teams: baseTeams.length + hubTeams.length, haveP, haveT, base: basePlayers.length, baseTeams: baseTeams.length };
  }
  // the names this pack records: the studio's own list (the popular players and the main teams),
  // the players you typed ("Name" or "Name=how to say it"; a listed player with a new way to say
  // it counts too), and, only if asked, everyone in your RL Career Hub save
  // opts: hub (every player in the save), hubTeams (every team in it, not their players),
  // extra / extraTeams (typed: "Name" or "Name=how to say it")
  studioPick(names, { hub = false, hubTeams = false, extra = '', extraTeams = '', online = false } = {}) {
    const typed = (v) => [...new Map((Array.isArray(v) ? v : String(v || '').split(/[,\r\n]+/))
      .map((x) => String(x).trim()).filter((x) => x && x.split('=')[0].trim())
      .map((x) => [pack.norm(x.split('=')[0]), x])).values()];
    const fresh = (list, have, more) => list.filter((x) => { const k = pack.norm(x.split('=')[0]); return !have.has(k) && !more.has(k); }).length;
    const tp = typed(extra), tt = typed(extraTeams);
    const hubP = hub ? names.extraPlayers : [];
    const hubT = hub || hubTeams ? names.extraTeams : [];
    // 2.6.2: online play only: not the popular players and main teams, just the names added here
    // (you and your friends), and the teams are Blue and Orange plus any added
    if (online) {
      const uniq = (a) => new Set(a.map((x) => pack.norm(String(x).split('=')[0]))).size;
      return { players: [...tp, ...hubP], teams: [...tt, ...hubT], nPlayers: uniq([...tp, ...hubP]), nTeams: uniq([...tt, ...hubT]), online: true };
    }
    return {
      players: [...tp, ...hubP], teams: [...tt, ...hubT],
      nPlayers: names.base + hubP.length + fresh(tp, names.haveP, new Set(hubP.map((n) => pack.norm(n)))),
      nTeams: names.baseTeams + hubT.length + fresh(tt, names.haveT, new Set(hubT.map((n) => pack.norm(n)))),
    };
  }
  // hub: also everyone in your RL Career Hub save (each player is a few hundred lines)
  async studioLines(addonPack, names, opts = {}) {
    const caster = !!String(opts.caster || '').trim();
    const studio = require('./studio');
    const pick = this.studioPick(names, opts);
    const np = pick.nPlayers, nt = pick.nTeams;
    const full = studio.countLines(C.studioSpec(), new Array(np).fill(0), new Array(nt).fill('x').map((x, i) => x + i), 5, caster, !!opts.online);
    if (!addonPack) return full;
    if (!this.packs) await this.state();
    const k = (this.packs || []).find((p) => pack.norm(p.name) === pack.norm(addonPack));
    // (a caster name for a pack without its self-introductions: those lines too)
    const intros = caster && k && !k.caster ? Object.values(C.studioSpec().categories).filter((c) => c.fill === 'caster').reduce((s, c) => s + c.templates.length, 0) : 0;
    return Math.max(k ? k.missing : 0, full - (k ? k.lines : 0), 0) + intros;
  }
  // the line keys a pack (and its add-ons) already has, the way the studio writes them
  studioHave(name) {
    const normPy = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const keys = new Set();
    for (const z of this.zips || []) {
      if (pack.norm(z.man.name || '') !== pack.norm(name)) continue;
      for (const l of z.man.lines || []) keys.add(`${l.role}|${l.mood}|${normPy(l.text)}`);
    }
    return [...keys];
  }
  async studioStart(msg) {
    const cur = this.studioLatest();
    if (cur && !/^(finished|failed|cancelled)$/.test(cur.phase || '') && Date.now() - (cur.updated || 0) < 10 * 60000) return { ok: false, text: 'A voice pack is already being made.' };
    if (!msg.key) return { ok: false, text: 'Paste your RunPod API key first.' };
    if (!msg.consent) return { ok: false, text: 'Tick the box to confirm everyone in the clips agreed.' };
    const clips = msg.clips || {};
    for (const m of ['hype', 'lively', 'calm']) if (!clips[m] || !fs.existsSync(clips[m])) return { ok: false, text: `Pick the ${m} clip.` };
    const name = String(msg.name || '').trim().replace(/[<>:"/\\|?*]+/g, '');
    if (!name && !msg.addonPack) return { ok: false, text: 'Give the pack a name.' };
    // (a clip with a problem isn't refused here: the window says so and asks, and it's the user's call)
    if (!this.packs) await this.state();
    const names = this.studioNames();
    const est = this.lastEstimate || require('./studio').estimate(await this.studioLines(msg.addonPack, names), []);
    const cfg = loadConfig(this.dataDir, () => {});
    const job = {
      name: msg.addonPack || name, clips, texts: msg.texts || {}, consent: true, language: cfg.language || 'en',
      players: this.lastPick ? this.lastPick.players : [], teams: this.lastPick ? this.lastPick.teams : [], useDefaultNames: !(this.lastPick && this.lastPick.online), online: !!(this.lastPick && this.lastPick.online), perPlayer: 5,
      alreadyIn: msg.addonPack ? this.studioHave(msg.addonPack) : null,
      lines: est.lines, options: est.options, maxPrice: Number(msg.maxPrice) || 99, maxHours: est.best ? est.best.maxHours : 6,
      ref: `v${this.version}`, outDir: this.exeDir, created: new Date().toISOString(),
      copyTo: msg.copyTo && fs.existsSync(msg.copyTo) ? msg.copyTo : null,
      keepModel: msg.keepModel === true,
      whisperModel: this.whisperSize(msg.whisperModel),
      // 2.6: the caster introduces himself by name ("Hey everyone, Alex here.")
      caster: String(msg.caster || '').trim().slice(0, 40) || null, casterSay: String(msg.casterSay || '').trim().slice(0, 60) || null,
    };
    // the money: a prepaid account that can't cover it would stop halfway, and lose it all
    const bal = await new (require('./studio').RunPod)(msg.key).balance();
    const need = est.best ? est.best.cost * 1.15 : 0;
    if (bal && bal.prepaid && need && bal.amount < need) return { ok: false, text: `Your RunPod balance is $${bal.amount.toFixed(2)}, and this needs about $${est.best.cost.toFixed(2)}. Add some credit on runpod.io (Billing), then try again.` };
    const file = path.join(this.studioDir, `job-${Date.now()}.json`);
    fs.writeFileSync(file, JSON.stringify(job, null, 1));
    this.rememberClips(job.name, clips, job.texts, job.caster ? { name: job.caster, say: job.casterSay } : null);
    this.spawnStudio(file, msg.key);
    this.log(`Studio: making "${job.name}" (${est.lines} lines)`);
    return { ok: true, text: 'Started. You can close this window: it carries on, and the GPU is deleted when it\'s done.' };
  }
  // ---------------------------------------------------------------- 2.6.2: the queue
  // Several packs made one after another on one GPU (set up once, the voice model loaded once).
  // Kept in studio/queue.json, so it's still there when Settings is opened again.
  get queueFile() { return path.join(this.studioDir, 'queue.json'); }
  queue() { try { return JSON.parse(fs.readFileSync(this.queueFile, 'utf8')); } catch (e) { return []; } }
  saveQueue(q) { fs.writeFileSync(this.queueFile, JSON.stringify(q, null, 1)); }
  queueView(text, extra = {}) {
    const q = this.queue();
    return { t: 'studio-queue', text: text || '', lines: q.reduce((n, x) => n + (x.lines || 0), 0), ...extra,
      items: q.map((x) => ({ name: x.name, addon: !!x.addonPack, lines: x.lines, online: !!x.online, fromPack: !!x.fromPack,
        label: `${x.addonPack ? `New lines for ${x.name}` : `New pack: ${x.name}`}: about ${Number(x.lines || 0).toLocaleString('en-US')} lines${x.online ? ' (online play)' : ''}${x.fromPack ? ", clips from the pack's own lines" : ''}` })) };
  }
  // what's filled in on the Voice packs tab, as a queued pack (the same fields as "Make it")
  async queueAdd(msg) {
    const clips = msg.clips || {};
    for (const m of ['hype', 'lively', 'calm']) if (!clips[m] || !fs.existsSync(clips[m])) return { error: `Pick the ${m} clip.` };
    const name = String(msg.name || '').trim().replace(/[<>:"/\\|?*]+/g, '');
    if (!name && !msg.addonPack) return { error: 'Give the pack a name.' };
    if (!this.packs) await this.state();
    const names = this.studioNames();
    const opts = { hub: msg.hub === true, hubTeams: msg.hubTeams === true, extra: msg.extra, extraTeams: msg.extraTeams, caster: msg.caster, online: msg.online === true };
    const pick = this.studioPick(names, opts);
    const item = {
      name: msg.addonPack || name, addonPack: msg.addonPack || null, clips, texts: msg.texts || {},
      players: pick.players, teams: pick.teams, online: !!pick.online,
      lines: await this.studioLines(msg.addonPack, names, opts),
      caster: String(msg.caster || '').trim().slice(0, 40) || null, casterSay: String(msg.casterSay || '').trim().slice(0, 60) || null,
    };
    const q = this.queue().filter((x) => pack.norm(x.name) !== pack.norm(item.name)); // (the same pack twice: the newer one)
    q.push(item); this.saveQueue(q);
    return { text: `Added ${item.addonPack ? `new lines for ${item.name}` : `"${item.name}"`} to the queue.` };
  }
  // new lines for every pack here, each with its own clips (the ones it was made with, or, without
  // those, clips made from the pack's own lines), its caster name, and online or not as it was made
  async queueAll(msg) {
    await this.state();
    const names = this.studioNames(), kept = this.remembered();
    const q = this.queue(), have = new Set(q.map((x) => pack.norm(x.name)));
    const added = [], skipped = [];
    for (const p of this.packs || []) {
      if (p.language && p.language !== 'en') { skipped.push(`${p.name} (not English)`); continue; }
      if (have.has(pack.norm(p.name))) { skipped.push(`${p.name} (already queued)`); continue; }
      const r = kept[pack.norm(p.name)];
      const own = r && r.clips && ['hype', 'lively', 'calm'].every((m) => r.clips[m] && fs.existsSync(r.clips[m]));
      const caster = (r && r.caster && r.caster.name) || p.caster || null;
      const opts = { hub: msg.hub === true, hubTeams: msg.hubTeams === true, extra: msg.extra, extraTeams: msg.extraTeams, caster, online: p.online };
      const pick = this.studioPick(names, opts);
      const lines = await this.studioLines(p.name, names, opts);
      if (!lines) { skipped.push(`${p.name} (nothing missing)`); continue; }
      q.push({ name: p.name, addonPack: p.name, clips: own ? r.clips : null, fromPack: !own, texts: own ? (r.texts || {}) : {},
        players: pick.players, teams: pick.teams, online: !!p.online, lines, caster, casterSay: (r && r.caster && r.caster.say) || null });
      added.push(p.name);
    }
    this.saveQueue(q);
    return { text: `${added.length ? `Queued new lines for ${added.join(', ')}.` : 'No packs were added.'}${skipped.length ? ` Not added: ${skipped.join(', ')}.` : ''}` };
  }
  // the price of the whole queue on one GPU: the setup once, a few minutes more for each pack after
  // the first (its clips sent, the voice warmed up, the pack downloaded)
  async queueEstimate(msg) {
    const q = this.queue();
    if (!q.length) return { error: 'The queue is empty.' };
    if (!msg.key) return { error: 'Paste your RunPod API key first.' };
    const studio = require('./studio'), rp = new studio.RunPod(msg.key);
    let gpus, balance = null, vol = null, dcs = [];
    try { gpus = await rp.gpus(); balance = await rp.balance(); } catch (e) {
      return { error: e.status === 401 || e.status === 403 ? 'RunPod didn\'t accept that API key.' : `Couldn't reach RunPod: ${e.message}` };
    }
    const image = await studio.imageReady();
    try { vol = await rp.studioVolume(); } catch (e) {}
    if (vol && msg.keepModel) { try { dcs = await rp.dataCenters(); } catch (e) {} }
    const here = vol && msg.keepModel && dcs.length ? rp.inDc(vol.dc, gpus, dcs) : null;
    const per = 4 * (q.length - 1);
    const lines = q.reduce((n, x) => n + (x.lines || 0), 0);
    let est = studio.estimate(lines, here && here.length ? here : gpus, { setupMin: studio.setupMinutes({ image, kept: !!(here && here.length) }) + per });
    if (here && !here.length) est = studio.estimate(lines, gpus, { setupMin: studio.setupMinutes({ image }) + per });
    this.lastQueueEstimate = est;
    return { lines, count: q.length, best: est.best, why: est.why, balance: balance ? balance.amount : null,
      short: !!(balance && balance.prepaid && est.best && balance.amount < est.best.cost * 1.15), image };
  }
  async queueStart(msg) {
    const cur = this.studioLatest();
    if (cur && !/^(finished|failed|cancelled)$/.test(cur.phase || '') && Date.now() - (cur.updated || 0) < 10 * 60000) return { ok: false, text: 'A voice pack is already being made.' };
    const q = this.queue();
    if (!q.length) return { ok: false, text: 'The queue is empty.' };
    if (!msg.key) return { ok: false, text: 'Paste your RunPod API key first.' };
    if (!msg.consent) return { ok: false, text: 'Tick the box to confirm everyone in the clips agreed.' };
    const est = this.lastQueueEstimate;
    if (!est || !est.best) return { ok: false, text: 'Check the queue\'s price first.' };
    const bal = await new (require('./studio').RunPod)(msg.key).balance();
    if (bal && bal.prepaid && bal.amount < est.best.cost * 1.15) return { ok: false, text: `Your RunPod balance is $${bal.amount.toFixed(2)}, and the queue needs about $${est.best.cost.toFixed(2)}. Add some credit on runpod.io (Billing), then try again.` };
    if (!this.packs) await this.state();
    const cfg = loadConfig(this.dataDir, () => {});
    const stamp = Date.now(), files = [];
    for (const [i, x] of q.entries()) {
      let clips = x.clips, texts = x.texts || {};
      // (a pack without its clips kept: made from its own lines now)
      if (!clips) {
        const main = (this.zips || []).find((z) => !z.man.addon && pack.norm(z.man.name || '') === pack.norm(x.name));
        if (!main) return { ok: false, text: `Couldn't find the ${x.name} pack's zip next to the casters: take it out of the queue, or put the zip back.` };
        try {
          const r = await require('./packclips').clipsFromPack(main.file, path.join(this.studioDir, 'voices', `${pack.norm(x.name).replace(/\s+/g, '-') || 'pack'}-from-pack`), { log: (t) => this.log(t) });
          clips = r.clips; texts = r.texts;
        } catch (e) { return { ok: false, text: `Couldn't make clips for ${x.name} from its own lines (${e.message}). Take it out of the queue, or add it with its clips picked.` }; }
      }
      const job = {
        name: x.name, clips, texts, consent: true, language: cfg.language || 'en',
        players: x.players || [], teams: x.teams || [], useDefaultNames: !x.online, online: !!x.online, perPlayer: 5,
        alreadyIn: x.addonPack ? this.studioHave(x.addonPack) : null,
        lines: x.lines, options: est.options, maxPrice: Number(msg.maxPrice) || 99, maxHours: est.best.maxHours,
        ref: `v${this.version}`, outDir: this.exeDir, created: new Date().toISOString(),
        copyTo: msg.copyTo && fs.existsSync(msg.copyTo) ? msg.copyTo : null, keepModel: msg.keepModel === true,
        whisperModel: this.whisperSize(msg.whisperModel), caster: x.caster || null, casterSay: x.casterSay || null, noNotify: true,
      };
      const f = path.join(this.studioDir, `batch-${stamp}-pack${i + 1}.json`);
      fs.writeFileSync(f, JSON.stringify(job, null, 1));
      files.push(f);
      this.rememberClips(job.name, clips, texts, job.caster ? { name: job.caster, say: job.casterSay } : null);
    }
    const file = path.join(this.studioDir, `batch-${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify({ jobs: files, options: est.options, keepModel: msg.keepModel === true, maxPrice: Number(msg.maxPrice) || 99, created: new Date().toISOString() }, null, 1));
    this.saveQueue([]);
    this.spawnStudio(file, msg.key, [], '--studio-batch');
    this.log(`Studio: making a queue of ${q.length} packs (${est.lines} lines) on one GPU`);
    return { ok: true, text: `Started the queue: ${q.length} pack${q.length === 1 ? '' : 's'}, one after another on one GPU. You can close this window: it carries on, and the GPU is deleted when the last one's done.` };
  }
  // its own process, out of sight, so it carries on when this window closes; the key goes in its
  // environment, never on disk
  spawnStudio(file, key, more = [], mode = '--studio') {
    const exe = process.execPath;
    const args = [...(/node(\.exe)?$/i.test(exe) ? [process.argv[1]] : []), mode, file, '--data', this.dataDir, ...more];
    const { spawn } = require('child_process');
    spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, RLCC_RUNPOD_KEY: key } }).unref();
  }
  // 2.6: each pack's three clips, kept in the Casters folder, for its add-ons later (the voice has
  // to be cloned from the same clips, or the new lines sound like someone else)
  // (2.6.2: Casters\studio\voices\<pack>: hype/lively/calm clips, and the words said in each as
  // hype.txt etc. - edit a .txt and the window uses it the next time it opens)
  get voicesFile() { return path.join(this.studioDir, 'voices.json'); }
  remembered() {
    let all = {};
    try { all = JSON.parse(fs.readFileSync(this.voicesFile, 'utf8')); } catch (e) { return {}; }
    for (const v of Object.values(all)) {
      if (!v || !v.clips) continue;
      v.texts = v.texts || {};
      for (const m of ['hype', 'lively', 'calm']) {
        if (!v.clips[m]) continue;
        const f = path.join(path.dirname(v.clips[m]), m + '.txt');
        try { const t = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim(); if (t) v.texts[m] = t; } catch (e) {}
      }
    }
    return all;
  }
  rememberClips(name, clips, texts, caster) {
    try {
      const key = pack.norm(name);
      const dir = path.join(this.studioDir, 'voices', key.replace(/\s+/g, '-') || 'pack');
      fs.mkdirSync(dir, { recursive: true });
      const kept = {}, fresh = {};
      for (const m of ['hype', 'lively', 'calm']) {
        const to = path.join(dir, m + (path.extname(clips[m]) || '.wav').toLowerCase());
        if (path.resolve(clips[m]) !== path.resolve(to)) { fs.copyFileSync(clips[m], to); fresh[m] = true; }
        kept[m] = to;
      }
      // (2.6.2: and the words in each clip, next to it; a new clip without its words loses the old ones)
      for (const m of ['hype', 'lively', 'calm']) {
        const t = String((texts || {})[m] || '').trim(), f = path.join(dir, m + '.txt');
        if (t) fs.writeFileSync(f, t + '\r\n');
        else if (fresh[m]) try { fs.rmSync(f, { force: true }); } catch (e) {}
      }
      const all = this.remembered();
      all[key] = { name, clips: kept, texts: texts || {}, ...(caster || (all[key] && all[key].caster) ? { caster: caster || all[key].caster } : {}) };
      fs.writeFileSync(this.voicesFile, JSON.stringify(all, null, 1));
    } catch (e) { this.log(`Studio: couldn't keep the clips: ${e.message}`); }
  }
  // Google Drive and OneDrive: their folders on this PC
  cloudFolders() {
    const out = [];
    const add = (name, dir) => { if (dir && fs.existsSync(dir) && !out.some((x) => path.resolve(x.path).toLowerCase() === path.resolve(dir).toLowerCase())) out.push({ name, path: dir }); };
    add('OneDrive', process.env.OneDriveConsumer); add('OneDrive', process.env.OneDrive); add('OneDrive (work)', process.env.OneDriveCommercial);
    const home = process.env.USERPROFILE || require('os').homedir();
    add('Google Drive', path.join(home, 'My Drive')); add('Google Drive', path.join(home, 'Google Drive'));
    if (process.platform === 'win32') for (const l of 'DEFGHIJKLMNOPQRSTUVWXYZ') { add('Google Drive', `${l}:\\My Drive`); add('Google Drive', `${l}:\\Google Drive`); }
    // not here: say how to get it (Google Drive for desktop makes a G: drive that uploads what's put in it)
    if (!out.some((x) => x.name === 'Google Drive')) {
      const installed = !!process.env.LOCALAPPDATA && fs.existsSync(path.join(process.env.LOCALAPPDATA, 'Google', 'DriveFS'));
      out.push({ name: 'Google Drive', path: null, missing: installed ? 'off' : 'none' });
    }
    return out;
  }
  studioLatest() {
    let files = [];
    try { files = fs.readdirSync(this.studioDir).filter((f) => /^(job|batch)-\d+\.json$/.test(f)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0])); } catch (e) {}
    const f = files[files.length - 1];
    if (!f) return null;
    const base = path.join(this.studioDir, f.replace(/\.json$/, ''));
    let st = {};
    try { st = JSON.parse(fs.readFileSync(base + '.status.json', 'utf8')); st.updated = fs.statSync(base + '.status.json').mtimeMs; } catch (e) { st = { phase: 'starting', message: 'Starting...', updated: Date.now() }; }
    let job = {};
    try { job = JSON.parse(fs.readFileSync(base + '.json', 'utf8')); } catch (e) {}
    delete st.token; delete st.base; // (the GPU's pass: only the job needs it)
    if (job.jobs) return { ...st, batch: true, name: `The queue (${job.jobs.length} pack${job.jobs.length === 1 ? '' : 's'})`, cancelFile: base + '.cancel', jobFile: base + '.json' };
    return { ...st, name: job.name, lines: job.lines, cancelFile: base + '.cancel', jobFile: base + '.json' };
  }

  async handle(msg) {
    const send = this.send;
    try {
      switch (msg && msg.cmd) {
        case 'state': return send(await this.state());
        // 2.6.2: the Rocket League folder: where it is, or the one picked
        case 'rl-find': {
          const r = require('./rlsetup').searchRocketLeague(String(msg.configured || ''));
          return send({ t: 'rl-dir', ...r, configured: String(msg.configured || '') });
        }
        case 'rl-auto': {
          saveConfig(this.dataDir, { rocketLeagueDir: '' }, this.log);
          const r = require('./rlsetup').searchRocketLeague('');
          return send({ t: 'rl-dir', ...r, configured: '', saved: true });
        }
        case 'rl-pick': {
          const rl = require('./rlsetup');
          const dir = rl.rlDirFrom(msg.path);
          if (!dir) return send({ t: 'rl-picked', ok: false, path: String(msg.path || '') });
          saveConfig(this.dataDir, { rocketLeagueDir: dir }, this.log);
          // and its match data switched on now, so the casters hear the next match
          let on = null;
          if (process.platform === 'win32') {
            try {
              const r = rl.enableStatsApi({ rlDir: dir, dataDir: this.dataDir, log: this.log });
              on = { ok: !!r.ok, changed: !!r.changed, running: !!r.changed && rl.rocketLeagueRunning() };
            } catch (e) { on = { error: e.message }; }
          }
          return send({ t: 'rl-picked', ok: true, dir, on });
        }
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
        // ---- 2.6: update the casters: download the new Setup, and once this window has closed,
        // install it over this copy, silently, and open the settings again
        case 'update': {
          if (this.busy) return send({ t: 'error', text: 'Wait for the last job to finish.' });
          if (process.platform !== 'win32') return send({ t: 'done', op: 'update', ok: false, text: 'Updating from here works on Windows.' });
          const name = path.basename(String(msg.file || '')).replace(/[<>:"/\\|?*]+/g, '');
          if (!/^https:\/\/github\.com\/adpulsipher\/rl-casters-engine\/releases\/download\//.test(String(msg.url || '')) || !/^RL[ .]Career[ .]Casters[ .]Setup[ .].*\.exe$/i.test(name)) return send({ t: 'error', text: 'That is not the casters\' Setup from GitHub.' });
          this.busy = true;
          const dest = path.join(this.dataDir, name);
          try {
            const total = Number(msg.bytes) || 0;
            await download(msg.url, dest, {
              onProgress: (got, all) => {
                const n = all || total;
                send({ t: 'progress', op: 'update', text: `Downloading the update: ${Math.round(got / 1e6)} of ${Math.round(n / 1e6) || '?'} MB`, pct: n ? Math.min(100, Math.round((got / n) * 100)) : -1 });
              },
            });
            if (total && fs.statSync(dest).size !== total) throw new Error('the download was cut short');
            startUpdater({ setup: dest, exeDir: this.exeDir, waitFor: [process.pid, Number(msg.windowPid) || 0].filter(Boolean), log: this.log });
            send({ t: 'done', op: 'update', ok: true, restart: true, text: 'Installing the update: the settings open again when it\'s done.' });
          } catch (e) {
            send({ t: 'done', op: 'update', ok: false, text: `Couldn't download the update: ${e.message}` });
          } finally { this.busy = false; }
          return null;
        }
        // ---- 2.6: make a voice pack (app/studio.js)
        case 'studio-info': {
          const n = this.studioNames();
          const voices = Object.values(this.remembered()).filter((v) => v.clips && ['hype', 'lively', 'calm'].every((m) => fs.existsSync(v.clips[m])));
          return send({ t: 'studio-info', hubPlayers: n.extraPlayers.length, hubTeams: n.extraTeams.length, players: n.base, teams: n.baseTeams, job: this.studioLatest(), voices, clouds: this.cloudFolders() });
        }
        // 2.6: the clips, checked on this PC before anything is rented
        // 2.6: clips for an add-on from the pack's own lines (the clips it was made from are gone)
        case 'studio-pack-clips': {
          const zips = await pack.findPackZips(this.dirs);
          const main = zips.find((z) => !z.man.addon && pack.norm(z.man.name || '') === pack.norm(msg.pack || ''));
          if (!main) return send({ t: 'studio-pack-clips', error: `Couldn't find the ${msg.pack} pack's zip next to the casters.` });
          const out = path.join(this.studioDir, 'voices', `${pack.norm(msg.pack).replace(/\s+/g, '-') || 'pack'}-from-pack`);
          try {
            const r = await require('./packclips').clipsFromPack(main.file, out, { log: (s) => this.log(s) });
            return send({ t: 'studio-pack-clips', clips: r.clips, texts: r.texts });
          } catch (e) { return send({ t: 'studio-pack-clips', error: `Couldn't make clips from the pack: ${e.message}` }); }
        }
        // 2.6: Settings > More > Writing down voice pack clips
        case 'whisper-info': return send({ t: 'whisper-info', ...this.whisperInfo() });
        case 'whisper-delete': {
          const d = require('./download'), size = this.whisperSize(msg.size), root = path.join(this.dataDir, 'model');
          const dir = path.join(root, d.MODELS[`whisper-${size}`].name);
          try {
            if (this.whisperEngine() === 'whispercpp') { fs.rmSync(d.ggmlFile(root, size), { force: true }); fs.rmSync(d.ggmlFile(root, size) + '.part', { force: true }); }
            else { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(dir + '.tar.bz2', { force: true }); }
            this.log(`Settings: deleted Whisper ${size}`);
          } catch (e) { return send({ t: 'whisper-info', ...this.whisperInfo(), text: `Couldn't delete it: ${e.message}` }); }
          return send({ t: 'whisper-info', ...this.whisperInfo(), text: `Deleted Whisper ${d.WHISPER[size].label}. It's downloaded again when it's next needed.` });
        }
        case 'whisper-get':
        case 'whisper-check': {
          const d = require('./download'), tr = require('./transcribe'), size = this.whisperSize(msg.size);
          const modelRoot = path.join(this.dataDir, 'model'), m = d.MODELS[`whisper-${size}`];
          const say = (text, extra = {}) => send({ t: 'whisper-info', ...this.whisperInfo(), busy: !extra.done, text, ...extra });
          const cpp = this.whisperEngine() === 'whispercpp';
          (async () => {
            let lastPct = -1;
            const onProgress = (n, total) => { const p = total ? Math.floor((n / total) * 100) : 0; if (p !== lastPct) { lastPct = p; say(`Downloading: ${Math.round(n / 1e6)} of ${Math.round(total / 1e6)} MB...`); } };
            const log = (s) => { this.log(s); if (/Unpacking/.test(s)) say('Unpacking (a few minutes)...'); };
            try {
              if (cpp) await d.ensureWhisperCpp({ modelRoot, size, log, onProgress });
              else await d.ensureModel({ which: `whisper-${size}`, modelRoot, requireFrom: require, log, onProgress });
            } catch (e) { return say(`Couldn't download it: ${e.message}`, { done: true, ok: false }); }
            if (msg.cmd === 'whisper-get') return say(`Whisper ${d.WHISPER[size].label} is installed.`, { done: true, ok: true });
            // the check: listen to a known recording (a LibriSpeech sentence) the way a voice pack
            // clip is, as a program of its own
            say('Checking: loading it and listening to a test recording...');
            const clip = path.join(__dirname, 'whisper-test.wav');
            const expect = 'after early nightfall the yellow lamps would light up here and there the squalid quarter of the brothels';
            const t0 = Date.now(), ms = size === 'medium.en' ? 300000 : 150000;
            try {
              const got = cpp
                ? await tr.whisperCpp({ test: clip }, { modelRoot, dataDir: this.dataDir, size, ms, log: (s) => this.log(s) })
                : await tr.transcribeApart({ test: clip }, { modelRoot, dataDir: this.dataDir, engine: 'whisper', size, ms, log: (s) => this.log(s) });
              const secs = ((Date.now() - t0) / 1000).toFixed(1), heard = got.test || '';
              const w = (s) => s.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
              const want = w(expect), have = new Set(w(heard));
              const good = want.filter((x) => have.has(x)).length / want.length >= 0.7;
              say(`${good ? 'It works' : 'It runs, but it heard the test recording wrong'} (${secs} s). Heard: "${heard || '(nothing)'}"`, { done: true, ok: good });
            } catch (e) {
              say(`It doesn't work on this PC: ${e.message}. casters.log has the details. Try another size, or Delete it and download it again.`, { done: true, ok: false });
            }
          })().catch((e) => this.log(`Settings: Whisper: ${e.message}`));
          return;
        }
        case 'studio-clips': {
          // (M4A, FLAC, OGG...: read with ffmpeg, fetched the first time; its download shows under the clips)
          const ct = require('./cliptest');
          let lastPct = -1;
          ct.useFfmpeg({ modelRoot: path.join(this.dataDir, 'model'), log: (s) => this.log(s), onProgress: (n, total) => { const p = total ? Math.floor((n / total) * 100) : 0; if (p !== lastPct) { lastPct = p; send({ t: 'studio-heard', progress: `Getting ffmpeg, to read this kind of clip (one time only): ${Math.round(n / 1e6)} of ${Math.round(total / 1e6)} MB...` }); } } });
          ct.checkClips(msg.clips || {}).then((result) => send({ t: 'studio-clips', result })).catch((e) => this.log(`Settings: clip check: ${e.message}`));
          return; // (not waited on: a first ffmpeg download mustn't hold up the window)
        }
        // 2.6: what's said in the clips, written down here as soon as they're picked, so it can be
        // checked before anything is rented (Whisper, downloaded once; then the line checker's)
        case 'studio-transcribe': {
          const clips = Object.fromEntries(Object.entries(msg.clips || {}).filter(([, f]) => f && fs.existsSync(f)));
          if (!Object.keys(clips).length) return send({ t: 'studio-heard', texts: {}, failed: [] });
          this.hearing = (this.hearing || Promise.resolve()).then(async () => {
            const tr = require('./transcribe');
            const modelRoot = path.join(this.dataDir, 'model');
            const size = this.whisperSize(msg.size);
            let lastPct = -1;
            send({ t: 'studio-heard', progress: 'Writing down what you say...' });
            let got = {};
            try {
              got = await tr.writeDownClips(clips, {
                modelRoot, dataDir: this.dataDir, size,
                log: (s) => { this.log(s); if (/Unpacking/.test(s)) send({ t: 'studio-heard', progress: 'Unpacking the speech recognizer (one time only, a few minutes)...' }); },
                onProgress: (n, total) => {
                  const pct = total ? Math.floor((n / total) * 100) : 0;
                  if (pct !== lastPct) { lastPct = pct; send({ t: 'studio-heard', progress: `Getting the speech recognizer (one time only): ${Math.round(n / 1e6)} of ${Math.round(total / 1e6)} MB...` }); }
                },
              });
            } catch (e) { this.log(`Studio: writing down the clips: ${e.message}`); }
            const failed = Object.keys(clips).filter((m) => !got[m]);
            send({ t: 'studio-heard', texts: got, failed });
          }).catch((e) => this.log(`Studio: writing down the clips: ${e.message}`));
          return; // (not waited on: the window carries on meanwhile)
        }
        // the pack was made but didn't download: fetch it again from the GPU that still has it
        case 'studio-resume': {
          const j = this.studioLatest();
          if (!j || j.phase !== 'download-failed') return send({ t: 'studio-status', job: j });
          if (!msg.key) return send({ t: 'error', text: 'Paste your RunPod API key first.' });
          this.spawnStudio(j.jobFile, msg.key, ['--resume']);
          return send({ t: 'studio-status', job: { ...j, phase: 'downloading', message: 'Downloading your pack again...' } });
        }
        case 'studio-estimate': {
          if (!msg.key) return send({ t: 'studio-estimate', error: 'Paste your RunPod API key first.' });
          const studio = require('./studio');
          const names = this.studioNames();
          const opts = { hub: msg.hub === true, hubTeams: msg.hubTeams === true, extra: msg.extra, extraTeams: msg.extraTeams, caster: msg.caster, online: msg.online === true };
          const hub = opts.hub || opts.hubTeams;
          const pick = this.studioPick(names, opts);
          const lines = await this.studioLines(msg.addonPack, names, opts);
          const withoutHub = hub ? await this.studioLines(msg.addonPack, names, { ...opts, hub: false, hubTeams: false }) : lines;
          let gpus, balance = null, vol = null, dcs = [];
          const rp = new studio.RunPod(msg.key);
          try { gpus = await rp.gpus(); balance = await rp.balance(); } catch (e) {
            return send({ t: 'studio-estimate', error: e.status === 401 || e.status === 403 ? 'RunPod didn\'t accept that API key.' : `Couldn't reach RunPod: ${e.message}` });
          }
          // 2.6: the studio image (setup already done) and the storage (the model kept)
          const image = await studio.imageReady();
          try { vol = await rp.studioVolume(); } catch (e) {}
          if (vol && msg.keepModel) { try { dcs = await rp.dataCenters(); } catch (e) {} }
          const here = vol && msg.keepModel && dcs.length ? rp.inDc(vol.dc, gpus, dcs) : null;
          const setupMin = studio.setupMinutes({ image, kept: !!(vol && msg.keepModel && here && here.length) });
          let est = studio.estimate(lines, here && here.length ? here : gpus, { setupMin });
          // (none free where the storage is: the job goes elsewhere without it, so price that)
          const away = !!(here && !here.length);
          if (away) est = studio.estimate(lines, gpus, { setupMin: studio.setupMinutes({ image }) });
          this.lastEstimate = est; this.lastPick = pick;
          this.log(`Studio price: ${lines} lines (${withoutHub} without the RL Career Hub players); cards listed: ${gpus.map((g) => `${g.name} ${g.cloud} $${g.price} ${g.availability}`).join(', ') || 'none'}`);
          return send({
            t: 'studio-estimate', lines, withoutHub, hub, why: est.why, best: est.best, options: est.options.slice(0, 6),
            players: pick.nPlayers, teams: pick.nTeams, online: !!pick.online,
            hubPlayers: names.extraPlayers.length, hubTeams: names.extraTeams.length,
            balance: balance ? balance.amount : null, short: !!(balance && balance.prepaid && est.best && balance.amount < est.best.cost * 1.15),
            image, setupMin, storage: vol ? { id: vol.id, dc: vol.dc, size: vol.size || studio.VOLUME_GB, month: Math.round((vol.size || studio.VOLUME_GB) * studio.VOLUME_PRICE * 100) / 100 } : null,
            storageAway: away, storageNew: { size: studio.VOLUME_GB, month: Math.round(studio.VOLUME_GB * studio.VOLUME_PRICE * 100) / 100 },
          });
        }
        // 2.6: the storage deleted (and the voice model on it), from Settings
        case 'studio-storage-delete': {
          if (!msg.key) return send({ t: 'studio-storage', error: 'Paste your RunPod API key first.' });
          const studio = require('./studio');
          const rp = new studio.RunPod(msg.key);
          try {
            const vol = await rp.studioVolume();
            if (!vol) return send({ t: 'studio-storage', ok: true, text: 'There is no storage to delete.' });
            const cur = this.studioLatest();
            if (cur && !/^(finished|failed|cancelled)$/.test(cur.phase || '') && cur.storage) return send({ t: 'studio-storage', error: 'A voice pack is being made with the storage: wait until it\'s done.' });
            await rp.deleteVolume(vol.id);
            this.log(`Studio: deleted the storage ${vol.id} (${vol.dc})`);
            return send({ t: 'studio-storage', ok: true, text: `Deleted your storage (${vol.size || studio.VOLUME_GB} GB in ${vol.dc}). Nothing more is charged for it.` });
          } catch (e) {
            return send({ t: 'studio-storage', error: `Couldn't delete the storage: ${e.message}. Delete it on runpod.io > Storage.` });
          }
        }
        // 2.6.2: the queue
        case 'studio-queue': return send(this.queueView());
        case 'studio-queue-add': { const r = await this.queueAdd(msg); return send(this.queueView(r.text, r.error ? { error: r.error } : {})); }
        case 'studio-queue-all': { const r = await this.queueAll(msg); return send(this.queueView(r.text)); }
        case 'studio-queue-remove': {
          const q = this.queue(); const i = Number(msg.index);
          if (i >= 0 && i < q.length) q.splice(i, 1);
          this.saveQueue(q); return send(this.queueView());
        }
        case 'studio-queue-clear': this.saveQueue([]); return send(this.queueView());
        case 'studio-queue-estimate': return send({ t: 'studio-queue-estimate', ...(await this.queueEstimate(msg)) });
        case 'studio-queue-start': {
          const r = await this.queueStart(msg);
          send(this.queueView());
          return send({ t: 'studio-started', ok: !!r.ok, text: r.text, job: this.studioLatest() });
        }
        case 'studio-start': {
          const job = await this.studioStart(msg);
          return send({ t: 'studio-started', ok: !!job.ok, text: job.text, job: this.studioLatest() });
        }
        // 2.6: Test: the start of the demo match with the settings on the screen, saved or not
        case 'test': {
          if (this.testRun) { try { this.testRun.kill(); } catch (e) {} this.testRun = null; }
          if (msg.stop) return send({ t: 'test-done', stopped: true });
          const over = {};
          for (const k of KEYS) if (msg.config && msg.config[k] !== undefined && msg.config[k] !== null) over[k] = msg.config[k];
          const file = path.join(this.dataDir, 'test-settings.json');
          fs.writeFileSync(file, JSON.stringify(over));
          const exe = process.execPath;
          const args = [...(/node(\.exe)?$/i.test(exe) ? [process.argv[1]] : []), '--test', '--exit', '--try', file, '--data', this.dataDir];
          const { spawn } = require('child_process');
          const child = spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
          this.testRun = child;
          let last = '';
          const lines = (b) => { for (const l of String(b).split(/\r?\n/)) if (l.trim()) last = l.trim(); };
          child.stdout.on('data', lines); child.stderr.on('data', lines);
          child.on('exit', (code) => { if (this.testRun === child) this.testRun = null; send({ t: 'test-done', code, text: code ? last : '' }); });
          return send({ t: 'test', ok: true });
        }
        case 'studio-status': {
          const j = this.studioLatest();
          // 2.6: the words written down from the clips, kept with them for the pack's add-ons later
          if (j && j.texts && j.name && !this.textsKept) {
            const r = this.remembered()[pack.norm(j.name)];
            if (r && ['hype', 'lively', 'calm'].some((m) => !String((r.texts || {})[m] || '').trim() && j.texts[m])) {
              this.textsKept = true;
              this.rememberClips(j.name, r.clips, { ...j.texts, ...Object.fromEntries(Object.entries(r.texts || {}).filter(([, v]) => String(v || '').trim())) });
            }
          }
          return send({ t: 'studio-status', job: j });
        }
        case 'studio-cancel': {
          const j = this.studioLatest();
          if (j && j.cancelFile) fs.writeFileSync(j.cancelFile, 'cancel');
          // 2.6: a job that doesn't answer Stop within 8 seconds (stuck) is ended from here, and its
          // GPU, if it has one, deleted from here too
          // (a job from before 2.6.0 test 17 has no pid: stuck for 2 minutes with no GPU, it's let go)
          if (j && !j.pid && !j.pod && !/^(finished|failed|cancelled|download-failed)$/.test(j.phase || '') && Date.now() - (j.updated || 0) > 120000) {
            const sf = j.jobFile.replace(/\.json$/, '.status.json');
            try { const st = JSON.parse(fs.readFileSync(sf, 'utf8')); fs.writeFileSync(sf, JSON.stringify({ ...st, phase: 'cancelled', message: 'Stopped (no GPU was rented).', token: null }, null, 1)); } catch (e) {}
          }
          if (j && j.pid && !/^(finished|failed|cancelled|download-failed)$/.test(j.phase || '')) {
            const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
            for (let i = 0; i < 16 && alive(j.pid); i++) {
              await new Promise((r) => setTimeout(r, 500));
              const now = this.studioLatest();
              if (now && /^(finished|failed|cancelled)$/.test(now.phase || '')) break;
            }
            const now = this.studioLatest();
            if (alive(j.pid) && now && !/^(finished|failed|cancelled)$/.test(now.phase || '')) {
              try { process.kill(j.pid); } catch (e) {}
              let gone = !now.pod;
              if (now.pod && msg.key) { try { gone = await new (require('./studio').RunPod)(msg.key).deletePod(now.pod); } catch (e) {} }
              const sf = j.jobFile.replace(/\.json$/, '.status.json');
              try { const st = JSON.parse(fs.readFileSync(sf, 'utf8')); fs.writeFileSync(sf, JSON.stringify({ ...st, phase: 'cancelled', message: gone ? 'Stopped.' + (now.pod ? ' The GPU was deleted.' : '') : 'Stopped. Check runpod.io > Pods that the GPU is gone.', token: null, deleted: gone }, null, 1)); } catch (e) {}
              this.log(`Studio: the job didn't answer Stop: ended it${now.pod ? (gone ? ' and deleted its GPU' : `; pod ${now.pod} may still be running`) : ''}`);
            }
          }
          // a pack that didn't download: nothing is running, so the GPU is deleted from here
          if (j && j.phase === 'download-failed' && j.pod && msg.key) {
            let gone = false;
            try { gone = await new (require('./studio').RunPod)(msg.key).deletePod(j.pod); } catch (e) {}
            const sf = j.jobFile.replace(/\.json$/, '.status.json');
            try { const st = JSON.parse(fs.readFileSync(sf, 'utf8')); fs.writeFileSync(sf, JSON.stringify({ ...st, phase: 'cancelled', message: gone ? 'Let go. The GPU was deleted.' : 'Let go. Check runpod.io > Pods that the GPU is gone.', token: null, deleted: gone }, null, 1)); } catch (e) {}
          }
          return send({ t: 'studio-status', job: this.studioLatest() });
        }
        case 'quit': if (this.testRun) { try { this.testRun.kill(); } catch (e) {} } return null;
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
// 2.6: a hidden PowerShell that waits for Settings (and this engine) to close, runs the new Setup
// silently over this copy (/S, /D=this folder), and opens Settings again. If the casters are
// running, Setup can't replace them: it says so and leaves everything as it was.
function startUpdater({ setup, exeDir, waitFor, log = () => {} }) {
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const ps = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `foreach ($id in @(${waitFor.join(',')})) { $p = Get-Process -Id $id; if ($p) { $p.WaitForExit(30000) | Out-Null } }`,
    'Start-Sleep -Milliseconds 800',
    `$r = Start-Process -FilePath ${q(setup)} -ArgumentList ('/S /D=' + ${q(exeDir)}) -Wait -PassThru`,
    `$s = Join-Path ${q(exeDir)} 'RL Career Casters Settings.exe'`,
    "if ($r.ExitCode -ne 0) { Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('The update didn''t install (RL Career Casters may be running). Close the casters and try Update now again.', 'RL Career Casters') | Out-Null }"
      + ` else { Remove-Item -LiteralPath ${q(setup)} -Force }`,
    'if (Test-Path -LiteralPath $s) { Start-Process -FilePath $s }',
  ].join('\n');
  const { spawn } = require('child_process');
  log(`Updating with ${path.basename(setup)} once Settings has closed.`);
  // (encoded: nothing in the paths can upset the command line)
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
    { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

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
