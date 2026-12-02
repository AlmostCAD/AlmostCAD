// Turn a document-form feature (parameter names, sketch profile refs) into the worker payload
// (plain numbers, 2D loops + frames, topological refs).
import { findRegionAt } from '../sketch/profiles.js';
import { pt, expandAllPoints } from '../sketch/model.js';
import { freeMoveMatrix, WORLD_PIVOT } from '../kernel/xform.js';

export class ResolveError extends Error {}

export function paramVal(doc, name, what = 'value') {
  if (name === undefined || name === null || name === '') return undefined;
  if (typeof name === 'number') { if (!Number.isFinite(name)) throw new ResolveError(`${what}: invalid value`); return name; }
  const v = doc.paramValue(name);
  if (!Number.isFinite(v)) {
    const r = doc.evalParams().get(name);
    throw new ResolveError(`${what}: ${r?.error || `parameter ${name} has no value`}`);
  }
  return v;
}

/** Region (with loops) + frame for a profile reference {sketch, key, sample}. */
export function resolveProfile(ctx, pr) {
  const sd = ctx.sketches.get(pr.sketch);
  if (!sd) throw new ResolveError('The profile sketch is not available');
  let reg = sd.regions.find((r) => r.key === pr.key);
  if (!reg && pr.sample) reg = findRegionAt(sd.regions, pr.sample);
  if (!reg) throw new ResolveError('A selected profile no longer exists');
  return { frame: sd.frame, region: { outer: reg.outer, holes: reg.holes } };
}

/** 3D point of a sketch point in its sketch frame. */
export function sketchPoint3(ctx, sketchId, pointId) {
  const sd = ctx.sketches.get(sketchId);
  const f = ctx.doc.feature(sketchId);
  if (!sd || !f) throw new ResolveError('Sketch not available');
  const p = pt(f.sk, pointId);
  if (!p) throw new ResolveError('Sketch point was deleted');
  const fr = sd.frame;
  return [fr.o[0] + fr.x[0] * p[0] + fr.y[0] * p[1], fr.o[1] + fr.x[1] * p[0] + fr.y[1] * p[1], fr.o[2] + fr.x[2] * p[0] + fr.y[2] * p[1]];
}

/** Axis reference -> worker axis ref (sketch lines become explicit 'line' axes). */
export function resolveAxis(ctx, a) {
  if (!a) return null;
  if (a.kind === 'sketchLine') {
    const f = ctx.doc.feature(a.sketch);
    const l = f?.sk.ents[a.id];
    if (!l) throw new ResolveError('Axis line was deleted');
    const p1 = sketchPoint3(ctx, a.sketch, l.p1), p2 = sketchPoint3(ctx, a.sketch, l.p2);
    return { kind: 'line', o: p1, d: [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]] };
  }
  return a;
}

/** Sketch curves chain -> 3D path segments. */
export function resolvePath(ctx, path) {
  const out = [];
  for (const c of path || []) {
    const f = ctx.doc.feature(c.sketch);
    const e = f?.sk.ents[c.id];
    if (!e) throw new ResolveError('A path curve was deleted');
    const P3 = (pid) => sketchPoint3(ctx, c.sketch, pid);
    if (e.t === 'line') out.push({ type: 'line', a: P3(e.p1), b: P3(e.p2) });
    else if (e.t === 'arc') {
      const sd = ctx.sketches.get(c.sketch);
      if (!sd?.frame) throw new ResolveError('Sketch not available');
      const cc = pt(f.sk, e.c), s = pt(f.sk, e.s), en = pt(f.sk, e.e);
      if (!cc || !s || !en) throw new ResolveError('Sketch point was deleted');
      const r = Math.hypot(s[0] - cc[0], s[1] - cc[1]);
      let a0 = Math.atan2(s[1] - cc[1], s[0] - cc[0]), a1 = Math.atan2(en[1] - cc[1], en[0] - cc[0]);
      while (a1 <= a0) a1 += Math.PI * 2;
      const am = (a0 + a1) / 2;
      const m2 = [cc[0] + r * Math.cos(am), cc[1] + r * Math.sin(am)];
      const fr = sd.frame;
      const to3 = (p) => [fr.o[0] + fr.x[0] * p[0] + fr.y[0] * p[1], fr.o[1] + fr.x[1] * p[0] + fr.y[1] * p[1], fr.o[2] + fr.x[2] * p[0] + fr.y[2] * p[1]];
      out.push({ type: 'arc', s: P3(e.s), m: to3(m2), e: P3(e.e) });
    }
  }
  return out;
}

/** Plane reference resolution: sketch planes pass through; 'sketchFrame' resolves to an explicit frame. */
export function resolvePlane(ctx, p) {
  if (!p) return null;
  if (p.kind === 'sketch') {
    const sd = ctx.sketches.get(p.id);
    if (!sd) throw new ResolveError('Sketch plane not available');
    return { kind: 'frame', frame: sd.frame };
  }
  return p;
}

const RESOLVERS = {
  sketch: (ctx, f) => ({ id: f.id, type: 'sketch', frame: ctx.sketches.get(f.id)?.frame }),

  extrude: (ctx, f) => {
    const d = ctx.doc;
    return {
      id: f.id, type: 'extrude',
      profiles: (f.profiles || []).map((p) => resolveProfile(ctx, p)),
      faces: f.faces || [],
      mode: f.mode || 'one',
      d1: f.ext1 === 'distance' || !f.ext1 ? paramVal(d, f.d1Param, 'Distance') : 0,
      d2: f.mode === 'two' && f.ext2 !== 'all' && f.ext2 !== 'to' ? paramVal(d, f.d2Param, 'Distance 2') : 0,
      symmetricWhole: !!f.symmetricWhole,
      ext1: f.ext1 || 'distance', ext2: f.ext2 || 'distance',
      to1: f.to1 || null, to2: f.to2 || null,
      toOffset1: f.toOffset1Param ? paramVal(d, f.toOffset1Param) : 0,
      taper1: f.taper1Param ? paramVal(d, f.taper1Param, 'Taper') : 0,
      taper2: f.taper2Param ? paramVal(d, f.taper2Param, 'Taper') : 0,
      startOffset: f.startOffsetParam ? paramVal(d, f.startOffsetParam, 'Offset') : 0,
      flip: !!f.flip,
      op: f.op || 'new', targets: f.targets || null,
    };
  },

  revolve: (ctx, f) => ({
    id: f.id, type: 'revolve',
    profiles: (f.profiles || []).map((p) => resolveProfile(ctx, p)),
    faces: f.faces || [],
    axis: axisToWorld(ctx, f.axis),
    mode: f.mode || 'angle',
    angle1: f.mode === 'full' ? 360 : paramVal(ctx.doc, f.angle1Param, 'Angle'),
    angle2: f.mode === 'two' ? paramVal(ctx.doc, f.angle2Param, 'Angle 2') : 0,
    symmetricWhole: !!f.symmetricWhole, flip: !!f.flip,
    op: f.op || 'new', targets: f.targets || null,
  }),

  sweep: (ctx, f) => ({
    id: f.id, type: 'sweep',
    profiles: (f.profiles || []).map((p) => resolveProfile(ctx, p)),
    path: resolvePath(ctx, f.path), pathEdges: f.pathEdges || [],
    orientation: f.orientation || 'perpendicular', op: f.op || 'new', targets: f.targets || null,
  }),

  loft: (ctx, f) => ({
    id: f.id, type: 'loft',
    sections: (f.sections || []).map((s) => (s.face ? { face: s.face } : resolveProfile(ctx, s))),
    ruled: !!f.ruled, op: f.op || 'new', targets: f.targets || null,
  }),

  // Radius Type: Constant (rParam), Chord Length (chordParam) or Variable (rParam = the Start Radius,
  // r2Param the End Radius, points [{ tParam (0..1 along the edge), rParam }]); a fillet saved before it is Constant
  fillet: (ctx, f) => {
    const d = ctx.doc;
    const out = { id: f.id, type: 'fillet', edges: f.edges || [] };
    if (f.radiusType === 'chord') return { ...out, radiusType: 'chord', c: paramVal(d, f.chordParam, 'Chord Length') };
    if (f.radiusType === 'variable') {
      return {
        ...out, radiusType: 'variable', r: paramVal(d, f.rParam, 'Start Radius'), r2: paramVal(d, f.r2Param, 'End Radius'),
        points: (f.points || []).map((p, k) => ({ t: paramVal(d, p.tParam, `Point ${k + 1} Position`), r: paramVal(d, p.rParam, `Point ${k + 1} Radius`) })),
      };
    }
    return { ...out, r: paramVal(d, f.rParam, 'Radius') };
  },
  chamfer: (ctx, f) => ({ id: f.id, type: 'chamfer', edges: f.edges || [], d: paramVal(ctx.doc, f.dParam, 'Distance') }),
  shell: (ctx, f) => ({ id: f.id, type: 'shell', faces: f.faces || [], bodies: f.bodies || [], t: paramVal(ctx.doc, f.tParam, 'Thickness'), direction: f.direction || 'inside' }),
  combine: (ctx, f) => ({ id: f.id, type: 'combine', target: f.target, tools: f.tools || [], op: f.op || 'join', keepTools: !!f.keepTools, newBody: !!f.newBody }),

  move: (ctx, f) => {
    const d = ctx.doc;
    const out = { id: f.id, type: 'move', bodies: f.bodies || [], copy: !!f.copy };
    // Move Object = Components: whole components move (everything in them); Faces: the faces of one body (#86)
    if (f.comps?.length) out.comps = f.comps.slice();
    if (f.faces?.length) { out.faces = f.faces.slice(); out.copy = false; }
    // the names the copied components get ("<name> (1)", from the names shown when the copy was made)
    if (f.copy && f.copyNames) out.copyNames = { ...f.copyNames };
    const len = (name, what) => (name === undefined || name === null || name === '' ? 0 : paramVal(d, name, what));
    // a placement Paste New makes (#88): what was copied off a linked copy put where that copy stood (a matrix)
    if (f.place && Array.isArray(f.m) && f.m.length === 16) { out.m = f.m.slice(); return out; }
    const t = f.moveType;
    if (!t) {
      // a move saved before 0.8: X / Y / Z Distance and an optional turn about an axis (turned first)
      out.translate = [len(f.dxParam, 'X Distance'), len(f.dyParam, 'Y Distance'), len(f.dzParam, 'Z Distance')];
      if (f.rotAxis && f.angleParam) out.rotate = { axis: axisToWorld(ctx, f.rotAxis), angle: paramVal(d, f.angleParam, 'Angle') };
      return out;
    }
    if (t === 'free') {
      out.m = freeMoveMatrix(f.pivot || WORLD_PIVOT,
        [len(f.dxParam, 'X Distance'), len(f.dyParam, 'Y Distance'), len(f.dzParam, 'Z Distance')],
        [len(f.axParam, 'X Angle'), len(f.ayParam, 'Y Angle'), len(f.azParam, 'Z Angle')]);
    } else if (t === 'translate') {
      // Direction (#86): Design XYZ (as before), Component XYZ (the distances along the component's own axes, turned
      // as it is when the step is made), Pick Direction (one distance along an edge or axis)
      if (f.direction === 'pick') {
        if (!f.dirAxis) throw new ResolveError('Select the edge or axis to move along');
        out.along = { axis: axisToWorld(ctx, f.dirAxis), d: len(f.distParam, 'Distance') };
      } else {
        out.translate = [len(f.dxParam, 'X Distance'), len(f.dyParam, 'Y Distance'), len(f.dzParam, 'Z Distance')];
        if (f.direction === 'comp' && f.dirComp) out.translateIn = f.dirComp;
      }
    } else if (t === 'rotate') {
      if (!f.rotAxis) throw new ResolveError('Select an axis to rotate about');
      out.rotate = { axis: axisToWorld(ctx, f.rotAxis), angle: len(f.angleParam, 'Angle') };
    } else if (t === 'p2p') {
      out.from = movePointToWorld(ctx, f.from, 'origin point');
      out.to = movePointToWorld(ctx, f.to, 'target point');
    } else if (t === 'p2pos') {
      out.from = movePointToWorld(ctx, f.from, 'origin point');
      out.target = [len(f.pxParam, 'X'), len(f.pyParam, 'Y'), len(f.pzParam, 'Z')];
    } else throw new ResolveError(`Unknown move type "${t}"`);
    return out;
  },

  anchor: (ctx, f) => ({ id: f.id, type: 'anchor', parts: f.parts || [], to: f.release ? null : (f.to || null), release: !!f.release }),

  maxis: (ctx, f) => {
    const d = ctx.doc;
    const lim = (name, what) => (name === undefined || name === null || name === '' ? null : paramVal(d, name, what));
    return {
      id: f.id, type: 'maxis', name: f.name, bodies: f.bodies || [], kind: f.kind === 'rotary' ? 'rotary' : 'linear',
      axis: axisToWorld(ctx, f.axis), pos: paramVal(d, f.posParam, 'Position'),
      min: lim(f.minParam, 'Minimum travel'), max: lim(f.maxParam, 'Maximum travel'),
    };
  },

  // (#87) a joint: its alignment and each degree of motion's value and limits read from their parameters
  joint: (ctx, f) => {
    const d = ctx.doc;
    const num = (name, what, dflt = 0) => (name ? paramVal(d, name, what) : dflt);
    const lim = (name, what) => (name === undefined || name === null || name === '' ? null : paramVal(d, name, what));
    const dofs = f.dofs || [];
    return {
      id: f.id, type: 'joint', name: f.name, comp1: f.comp1 || null, comp2: f.comp2 || null, o1: f.o1 || null, o2: f.o2 || null,
      motion: f.motion || 'rigid', choices: { ...(f.choices || {}) }, flip: !!f.flip, asBuilt: !!f.asBuilt,
      rel: Array.isArray(f.rel) && f.rel.length === 16 && f.rel.every(Number.isFinite) ? f.rel.slice() : null,
      angle: num(f.angleParam, 'Angle'), offset: [num(f.oxParam, 'Offset X'), num(f.oyParam, 'Offset Y'), num(f.ozParam, 'Offset Z')],
      values: dofs.map((x) => num(x.param, x.label || 'Motion')),
      limits: dofs.map((x) => ({ min: lim(x.minParam, 'Minimum'), max: lim(x.maxParam, 'Maximum') })),
    };
  },

  mirror: (ctx, f) => ({ id: f.id, type: 'mirror', bodies: f.bodies || [], plane: planeToWorld(ctx, f.plane), join: !!f.join }),

  pattern: (ctx, f) => {
    const d = ctx.doc;
    if (f.kind === 'circ') {
      return { id: f.id, type: 'pattern', kind: 'circ', bodies: f.bodies || [], axis: axisToWorld(ctx, f.axis), n: paramVal(d, f.nParam, 'Quantity'), angle: f.full ? 360 : paramVal(d, f.angleParam, 'Angle'), full: !!f.full, join: !!f.join };
    }
    return {
      id: f.id, type: 'pattern', kind: 'rect', bodies: f.bodies || [], join: !!f.join,
      dir1: dirToWorld(ctx, f.dir1), n1: paramVal(d, f.n1Param, 'Quantity'), s1: paramVal(d, f.s1Param, 'Distance'), extent1: f.extent1 !== false, flip1: !!f.flip1,
      dir2: f.dir2 ? dirToWorld(ctx, f.dir2) : null, n2: f.dir2 ? paramVal(d, f.n2Param, 'Quantity 2') : 1, s2: f.dir2 ? paramVal(d, f.s2Param, 'Distance 2') : 0, extent2: f.extent2 !== false, flip2: !!f.flip2,
    };
  },

  hole: (ctx, f) => {
    const d = ctx.doc;
    // (0.118.0 B8x) "all" the points of a sketch: read again at every rebuild (a point added later gets its hole)
    const points = expandAllPoints(f.points, (id) => d.feature(id)).map((p) => {
      if (p.kind === 'sketchPoint') {
        const sd = ctx.sketches.get(p.sketch);
        const P3 = sketchPoint3(ctx, p.sketch, p.id);
        const n = sd.frame.n;
        // (0.103.0) key: the hole's faces are named for its sketch point, so deleting another hole leaves this one's picks
        return { p: P3, d: f.flip ? n : [-n[0], -n[1], -n[2]], key: `(${p.sketch}:${p.id})` };
      }
      return { p: p.p, d: p.d };
    });
    return {
      id: f.id, type: 'hole', points, kind: f.kind || 'simple', through: !!f.through,
      dia: paramVal(d, f.diaParam, 'Diameter'), depth: f.through ? 0 : paramVal(d, f.depthParam, 'Depth'),
      tipAngle: f.tipAngle ?? 118,
      cbDia: f.kind === 'counterbore' ? paramVal(d, f.cbDiaParam) : 0, cbDepth: f.kind === 'counterbore' ? paramVal(d, f.cbDepthParam) : 0,
      csDia: f.kind === 'countersink' ? paramVal(d, f.csDiaParam) : 0, csAngle: f.kind === 'countersink' ? (f.csAngle ?? 82) : 0,
      targets: f.targets || null,
    };
  },

  presspull: (ctx, f) => ({ id: f.id, type: 'presspull', face: f.face, d: paramVal(ctx.doc, f.dParam, 'Distance') }),
  remove: (ctx, f) => ({ id: f.id, type: 'remove', bodies: f.bodies || [], comps: f.comps || [] }),
  // components (0.9): New Component (empty / from bodies), Move to Component
  component: (ctx, f) => ({ id: f.id, type: 'component', parent: f.parent ?? null, comps: (f.comps || []).map((c) => ({ name: c.name, bodies: c.bodies || [] })) }),
  assign: (ctx, f) => ({ id: f.id, type: 'assign', bodies: f.bodies || [], to: f.to || null, ...(f.comps?.length ? { comps: f.comps.slice() } : {}) }),
  // (#88) a linked copy: the component copied (its place is where the copy starts), its number, the component it goes in
  link: (ctx, f) => ({ id: f.id, type: 'link', of: f.of, n: f.n, ...(f.parent !== undefined ? { parent: f.parent ?? null } : {}) }),
  coil: (ctx, f) => {
    const d = ctx.doc;
    const opt = (name, what, dflt) => (name === undefined || name === null || name === '' ? dflt : paramVal(d, name, what));
    return {
      id: f.id, type: 'coil', axis: axisToWorld(ctx, f.axis), mode: f.mode || 'revHeight',
      diameter: paramVal(d, f.dParam, 'Diameter'), revs: opt(f.revsParam, 'Revolutions', 4), height: opt(f.hParam, 'Height', 2),
      pitch: opt(f.pParam, 'Pitch', 0.5), taper: opt(f.taperParam, 'Taper Angle', 0), size: paramVal(d, f.sizeParam, 'Section Size'),
      offset: opt(f.offsetParam, 'Offset', 0), section: f.section || 'circle', position: f.position || 'center',
      lefthand: !!f.lefthand, op: f.op || 'new', targets: f.targets || null,
    };
  },

  primitive: (ctx, f) => ({
    id: f.id, type: 'primitive', shape: f.shape, frame: resolvePlaneFrame(ctx, f.plane),
    // a component's origin plane is read in the kernel, where the component is at that step
    plane: f.plane?.kind === 'origin' && f.plane.comp ? f.plane : null,
    w: f.wParam ? paramVal(ctx.doc, f.wParam) : 0, l: f.lParam ? paramVal(ctx.doc, f.lParam) : 0, h: paramVal(ctx.doc, f.hParam), r: f.rParam ? paramVal(ctx.doc, f.rParam) : 0,
    p0: f.p0 || [0, 0], center: f.center || [0, 0], op: f.op || 'new',
    // (0.118.0 B8x) the bodies a pasted box or cylinder cut / join is held to (src/doc/clipboard.js)
    targets: f.targets || null,
  }),
  // the STEP text: kept in the feature (before 0.10) or once in the document's assets; read in its own units from 0.10
  import: (ctx, f) => {
    const data = f.data ?? ctx.doc.asset?.(f.asset);
    if (!data) throw new ResolveError('The STEP file of this import is missing from the design');
    return { id: f.id, type: 'import', data, units: f.units || null, name: f.fileName || f.name };
  },

  cplane: (ctx, f) => {
    const d = ctx.doc;
    const out = { id: f.id, type: 'cplane', mode: f.mode };
    if (f.mode === 'offset') { out.base = resolvePlane(ctx, f.base); out.d = paramVal(d, f.dParam, 'Distance'); }
    if (f.mode === 'angle') { out.axis = resolveAxis(ctx, f.axis); out.base = resolvePlane(ctx, f.base); out.angle = paramVal(d, f.angleParam, 'Angle'); }
    if (f.mode === 'mid') { out.a = resolvePlane(ctx, f.a); out.b = resolvePlane(ctx, f.b); }
    if (f.mode === '3pt') out.points = f.points;
    return out;
  },
  caxis: (ctx, f) => ({ id: f.id, type: 'caxis', mode: f.mode, edge: f.edge, face: f.face, points: f.points, plane: resolvePlane(ctx, f.plane), point: f.point }),
};

/** Axis (doc form) -> worker axis ref (resolved against the worker state at evaluation time). */
/**
 * A Move/Copy point (Point to Point, Point to Position) -> kernel form: sketch points and the origin as world points,
 * body vertices / round-edge centers as edge references the kernel reads exactly.
 */
export function movePointToWorld(ctx, p, what = 'point') {
  if (!p) throw new ResolveError(`Select the ${what}`);
  if (p.kind === 'sketchPoint') return { kind: 'xyz', p: sketchPoint3(ctx, p.sketch, p.id) };
  // a component's origin point is read where the component is when the move runs
  if (p.kind === 'origin') return p.comp ? { kind: 'corigin', comp: p.comp } : { kind: 'xyz', p: [0, 0, 0] };
  if (p.kind === 'xyz') return { kind: 'xyz', p: p.p };
  if (p.kind === 'cpoint') return { kind: 'cpoint', id: p.id };
  if (p.kind === 'vertex' || p.kind === 'center') return { kind: p.kind, ref: { kind: 'edge', body: p.body, sig: p.sig, index: p.index }, at: p.at || 's' };
  throw new ResolveError(`The ${what} cannot be used`);
}

function axisToWorld(ctx, a) {
  if (!a) throw new ResolveError('Select an axis');
  return resolveAxis(ctx, a);
}
function dirToWorld(ctx, a) { return axisToWorld(ctx, a); }
function planeToWorld(ctx, p) {
  if (!p) throw new ResolveError('Select a plane');
  return resolvePlane(ctx, p);
}
function resolvePlaneFrame(ctx, p) {
  if (!p) return null;
  if (p.kind === 'origin' && p.comp) return null;
  if (p.kind === 'origin') return { XY: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, XZ: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] }, YZ: { o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] } }[p.name];
  if (p.kind === 'frame') return p.frame;
  if (p.kind === 'faceFrame') return p.frame;
  return null;
}

/** Register extra resolvers (sheet metal, frames, duct). */
export function registerResolvers(map) { Object.assign(RESOLVERS, map); }

export function resolveFeature(ctx, f) {
  const r = RESOLVERS[f.type];
  if (!r) throw new ResolveError(`No resolver for ${f.type}`);
  const out = r(ctx, f);
  out.suppressed = !!f.suppressed;
  // the component the feature belongs to (its bodies go there; its sketch / construction move with it), and the name
  // of the component a "New Component" operation makes
  out.comp = f.comp || null;
  if (f.newCompName) out.newCompName = f.newCompName;
  return out;
}

// --- 0.113.0 c113f ---
/** The resolver of a feature type as it stands (a toolset that adds to a type hands the rest on to it: f113resolve.js). */
export const resolverOf = (type) => RESOLVERS[type];
