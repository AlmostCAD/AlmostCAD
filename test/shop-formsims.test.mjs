// SHOP forming simulations (src/shop/sims/rollform.js, rolls.js): the pure helpers behind them. Roll forming: the panel a
// machine runs (sample and piece), the run in time and where the panel is, the section at a stage, the swept ribbon,
// the checks and the edge drawn in the panel. Rolls: the round, the plan (back roll, blank, marks), the strip mesh and
// its winding, the checks and the side view. Every test asserts numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RollFormSim, SAMPLE, SHOW_W, RAMP, LEAD, EXIT, TURN_TIME, TURN_BACK, edgeIdOf, shortLabel, gaugeLabel, endFlanges, panelFor, smoothStage, beadsAcross,
  formPlan, runAt, stationsReached, offsetSection, clipSection, sectionFor, panelRows, ribbonMesh, tipOf, rollformChecks, edgeDrawing,
} from '../src/shop/sims/rollform.js';
import {
  RollsSim, SAMPLE_ROUND, SET_TIME, SET_DROP, roundFor, rolledText, rollsPlan, rollsAt, smallestRound, padPath, stripIndex, stripMesh,
  topOf, pathCapacity, rollsChecks, sideDrawing,
} from '../src/shop/sims/rolls.js';
import { FORMING, rolledPath, backRollFor, roundBlank, stageAlong, smoothstep, profileShape } from '../src/shop/forming.js';

const near = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const nearPt = (p, q, tol = 1e-9, msg = '') => {
  assert.equal(p.length, q.length, `${msg}point size`);
  p.forEach((v, i) => near(v, q[i], tol, `${msg}[${i}] `));
};
const keyed = (rows, key) => rows.find((r) => r.key === key);
// A duct piece as the job flow hands it over.
const duct = (v, o = {}, family = 'rect', extra = {}) => ({ name: 'Duct 1', T: 0.0217, metal: '26 ga Galvanized', duct: { v, def: { family }, o, ...extra } });
const RECT = duct({ W: 30, D: 14, L: 60 }, { endA: 'tdc', endB: 'tdc' });

// ================================================================== roll forming: the panel
test('rollform: which edge a machine forms, the short names, the gauge and the flange count', () => {
  assert.equal(edgeIdOf('tdc'), 'tdc');
  assert.equal(edgeIdOf('pittsburgh'), 'pittsburgh');
  assert.equal(edgeIdOf('edger'), 'male-edge');
  assert.equal(edgeIdOf('beader'), null);
  assert.equal(shortLabel('pittsburgh'), 'Pittsburgh pocket');
  assert.equal(shortLabel('male-edge'), 'Male edge');
  assert.equal(shortLabel('tdc'), 'TDC flange');
  assert.equal(gaugeLabel(0.0276), '24 ga');
  assert.equal(gaugeLabel(0.0217), '26 ga');
  assert.equal(gaugeLabel(0.0478), '18 ga');
  assert.equal(gaugeLabel(0.05), '0.05"');
  assert.equal(gaugeLabel(0.05, (v) => `${v} in`), '0.05 in');
  assert.equal(endFlanges(RECT), 2);
  assert.equal(endFlanges(duct({ W: 1 }, { endA: 'tdf', endB: 'slip' })), 1);
  assert.equal(endFlanges(duct({ W: 1 }, {})), 0);
  assert.equal(endFlanges(null), 0);
});

test('rollform: the sample panel of each machine - blank width = body + the edge allowance', () => {
  assert.deepEqual(SAMPLE, { W: 20, D: 0, L: 48, ga: 24, material: 'galvanized' });
  const tdc = panelFor('tdc'), pit = panelFor('pittsburgh'), edge = panelFor('edger'), bead = panelFor('beader');
  for (const p of [tdc, pit, edge, bead]) {
    assert.equal(p.source, 'sample');
    assert.equal(p.gauge, '24 ga');
    near(p.T, 0.0276, 1e-9);
    assert.equal(p.note, '');
  }
  // TDC forms the END edge: the panel runs along W + D (20 + 0) with its 48" length across, one flange allowance wider
  near(tdc.allowance, 1.875); near(tdc.across, 49.875); near(tdc.along, 20); assert.equal(tdc.flanges, 1); near(tdc.body, 48);
  // Pittsburgh and the edger: the long edge runs along the feed, one side across
  near(pit.allowance, 1.0625); near(pit.across, 21.0625); near(pit.along, 48); assert.equal(pit.flanges, 0);
  near(edge.allowance, 0.3125); near(edge.across, 20.3125); near(edge.along, 48);
  // the beader: W across, L along, no allowance, two beads a third and two thirds across
  near(bead.allowance, 0); near(bead.across, 20); near(bead.along, 48); assert.equal(bead.edge, null);
  assert.equal(bead.beads.length, 2);
  near(bead.beads[0].y, 20 / 3); near(bead.beads[1].y, 40 / 3);
  assert.equal(pit.beads, null);
  assert.throws(() => panelFor('plasma'), /not a roll former/);
});

test('rollform: the panel of a duct piece - its own sizes, gauge and the flanges on both ends', () => {
  const tdc = panelFor('tdc', RECT), pit = panelFor('pittsburgh', RECT), edge = panelFor('edger', RECT), bead = panelFor('beader', RECT);
  for (const p of [tdc, pit, edge, bead]) { assert.equal(p.source, 'piece'); assert.equal(p.name, 'Duct 1'); assert.equal(p.gauge, '26 ga'); near(p.T, 0.0217); }
  // two TDC flanges: 2 x 1 7/8 on the 60" length; the panel runs along W + D = 44
  assert.equal(tdc.flanges, 2); near(tdc.allowance, 3.75); near(tdc.body, 60); near(tdc.across, 63.75); near(tdc.along, 44);
  // the long edges: L plus the flange allowance of each TDC end (60 + 2 x 1.875) along the feed
  near(pit.body, 30); near(pit.across, 31.0625); near(pit.along, 63.75);
  near(edge.across, 30.3125); near(edge.along, 63.75);
  near(bead.across, 30); near(bead.along, 63.75); near(bead.beads[0].y, 10); near(bead.beads[1].y, 20);
  // no TDC ends: a TDC machine still forms one flange; the long edges are L long
  const plain = duct({ W: 30, D: 14, L: 60 }, { endA: 'slip', endB: 'slip' });
  assert.equal(panelFor('tdc', plain).flanges, 1);
  near(panelFor('tdc', plain).across, 61.875);
  near(panelFor('pittsburgh', plain).along, 60);
  // a piece with no D has no end to flange on a TDC machine: the sample runs, with the reason
  const flat = panelFor('tdc', duct({ W: 30, L: 60 }));
  assert.equal(flat.source, 'sample'); assert.match(flat.note, /no panel sizes for this machine/);
});

test('rollform: a round or unsized piece shows the sample with the reason', () => {
  const round = panelFor('edger', duct({ dia: 12, L: 48 }, {}, 'round'));
  assert.equal(round.source, 'sample'); near(round.across, 20.3125);
  assert.match(round.note, /Duct 1 is round duct: this machine forms flat panels, round duct goes through the Rolls\. Showing a sample panel\./);
  const none = panelFor('pittsburgh', { name: 'Bracket', kind: 'sheet' });
  assert.equal(none.source, 'sample'); assert.match(none.note, /Bracket has no panel sizes/);
  assert.equal(panelFor('pittsburgh', null).note, '');
});

// ================================================================== roll forming: the run
test('rollform: smoothStage is stageAlong made smooth - flat before, final after, the same between stations', () => {
  const st = [0, 10, 20];
  near(smoothStage(-20, st), 0);
  near(smoothStage(60, st), 1);
  near(smoothStage(0, st), 0.5 / 3, 1e-12);                   // on a roll the bend is half way through its ramp
  near(smoothStage(10, st), 1.5 / 3, 1e-12);
  near(smoothStage(1, st), (smoothstep(1 / 3 + 0.5)) / 3, 1e-12);
  assert.equal(smoothStage(5, []), 0);
  // half way between two stations (outside both ramps) it holds stageAlong's count of stations passed
  for (const at of [5, 15]) near(smoothStage(at, st), stageAlong(1, { length: 1, travel: at, stations: st }), 1e-12, `at ${at} `);
  assert.ok(smoothStage(4, st) > smoothStage(2, st) - 1e-12);
  assert.ok(smoothStage(9.9, st) <= smoothStage(10.5, st));  // never goes back
  near(smoothStage(2, st, 1), 1 / 3, 1e-12);                  // a shorter ramp is finished sooner
});

test('rollform: formPlan - the travel, the time and a mark where the leading edge reaches a station', () => {
  const p = formPlan({ along: 48, stations: [0, 10, 20], speed: 600 });
  assert.deepEqual(p.rel, [0, 10, 20]);
  assert.equal(p.n, 3); near(p.spacing, 10); near(p.ramp, RAMP); near(p.v, 10); near(p.x0, 0);
  near(p.travel0, -LEAD);
  near(p.travel1, 20 + 48 + EXIT);                            // the trailing end is EXIT past the last station
  near(p.passTime, (74 + 10) / 10);
  near(p.duration, 8.4); assert.equal(p.turn, 0); assert.equal(p.passes, 1);
  assert.deepEqual(p.marks.map((m) => m.label), ['Station 1', 'Station 2', 'Station 3']);
  assert.deepEqual(p.marks.map((m) => Math.round(m.t * 1e9) / 1e9), [1, 2, 3]);
  // the stations need not start at 0: positions are relative to the first
  const q = formPlan({ along: 10, stations: [5], speed: 60 });
  near(q.x0, 5); assert.deepEqual(q.rel, [0]); assert.equal(q.n, 1); near(q.spacing, 0); near(q.ramp, RAMP);
  near(q.duration, (0 + 10 + 10 + 6 + 0) / 1, 1e-9);          // 26 s at 1 in/s: LEAD + along + EXIT
  assert.equal(q.marks[0].label, 'Station 1'); near(q.marks[0].t, 10);
  // a ramp is held to 0.6 of the station spacing
  near(formPlan({ along: 48, stations: [0, 4, 8], speed: 60 }).ramp, 2.4);
});

test('rollform: the beader - a pass per bead with the panel pulled back and turned between', () => {
  const p = formPlan({ along: 48, stations: [0, 10, 20], speed: 600, passes: 2 });
  near(p.turn, TURN_TIME); near(p.passTime, 8.4); near(p.duration, 2 * 8.4 + TURN_TIME);
  assert.equal(p.marks.length, 6);
  assert.deepEqual(p.marks.map((m) => m.label), ['Bead 1 · Station 1', 'Bead 1 · Station 2', 'Bead 1 · Station 3', 'Bead 2 · Station 1', 'Bead 2 · Station 2', 'Bead 2 · Station 3']);
  near(p.marks[3].t, 8.4 + TURN_TIME + 1, 1e-9);
  assert.deepEqual(p.marks.map((m) => m.pass), [0, 0, 0, 1, 1, 1]);
  // feeding the first bead
  assert.deepEqual(runAt(p, 3), { pass: 0, travel: 20, phase: 'feed' });
  // after the first pass: pulled back (the travel falls to the start), then turned and waiting
  const back = runAt(p, 8.4 + 0.5 * TURN_TIME);
  assert.equal(back.phase, 'back'); assert.equal(back.pass, 0);
  assert.ok(back.travel < p.travel1 && back.travel > p.travel0);
  const k = smoothstep((0.5 * TURN_TIME) / TURN_TIME / TURN_BACK);
  near(back.travel, p.travel1 + (p.travel0 - p.travel1) * k, 1e-9);
  assert.deepEqual(runAt(p, 8.4 + 0.9 * TURN_TIME), { pass: 1, travel: -LEAD, phase: 'turn' });
  assert.deepEqual(runAt(p, 8.4 + TURN_TIME + 3), { pass: 1, travel: 20, phase: 'feed' });
  const last = runAt(p, p.duration);
  assert.equal(last.pass, 1); assert.equal(last.phase, 'feed'); near(last.travel, p.travel1, 1e-9);
});

test('rollform: runAt holds to the run and stationsReached counts the stations the leading edge has passed', () => {
  const p = formPlan({ along: 48, stations: [0, 10, 20], speed: 600 });
  assert.deepEqual(runAt(p, -5), { pass: 0, travel: -LEAD, phase: 'feed' });
  near(runAt(p, 1e9).travel, p.travel1, 1e-9); assert.equal(runAt(p, 1e9).phase, 'feed');
  assert.deepEqual(runAt(p, NaN), { pass: 0, travel: -LEAD, phase: 'feed' });
  near(runAt(p, 4.2).travel, 32);
  assert.equal(stationsReached(p, -1), 0);
  assert.equal(stationsReached(p, 0), 1);
  assert.equal(stationsReached(p, 9.9), 1);
  assert.equal(stationsReached(p, 10), 2);
  assert.equal(stationsReached(p, 25), 3);
  // the marks are exactly where the count goes up
  for (const m of p.marks) {
    assert.equal(stationsReached(p, runAt(p, m.t).travel), m.station, m.label);
    assert.equal(stationsReached(p, runAt(p, m.t - 0.01).travel), m.station - 1, m.label);
  }
});

// ================================================================== roll forming: sections and the ribbon
test('rollform: offsetSection offsets to the left with mitred corners', () => {
  nearPt(offsetSection([[0, 0], [10, 0]], 0.5)[1], [10, 0.5]);
  const c = offsetSection([[0, 0], [10, 0], [10, 10]], 1);          // up on the left of a +y travel; a corner turning left
  nearPt(c[0], [0, 1]); nearPt(c[1], [9, 1]); nearPt(c[2], [9, 10]);
  const r = offsetSection([[0, 0], [10, 0], [10, 10]], -1);          // the other side: the mitre goes out
  nearPt(r[0], [0, -1]); nearPt(r[1], [11, -1]); nearPt(r[2], [11, 10]);
  // a fold not yet closed (two points on top of each other) takes the normal of its neighbour
  const z = offsetSection([[0, 0], [0, 0], [5, 0]], 1);
  assert.equal(z.length, 3); nearPt(z[0], [0, 1]); nearPt(z[1], [0, 1]); nearPt(z[2], [5, 1]);
  assert.equal(offsetSection([[3, 4]], 1).length, 1);
  assert.ok(offsetSection([[0, 0], [10, 0], [0, 0.0001]], 1).every((p) => p.every(Number.isFinite)));   // a hairpin never blows up
});

test('rollform: clipSection cuts the flat body and keeps the point count', () => {
  const s = [[-10, 0], [-5, 0], [0, 0], [5, 1]];
  assert.deepEqual(clipSection(s, -7), [[-7, 0], [-5, 0], [0, 0], [5, 1]]);
  assert.deepEqual(clipSection(s, -12), s);                          // nothing to cut
  assert.deepEqual(clipSection(s, -10), s);
  assert.deepEqual(clipSection(s, -5), [[-5, 0], [0, 0], [5, 1]]);     // on a point: the point stays, the ones before go
  const slope = clipSection([[0, 0], [10, 5]], 4);
  nearPt(slope[0], [4, 2]); assert.equal(slope.length, 2);
  s[0][0] = 99; assert.notEqual(clipSection(s, -12)[0][0], undefined);
});

test('rollform: sectionFor puts the free edge on the pass line and the sheet on the entry table', () => {
  const fr = { y: -6, z: 36 };
  const pit = panelFor('pittsburgh');
  const a = sectionFor(pit, 0, 0, fr), b = sectionFor(pit, 0, 1, fr);
  assert.equal(a.length, b.length);                                   // the same count at every stage (the sweep needs it)
  nearPt(a[0], [-6 - 21.0625, 36 + 0.0276 / 2], 1e-9);               // the whole blank is drawn (21 1/16" < SHOW_W)
  nearPt(a[a.length - 1], [-6, 36 + 0.0276 / 2], 1e-9);              // flat: the free edge on y = frame.y
  nearPt(b[1], [-6 - 1.0625, 36 + 0.0276 / 2], 1e-9);                // the bend line, allowance in from the free edge
  assert.ok(b[b.length - 1][1] > 36.4);                              // the pocket's lip stands up
  assert.ok(a.every((p) => Math.abs(p[1] - 36.0138) < 1e-9));
  // the male edge: the flange stands 5/16" up at the bend line
  const male = sectionFor(panelFor('edger'), 0, 1, fr);
  nearPt(male[male.length - 1], [-6 - 0.3125, 36 + 0.0138 + 0.3125], 1e-9);
  // a blank wider than SHOW_W is cut at SHOW_W from the pass line, the count unchanged
  const tdc = panelFor('tdc');
  const t0 = sectionFor(tdc, 0, 0, fr), t1 = sectionFor(tdc, 0, 1, fr);
  assert.equal(t0.length, t1.length);
  near(t0[0][0], -6 - SHOW_W); near(t1[0][0], -6 - SHOW_W);
  assert.ok(t1[t1.length - 1][1] > 37);                              // the TDC flange rises 1 1/4"
});

test('rollform: beads across a panel - evenly, never farther apart (or from an edge) than the beading spacing, two at least', () => {
  assert.equal(FORMING.beading.spacing, 12);
  const at = (w) => beadsAcross(w).map((b) => Math.round(b.y * 1e6) / 1e6);
  assert.deepEqual(at(20), [6.666667, 13.333333]);                // the sample: two (one would do, two show the turn)
  assert.deepEqual(at(30), [10, 20]);
  assert.deepEqual(at(36), [12, 24]);
  assert.deepEqual(at(37), [9.25, 18.5, 27.75]);                  // a hair over 36: a third bead keeps them 12" or closer
  assert.deepEqual(at(48), [12, 24, 36]);
  assert.deepEqual(at(60), [12, 24, 36, 48]);
  for (const w of [8, 19, 24, 25, 47.5, 61, 100]) {
    const ys = [0, ...beadsAcross(w).map((b) => b.y), w];
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] <= 12 + 1e-9 || beadsAcross(w).length === 2, `${w}: ${ys}`);
  }
  assert.equal(panelFor('beader', duct({ W: 48, D: 14, L: 60 })).beads.length, 3);
});

test('rollform: the beader section - the smaller side toward the stand, earlier beads stay in', () => {
  const fr = { y: -6, z: 36 };
  const bead = panelFor('beader');
  const p0 = sectionFor(bead, 0, 1, fr);
  assert.equal(p0.length, 6);
  near(p0[0][0], -6 + (20 / 3 - 20), 1e-9);                          // flipped: the 13 1/3" side toward the operator ...
  near(p0[p0.length - 1][0], -6 + 20 / 3, 1e-9);                     // ... the 6 2/3" side reaches toward the stand
  const low = p0.reduce((m, p) => Math.min(m, p[1]), 99);
  near(low, 36 + 0.0138 - 0.125, 1e-9);                              // 1/8" deep
  const p1 = sectionFor(bead, 1, 1, fr), p1flat = sectionFor(bead, 1, 0, fr);
  assert.equal(p1.length, 10); assert.equal(p1flat.length, 10);
  near(p1[p1.length - 1][0], -6 + 20 - 40 / 3, 1e-9);                // pass 2 is not flipped: bead 2 is further than half across
  near(p1.reduce((m, p) => Math.min(m, p[1]), 99), 35.8888, 1e-9);
  assert.equal(p1flat.filter((p) => p[1] < 36).length, 2);          // bead 1 is in, bead 2 not yet
  assert.equal(p1.filter((p) => p[1] < 36).length, 4);
});

test('rollform: panelRows spaces the ribbon rows no wider than the step', () => {
  const r = panelRows(48);
  assert.equal(r.length, 193); assert.equal(r[0], 0); near(r[192], 48); near(r[1] - r[0], 0.25);
  assert.equal(panelRows(1000).length, 701);                          // capped at 700 spans
  assert.deepEqual(panelRows(0.1), [0, 0.1]);
  assert.equal(panelRows(10, { step: 5 }).length, 3);
});

// Normal of triangle t of an indexed mesh.
const triNormal = (pos, idx, t) => {
  const P = (i) => [pos[idx[i] * 3], pos[idx[i] * 3 + 1], pos[idx[i] * 3 + 2]];
  const [a, b, c] = [P(t * 3), P(t * 3 + 1), P(t * 3 + 2)];
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
};

test('rollform: ribbonMesh sweeps the section twice, T apart, the underside wound the other way', () => {
  const T = 0.02;
  const m = ribbonMesh(() => [[0, 0], [10, 0]], [0, 5, 10], T);
  assert.equal(m.rows, 3); assert.equal(m.cols, 2);
  assert.equal(m.positions.length, 3 * 2 * 3 * 2);                   // two surfaces of 6 vertices
  assert.equal(m.indices.length, (3 - 1) * (2 - 1) * 6 * 2);          // 2 quads a surface, 2 triangles a quad, 2 surfaces
  const zs = [...m.positions].filter((_, i) => i % 3 === 2);
  near(Math.max(...zs), T / 2, 1e-6); near(Math.min(...zs), -T / 2, 1e-6);
  near(zs[0], T / 2, 1e-6); near(zs[6], -T / 2, 1e-6);               // top surface first, then the underside
  const n = m.indices.length / 3;
  for (let t = 0; t < n / 2; t++) assert.ok(triNormal(m.positions, m.indices, t)[2] > 0, `top ${t}`);
  for (let t = n / 2; t < n; t++) assert.ok(triNormal(m.positions, m.indices, t)[2] < 0, `under ${t}`);
  // rows that share a section share its offsets: a section made once per shape
  let made = 0;
  const shared = [[0, 0], [10, 0]];
  ribbonMesh(() => { made++; return shared; }, [0, 1, 2, 3], T);
  assert.equal(made, 4 * 2);                                          // sectionAt is asked per row and surface, the offsets once
});

test('rollform: tipOf follows the free edge, or the floor of a bead on the pass line', () => {
  assert.deepEqual(tipOf([[0, 0], [1, 0], [1, 2]]), [1, 2]);
  const sec = sectionFor(panelFor('beader'), 0, 1, { y: -6, z: 36 });
  const tip = tipOf(sec, -6);
  near(tip[0], -6); near(tip[1], 35.8888, 1e-9);
  const flat = tipOf(sectionFor(panelFor('beader'), 0, 0, { y: -6, z: 36 }), -6);
  near(flat[1], 36.0138, 1e-9);
  assert.deepEqual(tipOf([[0, 1], [3, 0]], 50), [50, 1]);              // nothing near the line: the first point's height
});

// ================================================================== roll forming: the checks and the drawing
const STATIONS = Array.from({ length: 11 }, (_, i) => -50 + i * 10);       // 11 stations 10" apart
test('rollform: checks - the gauge against the machine, passed rows included', () => {
  const panel = panelFor('pittsburgh');                                   // 24 ga
  const plan = formPlan({ along: panel.along, stations: STATIONS, speed: 600 });
  const none = rollformChecks({ panel, limit: null, length: 100, plan });
  assert.deepEqual(none.map((r) => r.key), ['gauge', 'allowance', 'length']);
  assert.deepEqual(none.map((r) => r.sev), ['info', 'info', 'ok']);
  assert.equal(none[0].text, 'Thickest sheet not entered in Shop Machines'); assert.equal(none[0].where, 'rolls');
  const ok = keyed(rollformChecks({ panel, limit: 0.0396, length: 100, plan }), 'gauge');
  assert.equal(ok.sev, 'ok'); assert.equal(ok.text, '24 ga is within the thickest sheet this machine takes (20 ga)');
  const exact = keyed(rollformChecks({ panel, limit: 0.0276, length: 100, plan }), 'gauge');
  assert.equal(exact.sev, 'ok');                                          // as thick as the machine takes is fine
  const bad = keyed(rollformChecks({ panel, limit: 0.0217, length: 100, plan }), 'gauge');
  assert.equal(bad.sev, 'error'); assert.equal(bad.where, 'rolls');
  assert.equal(bad.text, '24 ga is thicker than this machine takes (thickest 26 ga)');
  assert.ok(bad.full.length > 20);
});

test('rollform: checks - the allowance the blank carries, in words', () => {
  const one = rollformChecks({ panel: panelFor('pittsburgh'), length: 100, plan: formPlan({ along: 48, stations: STATIONS, speed: 600 }) });
  assert.equal(keyed(one, 'allowance').text, 'The blank is 21.0625" wide: 20" plus 1.0625" for the Pittsburgh pocket');
  assert.equal(keyed(one, 'allowance').sev, 'info');
  const edge = rollformChecks({ panel: panelFor('edger'), length: 100, plan: formPlan({ along: 48, stations: STATIONS, speed: 600 }) });
  assert.equal(keyed(edge, 'allowance').text, 'The blank is 20.3125" wide: 20" plus 0.3125" for the male edge');
  const two = rollformChecks({ panel: panelFor('tdc', RECT), length: 100, plan: formPlan({ along: 44, stations: STATIONS, speed: 600 }) });
  assert.equal(keyed(two, 'allowance').text, 'The blank is 63.75" wide: 60" plus 3.75" for the two TDC flanges');
  const fmt = (v) => `${v} in`;
  assert.equal(keyed(rollformChecks({ panel: panelFor('tdc'), length: 100, plan: formPlan({ along: 20, stations: STATIONS, speed: 600 }), fmt }), 'allowance').text,
    'The blank is 49.875 in wide: 48 in plus 1.875 in for the TDC flange');
  const bead = rollformChecks({ panel: panelFor('beader'), length: 60, plan: formPlan({ along: 48, stations: [0, 36], speed: 600, passes: 2 }), throat: 7 });
  assert.equal(keyed(bead, 'allowance').text, 'A bead takes no edge allowance: the blank stays 20" wide');
});

test('rollform: checks - the length against the stations and the machine', () => {
  const plan = formPlan({ along: 48, stations: STATIONS, speed: 600 });
  const long = keyed(rollformChecks({ panel: panelFor('pittsburgh'), length: 100, plan }), 'length');
  assert.equal(long.sev, 'ok'); assert.equal(long.text, 'The 48" panel is long enough to drive through (stations 10" apart)');
  const past = keyed(rollformChecks({ panel: panelFor('pittsburgh'), length: 40, plan }), 'length');
  assert.equal(past.sev, 'ok'); assert.equal(past.text, 'The 48" panel is longer than the machine (40"): it feeds through');
  const short = keyed(rollformChecks({ panel: { ...panelFor('pittsburgh'), along: 8 }, length: 100, plan }), 'length');
  assert.equal(short.sev, 'warn'); assert.equal(short.where, 'trail');
  assert.equal(short.text, 'The 8" panel is shorter than the 10" between stations: too short to drive through the rolls');
  const one = keyed(rollformChecks({ panel: panelFor('edger'), length: 100, plan: formPlan({ along: 48, stations: [0], speed: 600 }) }), 'length');
  assert.equal(one.text, 'The 48" panel feeds through the one station');
});

test('rollform: checks - the beader panel against the stand\'s throat', () => {
  const panel = panelFor('beader');                                       // beads 6 2/3" and 13 1/3" across a 20" blank
  const plan = formPlan({ along: 48, stations: [0, 36], speed: 600, passes: 2 });
  assert.equal(keyed(rollformChecks({ panel, length: 60, plan }), 'width'), undefined);          // no throat given: no row
  assert.equal(keyed(rollformChecks({ panel: panelFor('pittsburgh'), length: 60, plan, throat: 7 }), 'width'), undefined);
  const ok = keyed(rollformChecks({ panel, length: 60, plan, throat: 7 }), 'width');
  assert.equal(ok.sev, 'ok');
  assert.equal(ok.text, "The panel fits the stand's throat: 6.6667\" reaches past a bead, the stand is 7\" away");
  const tight = keyed(rollformChecks({ panel, length: 60, plan, throat: 5 }), 'width');
  assert.equal(tight.sev, 'warn'); assert.equal(tight.where, 'stand');
  assert.equal(tight.text, "The panel reaches 6.6667\" past a bead toward the stand, but the throat is 5\": it hits the stand");
  const edge = keyed(rollformChecks({ panel: { ...panel, beads: [{ y: 10 }] }, length: 60, plan, throat: 10 }), 'width');
  assert.equal(edge.sev, 'ok');                                           // a bead in the middle: 10" reaches, the throat is 10"
});

// The two polylines of an edge drawing: { guide, part } as arrays of [x, y].
const drawn = (svg) => {
  const pick = (cls) => [...svg.matchAll(new RegExp(`<polyline class="${cls}" points="([^"]*)"`, 'g'))].map((m) => m[1].split(' ').map((p) => p.split(',').map(Number)));
  return { guide: pick('guide')[0], part: pick('part')[0] };
};

test('rollform: edgeDrawing - the finished shape as a guide, the shape now as the part, the allowance dimensioned', () => {
  const pit = panelFor('pittsburgh');
  const done = edgeDrawing(pit, 1), half = edgeDrawing(pit, 0.5), none = edgeDrawing(pit, 0);
  assert.match(done, /^<svg class="shop-svg" viewBox="0 0 300 \d+" role="img"/);
  assert.match(done, /1\.0625" allowance<\/text>/);
  assert.match(edgeDrawing(pit, 1, { fmt: (v) => `${v} in` }), /1\.0625 in allowance<\/text>/);
  assert.deepEqual(drawn(done).part, drawn(done).guide);                  // formed: the part is the guide
  assert.deepEqual(drawn(half).guide, drawn(done).guide);                 // the guide and the scale hold at every stage
  assert.deepEqual(drawn(none).guide, drawn(done).guide);
  const flatY = new Set(drawn(none).part.map((p) => p[1]));
  assert.equal(flatY.size, 1);                                           // not yet formed: a flat line
  assert.ok(new Set(drawn(done).guide.map((p) => p[1])).size > 3);
  assert.equal(drawn(done).part.length, 1 + profileShape('pittsburgh', 1, { T: pit.T }).length);   // the stub of flat body, then the profile
  assert.notDeepEqual(drawn(half).part, drawn(none).part);
});

test('rollform: edgeDrawing stays inside its box for every machine and stage', () => {
  for (const type of ['tdc', 'pittsburgh', 'edger', 'beader']) {
    for (const stage of [0, 0.3, 0.7, 1]) {
      const svg = edgeDrawing(panelFor(type), stage);
      const H = +/viewBox="0 0 300 (\d+)"/.exec(svg)[1];
      assert.ok(H > 30 && H <= 124, `${type} height ${H}`);
      const { guide, part } = drawn(svg);
      for (const [x, y] of [...guide, ...part]) assert.ok(x >= 0 && x <= 300 && y >= 0 && y <= H, `${type} ${stage}: ${x},${y} in 300 x ${H}`);
    }
  }
  const bead = edgeDrawing(panelFor('beader'), 1);
  assert.match(bead, /0\.5" wide, 0\.125" deep<\/text>/);
  assert.ok(!/allowance/.test(bead));
  // the bead is a dip of 1/8" under the flat: the part runs flat, dips, runs flat
  const ys = drawn(bead).part.map((p) => p[1]);
  assert.ok(Math.max(...ys) > Math.min(...ys));
});

// ================================================================== rolls: the round and the plan
const STRAIGHT = { ...duct({ dia: 14, L: 60 }, {}, 'round', { fit: 'roundStraight' }), T: 0.0276, metal: '24 ga Galvanized' };
const ROLLS = { topDia: 3, bottomDia: 3, backDia: 2.5, backAngle: FORMING.rolls.backAngle };

test('both simulations declare their kind, machines and button words', () => {
  assert.deepEqual([RollFormSim.id, RollFormSim.title, RollFormSim.runLabel], ['rollform', 'ROLL FORMING', 'Form an Edge']);
  assert.deepEqual(RollFormSim.types, ['tdc', 'pittsburgh', 'edger', 'beader']);
  assert.deepEqual([RollsSim.id, RollsSim.title, RollsSim.runLabel], ['rolls', 'ROLLS', 'Roll a Round']);
  assert.deepEqual(RollsSim.types, ['rolls']);
  for (const S of [RollFormSim, RollsSim]) assert.equal(Object.getOwnPropertyDescriptor(S.prototype, 'flowSpeed').get.call({}), 4);
});

test('rolls: the sample round and a straight round duct piece', () => {
  assert.deepEqual(SAMPLE_ROUND, { D: 12, L: 48, ga: 26, material: 'galvanized' });
  const s = roundFor(null);
  assert.equal(s.source, 'sample'); assert.equal(s.name, 'Sample round'); near(s.D, 12); near(s.L, 48); near(s.T, 0.0217); assert.equal(s.gauge, '26 ga'); assert.equal(s.note, '');
  const p = roundFor(STRAIGHT);
  assert.equal(p.source, 'piece'); assert.equal(p.name, 'Duct 1'); near(p.D, 14); near(p.L, 60); near(p.T, 0.0276); assert.equal(p.gauge, '24 ga'); assert.equal(p.note, '');
});

test('rolls: any other piece shows the sample with the reason', () => {
  const gore = roundFor({ ...duct({ dia: 14, L: 60 }, {}, 'round', { fit: 'goreElbow' }), name: 'Elbow 1' });
  assert.equal(gore.source, 'sample'); near(gore.D, 12); assert.equal(gore.note, 'Elbow 1 is not a straight round duct. Showing a sample round.');
  const rect = roundFor(RECT);
  assert.equal(rect.source, 'sample'); assert.match(rect.note, /Duct 1 is not a straight round duct/);
  const empty = roundFor({ ...STRAIGHT, duct: { ...STRAIGHT.duct, v: { dia: 14, L: 0 } } });
  assert.equal(empty.source, 'sample');                                   // a round with no length cannot be rolled
  assert.equal(roundFor({ name: 'Bracket', kind: 'sheet' }).source, 'sample');
});

test('rolls: rolledText says how far round in eighths', () => {
  const t = [[0, 'not rolled yet'], [0.01, 'just started'], [0.0625, '1/8 rolled'], [0.13, '1/8 rolled'], [0.25, '1/4 rolled'], [0.37, '3/8 rolled'],
    [0.5, '1/2 rolled'], [0.62, '5/8 rolled'], [0.75, '3/4 rolled'], [0.9, '7/8 rolled'], [0.99, 'almost closed'], [1, 'closed'], [3, 'closed'], [-1, 'not rolled yet'], [NaN, 'not rolled yet']];
  for (const [f, text] of t) assert.equal(rolledText(f), text, `${f}`);
});

test('rolls: the plan - the radius, the blank, where the back roll sits and the marks', () => {
  const plan = rollsPlan({ D: 12, T: 0.0217, speed: 300, backDia: 2.5, backAngle: 30 });
  near(plan.R, 6.01085, 1e-9);                                            // the centre line of the sheet
  near(plan.blank, Math.PI * 12.0217, 1e-9); near(plan.blank, roundBlank(12, { T: 0.0217 }), 1e-12);
  near(plan.v, 5);
  const b = backRollFor(plan.R, { backDiameter: 2.5, backAngle: 30 });
  nearPt([plan.back.x, plan.back.z], [b.x, b.z]);
  nearPt([plan.back.x, plan.back.z], [(plan.R + 1.25) / 2, plan.R - (plan.R + 1.25) * Math.cos(Math.PI / 6)], 1e-9);
  // it starts SET_DROP out along the line from the curl's centre, and comes in
  near(Math.hypot(plan.start.x - plan.back.x, plan.start.z - plan.back.z), SET_DROP, 1e-9);
  near(plan.start.x - plan.back.x, SET_DROP * 0.5, 1e-9); near(plan.start.z - plan.back.z, -SET_DROP * Math.cos(Math.PI / 6), 1e-9);
  near(plan.tSet, SET_TIME); near(plan.tFeed, plan.blank / 5, 1e-9); near(plan.duration, SET_TIME + plan.blank / 5, 1e-9);
  assert.deepEqual(plan.marks.map((m) => m.label), ['Back roll set', 'Quarter', 'Half', 'Three quarters', 'Closed']);
  near(plan.marks[0].t, SET_TIME);
  for (let i = 1; i <= 4; i++) near(plan.marks[i].t, SET_TIME + (plan.tFeed * i) / 4, 1e-9);
  near(plan.marks[4].t, plan.duration, 1e-9);
  // a faster feed shortens the feed, not the setting; a bigger round takes longer
  near(rollsPlan({ D: 12, T: 0.0217, speed: 600, backDia: 2.5, backAngle: 30 }).tFeed, plan.tFeed / 2, 1e-9);
  assert.ok(rollsPlan({ D: 24, T: 0.0217, speed: 300, backDia: 2.5, backAngle: 30 }).duration > plan.duration);
});

test('rolls: rollsAt - the back roll comes in, then the feed runs to the closed round', () => {
  const plan = rollsPlan({ D: 12, T: 0.0217, speed: 300, backDia: 2.5, backAngle: 30 });
  const t0 = rollsAt(plan, 0);
  assert.equal(t0.phase, 'set'); near(t0.fed, 0); nearPt([t0.back.x, t0.back.z], [plan.start.x, plan.start.z]);
  const mid = rollsAt(plan, SET_TIME / 2);                               // smoothstep(0.5) = half way
  assert.equal(mid.phase, 'set');
  nearPt([mid.back.x, mid.back.z], [(plan.start.x + plan.back.x) / 2, (plan.start.z + plan.back.z) / 2], 1e-9);
  const set = rollsAt(plan, SET_TIME);
  assert.equal(set.phase, 'feed'); near(set.fed, 0); near(set.frac, 0); nearPt([set.back.x, set.back.z], [plan.back.x, plan.back.z]);
  const q = rollsAt(plan, plan.marks[1].t);
  near(q.fed, plan.blank / 4, 1e-9); near(q.frac, 0.25, 1e-12); nearPt([q.back.x, q.back.z], [plan.back.x, plan.back.z]);
  near(rollsAt(plan, SET_TIME + 2).fed, 10, 1e-9);                       // 5 in/s
  const end = rollsAt(plan, plan.duration);
  assert.equal(end.phase, 'done'); near(end.fed, plan.blank, 1e-9); near(end.frac, 1);
  assert.deepEqual(rollsAt(plan, 1e9), end);                              // held at the end
  assert.deepEqual(rollsAt(plan, -3), t0);                                // and at the start
  assert.deepEqual(rollsAt(plan, NaN), t0);
});

test('rolls: smallestRound - the diameter at which the back roll touches a pinch roll', () => {
  const d = smallestRound(ROLLS);
  near(d, 7.8341, 1e-3);
  const dist = (D) => {
    const b = backRollFor(D / 2, { backDiameter: 2.5, backAngle: 30 });
    return Math.hypot(b.x, b.z + 1.5);                                    // to the bottom roll's centre, 3" across
  };
  near(dist(d), 1.5 + 1.25, 1e-6);                                        // touching
  assert.ok(dist(d - 0.2) < 2.75 && dist(d + 0.2) > 2.75);                // smaller: runs into it, bigger: clear
  assert.ok(smallestRound({ ...ROLLS, backDia: 4 }) > d);                // a fatter back roll needs a bigger round
  assert.ok(smallestRound({ ...ROLLS, topDia: 2, bottomDia: 2 }) < d);   // slimmer pinch rolls make smaller rounds
});

// ================================================================== rolls: the strip
test('rolls: padPath holds a path to a count by repeating its last point', () => {
  const p = [[0, 0], [1, 1], [2, 1]];
  const q = padPath(p, 6);
  assert.equal(q.length, 6); assert.deepEqual(q.slice(0, 3), p); assert.deepEqual(q.slice(3), [[2, 1], [2, 1], [2, 1]]);
  assert.equal(padPath(p, 3).length, 3); assert.equal(padPath(p, 2).length, 2);
  q[0][0] = 99; assert.equal(p[0][0], 0);                                // a copy
  assert.deepEqual(padPath([], 2), [[0, 0], [0, 0]]);
});

test('rolls: stripIndex - the triangles of a strip of n points (surfaces, sides, ends)', () => {
  for (const n of [2, 3, 10, 162]) {
    const idx = stripIndex(n);
    assert.equal(idx.length, 24 * (n - 1) + 12, `n=${n}`);
    assert.ok(idx.every((v) => v >= 0 && v < 4 * n));
  }
  assert.equal(stripIndex(7), stripIndex(7));                              // kept, the triangles do not change with the path
  assert.notEqual(stripIndex(7).length, stripIndex(8).length);
});

test('rolls: stripMesh of a flat strip - T thick, the width across, every face the right way round', () => {
  const T = 0.02;
  const m = stripMesh([[-10, 0], [0, 0]], T, 48, { z0: 36 });
  assert.equal(m.count, 2); assert.equal(m.positions.length, 4 * 2 * 3); assert.equal(m.indices.length, 36);
  const v = (s, r, j) => [...m.positions.slice(((s * 2 + r) * 2 + j) * 3, ((s * 2 + r) * 2 + j) * 3 + 3)];
  nearPt(v(0, 0, 0), [-10, -24, 36 + T / 2], 1e-5);                       // left (inner), -y edge, trailing end
  nearPt(v(0, 1, 1), [0, 24, 36 + T / 2], 1e-5);
  nearPt(v(1, 0, 0), [-10, -24, 36 - T / 2], 1e-5);                       // right (outer)
  nearPt(v(1, 1, 1), [0, 24, 36 - T / 2], 1e-5);
  const want = [[0, 0, 1], [0, 0, 1], [0, 0, -1], [0, 0, -1], [0, -1, 0], [0, -1, 0], [0, 1, 0], [0, 1, 0], [1, 0, 0], [1, 0, 0], [-1, 0, 0], [-1, 0, 0]];
  want.forEach((w, t) => {
    const n = triNormal(m.positions, m.indices, t);
    const len = Math.hypot(...n);
    assert.ok(len > 0, `triangle ${t} has an area`);
    nearPt(n.map((c) => c / len), w, 1e-6, `triangle ${t} `);
  });
});

test('rolls: stripMesh of a half curl - the inner face looks at the curl\'s centre, the outer one away', () => {
  const R = 6, T = 0.0217, blank = roundBlank(2 * R - T, { T });
  const path = rolledPath({ length: blank, radius: R, fed: blank / 2 });
  const m = stripMesh(path, T, 48, { z0: 36 });
  const n = path.length;
  assert.equal(m.count, n); assert.equal(m.indices.length, 24 * (n - 1) + 12);
  const centre = [0, 36 + R];
  const centroid = (t) => [0, 1, 2].map((k) => [0, 1, 2].reduce((a, c) => a + m.positions[m.indices[t * 3 + c] * 3 + k], 0) / 3);
  let checked = 0;
  for (let j = 2; j < n - 3; j += 3) {
    const base = j * 8;
    for (const [t, side] of [[base, 1], [base + 1, 1], [base + 2, -1], [base + 3, -1]]) {
      const nm = triNormal(m.positions, m.indices, t), c = centroid(t);
      const toCentre = [centre[0] - c[0], 0, centre[1] - c[2]];
      if (j * 0.25 < 0.5 || Math.hypot(toCentre[0], toCentre[2]) < 1) continue;
      const dot = nm[0] * toCentre[0] + nm[2] * toCentre[2];
      if (j * 0.25 > 3.1) { assert.ok(dot * side > 0, `segment ${j} triangle ${t}: ${dot}`); checked++; }
    }
    assert.ok(triNormal(m.positions, m.indices, base + 4)[1] < 0 && triNormal(m.positions, m.indices, base + 5)[1] < 0, `-y side ${j}`);
    assert.ok(triNormal(m.positions, m.indices, base + 6)[1] > 0 && triNormal(m.positions, m.indices, base + 7)[1] > 0, `+y side ${j}`);
  }
  assert.ok(checked > 30);
  // thickness: the inner and outer vertices of one path point are T apart (mitres on the curl make it a hair more)
  const inner = [0, 1, 2].map((k) => m.positions[((0 * 2 + 0) * n + 40) * 3 + k]);
  const outer = [0, 1, 2].map((k) => m.positions[((1 * 2 + 0) * n + 40) * 3 + k]);
  near(Math.hypot(inner[0] - outer[0], inner[2] - outer[2]), T, 1e-4);
  // the leading end faces the way the strip is going, the trailing end back
  const lead = triNormal(m.positions, m.indices, 8 * (n - 1)), trail = triNormal(m.positions, m.indices, 8 * (n - 1) + 2);
  assert.ok(lead[0] < 0 && trail[0] < 0);                                // a half curl ends at the top going -x; it starts going +x, so its start faces -x
});

test('rolls: stripMesh padded to a count keeps its size, the extra points sit on the last', () => {
  const path = rolledPath({ length: 20, radius: 3, fed: 5 });
  const a = stripMesh(path, 0.02, 10, { count: path.length + 20 });
  assert.equal(a.count, path.length + 20); assert.equal(a.positions.length, (path.length + 20) * 12);
  const last = path.length - 1, n = a.count;
  for (let k = 0; k < 3; k++) near(a.positions[(0 * n + last + 7) * 3 + k], a.positions[(0 * n + last) * 3 + k], 1e-6);
  assert.equal(stripMesh(path, 0.02, 10, { count: 2 }).count, path.length);   // never shorter than the path
  assert.ok(a.positions.every(Number.isFinite));
});

test('rolls: topOf finds the top of the curl, pathCapacity covers every path of the feed', () => {
  const R = 6, blank = 2 * Math.PI * R;
  nearPt(topOf(rolledPath({ length: blank, radius: R, fed: 0 })), [0, 0]);          // flat: the pinch
  const half = topOf(rolledPath({ length: blank, radius: R, fed: blank / 2 }));
  near(half[0], 0, 0.3); near(half[1], 2 * R, 1e-6);
  const quarter = topOf(rolledPath({ length: blank, radius: R, fed: blank / 4 }));
  near(quarter[1], R, 1e-6);
  assert.deepEqual(topOf([]), [0, 0]);
  const cap = pathCapacity(blank, R);
  assert.ok(cap >= blank / 0.25);
  for (let k = 0; k <= 400; k++) assert.ok(rolledPath({ length: blank, radius: R, fed: (blank * k) / 400 }).length <= cap, `fed ${k}/400`);
  assert.ok(pathCapacity(100, 20) > pathCapacity(10, 2));
});

// ================================================================== rolls: the checks and the side view
const rollsPlanOf = (D = 12) => rollsPlan({ D, T: 0.0217, speed: 300, backDia: 2.5, backAngle: 30 });

test('rolls: checks - the duct\'s length against the rolls', () => {
  const plan = rollsPlanOf(), smallest = smallestRound(ROLLS);
  const ok = rollsChecks({ round: roundFor(null), rollLength: 48, plan, smallest });
  assert.deepEqual(ok.map((r) => r.key), ['width', 'gauge', 'diameter', 'seam']);
  assert.deepEqual(ok.map((r) => r.sev), ['ok', 'info', 'ok', 'info']);
  assert.equal(ok[0].text, '48" fits the 48" rolls');
  const long = keyed(rollsChecks({ round: roundFor(STRAIGHT), rollLength: 48, plan, smallest }), 'width');
  assert.equal(long.sev, 'error'); assert.equal(long.where, 'rolls');
  assert.equal(long.text, '60" is longer than the 48" rolls — roll it in two pieces');
  assert.ok(long.full.length > 20);
  assert.equal(keyed(rollsChecks({ round: { ...roundFor(null), L: 30 }, rollLength: 48, plan, smallest }), 'width').text, '30" fits the 48" rolls');
  const fmt = (v) => `${v} in`;
  assert.equal(keyed(rollsChecks({ round: roundFor(STRAIGHT), rollLength: 48, plan, smallest, fmt }), 'width').text, '60 in is longer than the 48 in rolls — roll it in two pieces');
});

test('rolls: checks - the gauge against the rolls\' thickest sheet', () => {
  const plan = rollsPlanOf(), round = roundFor(null), smallest = 7.8;       // 26 ga
  const none = keyed(rollsChecks({ round, limit: null, rollLength: 48, plan, smallest }), 'gauge');
  assert.equal(none.sev, 'info'); assert.equal(none.text, 'Thickest sheet not entered in Shop Machines'); assert.equal(none.where, 'rolls');
  const ok = keyed(rollsChecks({ round, limit: 0.0276, rollLength: 48, plan, smallest }), 'gauge');
  assert.equal(ok.sev, 'ok'); assert.equal(ok.text, '26 ga is within the thickest sheet the rolls take (24 ga)');
  assert.equal(keyed(rollsChecks({ round, limit: 0.0217, rollLength: 48, plan, smallest }), 'gauge').sev, 'ok');
  const bad = keyed(rollsChecks({ round: roundFor(STRAIGHT), limit: 0.0217, rollLength: 120, plan, smallest }), 'gauge');
  assert.equal(bad.sev, 'error'); assert.equal(bad.text, '24 ga is thicker than the rolls take (thickest 26 ga)'); assert.equal(bad.where, 'rolls');
});

test('rolls: checks - the diameter against the smallest the rolls make, and the seam', () => {
  const smallest = smallestRound(ROLLS), shown = Math.round(smallest * 1e4) / 1e4;       // the plain format keeps 4 decimals
  const big = keyed(rollsChecks({ round: roundFor(null), rollLength: 48, plan: rollsPlanOf(), smallest }), 'diameter');
  assert.equal(big.sev, 'ok'); assert.equal(big.text, `12" round: the rolls make ${shown}" and up`);
  const small = { ...roundFor(null), D: 6 };
  const tight = keyed(rollsChecks({ round: small, rollLength: 48, plan: rollsPlanOf(6), smallest }), 'diameter');
  assert.equal(tight.sev, 'warn'); assert.equal(tight.where, 'back');
  assert.equal(tight.text, `6" round is below the ${shown}" the rolls make: the back roll hits a pinch roll`);
  const edge = keyed(rollsChecks({ round: { ...small, D: smallest }, rollLength: 48, plan: rollsPlanOf(6), smallest }), 'diameter');
  assert.equal(edge.sev, 'ok');                                            // exactly the smallest is fine
  const seam = keyed(rollsChecks({ round: roundFor(null), rollLength: 48, plan: rollsPlanOf(), smallest }), 'seam');
  assert.equal(seam.sev, 'info'); assert.equal(seam.where, 'seam');
  assert.equal(seam.text, `The blank is ${Math.round(Math.PI * 12.0217 * 1e4) / 1e4}" around: pi x 12.0217", no seam allowance yet`);
  assert.match(seam.full, /seam allowance/);
});

// The numbers of the polyline of a drawing, and the box.
const sideOf = (svg) => {
  const pts = /<polyline class="part" points="([^"]*)"/.exec(svg)[1].split(' ').map((p) => p.split(',').map(Number));
  return { pts, H: +/viewBox="0 0 300 (\d+)"/.exec(svg)[1], circles: [...svg.matchAll(/<circle class="(\w+)" cx="([\d.-]+)" cy="([\d.-]+)" r="([\d.]+)"/g)].map((m) => ({ cls: m[1], cx: +m[2], cy: +m[3], r: +m[4] })) };
};

test('rolls: sideDrawing - three rolls, the strip as far as it is fed, the finished round as a guide', () => {
  const plan = rollsPlanOf(), round = roundFor(null), rolls = { topDia: 3, bottomDia: 3, backDia: 2.5 };
  const svg = sideDrawing(plan, round, rolls, rollsAt(plan, 6));
  assert.match(svg, /^<svg class="shop-svg" viewBox="0 0 300 \d+" role="img"/);
  const { pts, H, circles } = sideOf(svg);
  assert.deepEqual(circles.map((c) => c.cls), ['guide', 'tool', 'tool', 'tool']);
  const [guide, top, bottom, back] = circles;
  near(guide.r / top.r, plan.R / 1.5, 0.02);                              // the guide circle is the curl's radius, the rolls' scale the same
  near(back.r / top.r, 2.5 / 3, 0.02);
  near(bottom.cy - top.cy, 3 * (top.r / 1.5), 0.2);                       // top and bottom 3" apart (centres 1 1/2" + 1 1/2" from the pinch)
  near(top.cx, guide.cx, 0.2); near(bottom.cx, guide.cx, 0.2);            // both on the pinch line
  assert.ok(back.cx > top.cx);                                            // the back roll is past the pinch
  assert.ok(guide.cy < top.cy);                                           // the round stands above the pinch
  assert.match(svg, />Pinch rolls<\/text>/); assert.match(svg, />Back roll<\/text>/);
  assert.ok(H > 100 && H <= 160, `height ${H}`);
  for (const [x, y] of pts) assert.ok(x >= 0 && x <= 300 && y >= 0 && y <= H, `${x},${y} inside 300 x ${H}`);
  assert.ok(pts.every((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]));   // no repeated points
});

test('rolls: sideDrawing grows the curl with the feed and ends on the guide circle', () => {
  const plan = rollsPlanOf(), round = roundFor(null), rolls = { topDia: 3, bottomDia: 3, backDia: 2.5 };
  const at = (t) => sideOf(sideDrawing(plan, round, rolls, rollsAt(plan, t)));
  const a = at(0), h = at(plan.marks[2].t), z = at(plan.duration);
  assert.equal(new Set(a.pts.map((p) => p[1])).size, 1);                  // not fed: a straight line
  const guide = z.circles[0];
  assert.ok(Math.min(...h.pts.map((p) => p[1])) < Math.max(...h.pts.map((p) => p[1])) - 10);
  near(Math.min(...h.pts.map((p) => p[1])), guide.cy - guide.r, 1.5);     // half round: the top of the guide circle
  // closed: every point of the curl sits on the guide circle or on the line in from the left
  const onRing = z.pts.filter((p) => Math.abs(Math.hypot(p[0] - guide.cx, p[1] - guide.cy) - guide.r) < 1.2);
  assert.ok(onRing.length > z.pts.length * 0.8, `${onRing.length} of ${z.pts.length}`);
  const back0 = a.circles[3], back1 = z.circles[3];
  assert.ok(back0.cy > back1.cy);                                         // the back roll starts lower and comes up into place
  // a bigger round and a smaller one both fit the box
  for (const D of [8, 24, 36]) {
    const pl = rollsPlanOf(D);
    const d = sideOf(sideDrawing(pl, { ...round, D }, rolls, rollsAt(pl, pl.duration * 0.6)));
    for (const [x, y] of d.pts) assert.ok(x >= 0 && x <= 300 && y >= 0 && y <= d.H, `${D}": ${x},${y}`);
  }
});

test('the simulations paint only with the viewport colours and keep their words', async () => {
  const fs = await import('node:fs');
  for (const f of ['rollform.js', 'rolls.js']) {
    const src = fs.readFileSync(new URL(`../src/shop/sims/${f}`, import.meta.url), 'utf8');
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src.replace(/\/\/.*$/gm, '')), `${f}: no colour literal`);
    assert.ok(!/\brgba?\(|\bhsla?\(|style\.(color|background)/.test(src), `${f}: no inline colours`);
    assert.ok(!/coming soon|TODO|FIXME/i.test(src), `${f}: no placeholders`);
    assert.ok(!/\bmcp__|remote-devices/.test(src), `${f}: no tool names`);
  }
});
