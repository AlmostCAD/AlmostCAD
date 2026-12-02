// Round 8, L12 (a transition that shifts sideways in plan is one piece, not two elbows and a straight): a jog in plan - a line stepping off its way and back onto it over a short slanted leg - is one fitting, an
// offset transition (AlmostCAM's rectangular transition with its outlet off to the side), when it is rectangular, no
// steeper and no longer than the Takeoff Standards' plan offset and nothing is on its slanted leg; PROPERTIES > Type makes
// it two elbows, or one piece again. Made-up jobs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { setJog, setFittingType, move, refOf } from '../src/takeoff/edit.js';
import { materialList } from '../src/takeoff/engine.js';
import { jductcamFromJob, fittingChoices } from '../src/takeoff/jductcam.js';
import { jogAt } from '../src/takeoff/jogs.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const run = (j, id) => j.runs.find((r) => r.id === id);
// a 40x12 main running east (+x) at 10'-6", then a slanted leg 62.8" along and 38.2" over to the north (its left),
// carrying on east 32x14 at the same height (feet)
const LEG = [[0, 0], [8.333, 0], [8.333 + 62.8 / 12, 38.2 / 12], [20, 38.2 / 12]];
const J = (extra = {}, pts = LEG, sizes = [[40, 12], [32, 14], [32, 14]]) => normalizeJob({
  job: 'Jog', z: { ceil: 9, joist: 14 },
  runs: [{ id: 'SA-1', sys: 'SA', pts, sizes, zs: sizes.map(() => 10.5), start: { k: 'cap' }, end: { k: 'cap' }, ...extra }],
}, { standards: STD });
const pieces = (j) => buildModel(j, { standards: STD }).pieces.filter((p) => p.run === 'SA-1');

test('the jog is found in plan: its slope, its length along the line, how far over (+ to the left)', () => {
  const j = J();
  const g = jogAt(run(j, 'SA-1').pts, 1);
  assert.ok(Math.abs(g.deg - 31.3) < 0.1 && Math.abs(g.along - 62.8) < 0.1 && Math.abs(g.off - 38.2) < 0.1);
  assert.equal(jogAt(run(j, 'SA-1').pts, 2), null, 'its second turn starts no jog');
  // a square jog (two right angles) is no slanted leg
  assert.equal(jogAt([[0, 0], [100, 0], [100, 40], [200, 40]], 1), null);
});

test('one piece: an offset transition vertex to vertex, no elbows - in the 3D, the list and what AlmostCAM gets', () => {
  const j = J();
  const ps = pieces(j);
  assert.equal(ps.filter((p) => p.kind === 'elbow').length, 0, 'no elbows');
  const t = ps.filter((p) => p.kind === 'transition');
  assert.equal(t.length, 1, 'one transition');
  assert.ok(t[0].jog && Math.abs(t[0].jog.off - 38.2) < 0.1);
  assert.deepEqual([t[0].sizeA.w, t[0].sizeA.d, t[0].sizeB.w, t[0].sizeB.d], [40, 12, 32, 14]);
  assert.ok(Math.abs(t[0].a[0] - 100) < 0.1 && Math.abs(t[0].b[1] - 38.2) < 0.1, 'from the first turn to the second');
  assert.ok(Math.abs(t[0].length - 62.8) < 0.1);
  // the straights run up to its ends
  const st = ps.filter((p) => p.kind === 'straight');
  assert.ok(st.some((p) => Math.abs(p.b[0] - 100) < 0.5) && st.some((p) => Math.abs(p.a[0] - t[0].b[0]) < 0.5 && Math.abs(p.a[1] - 38.2) < 0.5));
  const m = buildModel(j, { standards: STD });
  const row = materialList(j, m, { standards: STD }).find((r) => /Offset transition/.test(r.item));
  assert.ok(row && /40×12 → 32×14, 38" over/.test(row.size), JSON.stringify(row));
  const cam = jductcamFromJob(j, { standards: STD }).items.find((i) => i.type === 'transition_rect');
  assert.ok(cam && Math.abs(cam.offset_x - 38.25) < 0.1 && cam.offset_y === 0 && cam.width === 40 && cam.width2 === 32 && Math.abs(cam.length - 62.75) < 0.2, JSON.stringify(cam));
  // to the right of the way: offset_x negative
  const right = J({}, LEG.map((p) => [p[0], -p[1]]));
  assert.ok(jductcamFromJob(right, { standards: STD }).items.find((i) => i.type === 'transition_rect').offset_x < -38);
});

test('two elbows instead: steeper, longer, round, something on the slanted leg, its elbows set - or the person says so', () => {
  const steep = [[0, 0], [8, 0], [9, 3], [20, 3]];   // 71.6 degrees
  assert.equal(pieces(J({}, steep)).filter((p) => p.kind === 'elbow').length, 2);
  const long = [[0, 0], [5, 0], [15, 3], [25, 3]];   // 120" along
  assert.equal(pieces(J({}, long)).filter((p) => p.kind === 'elbow').length, 2, 'longer than the standards\' 96"');
  assert.equal(pieces(J({}, LEG, [[16], [16], [16]])).filter((p) => p.kind === 'elbow').length, 2, 'a round jog: two elbows');
  assert.equal(pieces(J({ fit: { 1: { elbow: 'mitered' } } })).filter((p) => p.kind === 'elbow').length, 2, 'its elbow set mitered');
  // a damper in the slanted leg
  assert.equal(pieces(J({ acc: [{ xy: [8.333 + 31.4 / 12, 19.1 / 12], type: 'volume_damper' }] })).filter((p) => p.kind === 'elbow').length, 2);
  // the person: two elbows - its elbows say it could be one piece, and Type makes it one again
  const j = J();
  assert.ok(setJog(j, { run: 'SA-1', vtx: 1 }, 'elbows').ok);
  const els = pieces(j).filter((p) => p.kind === 'elbow');
  assert.equal(els.length, 2);
  assert.ok(els.every((p) => p.jogAt === 1));
  const ch = fittingChoices(j, els[0], STD);
  assert.ok(ch.options.some((o) => o.type === 'jog_one' && /One piece/.test(o.label)));
  assert.ok(setFittingType(j, { run: 'SA-1', kind: 'elbow', vtx: 2 }, 'jog_one').ok, 'from its second elbow too');
  const t = pieces(j).find((p) => p.kind === 'transition' && p.jog);
  assert.ok(t, 'one piece again');
  const tch = fittingChoices(j, t, STD);
  assert.ok(tch.options.some((o) => o.type === 'two_elbows'));
  assert.equal(refOf(t, t.key).kind, 'transition');
  assert.ok(setFittingType(j, { run: 'SA-1', kind: 'transition', vtx: 1 }, 'two_elbows').ok);
  assert.equal(pieces(j).filter((p) => p.kind === 'elbow').length, 2);
  // written out and read back
  assert.equal(jobToDesign(j).runs[0].fit['1'].jog, 'elbows');
  assert.equal(run(normalizeJob(jobToDesign(j), { standards: STD }), 'SA-1').fit[1].jog, 'elbows');
  // the person: one piece past the standards (up to 60 degrees), never a round one or a steeper one
  const s = J({}, [[0, 0], [8, 0], [9.5, 2.25], [20, 2.25]]);   // 56.3 degrees
  assert.equal(pieces(s).filter((p) => p.kind === 'elbow').length, 2);
  assert.ok(setJog(s, { run: 'SA-1', vtx: 1 }, 'one').ok);
  assert.ok(pieces(s).some((p) => p.jog));
  assert.match(setJog(J({}, steep), { run: 'SA-1', vtx: 1 }, 'one').why, /too steep/);
  assert.match(setJog(J({}, LEG, [[16], [16], [16]]), { run: 'SA-1', vtx: 1 }, 'one').why, /rectangular/);
});

test('one size: an offset in plan; a jog that also drops is one piece over and down; moved, it slides along its line', () => {
  const j = J({}, LEG, [[40, 12], [40, 12], [40, 12]]);
  const t = pieces(j).find((p) => p.jog);
  assert.equal(refOf(t, t.key).kind, 'offset');
  const row = materialList(j, buildModel(j, { standards: STD }), { standards: STD }).find((r) => /Offset in plan/.test(r.item));
  assert.ok(row && /^40×12, 38" over$/.test(row.size), JSON.stringify(row));
  assert.ok(fittingChoices(j, t, STD).options.some((o) => o.type === 'offset_two_way'));
  // down 18" in the slanted leg
  const d = normalizeJob({ job: 'Jog', z: { ceil: 9, joist: 14 }, runs: [{ id: 'SA-1', sys: 'SA', pts: LEG, sizes: [[40, 12], [32, 14], [32, 14]], zs: [12, 10.5, 10.5], start: { k: 'cap' }, end: { k: 'cap' } }] }, { standards: STD });
  const td = pieces(d).find((p) => p.jog);
  assert.ok(td && td.offset && Math.abs(td.b[2] - td.a[2] + 18) < 0.01);
  const cam = jductcamFromJob(d, { standards: STD }).items.find((i) => i.type === 'transition_rect');
  assert.equal(cam.offset_y, -18);
  // moved 6" along: both turns go along the line, the slant stays
  const before = run(j, 'SA-1').pts.map((p) => p.slice());
  assert.ok(move(j, [{ run: 'SA-1', kind: 'offset', vtx: 1 }], [6, 2, 0]).ok);
  const after = run(j, 'SA-1').pts;
  assert.ok(Math.abs(after[1][0] - before[1][0] - 6) < 0.01 && Math.abs(after[2][0] - before[2][0] - 6) < 0.01 && Math.abs(after[2][1] - before[2][1]) < 0.01);
  // the heights worked out again keep it one piece
  const h = solveHeights(J(), { standards: STD, all: true }).job;
  assert.ok(buildModel(h, { standards: STD }).pieces.some((p) => p.jog));
});
