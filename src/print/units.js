// (c120m fix round) PRINT's numbers as the person reads them: lengths in inches (feet and inches for a long filament
// length), with millimeters kept beside them where printers think in millimeters (nozzle, layer height, line width,
// speeds in mm/s). The print setup and the profiles keep millimeters inside (what the slicer and the G-code use).
const MM = 25.4;
const fix = (v, n) => String(Number(v.toFixed(n)));

/** A millimeter amount in decimal inches: 0.2 -> "0.008 in". */
export const inchOf = (mm, places = 3) => `${fix(mm / MM, places)} in`;
/** mm with its inches beside it: 0.4 -> "0.4 mm (0.016 in)". */
export const mmAndIn = (mm, places = 3) => `${fix(mm, 3)} mm (${inchOf(mm, places)})`;
/** mm/s with in/s beside it: 150 -> "150 mm/s (5.9 in/s)". */
export const speedAndIn = (mms) => `${fix(mms, 1)} mm/s (${fix(mms / MM, 1)} in/s)`;
/** A length field's expression in inches for a millimeter amount (to a thousandth of an inch). */
export const inExpr = (mm) => `${fix(mm / MM, 3)} in`;
/** A length field's inches back to the millimeters the print setup keeps (to a thousandth of a millimeter). */
export const toMM = (inches) => Math.round(inches * MM * 1000) / 1000;
/** A length in the design's own way (fractional inches) with mm beside it: 4 -> 5/32" (4 mm). */
export const lenWords = (fmt, mm) => `${fmt(mm / MM)} (${fix(mm, 1)} mm)`;
/** A long length in feet and inches (fractional to 1/8) when the design shows fractional inches; else its own way. */
export function longWords(app, mm) {
  const inches = mm / MM;
  const format = app.doc?.settings?.displayFormat || app.prefs?.displayFormat || 'fractional';
  if (inches < 12 || format !== 'fractional') return app.fmtLen(inches);
  return app.fmtLen(inches, { format: 'architectural', denom: 8 });
}
/** An area in square inches: 645.16 mm² -> "1.00 in²". */
export const areaWords = (mm2) => `${(mm2 / (MM * MM)).toFixed(mm2 / (MM * MM) < 10 ? 2 : 1)} in²`;
/** A volume in cubic inches: 16387 mm³ -> "1.00 in³". */
export const volWords = (mm3) => `${(mm3 / (MM ** 3)).toFixed(mm3 / (MM ** 3) < 10 ? 2 : 1)} in³`;
/** Grams with ounces beside them. */
export const weightWords = (g) => `${g.toFixed(1)} g (${(g / 28.3495).toFixed(2)} oz)`;
