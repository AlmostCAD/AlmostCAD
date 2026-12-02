// Shared helpers for feature builders: boolean operations against target bodies, body bookkeeping.
import { R, V, bboxOf, bboxOverlap, explodeSolids, volumeOf, fuseAll, cleanedCopy, withReason } from '../occ.js';
import { newComponent } from './comps.js';

/** Store a (possibly multi-solid) shape as one or more bodies: first keeps `id`, others get id~n. */
export function putBodies(ctx, id, shape, kind = 'solid', meta = {}, nameHint = null, splitSolids = true) {
  const solids = splitSolids ? explodeSolids(shape) : [shape];
  if (!solids.length) return [];
  const ids = [];
  solids.forEach((s, k) => {
    const bid = k === 0 ? id : `${id}~${k}`;
    ctx.state.setBody(bid, { shape: s, kind, meta: { ...meta }, nameHint });
    ids.push(bid);
  });
  return ids;
}

/** Bodies (records) a tool may affect: explicit targets or all solid bodies whose bbox overlaps. */
export function candidateTargets(ctx, tool, targets) {
  const tb = bboxOf(tool);
  const list = [];
  const ids = targets && targets.length ? targets : [...ctx.prev.bodies.keys()];
  for (const id of ids) {
    const rec = ctx.state.bodies.get(id);
    if (!rec) continue;
    if (rec.kind === 'sketchonly') continue;
    if (rec.kind === 'surface') continue; // 0.113.0 c118f: solid steps leave surface bodies alone
    if (!targets?.length && rec.meta?.locked) continue;
    try { if (!bboxOverlap(tb, bboxOf(rec.shape), 1e-6)) continue; } catch { continue; }
    list.push(rec);
  }
  return list;
}

/** True when the point is inside the solid's material (the distance tool finds it within; on the surface counts). */
export function pointInside(shape, p) {
  const oc = R.getOC();
  const pnt = new oc.gp_Pnt(p[0], p[1], p[2]);
  const mv = new oc.BRepBuilderAPI_MakeVertex(pnt);
  const v = mv.Vertex();
  const ds = new oc.BRepExtrema_DistShapeShape(v, shape.wrapped, 1e-7);
  const inside = ds.IsDone() && ds.InnerSolution();
  ds.delete?.(); v.delete?.(); mv.delete?.(); pnt.delete?.();
  return !!inside;
}

/**
 * Apply a tool solid to the model with an operation.
 * op: 'new' | 'join' | 'cut' | 'intersect'. Returns ids touched.
 */
export function applyOp(ctx, tool, op, targets, newId, kind = 'solid', meta = {}) {
  // --- 0.113.0 c113p --- a step built again for a pattern or mirror of features hands its shape over instead
  if (ctx.capture) { ctx.capture.push({ tool, op, targets, kind, meta }); return []; }
  // --- end 0.113.0 c113p ---
  const res = ctx.result;
  if (op === 'new' || op === 'newComp') {
    const ids = putBodies(ctx, newId, tool, kind, meta);
    // New Component: the new body in a component of its own
    if (op === 'newComp') { const cid = newComponent(ctx); for (const id of ids) ctx.state.setBody(id, { ...ctx.state.body(id), comp: cid }); }
    res.created.push(...ids);
    return ids;
  }
  const cands = candidateTargets(ctx, tool, targets);
  if (op === 'join') {
    // join with every body the tool actually touches — in the feature's own component (new material stays in
    // the active component; a body it touches in another component is left alone), unless the bodies were picked
    const mine = ctx.f?.comp && ctx.state.comps.has(ctx.f.comp) ? ctx.f.comp : null;
    const compOf = (rec) => (rec.comp && ctx.state.comps.has(rec.comp) ? rec.comp : null);
    const touching = [];
    for (const rec of targets?.length ? cands : cands.filter((r) => compOf(r) === mine)) {
      try {
        const common = rec.shape.intersect(tool);
        const v = volumeOf(common);
        common.delete?.();
        if (v > 1e-10 || touches(rec.shape, tool)) touching.push(rec);
      } catch { touching.push(rec); }
    }
    if (!touching.length) {
      if (targets?.length) throw new Error('The extrusion does not touch the selected body');
      // (0.113.0) a copy of a step that joined the part (a feature pattern's) is not made as a body of its own
      if (ctx.joinOnly) throw Object.assign(new Error('it does not touch the part'), { offPart: true });
      const ids = putBodies(ctx, newId, tool, kind, meta);
      res.created.push(...ids);
      return ids;
    }
    let acc = touching[0].shape;
    for (const rec of touching.slice(1)) acc = acc.fuse(rec.shape);
    acc = acc.fuse(tool);
    try { acc = acc.simplify ? acc.simplify() : acc; } catch { /* keep */ }
    const clean = cleanedCopy(acc);
    if (clean) { acc.delete?.(); acc = clean; }
    const keep = touching[0];
    for (const rec of touching.slice(1)) { ctx.state.removeBody(rec.id); res.removed.push(rec.id); }
    const ids = putBodies(ctx, keep.id, acc, keep.kind, keep.meta, keep.nameHint);
    if (keep.unfold) { const r0 = ctx.state.body(keep.id); if (r0) ctx.state.setBody(keep.id, { ...r0, unfold: keep.unfold }); }
    // the joined body stays where it was (its component) and keeps riding on what it rode on
    for (const id of ids) {
      const r0 = ctx.state.body(id);
      // and keeps its pose (a boss joined onto a lever a machine axis turned: the lever's own drawing still shows it as
      // made, and what is picked on it later still rides on it)
      ctx.state.setBody(id, { ...r0, comp: keep.comp ?? null, ...(keep.anchor ? { anchor: keep.anchor } : {}), ...(keep.pose ? { pose: keep.pose } : {}) });
    }
    res.modified.push(keep.id);
    return ids;
  }
  if (op === 'cut' || op === 'intersect') {
    if (!cands.length) {
      if (op === 'cut') throw new Error('No body to cut');
      throw new Error('No body to intersect');
    }
    const out = [];
    let removedAny = false;
    for (const rec of cands) {
      let r;
      try {
        r = op === 'cut' ? rec.shape.cut(tool, ctx.boolOpts || {}) : rec.shape.intersect(tool);
      } catch (e) { throw new Error(withReason(`${op === 'cut' ? 'Cut' : 'Intersect'} failed`, e)); }
      const pieces = explodeSolids(r);
      // a body the cut does not reach into (the tool sits in its hole, or only meets a face) stays as it was
      if (op === 'cut' && pieces.length === 1 && !cutRemoves(rec.shape, pieces[0])) {
        for (const x of new Set([...pieces, r])) { try { x.delete?.(); } catch { /* already gone */ } }
        continue;
      }
      removedAny = true;
      ctx.state.removeBody(rec.id);
      if (!pieces.length) { res.removed.push(rec.id); continue; }
      pieces.forEach((p, k) => {
        const bid = k === 0 ? rec.id : `${rec.id}~${ctx.f.id.slice(-4)}${k}`;
        ctx.state.setBody(bid, { ...rec, shape: p });
        if (k === 0) res.modified.push(bid); else res.created.push(bid);
        out.push(bid);
      });
    }
    // no body to cut there: the feature keeps building and says so on the timeline
    if (op === 'cut' && !removedAny) ctx.warnings.push('The cut removes nothing: it does not reach into any body');
    return out;
  }
  throw new Error(`Unknown operation ${op}`);
}

/** True when a cut took material off: the body's volume went down (by more than rounding). */
function cutRemoves(before, after) {
  const v0 = volumeOf(before), v1 = volumeOf(after);
  if (!(v0 > 0) || !(v1 >= 0)) return true; // not measurable: take the cut
  return v0 - v1 > 1e-9 * Math.max(1, v0);
}

/** Quick touch test: distance between shapes ~ 0. */
function touches(a, b) {
  try {
    const d = R.measureDistanceBetween ? R.measureDistanceBetween(a, b) : 1;
    return d < 1e-7;
  } catch { return false; }
}

/** Unit normal from a frame-like or vector input. */
export const unit = (v) => V.norm(v);
export { fuseAll };
