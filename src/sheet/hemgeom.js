// Hem shapes (0.102.0): the folds and straight legs of each of the six hem types (Flat, Open, Rolled, Teardrop,
// Rope, Double), worked out from the Hem dialog's numbers, and the length each adds to the flat pattern. Pure (no
// kernel, no DOM): the kernel builds a hem from its steps (src/kernel/sheet/features.js), the dialog asks the same
// plan before OK so a hem that cannot be made keeps OK off with these words, and tests check it in Node.
//
// The section of the sheet at the picked edge is folded by a chain of steps, inches and radians:
//   { R, angle }             a bend about an axis on the inner face's side, R its inside radius
//   { R, angle, rev: true }  a bend the other way (the axis beyond the outer face), R its inside radius
//   { leg }                  a straight run of that length
// Length is measured from the outside of the first fold to the far end of the hem (the "width" a shop calls a hem);
// Gap is the clear space between layers; Radius the curl's inside radius. A Rope's turn back flat and a Double's
// folds have no field of their own: the Rope turns flat about the rule's bend radius, the Double's folds take their
// radius from the Gap (the first fold's inside clears the middle layer: Gap + T / 2; the second's is Gap / 2).
//
//   hemPlan({ type, T, ruleR, hemGap, length, gap, radius, angle, setback, fmt }) ->
//     { type, steps, R0, theta, folds: [{ r, angle (deg), fold, type, extra? }], width, layers }
//   (fmt: the length formatter its refusals word lengths with - the dialog's app.fmtLen; the kernel's own words keep
//   decimal inches)
//   hemFlatExtra(plan, { T, K, D, position }) -> what the hem adds to the flat past the original edge (inches)
//   teardropGeometry / ropeGeometry / doubleGeometry: the solved numbers of those three

export const HEM_TYPES = ['flat', 'open', 'rolled', 'teardrop', 'rope', 'double'];
export const HEM_LABELS = { flat: 'Flat', open: 'Open', rolled: 'Rolled', teardrop: 'Teardrop', rope: 'Rope', double: 'Double' };
/** Which dialog fields each type uses (the Hem dialog). */
export const HEM_FIELDS = {
  flat: ['length'],
  open: ['length', 'gap'],
  rolled: ['angle', 'radius'],
  teardrop: ['length', 'gap', 'radius'],
  rope: ['length', 'gap', 'radius'],
  double: ['length', 'gap', 'setback'],
};
/** The types a bend relief override applies to (open and double hems only). */
export const HEM_RELIEF_TYPES = new Set(['open', 'double']);
/** The types whose flat pattern a rule's Hem deduction sets: the rest keep the bend math. */
export const HEM_DEDUCTION_TYPES = new Set(['flat', 'double']);
/** The rolled hem's angle is refused above this (degrees). */
export const ROLLED_MAX_DEG = 300;

const DEG = Math.PI / 180;
const MIN_GAP = 1e-5;
const r4 = (v) => Math.round(v * 1e4) / 1e4;
/** Decimal inches: how a refusal words a length when no formatter is given (the kernel's own words). */
const inch = (v) => `${r4(v)} in`;

/** A hem refusal: its words go to the dialog's message slot and the timeline. */
export function hemError(message) { return Object.assign(new Error(message), { hem: true }); }

/**
 * Teardrop: bent around a diameter beyond 180 degrees (180 + phi), then a straight tail leaning back toward the sheet
 * whose lowest corner ends Gap from it; the tail's far end is Length from the outside of the fold.
 *   tail: Lf sin(phi) = R (1 + cos phi) - g      reach: L = (R + T)(1 + sin phi) + Lf cos phi
 * -> { phi (rad), Lf }   (fmt: how its refusals word a length)
 */
export function teardropGeometry({ T, R, g, L, fmt = inch }) {
  if (!(R > 0)) throw hemError('The hem radius must be greater than zero');
  if (!(g > MIN_GAP)) throw hemError('The hem gap must be greater than zero');
  if (g >= 2 * R - 1e-9) throw hemError(`The teardrop gap must be smaller than the bend's inside diameter (2 x radius = ${fmt(2 * R)}); use an Open hem for a wider gap`);
  const A = (p) => R * (1 + Math.cos(p)) - g;
  const B = (p) => L - (R + T) - (R + T) * Math.sin(p);
  const h = (p) => A(p) * Math.cos(p) - B(p) * Math.sin(p);
  // h(0) = 2R - g > 0; past a quarter turn the tail would point back under the fold
  const hi0 = Math.PI / 2 - 1e-6;
  if (!(h(hi0) < 0)) throw hemError(`Hem length is shorter than the fold itself: a teardrop this size needs more than ${fmt(2 * (R + T))}`);
  let lo = 0, hi = hi0;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (h(m) > 0) lo = m; else hi = m; }
  const phi = (lo + hi) / 2;
  const Lf = B(phi) / Math.cos(phi);
  if (!(Lf > 1e-9)) throw hemError(`Hem length is shorter than the fold itself: a teardrop this size needs more than ${fmt(2 * (R + T))}`);
  return { phi, Lf };
}

/**
 * Rope: rolled over like a rolled hem (inside radius R) past 180 degrees, turned back flat about the rule's bend
 * radius r2, then the rest of its Length straight and parallel to the sheet, Gap from it.
 *   cos(phi) = (g - R + r2 + T) / (R + T + r2)      tail: Lt = L - (R + T) - (R + T + r2) sin(phi)
 * -> { phi (rad; 0 = the Gap is the curl's diameter: an open hem), Lt }   (fmt: how its refusals word a length)
 */
export function ropeGeometry({ T, R, g, L, r2, fmt = inch }) {
  if (!(R > 0)) throw hemError('The hem radius must be greater than zero');
  if (!(g > MIN_GAP)) throw hemError('The hem gap must be greater than zero');
  if (g > 2 * R + 1e-9) throw hemError(`The rope gap must not be bigger than the curl's inside diameter (2 x radius = ${fmt(2 * R)}); use an Open hem for a wider gap`);
  const rr = Math.max(r2 || 0, 0);
  let c = (g - R + rr + T) / (R + T + rr);
  if (c <= 1e-6) throw hemError(`The rope's Radius is too big for its Gap: make the Gap more than ${fmt(Math.max(R - rr - T, 0))} or the Radius smaller`);
  c = Math.min(c, 1);
  const phi = Math.abs(g - 2 * R) < 1e-9 ? 0 : Math.acos(c);
  const Lt = L - (R + T) - (R + T + rr) * Math.sin(phi);
  if (Lt < -1e-9) throw hemError(`Hem length is shorter than the fold itself: this rope needs at least ${fmt(L - Lt)}`);
  return { phi, Lt: Math.max(Lt, 0) };
}

/**
 * Double: the edge rolled over twice the same way, three layers with two gaps of Gap. The first fold (at the picked
 * edge) clears the middle layer (inside radius Gap + T / 2), the second (Length from the first fold's outside) has
 * inside radius Gap / 2, and the raw edge stops Setback short of the first fold's inner side.
 * -> { R1, R2, Lf2 (top layer), Lf3 (middle layer) }   (fmt: how its refusals word a length)
 */
export function doubleGeometry({ T, g, L, S, fmt = inch }) {
  if (!(g > MIN_GAP)) throw hemError('The hem gap must be greater than zero');
  const R1 = g + T / 2, R2 = g / 2;
  const Lf2 = L - R1 - R2 - 2 * T;
  if (Lf2 < -1e-9) throw hemError(`Hem length is shorter than the fold itself: a double hem with this Gap needs at least ${fmt(R1 + R2 + 2 * T)}`);
  // the raw edge's corners must clear the first fold's inside (it is round, the layer is square)
  const Smin = R1 - Math.sqrt(Math.max(R1 * R1 - (T * T) / 4, 0));
  if (!(S > Smin + 1e-6)) throw hemError(`The double hem's Setback must be more than ${fmt(Smin)}: the raw edge would run into the first fold`);
  const Lf3 = L - S - R2 - 2 * T;
  if (Lf3 < -1e-9) throw hemError(`The double hem Setback must be smaller than its Length: at most ${fmt(L - R2 - 2 * T)} here`);
  return { R1, R2, Lf2: Math.max(Lf2, 0), Lf3: Math.max(Lf3, 0) };
}

/**
 * The plan of one hem: the steps the kernel folds the edge's section by, the first fold's radius and angle (they
 * place it: Tangent starts the fold R0 + T back from the edge), the folds the flat pattern and Fab Check know it by.
 * in: { type, T, ruleR (the rule's bend radius), hemGap (the rule's Closed Hem Gap), length, gap, radius, angle (rad),
 * setback, fmt } — a field the type does not use is ignored. fmt words the lengths in its refusals (the dialog passes
 * app.fmtLen, so the dialog's and the AI's refusals read in the user's length format); without it, decimal inches.
 */
export function hemPlan({ type = 'flat', T, ruleR = T, hemGap = 0.01, length = 0.5, gap = 1 / 16, radius = 0.125, angle = 225 * DEG, setback = T, fmt = inch }) {
  if (!(T > 0)) throw hemError('The sheet metal rule has no thickness');
  if (!HEM_TYPES.includes(type)) throw hemError(`Unknown hem type "${type}"`);
  const L = length;
  const fold = (r, a, k = 1, extra = undefined) => ({ r, angle: a / DEG, fold: k, type, ...(extra !== undefined ? { extra } : {}) });
  let steps, folds, layers = 2;
  if (type === 'flat' || type === 'open') {
    const g = type === 'flat' ? hemGap : gap;
    if (!(g > MIN_GAP)) throw hemError(type === 'flat' ? 'The hem gap must be greater than zero (a closed hem is modeled with a small gap)' : 'The hem gap must be greater than zero');
    const R0 = g / 2;
    const Lf = L - (R0 + T);
    if (Lf < -1e-9) throw hemError('Hem length is shorter than the fold itself');
    steps = [{ R: R0, angle: Math.PI }, { leg: Math.max(Lf, 0) }];
    folds = [fold(R0, Math.PI)];
  } else if (type === 'rolled') {
    if (!(radius > 0)) throw hemError('The hem radius must be greater than zero');
    if (!(angle > 0) || angle > ROLLED_MAX_DEG * DEG + 1e-9) throw hemError(`The rolled hem angle must be between 0 and ${ROLLED_MAX_DEG} degrees`);
    steps = [{ R: radius, angle }];
    folds = [fold(radius, angle)];
    layers = 1;
  } else if (type === 'teardrop') {
    const { phi, Lf } = teardropGeometry({ T, R: radius, g: gap, L, fmt });
    steps = [{ R: radius, angle: Math.PI + phi }, { leg: Lf }];
    folds = [fold(radius, Math.PI + phi)];
  } else if (type === 'rope') {
    const r2 = Math.max(ruleR ?? T, 0);
    const { phi, Lt } = ropeGeometry({ T, R: radius, g: gap, L, r2, fmt });
    if (phi < 1e-9) {
      steps = [{ R: radius, angle: Math.PI }, { leg: Lt }];
      folds = [fold(radius, Math.PI)];
    } else {
      steps = [{ R: radius, angle: Math.PI + phi }, { R: r2, angle: phi, rev: true }, { leg: Lt }];
      folds = [fold(radius, Math.PI + phi), fold(r2, phi, 2)];
    }
  } else {
    const { R1, R2, Lf2, Lf3 } = doubleGeometry({ T, g: gap, L, S: setback, fmt });
    steps = [{ R: R1, angle: Math.PI }, { leg: Lf2 }, { R: R2, angle: Math.PI }, { leg: Lf3 }];
    // with a Hem deduction the double adds 2 x (Length - D) whatever its Setback: the second fold's flat takes the rest
    folds = [fold(R1, Math.PI, 1), fold(R2, Math.PI, 2, T + setback)];
    layers = 3;
  }
  return { type, steps, R0: steps[0].R, theta: steps[0].angle, folds, width: type === 'rolled' ? null : L, layers };
}

/** A fold's flat length when the rule's Hem deduction D sets it (flat and double hems): 2 (r + T) - D (+ its extra). */
export function deductedAllowance(fold, T, D) {
  return Math.max(2 * (fold.r + T) - D + (fold.extra || 0), 1e-6);
}

/**
 * What a hem adds to the flat pattern past the edge it was put on (inches): the bend math (each fold's angle x (its
 * inside radius + K T), the straight legs, less the R0 + T the Tangent position trims off the sheet) or, for a flat or
 * double hem when the rule has a Hem deduction D, its width less D (twice that for a double).
 * opts: { T, K, D (null = none), position ('tangent' | 'edge') }
 */
export function hemFlatExtra(plan, { T, K = 0.44, D = null, position = 'tangent' }) {
  const trim = position === 'edge' ? 0 : plan.R0 + T;
  if (D !== null && D !== undefined && Number.isFinite(D) && HEM_DEDUCTION_TYPES.has(plan.type)) {
    const out = (position === 'edge' ? plan.R0 + T : 0) + (plan.type === 'double' ? 2 : 1) * (plan.width - D);
    return out;
  }
  let s = -trim;
  for (const st of plan.steps) s += st.leg !== undefined ? st.leg : st.angle * (st.R + K * T);
  return s;
}
