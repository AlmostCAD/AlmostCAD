// Sketch text with fields (0.114.0, round 2): a Text whose words hold {Name} shows parameter Name's value in its
// letters - a text parameter's words (a part number's piece, a finish), a number parameter's plain value - the way a
// configuration's part number does (doc/configs.js expandText). When a parameter (or a configuration) changes what a
// field reads, the text is laid out again before the design is rebuilt, so its profiles and cuts follow.
import { fieldsStale, updateText } from './textmake.js';
import { expandText } from '../doc/configs.js';

/** The {Name} filler for a design's texts. */
export const textFiller = (doc) => (s) => expandText(doc, s);

/** The texts whose fields read new words: [{ index (timeline), feature, id }]. */
export function staleTexts(doc) {
  const fill = textFiller(doc);
  const out = [];
  doc.features.forEach((f, index) => {
    if (f.type !== 'sketch' || !f.sk?.ents) return;
    for (const [id, e] of Object.entries(f.sk.ents)) if (fieldsStale(e, fill)) out.push({ index, feature: f, id });
  });
  return out;
}

/**
 * Lays out again every text whose fields read new words. fontFor(family, { bold, italic }) -> the font (fonts.js).
 * -> the timeline index of the first sketch changed, or -1 when none was. A font that cannot be read leaves that text
 * as it was (its words keep the last value shown).
 */
export async function refreshTextFields(doc, fontFor) {
  const fill = textFiller(doc);
  let first = -1;
  for (const { index, feature, id } of staleTexts(doc)) {
    const e = feature.sk.ents[id];
    let font;
    try { font = await fontFor(e.font?.family, { bold: !!e.bold, italic: !!e.italic }); } catch (err) { console.warn(`[text] ${feature.name}: the font of a text with fields could not be read: ${err.message || err}`); continue; }
    try { updateText(feature.sk, id, {}, font, { fields: fill }); } catch (err) { console.warn(`[text] ${feature.name}: ${err.message || err}`); continue; }
    if (first < 0 || index < first) first = index;
  }
  return first;
}
