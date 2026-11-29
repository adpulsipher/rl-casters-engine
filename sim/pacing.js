#!/usr/bin/env node
'use strict';
// How a simulated match sounds: quick calls vs real commentary. Reads simulate.js results.
//
//   node sim/pacing.js result1.json [result2.json ...]
//
// For each match: lines a minute, how many are short calls (four words or less), the share
// of the air that's analysis (colour, stats, stories, momentum, drifting off) and how much
// of it there is, the longest stretch of analysis, and how often the casters drift off.

const fs = require('fs');

// what counts as analysis rather than a call of the play
const ANALYSIS = /^(filler_color|filler_g_color|filler_early_color|filler_early_long|filler_blowout_color|filler_blowout_long|filler_ot|filler_saves|filler_goals|filler_demos|filler_shots|color_|stat_|an_|intro_color|momentum|bounce_back|response|back_level|comeback|survived|save_swing|settling|managing_lead|chasing|series_|blowout_|drift_|form|h2h|table|unanswered)/;
const words = (t) => String(t).split(/\s+/).filter(Boolean).length;

function report(file) {
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  const tl = (r.timeline || []).filter((x) => x.text && x.how !== 'dropped');
  if (!tl.length) return null;
  const mins = (tl[tl.length - 1].end - tl[0].start) / 60000;
  const air = tl.reduce((a, x) => a + (x.end - x.start), 0);
  const isA = (x) => ANALYSIS.test(x.cat || '');
  const ana = tl.filter(isA);
  const short = tl.filter((x) => !isA(x) && words(x.text) <= 4 && !/^(goal|save|epic|end|intro|kickoff|ot_|clock|final)/.test(x.cat || ''));
  // longest run of analysis with no call in between (gaps under 2.5 s)
  let best = 0, run = 0, last = null;
  for (const x of tl) {
    if (isA(x) && last && isA(last) && x.start - last.end < 2500) run += x.end - x.start;
    else run = isA(x) ? x.end - x.start : 0;
    best = Math.max(best, run); last = x;
  }
  const cats = {};
  for (const x of tl) cats[x.cat] = (cats[x.cat] || 0) + 1;
  const drift = tl.filter((x) => /^drift_/.test(x.cat || '') && x.cat !== 'drift_back').length;
  const long = tl.filter((x) => /_long$/.test(x.cat || '')).length;
  return {
    file: file.split('/').pop(), mins: +mins.toFixed(1),
    perMin: +(tl.length / mins).toFixed(1),
    shortCalls: +(short.length / tl.length * 100).toFixed(0),
    analysisAir: +(ana.reduce((a, x) => a + (x.end - x.start), 0) / air * 100).toFixed(0),
    analysisPerMin: +(ana.length / mins).toFixed(1),
    longestAnalysisS: +(best / 1000).toFixed(1),
    avgWords: +(tl.reduce((a, x) => a + words(x.text), 0) / tl.length).toFixed(1),
    drift, long,
    top: Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(', '),
  };
}

const rows = process.argv.slice(2).map(report).filter(Boolean);
for (const r of rows) {
  console.log(`${r.file}: ${r.mins} min, ${r.perMin} lines/min, ${r.shortCalls}% short calls, analysis ${r.analysisAir}% of the air (${r.analysisPerMin}/min, longest ${r.longestAnalysisS} s), ${r.avgWords} words a line, drift ${r.drift}, long lines ${r.long}`);
  console.log(`    most said: ${r.top}`);
}
if (rows.length > 1) {
  const avg = (k) => (rows.reduce((a, r) => a + r[k], 0) / rows.length).toFixed(1);
  console.log(`ALL: ${avg('perMin')} lines/min, ${avg('shortCalls')}% short calls, analysis ${avg('analysisAir')}% of the air, ${avg('analysisPerMin')}/min, longest ${avg('longestAnalysisS')} s, ${avg('avgWords')} words a line, drift ${avg('drift')} a match`);
}
