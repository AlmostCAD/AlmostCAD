// Round 10 (the drawing-score round of 2026-10-31, engine 1.16): a size label that fits a duct only by its depth is taken
// only from on the duct (or by its leader), never from beside it inside another duct; a branch into a main's elbow,
// straight on from one of its legs, is a tee of three lines; a line's accessories moved a hair by a fresh solve are no
// correction. Made-up geometry and tags, at 1/8" = 1'-0" (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { labelStretches } from '../src/jdtakeoff/engine/ducts.js';
import { teesAtElbows } from '../src/jdtakeoff/engine/exports.js';
import { corrections } from '../src/takeoff/corrections.js';

const ppf = 9;
function stretch(x0, x1, y, wIn) {
  const dPt = (wIn / 12) * ppf;
  const face = (rho) => ({ dir: [1, 0], nrm: [0, 1], rho, u0: x0, u1: x1 });
  return { a: [x0, y], b: [x1, y], dir: [1, 0], nrm: [0, 1], u0: x0, u1: x1, rho: y, theta: 0, wIn, dPt, size: null, bands: [{ faces: [face(y - dPt / 2), face(y + dPt / 2)], rungWalls: [] }] };
}

test('a label fitting a duct only by its depth, written beside it off its walls, is not its size', () => {
  // a new 8" duct along y = 130; "20x7" written 30 points below it, inside an existing 20" duct the reader left out
  const label = { text: '20"x7"', x: 200, y: 100, ang: 0, size: 9.5, at: null };
  const out = labelStretches([stretch(100, 300, 130, 8)], [label], { ptPerFt: ppf });
  assert.equal(out[0].size, null);
  // written on it, the depth still names it (a neck drawn on its side)
  const on = labelStretches([stretch(100, 300, 130, 8)], [{ ...label, y: 131 }], { ptPerFt: ppf });
  assert.deepEqual(on[0].size, { shape: 'rect', w: 20, d: 7 });
  assert.equal(on[0].sizeByDepth, true);
  // and so does a leader ending on it
  const led = labelStretches([stretch(100, 300, 130, 8)], [{ ...label, at: [210, 130] }], { ptPerFt: ppf });
  assert.equal(led[0].size?.w, 20);
  // a label of the duct's own width written beside it is still its size (the side shown)
  const own = labelStretches([stretch(100, 300, 130, 8)], [{ ...label, text: '8"x7"', y: 118 }], { ptPerFt: ppf });
  assert.equal(own[0].size?.w, 8);
});

// design runs (feet)
const run = (id, pts, sizes, start, end, extra = {}) => ({ id, sys: 'RA', pts, sizes, zs: [], start, end, note: '', confidence: 'review', ...extra });

test('a branch into a main\'s elbow, straight on from one leg, makes a tee of three lines', () => {
  // the main: from its riser west 5 ft to a corner, then south 40 ft; the branch comes down from the north into the corner
  const main = run('RA-2', [[45, 110], [40, 110], [40, 150]], [[28, 28], [28, 18]], { k: 'riser', note: 'Duct up' }, { k: 'cap' }, { acc: [{ xy: [43, 110], type: 'damper_sleeve_rect', mark: 'VD' }, { xy: [40, 140], type: 'fire_damper', mark: 'FD' }] });
  const branch = run('RA-1', [[40.02, 110.02], [40, 70]], [[28, 18]], { k: 'tap', on: 'RA-2' }, { k: 'drop', grille: 'D-1' });
  const onRiserLeg = run('RA-3', [[43, 110], [43, 104]], [[8, 8]], { k: 'tap', on: 'RA-2' }, { k: 'cap' });
  const onLongLeg = run('RA-4', [[40, 130], [34, 130]], [[8, 8]], { k: 'tap', on: 'RA-2' }, { k: 'cap' });
  const runs = [main, branch, onRiserLeg, onLongLeg];
  teesAtElbows(runs);
  const by = Object.fromEntries(runs.map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(by).sort(), ['RA-1', 'RA-2', 'RA-2b', 'RA-3', 'RA-4']);
  // the leg in line with the branch keeps the name; the riser leg is a line of its own
  assert.deepEqual(by['RA-2'].pts, [[40, 110], [40, 150]]);
  assert.deepEqual(by['RA-2'].sizes, [[28, 18]]);
  assert.deepEqual(by['RA-2b'].pts, [[45, 110], [40, 110]]);
  assert.deepEqual(by['RA-2b'].sizes, [[28, 28]]);
  assert.equal(by['RA-2b'].start.k, 'riser');
  assert.equal(by['RA-2'].end.k, 'cap');
  // the three ends meet in one tee
  assert.deepEqual(by['RA-1'].start, { k: 'tee', with: ['RA-2', 'RA-2b'] });
  assert.deepEqual(by['RA-2'].start, { k: 'tee', with: ['RA-2b', 'RA-1'] });
  assert.deepEqual(by['RA-2b'].end, { k: 'tee', with: ['RA-2', 'RA-1'] });
  // taps and accessories go with the part they are on
  assert.equal(by['RA-3'].start.on, 'RA-2b');
  assert.equal(by['RA-4'].start.on, 'RA-2');
  assert.deepEqual(by['RA-2b'].acc.map((a) => a.mark), ['VD']);
  assert.deepEqual(by['RA-2'].acc.map((a) => a.mark), ['FD']);
  assert.deepEqual(by['RA-2b'].bbox, [40, 110, 45, 110]);
});

test('a tap on a straight, or into a corner square to both legs, stays a tap', () => {
  const main = () => run('SA-1', [[0, 0], [20, 0], [20, 30]], [[24, 12], [24, 12]], { k: 'open' }, { k: 'cap' });
  // on the straight, away from the corner
  let runs = [main(), run('SA-2', [[10, 0], [10, 8]], [[8, 8]], { k: 'tap', on: 'SA-1' }, { k: 'cap' })];
  teesAtElbows(runs);
  assert.equal(runs.length, 2);
  assert.equal(runs[1].start.k, 'tap');
  // at the corner, but leaving at 45 degrees to both legs (no leg runs on from it)
  runs = [main(), run('SA-3', [[20, 0], [26, -6]], [[8, 8]], { k: 'tap', on: 'SA-1' }, { k: 'cap' })];
  teesAtElbows(runs);
  assert.equal(runs.length, 2);
  assert.equal(runs[1].start.k, 'tap');
});

// a JOB-shaped line (inches) with its accessories
const jobLine = (acc) => ({ id: 'SA-1', sys: 'SA', pts: [[0, 0], [240, 0]], segs: [{ size: { shape: 'rect', w: 12, d: 8 }, z: 100 }], start: { k: 'open' }, end: { k: 'cap' }, acc });
const job = (acc) => ({ runs: [jobLine(acc)], vavs: [], terminals: [] });

test('a line\'s accessories moved a hair by a fresh solve are no correction; moved 6" or more, retyped or taken off, they are', () => {
  const vd = (x) => ({ xy: [x, 0], type: 'damper_sleeve_rect', mark: 'VD' });
  const kinds = (a, b) => corrections(job(a), job(b)).items.filter((i) => i.kind === 'accessory').length;
  assert.equal(kinds([vd(120)], [vd(120.02)]), 0);
  assert.equal(kinds([vd(120)], [vd(124)]), 0);
  assert.equal(kinds([vd(120)], [vd(127)]), 1);
  assert.equal(kinds([vd(120)], [{ ...vd(120), type: 'fire_damper', mark: 'FD' }]), 1);
  assert.equal(kinds([vd(120), vd(200)], [vd(120)]), 1);
  assert.equal(kinds([], []), 0);
});
