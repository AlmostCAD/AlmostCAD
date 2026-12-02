// (0.113.0 c115d) Fields in a sheet's text: a note or leader note may hold {PART NUMBER}, {MATERIAL}, {MASS} ... which
// the sheet fills from the design and the drawing each time it draws, so they follow a renamed part, a new material or
// a title block change. `fillFields` is pure; `sheetProps` reads the app (mass from a cache the workspace fills).
import { materialById } from '../parts/materials.js';
import { titleFields, sheetScaleText } from './model.js';
import { tableOf, activeRow } from '../doc/configs.js'; // 0.115.0 m115: the Configuration field

/** The fields Text and Leader offer (Insert Field), by the words written in the text. */
export const FIELDS = [
  { key: 'PART NUMBER', label: 'Part Number', tip: 'The DWG NO of the title block, else the active configuration\'s part number, else the part\'s name' },
  { key: 'PART NAME', label: 'Part Name', tip: 'The sheet\'s part (its one body), else the design\'s name' },
  { key: 'DESCRIPTION', label: 'Description', tip: 'The title block\'s TITLE' },
  { key: 'MATERIAL', label: 'Material', tip: 'The physical material of the sheet\'s bodies (MIXED when they differ)' },
  { key: 'MASS', label: 'Mass', tip: 'What the sheet\'s bodies weigh, from their physical material (lb)' },
  { key: 'DESIGNER', label: 'Designer', tip: 'DRAWN in the title block' },
  { key: 'CHECKED', label: 'Checked By', tip: 'CHECKED in the title block' },
  { key: 'DATE', label: 'Date', tip: 'The title block\'s date' },
  { key: 'PROJECT', label: 'Project', tip: 'PROJECT in the title block' },
  { key: 'REV', label: 'Revision', tip: 'REV in the title block' },
  { key: 'SCALE', label: 'Scale', tip: 'The sheet\'s scale' },
  { key: 'SHEET', label: 'Sheet', tip: 'This sheet\'s number of the drawing\'s sheets (2/5)' },
  { key: 'DESIGN', label: 'Design Name', tip: 'The design\'s name' },
  // 0.115.0 m115: the design's active configuration (its Part Number fills PART NUMBER when the title block has none)
  { key: 'CONFIGURATION', label: 'Configuration', tip: 'The design\'s active configuration (nothing when it has none)' },
];
const KEYS = new Set(FIELDS.map((f) => f.key));

/** Text with its {FIELD}s filled from props (a field with no value yet reads as nothing; unknown braces stay). */
export function fillFields(text, props) {
  if (typeof text !== 'string' || !text.includes('{')) return text;
  return text.replace(/\{([A-Z][A-Z ]{1,20})\}/g, (m, k) => (KEYS.has(k) ? String(props?.[k] ?? '') : m));
}

/** Does a text hold a field? */
export const hasFields = (text) => typeof text === 'string' && /\{([A-Z][A-Z ]{1,20})\}/.test(text) && [...text.matchAll(/\{([A-Z][A-Z ]{1,20})\}/g)].some((m) => KEYS.has(m[1]));

/** Weight in pounds as the sheet writes it: 12.4 LB, 0.42 LB. */
export const massText = (lb) => (Number.isFinite(lb) ? `${lb >= 10 ? lb.toFixed(1) : lb.toFixed(2)} LB` : '');

/**
 * The field values of sheet `i` of drawing `dw`: ids are the bodies it shows (drawingBodyIds), `mass` the pounds they
 * weigh (null while it is worked out).
 */
export function sheetProps(app, dw, i, { ids = [], mass = null } = {}) {
  const sh = dw.sheets[i];
  const t = titleFields(dw, i, { scaleText: sheetScaleText(dw, sh) });
  const doc = app.doc;
  const one = ids.length === 1 ? ids[0] : null;
  const name = one ? doc.bodyState(one)?.name || app.vp?.bodies?.get(one)?.name || one : doc.name || '';
  const mats = [...new Set(ids.map((id) => materialById(doc.materialOf(id))?.dwg || ''))];
  const cfg = activeRow(tableOf(doc.data));
  return {
    'PART NUMBER': t.dwgNo || cfg?.partNumber || name,
    'PART NAME': String(name).toUpperCase(),
    DESCRIPTION: t.title,
    MATERIAL: mats.length === 1 ? mats[0] : mats.length ? 'MIXED' : '',
    MASS: massText(mass),
    DESIGNER: t.drawn, CHECKED: t.checked, DATE: t.date, PROJECT: t.project, REV: t.rev,
    SCALE: t.scale, SHEET: t.sheet, DESIGN: doc.name || '',
    CONFIGURATION: cfg?.name || '',
  };
}

/** Pounds the bodies weigh (their volume times their physical material's density; bodies with none count nothing). */
export async function massOf(app, ids) {
  const index = app.doc.marker - 1;
  let lb = 0;
  for (const id of ids) {
    const m = materialById(app.doc.materialOf(id));
    if (!m?.density) continue;
    try { lb += ((await app.kernel.call('massProps', { index, bodyId: id })).volume || 0) * m.density; } catch { /* not there */ }
  }
  return lb;
}
