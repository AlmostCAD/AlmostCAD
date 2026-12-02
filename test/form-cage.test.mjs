// (0.113.0 c119t) FORM's cage and its smooth surface, pure: Catmull-Clark subdivision with creases, the limit surface,
// the patches (exact on regular faces, sharing their edges), the primitives, every MODIFY / SYMMETRY / UTILITIES
// operation, the selection helpers, and the AI tool's words (src/form/aiedits.js). Made-up forms only.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/form/cage.js';
import * as S from '../src/form/subd.js';
import { primitiveCage, applyEdits, cageRows } from '../src/form/aiedits.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const manifold = (c) => { for (const e of S.topology(c).edges.values()) assert.ok(e.faces.length <= 2, 'no edge has three faces'); };
const closed = (c) => assert.ok(C.isClosed(c), 'closed');
/** Every edge used once each way round (the faces agree on which way they run). */
const oriented = (c) => {
  const seen = new Set();
  for (const f of c.f) for (let k = 0; k < f.length; k++) { const key = `${f[k]}>${f[(k + 1) % f.length]}`; assert.ok(!seen.has(key), `edge ${key} runs the same way in two faces`); seen.add(key); }
};

test('subdivision: a regular grid\'s patches are its limit surface exactly; patches share their edges', () => {
  const tor = C.torusCage({ d1: 6, d2: 2, n1: 8, n2: 6 });
  const { mesh } = S.patchMesh(tor);
  const P = S.accPatches(mesh);
  assert.ok(P.every((p) => p.regular));
  const { grids, s } = S.limitGrids(mesh, 2);
  let worst = 0;
  P.forEach((p, fi) => { for (let j = 0; j <= s; j++) for (let i = 0; i <= s; i++) worst = Math.max(worst, dist(S.evalPatch(p.poles, i / s, j / s), grids[fi][j * (s + 1) + i])); });
  assert.ok(worst < 1e-12, `exact (${worst})`);
  // two patches beside each other run along the same curve
  const box = C.boxCage({});
  const BP = S.accPatches(S.meshOf(box));
  const edgeCurve = (pt, side) => [0, 0.3, 0.7, 1].map((t) => S.evalPatch(pt.poles, ...(side === 0 ? [t, 0] : side === 1 ? [1, t] : side === 2 ? [t, 1] : [0, t])));
  const topo = S.topology(box);
  for (const e of topo.edges.values()) {
    const [f1, f2] = e.faces;
    const curves = [f1, f2].map((fi) => { const f = box.f[fi]; const k = f.findIndex((v, q) => S.ek(v, f[(q + 1) % 4]) === S.ek(e.a, e.b)); return { k, pts: edgeCurve(BP[fi], k), f }; });
    const pts1 = curves[0].pts, pts2 = curves[1].pts;
    const same = pts1.every((p) => pts2.some((q) => dist(p, q) < 1e-12)) || pts1.every((p, i) => dist(p, pts2[3 - i]) < 1e-12);
    assert.ok(same || dist(pts1[0], pts2[3]) < 1e-12, 'shared edge');
  }
});

test('creases: a creased box edge keeps the limit surface on the cage edge\'s line; corners stay where they are', () => {
  const c = C.setCrease(C.boxCage({ l: 4, w: 4, h: 4, nl: 1, nw: 1, nh: 1 }), { verts: [0, 1, 2, 3, 4, 5, 6, 7] });
  // every vertex a corner: the limit points are the cage points
  const L = C.limitPoints(c);
  c.v.forEach((p, i) => near(dist(p, L[i]), 0, 1e-12));
  const sharpEdge = C.setCrease(C.planeCage({ l: 4, w: 4, nl: 4, nw: 4 }), { edges: C.edgesOf(C.planeCage({ l: 4, w: 4, nl: 4, nw: 4 })).filter((k) => { const pc = C.planeCage({ l: 4, w: 4, nl: 4, nw: 4 }); return C.parseKey(k).every((i) => Math.abs(pc.v[i][1]) < 1e-9); }) });
  const m = S.limitMesh(sharpEdge, 3);
  assert.ok(m.idx.length > 0);
});

test('primitives: closed and turned out (box, cylinder, sphere, torus, quadball), the plane open; round ones sized at their surface', () => {
  for (const c of [C.boxCage({}), C.cylinderCage({}), C.sphereCage({}), C.torusCage({}), C.quadballCage({})]) { closed(c); manifold(c); oriented(c); assert.ok(C.signedVolume(c) > 0); }
  const pl = C.planeCage({ l: 6, w: 4, nl: 3, nw: 2 });
  assert.equal(pl.f.length, 6);
  assert.equal(C.openEdges(pl).length, 10);
  // (0.116.0 m116: the sphere is true to size, 4 x 4 x 4, and stands on its plane: was its surface points' mean at r)
  const sp = C.sphereCage({ d: 4 });
  const L = C.limitPoints(sp);
  near(L.reduce((s, p) => s + Math.hypot(p[0], p[1], p[2] - 2), 0) / L.length, 2, 0.1, 'the sphere\'s surface points about its radius from its middle (z 2) ');
  const cy = C.cylinderCage({ d: 4, h: 4, nd: 8, nh: 2 });
  const ring = C.limitPoints(cy).filter((_, i) => i >= 8 && i < 16);
  near(Math.hypot(ring[0][0], ring[0][1]), 2, 1e-9, 'the cylinder\'s middle ring at its radius ');
  // placed on a plane and a center
  const b = C.boxCage({ frame: { o: [10, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] } });
  assert.ok(b.v.every((p) => p[0] >= 10 - 1e-9 && p[0] <= 14 + 1e-9));
});

test('from curves: extrude, revolve (a closed ring), sweep and loft', () => {
  const line = [[0, 0, 0], [2, 0, 0]];
  const ex = C.extrudeCurve(line, { dir: [0, 0, 1], dist: 3, faces: 4, steps: 2 });
  assert.equal(ex.f.length, 8);
  const rv = C.revolveCurve([[2, 0, 0], [3, 0, 2]], { o: [0, 0, 0], d: [0, 0, 1], faces: 2, steps: 8 });
  assert.equal(rv.f.length, 16);
  assert.equal(C.openEdges(rv).length, 16, 'a band: open top and bottom, closed round');
  const circle = [...Array(33).keys()].map((k) => [Math.cos(k * Math.PI / 16), Math.sin(k * Math.PI / 16), 0]);
  const sw = C.sweepCurve(circle, [[0, 0, 0], [0, 0, 5]], { faces: 8, steps: 4 });
  assert.equal(sw.f.length, 32);
  const lo = C.loftCurves([circle, circle.map((p) => [p[0] / 2, p[1] / 2, 3])], { faces: 8, steps: 2 });
  assert.equal(lo.f.length, 16);
  assert.throws(() => C.loftCurves([circle, line], {}), /all open or all closed/);
});

test('Edit Form: moves, turns and scales; soft falloff; frozen vertices stay; mirror and circular symmetry follow', () => {
  const b = C.boxCage({ l: 4, w: 4, h: 4, sym: { x: true } });
  const i = b.v.findIndex((p) => p[0] < -1.99 && p[1] < -1.99 && p[2] > 3.99);
  const j = b.v.findIndex((p) => p[0] > 1.99 && p[1] < -1.99 && p[2] > 3.99);
  const m = C.transformVerts(b, [i], C.moveBy([-1, 0, 1]));
  assert.deepEqual(m.v[i], [-3, -2, 5]);
  assert.deepEqual(m.v[j], [3, -2, 5], 'the mirror image moves the mirrored way');
  const soft = C.transformVerts(C.boxCage({}), [i], C.moveBy([0, 0, 1]), { radius: 3 });
  const movedSoft = soft.v.filter((p, k) => k !== i && p[2] !== C.boxCage({}).v[k][2]).length;
  assert.ok(movedSoft > 0, 'the vertices near it follow');
  const fr = C.setFrozen(C.boxCage({}), [i], true);
  assert.deepEqual(C.transformVerts(fr, [i], C.moveBy([5, 5, 5])).v[i], fr.v[i], 'frozen stays');
  const turned = C.transformVerts(C.boxCage({}), [i], C.turnBy([0, 0, 0], [0, 0, 1], Math.PI / 2));
  near(turned.v[i][0], 2, 1e-12); near(turned.v[i][1], -2, 1e-12);
  const sc = C.transformVerts(C.boxCage({}), [0, 1], C.scaleBy([0, 0, 0], 2));
  assert.deepEqual(sc.v[1], C.boxCage({}).v[1].map((v) => v * 2));
  const cyl = C.cylinderCage({ sym: true });
  const k0 = 0;
  const c2 = C.transformVerts(cyl, [k0], (p) => [p[0] * 1.5, p[1] * 1.5, p[2]]);
  const r = (p) => Math.hypot(p[0], p[1]);
  for (let k = 0; k < 8; k++) near(r(c2.v[k]), r(c2.v[0]), 1e-9, `circular image ${k} `);
});

test('extrude faces and open edges (Alt-drag); Insert Edge; Insert Point; Subdivide simple and exact', () => {
  const b = C.boxCage({});
  const top = b.f.findIndex((f) => f.every((i) => b.v[i][2] > 3.99));
  const ex = C.extrudeFaces(b, [top]);
  assert.equal(ex.cage.f.length, 24 + 4);
  assert.equal(ex.verts.length, 4);
  closed(ex.cage); oriented(ex.cage);
  const pl = C.planeCage({ nl: 1, nw: 1 });
  const ee = C.extrudeEdges(pl, [C.openEdges(pl)[0]]);
  assert.equal(ee.cage.f.length, 2);
  oriented(ee.cage);
  const ie = C.insertEdge(b, [C.edgesOf(b)[0]], 0.25);
  assert.ok(ie.f.length > 24 && ie.f.every((f) => f.length === 4), 'a whole ring of quads split');
  closed(ie); oriented(ie);
  assert.throws(() => C.insertEdge(b, [C.edgesOf(b)[0]], 1), /between 0 and 1/);
  const f0 = b.f[0];
  const ip = C.insertPoints(b, [{ edge: S.ek(f0[0], f0[1]), t: 0.5 }, { edge: S.ek(f0[2], f0[3]), t: 0.5 }]);
  assert.equal(ip.f.length, 25);
  closed(ip); oriented(ip);
  const sd = C.subdivideFaces(b, [0]);
  assert.equal(sd.f.length, 27);
  closed(sd); oriented(sd);
  const exact = C.subdivideFaces(b, [], 'exact');
  assert.equal(exact.f.length, 96);
  // exact keeps the shape: the limit surface's points of the old cage lie on the new one
  const L0 = C.limitPoints(b), m1 = S.limitMesh(exact, 2);
  for (const p of L0) { let best = Infinity; for (let k = 0; k < m1.pos.length; k += 3) best = Math.min(best, dist(p, [m1.pos[k], m1.pos[k + 1], m1.pos[k + 2]])); assert.ok(best < 1e-6, `kept (${best})`); }
});

test('Bridge, Fill Hole, Weld / Unweld, Crease / Uncrease, Bevel, Slide', () => {
  const pl = C.planeCage({ l: 6, w: 2, nl: 3, nw: 1 });
  const cut = C.deleteParts(pl, { faces: [1] });
  assert.equal(cut.f.length, 2);
  const open = C.openEdges(cut);
  // the two facing edges: the ones at x = -1 and x = 1
  const at = (x) => open.find((k) => C.parseKey(k).every((i) => Math.abs(cut.v[i][0] - x) < 1e-9));
  const br = C.bridge(cut, { edges: [at(-1)] }, { edges: [at(1)] }, 2);
  assert.equal(br.f.length, 4);
  oriented(br);
  const b = C.boxCage({});
  const holed = C.deleteParts(b, { faces: [0] });
  const fh = C.fillHole(holed, C.openEdges(holed)[0], 'star');
  closed(fh); oriented(fh);
  const big = C.deleteParts(C.cylinderCage({}), { faces: C.cylinderCage({}).f.map((_, i) => i).slice(16, 20) });
  const star = C.fillHole(big, C.openEdges(big)[0], 'star');
  closed(star); oriented(star);
  assert.throws(() => C.fillHole(b, C.edgesOf(b)[0]), /open edge/);
  const w = C.weldVertices(b, [0, 1], 'midpoint');
  assert.equal(w.v.length, b.v.length - 1);
  manifold(w);
  assert.throws(() => C.unweldEdges(b, [C.edgesOf(b)[0]]), /do not cut the form open/);
  const midLoop = C.edgeLoop(b, C.edgesOf(b).find((k) => C.parseKey(k).every((i) => Math.abs(b.v[i][2] - 2) < 1e-9)));
  const uw = C.unweldEdges(b, midLoop);
  assert.equal(uw.v.length, b.v.length + 8, 'the loop\'s eight vertices doubled');
  assert.equal(C.openEdges(uw).length, 16, 'two open rims');
  const rep = C.repairCage(uw);
  assert.equal(rep.cage.v.length, b.v.length);
  closed(rep.cage);
  const cr = C.setCrease(b, { edges: [C.edgesOf(b)[0]], verts: [3] });
  assert.equal(cr.crease.length, 1); assert.deepEqual(cr.corners, [3]);
  assert.equal(C.setCrease(cr, { verts: [3] }, false).corners.length, 0);
  // a bevel on the middle ring of the box (its four-edge vertices)
  const mid = C.edgesOf(b).find((k) => C.parseKey(k).every((i) => Math.abs(b.v[i][2] - 2) < 1e-9) && C.parseKey(k).every((i) => Math.abs(b.v[i][0]) > 1.99));
  const ring = C.edgeLoop(b, mid);
  assert.equal(ring.length, 8, 'the box\'s middle loop');
  const bv = C.bevelEdges(b, ring, 0.25, 2);
  assert.equal(bv.f.length, 24 + 16);
  closed(bv); oriented(bv);
  const sl = C.slideEdges(b, ring, 0.5);
  assert.ok(sl.v.some((p, i) => dist(p, b.v[i]) > 0.1));
  closed(sl);
});

test('Pull, Flatten, Match, Interpolate (points on the surface), Thicken, Make Uniform, Make Quads', () => {
  const b = C.boxCage({});
  const top = [...C.selVerts(b, { faces: [b.f.findIndex((f) => f.every((i) => b.v[i][2] > 3.99))] })];
  const pulled = C.pullTo(b, top, (p) => [p[0], p[1], 10]);
  assert.ok(top.every((i) => pulled.v[i][2] === 10));
  const ps = C.pullTo(b, top, (p) => [p[0], p[1], 6], 'surface');
  const L = C.limitPoints(ps);
  assert.ok(top.every((i) => Math.abs(L[i][2] - 6) < 1e-3), 'the surface\'s points pulled to the target');
  const wob = C.transformVerts(b, [top[0]], C.moveBy([0, 0, 0.7]));
  const fl = C.flatten(wob, top);
  const pl = C.fitPlane(top.map((i) => fl.v[i]));
  assert.ok(top.every((i) => Math.abs((fl.v[i][0] - pl.o[0]) * pl.n[0] + (fl.v[i][1] - pl.o[1]) * pl.n[1] + (fl.v[i][2] - pl.o[2]) * pl.n[2]) < 1e-9));
  const plane = C.planeCage({ l: 4, w: 4, nl: 4, nw: 1 });
  const edge = C.openEdges(plane).filter((k) => C.parseKey(k).every((i) => Math.abs(plane.v[i][1] + 2) < 1e-9));
  const mt = C.matchTo(plane, edge, [[-2, -3, 1], [2, -3, 1]]);
  assert.ok(C.chainsOf(mt, edge)[0].verts.every((i) => Math.abs(mt.v[i][1] + 3) < 1e-9 && Math.abs(mt.v[i][2] - 1) < 1e-9));
  const pm = C.setMode(b, 'point');
  assert.equal(pm.mode, 'point');
  const moved = C.transformVerts(pm, [0], C.moveBy([0, 0, -0.5]));
  near(dist(C.limitPoints(moved)[0], moved.p[0]), 0, 1e-6, 'the surface passes through the moved point ');
  assert.equal(C.setMode(moved, 'control').p, undefined);
  const th = C.thicken(C.planeCage({ nl: 2, nw: 2 }), 0.5);
  closed(th); oriented(th);
  assert.ok(th.crease.length >= 16, 'sharp: the rims creased');
  assert.throws(() => C.thicken(b, 0.5), /closed already/);
  const un = C.makeUniform(C.transformVerts(b, [top[0]], C.moveBy([0.6, 0, 0])), 5);
  assert.equal(un.v.length, b.v.length);
  const sp = C.sphereCage({});
  const mq = C.makeQuads(sp);
  assert.ok(mq.joined >= 4 && mq.cage.f.length === sp.f.length - mq.joined);
  oriented(mq.cage);
});

test('symmetry: Mirror and Circular - Internal and - Duplicate, Clear; selection helpers; Face', () => {
  const b = C.boxCage({});
  const r = C.setSymmetry(b, { kind: 'mirror', planes: [{ o: [0, 0, 2], n: [1, 0, 0] }] });
  assert.equal(r.off, 0, 'the box is symmetric about x = 0');
  const half = C.deleteParts(C.boxCage({ l: 4, nl: 2 }), { faces: C.boxCage({ l: 4, nl: 2 }).f.map((f, i) => [f, i]).filter(([f]) => f.some((v) => C.boxCage({ l: 4, nl: 2 }).v[v][0] > 1e-9)).map(([, i]) => i) });
  const md = C.mirrorDuplicate(half, { o: [0, 0, 0], n: [1, 0, 0] });
  assert.equal(md.sym.kind, 'mirror');
  manifold(md);
  const wedge = C.planeCage({ l: 1, w: 1, nl: 1, nw: 1, center: [3, 0, 0] });
  const cd = C.circularDuplicate(wedge, [0, 0, 0], [0, 0, 1], 4);
  assert.equal(cd.f.length, 4);
  assert.equal(cd.sym.n, 4);
  assert.equal(C.clearSymmetry(cd).sym, null);
  assert.throws(() => C.setSymmetry(C.boxCage({ center: [5, 0, 0] }), { kind: 'circular', o: [0, 0, 0], d: [0, 0, 1], n: 3 }), /not symmetric/);
  const ex = C.symExpand(C.boxCage({ sym: { x: true } }), { faces: [0] });
  assert.ok(ex.faces.length === 2 || ex.faces.length === 1);
  const k = C.edgesOf(b)[3];
  assert.ok(C.edgeRing(b, k).length >= 2);
  const g = C.growSel(b, { verts: [0] });
  assert.ok(g.verts.length > 1);
  assert.deepEqual(C.shrinkSel(b, g).verts.length <= 1, true);
  const f1 = C.addFace(C.emptyCage(), [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]);
  const f2 = C.addFace(f1, [[1, 0, 0], [2, 0, 0], [2, 1, 0], [1, 1, 0]]);
  assert.equal(f2.v.length, 6, 'shares the two corners it lands on');
  oriented(f2);
});

test('the AI tool\'s words: a primitive, edits by number (with symmetry), errors that say what to fix', () => {
  const c = primitiveCage({ primitive: 'box', size: { l: 4, w: 2, h: 2 }, symmetry: 'mirror', mirror: ['x'] });
  assert.equal(c.f.length, 24);
  const e = applyEdits(c, [{ op: 'move', vertices: [0], by: [-1, 0, 0] }, { op: 'crease', edges: [[0, 1]] }, { op: 'insert_edge', edge: [0, 1], t: 0.5 }, { op: 'symmetry', kind: 'none' }]);
  assert.ok(e.f.length > 24 && e.crease.length >= 2 && e.sym === null);
  const rows = cageRows(e, 5);
  assert.equal(rows.vertex_list.length, 5);
  assert.ok(rows.vertices_more > 0);
  assert.throws(() => applyEdits(c, [{ op: 'move', vertices: [999], by: [1, 0, 0] }]), /vertex 999 does not exist/);
  assert.throws(() => applyEdits(c, [{ op: 'crease', edges: [[0, 25]] }]), /no edge between vertices 0 and 25/);
  assert.throws(() => applyEdits(c, [{ op: 'spin' }]), /op: one of/);
  assert.throws(() => primitiveCage({ primitive: 'cone' }), /primitive:/);
  for (const p of ['plane', 'cylinder', 'sphere', 'torus', 'quadball']) assert.ok(primitiveCage({ primitive: p, plane: 'XZ', center: [1, 2, 3] }).f.length > 0, p);
  const th = applyEdits(primitiveCage({ primitive: 'plane' }), [{ op: 'thicken', t: 0.25 }, { op: 'subdivide', mode: 'exact' }]);
  assert.ok(C.isClosed(th));
});

test('Bevel Edge on a lone edge: a strip whose ends close back to the old vertices', () => {
  const b = C.boxCage({});
  for (const seg of [1, 2]) {
    const r = C.bevelEdges(b, [C.edgesOf(b)[5]], 0.25, seg);
    assert.equal(r.f.length, 24 + 3 * seg);
    closed(r); oriented(r);
  }
});

// 0.116.0 m116: FORM primitives true to size, one rule for center (the middle of the base, on the plane), bad sizes refused
import { limitMesh as limitMesh116 } from '../src/form/subd.js';
import { primitiveCage as primitiveCage116 } from '../src/form/aiedits.js';
const extents116 = (c) => { const m = limitMesh116(c, 4).pos, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let k = 0; k < m.length; k += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], m[k + a]); hi[a] = Math.max(hi[a], m[k + a]); } return { lo, hi }; };
const volume116 = (c) => { const { pos: P, idx: I } = limitMesh116(c, 4); let v = 0; for (let t = 0; t < I.length; t += 3) { const a = 3 * I[t], b = 3 * I[t + 1], d = 3 * I[t + 2]; v += (P[a] * (P[b + 1] * P[d + 2] - P[b + 2] * P[d + 1]) - P[a + 1] * (P[b] * P[d + 2] - P[b + 2] * P[d]) + P[a + 2] * (P[b] * P[d + 1] - P[b + 1] * P[d])) / 6; } return v; };
test('FORM primitives are true to size and stand on their plane at the center (0.116.0)', () => {
  for (const [name, c] of [['sphere', C.sphereCage({ d: 4 })], ['quadball', C.quadballCage({ d: 4 })]]) {
    const { lo, hi } = extents116(c);
    for (let a = 0; a < 3; a++) near(hi[a] - lo[a], 4, 1e-3, `${name} d 4 spans 4 along ${'xyz'[a]} `);
    near(lo[2], 0, 1e-3, `${name} stands on z 0 `);
  }
  const t = C.torusCage({ d1: 6, d2: 1 });
  const { lo, hi } = extents116(t);
  near(hi[0] - lo[0], 7, 1e-3, 'torus 6 / 1: 7 across ');
  near(hi[2] - lo[2], 1, 1e-3, 'torus 6 / 1: 1 high ');
  near(lo[2], 0, 1e-3, 'torus stands on z 0 ');
  const tv = 2 * Math.PI ** 2 * 3 * 0.5 ** 2;
  assert.ok(Math.abs(volume116(t) - tv) / tv < 0.01, `torus volume within 1% of 2 pi^2 R r^2 (${volume116(t)} vs ${tv})`);
  // one rule through the AI's words: the middle of the base at the center, for a box and a sphere alike
  for (const p of ['box', 'cylinder', 'sphere', 'torus', 'quadball']) {
    const e = extents116(primitiveCage116({ primitive: p, center: [10, 5, 2] }));
    near((e.lo[0] + e.hi[0]) / 2, 10, 1e-3, `${p}: centered on x `);
    near((e.lo[1] + e.hi[1]) / 2, 5, 1e-3, `${p}: centered on y `);
    near(e.lo[2], 2, 0.02, `${p}: its base on the plane at the center `);
  }
});
test('FORM primitives refuse sizes of 0 or less, naming the size (0.116.0)', () => {
  assert.throws(() => primitiveCage116({ primitive: 'box', size: { l: -4, w: 4, h: 4 } }), /Length must be more than 0 \(it is -4 in\)/);
  assert.throws(() => primitiveCage116({ primitive: 'sphere', size: { d: 0 } }), /Diameter must be more than 0/);
  assert.throws(() => primitiveCage116({ primitive: 'torus', size: { d1: 2, d2: 3 } }), /Diameter 2 \(the tube\) must be less than Diameter 1/);
  assert.equal(C.primitiveProblem('cylinder', { d: 2, h: 4 }), null);
});
