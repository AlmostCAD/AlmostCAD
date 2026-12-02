// SIMULATION for parts (c1181s): a round bar against the hand check, at the automatic element size and finer. A 1 in
// round bar 12 in long, fixed at one end: 1000 psi on the free end stretches it σL/E (0.000414 in) at 1000 psi, and a
// 1000 in·lb twist turns its rim TLr/GJ (0.00548 in). Before 0.118.1 a finer mesh made it worse (0.00109 in and
// 1230 psi at 0.15 in): the faces near the end were taken for the end (the pressure pushed the side in), and the round
// side was left a step inside the surface (a tenth of the section lost).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runSolidJob } from '../src/sim/solid/job.js';
import { meshBodies } from '../src/sim/solid/mesher.js';
import { facesArea } from '../src/sim/solid/fea.js';
import { rodSurface } from './helpers/simshapes.mjs';

const STEEL = { key: 'a36', name: 'ASTM A36', E: 29e6, nu: 0.3, Fy: 36000, density: 0.2836 };
const R = 0.5, L = 12, A = Math.PI * R * R, J = (Math.PI * (2 * R) ** 4) / 32, G = STEEL.E / (2 * (1 + STEEL.nu));
const bar = { ...rodSurface(R, L, 64), material: 0 };
const within = (a, b, share, msg) => assert.ok(Math.abs(a - b) <= share * Math.abs(b), `${msg}: ${a} vs ${b} by hand (±${share * 100}%)`);
// the automatic size (the direct factor) and 0.15 in (conjugate gradients on the two-level preconditioner: the same answer, quicker)
const SIZES = [[0, null], [0.15, { precond: 'amg' }]];
const job = (size, solver, loads) => ({ type: 'static', bodies: [bar], materials: [STEEL], mesh: size ? { size } : {}, ...(solver ? { solver } : {}), supports: [{ kind: 'fixed', faces: [{ body: 0, face: 0 }] }], loads });
/** von Mises at the nodes on the round side in the middle 2 in (away from both ends): {mean, max}. */
function sideStress(r) {
  const N = r.mesh.nodes, vm = r.fields.vm;
  let s = 0, c = 0, max = 0;
  for (let n = 0; n < vm.length; n++) {
    const z = N[3 * n + 2];
    if (z < 5 || z > 7 || Math.hypot(N[3 * n], N[3 * n + 1]) < 0.99 * R) continue;
    s += vm[n]; c++; max = Math.max(max, vm[n]);
  }
  return { mean: s / c, max };
}
/** von Mises at every node in the middle 2 in: the most. */
function midStress(r) {
  const N = r.mesh.nodes, vm = r.fields.vm;
  let max = 0;
  for (let n = 0; n < vm.length; n++) if (N[3 * n + 2] > 5 && N[3 * n + 2] < 7) max = Math.max(max, vm[n]);
  return max;
}

test('the round bar\'s mesh: the end is the end (its faces lie square to the bar), its area and the side on the surface', () => {
  for (const size of [0.333, 0.15, 0.1]) {
    const m = meshBodies([bar], { size });
    const end = m.faces.filter((f) => f.face === 1), side = m.faces.filter((f) => f.face === 2);
    assert.ok(end.length && end.every((f) => Math.abs(f.normal[2]) > 0.999), `size ${size}: every face taken for the end lies square to the bar`);
    // (a flat triangle across a round face tilts a little: three corners on it, two of them a step apart round it)
    assert.ok(side.every((f) => Math.abs(f.normal[2]) < 0.1), `size ${size}: every face of the round side lies along it`);
    within(facesArea(m.nodes, end), A, 0.015, `size ${size}: the end's area as meshed`);
    // the side's corners on the round surface (not a step inside it)
    let worst = 0;
    for (const f of side) for (const n of f.n.slice(0, 3)) worst = Math.max(worst, Math.abs(Math.hypot(m.nodes[3 * n], m.nodes[3 * n + 1]) - R));
    assert.ok(worst <= 0.03 * R, `size ${size}: the side's corners within 3% of the radius (${worst})`);
  }
});

test('1000 psi on the free end: it moves σL/E and the stress is 1000 psi, and a finer mesh is no worse', () => {
  const hand = (1000 * L) / STEEL.E;
  for (const [size, solver] of SIZES) {
    const r = runSolidJob(job(size, solver, [{ kind: 'pressure', faces: [{ body: 0, face: 1 }], psi: -1000 }]));
    const what = size ? `${size} in` : 'automatic';
    within(r.summary.maxMove, hand, 0.02, `${what}: the end moves`);
    within(midStress(r), 1000, 0.02, `${what}: the stress along the bar`);
    within(-r.summary.reactions[2], 1000 * A, 0.02, `${what}: the fixed end holds 1000 psi on the end's area`);
    assert.ok(Math.abs(r.summary.reactions[0]) < 0.01 && Math.abs(r.summary.reactions[1]) < 0.01, `${what}: nothing pushes it sideways (${r.summary.reactions})`);
  }
});

test('1000 in·lb twist on the free end: the rim turns TLr/GJ and the side\'s stress is √3 Tr/J', () => {
  const rim = ((1000 * L) / (G * J)) * R, vm = (Math.sqrt(3) * 1000 * R) / J;
  for (const [size, solver] of SIZES) {
    const r = runSolidJob(job(size, solver, [{ kind: 'moment', faces: [{ body: 0, face: 1 }], M: [0, 0, 1000] }]));
    const what = size ? `${size} in` : 'automatic';
    within(r.summary.maxMove, rim, 0.02, `${what}: the rim turns`);
    const s = sideStress(r);
    within(s.mean, vm, 0.02, `${what}: the side's stress`);
    within(s.max, vm, 0.05, `${what}: the side's most stress`);
  }
});
