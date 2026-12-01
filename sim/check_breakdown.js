// Were the replay breakdowns right? Each bd_ line in a simulated match (simulate.js --out) is
// checked against what really happened before that goal (replay2stream.py answer key).
// usage: node sim/check_breakdown.js <dir with o_<name>.json and <name>.truth.json>
'use strict';
const fs = require('fs'), path = require('path');
const W = require('../app/words');
const dir = process.argv[2];
const res = {};
const add = (k, ok, why) => { res[k] = res[k] || { n: 0, ok: 0, bad: [] }; res[k].n++; if (ok) res[k].ok++; else if (res[k].bad.length < 3) res[k].bad.push(why); };
const num = (s) => { for (let n = 0; n <= 9; n++) if (new RegExp(`\\b${W.num(n)}\\b`, 'i').test(s)) return n; return null; };
for (const f of fs.readdirSync(dir).filter((x) => /^o_.*\.json$/.test(x))) {
  const name = f.slice(2, -5).replace(/_\d+$/, '');
  const o = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const T = JSON.parse(fs.readFileSync(path.join(dir, name + '.truth.json'), 'utf8'));
  const teamOf = new Map(T.summary.players.map((p) => [p.name, p.team]));
  for (const s of o.trace.filter((x) => x.k === 'say' && x.clip && /^bd_/.test(x.clip.cat))) {
    const t = s.t / 1000, cat = s.clip.cat;
    const g = T.goal.filter((x) => x.time <= t + 0.1).pop();
    if (!g) { add(cat, false, 'no goal'); continue; }
    const before = T.touch.filter((x) => x.time <= g.time + 0.05 && x.time > g.time - 60);
    // the scoring team's last spell: since the other team last touched it (not a 50/50 with it)
    let i = before.length - 1;
    while (i >= 0 && (before[i].team === g.team || (i + 1 < before.length && before[i + 1].time - before[i].time < 0.25))) i--;
    const spell = before.slice(i + 1).filter((x) => x.team === g.team);
    const start = spell[0];
    const ko = (T.kickoff || []).filter((k) => k.time <= g.time).pop();
    const a = (x) => (x.team === 1 ? -x.pos[1] : x.pos[1]);
    let ok = true, why = '';
    if (cat === 'bd_kickoff') { ok = !!ko && g.time - ko.time < 14 && i < 0 || !!ko && before.slice(0, i + 1).every((x) => x.time < ko.time); why = `kickoff ${ko && (g.time - ko.time).toFixed(1)}s before`; }
    else if (cat === 'bd_passes') {
      const n = num(s.clip.text);
      const real = (T.pass || []).filter((p) => p.team === g.team && start && p.time >= start.time - 0.1 && p.time <= g.time).length;
      ok = n !== null && Math.abs(real - n) <= 1; why = `said ${n}, really ${real}`;
    } else if (cat === 'bd_demo') { ok = (T.demo || []).some((d) => teamOf.get(d.victim) !== g.team && g.time - d.time < 5 && g.time >= d.time); why = 'no demo'; }
    else if (cat === 'bd_solo') { ok = spell.length >= 2 && spell.every((x) => x.player === g.scorer); why = spell.map((x) => x.player).join(','); }
    else if (cat === 'bd_def') { ok = !!start && a(start) < -1700; why = start && `starts at ${Math.round(a(start))}`; }
    else if (cat === 'bd_press') { ok = !!start && a(start) > 1000; why = start && `starts at ${Math.round(a(start))}`; }
    else if (cat === 'bd_mid') { ok = !!start && Math.abs(a(start)) < 2400; why = start && `starts at ${Math.round(a(start))}`; }
    else if (cat === 'bd_save') { ok = (T.save || []).some((x) => x.team === g.team && start && start.time - x.time < 6 && start.time >= x.time - 0.5); why = 'no save before'; }
    else if (cat === 'bd_quick') { ok = !!start && g.time - start.time < 6; why = start && `${(g.time - start.time).toFixed(1)}s`; }
    else if (cat === 'bd_patient') { ok = !!start && g.time - start.time > 7; why = start && `${(g.time - start.time).toFixed(1)}s`; }
    else if (cat === 'bd_nobody' || cat === 'bd_empty') {
      if (!T.tracks) { add(cat, false, 'no tracks'); continue; }
      const def = 1 - g.team;
      ok = [1, 2, 3].some((back) => {
        const tt = T.tracks.filter((r) => Math.abs(r[0] - (g.time - back)) < 0.11 && teamOf.get(r[1]) === def);
        if (!tt.length) return false;
        if (cat === 'bd_nobody') return tt.every((r) => r[7] || (def === 1 ? -r[3] : r[3]) > 0);
        const live = tt.filter((r) => !r[7]).sort((x, y) => (def === 1 ? -x[3] : x[3]) - (def === 1 ? -y[3] : y[3]));
        return live.length && live[0][5] < 20;
      });
    }
    add(cat, ok, why);
  }
}
for (const [k, v] of Object.entries(res)) console.log(`${k.padEnd(12)} right ${v.ok} of ${v.n} (${Math.round(100 * v.ok / v.n)}%)${v.bad.length ? '   e.g. ' + v.bad.join(' | ') : ''}`);
