// (0.113.0 c118f) The worker payloads of the SURFACE tab's steps: parameters read, sketch curves turned into world
// segments (lines and arcs exact, circles whole, every other curve as a fine run of points the kernel makes one smooth
// edge of), planes and axes resolved as the solid steps resolve theirs.
import { registerResolvers, resolveProfile, resolveAxis, resolvePlane, sketchPoint3, paramVal, ResolveError } from '../doc/resolve.js';
import { pt, curvePolyline } from '../sketch/model.js';

const opt = (d, name, what, dflt) => (name === undefined || name === null || name === '' ? dflt : paramVal(d, name, what));

/** One sketch's picked curves as world segments. */
function sketchSegs(ctx, sketchId, ids) {
  const sd = ctx.sketches.get(sketchId);
  const f = ctx.doc.feature(sketchId);
  if (!sd?.frame || !f?.sk) throw new ResolveError('A picked sketch is not available');
  const fr = sd.frame;
  const to3 = (p) => [fr.o[0] + fr.x[0] * p[0] + fr.y[0] * p[1], fr.o[1] + fr.x[1] * p[0] + fr.y[1] * p[1], fr.o[2] + fr.x[2] * p[0] + fr.y[2] * p[1]];
  const segs = [];
  for (const id of ids) {
    const e = f.sk.ents[id];
    if (!e) throw new ResolveError('A picked sketch curve was deleted');
    const P3 = (pid) => sketchPoint3(ctx, sketchId, pid);
    if (e.t === 'line') segs.push({ type: 'line', a: P3(e.p1), b: P3(e.p2) });
    else if (e.t === 'circle') segs.push({ type: 'circle', c: P3(e.c), r: e.r, n: fr.n });
    else if (e.t === 'arc') {
      const cc = pt(f.sk, e.c), s = pt(f.sk, e.s), en = pt(f.sk, e.e);
      if (!cc || !s || !en) throw new ResolveError('A sketch point was deleted');
      const r = Math.hypot(s[0] - cc[0], s[1] - cc[1]);
      const a0 = Math.atan2(s[1] - cc[1], s[0] - cc[0]);
      let a1 = Math.atan2(en[1] - cc[1], en[0] - cc[0]);
      while (a1 <= a0) a1 += Math.PI * 2;
      const am = (a0 + a1) / 2;
      segs.push({ type: 'arc', s: P3(e.s), m: to3([cc[0] + r * Math.cos(am), cc[1] + r * Math.sin(am)]), e: P3(e.e) });
    } else {
      // ellipses, elliptical arcs, conics, splines: a fine run of points (the kernel lays one smooth edge through them)
      const poly = curvePolyline(f.sk, id, 96);
      if (poly.length < 2) continue;
      const first = poly[0], last = poly[poly.length - 1];
      const closed = Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9;
      segs.push({ type: 'spline', pts: poly.map(to3), closed });
    }
  }
  return { segs, n: fr.n };
}

/** An input (curves, edges, profiles) as the kernel takes it: { chains, edges, profiles }. */
export function inputPayload(ctx, src) {
  const by = new Map();
  for (const c of src?.curves || []) {
    if (!by.has(c.sketch)) by.set(c.sketch, []);
    by.get(c.sketch).push(c.id);
  }
  return {
    chains: [...by].map(([sk, ids]) => sketchSegs(ctx, sk, ids)),
    edges: src?.edges || [],
    profiles: (src?.profiles || []).map((p) => resolveProfile(ctx, p)),
  };
}

/** A direction pick: a plane (its normal), a face, an axis, an edge or a sketch line. */
function dirPayload(ctx, r) {
  if (!r) return null;
  if (r.kind === 'sketchLine') return resolveAxis(ctx, r);
  if (r.kind === 'sketch') return resolvePlane(ctx, r);
  return r;
}

export const SURFACE_RESOLVERS = {
  surfExtrude: (ctx, f) => ({
    id: f.id, type: 'surfExtrude', ...inputPayload(ctx, f), mode: f.mode || 'one', d1: paramVal(ctx.doc, f.d1Param, 'Distance'),
    d2: f.mode === 'two' ? paramVal(ctx.doc, f.d2Param, 'Distance 2') : 0, flip: !!f.flip, dirRef: dirPayload(ctx, f.dirRef), op: f.op || 'new',
  }),
  surfRevolve: (ctx, f) => ({
    id: f.id, type: 'surfRevolve', ...inputPayload(ctx, f), axis: f.axis?.kind === 'sketchLine' ? resolveAxis(ctx, f.axis) : f.axis,
    mode: f.mode || 'full', angle1: f.mode === 'full' ? 360 : paramVal(ctx.doc, f.angle1Param, 'Angle'),
    angle2: f.mode === 'two' ? paramVal(ctx.doc, f.angle2Param, 'Angle 2') : 0, flip: !!f.flip, op: f.op || 'new',
  }),
  surfSweep: (ctx, f) => ({ id: f.id, type: 'surfSweep', ...inputPayload(ctx, f), path: inputPayload(ctx, f.path), orientation: f.orientation || 'perpendicular', op: f.op || 'new' }),
  surfLoft: (ctx, f) => ({
    id: f.id, type: 'surfLoft', sections: (f.sections || []).map((s) => inputPayload(ctx, s)), rails: (f.rails || []).map((r) => inputPayload(ctx, r)),
    closed: !!f.closed, ruled: !!f.ruled, op: f.op || 'new',
  }),
  patch: (ctx, f) => ({ id: f.id, type: 'patch', ...inputPayload(ctx, f), continuity: f.continuity || 'connected', op: f.op || 'new' }),
  ruled: (ctx, f) => ({
    id: f.id, type: 'ruled', edges: f.edges || [], type2: f.type2 || 'tangent', d: paramVal(ctx.doc, f.dParam, 'Distance'),
    angle: f.type2 === 'direction' ? 0 : opt(ctx.doc, f.angleParam, 'Angle', 0), dirRef: dirPayload(ctx, f.dirRef), flip: !!f.flip, alternate: !!f.alternate, op: f.op || 'new',
  }),
  offsetSurf: (ctx, f) => ({ id: f.id, type: 'offsetSurf', faces: f.faces || [], d: paramVal(ctx.doc, f.dParam, 'Offset Distance'), flip: !!f.flip, op: f.op || 'new' }),
  boundaryFill: (ctx, f) => ({
    id: f.id, type: 'boundaryFill', tools: (f.tools || []).map((t) => (t.kind === 'body' ? t : { kind: 'plane', plane: resolvePlane(ctx, t.plane || t) })),
    cells: f.cells || [], all: !!f.all, removeTools: !!f.removeTools, op: f.op || 'new', targets: f.targets || null,
  }),
  trim: (ctx, f) => ({ id: f.id, type: 'trim', bodies: f.bodies || [], tool: trimTool(ctx, f.tool), remove: f.remove || [] }),
  untrim: (ctx, f) => ({ id: f.id, type: 'untrim', faces: f.faces || [], loop: f.loop || 'all', extend: f.loop === 'inner' ? 0 : opt(ctx.doc, f.extendParam, 'Extend Distance', 1) }),
  extend: (ctx, f) => ({ id: f.id, type: 'extend', edges: f.edges || [], d: paramVal(ctx.doc, f.dParam, 'Extend Distance'), extType: f.extType || 'natural' }),
  stitch: (ctx, f) => ({ id: f.id, type: 'stitch', bodies: f.bodies || [], tol: opt(ctx.doc, f.tolParam, 'Tolerance', 0.001), solid: f.solid !== false }),
  unstitch: (ctx, f) => ({ id: f.id, type: 'unstitch', bodies: f.bodies || [], faces: f.faces || [], each: f.each !== false }),
  reverseNormal: (ctx, f) => ({ id: f.id, type: 'reverseNormal', bodies: f.bodies || [] }),
  deleteFace: (ctx, f) => ({ id: f.id, type: 'deleteFace', faces: f.faces || [], heal: !!f.heal }),
  developSurface: (ctx, f) => ({
    id: f.id, type: 'developSurface', body: f.body || null, plane: f.plane ? resolvePlane(ctx, f.plane) : null,
    dx: opt(ctx.doc, f.dxParam, 'X Offset', 0), dy: opt(ctx.doc, f.dyParam, 'Y Offset', 0),
    // (0.118.0) the Layout picked (Cross or Strip) reaches the engine; a step made before 0.116.0 has none (its own layout)
    ...(f.layout === 'cross' || f.layout === 'strip' ? { layout: f.layout } : {}),
  }),
};

/** A trimming tool: a body, a face, a plane, or sketch curves (each sketch's with its normal, pushed square through). */
function trimTool(ctx, t) {
  if (!t) throw new ResolveError('Select the trimming tool');
  if (t.kind === 'body' || t.kind === 'face') return t;
  if (t.kind === 'curves') {
    const ids = new Map();
    for (const c of t.curves || []) { if (!ids.has(c.sketch)) ids.set(c.sketch, []); ids.get(c.sketch).push(c.id); }
    return { kind: 'curves', chains: [...ids].map(([sk, list]) => sketchSegs(ctx, sk, list)) };
  }
  return { kind: 'plane', plane: resolvePlane(ctx, t.plane || t) };
}

registerResolvers(SURFACE_RESOLVERS);
