// How far the engine's reading of a plan view is from the takeoff left after correcting it: the EDIT COST - the
// corrections still needed, counted by kind and reason, weighted by the work each takes (0.32.0; the idea is fpvec-lab's
// edit-cost metric, 2026: score a draft by the human effort to fix it, not by a pixel overlap). Pure, Node-tested;
// tools/jdtakeoff-eval.mjs runs it over a drawing set and the correction files.
//
// A run's id is given by the engine (RA-1, SA-7: by system, longest first) and changes between engines, so the
// corrected takeoff's runs are matched to the fresh reading's by WHERE they are (their plan points, in feet of the
// view) before the two are compared; a fresh run with no match keeps a name of its own (an extra line), a corrected
// run with no match is a line the engine missed.
//
//   matchRuns(fresh, corrected) -> { map: Map(fresh id -> corrected id), unmatched: [fresh ids], missed: [corrected ids] }
//   renameRuns(job, map)        -> the job with its runs (and every reference to them) renamed
//   editCost(fresh, corrected)  -> { total, byKind, byReason, items }
import { corrections, reasonOf } from './corrections.js';

/** What each kind of correction costs the reviewer (a line drawn by hand costs more than a size typed). */
export const COST = {
  system: 1, size: 1, connection: 2, moved: 1, reshaped: 2, height: 1, fitting: 1, accessory: 1, feed: 1, flex: 0.5, collar: 1,
  'line-deleted': 1, 'line-drawn': 3, 'box-deleted': 1, 'box-moved': 1, 'box-added': 2, 'device-deleted': 1, 'device-moved': 1, 'device-added': 2,
};

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const segDist = (p, a, b) => {
  const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0;
  return dist(p, [a[0] + t * vx, a[1] + t * vy]);
};
const lengthOf = (pts) => pts.slice(1).reduce((s, q, i) => s + dist(q, pts[i]), 0);
/** How far polyline A sits from polyline B (the farthest of A's sample points from B), sampled every ~1 ft. */
function awayFrom(A, B) {
  let worst = 0;
  const step = 12; // inches
  for (let i = 0; i + 1 < A.length; i++) {
    const a = A[i], b = A[i + 1], L = dist(a, b), n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k <= n; k++) {
      const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      let d = Infinity;
      for (let j = 0; j + 1 < B.length; j++) d = Math.min(d, segDist(p, B[j], B[j + 1]));
      if (B.length === 1) d = dist(p, B[0]);
      worst = Math.max(worst, d);
    }
  }
  return worst;
}

/**
 * Match the fresh reading's runs to the corrected takeoff's by place (both in the JOB shape: pts in inches of the
 * view). tol: how far apart two lines may lie and still be one (inches; 18 = a duct's own width at most sizes).
 */
export function matchRuns(fresh, corrected, { tol = 18 } = {}) {
  const F = fresh.runs || [], C = corrected.runs || [];
  const pairs = [];
  for (const f of F) {
    for (const c of C) {
      const d = Math.max(awayFrom(f.pts, c.pts), awayFrom(c.pts, f.pts));
      if (d > tol) continue;
      const lf = lengthOf(f.pts), lc = lengthOf(c.pts);
      const lenRatio = Math.min(lf, lc) / Math.max(1e-9, Math.max(lf, lc));
      pairs.push({ f: f.id, c: c.id, score: d + (1 - lenRatio) * tol });
    }
  }
  pairs.sort((a, b) => a.score - b.score);
  const map = new Map(), taken = new Set();
  for (const p of pairs) {
    if (map.has(p.f) || taken.has(p.c)) continue;
    map.set(p.f, p.c);
    taken.add(p.c);
  }
  return { map, unmatched: F.filter((f) => !map.has(f.id)).map((f) => f.id), missed: C.filter((c) => !taken.has(c.id)).map((c) => c.id) };
}

/**
 * Match the fresh reading's air devices to the corrected takeoff's by place (tags are given in reading order and
 * differ between engines and from a hand-made takeoff): nearest first, within `tol` inches, one to one.
 * -> Map(fresh tag -> corrected tag)
 */
export function matchTerminals(fresh, corrected, { tol = 30 } = {}) {
  const F = (fresh.terminals || []).filter((t) => t.xy), C = (corrected.terminals || []).filter((t) => t.xy);
  const pairs = [];
  for (const f of F) for (const c of C) { const d = dist(f.xy, c.xy); if (d <= tol) pairs.push({ f: f.tag, c: c.tag, d }); }
  pairs.sort((a, b) => a.d - b.d);
  const map = new Map(), taken = new Set();
  for (const p of pairs) { if (map.has(p.f) || taken.has(p.c)) continue; map.set(p.f, p.c); taken.add(p.c); }
  return map;
}

/** The fresh job with its air devices renamed by `map` (no match: "<tag>*"). */
export function renameTerminals(job, map) {
  const used = new Set(map.values());
  const nameOf = (tag) => { if (map.has(tag)) return map.get(tag); let n = `${tag}*`; while (used.has(n)) n += '*'; return n; };
  const names = new Map((job.terminals || []).map((t) => [t.tag, nameOf(t.tag)]));
  const ren = (tag) => (tag != null && names.has(tag) ? names.get(tag) : tag);
  const out = JSON.parse(JSON.stringify(job));
  out.terminals = (out.terminals || []).map((t) => ({ ...t, tag: ren(t.tag) }));
  const endRen = (e) => (e && typeof e === 'object' && e.grille != null ? { ...e, grille: ren(e.grille) } : e);
  out.runs = (out.runs || []).map((r) => ({ ...r, start: endRen(r.start), end: endRen(r.end) }));
  out.collars = (out.collars || []).map((c) => ({ ...c, grille: ren(c.grille) }));
  return out;
}

/** The fresh job with its runs renamed by `map` (a fresh run with no match: "<id>*", never a corrected run's name). */
export function renameRuns(job, map) {
  const used = new Set(map.values());
  const nameOf = (id) => {
    if (map.has(id)) return map.get(id);
    let n = `${id}*`;
    while (used.has(n)) n += '*';
    return n;
  };
  const names = new Map((job.runs || []).map((r) => [r.id, nameOf(r.id)]));
  const ren = (id) => (id != null && names.has(id) ? names.get(id) : id);
  const endRen = (e) => (e && typeof e === 'object' ? { ...e, ...(e.on != null ? { on: ren(e.on) } : {}), ...(Array.isArray(e.with) ? { with: e.with.map(ren) } : {}) } : e);
  const out = JSON.parse(JSON.stringify(job));
  out.runs = (out.runs || []).map((r) => ({ ...r, id: ren(r.id), start: endRen(r.start), end: endRen(r.end) }));
  out.terminals = (out.terminals || []).map((t) => ({ ...t, ...(t.feed ? { feed: { ...t.feed, ...(t.feed.run != null ? { run: ren(t.feed.run) } : {}) } } : {}) }));
  out.collars = (out.collars || []).map((c) => ({ ...c, run: ren(c.run) }));
  return out;
}

/**
 * The fresh job moved into the corrected takeoff's frame when both say where they sit on the sheet (sheet.originPt
 * in points, sheet.ptPerFt): a takeoff lined up on the sheet by hand and one the engine read use different origins.
 * Points in a JOB are inches of the view. -> a copy, or the job itself when either has no sheet calibration.
 */
export function alignTo(fresh, corrected) {
  const a = fresh?.sheet, b = corrected?.sheet;
  if (!a?.originPt || !b?.originPt || !(a.ptPerFt > 0) || !(b.ptPerFt > 0)) return fresh;
  if (Math.abs(a.originPt[0] - b.originPt[0]) < 1e-6 && Math.abs(a.originPt[1] - b.originPt[1]) < 1e-6 && Math.abs(a.ptPerFt - b.ptPerFt) < 1e-9) return fresh;
  const rot = ((b.rotationDeg || 0) - (a.rotationDeg || 0)) * (Math.PI / 180);
  const c = Math.cos(rot), sn = Math.sin(rot);
  const map = ([x, y]) => {
    // inches of the fresh view -> sheet points -> inches of the corrected view
    const px = a.originPt[0] + (x / 12) * a.ptPerFt, py = a.originPt[1] + (y / 12) * a.ptPerFt;
    const dx = px - b.originPt[0], dy = py - b.originPt[1];
    return [Math.round(((dx * c - dy * sn) / b.ptPerFt) * 12 * 100) / 100, Math.round(((dx * sn + dy * c) / b.ptPerFt) * 12 * 100) / 100];
  };
  const out = JSON.parse(JSON.stringify(fresh));
  out.runs = (out.runs || []).map((r) => ({ ...r, pts: r.pts.map(map) }));
  out.terminals = (out.terminals || []).map((t) => ({ ...t, ...(t.xy ? { xy: map(t.xy) } : {}), ...(t.feed?.tap ? { feed: { ...t.feed, tap: map(t.feed.tap), ...(t.feed.path ? { path: t.feed.path.map(map) } : {}) } } : {}) }));
  out.vavs = (out.vavs || []).map((v) => ({ ...v, ...(v.xy ? { xy: map(v.xy) } : {}) }));
  out.rooms = (out.rooms || []).map((v) => ({ ...v, ...(v.xy ? { xy: map(v.xy) } : {}) }));
  out.sheet = { ...out.sheet, originPt: b.originPt.slice(), ptPerFt: b.ptPerFt, ...(b.rotationDeg != null ? { rotationDeg: b.rotationDeg } : {}) };
  return out;
}

/**
 * The corrections still needed to turn the fresh reading into the corrected takeoff, weighted. Both JOB shape.
 * -> { total, n, byKind: { kind: n }, byReason: { reason: n }, items: [{ kind, item, reason, what }], match: { matched,
 *      unmatched, missed } }. skip: correction kinds left out of the score.
 */
/**
 * A takeoff's lines without the points that only change height (straight on, the same size either side): with heights
 * not judged (skip 'height'), such a point is no reshaping - AlmostCAD's heights put one where a line drops under
 * another (round 7: a return dropping under a supply main from its grille counted as reshaped). Vertex-keyed fittings
 * follow their vertices.
 */
export function planShapes(job) {
  return { ...job, runs: (job.runs || []).map((r) => {
    if (!Array.isArray(r.pts) || r.pts.length < 3 || !Array.isArray(r.segs)) return r;
    const pts = [r.pts[0]], segs = [r.segs[0]];
    const map = new Map([[0, 0]]);
    for (let k = 1; k < r.pts.length - 1; k++) {
      const a = pts[pts.length - 1], p = r.pts[k], b = r.pts[k + 1];
      const u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]];
      const lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
      const straight = lu > 1e-6 && lv > 1e-6 && Math.abs(u[0] * v[1] - u[1] * v[0]) / (lu * lv) < 0.0175 && u[0] * v[0] + u[1] * v[1] > 0;
      const same = JSON.stringify(r.segs[k - 1]?.size) === JSON.stringify(r.segs[k]?.size);
      if (straight && same && !r.fit?.[k]) continue;
      map.set(k, pts.length);
      pts.push(p);
      segs.push(r.segs[k]);
    }
    map.set(r.pts.length - 1, pts.length);
    pts.push(r.pts[r.pts.length - 1]);
    if (pts.length === r.pts.length) return r;
    const fit = r.fit ? Object.fromEntries(Object.entries(r.fit).filter(([k]) => map.has(+k)).map(([k, v]) => [map.get(+k), v])) : r.fit;
    return { ...r, pts, segs, ...(r.fit ? { fit } : {}) };
  }) };
}

export function editCost(fresh, corrected, { tol = 18, skip = [] } = {}) {
  // (heights not judged: the points that only change height go - in both)
  if (skip.includes('height')) { fresh = planShapes(fresh); corrected = planShapes(corrected); }
  const aligned = alignTo(fresh, corrected);
  const m = matchRuns(aligned, corrected, { tol });
  const f = renameTerminals(renameRuns(aligned, m.map), matchTerminals(aligned, corrected));
  const c = corrections(f, corrected);
  // kinds the key cannot judge (skip: ['height'] when the corrected takeoff's heights were left as they fell)
  if (skip.length) c.items = c.items.filter((it) => !skip.includes(it.kind));
  const byKind = {}, byReason = {};
  let total = 0;
  const items = c.items.map((it) => {
    const { reason } = reasonOf(it, f, corrected);
    byKind[it.kind] = (byKind[it.kind] || 0) + 1;
    byReason[reason] = (byReason[reason] || 0) + 1;
    total += COST[it.kind] ?? 1;
    return { kind: it.kind, item: it.item, reason, what: it.what };
  });
  return { total: Math.round(total * 100) / 100, n: items.length, byKind, byReason, items, match: { matched: m.map.size, unmatched: m.unmatched.length, missed: m.missed.length } };
}

/** The words of a score ("12 corrections left (cost 17.5): 4 systems, 6 connections…"). */
export function costWords(score) {
  const kinds = Object.entries(score.byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(', ');
  return `${score.n} correction${score.n === 1 ? '' : 's'} left (cost ${score.total})${kinds ? `: ${kinds}` : ''}; lines matched ${score.match.matched}, extra ${score.match.unmatched}, missed ${score.match.missed}`;
}
