// Other trades' IFC models as meshes (0.94.0, src/takeoff/ifcmesh.js): made-up IFC files written line by line, each
// shape's volume and box against what it must be (closed solids facing out, so a volume adds up), the units, the
// placements and mapped items (a mirror kept), cuts by half spaces and by solids, openings cut out of walls and slabs, the
// trades, the storeys, a model far from 0 kept exact, and the takeoff's own Export IFC read back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ifcMeshes, tradeOf, TRADES } from '../src/takeoff/ifcmesh.js';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { ifcOfTakeoff } from '../src/takeoff/ifc.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };
import { Step, R } from './fixtures/ifcstep.mjs';

const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b} (±${tol})`);
const rel = (a, b, k, what = '') => near(a, b, Math.abs(b) * k, what);
const F32 = 3e-5;   // (a volume from 32-bit floats, a few hundred inches out)
const INCH = { name: 'INCH', m: 0.0254 };
const byName = (r, name) => { const e = r.elements.find((x) => x.name === name); assert.ok(e, `an element "${name}"`); return e; };
const volume = (e) => {
  const P = e.positions, I = e.indices;
  let v = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  return v / 6;
};
/** How many of an element's triangles a line (a point, a direction; both ways) passes through. */
const hits = (e, o, d) => {
  const P = e.positions, I = e.indices;
  const at = (k) => [P[k * 3] + e.origin[0], P[k * 3 + 1] + e.origin[1], P[k * 3 + 2] + e.origin[2]];
  let n = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = at(I[t]), b = at(I[t + 1]), c = at(I[t + 2]);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) continue;
    const s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
    const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
    if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
    if (v < 0 || u + v > 1) continue;
    n++;
  }
  return n;
};
const read = (s) => { const r = ifcMeshes(s.text()); for (const e of r.elements) e.origin = r.origin; return r; };
const IN3 = 25.4 ** 3;

test('an extrusion in millimeters: inches, its box where its placements put it, its volume, its faces out', () => {
  const s = new Step();
  s.units('mm');
  const site = s.lp('$', [1000, 2000, 0]);
  // (a beam along X: the solid's Z is the world's X, its profile's X the world's Y)
  const beam = s.extrude(s.rect(200, 400), 6000, [0, 0, 3000], [1, 0, 0], [0, 1, 0]);
  s.el('IFCBEAM', 'B1', s.lp(site, [0, 0, 500]), [beam], { tag: '1234' });
  const r = read(s);
  assert.equal(r.schema, 'IFC4');
  assert.equal(r.unit, 'mm');
  near(r.inches, 1 / 25.4, 1e-12);
  const b = byName(r, 'B1');
  assert.equal(b.ifc, 'IFCBEAM');
  assert.equal(b.trade, 'structure');
  assert.equal(b.tag, '1234');
  assert.match(b.guid, /^g\d+$/);
  const mm = (v) => v / 25.4;
  [[1000, 7000], [2000 - 100, 2000 + 100], [3500 - 200, 3500 + 200]].forEach(([lo, hi], j) => { near(b.box.min[j], mm(lo), 1e-6, `min ${j}`); near(b.box.max[j], mm(hi), 1e-6, `max ${j}`); });
  rel(volume(b), (200 * 400 * 6000) / IN3, F32, 'volume (positive: the faces point out)');
  assert.deepEqual(b.approx, []);
  assert.ok(b.positions instanceof Float32Array && b.indices instanceof Uint32Array);
});

test('every profile IFC has, extruded: its area', () => {
  const s = new Step();
  s.units(INCH);
  const o = s.lp();
  const ax = () => s.ax2();
  const P = {
    rect: [s.add('IFCRECTANGLEPROFILEDEF', '.AREA.', '$', ax(), '4.', '2.'), 8],
    rounded: [s.add('IFCROUNDEDRECTANGLEPROFILEDEF', '.AREA.', '$', ax(), '4.', '2.', '0.5'), 8 - 4 * (0.25 - 0.5 * Math.sin(Math.PI / 8))],
    hollow: [s.add('IFCRECTANGLEHOLLOWPROFILEDEF', '.AREA.', '$', ax(), '4.', '2.', '0.25', '$', '$'), 8 - 3.5 * 1.5],
    circle: [s.add('IFCCIRCLEPROFILEDEF', '.AREA.', '$', ax(), '1.'), 12 * Math.sin(Math.PI / 12)],
    tube: [s.add('IFCCIRCLEHOLLOWPROFILEDEF', '.AREA.', '$', ax(), '1.', '0.2'), 12 * Math.sin(Math.PI / 12) * (1 - 0.64)],
    ellipse: [s.add('IFCELLIPSEPROFILEDEF', '.AREA.', '$', ax(), '2.', '1.'), 24 * Math.sin(Math.PI / 12)],
    trapezium: [s.add('IFCTRAPEZIUMPROFILEDEF', '.AREA.', '$', ax(), '4.', '2.', '1.', '1.'), 3],
    I: [s.add('IFCISHAPEPROFILEDEF', '.AREA.', '$', ax(), '4.', '6.', '0.5', '0.5', '$', '$', '$'), 6.5],
    asymI: [s.add('IFCASYMMETRICISHAPEPROFILEDEF', '.AREA.', '$', ax(), '4.', '6.', '0.5', '0.5', '$', '2.', '0.75', '$', '$', '$', '$', '$'), 2 + 1.5 + 2.375],
    L: [s.add('IFCLSHAPEPROFILEDEF', '.AREA.', '$', ax(), '4.', '3.', '0.5', '$', '$', '$'), 3.25],
    T: [s.add('IFCTSHAPEPROFILEDEF', '.AREA.', '$', ax(), '4.', '3.', '0.5', '0.5', '$', '$', '$', '$', '$'), 3.25],
    U: [s.add('IFCUSHAPEPROFILEDEF', '.AREA.', '$', ax(), '4.', '2.', '0.5', '0.5', '$', '$', '$'), 3.5],
    C: [s.add('IFCCSHAPEPROFILEDEF', '.AREA.', '$', ax(), '4.', '2.', '0.25', '0.75', '$'), 8 - 1.75 * 3.5 + 2 * 0.25 * 0.5],
    Z: [s.add('IFCZSHAPEPROFILEDEF', '.AREA.', '$', ax(), '4.', '2.', '0.5', '0.5', '$', '$'), 3.5],
  };
  P.composite = [s.add('IFCCOMPOSITEPROFILEDEF', '.AREA.', '$', `(${s.rect(2, 1, [-2, 0])},${s.rect(2, 1, [2, 0])})`, '$'), 4];
  P.derived = [s.add('IFCDERIVEDPROFILEDEF', '.AREA.', '$', s.rect(2, 1), s.add('IFCCARTESIANTRANSFORMATIONOPERATOR2D', '$', '$', s.pt(10, 0), '$'), '$'), 2];
  P.mirrored = [s.add('IFCMIRROREDPROFILEDEF', '.AREA.', '$', P.L[0], '*', '$'), 3.25];
  let x = 0;
  for (const [name, [prof]] of Object.entries(P)) { s.el('IFCMEMBER', name, o, [s.extrude(prof, 1, [x, 0, 0])]); x += 100; }
  const r = read(s);
  assert.equal(r.unit, 'in');
  for (const [name, [, area]] of Object.entries(P)) {
    const e = byName(r, name);
    rel(volume(e), area, F32, name);
    assert.deepEqual(e.approx, [], name);
  }
  // the derived one moved, the mirrored L the L turned over
  near(byName(r, 'derived').box.min[0], 1500 + 9, 1e-9);
  const L = byName(r, 'L').box, M = byName(r, 'mirrored').box;
  near(M.max[0] - 1600, -(L.min[0] - 900), 1e-9, 'mirrored: its right where the L has its left');
});

test('curves: polylines, a circle hole, an indexed curve with an arc, a composite with a trimmed circle in degrees', () => {
  const s = new Step();
  s.units(INCH, 'deg');
  const o = s.lp();
  const outer = s.polyline([[0, 0], [100, 0], [100, 50], [0, 50], [0, 0]]);
  const hole = s.add('IFCCIRCLE', s.ax2([30, 25]), '10.');
  const withVoid = s.add('IFCARBITRARYPROFILEDEFWITHVOIDS', '.AREA.', '$', outer, `(${hole})`);
  const list = s.add('IFCCARTESIANPOINTLIST2D', '((0.,0.),(10.,0.),(15.,5.),(10.,10.),(0.,10.))');
  const dee = s.add('IFCARBITRARYCLOSEDPROFILEDEF', '.AREA.', '$', s.add('IFCINDEXEDPOLYCURVE', list, '(IFCLINEINDEX((1,2)),IFCARCINDEX((2,3,4)),IFCLINEINDEX((4,5,1)))', '.F.'));
  const quarter = s.add('IFCTRIMMEDCURVE', s.add('IFCCIRCLE', s.ax2([0, 0]), '10.'), '(IFCPARAMETERVALUE(0.))', '(IFCPARAMETERVALUE(90.))', '.T.', '.PARAMETER.');
  const seg = (c, same = '.T.') => s.add('IFCCOMPOSITECURVESEGMENT', '.CONTINUOUS.', same, c);
  const comp = s.add('IFCCOMPOSITECURVE', `(${seg(s.polyline([[0, 0], [10, 0]]))},${seg(quarter)},${seg(s.polyline([[0, 0], [0, 10]]), '.F.')})`, '.F.');
  const fan = s.add('IFCARBITRARYCLOSEDPROFILEDEF', '.AREA.', '$', comp);
  s.el('IFCSLAB', 'void', o, [s.extrude(withVoid, 1)]);
  s.el('IFCSLAB', 'dee', o, [s.extrude(dee, 1, [200, 0, 0])]);
  s.el('IFCSLAB', 'quarter', o, [s.extrude(fan, 1, [300, 0, 0])]);
  const r = read(s);
  rel(volume(byName(r, 'void')), 5000 - 1200 * Math.sin(Math.PI / 12), F32, 'a rectangle less a 24-sided circle');
  rel(volume(byName(r, 'dee')), 100 + 150 * Math.sin(Math.PI / 12), F32, 'a square and a half circle (12 sides)');
  rel(volume(byName(r, 'quarter')), 300 * Math.sin(Math.PI / 12), F32, 'a quarter circle (6 sides), its angles in degrees');
  near(byName(r, 'quarter').box.max[1], 10, 1e-9);
  near(byName(r, 'dee').box.max[0], 215, 1e-9, 'the arc through its middle point');
});

test('revolved, swept, CSG solids and boxes: their volumes, faces out', () => {
  const s = new Step();
  s.units(INCH);
  const o = s.lp();
  // a ring: a 1x1 square from 1 to 2 off the axis, turned whole about the Y axis; and a quarter turn (an elbow)
  const sq = s.rect(1, 1, [1.5, 0.5]);
  const axis = s.add('IFCAXIS1PLACEMENT', s.pt(0, 0, 0), s.dir(0, 1, 0));
  s.el('IFCPIPEFITTING', 'ring', o, [s.add('IFCREVOLVEDAREASOLID', sq, s.ax3(), axis, R(2 * Math.PI))]);
  s.el('IFCPIPEFITTING', 'elbow', o, [s.add('IFCREVOLVEDAREASOLID', sq, s.ax3([10, 0, 0]), axis, R(Math.PI / 2))]);
  // a pipe: a disk swept along two legs of 100
  s.el('IFCPIPESEGMENT', 'pipe', o, [s.add('IFCSWEPTDISKSOLID', s.polyline([[0, 0, 50], [100, 0, 50], [100, 100, 50]]), '5.', '$', '$', '$')]);
  const csg = (x) => s.add('IFCCSGSOLID', x);
  s.el('IFCBUILDINGELEMENTPROXY', 'block', o, [csg(s.add('IFCBLOCK', s.ax3([200, 0, 0]), '2.', '3.', '4.'))]);
  s.el('IFCBUILDINGELEMENTPROXY', 'cylinder', o, [csg(s.add('IFCRIGHTCIRCULARCYLINDER', s.ax3([300, 0, 0]), '2.', '1.'))]);
  s.el('IFCBUILDINGELEMENTPROXY', 'cone', o, [s.add('IFCRIGHTCIRCULARCONE', s.ax3([400, 0, 0]), '3.', '1.')]);
  s.el('IFCBUILDINGELEMENTPROXY', 'pyramid', o, [s.add('IFCRECTANGULARPYRAMID', s.ax3([500, 0, 0]), '2.', '2.', '3.')]);
  s.el('IFCBUILDINGELEMENTPROXY', 'sphere', o, [s.add('IFCSPHERE', s.ax3([600, 0, 0]), '1.')]);
  s.el('IFCBUILDINGELEMENTPROXY', 'bbox', o, [s.add('IFCBOUNDINGBOX', s.pt(700, 0, 0), '1.', '2.', '3.')], { rep: 'Box' });
  const r = read(s);
  const pappus = (frac) => frac * 2 * Math.PI * 1.5 * 1;
  for (const [n, frac] of [['ring', 1], ['elbow', 0.25]]) { const v = volume(byName(r, n)); assert.ok(v > 0, `${n} faces out`); rel(v, pappus(frac), 0.02, `${n} (Pappus)`); }
  // (the elbow: the square from 1 to 2 off the axis turned a quarter about Y from its position, x 10 to 12, z 0 down to -2)
  const eb = byName(r, 'elbow').box;
  [[eb.min[0], 10], [eb.max[0], 12], [eb.min[2], -2], [eb.max[2], 0], [eb.max[1], 1]].forEach(([v, x]) => near(v, x, 1e-5, 'elbow'));
  const pipe = volume(byName(r, 'pipe'));
  rel(pipe, 8 * 25 * Math.sin(Math.PI / 8) * 200, 0.01, 'the pipe: a 16-sided disk along 200');
  const pb = byName(r, 'pipe').box;
  near(pb.max[1], 100, 1e-4, 'the pipe ends square to its last leg');
  near(pb.max[0], 105, 1e-4, 'its outside corner mitred');
  near(pb.min[1], -5, 1e-4);
  rel(volume(byName(r, 'block')), 24, F32, 'block');
  rel(volume(byName(r, 'cylinder')), 2 * 12 * Math.sin(Math.PI / 12), F32, 'cylinder');
  rel(volume(byName(r, 'cone')), (3 * 12 * Math.sin(Math.PI / 12)) / 3, F32, 'cone');
  rel(volume(byName(r, 'pyramid')), 4, F32, 'pyramid');
  const sph = volume(byName(r, 'sphere'));
  assert.ok(sph > 0);
  rel(sph, (4 / 3) * Math.PI, 0.06, 'sphere');
  rel(volume(byName(r, 'bbox')), 6, F32, 'the Box representation');
  assert.deepEqual(byName(r, 'bbox').approx, ['box']);
});

test('breps and face sets: a cube written inside out comes out right, a plate with a hole, an open surface', () => {
  const s = new Step();
  s.units(INCH);
  const o = s.lp();
  const C = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((p) => p.map((v) => v * 10));
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const P = C.map((p) => s.pt(...p));
  const face = (q, flip) => s.add('IFCFACE', `(${s.add('IFCFACEOUTERBOUND', s.add('IFCPOLYLOOP', `(${(flip ? q.slice().reverse() : q).map((k) => P[k]).join(',')})`), '.T.')})`);
  s.el('IFCCOLUMN', 'brep', o, [s.add('IFCFACETEDBREP', s.add('IFCCLOSEDSHELL', `(${quads.map((q) => face(q, false)).join(',')})`))]);
  s.el('IFCCOLUMN', 'inside out', o, [s.add('IFCFACETEDBREP', s.add('IFCCLOSEDSHELL', `(${quads.map((q) => face(q, true)).join(',')})`))]);
  const list = s.add('IFCCARTESIANPOINTLIST3D', `(${C.map((p) => `(${p.map(R).join(',')})`).join(',')})`);
  const tris = quads.flatMap((q) => [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]).map((t) => `(${t.map((k) => k + 1).join(',')})`).join(',');
  s.el('IFCCOLUMN', 'triangles', o, [s.add('IFCTRIANGULATEDFACESET', list, '$', '.T.', `(${tris})`, '$')]);
  // a 10 x 10 plate 1 thick with a 4 x 4 hole: faces with voids
  const pl = s.add('IFCCARTESIANPOINTLIST3D', '((0.,0.,0.),(10.,0.,0.),(10.,10.,0.),(0.,10.,0.),(3.,3.,0.),(7.,3.,0.),(7.,7.,0.),(3.,7.,0.),(0.,0.,1.),(10.,0.,1.),(10.,10.,1.),(0.,10.,1.),(3.,3.,1.),(7.,3.,1.),(7.,7.,1.),(3.,7.,1.))');
  const F = (...k) => s.add('IFCINDEXEDPOLYGONALFACE', `(${k.join(',')})`);
  const faces = [
    s.add('IFCINDEXEDPOLYGONALFACEWITHVOIDS', '(1,4,3,2)', '((5,6,7,8))'), s.add('IFCINDEXEDPOLYGONALFACEWITHVOIDS', '(9,10,11,12)', '((13,16,15,14))'),
    F(1, 2, 10, 9), F(2, 3, 11, 10), F(3, 4, 12, 11), F(4, 1, 9, 12), F(5, 13, 14, 6), F(6, 14, 15, 7), F(7, 15, 16, 8), F(8, 16, 13, 5),
  ];
  s.el('IFCPLATE', 'plate', o, [s.add('IFCPOLYGONALFACESET', pl, '.T.', `(${faces.join(',')})`, '$')]);
  s.el('IFCCOVERING', 'surface', o, [s.add('IFCSHELLBASEDSURFACEMODEL', `(${s.add('IFCOPENSHELL', `(${face(quads[0], false)})`)})`)]);
  const r = read(s);
  for (const n of ['brep', 'inside out', 'triangles']) rel(volume(byName(r, n)), 1000, F32, n);
  rel(volume(byName(r, 'plate')), 100 - 16, F32, 'the plate less its hole');
  assert.equal(hits(byName(r, 'plate'), [5.3, 4.6, -1], [0, 0, 1]), 0, 'nothing in the hole');
  assert.equal(hits(byName(r, 'plate'), [1.3, 0.7, -1], [0, 0, 1]), 2, 'its two faces beside it');
  assert.equal(byName(r, 'surface').indices.length / 3, 2, 'an open surface: its one face');
});

test('mapped items: a type placed, scaled and mirrored', () => {
  const s = new Step();
  s.units(INCH);
  const o = s.lp();
  // a type: a 2 x 1 x 1 block from its own origin at (1, 1, 0)
  const typeRep = s.add('IFCSHAPEREPRESENTATION', '$', "'Body'", "'SweptSolid'", `(${s.extrude(s.rect(2, 1, [2, 1.5]), 1)})`);
  const map = s.add('IFCREPRESENTATIONMAP', s.ax3([1, 1, 0]), typeRep);
  const op = (...a) => s.add('IFCCARTESIANTRANSFORMATIONOPERATOR3D', ...a);
  s.el('IFCFURNITURE', 'placed', o, [s.add('IFCMAPPEDITEM', map, op('$', '$', s.pt(100, 0, 0), '$', '$'))]);
  s.el('IFCFURNITURE', 'scaled', o, [s.add('IFCMAPPEDITEM', map, op('$', '$', s.pt(200, 0, 0), '2.', '$'))]);
  s.el('IFCFURNITURE', 'mirrored', o, [s.add('IFCMAPPEDITEM', map, op('$', s.dir(0, -1, 0), s.pt(300, 0, 0), '$', '$'))]);
  const r = read(s);
  const p = byName(r, 'placed').box;
  // (the type's own origin then the target: Target x Origin)
  assert.deepEqual([p.min, p.max].map((v) => v.map((x) => Math.round(x * 1e6) / 1e6)), [[102, 2, 0], [104, 3, 1]]);
  rel(volume(byName(r, 'scaled')), 16, F32, 'twice as big each way');
  const m = byName(r, 'mirrored');
  rel(volume(m), 2, F32, 'a mirror keeps its faces out');
  near(m.box.max[1], -2, 1e-9, 'turned over the X axis');
  near(m.box.min[2], 0, 1e-9, 'and not upside down');
});

test('booleans: half spaces by their flag, a bounded one, a solid cut out, a union', () => {
  const s = new Step();
  s.units(INCH);
  const o = s.lp();
  const block = (x) => s.extrude(s.rect(10, 10, [x + 5, 5]), 10);
  const half = (flag, z = 5) => s.add('IFCHALFSPACESOLID', s.add('IFCPLANE', s.ax3([0, 0, z])), flag);
  const cut = (a, b) => s.add('IFCBOOLEANCLIPPINGRESULT', '.DIFFERENCE.', a, b);
  s.el('IFCWALL', 'keep below', o, [cut(block(0), half('.F.'))]);
  s.el('IFCWALL', 'keep above', o, [cut(block(100), half('.T.'))]);
  const bounded = (pts) => s.add('IFCPOLYGONALBOUNDEDHALFSPACE', s.add('IFCPLANE', s.ax3([0, 0, 5])), '.F.', s.ax3(), s.polyline(pts));
  s.el('IFCWALL', 'bounded all', o, [cut(block(200), bounded([[190, -10], [220, -10], [220, 20], [190, 20], [190, -10]]))]);
  s.el('IFCWALL', 'bounded half', o, [cut(block(300), bounded([[290, -10], [305, -10], [305, 20], [290, 20], [290, -10]]))]);
  // a 4 x 4 hole right through, and a union of two blocks
  s.el('IFCWALL', 'holed', o, [s.add('IFCBOOLEANRESULT', '.DIFFERENCE.', block(400), s.extrude(s.rect(4, 4, [405, 5]), 12, [0, 0, -1]))]);
  s.el('IFCWALL', 'union', o, [s.add('IFCBOOLEANRESULT', '.UNION.', block(500), block(520))]);
  const r = read(s);
  near(byName(r, 'keep below').box.max[2], 5, 1e-9, '.F.: the normal points into what is taken off');
  near(byName(r, 'keep below').box.min[2], 0, 1e-9);
  near(byName(r, 'keep above').box.min[2], 5, 1e-9, '.T.: the normal points away from it');
  near(byName(r, 'bounded all').box.max[2], 5, 1e-9, 'a bounded half space round the whole element: cut');
  assert.deepEqual(byName(r, 'bounded all').approx, []);
  const bh = byName(r, 'bounded half');
  assert.deepEqual(bh.approx, [], 'cut exactly inside its bounds');
  assert.equal(hits(bh, [302.3, 5.7, -1], [0, 0, 1]), 1, 'inside its bounds: cut at 5, its bottom alone (the cut left open)');
  assert.equal(hits(bh, [307.3, 5.7, -1], [0, 0, 1]), 2, 'outside them: its bottom and its top');
  near(bh.box.max[2], 10, 1e-9, 'outside them: whole');
  const holed = byName(r, 'holed');
  assert.equal(hits(holed, [405.3, 4.6, -5], [0, 0, 1]), 0, 'a line down the hole meets nothing');
  assert.equal(hits(holed, [401.3, 1.7, -5], [0, 0, 1]), 2, 'beside it: the top and the bottom');
  assert.deepEqual(holed.approx, []);
  rel(volume(byName(r, 'union')), 2000, F32);
});

test('openings: a duct\'s sleeve through a wall and a shaft through a slab are cut out', () => {
  const s = new Step();
  s.units('mm');
  const o = s.lp();
  // a wall 4000 long, 200 thick, 3000 high along X; a 600 x 600 opening at x 2000, z 1500 (its own placement in the wall's)
  const wp = s.lp(o, [0, 0, 0]);
  const wall = s.el('IFCWALL', 'wall', wp, [s.extrude(s.rect(4000, 200, [2000, 0]), 3000)]);
  const op = s.el('IFCOPENINGELEMENT', 'opening', s.lp(wp, [2000, 0, 1500], [0, 1, 0], [1, 0, 0]), [s.extrude(s.rect(600, 600), 400, [0, 0, -200])]);
  s.add('IFCRELVOIDSELEMENT', "'v1'", '$', '$', '$', wall, op);
  // a slab with a round shaft
  const slab = s.el('IFCSLAB', 'slab', o, [s.extrude(s.rect(5000, 5000, [2500, 2500]), 200, [0, 0, 3000])]);
  const shaft = s.el('IFCOPENINGELEMENT', 'shaft', s.lp(o, [1000, 1000, 2900]), [s.extrude(s.add('IFCCIRCLEPROFILEDEF', '.AREA.', '$', s.ax2(), '300.'), 400)]);
  s.add('IFCRELVOIDSELEMENT', "'v2'", '$', '$', '$', slab, shaft);
  const r = read(s);
  assert.equal(r.elements.length, 2, 'the openings are no elements');
  const w = byName(r, 'wall'), sl = byName(r, 'slab');
  const IN = (v) => v / 25.4;
  assert.equal(hits(w, [IN(2000), IN(-500), IN(1500)], [0, 1, 0]), 0, 'through the opening: nothing');
  assert.equal(hits(w, [IN(2350), IN(-500), IN(1500)], [0, 1, 0]), 2, 'beside it: the wall\'s two faces');
  assert.equal(hits(sl, [IN(1000), IN(1000), 0], [0, 0, 1]), 0, 'down the shaft: nothing');
  assert.equal(hits(sl, [IN(1400), IN(1000), 0], [0, 0, 1]), 2, 'beside it: the slab');
  assert.deepEqual(w.approx, []);
});

test('trades: by class, by the type\'s class, by the system, by words', () => {
  assert.deepEqual(TRADES.map(([k]) => k), ['structure', 'architecture', 'piping', 'fire', 'electrical', 'mechanical', 'other']);
  assert.equal(tradeOf('IFCBEAM'), 'structure');
  assert.equal(tradeOf('IFCCOVERING', 'ACT ceiling'), 'architecture');
  assert.equal(tradeOf('IFCPIPESEGMENT', 'Domestic Cold Water'), 'piping');
  assert.equal(tradeOf('IFCPIPESEGMENT', 'Wet Sprinkler'), 'fire');
  assert.equal(tradeOf('IFCFIRESUPPRESSIONTERMINAL'), 'fire');
  assert.equal(tradeOf('IFCCABLECARRIERSEGMENT'), 'electrical');
  assert.equal(tradeOf('IFCDUCTSEGMENT'), 'mechanical');
  assert.equal(tradeOf('IFCFLOWSEGMENT', '', 'IFCPIPESEGMENTTYPE'), 'piping', 'IFC2x3: the type says');
  assert.equal(tradeOf('IFCFLOWSEGMENT', 'Wet Fire Protection', 'IFCPIPESEGMENTTYPE'), 'fire');
  assert.equal(tradeOf('IFCFLOWTERMINAL', '', 'IFCLIGHTFIXTURETYPE'), 'electrical');
  assert.equal(tradeOf('IFCFLOWSEGMENT', 'Supply Air 3'), 'mechanical');
  assert.equal(tradeOf('IFCBUILDINGELEMENTPROXY', 'Cable Tray - Ladder'), 'electrical');
  assert.equal(tradeOf('IFCBUILDINGELEMENTPROXY', 'W12x26 steel'), 'structure');
  assert.equal(tradeOf('IFCBUILDINGELEMENTPROXY', 'Thing'), 'other');
  // in a model: the type and the system through their relations
  const s = new Step('IFC2X3');
  s.units('mm');
  const o = s.lp();
  const body = () => s.extrude(s.add('IFCCIRCLEPROFILEDEF', '.AREA.', '$', s.ax2(), '50.'), 1000);
  const p1 = s.el('IFCFLOWSEGMENT', 'Pipe 1', o, [body()]);
  const p2 = s.el('IFCFLOWSEGMENT', 'Pipe 2', o, [body()]);
  const t = s.add('IFCPIPESEGMENTTYPE', "'t1'", '$', "'Steel - Sch 40'", '$', '$', '$', '$', '$', '$', '.RIGIDSEGMENT.');
  s.add('IFCRELDEFINESBYTYPE', "'r1'", '$', '$', '$', `(${p1},${p2})`, t);
  const sys = s.add('IFCSYSTEM', "'s1'", '$', "'Wet Fire Protection 1'", '$', '$');
  s.add('IFCRELASSIGNSTOGROUP', "'r2'", '$', '$', '$', `(${p2})`, '$', sys);
  const r = read(s);
  assert.equal(r.schema, 'IFC2X3');
  assert.equal(byName(r, 'Pipe 1').trade, 'piping');
  assert.equal(byName(r, 'Pipe 1').type, 'Steel - Sch 40');
  assert.equal(byName(r, 'Pipe 2').trade, 'fire');
  assert.equal(byName(r, 'Pipe 2').system, 'Wet Fire Protection 1');
});

test('storeys, parts of an assembly, what has no body, what it cannot read, a placement it does not know', () => {
  const s = new Step();
  s.units('mm');
  const site = s.lp('$', [0, 0, 0]);
  const l2p = s.lp(site, [0, 0, 4000]);
  const l1 = s.add('IFCBUILDINGSTOREY', "'st1'", '$', "'Level 1'", '$', '$', s.lp(site), '$', '$', '.ELEMENT.', '0.');
  const l2 = s.add('IFCBUILDINGSTOREY', "'st2'", '$', "'Level 2'", '$', '$', l2p, '$', '$', '.ELEMENT.', '4000.');
  const col = s.el('IFCCOLUMN', 'col', s.lp(l2p), [s.extrude(s.rect(300, 300), 3000)]);
  const cw = s.add('IFCCURTAINWALL', "'cw'", '$', "'CW'", '$', '$', s.lp(l2p), '$', '$', '$');
  const panel = s.el('IFCPLATE', 'panel', s.lp(l2p, [1000, 0, 0]), [s.extrude(s.rect(1000, 20), 2000)]);
  s.add('IFCRELAGGREGATES', "'a1'", '$', '$', '$', cw, `(${panel})`);
  s.add('IFCRELCONTAINEDINSPATIALSTRUCTURE', "'c1'", '$', '$', '$', `(${col},${cw})`, l2);
  // an axis only (no body): not an element, not skipped; a body of curves only: skipped
  s.el('IFCBEAM', 'axis only', s.lp(l2p), [s.polyline([[0, 0, 0], [1000, 0, 0]])], { rep: 'Axis' });
  s.el('IFCBEAM', 'curves', s.lp(l2p), [s.polyline([[0, 0, 0], [1000, 0, 0]])]);
  // an advanced brep: its box, said so
  const ab = s.add('IFCADVANCEDBREP', s.add('IFCCLOSEDSHELL', `(${s.add('IFCADVANCEDFACE', `(${s.add('IFCFACEOUTERBOUND', s.add('IFCPOLYLOOP', `(${s.pt(0, 0, 0)},${s.pt(500, 0, 0)},${s.pt(500, 500, 300)})`), '.T.')})`, '$', '.T.')})`));
  s.el('IFCMEMBER', 'advanced', s.lp(l2p), [ab]);
  s.el('IFCMEMBER', 'on a grid', s.add('IFCGRIDPLACEMENT', '$', '$'), [s.extrude(s.rect(10, 10), 10)]);
  const r = read(s);
  assert.deepEqual(r.storeys.map((x) => [x.name, Math.round(x.elev * 254) / 10]), [['Level 1', 0], ['Level 2', 4000]], 'by their placements, low to high');
  assert.equal(byName(r, 'col').storey, Number(l2.slice(1)));
  assert.equal(byName(r, 'panel').storey, Number(l2.slice(1)), 'a part: its assembly\'s storey');
  assert.ok(!r.elements.some((e) => e.name === 'axis only' || e.name === 'curves' || e.name === 'CW'));
  assert.deepEqual(r.skipped, { IFCBEAM: 1 }, 'the body of curves');
  const adv = byName(r, 'advanced');
  assert.deepEqual(adv.approx, ['box']);
  near(adv.box.max[2], (4000 + 300) / 25.4, 1e-6);
  assert.ok(r.warnings.some((w) => /IFCGRIDPLACEMENT/.test(w)), r.warnings.join('; '));
  assert.ok(byName(r, 'on a grid'));
  void l1;
});

test('a model far from 0 (survey coordinates): an origin near it, every point kept within a thousandth', () => {
  const s = new Step();
  s.units('m');
  const far = s.lp('$', [500000, 4000000, 120]);
  s.el('IFCCOLUMN', 'far', far, [s.extrude(s.rect(0.3, 0.3, [0.15, 0.15]), 3)]);
  s.el('IFCCOLUMN', 'next', s.lp(far, [10, 0, 0]), [s.extrude(s.rect(0.3, 0.3, [0.15, 0.15]), 3)]);
  const r = read(s);
  assert.equal(r.unit, 'm');
  const M = 100 / 2.54;
  assert.ok(Math.abs(r.origin[0] - 500005 * M) < 1000 && Math.abs(r.origin[1] - 4000000 * M) < 1000, `origin ${r.origin}`);
  for (const [n, x0] of [['far', 500000], ['next', 500010]]) {
    const e = byName(r, n);
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < e.positions.length; k += 3) { lo = Math.min(lo, e.positions[k]); hi = Math.max(hi, e.positions[k]); }
    near(lo + r.origin[0], x0 * M, 0.001, `${n} x from its origin`);
    near(hi - lo, 0.3 * M, 0.001, `${n} width`);
    near(e.box.min[2], 120 * M, 1e-6);
  }
});

test('the takeoff\'s own Export IFC read back: every element, where TAKEOFF draws it, all mechanical', () => {
  const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
  const SAMPLE = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
  const job = normalizeJob(JSON.parse(JSON.stringify(SAMPLE)), { standards: STD });
  const model = buildModel(job, { standards: STD });
  const out = ifcOfTakeoff(job, model, { standards: STD, when: new Date('2026-11-06T12:00:00Z') });
  const r = ifcMeshes(out.text);
  assert.equal(r.elements.length, out.elements, 'each element written has a body read');
  assert.deepEqual(r.skipped, {});
  assert.ok(r.elements.every((e) => e.trade === 'mechanical'), JSON.stringify([...new Set(r.elements.map((e) => `${e.ifc}:${e.trade}`))]));
  assert.ok(r.elements.every((e) => !e.approx.length));
  // the duct, boxes and unit (not the air devices and flex, which the clash boxes leave out): where the model's boxes are
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of model.boxes) {
    for (const su of [-1, 1]) for (const sv of [-1, 1]) for (const sw of [-1, 1]) for (let j = 0; j < 3; j++) {
      const v = b.c[j] + su * b.h[0] * b.ax[0][j] + sv * b.h[1] * b.ax[1][j] + sw * b.h[2] * b.ax[2][j];
      lo[j] = Math.min(lo[j], v); hi[j] = Math.max(hi[j], v);
    }
  }
  const sel = r.elements.filter((e) => e.ifc !== 'IFCAIRTERMINAL' && !/Flex/.test(e.name));
  const glo = [0, 1, 2].map((j) => Math.min(...sel.map((e) => e.box.min[j]))), ghi = [0, 1, 2].map((j) => Math.max(...sel.map((e) => e.box.max[j])));
  for (let j = 0; j < 3; j++) { near(glo[j], lo[j], 2.5, `min ${j}`); near(ghi[j], hi[j], 2.5, `max ${j}`); }
  for (const e of r.elements) assert.ok(volume({ ...e, origin: r.origin }) > 0, `${e.ifc} ${e.name}: faces out`);
});
