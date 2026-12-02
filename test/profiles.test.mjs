// Tests for src/sketch/profiles.js (sketch region / profile detection) and src/core/math2d.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findRegions,
  pointInRegion,
  findRegionAt,
  loopArea,
  loopToPolyline,
  regionTriangles,
  segStart,
  segEnd,
} from '../src/sketch/profiles.js';
import * as M from '../src/core/math2d.js';

const PI = Math.PI;

// ---------------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------------

const L = (id, a, b) => ({ id, type: 'line', a, b });
const C = (id, c, r) => ({ id, type: 'circle', c, r });
const A = (id, c, r, a0, a1) => ({ id, type: 'arc', c, r, a0, a1 });
const P = (id, pts, closed = true) => ({ id, type: 'polyline', pts, closed });

/** Four lines of an axis aligned rectangle, ids `${id}a..d`, drawn CCW from the lower left. */
const rect = (id, x0, y0, x1, y1) => [
  L(`${id}a`, [x0, y0], [x1, y0]),
  L(`${id}b`, [x1, y0], [x1, y1]),
  L(`${id}c`, [x1, y1], [x0, y1]),
  L(`${id}d`, [x0, y1], [x0, y0]),
];

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b}, got ${a} (tol ${tol})`);
const nearPt = (p, q, tol, msg) => {
  near(p[0], q[0], tol, `${msg ?? ''} x`);
  near(p[1], q[1], tol, `${msg ?? ''} y`);
};
const areas = (regions) => regions.map((r) => r.area);

/** Sum of the areas of the triangles in a flat list. */
function triArea(t) {
  let s = 0;
  for (let i = 0; i < t.length; i += 6) s += ((t[i + 2] - t[i]) * (t[i + 5] - t[i + 1]) - (t[i + 4] - t[i]) * (t[i + 3] - t[i + 1])) / 2;
  return s;
}

/** Every triangle must wind counter-clockwise (positive area). */
function allTrianglesCCW(t) {
  for (let i = 0; i < t.length; i += 6) {
    const a2 = (t[i + 2] - t[i]) * (t[i + 5] - t[i + 1]) - (t[i + 4] - t[i]) * (t[i + 3] - t[i + 1]);
    if (!(a2 > 0)) return false;
  }
  return true;
}

/** Consecutive segments of a loop must connect, including the closing one. */
function assertConnected(loop, tol = 1e-9) {
  assert.ok(loop.length >= 2, 'loop has at least two segments');
  for (let i = 0; i < loop.length; i++) {
    nearPt(segEnd(loop[i]), segStart(loop[(i + 1) % loop.length]), tol, `segment ${i} -> ${(i + 1) % loop.length}`);
  }
}

/** Structural invariants every returned region must satisfy. */
function assertRegionValid(r, tol = 1e-9) {
  assertConnected(r.outer, tol);
  near(loopArea(r.outer), loopArea(r.outer), 0);
  assert.ok(loopArea(r.outer) > 0, 'outer loop runs CCW');
  let net = loopArea(r.outer);
  for (const h of r.holes) {
    assertConnected(h, tol);
    assert.ok(loopArea(h) < 0, 'hole loops run CW');
    net += loopArea(h);
  }
  near(r.area, net, 1e-9, 'area = outer + holes');
  assert.ok(r.area > 0);
  assert.ok(pointInRegion(r, r.sample), `sample ${r.sample} is inside its region`);
  assert.ok(r.sample[0] > r.bbox.min[0] && r.sample[0] < r.bbox.max[0], 'sample inside bbox x');
  assert.ok(r.sample[1] > r.bbox.min[1] && r.sample[1] < r.bbox.max[1], 'sample inside bbox y');
  assert.equal(typeof r.key, 'string');
  assert.ok(r.key.length > 0);
}

/** Runs findRegions and validates every region; returns them. */
function regionsOf(curves, opts) {
  const regs = findRegions(curves, opts);
  for (let i = 0; i < regs.length; i++) {
    assertRegionValid(regs[i]);
    if (i) assert.ok(regs[i - 1].area >= regs[i].area - 1e-12, 'sorted by descending area');
  }
  const keys = new Set(regs.map((r) => r.key));
  assert.equal(keys.size, regs.length, 'region keys are unique');
  return regs;
}

// ---------------------------------------------------------------------------------
// basic shapes
// ---------------------------------------------------------------------------------

test('empty and degenerate input yields no regions', () => {
  assert.deepEqual(findRegions([]), []);
  assert.deepEqual(findRegions([L('z', [1, 1], [1, 1])]), []);
  assert.deepEqual(findRegions([L('a', [0, 0], [1, 0]), L('b', [1, 0], [2, 1])]), []);
  assert.deepEqual(findRegions([C('c', [0, 0], 0)]), []);
});

test('rectangle 6x4 is one region of area 24', () => {
  const regs = regionsOf(rect('r', 0, 0, 6, 4));
  assert.equal(regs.length, 1);
  near(regs[0].area, 24, 1e-6);
  assert.equal(regs[0].holes.length, 0);
  assert.equal(regs[0].outer.length, 4);
  assert.deepEqual(regs[0].bbox, { min: [0, 0], max: [6, 4] });
  near(regs[0].sample[0], 3, 1e-9);
  near(regs[0].sample[1], 2, 1e-9);
  assert.ok(regs[0].outer.every((s) => s.type === 'line'));
});

test('clockwise drawn rectangle still yields a CCW outer loop', () => {
  const cw = [L('a', [0, 0], [0, 4]), L('b', [0, 4], [6, 4]), L('c', [6, 4], [6, 0]), L('d', [6, 0], [0, 0])];
  const regs = regionsOf(cw);
  assert.equal(regs.length, 1);
  near(regs[0].area, 24, 1e-6);
});

test('rectangle with an inner circle: disk and rectangle-with-hole', () => {
  const regs = regionsOf([...rect('r', 0, 0, 6, 4), C('c', [3, 2], 1)]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 24 - PI, 1e-6);
  near(regs[1].area, PI, 1e-6);
  assert.equal(regs[0].holes.length, 1);
  assert.equal(regs[1].holes.length, 0);
  near(loopArea(regs[0].holes[0]), -PI, 1e-6); // hole runs CW
  near(loopArea(regs[1].outer), PI, 1e-6);
  assert.ok(regs[0].holes[0].every((s) => s.type === 'arc' && s.ccw === false));
  assert.ok(regs[1].outer.every((s) => s.type === 'arc' && s.ccw === true && s.src === 'c'));
  // the sample of the holed region is outside the hole, the disk's sample inside the disk
  assert.ok(Math.hypot(regs[0].sample[0] - 3, regs[0].sample[1] - 2) > 1);
  assert.ok(Math.hypot(regs[1].sample[0] - 3, regs[1].sample[1] - 2) < 1);
});

test('two overlapping rectangles make three regions', () => {
  const regs = regionsOf([...rect('p', 0, 0, 4, 3), ...rect('q', 2, 1, 6, 5)]);
  assert.equal(regs.length, 3);
  near(regs[0].area, 12, 1e-6); // q only: 16 - 4
  near(regs[1].area, 8, 1e-6); // p only: 12 - 4
  near(regs[2].area, 4, 1e-6); // overlap 2 x 2
});

test('rectangle with a full-width line across makes two regions', () => {
  const regs = regionsOf([...rect('r', 0, 0, 6, 4), L('x', [0, 1], [6, 1])]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 18, 1e-6);
  near(regs[1].area, 6, 1e-6);
});

test('a dangling line touching one edge does not split anything', () => {
  const regs = regionsOf([...rect('r', 0, 0, 6, 4), L('x', [0, 2], [3, 2])]);
  assert.equal(regs.length, 1);
  near(regs[0].area, 24, 1e-6);
  assert.ok(regs[0].outer.every((s) => s.src !== 'x'), 'dangling line is not part of the loop');
  // a free-floating line and a chain of dangling lines vanish as well
  const regs2 = regionsOf([...rect('r', 0, 0, 6, 4), L('x', [2, 2], [3, 3]), L('y', [3, 3], [4, 3]), L('z', [1, 1], [0, 0.5])]);
  assert.equal(regs2.length, 1);
  near(regs2[0].area, 24, 1e-6);
});

test('slot made of two lines and two semicircle arcs', () => {
  const slot = [L('l1', [0, 0], [4, 0]), A('a1', [4, 1], 1, -PI / 2, PI / 2), L('l2', [4, 2], [0, 2]), A('a2', [0, 1], 1, PI / 2, (3 * PI) / 2)];
  const regs = regionsOf(slot);
  assert.equal(regs.length, 1);
  near(regs[0].area, 8 + PI, 1e-9);
  assert.equal(regs[0].outer.filter((s) => s.type === 'arc').length, 2);
  assert.deepEqual(regs[0].bbox, { min: [-1, 0], max: [5, 2] });
});

test('circle crossing a rectangle edge makes three regions', () => {
  const regs = regionsOf([...rect('r', 0, 0, 6, 4), C('c', [6, 2], 1)]);
  assert.equal(regs.length, 3);
  near(regs[0].area, 24 - PI / 2, 1e-6);
  near(regs[1].area, PI / 2, 1e-6);
  near(regs[2].area, PI / 2, 1e-6);
  // the three keys differ even though two regions use the same curves
  assert.equal(new Set(regs.map((r) => r.key)).size, 3);
});

test('two separate rectangles make two regions', () => {
  const regs = regionsOf([...rect('p', 0, 0, 2, 2), ...rect('q', 5, 5, 8, 7)]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 6, 1e-6);
  near(regs[1].area, 4, 1e-6);
  assert.ok(regs.every((r) => r.holes.length === 0));
});

test('two squares sharing a side (the shared side drawn twice) make two regions', () => {
  const regs = regionsOf([...rect('p', 0, 0, 2, 2), ...rect('q', 2, 0, 4, 2)]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 4, 1e-6);
  near(regs[1].area, 4, 1e-6);
  assert.ok(regs.every((r) => r.outer.length === 4));
});

// ---------------------------------------------------------------------------------
// circles, arcs, polylines
// ---------------------------------------------------------------------------------

test('externally tangent circles make two disks', () => {
  const regs = regionsOf([C('a', [0, 0], 1), C('b', [2, 0], 1)]);
  assert.equal(regs.length, 2);
  near(regs[0].area, PI, 1e-6);
  near(regs[1].area, PI, 1e-6);
  assert.ok(regs.every((r) => r.holes.length === 0));
});

test('concentric circles make a disk and an annulus', () => {
  const regs = regionsOf([C('big', [1, 1], 2), C('small', [1, 1], 1)]);
  assert.equal(regs.length, 2);
  near(regs[0].area, PI * 3, 1e-6);
  near(regs[1].area, PI, 1e-6);
  assert.equal(regs[0].holes.length, 1);
  near(loopArea(regs[0].holes[0]), -PI, 1e-6);
  assert.equal(regs[1].holes.length, 0);
  // the annulus does not contain the inner disk's sample, and vice versa
  assert.ok(!pointInRegion(regs[0], regs[1].sample));
  assert.ok(!pointInRegion(regs[1], regs[0].sample));
});

test('D shape: half circle arc plus its chord', () => {
  const d = [A('arc', [0, 0], 2, -PI / 2, PI / 2), L('chord', [0, 2], [0, -2])];
  const regs = regionsOf(d);
  assert.equal(regs.length, 1);
  near(regs[0].area, (PI * 4) / 2, 1e-9);
  // a minor circular segment: sweep 90 degrees
  const seg = regionsOf([A('arc', [0, 0], 3, 0, PI / 2), L('chord', [0, 3], [3, 0])]);
  assert.equal(seg.length, 1);
  near(seg[0].area, (9 / 2) * (PI / 2 - 1), 1e-9);
  // a major circular segment: sweep 270 degrees
  const maj = regionsOf([A('arc', [0, 0], 1, 0, (3 * PI) / 2), L('chord', [0, -1], [1, 0])]);
  assert.equal(maj.length, 1);
  near(maj[0].area, 0.5 * ((3 * PI) / 2 - Math.sin((3 * PI) / 2)), 1e-9);
});

test('arcs that wrap through angle zero and full-turn arcs behave', () => {
  // quarter disk written with a0 > a1 (wraps through 0)
  const q = [A('arc', [0, 0], 2, (7 * PI) / 4, PI / 4), L('l1', [Math.SQRT2, Math.SQRT2], [0, 0]), L('l2', [0, 0], [Math.SQRT2, -Math.SQRT2])];
  const regs = regionsOf(q);
  assert.equal(regs.length, 1);
  near(regs[0].area, (4 * (PI / 2)) / 2, 1e-9);
  // an "arc" whose end angles are equal is a full circle
  const full = regionsOf([A('full', [0, 0], 1.5, 1, 1)]);
  assert.equal(full.length, 1);
  near(full[0].area, PI * 2.25, 1e-9);
});

test('closed polyline triangle is one region', () => {
  const regs = regionsOf([P('tri', [[0, 0], [4, 0], [0, 3]])]);
  assert.equal(regs.length, 1);
  near(regs[0].area, 6, 1e-9);
  assert.equal(regs[0].outer.length, 3);
  assert.ok(regs[0].outer.every((s) => s.src === 'tri'));
  // the same triangle as an open polyline whose last point repeats the first
  const open = regionsOf([P('tri2', [[0, 0], [4, 0], [0, 3], [0, 0]], false)]);
  assert.equal(open.length, 1);
  near(open[0].area, 6, 1e-9);
  // an open polyline that does not close encloses nothing
  assert.deepEqual(findRegions([P('o', [[0, 0], [4, 0], [4, 3]], false)]), []);
});

test('polyline sampled circle with a line through it', () => {
  const pts = [];
  for (let i = 0; i < 64; i++) pts.push([Math.cos((2 * PI * i) / 64), Math.sin((2 * PI * i) / 64)]);
  const full = (64 / 2) * Math.sin((2 * PI) / 64);
  const regs = regionsOf([P('poly', pts), L('x', [-2, 0], [2, 0])]);
  assert.equal(regs.length, 2);
  near(regs[0].area, full / 2, 1e-9);
  near(regs[1].area, full / 2, 1e-9);
});

test('T-junction: rectangle split by a vertical line and a half-line to the right edge', () => {
  const regs = regionsOf([...rect('r', 0, 0, 6, 4), L('v', [2, 0], [2, 4]), L('h', [2, 1], [6, 1])]);
  assert.equal(regs.length, 3);
  near(regs[0].area, 12, 1e-6); // right top 4 x 3
  near(regs[1].area, 8, 1e-6); // left 2 x 4
  near(regs[2].area, 4, 1e-6); // right bottom 4 x 1
  // same thing with every line stopping exactly on the others (no overshoot anywhere)
  const regs2 = regionsOf([...rect('r', 0, 0, 6, 4), L('v', [2, 0], [2, 4]), L('h', [2, 2], [6, 2])]);
  assert.deepEqual(areas(regs2).map((a) => Math.round(a * 1e6) / 1e6), [8, 8, 8]);
});

test('lines that overshoot their neighbours do not matter, interior crossings split', () => {
  const regs = regionsOf([...rect('r', 0, 0, 6, 4), L('v', [2, -1], [2, 5]), L('h', [-1, 2], [7, 2])]);
  // the overshoots dangle outside the rectangle and are pruned
  assert.equal(regs.length, 4);
  near(regs.reduce((s, r) => s + r.area, 0), 24, 1e-6);
  assert.deepEqual(areas(regs).map((a) => Math.round(a * 1e6) / 1e6), [8, 8, 4, 4]);
});

test('overlapping collinear duplicate edge lines do not break results', () => {
  // the bottom edge is drawn as two overlapping lines, the top edge twice, the whole rectangle twice
  const curves = [
    L('b1', [0, 0], [4, 0]),
    L('b2', [2, 0], [6, 0]),
    L('t1', [6, 4], [0, 4]),
    L('t2', [6, 4], [0, 4]),
    L('t3', [1, 4], [5, 4]),
    L('r', [6, 0], [6, 4]),
    L('l', [0, 4], [0, 0]),
    ...rect('dup', 0, 0, 6, 4),
  ];
  const regs = regionsOf(curves);
  assert.equal(regs.length, 1);
  near(regs[0].area, 24, 1e-6);
  // overlap end points cut the bottom and the top edge into 3 pieces each; the sides stay whole
  assert.equal(regs[0].outer.length, 3 + 1 + 3 + 1);
  assert.equal(new Set(regs[0].outer.map((s) => s.src)).size >= 4, true);
});

// ---------------------------------------------------------------------------------
// nesting, point queries
// ---------------------------------------------------------------------------------

const frame = () => [...rect('o', 0, 0, 10, 8), ...rect('i', 2, 2, 8, 6), C('tiny', [5, 4], 0.5)];

test('nested frame: rectangle, inner rectangle and a tiny circle nest correctly', () => {
  const regs = regionsOf(frame());
  assert.equal(regs.length, 3);
  near(regs[0].area, 80 - 24, 1e-6); // the frame
  near(regs[1].area, 24 - PI / 4, 1e-6); // inner rectangle minus the circle
  near(regs[2].area, PI / 4, 1e-6); // the circle
  assert.equal(regs[0].holes.length, 1);
  near(loopArea(regs[0].holes[0]), -24, 1e-6);
  assert.ok(regs[0].holes[0].every((s) => s.src.startsWith('i')));
  assert.equal(regs[1].holes.length, 1);
  near(loopArea(regs[1].holes[0]), -PI / 4, 1e-6);
  assert.ok(regs[1].holes[0].every((s) => s.src === 'tiny'));
  assert.equal(regs[2].holes.length, 0);
  assert.ok(regs[0].outer.every((s) => s.src.startsWith('o')));
  assert.ok(regs[1].outer.every((s) => s.src.startsWith('i')));
});

test('findRegionAt picks the innermost region', () => {
  const regs = regionsOf(frame());
  const at = (x, y) => findRegionAt(regs, [x, y]);
  near(at(5, 4).area, PI / 4, 1e-6); // centre of the circle
  near(at(5, 4.4).area, PI / 4, 1e-6);
  near(at(3, 3).area, 24 - PI / 4, 1e-6); // inside the inner rectangle, outside the circle
  near(at(1, 1).area, 56, 1e-6); // in the frame
  near(at(9.9, 7.9).area, 56, 1e-6);
  assert.equal(at(-1, 1), null);
  assert.equal(at(20, 20), null);
  assert.equal(findRegionAt([], [0, 0]), null);
});

test('pointInRegion excludes holes', () => {
  const regs = regionsOf([...rect('r', 0, 0, 6, 4), C('c', [3, 2], 1)]);
  const holed = regs[0];
  const disk = regs[1];
  assert.equal(pointInRegion(holed, [3, 2]), false); // centre of the hole
  assert.equal(pointInRegion(holed, [3.9, 2]), false);
  assert.equal(pointInRegion(holed, [1, 1]), true);
  assert.equal(pointInRegion(holed, [5.9, 3.9]), true);
  assert.equal(pointInRegion(holed, [6.1, 2]), false); // outside everything
  assert.equal(pointInRegion(disk, [3, 2]), true);
  assert.equal(pointInRegion(disk, [3.9, 2]), true);
  assert.equal(pointInRegion(disk, [1, 1]), false);
  // points on rows / columns of vertices and exactly on chords of the arcs
  assert.equal(pointInRegion(disk, [3, 1.5]), true);
  assert.equal(pointInRegion(disk, [2.5, 2]), true);
  assert.equal(pointInRegion(holed, [2.5, 2.5]), false); // inside the hole, on a chord of its arcs
  assert.equal(pointInRegion(holed, [2, 2.5]), true); // just outside the hole
});

test('pointInRegion is exact on the circular-segment side of a chord', () => {
  // a quarter disk: the point (0.5, 0.5) lies exactly on the chord of the arc
  const regs = regionsOf([A('arc', [0, 0], 1, 0, PI / 2), L('x', [0, 0], [1, 0]), L('y', [0, 1], [0, 0])]);
  assert.equal(regs.length, 1);
  assert.equal(pointInRegion(regs[0], [0.5, 0.5]), true);
  assert.equal(pointInRegion(regs[0], [0.7, 0.7]), true); // between chord and arc (radius 0.99)
  assert.equal(pointInRegion(regs[0], [0.75, 0.75]), false); // radius 1.06, outside the arc
  assert.equal(pointInRegion(regs[0], [0.1, 0.95]), true);
  assert.equal(pointInRegion(regs[0], [-0.1, 0.5]), false);
});

// ---------------------------------------------------------------------------------
// tangency, bridges, lenses
// ---------------------------------------------------------------------------------

test('circle touching a rectangle edge from inside: disk plus rectangle with a touching hole', () => {
  const regs = regionsOf([...rect('r', 0, 0, 6, 4), C('c', [3, 1], 1)]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 24 - PI, 1e-6);
  near(regs[1].area, PI, 1e-6);
  assert.equal(regs[0].holes.length, 1);
  near(loopArea(regs[0].holes[0]), -PI, 1e-6);
});

test('internally tangent circles: small disk and a crescent', () => {
  const regs = regionsOf([C('big', [0, 0], 2), C('small', [1, 0], 1)]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 3 * PI, 1e-6);
  near(regs[1].area, PI, 1e-6);
  assert.equal(regs[0].holes.length, 1);
});

test('a line bridging a hole to the outer boundary is not part of any loop', () => {
  const regs = regionsOf([...rect('r', 0, 0, 6, 4), C('c', [3, 2], 1), L('bridge', [3, 3], [3, 4])]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 24 - PI, 1e-6);
  near(regs[1].area, PI, 1e-6);
  assert.equal(regs[0].holes.length, 1);
  for (const r of regs) for (const s of [...r.outer, ...r.holes.flat()]) assert.notEqual(s.src, 'bridge');
});

test('two overlapping circles make a lens and two crescents', () => {
  const lens = 2 * Math.acos(0.5) - 0.5 * Math.sqrt(3);
  const regs = regionsOf([C('a', [0, 0], 1), C('b', [1, 0], 1)]);
  assert.equal(regs.length, 3);
  near(regs[0].area, PI - lens, 1e-9);
  near(regs[1].area, PI - lens, 1e-9);
  near(regs[2].area, lens, 1e-9);
});

test('a circle on a line through its centre and radial lines split into sectors', () => {
  const curves = [C('c', [0, 0], 2), L('h', [-2, 0], [2, 0]), L('v', [0, -2], [0, 2])];
  const regs = regionsOf(curves);
  assert.equal(regs.length, 4);
  for (const r of regs) near(r.area, PI, 1e-9);
  // sector keys are all different
  assert.equal(new Set(regs.map((r) => r.key)).size, 4);
});

test('duplicate identical circles collapse', () => {
  const regs = regionsOf([C('a', [0, 0], 1), C('b', [0, 0], 1), ...rect('r', -3, -3, 3, 3)]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 36 - PI, 1e-6);
  near(regs[1].area, PI, 1e-6);
});

test('an arc and a circle on the same circle share their pieces', () => {
  const regs = regionsOf([C('c', [0, 0], 2), A('a', [0, 0], 2, 0, PI), L('d', [-2, 0], [2, 0])]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 2 * PI, 1e-9);
  near(regs[1].area, 2 * PI, 1e-9);
});

// ---------------------------------------------------------------------------------
// tolerance and scale
// ---------------------------------------------------------------------------------

test('tiny gaps close, large gaps do not', () => {
  const closed = regionsOf([L('a', [0, 0], [6, 0]), L('b', [6, 0], [6, 4]), L('c', [6, 4], [0, 4]), L('d', [0, 4], [0, 1e-8])]);
  assert.equal(closed.length, 1);
  near(closed[0].area, 24, 1e-6);
  const open = findRegions([L('a', [0, 0], [6, 0]), L('b', [6, 0], [6, 4]), L('c', [6, 4], [0, 4]), L('d', [0, 4], [0, 0.01])]);
  assert.equal(open.length, 0);
  // a line whose end stops 1e-9 short of a wall still splits the rectangle (T-junction within tolerance)
  const t = regionsOf([...rect('r', 0, 0, 6, 4), L('x', [0, 2], [6 - 1e-9, 2])]);
  assert.equal(t.length, 2);
  near(t[0].area, 12, 1e-6);
});

test('sizes from 0.01 to 2000 inches work', () => {
  const small = regionsOf([...rect('r', 0, 0, 0.05, 0.03), C('c', [0.025, 0.015], 0.005)]);
  assert.equal(small.length, 2);
  near(small[0].area, 0.0015 - PI * 0.000025, 1e-12);
  near(small[1].area, PI * 0.000025, 1e-12);
  const big = regionsOf([...rect('r', 0, 0, 2000, 1000), C('c', [1000, 500], 300), L('x', [0, 500], [2000, 500])]);
  assert.equal(big.length, 4); // two half disks and two rectangle halves with a half-disk notch
  near(big.reduce((s, r) => s + r.area, 0), 2e6, 1e-3);
  const far = regionsOf([...rect('r', 1e5, 1e5, 1e5 + 6, 1e5 + 4), C('c', [1e5 + 3, 1e5 + 2], 1)]);
  assert.equal(far.length, 2);
  near(far[1].area, PI, 1e-6);
});

// ---------------------------------------------------------------------------------
// loop helpers
// ---------------------------------------------------------------------------------

const arcSeg = (c, r, a0, a1, ccw = true, src = 'a') => ({ type: 'arc', c, r, a0, a1, ccw, src });
const lineSeg = (a, b, src = 'l') => ({ type: 'line', a, b, src });

test('loopArea is signed and exact for arcs', () => {
  const circle = [arcSeg([0, 0], 2, 0, PI), arcSeg([0, 0], 2, PI, 0)];
  near(loopArea(circle), 4 * PI, 1e-12);
  const cw = [arcSeg([0, 0], 2, 0, PI, false), arcSeg([0, 0], 2, PI, 0, false)];
  near(loopArea(cw), -4 * PI, 1e-12);
  const half = [arcSeg([0, 0], 1, -PI / 2, PI / 2), lineSeg([0, 1], [0, -1])];
  near(loopArea(half), PI / 2, 1e-12);
  // far from the origin there must be no cancellation trouble
  const far = [arcSeg([1e5, -2e5], 1, 0, PI), arcSeg([1e5, -2e5], 1, PI, 0)];
  near(loopArea(far), PI, 1e-6);
  // polygon: a unit square CCW and CW
  const sq = [lineSeg([0, 0], [1, 0]), lineSeg([1, 0], [1, 1]), lineSeg([1, 1], [0, 1]), lineSeg([0, 1], [0, 0])];
  near(loopArea(sq), 1, 1e-15);
  near(loopArea(sq.map((s) => lineSeg(s.b, s.a)).reverse()), -1, 1e-15);
  assert.equal(loopArea([]), 0);
});

test('loopToPolyline subdivides arcs and returns an open ring', () => {
  const circle = [arcSeg([1, 1], 3, 0, PI), arcSeg([1, 1], 3, PI, 0)];
  const pts = loopToPolyline(circle);
  assert.equal(pts.length, 72); // 36 points per half at 5 degrees
  for (const p of pts) near(Math.hypot(p[0] - 1, p[1] - 1), 3, 1e-12);
  assert.notDeepEqual(pts[0], pts[pts.length - 1]);
  const fine = loopToPolyline(circle, PI / 180);
  assert.equal(fine.length, 360);
  // lines come through unchanged
  const tri = [lineSeg([0, 0], [4, 0]), lineSeg([4, 0], [0, 3]), lineSeg([0, 3], [0, 0])];
  assert.deepEqual(loopToPolyline(tri), [[0, 0], [4, 0], [0, 3]]);
  // a clockwise arc goes clockwise
  const cwPts = loopToPolyline([arcSeg([0, 0], 1, PI / 2, 0, false)], PI / 4);
  assert.equal(cwPts.length, 2);
  nearPt(cwPts[0], [0, 1], 1e-12);
  nearPt(cwPts[1], [Math.SQRT1_2, Math.SQRT1_2], 1e-12);
});

// ---------------------------------------------------------------------------------
// triangulation
// ---------------------------------------------------------------------------------

/** Triangles must be CCW, tile the region (exact area, spec asks 1e-6 / 1e-3) and stay inside it. */
function checkTriangles(regs, polygonOnly) {
  for (const r of regs) {
    const t = regionTriangles(r);
    assert.equal(t.length % 6, 0);
    assert.ok(allTrianglesCCW(t), 'all triangles are counter-clockwise');
    near(triArea(t), r.area, polygonOnly ? 1e-6 : 1e-3, 'triangle area vs region area');
    near(triArea(t), r.area, 1e-7 * Math.max(1, r.area), 'arcs are area-exact too');
    // every triangle centroid lies in the region (no triangle bridges a hole or leaves the outline)
    for (let i = 0; i < t.length; i += 6) {
      const c = [(t[i] + t[i + 2] + t[i + 4]) / 3, (t[i + 1] + t[i + 3] + t[i + 5]) / 3];
      assert.ok(pointInRegion(r, c), `triangle ${i / 6} centroid ${c} inside the region`);
    }
  }
}

test('regionTriangles: polygons tile to the exact area (1e-6)', () => {
  checkTriangles(regionsOf(rect('r', 0, 0, 6, 4)), true);
  assert.equal(regionTriangles(regionsOf(rect('r', 0, 0, 6, 4))[0]).length, 12); // two triangles
  checkTriangles(regionsOf([...rect('p', 0, 0, 4, 3), ...rect('q', 2, 1, 6, 5)]), true);
  checkTriangles(regionsOf(frame().filter((c) => c.type === 'line')), true);
  // a plate with three square holes in a row (bridging order)
  const plate = [...rect('o', 0, 0, 20, 8), ...rect('h1', 2, 2, 5, 6), ...rect('h2', 8, 3, 11, 5), ...rect('h3', 14, 1, 18, 7)];
  const regs = regionsOf(plate);
  assert.equal(regs.length, 4);
  near(regs[0].area, 160 - 12 - 6 - 24, 1e-9);
  assert.equal(regs[0].holes.length, 3);
  checkTriangles(regs, true);
  // 4 outer + 12 hole vertices + 6 bridge duplicates -> at most 22 - 2 triangles
  const n = regionTriangles(regs[0]).length / 6;
  assert.ok(n <= 20 && n >= 10, `triangle count ${n}`);
});

test('regionTriangles: concave polygons, vertex-hit bridge rays and spiky shapes', () => {
  // L shaped plate with a diamond hole whose right-most vertex shares its height with an L corner
  const l = P('L', [[0, 0], [10, 0], [10, 4], [6, 4], [6, 8], [0, 8]]);
  const diamond = P('D', [[2, 4], [3, 5], [4, 4], [3, 3]]);
  const regs = regionsOf([l, diamond]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 64 - 2, 1e-9);
  assert.equal(regs[0].holes.length, 1);
  checkTriangles(regs, true);
  // a comb (many concave notches)
  const comb = [[0, 0], [9, 0], [9, 3], [8, 3], [8, 1], [7, 1], [7, 3], [6, 3], [6, 1], [5, 1], [5, 3], [4, 3], [4, 1], [3, 1], [3, 3], [2, 3], [2, 1], [1, 1], [1, 3], [0, 3]];
  const c = regionsOf([P('comb', comb)]);
  assert.equal(c.length, 1);
  near(c[0].area, 27 - 4 * 2, 1e-9); // 9x3 minus four 1x2 notches
  checkTriangles(c, true);
  // a hole touching the outer boundary at a single point (pinched face)
  const pinch = regionsOf([...rect('r', 0, 0, 6, 4), P('h', [[2, 0], [4, 1], [3, 3]])]);
  assert.equal(pinch.length, 2);
  checkTriangles(pinch, true);
});

test('regionTriangles: regions with arcs tile to the arc area (1e-3)', () => {
  checkTriangles(regionsOf([...rect('r', 0, 0, 6, 4), C('c', [3, 2], 1)]), false);
  checkTriangles(regionsOf([C('big', [1, 1], 2), C('small', [1, 1], 1)]), false);
  checkTriangles(regionsOf([L('l1', [0, 0], [4, 0]), A('a1', [4, 1], 1, -PI / 2, PI / 2), L('l2', [4, 2], [0, 2]), A('a2', [0, 1], 1, PI / 2, (3 * PI) / 2)]), false);
  checkTriangles(regionsOf(frame()), false);
  checkTriangles(regionsOf([...rect('r', 0, 0, 12, 6), C('c1', [2, 3], 1), C('c2', [6, 3], 1.5), C('c3', [10, 3], 1)]), false);
  checkTriangles(regionsOf([...rect('r', 0, 0, 6, 4), C('c', [3, 1], 1)]), false); // tangent hole
  checkTriangles(regionsOf([C('a', [0, 0], 1), C('b', [1, 0], 1)]), false); // lens
  // big circles stay exact too (a plain inscribed polygon would lose ~0.4 here)
  const big = regionsOf([C('c', [50, -20], 40)])[0];
  near(triArea(regionTriangles(big)), PI * 1600, 1e-6);
  // coarser subdivision gives fewer triangles but the same area
  const disk = regionsOf([C('c', [0, 0], 1)])[0];
  const coarse = regionTriangles(disk, PI / 6);
  near(triArea(coarse), PI, 1e-9);
  assert.ok(coarse.length < regionTriangles(disk).length / 10);
  assert.ok(allTrianglesCCW(coarse));
});

// ---------------------------------------------------------------------------------
// keys
// ---------------------------------------------------------------------------------

test('region keys are independent of where / how big the sketch is and of curve order', () => {
  const base = [...rect('r', 0, 0, 6, 4), C('c', [6, 2], 1), L('x', [0, 1], [6, 1])];
  const keysOf = (curves) => new Map(regionsOf(curves).map((r) => [r.key, r.area]));
  const k0 = keysOf(base);
  const move = (p) => [p[0] * 2.5 + 40, p[1] * 2.5 - 17];
  const moved = base.map((cv) =>
    cv.type === 'line' ? { ...cv, a: move(cv.a), b: move(cv.b) } : { ...cv, c: move(cv.c), r: cv.r * 2.5 },
  );
  const k1 = keysOf(moved);
  assert.deepEqual([...k1.keys()].sort(), [...k0.keys()].sort());
  for (const [k, a] of k0) near(k1.get(k), a * 6.25, 1e-6 * a);
  const k2 = keysOf([...base].reverse());
  assert.deepEqual([...k2.keys()].sort(), [...k0.keys()].sort());
  // a different topology gives a different key set
  const k3 = keysOf([...rect('r', 0, 0, 6, 4), C('c', [3, 2], 1)]);
  assert.notDeepEqual([...k3.keys()].sort(), [...k0.keys()].sort());
});

// ---------------------------------------------------------------------------------
// stress: random arrangements
// ---------------------------------------------------------------------------------

/** Small deterministic PRNG so failures reproduce. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('stress: a grid whose lines are broken into random overlapping, flipped, duplicated pieces', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const rnd = rng(seed);
    const curves = [];
    let n = 0;
    const pieces = (lo, hi, at) => {
      // break [lo, hi] into pieces with random cuts; neighbouring pieces may overlap
      const cuts = [lo];
      for (let x = lo + 1; x < hi; x++) if (rnd() < 0.5) cuts.push(x + (rnd() < 0.3 ? rnd() - 0.5 : 0));
      cuts.push(hi);
      for (let i = 0; i + 1 < cuts.length; i++) {
        const s = Math.max(lo, cuts[i] - (rnd() < 0.4 ? rnd() * 0.6 : 0));
        const e = Math.min(hi, cuts[i + 1] + (rnd() < 0.4 ? rnd() * 0.6 : 0));
        const [a, b] = at(s, e);
        const flip = rnd() < 0.5;
        curves.push(L(`g${n++}`, flip ? b : a, flip ? a : b));
        if (rnd() < 0.15) curves.push(L(`g${n++}`, a, b));
      }
    };
    const W = 5;
    const H = 3;
    for (let y = 0; y <= H; y++) pieces(0, W, (s, e) => [[s, y], [e, y]]);
    for (let x = 0; x <= W; x++) pieces(0, H, (s, e) => [[x, s], [x, e]]);
    for (let i = curves.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [curves[i], curves[j]] = [curves[j], curves[i]];
    }
    const regs = regionsOf(curves);
    assert.equal(regs.length, W * H, `seed ${seed}`);
    for (const r of regs) near(r.area, 1, 1e-9, `seed ${seed}`);
    assert.ok(regs.every((r) => r.holes.length === 0 && r.outer.length >= 4));
  }
});

test('stress: random circles and chords inside a plate always tile the plate', () => {
  for (let seed = 1; seed <= 120; seed++) {
    const rnd = rng(1000 + seed);
    const curves = [...rect('p', 0, 0, 10, 8)];
    const nc = 2 + Math.floor(rnd() * 4);
    for (let i = 0; i < nc; i++) {
      const r = 0.3 + rnd() * 1.2;
      curves.push(C(`c${i}`, [r + 0.2 + rnd() * (9.6 - 2 * r), r + 0.2 + rnd() * (7.6 - 2 * r)], r));
    }
    const nl = Math.floor(rnd() * 4);
    for (let i = 0; i < nl; i++) {
      // a chord clipped exactly to the plate, so its ends are T-junctions on the plate edges
      const c = [1 + rnd() * 8, 1 + rnd() * 6];
      const a = rnd() * PI;
      const d = [Math.cos(a), Math.sin(a)];
      let t0 = -Infinity;
      let t1 = Infinity;
      for (const [k, size] of [[0, 10], [1, 8]]) {
        if (Math.abs(d[k]) < 1e-9) continue;
        const ta = (0 - c[k]) / d[k];
        const tb = (size - c[k]) / d[k];
        t0 = Math.max(t0, Math.min(ta, tb));
        t1 = Math.min(t1, Math.max(ta, tb));
      }
      curves.push(L(`l${i}`, [c[0] + d[0] * t0, c[1] + d[1] * t0], [c[0] + d[0] * t1, c[1] + d[1] * t1]));
    }
    const regs = regionsOf(curves);
    near(regs.reduce((s, r) => s + r.area, 0), 80, 1e-6, `seed ${seed}: regions tile the plate`);
    // every region's sample is found by findRegionAt, and by no other region
    for (const r of regs) {
      assert.equal(findRegionAt(regs, r.sample), r, `seed ${seed}: findRegionAt(sample)`);
      assert.equal(regs.filter((o) => pointInRegion(o, r.sample)).length, 1);
    }
    if (seed % 6 === 0) checkTriangles(regs, false);
  }
});

// ---------------------------------------------------------------------------------
// more degenerate arrangements
// ---------------------------------------------------------------------------------

test('circle through the four corners of a square: square plus four circular segments', () => {
  const regs = regionsOf([...rect('s', 0, 0, 2, 2), C('c', [1, 1], Math.SQRT2)]);
  assert.equal(regs.length, 5);
  const seg = (2 * PI - 4) / 4;
  near(regs[0].area, 4, 1e-9);
  for (let i = 1; i < 5; i++) near(regs[i].area, seg, 1e-9);
});

test('circle inscribed in a square (tangent at four points): disk plus four corners', () => {
  const regs = regionsOf([...rect('s', 0, 0, 2, 2), C('c', [1, 1], 1)]);
  assert.equal(regs.length, 5);
  near(regs[0].area, PI, 1e-9);
  for (let i = 1; i < 5; i++) near(regs[i].area, (4 - PI) / 4, 1e-9);
  assert.ok(regs.every((r) => r.holes.length === 0));
});

test('a row of tangent circles between two walls', () => {
  const curves = [...rect('w', -1, -1, 7, 1)];
  for (let i = 0; i < 4; i++) curves.push(C(`c${i}`, [2 * i, 0], 1));
  const regs = regionsOf(curves);
  assert.equal(regs.length, 14); // 4 disks + 10 curved gaps
  near(regs.reduce((s, r) => s + r.area, 0), 16, 1e-9);
  assert.equal(regs.filter((r) => Math.abs(r.area - PI) < 1e-9).length, 4);
  checkTriangles(regs, false);
});

test('annular sector from two arcs and two radial lines', () => {
  const curves = [A('in', [0, 0], 1, 0, PI / 2), A('out', [0, 0], 2, 0, PI / 2), L('r0', [1, 0], [2, 0]), L('r1', [0, 1], [0, 2])];
  const regs = regionsOf(curves);
  assert.equal(regs.length, 1);
  near(regs[0].area, (PI / 4) * (4 - 1), 1e-9);
  assert.equal(regs[0].outer.length, 4);
  checkTriangles(regs, false);
});

test('a radial line across an annulus does not split it and leaves no slit behind', () => {
  const regs = regionsOf([C('out', [0, 0], 2), C('in', [0, 0], 1), L('r', [1, 0], [2, 0])]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 3 * PI, 1e-9);
  near(regs[1].area, PI, 1e-9);
  assert.equal(regs[0].holes.length, 1);
  assert.ok([...regs[0].outer, ...regs[0].holes[0]].every((s) => s.src !== 'r'));
});

test('lens formed by two arcs only', () => {
  const regs = regionsOf([A('a', [-0.5, 0], 1, -PI / 3, PI / 3), A('b', [0.5, 0], 1, (2 * PI) / 3, (4 * PI) / 3)]);
  assert.equal(regs.length, 1);
  near(regs[0].area, 2 * 0.5 * ((2 * PI) / 3 - Math.sin((2 * PI) / 3)), 1e-9);
  assert.equal(regs[0].outer.length, 2);
});

test('figure eight polyline splits at its self intersection', () => {
  const regs = regionsOf([P('eight', [[0, 0], [2, 2], [2, 0], [0, 2]])]);
  assert.equal(regs.length, 2);
  near(regs[0].area, 1, 1e-9); // left and right triangles of the bow tie (each 1)
  near(regs[1].area, 1, 1e-9);
});

test('opts.tol widens the gap that still closes', () => {
  const gappy = [L('a', [0, 0], [6, 0]), L('b', [6, 0], [6, 4]), L('c', [6, 4], [0, 4]), L('d', [0, 4], [0, 1e-4])];
  assert.equal(findRegions(gappy).length, 0);
  assert.equal(findRegions(gappy, { tol: 5e-4 }).length, 1);
});

test('unknown or malformed curves are ignored, input is not mutated', () => {
  const curves = [...rect('r', 0, 0, 6, 4), { id: 'e', type: 'ellipse', c: [1, 1], rx: 1, ry: 2 }, null, { id: 'p', type: 'polyline', pts: [[1, 1]], closed: true }];
  const frozen = JSON.stringify(curves);
  const regs = regionsOf(curves);
  assert.equal(regs.length, 1);
  assert.equal(JSON.stringify(curves), frozen);
  // outputs are fresh arrays: editing them never touches the sketch
  regs[0].outer[0].a[0] = 999;
  assert.equal(JSON.stringify(curves), frozen);
});

// ---------------------------------------------------------------------------------
// math2d
// ---------------------------------------------------------------------------------

test('math2d vector basics', () => {
  assert.deepEqual(M.add([1, 2], [3, 4]), [4, 6]);
  assert.deepEqual(M.sub([1, 2], [3, 5]), [-2, -3]);
  assert.deepEqual(M.scale([1, -2], 3), [3, -6]);
  assert.equal(M.dot([1, 2], [3, 4]), 11);
  assert.equal(M.cross([1, 0], [0, 1]), 1);
  assert.equal(M.cross([0, 1], [1, 0]), -1);
  assert.equal(M.len([3, 4]), 5);
  assert.equal(M.dist([1, 1], [4, 5]), 5);
  assert.deepEqual(M.norm([0, 0]), [0, 0]);
  nearPt(M.norm([3, 4]), [0.6, 0.8], 1e-15);
  assert.deepEqual(M.lerp([0, 0], [10, 20], 0.25), [2.5, 5]);
  near(M.angleOf([0, 1]), PI / 2, 1e-15);
  nearPt(M.rotate([1, 0], PI / 2), [0, 1], 1e-15);
  nearPt(M.rotate([2, 1], PI), [-2, -1], 1e-15);
});

test('math2d angles', () => {
  near(M.normAngle(-PI / 2), (3 * PI) / 2, 1e-15);
  assert.equal(M.normAngle(2 * PI), 0);
  assert.equal(M.normAngle(-1e-18), 0); // never returns 2*PI
  near(M.normAngle(7 * PI), PI, 1e-12);
  near(M.arcSweep(0, PI / 2), PI / 2, 1e-15);
  near(M.arcSweep(PI / 2, 0), (3 * PI) / 2, 1e-15);
  near(M.arcSweep(1, 1), 2 * PI, 0);
  near(M.arcSweep(-PI / 2, PI / 2), PI, 1e-15);
  nearPt(M.pointOnArc([1, 1], 2, PI / 2), [1, 3], 1e-15);
  assert.equal(M.arcContainsAngle(0, PI / 2, PI / 4), true);
  assert.equal(M.arcContainsAngle(0, PI / 2, PI), false);
  assert.equal(M.arcContainsAngle((3 * PI) / 2, PI / 2, 0), true); // wraps through zero
  assert.equal(M.arcContainsAngle((3 * PI) / 2, PI / 2, PI), false);
  assert.equal(M.arcContainsAngle(0, PI / 2, PI / 2 + 1e-9), false);
  assert.equal(M.arcContainsAngle(0, PI / 2, PI / 2 + 1e-9, 1e-6), true);
  assert.equal(M.arcContainsAngle(0, PI / 2, -1e-9, 1e-6), true);
  assert.equal(M.arcContainsAngle(1, 1, 4), true); // full turn
});

test('math2d intersections', () => {
  const x = M.segSegIntersect([0, 0], [4, 4], [0, 4], [4, 0]);
  nearPt(x.p, [2, 2], 1e-15);
  near(x.t, 0.5, 1e-15);
  near(x.u, 0.5, 1e-15);
  assert.equal(M.segSegIntersect([0, 0], [1, 1], [2, 0], [3, 1]), null); // parallel
  assert.equal(M.segSegIntersect([0, 0], [1, 0], [0, 0], [2, 0]), null); // collinear overlap
  assert.equal(M.segSegIntersect([0, 0], [1, 0], [2, -1], [2, 1]), null); // misses
  const t = M.segSegIntersect([0, 0], [2, 0], [1, 0], [1, 3]); // T-junction
  nearPt(t.p, [1, 0], 1e-15);
  assert.equal(M.segCircleIntersect([-2, 0], [2, 0], [0, 0], 1).length, 2);
  const hits = M.segCircleIntersect([-2, 0], [2, 0], [0, 0], 1);
  nearPt(hits[0].p, [-1, 0], 1e-12);
  nearPt(hits[1].p, [1, 0], 1e-12);
  near(hits[0].t, 0.25, 1e-12);
  assert.equal(M.segCircleIntersect([-2, 1], [2, 1], [0, 0], 1).length, 1); // tangent
  assert.equal(M.segCircleIntersect([-2, 2], [2, 2], [0, 0], 1).length, 0);
  assert.equal(M.segCircleIntersect([-0.5, 0], [0.5, 0], [0, 0], 1).length, 0); // inside
  assert.equal(M.segCircleIntersect([0, 0], [3, 0], [0, 0], 1).length, 1); // exits once
  const cc = M.circleCircleIntersect([0, 0], 1, [1, 0], 1);
  assert.equal(cc.length, 2);
  nearPt(cc[0], [0.5, Math.sqrt(0.75)], 1e-12); // first point: left of the c1 -> c2 direction
  nearPt(cc[1], [0.5, -Math.sqrt(0.75)], 1e-12);
  assert.equal(M.circleCircleIntersect([0, 0], 1, [2, 0], 1).length, 1); // external tangent
  assert.equal(M.circleCircleIntersect([0, 0], 2, [1, 0], 1).length, 1); // internal tangent
  assert.equal(M.circleCircleIntersect([0, 0], 1, [3, 0], 1).length, 0);
  assert.equal(M.circleCircleIntersect([0, 0], 3, [0.5, 0], 1).length, 0); // nested
  assert.equal(M.circleCircleIntersect([0, 0], 1, [0, 0], 1).length, 0); // concentric
});

test('math2d closest points and bounds', () => {
  const s = M.closestPointOnSeg([0, 0], [4, 0], [2, 3]);
  nearPt(s.p, [2, 0], 1e-15);
  near(s.d, 3, 1e-15);
  near(s.t, 0.5, 1e-15);
  const e = M.closestPointOnSeg([0, 0], [4, 0], [9, 1]);
  nearPt(e.p, [4, 0], 1e-15);
  near(e.t, 1, 0);
  const a = M.closestPointOnArc([0, 0], 2, 0, PI / 2, [3, 3]);
  nearPt(a.p, [Math.SQRT2, Math.SQRT2], 1e-12);
  near(a.a, PI / 4, 1e-12);
  near(a.d, Math.hypot(3, 3) - 2, 1e-12);
  const off = M.closestPointOnArc([0, 0], 2, 0, PI / 2, [-3, -0.1]); // projects off the arc: nearer end is angle pi/2
  nearPt(off.p, [0, 2], 1e-12);
  const bb = M.bboxOfPoints([[1, 5], [-2, 3], [4, -1]]);
  assert.deepEqual(bb, { min: [-2, -1], max: [4, 5] });
  assert.deepEqual(M.bboxOfPoints([]), { min: [Infinity, Infinity], max: [-Infinity, -Infinity] });
});

/**
 * Oracle for axis aligned segment soups: flood fill over unit cells, where a cell side is a
 * wall when a drawn segment covers it. Components not connected to the outside are the
 * regions (their cell count is their net area, holes already excluded).
 */
function cellRegionAreas(W, H, hWall, vWall) {
  const id = (i, j) => j * W + i;
  const wall = (i, j, di, dj) => (di === 1 ? vWall[i + 1][j] : di === -1 ? vWall[i][j] : dj === 1 ? hWall[j + 1][i] : hWall[j][i]);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const flood = (seeds, mark) => {
    const stack = [...seeds];
    let n = 0;
    while (stack.length) {
      const [i, j] = stack.pop();
      if (mark[id(i, j)]) continue;
      mark[id(i, j)] = 1;
      n++;
      for (const [di, dj] of dirs) {
        const a = i + di;
        const b = j + dj;
        if (a >= 0 && b >= 0 && a < W && b < H && !wall(i, j, di, dj)) stack.push([a, b]);
      }
    }
    return n;
  };
  const outside = new Uint8Array(W * H);
  const seeds = [];
  for (let i = 0; i < W; i++) {
    if (!hWall[0][i]) seeds.push([i, 0]);
    if (!hWall[H][i]) seeds.push([i, H - 1]);
  }
  for (let j = 0; j < H; j++) {
    if (!vWall[0][j]) seeds.push([0, j]);
    if (!vWall[W][j]) seeds.push([W - 1, j]);
  }
  flood(seeds, outside);
  const out = [];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (!outside[id(i, j)]) out.push(flood([[i, j]], outside));
  return out.sort((a, b) => b - a);
}

test('stress: random axis aligned segment soups agree with a cell flood-fill oracle', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const rnd = rng(77000 + seed);
    const W = 2 + Math.floor(rnd() * 5);
    const H = 2 + Math.floor(rnd() * 5);
    const hWall = Array.from({ length: H + 1 }, () => new Array(W).fill(false));
    const vWall = Array.from({ length: W + 1 }, () => new Array(H).fill(false));
    const curves = [];
    const nSeg = 3 + Math.floor(rnd() * 14);
    for (let k = 0; k < nSeg; k++) {
      const flip = rnd() < 0.5;
      if (rnd() < 0.5) {
        const y = Math.floor(rnd() * (H + 1));
        const x0 = Math.floor(rnd() * W);
        const x1 = x0 + 1 + Math.floor(rnd() * (W - x0));
        for (let x = x0; x < x1; x++) hWall[y][x] = true;
        curves.push(flip ? L(`s${k}`, [x1, y], [x0, y]) : L(`s${k}`, [x0, y], [x1, y]));
      } else {
        const x = Math.floor(rnd() * (W + 1));
        const y0 = Math.floor(rnd() * H);
        const y1 = y0 + 1 + Math.floor(rnd() * (H - y0));
        for (let y = y0; y < y1; y++) vWall[x][y] = true;
        curves.push(flip ? L(`s${k}`, [x, y1], [x, y0]) : L(`s${k}`, [x, y0], [x, y1]));
      }
    }
    const regs = regionsOf(curves);
    const got = regs.map((r) => Math.round(r.area * 1e6) / 1e6);
    assert.deepEqual(got, cellRegionAreas(W, H, hWall, vWall), `seed ${seed}`);
    for (const r of regs) checkTriangles([r], true);
  }
});
