// RL Career Casters: make a voice pack (2.6). "Make a voice pack" in Settings, with the person's own
// RunPod key: the casters rent a GPU, the studio (studio/agent.py, cloned from GitHub onto the
// pod) records every line from their three clips, the pack comes back next to the exe, and the
// GPU is deleted. Nobody has to open a terminal on the pod.
//
// The job runs in its own hidden process ("RL Career Casters.exe --studio <job.json>"), so it
// carries on when Settings is closed. It writes where it's up to into <job>.status.json, which
// Settings shows; a <job>.cancel file stops it. Whatever happens, it deletes the pod at the end,
// and the pod deletes itself too if this PC stops checking in (agent.py).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const API = process.env.RLCC_RUNPOD_API || 'https://api.runpod.io/v2';
const REPO = 'https://github.com/adpulsipher/rl-casters-engine';
const IMAGE = 'runpod/pytorch:2.8.0-py3.11-cuda12.8.1-cudnn-devel-ubuntu22.04';
// 2.6: the studio's own image, IMAGE with setup.sh already run (studio/Dockerfile, built by
// .github/workflows/studio-image.yml), tagged with studio/SETUP_ID. Used when it's published.
const STUDIO_IMAGE = 'ghcr.io/adpulsipher/rl-casters-studio';
const SETUP_ID = 'vllm0.32.0-omni0.32.0-1';
// 2.6: "Keep the voice model on RunPod storage": one network volume, found again by its name
const VOLUME_NAME = 'RL Career Casters studio';
const VOLUME_GB = 60;                 // the model (about 40 GB), the line checker, vLLM's caches
const VOLUME_PRICE = 0.07;            // $ a GB a month (RunPod standard storage, under 1 TB)
const PORT = 8080;
// minutes before the first line: setup.sh, then the model download (or loading it from storage)
const SETUP_MIN = 25;
const setupMinutes = ({ image = false, kept = false } = {}) => (image ? (kept ? 8 : 15) : SETUP_MIN);
const AVAIL = { HIGH: 3, MEDIUM: 2, LOW: 1 };
// The only cards it rents: ones Drama 3 (through vLLM-Omni, CUDA 12.8) runs on with room for the
// codec and the line checker beside it, 80 GB or more. Not "any GPU, cheapest first": the
// cheapest of these. perMin: lines a minute; concurrency: lines in flight at once (48 was tuned
// on the H200's 141 GB; an 80 GB H100 does best around 16, studio/README.md).
const MIN_GB = 80;
const GPUS = [
  { id: 'NVIDIA H200', perMin: 190, concurrency: 48 },
  { id: 'NVIDIA H100 80GB HBM3', perMin: 150, concurrency: 16 },
  { id: 'NVIDIA H100 NVL', perMin: 145, concurrency: 16 },
  { id: 'NVIDIA H100 PCIe', perMin: 120, concurrency: 16 },
];

// ------------------------------------------------------------------ RunPod
class RunPod {
  constructor(key) { this.key = key; }
  async req(method, p, body) {
    const r = await fetch(API + p, {
      method, headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000),
    });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = { text }; }
    if (!r.ok) {
      const e = new Error(`RunPod: ${(data && (data.detail || data.title || data.error || data.text)) || r.status}`);
      e.status = r.status; e.data = data;
      throw e;
    }
    return data;
  }
  // the cards that can run the studio, with their price and whether there are any free now
  async gpus() {
    // stock differs by cloud, so one read for each (the catalog's own shape: gpus[], price.{secure,community})
    const out = [];
    for (const cloud of ['SECURE', 'COMMUNITY']) {
      const d = await this.req('GET', `/catalog/gpus?include=AVAILABILITY&product=POD&cloud=${cloud}&minCudaVersion=12.8&limit=100`);
      const list = (d && (d.gpus || (Array.isArray(d) ? d : []))) || [];
      for (const g of GPUS) {
        const c = list.find((x) => x.id === g.id);
        if (!c || !c.price || (c.memory && c.memory < MIN_GB)) continue;
        const price = cloud === 'SECURE' ? c.price.secure : c.price.community;
        const ok = cloud === 'SECURE' ? c.secure : c.community;
        if (ok && price > 0) out.push({ ...g, name: c.name || g.id, cloud, price, availability: c.availability || 'UNKNOWN' });
      }
    }
    return out;
  }
  // the account's money: { amount, prepaid }, or null if this key can't read it
  async balance() {
    try { const b = await this.req('GET', '/billing/balance'); return b && typeof b.balanceAmount === 'number' ? { amount: b.balanceAmount, prepaid: b.billingMode !== 'POSTPAID' } : null; } catch (e) { return null; }
  }
  createPod(body) { return this.req('POST', '/pods', body); }
  // 2.6: the storage for the voice model
  async volumes() { const d = await this.req('GET', '/network-volumes?limit=100'); return (d && (d.networkVolumes || (Array.isArray(d) ? d : []))) || []; }
  async studioVolume() {
    const v = (await this.volumes()).find((x) => x.name === VOLUME_NAME);
    return v ? { id: v.id, dc: v.dataCenterId || v.dataCenter || (v.dataCenter && v.dataCenter.id), size: v.size } : null;
  }
  createVolume(dc) { return this.req('POST', '/network-volumes', { name: VOLUME_NAME, size: VOLUME_GB, dataCenter: dc }); }
  deleteVolume(id) { return this.req('DELETE', `/network-volumes/${id}`); }
  async dataCenters() {
    const d = await this.req('GET', '/catalog/datacenters?include=GPU_AVAILABILITY&networkVolumeTypes=STANDARD&limit=100');
    return (d && (d.dataCenters || (Array.isArray(d) ? d : []))) || [];
  }
  // the studio's cards free in one data center (Secure Cloud only: storage only mounts there)
  inDc(dc, gpus, dcs) {
    const c = dcs.find((x) => x.id === dc);
    const free = new Map(((c && c.gpuAvailability) || []).map((g) => [g.id, g.availability]));
    return gpus.filter((g) => g.cloud === 'SECURE' && AVAIL[free.get(g.id)]).map((g) => ({ ...g, availability: free.get(g.id) }));
  }
  // where to make the storage: the data center with the most of the studio's cards free, the
  // cheapest one first
  bestDc(gpus, dcs) {
    const secure = gpus.filter((g) => g.cloud === 'SECURE').sort((a, b) => a.price - b.price);
    let best = null;
    for (const c of dcs) {
      if (!(c.networkVolumeTypes || ['STANDARD']).includes('STANDARD')) continue;
      const here = new Map((c.gpuAvailability || []).map((g) => [g.id, AVAIL[g.availability] || 0]));
      const score = secure.reduce((s, g, i) => s + (here.get(g.id) || 0) * (secure.length - i), 0);
      if (score > 0 && (!best || score > best.score || (score === best.score && c.region === 'NORTH_AMERICA' && best.region !== 'NORTH_AMERICA'))) best = { id: c.id, score, region: c.region };
    }
    return best && best.id;
  }
  getPod(id) { return this.req('GET', `/pods/${id}`); }
  async deletePod(id) {
    try { await this.req('DELETE', `/pods/${id}`); } catch (e) { if (e.status !== 404) throw e; }
    // gone means 404 (or TERMINATED on the way)
    for (let i = 0; i < 10; i++) {
      try { const p = await this.getPod(id); if (p && p.status === 'TERMINATED') return true; } catch (e) { if (e.status === 404) return true; }
      await sleep(3000);
    }
    return false;
  }
}

// 2.6: is the studio's own image published (and public)? Asked the way RunPod pulls it: GitHub's
// registry, with no account
async function imageReady(tag = SETUP_ID) {
  if (process.env.RLCC_STUDIO_IMAGE_READY) return process.env.RLCC_STUDIO_IMAGE_READY === '1';
  const repo = STUDIO_IMAGE.replace(/^ghcr\.io\//, '');
  try {
    const t = await fetch(`https://ghcr.io/token?scope=repository:${repo}:pull`, { signal: AbortSignal.timeout(15000) });
    if (!t.ok) return false;
    const { token } = await t.json();
    const r = await fetch(`https://ghcr.io/v2/${repo}/manifests/${tag}`, {
      method: 'HEAD', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json' },
    });
    return r.ok;
  } catch (e) { return false; }
}

// ------------------------------------------------------------------ how big, how long, how much
// the studio's own count (studio_cloud.py expand), for the price before anything is rented
// 2.6: "Online play only" leaves out the lines about an RL Career Hub season (the same rule as
// CAREER_CATS / CAREER_FILLS in studio/studio_cloud.py: a test checks they match)
const CAREER_CATS = /^(intro_(major|regional|worlds)|stage_|series_|season_|table_|drift_(season|table|bracket)|h2h_|form_)/;
const CAREER_FILLS = new Set(['season', 'streak', 'city', 'bestof', 'run', 'pos', 'goals', 'saves', 'assists', 'demos']);
const careerOnly = (cat, fill) => CAREER_CATS.test(cat) || CAREER_FILLS.has(fill);
function countLines(spec, players, teams, perPlayer = 5, caster = false, online = false) {
  const T = new Set(['Blue', 'Orange', ...teams]).size;
  let n = 0;
  for (const [cat, c] of Object.entries(spec.categories)) {
    if (online && careerOnly(cat, c.fill)) continue;
    const k = c.templates.length;
    if (c.fill == null) n += k;
    else if (c.fill === 'team') n += T * k;
    else if (c.fill === 'name') n += players.length * Math.min(perPlayer, k);
    else if (c.fill === 'caster') n += caster ? k : 0; // (only with a caster name)
    else n += ((spec.domains && spec.domains[c.fill]) || []).length * k;
  }
  return n;
}

// The pod stops itself at maxHours whatever happens: a third more than the estimate, at least 3
// hours, at most 20.
const hoursFor = (minutes) => Math.min(20, Math.max(3, Math.ceil((minutes * 1.33) / 60)));
function estimate(lines, gpus, { setupMin = SETUP_MIN } = {}) {
  const opts = gpus.filter((g) => g.availability !== 'NONE').map((g) => {
    const minutes = setupMin + lines / g.perMin;
    return { ...g, minutes: Math.round(minutes), cost: Math.round(((minutes / 60) * g.price) * 100) / 100, maxHours: hoursFor(minutes) };
  }).sort((a, b) => a.cost - b.cost);
  // why there's nothing to offer: none of the studio's cards are listed, or none are free
  const why = opts.length ? null : gpus.length ? 'busy' : 'none';
  return { lines, options: opts, best: opts[0] || null, why };
}

// ------------------------------------------------------------------ the job
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class StudioJob {
  constructor(jobFile, { key, log } = {}) {
    this.file = jobFile;
    this.job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
    this.statusFile = jobFile.replace(/\.json$/i, '') + '.status.json';
    this.cancelFile = jobFile.replace(/\.json$/i, '') + '.cancel';
    this.rp = new RunPod(key);
    this.log = log || (() => {});
    this.status = { phase: 'starting', message: 'Starting...', done: 0, total: 0, cost: 0, started: Date.now(), pod: null, gpu: null, price: 0, pid: process.pid };
  }
  save(patch) {
    const said = this.status.message;
    Object.assign(this.status, patch || {});
    if (this.podAt && this.status.price) this.status.cost = Math.round(((this.spent || 0) + ((Date.now() - this.podAt) / 3600000) * this.status.price) * 100) / 100;
    try { fs.writeFileSync(this.statusFile + '.tmp', JSON.stringify(this.status, null, 1)); fs.renameSync(this.statusFile + '.tmp', this.statusFile); } catch (e) {}
    if (patch && patch.message && patch.message !== said) this.log(`Studio: ${patch.message}`);
  }
  cancelled() { return fs.existsSync(this.cancelFile); }
  check() { if (this.cancelled()) { const e = new Error('Cancelled.'); e.cancel = true; throw e; } }

  url(p) { return `${this.base}${p}`; }
  // (an answer that isn't the studio's own - RunPod's web proxy says 404 or 502 while the GPU's
  // port is still coming up, and now and then after - is waited out, up to `wait` ms)
  async agent(method, p, body, { raw = false, timeout = 90000, wait = 5 * 60000 } = {}) {
    const t0 = Date.now();
    for (let n = 0; ; n++) {
      const r = await fetch(this.url(p), {
        method, headers: { 'X-Studio-Token': this.token, ...(raw ? { 'Content-Type': 'application/octet-stream' } : {}) },
        body, signal: AbortSignal.timeout(timeout),
      });
      if (r.ok) return raw === 'bytes' ? Buffer.from(await r.arrayBuffer()) : r.json();
      const t = await r.text().catch(() => '');
      const ours = /application\/json/i.test(r.headers.get('content-type') || '') && (() => { try { return 'error' in JSON.parse(t); } catch (e) { return false; } })();
      if (!ours && [404, 502, 503, 504].includes(r.status) && Date.now() - t0 < wait) {
        if (n === 0) this.log(`Studio: the GPU's web address isn't answering yet (${r.status}), waiting`);
        this.check();
        await sleep(Number(process.env.RLCC_STUDIO_RETRY_MS) || 5000);
        continue;
      }
      let msg = t;
      try { msg = JSON.parse(t).error || t; } catch (e) {}
      const e = new Error(ours ? `studio: ${msg}` : `the GPU's web address answered ${r.status}${msg && msg.length < 120 ? ` (${msg.trim()})` : ''}`);
      e.status = r.status; e.ours = ours;
      throw e;
    }
  }

  // the GPU: the cheapest that has stock, the next if it's taken
  async rent() {
    const j = this.job;
    const opts = (j.options && j.options.length ? j.options : estimate(j.lines || 10000, await this.rp.gpus()).options);
    this.token = process.env.RLCC_STUDIO_TOKEN || crypto.randomBytes(24).toString('hex'); // (the env: tests, with a fake pod)
    const ref = j.ref || 'main';
    // one script for bash -lc (a bare string in args would be split into words). The code goes in
    // /root, not /workspace: /workspace can be the storage, kept from the last pack
    const start = 'set -e; mkdir -p /workspace; command -v git >/dev/null || { apt-get update -qq >/dev/null 2>&1 || true; apt-get install -y -qq git >/dev/null; };'
      + ` rm -rf /root/engine; (git clone -q --depth 1 --branch ${ref} ${REPO}.git /root/engine || git clone -q --depth 1 ${REPO}.git /root/engine);`
      + ' cd /root/engine/studio && exec python3 agent.py';
    // 2.6: the studio's own image when it's published (the setup's already done in it)
    const own = await imageReady();
    const image = own ? `${STUDIO_IMAGE}:${SETUP_ID}` : IMAGE;
    this.log(own ? `Studio: using the studio image (${image})` : 'Studio: the studio image isn\'t published yet: the GPU installs everything');
    // 2.6: the storage, when it's wanted: made the first time, in the data center with the most
    // of the studio's cards free; the GPU then has to come from there
    let vol = null;
    if (j.keepModel) {
      try { vol = await this.storage(opts); } catch (e) { this.log(`Studio: the storage didn't work (${e.message}): going without it`); }
    }
    const tryAll = async (list, v) => {
      let last = null;
      for (const g of list) {
        if (g.price > (j.maxPrice || 99)) continue;
        this.check();
        try {
          this.save({ phase: 'renting', message: `Renting a ${g.name} (${g.cloud === 'SECURE' ? 'Secure' : 'Community'} Cloud, $${g.price.toFixed(2)} an hour)${v ? ` in ${v.dc}, with your storage` : ''}...` });
          const pod = await this.rp.createPod({
            name: `RL Career Casters studio - ${j.name}`.slice(0, 60), image, cloud: g.cloud,
            gpu: { id: g.id, count: 1, minCudaVersion: '12.8' }, disk: 150, ports: [`${PORT}/http`],
            env: {
              STUDIO_TOKEN: this.token, STUDIO_PORT: String(PORT), STUDIO_MAX_HOURS: String(g.maxHours || j.maxHours || 6), HF_HOME: '/workspace/hf',
              ...(v ? { VLLM_CACHE_ROOT: '/workspace/vllm-cache', STUDIO_STORAGE: '1' } : {}),
            },
            ...(v ? { dataCenterIds: [v.dc], mounts: { network: [{ volumeId: v.id, path: '/workspace' }] } } : {}),
            entrypoint: ['bash', '-lc'], cmd: [start],
          });
          this.pod = pod.id; this.podAt = Date.now(); this.card = g;
          this.base = process.env.RLCC_STUDIO_PROXY || `https://${pod.id}-${PORT}.proxy.runpod.net`;
          this.save({ pod: pod.id, gpu: g.name, price: pod.cost || pod.costPerHr || g.price, image: own ? 'studio' : 'plain', storage: v ? v.dc : null });
          return true;
        } catch (e) {
          last = e;
          this.log(`Studio: ${g.name} (${g.cloud}${v ? `, ${v.dc}` : ''}) not available: ${e.message}`);
        }
      }
      this.lastErr = last;
      return false;
    };
    if (vol) {
      const here = opts.filter((g) => g.cloud === 'SECURE' && (!vol.free || vol.free.has(g.id)));
      if (await tryAll(here, vol)) return;
      this.log(`Studio: no GPU free in ${vol.dc}, where your storage is: renting one elsewhere, without it`);
      this.save({ message: `No GPU free where your storage is (${vol.dc}): using one elsewhere, and downloading the voice model this time.` });
    }
    if (await tryAll(opts, null)) return;
    const last = this.lastErr;
    throw new Error(`No GPU could be rented right now${last ? ` (${last.message})` : ''}. Try again in a while.`);
  }

  // 2.6: what's said in each clip with nothing typed for it, written down here on this PC
  // (Whisper, downloaded once) before anything is rented. If that fails, the GPU does it.
  async writeDown() {
    const j = this.job;
    j.texts = j.texts || {};
    const todo = ['hype', 'lively', 'calm'].filter((m) => !String(j.texts[m] || '').trim() && j.clips && j.clips[m]);
    if (!todo.length || !this.modelRoot || process.env.RLCC_STUDIO_NO_WHISPER) return;
    try {
      this.save({ phase: 'transcribing', message: 'Writing down what you say in your clips...' });
      const size = require('./download').whisperSize(j.whisperModel);
      let lastPct = -1;
      // whisper.cpp, then the line checker's recognizer, then Whisper through the speech engine, each
      // a program of its own with a time limit: a crash or a hang just means the next one, then the GPU
      const got = await require('./transcribe').writeDownClips(Object.fromEntries(todo.map((m) => [m, j.clips[m]])), {
        modelRoot: this.modelRoot, dataDir: this.dataDir, size, stop: () => this.cancelled(),
        log: (s) => { this.log(s); if (/Unpacking/.test(s)) this.save({ message: 'Unpacking the speech recognizer (one time only, a few minutes)...' }); },
        onProgress: (n, total) => {
          this.check(); // (Stop works during the download too)
          const pct = total ? Math.floor((n / total) * 100) : 0;
          if (pct !== lastPct) { lastPct = pct; this.save({ message: `Getting the speech recognizer for your clips (one time only): ${Math.round(n / 1e6)} of ${Math.round(total / 1e6)} MB...` }); }
        },
      });
      Object.assign(j.texts, got);
      try { fs.writeFileSync(this.file, JSON.stringify(j, null, 1)); } catch (e) {}
      const missed = todo.filter((m) => !got[m]);
      this.save({ texts: j.texts, message: missed.length ? `Couldn't write down the ${missed.join(' and ')} clip here: the GPU will.` : 'Wrote down what you say in your clips.' });
    } catch (e) {
      if (e.cancel || this.cancelled()) { const c = new Error('Cancelled.'); c.cancel = true; throw c; }
      this.log(`Studio: couldn't write down the clips here (${e.message}): the GPU will`);
      this.save({ message: "Couldn't write down the clips here: the GPU will." });
    }
  }

  // 2.6: the storage for the voice model: { id, dc, free: the studio's cards free there }
  async storage(opts) {
    let v = await this.rp.studioVolume();
    const dcs = await this.rp.dataCenters().catch(() => []);
    if (!v) {
      const dc = this.rp.bestDc(opts, dcs);
      if (!dc) throw new Error('no data center with storage has a studio GPU free');
      this.save({ phase: 'renting', message: `Making your storage (${VOLUME_GB} GB in ${dc}, about $${(VOLUME_GB * VOLUME_PRICE).toFixed(2)} a month)...` });
      const made = await this.rp.createVolume(dc);
      v = { id: made.id, dc: made.dataCenterId || made.dataCenter || dc, size: made.size || VOLUME_GB, made: true };
      this.log(`Studio: made the storage ${v.id} in ${v.dc}`);
    }
    const c = dcs.find((x) => x.id === v.dc);
    v.free = c ? new Set((c.gpuAvailability || []).filter((g) => AVAIL[g.availability]).map((g) => g.id)) : null;
    return v;
  }

  async waitReady() {
    this.save({ phase: 'starting', message: 'Starting the GPU...' });
    const t0 = Date.now();
    for (;;) {
      this.check();
      if (Date.now() - t0 > 30 * 60000) throw new Error('The GPU did not start within 30 minutes.');
      let st = null;
      try { st = (await this.rp.getPod(this.pod)).status; } catch (e) {}
      if (st === 'ERROR' || st === 'TERMINATED' || st === 'EXITED') throw new Error(`The GPU stopped while starting (${st}).`);
      if (st === 'RUNNING') {
        // (only the studio's own answer counts: the proxy can say 200 before it's up)
        try { const r = await fetch(this.url('/ping'), { signal: AbortSignal.timeout(15000) }); if (r.ok && (await r.json().catch(() => ({}))).ok === true) return; } catch (e) {}
      }
      this.save({});
      await sleep(10000);
    }
  }

  async upload() {
    const j = this.job;
    this.save({ phase: 'uploading', message: 'Sending your clips...' });
    for (const mood of ['hype', 'lively', 'calm']) {
      const f = j.clips[mood];
      const ext = path.extname(f).toLowerCase().replace('.', '') || 'wav';
      await this.agent('PUT', `/files/clips/${mood}.${ext}`, fs.readFileSync(f), { raw: true });
    }
    const settings = {
      everyone_in_my_clips_agreed: !!j.consent, pack_name: j.name, one_voice: true, language: j.language || 'en',
      players: j.players || [], players_file: j.useDefaultNames ? 'players.txt' : '', teams: j.teams || [], teams_file: j.useDefaultNames ? 'teams.txt' : '',
      ...(j.online ? { online_only: true } : {}),
      lines_per_player: j.perPlayer || 5, two_takes_for: 'none', clips_dir: 'clips',
      clip_texts: { hype: j.texts.hype || '', lively: j.texts.lively || '', calm: j.texts.calm || '' },
      concurrency: (this.card && this.card.concurrency) || 16, output_dir: '/root/studio-output', port: 8000, server_args: ['--stage-init-timeout', '1800'],
      ...(j.caster ? { caster_name: j.caster, ...(j.casterSay ? { caster_say: j.casterSay } : {}) } : {}),
    };
    if (j.alreadyIn && j.alreadyIn.length) {
      settings.already_in = 'already_in.json';
      await this.agent('PUT', '/files/already_in.json', Buffer.from(JSON.stringify(j.alreadyIn)), { raw: true });
    }
    await this.agent('PUT', '/files/settings.json', Buffer.from(JSON.stringify(settings, null, 1)), { raw: true });
  }

  async record() {
    await this.agent('POST', '/start', JSON.stringify({ addon: !!(this.job.alreadyIn && this.job.alreadyIn.length) }));
    let lastOk = Date.now();
    for (;;) {
      this.check();
      let s = null;
      try { s = await this.agent('GET', '/status', undefined, { timeout: 30000, wait: 0 }); lastOk = Date.now(); } catch (e) {
        if (Date.now() - lastOk > 20 * 60000) throw new Error(`Lost touch with the GPU (${e.message}).`);
      }
      if (s) {
        this.save({ phase: s.phase, message: s.message, done: s.done, total: s.total, log: s.log });
        if (s.phase === 'error') { const e = new Error(s.message || 'The studio stopped.'); e.badGpu = s.code === 'bad-gpu'; throw e; }
        if (s.phase === 'done') return s.result;
      }
      await sleep(15000);
    }
  }

  // the pack, in pieces (the web proxy cuts any request at 100 s), next to the exe
  async download(result) {
    const dest = path.join(this.job.outDir, result.name);
    const part = dest + '.part';
    let at = fs.existsSync(part) ? fs.statSync(part).size : 0;
    const CHUNK = 16 << 20;
    while (at < result.bytes) {
      this.check();
      this.save({ phase: 'downloading', message: `Downloading your pack: ${Math.round(at / 1e6)} of ${Math.round(result.bytes / 1e6)} MB...` });
      let buf = null;
      // (a dropped connection is waited out, up to about ten minutes)
      for (let tries = 0, max = Number(process.env.RLCC_STUDIO_TRIES) || 40; tries < max && !buf; tries++) {
        this.check();
        try { buf = await this.agent('GET', `/result?at=${at}&n=${CHUNK}`, undefined, { raw: 'bytes', timeout: 95000, wait: 0 }); } catch (e) { await sleep(tries < 4 ? 5000 : 15000); }
      }
      if (!buf || !buf.length) throw new Error('The download kept failing.');
      fs.appendFileSync(part, buf);
      at += buf.length;
    }
    fs.renameSync(part, dest);
    return dest;
  }

  // 2.6: a copy for Google Drive or OneDrive (their folder on this PC), when asked
  copyToCloud(file) {
    const to = this.job.copyTo;
    if (!to) return null;
    try {
      const dir = path.join(to, 'RL Career Casters voice packs');
      fs.mkdirSync(dir, { recursive: true });
      this.save({ phase: 'copying', message: `Copying it to ${to}...` });
      const dest = path.join(dir, path.basename(file));
      fs.copyFileSync(file, dest + '.part'); fs.renameSync(dest + '.part', dest);
      return dest;
    } catch (e) { this.log(`Studio: couldn't copy the pack to ${to}: ${e.message}`); return false; }
  }

  // 2.6: a note in the corner of the screen when it's done, or if it went wrong
  notify(title, text) {
    if (process.platform !== 'win32' || this.job.noNotify) return;
    const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
    const ps = ['Add-Type -AssemblyName System.Windows.Forms', 'Add-Type -AssemblyName System.Drawing',
      '$n = New-Object System.Windows.Forms.NotifyIcon', '$n.Icon = [System.Drawing.SystemIcons]::Information', '$n.Visible = $true',
      `$n.ShowBalloonTip(15000, ${q(title)}, ${q(text)}, [System.Windows.Forms.ToolTipIcon]::Info)`, 'Start-Sleep -Seconds 16', '$n.Dispose()'].join('\n');
    try {
      require('child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
        { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } catch (e) {}
  }

  async finish() {
    if (!this.pod) return;
    try { await this.agent('POST', '/done', '{}', { timeout: 15000 }); } catch (e) {}
    this.save({ message: 'Deleting the GPU...' });
    let gone = false;
    for (let i = 0; i < 3 && !gone; i++) { try { gone = await this.rp.deletePod(this.pod); } catch (e) { await sleep(5000); } }
    this.save({ deleted: gone });
    if (!gone) this.log(`Studio: could not confirm pod ${this.pod} was deleted: check runpod.io > Pods`);
  }

  async run() {
    let result = null;
    try {
      this.save({ phase: 'starting', message: 'Starting...' });
      await this.writeDown();
      // 2.6: a GPU that turns out unusable (the studio checks it first) is deleted and another
      // rented, twice at most, the bad one's kind tried last
      for (let tries = 0; ; tries++) {
        await this.rent();
        await this.waitReady();
        try {
          await this.upload();
          result = await this.record();
          break;
        } catch (e) {
          if (!e.badGpu || tries >= 2) throw e;
          this.log(`Studio: ${e.message} Renting another one.`);
          const bad = this.card;
          await this.finish().catch(() => {});
          this.spent = this.status.cost || 0; this.podAt = 0; // (what the bad one cost still counts)
          this.save({ phase: 'renting', message: `That GPU couldn't be used: renting another one...`, pod: null });
          this.pod = null;
          const o = this.job.options || [];
          if (bad && o.length > 1) this.job.options = [...o.filter((g) => !(g.id === bad.id && g.cloud === bad.cloud)), ...o.filter((g) => g.id === bad.id && g.cloud === bad.cloud)];
        }
      }
      // what a second try at the download needs, if this one fails (the GPU keeps the pack a while)
      this.save({ result: { name: result.name, bytes: result.bytes }, base: this.base, token: this.token });
      return await this.deliver(result);
    } catch (e) {
      if (result && !e.cancel) return this.downloadFailed(e);
      await this.finish().catch(() => {});
      this.save({ phase: e.cancel ? 'cancelled' : 'failed', message: e.cancel ? 'Cancelled. The GPU was deleted.' : e.message, error: e.cancel ? null : e.message, token: null });
      if (!e.cancel) this.notify('Voice pack: something went wrong', `${this.job.name}: ${e.message} The GPU was deleted.`);
      return 1;
    }
  }
  async deliver(result) {
    const file = await this.download(result);
    await this.finish();
    const copied = this.copyToCloud(file);
    const msg = `Your voice pack is ready: ${path.basename(file)}${copied ? ', with a copy in your cloud folder' : copied === false ? " (the copy to your cloud folder didn't work: see the log)" : ''}. The casters use it the next time they start.`;
    this.save({ phase: 'finished', message: msg, file, copied: copied || null, token: null });
    this.notify('Your voice pack is ready', `${this.job.name}: the casters use it the next time they start.`);
    return 0;
  }
  // the pack is made but didn't come down: the GPU is left on with it (it deletes itself after
  // 45 minutes without the casters checking in), so "Download again" can fetch it
  downloadFailed(e) {
    this.save({ phase: 'download-failed', message: `The pack is made, but it didn't download (${e.message}). Click "Download again" within 45 minutes, or the GPU deletes it.`, error: e.message });
    this.notify("Voice pack didn't download", `${this.job.name}: open RL Career Casters Settings and click "Download again" within 45 minutes.`);
    return 1;
  }
  // "Download again": the same GPU, the same pack, carrying on from what came down already
  async resume() {
    const st = (() => { try { return JSON.parse(fs.readFileSync(this.statusFile, 'utf8')); } catch (e) { return {}; } })();
    Object.assign(this.status, st);
    if (st.phase !== 'download-failed' || !st.result || !st.base || !st.token) { this.save({ message: 'There is nothing to download again.' }); return 1; }
    try { fs.rmSync(this.cancelFile, { force: true }); } catch (e) {}
    this.pod = st.pod; this.base = st.base; this.token = st.token; this.podAt = Date.now() - ((st.cost && st.price) ? (st.cost / st.price) * 3600000 : 0);
    try {
      this.save({ phase: 'downloading', message: 'Downloading your pack again...' });
      await this.agent('GET', '/status', undefined, { timeout: 30000, wait: 60000 }); // still there?
      return await this.deliver(st.result);
    } catch (e) {
      if (e.cancel) { await this.finish().catch(() => {}); this.save({ phase: 'cancelled', message: 'Cancelled. The GPU was deleted.', token: null }); return 1; }
      if (e.ours && (e.status === 403 || e.status === 404) || (!e.ours && e.status === 404) || /fetch failed|ENOTFOUND/.test(e.message)) {
        await this.finish().catch(() => {});
        this.save({ phase: 'failed', message: 'The GPU with the pack is gone (it deletes itself 45 minutes after the casters stop checking in). The recording would have to be made again.', token: null });
        return 1;
      }
      return this.downloadFailed(e);
    }
  }
}

// 2.6.2: a batch: several packs (new ones, add-ons, any mix) one after another on ONE GPU. It's
// rented and set up once, the voice model loaded once; each pack is sent, recorded, downloaded,
// then the GPU gets ready for the next (POST /next). One pack going wrong doesn't stop the rest.
// The batch file: { jobs: [job.json, ...], options: the combined estimate's GPUs, keepModel, maxPrice }
// 2.6.2: can the studio on GitHub do a queue (its next-pack step)? true, false, or null: couldn't tell
function studioCanQueue(ref = 'main') {
  const url = `${REPO.replace('https://github.com/', 'https://raw.githubusercontent.com/')}/${ref}/studio/agent.py`;
  return new Promise((resolve) => {
    const get = (u, hops) => {
      const req = require('https').get(u, { headers: { 'User-Agent': 'rl-career-casters' }, timeout: 15000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 3) { res.resume(); return get(res.headers.location, hops + 1); }
        if (res.statusCode !== 200) { res.resume(); return resolve(null); }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (d) => { body += d; });
        res.on('end', () => resolve(/['"]\/next['"]/.test(body)));
      });
      req.on('timeout', () => req.destroy(new Error('timed out')));
      req.on('error', () => resolve(null));
    };
    get(url, 0);
  });
}

class StudioBatch {
  constructor(batchFile, { key, log, modelRoot = null, dataDir = null } = {}) {
    this.file = batchFile;
    this.batch = JSON.parse(fs.readFileSync(batchFile, 'utf8'));
    this.statusFile = batchFile.replace(/\.json$/i, '') + '.status.json';
    this.cancelFile = batchFile.replace(/\.json$/i, '') + '.cancel';
    this.key = key; this.log = log || (() => {});
    this.jobs = this.batch.jobs.map((f) => {
      const j = new StudioJob(f, { key, log: this.log });
      j.modelRoot = modelRoot; j.dataDir = dataDir;
      j.cancelled = () => this.cancelled() || fs.existsSync(j.cancelFile);
      return j;
    });
    this.status = { phase: 'starting', message: 'Starting...', at: 0, count: this.jobs.length, cost: 0, started: Date.now(), pod: null, gpu: null, price: 0, pid: process.pid,
      packs: this.jobs.map((j) => ({ name: j.job.name, phase: 'queued', message: 'Waiting its turn.' })) };
  }
  cancelled() { return fs.existsSync(this.cancelFile); }
  save(patch) {
    Object.assign(this.status, patch || {});
    const lead = this.jobs[0];
    if (lead.podAt && this.status.price) this.status.cost = Math.round(((lead.spent || 0) + ((Date.now() - lead.podAt) / 3600000) * this.status.price) * 100) / 100;
    try { fs.writeFileSync(this.statusFile + '.tmp', JSON.stringify(this.status, null, 1)); fs.renameSync(this.statusFile + '.tmp', this.statusFile); } catch (e) {}
  }
  pack(i, patch) { Object.assign(this.status.packs[i], patch); this.save({}); }
  // a pack's own status is mirrored into the batch's, so Settings shows one place
  watch(i) {
    const j = this.jobs[i], save = j.save.bind(j);
    j.save = (patch) => {
      save(patch);
      const st = j.status;
      this.pack(i, { phase: st.phase, message: st.message, done: st.done, total: st.total });
      // (the queue's own phase follows the pack being made, but a pack that's done or didn't work
      // isn't the queue being done)
      const ph = /^(finished|failed|cancelled|download-failed|queued)$/.test(st.phase) ? 'working' : st.phase;
      this.save({ phase: ph, done: st.done, total: st.total, ...(patch && patch.message ? { message: `Pack ${i + 1} of ${this.jobs.length} (${j.job.name}): ${patch.message}` } : {}) });
    };
  }
  async run() {
    const lead = this.jobs[0];
    this.jobs.forEach((_, i) => this.watch(i));
    let ok = 0;
    try {
      // the clips written down here first, every pack's, before anything is rented
      for (const j of this.jobs) { lead.check(); await j.writeDown(); j.save({ phase: 'queued', message: 'Waiting its turn.' }); }
      lead.job.options = this.batch.options && this.batch.options.length ? this.batch.options : lead.job.options;
      if (this.batch.keepModel != null) lead.job.keepModel = this.batch.keepModel;
      if (this.batch.maxPrice) lead.job.maxPrice = this.batch.maxPrice;
      lead.job.lines = this.jobs.reduce((n, j) => n + (j.job.lines || 0), 0) || lead.job.lines;
      // 2.6.2: the studio on the GPU comes from GitHub: before renting one, make sure that studio
      // can go from one pack to the next (one from before the queue can't, and that'd be found
      // out only after the first pack)
      if (this.jobs.length > 1) {
        const can = await studioCanQueue(lead.job.ref || 'main');
        if (can === false) throw new Error("The studio on GitHub can't make a queue yet (it's older than these casters), so no GPU was rented. Make the packs one at a time for now.");
        if (can === null) this.log('Studio: could not check the studio on GitHub; going ahead.');
      }
      const rentOne = async () => {
        await lead.rent();
        this.save({ pod: lead.pod, gpu: lead.status.gpu, price: lead.status.price });
        await lead.waitReady();
      };
      await rentOne();
      for (let i = 0; i < this.jobs.length; i++) {
        const j = this.jobs[i];
        this.save({ at: i });
        for (let tries = 0; ; tries++) {
          if (j !== lead) Object.assign(j, { pod: lead.pod, base: lead.base, token: lead.token, card: lead.card, podAt: Date.now(), spent: 0 });
          j.save({ pod: lead.pod, gpu: lead.status.gpu, price: lead.status.price });
          try {
            await j.upload();
            const result = await j.record();
            const file = await j.download(result);
            const copied = j.copyToCloud(file);
            j.save({ phase: 'finished', message: `Ready: ${path.basename(file)}${copied ? ', with a copy in your cloud folder' : ''}.`, file, copied: copied || null, token: null });
            this.pack(i, { file });
            ok++;
            break;
          } catch (e) {
            if (e.cancel) throw e;
            // the first pack finds a GPU that can't be used: another one, like a single pack
            if (e.badGpu && i === 0 && tries < 2) {
              this.log(`Studio: ${e.message} Renting another one.`);
              const bad = lead.card;
              await lead.finish().catch(() => {});
              lead.spent = lead.status.cost || 0; lead.podAt = 0; lead.pod = null;
              const o = lead.job.options || [];
              if (bad && o.length > 1) lead.job.options = [...o.filter((g) => !(g.id === bad.id && g.cloud === bad.cloud)), ...o.filter((g) => g.id === bad.id && g.cloud === bad.cloud)];
              await rentOne();
              continue;
            }
            j.save({ phase: 'failed', message: e.message, error: e.message, token: null });
            this.log(`Studio: batch pack ${j.job.name} didn't work: ${e.message}`);
            // the GPU itself gone: the rest can't be made on it
            if (/Lost touch|stopped while starting|did not start/.test(e.message)) throw e;
            break;
          }
        }
        if (i < this.jobs.length - 1) {
          try { await lead.agent('POST', '/next', '{}', { timeout: 30000 }); } catch (e) {
            // (the studio on the GPU comes from GitHub: one from before the queue doesn't know this step)
            const old = /no such thing|404/i.test(e.message);
            const err = new Error(old ? "The studio on GitHub is older than these casters and can't make a queue (it has no next-pack step). Make the packs one at a time for now, or update the studio on GitHub."
              : `The GPU couldn't get ready for the next pack (${e.message}).`);
            throw err;
          }
        }
      }
      await lead.finish().catch(() => {});
      const failed = this.jobs.length - ok;
      const msg = `${ok} of ${this.jobs.length} pack${this.jobs.length === 1 ? '' : 's'} made${failed ? ` (${failed} didn't work: see each one)` : ''}. The GPU was deleted. The casters use them the next time they start.`;
      this.save({ phase: failed && !ok ? 'failed' : 'finished', message: msg });
      lead.notify(ok ? 'Your voice packs are ready' : "The voice packs didn't work", msg);
      return failed ? 1 : 0;
    } catch (e) {
      await lead.finish().catch(() => {});
      for (const [i, j] of this.jobs.entries()) {
        if (!['finished', 'failed'].includes(this.status.packs[i].phase)) j.save({ phase: e.cancel ? 'cancelled' : 'failed', message: e.cancel ? 'Cancelled.' : `Not made: ${e.message}`, token: null });
      }
      const msg = e.cancel ? `Cancelled. ${ok} pack${ok === 1 ? ' was' : 's were'} made before that. The GPU was deleted.` : `${e.message} ${ok} pack${ok === 1 ? ' was' : 's were'} made before that. The GPU was deleted.`;
      this.save({ phase: e.cancel ? 'cancelled' : 'failed', message: msg, error: e.cancel ? null : e.message });
      if (!e.cancel) lead.notify('Voice packs: something went wrong', msg);
      return 1;
    }
  }
}

// "RL Career Casters.exe --studio-batch <batch.json>"
async function runBatch(batchFile, log, { modelRoot = null, dataDir = null } = {}) {
  const key = process.env.RLCC_RUNPOD_KEY || '';
  delete process.env.RLCC_RUNPOD_KEY;
  if (!key) { log('Studio: no RunPod key'); return 1; }
  return new StudioBatch(batchFile, { key, log, modelRoot, dataDir }).run();
}

// "RL Career Casters.exe --studio <job.json>" (the key comes in RLCC_RUNPOD_KEY, never on disk)
async function runStudio(jobFile, log, { resume = false, modelRoot = null, dataDir = null } = {}) {
  const key = process.env.RLCC_RUNPOD_KEY || '';
  delete process.env.RLCC_RUNPOD_KEY;
  if (!key) { log('Studio: no RunPod key'); return 1; }
  const job = new StudioJob(jobFile, { key, log });
  job.modelRoot = modelRoot; job.dataDir = dataDir;
  return resume ? job.resume() : job.run();
}

module.exports = { studioCanQueue, RunPod, StudioJob, StudioBatch, runStudio, runBatch, countLines, careerOnly, estimate, setupMinutes, imageReady, GPUS, IMAGE, STUDIO_IMAGE, SETUP_ID, VOLUME_NAME, VOLUME_GB, VOLUME_PRICE };
