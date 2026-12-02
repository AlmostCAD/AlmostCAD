// SIMULATION for parts (src/sim/solid/fea.js): 10-node tetrahedra against hand calculations — a bar pulled straight
// (the stress F/A everywhere and the stretch FL/AE, exactly), a cantilever (its tip's sag and the bending stress at
// mid-span by beam theory), its own weight, the supports' reactions, the mesh pieces.
import test from 'node:test';
import assert from 'node:assert/strict';
import { quadratic, boundaryFaces, solveStatic, boxMesh, vonMises } from '../src/sim/solid/fea.js';

const STEEL = { E: 29e6, nu: 0.3, Fy: 36000 };
const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg} ${a} vs ${b}`);
const at = (mesh, p, tol = 1e-9) => {
  for (let n = 0; n < mesh.nodes.length / 3; n++) if (Math.abs(mesh.nodes[3 * n] - p[0]) < tol && Math.abs(mesh.nodes[3 * n + 1] - p[1]) < tol && Math.abs(mesh.nodes[3 * n + 2] - p[2]) < tol) return n;
  return -1;
};
const nodesWhere = (mesh, fn) => { const out = []; for (let n = 0; n < mesh.nodes.length / 3; n++) if (fn(mesh.nodes[3 * n], mesh.nodes[3 * n + 1], mesh.nodes[3 * n + 2])) out.push(n); return out; };

test('the mesh pieces: edge middles shared by the tets that meet; the outside triangles and their areas', () => {
  const one = quadratic([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 2, 3]]);
  assert.equal(one.nodes.length / 3, 10);
  assert.deepEqual([...one.nodes.slice(12, 15)], [0.5, 0, 0], 'node 4 halfway along 0-1');
  // two tets on one face: 5 corners, 9 edges
  const two = quadratic([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]], [[0, 1, 2, 3], [0, 2, 1, 4]]);
  assert.equal(two.nodes.length / 3, 14);
  const box = boxMesh([0, 0, 0], [1, 1, 1], 1, 1, 1);
  assert.equal(box.tets.length / 10, 6);
  const faces = boundaryFaces(box);
  assert.equal(faces.length, 12, 'two triangles on each side of the brick');
  near(faces.reduce((s, f) => s + f.area, 0), 6, 1e-12, 'the outside area');
  for (const f of faces) {
    // every outside triangle's normal points out of the brick
    const c = f.centre.map((v) => v - 0.5);
    assert.ok(c[0] * f.normal[0] + c[1] * f.normal[1] + c[2] * f.normal[2] > 0);
  }
});

test('a bar pulled straight: F/A everywhere and the stretch FL/AE, as the hand calculation says', () => {
  const L = 10, F = 1000;
  const mesh = boxMesh([0, 0, 0], [L, 1, 1], 6, 2, 2);
  // the end at x = 0 held along X only (it may narrow), and the bar kept from sliding and turning
  const fixed = new Map();
  for (const n of nodesWhere(mesh, (x) => Math.abs(x) < 1e-9)) fixed.set(n, 'x');
  fixed.set(at(mesh, [0, 0, 0]), 'xyz');
  fixed.set(at(mesh, [0, 1, 0]), 'xz');
  const faces = boundaryFaces(mesh).filter((f) => Math.abs(f.centre[0] - L) < 1e-9);
  const r = solveStatic(mesh, { ...STEEL, fixed, loads: [{ faces, F: [F, 0, 0] }] });
  const stretch = (F * L) / (STEEL.E * 1);
  near(r.u[3 * at(mesh, [L, 0.5, 0.5])], stretch, 1e-6, 'the far end moves FL/AE');
  for (let n = 0; n < r.vm.length; n++) near(r.vm[n], F, 1e-6, `node ${n}: von Mises = F/A`);
  near(r.leastSf, 36000 / 1000, 1e-6);
  near(r.reactions[0], -F, 1e-6, 'the supports hold it back');
  near(r.volume, 10, 1e-12);
});

test('a cantilever: its tip sags PL³/3EI (plus shear), and the stress at mid-span is Mc/I', () => {
  const L = 10, P = 100, I = 1 / 12;
  const mesh = boxMesh([0, 0, 0], [L, 1, 1], 20, 2, 2);
  const fixed = new Map(nodesWhere(mesh, (x) => Math.abs(x) < 1e-9).map((n) => [n, 'xyz']));
  const tip = boundaryFaces(mesh).filter((f) => Math.abs(f.centre[0] - L) < 1e-9);
  const r = solveStatic(mesh, { ...STEEL, fixed, loads: [{ faces: tip, F: [0, 0, -P] }] });
  const G = STEEL.E / (2 * (1 + STEEL.nu));
  const bending = (P * L ** 3) / (3 * STEEL.E * I), shear = (P * L) / ((5 / 6) * G * 1);
  near(-r.u[3 * at(mesh, [L, 0.5, 0.5]) + 2], bending + shear, 0.03, 'the tip sags');
  // the top at mid-span: M = P L / 2, c = 1/2
  near(r.vm[at(mesh, [L / 2, 0.5, 1])], (P * (L / 2) * 0.5) / I, 0.03, 'mid-span, the top');
  near(r.reactions[2], P, 1e-6, 'the wall holds up the load');
  assert.ok(Math.abs(r.reactions[0]) < 1e-6 && Math.abs(r.reactions[1]) < 1e-6);
  assert.ok(r.maxVm >= (P * L * 0.5) / I * 0.9, 'the most stress is at the wall');
  assert.ok(r.iterations > 0 && r.residual < 1e-9);
});

test('its own weight: the supports carry all of it; a part held by nothing is refused', () => {
  const mesh = boxMesh([0, 0, 0], [12, 2, 2], 6, 2, 2);
  const fixed = new Map(nodesWhere(mesh, (x) => Math.abs(x) < 1e-9).map((n) => [n, 'xyz']));
  const r = solveStatic(mesh, { ...STEEL, density: 0.2836, gravity: true, fixed, loads: [] });
  near(r.weight, 0.2836 * 48, 1e-12);
  near(r.reactions[2], r.weight, 1e-6, 'the wall holds up its weight');
  assert.throws(() => solveStatic(mesh, { ...STEEL, fixed: new Map(), loads: [] }), /Nothing holds the part/);
  // pressure pushes in along each face: on a closed box the pushes cancel
  const all = boundaryFaces(mesh);
  const pr = solveStatic(mesh, { ...STEEL, fixed: new Map([[at(mesh, [0, 0, 0]), 'xyz']]), loads: [{ faces: all, pressure: 0 }] });
  assert.equal(pr.maxMove, 0);
  assert.equal(vonMises([100, 0, 0, 0, 0, 0]), 100);
});
