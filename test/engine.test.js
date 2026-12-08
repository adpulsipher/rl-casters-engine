'use strict';
// Engine tests: run with `node app/test/engine.test.js` (no test framework needed).
// A fake clock drives the model, the director and the speaker, so these run in a moment.

const assert = require('assert');
const path = require('path');

// ---------------------------------------------------------------- a fake clock for everything
let NOW = 1e12, SEQ = 0;
const timers = new Map();
global.Date.now = () => NOW;
global.setTimeout = (fn, ms) => { const id = ++SEQ; timers.set(id, { at: NOW + (ms || 0), fn }); return id; };
global.clearTimeout = (id) => timers.delete(id);
global.setInterval = (fn, ms) => { const id = ++SEQ; const t = { at: NOW + ms, fn, every: ms }; timers.set(id, t); return id; };
global.clearInterval = (id) => timers.delete(id);
const tick = () => new Promise((r) => setImmediate(r));
async function advance(ms) {
  const end = NOW + ms;
  for (;;) {
    let best = null, bid = null;
    for (const [id, x] of timers) if (x.at <= end && (!best || x.at < best.at)) { best = x; bid = id; }
    if (!best) break;
    NOW = best.at;
    if (best.every) best.at += best.every; else timers.delete(bid);
    best.fn();
    await tick();
  }
  NOW = end;
}

const APP = path.join(__dirname, '..', 'app');
const { GameModel } = require(path.join(APP, 'engine/model'));
const { Library, MAX_PER_MATCH, MAX_SHORT, isShort } = require(path.join(APP, 'engine/library'));
const { Speaker } = require(path.join(APP, 'speaker'));
const { Commentary } = require(path.join(APP, 'commentary'));
const C = require(path.join(APP, 'engine/catalog'));

// a voice that has every line, each 1.5 s long
const voice = (has = () => true) => ({
  strict: true, info: {}, size: 1,
  has: (c) => has(c), find: (c) => has(c), durationOf: () => 1500,
  request: (c) => (has(c) ? Promise.resolve({ file: 'x', ms: 1500 }) : Promise.reject(new Error('no'))), prefetch() {},
});
class FakePlayer {
  constructor() { this.cur = null; this.log = []; }
  play(clip) { this.log.push(clip); return new Promise((r) => { const id = setTimeout(() => { this.cur = null; r(true); }, clip.ms); this.cur = { id, r }; }); }
  stop() { if (this.cur) { clearTimeout(this.cur.id); this.cur.r(false); this.cur = null; } }
  fadeOut() { this.stop(); }
}
const P = (n, t) => ({ Name: n, Shortcut: 1, TeamNum: t });
const players = [['A1', 0], ['A2', 0], ['A3', 0], ['B1', 1], ['B2', 1], ['B3', 1]];
const state = (score = [0, 0], time = 300, extra = {}) => ({
  Players: players.map(([n, t]) => ({ ...P(n, t), Goals: 0, Saves: 0, Shots: 0, Assists: 0, Demos: 0, Score: 0 })),
  Game: { Teams: [{ Name: 'Blue', TeamNum: 0, Score: score[0] }, { Name: 'Orange', TeamNum: 1, Score: score[1] }], TimeSeconds: time, bOvertime: false, Ball: { Speed: 1000, TeamNum: 0 }, bReplay: false, ...extra },
});
const hit = (n, t, x, y, z = 93, post = 1200) => ({ Players: [P(n, t)], Ball: { PreHitSpeed: 500, PostHitSpeed: post, Location: { X: x, Y: y, Z: z } } });

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ---------------------------------------------------------------- the library
test('library never gives a sentence twice in a match (a short call at most twice)', () => {
  for (const cat of ['save_generic', 'save_g_short']) {
    const lib = new Library({ tts: voice() });
    const seen = new Map();
    for (let i = 0; i < 200; i++) {
      const c = lib.pick([cat]);
      if (!c) break;
      lib.said(c);
      seen.set(c.text, (seen.get(c.text) || 0) + 1);
    }
    for (const [t, n] of seen) assert.ok(n <= (isShort({ text: t }) ? MAX_SHORT : MAX_PER_MATCH), `${t} said ${n} times`);
    assert.strictEqual(lib.pick([cat]), null, 'runs out instead of a repeat');
  }
});
test('library uses every line once in a match, and starts over next match', () => {
  const lib = new Library({ tts: voice() });
  const cat = 'save_generic';
  const n = C.LINES[cat].length;
  const first = new Set();
  for (let i = 0; i < n; i++) { const c = lib.pick([cat]); lib.said(c); first.add(c.text); }
  assert.strictEqual(first.size, n, 'every line once');
  assert.strictEqual(lib.pick([cat]), null, 'nothing twice in a match');
  lib.newMatch();
  assert.ok(lib.pick([cat]), 'a new match can use them again');
});
test('a sentence stays out for three games in a row, and that survives a restart', () => {
  const lib = new Library({ tts: voice() });
  const all = lib.options(['save_generic']);
  const x = all.find((c) => !isShort(c));
  lib.said(x);
  const other = all.filter((c) => c.text !== x.text && !isShort(c));
  lib.newMatch(); // game 2
  lib.said(other[0]);
  assert.ok(!lib.unused(x, 0), 'not in game 2');
  assert.ok(lib.unused(x, 1), 'but there if a call would have nothing else');
  const saved = JSON.parse(JSON.stringify(lib.dump()));
  const again = new Library({ tts: voice() });
  again.load(saved);
  again.newMatch(); // game 3, after a restart
  again.said(other[1]);
  assert.ok(!again.unused(x, 0), 'not in game 3 either');
  again.newMatch(); // game 4
  assert.ok(again.unused(x, 0), 'back in game 4');
  const old = new Library({ tts: voice() });
  old.load([[x.text, 1]]); // a 2.0 save file
  assert.ok(old.unused(x, 0));
});
test('library treats a sentence template as said, whatever name was in it', () => {
  const lib = new Library({ tts: voice() });
  let a = null;
  for (let i = 0; i < 40 && (!a || isShort(a)); i++) a = lib.pick([['save', { name: 'Vatira' }]]); // a sentence, not a short call
  lib.said(a);
  for (let i = 0; i < 40; i++) {
    const b = lib.pick([['save', { name: 'Zen' }]]);
    if (!b) break;
    assert.notStrictEqual(b.tpl, a.tpl, `"${a.tpl}" came back with another name`);
    lib.said(b);
  }
});
test('library respects the time there is', () => {
  const lib = new Library({ tts: { ...voice(), durationOf: (c) => c.text.length * 100 } });
  const c = lib.pick(['filler_g_color'], {}, { maxMs: 2500 });
  assert.ok(!c || c.text.length * 100 <= 2500);
});
test('library only uses recorded lines with a voice pack', () => {
  const only = 'Saved!';
  const lib = new Library({ tts: voice((c) => c.text === only) });
  assert.strictEqual(lib.pick(['save_generic', 'save_g_short']).text, only);
});

// ---------------------------------------------------------------- the model
const model = () => { const m = new GameModel({ now: () => NOW }); m.handle('MatchCreated'); m.handle('UpdateState', state()); m.handle('CountdownBegin'); m.handle('RoundStarted'); return m; };
test('a goal is counted once even if the score update comes first', () => {
  const m = model();
  m.handle('UpdateState', state([1, 0]));
  const out = m.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { X: 0, Y: 5200, Z: 100 }, BallLastTouch: { Player: P('A1', 0) } });
  assert.deepStrictEqual(out.find((o) => o.type === 'goal').after, [1, 0]);
  assert.deepStrictEqual(m.m.score, [1, 0]);
  assert.strictEqual(m.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { X: 0, Y: 5200, Z: 100 } }).length, 0, 'the same goal twice');
});
test('own goal only when no scorer on the scoring team', () => {
  let m = model();
  let g = m.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 }, BallLastTouch: { Player: P('B1', 1) } }).find((o) => o.type === 'goal');
  assert.strictEqual(g.own, false, 'a deflection off a defender is still the attacker\'s goal');
  m = model();
  g = m.handle('GoalScored', { Scorer: {}, ImpactLocation: { Y: 5200 }, BallLastTouch: { Player: P('B1', 1) } }).find((o) => o.type === 'goal');
  assert.strictEqual(g.own, true);
  assert.strictEqual(g.team, 0, 'the goal it went in decides who scored');
});
test('no own goal from a guess: the scorer is credited to the other team and only the net says otherwise (2.6.2)', () => {
  // online: Orange's B1 scores, but the event's impact says Orange's net, and the scoreboard hasn't counted it yet
  let m = model();
  let g = m.handle('GoalScored', { Scorer: P('B1', 1), ImpactLocation: { Y: 5200 }, BallLastTouch: { Player: P('B1', 1) } }).find((o) => o.type === 'goal');
  assert.strictEqual(g.own, false, 'not called an own goal');
  // the scoreboard has just counted it for Blue, and Blue's credited nobody: that is one
  m = model();
  m.handle('UpdateState', state([1, 0]));
  g = m.handle('GoalScored', { Scorer: {}, ImpactLocation: { Y: -5200 }, BallLastTouch: { Player: P('B1', 1) } }).find((o) => o.type === 'goal');
  assert.strictEqual(g.team, 0); assert.strictEqual(g.own, true);
  // our count off from earlier (we have 2-0, the game 1-0): Orange's goal is still Orange's, from the scoreboard's change
  m = model();
  m.m.score = [2, 0]; m.m.stateScore = [1, 0];
  m.handle('UpdateState', state([1, 1]));
  g = m.handle('GoalScored', { Scorer: P('B1', 1), BallLastTouch: { Player: P('B1', 1) } }).find((o) => o.type === 'goal');
  assert.strictEqual(g.team, 1); assert.strictEqual(g.own, false);
});
test('touches during a replay are not live play', () => {
  const m = model();
  m.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 } });
  m.handle('GoalReplayStart');
  assert.strictEqual(m.handle('BallHit', hit('A1', 0, 0, 3000)).length, 0);
  assert.strictEqual(m.handle('StatfeedEvent', { EventName: 'Save', MainTarget: P('B1', 1) }).length, 0);
});
test('save and epic save arriving together make one big save', async () => {
  const m = model();
  m.handle('BallHit', hit('B1', 1, 0, 5000, 100));
  m.handle('StatfeedEvent', { EventName: 'Save', MainTarget: P('B1', 1) });
  m.handle('StatfeedEvent', { EventName: 'EpicSave', MainTarget: P('B1', 1) });
  NOW += 200;
  const saves = m.tick().filter((o) => o.type === 'save');
  assert.strictEqual(saves.length, 1);
  assert.ok(saves[0].big);
});
test('a pass needs distance, and not a scramble', () => {
  const m = model();
  m.handle('BallHit', hit('A1', 0, 0, 0)); NOW += 1000; // kickoff contact
  m.handle('BallHit', hit('A1', 0, 0, 200)); NOW += 900;
  let out = m.handle('BallHit', hit('A2', 0, 0, 1400));
  assert.ok(out.some((o) => o.type === 'pass'), 'A1 to A2 over 12 m');
  NOW += 300;
  out = m.handle('BallHit', hit('A3', 0, 0, 1500));
  assert.ok(!out.some((o) => o.type === 'pass'), '1 m is a touch, not a pass');
});
test('a missed kickoff event still gets play going', () => {
  const m = new GameModel({ now: () => NOW });
  m.handle('MatchCreated'); m.handle('UpdateState', state([0, 0], 300)); m.handle('CountdownBegin');
  NOW += 3000; m.handle('UpdateState', state([0, 0], 299));
  assert.ok(m.live());
});
test('play resumes after a goal even without kickoff events', () => {
  const m = model();
  m.handle('UpdateState', state([0, 0], 250));
  m.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 } });
  NOW += 15000; m.handle('UpdateState', state([1, 0], 250));
  NOW += 1000; m.handle('UpdateState', state([1, 0], 249));
  assert.ok(m.live());
});
test('joining mid-match works', () => {
  const m = new GameModel({ now: () => NOW });
  const out = m.handle('UpdateState', state([2, 1], 120));
  assert.ok(out.some((o) => o.type === 'joined_late'));
  NOW += 1600; m.handle('UpdateState', state([2, 1], 119));
  assert.deepStrictEqual(m.m.score, [2, 1], 'catches up with the game\'s score');
});
test('rubbish in, no crash', () => {
  const m = model();
  for (const [e, d] of [['BallHit', {}], ['BallHit', { Players: [null] }], ['StatfeedEvent', {}], ['GoalScored', {}], ['UpdateState', { Players: [null, {}], Game: { Teams: [null] } }],
    ['CrossbarHit', {}], ['Nope', null], ['ClockUpdatedSeconds', { TimeSeconds: 'x' }], ['MatchEnded', {}], ['PlayerLeft', {}]]) {
    try { m.handle(e, d); m.tick(); } catch (err) { if (!/null|undefined/.test(err.message)) throw err; throw new Error(`${e}: ${err.message}`); }
  }
});

// ---------------------------------------------------------------- the whole engine
async function engine(opts = {}) {
  const player = new FakePlayer();
  const said = [];
  const speaker = new Speaker({ tts: voice(opts.has), player, log: () => {}, oneVoice: true, onLine: (c) => said.push({ at: NOW, ...c }) });
  const c = new Commentary({ tts: voice(opts.has), speaker, config: { chatter: opts.pace || 'normal', pronunciations: {} }, log: (m) => { if (/error/i.test(m)) throw new Error(m); }, statePath: null });
  c.handle('MatchCreated'); c.handle('UpdateState', state()); c.handle('MatchInitialized'); c.handle('CountdownBegin');
  await advance(3000); c.handle('RoundStarted');
  return { c, said, player, speaker };
}
test('a game-deciding goal (one that takes the lead) cuts in at once', async () => {
  const { c, said } = await engine();
  await advance(1000); c.handle('BallHit', hit('A1', 0, 0, 0)); await advance(5000);
  const before = said.length;
  c.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 } });
  await advance(400);
  const call = said.slice(before).find((x) => /goal/.test(x.cat));
  assert.ok(call, 'goal called');
  assert.ok(NOW - call.at < 400);
  c.close();
});
test('a goal cuts in over analysis at the next pause between words, even one that decides nothing (2.5)', async () => {
  const { c, said, speaker } = await engine();
  c.handle('UpdateState', state([3, 0], 200)); await advance(1600); c.handle('UpdateState', state([3, 0], 199)); // 3-0 up
  await advance(2000);
  assert.deepStrictEqual(c.model.m.score, [3, 0]);
  // a colour line (a call about the play itself - the shot, the touch - is followed at the next
  // pause between words instead: next test)
  for (let i = 0; i < 40 && speaker.current; i++) await advance(200);
  c.director.say('color', 20, [c.lib.pick(['filler_g_color'], {}, { allowRepeat: true })]);
  await advance(300);
  assert.ok(speaker.current, 'a line is being said');
  const ends = speaker.current.clipEnd;
  const before = said.length;
  const scoredAt = NOW;
  c.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 } });
  c.handle('UpdateState', state([4, 0], 199));
  await advance(4000);
  const call = said.slice(before).find((x) => /^goal/.test(x.cat));
  assert.ok(call, 'goal called');
  assert.ok(ends - scoredAt < 800 || call.at < ends, `cut in before the analysis ended (${call.at - ends} ms)`);
  assert.ok(call.at - scoredAt < 1200, `called within a pause of the goal (${call.at - scoredAt} ms)`);
  assert.ok(!/^goal$|^goal_generic$/.test(call.cat), `4-0 isn't celebrated like a big goal (${call.cat})`);
  c.close();
});
test('a goal follows a call about the play (the shot) at the next pause, not the end of it', async () => {
  const { c, said, speaker } = await engine();
  c.handle('UpdateState', state([3, 0], 200)); await advance(1600); c.handle('UpdateState', state([3, 0], 199));
  await advance(2000);
  for (let i = 0; i < 40 && speaker.current; i++) await advance(200);
  c.director.say('shot', 60, [c.lib.pick(['filler_g_color'], {}, { allowRepeat: true })]); // a long line, said as the shot call
  await advance(300);
  const ends = speaker.current.clipEnd;
  const before = said.length;
  c.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 } });
  c.handle('UpdateState', state([4, 0], 199));
  await advance(4000);
  const call = said.slice(before).find((x) => /^goal/.test(x.cat));
  assert.ok(call, 'goal called');
  assert.ok(call.at < ends - 300, `it didn't wait for the shot line to end (${call.at - ends} ms)`);
  c.close();
});
test('which goals decide the game', async () => {
  const { c } = await engine();
  const D = c.director;
  const g = (before, team, extra = {}) => ({ before, after: before.map((v, i) => (i === team ? v + 1 : v)), team, overtime: false, ...extra });
  D.model.m.time = 200;
  assert.ok(D.decisive(g([0, 0], 0)), 'first goal takes the lead');
  assert.ok(D.decisive(g([2, 2], 1)), 'a go-ahead goal');
  assert.ok(!D.decisive(g([1, 0], 0)), '2-0 is not deciding');
  assert.ok(!D.decisive(g([2, 0], 1)), '2-1 with 200 s left is not');
  assert.ok(D.decisive(g([0, 0], 0, { overtime: true })), 'overtime');
  D.model.m.time = 45;
  assert.ok(D.decisive(g([3, 1], 1)), '3-2 with 45 s left: back within one');
  assert.ok(D.decisive(g([2, 1], 1)), 'level with 45 s left');
  assert.ok(!D.decisive(g([2, 1], 0)), 'going 3-1 up late is not');
  c.close();
});
test('an early routine save gets a calm line, not a miracle', async () => {
  for (let n = 0; n < 6; n++) {
    const { c, said } = await engine();
    c.handle('UpdateState', state([0, 0], 280));
    await advance(6000);
    const before = said.length;
    c.handle('BallHit', hit('B1', 1, 0, 5000, 100));
    c.handle('StatfeedEvent', { EventName: 'Save', MainTarget: P('B1', 1) });
    c.handle('StatfeedEvent', { EventName: 'EpicSave', MainTarget: P('B1', 1) });
    await advance(3000);
    const call = said.slice(before).find((x) => x.kind === 'save' || /save|defend|filler/.test(x.cat));
    if (call) assert.ok(!/epicsave|impossible|miracle|unbelievable|incredible|how did/i.test(call.cat + ' ' + call.text), `early save called "${call.text}"`);
    c.close();
  }
});
test('a line is broken off at a pause between words', async () => {
  const fs = require('fs'), os = require('os');
  const { gapsOf } = require(path.join(APP, 'speaker'));
  const sr = 24000, x = new Float32Array(sr * 2);
  for (let i = 0; i < x.length; i++) { const t = i / sr; x[i] = (t > 0.1 && t < 0.7) || (t > 0.85 && t < 1.8) ? 0.3 * Math.sin(2 * Math.PI * 220 * t) : 0; }
  const { wavBuffer } = require(path.join(APP, 'tts'));
  const f = path.join(os.tmpdir(), `rlcc-gap-${process.pid}.wav`);
  fs.writeFileSync(f, wavBuffer(x, sr));
  const gaps = gapsOf(f);
  fs.unlinkSync(f);
  assert.ok(gaps.some((g) => g >= 700 && g <= 790), `the pause at 0.70-0.85 s is found (${gaps})`);
});
test('lines come out at the same loudness, whatever level they were recorded at', () => {
  const { processVoice } = require(path.join(APP, 'tts'));
  const sr = 24000;
  const make = (amp) => { const x = new Float32Array(sr * 1.5); for (let i = 0; i < x.length; i++) { const t = i / sr; x[i] = t > 0.2 && t < 1.3 ? amp * Math.sin(2 * Math.PI * 180 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t)) : 0; } return x; };
  const level = (x) => { let s = 0, n = 0; for (const v of x) if (Math.abs(v) > 0.005) { s += v * v; n++; } return 10 * Math.log10(s / n); };
  const quiet = level(processVoice(make(0.05), sr)), loud = level(processVoice(make(0.6), sr));
  assert.ok(Math.abs(quiet - loud) < 1.5, `quiet ${quiet.toFixed(1)} dB vs loud ${loud.toFixed(1)} dB`);
  let peak = 0; for (const v of processVoice(make(0.9), sr)) peak = Math.max(peak, Math.abs(v));
  assert.ok(peak <= 10 ** (-1 / 20) + 1e-3, 'peaks stay under -1 dBFS');
});
test('broadcast pace: the caster keeps talking through live play', async () => {
  const { c, said } = await engine();
  for (let i = 0; i < 60; i++) {
    const [n, t] = players[i % 6];
    c.handle('BallHit', hit(n, t, ((i * 977) % 6000) - 3000, ((i * 1543) % 8000) - 4000));
    c.handle('UpdateState', state([0, 0], 297 - i));
    await advance(1000);
  }
  const talking = said.filter((x) => x.at > NOW - 60000).length * 1500;
  assert.ok(talking > 25000, `talked for ${talking} ms of 60 s`);
  const counts = new Map(); for (const x of said) counts.set(x.text, (counts.get(x.text) || 0) + 1);
  assert.ok(Math.max(...counts.values()) <= 2);
  c.close();
});
test('sparse pace says much less', async () => {
  const { c, said } = await engine({ pace: 'sparse' });
  for (let i = 0; i < 60; i++) { const [n, t] = players[i % 6]; c.handle('BallHit', hit(n, t, 0, ((i * 1543) % 8000) - 4000)); await advance(1000); }
  assert.ok(said.length < 12, `${said.length} lines`);
  c.close();
});
test('works with only the old line bank (no 2.0 lines recorded)', async () => {
  const OLD = require(path.join(APP, 'lines'));
  const oldText = new Set();
  for (const list of Object.values(OLD)) for (const t of list) oldText.add(t.replace(/\{\w+\}/g, '').slice(0, 12));
  const { c, said } = await engine({ has: (clip) => !!clip.cat ? !require(path.join(APP, 'lines2')).LINES[clip.cat] : true });
  for (let i = 0; i < 40; i++) { const [n, t] = players[i % 6]; c.handle('BallHit', hit(n, t, 0, ((i * 1543) % 8000) - 4000)); await advance(1000); }
  c.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 } }); await advance(3000);
  assert.ok(said.some((x) => /goal/.test(x.cat)), 'still calls the goal');
  c.close();
});
test('a tied match end calls no winner', async () => {
  const { c, said } = await engine();
  c.handle('MatchEnded', { WinnerTeamNum: 1 }); await advance(5000);
  assert.ok(!said.some((x) => /^end/.test(x.cat)));
  c.close();
});

// ---------------------------------------------------------------- 2.1.2: RL Career Hub's series flow
// RL Career Hub opens the match ~20 s before anyone is in it, names the teams a moment before
// kickoff, and closes the match right after the podium. The live game gives speeds in km/h and
// can send each stat event once per player.
const lobby = (time = 300) => ({ Players: [], Game: { Teams: [{ Name: 'BLUE', TeamNum: 0, Score: 0 }, { Name: 'Orange', TeamNum: 1, Score: 0 }], TimeSeconds: time, bOvertime: false, Ball: { Speed: 0, TeamNum: 255 }, bReplay: false } });
const named = (score = [0, 0], time = 300) => { const s = state(score, time); s.Game.Teams[0].Name = 'Gentle Mates'; s.Game.Teams[1].Name = 'SK Gaming'; return s; };
async function hubGame(c, said, { score = [3, 1], winner = 0 } = {}) {
  c.handle('MatchCreated');
  for (let i = 0; i < 40; i++) { c.handle('UpdateState', lobby()); await advance(500); } // 20 s of empty lobby
  const quiet = said.length;
  for (let i = 0; i < 6; i++) { c.handle('UpdateState', state()); await advance(500); } // the players are in
  c.handle('UpdateState', named()); await advance(150);
  c.handle('MatchInitialized'); c.handle('CountdownBegin'); await advance(4000); c.handle('RoundStarted');
  for (let i = 0; i < 20; i++) { c.handle('UpdateState', named([0, 0], 300 - i)); await advance(1000); }
  c.handle('UpdateState', named(score, 120)); await advance(2000); c.handle('UpdateState', named(score, 120)); await advance(2000);
  c.handle('MatchEnded', { WinnerTeamNum: winner }); await advance(3000);
  c.handle('PodiumStart'); await advance(300); c.handle('MatchDestroyed'); await advance(4000);
  return quiet;
}
test('an empty lobby is not live play: no talking until the players are in, then the intro', async () => {
  const player = new FakePlayer();
  const said = [];
  const speaker = new Speaker({ tts: voice(), player, log: () => {}, oneVoice: true, onLine: (x) => said.push({ at: NOW, ...x }) });
  const c = new Commentary({ tts: voice(), speaker, config: { chatter: 'normal', pronunciations: {} }, log: () => {}, statePath: null });
  const t0 = NOW;
  c.handle('MatchCreated');
  for (let i = 0; i < 40; i++) { c.handle('UpdateState', lobby()); await advance(500); }
  assert.strictEqual(said.length, 0, `nothing over the empty lobby (${said.map((x) => x.text).join(' | ')})`);
  assert.ok(!c.match.joinedLate && c.model.m.phase === 'pre', 'not taken for a match joined late');
  for (let i = 0; i < 8; i++) { c.handle('UpdateState', state()); await advance(500); }
  const intro = said.find((x) => /^intro|^stage_/.test(x.cat));
  assert.ok(intro, 'the match is introduced once the players are in');
  assert.ok(intro.at - t0 >= 20000, 'and not before');
  c.close();
});
test('the next game of the series is introduced as game two, after the series score', async () => {
  const player = new FakePlayer();
  const said = [];
  const speaker = new Speaker({ tts: voice(), player, log: () => {}, oneVoice: true, onLine: (x) => said.push({ at: NOW, ...x }) });
  // RL Career Hub's save says game 1 the whole series (it's written when the series is over)
  const hub = { contextFor: ({ players: ps }) => (!ps.length ? null : { teamNames: ['Gentle Mates', 'SK Gaming'], game: 1, wins: [0, 0], bestOf: 5, stage: 'semi', describe: 'GM vs SK' }) };
  const logs = [];
  const c = new Commentary({ tts: voice(), speaker, config: { chatter: 'normal', pronunciations: {} }, log: (m) => logs.push(m), statePath: null, hub });
  await hubGame(c, said);
  assert.ok(said.some((x) => x.cat === 'intro_blue') && said.some((x) => x.cat === 'intro_orange'), 'game 1 introduces both teams');
  const g1End = said.length;
  assert.ok(said.some((x) => /^end/.test(x.cat)), 'the result is said, though the match closed right after the podium');
  await hubGame(c, said);
  const g2 = said.slice(g1End);
  assert.ok(g2.some((x) => x.cat === 'series_lead' || x.cat === 'series_score'), 'the series score after game 1');
  assert.ok(g2.some((x) => x.cat === 'intro_game' && /two/.test(x.text)), `game two (${g2.map((x) => x.text).join(' | ')})`);
  assert.ok(logs.some((m) => /Game 2 of the series \(1-0\)/.test(m)), logs.join('\n'));
  assert.deepStrictEqual(c.series.wins, [2, 0]);
  c.close();
});
test('the live game gives speeds in km/h; match files in uu/s', () => {
  const live = new GameModel();
  assert.ok(Math.abs(live.speed(100) - 2778) < 2, 'km/h is converted');
  const file = new GameModel();
  file.speed(1800);
  assert.strictEqual(file.speed(100), 100, 'once a speed over 250 is seen, it is uu/s');
});
test('a stat event sent once per player counts once', () => {
  const m = new GameModel();
  m.handle('MatchCreated'); m.handle('UpdateState', state()); m.handle('CountdownBegin'); m.handle('RoundStarted');
  for (let i = 0; i < 7; i++) m.handle('StatfeedEvent', { EventName: 'Demolish', MainTarget: P('A1', 0), SecondaryTarget: P('B1', 1) });
  assert.strictEqual(m.stat('A1', 'demos'), 1);
});
test('"they just need to convert" only for a side that is level or behind', async () => {
  const { c } = await engine();
  const M = c.model.m;
  M.score = [4, 0];
  for (const p of M.players.values()) p.shots = p.team === 0 ? 4 : 0;
  for (let i = 0; i < 200; i++) {
    const r = c.director.colourLine(9000);
    const t = r && r.clips.map((x) => x.cat).join(',');
    assert.ok(!/filler_shots/.test(t || ''), 'not for a team four up');
  }
  c.close();
});

// ---------------------------------------------------------------- 2.2: game state lines
test('a quiet start gets the quiet-start lines, a decided game the blowout ones, and deep in it the casters drift off', async () => {
  const { c } = await engine();
  await advance(5000); // past the kickoff
  const D = c.director, M = c.model.m;
  M.score = [0, 0]; M.time = 280; M.lastShot = null;
  const cats = new Set();
  for (let i = 0; i < 300; i++) { D.earlyAt = 0; const r = D.colourLine(9000); if (r) r.clips.forEach((x) => cats.add(x.cat)); }
  assert.ok([...cats].some((k) => /^filler_early/.test(k)), [...cats].join(','));
  M.score = [5, 0]; M.time = 100;
  cats.clear();
  for (let i = 0; i < 300; i++) { D.driftAt = 0; const r = D.colourLine(9000); if (r) r.clips.forEach((x) => cats.add(x.cat)); }
  assert.ok([...cats].some((k) => /^drift_/.test(k)), `drifts off (${[...cats].join(',')})`);
  assert.ok([...cats].some((k) => /blowout/.test(k)), 'blowout lines');
  M.score = [1, 1]; M.time = 150;
  for (let i = 0; i < 200; i++) { const r = D.colourLine(9000); assert.ok(!r || !r.clips.some((x) => /^drift_|blowout|filler_early/.test(x.cat)), 'not in a close game'); }
  c.close();
});
test('a team that answers straight back gets a "what a response" line; the team behind, a "how will they respond"', async () => {
  const { c } = await engine();
  c.handle('UpdateState', state([0, 0], 200)); await advance(1600); c.handle('UpdateState', state([0, 0], 199));
  c.handle('GoalScored', { Scorer: P('B1', 1), ImpactLocation: { Y: -5200 } }); c.handle('UpdateState', state([0, 1], 199)); await advance(3000);
  assert.ok(c.director.topics.some((t) => t.key === 'bounce_back'), c.director.topics.map((t) => t.key).join(','));
  await advance(20000); c.handle('UpdateState', state([0, 1], 170));
  c.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 } }); c.handle('UpdateState', state([1, 1], 170)); await advance(300);
  const keys = c.director.topics.map((t) => t.key);
  assert.ok(keys.includes('response') && keys.includes('back_level'), keys.join(','));
  c.close();
});

test('a pack recorded with a caster name opens the first broadcast with it; other packs never do', async () => {
  const run = async (casters) => {
    const tts = { ...voice(), info: { casters } };
    const said = [];
    const speaker = new Speaker({ tts, player: new FakePlayer(), log: () => {}, oneVoice: true, onLine: (x) => said.push(x) });
    const c = new Commentary({ tts, speaker, config: { chatter: 'normal', pronunciations: {} }, log: () => {}, statePath: null });
    c.handle('MatchCreated');
    for (let i = 0; i < 12; i++) { c.handle('UpdateState', state()); await advance(500); }
    c.close();
    return said;
  };
  const mine = await run({ pbp: 'explosivegopher', color: 'explosivegopher' });
  const first = mine.find((x) => /^intro|^stage_/.test(x.cat));
  assert.ok(first && first.cat === 'intro_self' && /explosivegopher/i.test(first.text), `opens with his name (${first && first.text})`);
  const plain = await run({ pbp: 'Caster', color: 'Caster' });
  assert.ok(plain.some((x) => x.cat === 'intro') && !plain.some((x) => x.cat === 'intro_self'), 'a pack without a caster name keeps the usual welcome');
});

test('a line re-recorded in a newer add-on (a name fixed) wins over the old take', async () => {
  const { PackSet } = require('../app/pack');
  const fake = (created, lines, tag) => ({
    info: { name: 'My casters', created, players: [], teams: [] }, size: lines.length,
    has: (c) => lines.includes(c.text), find: (c) => (lines.includes(c.text) ? { tag } : null),
    request: () => Promise.resolve({ file: tag, ms: 1000 }), durationOf: () => 1000, prefetch() {}, close() {},
  });
  const main = fake('2026-11-20T10:00:00+00:00', ['What a save from Rw9!', 'Saved!', 'Big touch.'], 'main');
  const fix = fake('2026-11-27T10:00:00+00:00', ['What a save from Rw9!'], 'fix');
  const set = new PackSet([main, fix]);
  assert.strictEqual((await set.request({ role: 'pbp', text: 'What a save from Rw9!' })).file, 'fix');
  assert.strictEqual((await set.request({ role: 'pbp', text: 'Saved!' })).file, 'main');
  assert.strictEqual(set.info.name, 'My casters + 1 add-on');
});

// ---------------------------------------------------------------- 2.5: commentary, not just calls
test('no line is said three times in a match, short calls included', () => {
  const { Library } = require(path.join(APP, 'engine/library'));
  const L = new Library({ tts: voice(), now: () => NOW });
  L.newMatch();
  const seen = new Map();
  for (let i = 0; i < 400; i++) {
    const c = L.pick(['shot_g'], {}, { allowRepeat: true });
    if (!c) break;
    L.said(c); seen.set(c.text, (seen.get(c.text) || 0) + 1);
    NOW += 31000;
  }
  for (const [t, n] of seen) assert.ok(n <= 2, `"${t}" said ${n} times`);
});
test('quick calls of the play share one budget: not two inside a few seconds', async () => {
  const { c, said } = await engine();
  await advance(8000);
  const before = said.length;
  for (let i = 0; i < 12; i++) {
    const [n, t] = players[i % 6];
    c.handle('BallHit', hit(n, t, ((i * 977) % 6000) - 3000, -3000 + (i % 3) * 3000));
    c.handle('UpdateState', state([0, 0], 280 - i)); await advance(500);
  }
  await advance(2000);
  const quick = said.slice(before).filter((x) => /^(pbp_touch|pbp_clear|pbp_clear_g|pbp_fifty_g|pbp_aerial_g|aerial|pbp_wall|pbp_wall_g|pbp_defend_g|pbp_turnover_g|pbp_flow_g|pbp_pass|pbp_pass_g)$/.test(x.cat));
  for (let i = 1; i < quick.length; i++) assert.ok(quick[i].at - quick[i - 1].at >= 3000, `two quick calls ${quick[i].at - quick[i - 1].at} ms apart`);
  c.close();
});
test('RL Career Hub is asked again when the players come in after the intro', async () => {
  const player = new FakePlayer();
  const speaker = new Speaker({ tts: voice(), player, log: () => {}, oneVoice: true });
  let asked = 0;
  const hub = { contextFor: ({ players: ps }) => { asked++; return ps.length ? { teamNames: ['Alpha', 'Bravo'], describe: 'Alpha vs Bravo', game: 1, wins: [0, 0], bestOf: 5, kind: 'regional', stage: 'semi', place: [1, 4], placeIfWin: [0, 4], form: [] } : null; } };
  const c = new Commentary({ tts: voice(), speaker, config: { chatter: 'normal', pronunciations: {} }, log: () => {}, statePath: null, hub });
  // the countdown starts the intro before anyone is in the match
  c.handle('MatchCreated'); c.handle('UpdateState', { Game: { Teams: [{ Name: 'Blue', Score: 0 }, { Name: 'Orange', Score: 0 }], TimeSeconds: 300, bOvertime: false, bReplay: false, bHasWinner: false }, Players: [] });
  c.handle('MatchInitialized'); c.handle('CountdownBegin');
  await advance(1000);
  assert.ok(!c.director.ctx.hub, 'no players yet: nothing from the Hub');
  c.handle('UpdateState', state()); await advance(3000);
  assert.ok(c.director.ctx.hub && c.director.ctx.hub.place, 'asked again once the players were in');
  assert.strictEqual(c.teamName(0), 'Alpha');
  c.close();
});

test('one voice pack per seat: each caster only says lines their own pack has (2.5)', () => {
  const { SeatVoices } = require(path.join(APP, 'pack'));
  const { Library } = require(path.join(APP, 'engine/library'));
  const packOf = (name, ok) => ({ strict: true, info: { name, casters: { pbp: name, color: name }, oneVoice: true, players: [], teams: [] }, size: 1,
    has: ok, find: ok, durationOf: () => 1500, request: (c) => (ok(c) ? Promise.resolve({ file: name, ms: 1500 }) : Promise.reject(new Error('no'))) });
  // the play-by-play pack has everything; the analyst's only its filler_color lines
  const A = packOf('alpha', () => true), B = packOf('bravo', (c) => c.role !== 'color' || /^Good, smart/.test(c.text) || c.cat === 'filler_color');
  const seats = new SeatVoices({ pbp: A, color: B });
  assert.ok(seats.strict && !seats.info.oneVoice);
  assert.deepStrictEqual(seats.info.casters, { pbp: 'alpha', color: 'bravo' });
  const L = new Library({ tts: seats, now: () => NOW });
  const colour = L.options(['filler_g_color', 'filler_color']).filter((c) => c.role === 'color');
  assert.ok(colour.length && colour.every((c) => B.has(c)), 'the analyst only gets the lines in their pack');
  const pbp = L.options(['pbp_touch_g', 'shot_g']);
  assert.ok(pbp.length > 5, 'the play-by-play gets theirs');
  // a live analyst can say anything; the pack's seat still only what it recorded
  const liveVoice = { strict: false, info: {}, has: () => false, durationOf: () => 0, request: () => Promise.resolve({ file: 'x', ms: 1500 }) };
  const mixed = new SeatVoices({ pbp: B, color: liveVoice });
  assert.ok(!mixed.strict && mixed.isPack('pbp') && !mixed.isPack('color'));
  assert.ok(mixed.recorded({ role: 'color', text: 'anything at all' }));
});
test('voice packs say which language they are in; packs from before 2.5 are English', () => {
  const { languageOf } = require(path.join(APP, 'pack'));
  assert.strictEqual(languageOf({}), 'en');
  assert.strictEqual(languageOf({ language: 'fr' }), 'fr');
  assert.strictEqual(languageOf({ language: 'en' }), 'en');
});

test('settings: saving keeps everything else in config.json, and bad values are cleaned', () => {
  const S = require(path.join(APP, 'settings'));
  const fs = require('fs');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'cfg-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ pronunciations: { Rw9: 'Roh wahs' }, rocketLeagueDir: 'D:\\RL', volume: 70 }));
  const back = S.saveConfig(dir, { language: 'fr', playByPlayPack: 'explosivegopher', analystPack: 'live', crowdVolume: 140, chatter: 'loud' });
  const raw = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
  assert.deepStrictEqual(raw.pronunciations, { Rw9: 'Roh wahs' });
  assert.strictEqual(raw.rocketLeagueDir, 'D:\\RL');
  assert.strictEqual(raw.volume, 70);
  assert.ok(Array.isArray(raw._help) && raw._help.some((l) => /analystPack/.test(l)));
  assert.strictEqual(back.language, 'fr');
  assert.strictEqual(back.playByPlayPack, 'explosivegopher');
  assert.strictEqual(back.analystPack, 'live');
  assert.strictEqual(back.crowdVolume, 100);
  assert.strictEqual(back.chatter, 'normal');
});
test('settings: a pack recorded from the current bank is missing nothing', () => {
  const S = require(path.join(APP, 'settings'));
  const all = S.generalLines(C.studioSpec());
  const keys = new Set(all.keys());
  assert.strictEqual(S.missingFrom(C.studioSpec(), keys), 0);
  const some = [...keys].slice(0, 3);
  for (const k of some) keys.delete(k);
  assert.strictEqual(S.missingFrom(C.studioSpec(), keys), 3);
  assert.ok(S.newer('2.5.0', '2.4.9') && !S.newer('2.4.0', '2.4.0') && S.newer('v3.0', '2.9.9'));
  assert.strictEqual(S.repoOf('https://github.com/adpulsipher/explosivegopher-voicepack'), 'adpulsipher/explosivegopher-voicepack');
});

test('the crowd roars on goals, bigger for the goals that matter (2.5)', async () => {
  const calls = [];
  const crowd = { play: (k) => { calls.push(k); return k; }, stop: () => calls.push('stop') };
  const player = new FakePlayer();
  const speaker = new Speaker({ tts: voice(), player, log: () => {}, oneVoice: true });
  const c = new Commentary({ tts: voice(), speaker, config: { chatter: 'normal', pronunciations: {} }, log: () => {}, statePath: null, crowd });
  c.handle('MatchCreated'); c.handle('UpdateState', state()); c.handle('MatchInitialized'); c.handle('CountdownBegin');
  await advance(3000); c.handle('RoundStarted'); await advance(2000);
  const goal = async (team, score, time) => {
    c.handle('GoalScored', { Scorer: P(team ? 'B1' : 'A1', team), ImpactLocation: { Y: team ? -5200 : 5200 } });
    c.handle('UpdateState', state(score, time)); await advance(9000);
  };
  await goal(0, [1, 0], 250); // takes the lead: big
  assert.strictEqual(calls.filter((k) => k !== 'stop').pop(), 'goal-big');
  await goal(0, [2, 0], 240); await goal(0, [3, 0], 230);
  await goal(0, [4, 0], 220); // four up: small
  assert.strictEqual(calls.filter((k) => k !== 'stop').pop(), 'goal-small');
  c.close();
  // late and level: huge
  const D = c.director;
  D.model.m.time = 40;
  assert.strictEqual(D.crowdFor({ team: 1, before: [2, 1], after: [2, 2], overtime: false }), 'goal-huge');
  assert.strictEqual(D.crowdFor({ team: 0, before: [1, 1], after: [2, 1], overtime: true }), 'goal-huge');
});
test('the crowd: sounds are found by kind, your own folder first, and it stays off without a stream', () => {
  const { Crowd } = require(path.join(APP, 'crowd'));
  const fs = require('fs'), os = require('os');
  const ours = fs.mkdtempSync(path.join(os.tmpdir(), 'crowd-')), mine = fs.mkdtempSync(path.join(os.tmpdir(), 'mine-'));
  for (const n of ['goal-small-1.wav', 'goal-big-1.wav', 'goal-big-2.wav', 'goal-huge-1.wav']) fs.writeFileSync(path.join(ours, n), 'x');
  fs.writeFileSync(path.join(mine, 'goal-huge.wav'), 'x');
  const played = [];
  const player = { canCrowd: true, crowd: (f, g) => played.push([path.basename(f), g]), crowdFade() {} };
  const cr = new Crowd({ player, config: { crowd: 'lan', crowdVolume: 50 }, dirs: [mine, ours] });
  assert.ok(cr.on && !cr.live, 'on, but only heard at a LAN');
  assert.strictEqual(cr.play('goal-big'), null);
  cr.lan = true;
  assert.ok(cr.live);
  cr.play('goal-huge'); assert.strictEqual(played.pop()[0], 'goal-huge.wav', 'your own sound wins');
  const a = cr.play('goal-big'), b = cr.play('goal-big');
  assert.notStrictEqual(a, b, 'not the same take twice running');
  assert.ok(played.every(([, g]) => g > 0 && g <= 0.5));
  assert.ok(!new Crowd({ player: { canCrowd: false }, config: {}, dirs: [ours] }).on, 'no stream, no crowd');
  assert.ok(!new Crowd({ player, config: { crowd: 'off' }, dirs: [ours] }).on, 'off is off');
});

test('a LAN event brings the crowd and reverb on the casters; an online match has neither (2.5)', async () => {
  const player = new FakePlayer();
  const reverbs = [];
  player.reverb = (w) => reverbs.push(w);
  const speaker = new Speaker({ tts: voice(), player, log: () => {}, oneVoice: true });
  const crowd = { lan: false, play() {}, stop() {} };
  const make = (kind, city) => ({ contextFor: ({ players: ps }) => (ps.length ? { teamNames: ['A', 'B'], describe: 'A vs B', game: 1, wins: [0, 0], bestOf: 5, kind, city, stage: 'semi', form: [] } : null) });
  for (const [kind, city, lan] of [['major', null, true], ['worlds', null, true], ['regional', 'London', true], ['regional', null, false]]) {
    reverbs.length = 0;
    const c = new Commentary({ tts: voice(), speaker, config: { chatter: 'normal', pronunciations: {}, reverb: 'lan', reverbLevel: 30 }, log: () => {}, statePath: null, hub: make(kind, city), crowd });
    c.handle('MatchCreated'); c.handle('UpdateState', state()); c.handle('MatchInitialized'); c.handle('CountdownBegin');
    await advance(3000);
    assert.strictEqual(crowd.lan, lan, `${kind} ${city || ''}`);
    assert.strictEqual(reverbs.length ? reverbs[reverbs.length - 1] > 0 : false, lan, `reverb for ${kind} ${city || ''}`);
    c.close();
  }
});

test('the live voice: in play, lines it has already made go first; quick calls it has not made are left out (2.5)', () => {
  const made = new Set(), asked = [];
  const tts = { strict: false, renderMs: [1500], avgRenderMs: 1500, has: (c) => made.has(c.text), prefetch: (c) => asked.push(c.text) };
  const lib = new Library({ tts });
  // nothing made yet: no quick call, and a couple are made for next time
  assert.strictEqual(lib.pick(['pbp_clear_g']), null);
  assert.ok(asked.length >= 1 && new Set(asked).size <= 4, String(asked.length));
  // once one is made, that's the one
  made.add(asked[0]);
  assert.strictEqual(lib.pick(['pbp_clear_g']).text, asked[0]);
  // a goal is worth the wait even when nothing's made
  assert.ok(lib.pick([['goal_generic', {}]]), 'goal call');
  // a quick voice (French) makes lines when they're needed, as before
  const quick = new Library({ tts: { ...tts, isQuick: true, has: () => false } });
  assert.ok(quick.pick(['pbp_clear_g']));
});

test('two casters: chunks of lines each, handed over at breaks; a cut-in is the other caster over the top (2.5)', () => {
  const { Director } = require('../app/engine/director');
  let now = 0;
  const d = new Director({ model: { m: { players: new Map(), teams: [] } }, lib: { tts: {} }, speaker: {}, config: {}, log: () => {}, now: () => now, duo: true });
  const L = (role, text) => ({ role, mood: 'lively', text, ms: 1500 });
  const seats = [];
  for (let i = 0; i < 40; i++) {
    now += 2000;
    const out = d.seat(i % 5 === 4 ? 'clear' : 'pbp_flow', [L(i % 3 ? 'pbp' : 'color', 'line ' + i)], null);
    seats.push(out[0].seat);
  }
  // runs of two or more, both casters get the mic, and no run goes on and on
  const runs = []; let r = 1;
  for (let i = 1; i < seats.length; i++) { if (seats[i] === seats[i - 1]) r++; else { runs.push(r); r = 1; } }
  assert.ok(runs.length >= 6, `handed over ${runs.length} times`);
  assert.ok(runs.slice(0, -1).every((n) => n >= 2 && n <= 6), runs.join(','));
  // the other caster comes in with a reply (their take, straight after a call), not a fresh line
  now += 2000; const on = d.seat('pbp_flow', [L('pbp', 'Spreading it wide.')], null)[0].seat;
  now += 2000; d.seat('pbp_clear', [L('pbp', 'Away it goes.')], null);
  now += 30000; assert.strictEqual(d.seat('pbp_flow', [L('pbp', 'Back to work.')], null)[0].seat, on, 'no reply: same caster');
  now += 1500; const reply = d.seat('color', [L('color', 'They are reading it well.')], null)[0].seat;
  assert.notStrictEqual(reply, on, 'a reply: the other caster');
  now += 2000; assert.strictEqual(d.seat('pbp_flow', [L('pbp', 'Testing the defense.')], null)[0].seat, reply, 'and they have the mic');
  // in the middle of something that isn't a play, the one talking calls it themselves
  now += 2000; assert.strictEqual(d.seat('goal', [L('pbp', 'Goal!')], null, reply)[0].seat, reply);
  // a reaction inside one call is the other caster's
  const call = d.seat('goal', [L('pbp', 'Goal!'), L('color', 'What a start!')], null);
  assert.notStrictEqual(call[0].seat, call[1].seat);
  // talking over: the interrupter has the first line and keeps the mic
  const over = d.seat('goal', [L('pbp', 'It is in!'), L('color', 'Brilliant.')], 'color');
  assert.strictEqual(over[0].seat, 'color');
  assert.strictEqual(d.seat('pbp_flow', [L('pbp', 'Back to it.')], null)[0].seat, 'color');
});

// ---- 2.6: back and forth, and the wrap-up
function debateDirector({ oneVoice = false, goals = [], score = [3, 2], ot = false } = {}) {
  const { Director } = require('../app/engine/director');
  const lib = new Library({ tts: voice() });
  const spoken = [];
  const speaker = { oneVoice, current: null, lastSpokeAt: 0, busy: false, speak: (u) => spoken.push(u), stopAll() {} };
  const m = { score, goals, overtime: ot, players: new Map(), teams: ['Blue', 'Orange'], phase: 'ended', time: 0 };
  const model = { m, danger: () => 0, scoreDiff: () => Math.abs(m.score[0] - m.score[1]), isClose: () => true };
  const d = new Director({ model, lib, speaker, config: {}, log: () => {}, duo: true });
  return { d, spoken, lib };
}
test('back and forth: a take, the other caster agreeing or disagreeing with that take, sometimes a come-back (2.6)', () => {
  const { d } = debateDirector();
  let no = 0, back = 0;
  for (let i = 0; i < 300; i++) {
    const x = d.exchange(i % 2 ? 'x_goal_credit' : 'x_save_shot', { maxMs: 1e9 });
    assert.ok(x && x.length >= 2 && x.length <= 3);
    // (2.6.2: the new lines, or the 2.6 ones - *_old - for a pack that only has those)
    const take = x[0].cat.replace(/_old$/, '');
    assert.ok(take === 'x_goal_credit' || take === 'x_save_shot');
    assert.ok(/_(yes|no)(_old)?$/.test(x[1].cat) && x[1].cat.startsWith(take + '_'), `${take} answered with ${x[1].cat}`);
    assert.deepStrictEqual(x.map((c) => c.turn), [0, 1, 0].slice(0, x.length));
    const said = (c) => c.cat.replace(/_old$/, '');
    if (said(x[1]).endsWith('_no')) no++;
    // a come-back after a disagreement; after an agreement, now and then, a word to close it (2.6.2)
    if (x[2] && said(x[1]).endsWith('_no')) { back++; assert.ok(/^x_back_(give|hold)$/.test(said(x[2])), 'a come-back only after a disagreement'); }
    if (x[2] && said(x[1]).endsWith('_yes')) assert.strictEqual(x[2].cat, 'x_back_agree', 'after an agreement: "Right?"');
    d.lib.newMatch();
  }
  assert.ok(no > 60 && no < 150, `disagreed ${no} times in 300`);
  assert.ok(back > 25 && back < no, `came back ${back} times`);
  // two casters: the take and the come-back from one, the answer from the other
  const x = d.exchange('x_goal_blame', { maxMs: 1e9, disagree: 1, comeBack: 1 });
  const s = d.seat('replay', x, null).map((c) => c.seat);
  assert.ok(s[0] !== s[1] && s[0] === s[2], s.join(','));
  // one voice: no arguing with yourself
  assert.strictEqual(debateDirector({ oneVoice: true }).d.exchange('x_next', { maxMs: 1e9 }), null);
});
test('the wrap-up tells the story of the match from its goals (2.6)', () => {
  const G = (team, late = false) => ({ team, late });
  const story = (goals, score, opts = {}) => {
    const { d } = debateDirector({ goals, score });
    const c = d.wrapStory({ w: score[0] > score[1] ? 0 : 1, score, ot: !!opts.ot });
    return c && c.cat;
  };
  assert.strictEqual(story([G(1), G(1), G(0), G(0), G(0)], [3, 2]), 'wrap_comeback');
  assert.strictEqual(story([G(0), G(1), G(0, true)], [2, 1]), 'wrap_late');
  assert.strictEqual(story([G(0), G(0)], [2, 0]), 'wrap_shutout');
  assert.strictEqual(story([G(0), G(1), G(0), G(0)], [3, 1]), null, 'level at one: not wire to wire, and nothing else to say');
  assert.strictEqual(story([G(0), G(0), G(1)], [2, 1]), 'wrap_wire');
  assert.strictEqual(story([G(0), G(1), G(1), G(0), G(0), G(1), G(0)], [4, 3]), 'wrap_comeback');
  assert.strictEqual(story([G(1), G(0), G(0)], [2, 1], { ot: true }), 'wrap_ot');
  // after the podium: the story, then the two casters' verdict, then goodbye
  const { d, spoken } = debateDirector({ goals: [G(0), G(0), G(0)], score: [3, 0] });
  const rnd = Math.random; Math.random = () => 0.1; // the verdict is in, and they disagree
  try { d.onEnd({ winner: 0 }); d.onMoment({ type: 'podium' }); } finally { Math.random = rnd; }
  const wrap = spoken.find((u) => u.kind === 'signoff');
  const cats = wrap.clips.map((c) => c.cat);
  assert.ok(/^wrap_/.test(cats[0]), cats.join(','));
  assert.ok(cats.includes('x_wrap_deserved') && cats.includes('x_wrap_deserved_no'), cats.join(','));
  assert.ok(!cats.some((c) => /_old$/.test(c)), 'the new lines first, when the voice has them');
  assert.strictEqual(cats[cats.length - 1], 'signoff');
});

test('every caster line is levelled to the same loudness, never pushed into clipping (2.5)', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { levelGain, measure, TARGET_DB } = require('../app/loudness');
  const { wavBuffer } = require('../app/tts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rlcc-level-'));
  // "speech": a tone in bursts with silences, recorded quiet and loud
  const make = (name, amp, spiky = false) => {
    const sr = 24000, x = new Float32Array(sr * 2);
    for (let i = 0; i < x.length; i++) if (Math.floor(i / 4800) % 2 === 0) x[i] = amp * Math.sin(i * 0.07) * (spiky && i % 997 === 0 ? 6 : 1);
    const f = path.join(dir, name); fs.writeFileSync(f, wavBuffer(x, sr)); return f;
  };
  const quiet = make('quiet.wav', 0.05), loud = make('loud.wav', 0.6);
  for (const f of [quiet, loud]) {
    const m = measure(f), after = m.db + 20 * Math.log10(levelGain(f));
    assert.ok(Math.abs(after - TARGET_DB) < 0.5, `${path.basename(f)}: ${after.toFixed(1)} dB`);
  }
  // a line with spikes is only raised until its loudest sample would clip
  const spiky = make('spiky.wav', 0.05, true);
  assert.ok(measure(spiky).peak * levelGain(spiky) <= 0.94);
});

test('the crowd lifts for a big save that matters, quieter than a goal (2.5)', () => {
  const { Crowd } = require('../app/crowd');
  const played = [];
  const c = new Crowd({ player: { canCrowd: true, crowd: (f, g) => played.push([path.basename(f), g]) }, config: { crowd: 'always', crowdVolume: 100 } });
  assert.ok(c.sounds.save && c.sounds.save.length >= 2, 'save cheers');
  c.play('save'); c.play('goal-big');
  assert.ok(/^save-/.test(played[0][0]) && played[0][1] < played[1][1], JSON.stringify(played));
});

test('your name in the calls about you: a pack line without it gets it said first by the live voice (2.5)', async () => {
  const { Library } = require('../app/engine/library');
  const { Speaker } = require('../app/speaker');
  // a pack that recorded the general lines, not your name
  const pack = { strict: true, info: {}, has: (c) => !/Tech Tron/.test(c.text), recorded: (c) => !/Tech Tron/.test(c.text),
    request: async (c) => ({ file: 'pack:' + c.text, ms: 500 }) };
  const lib = new Library({ tts: pack });
  lib.me = 'Tech Tron';
  const N = { name: 'Tech Tron' };
  const c = lib.pick([['save', N], 'save_generic']);
  assert.ok(c && c.lead && c.lead.text === 'Tech Tron!' && c.lead.live, JSON.stringify(c));
  // someone else's save: no name added
  const o = lib.pick([['save', { name: 'Zen' }], 'save_generic']);
  assert.ok(!o || !o.lead);
  // the speaker says the name in the live voice, then the pack's line
  const played = [];
  const live = { request: async (x) => ({ file: 'live:' + x.text, ms: 300 }) };
  const player = { play: async (r) => { played.push(r.file); return true; }, playing: false };
  const sp = new Speaker({ tts: pack, player, log: () => {}, nameVoice: live });
  let done = sp.speak({ clips: [c], prio: 80, kind: 'save' });
  await advance(3000); await done;
  assert.deepStrictEqual(played, ['live:Tech Tron!', 'pack:' + c.text]);
  // the name not made in time: the line still plays
  played.length = 0;
  const slow = new Speaker({ tts: pack, player, log: () => {}, nameVoice: { request: () => new Promise(() => {}) } });
  done = slow.speak({ clips: [c], prio: 80, kind: 'save' });
  await advance(3000); await done;
  assert.deepStrictEqual(played, ['pack:' + c.text]);
});

// ---------------------------------------------------------------- interruptions (2.6.2)
test('a cut stops at the end of a word: where the text says it ends, pulled to the dip in the audio (2.6.2)', () => {
  const fs = require('fs'), os = require('os');
  const { wordEnds } = require(path.join(APP, 'wordends'));
  const { wavBuffer } = require(path.join(APP, 'tts'));
  // three one-syllable words run together, the voice dipping between them at 0.62 s and 0.90 s
  const sr = 24000, x = new Float32Array(Math.round(sr * 1.5));
  const dip = (t) => (t > 0.62 && t < 0.66) || (t > 0.90 && t < 0.94);
  for (let i = 0; i < x.length; i++) { const t = i / sr; x[i] = t > 0.1 && t < 1.4 ? (dip(t) ? 0.005 : 0.3) * Math.sin(2 * Math.PI * 200 * t) : 0; }
  const f = path.join(os.tmpdir(), `rlcc-words-${process.pid}.wav`);
  fs.writeFileSync(f, wavBuffer(x, sr));
  const ends = wordEnds(f, 'Go go go.', 1500);
  fs.unlinkSync(f);
  assert.ok(ends.some((t) => t >= 620 && t <= 670), `the end of the first word, at the dip (${ends})`);
  assert.ok(ends.some((t) => t >= 900 && t <= 950), `the end of the second (${ends})`);
  // no audio: from the text alone, a breath after a comma
  const est = wordEnds(null, 'Saved, again and again.', 2000);
  assert.strictEqual(est.length, 3);
  assert.ok(est.every((t, i) => t > 0 && t < 2000 && (!i || t > est[i - 1])), `${est}`);
});
const INTERRUPT_TEXT = new Set([...C.INTERRUPT].flatMap((k) => C.LINES[k]));
// what a line said was the call for, by its kind of line
const isSaveLine = (x) => /save|defend/.test(x.cat) || (/^i_save|^t_save|^shotsave/.test(x.cat)) || (/filler/.test(x.cat) && /defen/i.test(x.text));
const isGoalLine = (x) => /goal/.test(x.cat) && !/need_goal|filler_goals|stat_goals/.test(x.cat);
test('a save in the middle of a line breaks in at the end of a word, with a line made for it; none recorded, it waits (2.6.2)', async () => {
  for (const recorded of [true, false]) {
    const { c, said, speaker } = await engine({ has: (x) => recorded || !INTERRUPT_TEXT.has(x.tpl || x.text) });
    await advance(6000);
    for (let i = 0; i < 40 && speaker.current; i++) await advance(200);
    c.director.say('pass', 36, [c.lib.pick(['pbp_pass_g'], {}, { allowRepeat: true })]);
    await advance(200);
    const ends = speaker.current.clipEnd, before = said.length;
    c.handle('BallHit', hit('B1', 1, 0, 5000, 100));
    c.handle('StatfeedEvent', { EventName: 'Save', MainTarget: P('B1', 1) });
    await advance(3000);
    const call = said.slice(before).find(isSaveLine);
    assert.ok(call, `the save is called (${said.slice(before).map((x) => x.cat)})`);
    if (recorded) {
      assert.ok(C.INTERRUPT.has(call.cat), `an interruption line (${call.cat}: ${call.text})`);
      assert.ok(call.at < ends, `before the line would have ended (${call.at - ends} ms)`);
    } else {
      assert.ok(!C.INTERRUPT.has(call.cat) && call.at >= ends, `waits for the line (${call.at - ends} ms, ${call.cat})`);
    }
    c.close();
  }
});
test('a shot reported together with its save is one line: the shot, then "but it\'s saved" (2.6.2)', async () => {
  const { c, said, speaker } = await engine();
  await advance(6000);
  for (let i = 0; i < 40 && speaker.current; i++) await advance(200);
  c.handle('BallHit', hit('A1', 0, 0, 2000, 100, 2500));
  for (let i = 0; i < 40 && (speaker.current || c.director.queue.length); i++) await advance(200);
  const before = said.length;
  c.handle('StatfeedEvent', { EventName: 'Save', MainTarget: P('B1', 1) });
  await advance(40);
  c.handle('StatfeedEvent', { EventName: 'Shot', MainTarget: P('A1', 0) });
  await advance(3000);
  const lines = said.slice(before);
  assert.ok(!lines.some((x) => /^shot$|^shot_g$|^r_shot$/.test(x.cat)), `no shot call on its own (${lines.map((x) => x.text)})`);
  const call = lines.find(isSaveLine);
  assert.ok(call && /^shotsave/.test(call.cat), `the two in one (${call && call.cat}: ${call && call.text})`);
  c.close();
});
test('a goal waiting for the end of a word to cut in is not pushed aside by the match ending (2.6.2)', async () => {
  const { c, said, speaker } = await engine();
  c.handle('UpdateState', state([1, 1], 3)); await advance(1600);
  for (let i = 0; i < 40 && speaker.current; i++) await advance(200);
  c.director.say('color', 20, [c.lib.pick(['filler_g_color'], {}, { allowRepeat: true })]);
  await advance(300);
  const before = said.length;
  c.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 } });
  c.handle('UpdateState', state([2, 1], 0));
  await advance(60);
  c.handle('MatchEnded', { WinnerTeamNum: 0 });
  await advance(6000);
  const lines = said.slice(before);
  const goal = lines.findIndex(isGoalLine), end = lines.findIndex((x) => /^end/.test(x.cat));
  assert.ok(goal >= 0, `the goal is called (${lines.map((x) => x.cat + ':' + x.text)})`);
  assert.ok(end < 0 || goal < end, 'before the result');
  c.close();
});

// ---------------------------------------------------------------- more casters (2.6.2)
test('more casters: everyone on the call gets the mic, and a back and forth is two different casters (2.6.2)', () => {
  const { Director } = require('../app/engine/director');
  let now = 0;
  const seats4 = ['pbp', 'color', 'c3', 'c4'];
  const d = new Director({ model: { m: { players: new Map(), teams: [] } }, lib: { tts: {} }, speaker: {}, config: {}, log: () => {}, now: () => now, duo: true, seats: seats4 });
  const L = (role, text, extra = {}) => ({ role, mood: 'lively', text, ms: 1500, ...extra });
  const count = {};
  for (let i = 0; i < 120; i++) {
    now += 2000;
    for (const c of d.seat(i % 5 === 4 ? 'clear' : 'pbp_flow', [L(i % 3 ? 'pbp' : 'color', 'line ' + i)], null)) count[c.seat] = (count[c.seat] || 0) + 1;
  }
  for (const s of seats4) assert.ok(count[s] >= 10, `${s} talks (${JSON.stringify(count)})`);
  for (let i = 0; i < 10; i++) {
    now += 20000;
    const ex = d.seat('debate', [L('color', 'A take.', { turn: 0 }), L('color', 'An answer.', { turn: 1 }), L('color', 'A come-back.', { turn: 0 })], null);
    assert.notStrictEqual(ex[0].seat, ex[1].seat, 'the answer is someone else');
    assert.strictEqual(ex[0].seat, ex[2].seat, 'the come-back is the one with the take');
  }
  // talking over the top: one of the others
  const over = d.other('c3');
  assert.ok(seats4.includes(over) && over !== 'c3');
  // two casters: exactly as before
  const two = new Director({ model: { m: { players: new Map(), teams: [] } }, lib: { tts: {} }, speaker: {}, config: {}, log: () => {}, now: () => now, duo: true });
  assert.strictEqual(two.other('pbp'), 'color'); assert.strictEqual(two.other('color'), 'pbp');
});
test('more casters, one on play-by-play: the analysis moves round the analysts (2.6.2)', () => {
  const { Director } = require('../app/engine/director');
  let now = 0;
  const d = new Director({ model: { m: { players: new Map(), teams: [] } }, lib: { tts: {} }, speaker: {}, config: {}, log: () => {}, now: () => now, duo: false, seats: ['pbp', 'color', 'c3'] });
  const by = {};
  for (let i = 0; i < 60; i++) {
    now += 3000;
    const out = d.seatRoles([{ role: 'pbp', text: 'call ' + i }, { role: 'color', text: 'take ' + i }]);
    assert.ok(!out[0].seat || out[0].seat === 'pbp', 'the calls stay with the play-by-play');
    by[out[1].seat] = (by[out[1].seat] || 0) + 1;
  }
  assert.ok(by.color >= 10 && by.c3 >= 10 && !by.pbp, JSON.stringify(by));
});
test('more casters: each seat has its voice; casters past the second share the two live voices (2.6.2)', () => {
  const { SeatVoices, liveRole } = require(path.join(APP, 'pack'));
  const asked = [];
  const live = { strict: false, info: {}, has: () => true, request: (c) => { asked.push(c.role); return Promise.resolve({}); } };
  const packA = { strict: true, info: { name: 'A', oneVoice: true, casters: { pbp: 'Alex' } }, has: (c) => c.text === 'only A', request: () => Promise.resolve({}) };
  const v = new SeatVoices({ pbp: packA, color: live, c3: live, c4: live });
  assert.deepStrictEqual(Object.keys(v.seats), ['pbp', 'color', 'c3', 'c4']);
  assert.strictEqual(v.of({ seat: 'c3', role: 'color' }), live);
  assert.strictEqual(v.of({ seat: 'pbp', role: 'color' }), packA);
  assert.ok(v.recorded({ seat: 'pbp', text: 'only A' }) && !v.recorded({ seat: 'pbp', text: 'other' }) && v.recorded({ seat: 'c4', text: 'other' }));
  v.request({ seat: 'c3', role: 'color', text: 'x' }); v.request({ seat: 'c4', role: 'pbp', text: 'x' });
  assert.deepStrictEqual(asked, ['pbp', 'color'], 'casters 3 and 4 take the two live voices in turn');
  assert.deepStrictEqual(['pbp', 'color', 'c3', 'c4', 'c5'].map(liveRole), ['pbp', 'color', 'pbp', 'color', 'pbp']);
  assert.strictEqual(v.info.casters.pbp, 'Alex');
});
test('more casters in config.json: a list of packs or "live", cleaned (2.6.2)', () => {
  const fs = require('fs'), os = require('os');
  const { loadConfig } = require(path.join(APP, 'config'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rlcc-more-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ moreCasters: [' Friend pack ', 'LIVE', '', null, 7] }));
  assert.deepStrictEqual(loadConfig(dir, () => {}).moreCasters, ['Friend pack', 'live', '7']);
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({}));
  assert.deepStrictEqual(loadConfig(dir, () => {}).moreCasters, []);
  fs.rmSync(dir, { recursive: true, force: true });
});
test('a voice pack\'s clips are kept with the words said in each, as text files you can edit (2.6.2)', () => {
  const fs = require('fs'), os = require('os');
  const { Settings } = require(path.join(APP, 'settings'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rlcc-clips-'));
  const src = {};
  for (const m of ['hype', 'lively', 'calm']) { src[m] = path.join(dir, `in-${m}.wav`); fs.writeFileSync(src[m], 'RIFF' + m); }
  const st = new Settings({ exeDir: dir, dataDir: dir, version: 'test', send: () => {} });
  st.rememberClips('My Pack', src, { hype: 'What a goal!', lively: 'Nice play.', calm: 'Steady now.' });
  const kept = path.join(dir, 'studio', 'voices', 'my-pack');
  assert.strictEqual(fs.readFileSync(path.join(kept, 'hype.txt'), 'utf8').trim(), 'What a goal!');
  assert.ok(fs.existsSync(path.join(kept, 'calm.wav')));
  fs.writeFileSync(path.join(kept, 'lively.txt'), 'Nice play there.');
  const r = st.remembered()['my pack'];
  assert.strictEqual(r.texts.lively, 'Nice play there.', 'an edited .txt is what the window gets');
  assert.strictEqual(r.texts.hype, 'What a goal!');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- the Rocket League folder (2.6.2)
test('the Rocket League folder: the game folder, anything in it or the folder it\'s in all work (2.6.2)', () => {
  const fs = require('fs'), os = require('os');
  const rl = require(path.join(APP, 'rlsetup'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rlcc-rl-'));
  const game = path.join(root, 'Epic Games', 'rocketleague');
  fs.mkdirSync(path.join(game, 'TAGame', 'Config'), { recursive: true });
  fs.mkdirSync(path.join(game, 'Binaries', 'Win64'), { recursive: true });
  fs.writeFileSync(path.join(game, 'Binaries', 'Win64', 'RocketLeague.exe'), 'x');
  const steam = path.join(root, 'SteamLibrary', 'steamapps', 'common', 'rocketleague');
  fs.mkdirSync(path.join(steam, 'TAGame', 'Config'), { recursive: true });
  assert.strictEqual(rl.rlDirFrom(game), game, 'the game folder');
  assert.strictEqual(rl.rlDirFrom(path.join(game, 'Binaries', 'Win64')), game, 'a folder in it');
  assert.strictEqual(rl.rlDirFrom(path.join(game, 'Binaries', 'Win64', 'RocketLeague.exe')), game, 'the exe');
  assert.strictEqual(rl.rlDirFrom(path.join(root, 'Epic Games')), game, 'the folder it\'s in');
  assert.strictEqual(rl.rlDirFrom(`"${game}"`), game, 'pasted with quotes');
  assert.strictEqual(rl.rlDirFrom(path.join(root, 'SteamLibrary')), steam, 'a Steam library');
  assert.strictEqual(rl.rlDirFrom(path.join(root, 'nowhere')), null);
  fs.mkdirSync(path.join(root, 'Empty'));
  assert.strictEqual(rl.rlDirFrom(path.join(root, 'Empty')), null, 'a folder without the game');
  const r = rl.searchRocketLeague(path.join(root, 'Epic Games'));
  assert.strictEqual(r.configuredOk, true); assert.strictEqual(r.dir, game); assert.strictEqual(r.why, 'set in Settings');
  assert.strictEqual(rl.searchRocketLeague(path.join(root, 'Empty')).configuredOk, false);
  fs.rmSync(root, { recursive: true, force: true });
});
test('the Rocket League folder picked in Settings is saved to config.json (2.6.2)', async () => {
  const fs = require('fs'), os = require('os');
  const { Settings } = require(path.join(APP, 'settings'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rlcc-rlpick-'));
  const game = path.join(dir, 'rocketleague');
  fs.mkdirSync(path.join(game, 'TAGame', 'Config'), { recursive: true });
  const got = [];
  const st = new Settings({ exeDir: dir, dataDir: dir, version: 'test', send: (m) => got.push(m) });
  await st.handle({ cmd: 'rl-pick', path: path.join(game, 'TAGame') });
  assert.strictEqual(got[0].t, 'rl-picked'); assert.strictEqual(got[0].ok, true); assert.strictEqual(got[0].dir, game);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).rocketLeagueDir, game);
  await st.handle({ cmd: 'rl-pick', path: path.join(dir, 'nothing-here') });
  assert.strictEqual(got[1].ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- French (2.4)
test('the French lines match the English bank line for line, and every one fills in', () => {
  try {
    assert.strictEqual(C.setLanguage('fr'), 'fr');
    const V = { team: 'Karmine Corp', name: 'Atow', a: 'two', score: 'three to one', speed: 'one hundred and forty kilometers an hour', goals: 'three', saves: 'four',
      demos: 'two', assists: 'two', season: 'twenty', city: 'London', bestof: 'five', streak: 'three', run: 'three', pos: 'third', caster: 'explosivegopher' };
    for (const [cat, list] of Object.entries(C.LINES)) list.forEach((t, i) => {
      const say = C.sayOf(cat, i, V);
      assert.ok(say && !/[{}]/.test(say), `${cat} ${i}: ${say}`);
      // (2.6.2: a line that carries on from a cut one starts "...but", like its English)
      assert.ok(/^\p{Lu}|^[0-9]|^\.\.\.\p{Ll}/u.test(say), `${cat} ${i} starts with a capital: ${say}`);
    });
  } finally { C.setLanguage('en'); }
});
test('French numbers, scores, speeds and places', () => {
  const F = require(path.join(APP, 'engine/lang'));
  const want = { 0: 'zéro', 1: 'un', 16: 'seize', 21: 'vingt et un', 22: 'vingt-deux', 70: 'soixante-dix', 71: 'soixante et onze', 77: 'soixante-dix-sept',
    80: 'quatre-vingts', 81: 'quatre-vingt-un', 90: 'quatre-vingt-dix', 99: 'quatre-vingt-dix-neuf', 100: 'cent', 140: 'cent quarante', 180: 'cent quatre-vingts', 200: 'deux cents', 201: 'deux cent un' };
  for (const [n, w] of Object.entries(want)) assert.strictEqual(F.num(Number(n)), w, n);
  assert.strictEqual(F.value('score', 'three to nothing'), 'trois à zéro');
  assert.strictEqual(F.value('score', 'four to two'), 'quatre à deux');
  assert.strictEqual(F.value('speed', 'one hundred and eighty kilometers an hour'), 'cent quatre-vingts kilomètres-heure');
  assert.strictEqual(F.value('speed', 'seventy-five miles an hour'), "soixante-quinze miles à l'heure");
  assert.strictEqual(F.value('pos', 'first'), 'première');
  assert.strictEqual(F.value('city', 'London'), 'Londres');
  assert.strictEqual(F.fill('Quelle réponse de {team} !', { team: 'Oxygen' }), "Quelle réponse d'Oxygen !");
  assert.strictEqual(F.fill('Quelle réponse de {team} !', { team: 'Blue' }), "Quelle réponse de l'équipe bleue !");
  assert.strictEqual(F.fill('{team} mène.', { team: 'Orange' }), "L'équipe orange mène.");
  assert.strictEqual(F.fill('{name} pour {team}.', { name: 'Atow' }), null, 'a missing fill-in means no line');
});
test('in French a whole match is called in French, chosen by the same rules', async () => {
  C.setLanguage('fr');
  try {
    const { c, said } = await engine();
    for (let i = 0; i < 30; i++) { const [n, t] = players[i % 6]; c.handle('BallHit', hit(n, t, ((i * 977) % 6000) - 3000, ((i * 1543) % 8000) - 4000)); c.handle('UpdateState', state([0, 0], 297 - i)); await advance(1000); }
    c.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 } }); c.handle('UpdateState', state([1, 0], 266)); await advance(8000);
    for (let i = 0; i < 20; i++) { const [n, t] = players[i % 6]; c.handle('BallHit', hit(n, t, 0, ((i * 1543) % 8000) - 4000)); c.handle('UpdateState', state([1, 0], 258 - i)); await advance(1000); }
    c.close();
    assert.ok(said.length > 10, `${said.length} lines`);
    for (const x of said) {
      assert.ok(x.say && !/[{}]/.test(x.say), `French for "${x.text}": ${x.say}`);
      assert.ok(!/\b(the|what a|he's|they're|and the|nothing|kilometers)\b/i.test(x.say), `no English left in "${x.say}"`);
    }
    assert.ok(said.some((x) => /goal/.test(x.cat)), 'the goal is called');
  } finally { C.setLanguage('en'); }
  const { c, said } = await engine();
  await advance(5000); c.close();
  assert.ok(said.length && said.every((x) => !x.say), 'back in English: no French text');
});

// ---- 2.6
test('the scoreboard decides whose goal it was: a goal given to the wrong team is put right (2.6)', async () => {
  const { c, said } = await engine();
  // two goals for Blue, counted on the scoreboard too
  for (const n of [1, 2]) {
    c.handle('GoalScored', { Scorer: P('A1', 0), ImpactLocation: { Y: 5200 } });
    c.handle('UpdateState', state([n, 0], 280 - n)); await advance(12000);
    c.handle('CountdownBegin'); await advance(3000); c.handle('RoundStarted'); await advance(2000);
  }
  assert.deepStrictEqual(c.model.m.score, [2, 0]);
  // a Blue defender puts it in his own net, but the event says Blue's end: the scoreboard says Orange
  const before = said.length;
  c.handle('BallHit', hit('A2', 0, 0, -4000));
  c.handle('GoalScored', { Scorer: P('A2', 0), ImpactLocation: { Y: 5200 } });
  await advance(40);
  c.handle('UpdateState', state([2, 1], 260)); await advance(8000);
  assert.deepStrictEqual(c.model.m.score, [2, 1], 'Orange get it');
  assert.strictEqual(c.model.m.goals[2].team, 1);
  const lines = said.slice(before).map((x) => x.text).join(' | ');
  assert.ok(!/three/i.test(lines), `no "three to nothing": ${lines}`);
  // the scoreboard already counted it when the event came: it decides at once
  c.handle('CountdownBegin'); await advance(3000); c.handle('RoundStarted'); await advance(2000);
  c.handle('UpdateState', state([2, 2], 250)); await advance(30);
  c.handle('GoalScored', { Scorer: P('A3', 0), ImpactLocation: { Y: 5200 } });
  await advance(3000);
  assert.deepStrictEqual(c.model.m.score, [2, 2]);
  assert.strictEqual(c.model.m.goals[3].team, 1);
  // counted twice somehow: the scoreboard wins after a few seconds
  c.model.m.score = [3, 2];
  for (let i = 0; i < 6; i++) { c.handle('UpdateState', state([2, 2], 240 - i)); await advance(1000); }
  assert.deepStrictEqual(c.model.m.score, [2, 2]);
  c.close();
});
test('spectating: boost steals, nobody back and no boost at the back, from where the cars probably are (2.6)', () => {
  const { GameModel } = require('../app/engine/model');
  let now = 1000;
  const M = new GameModel({ now: () => now });
  const out = [];
  const H = (e, d) => { out.push(...M.handle(e, d)); out.push(...M.tick()); };
  const players = (boost, extra = {}) => ['A1', 'A2', 'A3', 'B1', 'B2', 'B3'].map((n) => ({ Name: n, TeamNum: n[0] === 'A' ? 0 : 1, Boost: (extra[n] !== undefined ? extra[n] : boost), Speed: 0, bOnGround: true, bSupersonic: false, bDemolished: false, bHasCar: true }));
  const S = (boost, extra) => H('UpdateState', { Players: players(boost, extra), Game: { Teams: [{ TeamNum: 0, Score: 0 }, { TeamNum: 1, Score: 0 }], TimeSeconds: 200, Ball: { Speed: 1000 } } });
  H('MatchCreated', {}); H('CountdownBegin', {}); now += 3000; H('RoundStarted', {});
  S(50);
  // Blue's A1 takes Orange's corner boost: a steal
  now += 500; H('BoostPickup', { Player: { Name: 'A1', TeamNum: 0 }, Location: { X: 3072, Y: 4096, Z: 70 }, BoostType: 'BoostType_Pill', BoostAmount: 100 });
  const steal = out.find((m) => m.type === 'boost');
  assert.ok(steal && steal.corner && steal.steal && steal.name === 'A1');
  // all of Blue up in Orange's half, Orange on the ball: nobody back
  for (const [n, y] of [['A2', 2500], ['A3', 3500]]) H('BoostPickup', { Player: { Name: n, TeamNum: 0 }, Location: { X: 0, Y: y, Z: 17 }, BoostType: 'BoostType_Pad' });
  now += 200; S(40);
  // (2.6.2: Orange on the ball in their own half: nobody back for Blue, but no danger yet: no call)
  H('BallHit', { Players: [{ Name: 'B1', TeamNum: 1 }], Ball: { PreHitSpeed: 500, PostHitSpeed: 1500, Location: { X: 0, Y: 2000, Z: 100 } } });
  now += 200; S(40);
  assert.ok(!out.some((m) => m.type === 'nobody_back'), 'the ball in Orange\'s half: no "nobody back"');
  // Orange take it into Blue's half: now it's nobody back
  H('BallHit', { Players: [{ Name: 'B1', TeamNum: 1 }], Ball: { PreHitSpeed: 1500, PostHitSpeed: 1800, Location: { X: 0, Y: -800, Z: 100 } } });
  now += 200; S(40);
  assert.ok(out.some((m) => m.type === 'nobody_back' && m.team === 0), out.map((m) => m.type).join(','));
  // a clear: Blue's A1 drops right back (a pad by his own goal) with no boost, the rest stay up
  now += 6000; out.length = 0;
  H('BoostPickup', { Player: { Name: 'A1', TeamNum: 0 }, Location: { X: 0, Y: -4240, Z: 17 }, BoostType: 'BoostType_Pad' });
  for (const [n, y] of [['A2', 1500], ['A3', 2200]]) H('BoostPickup', { Player: { Name: n, TeamNum: 0 }, Location: { X: 0, Y: y, Z: 17 }, BoostType: 'BoostType_Pad' });
  S(60, { A1: 3 });
  H('BallHit', { Players: [{ Name: 'B2', TeamNum: 1 }], Ball: { PreHitSpeed: 500, PostHitSpeed: 1500, Location: { X: 0, Y: -2500, Z: 100 } } });
  now += 100; S(60, { A1: 3 });
  const empty = out.find((m) => m.type === 'empty_back');
  assert.ok(empty && empty.team === 0 && empty.name === 'A1', out.map((m) => m.type).join(','));
  // a player in the match gets none of this
  const P = new GameModel({ now: () => now });
  P.handle('MatchCreated', {}); P.handle('CountdownBegin', {}); P.handle('RoundStarted', {});
  P.handle('UpdateState', { Players: [{ Name: 'A1', TeamNum: 0 }], Game: {} });
  assert.strictEqual(P.m.spectator, false);
});
test('a goal replay broken down from the move: where it started, the passes, and what a careful look shows (2.6)', () => {
  const { GameModel } = require('../app/engine/model');
  let now = 1000;
  const M = new GameModel({ now: () => now });
  const out = [];
  const H = (e, d) => { out.push(...M.handle(e, d)); out.push(...M.tick()); };
  const players = ['A1', 'A2', 'A3', 'B1', 'B2', 'B3'].map((n) => ({ Name: n, TeamNum: n[0] === 'A' ? 0 : 1, Boost: 50, Speed: 1200, bOnGround: true, bSupersonic: false, bDemolished: false, bHasCar: true }));
  const S = () => H('UpdateState', { Players: players, Game: { Teams: [{ TeamNum: 0, Score: 0 }, { TeamNum: 1, Score: 0 }], TimeSeconds: 200, Ball: { Speed: 1000 } } });
  const hit = (n, y) => { H('BallHit', { Players: [{ Name: n, TeamNum: n[0] === 'A' ? 0 : 1 }], Ball: { PreHitSpeed: 800, PostHitSpeed: 1800, Location: { X: 0, Y: y, Z: 100 } } }); now += 200; S(); };
  H('MatchCreated', {}); H('CountdownBegin', {}); now += 3000; H('RoundStarted', {}); S();
  // Orange attack, Blue wins it deep in their own end and goes the length of the field in two passes
  now += 15000; hit('B1', -2000); now += 1500; hit('B2', -3000);
  now += 1000; hit('A1', -3800); now += 1500; hit('A2', 0); now += 1500; hit('A3', 3500);
  now += 600; H('GoalScored', { Scorer: { Name: 'A3', TeamNum: 0 }, ImpactLocation: { X: 0, Y: 5120, Z: 300 } });
  const g = out.find((m) => m.type === 'goal');
  assert.deepStrictEqual(g.bd && { o: g.bd.origin, n: g.bd.originName, p: g.bd.passes, t: g.bd.touches }, { o: 'def', n: 'A1', p: 2, t: 3 });
  // the director only breaks it down when there are two things worth saying, and each line is true
  const { d } = debateDirector();
  d.name = (n) => n;
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const make = d.breakdownClips({ bd: g.bd, scorer: 'A3' });
    const x = make && make(1e9);
    if (!x) continue;
    for (const c of x) seen.add(c.cat);
    assert.ok(x.every((c) => ['bd_def', 'bd_passes', 'bd_quick'].includes(c.cat)), x.map((c) => c.cat).join(','));
    assert.ok(x.some((c) => c.cat === 'bd_def' && /A1/.test(c.text)));
  }
  assert.ok(seen.has('bd_def') && seen.has('bd_passes'), [...seen].join(','));
  // nothing worth saying (a scramble in midfield, nothing else): no breakdown
  for (let i = 0; i < 50; i++) assert.strictEqual(d.breakdownClips({ bd: { origin: 'mid', passes: 0, touches: 2, ms: 3000 }, scorer: 'A3' }), null);
});
test('the studio records the same lines the casters can say (studio/spec.json is up to date)', () => {
  const file = require('fs').readFileSync(require('path').join(__dirname, '..', 'studio', 'spec.json'), 'utf8');
  assert.deepStrictEqual(JSON.parse(file), C.studioSpec(), 'run: node -e "require(\'fs\').writeFileSync(\'studio/spec.json\', JSON.stringify(require(\'./app/engine/catalog\').studioSpec(), null, 1) + \'\\n\')"');
});
test('the clips are checked before anything is rented: length, level, clipping, noise, silence (2.6)', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { checkClip, checkClips } = require('../app/cliptest');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clips-'));
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
  // talking: bursts of a buzzy voice-like sound, 0.35 s each, with short gaps
  const voice = (secs, { gain = 0.3, noise = 0, lead = 0, clip = 1 } = {}) => {
    const rate = 24000, n = Math.round(secs * rate), x = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / rate - lead;
      const on = t > 0 && (t % 0.5) < 0.35;
      let v = on ? gain * Math.sin(2 * Math.PI * 140 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * t)) + gain * 0.2 * rnd() : 0;
      v += noise * rnd();
      x[i] = Math.max(-clip, Math.min(clip, v));
    }
    return { x, rate };
  };
  const wav = (name, { x, rate }) => {
    const b = Buffer.alloc(44 + x.length * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
    for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
    const f = path.join(dir, name + '.wav'); fs.writeFileSync(f, b); return f;
  };
  const good = wav('good', voice(10, { noise: 0.0005 }));
  assert.strictEqual((await checkClip(good)).level, 'good', JSON.stringify(await checkClip(good)));
  assert.strictEqual((await checkClip(wav('short', voice(3)))).level, 'bad');
  assert.strictEqual((await checkClip(wav('quiet', voice(10, { gain: 0.003 })))).level, 'bad');
  const clipped = await checkClip(wav('clipped', voice(10, { gain: 3, clip: 1 })));
  assert.ok(clipped.notes.some((n) => /clips/.test(n)), JSON.stringify(clipped));
  const noisy = await checkClip(wav('noisy', voice(10, { noise: 0.2 })));
  assert.ok(noisy.level !== 'good' && noisy.notes.some((n) => /noise/.test(n)), JSON.stringify(noisy));
  const padded = await checkClip(wav('padded', voice(12, { lead: 3 })));
  assert.ok(padded.notes.some((n) => /silence at the start/.test(n)), JSON.stringify(padded));
  const all = await checkClips({ hype: good, lively: good, calm: wav('calm', voice(9, { noise: 0.0005 })) });
  assert.ok(all.lively.notes.some((n) => /same recording/.test(n)), 'the same clip picked twice');
  assert.strictEqual((await checkClip(path.join(dir, 'nope.wav'))).level, 'bad');
});
test('the studio image and the storage: same setup id as the GPU script, storage where the cards are (2.6)', () => {
  const studio = require('../app/studio');
  const fs = require('fs');
  assert.strictEqual(fs.readFileSync(path.join(__dirname, '..', 'studio', 'SETUP_ID'), 'utf8').trim(), studio.SETUP_ID);
  assert.ok(/SETUP_ID/.test(fs.readFileSync(path.join(__dirname, '..', 'studio', 'setup.sh'), 'utf8')));
  const rp = new studio.RunPod('k');
  const gpus = [
    { id: 'NVIDIA H100 NVL', cloud: 'SECURE', price: 3.19 }, { id: 'NVIDIA H200', cloud: 'SECURE', price: 3.59 }, { id: 'NVIDIA H100 NVL', cloud: 'COMMUNITY', price: 2.5 },
  ];
  const dcs = [
    { id: 'A', region: 'EUROPE', networkVolumeTypes: ['STANDARD'], gpuAvailability: [{ id: 'NVIDIA H200', availability: 'LOW' }] },
    { id: 'B', region: 'NORTH_AMERICA', networkVolumeTypes: ['STANDARD'], gpuAvailability: [{ id: 'NVIDIA H100 NVL', availability: 'HIGH' }] },
    { id: 'C', region: 'ASIA', networkVolumeTypes: [], gpuAvailability: [{ id: 'NVIDIA H100 NVL', availability: 'HIGH' }, { id: 'NVIDIA H200', availability: 'HIGH' }] },
  ];
  assert.strictEqual(rp.bestDc(gpus, dcs), 'B'); // (C can't hold storage)
  assert.deepStrictEqual(rp.inDc('B', gpus, dcs).map((g) => g.cloud + ' ' + g.id), ['SECURE NVIDIA H100 NVL']);
  assert.deepStrictEqual(rp.inDc('Z', gpus, dcs), []);
  // less setup with the image, less again with the model kept
  const t = (o) => studio.estimate(6000, [{ id: 'NVIDIA H100 NVL', perMin: 150, cloud: 'SECURE', price: 3 }], { setupMin: studio.setupMinutes(o) }).best.minutes;
  assert.ok(t({}) > t({ image: true }) && t({ image: true }) > t({ image: true, kept: true }));
});
test('a caster name adds the lines where the caster introduces himself, and an add-on can carry it (2.6)', () => {
  const studio = require('../app/studio');
  const spec = JSON.parse(require('fs').readFileSync(path.join(__dirname, '..', 'studio', 'spec.json'), 'utf8'));
  const intros = Object.values(spec.categories).filter((c) => c.fill === 'caster').reduce((s, c) => s + c.templates.length, 0);
  assert.ok(intros >= 10);
  assert.strictEqual(studio.countLines(spec, ['a'], [], 5, true) - studio.countLines(spec, ['a'], [], 5, false), intros);
  // a pack made without a name, with an add-on that has one: the casters use the add-on's name
  const { PackSet } = require('../app/pack');
  const v = (casters, created) => ({ info: { name: 'Alex', casters, created, players: [], teams: [] }, size: 1 });
  const set = new PackSet([v({ pbp: 'Caster', color: 'Caster' }, '2026-11-01'), v({ pbp: 'Alex', color: 'Alex' }, '2026-12-01')]);
  assert.strictEqual(set.info.casters.pbp, 'Alex');
  const own = new PackSet([v({ pbp: 'explosivegopher' }, '2026-11-01'), v({ pbp: 'Other' }, '2026-12-01')]);
  assert.strictEqual(own.info.casters.pbp, 'explosivegopher');
});
test('clips written down by the line checker\'s recognizer get a capital and a full stop (2.6)', () => {
  const { tidy } = require('../app/transcribe');
  assert.strictEqual(tidy('a bicycle kick you don\'t see that   very often', 'checker'), 'A bicycle kick you don\'t see that very often.');
  assert.strictEqual(tidy('i think i\'m right', 'checker'), 'I think I\'m right.');
  assert.strictEqual(tidy(' What a goal! ', 'whisper'), 'What a goal!');
  assert.strictEqual(tidy('', 'checker'), '');
  assert.strictEqual(tidy('[BLANK_AUDIO]', 'whisper'), '');
  assert.strictEqual(tidy('(music) What a save! [applause]', 'whisper'), 'What a save!');
});
test('clips from a pack\'s own lines: whole sentences in that mood, names left out first (2.6)', () => {
  const { candidates } = require('../app/packclips');
  const man = { oneVoice: true, players: ['Zen'], teams: ['Karmine'], lines: [
    { role: 'pbp', mood: 'calm', text: 'They will want to slow this one down now.', file: 'lines/1.mp3' },
    { role: 'pbp', mood: 'calm', text: 'Zen will want to slow this one down now.', file: 'lines/2.mp3' },
    { role: 'pbp', mood: 'calm', text: 'That makes it 3 to 1 for the home side.', file: 'lines/3.mp3' },
    { role: 'pbp', mood: 'hype', text: 'What a goal! What a goal from nowhere!', file: 'lines/4.mp3' },
  ] };
  assert.deepStrictEqual(candidates(man, 'calm').map((l) => l.file), ['lines/1.mp3']);
  assert.deepStrictEqual(candidates(man, 'calm', true).map((l) => l.file).sort(), ['lines/1.mp3', 'lines/2.mp3', 'lines/3.mp3']);
  assert.deepStrictEqual(candidates({ ...man, oneVoice: false, lines: man.lines.map((l) => ({ ...l, role: 'color' })) }, 'calm'), []);
});
test('online play only: the same lines on the PC and the GPU, no names and no season lines (2.6)', () => {
  const studio = require('../app/studio');
  const spec = JSON.parse(require('fs').readFileSync(path.join(__dirname, '..', 'studio', 'spec.json'), 'utf8'));
  const online = studio.countLines(spec, [], [], 5, false, true);
  assert.ok(online > 1000 && online < studio.countLines(spec, new Array(115).fill('p'), new Array(32).fill(0).map((x, i) => 't' + i), 5) / 5, String(online));
  assert.ok(studio.careerOnly('series_decider', null) && studio.careerOnly('x', 'season') && !studio.careerOnly('goal_generic', null) && !studio.careerOnly('t5_g', 'score'));
  // the GPU's own rule (studio_cloud.py) gives the same lines, where Python is here to ask
  const r = require('child_process').spawnSync('python3', ['-c', 'import json,sys,studio_cloud as s; sp=json.load(open("spec.json")); print(len(s.expand(sp,[],[],s.per_player_counts(5),online=True)))'], { cwd: path.join(__dirname, '..', 'studio'), encoding: 'utf8' });
  if (r.status === 0) assert.ok(Math.abs(Number(r.stdout.trim()) - online) <= 1, `${r.stdout.trim()} vs ${online}`);
});
test('the studio price: the cheapest free GPU, setup included, and full cards left out', () => {
  const S = require('../app/studio');
  const spec = C.studioSpec();
  const n = S.countLines(spec, new Array(10).fill(0), ['A', 'B'], 5);
  assert.ok(n > 1000, `${n} lines`);
  assert.ok(S.countLines(spec, new Array(11).fill(0), ['A', 'B'], 5) > n, 'one more player, more lines');
  const est = S.estimate(15000, [
    { id: 'x', perMin: 150, price: 2.69, availability: 'LOW', cloud: 'SECURE' },
    { id: 'y', perMin: 75, price: 1.19, availability: 'HIGH', cloud: 'COMMUNITY' },
    { id: 'z', perMin: 190, price: 0.5, availability: 'NONE', cloud: 'SECURE' },
  ]);
  assert.strictEqual(est.options.length, 2, 'none in stock: not offered');
  assert.strictEqual(est.best.id, 'y');
  assert.strictEqual(est.best.minutes, Math.round(25 + 15000 / 75));
  assert.ok(Math.abs(est.best.cost - (est.best.minutes / 60) * 1.19) < 0.02);
});
test('what a line says is true: the play, the match, the team sizes (2.6.2)', () => {
  const { GameModel } = require('../app/engine/model');
  const { Director } = require('../app/engine/director');
  const { Library } = require('../app/engine/library');
  const TR = require('../app/engine/truth');
  let now = 100000;
  const M = new GameModel({ now: () => now });
  const lib = new Library({ tts: { has: () => true }, log: () => {} });
  const d = new Director({ model: M, lib, speaker: { busy: false, current: null, lastSpokeAt: 0, speak: () => {} }, config: {}, log: () => {}, now: () => now });
  assert.ok(typeof lib.when === 'function', 'the director checks every line the library picks');
  M.handle('MatchCreated'); M.handle('UpdateState', state()); M.handle('CountdownBegin'); M.handle('RoundStarted');
  const texts = (cats, ev, vars = { name: 'Zen', team: 'Blue' }) => lib.options(cats, vars).filter((c) => lib.when(c, ev)).map((c) => c.text);
  // a pass: "Into the middle." only when it went from the wing to the middle, in the attacking third
  const wide = { kind: 'pass', a: 3000, fromX: -3000, toX: 300, forward: 600 };
  const back = { kind: 'pass', a: -1000, fromX: 200, toX: -200, forward: -1500 };
  assert.ok(texts(['pbp_pass_g'], wide).includes('Into the middle.'));
  assert.ok(!texts(['pbp_pass_g'], back).includes('Into the middle.') && texts(['pbp_pass_g'], back).includes('Drops it back.'));
  assert.ok(!texts(['pbp_pass_g'], wide).includes('Drops it back.'));
  // a clear: relief only if there was danger
  const calm = texts(['pbp_clear_g', 'bighit_clear'], { kind: 'clear', speed: 1800, a: -2500, threat: false });
  assert.ok(!calm.some((t) => /relief|danger|buys them time/i.test(t)) && calm.includes('Cleared.'));
  assert.ok(!calm.some((t) => /Massive clear/.test(t)), 'no "massive clear" for a soft one');
  assert.ok(texts(['pbp_clear_g'], { kind: 'clear', speed: 1800, a: -4200, threat: true }).includes('Relief for the defense.'));
  // a fifty at the back isn't "in midfield"
  assert.ok(!texts(['pbp_fifty_g'], { kind: 'fifty', y: 4200 }).includes('Fifty in midfield!'));
  assert.ok(texts(['pbp_fifty_g'], { kind: 'fifty', y: 300 }).includes('Fifty in midfield!'));
  // a big save is never "saved it easily"; a routine one never "heading in for sure"
  assert.ok(!texts(['save_react_g'], { kind: 'save', big: true, team: 1 }).some((t) => /easily|routine|never in doubt/i.test(t)));
  assert.ok(!texts(['save'], { kind: 'save', big: false, team: 1, toLine: 3000 }).some((t) => /heading in for sure|stands tall in net|in front of goal/i.test(t)));
  assert.ok(!texts(['save_generic'], { kind: 'save', onLine: false, toLine: 2000, team: 1 }).includes('Blocked on the line! They\'ll have to try again.'));
  // a ball off a post isn't "off the bar", or "just wide"
  const post = texts(['crossbar', 'crossbar_generic', 'close_g'], { kind: 'bar', post: true });
  assert.ok(post.length && !post.some((t) => /\bbar\b|crossbar|wide|just over/i.test(t)), post.join(' | '));
  // a demo far from the play doesn't "change everything in this attack"
  assert.ok(!texts(['demo', 'demo_generic'], { kind: 'demo', inEnd: false, defender: false }).some((t) => /changes everything|space to work with|numbers game/i.test(t)));
  // a 1v1: no rotations, teammates or communication; a 2v2: no third man
  M.handle('UpdateState', { Players: [{ Name: 'A1', TeamNum: 0 }, { Name: 'B1', TeamNum: 1 }], Game: { Teams: [{ TeamNum: 0, Score: 0 }, { TeamNum: 1, Score: 0 }] } });
  d._sit = null;
  assert.ok(!texts(['filler_g_color', 'filler_color']).some((t) => /rotat|communication|teammate|each other/i.test(t)));
  M.m.teamSize = 2; d._sit = null;
  assert.ok(texts(['filler_g_color']).includes('Good rotations from both sides so far.') && !texts(['filler_g_color']).includes('The third player back is so important here.'));
  // 4-0: not "This could go either way."
  M.m.score = [4, 0]; d._sit = null;
  assert.ok(!texts(['filler_g_color']).includes('This could go either way.'));
  M.m.score = [1, 1]; d._sit = null;
  assert.ok(texts(['filler_g_color']).includes('This could go either way.'));
  // pressure: only while the ball is still in that half
  M.handle('BallHit', hit('A1', 0, 0, 3000)); now += 100;
  M.m.pressure = { team: 0, active: true, since: now - 12000, calledAt: 0 }; d._sit = null;
  assert.ok(texts(['pbp_pressure_g']).length > 0);
  M.handle('BallHit', hit('B1', 1, 0, 2000, 93, 3000)); now += 100;
  M.handle('BallHit', hit('B1', 1, 0, -2500, 93, 3000)); now += 100; d._sit = null;
  assert.strictEqual(texts(['pbp_pressure_g', 'pbp_pressure', 'filler_pressure']).length, 0, 'the ball is out: no pressure line');
  // every rule matches a real line (a rule with a typo would never check anything)
  const { LINES } = require('../app/engine/catalog');
  for (const [re, cats] of TR.RULES) assert.ok((cats ? [...cats] : Object.keys(LINES)).some((c) => (LINES[c] || []).some((t) => re.test(t))), `rule ${re} matches a line`);
});
test('off a team\'s own frame is no chance for them; off the bar at the other end is (2.6.2)', () => {
  let m = model();
  m.handle('BallHit', hit('A1', 0, -900, -4900, 120, 3000));
  m.handle('CrossbarHit', { BallLocation: { X: -917, Y: -4996, Z: 124 }, BallSpeed: 3000, BallLastTouch: { Player: P('A1', 0) } });
  assert.ok(!m.m.pendingBar, 'Blue clearing it off their own post: no call');
  m = model();
  m.handle('BallHit', hit('A1', 0, 0, 3500, 300, 3000));
  m.handle('CrossbarHit', { BallLocation: { X: 0, Y: 5120, Z: 640 }, BallSpeed: 3000, BallLastTouch: { Player: P('A1', 0) } });
  assert.ok(m.m.pendingBar && m.m.pendingBar.name === 'A1' && !m.m.pendingBar.post, 'off the bar at the other end: called, by name');
});
test('lines about the crowd only when the crowd is heard (a LAN, or crowd "always")', () => {
  const { Library, CROWD } = require('../app/engine/library');
  const lib = new Library({ tts: { has: () => true }, log: () => {} });
  const goals = () => lib.options(['goal', 'goal_generic', 'epicsave_generic'], { name: 'Zen' });
  assert.ok(goals().length > 20 && !goals().some((c) => CROWD.test(c.text)), 'online: no crowd lines');
  lib.crowdLines = true;
  assert.ok(goals().some((c) => CROWD.test(c.text)), 'at a LAN: they are back');
  assert.ok(!CROWD.test('Another save! The pressure is really building now.'), 'pressure building is not the crowd');
});
test('Test plays the settings on the screen without saving them', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { loadConfig } = require('../app/config');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ chatter: 'quiet', volume: 40 }));
  const cfg = loadConfig(dir, () => {}, { chatter: 'chatty', reverb: 'always', reverbLevel: 300 });
  assert.strictEqual(cfg.chatter, 'chatty'); assert.strictEqual(cfg.volume, 40);
  assert.strictEqual(cfg.reverb, 'always'); assert.strictEqual(cfg.reverbLevel, 100, 'still checked');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).chatter, 'quiet', 'config.json unchanged');
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    timers.clear();
    try { await fn(); console.log(`  ok   ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.stack.split('\n').slice(0, 3).join('\n       ')}`); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
