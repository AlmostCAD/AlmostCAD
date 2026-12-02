// Tests for the SHOP joining simulations' pure helpers: src/shop/sims/shear.js, weld.js, spot.js, pins.js
// (what each plans, times, checks and where it puts things; the 3D drawing and the panels are looked at in the browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as shear from '../src/shop/sims/shear.js';
import * as weld from '../src/shop/sims/weld.js';
import * as spot from '../src/shop/sims/spot.js';
import * as pins from '../src/shop/sims/pins.js';
import { prepareFold, foldMesh } from '../src/shop/fold.js';
import { buildMachine, machineDefaults } from '../src/shop/models.js';
import { FORMING } from '../src/shop/forming.js';

const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const nearArr = (p, q, tol, what = '') => { assert.equal(p.length, q.length, `${what} length`); p.forEach((v, i) => near(v, q[i], tol, `${what}[${i}]`)); };
const inch = (v) => `${+v.toFixed(3)}"`;
const dec = (v) => v.toFixed(4);

// ---------------------------------------------------------------- the four simulations' static fields
test('each simulation keeps its id, title, machine type, run label and a tip, and its job-flow speed', () => {
  const rows = [[shear.ShearSim, 'shear', 'SHEAR', 'shear', 'Shear a Blank', 4], [weld.WeldSim, 'weld', 'WELDING', 'weldTable', 'Weld the Seams', 16],
    [spot.SpotSim, 'spot', 'SPOT WELDING', 'spotWelder', 'Spot Weld a Seam', 4], [pins.PinsSim, 'pins', 'PIN SPOTTER', 'pinSpotter', 'Pin a Panel', 16]];
  for (const [S, id, title, type, run, flow] of rows) {
    assert.equal(S.id, id);
    assert.equal(S.title, title);
    assert.deepEqual(S.types, [type]);
    assert.equal(S.runLabel, run);
    assert.ok(typeof S.tip === 'string' && S.tip.length > 40 && /\.$/.test(S.tip), `${id} tip: ${S.tip}`);
    assert.equal(Object.getOwnPropertyDescriptor(S.prototype, 'flowSpeed').get(), flow, `${id} flowSpeed`);
  }
});

// ---------------------------------------------------------------- shear
test('shear: the sheet a blank is cut from is the smallest standard one with a squaring strip, never a strip wider than the gauge reaches', () => {
  assert.deepEqual([20, 24, 36, 48, 60, 130].map((v) => shear.stockSize(v)), [24, 30, 48, 60, 72, 144]);
  assert.equal(shear.stockSize(150), 151);                         // no standard sheet: the blank plus a strip of the least trim each side
  assert.equal(shear.stockSize(60, { reach: 5 }), 61);             // 72 would leave a 12 strip: wider than a 5 gauge
  assert.equal(shear.stockSize(35.5), 36);                         // exactly the least trim
  assert.equal(shear.stockSize(35.6), 48);
});

test('shear: the sample 36 x 48 blank is two squaring cuts of a 48 x 60 sheet, 12 in strips', () => {
  const p = shear.shearPlan({ blank: [36, 48] });
  assert.deepEqual(p.sheet, { w: 48, l: 60 });
  assert.deepEqual(p.cuts, [{ n: 1, gauge: 12, along: 60, from: 48, keep: 36 }, { n: 2, gauge: 12, along: 36, from: 60, keep: 48 }]);
  assert.equal(p.swapped, false);
  assert.deepEqual(shear.shearPlan({ blank: [0, 5] }).blank, { a: 0.0625, b: 5 });      // never a zero size
});

test('shear: the plan takes the other order of sizes when that keeps the longest cut inside a short blade', () => {
  const p = shear.shearPlan({ blank: [36, 48], blade: 48 });
  assert.equal(p.swapped, true);
  assert.deepEqual(p.blank, { a: 48, b: 36 });
  assert.deepEqual(p.sheet, { w: 60, l: 48 });
  assert.equal(Math.max(...p.cuts.map((c) => c.along)), 48);
  assert.equal(shear.shearPlan({ blank: [36, 48], blade: 120 }).swapped, false);
});

test('shear: the timeline is two cuts of about four seconds and a pause, Step lands on each cut', () => {
  const tl = shear.shearTimeline();
  near(tl.total, 9.25, 1e-9);
  assert.deepEqual(tl.marks, [{ t: 0, label: 'Cut 1' }, { t: 4, label: 'Cut 2' }]);
  assert.equal(tl.segs.length, 17);
  tl.segs.forEach((s, i) => { if (i) near(s.t0, tl.segs[i - 1].t1, 1e-12, `seg ${i} starts where the last ended`); });
  assert.deepEqual(tl.segs.slice(0, 3).map((s) => `${s.cut}:${s.ph}`), ['1:gauge', '1:feed', '1:clamp']);
  assert.equal(tl.segs[8].ph, 'turn');
  assert.equal(tl.segs[16].ph, 'end');
});

test('shear: the blade cuts from the low end when it is down to the sheet, to the high end when that is', () => {
  const r = shear.bladeRange({ open: 10, closed: -4, rise: 3, T: 0.5 });
  near(r.fs, 9.5 / 14, 1e-12);
  near(r.fe, 12.5 / 14, 1e-12);
  assert.ok(r.fs < r.fe && r.fe < 1);
});

// the real generic shear: the blade's heights at the top and bottom of its stroke, as the sim reads them off the machine
function shearGeo(T, rest = 20) {
  const m = buildMachine('shear', machineDefaults('shear')), f = m.frames.blade;
  const low = (k) => { m.set({ blade: k }); return m.parts.blade.position.z - f.z - f.rise / 2; };
  const L = m.params.length;
  return { L, xl: -L / 2 + shear.SHEAR.edge, e0: -shear.SHEAR.feedIn, rest, open: low(0), closed: low(1), rise: f.rise, T };
}

test('shear: the back gauge goes to the first strip, the sheet slides to the stops, is clamped and cut at the blade line', () => {
  const p = shear.shearPlan({ blank: [36, 48] }), tl = shear.shearTimeline(), geo = shearGeo(0.0396), at = (t) => shear.shearAt(p, tl, geo, t);
  let a = at(0);
  assert.equal(a.bgY, 20); assert.equal(a.hold, 0); assert.equal(a.blade, 0); assert.equal(a.cut, 1);
  nearArr([a.work.x, a.work.y, a.work.su, a.work.sv], [-26, -38, 60, 36], 1e-9, 'the sheet waits in front, the blank 36 deep');
  assert.deepEqual([a.trims[0].su, a.trims[0].sv, a.trims[0].op, a.trims[1]], [60, 12, 1, null]);
  assert.equal(a.line.on, false);
  assert.equal(at(0.55).bgY, 12);                                       // the gauge is at the strip's width when its phase ends
  a = at(1.1);
  near(a.work.y, -18, 1e-9, 'the blank ends on the blade line'); near(a.work.y + a.work.sv / 2, 0, 1e-9);
  assert.equal(at(1.4).hold, 1);
  a = at(2.0);
  assert.equal(a.line.on, true);
  near(a.front, -30, 1e-6, 'the cut has run 26 in along the blade by the quarter of the stroke');
  near(a.line.x1, a.front, 1e-9);
  a = at(3.3);
  assert.ok(a.trims[0].op < 0.2 && a.trims[0].tilt > 1, 'the strip is dropping behind the blade, fading');
  assert.equal(at(3.5).trims[0].op, 0);
});

test('shear: the piece turns a quarter turn and the second cut squares the other size; the blank is what is left', () => {
  const p = shear.shearPlan({ blank: [36, 48] }), tl = shear.shearTimeline(), geo = shearGeo(0.0396), at = (t) => shear.shearAt(p, tl, geo, t);
  assert.equal(at(3.99).cut, 1); assert.equal(at(4).cut, 2);
  const turn = at(5.1);
  near(turn.work.rot, Math.PI / 2, 1e-9);
  const end = at(tl.total);
  nearArr([end.work.su, end.work.sv], [48, 36], 1e-9, 'the blank 36 x 48 (turned)');
  assert.deepEqual([end.trims[0].op, end.trims[1].op, end.hold, end.blade], [0, 0, 0, 0]);
  assert.equal(end.bgY, 12);
  assert.equal(at(tl.total + 5).work.su, 48);                          // past the end it stays at the end
});

test('shear: nothing jumps between two frames (the gauge, the hold-downs, the blade, the sheet)', () => {
  const p = shear.shearPlan({ blank: [36, 48] }), tl = shear.shearTimeline(), geo = shearGeo(0.0396), dt = 0.01;
  let prev = shear.shearAt(p, tl, geo, 0), worst = { blade: 0, hold: 0, bg: 0, pos: 0 };
  for (let t = dt; t <= tl.total + 1e-9; t += dt) {
    const a = shear.shearAt(p, tl, geo, t);
    worst.blade = Math.max(worst.blade, Math.abs(a.blade - prev.blade)); worst.hold = Math.max(worst.hold, Math.abs(a.hold - prev.hold));
    worst.bg = Math.max(worst.bg, Math.abs(a.bgY - prev.bgY));
    if (a.cut === prev.cut) worst.pos = Math.max(worst.pos, Math.hypot(a.work.x - prev.work.x, a.work.y - prev.work.y));
    prev = a;
  }
  assert.ok(worst.blade < 0.06 && worst.hold < 0.1 && worst.bg < 0.25 && worst.pos < 0.6, JSON.stringify(worst));
});

test('shear: the checks put the longest cut against the blade, the thickness against what the shear is rated for, and the gauge for each cut', () => {
  const p = shear.shearPlan({ blank: [36, 48] }), base = { plan: p, T: 0.0396, cls: 'mild', blade: 120, rated: null, label: '20 ga galvanized', fmt: inch, dec };
  let c = shear.shearChecks(base);
  assert.deepEqual(c.map((x) => x.key), ['length', 'thickness', 'gauge1', 'gauge2']);
  assert.deepEqual([c[0].sev, c[0].cut, c[0].text], ['ok', 1, 'The longest cut is 60": the blade is 120"']);
  assert.equal(c[1].sev, 'info');
  assert.match(c[1].text, /^20 ga galvanized \(0\.0396\): enter the thickness/);
  assert.equal(c[2].text, 'Cut 1: back gauge at 12", the sheet\'s 48" down to 36"');
  assert.equal(c[3].text, 'Cut 2: back gauge at 12", the sheet\'s 60" down to 48"');
  c = shear.shearChecks({ ...base, blade: 48 });
  assert.deepEqual([c[0].sev, c[0].text], ['error', 'Cut 1 runs 60": longer than the 48" blade']);
  c = shear.shearChecks({ ...base, T: 0.0598, rated: 0.25, label: '16 ga' });
  assert.deepEqual([c[1].sev, c[1].text], ['ok', '16 ga (0.0598): this shear cuts up to 0.2500']);
  c = shear.shearChecks({ ...base, T: 0.0598, rated: 0.0396, label: '16 ga' });
  assert.deepEqual([c[1].sev, c[1].text], ['error', '16 ga (0.0598) is thicker than this shear cuts: 0.0396']);
  c = shear.shearChecks({ ...base, T: 0.0598, rated: 0.0598, cls: 'stainless', label: '16 ga stainless' });   // stainless takes less than mild
  assert.deepEqual([c[1].sev, c[1].text], ['error', '16 ga stainless (0.0598) is thicker than this shear cuts: 0.0449']);
});

// ---------------------------------------------------------------- weld: the seams
const WT = 0.036, WR = 0.036, WK = 0.44;                          // the sheet, bend radius and k-factor of the folded test blank
const baOf = (deg) => (deg * Math.PI) / 180 * (WR + WK * WT);
function vBend(x0, y0, y1, { angle = 90, up = true, swap = false } = {}) {
  const ba = baOf(angle), a = [[x0, y0], [x0, y1]], b = [[x0 + ba, y0], [x0 + ba, y1]];
  return { angle, radius: WR, kFactor: WK, ba, up, start: swap ? b : a, end: swap ? a : b, center: [[x0 + ba / 2, y0], [x0 + ba / 2, y1]], length: Math.abs(y1 - y0) };
}
function hBend(y0, x0, x1, { angle = 90, up = true, swap = false } = {}) {
  const ba = baOf(angle), a = [[x0, y0], [x1, y0]], b = [[x0, y0 + ba], [x1, y0 + ba]];
  return { angle, radius: WR, kFactor: WK, ba, up, start: swap ? b : a, end: swap ? a : b, center: [[x0, y0 + ba / 2], [x1, y0 + ba / 2]], length: Math.abs(x1 - x0) };
}
// a 6 x 4 base with four flanges 1.5 high, the corners notched (the corner seams are where two flanges meet)
function boxFlat({ up = true } = {}) {
  const ba = baOf(90), e = ba + 1.5;
  return {
    outer: [[0, -e], [6, -e], [6, 0], [6 + e, 0], [6 + e, 4], [6, 4], [6, 4 + e], [0, 4 + e], [0, 4], [-e, 4], [-e, 0], [0, 0]],
    holes: [], T: WT, stationary: [3, 2],
    bends: [vBend(-ba, 0, 4, { swap: true, up }), vBend(6, 0, 4, { up }), hBend(-ba, 0, 6, { swap: true, up }), hBend(4, 0, 6, { up })],
  };
}

test('weld: the distance between two segments in space', () => {
  near(weld.segDistance([0, 0, 0], [10, 0, 0], [0, 3, 0], [10, 3, 0]), 3, 1e-12);         // parallel
  near(weld.segDistance([0, 0, 0], [10, 0, 0], [5, -5, 2], [5, 5, 2]), 2, 1e-12);         // crossing over, 2 above
  near(weld.segDistance([0, 0, 0], [1, 0, 0], [3, 0, 0], [5, 0, 0]), 2, 1e-12);           // in line, end to end
  near(weld.segDistance([0, 0, 0], [0, 0, 0], [-2, 3, 0], [2, 3, 0]), 3, 1e-12);          // a point and a segment
  near(weld.segDistance([1, 1, 1], [1, 1, 1], [4, 5, 1], [4, 5, 1]), 5, 1e-12);           // two points
});

test('weld: a folded box has a seam in each of its four corners, 1.5 long, found from the folded mesh', () => {
  const m = prepareFold(boxFlat()), res = foldMesh(m, [90, 90, 90, 90]), seams = weld.findSeams(m, res);
  assert.equal(seams.length, 4);
  seams.forEach((s) => near(s.len, 1.5, 1e-6, 'seam length'));
  // the panels by where they lie in the flat (their numbers follow the triangulation, not the part)
  const side = (id) => { const [x, y] = m.panels[id].centroid; return x > 6 ? 'right' : x < 0 ? 'left' : y > 4 ? 'back' : y < 0 ? 'front' : 'base'; };
  assert.deepEqual(seams.map((s) => s.panels.map(side).sort().join('+')), ['front+right', 'back+right', 'back+left', 'front+left']); // round the part
  nearArr(seams[0].a, [6.027, -0.027, 0.036], 1e-3, 'the first seam starts at the base');
  nearArr(seams[0].b, [6.027, -0.027, 1.536], 1e-3, 'and runs up the corner');
  nearArr(seams[2].a, [-0.027, 4.027, 0.036], 1e-3, 'the back left');
});

test('weld: two flange edges are a seam within 1.5 sheet thicknesses; short seams and flat parts have none', () => {
  const m = prepareFold(boxFlat()), res = foldMesh(m, [90, 90, 90, 90]);
  assert.equal(weld.findSeams(m, res, { gap: 1.4 }).length, 0);
  assert.equal(weld.findSeams(m, res, { gap: 1.5 }).length, 4);
  assert.equal(weld.findSeams(m, res, { gap: 3 }).length, 4);
  assert.equal(weld.findSeams(m, res, { minLen: 2 }).length, 0);
  assert.equal(weld.findSeams(m, res, { minLen: 1.49 }).length, 4);
  assert.equal(weld.findSeams(m, foldMesh(m, [0, 0, 0, 0])).length, 0);
});

test('weld: a part folded the other way stands on the table turned over, the same size, its points above the table', () => {
  for (const up of [true, false]) {
    const m = prepareFold(boxFlat({ up })), res = foldMesh(m, [90, 90, 90, 90]), fr = weld.restFrame(res.points, WT);
    assert.equal(fr.flip, !up);
    nearArr([fr.size.x, fr.size.y, fr.size.z], [6.144, 4.144, 1.572], 1e-3, 'size');
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < res.points.length; i += 3) {
      const q = fr.to([res.points[i], res.points[i + 1], res.points[i + 2]]);
      lo = Math.min(lo, q[2]); hi = Math.max(hi, q[2]);
      assert.ok(Math.abs(q[0]) <= fr.size.x / 2 + 1e-6 && Math.abs(q[1]) <= fr.size.y / 2 + 1e-6, 'centred');
    }
    near(lo, 0, 1e-6, 'the underside on the table'); near(hi, fr.size.z, 1e-6, 'the top');
    assert.equal(weld.findSeams(m, res).length, 4);
  }
});

test('weld: a duct fitting\'s box from its sizes; a missing length is the sample\'s; no sizes, no box', () => {
  assert.deepEqual(weld.ductSizes({ duct: { v: { W: 24, D: 12, L: 48 }, def: { family: 'rect' } } }), { round: false, W: 24, D: 12, L: 48, lengthGiven: true });
  assert.deepEqual(weld.ductSizes({ duct: { v: { W: 24, D: 12 }, def: {} } }), { round: false, W: 24, D: 12, L: weld.WELD.sample.L, lengthGiven: false });
  assert.deepEqual(weld.ductSizes({ duct: { v: { dia: 10, L: 30 }, def: { family: 'round' } } }), { round: true, dia: 10, W: 10, D: 10, L: 30, lengthGiven: true });
  assert.equal(weld.ductSizes({ duct: { v: { W: 24 }, def: {} } }), null);
  assert.equal(weld.ductSizes({ duct: { v: { L: 30 }, def: { family: 'round' } } }), null);
  assert.equal(weld.ductSizes({}), null);
});

// ---------------------------------------------------------------- weld: the welds of a duct
const r3 = (v) => +v.toFixed(3);

test('weld: a welded duct with TDC ends is four long seams (two on top, two after turning over) and a tack in each of the eight end corners', () => {
  const ops = weld.ductOps({ W: 24, D: 12, L: 48, welded: true, tdc: true });
  assert.equal(ops.length, 12);
  assert.deepEqual(ops.map((o) => `${o.kind}${o.pass}`), ['seam0', 'seam0', 'tack0', 'tack0', 'tack0', 'tack0', 'seam1', 'seam1', 'tack1', 'tack1', 'tack1', 'tack1']);
  assert.deepEqual([ops[0].a, ops[0].b, ops[0].len], [[-24, -12, 12], [24, -12, 12], 48]);          // the top corners first
  assert.deepEqual([ops[1].a, ops[1].b], [[24, 12, 12], [-24, 12, 12]]);                            // run back the way the last one ended
  assert.deepEqual([ops[6].a, ops[6].b], [[-24, -12, 0], [24, -12, 0]]);                            // after turning over: the corners that were underneath
  assert.deepEqual([ops[7].a, ops[7].b], [[24, 12, 0], [-24, 12, 0]]);
  nearArr(ops[0].n.map(r3), [0, -0.707, 0.707], 1e-9, 'out of the corner, up and to the front');
  nearArr(ops[6].n.map(r3), [0, -0.707, -0.707], 1e-9, 'turned over, the corner faces up the other way round');
  assert.deepEqual([ops[2].a, ops[2].b, ops[2].len], [[-24, -12, 12], [-24, -11, 12], 1]);
  nearArr(ops[2].n.map(r3), [-0.707, 0, 0.707], 1e-9, 'a tack faces out of the end');
  assert.deepEqual(ops.filter((o) => o.kind === 'tack').map((o) => o.pass), [0, 0, 0, 0, 1, 1, 1, 1]);
});

test('weld: a duct with locked seams and plain ends has nothing to weld; tacks are never longer than half the width', () => {
  assert.equal(weld.ductOps({ W: 24, D: 12, L: 48 }).length, 0);
  assert.equal(weld.ductOps({ W: 24, D: 12, L: 48, tdc: true }).length, 8);
  assert.equal(weld.ductOps({ W: 24, D: 12, L: 48, welded: true }).length, 4);
  assert.deepEqual([...new Set(weld.ductOps({ W: 1.5, D: 2, L: 10, tdc: true }).map((o) => o.len))], [0.75]);
});

test('weld: a round duct has one seam along its top when it is welded', () => {
  assert.deepEqual(weld.ductOps({ round: true, W: 10, D: 10, L: 30, welded: true }), [{ kind: 'seam', a: [-15, 0, 10], b: [15, 0, 10], len: 30, pass: 0, n: [0, 0, 1] }]);
  assert.equal(weld.ductOps({ round: true, W: 10, D: 10, L: 30 }).length, 0);
  assert.equal(weld.ductOps({ round: true, W: 10, D: 10, L: 30, tdc: true }).length, 0);
});

test('weld: a found seam is welded on the outside of the part, away from its middle', () => {
  const ops = weld.seamOps([{ a: [3, -2, 0], b: [3, -2, 1.5], len: 1.5, panels: [0, 4] }], { x: 6, y: 4, z: 1.5 });
  assert.equal(ops.length, 1);
  assert.deepEqual([ops[0].kind, ops[0].len, ops[0].pass], ['seam', 1.5, 0]);
  nearArr(ops[0].n, [3 / Math.hypot(3, 2), -2 / Math.hypot(3, 2), 0], 1e-12, 'out and to the front');
});

test('weld: a blob of bead every 0.3 in along a seam, fewer blobs a seam when the whole job is huge', () => {
  assert.deepEqual([weld.opBlobs({ len: 1 }, 0.3), weld.opBlobs({ len: 48 }, 0.3), weld.opBlobs({ len: 0.01 }, 0.3)], [4, 160, 1]);
  assert.equal(weld.beadStep(weld.ductOps({ W: 24, D: 12, L: 48, welded: true, tdc: true })), 0.3);
  assert.equal(weld.beadStep([{ len: 3000 }]), 0.5);
  assert.equal(weld.beadStep([{ len: 30000 }]), 5);
});

test('weld: a part fits the table top as it is, or turned a quarter turn, or hangs over', () => {
  const top = { x0: -36, x1: 36, y0: -20, y1: 20 };
  assert.deepEqual(weld.fitOn(top, { x: 24, y: 12 }), { fits: true, yaw: 0, over: { x: 0, y: 0 }, table: { x: 72, y: 40 } });
  assert.deepEqual(weld.fitOn(top, { x: 40, y: 72 }), { fits: true, yaw: Math.PI / 2, over: { x: 0, y: 0 }, table: { x: 72, y: 40 } });
  assert.deepEqual(weld.fitOn(top, { x: 100, y: 12 }), { fits: false, yaw: 0, over: { x: 28, y: 0 }, table: { x: 72, y: 40 } });
});

test('weld: a point of the part on the machine: set down, lifted, turned over about its length axis, turned about z', () => {
  const place = { x: 10, y: 5, z: 35, yaw: 0, c: [0, 0, 6] }, p = [3, 2, 12];
  nearArr(weld.onTable(place, p), [13, 7, 47], 1e-12);
  nearArr(weld.onTable(place, p, Math.PI), [13, 3, 35], 1e-9, 'turned over: the top is on the table');
  nearArr(weld.onTable(place, p, 0, 1.5), [13, 7, 48.5], 1e-12, 'lifted');
  nearArr(weld.onTable({ ...place, yaw: Math.PI / 2 }, p), [8, 8, 47], 1e-9, 'a quarter turn about z');
});

test('weld: turning over rolls half a turn and lifts the part so its lowest corner just clears the table', () => {
  const size = { x: 48, y: 24, z: 12 }, place = { x: 0, y: 0, z: 0, yaw: 0, c: [0, 0, 6] };
  assert.deepEqual([weld.turnPose(size, 0).roll, weld.turnPose(size, 0).dz], [0, 0]);
  near(weld.turnPose(size, 1).roll, Math.PI, 1e-12); near(weld.turnPose(size, 1).dz, 0, 1e-9);
  near(weld.turnPose(size, 0.5).roll, Math.PI / 2, 1e-12); near(weld.turnPose(size, 0.5).dz, 8, 1e-9);   // on its edge: half the width, less half the depth, plus the lift
  near(weld.turnPose(size, 0.25).dz, 6.3625, 1e-3);
  for (let u = 0; u <= 1.0001; u += 0.05) {
    const { roll, dz } = weld.turnPose(size, u);
    const low = Math.min(...[[0, -12, 0], [0, 12, 0], [0, -12, 12], [0, 12, 12]].map((c) => weld.onTable(place, c, roll, dz)[2]));
    near(low, weld.WELD.turnLift * Math.sin(Math.PI * Math.min(u, 1)), 1e-9, `lowest corner at ${u}`);
  }
});

// ---------------------------------------------------------------- weld: the run and the checks
const park = [40, -10, 40];
const flatPlace = { x: 0, y: 0, z: 35, yaw: 0, c: [0, 0, 2.5] }, flatSize = { x: 15, y: 10, z: 5 };
const oneSeam = [{ kind: 'seam', a: [-7.5, 0, 5], b: [7.5, 0, 5], len: 15, pass: 0, n: [0, 0, 1] }];

test('weld: a run with nothing to weld is the part settling and the end pause', () => {
  const tl = weld.weldTimeline({ ops: [], place: flatPlace, size: flatSize, speed: 15, assemble: false, park });
  assert.deepEqual(tl.segs.map((s) => s.kind), ['settle', 'end']);
  near(tl.total, 2, 1e-12);
  assert.deepEqual(tl.marks, []);
});

test('weld: the gun travels a seam at the welding speed: 15 in at 15 in/min is a minute of arc', () => {
  const tl = weld.weldTimeline({ ops: oneSeam, place: flatPlace, size: flatSize, speed: 15, assemble: true, park });
  assert.deepEqual(tl.segs.map((s) => s.kind), ['assemble', 'move', 'weld', 'move', 'end']);
  const w = tl.segs.find((s) => s.kind === 'weld');
  near(w.t1 - w.t0, 60, 1e-9);
  assert.deepEqual([w.what, w.n, w.of, w.v], ['seam', 1, 1, 15]);
  near(w.path.length, 15, 1e-9);
  const fast = weld.weldTimeline({ ops: oneSeam, place: flatPlace, size: flatSize, speed: 30, assemble: true, park }).segs.find((s) => s.kind === 'weld');
  near(fast.t1 - fast.t0, 30, 1e-9);
  assert.deepEqual(tl.marks.map((m) => m.label), ['Assemble', 'Seam 1']);
  near(tl.marks[1].t, w.t0, 1e-12);
  near(tl.total, 73.454, 5e-3);
  assert.deepEqual(tl.blobs, [50]);
  tl.segs.forEach((s, i) => { if (i) near(s.t0, tl.segs[i - 1].t1, 1e-9, `seg ${i} starts where the last ended`); });
});

test('weld: the gun, the arc and the bead at a time of the run', () => {
  const tl = weld.weldTimeline({ ops: oneSeam, place: flatPlace, size: flatSize, speed: 15, assemble: true, park });
  const w = tl.segs.find((s) => s.kind === 'weld');
  let a = weld.weldAt(tl, 0);
  assert.deepEqual([a.kind, a.asm, a.arc, a.placed, a.gun], ['assemble', 0, false, 0, park]);
  near(weld.weldAt(tl, 1.2).asm, 0.5, 1e-12);
  assert.equal(weld.weldAt(tl, 2.4).asm, 1);
  a = weld.weldAt(tl, w.t0);
  assert.equal(a.kind, 'weld'); assert.equal(a.arc, true);
  nearArr(a.gun, [-7.5, 0, 40], 1e-9, 'the gun at the start of the seam');
  a = weld.weldAt(tl, w.t0 + 30);
  nearArr(a.gun, [0, 0, 40], 1e-6, 'half way');
  assert.equal(a.placed, 25);                                       // half of the 50 blobs
  a = weld.weldAt(tl, w.t1 + 0.2);
  assert.deepEqual([a.kind, a.arc, a.placed], ['move', false, 50]);
  assert.ok(a.gun[2] > 40, 'the gun lifts off the seam');
  a = weld.weldAt(tl, tl.total);
  assert.deepEqual([a.kind, a.arc, a.placed, a.gun], ['end', false, 50, park]);
});

test('weld: the sample welded box is four 96 s seams, the part turned over between the top two and the bottom two', () => {
  const ops = weld.ductOps({ W: 12, D: 12, L: 24, welded: true }), size = { x: 24, y: 12, z: 12 };
  const tl = weld.weldTimeline({ ops, place: { x: 0, y: 0, z: 35, yaw: 0, c: [0, 0, 6] }, size, speed: 15, assemble: true, park });
  assert.deepEqual(tl.marks.map((m) => m.label), ['Assemble', 'Seam 1', 'Seam 2', 'Turn over', 'Seam 3', 'Seam 4']);
  assert.deepEqual(tl.segs.filter((s) => s.kind === 'weld').map((s) => Math.round(s.t1 - s.t0)), [96, 96, 96, 96]);
  near(tl.total, 421.712, 0.01);
  const flip = tl.segs.find((s) => s.kind === 'flip');
  assert.equal(weld.weldAt(tl, flip.t0 - 0.01).roll, 0);
  const mid = weld.weldAt(tl, (flip.t0 + flip.t1) / 2);
  near(mid.roll, Math.PI / 2, 1e-9); assert.ok(mid.dz > 0, 'lifted while it turns');
  near(weld.weldAt(tl, tl.total).roll, Math.PI, 1e-12);
  assert.equal(weld.weldAt(tl, tl.total).placed, 4 * 80);
});

test('weld: a time is written the way the shop floor says it', () => {
  assert.deepEqual([42, 384, 3900, 120, 3600, 0, 59.6].map(weld.duration), ['42 s', '6 min 24 s', '1 h 5 min', '2 min', '1 h', '0 s', '1 min']);
});

test('weld: the totals of a job: seams, tacks, the length of weld and the arc time at the welding speed', () => {
  const ops = weld.ductOps({ W: 24, D: 12, L: 48, welded: true, tdc: true });
  assert.deepEqual(weld.weldTotals(ops, 15), { seams: 4, tacks: 8, seamLength: 192, length: 200, arc: 800 });
  assert.deepEqual(weld.weldTotals([], 15), { seams: 0, tacks: 0, seamLength: 0, length: 0, arc: 0 });
});

test('weld: the checks say whether the part fits the table, what is welded, and how long the arc runs', () => {
  const top = { x0: -36, x1: 36, y0: -20, y1: 20 }, base = { speed: 15, generic: false, none: 'No arc welds here', fmt: inch };
  let c = weld.weldChecks({ ...base, fit: weld.fitOn(top, { x: 24, y: 12 }), size: { x: 24, y: 12 }, ops: weld.ductOps({ W: 12, D: 12, L: 24, welded: true }), generic: true });
  assert.deepEqual(c.map((x) => [x.key, x.sev]), [['fits', 'ok'], ['seams', 'info'], ['time', 'info']]);
  assert.equal(c[0].text, 'The piece, 24" x 12", fits on the 72" x 40" table top');
  assert.equal(c[1].text, '4 seams, 96" of weld');
  assert.equal(c[2].text, 'Arc time 6 min 24 s at 15 in/min (generic speed: enter yours in Shop Machines)');
  c = weld.weldChecks({ ...base, fit: weld.fitOn(top, { x: 100, y: 12 }), size: { x: 100, y: 12 }, ops: [] });
  assert.deepEqual([c[0].sev, c[0].text], ['warn', 'The piece, 100" x 12", hangs 28" over the 72" x 40" table top']);
  assert.deepEqual([c[1].text, c[2].text], ['No arc welds here', 'No arc time: nothing is welded']);
  c = weld.weldChecks({ ...base, fit: weld.fitOn(top, { x: 40, y: 72 }), size: { x: 40, y: 72 }, ops: weld.ductOps({ W: 24, D: 12, L: 48, welded: true, tdc: true }) });
  assert.equal(c[0].text, 'The piece, 40" x 72", fits on the 72" x 40" table top turned a quarter turn');
  assert.equal(c[1].text, '4 seams, 192" of weld, 8 TDC corner tacks of 1"');
  assert.equal(c[2].text, 'Arc time 13 min 20 s at 15 in/min');
});

// ---------------------------------------------------------------- spot welding
const RULE = { pitch: 2, end: 0.75 };

test('spot: a 24 in seam gets 13 spots 1.875 apart, 0.75 from each end (the shop\'s pitch is a most, never over)', () => {
  const xs = spot.spotXs(24, RULE);
  assert.equal(xs.length, 13);
  nearArr(xs, Array.from({ length: 13 }, (_, i) => 0.75 + 1.875 * i), 1e-9, 'the spots');
  assert.deepEqual(spot.spotPitch(xs, 24), { pitch: 1.875, end: 0.75 });
  const own = spot.spotXs(24);                                      // the shop's rule from forming.json
  assert.equal(own[0], FORMING.spots.end); near(own[own.length - 1], 24 - FORMING.spots.end, 1e-9);
  assert.ok(spot.spotPitch(own, 24).pitch <= FORMING.spots.pitch + 1e-9);
});

test('spot: a seam too short for two spots gets one in the middle; a little longer, two at the end distance', () => {
  assert.deepEqual(spot.spotXs(1, RULE), [0.5]);
  assert.deepEqual(spot.spotXs(1.5, RULE), [0.75]);
  nearArr(spot.spotXs(2.5, RULE), [0.75, 1.75], 1e-9);
  assert.deepEqual(spot.spotPitch(spot.spotXs(1, RULE), 1), { pitch: 0, end: 0.5 });
});

test('spot: the two strips lap over the seam: the lower reaches out to the front, the upper in to the column', () => {
  const g = spot.lapGeometry({ length: 24, strip: 4, T: 0.0276 });
  assert.deepEqual(g.a, { x0: 0, x1: 24, y0: -3.5, y1: 0.5, z0: 0, z1: 0.0276 });
  assert.deepEqual(g.b, { x0: 0, x1: 24, y0: -0.5, y1: 3.5, z0: 0.0276, z1: 0.0552 });
  assert.equal(g.reach, 3.5);                                       // the work past the electrodes toward the column: the strip less half the lap
  near(g.stack, 0.0552, 1e-12);
  assert.equal(spot.lapGeometry({ length: 10, strip: 6, lap: 2, T: 0.05 }).reach, 5);
});

test('spot: the seam of a sheet metal part is its longest bend, else its longest side', () => {
  assert.equal(spot.longestBend({ bends: [{ length: 3 }, { length: 11.8 }, { length: 7 }], W: 20, H: 30 }), 11.8);
  assert.equal(spot.longestBend({ bends: [], W: 20, H: 30 }), 30);
  assert.equal(spot.longestBend({ W: 5, H: 2 }), 5);
  assert.equal(spot.longestBend({ bends: [{ length: NaN }], W: 5, H: 9 }), 9);
  assert.equal(spot.longestBend(null), 0);
});

test('spot: every spot is squeeze, current, hold, open (1.15 s) with the work moving between: 24 in is 20.55 s, Step lands on each spot', () => {
  const xs = spot.spotXs(24, RULE), tl = spot.spotTimeline(xs);
  near(tl.total, 20.55, 1e-9);
  near(tl.cycle, 1.15, 1e-12);
  assert.equal(tl.spots, 13);
  assert.equal(tl.marks.length, 13);
  assert.deepEqual(tl.marks.slice(0, 3).map((m) => [m.label, +m.t.toFixed(6)]), [['Spot 1', 1.2], ['Spot 2', 2.65], ['Spot 3', 4.1]]);
  assert.deepEqual(tl.segs.slice(0, 7).map((s) => s.kind), ['load', 'squeeze', 'weld', 'hold', 'open', 'move', 'squeeze']);
  assert.equal(tl.segs[tl.segs.length - 1].kind, 'end');
  tl.segs.forEach((s, i) => { if (i) near(s.t0, tl.segs[i - 1].t1, 1e-9, `seg ${i} starts where the last ended`); });
  const far = spot.spotTimeline([0, 120], { move: { speed: 12, least: 0.3 } }).segs.find((s) => s.kind === 'move');
  near(far.t1 - far.t0, 10, 1e-9);                                  // a long move takes its length over the speed
  const mv = tl.segs.find((s) => s.kind === 'move');
  near(mv.t1 - mv.t0, 0.3, 1e-12);                                  // a short one the least
});

test('spot: the work moves so each spot comes under the electrodes, the electrode closes and the current flows for the spot', () => {
  const xs = spot.spotXs(24, RULE), tl = spot.spotTimeline(xs), at = (t) => spot.spotAt(tl, t);
  let a = at(0);
  assert.deepEqual([a.kind, a.close, a.glow, a.placed], ['load', 0, false, 0]);
  near(a.ox, -0.75 + spot.SPOT.loadIn, 1e-9, 'the strips wait out to the side');
  near(at(0.6).ox, -0.75 + spot.SPOT.loadIn / 2, 1e-9, 'half way in');
  xs.forEach((x, k) => near(at(tl.marks[k].t).ox, -x, 1e-9, `spot ${k + 1} is under the electrodes at its mark`));
  a = at(1.3);
  assert.deepEqual([a.kind, a.i, a.glow, a.placed], ['squeeze', 0, false, 0]);
  near(a.close, 0.1983, 1e-4);
  a = at(1.7);
  assert.deepEqual([a.kind, a.close, a.glow, a.placed], ['weld', 1, true, 0]);
  a = at(1.9);
  assert.deepEqual([a.kind, a.close, a.glow, a.placed], ['hold', 1, false, 1]);
  a = at(2.1);
  assert.deepEqual([a.kind, a.glow, a.placed], ['open', false, 1]); near(a.close, 0.9259, 1e-4);
  a = at(2.5);
  assert.deepEqual([a.kind, a.i, a.close, a.placed], ['move', 1, 0, 1]);
  near(a.ox, -1.6875, 1e-9, 'half way between spot 1 and 2');
  a = at(tl.total);
  assert.deepEqual([a.kind, a.i, a.close, a.glow, a.placed], ['end', 12, 0, false, 13]);
  near(a.ox, -23.25, 1e-9);
});

test('spot: the checks put the seam against the throat and say what pitch the layout came to', () => {
  const xs = spot.spotXs(24, RULE);
  let c = spot.spotChecks({ reach: 3.5, throat: 18, xs, length: 24, rule: { ...RULE, verify: true }, fmt: inch });
  assert.deepEqual(c.map((x) => [x.key, x.sev]), [['throat', 'ok'], ['pitch', 'info']]);
  assert.equal(c[0].text, 'The seam is 3.5" from the edge of the work: the 18" throat takes it');
  assert.equal(c[1].text, '13 spots 1.875" apart (at most 2"), the first and last 0.75" from the ends (typical numbers: confirm them for your seam spec)');
  c = spot.spotChecks({ reach: 3.5, throat: 3, xs: spot.spotXs(1, RULE), length: 1, rule: RULE, fmt: inch });
  assert.deepEqual([c[0].sev, c[0].text], ['error', 'The seam is 3.5" from the edge of the work, deeper than the 3" throat: the work cannot reach the electrodes']);
  assert.equal(c[1].text, 'One spot in the middle: the seam is too short for two with 0.75" kept from each end');
  assert.equal(spot.spotChecks({ reach: 3.5, throat: 3.5, xs, length: 24, rule: RULE, fmt: inch })[0].sev, 'ok');           // exactly the throat still fits
});

// ---------------------------------------------------------------- pin spotter
const spotter = buildMachine('pinSpotter', machineDefaults('pinSpotter'));
const table = spotter.frames.table, arm = pins.armReach(spotter);

test('pins: the machine\'s table and arm: the column behind the table, the two equal links reach the whole table', () => {
  assert.deepEqual([table.z, table.x0, table.x1, table.y0, table.y1], [34, -30, 30, -24, 24]);
  assert.deepEqual([arm.x, arm.y], [0, 34]);
  near(arm.reach, 2 * spotter.parts.forearm.position.x, 1e-12);
  near(arm.reach, 69.911, 1e-3);
  for (const [x, y] of [[-30, -24], [30, -24], [-30, 24], [30, 24]]) assert.ok(pins.armDistance(arm, [x, y]) < arm.reach, `the table corner ${x}, ${y}`);
  near(pins.armDistance(arm, [30, -24]), Math.hypot(30, 58), 1e-12);
});

test('pins: a rectangular duct has pins on the inside of all four sides, a round duct on its one wrap', () => {
  assert.deepEqual(pins.pinSides({ round: false, W: 24, D: 12, L: 48 }), [{ width: 24, length: 48 }, { width: 12, length: 48 }, { width: 24, length: 48 }, { width: 12, length: 48 }]);
  const wrap = pins.pinSides({ round: true, dia: 10, L: 30 });
  assert.equal(wrap.length, 1);
  near(wrap[0].width, Math.PI * 10, 1e-12); assert.equal(wrap[0].length, 30);
  assert.equal(pins.pinSides({ round: false, W: 24, D: 12, L: null }), null);
  assert.equal(pins.pinSides({ round: true, dia: null, L: 3 }), null);
  assert.equal(pins.pinSides(null), null);
});

test('pins: a panel lies on the table with its length along the table, turned when only that way it fits (or hangs over least)', () => {
  assert.deepEqual(pins.panelOn(table, { width: 48, length: 60 }), { turn: false, cx: 0, cy: 0, width: 48, length: 60, fits: true, over: { x: 0, y: 0 } });
  assert.deepEqual(pins.panelOn(table, { width: 60, length: 48 }), { turn: true, cx: 0, cy: 0, width: 60, length: 48, fits: true, over: { x: 0, y: 0 } });
  assert.deepEqual(pins.panelOn(table, { width: 24, length: 48 }).fits, true);
  const big = pins.panelOn(table, { width: 100, length: 20 });
  assert.deepEqual([big.turn, big.fits, big.over], [true, false, { x: 40, y: 0 }]);
});

test('pins: a pin\'s place on the table from its place on the panel, both ways round', () => {
  const flat = pins.panelOn(table, { width: 48, length: 60 }), turned = pins.panelOn(table, { width: 60, length: 48 });
  assert.deepEqual([pins.pinPoint(flat, [3, 3]), pins.pinPoint(flat, [45, 57]), pins.pinPoint(flat, [24, 30])], [[-27, -21], [27, 21], [0, 0]]);
  assert.deepEqual([pins.pinPoint(turned, [3, 3]), pins.pinPoint(turned, [57, 45])], [[27, -21], [-27, 21]]);
});

test('pins: the head goes along a row and back along the next, the shortest swings', () => {
  assert.deepEqual(pins.pinOrder([[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2], [1, 3], [2, 3], [3, 3]]), [[1, 1], [2, 1], [3, 1], [3, 2], [2, 2], [1, 2], [1, 3], [2, 3], [3, 3]]);
  assert.deepEqual(pins.pinOrder([]), []);
});

test('pins: what a layout comes to: the farthest a pin is from an edge, the biggest gaps', () => {
  assert.deepEqual(pins.pinSpacing([[3, 3], [3, 9], [9, 3], [9, 9]], { width: 12, length: 12 }), { edge: 3, across: 6, along: 6, cols: 2, rows: 2 });
  assert.deepEqual(pins.pinSpacing([[6, 6]], { width: 12, length: 12 }), { edge: 6, across: 0, along: 0, cols: 1, rows: 1 });
});

test('pins: the sample 48 x 60 panel is 5 x 4 pins: 3 in from the edges, 10.5 apart across, 18 along', () => {
  const run = pins.sideRun(table, { width: 48, length: 60 });
  assert.equal(run.pins.length, 20);
  assert.deepEqual(run.pins.slice(0, 7), [[3, 3], [13.5, 3], [24, 3], [34.5, 3], [45, 3], [45, 21], [34.5, 21]]);       // the second row comes back
  assert.deepEqual(run.spacing, { edge: 3, across: 10.5, along: 18, cols: 5, rows: 4 });
  assert.deepEqual(run.points[0], [-27, -21]);
  assert.ok(run.place.fits && !run.place.turn);
  const own = pins.sideRun(table, { width: 48, length: 60 }, { rule: FORMING.pins });
  assert.ok(own.spacing.edge <= FORMING.pins.edge && own.spacing.across <= FORMING.pins.across && own.spacing.along <= FORMING.pins.along);
});

test('pins: the head swings to each pin, comes down 0.3 s, flashes 0.25 s, lifts 0.3 s; Step lands on every pin, 31.8 s for the sample', () => {
  const tl = pins.sideRun(table, { width: 48, length: 60 }).tl;
  near(tl.total, 31.81, 5e-3);
  assert.equal(tl.pins, 20); assert.equal(tl.marks.length, 20);
  assert.deepEqual(tl.marks.slice(0, 2).map((m) => [m.label, +m.t.toFixed(3)]), [['Pin 1', 2.71], ['Pin 2', 4.085]]);
  const second = tl.segs.filter((s) => s.i === 1).map((s) => [s.kind, +(s.t1 - s.t0).toFixed(3)]);
  assert.deepEqual(second, [['swing', 0.525], ['down', 0.3], ['flash', 0.25], ['up', 0.3]]);        // 10.5 in at the generic rapid, 20 in/s
  const short = pins.pinTimeline([[0, 2]], { start: [0, 0] }).segs.find((s) => s.kind === 'swing');
  near(short.t1 - short.t0, 0.35, 1e-12);                                                          // a short swing takes the least
  tl.segs.forEach((s, i) => { if (i) near(s.t0, tl.segs[i - 1].t1, 1e-9, `seg ${i} starts where the last ended`); });
});

test('pins: the head and the panel at a time of the run: the panel slides in, the head swings over the pin, comes down, flashes, lifts', () => {
  const run = pins.sideRun(table, { width: 48, length: 60 }), tl = run.tl, at = (t) => pins.pinAt(tl, t);
  let a = at(0);
  assert.deepEqual([a.kind, a.head, a.load, a.placed], ['load', [0, 0], 1, 0]);
  near(at(0.5).load, 0.5, 1e-12);
  a = at(1.5);
  assert.equal(a.kind, 'swing'); assert.equal(a.i, 0);
  nearArr(a.head, [-5.574, -4.335], 1e-3, 'on its way to the first pin');
  tl.marks.forEach((m, k) => {
    const s = at(m.t);
    assert.deepEqual([s.kind, s.i, s.down, s.placed], ['down', k, 0, k], `pin ${k + 1} at its mark`);
    nearArr(s.head, run.points[k], 1e-9, `pin ${k + 1}: the head is over it`);
  });
  a = at(3.0);
  assert.deepEqual([a.kind, a.i, a.glow], ['down', 0, false]); near(a.down, 0.997, 1e-3);
  a = at(4.24);
  assert.deepEqual([a.kind, a.i, a.placed], ['down', 1, 1]); near(a.down, 0.524, 1e-3);
  a = at(4.5);
  assert.deepEqual([a.kind, a.down, a.glow, a.placed], ['flash', 1, true, 2]);
  a = at(4.8);
  assert.deepEqual([a.kind, a.glow, a.placed], ['up', false, 2]); near(a.down, 0.427, 1e-3);
  a = at(tl.total);
  assert.deepEqual([a.kind, a.i, a.down, a.placed, a.glow], ['end', 19, 0, 20, false]);
  assert.deepEqual(a.head, [27, -21]);
});

test('pins: the head never jumps between two frames', () => {
  const tl = pins.sideRun(table, { width: 48, length: 60 }).tl, dt = 0.01;
  let prev = pins.pinAt(tl, 0), worst = 0, down = 0;
  for (let t = dt; t <= tl.total + 1e-9; t += dt) {
    const a = pins.pinAt(tl, t);
    worst = Math.max(worst, Math.hypot(a.head[0] - prev.head[0], a.head[1] - prev.head[1]));
    down = Math.max(down, Math.abs(a.down - prev.down));
    prev = a;
  }
  assert.ok(worst < 0.35, `the head moved ${worst} in a frame`);
  assert.ok(down < 0.06, `the head came down ${down} in a frame`);
});

test('pins: the arm reaches every pin of the sample panel; a panel bigger than the table has pins out of reach', () => {
  const run = pins.sideRun(table, { width: 48, length: 60 }), r = pins.pinReachOf([run], arm);
  assert.deepEqual([r.beyond, r.total], [0, 20]);
  near(r.far, Math.hypot(27, 55), 1e-9);
  assert.deepEqual(r.at, { run: 0, pin: 0 });                       // the first of the farthest corner pins
  const big = pins.pinReachOf([pins.sideRun(table, { width: 48, length: 120 })], arm);
  assert.deepEqual([big.beyond, big.total], [4, 40]);               // the four corner pins
  near(big.far, Math.hypot(57, 55), 1e-9);
});

test('pins: the checks say the layout keeps the rule, the arm reaches every pin, and how many pins there are', () => {
  const run = pins.sideRun(table, { width: 48, length: 60 });
  let c = pins.pinChecks({ runs: [run], arm, fmt: inch });
  assert.deepEqual(c.map((x) => [x.key, x.sev]), [['spacing', 'ok'], ['reach', 'ok'], ['count', 'info']]);
  assert.equal(c[0].text, 'Pins are within 3" of the edges and at most 10.5" apart across and 18" along (the rule: 3", 12" and 18")');
  assert.equal(c[1].text, 'The arm reaches every pin: the farthest is 61.27" from the column, the arm reaches 69.911"');
  assert.equal(c[2].text, '20 pins on the panel');
  c = pins.pinChecks({ runs: [run], arm, rule: { edge: 2, across: 8, along: 10 }, fmt: inch });
  assert.deepEqual([c[0].sev, c[0].text], ['error', 'The layout breaks the pin rule: a pin 3" from an edge (at most 2"), pins 10.5" apart across (at most 8"), pins 18" apart along (at most 10")']);
  c = pins.pinChecks({ runs: [pins.sideRun(table, { width: 48, length: 120 })], arm, fmt: inch });
  assert.deepEqual([c[1].sev, c[1].text], ['error', '4 of 40 pins are out of the arm\'s reach (the farthest is 79.209" from the column, the arm reaches 69.911"): the panel is bigger than the table']);
});

test('pins: a duct\'s four sides are counted, one of them is shown; the time is the sides\' together', () => {
  const sides = pins.pinSides({ round: false, W: 24, D: 12, L: 48 }), runs = sides.map((s) => pins.sideRun(table, s));
  assert.deepEqual(runs.map((r) => r.pins.length), [12, 8, 12, 8]);
  const c = pins.pinChecks({ runs, arm, fmt: inch });
  assert.equal(c[2].text, '12 pins on this side, 40 on all 4 sides');
  assert.equal(c[0].text, 'Pins are within 3" of the edges and at most 9" apart across and 14" along (the rule: 3", 12" and 18")');
  const t = pins.pinTotals(runs);
  assert.deepEqual([t.pins, t.sides], [40, 4]);
  near(t.time, 2 * runs[0].tl.total + 2 * runs[1].tl.total, 1e-9);
  assert.equal(pins.pinTotals([runs[0]]).sides, 1);
});
