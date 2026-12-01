// 2.6: where the cars probably are, for a spectator. The Stats API never sends car positions,
// but a spectator gets anchors: every boost pickup (where that car was), every touch (that car was
// at the ball), the kickoff (everyone in their own half) and a respawn after a demo (back by their
// own goal). Between anchors a car is somewhere within reach of its last one, and drifts toward
// the play. Plus, every update: each car's boost, speed, supersonic, wall, demolished.
//
// Positions are in "attack" terms for the car's own team: -5120 its own back wall, +5120 the other
// team's. Only used when the game sends spectator fields (m.spectator).
'use strict';

const MAX_SPEED = 2300;   // uu/s, supersonic
const GOAL_Y = 5120;
// tuned on 37 real matches (sim/eval_tracker.js): along the field a car is placed within about
// 1,000 uu half the time, and within 440 when its last anchor is fresh; "nobody back" is right 96%
// of the time it's said; the last man back, clear of the rest, 83%
const NB_MARGIN = 600, PULL_MAX = 0.4, PULL_PER = 8000, REACH_K = 0.7;

class Tracker {
  constructor(model) {
    this.model = model;
    this.cars = new Map(); // name -> { team, anchor: {x, y, at, src}, boost, speed, sup, wall, ground, demo, demoAt, seenAt }
  }
  reset() { this.cars.clear(); }
  car(name, team) {
    let c = this.cars.get(name);
    if (!c) { c = { team, anchor: null, boost: null, speed: 0, sup: false, wall: false, ground: true, demo: false, demoAt: 0 }; this.cars.set(name, c); }
    if (team !== undefined) c.team = team;
    return c;
  }
  // a car's own attack direction: +y for blue (team 0)
  a(team, y) { return team === 1 ? -y : y; }
  anchor(name, team, x, y, src, at) { const c = this.car(name, team); c.anchor = { x, y, at, src }; c.travel = 0; }

  // ---- inputs
  onState(players, now) {
    for (const p of players) {
      if (!p || !p.Name || typeof p.Boost !== 'number') continue;
      const c = this.car(p.Name, p.TeamNum === 1 ? 1 : 0);
      // how far it has driven since its last anchor: its speed, added up (it can't be further away than that)
      if (c.seenAt && c.anchor && !c.demo) c.travel = (c.travel || 0) + (c.speed || 0) * Math.min(0.5, (now - c.seenAt) / 1000);
      c.boost = p.Boost; c.speed = typeof p.Speed === 'number' ? p.Speed : c.speed;
      c.sup = !!p.bSupersonic; c.wall = !!p.bOnWall; c.ground = !!p.bOnGround;
      const demo = !!p.bDemolished || p.bHasCar === false;
      if (demo && !c.demo) { c.demoAt = now; c.anchor = null; }
      // back from a demo: the respawn is behind their own goal line, in a back corner
      if (!demo && c.demo) this.anchor(p.Name, c.team, 0, c.team === 1 ? 4600 : -4600, 'respawn', now);
      c.demo = demo;
      c.seenAt = now;
    }
  }
  onBoost(d, now) {
    const p = d && d.Player, l = d && d.Location;
    if (!p || !p.Name || !l || typeof l.Y !== 'number') return null;
    const team = p.TeamNum === 1 ? 1 : 0;
    this.anchor(p.Name, team, l.X || 0, l.Y, 'boost', now);
    const big = d.BoostType === 'BoostType_Pill';
    const a = this.a(team, l.Y);
    return { name: p.Name, team, big, a, x: l.X || 0, y: l.Y, steal: a > 0, corner: big && a > 3000 };
  }
  onTouch(name, team, x, y, now) { this.anchor(name, team, x, y, 'touch', now); }
  // the countdown: everyone back in their own half for the kickoff
  onKickoff(now) {
    for (const [, c] of this.cars) { c.anchor = { x: 0, y: c.team === 1 ? 3000 : -3000, at: now, src: 'kickoff', spread: 1800 }; c.travel = 0; }
  }

  // ---- estimates
  // where a car probably is: { a (in its own attack terms), r (how far off it could be), age, sure }
  where(name, now, { pull = true } = {}) {
    const c = this.cars.get(name);
    if (!c || c.demo || !c.anchor) return null;
    const age = Math.max(0, (now - c.anchor.at) / 1000);
    const base = this.a(c.team, c.anchor.y);
    // it drifts toward the play: the ball's last touch (cars chase the ball, or rotate back past it)
    const lt = this.model.m.lastTouch;
    // how far it can have gone: what it has driven (a spectator gets its speed), or flat out
    const reach = typeof c.travel === 'number' && c.seenAt ? c.travel : age * MAX_SPEED * 0.55;
    let a = base;
    if (pull && lt && reach > 200) {
      const ball = this.a(c.team, lt.y);
      const pull = Math.min(PULL_MAX, reach / PULL_PER);
      a = base + Math.max(-reach, Math.min(reach, (ball - base) * pull));
    }
    const r = (c.anchor.spread || 150) + Math.min(reach * REACH_K, 6000);
    return { a: Math.max(-GOAL_Y, Math.min(GOAL_Y, a)), r, age, sure: r < 1600, src: c.anchor.src };
  }
  team(team) { return [...this.cars.entries()].filter(([, c]) => c.team === team).map(([n, c]) => ({ name: n, ...c })); }
  // the car furthest back for a team, if the estimate is good enough to say so
  lastBack(team, now) {
    const cs = this.team(team).map((c) => ({ ...c, w: this.where(c.name, now) })).filter((c) => c.w || c.demo);
    const live = cs.filter((c) => c.w);
    if (!live.length) return null;
    live.sort((x, y) => x.w.a - y.w.a);
    return { ...live[0], others: live.slice(1), demoed: cs.filter((c) => c.demo).length };
  }
  // nobody back: every car of the team surely in the other half (or demolished)
  nobodyBack(team, now) {
    const cs = this.team(team);
    if (!cs.length) return false;
    let n = 0;
    for (const c of cs) {
      if (c.demo) { n++; continue; }
      const w = this.where(c.name, now, { pull: false });
      if (!w || w.a - w.r < NB_MARGIN) return false;
      n++;
    }
    return n === cs.length;
  }
  teamBoost(team) {
    const cs = this.team(team).filter((c) => typeof c.boost === 'number' && !c.demo);
    return cs.length ? cs.reduce((s, c) => s + c.boost, 0) / cs.length : null;
  }
}

module.exports = { Tracker };
