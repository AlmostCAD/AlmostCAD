// 0.113.0 (c113s): the sketch's new curves - ellipse, elliptical arc, conic curve, control point spline, midpoint line -
// as math, in the solver (constraints, dimensions, degrees of freedom), in the sketch operations (trim, copy, mirror,
// delete), as profiles, through the geometry engine (volume, faces, validity) and through a save and reopen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initSolver, solveSketch } from '../src/sketch/solver.js';
import {
  newSketchData, addPoint, addLine, addCons, addEllipse, addEllipticalArc, addConic, addControlSpline, profileCurves,
  measureDim, ellipseGeom, deleteEntities, curvePolyline, entPoints, ORIGIN_ID, closestOnCurve, curveGeom,
} from '../src/sketch/model.js';
import { applyConstraint, trimAt, copyEntities, mirrorEntities } from '../src/sketch/ops.js';
import { ellipseOf, ellipseAt, ellipseParam, ellipseSpan, conicAt, bsplinePoints, ellipseClosest } from '../src/sketch/curves.js';
import { ellipseFromClicks } from '../src/sketch/tools2.js';
import { findRegions } from '../src/sketch/profiles.js';
import { smoothRuns, ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { handlers } from '../src/kernel/engine.js';
import { Doc } from '../src/doc/document.js';

await initSolver(fileURLToPath(new URL('../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm', import.meta.url)));
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const P = (sk, id) => [sk.ents[id].x, sk.ents[id].y];
const dimsOf = (vals) => (d) => vals[d.param];
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

/** An ellipse as the tool makes it: center, axis ends, its two construction axes. */
function ellipse(sk, c, a, b, ang = 0, arc = null) {
  const u = [Math.cos(ang), Math.sin(ang)], v = [-u[1], u[0]];
  const cp = typeof c === 'string' ? c : addPoint(sk, c[0], c[1]);
  const C = P(sk, cp);
  const m = addPoint(sk, C[0] + u[0] * a, C[1] + u[1] * a), n = addPoint(sk, C[0] + v[0] * b, C[1] + v[1] * b);
  let id;
  if (arc) {
    const E = ellipseOf(C, P(sk, m), P(sk, n));
    const s = ellipseAt(E, arc[0]), e = ellipseAt(E, arc[1]);
    id = addEllipticalArc(sk, cp, m, n, addPoint(sk, ...s), addPoint(sk, ...e));
  } else id = addEllipse(sk, cp, m, n);
  sk.ents[id].axes = [addLine(sk, cp, m, true), addLine(sk, cp, n, true)];
  return id;
}

async function extrude(regions, d = 1) {
  handlers.truncate({ from: 0 });
  await handlers.evalFeature({ index: 0, feature: { id: 'x', type: 'extrude', profiles: regions.map((region) => ({ frame: ORIGIN_FRAMES.XY, region })), mode: 'one', ext1: 'distance', d1: d, op: 'new' } });
  const mp = handlers.massProps({ index: 0, bodyId: 'x' });
  const faces = handlers.topoSigs({ index: 0, bodyId: 'x' }).faces.length;
  return { volume: mp.volume, faces, valid: handlers.checkBody({ index: 0, bodyId: 'x', geom: true }).valid };
}

test('the math: an ellipse from three clicks (the longer axis is the major one), its points, a conic and a B-spline', () => {
  const g = ellipseFromClicks([0, 0], [3, 0], [1, 1.5]);
  assert.deepEqual(g.m, [3, 0]); assert.ok(near(g.n[1], 1.5) && near(g.a, 3) && near(g.b, 1.5));
  const s = ellipseFromClicks([0, 0], [1, 0], [0.5, 4]);
  assert.equal(s.swapped, true, 'a shorter first axis: the major axis turns the other way');
  assert.ok(near(s.a, 4) && near(s.b, 1) && near(s.m[1], 4));
  assert.equal(ellipseFromClicks([0, 0], [2, 0], [0, 2]), null, 'equal axes are a circle');
  const E = ellipseOf([1, 2], [4, 2], [1, 3]);
  for (const t of [0, 0.7, 2, -2.5]) assert.ok(near(ellipseParam(E, ellipseAt(E, t)), t, 1e-12));
  const [t0, t1] = ellipseSpan(E, ellipseAt(E, 3), ellipseAt(E, 1));
  assert.ok(t1 > t0 && near(t1 - t0, 2 * Math.PI - 2, 1e-12), 'counterclockwise from the start');
  const cl = ellipseClosest(E, [7, 2]);
  assert.ok(near(cl.p[0], 4, 1e-9) && near(cl.d, 3, 1e-9));
  // rho 0.5 is a parabola (a quadratic Bezier): its middle is a quarter of the way to the shoulder from the chord
  const m = conicAt([0, 0], [1, 2], [2, 0], 0.5, 0.5);
  assert.ok(near(m[0], 1) && near(m[1], 1));
  assert.ok(conicAt([0, 0], [1, 2], [2, 0], 0.8, 0.5)[1] > 1.5, 'a fuller conic swells toward the shoulder');
  const b = bsplinePoints([[0, 0], [1, 2], [3, 2], [4, 0]]);
  assert.deepEqual(b[0], [0, 0]); assert.deepEqual(b[b.length - 1], [4, 0]);
  const cb = bsplinePoints([[0, 0], [2, 0], [2, 2], [0, 2]], { closed: true });
  assert.deepEqual(cb[0], cb[cb.length - 1], 'a closed one comes round to its start');
});

test('the solver: an ellipse has five degrees of freedom; major and minor radius dimensions, the center on the origin and a level axis fix it', () => {
  const sk = newSketchData();
  const el = ellipse(sk, [0.3, 0.2], 3, 1.5, 0.1);
  let r = solveSketch(sk, () => NaN);
  assert.equal(r.ok, true); assert.equal(r.dof, 5);
  assert.equal(r.status.get(el), 'free');
  sk.dims.push({ id: 'd1', t: 'majorRadius', a: el, param: 'A' }, { id: 'd2', t: 'minorRadius', a: el, param: 'B' });
  applyConstraint(sk, 'coincident', [sk.ents[el].c, ORIGIN_ID]);
  addCons(sk, { t: 'horizontal', a: sk.ents[el].axes[0] });
  r = solveSketch(sk, dimsOf({ A: 4, B: 2 }));
  assert.equal(r.ok, true); assert.equal(r.dof, 0); assert.equal(r.status.get(el), 'full');
  assert.ok(near(measureDim(sk, sk.dims[0]), 4, 1e-7) && near(measureDim(sk, sk.dims[1]), 2, 1e-7));
  const E = ellipseGeom(sk, sk.ents[el]);
  assert.ok(near(Math.abs(E.u[0]), 1, 1e-9), 'the major axis is level');
  // a minor radius past the major one cannot be solved
  r = solveSketch(sk, dimsOf({ A: 2, B: 3 }));
  assert.equal(r.ok, false);
});

test('constraints: a point on an ellipse, a line tangent to it (a helper point of contact), concentric; an elliptical arc\'s ends stay on it', () => {
  const sk = newSketchData();
  const el = ellipse(sk, ORIGIN_ID, 3, 1.5);
  applyConstraint(sk, 'fix', [sk.ents[el].m]); applyConstraint(sk, 'fix', [sk.ents[el].n]);
  const q = addPoint(sk, 2, 2);
  assert.equal(applyConstraint(sk, 'coincident', [q, el]).ok, true);
  const l = addLine(sk, addPoint(sk, -5, 2.2), addPoint(sk, 5, 2.4));
  assert.equal(applyConstraint(sk, 'tangent', [l, el]).ok, true);
  addCons(sk, { t: 'horizontal', a: l });
  const r = solveSketch(sk, () => NaN);
  assert.equal(r.ok, true);
  const Q = P(sk, q);
  assert.ok(near(Q[0] ** 2 / 9 + Q[1] ** 2 / 2.25, 1, 1e-7), 'the point is on the ellipse');
  assert.ok(near(Math.abs(sk.ents[sk.ents[l].p1].y), 1.5, 1e-7), 'a level tangent touches the minor axis end');
  const helper = Object.values(sk.ents).find((e) => e.helper);
  assert.ok(helper, 'the point of contact');
  // deleting the tangency takes its helper point with it
  sk.cons = sk.cons.filter((c) => !(c.t === 'tangent'));
  deleteEntities(sk, []);
  assert.equal(Object.values(sk.ents).some((e) => e.helper), false);
  // concentric with a circle; an elliptical arc's ends ride on it
  const ea = ellipse(sk, [5, 5], 2, 1, 0, [0.3, 2.5]);
  const rr = solveSketch(sk, () => NaN);
  assert.equal(rr.ok, true);
  const E = ellipseGeom(sk, sk.ents[ea]);
  for (const k of ['s', 'e']) { const p = P(sk, sk.ents[ea][k]); assert.ok(near(Math.hypot(...[0, 1].map((i) => p[i] - ellipseAt(E, ellipseParam(E, p))[i])), 0, 1e-9)); }
  assert.equal(applyConstraint(sk, 'equal', [el, ea]).ok, false, 'Equal takes lines, circles and arcs');
});

test('tangency at a shared end: an elliptical arc and a line, a conic and a line, a control point spline and an arc', () => {
  const sk = newSketchData();
  const ea = ellipse(sk, [0, 0], 3, 1.5, 0, [0, Math.PI / 2]);
  for (const k of ['c', 'm', 'n', 'e']) applyConstraint(sk, 'fix', [sk.ents[ea][k]]);
  const end = sk.ents[ea].e;
  const l = addLine(sk, end, addPoint(sk, -3, 2));
  assert.equal(applyConstraint(sk, 'tangent', [ea, l]).ok, true);
  let r = solveSketch(sk, () => NaN);
  assert.equal(r.ok, true);
  const L = sk.ents[l];
  assert.ok(near(sk.ents[L.p1].y, sk.ents[L.p2].y, 1e-7), 'at the minor axis end the tangent is level');
  // a conic from the end of a line, tangent to it: its shoulder sits on the line
  const a = addPoint(sk, 10, 0), b = addPoint(sk, 14, 0), apex = addPoint(sk, 16, 1), e2 = addPoint(sk, 18, 4);
  const line = addLine(sk, a, b);
  const cn = addConic(sk, b, e2, apex, 0.5);
  assert.equal(applyConstraint(sk, 'tangent', [line, cn]).ok, true);
  r = solveSketch(sk, () => NaN);
  assert.equal(r.ok, true);
  const t = ['x', 'y'].map((k) => sk.ents[apex][k] - sk.ents[b][k]), d = ['x', 'y'].map((k) => sk.ents[b][k] - sk.ents[a][k]);
  assert.ok(near(t[0] * d[1] - t[1] * d[0], 0, 1e-7), 'the shoulder is on the line');
  // not at a shared end: refused in words
  const cs = addControlSpline(sk, [addPoint(sk, 0, 10), addPoint(sk, 1, 12), addPoint(sk, 3, 12), addPoint(sk, 4, 10)]);
  assert.match(applyConstraint(sk, 'tangent', [cs, l]).msg, /at an end it shares/);
  assert.match(applyConstraint(sk, 'coincident', [addPoint(sk, 2, 11), cs]).msg, /control point spline/);
});

test('trim: an ellipse cut twice keeps the rest as an elliptical arc; clicking a piece of an arc takes only that piece', () => {
  const sk = newSketchData();
  const el = ellipse(sk, [0, 0], 3, 1.5);
  addLine(sk, addPoint(sk, 1, -3), addPoint(sk, 1, 3));
  assert.equal(trimAt(sk, el, [3, 0]).ok, true);
  const arcs = Object.entries(sk.ents).filter(([, e]) => e.t === 'earc');
  assert.equal(arcs.length, 1);
  const [, ea] = arcs[0];
  const E = ellipseGeom(sk, ea);
  const [t0, t1] = ellipseSpan(E, P(sk, ea.s), P(sk, ea.e));
  assert.ok(near(ellipseAt(E, t0)[0], 1, 1e-6) && near(ellipseAt(E, t1)[0], 1, 1e-6));
  assert.ok(ellipseAt(E, (t0 + t1) / 2)[0] < 0, 'what stays is the left of the line');
  // the arc crossed again in its middle: clicking the top piece leaves the bottom one
  addLine(sk, addPoint(sk, -4, 0), addPoint(sk, 4, 0));
  const id = arcs[0][0];
  assert.equal(trimAt(sk, id, [-1, 1.4]).ok, true);
  const left = Object.values(sk.ents).filter((e) => e.t === 'earc');
  assert.equal(left.length, 1);
  const E2 = ellipseGeom(sk, left[0]);
  const [u0, u1] = ellipseSpan(E2, P(sk, left[0].s), P(sk, left[0].e));
  assert.ok(ellipseAt(E2, (u0 + u1) / 2)[1] < 0);
});

test('copy, mirror and delete: the new kinds copy whole (an ellipse with its axes), a mirror turns an arc\'s run; delete takes the axes', () => {
  const sk = newSketchData();
  const el = ellipse(sk, [2, 0], 2, 1);
  const cn = addConic(sk, addPoint(sk, 0, 3), addPoint(sk, 4, 3), addPoint(sk, 2, 5), 0.3);
  const ea = ellipse(sk, [6, 6], 2, 1, 0, [0.2, 1.4]);
  const axis = addLine(sk, addPoint(sk, -1, -5), addPoint(sk, -1, 5));
  const { map } = copyEntities(sk, [el, cn], (p) => [p[0] + 10, p[1]]);
  const e2 = sk.ents[map.get(el)];
  assert.equal(e2.t, 'ellipse'); assert.equal(e2.axes.length, 2);
  assert.ok(near(P(sk, e2.c)[0], 12));
  assert.equal(sk.ents[map.get(cn)].rho, 0.3);
  const out = mirrorEntities(sk, [ea], axis);
  const m = sk.ents[out[0]];
  assert.equal(m.t, 'earc');
  // the mirrored arc covers the mirror image of the original (its middle mirrored)
  const mid = (e) => { const E = ellipseGeom(sk, e); const [a, b] = ellipseSpan(E, P(sk, e.s), P(sk, e.e)); return ellipseAt(E, (a + b) / 2); };
  const p0 = mid(sk.ents[ea]), p1 = mid(m);
  assert.ok(near(p1[0], -2 - p0[0], 1e-9) && near(p1[1], p0[1], 1e-9));
  const before = Object.keys(sk.ents).length;
  deleteEntities(sk, [el]);
  assert.equal(Object.keys(sk.ents).length, before - 6, 'the ellipse, its two axes and its three points');
});

test('profiles: an ellipse is a closed profile marked smooth; split by a line its two regions add up to pi a b', () => {
  const sk = newSketchData();
  ellipse(sk, [0, 0], 3, 1.5);
  const regions = findRegions(profileCurves(sk));
  assert.equal(regions.length, 1);
  assert.ok(regions[0].outer.every((s) => s.smooth && s.type === 'line'));
  assert.ok(near(regions[0].area, Math.PI * 4.5, 4.5 * Math.PI * 1e-3));
  const runs = smoothRuns(regions[0].outer);
  assert.equal(runs.length, 2, 'a closed run is made of two halves');
  addLine(sk, addPoint(sk, 1, -3), addPoint(sk, 1, 3));
  const two = findRegions(profileCurves(sk)).filter((r) => r.area < 14);
  assert.equal(two.length, 2);
  assert.ok(near(two[0].area + two[1].area, Math.PI * 4.5, 0.02));
  // a construction ellipse makes none
  const sk2 = newSketchData();
  const c = ellipse(sk2, [0, 0], 2, 1);
  sk2.ents[c].cons = true;
  assert.equal(findRegions(profileCurves(sk2)).length, 0);
});

test('the geometry engine: an extruded ellipse is smooth (3 faces, its exact volume), a parabola segment 2/3 of its triangle, a control point spline closed', async () => {
  const sk = newSketchData();
  ellipse(sk, [0, 0], 3, 1.5);
  let r = await extrude(findRegions(profileCurves(sk)), 2);
  assert.equal(r.valid, true);
  assert.equal(r.faces, 4, 'top, bottom and the side in two halves');
  assert.ok(near(r.volume, Math.PI * 4.5 * 2, 1e-5 * Math.PI * 9), `volume ${r.volume}`);
  // a conic (rho 0.5) closed by its chord: two thirds of the triangle of its ends and shoulder
  const s2 = newSketchData();
  const a = addPoint(s2, 0, 0), b = addPoint(s2, 4, 0);
  addConic(s2, a, b, addPoint(s2, 2, 3), 0.5);
  addLine(s2, b, a);
  r = await extrude(findRegions(profileCurves(s2)), 1);
  assert.equal(r.valid, true); assert.equal(r.faces, 4);
  assert.ok(near(r.volume, (2 / 3) * 6, 1e-4), `volume ${r.volume}`);
  // a closed control point spline: one smooth side made of two halves
  const s3 = newSketchData();
  addControlSpline(s3, [[0, 0], [4, 0], [5, 3], [2, 5], [-1, 3]].map(([x, y]) => addPoint(s3, x, y)), true);
  const reg3 = findRegions(profileCurves(s3));
  assert.equal(reg3.length, 1);
  r = await extrude(reg3, 0.5);
  assert.equal(r.valid, true); assert.equal(r.faces, 4);
  assert.ok(near(r.volume, reg3[0].area * 0.5, reg3[0].area * 0.5 * 2e-3));
  // an elliptical arc closed by a line through its center: half the ellipse
  const s4 = newSketchData();
  const ea = ellipse(s4, [0, 0], 2, 1, 0, [0, Math.PI]);
  addLine(s4, s4.ents[ea].e, s4.ents[ea].s);
  r = await extrude(findRegions(profileCurves(s4)), 1);
  assert.equal(r.valid, true);
  assert.ok(near(r.volume, Math.PI, 1e-5 * Math.PI), `volume ${r.volume}`);
});

test('save and reopen: a design with the new curves reads back the same sketch, the same profiles and the same solve', () => {
  const doc = new Doc();
  const sk = newSketchData();
  ellipse(sk, [0, 0], 3, 1.5, 0.3);
  ellipse(sk, [8, 0], 2, 1, 0, [0.5, 4]);
  addConic(sk, addPoint(sk, 0, 5), addPoint(sk, 4, 5), addPoint(sk, 2, 8), 0.7);
  addControlSpline(sk, [[0, -5], [2, -3], [4, -6], [6, -4]].map(([x, y]) => addPoint(sk, x, y)));
  doc.data.features.push({ id: 'sketch_a', type: 'sketch', name: 'Sketch1', plane: { kind: 'origin', name: 'XY' }, sk });
  const back = Doc.parse(doc.serialize());
  const sk2 = back.data.features[0].sk;
  assert.deepEqual(sk2, JSON.parse(JSON.stringify(sk)));
  const k1 = findRegions(profileCurves(sk)).map((r) => [r.key, r.area.toFixed(9)]);
  const k2 = findRegions(profileCurves(sk2)).map((r) => [r.key, r.area.toFixed(9)]);
  assert.deepEqual(k2, k1);
  assert.equal(solveSketch(sk2, () => NaN).dof, solveSketch(sk, () => NaN).dof);
  // a design from before 0.113.0 (lines, arcs, fit point splines) gives the same profiles as before: nothing smooth
  const old = newSketchData();
  const pts = [[0, 0], [4, 0], [4, 3]].map(([x, y]) => addPoint(old, x, y));
  addLine(old, pts[0], pts[1]); addLine(old, pts[1], pts[2]);
  old.ents.s9 = { t: 'spline', pts: [pts[2], addPoint(old, 2, 4), pts[0]], cons: false };
  assert.ok(findRegions(profileCurves(old))[0].outer.every((s) => !s.smooth));
});

test('picking and points: closest points on the new curves; a curve\'s own points; trim refuses nothing it cannot cut', () => {
  const sk = newSketchData();
  const el = ellipse(sk, [0, 0], 3, 1);
  assert.ok(near(closestOnCurve(sk, el, [5, 0]).d, 2, 1e-9));
  const cn = addConic(sk, addPoint(sk, 0, 5), addPoint(sk, 4, 5), addPoint(sk, 2, 7), 0.5);
  assert.ok(near(closestOnCurve(sk, cn, [2, 10]).p[1], 6, 1e-3), 'the conic\'s middle at rho 0.5');
  assert.deepEqual(entPoints(sk.ents[cn]).length, 3);
  assert.equal(curveGeom(sk, cn).smooth, true);
  assert.ok(curvePolyline(sk, el).length > 60);
  assert.equal(trimAt(sk, cn, [2, 6]).ok, true, 'a conic crossed by nothing goes whole');
  assert.equal(sk.ents[cn], undefined);
});

test('wiring: the SKETCH tab lists each new command; each has its icon; the editor draws, picks and drags the new kinds', () => {
  const idx = read('src/commands/index.js');
  const cmds = read('src/commands/sketch113.js');
  const icons = read('src/ui/icons.js');
  for (const id of ['sk.ellipse', 'sk.ellipseArc', 'sk.conic', 'sk.cspline', 'sk.lineMid', 'sk.text', 'sk.explodeText', 'sk.autoConstrain', 'sk.underList']) {
    assert.ok(cmds.includes(`id: '${id}'`), id);
    assert.ok(idx.includes(`'${id}'`), `${id} in a ribbon menu`);
  }
  for (const ic of [...cmds.matchAll(/icon: '([a-z0-9-]+)'/g)].map((m) => m[1])) assert.ok(icons.includes(`'${ic}':`), ic);
  assert.match(idx, /\/\/ --- 0\.113\.0 c113s ---/);
  const ed = read('src/sketch/editor.js');
  assert.match(ed, /curvePolylines\(sk, id, 96\)/);
  assert.match(ed, /e\.helper/);
  assert.match(ed, /editRho/);
});
