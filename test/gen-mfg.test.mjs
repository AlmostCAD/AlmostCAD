// GENERATIVE DESIGN's manufacturing methods (src/sim/topo/mfg.js) and the 2-axis profile (src/sim/topo/profile.js):
// on any densities each map's output can be made (2-axis: one density down every column; milling: no undercut from
// the tool directions; additive: nothing hangs past the overhang angle), each backward() is the forward's own slope,
// and a plate with a round hole traced from its column densities comes back as lines, arcs and a circle that cut it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meshBodies } from '../src/sim/solid/mesher.js';
import { boxSurface } from '../src/sim/topo/generative.js';
import { manufacturingMap, extrusionCheck, undercutCheck, overhangCheck, brickTable, dirOf, METHODS } from '../src/sim/topo/mfg.js';
import { traceLoops, fitProfile, prismOf, profileDXF, sampleLoop, loopArea, profileCounts, circle3 } from '../src/sim/topo/profile.js';
import { meshStats } from '../src/sim/topo/shape.js';
import { readDXF } from '../src/io/dxf.js';

const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);
// a made-up block meshed on its brick grid (3 x 2 x 2 in, half-inch bricks)
const mesh = meshBodies([{ ...boxSurface([0, 0, 0], [3, 2, 2]), material: 0 }], { size: 0.5, curvature: false });
const ne = mesh.tets.length / 10;
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const field = () => Float64Array.from({ length: ne }, () => rnd());

test('the mesher says each tet\'s brick: six tets a brick, the grid\'s lines', () => {
  const T = brickTable(mesh);
  assert.equal(T.nb * 6, ne);
  assert.ok(T.tets.every((l) => l.length === 6));
  assert.deepEqual(T.dims, [6, 4, 4]);
  assert.equal(METHODS.cut2.label, '2-Axis Cutting');
  assert.deepEqual(dirOf('-y'), { axis: 1, sign: -1 });
  assert.throws(() => dirOf('up'), /one of/);
});

test('2-axis cutting: every column along the cut one density (the same section all through the plate)', () => {
  for (const dir of ['+z', '+y', '-x']) {
    const m = manufacturingMap(mesh, { kind: 'cut2', dir });
    const xb = field();
    assert.ok(!extrusionCheck(mesh, xb, dir).ok, 'a random field is not a plate');
    const xp = m.forward(xb);
    const c = extrusionCheck(mesh, xp, dir);
    assert.ok(c.ok, `${dir}: worst ${c.worst}`);
    // the column mean keeps the mass
    near(xp.reduce((s, v) => s + v, 0), xb.reduce((s, v) => s + v, 0), 1e-9, 'mass kept');
  }
});

test('milling: no undercut seen from the tool directions, from any densities', () => {
  for (const dirs of [['+z'], ['+z', '-z'], ['-y', '+y'], ['+x', '-z']]) {
    const m = manufacturingMap(mesh, { kind: 'mill3', dirs });
    for (let k = 0; k < 3; k++) {
      const xb = field();
      const xp = m.forward(xb);
      const c = undercutCheck(mesh, xp, dirs);
      assert.ok(c.ok, `${dirs}: ${c.bad.length} bricks the tool cannot reach`);
      // material is only added (the tool leaves what it cannot reach): never less than given, brick by brick
      const T = brickTable(mesh);
      for (let b = 0; b < T.nb; b++) { const mb = T.tets[b].reduce((s, e) => s + xb[e], 0) / 6; assert.ok(xp[T.tets[b][0]] >= mb - 1e-12 || dirs.length > 1); }
    }
  }
  // a pocket open to the top is fine from +Z, an undercut is not
  const T = brickTable(mesh);
  const xp = new Float64Array(ne).fill(1);
  for (let b = 0; b < T.nb; b++) if (T.ijk[3 * b + 2] === 1 && T.ijk[3 * b] === 2 && T.ijk[3 * b + 1] === 1) for (const e of T.tets[b]) xp[e] = 0; // a void inside, under solid
  assert.ok(!undercutCheck(mesh, xp, ['+z']).ok, 'a hidden void is an undercut');
  assert.ok(undercutCheck(mesh, manufacturingMap(mesh, { kind: 'mill3', dirs: ['+z'] }).forward(xp), ['+z']).ok, 'the map fills it');
});

test('additive: nothing hangs out past the overhang angle from the plate, from any densities', () => {
  for (const [dir, overhang] of [['+z', 45], ['+z', 60], ['-x', 45], ['+y', 30]]) {
    const m = manufacturingMap(mesh, { kind: 'additive', dir, overhang });
    for (let k = 0; k < 3; k++) {
      const xp = m.forward(field());
      const c = overhangCheck(mesh, xp, dir, overhang);
      assert.ok(c.ok, `${dir} ${overhang}°: ${c.bad.length} bricks hang`);
    }
  }
  // a shelf sticking out sideways from a column fails, the map trims it to a 45° slope
  const T = brickTable(mesh);
  const xp = new Float64Array(ne);
  for (let b = 0; b < T.nb; b++) { const [i, , k] = [T.ijk[3 * b], T.ijk[3 * b + 1], T.ijk[3 * b + 2]]; if (i === 0 || (k === 3 && i <= 4)) for (const e of T.tets[b]) xp[e] = 1; }
  assert.ok(!overhangCheck(mesh, xp, '+z', 45).ok, 'a flat shelf hangs');
  const fixed = manufacturingMap(mesh, { kind: 'additive', dir: '+z', overhang: 45 }).forward(xp);
  assert.ok(overhangCheck(mesh, fixed, '+z', 45).ok);
});

test('each map\'s backward is the slope of its forward (finite differences away from ties)', () => {
  for (const method of [{ kind: 'cut2', dir: '+z' }, { kind: 'mill3', dirs: ['+z', '-y'] }, { kind: 'additive', dir: '+z', overhang: 45 }]) {
    const m = manufacturingMap(mesh, method);
    const xb = field();
    const w = field(); // a linear functional of the output: J = w · xp
    const J = (x) => { const y = m.forward(x); let s = 0; for (let e = 0; e < ne; e++) s += w[e] * y[e]; return s; };
    const j0 = J(xb);
    const g = Float64Array.from(m.backward(w));
    let checked = 0;
    for (const e of [3, 50, 100, 200, 333, ne - 1]) {
      const x2 = Float64Array.from(xb); x2[e] += 1e-7;
      const fd = (J(x2) - j0) / 1e-7;
      m.forward(xb); // back to the point the slope was taken at
      near(fd, g[e], 1e-4 * (1 + Math.abs(g[e])), `${method.kind} tet ${e}`);
      checked++;
    }
    assert.equal(checked, 6);
  }
});

test('2-axis profile: a plate with a round hole traced from its columns comes back as lines, arcs and the hole a circle', () => {
  // a 4 x 3 plate (cells of 0.1 in) with a 1 in hole at (2, 1.5); values 1 inside the plate, 0 in the hole
  const n = 60, gu = Float64Array.from({ length: n + 1 }, (_, i) => -1 + (6 * i) / n), gv = Float64Array.from({ length: n + 1 }, (_, i) => -1 + (5 * i) / n);
  const vals = new Float64Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = (gu[i] + gu[i + 1]) / 2, v = (gv[j] + gv[j + 1]) / 2;
    const inPlate = u > 0 && u < 4 && v > 0 && v < 3, inHole = Math.hypot(u - 2, v - 1.5) < 0.5;
    vals[i + n * j] = inPlate && !inHole ? 1 : 0;
  }
  const loops = traceLoops({ gu, gv }, vals, 0.5);
  assert.equal(loops.length, 2, 'the outside and the hole');
  const pr = fitProfile(loops, { tol: 0.03 });
  const outer = pr.loops.filter((l) => l.outer), holes = pr.loops.filter((l) => !l.outer);
  assert.equal(outer.length, 1); assert.equal(holes.length, 1);
  const hole = holes[0].items;
  assert.equal(hole.length, 1, 'the hole is one circle');
  assert.equal(hole[0].kind, 'circle');
  near(hole[0].c[0], 2, 0.05, 'hole x'); near(hole[0].c[1], 1.5, 0.05, 'hole y'); near(hole[0].r, 0.5, 0.06, 'hole radius');
  // the outside: a few lines (its four sides), the corners eased by the trace
  const c = profileCounts(pr);
  assert.ok(c.lines >= 4 && c.lines + c.arcs <= 16, JSON.stringify(c));
  near(pr.area, 12 - Math.PI * 0.25, 0.25, 'the profile\'s area');
  // the pieces meet end to end: each loop closes
  for (const l of outer) for (let k = 0; k < l.items.length; k++) { const a = l.items[k], b = l.items[(k + 1) % l.items.length]; near(Math.hypot(a.b[0] - b.a[0], a.b[1] - b.a[1]), 0, 1e-9, 'pieces meet'); }
  // the plate: the profile cut through a 0.25 plate is a closed solid of area x thickness
  const body = prismOf(pr, { axis: 2, s0: 0, s1: 0.25 });
  const st = meshStats(body.positions, body.indices);
  near(st.volume, pr.area * 0.25, 0.02 * pr.area * 0.25, 'plate volume');
  const sampled = sampleLoop(holes[0]);
  assert.ok(loopArea(sampled) < 0, 'a hole runs clockwise');
  // the DXF: true arcs and circles on layer CUT, read back in inches
  const dxf = profileDXF(pr);
  const back = readDXF(dxf);
  assert.ok(back.entities.some((e) => e.type === 'circle' && Math.abs(e.r - hole[0].r) < 1e-4), 'the hole as a circle');
  assert.ok(back.entities.every((e) => e.layer === 'CUT'));
  assert.equal(back.entities.length, c.lines + c.arcs + c.circles);
});

test('arcs in the profile go through their own points (three-point circles)', () => {
  const C = circle3([1, 0], [0, 1], [-1, 0]);
  near(C.r, 1, 1e-12); near(C.c[0], 0, 1e-12); near(C.c[1], 0, 1e-12);
  assert.equal(circle3([0, 0], [1, 1], [2, 2]), null);
  // a rounded slot: two lines and two half circles
  const pts = [];
  for (let k = 0; k <= 20; k++) pts.push([k * 0.1, 0]);
  for (let k = 1; k < 30; k++) { const t = -Math.PI / 2 + (Math.PI * k) / 30; pts.push([2 + 0.5 * Math.cos(t), 0.5 + 0.5 * Math.sin(t)]); }
  for (let k = 20; k >= 0; k--) pts.push([k * 0.1, 1]);
  for (let k = 1; k < 30; k++) { const t = Math.PI / 2 + (Math.PI * k) / 30; pts.push([0.5 * Math.cos(t), 0.5 + 0.5 * Math.sin(t)]); }
  const pr = fitProfile([pts], { tol: 0.005, smooth: 0 });
  const c = profileCounts(pr);
  assert.ok(c.arcs >= 2 && c.arcs <= 4 && c.lines >= 2 && c.lines <= 4, JSON.stringify(c));
  for (const it of pr.loops[0].items.filter((x) => x.kind === 'arc')) near(it.r, 0.5, 0.01, 'arc radius');
});

// 0.116.0 m116: a 2-axis plate keeps the preserve geometry exact: its fitted lines along a preserve edge or the plate's
// box put on them (a wall edge was two lines 1 degree off at x -0.008; the plate 6.034 x 3.036 for 6 x 3), a ring's hole
// its exact circle (a DXF CIRCLE)
import { fitProfile as fitProfile116, snapProfile as snapProfile116, sectionOf as sectionOf116, profileDXF as profileDXF116, profileCounts as profileCounts116 } from '../src/sim/topo/profile.js';
import { boxSurface as boxSurface116 } from '../src/sim/topo/generative.js';
test('a 2-axis plate\'s profile snapped to the preserve geometry and its box: exact edges, corners and holes', () => {
  // a traced outline a little off: the wall side two pieces leaning about a degree, the far end and top past the box
  const raw = [[-0.008, 0], [0.012, 1.5], [-0.008, 3.02], [3, 3.03], [6.034, 3.03], [6.03, 1.5], [6.034, -0.01], [3, -0.02]];
  const dense = [];
  for (let k = 0; k < raw.length; k++) { const a = raw[k], b = raw[(k + 1) % raw.length]; for (let t = 0; t < 10; t++) dense.push([a[0] + ((b[0] - a[0]) * t) / 10, a[1] + ((b[1] - a[1]) * t) / 10]); }
  const hole = Array.from({ length: 40 }, (_, k) => [3 + 0.253 * Math.cos((k * 2 * Math.PI) / 40), 1.5 - 0.253 * Math.sin((k * 2 * Math.PI) / 40)]);
  const fitted = fitProfile116([dense, hole], { tol: 0.02, smooth: 0 });
  const wall = sectionOf116(boxSurface116([0, 0, 0], [0.5, 1, 3]), { axis: 1, s: 0.5 });
  assert.ok(wall.lines.length === 4, `the wall's section: 4 edges (${wall.lines.length})`);
  const box = [{ a: [0, 0], b: [6, 0] }, { a: [6, 0], b: [6, 3] }, { a: [6, 3], b: [0, 3] }, { a: [0, 3], b: [0, 0] }];
  const snapped = snapProfile116(fitted, { lines: [...wall.lines.map((g) => ({ a: [g.a[1], g.a[0]], b: [g.b[1], g.b[0]] })), ...box], circles: [{ c: [3, 1.5], r: 0.25 }] }, { tol: 0.06 });
  const outer = snapped.loops.find((l) => l.outer), pts = outer.items.flatMap((it) => [it.a, it.b]);
  const lo = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))], hi = [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
  assert.deepEqual([lo, hi].flat().map((v) => Math.round(v * 1e9) / 1e9), [0, 0, 6, 3], 'the plate exactly 6 x 3');
  assert.equal(profileCounts116(snapped).lines, 4, 'four straight sides (the leaning pieces made one line each)');
  const h = snapped.loops.find((l) => !l.outer).items[0];
  assert.ok(h.kind === 'circle' && h.r === 0.25 && h.c[0] === 3 && h.c[1] === 1.5, 'the hole is the ring\'s circle exactly');
  assert.match(profileDXF116(snapped), /\nCIRCLE\n/);
});
