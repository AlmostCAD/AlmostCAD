// Structural frame features (worker side): insert frame members along lines, and end treatments —
// miter, trim to frame (butt / T joints), trim-extend to a face or plane, notch (cope), lengthen/shorten.
// Sections arrive resolved from the main thread (2D loops in section coordinates + label/weight), so the
// kernel never needs the AISC table.
import { R, V, regionToFace, volumeOf, explodeSolids, bboxOf } from '../occ.js';
import { box, tidy, normalAt } from '../sheet/topo.js';

const DEG = Math.PI / 180;
const vecR = (a) => new R.Vector(a);

// ------------------------------------------------------------------ 2D section placement
/** Transform a 2D loop: mirror x, subtract anchor, rotate by angle (rad), add offset. */
function placeLoop(loop, { mirror = false, anchor = [0, 0], angle = 0, offset = [0, 0] }) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const P = (p) => {
    const x0 = (mirror ? -p[0] : p[0]) - (mirror ? -anchor[0] : anchor[0]);
    const y0 = p[1] - anchor[1];
    return [x0 * c - y0 * s + offset[0], x0 * s + y0 * c + offset[1]];
  };
  const A = (a) => (mirror ? Math.PI - a : a) + angle;
  const out = loop.map((seg) => {
    if (seg.type === 'line') return { type: 'line', a: P(seg.a), b: P(seg.b) };
    const ccw = seg.ccw !== false;
    return { type: 'arc', c: P(seg.c), r: seg.r, a0: A(seg.a0), a1: A(seg.a1), ccw: mirror ? !ccw : ccw };
  });
  return out;
}

/** A 2D point / direction of the section placed like placeLoop places the loops. */
export function placePoint(p, { mirror = false, anchor = [0, 0], angle = 0, offset = [0, 0] }) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const x0 = (mirror ? -p[0] : p[0]) - (mirror ? -anchor[0] : anchor[0]);
  const y0 = p[1] - anchor[1];
  return [x0 * c - y0 * s + offset[0], x0 * s + y0 * c + offset[1]];
}
export function placeDir(d, { mirror = false, angle = 0 }) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const x0 = mirror ? -d[0] : d[0];
  return [x0 * c - d[1] * s, x0 * s + d[1] * c];
}

/** Stadium (slot) loop l long along u, w wide along v, or a circle of diameter d, centred on the origin. */
function punchLoop(pat) {
  const arcSeg = (c, r, a0, a1) => ({ type: 'arc', c, r, a0, a1, ccw: true });
  if (pat.kind === 'hole') return [arcSeg([0, 0], pat.d / 2, 0, Math.PI), arcSeg([0, 0], pat.d / 2, Math.PI, 2 * Math.PI)];
  const r = pat.w / 2, a = Math.max(0, (pat.l - pat.w) / 2);
  return [
    { type: 'line', a: [-a, -r], b: [a, -r] }, arcSeg([a, 0], r, -Math.PI / 2, Math.PI / 2),
    { type: 'line', a: [a, r], b: [-a, r] }, arcSeg([-a, 0], r, Math.PI / 2, 1.5 * Math.PI),
  ];
}

/**
 * Punched back of a strut member (slots or holes at a pitch through the back web), centred on the member length and
 * kept 1/4" from its ends. pat: {kind, w, l | d, pitch, at, dir, t} in section coordinates (at = the back's outside
 * face centre, dir = into the channel).
 */
function punchBack(shape, m, pat, place) {
  const L = memberLength(m);
  const len = pat.kind === 'slot' ? pat.l : pat.d;
  const n = Math.floor((L - 0.5 - len) / pat.pitch + 1e-9) + 1;
  if (!(n >= 1) || !(pat.pitch > 0)) return shape;
  const P = placePoint(pat.at, place), D = placeDir(pat.dir, place);
  const base = V.add(V.add(m.a, V.mul(m.x, P[0])), V.mul(m.y, P[1]));
  const into = V.norm(V.add(V.mul(m.x, D[0]), V.mul(m.y, D[1])));
  const across = V.norm(V.cross(into, m.z));
  const loop = punchLoop(pat);
  const eps = Math.max(pat.t * 0.5, 0.02);
  const tools = [];
  for (let i = 0; i < n; i++) {
    const s = L / 2 + (i - (n - 1) / 2) * pat.pitch;
    const o = V.sub(V.add(base, V.mul(m.z, s)), V.mul(into, eps));
    const face = regionToFace({ outer: loop, holes: [] }, { o, x: m.z, y: across, n: V.cross(m.z, across) });
    tools.push(R.basicFaceExtrusion(face, vecR(V.mul(into, pat.t + 2 * eps))));
  }
  return tidy(shape.cut(tools.length === 1 ? tools[0] : R.makeCompound(tools)));
}

/** Local member frame from a segment and an "up" hint. */
export function memberFrame(a, b, up) {
  const z = V.norm(V.sub(b, a));
  let u = up && V.len(up) > 1e-9 ? V.norm(up) : [0, 0, 1];
  if (V.len(V.cross(u, z)) < 1e-6) u = Math.abs(z[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1];
  const y = V.norm(V.sub(u, V.mul(z, V.dot(u, z))));
  const x = V.cross(y, z);
  return { x, y, z };
}

/** Solid of a member between axial positions s0..s1 (from point a along z). */
function memberSolid(m, s0, s1) {
  const frame = { o: V.add(m.a, V.mul(m.z, s0)), x: m.x, y: m.y, n: m.z };
  const face = regionToFace({ outer: m.loops.outer, holes: m.loops.holes }, frame);
  return R.basicFaceExtrusion(face, vecR(V.mul(m.z, s1 - s0)));
}

const memberLength = (m) => V.dist(m.a, m.b);

/** Big box occupying the half-space dot(p - o, n) >= 0 (n unit). */
function halfSpace(o, n, size) {
  const t1 = V.norm(Math.abs(n[0]) < 0.9 ? V.cross(n, [1, 0, 0]) : V.cross(n, [0, 1, 0]));
  const t2 = V.cross(n, t1);
  const corner = V.add(V.add(o, V.mul(t1, -size / 2)), V.mul(t2, -size / 2));
  return box(corner, t1, t2, n, size, size, size);
}

function memberOf(ctx, id) {
  const rec = ctx.state.body(id) || [...ctx.state.bodies.values()].find((r) => r.id.split('~')[0] === String(id).split('~')[0]);
  if (!rec) throw new Error('A selected frame member no longer exists');
  if (!rec.member) throw new Error('Select frame members (bodies made by Insert Frame)');
  return rec;
}

/** Which end of a member (0 = start a, 1 = end b) is nearer a point. */
const endNear = (m, p) => (V.dist(m.a, p) <= V.dist(m.b, p) ? 0 : 1);

/**
 * Extend a member body past one end by `ext` (adds a prism of the section) so it can then be cut by a plane.
 */
function extendEnd(rec, end, ext) {
  const m = rec.member;
  // grow from the member's CURRENT end (it may already be trimmed, shortened or lengthened)
  const [lo, hi] = axialExtentExact(rec.shape, m);
  const eps = Math.max((hi - lo) * 1e-6, 1e-5);
  const piece = end === 0 ? memberSolid(m, lo - ext, lo + eps) : memberSolid(m, hi - eps, hi + ext);
  return tidy(rec.shape.fuse(piece));
}

/** Cut a member with a plane: keep the side where dot(p - o, keepNormal) >= 0. */
function cutKeep(shape, o, keepNormal, size) {
  const tool = halfSpace(o, V.mul(keepNormal, -1), size);
  return tidy(shape.cut(tool));
}

function sizeOf(...recs) {
  let bb = null;
  for (const r of recs) { const b = bboxOf(r.shape); bb = bb ? { min: b.min.map((v, i) => Math.min(v, bb.min[i])), max: b.max.map((v, i) => Math.max(v, bb.max[i])) } : b; }
  return V.dist(bb.min, bb.max) * 4 + 10;
}

function sectionSpan(m) {
  let r = 0;
  for (const lp of [m.loops.outer, ...m.loops.holes]) for (const s of lp) {
    const pts = s.type === 'line' ? [s.a, s.b] : [[s.c[0] + s.r, s.c[1]], [s.c[0] - s.r, s.c[1]], [s.c[0], s.c[1] + s.r], [s.c[0], s.c[1] - s.r]];
    for (const p of pts) r = Math.max(r, Math.hypot(p[0], p[1]));
  }
  return r;
}

/** Replace a member body after an end treatment, keeping only solids that hold the member axis middle. */
function setMember(ctx, rec, shape) {
  const pieces = explodeSolids(shape);
  let keep = pieces.length === 1 ? pieces[0] : shape;
  if (pieces.length > 1) {
    // keep the largest piece (an end treatment should never split a member)
    let best = null, bv = -1;
    for (const p of pieces) { const v = volumeOf(p); if (v > bv) { bv = v; best = p; } }
    keep = best;
    ctx.warnings.push('An end treatment cut a member into pieces; the largest piece was kept');
  }
  ctx.state.setBody(rec.id, { ...rec, shape: keep });
  ctx.result.modified.push(rec.id);
}

// ------------------------------------------------------------------ insert frame
export function frame(ctx) {
  const f = ctx.f;
  const sec = f.section;
  if (!sec || !sec.outer?.length) throw new Error('Choose a section size');
  const segs = f.segments || [];
  if (!segs.length) throw new Error('Select sketch lines or straight edges for the members');
  const place = f.place || {};
  const loops = {
    outer: placeLoop(sec.outer, { ...place, angle: (place.rotation || 0) * DEG }),
    holes: (sec.holes || []).map((h) => placeLoop(h, { ...place, angle: (place.rotation || 0) * DEG })),
  };
  segs.forEach((sg, k) => {
    let a0 = sg.a, b0 = sg.b;
    if (sg.edge) {
      const r = ctx.ref.edge(sg.edge);
      if (r.edge.geomType !== 'LINE') throw new Error('Frame members need straight edges');
      const sp = r.edge.startPoint, ep = r.edge.endPoint;
      a0 = [sp.x, sp.y, sp.z]; b0 = [ep.x, ep.y, ep.z]; sp.delete?.(); ep.delete?.();
    }
    if (V.dist(a0, b0) < 1e-6) return;
    const fr = memberFrame(a0, b0, sg.up);
    const ext0 = f.ext0 || 0, ext1 = f.ext1 || 0;
    const z = fr.z;
    const a = V.sub(a0, V.mul(z, ext0)), b = V.add(b0, V.mul(z, ext1));
    const m = { a, b, p0: a0, p1: b0, ...fr, loops, label: sec.label, name: sec.name, family: sec.family, wpf: sec.wpf, depth: sec.depth, width: sec.width, place: { rotation: place.rotation || 0, mirror: !!place.mirror, anchor: place.anchor || [0, 0], offset: place.offset || [0, 0] } };
    // the flange and web thickness (an angle's leg's) a beam clamp grips (0.99.0)
    if (sec.tf > 0) { m.tf = sec.tf; m.tw = sec.tw; }
    if (sec.t > 0) m.t = sec.t;
    let shape;
    try { shape = memberSolid(m, 0, memberLength(m)); } catch (e) { throw new Error(`Member ${k + 1}: ${e.message || e}`); }
    if (sec.pattern) {
      try { shape = punchBack(shape, m, sec.pattern, { ...place, angle: (place.rotation || 0) * DEG }); } catch (e) { ctx.warnings.push(`Member ${k + 1}: the punched back could not be cut (${e.message || e})`); }
    }
    const id = `${f.id}_m${k + 1}`;
    ctx.state.setBody(id, {
      shape, kind: 'frame', nameHint: sec.label,
      meta: { frame: { label: sec.label, name: sec.name, family: sec.family, wpf: sec.wpf, a, b, feature: f.id } },
      member: m,
    });
    ctx.result.created.push(id);
  });
  if (!ctx.result.created.length) throw new Error('No members were created (zero-length lines?)');
  applyCorners(ctx, [...ctx.result.created], f.corners || 'none', f.cornerGap || 0);
}

/**
 * Corner treatment of the members of one Insert Frame: where exactly two members share a path end point they are
 * mitered, or butted (the longer — or shorter — member runs through to the other's outside face and the other is
 * trimmed against it). A member end that lands on the middle of another member is butted against it (T joint).
 */
function applyCorners(ctx, ids, mode, gap) {
  if (!mode || mode === 'none' || ids.length < 2) return;
  const rec = (id) => ctx.state.body(id);
  const len = (m) => V.dist(m.p0, m.p1);
  let span = 0;
  for (const id of ids) span = Math.max(span, len(rec(id).member));
  const tol = Math.max(span * 1e-7, 1e-6);
  // path end points shared by members
  const nodes = [];
  ids.forEach((id) => {
    const m = rec(id).member;
    [m.p0, m.p1].forEach((p, end) => {
      let nd = nodes.find((q) => V.dist(q.p, p) < tol);
      if (!nd) { nd = { p, ends: [] }; nodes.push(nd); }
      nd.ends.push({ id, end });
    });
  });
  let crowded = 0, failed = 0;
  const attempt = (fn) => { try { fn(); } catch (e) { failed++; console.warn('[frame corner]', e); } };
  for (const nd of nodes) {
    if (nd.ends.length > 2) { crowded++; continue; }
    if (nd.ends.length === 2) {
      const [e1, e2] = nd.ends;
      if (e1.id === e2.id) continue;
      const A = rec(e1.id), B = rec(e2.id);
      if (V.len(V.cross(A.member.z, B.member.z)) < 1e-6) continue; // collinear: a straight run, nothing to do
      if (mode === 'miter') { attempt(() => miterPair(ctx, A, B, gap)); continue; }
      const aLong = len(A.member) >= len(B.member);
      const runA = mode === 'butt-short' ? !aLong : aLong;
      const [run, runEnd, butt, buttEnd] = runA ? [e1.id, e1.end, e2.id, e2.end] : [e2.id, e2.end, e1.id, e1.end];
      attempt(() => {
        buttTo(ctx, rec(run), rec(butt), 0, 'far', runEnd);
        buttTo(ctx, rec(butt), rec(run), gap, 'near', buttEnd);
      });
      continue;
    }
    // a single end: T joint when it lands inside another member of this frame
    const { id, end } = nd.ends[0];
    for (const other of ids) {
      if (other === id) continue;
      const mo = rec(other).member;
      const L = len(mo);
      const t = V.dot(V.sub(nd.p, mo.p0), V.norm(V.sub(mo.p1, mo.p0)));
      if (t <= tol || t >= L - tol) continue;
      const foot = V.add(mo.p0, V.mul(V.norm(V.sub(mo.p1, mo.p0)), t));
      if (V.dist(foot, nd.p) > tol) continue;
      if (V.len(V.cross(rec(id).member.z, mo.z)) < 1e-6) continue;
      attempt(() => buttTo(ctx, rec(id), rec(other), gap, 'near', end));
      break;
    }
  }
  if (crowded) ctx.warnings.push(`${crowded} corner${crowded > 1 ? 's' : ''} where three or more members meet ${crowded > 1 ? 'were' : 'was'} left square — finish ${crowded > 1 ? 'them' : 'it'} with Miter or Trim to Member`);
  if (failed) ctx.warnings.push(`${failed} corner treatment${failed > 1 ? 's' : ''} could not be applied`);
}

// ------------------------------------------------------------------ miter
export function frameMiter(ctx) {
  const f = ctx.f;
  const ids = f.members || [];
  if (ids.length !== 2) throw new Error('Select two members that meet at a corner');
  miterPair(ctx, memberOf(ctx, ids[0]), memberOf(ctx, ids[1]), f.gap);
}

/** Miter the corner of two members on the bisector plane (gap split evenly between them). */
function miterPair(ctx, A, B, gap0) {
  const ma = A.member, mb = B.member;
  // corner = closest approach of the two axes
  const C = axesCorner(ma, mb);
  if (!C) throw new Error('The members are parallel; there is no corner to miter');
  const ea = endNear(ma, C), eb = endNear(mb, C);
  const away = (m, e) => V.norm(V.sub(e === 0 ? m.b : m.a, e === 0 ? m.a : m.b));
  const uA = away(ma, ea), uB = away(mb, eb);
  let n = V.sub(uA, uB);
  if (V.len(n) < 1e-9) throw new Error('The members are collinear');
  n = V.norm(n);
  const gap = Math.max(gap0 || 0, 0);
  const size = sizeOf(A, B);
  const ext = (sectionSpan(ma) + sectionSpan(mb)) * 3 + 1;
  let sa = extendEnd(A, ea, ext), sb = extendEnd(B, eb, ext);
  sa = cutKeep(sa, V.add(C, V.mul(n, gap / 2)), n, size);
  sb = cutKeep(sb, V.add(C, V.mul(n, -gap / 2)), V.mul(n, -1), size);
  setMember(ctx, A, sa);
  setMember(ctx, B, sb);
}

/** Closest point between two member axes (midpoint of the common perpendicular). */
function axesCorner(ma, mb) {
  const d1 = ma.z, d2 = mb.z;
  const r = V.sub(ma.a, mb.a);
  const a = V.dot(d1, d1), b = V.dot(d1, d2), c = V.dot(d2, d2), d = V.dot(d1, r), e = V.dot(d2, r);
  const den = a * c - b * b;
  if (Math.abs(den) < 1e-12) return null;
  const s = (b * e - c * d) / den, t = (a * e - b * d) / den;
  const p1 = V.add(ma.a, V.mul(d1, s)), p2 = V.add(mb.a, V.mul(d2, t));
  return V.mul(V.add(p1, p2), 0.5);
}

// ------------------------------------------------------------------ trim to frame (butt / T joint)
/** Trim or extend each member's end nearest the target so it butts against the target's face (gap = space left). */
export function frameTrimTo(ctx) {
  const f = ctx.f;
  const target = memberOf(ctx, f.target);
  for (const id of f.members || []) buttTo(ctx, memberOf(ctx, id), target, f.gap, 'near');
}

/**
 * Trim/extend A's end (nearest the target, or `endHint`) to a face of the target member:
 * side 'near' = the face A runs into (butt joint, `gap` left between), 'far' = the target's outside face
 * (A runs through the corner, flush with the target's back).
 */
function buttTo(ctx, A, target, gap0, side = 'near', endHint = null) {
  const ma = A.member, mb = target.member;
  const gap = side === 'near' ? Math.max(gap0 || 0, 0) : 0;
  const C = axesCorner(ma, mb) || ma.b;
  const ea = endHint ?? endNear(ma, C);
  // direction A travels toward the target at that end
  const dA = ea === 0 ? V.mul(ma.z, -1) : ma.z;
  // target face: local +-x / +-y of the target, the one facing back toward A (near) or away from it (far)
  const cands = [mb.x, V.mul(mb.x, -1), mb.y, V.mul(mb.y, -1)];
  let nB = cands[0], best = side === 'near' ? Infinity : -Infinity;
  for (const c of cands) { const d = V.dot(c, dA); if (side === 'near' ? d < best : d > best) { best = d; nB = c; } }
  // the target's section extent along nB (local 2D)
  const lx = V.dot(nB, mb.x), ly = V.dot(nB, mb.y);
  let ext = -Infinity;
  for (const s of mb.loops.outer) for (const p of (s.type === 'line' ? [s.a, s.b] : arcExtremes(s))) ext = Math.max(ext, p[0] * lx + p[1] * ly);
  // plane through the target's axis offset by the extent (+gap); keep the side toward A
  const proj = V.add(mb.a, V.mul(mb.z, V.dot(V.sub(C, mb.a), mb.z)));
  const Q = V.add(proj, V.mul(nB, ext + gap));
  const keepN = side === 'near' ? nB : V.mul(nB, -1);
  const size = sizeOf(A, target);
  const extLen = sectionSpan(mb) * 3 + V.dist(C, ea === 0 ? ma.a : ma.b) + 1;
  let s = extendEnd(A, ea, extLen);
  s = cutKeep(s, Q, keepN, size);
  setMember(ctx, A, s);
}

function arcExtremes(s) {
  const out = [];
  const sw = s.a1 - s.a0;
  const n = 16;
  for (let i = 0; i <= n; i++) { const a = s.a0 + sw * i / n; out.push([s.c[0] + s.r * Math.cos(a), s.c[1] + s.r * Math.sin(a)]); }
  return out;
}

// ------------------------------------------------------------------ trim / extend to face or plane
export function frameTrimFace(ctx) {
  const f = ctx.f;
  let o, n;
  if (f.plane) { const fr = ctx.ref.plane(f.plane); o = fr.o; n = V.norm(fr.n); }
  else if (f.face) {
    const r = ctx.ref.face(f.face);
    if (r.face.geomType !== 'PLANE') throw new Error('Select a planar face or a plane');
    const c = r.face.center; o = [c.x, c.y, c.z]; c.delete?.();
    n = normalAt(r.face, o);
  } else throw new Error('Select the face or plane to trim to');
  const off = f.offset || 0;
  for (const id of f.members || []) {
    const A = memberOf(ctx, id);
    const m = A.member;
    // end nearest the plane (by signed distance of the end points)
    const da = V.dot(V.sub(m.a, o), n), db = V.dot(V.sub(m.b, o), n);
    const end = Math.abs(da) <= Math.abs(db) ? 0 : 1;
    const other = end === 0 ? m.b : m.a;
    // keep the side of the plane where the member's far end is
    const side = Math.sign(V.dot(V.sub(other, o), n)) || 1;
    const keepN = V.mul(n, side);
    const Q = V.add(o, V.mul(keepN, off));
    const cosA = Math.abs(V.dot(m.z, n));
    if (cosA < 1e-6) throw new Error('A member runs parallel to the trim plane');
    const reach = Math.abs(end === 0 ? da : db) / cosA + sectionSpan(m) * 3 / cosA + 1;
    let s = extendEnd(A, end, reach);
    s = cutKeep(s, Q, keepN, sizeOf(A) + reach * 4);
    setMember(ctx, A, s);
  }
}

// ------------------------------------------------------------------ notch (cope)
export function frameNotch(ctx) {
  const f = ctx.f;
  const tool = memberOf(ctx, f.tool);
  const mt = tool.member;
  const clr = Math.max(f.clearance || 0, 0);
  let cutter;
  if (f.shape === 'profile' && clr < 1e-9) cutter = tool.shape;
  else {
    // bounding rectangle of the notching member's section, grown by the clearance, along its full axis
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of mt.loops.outer) for (const p of (s.type === 'line' ? [s.a, s.b] : arcExtremes(s))) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const L = memberLength(mt);
    const o = V.add(V.add(V.add(mt.a, V.mul(mt.x, x0 - clr)), V.mul(mt.y, y0 - clr)), V.mul(mt.z, -10));
    cutter = box(o, mt.x, mt.y, mt.z, x1 - x0 + 2 * clr, y1 - y0 + 2 * clr, L + 20);
  }
  for (const id of f.members || []) {
    const A = memberOf(ctx, id);
    if (A.id === tool.id) continue;
    setMember(ctx, A, tidy(A.shape.cut(cutter)));
  }
}

// ------------------------------------------------------------------ lengthen / shorten
/**
 * Lengthen (d > 0) or shorten (d < 0) members at an end. The end treatment zone (miter, angled trim, cope...) is
 * kept: the member is split just inboard of it, the end piece moves along the axis, and the gap is filled with the
 * section (or the slab of length |d| is removed).
 */
export function frameLength(ctx) {
  const f = ctx.f;
  const d = f.distance || 0;
  if (Math.abs(d) < 1e-12) throw new Error('Enter a distance (negative shortens)');
  for (const item of f.members || []) {
    const id = typeof item === 'string' ? item : item.body;
    const A = memberOf(ctx, id);
    const m = A.member;
    const ends = f.end === 'both' ? [0, 1] : f.end === 'start' ? [0] : f.end === 'end' ? [1] : [item.p ? endNear(m, item.p) : 1];
    let s = A.shape;
    for (const e of ends) s = moveEnd(s, m, e, d, sizeOf(A) + Math.abs(d) * 4);
    setMember(ctx, A, s);
  }
}

/** Axial range [min, max] of a face's boundary (sampled) relative to the member start. */
function faceAxialRange(fc, m) {
  let lo = Infinity, hi = -Infinity;
  for (const e of fc.edges) {
    const n = e.geomType === 'LINE' ? 1 : 12;
    for (let i = 0; i <= n; i++) { const p = e.pointAt(i / n); const v = V.dot(V.sub([p.x, p.y, p.z], m.a), m.z); p.delete?.(); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    e.delete?.();
  }
  return [lo, hi];
}

/**
 * Where the treatment zone at an end begins: the inboard-most point of the faces that touch that end but do not
 * run the whole member (end faces, miter faces, cope floors and walls).
 */
function endZone(shape, m, end, lo, hi) {
  const tol = Math.max((hi - lo) * 1e-6, 1e-6);
  let z = end === 1 ? hi : lo;
  for (const fc of shape.faces) {
    try {
      const [a, b] = faceAxialRange(fc, m);
      if (end === 1 && b >= hi - tol && a > lo + tol) z = Math.min(z, a);
      if (end === 0 && a <= lo + tol && b < hi - tol) z = Math.max(z, b);
    } finally { fc.delete?.(); }
  }
  return z;
}

function moveEnd(shape, m, end, d, size) {
  const [lo, hi] = axialExtentExact(shape, m);
  const L = hi - lo;
  const margin = Math.min(0.03, L * 0.01);
  let zs = endZone(shape, m, end, lo, hi);
  zs = end === 1 ? zs - margin : zs + margin;
  if (end === 1 ? zs <= lo + margin : zs >= hi - margin) zs = (lo + hi) / 2; // the zone covers the member: split mid-length
  const out = end === 1 ? m.z : V.mul(m.z, -1); // outward along the axis at this end
  const P = V.add(m.a, V.mul(m.z, zs));
  const inboard = cutKeep(shape, P, V.mul(out, -1), size);
  const tip = cutKeep(shape, P, out, size);
  if (d < 0) {
    const room = end === 1 ? zs - lo : hi - zs;
    if (-d >= room - 1e-9) throw new Error(`Shortening by ${(-d).toFixed(3)} in would remove the whole member`);
    const kept = cutKeep(inboard, V.add(P, V.mul(out, d)), V.mul(out, -1), size);
    const moved = tip.clone().translate(...V.mul(out, d));
    return tidy(kept.fuse(moved));
  }
  const fill = end === 1 ? memberSolid(m, zs, zs + d) : memberSolid(m, zs - d, zs);
  const moved = tip.clone().translate(...V.mul(out, d));
  return tidy(inboard.fuse(fill).fuse(moved));
}

// ------------------------------------------------------------------ plates: base plate / end cap, gusset
const STEEL_LB_IN3 = 0.2836;
const plateLabel = (t, w, l) => `PL ${fmtIn(t)} x ${fmtIn(Math.min(w, l))} x ${fmtIn(Math.max(w, l))}`;
function fmtIn(x) {
  const n16 = Math.round(x * 16);
  if (Math.abs(n16 / 16 - x) > 1e-4) return String(+x.toFixed(3));
  const whole = Math.floor(n16 / 16); let num = n16 % 16, den = 16;
  while (num && num % 2 === 0) { num /= 2; den /= 2; }
  return num ? (whole ? `${whole}-${num}/${den}` : `${num}/${den}`) : String(whole);
}

/** Base plate / end cap on a member end: rectangle w x l, thickness t, optional bolt holes. */
export function framePlate(ctx) {
  const f = ctx.f;
  const A = memberOf(ctx, f.member);
  const m = A.member;
  const end = f.end === 0 || f.end === 1 ? f.end : (f.pick ? endNear(m, f.pick) : 0);
  const [lo, hi] = axialExtentExact(A.shape, m);
  const t = f.t, w = f.w, l = f.l;
  if (!(t > 0 && w > 0 && l > 0)) throw new Error('Plate width, length and thickness must be positive');
  const gap = f.gap || 0;
  // outward axis at that end, plate starts at the member end face
  const out = end === 0 ? V.mul(m.z, -1) : m.z;
  const base = V.add(m.a, V.mul(m.z, end === 0 ? lo - gap : hi + gap));
  const inset = f.inset ?? 0; // cap inset into the member end (0 = outside)
  const o0 = V.add(base, V.mul(out, -inset));
  const rot = (f.rotation || 0) * DEG;
  const ux = V.add(V.mul(m.x, Math.cos(rot)), V.mul(m.y, Math.sin(rot)));
  const uy = V.cross(out, ux);
  const corner = V.add(V.add(o0, V.mul(ux, -w / 2)), V.mul(uy, -l / 2));
  let plate = box(corner, ux, uy, out, w, l, t);
  const holes = f.holes || {};
  const n = holes.count || 0;
  if (n > 0 && holes.dia > 0) {
    const e = holes.edge ?? 1;
    const pts = n === 1 ? [[0, 0]] : n === 2 ? [[-(w / 2 - e), 0], [w / 2 - e, 0]] : [[-(w / 2 - e), -(l / 2 - e)], [w / 2 - e, -(l / 2 - e)], [w / 2 - e, l / 2 - e], [-(w / 2 - e), l / 2 - e]];
    for (const [px, py] of pts) {
      const c = V.add(V.add(V.add(o0, V.mul(ux, px)), V.mul(uy, py)), V.mul(out, -t));
      plate = plate.cut(R.makeCylinder(holes.dia / 2, t * 3, c, out));
    }
  }
  const id = `${f.id}_p`;
  const label = plateLabel(t, w, l);
  ctx.state.setBody(id, { shape: tidy(plate), kind: 'frame', nameHint: label, meta: { plate: { label, t, w, l, kind: 'plate' } }, plate: { label, t, w, l, volume: volumeOf(plate) } });
  ctx.result.created.push(id);
}

/** Triangular gusset in the inside corner of two members, centered on the plane of their axes. */
export function frameGusset(ctx) {
  const f = ctx.f;
  const ids = f.members || [];
  if (ids.length !== 2) throw new Error('Select the two members of the corner');
  const A = memberOf(ctx, ids[0]), B = memberOf(ctx, ids[1]);
  const ma = A.member, mb = B.member;
  const C = axesCorner(ma, mb);
  if (!C) throw new Error('The members are parallel');
  const ea = endNear(ma, C), eb = endNear(mb, C);
  const uA = V.norm(V.sub(ea === 0 ? ma.b : ma.a, ea === 0 ? ma.a : ma.b));
  const uB = V.norm(V.sub(eb === 0 ? mb.b : mb.a, eb === 0 ? mb.a : mb.b));
  const nP = V.norm(V.cross(uA, uB));
  if (V.len(V.cross(uA, uB)) < 1e-6) throw new Error('The members are collinear');
  // half-depth of each member toward the inside of the corner (in the plane of the axes)
  const inA = V.norm(V.sub(uB, V.mul(uA, V.dot(uB, uA)))), inB = V.norm(V.sub(uA, V.mul(uB, V.dot(uA, uB))));
  const half = (m, dir) => { const lx = V.dot(dir, m.x), ly = V.dot(dir, m.y); let e = 0; for (const sg of m.loops.outer) for (const p of (sg.type === 'line' ? [sg.a, sg.b] : arcExtremes(sg))) e = Math.max(e, p[0] * lx + p[1] * ly); return e; };
  const hA = half(ma, inA), hB = half(mb, inB);
  // inner corner: offset from C into the corner by both members' faces
  const sinT = V.len(V.cross(uA, uB));
  const P = V.add(V.add(C, V.mul(uA, hB / sinT)), V.mul(uB, hA / sinT));
  const d1 = f.d1, d2 = f.d2 ?? f.d1, t = f.t;
  if (!(d1 > 0 && d2 > 0 && t > 0)) throw new Error('Gusset legs and thickness must be positive');
  const off = (f.offset || 0) - t / 2;
  const q = (p) => V.add(p, V.mul(nP, off));
  const P1 = V.add(P, V.mul(uA, d1)), P2 = V.add(P, V.mul(uB, d2));
  const clip = Math.max(f.clip || 0, 0);
  let face;
  if (clip > 0) {
    const Pa = V.add(P, V.mul(uA, clip)), Pb = V.add(P, V.mul(uB, clip));
    face = R.makePolygon([q(Pa), q(P1), q(P2), q(Pb)]);
  } else face = R.makePolygon([q(P), q(P1), q(P2)]);
  const g = R.basicFaceExtrusion(face, vecR(V.mul(nP, t)));
  const id = `${f.id}_g`;
  const label = `${plateLabel(t, d1, d2)} (gusset)`;
  ctx.state.setBody(id, { shape: g, kind: 'frame', nameHint: 'Gusset', meta: { plate: { label, t, w: d1, l: d2, kind: 'gusset' } }, plate: { label, t, w: d1, l: d2, volume: volumeOf(g) } });
  ctx.result.created.push(id);
}

// ------------------------------------------------------------------ cut list data
/**
 * Cut list rows for frame members: long-point length along the member axis and end cut angles
 * (0 = square; measured between the end face normal and the axis).
 */
export function cutListRows(state) {
  const rows = [];
  for (const rec of state.bodies.values()) {
    const m = rec.member;
    if (!m || rec.gone) continue; // (a component's history only its linked copies show is no part to cut)
    const [lo, hi] = axialExtentExact(rec.shape, m);
    const angles = endAngles(rec.shape, m, lo, hi);
    const L = hi - lo;
    rows.push({ bodyId: rec.id, kind: 'member', label: m.label, name: m.name, family: m.family, wpf: m.wpf, length: L, angle0: angles[0], angle1: angles[1], weight: (m.wpf || 0) * L / 12 });
  }
  for (const rec of state.bodies.values()) {
    const p = rec.plate;
    if (!p || rec.gone) continue;
    rows.push({ bodyId: rec.id, kind: 'plate', label: p.label, family: 'PL', length: Math.max(p.w, p.l), width: Math.min(p.w, p.l), t: p.t, angle0: 0, angle1: 0, weight: volumeOf(rec.shape) * STEEL_LB_IN3 });
  }
  return rows;
}

function axialExtentExact(shape, m) {
  let lo = Infinity, hi = -Infinity;
  for (const e of shape.edges) {
    const t = e.geomType;
    const n = t === 'LINE' ? 1 : 16;
    for (let i = 0; i <= n; i++) { const p = e.pointAt(i / n); const v = V.dot(V.sub([p.x, p.y, p.z], m.a), m.z); p.delete?.(); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    e.delete?.();
  }
  return [lo, hi];
}

function endAngles(shape, m, lo, hi) {
  const tol = Math.max((hi - lo) * 1e-6, 1e-6);
  const best = [{ a: -1, ang: 0 }, { a: -1, ang: 0 }];
  for (const fc of shape.faces) {
    try {
      if (fc.geomType !== 'PLANE') continue;
      const c = fc.center; const cp = [c.x, c.y, c.z]; c.delete?.();
      const nn = normalAt(fc, cp);
      const cz = Math.abs(V.dot(nn, m.z));
      if (cz < 1e-3) continue; // faces along the member (sides, notch floors)
      let fmin = Infinity, fmax = -Infinity;
      for (const e of fc.edges) {
        for (const q of [e.startPoint, e.endPoint]) { const v = V.dot(V.sub([q.x, q.y, q.z], m.a), m.z); q.delete?.(); fmin = Math.min(fmin, v); fmax = Math.max(fmax, v); }
        e.delete?.();
      }
      let area = 0;
      try { const p = R.measureShapeSurfaceProperties(fc); area = p.area; p.delete?.(); } catch { /* */ }
      const ang = Math.round((Math.acos(Math.min(1, cz)) / DEG) * 100) / 100;
      if (fmin <= lo + tol && area > best[0].a) best[0] = { a: area, ang };
      if (fmax >= hi - tol && area > best[1].a) best[1] = { a: area, ang };
    } finally { fc.delete?.(); }
  }
  return [best[0].ang, best[1].ang];
}

export const FRAME_FEATURES = { frame, frameMiter, frameTrimTo, frameTrimFace, frameNotch, frameLength, framePlate, frameGusset };
