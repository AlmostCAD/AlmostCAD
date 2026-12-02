// TAKEOFF's rated-wall check (0.104.0): a wall with a fire rating (an IFC model's FireRating, or a wall marked by hand) that a duct
// goes through needs the right damper where it goes through. Made-up walls (test/fixtures/ifcstep.mjs): a 4000 x 200 x 3000 mm wall
// along X with a sleeve cut through it, a duct line through the sleeve; the answers are worked by hand (a line through a box
// meets its two faces; 1 HR is 60 min).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ifcMeshes } from '../src/takeoff/ifcmesh.js';
import { prepareModel, modelMatrix } from '../src/takeoff/clash.js';
import { parseRating, ratingWords, ratedWalls, ratedProblems, ratedWallsOf, ratedWallsJson, handWall } from '../src/takeoff/ratedwalls.js';
import { runChecks, kindsRun, CHECK_WORDS, passedText } from '../src/takeoff/checks.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { normalizeJob, jobToDesign } from '../src/takeoff/job.js';
import { addRatedWall, editRatedWall, deleteRatedWall, addDamperAt } from '../src/takeoff/edit.js';
import { Step } from './fixtures/ifcstep.mjs';
import fs from 'node:fs';

const sample = () => normalizeJob(JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8')), { standards: {} });
const IN = (mm) => mm / 25.4;
const rect = (w, d) => ({ shape: 'rect', w, d });

/** A model with one wall (pset text, on the type instead when `onType`) and a sleeve opening at x 1000 mm. */
function wallModel({ rating = '2HR', onType = false, name = 'Corridor wall', sleeve = true, extra = null } = {}) {
  const s = new Step();
  s.units('mm');
  const o = s.lp();
  const wp = s.lp(o, [0, 0, 0]);
  const wall = s.el('IFCWALL', name, wp, [s.extrude(s.rect(4000, 200, [2000, 0]), 3000)]);
  if (sleeve) {
    const op = s.el('IFCOPENINGELEMENT', 'sleeve', s.lp(wp, [1000, 0, 1500], [0, 1, 0], [1, 0, 0]), [s.extrude(s.rect(500, 400), 400, [0, 0, -200])]);
    s.add('IFCRELVOIDSELEMENT', "'v1'", '$', '$', '$', wall, op);
  }
  if (rating !== null) {
    const pr = s.add('IFCPROPERTYSINGLEVALUE', "'FireRating'", '$', `IFCLABEL('${rating}')`, '$');
    const ps = s.add('IFCPROPERTYSET', "'ps1'", '$', "'Pset_WallCommon'", '$', `(${pr})`);
    if (onType) {
      const ty = s.add('IFCWALLTYPE', "'wt1'", '$', "'Type A'", '$', '$', `(${ps})`, '$', '$', '$', '.STANDARD.');
      s.add('IFCRELDEFINESBYTYPE', "'rt1'", '$', '$', '$', `(${wall})`, ty);
    } else s.add('IFCRELDEFINESBYPROPERTIES', "'rp1'", '$', '$', '$', `(${wall})`, ps);
  }
  if (extra) extra(s, o);
  return ifcMeshes(s.text());
}
const linkedOf = (meshes, matrix = null, name = 'Arch.ifc') => [{ id: 'M1', name, serial: 1, prepared: prepareModel(meshes), matrix: matrix || modelMatrix(meshes.origin), trades: new Set(['architecture']) }];

/** A duct line along Y through the sleeve (x 1000 mm = 39.37"), 78.74" up (2000 mm), 14 x 10; with a damper when `acc`. */
const jobWith = (acc = [], extra = {}) => ({
  runs: [{ id: 'SA-3', sys: 'SA', pts: [[IN(1000), -120], [IN(1000), 120]], segs: [{ size: rect(20, 12), z: IN(2000) }], start: { k: 'cap' }, end: { k: 'cap' }, acc }],
  terminals: [], vavs: [], collars: [], rooms: [], equipment: [], schedules: { vav: [], rtu: [], fans: [] }, types: {}, flags: [], heights: { ceiling: 108, structure: 150 }, ...extra,
});
const check = (job, linked, standards = { ratedWall: { minMinutes: 0, reachIn: 0 } }) => {
  const model = buildModel(job, { standards });
  return ratedWalls(job, model, { standards, linked });
};

test('a rating: hours, minutes, none, text, smoke', () => {
  assert.deepEqual(parseRating('2HR'), { text: '2HR', minutes: 120, kind: 'fire', known: true });
  assert.equal(parseRating('1 hour').minutes, 60);
  assert.equal(parseRating('1-1/2 HR').minutes, 90);
  assert.equal(parseRating('3/4 HR').minutes, 45);
  assert.equal(parseRating('90 min').minutes, 90);
  assert.equal(parseRating('1.5 h').minutes, 90);
  for (const none of ['', 'none', 'None', '0', '0 HR', 'n/a', '-', 'Not rated', 'No']) assert.equal(parseRating(none), null, `"${none}" is not rated`);
  const odd = parseRating('Rated');
  assert.equal(odd.known, false); assert.equal(odd.minutes, 0); assert.equal(odd.kind, 'fire');
  assert.equal(parseRating('1 HR smoke').kind, 'both');
  assert.equal(parseRating('', 'Smoke Barrier 3in').kind, 'smoke');
  assert.equal(parseRating('', 'Basic Wall'), null, 'no rating, no word: not a rated wall');
  assert.equal(ratingWords({ minutes: 60 }), '1 HR'); assert.equal(ratingWords({ minutes: 90 }), '1-1/2 HR'); assert.equal(ratingWords({ minutes: 0 }), 'rating not given');
});

test('ifcmesh keeps a wall\'s rating, on the wall or on its type, and its triangles before the sleeve is cut', () => {
  const a = wallModel({ rating: '2HR' });
  const w = a.elements.find((e) => e.name === 'Corridor wall');
  assert.equal(w.rated.minutes, 120);
  assert.equal(w.rated.kind, 'fire');
  assert.equal(w.rated.uncut.indices.length, 36, 'the whole wall: a box of 12 triangles');
  assert.ok(w.indices.length > 36, 'the wall with its sleeve cut has more');
  assert.equal(wallModel({ rating: '1 HR', onType: true }).elements.find((e) => e.name === 'Corridor wall').rated.minutes, 60);
  assert.equal(wallModel({ rating: 'none' }).elements.find((e) => e.name === 'Corridor wall').rated.rated, false, 'none: kept as not rated');
  assert.equal(wallModel({ rating: null }).elements.find((e) => e.name === 'Corridor wall').rated, undefined);
});

test('a duct through a rated wall with no damper: an error row; with the right damper: none', () => {
  const linked = linkedOf(wallModel({ rating: '1 HR' }));
  const bare = check(jobWith(), linked);
  assert.equal(bare.crossings.length, 1);
  const c = bare.crossings[0];
  assert.equal(c.run, 'SA-3');
  assert.equal(c.kind, 'fire');
  near(c.in[1], IN(-100), 0.01); near(c.out[1], IN(100), 0.01); near(c.mid[1], 0, 0.01);
  const rows = ratedProblems(jobWith(), bare);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'rated'); assert.equal(rows[0].sev, 'error');
  assert.equal(rows[0].text, 'SA-3 20x12 crosses a 1 HR wall with no fire damper');
  assert.match(rows[0].sub, /^Wall in Arch\.ifc \(Corridor wall\): 1 HR, 7\.9" through it/);
  assert.equal(rows[0].fix.do, 'addDamper'); assert.equal(rows[0].fix.type, 'fire_damper');
  near(rows[0].fix.xy[0], IN(1000), 0.01);
  // a fire damper in the wall (16 in long, centered on it): done. A smoke damper alone does not do for a fire wall.
  assert.equal(check(jobWith([{ xy: [IN(1000), 0], type: 'fire_damper' }]), linked).crossings.length, 0);
  assert.equal(check(jobWith([{ xy: [IN(1000), 0], type: 'fire_smoke_damper' }]), linked).crossings.length, 0);
  assert.equal(check(jobWith([{ xy: [IN(1000), 0], type: 'smoke_damper' }]), linked).crossings.length, 1);
  assert.equal(check(jobWith([{ xy: [IN(1000), 0], type: 'volume_damper' }]), linked).crossings.length, 1);
});

test('a damper outside the wall counts only within the reach (Standards ratedWall.reachIn)', () => {
  const linked = linkedOf(wallModel({ rating: '1 HR' }));
  // a damper 16 in long centered 30 in from the wall's middle: its near end is 22 in from the wall's face (4 in + ... 30 - 8 - 4 = 18 from the face)
  const far = jobWith([{ xy: [IN(1000), 30], type: 'fire_damper' }]);
  assert.equal(check(far, linked, { ratedWall: { minMinutes: 0, reachIn: 0 } }).crossings.length, 1);
  assert.equal(check(far, linked, { ratedWall: { minMinutes: 0, reachIn: 12 } }).crossings.length, 1, '12 in is not enough');
  assert.equal(check(far, linked, { ratedWall: { minMinutes: 0, reachIn: 24 } }).crossings.length, 0);
});

test('a smoke barrier needs a smoke damper, a fire and smoke wall the combination (or both)', () => {
  const smoke = linkedOf(wallModel({ rating: 'Smoke Barrier', name: 'Smoke Barrier wall' }));
  assert.equal(check(jobWith(), smoke).crossings[0].kind, 'smoke');
  assert.equal(check(jobWith([{ xy: [IN(1000), 0], type: 'fire_damper' }]), smoke).crossings.length, 1);
  assert.equal(check(jobWith([{ xy: [IN(1000), 0], type: 'smoke_damper' }]), smoke).crossings.length, 0);
  const both = linkedOf(wallModel({ rating: '1 HR smoke' }));
  assert.equal(check(jobWith(), both).crossings[0].kind, 'both');
  assert.equal(check(jobWith([{ xy: [IN(1000), 0], type: 'fire_damper' }]), both).crossings.length, 1);
  assert.equal(check(jobWith([{ xy: [IN(1000), 0], type: 'fire_smoke_damper' }]), both).crossings.length, 0);
  const text = ratedProblems(jobWith(), check(jobWith(), both))[0].text;
  assert.match(text, /with no combination fire \/ smoke damper$/);
});

test('an unknown rating is a warning; a minimum rating leaves lesser walls out; no rating is no wall', () => {
  const odd = linkedOf(wallModel({ rating: 'Rated' }));
  const rows = ratedProblems(jobWith(), check(jobWith(), odd));
  assert.equal(rows[0].sev, 'warn');
  assert.match(rows[0].text, /crosses a rated wall, rating not given with no fire damper|crosses a rated wall, rating not given/);
  const one = linkedOf(wallModel({ rating: '1 HR' }));
  assert.equal(check(jobWith(), one, { ratedWall: { minMinutes: 90, reachIn: 0 } }).crossings.length, 0, 'a 1 HR wall under a 90 minute minimum');
  assert.equal(check(jobWith(), one, { ratedWall: { minMinutes: 60, reachIn: 0 } }).crossings.length, 1);
  assert.equal(check(jobWith(), odd, { ratedWall: { minMinutes: 600, reachIn: 0 } }).crossings.length, 1, 'an unknown rating counts as rated');
  assert.equal(check(jobWith(), linkedOf(wallModel({ rating: 'none' }))).crossings.length, 0);
  const none = check(jobWith(), linkedOf(wallModel({ rating: null })));
  assert.equal(none.crossings.length, 0);
  assert.match(none.notes[0].text, /has 1 wall and none has a fire rating/);
});

test('a line that misses the wall, and a model placed elsewhere', () => {
  const m = wallModel({ rating: '1 HR' });
  const job = jobWith();
  job.runs[0].pts = [[IN(1000), 200], [IN(1000), 400]];
  assert.equal(check(job, linkedOf(m)).crossings.length, 0);
  // the model moved 100 in along X: the wall now spans x 100 - 257; the duct at x 39 misses it, one at x 139 hits
  const moved = modelMatrix([100, 0, 0]);
  assert.equal(check(jobWith(), linkedOf(m, moved)).crossings.length, 0);
  const j2 = jobWith(); j2.runs[0].pts = [[139.37, -120], [139.37, 120]];
  assert.equal(check(j2, linkedOf(m, moved)).crossings.length, 1);
  // above the wall (the wall is 118 in high): none
  const hi = jobWith(); hi.runs[0].segs[0].z = 130;
  assert.equal(check(hi, linkedOf(m)).crossings.length, 0);
});

test('a wall marked by hand: round trip, crossing, a slanted wall, edit and delete', () => {
  const marks = ratedWallsOf([{ id: 'W1', a: [0, 0], b: [100, 0], rating: '2 HR', kind: 'fire' }, { id: 'bad' }, { id: 'W1', a: [1, 1], b: [2, 2] }]);
  assert.equal(marks.length, 1);
  assert.deepEqual(ratedWallsJson(marks), [{ id: 'W1', a: [0, 0], b: [100, 0], rating: '2 HR', kind: 'fire' }]);
  const t = handWall(marks[0], { structure: 150 });
  assert.equal(t.indices.length, 36);
  assert.deepEqual(t.box.min, [0, -3, 0]); assert.deepEqual(t.box.max, [100, 3, 150]);
  // a wall from (0,0) to (100,0) across a line along Y at x = 50, 78 in up: one crossing at y 0
  const job = jobWith([], { ratedWalls: marks });
  job.runs[0].pts = [[50, -60], [50, 60]];
  const r = check(job, null);
  assert.equal(r.crossings.length, 1);
  assert.equal(r.crossings[0].wall.source, 'hand');
  const rows = ratedProblems(job, r);
  assert.match(rows[0].sub, /^Wall W1, marked by hand: 2 HR, 6" through it/);
  // the same wall slanted 45 degrees: the line goes through its thickness at an angle, 6 / cos 45 = 8.49 in
  const slant = jobWith([], { ratedWalls: ratedWallsOf([{ id: 'W2', a: [0, -50], b: [100, 50], rating: '1 HR', kind: 'fire' }]) });
  slant.runs[0].pts = [[50, -60], [50, 60]];
  const s2 = check(slant, null);
  assert.equal(s2.crossings.length, 1);
  near(v(s2.crossings[0].in, s2.crossings[0].out), 6 * Math.SQRT2, 0.01);
});
const v = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function near(a, b, tol) { assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (±${tol})`); }

test('the edits: mark, change, delete, add the damper; one validated step each', () => {
  const j = sample();
  let r = addRatedWall(j, { a: [0, 0], b: [100, 0], rating: '1 HR', kind: 'fire' });
  assert.equal(r.ok, true); assert.equal(j.ratedWalls.length, 1);
  const id = j.ratedWalls[0].id;
  assert.equal(addRatedWall(j, { a: [0, 0], b: [0, 0], rating: '1 HR' }).ok, false, 'no length');
  assert.equal(addRatedWall(j, { a: [0, 0], b: [10, 0], rating: '1 HR', kind: 'tin' }).ok, false);
  assert.equal(editRatedWall(j, id, { rating: '2 HR', kind: 'both', t: 8 }).ok, true);
  assert.equal(j.ratedWalls[0].rating, '2 HR'); assert.equal(j.ratedWalls[0].kind, 'both'); assert.equal(j.ratedWalls[0].t, 8);
  assert.equal(editRatedWall(j, 'nope', { rating: '1' }).ok, false);
  // the design JSON carries them, and an old design has none
  const design = jobToDesign(j);
  assert.equal(design.rated_walls.length, 1);
  assert.equal(normalizeJob(design, { standards: {} }).ratedWalls.length, 1);
  assert.equal('rated_walls' in jobToDesign(sample()), false);
  assert.equal(deleteRatedWall(j, id).ok, true); assert.equal(j.ratedWalls, undefined);
  assert.equal(deleteRatedWall(j, id).ok, false);
  // Add Fire Damper puts the right one in the line where the wall is
  const j2 = jobWith([], { ratedWalls: ratedWallsOf([{ id: 'W9', a: [0, 0], b: [100, 0], rating: '1 HR', kind: 'both' }]) });
  j2.runs[0].pts = [[50, -60], [50, 60]];
  const model = buildModel(j2, { standards: {} });
  const rows = ratedProblems(j2, ratedWalls(j2, model, { standards: {} }));
  assert.equal(rows[0].fix.type, 'fire_smoke_damper');
  assert.equal(addDamperAt(j2, rows[0].fix).ok, true);
  assert.deepEqual(j2.runs[0].acc.map((a) => a.type), ['fire_smoke_damper']);
  const again = ratedProblems(j2, ratedWalls(j2, buildModel(j2, { standards: {} }), { standards: {} }));
  assert.equal(again.length, 0, 'the damper answers the wall');
});

test('the check kind: in the words, the list and runChecks; a takeoff with no walls runs nothing', () => {
  assert.equal(CHECK_WORDS.rated, 'Rated walls');
  assert.equal(passedText('rated', {}), 'Every duct through a rated wall has its damper');
  const base = jobWith();
  assert.ok(!kindsRun(base, null, {}).includes('rated'), 'no walls: not a check that runs');
  const hand = jobWith([], { ratedWalls: ratedWallsOf([{ id: 'W1', a: [0, 0], b: [100, 0], rating: '1 HR', kind: 'fire' }]) });
  assert.ok(kindsRun(hand, null, {}).includes('rated'));
  hand.runs[0].pts = [[50, -60], [50, 60]];
  const model = buildModel(hand, { standards: {} });
  const found = runChecks(hand, model, { standards: {}, complete: true });
  const rated = found.filter((p) => p.kind === 'rated');
  assert.equal(rated.length, 1); assert.equal(rated[0].sev, 'error');
  assert.equal(runChecks(hand, model, { standards: {}, complete: true, kinds: new Set(['connection']) }).filter((p) => p.kind === 'rated').length, 0);
  // the sample takeoff: nothing to check
  assert.equal(runChecks(base, buildModel(base, { standards: {} }), { standards: {}, complete: true }).filter((p) => p.kind === 'rated').length, 0);
});
