// Sheet metal unfolding: B-rep based flat pattern.
//
// The body is a sheet of uniform thickness T made of planar faces joined by cylindrical bends. Starting from
// a stationary planar face, every face on the same side of the sheet (the "A side": reachable through
// tangent-continuous edges) is mapped into the stationary plane. Planar faces move rigidly; a bend face is
// unrolled about its axis with the neutral fiber at radius Rin + K*T, so each bend contributes its bend
// allowance BA = angle * (Rin + K*T). Edges of A-side faces that are not shared with another A-side face form
// the blank outline (outer profile + interior cut-outs); shared tangent edges are the bend extent lines.
import { V, regionToFace, R } from '../occ.js';
import { topology, normalAt, onFace, faceArea, rotVec } from './topo.js';
import { HEM_DEDUCTION_TYPES, deductedAllowance } from '../../sheet/hemgeom.js';

const TAU = Math.PI * 2;

// ------------------------------------------------------------------ small 3x3 helpers (row-major arrays)
const matFromCols = (a, b, c) => [[a[0], b[0], c[0]], [a[1], b[1], c[1]], [a[2], b[2], c[2]]];
const matT = (m) => [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]];
const matMul = (a, b) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]));
const matVec = (m, v) => [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];
const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** Rigid map p -> Rm p + t (planar faces). */
function planeMap(Rm, t) {
  return {
    kind: 'plane', Rm, t,
    apply: (p) => V.add(matVec(Rm, p), t),
    dir: (d) => matVec(Rm, d),
  };
}

/** Unrolling map for a cylindrical (bend) face. */
function cylMap({ o, ax, rho0, sgn, Rn, rIn, aRef, Xf, axf, wf, convex, r }) {
  const phiOf = (p) => {
    const q = V.sub(p, o);
    const rr = V.sub(q, V.mul(ax, V.dot(q, ax)));
    const rho = V.norm(rr);
    let ph = sgn * Math.atan2(V.dot(ax, V.cross(rho0, rho)), V.dot(rho0, rho));
    if (ph < -1e-7) ph += TAU;
    return Math.max(ph, 0);
  };
  const aOf = (p) => V.dot(V.sub(p, o), ax) - aRef;
  return {
    kind: 'cyl', o, ax, rho0, sgn, Rn, rIn, aRef, Xf, axf, wf, convex, r,
    phiOf, aOf,
    apply: (p) => V.add(V.add(Xf, V.mul(axf, aOf(p))), V.mul(wf, phiOf(p) * Rn)),
    at: (s, a) => V.add(V.add(Xf, V.mul(axf, a)), V.mul(wf, s)),
  };
}

/** A corner closure with a Straight line transition holds this bend's end (inside radius rIn, a point p on it). */
function straightAt(lines, rIn, p, scale) {
  const tolR = 1e-6 * scale + 1e-7;
  return lines.some((x) => x.type === 'line' && (x.r || []).some((r) => Math.abs(r - rIn) < tolR) && V.dist(x.p, p) <= (x.reach || 0));
}

/** The angle a bend face sweeps about its axis as seen from a cylinder map (radians). */
function faceSweep(f, cm) {
  let mx = 0;
  try {
    for (const e of f.face.edges) {
      const n = e.geomType === 'LINE' ? 1 : 12;
      for (let i = 0; i <= n; i++) { const p = e.pointAt(i / n); const ph = cm.phiOf([p.x, p.y, p.z]); p.delete?.(); if (ph < TAU - 1e-6) mx = Math.max(mx, ph); }
      e.delete?.();
    }
  } catch { /* */ }
  return mx;
}

/**
 * Unfold a sheet body.
 * @param shape replicad solid
 * @param opts {T, K, stationary (face index | null), quality, hems, hemD, lines}
 *   (0.102.0) hems: the body's hem folds (meta.hems: {type, r, angle, fold, extra?}): a bend that is one is tagged
 *   `hem` (and `hemFold`), and a flat or double hem's fold takes 2 (r + T) - hemD of the flat when the rule has a Hem
 *   deduction (hemD inches; null = the bend math). lines: corner closures drawn with a Straight line bend transition
 *   ({p, r: [radii], reach}): a bend's end cut obliquely near p is drawn as the straight line between its ends.
 * @returns {frame, outer, holes, bends, extents, size, warnings, stationary, aFaces, flatShape}
 */
export function unfoldSheet(shape, { T, K = 0.44, stationary = null, quality = 1, buildSolid = true, hems = null, hemD = null, lines = null } = {}) {
  const topo = topology(shape);
  try {
    return unfoldTopo(topo, shape, { T, K, stationary, quality, buildSolid, hems, hemD, lines });
  } finally {
    topo.dispose();
  }
}

/** The unfold options a sheet body record asks for: its rule's T and K, its hem folds and corner transitions. */
export function unfoldOpts(rec) {
  const sm = rec?.meta?.sheet || {};
  const m = rec?.meta || {};
  return { T: sm.T, K: sm.K ?? 0.44, hems: m.hems || null, hemD: Number.isFinite(sm.hemD) ? sm.hemD : null, lines: m.transitions || null };
}

/**
 * The hem fold a bend is (its inside radius and, when the radius alone does not tell, its angle in degrees) or null.
 */
export function matchHem(hems, rIn, angleDeg, scale = 1) {
  if (!hems?.length) return null;
  const tolR = 1e-6 * scale + 1e-7;
  const cands = hems.filter((t) => Math.abs(t.r - rIn) < tolR);
  if (!cands.length) return null;
  let best = null;
  for (const t of cands) { const d = Math.abs(t.angle - angleDeg); if (!best || d < best.d) best = { t, d }; }
  return best && best.d < 5 ? best.t : null;
}

function bboxDiagOf(shape) {
  try {
    const bb = shape.boundingBox; const b = bb.bounds; bb.delete?.();
    return V.dist(b[0], b[1]);
  } catch { return 10; }
}

function unfoldTopo(topo, shape, { T, K, stationary, quality, buildSolid, hems = null, hemD = null, lines = null }) {
  const warnings = [];
  const scale = Math.max(bboxDiagOf(shape), 1e-3);
  const eps = Math.max(Math.min(T * 0.3, scale * 1e-3), 1e-5);
  const onTol = eps * 0.05;
  const faces = topo.faces;
  if (!(T > 0)) throw new Error('Sheet thickness is not set');

  // ---------------------------------------------------------------- stationary face
  let s = Number.isInteger(stationary) && faces[stationary]?.g.type === 'plane' ? stationary : -1;
  if (s < 0) {
    // largest planar face; near-ties prefer the face looking up (+Z), then toward +Y / +X
    const planes = faces.filter((f) => f.g.type === 'plane').map((f) => ({ f, a: faceArea(f.face) }));
    const amax = Math.max(...planes.map((p) => p.a));
    const pref = (n) => n[2] * 100 + n[1] * 10 + n[0];
    let best = null;
    for (const p of planes) {
      if (p.a < amax * 0.995) continue;
      if (!best || pref(p.f.g.n) > pref(best.f.g.n) + 1e-9) best = p;
    }
    if (best) s = best.f.index;
  }
  if (s < 0) throw new Error('The body has no planar face to keep stationary');
  const sf = faces[s];
  const nS = sf.g.n;
  // flat frame: origin at the face center, x along the face's longest straight edge
  const c0 = sf.face.center; const oS = [c0.x, c0.y, c0.z]; c0.delete?.();
  let uS = null, bestLen = -1;
  for (const h of sf.edges) {
    const e = topo.edges.get(h).g;
    if (e.type === 'LINE' && e.len > bestLen) { bestLen = e.len; uS = e.line.d; }
  }
  if (!uS) { const t = Math.abs(nS[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]; uS = V.norm(V.cross(t, nS)); }
  uS = V.norm(V.sub(uS, V.mul(nS, V.dot(uS, nS))));
  const vS = V.norm(V.cross(nS, uS));
  const to2 = (P) => { const d = V.sub(P, oS); return [V.dot(d, uS), V.dot(d, vS)]; };

  // ---------------------------------------------------------------- BFS over the A side
  const maps = new Map();
  maps.set(s, planeMap(I3, [0, 0, 0]));
  const queue = [s];
  const unsupported = new Set();

  /** Folded direction pointing from line L (point m, dir l) into face f (A-normal z at m); probe step e. */
  const intoDir1 = (f, m, l, z, e) => {
    if (f.g.type === 'plane') {
      const v = V.norm(V.cross(z, l));
      if (onFace(f.face, V.add(m, V.mul(v, e)), onTol)) return v;
      if (onFace(f.face, V.sub(m, V.mul(v, e)), onTol)) return V.mul(v, -1);
      return null;
    }
    if (f.g.type === 'cyl') {
      const { o, ax, r } = f.g;
      const q = V.sub(m, o);
      const rho = V.norm(V.sub(q, V.mul(ax, V.dot(q, ax))));
      const t = V.norm(V.cross(ax, rho));
      const da = e / Math.max(r, 1e-9);
      const pt = (sg) => V.add(V.add(o, V.mul(ax, V.dot(q, ax))), V.mul(V.add(V.mul(rho, Math.cos(da)), V.mul(t, Math.sin(da) * sg)), r));
      if (onFace(f.face, pt(1), onTol)) return t;
      if (onFace(f.face, pt(-1), onTol)) return V.mul(t, -1);
      return null;
    }
    return null;
  };
  // a hole or notch right at the line can swallow the probe: try other points along it and a shorter step
  const intoDir = (f, m, l, z, g = null) => {
    const pts = g && g.type === 'LINE' ? [0.5, 0.25, 0.75, 0.1, 0.9].map((t) => V.add(g.a, V.mul(V.sub(g.b, g.a), t))) : [m];
    for (const e of [eps, eps / 8]) for (const p of pts) { const r = intoDir1(f, p, l, z, e); if (r) return r; }
    return null;
  };

  const sameCyl = (a, b) => a.type === 'cyl' && b.type === 'cyl' && Math.abs(Math.abs(V.dot(a.ax, b.ax)) - 1) < 1e-7
    && Math.abs(a.r - b.r) < 1e-7 * scale + 1e-9
    && V.len(V.cross(V.sub(b.o, a.o), a.ax)) < 1e-6 * scale;

  while (queue.length) {
    const i = queue.shift();
    const fi = faces[i];
    const mi = maps.get(i);
    for (const h of fi.edges) {
      const er = topo.edges.get(h);
      for (const j of er.faces) {
        if (j === i || maps.has(j)) continue;
        const fj = faces[j];
        if (fj.g.type !== 'plane' && fj.g.type !== 'cyl') {
          // tangent but unsupported surface -> warn once
          continue;
        }
        const m = er.g.mid();
        const ni = normalAt(fi.face, m), nj = normalAt(fj.face, m);
        if (V.dot(ni, nj) < 0.9995) continue; // sharp edge: side face or a sharp corner
        // same-surface neighbours share the map
        if (fi.g.type === 'plane' && fj.g.type === 'plane') { maps.set(j, mi); queue.push(j); continue; }
        if (fi.g.type === 'cyl' && fj.g.type === 'cyl' && sameCyl(fi.g, fj.g)) { maps.set(j, mi); queue.push(j); continue; }
        if (er.g.type !== 'LINE') { unsupported.add(j); continue; }
        const l = er.g.line.d;
        const z = nj;
        const wIntoJ = intoDir(fj, m, l, z, er.g);
        const wIntoI = intoDir(fi, m, l, z, er.g);
        if (!wIntoJ || !wIntoI) { warnings.push('Could not orient a bend transition'); continue; }
        // flat frame at L, seen from the parent map
        const Xf = mi.apply(m);
        let lf, wfIntoI;
        if (mi.kind === 'plane') { lf = mi.dir(l); wfIntoI = mi.dir(wIntoI); }
        else {
          lf = V.mul(mi.axf, Math.sign(V.dot(l, mi.ax)) || 1);
          const q = V.sub(m, mi.o);
          const rhoL = V.norm(V.sub(q, V.mul(mi.ax, V.dot(q, mi.ax))));
          const tInc = V.mul(V.cross(mi.ax, rhoL), mi.sgn);
          wfIntoI = V.dot(wIntoI, tInc) > 0 ? mi.wf : V.mul(mi.wf, -1);
        }
        const wfJ = V.mul(wfIntoI, -1);
        if (fj.g.type === 'plane') {
          const F3 = matFromCols(l, wIntoJ, z);
          const Ff = matFromCols(lf, wfJ, nS);
          if (Math.sign(det3(F3)) !== Math.sign(det3(Ff))) warnings.push('Inconsistent sheet orientation near a bend');
          const Rm = matMul(Ff, matT(F3));
          const t = V.sub(Xf, matVec(Rm, m));
          maps.set(j, planeMap(Rm, t));
        } else {
          const g = fj.g;
          const rho0 = g.convex ? z : V.mul(z, -1);
          const sgn = Math.sign(V.dot(V.cross(g.ax, rho0), wIntoJ)) || 1;
          const rIn = g.convex ? g.r - T : g.r;
          if (rIn < -1e-9) warnings.push('A bend radius is smaller than the sheet thickness');
          let Rn = Math.max(rIn, 0) + K * T;
          const axf = V.mul(lf, Math.sign(V.dot(g.ax, l)) || 1);
          const aRef = V.dot(V.sub(m, g.o), g.ax);
          let cm = cylMap({ o: g.o, ax: g.ax, rho0, sgn, Rn, rIn, aRef, Xf, axf, wf: wfJ, convex: g.convex, r: g.r });
          // (0.102.0) a hem's fold: tagged, and with the rule's Hem deduction a flat or double hem's fold takes what
          // the shop's number says (its neutral radius set so the bend's length is exactly that)
          const tag = hems ? matchHem(hems, rIn, faceSweep(fj, cm) * 180 / Math.PI, scale) : null;
          const deduct = !!tag && hemD !== null && Number.isFinite(hemD) && HEM_DEDUCTION_TYPES.has(tag.type);
          if (deduct) {
            Rn = deductedAllowance(tag, T, hemD) / (tag.angle * Math.PI / 180);
            cm = cylMap({ o: g.o, ax: g.ax, rho0, sgn, Rn, rIn, aRef, Xf, axf, wf: wfJ, convex: g.convex, r: g.r });
          }
          if (tag) { cm.hem = tag.type; cm.hemFold = tag.fold || 1; cm.deducted = deduct; }
          maps.set(j, cm);
        }
        queue.push(j);
      }
    }
  }
  if (unsupported.size) warnings.push(`${unsupported.size} face(s) could not be flattened (not planar or cylindrical)`);

  // ---------------------------------------------------------------- curves
  const N = Math.max(12, Math.round(32 * quality));
  const curves = []; // {seg (2D loop segment), s, e (2D endpoints), kind}
  const extents = []; // bend extent lines (2D)
  for (const [h, er] of topo.edges) {
    void h;
    const af = er.faces.filter((k) => maps.has(k));
    if (!af.length) continue;
    if (af.length >= 2) {
      const m0 = maps.get(af[0]), m1 = maps.get(af[1]);
      if (m0 !== m1 && er.g.type === 'LINE') extents.push([to2(m0.apply(er.g.a)), to2(m0.apply(er.g.b))]);
      continue;
    }
    const fidx = af[0];
    const mp = maps.get(fidx);
    const g = er.g;
    // seam of a closed cylinder (a full tube): cannot flatten without a rip
    if (mp.kind === 'cyl' && g.type === 'LINE') {
      let seam = false;
      try { seam = isSeam(er.edge, faces[fidx].face); } catch { /* */ }
      if (seam) { warnings.push('A closed (360°) bend needs a rip before it can be flattened'); continue; }
    }
    const map2 = (p) => to2(mp.apply(p));
    if (g.type === 'LINE') {
      const a = map2(g.a), b = map2(g.b);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-12) curves.push({ seg: { type: 'line', a, b, a3: g.a, b3: g.b }, s: a, e: b });
      continue;
    }
    if (g.type === 'CIRCLE' && mp.kind === 'plane') {
      const c = map2(g.circle.c);
      const r = g.circle.r;
      if (g.closed) { curves.push({ seg: { type: 'arc', c, r, a0: 0, a1: TAU, ccw: true, c3: g.circle.c }, s: null, e: null, closed: true }); continue; }
      const a = map2(g.a), b = map2(g.b), mm = map2(g.mid());
      const ang = (p) => Math.atan2(p[1] - c[1], p[0] - c[0]);
      const a0 = ang(a), a1 = ang(b), am = ang(mm);
      const norm = (x) => ((x % TAU) + TAU) % TAU;
      const ccw = norm(am - a0) < norm(a1 - a0);
      curves.push({ seg: { type: 'arc', c, r, a0, a1, ccw, c3: g.circle.c, a3: g.a, b3: g.b }, s: a, e: b });
      continue;
    }
    if (g.type === 'CIRCLE' && mp.kind === 'cyl' && Math.abs(Math.abs(V.dot(g.circle.ax, mp.ax)) - 1) < 1e-7
      && V.len(V.cross(V.sub(g.circle.c, mp.o), mp.ax)) < 1e-6 * scale) {
      if (g.closed) { warnings.push('A closed (360°) bend needs a rip before it can be flattened'); continue; }
      const a = map2(g.a), b = map2(g.b);
      curves.push({ seg: { type: 'line', a, b, a3: g.a, b3: g.b }, s: a, e: b });
      continue;
    }
    // general curve: sample
    const p3 = g.sample(N);
    const pts = p3.map(map2);
    // (0.102.0) a corner closure's Straight line bend transition: the bend's end, cut obliquely at that corner, is
    // drawn as the straight line through its two ends
    if (lines && mp.kind === 'cyl' && !g.closed && straightAt(lines, mp.rIn, g.mid(), scale)) {
      curves.push({ seg: { type: 'line', a: pts[0], b: pts[pts.length - 1], a3: p3[0], b3: p3[p3.length - 1] }, s: pts[0], e: pts[pts.length - 1] });
      continue;
    }
    if (g.closed) { pts[pts.length - 1] = pts[0]; curves.push({ seg: { type: 'polyline', pts, a3: p3[0], b3: p3[0] }, s: null, e: null, closed: true }); continue; }
    curves.push({ seg: { type: 'polyline', pts, a3: p3[0], b3: p3[p3.length - 1] }, s: pts[0], e: pts[pts.length - 1] });
  }

  // ---------------------------------------------------------------- loops
  const tolJ = Math.max(1e-6 * scale, 1e-7);
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tolJ;
  const loops = [];
  const used = new Array(curves.length).fill(false);
  let openChains = 0;
  curves.forEach((c, k) => { if (c.closed) { loops.push([c.seg]); used[k] = true; } });
  for (let k = 0; k < curves.length; k++) {
    if (used[k]) continue;
    used[k] = true;
    const loop = [curves[k].seg];
    const start = curves[k].s;
    let end = curves[k].e;
    let guard = 0;
    while (!near(end, start) && guard++ < curves.length + 2) {
      let found = -1, rev = false;
      for (let q = 0; q < curves.length; q++) {
        if (used[q] || !curves[q].s) continue;
        if (near(curves[q].s, end)) { found = q; rev = false; break; }
        if (near(curves[q].e, end)) { found = q; rev = true; break; }
      }
      if (found < 0) break;
      used[found] = true;
      loop.push(rev ? reverseSeg(curves[found].seg) : curves[found].seg);
      end = rev ? curves[found].s : curves[found].e;
    }
    if (!near(end, start)) openChains++;
    loops.push(loop);
  }
  if (openChains) warnings.push(`${openChains} outline chain(s) did not close`);
  if (!loops.length) throw new Error('Nothing to flatten');
  const info = loops.map((lp0) => { const lp = mergeCollinear(lp0); return { lp, area: loopArea(lp), poly: loopPoly(lp) }; });
  info.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  const outerInfo = info[0];
  const holes = [];
  const others = [];
  for (const it of info.slice(1)) {
    if (pointInPoly(it.poly[0], outerInfo.poly)) holes.push(it.lp); else others.push(it.lp);
  }
  if (others.length) warnings.push('The flat pattern has more than one outline (disconnected or overlapping material)');
  if (selfOverlaps(outerInfo.poly)) warnings.push('The flat pattern overlaps itself');

  // ---------------------------------------------------------------- bends
  const bendMaps = new Map(); // map -> {faces}
  for (const [fi, mp] of maps) {
    if (mp.kind !== 'cyl') continue;
    if (!bendMaps.has(mp)) bendMaps.set(mp, []);
    bendMaps.get(mp).push(fi);
  }
  const bends = [];
  for (const [mp, fl] of bendMaps) {
    let phiMax = 0, amin = Infinity, amax = -Infinity;
    for (const fi of fl) {
      for (const h of faces[fi].edges) {
        const g = topo.edges.get(h).g;
        const pts = g.type === 'LINE' ? [g.a, g.b] : g.sample(16);
        for (const p of pts) {
          const ph = mp.phiOf(p);
          if (ph < TAU - 1e-6) phiMax = Math.max(phiMax, ph);
          const a = mp.aOf(p);
          amin = Math.min(amin, a); amax = Math.max(amax, a);
        }
      }
    }
    const BA = phiMax * mp.Rn;
    const line = (sv) => [to2(mp.at(sv, amin)), to2(mp.at(sv, amax))];
    // the bend's centre line on the A-side surface, in the body's space (where a finding is marked)
    const rhoMid = rotVec(mp.rho0, mp.ax, mp.sgn * (phiMax / 2));
    const on3 = (a) => V.add(V.add(mp.o, V.mul(mp.ax, a + mp.aRef)), V.mul(rhoMid, mp.r));
    bends.push({
      angle: phiMax * 180 / Math.PI,
      radius: mp.rIn,
      kFactor: K,
      ba: BA,
      up: !mp.convex,
      start: line(0), end: line(BA), center: line(BA / 2),
      length: amax - amin,
      line3: [on3(amin), on3(amax)],
      // (0.102.0) the hem this bend is a fold of (and its fold), and the Hem deduction its length came from
      ...(mp.hem ? { hem: mp.hem, hemFold: mp.hemFold, ...(mp.deducted ? { deduction: hemD } : {}) } : {}),
    });
  }

  // ---------------------------------------------------------------- result
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of outerInfo.poly) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  const frame = { o: oS, x: uS, y: vS, n: nS };
  // fold data (worker-only): rigid panel maps and bend wraps, to refold flat geometry
  const panelMaps = new Map();
  for (const [fi, mp] of maps) {
    if (mp.kind !== 'plane') continue;
    if (!panelMaps.has(mp)) panelMaps.set(mp, { Rm: mp.Rm, t: mp.t, planes: [] });
    const g = faces[fi].g;
    panelMaps.get(mp).planes.push({ o: g.o, n: g.n });
  }
  const fold = {
    panels: [...panelMaps.values()],
    bends: [...bendMaps.keys()].map((mp, k) => ({ o: mp.o, ax: mp.ax, rho0: mp.rho0, sgn: mp.sgn, Rn: mp.Rn, rIn: mp.rIn, aRef: mp.aRef, Xf: mp.Xf, axf: mp.axf, wf: mp.wf, BA: bends[k].ba, length: bends[k].length })),
    nS, T, K,
  };
  const out = {
    frame, outer: outerInfo.lp, holes, others, bends, extents,
    bbox: { min: [minX, minY], max: [maxX, maxY] },
    size: { w: maxX - minX, h: maxY - minY },
    area: Math.abs(outerInfo.area) - holes.reduce((acc, h) => acc + Math.abs(loopArea(h)), 0),
    warnings, stationary: s, aFaces: [...maps.keys()], fold,
  };
  if (buildSolid) {
    try {
      const face = regionToFace({ outer: outerInfo.lp, holes }, frame);
      out.flatShape = R.basicFaceExtrusion(face, new R.Vector(V.mul(nS, -T)));
    } catch (e) {
      warnings.push(`Flat body could not be built: ${e.message || e}`);
    }
  }
  return out;
}

// ------------------------------------------------------------------ 2D helpers
/** Merge consecutive collinear lines and co-circular arcs of a closed loop (cleaner DXF). */
export function mergeCollinear(lp) {
  if (lp.length < 2) return lp;
  const out = [];
  const lineDir = (s) => { const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1]; const l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
  const canMerge = (p, q) => {
    if (p.type === 'line' && q.type === 'line') {
      const a = lineDir(p), b = lineDir(q);
      if (Math.abs(a[0] * b[1] - a[1] * b[0]) > 1e-9 || a[0] * b[0] + a[1] * b[1] < 0) return false;
      return Math.hypot(p.b[0] - q.a[0], p.b[1] - q.a[1]) < 1e-9;
    }
    if (p.type === 'arc' && q.type === 'arc') {
      return Math.hypot(p.c[0] - q.c[0], p.c[1] - q.c[1]) < 1e-9 && Math.abs(p.r - q.r) < 1e-9 && (p.ccw !== false) === (q.ccw !== false)
        && Math.abs(Math.cos(p.a1) - Math.cos(q.a0)) < 1e-9 && Math.abs(Math.sin(p.a1) - Math.sin(q.a0)) < 1e-9;
    }
    return false;
  };
  const merge = (p, q) => (p.type === 'line' ? { type: 'line', a: p.a, b: q.b, a3: p.a3, b3: q.b3 } : { ...p, a1: p.a0 + sweepOf(p) + sweepOf(q), b3: q.b3 });
  for (const seg of lp) {
    const last = out[out.length - 1];
    if (last && canMerge(last, seg)) out[out.length - 1] = merge(last, seg);
    else out.push(seg);
  }
  // wrap-around
  while (out.length > 1 && canMerge(out[out.length - 1], out[0])) { out[0] = merge(out[out.length - 1], out[0]); out.pop(); }
  return out;
}
function sweepOf(seg) {
  let d = seg.a1 - seg.a0;
  if (seg.ccw !== false) { while (d <= 1e-12) d += TAU; while (d > TAU + 1e-12) d -= TAU; } else { while (d >= -1e-12) d -= TAU; while (d < -TAU - 1e-12) d += TAU; }
  return d;
}

function reverseSeg(seg) {
  if (seg.type === 'line') return { type: 'line', a: seg.b, b: seg.a, a3: seg.b3, b3: seg.a3 };
  if (seg.type === 'arc') return { ...seg, a0: seg.a1, a1: seg.a0, ccw: !(seg.ccw !== false), a3: seg.b3, b3: seg.a3 };
  if (seg.type === 'polyline') return { type: 'polyline', pts: [...seg.pts].reverse(), a3: seg.b3, b3: seg.a3 };
  return seg;
}

/** Polyline points of a 2D segment (arcs sampled). */
export function segPoints(seg, n = 24) {
  if (seg.type === 'line') return [seg.a, seg.b];
  if (seg.type === 'polyline') return seg.pts;
  if (seg.type === 'arc') {
    let d = seg.a1 - seg.a0;
    if (seg.ccw !== false) { while (d <= 1e-12) d += TAU; while (d > TAU + 1e-12) d -= TAU; } else { while (d >= -1e-12) d -= TAU; while (d < -TAU - 1e-12) d += TAU; }
    const k = Math.max(4, Math.ceil(n * Math.abs(d) / TAU));
    const out = [];
    for (let i = 0; i <= k; i++) { const a = seg.a0 + d * i / k; out.push([seg.c[0] + seg.r * Math.cos(a), seg.c[1] + seg.r * Math.sin(a)]); }
    return out;
  }
  return [];
}
function loopPoly(lp) {
  const out = [];
  for (const seg of lp) {
    const pts = segPoints(seg, 48);
    for (let i = 0; i < pts.length; i++) {
      if (out.length && i === 0 && Math.hypot(out[out.length - 1][0] - pts[0][0], out[out.length - 1][1] - pts[0][1]) < 1e-9) continue;
      out.push(pts[i]);
    }
  }
  return out;
}
export function loopArea(lp) {
  const p = loopPoly(lp);
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }
  return a / 2;
}
function pointInPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
/** Proper self-intersection test of a closed polygon (ignores shared vertices of adjacent segments). */
function selfOverlaps(poly) {
  const n = poly.length;
  if (n < 4 || n > 4000) return false;
  const segs = [];
  for (let i = 0; i < n; i++) segs.push([poly[i], poly[(i + 1) % n]]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [p1, p2] = segs[i], [p3, p4] = segs[j];
      const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2), d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4);
      const tol = 1e-12;
      if (((d1 > tol && d2 < -tol) || (d1 < -tol && d2 > tol)) && ((d3 > tol && d4 < -tol) || (d3 < -tol && d4 > tol))) return true;
    }
  }
  return false;
}

/** Seam test for an edge of a face (closed periodic surface). */
function isSeam(edge, face) {
  const oc = R.getOC();
  return oc.BRep_Tool.IsClosed(edge.wrapped, face.wrapped);
}
