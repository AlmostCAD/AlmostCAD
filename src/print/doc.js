// (c120m) PRINT's data, kept with the design (doc.data.print; every change one undo step through app.editState):
//   { printer: id, material: id, settings: { layer, walls, top, bottom, infill, pattern, adhesion, supports... },
//     parts: [{ id, body, name?, R (the turn, 9 numbers), x, y (the footprint's middle on the bed, mm), plate }],
//     plates: n, current: the plate shown }
// The printers and materials are profiles.json's plus the person's own (prefs.print.printers / .materials), each
// overridable by id. Nothing here is a mesh: the parts' triangles come from the design (kernel-neutral).
import PROFILES from './profiles.json' with { type: 'json' };
import { I3 } from './orient.js';

export const PRINT = 'printing';
export const SETTINGS_DEFAULTS = Object.freeze({ ...PROFILES.settings });
export const PATTERNS = ['grid', 'gyroid', 'lines'];
export const ADHESION = ['skirt', 'brim', 'none'];
export const SUPPORT_TYPES = ['tree', 'bar'];

const clone = (x) => JSON.parse(JSON.stringify(x));
/** A printer id an earlier build saved, and the one it is now (a design or a person's own profile keeps loading). */
const OLD_PRINTER_IDS = new Map([['k1max', '300-klipper']]); // older saves
export const printerIdNow = (id) => OLD_PRINTER_IDS.get(id) || id;

/** The design's print setup, cleaned (an older design has none: the defaults). */
export function printOf(data) {
  const p = data?.print || {};
  return {
    printer: printerIdNow(p.printer || PROFILES.printers[0].id),
    material: p.material || PROFILES.materials[0].id,
    settings: { ...SETTINGS_DEFAULTS, ...(p.settings || {}) },
    parts: Array.isArray(p.parts) ? p.parts.filter((q) => q && q.body).map((q) => ({ ...q, R: Array.isArray(q.R) && q.R.length === 9 ? q.R : I3.slice(), x: Number(q.x) || 0, y: Number(q.y) || 0, plate: Math.max(0, Math.round(q.plate || 0)) })) : [],
    plates: Math.max(1, Math.round(p.plates || 1)),
    current: Math.max(0, Math.round(p.current || 0)),
  };
}
/** One undo step on the design's print setup: mutate(print) changes it in place. */
export function editPrint(app, label, mutate) {
  let out;
  app.editState(label, (doc) => {
    const p = printOf(doc.data);
    out = mutate(p);
    p.current = Math.min(p.current, p.plates - 1);
    doc.data.print = clone(p);
  });
  app.printWs?.refresh?.();
  return out;
}

const prefsOf = (prefs) => prefs?.print || {};
/** Every printer: the neutral ones, then the person's own (an own one with a neutral id replaces it). */
export function printersOf(prefs) {
  const own = (prefsOf(prefs).printers || []).filter((x) => x && x.id).map((x) => ({ ...x, id: printerIdNow(x.id) }));
  return [...PROFILES.printers.filter((p) => !own.some((o) => o.id === p.id)).map((p) => ({ ...clone(p), own: false })), ...own.map((p) => ({ ...clone(PROFILES.printers[0]), ...clone(p), own: true }))];
}
export function materialsOf(prefs) {
  const own = (prefsOf(prefs).materials || []).filter((x) => x && x.id);
  return [...PROFILES.materials.filter((m) => !own.some((o) => o.id === m.id)).map((m) => ({ ...clone(m), own: false })), ...own.map((m) => ({ ...clone(PROFILES.materials[0]), ...clone(m), speed: { ...PROFILES.materials[0].speed, ...(m.speed || {}) }, own: true }))];
}
export const printerById = (prefs, id) => printersOf(prefs).find((p) => p.id === printerIdNow(id)) || printersOf(prefs)[0];
export const materialById = (prefs, id) => materialsOf(prefs).find((m) => m.id === id) || materialsOf(prefs)[0];
export const printerOf = (app) => printerById(app.prefs, printOf(app.doc.data).printer);
export const materialOf = (app) => materialById(app.prefs, printOf(app.doc.data).material);

/** Keep a person's own printer or material in Preferences (a setting, not an undo step). */
export function saveProfile(app, kind, rec) {
  const pp = (app.prefs.print ||= {});
  const list = (pp[kind] ||= []);
  const i = list.findIndex((x) => x.id === rec.id);
  const clean = clone(rec); delete clean.own;
  if (i >= 0) list[i] = clean; else list.push(clean);
  app.savePrefs?.();
}
export function deleteProfile(app, kind, id) {
  const pp = (app.prefs.print ||= {});
  pp[kind] = (pp[kind] || []).filter((x) => x.id !== id);
  app.savePrefs?.();
}

/** The settings checked: words for what is wrong, or null. */
export function settingsProblem(S, printer) {
  if (!(S.layer > 0) || S.layer > printer.nozzle * 0.8) return `Layer Height: more than 0 and at most ${(printer.nozzle * 0.8).toFixed(2)} mm (${(printer.nozzle * 0.8 / 25.4).toFixed(3)} in; 80% of the nozzle)`;
  if (!(S.firstLayer > 0) || S.firstLayer > printer.nozzle * 0.9) return `First Layer Height: more than 0 and at most ${(printer.nozzle * 0.9).toFixed(2)} mm (${(printer.nozzle * 0.9 / 25.4).toFixed(3)} in)`;
  if (!(S.walls >= 1 && S.walls <= 20)) return 'Walls: 1 to 20';
  if (!(S.top >= 0 && S.top <= 50) || !(S.bottom >= 0 && S.bottom <= 50)) return 'Top and Bottom Layers: 0 to 50';
  if (!(S.infill >= 0 && S.infill <= 100)) return 'Infill: 0 to 100 percent';
  if (!PATTERNS.includes(S.pattern)) return `Infill Pattern: ${PATTERNS.join(', ')}`;
  if (!ADHESION.includes(S.adhesion)) return `Adhesion: ${ADHESION.join(', ')}`;
  if (!SUPPORT_TYPES.includes(S.supportType)) return `Support Type: ${SUPPORT_TYPES.join(', ')}`;
  if (!(S.supportAngle >= 10 && S.supportAngle <= 89)) return 'Support Angle: 10 to 89 degrees';
  if (!(S.spacing >= 0)) return 'Part Spacing: 0 or more';
  // (0.118.0) the dialogs' own limits, so AI control cannot keep what a dialog would refuse
  const inch = (mm) => `${Number((mm / 25.4).toFixed(2))} in`;
  if (!(S.supportDensity >= 5 && S.supportDensity <= 100)) return `Support Density: 5 to 100 percent (not ${S.supportDensity})`;
  if (!(Number.isInteger(S.supportGap) && S.supportGap >= 0 && S.supportGap <= 5)) return `Support Z Gap: a whole number of layers from 0 to 5 (not ${S.supportGap})`;
  if (!(S.brimWidth >= 0 && S.brimWidth <= 100)) return `Brim Width: 0 to ${inch(100)} (100 mm)`;
  if (!(S.skirtDistance >= 0 && S.skirtDistance <= 100)) return `Skirt Distance: 0 to ${inch(100)} (100 mm)`;
  if (!(Number.isInteger(S.skirtLoops) && S.skirtLoops >= 1)) return `Skirt Loops: a whole number, 1 or more (not ${S.skirtLoops})`;
  if (!(S.edge >= 0 && S.edge <= 100)) return `Edge Margin: 0 to ${inch(100)} (100 mm)`;
  return null;
}

export { PROFILES };
