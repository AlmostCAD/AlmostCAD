// (0.116.0 m116) GENERATIVE DESIGN's re-check holds only what the study holds: an outcome whose load pad is not joined to
// the supports comes apart (refused with why, never a number: it was held still and given a safety factor of 308); the
// search says why the safety factor asked was not reached.
import test from 'node:test';
import assert from 'node:assert/strict';
import { transferFaces, checkShape, boxSurface, massMissWhy } from '../src/sim/topo/generative.js';
import { wallBracket, BOX } from './helpers/genbrackets.mjs';

/** Two closed boxes as one surface (the kernel's display form without faces: a shape the optimizer made). */
function surfOf(...boxes) {
  const P = [], I = [];
  for (const b of boxes) { const base = P.length / 3; P.push(...b.positions); for (const i of b.indices) I.push(base + i); }
  return { positions: Float32Array.from(P), indices: Uint32Array.from(I) };
}
const wanted = (job) => job.cases.flatMap((cs) => [...cs.supports, ...cs.loads].flatMap((i) => i.faces));

test('a load pad hanging free of the wall comes apart in the check (no safety factor), a joined one is checked', () => {
  const job = wallBracket();
  const apart = surfOf(boxSurface([0, 0, 0], [0.5, 1, 3]), boxSurface([5.5, 0, 1], [6, 1, 2]));
  const tf = transferFaces(apart, job.bodies, wanted(job), 0.05);
  assert.throws(() => checkShape(tf.body, tf.map, job.cases, job.material, 0.25, { bodies: job.bodies }), /comes apart: Load case 1's load is on a piece not joined to the supports/);
  // the same pad joined by an arm 0.5 in deep along the top: a real number, and a low one (a 200 lb load on a 5 in arm)
  const joined = surfOf(boxSurface([0, 0, 0], [6, 1, 3]));
  const tf2 = transferFaces(joined, job.bodies, wanted(job), 0.05);
  const r = checkShape(tf2.body, tf2.map, job.cases, job.material, 0.3, { bodies: job.bodies });
  assert.ok(Number.isFinite(r.leastSf) && r.leastSf > 1 && r.leastSf < 300, `checked: SF ${r.leastSf}`);
  assert.equal(r.worstCase, 'Load case 1');
});

test('a sliver carrying nothing is left out of the numbers, not a failure', () => {
  const job = wallBracket();
  const s = surfOf(boxSurface([0, 0, 0], [6, 1, 3]), boxSurface([8, 0, 0], [8.4, 0.4, 0.4]));
  const tf = transferFaces(s, job.bodies, wanted(job), 0.05);
  const r = checkShape(tf.body, tf.map, job.cases, job.material, 0.3, { bodies: job.bodies });
  assert.ok(Number.isFinite(r.leastSf) && r.leastSf > 1);
});

test('why a safety factor asked was not reached, in words', () => {
  const mk = (free, need, sf, mass, err = null) => ({ free, need, err: !!err, made: { numbers: { leastSf: sf, mass }, checkError: err } });
  // met within 2%: nothing to say
  assert.equal(massMissWhy([mk(0.3, 1.01, 1.98, 2)], mk(0.3, 1.01, 1.98, 2), { sf: 2 }), null);
  // over the ask, and a little lighter it breaks: a step, not a smooth change
  const t = [mk(0.5, 0.5, 4, 3), mk(0.4, 0.47, 4.26, 2.156), mk(0.38, 5.7, 0.35, 2.024)];
  assert.match(massMissWhy(t, t[1], { sf: 2 }), /SF 4.26 at 2.156 lb; a little lighter it drops to SF 0.35 at 2.024 lb/);
  // a little lighter it came apart
  const t2 = [mk(0.4, 0.47, 4.26, 2.156), mk(0.38, 1.4, null, 2, 'The outcome comes apart: Load pad is not joined to the supports')];
  assert.match(massMissWhy(t2, t2[0], { sf: 2 }), /a little lighter the shape comes apart \(Load pad is not joined to the supports\)/);
  // the least it may keep and still over the ask
  assert.match(massMissWhy([mk(0.02, 0.4, 5, 1)], mk(0.02, 0.4, 5, 1), { sf: 2, minFree: 0.02 }), /SF 5 at the least it may keep/);
  // all the space and still short
  assert.match(massMissWhy([mk(0.95, 1.3, 1.5, 9)], mk(0.95, 1.3, 1.5, 9), { sf: 2, maxFree: 0.95 }), /even the whole design space comes out at SF 1.5/);
});

// the gallery's check and SIMULATION's static stress study on the exported shape, at the same element size: the same
// numbers (the gallery shows that size: "Checked on")
import { runSolidJob } from '../src/sim/solid/job.js';
test('the gallery\'s check equals SIMULATION\'s static stress on the same shape at the element size it shows', () => {
  // a made-up job whose preserve faces are whole faces of the shape: the wall pad's back (x 0) and the load pad's end (x 6)
  const wall = { ...boxSurface([0, 0, 0], [0.5, 1, 2]), role: 'preserve', name: 'Wall pad' };
  const pad = { ...boxSurface([5.5, 0, 0], [6, 1, 2]), role: 'preserve', name: 'Load pad' };
  const job = { ...wallBracket(), bodies: [wall, pad], cases: [{ name: 'Load case 1', supports: [{ kind: 'fixed', faces: [{ body: 0, face: BOX.left }] }], loads: [{ kind: 'force', faces: [{ body: 1, face: BOX.right }], F: [0, 0, -200] }] }] };
  const one = surfOf(boxSurface([0, 0, 0], [6, 1, 2]));
  const tf = transferFaces(one, job.bodies, wanted(job), 0.05);
  const size = 0.3;
  const g = checkShape(tf.body, tf.map, job.cases, job.material, size, { bodies: job.bodies });
  const at = (x) => tf.map.get(`${x.body}:${x.face}`);
  const sim = runSolidJob({
    type: 'static', bodies: [{ ...tf.body, material: 0 }], materials: [job.material], mesh: { size, curvature: true },
    supports: [{ kind: 'fixed', faces: [{ body: 0, face: at({ body: 0, face: BOX.left }) }] }],
    loads: [{ kind: 'force', faces: [{ body: 0, face: at({ body: 1, face: BOX.right }) }], F: [0, 0, -200] }],
  });
  const rel = Math.abs(sim.summary.leastSf - g.leastSf) / g.leastSf;
  assert.ok(rel < 0.02, `SIMULATION ${sim.summary.leastSf} vs the gallery ${g.leastSf}`);
  assert.ok(g.leastSf > 1 && g.leastSf < 100, `a real safety factor (${g.leastSf})`);
});

// (0.116.0 m116) a 2-axis plate whose run had not joined its load pad yet (8 steps: a grey field) is joined through the
// field and checked, not failed; a preserve body off the plate is refused up front, by name
import { runGenerativeJob as run116, designSpace as designSpace116 } from '../src/sim/topo/generative.js';
const plateStudy = (extra = {}) => {
  const wall = { ...boxSurface([0, 0, 0], [0.5, 1, 3]), role: 'preserve', name: 'Wall pad' };
  const pad = { ...boxSurface([5.5, 0, 1], [6, 1, 2]), role: 'preserve', name: 'Load pad' };
  const blk = { ...boxSurface([2.6, -0.5, 1.1], [3.4, 1.5, 1.9]), role: 'obstacle', name: 'Block' };
  const fix = [{ kind: 'fixed', faces: [{ body: 0, face: BOX.top }] }];
  return {
    type: 'generative', bodies: [wall, pad, blk], material: wallBracket().material, obstacleOffset: 0.05,
    cases: [{ name: 'Load case 1', supports: fix, loads: [{ kind: 'force', faces: [{ body: 1, face: BOX.top }], F: [0, 0, -200] }] },
      { name: 'Load case 2', gravity: true, supports: fix, loads: [{ kind: 'moment', faces: [{ body: 1, face: BOX.right }], M: [0, 150, 0] }] }],
    objective: { kind: 'maxStiffness', mass: 1.5 }, method: { kind: 'cut2', dir: '+y', thickness: 1 }, resolution: 'coarse', iterations: 8, ...extra,
  };
};
test('2-axis cutting: a load pad the run had not joined yet is joined through the plate and checked (was failed: comes apart)', () => {
  const o = run116(plateStudy());
  assert.equal(o.failed, null, `not failed (${o.failed})`);
  assert.deepEqual(o.numbers.joined, ['Load pad']);
  assert.ok(Number.isFinite(o.numbers.leastSf) && o.numbers.leastSf > 0 && o.numbers.checkSize > 0, `checked: SF ${o.numbers.leastSf}`);
  assert.ok(o.profile.loops.some((l) => l.outer) && o.numbers.mass > 0.5, `one plate (${o.numbers.mass} lb)`);
  // the plate is one piece: one outer loop holds both pads
  const outer = o.profile.loops.filter((l) => l.outer);
  assert.equal(outer.length, 1, `one outline (${outer.length})`);
});
test('2-axis cutting: a preserve body off the plate is refused at Generate, by name', () => {
  const job = plateStudy();
  job.bodies[1] = { ...boxSurface([5.5, 2, 1], [6, 3, 2]), role: 'preserve', name: 'Load pad' };
  assert.throws(() => designSpace116(job), /2-Axis Cutting: Load pad is off the plate \(the plate runs y 0 to 1 in/);
});
