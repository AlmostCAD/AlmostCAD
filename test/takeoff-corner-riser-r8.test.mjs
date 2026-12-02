// Round 8, L13 (a riser at a duct's corner builds two bends, as the shop makes it): where a line turns and
// changes height at once, a riser on the corner - an elbow off the run into the riser and an elbow out of it into the next
// leg - when the offset there is as steep as it goes, has no room in the next leg, or PROPERTIES says so; round, square,
// or the next leg the same duct turned. AlmostCAM reads an elbow's width as the side that turns: an elbow bending up or
// down sends its depth as its width. Made-up jobs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { setCornerRiser, refOf } from '../src/takeoff/edit.js';
import { materialList } from '../src/takeoff/engine.js';
import { jductcamFromJob, bendSize } from '../src/takeoff/jductcam.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
// a 28x28 north 20 ft at 10'-9" to its middle, its corner, then west 6 ft at 3'-1" into a unit's side (open)
const J = ({ sizes = [[28, 28], [28, 28]], zs = [10.75, 37 / 12], fit, pts = [[0, 0], [0, 20], [-6, 20]] } = {}) => normalizeJob({
  job: 'Corner', z: { ceil: 9, joist: 14 },
  runs: [{ id: 'SA-1', sys: 'SA', pts, sizes, zs, start: { k: 'cap' }, end: { k: 'open' }, ...(fit ? { fit } : {}) }],
}, { standards: STD });
const pieces = (j) => buildModel(j, { standards: STD }).pieces.filter((p) => p.run === 'SA-1');

test('a riser on the corner: two elbows and the riser between them - no turn in plan and no offset after it', () => {
  const j = J();
  const ps = pieces(j);
  const corner = ps.filter((p) => p.cornerRiser === 1);
  assert.equal(corner.filter((p) => p.kind === 'elbow').length, 2, 'two elbows');
  const riser = corner.find((p) => p.kind === 'straight');
  assert.ok(riser && riser.riser, 'the riser between them');
  assert.ok(Math.abs(riser.a[0]) < 0.01 && Math.abs(riser.a[1] - 240) < 0.01 && riser.a[2] > riser.b[2], 'on the corner, down');
  assert.equal(ps.filter((p) => p.kind === 'transition').length, 0, 'no offset');
  assert.equal(ps.filter((p) => p.kind === 'elbow' && p.cornerRiser == null).length, 0, 'no turn in plan');
  // the legs run up to the elbows, each at its own height
  const st = ps.filter((p) => p.kind === 'straight' && p.cornerRiser == null);
  assert.ok(st.some((p) => Math.abs(p.b[1] - (240 - 28)) < 0.5 && Math.abs(p.b[2] - 129) < 0.01), 'the run ends one radius short of the corner');
  assert.ok(st.some((p) => Math.abs(p.a[0] + 28) < 0.5 && Math.abs(p.a[2] - 37) < 0.01), 'the next leg starts one radius off it');
  // the list and AlmostCAM: two 90 degree elbows and a riser
  const m = buildModel(j, { standards: STD });
  const rows = materialList(j, m, { standards: STD });
  assert.equal(rows.find((r) => /^Radius elbow 90°/.test(r.item) && r.size === '28×28')?.qty, 2);
  assert.ok(rows.some((r) => r.item === 'Riser' && r.size === '28×28'));
  const items = jductcamFromJob(j, { standards: STD }).items;
  assert.equal(items.filter((i) => i.type === 'radius_elbow').length, 2);
  assert.ok(!items.some((i) => i.type === 'transition_rect'), 'no offset sent');
  // picked, any of its three pieces is the corner
  assert.deepEqual(refOf(riser, riser.key), { run: 'SA-1', kind: 'elbow', vtx: 1 });
});

test('when it is one: as steep as it goes, no room, or PROPERTIES - and when it cannot be', () => {
  // a long next leg with room for the 45-degree offset: the turn in plan and the offset, as before
  const roomy = J({ pts: [[0, 0], [0, 20], [-30, 20]] });
  assert.ok(!pieces(roomy).some((p) => p.cornerRiser != null));
  assert.ok(pieces(roomy).some((p) => p.kind === 'elbow' && p.riserCan), 'its elbow says it could be a riser on the corner');
  // its offset made as steep as it goes (Slope 90 degrees): a riser on the corner
  assert.ok(pieces(J({ pts: [[0, 0], [0, 20], [-30, 20]], fit: { 1: { offset_deg: 90 } } })).some((p) => p.cornerRiser === 1));
  // PROPERTIES: Height change
  assert.ok(setCornerRiser(roomy, { run: 'SA-1', vtx: 1 }, true).ok);
  assert.ok(pieces(roomy).some((p) => p.cornerRiser === 1));
  assert.equal(jobToDesign(roomy).runs[0].fit['1'].riser, true);
  assert.equal(run(normalizeJob(jobToDesign(roomy), { standards: STD }), 'SA-1').fit[1].riser, true);
  const back = J();
  assert.ok(setCornerRiser(back, { run: 'SA-1', vtx: 1 }, false).ok);
  assert.ok(!pieces(back).some((p) => p.cornerRiser != null), 'an offset after the turn again');
  // a height change smaller than the duct: no room for two bends
  assert.ok(!pieces(J({ zs: [10.75, 10] })).some((p) => p.cornerRiser != null));
  // a 24x12 both ways: it would come out turned - its turn in plan stays (three bends)
  assert.ok(!pieces(J({ sizes: [[24, 12], [24, 12]] })).some((p) => p.cornerRiser != null));
  // the next leg the same duct turned (12x24): a riser on the corner
  assert.ok(pieces(J({ sizes: [[24, 12], [12, 24]] })).some((p) => p.cornerRiser === 1));
  // round: two gored elbows
  const rd = J({ sizes: [[16], [16]] });
  assert.equal(pieces(rd).filter((p) => p.cornerRiser === 1 && p.kind === 'elbow').length, 2);
  assert.equal(jductcamFromJob(rd, { standards: STD }).items.filter((i) => i.type === 'gore_elbow').length, 2);
  assert.match(setCornerRiser(J({ zs: [10.75, 10.75] }), { run: 'SA-1', vtx: 1 }, true).why, /does not change height/);
});

test('AlmostCAM: an elbow turning up or down turns its depth (a riser\'s turn on a 24x12 is a 12-wide elbow)', () => {
  assert.deepEqual(bendSize({ kind: 'elbow', radialIsWidth: false }, { shape: 'rect', w: 24, d: 12 }), { shape: 'rect', w: 12, d: 24 });
  assert.deepEqual(bendSize({ kind: 'elbow', radialIsWidth: true }, { shape: 'rect', w: 24, d: 12 }), { shape: 'rect', w: 24, d: 12 });
  assert.deepEqual(bendSize({ kind: 'elbow', mitered: true, dirA: [1, 0, 0], dirB: [0, 0, 1] }, { shape: 'rect', w: 24, d: 12 }), { shape: 'rect', w: 12, d: 24 });
  const j = normalizeJob({ job: 'Up', z: { ceil: 9, joist: 14 }, runs: [{ id: 'EA-1', sys: 'EA', pts: [[0, 0], [20, 0]], sizes: [[24, 12]], zs: [10], start: { k: 'cap' }, end: { k: 'riser' } }] }, { standards: STD });
  const el = jductcamFromJob(j, { standards: STD }).items.find((i) => /elbow/.test(i.type));
  assert.ok(el && el.width === 12 && el.depth === 24, JSON.stringify(el));
});
