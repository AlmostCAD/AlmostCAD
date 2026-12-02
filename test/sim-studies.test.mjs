// SIMULATION's new studies (c117s) against hand calculations and textbook cases: a cantilever's natural frequencies,
// a bar's straight-line temperature, a heated bar held at both ends, a column's Euler load (solid and frame), a
// plate with a hole (Kt about 3), a frame's frequencies; the eigen and direct solvers; contacts that part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boxMesh, boundaryFaces, quadratic } from '../src/sim/solid/fea.js';
import { solveStaticModel, solveModalModel, solveThermalModel, solveBucklingModel, G_IN } from '../src/sim/solid/solve.js';
import { lobpcg, subspace, symEig } from '../src/sim/solid/eigen.js';
import { solveFrame } from '../src/sim/frame.js';
import { frameModes, frameBuckling } from '../src/sim/frameEigen.js';

const STEEL = { E: 29e6, nu: 0.3, Fy: 36000, density: 0.2836, k: 29 / 12, alpha: 6.5e-6 };
const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg} ${a} vs ${b}`);
const where = (mesh, fn) => { const o = []; for (let n = 0; n < mesh.nodes.length / 3; n++) if (fn(mesh.nodes[3 * n], mesh.nodes[3 * n + 1], mesh.nodes[3 * n + 2])) o.push(n); return o; };

test('eigen solvers: Jacobi, LOBPCG and subspace iteration find the lowest pairs of known problems', () => {
  const e = symEig(Float64Array.from([2, 1, 0, 1, 2, 1, 0, 1, 2]), 3);
  near(e.values[0], 2 - Math.SQRT2, 1e-12); near(e.values[2], 2 + Math.SQRT2, 1e-12);
  const n = 400;
  const A = (x, y) => { for (let i = 0; i < n; i++) y[i] = (i + 1) * x[i]; };
  const B = (x, y) => y.set(x);
  const r = lobpcg({ n, A, B, T: (x, z) => { for (let i = 0; i < n; i++) z[i] = x[i] / (i + 1); }, m: 5, nev: 3, tol: 1e-9, maxIt: 200 });
  for (let k = 0; k < 3; k++) near(r.values[k], k + 1, 1e-8, `LOBPCG ${k}`);
  // subspace: A x = λ B x through μ = 1/λ (largest first)
  const s = subspace({ n, solve: (b) => b.map((v, i) => v / (i + 1)), Aop: A, Bop: B, m: 5, nev: 3, tol: 1e-12, maxIt: 200, signed: true });
  for (let k = 0; k < 3; k++) near(1 / s.values[k], k + 1, 1e-6, `subspace ${k}`);
});

test('a cantilever\'s first two bending frequencies (Euler-Bernoulli: 1.875² and 4.694² / 2π √(EI/mL⁴))', () => {
  const L = 20, b = 1, mesh = boxMesh([0, 0, 0], [L, b, b], 20, 2, 2);
  const fixed = new Map(where(mesh, (x) => x < 1e-9).map((n) => [n, 'xyz']));
  const r = solveModalModel({ mesh, materials: [STEEL], fixed }, { modes: 4 });
  const m = (STEEL.density / G_IN) * b * b, EI = STEEL.E * (b ** 4) / 12;
  const f = (beta) => (beta ** 2 / (2 * Math.PI)) * Math.sqrt(EI / (m * L ** 4));
  // a square section: two equal modes each (up-down and sideways)
  near(r.modes[0].hz, f(1.8751), 0.01, 'the first');
  near(r.modes[1].hz, f(1.8751), 0.01, 'its twin');
  near(r.modes[2].hz, f(4.6941), 0.01, 'the second');
  // the first mode's mass moves across the bar (Y or Z), none along it
  const p = r.modes[0].participation;
  assert.ok(p[0] < 0.01 && p[1] + p[2] > 0.5 && p[1] + p[2] < 0.7, `participation ${p}`);
  // held by nothing: six modes at about 0 Hz, then the free-free beam's 4.730²
  const fr = solveModalModel({ mesh, materials: [STEEL], fixed: new Map() }, { modes: 8, supports: false });
  for (let k = 0; k < 6; k++) assert.ok(fr.modes[k].hz < 1, `rigid mode ${k}: ${fr.modes[k].hz}`);
  near(fr.modes[6].hz, f(4.7300), 0.015, 'free-free');
});

test('steady heat: a bar between two temperatures is a straight line; a fin with convection loses what the end gives', () => {
  const L = 10, mesh = boxMesh([0, 0, 0], [L, 1, 1], 10, 2, 2);
  const r = solveThermalModel({ mesh, materials: [STEEL], temps: [{ nodes: where(mesh, (x) => x < 1e-9), T: 200 }, { nodes: where(mesh, (x) => x > L - 1e-9), T: 100 }] });
  for (const n of where(mesh, () => true)) near(r.T[n], 200 - (100 * mesh.nodes[3 * n]) / L, 1e-9, 'T(x)');
  near(r.maxFlux, (STEEL.k * 100) / L, 1e-6, 'q = k ΔT / L');
  // a fin: base held at 200 °F, its sides in 70 °F air (h = 2 BTU/hr·ft²·°F); the long fin's base heat is √(hPkA) θ
  const F = 24, fin = boxMesh([0, 0, 0], [F, 0.5, 0.5], 24, 2, 2);
  const sides = boundaryFaces(fin).filter((f) => f.centre[0] > 1e-9 && f.centre[0] < F - 1e-9);
  const h = 2 / 144;
  const fr = solveThermalModel({ mesh: fin, materials: [STEEL], temps: [{ nodes: where(fin, (x) => x < 1e-9), T: 200 }], convection: [{ faces: sides, h, ambient: 70 }] });
  const P = 2, A = 0.25, mm = Math.sqrt((h * P) / (STEEL.k * A));
  const Q = Math.sqrt(h * P * STEEL.k * A) * 130 * Math.tanh(mm * F); // the end's own convection left out (adiabatic tip)
  near(fr.heatThroughTemps, Q, 0.03, 'the heat the base puts in');
  // the tip's temperature: θ(L) = θ0 / cosh(mL)
  const tip = where(fin, (x) => x > F - 1e-9);
  near(fr.T[tip[0]] - 70, 130 / Math.cosh(mm * F), 0.03, 'the tip');
});

test('thermal stress: a bar held at both ends and heated 100 °F is squeezed E α ΔT', () => {
  const mesh = boxMesh([0, 0, 0], [10, 1, 1], 8, 2, 2);
  const fixed = new Map();
  for (const n of where(mesh, (x) => x < 1e-9 || x > 10 - 1e-9)) fixed.set(n, 'x');
  fixed.set(where(mesh, (x, y, z) => x < 1e-9 && y < 1e-9 && z < 1e-9)[0], 'xyz');
  fixed.set(where(mesh, (x, y, z) => x < 1e-9 && y > 1 - 1e-9 && z < 1e-9)[0], 'xz');
  const T = new Float64Array(mesh.nodes.length / 3).fill(170);
  const r = solveStaticModel({ mesh, materials: [STEEL], fixed, loads: [], temperature: { T, ref: 70 } });
  const want = STEEL.E * STEEL.alpha * 100;
  for (let n = 0; n < r.comp.length / 6; n++) near(r.comp[6 * n], -want, 1e-6, 'σxx');
  near(r.maxVm, want, 1e-6);
  near(r.leastSf, 36000 / want, 1e-6);
});

test('a column\'s Euler load: a solid post fixed at its foot, free at its top (π² EI / 4L²), and a pinned frame column', () => {
  const L = 40, b = 1, mesh = boxMesh([0, 0, 0], [b, b, L], 2, 2, 40);
  const fixed = new Map(where(mesh, (x, y, z) => z < 1e-9).map((n) => [n, 'xyz']));
  const top = boundaryFaces(mesh).filter((f) => Math.abs(f.centre[2] - L) < 1e-9);
  const r = solveBucklingModel({ mesh, materials: [STEEL], fixed, loads: [{ faces: top, F: [0, 0, -1000] }] }, { modes: 2 });
  const Pcr = (Math.PI ** 2 * STEEL.E * (b ** 4 / 12)) / (4 * L * L);
  near(r.modes[0].factor * 1000, Pcr, 0.01, 'the solid post');
  near(r.modes[1].factor * 1000, Pcr, 0.01, 'the other way');
  // a frame column pinned at both ends: π² EI / L², both ways
  const fm = { nodes: [{ id: 'A', at: [0, 0, 0] }, { id: 'B', at: [0, 0, 120] }], members: [{ id: 'm', a: 'A', b: 'B', A: 2, Iy: 3, Iz: 1, J: 0.5, E: 29e6, G: 11.2e6, up: [1, 0, 0] }], supports: [{ node: 'A', fix: ['ux', 'uy', 'uz', 'rz'] }, { node: 'B', fix: ['ux', 'uy'] }], loads: [{ node: 'B', F: [0, 0, -1000] }] };
  const fb = frameBuckling(fm, solveFrame(fm), { modes: 2 });
  near(fb.modes[0].factor * 1000, (Math.PI ** 2 * 29e6 * 1) / 120 ** 2, 0.005, 'weak axis');
  near(fb.modes[1].factor * 1000, (Math.PI ** 2 * 29e6 * 3) / 120 ** 2, 0.005, 'strong axis');
  // a frame with nothing squeezed cannot buckle: said so
  const pulled = { ...fm, loads: [{ node: 'B', F: [0, 0, 1000] }] };
  assert.match(frameBuckling(pulled, solveFrame(pulled)).note, /No member is squeezed/);
});

test('a frame\'s vibration: a cantilever member\'s first frequency both ways, and a free member', () => {
  const E = 29e6, A = 2, Iy = 3, Iz = 1, L = 120, rho = 0.2836;
  const m = { nodes: [{ id: 'A', at: [0, 0, 0] }, { id: 'B', at: [L, 0, 0] }], members: [{ id: 'm', a: 'A', b: 'B', A, Iy, Iz, J: 0.5, E, G: 11.2e6, up: [0, 0, 1] }], supports: [{ node: 'A', fix: ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'] }], loads: [] };
  const r = frameModes(m, { modes: 3, mass: () => rho * A });
  const mu = (rho * A) / G_IN, f = (I, beta) => (beta ** 2 / (2 * Math.PI)) * Math.sqrt((E * I) / (mu * L ** 4));
  near(r.modes[0].hz, f(Iz, 1.8751), 0.002, 'weak');
  near(r.modes[1].hz, f(Iy, 1.8751), 0.002, 'strong');
  const free = frameModes({ ...m, supports: [] }, { modes: 7, supports: false, mass: () => rho * A });
  near(free.modes[6].hz, f(Iz, 4.7300), 0.005, 'free-free');
  assert.equal(frameModes({ ...m, supports: [] }, { modes: 3, mass: () => rho * A }).ok, false, 'held by nothing and not studied free: refused');
});

/** A quarter of a square plate with a round hole, meshed from the hole out (graded), as tets. */
function holeQuarter(a, r, t, nth, nr, grade = 1.15) {
  const pts = [], id = (i, j, k) => i + (nth + 1) * (j + (nr + 1) * k);
  let tot = 0; const ws = []; for (let j = 0; j < nr; j++) { ws.push(grade ** j); tot += grade ** j; }
  const s = [0]; for (let j = 0; j < nr; j++) s.push(s[j] + ws[j] / tot);
  for (let k = 0; k <= 1; k++) for (let j = 0; j <= nr; j++) for (let i = 0; i <= nth; i++) {
    const th = ((Math.PI / 2) * i) / nth, c = Math.cos(th), sn = Math.sin(th), m = a / Math.max(c, sn);
    pts.push(r * c + s[j] * (m * c - r * c), r * sn + s[j] * (m * sn - r * sn), t * k);
  }
  const P = (n) => pts.slice(3 * n, 3 * n + 3);
  const vol = (A, B, C, D) => { const [p, q, w, z] = [A, B, C, D].map(P); const u = q.map((v, x) => v - p[x]), v = w.map((x, y) => x - p[y]), x2 = z.map((x, y) => x - p[y]); return u[0] * (v[1] * x2[2] - v[2] * x2[1]) - u[1] * (v[0] * x2[2] - v[2] * x2[0]) + u[2] * (v[0] * x2[1] - v[1] * x2[0]); };
  const tets = [];
  for (let j = 0; j < nr; j++) for (let i = 0; i < nth; i++) for (const pm of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const c = [0, 0, 0], q = [id(i, j, 0)];
    for (const ax of pm) { c[ax] = 1; q.push(id(i + c[0], j + c[1], c[2])); }
    let [A, B, C, D] = q; if (vol(A, B, C, D) < 0) [B, C] = [C, B];
    tets.push(A, B, C, D);
  }
  return quadratic(pts, tets);
}

test('a plate with a hole pulled: the stress at the hole\'s edge is about 3 times the far stress (Kt, gross, d/W 0.05: 3.00)', () => {
  const a = 10, r = 0.5, t = 0.1, mesh = holeQuarter(a, r, t, 24, 20);
  const fixed = new Map();
  for (let n = 0; n < mesh.nodes.length / 3; n++) {
    const x = mesh.nodes[3 * n], y = mesh.nodes[3 * n + 1], z = mesh.nodes[3 * n + 2];
    const d = `${Math.abs(x) < 1e-9 ? 'x' : ''}${Math.abs(y) < 1e-9 ? 'y' : ''}${Math.abs(z) < 1e-9 ? 'z' : ''}`;
    if (d) fixed.set(n, d);
  }
  const right = boundaryFaces(mesh).filter((f) => Math.abs(f.centre[0] - a) < 1e-9);
  const res = solveStaticModel({ mesh, materials: [STEEL], fixed, loads: [{ faces: right, F: [1000 * a * t, 0, 0] }] });
  let peak = 0;
  for (let n = 0; n < mesh.nodes.length / 3; n++) if (Math.abs(mesh.nodes[3 * n]) < 1e-9 && Math.abs(mesh.nodes[3 * n + 1] - r) < 1e-9) peak = Math.max(peak, res.comp[6 * n]);
  // Peterson's finite-width plate: Ktn = 3 - 3.14 (d/W) + 3.667 (d/W)² - 1.527 (d/W)³, Ktg = Ktn / (1 - d/W)
  const dw = 0.05, ktg = (3 - 3.14 * dw + 3.667 * dw ** 2 - 1.527 * dw ** 3) / (1 - dw);
  near(peak / 1000, ktg, 0.04, 'Kt');
  assert.equal(res.method, 'direct', 'a thin plate solves by the direct factor');
});

test('contacts: two blocks pressed together hold; pulled apart they part (Separation), and the solve says how many pairs opened', () => {
  // two bricks side by side along X, their touching nodes paired
  const A = boxMesh([0, 0, 0], [2, 1, 1], 2, 1, 1), B = boxMesh([2, 0, 0], [4, 1, 1], 2, 1, 1);
  const na = A.nodes.length / 3;
  const nodes = Float64Array.from([...A.nodes, ...B.nodes]), tets = Uint32Array.from([...A.tets, ...[...B.tets].map((v) => v + na)]);
  const mesh = { nodes, tets };
  const at = (n) => [nodes[3 * n], nodes[3 * n + 1], nodes[3 * n + 2]];
  const pairs = [];
  for (let i = 0; i < na; i++) for (let j = na; j < nodes.length / 3; j++) { const p = at(i), q = at(j); if (Math.abs(p[0] - 2) < 1e-9 && Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-9) pairs.push({ a: i, b: j, n: [1, 0, 0], kind: 'separation' }); }
  assert.ok(pairs.length >= 9);
  const fixed = new Map(where(mesh, (x) => x < 1e-9).map((n) => [n, 'xyz']));
  const endB = boundaryFaces(mesh).filter((f) => Math.abs(f.centre[0] - 4) < 1e-9);
  // pushed: B bears on A, the pairs stay closed, the wall holds it all
  const push = solveStaticModel({ mesh, materials: [STEEL], fixed, pairs, loads: [{ faces: endB, F: [-1000, 0, 0] }] });
  assert.equal(push.open, 0);
  near(push.reactions[0], 1000, 1e-3);
  // pulled: they part (B is held then only by the faint hold that keeps a loose body from drifting)
  const pull = solveStaticModel({ mesh, materials: [STEEL], fixed, pairs, loads: [{ faces: endB, F: [1, 0, 0] }] });
  assert.equal(pull.open, pairs.length, 'every pair let go');
  // bonded (no pairs: shared nodes) and sliding stay closed under the pull
  const slide = solveStaticModel({ mesh, materials: [STEEL], fixed, pairs: pairs.map((p) => ({ ...p, kind: 'sliding' })), loads: [{ faces: endB, F: [1000, 0, 0] }] });
  assert.equal(slide.open, 0);
  near(slide.reactions[0], -1000, 1e-3, 'sliding holds along its normal');
  // parted, the same pull moves B far more than held (per pound: over ten times)
  assert.ok(pull.maxMove > 10 * (slide.maxMove / 1000), `B moves away freely: ${pull.maxMove} vs ${slide.maxMove / 1000}`);
});
