// Resolvers for Insert Part and Insert McMaster-Carr Part: document form -> kernel payload. The kernel reads the parts tables itself
// (src/parts/catalog.js), so the payload carries the part spec, the stack and the placements.
import { registerResolvers, paramVal, ResolveError, sketchPoint3 } from '../doc/resolve.js';
import { assetKey } from '../doc/document.js';
import { dirVec } from '../doc/freedirs.js';

/** A placement reference (hole edge, face + point, sketch point, model point) in kernel form. */
function atRef(ctx, it) {
  switch (it?.kind) {
    case 'edge': return { kind: 'edge', ref: { kind: 'edge', body: it.body, sig: it.sig, index: it.index } };
    case 'face': return { kind: 'face', ref: { kind: 'face', body: it.body, sig: it.sig, index: it.index }, p: it.p || null };
    case 'sketchPoint': {
      const sd = ctx.sketches.get(it.sketch);
      if (!sd) throw new ResolveError('A placement sketch is missing');
      return { kind: 'point', p: sketchPoint3(ctx, it.sketch, it.id), n: sd.frame?.n || [0, 0, 1] };
    }
    case 'point': return { kind: 'point', p: it.p, n: it.n || null };
    // (0.107.0) a part put in free: X / Y / Z (parameters) and the way its axis points
    case 'free': {
      const n = dirVec(it.along || '+Z');
      if (!n) throw new ResolveError(`A free part points along +X, -X, +Y, -Y, +Z or -Z (not "${it.along}")`);
      return { kind: 'point', p: [paramVal(ctx.doc, it.xParam, 'X'), paramVal(ctx.doc, it.yParam, 'Y'), paramVal(ctx.doc, it.zParam, 'Z')], n };
    }
    default: return { kind: 'origin' };
  }
}

registerResolvers({
  part: (ctx, f) => {
    if (!f.spec?.family) throw new ResolveError('Choose a part');
    return {
      id: f.id, type: 'part', spec: f.spec, fit: !!f.fit, stack: f.stack || null,
      at: (f.at || []).map((it) => atRef(ctx, it)), flip: !!f.flip, anchor: !!f.anchor,
      angle: f.angleParam ? paramVal(ctx.doc, f.angleParam, 'Angle') : 0,
      offset: f.offsetParam ? paramVal(ctx.doc, f.offsetParam, 'Offset') : 0,
    };
  },
  // Insert McMaster-Carr Part: the downloaded STEP is kept once in the design (its asset); a preview carries it along
  mcm: (ctx, f) => {
    const data = f.data ?? ctx.doc.asset?.(f.asset);
    if (!data) throw new ResolveError('The STEP file of this McMaster-Carr part is missing from the design');
    return {
      id: f.id, type: 'mcm', data, key: f.asset || assetKey(data), pn: f.pn || '', desc: f.desc || '', fileName: f.fileName || '',
      at: (f.at || []).map((it) => atRef(ctx, it)), flip: !!f.flip, anchor: !!f.anchor,
      angle: f.angleParam ? paramVal(ctx.doc, f.angleParam, 'Angle') : 0,
      offset: f.offsetParam ? paramVal(ctx.doc, f.offsetParam, 'Offset') : 0,
    };
  },
});
