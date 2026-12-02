// IFC models into the takeoff (round 9, #1): an IFC file (STEP text, IFC2x3, IFC4 or - 0.63.0 - IFC 4.3, IFC4X3_ADD2 —
// Revit's own export, or what the Revit reader writes from a .rvt) read into the HVAC model the takeoff is built from:
// storeys (IFC 4.3: a facility's parts - a road's, a railway's, a bridge's, a harbour's - as levels too), systems, and each duct
// segment, duct fitting, air device, VAV box, damper and piece of equipment with where it is (feet, the model's own x /
// y, z above its storey), its size, its connections (ports) and its properties. Pure; Node-tested.
//
//   parseStep(text)       -> Map(id -> {id, type, args})        the DATA section, every entity
//   readIfc(text)         -> {schema, unit (feet per model unit), storeys: [{id, name, elev}], systems: [{id, name,
//                            sys}], elements: [Element], links: [[a, b]] (element ids whose ports connect), warnings}
//   Element = {id, ifc, kind: 'segment' | 'fitting' | 'terminal' | 'vav' | 'damper' | 'equipment', name, type (family:
//             type), tag, storey, system, sys ('SA' | 'RA' | 'EA' | 'OA' | null), cfm, size {shape, w, d} | null (inches),
//             box {min, max} (feet, world), axis {a, b} (a segment's centerline ends, feet), ports [{p, dir, flow, name}],
//             props {...}, boxOnly (the shape was a record's box, not decoded), revit (0.101.0, a box-only duct: {how:
//             'ports' | 'length' | 'size' (rebuilt at its Revit size from that) | null (its box only), shape: what Revit
//             says it is, or null})}
//
// Sizes come from the element's own properties when it has them (Revit's "Size" 24"x12" / 10"ø, Width / Height /
// Diameter), else from its swept profile (a rectangle or circle extruded along the duct), else from its box (the two
// sides across its longest one). (0.101.0) A duct the Revit reader wrote as its box (rvtduct.js) runs between its
// connectors and takes the section that makes Revit's box round that line, in the shape Revit says (round, flat oval,
// rectangular): a duct turned in plan or sloped, and a round one, come in at their real size.

import { isRecordBox, revitShape, rebuildDuct, paramLengths, learnSizeParams, ownSizeOf } from './rvtduct.js';

// ───────────────────────────── STEP ─────────────────────────────

/**
 * Decode STEP string escapes: '' quotes, \X2\hhhh\X0\ (UTF-16), \X\hh (latin-1), \S\c and (0.93.0) \\ a backslash - read
 * left to right, so a backslash written as \\ never starts another escape.
 */
function unescapeStep(s) {
  const t = s.replace(/''/g, "'");
  let out = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] !== '\\') { out += t[i]; continue; }
    const rest = t.slice(i);
    let m;
    if (rest.startsWith('\\\\')) { out += '\\'; i += 1; continue; }
    if ((m = /^\\X2\\([0-9A-F]+)\\X0\\/i.exec(rest))) { out += (m[1].match(/.{4}/g) || []).map((h) => String.fromCharCode(parseInt(h, 16))).join(''); i += m[0].length - 1; continue; }
    if ((m = /^\\X\\([0-9A-F]{2})/i.exec(rest))) { out += String.fromCharCode(parseInt(m[1], 16)); i += m[0].length - 1; continue; }
    if ((m = /^\\S\\(.)/.exec(rest))) { out += String.fromCharCode(m[1].charCodeAt(0) + 128); i += m[0].length - 1; continue; }
    out += '\\';
  }
  return out;
}

/** One entity's argument list -> JS values: numbers, strings, {ref}, {enum}, null ($), '*' , arrays, {type, value}. */
export function parseArgs(src) {
  let i = 0;
  const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
  const value = () => {
    ws();
    const c = src[i];
    if (c === '(') {
      i++;
      const out = [];
      ws();
      if (src[i] === ')') { i++; return out; }
      for (;;) { out.push(value()); ws(); if (src[i] === ',') { i++; continue; } if (src[i] === ')') { i++; break; } throw new Error(`STEP: bad list at ${i}`); }
      return out;
    }
    if (c === "'") {
      let j = i + 1, s = '';
      for (;;) {
        const k = src.indexOf("'", j);
        if (k < 0) throw new Error('STEP: an open string');
        if (src[k + 1] === "'") { s += src.slice(j, k + 2); j = k + 2; continue; }
        s += src.slice(j, k); i = k + 1; break;
      }
      return unescapeStep(s);
    }
    if (c === '#') { const m = /^#(\d+)/.exec(src.slice(i)); i += m[0].length; return { ref: Number(m[1]) }; }
    if (c === '$') { i++; return null; }
    if (c === '*') { i++; return '*'; }
    if (c === '.') { const k = src.indexOf('.', i + 1); const e = src.slice(i + 1, k); i = k + 1; return { enum: e }; }
    if (c === '"') { const k = src.indexOf('"', i + 1); const v = src.slice(i + 1, k); i = k + 1; return { binary: v }; }
    const num = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(src.slice(i));
    if (num) { i += num[0].length; return Number(num[0]); }
    const typed = /^([A-Z][A-Z0-9_]*)\s*\(/i.exec(src.slice(i));
    if (typed) { i += typed[1].length; ws(); const inner = value(); return { type: typed[1].toUpperCase(), value: inner.length === 1 ? inner[0] : inner }; }
    throw new Error(`STEP: cannot read "${src.slice(i, i + 20)}"`);
  };
  return value();
}

/** The DATA section's entities: Map(id -> {id, type, args}). Comments are skipped; a record may span lines. */
export function parseStep(text) {
  const out = new Map();
  const at = text.search(/\bDATA\s*;/);
  if (at < 0) throw new Error('Not an IFC file: no DATA section');
  const body = text.slice(at).replace(/\/\*[\s\S]*?\*\//g, '');
  // records end at ';' outside strings
  let i = body.indexOf(';') + 1, start = i, inStr = false;
  for (; i < body.length; i++) {
    const c = body[i];
    if (c === "'") { if (inStr && body[i + 1] === "'") { i++; continue; } inStr = !inStr; continue; }
    if (inStr || c !== ';') continue;
    const rec = body.slice(start, i).trim();
    start = i + 1;
    const m = /^#(\d+)\s*=\s*([A-Z][A-Z0-9_]*)\s*(\([\s\S]*\))$/i.exec(rec);
    if (!m) { if (/^ENDSEC/i.test(rec)) break; continue; }
    try { out.set(Number(m[1]), { id: Number(m[1]), type: m[2].toUpperCase(), args: parseArgs(m[3]) }); } catch { /* a record we cannot read is left out */ }
  }
  return out;
}

// ───────────────────────────── geometry helpers ─────────────────────────────

const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; // column-major
const mul4 = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const apply4 = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const dir4 = (m, d) => [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]];
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ───────────────────────────── what an IFC calls things ─────────────────────────────

const KIND = {
  IFCDUCTSEGMENT: 'segment', IFCDUCTFITTING: 'fitting', IFCAIRTERMINAL: 'terminal', IFCAIRTERMINALBOX: 'vav', IFCDAMPER: 'damper',
  IFCUNITARYEQUIPMENT: 'equipment', IFCFAN: 'equipment', IFCAIRTOAIRHEATRECOVERY: 'equipment', IFCCOIL: 'equipment', IFCHUMIDIFIER: 'equipment',
  IFCDUCTSILENCER: 'fitting', IFCFILTER: 'equipment',
  // IFC2x3's general classes (Revit 2x3 exports): told apart by their type object or name below
  IFCFLOWSEGMENT: 'segment?', IFCFLOWFITTING: 'fitting?', IFCFLOWTERMINAL: 'terminal?', IFCFLOWCONTROLLER: 'damper?', IFCFLOWMOVINGDEVICE: 'equipment', IFCENERGYCONVERSIONDEVICE: 'equipment',
  IFCBUILDINGELEMENTPROXY: 'proxy?', IFCDISTRIBUTIONFLOWELEMENT: 'proxy?', IFCFLOWTREATMENTDEVICE: 'equipment',
};
const PIPE = /\b(pipe|pipes|piping|conduit|cable tray|plumbing|sprinkler)\b/i;

/** HVAC system letters from a system's name or type: "Supply Air 1", "SA 6", SUPPLYAIR, "Return Air" ... */
export function sysOf(text) {
  const t = String(text || '').toUpperCase();
  if (/\bSUPPLY|\bSA\b|SUPPLYAIR/.test(t)) return 'SA';
  if (/\bRETURN|\bRA\b|RETURNAIR/.test(t)) return 'RA';
  if (/\bEXHAUST|\bEA\b|EXHAUSTAIR/.test(t)) return 'EA';
  if (/\bOUTSIDE|\bOUTDOOR|\bOA\b|FRESH/.test(t)) return 'OA';
  return null;
}

/**
 * A Revit size text -> {shape, w, d} inches: 24"x12", 24x12, 10"ø, 10"Ø, 600x300 (mm when unit is mm), 30x14 oval.
 * (0.93.0) Inch marks say inches whatever the file's unit: an imperial project's sizes in a millimetre file.
 */
export function parseSizeText(s, mm = false) {
  const t = String(s || '').replace(/[″]/g, '"').trim();
  if (!t) return null;
  const k = mm && !/\d\s*"/.test(t) ? 1 / 25.4 : 1;
  const r = /^(\d+(?:\.\d+)?)\s*(?:"|in|mm)?\s*[øØ⌀]|^[øØ⌀]\s*(\d+(?:\.\d+)?)/.exec(t);
  if (r) return { shape: 'round', w: +(r[1] ?? r[2]) * k, d: +(r[1] ?? r[2]) * k };
  const m = /^(\d+(?:\.\d+)?)\s*(?:"|in|mm)?\s*[x×X]\s*(\d+(?:\.\d+)?)\s*(?:"|in|mm)?(\s*(?:oval|fo|flat oval))?/i.exec(t);
  if (m) return { shape: m[3] ? 'oval' : 'rect', w: +m[1] * k, d: +m[2] * k };
  return null;
}

// ───────────────────────────── the model ─────────────────────────────

/**
 * A property's or quantity's value: a single value's, (0.101.0) an enumerated value's first one (the Revit reader writes
 * Pset_DuctSegmentTypeCommon.Shape so: ROUND, RECTANGULAR, FLATOVAL), a quantity's - typed values and enumerations
 * unwrapped. -> number | string | null
 */
export function propValue(p) {
  let v = p?.type === 'IFCPROPERTYSINGLEVALUE' ? p.args[2] : p?.type === 'IFCPROPERTYENUMERATEDVALUE' ? (Array.isArray(p.args[2]) ? p.args[2][0] : null) : p?.type?.startsWith('IFCQUANTITY') ? p.args[3] : null;
  if (v && typeof v === 'object' && 'value' in v) v = v.value;
  if (v && typeof v === 'object' && 'enum' in v) v = v.enum;
  return v ?? null;
}

/**
 * (round 9 #82) A box-only duct's way from its two ports: their points apart along one of the box's sides (the other two
 * within a tenth of it) -> { a, b, k (the side: 0 x, 1 y, 2 z) } or null.
 */
function portAxis(ports, box) {
  if (!ports || ports.length !== 2) return null;
  const [p, q] = ports.map((x) => x.p);
  if (!p || !q) return null;
  const d = [0, 1, 2].map((k) => Math.abs(q[k] - p[k]));
  const L = Math.hypot(...d);
  if (!(L > 1e-3)) return null;
  const k = d.indexOf(Math.max(...d));
  if (d.some((v, j) => j !== k && v > 0.1 * L)) return null;
  // (on the box: its ends at its two faces that way)
  if (Math.abs(Math.min(p[k], q[k]) - box.min[k]) > 0.1 || Math.abs(Math.max(p[k], q[k]) - box.max[k]) > 0.1) return null;
  return { a: p.slice(), b: q.slice(), k };
}

/** (IFC 4.3) What holds a model's elements on a level: a building storey, or a facility part of each kind. */
const LEVELS = new Set(['IFCBUILDINGSTOREY', 'IFCFACILITYPART', 'IFCROADPART', 'IFCRAILWAYPART', 'IFCBRIDGEPART', 'IFCMARINEPART']);
/** (IFC 4.3) What may hold elements itself, with no storey or part between. */
const HOLDERS = new Set(['IFCBUILDING', 'IFCFACILITY', 'IFCROAD', 'IFCRAILWAY', 'IFCBRIDGE', 'IFCMARINEFACILITY', 'IFCSITE']);
const LEVEL_WORD = {
  IFCFACILITYPART: 'Facility part', IFCROADPART: 'Road part', IFCRAILWAYPART: 'Railway part', IFCBRIDGEPART: 'Bridge part', IFCMARINEPART: 'Marine part',
  IFCBUILDING: 'Building', IFCFACILITY: 'Facility', IFCROAD: 'Road', IFCRAILWAY: 'Railway', IFCBRIDGE: 'Bridge', IFCMARINEFACILITY: 'Marine facility', IFCSITE: 'Site',
};

export function readIfc(text, { params = null } = {}) {
  const E = parseStep(text);
  const warnings = [];
  const schema = (/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(text) || [])[1] || '';
  const get = (r) => (r && typeof r === 'object' && 'ref' in r ? E.get(r.ref) : null);
  const byType = (t) => [...E.values()].filter((e) => e.type === t);

  // units: the length unit -> feet
  let unit = 3.280839895; // metres
  for (const u of byType('IFCUNITASSIGNMENT')) {
    for (const r of u.args[0] || []) {
      const x = get(r);
      if (!x) continue;
      if (x.type === 'IFCSIUNIT' && x.args[1]?.enum === 'LENGTHUNIT') {
        const pre = x.args[2]?.enum;
        unit = 3.280839895 * ({ MILLI: 1e-3, CENTI: 1e-2, DECI: 1e-1, KILO: 1e3 }[pre] ?? 1);
      }
      if (x.type === 'IFCCONVERSIONBASEDUNIT' && x.args[1]?.enum === 'LENGTHUNIT') {
        const nm = String(x.args[2] || '').toUpperCase();
        if (/FOOT|FEET/.test(nm)) unit = 1; else if (/INCH/.test(nm)) unit = 1 / 12;
        else {
          const mw = get(x.args[3]);
          const v = mw?.args?.[0]?.value ?? mw?.args?.[0];
          if (Number.isFinite(v)) unit = 3.280839895 * v;
        }
      }
    }
  }
  const mm = Math.abs(unit - 0.00328084) < 1e-6;

  // placements
  const pt = (r) => { const e = get(r); return e ? (e.args[0] || []).map(Number).concat([0, 0, 0]).slice(0, 3) : [0, 0, 0]; };
  const dirOf = (r, d) => { const e = get(r); return e ? norm((e.args[0] || []).map(Number).concat([0, 0, 0]).slice(0, 3)) : d; };
  const axis2 = (r) => {
    const e = get(r);
    if (!e) return I4();
    const o = pt(e.args[0]);
    if (e.type === 'IFCAXIS2PLACEMENT2D') {
      const x = dirOf(e.args[1], [1, 0, 0]);
      return [x[0], x[1], 0, 0, -x[1], x[0], 0, 0, 0, 0, 1, 0, o[0], o[1], 0, 1];
    }
    const z = dirOf(e.args[1], [0, 0, 1]);
    let x = dirOf(e.args[2], Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
    if (!e.args[2]) x = Math.abs(dot(z, [1, 0, 0])) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    x = norm(x.map((v, k) => v - z[k] * dot(x, z)));
    const y = cross(z, x);
    return [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1];
  };
  const placeMemo = new Map();
  const placement = (r, depth = 0) => {
    const e = get(r);
    if (!e || depth > 64) return I4();
    if (placeMemo.has(e.id)) return placeMemo.get(e.id);
    let m = I4();
    if (e.type === 'IFCLOCALPLACEMENT') m = mul4(e.args[0] ? placement(e.args[0], depth + 1) : I4(), axis2(e.args[1]));
    placeMemo.set(e.id, m);
    return m;
  };

  // storeys - and (0.63.0, IFC 4.3) the facility parts a road's, a railway's, a bridge's, a harbour's or another
  // facility's model holds its duct in (IfcFacilityPart and its kinds), and a building, facility or site holding duct
  // itself, each a level of its own
  // (a building or site holding duct itself, in a model with storeys: that duct stays on no level, put on a storey by its
  // height as before - only a model with no storey or part makes its building, facility or site a level)
  const storeyOf = new Map(), heldBy = new Map();
  const holders = new Map(), tops = new Map();
  for (const rel of byType('IFCRELCONTAINEDINSPATIALSTRUCTURE')) {
    const s = get(rel.args[5]);
    if (!s) continue;
    if (LEVELS.has(s.type)) { holders.set(s.id, s); for (const r of rel.args[4] || []) storeyOf.set(r.ref, s.id); }
    else if (HOLDERS.has(s.type)) { tops.set(s.id, s); for (const r of rel.args[4] || []) heldBy.set(r.ref, s.id); }
  }
  for (const s of byType('IFCBUILDINGSTOREY')) holders.set(s.id, s);
  if (!holders.size) for (const [id, s] of tops) { holders.set(id, s); for (const [e, h] of heldBy) if (h === id) storeyOf.set(e, id); }
  const storeys = [...holders.values()].map((s) => ({
    id: s.id, name: String(s.args[2] || s.args[7] || `${LEVEL_WORD[s.type] || 'Level'} ${s.id}`),
    elev: ((s.type === 'IFCBUILDINGSTOREY' && Number(s.args[9])) || apply4(placement(s.args[5]), [0, 0, 0])[2]) * unit,
    ...(s.type !== 'IFCBUILDINGSTOREY' ? { kind: LEVEL_WORD[s.type] } : {}),
  })).sort((a, b) => a.elev - b.elev || a.id - b.id);

  // properties (instance, then its type's) and types
  const psetValues = (pset) => {
    const o = {};
    if (!pset) return o;
    const list = pset.type === 'IFCPROPERTYSET' ? pset.args[4] : pset.type === 'IFCELEMENTQUANTITY' ? pset.args[5] : [];
    for (const r of list || []) {
      const p = get(r);
      if (!p) continue;
      const name = String(p.args[0] || '');
      const v = propValue(p);
      if (name && v !== null && v !== undefined && !(name in o)) o[name] = v;
    }
    return o;
  };
  const props = new Map();
  for (const rel of byType('IFCRELDEFINESBYPROPERTIES')) {
    const vals = psetValues(get(rel.args[5]));
    for (const r of rel.args[4] || []) props.set(r.ref, { ...vals, ...(props.get(r.ref) || {}) });
  }
  const typeOf = new Map();
  for (const rel of byType('IFCRELDEFINESBYTYPE')) {
    const t = get(rel.args[5]);
    if (!t) continue;
    for (const r of rel.args[4] || []) typeOf.set(r.ref, t);
  }
  // a type's own property sets (HasPropertySets, argument 5)
  const typeProps = (t) => Object.assign({}, ...((t?.args[5] || []).map((r) => psetValues(get(r)))));

  // systems
  const systems = [];
  const systemOf = new Map();
  for (const rel of byType('IFCRELASSIGNSTOGROUP')) {
    const g = get(rel.args[6]);
    if (!g || !/SYSTEM$/.test(g.type)) continue;
    const name = String(g.args[2] || g.args[4] || '');
    const pre = g.type === 'IFCDISTRIBUTIONSYSTEM' ? g.args[6]?.enum : null;
    const sys = sysOf(`${name} ${pre || ''} ${g.args[4] || ''}`);
    systems.push({ id: g.id, name, sys });
    for (const r of rel.args[4] || []) if (!systemOf.has(r.ref)) systemOf.set(r.ref, { name, sys });
  }

  // ports: which element each belongs to, and which connect
  const portOwner = new Map();
  for (const rel of byType('IFCRELNESTS')) {
    const host = get(rel.args[4]);
    for (const r of rel.args[5] || []) if (get(r)?.type === 'IFCDISTRIBUTIONPORT') portOwner.set(r.ref, host?.id);
  }
  for (const rel of byType('IFCRELCONNECTSPORTTOELEMENT')) portOwner.set(rel.args[4]?.ref, rel.args[5]?.ref);
  const links = [];
  for (const rel of byType('IFCRELCONNECTSPORTS')) {
    const a = portOwner.get(rel.args[4]?.ref), b = portOwner.get(rel.args[5]?.ref);
    if (a && b && a !== b) links.push([a, b]);
  }
  const portsOf = new Map();
  for (const [pid, owner] of portOwner) {
    const p = E.get(pid);
    if (!p?.args[5]) continue;
    const m = placement(p.args[5]);
    const list = portsOf.get(owner) || [];
    list.push({ p: apply4(m, [0, 0, 0]).map((v) => v * unit), dir: norm(dir4(m, [0, 0, 1])), flow: p.args[7]?.enum || null, name: typeof p.args[2] === 'string' ? p.args[2] : '' });
    portsOf.set(owner, list);
  }

  // shapes: the extrusions of an element's body, in world feet
  const solids = (rep, m) => {
    const out = [];
    const walk = (r, mm2, depth = 0) => {
      const it = get(r);
      if (!it || depth > 8) return;
      if (it.type === 'IFCEXTRUDEDAREASOLID') {
        const prof = get(it.args[0]);
        const pm = mul4(mm2, axis2(it.args[1]));
        const d = dirOf(it.args[2], [0, 0, 1]);
        const depthV = Number(it.args[3]) || 0;
        let pr = null;
        if (prof?.type === 'IFCRECTANGLEPROFILEDEF' || prof?.type === 'IFCROUNDEDRECTANGLEPROFILEDEF' || prof?.type === 'IFCRECTANGLEHOLLOWPROFILEDEF') pr = { shape: 'rect', x: Number(prof.args[3]), y: Number(prof.args[4]), pos: axis2(prof.args[2]) };
        else if (prof?.type === 'IFCCIRCLEPROFILEDEF' || prof?.type === 'IFCCIRCLEHOLLOWPROFILEDEF') pr = { shape: 'round', x: 2 * Number(prof.args[3]), y: 2 * Number(prof.args[3]), pos: axis2(prof.args[2]) };
        else if (prof?.type === 'IFCARBITRARYCLOSEDPROFILEDEF') {
          const poly = get(prof.args[2]);
          const pts2 = (poly?.type === 'IFCPOLYLINE' ? poly.args[0] : []).map((r2) => pt(r2));
          if (pts2.length) {
            const xs = pts2.map((p) => p[0]), ys = pts2.map((p) => p[1]);
            const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
            pr = { shape: 'rect', x: Math.max(...xs) - Math.min(...xs), y: Math.max(...ys) - Math.min(...ys), pos: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, cx, cy, 0, 1] };
          }
        }
        if (pr) {
          const base = mul4(pm, pr.pos);
          const a = apply4(base, [0, 0, 0]), dw = dir4(pm, d);
          const b = a.map((v, k) => v + dw[k] * depthV);
          const corners = [];
          for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) {
            const c0 = apply4(base, [sx * pr.x, sy * pr.y, 0]);
            corners.push(c0.map((v) => v * unit), c0.map((v, k) => (v + dw[k] * depthV) * unit));
          }
          out.push({ a: a.map((v) => v * unit), b: b.map((v) => v * unit), x: pr.x * unit, y: pr.y * unit, xDir: norm(dir4(base, [1, 0, 0])), shape: pr.shape, corners });
        }
        return;
      }
      if (it.type === 'IFCMAPPEDITEM') {
        const map = get(it.args[0]);
        const op = get(it.args[1]);
        let mt = I4();
        if (op) {
          const o = pt(op.args[2]);
          const x = dirOf(op.args[0], [1, 0, 0]), y = dirOf(op.args[1], [0, 1, 0]);
          const z = op.args[4] ? dirOf(op.args[4], cross(x, y)) : cross(x, y);
          const s = Number(op.args[3]) || 1;
          mt = [x[0] * s, x[1] * s, x[2] * s, 0, y[0] * s, y[1] * s, y[2] * s, 0, z[0] * s, z[1] * s, z[2] * s, 0, o[0], o[1], o[2], 1];
        }
        const origin = map ? axis2(map.args[0]) : I4();
        const repr = map ? get(map.args[1]) : null;
        for (const r2 of repr?.args[3] || []) walk(r2, mul4(mul4(mm2, mt), origin), depth + 1);
        return;
      }
      if (it.type === 'IFCBOOLEANRESULT' || it.type === 'IFCBOOLEANCLIPPINGRESULT') { walk(it.args[1], mm2, depth + 1); return; }
    };
    for (const r of rep || []) {
      const shapeRep = get(r);
      for (const r2 of shapeRep?.args[3] || []) walk(r2, m);
    }
    return out;
  };
  // (0.93.0) the plane angle unit (radians, or degrees by a conversion): a revolved solid's angle
  let angleK = 1;
  for (const u of byType('IFCUNITASSIGNMENT')) {
    for (const r of u.args[0] || []) {
      const x = get(r);
      if (x?.type === 'IFCCONVERSIONBASEDUNIT' && x.args[1]?.enum === 'PLANEANGLEUNIT') {
        const mw = get(x.args[3]);
        const v = mw?.args?.[0]?.value ?? mw?.args?.[0];
        angleK = Number.isFinite(v) && v > 0 ? v : /DEG/i.test(String(x.args[2] || '')) ? Math.PI / 180 : 1;
      }
    }
  }
  /** A revolved solid's section points turned through its angle about its axis, in the element's frame. */
  const revolvedPoints = (e) => {
    const prof = get(e.args[0]);
    const pos = axis2(e.args[1]);
    const ax = get(e.args[2]);
    const A = ax ? pt(ax.args[0]) : [0, 0, 0], D = ax ? dirOf(ax.args[1], [0, 1, 0]) : [0, 1, 0];
    const ang = (Number(e.args[3]) || 0) * angleK;
    let p2 = [];
    if (prof?.type === 'IFCRECTANGLEPROFILEDEF' || prof?.type === 'IFCROUNDEDRECTANGLEPROFILEDEF' || prof?.type === 'IFCRECTANGLEHOLLOWPROFILEDEF') {
      const x = Number(prof.args[3]) / 2, y = Number(prof.args[4]) / 2;
      p2 = [[-x, -y], [x, -y], [x, y], [-x, y]];
    } else if (prof?.type === 'IFCCIRCLEPROFILEDEF' || prof?.type === 'IFCCIRCLEHOLLOWPROFILEDEF') {
      const r0 = Number(prof.args[3]);
      for (let k = 0; k < 8; k++) p2.push([r0 * Math.cos((k * Math.PI) / 4), r0 * Math.sin((k * Math.PI) / 4)]);
    } else if (prof?.type === 'IFCARBITRARYCLOSEDPROFILEDEF') {
      const poly = get(prof.args[2]);
      p2 = (poly?.type === 'IFCPOLYLINE' ? poly.args[0] : []).map((r2) => pt(r2).slice(0, 2));
    }
    const pp = prof && /PROFILEDEF$/.test(prof.type) && prof.type !== 'IFCARBITRARYCLOSEDPROFILEDEF' ? axis2(prof.args[2]) : I4();
    const out = [];
    const n = Math.max(2, Math.ceil(Math.abs(ang) / (Math.PI / 8)));
    for (const q2 of p2) {
      const P = apply4(pp, [q2[0], q2[1], 0]);
      const v = P.map((c, k) => c - A[k]);
      const along = dot(D, v), dv = cross(D, v);
      for (let k = 0; k <= n; k++) {
        const t = (ang * k) / n, c = Math.cos(t), s = Math.sin(t);
        out.push(apply4(pos, [0, 1, 2].map((j) => A[j] + v[j] * c + dv[j] * s + D[j] * along * (1 - c))));
      }
    }
    return out;
  };
  // every point of a body (for its box when it is not an extrusion): faceted breps, poly loops, bounding boxes
  const bodyPoints = (rep, m) => {
    const pts = [];
    const seen = new Set();
    const visit = (r, depth = 0) => {
      const e = get(r);
      if (!e || depth > 12 || seen.has(e.id)) return;
      seen.add(e.id);
      // not the representation's context (its world origin), styles or layers: only the shape's own points
      if (/CONTEXT|STYLE|OWNERHISTORY|PRESENTATIONLAYER|COLOUR|MATERIAL/.test(e.type)) return;
      if (e.type === 'IFCCARTESIANPOINT') { pts.push(apply4(m, pt(r)).map((v) => v * unit)); return; }
      // (0.93.0) a solid turned about an axis (a radius elbow): its section's points turned through its angle, not the
      // points of its own frames (its axis's point is in the solid's frame, not the element's)
      if (e.type === 'IFCREVOLVEDAREASOLID') { for (const q of revolvedPoints(e)) pts.push(apply4(m, q).map((v) => v * unit)); return; }
      if (e.type === 'IFCBOUNDINGBOX') {
        const c = pt(e.args[0]), x = Number(e.args[1]), y = Number(e.args[2]), z = Number(e.args[3]);
        for (const dx of [0, x]) for (const dy of [0, y]) for (const dz of [0, z]) pts.push(apply4(m, [c[0] + dx, c[1] + dy, c[2] + dz]).map((v) => v * unit));
        return;
      }
      for (const a of e.args || []) { if (a && typeof a === 'object') (Array.isArray(a) ? a : [a]).forEach((x) => { if (x && typeof x === 'object' && 'ref' in x) visit(x, depth + 1); }); }
    };
    for (const r of rep || []) visit(r);
    return pts;
  };

  const elements = [];
  for (const e of E.values()) {
    let kind = KIND[e.type];
    if (!kind) continue;
    const t = typeOf.get(e.id);
    const own = props.get(e.id) || {};
    const tp = typeProps(t);
    const allProps = { ...tp, ...own };
    const name = String(e.args[2] || '');
    const objType = String(e.args[4] || '');
    const tname = t ? String(t.args[2] || '') : '';
    const family = String(allProps.Family || allProps.FamilyName || allProps['Family Name'] || '');
    const typeName = String(allProps.Type || allProps.TypeName || allProps['Type Name'] || tname || '');
    const famType = allProps['Family and Type'] ? String(allProps['Family and Type']) : family ? `${family}: ${typeName}` : (objType || tname || name);
    const cat = String(allProps.Category || '');
    const words = `${name} ${objType} ${tname} ${famType} ${cat} ${t?.type || ''}`;
    if (PIPE.test(words)) continue;
    // IFC2x3's general classes and proxies: by their type object, category or name
    if (kind.endsWith('?')) {
      if (/AIRTERMINALBOX|VAV|\bVAV\b|TERMINAL UNIT|FAN POWERED/i.test(words)) kind = 'vav';
      else if (/DUCTSEGMENTTYPE|\bDucts?\b(?! Fittings)|Duct Segment|Flex Duct/i.test(words) && !/fitting|accessor/i.test(words)) kind = 'segment';
      else if (/DUCTFITTINGTYPE|Duct Fittings?|Elbow|Tee|Takeoff|Transition|Wye|Cap\b|Union/i.test(words)) kind = 'fitting';
      else if (/AIRTERMINALTYPE|Air Terminals?|Diffuser|Grille|Register|Louver/i.test(words)) kind = 'terminal';
      else if (/DAMPERTYPE|Damper|Duct Accessor/i.test(words)) kind = 'damper';
      else if (/Mechanical Equipment|Air Handl|AHU|RTU|Rooftop|Fan\b|Unit Heater|Energy Recovery|ERV|HRV|Furnace|Fan Coil/i.test(words)) kind = 'equipment';
      else continue;
    }
    if (kind === 'terminal' && /\bVAV\b|AIRTERMINALBOX/i.test(words)) kind = 'vav';
    const m = placement(e.args[5]);
    const rep = get(e.args[6]);
    const reps = rep ? rep.args[2] : [];
    const sol = solids(reps, m);
    const pts = [...bodyPoints(reps, m), ...sol.flatMap((s) => s.corners)];
    if (!pts.length) pts.push(apply4(m, [0, 0, 0]).map((v) => v * unit));
    const box = { min: [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))), max: [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))) };
    const boxOnly = isRecordBox(allProps);
    // size: its properties, then its swept profile, then its box
    let size = parseSizeText(allProps.Size ?? allProps['Overall Size'], mm);
    const inch = (v) => (Number.isFinite(+v) ? +v * unit * 12 : NaN);
    if (!size) {
      const w = inch(allProps.Width), hh = inch(allProps.Height), dia = inch(allProps.Diameter);
      if (dia > 0) size = { shape: 'round', w: dia, d: dia };
      else if (w > 0 && hh > 0) size = { shape: 'rect', w, d: hh };
    }
    let axis = null, revit = null;
    if (kind === 'segment') {
      const s = !boxOnly ? sol.find((x) => Math.hypot(...x.b.map((v, k) => v - x.a[k])) > 1e-3) : null;
      // (0.101.0) a duct the Revit reader wrote as its box (rvtduct.js): its line from its connectors (or its length, or
      // its own size), its section the one that makes Revit's box round that line, in the shape Revit says
      const said = boxOnly ? revitShape(allProps, `${name} ${objType}`) : null;
      // (its own size where the reader writes it, beside its shape: IFC's Pset_DuctSegmentTypeCommon NominalDiameterOrWidth
      // and NominalHeight - rvt-rs 0.15.0 reads them on Revit 2025 files but writes none)
      if (boxOnly && !size) {
        const nw = inch(allProps.NominalDiameterOrWidth), nh = inch(allProps.NominalHeight);
        if (nw > 0) size = said === 'round' || !(nh > 0) ? { shape: 'round', w: nw, d: nw } : { shape: said === 'oval' ? 'oval' : 'rect', w: nw, d: nh };
      }
      const own = size;
      const real = boxOnly ? rebuildDuct({ box, ports: portsOf.get(e.id) || [], length: +allProps.Length > 0 ? +allProps.Length * unit : null, size: own, shape: said }) : null;
      if (boxOnly) revit = { how: real ? real.how : null, shape: said };
      if (real) {
        axis = { a: real.a, b: real.b };
        if (!size) size = real.size;
      } else if (s) {
        axis = { a: s.a, b: s.b };
        if (!size) {
          // the profile's x runs across the duct: the across side flat (horizontal) is its width
          const along = norm(s.b.map((v, k) => v - s.a[k]));
          const flatX = Math.abs(s.xDir[2]) < 0.7 || Math.abs(along[2]) > 0.7;
          size = s.shape === 'round' ? { shape: 'round', w: s.x * 12, d: s.x * 12 } : flatX ? { shape: 'rect', w: s.x * 12, d: s.y * 12 } : { shape: 'rect', w: s.y * 12, d: s.x * 12 };
        }
      } else if (portAxis(portsOf.get(e.id), box)) {
        // (round 9 #82) a box with its two ports: the duct runs from one to the other (a stub shorter than it is wide - a
        // tee's leg between it and a transition - was taken along its longest side, the wrong way), its size the box's
        // sides across that way (the upright one its depth; a riser: both flat)
        const pa = portAxis(portsOf.get(e.id), box);
        axis = { a: pa.a, b: pa.b };
        if (!size) {
          const ext = box.max.map((v, k) => v - box.min[k]);
          const others = [0, 1, 2].filter((j) => j !== pa.k);
          size = pa.k === 2 ? { shape: 'rect', w: ext[others[0]] * 12, d: ext[others[1]] * 12 } : { shape: 'rect', w: ext[others[0] === 2 ? others[1] : others[0]] * 12, d: ext[2] * 12 };
        }
      } else {
        // a box: its longest side is the duct, the other two its size (the upright one its depth; a riser: both flat)
        const ext = box.max.map((v, k) => v - box.min[k]);
        const k = ext.indexOf(Math.max(...ext));
        const c = box.min.map((v, j) => (v + box.max[j]) / 2);
        const a = c.slice(), b = c.slice();
        a[k] = box.min[k]; b[k] = box.max[k];
        axis = { a, b };
        if (!size) {
          const others = [0, 1, 2].filter((j) => j !== k);
          size = k === 2 ? { shape: 'rect', w: ext[others[0]] * 12, d: ext[others[1]] * 12 } : { shape: 'rect', w: ext[others[0] === 2 ? others[1] : others[0]] * 12, d: ext[2] * 12 };
        }
      }
      // (0.101.0) its box only, its shape said: round across the box's two sides, a flat oval as wide and deep as it
      if (boxOnly && !real && !own && size && said && said !== 'rect') size = said === 'round' ? { shape: 'round', w: (size.w + size.d) / 2, d: (size.w + size.d) / 2 } : { ...size, shape: 'oval' };
    }
    if (size) size = { ...size, w: Math.round(size.w * 1000) / 1000, d: Math.round(size.d * 1000) / 1000 };
    const sysIn = systemOf.get(e.id);
    const sysName = String(allProps['System Name'] ?? allProps['System Classification'] ?? allProps['System Type'] ?? sysIn?.name ?? '');
    const cfmRaw = allProps.Flow ?? allProps['Air Flow'] ?? allProps.Airflow ?? allProps['Actual Flow'];
    // IFC's volumetric flow is m3/s in SI files; Revit's own psets in feet files carry CFM as text or a number
    let cfm = null;
    if (typeof cfmRaw === 'string') { const n = parseFloat(cfmRaw.replace(/,/g, '')); if (Number.isFinite(n)) cfm = /L\/s/i.test(cfmRaw) ? n * 2.11888 : /m3|m³/i.test(cfmRaw) ? n * 2118.88 : n; }
    else if (Number.isFinite(cfmRaw)) cfm = unit === 1 ? cfmRaw : cfmRaw * 2118.88;
    elements.push({
      id: e.id, ifc: e.type, kind, name, type: famType, tag: String(allProps.Mark ?? '').trim() || null,  // (IFC's Tag is Revit's element id; Reference its type)
      storey: storeyOf.get(e.id) ?? null, system: sysName || null, sys: sysOf(sysName) || sysIn?.sys || null, cfm: cfm && cfm > 0 ? Math.round(cfm) : null,
      size, box, axis, ports: portsOf.get(e.id) || [], props: allProps, boxOnly, ...(revit ? { revit } : {}),
      ...(boxOnly && kind === 'segment' && /^\d+$/.test(String(e.args[7] ?? '')) ? { revitId: String(e.args[7]) } : {}),
    });
  }
  // (0.101.1) Revit's own Width, Height and Diameter, where the Revit reader (rvt-rs 0.16.1) hands over the parameters
  if (params && typeof params === 'object') ownSizes(elements, params, unit);
  if (!elements.some((e) => e.kind === 'segment')) warnings.push('No duct segments in this model');
  return { schema, unit, storeys, systems, elements, links, warnings };
}

/**
 * (0.101.1) The ducts the Revit reader wrote as boxes take Revit's own size: which parameter ids are the Width, Height and
 * Diameter is learned from this file's ducts rebuilt from their connectors (rvtduct.js learnSizeParams); nothing learned,
 * nothing changes. `params` = rvt-rs's savedParameters `elements` ({ "<ElementId>": [entry] }); `unit` feet per model unit.
 * Sets size, and axis / revit.how where the duct can be rebuilt with its size (a box-only one along a model axis comes in
 * by its size); `revit.own` marks the duct. -> how many ducts took their size
 */
export function ownSizes(elements, params, unit = 1) {
  const segs = elements.filter((e) => e.kind === 'segment' && e.boxOnly && e.revitId && Array.isArray(params[e.revitId]));
  if (!segs.length) return 0;
  const lens = new Map(segs.map((e) => [e, paramLengths(params[e.revitId])]));
  // (the sizes of the ducts rebuilt from their connectors are exact)
  const samples = segs.filter((e) => e.revit?.how === 'ports' && e.size).map((e) => ({ shape: e.size.shape, w: e.size.w, d: e.size.d, lengths: lens.get(e) }));
  const learned = learnSizeParams(samples);
  if (!learned) return 0;
  let n = 0;
  for (const e of segs) {
    const said = e.revit?.shape ?? null;
    const own = ownSizeOf(lens.get(e), learned, said);
    if (!own) continue;
    const shape = said ?? (own.shape === 'round' ? 'round' : null);
    const real = rebuildDuct({ box: e.box, ports: e.ports, length: +e.props.Length > 0 ? +e.props.Length * unit : null, size: own, shape });
    if (real) e.axis = { a: real.a, b: real.b };
    e.size = { shape: own.shape, w: Math.round(own.w * 1000) / 1000, d: Math.round(own.d * 1000) / 1000 };
    e.revit = { how: real ? real.how : e.revit?.how ?? null, shape: shape ?? said, own: true };
    n++;
  }
  return n;
}
