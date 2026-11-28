'use strict';
// 2.4: live commentary in French (config.json "language": "fr").
//
// app/lang/fr-*.txt hold a French twin of the English line bank: the same categories,
// the same number of lines in the same order, the same {fill-ins}. Lines are still chosen
// by their English text (every rule in the director reads the English), and what the
// caster actually says (clip.say) is the French line at the same place, filled in with
// French numbers, scores and speeds.

const fs = require('fs');
const path = require('path');
const W = require('../words');

// ------------------------------------------------------------------ numbers
const UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix',
  'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];

function num(n) {
  n = Math.max(0, Math.round(Number(n) || 0));
  if (n < 20) return UNITS[n];
  if (n < 70) { const u = n % 10; return TENS[Math.floor(n / 10)] + (u === 0 ? '' : u === 1 ? ' et un' : '-' + UNITS[u]); }
  if (n < 80) return n === 71 ? 'soixante et onze' : 'soixante-' + UNITS[n - 60];
  if (n < 100) return n === 80 ? 'quatre-vingts' : 'quatre-vingt-' + UNITS[n - 80];
  if (n < 1000) {
    const h = Math.floor(n / 100), r = n % 100;
    const head = h === 1 ? 'cent' : UNITS[h] + ' cent' + (r ? '' : 's');
    return r ? `${head} ${num(r)}` : head;
  }
  return String(n);
}

// the English fill-ins are words ("twenty-five"): read them back as numbers
const EN = new Map();
for (let n = 0; n < 1000; n++) EN.set(W.num(n), n);
const word = (s) => (EN.has(s) ? num(EN.get(s)) : s);

const ORD_EN = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
// "à la {pos} place": feminine
const ORD_FR = ['première', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième', 'neuvième', 'dixième', 'onzième', 'douzième'];
const CITY = { London: 'Londres', Copenhagen: 'Copenhague' };
const TEAM = { Blue: "l'équipe bleue", Orange: "l'équipe orange" };
const NUMBERS = new Set(['a', 'goals', 'saves', 'demos', 'assists', 'season', 'bestof', 'streak', 'run']);

// one English fill-in value, in French
function value(k, v) {
  const s = String(v);
  if (NUMBERS.has(k)) return word(s);
  if (k === 'score') {
    const m = s.match(/^(.+) to (.+)$/);
    return m ? `${word(m[1])} à ${m[2] === 'nothing' ? 'zéro' : word(m[2])}` : s;
  }
  if (k === 'speed') {
    let m = s.match(/^(.+) kilometers an hour$/);
    if (m) return `${word(m[1])} kilomètres-heure`;
    m = s.match(/^(.+) miles an hour$/);
    return m ? `${word(m[1])} miles à l'heure` : s;
  }
  if (k === 'pos') { const i = ORD_EN.indexOf(s); return i >= 0 ? ORD_FR[i] : s; }
  if (k === 'city') return CITY[s] || s;
  if (k === 'team') return TEAM[s] || s;
  return s; // names, teams and the caster's own name are said as they are
}

// capital letter at the start of each sentence (accented letters too)
const tidy = (t) => t.replace(/(^|[.!?]\s+)(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
const VOWEL = /^[aeiouyàâäéèêëîïôöùûü]/i;

function fill(tpl, vars) {
  if (!tpl) return null;
  let ok = true;
  const out = tpl.replace(/(\b(?:de|que) )?\{(\w+)\}/gi, (_, before, k) => {
    const v = vars ? vars[k] : undefined;
    if (v === undefined || v === null || v === '') { ok = false; return ''; }
    const f = value(k, v);
    // "de Oxygen" -> "d'Oxygen", "que Atow" -> "qu'Atow"
    if (before && VOWEL.test(f)) return before.trim().replace(/e$/i, '') + "'" + f;
    return (before || '') + f;
  });
  return ok ? tidy(out) : null;
}

// ------------------------------------------------------------------ the bank
const holes = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(',');

function readBank(dir) {
  const bank = {};
  let cat = null;
  const files = fs.readdirSync(dir).filter((f) => /^fr-\d+\.txt$/.test(f)).sort((a, b) => parseInt(a.slice(3), 10) - parseInt(b.slice(3), 10));
  for (const f of files) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, '').split(/\r?\n/);
    lines.forEach((ln, i) => {
      if (!ln.trim()) return;
      let m = ln.match(/^## (\S+)\s*$/);
      if (m) { cat = m[1]; if (bank[cat]) throw new Error(`${f}:${i + 1}: category ${cat} is there twice`); bank[cat] = []; return; }
      m = ln.match(/^(\d+)\t(.+)$/);
      if (!m || !cat) throw new Error(`${f}:${i + 1}: not a line: ${ln}`);
      bank[cat][Number(m[1])] = m[2].trim();
    });
  }
  return bank;
}

// the French bank, checked line by line against the English one
function load(LINES, dir = path.join(__dirname, '..', 'lang')) {
  const bank = readBank(dir);
  const problems = [];
  for (const [cat, en] of Object.entries(LINES)) {
    const fr = bank[cat];
    if (!fr) { problems.push(`no French for ${cat}`); continue; }
    if (fr.length !== en.length) problems.push(`${cat}: ${en.length} English lines, ${fr.length} French`);
    en.forEach((t, i) => {
      if (!fr[i]) problems.push(`${cat} ${i}: no French line`);
      else if (holes(t) !== holes(fr[i])) problems.push(`${cat} ${i}: fill-ins ${holes(t) || 'none'} in English, ${holes(fr[i]) || 'none'} in French`);
    });
  }
  for (const cat of Object.keys(bank)) if (!LINES[cat]) problems.push(`${cat} is not an English category`);
  if (problems.length) throw new Error(`the French lines don't match the English ones: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? ` (and ${problems.length - 5} more)` : ''}`);
  return bank;
}

module.exports = { load, fill, value, num, readBank };
