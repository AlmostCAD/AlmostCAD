// CUT (0.116.0): the flat geometry of a part - bulged loops, exact areas and boxes, turns, clearance between parts,
// parts read from sketch regions and DXF files, fingerprints. Made-up parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  asLoop, bulgeArc, loopPoly, loopArea, loopBox, xformLoop, reverseLoop, orientLoop, partArea, normalizePart, placePart,
  shapeOf, clash, shapeDist, loopFromSegs, regionsToParts, curvesToParts, geomSig, pointInPoly, TOL,
} from '../src/cut/geom.js';
import { findRegions } from '../src/sketch/profiles.js';
import { writeDXF, readDXF, entitiesToCurves } from '../src/io/dxf.js';
import { dxfParts } from '../src/cut/sources.js';

const near = (a, b, t, what) => assert.ok(Math.abs(a - b) <= t, `${what}: ${a} vs ${b}`);
const rect = (w, h, x = 0, y = 0) => ({ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], b: [0, 0, 0, 0] });

test('a bulge is an arc: a half circle, a quarter both ways, its centre on the right side', () => {
  const a = bulgeArc([1, 0], [-1, 0], 1);
  near(a.r, 1, 1e-12, 'radius'); near(a.c[0], 0, 1e-12, 'centre x'); near(a.c[1], 0, 1e-12, 'centre y'); near(a.sweep, Math.PI, 1e-12, 'a half turn');
  const q = bulgeArc([1, 0], [0, 1], Math.tan(Math.PI / 8));
  near(q.c[0], 0, 1e-12, 'quarter: centre x'); near(q.c[1], 0, 1e-12, 'quarter: centre y');
  const cw = bulgeArc([0, 1], [1, 0], -Math.tan(Math.PI / 8));
  near(cw.c[0], 0, 1e-12, 'clockwise quarter: the same centre'); near(cw.sweep, -Math.PI / 2, 1e-12, 'clockwise sweep');
  assert.equal(bulgeArc([0, 0], [1, 0], 0), null, 'no bulge: straight');
});

test('areas and boxes are exact with arcs; a polygon of the arcs stands within the tolerance', () => {
  const disc = { pts: [[2, 0], [-2, 0]], b: [1, 1] };
  near(loopArea(disc), Math.PI * 4, 1e-12, 'two half arcs: a circle of radius 2');
  near(loopArea({ circle: [5, 5, 3] }), Math.PI * 9, 1e-12, 'a circle');
  const slot = { pts: [[0, 0], [4, 0], [4, 2], [0, 2]], b: [0, 1, 0, 1] };
  near(loopArea(slot), 8 + Math.PI, 1e-12, 'a slot: 4 x 2 and two half circles of radius 1');
  const b = loopBox(slot);
  near(b.x0, -1, 1e-12, 'its box reaches the left arc'); near(b.x1, 5, 1e-12, 'and the right one');
  const poly = loopPoly(slot);
  for (const p of poly) {
    // every point of the polygon is on the slot's outline (on an arc or a straight edge)
    const dl = Math.abs(Math.hypot(p[0] - 4, p[1] - 1) - 1), dr = Math.abs(Math.hypot(p[0], p[1] - 1) - 1);
    assert.ok(Math.min(dl, dr) < 1e-9 || Math.abs(p[1]) < 1e-9 || Math.abs(p[1] - 2) < 1e-9, `on the outline: ${p}`);
  }
  // chords stand off the arc by no more than TOL
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const sag = Math.min(Math.abs(Math.hypot(m[0] - 4, m[1] - 1) - 1), Math.abs(Math.hypot(m[0], m[1] - 1) - 1), Math.abs(m[1]), Math.abs(m[1] - 2));
    assert.ok(sag <= TOL + 1e-9, `chord sag ${sag}`);
  }
});

test('turns, moves, reversal and orientation keep the shape; normalizing puts the box at the origin', () => {
  const slot = { pts: [[0, 0], [4, 0], [4, 2], [0, 2]], b: [0, 1, 0, 1] };
  const t = xformLoop(slot, { a: 90, x: 10, y: 0 });
  near(loopArea(t), loopArea(slot), 1e-9, 'a turn keeps the area');
  const bt = loopBox(t);
  near(bt.x0, 8, 1e-9, 'turned a quarter: x from 8'); near(bt.y0, -1, 1e-9, 'y from -1');
  const r = reverseLoop(slot);
  near(loopArea(r), -loopArea(slot), 1e-9, 'walked the other way: the area changes sign, arcs too');
  near(loopArea(orientLoop(r, true)), loopArea(slot), 1e-9, 'oriented counter-clockwise again');
  const n = normalizePart({ outer: xformLoop(slot, { x: -7, y: 3 }), holes: [{ circle: [-5, 4, 0.25] }] });
  const bn = loopBox(n.outer);
  near(bn.x0, 0, 1e-12, 'normalized: x from 0'); near(bn.y0, 0, 1e-12, 'y from 0');
  assert.ok(loopArea(n.outer) > 0, 'outline counter-clockwise');
  near(partArea(n), 8 + Math.PI - Math.PI / 16, 1e-9, 'metal = outline less the hole');
  assert.deepEqual(asLoop([[0, 0], [1, 0], [0, 1]]).b, [0, 0, 0], 'a plain point list reads as straight segments');
});

test('clearance: apart, too close, overlapping, inside a hole (allowed or not), the gap exactly', () => {
  const A = shapeOf(placePart({ outer: rect(10, 10), holes: [rect(6, 6, 2, 2)] }, { x: 0, y: 0, a: 0 }));
  const B = (x, y, w = 2) => shapeOf(placePart({ outer: rect(w, w), holes: [] }, { x, y, a: 0 }));
  assert.equal(clash(A, B(10.25, 0), 0.25), null, 'exactly a gap apart: clear');
  assert.equal(clash(A, B(10.2, 0), 0.25), 'close', 'nearer than the gap: close');
  assert.equal(clash(A, B(9, 0), 0.25), 'overlap', 'crossing: overlap');
  assert.equal(clash(A, B(4, 4), 0.25), null, 'in the hole, a gap clear of it: allowed');
  assert.equal(clash(A, B(4, 4), 0.25, { inHoles: false }), 'overlap', 'parts in holes off: refused');
  assert.equal(clash(A, B(2.1, 4), 0.25), 'close', 'in the hole but near its edge: close');
  assert.equal(clash(B(20, 20, 1), shapeOf({ outer: rect(30, 30, 15, 15), holes: [] }), 0.25), 'overlap', 'wholly on another part\'s metal: overlap');
  near(shapeDist(A, B(13, 0)), 3, 1e-12, 'the distance between them');
  // arcs: two discs 2 apart centre to centre plus radii, by their chords plus the allowance
  const d1 = shapeOf({ outer: { circle: [0, 0, 1] }, holes: [] }), d2 = shapeOf({ outer: { circle: [2.26, 0, 1] }, holes: [] });
  assert.equal(clash(d1, d2, 0.25), null, 'discs 0.26 apart: clear (chords plus twice their sag)');
  assert.equal(clash(d1, shapeOf({ outer: { circle: [2.24, 0, 1] }, holes: [] }), 0.25), 'close', 'discs 0.24 apart: close');
  assert.ok(pointInPoly([5, 1], A.outer) && !pointInPoly([11, 1], A.outer), 'inside the outline');
});

test('parts from closed regions, even-odd: a ring and the washer drawn in its middle are two parts; the gap between them is not', () => {
  const curves = [
    { id: 'a', type: 'circle', c: [0, 0], r: 5 }, { id: 'b', type: 'circle', c: [0, 0], r: 3 }, { id: 'c', type: 'circle', c: [0, 0], r: 2 },
    { id: 'd', type: 'line', a: [10, 0], b: [14, 0] }, { id: 'e', type: 'line', a: [14, 0], b: [14, 3] }, { id: 'f', type: 'line', a: [14, 3], b: [10, 3] }, { id: 'g', type: 'line', a: [10, 3], b: [10, 0] },
  ];
  const parts = regionsToParts(findRegions(curves));
  const areas = parts.map((p) => Math.round(partArea(p) * 1000) / 1000).sort((x, y) => x - y);
  assert.deepEqual(areas, [12, Math.round(Math.PI * 4 * 1000) / 1000, Math.round(Math.PI * 16 * 1000) / 1000], `the 4 x 3 plate, the washer (r 2), the ring (5 to 3): ${areas}`);
  const ring = parts.find((p) => p.holes.length === 1);
  assert.ok(ring && ring.outer.circle && ring.holes[0].circle, 'circles stay circles');
  const loop = loopFromSegs([{ type: 'line', a: [0, 0], b: [2, 0] }, { type: 'arc', c: [2, 1], r: 1, a0: -Math.PI / 2, a1: Math.PI / 2, ccw: true }, { type: 'line', a: [2, 2], b: [0, 2] }, { type: 'line', a: [0, 2], b: [0, 0] }]);
  near(loopArea(loop), 4 + Math.PI / 2, 1e-12, 'a half-round end kept as an arc');
});

test('parts from a DXF file: closed outlines of the cut layers, arcs as arcs; ETCH marks left out', () => {
  const text = writeDXF({ units: 'in', layers: [{ name: '0', color: 7 }, { name: 'ETCH', color: 3 }], entities: [
    { type: 'POLYLINE', layer: '0', pts: [[0, 0], [6, 0], [6, 4], [0, 4]], bulges: [0, 0.4142135623730951, 0, 0], closed: true },
    { type: 'CIRCLE', layer: '0', c: [2, 2], r: 0.5 },
    { type: 'LINE', layer: '0', a: [20, 0], b: [23, 0] }, { type: 'LINE', layer: '0', a: [23, 0], b: [23, 3] }, { type: 'LINE', layer: '0', a: [23, 3], b: [20, 0] },
    { type: 'LINE', layer: 'ETCH', a: [1, 1], b: [5, 3] },
  ] });
  const r = dxfParts(text);
  assert.equal(r.parts.length, 2, 'two outlines: the plate (with its hole) and a triangle');
  const plate = r.parts[0];
  assert.equal(plate.holes.length, 1, 'the plate keeps its hole');
  assert.ok(plate.outer.b.some((v) => v !== 0), 'the bulged side is still an arc');
  assert.ok(r.warnings.some((w) => /ETCH/.test(w)), `the mark is said (${r.warnings})`);
  near(partArea(r.parts[1]), 4.5, 1e-9, 'the triangle');
  const curves = entitiesToCurves(readDXF(text).entities, { explode: true });
  assert.equal(curvesToParts(curves).parts.length, 2, 'the same through the curves');
});

test('a fingerprint changes with the geometry and not with nothing', () => {
  const p = normalizePart({ outer: rect(10, 5), holes: [{ circle: [2, 2, 0.5] }] });
  assert.equal(geomSig(p), geomSig(normalizePart({ outer: rect(10, 5), holes: [{ circle: [2, 2, 0.5] }] })), 'the same part: the same fingerprint');
  assert.notEqual(geomSig(p), geomSig(normalizePart({ outer: rect(10, 5.01), holes: [{ circle: [2, 2, 0.5] }] })), 'a hundredth taller: another');
  assert.notEqual(geomSig(p), geomSig(normalizePart({ outer: rect(10, 5), holes: [{ circle: [2, 2, 0.6] }] })), 'a bigger hole: another');
});
