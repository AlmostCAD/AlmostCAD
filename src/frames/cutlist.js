// Cut list data for steel frames (no DOM): group kernel rows into items like a weldment cut list, plan stock
// (sticks per section, first-fit decreasing with saw kerf), and render CSV / a printable HTML sheet.
import { formatLength } from '../core/units.js';
import STANDARDS from './standards.json' with { type: 'json' };

export { STANDARDS as FRAME_STANDARDS };

/** Browser / cut list icon for a section family (or a plate record). */
export function familyIcon(family, plateKind = null) {
  if (plateKind) return plateKind === 'gusset' ? 'fr-gusset' : 'fr-plate';
  return {
    W: 'fr-wide-flange', M: 'fr-wide-flange', S: 'fr-wide-flange', HP: 'fr-wide-flange', WT: 'fr-wide-flange', MT: 'fr-wide-flange', ST: 'fr-wide-flange',
    C: 'fr-channel', MC: 'fr-channel', L: 'fr-angle', HSSR: 'fr-hss', HSSC: 'fr-pipe', PIPE: 'fr-pipe', FB: 'fr-flatbar', SB: 'fr-flatbar', RB: 'fr-pipe', PL: 'fr-plate',
    TSLOT: 'fr-tslot', STRUT: 'fr-strut',
  }[String(family || '').toUpperCase()] || 'fr-angle';
}

const FAMILY_ORDER = ['W', 'M', 'S', 'HP', 'C', 'MC', 'WT', 'MT', 'ST', 'L', 'HSSR', 'HSSC', 'PIPE', 'FB', 'SB', 'RB', 'PL', 'STRUT', 'TSLOT'];
const famRank = (f) => { const i = FAMILY_ORDER.indexOf(String(f || '').toUpperCase()); return i < 0 ? FAMILY_ORDER.length : i; };
const r16 = (v, denom = 16) => Math.round(v * denom) / denom;
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * Group cut list rows into items. Members group by section + length (to 1/denom") + end angles (either order);
 * plates by description + weight. Item numbers follow section order (structural shapes, then bar, then plate).
 * Returns { items: [{item, kind, qty, label, family, length, width, t, angle0, angle1, wEach, wTotal, bodyIds, names}],
 *           totals: {pieces, members, plates, weight, memberLength} }.
 */
export function groupCutList(rows, { denom = STANDARDS.lengthDenom || 16 } = {}) {
  const groups = new Map();
  for (const r of rows || []) {
    let key, a0 = 0, a1 = 0;
    if (r.kind === 'member') {
      [a0, a1] = [r1(r.angle0 || 0), r1(r.angle1 || 0)].sort((x, y) => y - x);
      key = `M|${r.label}|${r16(r.length, denom)}|${a0}|${a1}`;
    } else key = `P|${r.label}|${Math.round((r.weight || 0) * 100)}`;
    let g = groups.get(key);
    if (!g) {
      g = { kind: r.kind, label: r.label, family: r.family, length: r.kind === 'member' ? r16(r.length, denom) : r.length, width: r.width, t: r.t, angle0: a0, angle1: a1, wTotal: 0, qty: 0, bodyIds: [], names: [], lengths: [] };
      groups.set(key, g);
    }
    g.qty++;
    g.wTotal += r.weight || 0;
    g.bodyIds.push(r.bodyId);
    g.names.push(r.name || r.bodyId);
    g.lengths.push(r.length);
  }
  const items = [...groups.values()].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'member' ? -1 : 1;
    const fr = famRank(a.family) - famRank(b.family);
    if (fr) return fr;
    if (a.label !== b.label) return a.label.localeCompare(b.label, undefined, { numeric: true });
    return b.length - a.length || b.angle0 - a.angle0 || b.angle1 - a.angle1;
  });
  let pieces = 0, weight = 0, memberLength = 0, members = 0, plates = 0;
  items.forEach((it, i) => {
    it.item = i + 1;
    it.wEach = it.wTotal / it.qty;
    pieces += it.qty;
    weight += it.wTotal;
    if (it.kind === 'member') { members += it.qty; memberLength += it.length * it.qty; } else plates += it.qty;
  });
  return { items, totals: { pieces, members, plates, weight, memberLength } };
}

/**
 * Lay pieces onto stock sticks, longest first, each into the first stick with room (a saw kerf is spent after every
 * piece). Pieces longer than the stick are reported in `long`.
 * Returns { sticks: [{cuts: [len], used, drop}], long: [len] }.
 */
export function nestStock(lengths, stick, kerf = 0) {
  const sticks = [], long = [];
  for (const L of [...lengths].sort((a, b) => b - a)) {
    if (L > stick + 1e-9) { long.push(L); continue; }
    let s = sticks.find((x) => x.used + L <= stick + 1e-9);
    if (!s) { s = { cuts: [], used: 0 }; sticks.push(s); }
    s.cuts.push(L);
    s.used += L + kerf;
  }
  for (const s of sticks) s.drop = Math.max(0, stick - s.used);
  return { sticks, long };
}

/** Stock to order per section: pieces, total length, sticks and drop (members only). */
export function stockPlan(items, { stick = STANDARDS.stock.stickLength, kerf = STANDARDS.stock.kerf } = {}) {
  const bySec = new Map();
  for (const it of items) {
    if (it.kind !== 'member') continue;
    let s = bySec.get(it.label);
    if (!s) { s = { label: it.label, family: it.family, lengths: [], weight: 0 }; bySec.set(it.label, s); }
    for (let k = 0; k < it.qty; k++) s.lengths.push(it.length);
    s.weight += it.wTotal;
  }
  return [...bySec.values()].map((s) => {
    const n = nestStock(s.lengths, stick, kerf);
    const total = s.lengths.reduce((a, b) => a + b, 0);
    return { label: s.label, family: s.family, pieces: s.lengths.length, total, sticks: n.sticks.length, drop: n.sticks.reduce((a, x) => a + x.drop, 0), long: n.long, layout: n.sticks, weight: s.weight };
  }).sort((a, b) => famRank(a.family) - famRank(b.family) || a.label.localeCompare(b.label, undefined, { numeric: true }));
}

const csvCell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const frac = (v, denom) => formatLength(v, { format: 'fractional', denom });
const feetIn = (v, denom) => formatLength(v, { format: 'architectural', denom });
const angText = (a) => (a ? `${r1(a)}°` : 'Square');

/** CSV text: the cut list table, then the stock plan. Lengths in decimal inches and shop fractions. */
export function cutListCSV(data, { docName = '', stick, kerf, denom = 16 } = {}) {
  const lines = [];
  lines.push(['Cut list', docName].map(csvCell).join(','));
  lines.push(['Item', 'Qty', 'Description', 'Length (in)', 'Length', 'End 1', 'End 2', 'Weight ea (lb)', 'Total weight (lb)', 'Bodies'].map(csvCell).join(','));
  for (const it of data.items) {
    lines.push([it.item, it.qty, it.label, it.length.toFixed(4), it.kind === 'member' ? frac(it.length, denom) : `${frac(it.width, denom)} x ${frac(it.length, denom)}`,
      it.kind === 'member' ? angText(it.angle0) : '', it.kind === 'member' ? angText(it.angle1) : '', it.wEach.toFixed(2), it.wTotal.toFixed(2), it.names.join(' ')].map(csvCell).join(','));
  }
  lines.push(['', data.totals.pieces, 'Total', '', '', '', '', '', data.totals.weight.toFixed(2), ''].map(csvCell).join(','));
  const plan = stockPlan(data.items, { stick, kerf });
  if (plan.length) {
    lines.push('');
    lines.push(['Stock', `${feetIn(stick, denom)} sticks`, `kerf ${frac(kerf, 64)}`].map(csvCell).join(','));
    lines.push(['Section', 'Pieces', 'Total length (in)', 'Total length', 'Sticks', 'Drop (in)', 'Weight (lb)', 'Longer than stock'].map(csvCell).join(','));
    for (const s of plan) lines.push([s.label, s.pieces, s.total.toFixed(4), feetIn(s.total, denom), s.sticks, s.drop.toFixed(3), s.weight.toFixed(2), s.long.map((L) => frac(L, denom)).join(' ')].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Printable HTML sheet (Letter landscape): header, cut list table, stock plan, notes. */
export function cutListHTML(data, { docName = 'Untitled', stick, kerf, denom = 16, date = new Date() } = {}) {
  const plan = stockPlan(data.items, { stick, kerf });
  const rows = data.items.map((it) => `<tr>
    <td class="n">${it.item}</td><td class="n">${it.qty}</td><td>${esc(it.label)}</td>
    <td class="n">${it.kind === 'member' ? esc(frac(it.length, denom)) : `${esc(frac(it.width, denom))} × ${esc(frac(it.length, denom))}`}</td>
    <td class="n">${it.kind === 'member' ? angText(it.angle0) : ''}</td><td class="n">${it.kind === 'member' ? angText(it.angle1) : ''}</td>
    <td class="n">${it.wEach.toFixed(1)}</td><td class="n">${it.wTotal.toFixed(1)}</td></tr>`).join('');
  const stockRows = plan.map((s) => `<tr><td>${esc(s.label)}</td><td class="n">${s.pieces}</td><td class="n">${esc(feetIn(s.total, denom))}</td>
    <td class="n">${s.sticks}${s.long.length ? ` <b>+ ${s.long.length} over length</b>` : ''}</td><td class="n">${esc(feetIn(s.drop, denom))}</td><td class="n">${s.weight.toFixed(1)}</td></tr>`).join('');
  const d = date instanceof Date ? date : new Date(date);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docName)} – Cut List</title><style>
  *{box-sizing:border-box} body{font:11px/1.35 "Segoe UI",Arial,sans-serif;color:#111;margin:0;padding:.35in}
  .hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:10px}
  .hd h1{font-size:18px;margin:0;letter-spacing:.06em} .hd .meta{text-align:right;color:#333}
  table{border-collapse:collapse;width:100%;margin-bottom:14px} th,td{border:1px solid #777;padding:3px 6px;text-align:left}
  th{background:#e8e8e8;font-weight:600} td.n,th.n{text-align:right;white-space:nowrap} tfoot td{font-weight:600;background:#f4f4f4}
  .cl th:nth-child(1),.cl th:nth-child(2){width:46px} .cl th:nth-child(3){width:34%}
  h2{font-size:12px;margin:12px 0 4px;letter-spacing:.05em} .notes{color:#444;font-size:10px}
  </style></head><body>
  <div class="hd"><div><h1>CUT LIST</h1><div>${esc(docName)}</div></div>
  <div class="meta">${esc(d.toLocaleDateString())}<br>${data.totals.members} members · ${data.totals.plates} plates · ${data.totals.weight.toFixed(1)} lb</div></div>
  <table class="cl"><thead><tr><th class="n">Item</th><th class="n">Qty</th><th>Description</th><th class="n">Length</th><th class="n">End 1</th><th class="n">End 2</th><th class="n">Wt ea (lb)</th><th class="n">Total (lb)</th></tr></thead>
  <tbody>${rows}</tbody><tfoot><tr><td></td><td class="n">${data.totals.pieces}</td><td colspan="5">Total</td><td class="n">${data.totals.weight.toFixed(1)}</td></tr></tfoot></table>
  ${plan.length ? `<h2>STOCK — ${esc(feetIn(stick, denom))} sticks, ${esc(frac(kerf, 64))} kerf</h2>
  <table><thead><tr><th>Section</th><th class="n">Pieces</th><th class="n">Total length</th><th class="n">Sticks</th><th class="n">Drop</th><th class="n">Weight (lb)</th></tr></thead><tbody>${stockRows}</tbody></table>` : ''}
  <div class="notes">Lengths are long-point, to the nearest 1/${denom}". End angles are measured from a square cut (0° = square). Weights from AISC section tables; plates at 0.2836 lb/in³.</div>
  </body></html>`;
}
