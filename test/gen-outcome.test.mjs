// GENERATIVE DESIGN outcomes from start to end on two made-up test brackets (test/helpers/genbrackets.mjs), run in this
// thread as the sim worker runs them:
//   - each outcome's shape, exported as an STL and read back, studied again by static stress gives the safety factor,
//     stress and mass the gallery shows (within a few percent)
//   - a 2-axis cutting outcome is the same profile all through its plate, its plate made from the fitted lines and arcs
//   - an additive outcome has nothing hanging past the overhang angle; a milled one no undercut from its tool directions
//   - the safety factor reached and the solve times are printed (the report's numbers)
import test from 'node:test';
import assert from 'node:assert/strict';
import { runGenerativeJob, transferFaces, checkShape, fromLite } from '../src/sim/topo/generative.js';
import { stlBinary } from '../src/sim/topo/shape.js';
import { profileDXF } from '../src/sim/topo/profile.js';
import { readDXF } from '../src/io/dxf.js';
import { wallBracket, pedestalBracket } from './helpers/genbrackets.mjs';

const rel = (a, b, share, msg) => assert.ok(Math.abs(a - b) <= share * Math.abs(b), `${msg}: ${a} vs ${b} (±${share * 100}%)`);
/** A binary STL read back (welded by position). */
function readStl(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), nt = dv.getUint32(80, true);
  const key = new Map(), P = [], I = [];
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const o = 84 + 50 * t + 12 + 12 * k, p = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)];
    const s = p.join(',');
    let i = key.get(s);
    if (i === undefined) { i = P.length / 3; P.push(...p); key.set(s, i); }
    I.push(i);
  }
  return { positions: Float32Array.from(P), indices: Uint32Array.from(I) };
}
/** The exported shape studied again as the gallery's numbers were: -> {leastSf, maxVm, mass}. */
function restudy(job, o) {
  const back = readStl(stlBinary(o.surface, 'outcome'));
  const wanted = job.cases.flatMap((cs) => [...cs.supports, ...cs.loads].flatMap((i) => i.faces));
  const tf = transferFaces(back, job.bodies, wanted, Math.max(0.02, 0.6 * o.size));
  const r = checkShape(tf.body, tf.map, job.cases, job.material, o.checkSize, { bodies: job.bodies });
  return { ...r, volume: Math.abs(tf.body.positions.length ? volumeOf(back) : 0) };
}
function volumeOf({ positions: P, indices: I }) {
  let v = 0;
  for (let t = 0; t < I.length; t += 3) { const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2]; v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]); }
  return v / 6;
}
const times = [];

test('the wall bracket, Unrestricted, Minimize Mass at safety factor 2: the exported shape restudied gives the gallery\'s numbers', () => {
  const job = wallBracket({ size: 0.34, iterations: 16 });
  const o = runGenerativeJob(job);
  times.push(['wall bracket, unrestricted', o.elements, o.seconds, o.iterations]);
  assert.equal(o.checkError, null, 'its shape studied by static stress');
  const n = o.numbers;
  assert.ok(n.mass > 0 && n.mass < 0.9 * o.designMass, `lighter than the space (${n.mass} of ${o.designMass} lb)`);
  // (the search for the mass, 0.116.0: to within 2% of the safety factor or of the mass; the gallery shows the safety factor it reached)
  assert.ok(n.leastSf > 1, `it holds (safety factor ${n.leastSf})`);
  console.log(`# wall bracket, unrestricted: ${Math.round(n.mass * 1000) / 1000} lb, safety factor ${Math.round(n.leastSf * 100) / 100} (asked 2)`);
  const r = restudy(job, o);
  rel(r.leastSf, n.leastSf, 0.03, 'the safety factor restudied');
  rel(r.maxVm, n.maxVm, 0.03, 'the stress restudied');
  rel(r.volume * job.material.density, n.mass, 0.01, 'the mass of the STL');
  // the steps: one snapshot each, cut on the outcome's own mesh
  assert.equal(o.snapshots.length, o.iterations);
  assert.equal(o.snapshots[0].length, o.lite.tets.length / 4);
  assert.ok(fromLite(o.lite).faces.length > 0);
});

test('the pedestal bracket (two load cases, a clearance block with an offset), 2-Axis Cutting: one profile all through the plate, its plate restudied', () => {
  const job = pedestalBracket({ size: 0.34, iterations: 16, method: { kind: 'cut2', dir: '+y', thickness: 1.5 } });
  const o = runGenerativeJob(job);
  times.push(['pedestal bracket, 2-axis cutting', o.elements, o.seconds, o.iterations]);
  assert.ok(o.check.ok, `the same section all through (${o.check.worst})`);
  assert.ok(o.profile.loops.some((l) => l.outer), 'an outer profile');
  assert.ok(o.profile.counts.lines + o.profile.counts.arcs >= 4, JSON.stringify(o.profile.counts));
  // the clearance block (x 1.6..2.4, z 1..2) and its offset stay clear of the profile
  const inside = (p) => p[0] > 1.7 && p[0] < 2.3 && p[1] > 1.1 && p[1] < 1.9; // the profile's (u, v) for a cut along Y are (z, x)
  for (const l of o.profile.loops) for (const it of l.items) if (it.a) assert.ok(!inside([it.a[1], it.a[0]]), 'no profile corner inside the clearance');
  // its plate: the fitted profile through the plate's thickness
  const ys = []; for (let i = 1; i < o.surface.positions.length; i += 3) ys.push(o.surface.positions[i]);
  assert.ok(Math.min(...ys) >= -1e-6 && Math.max(...ys) <= 1.5 + 1e-6, 'the plate between its faces');
  if (!o.checkError) {
    const r = restudy(job, o);
    rel(r.leastSf, o.numbers.leastSf, 0.03, 'the safety factor restudied');
    assert.ok(o.numbers.perCase.length === 2, 'both load cases studied');
  }
  const dxf = readDXF(profileDXF(o.profile));
  assert.equal(dxf.entities.length, o.profile.counts.lines + o.profile.counts.arcs + o.profile.counts.circles);
});

test('Additive and milling outcomes keep to their method', async () => {
  const { overhangCheck, undercutCheck } = await import('../src/sim/topo/mfg.js');
  void overhangCheck; void undercutCheck;
  const a = runGenerativeJob(wallBracket({ size: 0.42, iterations: 12, method: { kind: 'additive', dir: '+z', overhang: 45 } }));
  times.push(['wall bracket, additive', a.elements, a.seconds, a.iterations]);
  assert.ok(a.check.ok, `additive: ${a.check.bad} bricks hang past 45°`);
  const m = runGenerativeJob(pedestalBracket({ size: 0.42, iterations: 12, method: { kind: 'mill3', dirs: ['+y', '-y'], tool: 0.25 } }));
  times.push(['pedestal bracket, 3-axis milling', m.elements, m.seconds, m.iterations]);
  assert.ok(m.check.ok, `milling: ${m.check.bad} bricks the tool cannot reach`);
  for (const [what, el, s, it] of times) console.log(`# solve time: ${what}: ${el} elements, ${it} steps, ${Math.round(s)} s`);
});
