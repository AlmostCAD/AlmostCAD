/* SPDX-License-Identifier: Apache-2.0 */
/*
 * Ported from MutinyBIM packages/bim-kernel/src/routing/fittings/coefficients.ts at 09a0235 (Copyright 2026 PermitZIP,
 * Apache License 2.0; its notice and the licence ship in dist/jdtakeoff/THIRD-PARTY.txt); changed: rewritten in
 * JavaScript, only the built-in correlations (its curves and formulas, with the sources it cites for each) and the way a
 * fitting's loss names where it came from; its coefficient tables, licensed-database importer, overrides and fitting
 * families are not taken - AlmostCAD's shop table is Preferences > Takeoff Standards (standards.json fittingLoss).
 */
// A fitting's pressure loss as C x velocity pressure (0.104.0, TAKEOFF > CHECK > AIR > Pressure Drop's Fittings):
//
//   lossFor(kind, geom, { standards, rounded }) -> { c, ref, source: { kind, label, method, verify } } or null
//     kind: 'elbow' (geom: { deg, mitered, rOverW, aspect, round }), 'transition' (geom: { areaRatio, includedDeg,
//           expanding }), 'tee_branch' (geom: { velocityRatio (branch over upstream trunk), angleDeg }), 'tee_run'
//           (geom: { velocityRatio (run over upstream trunk) }), or a typed one: 'elbow90', 'tee_run', 'tee_branch',
//           'transition' (the rounded default coefficients, DUCT_C of pressure.js)
//     ref: 'own' (the piece's own velocity), 'upstream' (the piece before it), 'branch', 'small_end' (a size change's smaller end)
//     source.kind: 'table' (the shop's own value: standards fittingLoss[kind], typed by the shop, verify false),
//                  'formula' (a published correlation below, verify true) or 'typed' (the rounded default coefficient)
//
// Where a value comes from, in order: the shop's table (Preferences > Takeoff Standards, `fittingLoss`, a number a
// shop typed for a kind of fitting), a correlation below, the rounded default. Every correlation is a general published
// correlation, never the ASHRAE Duct Fitting Database, and every value it gives is labelled "verify": the books named
// below are not in this program and the numbers were not checked against them here.
//   - Weisbach's form for a sharp (mitred) bend and Idelchik (1986), Handbook of Hydraulic Resistance, Diagram 6-5
//     (the angle multiplier A, the H/W factor C1) - as MutinyBIM's coefficients.ts cites them
//   - Idelchik (1986) Diagram 6-1 (smooth bends: A1 the angle's share of a 90 degree bend, the radius factor, C1 the H/W factor)
//   - the gradual area change in Crane TP-410's correlation form (the small end's velocity pressure)
//   - the diverging takeoff: Idelchik's general tee form for the branch, 0.4 (1 - Vs/Vc)^2 for the straight-through path

const rad = (deg) => (deg * Math.PI) / 180;

/** Linear between the points of an ascending curve [[x, y], ...], held at its ends. */
export function onCurve(curve, x) {
  const first = curve[0], last = curve[curve.length - 1];
  if (!first || !last) return 0;
  if (x <= first[0]) return first[1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1], b = curve[i];
    if (x <= b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  }
  return last[1];
}

/** Idelchik (1986) Diagram 6-1, A1: a smooth bend's loss at angle delta as a share of a 90 degree bend's (points as MutinyBIM cites them). */
export const BEND_ANGLE_A1 = [[0, 0], [20, 0.31], [30, 0.45], [45, 0.6], [60, 0.78], [75, 0.9], [90, 1], [110, 1.13], [130, 1.2], [150, 1.28], [180, 1.4]];
/** Idelchik (1986) Diagram 6-1, C1: smooth bends by H/W (H out of the plane of the turn). */
export const BEND_ASPECT_C1 = [[0.25, 1.3], [0.5, 1.17], [0.75, 1.09], [1, 1], [1.5, 0.9], [2, 0.85], [3, 0.85], [4, 0.9], [5, 0.95], [6, 0.98], [8, 1]];
/** Idelchik (1986) Diagram 6-5, A: the multiplier on Weisbach's form that sharp (mitred) elbows measure at, by angle. */
export const SHARP_ANGLE_A = [[20, 2.5], [30, 2.22], [45, 1.87], [60, 1.5], [75, 1.28], [90, 1.2], [180, 1.2]];
/** Idelchik (1986) Diagram 6-5, C1: sharp elbows by H/W. */
export const SHARP_ASPECT_C1 = [[0.25, 1.1], [0.5, 1.07], [0.75, 1.04], [1, 1], [1.5, 0.95], [2, 0.9], [3, 0.83], [4, 0.78], [5, 0.75], [6, 0.72], [8, 0.71]];

export const bendAngleFactor = (deg) => onCurve(BEND_ANGLE_A1, Math.max(0, Math.min(180, deg)));
/** Radius factor for smooth bends (Idelchik form): 0.21 / (r/W)^0.5 from r/W = 1 up, 0.21 / (r/W)^2.5 below it (r/W taken at least 0.5). */
export function bendRadiusFactor(rOverW) {
  const r = Math.max(0.5, rOverW);
  return r >= 1 ? 0.21 / Math.sqrt(r) : 0.21 / r ** 2.5;
}
export const bendAspectFactor = (aspect) => onCurve(BEND_ASPECT_C1, aspect);
/** Sharp (mitred) elbow: A x (0.95 sin^2(delta/2) + 2.05 sin^4(delta/2)), Weisbach's form with Idelchik's multiplier A. */
export function mitreCoefficient(deg) {
  const d = Math.max(0, Math.min(180, deg));
  const s2 = Math.sin(rad(d) / 2) ** 2;
  return onCurve(SHARP_ANGLE_A, d) * (0.95 * s2 + 2.05 * s2 * s2);
}
export const mitreAspectFactor = (aspect) => onCurve(SHARP_ASPECT_C1, aspect);
/**
 * Gradual area change (Crane TP-410 correlation form), referenced to the small end. b2 = small / large area, theta the
 * included angle. Contraction: 0.8 sin(theta/2)(1 - b2) up to 45 degrees, 0.5 sqrt(sin(theta/2)) (1 - b2) beyond.
 * Expansion: 2.6 sin(theta/2)(1 - b2)^2 up to 45 degrees, (1 - b2)^2 beyond.
 */
export function transitionCoefficient(areaRatio, includedDeg, expanding) {
  const b2 = Math.max(0, Math.min(1, areaRatio));
  const half = Math.sin(rad(Math.max(0, Math.min(180, includedDeg))) / 2);
  if (expanding) return includedDeg <= 45 ? 2.6 * half * (1 - b2) ** 2 : (1 - b2) ** 2;
  return includedDeg <= 45 ? 0.8 * half * (1 - b2) : 0.5 * Math.sqrt(half) * (1 - b2);
}
/**
 * Diverging takeoff, branch path (Idelchik's general tee form): zeta_c = A'(1 + r^2 - 2 r cos(alpha)), r = Vb / Vc, referenced to
 * the upstream trunk; returned referenced to the branch velocity (zeta_c / r^2). A' is the entry-shape factor (1: square edged).
 */
export function branchCoefficient(velocityRatio, angleDeg, entryFactor = 1) {
  const r = Math.max(0.05, velocityRatio);
  return Math.max(0, (entryFactor * (1 + r * r - 2 * r * Math.cos(rad(angleDeg)))) / (r * r));
}
/** Diverging takeoff, straight-through path: zeta = 0.4 (1 - Vs / Vc)^2, referenced to the upstream trunk. */
export const mainCoefficient = (velocityRatio) => 0.4 * (1 - Math.max(0, Math.min(1.5, velocityRatio))) ** 2;

const r4 = (c) => Math.round(c * 10000) / 10000;
const formula = (c, ref, label, method) => ({ c: r4(c), ref, source: { kind: 'formula', label, method, verify: true } });

/** The rounded default coefficients of 0.103.0 and before (BimCraft 0.8's flow.js DUCT_C): elbow 0.25, round 0.20, tee run 0.10, branch 0.80, size change 0.15. */
export const DUCT_C = { elbow90: 0.25, elbow90_round: 0.2, tee_run: 0.1, tee_branch: 0.8, transition: 0.15 };
const TYPED = 'Typed: rounded default';
const typed = (c, what) => ({ c, ref: 'own', source: { kind: 'typed', label: TYPED, method: `${what}: the rounded default coefficient, not a calculated one`, verify: true } });

/** A bend's rounded coefficient: the 90 degree one scaled by the turn, at most 1.5 times (0.103.0's bendK). */
const bendK = (K90, deg) => K90 * Math.min(1.5, Math.max(0, deg / 90));

/**
 * A fitting's loss (see the header). `rounded`: skip the correlations (Fittings: Rounded values). The shop's table
 * (standards.fittingLoss, a coefficient per kind of fitting, `verify` false) wins over both.
 */
export function lossFor(kind, g = {}, { standards = {}, rounded = false } = {}) {
  const tbl = standards?.fittingLoss?.[kind];
  if (Number.isFinite(tbl) && tbl >= 0) return { c: tbl, ref: kind === 'tee_run' || kind === 'tee_branch' ? 'upstream' : kind === 'transition' ? 'small_end' : 'own', source: { kind: 'table', label: 'Shop table', method: `The shop's own value for ${kind} (Preferences > Takeoff Standards)`, verify: false } };
  if (kind === 'elbow') {
    if (rounded || g.round) return typed(bendK(g.round ? DUCT_C.elbow90_round : DUCT_C.elbow90, g.deg), g.round ? 'A round elbow (the number of gores is not known)' : 'An elbow');
    const a = bendAngleFactor(g.deg);
    if (g.mitered) {
      const ar = mitreAspectFactor(g.aspect);
      return formula(mitreCoefficient(g.deg) * ar, 'own', 'Formula (Idelchik 6-5)', `Sharp bend at ${g.deg.toFixed(0)} degrees (Weisbach x Idelchik angle multiplier) x aspect factor ${ar.toFixed(3)}`);
    }
    const ar = bendAspectFactor(g.aspect);
    return formula(a * bendRadiusFactor(g.rOverW) * ar, 'own', 'Formula (Idelchik 6-1)', `Smooth bend: angle factor ${a.toFixed(3)} x radius factor at r/W ${g.rOverW.toFixed(2)} x aspect factor ${ar.toFixed(3)}`);
  }
  if (kind === 'transition') {
    if (rounded) return { ...typed(DUCT_C.transition, 'A size change'), ref: 'own' };
    return formula(transitionCoefficient(g.areaRatio, g.includedDeg, g.expanding), 'small_end', 'Formula (Crane TP-410)', `Gradual ${g.expanding ? 'expansion' : 'contraction'}, area ratio ${g.areaRatio.toFixed(3)}, included angle ${g.includedDeg.toFixed(1)} degrees`);
  }
  if (kind === 'tee_branch') {
    if (rounded || !(g.velocityRatio > 0)) return typed(DUCT_C.tee_branch, 'A branch');
    return formula(branchCoefficient(g.velocityRatio, g.angleDeg ?? 90, 1), 'branch', 'Formula (Idelchik tee form)', `Takeoff branch, Vb/Vc ${g.velocityRatio.toFixed(3)}, ${g.angleDeg ?? 90} degree entry, entry factor 1 (square edged)`);
  }
  if (kind === 'tee_run') {
    if (rounded || !(g.velocityRatio >= 0)) return typed(DUCT_C.tee_run, 'A run past a branch');
    return formula(mainCoefficient(g.velocityRatio), 'upstream', 'Formula (Idelchik tee form)', `Takeoff straight-through, Vs/Vc ${g.velocityRatio.toFixed(3)}`);
  }
  if (kind === 'tap_branch') return typed(DUCT_C.tee_branch, 'A tap or runout (its entry factor is not sourced)');
  if (kind === 'tap_run') return typed(DUCT_C.tee_run, 'A run past a tap');
  return null;
}
