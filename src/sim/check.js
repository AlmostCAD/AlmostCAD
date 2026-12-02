// What a solved frame means for each member (SIMULATION): the stress along it against the material's yield, how far
// it sags, and, in compression, how close it is to buckling. Pure: no DOM, no kernel. Inches, pounds, psi.
//
//   memberCheck(res, id, sec, mat, {n}) -> {
//     stations: [{x, N, Vy, Vz, T, My, Mz, sigma, tau, sf}],   sigma: the largest edge stress (either sign), tau:
//                                                               the shear (both shears and the twist added up)
//     sigma, tau, sf (the least: yield / sigma, or shear yield Fy/√3 / tau), at (x where it is least),
//     sag (the most it bows from the line between its moved ends), span (L / sag),
//     compression (the most it is squeezed, lb), buckle: {Fe, Fcr, Pn, sf} (AISC 360 E3, its length as unbraced
//     length, K = 1; no resistance factor)
//   }
//   frameCheck(res, sections, materials) -> {members: Map(id -> memberCheck), least: {sf, member, at, why}}
//
// What it does not check (say so wherever a result shows): a beam's sideways (lateral-torsional) buckling, local
// buckling of thin flanges and walls, connections, welds, bolts, fatigue, and anything past yield.

import { memberStations, memberSag } from './frame.js';
import { edgeStress } from './sections.js';

/** The shear area each way (member y, member z) and how the twist turns into shear, by the section's kind. */
export function shearAreas(rec, sec) {
  const r = rec || {};
  switch (r.kind) {
    case 'wide': case 'channel': return { y: 2 * r.bf * r.tf, z: r.d * r.tw, tmax: Math.max(r.tf, r.tw) };
    case 'tee': return { y: r.bf * r.tf, z: r.d * r.tw, tmax: Math.max(r.tf, r.tw) };
    case 'angle': return { y: r.b * r.t, z: r.d * r.t, tmax: r.t };
    case 'hssr': { const t = r.tdes ?? r.tnom; return { y: 2 * r.Bout * t, z: 2 * r.Ht * t, closed: { A0: (r.Ht - t) * (r.Bout - t), t } }; }
    case 'round': { const t = r.tdes ?? r.tnom ?? r.t; return { y: sec.A / 2, z: sec.A / 2, round: r.OD / 2 }; }
    case 'rbar': return { y: (3 * sec.A) / 4, z: (3 * sec.A) / 4, round: r.d / 2 };
    case 'flat': case 'square': return { y: (2 * sec.A) / 3, z: (2 * sec.A) / 3, tmax: Math.min(r.w ?? r.s, r.t ?? r.s) };
    case 'strut': return { y: r.w * r.t, z: 2 * r.h * r.t, tmax: r.t };
    default: return { y: sec.A / 2, z: sec.A / 2, tmax: Math.sqrt(sec.A) / 4 };
  }
}

/** Shear stress from Vy, Vz and the twist T (added up: the worst they can be together). */
function shearStress(av, sec, Vy, Vz, T) {
  let t = Math.abs(Vy) / av.y + Math.abs(Vz) / av.z;
  if (T) {
    if (av.round) t += (Math.abs(T) * av.round) / sec.J;
    else if (av.closed) t += Math.abs(T) / (2 * av.closed.A0 * av.closed.t);
    else t += (Math.abs(T) * av.tmax) / sec.J;
  }
  return t;
}

/** AISC 360 E3 flexural buckling, nominal (no φ): Fe, Fcr, Pn for an unbraced length Lc. */
export function columnStrength(sec, mat, Lc) {
  const r = Math.sqrt(Math.min(sec.Iy, sec.Iz) / sec.A);
  const sl = Lc / r;
  const Fe = (Math.PI ** 2 * mat.E) / (sl * sl);
  const Fcr = sl <= 4.71 * Math.sqrt(mat.E / mat.Fy) ? 0.658 ** (mat.Fy / Fe) * mat.Fy : 0.877 * Fe;
  return { slenderness: sl, Fe, Fcr, Pn: Fcr * sec.A };
}

/** One member's check (see the header). */
export function memberCheck(res, id, sec, mat, { n = 40, rec = null } = {}) {
  const r = res.members.get(id);
  if (!r) return null;
  const av = shearAreas(rec, sec);
  const tauY = mat.Fy / Math.sqrt(3);
  let worst = { sf: Infinity, at: 0, why: '' }, sigma = 0, tau = 0, comp = 0;
  const stations = memberStations(res, id, n).map((s) => {
    const e = edgeStress(sec, s.N, s.My, s.Mz);
    const sg = Math.max(Math.abs(e.max), Math.abs(e.min));
    const tv = shearStress(av, sec, s.Vy, s.Vz, s.T);
    const sfN = sg > 0 ? mat.Fy / sg : Infinity, sfV = tv > 0 ? tauY / tv : Infinity;
    const sf = Math.min(sfN, sfV);
    if (sf < worst.sf) worst = { sf, at: s.x, why: sfN <= sfV ? 'bending and axial stress' : 'shear' };
    sigma = Math.max(sigma, sg); tau = Math.max(tau, tv);
    if (s.N < 0) comp = Math.max(comp, -s.N);
    return { ...s, sigma: sg, tau: tv, sf };
  });
  const sag = memberSag(res, id, n);
  const out = { id, L: r.L, stations, sigma, tau, sf: worst.sf, at: worst.at, why: worst.why, sag: sag.max, sagAt: sag.at, span: sag.max > 0 ? r.L / sag.max : Infinity, compression: comp };
  if (comp > 0) {
    const c = columnStrength(sec, mat, r.L);
    out.buckle = { ...c, sf: c.Pn / comp };
  }
  return out;
}

/** Every member's check, and the least safety factor over the frame with what sets it. */
export function frameCheck(res, sections, materials, opts = {}) {
  const members = new Map();
  let least = { sf: Infinity, member: null, at: 0, why: '' };
  for (const id of res.members.keys()) {
    const s = sections.get(id), m = materials.get(id);
    if (!s || !m) continue;
    const c = memberCheck(res, id, s.sec, m, { ...opts, rec: s.rec });
    members.set(id, c);
    if (c.sf < least.sf) least = { sf: c.sf, member: id, at: c.at, why: c.why };
    if (c.buckle && c.buckle.sf < least.sf) least = { sf: c.buckle.sf, member: id, at: c.L / 2, why: 'buckling under compression' };
  }
  return { members, least };
}
