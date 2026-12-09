// Round 137: the rise and direction of a vertical offset on a round run (the ")(" the reader found) are set by the
// estimator: edit functions, the heights after them, undo through the workspace, save / open and the check.
// Made-up jobs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { runChecks } from '../src/takeoff/checks.js';
import { setVertOffset, addVertOffset, removeVertOffset } from '../src/takeoff/edit.js';
import { loaded } from './fixtures/takeoff-headless.mjs';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const raw = (vert, extra = {}) => ({ job: 'Vert', z: { ceil: 9, joist: 12.5 }, runs: [
  { id: 'R', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[12]], start: { k: 'cap' }, end: { k: 'cap' }, ...(vert ? { vert } : {}), ...extra },
] });
const solve = (j) => solveHeights(j, { standards: STD }).job;
const open = (o) => solve(normalizeJob(clone(o), { standards: STD }));
// the size's depth for a round run is its diameter; the heights step by the rise after the offset
const stepOf = (j) => { const zs = j.runs[0].segs.map((s) => s.z); return zs[zs.length - 1] - zs[0]; };
const checks = (j) => runChecks(j, buildModel(j, { standards: STD }), { standards: STD }).filter((p) => p.key.startsWith('vertrise:'));
const round = { shape: 'round' };

function base() {
  const j = open(raw(null));
  assert.equal(j.runs[0].segs[0].size.shape, 'round', 'the made-up run is round');
  return j;
}

test('add a vertical offset: the placeholder (down by default), to check; set the rise and it is used as given', () => {
  const j = clone(base());
  assert.equal(addVertOffset(j, { run: 'R', kind: 'straight', seg: 0 }, [20, 0]).ok, true);
  const a = solve(j);
  assert.equal(a.runs[0].vert.length, 1);
  assert.equal(a.runs[0].vert[0].rise, null);
  assert.ok(stepOf(a) < 0, 'down by default');
  assert.equal(checks(a).length, 1, 'to check while no rise is given');
  const b = clone(a);
  assert.equal(setVertOffset(b, 'R', { rise: 18 }).ok, true);
  const c = solve(b);
  assert.ok(Math.abs(stepOf(c) + 18) < 0.1, `steps down by the 18 in typed (${stepOf(c)})`);
  assert.deepEqual(checks(c), [], 'the check clears once a rise is set');
});

test('direction up and down; blank puts the rise back to check', () => {
  const j = clone(base());
  addVertOffset(j, { run: 'R', kind: 'straight', seg: 0 }, [20, 0], { rise: 24, dir: 'up' });
  const up = solve(j);
  assert.ok(Math.abs(stepOf(up) - 24) < 0.1);
  const d = clone(up);
  assert.equal(setVertOffset(d, 'R', { dir: 'down' }).ok, true);
  assert.ok(Math.abs(stepOf(solve(d)) + 24) < 0.1, 'the same rise, the other way');
  const n = clone(up);
  assert.equal(setVertOffset(n, 'R', { rise: null }).ok, true);
  assert.equal(checks(solve(n)).length, 1);
  assert.equal(setVertOffset(clone(up), 'R', { dir: 'sideways' }).ok, false);
  assert.equal(setVertOffset(clone(up), 'R', { rise: -3 }).ok, false);
  assert.equal(setVertOffset(clone(up), 'R', { rise: 400 }).ok, false);
  assert.equal(setVertOffset(clone(up), 'R', { index: 3, rise: 12 }).ok, false);
});

test('remove it: the run is level and in one piece again', () => {
  const j = clone(base());
  addVertOffset(j, { run: 'R', kind: 'straight', seg: 0 }, [20, 0], { rise: 12, dir: 'up' });
  const up = solve(j);
  assert.ok(up.runs[0].pts.length > 2, 'split at the offset');
  const r = clone(up);
  assert.equal(removeVertOffset(r, 'R', 0).ok, true);
  const flat = solve(r);
  assert.equal(flat.runs[0].vert, undefined);
  assert.ok(Math.abs(stepOf(flat)) < 0.1);
  assert.equal(flat.runs[0].pts.length, 2);
  assert.equal(removeVertOffset(r, 'R', 0).ok, false, 'none left');
});

test('refused: rectangular duct, near an end, twice at one place, heights set by hand', () => {
  const rect = open({ ...raw(null), runs: [{ ...raw(null).runs[0], sizes: [[24, 12]] }] });
  assert.equal(addVertOffset(clone(rect), { run: 'R', kind: 'straight', seg: 0 }, [20, 0]).ok, false);
  const j = clone(base());
  assert.equal(addVertOffset(j, { run: 'R', kind: 'straight', seg: 0 }, [3, 0]).ok, false, 'a foot in from the end');
  assert.equal(addVertOffset(j, { run: 'R', kind: 'straight', seg: 0 }, [20, 0]).ok, true);
  assert.equal(addVertOffset(j, { run: 'R', kind: 'straight', seg: 0 }, [21, 0]).ok, false, 'one there already');
  const hand = clone(base());
  hand.runs[0].fixedZ = true;
  assert.equal(addVertOffset(hand, { run: 'R', kind: 'straight', seg: 0 }, [20, 0]).ok, false);
});

test('the rise and direction are kept through save / open', () => {
  const j = clone(base());
  addVertOffset(j, { run: 'R', kind: 'straight', seg: 0 }, [20, 0], { rise: 18, dir: 'up' });
  const s = solve(j);
  const d = jobToDesign(s);
  assert.equal(d.runs[0].vert[0].rise_in, 18);
  assert.equal(d.runs[0].vert[0].dir, 'up');
  const again = open(d);
  assert.equal(again.runs[0].vert[0].rise, 18);
  assert.equal(again.runs[0].vert[0].dir, 'up');
  assert.ok(Math.abs(stepOf(again) - 18) < 0.1, 'the heights come out the same');
  assert.deepEqual(checks(again), []);
});

test('a rise typed clears the reader\'s "to check" note on the run', () => {
  const j = open(raw([{ at: [20, 0], dir: 'down', rise_in: null }], { note: 'has a vertical offset drawn on it: the drawing does not give the rise - to check; keep' }));
  assert.equal(checks(j).length, 1);
  const c = clone(j);
  setVertOffset(c, 'R', { rise: 15 });
  assert.ok(!/does not give the rise/.test(c.runs[0].note || ''));
  assert.match(c.runs[0].note, /keep/);
});

test('AI: vert_add, vert_rise, vert_remove, each one document edit (one undo step), and the pieces answer lists it', async () => {
  const { api, refusal, w } = await loaded(raw(null));
  const run = () => w.job.runs.find((r) => r.id === 'R');
  const st = { run: 'R', kind: 'straight', seg: 0 };
  let edits = 0;
  const was = w.edit.bind(w);
  w.edit = (label, fn) => { edits++; return was(label, fn); };
  await api({ action: 'edit', op: 'vert_add', pieces: [st], point: [20, 0] });
  assert.equal(run().vert.length, 1);
  const p = await api({ action: 'pieces', item: 'run:R' });
  assert.equal(p.vertical_offsets[0].rise_in, null);
  assert.ok(p.vertical_offsets[0].to_check);
  await api({ action: 'edit', op: 'vert_rise', pieces: [{ run: 'R', kind: 'line' }], value: 18, direction: 'up' });
  assert.equal(run().vert[0].rise, 18);
  assert.equal(run().vert[0].dir, 'up');
  assert.deepEqual(w.problems.filter((x) => x.key?.startsWith('vertrise:')), []);
  assert.match(await refusal({ action: 'edit', op: 'vert_rise', pieces: [{ run: 'R', kind: 'line' }], direction: 'left' }), /direction: up or down/);
  assert.match(await refusal({ action: 'edit', op: 'vert_rise', pieces: [{ run: 'R', kind: 'line' }] }), /give value/);
  await api({ action: 'edit', op: 'vert_remove', pieces: [{ run: 'R', kind: 'line' }] });
  assert.equal(run().vert, undefined);
  assert.equal(edits, 3, 'add, set, remove: one edit each');
});
