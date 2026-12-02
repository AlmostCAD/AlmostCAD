// DRAWING's dimensions on a duct plan (0.77.0, update D1 - the roadmap's D: "Dimensions snap to the duct's centerline and
// walls and to the background's walls and grid lines, for locating duct in the field"): what a plan dimension is anchored
// to, and how it follows the takeoff when the duct moves or is resized. Pure.
//
// An anchor on a duct plan (sheet.dims[].a / .b, an angle's lines) carries its point p (plan inches) and, when it was
// snapped to one, what it stands on:
//   duct: { run, seg, side, t }   a point on a duct's straight - its center line (side 0) or a wall (side 1 on the left of
//                                 the straight's way, -1 on the right) - t along it (0 its start, 1 its end)
//   vtx:  { run, i }              a duct line's point: an end or a bend
//   dev:  { kind, tag }           an air device's, a box's or a unit's middle (kind: terminal | vav | equipment)
//   line: [[x, y], [x, y]], g     a line of the background (g: grid | wall | back), which does not move
// A dimension between two parallel lines (par: true) measures square across them: a on the first, b the foot of a on the
// second, worked out again from where they are now - from a grid line to a duct's center line, say.
//
//   ductLines(job, box?) -> [{ a, b, ref, run, seg, side, w }]   the center lines and walls of the takeoff's straights
//   ductPoints(job, box?) -> [{ p, ref }]                          the lines' ends and bends, the devices' middles
//   anchorPoint(an, job) -> [x, y] | null      where an anchor is now (null: what it stood on is gone)
//   anchorLine(an, job) -> [[x, y], [x, y]] | null   the line an anchor stands on now
//   resolvePlanDims(dims, job) -> Set(dim id)   the plan's dimensions moved to where their anchors are now (in place); the
//                                               ones whose anchor is gone keep their last place and are returned
//                                               (0.78.0: a spot elevation's point too)
//   healAnchor(an, job)   (0.78.0) an anchor found again on its run after points were put in or taken out (a split)
//   foot(p, line) / parallel(l1, l2) / quickRefs(lines, box, dir) / snapWords(snap)
// (0.80.0, update D4) An ordinate dimension (kind 'ordinate') has two anchors: o, its origin, and a, the point it measures.
// An arc length (kind 'arclen') on a radius elbow stands on the elbow's run point (a: { p, vtx, side }: side 'c' its center
// line, 'in' its throat, 'out' its heel) and keeps the arc it measures (arc: { c, r, a0, da }, plan inches, radians, y up):
//   ductArcs(job, pieces, box?) -> [{ c, r, a0, da, ref }]   the level radius elbows' center lines, throats and heels
//   elbowArc(an, job, pieces) -> { c, r, a0, da } | null      the arc an elbow anchor stands on now
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ok = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/** A straight's width on the plan: the size's first number (a round duct's diameter, an oval's width). */
const widthOf = (seg) => { const s = seg?.size; return s && s.w > 0 ? s.w : 0; };

/** The line through a straight of a run at a side (0 the center, 1 left, -1 right): [a, b] or null. */
function sideLine(run, i, side) {
  const P = run?.pts;
  if (!P || !ok(P[i]) || !ok(P[i + 1])) return null;
  const a = P[i], b = P[i + 1], L = dist(a, b);
  if (!(L > 1e-6)) return null;
  const h = side ? (side * widthOf(run.segs?.[i])) / 2 : 0;
  const n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
  return [[a[0] + n[0] * h, a[1] + n[1] * h], [b[0] + n[0] * h, b[1] + n[1] * h]];
}

const overlaps = (a, b, box) => !box || (Math.max(a[0], b[0]) >= box[0] && Math.min(a[0], b[0]) <= box[2] && Math.max(a[1], b[1]) >= box[1] && Math.min(a[1], b[1]) <= box[3]);
const inBox = (p, box) => !box || (p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3]);

/** The center lines and walls of the takeoff's straights (see the header). */
export function ductLines(job, box = null) {
  const out = [];
  for (const r of job?.runs || []) {
    const n = (r.pts || []).length;
    for (let i = 0; i + 1 < n; i++) {
      const c = sideLine(r, i, 0);
      if (!c || !overlaps(c[0], c[1], box)) continue;
      const w = widthOf(r.segs?.[i]);
      out.push({ a: c[0], b: c[1], ref: { duct: { run: r.id, seg: i, side: 0 } }, run: r.id, seg: i, side: 0, w });
      if (!(w > 0)) continue;
      for (const side of [1, -1]) {
        const l = sideLine(r, i, side);
        if (l) out.push({ a: l[0], b: l[1], ref: { duct: { run: r.id, seg: i, side } }, run: r.id, seg: i, side, w });
      }
    }
  }
  return out;
}

const DEVICE_LISTS = [['terminal', 'terminals'], ['vav', 'vavs'], ['equipment', 'equipment']];

/** The duct lines' ends and bends and the devices' middles (see the header). */
export function ductPoints(job, box = null) {
  const out = [];
  for (const r of job?.runs || []) {
    const n = (r.pts || []).length;
    (r.pts || []).forEach((p, i) => { if (ok(p) && inBox(p, box)) out.push({ p: [p[0], p[1]], ref: { vtx: { run: r.id, i, end: i === 0 || i === n - 1 } } }); });
  }
  for (const [kind, key] of DEVICE_LISTS) {
    for (const t of job?.[key] || []) if (ok(t?.xy) && inBox(t.xy, box)) out.push({ p: [t.xy[0], t.xy[1]], ref: { dev: { kind, tag: t.tag } } });
  }
  return out;
}

/** The parameter (0..1) of a point's foot along [a, b]. */
export function tAlong(p, [a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  return L2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
}

/** The foot of p on the (endless) line through a and b. */
export function foot(p, [a, b]) {
  const t = tAlong(p, [a, b]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Two lines parallel within tolDeg degrees. */
export function parallel(l1, l2, tolDeg = 1) {
  const a1 = Math.atan2(l1[1][1] - l1[0][1], l1[1][0] - l1[0][0]), a2 = Math.atan2(l2[1][1] - l2[0][1], l2[1][0] - l2[0][0]);
  let d = Math.abs(a1 - a2) % Math.PI;
  if (d > Math.PI / 2) d = Math.PI - d;
  return d <= (tolDeg * Math.PI) / 180;
}

const runOf = (job, id) => (job?.runs || []).find((r) => r.id === id) || null;
const deviceOf = (job, dev) => {
  const key = DEVICE_LISTS.find(([k]) => k === dev?.kind)?.[1];
  return key ? (job?.[key] || []).find((t) => t.tag === dev.tag) || null : null;
};

/** Where an anchor is now (see the header): null when what it stood on is gone. */
export function anchorPoint(an, job) {
  if (!an) return null;
  if (an.duct) {
    const l = sideLine(runOf(job, an.duct.run), an.duct.seg, an.duct.side || 0);
    if (!l) return null;
    const t = Number.isFinite(an.duct.t) ? an.duct.t : 0.5;
    return [l[0][0] + (l[1][0] - l[0][0]) * t, l[0][1] + (l[1][1] - l[0][1]) * t];
  }
  if (an.vtx) {
    const p = runOf(job, an.vtx.run)?.pts?.[an.vtx.i];
    return ok(p) ? [p[0], p[1]] : null;
  }
  if (an.dev) {
    const d = deviceOf(job, an.dev);
    return ok(d?.xy) ? [d.xy[0], d.xy[1]] : null;
  }
  return ok(an.p) ? [an.p[0], an.p[1]] : null;
}

/** The line an anchor stands on now (a duct's center line or wall, a background line), or null. */
export function anchorLine(an, job) {
  if (an?.duct) return sideLine(runOf(job, an.duct.run), an.duct.seg, an.duct.side || 0);
  if (Array.isArray(an?.line) && ok(an.line[0]) && ok(an.line[1])) return [an.line[0], an.line[1]];
  return null;
}

/**
 * (0.78.0) An anchor on a run whose points were added or taken out since it was placed (a split, a bend put in, a point
 * taken out - segment and point numbers after it move on): found again on the run nearest the point it was at, its
 * number worked out again. The run's point count is kept on the anchor's ref (n); a ref without one starts keeping it.
 */
export function healAnchor(an, job) {
  const ref = an?.duct || an?.vtx;
  if (!ref) return;
  const r = runOf(job, ref.run), n = r?.pts?.length;
  if (!n) return;
  const was = ref.n;
  ref.n = n;
  if (was == null || was === n || !ok(an.p)) return;
  if (an.duct) {
    let best = null;
    for (let i = 0; i + 1 < n; i++) {
      const L = sideLine(r, i, an.duct.side || 0);
      if (!L) continue;
      const t = Math.max(0, Math.min(1, tAlong(an.p, L)));
      const d = dist(an.p, [L[0][0] + (L[1][0] - L[0][0]) * t, L[0][1] + (L[1][1] - L[0][1]) * t]);
      if (!best || d < best.d) best = { d, i, t };
    }
    if (best) { an.duct.seg = best.i; an.duct.t = best.t; }
  } else {
    let best = null;
    r.pts.forEach((p, i) => { if (ok(p)) { const d = dist(an.p, p); if (!best || d < best.d) best = { d, i }; } });
    if (best) an.vtx.i = best.i;
  }
}

/** The arcs of a level radius elbow: its center line ('c'), throat ('in') and heel ('out'), in plan inches. */
function elbowArcs(pc, job) {
  if (pc?.kind !== 'elbow' || pc.mitered || !(pc.R > 0) || !Array.isArray(pc.center) || !Array.isArray(pc.from) || !Array.isArray(pc.axis)) return [];
  if (Math.abs(pc.axis[2]) < 0.9 || !(pc.angle > 1e-6)) return [];
  const c = [pc.center[0], pc.center[1]], a0 = Math.atan2(pc.from[1], pc.from[0]), da = pc.angle * Math.sign(pc.axis[2]);
  const w = pc.size?.w > 0 ? pc.size.w : 0;
  const n = runOf(job, pc.run)?.pts?.length;
  const vtx = { run: pc.run, i: pc.vtx, ...(n ? { n } : {}) };
  const p = Array.isArray(pc.at) ? [pc.at[0], pc.at[1]] : null;
  const out = [{ side: 'c', r: pc.R }];
  if (w > 0 && pc.R - w / 2 > 1e-6) out.push({ side: 'in', r: pc.R - w / 2 });
  if (w > 0) out.push({ side: 'out', r: pc.R + w / 2 });
  return out.map((x) => ({ c, r: x.r, a0, da, ref: { p, vtx: { ...vtx }, side: x.side } }));
}

/** (0.80.0, update D4) The level radius elbows' arcs on a plan (see the header), those near the box when one is given. */
export function ductArcs(job, pieces, box = null) {
  const out = [];
  for (const pc of pieces || []) {
    for (const A of elbowArcs(pc, job)) {
      if (box && (A.c[0] + A.r < box[0] || A.c[0] - A.r > box[2] || A.c[1] + A.r < box[1] || A.c[1] - A.r > box[3])) continue;
      out.push(A);
    }
  }
  return out;
}

/** (0.80.0) The arc an elbow anchor stands on now (its run point's radius elbow, the same side), or null (gone, mitered). */
export function elbowArc(an, job, pieces) {
  if (!an?.vtx) return null;
  const pc = (pieces || []).find((q) => q.kind === 'elbow' && q.run === an.vtx.run && q.vtx === an.vtx.i);
  const A = elbowArcs(pc, job).find((x) => x.ref.side === (an.side || 'c'));
  return A ? { c: A.c, r: A.r, a0: A.a0, da: A.da } : null;
}

/** The plan's dimensions moved to where their anchors are now (see the header). -> Set of the lost ones' ids. pieces: the
 *  takeoff's built pieces (geometry.js), for an arc length's elbow (0.80.0). */
export function resolvePlanDims(dims, job, pieces = null) {
  const lost = new Set();
  const set = (an, p) => { if (an && p) an.p = p; };
  for (const dm of dims || []) {
    for (const an of [dm.a, dm.b, dm.o, ...(dm.lines || []).flat()]) healAnchor(an, job);
    if (dm.kind === 'linear') {
      const pa = anchorPoint(dm.a, job);
      let pb = null;
      if (dm.par) { const L = anchorLine(dm.b, job); pb = pa && L ? foot(pa, L) : null; } else pb = anchorPoint(dm.b, job);
      set(dm.a, pa); set(dm.b, pb);
      if (!pa || !pb) lost.add(dm.id);
    } else if (dm.kind === 'angular') {
      for (const l of dm.lines || []) for (const an of l || []) { const p = anchorPoint(an, job); if (p) an.p = p; else lost.add(dm.id); }
    } else if (dm.kind === 'spot') {
      // (0.78.0, update D2) a spot elevation's point on its duct (spots.js reads its heights)
      const p = anchorPoint(dm.a, job);
      set(dm.a, p);
      if (!p) lost.add(dm.id);
    } else if (dm.kind === 'ordinate') {
      // (0.80.0, update D4) an ordinate: its point and its origin, each where it is now
      const pa = anchorPoint(dm.a, job), po = anchorPoint(dm.o, job);
      set(dm.a, pa); set(dm.o, po);
      if (!pa || !po) lost.add(dm.id);
    } else if (dm.kind === 'arclen' && dm.a?.vtx) {
      // (0.80.0) an arc length on a radius elbow: the elbow's arc now (resized, moved, its radius changed)
      if (!pieces) continue;
      const A = elbowArc(dm.a, job, pieces);
      if (A) { dm.arc = A; const r = runOf(job, dm.a.vtx.run); if (ok(r?.pts?.[dm.a.vtx.i])) dm.a.p = [...r.pts[dm.a.vtx.i]]; } else lost.add(dm.id);
    }
  }
  return lost;
}

/**
 * The references a Quick Dimension measures across: of `lines` ({ a, b, ... }), those square to the way it measures
 * (dir 'x': near-up-and-down lines, 'y': near-level ones) that cross the box, in order along the way, one where two lie
 * within half an inch of each other. -> [{ ...line, at }] (at: where it crosses the way, plan inches)
 */
export function quickRefs(lines, box, dir) {
  const out = [];
  const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
  for (const l of lines || []) {
    const dx = l.b[0] - l.a[0], dy = l.b[1] - l.a[1];
    const up = Math.abs(dx) <= Math.tan(Math.PI / 180) * Math.abs(dy), level = Math.abs(dy) <= Math.tan(Math.PI / 180) * Math.abs(dx);
    if (dir === 'x' ? !up : !level) continue;
    if (!overlaps(l.a, l.b, box)) continue;
    const at = dir === 'x' ? foot([0, cy], [l.a, l.b])[0] : foot([cx, 0], [l.a, l.b])[1];
    if (dir === 'x' ? at < box[0] || at > box[2] : at < box[1] || at > box[3]) continue;
    out.push({ ...l, at });
  }
  out.sort((p, q) => p.at - q.at);
  const kept = [];
  for (const l of out) if (!kept.length || l.at - kept[kept.length - 1].at > 0.5) kept.push(l);
  return kept;
}

/** What a snap on a duct plan is, in words for the pointer ("SA-1 center line", "Grid line", "S-3"). */
export function snapWords(s) {
  const r = s?.ref;
  if (r?.duct) return `${r.duct.run} ${r.duct.side ? 'wall' : 'center line'}`;
  if (r?.vtx) return `${r.vtx.run} ${r.vtx.end ? 'end' : 'bend'}`;
  if (r?.dev) return r.dev.tag;
  if (s?.kind === 'grid' || r?.g === 'grid') return 'Grid line';
  if (s?.kind === 'wall' || r?.g === 'wall') return 'Wall';
  return '';
}
