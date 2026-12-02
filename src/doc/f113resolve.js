// The 0.113.0 solid feature tools' resolvers (c113f): document form -> the worker's form. The Chamfer's Two Distances /
// Distance and Angle, the Fillet's Asymmetric and Rule Fillet, the Hole's Tapped / Taper Tapped / On Face add to the
// resolvers that were there (a feature of a type they knew goes on to them unchanged); Thread, Split Body, Split Face,
// Scale, Draft, Offset Face and Replace Face are new. Registered when imported (src/commands/f113.js imports it).
import { registerResolvers, resolverOf, paramVal, ResolveError, sketchPoint3, resolvePlane, resolvePath } from './resolve.js';
import { threadSpec, nptDiameters } from '../parts/threads.js';
import { expandAllPoints } from '../sketch/model.js';

const before = { fillet: resolverOf('fillet'), chamfer: resolverOf('chamfer'), hole: resolverOf('hole') };

/** A thread as the feature keeps it ({ type, designation, cls, hand }) -> the kernel's numbers (and the note). */
export function threadOfFeature(t, internal) {
  if (!t?.designation) throw new ResolveError('Pick a thread size');
  let spec;
  try { spec = threadSpec(t, internal); } catch (e) { throw new ResolveError(e.message); }
  if (spec.type === 'npt') spec.minorTop = nptDiameters(spec, 0).minor;
  return spec;
}

/** A Split Body / Split Face tool -> kernel form: a plane, a face, or sketch curves in the world (with their sketch's normal). */
function splitTool(ctx, t) {
  if (!t) throw new ResolveError('Select the splitting tool');
  if (t.kind === 'face') return { kind: 'face', ref: t.ref || t };
  if (t.kind === 'curves') {
    const curves = [];
    for (const c of t.curves || []) {
      const sd = ctx.sketches.get(c.sketch);
      const sf = ctx.doc.feature(c.sketch);
      const e = sf?.sk.ents[c.id];
      if (!sd || !e) throw new ResolveError('A splitting sketch curve was deleted');
      const n = sd.frame.n;
      if (e.t === 'circle') {
        const cc = sketchPoint3(ctx, c.sketch, e.c);
        curves.push({ type: 'circle', c: cc, r: e.r, n });
      } else for (const seg of resolvePath(ctx, [c])) curves.push({ ...seg, n });
    }
    if (!curves.length) throw new ResolveError('Select sketch lines, arcs or circles to split with');
    return { kind: 'curves', curves, n: curves[0].n };
  }
  return { kind: 'plane', plane: resolvePlane(ctx, t.plane || t) };
}

/** A Scale's point -> a world point: the origin, a sketch point, a vertex (its point), a construction point's place. */
function scalePoint(ctx, p) {
  if (!p || p.kind === 'origin') return [0, 0, 0];
  if (p.kind === 'sketchPoint') return sketchPoint3(ctx, p.sketch, p.id);
  if (Array.isArray(p.p)) return p.p.slice(0, 3);
  throw new ResolveError('The scale point cannot be used');
}

const opt = (d, name, what, dflt) => (name === undefined || name === null || name === '' ? dflt : paramVal(d, name, what));

registerResolvers({
  fillet: (ctx, f) => {
    const d = ctx.doc;
    if (f.filletType === 'rule') {
      return {
        id: f.id, type: 'fillet', filletType: 'rule', rule: f.rule === 'between' ? 'between' : 'all', faces: f.faces || [], faces2: f.faces2 || [],
        bodies: f.bodies || [], topology: f.topology || 'both', r: paramVal(d, f.rParam, 'Radius'),
      };
    }
    if (f.radiusType === 'asymmetric') {
      return { id: f.id, type: 'fillet', radiusType: 'asymmetric', edges: f.edges || [], r: paramVal(d, f.rParam, 'Distance 1'), r2: paramVal(d, f.r2Param, 'Distance 2'), flip: !!f.flip };
    }
    return before.fillet(ctx, f);
  },
  chamfer: (ctx, f) => {
    const d = ctx.doc;
    if (f.chamferType === 'two') return { id: f.id, type: 'chamfer', chamferType: 'two', edges: f.edges || [], d: paramVal(d, f.dParam, 'Distance 1'), d2: paramVal(d, f.d2Param, 'Distance 2'), flip: !!f.flip };
    if (f.chamferType === 'angle') return { id: f.id, type: 'chamfer', chamferType: 'angle', edges: f.edges || [], d: paramVal(d, f.dParam, 'Distance'), angle: paramVal(d, f.angleParam, 'Angle'), flip: !!f.flip };
    return before.chamfer(ctx, f);
  },
  hole: (ctx, f) => {
    const d = ctx.doc;
    const tap = f.tap === 'tapped' || f.tap === 'tapered' ? f.tap : 'simple';
    // the points of an On Face hole go to the kernel as they are (it finds the center from the face and its edges)
    // (0.118.0 B8x) "all" the points of a sketch read again now, one entry each
    const all = expandAllPoints(f.points, (id) => d.feature(id));
    const sketchPts = all.filter((p) => p.kind !== 'face');
    const base = before.hole(ctx, { ...f, points: sketchPts, ...(tap === 'tapped' && !f.diaParam ? { diaParam: 1 } : {}), ...(tap === 'tapered' && !f.diaParam ? { diaParam: 1 } : {}) });
    let k = 0;
    const points = all.map((p, i) => (p.kind === 'face'
      ? { kind: 'face', face: p.face, e1: p.e1, e2: p.e2, o1: paramVal(d, p.o1Param, 'Offset 1'), o2: paramVal(d, p.o2Param, 'Offset 2'), at: p.at || null, flip: !!f.flip, key: `(face${i})` }
      : base.points[k++]));
    const out = { ...base, points };
    if (tap !== 'simple') {
      out.tap = tap;
      out.thread = threadOfFeature(f.thread, true);
      out.modeled = !!f.modeled;
      out.fullTap = !!f.fullTap;
      out.threadDepth = f.through && f.fullTap ? 0 : opt(d, f.threadDepthParam, 'Thread Depth', out.thread.l2 || out.depth);
      if (tap === 'tapped') out.dia = out.thread.tapDrillDia;
    }
    return out;
  },
  thread: (ctx, f) => {
    const d = ctx.doc;
    return {
      id: f.id, type: 'thread', faces: f.faces || [], at: f.at || [], modeled: !!f.modeled, full: f.full !== false,
      length: f.full !== false ? 0 : paramVal(d, f.lengthParam, 'Thread Length'), offset: f.full !== false ? 0 : opt(d, f.offsetParam, 'Offset', 0),
      spec: { ...threadOfFeature(f.thread, !!f.internal), internal: f.internal ?? null },
    };
  },
  splitbody: (ctx, f) => ({ id: f.id, type: 'splitbody', bodies: f.bodies || [], tool: splitTool(ctx, f.tool), extend: f.extend !== false }),
  splitface: (ctx, f) => ({ id: f.id, type: 'splitface', faces: f.faces || [], tool: splitTool(ctx, f.tool), extend: f.extend !== false }),
  scale: (ctx, f) => {
    const d = ctx.doc;
    const uniform = f.uniform !== false;
    return {
      id: f.id, type: 'scale', bodies: f.bodies || [], comps: f.comps || [], point: scalePoint(ctx, f.point), uniform,
      s: uniform ? paramVal(d, f.sParam, 'Scale Factor') : 1,
      sx: uniform ? 1 : paramVal(d, f.sxParam, 'X Scale'), sy: uniform ? 1 : paramVal(d, f.syParam, 'Y Scale'), sz: uniform ? 1 : paramVal(d, f.szParam, 'Z Scale'),
    };
  },
  draft: (ctx, f) => {
    const d = ctx.doc;
    const side = f.side === 'two' || f.side === 'symmetric' ? f.side : 'one';
    return {
      id: f.id, type: 'draft', faces: f.faces || [], plane: resolvePlane(ctx, f.plane), side, flip: !!f.flip,
      angle: paramVal(d, f.angleParam, 'Angle'), angle2: side === 'two' ? paramVal(d, f.angle2Param, 'Angle 2') : 0,
    };
  },
  offsetface: (ctx, f) => ({ id: f.id, type: 'offsetface', faces: f.faces || [], d: paramVal(ctx.doc, f.dParam, 'Distance') }),
  replaceface: (ctx, f) => ({ id: f.id, type: 'replaceface', faces: f.faces || [], target: f.target?.kind === 'face' ? f.target : resolvePlane(ctx, f.target), tangentChain: f.tangentChain !== false }),
});
