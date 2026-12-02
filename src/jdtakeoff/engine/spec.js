// The job's duct spec read off the drawings' notes (round 8): whether the duct sizes shown are clear inside - a lined
// duct's sheet metal then bigger by its liner on every side (AlmostCAD TAKEOFF grows it) - and how thick the duct liner
// is. A drawing set rarely says the liner's thickness (the specifications book does); when it does, it is taken.
//
//   ductSpec(texts) -> { clearInside?: boolean, linerIn?: number, said: [the sentences that said it] } or null

// the sizes shown are the inside (air) sizes / the outside (sheet metal) sizes
const CLEAR = /\b(?:INSIDE CLEAR|CLEAR INSIDE|NET INSIDE|INSIDE (?:FREE |NET )?(?:DIMENSIONS?|SIZES?)|CLEAR (?:INTERNAL |INSIDE |AIRWAY )?(?:DIMENSIONS?|SIZES?)|INTERNAL (?:DIMENSIONS?|SIZES?)|AIRWAY (?:DIMENSIONS?|SIZES?))\b/;
const OUTSIDE = /\b(?:OUTSIDE|EXTERNAL|OVERALL|SHEET METAL) (?:DIMENSIONS?|SIZES?)\b/;
const DUCT = /\bDUCT/;
const SHOWN = /\b(?:SHOWN|INDICATED|NOTED|ON (?:THE )?(?:PLANS?|DRAWINGS?)|ARE)\b/;
// a liner and its thickness: 1" LINER, 1-1/2 INCH THICK LINING, LINED WITH 2" ...
const LINER = /\b(?:LINER|LINING|LINED|ACOUSTIC(?:AL)? INSULATION)\b/;
const THICK = /(?:^|[^\d/.])(\d(?:[- ]\d\/\d)?|\d\/\d|\d\.\d{1,2})\s*(?:"|''|IN\.?(?=\s|$)|INCH(?:ES)?)(?:\s*(?:THICK|THK))?/g;

/** A thickness as written (1, 1-1/2, 1 1/2, 1/2, 1.5) in inches, or NaN. */
function inches(t) {
  const m = /^(\d)(?:[- ](\d)\/(\d))?$/.exec(t);
  if (m) return +m[1] + (m[2] ? +m[2] / +m[3] : 0);
  const f = /^(\d)\/(\d)$/.exec(t);
  if (f) return +f[1] / +f[2];
  return Number.isFinite(+t) ? +t : NaN;
}

export function ductSpec(texts) {
  const joined = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t ?? '')).join(' ').toUpperCase();
  // a sentence ends at a period after a word of three letters, at a semicolon, or before the number of the next note
  const sentences = joined.split(/(?<=[A-Z]{3})\.\s+|;\s+|\s(?=\d{1,2}\.\d{0,2}\s+[A-Z])/);
  const out = { said: [] };
  for (const raw of sentences) {
    const t = raw.replace(/\s+/g, ' ').trim();
    if (t.length < 12 || t.length > 400) continue;
    const plain = t.replace(/^\(?\d{1,2}(?:\.\d{1,2})?\)?\.?\s+/, '');
    if (out.clearInside == null && DUCT.test(t) && SHOWN.test(t)) {
      if (CLEAR.test(t)) { out.clearInside = true; out.said.push(plain); continue; }
      if (OUTSIDE.test(t) && !/\bINSULATION\b/.test(t)) { out.clearInside = false; out.said.push(plain); continue; }
    }
    if (out.linerIn == null && LINER.test(t) && DUCT.test(t)) {
      const vals = [...t.matchAll(THICK)].map((m) => inches(m[1].replace(/\s+/g, ' '))).filter((v) => v >= 0.5 && v <= 3);
      if (vals.length) { out.linerIn = vals[0]; out.said.push(plain); }
    }
  }
  return out.clearInside == null && out.linerIn == null ? null : out;
}
