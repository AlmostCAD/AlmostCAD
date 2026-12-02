/**
 * JDCAD — DXF reader / writer.
 *
 * Leaf module: no imports, no DOM, no Node APIs (runs in the renderer, the worker and node:test).
 *
 *   writeDXF(doc)            -> ASCII DXF string.  R12 (AC1009) by default: the most widely accepted flavour
 *                               (CNC software, nesting software, other CAD programs).  R2000 optional.
 *   readDXF(text, opts)      -> { units, scaleToInches, layers, layerInfo, entities, warnings }, always inches/radians.
 *   explodeBulges(polyline)  -> line/arc entities.      entitiesToCurves(entities) -> sketch-ready curve list.
 *   toCRLF(str)              -> Windows line endings for saving.
 *
 * Writer input (doc units = doc.units 'in' | 'mm', ARC angles in DEGREES, CCW start -> end):
 *   { units, layers?: [{name, color(ACI), linetype?}], version?: 'R12'|'R2000', entities: [
 *     {type:'LINE', layer, a:[x,y], b:[x,y]}            {type:'CIRCLE', layer, c, r}
 *     {type:'ARC', layer, c, r, start, end}             {type:'POLYLINE', layer, pts, bulges?, closed}
 *     {type:'TEXT', layer, p, h, text, rot?, align?}    {type:'POINT', layer, p}
 *     {type:'SOLID', layer, pts: 3 or 4 corners in order round the shape} ] }
 *   Any entity may carry `color` (a DXF color index 1-255): it is written as its own colour (group 62), else it
 *   is BYLAYER. A layer's linetype may also be HIDDEN, HIDDEN2 or PHANTOM: those are defined only when a layer uses them.
 *   Numbers are written with at most 6 decimals, never in exponent form, never as "-0".
 *
 * Reader output entities (inches, radians):
 *   {type:'line', a, b, layer}  {type:'circle', c, r, layer}  {type:'arc', c, r, a0, a1, layer}
 *   {type:'polyline', pts, bulges, closed, layer}  {type:'point', p, layer}  {type:'text', p, text, h, rot, align, layer}
 *   Arc angles are each in [0, 2PI); the arc runs CCW from a0 to a1, so its sweep is (a1 - a0) mod 2PI
 *   (a full circle is always emitted as 'circle').
 */

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const MM_PER_IN = 25.4;
const FULL_TURN_EPS = 1e-5; // radians: a sweep this close to a full turn is a full turn (files round 2*PI to 6 digits)

// ───────────────────────────── shared helpers ─────────────────────────────

/** Normalise an angle to [0, 2PI). */
const normRad = (a) => {
  let r = a % TAU;
  if (r < 0) r += TAU;
  return r >= TAU ? 0 : r + 0; // + 0 turns -0 into +0
};
/** Normalise an angle to [0, 360). */
const normDeg = (a) => {
  let r = a % 360;
  if (r < 0) r += 360;
  return r >= 360 ? 0 : r + 0;
};
const round6 = (x) => Math.round(x * 1e6) / 1e6;
/** `v + 0` turns -0 into +0 (assert.deepStrictEqual distinguishes them). */
const nz = (v) => v + 0;

/**
 * Arc described by a polyline segment p0 -> p1 with the given bulge (bulge = tan(included angle / 4),
 * positive = CCW).  Returns { c, r, a0, a1, sweep } with the arc running CCW from a0 to a1
 * (angles in [0, 2PI)), or null for degenerate input (zero-length chord / zero bulge).
 */
export function bulgeToArc(p0, p1, bulge) {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const L = Math.hypot(dx, dy);
  if (!(L > 0) || !Number.isFinite(bulge) || bulge === 0) return null;
  const theta = 4 * Math.atan(bulge); // signed included angle
  const half = Math.abs(theta) / 2;
  const r = L / (2 * Math.sin(half));
  // centre offset from chord midpoint along the left normal (exactly 0 for a semicircle)
  const d = Math.abs(bulge) === 1 ? 0 : Math.sign(bulge) * r * Math.cos(half);
  const cx = (p0[0] + p1[0]) / 2 - (dy / L) * d;
  const cy = (p0[1] + p1[1]) / 2 + (dx / L) * d;
  const s = normRad(Math.atan2(p0[1] - cy, p0[0] - cx));
  const e = normRad(Math.atan2(p1[1] - cy, p1[0] - cx));
  return bulge > 0
    ? { c: [nz(cx), nz(cy)], r, a0: s, a1: e, sweep: Math.abs(theta) }
    : { c: [nz(cx), nz(cy)], r, a0: e, a1: s, sweep: Math.abs(theta) };
}

/** Segments needed to approximate `sweep` radians of a circle of radius R within chord tolerance `tol`. */
function segCount(sweep, R, tol, minPerFull = 64) {
  const dmax = R > tol ? 2 * Math.acos(1 - tol / R) : Math.PI;
  const n = Math.max(Math.ceil((minPerFull * sweep) / TAU), Math.ceil(sweep / dmax), 2);
  return Math.min(n, 20000);
}

/** Convert Windows/Unix/old-Mac line endings to CRLF (what DXF files written on Windows use). */
export function toCRLF(str) {
  return String(str).replace(/\r\n|\r|\n/g, '\r\n');
}

// ═══════════════════════════════════════════════════════════════════════════
//                                  WRITER
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Format a real number for DXF: at most 6 decimals, fixed notation (never exponent), never "-0",
 * always with a decimal point (10 -> "10.0").
 */
export function fmtReal(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new RangeError(`DXF: cannot write non-finite number (${n})`);
  if (Math.abs(n) >= 1e21) throw new RangeError(`DXF: number out of range (${n})`);
  let s = n.toFixed(6);
  s = s.replace(/0+$/, '');
  if (s.endsWith('.')) s += '0';
  return s === '-0.0' ? '0.0' : s;
}

const WUNITS = {
  in: { insunits: 1, measurement: 0, limits: [12, 9], textH: 0.2, k: 1, paper: 'Letter', paperMM: [279.4, 215.9] },
  mm: { insunits: 4, measurement: 1, limits: [420, 297], textH: 2.5, k: MM_PER_IN, paper: 'A3', paperMM: [420, 297] },
};

/** Linetype definitions in inches (acad.lin); scaled by 25.4 for metric documents (acadiso.lin). */
const LTYPES = [
  ['CONTINUOUS', 'Solid line', []],
  ['DASHED', 'Dashed __ __ __ __ __ __ __ __ __ __ __ __ __ _', [0.5, -0.25]],
  ['CENTER', 'Center ____ _ ____ _ ____ _ ____ _ ____ _ ____', [1.25, -0.25, 0.25, -0.25]],
];
/** (0.72.0) Linetypes defined only when a layer uses them (acad.lin): the drafting line styles of a drawing sheet. */
const EXTRA_LTYPES = [
  ['HIDDEN', 'Hidden __ __ __ __ __ __ __ __ __ __ __ __ __ __', [0.25, -0.125]],
  ['HIDDEN2', 'Hidden (.5x) _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _', [0.125, -0.0625]],
  ['PHANTOM', 'Phantom ______  __  __  ______  __  __  ______', [1.25, -0.25, 0.25, -0.25, 0.25, -0.25]],
];
const LTYPE_NAMES = new Set([...LTYPES, ...EXTRA_LTYPES].map((l) => l[0]));

/** Line collector: every DXF group is a (code, value) pair of lines; codes right-aligned to width 3, as DXF files usually have them. */
class Out {
  constructor() {
    this.a = [];
  }
  g(code, value) {
    this.a.push(String(code).padStart(3, ' '), String(value));
  }
  r(code, n) {
    this.g(code, fmtReal(n));
  }
  i(code, n) {
    this.g(code, String(Math.trunc(n)));
  }
  /** Point groups: x at `code`, y at code+10, optional z at code+20. */
  p(code, x, y, z) {
    this.r(code, x);
    this.r(code + 10, y);
    if (z !== undefined) this.r(code + 20, z);
  }
  text() {
    return this.a.join('\n') + '\n';
  }
}

/** Encode a string for a DXF value: single line, ASCII only (AutoCAD %% codes and \U+XXXX escapes), bounded length. */
function dxfString(s, maxLen = 255) {
  let t = String(s ?? '');
  t = t.replace(/\r\n|\r|\n/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ');
  t = t.replace(/°/g, '%%d').replace(/±/g, '%%p').replace(/[Ø⌀]/g, '%%c');
  t = t.replace(/\\(?=U\+)/gi, '\\U+005C'); // a literal "\U+" must not be read back as an escape
  t = t.replace(/[^\u0000-\u007f]/g, (ch) => '\\U+' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'));
  if (t.length > maxLen) t = t.slice(0, maxLen).replace(/\\(U(\+[0-9A-Fa-f]{0,3})?)?$/, '');
  return t;
}

/** Make a layer name legal for DXF (no <>/\":;?*|=`, ASCII, bounded length). */
function sanitizeLayer(raw, maxLen) {
  let s = String(raw ?? '').trim();
  s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  s = s.replace(/[<>/\\":;?*|=`,\u0000-\u001f\u007f]/g, '_').replace(/[^\x20-\x7e]/g, '_');
  s = s.slice(0, maxLen).trim();
  return s === '' ? '0' : s;
}

/** Layer registry: case-insensitive, preserves first spelling, guarantees unique legal names. */
function layerRegistry(maxLen) {
  const byKey = new Map();
  const taken = new Set();
  const list = [];
  const get = (raw) => {
    const key = String(raw ?? '').trim().toUpperCase() || '0';
    let ent = byKey.get(key);
    if (ent) return ent;
    let name = sanitizeLayer(raw, maxLen);
    for (let n = 2; taken.has(name.toUpperCase()); n++) {
      const suffix = '_' + n;
      name = sanitizeLayer(raw, maxLen - suffix.length) + suffix;
    }
    ent = { name, color: 7, ltype: 'CONTINUOUS' };
    byKey.set(key, ent);
    taken.add(name.toUpperCase());
    list.push(ent);
    return ent;
  };
  return { get, list };
}

function reqNum(v, what) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`writeDXF: ${what} must be a finite number (got ${v})`);
  return v;
}
function reqPt(p, what) {
  if (!p || typeof p.length !== 'number' || p.length < 2) throw new TypeError(`writeDXF: ${what} must be [x, y]`);
  return [reqNum(p[0], `${what}[0]`), reqNum(p[1], `${what}[1]`)];
}

/** Bounding box accumulator. */
class Box {
  constructor() {
    this.x0 = Infinity;
    this.y0 = Infinity;
    this.x1 = -Infinity;
    this.y1 = -Infinity;
  }
  add(x, y) {
    if (x < this.x0) this.x0 = x;
    if (y < this.y0) this.y0 = y;
    if (x > this.x1) this.x1 = x;
    if (y > this.y1) this.y1 = y;
  }
  get empty() {
    return this.x0 > this.x1;
  }
}

/** Add the exact extents of a CCW arc (radians) to a box, including quadrant extremes inside the sweep. */
function addArcBounds(box, cx, cy, r, a0, sweep) {
  box.add(cx + r * Math.cos(a0), cy + r * Math.sin(a0));
  box.add(cx + r * Math.cos(a0 + sweep), cy + r * Math.sin(a0 + sweep));
  for (let k = 0; k < 4; k++) {
    const q = (k * Math.PI) / 2;
    if (normRad(q - a0) <= sweep) box.add(cx + r * Math.cos(q), cy + r * Math.sin(q));
  }
}

function entityBounds(e, box) {
  switch (e.t) {
    case 'LINE':
      box.add(e.a[0], e.a[1]);
      box.add(e.b[0], e.b[1]);
      break;
    case 'CIRCLE':
      box.add(e.c[0] - e.r, e.c[1] - e.r);
      box.add(e.c[0] + e.r, e.c[1] + e.r);
      break;
    case 'ARC':
      addArcBounds(box, e.c[0], e.c[1], e.r, e.s * DEG, normDeg(e.e - e.s) * DEG);
      break;
    case 'POLY': {
      const n = e.pts.length;
      for (const q of e.pts) box.add(q[0], q[1]);
      const segs = e.closed ? n : n - 1;
      for (let i = 0; i < segs; i++) {
        const arc = bulgeToArc(e.pts[i], e.pts[(i + 1) % n], e.bul[i]);
        if (arc) addArcBounds(box, arc.c[0], arc.c[1], arc.r, arc.a0, arc.sweep);
      }
      break;
    }
    case 'TEXT': {
      // estimate: average glyph advance ~0.6 h; box anchored per justification, rotated about p
      const w = 0.6 * e.h * e.text.length;
      const x0 = e.align === 'center' ? -w / 2 : e.align === 'right' ? -w : 0;
      const c = Math.cos(e.rot * DEG);
      const s = Math.sin(e.rot * DEG);
      for (const [x, y] of [[x0, 0], [x0 + w, 0], [x0, e.h], [x0 + w, e.h]]) box.add(e.p[0] + x * c - y * s, e.p[1] + x * s + y * c);
      break;
    }
    case 'POINT':
      box.add(e.p[0], e.p[1]);
      break;
    case 'SOLID':
      for (const q of e.pts) box.add(q[0], q[1]);
      break;
  }
}

/** Validate + normalise one writer entity.  Returns null for entities that would be degenerate. */
function normEntity(e, idx, layerOf) {
  if (!e || typeof e !== 'object') throw new TypeError(`writeDXF: entities[${idx}] must be an object`);
  const n = normEntityOnly(e, idx, layerOf);
  // (0.72.0) its own colour (an ACI), else BYLAYER
  if (n && Number.isInteger(e.color) && e.color >= 1 && e.color <= 255) n.color = e.color;
  return n;
}

function normEntityOnly(e, idx, layerOf) {
  const type = String(e.type).toUpperCase();
  const where = `entities[${idx}] ${type}`;
  const layer = layerOf(e.layer);
  switch (type) {
    case 'LINE':
      return { t: 'LINE', layer, a: reqPt(e.a, `${where}.a`), b: reqPt(e.b, `${where}.b`) };
    case 'CIRCLE': {
      const r = reqNum(e.r, `${where}.r`);
      return r > 0 ? { t: 'CIRCLE', layer, c: reqPt(e.c, `${where}.c`), r } : null;
    }
    case 'ARC': {
      const r = reqNum(e.r, `${where}.r`);
      const c = reqPt(e.c, `${where}.c`);
      const s0 = reqNum(e.start, `${where}.start`);
      const e0 = reqNum(e.end, `${where}.end`);
      if (!(r > 0)) return null;
      if (Math.abs(e0 - s0) >= 360 - 1e-9) return { t: 'CIRCLE', layer, c, r }; // full sweep
      const s = normDeg(round6(s0));
      const en = normDeg(round6(e0));
      return s === en ? null : { t: 'ARC', layer, c, r, s, e: en };
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      if (!Array.isArray(e.pts)) throw new TypeError(`writeDXF: ${where}.pts must be an array of [x, y]`);
      const pts = e.pts.map((q, k) => reqPt(q, `${where}.pts[${k}]`));
      if (pts.length < 2) return null;
      const bul = pts.map((_, k) => {
        const b = e.bulges ? e.bulges[k] : undefined;
        return b === undefined || b === null ? 0 : reqNum(b, `${where}.bulges[${k}]`);
      });
      const closed = !!e.closed;
      if (!closed) bul[bul.length - 1] = 0; // the last bulge of an open polyline has no segment
      return { t: 'POLY', layer, pts, bul, closed };
    }
    case 'TEXT': {
      const text = String(e.text ?? '');
      if (text.trim() === '') return null;
      const h = reqNum(e.h, `${where}.h`);
      if (!(h > 0)) throw new RangeError(`writeDXF: ${where}.h must be > 0`);
      const al = String(e.align ?? 'left').toLowerCase();
      return {
        t: 'TEXT',
        layer,
        p: reqPt(e.p, `${where}.p`),
        h,
        text,
        rot: e.rot === undefined ? 0 : reqNum(e.rot, `${where}.rot`),
        align: al === 'center' || al === 'right' ? al : 'left',
      };
    }
    case 'POINT':
      return { t: 'POINT', layer, p: reqPt(e.p, `${where}.p`) };
    case 'SOLID': {
      // a filled three- or four-sided shape (R12 and R2000); its corners go out in DXF's order (1, 2, 4, 3 round it)
      if (!Array.isArray(e.pts) || e.pts.length < 3 || e.pts.length > 4) throw new TypeError(`writeDXF: ${where}.pts must be 3 or 4 points`);
      const q = e.pts.map((p, k) => reqPt(p, `${where}.pts[${k}]`));
      const four = q.length === 4 ? q : [q[0], q[1], q[2], q[2]];
      return { t: 'SOLID', layer, pts: [four[0], four[1], four[3], four[2]] };
    }
    default:
      throw new TypeError(`writeDXF: unsupported entity type "${e.type}" at entities[${idx}]`);
  }
}

/** Validate the document and derive everything the emitters need (layers, entities, extents, view). */
function buildModel(doc, units, version) {
  const reg = layerRegistry(version === 'R2000' ? 255 : 31);
  reg.get('0');
  if (doc.layers !== undefined && !Array.isArray(doc.layers)) throw new TypeError('writeDXF: doc.layers must be an array');
  (doc.layers || []).forEach((l, i) => {
    if (!l || typeof l !== 'object') throw new TypeError(`writeDXF: layers[${i}] must be an object`);
    const ent = reg.get(l.name);
    if (l.color !== undefined) ent.color = Number.isInteger(l.color) && l.color >= 1 && l.color <= 255 ? l.color : 7;
    if (l.linetype !== undefined) {
      const lt = String(l.linetype).toUpperCase();
      ent.ltype = LTYPE_NAMES.has(lt) ? lt : 'CONTINUOUS';
    }
  });
  if (doc.entities !== undefined && !Array.isArray(doc.entities)) throw new TypeError('writeDXF: doc.entities must be an array');
  const ents = [];
  (doc.entities || []).forEach((e, i) => {
    const n = normEntity(e, i, (name) => reg.get(name).name);
    if (n) ents.push(n);
  });
  const box = new Box();
  for (const e of ents) entityBounds(e, box);
  const U = WUNITS[units];
  // *ACTIVE viewport: centred on the drawing, conservative height so everything is visible in any window shape
  let view = { cx: 0, cy: 0, h: U.limits[1] };
  if (!box.empty) {
    const w = box.x1 - box.x0;
    const h = box.y1 - box.y0;
    const size = Math.max(w, h);
    view = { cx: (box.x0 + box.x1) / 2, cy: (box.y0 + box.y1) / 2, h: size > 1e-9 ? size * 1.1 : U.limits[1] };
  }
  // the linetypes written: the three always there, then any other a layer uses
  const used = new Set(reg.list.map((l) => l.ltype));
  const ltypes = [...LTYPES, ...EXTRA_LTYPES.filter((l) => used.has(l[0]))];
  return { units, U, version, layers: reg.list, ents, box, view, ltypes, hasPoints: ents.some((e) => e.t === 'POINT') };
}

/** Header section.  R2000 additionally needs $HANDSEED and the "current" pointers. */
function emitHeader(o, m, r2000, handseed) {
  const { U, box } = m;
  const e0 = box.empty ? [0, 0] : [box.x0, box.y0];
  const e1 = box.empty ? [0, 0] : [box.x1, box.y1];
  o.g(0, 'SECTION');
  o.g(2, 'HEADER');
  o.g(9, '$ACADVER');
  o.g(1, r2000 ? 'AC1015' : 'AC1009');
  o.g(9, '$DWGCODEPAGE');
  o.g(3, 'ANSI_1252');
  o.g(9, '$INSBASE');
  o.p(10, 0, 0, 0);
  o.g(9, '$EXTMIN');
  o.p(10, e0[0], e0[1], 0);
  o.g(9, '$EXTMAX');
  o.p(10, e1[0], e1[1], 0);
  o.g(9, '$LIMMIN');
  o.p(10, 0, 0);
  o.g(9, '$LIMMAX');
  o.p(10, U.limits[0], U.limits[1]);
  o.g(9, '$LTSCALE');
  o.r(40, 1);
  o.g(9, '$LUNITS');
  o.i(70, 2);
  o.g(9, '$LUPREC');
  o.i(70, 4);
  if (m.hasPoints) {
    o.g(9, '$PDMODE'); // make POINT entities visible (default 0 is a single pixel)
    o.i(70, 3);
    o.g(9, '$PDSIZE');
    o.r(40, 0);
  }
  if (r2000) {
    o.g(9, '$CLAYER');
    o.g(8, '0');
    o.g(9, '$CELTYPE');
    o.g(6, 'ByLayer');
    o.g(9, '$CECOLOR');
    o.i(62, 256);
    o.g(9, '$TEXTSTYLE');
    o.g(7, 'Standard');
    o.g(9, '$DIMSTYLE');
    o.g(2, 'Standard');
    o.g(9, '$HANDSEED');
    o.g(5, handseed);
  }
  o.g(9, '$MEASUREMENT');
  o.i(70, U.measurement);
  o.g(9, '$INSUNITS');
  o.i(70, U.insunits);
  o.g(0, 'ENDSEC');
}

/** Entities section (shared by R12 and R2000; `ctx` carries the R2000 handle allocator and owner). */
function emitEntities(o, m, ctx) {
  const r2000 = !!ctx;
  const head = (type, layer, sub, color) => {
    o.g(0, type);
    if (r2000) {
      o.g(5, ctx.alloc());
      o.g(330, ctx.owner);
      o.g(100, 'AcDbEntity');
    }
    o.g(8, layer);
    if (color) o.i(62, color);
    if (r2000 && sub) o.g(100, sub);
  };
  o.g(0, 'SECTION');
  o.g(2, 'ENTITIES');
  for (const e of m.ents) {
    switch (e.t) {
      case 'LINE':
        head('LINE', e.layer, 'AcDbLine', e.color);
        o.p(10, e.a[0], e.a[1], 0);
        o.p(11, e.b[0], e.b[1], 0);
        break;
      case 'CIRCLE':
        head('CIRCLE', e.layer, 'AcDbCircle', e.color);
        o.p(10, e.c[0], e.c[1], 0);
        o.r(40, e.r);
        break;
      case 'ARC':
        head('ARC', e.layer, 'AcDbCircle', e.color);
        o.p(10, e.c[0], e.c[1], 0);
        o.r(40, e.r);
        if (r2000) o.g(100, 'AcDbArc');
        o.r(50, e.s);
        o.r(51, e.e);
        break;
      case 'POLY':
        if (r2000) {
          head('LWPOLYLINE', e.layer, 'AcDbPolyline', e.color);
          o.i(90, e.pts.length);
          o.i(70, e.closed ? 1 : 0);
          e.pts.forEach((q, k) => {
            o.r(10, q[0]);
            o.r(20, q[1]);
            if (fmtReal(e.bul[k]) !== '0.0') o.r(42, e.bul[k]);
          });
        } else {
          head('POLYLINE', e.layer, null, e.color);
          o.i(66, 1);
          o.p(10, 0, 0, 0);
          o.i(70, e.closed ? 1 : 0);
          e.pts.forEach((q, k) => {
            head('VERTEX', e.layer, null, e.color);
            o.p(10, q[0], q[1], 0);
            if (fmtReal(e.bul[k]) !== '0.0') o.r(42, e.bul[k]);
          });
          head('SEQEND', e.layer);
        }
        break;
      case 'TEXT':
        head('TEXT', e.layer, 'AcDbText', e.color);
        o.p(10, e.p[0], e.p[1], 0);
        o.r(40, e.h);
        o.g(1, dxfString(e.text));
        if (e.rot !== 0) o.r(50, e.rot);
        if (e.align !== 'left') {
          o.i(72, e.align === 'center' ? 1 : 2);
          o.p(11, e.p[0], e.p[1], 0); // alignment point: the anchor for centre/right justification
        }
        if (r2000) o.g(100, 'AcDbText');
        break;
      case 'POINT':
        head('POINT', e.layer, 'AcDbPoint', e.color);
        o.p(10, e.p[0], e.p[1], 0);
        break;
      case 'SOLID':
        head('SOLID', e.layer, 'AcDbTrace', e.color);
        e.pts.forEach((q, k) => o.p(10 + k, q[0], q[1], 0));
        break;
    }
  }
  o.g(0, 'ENDSEC');
}

/** R12 *ACTIVE viewport record body (shared with R2000 which adds a subclass marker). */
function emitVportBody(o, m, r2000) {
  const { view } = m;
  o.g(2, '*ACTIVE');
  o.i(70, 0);
  o.p(10, 0, 0);
  o.p(11, 1, 1);
  o.p(12, view.cx, view.cy);
  o.p(13, 0, 0);
  o.p(14, 0.5, 0.5);
  o.p(15, 0.5, 0.5);
  o.p(16, 0, 0, 1);
  o.p(17, 0, 0, 0);
  o.r(40, view.h);
  o.r(41, 1);
  o.r(42, 50);
  o.r(43, 0);
  o.r(44, 0);
  o.r(50, 0);
  o.r(51, 0);
  o.i(71, 0);
  o.i(72, 1000);
  o.i(73, 1);
  o.i(74, 3);
  o.i(75, 0);
  o.i(76, 0);
  o.i(77, 0);
  o.i(78, 0);
  if (r2000) {
    o.i(281, 0);
    o.i(65, 0);
    o.r(146, 0);
  }
}

function emitR12(m) {
  const o = new Out();
  const k = m.U.k;
  emitHeader(o, m, false);
  o.g(0, 'SECTION');
  o.g(2, 'TABLES');
  // VPORT
  o.g(0, 'TABLE');
  o.g(2, 'VPORT');
  o.i(70, 1);
  o.g(0, 'VPORT');
  emitVportBody(o, m, false);
  o.g(0, 'ENDTAB');
  // LTYPE
  o.g(0, 'TABLE');
  o.g(2, 'LTYPE');
  o.i(70, m.ltypes.length);
  for (const [name, desc, pat] of m.ltypes) {
    o.g(0, 'LTYPE');
    o.g(2, name);
    o.i(70, 0);
    o.g(3, desc);
    o.i(72, 65);
    o.i(73, pat.length);
    o.r(40, pat.reduce((s, d) => s + Math.abs(d), 0) * k);
    for (const d of pat) o.r(49, d * k);
  }
  o.g(0, 'ENDTAB');
  // LAYER
  o.g(0, 'TABLE');
  o.g(2, 'LAYER');
  o.i(70, m.layers.length);
  for (const l of m.layers) {
    o.g(0, 'LAYER');
    o.g(2, l.name);
    o.i(70, 0);
    o.i(62, l.color);
    o.g(6, l.ltype);
  }
  o.g(0, 'ENDTAB');
  // STYLE
  o.g(0, 'TABLE');
  o.g(2, 'STYLE');
  o.i(70, 1);
  o.g(0, 'STYLE');
  o.g(2, 'STANDARD');
  o.i(70, 0);
  o.r(40, 0);
  o.r(41, 1);
  o.r(50, 0);
  o.i(71, 0);
  o.r(42, m.U.textH);
  o.g(3, 'txt');
  o.g(0, 'ENDTAB');
  o.g(0, 'ENDSEC');
  // BLOCKS (empty but present)
  o.g(0, 'SECTION');
  o.g(2, 'BLOCKS');
  o.g(0, 'ENDSEC');
  emitEntities(o, m, null);
  o.g(0, 'EOF');
  return o.text();
}

/** DIMSTYLE "Standard" (nothing in a JDCAD export uses it, but DXF readers expect the record to exist). */
function emitDimstyle(o, mm) {
  const R = [
    [40, 1], [41, mm ? 2.5 : 0.18], [42, mm ? 0.625 : 0.0625], [43, mm ? 3.75 : 0.38], [44, mm ? 1.25 : 0.18],
    [45, 0], [46, 0], [47, 0], [48, 0],
    [140, mm ? 2.5 : 0.18], [141, mm ? 2.5 : 0.09], [142, 0], [143, mm ? 0.03937007874 : 25.4], [144, 1],
    [145, 0], [146, 1], [147, mm ? 0.625 : 0.09], [148, 0],
  ];
  const I = [
    [71, 0], [72, 0], [73, mm ? 0 : 1], [74, mm ? 0 : 1], [75, 0], [76, 0], [77, mm ? 1 : 0], [78, mm ? 8 : 0], [79, 3],
    [170, 0], [171, 3], [172, 1], [173, 0], [174, 0], [175, 0], [176, 0], [177, 0], [178, 0], [179, 2],
    [271, mm ? 2 : 4], [272, mm ? 2 : 4], [273, 2], [274, 3], [275, 0], [276, 0], [277, 2], [278, 46], [279, 0],
    [280, 0], [281, 0], [282, 0], [283, 0], [284, mm ? 8 : 0], [285, 0], [286, 0], [288, 0], [289, 3],
    [371, -2], [372, -2],
  ];
  for (const [c, v] of R) o.r(c, v);
  for (const [c, v] of I) o.i(c, v);
}

/** One paper/model LAYOUT object (plot settings + layout), mirrors what other DXF writers produce. */
function emitLayout(o, m, h, name, tab, owner, blockRecord, isModel) {
  const { U, box } = m;
  const mm = m.units === 'mm';
  o.g(0, 'LAYOUT');
  o.g(5, h);
  o.g(330, owner);
  o.g(100, 'AcDbPlotSettings');
  o.g(4, U.paper);
  const margin = 6.35; // mm (0.25 in) unprintable margin, plot settings are always in millimetres
  o.r(40, margin);
  o.r(41, margin);
  o.r(42, margin);
  o.r(43, margin);
  o.r(44, U.paperMM[0]);
  o.r(45, U.paperMM[1]);
  o.r(46, 0);
  o.r(47, 0);
  o.r(48, 0);
  o.r(49, 0);
  o.r(140, 0);
  o.r(141, 0);
  o.r(142, 1);
  o.r(143, 1);
  o.i(70, isModel ? 1024 : 0);
  o.i(72, mm ? 1 : 0);
  o.i(73, 0);
  o.i(74, 5);
  o.i(75, 16);
  o.i(76, 0);
  o.i(77, 2);
  o.i(78, 300);
  o.r(147, 1);
  o.r(148, 0);
  o.r(149, 0);
  o.g(100, 'AcDbLayout');
  o.g(1, name);
  o.i(70, 1);
  o.i(71, tab);
  o.p(10, 0, 0);
  o.p(11, U.limits[0], U.limits[1]);
  o.p(12, 0, 0, 0);
  const useBox = isModel && !box.empty;
  o.p(14, useBox ? box.x0 : 0, useBox ? box.y0 : 0, 0);
  o.p(15, useBox ? box.x1 : 0, useBox ? box.y1 : 0, 0);
  o.r(146, 0);
  o.p(13, 0, 0, 0);
  o.p(16, 1, 0, 0);
  o.p(17, 0, 1, 0);
  o.i(76, 1);
  o.g(330, blockRecord);
}

function emitR2000(m) {
  const mm = m.units === 'mm';
  const k = m.U.k;
  let seed = 0x10;
  const alloc = () => (seed++).toString(16).toUpperCase();
  // fixed table handles (DXF convention) + allocated structural handles
  const h = {
    BLOCK_RECORD: '1', LAYER: '2', STYLE: '3', LTYPE: '5', VIEW: '6', UCS: '7', VPORT: '8', APPID: '9', DIMSTYLE: 'A', ROOT: 'C',
  };
  const lt = {};
  for (const n of ['ByBlock', 'ByLayer', 'Continuous', ...m.ltypes.slice(1).map((l) => l[0])]) lt[n] = alloc();
  const hLayer = m.layers.map(() => alloc());
  const hStyle = alloc();
  const hAppid = alloc();
  const hDim = alloc();
  const hVport = alloc();
  const brModel = alloc();
  const brPaper = alloc();
  const blkModel = alloc();
  const endModel = alloc();
  const blkPaper = alloc();
  const endPaper = alloc();
  const dGroup = alloc();
  const dLayout = alloc();
  const dMline = alloc();
  const dPlotSet = alloc();
  const dPlotStyle = alloc();
  const placeholder = alloc();
  const layoutModel = alloc();
  const layoutPaper = alloc();
  const mlStyle = alloc();

  const o = new Out();
  const table = (name, handle, count) => {
    o.g(0, 'TABLE');
    o.g(2, name);
    o.g(5, handle);
    o.g(330, '0');
    o.g(100, 'AcDbSymbolTable');
    o.i(70, count);
  };
  const rec = (type, handle, owner, sub) => {
    o.g(0, type);
    o.g(5, handle);
    o.g(330, owner);
    o.g(100, 'AcDbSymbolTableRecord');
    o.g(100, sub);
  };

  // CLASSES: only the classes of the non-built-in objects we write
  o.g(0, 'SECTION');
  o.g(2, 'CLASSES');
  for (const [dxf, cpp] of [['ACDBDICTIONARYWDFLT', 'AcDbDictionaryWithDefault'], ['ACDBPLACEHOLDER', 'AcDbPlaceHolder'], ['LAYOUT', 'AcDbLayout']]) {
    o.g(0, 'CLASS');
    o.g(1, dxf);
    o.g(2, cpp);
    o.g(3, 'ObjectDBX Classes');
    o.i(90, 0);
    o.i(280, 0);
    o.i(281, 0);
  }
  o.g(0, 'ENDSEC');

  // TABLES
  o.g(0, 'SECTION');
  o.g(2, 'TABLES');
  table('VPORT', h.VPORT, 1);
  rec('VPORT', hVport, h.VPORT, 'AcDbViewportTableRecord');
  emitVportBody(o, m, true);
  o.g(0, 'ENDTAB');

  table('LTYPE', h.LTYPE, 2 + m.ltypes.length);
  for (const [name, desc, pat, handle] of [
    ['ByBlock', null, [], lt.ByBlock],
    ['ByLayer', null, [], lt.ByLayer],
    ['Continuous', 'Solid line', [], lt.Continuous],
    ...m.ltypes.slice(1).map((l) => [l[0], l[1], l[2], lt[l[0]]]),
  ]) {
    rec('LTYPE', handle, h.LTYPE, 'AcDbLinetypeTableRecord');
    o.g(2, name);
    o.i(70, 0);
    if (desc) o.g(3, desc);
    o.i(72, 65);
    o.i(73, pat.length);
    o.r(40, pat.reduce((s, d) => s + Math.abs(d), 0) * k);
    for (const d of pat) {
      o.r(49, d * k);
      o.i(74, 0);
    }
  }
  o.g(0, 'ENDTAB');

  table('LAYER', h.LAYER, m.layers.length);
  m.layers.forEach((l, i) => {
    rec('LAYER', hLayer[i], h.LAYER, 'AcDbLayerTableRecord');
    o.g(2, l.name);
    o.i(70, 0);
    o.i(62, l.color);
    o.g(6, l.ltype === 'CONTINUOUS' ? 'Continuous' : l.ltype);
    o.i(370, -3);
    o.g(390, placeholder);
  });
  o.g(0, 'ENDTAB');

  table('STYLE', h.STYLE, 1);
  rec('STYLE', hStyle, h.STYLE, 'AcDbTextStyleTableRecord');
  o.g(2, 'Standard');
  o.i(70, 0);
  o.r(40, 0);
  o.r(41, 1);
  o.r(50, 0);
  o.i(71, 0);
  o.r(42, m.U.textH);
  o.g(3, 'txt');
  o.g(0, 'ENDTAB');

  table('VIEW', h.VIEW, 0);
  o.g(0, 'ENDTAB');
  table('UCS', h.UCS, 0);
  o.g(0, 'ENDTAB');

  table('APPID', h.APPID, 1);
  rec('APPID', hAppid, h.APPID, 'AcDbRegAppTableRecord');
  o.g(2, 'ACAD');
  o.i(70, 0);
  o.g(0, 'ENDTAB');

  table('DIMSTYLE', h.DIMSTYLE, 1);
  o.g(0, 'DIMSTYLE');
  o.g(105, hDim);
  o.g(330, h.DIMSTYLE);
  o.g(100, 'AcDbSymbolTableRecord');
  o.g(100, 'AcDbDimStyleTableRecord');
  o.g(2, 'Standard');
  o.i(70, 0);
  emitDimstyle(o, mm);
  o.g(0, 'ENDTAB');

  table('BLOCK_RECORD', h.BLOCK_RECORD, 2);
  rec('BLOCK_RECORD', brModel, h.BLOCK_RECORD, 'AcDbBlockTableRecord');
  o.g(2, '*Model_Space');
  o.g(340, layoutModel);
  rec('BLOCK_RECORD', brPaper, h.BLOCK_RECORD, 'AcDbBlockTableRecord');
  o.g(2, '*Paper_Space');
  o.g(340, layoutPaper);
  o.g(0, 'ENDTAB');
  o.g(0, 'ENDSEC');

  // BLOCKS: the two mandatory space blocks
  o.g(0, 'SECTION');
  o.g(2, 'BLOCKS');
  for (const [name, br, begin, end] of [['*Model_Space', brModel, blkModel, endModel], ['*Paper_Space', brPaper, blkPaper, endPaper]]) {
    o.g(0, 'BLOCK');
    o.g(5, begin);
    o.g(330, br);
    o.g(100, 'AcDbEntity');
    o.g(8, '0');
    o.g(100, 'AcDbBlockBegin');
    o.g(2, name);
    o.i(70, 0);
    o.p(10, 0, 0, 0);
    o.g(3, name);
    o.g(0, 'ENDBLK');
    o.g(5, end);
    o.g(330, br);
    o.g(100, 'AcDbEntity');
    o.g(8, '0');
    o.g(100, 'AcDbBlockEnd');
  }
  o.g(0, 'ENDSEC');

  emitEntities(o, m, { alloc, owner: brModel });

  // OBJECTS: root dictionary, layouts, plot-style and mline-style defaults
  const dict = (handle, owner, entries) => {
    o.g(0, 'DICTIONARY');
    o.g(5, handle);
    o.g(330, owner);
    o.g(100, 'AcDbDictionary');
    o.i(281, 1);
    for (const [name, target] of entries) {
      o.g(3, name);
      o.g(350, target);
    }
  };
  o.g(0, 'SECTION');
  o.g(2, 'OBJECTS');
  dict(h.ROOT, '0', [['ACAD_GROUP', dGroup], ['ACAD_LAYOUT', dLayout], ['ACAD_MLINESTYLE', dMline], ['ACAD_PLOTSETTINGS', dPlotSet], ['ACAD_PLOTSTYLENAME', dPlotStyle]]);
  dict(dGroup, h.ROOT, []);
  dict(dLayout, h.ROOT, [['Model', layoutModel], ['Layout1', layoutPaper]]);
  dict(dMline, h.ROOT, [['Standard', mlStyle]]);
  dict(dPlotSet, h.ROOT, []);
  o.g(0, 'ACDBDICTIONARYWDFLT');
  o.g(5, dPlotStyle);
  o.g(330, h.ROOT);
  o.g(100, 'AcDbDictionary');
  o.i(281, 1);
  o.g(3, 'Normal');
  o.g(350, placeholder);
  o.g(100, 'AcDbDictionaryWithDefault');
  o.g(340, placeholder);
  o.g(0, 'ACDBPLACEHOLDER');
  o.g(5, placeholder);
  o.g(330, dPlotStyle);
  emitLayout(o, m, layoutModel, 'Model', 0, dLayout, brModel, true);
  emitLayout(o, m, layoutPaper, 'Layout1', 1, dLayout, brPaper, false);
  o.g(0, 'MLINESTYLE');
  o.g(5, mlStyle);
  o.g(102, '{ACAD_REACTORS');
  o.g(330, dMline);
  o.g(102, '}');
  o.g(330, dMline);
  o.g(100, 'AcDbMlineStyle');
  o.g(2, 'Standard');
  o.i(70, 0);
  o.i(62, 256);
  o.r(51, 90);
  o.r(52, 90);
  o.i(71, 2);
  o.r(49, 0.5);
  o.i(62, 256);
  o.g(6, 'BYLAYER');
  o.r(49, -0.5);
  o.i(62, 256);
  o.g(6, 'BYLAYER');
  o.g(0, 'ENDSEC');
  o.g(0, 'EOF');

  const head = new Out();
  emitHeader(head, m, true, seed.toString(16).toUpperCase());
  return head.text() + o.text();
}

/**
 * Write a document as ASCII DXF.  Throws TypeError/RangeError on malformed input (never writes NaN/Infinity,
 * unknown entity types or an unknown unit system).  Zero-size circles/arcs, one-point polylines and empty
 * text are dropped.  Full-sweep ARCs are written as CIRCLEs.
 * @param {{units?:'in'|'mm', layers?:Array, entities?:Array, version?:'R12'|'R2000'}} doc
 * @returns {string} LF-terminated text (use toCRLF() for Windows line endings)
 */
export function writeDXF(doc) {
  if (!doc || typeof doc !== 'object') throw new TypeError('writeDXF: doc must be an object');
  const units = doc.units === undefined ? 'in' : String(doc.units).toLowerCase();
  if (units !== 'in' && units !== 'mm') throw new RangeError(`writeDXF: units must be 'in' or 'mm' (got ${doc.units})`);
  const v = doc.version === undefined ? 'R12' : String(doc.version).toUpperCase();
  let version;
  if (v === 'R12' || v === 'AC1009') version = 'R12';
  else if (v === 'R2000' || v === 'AC1015') version = 'R2000';
  else throw new RangeError(`writeDXF: version must be 'R12' or 'R2000' (got ${doc.version})`);
  const model = buildModel(doc, units, version);
  return version === 'R2000' ? emitR2000(model) : emitR12(model);
}

// ═══════════════════════════════════════════════════════════════════════════
//                                  READER
// ═══════════════════════════════════════════════════════════════════════════

/**
 * $INSUNITS code -> [short name, mult, div]: inches = value * mult / div.
 * Metric units divide (25.4 mm / 25.4 is exactly 1 in; multiplying by 1/25.4 would give 0.9999999999999999).
 */
const INSUNITS = {
  1: ['in', 1, 1],
  2: ['ft', 12, 1],
  3: ['mi', 63360, 1],
  4: ['mm', 1, MM_PER_IN],
  5: ['cm', 1, 2.54],
  6: ['m', 1, 0.0254],
  7: ['km', 1000, 0.0254],
  8: ['uin', 1e-6, 1],
  9: ['mil', 0.001, 1],
  10: ['yd', 36, 1],
  11: ['A', 1e-10, 0.0254],
  12: ['nm', 1e-9, 0.0254],
  13: ['um', 1e-6, 0.0254],
  14: ['dm', 0.1, 0.0254],
  15: ['dam', 10, 0.0254],
  16: ['hm', 100, 0.0254],
};
const UNIT_ALIASES = {
  in: 1, inch: 1, inches: 1, ft: 2, foot: 2, feet: 2, mm: 4, millimeter: 4, millimeters: 4, millimetre: 4, millimetres: 4,
  cm: 5, centimeter: 5, centimeters: 5, m: 6, meter: 6, meters: 6, metre: 6, metres: 6,
};

const DEFAULT_CHORD_TOL = 0.01; // inches
const MIN_SPLINE_SAMPLES = 64; // per knot span
const MAX_SPLINE_SAMPLES = 4096; // per knot span
const MAX_SPLINE_POINTS = 200_000; // per entity: the refinement budget is shared between its spans
const MAX_OUTPUT = 2_000_000; // safety valves against block bombs: entities (and INSERT instances) ...
const MAX_VERTICES = 5_000_000; // ... and total polyline vertices in the result
const MAX_BLOCK_DEPTH = 16;

/** Decode input: strings pass through; byte buffers are read as UTF-8 and fall back to windows-1252. */
function decodeInput(input) {
  if (typeof input === 'string') return input.replace(/^﻿/, '');
  if (input && typeof input.byteLength === 'number') {
    const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
    } catch {
      return new TextDecoder('windows-1252').decode(bytes);
    }
  }
  throw new TypeError('readDXF: input must be a string (or an ArrayBuffer / typed array of bytes)');
}

/** Split into (group code, raw value) pairs.  Blank code lines and non-numeric code lines are skipped (re-sync). */
function tokenize(text, notes) {
  const lines = text.split(/\r\n|\n|\r/);
  const codes = [];
  const vals = [];
  let bad = 0;
  for (let i = 0; i < lines.length; ) {
    const cl = lines[i].trim();
    if (cl === '') {
      i++;
      continue;
    }
    if (!/^[+-]?\d+$/.test(cl)) {
      bad++;
      i++;
      continue;
    }
    if (i + 1 >= lines.length) break;
    codes.push(parseInt(cl, 10));
    vals.push(lines[i + 1]);
    i += 2;
  }
  if (bad) notes(`skipped ${bad} malformed line(s) while tokenizing`);
  return { codes, vals };
}

const parseNum = (s) => {
  const t = String(s).trim();
  if (t === '') return NaN;
  const n = Number(t);
  return Number.isNaN(n) ? parseFloat(t.replace(/d/i, 'e')) : n;
};
/** parseNum that never returns NaN or +-Infinity (those become `d`). */
const finiteNum = (s, d = 0) => {
  const n = parseNum(s);
  return Number.isFinite(n) ? n : d;
};

/** One DXF record: group 0 type plus its (code, value) groups in file order. */
class Rec {
  constructor(type) {
    this.type = type;
    this.c = [];
    this.v = [];
  }
  get(code) {
    const i = this.c.indexOf(code);
    return i < 0 ? undefined : this.v[i];
  }
  num(code, d = 0) {
    const s = this.get(code);
    if (s === undefined) return d;
    const n = parseNum(s);
    return Number.isFinite(n) ? n : d;
  }
  str(code, d = '') {
    const s = this.get(code);
    return s === undefined ? d : s.trim();
  }
  has(code) {
    return this.c.indexOf(code) >= 0;
  }
}

function buildRecords(codes, vals, from, to) {
  const recs = [];
  let cur = null;
  for (let i = from; i < to; i++) {
    if (codes[i] === 0) {
      cur = new Rec(vals[i].trim().toUpperCase());
      recs.push(cur);
    } else if (cur) {
      cur.c.push(codes[i]);
      cur.v.push(vals[i]);
    }
  }
  return recs;
}

/** Group POLYLINE+VERTEX*+SEQEND and INSERT+ATTRIB*+SEQEND runs into single items. */
function groupItems(recs) {
  const items = [];
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.type === 'POLYLINE') {
      const verts = [];
      let j = i + 1;
      while (j < recs.length && recs[j].type === 'VERTEX') verts.push(recs[j++]);
      if (j < recs.length && recs[j].type === 'SEQEND') j++;
      items.push({ type: 'POLYLINE', rec: r, verts });
      i = j - 1;
    } else if (r.type === 'INSERT' && r.num(66, 0) === 1) {
      let j = i + 1;
      while (j < recs.length && recs[j].type === 'ATTRIB') j++;
      if (j < recs.length && recs[j].type === 'SEQEND') j++;
      items.push({ type: 'INSERT', rec: r });
      i = j - 1;
    } else if (r.type !== 'SEQEND' && r.type !== 'VERTEX' && r.type !== 'EOF' && r.type !== 'ENDSEC') {
      items.push({ type: r.type, rec: r });
    }
  }
  return items;
}

// ───────────────────────── text decoding ─────────────────────────

/** Decode DXF single-line text codes: \U+XXXX, %%d %%p %%c, %%nnn, %%u/%%o toggles. */
function decodeText(s) {
  return s
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%%%/g, '\u0001')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%(\d{3})/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/%%[uUoOkK]/g, '')
    .replace(/\u0001/g, '%');
}

/** Strip MTEXT inline formatting (fonts, colours, stacking, groups) and decode escapes. */
function cleanMText(s) {
  // escaped \\ \{ \} are parked in private-use characters (decodeText has its own placeholder, so keep these apart)
  let t = s.replace(/\\\\/g, '').replace(/\\\{/g, '').replace(/\\\}/g, '');
  t = t
    .replace(/\\P/g, '\n')
    .replace(/\\~/g, ' ')
    .replace(/\\[Ff][^;]*;/g, '')
    .replace(/\\[HhWwTtQqCcAa][^;]*;/g, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/\\S([^;^/#]*)[\^/#]([^;]*);/g, '$1/$2')
    .replace(/[{}]/g, '');
  t = decodeText(t);
  return t.replace(//g, '\\').replace(//g, '{').replace(//g, '}');
}

// ───────────────────────── affine transforms (INSERT) ─────────────────────────
// M = [a, b, c, d, e, f]:  x' = a x + c y + e,  y' = b x + d y + f

const MIRROR_X = [-1, 0, 0, 1, 0, 0];

/** A∘B: apply B first, then A. */
function mulM(A, B) {
  return [
    A[0] * B[0] + A[2] * B[1],
    A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3],
    A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4],
    A[1] * B[4] + A[3] * B[5] + A[5],
  ];
}
const applyM = (M, p) => [M[0] * p[0] + M[2] * p[1] + M[4], M[1] * p[0] + M[3] * p[1] + M[5]];

/** Block-space -> parent-space matrix of an INSERT (base point, scale, rotation, translation). */
function insertMatrix(base, sx, sy, rot, tx, ty) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const a = c * sx;
  const b = s * sx;
  const cc = -s * sy;
  const d = c * sy;
  return [a, b, cc, d, tx - (a * base[0] + cc * base[1]), ty - (b * base[0] + d * base[1])];
}

/** Sample a circular arc (CCW from a0 over `sweep`) into n+1 points. */
function arcPoints(c, r, a0, sweep, n) {
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const a = a0 + (sweep * k) / n;
    pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return pts;
}

/** Vertices of a (possibly bulged) polyline with every bulge arc replaced by chord-tolerance line segments. */
function tessellate(e, tol) {
  const n = e.pts.length;
  const segs = e.closed ? n : n - 1;
  const out = [];
  for (let i = 0; i < segs; i++) {
    const p0 = e.pts[i];
    const p1 = e.pts[(i + 1) % n];
    out.push(p0);
    const arc = bulgeToArc(p0, p1, e.bulges[i]);
    if (arc) {
      const k = segCount(arc.sweep, arc.r, tol);
      // walk from p0 to p1 along the arc regardless of its CCW/CW orientation
      const start = e.bulges[i] > 0 ? arc.a0 : arc.a1;
      const sweep = e.bulges[i] > 0 ? arc.sweep : -arc.sweep;
      const pts = arcPoints(arc.c, arc.r, start, sweep, k);
      for (let j = 1; j < k; j++) out.push(pts[j]);
    }
  }
  if (!e.closed) out.push(e.pts[n - 1]);
  return out;
}

/** Apply an affine matrix to one internal entity.  Returns a list (arcs/circles may become polylines). */
function xformEntity(e, M, ctx) {
  const s1 = Math.hypot(M[0], M[1]);
  const s2 = Math.hypot(M[2], M[3]);
  if (!(s1 > 1e-12) || !(s2 > 1e-12)) {
    ctx.note('ignored entity collapsed by a zero-scale INSERT');
    return [];
  }
  const det = M[0] * M[3] - M[1] * M[2];
  const sim = Math.abs(s1 - s2) <= 1e-9 * Math.max(s1, s2) && Math.abs(M[0] * M[2] + M[1] * M[3]) <= 1e-9 * s1 * s2;
  const mirrored = det < 0;
  const phi = Math.atan2(M[1], M[0]);
  const tolSrc = ctx.tol / Math.max(s1, s2);
  switch (e.type) {
    case 'line':
      return [{ ...e, a: applyM(M, e.a), b: applyM(M, e.b) }];
    case 'point':
      return [{ ...e, p: applyM(M, e.p) }];
    case 'text':
      return [{ ...e, p: applyM(M, e.p), h: e.h * s2, rot: mirrored ? phi - e.rot : e.rot + phi }];
    case 'circle':
      if (sim) return [{ ...e, c: applyM(M, e.c), r: e.r * s1 }];
      return [{ type: 'polyline', layer: e.layer, closed: true, ...flatten(arcPoints(e.c, e.r, 0, TAU, segCount(TAU, e.r, tolSrc)).slice(0, -1), M) }];
    case 'arc': {
      if (sim) {
        return [{ ...e, c: applyM(M, e.c), r: e.r * s1, a0: normRad(mirrored ? phi - e.a1 : e.a0 + phi), a1: normRad(mirrored ? phi - e.a0 : e.a1 + phi) }];
      }
      const sweep = normRad(e.a1 - e.a0) || TAU;
      return [{ type: 'polyline', layer: e.layer, closed: false, ...flatten(arcPoints(e.c, e.r, e.a0, sweep, segCount(sweep, e.r, tolSrc)), M) }];
    }
    case 'polyline':
      if (sim) {
        return [{ ...e, pts: e.pts.map((q) => applyM(M, q)), bulges: mirrored ? e.bulges.map((b) => nz(-b)) : e.bulges.slice() }];
      }
      return [{ type: 'polyline', layer: e.layer, closed: e.closed, ...flatten(tessellate(e, tolSrc), M) }];
  }
  return [];
}
function flatten(pts, M) {
  const mapped = pts.map((q) => applyM(M, q));
  return { pts: mapped, bulges: mapped.map(() => 0) };
}

/** Final conversion of an internal entity to the public shape in inches (always a fresh object, -0 removed). */
function scaleOut(e, toIn, layer) {
  const P = (p) => [nz(toIn(p[0])), nz(toIn(p[1]))];
  switch (e.type) {
    case 'line':
      return { type: 'line', a: P(e.a), b: P(e.b), layer };
    case 'circle':
      return { type: 'circle', c: P(e.c), r: toIn(e.r), layer };
    case 'arc':
      return { type: 'arc', c: P(e.c), r: toIn(e.r), a0: e.a0, a1: e.a1, layer };
    case 'polyline':
      return { type: 'polyline', pts: e.pts.map(P), bulges: e.bulges.map(nz), closed: e.closed, layer };
    case 'point':
      return { type: 'point', p: P(e.p), layer };
    case 'text':
      return { type: 'text', p: P(e.p), text: e.text, h: nz(toIn(e.h)), layer, rot: nz(e.rot), align: e.align };
  }
  return null;
}

// ───────────────────────── NURBS (SPLINE) ─────────────────────────

/** de Boor evaluation in span k on homogeneous control points [x*w, y*w, w]; returns the projected [x, y]. */
function deBoor(k, u, p, U, P) {
  const d = [];
  for (let j = 0; j <= p; j++) d.push(P[k - p + j].slice());
  for (let r = 1; r <= p; r++) {
    for (let j = p; j >= r; j--) {
      const i = k - p + j;
      const den = U[i + p - r + 1] - U[i];
      const a = den === 0 ? 0 : (u - U[i]) / den;
      for (let c = 0; c < 3; c++) d[j][c] = (1 - a) * d[j - 1][c] + a * d[j][c];
    }
  }
  const w = d[p][2];
  return [d[p][0] / w, d[p][1] / w];
}

const clampedUniformKnots = (n, p) => {
  const U = [];
  for (let i = 0; i <= p; i++) U.push(0);
  for (let j = 1; j <= n - p; j++) U.push(j / (n - p + 1));
  for (let i = 0; i <= p; i++) U.push(1);
  return U;
};

function distPointSeg(q, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(q[0] - (a[0] + t * dx), q[1] - (a[1] + t * dy));
}

/**
 * Sample a piecewise-parametric curve.  `spans` = [[u0, u1, k], ...]; `evalAt(k, u)` -> [x, y].
 * Each span gets at least `minPer` segments, doubled until the chord deviation at segment midpoints is <= tol.
 */
function sampleSpans(spans, evalAt, tol, minPer) {
  const out = [];
  const cap = Math.max(minPer, Math.min(MAX_SPLINE_SAMPLES, Math.floor(MAX_SPLINE_POINTS / Math.max(1, spans.length))));
  for (const [u0, u1, k] of spans) {
    let N = minPer;
    let pts;
    for (;;) {
      pts = [];
      for (let j = 0; j <= N; j++) pts.push(evalAt(k, j === N ? u1 : u0 + ((u1 - u0) * j) / N));
      if (N >= cap) break;
      let ok = true;
      for (let j = 0; j < N && ok; j++) {
        const mid = evalAt(k, u0 + ((u1 - u0) * (j + 0.5)) / N);
        if (distPointSeg(mid, pts[j], pts[j + 1]) > tol) ok = false;
      }
      if (ok) break;
      N *= 2;
    }
    const last = out[out.length - 1];
    if (last && Math.hypot(last[0] - pts[0][0], last[1] - pts[0][1]) < 1e-12 * (1 + Math.abs(last[0]) + Math.abs(last[1]))) pts.shift();
    for (const q of pts) out.push(q);
  }
  return out;
}

/** Sample a NURBS curve over its domain [U[p], U[n+1]] (one span per non-empty knot interval). */
function sampleNurbs(P, U, p, tol, minPer) {
  const spans = [];
  for (let k = p; k < P.length; k++) if (U[k + 1] > U[k]) spans.push([U[k], U[k + 1], k]);
  return sampleSpans(spans, (k, u) => deBoor(k, u, p, U, P), tol, minPer);
}

/** Second derivatives M of a cubic spline through y (knot spacing h); natural ends, or clamped to slopes d0/dn. */
function splineSecondDerivs(y, h, d0, dn) {
  const n = y.length - 1;
  const a = new Array(n + 1).fill(0);
  const b = new Array(n + 1).fill(1);
  const c = new Array(n + 1).fill(0);
  const r = new Array(n + 1).fill(0);
  for (let i = 1; i < n; i++) {
    a[i] = h[i - 1];
    b[i] = 2 * (h[i - 1] + h[i]);
    c[i] = h[i];
    r[i] = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1]);
  }
  if (d0 !== undefined) {
    b[0] = 2 * h[0];
    c[0] = h[0];
    r[0] = 6 * ((y[1] - y[0]) / h[0] - d0);
  }
  if (dn !== undefined) {
    a[n] = h[n - 1];
    b[n] = 2 * h[n - 1];
    r[n] = 6 * (dn - (y[n] - y[n - 1]) / h[n - 1]);
  }
  for (let i = 1; i <= n; i++) {
    // Thomas algorithm (the matrix is diagonally dominant)
    const f = a[i] / b[i - 1];
    b[i] -= f * c[i - 1];
    r[i] -= f * r[i - 1];
  }
  const M = new Array(n + 1);
  M[n] = r[n] / b[n];
  for (let i = n - 1; i >= 0; i--) M[i] = (r[i] - c[i] * M[i + 1]) / b[i];
  return M;
}

/**
 * Spline through SPLINE fit points the way CAD applications build it when a file has no control points:
 * cubic, chord-length parameter, C2, natural end conditions (or clamped to the end tangents t0/t1 when both exist).
 * Returns { spans, evalAt } for sampleSpans, or null if there are fewer than two distinct points.
 */
function fitSpline(Q, t0, t1) {
  const pts = Q.filter((q, i) => i === 0 || Math.hypot(q[0] - Q[i - 1][0], q[1] - Q[i - 1][1]) > 1e-12);
  const n = pts.length - 1;
  if (n < 1) return null;
  const s = [0];
  for (let i = 1; i <= n; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const h = s.slice(1).map((v, i) => v - s[i]);
  const M = [0, 1].map((c) => splineSecondDerivs(pts.map((q) => q[c]), h, t0 && t1 ? t0[c] : undefined, t0 && t1 ? t1[c] : undefined));
  const evalAt = (k, t) => {
    const A = (s[k + 1] - t) / h[k];
    const B = (t - s[k]) / h[k];
    const f = (h[k] * h[k]) / 6;
    return [0, 1].map((c) => A * pts[k][c] + B * pts[k + 1][c] + ((A * A * A - A) * M[c][k] + (B * B * B - B) * M[c][k + 1]) * f);
  };
  return { spans: h.map((_, k) => [s[k], s[k + 1], k]), evalAt };
}

// ───────────────────────── entity conversion (file units, WCS) ─────────────────────────

/** +1 for a normal OCS, -1 for a mirrored one (extrusion -Z), 0 for tilted planes we cannot flatten. */
function ocsSign(r) {
  const x = r.num(210, 0);
  const y = r.num(220, 0);
  const z = r.num(230, 1);
  if (Math.abs(x) > 1e-9 || Math.abs(y) > 1e-9) return 0;
  return z < 0 ? -1 : 1;
}

function textAlign(h72) {
  return h72 === 1 || h72 === 4 ? 'center' : h72 === 2 ? 'right' : 'left';
}

function polyResult(layer, pts, bulges, closed) {
  return pts.length < 2 ? [] : [{ type: 'polyline', pts, bulges, closed, layer }];
}

function convertArc(r, layer, sign, ctx) {
  const rad = r.num(40, 0);
  if (!(rad > 0)) {
    ctx.note('ignored arc/circle with non-positive radius');
    return [];
  }
  let c = [r.num(10, 0), r.num(20, 0)];
  if (r.type === 'CIRCLE') {
    if (sign < 0) c = [-c[0], c[1]];
    return [{ type: 'circle', c, r: rad, layer }];
  }
  const s = r.num(50, 0);
  const e = r.num(51, 360);
  let a0 = normRad(s * DEG);
  let a1 = normRad(e * DEG);
  // Angles are taken modulo 360.  Identical values make a zero-length arc, but a start and end that coincide only
  // modulo 360 (0..360, -90..270) are the CAD convention for a full circle; so is a sweep that falls short of a
  // full turn by rounding only (359.9999 written for 360).
  if (Math.abs(e - s) < 1e-9) {
    ctx.note('ignored zero-length arc');
    return [];
  }
  const sweep = normRad((e - s) * DEG);
  if (sweep < 1e-9 || TAU - sweep < FULL_TURN_EPS) {
    if (sign < 0) c = [-c[0], c[1]];
    return [{ type: 'circle', c, r: rad, layer }];
  }
  if (sign < 0) {
    c = [-c[0], c[1]];
    [a0, a1] = [normRad(Math.PI - a1), normRad(Math.PI - a0)];
  }
  return [{ type: 'arc', c, r: rad, a0, a1, layer }];
}

function convertLwpolyline(r, layer, sign) {
  const flags = r.num(70, 0);
  const pts = [];
  const bulges = [];
  for (let i = 0; i < r.c.length; i++) {
    const code = r.c[i];
    if (code === 10) {
      pts.push([finiteNum(r.v[i]), 0]);
      bulges.push(0);
    } else if (code === 20 && pts.length) {
      pts[pts.length - 1][1] = finiteNum(r.v[i]);
    } else if (code === 42 && pts.length) {
      bulges[bulges.length - 1] = finiteNum(r.v[i]);
    }
  }
  if (sign < 0) {
    for (const q of pts) q[0] = -q[0];
    for (let i = 0; i < bulges.length; i++) bulges[i] = -bulges[i];
  }
  return polyResult(layer, pts, bulges, (flags & 1) === 1);
}

function convertPolyline(item, layer, sign, ctx) {
  const r = item.rec;
  const flags = r.num(70, 0);
  if (flags & (16 | 64)) {
    ctx.note('ignored polygon/polyface mesh');
    return [];
  }
  if (flags & 8) ctx.note('3D polyline flattened to XY');
  const pts = [];
  const bulges = [];
  for (const v of item.verts) {
    if (v.num(70, 0) & 16) continue; // spline frame control point (the fitted vertices follow)
    pts.push([v.num(10, 0), v.num(20, 0)]);
    bulges.push(v.num(42, 0));
  }
  if (sign < 0) {
    for (const q of pts) q[0] = -q[0];
    for (let i = 0; i < bulges.length; i++) bulges[i] = -bulges[i];
  }
  return polyResult(layer, pts, bulges, (flags & 1) === 1);
}

function convertSpline(r, layer, ctx) {
  const flags = r.num(70, 0);
  const knots = [];
  const weights = [];
  const ctrl = [];
  const fit = [];
  for (let i = 0; i < r.c.length; i++) {
    const v = parseNum(r.v[i]);
    switch (r.c[i]) {
      case 40: knots.push(v); break;
      case 41: weights.push(v); break;
      case 10: ctrl.push([v, 0]); break;
      case 20: if (ctrl.length) ctrl[ctrl.length - 1][1] = v; break;
      case 11: fit.push([v, 0]); break;
      case 21: if (fit.length) fit[fit.length - 1][1] = v; break;
    }
  }
  const finitePt = (q) => Number.isFinite(q[0]) && Number.isFinite(q[1]);
  if (fit.some((q) => !finitePt(q))) {
    ctx.note('SPLINE fit points with unreadable coordinates skipped');
    fit.splice(0, fit.length, ...fit.filter(finitePt));
  }
  let pts;
  let ends = null; // exact end points to snap to (clamped NURBS)
  if (ctrl.length >= 2 && ctrl.every(finitePt)) {
    const n = ctrl.length - 1;
    const p = Math.max(1, Math.min(Math.round(r.num(71, 3)), n));
    const valid = knots.length === n + p + 2 && knots.every((u, i) => Number.isFinite(u) && (i === 0 || u >= knots[i - 1])) && knots[n + 1] > knots[p];
    let U = knots;
    if (!valid) {
      ctx.note('SPLINE with missing/invalid knot vector: used clamped uniform knots');
      U = clampedUniformKnots(n, p);
    }
    const W = weights.length === ctrl.length && weights.every((w) => w > 0 && Number.isFinite(w)) ? weights : ctrl.map(() => 1);
    const P = ctrl.map((q, i) => [q[0] * W[i], q[1] * W[i], W[i]]);
    pts = sampleNurbs(P, U, p, ctx.tol, ctx.minSpline);
    if (U.slice(0, p + 1).every((u) => u === U[0]) && U.slice(-p - 1).every((u) => u === U[U.length - 1])) ends = [ctrl[0], ctrl[n]];
  } else if (fit.length >= 2) {
    const unit = (a, b) => {
      const l = Math.hypot(a, b);
      return l > 0 ? [a / l, b / l] : null;
    };
    const t0 = r.has(12) && r.has(13) ? unit(r.num(12, 0), r.num(22, 0)) : null;
    const t1 = r.has(12) && r.has(13) ? unit(r.num(13, 0), r.num(23, 0)) : null;
    const fs = fitSpline(fit, t0, t1);
    if (!fs) {
      ctx.note('ignored SPLINE whose fit points coincide');
      return [];
    }
    ctx.note('SPLINE defined by fit points only: rebuilt as a cubic spline through them');
    const minPer = Math.max(8, Math.min(ctx.minSpline, Math.floor(20000 / fs.spans.length)));
    pts = sampleSpans(fs.spans, fs.evalAt, ctx.tol, minPer);
    ends = [fit[0], fit[fit.length - 1]];
  } else {
    ctx.note('ignored SPLINE without control or fit points');
    return [];
  }
  if (pts.length < 2) return [];
  let closed = (flags & 1) === 1;
  let size = 1;
  for (const q of pts) size = Math.max(size, Math.abs(q[0]), Math.abs(q[1]));
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-9 * size) {
    pts.pop(); // curve closes on itself: drop the duplicated end point
    closed = true;
  } else if (ends) {
    pts[0] = [ends[0][0], ends[0][1]];
    pts[pts.length - 1] = [ends[1][0], ends[1][1]];
  }
  return polyResult(layer, pts, pts.map(() => 0), closed);
}

function convertEllipse(r, layer, ctx) {
  const cx = r.num(10, 0);
  const cy = r.num(20, 0);
  const mx = r.num(11, 0);
  const my = r.num(21, 0);
  const ratio = r.num(40, 1);
  const a = Math.hypot(mx, my);
  if (!(a > 0) || !(ratio > 0)) {
    ctx.note('ignored degenerate ELLIPSE');
    return [];
  }
  const sign = ocsSign(r);
  if (sign === 0) {
    ctx.note('ignored ELLIPSE in a tilted plane');
    return [];
  }
  const ux = mx / a;
  const uy = my / a;
  const vx = (-uy * sign) * ratio * a; // minor semi-axis vector = ratio * (N x major)
  const vy = (ux * sign) * ratio * a;
  const t0 = r.num(41, 0);
  const t1 = r.num(42, TAU);
  let sweep = t1 - t0;
  if (!(sweep > 0)) {
    // end parameter at or below the start: wrap forward by whole turns (closed form, the values can be absurdly large)
    const rem = (t0 - t1) % TAU;
    sweep = rem > 0 ? TAU - rem : TAU;
  }
  if (sweep > TAU) sweep = TAU;
  const full = TAU - sweep < FULL_TURN_EPS;
  if (full) sweep = TAU;
  // uniform steps in the parameter: the chord error is bounded by (larger semi-axis) * step^2 / 8, like a circle of that radius
  const n = segCount(sweep, a * Math.max(1, ratio), ctx.tol);
  const pts = [];
  for (let k = 0; k < (full ? n : n + 1); k++) {
    const t = t0 + (sweep * k) / n;
    pts.push([cx + Math.cos(t) * mx + Math.sin(t) * vx, cy + Math.cos(t) * my + Math.sin(t) * vy]);
  }
  return polyResult(layer, pts, pts.map(() => 0), full);
}

function convertText(r, layer, sign) {
  const isM = r.type === 'MTEXT';
  let raw;
  if (isM) raw = r.c.map((c, i) => (c === 3 ? r.v[i] : '')).join('') + (r.get(1) ?? '');
  else raw = r.get(1) ?? '';
  const text = isM ? cleanMText(raw) : decodeText(raw);
  if (text.trim() === '') return [];
  let p = [r.num(10, 0), r.num(20, 0)];
  let align = 'left';
  let rot = 0;
  if (isM) {
    // attachment point 1..9 = (top|middle|bottom) x (left|center|right)
    align = ['left', 'center', 'right'][(Math.max(1, Math.round(r.num(71, 1))) - 1) % 3];
    rot = r.has(11) || r.has(21) ? Math.atan2(r.num(21, 0), r.num(11, 1)) : r.num(50, 0) * DEG;
  } else {
    const h72 = r.num(72, 0);
    const v73 = r.num(73, 0);
    // justified text is anchored at the second alignment point (11/21); aligned/fit (3, 5) keep the first point
    if (h72 !== 3 && h72 !== 5 && (h72 !== 0 || v73 !== 0) && r.has(11)) p = [r.num(11, 0), r.num(21, 0)];
    align = textAlign(h72);
    rot = r.num(50, 0) * DEG;
  }
  if (sign < 0) {
    p = [-p[0], p[1]];
    rot = Math.PI - rot;
  }
  return [{ type: 'text', p, text, h: r.num(40, 0), rot, align, layer }];
}

/** Convert one record/group to internal entities (file units, WCS).  Unsupported types are counted and dropped. */
function convertItem(item, ctx) {
  const r = item.rec;
  if (r.num(67, 0) === 1) {
    ctx.note(`ignored paper-space ${item.type}`);
    return [];
  }
  if (r.num(60, 0) === 1) {
    ctx.note(`ignored invisible ${item.type}`);
    return [];
  }
  const layer = r.str(8, '0') || '0';
  const type = item.type;
  const needsOcs = type === 'CIRCLE' || type === 'ARC' || type === 'LWPOLYLINE' || type === 'POLYLINE' || type === 'TEXT' || type === 'MTEXT';
  const sign = needsOcs ? ocsSign(r) : 1;
  if (sign === 0) {
    ctx.note(`ignored ${type} in a tilted plane`);
    return [];
  }
  switch (type) {
    case 'LINE':
      return [{ type: 'line', a: [r.num(10, 0), r.num(20, 0)], b: [r.num(11, 0), r.num(21, 0)], layer }];
    case 'CIRCLE':
    case 'ARC':
      return convertArc(r, layer, sign, ctx);
    case 'LWPOLYLINE':
      return convertLwpolyline(r, layer, sign);
    case 'POLYLINE':
      return convertPolyline(item, layer, sign, ctx);
    case 'SPLINE':
      return convertSpline(r, layer, ctx);
    case 'ELLIPSE':
      return convertEllipse(r, layer, ctx);
    case 'POINT':
      return [{ type: 'point', p: [r.num(10, 0), r.num(20, 0)], layer }];
    case 'TEXT':
    case 'MTEXT':
      return convertText(r, layer, sign);
    default:
      ctx.note(`ignored ${type}`);
      return [];
  }
}

/** True when every number of a public entity is finite (transforms and unit scaling can overflow on absurd input). */
function finiteEntity(e) {
  const f2 = (p) => Number.isFinite(p[0]) && Number.isFinite(p[1]);
  switch (e.type) {
    case 'line': return f2(e.a) && f2(e.b);
    case 'circle': return f2(e.c) && Number.isFinite(e.r);
    case 'arc': return f2(e.c) && Number.isFinite(e.r) && Number.isFinite(e.a0) && Number.isFinite(e.a1);
    case 'polyline': return e.pts.every(f2) && e.bulges.every(Number.isFinite);
    case 'point': return f2(e.p);
    case 'text': return f2(e.p) && Number.isFinite(e.h) && Number.isFinite(e.rot);
  }
  return false;
}

/** Stop everything once the safety limit is hit; the warning is added once. */
function truncate(ctx) {
  if (!ctx.truncated) {
    ctx.truncated = true;
    ctx.warnings.push(`output truncated: limit of ${MAX_OUTPUT} entities / ${MAX_VERTICES} vertices reached`);
  }
}

/** Emit converted entities through the current INSERT matrix, layer inheritance and unit scaling. */
function emitConverted(list, M, inherit, ctx) {
  for (const e of list) {
    for (const x of M ? xformEntity(e, M, ctx) : [e]) {
      if (ctx.count >= MAX_OUTPUT || ctx.vertices >= MAX_VERTICES) {
        truncate(ctx);
        return;
      }
      const out = scaleOut(x, ctx.toIn, ctx.canon(x.layer === '0' ? inherit : x.layer));
      if (!out) continue;
      if (!finiteEntity(out)) {
        ctx.note('ignored entity with out-of-range coordinates');
        continue;
      }
      ctx.out.push(out);
      ctx.count++;
      ctx.vertices += out.type === 'polyline' ? out.pts.length : 1;
    }
  }
}

function processItems(items, M, inherit, depth, stack, ctx) {
  for (const it of items) {
    if (ctx.truncated) return;
    if (it.type === 'INSERT') {
      expandInsert(it, M, inherit, depth, stack, ctx);
      continue;
    }
    let conv = ctx.cache.get(it);
    if (!conv) {
      conv = convertItem(it, ctx);
      ctx.cache.set(it, conv);
    }
    emitConverted(conv, M, inherit, ctx);
  }
}

function expandInsert(item, M, inherit, depth, stack, ctx) {
  const r = item.rec;
  const name = r.str(2);
  const key = name.toUpperCase();
  if (r.num(67, 0) === 1 || r.num(60, 0) === 1) {
    ctx.note('ignored paper-space/invisible INSERT');
    return;
  }
  const blk = ctx.blocks.get(key);
  if (!blk) {
    ctx.note(`INSERT of undefined block "${name}" ignored`);
    return;
  }
  if (depth >= MAX_BLOCK_DEPTH || stack.includes(key)) {
    ctx.note(`recursive/too deeply nested block "${name}" ignored`);
    return;
  }
  const sign = ocsSign(r);
  if (sign === 0) {
    ctx.note('ignored INSERT in a tilted plane');
    return;
  }
  const layer = r.str(8, '0') || '0';
  const childInherit = layer === '0' ? inherit : layer;
  const sx = r.num(41, 1);
  const sy = r.num(42, 1);
  const rot = r.num(50, 0) * DEG;
  const cols = Math.max(1, Math.round(r.num(70, 1)));
  const rows = Math.max(1, Math.round(r.num(71, 1)));
  const colSp = r.num(44, 0);
  const rowSp = r.num(45, 0);
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const nextStack = stack.concat(key);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (++ctx.instances > MAX_OUTPUT) {
        // block bombs: arrays and nesting can multiply into billions of instances, even of blocks that emit nothing
        truncate(ctx);
        return;
      }
      const ox = col * colSp;
      const oy = row * rowSp;
      let T = insertMatrix(blk.base, sx, sy, rot, r.num(10, 0) + c * ox - s * oy, r.num(20, 0) + s * ox + c * oy);
      if (sign < 0) T = mulM(MIRROR_X, T);
      processItems(blk.items, M ? mulM(M, T) : T, childInherit, depth + 1, nextStack, ctx);
      if (ctx.truncated) return;
    }
  }
}

// ───────────────────────── readDXF ─────────────────────────

/**
 * Parse an ASCII DXF and return its geometry in inches / radians.  Never throws on malformed content
 * (problems are reported in `warnings`); throws TypeError only for a wrong input type.
 *
 * Supported: LINE, CIRCLE, ARC, LWPOLYLINE, POLYLINE(2D)+VERTEX, SPLINE (NURBS, fit points), ELLIPSE, POINT,
 * TEXT, MTEXT, INSERT (nested, rotated, scaled, mirrored, arrays) incl. mirrored (-Z extrusion) entities.
 * Paper-space and invisible entities, DIMENSION, HATCH etc. are ignored (counted in `warnings`).
 *
 * @param {string|ArrayBuffer|Uint8Array} input
 * @param {{assumeUnits?:string, forceUnits?:string, chordTol?:number, splineSamples?:number}} [opts]
 *   assumeUnits: units to use when the file has no $INSUNITS (default 'in').  forceUnits: ignore $INSUNITS.
 *   chordTol: sampling tolerance for splines/ellipses in inches (default 0.01).  splineSamples: min samples per knot span (64).
 * @returns {{units:string, scaleToInches:number, layers:string[], layerInfo:Object, entities:Array, warnings:string[]}}
 *   `units` is what the file declares ('in', 'mm', 'ft', ... or 'unknown' when absent); `scaleToInches` is the factor applied.
 */
export function readDXF(input, opts = {}) {
  const text = decodeInput(input);
  const warnings = [];
  const notes = new Map();
  const note = (msg) => notes.set(msg, (notes.get(msg) || 0) + 1);
  const result = { units: 'unknown', scaleToInches: 1, layers: [], layerInfo: {}, entities: [], warnings };

  if (text.startsWith('AutoCAD Binary DXF')) {
    warnings.push('Binary DXF is not supported; export the drawing as ASCII DXF');
    return result;
  }
  const { codes, vals } = tokenize(text, note);
  const n = codes.length;

  // sections
  const sections = [];
  for (let i = 0; i < n; ) {
    if (codes[i] === 0 && vals[i].trim().toUpperCase() === 'SECTION') {
      let j = i + 1;
      let name = '';
      if (j < n && codes[j] === 2) name = vals[j++].trim().toUpperCase();
      let k = j;
      while (k < n && !(codes[k] === 0 && /^(ENDSEC|SECTION|EOF)$/i.test(vals[k].trim()))) k++;
      sections.push({ name, from: j, to: k });
      i = k < n && /^ENDSEC$/i.test(vals[k].trim()) ? k + 1 : k;
    } else if (codes[i] === 0 && /^EOF$/i.test(vals[i].trim())) {
      break;
    } else {
      i++;
    }
  }
  const sec = (name) => sections.find((s) => s.name === name);

  // header: units
  let insunits;
  const hs = sec('HEADER');
  if (hs) {
    for (let i = hs.from; i < hs.to; i++) {
      if (codes[i] === 9 && vals[i].trim().toUpperCase() === '$INSUNITS') {
        for (let j = i + 1; j < hs.to && codes[j] !== 9; j++) {
          if (codes[j] === 70) {
            insunits = parseInt(vals[j], 10);
            break;
          }
        }
      }
    }
  }
  const unitByName = (v) => {
    const code = v === undefined ? undefined : UNIT_ALIASES[String(v).trim().toLowerCase()];
    return code ? INSUNITS[code] : undefined;
  };
  const forced = unitByName(opts.forceUnits);
  let unit; // [name, mult, div]
  if (forced) {
    result.units = forced[0];
    unit = forced;
  } else if (INSUNITS[insunits]) {
    result.units = INSUNITS[insunits][0];
    unit = INSUNITS[insunits];
  } else {
    unit = unitByName(opts.assumeUnits) || INSUNITS[1];
    warnings.push(`No usable $INSUNITS in file; assuming ${unit[0]}`);
  }
  const scale = unit[1] / unit[2];
  result.scaleToInches = scale;

  // layer table
  const layerCanon = new Map(); // UPPER -> canonical name
  const layerOrder = [];
  const canon = (name) => {
    const nm = String(name ?? '0').trim() || '0';
    const key = nm.toUpperCase();
    let c = layerCanon.get(key);
    if (c === undefined) {
      c = nm;
      layerCanon.set(key, c);
      layerOrder.push(c);
    }
    return c;
  };
  const ts = sec('TABLES');
  if (ts) {
    let table = '';
    for (const r of buildRecords(codes, vals, ts.from, ts.to)) {
      if (r.type === 'TABLE') table = r.str(2).toUpperCase();
      else if (r.type === 'ENDTAB') table = '';
      else if (table === 'LAYER' && r.type === 'LAYER') {
        const name = canon(r.str(2, '0'));
        const color = r.num(62, 7);
        const flags = r.num(70, 0);
        result.layerInfo[name] = {
          color: Math.abs(color),
          linetype: r.str(6, 'CONTINUOUS'),
          off: color < 0,
          frozen: (flags & 1) === 1,
          locked: (flags & 4) === 4,
        };
      }
    }
  }

  // blocks
  const blocks = new Map();
  const bs = sec('BLOCKS');
  if (bs) {
    let cur = null;
    let recs = [];
    for (const r of buildRecords(codes, vals, bs.from, bs.to)) {
      if (r.type === 'BLOCK') {
        cur = { name: r.str(2) || r.str(3), base: [r.num(10, 0), r.num(20, 0)] };
        recs = [];
      } else if (r.type === 'ENDBLK') {
        if (cur && !/^[*$](MODEL|PAPER)_SPACE/i.test(cur.name)) {
          cur.items = groupItems(recs);
          blocks.set(cur.name.toUpperCase(), cur);
        }
        cur = null;
      } else if (cur) {
        recs.push(r);
      }
    }
  }

  // entities
  let items;
  const es = sec('ENTITIES');
  if (es) items = groupItems(buildRecords(codes, vals, es.from, es.to));
  else if (sections.length === 0 && n > 0) items = groupItems(buildRecords(codes, vals, 0, n)); // bare entity list
  else items = [];
  if (sections.length === 0 && n > 0) note('no SECTION found: treated the whole file as an entity list');
  if (sections.length === 0 && n === 0) note('empty or unreadable DXF');

  const tolInches = Number.isFinite(opts.chordTol) && opts.chordTol > 0 ? opts.chordTol : DEFAULT_CHORD_TOL;
  const ctx = {
    toIn: (v) => (v * unit[1]) / unit[2],
    tol: tolInches / scale, // chord tolerance in file units
    minSpline: Number.isFinite(opts.splineSamples) && opts.splineSamples >= 2 ? Math.round(opts.splineSamples) : MIN_SPLINE_SAMPLES,
    blocks,
    cache: new WeakMap(),
    canon,
    note,
    warnings,
    out: result.entities,
    count: 0,
    vertices: 0,
    instances: 0,
    truncated: false,
  };
  processItems(items, null, '0', 0, [], ctx);

  for (const [msg, count] of notes) warnings.push(count > 1 ? `${msg} (x${count})` : msg);
  result.layers = layerOrder.slice();
  for (const name of result.layers) {
    if (!result.layerInfo[name]) result.layerInfo[name] = { color: 7, linetype: 'CONTINUOUS', off: false, frozen: false, locked: false };
  }
  return result;
}

// ═══════════════════════════════════════════════════════════════════════════
//                               UTILITIES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Split a polyline into line and arc entities.  A bulge b on segment i -> i+1 is an arc with included angle
 * 4*atan(b) (positive = CCW).  Closed polylines include the closing segment; zero-length segments are dropped.
 * Arcs are returned as { type:'arc', c, r, a0, a1 } running CCW from a0 to a1 (angles in [0, 2PI)).
 */
export function explodeBulges(polyline) {
  const pts = polyline.pts || [];
  const bulges = polyline.bulges || [];
  const layer = polyline.layer;
  const n = pts.length;
  const out = [];
  const segs = polyline.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % n];
    if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 1e-12) continue;
    const arc = bulgeToArc(p0, p1, bulges[i] || 0);
    if (arc) out.push({ type: 'arc', c: arc.c, r: arc.r, a0: arc.a0, a1: arc.a1, layer });
    else out.push({ type: 'line', a: [nz(p0[0]), nz(p0[1])], b: [nz(p1[0]), nz(p1[1])], layer });
  }
  return out;
}

/**
 * Reduce reader output to the curves a sketch import needs: line / arc / circle / polyline only
 * (points and text dropped; splines and ellipses are already sampled polylines).  Degenerate curves are removed
 * and every returned entity is a fresh copy.  With { explode: true } polylines become lines and arcs.
 */
/**
 * Layers whose lines are not cut (AlmostCAM's names, src/sheet/standards.json dxf.layers): the etched part mark and
 * scribe marks, the bend notes, the bend lines and their extents, and a sketch's construction lines. Read in, they are
 * guides (construction geometry), never a profile. Any layer starting BEND counts.
 */
export const NON_CUT_LAYERS = Object.freeze(['ETCH', 'TEXT', 'BEND_UP', 'BEND_DOWN', 'BEND_EXTENTS', 'CONSTRUCTION']);
export function isNonCutLayer(name) {
  const n = String(name ?? '').trim().toUpperCase();
  return NON_CUT_LAYERS.includes(n) || n.startsWith('BEND');
}

export function entitiesToCurves(entities, opts = {}) {
  const fin = Number.isFinite;
  const ok2 = (p) => Array.isArray(p) && fin(p[0]) && fin(p[1]);
  const out = [];
  for (const e of entities || []) {
    if (!e) continue;
    switch (e.type) {
      case 'line':
        if (ok2(e.a) && ok2(e.b) && Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) > 1e-12) {
          out.push({ type: 'line', a: [e.a[0], e.a[1]], b: [e.b[0], e.b[1]], layer: e.layer });
        }
        break;
      case 'circle':
        if (ok2(e.c) && fin(e.r) && e.r > 0) out.push({ type: 'circle', c: [e.c[0], e.c[1]], r: e.r, layer: e.layer });
        break;
      case 'arc':
        if (ok2(e.c) && fin(e.r) && e.r > 0 && fin(e.a0) && fin(e.a1) && normRad(e.a1 - e.a0) > 1e-12) {
          out.push({ type: 'arc', c: [e.c[0], e.c[1]], r: e.r, a0: e.a0, a1: e.a1, layer: e.layer });
        }
        break;
      case 'polyline': {
        if (!Array.isArray(e.pts) || e.pts.length < 2 || !e.pts.every(ok2)) break;
        const poly = {
          type: 'polyline',
          pts: e.pts.map((q) => [q[0], q[1]]),
          bulges: e.pts.map((_, i) => (fin(e.bulges?.[i]) ? e.bulges[i] : 0)),
          closed: !!e.closed,
          layer: e.layer,
        };
        if (opts.explode) out.push(...explodeBulges(poly));
        else out.push(poly);
        break;
      }
    }
  }
  // what a layer is for: a curve on ETCH / TEXT / a bend layer is a guide, not a cut (isNonCutLayer)
  for (const c of out) c.cut = !isNonCutLayer(c.layer);
  return out;
}
