'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const DEFAULTS = {
  volume: 100,
  chatter: 'normal',
  playByPlay: 'male',
  expressiveness: 0.7,
  checkLines: true,
  whisperModel: 'small.en',
  units: 'kph',
  ttsThreads: Math.max(2, Math.min(6, Math.floor(os.cpus().length / 3))),
  voicePack: 'auto',
  playByPlayPack: 'auto',
  analystPack: 'same',
  moreCasters: [],
  casters: 'auto',
  twoCasters: 'both',
  careerHub: 'auto',
  autoEnableStatsApi: true,
  rocketLeagueDir: '',
  statsPort: 0,
  audio: 'auto',
  cutIn: 'deciding',
  pronunciations: {},
  callMyName: false,
  myName: '',
  myNameSaid: '',
  language: 'en',
  crowd: 'lan',
  crowdVolume: 60,
  reverb: 'lan',
  reverbLevel: 30,
};

const HELP = {
  _help: [
    'Edit with Notepad, save, then restart the casters.',
    'volume: 0-100.  chatter: normal = broadcast pace (talks most of the time) | chatty = even more | quiet = big moments plus some colour | sparse = big moments only.',
    'playByPlay: male | female (who calls the action; the other caster is the analyst).',
    'expressiveness: 0.5 = steadier, 0.7 = normal, 0.9 = wilder (and the odd stumble).',
    'checkLines: re-record a line automatically when words come out garbled.',
    'whisperModel: tiny.en | base.en | small.en | medium.en: the speech recognizer that writes down what is said in voice pack clips (Settings > More).',
    'Voices: the clips in Casters\\voices (male/female x hype/lively/calm). Swap one for your own 8-12 second clip to change that voice; delete the folder to get the originals back.',
    'units: kph | mph.  rocketLeagueDir: only if the game is not found automatically (easier: Settings > More > Game folder > Browse).',
    'voicePack: auto = use a recorded voice pack (a .zip from the studio notebook next to the exe or in this folder); off = always use live voices.',
    'playByPlayPack / analystPack: which voice pack each caster uses (the easy way: RL Career Casters Settings). playByPlayPack: auto = the newest pack in your language | live | a pack\'s name. analystPack: same = the play-by-play\'s pack does both jobs | live | a pack\'s name (two packs = two casters).',
    'moreCasters: more casters on the call after the first two (2.6.2): a voice pack for each, by name, or "live" for a live voice, e.g. ["Friend pack", "live"]. There are two live voices, so live casters past the second share them. If analystPack is "same", the first of these is the second caster.',
    'twoCasters: both | roles. With two voices: both = both casters call the game, taking turns a stretch of play at a time, and the one not calling gives the analysis; a big moment is called over the top by the other one. roles = one on play-by-play, one on analysis.',
    'casters: auto | one | two. one = a single caster doing both jobs (a voice pack recorded in one voice); auto = one when the pack says it was recorded with one voice.',
    'careerHub: auto | off. auto = read your RL Career Hub season (event, stage, series, form, season stats) for the calls; it is only ever read, never changed.',
    'cutIn: deciding = only a game-deciding goal (takes the lead, overtime, or late and back within one) breaks into a line, at a pause between words; saves = saves can too.',
    'audio: auto = one steady audio stream that keeps Bluetooth headphones and TV audio awake, so no line loses its first word; basic = the old player (one sound per line), only if auto gives you trouble.',
    'pronunciations: fix how names are said, e.g. {"Kaydop": "Kay dop"}.',
    'callMyName: true = the casters say your name in the calls about you. myName: your name as it shows in the match. myNameSaid: your name spelled the way it\'s said ("Tech Tron"). With a voice pack that hasn\'t recorded your name, the live voice says it just before the pack\'s line.',
    'language: en | fr. fr = live commentary in French (French voices, downloaded once, about 92 MB). Only voice packs recorded in that language are used.',
    'crowd: lan | always | off. The crowd roars when a goal goes in, louder for bigger goals. lan = at LAN events (RL Career Hub Worlds and Majors, or an event in a city). crowdVolume: 0-100 (how loud the crowd is next to the casters).',
    'reverb: lan | always | off. Reverb on the casters: their mics go through the arena\'s PA and ring round the room, like at a LAN. reverbLevel: 0-100 (how much reverb).',
  ],
};

// over: settings to try without saving them (the Test button in Settings, 2.6)
function loadConfig(dataDir, log, over = null) {
  const file = path.join(dataDir, 'config.json');
  let user = {};
  if (fs.existsSync(file)) {
    try { user = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); }
    catch (e) { log(`config.json has a mistake in it (${e.message}). Using the default settings this time.`); user = {}; }
  }
  const cfg = { ...DEFAULTS, ...user, ...(over || {}) };
  delete cfg._help;
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify({ ...HELP, ...DEFAULTS }, null, 2));
  }
  cfg.volume = Math.max(0, Math.min(100, Number(cfg.volume) || 0));
  cfg.playByPlay = cfg.playByPlay === 'female' ? 'female' : 'male';
  cfg.expressiveness = Math.max(0.3, Math.min(1.0, Number(cfg.expressiveness) || 0.7));
  cfg.checkLines = cfg.checkLines !== false;
  cfg.ttsThreads = Math.max(1, Math.min(16, Number(cfg.ttsThreads) || DEFAULTS.ttsThreads));
  cfg.units = cfg.units === 'mph' ? 'mph' : 'kph';
  cfg.casters = ['one', 'two'].includes(cfg.casters) ? cfg.casters : 'auto';
  cfg.twoCasters = cfg.twoCasters === 'roles' ? 'roles' : 'both';
  cfg.careerHub = cfg.careerHub === 'off' ? 'off' : 'auto';
  cfg.chatter = ['sparse', 'quiet', 'normal', 'chatty'].includes(cfg.chatter) ? cfg.chatter : 'normal';
  cfg.audio = cfg.audio === 'basic' ? 'basic' : 'auto';
  cfg.cutIn = cfg.cutIn === 'saves' ? 'saves' : 'deciding';
  if (!cfg.pronunciations || typeof cfg.pronunciations !== 'object') cfg.pronunciations = {};
  // 2.5: your own name, said the way you wrote it
  cfg.callMyName = cfg.callMyName === true;
  cfg.myName = String(cfg.myName || '').trim();
  cfg.myNameSaid = String(cfg.myNameSaid || '').trim();
  if (cfg.callMyName && cfg.myName) cfg.pronunciations = { ...cfg.pronunciations, [cfg.myName]: cfg.myNameSaid || cfg.myName };
  cfg.language = /^(fr|french|fran[cç]ais)$/i.test(String(cfg.language || '').trim()) ? 'fr' : 'en';
  const venue = (v) => { const t = String(v).toLowerCase(); return v === false || t === 'off' ? 'off' : t === 'always' ? 'always' : 'lan'; };
  cfg.crowd = venue(cfg.crowd);
  cfg.reverb = venue(cfg.reverb);
  cfg.reverbLevel = Math.max(0, Math.min(100, Number.isFinite(Number(cfg.reverbLevel)) ? Number(cfg.reverbLevel) : 30));
  cfg.crowdVolume = Math.max(0, Math.min(100, Number.isFinite(Number(cfg.crowdVolume)) ? Number(cfg.crowdVolume) : 60));
  const seat = (v, d) => { const t = String(v === undefined || v === null ? d : v).trim(); return t || d; };
  cfg.playByPlayPack = seat(cfg.playByPlayPack, 'auto');
  if (/^(same|auto)$/i.test(cfg.playByPlayPack)) cfg.playByPlayPack = 'auto';
  if (/^live$/i.test(cfg.playByPlayPack)) cfg.playByPlayPack = 'live';
  cfg.analystPack = seat(cfg.analystPack, 'same');
  if (/^(same|live|auto)$/i.test(cfg.analystPack)) cfg.analystPack = cfg.analystPack.toLowerCase();
  // 2.6.2: more casters: a pack's name or "live" for each
  cfg.moreCasters = (Array.isArray(cfg.moreCasters) ? cfg.moreCasters : typeof cfg.moreCasters === 'string' && cfg.moreCasters.trim() ? [cfg.moreCasters] : [])
    .map((v) => String(v === undefined || v === null ? '' : v).trim()).filter(Boolean).map((v) => (/^live$/i.test(v) ? 'live' : v));
  return cfg;
}

module.exports = { loadConfig, DEFAULTS, HELP };
