'use strict';
// The director: what the caster says, and when. Two kinds of speech:
//
// 1. Calls: answers to something that just happened (a goal, a save, a shot, a pass...).
//    Each has a priority and a deadline. A call that can't start in time is dropped - a
//    late call is worse than none - and only a game-deciding goal cuts in over a line.
// 2. Flow: what fills the rest, at broadcast pace. Touch-by-touch naming of who's on the
//    ball, the pressure, the clock; colour and stories (form, stats, momentum) when the
//    play is calm; replay analysis after goals. The calmer the play, the longer the line
//    it allows; with the ball near a goal only short lines start.
//
// Every line goes through the library, which never lets a line be said three times in
// a match, and prefers a repeat to silence.

const W = require('../words');
const C = require('./catalog');
const TRUTH = require('./truth');

const rand = (a) => a[Math.floor(Math.random() * a.length)];
const chance = (p) => Math.random() < p;
const between = (a, b) => a + Math.random() * (b - a);

// routine saves: the calm lines about a defense holding (from the colour and flow banks)
const DEFENCE_HOLDS = /defen[cs]e is holding|positioning from the defen|patient against a defen|defen[cs]e rotating well|defen[cs]e is shadowing/i;
const NOT_A_SAVE = new Set(['Great challenge.']);
// save lines kept for the saves that matter
const OVER_THE_TOP = /impossible|miracle|unbelievable|incredible|how did|highlight|steals a certain/i;

// calls that lead up to a goal (the shot, a touch, the ball off the bar): the goal call
// follows them at the next pause between words instead of waiting for the line to end
const LEAD_INS = new Set(['shot', 'crossbar', 'rebound', 'flick', 'pass', 'clear', 'fifty', 'counter', 'dribble', 'aerial', 'wall',
  'ceiling', 'bighit', 'turnover', 'pressure', 'pbp_touch', 'pbp_flow', 'kickoff_go', 'kickoff_result', 'zero', 'clock']);
// "{name} lets it fly" is for a goal from distance
const FROM_DISTANCE = /lets it fly|from distance|from long range|from way out/i;

// 2.2: places in RL Career Hub's table, and what each team-momentum line is about
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const MT = {
  onTop: /momentum right now|taking control|firmly on top|confidence now|building something|better team for|pushing for the next/i,
  respond: /respond to that|regroup after|response needed|big test for|stay calm here|need a big spell/i,
  backIn: /right back in this|won't go away|making a game of it/i,
  weathered: /weathered the storm/i,
  due: /due a goal/i,
};

// how much talking: 'normal' is broadcast pace (the caster talks most of the time)
// micro: the least time between two quick calls of the play ("Sent long.", "Early jump!"):
// 2.5 calls the play in fewer, bigger strokes and gives the air to the analysis
const PACE = {
  normal: { gap: [250, 650], colorEvery: 5200, ratio: 0.65, minPrio: 0, flow: 1, micro: 4200 },
  chatty: { gap: [150, 450], colorEvery: 4200, ratio: 0.75, minPrio: 0, flow: 1.2, micro: 3200 },
  quiet: { gap: [900, 2000], colorEvery: 15000, ratio: 0.4, minPrio: 31, flow: 0.5, micro: 8000 },
  sparse: { gap: [2500, 5000], colorEvery: 40000, ratio: 0.2, minPrio: 45, flow: 0.15, micro: 16000 },
};
// the quick calls of the play: they share one budget (2.5)
const MICRO = new Set(['pbp_touch', 'pbp_flow', 'clear', 'fifty', 'aerial', 'wall', 'turnover', 'ceiling', 'pass', 'pressure', 'counter', 'dribble']);
// analysis and stories: a goal or a big save cuts in over them at the next pause between
// words, so in calm play the analyst can take the time a real one does (2.5)
// what the other caster may say over the top of a play being called: the moment it led to
const ANSWERS = new Set(['goal', 'save', 'epicsave', 'crossbar', 'demo']);
const seatOf = (c) => (c && (c.seat || c.role)) || 'pbp';
// the topics a goal sets up (goalStory)
const GOAL_STORY = new Set(['comeback', 'unanswered', 'momentum', 'response', 'back_level', 'comeback_on', 'bounce_back', 'series_close', 'need_something', 'leading']);
const TALK = new Set(['color', 'filler', 'topic', 'drift', 'celebrate', 'pbp_flow', 'replay', 'debate', 'nobody_back', 'empty_back', 'boost_low']);
// 2.6.2: the moments that cut into any other line when an interruption line is ready to take
// over ("Oh, hold on, they've scored!"), and the lines they never cut into
const SPLICERS = new Set(['goal', 'save', 'crossbar']);
// (a goal cuts into a save call too: "What a sa- oh, never mind, it's in!")
const NO_SPLICE = new Set(['goal', 'end', 'overtime', 'zero', 'intro', 'signoff', 'restart']);
const NO_SPLICE_SAVE = new Set([...NO_SPLICE, 'save']);

// (2.6.2: what the flow lines say about the play is checked with every other line's claim, in truth.js)
const { FLOW_WHEN } = TRUTH;

class Director {
  // (2.6.2, seats: the casters on the call - pbp, color, then c3, c4, ... - as many as there are)
  constructor({ model, lib, speaker, config, log, now = () => Date.now(), trace = null, crowd = null, duo = false, seats = null }) {
    Object.assign(this, { model, lib, speaker, config: config || {}, log, now, trace, crowd, duo: !!duo });
    this.seats = Array.isArray(seats) && seats.length >= 2 ? [...seats] : ['pbp', 'color'];
    this.pace = PACE[this.config.chatter] || PACE.normal;
    // 2.6.2: every line the library could pick is checked: is what it says true right now?
    if (lib && model && model.m && typeof model.danger === 'function') lib.when = (c, ev) => TRUTH.ok(c, this.sit(), ev);
    this.reset();
  }

  reset() {
    this.duoState = null;
    this.queue = [];
    this.topics = [];
    this.at = { name: 0, pbp: 0, color: 0, flow: 0, micro: 0 };
    this.kindAt = new Map();
    this.nextGap = this.gap();
    this.goalCtx = null;
    this.ctx = { intro: null, series: null };
    this.speech = []; // [start, end] of what was said, for the talk ratio
    this.fiftyAt = 0;
    this.shotHold = 0;
    this.replayAt = 0;
    this.clinchSaid = false;
    this.driftAt = 0; this.backSaid = true; this.preSaid = false; this.playFrom = 0;
    this.shots = []; // { team, at }
    this.saves = []; // { team, at }
    this.statAt = new Map(); // player -> when a stat of theirs was last called out
  }

  gap() { return between(this.pace.gap[0], this.pace.gap[1]); }
  noShotSince(at) { return !this.shots.some((x) => x.at >= at); }
  // 2.6.2: a call in a real caster's voice (the r_* lines) first, p of the time; the rest of the
  // call's lines after it, so a pack without them still says something
  voice(cat, cats, p = 0.5) { return chance(p) ? [cat, ...cats] : [...cats, cat]; }
  // the match right now, for the truth rules (made once per moment)
  sit() {
    const now = this.now();
    if (!this._sit || this._sit.now !== now || this._sitTouch !== this.model.m.lastTouch) { this._sit = TRUTH.situation(this); this._sitTouch = this.model.m.lastTouch; }
    return this._sit;
  }
  // the least time between two quick calls: shorter in a close game, longer once it's decided
  microGap() { return this.pace.micro * (this.model.isClose() ? 0.85 : 1.25) * (this.routState() ? 1.6 : 1); }
  name(n) { return n ? W.speakName(n, this.config.pronunciations) : null; }
  // 2.5: the live voice makes lines when first asked, a second or two each. Once the players and
  // teams are known, make the calls that must land on time: goals, saves and the score lines for
  // each of them (a few of each, behind anything that's needed now).
  prepareLive() {
    const lib = this.lib;
    if (!lib.live) return;
    const pickSome = (cats, vars, n) => {
      const opts = lib.options(cats, vars).filter((c) => !lib.ready(c)).sort(() => Math.random() - 0.5);
      for (const c of opts.slice(0, n)) lib.make(c, 1);
    };
    // a goal call for everyone first, then the rest
    const ps = [...this.model.m.players.values()].map((p) => ({ name: this.name(p.name) })).filter((N) => N.name);
    for (const N of ps) pickSome([['goal', N]], N, 1);
    for (const N of ps) { pickSome([['goal', N]], N, 1); pickSome([['save', N]], N, 1); }
    for (const N of ps) pickSome([['goal_rout', N], ['goal_consolation', N]], N, 2);
    for (const N of ps) pickSome([['goal_ot', N]], N, 1);
    for (const t of [0, 1]) {
      const T = { team: this.teamName(t) };
      pickSome([['score_first', T], ['score_take_lead', T], ['score_equalize', T], ['score_extend', T]], T, 3);
      pickSome([['end', T]], T, 1);
    }
  }
  teamName(t) { return this.ctx.teamName ? this.ctx.teamName(t) : this.model.m.teams[t] || (t === 1 ? 'Orange' : 'Blue'); }
  since(kind) { const t = this.kindAt.get(kind); return t ? this.now() - t : Infinity; }

  // a line from these categories (best first), or null
  line(cats, vars, opts = {}) { return this.lib.pick(cats, vars || {}, opts); }

  // 2.6.2: a goal, a save or a ball off the frame cutting into a line (this.cutting: what's being
  // cut): the line stops at the end of a word and one of these takes over - after a shot call,
  // one that carries it on ("...but it's saved."), after anything else, one that starts the way
  // a caster breaks off ("Oh, hold on, they've scored!"). null: none recorded.
  splice(kind, { big = false, filter = null, ev = null } = {}) {
    const cut = this.cutting;
    if (!cut) return null;
    const afterShot = cut.kind === 'shot' || cut.kind === 'rebound';
    const calm = TALK.has(cut.kind); // ("out of nowhere" only breaking into talk, not into a call of the play)
    const f = (c) => (!filter || filter(c)) && (calm || !/out of nowhere/i.test(c.text));
    const cats = {
      goal: afterShot ? ['t_goal', 'i_goal'] : ['i_goal'],
      save: afterShot ? (big ? ['t_save_big', 'i_save_big'] : ['t_save', 'i_save']) : big ? ['i_save_big'] : ['i_save'],
      crossbar: afterShot ? ['t_bar', 'i_bar'] : ['i_bar'],
    }[kind];
    return cats ? this.line(cats, {}, { filter: f, ev, maxMs: 4200 }) : null;
  }

  // ------------------------------------------------------------------ calls
  // within: ms it may wait to start. Nothing cuts in over a line that's being said (2.1: cuts
  // chopped words), except a game-deciding goal (decisive), and that waits for the next pause
  // between words. A more important call does stop a run of lines after the current one.
  // (2.6.2: hold, ms: not before then - a shot waits a beat in case its save is right behind it)
  call(kind, prio, make, { within = 1500, decisive = false, cutsLeadIn = false, protect = false, key = kind, gap = 0, hold = 0 } = {}) {
    if (prio < this.pace.minPrio && prio < 50) return;
    const now = this.now();
    if (MICRO.has(kind) && now - this.at.micro < this.microGap()) return;
    this.queue = this.queue.filter((c) => c.key !== key);
    this.queue.push({ kind, prio, make, at: now, deadline: now + within + hold, notBefore: now + hold, decisive, cutsLeadIn, protect, key, gap });
    this.pump();
  }

  // ms until the line being said is done (the rest of its lines too, unless it's been told to stop after this one)
  endsIn(cur) {
    if (!cur) return 0;
    let ms = cur.clipEnd ? cur.clipEnd + ((this.speaker.player && this.speaker.player.latencyMs) || 0) - Date.now() : Infinity; // (as heard)
    const clips = cur.utt.clips || [], at = cur.clip ? clips.indexOf(cur.clip) : -1;
    if (!cur.utt.trim && at >= 0) for (const c of clips.slice(at + 1)) ms += (c.ms || 1500) + 200;
    return ms;
  }

  // a topic: something worth saying in the next lull (form, a stat, momentum)
  topic(key, prio, make, { forMs = 60000, valid = null, long = false } = {}) {
    if (this.topics.some((t) => t.key === key)) return;
    this.topics.push({ key, prio, make, until: this.now() + forMs, valid, long });
  }

  // start the most important call that's due, cutting in if it's worth it
  pump() {
    const now = this.now();
    for (const c of this.queue) if (now > c.deadline) this.dropped(c, 'late');
    this.queue = this.queue.filter((c) => now <= c.deadline);
    if (!this.queue.length) return false;
    this.queue.sort((a, b) => b.prio - a.prio || a.at - b.at);
    const cur = this.speaker.current;
    // (2.6.2: a call already on its way in, waiting for the end of a word: only something bigger
    // takes its place, and nothing takes a goal's or the result's)
    const inc = this.speaker.incoming;
    for (const c of this.queue) {
      if (c.notBefore && now < c.notBefore) continue;
      if (inc && (c.prio <= inc.prio || inc.kind === 'goal' || inc.kind === 'end')) continue;
      if (cur) {
        const u = cur.utt;
        if (c.prio <= u.prio) continue;
        const goalCall = u.kind === 'goal' || u.kind === 'end'; // never stopped early
        // (a drift - "Be honest, did you see this coming?" - is said whole, or the question hangs)
        if (!goalCall && u.kind !== 'drift' && u.kind !== 'debate' && c.prio >= u.prio + 10) u.trim = true; // finish this line, skip the rest (2.6: a back and forth is said whole, like a drift)
        const overTalk = TALK.has(u.kind) && (c.kind === 'goal' || (c.prio >= 70 && u.kind !== 'drift'));
        const cuts = c.decisive || overTalk || (c.cutsLeadIn && LEAD_INS.has(u.kind));
        // 2.6.2: a goal, a save or a ball off the frame also cuts into any other line that has a
        // while to run, if an interruption line is ready to take over from it (none recorded:
        // it waits for the line to end, as before)
        const splice = !cuts && !c.noSplice && SPLICERS.has(c.kind) && !(c.kind === 'goal' ? NO_SPLICE : NO_SPLICE_SAVE).has(u.kind) && this.endsIn(cur) > 500;
        if (goalCall || !(cuts || splice)) continue;
        if (this.start(c, true, { needSplice: splice })) { if (inc) inc.superseded = true; return true; }
      } else {
        if (c.gap && now - this.speaker.lastSpokeAt < c.gap) continue;
        // a shot is on its way: keep quiet for the save or the goal (nothing gets cut for it now)
        if (c.prio < 55 && this.model.danger() >= 0.95) continue;
        if (this.start(c, false)) return true;
      }
    }
    return false;
  }

  start(c, cutting, { needSplice = false } = {}) {
    this.queue = this.queue.filter((q) => q !== c);
    // (2.6.2: what's being cut into, so the call can start with a line that takes over from it)
    const was = cutting ? this.speaker.current : null;
    const wasClip = was && (was.clip || (was.utt.clips || [])[0]);
    this.cutting = was ? { kind: was.utt.kind, cat: wasClip && wasClip.cat } : null;
    let clips;
    try { clips = (c.make() || []).filter(Boolean); } catch (e) { this.log(`Director: ${c.kind}: ${e.stack || e.message}`); clips = []; } finally { this.cutting = null; }
    // no interruption line for it: it waits for the line to end, like any other call
    if (needSplice && !(clips[0] && C.INTERRUPT.has(clips[0].cat))) { c.noSplice = true; this.queue.push(c); return false; }
    if (!clips.length) { this.dropped(c, 'no line'); return false; }
    const left = this.finalMs();
    if (left !== null && c.prio < 80 && clips.reduce((a, x) => a + (x.ms || 0), 0) > left - 250) { this.dropped(c, 'clock'); return false; }
    let over = null, self = null;
    if (cutting) {
      const cur = this.speaker.current;
      if (this.trace) this.trace('cut', { by: c.kind, prio: c.prio, cut: cur && cur.utt.kind });
      // two casters (2.5): the other one talks over the top only with a reply to the play being
      // called ("Shot!" ... "What a save!"); in the middle of anything else, whoever is talking
      // stops at a pause and calls it themselves
      if (this.duo && cur) {
        const curClip = cur.clip || (cur.utt.clips || [])[0];
        if (curClip && curClip.role !== 'color' && ANSWERS.has(c.kind)) over = this.other(seatOf(curClip));
        else self = seatOf(curClip);
      }
    }
    this.say(c.kind, c.prio, clips, { protect: c.protect, latency: this.now() - c.at, cutWithin: cutting ? 800 : 0, over, self });
    return true;
  }

  // 2.6.2: another caster than this one: with two, the other; with more, whoever has been quiet
  // longest (so everyone on the call gets their say)
  other(s) {
    if (this.seats.length <= 2) return s === this.seats[1] ? this.seats[0] : this.seats[1];
    const spoke = (this.duoState && this.duoState.spoke) || {};
    const rest = this.seats.filter((x) => x !== s);
    let best = rest[0];
    for (const x of rest) if ((spoke[x] || 0) < (spoke[best] || 0)) best = x;
    return best;
  }
  spoke(seat, now) { const d = this.duoState; if (d) (d.spoke || (d.spoke = {}))[seat] = now; }

  // 2.5, two casters both calling the game. One has the mic for a stretch (the calls and the
  // talk around them); the other comes in with a reply: their take on what was just called
  // (an analysis line straight after a call), and has the mic from there. Inside one call, the
  // reaction after it ("First goal goes the way of...") is the other caster's too. A new line
  // that isn't a reply stays with whoever has the mic, so they always sound like they're
  // talking to each other. Each line is given its seat here (the line's own job only says who'd
  // say it with a play-by-play and an analyst).
  seat(kind, clips, over, self = null) {
    const now = this.now();
    const d = this.duoState || (this.duoState = { on: this.seats[Math.floor(Math.random() * this.seats.length)], n: 0, len: 2 + Math.floor(Math.random() * 3), last: 0, lastRole: null, spoke: {} });
    const lead = clips[0] && clips[0].role;
    const swap = () => { d.on = this.other(d.on); d.n = 0; d.len = 2 + Math.floor(Math.random() * 3); };
    // 2.6: a back and forth (clip.turn): the take from whoever has the mic, the answer from the
    // other one, a come-back from the first; then the mic stays with whoever spoke last
    if (clips.some((c) => c.turn !== undefined)) return this.seatTurns(clips, d, now);
    if (over) { d.on = over; d.n = 0; d.len = 2 + Math.floor(Math.random() * 3); }
    else if (self) d.on = self;
    else if (lead === 'color' && d.lastRole !== 'color' && d.n >= Math.min(2, d.len) && now - d.last < 4000) swap(); // a reply
    else if (lead === 'color' && d.n >= d.len + 3) swap(); // a long stretch: the other one gives their take
    const reply = this.other(d.on);
    const out = clips.map((c, i) => {
      let s = i > 0 && c.role === 'color' && lead !== 'color' ? reply : d.on;
      // a pack that hasn't recorded this line for that seat: another caster that has it
      const tts = this.lib.tts;
      if (tts && tts.recorded && !tts.recorded({ ...c, seat: s })) {
        const has = [this.other(s), ...this.seats].find((x) => x !== s && tts.recorded({ ...c, seat: x }));
        if (has) s = has;
      }
      return { ...c, seat: s };
    });
    for (const c of out) this.spoke(c.seat, now);
    d.n += out.filter((c) => c.seat === d.on).length; d.last = now;
    d.lastRole = out.length ? out[out.length - 1].role : d.lastRole;
    return out;
  }

  // 2.6.2: one on play-by-play and the rest on analysis (twoCasters: roles): the analysis goes
  // to one analyst for a stretch, then to whoever has been quiet longest
  seatRoles(clips) {
    const now = this.now();
    const d = this.duoState || (this.duoState = { on: 'pbp', n: 0, len: 2, last: 0, lastRole: null, spoke: {} });
    const analysts = this.seats.filter((x) => x !== 'pbp');
    if (!analysts.length) return clips;
    if (!d.analyst || !analysts.includes(d.analyst)) d.analyst = analysts[0];
    if (clips.some((c) => c.role === 'color') && (d.an || 0) >= (d.anLen || 2)) {
      const quiet = analysts.filter((x) => x !== d.analyst).sort((x, y) => (d.spoke[x] || 0) - (d.spoke[y] || 0))[0];
      if (quiet) d.analyst = quiet;
      d.an = 0; d.anLen = 2 + Math.floor(Math.random() * 3);
    }
    const tts = this.lib.tts;
    const out = clips.map((c) => {
      if (c.role !== 'color') return c;
      let s = d.analyst;
      if (tts && tts.recorded && !tts.recorded({ ...c, seat: s })) s = analysts.find((x) => tts.recorded({ ...c, seat: x })) || s;
      return { ...c, seat: s };
    });
    if (out.some((c) => c.role === 'color')) d.an = (d.an || 0) + 1;
    for (const c of out) if (c.seat) d.spoke[c.seat] = now;
    return out;
  }

  seatTurns(clips, d, now) {
    const tts = this.lib.tts;
    const has = (c, s) => !tts || !tts.recorded || tts.recorded({ ...c, seat: s });
    // (2.6.2: the take from whoever has the mic, the answer from one other caster - with more
    // than two on the call, whoever has been quiet longest)
    const seatFor = (x, y) => (c) => (c.turn === 1 ? y : x);
    // the caster with the take, if each of them has their line (a pack recorded before 2.6 may not)
    let a = d.on, b = this.other(a);
    const fits = (x, y) => { const s = seatFor(x, y); let n = 0; for (const c of clips) { if (!has(c, s(c))) break; n++; } return n; };
    if (fits(b, a) > fits(a, b)) [a, b] = [b, a];
    const n = fits(a, b);
    const out = clips.slice(0, n).map((c) => ({ ...c, seat: seatFor(a, b)(c) }));
    if (out.length < 2) return out.map((c) => ({ ...c, seat: a })); // no answer: just the take
    for (const c of out) this.spoke(c.seat, now);
    d.on = out[out.length - 1].seat; d.n = 1; d.len = 2 + Math.floor(Math.random() * 3); d.last = now;
    d.lastRole = out[out.length - 1].role;
    return out;
  }

  // ------------------------------------------------------------------ back and forth (2.6)
  // A take ("The defense will not enjoy watching that back."), the other caster agreeing or,
  // about one time in three, disagreeing ("Give the attacker some credit."), and after a
  // disagreement, more often than not, a come-back ("Fair enough." / "We'll have to agree to
  // disagree."). Each answer is written for its own take. Only with two voices.
  canDebate() { return !this.speaker.oneVoice; }
  // 2.6.2: after an agreement, the caster with the take sometimes closes it ("Right? That's all
  // I'm saying."); a bit of banter between the two of them has its own come-backs ("Ha, thank
  // you. I think.") and ends with a word back to the game
  exchange(take, { maxMs = 9500, disagree = 0.35, comeBack = 0.6, agreeBack = 0.3, back = null, end = null } = {}) {
    if (!this.canDebate()) return null;
    // (2.6.2: room for the way people talk: "Okay, so, kind of a slow patch here, right?")
    // (2.6.2: the new lines first; the 2.6 ones, *_old, for a pack that only has those)
    const v = (c) => [c, `${c}_old`];
    const a = this.line(v(take), {}, { maxMs: 6000 });
    if (!a) return null;
    const b = this.line(chance(disagree) ? [...v(`${take}_no`), ...v(`${take}_yes`)] : [...v(`${take}_yes`), ...v(`${take}_no`)], {}, { maxMs: 6500 });
    if (!b) return null;
    const out = [{ ...a, turn: 0 }, { ...b, turn: 1 }];
    if (back && chance(comeBack)) {
      const c = this.line(back, {}, { maxMs: 4000 });
      if (c) out.push({ ...c, turn: 0 });
    } else if (/_no(_old)?$/.test(b.cat) && chance(comeBack)) {
      const c = this.line(chance(0.5) ? [...v('x_back_hold'), ...v('x_back_give')] : [...v('x_back_give'), ...v('x_back_hold')], {}, { maxMs: 4000 });
      if (c) out.push({ ...c, turn: 0 });
    } else if (/_yes(_old)?$/.test(b.cat) && chance(agreeBack)) {
      const c = this.line(['x_back_agree'], {}, { maxMs: 2500 });
      if (c) out.push({ ...c, turn: 0 });
    }
    if (end && chance(0.6)) {
      const c = this.line(end, {}, { maxMs: 2500 });
      if (c) out.push({ ...c, turn: 0 });
    }
    let ms = 0;
    for (let i = 0; i < out.length; i++) { ms += out[i].ms || 0; if (ms > maxMs) return i >= 2 ? out.slice(0, i) : null; }
    return out;
  }
  // in play: a calm moment, and the two casters talk. 2.6.2: about more than the next goal: a
  // quiet spell, the game opening up, a blowout, overtime nerves, and now and then just the two
  // of them (each only when it's true right now)
  debateLine(maxMs) {
    if (!this.canDebate() || this.since('debate') < 45000 || this.model.danger() >= 0.45) return null;
    const M = this.model, m = M.m, now = this.now(), S = this.sit();
    const left = m.time === null || m.time === undefined || m.countsUp ? null : m.time;
    const diff = M.scoreDiff();
    const rout = this.routState();
    if (!m.overtime && left !== null && left < 25) return null; // the last seconds: the clock, not a chat
    const opts = []; // [take, weight, options]
    if (m.overtime) opts.push(['x_ot', 3]);
    else if (rout) opts.push(['x_rout', rout.deep ? 2 : 1]);
    else {
      if (left !== null && diff >= 1 && diff <= 2 && left >= 60 && left <= 270) opts.push(['x_behind', 2]);
      if (left !== null && diff <= 1 && left >= 60 && left <= 270) opts.push(['x_next', 1]);
      if (diff <= 1 && S.shots(30000) === 0 && S.danger < 0.35 && now - (this.playFrom || now) > 40000) opts.push(['x_quiet', 2]);
      if (diff <= 2 && S.ends && S.shots(60000, 0) >= 1 && S.shots(60000, 1) >= 1) opts.push(['x_end2end', 2]);
      // just the two of them: a calm spell, not too late in a close one, twice a match at most
      if ((this.chats || 0) < 2 && S.danger < 0.3 && (left === null || left > 120) && (!this.chatAt || now - this.chatAt > 150000)) {
        for (const k of ['x_chat_me', 'x_chat_watch', 'x_chat_snack']) if (!(this.chatsDone || new Set()).has(k)) opts.push([k, 0.6, { chat: true }]);
      }
    }
    if (!opts.length) return null;
    // one, weighted (a blowout's and overtime's talk more often than not; the rest now and then)
    const total = opts.reduce((a, o) => a + o[1], 0);
    if (!chance(Math.min(0.75, 0.25 + total * 0.1))) return null;
    let r = Math.random() * total, pick = opts[0];
    for (const o of opts) { r -= o[1]; if (r <= 0) { pick = o; break; } }
    const [take, , o = {}] = pick;
    const clips = this.exchange(take, { maxMs: Math.max(maxMs, 6500) * 2, ...(o.chat ? { back: ['x_chat_back'], comeBack: 0.5, end: ['x_chat_return'], disagree: 0.45 } : {}) });
    if (!clips) return null;
    if (o.chat) { this.chats = (this.chats || 0) + 1; this.chatAt = now; (this.chatsDone = this.chatsDone || new Set()).add(take); }
    // (kept for a callback: "What did we say? Next goal." if the game answers it)
    this.lastTake = { take, at: now, lead: rout ? rout.lead : -1 };
    return { kind: 'debate', clips };
  }

  // 2.6.2: something worth a word between the two casters just happened (a bit of skill, a demo
  // that took a defender out, a ball off the frame): in the next lull, one says so and the other
  // answers. Once in a while, and only if it's still true then (valid).
  moment(take, valid, { p = 0.35, forMs = 20000 } = {}) {
    if (!this.duo || !this.canDebate() || this.since('debate') < 30000 || !chance(p)) return;
    this.topic('x_moment', 28, () => this.exchange(take, { maxMs: 12000 }) || [], { forMs, long: true, valid });
  }
  // the other caster, now and then, under a line of analysis: "Mm-hmm." "Yeah, for sure."
  withAck(clips) {
    if (!this.duo || !this.canDebate() || !clips || clips.length !== 1 || clips[0].turn !== undefined || !chance(0.18)) return clips;
    const c = clips[0];
    if ((c.ms || 0) < 2500 || c.role !== 'color') return clips;
    const ack = this.line(['x_ack'], {}, { maxMs: 1500 });
    return ack ? [{ ...c, turn: 0 }, { ...ack, turn: 1 }] : clips;
  }

  dropped(c, why) {
    if (this.trace) this.trace('drop', { kind: c.kind, why, prio: c.prio });
    // a save that couldn't be called in time gets a word in the next lull
    if (c.kind === 'save' && why === 'late' && c.saver && this.model.live()) {
      const N = { name: this.name(c.saver) };
      this.topic('save_late', 31, () => [this.line([['save_late', N], 'save_react_g'])], { forMs: 6000 });
    }
  }

  say(kind, prio, clips, { protect = false, latency = 0, cutWithin = 0, over = null, self = null } = {}) {
    if (this.duo) clips = this.seat(kind, clips, over, self);
    else if (this.seats.length > 2) clips = this.seatRoles(clips);
    const started = this.now();
    this.kindAt.set(kind, started);
    if (MICRO.has(kind)) this.at.micro = started;
    const utt = {
      kind, prio, protect, clips, cutWithin, over: !!over,
      onClip: (clip) => {
        this.lib.said(clip);
        if (this.trace) this.trace('say', { kind, prio, clip, latency });
      },
      onDone: () => {
        this.speech.push([started, this.now()]);
        if (this.speech.length > 200) this.speech.shift();
        this.nextGap = this.gap();
      },
    };
    this.speaker.speak(utt);
  }

  // share of the last 30 s spent talking
  talkRatio() {
    const now = this.now(), from = now - 30000;
    let t = 0;
    for (const [a, b] of this.speech) if (b > from) t += b - Math.max(a, from);
    const cur = this.speaker.current;
    if (cur && cur.clipAt) t += now - Math.max(cur.clipAt, from);
    return t / 30000;
  }

  // ------------------------------------------------------------------ moments
  onMoment(mo) {
    const M = this.model;
    const m = M.m;
    const close = M.isClose();
    switch (mo.type) {
      case 'match_created': case 'joined_late': break;
      case 'countdown': {
        if (this.crowd) this.crowd.stop(900); // the arena settles for the kickoff
        this.queue = this.queue.filter((c) => c.prio >= 90); // nothing from the last play is worth saying now
        { const cur = this.speaker.current; if (cur && ['replay', 'topic', 'color', 'celebrate', 'debate'].includes(cur.utt.kind)) cur.utt.trim = true; } // finish the sentence, then stop
        if (mo.overtime && !m.otCalled) { m.otCalled = true; return this.call('overtime', 90, () => [this.line(['ot']), this.line(['ot_color'], {}, { maxMs: 5000 })], { within: 4000, protect: true }); }
        const moved = !!(this.goalCtx && this.goalCtx.contextMoved);
        if (!mo.first) this.call('restart', moved ? 46 : this.scoreDue ? 38 : 30, () => [this.restartLine()], { within: moved ? 3000 : this.scoreDue ? 2000 : 900, gap: 250 });
        break;
      }
      case 'overtime': break; // called at the overtime kickoff (above)
      case 'kickoff_go':
        if (!this.playFrom) this.playFrom = this.now(); // the first kickoff: "early" is measured from here (2.2)
        if (!chance(0.75 * this.pace.flow)) break;
        this.call('kickoff_go', 44, () => [this.line(['kickoff_go', 'kickoff'], {}, { maxMs: 2300 })], { within: 600 });
        break;
      case 'kickoff_result': {
        if (!mo.even) {
          const T = { team: this.teamName(mo.team) };
          const N = { name: this.name(mo.name) };
          this.call('kickoff_result', 40, () => [this.line(mo.name && chance(0.5) ? [['kickoff_won_name', N], ['kickoff_won', T]] : [['kickoff_won', T], ['kickoff_won_name', N]], {}, { maxMs: 3100 })], { within: 800 });
        }
        break;
      }
      case 'touch':
        this.onTouch(mo);
        break;
      // ---- 2.6, spectating: boost, and where the cars are (model.js, tracker.js)
      case 'nobody_back':
        if (this.since('nobody_back') < 30000) break;
        this.call('nobody_back', 60, () => [this.line([['spec_nobody_back', { team: this.teamName(mo.team) }], 'spec_nobody_back_g'], {}, { maxMs: 2400 })], { within: 1200 });
        break;
      case 'empty_back':
        if (this.since('empty_back') < 30000) break;
        this.call('empty_back', 50, () => [this.line(['spec_empty_back'], {}, { maxMs: 2800 })], { within: 900 });
        break;
      case 'boost': {
        if (!mo.corner || !mo.steal) break;
        const now = this.now();
        const st = (this.steals = (this.steals || []).filter((s) => now - s.at < 60000));
        st.push({ at: now, team: mo.team });
        if (st.filter((s) => s.team === mo.team).length >= 3) this.topic('boost_control' + mo.team, 24, () => [this.line(['spec_boost_control'])], { forMs: 25000 });
        break;
      }
      case 'boost_low':
        if (this.since('boost_low' + mo.team) < 60000) break;
        if (M.danger() >= 0.5) break; // (said now or not at all: in a few seconds it may not be true)
        this.kindAt.set('boost_low' + mo.team, this.now());
        this.call('boost_low', 26, () => [this.line([['spec_low_team', { team: this.teamName(mo.team) }]], {}, { maxMs: 4200 })], { within: 2000 });
        break;
      case 'pass':
        if (this.since('pass') < 7000 || !close) break;
        this.call('pass', 36, () => [this.line(chance(0.45) ? [['pbp_pass', { name: this.name(mo.from) }], 'pbp_pass_g'] : ['pbp_pass_g', ['pbp_pass', { name: this.name(mo.from) }]], {}, { maxMs: this.maxMs(1900), ev: { kind: 'pass', ...mo } })], { within: 650, gap: 150 });
        break;
      case 'clear':
        if (this.since('clear') < 6000) break;
        this.call('clear', 36, () => [this.line(this.voice('r_clear', chance(0.5) ? [['pbp_clear', { name: this.name(mo.name) }], ['bighit_clear', { name: this.name(mo.name) }], 'pbp_clear_g'] : ['pbp_clear_g', ['pbp_clear', { name: this.name(mo.name) }]], 0.4), {}, { maxMs: 2800, ev: { kind: 'clear', ...mo } })], { within: 650, gap: 150 });
        break;
      case 'fifty':
        this.fiftyAt = this.now();
        if (this.since('fifty') < 8000) break;
        this.call('fifty', 37, () => [this.line(this.voice('r_fifty', ['pbp_fifty_g']), {}, { maxMs: 2300, ev: { kind: 'fifty', ...mo } })], { within: 450 });
        break;
      case 'turnover':
        break; // folded into the touch call
      case 'counter':
        if (this.since('counter') < 15000) break;
        this.call('counter', 38, () => [this.line(this.voice('r_counter', chance(0.5) ? [['pbp_transition', { team: this.teamName(mo.team) }], 'pbp_transition_g'] : ['pbp_transition_g', ['pbp_transition', { team: this.teamName(mo.team) }]], 0.4), {}, { maxMs: 2600, ev: { kind: 'counter', ...mo } })], { within: 800 });
        break;
      case 'dribble':
        if (this.since('dribble') < 12000) break;
        this.call('dribble', 33, () => [this.line([['pbp_dribble', { name: this.name(mo.name) }]], {}, { maxMs: 2600, ev: { kind: 'dribble', ...mo } })], { within: 700 });
        break;
      case 'flick':
        { const n = this.model.m.goals.length, at = this.now(); this.moment('x_skill', () => this.noShotSince(at) && this.model.m.goals.length === n, { p: 0.5, forMs: 8000 }); }
        this.call('flick', 41, () => [this.line(this.voice('r_skill', ['pbp_flick_g']), {}, { maxMs: 1900, ev: { kind: 'flick', ...mo } })], { within: 450 });
        break;
      case 'rebound':
        this.call('rebound', 55, () => [this.line(['rebound_g'], {}, { maxMs: 1800, ev: { kind: 'rebound', ...mo } })], { within: 450 });
        break;
      case 'pressure':
        if (this.since('pressure') < 18000) break;
        this.call('pressure', 32, () => [this.line(this.voice('r_pressure', chance(0.5) ? [['pbp_pressure', { team: this.teamName(mo.team) }], 'pbp_pressure_g'] : ['pbp_pressure_g', ['filler_pressure', { team: this.teamName(mo.team) }]], 0.4), {}, { maxMs: this.maxMs(3000), ev: { kind: 'pressure', ...mo } })], { within: 1500 });
        break;
      case 'pressure_end': this.onPressureEnd(mo); break;
      case 'shot': this.onShot(mo); break;
      case 'save': this.onSave(mo); break;
      case 'crossbar':
        if (this.crowd) this.crowd.play('ooh');
        if (this.since('crossbar') < 6000) break;
        if (!mo.ownFrame) { const n = this.model.m.goals.length; this.moment('x_miss', () => this.model.m.goals.length === n, { p: 0.6, forMs: 10000 }); }
        this.call('crossbar', 72, () => [(this.cutting && this.splice('crossbar', { ev: { kind: 'bar', ...mo } }))
      || this.line(this.voice(mo.post ? 'r_close' : chance(0.5) ? 'r_bar' : 'r_close', chance(0.7) ? [['crossbar', { name: this.name(mo.name) }], 'crossbar_generic', 'close_g'] : ['close_g', 'crossbar_generic'], 0.45), {}, { maxMs: 3200, fallbackMs: 5200, ev: { kind: 'bar', ...mo } })], { within: 1500 });
        this.topic('close_react', 24, () => [this.line(['close_react_g'])], { forMs: 7000 });
        break;
      case 'demo': this.onDemo(mo); break;
      case 'goal': this.onGoal(mo); break;
      // 2.6: the scoreboard says that goal was the other team's: what's still to be said about it
      // (the score, the replay) follows the scoreboard; a call that's out already stays said
      case 'goal_fixed': {
        const g = this.goalCtx;
        if (g) { g.team = mo.team; g.after = mo.after; g.own = mo.own; g.scorer = mo.scorer; g.scorerSpoken = this.name(mo.scorer); g.assistSpoken = this.name(mo.assister); }
        // the goal call is being said: its score line, if it hasn't been said yet, is made again
        const cur = this.speaker.current;
        if (cur && cur.utt && cur.utt.kind === 'goal') {
          const clips = cur.utt.clips, at = cur.clip ? clips.indexOf(cur.clip) : -1;
          for (let i = Math.max(1, at + 1); i < clips.length; i++) {
            if (!/^score_/.test(clips[i].cat || '')) continue;
            const s = this.line(this.scoreCats(mo.team, mo.before, mo.after, mo.late), { team: this.teamName(mo.team) });
            if (s) clips[i] = { ...s, seat: clips[i].seat }; else clips.splice(i, 1);
            break;
          }
        }
        // the story told about it (three unanswered, a game again...) is told again, the right way round
        if (g && !mo.overtime) {
          this.topics = this.topics.filter((x) => !GOAL_STORY.has(x.key));
          const stakes = this.stakes(mo); g.stakes = stakes;
          this.scoreDue = this.scoreLineFor(mo.after);
          this.goalStory(mo, { team: this.teamName(mo.team) }, stakes);
        }
        this.log(`The scoreboard gave that goal to ${this.teamName(mo.team)}: the score is ${mo.after.join('-')}.`);
        break;
      }
      case 'score_fixed': this.log(`The score was off: the scoreboard says ${mo.score.join('-')}.`); break;
      case 'replay_start': {
        this.replayAt = this.now();
        // the replay is on, and the goal call is nearly done: what the goal means ("Gentle
        // Mates strike first!") waits for the restart, so the analysis goes with the pictures
        const cur = this.speaker.current, g = this.goalCtx;
        // (not the big ones - "Orange jump in front!" belongs with the goal)
        if (cur && g && cur.utt.kind === 'goal' && g.context && g.context.mood !== 'hype' && cur.clip === cur.utt.clips[0] && cur.clipEnd - Date.now() < 2500 && !g.overtime) {
          cur.utt.trim = true; g.contextMoved = true;
        }
        this.onReplay();
        break;
      }
      case 'replay_will_end': this.topics = this.topics.filter((t) => !t.key.startsWith('replay')); break;
      case 'clock_mark': this.onClock(mo.mark); break;
      case 'zero': {
        if (M.scoreDiff() > 1) break;
        // the ball usually lands within a second or two: it can't wait for a line to end
        // (the pack's zero lines run 4.7 s or more: "Last chance!" until a short one is recorded)
        this.call('zero', 85, () => [this.line(['zero_g'], {}, { maxMs: 2600 })
          || (this.lib.sinceCat('t5_g') > 3000 || chance(0.5) ? this.line(['t5_g'], {}, { filter: (c) => /last chance/i.test(c.text), allowRepeat: true }) : null)
          || this.line(['zero_g'], {}, { fallbackMs: 6000 })], { within: 700, decisive: true });
        break;
      }
      case 'ot_mark': {
        const cat = mo.mark === 60 ? 'ot_1min' : mo.mark === 120 ? 'ot_2min' : 'ot_long';
        this.call('ot_mark', 34, () => [this.line([cat, 'ot_long'], {}, { maxMs: this.maxMs(3000) })], { within: 5000 });
        break;
      }
      case 'match_end': this.onEnd(mo); break;
      case 'podium': {
        // after the game: a word on the winners, where the series stands, and goodbye - only
        // once the series is over (or if it's not known to be one). Picked now: in RL Career
        // Hub the next match is created seconds later, and this is said over its empty lobby.
        const color = this.endColor; this.endColor = null;
        const sr = this.seriesWrap();
        // 2.6: the wrap-up: the story of the match, the player of the match, and the two
        // casters' verdict on it (the better team, or a coin flip?), then the series
        const story = this.endInfo ? this.wrapStory(this.endInfo) : null;
        // (one goal in it, overtime, or a see-saw: a coin flip; anything else, a deserved win)
        const close = this.endInfo && (this.endInfo.close || (story && story.cat === 'wrap_seesaw'));
        const verdict = this.endInfo && chance(0.7) ? this.exchange(close ? 'x_wrap_close' : 'x_wrap_deserved', { maxMs: 11000, comeBack: 0.4 }) : null;
        this.endInfo = null;
        const clips = [story, color && this.line(color), ...(verdict || []), ...(sr ? sr.clips : [])];
        if (!sr || sr.over !== false) clips.push(this.line(['signoff']));
        this.call('signoff', 60, () => clips, { within: 12000, gap: 400 });
        break;
      }
      case 'destroyed':
        this.topics = [];
        // left mid-game: stop. After the result (RL Career Hub closes the match right after
        // the podium): the result and the wrap-up are still said
        if (!mo.ended) { this.queue = []; this.speaker.stopAll(); } else this.queue = this.queue.filter((c) => c.kind === 'end' || c.kind === 'signoff');
        break;
      default: break;
    }
  }

  // the longest line worth starting now: short with the ball near a goal, long when it's calm
  maxMs(cap = 7000) {
    const d = this.model.danger();
    const w = d >= 0.8 ? 1500 : d >= 0.62 ? 2500 : d >= 0.45 ? 3900 : 6500;
    return Math.min(cap, w);
  }

  onTouch(t) {
    const N = { name: this.name(t.name) };
    const ev = { kind: t.kinds.includes('turnover') ? 'turnover' : 'touch', ...t, gain: this.model.m.run && this.model.m.run.name === t.name && this.model.m.run.a0 !== undefined ? t.a - this.model.m.run.a0 : 0 };
    if (!this.model.isClose() && !chance(0.4)) return;
    // (a ceiling touch is worth a word; an ordinary aerial isn't)
    if (t.kinds.includes('ceiling') && this.duo) {
      const n = this.model.m.goals.length, at = this.now();
      this.moment('x_skill', () => this.noShotSince(at) && this.model.m.goals.length === n, { p: 0.5, forMs: 8000 });
    }
    if (t.kinds.includes('ceiling')) return this.call('ceiling', 38, () => [this.line(this.voice('r_skill', ['pbp_ceiling_g'], 0.3), {}, { maxMs: 2000, ev })], { within: 500 });
    if (t.kinds.includes('aerial') && t.zone !== 'def' && this.since('aerial') > 9000) {
      return this.call('aerial', 35, () => [this.line(chance(0.6) ? [['aerial', N], 'pbp_aerial_g'] : ['pbp_aerial_g', ['aerial', N]], {}, { maxMs: this.maxMs(2000), ev })], { within: 550 });
    }
    if (t.kinds.includes('wall') && this.since('wall') > 10000 && t.zone !== 'def') {
      return this.call('wall', 31, () => [this.line(chance(0.5) ? [['pbp_wall', N], 'pbp_wall_g'] : ['pbp_wall_g', ['pbp_wall', N]], {}, { maxMs: 2400, ev })], { within: 550 });
    }
    if (t.speed >= 3400 && t.zone === 'att' && this.since('bighit') > 20000) {
      return this.call('bighit', 39, () => [this.line([['bighit_attack', N]], {}, { maxMs: 2600, ev })], { within: 450 });
    }
    if (t.kinds.includes('turnover') && this.since('turnover') > 9000 && chance(0.5)) {
      // winning it back in your own third is good defending
      const cats = t.zone === 'def' ? ['pbp_defend_g', 'pbp_turnover_g'] : ['pbp_turnover_g'];
      return this.call('turnover', 34, () => [this.line(this.voice('r_turnover', cats, 0.4), {}, { maxMs: 1900, ev })], { within: 500 });
    }
  }

  // a long spell of pressure, and no goal: the defense got through it
  onPressureEnd(mo) {
    const m = this.model.m, now = this.now();
    const def = 1 - mo.team;
    const since = m.pressure.since || now;
    const saves = this.saves.filter((x) => x.team === def && x.at >= since).length;
    if (now - since < 12000 || !saves || m.goals.some((g) => g.at >= since) || this.routState()) return;
    const nGoals = m.goals.length;
    const valid = () => this.model.m.goals.length === nGoals;
    this.topic('survived', 27, () => [chance(0.6) ? this.line(['survived', ['momentum_team', { team: this.teamName(def) }]], {}, { filter: (c) => c.cat !== 'momentum_team' || MT.weathered.test(c.text) })
      : this.line([['momentum_team', { team: this.teamName(mo.team) }], 'survived'], {}, { filter: (c) => c.cat !== 'momentum_team' || MT.due.test(c.text) })], { forMs: 15000, valid });
  }

  onShot(s) {
    this.shots.push({ team: s.team, at: this.now() });
    // 2.6.2: who shot, for a save right behind it ("Shot on target from Zen, but it's saved.")
    this.lastShotMo = { name: s.name, team: s.team, at: this.now() };
    // keep the air clear until the ball should be there, so a goal call starts right away
    // (the game only says where the ball is when it's touched, and two shots in three are
    // saved, so the goal itself can't be called before it goes in)
    const eta = s.eta !== null && s.eta !== undefined ? Math.min(2500, s.eta) : 1500;
    this.shotHold = this.now() + eta + 400;
    { const cur = this.speaker.current; if (cur && cur.utt.prio < 60 && cur.utt.kind !== 'drift') cur.utt.trim = true; } // (a drift is said whole: it's a blowout)
    // most shots are saved or scored within a second: a short call, and only if there's time
    if (s.eta !== null && s.eta < 650) return;
    if (!this.model.isClose() && !chance(0.3)) return;
    // (2.6.2: the game usually reports a shot together with its save: the save is already in,
    // so the call is the two together, made by the save)
    const ps = this.model.m.pendingSave;
    if (ps && ps.team !== s.team && this.now() - ps.at < 400) return;
    const room = s.eta ? Math.max(1100, s.eta + 300) : 1800;
    const N = { name: this.name(s.name) };
    // (and a beat's wait, in case the save is right behind it)
    this.call('shot', 60, () => [this.line(this.voice('r_shot', chance(0.6) ? [['shot', N], 'shot_g'] : ['shot_g', ['shot', N]], 0.4), {}, { maxMs: Math.min(2300, room), ev: { kind: 'shot', ...s } })], { within: 300, hold: 350 });
  }

  // How much the moment matters: 'high' late in a close game and in overtime, 'low' early on
  // or in a blowout, 'mid' otherwise. It decides how big the call is: an early routine save
  // gets "The defense is holding firm", not "an absolute miracle".
  stakesNow() {
    const m = this.model.m, d = this.model.scoreDiff();
    if (m.overtime) return 'high';
    if (d >= 3) return 'low';
    const left = m.time === null || m.time === undefined ? 150 : m.time;
    if (left <= 60 && d <= 1) return 'high';
    if (left <= 120 && d === 0) return 'high';
    if (left > 180) return 'low';
    return 'mid';
  }

  // a routine save, said calmly
  routineSave(N, maxMs, ev) {
    const lines = [
      () => this.line([['save_late', N], 'pbp_defend_g'], {}, { maxMs, filter: (c) => !NOT_A_SAVE.has(c.text), ev }),
      () => this.line(['filler_g_color', 'filler_color'], {}, { maxMs: Math.max(maxMs, 3400), filter: (c) => DEFENCE_HOLDS.test(c.text), ev }),
    ];
    if (chance(0.5)) lines.reverse();
    return lines[0]() || lines[1]() || this.line(['save_g_short'], {}, { maxMs, ev });
  }

  onSave(s) {
    const M = this.model;
    this.saves.push({ team: s.team, at: this.now() });
    const N = { name: this.name(s.name) };
    const close = M.isClose();
    if (!close && !s.big) return; // a blowout: only the ones off the line
    const stakes = this.stakesNow();
    const measured = (c) => !OVER_THE_TOP.test(c.text); // no "impossible save" unless it matters
    const ev = { kind: 'save', ...s };
    let make;
    const big = s.onLine ? 'r_save_line' : 'r_save_big';
    // 2.6.2: the shot that was saved, if it was reported a moment ago and not called yet: the
    // two in one line ("Shot from Blue, but it doesn't make its way in.")
    const sh = this.lastShotMo && this.lastShotMo.team !== s.team && this.now() - this.lastShotMo.at < 700 ? this.lastShotMo : null;
    const shotQueued = sh && this.queue.some((c) => c.kind === 'shot');
    const shotSaid = sh && this.since('shot') < 1200;
    if (sh && shotQueued) this.queue = this.queue.filter((c) => c.kind !== 'shot');
    const both = sh && !shotSaid ? (s.big
      ? () => this.line(['shotsave_big'], {}, { maxMs: 4200, ev })
      : () => this.line(chance(0.5) ? [['shotsave_name', { name: this.name(sh.name) }], ['shotsave_team', { team: this.teamName(sh.team) }], 'shotsave'] : ['shotsave', ['shotsave_team', { team: this.teamName(sh.team) }], ['shotsave_name', { name: this.name(sh.name) }]], {}, { maxMs: 4200, ev })) : null;
    if (s.big && stakes === 'high') make = () => [this.line(this.voice(big, [['epicsave', N], 'epicsave_generic', ['save', N], 'save_g_short'], 0.4), {}, { maxMs: 4600, fallbackMs: 6000, ev })];
    else if (s.big) make = () => [this.line(this.voice(big, [['save', N], 'save_generic', 'save_g_short']), {}, { maxMs: Math.max(2200, this.maxMs(3300)), fallbackMs: 5500, filter: measured, ev })];
    else if (stakes === 'low') make = () => [chance(0.4) && this.line(['r_save'], {}, { maxMs: Math.max(2000, this.maxMs(3000)), ev }) || this.routineSave(N, Math.max(2000, this.maxMs(3000)), ev)];
    else if (s.again && chance(0.6)) make = () => [this.line(this.voice('r_save_again', ['save_again', ['save', N], 'save_g_short']), {}, { maxMs: this.maxMs(3300), fallbackMs: 5500, filter: stakes === 'high' ? null : measured, ev })];
    else make = () => [this.line(this.voice('r_save', chance(0.55) ? [['save', N], 'save_generic', 'save_g_short'] : ['save_generic', 'save_g_short', ['save', N]], 0.35), {}, { maxMs: Math.max(2200, this.maxMs(3300)), fallbackMs: 5500, filter: stakes === 'high' ? null : measured, ev })];
    // 2.6.2: cutting into a line, a line that takes over from it; the shot and the save
    // together, in one; otherwise the call as before
    const plain = make;
    make = () => {
      const sp = this.cutting && this.splice('save', { big: !!s.big, filter: stakes === 'high' ? null : measured, ev });
      if (sp) return [sp];
      const two = both && !this.cutting && both();
      return two ? [two] : plain();
    };
    // a save waits for the line being said to end, unless config.json says cutIn: saves (then
    // it breaks in at the next pause between words), or (2.6.2) an interruption line can take over
    this.call('save', s.big ? 80 : 75, make, { within: 1800, decisive: this.config.cutIn === 'saves' });
    // 2.6: a save that mattered: in the next lull, was it the keeper, or a shot that should have gone in?
    if (s.big && (close || stakes === 'high') && chance(0.4)) this.topic('save_debate', 30, () => this.exchange(chance(0.7) ? 'x_save_credit' : 'x_save_shot', { maxMs: 12000 }) || [], { forMs: 14000, long: true });
    // the crowd lifts for a big save that matters (2.5), not on top of a goal's roar
    if (this.crowd && s.big && (close || stakes === 'high') && this.now() - (this.crowdAt || -1e9) > 6000) {
      this.crowd.play('save', stakes === 'high' ? 1.3 : 1);
      this.crowdAt = this.now();
    }
    const q = this.queue.find((c) => c.kind === 'save'); if (q) q.saver = s.name;
    if (s.big && stakes !== 'low') this.topic('save_react', 26, () => [this.line(['save_react_g'], {}, { ev })], { forMs: 7000 });
    // a save that matters can turn the game (2.2)
    if (s.big && stakes === 'high') {
      const nGoals = M.m.goals.length;
      this.topic('save_swing', 29, () => [this.line(['save_swing', 'save_react_g'])], { forMs: 10000, valid: () => this.model.m.goals.length === nGoals });
    }
    if (close && s.name && s.n) {
      const stat = this.saveStat(s.name, s.n);
      if (stat) this.topic('save_stat', 25, () => [this.line(...stat)], { forMs: 12000 });
      if (s.n === 3 || s.n === 5) this.topic('filler_saves', 22, () => [this.line([['filler_saves', N]])], { forMs: 40000 });
    }
  }

  saveStat(name, n) {
    const hub = this.ctx.hub;
    const season = hub && hub.seasonSaves ? hub.seasonSaves(name) : null;
    if (season !== null && season !== undefined && C.SEASON_MARKS.includes(season + n) && season + n >= 10) return [[['season_saves', { season: W.num(season + n) }]]];
    if (n >= 3 && n <= 9) return [[['stat_saves', { saves: W.num(n) }]]];
    return null;
  }

  // A defender taken out with the ball in their end is always worth a call (the play is right
  // there); any other demo only now and then
  onDemo(d) {
    const M = this.model;
    if (!d.live) return; // after a goal: not worth a call
    const close = M.isClose();
    if (!d.inEnd && !chance(close ? 0.2 : 0.1)) return;
    const att = { name: this.name(d.att) }, vic = { name: this.name(d.vic) };
    const n = d.att ? M.stat(d.att, 'demos') : 0;
    const prio = d.inEnd ? 52 : close ? 45 : 30;
    this.call('demo', prio, () => {
      const first = this.line(this.voice('r_demo', chance(0.35) ? [['demo_victim', vic], ['demo', att], 'demo_generic', 'demo_g_short'] : [['demo', att], ['demo_victim', vic], 'demo_generic', 'demo_g_short'], 0.35), {}, { maxMs: this.maxMs(2600), fallbackMs: 4800, ev: { kind: 'demo', ...d } });
      return [first];
    }, { within: 1600 });
    if (d.inEnd || d.defender) { const n = M.m.goals.length; this.moment('x_demo', () => this.model.m.goals.length === n, { p: 0.45, forMs: 10000 }); }
    if (d.down >= 1 && M.m.teamSize >= 2 && close && chance(0.5)) this.call('numbers', 33, () => [this.line(['demo_numbers_g'], {}, { maxMs: 2600 })], { within: 2500, gap: 200 });
    // (not "That's five demos tonight" on its own: after "ivn gets demolished" it sounds like ivn's)
    if (n >= 2 && n <= 5) this.topic('stat_demos' + n, 23, () => [this.line([['filler_demos', att]])], { forMs: 20000 });
  }

  // ------------------------------------------------------------------ goals
  scoreCats(team, before, after, late) {
    const other = 1 - team;
    if (after[0] + after[1] === 1) return ['score_first'];
    if (after[team] > after[other]) {
      if (before[team] === before[other]) return late ? ['score_late_lead', 'score_take_lead'] : ['score_take_lead'];
      return ['score_extend'];
    }
    if (after[team] === after[other]) return late ? ['score_late_tie', 'score_equalize'] : ['score_equalize'];
    return ['score_pull_back'];
  }
  scoreText(s) { return W.scoreWords(Math.max(s[0], s[1]), Math.min(s[0], s[1])); }
  scoreLineFor(after) {
    if (after[0] + after[1] <= 1) return null;
    if (after[0] === after[1]) return ['score_tie', { a: W.num(after[0]) }];
    return ['score_now', { score: this.scoreText(after) }];
  }
  // a goal for a team already 3 up (or 2 up in the last minute) is 'rout': called, not
  // celebrated; one that leaves a team 3 down (or 2 down in the last minute) is 'consolation'
  stakes(g) {
    if (g.overtime) return 'normal';
    const lb = g.before[g.team] - g.before[1 - g.team], la = g.after[g.team] - g.after[1 - g.team];
    const left = this.model.m.time === null || this.model.m.time === undefined ? 300 : this.model.m.time;
    if (lb >= 3 || (lb >= 2 && left <= 60)) return 'rout';
    if (la <= -3 || (la <= -2 && left <= 60)) return 'consolation';
    return 'normal';
  }

  decisive(g) {
    if (g.overtime) return true;
    const lb = g.before[g.team] - g.before[1 - g.team], la = g.after[g.team] - g.after[1 - g.team];
    if (lb === 0 && la > 0) return true; // takes the lead
    const left = this.model.m.time;
    return left !== null && left <= 60 && lb < 0 && la >= -1; // under a minute left: back within one, or level
  }

  // 2.5: how big the crowd goes for a goal: small in a blowout, bigger when it changes the
  // game, huge late in a close one and in overtime
  crowdFor(g) {
    const st = this.stakes(g);
    if (st === 'rout' || st === 'consolation') return 'goal-small';
    if (g.overtime) return 'goal-huge';
    const left = this.model.m.time === null || this.model.m.time === undefined || this.model.m.countsUp ? null : this.model.m.time;
    const la = g.after[g.team] - g.after[1 - g.team];
    const late = left !== null && left <= 60;
    if (this.decisive(g) && late) return 'goal-huge'; // late: takes the lead, or back within one
    if (la === 0 && left !== null && left <= 90) return 'goal-huge'; // late equaliser
    if (this.decisive(g) || la === 0) return 'goal-big';
    return left !== null && left <= 120 && Math.abs(la) <= 2 ? 'goal-big' : 'goal-small';
  }

  onGoal(g) {
    const M = this.model;
    if (this.crowd) { const k = this.crowdFor(g); g.crowd = k; this.crowd.play(k); this.crowdAt = this.now(); }
    this.queue = [];
    this.topics = this.topics.filter((t) => !/^(save|close|stat_demos)/.test(t.key));
    const scorer = this.name(g.scorer);
    const T = { team: this.teamName(g.team) };
    const stakes = this.stakes(g);
    g.stakes = stakes;
    this.goalCtx = { ...g, scorerSpoken: scorer, assistSpoken: this.name(g.assister), analysed: false };
    const sl = this.scoreLineFor(g.after);
    const far = g.dist !== null && g.dist !== undefined && g.dist >= 3000;
    const G = { filter: (c) => far || !FROM_DISTANCE.test(c.text), ev: Object.assign(g, { kind: 'goal' }) }; // "lets it fly" only from distance
    const make = () => {
      // 2.6.2: cutting into a line: one that takes over from it ("Oh, hold on, they've scored!"),
      // then the score line says whose (not for a goal in a blowout: that's called, not celebrated)
      const sp = this.cutting && stakes === 'normal' && this.splice('goal', G);
      if (sp) return g.overtime ? [sp] : [sp, this.line(this.scoreCats(g.team, g.before, g.after, g.late), T)];
      if (g.overtime) return [this.line([['goal_ot', { name: scorer }], 'goal_ot_generic', 'goal_g_short', ['goal', { name: scorer }], 'goal_generic'], {}, G)];
      if (g.own) return [this.line(['goal_own_g', 'goal_g_short', 'goal_generic'], {}, G), this.line(this.scoreCats(g.team, g.before, g.after, g.late), T)];
      if (stakes === 'rout') {
        // the casters' minds were elsewhere: "Oh, and that's another one." (2.2)
        const flat = (this.driftAt && this.now() - this.driftAt < 30000) || (this.routState() && this.routState().deep && chance(0.4));
        const cats = [['goal_rout', { name: scorer }], 'goal_rout_generic', 'goal_g_short', 'goal_generic'];
        return [this.line(flat ? ['goal_rout_flat', ...cats] : cats, {}, G), this.line([['score_rout', T], ['score_extend', T]])];
      }
      if (stakes === 'consolation') return [this.line([['goal_consolation', { name: scorer }], 'goal_consolation_generic', 'goal_g_short', 'goal_generic'], {}, G), this.line([['score_consolation', T]])];
      // (2.6.2: now and then the call is the caster's reaction, "Oh my days! What a goal!", the
      // score line after it says whose; a soft one into an open net is "Side-footed in.")
      const react = g.speed < 1800 && chance(0.5) ? 'r_goal_calm' : 'r_goal';
      return [this.line(this.voice(react, [['goal', { name: scorer }], 'goal_generic', 'goal_g_short'], 0.35), {}, G), this.line(this.scoreCats(g.team, g.before, g.after, g.late), T)];
    };
    // game-deciding (takes the lead, overtime, or late and back within one): it cuts in, at the
    // next pause between words; any other goal waits for the line being said to end
    const decisive = this.decisive(g);
    g.decisive = decisive; this.goalCtx.decisive = decisive;
    // (2.1.2: and any goal follows a lead-in call - the shot, the touch, off the bar - the same way)
    const ctx = this.goalCtx;
    const made = () => { const clips = make(); ctx.context = clips[1] || null; return clips; };
    this.call('goal', 100, made, { within: decisive ? 1500 : 9000, decisive, cutsLeadIn: true, protect: true });
    this.shotHold = 0;
    if (g.overtime) return;
    this.scoreDue = sl; // said at the restart
    this.goalStory(g, T, stakes);
  }

  // the story of the game after a goal, for the lulls that follow
  goalStory(g, T, stakes) {
    const M = this.model;
    // 2.6.2: the goal answers what the casters just said: "What did we say? Next goal." / "Of
    // course. Soon as we say it's quiet." / "Well. So much for calling it."
    const lt = this.lastTake, since = lt ? this.now() - lt.at : Infinity;
    const cb = !lt ? null : lt.take === 'x_next' && since < 90000 && stakes === 'normal' ? 'x_called'
      : lt.take === 'x_quiet' && since < 45000 ? 'x_jinx'
        : lt.take === 'x_rout' && since < 120000 && lt.lead >= 0 && g.team !== lt.lead ? 'x_jinx_rout' : null;
    if (cb) {
      this.lastTake = null;
      // (said in the break after the goal, not once play is back on)
      const n = M.m.goals.length;
      this.topic('x_callback', 36, () => this.exchange(cb, { disagree: 0, comeBack: 0, agreeBack: 0, maxMs: 7000 }) || [], { forMs: 20000, long: true, valid: () => this.model.m.phase !== 'live' && this.model.m.goals.length === n });
    } else if (lt && since > 120000) this.lastTake = null;
    const goals = M.m.goals;
    const run = (() => { let n = 0; for (let i = goals.length - 1; i >= 0 && goals[i].team === g.team; i--) n++; return n; })();
    const diffBefore = g.before[1 - g.team] - g.before[g.team];
    if (stakes === 'normal' && diffBefore >= 1 && g.after[g.team] >= g.after[1 - g.team] && goals.length >= 3 && M.m.goals.slice(0, -1).some((x, i, a) => { const sc = [0, 0]; for (const y of a.slice(0, i + 1)) sc[y.team]++; return sc[1 - g.team] - sc[g.team] >= 2; }))
      this.topic('comeback', 34, () => [this.line(['comeback'], T)], { forMs: 15000, valid: () => this.model.m.goals.length === goals.length });
    const nGoals = goals.length;
    const still = () => this.model.m.goals.length === nGoals; // nobody has scored since
    if (run >= 3 && run <= 6) this.topic('unanswered', 30, () => [this.line([['unanswered', { run: W.num(run) }], ['momentum_run', T]])], { forMs: 25000, valid: still });
    else if (run === 2 && goals.length >= 3) {
      // (2.2: and the line about the game turning, or the team on top)
      this.topic('momentum', 28, () => [this.line(rand([[['momentum_run', T]], ['momentum_shift'], [['momentum_team', T]]]), {}, {
        filter: (c) => (c.cat !== 'momentum_team' || MT.onTop.test(c.text)) && (!/back foot/.test(c.text) || diffBefore >= 1),
      })], { forMs: 25000, valid: still });
    }
    if (stakes === 'normal' || stakes === 'late') {
      const prev = goals[goals.length - 2];
      // they answer straight back (2.2)
      if (prev && prev.team !== g.team && g.at - prev.at < 45000) this.topic('response', 37, () => [this.line(['response', ['response_team', T]])], { forMs: 12000, valid: still });
      // back level
      if (g.after[0] === g.after[1]) this.topic('back_level', 30, () => [this.line(['back_level'])], { forMs: 40000, valid: still });
      // from two down to one down: a game again
      else if (diffBefore >= 2 && g.after[1 - g.team] - g.after[g.team] === 1) this.topic('comeback_on', 35, () => [this.line(['comeback_on', ['momentum_team', T]], {}, { filter: (c) => c.cat !== 'momentum_team' || MT.backIn.test(c.text) })], { forMs: 20000, valid: still });
      // the team that conceded is behind: how will they respond?
      const ct = 1 - g.team, down = g.after[g.team] - g.after[ct];
      const timeLeft = M.m.time === null || M.m.time === undefined || M.m.countsUp ? 300 : M.m.time;
      if (down >= 1 && down <= 2 && timeLeft > 60) {
        const C2 = { team: this.teamName(ct) };
        this.topic('bounce_back', 25, () => [this.line(chance(0.5) ? ['bounce_back', ['momentum_team', C2]] : [['momentum_team', C2], 'bounce_back'], {}, { filter: (c) => c.cat !== 'momentum_team' || MT.respond.test(c.text) })], { forMs: 40000, valid: still });
      }
    }
    const lead = g.after[g.team] - g.after[1 - g.team];
    const left = M.m.time === null || M.m.time === undefined ? 300 : M.m.time;
    // one win from the series, and this game is out of reach: say the series is all but done
    if (this.clinching(g.team) && (lead >= 3 || (lead >= 2 && left <= 90)) && !this.clinchSaid) {
      this.topic('series_close', 34, () => { this.clinchSaid = true; return [this.line([['series_clinch', T], 'series_matchpoint'], {}, { filter: (c) => c.cat !== 'series_matchpoint' || /move on|series is over/i.test(c.text) })]; },
        { forMs: 60000, valid: () => { const sc = this.model.m.score; return sc[g.team] - sc[1 - g.team] >= 2; } });
    }
    // two down late, or three down with time left: they need something now
    const behind = 1 - g.team;
    if (stakes !== 'consolation' && ((lead === 2 && left <= 180 && left > 45) || (lead === 3 && left > 60))) {
      this.topic('need_something', 29, () => [this.line([['need_something', { team: this.teamName(behind) }], ['filler_trailing', { team: this.teamName(behind) }]])],
        { forMs: 45000, valid: () => { const sc = this.model.m.score; return sc[g.team] - sc[behind] >= 2; } });
    }
    if (lead >= 2 && stakes !== 'rout') this.topic('leading', 20, () => [this.line([['filler_leading', T]])], { forMs: 60000, valid: () => { const sc = this.model.m.score; return sc[g.team] - sc[1 - g.team] >= 2; } });
  }

  onReplay() {
    const g = this.goalCtx;
    if (!g || g.analysed || this.now() - g.at > 20000) return;
    g.analysed = true;
    const N = { name: g.scorerSpoken };
    const big = g.stakes === 'normal';
    const cats = [];
    if (g.hattrick && big) cats.push(['an_hattrick', N]);
    for (const t of ['bicycle', 'turtle', 'backwards', 'aerial', 'long']) if (g.types.has(t) && (big || !['bicycle', 'turtle'].includes(t))) cats.push([`an_${t}`, N]);
    const build = { counter: 'goal_counter_g', pressure: 'goal_pressure_g', solo: 'goal_solo_g', team: 'goal_team_g' }[g.buildup];
    if (build && chance(0.45)) cats.push(build);
    if (g.speed >= 2900 && chance(0.5)) cats.push(['an_speed', { speed: W.speedWords(g.speed, this.config.units) }]);
    if (g.assistSpoken && chance(0.55)) cats.push(['an_assist', { name: g.assistSpoken }]);
    cats.push(['an_named', N], 'an_generic');
    // (2.1.2: it came a bit late - after the goal call and the score it often landed as the
    // replay ended. It starts with less of a pause, the "here it is again" opener only when
    // there's time for it, and a shorter line the later it starts. A replay runs about 7 s.)
    // 2.6: now and then, over the replay, the two casters argue about whose goal it was: a
    // finish too good to stop, or a defense that wasn't there
    const debate = big && !g.own && chance(0.35) && this.canDebate()
      ? (g.types.size || g.speed >= 2900 || g.buildup === 'solo' ? (chance(0.75) ? 'x_goal_credit' : 'x_goal_blame')
        : g.buildup === 'counter' ? (chance(0.75) ? 'x_goal_blame' : 'x_goal_credit') : rand(['x_goal_credit', 'x_goal_blame']))
      : null;
    // 2.6: or one of them breaks the move down: where it started, how it got there, and what
    // made it (a demo, nobody back, no boost at the back - spectating)
    const bd = !debate && big ? this.breakdownClips(g) : null;
    const make = () => {
      const intoReplay = this.replayAt && this.model.m.goalReplay ? this.now() - this.replayAt : null;
      const left = intoReplay === null ? 6500 : 8000 - intoReplay;
      if (debate) { const x = this.exchange(debate, { maxMs: Math.max(9000, left + 4000) }); if (x) return x; }
      if (bd) { const x = bd(Math.max(9000, left + 4000)); if (x) return x; }
      const opener = intoReplay !== null && intoReplay < 1500 && chance(0.3) ? this.line(['an_replay_g'], {}, { maxMs: 2000 }) : null;
      const maxMs = Math.max(4500, Math.min(7000, left - (opener ? opener.ms || 1500 : 0)));
      return [opener, this.line(cats, {}, { maxMs, fallbackMs: 8000, ev: { kind: 'goal', ...g } })];
    };
    this.call('replay', 40, make, { within: 7000, gap: 100 });
    const stat = big || g.stakes === 'rout' ? this.goalStat(g) : null; // a blowout's story is its numbers
    if (stat) this.topic('replay_stat', 33, () => [this.line(...stat)], { forMs: 15000 });
  }

  // the replay broken down, from the move the model kept (model.breakdown): up to three lines,
  // each only when it's true; at least two things worth saying, or not at all
  breakdownClips(g) {
    const b = g.bd;
    if (!b) return null;
    const insight = b.demo ? 'bd_demo' : b.nobody ? 'bd_nobody' : b.empty ? 'bd_empty' : null;
    const N = (n) => ({ name: this.name(n) });
    const origin = b.origin === 'kickoff' ? ['bd_kickoff']
      : b.origin === 'save' && b.originName ? [['bd_save', N(b.originName)]]
        : b.origin === 'def' && b.originName ? [['bd_def', N(b.originName)]]
          : b.origin === 'press' ? ['bd_press'] : b.origin === 'mid' ? ['bd_mid'] : null;
    const middle = b.solo && g.scorer ? [['bd_solo', N(g.scorer)]]
      : b.passes >= 2 && b.passes <= 6 ? [['bd_passes', { a: W.num(b.passes) }]]
        : b.origin !== 'kickoff' && b.ms < 6000 && (b.origin === 'def' || b.origin === 'save') ? ['bd_quick']
          : b.passes === 1 ? ['bd_one_pass']
          : b.ms > 9000 && b.touches >= 5 ? ['bd_patient'] : null;
    const worth = (origin && origin[0] !== 'bd_mid' ? 1 : 0) + (middle ? 1 : 0) + (insight ? 2 : 0);
    // more often when there's something only a careful look shows
    if (worth < 2 || !chance(insight ? 0.8 : 0.55)) return null;
    return (maxMs) => {
      const out = [];
      let ms = 0;
      for (const cats of [origin, middle, insight && [insight]]) {
        if (!cats) continue;
        const c = this.line(cats, {}, { maxMs: 5200 });
        if (!c) continue;
        if (ms + (c.ms || 2500) > maxMs && out.length) break;
        out.push(c); ms += c.ms || 2500;
      }
      return out.length >= 2 ? out : null;
    };
  }

  goalStat(g) {
    const hub = this.ctx.hub;
    const season = hub && g.scorer && hub.seasonGoals ? hub.seasonGoals(g.scorer) : null;
    if (season !== null && season !== undefined) {
      const total = season + g.goals;
      if (C.SEASON_MARKS.includes(total)) return [[['season_goals', { season: W.num(total) }]]];
      if (total >= 5 && hub.topScorer && hub.topScorer(g.scorer, g.goals) && chance(0.5)) return [['season_top_scorer']];
    }
    if (g.goals >= 2 && g.goals <= 6 && !g.hattrick) return [[['stat_goals', { goals: W.num(g.goals) }]]];
    if (g.assister && g.assists >= 2 && g.assists <= 5) return [[['stat_assists', { assists: W.num(g.assists) }]]];
    return null;
  }

  // ------------------------------------------------------------------ the clock
  onClock(mark) {
    const M = this.model;
    const s = M.m.score, diff = M.scoreDiff();
    const lead = M.leader();
    let cats = null, prio = 50;
    if (mark === 120) cats = diff === 0 ? ['t120_tie', 't120_g'] : diff === 1 ? [['t120_close', { team: this.teamName(lead) }], 't120_g'] : ['t120_g'];
    else if (mark === 60) cats = diff === 0 ? (s[0] === 0 ? ['t60_nil'] : [['t60_tie', { a: W.num(s[0]) }]]) : diff === 1 ? [['t60_close', { team: this.teamName(lead) }]] : [['t60_big', { team: this.teamName(lead) }]];
    else if (mark === 30 && diff <= 1) cats = diff === 0 ? [['t30_tie', { a: W.num(s[0]) }]] : [['t30_close', { team: this.teamName(lead) }]];
    else if (mark === 10 && diff <= 1) { prio = 56; cats = diff === 0 ? [['t10_tie', { a: W.num(s[0]) }]] : [['t10_close', { team: this.teamName(1 - lead) }]]; }
    else if (mark === 5 && diff <= 1) { prio = 58; cats = ['t5_g']; }
    if (!cats) return;
    if (mark === 120 && diff >= 2) return; // nothing to say about two minutes left in a blowout
    this.call('clock', prio, () => [this.line(cats, {}, { maxMs: mark <= 10 ? 2000 : 4200, fallbackMs: mark <= 10 ? 3200 : 5600 })], { within: mark <= 10 ? 900 : 2500 });
    if ((mark === 120 || mark === 60) && diff >= 2 && this.clinching(lead) && !this.clinchSaid) {
      const T = { team: this.teamName(lead) };
      this.topic('series_close', 34, () => { this.clinchSaid = true; return [this.line([['series_clinch', T], 'series_matchpoint'], {}, { filter: (c) => c.cat !== 'series_matchpoint' || /move on|series is over/i.test(c.text) })]; }, { forMs: 50000 });
    }
    if (mark === 120 && diff >= 1) {
      const behind = 1 - lead;
      this.topic('need_goal', 27, () => [this.line([['need_goal', { team: this.teamName(behind) }], ['filler_trailing', { team: this.teamName(behind) }]])],
        { forMs: 50000, valid: () => this.model.leader() === 1 - behind });
    }
  }

  restartLine() {
    const M = this.model;
    const s = M.m.score;
    if (M.m.time === 0 && !M.m.overtime) return null;
    // after a goal: what it meant, if the replay pushed it back, else the score
    const g = this.goalCtx;
    if (g && g.contextMoved && g.context) {
      g.contextMoved = false; this.scoreDue = null;
      if (this.lib.unused(g.context, 1)) return g.context;
    }
    if (this.scoreDue) {
      const sl = this.scoreDue; this.scoreDue = null;
      const lead = M.leader();
      const c = lead < 0 ? this.line([['kickoff_tie', { a: W.num(s[0]) }]], {}, { maxMs: 2700 })
        : this.line([['score_now', sl[1]], ['kickoff_lead', { team: this.teamName(lead) }]], {}, { maxMs: 2700 });
      if (c) return c;
    }
    if (s[0] + s[1] > 0 && chance(0.4)) {
      if (s[0] === s[1]) return this.line([['kickoff_tie', { a: W.num(s[0]) }], 'kickoff_ready'], {}, { maxMs: 2600 });
      return this.line([['kickoff_lead', { team: this.teamName(M.leader()) }], 'kickoff_ready'], {}, { maxMs: 2600 });
    }
    return chance(0.6) ? this.line(['kickoff_ready', 'kickoff'], {}, { maxMs: 2600, fallbackMs: 4200 }) : null;
  }

  // ------------------------------------------------------------------ the series
  // ctx.series: { game, bestOf, wins: [blue, orange], after } from the commentary (wins before
  // this game; after the result, wins including it)
  clinching(team) {
    const S = this.ctx.series;
    if (!S || !S.bestOf || S.after) return false;
    return S.wins[team] === Math.ceil(S.bestOf / 2) - 1;
  }
  seriesLines(w) {
    if (w[0] + w[1] === 0) return [];
    if (w[0] === w[1]) return [this.line([['series_level', { a: W.num(w[0]) }], 'series_tied'])];
    const lead = w[0] > w[1] ? 0 : 1;
    return [this.line([['series_lead', { team: this.teamName(lead) }]]), this.line([['series_score', { score: W.scoreWords(w[lead], w[1 - lead]) }]])];
  }
  // after a game of a series: { clips, over } (over: false = more to come, null = not known)
  seriesWrap() {
    const S = this.ctx.series;
    if (!S || !S.after) return null;
    const w = S.wins;
    const need = S.bestOf ? Math.ceil(S.bestOf / 2) : null;
    if (need && Math.max(w[0], w[1]) >= need) {
      const win = w[0] > w[1] ? 0 : 1;
      const score = W.scoreWords(w[win], w[1 - win]);
      return { over: true, clips: [this.line([['series_won', { team: this.teamName(win) }], ['series_score', { score }]])] };
    }
    if (!need && S.game < 2) return null; // one game, or the first of a series we can't tell yet
    return { over: need ? false : null, clips: this.seriesLines(w) };
  }

  // ------------------------------------------------------------------ the end
  onEnd(e) {
    const M = this.model;
    const s = M.m.score;
    const w = e.winner;
    const diff = Math.abs(s[0] - s[1]);
    // the arena at the final whistle (not over the roar for a goal that just ended it)
    if (this.crowd && diff <= 2 && this.now() - (this.crowdAt || 0) > 8000) this.crowd.play('end');
    const players = [...M.m.players.values()].filter((p) => p.team === w).sort((a, b) => b.score - a.score);
    const T = { team: this.teamName(w) };
    const g = this.goalCtx;
    const justCalledOt = M.m.overtime && g && this.now() - g.at < 30000;
    const cats = M.m.overtime ? (justCalledOt ? ['end'] : ['end_ot', 'end']) : diff >= 3 ? ['end_blowout', 'end'] : diff === 1 ? ['end_close', 'end'] : ['end'];
    const color = [['end_mvp', { name: players.length ? this.name(players[0].name) : null }], ['end_winner', T], ['end_loser', { team: this.teamName(1 - w) }]].sort(() => Math.random() - 0.5);
    this.queue = this.queue.filter((c) => c.kind === 'goal');
    this.topics = [];
    if (s[0] === s[1]) { this.endColor = null; return; } // no result to call (a match left early)
    // a goal at the buzzer: its call finishes, but not the lines after it, so the result
    // isn't left waiting behind them (2.1.1: it used to be dropped in about one match in six)
    const cur = this.speaker.current;
    if (cur && cur.utt.kind === 'goal') cur.utt.trim = true;
    this.call('end', 95, () => [this.line(cats, T), this.line([['end_score', { score: this.scoreText(s) }]])], { within: 15000, protect: true, gap: 300, cutsLeadIn: true });
    this.endColor = color;
    this.endInfo = { w, score: s.slice(), ot: !!M.m.overtime, close: diff <= 1 || !!M.m.overtime };
    if (this.ctx.onEnd) this.ctx.onEnd(w);
  }

  // the shape of the match, from its goals: overtime, a late winner, a comeback, a see-saw, a
  // clean sheet, a rout, or in front from start to finish
  wrapStory({ w, score, ot }) {
    const goals = this.model.m.goals || [];
    const run = [0, 0];
    let behind = false, level = false, changes = 0, leader = -1, decider = null;
    for (const g of goals) {
      run[g.team]++;
      const now = run[0] === run[1] ? -1 : run[0] > run[1] ? 0 : 1;
      if (run[1 - w] > run[w]) behind = true;
      if (now === -1) level = true;
      if (now !== -1 && leader !== -1 && now !== leader) changes++;
      if (now !== -1) leader = now;
      // the goal that put the winners in front for good
      if (g.team === w && run[w] === run[1 - w] + 1) decider = g;
    }
    const diff = Math.abs(score[0] - score[1]);
    const cats = [];
    if (ot) cats.push('wrap_ot');
    if (!ot && diff === 1 && decider && decider.late) cats.push('wrap_late');
    if (behind) cats.push('wrap_comeback');
    if (changes >= 2) cats.push('wrap_seesaw');
    if (score[1 - w] === 0 && score[w] >= 2) cats.push('wrap_shutout');
    if (diff >= 3) cats.push('wrap_rout');
    if (!behind && !level && goals.length && goals[0].team === w && !cats.length) cats.push('wrap_wire');
    return cats.length ? this.line(cats) : null;
  }

  // ------------------------------------------------------------------ flow
  tick() {
    if (this.pump()) return;
    if (this.speaker.busy) return;
    const M = this.model;
    const m = M.m;
    const now = this.now();
    this.topics = this.topics.filter((t) => t.until > now);
    if (this.queue.length) return; // something is waiting for its gap
    const idle = now - this.speaker.lastSpokeAt;
    switch (m.phase) {
      case 'live': if (M.live()) this.flowLive(idle); break;
      case 'replay': this.flowBreak(idle, 'replay'); break;
      case 'goal': this.flowBreak(idle, 'goal'); break;
      case 'pre': case 'countdown': this.flowPre(idle); break;
      default: break;
    }
  }

  // ms left on the clock in the last seconds of a close game (nothing long may start), or null
  finalMs() {
    const m = this.model.m;
    if (m.overtime || m.time === null || m.time === undefined || m.time > 4 || m.phase !== 'live' || this.model.scoreDiff() > 1) return null;
    return Math.max(0, m.time * 1000 - (this.now() - m.clockAt));
  }

  // before the first kickoff: the teams and the stories of the intro, if they fit before it
  flowPre(idle) {
    const m = this.model.m;
    if (idle < 700 || !this.ctx.introAt) return;
    let room = 7000;
    if (m.phase === 'countdown') {
      if (m.kickoffs !== 1) return; // the restart after a goal has its own call
      room = 4000 - (this.now() - m.countdownAt) - 300;
    }
    if (room < 1500) return;
    const S = this.ctx.series;
    const later = S && S.game >= 2; // game two on: the series first
    const tp = !later || this.preSaid ? this.takeTopic(room, ['intro_teams', 'form0', 'form1', 'bestof', 'table', 'h2h', 'intro_star', 'intro_color']) : null;
    if (tp) return this.say('topic', 24, tp);
    if (this.preSaid || room < 2500) return;
    this.preSaid = true;
    const c = S && S.game >= 2 ? this.seriesPreLine(Math.min(room, 6500)) : chance(0.5) ? this.line(['filler_early_long'], {}, { maxMs: Math.min(room, 6500) }) : null;
    if (c) this.say('topic', 22, [c]);
  }

  flowLive(idle) {
    const M = this.model, m = M.m, now = this.now();
    if (idle < this.nextGap / this.pace.flow) return;
    if (now < this.shotHold) return; // a shot is on its way: the save or the goal call needs the air
    if (this.finalMs() !== null) return; // the last seconds: the clock calls only
    if (m.kickoff && !m.kickoff.resolved && now - m.kickoff.at < 6000 && idle < 2500) return; // the kickoff result is coming
    // ahead of broadcast pace: let a little air in
    if (this.talkRatio() > this.pace.ratio + 0.12 && idle < 1500) return;
    const d = M.danger();
    // nothing is cut off any more, so in live play no line may run long: a save or a goal
    // would have to wait for it (the long stories are for the breaks)
    // (a pack without the 2.0 lines has few short ones: there the 2.0 limit stays)
    // 2.5: a goal or a big save cuts in over analysis now, so when it's calm the analyst
    // gets the time to say something real
    const calm = d < 0.35;
    const LIVE_MAX = calm ? (this.lib.strict ? 6000 : 7000) : this.lib.strict ? 3800 : 6500;
    const maxMs = Math.min(LIVE_MAX, this.maxMs());
    const microOk = now - this.at.micro >= this.microGap();
    const t = m.lastTouch;
    const close = M.isClose();
    // 1. name who's on the ball, if it's fresh and nobody's been named for a moment
    // (2.1: about one in four of these moments is let go, for a little less "X takes it")
    // (2.5: less often, and mostly where it matters: a routine touch at the back is let go)
    if (t && now - t.at <= 900 && microOk && now - this.at.name >= (close ? 4200 : 8000) && this.pace.flow >= 0.5 && M.danger() < 0.95) {
      if (chance(t.zone === 'def' && d < 0.3 ? 0.65 : 0.4)) this.at.name = now;
      else {
        const clip = this.touchLine(t, Math.min(maxMs, 2500));
        if (clip) { this.at.name = now; return this.say('pbp_touch', 30, [clip]); }
      }
    }
    if (d >= 0.62 && idle < 2200) return; // the ball's near a goal: wait for what happens
    // back from drifting off (2.2): "Anyway, back to the game."
    if (!this.backSaid && now - this.driftAt > 7000 && d < 0.6) {
      this.backSaid = true;
      if (now - this.driftAt < 30000 && chance(0.6)) { const c = this.line(['drift_back'], {}, { maxMs: 2600 }); if (c) return this.say('pbp_flow', 22, [c]); }
    }
    // 2. calm enough for a story or some colour
    if (d < 0.6 && now - this.at.color >= this.pace.colorEvery / this.pace.flow) {
      const clip = this.colourLine(maxMs) || (d < 0.5 && idle > 1500 ? this.colourLine(LIVE_MAX) : null);
      if (clip) { this.at.color = now; return this.say(clip.kind || 'color', 20, d < 0.4 ? this.withAck(clip.clips) : clip.clips); }
    }
    // 3. it's gone quiet for too long: when it's calm, the analyst; otherwise something short
    // and true about the play (2.5: a little later, and not on top of another quick call)
    if (idle >= (close ? 2600 : 4000) / this.pace.flow) {
      if (calm && now - this.at.color >= this.pace.colorEvery * 0.5 / this.pace.flow) {
        const clip = this.colourLine(maxMs);
        if (clip) { this.at.color = now; return this.say(clip.kind || 'color', 20, clip.clips); }
      }
      if (microOk) {
        const clip = this.fillGap(t, Math.min(maxMs, 3000)) || (d < 0.62 ? this.fillGap(t, LIVE_MAX, true) : null);
        if (clip) return this.say('pbp_flow', 25, [clip]);
      }
    }
    // 4. dead air: say something - a repeat or a longer line beats silence
    const quiet = idle >= 4500 / this.pace.flow && d < 0.62; // calm, and it's been quiet a while
    const tooQuiet = idle >= 6500 / this.pace.flow && d < 0.9; // anything but a shot on its way
    if ((quiet || tooQuiet) && this.pace.flow >= 0.5 && !(m.lastShot && now - m.lastShot.at < 1500)) {
      const long = d < 0.45 ? 5500 : LIVE_MAX; // calm: a longer line is fine
      const c = this.colourLine(LIVE_MAX, true) || this.fillGap(t, LIVE_MAX, true) || this.colourLine(long, true)
        || this.colourLine(long, true, true) || this.fillGap(t, long, true, true); // a line a second time beats dead air
      if (c) { this.at.color = now; return this.say('filler', 20, c.clips || [c]); }
    }
  }

  // between plays: after the goal call, and during the replay
  flowBreak(idle, phase) {
    const now = this.now();
    if (idle < (phase === 'replay' ? 700 : 900)) return;
    const g = this.goalCtx;
    if (phase === 'goal') {
      // 2.6.2: the goal answers what the casters just said ("What did we say? Next goal."): that
      // first, while it's fresh (said whole: a back and forth isn't cut for the replay)
      const cb = this.takeTopic(4000, ['x_callback']);
      if (cb) { if (g) g.celebrated = true; return this.say('debate', 24, cb); }
      // before the replay: a reaction, or the story of the game
      if (g && now - g.at < 6000 && g.stakes === 'normal' && !g.celebrated && chance(0.6)) {
        g.celebrated = true;
        const c = this.line(['goal_celebrate_g'], {}, { maxMs: 2600, ev: { kind: 'goal', ...g } });
        if (c) return this.say('celebrate', 26, [c]);
      }
      const tp = this.takeTopic(3500, ['response', 'comeback', 'comeback_on', 'unanswered', 'momentum']);
      if (tp) return this.say(tp.some((c) => c.turn !== undefined) ? 'debate' : 'topic', 24, tp);
      if (g && !g.analysed && now - g.at > 4500) return this.onReplay(); // no replay (skipped): analyse now
      return;
    }
    if (g && g.contextMoved) return; // the air is kept for what the goal meant, at the restart
    const tp = this.takeTopic(4500);
    if (tp) return this.say(tp.some((c) => c.turn !== undefined) ? 'debate' : 'topic', 24, tp);
    if (g && now - g.at < 25000 && !g.colour && chance(0.7)) {
      g.colour = true;
      const r = this.routState();
      const c = this.line(r ? (r.deep ? ['filler_blowout_long', 'drift_muse', 'filler_color'] : ['filler_blowout_long', 'filler_blowout_color', 'filler_color']) : ['filler_color', 'filler_g_color'], {}, { maxMs: r ? 6500 : 4500 });
      if (c) return this.say('color', 20, [c]);
    }
  }

  // the most important story that fits, or null
  takeTopic(maxMs, only) {
    this.topics = this.topics.filter((t) => !t.valid || t.valid());
    const list = this.topics.filter((t) => !only || only.includes(t.key)).sort((a, b) => b.prio - a.prio);
    for (const t of list) {
      let clips;
      try { clips = (t.make() || []).filter(Boolean); } catch (e) { clips = []; }
      if (!clips.length) { this.topics = this.topics.filter((x) => x !== t); continue; }
      const ms = clips.reduce((a, c) => a + (c.ms || 0), 0);
      if (ms > maxMs * (t.long ? 2 : 1.15)) continue; // (long: a back and forth, 2.6)
      this.topics = this.topics.filter((x) => x !== t);
      return clips;
    }
    return null;
  }

  touchLine(t, maxMs) {
    const N = { name: this.name(t.name) };
    const run = this.model.m.run || {};
    const ev = { kind: 'touch', ...t, speed: t.post, age: this.now() - t.at, run: run.name === t.name ? run.count : 1, gain: run.name === t.name && run.a0 !== undefined ? t.a - run.a0 : 0 };
    if (t.run === undefined) t = { ...t, run: ev.run };
    if (t.surface === 'wall' && this.lib.sinceCat('pbp_wall') > 8000) return this.line([['pbp_wall', N], ['pbp_touch', N]], {}, { maxMs, ev });
    if (t.surface === 'air' && t.z > 450 && t.zone !== 'def') return this.line([['aerial', N], ['pbp_touch', N], 'pbp_aerial_g'], {}, { maxMs, ev });
    if (t.run >= 3) return this.line([['pbp_dribble', N], ['pbp_touch', N]], {}, { maxMs, ev });
    const soft = t.post < 1000 && t.z < 300;
    return this.line(!soft || chance(0.85) ? [['pbp_touch', N], soft && 'pbp_touch_g'].filter(Boolean) : ['pbp_touch_g', ['pbp_touch', N]], {}, { maxMs, ev });
  }

  colourLine(maxMs, any = false, allowRepeat = false) {
    const M = this.model, m = M.m;
    const tp = this.takeTopic(maxMs);
    if (tp) return { kind: tp.some((c) => c.turn !== undefined) ? 'debate' : 'topic', clips: tp };
    // 2.6.2: two casters talk to each other in the calm spells (debateLine says when, and how often)
    { const deb = this.debateLine(maxMs); if (deb) return deb; }
    // overtime: its own talk half the time, the rest the same analysis as any close game (2.5:
    // overtime used to be the overtime fillers alone, and they ran out)
    if (m.overtime && chance(0.5)) { const c = this.line(['filler_ot', 'filler_g_color'], {}, { maxMs }); if (c) return { clips: [c] }; }
    // 2.2: a decided game (the casters' minds start to wander) and a quiet start
    const now0 = this.now();
    const rout = this.routState();
    if (rout && chance(rout.deep ? 0.85 : 0.6)) { const r = this.routLine(rout, maxMs); if (r) return r; }
    if (this.earlyQuiet() && now0 - (this.earlyAt || 0) > 25000 && chance(0.6)) {
      this.earlyAt = now0;
      const c = this.line(chance(0.5) ? ['filler_early_color', 'filler_early_pbp'] : ['filler_early_pbp', 'filler_early_color'], {}, { maxMs, fresh: !allowRepeat, allowRepeat });
      if (c) return { clips: [c] };
    }
    // what the stats say about the game so far (2.1.2: more of it, most of all in a blowout,
    // where the result is settled and the numbers are the story)
    const players = [...m.players.values()];
    const diff = M.scoreDiff();
    const opts = [];
    const now = this.now();
    for (const p of players) {
      if (now - (this.statAt.get(p.name) || -1e9) < 45000) continue; // not the same player again so soon
      const N = { name: this.name(p.name) };
      const who = p.name;
      if (p.goals >= 2 || p.saves >= 3 || (p.goals + p.assists >= 2)) opts.push({ who, cats: [['color_player', N]] });
      if (p.saves >= 3) opts.push({ who, cats: [['filler_saves', N]], filter: (c) => diff <= 1 || !/score is so close/i.test(c.text) });
      if (p.goals >= 2) opts.push({ who, cats: [['filler_goals', N]] });
      if (p.demos >= 2) opts.push({ who, cats: [['filler_demos', N]] });
      // the name, then the number: "Vatira has been everywhere in this one. That's three goals on the night."
      const num = p.goals >= 2 && p.goals <= 6 ? ['stat_goals', { goals: W.num(p.goals) }]
        : p.saves >= 3 && p.saves <= 9 ? ['stat_saves', { saves: W.num(p.saves) }]
          : p.assists >= 2 && p.assists <= 5 ? ['stat_assists', { assists: W.num(p.assists) }]
            : p.demos >= 2 && p.demos <= 5 ? ['stat_demos', { demos: W.num(p.demos) }] : null;
      if (num) opts.push({ who, cats: [['color_player', N], ['filler_goals', N]].filter((x) => x[0] === 'color_player' || p.goals >= 2), then: [num] });
    }
    const shots = [0, 1].map((tm) => players.filter((p) => p.team === tm).reduce((a, p) => a + p.shots, 0));
    // "they just need to convert" is for a side that's level or behind, not one up five
    for (const tm of [0, 1]) if (shots[tm] - shots[1 - tm] >= 3 && m.score[tm] <= m.score[1 - tm]) opts.push({ cats: [['filler_shots', { team: this.teamName(tm) }]] });
    // 2.6.2: the caster's own feel for the game ("Proper match, this.")
    if (chance(0.35)) opts.push({ cats: ['r_color'] });
    if (m.lastTouch && chance(0.3)) {
      const tm = m.chain.team >= 0 ? m.chain.team : m.lastTouch.team;
      opts.push({ cats: [['color_team', { team: this.teamName(tm) }]], ev: { kind: 'team', team: tm } });
    }
    // late in a close game: the team in front manages it, the team behind has to go (2.2)
    const left = m.time === null || m.time === undefined || m.countsUp ? 300 : m.time;
    if (!rout && diff >= 1 && diff <= 2 && left <= 90) opts.push({ cats: [chance(0.5) ? 'managing_lead' : 'chasing'] });
    // the team behind has had the last few shots: they're settling in
    const recent = this.shots.filter((x) => now - x.at < 40000);
    for (const tm of [0, 1]) {
      if (recent.filter((x) => x.team === tm).length >= 2 && !recent.some((x) => x.team !== tm) && m.score[tm] <= m.score[1 - tm]) opts.push({ cats: ['settling'] });
    }
    if (opts.length && chance(diff >= 3 ? 0.8 : 0.65)) {
      // a pair is two lines: the second may run on past the live limit, as it's dropped if play heats up
      const o = rand(opts);
      const c = this.line(o.cats, {}, { maxMs, filter: o.filter, ev: o.ev });
      if (c) {
        const clips = [c];
        if (o.then && M.danger() < 0.5) { const n = this.line(o.then, {}, { maxMs: 2600 }); if (n) clips.push(n); }
        if (o.who) this.statAt.set(o.who, now);
        return { clips };
      }
    }
    // (2.5: when there's room, the fuller analysis first, not the one-liners)
    const base = chance(maxMs >= 5000 ? 0.75 : 0.5) ? ['filler_color', 'filler_g_color'] : ['filler_g_color', 'filler_color'];
    // generic colour is the bank's most used: a line from the last three games only when it's that or dead air
    const c = this.line(any ? [...base, 'filler_pbp', 'intro_color'] : base, {}, { maxMs, avoidLastCat: true, allowRepeat, fresh: !allowRepeat });
    return c && { clips: [c] };
  }

  // something short and true about the play right now
  fillGap(t, maxMs, loose = false, allowRepeat = false) {
    const M = this.model, m = M.m;
    if (m.pressure.active && this.since('pressure') > 16000 && this.lib.sinceCat('pbp_pressure_g') > 16000) {
      const c = this.line([['pbp_pressure', { team: this.teamName(m.pressure.team) }], 'pbp_pressure_g'], {}, { maxMs, ev: { kind: 'pressure', team: m.pressure.team } });
      if (c) return c;
    }
    if (t) {
      // (what each flow line says about the ball is checked in truth.js: FLOW_WHEN)
      const ev = { kind: 'flow', ...t, speed: t.post, chain: m.chain.count, fiftyRecent: this.now() - this.fiftyAt < 3000, age: this.now() - t.at };
      const c = this.line(['pbp_flow_g'], {}, { maxMs, fresh: !allowRepeat, ev });
      if (c) return c;
      if (this.now() - t.at < 1200 && chance(0.6)) return this.touchLine(t, maxMs);
    }
    const early = this.earlyQuiet() && this.now() - (this.earlyAt || 0) > 25000 ? ['filler_early_pbp'] : [];
    const r = this.routState() ? ['filler_blowout_pbp'] : [];
    return this.line(loose ? [...early, ...r, 'filler_pbp', 'filler_g_color', 'filler_color'] : [...early, ...r, 'filler_pbp', 'filler_g_color'], {}, { maxMs, avoidLastCat: true, allowRepeat, fresh: !allowRepeat });
  }

  // ------------------------------------------------------------- 2.2: game state
  // decided: 3 up, or 2 up in the last minute and a half. deep: under 2.5 minutes left, or 4 up
  routState() {
    const m = this.model.m, diff = this.model.scoreDiff();
    if (m.overtime || !this.model.live()) return null;
    const left = m.time === null || m.time === undefined || m.countsUp ? 300 : m.time;
    if (diff >= 3 || (diff >= 2 && left <= 90)) return { lead: this.model.leader(), deep: left <= 150 || diff >= 4 };
    return null;
  }
  // the first 100 seconds of play, 0-0, and no shot in the last 15 (by the clock when it counts
  // down from five minutes; some matches count up, so also by time since the first kickoff)
  earlyQuiet() {
    const m = this.model.m;
    if (m.overtime || m.score[0] || m.score[1] || !this.playFrom || this.now() - this.playFrom > 110000) return false;
    if (m.time !== null && m.time !== undefined && !m.countsUp && m.time < 200) return false;
    return !(m.lastShot && this.now() - m.lastShot.at < 15000);
  }
  // the series so far is one-sided: { lead, trail } (blue/orange), or null
  seriesRout() {
    const S = this.ctx.series;
    if (!S || !S.wins) return null;
    const w = S.wins, lead = w[0] > w[1] ? 0 : 1;
    return w[lead] >= 2 && w[lead] - w[1 - lead] >= 2 ? { lead, trail: 1 - lead } : null;
  }

  // A decided game: lines about the blowout, and deep into it, the casters drift off: the
  // standings, the season, the bracket, or nothing much at all
  routLine(rout, maxMs) {
    const now = this.now(), M = this.model;
    const TL = { team: this.teamName(rout.lead) }, TT = { team: this.teamName(1 - rout.lead) };
    const blowout = () => {
      const cats = [['blowout_leader', TL], ['blowout_trailer', TT], 'filler_blowout_color', 'filler_blowout_pbp'];
      const c = this.line(chance(0.4) ? cats : [...cats.slice(2), ...cats.slice(0, 2)], {}, { maxMs, fresh: true });
      return c && { clips: [c] };
    };
    if (!rout.deep || now - this.driftAt < 30000 || M.danger() >= 0.55 || chance(0.25)) return blowout();
    const H = this.ctx.hub;
    const L = rout.lead, Tr = 1 - L;
    const room = 7000; // nothing is riding on it now
    const kinds = ['muse', 'muse'];
    if (H && H.place) kinds.push('table', 'table');
    if (H && H.form) kinds.push('season');
    if (H && H.stage && H.stage !== 'group') kinds.push('bracket');
    if (this.seriesRout()) kinds.push('series');
    const kind = rand(kinds);
    let main = null;
    if (kind === 'table') {
      const place = H.place[L], ifWin = H.placeIfWin ? H.placeIfWin[L] : null;
      const pos = (c) => (/came into this one/.test(c.text) ? c.text.includes(ORD[place]) : /moves them up/.test(c.text) ? ifWin !== null && ifWin < place && c.text.includes(ORD[ifWin]) : true);
      main = this.line(rand([['drift_table'], [['drift_table_pos', { pos: chance(0.5) || ifWin === null ? ORD[place] : ORD[ifWin] }]], [['drift_table_team', TL]], [['drift_table_team', { team: this.teamName(Tr) }]]]), {}, {
        maxMs: room,
        filter: (c) => pos(c) && !(place === 0 && /teams above them/.test(c.text)) && !(c.cat === 'drift_table_team' && (/like the look/.test(c.text) !== c.text.startsWith(TL.team))),
      });
    } else if (kind === 'season') {
      const f = H.form || [];
      const ok = (c) => {
        if (/form teams|looked sharp for weeks|one of the stories/.test(c.text)) return f[L] && (f[L].won >= 2 || f[L].unbeaten);
        if (/rough patch/.test(c.text)) return f[Tr] && f[Tr].lost >= 1;
        if (/season to forget/.test(c.text)) return f[Tr] && f[Tr].lost >= 2 && c.text.includes(this.teamName(Tr));
        if (/stories of the season/.test(c.text)) return c.text.includes(TL.team);
        return true;
      };
      main = this.line(['drift_season', ['drift_season_team', TL], ['drift_season_team', { team: this.teamName(Tr) }]], {}, { maxMs: room, filter: ok });
    } else if (kind === 'bracket') {
      const final = H.stage === 'final';
      main = this.line(['drift_bracket', ['drift_bracket_team', TL]], {}, { maxMs: room, filter: (c) => !final || !/next round|whoever's waiting|comes through this|favorites/.test(c.text) });
    } else if (kind === 'series') {
      const sr = this.seriesRout();
      main = this.line(['series_rout', ['series_rout_leader', { team: this.teamName(sr.lead) }], ['series_rout_trailer', { team: this.teamName(sr.trail) }]], {}, { maxMs: room });
    }
    if (!main) main = this.line(['drift_muse'], {}, { maxMs: room });
    if (!main) return blowout();
    // the play-by-play eases into it, or throws it to the analyst
    const askFits = { table: /standings|table/, season: /season|worried/, series: /worried|see this coming/ }[kind] || /see this coming/;
    const pre = chance(0.6) ? this.line(chance(0.5) ? ['drift_ask'] : ['drift_open'], {}, { maxMs: 3800, filter: (c) => c.cat !== 'drift_ask' || askFits.test(c.text) }) : null;
    this.driftAt = now; this.backSaid = false;
    return { kind: 'drift', clips: [pre, main].filter(Boolean) };
  }

  // before the kickoff of game two on: where the series stands, in a line (2.2)
  seriesPreLine(maxMs) {
    const S = this.ctx.series;
    const w = S.wins, T = (n) => ({ team: this.teamName(n) });
    const sr = this.seriesRout();
    if (sr) return this.line(rand([[['series_rout_leader', T(sr.lead)], 'series_rout'], [['series_rout_trailer', T(sr.trail)], 'series_rout'], ['series_rout']]), {}, { maxMs });
    const lw = S.lastWinner;
    const opts = [['series_momentum']];
    if (lw === 0 || lw === 1) opts.push([['series_momentum_team', T(lw)]], [['series_momentum_team', T(1 - lw)]]);
    if (w[0] !== w[1]) opts.push([['series_momentum_team', T(w[0] > w[1] ? 0 : 1)]]);
    const ok = (c) => {
      if (c.cat === 'series_momentum_team') {
        if (/riding the momentum/.test(c.text)) return lw !== null && lw !== undefined && c.text.startsWith(this.teamName(lw));
        if (/bounce back|shake off/.test(c.text)) return lw !== null && lw !== undefined && c.text.startsWith(this.teamName(1 - lw));
        if (/momentum in this series/.test(c.text)) return w[0] !== w[1] && c.text.startsWith(this.teamName(w[0] > w[1] ? 0 : 1));
      }
      if (/Winning that last game|Back-to-back wins/.test(c.text)) return lw === 0 || lw === 1;
      if (/wide open again/.test(c.text)) return Math.abs(w[0] - w[1]) === 1;
      if (/lot of series left/.test(c.text)) return S.game <= 3;
      return true;
    };
    return this.line(rand(opts), {}, { maxMs, filter: ok });
  }
}

module.exports = { Director, PACE, FLOW_WHEN };
