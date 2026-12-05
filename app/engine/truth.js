'use strict';
// 2.6.2: what a line says has to be true. Many lines claim something about the play ("Into the
// middle.", "Relief for the defense.", "Nobody back!", "Read it early, saved it easily.") or
// about the match ("Good rotations from both sides" in a 1v1, "This could go either way" at
// 4-0). Each rule here is a line (by its English text), the categories it's checked in, and
// what has to be true for it to be said: about the moment being called (ev: a pass, a clear,
// a save, a goal...) and about the match right now (S, from situation()).
//
// The library asks this for every line it could pick (Library.when), so a line can't slip
// through from another call. A rule that can't be checked (the facts aren't known) says no:
// a line left out is better than a line that's wrong.

const { THIRD } = require('./model');

const set = (...a) => new Set(a);
const COLOUR = set('filler_g_color', 'filler_color', 'filler_pbp', 'filler_early_pbp', 'filler_early_color', 'filler_early_long', 'intro_color', 'r_color');
const FLOW = set('pbp_flow_g');
const PRESSURE = set('pbp_pressure_g', 'pbp_pressure', 'filler_pressure', 'r_pressure');
const SAVES = set('save', 'save_generic', 'save_g_short', 'save_late', 'save_again', 'epicsave', 'epicsave_generic', 'save_react_g', 'r_save_big', 'r_save', 'r_save_line', 'r_save_again');
const BAR = set('crossbar', 'crossbar_generic', 'close_g', 'r_bar', 'r_close');
const DEMO = set('demo', 'demo_victim', 'demo_generic', 'r_demo');
const GOAL = set('goal', 'goal_generic', 'r_goal', 'r_goal_calm');
const ANALYSIS = set('an_named', 'an_generic', 'an_long');
const corner = (e) => Math.abs(e.x) > 2400 && Math.abs(e.y) > 3400;
const fresh = (e) => !!e && typeof e.x === 'number' && (e.age === undefined || e.age < 3500);

// the play-by-play's flow lines: what each says about the ball right now (the last touch, fresh)
const FLOW_WHEN = {
  'Back in the middle.': (t) => Math.abs(t.x) < 1600 && Math.abs(t.y) < 1600,
  'Back to the defense.': (t) => t.zone === 'def',
  'Up the field it goes.': (t) => t.zone === 'def' && t.speed > 1400,
  'Into the corner.': (t) => corner(t),
  'Off the back wall.': (t) => t.surface === 'wall' && Math.abs(t.y) > 4600,
  'Loose ball.': (t, S) => t.fiftyRecent || S.changes >= 3,
  'Settling it down now.': (t) => t.speed < 1100 && t.chain >= 2,
  'Resetting the play.': (t) => t.zone !== 'att' && t.speed < 1300,
  'Working it around.': (t) => t.chain >= 3,
  'Looking for an opening.': (t) => t.zone === 'att' && t.chain >= 2,
  'Still searching for a way in.': (t) => t.zone === 'att',
  'Probing for an opening.': (t) => t.zone === 'att',
  'Looking for the gap.': (t) => t.zone === 'att',
  'Testing the defense.': (t) => t.zone === 'att',
  'Working the angles.': (t) => t.zone === 'att',
  'Working it through midfield.': (t) => t.zone === 'mid',
  'A lot of traffic in midfield.': (t, S) => t.zone === 'mid' && S.changes >= 2,
  'Building from the back.': (t) => t.zone === 'def' && t.chain >= 2,
  'Recycling possession.': (t) => t.chain >= 3,
  'Patience on the ball.': (t) => t.chain >= 3 && t.speed < 1500,
  'Spreading it wide.': (t) => Math.abs(t.x) > 2500,
  'Ball going side to side.': (t) => t.chain >= 3,
  'Tempo picking up.': (t) => t.speed >= 2000,
  'Slowing it down now.': (t) => t.speed < 1100,
  "Nobody's settled yet.": (t, S) => t.fiftyRecent || S.changes >= 3,
  "Ball's bouncing around.": (t, S) => t.fiftyRecent || S.changes >= 3,
  'Little lull here.': (t, S) => t.speed < 1300 && S.danger < 0.45,
  'Waiting for the right moment.': (t, S) => t.speed < 1300 && S.danger < 0.45,
};

// [text, categories (null: any), ok(S, ev, clip)]
const RULES = [
  // ---- the teams' size: no rotations, passing or teammates in a 1v1, no third man in a 2v2
  [/rotat|double commit|two defenders|one player overcommits|one player too far up|one defender commits|covering the back post|communication|chemistry|(?<!feeling )each other|teammate|team goal|passing move|beautiful passing|knows their job|same page|off the ball|spacing|unselfish|built together|as a team/i, null,
    (S) => S.size !== 1],
  [/third player|third man/i, null, (S) => S.size === 0 || S.size >= 3],

  // ---- the state of the match, for the colour
  [/either way|first mistake|one mistake could decide|give an inch|giving an inch|trading blows|trading punches|what a contest|neither side|neither team|nothing between|tension|chess match|backing down/i, COLOUR, (S) => S.diff <= 1],
  [/great match|proper match|loving this one|fair play to both/i, COLOUR, (S) => S.diff <= 2],
  [/pressure is starting to build|pressure building now|somebody is going to crack/i, COLOUR, (S) => S.pressureOn || S.danger >= 0.6],
  [/no clear chances yet/i, COLOUR, (S) => S.pressureOn && S.shots(30000) === 0],
  [/end to end|back and forth we go/i, COLOUR, (S) => S.ends],
  [/battle in (the )?midfield|battle for the ball in midfield|living in midfield/i, COLOUR, (S) => S.mid >= 0.6],
  [/in the corners/i, COLOUR, (S) => S.corners >= 2],
  [/pinging around|nobody can settle|nobody can get control|fighting for every single touch|scrappy|bumps and challenges/i, COLOUR, (S) => S.changes >= 3 || S.fifties(8000) >= 1],
  [/possession is going back and forth/i, COLOUR, (S) => S.turnovers(20000) >= 2 || S.changes >= 3],
  [/scrambling for boost/i, COLOUR, (S) => S.spec && S.boost[0] !== null && S.boost[1] !== null && S.boost[0] < 40 && S.boost[1] < 40],
  [/using the walls/i, COLOUR, (S) => S.walls >= 2],
  [/kickoffs have been so even/i, null, (S) => S.kickoffs >= 3 && Math.abs(S.kickWins[0] - S.kickWins[1]) <= 1],
  [/kickoffs have been so important/i, null, (S) => S.kickoffs >= 3],
  [/plenty of time left/i, null, (S) => S.left === null || S.left > 90],
  [/lots of bumps|physical side/i, COLOUR, (S) => S.demos >= 2],
  [/no real danger yet|nothing doing so far|waiting on that first chance|not a lot going on|quiet minute|calm before the storm/i, COLOUR, (S) => S.shotsTotal <= 1 && S.shots(30000) === 0],
  [/lots of touches, not many chances/i, COLOUR, (S) => S.touchCount >= 15 && S.shotsTotal <= 2],
  [/defen[cs]e is holding firm|patient against a defen/i, null, (S) => S.saves(30000) >= 1 || S.pressureOn],
  [/pace of this game is incredible|speed is the name of the game/i, COLOUR, (S) => S.avgSpeed !== null && S.avgSpeed >= 1500],
  [/stealing every boost|boost they're stealing|boost steal|starving the other side|every big boost on that side/i, null, (S) => S.spec && S.steals >= 2],

  // ---- the flow of the play: the last touch, fresh
  [/./, FLOW, (S, ev, c) => { const f = FLOW_WHEN[c.tpl]; return !f || (ev && ev.kind === 'flow' && fresh(ev) && f(ev, S)); }],

  // ---- a touch: a soft one to control it, a light one to knock it on, where it went
  [/good touch|nice control|takes it down|settles it|first touch|soft touch|brings it down|under control|keeps it close|nice little touch/i, set('pbp_touch_g'), (S, ev) => !ev || ev.post < 1100],
  [/takes the pace off/i, set('pbp_touch_g'), (S, ev) => !ev || (ev.post < 1100 && ev.pre - ev.post > 400)],
  [/knocks it on|nudge forward|taps it along|bumps it forward|nudges it past|chips it forward|puts it into space|steers it away|pushes it wide/i, set('pbp_touch_g'), (S, ev) => !ev || ev.post < 1800],
  [/into the corner/i, set('pbp_touch_g'), (S, ev) => !ev || corner(ev)],
  [/turns it back up field/i, set('pbp_touch_g'), (S, ev) => !ev || ev.zone !== 'att'],
  [/clips it into the middle/i, set('pbp_touch_g'), (S, ev) => !ev || (ev.zone === 'att' && Math.abs(ev.x) > 1500)],

  // ---- a pass: where it went
  [/into the middle|centers it|inside pass|feeds it in/i, set('pbp_pass_g'), (S, e) => !!e && e.a > THIRD && Math.abs(e.toX) < 1500 && Math.abs(e.fromX) - Math.abs(e.toX) > 600],
  [/swings it across/i, set('pbp_pass_g'), (S, e) => !!e && e.fromX * e.toX < 0 && Math.abs(e.fromX - e.toX) > 2000],
  [/drops it back/i, set('pbp_pass_g'), (S, e) => !!e && e.forward < -300],
  [/plays it through|threads it through|plays the teammate in|sets it up/i, set('pbp_pass_g'), (S, e) => !!e && e.forward > 300 && e.a > 0],
  [/great vision/i, set('pbp_pass_g'), (S, e) => !!e && (e.forward > 1500 || Math.abs(e.fromX - e.toX) > 2500)],

  // ---- a clear: only "relief" when there was danger; the big ones for a big hit
  [/relief|relieves|danger over|away from danger|out of there|out of trouble|buys them time|pressure is released|clears the danger/i, set('pbp_clear_g', 'pbp_clear', 'bighit_clear', 'r_clear'), (S, e) => !!e && !!e.threat],
  [/out of the box/i, set('pbp_clear_g'), (S, e) => !!e && e.a < -3800],
  [/./, set('bighit_clear'), (S, e) => !!e && e.speed >= 2800],
  [/big clear/i, set('pbp_clear_g', 'pbp_clear', 'r_clear'), (S, e) => !!e && e.speed >= 2600],

  // ---- the quick calls
  [/in the middle|in midfield/i, set('pbp_fifty_g'), (S, e) => !!e && typeof e.y === 'number' && Math.abs(e.y) < THIRD],
  [/caught upfield|caught out the game/i, set('pbp_transition_g', 'pbp_transition', 'r_counter'), (S, e) => !!e && !!e.committed],
  [/look out/i, set('r_skill'), (S, e) => !!e && (e.zone === 'att' || e.a > 0)],
  [/up the field/i, set('pbp_dribble'), (S, e) => !!e && e.gain > 800],
  [/toward goal|flicks it past/i, set('pbp_flick_g'), (S, e) => !!e && e.zone === 'att'],
  [/in the box|in front|crashing|in there/i, set('rebound_g'), (S, e) => !!e && e.a > 3500],
  [/dangerous|attack alive|double tap|pressure building/i, set('aerial'), (S, e) => !!e && e.zone === 'att'],
  [/side wall|along the wall|rides the wall/i, set('pbp_wall_g', 'pbp_wall'), (S, e) => !!e && Math.abs(e.x) > 3600],
  [/carrying it along/i, set('pbp_wall_g'), (S, e) => !!e && e.run >= 2],
  [/high on the wall/i, set('pbp_wall_g'), (S, e) => !!e && e.z > 1000],
  [/keep it alive/i, set('pbp_wall_g'), (S, e) => !!e && e.zone === 'att'],
  [/shot|toward goal/i, set('bighit_attack'), (S, e) => !!e && Math.abs(e.x) < 2200 && e.a > 2400],
  [/intercepted|picked off|cut out/i, set('pbp_turnover_g', 'r_turnover'), (S, e) => !!e && !!e.intercept],
  // a defender who has just won the ball isn't "retreating to the net"; one who has just saved
  // isn't "waiting for the touch"
  [/./, set('pbp_defend_g'), (S, e, c) => !e || !e.kind ? true
    : e.kind === 'turnover' ? /good defending|great challenge|nicely defended|shut down|well read|good defensive read|standing their ground/i.test(c.tpl)
      : e.kind === 'save' ? /good defending|nicely defended|shut down|well read|covering the net|holding the line|staying in front|in position|good defensive read|denying the angle|standing their ground|patient defending|blocks the lane/i.test(c.tpl) : true],
  [/from out there|from distance|from long range|from way out/i, set('shot', 'shot_g'), (S, e) => !!e && e.dist !== null && e.dist !== undefined && e.dist >= 3000],

  // ---- pressure: still on (the ball in their attacking half), and what it looks like
  [/./, PRESSURE, (S) => S.pressureLive],
  [/in front of goal|locked in their end|pinned back|traffic in front/i, PRESSURE, (S) => S.deep >= 3],
  [/another look at goal/i, PRESSURE, (S) => S.pressure && S.shots(10000, S.pressure.team) >= 1],
  [/can't clear it|kept in|won't let it out|keep it in|can't get it out|can't get out|won't let them out|keeping it in the zone|no way out/i, PRESSURE, (S) => S.keptIn],
  [/defen[cs]e is scrambling/i, PRESSURE, (S) => S.keptIn || S.danger >= 0.6],

  // ---- saves: on the line, in front of goal, a big one or a routine one
  [/on the line|off the line|goal line/i, SAVES, (S, e) => !!e && !!e.onLine],
  [/comfortable|dealt with|that's fine/i, set('r_save'), (S, e) => !!e && !e.big],
  [/another save|saved again|another one!/i, set('r_save_again'), (S, e) => !!e && !!e.again],
  [/save after save|they keep coming/i, set('r_save_again'), (S, e) => !!e && (S.saves(20000, e.team) >= 3 || (S.pressureOn && S.pressure.team !== e.team))],
  [/in front of goal|stands tall in net/i, SAVES, (S, e) => !!e && typeof e.toLine === 'number' && e.toLine <= 900],
  [/heading in for sure|should have been a goal|should've been a goal|goal written all over|certain goal|should be in the net|thought that was in/i, SAVES, (S, e) => !!e && !!e.big],
  [/siege|how long can they hold out|keeps on coming|keep knocking|wave after wave/i, set('save_again'), (S, e) => !!e && (S.saves(20000, e.team) >= 3 || (S.pressureOn && S.pressure.team !== e.team))],
  [/easily|routine|never in doubt|comfortable|nothing fancy|expect that save|that's handled|no panic|doing its job|dealt with|got this covered|made that easy|simple, but effective/i, set('save_react_g'), (S, e) => !!e && !e.big],
  [/huge save|what reactions|so close to scoring|brilliant goalkeeping/i, set('save_react_g'), (S, e) => !!e && !!e.big],
  [/another one dealt with|nothing's getting past them/i, set('save_react_g'), (S, e) => !!e && S.saves(30000, e.team) >= 2],

  // ---- off the frame: the bar or a post, never "wide" or "over"
  [/\bbar\b|crossbar/i, BAR, (S, e) => !e || e.kind !== 'bar' || !e.post],
  [/wide|just over|off target|missed/i, set('close_g'), (S, e) => !e || e.kind !== 'bar'],

  // ---- demos: what it does to the play
  [/changes everything|space to work with|opens up the (whole )?field|whole play changes|numbers game|man advantage|could cost them|in this attack|out of the play|out the game/i, DEMO, (S, e) => !!e && (!!e.inEnd || !!e.defender)],
  [/long way back/i, DEMO, (S, e) => !!e && !!e.vAtt],

  // ---- goals: how hard, how it came, what it means
  [/hammered|what a strike|smokes|rocket|power on/i, GOAL, (S, e) => !!e && e.speed >= 2600],
  [/never had a chance|never going to stop|nobody's stopping|nobody was stopping|no chance with that|no chance for the keeper/i, GOAL, (S, e) => !!e && (e.speed >= 2300 || !!(e.bd && e.bd.nobody))],
  [/side-footed|walks it in|easy finish|slotted/i, set('r_goal_calm'), (S, e) => !!e && e.speed < 1800],
  [/they've done it/i, set('r_goal'), (S, e) => !!e && !!e.before && !!e.after && e.before[e.team] <= e.before[1 - e.team] && e.after[e.team] >= e.after[1 - e.team]],
  [/coming from a mile away/i, GOAL, (S, e) => !!e && (e.buildup === 'pressure' || (typeof e.dist === 'number' && e.dist >= 4000))],
  [/left stranded/i, GOAL, (S, e) => !!e && (e.buildup === 'counter' || !!(e.bd && e.bd.nobody))],
  [/dagger/i, GOAL, (S, e) => !!e && !!e.after && (e.after[e.team] - e.after[1 - e.team] >= 2 || (!!e.late && e.after[e.team] > e.after[1 - e.team]))],
  [/needed that|lift them/i, set('goal_celebrate_g'), (S, e) => !!e && !!e.before && (e.before[e.team] < e.before[1 - e.team] || (e.before[e.team] === e.before[1 - e.team] && S.left !== null && S.left <= 120))],
  [/what a time to score/i, set('goal_celebrate_g'), (S, e) => !!e && (!!e.late || !!e.decisive)],
  [/huge goal|that's a big one/i, set('goal_celebrate_g'), (S, e) => !!e && (!!e.decisive || (!!e.after && Math.abs(e.after[0] - e.after[1]) <= 1))],
  [/one clear/i, set('goal_counter_g'), (S, e) => !!e && !!e.clearAt],
  [/overcommit|too many players up|out of position/i, set('goal_counter_g'), (S, e) => !!e && !!e.committed],
  [/all the way|start to finish/i, set('goal_solo_g'), (S, e) => !!e && typeof e.soloFrom === 'number' && e.soloFrom < 0],
  [/beautiful passing|passing move/i, set('goal_team_g'), (S, e) => !!e && !!e.bd && e.bd.passes >= 2],

  // ---- the replay: what the analysis says happened
  [/they were empty|empty tanks|running on empty|boost on the defen|watch the boost/i, ANALYSIS, (S, e) => !!e && !!e.bd && !!e.bd.empty],
  [/small pads on the way in/i, ANALYSIS, (S) => S.spec],
  [/pressure had been building|pressure forced|pressure, pressure|pressure, a boost steal/i, ANALYSIS, (S, e) => !!e && e.buildup === 'pressure'],
  [/patient build|wait, wait/i, ANALYSIS, (S, e) => !!e && !!e.bd && e.bd.ms > 8000 && e.bd.touches >= 4],
  [/few touches|everything about this was quick|quick touch, quick decision/i, ANALYSIS, (S, e) => !!e && !!e.bd && (e.bd.touches <= 3 || e.bd.ms < 5000)],
  [/the pass makes the whole play|perfectly weighted ball/i, ANALYSIS, (S, e) => !!e && (!!e.assister || !!(e.bd && e.bd.passes >= 1))],
  [/read off the wall/i, ANALYSIS, (S, e) => !!e && !!e.wall],
  [/loose ball|challenge just before/i, ANALYSIS, (S, e) => !!e && !!e.fiftyBefore],
  [/pace on that ball|no chance to recover/i, ANALYSIS, (S, e) => !!e && e.speed >= 2200],
  [/open net|empty net|nobody was home|out of position/i, set('an_long'), (S, e) => !!e && !!e.bd && !!e.bd.nobody],

  // ---- a team's colour: what the match says about that team
  [/looked dangerous every time/i, set('color_team'), (S, e) => !!e && (S.teamShots(e.team) >= 3 || S.score[e.team] >= 2)],
  [/need to settle down/i, set('color_team'), (S, e) => !!e && (S.score[e.team] < S.score[1 - e.team] || S.teamShots(e.team) + 2 <= S.teamShots(1 - e.team))],
  [/controlling the tempo|winning the little battles/i, set('color_team'), (S, e) => !!e && S.poss(e.team) >= 0.6],
  [/real confidence|look really sharp/i, set('color_team'), (S, e) => !!e && S.score[e.team] >= S.score[1 - e.team] && S.teamShots(e.team) >= S.teamShots(1 - e.team)],
  [/solid at the back/i, set('color_team'), (S, e) => !!e && S.score[1 - e.team] <= S.score[e.team] && S.score[1 - e.team] <= 2],
  [/pushing high|careful on the counter/i, set('color_team'), (S, e) => !!e && !!S.t && S.t.age < 4000 && S.attackY(e.team, S.t.y) > 0],
  [/growing into this game/i, set('color_team'), (S, e) => !!e && S.shots(60000, e.team) >= 2],
  [/being so patient/i, set('color_team'), (S, e) => !!e && S.chainTeam === e.team && S.chain >= 3],
  [/moving the ball beautifully/i, set('color_team'), (S, e) => !!e && S.passes(30000, e.team) >= 2],
];

function ok(clip, S, ev) {
  const tpl = clip.tpl || clip.text || '';
  for (const [re, cats, test] of RULES) {
    if (cats && !cats.has(clip.cat)) continue;
    if (!re.test(tpl)) continue;
    let pass;
    try { pass = test(S, ev, clip); } catch (e) { pass = false; }
    if (!pass) return false;
  }
  return true;
}

// the match right now, for the rules (from the model and the director's own counts)
function situation(d) {
  const M = d.model, m = M.m, now = d.now();
  const touches = m.touches || [];
  const within = (ms) => touches.filter((t) => now - t.at < ms);
  const r10 = within(10000), r15 = within(15000), r20 = within(20000);
  const last8 = r10.slice(-8);
  let changes = 0;
  for (let i = 1; i < last8.length; i++) if (last8[i].team !== last8[i - 1].team) changes++;
  const lt = m.lastTouch;
  const players = m.players ? [...m.players.values()] : [];
  const score = m.score || [0, 0];
  const teamShots = (t) => players.filter((p) => p.team === t).reduce((a, p) => a + (p.shots || 0), 0);
  const speeds = (m.speeds || []).filter((x) => now - x.at < 10000);
  const pr = m.pressure && m.pressure.active ? m.pressure : null;
  const T = M.tracker;
  const S = {
    now,
    size: m.teamSize || 0,
    spec: !!m.spectator,
    score: score.slice(),
    diff: Math.abs(score[0] - score[1]),
    left: m.time === null || m.time === undefined || m.countsUp ? null : m.time,
    danger: typeof M.danger === 'function' ? M.danger(now) : 0.5,
    attackY: (team, y) => (team === 1 ? -y : y),
    t: lt ? { ...lt, age: now - lt.at } : null,
    changes,
    mid: r10.length >= 3 ? r10.filter((t) => Math.abs(t.y) < THIRD).length / r10.length : 0,
    corners: r15.filter((t) => Math.abs(t.x) > 2400 && Math.abs(t.y) > 3400).length,
    ends: r15.some((t) => t.y > THIRD) && r15.some((t) => t.y < -THIRD),
    walls: r20.filter((t) => t.surface === 'wall').length,
    touchCount: touches.length,
    avgSpeed: speeds.length >= 3 ? speeds.reduce((a, x) => a + x.s, 0) / speeds.length : null,
    kickoffs: m.kickoffs || 0,
    kickWins: m.kickWins || [0, 0],
    demos: (m.demos || []).length,
    shotsTotal: teamShots(0) + teamShots(1),
    teamShots,
    shots: (ms, team) => (d.shots || []).filter((x) => now - x.at < ms && (team === undefined || x.team === team)).length,
    saves: (ms, team) => (d.saves || []).filter((x) => now - x.at < ms && (team === undefined || x.team === team)).length,
    fifties: (ms) => (m.fifties || []).filter((at) => now - at < ms).length,
    turnovers: (ms) => (m.turnovers || []).filter((at) => now - at < ms).length,
    passes: (ms, team) => (m.passes || []).filter((p) => now - p.at < ms && p.team === team).length,
    poss: (team) => (r20.length >= 5 ? r20.filter((t) => t.team === team).length / r20.length : 0.5),
    chain: m.chain ? m.chain.count : 0,
    chainTeam: m.chain ? m.chain.team : -1,
    steals: (d.steals || []).filter((s) => now - s.at < 60000).length,
    boost: T && m.spectator ? [T.teamBoost(0), T.teamBoost(1)] : [null, null],
    pressure: pr,
    pressureOn: !!pr,
  };
  // pressure still on: the ball (last touch, fresh) in the pressing team's attacking half
  S.pressureLive = !!pr && !!lt && now - lt.at < 4000 && S.attackY(pr.team, lt.y) > 0;
  // deep: touches in the pressing team's attacking third in the last 10 s
  S.deep = pr ? r10.filter((t) => S.attackY(pr.team, t.y) > THIRD).length : 0;
  // kept in: the defending team touched it in the last 8 s, and the pressing team got it back in their half
  if (pr) {
    const r8 = within(8000);
    const di = r8.map((t) => t.team).lastIndexOf(1 - pr.team);
    S.keptIn = di >= 0 && r8.slice(di + 1).some((t) => t.team === pr.team && S.attackY(pr.team, t.y) > 0);
  } else S.keptIn = false;
  return S;
}

module.exports = { ok, situation, RULES, FLOW_WHEN };
