// GENERATIVE DESIGN (c1181s): an outcome's own check is the Static Stress study of the exported shape, and an outcome
// that does not do what was asked says so.
//   - the check meshes the outcome as SIMULATION meshes the exported Solid Body (every face flat, one face a plane) and
//     puts the support and the load only on the faces that lie on the preserve faces: the same numbers as a Static Stress
//     study of that body at the same element size. Before 0.118.1 the rest was one face called round and a sloped strip
//     beside the fixed face was fixed too: SF 0.055 where Static Stress of the export gave 2.09.
//   - an outcome under SF 1 (it yields) or a Maximize Stiffness outcome off its mass target by more than 10% is said in
//     words: the gallery, the panel's tree and the AI's answers
import test from 'node:test';
import assert from 'node:assert/strict';
import { transferFaces, checkShape, boxSurface, outcomeWarnings, MASS_MISS } from '../src/sim/topo/generative.js';
import { runSolidJob } from '../src/sim/solid/job.js';
import { outcomeFacts } from '../src/automation/gen117.js';

const A36 = { key: 'a36', name: 'ASTM A36', E: 29e6, nu: 0.26, Fy: 36000, density: 0.2836 };
const rel = (a, b, share, msg) => assert.ok(Math.abs(a - b) <= share * Math.abs(b), `${msg}: ${a} vs ${b} (±${share * 100}%)`);

/**
 * A made-up 2-axis outcome: a tapered arm 1/2 in plate (z 0..0.5) from x 0 to x 4, its ends chamfered beside the mount
 * face (sloped strips a few hundredths of an inch off x 0, facing nearly -X). One face a side: 0 bottom, 1 top, 2..7
 * the sides in order round the profile (3 the load end x 4, 6 the mount end x 0, 5 and 7 the chamfers).
 */
function armSurface() {
  const pr = [[0.04, 0.1], [4, 0.8], [4, 1.2], [0.04, 1.9], [0, 1.7], [0, 0.3]];
  const P = [], I = [], ranges = [];
  const pt = (x, y, z) => { P.push(x, y, z); return P.length / 3 - 1; };
  const face = (tris) => { ranges.push(I.length, 3 * tris.length); for (const t of tris) I.push(...t); };
  const bot = pr.map(([x, y]) => pt(x, y, 0)), top = pr.map(([x, y]) => pt(x, y, 0.5));
  face(pr.slice(1, -1).map((_, k) => [bot[0], bot[k + 2], bot[k + 1]]));
  face(pr.slice(1, -1).map((_, k) => [top[0], top[k + 1], top[k + 2]]));
  for (let k = 0; k < pr.length; k++) {
    const a = pr[k], b = pr[(k + 1) % pr.length];
    const q = [pt(a[0], a[1], 0), pt(b[0], b[1], 0), pt(b[0], b[1], 0.5), pt(a[0], a[1], 0.5)];
    face([[q[0], q[1], q[2]], [q[0], q[2], q[3]]]);
  }
  return { positions: Float32Array.from(P), indices: Uint32Array.from(I), faceRanges: Int32Array.from(ranges), faceTypes: ranges.filter((_, i) => i % 2 === 0).map(() => 'PLANE') };
}
const mount = boxSurface([0, 0, 0], [0.5, 2, 0.5]), pad = boxSurface([3.5, 0.75, 0], [4, 1.25, 0.5]);
// box faces: 4 left (-x), 5 right (+x)
const cases = [{ name: 'Load case 1', supports: [{ kind: 'fixed', faces: [{ body: 0, face: 4 }] }], loads: [{ kind: 'force', faces: [{ body: 1, face: 5 }], F: [0, -200, 0] }] }];

test('the outcome\'s check gives the numbers of a Static Stress study of the exported shape at the same element size', () => {
  const arm = armSurface();
  // the side faces: 6 is the mount end (x 0, between the two chamfers), 3 the load end (x 4)
  const at = (f) => { const s = arm.faceRanges[2 * f]; return [0, 1, 2].map((k) => arm.positions[3 * arm.indices[s] + k]); };
  assert.equal(at(6)[0], 0); assert.equal(at(3)[0], 4);
  const h = 0.15, size = 0.7 * h;
  const tf = transferFaces({ positions: arm.positions, indices: arm.indices }, [mount, pad], [{ body: 0, face: 4 }, { body: 1, face: 5 }], Math.max(0.02, 0.6 * h));
  // the support's face is the mount end only (the chamfer strips beside it are faces of their own), every face flat
  const fixedFace = tf.map.get('0:4'), R = tf.body.faceRanges;
  for (let i = R[2 * fixedFace]; i < R[2 * fixedFace] + R[2 * fixedFace + 1]; i++) assert.equal(tf.body.positions[3 * tf.body.indices[i]], 0, 'the support only on x 0');
  assert.ok(tf.body.faceTypes.every((t) => t === 'PLANE'), 'every face flat, as the exported Solid Body');
  const ck = checkShape(tf.body, tf.map, cases, A36, size, { bodies: [mount, pad] });
  const st = runSolidJob({
    type: 'static', bodies: [{ ...arm, material: 0 }], materials: [A36], mesh: { size },
    supports: [{ kind: 'fixed', faces: [{ body: 0, face: 6 }] }], loads: [{ kind: 'force', faces: [{ body: 0, face: 3 }], F: [0, -200, 0] }],
  });
  rel(ck.leastSf, st.summary.leastSf, 0.005, 'the safety factor');
  rel(ck.maxVm, st.summary.maxVm, 0.005, 'the most stress');
  rel(ck.maxMove, st.summary.maxMove, 0.005, 'the most it moves');
  assert.ok(ck.leastSf > 1, `it holds (${ck.leastSf})`);
});

test('an outcome that yields or misses its mass target says so (the gallery, the tree and the AI)', () => {
  // Maximize Stiffness asked 1.2 lb: made 1.854 lb and SF 0.058 moving 0.33 in
  const n = { mass: 1.854, leastSf: 0.058, maxVm: 620000, maxMove: 0.33, worstCase: 'Load case 1', massAsked: 1.2 };
  const w = outcomeWarnings(n);
  assert.deepEqual(w.map((x) => x.key), ['yields', 'mass']);
  assert.match(w[0].words, /^SF 0\.058 is under 1: it yields under Load case 1 \(moves 0\.33 in\)\. Do not make it as is: raise the mass target or use a finer resolution$/);
  assert.match(w[1].words, /^1\.854 lb, 55% over the 1\.2 lb asked/);
  // within 10% of the mass and SF 1 or more: nothing said; a failed outcome says so on its own
  assert.deepEqual(outcomeWarnings({ mass: 1.2 * (1 + MASS_MISS * 0.9), leastSf: 1.5, massAsked: 1.2 }), []);
  assert.deepEqual(outcomeWarnings({ failed: 'The outcome comes apart', leastSf: null }), []);
  // an older outcome (no massAsked) is checked against the study's objective; Minimize Mass's fix is the safety factor
  assert.equal(outcomeWarnings({ mass: 0.5, leastSf: 2 }, { kind: 'maxStiffness', mass: 1 })[0].key, 'mass');
  assert.match(outcomeWarnings({ mass: 0.5, leastSf: 0.4 }, { kind: 'minMass', sf: 2 })[0].words, /raise the safety factor/);
  // the AI's answer: each warning by name and all of them in words
  const st = { objective: { kind: 'maxStiffness', mass: 1.2 }, methods: [] };
  const f = outcomeFacts({ id: 'go1', material: 'a36', kind: 'additive', numbers: n, seconds: 10, iterations: 8 }, st, null);
  assert.equal(f.yields, w[0].words);
  assert.equal(f.mass_target_missed, w[1].words);
  assert.deepEqual(f.warnings, [w[0].words, w[1].words]);
  const ok = outcomeFacts({ id: 'go2', material: 'a36', kind: 'additive', numbers: { mass: 1.21, leastSf: 3, massAsked: 1.2 }, seconds: 10, iterations: 8 }, st, null);
  assert.ok(!('warnings' in ok) && !('yields' in ok) && !('mass_target_missed' in ok), 'nothing to say: no warnings');
});
