// Duct fitting resolver: document form -> kernel payload (sizes evaluated, gauge -> wall thickness, local geometry spec,
// connector choices, placement). Also the helpers the UI shares to read a duct feature's values and options.
import { registerResolvers, paramVal, ResolveError, sketchPoint3 } from '../doc/resolve.js';
import { FITTINGS, fittingDefaults, gaugeT, geomSpec, apiType, fittingLabel, DUCT_STANDARDS } from './catalog.js';

/** Flow directions offered when a fitting is not connected to another one. */
export const DIRS = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };

/** Numeric field values of a duct feature (dims are parameter names, or numbers in a preview form). */
export function ductValues(doc, f) {
  const def = FITTINGS[f.fit];
  if (!def) throw new ResolveError(`Unknown duct fitting "${f.fit}"`);
  const v = {};
  for (const fl of def.fields) {
    const ref = f.dims?.[fl.k];
    const x = ref === undefined || ref === null || ref === '' ? doc.evalExpr(fl.def, fl.kind) : paramVal(doc, ref, fl.label);
    if (!Number.isFinite(x)) throw new ResolveError(`${fl.label}: no value`);
    v[fl.k] = x;
  }
  return v;
}

/** Options of a duct feature (stored choices over the catalog defaults). */
export const ductOptions = (f) => ({ ...fittingDefaults(f.fit), ...(f.opts || {}) });

/** Kernel placement of a duct feature. */
export function placeOf(ctx, f) {
  const p = f.place || {};
  if (p.attach) return { attach: { body: p.attach.body, end: p.attach.end } };
  if (p.face) return { face: p.face, p: p.p };
  // a fitting TAKEOFF sent (Send to Design): Side A's centre, the air's way in and the width's way, as TAKEOFF had them
  if (p.frame) return { o: p.frame.o, z: p.frame.z, x: p.frame.x };
  let o = [0, 0, 0];
  if (p.point?.kind === 'sketchPoint') o = sketchPoint3(ctx, p.point.sketch, p.point.id);
  else if (p.point?.p) o = p.point.p;
  return { o, z: DIRS[p.dir || '+X'] || DIRS['+X'] };
}

export const DUCT_RESOLVERS = {
  duct: (ctx, f) => {
    const def = FITTINGS[f.fit];
    if (!def) throw new ResolveError(`Unknown duct fitting "${f.fit}"`);
    const v = ductValues(ctx.doc, f);
    const o = ductOptions(f);
    const T = gaugeT(o.material, o.gauge);
    let spec;
    try { spec = geomSpec(f.fit, v, o, T); } catch (e) { throw new ResolveError(e.message || String(e)); }
    return {
      id: f.id, type: 'duct', fit: f.fit, api: apiType(f.fit, v, o), family: def.family, label: fittingLabel(f.fit, v), spec,
      conn: { a: o.endA, b: o.endB, c: o.endC, d: o.endD }, flange: { a: o.flangeA, b: o.flangeB },
      display: DUCT_STANDARDS.display.flange, place: placeOf(ctx, f), roll: Number(f.roll) || 0, cutHost: f.cutHost !== false,
    };
  },
};

export function registerDuctResolvers() { registerResolvers(DUCT_RESOLVERS); }
