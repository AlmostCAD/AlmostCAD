// A box on an existing main (round 9: a lab's boxes drawn on the corridor's existing mains, their inlets the existing
// duct's - the engine marks them inlet_existing / hot_inlet_existing): TAKEOFF keeps the marks, saves them, and CHECK says a
// note instead of "has no inlet duct". Made-up jobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { connect, setBox } from '../src/takeoff/edit.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const box = (j, tag) => j.vavs.find((v) => v.tag === tag);
const checks = (j) => { const s = solveHeights(j, { standards: STD }).job; return runChecks(s, buildModel(s, { standards: STD }), { standards: STD }); };
const again = (j) => normalizeJob(jobToDesign(j), { standards: STD });

// VAV-1 (8") on an existing main, its 12x10 discharge east to a cap; DD-1 a dual duct terminal whose hot deck inlet is on
// the existing hot deck main and whose cold deck duct CD-1 is laid beside it, not on it yet
const J = () => normalizeJob({
  job: 'Boxes on existing mains', z: { ceil: 9, joist: 13 },
  vavs: [
    { tag: 'VAV-1', cfm: 500, inlet: 8, xy: [20, 10], dir: [1, 0], inlet_existing: true },
    { tag: 'DD-1', cfm: 600, inlet: 8, inlet_hot: 6, xy: [20, 30], dir: [1, 0], hot_inlet_existing: true },
  ],
  runs: [
    { id: 'SA-1', sys: 'SA', pts: [[22, 10], [34, 10]], sizes: [[12, 10]], start: { k: 'vav_out', tag: 'VAV-1' }, end: { k: 'cap' } },
    { id: 'SA-2', sys: 'SA', pts: [[22, 30], [34, 30]], sizes: [[12, 10]], start: { k: 'vav_out', tag: 'DD-1' }, end: { k: 'cap' } },
    { id: 'CD-1', sys: 'SA', pts: [[5, 30.5], [16, 30.5]], sizes: [[8]], start: { k: 'open', existing: true, tap_existing: true }, end: { k: 'open' } },
  ],
}, { standards: STD });

test('a box on an existing main: its inlet is a note, not "has no inlet duct"; the mark is saved', () => {
  const j = J();
  assert.equal(box(j, 'VAV-1').inletExisting, true);
  const c = checks(j);
  assert.ok(!c.some((p) => p.key === 'vavin:VAV-1'), 'no error for its inlet');
  const note = c.find((p) => p.key === 'vavex:VAV-1');
  assert.equal(note?.sev, 'info');
  assert.equal(note.text, "VAV-1's inlet is on existing duct");
  const k = again(j);
  assert.equal(box(k, 'VAV-1').inletExisting, true, 'saved and read back');
  assert.equal(box(k, 'DD-1').hotInletExisting, true);
  assert.equal(box(k, 'DD-1').inletExisting, undefined, 'only what was marked');
});

test('a dual duct terminal with its hot deck on an existing main still wants its cold deck duct, until it is on', () => {
  const j = J();
  const c = checks(j);
  assert.ok(!c.some((p) => p.key === 'vavhot:DD-1'), 'no error for the hot deck');
  assert.equal(c.find((p) => p.key === 'vavhotex:DD-1')?.text, "DD-1's hot deck inlet is on existing duct");
  assert.ok(c.some((p) => p.key === 'vavin:DD-1' && p.sev === 'error'), 'its cold deck has no duct: still a problem');
  const res = connect(j, { run: 'CD-1', which: 'end' }, { vav: 'DD-1', side: 'in' });
  assert.ok(res.ok, res.why);
  assert.ok(!checks(j).some((p) => p.key === 'vavin:DD-1' || p.key === 'vavhot:DD-1'));
  // a box marked on existing duct that gets an inlet drawn to it after all: the note goes
  const k = J();
  box(k, 'DD-1').inletExisting = true;
  assert.ok(checks(k).some((p) => p.key === 'vavex:DD-1' && p.text === "DD-1's cold deck inlet is on existing duct"));
  connect(k, { run: 'CD-1', which: 'end' }, { vav: 'DD-1', side: 'in' });
  assert.ok(!checks(k).some((p) => p.key === 'vavex:DD-1'));
});

test('PROPERTIES sets an inlet with no duct to draw or on existing duct (setBox); a single duct box has no hot deck to mark', () => {
  const j = J();
  assert.ok(setBox(j, 'VAV-1', { inletExisting: false }).ok);
  assert.equal(box(j, 'VAV-1').inletExisting, undefined);
  assert.ok(checks(j).some((p) => p.key === 'vavin:VAV-1' && p.sev === 'error'), 'to draw: missing again');
  assert.ok(setBox(j, 'VAV-1', { inletExisting: true }).ok);
  assert.ok(!checks(j).some((p) => p.key === 'vavin:VAV-1'));
  assert.equal(setBox(j, 'VAV-1', { hotInletExisting: true }).ok, false);
  // a dual duct terminal made single: its hot deck's mark goes with its hot deck
  assert.ok(setBox(j, 'DD-1', { dual: false }).ok);
  assert.equal(box(j, 'DD-1').hotInletExisting, undefined);
});
