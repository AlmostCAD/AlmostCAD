// Engine 1.5: a run's system decided down the tree of taps (src/jdtakeoff/engine/systems.js). Hand-built runs in the
// shape settlePlan gives assignSystems: { sysL (its own label's system), sysC (carried), startL / endL (links),
// raw.stretches, lenFt }.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assignSystems, systemConflicts, sysWord } from '../src/jdtakeoff/engine/systems.js';

let n = 0;
const run = (o = {}) => ({ id: `r${++n}`, sysL: null, sysC: null, startL: null, endL: null, raw: { stretches: [n * 10] }, lenFt: o.lenFt ?? 10, ...o });
const tapInto = (r, main) => ({ kind: 'tap', stretch: main.raw.stretches[0] });
const setUp = (runs, { dev = new Map(), vav = new Set() } = {}) => {
  const runOfStretch = new Map();
  for (const r of runs) for (const s of r.raw.stretches) runOfStretch.set(s, r);
  return assignSystems(runs, { runOfStretch, devSys: (r) => dev.get(r) || null, vavLike: (r) => vav.has(r) });
};

test('a branch off a labelled return main is return, whatever its grille is scheduled: flagged, not capped', () => {
  const main = run({ sysL: 'RA', lenFt: 60 });
  const branch = run({ sysC: 'EA' });
  branch.startL = tapInto(branch, main);
  const dev = new Map([[branch, { sys: 'EA', how: 'device' }]]);
  setUp([main, branch], { dev });
  assert.equal(branch.sys, 'RA');
  assert.equal(branch.sysWhy.from, 'main');
  assert.equal(branch.sysMain, main);
  assert.equal(branch.startL.kind, 'tap', 'the tap stays');
  assert.ok(!branch.crossSys);
  assert.match(branch.sysFlags.join(' '), /scheduled exhaust/);
  assert.match(branch.sysFlags.join(' '), /check the tap/);
  assert.equal(branch.sysStrong, 'RA');
  assert.deepEqual(systemConflicts([main, branch]), []);
});

test('a branch two taps down still takes the labelled main at the top of its chain', () => {
  const main = run({ sysL: 'RA', lenFt: 60 });
  const mid = run();
  const leaf = run();
  mid.startL = tapInto(mid, main);
  leaf.endL = tapInto(leaf, mid);
  setUp([main, mid, leaf]);
  assert.equal(mid.sys, 'RA');
  assert.equal(leaf.sys, 'RA');
  assert.equal(leaf.sysMain, main);
});

test('two labelled systems meeting at a tap: the join was misread, the end is capped to check', () => {
  const main = run({ sysL: 'SA', lenFt: 40 });
  const riser = run({ sysL: 'RA', lenFt: 9 });
  riser.startL = tapInto(riser, main);
  setUp([main, riser]);
  assert.equal(riser.sys, 'RA');
  assert.equal(riser.sysWhy.from, 'label');
  assert.equal(riser.startL.kind, 'cap');
  assert.equal(riser.startL.crossSys, main);
  assert.ok(riser.crossSys);
});

test('a run with its own label keeps it, and a tapped branch of it follows the label', () => {
  const main = run({ sysL: 'EA', lenFt: 30 });
  const b = run({ sysC: 'SA' });
  b.startL = tapInto(b, main);
  setUp([main, b]);
  assert.equal(main.sys, 'EA');
  assert.equal(b.sys, 'EA');
  assert.match(b.sysFlags.join(' '), /carried supply/);
});

test('no label up the chain: the scheduled device decides, else the symbol', () => {
  const r = run();
  setUp([r], { dev: new Map([[r, { sys: 'EA', how: 'device' }]]) });
  assert.equal(r.sys, 'EA');
  assert.equal(r.sysWhy.from, 'device');
  assert.equal(r.sysStrong, 'EA');
  const s = run();
  setUp([s], { dev: new Map([[s, { sys: 'RA', how: 'symbol' }]]) });
  assert.equal(s.sys, 'RA');
  assert.equal(s.sysWhy.from, 'symbol');
  assert.equal(s.sysStrong, null, 'a symbol alone is weak');
});

test('an unlabelled main with no device of its own takes the vote of the tree hanging on it', () => {
  const main = run({ lenFt: 50 });
  const a = run(), b = run(), c = run();
  for (const x of [a, b, c]) x.startL = tapInto(x, main);
  const dev = new Map([[a, { sys: 'RA', how: 'device' }], [b, { sys: 'RA', how: 'device' }], [c, { sys: 'SA', how: 'symbol' }]]);
  setUp([main, a, b, c], { dev });
  assert.equal(main.sys, 'RA');
  assert.equal(main.sysWhy.from, 'tree');
  assert.equal(c.sys, 'RA', 'the branch with only a symbol follows the tree too');
  assert.equal(c.sysWhy.from, 'tree');
  assert.equal(a.sysWhy.from, 'device');
});

test('a VAV box\'s inlet and outlet are supply whatever was carried', () => {
  const r = run({ sysC: 'RA' });
  setUp([r], { vav: new Set([r]) });
  assert.equal(r.sys, 'SA');
  assert.equal(r.sysWhy.from, 'vav');
  assert.equal(r.sysStrong, 'SA');
});

test('nothing at all: supply, weak, no flag', () => {
  const r = run();
  setUp([r]);
  assert.equal(r.sys, 'SA');
  assert.equal(r.sysWhy.from, 'default');
  assert.equal(r.sysStrong, null);
  assert.deepEqual(r.sysFlags, []);
});

test('a close call in a tree with no label is flagged', () => {
  const main = run({ lenFt: 50 });
  const a = run(), b = run();
  a.startL = tapInto(a, main); b.startL = tapInto(b, main);
  const dev = new Map([[a, { sys: 'RA', how: 'device' }], [b, { sys: 'SA', how: 'device' }]]);
  setUp([main, a, b], { dev });
  assert.match(main.sysFlags.join(' '), /close call/);
});

test('a loop of taps does not hang', () => {
  const a = run(), b = run();
  a.startL = tapInto(a, b); b.startL = tapInto(b, a);
  setUp([a, b]);
  assert.ok(a.sys && b.sys);
});

test('systemConflicts names a branch that disagrees with its main (the validator the eval counts)', () => {
  const main = run({ sysL: 'RA', lenFt: 60 });
  const branch = run();
  branch.startL = tapInto(branch, main);
  setUp([main, branch]);
  branch.sys = 'EA'; // as an older engine left it
  branch.sysWhy = { from: 'device' };
  main.id = 'RA-1'; branch.id = 'EA-1';
  assert.deepEqual(systemConflicts([main, branch]), [{ run: 'EA-1', parent: 'RA-1', got: 'EA', expected: 'RA', why: 'device' }]);
});

test('sysWord', () => {
  assert.equal(sysWord('RA'), 'return');
  assert.equal(sysWord('ZZ'), 'ZZ');
});
