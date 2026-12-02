// BUILDING > SEND > Export Building IFC… (0.106.0, part B4): the building - drawn and opened together - as an IFC 4.3 model (millimetres)
// for any IFC viewer. Written like TAKEOFF's Export IFC… (src/takeoff/ifcui.js): the window asks only what is the
// person's to say (the project's name and number; units and schema are what the engine writes), the save window follows, and the
// choices are kept with the design (one undo step). The file's writer is exportBuildingIfc (src/building/ifcout.js).
//
//   buildingIfcSettings(app) -> { name, number, id }           the design's choices, else the design's name
//   buildingIfcOf(app, s) -> Promise<{ text, elements, shapes, report, notes, name }>   the file's text for these choices
//   keepBuildingIfc(app, s, label?) -> boolean                 the choices kept with the design (one undo step), false when unchanged
//   saveBuildingIfc(app, s) -> Promise<path | null>            the save window, the file, the toast
//   openExportBuildingIfc(app) -> the modal                    EXPORT BUILDING IFC
//   ifcWords({ elements, shapes }) -> "(12 elements; 3 shapes not written)"
import { h, toast, modal } from '../ui/dom.js';
import { host } from '../io/host.js';
import { exportBuildingIfc } from './index.js';

const NO_BUILDING = 'Open a building model first (BUILDING > OPEN > Open Building Model)';
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const stem = (name) => String(name || 'Building').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Building';

/** A project's GlobalId from its name: the same building gives the same id on the next export (a viewer then sees one project, not a new one each time). */
export function projectUuid(text) {
  let a = 0x811c9dc5, b = 0x01000193, c = 0x9e3779b9, d = 0x85ebca6b;
  for (const ch of String(text)) {
    const k = ch.codePointAt(0);
    a = Math.imul(a ^ k, 0x01000193) >>> 0; b = Math.imul(b + k, 0x85ebca6b) >>> 0; c = Math.imul(c ^ (k << 3), 0xc2b2ae35) >>> 0; d = Math.imul(d + (k * 31), 0x27d4eb2f) >>> 0;
  }
  const hex = (v) => v.toString(16).padStart(8, '0');
  const s = hex(a) + hex(b) + hex(c) + hex(d);
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-a${s.slice(17, 20)}-${s.slice(20, 32)}`;
}

export function buildingIfcSettings(app) {
  const s = app.doc.data.building?.ifc || {};
  const name = typeof s.name === 'string' && s.name.trim() ? s.name.trim() : String(app.doc.data.building?.name || app.doc.name || 'Building');
  return { name: name.slice(0, 120), number: typeof s.number === 'string' ? s.number.trim().slice(0, 60) : '' };
}

/** The IFC text of the live building with these choices. Throws an Error in words (no building, nothing in it). */
export async function buildingIfcOf(app, s = buildingIfcSettings(app)) {
  const live = await app.buildingLive?.ensure();
  if (!live) throw new Error(NO_BUILDING);
  const v = live.building();
  const real = v.order.filter((id) => v.info[id].real && v.info[id].kind !== 'grid').length;
  if (!real) throw new Error('Nothing to export: the building has no elements');
  const out = exportBuildingIfc(live, { project: { id: projectUuid(`${s.name}|${s.number}`), name: s.name, number: s.number }, timeStamp: new Date().toISOString().slice(0, 19) });
  return { text: out.text, bytes: out.bytes, elements: real, shapes: out.report.shapesLeftOut || 0, report: out.report, notes: out.notes, name: s.name };
}

export const ifcWords = ({ elements, shapes }) => `${plural(elements, 'element')}${shapes ? `; ${plural(shapes, 'shape')} not written` : ''}`;

/** The choices kept with the design (one undo step 'Export IFC settings'), as TAKEOFF's are. */
export function keepBuildingIfc(app, s, label = 'Export IFC settings') {
  const was = app.doc.data.building?.ifc;
  if (!app.doc.data.building || (was && JSON.stringify(was) === JSON.stringify(s)) || (!was && s.name === buildingIfcSettings(app).name && !s.number)) return false;
  app.editState(label, (doc) => { if (doc.data.building) doc.data.building.ifc = { name: s.name, number: s.number }; });
  return true;
}

/** Write the file: the save window, then what went in it; the choices kept with the design once it is saved. */
export async function saveBuildingIfc(app, s) {
  let r;
  try { r = await buildingIfcOf(app, s); } catch (e) { toast(/^Nothing to export|^Open a building/.test(e.message) ? e.message : `Export failed: ${e.message}`, /^Nothing to export|^Open a building/.test(e.message) ? 'info' : 'error'); return null; }
  try {
    const path = await host.exportFile({ defaultName: `${stem(app.doc.name || s.name)} building.ifc`, data: r.text, filters: [{ name: 'IFC (*.ifc)', extensions: ['ifc'] }] });
    if (!path) return null;
    keepBuildingIfc(app, s);
    toast(`Building IFC saved: ${path} (${ifcWords(r)})`, r.shapes ? 'warn' : 'ok', 6000);
    return path;
  } catch (e) {
    toast(`Export failed: ${e.message}`, 'error');
    return null;
  }
}

/** The Export Building IFC window. */
export function openExportBuildingIfc(app) {
  const d = app.doc.data.building;
  if (!d) { toast(NO_BUILDING, 'info'); return null; }
  const s0 = buildingIfcSettings(app);
  const left = (app.buildingLive?.view?.() || { order: [], info: {} });
  const shapes = left.order.filter((id) => left.info[id]?.real === false).length;
  const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
  const field = (v) => h('input', { class: 'inp', value: v, spellcheck: 'false' });
  const fName = field(s0.name), fNumber = field(s0.number);
  const dlg = modal({
    title: 'EXPORT BUILDING IFC', width: 440,
    body: h('div', { class: 'tk-dlg' },
      row('Project name', fName, 'The IFC project\'s name: what IFC viewers list the model under'),
      row('Project number', fNumber, 'The IFC project\'s number (left blank when there is none)'),
      h('div', { class: 'sl-hint' }, `${shapes ? `${plural(shapes, 'shape')} ${shapes === 1 ? 'is' : 'are'} not written: ${shapes === 1 ? 'it is' : 'they are'} drawn from the file as boxes, not built as walls or rooms. ` : ''}The building is written as IFC 4.3, in millimeters.`)),
    buttons: [
      { label: 'Export', primary: true, action: () => {
        const s = { name: fName.value.trim() || s0.name, number: fNumber.value.trim() };
        setTimeout(() => { saveBuildingIfc(app, s); }, 0);
        return true;
      } },
      { label: 'Cancel' },
    ],
  });
  // Enter exports (as TAKEOFF's Export IFC); the project's name is ready to type over
  for (const f of [fName, fNumber]) f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dlg?.el?.querySelector('.modal-foot .btn.primary')?.click(); } });
  setTimeout(() => { fName.focus(); fName.select(); });
  return dlg;
}
