// TAKEOFF > BUILD > SEND > Export IFC… (0.93.0): the window of the IFC export (ifc.js writes the file) - its unit, the
// level the duct goes on, where the takeoff's plan lands in the project's coordinates and what goes - then the file is
// saved (host.exportFile). The choices are kept with the design (doc.data.takeoff.ifc: one undo step when they change),
// so the next export lands the same way.
//
//   ifcSettings(ws)            -> { units, level, elevation, offset [x, y, z], turn, groups, quantities, schema, ports } the design's, else the defaults
//                                 (0.104.0: schema 'IFC4' (or 'IFC4X3_ADD2'), ports = Connections on unless the design turned them off)
//   ifcOfWorkspace(ws, s)      -> ifc.js's answer for what is built now: TAKEOFF's model, the hangers laid out, the shop
//                                 drawing's piece numbers (AI control's takeoff "ifc" writes it too)
//   openExportIfc(ws)          the window
import { h, toast, modal } from '../ui/dom.js';
import { host } from '../io/host.js';
import { ifcOfTakeoff, IFC_GROUPS, IFC_SCHEMAS } from './ifc.js';
import { builtHangers } from './engine.js';
import { camNumbers } from '../drawings/shoppieces.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const GROUP_KEYS = IFC_GROUPS.map(([k]) => k);
/** What each group of What goes holds. */
const GROUP_WORDS = {
  duct: 'straight duct, risers and drops, cut at their joints',
  fittings: 'elbows, transitions, offsets, tees, taps and caps',
  accessories: 'dampers, access doors, attenuators, coils',
  devices: 'diffusers, grilles, registers, louvers',
  boxes: 'VAV boxes and dual duct terminals',
  units: 'rooftop units, air handlers, fans, fan coils',
  flex: 'flex runouts',
  hangers: 'rods, struts and straps',
};

/** The export's choices: the design's (doc.data.takeoff.ifc), else the defaults - (0.94.0) a takeoff read off an IFC
 *  model on its level, at that level's height, so the duct goes back where it came from. */
export function ifcSettings(ws) {
  const s = ws.app.doc.data.takeoff?.ifc || {};
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const job = ws.job;
  const known = job?.level && Number.isFinite(job?.heights?.levels?.[job.level]) ? job.level : null;
  return {
    units: s.units === 'ft' ? 'ft' : 'mm',
    level: typeof s.level === 'string' && s.level.trim() ? s.level.trim() : String(known || job?.scope?.floor || 'Level 1'),
    elevation: Number.isFinite(s.elevation) ? s.elevation : known ? job.heights.levels[known] : 0,
    offset: [0, 1, 2].map((i) => num(s.offset?.[i])),
    turn: num(s.turn),
    groups: Array.isArray(s.groups) ? s.groups.filter((g) => GROUP_KEYS.includes(g)) : GROUP_KEYS.slice(),
    // (0.100.0) base quantities on every duct segment and fitting: on unless the design turned them off
    quantities: s.quantities !== false,
    // (0.104.0) the schema the file is written in (IFC 4 unless the design chose 4.3) and the connections between pieces (on)
    schema: Object.hasOwn(IFC_SCHEMAS, s.schema) ? s.schema : 'IFC4',
    ports: s.ports !== false,
  };
}

/** What is built now as IFC text with these choices (ifc.js). */
export async function ifcOfWorkspace(ws, s = ifcSettings(ws)) {
  ws.endPreview?.();
  const built = ws.order.slice(0, ws.shown);
  const model = ws.tm.model(built);
  let numbers = null;
  // (the shop drawing's piece numbers: a numbered piece's Tag says its sheet's drawing number and its number)
  try { numbers = camNumbers(ws.app.doc.data, ws.std || {}); } catch (e) { console.error(e); }
  const hangers = s.groups.includes('hangers') ? builtHangers(ws.job, model, built, ws.std || {}) : null;
  const info = await host.appInfo().catch(() => ({}));
  return ifcOfTakeoff(ws.job, model, {
    hangers, numbers, standards: ws.std || {}, name: ws.fileStem(), units: s.units, offset: s.offset, rotDeg: s.turn,
    storey: s.level, elevation: s.elevation, app: `AlmostCAD ${info.version || ''}`.trim(), only: new Set(s.groups), quantities: s.quantities !== false,
    schema: s.schema, ports: s.ports !== false,
  });
}

/** Keep the choices with the design when they changed (one undo step; the loaded models move with the placement). */
export function keepSettings(ws, s, label = 'Export IFC settings') {
  const was = ws.app.doc.data.takeoff?.ifc;
  if (was && JSON.stringify(was) === JSON.stringify(s)) return false;
  ws.edit(label, (t) => { t.ifc = { ...s, offset: s.offset.slice(), groups: s.groups.slice() }; });
  ws.models?.sync?.();
  return true;
}

/** Write the file: the save window, then what went in it; the choices kept with the design once it is saved. */
async function saveIfc(ws, s) {
  let r;
  try { r = await ifcOfWorkspace(ws, s); } catch (e) { toast(`Export failed: ${e.message}`, 'error'); return null; }
  if (!r.elements) { toast('Nothing to export: none of what goes is built', 'info'); return null; }
  try {
    const path = await host.exportFile({ defaultName: `${ws.fileStem()}.ifc`, data: r.text, filters: [{ name: 'IFC (*.ifc)', extensions: ['ifc'] }] });
    if (!path) return null;
    keepSettings(ws, s);
    const joined = r.ports ? `, ${plural(r.connections, 'connection')}, ${plural(r.openPorts, 'open end')}` : '';
    const left = r.skipped.length ? `; ${plural(r.skipped.length, 'piece')} left out (${r.skipped.slice(0, 3).map((x) => `${x.what}: ${x.why}`).join('; ')}${r.skipped.length > 3 ? '; …' : ''})` : '';
    toast(`IFC saved: ${path} (${plural(r.elements, 'element')}${joined}${left})`, left ? 'warn' : 'ok', 6000);
    return path;
  } catch (e) {
    toast(`Export failed: ${e.message}`, 'error');
    return null;
  }
}

/** The Export IFC window. */
export function openExportIfc(ws) {
  if (!ws.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
  if (!ws.shown) { toast('Nothing built yet: build the takeoff first (BUILD > Build All)', 'info'); return null; }
  const s0 = ifcSettings(ws);
  const L = ws.fmt.long;
  const row = (label, el, tip) => h('div', { class: 'drow', title: tip }, h('label', null, label), el);
  const sel = (opts, v) => { const s = h('select', { class: 'inp' }, opts.map(([k, t]) => h('option', { value: k }, t))); s.value = v; return s; };
  const field = (v) => h('input', { class: 'inp', value: v, spellcheck: 'false' });
  const fUnits = sel([['mm', 'Millimeters'], ['ft', 'Feet']], s0.units);
  const fSchema = sel(Object.entries(IFC_SCHEMAS).map(([k, v]) => [k, v.label]), s0.schema);
  const fLevel = field(s0.level);
  const fElev = field(L(s0.elevation));
  const fX = field(L(s0.offset[0])), fY = field(L(s0.offset[1])), fZ = field(L(s0.offset[2]));
  const fTurn = field(`${Math.round(s0.turn * 1000) / 1000}°`);
  const hung = !!ws.job.hangers?.items?.length;
  const boxes = IFC_GROUPS.map(([k, label]) => {
    const b = h('input', { type: 'checkbox' });
    b.checked = s0.groups.includes(k) && (k !== 'hangers' || hung);
    if (k === 'hangers' && !hung) b.disabled = true;
    const words = k === 'hangers' && !hung ? 'none laid out yet (MODIFY > HANGERS)' : GROUP_WORDS[k];
    return { k, b, el: row(label, h('label', { class: 'chk' }, b, h('span', null, words)), `${label} in the file: untick to leave them out`) };
  });
  const qBox = h('input', { type: 'checkbox' });
  qBox.checked = s0.quantities;
  const qRow = row('Base quantities', h('label', { class: 'chk' }, qBox, h('span', null, 'lengths, areas and weight of each duct piece')), 'Write buildingSMART\'s base quantities on each duct segment and fitting (Qto_DuctSegmentBaseQuantities, Qto_DuctFittingBaseQuantities), so coordination tools list each piece\'s lengths, areas and weight. A quantity the takeoff has no number for is left out');
  const pBox = h('input', { type: 'checkbox' });
  pBox.checked = s0.ports;
  const pRow = row('Connections', h('label', { class: 'chk' }, pBox, h('span', null, 'where each piece joins the next')), 'Write each piece\'s openings as ports and join the ones that meet (IFCRELCONNECTSPORTS), so a viewer can follow the duct from piece to piece. Openings that meet nothing are counted as open ends');
  // (a box left as it opened keeps the exact value it shows rounded)
  const lengths = [[fElev, 'elevation', s0.elevation], [fX, 0, s0.offset[0]], [fY, 1, s0.offset[1]], [fZ, 2, s0.offset[2]]].map(([f, k, v]) => [f, k, v, f.value]);
  const turnShown = fTurn.value;
  const dlg = modal({
    title: 'EXPORT IFC', width: 440,
    body: h('div', { class: 'tk-dlg' },
      row('Length unit', fUnits, 'The file\'s length unit: millimeters, as most models are, or feet. Coordination tools read either'),
      row('Schema', fSchema, 'IFC 4 writes schema IFC4 with the view definition ReferenceView_V1.2. IFC 4.3 writes schema IFC4X3_ADD2 with the view definition ReferenceView, the same pieces under the newer schema. Verify: the IFC 4.3 file is written with the same entities as the IFC 4 one'),
      qRow,
      pRow,
      row('Level', fLevel, 'The level (the IFC storey) the duct goes on'),
      row('Elevation', fElev, 'The level\'s floor above the project\'s zero: the takeoff\'s heights are over its floor'),
      row('Move X', fX, 'How far the takeoff\'s plan moves along the project\'s X (east), after it turns'),
      row('Move Y', fY, 'How far the takeoff\'s plan moves along the project\'s Y (north), after it turns'),
      row('Move Z', fZ, 'How far the duct moves up (down below zero), over the level\'s elevation'),
      row('Turn', fTurn, 'How far the takeoff\'s plan turns about its 0,0 before it moves, in degrees counter-clockwise seen from above'),
      ...boxes.map((x) => x.el),
      h('div', { class: 'sl-hint' }, 'What is built goes as the shop makes it: straight duct cut at its joints, with its piece number when the shop drawing numbers it, and each fitting, box, air device, unit and hanger with its true shape, in its system and on the level, colored as TAKEOFF draws it.'),
      h('div', { class: 'sl-hint' }, 'Base quantities: each straight and fitting carries its length, its cross-section areas, its outside surface and its weight, so coordination tools can total them. The weight comes from the gauge set in PROPERTIES > FABRICATION: with no gauge, no weight.'),
      h('div', { class: 'sl-hint' }, 'Connections: each piece\'s openings are written as ports and the ones that meet are joined. After the file is saved the message says how many connections and how many open ends there are (duct ends, risers and taps that meet nothing are open).'),
      h('div', { class: 'sl-hint' }, 'Open the file beside the other models in the coordination tool, or upload it to the folder the coordination space uses. Move and Turn put the takeoff\'s plan on the project\'s base point when the other models use one. Your choices are kept with the design.')),
    buttons: [
      { label: 'Export', primary: true, action: () => {
        const s = { units: fUnits.value === 'ft' ? 'ft' : 'mm', level: fLevel.value.trim() || String(ws.job?.scope?.floor || 'Level 1'), elevation: 0, offset: [0, 0, 0], turn: 0, groups: [], quantities: qBox.checked, schema: fSchema.value, ports: pBox.checked };
        for (const [f, k, was, shown] of lengths) {
          try { const v = f.value === shown ? was : ws.mod.len(f.value); if (k === 'elevation') s.elevation = v; else s.offset[k] = v; f.classList.remove('bad'); } catch (e) { f.classList.add('bad'); toast(e.message, 'error'); return false; }
        }
        try { s.turn = fTurn.value === turnShown ? s0.turn : ws.mod.ang(fTurn.value); fTurn.classList.remove('bad'); } catch (e) { fTurn.classList.add('bad'); toast(e.message, 'error'); return false; }
        // (Hangers, waiting for a layout, stays wanted: the file after Lay Out Hangers has them)
        s.groups = boxes.filter((x) => x.b.checked || x.b.disabled).map((x) => x.k);
        if (!boxes.some((x) => x.b.checked)) { toast('Tick what goes in the file', 'error'); return false; }
        setTimeout(() => { saveIfc(ws, s); }, 0);
        return true;
      } },
      { label: 'Cancel' },
    ],
  });
  // Enter exports (as HEIGHTS' Work Out Heights); the level is ready to type over
  for (const f of [fLevel, fElev, fX, fY, fZ, fTurn]) f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dlg?.el?.querySelector('.modal-foot .btn.primary')?.click(); } });
  setTimeout(() => { fLevel.focus(); fLevel.select(); });
  return dlg;
}
