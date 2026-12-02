// GENERATIVE DESIGN's 2-axis cutting outcome as a flat profile: the column densities of the plate (one a grid column,
// src/sim/topo/mfg.js cut2) traced at a threshold into closed loops (marching squares over the brick grid's lines),
// smoothed, and fitted with lines and arcs (each arc through three of the loop's own points, so the pieces meet end to
// end), a loop that is round all the way a circle. The profile is what the plasma table cuts: a plate of the study's
// thickness (prismOf: its surface, caps triangulated), a sketch, and a DXF of true arcs. Pure numbers.
//
//   traceLoops(grid2, values, threshold) -> [[[u, v], ...] closed (last != first)]   grid2: {gu, gv} lines; values a cell
//   fitProfile(loops, {tol}) -> {loops: [{outer, items: [{kind: 'line', a, b} | {kind: 'arc', c, r, a, b, ccw} |
//                                {kind: 'circle', c, r}]}], area}
//   sampleLoop(loop, {stepDeg}) -> [[u, v]] (a closed polyline along the items)
//   prismOf(profile, {axis, s0, s1}) -> {positions, indices, faceRanges, faceTypes}   (the plate, faces: bottom, top, walls)
//   profileDXF(profile, {name}) -> the DXF text (inches; R12: LINE, ARC, CIRCLE on layer CUT)
import { writeDXF } from '../../io/dxf.js';

const TAU = Math.PI * 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
const cross2 = (a, b) => a[0] * b[1] - a[1] * b[0];

/** Signed area of a closed polyline (counter-clockwise positive). */
export function loopArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

/** Is p inside a closed polyline (even-odd)? */
export function insideLoop(p, pts) {
  let ins = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) ins = !ins;
  }
  return ins;
}

/**
 * Marching squares: the cells' values (nu x nv, row u fastest) averaged onto the grid's points (outside the grid 0), the
 * loops where they cross the threshold. A point exactly at the threshold counts as inside.
 */
export function traceLoops({ gu, gv }, values, threshold = 0.5) {
  const nu = gu.length - 1, nv = gv.length - 1;
  const cell = (i, j) => (i < 0 || j < 0 || i >= nu || j >= nv ? 0 : values[i + nu * j]);
  // node values on an extended grid (one ring of empty around it, so every loop closes)
  const U = [gu[0] - (gu[1] - gu[0]), ...gu, gu[nu] + (gu[nu] - gu[nu - 1])];
  const V = [gv[0] - (gv[1] - gv[0]), ...gv, gv[nv] + (gv[nv] - gv[nv - 1])];
  const NU = U.length, NV = V.length;
  const val = new Float64Array(NU * NV);
  for (let J = 0; J < NV; J++) for (let I = 0; I < NU; I++) {
    const i = I - 1, j = J - 1;
    // node (i, j) of the real grid touches cells (i-1..i, j-1..j)
    val[I + NU * J] = I === 0 || J === 0 || I === NU - 1 || J === NV - 1 ? 0 : (cell(i - 1, j - 1) + cell(i, j - 1) + cell(i - 1, j) + cell(i, j)) / 4;
  }
  const at = (I, J) => val[I + NU * J];
  // an edge crossing, welded by its edge: key -> point
  const pt = new Map();
  const cross = (I0, J0, I1, J1) => {
    const key = I0 === I1 ? `v${I0},${Math.min(J0, J1)}` : `h${Math.min(I0, I1)},${J0}`;
    let p = pt.get(key);
    if (!p) {
      const a = at(I0, J0), b = at(I1, J1), t = Math.abs(b - a) < 1e-12 ? 0.5 : (threshold - a) / (b - a);
      p = { key, p: [U[I0] + t * (U[I1] - U[I0]), V[J0] + t * (V[J1] - V[J0])] };
      pt.set(key, p);
    }
    return p;
  };
  // segments oriented with the inside on their right (fitProfile tells outer loops from holes by nesting)
  const next = new Map();
  const seg = (a, b) => { next.set(a.key, b); };
  for (let J = 0; J + 1 < NV; J++) for (let I = 0; I + 1 < NU; I++) {
    const c0 = at(I, J) >= threshold, c1 = at(I + 1, J) >= threshold, c2 = at(I + 1, J + 1) >= threshold, c3 = at(I, J + 1) >= threshold;
    const code = (c0 ? 1 : 0) | (c1 ? 2 : 0) | (c2 ? 4 : 0) | (c3 ? 8 : 0);
    if (code === 0 || code === 15) continue;
    const eB = () => cross(I, J, I + 1, J), eR = () => cross(I + 1, J, I + 1, J + 1), eT = () => cross(I, J + 1, I + 1, J + 1), eL = () => cross(I, J, I, J + 1);
    const mid = (at(I, J) + at(I + 1, J) + at(I + 1, J + 1) + at(I, J + 1)) / 4 >= threshold;
    // corners counter-clockwise 0 (bottom left), 1, 2, 3; the inside kept on the left of each segment
    switch (code) {
      case 1: seg(eL(), eB()); break;
      case 2: seg(eB(), eR()); break;
      case 3: seg(eL(), eR()); break;
      case 4: seg(eR(), eT()); break;
      case 5: if (mid) { seg(eL(), eT()); seg(eR(), eB()); } else { seg(eL(), eB()); seg(eR(), eT()); } break;
      case 6: seg(eB(), eT()); break;
      case 7: seg(eL(), eT()); break;
      case 8: seg(eT(), eL()); break;
      case 9: seg(eT(), eB()); break;
      case 10: if (mid) { seg(eB(), eL()); seg(eT(), eR()); } else { seg(eB(), eR()); seg(eT(), eL()); } break;
      case 11: seg(eT(), eR()); break;
      case 12: seg(eR(), eL()); break;
      case 13: seg(eR(), eB()); break;
      case 14: seg(eB(), eL()); break;
      default: break;
    }
  }
  const loops = [], used = new Set();
  for (const k of next.keys()) {
    if (used.has(k)) continue;
    const loop = [];
    let cur = k;
    while (cur && !used.has(cur)) { used.add(cur); loop.push(pt.get(cur).p); cur = next.get(cur)?.key; }
    if (loop.length >= 3) loops.push(dedupe(loop));
  }
  return loops.filter((l) => l.length >= 3 && Math.abs(loopArea(l)) > 1e-9);
}
function dedupe(l) { const out = []; for (const p of l) if (!out.length || len(sub(p, out[out.length - 1])) > 1e-9) out.push(p); if (out.length > 1 && len(sub(out[0], out[out.length - 1])) < 1e-9) out.pop(); return out; }

/** Taubin smoothing of a closed polyline (no shrinking). */
export function smoothLoop(pts, passes = 6) {
  let p = pts.map((x) => x.slice());
  const n = p.length;
  const step = (f) => { const q = p.map((x) => x.slice()); for (let i = 0; i < n; i++) { const a = p[(i + n - 1) % n], b = p[(i + 1) % n]; for (let k = 0; k < 2; k++) q[i][k] = p[i][k] + f * ((a[k] + b[k]) / 2 - p[i][k]); } p = q; };
  for (let s = 0; s < passes; s++) { step(0.5); step(-0.53); }
  return p;
}

/** The circle through three points (null when they are in line). */
export function circle3(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-14) return null;
  const a2 = a[0] ** 2 + a[1] ** 2, b2 = b[0] ** 2 + b[1] ** 2, c2 = c[0] ** 2 + c[1] ** 2;
  const cx = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const cy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { c: [cx, cy], r: Math.hypot(a[0] - cx, a[1] - cy) };
}
/** The least-squares circle of points (Kåsa). */
export function fitCircle(pts) {
  let sx = 0, sy = 0;
  for (const p of pts) { sx += p[0]; sy += p[1]; }
  const mx = sx / pts.length, my = sy / pts.length;
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const p of pts) {
    const u = p[0] - mx, v = p[1] - my;
    suu += u * u; svv += v * v; suv += u * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-18) return null;
  const b1 = (suuu + suvv) / 2, b2 = (svvv + svuu) / 2;
  const uc = (b1 * svv - b2 * suv) / det, vc = (suu * b2 - suv * b1) / det;
  const c = [uc + mx, vc + my];
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / pts.length);
  return { c, r };
}

const lineDev = (pts, i, j) => {
  const a = pts[i], b = pts[j], d = sub(b, a), L = len(d) || 1e-12;
  let worst = 0, at = i;
  for (let k = i + 1; k < j; k++) { const e = Math.abs(cross2(d, sub(pts[k], a))) / L; if (e > worst) { worst = e; at = k; } }
  return { worst, at };
};
/** An arc through pts[i], the run's middle point and pts[j]: its worst distance from the run's points; its sweep. */
function arcFit(pts, i, j) {
  const m = Math.floor((i + j) / 2);
  const C = circle3(pts[i], pts[m], pts[j]);
  if (!C) return null;
  let worst = 0;
  for (let k = i; k <= j; k++) worst = Math.max(worst, Math.abs(len(sub(pts[k], C.c)) - C.r));
  // the sweep from i to j through m, and its turn
  const ang = (p) => Math.atan2(p[1] - C.c[1], p[0] - C.c[0]);
  const ccw = cross2(sub(pts[m], pts[i]), sub(pts[j], pts[m])) > 0;
  let sw = ang(pts[j]) - ang(pts[i]);
  if (ccw) { while (sw <= 0) sw += TAU; } else { while (sw >= 0) sw -= TAU; }
  return { ...C, worst, sweep: Math.abs(sw), ccw };
}

/** Lines and arcs along an open run of points (end points kept), each within tol of the points it stands for. */
function fitRun(pts, i, j, tol, out, depth = 0) {
  if (j - i <= 1) { out.push({ kind: 'line', a: pts[i], b: pts[j] }); return; }
  const L = lineDev(pts, i, j);
  if (L.worst <= tol) { out.push({ kind: 'line', a: pts[i], b: pts[j] }); return; }
  if (j - i >= 4) {
    const A = arcFit(pts, i, j);
    if (A && A.worst <= tol && A.sweep < 1.6 * Math.PI && A.r < 1e4 * tol) { out.push({ kind: 'arc', c: A.c, r: A.r, a: pts[i], b: pts[j], ccw: A.ccw }); return; }
  }
  if (depth > 60) { for (let k = i; k < j; k++) out.push({ kind: 'line', a: pts[k], b: pts[k + 1] }); return; }
  const at = L.at > i && L.at < j ? L.at : Math.floor((i + j) / 2);
  fitRun(pts, i, at, tol, out, depth + 1);
  fitRun(pts, at, j, tol, out, depth + 1);
}

/** Lines in a row that are one line (within tol) merged; arcs on one circle in a row merged. */
function mergeItems(items, tol) {
  const out = [];
  for (const it of items) {
    const prev = out[out.length - 1];
    if (prev && prev.kind === 'line' && it.kind === 'line') {
      const d = sub(it.b, prev.a), L = len(d) || 1e-12;
      if (Math.abs(cross2(d, sub(prev.b, prev.a))) / L <= tol / 2) { prev.b = it.b; continue; }
    }
    out.push({ ...it });
  }
  return out;
}

/**
 * The fitted profile: each loop smoothed, then a circle when every point is within tol of one, else lines and arcs
 * from its sharpest point around. Loops that enclose others are outer (counter-clockwise), the ones inside are holes.
 */
export function fitProfile(loops, { tol = 0.02, smooth = 6, minArea = 0 } = {}) {
  const fitted = [];
  for (const raw of loops) {
    const area = loopArea(raw);
    if (Math.abs(area) <= minArea) continue;
    const pts = smooth ? smoothLoop(raw, smooth) : raw;
    const C = fitCircle(pts);
    if (C && pts.length >= 8 && pts.every((p) => Math.abs(len(sub(p, C.c)) - C.r) <= tol)) { fitted.push({ area, items: [{ kind: 'circle', c: C.c, r: C.r }], pts }); continue; }
    // start at the sharpest turn (a corner stays a corner)
    let s = 0, sharp = -1;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = sub(pts[i], pts[(i + n - 1) % n]), b = sub(pts[(i + 1) % n], pts[i]);
      const t = Math.abs(Math.atan2(cross2(a, b), a[0] * b[0] + a[1] * b[1]));
      if (t > sharp) { sharp = t; s = i; }
    }
    const ring = [...pts.slice(s), ...pts.slice(0, s), pts[s]];
    const items = [];
    // split the ring once at its farthest point from the start (an open run each way)
    let far = 1, fd = -1;
    for (let k = 1; k < ring.length - 1; k++) { const d = len(sub(ring[k], ring[0])); if (d > fd) { fd = d; far = k; } }
    fitRun(ring, 0, far, tol, items);
    fitRun(ring, far, ring.length - 1, tol, items);
    fitted.push({ area, items: mergeItems(items, tol), pts });
  }
  // outer or hole: inside an odd number of the others
  for (const f of fitted) {
    const p = f.pts[0];
    const depth = fitted.filter((g) => g !== f && insideLoop(p, g.pts)).length;
    f.outer = depth % 2 === 0;
  }
  const area = fitted.reduce((s, f) => s + (f.outer ? 1 : -1) * Math.abs(f.area), 0);
  return { loops: fitted.map(({ outer, items }) => ({ outer, items })), area };
}

/** A loop's items as a closed polyline (arcs every stepDeg degrees at most), counter-clockwise for an outer loop. */
export function sampleLoop(loop, { stepDeg = 6 } = {}) {
  const out = [];
  for (const it of loop.items) {
    if (it.kind === 'circle') {
      const n = Math.max(24, Math.ceil(360 / stepDeg));
      for (let k = 0; k < n; k++) { const t = (TAU * k) / n; out.push([it.c[0] + it.r * Math.cos(t), it.c[1] + it.r * Math.sin(t)]); }
      continue;
    }
    if (it.kind === 'line') { out.push(it.a.slice()); continue; }
    const a0 = Math.atan2(it.a[1] - it.c[1], it.a[0] - it.c[0]), a1 = Math.atan2(it.b[1] - it.c[1], it.b[0] - it.c[0]);
    let sw = a1 - a0;
    if (it.ccw) { while (sw <= 0) sw += TAU; } else { while (sw >= 0) sw -= TAU; }
    const n = Math.max(2, Math.ceil(Math.abs(sw) / ((stepDeg * Math.PI) / 180)));
    for (let k = 0; k < n; k++) { const t = a0 + (sw * k) / n; out.push([it.c[0] + it.r * Math.cos(t), it.c[1] + it.r * Math.sin(t)]); }
  }
  const pts = dedupe(out);
  const want = loop.outer ? 1 : -1;
  return Math.sign(loopArea(pts)) === want ? pts : pts.reverse();
}

// ------------------------------------------------------------------ triangulating a profile with holes
/** Holes joined to their outer loop by a bridge each (the nearest point the bridge can reach without crossing). */
function bridgeHoles(outer, holes) {
  let poly = outer.slice();
  const segsCross = (a, b, c, d) => {
    const o = (p, q, r) => Math.sign(cross2(sub(q, p), sub(r, p)));
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  };
  const sorted = holes.map((h) => ({ h, mx: Math.max(...h.map((p) => p[0])) })).sort((x, y) => y.mx - x.mx);
  for (const { h } of sorted) {
    let hi = 0;
    for (let i = 1; i < h.length; i++) if (h[i][0] > h[hi][0]) hi = i;
    const hp = h[hi];
    const cands = poly.map((p, i) => ({ i, d: len(sub(p, hp)) })).sort((a, b) => a.d - b.d);
    const others = sorted.map((s) => s.h).filter((x) => x !== h);
    let pick = cands[0].i;
    for (const { i } of cands) {
      const q = poly[i];
      let bad = false;
      for (let k = 0; k < poly.length && !bad; k++) { const a = poly[k], b = poly[(k + 1) % poly.length]; if (segsCross(hp, q, a, b)) bad = true; }
      for (const o of [h, ...others]) for (let k = 0; k < o.length && !bad; k++) { const a = o[k], b = o[(k + 1) % o.length]; if (segsCross(hp, q, a, b)) bad = true; }
      if (!bad) { pick = i; break; }
    }
    const ring = [...h.slice(hi), ...h.slice(0, hi), hp];
    poly = [...poly.slice(0, pick + 1), ...ring, poly[pick], ...poly.slice(pick + 1)];
  }
  return poly;
}
/** Ear clipping of a simple counter-clockwise polygon (bridged holes allowed): triangles as index triples. */
export function earClip(pts) {
  const n = pts.length, idx = Array.from({ length: n }, (_, i) => i), tris = [];
  const area = (a, b, c) => cross2(sub(pts[b], pts[a]), sub(pts[c], pts[a]));
  const inTri = (p, a, b, c) => {
    const A = pts[a], B = pts[b], C = pts[c];
    const d1 = cross2(sub(B, A), sub(p, A)), d2 = cross2(sub(C, B), sub(p, B)), d3 = cross2(sub(A, C), sub(p, C));
    return d1 > 1e-14 && d2 > 1e-14 && d3 > 1e-14;
  };
  let guard = 0;
  while (idx.length > 3 && guard++ < 10 * n * n) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length], b = idx[k], c = idx[(k + 1) % idx.length];
      if (area(a, b, c) <= 1e-14) continue;
      let ok = true;
      for (const q of idx) {
        if (q === a || q === b || q === c) continue;
        const P = pts[q];
        // a bridge's twin points sit on the ear's corners: not inside it
        if ((P[0] === pts[a][0] && P[1] === pts[a][1]) || (P[0] === pts[b][0] && P[1] === pts[b][1]) || (P[0] === pts[c][0] && P[1] === pts[c][1])) continue;
        if (inTri(P, a, b, c)) { ok = false; break; }
      }
      if (!ok) continue;
      tris.push(a, b, c);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // nothing clips cleanly (rounding): take the flattest corner and go on
      let best = 0, bv = -Infinity;
      for (let k = 0; k < idx.length; k++) { const v = area(idx[(k + idx.length - 1) % idx.length], idx[k], idx[(k + 1) % idx.length]); if (v > bv) { bv = v; best = k; } }
      const a = idx[(best + idx.length - 1) % idx.length], b = idx[best], c = idx[(best + 1) % idx.length];
      if (bv > 0) tris.push(a, b, c);
      idx.splice(best, 1);
    }
  }
  if (idx.length === 3 && area(idx[0], idx[1], idx[2]) > 0) tris.push(...idx);
  return tris;
}

/** Each outer loop with the holes inside it: [{outer: pts, holes: [pts]}] (sampled). */
export function regionsOf(profile, opts) {
  const S = profile.loops.map((l) => ({ outer: l.outer, pts: sampleLoop(l, opts) }));
  const outs = S.filter((s) => s.outer).map((s) => ({ outer: s.pts, holes: [] }));
  for (const h of S.filter((s) => !s.outer)) {
    const host = outs.filter((o) => insideLoop(h.pts[0], o.outer)).sort((a, b) => Math.abs(loopArea(a.outer)) - Math.abs(loopArea(b.outer)))[0];
    if (host) host.holes.push(h.pts);
  }
  return outs;
}

/**
 * The plate: the profile cut through from s0 to s1 along axis (the profile's u, v are the axes after it: x -> (y, z),
 * y -> (z, x), z -> (x, y)). Faces: 0 bottom, 1 top, then one a loop's wall.
 */
export function prismOf(profile, { axis = 2, s0 = 0, s1 = 0.25, stepDeg = 6 } = {}) {
  const P = [], I = [], ranges = [], types = [];
  const p = (axis + 1) % 3, q = (axis + 2) % 3;
  // one point a spot (the caps' corners are the walls' corners: the surface closes)
  const seen = new Map();
  const at = (uv, s) => {
    const key = `${Math.round(uv[0] * 1e7)},${Math.round(uv[1] * 1e7)},${s === s0 ? 0 : 1}`;
    let k = seen.get(key);
    if (k === undefined) { const v = [0, 0, 0]; v[p] = uv[0]; v[q] = uv[1]; v[axis] = s; P.push(...v); k = P.length / 3 - 1; seen.set(key, k); }
    return k;
  };
  const regions = regionsOf(profile, { stepDeg });
  const caps = [[], []];
  for (const r of regions) {
    const poly = bridgeHoles(r.outer, r.holes);
    const tri = earClip(poly);
    for (const [s, up] of [[s0, false], [s1, true]]) {
      const base = poly.map((uv) => at(uv, s));
      for (let k = 0; k < tri.length; k += 3) caps[up ? 1 : 0].push(...(up ? [base[tri[k]], base[tri[k + 1]], base[tri[k + 2]]] : [base[tri[k]], base[tri[k + 2]], base[tri[k + 1]]]));
    }
  }
  for (const c of caps) { ranges.push(I.length, c.length); types.push('PLANE'); I.push(...c); }
  for (const r of regions) for (const loop of [r.outer, ...r.holes]) {
    const s = I.length;
    for (let k = 0; k < loop.length; k++) {
      const a = loop[k], b = loop[(k + 1) % loop.length];
      const a0 = at(a, s0), b0 = at(b, s0), a1 = at(a, s1), b1 = at(b, s1);
      I.push(a0, b0, b1, a0, b1, a1);
    }
    ranges.push(s, I.length - s); types.push('BSPLINE');
  }
  return { positions: Float32Array.from(P), indices: Uint32Array.from(I), faceRanges: Int32Array.from(ranges), faceTypes: types };
}

/** The profile as a DXF (inches) for the cutting table: true arcs and circles, lines; on layer CUT. */
export function profileDXF(profile) {
  const deg = (a) => { let d = (a * 180) / Math.PI; while (d < 0) d += 360; while (d >= 360) d -= 360; return d; };
  const ents = [];
  for (const l of profile.loops) for (const it of l.items) {
    if (it.kind === 'line') ents.push({ type: 'LINE', layer: 'CUT', a: it.a, b: it.b });
    else if (it.kind === 'circle') ents.push({ type: 'CIRCLE', layer: 'CUT', c: it.c, r: it.r });
    else {
      // DXF arcs run counter-clockwise: a clockwise arc is written from its end to its start
      const A = Math.atan2(it.a[1] - it.c[1], it.a[0] - it.c[0]), B = Math.atan2(it.b[1] - it.c[1], it.b[0] - it.c[0]);
      ents.push({ type: 'ARC', layer: 'CUT', c: it.c, r: it.r, start: deg(it.ccw ? A : B), end: deg(it.ccw ? B : A) });
    }
  }
  return writeDXF({ units: 'in', layers: [{ name: 'CUT', color: 7 }], entities: ents });
}

// --- 0.116.0 m116 --- the preserve geometry exact in a 2-axis plate
/**
 * A body's section in the plate (its triangles cut by the plane s along axis, in the profile's u, v): its outline as
 * line pieces, and the loops of it that are round (a ring's hole, a round boss) as circles. -> {lines: [{a, b}], circles: [{c, r}]}
 */
export function sectionOf(body, { axis = 2, s = 0 } = {}) {
  const p = (axis + 1) % 3, q = (axis + 2) % 3, P = body.positions, I = body.indices;
  const segs = [];
  for (let t = 0; t < I.length; t += 3) {
    const V = [0, 1, 2].map((k) => [P[3 * I[t + k]], P[3 * I[t + k] + 1], P[3 * I[t + k] + 2]]);
    const d = V.map((v) => v[axis] - s);
    if (d.every((x) => Math.abs(x) < 1e-9)) continue; // a face in the plane: its edges come from the walls
    const pts = [];
    for (let k = 0; k < 3; k++) {
      const a = V[k], b = V[(k + 1) % 3], da = d[k], db = d[(k + 1) % 3];
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const f = da / (da - db); pts.push([a[p] + f * (b[p] - a[p]), a[q] + f * (b[q] - a[q])]); }
      else if (Math.abs(da) < 1e-12) pts.push([a[p], a[q]]);
    }
    const u = dedupe(pts);
    if (u.length === 2) segs.push({ a: u[0], b: u[1] });
  }
  // chain the pieces into loops (by their ends)
  const key = (x) => `${Math.round(x[0] * 1e6)},${Math.round(x[1] * 1e6)}`;
  const at = new Map();
  segs.forEach((g, i) => { for (const e of [g.a, g.b]) { const k = key(e); if (!at.has(k)) at.set(k, []); at.get(k).push(i); } });
  const used = new Set(), loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used.has(i)) continue;
    const loop = [segs[i].a, segs[i].b];
    used.add(i);
    for (;;) {
      const nx = (at.get(key(loop[loop.length - 1])) || []).find((j) => !used.has(j));
      if (nx === undefined) break;
      used.add(nx);
      const g = segs[nx];
      loop.push(key(g.a) === key(loop[loop.length - 1]) ? g.b : g.a);
    }
    if (loop.length > 3 && key(loop[0]) === key(loop[loop.length - 1])) loops.push(dedupe(loop));
  }
  const lines = [], circles = [];
  for (const l of loops) {
    const C = l.length >= 8 ? fitCircle(l) : null;
    if (C && l.every((x) => Math.abs(len(sub(x, C.c)) - C.r) <= 0.01 * C.r + 1e-6)) { circles.push(C); continue; }
    for (let k = 0; k < l.length; k++) lines.push({ a: l[k], b: l[(k + 1) % l.length] });
  }
  return { lines: mergeCollinear(lines), circles };
}
function mergeCollinear(lines) {
  const out = [];
  for (const g of lines) {
    const prev = out[out.length - 1];
    if (prev && len(sub(prev.b, g.a)) < 1e-9) {
      const d1 = sub(prev.b, prev.a), d2 = sub(g.b, g.a);
      if (Math.abs(cross2(d1, d2)) <= 1e-9 * len(d1) * len(d2) && d1[0] * d2[0] + d1[1] * d2[1] > 0) { prev.b = g.b; continue; }
    }
    out.push({ a: g.a.slice(), b: g.b.slice() });
  }
  return out;
}

/**
 * The fitted profile with the preserve geometry made exact: a fitted line that runs along an edge of a preserve
 * section or of the plate's box (both its ends within tol of that edge's line, within 6 degrees of it) is put on it,
 * the corner where two such lines meet at their crossing; a fitted circle within tol of a preserve circle (a ring's
 * hole) becomes it; lines in a row on one line are one. targets: {lines: [{a, b}], circles: [{c, r}]}
 */
export function snapProfile(profile, targets, { tol = 0.05, box = null } = {}) {
  const T = (targets.lines || []).filter((g) => len(sub(g.b, g.a)) > 1e-9);
  const lineOf = (g) => { const d = sub(g.b, g.a), L = len(d); return { o: g.a, d: [d[0] / L, d[1] / L], a: g.a, b: g.b, L }; };
  const TL = T.map(lineOf);
  const distTo = (x, l) => Math.abs(cross2(l.d, sub(x, l.o)));
  const along = (x, l) => (x[0] - l.o[0]) * l.d[0] + (x[1] - l.o[1]) * l.d[1];
  const proj = (x, l) => { const t = along(x, l); return [l.o[0] + t * l.d[0], l.o[1] + t * l.d[1]]; };
  const meet = (l1, l2) => { const den = cross2(l1.d, l2.d); if (Math.abs(den) < 1e-9) return null; const t = cross2(sub(l2.o, l1.o), l2.d) / den; return [l1.o[0] + t * l1.d[0], l1.o[1] + t * l1.d[1]]; };
  const loops = profile.loops.map((loop) => {
    // an arc hardly bent (it strays less than tol/2 from its chord: a wall traced as a long flat arc) is a line
    const items = loop.items.map((it) => {
      const o = { ...it, a: it.a?.slice(), b: it.b?.slice(), c: it.c?.slice() };
      if (o.kind === 'arc') { const ch = len(sub(o.b, o.a)), sag = o.r - Math.sqrt(Math.max(0, o.r * o.r - (ch * ch) / 4)); if (sag < tol / 2 && len(sub(arcMid(o), [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2])) < tol / 2) return { kind: 'line', a: o.a, b: o.b }; }
      return o;
    });
    // circles onto preserve circles
    for (const it of items) if (it.kind === 'circle') {
      const C = (targets.circles || []).find((c) => len(sub(c.c, it.c)) <= tol && Math.abs(c.r - it.r) <= tol);
      if (C) { it.c = C.c.slice(); it.r = C.r; it.exact = true; }
    }
    // each line's edge to sit on (both ends near its line, alongside its extent, parallel within 6 degrees)
    const on = items.map((it) => {
      if (it.kind !== 'line') return null;
      const d = sub(it.b, it.a), L = len(d);
      if (L < 1e-9) return null;
      let best = null, bd = Infinity;
      for (const l of TL) {
        if (Math.abs(cross2(l.d, d)) / L > Math.sin((6 * Math.PI) / 180)) continue;
        const e = Math.max(distTo(it.a, l), distTo(it.b, l));
        if (e > tol) continue;
        const ta = along(it.a, l), tb = along(it.b, l);
        if (Math.max(ta, tb) < -tol || Math.min(ta, tb) > l.L + tol) continue;
        if (e < bd) { bd = e; best = l; }
      }
      return best;
    });
    // move the corners: where two snapped lines meet, their crossing; else onto the one snapped line
    const n = items.length;
    for (let k = 0; k < n; k++) {
      const A = items[k], B = items[(k + 1) % n], la = on[k], lb = on[(k + 1) % n];
      let x = null;
      if (la && lb) x = la === lb ? proj(A.b, la) : meet(la, lb);
      else if (la) x = proj(A.b, la);
      else if (lb) x = proj(B.a, lb);
      if (!x || len(sub(x, A.b)) > 3 * tol) continue;
      // an arc keeps its middle: it goes through its new end, its middle and its other end
      for (const [it, end] of [[A, 'b'], [B, 'a']]) {
        if (it.kind === 'arc') {
          const m = arcMid(it);
          it[end] = x.slice();
          const C = circle3(it.a, m, it.b);
          if (C) { it.c = C.c; it.r = C.r; }
        } else if (it.kind === 'line') it[end] = x.slice();
      }
    }
    for (let k = 0; k < n; k++) if (on[k]) items[k].exact = true;
    // nothing past the plate's box (a corner the smoothing pushed out): the ends kept inside it
    if (box) {
      const cl = (x) => [Math.min(box[2], Math.max(box[0], x[0])), Math.min(box[3], Math.max(box[1], x[1]))];
      for (const it of items) for (const end of ['a', 'b']) if (it[end]) {
        const y = cl(it[end]);
        if (len(sub(y, it[end])) > 1e-12) { if (it.kind === 'arc') { const m = arcMid(it); it[end] = y; const C = circle3(it.a, m, it.b); if (C) { it.c = C.c; it.r = C.r; } } else it[end] = y; }
      }
    }
    return { ...loop, items: mergeItems(items.filter((it) => it.kind !== 'line' || len(sub(it.b, it.a)) > 1e-9), 1e-7) };
  });
  return { ...profile, loops };
}
const arcMid = (it) => {
  const A = Math.atan2(it.a[1] - it.c[1], it.a[0] - it.c[0]), B = Math.atan2(it.b[1] - it.c[1], it.b[0] - it.c[0]);
  let sw = B - A;
  if (it.ccw) { while (sw <= 0) sw += TAU; } else { while (sw >= 0) sw -= TAU; }
  return [it.c[0] + it.r * Math.cos(A + sw / 2), it.c[1] + it.r * Math.sin(A + sw / 2)];
};
// --- end 0.116.0 m116 ---

/** The profile's pieces counted: {lines, arcs, circles, loops, holes}. */
export function profileCounts(profile) {
  const c = { lines: 0, arcs: 0, circles: 0, loops: profile.loops.length, holes: profile.loops.filter((l) => !l.outer).length };
  for (const l of profile.loops) for (const it of l.items) c[it.kind === 'line' ? 'lines' : it.kind === 'arc' ? 'arcs' : 'circles']++;
  return c;
}
