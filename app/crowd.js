'use strict';
// 2.5: the crowd. When a goal goes in, the arena roars under the casters: small for a goal
// in a blowout, bigger when it takes the lead, huge late in a close game or in overtime.
// Sounds: app/crowd/<kind>-<n>.wav (24 kHz mono), or your own in Casters\crowd with the
// same names (goal-small, goal-big, goal-huge, ooh), which take their place.

const fs = require('fs');
const path = require('path');

const KINDS = ['goal-small', 'goal-big', 'goal-huge', 'save', 'ooh', 'end'];
// how loud each kind is next to the others, before the crowd volume setting
const LEVEL = { 'goal-small': 0.55, 'goal-big': 0.8, 'goal-huge': 1, save: 0.5, ooh: 0.6, end: 0.7 };

class Crowd {
  constructor({ player, config = {}, dirs = [path.join(__dirname, 'crowd')], log = () => {} }) {
    Object.assign(this, { player, config, log });
    this.sounds = {};
    for (const k of KINDS) {
      // the first folder that has any sound of a kind wins (your own folder is listed first)
      for (const d of dirs) {
        let names = [];
        try { names = fs.readdirSync(d); } catch (e) { continue; }
        const files = names.filter((n) => new RegExp(`^${k}(-\\d+)?\\.wav$`, 'i').test(n)).sort().map((n) => path.join(d, n));
        if (files.length) { this.sounds[k] = files; break; }
      }
    }
    this.last = {};
    this.on = config.crowd !== 'off' && !!player && !!player.canCrowd && !!this.sounds['goal-big'];
    this.mode = config.crowd === 'always' ? 'always' : 'lan';
    this.lan = false; // set for each match: at a LAN event (2.5)
  }
  // heard in this match: always, or at a LAN
  get live() { return this.on && (this.mode === 'always' || this.lan); }
  get volume() { return Math.max(0, Math.min(100, Number(this.config.crowdVolume === undefined ? 60 : this.config.crowdVolume))) / 100; }

  // kind: goal-small | goal-big | goal-huge | save | ooh | end; louder: a little more of it (0.5-1.5)
  play(kind, louder = 1) {
    if (!this.live) return null;
    const list = this.sounds[kind] || (kind.startsWith('goal-') ? this.sounds['goal-big'] : null);
    if (!list || !list.length) return null;
    // not the same take twice running
    let pick = list[Math.floor(Math.random() * list.length)];
    if (list.length > 1 && pick === this.last[kind]) pick = list[(list.indexOf(pick) + 1) % list.length];
    this.last[kind] = pick;
    this.player.crowd(pick, Math.min(1, (LEVEL[kind] || 0.8) * louder) * this.volume);
    return pick;
  }
  stop(ms = 600) { if (this.live) this.player.crowdFade(ms); }
}

module.exports = { Crowd, KINDS };
