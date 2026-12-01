// Were the spectator calls right? Checks each one in a simulated match (simulate.js --out) against
// where the cars really were (replay2stream.py --spectator answer key).
// usage: node sim/check_spectator.js <dir with o_<name>.json and <name>.truth.json>
'use strict';
const fs = require('fs'), path = require('path');
const dir = process.argv[2];
const res = {};
const add = (k, ok) => { res[k] = res[k] || { n: 0, ok: 0 }; res[k].n++; if (ok) res[k].ok++; };
for (const f of fs.readdirSync(dir).filter((x) => /^o_.*\.json$/.test(x))) {
  const name = f.slice(2, -5);
  const o = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const truth = JSON.parse(fs.readFileSync(path.join(dir, name + '.truth.json'), 'utf8'));
  const teamOf = new Map(truth.summary.players.map((p) => [p.name, p.team]));
  const at = (t) => { // the cars at time t (seconds): the nearest sample
    let best = null, bd = 1;
    for (const r of truth.tracks) { const d = Math.abs(r[0] - t); if (d < bd) { bd = d; best = r[0]; } if (r[0] > t + 1) break; }
    return truth.tracks.filter((r) => r[0] === best).map(([, n, x, y, z, boost, sp, demo]) => ({ n, team: teamOf.get(n), a: teamOf.get(n) === 1 ? -y : y, boost, sp, demo }));
  };
  for (const s of o.trace.filter((x) => x.k === 'say' && x.clip && /^spec_/.test(x.clip.cat))) {
    const t = s.t / 1000, cat = s.clip.cat;
    // the moment it was decided: up to a second before it was said
    if (cat === 'spec_boost_control') { // three corner steals by one team in the last minute or so
      const st = truth.boost_pickup.filter((b) => b.big && b.steal && b.time < t + 0.1 && t - b.time < 90);
      add(cat, [0, 1].some((k) => st.filter((b) => b.team === k).length >= 3));
      continue;
    }
    const ok = [0, 0.5, 1].some((back) => {
      const cars = at(t - back);
      if (!cars.length) return false;
      const team = (k) => cars.filter((c) => c.team === k);
      if (/nobody_back/.test(cat)) return [0, 1].some((k) => team(k).every((c) => c.demo || c.a > 0));
      if (cat === 'spec_empty_back') return [0, 1].some((k) => { const m = team(k).filter((c) => !c.demo).sort((x, y) => x.a - y.a); return m.length && m[0].boost < 20; });
      if (cat === 'spec_supersonic') return cars.some((c) => c.sp >= 2150);
      if (/steal/.test(cat)) return truth.boost_pickup.some((b) => b.big && b.steal && t - back - b.time > -0.1 && t - back - b.time < 3);
      if (cat === 'spec_low_team') return [0, 1].some((k) => { const m = team(k).filter((c) => !c.demo); const o2 = team(1 - k).filter((c) => !c.demo); const av = (a) => a.reduce((s, c) => s + c.boost, 0) / Math.max(1, a.length); return av(m) < 30 && av(o2) > 45; });
      return true;
    });
    add(cat, ok);
  }
}
for (const [k, v] of Object.entries(res)) console.log(`${k.padEnd(22)} right ${v.ok} of ${v.n} (${Math.round(100 * v.ok / v.n)}%)`);
