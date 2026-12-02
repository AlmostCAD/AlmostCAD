// (0.113.0 c114i) IGES files (5.3), read and written in plain JavaScript: the geometry engine build AlmostCAD uses
// carries no IGES module, so this file is AlmostCAD's own. Pure: Node-tested.
//
// Reading: parseIges(text) -> { global: {unitScale (inches per file unit), unitName, ...}, entities: Map(de -> entity) }
//   entity = { de, type, form, params: [...] (after the type), matrix: de | 0, status: 'SSUUHH' digits, label, subscript,
//              dependent (true: used by another entity, not drawn alone) }
//   igesCurve(file, de) / igesSurface(file, de): the curve or surface an entity is, as exact NURBS (nurbs.js) in
//   inches, with its transformation matrices applied ({ nurbs } or { plane } or null for what this does not read).
// Writing: igesWriter({ name, unit }) -> { surface(nurbs) -> de, curve(nurbs) -> de, composite([de]) -> de,
//   trimmed(surfDe, outerDe, innerDes, name) -> de, text() }: trimmed surfaces (144) on B-spline surfaces (128) bounded
//   by curves in model space (142 with 102 / 126), the kind of IGES every CAD program reads.
import { lineNurbs, arcNurbs, reverseCurve, transformCurve, transformSurface, revolveNurbs, extrudeNurbs, planeNurbs, perpTo } from './nurbs.js';

export const IGES_UNITS = { 1: ['IN', 1], 2: ['MM', 1 / 25.4], 4: ['FT', 12], 5: ['MI', 63360], 6: ['M', 1 / 0.0254], 7: ['KM', 1000 / 0.0254], 8: ['MIL', 0.001], 9: ['UM', 1 / 25400], 10: ['CM', 1 / 2.54], 11: ['UIN', 1e-6] };
const UNIT_BY_NAME = { IN: 1, INCH: 1, MM: 2, FT: 4, MI: 5, M: 6, KM: 7, MIL: 8, UM: 9, MICRON: 9, CM: 10, UIN: 11 };

// ------------------------------------------------------------------ reading
/** Free-format parameters: numbers (D exponents), Hollerith strings (nH...), empty = null. */
export function splitParams(s, pd = ',', rd = ';') {
  const out = [];
  let i = 0;
  const n = s.length;
  while (i < n) {
    while (i < n && s[i] === ' ') i++;
    if (i >= n) break;
    // a Hollerith string: digits then H
    const hm = /^(\d+)H/.exec(s.slice(i, i + 12));
    if (hm) {
      const k = Number(hm[1]);
      const start = i + hm[0].length;
      out.push({ str: s.slice(start, start + k) });
      i = start + k;
    } else {
      let j = i;
      while (j < n && s[j] !== pd && s[j] !== rd) j++;
      const tok = s.slice(i, j).trim();
      out.push(tok === '' ? null : Number(tok.replace(/[dD]/, 'E')));
      i = j;
    }
    while (i < n && s[i] === ' ') i++;
    if (s[i] === rd) break;
    if (s[i] === pd) {
      i++;
      // an empty parameter between two delimiters
      if (s[i] === pd || s[i] === rd) { /* the loop reads null next */ }
      if (i >= n || s[i] === rd) { out.push(null); break; }
    }
  }
  return out;
}

export function parseIges(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.length);
  const sec = { S: [], G: [], D: [], P: [], T: [] };
  for (const l of lines) {
    const line = l.padEnd(80, ' ');
    const c = line[72];
    if (sec[c]) sec[c].push(line);
    else if (c === 'C') continue; // compressed form is not read
  }
  if (!sec.D.length || !sec.G.length) throw new Error('Not an IGES file: it has no directory or global section');
  // global section: its own delimiters first
  const g = sec.G.map((l) => l.slice(0, 72)).join('');
  let pd = ',', rd = ';';
  if (/^1H./.test(g)) pd = g[2];
  const afterPd = g.indexOf(pd, /^1H./.test(g) ? 3 : 0) + 1;
  if (/^1H./.test(g.slice(afterPd))) rd = g[afterPd + 2];
  const gp = splitParams(g, pd, rd);
  const str = (k) => (gp[k]?.str ?? '');
  const num = (k, d) => (typeof gp[k] === 'number' ? gp[k] : d);
  let unitFlag = num(13, 1);
  const unitName = str(14).toUpperCase().replace(/^\d+H/, '');
  if (unitFlag === 3 && UNIT_BY_NAME[unitName]) unitFlag = UNIT_BY_NAME[unitName];
  const unit = IGES_UNITS[unitFlag] || [unitName || 'IN', 1];
  const global = { pd, rd, sender: str(2), fileName: str(3), system: str(4), modelScale: num(12, 1) || 1, unitFlag, unitName: unit[0], unitScale: unit[1] / (num(12, 1) || 1), resolution: num(18, 1e-6), version: num(22, 0) };
  // directory entries: two lines each
  const entities = new Map();
  const f8 = (line, k) => line.slice(k * 8, k * 8 + 8).trim();
  const int = (s) => (s === '' ? 0 : parseInt(s, 10) || 0);
  for (let i = 0; i + 1 < sec.D.length; i += 2) {
    const a = sec.D[i], b = sec.D[i + 1];
    const de = i + 1;
    const status = f8(a, 8).padStart(8, '0');
    entities.set(de, {
      de, type: int(f8(a, 0)), pstart: int(f8(a, 1)), matrix: int(f8(a, 6)), status, lineFont: int(f8(a, 3)),
      pcount: int(f8(b, 3)), form: int(f8(b, 4)), label: f8(b, 7), subscript: int(f8(b, 8)), color: int(f8(b, 2)),
      dependent: status.slice(2, 4) !== '00', hidden: status.slice(0, 2) === '01', params: null,
    });
  }
  // parameter data: each entity's lines (columns 1-64), up to its record delimiter
  const P = sec.P;
  for (const e of entities.values()) {
    if (!e.pstart || e.pstart > P.length) { e.params = []; continue; }
    let s = '';
    for (let k = 0; k < Math.max(1, e.pcount); k++) { const l = P[e.pstart - 1 + k]; if (l) s += l.slice(0, 64); }
    const ps = splitParams(s, pd, rd);
    e.params = ps.slice(1);
  }
  return { global, entities };
}

// ------------------------------------------------------------------ what an entity is
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mulM = (a, b) => {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
/** The transformation an entity's matrix pointer gives (124s chained), in file units. */
export function entityMatrix(file, de, depth = 0) {
  const e = file.entities.get(de);
  if (!e?.matrix || depth > 16) return IDENT;
  const t = file.entities.get(e.matrix);
  if (!t || t.type !== 124) return IDENT;
  const p = t.params.map((x) => (typeof x === 'number' ? x : 0));
  // R11 R12 R13 T1 R21 R22 R23 T2 R31 R32 R33 T3 (rows)
  const M = [p[0], p[4], p[8], 0, p[1], p[5], p[9], 0, p[2], p[6], p[10], 0, p[3], p[7], p[11], 1];
  return mulM(entityMatrix(file, e.matrix, depth + 1), M);
}
const scaleM = (s) => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];
const pt3 = (p, k) => [Number(p[k]) || 0, Number(p[k + 1]) || 0, Number(p[k + 2]) || 0];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * A curve entity as a list of NURBS pieces in inches (a composite curve is several), its matrix applied; null for one
 * this does not read. 2D curves (parameter space) come back with z = their ZT (0).
 */
export function igesCurve(file, de, depth = 0, { param = false } = {}) {
  const e = file.entities.get(de);
  if (!e || depth > 32) return null;
  const p = e.params;
  // a curve in a surface's parameter space (a 142's BPTR) is not a length: no unit, no matrix
  const M = param ? IDENT : mulM(scaleM(file.global.unitScale), entityMatrix(file, de));
  let pieces = null;
  if (e.type === 110) {
    pieces = [lineNurbs(pt3(p, 0), pt3(p, 3))];
  } else if (e.type === 100) {
    // ZT, center (x, y), start (x, y), end (x, y): counterclockwise in its plane
    const zt = Number(p[0]) || 0;
    const c = [p[1], p[2], zt], s = [p[3], p[4], zt], t = [p[5], p[6], zt];
    const r = Math.hypot(s[0] - c[0], s[1] - c[1]);
    let a0 = Math.atan2(s[1] - c[1], s[0] - c[0]), a1 = Math.atan2(t[1] - c[1], t[0] - c[0]);
    while (a1 <= a0 + 1e-12) a1 += 2 * Math.PI;
    if (Math.hypot(s[0] - t[0], s[1] - t[1]) < 1e-12 * Math.max(1, r)) a1 = a0 + 2 * Math.PI;
    pieces = [arcNurbs(c, [1, 0, 0], [0, 1, 0], r, a0, a1)];
  } else if (e.type === 104 && e.form === 1) {
    // an ellipse A x² + C y² + F = 0 (B, D, E zero), ZT, start, end
    const [A, , C, , , F, zt, x1, y1, x2, y2] = p.map(Number);
    const rx = Math.sqrt(Math.abs(F / A)), ry = Math.sqrt(Math.abs(F / C));
    let a0 = Math.atan2(y1 / ry, x1 / rx), a1 = Math.atan2(y2 / ry, x2 / rx);
    while (a1 <= a0 + 1e-12) a1 += 2 * Math.PI;
    pieces = [arcNurbs([0, 0, zt], [1, 0, 0], [0, 1, 0], rx, a0, a1, ry)];
  } else if (e.type === 106 && (e.form === 1 || e.form === 2 || e.form === 11 || e.form === 12 || e.form === 63)) {
    const ip = Number(p[0]), n = Number(p[1]);
    const pts = [];
    if (ip === 1) { const zt = Number(p[2]) || 0; for (let k = 0; k < n; k++) pts.push([p[3 + k * 2], p[4 + k * 2], zt]); }
    else for (let k = 0; k < n; k++) pts.push(pt3(p, 2 + k * 3));
    pieces = [];
    for (let k = 0; k + 1 < pts.length; k++) if (Math.hypot(...sub(pts[k + 1], pts[k])) > 0) pieces.push(lineNurbs(pts[k].map(Number), pts[k + 1].map(Number)));
  } else if (e.type === 126) {
    const K = p[0], deg = p[1];
    const nk = K + deg + 2;
    const knots = p.slice(6, 6 + nk).map(Number);
    const weights = p.slice(6 + nk, 6 + nk + K + 1).map(Number);
    const poles = [];
    for (let i = 0; i <= K; i++) poles.push(pt3(p, 6 + nk + K + 1 + i * 3));
    const v0 = Number(p[6 + nk + (K + 1) * 4]), v1 = Number(p[6 + nk + (K + 1) * 4 + 1]);
    let c = { deg, knots, poles, weights };
    if (Number.isFinite(v0) && Number.isFinite(v1) && (v0 > knots[0] + 1e-12 || v1 < knots[knots.length - 1] - 1e-12)) c = { ...c, range: [v0, v1] };
    pieces = [c];
  } else if (e.type === 102) {
    const n = p[0];
    pieces = [];
    for (let k = 0; k < n; k++) {
      const sub2 = igesCurve(file, p[1 + k], depth + 1, { param });
      if (!sub2) return null;
      pieces.push(...sub2);
    }
    // the composite's own matrix on top of its members'
    return param ? pieces : pieces.map((c) => transformCurve(c, entityMatrix(file, de)));
  } else return null;
  return pieces.map((c) => transformCurve(c, M));
}

/** A surface entity as NURBS in inches ({ nurbs }), a plane ({ plane: {o, n} }), or null for one this does not read. */
export function igesSurface(file, de, depth = 0) {
  const e = file.entities.get(de);
  if (!e || depth > 16) return null;
  const p = e.params;
  const M = mulM(scaleM(file.global.unitScale), entityMatrix(file, de));
  const ent = (k) => file.entities.get(p[k]);
  const pointOf = (k) => { const x = ent(k); return x && x.type === 116 ? pt3(x.params, 0) : null; };
  const dirOf = (k) => { const x = ent(k); return x && x.type === 123 ? norm(pt3(x.params, 0)) : null; };
  let s = null;
  if (e.type === 128) {
    const [K1, K2, M1, M2] = p;
    const nu = K1 + 1, nv = K2 + 1;
    let k = 9;
    const knotsU = p.slice(k, k + nu + M1 + 1).map(Number); k += nu + M1 + 1;
    const knotsV = p.slice(k, k + nv + M2 + 1).map(Number); k += nv + M2 + 1;
    const w = p.slice(k, k + nu * nv).map(Number); k += nu * nv;
    const poles = Array.from({ length: nu }, () => []), weights = Array.from({ length: nu }, () => []);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { poles[i].push(pt3(p, k + (j * nu + i) * 3)); weights[i].push(w[j * nu + i]); }
    s = { nurbs: { degU: M1, degV: M2, knotsU, knotsV, poles, weights } };
  } else if (e.type === 108) {
    const [A, B, C, D] = p.map(Number);
    const n = [A, B, C], l = Math.hypot(...n) || 1;
    s = { plane: { o: mul(n, D / (l * l)), n: norm(n) } };
  } else if (e.type === 190) {
    const o = pointOf(0), n = dirOf(1);
    if (!o || !n) return null;
    s = { plane: { o, n } };
  } else if (e.type === 192 || e.type === 194 || e.type === 196 || e.type === 198) {
    const o = pointOf(0);
    const z = dirOf(1);
    if (!o || !z) return null;
    if (e.type === 196) {
      // sphere: center, radius, axis, ref direction (form 1)
      const r = Number(p[1]);
      const zz = e.form === 1 ? dirOf(2) : [0, 0, 1];
      const xx = e.form === 1 ? dirOf(3) : perpTo(zz);
      const merid = arcNurbs(o, xx, zz, r, -Math.PI / 2, Math.PI / 2);
      s = { nurbs: revolveNurbs(merid, o, zz, 0, 2 * Math.PI) };
    } else {
      const r = Number(p[2]);
      const x = e.form === 1 ? dirOf(e.type === 194 ? 4 : e.type === 198 ? 4 : 3) : null;
      const X = x ? norm(sub(x, mul(z, dot(x, z)))) : perpTo(z);
      if (e.type === 192) {
        // cylinder: an infinite one read over a long run (the face's edges trim it)
        const L = 1e4;
        s = { nurbs: revolveNurbs(lineNurbs(add(add(o, mul(X, r)), mul(z, -L)), add(add(o, mul(X, r)), mul(z, L))), o, z, 0, 2 * Math.PI) };
      } else if (e.type === 194) {
        const ang = Number(p[3]) * Math.PI / 180, L = 1e4;
        const at = (h) => add(add(o, mul(X, r + h * Math.tan(ang))), mul(z, h));
        s = { nurbs: revolveNurbs(lineNurbs(at(-Math.min(L, r / Math.max(1e-9, Math.tan(ang)))), at(L)), o, z, 0, 2 * Math.PI) };
      } else {
        const R = Number(p[2]), rm = Number(p[3]);
        const merid = arcNurbs(add(o, mul(X, R)), X, z, rm, 0, 2 * Math.PI);
        s = { nurbs: revolveNurbs(merid, o, z, 0, 2 * Math.PI) };
      }
    }
  } else if (e.type === 120) {
    // surface of revolution: axis line, generatrix, start and end angle
    const axis = igesCurve(file, p[0]);
    const gen = igesCurve(file, p[1]);
    if (!axis || !gen || gen.length !== 1) return null;
    const a = axis[0].poles;
    const surf = revolveNurbs(gen[0], a[0], sub(a[1], a[0]), Number(p[2]), Number(p[3]));
    return { nurbs: transformSurface(surf, entityMatrix(file, de)) };
  } else if (e.type === 122) {
    const dir = igesCurve(file, p[0]);
    if (!dir || dir.length !== 1) return null;
    const c = dir[0];
    const start = c.poles[0];
    const end = mul(pt3(p, 1), file.global.unitScale);
    return { nurbs: transformSurface(extrudeNurbs(c, sub(end, start), 0, 1), entityMatrix(file, de)) };
  } else if (e.type === 118) {
    // ruled surface between two curves: read when both are single NURBS of one degree and knots (else not read)
    const c1 = igesCurve(file, p[0]), c2 = igesCurve(file, p[1]);
    if (!c1 || !c2 || c1.length !== 1 || c2.length !== 1) return null;
    let a = c1[0], b = c2[0];
    if (Number(p[2]) === 1) b = reverseCurve(b);
    if (a.deg !== b.deg || a.poles.length !== b.poles.length) return null;
    const norm01 = (k) => { const k0 = k[0], k1 = k[k.length - 1]; return k.map((x) => (x - k0) / (k1 - k0 || 1)); };
    const ka = norm01(a.knots), kb = norm01(b.knots);
    if (ka.some((x, i) => Math.abs(x - kb[i]) > 1e-9)) return null;
    return { nurbs: transformSurface({ degU: a.deg, degV: 1, knotsU: ka, knotsV: [0, 0, 1, 1], poles: a.poles.map((P, i) => [P, b.poles[i]]), weights: a.weights.map((w, i) => [w, b.weights[i]]) }, entityMatrix(file, de)) };
  } else return null;
  if (s.nurbs) return { nurbs: transformSurface(s.nurbs, M) };
  // a plane: its point and normal through the matrix
  const o = applyAffine(M, s.plane.o);
  const n = norm(sub(applyAffine(M, add(s.plane.o, s.plane.n)), o));
  return { plane: { o, n } };
}
const applyAffine = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];

// ------------------------------------------------------------------ writing
const fmtNum = (x) => {
  if (!Number.isFinite(x)) return '0.0';
  if (Number.isInteger(x) && Math.abs(x) < 1e15) return `${x}.0`;
  const s = Number(x.toPrecision(15)).toString().toUpperCase();
  return s.includes('.') || s.includes('E') ? s.replace('E', 'D') : `${s}.0`;
};
const holl = (s) => { const t = String(s ?? ''); return `${t.length}H${t}`; };

/** Free-format parameters into 64-column lines (no parameter split across lines unless it is longer than a line). */
function paramLines(tokens) {
  const lines = [];
  let cur = '';
  tokens.forEach((t, i) => {
    const piece = t + (i === tokens.length - 1 ? ';' : ',');
    if (cur.length + piece.length > 64) {
      if (cur) lines.push(cur);
      cur = '';
      let rest = piece;
      while (rest.length > 64) { lines.push(rest.slice(0, 64)); rest = rest.slice(64); }
      cur = rest;
    } else cur += piece;
  });
  if (cur) lines.push(cur);
  return lines;
}

export function igesWriter({ name = 'AlmostCAD', unit = 'in', author = 'AlmostCAD', date = new Date() } = {}) {
  const ents = []; // {type, form, params: [tokens], status, label, subscript}
  const scale = unit === 'mm' ? 25.4 : 1;
  const put = (type, params, { form = 0, dependent = true, use = '00', label = '', subscript = 0 } = {}) => {
    ents.push({ type, form, params: [String(type), ...params], status: `00${dependent ? '01' : '00'}${use}00`, label, subscript });
    return ents.length * 2 - 1;
  };
  const N = (x) => fmtNum(x * scale);
  const num = fmtNum;
  return {
    /** Any entity, its parameters as written (numbers and pointers): other programs' kinds, for the tests. */
    raw(type, params, { form = 0, dependent = true, matrix = 0 } = {}) {
      const de = put(type, params.map((x) => (typeof x === 'number' && !Number.isInteger(x) ? num(x) : String(x))), { form, dependent });
      if (matrix) ents[(de - 1) / 2].matrix = matrix;
      return de;
    },
    /** A curve (126) in model space; range: its part [v0, v1] (default all of it). */
    curve(c, { range = null } = {}) {
      const K = c.poles.length - 1;
      const k0 = c.knots[0], k1 = c.knots[c.knots.length - 1];
      const rational = c.weights.some((w) => Math.abs(w - c.weights[0]) > 1e-12);
      const closed = Math.hypot(...sub(c.poles[0], c.poles[K])) < 1e-9;
      const planar = planarNormal(c.poles);
      return put(126, [
        String(K), String(c.deg), planar ? '1' : '0', closed ? '1' : '0', rational ? '0' : '1', '0',
        ...c.knots.map(num), ...c.weights.map(num), ...c.poles.flatMap((P) => P.map(N)),
        num(range ? range[0] : k0), num(range ? range[1] : k1), ...(planar || [0, 0, 1]).map(num),
      ]);
    },
    composite(des) { return put(102, [String(des.length), ...des.map(String)]); },
    /** A B-spline surface (128); alone: a face of its own (its whole patch, no trim curves). */
    surface(s, { alone = false, label = '', subscript = 0 } = {}) {
      const nu = s.poles.length, nv = s.poles[0].length;
      const rational = s.weights.some((r) => r.some((w) => Math.abs(w - s.weights[0][0]) > 1e-12));
      const cU = s.poles.every((_, i) => true) && s.poles[0].every((P, j) => Math.hypot(...sub(P, s.poles[nu - 1][j])) < 1e-9);
      const cV = s.poles.every((row) => Math.hypot(...sub(row[0], row[nv - 1])) < 1e-9);
      const w = [], P = [];
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { w.push(num(s.weights[i][j])); P.push(...s.poles[i][j].map(N)); }
      return put(128, [
        String(nu - 1), String(nv - 1), String(s.degU), String(s.degV), cU ? '1' : '0', cV ? '1' : '0', rational ? '0' : '1', '0', '0',
        ...s.knotsU.map(num), ...s.knotsV.map(num), ...w, ...P,
        num(s.knotsU[0]), num(s.knotsU[s.knotsU.length - 1]), num(s.knotsV[0]), num(s.knotsV[s.knotsV.length - 1]),
      ], alone ? { dependent: false, label: label.slice(0, 8), subscript } : {});
    },
    /** A trimmed surface (144): the surface, its outer boundary (a model-space curve) and its holes. */
    trimmed(surfDe, outerCurveDe, innerCurveDes = [], { label = '', subscript = 0 } = {}) {
      const bound = (cde) => put(142, ['0', String(surfDe), '0', String(cde), '2']);
      const outer = bound(outerCurveDe);
      const inner = innerCurveDes.map(bound);
      return put(144, [String(surfDe), '1', String(inner.length), String(outer), ...inner.map(String)], { dependent: false, label: label.slice(0, 8), subscript });
    },
    get count() { return ents.length; },
    text() {
      const S = [`IGES 5.3 file from AlmostCAD: ${name}`.slice(0, 72)];
      const stamp = (d) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}`;
      const g = [holl(','), holl(';'), holl(name), holl(`${name}.igs`), holl('AlmostCAD'), holl('AlmostCAD IGES writer 1.0'),
        '32', '38', '6', '308', '15', holl(name), '1.0', unit === 'mm' ? '2' : '1', holl(unit === 'mm' ? 'MM' : 'IN'), '1', '0.0',
        holl(stamp(date)), unit === 'mm' ? '0.0001' : '0.000001', '0.0', holl(author), holl('AlmostCAD'), '11', '0', holl(stamp(date))];
      const gl = [];
      let cur = '';
      g.forEach((t, i) => { const piece = t + (i === g.length - 1 ? ';' : ','); if (cur.length + piece.length > 72) { gl.push(cur); cur = ''; } cur += piece; });
      if (cur) gl.push(cur);
      const D = [], P = [];
      ents.forEach((e, k) => {
        const de = k * 2 + 1;
        const pl = paramLines(e.params);
        const pstart = P.length + 1;
        for (const l of pl) P.push({ text: l, de });
        const f = (v) => String(v).padStart(8, ' ');
        D.push(`${f(e.type)}${f(pstart)}${f(0)}${f(1)}${f(0)}${f(0)}${f(e.matrix || 0)}${f(0)}${e.status.padStart(8, '0')}`);
        D.push(`${f(e.type)}${f(0)}${f(0)}${f(pl.length)}${f(e.form)}${f('')}${f('')}${(e.label || '').padStart(8, ' ').slice(0, 8)}${f(e.subscript || 0)}`);
      });
      const line = (body, sec, n) => `${body.padEnd(72, ' ').slice(0, 72)}${sec}${String(n).padStart(7, '0')}`;
      const out = [];
      S.forEach((l, i) => out.push(line(l, 'S', i + 1)));
      gl.forEach((l, i) => out.push(line(l, 'G', i + 1)));
      D.forEach((l, i) => out.push(line(l, 'D', i + 1)));
      P.forEach((p, i) => out.push(line(`${p.text.padEnd(64, ' ')}${String(p.de).padStart(8, ' ')}`, 'P', i + 1)));
      out.push(line(`S${String(S.length).padStart(7, '0')}G${String(gl.length).padStart(7, '0')}D${String(D.length).padStart(7, '0')}P${String(P.length).padStart(7, '0')}`, 'T', 1));
      return `${out.join('\n')}\n`;
    },
  };
}

/** The unit normal of the plane all the points lie in, or null when they do not lie in one. */
function planarNormal(pts) {
  if (pts.length < 3) return null;
  const a = pts[0];
  let n = null;
  for (let i = 1; i < pts.length && !n; i++) for (let j = i + 1; j < pts.length && !n; j++) {
    const c = cross(sub(pts[i], a), sub(pts[j], a));
    if (Math.hypot(...c) > 1e-9) n = norm(c);
  }
  if (!n) return null;
  return pts.every((p) => Math.abs(dot(sub(p, a), n)) < 1e-9) ? n : null;
}

export { planeNurbs };
