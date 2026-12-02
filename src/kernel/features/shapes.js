// (0.113.0) New shapes: Pipe (a round, square or triangular section, solid or hollow, along a path), Sphere and Torus
// (on a plane), Rib and Web (open sketch curves grown into thin walls up to the faces they meet), Emboss (closed
// profiles raised from or sunk into a flat or round face, projected or wrapped round it) and Thicken (faces of a body
// grown into a solid of a thickness). Every one goes through applyOp, so it joins, cuts or makes a body as the other
// steps do, and it can be patterned and mirrored as a feature.
import { R, V, regionToFace, frameFromNormal, loopToWire, bboxOf, bboxUnion, bboxDiag, volumeOf, explodeSolids, transformShape, isFatal, commonOf, areaOf } from '../occ.js';
import { nameAll, prismNamed, revolNamed } from '../history.js';
import { applyOp, candidateTargets, pointInside } from './common.js';
import { rotation, translation, mulMat } from '../xform.js';
import { measurePath } from '../pathlen.js';
import { pathSegs } from './patterns.js';
import { pointOf } from './construct2.js';
import { sewPieces, thickShell } from './surface.js'; // 0.113.0 c118f

const DEG = 180 / Math.PI;

/** The model's size (a long enough extension): its bounding box diagonal. */
function modelSize(ctx) {
  let bb = null;
  for (const rec of ctx.state.bodies.values()) { try { bb = bboxUnion(bb, bboxOf(rec.shape)); } catch { /* skip */ } }
  return bb ? bboxDiag(bb) : 100;
}

/** A face grown into a solid of thickness t along its own outward side (negative: into the body). */
export function thickFace(face, t) {
  const oc = R.getOC();
  const mk = new oc.BRepOffsetAPI_MakeThickSolid();
  try {
    mk.MakeThickSolidBySimple(face.wrapped, t);
    let s = R.cast(mk.Shape());
    if (volumeOf(s) < 0) s = R.cast(s.wrapped.Reversed());
    if (!(volumeOf(s) > 1e-12)) throw new Error('nothing');
    return s;
  } catch (e) {
    if (isFatal(e)) throw e;
    throw new Error('That face cannot be grown to this thickness (try a smaller one)');
  } finally { mk.delete(); }
}

/** A planar wire of the section (circle, square, triangle) of size `size` centred on frame fr. */
function sectionWire(kind, size, fr) {
  if (kind === 'circle') return R.assembleWire([R.makeCircle(size / 2, fr.o, fr.n)]);
  let pts;
  if (kind === 'square') { const h = size / 2; pts = [[-h, -h], [h, -h], [h, h], [-h, h]]; }
  else {
    // an equilateral triangle of side `size` round its centre
    const r = size / Math.sqrt(3);
    pts = [0, 1, 2].map((k) => { const a = Math.PI / 2 + (k * 2 * Math.PI) / 3; return [r * Math.cos(a), r * Math.sin(a)]; });
  }
  return loopToWire(pts.map((p, k) => ({ type: 'line', a: p, b: pts[(k + 1) % pts.length] })), fr);
}

// ------------------------------------------------------------------ pipe
export function pipe(ctx) {
  const f = ctx.f;
  const segs = pathSegs(ctx, f);
  if (!segs.length) throw new Error('Select a path (sketch curves or model edges)');
  if (!(f.size > 0)) throw new Error('Section Size must be greater than zero');
  const P = measurePath(segs);
  const part = Math.max(0, Math.min(1, f.dist ?? 1));
  if (part < 1e-6) throw new Error('Distance must be more than 0');
  const spine = R.assembleWire(pathEdgesOf(P.cut(P.length * part)));
  const s0 = P.at(0);
  const fr = frameFromNormal(s0.p, s0.t);
  const kind = ['circle', 'square', 'triangle'].includes(f.section) ? f.section : 'circle';
  const sweep = (size) => R.genericSweep(sectionWire(kind, size, fr), spine.clone(), { frenet: false, transitionMode: 'round' }, false);
  let tool = sweep(f.size);
  if (f.hollow) {
    const w = f.wall;
    // the inside: the same section that much smaller all round (a triangle's sides move in by its wall)
    const inner = kind === 'triangle' ? f.size - 2 * Math.sqrt(3) * w : f.size - 2 * w;
    if (!(w > 0) || !(inner > 1e-6)) throw new Error('Wall Thickness must be more than 0 and less than half the Section Size');
    tool = tool.cut(sweep(inner));
  }
  nameAll(tool, `${f.id}.pipe`);
  applyOp(ctx, tool, f.op || 'new', f.targets, f.id);
}

/** Path segments as edges, in the order and the way they run (sweep's own pathWire chains them the same way). */
function pathEdgesOf(segs) {
  const edges = [];
  for (const s of segs) {
    if (s.type === 'line') { if (V.dist(s.a, s.b) > 1e-9) edges.push(R.makeLine(s.a, s.b)); }
    else if (s.type === 'arc') edges.push(R.makeThreePointArc(s.s, s.m, s.e));
    else if (s.type === 'edge') edges.push(s.edge.clone());
  }
  if (!edges.length) throw new Error('Select a path');
  return edges;
}

// ------------------------------------------------------------------ sphere / torus
/** The centre on the plane: the picked point dropped onto it, else the plane's origin. */
function centerOn(fr, c) {
  if (!c) return fr.o;
  return V.sub(c, V.mul(fr.n, V.dot(V.sub(c, fr.o), fr.n)));
}
function axFrom(o, n) {
  const oc = R.getOC();
  return new oc.gp_Ax2(new oc.gp_Pnt(o[0], o[1], o[2]), new oc.gp_Dir(n[0], n[1], n[2]));
}
const frameOf = (ctx, f) => f.frame || (f.plane ? ctx.ref.plane(f.plane) : { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] });
/** The picked center (a point reference or, for a pattern's copy, a point), else the middle of the face it sits on. */
function centerOf(ctx, f) {
  if (Array.isArray(f.center)) return f.center;
  if (f.center) return pointOf(ctx, f.center, 'center point');
  if (f.plane?.kind === 'face') return ctx.ref.face(f.plane.ref || f.plane).sig.c;
  return null;
}

export function sphere(ctx) {
  const f = ctx.f;
  if (!(f.d > 0)) throw new Error('Diameter must be greater than zero');
  const fr = frameOf(ctx, f);
  const o = centerOn(fr, centerOf(ctx, f));
  const oc = R.getOC();
  const ax = axFrom(o, fr.n);
  const mk = new oc.BRepPrimAPI_MakeSphere(ax, f.d / 2);
  const tool = R.cast(mk.Shape());
  mk.delete(); ax.delete();
  nameAll(tool, `${f.id}.sphere`);
  applyOp(ctx, tool, f.op || 'new', f.targets, f.id);
}

export function torus(ctx) {
  const f = ctx.f;
  if (!(f.d1 > 0) || !(f.d2 > 0)) throw new Error('Both diameters must be greater than zero');
  const r = f.d2 / 2;
  // Diameter 1 is the inside, the middle or the outside of the ring
  const major = f.position === 'inside' ? f.d1 / 2 + r : f.position === 'outside' ? f.d1 / 2 - r : f.d1 / 2;
  if (!(major > r + 1e-9)) throw new Error('Diameter 2 is too big for Diameter 1: the ring would run into itself (make Diameter 1 larger or Diameter 2 smaller)');
  const fr = frameOf(ctx, f);
  const o = centerOn(fr, centerOf(ctx, f));
  const oc = R.getOC();
  const ax = axFrom(o, fr.n);
  const mk = new oc.BRepPrimAPI_MakeTorus(ax, major, r);
  const tool = R.cast(mk.Shape());
  mk.delete(); ax.delete();
  nameAll(tool, `${f.id}.torus`);
  applyOp(ctx, tool, f.op || 'new', f.targets, f.id);
}

// ------------------------------------------------------------------ rib / web
/** A planar face from 3D points and arcs in order (a closed loop): [{ line: [a, b] } | { arc: [s, m, e] }]. */
function loopFace(parts) {
  const edges = [];
  for (const p of parts) {
    if (p.line) { if (V.dist(p.line[0], p.line[1]) > 1e-9) edges.push(R.makeLine(p.line[0], p.line[1])); }
    else edges.push(R.makeThreePointArc(p.arc[0], p.arc[1], p.arc[2]));
  }
  return R.makeFace(R.assembleWire(edges));
}
const pieceParts = (pc, off = [0, 0, 0], rev = false) => {
  const s = V.add(pc.s, off), e = V.add(pc.e, off);
  if (pc.kind === 'line') return rev ? { line: [e, s] } : { line: [s, e] };
  const m = V.add(pc.at(0.5), off);
  return rev ? { arc: [e, m, s] } : { arc: [s, m, e] };
};

/** The bodies a rib or web grows up to: the picked ones, else every solid body its slab reaches. */
function wallBodies(ctx, slab, targets) {
  return candidateTargets({ ...ctx, prev: ctx.state }, slab, targets).filter((r) => r.kind !== 'sketchonly');
}

/**
 * What of a slab lies between the curves and the faces they meet: the slab with the bodies taken out, the pieces
 * holding a probe point. bounded: every piece must be closed off by the bodies (To Next).
 */
function grow(ctx, slab, probes, targets, bounded) {
  const bodies = wallBodies(ctx, slab, targets);
  if (!bodies.length) return null;
  let rest = slab;
  for (const b of bodies) rest = rest.cut(b.shape);
  const all = volumeOf(slab);
  const pieces = explodeSolids(rest).filter((p) => probes.some((q) => holds(p, q)));
  if (!pieces.length) return null;
  const v = pieces.reduce((a, p) => a + volumeOf(p), 0);
  if (bounded && v > all * 0.98) return null;
  if (!bounded && v > all * (1 - 1e-9)) return null;
  let tool = pieces[0];
  for (const p of pieces.slice(1)) tool = tool.fuse(p);
  return tool;
}

/**
 * Whether a point is in a solid: a speck of a cube round it shares volume with it (the distance tool's inside answer
 * comes out wrong on some prisms pushed against their face's normal).
 */
function holds(shape, q) {
  const b = bboxOf(shape);
  for (let i = 0; i < 3; i++) if (q[i] < b.min[i] - 1e-9 || q[i] > b.max[i] + 1e-9) return false;
  const e = 2e-5;
  const speck = R.makeBox([q[0] - e, q[1] - e, q[2] - e], [q[0] + e, q[1] + e, q[2] + e]);
  try { return volumeOf(commonOf(shape, speck)) > 1e-18; } catch (err) { if (isFatal(err)) throw err; return pointInside(shape, q); }
}

/**
 * How far from p along t a curve's end runs before it is a little way into a body (the first one it meets), else
 * `big`: a rib's ends stop in the walls they meet, so what it closes off is closed off there.
 */
function reach(ctx, p, t, big, targets) {
  const e = R.makeLine(p, V.add(p, V.mul(t, big)));
  let best = null;
  const cands = wallBodies(ctx, e, targets);
  // an end drawn on the part stops there (a hair past its point)
  for (const rec of cands) { try { if (R.measureDistanceBetween(R.makeVertex(p), rec.shape) < 1e-6) return 0.01; } catch (err) { if (isFatal(err)) throw err; } }
  for (const rec of cands) {
    let c = null;
    try { c = commonOf(e, rec.shape); } catch (err) { if (isFatal(err)) throw err; c = null; }
    for (const g of c?.edges || []) {
      for (const q of [g.startPoint, g.endPoint]) {
        const d = V.dot(V.sub([q.x, q.y, q.z], p), t);
        q.delete?.();
        if (d >= -1e-9 && (best === null || d < best)) best = d;
      }
    }
  }
  return best === null ? big : Math.max(0, best) + 0.01;
}

/** The chains of a rib or web, each measured. */
function chainsOf(f) {
  const out = (f.curves || []).filter((c) => c?.length).map((c) => measurePath(c));
  if (!out.length) throw new Error('Select an open sketch curve');
  for (const c of out) if (c.closed) throw new Error('Pick open curves (a line or an arc that does not close on itself)');
  return out;
}
const side = (o0, o1, nn) => ({ lo: Math.min(o0, o1), hi: Math.max(o0, o1), n: nn });
/** The thickness as offsets along a direction: Symmetric, One Side (Flip: the other side), Two Sides. */
function thicknessSpan(f) {
  const t = f.t;
  if (!(t > 0)) throw new Error('Thickness must be greater than zero');
  if (f.thick === 'one') return f.flip ? [-t, 0] : [0, t];
  if (f.thick === 'two') { if (!(f.t2 >= 0)) throw new Error('Thickness 2 cannot be negative'); return [-f.t2, t]; }
  return [-t / 2, t / 2];
}

export function rib(ctx) {
  const f = ctx.f;
  const fr = f.frame;
  if (!fr) throw new Error('Select a sketch curve');
  const [chain] = chainsOf(f);
  const [o0, o1] = thicknessSpan(f);
  const big = modelSize(ctx) * 2 + 10;
  const D = f.depth === 'distance' ? f.d : big;
  if (!(D > 0)) throw new Error('Depth must be greater than zero');
  const A = chain.pieces[0].s, B = chain.pieces[chain.pieces.length - 1].e;
  const tA = chain.at(0).t, tB = chain.at(chain.length).t;
  let across = V.cross(fr.n, V.sub(B, A));
  if (V.len(across) < 1e-9) across = V.cross(fr.n, tA);
  across = V.norm(across);
  // each end runs on to where it meets the part (a little way in), else a long way
  const eA = reach(ctx, A, V.mul(tA, -1), big, f.targets), eB = reach(ctx, B, tB, big, f.targets);
  const slabFor = (dir) => {
    const dv = V.mul(dir, D);
    const A0 = V.sub(A, V.mul(tA, eA)), B1 = V.add(B, V.mul(tB, eB));
    const parts = [{ line: [A0, A] }, ...chain.pieces.map((pc) => pieceParts(pc)), { line: [B, B1] }, { line: [B1, V.add(B1, dv)] }, { line: [V.add(B1, dv), V.add(B, dv)] },
      ...chain.pieces.slice().reverse().map((pc) => pieceParts(pc, dv, true)), { line: [V.add(A, dv), V.add(A0, dv)] }, { line: [V.add(A0, dv), A0] }];
    const face = loopFace(parts).translate(...V.mul(fr.n, o0));
    return prismNamed(face, V.mul(fr.n, o1 - o0));
  };
  const probesFor = (dir) => [0.25, 0.5, 0.75].map((k) => V.add(V.add(chain.at(chain.length * k).p, V.mul(dir, Math.min(D * 0.5, 1e-3))), V.mul(fr.n, (o0 + o1) / 2)));
  const tool = growEither(ctx, f, across, slabFor, probesFor, 'rib');
  nameAll(tool, `${f.id}.rib`);
  applyOp(ctx, tool, 'join', f.targets, f.id);
}

export function web(ctx) {
  const f = ctx.f;
  const fr = f.frame;
  if (!fr) throw new Error('Select sketch curves');
  const chains = chainsOf(f);
  const [o0, o1] = f.thick === 'one' ? (f.flip ? [-f.t, 0] : [0, f.t]) : [-f.t / 2, f.t / 2];
  if (!(f.t > 0)) throw new Error('Thickness must be greater than zero');
  const big = modelSize(ctx) * 2 + 10;
  const D = f.depth === 'distance' ? f.d : big;
  if (!(D > 0)) throw new Error('Depth must be greater than zero');
  // each curve as a band in the sketch plane (its ends run on to the walls), pushed down (or up) the sketch's normal
  const bands = [];
  for (const ch of chains) {
    const left = (t) => V.norm(V.cross(fr.n, t));
    for (const pc of ch.pieces) {
      const nS = left(V.sub(pc.at(1e-4), pc.s)), nE = left(V.sub(pc.e, pc.at(1 - 1e-4)));
      const off = (p, nn, o) => V.add(p, V.mul(nn, o));
      if (pc.kind === 'line') {
        bands.push(loopFace([{ line: [off(pc.s, nS, o0), off(pc.e, nS, o0)] }, { line: [off(pc.e, nS, o0), off(pc.e, nS, o1)] }, { line: [off(pc.e, nS, o1), off(pc.s, nS, o1)] }, { line: [off(pc.s, nS, o1), off(pc.s, nS, o0)] }]));
      } else {
        const m = pc.at(0.5), nM = left(V.sub(pc.at(0.5 + 1e-4), pc.at(0.5 - 1e-4)));
        bands.push(loopFace([{ arc: [off(pc.s, nS, o0), off(m, nM, o0), off(pc.e, nE, o0)] }, { line: [off(pc.e, nE, o0), off(pc.e, nE, o1)] }, { arc: [off(pc.e, nE, o1), off(m, nM, o1), off(pc.s, nS, o1)] }, { line: [off(pc.s, nS, o1), off(pc.s, nS, o0)] }]));
      }
    }
    for (const [p, t] of [[ch.pieces[0].s, V.mul(ch.at(0).t, -1)], [ch.pieces[ch.pieces.length - 1].e, ch.at(ch.length).t]]) {
      const nn = left(t), q = V.add(p, V.mul(t, big));
      bands.push(loopFace([{ line: [V.add(p, V.mul(nn, o0)), V.add(q, V.mul(nn, o0))] }, { line: [V.add(q, V.mul(nn, o0)), V.add(q, V.mul(nn, o1))] }, { line: [V.add(q, V.mul(nn, o1)), V.add(p, V.mul(nn, o1))] }, { line: [V.add(p, V.mul(nn, o1)), V.add(p, V.mul(nn, o0))] }]));
    }
  }
  const slabFor = (dir) => {
    let s = null;
    for (const b of bands) { const p = prismNamed(b, V.mul(dir, D)); s = s ? s.fuse(p) : p; }
    return s;
  };
  const probesFor = (dir) => chains.flatMap((ch) => ch.pieces.map((pc) => {
    const m = pc.at(0.5), nM = V.norm(V.cross(fr.n, V.sub(pc.at(0.5 + 1e-4), pc.at(0.5 - 1e-4))));
    return V.add(V.add(m, V.mul(nM, (o0 + o1) / 2)), V.mul(dir, Math.min(D * 0.5, 1e-3)));
  }));
  // the web grows from the sketch into the part: against the sketch's normal first (a sketch on a top face looks up)
  const tool = growEither(ctx, f, V.mul(fr.n, -1), slabFor, probesFor, 'web');
  nameAll(tool, `${f.id}.web`);
  applyOp(ctx, tool, 'join', f.targets, f.id);
}

/** The one of the two ways (dir, -dir; Flip Direction tries -dir first) the curves grow into the part. */
function growEither(ctx, f, dir, slabFor, probesFor, what) {
  const order = f.flipDepth ? [V.mul(dir, -1), dir] : [dir, V.mul(dir, -1)];
  const bounded = f.depth !== 'distance';
  for (const d of order) {
    const t = grow(ctx, slabFor(d), probesFor(d), f.targets, bounded);
    if (t) return t;
    // Flip Direction holds to its way: the other one is tried only with no way picked
    if (f.flipDepth && bounded) break;
  }
  throw new Error(bounded
    ? `The ${what} meets no faces on either side: draw it where the part closes it off (between walls), or give a Depth`
    : `The ${what} does not reach a body: draw the curve on or next to the part`);
}

// ------------------------------------------------------------------ emboss
export function emboss(ctx) {
  const f = ctx.f;
  if (!f.profiles?.length) throw new Error('Select closed sketch profiles');
  if (!f.face) throw new Error('Select the face to emboss on');
  if (!(f.depth > 0)) throw new Error('Depth must be greater than zero');
  const r = ctx.ref.face(f.face);
  const deboss = f.mode === 'deboss';
  // the profiles placed: moved across the sketch and turned about their middle by the alignment
  const faces = f.profiles.map((p) => regionToFace(p.region, p.frame));
  const fr = f.profiles[0].frame;
  let bb = null;
  for (const fc of faces) bb = bboxUnion(bb, bboxOf(fc));
  const mid = V.lerp(bb.min, bb.max, 0.5);
  let m = translation(V.add(V.mul(fr.x, f.dx || 0), V.mul(fr.y, f.dy || 0)));
  if (f.angle) m = mulMat(m, rotation(mid, fr.n, f.angle));
  const placed = faces.map((fc) => transformShape(fc, m));
  let tool;
  if (f.wrap) tool = wrapTool(ctx, r, placed, fr, f.depth, deboss);
  // (0.113.0 round 1) a flat face square to the sketch with every letter on it: the letters pushed straight in (or
  // up) from the face, one prism each, all cut (or joined) in one go - no slab to intersect, no letter fused to the
  // next (an 8-letter part number took 19 s that way)
  else if (!(tool = flatTool(r, placed, fr, f.depth, deboss))) {
    const big = modelSize(ctx) * 2 + 10;
    const slab = thickFace(r.face, deboss ? -f.depth : f.depth);
    // the letters' prisms side by side (they do not overlap: one compound, nothing fused)
    const prisms = R.compoundShapes(placed.map((fc) => prismNamed(fc.translate(...V.mul(fr.n, -big)), V.mul(fr.n, 2 * big))));
    // the face as the sketch sees it: where the profiles pass the face twice (round it), only the side nearer the sketch
    const pieces = explodeSolids(slab.intersect(prisms));
    const away = (p) => { const b = bboxOf(p); return Math.abs(V.dot(V.sub(V.lerp(b.min, b.max, 0.5), fr.o), fr.n)); };
    const nearest = Math.min(...pieces.map(away));
    const keep = pieces.filter((p) => away(p) <= nearest + 2 * f.depth + 1e-6);
    if (!keep.length) throw new Error('The profiles do not lie over the face: move them over it (or pick the face under them)');
    tool = keep.length === 1 ? keep[0] : R.compoundShapes(keep);
  }
  if (!(volumeOf(tool) > 1e-12)) throw new Error('The profiles do not lie over the face: move them over it (or pick the face under them)');
  nameAll(tool, `${f.id}.emboss`);
  applyOp(ctx, tool, deboss ? 'cut' : 'join', [r.bodyId], f.id);
}

/**
 * The emboss tool on a flat face the sketch is parallel to, when every profile lies on the face: each profile moved
 * onto the face and pushed `depth` into the body (deboss) or out of it, starting a hair on the other side of the face
 * so no face of the tool lies on it. One compound of prisms. Null when the face is not such a face or a profile runs
 * off it (the general way clips them to the face).
 */
function flatTool(r, placed, fr, depth, deboss) {
  if (r.face.geomType !== 'PLANE') return null;
  const pt = (v) => { const q = [v.x, v.y, v.z]; v.delete?.(); return q; };
  const n = V.norm(pt(r.face.normalAt()));
  if (Math.abs(V.dot(n, fr.n)) < 1 - 1e-9) return null;
  const q = pt(r.face.center);
  const onto = V.mul(n, V.dot(V.sub(q, fr.o), n));
  const e = Math.min(1e-3, depth * 0.05);
  const down = deboss ? -1 : 1;
  const flat = placed.map((fc) => fc.clone().translate(...onto));
  // every profile wholly on the face (its area all inside the face's)
  let area = 0, inside = 0;
  for (const fc of flat) {
    area += areaOf(fc);
    try { const c = commonOf(r.face, fc); inside += areaOf(c); c.delete?.(); } catch (err) { if (isFatal(err)) throw err; return null; }
  }
  // (areas of curved letters are worked out to about 1e-5: a letter partly off the face misses far more)
  if (!(area > 0) || Math.abs(inside - area) > 1e-4 * area) return null;
  const prisms = flat.map((fc) => prismNamed(fc.translate(...V.mul(n, -down * e)), V.mul(n, down * (depth + e))));
  return prisms.length === 1 ? prisms[0] : R.compoundShapes(prisms);
}

/**
 * Profiles wrapped round a round face: the sketch (parallel to the face's axis) laid round it, in strips of at most
 * 4 degrees, each strip pushed in along the radius at its middle and cut to its wedge of the face's ring.
 */
function wrapTool(ctx, r, placed, fr, depth, deboss) {
  const sig = r.sig;
  if (sig.t !== 'CYLINDRE' || !sig.ax) throw new Error('Wrap to Face works on round (cylindrical) faces: use Project for this face');
  const a = V.norm(sig.ax), ap = sig.ap, rad = sig.r;
  if (Math.abs(V.dot(fr.n, a)) > 1e-6) throw new Error('Wrap to Face needs the sketch on a plane parallel to the face\'s axis');
  // the side of the axis the sketch faces, the way round the face the sketch's width runs
  let w0 = V.norm(V.sub(fr.n, V.mul(a, V.dot(fr.n, a))));
  if (V.dot(V.sub(fr.o, ap), w0) < 0) w0 = V.mul(w0, -1);
  const h = V.norm(V.cross(a, w0));
  // the sketch laid flat on the plane touching the face along its line facing the sketch
  const dist = V.dot(V.sub(fr.o, ap), w0);
  const flat = placed.map((fc) => fc.clone().translate(...V.mul(w0, rad - dist)));
  let bb = null;
  for (const fc of flat) bb = bboxUnion(bb, bboxOf(fc));
  const corners = [];
  for (const x of [bb.min[0], bb.max[0]]) for (const y of [bb.min[1], bb.max[1]]) for (const z of [bb.min[2], bb.max[2]]) corners.push([x, y, z]);
  const us = corners.map((p) => V.dot(V.sub(p, ap), h)), vs = corners.map((p) => V.dot(V.sub(p, ap), a));
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs) - 1, v1 = Math.max(...vs) + 1;
  if ((u1 - u0) / rad > 2 * Math.PI - 1e-6) throw new Error('The profiles are wider than once round the face');
  const r0 = deboss ? rad - depth : rad - Math.min(depth, rad) * 0.02, r1 = deboss ? rad : rad + depth;
  if (deboss && !(r0 > 0)) throw new Error('Depth is deeper than the face\'s radius');
  const step = (4 / DEG) * rad;
  const n = Math.max(1, Math.ceil((u1 - u0) / step));
  const strips = [];
  for (let k = 0; k < n; k++) {
    const sa = u0 + ((u1 - u0) * k) / n, sb = u0 + ((u1 - u0) * (k + 1)) / n, sc = (sa + sb) / 2;
    // the strip's middle brought to the touching line, turned round the axis to where it wraps to
    const M = mulMat(rotation(ap, a, (sc / rad) * DEG), translation(V.mul(h, -sc)));
    const radial = V.norm(V.add(V.mul(w0, Math.cos(sc / rad)), V.mul(h, Math.sin(sc / rad))));
    // the letters' parts in this strip (and a little either side), cut flat first (a quick flat boolean): the strip's
    // boolean in space then meets only them, not every letter whole
    const m = (sb - sa) * 0.25;
    const at = (u, v) => V.add(V.add(V.add(ap, V.mul(w0, rad)), V.mul(h, u)), V.mul(a, v));
    const band = R.makeFace(R.assembleWire([R.makeLine(at(sa - m, v0), at(sb + m, v0)), R.makeLine(at(sb + m, v0), at(sb + m, v1)), R.makeLine(at(sb + m, v1), at(sa - m, v1)), R.makeLine(at(sa - m, v1), at(sa - m, v0))]));
    const parts = [];
    for (const fc of flat) {
      let c;
      try { c = commonOf(fc, band); } catch (e) { if (isFatal(e)) throw e; continue; }
      for (const pf of c.faces) if (areaOf(pf) > 1e-12) parts.push(pf);
    }
    if (!parts.length) continue;
    // their prisms side by side (one compound: they do not overlap, nothing to fuse)
    const ps = parts.map((fc) => prismNamed(transformShape(fc, M).translate(...V.mul(radial, -rad)), V.mul(radial, rad + depth + 1)));
    const prism = ps.length === 1 ? ps[0] : R.compoundShapes(ps);
    // the strip's sector, flat sided (two planes through the axis): the round faces of the ring are cut once, below
    const dir = (u) => V.norm(V.add(V.mul(w0, Math.cos(u / rad)), V.mul(h, Math.sin(u / rad))));
    const R1 = (r1 + 2) / Math.cos((sb - sa) / rad / 2);
    const base = V.add(ap, V.mul(a, v0));
    const tri = R.makeFace(R.assembleWire([R.makeLine(base, V.add(base, V.mul(dir(sa), R1))), R.makeLine(V.add(base, V.mul(dir(sa), R1)), V.add(base, V.mul(dir(sb), R1))), R.makeLine(V.add(base, V.mul(dir(sb), R1)), base)]));
    const sector = prismNamed(tri, V.mul(a, v1 - v0));
    const piece = prism.intersect(sector);
    if (volumeOf(piece) > 1e-12) strips.push(piece);
  }
  if (!strips.length) throw new Error('The profiles do not lie over the face');
  // the strips joined in one boolean (one at a time, each join went over all the strips before it again), then cut to
  // the ring once: a deboss down to r0 (the rest is outside the face), an emboss up to r1 (the rest is in the body)
  const all = fuseMany(strips);
  const core = (rr) => R.makeCylinder(rr, v1 - v0 + 2, V.add(ap, V.mul(a, v0 - 1)), a);
  return deboss ? all.cut(core(r0)) : all.intersect(core(r1));
}

/**
 * Shapes that only touch (side by side, sharing faces where they meet: a wrap's strips) fused in one boolean, told
 * that they only touch (glue: much quicker), the faces between them merged away.
 */
export function fuseMany(shapes) {
  if (shapes.length === 1) return shapes[0];
  const oc = R.getOC();
  const list = (arr) => { const l = new oc.NCollection_List_TopoDS_Shape(); for (const x of arr) l.Append(x.wrapped); return l; };
  const b = new oc.BRepAlgoAPI_Fuse();
  try {
    b.SetArguments(list(shapes.slice(0, 1)));
    b.SetTools(list(shapes.slice(1)));
    b.SetGlue(oc.BOPAlgo_GlueEnum.BOPAlgo_GlueShift);
    b.Build();
    if (!b.IsDone()) throw new Error('The pieces could not be joined');
    b.SimplifyResult(true, true, 0.001);
    return R.cast(b.Shape());
  } finally { b.delete(); }
}

// ------------------------------------------------------------------ thicken
export function thicken(ctx) {
  const f = ctx.f;
  if (!f.faces?.length) throw new Error('Select faces to thicken');
  if (!(f.t > 0)) throw new Error('Thickness must be greater than zero');
  let tool = null;
  const bodies = new Set();
  // --- 0.113.0 c118f --- a surface's picked faces are thickened together (sewn: one wall with no seams between them)
  const grown = (shape) => (f.dir === 'symmetric' ? thickFace(shape, f.t / 2).fuse(thickFace(shape, -f.t / 2)) : thickFace(shape, f.flip ? -f.t : f.t));
  const surf = new Map();
  for (const ref of f.faces) {
    const r = ctx.ref.face(ref);
    if (ctx.state.body(r.bodyId)?.kind === 'surface') { if (!surf.has(r.bodyId)) surf.set(r.bodyId, []); surf.get(r.bodyId).push(r.face.wrapped); continue; }
    bodies.add(r.bodyId);
    const t = grown(r.face);
    tool = tool ? tool.fuse(t) : t;
  }
  for (const faces of surf.values()) {
    for (const piece of sewPieces(faces)) {
      // the side walls come in a piece per face: merged where they lie in one plane (a converted sheet's edges read clean)
      // between two offsets of the surface (its faces' own kinds kept: it converts to sheet metal and lays flat), else
      // the faces thickened one by one
      const span = f.dir === 'symmetric' ? [-f.t / 2, f.t / 2] : f.flip ? [-f.t, 0] : [0, f.t];
      let t = thickShell(piece.shape, span[0], span[1]) || grown(piece.shape);
      try { const c = t.simplify ? t.simplify() : t; if (c && volumeOf(c) > 1e-12) t = c; } catch (e) { if (isFatal(e)) throw e; }
      tool = tool ? tool.fuse(t) : t;
    }
  }
  // --- end 0.113.0 c118f ---
  nameAll(tool, `${f.id}.thicken`);
  const op = f.op || 'new';
  applyOp(ctx, tool, op, op === 'join' ? [...bodies] : f.targets, f.id);
}

export const SHAPE_FEATURES = { pipe, sphere, torus, rib, web, emboss, thicken };
