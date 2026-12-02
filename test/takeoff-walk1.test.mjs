// Tests for TAKEOFF's fixes from a walk-through (0.43.0): a grille turns (Rotate) and meets its
// drop duct the right way; a sidewall grille or register on a duct's very end; a duct's end dropping straight to a
// diffuser; shoe taps drawn and sent; a damper in a joint of straight, clear of a transition; a square-to-round into a
// box's round inlet; an offset drawn as its Type; the box's airflow note says where the air stops. Made-up jobs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, airMount, parseAirType } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { pieceGeometry, partGeometry } from '../src/takeoff/render.js';
import { runChecks } from '../src/takeoff/checks.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { rotate, setDropMount, setFittingType, setEnd, connect, setOffsetAngle, addDeviceOnEnd, nextDeviceTag } from '../src/takeoff/edit.js';
import { jductcamFromJob } from '../src/takeoff/jductcam.js';
import { tapTypes, fittingSpec } from '../src/duct/jdfittings.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const model = (j) => buildModel(j, { standards: STD });
const solved = (j) => solveHeights(j, { standards: STD }).job;
const run = (j, id) => j.runs.find((r) => r.id === id);

// an exhaust main up the page with a 12x6 branch tapped on it by a shoe, ending at a sidewall grille; a supply main with
// a 6x6 branch ending at a sidewall register; a VAV box fed by a 12x12 rectangular duct into its 10" round inlet
const D = () => normalizeJob({
  job: 'Walk-through', z: { ceil: 8, joist: 12 },
  air_types: {
    I: { service: 'EXHAUST', type: 'GRILLE', face_in: '14 x 8', neck_in: '12 x 6', mfr: 'TITUS', model: '355FL' },
    E: { service: 'SUPPLY', type: 'REGISTER', face_in: '8 x 8', neck_in: '6 x 6', mfr: 'TITUS', model: '301FL' },
    A: { service: 'SUPPLY', type: 'DIFFUSER', face_in: '24 x 24', neck_in: '8" DIA', mfr: 'TITUS', model: 'TMS' },
  },
  runs: [
    { id: 'EA-1', sys: 'EA', pts: [[0, 0], [0, 40]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'riser' } },
    { id: 'EA-2', sys: 'EA', pts: [[-8, 20], [0, 20]], sizes: [[12, 6]], start: { k: 'drop', grille: 'I-1', mount: 'end' }, end: { k: 'tap', on: 'EA-1', jt: { type: 'rect_shoe_tap' }, flare: [0, 1] } },
    { id: 'SA-1', sys: 'SA', pts: [[20, 0], [20, 30]], sizes: [[12, 12]], start: { k: 'cap' }, end: { k: 'vav_in', tag: 'V1' } },
    { id: 'SA-2', sys: 'SA', pts: [[20, 32], [20, 44]], sizes: [[10, 8]], start: { k: 'vav_out', tag: 'V1' }, end: { k: 'cap' } },
    { id: 'SA-3', sys: 'SA', pts: [[30, 0], [30, 30]], sizes: [[14, 10]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'SA-4', sys: 'SA', pts: [[30, 10], [40, 10]], sizes: [[6, 6]], start: { k: 'tap', on: 'SA-3' }, end: { k: 'open' } },
  ],
  vavs: [{ tag: 'V1', xy: [20, 31], inlet: 10, dir: [0, 1], cfm: 300 }],
  terminals: [
    { tag: 'I-1', type: 'I', xy: [-8, 20], cfm: 200 },
    { tag: 'E-1', type: 'E', xy: [41, 10], cfm: 100 },
    { tag: 'A-1', type: 'A', xy: [20, 50], cfm: 300 },
  ],
}, { standards: STD });
const job = () => solved(D());

test('a sidewall grille or register is known from its schedule line (Titus 300 / 350 FL, "sidewall", "duct mount")', () => {
  assert.equal(airMount('TITUS 355FL 14 x 8'), 'side');
  assert.equal(airMount('TITUS 301FL 8 x 8'), 'side');
  assert.equal(airMount('Price SDR sidewall register'), 'side');
  assert.equal(airMount('TITUS TMS-AA 24 x 24'), null);
  assert.equal(parseAirType('I', { service: 'EXHAUST', type: 'GRILLE', mfr: 'TITUS', model: '355FL' }).mount, 'side');
});

test('a grille on a duct\'s very end stands up across the end, facing out; Drop to Ceiling and back', () => {
  const j = job();
  assert.equal(run(j, 'EA-2').start.mount, 'end', 'kept in the takeoff');
  assert.equal(jobToDesign(j).runs.find((r) => r.id === 'EA-2').start.mount, 'end', 'saved');
  const m = model(j);
  const g = m.parts.find((p) => p.tag === 'I-1');
  assert.ok(g.mount, 'mounted on the end');
  assert.ok(Math.abs(g.mount.dir[0] + 1) < 1e-6, 'facing out of the duct (west)');
  assert.ok(partGeometry(g).length >= 2, 'its face is drawn');
  assert.ok(!m.pieces.some((p) => p.run === 'EA-2' && p.drop), 'no drop down to it');
  assert.ok(!runChecks(j, m, { standards: STD }).some((p) => p.key === 'grille:I-1'), 'connected');
  assert.ok(setDropMount(j, 'I-1', 'ceiling').ok);
  assert.equal(run(j, 'EA-2').start.mount, undefined);
  assert.ok(!model(j).parts.find((p) => p.tag === 'I-1').mount, 'in the ceiling now');
  assert.equal(setDropMount(j, 'E-1', 'end').ok, false, 'nothing drops to E-1 yet');
});

test('a duct\'s end dragged onto a sidewall register sits it on the end; onto a ceiling diffuser it drops to it (no flex)', () => {
  const j = job();
  assert.ok(connect(j, { run: 'SA-4', which: 'end' }, { terminal: 'E-1' }).ok);
  assert.deepEqual(run(j, 'SA-4').end, { k: 'drop', grille: 'E-1', mount: 'end' });
  const m = model(j);
  assert.ok(m.parts.find((p) => p.tag === 'E-1').mount, 'E-1 on the end');
  const probs = runChecks(j, m, { standards: STD });
  assert.ok(!probs.some((p) => p.key === 'fed:E-1'), 'E-1 is fed by the duct');
  assert.ok(connect(j, { run: 'SA-2', which: 'end' }, { terminal: 'A-1' }).ok);
  assert.equal(run(j, 'SA-2').end.k, 'drop');
  assert.ok(!j.terminals.find((t) => t.tag === 'A-1').feed, 'no flex');
  const m2 = model(j);
  assert.ok(m2.parts.some((p) => p.tag === 'A-1' && p.kind === 'diffuser' && p.dropped), 'the diffuser on its drop');
  assert.ok(!runChecks(j, m2, { standards: STD }).some((p) => p.key === 'fed:A-1'), 'A-1 is fed');
});

test('Rotate turns an air device about its own middle: its face and neck turn, nothing moves', () => {
  const j = job();
  const t = j.terminals.find((x) => x.tag === 'A-1');
  const xy = t.xy.slice();
  assert.ok(rotate(j, [{ terminal: 'A-1', part: 'device' }], 90, xy).ok);
  assert.deepEqual(t.xy, xy, 'it stays where it is');
  assert.equal(t.rot, 90);
  assert.ok(rotate(j, [{ terminal: 'A-1', part: 'device' }], 270, xy).ok);
  assert.equal(t.rot, undefined, 'a whole turn round is no turn');
  assert.ok(rotate(j, [{ terminal: 'A-1', part: 'device' }], -45, xy).ok);
  assert.equal(t.rot, 315);
  assert.equal(normalizeJob(jobToDesign(j), { standards: STD }).terminals.find((x) => x.tag === 'A-1').rot, 315, 'saved and read back');
});

test('a rectangular neck on a drop meets the duct\'s end its width across the duct', () => {
  const j = job();
  assert.ok(setDropMount(j, 'I-1', 'ceiling').ok);
  const g = model(j).parts.find((p) => p.tag === 'I-1');
  // EA-2 runs east-west: the 12" side of the neck lies north-south (turned a quarter round)
  assert.ok(Math.abs(Math.abs(g.rot) - Math.PI / 2) < 0.01, `turned ${g.rot}`);
});

test('a shoe tap is drawn opening the way it was read, and goes to AlmostCAM as its straight tap with a note', () => {
  const j = job();
  const m = model(j);
  const c = m.pieces.find((p) => p.run === 'EA-2' && p.kind === 'collar');
  assert.ok(c?.shoe, 'the collar is a shoe');
  assert.deepEqual(c.shoe.flare.map(Math.round), [0, 1, 0]);
  assert.ok(pieceGeometry(c).length === 1);
  assert.ok(tapTypes({ shape: 'rect' }, { shape: 'rect' }).includes('rect_shoe_tap'), 'offered on a rect main');
  assert.ok(fittingSpec('rect_shoe_tap')?.local, 'AlmostCAD\'s own until AlmostCAM has one');
  const out = jductcamFromJob(j, { standards: STD });
  assert.ok(out.items.some((i) => i.type === 'rect_tap' && i.piece === 'EA-2'), 'sent as a straight tap');
  assert.ok(out.specials.some((s) => /SHOE TAP/.test(s._special)), 'the shoe said in the notes');
  // a round branch's shoe is AlmostCAM's own
  assert.ok(setFittingType(j, { run: 'EA-2', kind: 'collar', which: 'end' }, 'rect_tap').ok);
  assert.ok(!model(j).pieces.find((p) => p.run === 'EA-2' && p.kind === 'collar').shoe, 'a straight tap again');
});

test('a damper read on the plan sits in its joint of straight (as long as the joint), never in a transition', () => {
  const j = job();
  // SA-3: 14x10 for 30 ft; a damper 9 ft along it
  run(j, 'SA-3').acc = [{ xy: [30 * 12, 9 * 12], type: 'damper_sleeve_rect' }];
  const m = model(j);
  const d = m.pieces.find((p) => p.run === 'SA-3' && p.kind === 'accessory');
  assert.ok(d.inJoint, 'in a joint');
  const L = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
  assert.ok(L >= 12, `at least 12" of straight (${L})`);
  // a duct changing size right past the damper: the damper stays clear of the transition
  const k = D();
  k.runs.find((r) => r.id === 'SA-3').pts = [[30 * 12, 0], [30 * 12, 10 * 12], [30 * 12, 30 * 12]];
  k.runs.find((r) => r.id === 'SA-3').segs = [{ size: { shape: 'rect', w: 6, d: 6 } }, { size: { shape: 'rect', w: 14, d: 10 } }];
  k.runs.find((r) => r.id === 'SA-3').acc = [{ xy: [30 * 12, 10 * 12 - 4], type: 'damper_sleeve_rect', len: 12 }];
  const mk = model(solved(k));
  const acc = mk.pieces.find((p) => p.run === 'SA-3' && p.kind === 'accessory');
  const tr = mk.pieces.find((p) => p.run === 'SA-3' && p.kind === 'transition');
  assert.ok(acc && tr);
  assert.ok(Math.max(acc.a[1], acc.b[1]) <= Math.min(tr.a[1], tr.b[1]) + 0.01, `the damper (${acc.a[1]}..${acc.b[1]}) ends before the transition (${tr.a[1]})`);
});

test('a rectangular duct into a box\'s round inlet gets its square-to-round; the inlet check is quiet', () => {
  const j = job();
  const m = model(j);
  const t = m.pieces.find((p) => p.run === 'SA-1' && p.kind === 'transition' && p.toBox === 'V1');
  assert.ok(t, 'a transition at the box');
  assert.equal(t.sizeB.shape, 'round');
  assert.equal(t.sizeB.w, 10);
  assert.ok(!runChecks(j, m, { standards: STD }).some((p) => p.key === 'inlet:SA-1'), 'no "should match the box"');
  const out = jductcamFromJob(j, { standards: STD });
  assert.ok(out.items.some((i) => i.type === 'square_to_round' && i.piece === 'SA-1'), 'sent as a square-to-round');
});

test('an offset is drawn as its Type: one gored piece bends smoothly, two elbows have straight between them', () => {
  const k = D();
  const r = k.runs.find((x) => x.id === 'SA-3');
  r.segs = [{ size: { shape: 'round', w: 10, d: 10 }, z: 120 }, { size: { shape: 'round', w: 10, d: 10 }, z: 132 }];
  r.pts = [[30 * 12, 0], [30 * 12, 10 * 12], [30 * 12, 30 * 12]];
  const j = k;
  const off = () => model(j).pieces.find((p) => p.run === 'SA-3' && p.kind === 'transition' && p.offset);
  assert.ok(off(), 'an offset');
  const smooth = pieceGeometry(off())[0].geo.attributes.position.count;
  assert.ok(setFittingType(j, { run: 'SA-3', kind: 'offset', vtx: 1 }, 'two_elbows').ok);
  assert.equal(off().offType, 'two_elbows');
  const elbows = pieceGeometry(off());
  assert.ok(elbows.length === 3, 'the sloped duct and a joint at each elbow');
  assert.notEqual(elbows[0].geo.attributes.position.count, smooth, 'drawn differently');
  void setOffsetAngle;
});

test('a box whose discharge duct reaches no air device says so, its duct ringed with it', () => {
  const j = job();
  // SA-2 leaves V1 and ends capped (A-1 is not on it); another diffuser tied to a box says the takeoff ties them
  j.terminals.push({ tag: 'A-9', kind: 'diffuser', sys: 'SA', type: 'A', cfm: 50, xy: [600, 600], vav: 'V0', feed: null, neck: null, face: null, vd: false });
  const p = runChecks(j, model(j), { standards: STD }).find((x) => x.key === 'boxcfm:V1');
  assert.ok(p, 'flagged');
  assert.match(p.text, /no diffusers fed from it/);
  assert.match(p.sub, /SA-2 leaves it but reaches no diffuser or grille/);
  assert.ok(p.items.includes('run:SA-2'), 'its discharge duct ringed');
  void setEnd;
});

test('a grille on a collar sits right under its duct, its neck straight up - not beside it with a long neck', () => {
  const j = solved(normalizeJob({
    job: 'Collar', z: { ceil: 8, joist: 12 },
    air_types: { D: { service: 'RETURN', type: 'GRILLE', face_in: '24 x 24', neck_in: '12 x 12', mfr: 'TITUS', model: '350RL' } },
    runs: [{ id: 'RA-1', sys: 'RA', pts: [[0, 0], [0, 40]], sizes: [[12, 10]], start: { k: 'cap' }, end: { k: 'cap' } }],
    terminals: [{ tag: 'D-1', type: 'D', xy: [2.5, 20], cfm: 300 }],
    collars: [{ grille: 'D-1', run: 'RA-1', xy: [0, 20] }],
  }, { standards: STD }));
  const g = model(j).parts.find((p) => p.kind === 'grille' && p.tag === 'D-1');
  const r = run(j, 'RA-1');
  assert.ok(g, 'the grille is built');
  assert.ok(Math.abs(g.at[0] - r.pts[0][0]) < 0.01, `under the duct (${g.at[0]} vs ${r.pts[0][0]})`);
  assert.ok(Math.abs(g.at[1] - j.collars[0].xy[1]) < 0.01);
});

test('Grille on End: a new air device of the schedule\'s type on a duct\'s open end, standing on it (sidewall) or in the ceiling', () => {
  const j = job();
  assert.equal(run(j, 'SA-4').end.k, 'open');
  const res = addDeviceOnEnd(j, { run: 'SA-4', which: 'end' }, 'E');
  assert.ok(res.ok, res.why);
  assert.equal(res.tag, 'E-2', 'the next free E tag');
  const t = j.terminals.find((x) => x.tag === 'E-2');
  assert.deepEqual(t.xy, run(j, 'SA-4').pts.at(-1).slice(0, 2), 'at the duct\'s end');
  assert.deepEqual(run(j, 'SA-4').end, { k: 'drop', grille: 'E-2', mount: 'end' }, 'a sidewall register stands on the end');
  // built: a register on the end, no drop piece
  const m = model(j);
  assert.ok(m.parts.some((p) => p.tag === 'E-2'), 'drawn');
  // a type of another system is refused in words; a connected end too
  assert.match(addDeviceOnEnd(job(), { run: 'SA-4', which: 'end' }, 'I').why, /exhaust/i);
  assert.match(addDeviceOnEnd(j, { run: 'SA-4', which: 'end' }, 'E').why, /connected/);
  // no type: a grille of no type, its neck the duct's size, G-1
  const j2 = job();
  const r2 = addDeviceOnEnd(j2, { run: 'SA-4', which: 'end' }, null);
  assert.equal(r2.tag, 'G-1');
  assert.deepEqual(j2.terminals.find((x) => x.tag === 'G-1').neck, run(j2, 'SA-4').segs.at(-1).size);
  assert.equal(nextDeviceTag(j2, 'G'), 'G-2');
});
