// Tests for src/takeoff/corrections.js: what was corrected in a takeoff against what the engine read (0.31.1).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { deletePieces, disconnectPicked, connect, drawDuct, pasteLines, resize, flexBack } from '../src/takeoff/edit.js';
import { corrections, summaryText } from '../src/takeoff/corrections.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const T = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-connect.json', import.meta.url), 'utf8'));
const read = () => solveHeights(normalizeJob(T, { standards: STD }), { standards: STD }).job;
const clone = (o) => JSON.parse(JSON.stringify(o));

test('corrections: nothing changed, nothing to say', () => {
  const r = read();
  const c = corrections(r, clone(r));
  assert.deepEqual(c.items, []);
  assert.equal(summaryText(c.summary), 'no corrections');
});

test('corrections: each kind of fix the engine can learn from', () => {
  const r = read();
  const j = clone(r);
  // a line read as the wrong system and connected where it goes (a return read as exhaust at a shoe tap)
  assert.ok(connect(j, { run: 'X', which: 'end' }, { run: 'R', point: [-60, 120] }).ok);
  // a line let go of its main
  assert.ok(disconnectPicked(j, [{ run: 'B', kind: 'line' }]).ok);
  // a diffuser's flex taken off
  assert.ok(deletePieces(j, [{ terminal: 'D1', part: 'flex' }]).ok);
  // a size fixed
  assert.ok(resize(j, { run: 'O', kind: 'line' }, { shape: 'rect', w: 16, d: 10 }).ok);
  // a line pasted, a line drawn, a box deleted
  assert.ok(pasteLines(j, [clone(j.runs.find((x) => x.id === 'O'))], [240, 0, 0]).ok);
  assert.ok(drawDuct(j, [[-200, 300], [-120, 300]], { size: { shape: 'round', w: 8, d: 8 }, sys: 'RA' }).ok);
  assert.ok(deletePieces(j, [{ vav: 'V2' }]).ok);
  const c = corrections(r, j);
  const kinds = (k) => c.items.filter((x) => x.kind === k).map((x) => x.item);
  assert.deepEqual(kinds('system'), ['X']);
  assert.match(c.items.find((x) => x.kind === 'system').what, /X is Return, the engine read Supply/);
  assert.ok(kinds('connection').includes('X') && kinds('connection').includes('B'), JSON.stringify(c.items.map((x) => x.what)));
  assert.deepEqual(kinds('flex'), ['D1']);
  assert.deepEqual(kinds('size'), ['O']);
  assert.ok(kinds('line-drawn').includes('O-copy'));
  assert.match(c.items.find((x) => x.item === 'O-copy').what, /a copy of O/);
  assert.equal(kinds('line-drawn').length, 2);
  assert.deepEqual(kinds('box-deleted'), ['V2']);
  assert.equal(c.summary.system, 1);
  assert.match(summaryText(c.summary), /1 system/);
  // the flex put back: no flex correction left
  assert.ok(flexBack(j, 'D1').ok);
  assert.deepEqual(corrections(r, j).items.filter((x) => x.kind === 'flex'), []);
});

test('corrections: a line turned end for end, or its heights worked out again, is not a correction', () => {
  const r = read();
  const j = clone(r);
  const x = j.runs.find((q) => q.id === 'X');
  x.pts.reverse(); [x.start, x.end] = [x.end, x.start];
  j.runs.find((q) => q.id === 'M').segs[0].z += 6;   // AlmostCAD's heights, not set by hand
  assert.deepEqual(corrections(r, j).items, []);
});

// ───────────────────────────── the correction log (0.32.0) ─────────────────────────────
import { correctionRecords, reasonOf, newRecords, toJsonl, latestRecords } from '../src/takeoff/corrections.js';

test('correction records: a branch given its main\'s system has the reason the engine 1.4 bug needs', () => {
  const r = read();
  const j = clone(r);
  assert.ok(connect(j, { run: 'X', which: 'end' }, { run: 'R', point: [-60, 120] }).ok);
  const recs = correctionRecords(r, j, { set: 'Set.pdf', sheet: 'M-101', view: 'M-101 PLAN', engine: 'AlmostTakeoff 1.5', app: 'AlmostCAD 0.32.0', t: '2026-10-23T12:00:00Z' });
  const sys = recs.find((x) => x.kind === 'system');
  assert.ok(sys, 'the system correction is a record');
  assert.equal(sys.item, 'X');
  assert.equal(sys.before, 'SA');
  assert.equal(sys.after, 'RA');
  assert.equal(sys.reason, 'branch_takes_main_system');
  assert.equal(sys.evidence.main, 'R');
  assert.equal(sys.evidence.main_sys, 'RA');
  assert.equal(sys.set, 'Set.pdf');
  assert.equal(sys.engine, 'AlmostTakeoff 1.5');
  assert.equal(sys.t, '2026-10-23T12:00:00Z');
  const conn = recs.find((x) => x.kind === 'connection' && x.item === 'X');
  assert.ok(conn);
  assert.ok(['tap_added', 'tap_moved', 'cross_system_cap_reconnected'].includes(conn.reason), conn.reason);
  for (const x of recs) assert.ok(x.reason && typeof x.reason === 'string', `${x.kind} has a reason`);
});

test('correction records: reasons for a size, a deleted line, a drawn line', () => {
  const r = read();
  const j = clone(r);
  assert.ok(resize(j, { run: 'O', kind: 'line' }, { shape: 'rect', w: 16, d: 10 }).ok);
  assert.ok(drawDuct(j, [[-200, 300], [-120, 300]], { size: { shape: 'round', w: 8, d: 8 }, sys: 'RA' }).ok);
  const recs = correctionRecords(r, j);
  assert.equal(recs.find((x) => x.kind === 'size').reason, 'size_by_hand');
  assert.equal(recs.find((x) => x.kind === 'line-drawn').reason, 'line_added');
  // a line the engine was unsure of, taken out: a false duct
  const r2 = clone(r);
  r2.runs[0].src = { ...(r2.runs[0].src || {}), confidence: 'review' };
  const j2 = clone(r2);
  j2.runs.splice(0, 1);
  const gone = correctionRecords(r2, j2).find((x) => x.kind === 'line-deleted');
  assert.equal(gone.reason, 'false_duct_removed');
  assert.equal(gone.evidence.read_confidence, 'review');
});

test('correction records: the engine\'s own evidence travels with the record (sys_from, sys_main)', () => {
  const r = read();
  r.runs.find((x) => x.id === 'X').src = { sysFrom: 'device', sysMain: 'R', confidence: 'review' };
  const j = clone(r);
  j.runs.find((x) => x.id === 'X').sys = 'RA';
  const sys = correctionRecords(r, j).find((x) => x.kind === 'system');
  assert.equal(sys.evidence.read_from, 'device');
  assert.equal(sys.evidence.read_main, 'R');
  assert.equal(reasonOf({ kind: 'accessory', item: 'X' }, r, j).reason, 'accessory');
});

test('the log: only new records are appended, the file reads back to the latest per item, lines are one each', () => {
  const r = read();
  const j = clone(r);
  assert.ok(resize(j, { run: 'O', kind: 'line' }, { shape: 'rect', w: 16, d: 10 }).ok);
  const logged = new Set();
  const first = newRecords(correctionRecords(r, j), logged);
  assert.equal(first.length, 1);
  assert.equal(newRecords(correctionRecords(r, j), logged).length, 0, 'the same correction is not logged twice');
  assert.ok(resize(j, { run: 'O', kind: 'line' }, { shape: 'rect', w: 18, d: 10 }).ok);
  const second = newRecords(correctionRecords(r, j), logged);
  assert.equal(second.length, 1, 'a correction changed again is a new record');
  const text = toJsonl(first) + toJsonl(second) + 'garbage line\n';
  assert.equal(text.split('\n').filter(Boolean).length, 3);
  const latest = latestRecords(text);
  assert.equal(latest.length, 1);
  assert.equal(latest[0].after.join(','), '18x10');
  assert.equal(toJsonl([]), '');
});

// the engine wrote "size not labelled" before 0.40.0 and "size not labeled" since: takeoffs saved with either note
// give the same reasons
test('correction records: a size set where the engine had no label, its note in either spelling', () => {
  for (const note of ['size not labelled: the drawn width', 'size not labeled: the drawn width']) {
    const read = { runs: [{ id: 'R1', note, src: { confidence: 'confirmed' }, pts: [[0, 0], [100, 0], [100, 50]] }] };
    assert.equal(reasonOf({ kind: 'size', item: 'R1' }, read, { runs: [] }).reason, 'unlabelled_size_set', note);
    assert.equal(reasonOf({ kind: 'line-deleted', item: 'R1' }, read, { runs: [] }).reason, 'false_duct_removed', note);
  }
  const plain = { runs: [{ id: 'R1', note: '', src: { confidence: 'confirmed' }, pts: [[0, 0], [100, 0], [100, 50]] }] };
  assert.equal(reasonOf({ kind: 'size', item: 'R1' }, plain, { runs: [] }).reason, 'size_by_hand');
  assert.equal(reasonOf({ kind: 'line-deleted', item: 'R1' }, plain, { runs: [] }).reason, 'line_removed');
});
