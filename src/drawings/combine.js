// One drawing per design (0.28): a design that comes in with several drawings — shop drawings made
// part by part before 0.28, one drawing each — is read as ONE drawing whose sheets are those drawings. Each sheet keeps
// what was its drawing's own: its title block fields (sheet.title), its heading (sheet.heading) and the bodies it draws
// (sheet.bodies: its views and its parts list show those). Drawings of another paper size or drawing style than the
// first stay drawings of their own (their dimensions and scales are written for that style). Section and detail letters
// that two drawings both used are lettered again on the later sheet so the set reads A, B, C ... once.
// Pure: Doc's reader calls it on every design it opens (src/doc/document.js migrate), so saving keeps the combined
// drawing; a design with one drawing (or none) is handed back as it is.
import { DEFAULT_STYLE, nextLetter } from './letters.js'; // (c119w: not model.js and all it brings)

/** Style a drawing is written in (the defaults filled in), as one comparable string. */
const styleKey = (dw) => {
  const s = { ...DEFAULT_STYLE, ...(dw.style || {}) };
  return JSON.stringify([dw.size || 'B', dw.w || 17, dw.h || 11, ...Object.keys(s).sort().map((k) => [k, s[k]])]);
};

/** Letters a section or detail view uses, in a label written the usual way ("SECTION A-A", "DETAIL B"). */
const relabel = (label, from, to) => (typeof label === 'string' ? label.replace(new RegExp(`(^|[^A-Z])${from}(?=$|[^A-Z])`, 'g'), `$1${to}`) : label);

/**
 * drawings: doc.data.drawings. Returns { drawings, combined } — combined: how many drawings became sheets of the first
 * (0 when nothing changed; then `drawings` is the same array).
 */
export function combineDrawings(drawings, designName = '') {
  if (!Array.isArray(drawings) || drawings.length < 2) return { drawings, combined: 0 };
  const first = drawings[0];
  const key = styleKey(first);
  const members = drawings.filter((d) => d && Array.isArray(d.sheets) && styleKey(d) === key);
  if (members.length < 2 || members[0] !== first) return { drawings, combined: 0 };
  const host = {
    ...first,
    name: `${String(designName || '').trim() || 'Design'} Drawing`,
    bodies: null,
    title: { ...(first.title || {}) },
    open: members.some((d) => d.open),
    sheets: [],
  };
  for (const d of members) {
    const one = d.sheets.length === 1;
    for (const s of d.sheets) {
      const sheet = JSON.parse(JSON.stringify(s));
      sheet.name = one ? d.name : `${d.name} ${s.name}`;
      // what was the drawing's own stays with its sheets (a sheet's own fields win over the drawing's: model.js titleFields)
      if (!sheet.title) sheet.title = { ...(d.title || {}) };
      if (sheet.heading === undefined) sheet.heading = d.heading ?? '';
      if (sheet.bodies === undefined && Array.isArray(d.bodies) && d.bodies.length) sheet.bodies = [...d.bodies];
      // a letter the set already uses is given the next free one on this sheet (its section line, circle and caption follow)
      for (const v of sheet.views || []) {
        const m = v.section || v.detail;
        if (!m?.letter) continue;
        const used = [...host.sheets, sheet].some((x) => (x.views || []).some((y) => y !== v && (y.section || y.detail)?.letter === m.letter));
        if (!used) continue;
        const to = nextLetter({ sheets: [...host.sheets, sheet] });
        v.label = relabel(v.label, m.letter, to);
        m.letter = to;
      }
      host.sheets.push(sheet);
    }
  }
  const rest = drawings.filter((d) => !members.includes(d));
  return { drawings: [host, ...rest], combined: members.length - 1 };
}
