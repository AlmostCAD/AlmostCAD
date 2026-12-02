// (0.113.0) The worker payloads of the patterns and mirrors of every Object Type, Pattern on Path, Pipe, Sphere, Torus,
// Rib, Web, Emboss, Thicken and the new construction. A step patterned as a feature is resolved here as it is on the
// timeline (its own payload rides inside the pattern's), so the kernel can build it again at every copy.
import { registerResolvers, resolveFeature, resolveProfile, resolvePath, resolvePlane, resolveAxis, paramVal, movePointToWorld, ResolveError } from './resolve.js';

/** Steps a pattern or mirror can build again: the ones that add or cut a shape of their own. */
export const PATTERNABLE = new Set(['extrude', 'revolve', 'sweep', 'loft', 'hole', 'primitive', 'coil', 'pipe', 'sphere', 'torus', 'rib', 'web', 'emboss', 'thicken']);

const opt = (d, name, what, dflt) => (name === undefined || name === null || name === '' ? dflt : paramVal(d, name, what));

/** The picked steps' payloads (each one that cannot be built carries its reason; the kernel says it on the timeline). */
function featurePayloads(ctx, f) {
  const doc = ctx.doc;
  const at = doc.featureIndex(f.id);
  return (f.feats || []).map((id) => {
    const g = doc.feature(id);
    if (!g) return { id, error: 'the step was deleted' };
    const name = g.name;
    if (at >= 0 && doc.featureIndex(id) > at) return { id, name, error: 'it comes after this step on the timeline' };
    if (g.suppressed) return { id, name, error: 'it is suppressed' };
    if (!PATTERNABLE.has(g.type)) return { id, name, error: 'it makes no shape of its own (pattern its faces or bodies instead)' };
    // at: where it stands on the timeline (Identical builds it on the model as it stood there)
    try { return { ...resolveFeature(ctx, g), name, at: doc.featureIndex(id) }; } catch (e) { return { id, name, error: e.message || String(e) }; }
  });
}

/** What a pattern or mirror copies, as the kernel takes it. */
function objectsOf(ctx, f) {
  const objects = f.objects || 'bodies';
  const out = { objects, bodies: f.bodies || [], skip: (f.skip || []).map(String) };
  if (objects === 'features') { out.feats = featurePayloads(ctx, f); out.compute = f.compute === 'adjust' ? 'adjust' : 'identical'; }
  if (objects === 'faces') out.faces = f.faces || [];
  if (objects === 'comps') out.comps = f.comps || [];
  return out;
}

const axisOf = (ctx, a) => { if (!a) throw new ResolveError('Select an axis'); return resolveAxis(ctx, a); };

export const RESOLVERS_113 = {
  pattern: (ctx, f) => {
    const d = ctx.doc;
    const base = { id: f.id, type: 'pattern', join: !!f.join, ...objectsOf(ctx, f) };
    if (f.kind === 'circ') {
      return { ...base, kind: 'circ', axis: axisOf(ctx, f.axis), n: paramVal(d, f.nParam, 'Quantity'), angle: f.full ? 360 : paramVal(d, f.angleParam, 'Angle'), full: !!f.full };
    }
    if (f.kind === 'path') {
      return {
        ...base, kind: 'path', path: resolvePath(ctx, f.path), pathEdges: f.pathEdges || [],
        n: paramVal(d, f.nParam, 'Quantity'), d: paramVal(d, f.dParam, 'Distance'), extent: f.extent !== false,
        start: opt(d, f.startParam, 'Start Point', 0), flip: !!f.flip, orient: f.orient === 'path' ? 'path' : 'identical',
      };
    }
    return {
      ...base, kind: 'rect',
      dir1: axisOf(ctx, f.dir1), n1: paramVal(d, f.n1Param, 'Quantity'), s1: paramVal(d, f.s1Param, 'Distance'), extent1: f.extent1 !== false, flip1: !!f.flip1,
      dir2: f.dir2 ? axisOf(ctx, f.dir2) : null, n2: f.dir2 ? paramVal(d, f.n2Param, 'Quantity 2') : 1, s2: f.dir2 ? paramVal(d, f.s2Param, 'Distance 2') : 0, extent2: f.extent2 !== false, flip2: !!f.flip2,
    };
  },

  mirror: (ctx, f) => {
    if (!f.plane) throw new ResolveError('Select a plane');
    return { id: f.id, type: 'mirror', plane: resolvePlane(ctx, f.plane), join: !!f.join, ...objectsOf(ctx, f) };
  },

  pipe: (ctx, f) => {
    const d = ctx.doc;
    return {
      id: f.id, type: 'pipe', path: resolvePath(ctx, f.path), pathEdges: f.pathEdges || [],
      section: f.section || 'circle', size: paramVal(d, f.sizeParam, 'Section Size'), hollow: !!f.hollow,
      wall: f.hollow ? paramVal(d, f.wallParam, 'Wall Thickness') : 0, dist: opt(d, f.distParam, 'Distance', 1),
      op: f.op || 'new', targets: f.targets || null,
    };
  },

  sphere: (ctx, f) => ({
    id: f.id, type: 'sphere', plane: resolvePlane(ctx, f.plane), center: f.center ? movePointToWorld(ctx, f.center, 'center point') : null,
    d: paramVal(ctx.doc, f.dParam, 'Diameter'), op: f.op || 'new', targets: f.targets || null,
  }),
  torus: (ctx, f) => ({
    id: f.id, type: 'torus', plane: resolvePlane(ctx, f.plane), center: f.center ? movePointToWorld(ctx, f.center, 'center point') : null,
    d1: paramVal(ctx.doc, f.d1Param, 'Diameter 1'), d2: paramVal(ctx.doc, f.d2Param, 'Diameter 2'), position: f.position || 'center',
    op: f.op || 'new', targets: f.targets || null,
  }),

  rib: (ctx, f) => ribLike(ctx, f, 'rib'),
  web: (ctx, f) => ribLike(ctx, f, 'web'),

  emboss: (ctx, f) => {
    const d = ctx.doc;
    return {
      id: f.id, type: 'emboss', profiles: (f.profiles || []).map((p) => resolveProfile(ctx, p)), face: f.face || null,
      mode: f.mode === 'deboss' ? 'deboss' : 'emboss', depth: paramVal(d, f.depthParam, 'Depth'), wrap: !!f.wrap,
      angle: opt(d, f.angleParam, 'Rotation Angle', 0), dx: opt(d, f.dxParam, 'Horizontal Distance', 0), dy: opt(d, f.dyParam, 'Vertical Distance', 0),
    };
  },

  thicken: (ctx, f) => ({
    id: f.id, type: 'thicken', faces: f.faces || [], t: paramVal(ctx.doc, f.tParam, 'Thickness'), dir: f.dir === 'symmetric' ? 'symmetric' : 'one',
    flip: !!f.flip, op: f.op || 'new', targets: f.targets || null,
  }),

  cpoint: (ctx, f) => {
    const out = { id: f.id, type: 'cpoint', mode: f.mode };
    if (f.mode === 'vertex') out.point = movePointToWorld(ctx, f.point, 'point');
    if (f.mode === '2edges') out.edges = (f.edges || []).map((e) => resolveAxis(ctx, e));
    if (f.mode === 'center') { out.edge = f.edge || null; out.face = f.face || null; }
    if (f.mode === 'edgePlane') { out.axis = resolveAxis(ctx, f.axis); out.plane = resolvePlane(ctx, f.plane); }
    return out;
  },
};

/** The planes and axes made the new ways; the others as before. */
export function moreConstruction() {
  return {
    cplane: (ctx, f) => {
      const d = ctx.doc;
      if (f.mode === 'tangent') return { id: f.id, type: 'cplane', mode: 'tangent', face: f.face, angle: opt(d, f.angleParam, 'Angle', 0), ref: f.ref ? resolvePlane(ctx, f.ref) : null };
      if (f.mode === 'path') {
        return { id: f.id, type: 'cplane', mode: 'path', path: resolvePath(ctx, f.path), pathEdges: f.pathEdges || [], atType: f.atType === 'distance' ? 'distance' : 'proportion', at: paramVal(d, f.atParam, 'Distance') };
      }
      if (f.mode === '2edges') return { id: f.id, type: 'cplane', mode: '2edges', edges: (f.edges || []).map((e) => resolveAxis(ctx, e)) };
      // the ways made before 0.113.0, as resolve.js reads them
      const out = { id: f.id, type: 'cplane', mode: f.mode };
      if (f.mode === 'offset') { out.base = resolvePlane(ctx, f.base); out.d = paramVal(d, f.dParam, 'Distance'); }
      if (f.mode === 'angle') { out.axis = resolveAxis(ctx, f.axis); out.base = resolvePlane(ctx, f.base); out.angle = paramVal(d, f.angleParam, 'Angle'); }
      if (f.mode === 'mid') { out.a = resolvePlane(ctx, f.a); out.b = resolvePlane(ctx, f.b); }
      if (f.mode === '3pt') out.points = f.points;
      return out;
    },
    caxis: (ctx, f) => {
      if (f.mode === 'perpPoint') return { id: f.id, type: 'caxis', mode: 'perpPoint', face: f.face, point: movePointToWorld(ctx, f.point, 'point') };
      return { id: f.id, type: 'caxis', mode: f.mode, edge: f.edge, face: f.face, points: f.points, plane: resolvePlane(ctx, f.plane), point: f.point };
    },
  };
}

function ribLike(ctx, f, type) {
  const d = ctx.doc;
  const curves = f.curves || [];
  if (!curves.length) throw new ResolveError(type === 'web' ? 'Select open sketch curves' : 'Select an open sketch curve');
  const sk = new Set(curves.map((c) => c.sketch));
  if (sk.size > 1) throw new ResolveError('Pick curves of one sketch');
  const sd = ctx.sketches.get(curves[0].sketch);
  if (!sd?.frame) throw new ResolveError('The sketch is not available');
  return {
    id: f.id, type, frame: sd.frame,
    // a rib is one chain of curves; a web makes a wall of each curve
    curves: type === 'rib' ? [resolvePath(ctx, curves)] : curves.map((c) => resolvePath(ctx, [c])),
    thick: f.thick || 'symmetric', t: paramVal(d, f.tParam, 'Thickness'), t2: f.thick === 'two' ? paramVal(d, f.t2Param, 'Thickness 2') : 0,
    flip: !!f.flip, depth: f.depth === 'distance' ? 'distance' : 'next', d: f.depth === 'distance' ? paramVal(d, f.dParam, 'Depth') : 0,
    flipDepth: !!f.flipDepth, op: 'join', targets: f.targets || null,
  };
}

registerResolvers({ ...RESOLVERS_113, ...moreConstruction() });
