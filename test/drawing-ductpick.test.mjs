// The takeoff's duct picked on a shop drawing's plan (0.69.0, src/drawings/ductpick.js): each plan item TAKEOFF's own
// piece (edit.js refOf), what is under a point (inside an outline first, the higher of two, then the smaller), what a box
// takes (window / crossing, only what the crop shows), what lights up for a pick, the shop piece and its words at a point;
// and a retyped size / T= / B= / length label read as what it asks of the duct (ductlabels.js retypedLabel).
// Made-up takeoffs (feet in, inches out), as TAKEOFF reads them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { refOf, sameRef } from '../src/takeoff/edit.js';
import { planItems } from '../src/drawings/ductplan.js';
import { pickTargets, targetAt, targetsInBox, litBy, shopPieceAt, pieceWords } from '../src/drawings/ductpick.js';
import { shopPieces } from '../src/drawings/shoppieces.js';
import { retypedLabel } from '../src/drawings/ductlabels.js';
import { evaluate } from '../src/core/expr.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const SAMPLE = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
const targetsOf = (job) => { const m = buildModel(job, { standards: STD }); return { m, T: pickTargets(planItems(m), m) }; };
const len = (t) => { const r = evaluate(t, {}, { kind: 'length' }); return typeof r === 'number' ? r : r.value; };

// a 24x14 main east along y = 10' at 11'-6", and a 16x10 return north across it lower down (it passes under)
const CROSS = () => jobOf({
  runs: [
    { id: 'HI', sys: 'SA', pts: [[0, 10], [30, 10]], sizes: [[24, 14]], zs: [11.5], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'LO', sys: 'RA', pts: [[15, 0], [15, 20]], sizes: [[16, 10]], zs: [9.5], start: { k: 'cap' }, end: { k: 'cap' } },
  ],
});

test('every plan item is TAKEOFF\'s own piece: the same reference TAKEOFF picks; joints lit with their straight, never picked alone', () => {
  const { m, T } = targetsOf(normalizeJob(SAMPLE, { standards: STD }));
  assert.ok(T.length > 10);
  for (const t of T) {
    if (Number.isInteger(t.item.mi)) assert.ok(sameRef(t.ref, refOf(m.pieces[t.item.mi], t.key)), `${t.key} ${JSON.stringify(t.ref)}`);
    assert.ok(t.bb[2] >= t.bb[0] && t.bb[3] >= t.bb[1]);
  }
  assert.ok(T.some((t) => t.joint) && T.filter((t) => t.joint).every((t) => t.ref.kind === 'joint'));
  // the parts: a box, an air device, its flex
  assert.ok(T.some((t) => t.ref.vav), 'a VAV box');
  assert.ok(T.some((t) => t.ref.terminal && t.ref.part === 'device'), 'an air device');
  assert.ok(T.some((t) => t.ref.terminal && t.ref.part === 'flex'), 'its flex');
  // a straight's shop pieces are known by its model piece's id
  const st = T.find((t) => t.ref.kind === 'straight');
  assert.ok(typeof st.mid === 'string' && st.mid.includes('straight'));
});

test('what is under a point: inside the duct, on its wall, off it; at a crossing the duct over the other, under it the one passing under', () => {
  const { T } = targetsOf(CROSS());
  // inside the main, away from the crossing
  let t = targetAt(T, [60, 125], { tol: 2 });
  assert.equal(t?.ref.run, 'HI');
  assert.equal(t.ref.kind, 'straight');
  // just outside its wall (the wall at y = 132): within the tolerance, else nothing
  assert.equal(targetAt(T, [60, 133], { tol: 2 })?.ref.run, 'HI');
  assert.equal(targetAt(T, [60, 140], { tol: 2 }), null);
  // where the return passes under the main: the main (it is drawn over it)
  assert.equal(targetAt(T, [180, 120], { tol: 2 })?.ref.run, 'HI');
  // the return away from the main
  assert.equal(targetAt(T, [180, 30], { tol: 2 })?.ref.run, 'LO');
  // a joint line is no pick of its own: the straight it is in
  const j = T.find((x) => x.joint && x.ref.run === 'HI');
  const jx = j.item.lines[0].pts[0];
  assert.equal(targetAt(T, [jx, 120], { tol: 2 })?.ref.kind, 'straight');
});

test('an air device under its duct: the duct where it covers the device, the device beside it', () => {
  const job = jobOf({
    runs: [{ id: 'R-1', sys: 'RA', pts: [[0, 0], [10, 0]], sizes: [[12, 10]], zs: [11], start: { k: 'cap' }, end: { k: 'drop', grille: 'G-1' } }],
    terminals: [{ tag: 'G-1', type: 'R', sys: 'RA', cfm: 300, xy: [10, 0] }],
    air_types: [{ type: 'R', service: 'RA', face: [24, 24], neck: [12, 10] }],
  });
  const { T } = targetsOf(job);
  const g = T.find((t) => t.ref.terminal === 'G-1' && t.ref.part === 'device');
  assert.ok(g, 'the grille');
  // its face's corner, clear of the duct's drop: the grille
  assert.deepEqual(targetAt(T, [g.bb[0] + 1, g.bb[1] + 1], { tol: 1 })?.ref, { terminal: 'G-1', part: 'device' });
  // its middle, where the duct drops into it: the duct (it stands over the face)
  const mid = targetAt(T, [(g.bb[0] + g.bb[2]) / 2, (g.bb[1] + g.bb[3]) / 2], { tol: 1 });
  assert.equal(mid?.ref.run, 'R-1');
});

test('a box picks what is inside it (left to right) or what it touches (right to left), only what the crop shows', () => {
  const { T } = targetsOf(CROSS());
  const keys = (list) => [...new Set(list.map((t) => `${t.ref.run}:${t.ref.kind}`))].sort();
  // round the return's south end only: its straight runs on north out of the box - window takes nothing of it, crossing does
  const box = [150, -10, 210, 60];
  assert.deepEqual(keys(targetsInBox(T, box)), ['LO:cap'], 'window: the return\'s end cap, whole inside it');
  assert.ok(!targetsInBox(T, box).some((t) => t.ref.kind === 'straight'), 'window: the straight is not whole inside');
  assert.ok(targetsInBox(T, box, { crossing: true }).some((t) => t.ref.run === 'LO' && t.ref.kind === 'straight'), 'crossing: it touches the straight');
  assert.ok(!targetsInBox(T, box, { crossing: true }).some((t) => t.ref.run === 'HI'), 'the main is not touched');
  // a window round all of it takes every piece (joints never)
  const all = targetsInBox(T, [-100, -100, 500, 400]);
  assert.ok(all.some((t) => t.ref.run === 'HI') && all.some((t) => t.ref.run === 'LO') && !all.some((t) => t.joint));
  // the crop: a duct cut by the crop is whole inside the box when what shows of it is
  const crop = [100, 0, 260, 240];
  const inCrop = targetsInBox(T, [90, -10, 270, 250], { clip: crop });
  assert.ok(inCrop.some((t) => t.ref.run === 'HI' && t.ref.kind === 'straight'), 'the part of the main the crop shows is inside the box');
  assert.ok(!targetsInBox(T, [300, 100, 400, 140], { clip: crop }).length, 'nothing outside the crop');
});

test('what lights up: a line all its pieces, a straight itself and its joints, an air device with its runout and flex', () => {
  const { T } = targetsOf(normalizeJob(SAMPLE, { standards: STD }));
  const st = T.find((t) => t.ref.kind === 'straight' && T.some((j) => j.joint && j.ref.run === t.ref.run && j.ref.seg === t.ref.seg));
  const lit = litBy(T, [{ key: st.key, ref: st.ref }]);
  assert.ok(lit.has(st));
  assert.ok([...lit].every((t) => t.ref.run === st.ref.run && (t === st || (t.joint && t.ref.seg === st.ref.seg))), 'the straight and its joints');
  const line = litBy(T, [{ key: st.key, ref: { run: st.ref.run, kind: 'line' } }]);
  assert.equal(line.size, T.filter((t) => t.key === st.key).length, 'the whole line');
  const dev = T.find((t) => t.ref.terminal && t.ref.part === 'device' && T.some((x) => x.key === t.key && x.ref.part === 'flex'));
  const whole = litBy(T, [{ key: dev.key, ref: dev.ref }]);
  assert.ok([...whole].some((t) => t.ref.part === 'flex') && whole.size === T.filter((t) => t.key === dev.key).length, 'device, runout and flex');
  const flex = litBy(T, [{ key: dev.key, ref: { terminal: dev.ref.terminal, part: 'flex' } }]);
  assert.ok([...flex].every((t) => t.item.kind === 'flex') && flex.size >= 1, 'the flex alone');
  assert.equal(litBy(T, []).size, 0);
});

test('the shop piece under a point: a long straight\'s cut nearest it, with its number, size, length and heights', () => {
  const job = jobOf({ runs: [{ id: 'S-1', sys: 'SA', pts: [[0, 0], [14, 0]], sizes: [[24, 14]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } }] });
  const m = buildModel(job, { standards: STD });
  const T = pickTargets(planItems(m), m);
  const pieces = shopPieces(m, job, { standards: STD });
  const st = T.find((t) => t.ref.kind === 'straight');
  const cuts = pieces.filter((p) => p.mid === st.mid);
  assert.equal(cuts.length, 3, '168" in 60" joints: 60, 60, 48');
  const sp = shopPieceAt(pieces, st.mid, [150, 2]);
  assert.equal(sp.id, `${st.mid}@2`, 'the third cut at 12\'-6"');
  assert.equal(shopPieceAt(pieces, st.mid, [10, 0]).id, `${st.mid}@0`);
  const w = pieceWords(sp, { numbers: { [sp.id]: 7 } });
  assert.deepEqual(w, { no: 7, size: '24x14', len: '48"', top: 'T=11\'-1"', bottom: 'B=9\'-11"' });
  assert.equal(pieceWords(null), null);
});

test('a retyped size label: a new size, T= or B= is asked of the duct; words stay words; the same values ask nothing', () => {
  const L = { kind: 'size', lines: ['16x12', 'T=11\'-11"', 'B=10\'-11"'] };
  assert.deepEqual(retypedLabel(L, '18x12\nT=11\'-11"\nB=10\'-11"', { len }), { size: { shape: 'rect', w: 18, d: 12 }, changed: true });
  assert.deepEqual(retypedLabel(L, '16x12\nT=11\'-11"\nB=10\'-0"', { len }), { bottom: 120, changed: true });
  assert.deepEqual(retypedLabel(L, 'T=12\'', { len }), { top: 144, changed: true });
  assert.deepEqual(retypedLabel(L, '14ø', { len }), { size: { shape: 'round', w: 14, d: 14 }, changed: true });
  assert.deepEqual(retypedLabel(L, '30x12ø', { len }), { size: { shape: 'oval', w: 30, d: 12 }, changed: true });
  assert.deepEqual(retypedLabel(L, '12 1/2x8', { len }), { size: { shape: 'rect', w: 12.5, d: 8 }, changed: true });
  assert.deepEqual(retypedLabel(L, '16x12\nT=11\'-11"\nB=10\'-11"', { len }), { changed: false });
  // words are no values: kept as typed
  assert.equal(retypedLabel(L, '16x12 EXISTING', { len }), null);
  assert.equal(retypedLabel(L, 'BY OTHERS', { len }), null);
  assert.equal(retypedLabel(L, '16x12\n16x14', { len }), null, 'two sizes');
  assert.equal(retypedLabel(L, '16', { len }), null, 'a bare number is no size');
  // a length label
  const N = { kind: 'len', lines: ['60"'] };
  assert.deepEqual(retypedLabel(N, '54"', { len }), { len: 54, changed: true });
  assert.deepEqual(retypedLabel(N, '4\'-6"', { len }), { len: 54, changed: true });
  assert.deepEqual(retypedLabel(N, '54', { len }), { len: 54, changed: true }, 'inches when no mark');
  assert.deepEqual(retypedLabel(N, '60"', { len }), { changed: false });
  assert.equal(retypedLabel(N, 'abc', { len }), null);
  // other labels are words only
  assert.equal(retypedLabel({ kind: 'word', lines: ['TU 6'] }, 'TD 6', { len }), null);
});
