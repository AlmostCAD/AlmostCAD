// Auto Dimension's plan (src/drawings/autodim.js): a plate 6 x 4 x 1/2 with two holes, drawn front (looking down on
// the 6 x 4 face, where the holes show as circles) and top (the 1/2 edge). Overall sizes once across the views, the
// hole size once with its count, hole positions from the left and bottom edges, rows stacked outward.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planAutoDims, AUTO, HOLE_DENOM } from '../src/drawings/autodim.js';
import { layoutDim } from '../src/drawings/render.js';
import { dimDisplay, measureDim, DEFAULT_STYLE } from '../src/drawings/model.js';

// view coords = model inches; paper = 1:2 with y down, the view's centre at paper (8, 6)
const paper = (p, c = [3, 2]) => [8 + 0.5 * (p[0] - c[0]), 6 - 0.5 * (p[1] - c[1])];
const pt = (x, y, body = 'plate', c) => ({ p: [x, y], q: paper([x, y], c), body });
const circle = (x, y, r) => ({ c: [x, y], r, q: paper([x, y]), rq: r * 0.5, full: true, body: 'plate' });
const boxOf = (pts) => {
  const xs = pts.map((s) => s.q[0]), ys = pts.map((s) => s.q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const corners = (w, h, c) => [pt(0, 0, 'plate', c), pt(w, 0, 'plate', c), pt(w, h, 'plate', c), pt(0, h, 'plate', c)];

const front = (() => {
  const pts = [...corners(6, 4), pt(3, 2, null)]; // a loose point (a hatch end) is not associative
  return { id: 'f', label: 'FRONT VIEW', frame: { x: [1, 0, 0], y: [0, 1, 0] }, pts, circles: [circle(1.5, 1, 0.203), circle(4.5, 1, 0.203)], box: boxOf(pts) };
})();
const top = (() => {
  const pts = corners(6, 0.5, [3, 0.25]);
  return { id: 't', label: 'TOP VIEW', frame: { x: [1, 0, 0], y: [0, 0, 1] }, pts, circles: [], box: boxOf(pts) };
})();

test('a plate with two holes: sizes once, hole size with its count, positions from the edges', () => {
  const { dims, skipped } = planAutoDims([front, top]);
  assert.deepEqual(skipped, []);
  assert.deepEqual(dims.map((d) => `${d.view}:${d.kind}:${d.orient || ''}:${d.what}`), [
    'f:diameter::hole size Ø0.4060 x 2',
    'f:linear:h:hole position across',
    'f:linear:h:hole position across',
    'f:linear:v:hole position up',
    'f:linear:h:overall across',
    'f:linear:v:overall up',
    't:linear:v:overall up',
  ]);
  const [dia, p1, p2, py, ow, oh, ot] = dims;
  assert.equal(dia.qty, 2);
  // from the left edge's lowest corner to each hole centre; the overall width outermost below the view
  assert.deepEqual(p1.a.p, [0, 0]); assert.deepEqual(p1.b.p, [1.5, 1]); assert.ok(p1.b.circle);
  assert.deepEqual(p2.b.p, [4.5, 1]);
  assert.deepEqual([ow.a.p, ow.b.p], [[0, 0], [6, 0]]);
  const y1 = front.box[3];
  assert.ok(Math.abs(p1.at[1] - (y1 + AUTO.start)) < 1e-9 && Math.abs(p2.at[1] - (y1 + AUTO.start + AUTO.step)) < 1e-9);
  assert.ok(Math.abs(ow.at[1] - (y1 + AUTO.start + 2 * AUTO.step)) < 1e-9, 'the overall size outside the positions');
  // up: from the bottom edge's rightmost corner; the overall height outside it, to the right of the view
  assert.deepEqual([py.a.p, py.b.p], [[6, 0], [4.5, 1]]);
  assert.deepEqual([oh.a.p, oh.b.p], [[6, 0], [6, 4]]);
  assert.ok(oh.at[0] > py.at[0]);
  // the top view adds only the thickness (its across is the width, given already)
  assert.deepEqual([ot.a.p, ot.b.p], [[6, 0], [6, 0.5]]);
  // the leader leaves the top-right hole up and to the right
  assert.ok(dia.at[0] > dia.circle.q[0] && dia.at[1] < dia.circle.q[1]);
  assert.deepEqual(dia.circle.c, [4.5, 1]);
});

test('options leave parts out; more hole positions than rows make a chain', () => {
  assert.deepEqual(planAutoDims([front, top], { holes: false, positions: false }).dims.map((d) => d.what), ['overall across', 'overall up', 'overall up']);
  assert.deepEqual(planAutoDims([front], { overall: false, positions: false }).dims.map((d) => d.what), ['hole size Ø0.4060 x 2']);
  // two more holes across than there are rows: a chain in one row — the edge to the first hole, then each to the next
  const n = AUTO.rows + 2;
  const many = { ...front, circles: Array.from({ length: n }, (_, i) => circle(i + 1, 1, 0.125)) };
  const r = planAutoDims([many], { holes: false, overall: false });
  const chain = r.dims.filter((d) => d.what === 'hole position across (chain)');
  assert.equal(chain.length, n);
  assert.deepEqual(chain.map((d) => [d.a.p[0], d.b.p[0]]), Array.from({ length: n }, (_, i) => [i, i + 1]));
  assert.ok(chain.every((d) => Math.abs(d.at[1] - chain[0].at[1]) < 1e-9), 'one row');
  assert.deepEqual(r.skipped, []);
  // links too short for their text step out every other one
  const tight = { ...front, circles: Array.from({ length: n }, (_, i) => circle(0.25 * (i + 1), 1, 0.05)) };
  const t = planAutoDims([tight], { holes: false, overall: false }).dims.filter((d) => d.what.endsWith('(chain)'));
  assert.equal(new Set(t.map((d) => d.at[1].toFixed(6))).size, 2, 'two rows');
  // a hole on the left edge's line needs no position across
  const onEdge = { ...front, circles: [circle(0, 2, 0.125)] };
  assert.deepEqual(planAutoDims([onEdge], { holes: false, overall: false }).dims.map((d) => d.what), ['hole position up']);
  // a hole's top and bottom edges project to one circle: counted once
  const twice = { ...front, circles: [...front.circles, ...front.circles.map((c) => ({ ...c }))] };
  const d2 = planAutoDims([twice], { overall: false, positions: false }).dims;
  assert.equal(d2.length, 1);
  assert.equal(d2[0].qty, 2);
  // nothing to go on
  assert.deepEqual(planAutoDims([{ id: 'x', pts: [], circles: [], box: null }]), { dims: [], skipped: [] });
});

test('a round end is dimensioned to its centre with its radius; a hole at that centre is not dimensioned again', () => {
  // an ear: a 3/8 round end round the stud hole (left), a 7/8 ring round the bore (right), 3/4 wide between
  const c0 = [0, 0], c1 = [2.4375, 0];
  const P = (p) => [8 + p[0], 6 - p[1]];
  const yj = Math.sqrt(0.875 ** 2 - 0.375 ** 2);
  const ear = {
    id: 'e', label: 'SIDE VIEW', frame: { x: [0, 1, 0], y: [0, 0, 1] },
    pts: [[0, 0.375], [0, -0.375], [2.4375 - yj, 0.375], [2.4375 - yj, -0.375]].map((p) => ({ p, q: P(p), body: 'ear' })),
    circles: [
      { c: c0, r: 0.375, q: P(c0), rq: 0.375, full: false, body: 'ear' },
      { c: c1, r: 0.875, q: P(c1), rq: 0.875, full: false, body: 'ear' },
      { c: c1, r: 0.5625, q: P(c1), rq: 0.5625, full: true, body: 'ear' },
      { c: c0, r: 0.203125, q: P(c0), rq: 0.203125, full: true, body: 'ear' },
    ],
    box: [P([-0.375, 0])[0], P([0, 0.875])[1], P([3.3125, 0])[0], P([0, -0.875])[1]],
    ext: [-0.375, -0.875, 3.3125, 0.875],
  };
  const { dims } = planAutoDims([ear]);
  const what = dims.map((d) => d.what);
  assert.deepEqual(what.filter((w) => w.startsWith('hole size')).sort(), ['hole size Ø0.4063 x 1', 'hole size Ø1.1250 x 1']);
  assert.deepEqual(what.filter((w) => w.startsWith('round end')).sort(), ['round end R0.3750', 'round end R0.8750']);
  const across = dims.find((d) => d.what.startsWith('overall across'));
  assert.equal(across.what, 'overall across (to the round end centre)');
  assert.deepEqual([across.a.p, across.b.p], [c0, c1], 'centre to centre');
  assert.ok(!what.includes('hole position across'), 'the bore sits at the round end\'s centre: the overall size says where it is');
  assert.ok(!what.some((w) => w.startsWith('overall up')), 'its height is the ring\'s radius, given already');
  // the radius leaders leave downward and outward (away from the hole sizes' leaders, which leave up and right)
  const r0 = dims.find((d) => d.what === 'round end R0.3750'), r1 = dims.find((d) => d.what === 'round end R0.8750');
  assert.ok(r0.at[0] < r0.circle.q[0] && r0.at[1] > r0.circle.q[1], 'the left round end\'s leader: down and to the left');
  assert.ok(r1.at[0] > r1.circle.q[0] && r1.at[1] > r1.circle.q[1], 'the right round end\'s leader: down and to the right');
  for (const d of dims.filter((x) => x.kind === 'diameter')) assert.ok(d.at[1] < d.circle.q[1], `${d.what}: its leader leaves upward`);
});

test('the kernel says which circles are whole; arcs get a radius; a cradle is located; an edge-on round end gets no size', () => {
  // a cross hole where a flat face meets a round one: the kernel found its halves go all round (both flagged whole)
  const half = (full) => ({ c: [3, 2], r: 0.203, q: paper([3, 2]), rq: 0.1015, full, body: 'plate' });
  const split = { ...front, circles: [half(true), half(true)] };
  assert.deepEqual(planAutoDims([split], { overall: false }).dims.map((d) => d.what), ['hole size Ø0.4060 x 1', 'hole position across', 'hole position up']);
  // the same arc on a plate's front and back faces (not whole): one radius callout, no hole size, no position (its
  // centre is inside the part: a fillet's or a rounded corner's)
  const twice = { ...front, circles: [half(false), half(false)], ext: [0, 0, 6, 4] };
  const r = planAutoDims([twice], { overall: false }).dims;
  assert.deepEqual(r.map((d) => d.what), ['radius R0.2030 x 1']);
  assert.equal(r[0].kind, 'radius');
  // a cradle cut into the top edge (its centre on the edge line): its radius, and located like a hole
  const cradle = { ...front, circles: [{ c: [3, 4], r: 0.75, q: paper([3, 4]), rq: 0.375, full: false, body: 'plate' }], ext: [0, 0, 6, 4] };
  const cr = planAutoDims([cradle], { overall: false });
  assert.deepEqual(cr.dims.map((d) => d.what), ['radius R0.7500 x 1', 'hole position across', 'hole position up']);
  assert.deepEqual(cr.dims[1].b.p, [3, 4]);
  // the edge of a plate with a round end, seen edge-on: its lines reach 3/8 past the last corner on the right, and no
  // arc shows there to dimension to — the length is left to the view that shows the round end; the thickness stays
  const pts = corners(2, 0.25, [1.1875, 0.125]);
  const edge = { id: 'e', label: 'TOP VIEW', frame: { x: [1, 0, 0], y: [0, 0, 1] }, pts, circles: [], box: boxOf(pts), ext: [0, 0, 2.375, 0.25] };
  const ed = planAutoDims([edge]).dims;
  assert.deepEqual(ed.map((d) => d.what), ['overall up']);
  assert.deepEqual([ed[0].a.p, ed[0].b.p], [[2, 0], [2, 0.25]], 'the thickness at the rightmost corners, beside it');
});

test('each size in the view that holds it best; positions another view fixed are not given again', () => {
  // a 13" handle bar 2" square with a 1" round end (centre at 13, a bore through it) and a D side (round about its
  // length), drawn from the side, from the top and from the end. Drawn arcs fall short of their true reach by the
  // drawing's chords; from the top the round corners show as a lone fitted arc (not associative) and a cross hole sits
  // at the round end's centre.
  const P = (c) => (p) => [8 + 0.5 * (p[0] - c[0]), 6 - 0.5 * (p[1] - c[1])];
  const view = (id, label, frame, c, pts, circles, ext) => {
    const Q = P(c);
    const v = { id, label, frame, scale: 0.5, pts: pts.map((p) => ({ p, q: Q(p), body: 'bar' })), circles: circles.map((x) => ({ ...x, q: Q(x.c), rq: x.r / 2 })), ext };
    v.box = [Q([ext[0], 0])[0], Q([0, ext[3]])[1], Q([ext[2], 0])[0], Q([0, ext[1]])[1]];
    return v;
  };
  const side = view('s', 'SIDE VIEW', { x: [0, 1, 0], y: [0, 0, 1] }, [7, 0],
    [[0, -1], [13, -1], [13, 1], [0, 1]],
    [{ c: [13, 0], r: 1, full: false, body: 'bar' }, { c: [13, 0], r: 0.758, full: true, body: 'bar' }], [0, -1, 13.9945, 1]);
  // (the pole where the round end's face closes is a vertex at the bar's far side: it sits on the rounds there)
  const topV = view('t', 'TOP VIEW', { x: [0, 1, 0], y: [-1, 0, 0] }, [7, 10.9],
    [[0, 9.9063], [13, 9.9063], [0, 10.9063], [13, 10.9063], [13, 11.9063]],
    [{ c: [13, 10.9063], r: 1, full: false }, { c: [13, 10.4063], r: 0.164, full: true, body: 'bar' }], [0, 9.9063, 14, 11.9063]);
  const endV = view('e', 'SIDE VIEW', { x: [-1, 0, 0], y: [0, 0, 1] }, [10.9, 0],
    [[9.9063, -1], [9.9063, 1], [10.9063, -1], [10.9063, 1], [11.9063, 0]],
    [{ c: [10.9063, 0], r: 1, full: false, body: 'bar' }], [9.9063, -1, 11.9001, 1]);
  const { dims } = planAutoDims([side, topV, endV]);
  const of = (id) => dims.filter((d) => d.view === id).map((d) => d.what);
  // the side: the length to the round end's centre with its radius (associative there: better than from the top),
  // the bore's size and height (its place along is the length's end), and the height (a tie with the end view: the
  // first view takes it)
  assert.deepEqual(of('s'), ['round end R1.0000', 'hole size Ø1.5160 x 1', 'hole position up', 'overall across (to the round end centre)', 'overall up']);
  const len = dims.find((d) => d.view === 's' && d.what.startsWith('overall across'));
  assert.deepEqual([len.a.p, len.b.p], [[0, -1], [13, 0]]);
  // the top: only the cross hole's size and its place across the bar (its place along it is the length's end; the
  // fitted corner arc's radius is the round end's, given already)
  assert.deepEqual(of('t'), ['hole size Ø0.3280 x 1', 'hole position up']);
  const up = dims.find((d) => d.view === 't' && d.what === 'hole position up');
  assert.deepEqual([up.a.p[1], up.b.p[1]], [9.9063, 10.4063]);
  // the end: the D's width to its centre, with its radius (another feature than the round end, so said again)
  assert.deepEqual(of('e'), ['round end R1.0000', 'overall across (to the round end centre)']);
});

test('callouts sit clear of the part\'s lines and of the other dimensions', () => {
  // the plate of the first test with its outline and holes drawn: no callout text touches a line or another text
  const poly = (pts) => pts.flatMap((p) => paper(p));
  const ring = (c, r) => Array.from({ length: 33 }, (_, i) => [c[0] + r * Math.cos(i * Math.PI / 16), c[1] + r * Math.sin(i * Math.PI / 16)]);
  const lines = [poly([[0, 0], [6, 0], [6, 4], [0, 4], [0, 0]]), poly(ring([1.5, 1], 0.203)), poly(ring([4.5, 1], 0.203))];
  const drawn = { ...front, lines };
  const { dims } = planAutoDims([drawn, top]);
  const texts = [];
  for (const d of dims) {
    const L = layoutDim(paperDimForTest(d));
    texts.push({ d, box: textBox(L) });
  }
  for (const { d, box } of texts.filter((t) => t.d.kind !== 'linear')) {
    for (const pl of lines) for (let k = 0; k + 3 < pl.length; k += 2) assert.ok(!segHits([pl[k], pl[k + 1], pl[k + 2], pl[k + 3]], box), `${d.what}: its text clear of the part`);
    for (const o of texts) if (o.d !== d) assert.ok(!meets(o.box, box), `${d.what}: its text clear of ${o.d.what}`);
  }
});

// the sheet's own layout of a planned dimension, its text box, and plain geometry checks (for the callout test)
function paperDimForTest(d) {
  if (d.kind === 'linear') return { kind: 'linear', orient: d.orient, a: d.a.q, b: d.b.q, at: d.at, text: dimDisplay(d, measureDim(d, { a: d.a.p, b: d.b.p }), DEFAULT_STYLE) };
  return { kind: d.kind, c: d.circle.q, r: d.circle.rq, at: d.at, text: dimDisplay({ ...d, denom: HOLE_DENOM }, d.kind === 'diameter' ? 2 * d.circle.r : d.circle.r, DEFAULT_STYLE) };
}
function textBox(L) {
  const c = L.text.corners;
  const xs = c.filter((_, i) => i % 2 === 0), ys = c.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const meets = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
function segHits(s, b) {
  // sample the segment finely: plain and independent of the planner's own clipping
  for (let i = 0; i <= 50; i++) {
    const x = s[0] + (s[2] - s[0]) * i / 50, y = s[1] + (s[3] - s[1]) * i / 50;
    if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return true;
  }
  return false;
}

test('what a sheet already carries keeps callouts away: border, title block, captions, dimensions', async () => {
  const { sheetObstacles } = await import('../src/drawings/autodim.js');
  const model = {
    w: 17, h: 11, heading: '',
    views: [{ id: 'v', label: 'FRONT VIEW', sublabel: '', curves: { visible: [[4, 4, 6, 4, 6, 5, 4, 5, 4, 4]] } }],
    dims: [{ kind: 'linear', orient: 'h', a: [4, 5], b: [6, 5], at: [5, 5.4], text: '4' }],
    notes: [], balloons: [], tables: [],
  };
  const { segs, boxes } = sheetObstacles(model);
  // the border's four sides and the dimension's lines
  assert.ok(segs.length >= 4 + 3);
  // the title block in the bottom right corner; a caption that goes under the dimensions makes room by itself
  assert.ok(boxes.some((b) => b[2] > 16 && b[3] > 10), 'the title block');
  const caption = (b) => b[0] < 4.7 && b[2] > 5.3 && b[1] > 5.15 && b[1] < 5.35 && b[3] >= 5.35; // 'FRONT VIEW' is 0.84" wide
  assert.ok(!boxes.some(caption), 'no box for a caption that moves');
  // a caption moved by hand stays where it is (centred 0.35" below the view here)
  assert.ok(sheetObstacles(model, new Set(['v'])).boxes.some(caption), 'a fixed caption');
  assert.deepEqual(sheetObstacles(null), { segs: [], boxes: [] });
});

test('a hole\'s height is given beside the half of the view it is in, from that end of the bottom edge', () => {
  // the plate with one hole near its left end and one near its right end, at different heights
  const two = { ...front, circles: [circle(1, 3, 0.125), circle(5, 1, 0.125)] };
  const { dims } = planAutoDims([two], { holes: false, overall: false });
  const ups = dims.filter((d) => d.what === 'hole position up');
  assert.equal(ups.length, 2);
  const left = ups.find((d) => d.b.p[0] === 1), right = ups.find((d) => d.b.p[0] === 5);
  assert.deepEqual(left.a.p, [0, 0], 'from the bottom-left corner');
  assert.ok(left.at[0] < front.box[0], 'on the left of the view');
  assert.deepEqual(right.a.p, [6, 0], 'from the bottom-right corner');
  assert.ok(right.at[0] > front.box[2], 'on the right of the view');
});
