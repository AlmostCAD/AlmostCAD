// Other trades' IFC models as meshes (0.94.0, the shop drawing plan's update 5, part 3b - the roadmap: "other trades'
// models load in for clash checks"): every element of an IFC model (IFC2x3, IFC4, IFC4X3) that has a body - beams,
// columns, slabs, walls, ceilings, pipes, conduit and cable trays, sprinklers, light fixtures, equipment, another
// trade's duct - as triangles in inches, for TAKEOFF to show see-through and clash the duct against. Pure (Node-tested):
// AlmostTakeoff's STEP parser and three.js's triangulation, no other package.
//
//   ifcMeshes(text) -> {
//     schema, unit ('mm' 'm' 'ft' 'in' ...), inches (inches per model length unit),
//     origin: [x, y, z] inches - every element's positions are from it (a model on survey coordinates is millions of
//             inches from 0: 32-bit floats there are a foot apart),
//     storeys: [{ id, name, elev (inches, its placement's height) }] low to high,
//     elements: [{ id, ifc, guid, name, type, tag, system, trade, storey, positions: Float32Array (x, y, z inches from
//                  origin), indices: Uint32Array, box: { min, max } (inches, not from origin), approx: [], revit? }],
//     skipped: { <IFC class>: n } (a body it could draw nothing of), warnings: [] }
//   approx says what was simplified: 'clip' an intersection drawn as its first solid, 'void' an opening or a solid
//   taken away cut as its box (or as more than it is), 'box' a shape it does not read drawn as its box.
//   TRADES  the trades an element is sorted into, in order ([key, label])
//   tradeOf(ifcClass, words, typeClass) -> a TRADES key
//
// What it reads of a body: extrusions of every profile IFC has (rectangle, rounded and hollow rectangle, circle and
// hollow circle, ellipse, trapezium, I, asymmetric I, L, T, U, C, Z, arbitrary closed curves with or without voids -
// polylines, indexed poly curves with arcs, composite and trimmed curves - centre line, derived, mirrored and composite
// profiles; an open profile as the surface it sweeps), tapered extrusions, revolved solids, solids swept along a curve,
// swept disks (pipe), faceted breps, shell and face based surface models, triangulated and polygonal face sets, mapped
// items (types), CSG primitives, boolean results (a half space cut, a bounded one inside its bounds; a solid taken away
// cut out piece by piece, convex prisms; the cuts left open) and bounding boxes. Openings (IfcRelVoidsElement)
// are cut out of their walls and slabs the same way, so a duct through a sleeve or a shaft is no clash. A body it
// cannot read is drawn as the box of its points and said so.
// (0.101.0) A duct the Revit reader (rvt-rs) wrote as its box is drawn at its real size: between its connectors, the
// section that makes Revit's box round that line, round, flat oval or rectangular as Revit says (src/jdtakeoff/engine/
// rvtduct.js); such a duct carries `revit`: 'real' (drawn so) or 'box' (its box only: none of its connectors placed).
// (0.101.1) With the parameters Revit saved for its ducts (rvt-rs 0.16.1: `params`, by ElementId = the duct's Tag) a duct takes
// Revit's own Width, Height and Diameter, the ids learned from the ducts rebuilt from their connectors; `revitOwn`: true.
// (0.104.0) A wall (IfcWall, IfcWallStandardCase, IfcWallElementedCase) with a FireRating (Pset_WallCommon, "Fire Rating" too, on the wall or
// its type) carries `rated: { text, minutes, kind: 'fire'|'smoke'|'both', known, uncut: { positions, indices } }` - its triangles before its
// openings are cut, in the same inches from the origin (a duct goes through a sleeve: ratedwalls.js); a rating that says none: `rated: { rated: false }`.
import { ShapeUtils, Vector2 } from 'three';
import { parseStep, propValue, parseSizeText } from '../jdtakeoff/engine/ifc.js';
import { parseRating } from './ratedwalls.js';
import { isRecordBox, revitShape, rebuildDuct, paramLengths, learnSizeParams, ownSizeOf } from '../jdtakeoff/engine/rvtduct.js';

/** (0.101.0) A model's ducts the .rvt reader wrote as boxes: { ducts, real (drawn at their own size), box (their box
 *  only) } or null when it has none. */
export function revitDucts(P) {
  const list = P.elements.filter((e) => e.revit);
  if (!list.length) return null;
  const real = list.filter((e) => e.revit === 'real').length;
  const own = list.filter((e) => e.revitOwn).length;
  return { ducts: list.length, real, box: list.length - real, ...(own ? { own } : {}) };
}

export const TRADES = Object.freeze([
  ['structure', 'Structure'], ['architecture', 'Architecture'], ['piping', 'Piping'], ['fire', 'Fire protection'],
  ['electrical', 'Electrical'], ['mechanical', 'Mechanical'], ['other', 'Other'],
]);

const STRUCTURE = new Set(['IFCBEAM', 'IFCBEAMSTANDARDCASE', 'IFCCOLUMN', 'IFCCOLUMNSTANDARDCASE', 'IFCMEMBER', 'IFCMEMBERSTANDARDCASE', 'IFCPLATE', 'IFCPLATESTANDARDCASE', 'IFCSLAB', 'IFCSLABSTANDARDCASE', 'IFCSLABELEMENTEDCASE', 'IFCFOOTING', 'IFCPILE', 'IFCREINFORCINGBAR', 'IFCREINFORCINGMESH', 'IFCTENDON', 'IFCTENDONANCHOR', 'IFCBEARING', 'IFCMECHANICALFASTENER', 'IFCFASTENER', 'IFCDISCRETEACCESSORY', 'IFCROOF', 'IFCSTAIR', 'IFCSTAIRFLIGHT', 'IFCRAMP', 'IFCRAMPFLIGHT', 'IFCELEMENTASSEMBLY']);
const ARCHITECTURE = new Set(['IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCWALLELEMENTEDCASE', 'IFCCURTAINWALL', 'IFCDOOR', 'IFCDOORSTANDARDCASE', 'IFCWINDOW', 'IFCWINDOWSTANDARDCASE', 'IFCCOVERING', 'IFCRAILING', 'IFCCHIMNEY', 'IFCSHADINGDEVICE', 'IFCFURNISHINGELEMENT', 'IFCFURNITURE', 'IFCSYSTEMFURNITUREELEMENT', 'IFCTRANSPORTELEMENT']);
const PIPING = new Set(['IFCPIPESEGMENT', 'IFCPIPEFITTING', 'IFCVALVE', 'IFCPUMP', 'IFCSANITARYTERMINAL', 'IFCWASTETERMINAL', 'IFCTANK', 'IFCINTERCEPTOR', 'IFCSTACKTERMINAL', 'IFCBOILER', 'IFCCHILLER', 'IFCHEATEXCHANGER', 'IFCSPACEHEATER', 'IFCFLOWMETER', 'IFCBURNER']);
const FIRE = new Set(['IFCFIRESUPPRESSIONTERMINAL']);
const ELECTRICAL = new Set(['IFCCABLECARRIERSEGMENT', 'IFCCABLECARRIERFITTING', 'IFCCABLESEGMENT', 'IFCCABLEFITTING', 'IFCLIGHTFIXTURE', 'IFCLAMP', 'IFCELECTRICAPPLIANCE', 'IFCJUNCTIONBOX', 'IFCOUTLET', 'IFCSWITCHINGDEVICE', 'IFCDISTRIBUTIONBOARD', 'IFCELECTRICDISTRIBUTIONBOARD', 'IFCPROTECTIVEDEVICE', 'IFCPROTECTIVEDEVICETRIPPINGUNIT', 'IFCTRANSFORMER', 'IFCELECTRICGENERATOR', 'IFCELECTRICMOTOR', 'IFCELECTRICFLOWSTORAGEDEVICE', 'IFCMOTORCONNECTION', 'IFCSENSOR', 'IFCALARM', 'IFCACTUATOR', 'IFCCONTROLLER', 'IFCUNITARYCONTROLELEMENT', 'IFCCOMMUNICATIONSAPPLIANCE', 'IFCAUDIOVISUALAPPLIANCE', 'IFCSOLARDEVICE']);
const MECHANICAL = new Set(['IFCDUCTSEGMENT', 'IFCDUCTFITTING', 'IFCDUCTSILENCER', 'IFCDAMPER', 'IFCAIRTERMINAL', 'IFCAIRTERMINALBOX', 'IFCAIRTOAIRHEATRECOVERY', 'IFCUNITARYEQUIPMENT', 'IFCFAN', 'IFCCOIL', 'IFCCOOLEDBEAM', 'IFCCOOLINGTOWER', 'IFCCONDENSER', 'IFCEVAPORATOR', 'IFCHUMIDIFIER', 'IFCFILTER', 'IFCCOMPRESSOR', 'IFCENGINE', 'IFCEVAPORATIVECOOLER', 'IFCMEDICALDEVICE']);
const BY_CLASS = [['structure', STRUCTURE], ['architecture', ARCHITECTURE], ['fire', FIRE], ['piping', PIPING], ['electrical', ELECTRICAL], ['mechanical', MECHANICAL]];
// what has no body to clash: the spatial structure, spaces, openings, annotation, grids, ports, analysis models
const NOT_ELEMENTS = new Set(['IFCPROJECT', 'IFCSITE', 'IFCBUILDING', 'IFCBUILDINGSTOREY', 'IFCSPACE', 'IFCOPENINGELEMENT', 'IFCOPENINGSTANDARDCASE', 'IFCVOIDINGFEATURE', 'IFCANNOTATION', 'IFCGRID', 'IFCVIRTUALELEMENT', 'IFCSPATIALZONE', 'IFCEXTERNALSPATIALELEMENT', 'IFCFACILITY', 'IFCFACILITYPART', 'IFCROAD', 'IFCROADPART', 'IFCBRIDGE', 'IFCBRIDGEPART', 'IFCRAILWAY', 'IFCRAILWAYPART', 'IFCMARINEFACILITY', 'IFCMARINEPART', 'IFCALIGNMENT', 'IFCREFERENT', 'IFCPORT', 'IFCDISTRIBUTIONPORT', 'IFCSURFACEFEATURE', 'IFCGEOGRAPHICELEMENT']);

const FIRE_WORDS = /sprinkler|fire ?(protection|suppression|sprinkler|water)|standpipe|\bFP\b|\bFIREPROTECTION\b/i;
const byClass = (c) => { for (const [k, s] of BY_CLASS) if (s.has(c)) return k; return null; };

/** The trade an element belongs to: its class, its type's class (IFC2x3's flow segments, terminals...), then words -
 *  its name, type, object type and systems. */
export function tradeOf(cls, words = '', typeCls = '') {
  const w = String(words || '');
  const k = byClass(String(cls || '').toUpperCase()) || byClass(String(typeCls || '').toUpperCase().replace(/(TYPE|STYLE)$/, ''));
  if (k === 'piping') return FIRE_WORDS.test(w) ? 'fire' : 'piping';
  if (k) return k;
  if (FIRE_WORDS.test(w)) return 'fire';
  if (/\b((supply|return|exhaust|outside|outdoor|relief|transfer|make ?up) air|duct|ductwork|diffuser|grille|register|vav|air terminal|air handl\w*|ahu|rtu|damper|fan|ventilation|airconditioning|exhaust)\b/i.test(w)) return 'mechanical';
  if (/\b(pipe|piping|plumbing|valve|sanitary|domestic|waste|vent pipe|storm|drain\w*|chilled water|hot water|heating water|hydronic|condenser water|condensate|refrigerant|steam|natural gas|gas piping|water)\b/i.test(w)) return 'piping';
  if (/\b(conduit|cable ?tray|electrical|lighting|light fixture|luminaire|panel ?board|switchboard|power|data|telecom|communication|security)\b/i.test(w)) return 'electrical';
  if (/\b(beam|column|joist|girder|brace|bracing|slab|deck|footing|truss|purlin|steel|concrete|structural)\b/i.test(w)) return 'structure';
  if (/\b(wall|ceiling|soffit|door|window|curtain|partition|casework|furniture)\b/i.test(w)) return 'architecture';
  return 'other';
}

// ───────────────────────────── vectors and matrices (4x4, column-major) ─────────────────────────────

const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul4(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}
const ap = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * (p[2] || 0) + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * (p[2] || 0) + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * (p[2] || 0) + m[14]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mulS = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-12 ? mulS(a, 1 / l) : [0, 0, 0]; };
/** A matrix from axes and an origin. */
const basis = (x, y, z, o) => [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1];
const near2 = (a, b) => Math.abs(a[0] - b[0]) <= 1e-9 && Math.abs(a[1] - b[1]) <= 1e-9;
const area2 = (P) => { let s = 0; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
/** Newell's normal of a loop of points. */
function newell(P) {
  let n = [0, 0, 0];
  for (let k = 0; k < P.length; k++) {
    const a = P[k], b = P[(k + 1) % P.length];
    n = add(n, [(a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])]);
  }
  return norm(n);
}
// ───────────────────────────── the mesh being made ─────────────────────────────

class Mesh {
  constructor() { this.p = []; this.i = []; }
  get count() { return this.p.length / 3; }
  vert(q) { this.p.push(q[0], q[1], q[2]); return this.p.length / 3 - 1; }
  tri(a, b, c) { if (a !== b && b !== c && a !== c) this.i.push(a, b, c); }
  /** A ring of points (placed) joined to the next ring: quads as two triangles. */
  band(A, B, closed = true) {
    const n = Math.min(A.length, B.length);
    const ia = A.map((q) => this.vert(q)), ib = B.map((q) => this.vert(q));
    for (let k = 0; k < (closed ? n : n - 1); k++) {
      const j = (k + 1) % n;
      this.tri(ia[k], ia[j], ib[j]);
      this.tri(ia[k], ib[j], ib[k]);
    }
  }
  append(o) {
    const base = this.count;
    for (let k = 0; k < o.p.length; k++) this.p.push(o.p[k]);
    for (let k = 0; k < o.i.length; k++) this.i.push(o.i[k] + base);
  }
  flip() { for (let t = 0; t < this.i.length; t += 3) { const x = this.i[t + 1]; this.i[t + 1] = this.i[t + 2]; this.i[t + 2] = x; } }
  /** The signed volume it closes (positive when its faces point out). */
  volume() {
    const P = this.p, I = this.i;
    if (!I.length) return 0;
    const r = [P[0], P[1], P[2]];
    let v = 0;
    for (let t = 0; t < I.length; t += 3) {
      const a = sub([P[I[t] * 3], P[I[t] * 3 + 1], P[I[t] * 3 + 2]], r), b = sub([P[I[t + 1] * 3], P[I[t + 1] * 3 + 1], P[I[t + 1] * 3 + 2]], r), c = sub([P[I[t + 2] * 3], P[I[t + 2] * 3 + 1], P[I[t + 2] * 3 + 2]], r);
      v += dot(a, cross(b, c));
    }
    return v / 6;
  }
}

/** Triangles of a polygon (2D: rings[0] the outer ring, the rest holes): the points kept of each ring (indices into
 *  rings.flat(); repeated points and a closing point taken out) and the triangles (indices the same way), each
 *  counter-clockwise. */
function triangulate(rings) {
  const all = rings.flat();
  let base = 0;
  const keep = rings.map((r) => {
    const ids = [];
    r.forEach((q, k) => {
      if (!q || !Number.isFinite(q[0]) || !Number.isFinite(q[1])) return;
      if (ids.length && near2(all[ids[ids.length - 1]], q)) return;
      ids.push(base + k);
    });
    while (ids.length > 2 && near2(all[ids[0]], all[ids[ids.length - 1]])) ids.pop();
    base += r.length;
    return ids;
  });
  const outer = keep[0] || [];
  const holes = keep.slice(1).filter((h) => h.length >= 3);
  if (outer.length < 3) return { keep: [], faces: [] };
  let faces;
  try {
    const order = [...outer, ...holes.flat()];
    const tri = ShapeUtils.triangulateShape(outer.map((g) => new Vector2(all[g][0], all[g][1])), holes.map((h) => h.map((g) => new Vector2(all[g][0], all[g][1]))));
    faces = tri.map((f) => [order[f[0]], order[f[1]], order[f[2]]]);
  } catch {
    // (a ring that crosses itself: a fan from its first point)
    faces = [];
    for (let k = 1; k + 1 < outer.length; k++) faces.push([outer[0], outer[k], outer[k + 1]]);
    holes.length = 0;
  }
  for (const f of faces) {
    const a = all[f[0]], b = all[f[1]], c = all[f[2]];
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0) { const x = f[1]; f[1] = f[2]; f[2] = x; }
  }
  return { keep: [outer, ...holes], faces };
}

/** Triangles of a 3D polygon (an outer loop with holes, placed): flattened onto its own plane, facing as the outer
 *  loop runs. */
function polygon3(mesh, outer, holes = []) {
  if (outer.length < 3) return;
  if (outer.length === 3 && !holes.length) { mesh.tri(mesh.vert(outer[0]), mesh.vert(outer[1]), mesh.vert(outer[2])); return; }
  const n = newell(outer);
  if (!len(n)) return;
  const u = norm(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0])), v = cross(n, u);
  const flat = (q) => [dot(q, u), dot(q, v)];
  const rings = [outer, ...holes];
  const all = rings.flat();
  const { faces } = triangulate(rings.map((r) => r.map(flat)));
  const ids = new Map();
  const at = (g) => { if (!ids.has(g)) ids.set(g, mesh.vert(all[g])); return ids.get(g); };
  for (const f of faces) mesh.tri(at(f[0]), at(f[1]), at(f[2]));
}

/** A polygon split by a plane: [the part on the normal's side, the part behind it]; within tol of the plane counts as
 *  both, and a polygon all on the plane as behind it. */
function split(poly, o, n, tol) {
  const d = poly.map((q) => { const x = dot(sub(q, o), n); return Math.abs(x) <= tol ? 0 : x; });
  if (d.every((x) => x === 0)) return [[], poly];
  const pos = [], neg = [];
  for (let k = 0; k < poly.length; k++) {
    const j = (k + 1) % poly.length, a = poly[k], b = poly[j], da = d[k], db = d[j];
    if (da >= 0) pos.push(a);
    if (da <= 0) neg.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const q = add(a, mulS(sub(b, a), da / (da - db))); pos.push(q); neg.push(q); }
  }
  return [pos, neg];
}
/** A convex polygon (placed) into a mesh as a fan, unless it has no area. */
function fan(mesh, poly) {
  if (poly.length < 3) return;
  let ar = [0, 0, 0];
  for (let k = 1; k + 1 < poly.length; k++) ar = add(ar, cross(sub(poly[k], poly[0]), sub(poly[k + 1], poly[0])));
  if (len(ar) < 1e-18) return;
  const ids = poly.map((q) => mesh.vert(q));
  for (let k = 1; k + 1 < ids.length; k++) mesh.tri(ids[0], ids[k], ids[k + 1]);
}
/** The mesh's triangles through `fn(v0, v1, v2, keep, emit)`: a triangle kept whole keeps its points shared. */
function remesh(mesh, fn) {
  const P = mesh.p, I = mesh.i, out = new Mesh();
  const remap = new Int32Array(P.length / 3).fill(-1);
  const at = (k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]];
  const keepOld = (k) => { if (remap[k] < 0) remap[k] = out.vert(at(k)); return remap[k]; };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    fn([at(a), at(b), at(c)], () => out.tri(keepOld(a), keepOld(b), keepOld(c)), (poly) => fan(out, poly));
  }
  mesh.p = out.p; mesh.i = out.i;
}
/** Cut a mesh by a plane (point o, normal n): what is on the normal's side is kept (the cut left open). */
function clipMesh(mesh, o, n, tol) {
  remesh(mesh, (v, keep, emit) => {
    const d = v.map((q) => dot(sub(q, o), n));
    if (d.every((x) => x >= -tol)) { keep(); return; }
    if (d.every((x) => x < -tol)) return;
    emit(split(v, o, n, tol)[0]);
  });
}
/** Take a convex solid ({ planes: [{ o, n }] n outward, lo, hi }) out of a mesh: what is inside it goes, the rest is
 *  kept (the hole's sides are not added). */
function cutOut(mesh, piece, tol) {
  const { planes, lo, hi } = piece;
  remesh(mesh, (v, keep, emit) => {
    for (let j = 0; j < 3; j++) {
      if (Math.max(v[0][j], v[1][j], v[2][j]) < lo[j] - tol || Math.min(v[0][j], v[1][j], v[2][j]) > hi[j] + tol) { keep(); return; }
    }
    for (const pl of planes) if (v.every((q) => dot(sub(q, pl.o), pl.n) > tol)) { keep(); return; }
    let poly = v;
    for (const pl of planes) {
      const [outside, inside] = split(poly, pl.o, pl.n, tol);
      if (outside.length >= 3) emit(outside);
      poly = inside;
      if (poly.length < 3) return;
    }
  });
}
/** A prism (a convex polygon in a frame, swept by `top`) as a convex solid to cut out. */
function prism(poly, mm, top) {
  const B = poly.map((q) => ap(mm, [q[0], q[1], 0])), T = poly.map((q) => ap(mm, add([q[0], q[1], 0], top)));
  const all = [...B, ...T];
  const c = mulS(all.reduce((s, q) => add(s, q), [0, 0, 0]), 1 / all.length);
  const planes = [];
  const plane = (o, n) => { if (!len(n)) return; if (dot(sub(c, o), n) > 0) n = mulS(n, -1); planes.push({ o, n }); };
  plane(B[0], newell(B));
  plane(T[0], newell(T));
  for (let k = 0; k < B.length; k++) { const j = (k + 1) % B.length; plane(B[k], norm(cross(sub(B[j], B[k]), sub(T[k], B[k])))); }
  const lo = [0, 1, 2].map((j) => Math.min(...all.map((q) => q[j]))), hi = [0, 1, 2].map((j) => Math.max(...all.map((q) => q[j])));
  return { planes, lo, hi };
}
/** A shape's convex pieces (2D): itself when convex with no holes, else its triangles. */
function convexParts(s) {
  const o = s.outer;
  if (!s.holes.length && o.length >= 3) {
    let sign = 0, ok = true;
    for (let k = 0; k < o.length && ok; k++) {
      const a = o[k], b = o[(k + 1) % o.length], c = o[(k + 2) % o.length];
      const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(z) < 1e-12) continue;
      if (!sign) sign = Math.sign(z); else if (Math.sign(z) !== sign) ok = false;
    }
    if (ok) return [o];
  }
  const rings = [o, ...s.holes];
  const all = rings.flat();
  return triangulate(rings).faces.map((f) => f.map((g) => all[g]));
}

// ───────────────────────────── the model ─────────────────────────────

const UNIT_NAMES = [[1 / 25.4, 'mm'], [1 / 2.54, 'cm'], [10 / 2.54, 'dm'], [100 / 2.54, 'm'], [100000 / 2.54, 'km'], [1, 'in'], [12, 'ft'], [36, 'yd']];

/** The model's elements as meshes (see the header). */
// (0.105.0) openings: true also gives an opening with nothing filling it (a cased opening: IfcRelVoidsElement, no IfcRelFillsElement)
// as an element of its own (its cutting body, class IfcOpeningElement, trade 'other'): BUILDING shows it as a clickable shape.
export function ifcMeshes(text, { params = null, openings = false } = {}) {
  const E = parseStep(text);
  const schema = (/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(text) || [])[1] || '';
  const get = (r) => (r && typeof r === 'object' && 'ref' in r ? E.get(r.ref) : null);
  const num = (v, d = 0) => { const x = v && typeof v === 'object' && 'value' in v ? v.value : v; return x !== null && x !== '' && x !== undefined && Number.isFinite(Number(x)) ? Number(x) : d; };
  const warned = new Set();
  const warn = (s) => { if (warned.size < 50) warned.add(s); };
  const skipped = {};

  // ── units: inches per length unit, radians per angle unit ──
  const PREFIX = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 1e1, DECI: 1e-1, CENTI: 1e-2, MILLI: 1e-3, MICRO: 1e-6, NANO: 1e-9 };
  const unitScale = (x, depth = 0) => {
    // (a length unit in inches, a plane angle unit in radians)
    if (!x || depth > 4) return null;
    if (x.type === 'IFCSIUNIT') {
      const k = PREFIX[x.args[2]?.enum] ?? 1;
      return x.args[1]?.enum === 'LENGTHUNIT' ? (k * 100) / 2.54 : x.args[1]?.enum === 'PLANEANGLEUNIT' ? k : null;
    }
    if (x.type === 'IFCCONVERSIONBASEDUNIT' || x.type === 'IFCCONVERSIONBASEDUNITWITHOFFSET') {
      const nm = String(x.args[2] || '').toUpperCase();
      if (x.args[1]?.enum === 'LENGTHUNIT') { if (/^(FOOT|FEET|FT)$/.test(nm) || /\bFOOT\b/.test(nm)) return 12; if (/^(INCH|INCHES|IN)$/.test(nm)) return 1; }
      if (x.args[1]?.enum === 'PLANEANGLEUNIT' && /^DEG/.test(nm)) return Math.PI / 180;
      const mw = get(x.args[3]);
      const v = num(mw?.args?.[0], NaN), base = unitScale(get(mw?.args?.[1]), depth + 1);
      return Number.isFinite(v) && v > 0 && base ? v * base : null;
    }
    return null;
  };
  let inches = 100 / 2.54, angleK = 1;
  for (const u of E.values()) {
    if (u.type !== 'IFCUNITASSIGNMENT') continue;
    for (const r of u.args[0] || []) {
      const x = get(r);
      const kind = x?.args?.[1]?.enum;
      const s = unitScale(x);
      if (!s) continue;
      if (kind === 'LENGTHUNIT') inches = s;
      if (kind === 'PLANEANGLEUNIT') angleK = s;
    }
  }
  const unit = (UNIT_NAMES.find(([k]) => Math.abs(k - inches) / k < 1e-6) || [0, `${Math.round(inches * 1e6) / 1e6} in`])[1];
  const tol = 0.002 / inches;   // (a cut's tolerance, in the model's unit: 0.002")

  // ── placements (IFC's own rules for axes left out: IfcBuildAxes, IfcBaseAxis) ──
  const pt = (r) => { const e = get(r); const c = e ? (e.args[0] || []).map(Number) : []; return [c[0] || 0, c[1] || 0, c[2] || 0]; };
  const dirOf = (r, d) => { const e = get(r); if (!e) return d; const c = (e.args[0] || []).map(Number); const v = norm([c[0] || 0, c[1] || 0, c[2] || 0]); return len(v) ? v : d; };
  const firstProj = (z, arg) => {
    let v = arg || (Math.abs(z[0] - 1) > 1e-12 || Math.abs(z[1]) > 1e-12 || Math.abs(z[2]) > 1e-12 ? [1, 0, 0] : [0, 1, 0]);
    let x = norm(sub(v, mulS(z, dot(v, z))));
    if (!len(x)) { v = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]; x = norm(sub(v, mulS(z, dot(v, z)))); }
    return x;
  };
  const axis2 = (r) => {
    const e = get(r);
    if (!e) return I4();
    const o = pt(e.args[0]);
    if (e.type === 'IFCAXIS2PLACEMENT2D') {
      const x = dirOf(e.args[1], [1, 0, 0]);
      return basis([x[0], x[1], 0], [-x[1], x[0], 0], [0, 0, 1], o);
    }
    if (e.type !== 'IFCAXIS2PLACEMENT3D') return basis([1, 0, 0], [0, 1, 0], [0, 0, 1], o);
    const z = dirOf(e.args[1], [0, 0, 1]);
    const x = firstProj(z, e.args[2] ? dirOf(e.args[2], null) : null);
    return basis(x, cross(z, x), z, o);
  };
  const memo = new Map();
  const placement = (r, depth = 0) => {
    const e = get(r);
    if (!e || depth > 64) return I4();
    if (memo.has(e.id)) return memo.get(e.id);
    let m = I4();
    if (e.type === 'IFCLOCALPLACEMENT') m = mul4(e.args[0] ? placement(e.args[0], depth + 1) : I4(), axis2(e.args[1]));
    else warn(`A placement of a kind not read (${e.type}) was taken as the origin`);
    memo.set(e.id, m);
    return m;
  };
  /** A cartesian transformation operator (mapped items, derived profiles): IFC's IfcBaseAxis, a mirror kept. */
  const operator = (e) => {
    if (!e) return I4();
    const a = e.args;
    const twoD = /2D/.test(e.type);
    const o = pt(a[2]);
    const s = num(a[3], 1) || 1;
    let x, y, z;
    if (twoD) {
      const A1 = a[0] ? dirOf(a[0], null) : null, A2 = a[1] ? dirOf(a[1], null) : null;
      if (A1) { x = [A1[0], A1[1], 0]; y = [-A1[1], A1[0], 0]; if (A2 && dot(A2, y) < 0) y = mulS(y, -1); }
      else if (A2) { y = [A2[0], A2[1], 0]; x = [A2[1], -A2[0], 0]; }
      else { x = [1, 0, 0]; y = [0, 1, 0]; }
      z = [0, 0, 1];
    } else {
      z = a[4] ? dirOf(a[4], [0, 0, 1]) : [0, 0, 1];
      x = firstProj(z, a[0] ? dirOf(a[0], null) : null);
      const v = a[1] ? dirOf(a[1], [0, 1, 0]) : [0, 1, 0];
      y = norm(sub(sub(v, mulS(z, dot(v, z))), mulS(x, dot(v, x))));
      if (!len(y)) y = cross(z, x);
    }
    const nonUniform = /NONUNIFORM/.test(e.type);
    const s2 = nonUniform ? num(a[twoD ? 4 : 5], s) || s : s;
    const s3 = nonUniform && !twoD ? num(a[6], s) || s : s;
    return basis(mulS(x, s), mulS(y, s2), mulS(z, s3), o);
  };

  // ── curves: points along them (2D or 3D) in their own frame; a closed curve without its first point again ──
  const N_CIRCLE = 24;
  const arcPts = (c, r, a0, a1, m = I4(), r2 = r) => {
    const span = a1 - a0;
    const n = Math.max(2, Math.ceil(Math.abs(span) / ((2 * Math.PI) / N_CIRCLE)));
    const out = [];
    for (let k = 0; k <= n; k++) { const t = a0 + (span * k) / n; out.push(ap(m, [c[0] + r * Math.cos(t), c[1] + r2 * Math.sin(t), 0])); }
    return out;
  };
  const curve = (r, depth = 0) => {
    const e = get(r);
    if (!e || depth > 16) return [];
    const a = e.args;
    switch (e.type) {
      case 'IFCPOLYLINE': return (a[0] || []).map((q) => pt(q));
      case 'IFCINDEXEDPOLYCURVE': {
        const list = get(a[0]);
        const P = (list?.args?.[0] || []).map((c) => [Number(c[0]) || 0, Number(c[1]) || 0, Number(c[2]) || 0]);
        const segs = a[1];
        if (!Array.isArray(segs) || !segs.length) return P;
        const out = [];
        const push = (q) => { if (!out.length || len(sub(out[out.length - 1], q)) > 1e-12) out.push(q); };
        for (const s of segs) {
          const idx = (Array.isArray(s?.value) ? s.value : []).map((k) => P[k - 1]).filter(Boolean);
          if (/ARC/.test(s?.type || '') && idx.length === 3) {
            // (the circle through three points, the way round that passes the middle one)
            const [p1, p2, p3] = idx;
            const ax = p2[0] - p1[0], ay = p2[1] - p1[1], bx = p3[0] - p1[0], by = p3[1] - p1[1];
            const dd = 2 * (ax * by - ay * bx);
            if (Math.abs(dd) < 1e-12) { idx.forEach(push); continue; }
            const ux = (by * (ax * ax + ay * ay) - ay * (bx * bx + by * by)) / dd, uy = (ax * (bx * bx + by * by) - bx * (ax * ax + ay * ay)) / dd;
            const cc = [p1[0] + ux, p1[1] + uy], rr = Math.hypot(ux, uy);
            const ang = (q) => Math.atan2(q[1] - cc[1], q[0] - cc[0]);
            const t0 = ang(p1), ccw = (x) => ((x - t0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
            let span = ccw(ang(p3));
            if (ccw(ang(p2)) > span) span -= 2 * Math.PI;
            const z = p1[2] || 0;
            arcPts(cc, rr, t0, t0 + span).forEach((q) => push([q[0], q[1], z]));
          } else idx.forEach(push);
        }
        return out;
      }
      case 'IFCCOMPOSITECURVE': case 'IFCCOMPOSITECURVEONSURFACE': case 'IFCGRADIENTCURVE': case 'IFCSEGMENTEDREFERENCECURVE': {
        const out = [];
        for (const sr of a[0] || []) {
          const s = get(sr);
          if (!s) continue;
          let q = curve(/COMPOSITECURVESEGMENT$/.test(s.type) ? s.args[2] : sr, depth + 1);
          if (/COMPOSITECURVESEGMENT$/.test(s.type) && s.args[1]?.enum === 'F') q = q.slice().reverse();
          for (const x of q) if (!out.length || len(sub(out[out.length - 1], x)) > 1e-12) out.push(x);
        }
        return out;
      }
      case 'IFCCIRCLE': case 'IFCELLIPSE': {
        const m = axis2(a[0]);
        const r1 = num(a[1]), r2 = e.type === 'IFCELLIPSE' ? num(a[2]) : r1;
        return arcPts([0, 0], r1, 0, 2 * Math.PI, m, r2).slice(0, -1);
      }
      case 'IFCTRIMMEDCURVE': {
        const b = get(a[0]);
        const sense = a[3]?.enum !== 'F';
        const trim = (list) => {
          const out = {};
          for (const t of list || []) {
            if (t && typeof t === 'object' && 'ref' in t) out.point = pt(t);
            else if (t && typeof t === 'object' && /PARAMETERVALUE/.test(t.type || '')) out.param = num(t.value);
            else if (typeof t === 'number') out.param = t;
          }
          return out;
        };
        const T1 = trim(a[1]), T2 = trim(a[2]);
        const byPoint = a[4]?.enum === 'CARTESIAN';
        if (b?.type === 'IFCCIRCLE' || b?.type === 'IFCELLIPSE') {
          const m = axis2(b.args[0]);
          const r1 = num(b.args[1]), r2 = b.type === 'IFCELLIPSE' ? num(b.args[2]) : r1;
          const inv = (q) => { const d = sub(q, [m[12], m[13], m[14]]); return Math.atan2(dot(d, [m[4], m[5], m[6]]) / (r2 || 1), dot(d, [m[0], m[1], m[2]]) / (r1 || 1)); };
          const angOf = (T) => (T.param != null && !(byPoint && T.point) ? T.param * angleK : T.point ? inv(T.point) : 0);
          const a0 = angOf(T1);
          let a1 = angOf(T2);
          if (sense) { while (a1 <= a0 + 1e-12) a1 += 2 * Math.PI; while (a1 > a0 + 2 * Math.PI + 1e-12) a1 -= 2 * Math.PI; }
          else { while (a1 >= a0 - 1e-12) a1 -= 2 * Math.PI; while (a1 < a0 - 2 * Math.PI - 1e-12) a1 += 2 * Math.PI; }
          return arcPts([0, 0], r1, a0, a1, m, r2);
        }
        if (b?.type === 'IFCLINE') {
          const p0 = pt(b.args[0]);
          const vec = get(b.args[1]);
          const d = vec ? mulS(dirOf(vec.args[0], [1, 0, 0]), num(vec.args[1], 1)) : [1, 0, 0];
          const at = (T) => (T.point && (byPoint || T.param == null) ? T.point : add(p0, mulS(d, T.param ?? 0)));
          return sense ? [at(T1), at(T2)] : [at(T1), at(T2)];
        }
        // (another basis curve trimmed: the whole of it, its ends the trims' points when given)
        const q = curve(a[0], depth + 1);
        if (T1.point && T2.point) return [T1.point, ...q.slice(1, -1), T2.point];
        return q;
      }
      case 'IFCLINE': return [pt(a[0])];
      case 'IFCOFFSETCURVE2D': case 'IFCOFFSETCURVE3D': case 'IFCOFFSETCURVE': return curve(a[0], depth + 1);
      default: return [];
    }
  };

  // ── profiles: [{ outer: [[x, y]...], holes: [...], open? }] in the solid's frame, rings cleaned ──
  const ring = (rr, r2 = rr, n = N_CIRCLE) => Array.from({ length: n }, (_, k) => [rr * Math.cos((2 * Math.PI * k) / n), r2 * Math.sin((2 * Math.PI * k) / n)]);
  const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const rounded = (w, h, r) => {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    if (r < 1e-9) return rect(w, h);
    const out = [];
    for (const [cx, cy, a0] of [[w / 2 - r, -h / 2 + r, -Math.PI / 2], [w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI]]) {
      for (let k = 0; k <= 4; k++) { const t = a0 + (Math.PI / 2) * (k / 4); out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
    }
    return out;
  };
  const centred = (P) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of P) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    return P.map((q) => [q[0] - (x0 + x1) / 2, q[1] - (y0 + y1) / 2]);
  };
  const clean = (P) => {
    const out = [];
    for (const q of P) if (q && Number.isFinite(q[0]) && Number.isFinite(q[1]) && (!out.length || !near2(out[out.length - 1], q))) out.push([q[0], q[1]]);
    while (out.length > 2 && near2(out[0], out[out.length - 1])) out.pop();
    return out;
  };
  const profile = (r, depth = 0) => {
    const e = get(r);
    if (!e || depth > 8) return [];
    const a = e.args;
    const pos = (k) => (a[k] ? axis2(a[k]) : I4());
    const place = (shapes, m) => shapes.map((s) => ({ ...s, outer: s.outer.map((q) => ap(m, q).slice(0, 2)), holes: s.holes.map((h) => h.map((q) => ap(m, q).slice(0, 2))) }));
    const one = (outer, holes = []) => {
      const o = clean(outer);
      return o.length >= 3 ? [{ outer: o, holes: holes.map(clean).filter((h) => h.length >= 3) }] : [];
    };
    switch (e.type) {
      case 'IFCRECTANGLEPROFILEDEF': return place(one(rect(num(a[3]), num(a[4]))), pos(2));
      case 'IFCROUNDEDRECTANGLEPROFILEDEF': return place(one(rounded(num(a[3]), num(a[4]), num(a[5]))), pos(2));
      case 'IFCRECTANGLEHOLLOWPROFILEDEF': {
        const w = num(a[3]), h = num(a[4]), t = num(a[5]);
        return place(one(rounded(w, h, num(a[7])), t > 0 && t * 2 < Math.min(w, h) ? [rounded(w - 2 * t, h - 2 * t, num(a[6]))] : []), pos(2));
      }
      case 'IFCCIRCLEPROFILEDEF': return place(one(ring(num(a[3]))), pos(2));
      case 'IFCCIRCLEHOLLOWPROFILEDEF': { const rr = num(a[3]), t = num(a[4]); return place(one(ring(rr), t > 0 && t < rr ? [ring(rr - t)] : []), pos(2)); }
      case 'IFCELLIPSEPROFILEDEF': return place(one(ring(num(a[3]), num(a[4]))), pos(2));
      case 'IFCTRAPEZIUMPROFILEDEF': {
        const b = num(a[3]), t = num(a[4]), h = num(a[5]), off = num(a[6]);
        return place(one([[-b / 2, -h / 2], [b / 2, -h / 2], [-b / 2 + off + t, h / 2], [-b / 2 + off, h / 2]]), pos(2));
      }
      case 'IFCISHAPEPROFILEDEF': {
        const b = num(a[3]), d = num(a[4]), tw = num(a[5]), tf = num(a[6]);
        return place(one([[-b / 2, -d / 2], [b / 2, -d / 2], [b / 2, -d / 2 + tf], [tw / 2, -d / 2 + tf], [tw / 2, d / 2 - tf], [b / 2, d / 2 - tf], [b / 2, d / 2], [-b / 2, d / 2], [-b / 2, d / 2 - tf], [-tw / 2, d / 2 - tf], [-tw / 2, -d / 2 + tf], [-b / 2, -d / 2 + tf]]), pos(2));
      }
      case 'IFCASYMMETRICISHAPEPROFILEDEF': {
        const bb = num(a[3]), d = num(a[4]), tw = num(a[5]), tfb = num(a[6]), bt = num(a[8], bb) || bb, tft = num(a[9], tfb) || tfb;
        return place(one(centred([[-bb / 2, 0], [bb / 2, 0], [bb / 2, tfb], [tw / 2, tfb], [tw / 2, d - tft], [bt / 2, d - tft], [bt / 2, d], [-bt / 2, d], [-bt / 2, d - tft], [-tw / 2, d - tft], [-tw / 2, tfb], [-bb / 2, tfb]])), pos(2));
      }
      case 'IFCLSHAPEPROFILEDEF': {
        const d = num(a[3]), b = num(a[4], d) || d, t = num(a[5]);
        return place(one(centred([[0, 0], [b, 0], [b, t], [t, t], [t, d], [0, d]])), pos(2));
      }
      case 'IFCTSHAPEPROFILEDEF': {
        const d = num(a[3]), bf = num(a[4]), tw = num(a[5]), tf = num(a[6]);
        return place(one(centred([[-tw / 2, 0], [tw / 2, 0], [tw / 2, d - tf], [bf / 2, d - tf], [bf / 2, d], [-bf / 2, d], [-bf / 2, d - tf], [-tw / 2, d - tf]])), pos(2));
      }
      case 'IFCUSHAPEPROFILEDEF': {
        const d = num(a[3]), bf = num(a[4]), tw = num(a[5]), tf = num(a[6]);
        return place(one(centred([[0, 0], [bf, 0], [bf, tf], [tw, tf], [tw, d - tf], [bf, d - tf], [bf, d], [0, d]])), pos(2));
      }
      case 'IFCCSHAPEPROFILEDEF': {
        const d = num(a[3]), b = num(a[4]), t = num(a[5]), g = Math.min(num(a[6]), d / 2);
        if (!(g > t)) return place(one(centred([[0, 0], [b, 0], [b, t], [t, t], [t, d - t], [b, d - t], [b, d], [0, d]])), pos(2));
        return place(one(centred([[0, 0], [b, 0], [b, g], [b - t, g], [b - t, t], [t, t], [t, d - t], [b - t, d - t], [b - t, d - g], [b, d - g], [b, d], [0, d]])), pos(2));
      }
      case 'IFCZSHAPEPROFILEDEF': {
        const d = num(a[3]), bf = num(a[4]), tw = num(a[5]), tf = num(a[6]);
        return place(one(centred([[-bf + tw / 2, 0], [tw / 2, 0], [tw / 2, d - tf], [bf - tw / 2, d - tf], [bf - tw / 2, d], [-tw / 2, d], [-tw / 2, tf], [-bf + tw / 2, tf]])), pos(2));
      }
      case 'IFCARBITRARYCLOSEDPROFILEDEF': return one(curve(a[2]));
      case 'IFCARBITRARYPROFILEDEFWITHVOIDS': return one(curve(a[2]), (a[3] || []).map((h) => curve(h)));
      case 'IFCARBITRARYOPENPROFILEDEF': {
        // (an open curve: the surface it sweeps)
        const P = clean(curve(a[2]));
        return P.length >= 2 ? [{ outer: P, holes: [], open: true }] : [];
      }
      case 'IFCCENTERLINEPROFILEDEF': {
        // (a curve with a thickness: the strip either side of it)
        const P = clean(curve(a[2]));
        const t = num(a[3]);
        if (P.length < 2 || !(t > 0)) return P.length >= 2 ? [{ outer: P, holes: [], open: true }] : [];
        const left = [], right = [];
        P.forEach((q, k) => {
          const pa = P[Math.max(0, k - 1)], pb = P[Math.min(P.length - 1, k + 1)];
          const dx = pb[0] - pa[0], dy = pb[1] - pa[1], l = Math.hypot(dx, dy) || 1;
          left.push([q[0] - (dy / l) * (t / 2), q[1] + (dx / l) * (t / 2)]);
          right.push([q[0] + (dy / l) * (t / 2), q[1] - (dx / l) * (t / 2)]);
        });
        return one([...left, ...right.reverse()]);
      }
      case 'IFCDERIVEDPROFILEDEF': return place(profile(a[2], depth + 1), operator(get(a[3])));
      case 'IFCMIRROREDPROFILEDEF': return place(profile(a[2], depth + 1), basis([-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]));
      case 'IFCCOMPOSITEPROFILEDEF': return (a[2] || []).flatMap((p) => profile(p, depth + 1));
      default: return [];
    }
  };

  // ── solids and surfaces into a mesh (m: the item's frame to the model's coordinates) ──
  const approx = new Set();
  /** A closed solid made into its own mesh, turned the right way out (its faces outward), then added. */
  const solid = (mesh, fn) => { const t = new Mesh(); fn(t); if (t.volume() < 0) t.flip(); mesh.append(t); };
  const extrude = (mesh, shapes, m, dirv, depthV) => {
    const top = mulS(dirv, depthV);
    const at = (q, up) => ap(m, up ? add([q[0], q[1], 0], top) : [q[0], q[1], 0]);
    for (const s of shapes) {
      if (s.open) { mesh.band(s.outer.map((q) => at(q, false)), s.outer.map((q) => at(q, true)), false); continue; }
      solid(mesh, (t) => {
        const rings = [s.outer, ...s.holes];
        const all = rings.flat();
        const { keep, faces } = triangulate(rings);
        if (!keep.length) return;
        const ib = new Map(), it = new Map();
        const vb = (g) => { if (!ib.has(g)) ib.set(g, t.vert(at(all[g], false))); return ib.get(g); };
        const vt = (g) => { if (!it.has(g)) it.set(g, t.vert(at(all[g], true))); return it.get(g); };
        for (const f of faces) { t.tri(vb(f[0]), vb(f[2]), vb(f[1])); t.tri(vt(f[0]), vt(f[1]), vt(f[2])); }
        // (the sides: the outer ring counter-clockwise, the holes clockwise, so every side faces out)
        keep.forEach((ids, k) => {
          let R = ids.map((g) => all[g]);
          if ((k === 0) !== (area2(R) > 0)) R = R.slice().reverse();
          t.band(R.map((q) => at(q, false)), R.map((q) => at(q, true)), true);
        });
      });
    }
  };
  const box = (mesh, m, x, y, z, o = [0, 0, 0]) => extrude(mesh, [{ outer: [[o[0], o[1]], [o[0] + x, o[1]], [o[0] + x, o[1] + y], [o[0], o[1] + y]], holes: [] }], mul4(m, basis([1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, o[2]])), [0, 0, 1], z);
  /** A profile along a path: a ring square to the path at each of its points (stretched onto the mitre at a bend). */
  const sweepAlong = (mesh, path, outline, m, fixedX = null) => {
    const P = path.filter((q, k) => k === 0 || len(sub(q, path[k - 1])) > 1e-9);
    if (P.length < 2 || outline.length < 3) return;
    solid(mesh, (t) => {
      const rings = [];
      let prevX = null;
      for (let k = 0; k < P.length; k++) {
        const tIn = k > 0 ? norm(sub(P[k], P[k - 1])) : null, tOut = k + 1 < P.length ? norm(sub(P[k + 1], P[k])) : null;
        const tg = norm(tIn && tOut ? add(tIn, tOut) : (tIn || tOut));
        let x = fixedX ? norm(sub(fixedX, mulS(tg, dot(fixedX, tg)))) : prevX ? norm(sub(prevX, mulS(tg, dot(prevX, tg)))) : null;
        if (!x || !len(x)) x = norm(Math.abs(tg[2]) < 0.9 ? cross([0, 0, 1], tg) : cross(tg, [1, 0, 0]));
        prevX = x;
        const y = cross(tg, x);
        const stretch = tIn && tOut ? 1 / Math.max(0.2, dot(tg, tIn)) : 1;
        rings.push(outline.map((q) => {
          // (only the part of the ring across the bend is stretched)
          const off = add(mulS(x, q[0]), mulS(y, q[1]));
          const bend = tIn && tOut ? norm(sub(tOut, tIn)) : null;
          const along = bend && len(bend) ? dot(off, bend) : 0;
          return ap(m, add(P[k], bend && len(bend) ? add(off, mulS(bend, along * (stretch - 1))) : off));
        }));
      }
      for (let k = 0; k + 1 < rings.length; k++) t.band(rings[k], rings[k + 1], true);
      polygon3(t, rings[0].slice().reverse());
      polygon3(t, rings[rings.length - 1]);
    });
  };
  /** What an item is made of, as convex solids to cut out ({ planes, lo, hi }). */
  const convexPieces = (r, m, depth = 0) => {
    const e = get(r);
    if (!e || depth > 8) return [];
    const a = e.args;
    switch (e.type) {
      case 'IFCEXTRUDEDAREASOLID': case 'IFCEXTRUDEDAREASOLIDTAPERED': {
        const mm = mul4(m, axis2(a[1]));
        const top = mulS(dirOf(a[2], [0, 0, 1]), num(a[3]));
        if (e.type === 'IFCEXTRUDEDAREASOLIDTAPERED') approx.add('void');
        return profile(a[0]).filter((s) => !s.open).flatMap((s) => convexParts(s).map((poly) => prism(poly, mm, top)));
      }
      case 'IFCMAPPEDITEM': {
        const map = get(a[0]);
        const mm = mul4(mul4(m, operator(get(a[1]))), map ? axis2(map.args[0]) : I4());
        return (get(map?.args?.[1])?.args?.[3] || []).flatMap((r2) => convexPieces(r2, mm, depth + 1));
      }
      case 'IFCBOOLEANRESULT': case 'IFCBOOLEANCLIPPINGRESULT':
        if (a[0]?.enum === 'UNION') return [...convexPieces(a[1], m, depth + 1), ...convexPieces(a[2], m, depth + 1)];
        approx.add('void');
        return convexPieces(a[1], m, depth + 1);
      case 'IFCCSGSOLID': return convexPieces(a[0], m, depth + 1);
      case 'IFCBLOCK': { const x = num(a[1]), y = num(a[2]); return [prism([[0, 0], [x, 0], [x, y], [0, y]], mul4(m, axis2(a[0])), [0, 0, num(a[3])])]; }
      case 'IFCRIGHTCIRCULARCYLINDER': return [prism(ring(num(a[2])), mul4(m, axis2(a[0])), [0, 0, num(a[1])])];
      default: {
        // (any other shape: the box of it, in its own frame)
        const t = new Mesh();
        const was = new Set(approx);
        item(t, r, I4(), depth + 1);
        approx.clear(); was.forEach((x) => approx.add(x));
        if (!t.p.length) return [];
        approx.add('void');
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (let k = 0; k < t.p.length; k += 3) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], t.p[k + j]); hi[j] = Math.max(hi[j], t.p[k + j]); }
        return [prism([[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]], mul4(m, basis([1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, lo[2]])), [0, 0, hi[2] - lo[2]])];
      }
    }
  };
  /** Each face of a shell, its loops placed. */
  const shell = (mesh, sh, m) => {
    for (const fr of sh?.args?.[0] || []) {
      const f = get(fr);
      if (!f) continue;
      let outer = null;
      const holes = [];
      for (const br of f.args[0] || []) {
        const b = get(br);
        const loop = get(b?.args?.[0]);
        if (!loop) continue;
        let P = null;
        if (loop.type === 'IFCPOLYLOOP') P = (loop.args[0] || []).map((q) => ap(m, pt(q)));
        else if (loop.type === 'IFCEDGELOOP') {
          // (straight edges: their start points)
          P = [];
          for (const oe of loop.args[0] || []) {
            const o = get(oe), ec = get(o?.args?.[2]);
            if (!ec) continue;
            const fwd = (o.args[3]?.enum !== 'F') === (ec.args[3]?.enum !== 'F');
            const v = get(fwd ? ec.args[0] : ec.args[1]);
            if (v) P.push(ap(m, pt(v.args[0])));
          }
        }
        if (!P || P.length < 3) continue;
        if (b.args[1]?.enum === 'F') P = P.reverse();
        if (b.type === 'IFCFACEOUTERBOUND' || (!outer && !holes.length && b.type !== 'IFCFACEBOUND')) outer = P; else holes.push(P);
      }
      if (!outer && holes.length) {
        // (no outer bound said: the biggest loop is)
        holes.sort((x, y) => len(newell(y).map((v, j) => v)) - len(newell(x)) || 0);
        let best = 0, bestA = -1;
        holes.forEach((h, k) => { const n = newell(h); const u = norm(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0])), v = cross(n, u); const A = Math.abs(area2(h.map((q) => [dot(q, u), dot(q, v)]))); if (A > bestA) { bestA = A; best = k; } });
        outer = holes.splice(best, 1)[0];
      }
      if (outer) polygon3(mesh, outer, holes);
    }
  };
  /** What it cannot read: the box of the points under it. */
  const boxOf = (mesh, r, m) => {
    const P = [];
    const seen = new Set();
    const visit = (x, depth = 0) => {
      const e = get(x);
      if (!e || depth > 16 || seen.has(e.id)) return;
      seen.add(e.id);
      if (/CONTEXT|STYLE|PRESENTATION|COLOUR|DIRECTION|AXIS|PLACEMENT$/.test(e.type)) return;
      if (e.type === 'IFCCARTESIANPOINT') { P.push(ap(m, pt(x))); return; }
      if (e.type === 'IFCCARTESIANPOINTLIST3D' || e.type === 'IFCCARTESIANPOINTLIST2D') { for (const c of e.args[0] || []) P.push(ap(m, [Number(c[0]) || 0, Number(c[1]) || 0, Number(c[2]) || 0])); return; }
      for (const v of e.args || []) (Array.isArray(v) ? v.flat(4) : [v]).forEach((y) => { if (y && typeof y === 'object' && 'ref' in y) visit(y, depth + 1); });
    };
    visit(r);
    if (!P.length) return;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const q of P) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], q[j]); hi[j] = Math.max(hi[j], q[j]); }
    box(mesh, I4(), Math.max(hi[0] - lo[0], tol), Math.max(hi[1] - lo[1], tol), Math.max(hi[2] - lo[2], tol), lo);
    approx.add('box');
  };
  const IGNORED = /CURVE$|POLYLINE$|POLYLOOP$|POINT$|POINTLIST|TEXT|ANNOTATION|FILLAREA|GEOMETRICSET$|GEOMETRICCURVESET$|^IFCCIRCLE$|^IFCLINE$|^IFCELLIPSE$|HATCH|SYMBOL|DIMENSION/;
  /** An item of a representation into the mesh. */
  const item = (mesh, r, m, depth = 0) => {
    const e = get(r);
    if (!e || depth > 12) return;
    const a = e.args;
    switch (e.type) {
      case 'IFCEXTRUDEDAREASOLID': {
        const shapes = profile(a[0]);
        if (!shapes.length) { boxOf(mesh, r, m); return; }
        extrude(mesh, shapes, mul4(m, axis2(a[1])), dirOf(a[2], [0, 0, 1]), num(a[3]));
        return;
      }
      case 'IFCEXTRUDEDAREASOLIDTAPERED': {
        const s0 = profile(a[0]), s1 = profile(a[4]);
        const mm = mul4(m, axis2(a[1])), top = mulS(dirOf(a[2], [0, 0, 1]), num(a[3]));
        if (s0.length === 1 && s1.length === 1 && !s0[0].holes.length && s0[0].outer.length === s1[0].outer.length) {
          solid(mesh, (t) => {
            const A = s0[0].outer.map((q) => ap(mm, [q[0], q[1], 0])), B = s1[0].outer.map((q) => ap(mm, add([q[0], q[1], 0], top)));
            t.band(A, B, true); polygon3(t, A.slice().reverse()); polygon3(t, B);
          });
        } else if (s0.length) extrude(mesh, s0, mm, dirOf(a[2], [0, 0, 1]), num(a[3]));
        else boxOf(mesh, r, m);
        return;
      }
      case 'IFCREVOLVEDAREASOLID': case 'IFCREVOLVEDAREASOLIDTAPERED': {
        const shapes = profile(a[0]);
        if (!shapes.length) { boxOf(mesh, r, m); return; }
        const mm = mul4(m, axis2(a[1]));
        const ax = get(a[2]);
        const A = ax ? pt(ax.args[0]) : [0, 0, 0], D = ax ? dirOf(ax.args[1], [0, 0, 1]) : [0, 0, 1];
        const ang = num(a[3]) * angleK;
        const n = Math.max(4, Math.ceil(Math.abs(ang) / (Math.PI / 12)));
        const turn = (q, t) => { const v = sub(q, A), c = Math.cos(t), s = Math.sin(t); return add(A, add(add(mulS(v, c), mulS(cross(D, v), s)), mulS(D, dot(D, v) * (1 - c)))); };
        const whole = Math.abs(ang) >= 2 * Math.PI - 1e-6;
        for (const sh of shapes) {
          if (sh.open) continue;
          solid(mesh, (t) => {
            for (const R of [sh.outer, ...sh.holes]) {
              const P = R.map((q) => [q[0], q[1], 0]);
              const rings = Array.from({ length: n + 1 }, (_, k) => P.map((q) => ap(mm, turn(q, (ang * k) / n))));
              for (let k = 0; k < n; k++) t.band(rings[k], rings[k + 1], true);
            }
            if (!whole) {
              const cap = (k) => [sh.outer, ...sh.holes].map((R) => R.map((q) => ap(mm, turn([q[0], q[1], 0], (ang * k) / n))));
              const c0 = cap(0), c1 = cap(n);
              polygon3(t, c0[0].slice().reverse(), c0.slice(1).map((h) => h.slice().reverse()));
              polygon3(t, c1[0], c1.slice(1));
            }
          });
        }
        return;
      }
      case 'IFCSWEPTDISKSOLID': case 'IFCSWEPTDISKSOLIDPOLYGONAL': {
        const path = curve(a[0]);
        const rr = num(a[1]);
        if (path.length < 2 || !(rr > 0)) { boxOf(mesh, r, m); return; }
        sweepAlong(mesh, path, ring(rr, rr, 16), m);
        return;
      }
      case 'IFCSURFACECURVESWEPTAREASOLID': case 'IFCFIXEDREFERENCESWEPTAREASOLID': case 'IFCDIRECTRIXCURVESWEPTAREASOLID': case 'IFCSECTIONEDSOLIDHORIZONTAL': {
        const shapes = profile(a[0]);
        const mm = mul4(m, axis2(a[1]));
        const path = curve(a[2]);
        const fixed = e.type === 'IFCFIXEDREFERENCESWEPTAREASOLID' ? dirOf(a[5], null) : null;
        if (!shapes.length || path.length < 2) { boxOf(mesh, r, m); return; }
        for (const sh of shapes) if (!sh.open) sweepAlong(mesh, path, sh.outer, mm, fixed);
        return;
      }
      case 'IFCFACETEDBREP': case 'IFCFACETEDBREPWITHVOIDS': solid(mesh, (t) => shell(t, get(a[0]), m)); return;
      case 'IFCADVANCEDBREP': case 'IFCADVANCEDBREPWITHVOIDS': boxOf(mesh, r, m); return;
      case 'IFCCLOSEDSHELL': solid(mesh, (t) => shell(t, e, m)); return;
      case 'IFCOPENSHELL': case 'IFCCONNECTEDFACESET': shell(mesh, e, m); return;
      case 'IFCSHELLBASEDSURFACEMODEL': case 'IFCFACEBASEDSURFACEMODEL': for (const s of a[0] || []) shell(mesh, get(s), m); return;
      case 'IFCTRIANGULATEDFACESET': case 'IFCTRIANGULATEDIRREGULARNETWORK': {
        const fill = (t) => {
          const P = (get(a[0])?.args?.[0] || []).map((c) => ap(m, [Number(c[0]) || 0, Number(c[1]) || 0, Number(c[2]) || 0]));
          const pn = Array.isArray(a[4]) && a[4].length ? a[4] : null;
          const ids = P.map((q) => t.vert(q));
          const at = (k) => ids[(pn ? pn[k - 1] : k) - 1];
          for (const tr of a[3] || []) if (Array.isArray(tr) && tr.length === 3) { const x = at(tr[0]), y = at(tr[1]), z = at(tr[2]); if (x != null && y != null && z != null) t.tri(x, y, z); }
        };
        if (a[2]?.enum === 'T') solid(mesh, fill); else fill(mesh);
        return;
      }
      case 'IFCPOLYGONALFACESET': {
        const fill = (t) => {
          const P = (get(a[0])?.args?.[0] || []).map((c) => ap(m, [Number(c[0]) || 0, Number(c[1]) || 0, Number(c[2]) || 0]));
          const pn = Array.isArray(a[3]) && a[3].length ? a[3] : null;
          const at = (k) => P[(pn ? pn[k - 1] : k) - 1];
          for (const fr of a[2] || []) {
            const f = get(fr);
            if (!f) continue;
            const outer = (f.args[0] || []).map(at).filter(Boolean);
            const holes = f.type === 'IFCINDEXEDPOLYGONALFACEWITHVOIDS' ? (f.args[1] || []).map((h) => h.map(at).filter(Boolean)) : [];
            polygon3(t, outer, holes);
          }
        };
        if (a[1]?.enum === 'T') solid(mesh, fill); else fill(mesh);
        return;
      }
      case 'IFCMAPPEDITEM': {
        const map = get(a[0]);
        const mm = mul4(mul4(m, operator(get(a[1]))), map ? axis2(map.args[0]) : I4());
        for (const r2 of get(map?.args?.[1])?.args?.[3] || []) item(mesh, r2, mm, depth + 1);
        return;
      }
      case 'IFCBOOLEANRESULT': case 'IFCBOOLEANCLIPPINGRESULT': {
        const op = a[0]?.enum;
        const first = new Mesh();
        item(first, a[1], m, depth + 1);
        if (op === 'UNION') item(first, a[2], m, depth + 1);
        else if (op === 'DIFFERENCE') {
          const h = get(a[2]);
          if (h?.type === 'IFCHALFSPACESOLID' || h?.type === 'IFCBOXEDHALFSPACE' || h?.type === 'IFCPOLYGONALBOUNDEDHALFSPACE') {
            const plane = get(h.args[0]);
            const pm = mul4(m, axis2(plane?.args?.[0]));
            const o = [pm[12], pm[13], pm[14]], n = norm([pm[8], pm[9], pm[10]]);
            // (AgreementFlag true: the plane's normal points away from the half space - the side taken off is behind it)
            const keepSide = h.args[1]?.enum === 'F' ? mulS(n, -1) : n;
            if (h.type === 'IFCPOLYGONALBOUNDEDHALFSPACE') {
              // (cut only inside its bounds, a prism of the boundary square to its position's plane: the half space and
              // each convex piece of the prism, a convex solid taken out)
              const bm = mul4(m, axis2(h.args[2]));
              const zd = norm([bm[8], bm[9], bm[10]]);
              const B = clean(curve(h.args[3]));
              for (const poly of B.length >= 3 ? convexParts({ outer: B, holes: [] }) : []) {
                const W = poly.map((q) => ap(bm, [q[0], q[1], 0]));
                const c = mulS(W.reduce((x, q) => add(x, q), [0, 0, 0]), 1 / W.length);
                const planes = [{ o, n: keepSide }];
                for (let k = 0; k < W.length; k++) {
                  let nn = norm(cross(sub(W[(k + 1) % W.length], W[k]), zd));
                  if (!len(nn)) continue;
                  if (dot(sub(c, W[k]), nn) > 0) nn = mulS(nn, -1);
                  planes.push({ o: W[k], n: nn });
                }
                cutOut(first, { planes, lo: [-Infinity, -Infinity, -Infinity], hi: [Infinity, Infinity, Infinity] }, tol);
              }
            } else clipMesh(first, o, keepSide, tol);
          } else if (h) {
            for (const piece of convexPieces(a[2], m, depth + 1)) cutOut(first, piece, tol);
          }
        } else if (op === 'INTERSECTION') approx.add('clip');
        mesh.append(first);
        return;
      }
      case 'IFCCSGSOLID': item(mesh, a[0], m, depth + 1); return;
      case 'IFCBLOCK': box(mesh, mul4(m, axis2(a[0])), num(a[1]), num(a[2]), num(a[3])); return;
      case 'IFCRECTANGULARPYRAMID': {
        const mm = mul4(m, axis2(a[0]));
        const x = num(a[1]), y = num(a[2]), hh = num(a[3]);
        solid(mesh, (t) => {
          const B = [[0, 0, 0], [x, 0, 0], [x, y, 0], [0, y, 0]].map((q) => ap(mm, q)), tip = ap(mm, [x / 2, y / 2, hh]);
          polygon3(t, B.slice().reverse());
          for (let k = 0; k < 4; k++) polygon3(t, [B[k], B[(k + 1) % 4], tip]);
        });
        return;
      }
      case 'IFCRIGHTCIRCULARCYLINDER': extrude(mesh, [{ outer: ring(num(a[2])), holes: [] }], mul4(m, axis2(a[0])), [0, 0, 1], num(a[1])); return;
      case 'IFCRIGHTCIRCULARCONE': {
        const mm = mul4(m, axis2(a[0]));
        solid(mesh, (t) => {
          const B = ring(num(a[2])).map((q) => ap(mm, [q[0], q[1], 0])), tip = ap(mm, [0, 0, num(a[1])]);
          polygon3(t, B.slice().reverse());
          for (let k = 0; k < B.length; k++) polygon3(t, [B[k], B[(k + 1) % B.length], tip]);
        });
        return;
      }
      case 'IFCSPHERE': {
        const mm = mul4(m, axis2(a[0]));
        const rr = num(a[1]), n = 12, seg = 16;
        solid(mesh, (t) => {
          const rings = [];
          for (let k = 1; k < n; k++) { const ph = (Math.PI * k) / n; rings.push(ring(rr * Math.sin(ph), rr * Math.sin(ph), seg).map((q) => ap(mm, [q[0], q[1], rr * Math.cos(ph)]))); }
          for (let k = 0; k + 1 < rings.length; k++) t.band(rings[k], rings[k + 1], true);
          const top = ap(mm, [0, 0, rr]), bot = ap(mm, [0, 0, -rr]), L = rings[rings.length - 1];
          for (let k = 0; k < seg; k++) { polygon3(t, [rings[0][k], top, rings[0][(k + 1) % seg]]); polygon3(t, [L[(k + 1) % seg], bot, L[k]]); }
        });
        return;
      }
      case 'IFCBOUNDINGBOX': box(mesh, m, num(a[1]), num(a[2]), num(a[3]), pt(a[0])); approx.add('box'); return;
      default:
        if (!IGNORED.test(e.type)) boxOf(mesh, r, m);
    }
  };

  // ── names, types, systems, storeys, openings ──
  const parentOf = new Map(), storeyOf = new Map(), typeOf = new Map(), systemsOf = new Map(), openingsOf = new Map();
  // (0.101.0) a duct's own properties and its ports (a duct the Revit reader wrote as its box is drawn at its real size)
  const isDuct = (r) => E.get(r?.ref)?.type === 'IFCDUCTSEGMENT';
  const ductProps = new Map(), ductPorts = new Map();
  const portOf = (el, port) => { if (E.get(port)?.type !== 'IFCDISTRIBUTIONPORT') return; if (!ductPorts.has(el)) ductPorts.set(el, new Set()); ductPorts.get(el).add(port); };
  for (const e of E.values()) {
    const a = e.args;
    if (e.type === 'IFCRELDEFINESBYPROPERTIES' && (a[4] || []).some(isDuct)) {
      const set = get(a[5]);
      const list = set?.type === 'IFCPROPERTYSET' ? set.args[4] : set?.type === 'IFCELEMENTQUANTITY' ? set.args[5] : [];
      const vals = {};
      for (const r of list || []) { const p = get(r); const k = String(p?.args?.[0] || ''); const v = propValue(p); if (k && v !== null && !(k in vals)) vals[k] = v; }
      for (const r of a[4] || []) if (isDuct(r)) ductProps.set(r.ref, { ...vals, ...(ductProps.get(r.ref) || {}) });
    }
    if (e.type === 'IFCRELNESTS' && isDuct(a[4])) for (const r of a[5] || []) portOf(a[4].ref, r?.ref);
    if (e.type === 'IFCRELCONNECTSPORTTOELEMENT' && isDuct(a[5])) portOf(a[5].ref, a[4]?.ref);
    if (e.type === 'IFCRELAGGREGATES' || e.type === 'IFCRELNESTS') for (const r of a[5] || []) if (r?.ref != null && !parentOf.has(r.ref)) parentOf.set(r.ref, a[4]?.ref);
    if (e.type === 'IFCRELCONTAINEDINSPATIALSTRUCTURE') for (const r of a[4] || []) if (r?.ref != null) storeyOf.set(r.ref, a[5]?.ref ?? null);
    if (e.type === 'IFCRELDEFINESBYTYPE') { const t = get(a[5]); for (const r of a[4] || []) if (r?.ref != null) typeOf.set(r.ref, t); }
    if (e.type === 'IFCRELASSIGNSTOGROUP') {
      const g = get(a[6]);
      if (g && /SYSTEM$|CIRCUIT$/.test(g.type)) {
        const words = [g.args[2], g.args[5], g.args[6]?.enum].filter((x) => typeof x === 'string' && x).join(' ');
        for (const r of a[4] || []) if (r?.ref != null) { if (!systemsOf.has(r.ref)) systemsOf.set(r.ref, []); systemsOf.get(r.ref).push({ name: String(g.args[2] || ''), words }); }
      }
    }
    if (e.type === 'IFCRELVOIDSELEMENT') { const h = a[4]?.ref, o = a[5]?.ref; if (h != null && o != null) { if (!openingsOf.has(h)) openingsOf.set(h, []); openingsOf.get(h).push(o); } }
  }
  // (0.104.0) a wall's fire rating: Pset_WallCommon's FireRating (also "Fire Rating"), on the wall or on its type
  const isWall = (t) => t === 'IFCWALL' || t === 'IFCWALLSTANDARDCASE' || t === 'IFCWALLELEMENTEDCASE';
  const fireOf = new Map(), smokeOf = new Map();
  const fireIn = (setRef) => {
    const set = get(setRef);
    if (set?.type !== 'IFCPROPERTYSET') return null;
    for (const r of set.args[4] || []) {
      const p = get(r);
      const k = String(p?.args?.[0] || '').toLowerCase().replace(/[\s_]/g, '');
      if (k === 'firerating') { const v = propValue(p); if (v !== null && v !== '') return String(v); }
    }
    return null;
  };
  for (const e of E.values()) {
    if (e.type !== 'IFCRELDEFINESBYPROPERTIES') continue;
    const walls = (e.args[4] || []).filter((r) => isWall(E.get(r?.ref)?.type));
    if (!walls.length) continue;
    const v = fireIn(e.args[5]);
    if (v !== null) for (const r of walls) if (!fireOf.has(r.ref)) fireOf.set(r.ref, v);
  }
  const storeyId = (id) => {
    for (let k = 0, x = id; k < 32 && x != null; k++) {
      if (storeyOf.has(x)) {
        let s = storeyOf.get(x);
        // (contained in a space or a part of a storey: the storey above it)
        for (let j = 0; j < 8 && s != null && E.get(s)?.type !== 'IFCBUILDINGSTOREY'; j++) s = parentOf.get(s) ?? storeyOf.get(s);
        return E.get(s)?.type === 'IFCBUILDINGSTOREY' ? s : null;
      }
      x = parentOf.get(x);
    }
    return null;
  };
  const storeys = [];
  for (const e of E.values()) {
    if (e.type !== 'IFCBUILDINGSTOREY') continue;
    const z = e.args[5] ? ap(placement(e.args[5]), [0, 0, 0])[2] : num(e.args[9]);
    storeys.push({ id: e.id, name: String(e.args[2] || e.args[7] || `Level ${e.id}`), elev: z * inches });
  }
  storeys.sort((x, y) => x.elev - y.elev);

  // ── the body of a product (representations in order: Body, Facetation, any other, Box) ──
  const RANK = (x) => { const id = String(x.args[1] || ''); return id === 'Body' ? 0 : id === 'Facetation' ? 1 : /^Body/.test(id) ? 2 : /^(Axis|FootPrint|Annotation|Profile|Clearance|Reference|Lighting|Survey\w*|Plan\w*|CoG|Surface|Box)$/.test(id) ? (id === 'Box' ? 5 : 9) : 3; };
  const bodyOf = (prod, m) => {
    const rep = get(prod.args[6]);
    if (!rep || rep.type !== 'IFCPRODUCTDEFINITIONSHAPE') return null;
    const reps = (rep.args[2] || []).map(get).filter((x) => x && RANK(x) < 9).sort((x, y) => RANK(x) - RANK(y));
    for (const x of reps) {
      const mesh = new Mesh();
      approx.clear();
      for (const r of x.args[3] || []) {
        try { item(mesh, r, m); } catch (err) { warn(`#${prod.id} ${prod.type}: ${err.message}`); }
      }
      if (mesh.i.length) { if (RANK(x) === 5) approx.add('box'); return mesh; }
    }
    return reps.length ? new Mesh() : null;
  };

  /** A flat oval w across by d up, counter-clockwise: two half circles of the short side joined by flat sides. */
  const stadium = (w, d) => {
    const flip = d > w, long = Math.max(w, d), r = Math.min(w, d) / 2, s = (long - 2 * r) / 2;
    const pts = [];
    for (const [cx, t0] of [[s, -Math.PI / 2], [-s, Math.PI / 2]]) for (let k = 0; k <= 8; k++) { const t = t0 + (k * Math.PI) / 8; pts.push([cx + r * Math.cos(t), r * Math.sin(t)]); }
    return flip ? pts.map(([x, y]) => [-y, x]) : pts;
  };
  /** The duct's own words and numbers for rvtduct.js: { props, box, ports, length, said, own } or null (not a record's box). */
  const ductInput = (e, mesh) => {
    const props = ductProps.get(e.id) || {};
    if (!isRecordBox(props)) return null;
    const ft = inches / 12; // feet in a model unit
    const P = mesh.p;
    const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (let k = 0; k < P.length; k += 3) for (let j = 0; j < 3; j++) { box.min[j] = Math.min(box.min[j], P[k + j] * ft); box.max[j] = Math.max(box.max[j], P[k + j] * ft); }
    const ports = [...(ductPorts.get(e.id) || [])].map((id) => E.get(id)).filter((p) => p?.args?.[5]).map((p) => ({ p: ap(placement(p.args[5]), [0, 0, 0]).map((v) => v * ft), name: typeof p.args[2] === 'string' ? p.args[2] : '' }));
    const words = `${typeof e.args[2] === 'string' ? e.args[2] : ''} ${typeof e.args[4] === 'string' ? e.args[4] : ''}`;
    const said = revitShape(props, words);
    // its own size (as AlmostTakeoff's reader takes it: Size, Width / Height / Diameter, then the nominal ones)
    let own = parseSizeText(props.Size ?? props['Overall Size'], Math.abs(inches - 1 / 25.4) < 1e-9);
    if (!own) {
      const w = num(props.Width) * inches, d = num(props.Height) * inches, dia = num(props.Diameter) * inches;
      own = dia > 0 ? { shape: 'round', w: dia, d: dia } : w > 0 && d > 0 ? { shape: 'rect', w, d } : null;
    }
    if (!own) {
      const nw = num(props.NominalDiameterOrWidth) * inches, nh = num(props.NominalHeight) * inches;
      if (nw > 0) own = said === 'round' || !(nh > 0) ? { shape: 'round', w: nw, d: nw } : { shape: said === 'oval' ? 'oval' : 'rect', w: nw, d: nh };
    }
    return { box, ports, length: num(props.Length) > 0 ? num(props.Length) * ft : null, said, own, fromFile: !!own, tag: typeof e.args[7] === 'string' && /^\d+$/.test(e.args[7]) ? e.args[7] : null };
  };
  // (0.101.1) Revit's own Width, Height and Diameter: which ids they are is learned from this model's ducts rebuilt from
  // their connectors (their sizes are exact), then every duct with those parameters takes its size
  let learned = null;
  if (params && typeof params === 'object') {
    const samples = [];
    for (const e of E.values()) {
      if (e.type !== 'IFCDUCTSEGMENT' || !Array.isArray(params[String(e.args[7])])) continue;
      const plc = get(e.args[5]), rep = get(e.args[6]);
      if (!rep || rep.type !== 'IFCPRODUCTDEFINITIONSHAPE' || (plc && !/PLACEMENT$/.test(plc.type))) continue;
      let mesh;
      try { mesh = bodyOf(e, plc ? placement(e.args[5]) : I4()); } catch (err) { continue; }
      if (!mesh?.i.length) continue;
      const input = ductInput(e, mesh);
      const real = input ? rebuildDuct({ box: input.box, ports: input.ports, length: input.length, size: input.own, shape: input.said }) : null;
      if (real?.how === 'ports') samples.push({ shape: real.size.shape, w: real.size.w, d: real.size.d, lengths: paramLengths(params[String(e.args[7])]) });
    }
    learned = learnSizeParams(samples);
  }
  /**
   * (0.101.0) A duct the Revit reader wrote as its box, at its real size: its connectors' points, its length, its own
   * size and the shape Revit says, against the box (rvtduct.js) -> { mesh, revit: 'real' } drawn between its ends, or
   * { revit: 'box' } (none of that: its box stays). (0.101.1) Its size is Revit's own where the file's parameters say.
   */
  const ductAtSize = (e, mesh) => {
    const input = ductInput(e, mesh);
    if (!input) return null;
    let { own, said } = input;
    let revitOwn = false;
    if (learned && input.tag && !own) {
      const o = ownSizeOf(paramLengths(params[input.tag]), learned, said);
      if (o) { own = o; revitOwn = true; if (!said && o.shape === 'round') said = 'round'; }
    }
    const real = rebuildDuct({ box: input.box, ports: input.ports, length: input.length, size: own, shape: said });
    if (!real) return { revit: 'box' };
    // its section (inches as model units) along it, from one end, in its own frame (across, up, along)
    const w = real.size.w / inches, d = real.size.d / inches;
    const outline = real.size.shape === 'round' ? ring(w / 2) : real.size.shape === 'oval' ? stadium(w, d) : [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
    const ft = inches / 12;
    const a = real.a.map((v) => v / ft), L = len(sub(real.b, real.a)) / ft;
    const out = new Mesh();
    extrude(out, [{ outer: outline, holes: [] }], basis(real.across, real.up, real.u, a), [0, 0, 1], L);
    return out.i.length ? { mesh: out, revit: 'real', ...(revitOwn ? { revitOwn } : {}) } : { revit: 'box' };
  };

  const filledOpenings = new Set();
  if (openings) for (const e of E.values()) if (e.type === 'IFCRELFILLSELEMENT' && e.args[4]?.ref != null) filledOpenings.add(e.args[4].ref);
  const elements = [];
  for (const e of E.values()) {
    if (/^IFCSTRUCTURAL/.test(e.type)) continue;
    if (NOT_ELEMENTS.has(e.type) && !(openings && /^IFCOPENING(STANDARD)?ELEMENT$/.test(e.type) && !filledOpenings.has(e.id))) continue;
    const plcE = get(e.args[5]), repE = get(e.args[6]);
    if (!repE || repE.type !== 'IFCPRODUCTDEFINITIONSHAPE' || (plcE && !/PLACEMENT$/.test(plcE.type))) continue;
    const m = plcE ? placement(e.args[5]) : I4();
    let mesh = bodyOf(e, m);
    if (!mesh) continue;
    if (!mesh.i.length) { skipped[e.type] = (skipped[e.type] || 0) + 1; continue; }
    const atSize = e.type === 'IFCDUCTSEGMENT' ? ductAtSize(e, mesh) : null;
    if (atSize?.mesh) mesh = atSize.mesh;
    // (0.104.0) a rated wall keeps its triangles before the openings are cut: a duct goes through a sleeve in it
    let rated = null;
    if (isWall(e.type)) {
      let txt = fireOf.get(e.id) ?? null;
      const t0 = typeOf.get(e.id);
      if (txt === null && t0) for (const r of t0.args?.[5] || []) { txt = fireIn(r); if (txt !== null) break; }
      const nm = [typeof e.args[2] === 'string' ? e.args[2] : '', typeof e.args[4] === 'string' ? e.args[4] : '', typeof t0?.args?.[2] === 'string' ? t0.args[2] : ''].join(' ');
      const r0 = parseRating(txt, nm);
      if (r0) rated = { ...r0, uncut: { p: mesh.p.slice(), i: mesh.i.slice() } };
      else if (txt !== null) rated = { text: String(txt), minutes: 0, rated: false };
    }
    // the openings in it: cut out (a sleeve, a shaft, a door's opening)
    for (const oid of openingsOf.get(e.id) || []) {
      const op = E.get(oid);
      if (!op) continue;
      const om = op.args[5] ? placement(op.args[5]) : I4();
      const rep = get(op.args[6]);
      const reps = (rep?.args?.[2] || []).map(get).filter((x) => x && RANK(x) < 9).sort((x, y) => RANK(x) - RANK(y));
      const body = reps[0];
      if (!body) continue;
      try { for (const r of body.args[3] || []) for (const piece of convexPieces(r, om)) cutOut(mesh, piece, tol); } catch (err) { warn(`#${e.id} ${e.type}, opening #${oid}: ${err.message}`); approx.add('void'); }
    }
    if (!mesh.i.length) { skipped[e.type] = (skipped[e.type] || 0) + 1; continue; }
    const t = typeOf.get(e.id) || null;
    const sys = systemsOf.get(e.id) || [];
    const name = typeof e.args[2] === 'string' ? e.args[2] : '';
    const objType = typeof e.args[4] === 'string' ? e.args[4] : '';
    const tname = typeof t?.args?.[2] === 'string' ? t.args[2] : '';
    elements.push({
      id: e.id, ifc: e.type, guid: typeof e.args[0] === 'string' ? e.args[0] : '', name, type: tname || objType,
      tag: typeof e.args[7] === 'string' ? e.args[7] : '', system: sys.map((s) => s.name).filter(Boolean).join(', '),
      trade: tradeOf(e.type, [name, objType, tname, ...sys.map((s) => s.words)].join(' '), t?.type || ''),
      storey: storeyId(e.id), mesh, approx: [...approx], ...(atSize ? { revit: atSize.revit } : {}), ...(atSize?.revitOwn ? { revitOwn: true } : {}),
      ...(rated ? { rated } : {}),
    });
  }

  // ── inches, from an origin near the model (32-bit floats keep 0.001" within 800' of it) ──
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const el of elements) {
    const P = el.mesh.p;
    const a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < P.length; k += 3) for (let j = 0; j < 3; j++) { const v = P[k + j] * inches; if (v < a[j]) a[j] = v; if (v > b[j]) b[j] = v; }
    el.box = { min: a, max: b };
    for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], a[j]); hi[j] = Math.max(hi[j], b[j]); }
  }
  const origin = elements.length ? [0, 1, 2].map((j) => { const c = (lo[j] + hi[j]) / 2; return Math.abs(c) > 10000 ? Math.round(c / 120) * 120 : 0; }) : [0, 0, 0];
  for (const el of elements) {
    const P = el.mesh.p;
    const out = new Float32Array(P.length);
    for (let k = 0; k < P.length; k += 3) for (let j = 0; j < 3; j++) out[k + j] = P[k + j] * inches - origin[j];
    el.positions = out;
    el.indices = Uint32Array.from(el.mesh.i);
    delete el.mesh;
    if (el.rated?.uncut) {
      const U = el.rated.uncut, q = new Float32Array(U.p.length);
      for (let k = 0; k < U.p.length; k += 3) for (let j = 0; j < 3; j++) q[k + j] = U.p[k + j] * inches - origin[j];
      el.rated = { ...el.rated, uncut: { positions: q, indices: Uint32Array.from(U.i) } };
    }
  }
  const warnings = [...warned];
  if (!elements.length) warnings.push('No element with a body in this model');
  return { schema, unit, inches, origin, storeys, elements, skipped, warnings };
}
