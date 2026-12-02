// Frame analysis (src/sim/frame.js) against closed-form beam, bar and frame answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveFrame, memberStations, memberSag, memberAxes } from '../src/sim/frame.js';

const E = 29e6, G = 11.2e6;
// a W8X31-like section (in, in^2, in^4): only the numbers matter here
const SEC = { A: 9.13, Iy: 110, Iz: 37.1, J: 0.536, E, G };
const near = (a, b, rel = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${msg} ${a} vs ${b}`);
const FIX = ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'];
const PIN = ['ux', 'uy', 'uz', 'rx'];

test('member axes: z is up made square, upright members use X, y = z x x', () => {
  const [ex, ey, ez] = memberAxes([0, 0, 0], [10, 0, 0]);
  assert.deepEqual([ex, ey, ez].map((v) => v.map((c) => Math.round(c * 1e9) / 1e9 + 0)), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  const up = memberAxes([0, 0, 0], [0, 0, 10]);
  assert.deepEqual(up[2].map((c) => Math.round(c) + 0), [1, 0, 0]);
  const tilted = memberAxes([0, 0, 0], [10, 0, 10], [0, 0, 1]);
  near(tilted[2][0], -Math.SQRT1_2); near(tilted[2][2], Math.SQRT1_2);
});

test('cantilever: tip loads both ways, PL³/3EI, root moment PL, reactions balance', () => {
  const L = 120, P = 1000;
  const model = {
    nodes: [{ id: 'A', at: [0, 0, 0] }, { id: 'B', at: [L, 0, 0] }],
    members: [{ id: 'm', a: 'A', b: 'B', ...SEC }],
    supports: [{ node: 'A', fix: FIX }],
    loads: [{ node: 'B', F: [0, 0, -P] }, { node: 'B', F: [0, 300, 0] }],
  };
  const r = solveFrame(model);
  assert.ok(r.ok, r.error);
  const tip = r.nodes.get('B').disp;
  near(tip[2], (-P * L ** 3) / (3 * E * SEC.Iy), 1e-9, 'down');
  near(tip[1], (300 * L ** 3) / (3 * E * SEC.Iz), 1e-9, 'sideways');
  near(tip[4], (P * L * L) / (2 * E * SEC.Iy), 1e-9, 'tip slope'); // the tip turns nose-down: +ry
  const R = r.nodes.get('A').reaction;
  near(R[2], P, 1e-9); near(R[1], -300, 1e-9);
  near(R[4], -P * L, 1e-9, 'root moment about Y'); near(R[5], -300 * L, 1e-9, 'root moment about Z');
  const st = memberStations(r, 'm', 10);
  near(st[0].My, P * L, 1e-9, 'hogging at the root (My > 0 hogs with z up)');
  near(st[st.length - 1].My, 0, 1e-9);
  near(st[0].Mz, 300 * L, 1e-9, 'the root bends toward +y: Mz > 0');
  near(st[st.length - 1].u[2], tip[2], 1e-9, 'stations end where the tip went');
});

test('simply supported beam, uniform load: 5wL⁴/384EI and wL²/8 at midspan', () => {
  const L = 240, w = -50; // lb/in down
  const r = solveFrame({
    nodes: [{ id: 1, at: [0, 0, 0] }, { id: 2, at: [L, 0, 0] }],
    members: [{ id: 'b', a: 1, b: 2, ...SEC }],
    supports: [{ node: 1, fix: PIN }, { node: 2, fix: ['uy', 'uz'] }],
    loads: [{ member: 'b', w: [0, 0, w] }],
  });
  assert.ok(r.ok, r.error);
  const st = memberStations(r, 'b', 20);
  const mid = st.find((s) => Math.abs(s.x - L / 2) < 1e-6);
  near(mid.u[2], (5 * w * L ** 4) / (384 * E * SEC.Iy), 1e-9, 'midspan deflection');
  near(mid.My, (w * L * L) / 8, 1e-9, 'midspan moment (sagging is My < 0 with z up)');
  near(mid.Vz, 0, 1e-9);
  near(r.nodes.get(1).reaction[2], (-w * L) / 2, 1e-9);
  near(memberSag(r, 'b').max, (5 * -w * L ** 4) / (384 * E * SEC.Iy), 1e-6);
});

test('fixed both ends, point load at the middle and off the middle', () => {
  const L = 200, P = -2000;
  for (const at of [0.5, 0.3]) {
    const r = solveFrame({
      nodes: [{ id: 'a', at: [0, 0, 0] }, { id: 'b', at: [L, 0, 0] }],
      members: [{ id: 'm', a: 'a', b: 'b', ...SEC }],
      supports: [{ node: 'a', fix: FIX }, { node: 'b', fix: FIX }],
      loads: [{ member: 'm', P: [0, 0, P], at }],
    });
    assert.ok(r.ok, r.error);
    const a = at * L, b = L - a;
    const st = memberStations(r, 'm', 40);
    const s0 = st[0], s1 = st[st.length - 1];
    near(s0.My, (-P * a * b * b) / (L * L), 1e-9, `end moment at a hogs (${at})`);
    near(s1.My, (-P * a * a * b) / (L * L), 1e-9, `end moment at b (${at})`);
    if (at === 0.5) {
      const mid = st.find((s) => Math.abs(s.x - L / 2) < 1e-6);
      near(mid.u[2], (P * L ** 3) / (192 * E * SEC.Iy), 1e-9, 'midspan deflection PL³/192EI');
    }
    // the joints do not move: everything is in the held-ends deflection
    assert.ok(r.nodes.get('a').disp.every((v) => v === 0));
  }
});

test('axial bar PL/EA and a twisted bar TL/GJ', () => {
  const L = 100;
  const r = solveFrame({
    nodes: [{ id: 0, at: [0, 0, 0] }, { id: 1, at: [0, L, 0] }],
    members: [{ id: 'r', a: 0, b: 1, ...SEC }],
    supports: [{ node: 0, fix: FIX }],
    loads: [{ node: 1, F: [0, 5000, 0], M: [0, 800, 0] }],
  });
  assert.ok(r.ok, r.error);
  const d = r.nodes.get(1).disp;
  near(d[1], (5000 * L) / (E * SEC.A), 1e-9);
  near(d[4], (800 * L) / (G * SEC.J), 1e-9);
  const st = memberStations(r, 'r', 4);
  near(st[2].N, 5000, 1e-9, 'tension'); near(st[2].T, 800, 1e-9);
});

test('pinned-end members carry only axial force: a two-bar truss by statics', () => {
  // A (0,0) and C (200,0) held; B at (100,0,-100) carries 1000 lb down: each bar 1000/(2 sin45) in tension
  const P = 1000;
  const bars = [{ id: 'AB', a: 'A', b: 'B' }, { id: 'CB', a: 'C', b: 'B' }].map((m) => ({ ...m, ...SEC, releases: { a: ['my', 'mz'], b: ['my', 'mz'] } }));
  const r = solveFrame({
    nodes: [{ id: 'A', at: [0, 0, 0] }, { id: 'B', at: [100, 0, -100] }, { id: 'C', at: [200, 0, 0] }],
    members: bars,
    supports: [{ node: 'A', fix: FIX }, { node: 'C', fix: FIX }, { node: 'B', fix: ['uy', 'rx'] }],
    loads: [{ node: 'B', F: [0, 0, -P] }],
  });
  assert.ok(r.ok, r.error);
  for (const id of ['AB', 'CB']) {
    const st = memberStations(r, id, 4);
    near(st[2].N, P / (2 * Math.SQRT1_2), 1e-6, `${id} axial`);
    assert.ok(st.every((s) => Math.abs(s.My) < 1e-6 && Math.abs(s.Mz) < 1e-6), `${id} carries no bending`);
  }
  // the joint where both bars are pinned turns freely: held quietly, listed
  assert.ok(r.restrained.some((x) => x.node === 'B' && x.dof === 'ry'));
});

test('portal frame: reactions balance the loads; symmetric sway', () => {
  const h = 144, L = 240, H = 2000, w = -30;
  const r = solveFrame({
    nodes: [{ id: 1, at: [0, 0, 0] }, { id: 2, at: [0, 0, h] }, { id: 3, at: [L, 0, h] }, { id: 4, at: [L, 0, 0] }],
    members: [
      { id: 'c1', a: 1, b: 2, ...SEC, up: [1, 0, 0] }, { id: 'bm', a: 2, b: 3, ...SEC }, { id: 'c2', a: 4, b: 3, ...SEC, up: [1, 0, 0] },
    ],
    supports: [{ node: 1, fix: FIX }, { node: 4, fix: FIX }],
    loads: [{ node: 2, F: [H, 0, 0] }, { member: 'bm', w: [0, 0, w] }],
  });
  assert.ok(r.ok, r.error);
  const R1 = r.nodes.get(1).reaction, R4 = r.nodes.get(4).reaction;
  near(R1[0] + R4[0], -H, 1e-9, 'horizontal');
  near(R1[2] + R4[2], -w * L, 1e-9, 'vertical');
  // moments about node 1 (about Y): the loads' (H at h, wL at L/2), the reactions' own and node 4's forces at x = L
  const sumY = H * h - (w * L * L) / 2 + R1[4] + R4[4] - L * R4[2];
  assert.ok(Math.abs(sumY) < 1e-6 * H * h, `moment about Y balances (${sumY})`);
  const top2 = r.nodes.get(2).disp, top3 = r.nodes.get(3).disp;
  assert.ok(top2[0] > 0 && Math.abs(top2[0] - top3[0]) / top2[0] < 0.03, 'the top sways together (the beam shortens a little)');
  // gravity alone, members that do not shorten: slope-deflection's thrust (wL²/2) / (4h + 2h²/L), equal I's
  const stiff = { ...SEC, A: 1e7 };
  const g = solveFrame({
    nodes: [{ id: 1, at: [0, 0, 0] }, { id: 2, at: [0, 0, h] }, { id: 3, at: [L, 0, h] }, { id: 4, at: [L, 0, 0] }],
    members: [{ id: 'c1', a: 1, b: 2, ...stiff, up: [1, 0, 0] }, { id: 'bm', a: 2, b: 3, ...stiff }, { id: 'c2', a: 4, b: 3, ...stiff, up: [1, 0, 0] }],
    supports: [{ node: 1, fix: FIX }, { node: 4, fix: FIX }],
    loads: [{ member: 'bm', w: [0, 0, w] }],
  });
  near(g.nodes.get(1).reaction[0], (-w * L * L) / 2 / (4 * h + (2 * h * h) / L), 1e-5, 'thrust at the left base');
  near(g.nodes.get(4).reaction[0], -g.nodes.get(1).reaction[0], 1e-9, 'and the opposite at the right');
});

test('a frame that can move says where', () => {
  const r = solveFrame({
    nodes: [{ id: 'A', at: [0, 0, 0] }, { id: 'B', at: [100, 0, 0] }],
    members: [{ id: 'm', a: 'A', b: 'B', ...SEC }],
    supports: [{ node: 'A', fix: ['uy', 'uz', 'rx', 'ry', 'rz'] }],
    loads: [{ node: 'B', F: [0, 0, -10] }],
  });
  assert.equal(r.ok, false);
  assert.match(r.error, /can move at joint [AB] \(sliding along X\)/);
  const bad = solveFrame({ nodes: [{ id: 1, at: [0, 0, 0] }], members: [{ id: 'x', a: 1, b: 2, ...SEC }] });
  assert.match(bad.error, /not there/);
  const zero = solveFrame({ nodes: [{ id: 1, at: [0, 0, 0] }, { id: 2, at: [0, 0, 0] }], members: [{ id: 'x', a: 1, b: 2, ...SEC }] });
  assert.match(zero.error, /no length/);
});

test('a big grid solves fast and the skyline order is short', () => {
  const nodes = [], members = [], supports = [], loads = [];
  const N = 30;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) nodes.push({ id: `${i},${j}`, at: [i * 48, j * 48, 0] });
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    if (i < N) members.push({ id: `x${i},${j}`, a: `${i},${j}`, b: `${i + 1},${j}`, ...SEC });
    if (j < N) members.push({ id: `y${i},${j}`, a: `${i},${j}`, b: `${i},${j + 1}`, ...SEC });
  }
  for (const c of ['0,0', `${N},0`, `0,${N}`, `${N},${N}`]) supports.push({ node: c, fix: FIX });
  loads.push({ node: `${N / 2},${N / 2}`, F: [0, 0, -1000] });
  const t0 = Date.now();
  const r = solveFrame({ nodes, members, supports, loads });
  assert.ok(r.ok, r.error);
  assert.ok(Date.now() - t0 < 4000, `took ${Date.now() - t0} ms`);
  assert.equal(r.dofs, nodes.length * 6 - 24);
  const R = [...r.nodes.values()].filter((n) => n.reaction).reduce((s, n) => s + n.reaction[2], 0);
  near(R, 1000, 1e-6, 'the corners carry the load');
});
