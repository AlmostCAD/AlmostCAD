// Tests for AlmostTakeoff's duct runs, round 2 (0.21.0): which wall pairs are ducts, size tags reached through their
// leaders, a runout that stops short of its diffuser, a VAV box found where its scheduled inlet meets it, pieces inside
// fittings, scraps past a duct's end, loose fragments, and a runout's system. Made-up geometry only, at 1/8" = 1'-0"
// (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallsOf, pairWalls, sizeLabelsOf, leaderOfLabel } from '../src/jdtakeoff/engine/ducts.js';
import { linkStretches, chainRuns } from '../src/jdtakeoff/engine/ductgraph.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';

const seg = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });
const bandsOf = (segs) => pairWalls(wallsOf(segs), { minPt: 2.6, maxPt: 48 });
const centres = (bands) => bands.map((b) => Math.abs(Math.round(b.rho * 10) / 10)).sort((a, b) => a - b);

test('wall pairs: a duct between two ducts further off stays a duct; the gap between two ducts side by side does not', () => {
  // an 8" branch (walls 6 points apart, starting and ending together) with a long wall either side of it, each the
  // near wall of another duct: the wide pairs reaching across to them are not ducts, and do not make the branch a gap
  const segs = [
    seg(100, 0, 100, 42), seg(106, 0, 106, 42), // the branch
    seg(60, -60, 60, 160), seg(48, -60, 48, 160), // a 16" duct to the left
    seg(150, -60, 150, 160), seg(162, -60, 162, 160), // a 16" duct to the right
  ];
  const c = centres(bandsOf(segs));
  assert.ok(c.includes(103), `the branch is a duct (${c})`);
  assert.ok(c.includes(54) && c.includes(156), 'the ducts either side are ducts');
  assert.ok(!c.some((x) => Math.abs(x - 80) < 1 || Math.abs(x - 128) < 1), 'the wide pairs across to them are not');
  // two 12" ducts side by side, 4 points apart, running together: the gap between them is no duct
  const two = [seg(0, 0, 0, 100), seg(9, 0, 9, 100), seg(13, 0, 13, 100), seg(22, 0, 22, 100)];
  assert.deepEqual(centres(bandsOf(two)), [4.5, 17.5]);
  // the same, one wall of the first broken by a tap's opening: its pieces together still stand between, so no
  // phantom duct from the first's far wall to the second's near wall
  const tapped = [seg(0, 0, 0, 100), seg(9, 0, 9, 45), seg(9, 55, 9, 100), seg(13, 0, 13, 100), seg(22, 0, 22, 100)];
  const c2 = centres(bandsOf(tapped));
  assert.ok(c2.includes(4.5) && c2.includes(17.5) && !c2.includes(6.5), `${c2}`);
});

test('size tags: two on one line are two; a tag reached by its leader, not by the next tag\'s leader beside it', () => {
  const words = (list) => list.map(([t, x0, x1]) => ({ t, x0, x1, y0: 96, y1: 104 }));
  const lines = [
    { t: '14"x12" 12"x12"', words: words([['14"x12"', 200, 230], ['12"x12"', 236, 266]]), x0: 200, x1: 266, y0: 96, y1: 104, cx: 233, cy: 100, ang: 0, size: 8 },
    { t: '8"x8"', words: words([['8"x8"', 400, 420]]), x0: 400, x1: 420, y0: 96, y1: 104, cx: 410, cy: 100, ang: 0, size: 8 },
  ];
  // the 8"x8" tag's leader leaves it level with its text; another tag's leader (an air device's arrow) starts beside
  // it 7 points lower and is longer
  const segs = [seg(399, 100, 300, 105), seg(399, 93, 250, 80)];
  const index = new SegIndex(segs);
  const labels = sizeLabelsOf(lines, { region: [0, 0, 1000, 1000], segs, index });
  assert.deepEqual(labels.map((l) => l.text), ['14"x12"', '12"x12"', '8"x8"']);
  assert.deepEqual(labels[2].at, [300, 105], 'the 8"x8" tag points where its own leader ends');
  assert.equal(labels[0].at, null, 'no leader: the tag sits on its duct');
  // a line through the text is no leader
  assert.equal(leaderOfLabel([0, 0, 20, 8], [seg(-5, 4, 25, 4)], new SegIndex([seg(-5, 4, 25, 4)])), null);
});

// a hand-made plan view: stretches with their ends, the runs the engine chained from them, the devices
const ppf = 9;
const st = (a, b, wIn, size = null, extra = {}) => ({ a, b, wIn, dPt: (wIn / 12) * ppf, size, sizeFrom: size ? 'label' : undefined, ...extra });
const dev = (letter, cx, cy) => ({ letter, cx, cy, x0: cx - 9, y0: cy - 9, x1: cx + 9, y1: cy + 9, cfm: 250, how: 'leader', flags: [], diag: 'x' });
const AIR = { B: { service: 'SA', neckIn: 8, faceIn: { w: 24, d: 24 } }, D: { service: 'RA', neckIn: null, faceIn: { w: 24, d: 24 } } };
const planOf = (stretches, runs, devices = [], vavs = []) => ({
  page: 2, sheet: 'M-101', view: { title: 'FLOOR PLAN', scale: '1/8" = 1\'-0"' }, ptPerFt: ppf, region: [0, 0, 2000, 2000],
  flags: [], rooms: [], tags: [], vavs, devices, stretches, runs,
});
const takeoff = (plan, vav = []) => designTakeoff({ airTypes: AIR, takeoffSchedules: { vav } }, plan, { file: 'x.pdf' });

test('a runout that stops short of its diffuser: bound to it ahead within three feet, at its neck when drawn that wide', () => {
  const R12 = { shape: 'rect', w: 12, d: 10 };
  const plan = planOf(
    [
      st([0, 300], [200, 300], 12, R12, { sys: 'RA', sysFrom: undefined }), // the branch (its system carried from a mislink)
      st([100, 300], [100, 235], 8), // a runout down, ending 16 points (under 2 ft) short of a B (8" neck)
      st([200, 300], [200, 235], 12), // a runout drawn 12": not the neck
      st([300, 300], [300, 235], 8), // a runout with the B to one side, not ahead
      st([400, 300], [400, 235], 8), // two Bs about as near: left to check
    ],
    [
      { stretches: [0], parts: [[0]], pts: [[0, 300], [200, 300]], sizes: [R12], start: { kind: 'cap' }, end: { kind: 'cap' } },
      { stretches: [1], parts: [[1]], pts: [[100, 300], [100, 235]], sizes: [null], start: { kind: 'tap', stretch: 0 }, end: { kind: 'open' } },
      { stretches: [2], parts: [[2]], pts: [[200, 300], [200, 235]], sizes: [null], start: { kind: 'tap', stretch: 0 }, end: { kind: 'cap' } },
      { stretches: [3], parts: [[3]], pts: [[300, 300], [300, 235]], sizes: [null], start: { kind: 'tap', stretch: 0 }, end: { kind: 'open' } },
      { stretches: [4], parts: [[4]], pts: [[400, 300], [400, 235]], sizes: [null], start: { kind: 'tap', stretch: 0 }, end: { kind: 'open' } },
    ],
    [dev('B', 100, 210), dev('B', 200, 210), dev('B', 330, 228), dev('B', 390, 214), dev('B', 410, 214)],
  );
  const d = takeoff(plan);
  const run = (i) => d.runs.find((x) => x.src === i);
  assert.deepEqual(run(1).sizes, [[8]], 'the runout is the B\'s 8" neck');
  assert.equal(run(1).confidence, 'confirmed');
  assert.match(run(1).note, /B device's neck/);
  assert.equal(run(1).end.k, 'drop');
  assert.equal(run(1).sys, 'SA', 'a runout to a supply diffuser is supply, whatever was carried along');
  assert.equal(run(2).confidence, 'review', 'drawn 12" to an 8" neck: to check');
  assert.equal(run(3).confidence, 'review', 'the B is off to one side');
  assert.equal(run(4).confidence, 'review', 'two Bs about as near');
  const t = d.terminals.find((x) => x.src === 0);
  assert.equal(t.confidence, 'confirmed');
});

test('a VAV box\'s inlet with no size label is the scheduled inlet where drawn that wide; fittings and end collars take their neighbour\'s size', () => {
  const R16 = { shape: 'rect', w: 16, d: 12 }, R10 = { shape: 'rect', w: 10, d: 8 };
  const plan = planOf(
    [
      st([0, 500], [200, 500], 16, R16), // a main
      st([100, 500], [100, 410], 10), // the inlet down to the box, drawn 10"
      st([100, 400], [100, 300], 16, R16), // the outlet
      st([100, 300], [100, 288], 12), // a piece inside a transition (a foot and a third), unlabelled
      st([100, 288], [100, 150], 10, R10), // the outlet goes on, 10x8
      st([100, 150], [110, 150], 10), // and its collar at a tap (a foot), unlabelled
    ],
    [
      { stretches: [1], parts: [[1]], pts: [[100, 500], [100, 410]], sizes: [null], start: { kind: 'tap', stretch: 0 }, end: { kind: 'vav', vav: { tag: 'VAV-1', x: 100, y: 405 } } },
      { stretches: [2, 3, 4, 5], parts: [[2], [3], [4], [5]], pts: [[100, 400], [100, 300], [100, 288], [100, 150], [110, 150]], sizes: [R16, null, R10, null], start: { kind: 'vav', vav: { tag: 'VAV-1', x: 100, y: 405 } }, end: { kind: 'tap', stretch: 0 } },
    ],
    [], [{ tag: 'VAV-1', x: 120, y: 405, box: { x: 100, y: 405 }, label: [110, 400, 140, 410] }],
  );
  const d = takeoff(plan, [{ tag: 'VAV-1', inlet_dia_in: 10, cooling_cfm_max: 800 }]);
  const inlet = d.runs.find((x) => x.end.k === 'vav_in');
  assert.deepEqual(inlet.sizes, [[10]]);
  assert.equal(inlet.confidence, 'confirmed');
  assert.match(inlet.note, /VAV-1 inlet/);
  const out = d.runs.find((x) => x.start.k === 'vav_out');
  assert.deepEqual(out.sizes, [[16, 12], [10, 8], [10, 8], [10, 8]], 'the piece in the transition and the collar take a neighbour\'s size');
  assert.equal(out.confidence, 'confirmed');
});

test('a narrow scrap past a capped end is left off its run; pieces joined to nothing under 2 feet are left out, counted', () => {
  const S = (a, b, wIn, size = null) => ({ a, b, wIn, dPt: (wIn / 12) * ppf, size, dir: [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])], vav: null });
  const R36 = { shape: 'oval', w: 36, d: 28 };
  const stretches = [S([0, 100], [200, 100], 36, R36), S([200, 100], [210, 100], 12), S([500, 100], [510, 100], 4)];
  const joint = { kind: 'joint', from: { s: 0, w: 'b' }, to: { s: 1, w: 'a' }, at: [200, 100] };
  const links = new Map([['0a', { kind: 'cap', from: { s: 0, w: 'a' }, to: null, at: [0, 100] }], ['0b', joint], ['1a', joint], ['1b', { kind: 'cap', from: { s: 1, w: 'b' }, to: null, at: [210, 100] }],
    ['2a', { kind: 'open', from: { s: 2, w: 'a' }, to: null, at: [500, 100] }], ['2b', { kind: 'open', from: { s: 2, w: 'b' }, to: null, at: [510, 100] }]]);
  const runs = chainRuns(stretches, [...new Set(links.values())], (s, w) => links.get(`${s}${w}`) || null);
  const main = runs.find((r) => r.stretches.includes(0));
  assert.deepEqual(main.trimmed, [1], 'the 12" scrap past the 36" main\'s end is off the run');
  assert.deepEqual(main.pts, [[0, 100], [200, 100]]);
  assert.deepEqual(main.sizes, [R36]);
  // the loose 4" piece is no duct of the takeoff, and the takeoff says so
  const plan = planOf(stretches, runs);
  const d = takeoff(plan);
  assert.equal(d.runs.length, 1);
  assert.ok(d.flags.some((f) => /^1 short piece of double line \(under 2 ft, joined to nothing\) left out/.test(f)), d.flags.join(' | '));
});

test('a VAV box with no casing found is where a duct as wide as its scheduled inlet runs into something wider', () => {
  const S = (a, b, wIn) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const nrm = [-dir[1], dir[0]];
    const u0 = dir[0] * a[0] + dir[1] * a[1], u1 = dir[0] * b[0] + dir[1] * b[1];
    return { a, b, dir, nrm, u0, u1, rho: nrm[0] * a[0] + nrm[1] * a[1], theta: Math.atan2(dir[1], dir[0]), wIn, dPt: (wIn / 12) * ppf, size: null, vav: null };
  };
  // a 12" inlet down into a box drawn as wide as its 16" outlet (one double line): no short casing to find
  const stretches = [S([100, 600], [100, 450], 12), S([100, 450], [100, 200], 16)];
  const vavs = [{ tag: 'VAV-2', x: 80, y: 470 }];
  const { links } = linkStretches(stretches, { boxless: vavs, vavInlets: new Map([['VAV-2', 12]]), ptPerFt: ppf });
  assert.equal(links.filter((l) => l.kind === 'vav').length, 2, 'the run is cut at the box');
  assert.deepEqual(vavs[0].box && [vavs[0].box.x, vavs[0].box.y, vavs[0].box.at], [100, 450, 'inlet']);
});
