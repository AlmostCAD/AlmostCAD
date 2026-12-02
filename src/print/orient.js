// (c120m) PRINT: how a part sits on the bed. An orientation is a turn (3 x 3, rows) applied to the part's triangles;
// the part then stands on the bed (its lowest point at z = 0) with its footprint's middle where it was placed. The
// automatic pick tries the part on each of its big flat faces and on the six sides and the eight corners of a box,
// and scores each: support (the volume under faces that overhang past the support angle), overhang area, height,
// and how much of it touches the bed. Also the footprint (convex hull) Arrange packs and the checks before printing.
// Millimeters. Pure (Node-tested).
import { meshStats } from '../io/meshops.js';

export const I3 = Object.freeze([1, 0, 0, 0, 1, 0, 0, 0, 1]);
export const mul3 = (A, B) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]));
export const apply3 = (R, p) => [R[0] * p[0] + R[1] * p[1] + R[2] * p[2], R[3] * p[0] + R[4] * p[1] + R[5] * p[2], R[6] * p[0] + R[7] * p[1] + R[8] * p[2]];

/** A turn of `deg` degrees about an axis ('x' | 'y' | 'z' or a vector). */
export function rotAxis(axis, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const u = axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : axis === 'z' ? [0, 0, 1] : axis;
  const [x, y, z] = u, t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
/** The turn that brings direction d to point down (-Z). */
export function downTurn(d) {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  const u = [d[0] / l, d[1] / l, d[2] / l], t = [0, 0, -1];
  const c = u[0] * t[0] + u[1] * t[1] + u[2] * t[2];
  if (c > 1 - 1e-12) return I3.slice();
  if (c < -1 + 1e-12) return rotAxis('x', 180);
  const ax = [u[1] * t[2] - u[2] * t[1], u[2] * t[0] - u[0] * t[2], u[0] * t[1] - u[1] * t[0]];
  const s = Math.hypot(...ax);
  return rotAxis(ax.map((v) => v / s), (Math.atan2(s, c) * 180) / Math.PI);
}
/** X, then Y, then Z turns (degrees) as one turn, and back. */
export const eulerTurn = (ax, ay, az) => mul3(rotAxis('z', az), mul3(rotAxis('y', ay), rotAxis('x', ax)));
export function turnAngles(R) {
  const ay = Math.asin(Math.max(-1, Math.min(1, -R[6])));
  let ax, az;
  if (Math.abs(Math.cos(ay)) > 1e-9) { ax = Math.atan2(R[7], R[8]); az = Math.atan2(R[3], R[0]); } else { ax = Math.atan2(-R[5], R[4]); az = 0; }
  const d = (r) => Math.round(((r * 180) / Math.PI) * 1e6) / 1e6 || 0;
  return [d(ax), d(ay), d(az)];
}

/** The part turned and stood on the bed with its footprint's middle at (x, y). -> mesh (new arrays). */
export function placeMesh(mesh, R, x = 0, y = 0) {
  const pos = new Float32Array(mesh.pos.length);
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    const p = apply3(R, [mesh.pos[i], mesh.pos[i + 1], mesh.pos[i + 2]]);
    pos[i] = p[0]; pos[i + 1] = p[1]; pos[i + 2] = p[2];
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; if (p[2] < z0) z0 = p[2];
  }
  const dx = x - (x0 + x1) / 2, dy = y - (y0 + y1) / 2;
  for (let i = 0; i < pos.length; i += 3) { pos[i] += dx; pos[i + 1] += dy; pos[i + 2] -= z0; }
  // a turn that mirrors (never made here) would turn the triangles inside out: the triangles keep their order
  return { pos, idx: mesh.idx };
}

/** How a part sits turned by R: { support (mm^3 under overhangs), overhang (mm^2), height, contact (mm^2 on the bed), size }. */
export function orientScore(mesh, R, { angle = 50 } = {}) {
  const lim = Math.sin((angle * Math.PI) / 180);
  const n = mesh.idx.length / 3;
  let zmin = Infinity, zmax = -Infinity;
  const P = new Float64Array(mesh.pos.length);
  for (let i = 0; i < mesh.pos.length; i += 3) { const p = apply3(R, [mesh.pos[i], mesh.pos[i + 1], mesh.pos[i + 2]]); P.set(p, i); zmin = Math.min(zmin, p[2]); zmax = Math.max(zmax, p[2]); }
  let support = 0, overhang = 0, contact = 0;
  const tol = Math.max(1e-6, (zmax - zmin) * 1e-4);
  for (let t = 0; t < n; t++) {
    const a = mesh.idx[t * 3] * 3, b = mesh.idx[t * 3 + 1] * 3, c = mesh.idx[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz);
    if (!(L > 0) || nz >= 0) continue;
    const zc = (P[a + 2] + P[b + 2] + P[c + 2]) / 3 - zmin;
    const flat = Math.abs(nz) / 2; // the triangle's area seen from below
    if (zc <= tol && -nz / L > 0.999) { contact += flat; continue; }
    if (-nz / L > lim) { overhang += L / 2; support += flat * zc; }
  }
  return { support, overhang, height: zmax - zmin, contact };
}

/** The directions worth trying as "down": the big flat faces' normals, the box's six sides and eight corners. */
export function downCandidates(mesh, { faces = 8 } = {}) {
  const byDir = new Map();
  const n = mesh.idx.length / 3, p = mesh.pos;
  for (let t = 0; t < n; t++) {
    const a = mesh.idx[t * 3] * 3, b = mesh.idx[t * 3 + 1] * 3, c = mesh.idx[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nn = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], L = Math.hypot(...nn);
    if (!(L > 0)) continue;
    const u = nn.map((v) => v / L);
    const key = u.map((v) => Math.round(v * 50)).join(',');
    const e = byDir.get(key);
    if (e) { e.area += L / 2; e.n = e.n.map((v, i) => v + u[i] * L); } else byDir.set(key, { area: L / 2, n: u.map((v) => v * L) });
  }
  const out = [...byDir.values()].sort((x, y) => y.area - x.area).slice(0, faces).map((e) => { const l = Math.hypot(...e.n); return { d: e.n.map((v) => v / l), why: 'face' }; });
  for (const d of [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]) out.push({ d, why: 'side' });
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) out.push({ d: [sx, sy, sz].map((v) => v / Math.sqrt(3)), why: 'corner' });
  // the same direction twice is tried once
  const seen = [];
  return out.filter((c) => { if (seen.some((s) => s[0] * c.d[0] + s[1] * c.d[1] + s[2] * c.d[2] > 0.9999)) return false; seen.push(c.d); return true; });
}

/**
 * The automatic orientation: every candidate scored and ranked (least first). prefer: 'support' (least support,
 * default), 'height' (lowest), 'balanced'. -> [{ R, angles, support, overhang, height, contact, score, why }].
 */
export function autoOrient(mesh, { angle = 50, prefer = 'support' } = {}) {
  const cands = downCandidates(mesh).map((c) => { const R = downTurn(c.d); return { R, why: c.why, ...orientScore(mesh, R, { angle }) }; });
  const max = (k) => Math.max(1e-9, ...cands.map((c) => c[k]));
  const w = prefer === 'height' ? { s: 0.3, o: 0.1, h: 1, c: 0.1 } : prefer === 'balanced' ? { s: 1, o: 0.3, h: 0.6, c: 0.3 } : { s: 1, o: 0.4, h: 0.2, c: 0.3 };
  const ms = max('support'), mo = max('overhang'), mh = max('height'), mc = max('contact');
  for (const c of cands) { c.score = (w.s * c.support) / ms + (w.o * c.overhang) / mo + (w.h * c.height) / mh - (w.c * c.contact) / mc; c.angles = turnAngles(c.R); }
  return cands.sort((a, b) => a.score - b.score);
}

/** The convex hull of points [[x, y]] (counter-clockwise). */
export function hull2(pts) {
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
/** A placed part's footprint on the bed (its convex hull). */
export function footprint(placed) {
  const pts = [];
  for (let i = 0; i < placed.pos.length; i += 3) pts.push([placed.pos[i], placed.pos[i + 1]]);
  return hull2(pts);
}

/**
 * What stands in the way of printing a plate: each part closed, on the bed, inside the build volume, its overhangs
 * when supports are off; the thin walls come from a slice. -> [{ sev: 'error' | 'warn' | 'info' | 'ok', key, text,
 * part, fix?: 'split' | 'supports' | 'repair' | 'arrange' }].
 */
export function plateChecks(parts, printer, S) {
  const out = [];
  const [bx, by] = printer.bed;
  for (const p of parts) {
    const st = meshStats(p.mesh);
    if (!st.closed) out.push({ sev: 'error', key: `open:${p.id}`, part: p.id, fix: 'repair', text: `${p.name} is not a closed mesh (${st.holes} hole${st.holes === 1 ? '' : 's'}${st.nonManifold ? `, ${st.nonManifold} edges on more than two triangles` : ''}): the slicer cannot tell its inside from its outside. Repair it first` });
    const b = st.bbox;
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    const tooBig = sx > bx || sy > by || sz > printer.height;
    if (tooBig) out.push({ sev: 'error', key: `big:${p.id}`, part: p.id, fix: 'split', size: [sx, sy, sz], text: `${p.name} is bigger than the ${printer.name}'s build volume: Split for Bed cuts it into pieces with dowel pins` });
    else if (b.min[0] < -1e-3 || b.min[1] < -1e-3 || b.max[0] > bx + 1e-3 || b.max[1] > by + 1e-3) out.push({ sev: 'error', key: `off:${p.id}`, part: p.id, fix: 'arrange', text: `${p.name} hangs off the bed: Arrange or move it` });
    if (!S.supports) {
      const sc = orientScore(p.mesh, I3, { angle: S.supportAngle ?? 50 });
      if (sc.overhang > 25) out.push({ sev: 'warn', key: `over:${p.id}`, part: p.id, fix: 'supports', text: `${p.name} overhangs past ${S.supportAngle ?? 50} deg (${(sc.overhang / 645.16).toFixed(2)} in²) with supports off: turn supports on or turn the part` });
    }
  }
  const hulls = parts.map((p) => footprint(p.mesh));
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    if (hullsOverlap(hulls[i], hulls[j])) out.push({ sev: 'warn', key: `touch:${parts[i].id}:${parts[j].id}`, fix: 'arrange', text: `${parts[i].name} and ${parts[j].name} overlap on the bed: Arrange spaces them` });
  }
  return out;
}

/** Do two convex polygons overlap (more than touching)? Separating axes. */
export function hullsOverlap(A, B) {
  if (A.length < 3 || B.length < 3) return false;
  for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], n = [b[1] - a[1], a[0] - b[0]];
    const proj = (Q) => Q.map((q) => q[0] * n[0] + q[1] * n[1]);
    const pa = proj(A), pb = proj(B);
    if (Math.max(...pa) <= Math.min(...pb) + 1e-9 || Math.max(...pb) <= Math.min(...pa) + 1e-9) return false;
  }
  return true;
}
