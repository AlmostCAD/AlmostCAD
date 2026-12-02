// Overkill: the clean-up every DXF / flat export runs before it is written (CAD's OVERKILL, for the torch: a line cut
// twice burns a wider kerf, slows the table and can blow out a narrow web). Pure, DOM-free; works on writeDXF's entity
// list ({type:'LINE'|'ARC'|'CIRCLE'|'POLYLINE'|'TEXT'|'POINT', layer, ...}, inches or the file's units) and gives back
// the list to write plus a report.
//
// It REMOVES only what is drawn twice for certain:
//   zero      a line, arc or circle shorter than the tolerance (a move to where the torch already is); a polyline's
//             repeated points
//   duplicate a line / arc / circle that repeats another on the same layer (either direction)
//   overlap   a line lying on another collinear line of the same layer and the same contour: trimmed to the part not
//             already drawn (an arc on the same circle the same way)
// and REPORTS (never touches: which side cuts it is the shop's call) what it cannot remove without opening a contour:
//   shared    two different contours (or two layers: a bend line on a cut line) share an edge longer than the tolerance
//
// Entities may carry `contour` (any key): lines of one closed loop share it. Without it every entity of a layer counts
// as one contour. TEXT and POINT entities pass through as they are. Matches AlmostCAM's cam/overkill.py in spirit (the
// same words: duplicate, overlap, shared edge), written for this program's entities.

export const OVERKILL_TOL = 0.0005; // inches: half the post's last decimal (AlmostCAM's default, cam.overkill_tol)

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const near = (a, b, tol) => dist(a, b) <= tol;
const normDeg = (d) => ((d % 360) + 360) % 360;

/** Arc sweep in degrees, (0, 360). */
function arcSweep(e) { const s = normDeg(e.end - e.start); return s === 0 ? 360 : s; }

/** An entity's box [x0, y0, x1, y1] (null: TEXT and the like, never compared). Cached on a WeakMap. */
const BOXES = new WeakMap();
function boxOf(e) {
  if (BOXES.has(e)) return BOXES.get(e);
  let b = null;
  if (e.type === 'LINE') b = [Math.min(e.a[0], e.b[0]), Math.min(e.a[1], e.b[1]), Math.max(e.a[0], e.b[0]), Math.max(e.a[1], e.b[1])];
  else if (e.type === 'ARC' || e.type === 'CIRCLE') b = [e.c[0] - e.r, e.c[1] - e.r, e.c[0] + e.r, e.c[1] + e.r];
  else if (e.type === 'POLYLINE' && e.pts?.length) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of e.pts) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }
    // a bulged piece can swing out of its points' box by up to half its chord
    if (e.bulges?.some((x) => x)) { const g = Math.max(b[2] - b[0], b[3] - b[1]) / 2; b = [b[0] - g, b[1] - g, b[2] + g, b[3] + g]; }
  }
  BOXES.set(e, b);
  return b;
}
/** Can the two touch at all (boxes within tol)? A cheap test first, so a drawing of thousands of lines stays quick. */
const mayTouch = (e, o, t) => {
  const a = boxOf(e), b = boxOf(o);
  return !!a && !!b && a[0] <= b[2] + t && b[0] <= a[2] + t && a[1] <= b[3] + t && b[1] <= a[3] + t;
};

/** Straight segments of an entity: [{a, b}] (polyline: its straight pieces; arcs none). */
function straightPieces(e) {
  if (e.type === 'LINE') return [{ a: e.a, b: e.b }];
  if (e.type === 'POLYLINE') {
    const out = [];
    const n = e.pts.length;
    const segs = e.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      if (e.bulges && e.bulges[i]) continue;
      out.push({ a: e.pts[i], b: e.pts[(i + 1) % n] });
    }
    return out;
  }
  return [];
}

/** Collinear overlap length of two segments (0 when not on one line within tol). */
export function collinearOverlap(p, q, tol) {
  const L = dist(p.a, p.b);
  if (L <= tol) return 0;
  const ux = (p.b[0] - p.a[0]) / L, uy = (p.b[1] - p.a[1]) / L;
  const off = (pt) => Math.abs((pt[0] - p.a[0]) * uy - (pt[1] - p.a[1]) * ux);
  if (off(q.a) > tol || off(q.b) > tol) return 0;
  const t = (pt) => (pt[0] - p.a[0]) * ux + (pt[1] - p.a[1]) * uy;
  const lo = Math.max(0, Math.min(t(q.a), t(q.b))), hi = Math.min(L, Math.max(t(q.a), t(q.b)));
  return Math.max(0, hi - lo);
}

/** Subtract covered intervals [lo, hi] from [0, L]: what is left, pieces longer than tol. */
function uncovered(L, covered, tol) {
  const iv = covered.map(([a, b]) => [Math.max(0, Math.min(a, b)), Math.min(L, Math.max(a, b))]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out = [];
  let at = 0;
  for (const [a, b] of iv) {
    if (a - at > tol) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (L - at > tol) out.push([at, L]);
  return out;
}

/** Angular intervals (degrees from start, along the sweep) an arc covers on another arc of the same circle. */
function arcCover(base, other) {
  if (other.type === 'CIRCLE') return [[0, arcSweep(base)]];
  const sw = arcSweep(base);
  const s = normDeg(other.start - base.start);
  const len = arcSweep(other);
  const out = [];
  // the other arc from s to s + len, possibly wrapping past 360
  for (const k of [-360, 0]) {
    const a = s + k, b = s + k + len;
    const lo = Math.max(0, a), hi = Math.min(sw, b);
    if (hi > lo) out.push([lo, hi]);
  }
  return out;
}

const sameCircle = (a, b, tol) => near(a.c, b.c, tol) && Math.abs(a.r - b.r) <= tol;
const contourOf = (e) => (e.contour === undefined ? `layer:${e.layer}` : `c:${e.contour}`);

/**
 * Clean an entity list. opts: {tol, overlap (false: partly overlapping lines are kept as drawn), shared (false: shared edges are not looked for - a drawing sheet, where a hidden
 * line under a visible one is meant)}. Returns {entities, report: {zero, duplicate, overlap, shared: [{layers, length,
 * at}], removed}} where `removed` = zero + duplicate + overlap (entities taken out or trimmed).
 */
export function overkill(entities, { tol = OVERKILL_TOL, shared = true, overlap = true } = {}) {
  const t = Number(tol) > 0 ? Number(tol) : OVERKILL_TOL;
  const report = { zero: 0, duplicate: 0, overlap: 0, shared: [], removed: 0 };
  const kept = [];
  // 1. zero-length pieces
  for (const e0 of entities || []) {
    if (!e0 || typeof e0 !== 'object') continue;
    const type = String(e0.type).toUpperCase();
    const e = { ...e0, type };
    if (type === 'LINE') { if (dist(e.a, e.b) <= t) { report.zero++; continue; } }
    else if (type === 'CIRCLE') { if (!(e.r > t)) { report.zero++; continue; } }
    else if (type === 'ARC') {
      if (!(e.r > t) || (arcSweep(e) * Math.PI / 180) * e.r <= t) { report.zero++; continue; }
    } else if (type === 'POLYLINE' || type === 'LWPOLYLINE') {
      e.type = 'POLYLINE';
      const pts = [], bul = [];
      (e.pts || []).forEach((p, i) => {
        if (pts.length && near(pts[pts.length - 1], p, t)) { report.zero++; return; }
        pts.push(p); bul.push(e.bulges ? e.bulges[i] ?? 0 : 0);
      });
      if (e.closed && pts.length > 2 && near(pts[0], pts[pts.length - 1], t)) { pts.pop(); bul.pop(); report.zero++; }
      if (pts.length < 2) { report.zero++; continue; }
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
      if (len <= t) { report.zero++; continue; }
      e.pts = pts;
      if (e.bulges) e.bulges = bul;
    }
    kept.push(e);
  }
  // 2. exact duplicates on one layer (lines either way, arcs, circles; an arc lying on a circle of the layer)
  const out = [];
  for (const e of kept) {
    const dup = out.some((o) => {
      if (o.layer !== e.layer || !mayTouch(e, o, t)) return false;
      if (e.type === 'LINE' && o.type === 'LINE') return (near(o.a, e.a, t) && near(o.b, e.b, t)) || (near(o.a, e.b, t) && near(o.b, e.a, t));
      if (e.type === 'CIRCLE' && o.type === 'CIRCLE') return sameCircle(o, e, t);
      if (e.type === 'ARC' && o.type === 'CIRCLE') return sameCircle(o, e, t);
      if (e.type === 'ARC' && o.type === 'ARC') return sameCircle(o, e, t) && Math.abs(normDeg(o.start - e.start + 180) - 180) * Math.PI / 180 * e.r <= t && Math.abs(normDeg(o.end - e.end + 180) - 180) * Math.PI / 180 * e.r <= t;
      return false;
    });
    if (dup) { report.duplicate++; continue; }
    out.push(e);
  }
  // 3. overlaps: a line on an earlier collinear line of the same layer AND contour is trimmed to what is new; another
  //    contour's (or another layer's) line is reported as a shared edge
  const done = [];
  for (const e of out) {
    if (!overlap && !shared) { done.push(e); continue; }
    if (e.type === 'LINE') {
      const L = dist(e.a, e.b);
      const ux = (e.b[0] - e.a[0]) / L, uy = (e.b[1] - e.a[1]) / L;
      const tAt = (p) => (p[0] - e.a[0]) * ux + (p[1] - e.a[1]) * uy;
      const covered = [];
      for (const o of done) {
        if (!mayTouch(e, o, t)) continue;
        for (const q of straightPieces(o)) {
          const ov = collinearOverlap({ a: e.a, b: e.b }, q, t);
          if (ov <= t) continue;
          if (o.layer === e.layer && contourOf(o) === contourOf(e) && o.type === 'LINE') { if (overlap) covered.push([tAt(q.a), tAt(q.b)]); }
          else if (shared) report.shared.push({ layers: [o.layer, e.layer], length: ov, at: e.a });
        }
      }
      if (!covered.length) { done.push(e); continue; }
      const left = uncovered(L, covered, t);
      report.overlap++;
      for (const [lo, hi] of left) done.push({ ...e, a: [e.a[0] + ux * lo, e.a[1] + uy * lo], b: [e.a[0] + ux * hi, e.a[1] + uy * hi] });
      continue;
    }
    if (e.type === 'ARC') {
      const covered = [];
      for (const o of done) {
        if ((o.type !== 'ARC' && o.type !== 'CIRCLE') || !sameCircle(o, e, t)) continue;
        if (o.layer === e.layer && contourOf(o) === contourOf(e)) { if (overlap) covered.push(...arcCover(e, o)); }
        else if (shared) {
          const ov = arcCover(e, o).reduce((s, [a, b]) => s + (b - a), 0) * Math.PI / 180 * e.r;
          if (ov > t) report.shared.push({ layers: [o.layer, e.layer], length: ov, at: e.c });
        }
      }
      if (!covered.length) { done.push(e); continue; }
      const sw = arcSweep(e);
      const tolDeg = (t / e.r) * 180 / Math.PI;
      const left = uncovered(sw, covered, tolDeg);
      report.overlap++;
      for (const [lo, hi] of left) done.push({ ...e, start: normDeg(e.start + lo), end: normDeg(e.start + hi) });
      continue;
    }
    if (e.type === 'POLYLINE') {
      // a polyline is one contour's walk: never trimmed; its edges on other contours' lines are reported
      for (const o of shared ? done : []) {
        if (o === e || !mayTouch(e, o, t)) continue;
        for (const q of straightPieces(o)) for (const p of straightPieces(e)) {
          const ov = collinearOverlap(p, q, t);
          if (ov > t && (o.layer !== e.layer || contourOf(o) !== contourOf(e) || o.type === 'POLYLINE')) report.shared.push({ layers: [o.layer, e.layer], length: ov, at: p.a });
        }
      }
    }
    done.push(e);
  }
  report.removed = report.zero + report.duplicate + report.overlap;
  // the contour keys are this pass's own: what is written carries none
  const entitiesOut = done.map((e) => { if (e.contour === undefined) return e; const { contour, ...rest } = e; return rest; });
  return { entities: entitiesOut, report };
}

/** The report in words for a toast / dialog line ('' when there is nothing to say). `fmt` formats a length. */
export function overkillWords(report, fmt = (v) => `${v.toFixed(3)}"`) {
  if (!report) return '';
  const parts = [];
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  if (report.duplicate) parts.push(n(report.duplicate, 'duplicate line', 'duplicate lines'));
  if (report.overlap) parts.push(n(report.overlap, 'overlapping line trimmed', 'overlapping lines trimmed'));
  if (report.zero) parts.push(n(report.zero, 'zero-length piece', 'zero-length pieces'));
  const removed = parts.length ? `Cleaned up: ${parts.join(', ')}` : '';
  const sh = report.shared || [];
  const total = sh.reduce((s, x) => s + x.length, 0);
  const shared = sh.length ? `${n(sh.length, 'shared edge', 'shared edges')} (${fmt(total)}) cut twice — left as drawn` : '';
  return [removed, shared].filter(Boolean).join('. ');
}
