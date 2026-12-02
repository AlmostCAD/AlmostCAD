// The AI control's part of the sketch tools of 0.113.0 (c113s): the fonts a create_sketch / edit_sketch's texts use
// (read before the change, so the sketch is built in one go), and its auto_constrain (AutoConstrain, as the command does
// it: what the sketch nearly keeps within the tolerances, and with dimensions: true, what fully defines it).
import { fontFor, BUILTIN_FONT } from '../sketch/fonts.js';
import { planAutoConstrain, applyAutoPlan, AUTO_KINDS, AUTO_DEFAULTS } from '../sketch/autoconstrain.js';
import { SketchSpecError } from './sketchgen.js';

/** The fonts of the geometry's texts, read: -> font(family, bold, italic) for applySketchSpec (null when it has none). */
export async function sketchFonts(geometry) {
  const want = [].concat(geometry || []).filter((g) => g && g.type === 'text');
  if (!want.length) return null;
  const got = new Map();
  for (const g of want) {
    const key = `${g.font || BUILTIN_FONT}|${!!g.bold}|${!!g.italic}`;
    if (got.has(key)) continue;
    try { got.set(key, await fontFor(g.font || BUILTIN_FONT, { bold: !!g.bold, italic: !!g.italic })); } catch (e) { throw new SketchSpecError(`text "${g.text ?? ''}": ${e.message}`); }
  }
  return (family, bold, italic) => got.get(`${family || BUILTIN_FONT}|${!!bold}|${!!italic}`) || null;
}

/** auto_constrain: true | { tolerance, angle_tolerance, dimensions, kinds } on the sketch (inside the change). */
export function autoConstrainSpec(doc, sk, fid, auto) {
  const o = auto === true ? {} : auto && typeof auto === 'object' ? auto : null;
  if (!o) throw new SketchSpecError('auto_constrain: true, or {tolerance, angle_tolerance, dimensions, kinds}');
  const ev = (v, kind, what, dflt) => {
    if (v === undefined || v === null) return dflt;
    let x;
    try { x = typeof v === 'number' ? v : doc.evalExpr(String(v), kind); } catch (e) { throw new SketchSpecError(`auto_constrain.${what}: ${e.message}`); }
    if (!(x > 0)) throw new SketchSpecError(`auto_constrain.${what}: give a value greater than zero`);
    return x;
  };
  const tol = ev(o.tolerance, 'length', 'tolerance', AUTO_DEFAULTS.tol);
  const angTol = ev(o.angle_tolerance, 'angle', 'angle_tolerance', AUTO_DEFAULTS.angTol);
  if (angTol >= 45) throw new SketchSpecError('auto_constrain.angle_tolerance: below 45 degrees');
  let kinds = new Set(AUTO_KINDS);
  if (o.kinds !== undefined) {
    const list = [].concat(o.kinds).map(String);
    const bad = list.filter((k) => !AUTO_KINDS.includes(k));
    if (bad.length) throw new SketchSpecError(`auto_constrain.kinds: ${bad.join(', ')}: use ${AUTO_KINDS.join(', ')}`);
    kinds = new Set(list);
  }
  const dimValue = (d) => doc.paramValue(d.param);
  const plan = planAutoConstrain(sk, dimValue, { tol, angTol, kinds, dims: !!o.dimensions });
  applyAutoPlan(sk, plan, (v, kind) => doc.newParam(`${Math.round(v * 1e6) / 1e6} ${kind === 'angle' ? 'deg' : 'in'}`, kind, fid));
  return {
    added: plan.items.map((i) => i.words),
    dimensions: plan.dims.map((i) => i.words),
    degrees_of_freedom: plan.dofAfter,
  };
}

/** (0.113.0) get_sketch's rows for ellipses, elliptical arcs, conics, control point splines and texts ("curves"). */
export const MORE_KINDS = new Set(['ellipse', 'earc', 'conic', 'cspline', 'text']);
const r6 = (v) => Math.round(v * 1e6) / 1e6;
export function sketchMoreRow(sk, id) {
  const e = sk.ents[id];
  const P = (k) => { const q = sk.ents[k]; return q ? [r6(q.x), r6(q.y)] : null; };
  const cons = e.cons ? { construction: true } : {};
  if (e.t === 'ellipse' || e.t === 'earc') {
    const c = P(e.c), m = P(e.m), n = P(e.n);
    const row = { id, type: e.t === 'ellipse' ? 'ellipse' : 'elliptical_arc', center: e.c, major: e.m, minor: e.n, at: c, major_radius: r6(Math.hypot(m[0] - c[0], m[1] - c[1])), minor_radius: r6(Math.hypot(n[0] - c[0], n[1] - c[1])), angle: r6((Math.atan2(m[1] - c[1], m[0] - c[0]) * 180) / Math.PI), ...cons };
    if (e.t === 'earc') Object.assign(row, { start: e.s, end: e.e, from: P(e.s), to: P(e.e) });
    return row;
  }
  if (e.t === 'conic') return { id, type: 'conic', start: e.p1, end: e.p2, shoulder: e.apex, rho: e.rho, ...cons };
  if (e.t === 'cspline') return { id, type: 'control_spline', points: e.pts, closed: !!e.closed, degree: e.degree || 3, ...cons };
  return { id, type: 'text', text: e.text, multi_line: e.mode === 'multi', font: e.font?.family, bold: !!e.bold, italic: !!e.italic, height: r6(e.h), angle: e.angle || 0, spacing: e.spacing || 0, corners: [e.p0, e.p1, e.p2, e.p3], frame: e.frame, ...(e.mode === 'multi' ? { align: e.align, valign: e.valign, fit: e.fit !== false } : {}) };
}
