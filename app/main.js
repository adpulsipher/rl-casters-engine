'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const { loadConfig } = require('./config');
const { ensureModel } = require('./download');
const { TTS, FrenchTTS, processVoice, wavBuffer } = require('./tts');
const pack = require('./pack');
const { Player } = require('./player');
const { Speaker } = require('./speaker');
const { Commentary } = require('./commentary');
const { StatsClient } = require('./statsapi');

const TEST_SECONDS = 45; // the Test button: the walkout, the kickoff and a little play
function argValue(argv, name) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; }

// Who plays in --demo: --blue "a,b,c" --orange "d,e,f" --teams "X,Y" if given, otherwise
// the voice pack's first two teams and first six players (a pack lists players team by team).
function demoRoster(argv, tts) {
  const list = (v) => (v ? String(v).split(',').map((x) => x.trim()).filter(Boolean) : null);
  const info = (tts && tts.strict && tts.info) || {};
  const players = (info.players || []).filter(Boolean);
  const teams = (info.teams || []).filter((t) => t && !/^(blue|orange)$/i.test(t));
  return {
    blue: list(argValue(argv, '--blue')) || (players.length >= 6 ? players.slice(0, 3) : null),
    orange: list(argValue(argv, '--orange')) || (players.length >= 6 ? players.slice(3, 6) : null),
    teams: list(argValue(argv, '--teams')) || (teams.length >= 2 ? teams.slice(0, 2) : null),
  };
}

function pickDataDir(exeDir, override) {
  const tryDir = (d) => {
    try { fs.mkdirSync(d, { recursive: true }); const t = path.join(d, '.write-test'); fs.writeFileSync(t, 'x'); fs.unlinkSync(t); return d; } catch (e) { return null; }
  };
  if (override) return tryDir(path.resolve(override));
  return tryDir(path.join(exeDir, 'Casters')) ||
    tryDir(path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'RL Career Casters'));
}

function makeLogger(file) {
  const stream = fs.createWriteStream(file, { flags: 'a' });
  stream.write(`\n--- ${new Date().toISOString()} ---\n`);
  return (msg) => {
    const line = String(msg);
    console.log(line);
    stream.write(`[${new Date().toLocaleTimeString()}] ${line}\n`);
  };
}

function waitForEnter() {
  if (!process.stdin.isTTY) return Promise.resolve();
  console.log('\nPress Enter to close this window.');
  return new Promise((r) => { process.stdin.resume(); process.stdin.once('data', () => r()); });
}

async function main({ exeDir, version, argv = process.argv.slice(2) }) {
  const combine = argv.includes('--combine');
  const settings = argv.includes('--settings');
  console.log(`RL Career Casters v${version}  -  live commentary for Rocket League`);
  console.log(settings ? 'Opening the settings. This window closes with them.\n' : combine ? 'Combining your voice pack and its add-ons into one pack.\n' : 'Keep this window open while you play. Close it to stop the casters.\n');

  const dataDir = pickDataDir(exeDir, argValue(argv, '--data'));
  if (!dataDir) { console.log('Could not create the Casters folder. Move the exe somewhere you can save files.'); await waitForEnter(); return 1; }
  const baseLog = makeLogger(path.join(dataDir, 'casters.log'));
  // --capture: the match recorder (everything the game sends, and what the casters said)
  let capture = null;
  const log = (msg) => { baseLog(msg); if (capture) capture.note('log', { m: String(msg) }); };

  // 2.6: the clips written down with Whisper, in a process of its own (studio.js), so a crash or
  // a hang there can't stop the voice pack: --transcribe <in.json> <out.json>
  if (argv.includes('--transcribe')) {
    const i = argv.indexOf('--transcribe'), inF = argv[i + 1], outF = argv[i + 2];
    try {
      const { clips, modelRoot, engine, size } = JSON.parse(fs.readFileSync(inF, 'utf8'));
      const got = await require('./transcribe').transcribeClips(clips, { modelRoot, log, engine, size });
      fs.writeFileSync(outF, JSON.stringify(got));
      return 0;
    } catch (e) { log(`Studio: writing down the clips: ${e.stack || e.message}`); return 1; }
  }

  // 2.6: making a voice pack on a rented GPU (started, out of sight, by the settings window)
  if (argv.includes('--studio-batch')) {
    try { return await require('./studio').runBatch(argValue(argv, '--studio-batch'), log, { modelRoot: path.join(dataDir, 'model'), dataDir }); }
    catch (e) { log(`Studio batch: ${e.stack || e.message}`); return 1; }
  }
  if (argv.includes('--studio')) {
    try { return await require('./studio').runStudio(argValue(argv, '--studio'), log, { resume: argv.includes('--resume'), modelRoot: path.join(dataDir, 'model'), dataDir }); }
    catch (e) { log(`Studio: ${e.message}`); return 1; }
  }

  // 2.5: RL Career Casters Settings, a window instead of editing config.json
  if (settings) {
    // the settings window is a program of its own (2.5): next to the exe, or the copy inside it;
    // it starts this exe again, out of sight, to do the work. Only without it: the old window.
    if (process.platform === 'win32' && !argv.includes('--headless') && !argv.includes('--powershell')) {
      const own = [path.join(exeDir, 'RL Career Casters Settings.exe'), path.join(__dirname, 'settings.exe')].find((f) => fs.existsSync(f));
      const engine = process.execPath && /\.exe$/i.test(process.execPath) && !/node\.exe$/i.test(process.execPath) ? process.execPath : null;
      if (own && engine) {
        try {
          require('child_process').spawn(own, ['--engine', engine], { detached: true, stdio: 'ignore' }).unref();
          return 0;
        } catch (e) { log(`Could not open the settings window: ${e.message}`); }
      }
    }
    try { return await require('./settings').runSettings({ exeDir, dataDir, version, log, headless: argv.includes('--headless') }); }
    // (no waiting for Enter: the settings window hides this console)
    catch (e) { log(`Could not open the settings: ${e.message}`); try { require('./settings').showProblem(e.message, path.join(dataDir, 'casters.log')); } catch (e2) {} return 1; }
  }

  if (combine) {
    try { await require('./combine').combinePacks({ dirs: [exeDir, dataDir], log }); }
    catch (e) { log(`Could not combine the packs: ${e.message}. Nothing was changed.`); }
    if (!argv.includes('--exit')) await waitForEnter();
    return 0;
  }

  // 2.6: --test (the Test button in Settings): the start of the demo match, with the settings on
  // the screen (--try <file>), whether they're saved yet or not
  const test = argv.includes('--test');
  let tryOut = null;
  if (argValue(argv, '--try')) { try { tryOut = JSON.parse(fs.readFileSync(argValue(argv, '--try'), 'utf8')); } catch (e) {} }
  const cfg = loadConfig(dataDir, log, tryOut);
  if (test && (cfg.crowd !== 'off' || cfg.reverb !== 'off')) cfg.forceLan = true; // so the test has the room in it
  if (argValue(argv, '--language')) cfg.language = /^fr/i.test(argValue(argv, '--language')) ? 'fr' : 'en';
  if (argv.includes('--lan')) cfg.forceLan = true; // call it as a LAN event: the crowd and the arena (2.5)
  const french = cfg.language === 'fr';
  if (french) {
    try { require('./engine/catalog').setLanguage('fr'); log('Langue : français. Live commentary in French.'); }
    catch (e) { log(`Could not load the French lines (${e.message}). Using English.`); cfg.language = 'en'; }
  }
  if (argv.includes('--capture')) {
    const { Capture } = require('./capture');
    capture = new Capture({ dir: path.join(dataDir, 'captures'), log: baseLog, header: { version, argv, config: cfg } });
    log(`Match recorder is on: each match is saved in ${path.join(dataDir, 'captures')}`);
  }
  const demo = argv.includes('--demo') || test;
  const play = argv.includes('--play'); // a recorded match: see matchfile.js
  const recordFile = argValue(argv, '--record');

  if (!demo && !play) {
    // only one copy of the casters at a time
    const lockOk = await new Promise((resolve) => {
      const srv = require('net').createServer();
      srv.once('error', () => resolve(false));
      srv.listen(49198, '127.0.0.1', () => { srv.unref(); resolve(true); });
    });
    if (!lockOk) {
      log('The casters are already running in another window. Close this one.');
      await waitForEnter();
      return 0;
    }
  }

  // ---- voices: for each caster, a recorded voice pack or the live voices (2.5: one pack per
  // seat - two packs make a two-person booth - and only packs in the casters' language)
  const LANG = { en: 'English', fr: 'French' };
  const seatChoice = cfg.voicePack === 'off' ? { pbp: 'live', color: 'live' } : { pbp: cfg.playByPlayPack, color: cfg.analystPack };
  // 2.6.2: more casters on the call (casters 3, 4, ...); with the analyst set to "same", the first
  // of them is the second caster
  let more = cfg.voicePack === 'off' ? cfg.moreCasters.map(() => 'live') : [...(cfg.moreCasters || [])];
  if (more.length && seatChoice.color === 'same') { seatChoice.color = more[0]; more = more.slice(1); }
  const seatPack = { pbp: null, color: null };
  const morePack = more.map(() => null);
  if (seatChoice.pbp !== 'live' || seatChoice.color !== 'live' || more.some((x) => x !== 'live')) {
    const packsDir = path.join(dataDir, 'packs');
    try {
      const zips = await pack.findPackZips([exeDir, dataDir]);
      const mains = zips.filter((z) => !z.man.addon);
      const ofLang = mains.filter((z) => pack.languageOf(z.man) === cfg.language);
      const loaded = new Map();
      const load = async (choice, who) => {
        if (choice === 'live') return null;
        let main = choice === 'auto' || choice === 'same' ? ofLang[0] : mains.find((z) => pack.norm(z.man.name || '') === pack.norm(choice));
        if (!main && choice !== 'auto' && choice !== 'same') {
          log(`The voice pack "${choice}" for the ${who} isn't here (put its zip next to the exe).` + (ofLang[0] ? ` Using "${ofLang[0].man.name}" instead.` : ' Using the live voices.'));
          main = ofLang[0];
        }
        if (main && pack.languageOf(main.man) !== cfg.language) {
          log(`"${main.man.name}" is recorded in ${LANG[pack.languageOf(main.man)]}, and the casters are set to ${LANG[cfg.language]}: the ${who} uses the live voices.`);
          return null;
        }
        if (!main) {
          // no zip at all: a pack imported by an older version that's still in the Casters folder
          if (mains.length || cfg.language !== 'en' || !fs.existsSync(packsDir)) return null;
          const imported = fs.readdirSync(packsDir).filter((d) => fs.existsSync(path.join(packsDir, d, 'pack.json')))
            .map((d) => ({ d, t: fs.statSync(path.join(packsDir, d, 'pack.json')).mtimeMs })).sort((x, y) => y.t - x.t);
          if (!imported.length) return null;
          if (loaded.has('imported')) return loaded.get('imported');
          const v = new pack.PackVoice(path.join(packsDir, imported[0].d), { zipFile: null, processVoice, wavBuffer, log });
          await v.open(); loaded.set('imported', v);
          return v;
        }
        if (loaded.has(main.file)) return loaded.get(main.file);
        const voices = [];
        for (const z of [main, ...pack.addonsFor(main, zips)]) {
          const v = new pack.PackVoice(await pack.importPack({ file: z.file, packsDir, log }), { zipFile: z.file, processVoice, wavBuffer, log });
          await v.open(); voices.push(v);
        }
        const t = voices.length > 1 ? new pack.PackSet(voices) : voices[0];
        const i = t.info;
        log(`Using voice pack "${i.name}"${seatChoice.color === 'same' ? '' : ` for the ${who}`}: ${t.size} recorded lines` + (i.players && i.players.length ? `, ${i.players.length} player names` : '') + (i.teams && i.teams.length ? `, ${i.teams.length} teams` : '') + '.');
        loaded.set(main.file, t);
        return t;
      };
      seatPack.pbp = await load(seatChoice.pbp, 'play-by-play');
      seatPack.color = seatChoice.color === 'same' ? seatPack.pbp : await load(seatChoice.color, more.length || cfg.moreCasters.length ? 'second caster' : 'analyst');
      for (let i = 0; i < more.length; i++) morePack[i] = await load(more[i], `caster ${i + 3}`);
      if (seatPack.pbp || seatPack.color || morePack.some(Boolean)) log('Players or teams that are not in a pack get the casters\' general lines.');
      else if (mains.length && !ofLang.length) log(`The voice packs here are recorded in ${LANG[cfg.language === 'en' ? 'fr' : 'en']}, so the ${LANG[cfg.language]} live voices are used.`);
    } catch (e) { log(`Could not load the voice pack (${e.message}). Using live voices instead.`); seatPack.pbp = seatPack.color = null; morePack.fill(null); }
  }

  // the live voices, for any caster without a pack (2.5: and to say your name, callMyName)
  let live = null;
  const nameLive = cfg.callMyName && !!cfg.myName;
  if (!seatPack.pbp || !seatPack.color || morePack.some((v) => !v) || nameLive) {
    const other = cfg.playByPlay === 'male' ? 'female' : 'male';
    const roles = { pbp: { voice: cfg.playByPlay }, color: { voice: other } };
    if (cfg.language === 'fr') {
      let modelDir;
      try { modelDir = await ensureModel({ which: 'voice_fr', modelRoot: path.join(dataDir, 'model'), requireFrom: require, log, url: argValue(argv, '--model-url') }); }
      catch (e) { log(e.message); log('Check your internet connection and start the casters again.'); await waitForEnter(); return 1; }
      live = new FrenchTTS({ sherpa: require('sherpa-onnx-node'), modelDir, cacheDir: path.join(dataDir, 'cache'), threads: cfg.ttsThreads, log, roles });
      try { await live.init(); } catch (e) {
        log(`Could not start the French voices: ${e.message}`);
        if (process.platform === 'win32') log('If this keeps happening, install the Microsoft Visual C++ Redistributable (x64) and try again.');
        await waitForEnter(); return 1;
      }
    } else {
      let modelDir, checkerDir = null;
      const modelRoot = path.join(dataDir, 'model');
      try {
        modelDir = await ensureModel({ which: 'voice', modelRoot, requireFrom: require, log, url: argValue(argv, '--model-url') });
        if (cfg.checkLines) checkerDir = await ensureModel({ which: 'checker', modelRoot, requireFrom: require, log, url: argValue(argv, '--checker-url') });
      } catch (e) { log(e.message); log('Check your internet connection and start the casters again.'); await waitForEnter(); return 1; }
      // the old Kokoro model from v1.0 isn't used any more
      try { fs.rmSync(path.join(modelRoot, 'kokoro-multi-lang-v1_0'), { recursive: true, force: true }); } catch (e) {}

      // caster voice clips: copied out once so they can be swapped for custom ones
      const voicesDir = path.join(dataDir, 'voices');
      fs.mkdirSync(voicesDir, { recursive: true });
      for (const f of fs.readdirSync(path.join(__dirname, 'voices'))) {
        if (f.endsWith('.wav') && !fs.existsSync(path.join(voicesDir, f))) fs.copyFileSync(path.join(__dirname, 'voices', f), path.join(voicesDir, f));
      }
      live = new TTS({
        sherpa: require('sherpa-onnx-node'), modelDir, checkerDir, voicesDir, cacheDir: path.join(dataDir, 'cache'), threads: cfg.ttsThreads, log,
        temperature: cfg.expressiveness, vocab: Commentary.vocabulary(), roles,
      });
      try { await live.init(); } catch (e) {
        log(`Could not start the voices: ${e.message}`);
        if (process.platform === 'win32') log('If this keeps happening, install the Microsoft Visual C++ Redistributable (x64) and try again.');
        await waitForEnter(); return 1;
      }
    }
  }
  // (2.6.2: casters 3, 4, ... sit in seats c3, c4, ...)
  const extraSeats = morePack.map((v, i) => [`c${i + 3}`, v]);
  const tts = !extraSeats.length && seatPack.pbp && seatPack.color === seatPack.pbp ? seatPack.pbp
    : !extraSeats.length && !seatPack.pbp && !seatPack.color ? live
      : new pack.SeatVoices({ pbp: seatPack.pbp || live, color: seatPack.color || live, ...Object.fromEntries(extraSeats.map(([s, v]) => [s, v || live])) });
  const nSeats = tts.seats ? Object.keys(tts.seats).length : 2;
  const NUM = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  const casters = (n) => `${NUM[n] || n} casters`;
  if (!extraSeats.length && seatPack.pbp && seatPack.pbp === seatPack.color) log('Both casters are set to the same voice pack, so one caster calls the match. For two casters, pick a different pack (or the live voice) for the analyst in RL Career Casters Settings. An add-on is part of its pack, the same voice.');
  if (tts.info && tts.info.seats && !extraSeats.length) log(`Two casters: ${seatPack.pbp ? `"${seatPack.pbp.info.name}"` : 'the live voice'} on play-by-play, ${seatPack.color ? `"${seatPack.color.info.name}"` : 'the live voice'} on analysis.`);
  if (extraSeats.length) {
    const who = (v) => (v ? `"${v.info.name}"` : 'a live voice');
    log(`${casters(nSeats)} on the call: ${[seatPack.pbp, seatPack.color, ...morePack].map(who).join(', ')}.`);
    const live2 = [seatPack.pbp, seatPack.color, ...morePack].filter((v) => !v).length;
    if (live2 > 2) log('There are two live voices, so the live casters past the second share them.');
  }

  const player = new Player({ log, recordFile: recordFile && path.resolve(recordFile), silent: argv.includes('--silent'), basicAudio: cfg.audio === 'basic' || argv.includes('--basic-audio') });
  await player.start(cfg.volume);

  // one caster doing both jobs: a voice pack recorded in one voice (or casters: "one" in config.json)
  const oneVoice = !!tts.strict && (cfg.casters === 'one' || (cfg.casters === 'auto' && !!(tts.info && tts.info.oneVoice)));
  if (oneVoice) log('One caster: play-by-play and analysis in one voice.');
  const named = tts.strict && tts.info && tts.info.casters && String(tts.info.casters.pbp || '');
  const own = named && !/^(caster|play-by-play|analyst)$/i.test(named) ? named : null;
  const seatName = (role) => { const n = tts.info && tts.info.casters && tts.info.casters[role]; return n && !/^(caster|play-by-play|analyst)$/i.test(n) ? n : null; };
  const label = oneVoice ? { pbp: own || 'Caster', color: own || 'Caster' }
    : tts.info && tts.info.seats ? { pbp: seatName('pbp') || 'Play-by-play', color: seatName('color') || 'Analyst' }
    : tts.strict ? { pbp: 'Play-by-play', color: 'Analyst     ' }
    : { pbp: cfg.playByPlay === 'male' ? 'Male caster ' : 'Female caster', color: cfg.playByPlay === 'male' ? 'Female caster' : 'Male caster ' };
  // 2.5: two voices that can each say any line: both call the game, taking turns (twoCasters)
  const duo = !oneVoice && cfg.twoCasters !== 'roles' && (tts.seats ? Object.keys(tts.seats).every((s) => tts.canDoBoth(s)) : !tts.strict);
  if (duo && tts.seats) { label.pbp = seatName('pbp') || 'Caster 1   '; label.color = seatName('color') || 'Caster 2   '; }
  // (2.6.2: casters 3, 4, ...)
  for (const [s] of extraSeats) label[s] = seatName(s) || `Caster ${s.slice(1)}`.padEnd(11);
  if (duo) log(`${casters(nSeats)} calling the game: they take turns a stretch of play at a time, and ${nSeats > 2 ? 'another' : 'the other'} one jumps in on the big moments.`);
  else if (tts.seats && cfg.twoCasters !== 'roles') log(`${casters(nSeats)}: one on play-by-play, ${nSeats > 2 ? 'the rest' : 'one'} on analysis (a pack with its own analyst only has the lines for its own job).`);
  // 2.5: your name in the calls about you; with a pack, the live voice says it just before the
  // pack's line, so it's made now, in each caster's live voice and mood, ready for the match
  const nameVoice = nameLive && live && tts !== live ? live : null;
  if (nameLive) {
    const said = require('./words').speakName(cfg.myName, cfg.pronunciations);
    log(`Your name: the casters call you "${said}"` + (nameVoice ? ' (the live voice says it before the pack\'s lines about you).' : '.'));
    if (nameVoice) for (const role of ['pbp', 'color']) for (const mood of ['hype', 'lively', 'calm']) nameVoice.prefetch({ role, mood, text: said + (mood === 'calm' ? '.' : '!') }, 1);
  }
  const speaker = new Speaker({ tts, player, log, oneVoice, nameVoice, onLine: (c) => { log(`  ${label[c.seat || c.role]}: ${c.say || c.text}`); if (capture) capture.note('say', { role: c.role, ...(c.seat ? { seat: c.seat } : {}), mood: c.mood, text: c.text, ...(c.say ? { say: c.say } : {}) }); },
    onLineEnd: (c, how) => { if (capture) capture.note('said', { text: c.text, how }); },
    onDrop: (seg, why) => { if (capture) capture.note('drop', { why, prio: seg.prio, texts: seg.clips.map((c) => c.text) }); } });
  // RL Career Hub: the season around this match (event, stage, series, form, season stats), if it's installed
  let hub = null;
  // (not for a recorded match: it's called as it was, not as part of your current season)
  if (cfg.careerHub !== 'off' && !play) {
    try { hub = new (require('./hub').CareerHub)({ log }); if (!hub.available()) hub = null; else log(`RL Career Hub found: ${hub.where()}`); } catch (e) { hub = null; }
  }
  // 2.5: the crowd, under the casters (your own sounds in Casters\crowd take the place of ours)
  const crowd = new (require('./crowd').Crowd)({ player, config: cfg, dirs: [path.join(dataDir, 'crowd'), path.join(__dirname, 'crowd')], log });
  if (crowd.on) log(`Crowd: ${crowd.mode === 'always' ? 'every match' : 'at LAN events'} (volume ${Math.round(crowd.volume * 100)}).`);
  else if (cfg.crowd !== 'off' && !player.canCrowd && process.platform === 'win32') log('Crowd: off (it needs the steady audio stream, and this PC is using the basic player).');
  const commentary = new Commentary({ tts, speaker, config: cfg, log, statePath: play ? null : path.join(dataDir, 'series.json'), hub, crowd, duo });

  // render the lines that never change, in the background (first run only)
  const generic = tts.strict ? [] : Commentary.genericLines().filter((c) => !(tts.isPack && tts.isPack(c.role)) && !tts.has(c));
  if (generic.length) {
    log(`Getting the casters ready: recording ${generic.length} common lines in the background (first run only, a few minutes).`);
    let left = generic.length;
    // the first few dozen (a round of the welcome, kickoffs, goals, saves, the result) before
    // anything made on the off chance, the rest in the background
    for (const [i, c] of generic.entries()) tts.request(c, i < 48 ? 1 : 2).catch(() => {}).finally(() => { if (--left === 0) log('All common lines are ready.'); });
  }

  let client = null, demoRun = null;
  const shutdown = async (code) => {
    try { client && client.stop(); demoRun && demoRun.stop(); commentary.close(); player.close(); capture && capture.close(); } catch (e) {}
    process.exit(code);
  };
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGHUP', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  if (demo) {
    const D = require('./demo');
    const roster = D.setRoster(demoRoster(argv, tts));
    log('Demo: the opening minutes of a real 3v3 match, as Rocket League sent it (no game needed):');
    log(`  ${roster.teams[0]} (${roster.blue.join(', ')}) vs ${roster.teams[1]} (${roster.orange.join(', ')})\n`);
    await new Promise((resolve) => {
      demoRun = D.run((n, d) => commentary.handle(n, d), { onDone: resolve, roster });
      if (test) setTimeout(() => { demoRun.stop(); resolve(); }, TEST_SECONDS * 1000);
    });
    const until = Date.now() + (test ? 12000 : 1e9); // (the test lets the last line finish, not the queue)
    while (speaker.busy && Date.now() < until) await new Promise((r) => setTimeout(r, 300));
    log('\nDemo finished.');
    if (!argv.includes('--exit') && !test) await waitForEnter();
    return shutdown(0);
  }

  if (play) {
    const M = require('./matchfile');
    const done = async () => { if (!argv.includes('--exit')) await waitForEnter(); return shutdown(0); };
    const file = M.find(argValue(argv, '--play'), [path.join(dataDir, 'captures'), path.join(exeDir, 'matches'), exeDir]);
    if (!file) {
      log('No match file to play. Drop one on "Play a match.bat": a recording from "Casters with match recorder.bat"');
      log('(saved in Casters\\captures), or a Rocket League replay turned into one by "Convert replay.bat".');
      return done();
    }
    if (/\.replay$/i.test(file)) {
      log(`"${path.basename(file)}" is a Rocket League replay. Drop it on "Convert replay.bat" first: that turns it into a match file and plays it.`);
      return done();
    }
    let events = [];
    try { events = M.load(file); } catch (e) { log(`Could not read "${path.basename(file)}": ${e.message}`); return done(); }
    if (events.length < 50) { log(`"${path.basename(file)}" has almost nothing in it (${events.length} events), so there's nothing to call.`); return done(); }
    const s = M.summary(events);
    const side = (n) => s.teams[n] + (s.players[n].length ? ` (${s.players[n].join(', ')})` : '');
    log(`Playing "${path.basename(file)}", about ${Math.max(1, Math.round(s.minutes))} min, as Rocket League sent it:`);
    log(`  ${side(0)} vs ${side(1)}\n`);
    // --sync ("Play a match.bat"): start on Space, to line it up with a video of the match
    const sync = argv.includes('--sync') && !!process.stdin.isTTY;
    if (argv.includes('--sync') && !sync) log('(No keyboard here, so the match starts straight away.)');
    let endKeys = () => {};
    if (sync) {
      log('To line it up with a video: press SPACE the moment the first kickoff countdown starts (when the 3 appears).');
      log('After every goal the casters hold at the next kickoff: press SPACE again when its countdown starts.');
      log('P pauses and carries on (pause the video too). Ctrl+C stops.\n');
      log('Waiting for SPACE...');
    }
    await new Promise((resolve) => {
      demoRun = M.run(events, (n, d) => commentary.handle(n, d), {
        onDone: resolve,
        sync,
        onWait: (n) => console.log(`  [kickoff ${n}: press SPACE when the countdown starts]`),
      });
      if (!sync) return;
      process.stdin.setRawMode(true);
      process.stdin.resume();
      const onKey = (buf) => {
        const k = buf.toString('utf8');
        if (k === '\u0003') { endKeys(); shutdown(0); return; }
        if (k === ' ') {
          const r = demoRun.release();
          if (r === 'started' || r === 'synced' || r === 'jumped') console.log('  [go]');
          else if (r === 'live') console.log('  [SPACE only works between a goal and the next kickoff]');
        } else if (k === 'p' || k === 'P') {
          console.log(demoRun.togglePause() ? '  [paused: P to carry on]' : '  [carrying on]');
        }
      };
      process.stdin.on('data', onKey);
      endKeys = () => { process.stdin.off('data', onKey); try { process.stdin.setRawMode(false); } catch (e) {} process.stdin.pause(); };
    });
    endKeys();
    while (speaker.busy) await new Promise((r) => setTimeout(r, 300));
    log('\nMatch finished.');
    return done();
  }

  // ---- Rocket League's Stats API
  let port = Number(argValue(argv, '--port')) || cfg.statsPort || 49123;
  if (process.platform === 'win32' && cfg.autoEnableStatsApi && !argValue(argv, '--port')) {
    const rl = require('./rlsetup');
    const dir = rl.findRocketLeague(cfg.rocketLeagueDir, log);
    if (!dir) {
      // 2.6.2: straight to the place to pick it
      log('Could not find Rocket League. Pick its folder in RL Career Casters Settings > More > Rocket League:');
      log('opening it now. (Steam: right-click Rocket League > Manage > Browse local files shows the folder;');
      log('Epic Games: Library > ... on Rocket League > Manage > the folder button next to Installation.)');
      const own = path.join(exeDir, 'RL Career Casters Settings.exe');
      const engine = process.execPath && /\.exe$/i.test(process.execPath) && !/node\.exe$/i.test(process.execPath) ? process.execPath : null;
      if (fs.existsSync(own) && engine && !argv.includes('--no-settings')) {
        try { require('child_process').spawn(own, ['--engine', engine, '--rl'], { detached: true, stdio: 'ignore' }).unref(); } catch (e) { log(`(Could not open the settings: ${e.message})`); }
      } else log('Or set "rocketLeagueDir" in Casters\\config.json to the game folder (the one with Binaries and TAGame in it).');
    } else {
      try {
        const r = rl.enableStatsApi({ rlDir: dir, dataDir, log });
        if (!cfg.statsPort) port = r.port;
        if (r.changed && rl.rocketLeagueRunning()) log('>>> Rocket League is already open: close it and start it again once, so it picks up the change. <<<');
      } catch (e) { log(`Could not check Rocket League's settings: ${e.message}`); }
    }
  }
  client = new StatsClient({ port, log });
  client.on('event', (n, d) => { if (capture) capture.event(n, d); commentary.handle(n, d); });
  client.on('status', (s) => { if (s === 'disconnected') speaker.stopAll(); });
  client.start();
  return new Promise(() => {}); // run until closed
}

module.exports = { main };
