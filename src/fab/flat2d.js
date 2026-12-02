// Measurements on a flat pattern or plate outline (2D, inches), for the fab check. Pure: no DOM, no kernel.
//
// A flat is what the kernel's flat pattern returns: {outer: [seg], holes: [[seg]], bends: [{center, start, end, angle,
// radius, ba, up, length, line3}]}; segments are lines, arcs or polylines and carry where they came from in the solid
// (a3 / b3 = their ends, c3 = an arc's centre) so every finding can be marked on the part.
//
//   const F = new FlatModel(flat)
//   F.holes[i]            {poly, circle: {c, r} | null, width, kind: 'round' | 'slot' | 'cutout', c, at3}
//   F.flangeLegs(k, T)    the two legs of bend k measured to the apex, station by station
//   F.holeEdge(i) / F.holeWeb(i, j) / F.holeToBend(i, k)
//   F.reliefAt(k, end, {w, D})  material left past the end of bend k (null = clear), and corners with other bends
const TAU = Math.PI * 2;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, s) => [a[0] * s, a[1] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const crs = (a, b) => a[0] * b[1] - a[1] * b[0];
const len = (a) => Math.hypot(a[0], a[1]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const lerp3 = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];

/** Signed sweep of an arc segment. */
function sweep(seg) {
  let d = seg.a1 - seg.a0;
  if (seg.ccw !== false) { while (d <= 1e-12) d += TAU; while (d > TAU + 1e-12) d -= TAU; } else { while (d >= -1e-12) d -= TAU; while (d < -TAU - 1e-12) d += TAU; }
  return d;
}

/** Points of one segment (arcs every 5 degrees at most). */
export function segPts(seg) {
  if (seg.type === 'line') return [seg.a, seg.b];
  if (seg.type === 'polyline') return seg.pts;
  if (seg.type === 'arc') {
    const d = sweep(seg);
    const k = Math.max(4, Math.ceil(Math.abs(d) / (TAU / 72)));
    const out = [];
    for (let i = 0; i <= k; i++) { const a = seg.a0 + (d * i) / k; out.push([seg.c[0] + seg.r * Math.cos(a), seg.c[1] + seg.r * Math.sin(a)]); }
    return out;
  }
  return [];
}

/** A loop's edges as short straight pieces, each knowing its source segment and where along it it lies. */
function loopEdges(loop) {
  const edges = [];
  for (const seg of loop) {
    const pts = segPts(seg);
    const n = pts.length - 1;
    for (let i = 0; i < n; i++) {
      if (len(sub(pts[i + 1], pts[i])) < 1e-12) continue;
      edges.push({ a: pts[i], b: pts[i + 1], seg, f0: i / n, f1: (i + 1) / n });
    }
  }
  return edges;
}

/** Closed polygon (no repeated last point) of a loop's edges. */
function polyOf(edges) {
  const out = [];
  for (const e of edges) if (!out.length || len(sub(out[out.length - 1], e.a)) > 1e-9) out.push(e.a);
  return out;
}

export function polyArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

export function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Distance from a point to a segment, and the fraction along it of the nearest point. */
export function distPointSeg(p, a, b) {
  const ab = sub(b, a);
  const L2 = dot(ab, ab);
  const f = L2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / L2)) : 0;
  return { d: len(sub(p, add(a, mul(ab, f)))), f };
}

/** Distance between two segments (0 when they cross). */
export function distSegSeg(a, b, c, d) {
  const d1 = crs(sub(b, a), sub(c, a)), d2 = crs(sub(b, a), sub(d, a));
  const d3 = crs(sub(d, c), sub(a, c)), d4 = crs(sub(d, c), sub(b, c));
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(distPointSeg(a, c, d).d, distPointSeg(b, c, d).d, distPointSeg(c, a, b).d, distPointSeg(d, a, b).d);
}

/** Nearest edge of a list to a point: {d, edge, f}. */
function nearestEdge(p, edges) {
  let best = { d: Infinity, edge: null, f: 0 };
  for (const e of edges) {
    const r = distPointSeg(p, e.a, e.b);
    if (r.d < best.d) best = { d: r.d, edge: e, f: r.f };
  }
  return best;
}

/** Ray o + t d (d unit) against a segment: t > 0 or null. */
export function raySeg(o, d, a, b) {
  const e = sub(b, a);
  const den = crs(d, e);
  if (Math.abs(den) < 1e-14) return null;
  const w = sub(a, o);
  const t = crs(w, e) / den;
  const s = crs(w, d) / den;
  if (t <= 1e-9 || s < -1e-9 || s > 1 + 1e-9) return null;
  return t;
}

/** The solid-space point of a place on an edge (for marking a finding on the part). */
export function at3(edge, f = 0.5) {
  if (!edge) return null;
  const s = edge.seg;
  const g = edge.f0 + (edge.f1 - edge.f0) * f;
  if (s.a3 && s.b3 && s.type !== 'arc') return lerp3(s.a3, s.b3, g);
  if (s.type === 'arc' && s.c3 && !s.a3) return s.c3;
  if (s.a3 && s.b3) return lerp3(s.a3, s.b3, g);
  return s.c3 || s.a3 || null;
}

/** A loop that is one full circle (arcs of one centre and radius adding up to 360 degrees): {c, r} | null. */
export function loopCircle(loop) {
  if (!loop.length || loop.some((s) => s.type !== 'arc')) return null;
  const s0 = loop[0];
  let tot = 0;
  for (const s of loop) {
    if (len(sub(s.c, s0.c)) > 1e-7 || Math.abs(s.r - s0.r) > 1e-7) return null;
    tot += Math.abs(sweep(s));
  }
  return Math.abs(tot - TAU) < 1e-4 ? { c: s0.c, r: s0.r, c3: s0.c3 || null } : null;
}

/**
 * Narrowest width of a cut-out: from points along each edge, a ray straight across the inside to the far side; each
 * edge's middle (median) value counts, the narrowest edge wins (a slot is its width, a rectangle its short side).
 */
function loopWidth(edges, poly) {
  const ccw = polyArea(poly) > 0;
  let best = Infinity;
  for (const e of edges) {
    const t = norm(sub(e.b, e.a));
    const nIn = ccw ? [-t[1], t[0]] : [t[1], -t[0]]; // a hole's inside is to the left of a ccw loop
    const ws = [];
    for (const f of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const p = add(e.a, mul(sub(e.b, e.a), f));
      let hit = Infinity;
      for (const q of edges) {
        if (q === e) continue;
        const r = raySeg(p, nIn, q.a, q.b);
        if (r !== null && r < hit) hit = r;
      }
      if (hit < Infinity) ws.push(hit);
    }
    if (!ws.length) continue;
    ws.sort((a, b) => a - b);
    best = Math.min(best, ws[Math.floor(ws.length / 2)]);
  }
  return best;
}

/** Flat pattern / plate outline with the measurements the fab check needs. */
export class FlatModel {
  constructor(flat) {
    this.flat = flat;
    this.outerEdges = loopEdges(flat.outer || []);
    this.outerPoly = polyOf(this.outerEdges);
    this.holes = (flat.holes || []).map((loop, i) => {
      const edges = loopEdges(loop);
      const poly = polyOf(edges);
      const circle = loopCircle(loop);
      let c = [0, 0];
      for (const p of poly) c = add(c, p);
      c = mul(c, 1 / Math.max(poly.length, 1));
      const width = circle ? 2 * circle.r : loopWidth(edges, poly);
      const arcs = loop.filter((s) => s.type === 'arc');
      const kind = circle ? 'round' : arcs.length === 2 && loop.length === 4 && Math.abs(arcs[0].r - arcs[1].r) < 1e-6 ? 'slot' : 'cutout';
      return { i, loop, edges, poly, circle, c: circle ? circle.c : c, width, kind, at3: circle?.c3 || at3(edges[0], 0) };
    });
    this.bends = (flat.bends || []).map((b, i) => {
      const [c0, c1] = b.center;
      const u = norm(sub(c1, c0));
      let n = [-u[1], u[0]];
      const across = dot(sub(b.end[0], b.start[0]), n);
      if (across < 0) n = mul(n, -1);
      const h = Math.abs(across) / 2;
      // (0.102.0) a hem's fold: which hem (flat, open, rolled, teardrop, rope, double) and which of its folds
      return { i, b, c0, c1, u, n, L: len(sub(c1, c0)), h, angle: b.angle, R: b.radius, ba: b.ba, up: b.up, line3: b.line3 || null, hem: b.hem || null, hemFold: b.hemFold || 1 };
    });
    // bend zone edges, so a leg can stop at the next bend
    this.zoneEdges = this.bends.flatMap((B) => [-1, 1].map((s) => ({
      a: add(B.c0, mul(B.n, s * B.h)), b: add(B.c1, mul(B.n, s * B.h)), bend: B.i, side: s,
    })));
    let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
    for (const p of this.outerPoly) { mnx = Math.min(mnx, p[0]); mny = Math.min(mny, p[1]); mxx = Math.max(mxx, p[0]); mxy = Math.max(mxy, p[1]); }
    this.bbox = { min: [mnx, mny], max: [mxx, mxy] };
    this.size = { w: mxx - mnx, h: mxy - mny };
  }

  /** Inside the blank (and not in a cut-out). */
  inMaterial(p) {
    if (!pointInPoly(p, this.outerPoly)) return false;
    for (const H of this.holes) if (pointInPoly(p, H.poly)) return false;
    return true;
  }

  /** Bend-local coordinates of a point: t along the bend line from its first end, v across (0 on the line). */
  local(k, p) {
    const B = this.bends[k];
    const d = sub(p, B.c0);
    return { t: dot(d, B.u), v: dot(d, B.n) };
  }
  point(k, t, v) {
    const B = this.bends[k];
    return add(add(B.c0, mul(B.u, t)), mul(B.n, v));
  }
  /** Inside the zone of bend k (between its tangent lines, along its length). */
  inZone(k, p, slack = 1e-7) {
    const B = this.bends[k];
    const { t, v } = this.local(k, p);
    return t >= -slack && t <= B.L + slack && Math.abs(v) <= B.h + slack;
  }

  /** First thing a ray meets: the blank's edge, a cut-out, or (when asked) another bend's zone. */
  cast(o, d, { bends = true, skipBend = -1 } = {}) {
    let best = { t: Infinity, kind: null, edge: null, bend: -1 };
    const test = (edges, kind) => {
      for (const e of edges) {
        const t = raySeg(o, d, e.a, e.b);
        if (t !== null && t < best.t) best = { t, kind, edge: e, bend: -1 };
      }
    };
    test(this.outerEdges, 'edge');
    for (const H of this.holes) test(H.edges, 'hole');
    if (bends) {
      for (const z of this.zoneEdges) {
        if (z.bend === skipBend) continue;
        const t = raySeg(o, d, z.a, z.b);
        if (t !== null && t < best.t) best = { t, kind: 'bend', edge: null, bend: z.bend };
      }
    }
    return best;
  }

  /**
   * The flat legs on both sides of bend k, at stations along the bend: for each side (-1 = before the bend, +1 =
   * after), [{t, d (flat length from the tangent line), kind ('edge' | 'hole' | 'bend'), other, p (2D end), edge}].
   * Stations where the bend itself is cut away are skipped.
   */
  flangeLegs(k, N = 24) {
    const B = this.bends[k];
    const out = { '-1': [], '1': [] };
    if (!(B.L > 1e-9)) return out;
    const eps = Math.max(B.L, 1) * 1e-7;
    for (let s = 0; s < N; s++) {
      const t = (B.L * (s + 0.5)) / N;
      if (!this.inMaterial(this.point(k, t, 0))) continue;
      for (const side of [-1, 1]) {
        const o = this.point(k, t, side * (B.h + eps));
        if (!this.inMaterial(this.point(k, t, side * (B.h + 1e-4 * Math.max(B.h, 0.01) + eps)))) continue;
        const d = mul(B.n, side);
        const hit = this.cast(o, d, { skipBend: k });
        if (!(hit.t < Infinity)) continue;
        out[String(side)].push({ t, d: hit.t + eps, kind: hit.kind, other: hit.bend, p: add(o, mul(d, hit.t)), edge: hit.edge, f: hit.edge ? fracOn(hit.edge, add(o, mul(d, hit.t))) : 0.5 });
      }
    }
    return out;
  }

  /** Hole i's edge to the blank's edge: {d, p (nearest point of the blank edge), edge}. */
  holeEdge(i) {
    const H = this.holes[i];
    if (H.circle) {
      const r = nearestEdge(H.circle.c, this.outerEdges);
      return { d: r.d - H.circle.r, edge: r.edge, f: r.f };
    }
    let best = { d: Infinity, edge: null, f: 0 };
    for (const e of H.edges) {
      for (const p of [e.a, e.b]) {
        const r = nearestEdge(p, this.outerEdges);
        if (r.d < best.d) best = r;
      }
    }
    for (const e of this.outerEdges) {
      for (const p of [e.a, e.b]) {
        const r = nearestEdge(p, H.edges);
        if (r.d < best.d) best = { d: r.d, edge: e, f: 0 };
      }
    }
    return best;
  }

  /** The web of material between holes i and j. */
  holeWeb(i, j) {
    const A = this.holes[i], B = this.holes[j];
    if (A.circle && B.circle) return len(sub(A.circle.c, B.circle.c)) - A.circle.r - B.circle.r;
    if (A.circle) return nearestEdge(A.circle.c, B.edges).d - A.circle.r;
    if (B.circle) return nearestEdge(B.circle.c, A.edges).d - B.circle.r;
    let best = Infinity;
    for (const e of A.edges) for (const q of B.edges) best = Math.min(best, distSegSeg(e.a, e.b, q.a, q.b));
    return best;
  }

  /** Hole i's edge to the line of bend k (its centre line in the flat); 0 when the hole runs into the bend. */
  holeToBend(i, k) {
    const H = this.holes[i], B = this.bends[k];
    if (H.circle) return Math.max(0, distPointSeg(H.circle.c, B.c0, B.c1).d - H.circle.r);
    let best = Infinity;
    for (const e of H.edges) best = Math.min(best, distSegSeg(e.a, e.b, B.c0, B.c1));
    // a cut-out that surrounds part of the bend line
    if (pointInPoly(B.c0, H.poly) || pointInPoly(B.c1, H.poly)) best = 0;
    return best;
  }

  /**
   * Material past one end of bend k (end 0 = its first end, 1 = its last) inside the relief a bend needs: w wide and
   * D deep each side of the bend line. Material that belongs to another bend's zone is a corner, reported in `corner`
   * (the other bend). Returns {material: [p...], corner: k2 | -1}.
   */
  reliefAt(k, end, { w, D }) {
    const B = this.bends[k];
    const tau = end ? 1 : -1;
    const t0 = end ? B.L : 0;
    const depth = Math.max(D, B.h);
    const material = [];
    let corner = -1;
    for (const ft of [0.15, 0.4, 0.65, 0.9]) {
      for (let iv = -4; iv <= 4; iv++) {
        const v = (iv / 4) * depth * 0.95;
        const p = this.point(k, t0 + tau * ft * w, v);
        if (!this.inMaterial(p)) continue;
        const other = this.bends.findIndex((O, j) => j !== k && this.inZone(j, p, Math.max(O.h, 0.001) * 0.02));
        if (other >= 0) { corner = other; continue; }
        material.push(p);
      }
    }
    return { material, corner };
  }

  /**
   * Corner where bends k and j meet: the point where their tangent lines on the shared (base) side cross, and the
   * material left within `radius` of it on the base side.
   */
  cornerAt(k, j, radius) {
    const A = this.bends[k], B = this.bends[j];
    // the base side of each bend is the side the other bend's zone lies on
    const mid = (X) => add(X.c0, mul(X.u, X.L / 2));
    const sideOf = (X, p) => (dot(sub(p, X.c0), X.n) >= 0 ? 1 : -1);
    const sA = sideOf(A, mid(B)), sB = sideOf(B, mid(A));
    const pA = add(A.c0, mul(A.n, sA * A.h)), pB = add(B.c0, mul(B.n, sB * B.h));
    const den = crs(A.u, B.u);
    if (Math.abs(den) < 1e-9) return null; // parallel bends do not make a corner
    const tq = crs(sub(pB, pA), B.u) / den;
    const Q = add(pA, mul(A.u, tq));
    const material = [];
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * TAU;
      const p = add(Q, [radius * 0.9 * Math.cos(ang), radius * 0.9 * Math.sin(ang)]);
      // the base side of both tangent lines
      if (dot(sub(p, pA), mul(A.n, sA)) < 0 || dot(sub(p, pB), mul(B.n, sB)) < 0) continue;
      if (this.inMaterial(p) && !this.inZone(k, p) && !this.inZone(j, p)) material.push(p);
    }
    return { Q, material };
  }
}

/** Where along an edge a point lies (0..1). */
function fracOn(edge, p) {
  const ab = sub(edge.b, edge.a);
  const L2 = dot(ab, ab);
  return L2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, edge.a), ab) / L2)) : 0.5;
}

/** Median of numbers (0 for none). */
export function median(xs) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
