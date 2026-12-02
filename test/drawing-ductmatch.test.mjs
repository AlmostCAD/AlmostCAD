// Match Properties (Duct) and Select All Instances (ductmatch.js, 0.81.0, update E1): what a piece gives Match - its size,
// heights and system - and what makes two picks instances of one another. Made-up takeoffs (feet in, inches out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { matchValues, instanceSig, sigWords } from '../src/drawings/ductmatch.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (runs, extra = {}) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], runs, ...extra }, { standards: STD });
const A = { id: 'SA-1', sys: 'SA', pts: [[0, 0], [20, 0], [20, 20]], sizes: [[24, 14], [24, 14]], zs: [10.5, 10.5], start: { k: 'cap' }, end: { k: 'cap' } };
const B = { id: 'RA-1', sys: 'RA', pts: [[0, 40], [30, 40]], sizes: [[18, 10]], zs: [11], start: { k: 'cap' }, end: { k: 'cap' } };
const C = { id: 'SA-2', sys: 'SA', pts: [[40, 0], [60, 0], [60, -20]], sizes: [[24, 14], [24, 14]], zs: [10.5, 10.5], start: { k: 'cap' }, end: { k: 'cap' } };

test('what a straight gives Match: its size, its middle, bottom and top, its system', () => {
  const job = jobOf([A, B]);
  const v = matchValues(job, { run: 'SA-1', kind: 'straight', seg: 0 });
  assert.deepEqual([v.size.w, v.size.d], [24, 14]);
  assert.equal(v.system, 'Supply');
  assert.ok(Math.abs(v.z - 126) < 1e-9, `its middle at 10'-6" (${v.z})`);
  assert.ok(Math.abs(v.bottom - (126 - 7)) < 1e-9 && Math.abs(v.top - (126 + 7)) < 1e-9, `bottom and top half its depth off (${v.bottom}, ${v.top})`);
  assert.equal(matchValues(job, { run: 'RA-1', kind: 'line' }).system, 'Return');
  assert.equal(matchValues(job, { terminal: 'S-1', part: 'device' }), null, 'an air device gives none');
  // a fitting at a run point: the straight nearer where it was clicked
  const el = matchValues(job, { run: 'SA-1', kind: 'elbow', vtx: 1 }, [240, 200]);
  assert.equal(el.seg, 1);
});

test('instances: the same kind and size (an elbow its turn too); a transition either way round', () => {
  const job = jobOf([A, B, C]);
  const pieces = buildModel(job, { standards: STD }).pieces;
  const pieceOf = (ref) => pieces.find((p) => p.run === ref.run && p.kind === ref.kind && (ref.vtx == null || p.vtx === ref.vtx));
  const s1 = instanceSig(job, { run: 'SA-1', kind: 'straight', seg: 0 }), s2 = instanceSig(job, { run: 'SA-2', kind: 'straight', seg: 1 });
  assert.equal(s1, s2, `two 24x14 straights (${s1})`);
  assert.notEqual(s1, instanceSig(job, { run: 'RA-1', kind: 'straight', seg: 0 }), 'an 18x10 one is not');
  const e1 = { run: 'SA-1', kind: 'elbow', vtx: 1 }, e2 = { run: 'SA-2', kind: 'elbow', vtx: 1 };
  assert.equal(instanceSig(job, e1, pieceOf(e1)), instanceSig(job, e2, pieceOf(e2)), 'two 24x14 90-degree elbows');
  assert.match(instanceSig(job, e1, pieceOf(e1)), /\|90$/);
  const T = { id: 'SA-3', sys: 'SA', pts: [[0, 80], [20, 80], [40, 80]], sizes: [[24, 14], [18, 10]], zs: [10.5, 10.5], start: { k: 'cap' }, end: { k: 'cap' } };
  const U = { id: 'SA-4', sys: 'SA', pts: [[0, 100], [20, 100], [40, 100]], sizes: [[18, 10], [24, 14]], zs: [10.5, 10.5], start: { k: 'cap' }, end: { k: 'cap' } };
  const job2 = jobOf([T, U]);
  assert.equal(instanceSig(job2, { run: 'SA-3', kind: 'transition', vtx: 1 }), instanceSig(job2, { run: 'SA-4', kind: 'transition', vtx: 1 }));
  assert.equal(instanceSig(job2, { run: 'NONE', kind: 'straight', seg: 0 }), null);
  // a whole line: its sizes first to last (a size on through an elbow once; back to the first size counted again)
  const V = { id: 'SA-5', sys: 'SA', pts: [[0, 120], [20, 120], [20, 140], [40, 140], [60, 140]], sizes: [[24, 14], [24, 14], [18, 10], [24, 14]], zs: [10.5, 10.5, 10.5, 10.5], start: { k: 'cap' }, end: { k: 'cap' } };
  const job3 = jobOf([V]);
  assert.equal(instanceSig(job3, { run: 'SA-5', kind: 'line' }), 'line|24×14>18×10>24×14');
});

test('instances of air devices by type, of boxes by inlet, a runout none', () => {
  const job = jobOf([A], {
    air_types: [{ type: 'A', kind: 'diffuser', face: [24, 24], neck: 10, service: 'supply' }, { type: 'B', kind: 'diffuser', face: [24, 24], neck: 8, service: 'supply' }],
    terminals: [{ tag: 'S-1', type: 'A', xy: [5, 10] }, { tag: 'S-2', type: 'A', xy: [10, 10] }, { tag: 'S-3', type: 'B', xy: [15, 10] }],
  });
  const t = (tag) => instanceSig(job, { terminal: tag, part: 'device' });
  assert.equal(job.terminals.length, 3);
  assert.equal(t('S-1'), t('S-2'));
  assert.notEqual(t('S-1'), t('S-3'));
  assert.equal(instanceSig(job, { terminal: 'S-1', part: 'runout' }), null);
});

test('the toast says what was picked in the shop\'s words', () => {
  assert.equal(sigWords('straight|24×14'), '24×14 straight');
  assert.equal(sigWords('elbow|24×14|90'), '24×14 elbow (90°)');
  assert.equal(sigWords('transition|18×10>24×14'), '18×10 to 24×14 transition');
  assert.equal(sigWords('terminal|A'), 'air device of type A');
  assert.equal(sigWords('vav|10|dual'), 'box with a 10" inlet (dual duct)');
  assert.equal(sigWords('line|24×14>18×10'), 'duct line of 24×14 to 18×10');
});
