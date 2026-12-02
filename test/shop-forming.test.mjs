// SHOP forming math (src/shop/forming.js): the edge profiles as data (male edge, Pittsburgh, TDC, bead), how each bend
// forms through the stations, the whole panel section, the swept ribbon mesh, the 3-roll curl and back roll, the round
// blank, the pin and spot layouts and the weld gun path. Every test asserts numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  FORMING, smoothstep, profileOf, bendAngles, profileAllowance, profileShape, panelSection, addBeads, sweepSection,
  stageAlong, rolledPath, backRollFor, roundBlank, pinLayout, spotLayout, resamplePath, gunAt,
} from '../src/shop/forming.js';

const near = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const nearPt = (p, q, tol = 1e-9, msg = '') => {
  assert.equal(p.length, q.length, `${msg}point size`);
  p.forEach((v, i) => near(v, q[i], tol, `${msg}[${i}] `));
};
const EDGES = ['male-edge', 'pittsburgh', 'tdc'];
const polyLength = (pts) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
const pairsOf = (pts) => pts.slice(1).map((p, i) => [pts[i], p]);

// Do two segments touch or cross (a shared point counts)?
const orient = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
const within = (p, q, r) => Math.min(p[0], q[0]) - 1e-12 <= r[0] && r[0] <= Math.max(p[0], q[0]) + 1e-12
  && Math.min(p[1], q[1]) - 1e-12 <= r[1] && r[1] <= Math.max(p[1], q[1]) + 1e-12;
function touches([p1, p2], [p3, p4]) {
  const d1 = orient(p3, p4, p1);
  const d2 = orient(p3, p4, p2);
  const d3 = orient(p1, p2, p3);
  const d4 = orient(p1, p2, p4);
  if (((d1 > 1e-12 && d2 < -1e-12) || (d1 < -1e-12 && d2 > 1e-12))
    && ((d3 > 1e-12 && d4 < -1e-12) || (d3 < -1e-12 && d4 > 1e-12))) return true;
  return (Math.abs(d1) <= 1e-12 && within(p3, p4, p1)) || (Math.abs(d2) <= 1e-12 && within(p3, p4, p2))
    || (Math.abs(d3) <= 1e-12 && within(p1, p2, p3)) || (Math.abs(d4) <= 1e-12 && within(p1, p2, p4));
}
// Every pair of segments that do not share a corner.
const selfTouches = (pts) => {
  const segs = pairsOf(pts);
  const bad = [];
  for (let i = 0; i < segs.length; i++) for (let j = i + 2; j < segs.length; j++) if (touches(segs[i], segs[j])) bad.push([i, j]);
  return bad;
};

// ====================================================================== the numbers file
test('forming.json: neutral, every entry marked verify with a note, segment programs add up to the allowance', () => {
  assert.equal(FORMING.verify, true);
  for (const key of ['rolls', 'pins', 'spots']) {
    assert.equal(FORMING[key].verify, true, `${key} verify`);
    assert.ok(FORMING[key].note.length > 20, `${key} note`);
  }
  assert.deepEqual(Object.keys(FORMING.profiles).sort(), ['bead', 'male-edge', 'pittsburgh', 'tdc']);
  for (const [id, p] of Object.entries(FORMING.profiles)) {
    assert.equal(p.verify, true, `${id} verify`);
    assert.ok(p.note.length > 20, `${id} note`);
  }
  for (const id of EDGES) {
    const p = FORMING.profiles[id];
    assert.equal(p.forms.length, p.segments.length, `${id}: one window per segment`);
    for (const [s0, s1] of p.forms) assert.ok(s0 >= 0 && s1 <= 1 && s0 < s1, `${id}: window ${s0}..${s1}`);
    near(p.segments.reduce((sum, seg) => sum + seg.len, 0), p.allowance, 1e-12, `${id} allowance `);
    for (const seg of p.segments) assert.ok(seg.len > 0 && Math.abs(seg.turn) <= 180, `${id}: ${seg.name}`);
  }
  // the published defaults of the brief
  assert.equal(FORMING.profiles['male-edge'].allowance, 0.3125);
  assert.equal(FORMING.profiles.pittsburgh.allowance, 1.0625);
  assert.equal(FORMING.profiles.tdc.allowance, 1.875);
  assert.deepEqual(FORMING.profiles.pittsburgh.segments.map((s) => s.len), [0.3125, 0.25, 0.125, 0.375]);
  assert.deepEqual(FORMING.profiles.tdc.segments.map((s) => s.len), [1.25, 0.375, 0.25]);
  assert.deepEqual(FORMING.profiles.tdc.segments.map((s) => Math.abs(s.turn)), [90, 90, 180]);
  assert.equal(FORMING.profiles.bead.width, 0.5);
  assert.equal(FORMING.profiles.bead.depth, 0.125);
  assert.deepEqual([FORMING.rolls.diameter, FORMING.rolls.backDiameter, FORMING.rolls.spacing], [3, 2.5, 3.5]);
  assert.deepEqual([FORMING.pins.edge, FORMING.pins.across, FORMING.pins.along], [3, 12, 18]);
  assert.deepEqual([FORMING.spots.pitch, FORMING.spots.end], [2, 0.75]);
});

test('shop numbers never live in code: none of the profile sizes is written in forming.js', () => {
  const src = fs.readFileSync(new URL('../src/shop/forming.js', import.meta.url), 'utf8');
  for (const n of ['0.3125', '1.0625', '1.875', '0.375', '1.25']) assert.ok(!src.includes(n), `${n} is in forming.js`);
});

test('profileOf: an id gives the entry, an object passes through, an unknown id throws', () => {
  assert.equal(profileOf('tdc'), FORMING.profiles.tdc);
  assert.equal(profileOf(FORMING.profiles.pittsburgh), FORMING.profiles.pittsburgh);
  assert.throws(() => profileOf('snap-lock'), /snap-lock/);
  assert.throws(() => profileOf(null));
});

// ====================================================================== profiles
test('profileAllowance equals the JSON allowance for every profile', () => {
  for (const [id, p] of Object.entries(FORMING.profiles)) {
    near(profileAllowance(p), p.allowance, 1e-9, `${id} `);
    near(profileAllowance(id), p.allowance, 1e-9, `${id} by id `);
  }
  near(profileAllowance('pittsburgh'), 1.0625, 1e-9);
  near(profileAllowance('tdc'), 1.875, 1e-9);
});

test('profileShape at stage 0 is a straight line of the allowance length along +u (z = 0 everywhere)', () => {
  for (const id of EDGES) {
    const pts = profileShape(id, 0);
    for (const [u, z] of pts) assert.equal(z, 0, `${id}: z`);
    for (let i = 1; i < pts.length; i++) assert.ok(pts[i][0] >= pts[i - 1][0] - 1e-12, `${id}: u runs outward`);
    nearPt(pts[0], [0, 0]);
    near(pts[pts.length - 1][0], profileAllowance(id), 1e-9, `${id} end `);
    near(polyLength(pts), profileAllowance(id), 1e-9, `${id} length `);
  }
});

test('profileShape: the male edge ends at (0, 0.3125) at stage 1 and halfway through its window is at 45 degrees', () => {
  const pts = profileShape('male-edge', 1);
  assert.equal(pts.length, 2);
  nearPt(pts[0], [0, 0]);
  nearPt(pts[1], [0, 0.3125], 1e-9);
  const half = profileShape('male-edge', 0.5)[1];
  nearPt(half, [0.3125 * Math.cos(Math.PI / 4), 0.3125 * Math.sin(Math.PI / 4)], 1e-9);
});

test('profileShape: the TDC at stage 1 has its highest point 1.25 up, the return 0.375 out and the hem folded back T under it', () => {
  const T = 0.024;
  const pts = profileShape('tdc', 1, { T });
  near(Math.max(...pts.map((p) => p[1])), 1.25, 1e-9);
  assert.deepEqual(pts.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6)), [
    [0, 0], [0, 1.25], [0.375, 1.25], [0.375, 1.25 - T], [0.125, 1.25 - T],
  ]);
  assert.deepEqual(selfTouches(pts), []);
  // the sheet thickness is a parameter: a thicker sheet drops the hem further under the return
  near(profileShape('tdc', 1, { T: 0.06 })[4][1], 1.25 - 0.06, 1e-9);
});

test('profileShape: the Pittsburgh at stage 1 is a pocket that never touches itself and its fold walls are T apart', () => {
  for (const T of [0.024, 0.0276, 0.06]) {
    const pts = profileShape('pittsburgh', 1, { T });
    assert.equal(pts.length, 6);
    assert.deepEqual(selfTouches(pts), [], `T = ${T}: no pair of segments touches`);
    const [p0, p1, p2, p3, p4, p5] = pts;
    nearPt(p0, [0, 0]);
    nearPt(p1, [0, 0.3125], 1e-9, 'wall top ');
    // the two walls: both vertical, the second T farther out and 0.25 long, back down from the wall top
    near(p1[0], p0[0], 1e-9, 'wall is vertical ');
    near(p3[0], p2[0], 1e-9, 'fold wall is vertical ');
    near(p2[0] - p1[0], T, 1e-9, `T = ${T}: the fold walls are T apart `);
    near(p2[1] - p3[1], 0.25, 1e-9, 'fold wall length ');
    nearPt(p3, [T, 0.0625], 1e-9, 'bottom of the fold ');
    // the pocket floor runs outward 0.125, the lip stands 0.375 up from it
    near(p4[0] - p3[0], 0.125, 1e-9, 'floor ');
    near(p4[1], p3[1], 1e-9, 'floor is level ');
    nearPt(p5, [p4[0], p4[1] + 0.375], 1e-9, 'lip ');
    assert.ok(Math.min(...pts.map((p) => p[1])) >= -1e-12, 'the pocket stays above the panel plane');
  }
});

test('profileShape: the point count stays put through the stages and the T link grows with the fold', () => {
  for (const id of EDGES) {
    const n = profileShape(id, 0).length;
    for (const s of [0.1, 0.3, 0.55, 0.8, 1]) assert.equal(profileShape(id, s).length, n, `${id} at ${s}`);
  }
  // a 180 fold: the link between its two corners is zero when flat, T when closed
  const link = (stage) => {
    const pts = profileShape('pittsburgh', stage, { T: 0.05 });
    return Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]);
  };
  near(link(0), 0, 1e-12);
  near(link(1), 0.05, 1e-9);
  assert.ok(link(0.2) > 0 && link(0.2) < 0.05);
});

// ====================================================================== stage windows
test('stage windows: a bend is 0 before its window, full after it, smoothstep inside', () => {
  near(smoothstep(0.5), 0.5, 1e-12);
  near(smoothstep(0.25), 0.15625, 1e-12);
  assert.equal(smoothstep(-3), 0);
  assert.equal(smoothstep(7), 1);
  // male edge: one window over the whole pass; 90 * smoothstep(0.25) = 90 * 0.15625
  near(bendAngles('male-edge', 0.25)[0], 14.0625, 1e-9);
  assert.deepEqual(bendAngles('male-edge', 0), [0]);
  assert.deepEqual(bendAngles('male-edge', 1), [90]);
  // Pittsburgh, in segment order [wall, fold, floor, lip]; windows [.45, 1] [0, .55] [.1, .65] [.3, .8]
  assert.deepEqual(bendAngles('pittsburgh', 0), [0, 0, 0, 0]);
  const early = bendAngles('pittsburgh', 0.05);
  assert.equal(early[0], 0, 'wall has not started');
  assert.equal(early[2], 0, 'floor has not started');
  assert.equal(early[3], 0, 'lip has not started');
  near(early[1], -180 * smoothstep(0.05 / 0.55), 1e-9, 'fold has started ');
  near(bendAngles('pittsburgh', 0.275)[1], -90, 1e-9, 'fold halfway through its window ');
  near(bendAngles('pittsburgh', 0.725)[0], 45, 1e-9, 'wall halfway through its window ');
  const late = bendAngles('pittsburgh', 0.8);
  assert.equal(late[1], -180, 'fold is done');
  assert.equal(late[2], 90, 'floor is done');
  assert.equal(late[3], 90, 'lip is done');
  assert.ok(late[0] > 0 && late[0] < 90, 'wall is still coming');
  assert.deepEqual(bendAngles('pittsburgh', 1), [90, -180, 90, 90]);
  // TDC [flange, return, hem]; windows [.4, 1] [.2, .7] [0, .5]: the hem forms first
  near(bendAngles('tdc', 0.25)[2], -90, 1e-9, 'hem halfway ');
  assert.equal(bendAngles('tdc', 0.25)[0], 0, 'flange has not started');
  assert.deepEqual(bendAngles('tdc', 1), [90, -90, -180]);
});

// ====================================================================== panel section
test('panelSection: no edges is the flat blank; a male edge on the right ends at y = width - allowance, z = allowance', () => {
  assert.deepEqual(panelSection({ width: 24, T: 0.024 }, { left: null, right: null }, { left: 1, right: 1 }), [[0, 0], [24, 0]]);
  assert.deepEqual(panelSection({ width: 24 }, {}), [[0, 0], [24, 0]]);
  const pts = panelSection({ width: 24, T: 0.024 }, { left: null, right: FORMING.profiles['male-edge'] }, { right: 1 });
  assert.equal(pts.length, 3);
  nearPt(pts[0], [0, 0]);
  nearPt(pts[1], [24 - 0.3125, 0]);
  nearPt(pts[pts.length - 1], [24 - 0.3125, 0.3125], 1e-9);
  // flat again at stage 0
  const flat = panelSection({ width: 24 }, { right: 'male-edge' }, { right: 0 });
  nearPt(flat[flat.length - 1], [24, 0], 1e-9);
});

test('panelSection: a male edge on each side is symmetric, the left one mirrored', () => {
  const W = 30;
  const pts = panelSection({ width: W, T: 0.024 }, { left: 'male-edge', right: 'male-edge' }, { left: 1, right: 1 });
  assert.equal(pts.length, 4);
  nearPt(pts[0], [0.3125, 0.3125], 1e-9, 'left free edge ');
  nearPt(pts[1], [0.3125, 0]);
  nearPt(pts[2], [W - 0.3125, 0]);
  nearPt(pts[3], [W - 0.3125, 0.3125], 1e-9, 'right free edge ');
  // mirror: point i and point n-1-i sit at y and W - y with the same z, for the curved-in edges too
  for (const id of ['pittsburgh', 'tdc']) {
    const s = panelSection({ width: W, T: 0.03 }, { left: id, right: id }, { left: 0.6, right: 0.6 });
    s.forEach((p, i) => {
      const q = s[s.length - 1 - i];
      near(p[0], W - q[0], 1e-9, `${id} y of ${i} `);
      near(p[1], q[1], 1e-9, `${id} z of ${i} `);
    });
  }
  // an edge with its own stage only moves its own side
  const half = panelSection({ width: W }, { left: 'male-edge', right: 'male-edge' }, { left: 1, right: 0 });
  nearPt(half[0], [0.3125, 0.3125], 1e-9);
  nearPt(half[half.length - 1], [W, 0], 1e-9);
  // the Pittsburgh on the right: its bend line stays at width - allowance and the lip stays above the panel plane
  const pit = panelSection({ width: W, T: 0.024 }, { right: 'pittsburgh' }, { right: 1 });
  nearPt(pit[1], [W - 1.0625, 0], 1e-9, 'bend line ');
  near(Math.min(...pit.map((p) => p[1])), 0, 1e-12);
  assert.deepEqual(selfTouches(pit), []);
});

// ====================================================================== beads
test('addBeads puts a groove of the bead depth at the bead y', () => {
  const flat = [[0, 0], [24, 0]];
  const out = addBeads(flat, [{ y: 12, profile: FORMING.profiles.bead }], 1);
  assert.equal(out.length, flat.length + 4);
  near(Math.min(...out.map((p) => p[1])), -0.125, 1e-12, 'depth ');
  const bottom = out.filter((p) => p[1] < -0.12);
  assert.equal(bottom.length, 2);
  assert.ok(bottom[0][0] < 12 && bottom[1][0] > 12, 'the floor is centred on the bead');
  near((bottom[0][0] + bottom[1][0]) / 2, 12, 1e-12);
  // 0.5 wide at the surface: out of the flat 0.25 either side of the bead
  assert.ok(out.some((p) => Math.abs(p[0] - 11.75) < 1e-12 && p[1] === 0));
  assert.ok(out.some((p) => Math.abs(p[0] - 12.25) < 1e-12 && p[1] === 0));
  assert.deepEqual(flat, [[0, 0], [24, 0]], 'the input is not changed');
  // y still runs left to right
  for (let i = 1; i < out.length; i++) assert.ok(out[i][0] >= out[i - 1][0]);
  // the default profile, two beads, and a bead pressed in over the pass
  const two = addBeads(flat, [{ y: 18 }, { y: 6 }], 1);
  assert.equal(two.length, flat.length + 8);
  near(two.find((p) => p[1] < -0.12)[0], 6 - 0.125, 1e-12);
  const half = addBeads(flat, [{ y: 12, profile: 'bead' }], 0.5);
  near(Math.min(...half.map((p) => p[1])), -0.125 * 0.5, 1e-12, 'half depth ');
  const none = addBeads(flat, [{ y: 12 }], 0);
  assert.equal(none.length, 6);
  assert.equal(Math.min(...none.map((p) => p[1])), 0);
});

test('addBeads: a bead on a panel with edges lands on the flat body, one that does not fit is left out', () => {
  const sec = panelSection({ width: 24, T: 0.024 }, { left: 'male-edge', right: 'male-edge' }, { left: 1, right: 1 });
  const out = addBeads(sec, [{ y: 12 }, { y: 0.4 }], 1);
  assert.equal(out.length, sec.length + 4, 'only the bead on the body went in');
  near(Math.min(...out.map((p) => p[1])), -0.125, 1e-12);
  assert.deepEqual(out.slice(0, 2), sec.slice(0, 2), 'the left edge is left alone');
  assert.deepEqual(out.slice(-2), sec.slice(-2), 'the right edge is left alone');
  const onlyEdge = addBeads(sec, [{ y: 0.4 }], 1);
  assert.deepEqual(onlyEdge, sec, 'a bead that fits nowhere changes nothing');
});

// ====================================================================== sweep and stages
test('sweepSection: vertex count = rows x cols, index count = (rows - 1)(cols - 1) 6, row k carries x = xs[k]', () => {
  const sec = panelSection({ width: 24, T: 0.024 }, { left: 'male-edge', right: 'pittsburgh' }, { left: 1, right: 1 });
  const xs = [0, 5, 10, 17.5, 30, 48];
  const mesh = sweepSection(() => sec, xs);
  assert.equal(mesh.rows, 6);
  assert.equal(mesh.cols, sec.length);
  assert.ok(mesh.positions instanceof Float32Array);
  assert.ok(mesh.indices instanceof Uint32Array);
  assert.equal(mesh.positions.length, 6 * sec.length * 3);
  assert.equal(mesh.indices.length, (6 - 1) * (sec.length - 1) * 6);
  for (let k = 0; k < mesh.rows; k++) {
    for (let j = 0; j < mesh.cols; j++) {
      const o = (k * mesh.cols + j) * 3;
      assert.equal(mesh.positions[o], xs[k], `x of vertex (${k}, ${j})`);
      near(mesh.positions[o + 1], sec[j][0], 1e-5, 'y ');
      near(mesh.positions[o + 2], sec[j][1], 1e-6, 'z ');
    }
  }
  const count = mesh.rows * mesh.cols;
  assert.ok(mesh.indices.every((i) => i < count), 'every index is a vertex');
  // every vertex is used by some triangle
  assert.equal(new Set(mesh.indices).size, count);
});

test('sweepSection: a flat strip faces +z, a section that changes along x is sampled row by row, bad input is caught', () => {
  const flat = sweepSection(() => [[0, 0], [10, 0]], [0, 4]);
  assert.deepEqual(Array.from(flat.indices), [0, 2, 1, 1, 2, 3]);
  const P = (i) => Array.from(flat.positions.slice(i * 3, i * 3 + 3));
  const [a, b, c] = [P(0), P(2), P(1)];
  const ab = b.map((v, i) => v - a[i]);
  const ac = c.map((v, i) => v - a[i]);
  assert.ok(ab[0] * ac[1] - ab[1] * ac[0] > 0, 'first triangle winds counter-clockwise seen from +z');
  // the section tapers: z follows x
  const ramp = sweepSection((x) => [[0, 0], [10, x / 10]], [0, 5, 10]);
  assert.equal(ramp.positions[(2 * 2 + 1) * 3 + 2], 1);
  assert.equal(ramp.positions[(1 * 2 + 1) * 3 + 2], 0.5);
  assert.throws(() => sweepSection((x) => (x < 5 ? [[0, 0], [1, 0]] : [[0, 0], [1, 0], [2, 0]]), [0, 10]), /points/);
  const one = sweepSection(() => [[0, 0], [1, 0]], [3]);
  assert.equal(one.rows, 1);
  assert.equal(one.indices.length, 0);
  assert.equal(sweepSection(() => [[0, 0]], []).positions.length, 0);
});

test('stageAlong: 0 before the machine, 1 past all stations, (k + 1) / n between station k and k + 1', () => {
  const stations = [0, 4, 8, 12, 16];
  const n = stations.length;
  const feed = (travel) => ({ length: 20, travel, stations });
  assert.equal(stageAlong(20, feed(-5)), 0, 'leading edge not yet at the first station');
  assert.equal(stageAlong(0, feed(-5)), 0);
  assert.equal(stageAlong(20, feed(30)), 1, 'leading edge past all five stations');
  assert.equal(stageAlong(0, feed(30)), 3 / 5, 'the trailing end is between station 2 and 3');
  assert.equal(stageAlong(20, feed(0)), 1 / n, 'the leading edge has just reached the first station');
  for (let k = 0; k < n; k++) {
    const mid = stations[k] + 1;
    assert.equal(stageAlong(20, feed(mid)), (k + 1) / n, `between station ${k} and ${k + 1}`);
  }
  assert.equal(stageAlong(20, feed(6)), 0.4);
  assert.equal(stageAlong(10, feed(6)), 0, 'half way back along the panel it has not reached the machine');
  assert.equal(stageAlong(20, { length: 20, travel: 5, stations: [] }), 0);
  // the stage never drops going toward the leading edge, and only takes the values k / n
  let last = 0;
  for (let x = 0; x <= 20; x += 0.5) {
    const s = stageAlong(x, feed(17));
    assert.ok(s >= last, `x = ${x}`);
    assert.ok(Math.abs(s * n - Math.round(s * n)) < 1e-12);
    last = s;
  }
  assert.equal(last, 1);
});

// ====================================================================== rolls
test('rolledPath: fed 0 is straight, fed pi R ends at (0, 2R), fed 2 pi R ends back at (0, 0)', () => {
  const R = 6;
  const length = 2 * Math.PI * R;
  const straight = rolledPath({ length, radius: R, fed: 0 });
  assert.ok(straight.every((p) => p[1] === 0), 'all on the entry line');
  nearPt(straight[0], [-length, 0], 1e-9);
  nearPt(straight[straight.length - 1], [0, 0], 1e-12);
  near(polyLength(straight), length, 1e-9);
  const half = rolledPath({ length, radius: R, fed: Math.PI * R });
  nearPt(half[half.length - 1], [0, 2 * R], 1e-6);
  const full = rolledPath({ length, radius: R, fed: 2 * Math.PI * R });
  nearPt(full[full.length - 1], [0, 0], 1e-6);
  const quarter = rolledPath({ length, radius: R, fed: (Math.PI / 2) * R });
  nearPt(quarter[quarter.length - 1], [R, R], 1e-6);
});

test('rolledPath: the polyline adds up to the length, samples are 0.25 apart at most, the fed part is on the circle', () => {
  for (const [R, fraction] of [[6, 0.37], [6, 1], [1.5, 1], [20, 0.6], [0.5, 0.8]]) {
    const length = 2 * Math.PI * R * 1.02; // a little more than a full turn: the seam allowance
    const fed = length * fraction;
    const pts = rolledPath({ length, radius: R, fed });
    near(polyLength(pts), length, 0.01, `R ${R} fed ${fraction}: length `);
    for (let i = 1; i < pts.length; i++) {
      assert.ok(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) <= 0.25 + 1e-9, `R ${R}: gap ${i}`);
    }
    const pinch = pts.findIndex((p) => p[0] === 0 && p[1] === 0);
    assert.ok(pinch >= 0);
    for (let i = 0; i < pinch; i++) assert.ok(pts[i][0] < 0 && pts[i][1] === 0, 'unfed part is straight on the entry side');
    for (let i = pinch; i < pts.length; i++) near(Math.hypot(pts[i][0], pts[i][1] - R), R, 1e-9, 'on the curl ');
    nearPt(pts[0], fed < length ? [-(length - fed), 0] : [0, 0], 1e-9);
  }
  // fed is held to the strip length
  const over = rolledPath({ length: 30, radius: 6, fed: 500 });
  const exact = rolledPath({ length: 30, radius: 6, fed: 30 });
  assert.deepEqual(over, exact);
  assert.deepEqual(rolledPath({ length: 30, radius: 6, fed: -4 }), rolledPath({ length: 30, radius: 6, fed: 0 }));
  // no radius: the fed part runs straight on
  const flat = rolledPath({ length: 10, radius: 0, fed: 4 });
  nearPt(flat[0], [-6, 0]);
  nearPt(flat[flat.length - 1], [4, 0]);
  assert.ok(flat.every((p) => p[1] === 0));
});

test('backRollFor: tangent to the outside of the curl 30 degrees past the pinch', () => {
  for (const R of [3, 6, 12.5]) {
    const back = backRollFor(R);
    const r = FORMING.rolls.backDiameter / 2;
    const C = [0, R]; // the curl's centre
    near(Math.hypot(back.x - C[0], back.z - C[1]), R + r, 1e-9, `R ${R}: R + d/2 from the curl centre `);
    near(back.x, (R + r) * Math.sin(Math.PI / 6), 1e-9, 'x ');
    near(back.z, R - (R + r) * Math.cos(Math.PI / 6), 1e-9, 'z ');
    // it touches the strip at s = R * 30 degrees, on the line from the curl centre through that point
    const contact = [R * Math.sin(Math.PI / 6), R * (1 - Math.cos(Math.PI / 6))];
    near(Math.hypot(back.x - contact[0], back.z - contact[1]), r, 1e-9, 'distance to the contact point ');
    // no point of the curled strip comes closer than the roll's radius, and one comes (nearly) that close
    const curl = rolledPath({ length: 2 * Math.PI * R, radius: R, fed: 2 * Math.PI * R });
    const gaps = curl.map((p) => Math.hypot(back.x - p[0], back.z - p[1]));
    assert.ok(Math.min(...gaps) >= r - 1e-9, 'the roll does not cut into the strip');
    assert.ok(Math.min(...gaps) <= r + 0.01, 'the roll touches the strip');
  }
  // rolls given by the caller: its own diameter and angle
  const custom = backRollFor(8, { backDiameter: 4, backAngle: 45 });
  near(custom.x, 10 * Math.sin(Math.PI / 4), 1e-9);
  near(custom.z, 8 - 10 * Math.cos(Math.PI / 4), 1e-9);
  // a roll set without an angle uses the default one
  nearPt([backRollFor(8, { backDiameter: 4 }).x, backRollFor(8, { backDiameter: 4 }).z], [10 * 0.5, 8 - 10 * Math.cos(Math.PI / 6)], 1e-9);
});

test('roundBlank: pi (D + T) plus the seam allowance', () => {
  near(roundBlank(12, { T: 0.024 }), Math.PI * 12.024, 1e-9);
  near(roundBlank(12), Math.PI * 12.024, 1e-9, 'default T ');
  near(roundBlank(12, { T: 0.024, seam: 0.75 }), Math.PI * 12.024 + 0.75, 1e-9);
  near(roundBlank(8, { T: 0.0276, seam: 1 }), Math.PI * 8.0276 + 1, 1e-9);
});

// ====================================================================== pins and spots
const uniq = (list) => [...new Set(list.map((v) => Math.round(v * 1e9) / 1e9))].sort((a, b) => a - b);
const gaps = (list) => list.slice(1).map((v, i) => v - list[i]);

test('pinLayout: 48 x 60 has a row within 3 of each edge, spacing at most 12 across and 18 along, symmetric', () => {
  const pins = pinLayout({ width: 48, length: 60 });
  const xs = uniq(pins.map((p) => p[0]));
  const ys = uniq(pins.map((p) => p[1]));
  assert.deepEqual(xs, [3, 13.5, 24, 34.5, 45]);
  assert.deepEqual(ys, [3, 21, 39, 57]);
  assert.equal(pins.length, xs.length * ys.length);
  assert.ok(xs[0] <= 3 && 48 - xs[xs.length - 1] <= 3, 'across: first row within 3 of each edge');
  assert.ok(ys[0] <= 3 && 60 - ys[ys.length - 1] <= 3, 'along: first row within 3 of each end');
  for (const g of gaps(xs)) assert.ok(g <= 12 + 1e-9, `across gap ${g}`);
  for (const g of gaps(ys)) assert.ok(g <= 18 + 1e-9, `along gap ${g}`);
  // symmetric both ways
  const key = (p) => `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)}`;
  const set = new Set(pins.map(key));
  for (const [x, y] of pins) {
    assert.ok(set.has(key([48 - x, y])), `mirror across of ${x},${y}`);
    assert.ok(set.has(key([x, 60 - y])), `mirror along of ${x},${y}`);
  }
  // row by row: x runs fastest, y steps along the panel
  assert.deepEqual(pins.slice(0, 6).map((p) => p[1]), [3, 3, 3, 3, 3, 21]);
  assert.deepEqual(pins.slice(0, 5).map((p) => p[0]), xs);
  assert.deepEqual(pinLayout({ width: 48, length: 60 }, FORMING.pins), pins);
});

test('pinLayout: a small 10 x 10 panel still gets a pin in every corner region, a tiny one gets one in the middle', () => {
  const small = pinLayout({ width: 10, length: 10 });
  assert.deepEqual(small, [[3, 3], [7, 3], [3, 7], [7, 7]]);
  for (const cx of [0, 10]) {
    for (const cy of [0, 10]) {
      assert.ok(small.some(([x, y]) => Math.abs(x - cx) <= 3 && Math.abs(y - cy) <= 3), `corner ${cx},${cy}`);
    }
  }
  assert.deepEqual(pinLayout({ width: 5, length: 4 }), [[2.5, 2]]);
  assert.deepEqual(pinLayout({ width: 6, length: 6 }), [[3, 3]]);
  // a custom rule: first row 2 from the edge, 6 across, 9 along
  const custom = pinLayout({ width: 20, length: 30 }, { edge: 2, across: 6, along: 9 });
  assert.deepEqual(uniq(custom.map((p) => p[0])).map((v) => Math.round(v * 1e3) / 1e3), [2, 7.333, 12.667, 18]);
  assert.equal(custom.length, 4 * 4);
  // the maximums hold for every size
  for (let w = 1; w <= 200; w += 7.3) {
    for (let l = 1; l <= 200; l += 11.9) {
      const p = pinLayout({ width: w, length: l });
      const px = uniq(p.map((q) => q[0]));
      const py = uniq(p.map((q) => q[1]));
      assert.ok(px[0] <= 3 + 1e-9 && w - px[px.length - 1] <= 3 + 1e-9, `${w} x ${l}: edges across`);
      assert.ok(py[0] <= 3 + 1e-9 && l - py[py.length - 1] <= 3 + 1e-9, `${w} x ${l}: edges along`);
      for (const g of gaps(px)) assert.ok(g <= 12 + 1e-9, `${w} x ${l}: across ${g}`);
      for (const g of gaps(py)) assert.ok(g <= 18 + 1e-9, `${w} x ${l}: along ${g}`);
    }
  }
});

test('spotLayout: a 20 in straight seam has its first and last weld 0.75 from the ends, an even pitch of at most 2', () => {
  const spots = spotLayout([[0, 0, 0], [20, 0, 0]]);
  assert.equal(spots.length, 11);
  nearPt(spots[0], [0.75, 0, 0]);
  nearPt(spots[10], [19.25, 0, 0]);
  const pitch = gaps(spots.map((p) => p[0]));
  for (const g of pitch) {
    assert.ok(g <= 2 + 1e-12, `pitch ${g}`);
    near(g, 1.85, 1e-9, 'even pitch ');
  }
  // 2D points are read with z = 0, and a seam in a different place keeps its offsets
  const flat = spotLayout([[5, 5], [5, 25]]);
  assert.equal(flat.length, 11);
  nearPt(flat[0], [5, 5.75, 0]);
  nearPt(flat[10], [5, 24.25, 0]);
  // rule given by the caller
  const tight = spotLayout([[0, 0, 0], [10, 0, 0]], { pitch: 1, end: 0.5 });
  assert.equal(tight.length, 10);
  near(tight[1][0] - tight[0][0], 1, 1e-9);
  // short seams: one weld in the middle, never an end distance broken
  assert.deepEqual(spotLayout([[0, 0, 0], [1, 0, 0]]), [[0.5, 0, 0]]);
  assert.deepEqual(spotLayout([[0, 0, 0], [1.5, 0, 0]]), [[0.75, 0, 0]]);
  const two = spotLayout([[0, 0, 0], [1.6, 0, 0]]);
  assert.equal(two.length, 2);
  near(two[1][0] - two[0][0], 0.1, 1e-9);
  assert.deepEqual(spotLayout([]), []);
});

test('spotLayout: along a bent seam in 3D the welds follow the seam and the pitch is measured along it', () => {
  const seam = [[0, 0, 0], [10, 0, 0], [10, 0, 10]]; // 20 in long, one corner in the middle
  const spots = spotLayout(seam);
  assert.equal(spots.length, 11);
  nearPt(spots[0], [0.75, 0, 0]);
  nearPt(spots[5], [10, 0, 0], 1e-9, 'a weld sits on the corner ');
  nearPt(spots[10], [10, 0, 19.25 - 10]);
  for (let i = 1; i < spots.length; i++) {
    const g = Math.hypot(...spots[i].map((v, c) => v - spots[i - 1][c]));
    assert.ok(g <= 1.85 + 1e-9);
  }
  // a seam doubled back on itself is not shortened by a repeated point
  const dup = spotLayout([[0, 0, 0], [0, 0, 0], [20, 0, 0]]);
  assert.equal(dup.length, 11);
});

// ====================================================================== gun path
test('resamplePath: legs are cut into equal pieces of at most the step and every corner stays a sample', () => {
  const line = resamplePath([[0, 0, 0], [10, 0, 0]]);
  assert.equal(line.points.length, 41);
  assert.equal(line.length, 10);
  assert.equal(line.s[0], 0);
  assert.equal(line.s[40], 10);
  for (const g of gaps(line.s)) near(g, 0.25, 1e-9);
  const bent = resamplePath([[0, 0], [10, 0], [10, 5.1]], 0.25);
  near(bent.length, 15.1, 1e-9);
  assert.ok(bent.points.some((p) => p[0] === 10 && p[1] === 0 && p[2] === 0), 'the corner is a sample');
  nearPt(bent.points[bent.points.length - 1], [10, 5.1, 0]);
  assert.equal(bent.points.length, bent.s.length);
  for (let i = 1; i < bent.points.length; i++) {
    const g = Math.hypot(...bent.points[i].map((v, c) => v - bent.points[i - 1][c]));
    assert.ok(g <= 0.25 + 1e-9, `gap ${i} = ${g}`);
    near(bent.s[i] - bent.s[i - 1], g, 1e-9, `running length ${i} `);
  }
  // a coarser step, and a path that is a single point
  assert.equal(resamplePath([[0, 0, 0], [10, 0, 0]], 2).points.length, 6);
  assert.deepEqual(resamplePath([[3, 4, 5]]), { points: [[3, 4, 5]], s: [0], length: 0 });
  assert.deepEqual(resamplePath([]), { points: [], s: [], length: 0 });
  // the input is left alone
  const input = [[0, 0, 0], [1, 0, 0]];
  resamplePath(input).points[0][0] = 99;
  assert.deepEqual(input, [[0, 0, 0], [1, 0, 0]]);
});

test('gunAt: at t = length / speed * 60 the gun is at the end (done), halfway in between it is at the middle', () => {
  const path = resamplePath([[0, 0, 0], [10, 0, 0], [10, 5, 0]], 0.25); // 15 in
  const speed = 12; // in/min
  const full = path.length / speed * 60;
  assert.equal(full, 75);
  const end = gunAt(path, full, speed);
  assert.equal(end.done, true);
  nearPt(end.at, [10, 5, 0]);
  near(end.s, 15, 1e-9);
  const mid = gunAt(path, full / 2, speed);
  assert.equal(mid.done, false);
  near(mid.s, 7.5, 1e-9);
  nearPt(mid.at, [7.5, 0, 0]);
  // on the second leg: 12 in along is 2 in up from the corner (t = 60 s at 12 in/min is 12 in)
  nearPt(gunAt(path, 60, speed).at, [10, 2, 0], 1e-9);
  nearPt(gunAt(path, 50, speed).at, [10, 0, 0], 1e-9, 'at the corner ');
  // before the start, past the end, and not moving
  const start = gunAt(path, 0, speed);
  nearPt(start.at, [0, 0, 0]);
  assert.equal(start.done, false);
  assert.equal(gunAt(path, -10, speed).s, 0);
  const past = gunAt(path, 500, speed);
  assert.equal(past.done, true);
  nearPt(past.at, [10, 5, 0]);
  assert.equal(past.s, 15);
  assert.equal(gunAt(path, 30, 0).done, false);
  assert.equal(gunAt(path, 30, 0).s, 0);
  // a path with no points
  assert.equal(gunAt({ points: [], s: [], length: 0 }, 1, 10).done, true);
  // the gun walks the true seam: every position is on the polyline
  for (let t = 0; t <= 75; t += 2.5) {
    const [x, y, z] = gunAt(path, t, speed).at;
    assert.ok((Math.abs(y) < 1e-9 && x <= 10 + 1e-9) || (Math.abs(x - 10) < 1e-9 && y <= 5 + 1e-9), `t = ${t}`);
    assert.equal(z, 0);
  }
});

// ====================================================================== the machines together
test('a panel through the Pittsburgh machine: every row of the swept ribbon has the same points, the stage steps along the panel', () => {
  const panel = { width: 24, T: 0.0276 };
  const edges = { left: 'male-edge', right: 'pittsburgh' };
  const beads = [{ y: 8 }, { y: 14 }];
  const stations = [0, 6, 12, 18];
  const length = 48;
  for (const travel of [-3, 10, 30, 52, 90]) {
    const sectionAt = (x) => {
      const stage = stageAlong(x, { length, travel, stations });
      return addBeads(panelSection(panel, edges, { left: stage, right: stage }), beads, stage);
    };
    const xs = Array.from({ length: 13 }, (_, k) => k * 4);
    const mesh = sweepSection(sectionAt, xs);
    assert.equal(mesh.rows, 13);
    // 2 points on the male edge + 6 on the Pittsburgh + 4 for each of the 2 beads
    assert.equal(mesh.cols, 2 + 6 + 2 * 4, `travel ${travel}: points per row`);
    assert.equal(mesh.positions.length, mesh.rows * mesh.cols * 3);
    assert.equal(mesh.indices.length, (mesh.rows - 1) * (mesh.cols - 1) * 6);
    assert.ok(Array.from(mesh.positions).every(Number.isFinite), 'no NaN in the mesh');
  }
  // fully through: the same finished section everywhere; not yet in: a flat blank with its beads still level
  const done = (x) => stageAlong(x, { length, travel: 90, stations });
  assert.equal(done(0), 1);
  const blank = panelSection(panel, edges, { left: 0, right: 0 });
  nearPt(blank[0], [0, 0], 1e-9);
  nearPt(blank[blank.length - 1], [24, 0], 1e-9);
  const finished = addBeads(panelSection(panel, edges, { left: 1, right: 1 }), beads, 1);
  near(Math.min(...finished.map((p) => p[1])), -0.125, 1e-12);
  near(Math.max(...finished.map((p) => p[1])), 0.4375, 1e-9, 'the Pittsburgh lip is the highest point ');
});

test('a round through the rolls: the curl closes as the strip is fed and the back roll keeps its distance', () => {
  const D = 12;
  const length = roundBlank(D, { T: 0.024, seam: 0.5 });
  const R = (D + 0.024) / 2;
  let lastEnd = null;
  for (let fed = 0; fed <= length + 1e-9; fed += length / 8) {
    const pts = rolledPath({ length, radius: R, fed });
    near(polyLength(pts), length, 0.01, `fed ${fed.toFixed(2)} `);
    lastEnd = pts[pts.length - 1];
  }
  // the whole blank fed: a full turn plus the seam allowance, the end has gone past the start by 0.5 around the circle
  const s = length - 2 * Math.PI * R;
  near(s, 0.5, 1e-9);
  nearPt(lastEnd, [R * Math.sin(length / R), R * (1 - Math.cos(length / R))], 1e-6);
  const back = backRollFor(R);
  near(Math.hypot(back.x, back.z - R), R + 1.25, 1e-9);
});
