// The takeoff as an IFC file (0.93.0, the shop drawing plan's update 5, part 3 - the roadmap: "The duct exports as IFC
// for coordination"): TAKEOFF > BUILD > SEND > Export IFC… writes the built duct as IFC4 (ISO 10303-21 text, the
// Reference View), every piece an element with its true shape - the shape the TAKEOFF 3D view draws (render.js), each
// straight cut at its joints as the shop drawing numbers it - in its air system, on its level, so any coordination
// tool or IFC viewer loads it beside the other trades' models and clashes it. Pure
// (Node-tested): no DOM, no packages.
//
//   ifcOfTakeoff(job, model, { hangers, numbers, standards, name, units, offset, rotDeg, storey, elevation, author, app,
//       when, only, ports, schema })
//       -> { text, counts: { <IFC entity>: n }, groups: { duct, fittings, ... }, elements, skipped: [{ what, why }], schema, ports, connections, openPorts }
//     model: geometry.js buildModel's { pieces, parts } (a line left out of the takeoff is left out here too);
//     hangers: engine.js builtHangers (laid out hangers) or null; numbers: shoppieces.js camNumbers
//     ({ <shop piece id>: { n, dwg } } - a numbered piece's Tag is its sheet's drawing number and its number);
//     units 'mm' (default) or 'ft'; offset [x, y, z] inches and rotDeg (degrees counter-clockwise from above): where
//     the takeoff's plan lands in the project's coordinates (x' = R x + offset); storey / elevation: the level's name
//     and its height (inches) - the takeoff's heights are over its floor; only: a Set of IFC_GROUPS keys to write
//     (null: all); quantities: write IFC base quantities on every duct segment and fitting (default true; see
//     "Base quantities" below).
//   Base quantities (0.100.0, the idea from ifc-lite's base quantities): buildingSMART's Qto_DuctSegmentBaseQuantities on each
//     IfcDuctSegment and Qto_DuctFittingBaseQuantities on each IfcDuctFitting, an IfcElementQuantity related by
//     IfcRelDefinesByProperties: Length (the file's length unit, along the run's centerline: a straight cut's length, an
//     elbow's arc, a transition's path), GrossCrossSectionArea (the takeoff's size, outside of the metal), NetCrossSectionArea
//     (the metal only, from the gauge's thickness), OuterSurfaceArea (the metal, no liner; square meters, the file's area
//     unit) and GrossWeight (that area times the gauge's pounds per square foot, SMACNA Table A.1: kilograms). A quantity the
//     takeoff has no number for (no gauge set, no length) is left out, never invented.
//   ports (0.104.0, default false here, on in the Export IFC window): every piece's openings written as IFCDISTRIBUTIONPORT
//     nested in it (IFCRELNESTS) and the openings that meet (ifcports.js: same system, within the fitting model's coincide
//     distance, facing each other) joined by IFCRELCONNECTSPORTS; the answer adds connections, openPorts and ports. schema
//     'IFC4' (default) | 'IFC4X3_ADD2': IFC_SCHEMAS. With ports false and schema IFC4 the text is what 0.103.0 wrote.
//   IFC_GROUPS  the groups of the Export IFC window, in its order ([key, label])
//   ifcGuid(key) -> a 22-character IFC GlobalId, the same for the same key: an element keeps its id from one export to
//     the next (a model updated in a coordination tool keeps its elements) - pieces by cuts.js modelPieceIds, parts by
//     their key, hangers by their id
//   IFC_SCHEMA  { <ENTITY>: attribute count } of every entity the writer writes (IFC4 ADD2 TC1): the tests read the file
//     back against it
//
// Lengths are the takeoff's inches times 25.4 (millimeters) or over 12 (feet); angles in radians. Each element sits at
// its own reference point on the storey (its geometry close to it: viewers that draw in single precision stay exact
// far from the origin).
import { v3, arcPoints, END_LOOK, levelWidthDir } from './geometry.js';
import { accessoryKind, fittingLabelOf } from '../duct/jdfittings.js';
import { cutLengths, jointLength, modelPieceIds } from './cuts.js';
import { modelPieceFab } from './fab.js';
import { sizeText, sizeArea, findItem, runSystemLabel, pieceWall, pieceLiner, WALLS } from './job.js';
import { scopeOf } from './scopes.js';
import { RISING } from './accessories.js';
import { materialLabel, gaugeT } from '../duct/catalog.js';
import { sheetLbSf } from './hangers.js';
import { piecePorts, partPorts, cutPorts, pairPorts, sidePorts } from './ifcports.js';

/** Attributes of each IFC4 entity the writer writes, in the schema's order (IFC4 ADD2 TC1). */
export const IFC_SCHEMA = Object.freeze({
  IFCPROJECT: 9, IFCSITE: 14, IFCBUILDING: 12, IFCBUILDINGSTOREY: 10, IFCRELAGGREGATES: 6, IFCRELCONTAINEDINSPATIALSTRUCTURE: 6,
  IFCUNITASSIGNMENT: 1, IFCSIUNIT: 4, IFCCONVERSIONBASEDUNIT: 4, IFCMEASUREWITHUNIT: 2, IFCDIMENSIONALEXPONENTS: 7,
  IFCGEOMETRICREPRESENTATIONCONTEXT: 6, IFCGEOMETRICREPRESENTATIONSUBCONTEXT: 10,
  IFCCARTESIANPOINT: 1, IFCDIRECTION: 1, IFCAXIS2PLACEMENT3D: 3, IFCAXIS2PLACEMENT2D: 2, IFCAXIS1PLACEMENT: 2, IFCLOCALPLACEMENT: 2,
  IFCPRODUCTDEFINITIONSHAPE: 3, IFCSHAPEREPRESENTATION: 4,
  IFCRECTANGLEPROFILEDEF: 5, IFCCIRCLEPROFILEDEF: 4, IFCROUNDEDRECTANGLEPROFILEDEF: 6,
  IFCEXTRUDEDAREASOLID: 4, IFCREVOLVEDAREASOLID: 4, IFCSWEPTDISKSOLID: 5, IFCPOLYLINE: 1,
  IFCFACETEDBREP: 1, IFCCLOSEDSHELL: 1, IFCFACE: 1, IFCFACEOUTERBOUND: 2, IFCPOLYLOOP: 1,
  IFCDUCTSEGMENT: 9, IFCDUCTFITTING: 9, IFCDAMPER: 9, IFCDUCTSILENCER: 9, IFCCOIL: 9, IFCAIRTERMINAL: 9, IFCAIRTERMINALBOX: 9,
  IFCUNITARYEQUIPMENT: 9, IFCFAN: 9, IFCDISCRETEACCESSORY: 9,
  IFCDISTRIBUTIONSYSTEM: 7, IFCRELASSIGNSTOGROUP: 7, IFCRELSERVICESBUILDINGS: 6,
  IFCPROPERTYSET: 5, IFCPROPERTYSINGLEVALUE: 4, IFCRELDEFINESBYPROPERTIES: 6,
  IFCELEMENTQUANTITY: 6, IFCQUANTITYLENGTH: 5, IFCQUANTITYAREA: 5, IFCQUANTITYWEIGHT: 5,
  IFCMATERIAL: 3, IFCRELASSOCIATESMATERIAL: 6,
  IFCSTYLEDITEM: 3, IFCSURFACESTYLE: 3, IFCSURFACESTYLESHADING: 2, IFCCOLOURRGB: 4,
  // (0.104.0, the connections: a port nested in its piece, two ports joined)
  IFCDISTRIBUTIONPORT: 10, IFCRELNESTS: 6, IFCRELCONNECTSPORTS: 7,
});

/**
 * The two schemas Export IFC writes and what the file says of each: its FILE_SCHEMA name, its Reference View
 * description, and the attribute counts of every entity the writer writes (IFC_SCHEMA is IFC4's). IFC 4.3's counts are the
 * same table: buildingSMART's published IFC 4.3 pages (checked 2026-11-09: IfcDistributionPort, IfcRelConnectsPorts,
 * IfcSurfaceStyleShading) list these entities with the same attributes; the other entities are taken as unchanged - verify
 * against the published EXPRESS (IFC4X3_ADD2) before relying on it. 4.3-only classes are not written.
 */
export const IFC_SCHEMAS = Object.freeze({
  IFC4: Object.freeze({ name: 'IFC4', view: 'ViewDefinition [ReferenceView_V1.2]', label: 'IFC 4', table: IFC_SCHEMA, verify: false }),
  IFC4X3_ADD2: Object.freeze({ name: 'IFC4X3_ADD2', view: 'ViewDefinition [ReferenceView]', label: 'IFC 4.3', table: IFC_SCHEMA, verify: true }),
});

/** The Export IFC window's groups: what each element goes with. */
export const IFC_GROUPS = Object.freeze([
  ['duct', 'Duct'], ['fittings', 'Fittings'], ['accessories', 'Accessories'], ['devices', 'Air devices'],
  ['boxes', 'VAV boxes'], ['units', 'Units'], ['flex', 'Flex'], ['hangers', 'Hangers'],
]);

// ───────────────────────────── the STEP text ─────────────────────────────

const GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

/** 128 bits of a text (cyrb128: four 32-bit mixes), as a BigInt. */
function bits128(s) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  return [h1, h2, h3, h4].reduce((n, h) => (n << 32n) | BigInt(h >>> 0), 0n);
}

/** An IFC GlobalId (22 characters of IFC's base 64, the first 0 to 3) for a key: the same key, the same id. */
export function ifcGuid(key) {
  let n = bits128(String(key));
  let out = '';
  for (let i = 0; i < 22; i++) { out = GUID_CHARS[Number(n & 63n)] + out; n >>= 6n; }
  return out;
}

/** A STEP string: quotes doubled, a backslash doubled, anything past ASCII as \X2\hhhh\X0\. */
export function stepString(s) {
  if (s == null) return '$';
  let out = '';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (ch === "'") out += "''";
    else if (ch === '\\') out += '\\\\';
    else if (c >= 32 && c < 127) out += ch;
    else if (c < 32) out += ' ';
    else if (c < 0x10000) out += `\\X2\\${c.toString(16).toUpperCase().padStart(4, '0')}\\X0\\`;
    else {
      const hi = Math.floor((c - 0x10000) / 0x400) + 0xd800, lo = ((c - 0x10000) % 0x400) + 0xdc00;
      out += `\\X2\\${hi.toString(16).toUpperCase()}${lo.toString(16).toUpperCase()}\\X0\\`;
    }
  }
  return `'${out}'`;
}
const str = stepString;

/** A STEP real: twelve significant digits, always with its point (1., -0.5, 1.E-07). */
export function stepReal(v) {
  if (!Number.isFinite(v) || Math.abs(v) < 1e-9) return '0.';
  const t = String(Number(v.toPrecision(12)));
  const [m, e] = t.split('e');
  const mm = m.includes('.') ? m : `${m}.`;
  if (e == null) return mm;
  return `${mm}E${e.startsWith('-') ? '-' : ''}${e.replace(/^[+-]/, '').padStart(2, '0')}`;
}
const real = stepReal;

/** The writer: entities numbered as they are added. */
class Step {
  constructor() { this.lines = []; this.n = 0; this.counts = {}; this.cache = new Map(); }
  add(type, args) {
    const id = ++this.n;
    this.counts[type] = (this.counts[type] || 0) + 1;
    this.lines.push(`#${id}=${type}(${args.join(',')});`);
    return `#${id}`;
  }
  /** One entity for one value (points, directions and styles are shared): args made only the first time. */
  once(key, type, args) {
    const k = `${type}|${key}`;
    let id = this.cache.get(k);
    if (!id) { id = this.add(type, typeof args === 'function' ? args() : args); this.cache.set(k, id); }
    return id;
  }
}

const list = (items) => `(${items.join(',')})`;
const enumv = (s) => `.${s}.`;

// ───────────────────────────── shapes ─────────────────────────────

const UP = [0, 0, 1];
const unit = (a) => { const l = a ? v3.len(a) : 0; return l > 1e-9 ? v3.mul(a, 1 / l) : null; };
const dep = (s) => (s?.shape === 'round' ? s.w : (s?.d || s?.w || 0));
/** A section grown on every side (the 3D view's sleeves and collars a little over the duct). */
const grownSize = (s, g = 0) => ({ shape: s.shape || 'rect', w: s.w + g, d: dep(s) + g });

/** A duct's frame where it runs along `axis` with its width along `wdir` (render.js frameOf): w across, up = u x w. */
function frameOf(p, axis, wdir) {
  const u = unit(axis) || [1, 0, 0];
  let w = wdir && Math.abs(v3.dot(wdir, u)) < 0.9 ? unit(v3.sub(wdir, v3.mul(u, v3.dot(wdir, u)))) : levelWidthDir(u);
  if (!w || v3.len(w) < 1e-6) w = [1, 0, 0];
  return { p, w, up: unit(v3.cross(u, w)) || [0, 0, 1], u };
}

/** Where a ray from a flat oval's middle (half sizes hw across, hd up; straight sides, round ends) meets its edge. */
function ovalRay(hw, hd, c, s) {
  if (hd > hw) { const [y, x] = ovalRay(hd, hw, s, c); return [x, y]; }
  const r = hd, cx = hw - r;
  if (Math.abs(s) > 1e-12) { const t = r / Math.abs(s); if (Math.abs(t * c) <= cx + 1e-9) return [t * c, t * s]; }
  const dc = Math.abs(c) * cx;
  const t = dc + Math.sqrt(Math.max(0, dc * dc - cx * cx + r * r));
  return [t * c, t * s];
}
/**
 * n points round a section in its own plane, counter-clockwise from across (x across, y up): a rectangle's on its
 * sides (with 24, its corners are the 45s; with 4, only its corners), a circle's, a flat oval's.
 */
function ring2(size, n) {
  const hw = size.w / 2, hd = dep(size) / 2;
  if (n === 4) return [[hw, hd], [-hw, hd], [-hw, -hd], [hw, -hd]];
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n, c = Math.cos(t), s = Math.sin(t);
    if (size.shape === 'round') out.push([hw * c, hw * s]);
    else if (size.shape === 'oval') out.push(ovalRay(hw, hd, c, s));
    else { const m = Math.max(Math.abs(c), Math.abs(s)); out.push([(hw * c) / m, (hd * s) / m]); }
  }
  return out;
}
/** How many points two sections' rings take: 4 for rectangles only, else 24. */
const ringN = (...sizes) => (sizes.every((s) => (s.shape || 'rect') === 'rect') ? 4 : 24);
/** A section's ring in 3D, in a frame, at a point. */
const ring3 = (f, size, n, at = f.p) => ring2(size, n).map(([x, y]) => v3.add(at, v3.add(v3.mul(f.w, x), v3.mul(f.up, y))));

/**
 * Points along a centripetal Catmull-Rom curve through the points (three.js's CatmullRomCurve3 'centripetal', which the
 * 3D view draws flex with), `per` a stretch.
 */
export function catmullRom(pts, per = 8) {
  if (pts.length < 3) return pts.map((p) => p.slice());
  const P = (i) => (i < 0 ? v3.sub(v3.mul(pts[0], 2), pts[1]) : i >= pts.length ? v3.sub(v3.mul(pts[pts.length - 1], 2), pts[pts.length - 2]) : pts[i]);
  const out = [pts[0].slice()];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    let dt0 = Math.pow(v3.dist(p0, p1), 0.5), dt1 = Math.pow(v3.dist(p1, p2), 0.5), dt2 = Math.pow(v3.dist(p2, p3), 0.5);
    if (dt1 < 1e-4) dt1 = 1;
    if (dt0 < 1e-4) dt0 = dt1;
    if (dt2 < 1e-4) dt2 = dt1;
    const coef = [0, 1, 2].map((k) => {
      const x0 = p0[k], x1 = p1[k], x2 = p2[k], x3 = p3[k];
      let t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1;
      let t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;
      t1 *= dt1; t2 *= dt1;
      return [x1, t1, -3 * x1 + 3 * x2 - 2 * t1 - t2, 2 * x1 - 2 * x2 + t1 + t2];
    });
    for (let j = 1; j <= per; j++) {
      const t = j / per;
      out.push(coef.map((c) => c[0] + c[1] * t + c[2] * t * t + c[3] * t * t * t));
    }
  }
  return out;
}

/** The geometry writer: points in the takeoff's inches, turned and moved into the project, then in the file's unit. */
class Geo {
  constructor(step, k, frame) { this.s = step; this.k = k; this.F = frame; this.ref = [0, 0, 0]; }
  /** A length in the file's unit. */
  L(v) { return v * this.k; }
  /** A point (inches, in the element's own frame: the project's axes, from its reference point). */
  pt(q) {
    const c = q.map((x) => { const y = this.L(x); return Math.abs(y) < 1e-9 ? 0 : y; });
    return this.s.once(c.map((x) => x.toFixed(4)).join(','), 'IFCCARTESIANPOINT', () => [list(c.map(real))]);
  }
  /** A takeoff point in the element's frame (inches). */
  at(p) { return v3.sub(this.F.P(p), this.ref); }
  /** A takeoff point as a point of the element. */
  gp(p) { return this.pt(this.at(p)); }
  pt2(x, y) { return this.s.once(`${this.L(x).toFixed(4)},${this.L(y).toFixed(4)}`, 'IFCCARTESIANPOINT', () => [list([real(this.L(x)), real(this.L(y))])]); }
  /** A direction in the element's frame (the project's axes). */
  dirL(d) {
    const u = unit(d).map((x) => (Math.abs(x) < 1e-12 ? 0 : x));
    return this.s.once(u.map((x) => x.toFixed(9)).join(','), 'IFCDIRECTION', () => [list(u.map(real))]);
  }
  /** A placement at a takeoff point, z along `z` and x along `x` (takeoff directions; x made square to z). */
  place(p, z, x) {
    const zz = unit(this.F.D(z));
    let xx = unit(v3.sub(this.F.D(x), v3.mul(zz, v3.dot(this.F.D(x), zz))));
    if (!xx) xx = unit(Math.abs(zz[2]) < 0.9 ? v3.cross([0, 0, 1], zz) : v3.cross(zz, [1, 0, 0]));
    return this.s.add('IFCAXIS2PLACEMENT3D', [this.gp(p), this.dirL(zz), this.dirL(xx)]);
  }
  origin2() { return this.s.once('o2', 'IFCAXIS2PLACEMENT2D', () => [this.pt2(0, 0), '$']); }
  /** A section as a profile, x across: a rectangle, a circle, a flat oval (a rectangle with its ends round). */
  profile(size, { swap = false } = {}) {
    const w = size.w, d = dep(size);
    if (size.shape === 'round') return this.s.add('IFCCIRCLEPROFILEDEF', [enumv('AREA'), '$', this.origin2(), real(this.L(w / 2))]);
    const X = swap ? d : w, Y = swap ? w : d;
    if (size.shape === 'oval') return this.s.add('IFCROUNDEDRECTANGLEPROFILEDEF', [enumv('AREA'), '$', this.origin2(), real(this.L(X)), real(this.L(Y)), real(this.L(Math.min(X, Y) / 2))]);
    return this.s.add('IFCRECTANGLEPROFILEDEF', [enumv('AREA'), '$', this.origin2(), real(this.L(X)), real(this.L(Y))]);
  }
  /** A section run straight from a to b, its width along wdir: an extrusion. */
  extrude(a, b, size, wdir) {
    const ax = v3.sub(b, a), len = v3.len(ax);
    if (!(len > 1e-6) || !(size?.w > 0) || !(dep(size) > 0)) return null;
    const f = frameOf(a, ax, wdir);
    return this.s.add('IFCEXTRUDEDAREASOLID', [this.profile(size), this.place(a, f.u, f.w), this.dirL([0, 0, 1]), real(this.L(len))]);
  }
  /** A box: centre c, axes along and across (up square to both), sizes [l, w, h]: its section extruded along. */
  box(c, along, across, [l, w, h]) {
    const u = unit(along);
    if (!u || !(l > 0) || !(w > 0) || !(h > 0)) return null;
    return this.extrude(v3.sub(c, v3.mul(u, l / 2)), v3.add(c, v3.mul(u, l / 2)), { shape: 'rect', w, d: h }, across);
  }
  /** A radius elbow: its start's section turned about its axis (radialIsWidth: its width is the radius's way). */
  revolve(p, size) {
    const from = unit(p.from), axis = unit(p.axis);
    if (!from || !axis || !(p.R > 0) || !(p.angle > 1e-6)) return null;
    const start = v3.add(p.center, v3.mul(from, p.R));
    const tangent = unit(v3.cross(axis, from));
    // (the section in the start's plane: x out from the centre, y = z x x = -axis; turned about -y through (-R, 0, 0))
    const pos = this.place(start, tangent, from);
    const ax1 = this.s.add('IFCAXIS1PLACEMENT', [this.pt([-p.R, 0, 0]), this.dirL([0, -1, 0])]);
    return this.s.add('IFCREVOLVEDAREASOLID', [this.profile(size, { swap: !p.radialIsWidth }), pos, ax1, real(p.angle)]);
  }
  /** A disk swept along a path of takeoff points (flex, a rod). */
  sweep(path, radius) {
    const pts = [];
    for (const q of path) { const P = this.at(q); if (!pts.length || v3.dist(P, pts[pts.length - 1]) > 0.05) pts.push(P); }
    if (pts.length < 2 || !(radius > 0)) return null;
    const pl = this.s.add('IFCPOLYLINE', [list(pts.map((q) => this.pt(q)))]);
    return this.s.add('IFCSWEPTDISKSOLID', [pl, real(this.L(radius)), '$', '$', '$']);
  }
  /** A face through takeoff points (as the element's points): a point said twice in a row once, null when fewer than three are left. */
  face(pts) {
    const ids = pts.map((q) => this.pt(q)).filter((id, i, a) => id !== a[(i + a.length - 1) % a.length]);
    if (new Set(ids).size < 3) return null;
    const loop = this.s.add('IFCPOLYLOOP', [list(ids)]);
    return this.s.add('IFCFACE', [list([this.s.add('IFCFACEOUTERBOUND', [loop, '.T.'])])]);
  }
  /**
   * A closed solid through rings of takeoff points (each counter-clockwise looking along the way it runs, all of one
   * count): the first and the last closed off, two triangles a side between each pair (a side between a circle and a
   * rectangle, or along a bend, is not flat).
   */
  brep(rings) {
    if (!rings || rings.length < 2 || rings.some((r) => r.length !== rings[0].length || r.length < 3)) return null;
    const R = rings.map((r) => r.map((q) => this.at(q)));
    const n = R[0].length;
    // (a corner on both rings - a mitered elbow's throat on its miter - leaves its two triangles there out: the solid
    // stays closed)
    const faces = [this.face(R[0].slice().reverse()), this.face(R[R.length - 1])];
    for (let k = 0; k + 1 < R.length; k++) {
      const A = R[k], B = R[k + 1];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        faces.push(this.face([A[i], A[j], B[j]]), this.face([A[i], B[j], B[i]]));
      }
    }
    const ok = faces.filter(Boolean);
    return ok.length >= 4 ? this.s.add('IFCFACETEDBREP', [this.s.add('IFCCLOSEDSHELL', [list(ok)])]) : null;
  }
  /** A cone (a rain cap): its base ring round c (radius r, n sides) and its tip h over it. */
  cone(c, r, h, n = 24) {
    if (!(r > 0) || !(h > 0)) return null;
    const base = [];
    for (let i = 0; i < n; i++) { const t = (2 * Math.PI * i) / n; base.push(this.at([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t), c[2]])); }
    const tip = this.at([c[0], c[1], c[2] + h]);
    const faces = [this.face(base.slice().reverse())];
    for (let i = 0; i < n; i++) faces.push(this.face([base[i], base[(i + 1) % n], tip]));
    return this.s.add('IFCFACETEDBREP', [this.s.add('IFCCLOSEDSHELL', [list(faces.filter(Boolean))])]);
  }
}

// ───────────────────────────── the file ─────────────────────────────

const SYSTEM_NAMES = { SA: ['Supply Air', 'VENTILATION'], RA: ['Return Air', 'VENTILATION'], EA: ['Exhaust Air', 'EXHAUST'], OA: ['Outside Air', 'VENTILATION'], TA: ['Transfer Air', 'VENTILATION'] };
// the TAKEOFF 3D view's colours (view/viewport.js COLORS): the systems' duct, bare galvanized, flex, units, devices, hangers
export const IFC_COLOURS = Object.freeze({
  SA: 0x6f9fd0, RA: 0x67b07c, EA: 0xc7a35a, OA: 0x5fb3b3, TA: 0x9a8fc4,
  galv: 0xb9c3cd, flex: 0xd6dbe0, unit: 0x8c96a0, device: 0xe9edf1, dark: 0x3d4a58,
});
const COLOUR_NAMES = { SA: 'Supply air duct', RA: 'Return air duct', EA: 'Exhaust air duct', OA: 'Outside air duct', TA: 'Transfer duct', galv: 'Galvanized', flex: 'Flex duct', unit: 'Unit', device: 'Air device', dark: 'Hanger' };
const UNIT_WORDS = { RTU: 'rooftop unit', AHU: 'air handler', ACU: 'air conditioning unit', ACCU: 'condensing unit', CU: 'condensing unit', MAU: 'makeup air unit', DOAS: 'outside air unit', EF: 'exhaust fan', SF: 'supply fan', RF: 'return fan', FCU: 'fan coil', UV: 'unit ventilator', ERV: 'energy recovery unit', UH: 'unit heater', CUH: 'cabinet unit heater', GRV: 'relief ventilator', UNIT: 'unit' };
const UNIT_TYPES = { RTU: 'ROOFTOPUNIT', AHU: 'AIRHANDLER', ACU: 'AIRCONDITIONINGUNIT' };
const FANS = new Set(['EF', 'SF', 'RF']);
const GRILLE_WORDS = { SA: 'Supply grille', RA: 'Return grille', EA: 'Exhaust grille', OA: 'Outside air grille', TA: 'Transfer grille' };
const cap1 = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const deg = (a) => Math.round((a * 180) / Math.PI);
const upper = (s) => String(s || '').toUpperCase().replace(/_/g, ' ');
const num = (v) => (Number.isInteger(v) ? String(v) : String(+Number(v).toFixed(2)));
/** A size as a model's IFC writes one (24"x12", 10"ø, 30"x12" FO): what IFC readers know as Size. */
export const rsize = (s) => (!s?.w ? '' : s.shape === 'round' ? `${num(s.w)}"ø` : `${num(s.w)}"x${num(dep(s))}"${s.shape === 'oval' ? ' FO' : ''}`);

const SQIN_M2 = 0.0254 * 0.0254, LB_KG = 0.45359237;
/** A section's distance around, inches. */
const perimeterOf = (s) => (s.shape === 'round' ? Math.PI * s.w : s.shape === 'oval' ? 2 * (s.w - dep(s)) + Math.PI * dep(s) : 2 * (s.w + dep(s)));
/** A section with each side moved in by g (the inside of the metal). */
const shrunk = (s, g) => ({ shape: s.shape || 'rect', w: Math.max(0, s.w - g), d: Math.max(0, dep(s) - g) });
/** The area (square inches) of the sides of a loft through rings of points: two triangles a side, the ends left open. */
function ringsArea(rings) {
  let a = 0;
  const tri = (p, q, r) => { a += v3.len(v3.cross(v3.sub(q, p), v3.sub(r, p))) / 2; };
  for (let k = 0; k + 1 < rings.length; k++) {
    const A = rings[k], B = rings[k + 1], n = A.length;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(A[i], A[j], B[j]); tri(A[i], B[j], B[i]); }
  }
  return a;
}
/** The length (inches) of the path through the rings' centres. */
function ringsLength(rings) {
  const c = rings.map((r) => v3.mul(r.reduce((x, y) => v3.add(x, y), [0, 0, 0]), 1 / r.length));
  let L = 0;
  for (let k = 0; k + 1 < c.length; k++) L += v3.dist(c[k], c[k + 1]);
  return L;
}

/** The takeoff as IFC4 text (see the header). */
export function ifcOfTakeoff(job, model, {
  hangers = null, numbers = null, standards = {}, name = null, units = 'mm', offset = [0, 0, 0], rotDeg = 0, storey = null,
  elevation = 0, author = '', app = 'AlmostCAD', when = new Date(), only = null, quantities = true, ports = false, schema = 'IFC4',
} = {}) {
  const step = new Step();
  const SCH = IFC_SCHEMAS[schema] || IFC_SCHEMAS.IFC4;
  const k = units === 'ft' ? 1 / 12 : 25.4;
  const a = ((Number(rotDeg) || 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const off = [0, 1, 2].map((i) => Number(offset?.[i]) || 0);
  const F = {
    P: (p) => [ca * p[0] - sa * p[1] + off[0], sa * p[0] + ca * p[1] + off[1], (p[2] ?? 0) + off[2]],
    D: (d) => [ca * d[0] - sa * d[1], sa * d[0] + ca * d[1], d[2] ?? 0],
  };
  const G = new Geo(step, k, F);
  const title = String(name || job?.name || 'Takeoff');
  const skipped = [];
  const want = (g) => !only || only.has(g);
  const groups = Object.fromEntries(IFC_GROUPS.map(([g]) => [g, 0]));
  const projectKey = `project|${job?.number || job?.name || title}`;

  // ── the project, its units and contexts, the site, the building, the storey ──
  const unitsSet = [];
  if (units === 'ft') {
    const dims = step.add('IFCDIMENSIONALEXPONENTS', ['1', '0', '0', '0', '0', '0', '0']);
    const metre = step.add('IFCSIUNIT', ['*', enumv('LENGTHUNIT'), '$', enumv('METRE')]);
    const mw = step.add('IFCMEASUREWITHUNIT', ['IFCLENGTHMEASURE(0.3048)', metre]);
    unitsSet.push(step.add('IFCCONVERSIONBASEDUNIT', [dims, enumv('LENGTHUNIT'), str('FOOT'), mw]));
  } else unitsSet.push(step.add('IFCSIUNIT', ['*', enumv('LENGTHUNIT'), enumv('MILLI'), enumv('METRE')]));
  unitsSet.push(step.add('IFCSIUNIT', ['*', enumv('PLANEANGLEUNIT'), '$', enumv('RADIAN')]));
  unitsSet.push(step.add('IFCSIUNIT', ['*', enumv('AREAUNIT'), '$', enumv('SQUARE_METRE')]));
  unitsSet.push(step.add('IFCSIUNIT', ['*', enumv('VOLUMEUNIT'), '$', enumv('CUBIC_METRE')]));
  if (quantities) unitsSet.push(step.add('IFCSIUNIT', ['*', enumv('MASSUNIT'), enumv('KILO'), enumv('GRAM')]));
  const unitAssign = step.add('IFCUNITASSIGNMENT', [list(unitsSet)]);
  const origin = () => step.add('IFCAXIS2PLACEMENT3D', [G.pt([0, 0, 0]), '$', '$']);
  const ctx = step.add('IFCGEOMETRICREPRESENTATIONCONTEXT', ['$', str('Model'), '3', real(units === 'ft' ? 1e-4 : 0.01), origin(), '$']);
  const body = step.add('IFCGEOMETRICREPRESENTATIONSUBCONTEXT', [str('Body'), str('Model'), '*', '*', '*', '*', ctx, '$', enumv('MODEL_VIEW'), '$']);
  const project = step.add('IFCPROJECT', [str(ifcGuid(projectKey)), '$', str(title), str(`Ductwork from ${app}`), '$', '$', '$', list([ctx]), unitAssign]);
  const sitePl = step.add('IFCLOCALPLACEMENT', ['$', origin()]);
  const site = step.add('IFCSITE', [str(ifcGuid(`${projectKey}|site`)), '$', str('Site'), '$', '$', sitePl, '$', '$', enumv('ELEMENT'), '$', '$', '$', '$', '$']);
  const bldgPl = step.add('IFCLOCALPLACEMENT', [sitePl, origin()]);
  const bldg = step.add('IFCBUILDING', [str(ifcGuid(`${projectKey}|building`)), '$', str('Building'), '$', '$', bldgPl, '$', '$', enumv('ELEMENT'), '$', '$', '$']);
  const level = String(storey || job?.scope?.floor || 'Level 1');
  const elevIn = Number.isFinite(Number(elevation)) ? Number(elevation) : 0;
  const storeyPl = step.add('IFCLOCALPLACEMENT', [bldgPl, step.add('IFCAXIS2PLACEMENT3D', [G.pt([0, 0, elevIn]), '$', '$'])]);
  const storeyId = step.add('IFCBUILDINGSTOREY', [str(ifcGuid(`${projectKey}|storey|${level}`)), '$', str(level), '$', '$', storeyPl, '$', '$', enumv('ELEMENT'), real(G.L(elevIn))]);
  step.add('IFCRELAGGREGATES', [str(ifcGuid(`${projectKey}|agg|site`)), '$', '$', '$', project, list([site])]);
  step.add('IFCRELAGGREGATES', [str(ifcGuid(`${projectKey}|agg|building`)), '$', '$', '$', site, list([bldg])]);
  step.add('IFCRELAGGREGATES', [str(ifcGuid(`${projectKey}|agg|storey`)), '$', '$', '$', bldg, list([storeyId])]);

  // ── styles: one a colour ──
  const styleOf = (c) => {
    const key = IFC_COLOURS[c] != null ? c : 'galv';
    return step.once(key, 'IFCSURFACESTYLE', () => {
      const hex = IFC_COLOURS[key];
      const rgb = step.add('IFCCOLOURRGB', ['$', real(((hex >> 16) & 255) / 255), real(((hex >> 8) & 255) / 255), real((hex & 255) / 255)]);
      return [str(COLOUR_NAMES[key]), enumv('BOTH'), list([step.add('IFCSURFACESTYLESHADING', [rgb, real(0)])])];
    });
  };

  // ── the elements ──
  const elements = [], bySys = new Map(), byMat = new Map();
  const used = new Map();
  const runs = new Map((job?.runs || []).map((r) => [r.id, r]));
  const leftOut = new Set((job?.runs || []).filter((r) => r.leftOut).map((r) => r.id));
  /**
   * An element: its class and predefined type, its key (its GlobalId), its solids (made with G.ref at its reference
   * point), its name, tag, system, colour, group, material and properties.
   */
  const portList = [];
  /** An element's openings: each an IFCDISTRIBUTIONPORT placed on it (its point, facing out), all nested in it. */
  const writePorts = (el, pl, gid, o) => {
    const pre = SYSTEM_NAMES[o.sys]?.[1] || 'NOTDEFINED';
    const ids = [];
    const seen = new Set();
    for (const q of o.ports) {
      if (!q?.at || !q?.dir || !q.at.every(Number.isFinite) || !q.dir.every(Number.isFinite)) continue;
      let nm = q.name || 'Port';
      for (let n = 2; seen.has(nm); n++) nm = `${q.name} ${n}`;
      seen.add(nm);
      const pgid = ifcGuid(`${gid}|port|${q.guidKey || nm}`);
      const xr = Math.abs(q.dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const ppl = step.add('IFCLOCALPLACEMENT', [pl, G.place(q.at, q.dir, xr)]);
      const id = step.add('IFCDISTRIBUTIONPORT', [str(pgid), '$', str(nm), q.size?.w ? str(rsize(q.size)) : '$', '$', ppl, '$', enumv('NOTDEFINED'), enumv('DUCT'), enumv(pre)]);
      ids.push(id);
      portList.push({ id, gid: pgid, at: q.at, dir: unit(q.dir), sys: o.sys || '', host: el });
    }
    if (ids.length) step.add('IFCRELNESTS', [str(ifcGuid(`${gid}|nests`)), '$', '$', '$', el, list(ids)]);
  };
  const element = (type, o) => {
    const items = (o.solids || []).filter(Boolean);
    if (!items.length) { skipped.push({ what: o.name, why: 'it has no shape to write (no length or no size)' }); return null; }
    const n = (used.get(o.key) || 0) + 1;
    used.set(o.key, n);
    const gid = ifcGuid(n === 1 ? o.key : `${o.key}#${n}`);
    const style = styleOf(o.colour);
    for (const it of items) step.add('IFCSTYLEDITEM', [it, list([style]), '$']);
    const rep = step.add('IFCSHAPEREPRESENTATION', [body, str('Body'), str(o.repType || 'SweptSolid'), list(items)]);
    const pds = step.add('IFCPRODUCTDEFINITIONSHAPE', ['$', '$', list([rep])]);
    const pl = step.add('IFCLOCALPLACEMENT', [storeyPl, step.add('IFCAXIS2PLACEMENT3D', [G.pt(G.ref), '$', '$'])]);
    const pre = o.predefined || 'NOTDEFINED';
    const objectType = o.objectType || (pre === 'USERDEFINED' ? upper(o.kind) : null);
    const el = step.add(type, [str(gid), '$', str(o.name), '$', objectType ? str(objectType) : '$', pl, pds, o.tag != null && o.tag !== '' ? str(String(o.tag)) : '$', enumv(pre)]);
    elements.push(el);
    if (ports && o.ports?.length) writePorts(el, pl, gid, o);
    groups[o.group] = (groups[o.group] || 0) + 1;
    if (o.sys) { if (!bySys.has(o.sys)) bySys.set(o.sys, []); bySys.get(o.sys).push(el); }
    if (o.material) { if (!byMat.has(o.material)) byMat.set(o.material, []); byMat.get(o.material).push(el); }
    // its properties: what it is, its size and heights, its system and line, its piece number, its scope tags
    const P = [];
    const label1 = (nm, v) => { if (v != null && v !== '') P.push(step.add('IFCPROPERTYSINGLEVALUE', [str(nm), '$', `IFCLABEL(${str(String(v))})`, '$'])); };
    const length1 = (nm, v) => { if (Number.isFinite(v)) P.push(step.add('IFCPROPERTYSINGLEVALUE', [str(nm), '$', `IFCLENGTHMEASURE(${real(G.L(v))})`, '$'])); };
    // (the tag as Revit's Mark too: what coordination tools and IFC readers show as an element's mark)
    for (const [nm, v] of Object.entries({ ...(o.tag != null && o.tag !== '' ? { Mark: String(o.tag) } : {}), ...(o.props || {}) })) (typeof v === 'number' ? length1 : label1)(nm, v);
    if (quantities && o.q && (type === 'IFCDUCTSEGMENT' || type === 'IFCDUCTFITTING')) baseQuantities(el, gid, type, o.q);
    if (P.length) {
      const ps = step.add('IFCPROPERTYSET', [str(ifcGuid(`${gid}|pset`)), '$', str('AlmostCAD'), '$', list(P)]);
      step.add('IFCRELDEFINESBYPROPERTIES', [str(ifcGuid(`${gid}|rel`)), '$', '$', '$', list([el]), ps]);
    }
    return el;
  };
  /**
   * The base quantities of one duct piece (see the header): q = { size, length (inches), outer (square inches of metal),
   * metal: { gauge, material } }. Each quantity only from a number the takeoff has.
   */
  const baseQuantities = (el, gid, type, q) => {
    const Q = [];
    const quant = (kind, name, v) => { if (Number.isFinite(v) && v > 0) Q.push(step.add(kind, [str(name), '$', '$', real(v), '$'])); };
    const t = q.metal ? gaugeT(q.metal.material, q.metal.gauge) : 0;
    const lbsf = q.metal ? sheetLbSf(q.metal.material, q.metal.gauge) : null;
    quant('IFCQUANTITYLENGTH', 'Length', Number.isFinite(q.length) ? G.L(q.length) : NaN);
    if (q.size?.w > 0) {
      quant('IFCQUANTITYAREA', 'GrossCrossSectionArea', sizeArea(q.size) * SQIN_M2);
      if (t > 0) quant('IFCQUANTITYAREA', 'NetCrossSectionArea', (sizeArea(q.size) - sizeArea(shrunk(q.size, 2 * t))) * SQIN_M2);
    }
    quant('IFCQUANTITYAREA', 'OuterSurfaceArea', q.outer * SQIN_M2);
    if (lbsf && q.outer > 0) quant('IFCQUANTITYWEIGHT', 'GrossWeight', ((q.outer / 144) * lbsf) * LB_KG);
    if (!Q.length) return;
    const name = type === 'IFCDUCTSEGMENT' ? 'Qto_DuctSegmentBaseQuantities' : 'Qto_DuctFittingBaseQuantities';
    const eq = step.add('IFCELEMENTQUANTITY', [str(ifcGuid(`${gid}|qto`)), '$', str(name), '$', '$', list(Q)]);
    step.add('IFCRELDEFINESBYPROPERTIES', [str(ifcGuid(`${gid}|qrel`)), '$', '$', '$', list([el]), eq]);
  };
  /** Put the next element's reference point at a takeoff point (whole inches in the project). */
  const refAt = (p) => { G.ref = F.P(p || [0, 0, 0]).map((x) => Math.round(x)); };
  const heights = (zLo, zHi) => ({ 'Bottom of duct': zLo, 'Top of duct': zHi });
  const scopeProps = (sc) => ({ Floor: sc.floor || '', 'Change order': sc.change_order || '', 'User 1': sc.user1 || '', 'User 2': sc.user2 || '', Drawing: sc.drawing || '' });
  /** A duct piece's line, system, gauge, material, wall and scope tags. */
  const lineProps = (p) => {
    const r = runs.get(p.run);
    const fab = modelPieceFab(job, p) || {};
    const wall = pieceWall(job, p);
    const liner = wall === 'lined' ? pieceLiner(job, p, standards) : null;
    const material = materialLabel(fab.material || 'galvanized') || 'Galvanized';
    return {
      material,
      // (the gauge the takeoff has set on the line, else none: no weight is invented)
      metal: fab.gauge ? { gauge: fab.gauge, material: fab.material || 'galvanized' } : null,
      props: {
        System: r ? runSystemLabel(r) : SYSTEM_NAMES[p.sys]?.[0] || '', Line: p.run || '',
        ...(fab.gauge ? { Gauge: String(fab.gauge) } : {}), Material: material,
        ...(wall ? { Wall: wall === 'lined' && liner?.t ? `Lined ${liner.t}"` : WALLS[wall]?.label || wall } : {}),
        ...scopeProps(r ? scopeOf(job, r) : {}),
      },
    };
  };
  const numberOf = (id) => {
    const x = id && numbers ? numbers[id] : null;
    if (x == null) return null;
    const n = typeof x === 'object' ? x.n : x;
    const dwg = typeof x === 'object' ? String(x.dwg || '').trim() : '';
    return n == null ? null : { n, dwg, tag: dwg ? `${dwg}/${n}` : String(n) };
  };
  const numbered = (no) => (no ? { 'Piece number': String(no.n), ...(no.dwg ? { 'Shop drawing': no.dwg } : {}) } : {});
  const named = (base, no) => (no ? `${base}, piece ${no.n}` : base);

  const ids = modelPieceIds(model);
  const joint = jointLength(job, standards);
  // (a collar's base on another line's straight: that straight gets a side port there, on the cut the base falls in)
  const sideBy = new Map();
  if (ports) {
    const bases = [];
    (model?.pieces || []).forEach((p, i) => {
      if (p.kind !== 'collar' || p.existingTap || (p.run && leftOut.has(p.run))) return;
      const b = piecePorts(p, model).find((q) => q.base);
      if (b) bases.push({ at: b.at, dir: b.dir, size: b.size, sys: p.sys || '', run: p.run, ref: ids[i], reach: b.reach });
    });
    const counts = new Map();
    for (const sp of sidePorts(model, bases)) {
      const k = (counts.get(sp.pieceIndex) || 0) + 1;
      counts.set(sp.pieceIndex, k);
      if (!sideBy.has(sp.pieceIndex)) sideBy.set(sp.pieceIndex, []);
      sideBy.get(sp.pieceIndex).push({ ...sp, name: `Tap ${k}`, guidKey: `tap|${sp.ref}` });
    }
  }
  (model?.pieces || []).forEach((p, i) => {
    if (p.kind === 'joint' || !p.size || (p.run && leftOut.has(p.run))) return;
    const id = ids[i];
    const sys = p.sys || '';
    const label = p.label || p.run || '';
    try {
      const lp = lineProps(p);
      if (p.kind === 'straight' || (p.kind === 'accessory' && RISING.has(p.type))) {
        if (!want('duct')) return;
        // each cut between joints its own segment, as the shop drawing numbers it (shoppieces.js)
        const L3 = v3.dist(p.a, p.b) - (p.stub || 0);
        const cuts = p.kind === 'straight' ? cutLengths(L3, joint) : [v3.dist(p.a, p.b)];
        const total = cuts.reduce((x, y) => x + y, 0) || 1;
        const pLen = v3.dist(p.a, p.b);
        const word = p.riser ? 'Riser' : p.drop ? 'Drop' : 'Straight duct';
        let u = 0;
        cuts.forEach((Lk, kk) => {
          const t0 = u / total, t1 = (u + Lk) / total;
          u += Lk;
          const q0 = v3.lerp(p.a, p.b, t0), q1 = v3.lerp(p.a, p.b, t1);
          const sid = p.kind === 'straight' ? `${id}@${kk}` : id;
          const no = numberOf(sid);
          refAt(q0);
          const z0 = Math.min(q0[2], q1[2]) - dep(p.size) / 2, z1 = Math.max(q0[2], q1[2]) + dep(p.size) / 2;
          element('IFCDUCTSEGMENT', {
            key: `piece|${sid}`, sys, colour: sys, group: 'duct', kind: word, material: lp.material, tag: no?.tag,
            name: named(`${label} ${word} ${sizeText(p.size)}`, no), solids: [G.extrude(q0, q1, p.size, p.wdir)], predefined: 'RIGIDSEGMENT',
            props: { Kind: word, Size: rsize(p.size), Length: Lk, ...heights(z0, z1), ...lp.props, ...numbered(no) },
            q: { size: p.size, length: Lk, outer: perimeterOf(p.size) * Lk, metal: lp.metal },
            ports: ports ? [...cutPorts(q0, q1, p.size), ...(sideBy.get(i) || []).filter((sp) => sp.t >= t0 * pLen - 1e-6 && (sp.t < t1 * pLen - 1e-6 || kk === cuts.length - 1)).map(({ name, guidKey, at, dir, size }) => ({ name, guidKey, at, dir, size }))] : null,
          });
        });
        return;
      }
      const no = numberOf(id);
      const base = { key: `piece|${id}`, sys, colour: sys, material: lp.material, tag: no?.tag };
      const props = (word, extra = {}) => ({ Kind: word, Size: rsize(p.size), ...extra, ...lp.props, ...numbered(no) });
      if (p.kind === 'elbow') {
        if (!want('fittings')) return;
        const word = `${p.mitered ? 'Mitered' : 'Radius'} elbow ${deg(p.angle ?? Math.PI / 2)}°`;
        let solids, repType = 'SweptSolid', q = null;
        if (!p.mitered) {
          refAt(p.start || p.at || p.center);
          // (its width across the turn, or across its axis - a riser's turn: the start's section revolved; else the 3D
          // view's frames swept along the arc)
          const ok = p.radialIsWidth || (p.wAxis && Math.abs(v3.dot(unit(p.wAxis), unit(p.axis))) > 0.99);
          if (ok) {
            solids = [G.revolve(p, p.size)];
            if (p.R > 0 && p.angle > 0) q = { size: p.size, length: p.R * p.angle, outer: perimeterOf(p.size) * p.R * p.angle, metal: lp.metal };
          } else {
            const n = Math.max(4, Math.ceil(p.angle / (Math.PI / 24)));
            const rn = ringN(p.size);
            const arcRings = arcPoints(p, n).map((pt) => {
              const radial = unit(v3.sub(pt, p.center)), along = unit(v3.cross(p.axis, radial));
              const w = unit(p.wAxis || levelWidthDir(along));
              return ring3({ p: pt, w, up: unit(v3.cross(along, w)) }, p.size, rn);
            });
            solids = [G.brep(arcRings)];
            q = { size: p.size, length: ringsLength(arcRings), outer: ringsArea(arcRings), metal: lp.metal };
            repType = 'Brep';
          }
        } else {
          refAt(p.at);
          // two legs meeting on the miter plane, through the corner square to the turn's bisector (render.js)
          const nrm = unit(v3.add(p.dirA, p.dirB)) || unit(p.dirA);
          const legW = (d) => (Math.abs(d[2]) > 0.9 ? p.wdir : levelWidthDir(d));
          const fA = frameOf(p.at, p.dirA, legW(p.dirA)), fB = frameOf(p.at, p.dirB, p.riserTurn ? p.wdir : legW(p.dirB));
          const rn = ringN(p.size);
          const toPlane = (f) => ring3(f, p.size, rn).map((q) => v3.add(q, v3.mul(f.u, -v3.dot(v3.sub(q, p.at), nrm) / (v3.dot(f.u, nrm) || 1))));
          const half = p.half || p.size.w / 2;
          const legs = [[ring3(fA, p.size, rn, v3.sub(p.at, v3.mul(fA.u, half))), toPlane(fA)], [toPlane(fB), ring3(fB, p.size, rn, v3.add(p.at, v3.mul(fB.u, half)))]];
          solids = legs.map((r) => G.brep(r));
          q = { size: p.size, length: legs.reduce((x, r) => x + ringsLength(r), 0), outer: legs.reduce((x, r) => x + ringsArea(r), 0), metal: lp.metal };
          repType = 'Brep';
        }
        element('IFCDUCTFITTING', { ...base, group: 'fittings', kind: word, name: named(`${label} ${word} ${sizeText(p.size)}`, no), solids, repType, predefined: 'BEND', props: props(word, { Angle: `${deg(p.angle ?? Math.PI / 2)}°` }), q: q && { ...q, size: p.size }, ports: ports ? piecePorts(p, model) : null });
      } else if (p.kind === 'transition') {
        if (!want('fittings')) return;
        const sA = p.sizeA || p.size, sB = p.sizeB || p.size;
        const lvl = [p.b[0] - p.a[0], p.b[1] - p.a[1], 0];
        const rise = p.b[2] - p.a[2];
        // the 3D view's three looks (render.js): the S of a gored or oval offset, two elbows' sloped piece, else both
        // ends square to the level duct (an offset shears between them)
        const look = !p.offset || Math.abs(rise) < 0.25 ? 'shear' : p.offType === 'two_elbows' ? 'elbows'
          : p.offType === 'gored_offset' || p.offType === 'oval_offset' || (!p.offType && sA.shape !== 'rect' && sB.shape !== 'rect') ? 'curve' : 'shear';
        const rn = ringN(sA, sB);
        const ra = ring2(sA, rn), rb = ring2(sB, rn);
        // (a ring between the two ends' rings, a share t of the way: both as 24 points round the shape, or four corners)
        const ringAt = (f, t) => ra.map(([x0, y0], j) => v3.add(f.p, v3.add(v3.mul(f.w, x0 + (rb[j][0] - x0) * t), v3.mul(f.up, y0 + (rb[j][1] - y0) * t))));
        refAt(p.a);
        let rings;
        if (look === 'curve' && v3.len(lvl) > 1e-6) {
          rings = [];
          const n = 12;
          for (let kk = 0; kk <= n; kk++) {
            const t = kk / n, zt = p.a[2] + (rise * (1 - Math.cos(Math.PI * t))) / 2;
            const q = [p.a[0] + lvl[0] * t, p.a[1] + lvl[1] * t, zt];
            const dz = (rise * Math.PI * Math.sin(Math.PI * t)) / 2;
            rings.push(ringAt(frameOf(q, [lvl[0], lvl[1], dz], p.wdir), t));
          }
        } else {
          const ax = look === 'elbows' && v3.len(lvl) > 1e-6 ? v3.sub(p.b, p.a) : (p.axis || (v3.len(lvl) > 1e-6 ? lvl : v3.sub(p.b, p.a)));
          const f0 = frameOf(p.a, ax, p.wdir);
          rings = [ringAt(f0, 0), ringAt({ ...f0, p: p.b }, 1)];
        }
        const same = sizeText(sA) === sizeText(sB);
        const word = p.jog ? (same ? 'Offset in plan' : 'Offset transition') : same ? 'Offset' : 'Transition';
        const sz = same ? sizeText(sA) : `${sizeText(sA)} → ${sizeText(sB)}`;
        element('IFCDUCTFITTING', { ...base, group: 'fittings', kind: word, name: named(`${label} ${word} ${sz}`, no), solids: [G.brep(rings)], repType: 'Brep', predefined: same ? 'USERDEFINED' : 'TRANSITION', objectType: same ? 'OFFSET' : null, props: { ...props(word), Size: same ? rsize(sA) : `${rsize(sA)} to ${rsize(sB)}` }, q: { size: sA, length: ringsLength(rings), outer: ringsArea(rings), metal: lp.metal }, ports: ports ? piecePorts(p, model) : null });
      } else if (p.kind === 'tee') {
        if (!want('fittings')) return;
        refAt(p.a);
        const word = p.ports > 3 ? 'Cross' : 'Tee';
        element('IFCDUCTFITTING', { ...base, colour: 'galv', group: 'fittings', kind: word, name: named(`${label} ${word} ${sizeText(p.size)}`, no), solids: [G.extrude(p.a, p.b, grownSize(p.size, 0.8), p.wdir)], predefined: 'JUNCTION', props: props(word), q: { size: p.size, metal: lp.metal }, ports: ports ? piecePorts(p, model) : null });
      } else if (p.kind === 'cap') {
        if (!want('fittings')) return;
        refAt(p.at);
        const f = frameOf(p.at, p.axis, p.wdir);
        const look = END_LOOK[p.fit];
        let solids, repType = 'SweptSolid', word;
        if (look) {
          // an end made as a fitting (a boot, a box, a hood, a roof skirt): past the duct's end, flared or square
          const s = grownSize(p.size), big = { shape: 'rect', w: s.w + look.grow, d: s.d + look.growD };
          const out1 = v3.add(p.at, v3.mul(f.u, look.len));
          if (look.flare) {
            const rn = ringN(s, big);
            solids = [G.brep([ring3(f, s, rn), ring3(f, big, rn, out1)])];
            repType = 'Brep';
          } else solids = [G.extrude(p.at, out1, big, f.w)];
          word = cap1(fittingLabelOf(p.fit));
        } else {
          solids = [G.extrude(p.at, v3.add(p.at, v3.mul(f.u, 0.8)), grownSize(p.size, 0.4), f.w)];
          word = 'End cap';
        }
        element('IFCDUCTFITTING', { ...base, colour: look && !look.flare ? sys : 'galv', group: 'fittings', kind: word, name: named(`${label} ${word} ${sizeText(p.size)}`, no), solids, repType, predefined: look ? 'EXIT' : 'USERDEFINED', objectType: upper(word), props: props(word), q: { size: p.size, metal: lp.metal }, ports: ports ? piecePorts(p, model) : null });
      } else if (p.kind === 'collar') {
        if (!want('fittings')) return;
        refAt(p.at);
        const f = frameOf(p.at, p.axis, p.wdir);
        const L = p.len || 4;
        const word = p.existingTap ? 'Tap on existing duct' : p.spinIn ? 'Spin-in' : 'Tap collar';
        let solids, repType = 'SweptSolid';
        if (p.shoe) {
          // a shoe tap: as long again at the main's wall toward the way it opens (render.js)
          const toward = Math.sign(v3.dot(p.shoe.flare, f.w)) || 1;
          const s0 = grownSize(p.size, 0.8), s1 = { ...s0, shape: s0.shape === 'round' ? 'oval' : s0.shape, w: s0.w + L };
          const rn = ringN(s0, s1);
          solids = [G.brep([ring3(f, s1, rn, v3.add(p.at, v3.mul(f.w, (toward * L) / 2))), ring3(f, s0, rn, v3.add(p.at, v3.mul(f.u, L)))])];
          repType = 'Brep';
        } else solids = [G.extrude(p.at, v3.add(p.at, v3.mul(f.u, L)), grownSize(p.size, 0.8), f.w)];
        element('IFCDUCTFITTING', { ...base, colour: 'galv', group: 'fittings', kind: word, name: named(`${label} ${word} ${sizeText(p.size)}`, no), solids, repType, predefined: 'ENTRY', objectType: upper(word), props: props(word, p.terminal ? { 'Air device': p.terminal } : {}), q: { size: p.size, length: p.len, metal: lp.metal }, ports: ports ? piecePorts(p, model).map((q) => (q.base ? { ...q, guidKey: 'Base' } : q)) : null });
      } else if (p.kind === 'accessory') {
        if (!want('accessories')) return;
        refAt(p.a);
        const kind = accessoryKind(p.type || '');
        // (a fire damper's sleeve and a duct coil's casing stand proud of the duct; a flex connector's fabric a little)
        const grow = kind === 'fire' ? 2.4 : kind === 'coil' ? 4 : 0;
        const fabric = p.type === 'flex_section' || !!p.fc;
        const word = p.fc ? 'Flex connector' : cap1(fittingLabelOf(p.type || '') || 'Accessory');
        const solids = [G.extrude(p.a, p.b, grownSize(p.size, grow + (fabric ? 0.6 : 0)), p.wdir)];
        const o = { ...base, q: { size: p.size, length: v3.dist(p.a, p.b), metal: fabric ? null : lp.metal }, colour: fabric ? 'flex' : grow ? 'galv' : sys, group: 'accessories', kind: word, name: named(`${label} ${word} ${sizeText(p.size)}`, no), solids, props: props(word, { Length: v3.dist(p.a, p.b), ...(p.unit ? { Unit: p.unit } : {}) }), ports: ports ? piecePorts(p, model) : null };
        const DAMPERS = { fire: p.type === 'smoke_damper' ? 'SMOKEDAMPER' : p.type === 'fire_smoke_damper' ? 'FIRESMOKEDAMPER' : 'FIREDAMPER', damper: 'BALANCINGDAMPER', backdraft: 'BACKDRAFTDAMPER', motorized: 'CONTROLDAMPER' };
        if (DAMPERS[kind] && !p.fc) element('IFCDAMPER', { ...o, predefined: DAMPERS[kind] });
        else if (kind === 'attenuator') element('IFCDUCTSILENCER', { ...o, predefined: p.size.shape === 'round' ? 'ROUND' : p.size.shape === 'oval' ? 'FLATOVAL' : 'RECTANGULAR' });
        else if (kind === 'coil') element('IFCCOIL', { ...o, predefined: p.type === 'duct_heater' ? 'ELECTRICHEATINGCOIL' : 'NOTDEFINED', objectType: upper(word) });
        else element('IFCDUCTFITTING', { ...o, predefined: 'USERDEFINED', objectType: upper(word) });
      }
    } catch (e) {
      skipped.push({ what: `${label} ${p.kind}`.trim(), why: e?.message || String(e) });
    }
  });

  for (const pt of model?.parts || []) {
    const key = `part|${pt.key}|${pt.kind}`;
    const sys = pt.sys || '';
    const tagsOf = (kind, id) => { const it = id ? findItem(job, kind, id) : null; return scopeProps(it ? scopeOf(job, it) : {}); };
    try {
      if (pt.kind === 'vav') {
        if (!want('boxes')) continue;
        refAt(pt.casingStart);
        const len = v3.dist(pt.casingStart, pt.casingEnd);
        const mid = v3.lerp(pt.casingStart, pt.casingEnd, 0.5);
        const solids = [G.box(mid, pt.along, pt.wdir, [len, pt.casing.w, pt.casing.h])];
        // the round inlet (a dual duct terminal's two) from where its duct ends to the casing; the controls box on its side
        const inlets = pt.dual && pt.inlets ? pt.inlets : [{ at: pt.inletStart, dia: pt.dia }];
        for (const it of inlets) {
          const run = v3.dot(v3.sub(pt.casingStart, it.at), pt.along);
          if (run > 0.5) solids.push(G.extrude(it.at, v3.add(it.at, v3.mul(pt.along, run)), { shape: 'round', w: it.dia, d: it.dia }, pt.wdir));
        }
        const ctrl = v3.add(v3.add(pt.casingStart, v3.mul(pt.along, Math.min(9, len / 3))), v3.mul(pt.wdir, pt.casing.w / 2 + 3));
        solids.push(G.box(ctrl, pt.along, pt.wdir, [11, 6, 9]));
        const word = pt.dual ? 'Dual duct terminal' : 'VAV box';
        element('IFCAIRTERMINALBOX', { key, sys: 'SA', colour: 'galv', group: 'boxes', kind: word, name: `${pt.tag || 'VAV'} ${word}`, tag: pt.tag, solids, predefined: 'VARIABLEFLOWPRESSUREINDEPENDANT', props: { Kind: word, Inlet: pt.dual ? `${rsize({ shape: 'round', w: pt.dia })} / ${rsize({ shape: 'round', w: pt.hotDia })}` : rsize({ shape: 'round', w: pt.dia }), Casing: rsize({ shape: 'rect', w: pt.casing.w, d: pt.casing.h }), ...tagsOf('vav', pt.tag) }, ports: ports ? partPorts(pt) : null });
      } else if (pt.kind === 'diffuser' || pt.kind === 'grille') {
        const sc = tagsOf('terminal', pt.tag);
        const word = pt.kind === 'diffuser' ? 'Diffuser' : GRILLE_WORDS[sys] || 'Grille';
        const solids = [];
        let collar = null;
        if (pt.mount) {
          // on a duct's end or side, standing up: the face across, facing out, its collar back to the duct
          const u = pt.mount.dir, f = frameOf(pt.at, u, levelWidthDir(u));
          const fw = pt.face?.w || pt.mount.duct.w + 2, fd = pt.face?.d || dep(pt.mount.duct) + 2;
          refAt(pt.at);
          solids.push(G.extrude(pt.at, v3.add(pt.at, v3.mul(f.u, 1)), { shape: 'rect', w: fw, d: fd }, f.w));
          if (pt.mount.neck > 0.5) {
            const nk = pt.neck || { shape: 'rect', w: fw - 2, d: fd - 2 };
            collar = { from: v3.sub(pt.at, v3.mul(f.u, pt.mount.neck)), to: pt.at, size: nk, w: f.w };
          }
        } else {
          const [x, y, z] = pt.at;
          const fw = pt.face?.w || 24, fd = pt.face?.d || 24;
          const rw = [Math.cos(pt.rot || 0), Math.sin(pt.rot || 0), 0];
          refAt(pt.at);
          solids.push(G.extrude([x, y, z], [x, y, z + 1], { shape: 'rect', w: fw, d: fd }, rw));
          if (pt.kind === 'diffuser') {
            // the back pan and the round neck up to the flex
            solids.push(G.extrude([x, y, z + 1], [x, y, z + 5], { shape: 'rect', w: fw * 0.9, d: fd * 0.9 }, rw));
            const dia = pt.neck?.shape === 'round' ? pt.neck.w : Math.min(pt.neck?.w || 8, pt.neck?.d || 8);
            const h = Math.max(1, (pt.neckTop ?? z + 9) - (z + 5));
            solids.push(G.extrude([x, y, z + 5], [x, y, z + 5 + h], { shape: 'round', w: dia, d: dia }, rw));
          } else {
            const nk = pt.neck || { shape: 'rect', w: fw - 2, d: fd - 2 };
            const h = Math.max(1, (pt.neckTop ?? z + 6) - (z + 1));
            solids.push(G.extrude([x, y, z + 1], [x, y, z + 1 + h], nk, rw));
          }
        }
        if (want('devices')) {
          element('IFCAIRTERMINAL', { key, sys, colour: 'device', group: 'devices', kind: word, name: `${pt.tag || ''} ${word}`.trim(), tag: pt.tag, solids, predefined: pt.kind === 'diffuser' ? 'DIFFUSER' : pt.mount ? 'REGISTER' : 'GRILLE', props: { Kind: word, ...(pt.face ? { Face: rsize(pt.face) } : {}), ...(pt.neck ? { Neck: rsize(pt.neck) } : {}), System: SYSTEM_NAMES[sys]?.[0] || '', ...sc }, ports: ports ? partPorts(pt) : null });
        }
        if (collar) {
          // (its collar: a fire damper behind a wall grille, else a collar the shop makes with the duct)
          const fdmp = pt.wall && pt.fd;
          const g = fdmp ? 'accessories' : 'fittings';
          if (want(g)) {
            refAt(collar.from);
            const cw = fdmp ? 'Fire damper' : 'Tap collar';
            const no = numberOf(`${pt.key}|devcol`);
            const o = { key: `${key}|collar`, sys, colour: 'galv', group: g, kind: cw, name: named(`${pt.tag || ''} ${cw} ${sizeText(collar.size)}`.trim(), no), tag: no?.tag, material: 'Galvanized', solids: [G.extrude(collar.from, collar.to, collar.size, collar.w)], q: { size: collar.size, length: v3.dist(collar.from, collar.to) }, props: { Kind: cw, Size: rsize(collar.size), 'Air device': pt.tag || '', ...numbered(no), ...sc } };
            if (fdmp) element('IFCDAMPER', { ...o, predefined: 'FIREDAMPER' });
            else element('IFCDUCTFITTING', { ...o, predefined: 'ENTRY', objectType: 'TAP COLLAR' });
          }
        }
      } else if (pt.kind === 'louver') {
        if (!want('devices')) continue;
        refAt(pt.at);
        const f = frameOf(pt.at, pt.dir, pt.wdir || levelWidthDir(pt.dir));
        const fw = (pt.faceSize?.w || 12) + 3, fd = (pt.faceSize?.d || 12) + 3, deep = Math.max(1, pt.deep || 6);
        element('IFCAIRTERMINAL', { key, sys, colour: 'device', group: 'devices', kind: 'Louver', name: `${pt.run || ''} Louver (by others)`.trim(), solids: [G.extrude(pt.at, v3.add(pt.at, v3.mul(f.u, deep)), { shape: 'rect', w: fw, d: fd }, f.w)], predefined: 'LOUVRE', props: { Kind: 'Louver (by others)', Face: rsize(pt.faceSize), Line: pt.run || '' }, ports: ports ? partPorts(pt) : null });
      } else if (pt.kind === 'flex') {
        if (!want('flex')) continue;
        const path = catmullRom(pt.path || []);
        if (!path.length) continue;
        refAt(path[0]);
        element('IFCDUCTSEGMENT', { key, sys, colour: 'flex', group: 'flex', kind: 'Flex', name: `${pt.tag || ''} Flex ${pt.dia}Ø`.trim(), solids: [G.sweep(path, (pt.dia || 8) / 2 + 0.5)], predefined: 'FLEXIBLESEGMENT', repType: 'AdvancedSweptSolid', q: { size: { shape: 'round', w: pt.dia, d: pt.dia }, length: pt.length }, props: { Kind: 'Flex', Size: rsize({ shape: 'round', w: pt.dia }), Length: pt.length, ...(pt.vd ? { 'Volume damper': 'Yes' } : {}), Line: pt.run || '', 'Air device': pt.tag || '' }, ports: ports ? partPorts(pt) : null });
      } else if (pt.kind === 'unit' || pt.kind === 'rtu') {
        if (!want('units')) continue;
        const type = String(pt.type || (pt.kind === 'rtu' ? 'RTU' : 'UNIT')).toUpperCase();
        const word = cap1(UNIT_WORDS[type] || (pt.kind === 'rtu' ? 'rooftop unit' : 'unit'));
        const along = unit(pt.along) || [1, 0, 0];
        const solids = [];
        refAt(pt.at);
        if (pt.kind === 'rtu') {
          // its curb on the roof, the unit on it
          const w = levelWidthDir(along), curb = pt.curb || 0;
          if (curb > 0.1) solids.push(G.box(v3.add(pt.at, [0, 0, curb / 2]), along, w, [pt.size.l - 4, pt.size.w - 4, curb]));
          solids.push(G.box(v3.add(pt.at, [0, 0, curb + pt.size.h / 2]), along, w, [pt.size.l, pt.size.w, pt.size.h]));
        } else solids.push(G.box(pt.at, along, pt.wdir || levelWidthDir(along), [pt.size.l, pt.size.w, pt.size.h]));
        const o = { key, sys, colour: 'unit', group: 'units', kind: word, name: `${pt.tag || ''} ${word}`.trim(), tag: pt.tag, solids, props: { Kind: word, Dimensions: `${num(pt.size.l)}" x ${num(pt.size.w)}" x ${num(pt.size.h)}" (L x W x H)`, ...tagsOf('equipment', pt.tag) } };
        if (FANS.has(type)) element('IFCFAN', { ...o, predefined: 'NOTDEFINED', objectType: upper(word) });
        else element('IFCUNITARYEQUIPMENT', { ...o, predefined: UNIT_TYPES[type] || 'USERDEFINED', objectType: upper(word) });
      } else if (pt.kind === 'screen' || pt.kind === 'raincap' || pt.kind === 'roofvent') {
        // a riser's top over the roof: its bird screen and rain cap (made or bought with the duct), its roof vent (bought)
        const g = pt.kind === 'roofvent' ? 'devices' : 'fittings';
        if (!want(g)) continue;
        const s = pt.size, dw = s.w, dd = dep(s);
        refAt(pt.at);
        let solids, word, repType = 'SweptSolid';
        if (pt.kind === 'screen') {
          const f = frameOf(pt.at, pt.dir || UP, pt.wdir);
          solids = [G.extrude(pt.at, v3.add(pt.at, v3.mul(f.u, 0.6)), s.shape === 'round' ? { shape: 'round', w: dw + 1, d: dw + 1 } : { shape: 'rect', w: dw + 1, d: dd + 1 }, f.w)];
          word = 'Bird screen';
        } else if (pt.kind === 'raincap') {
          if (s.shape === 'round') { solids = [G.cone(v3.add(pt.at, [0, 0, 3]), dw * 0.85, dw * 0.45)]; repType = 'Brep'; }
          else solids = [G.extrude(v3.add(pt.at, [0, 0, 3]), v3.add(pt.at, [0, 0, 4.5]), { shape: 'rect', w: dw + 6, d: dd + 6 }, pt.wdir)];
          word = 'Rain cap';
        } else {
          solids = [G.extrude(pt.at, v3.add(pt.at, [0, 0, 7]), { shape: 'rect', w: dw + 10, d: dd + 10 }, pt.wdir)];
          word = 'Roof vent (by others)';
        }
        const props = { Kind: word, Size: rsize(s), Line: pt.run || '' };
        if (pt.kind === 'roofvent') element('IFCAIRTERMINAL', { key, sys, colour: 'unit', group: g, kind: word, name: `${pt.run || ''} ${word}`.trim(), solids, repType, predefined: 'USERDEFINED', objectType: 'ROOF VENT', props });
        else element('IFCDUCTFITTING', { key, q: { size: s }, sys, colour: 'galv', group: g, kind: word, name: `${pt.run || ''} ${word} ${sizeText(s)}`.trim(), solids, repType, predefined: pt.kind === 'raincap' ? 'EXIT' : 'USERDEFINED', objectType: upper(word), material: 'Galvanized', props });
      }
    } catch (e) {
      skipped.push({ what: `${pt.tag || ''} ${pt.kind}`.trim(), why: e?.message || String(e) });
    }
  }

  if (want('hangers')) {
    for (const hp of hangers || []) {
      if (hp.off || !hp.at || !hp.size || leftOut.has(hp.run)) continue;
      try {
        refAt(hp.at);
        const solids = [];
        for (const r of hp.rods || []) if (Array.isArray(r.xy) && r.top > r.bottom) solids.push(G.sweep([[r.xy[0], r.xy[1], r.bottom], [r.xy[0], r.xy[1], r.top]], (r.dia || 0.375) / 2));
        const wd = unit(hp.wdir) || [1, 0, 0], ax = unit(hp.axis) || unit(v3.cross(UP, wd)) || [0, 1, 0];
        if (hp.type === 'trapeze') {
          // the strut right under the duct, from past one rod to past the other
          const mh = hp.member?.h || 1.625, len = hp.member?.cut || hp.member?.len || hp.size.w + 4;
          solids.push(G.box([hp.at[0], hp.at[1], hp.bottom - mh / 2], wd, ax, [len, 1.625, mh]));
        } else if (hp.type === 'strap' && Number.isFinite(hp.structure) && hp.structure > hp.bottom) {
          // a strap up each side of the duct to the structure
          const sw = parseFloat(hp.strap?.size) || 1;
          for (const sg of [-1, 1]) {
            const c = v3.add(hp.at, v3.mul(wd, sg * (hp.size.w / 2 + 0.03)));
            solids.push(G.box([c[0], c[1], (hp.bottom + hp.structure) / 2], UP, ax, [hp.structure - hp.bottom, sw, 0.06]));
          }
        }
        const word = hp.type === 'trapeze' ? 'Trapeze hanger' : hp.type === 'band' ? 'Band hanger' : hp.type === 'strap' ? 'Strap hanger' : 'Hanger';
        const rods = (hp.rods || []).map((r) => r.dia).filter(Boolean);
        element('IFCDISCRETEACCESSORY', {
          key: `hanger|${hp.id}`, sys: hp.sys || '', colour: 'dark', group: 'hangers', kind: word, name: `${hp.label || hp.id} ${word}`, tag: hp.label || null,
          solids, predefined: 'USERDEFINED', objectType: 'HANGER', repType: 'AdvancedSweptSolid',
          props: { Kind: word, Line: hp.run || '', Duct: rsize(hp.size), ...(rods.length ? { Rod: `${Math.max(...rods)}"` } : {}), ...(hp.member?.name ? { Trapeze: hp.member.name } : {}), ...(hp.strap?.size ? { Strap: hp.strap.size } : {}), ...(Number.isFinite(hp.load) ? { 'Load (lb)': String(hp.load) } : {}) },
        });
      } catch (e) {
        skipped.push({ what: `${hp.label || hp.id} hanger`, why: e?.message || String(e) });
      }
    }
  }
  // ── the connections: the openings that meet (same system, within the coincide distance, facing each other) ──
  let connections = 0;
  if (ports && portList.length) {
    const { pairs } = pairPorts(portList);
    for (const [i, j] of pairs) {
      const A = portList[i], B = portList[j];
      step.add('IFCRELCONNECTSPORTS', [str(ifcGuid(`${A.gid}|${B.gid}|connects`)), '$', '$', '$', A.id, B.id, '$']);
    }
    connections = pairs.length;
  }
  if (elements.length) step.add('IFCRELCONTAINEDINSPATIALSTRUCTURE', [str(ifcGuid(`${projectKey}|contained|${level}`)), '$', '$', '$', list(elements), storeyId]);
  // ── the systems: one for each air system, what is in it, the building it serves ──
  for (const [sys, els] of bySys) {
    const [nm, pre] = SYSTEM_NAMES[sys] || [String(sys), 'VENTILATION'];
    const sysId = step.add('IFCDISTRIBUTIONSYSTEM', [str(ifcGuid(`${projectKey}|system|${sys}`)), '$', str(nm), '$', '$', str(nm), enumv(pre)]);
    step.add('IFCRELASSIGNSTOGROUP', [str(ifcGuid(`${projectKey}|system|${sys}|members`)), '$', '$', '$', list(els), '$', sysId]);
    step.add('IFCRELSERVICESBUILDINGS', [str(ifcGuid(`${projectKey}|system|${sys}|serves`)), '$', '$', '$', sysId, list([bldg])]);
  }
  // ── the sheet metal's materials ──
  for (const [m, els] of byMat) {
    const mat = step.add('IFCMATERIAL', [str(m), '$', str('Sheet metal')]);
    step.add('IFCRELASSOCIATESMATERIAL', [str(ifcGuid(`${projectKey}|material|${m}`)), '$', '$', '$', list(els), mat]);
  }
  const stamp = (when instanceof Date ? when : new Date(when)).toISOString().slice(0, 19);
  const text = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('${SCH.view}'),'2;1');`,
    `FILE_NAME(${str(`${title}.ifc`)},${str(stamp)},(${str(author || '')}),(${str('')}),${str(app)},${str(app)},${str('')});`,
    `FILE_SCHEMA(('${SCH.name}'));`,
    'ENDSEC;',
    'DATA;',
    ...step.lines,
    'ENDSEC;',
    'END-ISO-10303-21;',
    '',
  ].join('\n');
  return { text, counts: { ...step.counts }, groups, elements: elements.length, skipped, schema: SCH.name, ports: portList.length, connections, openPorts: portList.length - 2 * connections };
}
