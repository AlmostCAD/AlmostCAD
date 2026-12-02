// Round 11 (engine 1.17: the engine matches the shop drawings): a runout is round at its
// diffuser's neck with about 2 feet of flex into the diffuser (the hard pipe keeps a 2-foot stick past the main's wall), a
// diffuser is never fed off another diffuser's runout, and a box only the open-ended duct's row fits by size, drawn into a
// real diffuser, is no device. Made-up runs and devices, in feet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flexBack, connectTerminals, RUNOUT_FLEX_FT } from '../src/jdtakeoff/engine/exports.js';
import { dropOpenEndBySize } from '../src/jdtakeoff/engine/tags.js';

test('a runout\'s hard pipe stops 2 ft short of its diffuser, keeping a stick past the main\'s wall', () => {
  assert.equal(RUNOUT_FLEX_FT, 2);
  // out 6 ft and down 7 ft to the diffuser's middle: the end walks back up the last leg
  assert.deepEqual(flexBack([[0, 0], [6, 0], [6, -7]], [6, -7]), [[0, 0], [6, 0], [6, -5]]);
  // a last leg shorter than the cut: the corner goes too, the end on the leg before it
  assert.deepEqual(flexBack([[0, 0], [6, 0], [6, -1]], [6, -1]), [[0, 0], [5, 0]]);
  // an end already 2 ft or more from the diffuser stays where the drawing stops it
  assert.deepEqual(flexBack([[0, 0], [5, 0]], [8, 0]), [[0, 0], [5, 0]]);
  // close to its main: the pipe keeps the main's half width and a 2-foot stick, the flex is shorter
  assert.deepEqual(flexBack([[0, 0], [3.9, 0]], [3.9, 0], 2, 2.67), [[0, 0], [2.67, 0]]);
  // too short for any: only the spin-in's point (the flex straight off it)
  assert.deepEqual(flexBack([[0, 0], [1.5, 0]], [1.6, 0]), [[0, 0]]);
  // no diffuser point: unchanged
  assert.deepEqual(flexBack([[0, 0], [4, 0]], null), [[0, 0], [4, 0]]);
});

const run = (id, pts, sizes, start, end, extra = {}) => ({ id, sys: 'SA', pts, sizes, start, end, confidence: 'confirmed', note: '', ...extra });
const B = { service: 'SA', type: 'DIFFUSER', faceIn: { w: 24, d: 24 }, neckIn: 8, neck: { shape: 'round', w: 8, d: 8 } };
const A = { service: 'SA', type: 'DIFFUSER', faceIn: { w: 24, d: 24 }, neckIn: 6, neck: { shape: 'round', w: 6, d: 6 } };

test('a runout made its diffuser\'s feed: round pipe to 2 ft short, the flex the rest', () => {
  // a 16" main along x = 0; an 8" runout 10 ft east to its diffuser's middle
  const runs = [run('SA-1', [[0, -20], [0, 20]], [[16, 10]], { k: 'open' }, { k: 'cap' }), run('SA-2', [[0, 0], [10, 0]], [[8]], { k: 'tap', on: 'SA-1' }, { k: 'drop', grille: 'B-1' })];
  const terminals = [{ tag: 'B-1', type: 'B', sys: 'SA', xy: [10, 0] }];
  const out = connectTerminals(runs, terminals, { B });
  assert.deepEqual(terminals[0].feed, { run: 'SA-1', tap: [0, 0], path: [[8, 0]] });
  assert.deepEqual(out.runouts.map((r) => r.id), ['SA-2']);
});

test('a round runout kept a run (it passes under another duct) ends 2 ft short with the flex on its end', () => {
  const runs = [
    run('SA-1', [[0, -20], [0, 20]], [[18, 10]], { k: 'open' }, { k: 'cap' }),
    run('SA-9', [[5, -20], [5, 20]], [[18]], { k: 'open' }, { k: 'cap' }),
    run('SA-2', [[0, 3], [6.5, 3], [6.5, -4]], [[6], [6]], { k: 'tap', on: 'SA-1' }, { k: 'drop', grille: 'A-2', under: 'SA-9' }),
  ];
  const terminals = [{ tag: 'A-2', type: 'A', sys: 'SA', xy: [6.5, -4] }];
  const out = connectTerminals(runs, terminals, { A });
  const r = out.runs.find((x) => x.id === 'SA-2');
  assert.deepEqual(r.pts, [[0, 3], [6.5, 3], [6.5, -2]]);
  assert.deepEqual(terminals[0].feed, { run: 'SA-2', tap: [6.5, -2], path: [], atEnd: 'end', flex: true });
  assert.equal(r.end.k, 'cap');
});

test('a diffuser beside its main is fed off the main on its own spin-in, never off the next diffuser\'s runout', () => {
  // the main along x = 0; a round runout kept a run (a duct passes over it) to B-6 at (9, 0); A-2 sits at (2, 1.2), right
  // beside the runout's start and 2 ft from the main
  const runs = [
    run('SA-5', [[0, -20], [0, 20]], [[16, 10]], { k: 'open' }, { k: 'cap' }),
    run('RA-1', [[5, -5], [5, 5]], [[14, 14]], { k: 'open' }, { k: 'cap' }, { sys: 'RA' }),
    run('SA-20', [[0, 0], [9, 0]], [[8]], { k: 'tap', on: 'SA-5' }, { k: 'drop', grille: 'B-6' }),
  ];
  const terminals = [{ tag: 'B-6', type: 'B', sys: 'SA', xy: [9, 0] }, { tag: 'A-2', type: 'A', sys: 'SA', xy: [2, 1.2] }];
  connectTerminals(runs, terminals, { A, B });
  assert.equal(terminals[0].feed.run, 'SA-20');
  assert.equal(terminals[1].feed.run, 'SA-5', `A-2 on the main (${JSON.stringify(terminals[1].feed)})`);
  assert.deepEqual(terminals[1].feed.tap, [0, 1.2]);
});

test('a box only the open-ended duct\'s row fits by size, drawn into a real diffuser, is no device; one of its own stays', () => {
  const types = { B: { service: 'SA' }, X: { service: null, openEnd: true } };
  const box = (x0, y0, x1, y1, extra) => ({ x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, ...extra });
  const diffuser = box(100, 100, 118, 118, { letter: 'B', how: 'leader' });
  const intoIt = box(85, 85, 109, 109, { letter: 'X', how: 'size' }); // a runout's 45-degree end and flex, into the diffuser
  const alone = box(10, 10, 18, 20, { letter: 'X', how: 'size' }); // a box of its own (left as it was read)
  const tagged = box(80, 120, 90, 130, { letter: 'X', how: 'leader' }); // an X tag's own: not by size
  const left = dropOpenEndBySize([diffuser, intoIt, alone, tagged], types);
  assert.deepEqual(left, [diffuser, alone, tagged]);
});
