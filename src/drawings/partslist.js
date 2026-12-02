// Parts list rows for a drawing (renderer side): steel frame members and plates grouped like the cut list (with the
// shop's description callouts `HSS3X3X3/16 L=36 1/2"`), duct fittings grouped by identical takeoff items, sheet metal
// bodies with their gage, any other bodies by name, and library hardware last (identical parts together, like
// `HEX CAP SCREW 3/8-16 X 1-1/4 GRADE 5 ZINC`). Items number frames first, then ducts, sheet metal, others, hardware.
import { formatLength } from '../core/units.js';
import { groupCutList } from '../frames/cutlist.js';
import { FITTINGS, materialLabel, sizeText } from '../duct/catalog.js';
import { ductFittings } from '../duct/jductcam.js';
import { viewBodies } from './views.js';
import { hiddenOf } from './viewhide.js';
import { PART_MATERIALS, hardwareRank } from '../parts/catalog.js';
import { materialById } from '../parts/materials.js';
import { thicknessText } from './dimtext.js';
import { familyMaterial } from '../frames/library.js';
import { groupBodies, needsKeys, bodyShapeKeys } from '../parts/groupBodies.js';

const frac = (v, denom = 16) => formatLength(v, { format: 'fractional', denom, unit: false });

/**
 * Every body a drawing shows (union of its views' bodies). A part's sheet (one with bodies of its own, 0.28) lists only
 * what it shows: given that sheet, the union of its views alone.
 */
export function drawingBodyIds(app, drawing, sheet = null) {
  const ids = new Set();
  const own = sheet?.bodies?.length ? sheet : null;
  // (0.118.0) a body hidden in every view that could show it is not shown, so not listed (viewBodies leaves it out)
  let hiding = false;
  for (const sh of own ? [own] : drawing.sheets) {
    for (const v of sh.views) {
      if (v.type === 'flat') ids.add(v.flat?.body);
      else if (v.type === 'blank') ids.add(v.blank?.body);
      else if (v.type !== 'detail') {
        for (const id of viewBodies(app, drawing, v, sh)) ids.add(id);
        if (hiddenOf(sh, v).length) hiding = true;
      }
    }
  }
  if (!ids.size && !hiding) for (const id of viewBodies(app, drawing, {}, own)) ids.add(id);
  ids.delete(undefined);
  return ids;
}

/** Shop part name of a duct fitting row: `Radius Elbow 20x12 90°, 24 Gage galvanized`. */
export function ductPartName(r) {
  const def = FITTINGS[r.fit];
  const bits = [`${def?.label || r.fitLabel || r.fit} ${r.size || (def ? sizeText(r.fit, r.v) : '')}`.trim()];
  if (r.v?.angle && /elbow|lateral/i.test(def?.label || '')) bits[0] += ` ${r.v.angle}°`;
  if (r.v?.L && /straight|round duct|transition|square to round|reducer|boot/i.test(def?.label || '')) bits[0] += ` L=${frac(r.v.L)}in`;
  const g = r.o?.gauge ? `${r.o.gauge} Gage ${materialLabel(r.o.material).toLowerCase()}` : '';
  return g ? `${bits[0]}, ${g}` : bits[0];
}

/** Sheet metal part name: `Cover (18 Gage galvanized steel)`. */
function sheetPartName(name, sm) {
  if (!sm) return name;
  const mat = String(sm.material || '').toLowerCase();
  if (sm.gauge) return `${name} (${sm.gauge} Gage ${mat})`.replace(/ \)$/, ')');
  return sm.T ? `${name} (${thicknessText(sm.T)}" ${mat})`.replace(/ \)$/, ')') : name;
}

/**
 * Parts list of a drawing: {rows: [{item, qty, desc, material, name, bodies, pn?}], items: Map(bodyId -> item)} (pn: the
 * bodies' Part Number, 0.118.0: a list with one has a PART NUMBER column).
 * opts.denom: fraction of member lengths (lists carry fine fractions; 16 by default); opts.sheet: the sheet
 * the list is for — a part's sheet lists only its own bodies, any other sheet the whole drawing's.
 */
export async function partsList(app, drawing, { denom = 16, sheet = null } = {}) {
  const scope = drawingBodyIds(app, drawing, sheet);
  const inScope = (id) => scope.has(id) || scope.has(String(id).split('~')[0]);
  const rows = [];
  const taken = new Set();
  // steel frames (cut list grouping)
  try {
    const r = await app.kernel.call('cutList', { index: app.doc.marker - 1 });
    const cl = groupCutList((r.rows || []).filter((x) => inScope(x.bodyId)), { denom });
    for (const it of cl.items) {
      const desc = it.kind === 'member' ? `${String(it.label).toUpperCase()} L=${frac(it.length, denom)}"` : String(it.label).toUpperCase();
      rows.push({ qty: it.qty, desc, material: familyMaterial(it.family).toUpperCase(), name: desc, bodies: it.bodyIds });
      it.bodyIds.forEach((id) => taken.add(id));
    }
  } catch { /* no frames */ }
  // duct fittings: identical takeoff items group
  const ducts = new Map();
  for (const r of ductFittings(app)) {
    if (!inScope(r.bodyId) || !r.item) continue;
    const key = JSON.stringify({ ...r.item, name: '', qty: 0 });
    let g = ducts.get(key);
    if (!g) { g = { qty: 0, name: ductPartName(r), material: materialLabel(r.o?.material).toUpperCase(), bodies: [] }; ducts.set(key, g); }
    g.qty += r.o?.qty || 1;
    g.bodies.push(r.bodyId);
    taken.add(r.bodyId);
  }
  for (const g of ducts.values()) rows.push({ qty: g.qty, desc: g.name, material: g.material, name: g.name, bodies: g.bodies });
  // library hardware: identical parts together (listed last, like purchased parts)
  const hw = new Map();
  for (const b of app.vp.bodies.values()) {
    const p = b.meta?.part;
    if (!p || !inScope(b.id) || taken.has(b.id)) continue;
    let g = hw.get(p.desc);
    if (!g) { g = { qty: 0, name: p.desc, material: p.family === 'mcmaster' ? p.matDwg || '' : PART_MATERIALS[p.material]?.dwg || 'STEEL', bodies: [], family: p.family }; hw.set(p.desc, g); }
    g.qty += 1;
    g.bodies.push(b.id);
    taken.add(b.id);
  }
  // sheet metal and other bodies: one row for identical ones (0.118.0: by their Part Number when they have one, else the
  // same name but for its " (n)" and the same shape, src/parts/groupBodies.js), each with its material
  const others = [];
  for (const b of app.vp.bodies.values()) {
    if (!inScope(b.id) || taken.has(b.id)) continue;
    if (b.kind === 'duct' || b.member || b.kind === 'frame') continue;
    const st = app.doc.bodyState(b.id);
    const sm = b.meta?.sheet || null;
    // a physical material (MODIFY > Physical Material) is what the MATERIAL column says
    const mat = materialById(app.doc.materialOf(b.id));
    others.push({ id: b.id, name: st.name || b.name || b.id, pn: app.doc.partNumberOf?.(b.id) || '', group: `${sm ? `S|${sm.material}|${sm.gauge || sm.T}` : 'B'}|${mat?.id || ''}`, sm, mat });
  }
  const keys = await bodyShapeKeys(app, needsKeys(others));
  const rest = groupBodies(others, keys).map((r) => {
    const { sm, mat } = others.find((x) => x.id === r.ids[0]);
    const label = sm ? sheetPartName(r.name, sm) : r.name;
    return { qty: r.ids.length, name: label, pn: r.pn, material: mat ? mat.dwg : sm ? String(sm.material || 'STEEL').toUpperCase() : 'STEEL', bodies: r.ids, sheet: !!sm };
  }).sort((a, b) => (a.sheet === b.sheet ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.sheet ? -1 : 1));
  for (const g of rest) rows.push({ qty: g.qty, desc: g.name, material: g.material, name: g.name, bodies: g.bodies, ...(g.pn ? { pn: g.pn } : {}) });
  const hardware = [...hw.values()].sort((a, b) => hardwareRank(a.family) - hardwareRank(b.family) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const g of hardware) rows.push({ qty: g.qty, desc: g.name, material: g.material, name: g.name, bodies: g.bodies, hardware: true });
  const items = new Map();
  rows.forEach((r, i) => {
    r.item = i + 1;
    for (const id of r.bodies) items.set(id, r.item);
  });
  return { rows, items };
}

/** Parts lists per sheet, worked out once each: a part's sheet its own, every other sheet the drawing's (shared). */
export function sheetPartsLists(app, dw) {
  let whole = null;
  return async (sheet) => {
    if (sheet?.bodies?.length) return partsList(app, dw, { denom: dw.style?.partsDenom || 16, sheet });
    whole ||= partsList(app, dw, { denom: dw.style?.partsDenom || 16 });
    return whole;
  };
}

/** Which parts list style fits a drawing: structural when it shows steel frame members, else sheet metal. */
export function partsStyleFor(app, drawing, sheet = null) {
  const scope = drawingBodyIds(app, drawing, sheet);
  for (const b of app.vp.bodies.values()) if (scope.has(b.id) && (b.kind === 'frame' || b.member)) return 'structural';
  return 'sheetmetal';
}
