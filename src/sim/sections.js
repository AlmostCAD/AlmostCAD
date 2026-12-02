// Section properties for analysis (SIMULATION): area, centroid, second moments, principal axes, the outline's points
// for the stress at every edge fibre, and a torsion constant, worked out from the same cross-section outline the
// model is built from (src/frames/sections.js sectionProfile, fillets and corner radii included). Published values
// (the AISC Shapes Database, a maker's "elements of section") take their place where a shape has them.
// Pure: no DOM, no kernel. Inches.
//
//   outlineProps(outer, holes)  -> {A, c: [x, y], Ixx, Iyy, Ixy, I1, I2, angle, pts}   (centroidal; I1 >= I2;
//                                  angle: from +x to principal axis 1, radians; pts: outline points about the centroid)
//   torsionConstant(rec, props) -> {J, how}
//   analysisSection(rec, profile) -> {A, Iy, Iz, J, S..., pts, angle, how}  (member axes: z = the profile's y)
//   edgeStress(sec, N, My, Mz)  -> {max, min} of N/A + My z/Iy - Mz y/Iz over the outline (psi when lb, in)

import { sectionProfile } from '../frames/sections.js';

const TAU = Math.PI * 2;

/** A loop's points with its arcs cut into short chords (256 to a full turn). */
export function loopPoints(loop, perTurn = 256) {
  const pts = [];
  for (const s of loop) {
    if (s.type === 'line') { pts.push(s.a); continue; }
    const sweep = s.a1 - s.a0;
    const n = Math.max(2, Math.ceil((Math.abs(sweep) / TAU) * perTurn));
    for (let i = 0; i < n; i++) {
      const t = s.a0 + (sweep * i) / n;
      pts.push([s.c[0] + s.r * Math.cos(t), s.c[1] + s.r * Math.sin(t)]);
    }
  }
  return pts;
}

/**
 * Area, first and second moments of a closed loop about the origin, exact for lines and arcs (Green's theorem in
 * one form throughout: A = ∮x dy, ∫x dA = ½∮x² dy, ∫y dA = -½∮y² dx, Ixx = ∫y² dA = -⅓∮y³ dx,
 * Iyy = ∫x² dA = ⅓∮x³ dy, Ixy = ∫xy dA = ½∮x²y dy). Signed: + counter-clockwise.
 */
function loopIntegrals(loop) {
  let A = 0, Sx = 0, Sy = 0, Ixx = 0, Iyy = 0, Ixy = 0;
  for (const g of loop) {
    if (g.type === 'line') {
      const [x0, y0] = g.a, d = g.b[0] - x0, e = g.b[1] - y0;
      A += e * (x0 + d / 2);
      Sx += (e / 2) * (x0 * x0 + x0 * d + (d * d) / 3);
      Sy -= (d / 2) * (y0 * y0 + y0 * e + (e * e) / 3);
      Iyy += (e / 3) * (x0 ** 3 + 1.5 * x0 * x0 * d + x0 * d * d + d ** 3 / 4);
      Ixx -= (d / 3) * (y0 ** 3 + 1.5 * y0 * y0 * e + y0 * e * e + e ** 3 / 4);
      Ixy += (e / 2) * (x0 * x0 * y0 + (x0 * x0 * e) / 2 + x0 * d * y0 + (2 * x0 * d * e) / 3 + (d * d * y0) / 3 + (d * d * e) / 4);
      continue;
    }
    const [cx, cy] = g.c, r = g.r;
    const F = (t) => {
      const c = Math.cos(t), s = Math.sin(t), s2 = Math.sin(2 * t), s4 = Math.sin(4 * t);
      return {
        c1: s, s1: -c, c2: t / 2 + s2 / 4, s2: t / 2 - s2 / 4, c3: s - s ** 3 / 3, s3: -c + c ** 3 / 3,
        c4: (3 * t) / 8 + s2 / 4 + s4 / 32, s4: (3 * t) / 8 - s2 / 4 + s4 / 32, sc: (s * s) / 2, c2s: -(c ** 3) / 3, c3s: -(c ** 4) / 4,
      };
    };
    const f1 = F(g.a1), f0 = F(g.a0);
    const I = Object.fromEntries(Object.keys(f1).map((k) => [k, f1[k] - f0[k]]));
    A += r * cx * I.c1 + r * r * I.c2;
    Sx += 0.5 * (cx * cx * r * I.c1 + 2 * cx * r * r * I.c2 + r ** 3 * I.c3);
    Sy += 0.5 * (cy * cy * r * I.s1 + 2 * cy * r * r * I.s2 + r ** 3 * I.s3);
    Iyy += (r * cx ** 3 * I.c1 + 3 * cx * cx * r * r * I.c2 + 3 * cx * r ** 3 * I.c3 + r ** 4 * I.c4) / 3;
    Ixx += (r * cy ** 3 * I.s1 + 3 * cy * cy * r * r * I.s2 + 3 * cy * r ** 3 * I.s3 + r ** 4 * I.s4) / 3;
    Ixy += 0.5 * (r * cx * cx * cy * I.c1 + r * r * cx * cx * I.sc + 2 * cx * cy * r * r * I.c2 + 2 * cx * r ** 3 * I.c2s + cy * r ** 3 * I.c3 + r ** 4 * I.c3s);
  }
  return { A, Sx, Sy, Ixx, Iyy, Ixy };
}

/** Centroidal and principal properties of an outline with holes (outer counter-clockwise, holes clockwise). */
export function outlineProps(outer, holes = []) {
  let A = 0, Sx = 0, Sy = 0, Ixx = 0, Iyy = 0, Ixy = 0;
  for (const l of [outer, ...holes]) {
    const m = loopIntegrals(l);
    A += m.A; Sx += m.Sx; Sy += m.Sy; Ixx += m.Ixx; Iyy += m.Iyy; Ixy += m.Ixy;
  }
  if (A < 0) { A = -A; Sx = -Sx; Sy = -Sy; Ixx = -Ixx; Iyy = -Iyy; Ixy = -Ixy; }
  const cx = Sx / A, cy = Sy / A;
  Ixx -= A * cy * cy; Iyy -= A * cx * cx; Ixy -= A * cx * cy;
  const avg = (Ixx + Iyy) / 2, rad = Math.hypot((Ixx - Iyy) / 2, Ixy);
  // principal axis 1 (the larger I): the axis bending about which takes the most
  const angle = Ixx >= Iyy - 1e-12 && Math.abs(Ixy) < 1e-12 * (Ixx + Iyy) ? 0 : 0.5 * Math.atan2(-2 * Ixy, Ixx - Iyy);
  const pts = [outer, ...holes].flatMap((l) => loopPoints(l)).map(([x, y]) => [x - cx, y - cy]);
  return { A, c: [cx, cy], Ixx, Iyy, Ixy, I1: avg + rad, I2: avg - rad, angle, pts };
}

/** The torsion constant: closed form for rounds, Bredt for closed tubes, the sum of b t³/3 for open shapes. */
export function torsionConstant(rec, props) {
  const r = rec || {};
  switch (r.kind) {
    case 'round': {
      const D = r.OD, t = r.tdes ?? r.tnom ?? r.t;
      const d = Math.max(0, D - 2 * t);
      return { J: (Math.PI * (D ** 4 - d ** 4)) / 32, how: 'round tube' };
    }
    case 'rbar': return { J: (Math.PI * r.d ** 4) / 32, how: 'round bar' };
    case 'hssr': {
      // Bredt: 4 A0² t / p on the wall's mid-line, corners square
      const t = r.tdes ?? r.tnom, H = r.Ht - t, B = r.Bout - t;
      return { J: (4 * (H * B) ** 2 * t) / (2 * (H + B)), how: 'closed tube (Bredt, mid-line)' };
    }
    case 'flat': case 'square': {
      const a = Math.max(r.w ?? r.s, r.t ?? r.s), b = Math.min(r.w ?? r.s, r.t ?? r.s);
      // Roark: J = a b³ (1/3 - 0.21 (b/a)(1 - b⁴/(12 a⁴)))
      return { J: a * b ** 3 * (1 / 3 - 0.21 * (b / a) * (1 - b ** 4 / (12 * a ** 4))), how: 'solid rectangle (Roark)' };
    }
    case 'wide': return { J: (2 * r.bf * r.tf ** 3 + (r.d - 2 * r.tf) * r.tw ** 3) / 3, how: 'open plates, b t³/3' };
    case 'channel': return { J: (2 * r.bf * r.tf ** 3 + (r.d - 2 * r.tf) * r.tw ** 3) / 3, how: 'open plates, b t³/3' };
    case 'tee': return { J: (r.bf * r.tf ** 3 + (r.d - r.tf) * r.tw ** 3) / 3, how: 'open plates, b t³/3' };
    case 'angle': return { J: ((r.d + r.b - r.t) * r.t ** 3) / 3, how: 'open plates, b t³/3' };
    case 'strut': {
      // the bent strip's length about its mid-line: back, two sides and two lips turned in
      const s = (r.w - r.t) + 2 * (r.h - r.t) + 2 * ((r.lip ?? r.t * 2) + (r.w - (r.o ?? r.w / 2)) / 2 - r.t);
      return { J: (s * r.t ** 3) / 3, how: 'open bent strip, s t³/3' };
    }
    default: {
      // anything else: a thin-walled guess from the outline (A t² / 3 with t = 2 A / perimeter)
      const p = props.pts;
      let per = 0;
      for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; per += Math.hypot(b[0] - a[0], b[1] - a[1]); }
      const t = (2 * props.A) / per;
      return { J: (props.A * t * t) / 3, how: 'thin-walled estimate from the outline' };
    }
  }
}

/**
 * A member's section for frame analysis from its library record and its placed profile (outer, holes in profile
 * coordinates: the kernel's member frame puts profile x along its x and profile y along its "up", z along the
 * member). With the solver's `up` set to the profile's y in 3-D, member y runs along profile x and member z along
 * profile y, so Iy (about member y) is the profile's Ixx and Iz its Iyy. An unsymmetric shape (an angle) is analysed
 * about its principal axes instead: `angle` (radians, profile x toward profile y) is how far axis 1 (the larger I)
 * is turned, and the solver's `up` must be the turned profile y: -sin(angle) x + cos(angle) y.
 */
export function analysisSection(rec, profile, published = null, place = null) {
  const p = outlineProps(profile.outer, profile.holes || []);
  const tor = torsionConstant(rec, p);
  let { Ixx, Iyy, Ixy, A } = p;
  const how = { props: 'worked out from the outline', J: tor.how };
  let J = tor.J;
  if (published && Number.isFinite(published.Ix) && Number.isFinite(published.Iy)) {
    // AISC's (or a maker's) own numbers, in the section's own axes, turned and mirrored as the member places it
    const own = rec ? (() => { const q = sectionProfile(rec); return outlineProps(q.outer, q.holes || []); })() : p;
    ({ Ixx, Iyy, Ixy } = publishedTensor(published, own, place || {}));
    if (Number.isFinite(published.A) && published.A > 0) A = published.A;
    if (Number.isFinite(published.J) && published.J > 0) { J = published.J; how.J = published.source || 'published'; }
    how.props = published.source || 'published';
  }
  const principal = Math.abs(Ixy) > 1e-6 * (Ixx + Iyy);
  const avg = (Ixx + Iyy) / 2, rad = Math.hypot((Ixx - Iyy) / 2, Ixy);
  const a = principal ? 0.5 * Math.atan2(-2 * Ixy, Ixx - Iyy) : 0, ca = Math.cos(a), sa = Math.sin(a);
  // points in member axes: y along axis 1 (u), z along axis 2's normal (v)
  const yz = p.pts.map(([x, y]) => [x * ca + y * sa, -x * sa + y * ca]);
  const Iy = principal ? avg + rad : Ixx, Iz = principal ? avg - rad : Iyy;
  const zmax = Math.max(...yz.map(([, z]) => Math.abs(z))), ymax = Math.max(...yz.map(([y]) => Math.abs(y)));
  return {
    A, Iy, Iz, J, Sy: Iy / zmax, Sz: Iz / ymax, ry: Math.sqrt(Iy / A), rz: Math.sqrt(Iz / A),
    pts: yz, angle: a, centroid: p.c, how,
  };
}

/**
 * Published second moments turned and mirrored the way the member's section is placed (the kernel's placeLoop:
 * mirror x first, then turn): {Ixx (∫y²), Iyy (∫x²), Ixy (∫xy)}. pub: {Ix, Iy, Iz?} in the section's own axes (an
 * angle's Iz, its least principal moment, sets the size of its Ixy); own: the outline's tensor in those axes, for
 * the sign of Ixy.
 */
export function publishedTensor(pub, own, place = {}) {
  let b = 0;
  if (Number.isFinite(pub.Iz) && Math.abs(own.Ixy) > 1e-9 * (own.Ixx + own.Iyy)) {
    const avg = (pub.Ix + pub.Iy) / 2, h = (pub.Ix - pub.Iy) / 2;
    b = Math.sign(own.Ixy) * Math.sqrt(Math.max(0, (avg - pub.Iz) ** 2 - h * h));
  }
  // M = [[∫x², ∫xy], [∫xy, ∫y²]]; mirrored: ∫xy changes sign; turned by t: R M Rᵀ
  const a = pub.Iy, d = pub.Ix;
  if (place.mirror) b = -b;
  const t = ((place.rotation || 0) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return {
    Iyy: c * c * a - 2 * s * c * b + s * s * d,
    Ixx: s * s * a + 2 * s * c * b + c * c * d,
    Ixy: s * c * a + (c * c - s * s) * b - s * c * d,
  };
}

/** Normal stress at every outline point from N, My, Mz (member axes): {max, min, at}. */
export function edgeStress(sec, N, My, Mz) {
  let max = -Infinity, min = Infinity, at = null, atMin = null;
  for (const [y, z] of sec.pts) {
    const s = N / sec.A + (My * z) / sec.Iy - (Mz * y) / sec.Iz;
    if (s > max) { max = s; at = [y, z]; }
    if (s < min) { min = s; atMin = [y, z]; }
  }
  return { max, min, at, atMin };
}
