// A drawing's style defaults and its section / detail letters (c119w: out of model.js, so a design that is opened
// combines its drawings without loading the drawing code; model.js re-exports these).

const LETTERS = 'ABCDEFGHJKLMNPRTUVWY'; // ASME: no I, O, Q, S, X, Z
/** Next free section/detail letter of a drawing. */
export function nextLetter(drawing) {
  const used = new Set();
  for (const sh of drawing.sheets || []) for (const v of sh.views || []) {
    // (0.92.0) a duct section's letter too
    const l = v.section?.letter || v.detail?.letter || v.cut?.letter;
    if (l) used.add(l);
  }
  for (const ch of LETTERS) if (!used.has(ch)) return ch;
  for (const a of LETTERS) for (const b of LETTERS) if (!used.has(a + b)) return a + b;
  return 'Z';
}

/** Default drawing style: dimension text style ('bare' structural | 'in' sheet metal), finest fraction, scale form. */
export const DEFAULT_STYLE = { dim: 'bare', denom: 16, angDecimals: 0, scaleForm: 'ratio', angle: 'third', partsDenom: 16 };
