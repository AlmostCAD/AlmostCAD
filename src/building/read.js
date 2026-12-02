// BUILDING's reading step (0.105.0): an architect's IFC (or the IFC the Revit reader gives, src/io/rvt.js) read as real
// walls, doors, windows, floors, ceilings, rooms and levels, and as shapes for everything else. Ours, before the engine's
// planner: the engine reads the file into neutral products (readIfcSource) and decides what each becomes (planIfcImport);
// this step improves what goes in and keeps what the engine drops. Pure (Node-tested on made-up files); the engine is
// loaded by engine.js and handed in, so the worker and the tests use one path.
//
//   readBuilding(text, { engine?, base?, name, file, sourceKey = 'b', shapes = true, onProgress(stage), isCancelled() })
//       -> Promise<{ building, shapes }>
//   building (JSON-safe; see B1-API.md)
//     { v: 1, name, file, schema, unit: 'mm', sourceKey, origin: [x, y, z] (inches: display positions are from it),
//       levels: [{ id, name, elevationMm }] low to high,
//       elements: { <id>: the engine's record (kind, start, end, outline ... in mm) },
//       info: { <id>: the side table: every element of the file, real or shape (see infoOf below) },
//       order: [id] real elements then shapes, in file order,
//       report: { kinds: [{ kind, label, real, shape, total }], notes: [text], summary, shapeBoxes, readMs } }
//   shapes: [{ id, positions (Float32, inches from origin), indices (Uint32), box: { min, max } (inches) }]
//
// What it does (the design's section 3):
//  1. A wall the engine's rule refuses (its body is a mesh, a boolean, a mitred outline) is rebuilt from its Axis (an
//     IfcPolyline of one straight run) + its layer thickness (IfcMaterialLayerSetUsage / the layer sum, else the
//     Qto Width, else the body's box) + its height (Qto Height, else the body's height) and noted ("drawn from its axis;
//     a sloped top is not kept"). A wall with no Axis, or one with a bend, stays a shape.
//  2. A door or window with no host in the file takes the wall holding its centre (noted); its size is the file's
//     OverallWidth / OverallHeight, else its quantities, else its box; its Mark is the "Identity Data" Mark, else the Tag,
//     else the Name.
//  3. A space is a room: Name = number, LongName = name ("202 CONFERENCE" with no LongName splits at the first space
//     when the first word carries a digit). A file with no storey gets one level (the building's name, the lowest base).
//  4. Ceilings (IfcCovering CEILING) and grids (IfcGrid) come in as real elements through two rules of our own passed to
//     the planner (the engine has no rule for them): a flat ceiling at its underside above its level, a grid line a line.
//  5. The side table: every property set and quantity of the element and of its type (lengths in mm, areas in m2, volumes in
//     m3: each value carries its unit), FireRating through src/takeoff/ratedwalls.js parseRating, the material, the type.
//  6. A room's ceiling height, first that applies: a ceiling over its middle on its level (underside above the floor);
//     the room's FinishCeilingHeight; its Qto Height; its own body's height; the level to the next level (marked
//     assumed). `ceilingMm` and `ceilingFrom` ('ceiling' 'finish-ceiling-height' 'room-height' 'room-body' 'next-level'
//     'none') say it, `ceilingNote` in words.
//  7. Shapes for whatever did not convert (src/takeoff/ifcmesh.js, with cased openings as shapes too): clickable, each with
//     its class, name, type, tag, level, property sets and `why` it is a shape.
//
// Not guessed: no thickness, height or axis is invented (a wall without them stays a shape and says why); a ceiling that is
// not one flat upright slab stays a shape; the next-level height is marked assumed; a door's host is the wall holding its
// centre only when the file names none, and only within the wall's thickness; a missing Mark is the Tag, never a made-up one.
// Revit's IFC export (and rvt-rs's) is read as the file says: what a file does not state is not filled in.
import { ifcMeshes } from '../takeoff/ifcmesh.js';
import { parseRating } from '../takeoff/ratedwalls.js';
import { loadEngine } from './engine.js';

export const MM_PER_IN = 25.4;
export class BuildingCancelled extends Error { constructor() { super('The reading was stopped.'); this.name = 'BuildingCancelled'; } }

/** The kinds BUILDING knows, in the order Counts lists them: [key, label (plural), real?]. */
export const KINDS = Object.freeze([
  ['wall', 'Walls'], ['door', 'Doors'], ['window', 'Windows'], ['floor', 'Floors'], ['ceiling', 'Ceilings'], ['roof', 'Roofs'], ['stair', 'Stairs'],
  ['column', 'Columns'], ['beam', 'Beams'], ['room', 'Rooms'], ['grid', 'Grids'],
  ['curtainwall', 'Curtain walls'], ['railing', 'Railings'], ['furniture', 'Furniture'], ['opening', 'Cased openings'], ['structure', 'Other structure'], ['other', 'Other'],
]);
export const KIND_LABEL = Object.freeze(Object.fromEntries(KINDS));
export const KIND_SINGULAR = Object.freeze({ wall: 'Wall', door: 'Door', window: 'Window', floor: 'Floor', ceiling: 'Ceiling', roof: 'Roof', stair: 'Stair', column: 'Column', beam: 'Beam', room: 'Room', grid: 'Grid line', curtainwall: 'Curtain wall', railing: 'Railing', furniture: 'Furniture', opening: 'Cased opening', structure: 'Structure', other: 'Shape' });

const WORDS = ['FURNISHING', 'ELEMENT', 'CURTAIN', 'WALL', 'RAILING', 'COVERING', 'OPENING', 'STANDARD', 'CASE', 'MEMBER', 'PLATE', 'FOOTING', 'BUILDING', 'PROXY', 'SYSTEM', 'FURNITURE', 'TRANSPORT', 'STAIR', 'FLIGHT', 'RAMP', 'SHADING', 'DEVICE', 'CHIMNEY', 'SPACE', 'SLAB', 'ROOF', 'BEAM', 'COLUMN', 'DOOR', 'WINDOW', 'PILE', 'REINFORCING', 'BAR', 'MESH', 'ELEMENTED', 'DISCRETE', 'ACCESSORY', 'FASTENER', 'MECHANICAL', 'ASSEMBLY', 'SURFACE', 'FEATURE', 'GEOGRAPHIC', 'VIRTUAL', 'ANNOTATION', 'BEARING'];
/** 'IFCFURNISHINGELEMENT' -> 'IfcFurnishingElement'. */
export function prettyIfc(upper) {
  const s = String(upper || '').toUpperCase().replace(/^IFC/, '');
  if (!s) return 'Ifc';
  let rest = s, out = '';
  while (rest) {
    const w = WORDS.filter((x) => rest.startsWith(x)).sort((a, b) => b.length - a.length)[0];
    if (!w) { out += rest.charAt(0) + rest.slice(1).toLowerCase(); break; }
    out += w.charAt(0) + w.slice(1).toLowerCase();
    rest = rest.slice(w.length);
  }
  return `Ifc${out}`;
}

/** The kind of an element from its IFC class (any case) and predefined type. */
export function kindOf(ifc, predefined = '') {
  const c = String(ifc || '').toUpperCase().replace(/(STANDARDCASE|ELEMENTEDCASE)$/, '');
  const pt = String(predefined || '').toUpperCase();
  switch (c) {
    case 'IFCWALL': return 'wall';
    case 'IFCDOOR': return 'door';
    case 'IFCWINDOW': return 'window';
    case 'IFCSLAB': return pt === 'ROOF' ? 'roof' : 'floor';
    case 'IFCROOF': return 'roof';
    case 'IFCCOVERING': return pt === 'CEILING' ? 'ceiling' : 'other';
    case 'IFCSPACE': return 'room';
    case 'IFCSTAIR': case 'IFCSTAIRFLIGHT': return 'stair';
    case 'IFCCOLUMN': return 'column';
    case 'IFCBEAM': return 'beam';
    case 'IFCGRID': return 'grid';
    case 'IFCCURTAINWALL': return 'curtainwall';
    case 'IFCRAILING': return 'railing';
    case 'IFCFURNITURE': case 'IFCFURNISHINGELEMENT': case 'IFCSYSTEMFURNITUREELEMENT': return 'furniture';
    case 'IFCOPENINGELEMENT': return 'opening';
    case 'IFCMEMBER': case 'IFCPLATE': case 'IFCFOOTING': case 'IFCPILE': case 'IFCRAMP': case 'IFCRAMPFLIGHT': return 'structure';
    default: return 'other';
  }
}

/** The engine's records as plain JSON (the landed model's table cannot be handed to a worker's postMessage as it is). */
const plainRecords = (els) => JSON.parse(JSON.stringify(els));
export const scrub = (s) => String(s ?? '').replace(/mutiny(?:\s*bim)?/gi, 'the building engine');
const round1 = (n) => Math.round(n * 10) / 10;
const norm = (s) => String(s || '').toLowerCase().replace(/[\s_]/g, '');

// ───────────────────────── units, tokens, property sets ─────────────────────────
const PREFIX = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 10, DECI: 0.1, CENTI: 0.01, MILLI: 0.001, MICRO: 1e-6, NANO: 1e-9 };

/** Per unit type (LENGTHUNIT, AREAUNIT, VOLUMEUNIT, MASSUNIT, PLANEANGLEUNIT): how many SI base units (m, m2, m3, kg, radian) one file unit is. */
function unitFactors(file) {
  const E = file.entities;
  const get = (t) => (t?.kind === 'ref' ? E.get(t.id) : null);
  const num = (t) => (t?.kind === 'number' ? t.value : t?.kind === 'typed' ? num(t.value) : null);
  const out = {};
  const siFactor = (u, power) => {
    const p = u.args[2]?.kind === 'enum' ? (PREFIX[u.args[2].value] ?? 1) : 1;
    return Math.pow(p, power);
  };
  const POWER = { LENGTHUNIT: 1, AREAUNIT: 2, VOLUMEUNIT: 3, MASSUNIT: 1, PLANEANGLEUNIT: 1 };
  const scaleOf = (u, power, depth = 0) => {
    if (!u || depth > 4) return null;
    if (u.type === 'IFCSIUNIT') {
      const name = u.args[3]?.kind === 'enum' ? u.args[3].value : '';
      // GRAM is a thousandth of the SI base (kilogram)
      return siFactor(u, power) * (name === 'GRAM' ? 0.001 : 1);
    }
    if (u.type === 'IFCCONVERSIONBASEDUNIT' || u.type === 'IFCCONVERSIONBASEDUNITWITHOFFSET') {
      const mw = get(u.args[3]);
      const v = num(mw?.args?.[0]);
      const base = scaleOf(get(mw?.args?.[1]), power, depth + 1);
      return v != null && base != null ? v * base : null;
    }
    return null;
  };
  for (const e of E.values()) {
    if (e.type !== 'IFCUNITASSIGNMENT') continue;
    for (const r of e.args[0]?.kind === 'list' ? e.args[0].items : []) {
      const u = get(r);
      const kind = u?.args?.[1]?.kind === 'enum' ? u.args[1].value : (u?.args?.[0]?.kind === 'enum' ? u.args[0].value : '');
      const k = u?.type === 'IFCSIUNIT' ? (u.args[1]?.kind === 'enum' ? u.args[1].value : '') : (u?.args?.[1]?.kind === 'enum' ? u.args[1].value : '');
      const key = k || kind;
      if (POWER[key] === undefined || out[key] !== undefined) continue;
      const s = scaleOf(u, POWER[key]);
      if (s != null) out[key] = s;
    }
  }
  return { length: out.LENGTHUNIT ?? 1, area: out.AREAUNIT ?? 1, volume: out.VOLUMEUNIT ?? 1, mass: out.MASSUNIT ?? 1, angle: out.PLANEANGLEUNIT ?? 1 };
}

const tokStr = (t) => (t?.kind === 'string' ? t.value : t?.kind === 'typed' ? tokStr(t.value) : null);
const refList = (t) => (t?.kind === 'ref' ? [t.id] : t?.kind === 'list' ? t.items.flatMap((i) => (i.kind === 'ref' ? [i.id] : [])) : []);

// ───────────────────────── small geometry ─────────────────────────
const inPoly = (poly, p) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
};
/** A point inside a plan outline (its middle when that is inside, else the middle of the widest stretch of a scan line through it). */
export function interiorPoint(outline) {
  if (!outline?.length) return { x: 0, y: 0 };
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], q = outline[(i + 1) % outline.length];
    const f = p.x * q.y - q.x * p.y;
    a += f; cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) > 1e-6) { const c = { x: cx / (3 * a), y: cy / (3 * a) }; if (inPoly(outline, c)) return c; }
  const ys = outline.map((p) => p.y);
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  const xs = [];
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], q = outline[(i + 1) % outline.length];
    if ((p.y > y) !== (q.y > y)) xs.push(p.x + ((y - p.y) * (q.x - p.x)) / (q.y - p.y));
  }
  xs.sort((m, n) => m - n);
  let best = { x: outline[0].x, y: outline[0].y }, w = -1;
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > w) { w = xs[i + 1] - xs[i]; best = { x: (xs[i] + xs[i + 1]) / 2, y }; }
  return best;
}

// ───────────────────────── the reading ─────────────────────────
/** @returns {Promise<{ building: object, shapes: object[] }>} */
export async function readBuilding(text, opts = {}) {
  const B = opts.engine || await loadEngine(opts);
  const key = opts.sourceKey || 'b';
  const progress = (s) => { try { opts.onProgress?.(s); } catch { /* a progress callback never stops a read */ } };
  const stop = () => { if (opts.isCancelled?.()) throw new BuildingCancelled(); };
  const t0 = Date.now();
  if (!/ISO-10303-21/.test(String(text).slice(0, 2000))) throw new Error('This is not an IFC file');

  progress('Reading the file');
  const file = B.readStep(text);
  const E = file.entities;
  const scale = B.lengthScale(file); // mm per file length unit
  const U = unitFactors(file);
  const geo = new B.GeometryReader(file, scale);
  const source0 = B.readIfcSource(text, { sourceId: 'building', label: opts.name || 'Building model', disciplines: ['architecture', 'structure'], isCancelled: opts.isCancelled });
  stop();
  const schema = (/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(text) || [])[1] || '';

  // ── indexes over the file ──
  const byGuid = new Map();
  const defsOf = new Map(), typeOf = new Map(), materialOf = new Map();
  for (const e of E.values()) {
    const g = tokStr(e.args[0]);
    if (g && g.length === 22 && e.type !== 'IFCPROPERTYSET') byGuid.set(g, e);
    if (e.type === 'IFCRELDEFINESBYPROPERTIES') { for (const o of refList(e.args[4])) { if (!defsOf.has(o)) defsOf.set(o, []); defsOf.get(o).push(...refList(e.args[5])); } }
    else if (e.type === 'IFCRELDEFINESBYTYPE') { const t = E.get(refList(e.args[5])[0]); if (t) for (const o of refList(e.args[4])) typeOf.set(o, t); }
    else if (e.type === 'IFCRELASSOCIATESMATERIAL') { const m = refList(e.args[5])[0]; if (m !== undefined) for (const o of refList(e.args[4])) materialOf.set(o, m); }
  }
  const lengthTypes = /^IFC(POSITIVE)?LENGTHMEASURE$/, areaType = /^IFCAREAMEASURE$/, volumeType = /^IFCVOLUMEMEASURE$/, angleType = /^IFC(POSITIVE)?PLANEANGLEMEASURE$/;
  const propValue = (p) => {
    // -> { value, unit } | null
    const t = p.args[2];
    if (p.type === 'IFCPROPERTYSINGLEVALUE') {
      if (!t || t.kind === 'null') return null;
      if (t.kind === 'typed') {
        const v = t.value;
        if (v.kind === 'enum') return v.value === 'T' ? { value: true, unit: null } : v.value === 'F' ? { value: false, unit: null } : { value: v.value, unit: null };
        if (v.kind === 'number') {
          if (lengthTypes.test(t.type)) return { value: round1(v.value * scale * 1000) / 1000, unit: 'mm' };
          if (areaType.test(t.type)) return { value: Math.round(v.value * U.area * 1e6) / 1e6, unit: 'm2' };
          if (volumeType.test(t.type)) return { value: Math.round(v.value * U.volume * 1e6) / 1e6, unit: 'm3' };
          if (angleType.test(t.type)) return { value: Math.round(v.value * U.angle * (180 / Math.PI) * 1000) / 1000, unit: 'deg' };
          return { value: v.value, unit: null };
        }
        if (v.kind === 'string') return { value: v.value, unit: null };
      }
      if (t.kind === 'string') return { value: t.value, unit: null };
      if (t.kind === 'number') return { value: t.value, unit: null };
      if (t.kind === 'enum') return { value: t.value === 'T' ? true : t.value === 'F' ? false : t.value, unit: null };
      return null;
    }
    if (p.type === 'IFCPROPERTYENUMERATEDVALUE' || p.type === 'IFCPROPERTYLISTVALUE') {
      const items = (p.type === 'IFCPROPERTYLISTVALUE' ? p.args[2] : p.args[2])?.items || [];
      const vals = items.map((i) => (i.kind === 'typed' ? (i.value.kind === 'string' || i.value.kind === 'number' ? i.value.value : '') : i.kind === 'string' || i.kind === 'number' ? i.value : '')).filter((x) => x !== '');
      return vals.length ? { value: vals.join(', '), unit: null } : null;
    }
    return null;
  };
  const addSet = (into, set) => {
    if (!set) return;
    if (set.type === 'IFCPROPERTYSET') {
      const name = tokStr(set.args[2]);
      if (!name) return;
      const dst = (into.psets[name] ??= {});
      for (const id of refList(set.args[4])) {
        const p = E.get(id);
        const k = tokStr(p?.args?.[0]);
        const v = p ? propValue(p) : null;
        if (k && v) dst[k] = v;
      }
    } else if (set.type === 'IFCELEMENTQUANTITY') {
      const name = tokStr(set.args[2]);
      if (!name) return;
      const dst = (into.quantities[name] ??= {});
      for (const id of refList(set.args[5])) {
        const q = E.get(id);
        const k = tokStr(q?.args?.[0]);
        const raw = q?.args?.[3];
        const v = raw?.kind === 'number' ? raw.value : null;
        if (!k || v === null) continue;
        if (q.type === 'IFCQUANTITYLENGTH') dst[k] = { value: round1(v * scale * 1000) / 1000, unit: 'mm' };
        else if (q.type === 'IFCQUANTITYAREA') dst[k] = { value: Math.round(v * U.area * 1e6) / 1e6, unit: 'm2' };
        else if (q.type === 'IFCQUANTITYVOLUME') dst[k] = { value: Math.round(v * U.volume * 1e6) / 1e6, unit: 'm3' };
        else if (q.type === 'IFCQUANTITYCOUNT') dst[k] = { value: v, unit: null };
        else if (q.type === 'IFCQUANTITYWEIGHT') dst[k] = { value: Math.round(v * U.mass * 1e6) / 1e6, unit: 'kg' };
      }
    }
  };
  /** Every property set and quantity of an element and its type (the element's own win). */
  const propertiesOf = (e) => {
    const out = { psets: {}, quantities: {} };
    const t = typeOf.get(e.id);
    if (t) for (const id of refList(t.args[5])) addSet(out, E.get(id));
    for (const id of defsOf.get(e.id) || []) addSet(out, E.get(id));
    return out;
  };
  const findProp = (props, names, group = 'psets') => {
    const want = names.map(norm);
    for (const set of Object.values(props[group])) for (const [k, v] of Object.entries(set)) if (want.includes(norm(k))) return v;
    return null;
  };
  const markOf = (props) => {
    for (const [n, set] of Object.entries(props.psets)) if (/^identity\s*data$/i.test(n)) for (const [k, v] of Object.entries(set)) if (norm(k) === 'mark' && v.value !== '' && v.value != null) return String(v.value);
    const m = findProp(props, ['Mark']);
    return m && m.value !== '' && m.value != null ? String(m.value) : null;
  };

  // ── the placement frame of an entity, and its Axis ──
  const worldOf = (e) => B.compose(B.hostFrame(undefined), geo.placement(e.args[5]));
  const axisOf = (e) => {
    // the Axis representation of a product: one straight IfcPolyline -> { a, b } in world mm, or { why }
    const rep = E.get(refList(e.args[6])[0]);
    if (!rep) return { why: 'it has no representation' };
    const reps = refList(rep.args[2]).map((id) => E.get(id)).filter(Boolean);
    const axis = reps.find((r) => String(tokStr(r.args[1]) || '').toLowerCase() === 'axis');
    if (!axis) return { why: 'it has no Axis' };
    const item = E.get(refList(axis.args[3])[0]);
    if (!item || item.type !== 'IFCPOLYLINE') return { why: `its Axis is a ${String(item?.type || 'curve').replace(/^IFC/, '').toLowerCase()}, not a straight line` };
    const pts = refList(item.args[0]).map((id) => geo.point({ kind: 'ref', id })).filter(Boolean);
    if (pts.length < 2) return { why: 'its Axis has no length' };
    if (pts.length > 2) {
      const [p0, p1] = [pts[0], pts[pts.length - 1]];
      const L = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
      const off = pts.slice(1, -1).reduce((m, p) => Math.max(m, Math.abs(((p.x - p0.x) * (p1.y - p0.y) - (p.y - p0.y) * (p1.x - p0.x)) / L)), 0);
      if (off > 1) return { why: 'its Axis bends' };
    }
    const w = worldOf(e);
    return { a: B.apply(w, pts[0]), b: B.apply(w, pts[pts.length - 1]), frame: w };
  };
  const layerThickness = (e) => {
    // -> { t (mm), offset (from the reference line, mm) | null, sense } | null, from the layer set usage / set of the element or its type
    for (const owner of [e.id, typeOf.get(e.id)?.id]) {
      const m = E.get(materialOf.get(owner));
      if (!m) continue;
      let set = m, off = null, sense = 1;
      if (m.type === 'IFCMATERIALLAYERSETUSAGE') {
        set = E.get(refList(m.args[0])[0]);
        const o = m.args[3];
        off = o?.kind === 'number' ? o.value * scale : null;
        sense = m.args[2]?.kind === 'enum' && m.args[2].value === 'NEGATIVE' ? -1 : 1;
      }
      if (set?.type !== 'IFCMATERIALLAYERSET') continue;
      let t = 0;
      for (const id of refList(set.args[0])) { const l = E.get(id); const v = l?.args?.[1]; if (v?.kind === 'number') t += v.value * scale; }
      if (t > 0) return { t, offset: off, sense };
    }
    return null;
  };

  // ── the storeys (a file with none gets one) ──
  const notes = [];
  // (the engine's own words are scrubbed of its name: nothing a person reads carries it)
  const note = (s0) => { const s = scrub(s0); if (notes.length < 400 && !notes.includes(s)) notes.push(s); };
  const boundsMinZ = (ps) => { let z = Infinity; for (const p of ps) if (p.geometry.bounds) z = Math.min(z, p.geometry.bounds.min.z); return z; };
  let storeys = source0.storeys.slice();
  if (!storeys.length && source0.products.length) {
    const solid = source0.products.filter((p) => ['IfcWall', 'IfcColumn', 'IfcDoor', 'IfcSpace'].includes(p.entity));
    let z = boundsMinZ(solid);
    if (!Number.isFinite(z)) z = boundsMinZ(source0.products);
    const bld = [...E.values()].find((e) => e.type === 'IFCBUILDING');
    storeys = [{ sourceId: 'level-0', name: tokStr(bld?.args?.[2]) || 'Level 1', elevationMm: Number.isFinite(z) ? Math.round(z) : 0 }];
    note('The file has no storey: one level was made from the lowest wall base.');
  }
  const levelIdOf = (sid) => B.importElementId(key, sid);
  // (the engine keeps a level's elevation to the whole millimetre; heights above a level are worked out from the file's own)
  const trueElev = new Map(storeys.map((s) => [B.importElementId(key, s.sourceId), s.elevationMm]));
  const sortedStoreys = storeys.slice().sort((a, b) => a.elevationMm - b.elevationMm);
  const LEVEL_MATCH_MM = 50;
  const levelForProduct = (p) => {
    // (the planner's own choice: the product's storey, else the nearest level below its base)
    if (p.storeyId && storeys.some((s) => s.sourceId === p.storeyId)) return levelIdOf(p.storeyId);
    const z = p.geometry.bounds?.min.z;
    if (z === undefined) return levelIdOf(sortedStoreys[0].sourceId);
    let best = null;
    for (const s of sortedStoreys) if (s.elevationMm <= z + LEVEL_MATCH_MM) best = s;
    return levelIdOf((best || sortedStoreys[0]).sourceId);
  };

  // ── the products, improved ──
  const infoRaw = new Map(); // guid -> { props, mark, entity }
  const wallFacts = new Map(); // guid -> { axis note }
  const products = source0.products.map((p) => {
    const e = byGuid.get(p.sourceId);
    const props = e ? propertiesOf(e) : { psets: {}, quantities: {} };
    infoRaw.set(p.sourceId, { e, props, mark: markOf(props), notes: [] });
    return { ...p };
  });
  const pById = new Map(products.map((p) => [p.sourceId, p]));
  const mark = (p) => infoRaw.get(p.sourceId);

  // 1. walls the engine's rule would refuse
  for (const p of products) {
    if (p.entity !== 'IfcWall') continue;
    const R = mark(p);
    const prism = B.verticalPrism(p.geometry);
    if (prism && B.rectangleAxis(prism.outline)) continue;
    const e = R.e;
    if (!e) continue;
    const ax = axisOf(e);
    const label = p.name || p.sourceId;
    if (!ax.a) { R.whyShape = `${ax.why}${p.geometry.unread ? ` (its shape is ${p.geometry.unread})` : ''}`; continue; }
    const lay = layerThickness(e);
    const qW = findProp(R.props, ['Width', 'Thickness'], 'quantities');
    const b = p.geometry.bounds;
    const u = (() => { const dx = ax.b.x - ax.a.x, dy = ax.b.y - ax.a.y, l = Math.hypot(dx, dy); return l > 1 ? { x: dx / l, y: dy / l, l } : null; })();
    if (!u) { R.whyShape = 'its Axis has no length'; continue; }
    let thick = null, thickFrom = '';
    if (lay) { thick = lay.t; thickFrom = 'its layers'; }
    else if (qW) { thick = qW.value; thickFrom = 'its Width quantity'; }
    else if (b) { thick = Math.min(b.max.x - b.min.x, b.max.y - b.min.y); thickFrom = 'its box'; }
    if (!(thick > 0)) { R.whyShape = 'it states no thickness'; continue; }
    const qH = findProp(R.props, ['Height', 'NominalHeight', 'Nominal Height'], 'quantities');
    let height = null, heightFrom = '';
    if (qH && qH.value > 0) { height = qH.value; heightFrom = 'its Height quantity'; }
    else if (b && b.max.z - b.min.z > 0) { height = b.max.z - b.min.z; heightFrom = 'its body'; }
    if (!(height > 0)) { R.whyShape = 'it states no height'; continue; }
    const z0 = b ? b.min.z : (storeys.find((s) => s.sourceId === p.storeyId)?.elevationMm ?? sortedStoreys[0].elevationMm);
    // sideways: the layers' offset from the Axis when the file gives it, else where the body sits, else centred
    let n = { x: -u.y, y: u.x };
    if (ax.frame && n.x * ax.frame.y.x + n.y * ax.frame.y.y < 0) n = { x: -n.x, y: -n.y };
    let c = 0;
    if (lay && lay.offset !== null) c = lay.sense > 0 ? lay.offset + thick / 2 : lay.offset - thick / 2;
    else if (b) { const mid = { x: (b.min.x + b.max.x) / 2 - ax.a.x, y: (b.min.y + b.max.y) / 2 - ax.a.y }; c = mid.x * n.x + mid.y * n.y; }
    // along: the Axis, trimmed to the body where the walls run square (a cleaned join stops short of the Axis' end)
    let s0 = 0, s1 = u.l;
    if (b && (Math.abs(u.x) > 0.9999 || Math.abs(u.y) > 0.9999)) {
      const lo = (b.min.x - ax.a.x) * u.x + (b.min.y - ax.a.y) * u.y, hi = (b.max.x - ax.a.x) * u.x + (b.max.y - ax.a.y) * u.y;
      const [m0, m1] = lo < hi ? [lo, hi] : [hi, lo];
      if (m1 - m0 > 1 && m0 > s0 - 1 && m1 < s1 + 1) { s0 = Math.max(s0, m0); s1 = Math.min(s1, m1); }
    }
    const P = (s, o) => ({ x: ax.a.x + u.x * s + n.x * o, y: ax.a.y + u.y * s + n.y * o, z: z0 });
    const h = thick / 2;
    const base = [P(s0, c - h), P(s1, c - h), P(s1, c + h), P(s0, c + h)];
    const along = { x: 0, y: 0, z: height };
    const pts = base.flatMap((q) => [q, { ...q, z: q.z + height }]);
    p.geometry = { extrusions: [{ base, along, rectangle: { x: s1 - s0, y: thick } }], bounds: B.boundsOf(pts), unread: null };
    R.notes.push(`${label}: drawn from its Axis (thickness from ${thickFrom}, height from ${heightFrom})${p.geometry.unread || b ? '; a sloped top, mitred ends and joins are not kept' : ''}`);
    R.axis = true;
  }
  // 2. doors and windows: Mark, host, size
  const walls = products.filter((p) => p.entity === 'IfcWall').map((p) => { const pr = B.verticalPrism(p.geometry); const ax = pr && B.rectangleAxis(pr.outline); return ax ? { p, ax, pr } : null; }).filter(Boolean);
  for (const p of products) {
    if (p.entity !== 'IfcDoor' && p.entity !== 'IfcWindow') continue;
    const R = mark(p);
    if (R.mark) p.tag = R.mark;
    const b = p.geometry.bounds;
    if (!p.hostId && b) {
      const c = { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 };
      let best = null;
      for (const w of walls) {
        if (w.pr.bottom - 100 > c.z || w.pr.top + 100 < c.z) continue;
        const dx = w.ax.end.x - w.ax.start.x, dy = w.ax.end.y - w.ax.start.y, L = Math.hypot(dx, dy);
        if (L < 1) continue;
        const t = ((c.x - w.ax.start.x) * dx + (c.y - w.ax.start.y) * dy) / L;
        const d = Math.abs(((c.x - w.ax.start.x) * dy - (c.y - w.ax.start.y) * dx) / L);
        if (t < -50 || t > L + 50 || d > w.ax.thickness / 2 + 50) continue;
        if (!best || d < best.d) best = { w, d };
      }
      if (best) { p.hostId = best.w.p.sourceId; R.notes.push(`${p.name || p.sourceId}: the file names no wall for it; the wall holding its centre was used`); }
    }
    if (p.overall.width === null || p.overall.height === null) {
      const qw = findProp(R.props, ['Width', 'OverallWidth'], 'quantities'), qh = findProp(R.props, ['Height', 'OverallHeight'], 'quantities');
      p.overall = { width: p.overall.width ?? (qw?.value > 0 ? qw.value : null), height: p.overall.height ?? (qh?.value > 0 ? qh.value : null) };
    }
  }
  // 3. spaces: Name = number, LongName = name
  for (const p of products) {
    if (p.entity !== 'IfcSpace') continue;
    if (!p.longName && p.name) {
      const m = /^(\S*\d\S*)\s+(.+)$/.exec(p.name.trim());
      if (m) { p.name = m[1]; p.longName = m[2]; }
    }
  }
  // the grids' lines (an IfcGrid is a set of lines)
  const gridAxes = new Map();
  for (const p of products) {
    if (p.entity !== 'IfcGrid') continue;
    const e = mark(p).e;
    if (!e) continue;
    const w = worldOf(e);
    const lines = [];
    for (const t of [e.args[7], e.args[8], e.args[9]]) for (const id of refList(t)) {
      const ax = E.get(id);
      const curve = E.get(refList(ax?.args?.[1])[0]);
      if (curve?.type !== 'IFCPOLYLINE') continue;
      const pts = refList(curve.args[0]).map((r) => geo.point({ kind: 'ref', id: r })).filter(Boolean);
      if (pts.length < 2) continue;
      const a = B.apply(w, pts[0]), b = B.apply(w, pts[pts.length - 1]);
      lines.push({ label: String(tokStr(ax.args[0]) ?? ''), start: { x: round1(a.x), y: round1(a.y) }, end: { x: round1(b.x), y: round1(b.y) } });
    }
    gridAxes.set(p.sourceId, lines);
  }

  // ── the plan: the engine's rules + our two ──
  stop();
  progress('Building the elements');
  const fail = (reason) => ({ ok: false, reason });
  const recBase = (ctx, p, level, suffix) => ({ id: ctx.idFor(p.sourceId, suffix), version: 0, authoredRev: {}, partition: ctx.partition(level), provenance: ctx.provenance(p) });
  const ceilingRule = {
    id: 'almostcad.ceiling', label: 'Flat ceilings', forKinds: ['ceiling'],
    convert(p, ctx) {
      const level = ctx.level(p);
      if (!level) return fail("it isn't on a storey this model has a level for");
      const prism = B.verticalPrism(p.geometry);
      if (!prism) return fail(p.geometry.unread ? `its shape is ${p.geometry.unread}` : 'it is not one flat, upright slab');
      return { ok: true, records: [{ ...recBase(ctx, p, level), kind: 'ceiling', levelId: level.id, outline: prism.outline.map(B.roundPlan), form: 'flat', heightMm: round1(prism.bottom - (trueElev.get(level.id) ?? level.elevationMm)) }] };
    },
  };
  const gridRule = {
    id: 'almostcad.grid', label: 'Grid lines', forKinds: ['grid'],
    convert(p, ctx) {
      const level = ctx.level(p);
      if (!level) return fail("it isn't on a storey this model has a level for");
      const lines = gridAxes.get(p.sourceId) || [];
      if (!lines.length) return fail('it has no straight grid lines');
      return { ok: true, records: lines.map((l, k) => ({ ...recBase(ctx, p, level, `g${k}`), kind: 'grid', label: l.label, start: l.start, end: l.end })) };
    },
  };
  const whyOf = new Map();
  const wrap = (r) => ({ ...r, convert(p, ctx) { const res = r.convert(p, ctx); if (!res.ok) whyOf.set(p.sourceId, scrub(res.reason)); return res; } });
  const rules = [...B.activePackSet().items(B.IFC_IMPORT_RULE_POINT), ceilingRule, gridRule].map(wrap);
  const source = { ...source0, id: 'building', storeys, products };
  const host = { modelId: 'building', revision: B.asRevision(1), elements: {}, connections: [], settings: B.DEFAULT_SETTINGS };
  const t1 = Date.now();
  const plan = B.planIfcImport(source, { model: host, referenceId: 'file', sourceKey: key, rules });
  // a door's or window's sill: the engine's opening record keeps no sill of its own (a value on it does), so it is put there
  const sills = new Map();
  const records = plan.records.map((r) => {
    if (r.kind !== 'opening') return r;
    const p = pById.get(r.provenance?.ifcGlobalId);
    const b = p?.geometry.bounds;
    if (!b) return r;
    const sill = round1(Math.max(0, b.min.z - (trueElev.get(levelForProduct(p)) ?? 0)));
    sills.set(r.id, sill);
    return sill > 0.5 && typeof B.OPENING_SILL_KEY === 'string' ? { ...r, values: { ...(r.values || {}), [B.OPENING_SILL_KEY]: sill } } : r;
  });
  const landed = B.landImport(host, records);
  const model = landed.model;
  for (const d of landed.dropped) note(`${d.id}: ${d.reason}`);
  for (const n of plan.report.notes) note(n);
  for (const u of source0.unreadable) note(`${u.count} ${prettyIfc(u.entity.toUpperCase())}: ${u.reason}`);
  const droppedIds = new Set(landed.dropped.map((d) => d.id));

  // ── the side table ──
  const levels = Object.values(model.elements).filter((r) => r.kind === 'level').map((r) => ({ id: r.id, name: r.name, elevationMm: trueElev.get(r.id) ?? r.elevationMm })).sort((a, b) => a.elevationMm - b.elevationMm);
  const levelById = new Map(levels.map((l) => [l.id, l]));
  const recordsOf = new Map(); // guid -> [record ids]
  for (const r of Object.values(model.elements)) {
    const g = r.provenance?.ifcGlobalId;
    if (!g || r.kind === 'level' || r.kind === 'part_type') continue;
    if (!recordsOf.has(g)) recordsOf.set(g, []);
    recordsOf.get(g).push(r.id);
  }
  const info = {};
  const order = [];
  const fireOf = (props, words) => {
    const v = findProp(props, ['FireRating', 'Fire Rating']);
    if (!v || v.value === '' || v.value == null) return null;
    const r = parseRating(String(v.value), words);
    return r ? { text: String(v.value), minutes: r.minutes, kind: r.kind, known: r.known } : { text: String(v.value), minutes: 0, kind: 'fire', known: false, rated: false };
  };
  const materialNameOf = (e) => {
    for (const owner of [e?.id, typeOf.get(e?.id)?.id]) {
      let m = E.get(materialOf.get(owner));
      for (let i = 0; i < 4 && m && m.type !== 'IFCMATERIAL'; i++) m = E.get(refList(m.args[0])[0]);
      if (m?.type === 'IFCMATERIAL') return tokStr(m.args[0]);
    }
    return null;
  };
  // (a .rvt model writes a name as "Family:Type:ElementId": the type is what is left of the id)
  const typeFromName = (name) => { const m = /^(.*\S):\d+$/.exec(String(name || '')); return m ? m[1] : ''; };
  const typeNameOf = (e, p) => { const t = typeOf.get(e?.id); return (t && tokStr(t.args[2])) || p?.typeName || p?.objectType || typeFromName(p?.name) || ''; };
  const bodyOf = (p) => p.geometry.extrusions.slice(0, 4).map((x) => ({ base: x.base.map((q) => [round1(q.x), round1(q.y), round1(q.z)]), along: [round1(x.along.x), round1(x.along.y), round1(x.along.z)] }));
  const DRAWN_BY_US = new Set(['floor', 'roof', 'ceiling', 'beam', 'column', 'stair']);
  const realIds = new Set();
  for (const p of products) {
    const ids = (recordsOf.get(p.sourceId) || []).filter((id) => !droppedIds.has(id));
    if (!ids.length) continue;
    const R = mark(p), e = R.e;
    const kind = kindOf(p.entity, p.predefinedType);
    const mainId = plan.converted.get(p.sourceId) || ids[ids.length - 1];
    const rec = model.elements[mainId];
    if (!rec || droppedIds.has(mainId)) continue;
    const words = [p.name, p.objectType, typeNameOf(e, p)].join(' ');
    const lv = levelForProduct(p);
    const entry = {
      id: mainId, guid: p.sourceId, ifc: p.entity, kind, real: true, name: p.name || '', tag: e ? (tokStr(e.args[7]) || '') : (p.tag || ''), mark: R.mark || (e ? tokStr(e.args[7]) : '') || p.name || '',
      type: typeNameOf(e, p), level: levelById.has(lv) ? lv : levels[0]?.id, material: materialNameOf(e) || p.material || '',
      psets: R.props.psets, quantities: R.props.quantities, fire: fireOf(R.props, words), notes: R.notes,
    };
    if (kind === 'room') { entry.number = rec.number; entry.roomName = rec.name; entry.mark = rec.number; entry.tag = ''; }
    if (p.hostId && rec.hostId) entry.hostId = rec.hostId;
    if (rec.kind === 'opening') entry.sillMm = sills.get(mainId) ?? 0;
    if (DRAWN_BY_US.has(kind) || rec.kind === 'slab' || rec.kind === 'ceiling' || rec.kind === 'beam' || rec.kind === 'column') { entry.body = bodyOf(p); const bz = p.geometry.bounds; if (bz) entry.zMm = [round1(bz.min.z), round1(bz.max.z)]; }
    if (kind === 'room') { const x = p.geometry.extrusions[0]; entry.bodyHeightMm = x ? round1(Math.abs(x.along.z)) : null; }
    if (kind === 'wall' && p.geometry.bounds) entry.zMm = [round1(p.geometry.bounds.min.z), round1(p.geometry.bounds.max.z)];
    if (kind === 'grid') { // a grid's lines: one entry each
      for (const id of ids) {
        const lab = model.elements[id].label;
        info[id] = { ...entry, id, mark: lab, name: `Grid ${lab}`, notes: id === ids[0] ? entry.notes : [] };
        order.push(id); realIds.add(id);
      }
      continue;
    }
    info[mainId] = entry;
    order.push(mainId);
    realIds.add(mainId);
  }
  for (const n of Object.values(info)) for (const s of n.notes || []) note(s);
  const realGuids = new Set(Object.values(info).map((n) => n.guid));

  // ── room ceilings ──
  for (const id of order) {
    const n = info[id];
    if (n.kind !== 'room' || !n.real) continue;
    const rec = model.elements[id];
    const level = levelById.get(n.level);
    const p = interiorPoint(rec.outline);
    const hit = level ? B.ceilingHeightAt(model.elements, level.id, p) : null;
    const fin = findProp({ psets: n.psets, quantities: n.quantities }, ['FinishCeilingHeight', 'Finish Ceiling Height'], 'quantities') || findProp({ psets: n.psets, quantities: n.quantities }, ['FinishCeilingHeight', 'Finish Ceiling Height'], 'psets');
    const qh = findProp({ psets: n.psets, quantities: n.quantities }, ['Height'], 'quantities');
    const next = level ? levels[levels.findIndex((l) => l.id === level.id) + 1] : null;
    let from = 'none', mm = null, words = 'no ceiling height is known for this room';
    if (hit) { from = 'ceiling'; mm = hit.heightMm; const c = info[hit.ceilingId]; words = `the ceiling over it${c?.type ? ` (${c.type})` : ''}`; n.ceilingId = hit.ceilingId; }
    else if (fin && fin.value > 0) { from = 'finish-ceiling-height'; mm = fin.value; words = "the room's finish ceiling height"; }
    else if (qh && qh.value > 0) { from = 'room-height'; mm = qh.value; words = "the room's height quantity"; }
    else if (n.bodyHeightMm > 0) { from = 'room-body'; mm = n.bodyHeightMm; words = "the room's own height"; }
    else if (next && level) { from = 'next-level'; mm = next.elevationMm - level.elevationMm; words = `assumed: ${level.name} to ${next.name}`; }
    n.ceilingMm = mm === null ? null : round1(mm);
    n.ceilingFrom = from;
    n.ceilingNote = words;
  }

  // ── shapes ──
  stop();
  let shapes = [], origin = [0, 0, 0], meshStoreys = [];
  const whyDefault = 'AlmostCAD does not build this kind of element yet';
  const SHAPE_WHY = { curtainwall: 'a curtain wall: shown as a shape', railing: 'a railing: shown as a shape', furniture: 'furniture: shown as a shape', stair: 'a stair the building tools do not take: shown as a shape' };
  if (opts.shapes !== false) {
    progress('Reading the shapes');
    const m = ifcMeshes(text, { openings: true });
    origin = m.origin;
    meshStoreys = m.storeys;
    for (const el of m.elements) {
      const guid = el.guid;
      if (guid && realGuids.has(guid)) continue;
      const id = guid ? B.importElementId(key, guid) : `${key}.${key}-shape-${el.id}`;
      if (info[id]) continue;
      const R = guid ? infoRaw.get(guid) : null;
      const e = byGuid.get(guid) || E.get(el.id);
      const props = R?.props || (e ? propertiesOf(e) : { psets: {}, quantities: {} });
      const ifc = prettyIfc(el.ifc);
      const kind = kindOf(el.ifc, pById.get(guid)?.predefinedType || '');
      const sid = el.storey != null ? tokStr(E.get(el.storey)?.args?.[0]) : null;
      let lv = sid && storeys.some((s) => s.sourceId === sid) ? levelIdOf(sid) : null;
      if (!lv) { const z = (el.box.min[2] + el.box.max[2]) / 2 * MM_PER_IN; let best = sortedStoreys[0]; for (const s of sortedStoreys) if (s.elevationMm <= z + LEVEL_MATCH_MM) best = s; lv = levelIdOf(best.sourceId); }
      const words = [el.name, el.type].join(' ');
      const mk = (R?.mark ?? markOf(props));
      info[id] = {
        id, guid, ifc, kind, real: false, name: el.name || '', tag: el.tag || '', mark: mk || el.tag || el.name || '', type: el.type || typeFromName(el.name) || '', level: levelById.has(lv) ? lv : levels[0]?.id,
        material: materialNameOf(e) || '', psets: props.psets, quantities: props.quantities, fire: fireOf(props, words), notes: [],
        why: R?.whyShape || SHAPE_WHY[kind] || whyOf.get(guid) || whyDefault,
        approx: el.approx || [],
        trade: `shape:${ifc}`,
      };
      if (kind === 'opening') info[id].why = 'a cased opening: a hole in a wall with no door or window in it';
      order.push(id);
      shapes.push({ id, positions: el.positions, indices: el.indices, box: el.box });
    }
  }
  // origin when no shape fixed it: from the real elements, as the shapes' reader does (a model on survey coordinates is far from 0)
  if (!shapes.length) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of products) if (p.geometry.bounds) for (const j of ['x', 'y', 'z']) { const k = j === 'x' ? 0 : j === 'y' ? 1 : 2; lo[k] = Math.min(lo[k], p.geometry.bounds.min[j] / MM_PER_IN); hi[k] = Math.max(hi[k], p.geometry.bounds.max[j] / MM_PER_IN); }
    origin = lo.map((l, k) => { const c = (l + hi[k]) / 2; return Number.isFinite(c) && Math.abs(c) > 10000 ? Math.round(c / 120) * 120 : 0; });
  }

  // ── the report ──
  const counts = new Map(KINDS.map(([k]) => [k, { real: 0, shape: 0 }]));
  const seen = new Set();
  for (const id of order) {
    const n = info[id];
    const key2 = `${n.guid}|${n.kind}`;
    if (n.real && seen.has(key2)) continue; // a grid's lines count once
    seen.add(key2);
    const c = counts.get(n.kind) || counts.get('other');
    if (n.real) c.real++; else c.shape++;
  }
  const kinds = KINDS.map(([k, label]) => ({ kind: k, label, real: counts.get(k).real, shape: counts.get(k).shape, total: counts.get(k).real + counts.get(k).shape })).filter((k) => k.total > 0);
  const realTotal = kinds.reduce((s, k) => s + k.real, 0), shapeTotal = kinds.reduce((s, k) => s + k.shape, 0);
  const plural = (n, w) => `${n} ${n === 1 ? w : `${w}s`}`;
  const summary = realTotal + shapeTotal === 0 ? 'Nothing in this file could be shown.' : `${plural(realTotal, 'element')} built as real walls, doors, floors and rooms${shapeTotal ? `; ${plural(shapeTotal, 'other element')} shown as shapes` : ''}.`;
  const building = {
    v: 1, name: opts.name || '', file: opts.file || '', schema, unit: 'mm', sourceKey: key, origin, levels, elements: plainRecords(model.elements), info, order,
    report: { kinds, notes, summary, shapeBoxes: 0, readMs: Date.now() - t0, planMs: Date.now() - t1 },
  };
  progress('Done');
  return { building, shapes };
}
