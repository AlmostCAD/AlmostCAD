// Tests for src/shop/fold.js: folding a flat sheet-metal pattern at any bend angles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareFold, foldMesh, foldPoint, bendFrame } from '../src/shop/fold.js';

const T = 0.036, R = 0.036, K = 0.44;
const rad = (d) => d * Math.PI / 180;
const baOf = (deg) => rad(deg) * (R + K * T);                // bend allowance = the strip's width in the flat
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const nearPt = (p, q, tol, what = '') => p.forEach((v, i) => near(v, q[i], tol, `${what}[${i}]`));

// A bend across the sheet: strip between x = x0 and x0 + ba (both lines run y0 -> y1)
function vBend(x0, y0, y1, { angle = 90, up = true, swap = false } = {}) {
  const ba = baOf(angle), a = [[x0, y0], [x0, y1]], b = [[x0 + ba, y0], [x0 + ba, y1]];
  return { angle, radius: R, kFactor: K, ba, up, start: swap ? b : a, end: swap ? a : b,
    center: [[x0 + ba / 2, y0], [x0 + ba / 2, y1]], length: Math.abs(y1 - y0) };
}
// The same with the strip between y = y0 and y0 + ba (lines run x0 -> x1)
function hBend(y0, x0, x1, { angle = 90, up = true, swap = false } = {}) {
  const ba = baOf(angle), a = [[x0, y0], [x1, y0]], b = [[x0, y0 + ba], [x1, y0 + ba]];
  return { angle, radius: R, kFactor: K, ba, up, start: swap ? b : a, end: swap ? a : b,
    center: [[x0, y0 + ba / 2], [x1, y0 + ba / 2]], length: Math.abs(x1 - x0) };
}
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// An L: a 6 x 4 sheet with one 90 degree up bend across it at x = 2
const lFlat = (extra = {}) => ({ outer: rect(0, 0, 6, 4), holes: [], T, bends: [vBend(2, 0, 4)], ...extra });
// A U: 10 x 4 with two up bends at x = 2 and x = 7 (the base between them is stationary)
const uFlat = (extra = {}) => ({ outer: rect(0, 0, 10, 4), holes: [], T, bends: [vBend(2, 0, 4), vBend(7, 0, 4)], ...extra });
// A box blank: 6 x 4 base, four flanges of height h, the corners notched, strips on all four sides
function boxFlat(h = 1.5, extra = {}) {
  const ba = baOf(90), e = ba + h;
  return {
    outer: [[0, -e], [6, -e], [6, 0], [6 + e, 0], [6 + e, 4], [6, 4], [6, 4 + e], [0, 4 + e], [0, 4], [-e, 4], [-e, 0], [0, 0]],
    holes: [], T, stationary: [3, 2],
    bends: [vBend(-ba, 0, 4, { swap: true }), vBend(6, 0, 4), hBend(-ba, 0, 6, { swap: true }), hBend(4, 0, 6)],
    ...extra,
  };
}

// Every edge of the A side as a key of its two end points (as written, so a crack shows up as a lone edge)
function edgeCounts(res, nTri) {
  const p = res.positions, counts = new Map();
  const key = (i) => `${p[i]},${p[i + 1]},${p[i + 2]}`;
  for (let t = 0; t < nTri; t++) {
    for (let k = 0; k < 3; k++) {
      const a = key(9 * t + 3 * k), b = key(9 * t + 3 * ((k + 1) % 3));
      const id = a < b ? a + '|' + b : b + '|' + a;
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  return counts;
}
const pointOf = (m, res, v, side = 0) => Array.from(res.points.subarray(3 * (side * m.nV + v), 3 * (side * m.nV + v) + 3));
const findVertex = (m, x, y) => {
  for (let v = 0; v < m.nV; v++) if (Math.abs(m.vx[v] - x) < 1e-9 && Math.abs(m.vy[v] - y) < 1e-9) return v;
  return -1;
};

test('an L: the model has two panels and one bend with the right sides and reaches', () => {
  const m = prepareFold(lFlat()), ba = baOf(90);
  assert.equal(m.T, T);
  assert.equal(m.panels.length, 2);
  assert.equal(m.bends.length, 1);
  const b = m.bends[0];
  assert.equal(b.id, 0);
  assert.equal(m.panels[b.from].depth, 0);          // the stationary panel is the one holding (0, 0)
  assert.equal(m.panels[b.to].depth, 1);
  assert.equal(b.depth, 1);
  assert.equal(b.angle, 90); assert.equal(b.up, true); assert.equal(b.radius, R);
  assert.equal(b.kFactor, K); assert.equal(b.length, 4);
  near(b.ba, ba, 1e-12);
  near(b.flangeTo, 6 - (2 + ba / 2), 1e-9);         // reach from the centre line of the bend
  near(b.flangeFrom, 2 + ba / 2, 1e-9);
  near(m.panels[b.from].area, 2 * 4, 1e-9);
  near(m.panels[b.to].area, (6 - 2 - ba) * 4, 1e-9);
  near(m.panels[b.from].centroid[0], 1, 1e-9);
  assert.ok(m.triangles >= 6 && Number.isInteger(m.triangles));
});

test('at angle 0 every vertex is where it was, on both sides', () => {
  for (const flat of [lFlat(), uFlat(), boxFlat()]) {
    const m = prepareFold(flat);
    for (const angles of [undefined, [], flat.bends.map(() => 0), {}]) {
      const res = foldMesh(m, angles);
      for (let v = 0; v < m.nV; v++) {
        assert.deepEqual(pointOf(m, res, v, 0), [Math.fround(m.vx[v]), Math.fround(m.vy[v]), 0]);
        assert.deepEqual(pointOf(m, res, v, 1), [Math.fround(m.vx[v]), Math.fround(m.vy[v]), Math.fround(-T)]);
      }
      for (const x of res.positions) assert.ok(Number.isFinite(x));
      for (const x of res.normals) assert.ok(Number.isFinite(x));
    }
  }
});

test('the L at 90: the far edge stands vertical at the right height, the near panel stays', () => {
  const m = prepareFold(lFlat()), ba = baOf(90), d = 4 - ba;   // d = flat length from the start line, beyond the strip
  const res = foldMesh(m, [90]);
  let far = 0, near0 = 0;
  for (let v = 0; v < m.nV; v++) {
    const a = pointOf(m, res, v, 0), b = pointOf(m, res, v, 1);
    if (Math.abs(m.vx[v] - 6) < 1e-9) {
      far++;
      nearPt(a, [2 + R, m.vy[v], R + d], 1e-5, 'far A');           // inside face of the flange
      nearPt(b, [2 + R + T, m.vy[v], R + d], 1e-5, 'far B');       // outside face
    }
    if (m.vx[v] <= 2 + 1e-9) {
      near0++;
      nearPt(a, [m.vx[v], m.vy[v], 0], 1e-6, 'stationary A');
      nearPt(b, [m.vx[v], m.vy[v], -T], 1e-6, 'stationary B');
    }
  }
  assert.ok(far >= 2 && near0 >= 4);
});

test('the neutral fibre keeps its arc length at part angles and at full angle', () => {
  const m = prepareFold(lFlat()), ba = baOf(90), n = 600;
  for (const deg of [10, 45, 90, 135]) {
    let len = 0, prev = null;
    for (let i = 0; i <= n; i++) {
      const p = foldPoint(m, [deg], [2 + ba * i / n, 1.7, -K * T]);
      if (prev) len += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
      prev = p;
    }
    near(len, ba, 1e-6, `arc length at ${deg} degrees`);
  }
});

test('a down bend goes to -z, and a hem folds back over the stationary side', () => {
  const down = prepareFold(lFlat({ bends: [vBend(2, 0, 4, { up: false })] })), ba = baOf(90), d = 4 - ba;
  const res = foldMesh(down, [90]);
  const v = findVertex(down, 6, 0);
  nearPt(pointOf(down, res, v, 0), [2 + R + T, 0, -(T + R + d)], 1e-5, 'down far A');
  nearPt(pointOf(down, res, v, 1), [2 + R, 0, -(T + R + d)], 1e-5, 'down far B');
  for (let i = 0; i < down.nV; i++) assert.ok(pointOf(down, res, i, 0)[2] <= 1e-6);
  const hem = prepareFold(lFlat({ bends: [vBend(2, 0, 4, { angle: 180 })] })), dh = 4 - baOf(180);
  const rh = foldMesh(hem, [180]), vh = findVertex(hem, 6, 0);
  nearPt(pointOf(hem, rh, vh, 0), [2 - dh, 0, 2 * R], 1e-5, 'hem far A');
  nearPt(pointOf(hem, rh, vh, 1), [2 - dh, 0, 2 * R + T], 1e-5, 'hem far B');
});

test('a bend can close a little past its own angle, with a smaller radius', () => {
  const m = prepareFold(lFlat()), ba = baOf(90);
  const p1 = foldPoint(m, [95], [2 + ba + 1, 1, 0]), p2 = foldPoint(m, [95], [2 + ba + 2, 1, 0]);
  near(Math.atan2(p2[2] - p1[2], p2[0] - p1[0]) * 180 / Math.PI, 95, 1e-6, 'flange direction');
  const res = foldMesh(m, { 0: 100 });
  for (const x of res.positions) assert.ok(Number.isFinite(x));
});

test('a U with its base stationary: both flanges stand up at the right places', () => {
  const m = prepareFold(uFlat({ stationary: [5, 2] })), ba = baOf(90);
  assert.equal(m.panels.length, 3);
  assert.equal(m.bends.length, 2);
  assert.equal(m.bends[0].from, m.bends[1].from);                // both bends leave the base
  assert.equal(m.panels[m.bends[0].from].depth, 0);
  assert.deepEqual(m.bends.map((b) => b.depth), [1, 1]);
  const res = foldMesh(m, [90, 90]);
  for (const y of [0, 4]) {
    const l = findVertex(m, 0, y), r = findVertex(m, 10, y);
    nearPt(pointOf(m, res, l, 0), [2 + ba - R, y, R + 2], 1e-5, 'left flange A');
    nearPt(pointOf(m, res, l, 1), [2 + ba - R - T, y, R + 2], 1e-5, 'left flange B');
    nearPt(pointOf(m, res, r, 0), [7 + R, y, R + 3 - ba], 1e-5, 'right flange A');
    nearPt(pointOf(m, res, r, 1), [7 + R + T, y, R + 3 - ba], 1e-5, 'right flange B');
  }
});

test('a U with a flange stationary: the bends chain out from it, and the shape is the same U turned', () => {
  const m = prepareFold(uFlat());                                // default stationary (0, 0) is in the left flange
  assert.deepEqual(m.bends.map((b) => b.depth), [1, 2]);
  assert.equal(m.bends[0].to, m.bends[1].from);
  const res = foldMesh(m, [90, 90]), ba = baOf(90);
  const base = findVertex(m, 7, 0), tip = findVertex(m, 10, 0);
  const n = (v) => { const a = pointOf(m, res, v, 0), b = pointOf(m, res, v, 1); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; };
  nearPt(pointOf(m, res, base, 0), [2 + R, 0, R + 5 - ba], 1e-5, 'the base stands at x = 2 + R, its top at 5 - ba above the arc');
  nearPt(n(base), [T, 0, 0], 1e-5, 'the base stands, its B side facing +x');
  // two quarter turns the same way: the last flange lies back over the first, upside down
  nearPt(pointOf(m, res, tip, 0), [ba - 1, 0, 2 * R + 5 - ba], 1e-5, 'last flange tip');
  nearPt(n(tip), [0, 0, T], 1e-5, 'the last flange is upside down');
  nearPt(foldPoint(m, [90, 90], [10, 0, 0]), [ba - 1, 0, 2 * R + 5 - ba], 1e-9, 'foldPoint of the tip');
  nearPt(pointOf(m, res, findVertex(m, 0, 0), 0), [0, 0, 0], 1e-9, 'the stationary flange stays');
});

test('a box blank folded at 90: the four flanges stand vertical and none is moved by another', () => {
  const m = prepareFold(boxFlat(1.5)), ba = baOf(90), h = 1.5, e = ba + h;
  assert.equal(m.panels.length, 5);
  assert.equal(m.bends.length, 4);
  m.bends.forEach((b, i) => { assert.equal(b.id, i); assert.equal(m.panels[b.from].depth, 0); assert.equal(b.depth, 1); });
  const res = foldMesh(m, [90, 90, 90, 90]);
  const expect = [[-e, 0, [-R, 0, R + h]], [-e, 4, [-R, 4, R + h]], [6 + e, 0, [6 + R, 0, R + h]], [6 + e, 4, [6 + R, 4, R + h]],
    [0, -e, [0, -R, R + h]], [6, -e, [6, -R, R + h]], [0, 4 + e, [0, 4 + R, R + h]], [6, 4 + e, [6, 4 + R, R + h]]];
  for (const [x, y, p] of expect) nearPt(pointOf(m, res, findVertex(m, x, y), 0), p, 1e-5, `corner ${x},${y}`);
  // each flange stays one flat plane: every vertex of the right flange has the same x
  for (let v = 0; v < m.nV; v++) {
    if (m.vx[v] > 6 + ba + 1e-9) near(pointOf(m, res, v, 0)[0], 6 + R, 1e-5, 'right flange plane');
    if (m.vx[v] < -ba - 1e-9) near(pointOf(m, res, v, 0)[0], -R, 1e-5, 'left flange plane');
    if (m.vy[v] > 4 + ba + 1e-9) near(pointOf(m, res, v, 0)[1], 4 + R, 1e-5, 'top flange plane');
    if (m.vy[v] < -ba - 1e-9) near(pointOf(m, res, v, 0)[1], -R, 1e-5, 'bottom flange plane');
  }
  // folding one bend alone leaves the other flanges flat
  const one = foldMesh(m, [0, 90, 0, 0]);
  nearPt(pointOf(m, one, findVertex(m, -e, 0), 0), [-e, 0, 0], 1e-6, 'left flange untouched');
  nearPt(pointOf(m, one, findVertex(m, 6 + e, 4), 0), [6 + R, 4, R + h], 1e-5, 'right flange up');
});

test('no cracks: every interior edge of the folded mesh appears twice, with the same coordinates', () => {
  const cases = [[lFlat(), [90]], [lFlat(), [37]], [uFlat(), [90, 90]], [uFlat({ stationary: [5, 2] }), [60, 120]], [boxFlat(), [90, 45, 90, 10]]];
  for (const [flat, angles] of cases) {
    const m = prepareFold(flat), res = foldMesh(m, angles), counts = edgeCounts(res, m.triangles);
    let lone = 0;
    for (const c of counts.values()) { assert.ok(c <= 2); if (c === 1) lone++; }
    assert.equal(lone, m.wallA.length, 'only the outline edges stand alone');
  }
});

test('foldMesh writes into out when given, and foldPoint agrees with foldMesh', () => {
  const m = prepareFold(boxFlat()), out = {}, angles = [10, 80, 20, 90];
  const r1 = foldMesh(m, [90, 30, 60, 10], out);
  assert.equal(r1, out);
  const { positions, normals, edges, points } = r1;
  const r2 = foldMesh(m, angles, out);
  assert.equal(r2, out);
  assert.ok(r2.positions === positions && r2.normals === normals && r2.edges === edges && r2.points === points);
  const fresh = foldMesh(m, angles);
  assert.notEqual(fresh.positions, out.positions);
  assert.deepEqual(Array.from(fresh.positions), Array.from(out.positions));
  assert.equal(positions.length, normals.length);
  assert.equal(positions.length, 18 * m.triangles + 18 * m.wallA.length);
  assert.equal(edges.length, 6 * (2 * m.wallA.length + m.stripEdges.length / 2));
  for (let v = 0; v < m.nV; v++) {
    nearPt(foldPoint(m, angles, [m.vx[v], m.vy[v], 0]), pointOf(m, out, v, 0), 2e-5, `A of vertex ${v}`);
    nearPt(foldPoint(m, angles, [m.vx[v], m.vy[v], -T]), pointOf(m, out, v, 1), 2e-5, `B of vertex ${v}`);
  }
});

test('normals are unit length and face out of the material on both sides and on the walls', () => {
  const m = prepareFold(boxFlat()), res = foldMesh(m, [90, 60, 90, 45]), P = res.positions, N = res.normals;
  const nA = 9 * m.triangles;
  for (let i = 0; i < N.length; i += 3) near(Math.hypot(N[i], N[i + 1], N[i + 2]), 1, 1e-5, 'unit normal');
  for (let t = 0; t < 2 * m.triangles + 2 * m.wallA.length; t++) {
    const o = 9 * t, e1 = [0, 1, 2].map((k) => P[o + 3 + k] - P[o + k]), e2 = [0, 1, 2].map((k) => P[o + 6 + k] - P[o + k]);
    const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], len = Math.hypot(...c);
    if (len < 1e-4) continue;                                  // slivers have no direction worth testing
    const dot = (c[0] * N[o] + c[1] * N[o + 1] + c[2] * N[o + 2]) / len;
    assert.ok(dot > 0.97, `triangle ${t} faces ${dot.toFixed(3)} of its normal`);
  }
  assert.ok(nA > 0);
});

test('bendFrame: z is the bisector of the two sides, o sits on the inside surface', () => {
  const m = prepareFold(lFlat()), ba = baOf(90);
  for (const deg of [30, 90]) {
    const f = bendFrame(m, [deg], 0), half = rad(deg / 2);
    nearPt(f.x, [0, 1, 0], 1e-12, 'x along the bend line');
    nearPt(f.z, [-Math.sin(half), 0, Math.cos(half)], 1e-9, `z at ${deg}`);
    near(f.z[0] * f.y[0] + f.z[1] * f.y[1] + f.z[2] * f.y[2], 0, 1e-12, 'y is square to z');
    nearPt(f.y, [f.z[1] * f.x[2] - f.z[2] * f.x[1], f.z[2] * f.x[0] - f.z[0] * f.x[2], f.z[0] * f.x[1] - f.z[1] * f.x[0]], 1e-12, 'y = z cross x');
    nearPt(f.o, foldPoint(m, [deg], [2 + ba / 2, 2, 0]), 1e-9, 'o on the A side at mid strip, mid length');
    assert.equal(f.toDir, -1, 'the flange lies toward -y of this frame');
  }
  // the two sides' inside normals are +z (the stationary side) and -x (the flange at 90): z is 45 degrees from each
  const f = bendFrame(m, [90], 0);
  near(Math.acos(f.z[2]) * 180 / Math.PI, 45, 1e-9, 'angle to the stationary side normal');
  near(Math.acos(-f.z[0]) * 180 / Math.PI, 45, 1e-9, 'angle to the flange normal');
  // the same bend with the other side stationary is seen from the other end: the flange side flips
  const other = prepareFold(lFlat({ stationary: [5, 2] }));
  assert.equal(bendFrame(other, [90], 0).toDir, 1);
  // a down bend: the inside is the B side and z points down
  const down = prepareFold(lFlat({ bends: [vBend(2, 0, 4, { up: false })] })), fd = bendFrame(down, [90], 0);
  nearPt(fd.z, [-Math.SQRT1_2, 0, -Math.SQRT1_2], 1e-9, 'down bend z');
  nearPt(fd.o, foldPoint(down, [90], [2 + ba / 2, 2, -T]), 1e-9, 'down bend o on the B side');
  assert.throws(() => bendFrame(m, [90], 3), /no bend 3/);
});

test('the stationary panel is the one holding the point, else the largest, and it never moves', () => {
  const ba = baOf(90), big = (4 - ba) * 4;
  const a = prepareFold(lFlat());
  assert.equal(a.stationary, a.bends[0].from);
  near(a.panels[a.stationary].area, 8, 1e-9);
  const b = prepareFold(lFlat({ stationary: [5, 2] }));
  near(b.panels[b.stationary].area, big, 1e-9);
  assert.equal(b.bends[0].from, b.stationary);
  near(b.bends[0].flangeTo, 2 + ba / 2, 1e-9);                 // now the small side is the one that swings
  near(b.bends[0].flangeFrom, 6 - (2 + ba / 2), 1e-9);
  for (const st of [[100, 100], [2 + ba / 2, 2]]) {            // outside the part, or inside a strip
    const c = prepareFold(lFlat({ stationary: st }));
    near(c.panels[c.stationary].area, big, 1e-9, 'the largest panel');
  }
  for (const st of [[0.5, 1], [5, 2]]) {
    const m = prepareFold(lFlat({ stationary: st })), res = foldMesh(m, [90]);
    for (let v = 0; v < m.nV; v++) {
      if (m.owner[v] !== m.stationary) continue;
      assert.deepEqual(pointOf(m, res, v, 0), [Math.fround(m.vx[v]), Math.fround(m.vy[v]), 0]);
    }
    nearPt(foldPoint(m, [90], [st[0], st[1], 0]), [st[0], st[1], 0], 1e-12, 'a point of the stationary panel');
  }
  const base = prepareFold(boxFlat()), rb = foldMesh(base, [90, 90, 90, 90]);
  for (let v = 0; v < base.nV; v++) {
    if (base.owner[v] === base.stationary) nearPt(pointOf(base, rb, v, 0), [base.vx[v], base.vy[v], 0], 1e-6, 'box base');
  }
});

test('flats that cannot be folded say why in plain words', () => {
  assert.throws(() => prepareFold(lFlat({ bends: [vBend(5.95, 0, 4)] })), /Bend 1 does not separate two faces/);
  const ring = { outer: rect(0, 0, 10, 10), holes: [rect(3, 3, 7, 7)], T, bends: [hBend(4.9, 0, 3)] };
  assert.throws(() => prepareFold(ring), /Bend 1 has the same face on both sides/);
  assert.throws(() => prepareFold({ ...ring, bends: [hBend(4.9, 0, 3), hBend(4.9, 7, 10)] }), /loop/);
  assert.throws(() => prepareFold({ outer: [[0, 0], [1, 1]], holes: [], T, bends: [] }), /no outline/);
  assert.throws(() => prepareFold({ outer: rect(0, 0, 1, 1), holes: [], T: 0, bends: [] }), /thickness/);
  const flatOnly = prepareFold({ outer: rect(0, 0, 3, 2), holes: [], T, bends: [] });   // no bends: one flat panel
  assert.equal(flatOnly.panels.length, 1);
  assert.equal(foldMesh(flatOnly, []).positions.length, 18 * flatOnly.triangles + 18 * flatOnly.wallA.length);
});

test('cut-outs fold with the sheet: walls around them, areas add up, no cracks', () => {
  const m = prepareFold(lFlat({ holes: [rect(3.5, 1, 4.5, 3)] })), ba = baOf(90), res = foldMesh(m, [90]);
  near(m.panels.reduce((s, p) => s + p.area, 0), 24 - 2 - 4 * ba, 1e-9, 'panel areas');
  let holeWalls = 0;
  for (let e = 0; e < m.wallA.length; e++) {
    const a = m.wallA[e], b = m.wallB[e];
    if ([a, b].every((v) => m.vx[v] >= 3.5 - 1e-9 && m.vx[v] <= 4.5 + 1e-9 && m.vy[v] >= 1 - 1e-9 && m.vy[v] <= 3 + 1e-9)) holeWalls++;
  }
  assert.equal(holeWalls, 4);
  nearPt(pointOf(m, res, findVertex(m, 3.5, 1), 0), [2 + R, 1, R + 3.5 - 2 - ba], 1e-5, 'hole corner in the flange');
  const counts = edgeCounts(res, m.triangles);
  let lone = 0;
  for (const c of counts.values()) { assert.ok(c <= 2); if (c === 1) lone++; }
  assert.equal(lone, m.wallA.length);
});

// A square wave: n parallel bends 3" apart, up and down in turn, each panel hanging off the one before it
function waveFlat(n, { rotate = 0, holes = true } = {}) {
  const a = rad(rotate), ba = baOf(90), W = 2 + 3 * n;
  const rot = (p) => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
  const bends = [];
  for (let i = 0; i < n; i++) {
    const x0 = 2 + 3 * i, s = [[x0, 0], [x0, 5]].map(rot), e = [[x0 + ba, 0], [x0 + ba, 5]].map(rot);
    bends.push({ angle: 90, radius: R, kFactor: K, ba, up: i % 2 === 0, start: s, end: e, length: 5,
      center: s.map((p, j) => [(p[0] + e[j][0]) / 2, (p[1] + e[j][1]) / 2]) });
  }
  return { outer: [[0, 0], [W, 0], [W, 5], [0, 5]].map(rot), T, bends, stationary: rot([0.1, 0.1]),
    holes: holes ? [[[0.5, 1], [0.5, 4], [1.5, 4], [1.5, 1]].map(rot), [[W - 1.5, 1], [W - 0.5, 1], [W - 0.5, 4]].map(rot)] : [] };
}

test('eight chained bends fold exactly, and foldMesh is fast', (t) => {
  const m = prepareFold(waveFlat(8));
  assert.equal(m.bends.length, 8);
  assert.equal(m.panels.length, 9);
  assert.deepEqual(m.bends.map((b) => b.depth), [1, 2, 3, 4, 5, 6, 7, 8]);
  const angles = new Array(8).fill(90), res = foldMesh(m, angles);
  for (const x of res.positions) assert.ok(Number.isFinite(x));
  const last = findVertex(m, 26, 0), first = findVertex(m, 0, 0);
  nearPt(pointOf(m, res, first, 0), [0, 0, 0], 1e-9, 'first panel stays');
  // up, down, up, down ...: the turns cancel, so the last panel lies flat again, facing up
  const a = pointOf(m, res, last, 0), b = pointOf(m, res, last, 1);
  nearPt([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [0, 0, -T], 1e-5, 'last panel faces up');
  const out = {}, n = 300, frames = Array.from({ length: 10 }, (_, i) => angles.map((v) => v * i / 10));
  for (let i = 0; i < 50; i++) foldMesh(m, frames[i % 10], out);          // let the engine warm up
  const t0 = performance.now();
  for (let i = 0; i < n; i++) foldMesh(m, frames[i % 10], out);
  const ms = (performance.now() - t0) / n;
  t.diagnostic(`8 bends, ${m.triangles} triangles: foldMesh ${ms.toFixed(3)} ms`);
  assert.ok(ms < 10, `foldMesh took ${ms} ms`);
  const fine = prepareFold(waveFlat(8, { rotate: 20 }), { arcSteps: 40 });
  for (let i = 0; i < 50; i++) foldMesh(fine, frames[i % 10], out);
  const t1 = performance.now();
  for (let i = 0; i < 100; i++) foldMesh(fine, frames[i % 10], out);
  const ms2 = (performance.now() - t1) / 100;
  t.diagnostic(`8 bends, arcSteps 40, ${fine.triangles} triangles: foldMesh ${ms2.toFixed(3)} ms`);
  assert.ok(ms2 < 20, `foldMesh took ${ms2} ms`);
});

test('a tab bend narrower than the sheet, and a flange with a slot in it, still fold as one bend', () => {
  const ba = baOf(90), e = ba + 3, tabBend = vBend(6, 1, 3);
  const tab = prepareFold({ outer: [[0, 0], [6, 0], [6, 1], [6 + e, 1], [6 + e, 3], [6, 3], [6, 4], [0, 4]], holes: [], T, bends: [tabBend] });
  assert.equal(tab.panels.length, 2);
  nearPt(foldPoint(tab, [90], [6 + e, 1, 0]), [6 + R, 1, R + 3], 1e-9, 'tab tip');
  nearPt(foldPoint(tab, [90], [5, 2, 0]), [5, 2, 0], 1e-12, 'the wide sheet beside the tab stays put');
  const res = foldMesh(tab, [90]), counts = edgeCounts(res, tab.triangles);
  let lone = 0;
  for (const c of counts.values()) { assert.ok(c <= 2); if (c === 1) lone++; }
  assert.equal(lone, tab.wallA.length);
  // a slot from the far edge back past the strip: both halves of the flange hang off the same bend
  const slot = prepareFold({ outer: [[0, 0], [6, 0], [6, 1.9], [2.5, 1.9], [2.5, 2.1], [6, 2.1], [6, 4], [0, 4]], holes: [], T, bends: [vBend(2, 0, 4)] });
  assert.equal(slot.panels.length, 2);
  assert.equal(slot.bends.length, 1);
  nearPt(foldPoint(slot, [90], [6, 0, 0]), [2 + R, 0, R + 4 - ba], 1e-9, 'flange half');
  nearPt(foldPoint(slot, [90], [6, 4, 0]), [2 + R, 4, R + 4 - ba], 1e-9, 'other flange half');
});

test('arcSteps sets how finely the strips are cut', () => {
  const coarse = prepareFold(lFlat(), { arcSteps: 2 }), fine = prepareFold(lFlat(), { arcSteps: 16 });
  assert.ok(coarse.triangles < fine.triangles);
  const ba = baOf(90), p = [2 + ba * 0.37, 1.3, -K * T];
  nearPt(foldPoint(coarse, [90], p), foldPoint(fine, [90], p), 1e-9, 'same fold either way');
});

test('a kernel box flat (relief notches: a corner on a straight run once its neighbours are cut) folds without a T-junction', () => {
  // the flat pattern the kernel gives a 12 x 8 16 ga base with flanges on three edges (rounded to 1e-4)
  const outer = [[-5.8804, -3.8804], [-5.8804, -5.8961], [5.9402, -5.8961], [5.9402, 5.8961], [-6.0598, 5.8961], [-6.0598, 3.8804],
    [-5.9402, 3.8804], [-5.9402, 3.8206], [-7.9559, 3.8206], [-7.9559, -4], [-5.9402, -4], [-5.9402, -3.8804]];
  const Tk = 0.0598, ba = (Math.PI / 2) * (Tk + 0.44 * Tk);
  const bend = (s, e) => ({ angle: 90, radius: Tk, kFactor: 0.44, ba, up: true, start: s, end: e, center: s, length: 1 });
  const bends = [
    bend([[-5.9402, 3.8206], [-5.9402, -4]], [[-5.9402 - ba, 3.8206], [-5.9402 - ba, -4]]),
    bend([[5.9402, 3.8804], [-6.0598, 3.8804]], [[5.9402, 3.8804 + ba], [-6.0598, 3.8804 + ba]]),
    bend([[-5.8804, -3.8804], [5.9402, -3.8804]], [[-5.8804, -3.8804 - ba], [5.9402, -3.8804 - ba]]),
  ];
  const m = prepareFold({ outer, holes: [], bends, T: Tk });
  assert.equal(m.panels.length, 4);
  assert.equal(m.bends.length, 3);
  const res = foldMesh(m, [90, 90, 90]);
  const counts = new Map();
  const key = (i) => [res.positions[i], res.positions[i + 1], res.positions[i + 2]].map((v) => v.toFixed(5)).join(',');
  for (let t = 0; t < m.triangles; t++) {
    for (let k = 0; k < 3; k++) {
      const a = key(9 * t + 3 * k), b = key(9 * t + 3 * ((k + 1) % 3));
      const e = a < b ? `${a}|${b}` : `${b}|${a}`;
      counts.set(e, (counts.get(e) || 0) + 1);
    }
  }
  let lone = 0;
  for (const c of counts.values()) { assert.ok(c <= 2); if (c === 1) lone++; }
  assert.equal(lone, m.wallA.length, 'only the outline edges have one triangle');
  for (const v of res.positions) assert.ok(Number.isFinite(v));
});
