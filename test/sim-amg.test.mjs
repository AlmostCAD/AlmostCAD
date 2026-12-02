// (0.116.0 m116) The modal solve's two-level preconditioner (src/sim/solid/amg.js): every free node in one aggregate,
// the same frequencies as the direct factor and the old SSOR preconditioning, held and free-free.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boxMesh, blockPattern } from '../src/sim/solid/fea.js';
import { aggregate } from '../src/sim/solid/amg.js';
import { solveModalModel } from '../src/sim/solid/solve.js';

const STEEL = { E: 29e6, nu: 0.3, Fy: 36000, density: 0.2836, k: 29 / 12, alpha: 6.5e-6 };
const plate = () => boxMesh([0, 0, 0], [8, 8, 1], 6, 6, 2);
const heldAtX0 = (mesh) => { const f = new Map(); for (let n = 0; n < mesh.nodes.length / 3; n++) if (mesh.nodes[3 * n] < 1e-9) f.set(n, 'xyz'); return f; };

test('aggregation: every node with a free direction in exactly one aggregate, held nodes out, aggregates of a node and its neighbours', () => {
  const mesh = plate(), nn = mesh.nodes.length / 3;
  const S = blockPattern(mesh, nn);
  const free = new Uint8Array(3 * nn).fill(1);
  const held = heldAtX0(mesh);
  for (const n of held.keys()) free.fill(0, 3 * n, 3 * n + 3);
  const { agg, count } = aggregate(S, free);
  assert.ok(count > 1 && count < nn / 4, `${count} aggregates of ${nn} nodes`);
  for (let i = 0; i < nn; i++) {
    if (held.has(i)) assert.equal(agg[i], -1);
    else assert.ok(agg[i] >= 0 && agg[i] < count, `node ${i}`);
  }
  const sizes = new Array(count).fill(0);
  for (const a of agg) if (a >= 0) sizes[a]++;
  assert.ok(sizes.every((s) => s >= 1));
});

test('the modes with the two-level preconditioner match the direct factor and SSOR (a held plate)', () => {
  const mesh = plate(), fixed = heldAtX0(mesh);
  const d = solveModalModel({ mesh, materials: [STEEL], fixed }, { modes: 6 });
  assert.equal(d.method, 'direct');
  const a = solveModalModel({ mesh, materials: [STEEL], fixed }, { modes: 6, solver: { method: 'iterative' } });
  assert.equal(a.method, 'iterative');
  assert.equal(a.precond, 'amg', 'the two-level preconditioner is the default');
  const s = solveModalModel({ mesh, materials: [STEEL], fixed }, { modes: 6, solver: { method: 'iterative', modalPrecond: 'ssor' } });
  assert.equal(s.precond, 'ssor');
  for (let k = 0; k < 6; k++) {
    assert.ok(Math.abs(a.modes[k].hz - d.modes[k].hz) / d.modes[k].hz < 1e-3, `mode ${k + 1}: ${a.modes[k].hz} vs ${d.modes[k].hz}`);
    assert.ok(Math.abs(s.modes[k].hz - d.modes[k].hz) / d.modes[k].hz < 1e-3, `mode ${k + 1} (ssor)`);
  }
  // the V-cycle alone (no inner steps) gets there too
  const v = solveModalModel({ mesh, materials: [STEEL], fixed }, { modes: 6, solver: { method: 'iterative', innerIts: 0 } });
  assert.ok(Math.abs(v.modes[0].hz - d.modes[0].hz) / d.modes[0].hz < 1e-3);
});

test('free-free: six modes near 0 Hz, then the first bending mode as the direct factor finds it', () => {
  const mesh = plate();
  const d = solveModalModel({ mesh, materials: [STEEL], fixed: new Map() }, { modes: 8, supports: false });
  const a = solveModalModel({ mesh, materials: [STEEL], fixed: new Map() }, { modes: 8, supports: false, solver: { method: 'iterative' } });
  for (let k = 0; k < 6; k++) assert.ok(a.modes[k].hz < 0.05 * a.modes[6].hz, `rigid mode ${k + 1}: ${a.modes[k].hz}`);
  assert.ok(Math.abs(a.modes[6].hz - d.modes[6].hz) / d.modes[6].hz < 1e-3, `${a.modes[6].hz} vs ${d.modes[6].hz}`);
});

// (0.116.0 m116, S5) Probe's keyboard route: the point typed as x, y, z
test('Probe a Point: "x, y, z" read as three lengths; a wrong count or word said in words', async () => {
  const { StudyView } = await import('../src/sim/solidView.js');
  assert.deepEqual(StudyView.parsePoint('1, 2 in, 1/2'), [1, 2, 0.5]);
  assert.deepEqual(StudyView.parsePoint('1 ft; 0; 25.4 mm'), [12, 0, 1]);
  assert.throws(() => StudyView.parsePoint('1, 2'), /x, y, z/);
  assert.throws(() => StudyView.parsePoint('1, abc, 2'), /^Error: y: /);
});

// (S5) Compare's canvas: it takes focus and the keys turn and zoom both views (the source; the flow drives the mouse)
test('Compare: the canvas is focusable with a tooltip, and arrows / + / - / Home move the view', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/sim/compare.js', import.meta.url), 'utf8');
  assert.match(src, /tabindex: '0', role: 'img', 'aria-label': 'The two studies side by side', title: 'Drag to turn both/);
  for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', "'+'", "'-'", 'Home']) assert.ok(src.includes(k), k);
  assert.match(src, /toast\(`Compare failed: /);
  assert.ok(!/0xe0533f|#0b0f16/.test(src), 'no colour literals: BAND_COLORS and the theme token');
});
