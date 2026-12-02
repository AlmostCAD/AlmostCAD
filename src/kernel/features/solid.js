// Core solid-modeling feature builders (worker side). Inputs are fully resolved numbers + refs.
import { roundCutHoles } from './roundcuts.js'; // --- 0.115.0 m115 ---
import { R, V, P, regionToFace, loopToWire, vec, bboxOf, bboxUnion, bboxDiag, volumeOf, translated, rotated, mirrored, explodeSolids, frameFromNormal, ORIGIN_FRAMES, offsetFrame, transformShape, cleanedCopy, withReason, arcSweepDir, isValidShape, fixedSolid } from '../occ.js';
import { prismNamed, revolNamed, nameAll, recordFromFaces, recordImages, journalFid } from '../history.js';
import { applyOp, putBodies, candidateTargets, pointInside } from './common.js';
import { IDENTITY, mulMat, translation, rotation, chainXform, chainPose, isIdentity } from '../xform.js';
import { compBodies, copyComps, moveCompContents, removeComps, compOrigin, ridingComps } from './comps.js';
import { linkRemovals, ghostComps, orphanGhosts } from './links.js';
import { readStep } from '../step.js';
import { moveFacesOf } from './moveface.js';
import { filletBodies, variableLaw } from './fillet.js';

const DEG = Math.PI / 180;

/** Overall model bounding-box diagonal (for "through all"). */
function modelSize(ctx) {
  let bb = null;
  for (const rec of ctx.prev.bodies.values()) { try { bb = bboxUnion(bb, bboxOf(rec.shape)); } catch { /* skip */ } }
  return bb ? bboxDiag(bb) : 100;
}

/**
 * (0.103.0) The sketch curve each edge of a profile's face was made from (its `src`, in the face's edge order): the side
 * a prism or revolution sweeps from that edge is named for it ("side of line 3"), so it is the same side after an edit.
 */
export function edgeSources(face, region, frame) {
  const mids = [], rounds = [];
  for (const g of [...(region.outer || []), ...(region.holes || []).flat()]) {
    const src = g.src ?? null;
    if (g.type === 'line') mids.push({ src, p: P(frame, [(g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2]) });
    else if (g.type === 'arc') {
      const am = g.a0 + arcSweepDir(g) / 2;
      mids.push({ src, p: P(frame, [g.c[0] + g.r * Math.cos(am), g.c[1] + g.r * Math.sin(am)]) });
      rounds.push({ src, c: P(frame, g.c), r: g.r });
    } else if (g.type === 'polyline') {
      for (let i = 0; i + 1 < g.pts.length; i++) mids.push({ src, p: P(frame, [(g.pts[i][0] + g.pts[i + 1][0]) / 2, (g.pts[i][1] + g.pts[i + 1][1]) / 2]) });
    }
  }
  const out = [];
  for (const e of face.edges) {
    let best = null;
    try {
      const q = e.pointAt(0.5);
      const at = [q.x, q.y, q.z];
      q.delete?.();
      let bd = Infinity;
      for (const m of mids) { const d = V.dist(m.p, at); if (d < bd) { bd = d; best = m.src; } }
      // a circle drawn as two arcs is one round edge (its middle is a quarter turn from either arc's): the arc whose
      // circle it lies on
      if (bd > 1e-6 && e.geomType === 'CIRCLE') {
        const tol = 1e-6 * Math.max(1, V.len(at));
        const on = rounds.find((c) => Math.abs(V.dist(c.c, at) - c.r) <= tol && Math.abs(V.dot(V.sub(at, c.c), frame.n)) <= tol);
        if (on) best = on.src;
      }
    } catch { best = null; }
    out.push(best);
    e.delete?.();
  }
  return out;
}

/** (0.103.0) The names a prism / revolution of a profile gives its faces: sides by sketch curve, its two ends. */
function sweepNames(fid, srcs, suffix = '') {
  return { side: (k) => (srcs?.[k] ? (srcs[k].startsWith('(') ? `${fid}.s${srcs[k]}` : `${fid}.s.${srcs[k]}`) : null), start: `${fid}.start${suffix}`, end: `${fid}.end${suffix}` };
}

/** Faces to extrude/revolve: from sketch regions (frame + region) or from body face refs. */
function profileFaces(ctx, f) {
  const out = []; // {face, n (extrude normal), frame, names}
  const fid = journalFid() ? f.id : null;
  for (const p of f.profiles || []) {
    const face = regionToFace(p.region, p.frame);
    out.push({ face, n: p.frame.n, frame: p.frame, region: p.region, srcs: fid ? edgeSources(face, p.region, p.frame) : null });
  }
  for (const ref of f.faces || []) {
    const r = ctx.ref.face(ref);
    if (r.face.geomType !== 'PLANE') throw new Error('Selected face is not planar');
    const nn = r.face.normalAt();
    const n = [nn.x, nn.y, nn.z];
    nn.delete?.();
    const c = r.face.center;
    const frame = frameFromNormal([c.x, c.y, c.z], n);
    c.delete?.();
    // the walls of a body face's prism are named for the edges they rise from ("<step>.s(<face a>|<face b>)")
    const en = fid ? ctx.ref.faceEdgeNames(r) : null;
    out.push({ face: r.face.clone(), n, frame, srcs: en ? en.map((x) => (x ? `(${x})` : null)) : null });
  }
  if (!out.length) throw new Error('Select a profile or a planar face');
  return out;
}

/** Signed distance along n from frame origin to a target (face/plane/point) for "To object" extents. */
function distanceToObject(ctx, frame, n, target) {
  if (!target) throw new Error('Select the object to extrude to');
  // planes (origin, construction, planar faces): where the extrude direction from the profile plane meets them
  const viaPlane = (P) => {
    const dn = V.dot(n, P.n);
    if (Math.abs(dn) < 1e-9) throw new Error('The "To" plane is parallel to the extrude direction');
    return V.dot(V.sub(P.o, frame.o), P.n) / dn;
  };
  if (target.kind === 'origin' || target.kind === 'cplane' || target.kind === 'frame' || (target.kind === 'plane' && target.ref)) {
    return viaPlane(ctx.ref.plane(target.kind === 'plane' ? target.ref : target));
  }
  if (target.kind === 'face') {
    let P = null;
    try { P = ctx.ref.plane({ kind: 'face', ref: target }); } catch { P = null; }
    if (P) return viaPlane(P);
  }
  let pt = null;
  if (target.kind === 'face' || target.kind === 'edge' || target.kind === 'vertex') {
    const r = target.kind === 'face' ? ctx.ref.face(target) : target.kind === 'edge' ? ctx.ref.edge(target) : ctx.ref.vertex(target);
    if (target.kind === 'face') {
      const c = r.face.center; pt = [c.x, c.y, c.z]; c.delete?.();
    } else if (target.kind === 'edge') {
      const m = r.edge.pointAt(0.5); pt = [m.x, m.y, m.z]; m.delete?.();
    } else pt = r.point;
  } else if (target.kind === 'plane') {
    pt = ctx.ref.plane(target).o;
  } else if (target.kind === 'point') pt = target.p;
  if (!pt) throw new Error('Could not resolve the "To" object');
  return V.dot(V.sub(pt, frame.o), n);
}

function prism(face, v, names = null) {
  return names ? prismNamed(face, v, names) : R.basicFaceExtrusion(face, vec(v));
}

/**
 * replicad's draft (BRepOffsetAPI_DraftAngle with the same arguments), made here so the step's journal hears which side
 * each drafted side is (a tapered extrude's sides keep their names).
 */
function draftNamed(solid, finder, angleDeg, neutralPlane) {
  const faces = finder(new R.FaceFinder(), solid).find(solid);
  const oc = R.getOC();
  const inputPlane = R.makePlane(neutralPlane);
  const plane = R.makePln(inputPlane.origin, inputPlane.zDir);
  const direction = R.asDir(inputPlane.zDir);
  const builder = new oc.BRepOffsetAPI_DraftAngle(solid.wrapped);
  try {
    for (const face of faces) builder.Add(face.wrapped, direction, angleDeg * R.DEG2RAD, plane, false);
    builder.Build();
    const raw = builder.ModifiedShape(solid.wrapped);
    recordImages(builder, solid.wrapped, raw);
    const out = R.cast(raw);
    if (!R.isShape3D(out)) throw new Error('Could not draft as a 3d shape');
    return out;
  } finally {
    builder.delete(); plane.delete(); direction.delete(); inputPlane.delete();
  }
}

/** Extrude one face over [d0, d1] along n with optional taper (degrees, + = outward/growing). */
/** (0.86.0) A region that is one full circle with no holes: its centre and radius, else null. */
function roundRegion(region) {
  const segs = region?.outer || [];
  if (!segs.length || (region.holes || []).length) return null;
  const c = segs[0].c, r = segs[0].r;
  if (!Array.isArray(c) || !(r > 0)) return null;
  const ok = segs.every((g) => (g.type === 'arc' || g.type === 'circle') && Array.isArray(g.c) && Math.abs(g.c[0] - c[0]) < 1e-9 && Math.abs(g.c[1] - c[1]) < 1e-9 && Math.abs(g.r - r) < 1e-9);
  if (!ok) return null;
  // the arcs go all the way round (a full circle is drawn as arcs that add up to 2 pi)
  const turn = segs.reduce((t, g) => t + (g.type === 'circle' ? Math.PI * 2 : Math.abs((g.a1 ?? 0) - (g.a0 ?? 0))), 0);
  return Math.abs(turn - Math.PI * 2) < 1e-6 ? { c, r } : null;
}

/**
 * (0.86.0) A round profile extruded with a taper: the geometry engine's draft does not take a round side, so it is
 * lofted as a cone frustum from its circle at the start to the wider (or narrower) circle at the far end.
 */
function taperedRound({ c, r }, frame, n, start, end, taperDeg) {
  const L = Math.abs(end - start);
  const r2 = r + L * Math.tan(taperDeg * Math.PI / 180);
  if (!(r2 > 1e-6)) throw new Error(`Taper failed: a ${Math.abs(taperDeg)} degree taper closes the ${Math.round(2 * r * 1e4) / 1e4} in round before the end of the extrusion (at ${Math.abs(taperDeg)} degrees it can be at most ${Math.round((r / Math.tan(Math.abs(taperDeg) * Math.PI / 180)) * 1000) / 1000} in long)`);
  const circle = (rad) => [{ type: 'arc', c, r: rad, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r: rad, a0: Math.PI, a1: Math.PI * 2, ccw: true }];
  const at = (d) => ({ ...frame, o: V.add(frame.o, V.mul(n, d)), n });
  return R.loft([loopToWire(circle(r), at(start)), loopToWire(circle(r2), at(end))], { ruled: true });
}

function extrudeFace(face, n, d0, d1, taperDeg = 0, frame = null, region = null, names = null) {
  if (Math.abs(d1 - d0) < 1e-9) throw new Error('Extrude distance is zero');
  const lo = Math.min(d0, d1), hi = Math.max(d0, d1);
  let f0 = face.clone();
  if (Math.abs(lo) > 0) f0 = f0.translate(n[0] * lo, n[1] * lo, n[2] * lo);
  // (0.103.0) the cap at d0 is the start, the one at d1 the end, whichever way the extrusion runs
  const nm = names ? { side: names.side, first: d0 <= d1 ? names.start : names.end, last: d0 <= d1 ? names.end : names.start } : null;
  let solid = prism(f0, V.mul(n, hi - lo), nm);
  if (Math.abs(taperDeg) > 1e-9 && frame) {
    // Draft every side face about the start plane. A positive taper angle tapers the
    // extrusion outward, a negative angle inward.
    const startPlane = new R.Plane(V.add(frame.o, V.mul(n, d0 < d1 ? lo : hi)), frame.x, n);
    const sides = (ff) => ff.when(({ element: fc }) => {
      try {
        if (fc.geomType !== 'PLANE') return true;
        const nn = fc.normalAt();
        const d = Math.abs(nn.x * n[0] + nn.y * n[1] + nn.z * n[2]);
        nn.delete?.();
        return d < 0.999;
      } catch { return true; }
    });
    const sign = d1 >= d0 ? 1 : -1;
    try {
      solid = draftNamed(solid, sides, -taperDeg * sign, startPlane);
    } catch (e) {
      const round = roundRegion(region);
      if (!round) throw new Error(`${withReason('Taper failed', e)}: a tapered round side in a profile with other shapes; use a polygon with many sides, a revolve or a loft`);
      solid.delete?.();
      const s0 = d0 < d1 ? lo : hi, s1 = d0 < d1 ? hi : lo;
      solid = taperedRound(round, frame, n, s0, s1, taperDeg);
    }
  }
  return solid;
}

// ------------------------------------------------------------------ extrude
export function extrude(ctx) {
  const f = ctx.f;
  const items = profileFaces(ctx, f);
  const big = modelSize(ctx) * 2 + 100;
  const tools = [];
  const spans = []; // --- 0.115.0 m115 --- round cuts' holes (roundcuts.js)
  for (const it of items) {
    const n = V.norm(it.n);
    const off = f.startOffset || 0;
    const side = (ext, dist) => {
      if (ext === 'all') return big;
      if (ext === 'to') return null;
      return dist;
    };
    let a0 = off, a1;
    const names = (sfx) => (it.srcs ? sweepNames(f.id, it.srcs, sfx) : null);
    if (f.mode === 'symmetric') {
      const half = f.symmetricWhole ? Math.abs(f.d1) / 2 : Math.abs(f.d1);
      const d = f.ext1 === 'all' ? big : half;
      tools.push(extrudeFace(it.face, n, off - d, off + d, f.taper1 || 0, it.frame, it.region, names('')));
      spans.push({ region: it.region, frame: it.frame, n, a0: off - d, a1: off + d, all: f.ext1 === 'all' }); // 0.115.0 m115
      continue;
    }
    if (f.ext1 === 'to') a1 = distanceToObject(ctx, it.frame, n, f.to1) + (f.toOffset1 || 0);
    else a1 = off + (f.ext1 === 'all' ? (f.flip ? -big : big) : side(f.ext1, f.d1));
    tools.push(extrudeFace(it.face, n, a0, a1, f.taper1 || 0, it.frame, it.region, names('')));
    let b1 = null;
    if (f.mode === 'two') {
      if (f.ext2 === 'to') b1 = distanceToObject(ctx, it.frame, n, f.to2);
      else b1 = off - (f.ext2 === 'all' ? big : Math.abs(f.d2));
      tools.push(extrudeFace(it.face, n, off, b1, f.taper2 || 0, it.frame, it.region, names('2')));
    }
    // --- 0.115.0 m115 --- the span a round cut runs (two sides: from the far end of the second to the end of the first)
    spans.push(b1 === null ? { region: it.region, frame: it.frame, n, a0, a1, all: f.ext1 === 'all' }
      : { region: it.region, frame: it.frame, n, a0: b1, a1, all: f.ext1 === 'all' || f.ext2 === 'all' });
  }
  let tool = tools[0];
  for (const t of tools.slice(1)) tool = tool.fuse(t);
  if (volumeOf(tool) < 1e-12) throw new Error('Extrusion produced no volume');
  // --- 0.115.0 m115 --- a whole circle cut into the part is a hole the drawing's notes and Hole Table offer; (0.118.0
  // c118d) measured against the material before the cut takes it out: where the hole starts, how deep, THRU or not
  const holes = f.op === 'cut' ? roundCutHoles(spans, cutMeasure(ctx, tool, f.targets)) : [];
  applyOp(ctx, tool, f.op || 'new', f.targets, f.id, 'solid');
  if (holes.length) ctx.result.holes = holes;
}

/**
 * (0.118.0 c118d) What a round cut runs through (roundcuts.js `measure`): the material of the bodies the cut may reach,
 * along the hole's axis inside its circle. { entry, exit } = where the cut meets material first and leaves it last
 * (t along n), through = nothing left past the exit inside the hole's circle; null = the cut takes nothing out there.
 */
function cutMeasure(ctx, tool, targets) {
  let cands;
  try { cands = candidateTargets(ctx, tool, targets); } catch { return null; }
  if (!cands.length) return null;
  return ({ c, n, r, a0, a1, frame, c2 }) => {
    const lo = Math.min(a0, a1), hi = Math.max(a0, a1);
    const cyl = R.makeCylinder(r, hi - lo, V.add(c, V.mul(n, lo)), n);
    let tmin = Infinity, tmax = -Infinity, hit = false;
    try {
      const cb = bboxOf(cyl);
      for (const rec of cands) {
        try { const b = bboxOf(rec.shape); if ([0, 1, 2].some((i) => b.max[i] < cb.min[i] - 1e-6 || b.min[i] > cb.max[i] + 1e-6)) continue; } catch { continue; }
        let inter = null;
        try {
          inter = rec.shape.intersect(cyl);
          if (!(volumeOf(inter) > 1e-12)) continue;
          hit = true;
          for (const e of inter.edges) {
            for (const t of [0, 0.5, 1]) { const q = e.pointAt(t); const a = V.dot(V.sub([q.x, q.y, q.z], c), n); q.delete?.(); if (a < tmin) tmin = a; if (a > tmax) tmax = a; }
            e.delete?.();
          }
        } catch { /* this body: not measured */ } finally { try { inter?.delete?.(); } catch { /* gone */ } }
      }
    } finally { cyl.delete?.(); }
    if (!hit) return null;
    const sgn = a1 >= a0 ? 1 : -1;
    const entry = sgn > 0 ? tmin : tmax, exit = sgn > 0 ? tmax : tmin;
    // material just past the end inside the hole's circle (its middle and half way out, four ways): a blind hole
    const past = exit + sgn * 2e-3;
    const probes = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].map(([x, y]) => V.add(P(frame, [c2[0] + x * r, c2[1] + y * r]), V.mul(n, past)));
    const blind = cands.some((rec) => probes.some((q) => { try { return pointInside(rec.shape, q); } catch { return false; } }));
    return { entry, exit, through: !blind };
  };
}

// ------------------------------------------------------------------ revolve
export function revolve(ctx) {
  const f = ctx.f;
  const items = profileFaces(ctx, f);
  if (!f.axis) throw new Error('Select an axis');
  const ax = ctx.ref.axisOf(f.axis);
  const o = ax.o, d = V.norm(ax.d);
  const tools = [];
  for (const it of items) {
    let face = it.face;
    let ang = f.angle1 ?? 360;
    if (f.mode === 'full') ang = 360;
    if (f.mode === 'symmetric') {
      const total = f.symmetricWhole ? ang : ang * 2;
      face = rotated(face, -total / 2, o, d);
      ang = total;
    }
    if (f.flip && f.mode !== 'symmetric' && f.mode !== 'full') ang = -ang;
    // (0.103.0) its sides named by sketch curve, its start and end
    let sol = revolNamed(face, o, d, ang, it.srcs ? sweepNames(f.id, it.srcs) : null);
    if (f.mode === 'two') sol = sol.fuse(revolNamed(it.face, o, d, -(f.angle2 ?? 90), it.srcs ? sweepNames(f.id, it.srcs, '2') : null));
    tools.push(sol);
  }
  let tool = tools[0];
  for (const t of tools.slice(1)) tool = tool.fuse(t);
  if (volumeOf(tool) < 1e-12) throw new Error('Revolve produced no volume (profile crosses the axis?)');
  applyOp(ctx, tool, f.op || 'new', f.targets, f.id, 'solid');
}

// ------------------------------------------------------------------ sweep
/** The two end points of a path piece (a sketch line or arc, or a model edge). */
function segEnds(s) {
  if (s.type === 'line') return [s.a, s.b];
  if (s.type === 'arc') return [s.s, s.e];
  const a = s.edge.startPoint, b = s.edge.endPoint;
  const out = [[a.x, a.y, a.z], [b.x, b.y, b.z]];
  a.delete?.(); b.delete?.();
  return out;
}

/**
 * (0.86.0) The path's pieces end to end, whatever order they were picked in (all of a sketch's curves come in the
 * order they were drawn): a wire built from them as given stopped at the first gap and the sweep came out short, with
 * no error. A path that is not one chain (a gap, a branch) says so.
 */
export function chainPath(path) {
  const segs = path.filter((s) => !(s.type === 'line' && V.dist(s.a, s.b) <= 1e-9)).map((s) => ({ s, e: segEnds(s) }));
  if (segs.length < 2) return path;
  const tol = 1e-6;
  const same = (p, q) => V.dist(p, q) < tol;
  const touching = (p) => segs.filter((x) => same(x.e[0], p) || same(x.e[1], p)).length;
  // an open chain starts at an end only one piece touches; a closed one anywhere
  let first = segs.findIndex((x) => touching(x.e[0]) === 1 || touching(x.e[1]) === 1);
  if (first < 0) first = 0;
  const left = segs.slice();
  const [start] = left.splice(first, 1);
  const out = [start.s];
  let tip = touching(start.e[0]) === 1 ? start.e[1] : start.e[0];
  while (left.length) {
    const k = left.findIndex((x) => same(x.e[0], tip) || same(x.e[1], tip));
    if (k < 0) throw new Error(`The path is not one connected chain: ${left.length} of its ${segs.length} pieces do not join on (pick curves that meet end to end)`);
    const [x] = left.splice(k, 1);
    out.push(x.s);
    tip = same(x.e[0], tip) ? x.e[1] : x.e[0];
  }
  return out;
}

function pathWire(path) {
  const edges = [];
  for (const s of chainPath(path)) {
    if (s.type === 'line') { if (V.dist(s.a, s.b) > 1e-9) edges.push(R.makeLine(s.a, s.b)); }
    else if (s.type === 'arc') edges.push(R.makeThreePointArc(s.s, s.m, s.e));
    else if (s.type === 'edge') edges.push(s.edge.clone());
  }
  if (!edges.length) throw new Error('Select a path');
  return R.assembleWire(edges);
}
export function sweep(ctx) {
  const f = ctx.f;
  const segs = [...(f.path || [])];
  for (const ref of f.pathEdges || []) segs.push({ type: 'edge', edge: ctx.ref.edge(ref).edge });
  const spine = pathWire(segs);
  const tools = [];
  for (const p of f.profiles || []) {
    const outer = loopToWire(p.region.outer, p.frame);
    let sol = R.genericSweep(outer, spine.clone(), { frenet: f.orientation !== 'parallel', transitionMode: 'right' }, false);
    for (const h of p.region.holes || []) {
      const hw = loopToWire(h, p.frame);
      const hs = R.genericSweep(hw, spine.clone(), { frenet: f.orientation !== 'parallel', transitionMode: 'right' }, false);
      sol = sol.cut(hs);
    }
    tools.push(sol);
  }
  if (!tools.length) throw new Error('Select a profile');
  let tool = tools[0];
  for (const t of tools.slice(1)) tool = tool.fuse(t);
  applyOp(ctx, tool, f.op || 'new', f.targets, f.id, 'solid');
}

// ------------------------------------------------------------------ loft
export function loft(ctx) {
  const f = ctx.f;
  const wires = [];
  for (const sec of f.sections || []) {
    if (sec.region) wires.push(loopToWire(sec.region.outer, sec.frame));
    else if (sec.face) {
      const r = ctx.ref.face(sec.face);
      wires.push(r.face.clone().outerWire());
    }
  }
  if (wires.length < 2) throw new Error('Select at least two profiles');
  const tool = R.loft(wires, { ruled: !!f.ruled });
  applyOp(ctx, tool, f.op || 'new', f.targets, f.id, 'solid');
}

// ------------------------------------------------------------------ fillet / chamfer (features/fillet.js)
/**
 * The picked edges by body: bodyId -> [{ edge, i }] (i = the edge's index in the body, each edge once). drop: an edge
 * that is gone is left out (the resolver writes it in ctx.lost) and the rest go on (0.103.0).
 */
export function edgesByBody(ctx, refs, { drop = false } = {}) {
  const by = new Map();
  for (const ref of refs || []) {
    const r = drop && ctx.ref.tryEdge ? ctx.ref.tryEdge(ref) : ctx.ref.edge(ref);
    if (!r) continue;
    if (!by.has(r.bodyId)) by.set(r.bodyId, []);
    const list = by.get(r.bodyId);
    if (!list.some((x) => x.i === r.index)) list.push({ edge: r.edge, i: r.index });
  }
  return by;
}
/** The fillet's radius type and its numbers, as the feature gives them (a fillet saved before there was a Radius Type is Constant). */
export function filletSpec(f) {
  const kind = f.radiusType === 'chord' || f.radiusType === 'variable' ? f.radiusType : 'constant';
  if (kind === 'chord') {
    if (!(f.c > 0)) throw new Error('Chord Length must be greater than zero');
    return { op: 'fillet', kind, c: f.c };
  }
  if (kind === 'variable') {
    const spec = { op: 'fillet', kind, r: f.r, r2: f.r2, points: (f.points || []).map((p) => ({ t: p.t, r: p.r })) };
    variableLaw(spec); // the numbers checked before any edge is looked up
    return spec;
  }
  if (!(f.r > 0)) throw new Error('Radius must be greater than zero');
  return { op: 'fillet', kind, r: f.r };
}
/**
 * (0.103.0) Every pick of a step that takes many (a fillet's edges, a flange's) is gone: the step cannot do anything, and
 * says which were lost (red).
 */
export function allGone(ctx, what) {
  const n = ctx.lost.length;
  return Object.assign(new Error(n === 1 ? `The ${what} is gone` : `All ${n} ${what}s are gone`), { lostAll: ctx.lost.map((x) => ({ ...x })) });
}
export function fillet(ctx) {
  const spec = filletSpec(ctx.f);
  ctx.picks = { of: (ctx.f.edges || []).length, kind: 'edge', verb: 'filleted' };
  const by = edgesByBody(ctx, ctx.f.edges, { drop: true });
  if (!by.size) { if (ctx.lost.length) throw allGone(ctx, 'edge'); throw new Error('Select edges to fillet'); }
  filletBodies(ctx, by, spec);
}
export function chamfer(ctx) {
  const f = ctx.f;
  if (!(f.d > 0)) throw new Error('Distance must be greater than zero');
  ctx.picks = { of: (f.edges || []).length, kind: 'edge', verb: 'chamfered' };
  const by = edgesByBody(ctx, f.edges, { drop: true });
  if (!by.size) { if (ctx.lost.length) throw allGone(ctx, 'edge'); throw new Error('Select edges to chamfer'); }
  filletBodies(ctx, by, { op: 'chamfer', d: f.d });
}

// ------------------------------------------------------------------ shell
export function shell(ctx) {
  const f = ctx.f;
  if (!(f.t > 0)) throw new Error('Thickness must be greater than zero');
  const by = new Map();
  for (const ref of f.faces || []) {
    const r = ctx.ref.face(ref);
    if (!by.has(r.bodyId)) by.set(r.bodyId, new Set());
    by.get(r.bodyId).add(r.face.hashCode);
  }
  for (const bid of f.bodies || []) if (!by.has(bid)) by.set(bid, new Set());
  if (!by.size) throw new Error('Select faces to remove or a body');
  const thick = f.direction === 'outside' ? -f.t : f.t;
  for (const [bid, hashes] of by) {
    const rec = ctx.state.body(bid);
    if (!rec) continue;
    let out;
    try {
      if (hashes.size) out = shellNamed(rec.shape, hashes, thick);
      else {
        // hollow body (no open face): cut an offset copy
        const inner = R.makeOffset(rec.shape, -thick);
        out = rec.shape.cut(inner);
      }
    } catch (e) { throw new Error(withReason('Shell failed', e)); }
    // (0.113.0 round 1) walls the kernel's check finds loosely joined (the shell of a filleted box): put right by its
    // own solid fixer; walls it cannot put right are refused, never kept as a body a later step trips over
    if (!isValidShape(out)) {
      const fx = fixedSolid(out);
      if (!fx) throw new Error(`Shell made ${+f.t.toFixed(4)} in walls the geometry engine cannot close up cleanly on this body: try another wall thickness, or shell before rounding its edges`);
      out = fx;
    }
    // (0.86.0) the geometry engine can hand the body back as it was (walls it could not offset, e.g. a loft's curved
    // sides): that was an "ok" shell that did nothing
    const v0 = volumeOf(rec.shape), v1 = volumeOf(out);
    if (Number.isFinite(v0) && Number.isFinite(v1) && Math.abs(v1 - v0) <= Math.max(1e-9, Math.abs(v0) * 1e-9)) {
      throw new Error(`Shell left ${by.size > 1 ? 'a body' : 'the body'} as it was: the geometry engine could not make ${+f.t.toFixed(4)} in walls on it. Try another wall thickness or other faces to remove`);
    }
    ctx.state.setBody(bid, { ...rec, shape: out });
    ctx.result.modified.push(bid);
  }
}

/**
 * replicad's shell (BRepOffsetAPI_MakeThickSolid by join, the same arguments: the faces to take off in the body's face
 * order, the thickness, 1e-3, skin, arc joins) made here so the step's journal hears it: an inside face is named for the
 * outside face it was offset from ("<step>.in(<face>)"); the rim where a face was taken off keeps that face's name.
 */
function shellNamed(shape, hashes, thickness, tolerance = 0.001) {
  const oc = R.getOC();
  const all = shape.faces;
  const take = all.filter((f) => hashes.has(f.hashCode));
  const list = new oc.NCollection_List_TopoDS_Shape();
  const builder = new oc.BRepOffsetAPI_MakeThickSolid();
  try {
    for (const face of take) list.Append(face.wrapped);
    builder.MakeThickSolidByJoin(shape.wrapped, list, -thickness, tolerance, oc.BRepOffset_Mode.BRepOffset_Skin, false, false, oc.GeomAbs_JoinType.GeomAbs_Arc, false);
    const raw = builder.Shape();
    recordFromFaces(builder, shape.wrapped, raw, 'in');
    const out = R.cast(raw);
    if (!R.isShape3D(out)) throw new Error('Could not shell as a 3d shape');
    return out;
  } finally {
    builder.delete(); list.delete();
    for (const f of all) f.delete?.();
  }
}

// ------------------------------------------------------------------ combine
export function combine(ctx) {
  const f = ctx.f;
  const target = ctx.state.body(f.target);
  if (!target) throw new Error('Select a target body');
  const tools = (f.tools || []).map((id) => ctx.state.body(id)).filter(Boolean);
  if (!tools.length) throw new Error('Select tool bodies');
  let acc = target.shape;
  for (const t of tools) {
    if (f.op === 'cut') acc = acc.cut(t.shape);
    else if (f.op === 'intersect') acc = acc.intersect(t.shape);
    else acc = acc.fuse(t.shape);
  }
  if (f.op === 'join') {
    try { acc = acc.simplify(); } catch { /* keep */ }
    const clean = cleanedCopy(acc);
    if (clean) { acc.delete?.(); acc = clean; }
  }
  if (!f.keepTools) {
    const gone = new Set(tools.map((t) => t.id));
    for (const t of tools) { ctx.state.removeBody(t.id); ctx.result.removed.push(t.id); }
    // parts anchored to a tool that is used up now ride on the body it went into
    for (const [id, rec] of ctx.state.bodies) if (rec.anchor && gone.has(rec.anchor)) ctx.state.setBody(id, { ...rec, anchor: target.id });
  }
  const pieces = explodeSolids(acc);
  ctx.state.removeBody(target.id);
  if (f.newBody) {
    for (const bid of putBodies(ctx, f.id, acc, target.kind, target.meta)) ctx.state.setBody(bid, { ...ctx.state.body(bid), comp: target.comp ?? null });
    ctx.state.setBody(target.id, target);
    ctx.result.created.push(f.id);
    return;
  }
  pieces.forEach((p, k) => {
    const bid = k === 0 ? target.id : `${target.id}~${ctx.f.id.slice(-4)}${k}`;
    ctx.state.setBody(bid, { ...target, shape: p });
    ctx.result.modified.push(bid);
  });
}

// ------------------------------------------------------------------ anchors
/**
 * A body's `anchor` (record field) is the id of the body it rides on: when that body moves (Move/Copy, a Machine
 * Axis) the anchored one moves with it, and so do the bodies anchored to it in turn. Moving an anchored body on its
 * own moves just that body; it stays anchored. Insert Part anchors a fastener stack to the part it goes into; the
 * Anchor feature anchors any parts (or releases them).
 */
export function withAnchored(state, ids) {
  const out = [];
  const seen = new Set();
  for (const id of ids) if (!seen.has(id) && state.body(id)) { seen.add(id); out.push(id); }
  let grew = true;
  while (grew) {
    grew = false;
    for (const [id, rec] of state.bodies) {
      if (!seen.has(id) && rec.anchor && seen.has(rec.anchor)) { seen.add(id); out.push(id); grew = true; }
    }
  }
  return out;
}

export function anchor(ctx) {
  const f = ctx.f;
  const ids = (f.parts || []).filter((id) => ctx.state.body(id));
  if (!(f.parts || []).length) throw new Error(f.release ? 'Select bodies to release' : 'Select bodies to anchor');
  if (!ids.length) { ctx.warnings.push('The bodies this anchor takes no longer exist'); return; }
  if (f.release) {
    for (const id of ids) {
      const rec = ctx.state.body(id);
      if (!rec.anchor) continue;
      const { anchor: _gone, ...rest } = rec;
      ctx.state.setBody(id, rest);
      ctx.result.modified.push(id);
    }
    return;
  }
  const base = f.to;
  if (!base) throw new Error('Select the body they ride on');
  if (!ctx.state.body(base)) throw new Error('The body they ride on no longer exists');
  for (const id of ids) {
    if (id === base) throw new Error('A body cannot ride on itself: pick a different body to anchor to');
    // no loops: the body they ride on must not already ride on one of them
    for (let p = ctx.state.body(base)?.anchor, n = 0; p && n < 10000; p = ctx.state.body(p)?.anchor, n++) {
      if (p === id) throw new Error('That body already rides on one of these: release it first');
    }
    ctx.state.setBody(id, { ...ctx.state.body(id), anchor: base });
    ctx.result.modified.push(id);
  }
}

// ------------------------------------------------------------------ move / copy
/** A Point to Point / Point to Position point in world coordinates (exact: read from the edge it was picked on). */
function movePoint(ctx, p, what) {
  if (!p) throw new Error(`Select the ${what}`);
  if (p.kind === 'xyz') return p.p.slice(0, 3);
  if (p.kind === 'corigin') {
    if (!ctx.state.comps.has(p.comp)) throw new Error(`The ${what} (a component's origin) is missing`);
    return compOrigin(ctx.state, p.comp, 'point');
  }
  if (p.kind === 'cpoint') {
    const q = ctx.state.points.get(p.id);
    if (!q) throw new Error(`The ${what} (a construction point) is missing`);
    return q;
  }
  if (p.kind === 'vertex' || p.kind === 'center') {
    let s;
    try { s = ctx.ref.edgeInfo(p.ref || p).sig; } catch { throw new Error(`The ${what} was lost (its part changed)`); }
    if (p.kind === 'center') {
      if (!s.cc) throw new Error(`The ${what} is no longer the center of a round edge`);
      return s.cc.slice(0, 3);
    }
    return (p.at === 'e' ? s.e : s.s).slice(0, 3);
  }
  throw new Error(`The ${what} cannot be read`);
}

/**
 * Move/Copy: one rigid move of the picked bodies — and of everything anchored to them — or of copies of them.
 * Move types (doc `moveType`, resolved to the fields here): Free Move -> `m` (built from the pivot and the six fields);
 * Translate -> `translate`; Rotate -> `rotate {axis, angle}`; Point to Point -> `from` + `to`; Point to Position ->
 * `from` + `target`. Moves saved before 0.8 carry `rotate` and / or `translate` (turned first, then moved).
 */
/** The move a Move feature holds, as a 4x4 (xform.js): its matrix, or its turn then its shift. */
function moveMatrixOf(ctx, f) {
  let m = IDENTITY, t = [0, 0, 0];
  if (f.m) return f.m.slice();
  if (f.rotate && Math.abs(f.rotate.angle) > 1e-12) {
    const ax = ctx.ref.axisOf(f.rotate.axis);
    m = rotation(ax.o, ax.d, f.rotate.angle);
  }
  if (f.from && f.to) t = V.sub(movePoint(ctx, f.to, 'target point'), movePoint(ctx, f.from, 'origin point'));
  else if (f.from && f.target) t = V.sub(f.target, movePoint(ctx, f.from, 'origin point'));
  else if (f.along) {
    // Pick Direction: one distance along an edge or axis
    const ax = ctx.ref.axisOf(f.along.axis);
    t = V.mul(V.norm(ax.d), Number(f.along.d) || 0);
  } else if (f.translate) {
    t = f.translate.slice(0, 3);
    // Component XYZ: the distances along the component's own axes, as it is turned at this step
    if (f.translateIn && ctx.state.comps.has(f.translateIn)) {
      const A = ['X', 'Y', 'Z'].map((n) => compOrigin(ctx.state, f.translateIn, 'axis', n).d);
      t = V.add(V.add(V.mul(A[0], t[0]), V.mul(A[1], t[1])), V.mul(A[2], t[2]));
    }
  }
  if (V.len(t) > 0) m = mulMat(translation(t), m);
  return m;
}

/**
 * Move Object = Faces (#86): the picked faces of one body moved and the body closed up behind them (moveface.js: a
 * hole, pocket, slot or boss by any move; a flat face along its normal). The body keeps its place and its anchors.
 */
function moveFaces(ctx, f) {
  const refs = f.faces.map((r) => ctx.ref.face(r));
  const bodyId = refs[0].bodyId;
  if (refs.some((r) => r.bodyId !== bodyId)) throw new Error('Faces: pick faces of one body (move each body\'s faces in a Move of its own)');
  const rec = ctx.state.body(bodyId);
  if (!rec) { ctx.warnings.push('The body these faces were on no longer exists'); return; }
  const m = moveMatrixOf(ctx, f);
  if (isIdentity(m)) return;
  // (0.103.0) a single flat face pushed along its normal keeps its name; its walls are named for its edges
  const one = refs.length === 1 && journalFid() ? refs[0] : null;
  const en = one ? ctx.ref.faceEdgeNames(one) : null;
  const names = one ? { side: (k) => (en?.[k] ? `${f.id}.s(${en[k]})` : null), first: `${f.id}.start`, last: one.name || `${f.id}.end` } : null;
  const r = moveFacesOf(rec.shape, refs.map((x) => x.face), m, { warn: (w) => ctx.warnings.push(w), names });
  ctx.state.setBody(bodyId, { ...rec, shape: r.shape });
  ctx.result.modified.push(bodyId);
}

export function move(ctx) {
  const f = ctx.f;
  if (f.faces && f.faces.length) { moveFaces(ctx, f); return; }
  // Move Object: components (everything in them moves: bodies, sketches, construction, the components inside) or bodies
  const byComp = !!(f.comps && f.comps.length);
  const picked0 = byComp ? f.comps.filter((c) => ctx.state.comps.has(c)) : [];
  if (byComp && !picked0.length) { ctx.warnings.push('The components this move takes no longer exist'); return; }
  // (#87) the components a joint put on a moved one go with it (a copy is of what was picked alone)
  const comps = byComp && !f.copy ? ridingComps(ctx.state, picked0) : picked0;
  const picked = byComp ? compBodies(ctx.state, comps) : (f.bodies || []);
  if (!byComp && !picked.length) throw new Error('Select bodies to move');
  const ids = picked.filter((id) => ctx.state.body(id));
  if (!byComp && !ids.length) { ctx.warnings.push('The bodies this move takes no longer exist'); return; }
  const m = moveMatrixOf(ctx, f);
  // one transform with its builder freed at once (replicad's rotate / translate leave theirs to the garbage collector)
  const shapeOf = (rec) => (isIdentity(m) ? rec.shape.clone() : transformShape(rec.shape, m));
  // moving a component places the part (its shop drawing still shows it as made); moving a body is modelling
  const posed = (rec, s) => (byComp ? { pose: chainPose(rec, m, s) } : {});
  const moving = withAnchored(ctx.state, ids);
  const copyOf = new Map(f.copy ? moving.map((id) => [id, `${f.id}:${id}`]) : []);
  // copied components: a new component for each (its bodies go in it); moved ones take their contents along
  const compCopy = byComp && f.copy ? copyComps(ctx, comps, m) : null;
  for (const id of moving) {
    const rec = ctx.state.body(id);
    const s = shapeOf(rec);
    if (f.copy) {
      // a copied part rides on the copy of what it rode on (a plate copied with its bolts)
      const out = { ...rec, shape: s, xform: chainXform(rec, m, s), ...posed(rec, s) };
      delete out.gone; // a copy of a component kept only as its linked copies' history (#88: Paste New) shows
      if (rec.anchor && copyOf.has(rec.anchor)) out.anchor = copyOf.get(rec.anchor);
      if (compCopy && rec.comp && compCopy.has(rec.comp)) out.comp = compCopy.get(rec.comp);
      ctx.state.setBody(copyOf.get(id), out);
      ctx.result.created.push(copyOf.get(id));
    } else {
      ctx.state.setBody(id, { ...rec, shape: s, xform: chainXform(rec, m, s), ...posed(rec, s) });
      ctx.result.modified.push(id);
    }
  }
  if (byComp && !f.copy) ctx.result.frames = moveCompContents(ctx, comps, m);
}

// ------------------------------------------------------------------ machine axis (a jog axis of a machine model)
/**
 * Slides (linear) or turns (rotary, degrees) its bodies by the axis position, held inside the travel limits. Axes
 * later in the timeline whose bodies ride on this one's move with it (a Z ram on an X carriage on a gantry).
 */
export function maxis(ctx) {
  const f = ctx.f;
  const ids = f.bodies || [];
  if (!ids.length) throw new Error('Select the bodies this axis moves');
  const ax = ctx.ref.axisOf(f.axis);
  const dir = V.norm(ax.d);
  let pos = Number(f.pos) || 0;
  const lo = Number.isFinite(f.min) ? f.min : -Infinity;
  const hi = Number.isFinite(f.max) ? f.max : Infinity;
  if (lo > hi) throw new Error('The travel limits are reversed (minimum above maximum)');
  if (pos < lo - 1e-9 || pos > hi + 1e-9) {
    const held = Math.max(lo, Math.min(hi, pos));
    ctx.warnings.push(`${f.name || 'The axis'} is past its travel (${+pos.toFixed(4)} is outside ${+lo.toFixed(4)} to ${+hi.toFixed(4)}); it stops at ${+held.toFixed(4)}`);
    pos = held;
  }
  const rotary = f.kind === 'rotary';
  const m = rotary ? rotation(ax.o, dir, pos) : translation(V.mul(dir, pos));
  if (ids.some((id) => !ctx.state.body(id))) ctx.warnings.push('A body this axis moves no longer exists');
  // what is anchored to a moving body moves with it (bolts in a carriage plate); the move is a pose: the part's own
  // shop drawing shows it as made, wherever the axis has put it
  for (const id of withAnchored(ctx.state, ids)) {
    const rec = ctx.state.body(id);
    const s = Math.abs(pos) > 1e-12 ? transformShape(rec.shape, m) : rec.shape.clone();
    ctx.state.setBody(id, { ...rec, shape: s, xform: chainXform(rec, m, s), pose: chainPose(rec, m, s) });
    ctx.result.modified.push(id);
  }
}

// ------------------------------------------------------------------ mirror
export function mirror(ctx) {
  const f = ctx.f;
  if (!f.plane) throw new Error('Select a mirror plane');
  const pl = ctx.ref.plane(f.plane);
  const ids = f.bodies || [];
  if (!ids.length) throw new Error('Select bodies to mirror');
  ids.forEach((id) => {
    const rec = ctx.state.body(id);
    if (!rec) return;
    // (0.103.0) a copy joined to its body is told from it by its names ("<step>.m(<face>)"); a new body keeps the names
    const m = mirrored(rec.shape, pl.n, pl.o, f.join ? 'm' : null);
    if (f.join) {
      const fused = rec.shape.fuse(m);
      ctx.state.setBody(id, { ...rec, shape: fused });
      ctx.result.modified.push(id);
    } else {
      const nid = `${f.id}:${id}`;
      ctx.state.setBody(nid, { ...rec, shape: m });
      ctx.result.created.push(nid);
    }
  });
}

// ------------------------------------------------------------------ pattern
export function pattern(ctx) {
  const f = ctx.f;
  const ids = f.bodies || [];
  if (!ids.length) throw new Error('Select bodies to pattern');
  const xforms = [];
  if (f.kind === 'circ') {
    const n = Math.max(1, Math.round(f.n || 1));
    const total = f.full ? 360 : (f.angle || 360);
    const step = f.full || Math.abs(total - 360) < 1e-9 ? total / n : (n > 1 ? total / (n - 1) : 0);
    for (let i = 1; i < n; i++) xforms.push({ rot: step * i });
  } else {
    const n1 = Math.max(1, Math.round(f.n1 || 1)), n2 = Math.max(1, Math.round(f.n2 || 1));
    const d1 = V.norm(f.dir1 ? ctx.ref.axisOf(f.dir1).d : [1, 0, 0]), d2 = V.norm(f.dir2 ? ctx.ref.axisOf(f.dir2).d : [0, 1, 0]);
    const s1 = f.extent1 ? (n1 > 1 ? f.s1 / (n1 - 1) : 0) : f.s1;
    const s2 = f.extent2 ? (n2 > 1 ? f.s2 / (n2 - 1) : 0) : f.s2;
    for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) {
      if (i === 0 && j === 0) continue;
      xforms.push({ t: V.add(V.mul(d1, s1 * i * (f.flip1 ? -1 : 1)), V.mul(d2, s2 * j * (f.flip2 ? -1 : 1))) });
    }
  }
  for (const id of ids) {
    const rec = ctx.state.body(id);
    if (!rec) continue;
    const pax = f.kind === 'circ' ? ctx.ref.axisOf(f.axis) : null;
    // (0.103.0) copy k joined to its body is named "<step>.c<k>(<face>)": copy 4 that a smaller Quantity drops takes its
    // picks with it (no later copy steps into its place)
    const copies = xforms.map((x, k) => (x.rot !== undefined ? rotated(rec.shape, x.rot, pax.o, pax.d, f.join ? `c${k + 1}` : null) : translated(rec.shape, x.t, f.join ? `c${k + 1}` : null)));
    if (f.join) {
      let acc = rec.shape;
      for (const c of copies) acc = acc.fuse(c);
      ctx.state.setBody(id, { ...rec, shape: acc });
      ctx.result.modified.push(id);
    } else {
      copies.forEach((c, k) => {
        const nid = `${f.id}:${id}:${k + 1}`;
        ctx.state.setBody(nid, { ...rec, shape: c });
        ctx.result.created.push(nid);
      });
    }
  }
}

// ------------------------------------------------------------------ hole
export function hole(ctx) {
  const f = ctx.f;
  if (!f.points?.length) throw new Error('Select hole center points');
  if (!(f.dia > 0)) throw new Error('Diameter must be greater than zero');
  const big = modelSize(ctx) * 2 + 10;
  let tool = null;
  for (const [k, pt] of f.points.entries()) {
    const d = V.norm(pt.d); // drilling direction (into material)
    // (0.103.0) each hole's faces named for its point (a sketch point's id: deleting another hole leaves this one's)
    const h = `${f.id}.h.${String(pt.key ?? `i${k}`)}`;
    const named = (part) => ({ side: () => `${h}.${part}wall`, first: `${h}.${part}top`, last: `${h}.${part}floor` });
    const depth = f.through ? big : f.depth;
    const base = pt.p;
    const frame = frameFromNormal(base, d);
    const circ = (r) => ({ outer: [{ type: 'arc', c: [0, 0], r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c: [0, 0], r, a0: Math.PI, a1: Math.PI * 2, ccw: true }], holes: [] });
    // start slightly above the surface so the cut is clean
    const lift = Math.min(0.01, f.dia * 0.05);
    let t = prism(regionToFace(circ(f.dia / 2), frame).translate(-d[0] * lift, -d[1] * lift, -d[2] * lift), V.mul(d, depth + lift), named(''));
    if (!f.through && f.tipAngle > 0 && f.tipAngle < 180) {
      const tipH = (f.dia / 2) / Math.tan((f.tipAngle * DEG) / 2);
      const tip = R.loft([
        loopToWire(circ(f.dia / 2).outer, offsetFrame(frame, depth)),
      ], { ruled: true, endPoint: V.add(base, V.mul(d, depth + tipH)) });
      nameAll(tip, `${h}.tip`);
      t = t.fuse(tip);
    }
    if (f.kind === 'counterbore' && f.cbDia > f.dia && f.cbDepth > 0) {
      t = t.fuse(prism(regionToFace(circ(f.cbDia / 2), frame).translate(-d[0] * lift, -d[1] * lift, -d[2] * lift), V.mul(d, f.cbDepth + lift), named('cb.')));
    }
    if (f.kind === 'countersink' && f.csDia > f.dia && f.csAngle > 0) {
      const csh = (f.csDia - f.dia) / 2 / Math.tan((f.csAngle * DEG) / 2);
      const cone = R.loft([
        loopToWire(circ(f.csDia / 2 + lift * Math.tan((f.csAngle * DEG) / 2)).outer, offsetFrame(frame, -lift)),
        loopToWire(circ(f.dia / 2).outer, offsetFrame(frame, csh)),
      ], { ruled: true });
      nameAll(cone, `${h}.cs`);
      t = t.fuse(cone);
    }
    tool = tool ? tool.fuse(t) : t;
  }
  applyOp(ctx, tool, 'cut', f.targets, f.id);
}

// ------------------------------------------------------------------ press pull (offset planar face)
export function presspull(ctx) {
  const f = ctx.f;
  const r = ctx.ref.face(f.face);
  if (r.face.geomType !== 'PLANE') throw new Error('Press Pull needs a planar face (use Fillet for edges)');
  const nn = r.face.normalAt();
  const n = [nn.x, nn.y, nn.z];
  nn.delete?.();
  if (Math.abs(f.d) < 1e-9) throw new Error('Distance is zero');
  // (0.103.0) the face keeps its name where it is pushed or pulled to; the walls are named for the edges they rise from
  const en = journalFid() ? ctx.ref.faceEdgeNames(r) : null;
  const names = journalFid() ? { side: (k) => (en?.[k] ? `${f.id}.s(${en[k]})` : null), first: `${f.id}.start`, last: r.name || `${f.id}.end` } : null;
  const tool = prism(r.face.clone(), V.mul(n, f.d), names);
  applyOp(ctx, tool, f.d > 0 ? 'join' : 'cut', [r.bodyId], f.id);
}

// ------------------------------------------------------------------ remove / delete body
export function remove(ctx) {
  for (const id of ctx.f.bodies || []) {
    if (ctx.state.bodies.has(id)) { ctx.state.removeBody(id); ctx.result.removed.push(id); }
  }
  // Delete Component: the component, the ones inside it and everything in them. With linked copies (#88): a component
  // inside a copy goes from the component it shows; a component copies still show stays as their history, hidden,
  // until the last of them goes (then it goes too)
  if (ctx.f.comps?.length) {
    const st = ctx.state;
    const { remove: ids, ghost } = linkRemovals(st, ctx.f.comps);
    const dropped = ghost.length ? ghostComps(ctx, ghost) : [];
    dropped.push(...removeComps(ctx, ids));
    for (let k = 0; k < 16; k++) {
      const orphans = orphanGhosts(st);
      if (!orphans.length) break;
      dropped.push(...removeComps(ctx, orphans));
    }
    ctx.result.dropped = [...new Set(dropped)];
  }
}

// ------------------------------------------------------------------ primitives (box / cylinder)
export function primitive(ctx) {
  const f = ctx.f;
  const fr = f.frame || (f.plane ? ctx.ref.plane(f.plane) : ORIGIN_FRAMES.XY);
  let face, region;
  // (0.114.0) a box or cylinder of no size is no part (a configuration with a width of 0): said, never an empty body
  if (f.shape === 'cylinder' ? !(Math.abs(f.r) > 1e-9) : !(Math.abs(f.w) > 1e-9 && Math.abs(f.l) > 1e-9)) throw new Error(f.shape === 'cylinder' ? 'The cylinder has no diameter: give it one more than zero' : 'The box has no width or length: give each more than zero');
  if (f.shape === 'cylinder') {
    const c = f.center || [0, 0];
    region = { outer: [{ type: 'arc', c, r: f.r, a0: 0, a1: Math.PI, ccw: true, src: 'c' }, { type: 'arc', c, r: f.r, a0: Math.PI, a1: Math.PI * 2, ccw: true, src: 'c' }], holes: [] };
  } else {
    const [x0, y0] = f.p0 || [0, 0];
    const x1 = x0 + f.w, y1 = y0 + f.l;
    region = { outer: [
      { type: 'line', a: [x0, y0], b: [x1, y0], src: 'b1' }, { type: 'line', a: [x1, y0], b: [x1, y1], src: 'b2' },
      { type: 'line', a: [x1, y1], b: [x0, y1], src: 'b3' }, { type: 'line', a: [x0, y1], b: [x0, y0], src: 'b4' }], holes: [] };
  }
  face = regionToFace(region, fr);
  // (0.103.0) a box's sides 1-4 and its ends, a cylinder's side and ends
  const tool = extrudeFace(face, fr.n, 0, f.h, 0, fr, null, journalFid() ? sweepNames(f.id, edgeSources(face, region, fr)) : null);
  applyOp(ctx, tool, f.op || 'new', f.targets, f.id);
}

// ------------------------------------------------------------------ STEP import
export async function importStep(ctx) {
  const f = ctx.f;
  if (!f.data) throw new Error('Missing STEP data');
  // in the file's own units (0.10); an import saved before reads its numbers as inches, as it always did
  const shape = readStep(f.data, { units: f.units === 'file' ? 'file' : 'raw' });
  const solids = explodeSolids(shape);
  if (!solids.length) {
    ctx.state.setBody(f.id, { shape, kind: 'solid', meta: { imported: f.name }, nameHint: f.name });
    ctx.result.created.push(f.id);
    return;
  }
  solids.forEach((s, k) => {
    let sh = s;
    if (f.translate) sh = sh.translate(...f.translate);
    const id = k === 0 ? f.id : `${f.id}~${k}`;
    ctx.state.setBody(id, { shape: sh, kind: 'solid', meta: { imported: f.name }, nameHint: solids.length > 1 ? `${f.name} (${k + 1})` : f.name });
    ctx.result.created.push(id);
  });
}

// ------------------------------------------------------------------ construction geometry
export function cplane(ctx) {
  const f = ctx.f;
  let frame;
  if (f.mode === 'offset') {
    const base = ctx.ref.plane(f.base);
    frame = offsetFrame(base, f.d || 0);
  } else if (f.mode === 'angle') {
    const ax = ctx.ref.axisOf(f.axis);
    const base = f.base ? ctx.ref.plane(f.base) : null;
    const d = V.norm(ax.d);
    // reference normal: base plane normal or a world axis perpendicular to the edge
    let n0 = base ? base.n : frameFromNormal(ax.o, d).x;
    n0 = V.norm(V.sub(n0, V.mul(d, V.dot(n0, d))));
    const ang = (f.angle || 0) * DEG;
    const n = V.add(V.mul(n0, Math.cos(ang)), V.mul(V.cross(d, n0), Math.sin(ang)));
    frame = { o: ax.o, x: d, y: V.cross(n, d), n };
  } else if (f.mode === 'mid') {
    const a = ctx.ref.plane(f.a), b = ctx.ref.plane(f.b);
    const n = V.dot(a.n, b.n) >= 0 ? V.norm(V.add(a.n, b.n)) : V.norm(V.sub(a.n, b.n));
    frame = { ...a, o: V.lerp(a.o, V.add(a.o, V.mul(a.n, V.dot(V.sub(b.o, a.o), a.n))), 0.5) };
    if (V.dot(n, a.n) < 0.999999) frame = frameFromNormal(V.lerp(a.o, b.o, 0.5), n);
  } else if (f.mode === '3pt') {
    const [p0, p1, p2] = f.points;
    const n = V.norm(V.cross(V.sub(p1, p0), V.sub(p2, p0)));
    if (!V.len(n)) throw new Error('Points are collinear');
    const x = V.norm(V.sub(p1, p0));
    frame = { o: p0, x, y: V.cross(n, x), n };
  } else if (f.mode === 'frame') {
    frame = f.frame;
  } else throw new Error('Unknown plane mode');
  ctx.state.planes.set(f.id, frame);
}

export function caxis(ctx) {
  const f = ctx.f;
  let ax;
  if (f.mode === 'edge') {
    const r = ctx.ref.edge(f.edge);
    const s = r.edge.startPoint, e = r.edge.endPoint;
    const a = [s.x, s.y, s.z], b = [e.x, e.y, e.z];
    s.delete?.(); e.delete?.();
    if (r.edge.geomType === 'CIRCLE') {
      const sig = ctx.ref.edgeSig(r);
      ax = { o: sig.cc, d: sig.ax };
    } else ax = { o: a, d: V.norm(V.sub(b, a)) };
  } else if (f.mode === 'cyl') {
    const r = ctx.ref.face(f.face);
    const sig = ctx.ref.faceSig(r);
    if (!sig.ax) throw new Error('Select a cylindrical or conical face');
    ax = { o: sig.ap, d: sig.ax };
  } else if (f.mode === '2pt') {
    ax = { o: f.points[0], d: V.norm(V.sub(f.points[1], f.points[0])) };
  } else if (f.mode === 'perp') {
    const pl = ctx.ref.plane(f.plane);
    ax = { o: f.point || pl.o, d: pl.n };
  } else throw new Error('Unknown axis mode');
  ctx.state.axes.set(f.id, ax);
}

export function sketch(ctx) {
  const f = ctx.f;
  ctx.state.sketches.set(f.id, { frame: f.frame });
}

// ------------------------------------------------------------------ coil (springs, Acme screws, helical slots)
/** Acme thread form: 29° included angle, the crest flat 0.3707 x pitch (ASME B1.5 general purpose). */
const ACME_HALF = 14.5 * DEG;
const ACME_FLAT = 0.3707;

/**
 * The section of a coil in its axial plane: [radial, axial] points (a closed polygon) or a circle, and how wide it
 * is along the axis. size: circle diameter, square side, triangle side, Acme depth. r0 / r1: its radial extent.
 */
export function coilSection(section, size, pitch, r0, r1) {
  const depth = r1 - r0;
  const mid = (r0 + r1) / 2;
  switch (section) {
    case 'circle': return { circle: { c: mid, r: size / 2 }, width: size };
    case 'square': return { poly: [[r0, -size / 2], [r1, -size / 2], [r1, size / 2], [r0, size / 2]], width: size };
    // external: the point outward (a thread on a rod); internal: the point inward (a thread in a nut)
    case 'triangle': return { poly: [[r0, -size / 2], [r1, 0], [r0, size / 2]], width: size };
    case 'triangleIn': return { poly: [[r1, -size / 2], [r1, size / 2], [r0, 0]], width: size };
    case 'acme':
    case 'acmeIn': {
      const tip = ACME_FLAT * pitch, base = tip + 2 * depth * Math.tan(ACME_HALF);
      const [rb, rt] = section === 'acme' ? [r0, r1] : [r1, r0];
      return { poly: [[rb, -base / 2], [rt, -tip / 2], [rt, tip / 2], [rb, base / 2]], width: base };
    }
    default: throw new Error(`Unknown coil section "${section}"`);
  }
}

/** The radial depth of a section of this size (a triangle's height, the Acme depth itself, the size otherwise). */
export function coilDepth(section, size) {
  return section === 'triangle' || section === 'triangleIn' ? size * Math.sqrt(3) / 2 : size;
}

/**
 * A helix on a cylinder (or a cone, tapered by `taper` degrees: wider as it rises) of radius r at its start, through
 * `turns` turns of `pitch` along +d from o, starting toward x; right hand unless lefthand.
 */
function helixWire(o, d, x, r, pitch, turns, taper, lefthand) {
  const oc = R.getOC();
  const ax3 = new oc.gp_Ax3(new oc.gp_Pnt(o[0], o[1], o[2]), new oc.gp_Dir(d[0], d[1], d[2]), new oc.gp_Dir(x[0], x[1], x[2]));
  const a = taper * DEG;
  const surf = Math.abs(a) < 1e-9 ? new oc.Geom_CylindricalSurface(ax3, r) : new oc.Geom_ConicalSurface(ax3, a, r);
  // on the surface: u turns about the axis, v runs along it (along the cone's side: p / cos a rises p)
  const dv = Math.abs(a) < 1e-9 ? pitch : pitch / Math.cos(a);
  const du = lefthand ? -2 * Math.PI : 2 * Math.PI;
  const line = new oc.Geom2d_Line(new oc.gp_Pnt2d(0, 0), new oc.gp_Dir2d(du, dv));
  // one edge a few turns long at most: a long coil's single 3D curve loses its shape (a 160-turn screw came out with
  // the wrong volume, or not at all)
  const per = Math.hypot(2 * Math.PI, dv);
  const n = Math.max(1, Math.ceil(turns / 2));
  const mw = new oc.BRepBuilderAPI_MakeWire();
  for (let i = 0; i < n; i++) {
    const seg = new oc.GC_MakeSegment2d(line.Value((turns * per * i) / n), line.Value((turns * per * (i + 1)) / n));
    const edge = new oc.BRepBuilderAPI_MakeEdge(seg.Value(), surf).Edge();
    oc.BRepLib.BuildCurves3d(edge);
    mw.Add(edge);
    seg.delete?.();
  }
  const wire = mw.Wire();
  return R.cast(wire);
}

/**
 * A section's polygon with its side on radius `at` moved to `at + delta` (radial): the corners there slide along the
 * sides that lead to them (a thread's flanks go on at their angle, a square's sides stay square), so the outline away
 * from that side does not change and no corner is left on it; a single point there (a triangle's tip) moves.
 */
function shiftEdge(poly, at, delta) {
  const on = (q) => Math.abs(q[0] - at) < 1e-9;
  const n = poly.length;
  return poly.map((q, i) => {
    if (!on(q)) return q;
    const prev = poly[(i + n - 1) % n], next = poly[(i + 1) % n];
    if (on(prev) === on(next)) return [q[0] + delta, q[1]];
    const nb = on(prev) ? next : prev;   // the side that leads here from off the edge
    const t = (at + delta - nb[0]) / (q[0] - nb[0]);
    return [nb[0] + t * (q[0] - nb[0]), nb[1] + t * (q[1] - nb[1])];
  });
}

/** Where a face runs along an axis: [from, to] (distance along d from o) over its edges' ends. */
function extentAlong(shape, o, d) {
  let lo = Infinity, hi = -Infinity;
  for (const e of shape.edges) {
    for (const p of [e.startPoint, e.endPoint]) {
      const t = V.dot(V.sub([p.x, p.y, p.z], o), d);
      lo = Math.min(lo, t); hi = Math.max(hi, t);
      p.delete?.();
    }
    e.delete?.();
  }
  return [lo, hi];
}

/**
 * Coil (CREATE > Coil): a section swept along a helix round an axis — a spring (circle, new body), an Acme
 * screw (Acme section joined onto a rod), a helical slot (square section cut through a tube). The section sits in the
 * plane through the axis, centred on the start (half of it below the start), Inside / On Center
 * / Outside the diameter; it keeps its place against the axis all the way round (binormal = the axis). A round face
 * as the axis starts the coil where the face starts, running along it.
 */
export function coil(ctx) {
  const f = ctx.f;
  const ax = ctx.ref.axisOf(f.axis);
  let d = V.norm(ax.d);
  let o0 = ax.o;
  // a rod's or a bore's round face: start where the face starts along its axis and run along it
  if (f.axis?.kind === 'face') {
    const r = ctx.ref.face(f.axis.ref || f.axis);
    const [lo, hi] = extentAlong(r.face, o0, d);
    if (Number.isFinite(lo) && hi > lo) o0 = V.add(o0, V.mul(d, lo));
  }
  const D = Number(f.diameter), size = Number(f.size), taper = Number(f.taper) || 0;
  let pitch = Number(f.pitch), height = Number(f.height), turns = Number(f.revs);
  if (f.mode === 'revHeight') pitch = height / turns;
  else if (f.mode === 'revPitch') height = turns * pitch;
  else turns = height / pitch;
  if (!(D > 0)) throw new Error('Diameter: more than zero');
  if (!(size > 0)) throw new Error('Section Size: more than zero');
  if (!(turns > 0) || !Number.isFinite(turns)) throw new Error('Revolutions: more than zero');
  if (!(pitch > 0) || !Number.isFinite(pitch)) throw new Error('Pitch: more than zero');
  if (turns > 400) throw new Error(`${Math.round(turns)} revolutions is more than a coil can have here (400 at most)`);
  if (Math.abs(taper) >= 60) throw new Error('Taper Angle: between -60° and 60°');
  const depth = coilDepth(f.section, size);
  const R0 = D / 2;
  const r0 = f.position === 'inside' ? R0 - depth : f.position === 'outside' ? R0 : R0 - depth / 2;
  if (r0 <= 1e-6) throw new Error('The section reaches the axis: make the diameter bigger or the section smaller');
  const sec = coilSection(f.section, size, pitch, r0, r0 + depth);
  if (sec.width >= pitch - 1e-9) throw new Error(`The pitch (${+pitch.toFixed(4)}) is not more than the section is wide (${+sec.width.toFixed(4)}): the turns would run into each other`);
  // a tapered coil narrowing to its axis
  if (taper < 0 && r0 + height * Math.tan(taper * DEG) <= 1e-6) throw new Error('The taper runs the coil into its axis before it ends');
  // the frame: the start on the axis (moved Offset along it), the section toward x
  const o = V.add(o0, V.mul(d, Number(f.offset) || 0));
  const x = V.norm(Math.abs(d[2]) < 0.9 ? V.cross([0, 0, 1], d) : V.cross(d, [1, 0, 0]));
  const y = V.cross(d, x);
  const op = f.op || 'new';
  const sweep = (s) => {
    const at = (rad, ax2) => V.add(o, V.add(V.mul(x, rad), V.mul(d, ax2)));
    let profile;
    if (s.circle) profile = R.assembleWire([R.makeCircle(s.circle.r, at(s.circle.c, 0), V.cross(d, x))]);
    else { const pts = s.poly.map(([rr, zz]) => at(rr, zz)); profile = R.assembleWire(pts.map((p, i) => R.makeLine(p, pts[(i + 1) % pts.length]))); }
    const spine = helixWire(o, d, x, (r0 + r0 + depth) / 2, pitch, turns, taper, !!f.lefthand);
    const oc = R.getOC();
    const b = new oc.BRepOffsetAPI_MakePipeShell(spine.wrapped);
    b.SetMode(new oc.gp_Dir(d[0], d[1], d[2]));
    b.Add(profile.wrapped, false, false);
    b.Build();
    if (!b.IsDone()) { b.delete?.(); throw new Error('The coil could not be swept'); }
    b.MakeSolid();
    const t = R.cast(b.Shape());
    b.delete?.();
    if (!(volumeOf(t) > 1e-12)) throw new Error('The coil came out empty');
    return t;
  };
  let tool = sweep(sec);

  // Inside / Outside: the section's side on the diameter. A coil that joins or cuts a body whose surface lies there
  // would share that round surface with it (a thread's root on its rod, a nut's teeth on its bore), and booleans go
  // wrong on shared curved faces (a filled bore, a hang). So the section is carried a little past that side — into the
  // body for a join, into the open for a cut — or kept just short of it where the body is on the section's own side.
  // Only buried material or open space changes: the coil's visible faces stay where they were.
  if ((op === 'join' || op === 'cut') && (f.position === 'inside' || f.position === 'outside')) {
    const side = f.position === 'inside' ? 1 : -1;        // radially across the diameter, away from the section
    const edgeR = f.position === 'inside' ? r0 + depth : r0;
    const eps = Math.min(0.2 * depth, 0.005);
    const tan = Math.tan(taper * DEG);
    const probe = (dr) => {
      const pts = [];
      for (let k = 0; k < 8; k++) {
        const t = (k + 0.5) / 8, th = 2 * Math.PI * turns * t * (f.lefthand ? -1 : 1), z = height * t;
        const rad = edgeR + z * tan + dr;
        pts.push(V.add(o, V.add(V.mul(d, z), V.add(V.mul(x, rad * Math.cos(th)), V.mul(y, rad * Math.sin(th))))));
      }
      return pts;
    };
    const cands = candidateTargets(ctx, tool, f.targets);
    const across = probe(side * eps), within = probe(-side * eps);
    const matAcross = cands.some((c) => across.some((p) => pointInside(c.shape, p)));
    const matWithin = cands.some((c) => within.some((p) => pointInside(c.shape, p)));
    // which way the shared side moves: +1 past it (across the diameter), -1 short of it
    const move = matAcross === matWithin ? 0 : (op === 'join') === matAcross ? 1 : -1;
    if (move) {
      const ov = Math.min(0.005, Math.max(0.0005, 0.05 * depth)) * move * side;
      const moved = sec.circle ? { ...sec, circle: { ...sec.circle, c: sec.circle.c + ov } } : { ...sec, poly: shiftEdge(sec.poly, edgeR, ov) };
      tool.delete?.();
      tool = sweep(moved);
    }
  }
  const before = ctx.result.created.length;
  try {
    applyOp(ctx, tool, op, f.targets, f.id, 'solid', { coil: { diameter: D, pitch, turns, height, section: f.section, size } });
  } catch (e) {
    if (/does not touch the selected body/.test(e.message)) throw new Error('The coil does not touch the selected body');
    throw e;
  }
  if (op === 'join' && ctx.result.created.length > before) ctx.warnings.push('The coil touches no body: it was made a body of its own');
}

export const SOLID_FEATURES = {
  extrude, revolve, sweep, loft, fillet, chamfer, shell, combine, move, anchor, maxis, mirror, pattern, hole, presspull,
  remove, primitive, import: importStep, cplane, caxis, sketch, coil,
};

// --- 0.113.0 c114i --- the move a Move step holds, for the mesh bodies it moves (engine.js)
export { moveMatrixOf };
