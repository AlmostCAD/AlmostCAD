// src/takeoff/evalscore.js: the edit cost of a reading against a corrected takeoff, with runs matched by place.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { resize, drawDuct, deletePieces } from '../src/takeoff/edit.js';
import { matchRuns, renameRuns, editCost, costWords, COST, alignTo, planShapes } from '../src/takeoff/evalscore.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const T = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-connect.json', import.meta.url), 'utf8'));
const read = () => solveHeights(normalizeJob(T, { standards: STD }), { standards: STD }).job;
const clone = (o) => JSON.parse(JSON.stringify(o));

/** The same takeoff with every run renamed the way another engine would number it. */
function renumbered(job) {
  const j = clone(job);
  const names = new Map(j.runs.map((r, i) => [r.id, `Q-${i + 1}`]));
  const ren = (id) => names.get(id) ?? id;
  for (const r of j.runs) {
    r.id = ren(r.id);
    for (const e of [r.start, r.end]) { if (e?.on != null) e.on = ren(e.on); if (Array.isArray(e?.with)) e.with = e.with.map(ren); }
  }
  for (const t of j.terminals) if (t.feed?.run) t.feed.run = ren(t.feed.run);
  for (const c of j.collars || []) c.run = ren(c.run);
  return j;
}

test('the same takeoff renumbered by another engine costs nothing', () => {
  const r = read();
  const s = editCost(renumbered(r), r);
  assert.equal(s.n, 0);
  assert.equal(s.total, 0);
  assert.equal(s.match.missed, 0);
  assert.equal(s.match.unmatched, 0);
  assert.match(costWords(s), /0 corrections left/);
});

test('matchRuns pairs lines by place, one to one, and names the extras and the missed', () => {
  const r = read();
  const q = renumbered(r);
  const m = matchRuns(q, r);
  assert.equal(m.map.size, r.runs.length);
  for (const [f, c] of m.map) assert.deepEqual(q.runs.find((x) => x.id === f).pts, r.runs.find((x) => x.id === c).pts);
  // a line the fresh reading did not have: missed; one it invented far away: extra
  const q2 = clone(q);
  q2.runs.pop();
  assert.ok(drawDuct(q2, [[-900, -900], [-800, -900]], { size: { shape: 'round', w: 8, d: 8 }, sys: 'SA' }).ok);
  const m2 = matchRuns(q2, r);
  assert.equal(m2.missed.length, 1);
  assert.equal(m2.unmatched.length, 1);
  const ren = renameRuns(q2, m2.map);
  assert.ok(ren.runs.some((x) => x.id.endsWith('*')), 'an extra line keeps a name of its own');
});

test('editCost counts what is still to correct, by kind and reason, weighted', () => {
  const r = read();
  const j = clone(r);
  // the system set and the end tapped onto R where the line stands (a line moved bodily is a line deleted + drawn)
  const X = j.runs.find((x) => x.id === 'X');
  X.sys = 'RA';
  X.end = { k: 'tap', on: 'R' };
  assert.ok(resize(j, { run: 'O', kind: 'line' }, { shape: 'rect', w: 16, d: 10 }).ok);
  const s = editCost(renumbered(r), j);
  assert.ok(s.byKind.system >= 1, 'the system still to fix');
  assert.ok(s.byKind.connection >= 1, 'the tap still to make');
  assert.equal(s.byKind.size, 1);
  assert.equal(s.byReason.branch_takes_main_system, 1);
  assert.ok(s.total >= COST.system + COST.connection + COST.size);
  assert.ok(s.items.every((it) => it.reason));
  // the reading that already has the fixes costs nothing more
  assert.equal(editCost(renumbered(j), j).n, 0);
});

test('a line deleted by hand is a line the fresh reading should not have; one drawn is one it missed', () => {
  const r = read();
  const j = clone(r);
  assert.ok(deletePieces(j, [{ run: 'B', kind: 'line' }]).ok);
  assert.ok(drawDuct(j, [[-200, 300], [-120, 300]], { size: { shape: 'round', w: 8, d: 8 }, sys: 'RA' }).ok);
  const s = editCost(renumbered(r), j);
  assert.ok(s.byKind['line-deleted'] >= 1);
  assert.equal(s.byKind['line-drawn'], 1);
  assert.equal(s.match.missed, 1);
});

test('alignTo: a takeoff lined up on the sheet by hand and the engine\'s reading of it meet in one frame', () => {
  const r = read();
  const j = clone(r);
  // the engine read the view with its origin 10 ft left and 5 ft down on the sheet, at the same scale
  const f = clone(r);
  f.sheet = { ...(f.sheet || {}), originPt: [100, 50], ptPerFt: 9 };
  j.sheet = { ...(j.sheet || {}), originPt: [100 - 90, 50 - 45], ptPerFt: 9 };
  const sh = ([x, y]) => [x - 120, y - 60];
  for (const run of f.runs) run.pts = run.pts.map(sh);
  for (const t of f.terminals) { if (t.xy) t.xy = sh(t.xy); if (t.feed?.tap) { t.feed.tap = sh(t.feed.tap); if (t.feed.path) t.feed.path = t.feed.path.map(sh); } }
  for (const v of f.vavs) if (v.xy) v.xy = sh(v.xy);
  const a = alignTo(f, j);
  assert.deepEqual(a.runs[0].pts, j.runs[0].pts);
  assert.equal(editCost(f, j).n, 0, 'nothing to correct once in one frame');
  assert.equal(alignTo(r, { ...j, sheet: null }), r, 'no calibration on one side: left as it is');
});

test('air devices are matched by place too: a device the other takeoff names otherwise is not deleted and added', () => {
  const r = read();
  const j = clone(r);
  // the same devices, tagged the way a reviewer did
  for (const t of j.terminals) t.tag = `S-${t.tag}`;
  for (const run of j.runs) for (const e of [run.start, run.end]) if (e?.grille) e.grille = `S-${e.grille}`;
  for (const c of j.collars || []) c.grille = `S-${c.grille}`;
  const s = editCost(renumbered(r), j);
  assert.equal(s.byKind['device-deleted'], undefined);
  assert.equal(s.byKind['device-added'], undefined);
  assert.equal(s.n, 0);
});

test('heights not judged: a point that only changes height is no reshaping (round 7)', () => {
  const r = read();
  // the same takeoff with a point put in the middle of a line's straight, its second half dropped a foot
  const k = clone(r);
  const line = k.runs.find((x) => x.pts.length === 2 && Math.hypot(x.pts[1][0] - x.pts[0][0], x.pts[1][1] - x.pts[0][1]) > 48);
  assert.ok(line, 'a straight line to split');
  const mid = [(line.pts[0][0] + line.pts[1][0]) / 2, (line.pts[0][1] + line.pts[1][1]) / 2];
  line.pts.splice(1, 0, mid);
  line.segs.splice(1, 0, { ...line.segs[0], z: (line.segs[0].z ?? 120) - 12 });
  assert.ok(editCost(k, r).items.some((it) => it.kind === 'reshaped' && it.item === line.id), 'judging heights: reshaped');
  assert.ok(!editCost(k, r, { skip: ['height'] }).items.some((it) => it.item === line.id), 'not judging them: nothing to correct');
  // a real bend stays: the point moved off the line
  const b = clone(k);
  const bl = b.runs.find((x) => x.id === line.id);
  bl.pts[1] = [bl.pts[1][0] + 30, bl.pts[1][1] + 30];
  assert.ok(editCost(b, r, { skip: ['height'] }).total > 0, 'a bend is still a correction');
  // a size change at a point straight on stays too
  const sj = planShapes({ runs: [{ id: 'X', pts: [[0, 0], [10, 0], [20, 0]], segs: [{ size: { shape: 'rect', w: 12, d: 8 } }, { size: { shape: 'rect', w: 10, d: 8 } }] }] });
  assert.equal(sj.runs[0].pts.length, 3);
});
