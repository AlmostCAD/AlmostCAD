import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HATCH_PATTERNS, PATTERN_IDS, hatchSegments, fillTrapezoids, pointInLoops, loopArea, loopsArea, boundaryAt,
} from '../src/drawings/draftfill.js';

const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const len = (s) => Math.hypot(s[2] - s[0], s[3] - s[1]);
const near = (a, b, t = 1e-9) => Math.abs(a - b) <= t;
const rect = (x0, y0, x1, y1) => [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
const circle = (cx, cy, r, n = 64) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI, b = ((i + 1) / n) * 2 * Math.PI;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a), cx + r * Math.cos(b), cy + r * Math.sin(b)]);
  }
  return out;
};

test('pattern table has the required ids, solid first', () => {
  for (const id of ['solid', 'diagonalUp', 'diagonalDown', 'crosshatch', 'diagonalCross', 'horizontal', 'vertical', 'grid', 'steel',
    'brass', 'plastic', 'firebrick', 'marble', 'brick', 'earth', 'dots', 'sand', 'concrete', 'honeycomb', 'zigzag']) {
    assert.ok(HATCH_PATTERNS[id], id);
    assert.ok(PATTERN_IDS.includes(id));
  }
  assert.equal(PATTERN_IDS[0], 'solid');
  assert.equal(HATCH_PATTERNS.plastic.families.length, 4);
  assert.equal(HATCH_PATTERNS.solid.solid, true);
});

test('diagonalUp in a unit square: lines on the edges and inside', () => {
  const r = hatchSegments([sq(0, 0, 1, 1)], { pattern: 'diagonalUp' });
  assert.equal(r.capped, false);
  assert.ok(r.segs.length >= 10 && r.segs.length <= 13, String(r.segs.length));
  let total = 0;
  for (const s of r.segs) {
    total += len(s);
    for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) {
      assert.ok(x >= -1e-9 && x <= 1 + 1e-9 && y >= -1e-9 && y <= 1 + 1e-9);
      const onEdge = near(x, 0) || near(x, 1) || near(y, 0) || near(y, 1);
      assert.ok(onEdge, `${x},${y}`);
    }
    assert.ok(near(s[3] - s[1], s[2] - s[0], 1e-9), 'runs at 45 degrees');
  }
  assert.ok(near(total, 8, 0.2), String(total)); // the area (1) over the spacing (0.125)
});

test('brick dashes have the stated lengths', () => {
  const r = hatchSegments([sq(0.01, 0.01, 3.01, 3.01)], { pattern: 'brick' });
  const vert = r.segs.filter((s) => near(s[0], s[2], 1e-9) && s[3] !== s[1]);
  assert.ok(vert.length > 20);
  let full = 0;
  for (const s of vert) {
    assert.ok(len(s) <= 0.25 + 1e-9);
    if (near(len(s), 0.25, 1e-9)) full++;
  }
  assert.ok(full > vert.length * 0.8);
  // the vertical lines sit at multiples of 0.25 (dx offsets move the dash phase, not the line)
  for (const s of vert) assert.ok(near(Math.round(s[0] / 0.25) * 0.25, s[0], 1e-9));
  const hor = r.segs.filter((s) => near(s[1], s[3]));
  assert.ok(hor.every((s) => near(len(s), 3, 1e-9)));
});

test('dots come from zero dashes', () => {
  const r = hatchSegments([sq(0, 0, 1, 1)], { pattern: 'dots' });
  assert.equal(r.segs.length, 0);
  assert.ok(r.dots.length > 100);
  for (const [x, y] of r.dots) assert.ok(x >= -1e-9 && x <= 1 + 1e-9 && y >= -1e-9 && y <= 1 + 1e-9);
});

test('scale and angle options', () => {
  const a = hatchSegments([sq(0, 0, 1, 1)], { pattern: 'horizontal' });
  const b = hatchSegments([sq(0, 0, 1, 1)], { pattern: 'horizontal', scale: 2 });
  assert.ok(near(a.segs.length, 9, 1));
  assert.ok(near(b.segs.length, 5, 1));
  assert.ok(b.segs.length < a.segs.length);
  const c = hatchSegments([sq(0, 0, 1, 1)], { pattern: 'horizontal', angle: 90 });
  assert.ok(c.segs.length >= 8);
  for (const s of c.segs) assert.ok(near(s[0], s[2], 1e-9), 'vertical after turning 90');
  // turned about an origin: the lines still fill the square
  const d = hatchSegments([sq(0, 0, 1, 1)], { pattern: 'horizontal', angle: 30, origin: [5, 5] });
  for (const s of d.segs) assert.ok(near(Math.atan2(s[3] - s[1], s[2] - s[0]), Math.PI / 6, 1e-9) || near(Math.atan2(s[1] - s[3], s[0] - s[2]), Math.PI / 6, 1e-9));
  // a custom pattern object and the pattern's dash phase follow scale
  const e = hatchSegments([sq(0, 0, 1, 1)], { pattern: { families: [{ ang: 0, origin: [0, 0], delta: [0, 0.5], dash: [0.1, -0.1] }] }, scale: 2 });
  assert.ok(e.segs.every((s) => near(len(s), 0.2, 1e-9)));
  assert.deepEqual(hatchSegments([sq(0, 0, 1, 1)], { pattern: 'nope' }), { segs: [], dots: [], capped: false });
  assert.deepEqual(hatchSegments([sq(0, 0, 1, 1)], { pattern: 'solid' }), { segs: [], dots: [], capped: false });
});

test('a square with a square hole is not hatched inside the hole', () => {
  const loops = [sq(0, 0, 4, 4), sq(1, 1, 3, 3)];
  for (const pattern of ['diagonalCross', 'crosshatch', 'horizontal']) {
    const r = hatchSegments(loops, { pattern });
    assert.ok(r.segs.length > 20);
    for (const s of r.segs) {
      const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
      assert.ok(pointInLoops(loops, [mx, my]) || near(mx, 1, 1e-6) || near(mx, 3, 1e-6) || near(my, 1, 1e-6) || near(my, 3, 1e-6), pattern);
      assert.ok(!(mx > 1 + 1e-6 && mx < 3 - 1e-6 && my > 1 + 1e-6 && my < 3 - 1e-6));
    }
  }
});

test('a line through a vertex is clipped right', () => {
  // diamond with its vertices exactly on the 0.125 lines
  const dia = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
  const r = hatchSegments([dia], { pattern: 'horizontal' });
  for (const s of r.segs) {
    assert.ok(near(s[1], s[3]));
    const y = s[1], half = 0.5 - Math.abs(y - 0.5);
    assert.ok(near(len(s), 2 * half, 1e-9) || len(s) < 1e-9, `y=${y} len=${len(s)}`);
  }
  assert.ok(near(r.segs.reduce((a, s) => a + len(s), 0) * 0.125, 0.5, 0.1));
  // a vertex on the line from inside a concave notch: two edges on one side count zero or two
  const vee = [[0, 0], [2, 0], [2, 2], [1, 1], [0, 2]];
  const v = hatchSegments([vee], { pattern: { families: [{ ang: 0, origin: [0, 0], delta: [0, 1], dash: [] }] } });
  const at1 = v.segs.filter((s) => near(s[1], 1));
  assert.ok(at1.length === 1 || at1.length === 2);
  const total = at1.reduce((a, s) => a + len(s), 0);
  assert.ok(near(total, 1, 1e-9) || near(total, 2, 1e-9), String(total));
  const at05 = v.segs.filter((s) => near(s[1], 0));
  assert.ok(at05.length <= 1);
});

test('capped with a tiny max', () => {
  const r = hatchSegments([sq(0, 0, 10, 10)], { pattern: 'crosshatch', max: 5 });
  assert.equal(r.capped, true);
  assert.equal(r.segs.length + r.dots.length, 5);
  const d = hatchSegments([sq(0, 0, 10, 10)], { pattern: 'dots', max: 50 });
  assert.equal(d.capped, true);
  assert.equal(d.dots.length, 50);
  assert.equal(hatchSegments([sq(0, 0, 1, 1)], { pattern: 'diagonalUp', max: 1000 }).capped, false);
});

test('bad input never throws', () => {
  assert.deepEqual(hatchSegments(null, { pattern: 'brick' }).segs, []);
  assert.deepEqual(hatchSegments([[[0, 0], [NaN, 1], [1, 1]]], { pattern: 'brick' }).segs, []);
  assert.deepEqual(fillTrapezoids(undefined), []);
  assert.equal(pointInLoops(null, [0, 0]), false);
  assert.equal(boundaryAt(null, [0, 0]), null);
  assert.equal(boundaryAt([[0, 0, 1, 1]], [0.5, 0.5]), null);
  assert.equal(loopArea(null), 0);
});

test('fillTrapezoids area equals the even-odd area', () => {
  const holey = [sq(0, 0, 1, 1), sq(0.25, 0.25, 0.75, 0.75)];
  const t = fillTrapezoids(holey);
  const area = (q) => Math.abs(loopArea(q));
  assert.ok(near(t.reduce((a, q) => a + area(q), 0), 0.75, 1e-12));
  assert.ok(near(loopsArea(holey), 0.75, 1e-12));
  for (const q of t) {
    assert.equal(q.length, 4);
    assert.equal(q[0][1], q[1][1]);
    assert.equal(q[2][1], q[3][1]);
    assert.ok(q[2][1] > q[0][1]);
  }
  const tri = [[0, 0], [4, 0], [1, 3]];
  assert.ok(near(loopsArea([tri]), 6, 1e-12));
  assert.ok(near(fillTrapezoids([tri]).reduce((a, q) => a + area(q), 0), 6, 1e-12));
  // island in a hole is filled again
  assert.ok(near(loopsArea([sq(0, 0, 6, 6), sq(1, 1, 5, 5), sq(2, 2, 4, 4)]), 36 - 16 + 4, 1e-12));
});

test('pointInLoops and loopArea', () => {
  const loops = [sq(0, 0, 4, 4), sq(1, 1, 3, 3)];
  assert.equal(pointInLoops(loops, [0.5, 0.5]), true);
  assert.equal(pointInLoops(loops, [2, 2]), false);
  assert.equal(pointInLoops(loops, [5, 2]), false);
  assert.equal(pointInLoops(loops, [3.5, 2]), true);
  assert.ok(near(loopArea(sq(0, 0, 2, 3)), 6));
  assert.ok(near(loopArea(sq(0, 0, 2, 3).reverse()), -6));
});

test('boundaryAt: tic-tac-toe with overhangs gives the middle cell', () => {
  const segs = [[-5, 1, 8, 1], [-5, 2, 8, 2], [1, -5, 1, 8], [2, -5, 2, 8]];
  const b = boundaryAt(segs, [1.5, 1.5]);
  assert.ok(b);
  assert.equal(b.holes.length, 0);
  assert.equal(b.outer.length, 4);
  assert.ok(near(loopArea(b.outer), 1, 1e-9));
  for (const [x, y] of b.outer) assert.ok((x === 1 || x === 2) && (y === 1 || y === 2));
  assert.equal(boundaryAt(segs, [0.5, 1.5]), null, 'the open side cells are not enclosed');
  assert.equal(boundaryAt(segs, [-3, -3]), null);
});

test('boundaryAt: two crossing rectangles', () => {
  const segs = [...rect(0, 0, 4, 2), ...rect(2, -1, 6, 1)];
  const mid = boundaryAt(segs, [3, 0.5]);
  assert.ok(near(loopArea(mid.outer), 2 * 1, 1e-9)); // overlap x 2..4, y 0..1
  const left = boundaryAt(segs, [1, 1]);
  assert.ok(left && left.outer.length === 6 && near(loopArea(left.outer), 8 - 2, 1e-9));
  const right = boundaryAt(segs, [5, 0]);
  assert.ok(right && near(loopArea(right.outer), 8 - 2, 1e-9));
});

test('boundaryAt: outside gives null', () => {
  assert.equal(boundaryAt(rect(0, 0, 4, 4), [10, 10]), null);
  assert.equal(boundaryAt(rect(0, 0, 4, 4), [-1, 2]), null);
  assert.ok(boundaryAt(rect(0, 0, 4, 4), [2, 2]));
});

test('boundaryAt: square with a circle inside', () => {
  const segs = [...rect(0, 0, 10, 10), ...circle(5, 5, 2, 64)];
  const b = boundaryAt(segs, [1, 1]);
  assert.ok(b);
  assert.equal(b.outer.length, 4);
  assert.ok(loopArea(b.outer) > 0);
  assert.equal(b.holes.length, 1);
  assert.equal(b.holes[0].length, 64);
  assert.ok(loopArea(b.holes[0]) < 0, 'hole runs clockwise');
  assert.ok(near(Math.abs(loopArea(b.holes[0])), 0.5 * 64 * 4 * Math.sin(2 * Math.PI / 64), 1e-6));
  const inner = boundaryAt(segs, [5, 5]);
  assert.ok(inner);
  assert.equal(inner.outer.length, 64);
  assert.equal(inner.holes.length, 0);
  assert.ok(loopArea(inner.outer) > 0);
});

test('boundaryAt: nested circle is not a second hole', () => {
  const segs = [...rect(0, 0, 20, 20), ...circle(10, 10, 6, 48), ...circle(10, 10, 2, 32)];
  const b = boundaryAt(segs, [1, 1]);
  assert.equal(b.holes.length, 1);
  assert.equal(b.holes[0].length, 48);
  const ring = boundaryAt(segs, [10 + 4, 10]);
  assert.equal(ring.outer.length, 48);
  assert.equal(ring.holes.length, 1);
  assert.equal(ring.holes[0].length, 32);
});

test('boundaryAt: dangling lines are ignored, overlapping lines merge', () => {
  const segs = [
    ...rect(0, 0, 4, 4),
    [2, 2, 2, 3.9], [1, 1, 3, 1.5], [-3, 2, 0, 2], [4, 4, 7, 9], [2, 4, 2, 6],
    [0, 0, 2.5, 0], [1.5, 0, 4, 0], // doubled bottom edge
  ];
  const b = boundaryAt(segs, [3, 3]);
  assert.ok(b);
  assert.equal(b.holes.length, 0);
  assert.ok(near(loopArea(b.outer), 16, 1e-9));
  assert.equal(b.outer.length, 4 + 2 + 1 + 1, 'corners plus the ends of the doubled edge and the touching lines');
});

test('boundaryAt: 3,000 random segments in under a second', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const segs = [];
  for (let i = 0; i < 3000; i++) {
    const x = rnd() * 100, y = rnd() * 100, a = rnd() * 2 * Math.PI, l = 1 + rnd() * 5;
    segs.push([x, y, x + l * Math.cos(a), y + l * Math.sin(a)]);
  }
  const t0 = Date.now();
  const b = boundaryAt(segs, [50, 50]);
  const ms = Date.now() - t0;
  assert.ok(ms < 1000, `${ms} ms`);
  assert.ok(b === null || (b.outer.length >= 3 && loopArea(b.outer) > 0));
});
