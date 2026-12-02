// Fillet and chamfer (worker side). The fillet takes these radius types: Constant, Chord Length (the distance across
// the fillet from face to face, turned into a radius from the angle between the faces at the edge) and Variable (a
// Start and an End Radius and points along the edge, each with its own radius and position). When OpenCascade refuses,
// the picked edges that made it refuse are found by building them again (each by itself, then the rest together; in
// halves among many; capped in tries and time: radiuslaw.js findFaulty), said in words ("These 2 edges can't take a
// 1/2" fillet: the radius is bigger than the faces beside them allow") and handed back (error.faulty: the body and the
// edge's index), so the dialog lights them up and keeps the rest of the selection. The pure part is radiuslaw.js.
//
// Two things here follow occt-wasm by Andy Mai (MIT OR Apache-2.0; the notice is in src/kernel/THIRD-PARTY.txt), ported
// from its C++ facade to replicad: the edges that lie on the contours BRepFilletAPI_MakeFillet names as faulty
// (NbFaultyContours / FaultyContour / Contour, commit 6971483), and a variable radius laid on per contour of
// tangent-continuous edges, with a radius of 0 only where an open contour ends (commit 35f6db9). occt-wasm sets each
// edge's radii with SetRadius(first, last, contour, edge); here a contour takes one law with Add(UandR, edge), which
// this OpenCascade build lays over the whole contour as its documentation says (a SetRadius law with edge index 0 came
// out wrong on a straight edge and invalid on a chain), and a ramp on a closed contour is refused in words (Add(R1, R2)
// keeps R1 all the way round a closed edge).
import { R, isFatal, isValidShape, cleanedCopy, solidsOf } from '../occ.js';
import { faultWords, variableLaw, findFaulty, FAULT_MS } from '../radiuslaw.js';
import { recordFromEdges, faceIndex } from '../history.js';

export { sizeWords, sizeOf, faultWords, variableLaw, findFaulty, FAULT_TRIES, SINGLES, ALONE_TRIES, FAULT_MS } from '../radiuslaw.js';

const SAMPLES = 8;  // the chord length's angle between the faces is read at SAMPLES + 1 points of each edge (ends included)

/** An error that names the picked edges it is about (the dialog lights them up): faulty = [{ body, i }]. */
export function faultError(message, faulty, fault) {
  return Object.assign(new Error(message), { faulty, ...(fault ? { fault } : {}) });
}

// ------------------------------------------------------------------ contours
const oc = () => R.getOC();
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len3 = (a) => Math.hypot(a[0], a[1], a[2]);

/**
 * The contours OpenCascade makes of the picked edges (a contour = a chain of edges that run smoothly into each other;
 * picking one edge of the chain fillets all of it): for each, the picks in it (their first one - in the body's edge
 * order - starts it), whether it is closed, its length, and its edges in order with their direction along it (replicad
 * edges the caller frees: freeContours). picks: [{ edge, k }] in the body's edge order. Add(E) only: no fillet is built.
 */
export function contoursOf(shape, picks) {
  const O = oc();
  const mk = new O.BRepFilletAPI_MakeFillet(shape.wrapped, O.ChFi3d_FilletShape.ChFi3d_Rational);
  try {
    for (const p of picks) if (mk.Contour(p.edge.wrapped) === 0) mk.Add(p.edge.wrapped);
    const out = [];
    for (let ic = 1; ic <= mk.NbContours(); ic++) {
      const members = picks.filter((p) => mk.Contour(p.edge.wrapped) === ic);
      const edges = [];
      for (let j = 1; j <= mk.NbEdges(ic); j++) {
        // cast takes its own handle on the edge: the one the maker handed over is freed at once
        const te = mk.Edge(ic, j);
        const reversed = te.Orientation() === O.TopAbs_Orientation.TopAbs_REVERSED;
        edges.push({ edge: R.cast(te), reversed });
        te.delete();
      }
      out.push({ ic, picks: members, first: members[0], closed: mk.Closed(ic), length: mk.Length(ic), edges });
    }
    return out;
  } finally { mk.delete(); }
}

/** Free the edges contoursOf handed out. */
export function freeContours(cs) {
  for (const c of cs) for (const e of c.edges) e.edge.delete?.();
}

/** Points along a contour from its start to its end (each edge sampled along its direction in the contour). */
export function contourPolyline(c, perEdge = 16) {
  const pts = [];
  for (const { edge, reversed } of c.edges) {
    const n = edge.geomType === 'LINE' ? 1 : perEdge;
    for (let s = 0; s <= n; s++) {
      const t = reversed ? 1 - s / n : s / n;
      const p = edge.pointAt(t);
      const q = [p.x, p.y, p.z];
      p.delete?.();
      if (!pts.length || len3(sub3(q, pts[pts.length - 1])) > 1e-9) pts.push(q);
    }
  }
  return pts;
}

/** The faces of the shape an edge joins (two; one for a seam), from the shape's face list (made once per contour). */
function facesOfEdge(faces, edge) {
  return faces.filter((f) => f.edges.some((e) => { const same = e.isSame(edge); e.delete?.(); return same; }));
}

/**
 * Chord Length: the radius along a contour that gives the chord c (the straight distance across the fillet from one
 * face to the other). The fillet's arc turns through the angle phi between the faces' outward normals, so the chord is
 * 2 r sin(phi / 2): the angle is read where each edge's faces meet, at points along it. A number when it is the same
 * all along (flat faces at a fixed angle: a box's edge, phi 90 degrees, r = c / sqrt 2), else a law [[u, r]...].
 */
export function chordRadius(shape, c, contour) {
  const faces = shape.faces;
  try {
    const at = [];
    let acc = 0;
    for (const { edge, reversed } of contour.edges) {
      const L = edge.length;
      const fs = facesOfEdge(faces, edge);
      if (fs.length < 2) throw new Error('A picked edge is a seam of one face: there is no angle to work a chord length from');
      for (let s = 0; s <= SAMPLES; s++) {
        const t = s / SAMPLES;
        const p = edge.pointAt(reversed ? 1 - t : t);
        const n1 = fs[0].normalAt(p), n2 = fs[1].normalAt(p);
        const dot = Math.max(-1, Math.min(1, (n1.x * n2.x + n1.y * n2.y + n1.z * n2.z) / ((len3([n1.x, n1.y, n1.z]) * len3([n2.x, n2.y, n2.z])) || 1)));
        n1.delete?.(); n2.delete?.(); p.delete?.();
        const phi = Math.acos(dot);
        if (phi < 1e-3) throw new Error('The faces at a picked edge run smoothly into each other: there is no corner for a chord length');
        at.push([(acc + t * L) / (contour.length || 1), c / (2 * Math.sin(phi / 2))]);
      }
      acc += L;
    }
    const rs = at.map((x) => x[1]);
    const lo = Math.min(...rs), hi = Math.max(...rs);
    if (hi - lo <= 1e-9 * Math.max(1, hi)) return (lo + hi) / 2;
    // the law: one point per abscissa (an edge's end is the next one's start), in order along the contour
    const law = [];
    for (const [u, r] of at.sort((a, b) => a[0] - b[0])) if (!law.length || u - law[law.length - 1][0] > 1e-9) law.push([Math.min(1, Math.max(0, u)), r]);
    law[0][0] = 0; law[law.length - 1][0] = 1;
    return law;
  } finally { faces.forEach((f) => f.delete?.()); }
}

function lawArray(law) {
  const arr = new (oc().NCollection_Array1_gp_Pnt2d)(1, law.length);
  law.forEach(([u, r], k) => { const q = new (oc().gp_Pnt2d)(u, r); arr.SetValue(k + 1, q); q.delete(); });
  return arr;
}

// ------------------------------------------------------------------ one try
/** OpenCascade's message for an exception it threw (console only: it is code, not words for the user). */
function occWhy(e) {
  try { const m = oc().getExceptionMessage?.(e); return Array.isArray(m) ? m.join(' ') : String(m); } catch { return String(e?.message || e); }
}

/** A result that is a body the program can go on with: valid (or valid once its loose internal edges are cleaned) and a solid. */
function goodResult(shape, checkValid) {
  const solids = solidsOf(shape) || [];
  const n = solids.length;
  for (const s of solids) s.delete?.();   // (new wrappers over the shape's own solids)
  if (!n) return false;
  if (!checkValid) return true;
  if (isValidShape(shape)) return true;
  const clean = cleanedCopy(shape);
  if (clean) { clean.delete?.(); return true; }
  return false;
}

/**
 * Build the fillet (spec.op 'fillet') or chamfer of some picked edges of one body: { ok, shape } or { ok: false,
 * faulty: [k] (the picks on the contours OpenCascade named as failed), why }. A constant fillet adds each picked edge
 * with its radius in the body's edge order (as replicad's fillet does: the golden parts come out the same); chord
 * length and variable fillets give each contour its radius (a number or a law) on its first pick. checkValid: the body
 * was valid before, so a result OpenCascade calls done but that is not a valid solid failed too (12 box edges at 3/4 on
 * a 1 in tall box came out done, invalid and bigger than the box).
 */
/** Every edge a fillet / chamfer maker rounds (the picked ones and those tangent to them), as owned raw edges. */
function contourEdges(mk) {
  const out = [];
  for (let ic = 1; ic <= mk.NbContours(); ic++) for (let j = 1; j <= mk.NbEdges(ic); j++) out.push(mk.Edge(ic, j));
  return out;
}

export function buildEdges(shape, picks, spec, checkValid, record = false) {
  if (spec.op === 'chamfer') {
    // replicad's chamfer made here (BRepFilletAPI_MakeChamfer, the picked edges added with the distance in the body's
    // edge order) so the step's journal hears which flat each edge became (0.103.0)
    const keys = new Set(picks.map((p) => p.edge.hashCode));
    const set = picks.map((p) => p.edge);
    const O = oc();
    const mk = new O.BRepFilletAPI_MakeChamfer(shape.wrapped);
    const all = faceIndex(shape.wrapped, 'EDGE');
    const held = [];
    let out = null;
    try {
      let n = 0;
      for (const e of all.list) {
        const w = new R.Edge(R.downcast(e));
        if (keys.has(w.hashCode) && set.some((x) => x.isSame(w))) { mk.Add(spec.d, w.wrapped); n++; }
        held.push(w);
      }
      if (!n) throw new Error('Could not chamfer, no edge was selected');
      const raw = mk.Shape();
      if (record) { const ce = contourEdges(mk); recordFromEdges(mk, shape.wrapped, raw, ce, 'c'); for (const e of ce) e.delete(); }
      out = R.cast(raw);
      raw.delete();
      if (!R.isShape3D(out)) throw new Error('Could not chamfer as a 3d shape');
    } catch (e) {
      if (isFatal(e)) throw e;
      out?.delete?.();
      return { ok: false, faulty: [], why: occWhy(e) };
    } finally { mk.delete(); all.free(); for (const w of held) w.delete?.(); }
    if (!goodResult(out, checkValid)) { out.delete?.(); return { ok: false, faulty: [], why: 'not a valid solid' }; }
    return { ok: true, shape: out };
  }
  const O = oc();
  const mk = new O.BRepFilletAPI_MakeFillet(shape.wrapped, O.ChFi3d_FilletShape.ChFi3d_Rational);
  const laws = [];
  try {
    if (spec.kind === 'chord' || spec.kind === 'variable') {
      const law = spec.kind === 'variable' ? variableLaw(spec) : null;
      const cs = contoursOf(shape, picks);
      try {
        for (const c of cs) {
          const rad = spec.kind === 'chord' ? chordRadius(shape, spec.c, c) : law;
          if (typeof rad === 'number') mk.Add(rad, c.first.edge.wrapped);
          else { const arr = lawArray(rad); laws.push(arr); mk.Add(arr, c.first.edge.wrapped); }
        }
      } finally { freeContours(cs); }
    } else {
      for (const p of picks) mk.Add(spec.r, p.edge.wrapped);
    }
    try { mk.Build(); } catch (e) {
      if (isFatal(e)) throw e;
      return { ok: false, faulty: [], why: occWhy(e) };
    }
    if (!mk.IsDone()) {
      // the contours OpenCascade could not build, and the picks on them (occt-wasm 6971483)
      const bad = new Set();
      for (let k = 1; k <= mk.NbFaultyContours(); k++) bad.add(mk.FaultyContour(k));
      return { ok: false, faulty: picks.filter((p) => bad.has(mk.Contour(p.edge.wrapped))).map((p) => p.k), why: 'not done' };
    }
    let out;
    try {
      const raw = mk.Shape();
      // (0.103.0) each round named for the edge it replaced: "<step>.f(<face a>|<face b>)"
      if (record) { const ce = contourEdges(mk); recordFromEdges(mk, shape.wrapped, raw, ce, 'f'); for (const e of ce) e.delete(); }
      out = R.cast(raw);
      raw.delete(); // cast took its own handle
    } catch (e) { if (isFatal(e)) throw e; return { ok: false, faulty: [], why: occWhy(e) }; }
    if (!goodResult(out, checkValid)) { out.delete?.(); return { ok: false, faulty: [], why: 'not a valid solid' }; }
    return { ok: true, shape: out };
  } finally {
    mk.delete();
    for (const a of laws) a.delete();
  }
}

// ------------------------------------------------------------------ the feature
/**
 * Fillet or chamfer the picked edges of every body they are on. A body OpenCascade refuses is worked out edge by edge
 * (findFaulty), and the feature fails with words naming how many edges cannot take it and why, carrying the edges
 * (faultError: { body, i } = the body and the edge's index in it before this step, what the dialog lights up).
 * groups: Map(bodyId -> [{ edge, i }]) from the references; spec: { op, kind, r, r2, points, c, d }.
 */
export function filletBodies(ctx, groups, spec) {
  const fails = [];   // { body, i } of the edges found to break it
  const done = [];
  let alone = 0, together = 0, unchecked = 0, lost = false;
  const until = performance.now() + FAULT_MS;
  for (const [bid, list] of groups) {
    const rec = ctx.state.body(bid);
    // in the body's edge order (as replicad adds them); k = the pick's place in that list
    const picks = [...list].sort((a, b) => a.i - b.i).map((p, k) => ({ edge: p.edge, i: p.i, k }));
    let checkValid = true;
    try { checkValid = isValidShape(rec.shape); } catch (e) { if (isFatal(e)) throw e; checkValid = false; }
    if (spec.kind === 'variable' && spec.op !== 'chamfer') closedCheck(rec.shape, picks, variableLaw(spec), bid);
    const first = buildEdges(rec.shape, picks, spec, checkValid, true);
    if (first.ok) { done.push([bid, rec, first.shape]); continue; }
    const tryList = (ks) => {
      const r = buildEdges(rec.shape, ks.map((k) => picks[k]), spec, checkValid);
      if (r.ok) r.shape.delete?.();
      return r.ok;
    };
    const found = findFaulty(picks.length, tryList, { hint: first.faulty, until });
    // does each fail by itself (too big for its faces) or only with the others (they run into each other)? One not
    // built by itself (past the budget) takes the reason most of the others had
    const why = found.bad.map((k) => found.alone.get(k));
    const most = why.filter((x) => x === true).length >= why.filter((x) => x === false).length;
    for (const [n, k] of found.bad.entries()) {
      if (why[n] ?? most) alone++; else together++;
      fails.push({ body: bid, i: picks[k].i });
    }
    unchecked += found.unknown.length;
    // the tries ran out before an edge was found: said plainly, nothing lit
    if (!found.bad.length) lost = true;
  }
  if (fails.length || lost) {
    for (const [, , s] of done) s.delete?.();
    const plain = spec.op === 'chamfer' ? 'Chamfer failed (distance too large?)' : 'Fillet failed (radius too large?)';
    const more = fails.length && unchecked ? ` (${unchecked === 1 ? '1 more edge was' : `${unchecked} more edges were`} not checked)` : '';
    // (fault: what the words were made from, so the app can say the size in its own length format)
    const fault = fails.length ? { spec: { op: spec.op, kind: spec.kind, r: spec.r, r2: spec.r2, c: spec.c, d: spec.d, points: (spec.points || []).map((p) => ({ r: p.r })) }, alone, together, more } : null;
    throw faultError(fails.length ? faultWords(spec, alone, together) + more : plain, fails, fault);
  }
  for (const [bid, rec, shape] of done) {
    ctx.state.setBody(bid, { ...rec, shape });
    ctx.result.modified.push(bid);
  }
}

/**
 * A variable radius on a contour that goes all the way round (a hole's edge, a rounded outline): its start and end are
 * one point, so a Start Radius and End Radius that differ have nowhere to meet (OpenCascade keeps the start's all the
 * way round a closed edge). Refused with the edges named. (A zero there is a zero at both ends: variableLaw refuses it,
 * so a radius runs out to zero only where an open contour ends, occt-wasm's rule.)
 */
function closedCheck(shape, picks, law, bid) {
  const cs = contoursOf(shape, picks);
  const ramp = [];
  try {
    for (const c of cs) if (c.closed && Math.abs(law[0][1] - law[law.length - 1][1]) > 1e-12) ramp.push(...c.picks);
  } finally { freeContours(cs); }
  if (!ramp.length) return;
  throw faultError(ramp.length === 1
    ? 'This edge goes all the way round, so its start and end are the same point: give it the same Start Radius and End Radius'
    : `These ${ramp.length} edges go all the way round, so their start and end are the same point: give them the same Start Radius and End Radius`, ramp.map((p) => ({ body: bid, i: p.i })));
}

/**
 * The contours a fillet's picked edges make, for the dialog's tags in the canvas (Variable's Start, End and points):
 * per contour its body, the picked edges in it, closed or not, its length and its points from the start to the end.
 */
export function filletPaths(groups, state) {
  const out = [];
  for (const [bid, list] of groups) {
    const rec = state.body(bid);
    if (!rec) continue;
    const picks = [...list].sort((a, b) => a.i - b.i).map((p, k) => ({ edge: p.edge, i: p.i, k }));
    const cs = contoursOf(rec.shape, picks);
    try {
      for (const c of cs) out.push({ body: bid, edges: c.picks.map((p) => p.i), closed: !!c.closed, length: c.length, pts: contourPolyline(c) });
    } finally { freeContours(cs); }
  }
  return out;
}
