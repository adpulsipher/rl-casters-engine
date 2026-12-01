// How close the spectator tracker's guesses are to where the cars really were (answer key:
// replay2stream.py --spectator). usage: node sim/eval_tracker.js <dir with spectator streams>
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { GameModel } = require('../app/engine/model');
const dir = process.argv[2];
const SEP = Number(process.env.SEP || 1500);
const errs = [], lb = { right: 0, n: 0 }, nb = { said: 0, right: 0, could: 0 }, low = { said: 0, right: 0 };
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl.gz'))) {
  const lines = zlib.gunzipSync(fs.readFileSync(path.join(dir, f))).toString().trim().split('\n').map((l) => JSON.parse(l));
  const truth = JSON.parse(fs.readFileSync(path.join(dir, f.replace('.jsonl.gz', '.truth.json')), 'utf8'));
  let now = 0;
  const M = new GameModel({ now: () => now });
  const byT = new Map();
  for (const tr of truth.tracks) { const k = Math.round(tr[0] * 1000); if (!byT.has(k)) byT.set(k, []); byT.get(k).push(tr); }
  const times = [...byT.keys()].sort((a, b) => a - b);
  let ti = 0;
  for (const l of lines) {
    if (l.k === 'header') continue;
    while (ti < times.length && times[ti] <= l.t) {
      now = times[ti];
      const rows = byT.get(times[ti++]);
      if (M.live()) {
        const real = {};
        for (const [, name, x, y, z, boost, sp, demo] of rows) {
          const c = M.tracker.cars.get(name);
          if (!c) continue;
          real[name] = { a: c.team === 1 ? -y : y, demo, team: c.team, boost };
          const w = M.tracker.where(name, now);
          if (w && !demo) errs.push({ e: Math.abs(w.a - real[name].a), sure: w.sure, age: w.age });
        }
        for (const team of [0, 1]) {
          const mine = Object.entries(real).filter(([, r]) => r.team === team && !r.demo);
          if (mine.length < 2) continue;
          const back = mine.sort((x, y) => x[1].a - y[1].a)[0][0];
          const g = M.tracker.lastBack(team, now);
          if (g && g.w.sure) { lb.n++; if (g.name === back) lb.right++; }
          const gap = g && g.others.length ? Math.min(...g.others.map((o) => o.w.a)) - g.w.a : 0;
          if (g && g.w.sure && gap >= SEP) { lb.n2 = (lb.n2 || 0) + 1; if (g.name === back) lb.r2 = (lb.r2 || 0) + 1; }
          // no boost at the back: the car furthest back (clear of the rest) is empty while the others attack
          const lt = M.m.lastTouch;
          if (g && g.w.sure && gap >= SEP && typeof g.boost === 'number' && g.boost < 12 && lt && lt.team !== team && M.attackY(lt.team, lt.y) > 0) {
            low.said++;
            const realBack = mine[0][1];
            if (realBack.boost < 20) low.right++;
          }
          const allUp = Object.entries(real).filter(([, r]) => r.team === team).every(([, r]) => r.demo || r.a > 0);
          if (allUp) nb.could++;
          if (M.tracker.nobodyBack(team, now)) { nb.said++; if (allUp) nb.right++; }
        }
      }
    }
    now = l.t;
    M.handle(l.e, l.d);
    M.tick();
  }
}
const q = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return Math.round(s[Math.floor(s.length * p)] || 0); };
const all = errs.map((x) => x.e), sure = errs.filter((x) => x.sure).map((x) => x.e);
console.log(`position error (uu, along the field): median ${q(all, 0.5)}, 80% within ${q(all, 0.8)}; when "sure" (${Math.round(100 * sure.length / all.length)}% of the time): median ${q(sure, 0.5)}, 80% ${q(sure, 0.8)}`);
console.log(`last man back, when sure: right ${lb.right} of ${lb.n} (${Math.round(100 * lb.right / Math.max(1, lb.n))}%)`);
console.log(`last man back, sure and ${SEP} clear of the next: right ${lb.r2} of ${lb.n2} (${Math.round(100 * lb.r2 / Math.max(1, lb.n2))}%)`);
console.log(`no boost at the back: said at ${low.said} samples, right ${low.right} (${Math.round(100 * low.right / Math.max(1, low.said))}%)`);
console.log(`nobody back: said at ${nb.said} samples, right ${nb.right} (${Math.round(100 * nb.right / Math.max(1, nb.said))}%), of ${nb.could} real`);
