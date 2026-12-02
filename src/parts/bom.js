// Bill of materials of the whole design: steel framing (cut list items), duct fittings, sheet metal parts (gauge and
// flat size), library hardware and McMaster-Carr parts (identical parts counted together), bought equipment (0.97.0:
// rack cabinets and raised floor panels, by their makers' printed weights) and any other bodies. Weights
// come from the cut list (AISC section weights), the parts tables' materials, or the body volume and its metal (a
// McMaster-Carr part's from the material its description names, else none).
//
//   billOfMaterials(app) -> {sections: [{key, label, rows: [{item, qty, desc, detail, material, wEach, wTotal, bodyIds,
//                            icon}]}], totals: {items, pieces, weight}}
//   bomCSV(data, {docName}) / bomHTML(data, {docName, date})
import { formatLength } from '../core/units.js';
import { groupCutList, familyIcon, FRAME_STANDARDS } from '../frames/cutlist.js';
import { familyMaterial } from '../frames/library.js';
import { FITTINGS, materialLabel, densityOf } from '../duct/catalog.js';
import { ductFittings } from '../duct/jductcam.js';
import { ductPartName } from '../drawings/partslist.js';
import { PART_MATERIALS, partFamily, hardwareRank, partWeight, partMaker, partSection } from './catalog.js';
import { materialById } from './materials.js';
import { groupBodies, needsKeys, bodyShapeKeys } from './groupBodies.js';
import { thicknessText } from '../drawings/dimtext.js';

const DENOM = FRAME_STANDARDS.lengthDenom || 16;
const frac = (v, denom = DENOM) => formatLength(v, { format: 'fractional', denom, unit: false });

/** Density of a sheet metal material by its name (lb/in³). */
export function sheetDensity(material) {
  const m = String(material || '').toLowerCase();
  if (/alum/.test(m)) return 0.0975;
  if (/stainless/.test(m)) return 0.289;
  return 0.2836;
}

export const BOM_SECTIONS = [
  { key: 'framing', label: 'FRAMING' },
  { key: 'duct', label: 'DUCT' },
  { key: 'sheet', label: 'SHEET METAL' },
  { key: 'hardware', label: 'HARDWARE' },
  { key: 'strut', label: 'STRUT FITTINGS' },
  { key: 'hangers', label: 'HANGERS AND SUPPORTS' },
  { key: 'equipment', label: 'EQUIPMENT' },
  { key: 'other', label: 'OTHER BODIES' },
];
// --- 0.113.0 c114c --- inserted configured designs: a row per design and configuration (its part number), before OTHER
BOM_SECTIONS.splice(BOM_SECTIONS.findIndex((s) => s.key === 'other'), 0, { key: 'configured', label: 'CONFIGURED PARTS' });
// --- end 0.113.0 c114c ---

/** Bodies grouped by their physical material ('' = none): [[materialId, bodyIds]], the bodies without one first. */
function byMaterial(app, ids) {
  const out = new Map([['', []]]);
  for (const id of ids) {
    const m = app.doc.materialOf(id) || '';
    if (!out.has(m)) out.set(m, []);
    out.get(m).push(id);
  }
  if (!out.get('').length) out.delete('');
  return [...out];
}

export async function billOfMaterials(app) {
  const bodies = app.bodyList || [];
  const index = app.doc.marker - 1;
  const taken = new Set();
  const out = Object.fromEntries(BOM_SECTIONS.map((s) => [s.key, []]));
  out.configured = app.configuredBomRows?.(taken) || []; // 0.113.0 c114c: inserted designs, a row per configuration
  const volume = async (id) => {
    try { return (await app.kernel.call('massProps', { index, bodyId: id })).volume || 0; } catch { return 0; }
  };

  // framing: the cut list's items (members by section + length + end cuts, plates by size)
  if (bodies.some((b) => b.kind === 'frame')) {
    let rows = app.cutList;
    if (!rows || !rows.length) rows = (await app.refreshCutList?.()) || [];
    const cl = groupCutList(rows, { denom: DENOM });
    for (const it of cl.items) {
      const len = it.kind === 'member' ? `L = ${frac(it.length)}"` : `${frac(it.width)}" × ${frac(it.length)}"`;
      const icon = it.kind === 'member' ? familyIcon(it.family) : familyIcon(null, /gusset/i.test(it.label) ? 'gusset' : 'plate');
      // members given a physical material (an aluminum tube of the same size) are a line of their own, weighed in it
      for (const [mid, ids] of byMaterial(app, it.bodyIds)) {
        const m = materialById(mid);
        const qty = it.bodyIds.length ? (it.qty * ids.length) / it.bodyIds.length : it.qty;
        const wEach = m ? (await volume(ids[0])) * m.density : it.wEach;
        out.framing.push({ qty, desc: it.label, detail: len, material: m ? m.name : familyMaterial(it.family), wEach, wTotal: wEach === null || wEach === undefined ? it.wTotal : wEach * qty, bodyIds: ids, icon });
      }
      it.bodyIds.forEach((id) => taken.add(id));
    }
  }

  // duct fittings: identical takeoff items together
  const ducts = new Map();
  for (const r of ductFittings(app)) {
    if (!r.item || taken.has(r.bodyId)) continue; // (0.113.0 c114c: a fitting of an inserted design is in its row)
    // a physical material on a fitting (stainless) is what it is made of and weighs
    const pm = materialById(app.doc.materialOf(r.bodyId));
    const key = JSON.stringify({ ...r.item, name: '', qty: 0, pm: pm?.id || '' });
    let g = ducts.get(key);
    if (!g) {
      g = { qty: 0, desc: ductPartName(r), detail: r.size || '', material: pm ? pm.name : materialLabel(r.o?.material), bodyIds: [], density: pm ? pm.density : densityOf(r.o?.material), icon: FITTINGS[r.fit]?.icon || r.icon || 'duct-straight' };
      ducts.set(key, g);
    }
    g.qty += r.o?.qty || 1;
    g.bodyIds.push(r.bodyId);
    taken.add(r.bodyId);
  }
  for (const g of ducts.values()) {
    const v = await volume(g.bodyIds[0]);
    const wEach = v * g.density;
    out.duct.push({ ...g, wEach, wTotal: wEach * g.qty });
  }

  // hardware: library parts, identical descriptions together
  const hw = new Map();
  for (const b of bodies) {
    const p = b.meta?.part;
    if (!p || taken.has(b.id)) continue;
    // a physical material set on a part (a stainless screw) is what it is made of and weighs
    const pm = materialById(app.doc.materialOf(b.id));
    const hkey = `${p.desc}|${pm?.id || ''}`;
    let g = hw.get(hkey);
    if (!g && p.family === 'mcmaster') {
      // a McMaster-Carr part: its number as the detail; a weight only when the description names the material
      g = { qty: 0, desc: p.descText || p.name, detail: p.pn ? `McMaster-Carr ${p.pn}` : 'McMaster-Carr', pn: p.pn || '', material: pm ? pm.name : p.matLabel || '', wEach: pm ? p.volume * pm.density : p.density ? p.volume * p.density : null, bodyIds: [], icon: 'pt-mcm', family: p.family };
      hw.set(hkey, g);
    }
    if (!g) {
      const fam = partFamily(p.family);
      // a strut fitting, a channel nut or a hanger part: its maker (the part number is in its name)
      g = { qty: 0, desc: p.name, detail: partMaker(p) || fam?.standard || '', material: pm ? pm.name : PART_MATERIALS[p.material]?.label || '', wEach: pm ? p.volume * pm.density : partWeight(p, p.volume), bodyIds: [], icon: fam?.icon || 'pt-bolt', family: p.family };
      hw.set(hkey, g);
    }
    g.qty += 1;
    g.bodyIds.push(b.id);
    taken.add(b.id);
  }
  for (const g of [...hw.values()].sort((a, b) => hardwareRank(a.family) - hardwareRank(b.family) || a.desc.localeCompare(b.desc, undefined, { numeric: true }))) {
    out[partSection(g.family)].push({ ...g, wTotal: g.wEach === null ? null : g.wEach * g.qty });
  }

  // sheet metal parts and other bodies: one row for identical ones (0.118.0: by their Part Number when they have one,
  // else the same name but for its " (n)" and the same shape, src/parts/groupBodies.js), each with its material
  const items = [];
  for (const b of bodies) {
    if (taken.has(b.id) || b.kind === 'duct' || b.kind === 'frame' || b.member) continue;
    const st = app.doc.bodyState(b.id);
    const sm = b.meta?.sheet || null;
    // a physical material (MODIFY > Physical Material) names what it is made of and weighs it
    const mat = materialById(app.doc.materialOf(b.id));
    items.push({ id: b.id, name: st.name || b.nameHint || b.id, pn: app.doc.partNumberOf?.(b.id) || '', group: `${sm ? 'S' : 'B'}|${sm ? `${sm.material}|${sm.gauge || sm.T}` : ''}|${mat?.id || ''}`, sm, mat });
  }
  const keys = await bodyShapeKeys(app, needsKeys(items));
  const groups = groupBodies(items, keys).map((r) => { const first = items.find((x) => x.id === r.ids[0]); return { qty: r.ids.length, name: r.name, pn: r.pn, sm: first.sm, mat: first.mat, bodyIds: r.ids }; });
  for (const g of groups) {
    const v = await volume(g.bodyIds[0]);
    if (g.sm) {
      let size = '';
      try {
        const fp = await app.kernel.call('flatPattern', { index, bodyId: g.bodyIds[0], mesh: false });
        if (fp?.size) size = `flat ${frac(fp.size.w)}" × ${frac(fp.size.h)}"`;
      } catch { /* not unfoldable */ }
      const t = g.sm.gauge ? `${g.sm.gauge} ga` : g.sm.T ? `${thicknessText(g.sm.T)}"` : '';
      const wEach = v * (g.mat ? g.mat.density : sheetDensity(g.sm.material));
      out.sheet.push({ qty: g.qty, desc: g.name, detail: [g.pn && `P/N ${g.pn}`, t, size].filter(Boolean).join(' · '), pn: g.pn, material: g.mat ? g.mat.name : g.sm.material || 'Steel', wEach, wTotal: wEach * g.qty, bodyIds: g.bodyIds, icon: 'sm-flange' });
    } else {
      const wEach = g.mat ? v * g.mat.density : null;
      out.other.push({ qty: g.qty, desc: g.name, detail: [g.pn && `P/N ${g.pn}`, `${v.toFixed(2)} in³`].filter(Boolean).join(' · '), pn: g.pn, material: g.mat ? g.mat.name : '', wEach, wTotal: wEach === null ? null : wEach * g.qty, bodyIds: g.bodyIds, icon: 'body' });
    }
  }
  out.sheet.sort((a, b) => a.desc.localeCompare(b.desc, undefined, { numeric: true }));
  out.other.sort((a, b) => a.desc.localeCompare(b.desc, undefined, { numeric: true }));

  let item = 0, pieces = 0, weight = 0;
  const sections = BOM_SECTIONS.map((s) => ({ ...s, rows: out[s.key] })).filter((s) => s.rows.length);
  for (const s of sections) {
    for (const r of s.rows) {
      r.item = ++item;
      pieces += r.qty;
      weight += r.wTotal || 0;
    }
  }
  return { sections, totals: { items: item, pieces, weight } };
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** A weight in pounds for the window and the print: small hardware keeps three places (a washer is 0.004 lb). */
export const fmtWeight = (v) => (v === null || v === undefined ? '' : v === 0 ? '0' : v < 0.0005 ? '<0.001' : v.toFixed(v < 0.1 ? 3 : v < 10 ? 2 : 1));
const w3 = (v) => (v === null || v === undefined ? '' : v.toFixed(3));

/** CSV (Excel friendly; the caller adds a UTF-8 BOM). */
export function bomCSV(data, { docName = '' } = {}) {
  const lines = [['Bill of materials', docName].map(csvCell).join(',')];
  // (0.118.0) Part number: a body's own (body Properties), a McMaster-Carr part's number
  lines.push(['Section', 'Item', 'Qty', 'Description', 'Detail', 'Material', 'Weight ea (lb)', 'Total weight (lb)', 'Part number'].map(csvCell).join(','));
  for (const s of data.sections) {
    for (const r of s.rows) lines.push([s.label, r.item, r.qty, r.desc, r.detail, r.material, w3(r.wEach), w3(r.wTotal), r.pn || ''].map(csvCell).join(','));
  }
  lines.push(['', '', data.totals.pieces, 'Total', '', '', '', w3(data.totals.weight), ''].map(csvCell).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Printable HTML sheet (Letter landscape), styled like the cut list print. */
export function bomHTML(data, { docName = 'Untitled', date = new Date() } = {}) {
  const body = data.sections.map((s) => `<tr class="grp"><td colspan="7">${esc(s.label)}</td></tr>${s.rows.map((r) => `<tr>
    <td class="n">${r.item}</td><td class="n">${r.qty}</td><td>${esc(r.desc)}</td><td>${esc(r.detail)}</td><td>${esc(r.material)}</td>
    <td class="n">${fmtWeight(r.wEach)}</td><td class="n">${fmtWeight(r.wTotal)}</td></tr>`).join('')}`).join('');
  const d = date instanceof Date ? date : new Date(date);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docName)} – Bill of Materials</title><style>
  *{box-sizing:border-box} body{font:11px/1.35 "Segoe UI",Arial,sans-serif;color:#111;margin:0;padding:.35in}
  .hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:10px}
  .hd h1{font-size:18px;margin:0;letter-spacing:.06em} .hd .meta{text-align:right;color:#333}
  table{border-collapse:collapse;width:100%} th,td{border:1px solid #777;padding:3px 6px;text-align:left}
  th{background:#e8e8e8;font-weight:600} td.n,th.n{text-align:right;white-space:nowrap} tfoot td{font-weight:600;background:#f4f4f4}
  tr.grp td{font-weight:700;background:#f0f0f0;letter-spacing:.05em}
  </style></head><body>
  <div class="hd"><div><h1>BILL OF MATERIALS</h1><div>${esc(docName)}</div></div>
  <div class="meta">${esc(d.toLocaleDateString())}<br>${data.totals.items} items · ${data.totals.pieces} pieces · ${fmtWeight(data.totals.weight)} lb</div></div>
  <table><thead><tr><th class="n">Item</th><th class="n">Qty</th><th>Description</th><th>Detail</th><th>Material</th><th class="n">Wt ea (lb)</th><th class="n">Total (lb)</th></tr></thead>
  <tbody>${body}</tbody><tfoot><tr><td></td><td class="n">${data.totals.pieces}</td><td colspan="4">Total</td><td class="n">${fmtWeight(data.totals.weight)}</td></tr></tfoot></table>
  </body></html>`;
}
