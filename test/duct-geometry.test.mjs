// Duct fitting geometry: every fitting type builds as ONE valid hollow solid, its volume matches an independent closed form, its openings
// (`ends`) sit where they say they do and its walls are where they should be. Run: node --test test/duct-geometry.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { initOCC, R, OC, V, bboxOf, volumeOf, explodeSolids } from '../src/kernel/occ.js';
import { buildFitting, offsetPolygon, sq2rHull, FITTING_TYPES } from '../src/kernel/duct/geometry.js';

await initOCC(path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm'));

const T = 0.0276; // 22 ga
const PI = Math.PI, DEG = PI / 180;

// ------------------------------------------------------------------ helpers
const near = (a, b, tol = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} != ${b} (tol ${tol})`);
const relNear = (a, b, tol, msg = '') => {
  assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${msg} ${a} vs ${b}: relative error ${(a - b) / b}`);
};
const vnear = (a, b, tol = 1e-9, msg = '') => { for (let i = 0; i < 3; i++) near(a[i], b[i], tol, `${msg}[${i}]`); };

/** Volume by adaptive integration. occ.volumeOf (fixed-order) is off by up to ~1e-4 on faces trimmed along curved intersections. */
function exactVolume(shape) {
  const props = new OC.GProp_GProps();
  try { OC.BRepGProp.VolumeProperties(shape.wrapped, props, 1e-9, false, false); return props.Mass(); } finally { props.delete(); }
}
function isValid(shape) {
  const an = new OC.BRepCheck_Analyzer(shape.wrapped, true, false);
  try { return an.IsValid(); } finally { an.delete(); }
}
function distTo(shape, p) {
  const v = R.makeVertex(p), dt = new R.DistanceTool();
  try { return dt.distanceBetween(v, shape); } finally { v.delete?.(); dt.delete?.(); }
}
const inMaterial = (shape, p) => distTo(shape, p) < 1e-6;

const cache = new Map();
/** Build once per distinct spec (T is added unless the spec brings its own). */
function make(spec) {
  const full = { T, ...spec };
  const key = JSON.stringify(full);
  if (!cache.has(key)) cache.set(key, buildFitting(full));
  return cache.get(key);
}

/** One solid, valid, volume (adaptive, and the app's occ.volumeOf unless plain is false), bounding box. */
function checkBody(f, { vol, tol = 1e-6, plain = 1e-4, bbox, bboxTol = 1e-4 } = {}) {
  assert.ok(f.shape instanceof R.Solid, 'a bare solid, not a compound');
  assert.equal(explodeSolids(f.shape).length, 1, 'exactly one solid');
  assert.ok(isValid(f.shape), 'valid solid');
  if (vol !== undefined) {
    relNear(exactVolume(f.shape), vol, tol, 'volume');
    if (plain) relNear(volumeOf(f.shape), vol, plain, 'volume (occ.volumeOf)');
  }
  if (bbox) {
    const b = bboxOf(f.shape);
    for (let i = 0; i < 3; i++) {
      near(b.min[i], bbox.min[i], bboxTol, `bbox min[${i}]`);
      near(b.max[i], bbox.max[i], bboxTol, `bbox max[${i}]`);
    }
  }
}

/**
 * Every end: n unit and outward, x unit and across n, the opening is where it says (wall material just inside the end plane on each
 * side of the inside size, nothing beyond the plane, bore next to the wall), the centre is in the cavity.
 * `skip` = {endId: ['+x', ...]} sides that carry no wall on purpose.
 */
function checkEnds(f, { skip = {} } = {}) {
  const probe = 0.005;
  for (const e of f.ends) {
    near(V.len(e.n), 1, 1e-9, `${e.id} n`); near(V.len(e.x), 1, 1e-9, `${e.id} x`); near(V.dot(e.n, e.x), 0, 1e-9, `${e.id} n.x`);
    assert.ok(!inMaterial(f.shape, V.add(e.o, V.mul(e.n, 0.5))), `${e.id}: o + n*0.5 must be outside the material`);
    assert.ok(!inMaterial(f.shape, V.sub(e.o, V.mul(e.n, 0.5))), `${e.id}: o - n*0.5 must be in the cavity`);
    const y = V.norm(V.cross(e.n, e.x));
    const half = e.shape === 'rect' ? [e.w / 2, e.d / 2] : [e.dia / 2, e.dia / 2];
    const sides = [['+x', e.x, half[0]], ['-x', V.mul(e.x, -1), half[0]], ['+y', y, half[1]], ['-y', V.mul(y, -1), half[1]]];
    for (const [tag, dir, h] of sides) {
      if ((skip[e.id] || []).includes(tag)) continue;
      const wall = V.add(e.o, V.mul(dir, h + T / 2));
      assert.ok(inMaterial(f.shape, V.sub(wall, V.mul(e.n, probe))), `${e.id} ${tag}: wall just inside the end plane`);
      assert.ok(!inMaterial(f.shape, V.add(wall, V.mul(e.n, probe))), `${e.id} ${tag}: nothing beyond the end plane`);
      assert.ok(!inMaterial(f.shape, V.sub(V.add(e.o, V.mul(dir, h - T / 2)), V.mul(e.n, probe))), `${e.id} ${tag}: bore beside the wall`);
    }
  }
}

/** Points that must be cavity (not material) and points that must be wall (material). */
function checkProbes(f, { cavity = [], wall = [] }) {
  cavity.forEach((p, i) => assert.ok(!inMaterial(f.shape, p), `cavity point ${i} ${JSON.stringify(p)} is inside the material`));
  wall.forEach((p, i) => assert.ok(inMaterial(f.shape, p), `wall point ${i} ${JSON.stringify(p)} is not in the material`));
}

function endIs(end, exp) {
  assert.equal(end.id, exp.id);
  assert.equal(end.shape, exp.shape, `${end.id} shape`);
  vnear(end.o, exp.o, 1e-9, `${end.id}.o`); vnear(end.n, exp.n, 1e-9, `${end.id}.n`); vnear(end.x, exp.x, 1e-9, `${end.id}.x`);
  for (const k of ['w', 'd', 'dia']) if (exp[k] !== undefined) near(end[k], exp[k], 1e-9, `${end.id}.${k}`);
}

const signedArea = (pts) => {
  let a = 0;
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; });
  return a / 2;
};
const shoelace = (pts) => Math.abs(signedArea(pts));
const bboxOfPts = (pts) => ({
  min: [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i]))),
  max: [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i]))),
});

// closed forms
const frustum = (L, R0, R1) => PI * L / 3 * (R0 * R0 + R0 * R1 + R1 * R1);
const prismatoid = (L, a0, am, a1) => L / 6 * (a0 + 4 * am + a1);
const hullVol = (W, D, dia, L) => L * (W * D + (W + D) * dia / 2 + PI * dia * dia / 4) / 3;
const rectPrismatoid = (L, w0, d0, w1, d1) => prismatoid(L, w0 * d0, ((w0 + w1) / 2) * ((d0 + d1) / 2), w1 * d1);

// ------------------------------------------------------------------ API
test('API: every fitting type is listed and the spec is left alone', () => {
  assert.deepEqual([...FITTING_TYPES].sort(), [
    'boot_rect', 'cone_reducer', 'cross_rect', 'elbow_sq_throat_heel', 'end_cap', 'gore_elbow', 'radius_elbow', 'rect_tap',
    'round_branch', 'round_cap', 'square_to_round', 'straight_rect', 'straight_round', 'tee_rect', 'transition_rect',
  ]);
  const spec = { type: 'straight_rect', T, W: 10, D: 6, L: 12 };
  const before = JSON.stringify(spec);
  const f = buildFitting(spec);
  assert.equal(JSON.stringify(spec), before);
  assert.deepEqual(f.warnings, []);
  assert.ok(f.shape && Array.isArray(f.ends));
});

// ------------------------------------------------------------------ rectangular straight, cap, tap
test('straight_rect 20x12x48: volume, bbox, ends, hollow', () => {
  const W = 20, D = 12, L = 48;
  const f = make({ type: 'straight_rect', W, D, L });
  checkBody(f, {
    vol: ((W + 2 * T) * (D + 2 * T) - W * D) * L,
    bbox: { min: [-W / 2 - T, -D / 2 - T, 0], max: [W / 2 + T, D / 2 + T, L] },
  });
  assert.equal(f.ends.length, 2);
  endIs(f.ends[0], { id: 'a', shape: 'rect', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], w: W, d: D });
  endIs(f.ends[1], { id: 'b', shape: 'rect', o: [0, 0, L], n: [0, 0, 1], x: [1, 0, 0], w: W, d: D });
  checkEnds(f);
  checkProbes(f, {
    cavity: [[0, 0, L / 2], [W / 2 - 0.05, D / 2 - 0.05, L / 2], [0, 0, 0.01]],
    wall: [[W / 2 + T / 2, 0, L / 2], [-W / 2 - T / 2, 0, L / 2], [0, D / 2 + T / 2, L / 2], [0, -D / 2 - T / 2, 5]],
  });
});

test('end_cap 20x12x4: closed at the far end, one opening', () => {
  const W = 20, D = 12, L = 4;
  const f = make({ type: 'end_cap', W, D, L });
  checkBody(f, {
    vol: (W + 2 * T) * (D + 2 * T) * L - W * D * (L - T),
    bbox: { min: [-W / 2 - T, -D / 2 - T, 0], max: [W / 2 + T, D / 2 + T, L] },
  });
  assert.equal(f.ends.length, 1);
  endIs(f.ends[0], { id: 'a', shape: 'rect', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], w: W, d: D });
  checkEnds(f);
  checkProbes(f, { cavity: [[0, 0, 2], [0, 0, L - T - 0.01]], wall: [[0, 0, L - T / 2], [5, 3, L - 0.01], [W / 2 + T / 2, 0, 2]] });
});

test('rect_tap 10x6x2 with the default 1" flange, and a custom flange', () => {
  const W = 10, D = 6, L = 2;
  for (const fl of [undefined, 1.5]) {
    const f = make({ type: 'rect_tap', W, D, L, ...(fl === undefined ? {} : { flange: fl }) });
    const g = fl ?? 1;
    const ring = (W + 2 * T + 2 * g) * (D + 2 * T + 2 * g) - (W + 2 * T) * (D + 2 * T);
    checkBody(f, {
      vol: (W + 2 * T) * (D + 2 * T) * L + ring * T - W * D * L,
      bbox: { min: [-W / 2 - T - g, -D / 2 - T - g, 0], max: [W / 2 + T + g, D / 2 + T + g, L] },
    });
    endIs(f.ends[0], { id: 'a', shape: 'rect', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], w: W, d: D });
    endIs(f.ends[1], { id: 'b', shape: 'rect', o: [0, 0, L], n: [0, 0, 1], x: [1, 0, 0], w: W, d: D });
    checkEnds(f);
    // flange plate is T thick on the main side only; the collar rises to L
    checkProbes(f, {
      cavity: [[0, 0, 1], [0, 0, -0.01]],
      wall: [[W / 2 + T + g / 2, 0, T / 2], [0, D / 2 + T + g / 2, T / 2], [W / 2 + T / 2, 0, L - 0.1]],
    });
    assert.ok(!inMaterial(f.shape, [W / 2 + T + g / 2, 0, T + 0.05]), 'flange ring is flat');
  }
});

// ------------------------------------------------------------------ radius elbow
/** Expected bounding box of a radius elbow by sampling its outline in the (x, z) plane. */
function elbowBBox(W, D, Rt, angle, leg, t) {
  const Rh = Rt + W, Rc = Rt + W / 2, Cb = [W / 2 + Rt, leg];
  const pts = [];
  const rO = Math.max(0, Rt - t), rI = Rh + t;
  for (let i = 0; i <= 4000; i++) {
    const ph = angle * DEG * i / 4000;
    for (const rr of [rO, rI]) pts.push([Cb[0] - rr * Math.cos(ph), 0, Cb[1] + rr * Math.sin(ph)]);
  }
  // the rings above carry the openings of a leg-less bend (a square throat has no skin past its axis there); legs add their own corners
  if (leg > 0) {
    pts.push([-W / 2 - t, 0, 0], [W / 2 + t, 0, 0], [-W / 2 - t, 0, leg], [W / 2 + t, 0, leg]);
    const u = [Math.sin(angle * DEG), Math.cos(angle * DEG)], xb = [Math.cos(angle * DEG), -Math.sin(angle * DEG)];
    const Bc = [Cb[0] - Rc * Math.cos(angle * DEG), Cb[1] + Rc * Math.sin(angle * DEG)];
    for (const s of [-1, 1]) for (const l of [0, leg]) {
      pts.push([Bc[0] + s * (W / 2 + t) * xb[0] + l * u[0], 0, Bc[1] + s * (W / 2 + t) * xb[1] + l * u[1]]);
    }
  }
  const b = bboxOfPts(pts);
  b.min[1] = -D / 2 - t; b.max[1] = D / 2 + t;
  return b;
}

const elbowBend = (W, D, Rt, angle) => {
  const Rh = Rt + W;
  return (angle * DEG / 2) * (((Rh + T) ** 2 - (Rt - T) ** 2) * (D + 2 * T) - (Rh ** 2 - Rt ** 2) * D);
};

test('radius_elbow 12x8 throat 4, no legs, 90 and 45 degrees: bend volume, bbox, ends', () => {
  const W = 12, D = 8, Rt = 4;
  for (const angle of [90, 45]) {
    const f = make({ type: 'radius_elbow', W, D, throat: Rt, angle, leg: 0 });
    checkBody(f, { vol: elbowBend(W, D, Rt, angle), bbox: elbowBBox(W, D, Rt, angle, 0, T), bboxTol: 2e-3 });
    const th = angle * DEG, Rc = Rt + W / 2;
    const Bc = [W / 2 + Rt - Rc * Math.cos(th), 0, Rc * Math.sin(th)];
    assert.equal(f.ends.length, 2);
    endIs(f.ends[0], { id: 'a', shape: 'rect', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], w: W, d: D });
    endIs(f.ends[1], {
      id: 'b', shape: 'rect', o: Bc, n: [Math.sin(th), 0, Math.cos(th)], x: [Math.cos(th), 0, -Math.sin(th)], w: W, d: D,
    });
    checkEnds(f);
    const mid = angle / 2 * DEG, Cb = [W / 2 + Rt, 0, 0];
    const at = (rr, y = 0) => [Cb[0] - rr * Math.cos(mid), y, rr * Math.sin(mid)];
    checkProbes(f, {
      cavity: [at(Rc), at(Rt + 0.05), at(Rt + W - 0.05), at(Rc, D / 2 - 0.05)],
      wall: [at(Rt + W + T / 2), at(Rt - T / 2), at(Rc, D / 2 + T / 2), at(Rc, -D / 2 - T / 2)],
    });
  }
  // the elbow turns toward +X: the throat (small radius) is on the +X side of the A opening
  const b = bboxOf(make({ type: 'radius_elbow', W, D, throat: Rt, angle: 90, leg: 0 }).shape);
  near(b.max[0], W / 2 + Rt, 1e-3); near(b.max[2], Rt + W + T, 1e-3);
});

test('radius_elbow 12x8 throat 4 with 2" legs: legs + bend, ends move out by the leg', () => {
  const W = 12, D = 8, Rt = 4, leg = 2;
  for (const angle of [90, 45, 135, 180]) {
    const f = make({ type: 'radius_elbow', W, D, throat: Rt, angle, leg });
    const legV = 2 * leg * ((W + 2 * T) * (D + 2 * T) - W * D);
    checkBody(f, { vol: legV + elbowBend(W, D, Rt, angle), bbox: elbowBBox(W, D, Rt, angle, leg, T), bboxTol: 2e-3 });
    const th = angle * DEG, Rc = Rt + W / 2, u = [Math.sin(th), 0, Math.cos(th)];
    const Bc = [W / 2 + Rt - Rc * Math.cos(th), 0, leg + Rc * Math.sin(th)];
    endIs(f.ends[0], { id: 'a', shape: 'rect', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], w: W, d: D });
    endIs(f.ends[1], { id: 'b', shape: 'rect', o: V.add(Bc, V.mul(u, leg)), n: u, x: [Math.cos(th), 0, -Math.sin(th)], w: W, d: D });
    checkEnds(f);
    checkProbes(f, { cavity: [[0, 0, leg / 2]], wall: [[W / 2 + T / 2, 0, leg / 2], [-W / 2 - T / 2, 0, 1.9]] });
  }
});

/** Convex polygon clip (Sutherland-Hodgman), both counter-clockwise. */
function clipConvex(subject, clip) {
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const cut = (p, q) => {
      const sp = side(p), sq = side(q), s = sp / (sp - sq);
      return [p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1])];
    };
    const next = [];
    out.forEach((p, j) => {
      const q = out[(j + 1) % out.length];
      if (side(q) >= 0) { if (side(p) < 0) next.push(cut(p, q)); next.push(q); } else if (side(p) >= 0) next.push(cut(p, q));
    });
    out = next;
  }
  return out;
}
const ccw = (pts) => (signedArea(pts) >= 0 ? pts : [...pts].reverse());

test('radius_elbow square throat (throat 0) with and without legs: the leg skins overlap at the throat corner', () => {
  const W = 12, D = 8, leg = 2;
  for (const angle of [90, 45]) {
    const th = angle * DEG;
    for (const lg of [0, leg]) {
      const f = make({ type: 'radius_elbow', W, D, throat: 0, angle, leg: lg });
      // outer = leg A box + pie slice (radius W + T about the throat axis) + leg B box, the boxes overlap at the throat corner
      let outerArea = (th / 2) * (W + T) ** 2;
      if (lg > 0) {
        const Cb = [W / 2, lg], u = [Math.sin(th), Math.cos(th)], xb = [Math.cos(th), -Math.sin(th)];
        const Bc = [Cb[0] - (W / 2) * Math.cos(th), Cb[1] + (W / 2) * Math.sin(th)];
        const boxA = ccw([[-W / 2 - T, 0], [W / 2 + T, 0], [W / 2 + T, lg], [-W / 2 - T, lg]]);
        const corner = (s, l) => [Bc[0] + s * (W / 2 + T) * xb[0] + l * u[0], Bc[1] + s * (W / 2 + T) * xb[1] + l * u[1]];
        const corners = [-1, 1].flatMap((s) => [0, lg].map((l) => corner(s, l)));
        const boxB = ccw([corners[0], corners[1], corners[3], corners[2]]);
        const overlap = shoelace(clipConvex(boxA, boxB));
        assert.ok(overlap > 0, 'legs overlap at the throat');
        outerArea += 2 * lg * (W + 2 * T) - overlap;
      }
      const innerArea = (th / 2) * W * W + 2 * lg * W;
      checkBody(f, { vol: outerArea * (D + 2 * T) - innerArea * D, bbox: elbowBBox(W, D, 0, angle, lg, T), bboxTol: 2e-3 });
      checkEnds(f, lg > 0 ? {} : { skip: { a: ['+x'], b: ['+x'] } }); // with no legs there is no throat wall at the openings
      assert.equal(f.ends.length, 2);
    }
  }
});

test('radius_elbow: a throat tighter than the skin builds with a warning; 135 and 180 degree turns build', () => {
  const f = make({ type: 'radius_elbow', W: 12, D: 8, throat: 0.01, angle: 90, leg: 1 });
  checkBody(f);
  assert.equal(f.warnings.length, 1);
  assert.match(f.warnings[0], /Throat radius/);
  checkBody(make({ type: 'radius_elbow', W: 12, D: 8, throat: 0, angle: 135, leg: 2 }));
  checkBody(make({ type: 'radius_elbow', W: 12, D: 8, throat: 6, angle: 180, leg: 0 }));
});

// ------------------------------------------------------------------ square throat & square heel elbow
/** The shop program's construction (spec) and the offset rule, re-implemented here. */
function sqthPolygon(W1, W2, legA, legB, angle) {
  const th = angle * DEG, uB = [Math.sin(th), Math.cos(th)], nB = [Math.cos(th), -Math.sin(th)];
  const A = [0, 0], B = [W1, 0], C = [B[0] + legA * 0, B[1] + legA * 1];
  const Dp = [C[0] + legB * uB[0], C[1] + legB * uB[1]];
  const E = [Dp[0] - W2 * nB[0], Dp[1] - W2 * nB[1]];
  const F = angle === 90 ? [0, legA + W2] : [E[0] + (-E[0] / uB[0]) * uB[0], E[1] + (-E[0] / uB[0]) * uB[1]];
  return { pts: [A, B, C, Dp, E, F], uB, nB, Dp, E };
}
/** Offset each edge of a counter-clockwise polygon along its outward normal; vertices from Cramer's rule on the offset lines. */
function offsetPoly(pts, d) {
  const n = pts.length;
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const nx = (q[1] - p[1]) / len, ny = -(q[0] - p[0]) / len;
    return { a: nx, b: ny, c: nx * p[0] + ny * p[1] + d[i] };
  });
  return pts.map((_, i) => {
    const l0 = lines[(i + n - 1) % n], l1 = lines[i], det = l0.a * l1.b - l0.b * l1.a;
    return [(l0.c * l1.b - l0.b * l1.c) / det, (l0.a * l1.c - l0.c * l1.a) / det];
  });
}

test('offsetPolygon: edge by edge, reflex corners, either winding, steps where flush edges move by different amounts', () => {
  const close = (got, exp) => {
    assert.equal(got.length, exp.length);
    got.forEach((p, i) => { near(p[0], exp[i][0], 1e-12); near(p[1], exp[i][1], 1e-12); });
  };
  const sq = [[0, 0], [2, 0], [2, 2], [0, 2]];
  close(offsetPolygon(sq, [0.5, 0.5, 0.5, 0.5]), [[-0.5, -0.5], [2.5, -0.5], [2.5, 2.5], [-0.5, 2.5]]);
  close(offsetPolygon(sq, [1, 2, 0, 0]), [[0, -1], [4, -1], [4, 2], [0, 2]]); // bottom 1, right 2
  close(offsetPolygon([...sq].reverse(), [0.5, 0.5, 0.5, 0.5]), [[-0.5, 2.5], [2.5, 2.5], [2.5, -0.5], [-0.5, -0.5]]);
  const L = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]];
  close(offsetPolygon(L, [1, 1, 1, 1, 1, 1]), [[-1, -1], [5, -1], [5, 3], [3, 3], [3, 5], [-1, 5]]); // the reflex corner stays a point
  // two flush edges (bottom 0..3 then 3..4 on the same line) moved by 0 and 1: the corner becomes a square step
  close(offsetPolygon([[0, 0], [3, 0], [4, 0], [4, 2], [0, 2]], [0, 1, 0, 1, 1]), [[-1, 0], [3, 0], [3, -1], [4, -1], [4, 3], [-1, 3]]);
  assert.throws(() => offsetPolygon([[0, 0], [1, 0]], [0, 0]), /n >= 3/);
});

test('elbow_sq_throat_heel 16x10 -> 16, legs 6/6, 90 and 45 degrees: outer area x (D+2T) minus inner area x D', () => {
  const W1 = 16, D = 10, W2 = 16, legA = 6, legB = 6;
  for (const angle of [90, 45]) {
    const f = make({ type: 'elbow_sq_throat_heel', W1, D, W2, legA, legB, angle });
    const g = sqthPolygon(W1, W2, legA, legB, angle);
    const outerPoly = offsetPoly(g.pts, [0, T, T, 0, T, T]); // walls out by T, openings stay on their planes
    const outerArea = shoelace(outerPoly), innerArea = shoelace(g.pts);
    checkBody(f, {
      vol: outerArea * (D + 2 * T) - innerArea * D,
      bbox: bboxOfPts(outerPoly.map((p) => [p[0] - W1 / 2, 0, p[1]]).concat([[0, -D / 2 - T, 0], [0, D / 2 + T, 0]])),
    });
    const th = angle * DEG;
    endIs(f.ends[0], { id: 'a', shape: 'rect', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], w: W1, d: D });
    endIs(f.ends[1], {
      id: 'b', shape: 'rect', o: [(g.Dp[0] + g.E[0]) / 2 - W1 / 2, 0, (g.Dp[1] + g.E[1]) / 2],
      n: [Math.sin(th), 0, Math.cos(th)], x: [Math.cos(th), 0, -Math.sin(th)], w: W2, d: D,
    });
    checkEnds(f);
    // the legs are straight ducts: centre of leg A, and the throat / heel walls of leg A
    checkProbes(f, {
      cavity: [[0, 0, 3], [W1 / 2 - 0.05, 0, 5]],
      wall: [[W1 / 2 + T / 2, 0, 3], [-W1 / 2 - T / 2, 0, 3], [0, D / 2 + T / 2, 3]],
    });
  }
});

test('elbow_sq_throat_heel: a leg of length zero at exactly 90 degrees leaves the opening flush with the throat wall (square step)', () => {
  const W1 = 30, D = 10, W2 = 24;
  for (const t of [0.0188, T, 0.0575]) {
    // outlines in the (u, v) plane: u across opening A, v along leg A. An opening stays on its plane, the wall beside it moves out by t.
    const cases = [
      { // opening A is flush with the throat wall of leg B: a step of t behind the plane
        legA: 0, legB: 4, skip: { a: ['+x'] },
        outer: [[-t, 0], [W1, 0], [W1, -t], [W1 + 4, -t], [W1 + 4, W2 + t], [-t, W2 + t]],
        inner: [[0, 0], [W1 + 4, 0], [W1 + 4, W2], [0, W2]],
        wall: [[W1 + 2, -t / 2]], cavity: [[W1 + 2, 0.5], [W1 + 2, -2 * t]],
      },
      { // opening B is flush with the throat wall of leg A
        legA: 4, legB: 0, skip: { b: ['+x'] },
        outer: [[-t, 0], [W1 + t, 0], [W1 + t, 4], [W1, 4], [W1, 4 + W2 + t], [-t, 4 + W2 + t]],
        inner: [[0, 0], [W1, 0], [W1, 4 + W2], [0, 4 + W2]],
        wall: [[W1 + t / 2, 2]], cavity: [[W1 + t / 2, 5], [W1 - 0.5, 5]],
      },
      { // both flush: the throat corner has no skin at all
        legA: 0, legB: 0, skip: { a: ['+x'], b: ['+x'] },
        outer: [[-t, 0], [W1, 0], [W1, W2 + t], [-t, W2 + t]],
        inner: [[0, 0], [W1, 0], [W1, W2], [0, W2]],
        wall: [[-t / 2, 5]], cavity: [[W1 + t / 2, 0.01], [W1 + t / 2, -t / 2]],
      },
    ];
    const xz = ([u, v]) => [u - W1 / 2, 0, v]; // the fitting's frame: A centred on the origin, flow +Z
    for (const c of cases) {
      const f = make({ type: 'elbow_sq_throat_heel', T: t, W1, D, W2, legA: c.legA, legB: c.legB, angle: 90 });
      checkBody(f, {
        vol: shoelace(c.outer) * (D + 2 * t) - shoelace(c.inner) * D,
        plain: 1e-6,
        bbox: bboxOfPts(c.outer.map(xz).concat([[0, -D / 2 - t, 0], [0, D / 2 + t, 0]])),
        bboxTol: 1e-9,
      });
      checkEnds(f, { skip: c.skip });
      checkProbes(f, { wall: c.wall.map(xz), cavity: c.cavity.map(xz) });
    }
  }
});

test('elbow_sq_throat_heel: impossible heels are refused', () => {
  const base = { type: 'elbow_sq_throat_heel', T, D: 10, legA: 6, legB: 6 };
  assert.throws(() => buildFitting({ ...base, W1: 16, W2: 10, angle: 22.5 }), /heel corner/);
  assert.throws(() => buildFitting({ ...base, W1: 10, W2: 16, angle: 30 }), /heel of leg B/);
});

// ------------------------------------------------------------------ transition and boot
test('transition_rect 20x12 -> 14x8, L 12, offset (3, -2) and concentric: prismatoid volume, bbox, ends', () => {
  const W = 20, D = 12, W2 = 14, D2 = 8, L = 12;
  for (const [ox, oy] of [[3, -2], [0, 0]]) {
    const f = make({ type: 'transition_rect', W, D, W2, D2, L, ox, oy });
    const vol = rectPrismatoid(L, W + 2 * T, D + 2 * T, W2 + 2 * T, D2 + 2 * T) - rectPrismatoid(L, W, D, W2, D2);
    checkBody(f, {
      vol,
      bbox: {
        min: [Math.min(-W / 2 - T, ox - W2 / 2 - T), Math.min(-D / 2 - T, oy - D2 / 2 - T), 0],
        max: [Math.max(W / 2 + T, ox + W2 / 2 + T), Math.max(D / 2 + T, oy + D2 / 2 + T), L],
      },
    });
    endIs(f.ends[0], { id: 'a', shape: 'rect', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], w: W, d: D });
    endIs(f.ends[1], { id: 'b', shape: 'rect', o: [ox, oy, L], n: [0, 0, 1], x: [1, 0, 0], w: W2, d: D2 });
    checkEnds(f);
    const t = 0.5, cx = ox * t, cy = oy * t, hw = (W + (W2 - W) * t) / 2, hd = (D + (D2 - D) * t) / 2;
    checkProbes(f, {
      cavity: [[cx, cy, L * t], [cx + hw - 0.05, cy + hd - 0.05, L * t]],
      wall: [[cx + hw + T / 2, cy, L * t], [cx - hw - T / 2, cy, L * t], [cx, cy + hd + T / 2, L * t], [cx, cy - hd - T / 2, L * t]],
    });
  }
  // an expanding transition works as well
  checkBody(make({ type: 'transition_rect', W: 14, D: 8, W2: 20, D2: 12, L: 12, ox: 3, oy: -2 }), {
    vol: rectPrismatoid(12, 14 + 2 * T, 8 + 2 * T, 20 + 2 * T, 12 + 2 * T) - rectPrismatoid(12, 14, 8, 20, 12),
  });
});

test('boot_rect: flat back, straight collar of length str, taper over the rest', () => {
  for (const [W, D, W2, D2, L, str] of [[6, 13, 6, 8, 12, 6], [13, 6, 8, 6, 12, 6], [13, 6, 8, 6, 12, 0], [20, 10, 14, 6, 10, 3]]) {
    const f = make({ type: 'boot_rect', W, D, W2, D2, L, str });
    const Lt = L - str;
    const taper = (g) => rectPrismatoid(Lt, W + 2 * g, D + 2 * g, W2 + 2 * g, D2 + 2 * g);
    const vol = taper(T) + (W2 + 2 * T) * (D2 + 2 * T) * str - taper(0) - W2 * D2 * str;
    const cyB = -D / 2 + D2 / 2;
    checkBody(f, {
      vol,
      bbox: {
        min: [-Math.max(W, W2) / 2 - T, -D / 2 - T, 0],
        max: [Math.max(W, W2) / 2 + T, Math.max(D / 2, cyB + D2 / 2) + T, L],
      },
    });
    endIs(f.ends[0], { id: 'a', shape: 'rect', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], w: W, d: D });
    endIs(f.ends[1], { id: 'b', shape: 'rect', o: [0, cyB, L], n: [0, 0, 1], x: [1, 0, 0], w: W2, d: D2 });
    checkEnds(f);
    // the back stays flat on y = -D/2 the whole way
    for (const z of [0.5, L / 2, L - 0.5]) {
      checkProbes(f, { cavity: [[0, -D / 2 + 0.01, z]], wall: [[0, -D / 2 - T / 2, z]] });
    }
    // the straight collar is a prism: the B-size section holds for the last str inches
    if (str > 0) checkProbes(f, { wall: [[W2 / 2 + T / 2, cyB, L - str / 2]], cavity: [[W2 / 2 - 0.05, cyB, L - str / 2]] });
  }
});

// ------------------------------------------------------------------ square to round
test('sq2rHull: the closed hull of a rectangle and a circle has volume L (W D + (W + D) r + PI r^2) / 3', () => {
  for (const [W, D, dia, L, ox, oy] of [[20, 12, 10, 12, 0, 0], [20, 12, 10, 12, 2, 1], [10, 10, 16, 8, 0, 0], [24, 8, 8, 12, -3, 2]]) {
    const hull = sq2rHull(W, D, dia, L, ox, oy);
    assert.equal(explodeSolids(hull).length, 1);
    assert.ok(isValid(hull));
    relNear(exactVolume(hull), hullVol(W, D, dia, L), 1e-7, `hull ${W}x${D}->${dia}`);
    relNear(volumeOf(hull), hullVol(W, D, dia, L), 1e-4);
    assert.equal(hull.faces.length, 10); // rectangle, disc, 4 triangles, 4 corner cones
  }
});

test('square_to_round 20x12 -> 10, L 12, concentric and offset (2, 1): outer hull minus inner hull', () => {
  const W = 20, D = 12, dia = 10, L = 12;
  for (const [ox, oy] of [[0, 0], [2, 1]]) {
    const f = make({ type: 'square_to_round', W, D, dia, L, ox, oy });
    const r = dia / 2;
    checkBody(f, {
      vol: hullVol(W + 2 * T, D + 2 * T, dia + 2 * T, L) - hullVol(W, D, dia, L),
      bbox: {
        min: [Math.min(-W / 2 - T, ox - r - T), Math.min(-D / 2 - T, oy - r - T), 0],
        max: [Math.max(W / 2 + T, ox + r + T), Math.max(D / 2 + T, oy + r + T), L],
      },
    });
    endIs(f.ends[0], { id: 'a', shape: 'rect', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], w: W, d: D });
    endIs(f.ends[1], { id: 'b', shape: 'round', o: [ox, oy, L], n: [0, 0, 1], x: [1, 0, 0], dia });
    checkEnds(f);
    // flat triangular faces: the south and east walls at mid height
    const t = 0.5, yIn = -D / 2 + (oy - r + D / 2) * t, xIn = W / 2 + (ox + r - W / 2) * t;
    checkProbes(f, {
      cavity: [[ox * t, oy * t, L * t], [ox * t, yIn + T / 2, L * t], [xIn - T / 2, oy * t, L * t]],
      wall: [[ox * t, yIn - T / 2, L * t], [xIn + T / 2, oy * t, L * t]],
    });
  }
  // a round bigger than the rectangle (an increaser) is the same construction
  const inc = make({ type: 'square_to_round', W: 8, D: 8, dia: 14, L: 10 });
  checkBody(inc, { vol: hullVol(8 + 2 * T, 8 + 2 * T, 14 + 2 * T, 10) - hullVol(8, 8, 14, 10) });
  checkEnds(inc);
});

// ------------------------------------------------------------------ round straight and cap
test('straight_round 12 x 48 and round_cap 12 x 4', () => {
  const dia = 12, L = 48, r = dia / 2;
  const f = make({ type: 'straight_round', dia, L });
  checkBody(f, { vol: PI * ((r + T) ** 2 - r ** 2) * L, bbox: { min: [-r - T, -r - T, 0], max: [r + T, r + T, L] } });
  endIs(f.ends[0], { id: 'a', shape: 'round', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], dia });
  endIs(f.ends[1], { id: 'b', shape: 'round', o: [0, 0, L], n: [0, 0, 1], x: [1, 0, 0], dia });
  checkEnds(f);
  checkProbes(f, { cavity: [[0, 0, L / 2], [r - 0.05, 0, 10]], wall: [[r + T / 2, 0, 10], [0, -r - T / 2, 20]] });

  const Lc = 4;
  const c = make({ type: 'round_cap', dia, L: Lc });
  checkBody(c, { vol: PI * (r + T) ** 2 * Lc - PI * r * r * (Lc - T), bbox: { min: [-r - T, -r - T, 0], max: [r + T, r + T, Lc] } });
  assert.equal(c.ends.length, 1);
  endIs(c.ends[0], { id: 'a', shape: 'round', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], dia });
  checkEnds(c);
  checkProbes(c, { cavity: [[0, 0, 2]], wall: [[0, 0, Lc - T / 2], [r + T / 2, 0, 2]] });
});

// ------------------------------------------------------------------ gored elbow
/** Bounding box of a gored elbow from the rims where each miter plane cuts each gore (sampled ellipses). */
function goreBBox(dia, angle, n, Rt, t) {
  const u = angle / (2 * n - 2), Rc = Rt + dia / 2, ro = dia / 2 + t, Cb = [Rc, 0, 0];
  const tdir = (a) => [Math.sin(a * DEG), 0, Math.cos(a * DEG)];
  const radial = (a) => [-Math.cos(a * DEG), 0, Math.sin(a * DEG)];
  const psi = (k) => (k === 0 ? 0 : k === n - 1 ? angle : 2 * k * u);
  const pts = [];
  const rim = (k, phi) => {
    const ps = psi(k), ax = tdir(ps), Pk = V.add(Cb, V.mul(radial(ps), Rc)), nrm = tdir(phi);
    const e1 = [Math.cos(ps * DEG), 0, -Math.sin(ps * DEG)];
    for (let i = 0; i < 1440; i++) {
      const s = 2 * PI * i / 1440;
      const w = V.add(V.mul(e1, ro * Math.cos(s)), [0, ro * Math.sin(s), 0]);
      const a = -V.dot(nrm, V.add(V.sub(Pk, Cb), w)) / V.dot(nrm, ax);
      pts.push(V.add(V.add(Pk, V.mul(ax, a)), w));
    }
  };
  for (let k = 0; k < n; k++) { if (k > 0) rim(k, (2 * k - 1) * u); if (k < n - 1) rim(k, (2 * k + 1) * u); }
  rim(0, 0); rim(n - 1, angle);
  return bboxOfPts(pts);
}

test('gore_elbow 12" 90 degrees / 5 pieces and 45 / 3 pieces: the gore law volume, seams, ends', () => {
  const dia = 12, Rt = 6;
  for (const [angle, pieces] of [[90, 5], [45, 3], [90, 2], [180, 5]]) {
    const f = make({ type: 'gore_elbow', dia, angle, pieces, throat: Rt });
    const u = angle / (2 * pieces - 2) * DEG, Rc = Rt + dia / 2, ro = dia / 2 + T, ri = dia / 2;
    // each element at radius rho from the bend axis is rho tan(u) long on an end gore and 2 rho tan(u) on a middle gore
    checkBody(f, {
      vol: Rc * Math.tan(u) * (2 * pieces - 2) * PI * (ro * ro - ri * ri),
      bbox: goreBBox(dia, angle, pieces, Rt, T),
      bboxTol: 5e-3,
    });
    // visible seams: one cylindrical skin face per gore on the outside and on the inside, plus the two end faces
    assert.equal(f.shape.faces.length, 2 * pieces + 2);
    assert.ok(f.shape.faces.length > 4, 'more faces than a single torus');
    const th = angle * DEG, Bc = [Rc - Rc * Math.cos(th), 0, Rc * Math.sin(th)];
    endIs(f.ends[0], { id: 'a', shape: 'round', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], dia });
    endIs(f.ends[1], { id: 'b', shape: 'round', o: Bc, n: [Math.sin(th), 0, Math.cos(th)], x: [Math.cos(th), 0, -Math.sin(th)], dia });
    checkEnds(f);
    // on every gore's axis: the centre line is hollow and the skin sits on the heel side, the throat side and the cheek
    const gorePsi = (k) => (k === 0 ? 0 : k === pieces - 1 ? angle : 2 * k * u / DEG);
    const probes = { cavity: [], wall: [] };
    for (let k = 0; k < pieces; k++) {
      const ps = gorePsi(k) * DEG;
      const Pk = [Rc - Rc * Math.cos(ps), 0, Rc * Math.sin(ps)];
      probes.cavity.push(Pk);
      probes.wall.push([Rc - (Rc + ro - T / 2) * Math.cos(ps), 0, (Rc + ro - T / 2) * Math.sin(ps)]); // heel side skin at this gore's axis
      probes.wall.push([Rc - (Rc - ro + T / 2) * Math.cos(ps), 0, (Rc - ro + T / 2) * Math.sin(ps)]); // throat side skin
      probes.wall.push([Pk[0], ro - T / 2, Pk[2]]);
    }
    checkProbes(f, probes);
  }
});

// ------------------------------------------------------------------ cone reducer
test('cone_reducer 14 -> 10, L 8: concentric and eccentric, frustum volume outer minus inner', () => {
  const dia = 14, dia2 = 10, L = 8;
  for (const [ox, oy] of [[0, 0], [0, -2], [1.5, -2]]) {
    const f = make({ type: 'cone_reducer', dia, dia2, L, ox, oy });
    const r0 = dia / 2, r1 = dia2 / 2;
    checkBody(f, {
      vol: frustum(L, r0 + T, r1 + T) - frustum(L, r0, r1),
      bbox: {
        min: [Math.min(-r0 - T, ox - r1 - T), Math.min(-r0 - T, oy - r1 - T), 0],
        max: [Math.max(r0 + T, ox + r1 + T), Math.max(r0 + T, oy + r1 + T), L],
      },
    });
    endIs(f.ends[0], { id: 'a', shape: 'round', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], dia });
    endIs(f.ends[1], { id: 'b', shape: 'round', o: [ox, oy, L], n: [0, 0, 1], x: [1, 0, 0], dia: dia2 });
    checkEnds(f);
    const t = 0.5, rr = r0 + (r1 - r0) * t;
    checkProbes(f, {
      cavity: [[ox * t, oy * t, L * t], [ox * t + rr - T / 2, oy * t, L * t]],
      wall: [[ox * t + rr + T / 2, oy * t, L * t], [ox * t - rr - T / 2, oy * t, L * t]],
    });
  }
  // an increaser works too
  checkBody(make({ type: 'cone_reducer', dia: 6, dia2: 20, L: 30, ox: 0, oy: 5 }), {
    vol: frustum(30, 3 + T, 10 + T) - frustum(30, 3, 10),
  });
});

// ------------------------------------------------------------------ round tee / lateral / cross
function simpson(f, a, b, n = 20000) {
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
  return s * h / 3;
}
/** Volume of the part of a branch cylinder (radius rho, axis offset `off`, `a` degrees off the main axis) inside a main of radius Rm. */
function insideMain(Rm, rho, off, a) {
  const sa = Math.sin(a * DEG);
  return simpson((s) => {
    const y = rho * Math.sin(s), w = rho * Math.cos(s); // generator at height y of the branch disc, chord half width w
    return 2 * w * Math.sqrt(Math.max(0, Rm * Rm - (off + y) ** 2)) * rho * Math.cos(s) / sa;
  }, -PI / 2, PI / 2);
}
/** Body volume of a round tee / lateral / cross: outer pieces united minus inner pieces united (branches clear of each other). */
function branchBodyVolume({ dia2, dia, L, angle, bl, offset = 0, cross = false, dia3 = dia }) {
  const wallSide = (g) => {
    const Rm = dia2 / 2 + g, brs = [[dia, offset]].concat(cross ? [[dia3, -offset]] : []);
    return PI * Rm * Rm * L + brs.reduce((acc, [d, o]) => acc + PI * (d / 2 + g) ** 2 * bl - insideMain(Rm, d / 2 + g, o, angle), 0);
  };
  return wallSide(T) - wallSide(0);
}

test('round_branch tee 8 on 14 (L 12, zb 6, bl 9): one solid, three ends, hollow branch open into the main', () => {
  const f = make({ type: 'round_branch', dia2: 14, dia: 8, L: 12, zb: 6, angle: 90, bl: 9 });
  checkBody(f, { vol: branchBodyVolume({ dia2: 14, dia: 8, L: 12, angle: 90, bl: 9 }), plain: 0 });
  assert.equal(f.ends.length, 3);
  assert.deepEqual(f.ends.map((e) => e.id), ['a', 'b', 'c']);
  endIs(f.ends[0], { id: 'a', shape: 'round', o: [0, 0, 0], n: [0, 0, -1], x: [1, 0, 0], dia: 14 });
  endIs(f.ends[1], { id: 'b', shape: 'round', o: [0, 0, 12], n: [0, 0, 1], x: [1, 0, 0], dia: 14 });
  endIs(f.ends[2], { id: 'c', shape: 'round', o: [9, 0, 6], n: [1, 0, 0], x: [0, 1, 0], dia: 8 });
  checkEnds(f);
  const Rm = 7 + T;
  checkProbes(f, {
    cavity: [
      // the branch axis at t = bl - 1, the main bore, the opening, near the branch wall
      [8, 0, 6], [0, 0, 6], [3, 0, 6], [5.5, 0, 6 + 3.9],
      [Rm - T / 2, 0, 6], [Rm + T / 2, 0, 6], // where the main wall would be: it is cut away inside the branch
      [0, 0, 1], [0, 0, 11],
    ],
    wall: [
      [8, 4 + T / 2, 6], [8, -4 - T / 2, 6], [8, 0, 6 + 4 + T / 2], // inside the branch wall, three sides
      [0, Rm - T / 2, 6], [0, -Rm + T / 2, 6], [-Rm + T / 2, 0, 6], // the main wall away from the branch
    ],
  });
  const b = bboxOf(f.shape);
  near(b.max[0], 9, 1e-3); near(b.min[0], -Rm, 1e-3); near(b.max[1], Rm, 1e-3); near(b.min[2], 0, 1e-6); near(b.max[2], 12, 1e-6);
  // no angle given = a tee
  const plain = buildFitting({ type: 'round_branch', T, dia2: 14, dia: 8, L: 12, zb: 6, bl: 9 });
  relNear(exactVolume(plain.shape), exactVolume(f.shape), 1e-9, 'default angle');
  endIs(plain.ends[2], f.ends[2]);
});

test('round_branch lateral 45 degrees, offset tee, equal-size tee and a tangent offset all keep an exact volume', () => {
  const cases = [
    { dia2: 14, dia: 8, L: 24, zb: 8, angle: 45, bl: 16 },
    { dia2: 14, dia: 8, L: 30, zb: 12, angle: 60, bl: 14, offset: -1.5 },
    { dia2: 12, dia: 8, L: 24, zb: 12, angle: 90, bl: 10, offset: 1.5 },
    { dia2: 14, dia: 14, L: 30, zb: 15, angle: 90, bl: 12 }, // same size as the main
    { dia2: 14, dia: 8, L: 40, zb: 20, angle: 90, bl: 30, offset: 3 }, // branch tangent to the main wall
    { dia2: 14, dia: 14, L: 60, zb: 30, angle: 30, bl: 40 },
  ];
  for (const c of cases) {
    const f = make({ type: 'round_branch', ...c });
    checkBody(f, { vol: branchBodyVolume(c), plain: 0 });
    const b = c.angle * DEG, dir = [Math.sin(b), 0, Math.cos(b)];
    endIs(f.ends[2], {
      id: 'c', shape: 'round', o: V.add([0, c.offset || 0, c.zb], V.mul(dir, c.bl)), n: dir, x: [0, 1, 0], dia: c.dia,
    });
    checkEnds(f);
    // the branch axis a little before its end is hollow, the branch skin there is wall
    const p = V.add([0, c.offset || 0, c.zb], V.mul(dir, c.bl - 1));
    const perp = [Math.cos(b), 0, -Math.sin(b)];
    checkProbes(f, { cavity: [p], wall: [V.add(p, V.mul(perp, c.dia / 2 + T / 2)), V.add(p, [0, -(c.dia / 2 + T / 2), 0])] });
  }
});

test('round_branch cross: 90 degrees (two collinear branches) and a 45 degree cross with a smaller second branch', () => {
  const sq = { dia2: 14, dia: 8, L: 12, zb: 6, angle: 90, bl: 9, cross: true };
  const f = make({ type: 'round_branch', ...sq });
  checkBody(f, { vol: branchBodyVolume(sq), plain: 0 });
  assert.deepEqual(f.ends.map((e) => e.id), ['a', 'b', 'c', 'd']);
  endIs(f.ends[2], { id: 'c', shape: 'round', o: [9, 0, 6], n: [1, 0, 0], x: [0, 1, 0], dia: 8 });
  endIs(f.ends[3], { id: 'd', shape: 'round', o: [-9, 0, 6], n: [-1, 0, 0], x: [0, 1, 0], dia: 8 });
  checkEnds(f);
  checkProbes(f, { cavity: [[0, 0, 6], [8, 0, 6], [-8, 0, 6]], wall: [[-8, 4 + T / 2, 6], [8, 0, 6 - 4 - T / 2]] });
  const b = bboxOf(f.shape);
  near(b.max[0], 9, 1e-3); near(b.min[0], -9, 1e-3);

  const lat = { dia2: 14, dia: 8, L: 40, zb: 18, angle: 45, bl: 16, cross: true, dia3: 6, offset: 0.5 };
  const g = make({ type: 'round_branch', ...lat });
  assert.equal(g.warnings.length, 0);
  checkBody(g, { vol: branchBodyVolume(lat), plain: 0 });
  const dirD = [-Math.sin(45 * DEG), 0, Math.cos(45 * DEG)];
  endIs(g.ends[3], { id: 'd', shape: 'round', o: V.add([0, -0.5, 18], V.mul(dirD, 16)), n: dirD, x: [0, 1, 0], dia: 6 });
  checkEnds(g);
});

// ------------------------------------------------------------------ rectangular tee / cross
test('tee_rect 20x12x24 with a 10 wide x 8 high branch: volume, ends, hollow branch', () => {
  const W = 20, D = 12, L = 24, bw = 10, bh = 8, bl = 8, zb = 12;
  const f = make({ type: 'tee_rect', W, D, L, bw, bh, bl, zb });
  const outer = (W + 2 * T) * (D + 2 * T) * L + (bw + 2 * T) * (bh + 2 * T) * (bl - T);
  checkBody(f, {
    vol: outer - W * D * L - bw * bh * bl,
    bbox: { min: [-W / 2 - T, -D / 2 - T, 0], max: [W / 2 + bl, D / 2 + T, L] },
  });
  assert.deepEqual(f.ends.map((e) => e.id), ['a', 'b', 'c']);
  endIs(f.ends[2], { id: 'c', shape: 'rect', o: [W / 2 + bl, 0, zb], n: [1, 0, 0], x: [0, 0, 1], w: bw, d: bh });
  checkEnds(f);
  checkProbes(f, {
    cavity: [[0, 0, zb], [W / 2 + 2, 0, zb], [W / 2 + 6, bh / 2 - 0.05, zb + bw / 2 - 0.05], [W / 2 + T / 2, 0, zb]],
    wall: [
      [W / 2 + 4, bh / 2 + T / 2, zb], [W / 2 + 4, 0, zb + bw / 2 + T / 2], [W / 2 + 4, 0, zb - bw / 2 - T / 2], [W / 2 + T / 2, 0, 2],
    ],
  });
});

test('tee_rect bullhead (branch as high as the trunk) and cross_rect: flush top and bottom, two opposite branches', () => {
  const W = 20, D = 12, L = 24, bw = 10, bl = 8, zb = 12;
  const bull = make({ type: 'tee_rect', W, D, L, bw, bh: D, bl, zb });
  checkBody(bull, {
    vol: (W + 2 * T) * (D + 2 * T) * L + (bw + 2 * T) * (D + 2 * T) * (bl - T) - W * D * L - bw * D * bl,
    bbox: { min: [-W / 2 - T, -D / 2 - T, 0], max: [W / 2 + bl, D / 2 + T, L] },
  });
  endIs(bull.ends[2], { id: 'c', shape: 'rect', o: [W / 2 + bl, 0, zb], n: [1, 0, 0], x: [0, 0, 1], w: bw, d: D });
  checkEnds(bull);
  checkProbes(bull, { wall: [[W / 2 + 4, D / 2 + T / 2, zb], [W / 2 + 4, -D / 2 - T / 2, zb]], cavity: [[W / 2 + 4, D / 2 - 0.05, zb]] });

  for (const bh of [8, D]) {
    const cr = make({ type: 'cross_rect', W, D, L, bw, bh, bl, zb });
    checkBody(cr, {
      vol: (W + 2 * T) * (D + 2 * T) * L + 2 * (bw + 2 * T) * (bh + 2 * T) * (bl - T) - W * D * L - 2 * bw * bh * bl,
      bbox: { min: [-W / 2 - bl, -D / 2 - T, 0], max: [W / 2 + bl, D / 2 + T, L] },
    });
    assert.deepEqual(cr.ends.map((e) => e.id), ['a', 'b', 'c', 'd']);
    endIs(cr.ends[2], { id: 'c', shape: 'rect', o: [W / 2 + bl, 0, zb], n: [1, 0, 0], x: [0, 0, 1], w: bw, d: bh });
    endIs(cr.ends[3], { id: 'd', shape: 'rect', o: [-W / 2 - bl, 0, zb], n: [-1, 0, 0], x: [0, 0, 1], w: bw, d: bh });
    checkEnds(cr);
    checkProbes(cr, { cavity: [[-W / 2 - 3, 0, zb], [W / 2 + 3, 0, zb]], wall: [[-W / 2 - 3, 0, zb + bw / 2 + T / 2]] });
  }
});

// ------------------------------------------------------------------ everything builds (smoke over typical shop sizes)
test('every fitting type builds from typical shop sizes as one valid solid with ends in the cavity', () => {
  const specs = [
    { type: 'straight_rect', W: 20, D: 12, L: 48 }, { type: 'end_cap', W: 20, D: 12, L: 4 }, { type: 'rect_tap', W: 10, D: 6, L: 2 },
    { type: 'radius_elbow', W: 12, D: 8, throat: 4, angle: 90, leg: 0 },
    { type: 'radius_elbow', W: 12, D: 8, throat: 4, angle: 45, leg: 0 },
    { type: 'radius_elbow', W: 12, D: 8, throat: 0, angle: 90, leg: 2 },
    { type: 'radius_elbow', W: 12, D: 8, throat: 0, angle: 90, leg: 0 },
    { type: 'elbow_sq_throat_heel', W1: 16, D: 10, W2: 16, legA: 6, legB: 6, angle: 90 },
    { type: 'elbow_sq_throat_heel', W1: 16, D: 10, W2: 16, legA: 6, legB: 6, angle: 45 },
    { type: 'transition_rect', W: 20, D: 12, W2: 14, D2: 8, L: 12, ox: 3, oy: -2 },
    { type: 'boot_rect', W: 6, D: 13, W2: 6, D2: 8, L: 12, str: 6 }, { type: 'boot_rect', W: 13, D: 6, W2: 8, D2: 6, L: 12, str: 0 },
    { type: 'square_to_round', W: 20, D: 12, dia: 10, L: 12 }, { type: 'square_to_round', W: 20, D: 12, dia: 10, L: 12, ox: 2, oy: 1 },
    { type: 'straight_round', dia: 12, L: 48 }, { type: 'round_cap', dia: 12, L: 4 },
    { type: 'gore_elbow', dia: 12, angle: 90, pieces: 5, throat: 6 }, { type: 'gore_elbow', dia: 12, angle: 45, pieces: 3, throat: 6 },
    { type: 'cone_reducer', dia: 14, dia2: 10, L: 8 }, { type: 'cone_reducer', dia: 14, dia2: 10, L: 8, ox: 0, oy: -2 },
    { type: 'round_branch', dia2: 14, dia: 8, L: 12, zb: 6, angle: 90, bl: 9 },
    { type: 'round_branch', dia2: 14, dia: 8, L: 24, zb: 8, angle: 45, bl: 16 },
    { type: 'round_branch', dia2: 14, dia: 8, L: 12, zb: 6, angle: 90, bl: 9, cross: true },
    { type: 'tee_rect', W: 20, D: 12, L: 24, bw: 10, bh: 8, bl: 8, zb: 12 },
    { type: 'tee_rect', W: 20, D: 12, L: 24, bw: 10, bh: 12, bl: 8, zb: 12 },
    { type: 'cross_rect', W: 20, D: 12, L: 24, bw: 10, bh: 8, bl: 8, zb: 12 },
  ];
  const seen = new Set();
  for (const s of specs) {
    for (const gauge of [0.0188, 0.0276, 0.0575, 0.1345]) {
      const f = buildFitting({ ...s, T: gauge });
      seen.add(s.type);
      assert.ok(f.shape instanceof R.Solid, `${s.type} T=${gauge}: a bare solid`);
      assert.equal(explodeSolids(f.shape).length, 1, `${s.type} T=${gauge}`);
      assert.deepEqual(f.warnings, [], `${s.type} T=${gauge}: typical shop sizes carry no warnings`);
      assert.ok(isValid(f.shape), `${s.type} T=${gauge}: valid`);
      assert.ok(volumeOf(f.shape) > 0);
      assert.ok(f.ends.length >= 1 && new Set(f.ends.map((e) => e.id)).size === f.ends.length);
      for (const e of f.ends) {
        assert.ok(!inMaterial(f.shape, V.add(e.o, V.mul(e.n, 0.5))), `${s.type} ${e.id} outside`);
        assert.ok(!inMaterial(f.shape, V.sub(e.o, V.mul(e.n, 0.5))), `${s.type} ${e.id} cavity`);
      }
    }
  }
  assert.deepEqual([...seen].sort(), FITTING_TYPES.filter((t) => t !== 'cross_rect' || seen.has(t)).sort());
});

// ------------------------------------------------------------------ invalid input
test('invalid input throws a clear message', () => {
  const ok = { type: 'straight_rect', T, W: 20, D: 12, L: 48 };
  const bad = (spec, re) => assert.throws(() => buildFitting(spec), re, JSON.stringify(spec));
  bad(null, /spec is missing/);
  bad({ ...ok, type: 'nonsense' }, /unknown type/);
  bad({ ...ok, T: 0 }, /sheet thickness must be more than 0/);
  bad({ ...ok, T: -0.0276 }, /sheet thickness/);
  bad({ ...ok, T: undefined }, /sheet thickness is missing/);
  bad({ ...ok, T: NaN }, /must be a number/);
  bad({ ...ok, W: 0 }, /width must be more than 0/);
  bad({ ...ok, D: -3 }, /depth must be more than 0/);
  bad({ ...ok, L: '48' }, /length must be a number/);
  bad({ ...ok, L: Infinity }, /length must be a number/);
  bad({ type: 'end_cap', T, W: 20, D: 12, L: T }, /length/);
  // elbows
  const el = { type: 'radius_elbow', T, W: 12, D: 8, throat: 4, angle: 90, leg: 0 };
  bad({ ...el, angle: 0 }, /turn angle/); bad({ ...el, angle: 181 }, /turn angle/);
  bad({ ...el, throat: -1 }, /throat radius can't be negative/); bad({ ...el, throat: undefined }, /throat radius is missing/);
  bad({ ...el, leg: -2 }, /leg/);
  const sq = { type: 'elbow_sq_throat_heel', T, W1: 16, D: 10, W2: 16, legA: 6, legB: 6, angle: 90 };
  bad({ ...sq, angle: 10 }, /15 to 90/); bad({ ...sq, angle: 95 }, /15 to 90/); bad({ ...sq, legA: -1 }, /leg A/);
  const go = { type: 'gore_elbow', T, dia: 12, angle: 90, pieces: 5, throat: 6 };
  bad({ ...go, pieces: 1 }, /at least 2 pieces/); bad({ ...go, pieces: 2.5 }, /at least 2 pieces/);
  bad({ ...go, throat: 0 }, /throat radius/);
  bad({ ...go, angle: 200 }, /turn angle/); bad({ ...go, angle: 170, pieces: 2 }, /use more pieces/);
  // tapers
  bad({ type: 'boot_rect', T, W: 13, D: 6, W2: 8, D2: 6, L: 12, str: 12 }, /collar/);
  bad({ type: 'transition_rect', T, W: 20, D: 12, W2: 2, D2: 8, L: 0.1 }, /too steep/);
  bad({ type: 'cone_reducer', T, dia: 20, dia2: 2, L: 0.1 }, /too steep/);
  bad({ type: 'square_to_round', T, W: 20, D: 12, dia: 0, L: 12 }, /round diameter/);
  // branches
  const br = { type: 'round_branch', T, dia2: 14, dia: 8, L: 12, zb: 6, angle: 90, bl: 9 };
  bad({ ...br, dia: 16 }, /bigger than the 14 main/); bad({ ...br, angle: 0 }, /branch angle/); bad({ ...br, angle: 100 }, /branch angle/);
  bad({ ...br, bl: 5 }, /too short/); bad({ ...br, zb: 1 }, /run off the end/); bad({ ...br, zb: 11.5 }, /run off the end/);
  bad({ ...br, offset: 4 }, /off the side/); bad({ ...br, cross: true, dia3: 14 }, /second branch/);
  bad({ ...br, dia2: undefined }, /main diameter/);
  const te = { type: 'tee_rect', T, W: 20, D: 12, L: 24, bw: 10, bh: 8, bl: 8, zb: 12 };
  bad({ ...te, bh: 13 }, /branch height/); bad({ ...te, zb: 4 }, /trunk length/); bad({ ...te, zb: 21 }, /trunk length/);
  bad({ ...te, zb: 5 + T / 2 }, /branch wall runs off/); bad({ ...te, bl: 0 }, /branch length/); bad({ ...te, bw: 0 }, /branch width/);
  bad({ ...te, type: 'cross_rect', bh: 20 }, /branch height/);
});

test('warnings: plate-thick sheet, same-size reducer', () => {
  const heavy = buildFitting({ type: 'straight_rect', T: 0.375, W: 10, D: 6, L: 12 });
  assert.equal(heavy.warnings.length, 1);
  assert.match(heavy.warnings[0], /plate/);
  const same = buildFitting({ type: 'cone_reducer', T, dia: 10, dia2: 10, L: 8 });
  assert.match(same.warnings[0], /same/);
  checkBody(same, { vol: PI * 8 * ((5 + T) ** 2 - 25) });
});
