// CUT workspace (0.116.0): what a nest gives the shop, pure (no DOM): each sheet's cutting program, its nest DXF, the
// sheet report (a page per sheet: its picture, the parts and counts, utilization, material, the program's name; the
// drawing export's print job shape) and the part labels (a label sheet PDF: no label printer format is set up).
//
//   placedParts(nest, k, geomOf)          -> [{ id, name, n, outer, holes }] on sheet k (sheet inches)
//   sheetProgram(nest, k, geomOf, machine, nameOf) -> { text, feed, from, separationX }
//   programName(docName, nest, k)         -> "<design> <material> S1.cnc" (a file name)
//   sheetDXF(nest, k, geomOf, nameOf)     -> DXF text (inches): SHEET outline, CUT outlines with their arcs, TEXT names
//   reportJob(...) / labelsJob(...)       -> host.printPdf options
import { placePart, loopPoly, asLoop, isCircle, partBox, bulgeArc } from './geom.js';
import { writeNestProgram } from '../shop/post.js';
import { writeDXF, toCRLF } from '../io/dxf.js';
import { feedFor, stockWords, MACHINES } from './doc.js';

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dec = (v) => `${Math.round(v * 1000) / 1000}"`;

/** The parts placed on sheet k of a nest, their outlines in the sheet's inches. */
export function placedParts(nest, k, geomOf, nameOf = (id) => id) {
  const sh = nest.sheets[k];
  if (!sh) return [];
  const out = [];
  for (const q of sh.placed) {
    const g = geomOf(q.id);
    if (!g) continue;
    const p = placePart(g, q);
    out.push({ id: q.id, name: nameOf(q.id), n: q.n, outer: p.outer, holes: p.holes });
  }
  return out;
}

/** Where the separation cut goes on a coil sheet: a little past the farthest part (else none). */
export function separationOf(nest, k, parts, machine) {
  const sh = nest.sheets[k];
  if (sh?.stock?.kind !== 'coil') return null;
  const reach = parts.reduce((t, p) => Math.max(t, partBox(p).x1), 0);
  return Math.min(sh.stock.w, reach + (machine.sepOffset ?? 0.125));
}

/** A sheet's program in the machine's dialect (refused for a machine whose post is not chosen). */
export function sheetProgram(nest, k, geomOf, machine) {
  if (!machine.post) throw new Error(`The ${machine.label} has no post chosen yet: set it up before it writes programs (its nests can be checked meanwhile)`);
  const parts = placedParts(nest, k, geomOf);
  const sh = nest.sheets[k];
  const f = feedFor(machine, nest.material, nest.T);
  const separationX = separationOf(nest, k, parts, machine);
  const leads = !!machine.leads;
  const text = writeNestProgram(parts, {
    feed: f.feed, park: machine.park, sheetH: sh.stock.h, sheetW: sh.stock.w, separationX,
    leadIn: leads ? Number(machine.leadIn) || 0 : 0, leadOut: leads ? Number(machine.leadOut) || 0 : 0,
  });
  return { text, feed: f.feed, from: f.from, separationX };
}

/** A safe file name: no characters Windows refuses, no device names. */
export function safeName(s) {
  let t = String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(t)) t = `_${t}`;
  return t || 'Nest';
}
/** "<design> Galvanized steel 24 ga S1", "<design> Carbon steel plate 0.25 in S1" (no extension; no fraction slash in a file name). */
export function sheetTitle(docName, nest, k) {
  const words = nest.gauge ? stockWords(nest.material, nest.T, nest.gauge) : `${stockWords(nest.material, null, null)} ${Number(nest.T.toFixed(4))} in`;
  return safeName(`${docName} ${words} S${k + 1}`);
}
export const programName = (docName, nest, k) => `${sheetTitle(docName, nest, k)}.cnc`;

/** A loop as DXF entities (a circle, or a closed polyline with its arcs as bulges). */
function loopEnts(lp, layer) {
  const L = asLoop(lp);
  if (L.circle) return [{ type: 'CIRCLE', layer, c: [L.circle[0], L.circle[1]], r: L.circle[2] }];
  return [{ type: 'POLYLINE', layer, pts: L.pts, bulges: L.b, closed: true }];
}

/** The nest of sheet k as a DXF (inches): the sheet's outline, every cut, each part's name. */
export function sheetDXF(nest, k, geomOf, nameOf = (id) => id) {
  const sh = nest.sheets[k];
  const parts = placedParts(nest, k, geomOf, nameOf);
  const s = sh.stock;
  const len = s.kind === 'coil' ? sh.length : s.w;
  const outline = s.outline?.length >= 3 ? s.outline : [[0, 0], [len, 0], [len, s.h], [0, s.h]];
  const ents = [{ type: 'POLYLINE', layer: 'SHEET', pts: outline, closed: true }];
  for (const p of parts) {
    ents.push(...loopEnts(p.outer, 'CUT'));
    for (const hl of p.holes || []) ents.push(...loopEnts(hl, 'CUT'));
    const b = partBox(p);
    ents.push({ type: 'TEXT', layer: 'TEXT', p: [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], text: p.name, h: Math.max(0.25, Math.min(1, (b.y1 - b.y0) / 8)), align: 'center' });
  }
  return toCRLF(writeDXF({ units: 'in', layers: [{ name: 'SHEET', color: 8 }, { name: 'CUT', color: 7 }, { name: 'TEXT', color: 3 }], entities: ents }));
}

// ------------------------------------------------------------------ pictures (SVG, sheet inches, y up)
/** The SVG path of a loop, y turned down (SVG's y runs down the page): arcs as SVG arcs, their sense turned with it. */
export function loopPath(lp) {
  const L = asLoop(lp);
  if (L.circle) {
    const [cx, cy, r] = L.circle;
    return `M${cx + r} ${-cy}A${r} ${r} 0 1 0 ${cx - r} ${-cy}A${r} ${r} 0 1 0 ${cx + r} ${-cy}Z`;
  }
  let d = '';
  for (let i = 0; i < L.pts.length; i++) {
    const p = L.pts[i], q = L.pts[(i + 1) % L.pts.length];
    if (!i) d += `M${p[0]} ${-p[1]}`;
    const a = bulgeArc(p, q, L.b[i]);
    if (!a) d += `L${q[0]} ${-q[1]}`;
    else d += `A${a.r} ${a.r} 0 ${Math.abs(a.sweep) > Math.PI ? 1 : 0} ${a.sweep > 0 ? 0 : 1} ${q[0]} ${-q[1]}`;
  }
  return `${d}Z`;
}
/** An SVG picture of a nested sheet fitted in w x h (CSS px or in), parts shaded, their numbers on them. */
export function sheetSVG(nest, k, geomOf, { w = 9.5, h = 4.6, unit = 'in', numbers = null, colors = {} } = {}) {
  const sh = nest.sheets[k];
  const s = sh.stock, len = s.kind === 'coil' ? sh.length : s.w;
  const outline = s.outline?.length >= 3 ? s.outline : [[0, 0], [len, 0], [len, s.h], [0, s.h]];
  const parts = placedParts(nest, k, geomOf);
  const pad = Math.max(len, s.h) * 0.01;
  const vb = `${-pad} ${-s.h - pad} ${len + 2 * pad} ${s.h + 2 * pad}`;
  const ink = colors.ink || '#111', fill = colors.fill || '#cfd8e3', sheet = colors.sheet || '#f4f4f4';
  const sw = Math.max(len, s.h) / 900;
  const body = parts.map((p, i) => {
    const b = partBox(p), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const fs = Math.max(0.6, Math.min(2.5, Math.min(b.x1 - b.x0, b.y1 - b.y0) / 3));
    const label = numbers ? numbers(p, i) : '';
    return `<path d="${[p.outer, ...(p.holes || [])].map(loopPath).join(' ')}" fill="${fill}" fill-rule="evenodd" stroke="${ink}" stroke-width="${sw}"/>${label ? `<text x="${cx}" y="${-cy}" font-size="${fs}" font-family="Segoe UI, Arial, sans-serif" text-anchor="middle" dominant-baseline="central" fill="${ink}">${esc(label)}</text>` : ''}`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}${unit}" height="${h}${unit}" viewBox="${vb}" preserveAspectRatio="xMidYMid meet"><path d="${loopPath({ pts: outline })}" fill="${sheet}" stroke="${ink}" stroke-width="${sw * 1.5}"/>${body}</svg>`;
}

// ------------------------------------------------------------------ the sheet report
/** Counts of each part on a sheet: [{ id, name, count }] (biggest first as listed). */
export function sheetCounts(nest, k, nameOf) {
  const m = new Map();
  for (const q of nest.sheets[k]?.placed || []) m.set(q.id, (m.get(q.id) || 0) + 1);
  return [...m].map(([id, count]) => ({ id, name: nameOf(id), count }));
}

/**
 * The sheet report's print job: a Letter landscape page per sheet - the sheet's picture (each part numbered), its
 * parts and counts, utilization, the material, size and the program's name.
 * nests: [{ nest, sheets: [k] }]; opts: { docName, geomOf, nameOf, machineLabel, fmt, date, stale(nest) }
 */
export function reportJob(items, { docName = 'Untitled', geomOf, nameOf = (id) => id, machineLabel = '', fmt = dec, date = new Date(), staleOf = () => null } = {}) {
  const pages = [], outline = [];
  for (const { nest, sheets } of items) {
    for (const k of sheets) {
      const sh = nest.sheets[k];
      if (!sh) continue;
      const counts = sheetCounts(nest, k, nameOf);
      const num = new Map(counts.map((c, i) => [c.id, i + 1]));
      const s = sh.stock, len = s.kind === 'coil' ? sh.length : s.w;
      const size = s.kind === 'coil' ? `Coil ${fmt(s.h)} wide, ${fmt(len)} long` : `${s.name || `${fmt(s.h)} x ${fmt(s.w)}`}${s.kind === 'remnant' ? ' (remnant)' : ''}`;
      const stale = staleOf(nest);
      const rows = counts.map((c, i) => `<tr><td class="n">${i + 1}</td><td>${esc(c.name)}</td><td class="n">${c.count}</td></tr>`).join('');
      pages.push(`<div class="pg"><div class="hd"><div><h1>SHEET REPORT</h1><div>${esc(docName)} · ${esc(stockWords(nest.material, nest.T, nest.gauge))} · Sheet ${k + 1} of ${nest.sheets.length}</div></div><div class="meta">${esc(new Date(date).toLocaleDateString())}<br>${esc(machineLabel)}</div></div>
        ${stale ? `<div class="stale">Out of date: ${esc(stale)}. Nest again before cutting.</div>` : ''}
        <div class="pic">${sheetSVG(nest, k, geomOf, { w: 10, h: 4.4, numbers: (p) => String(num.get(p.id) || '') })}</div>
        <div class="cols"><table><thead><tr><th>#</th><th>Part</th><th>Count</th></tr></thead><tbody>${rows}</tbody></table>
        <table class="kv"><tbody>
          <tr><th>Material</th><td>${esc(stockWords(nest.material, nest.T, nest.gauge))} (${esc(nest.T.toFixed(4))}")</td></tr>
          <tr><th>Sheet</th><td>${esc(size)}</td></tr>
          <tr><th>Parts</th><td>${sh.placed.length}</td></tr>
          <tr><th>Utilization</th><td>${(sh.util * 100).toFixed(1)}%</td></tr>
          <tr><th>Program</th><td>${esc(programName(docName, nest, k))}</td></tr>
        </tbody></table></div></div>`);
      outline.push(`${stockWords(nest.material, nest.T, nest.gauge)} S${k + 1}`);
    }
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docName)} sheet report</title><style>
  @page{size:11in 8.5in;margin:0} *{box-sizing:border-box} html,body{margin:0;padding:0;background:#fff}
  body{font:11px/1.4 "Segoe UI",Arial,sans-serif;color:#111}
  .pg{width:11in;height:8.5in;padding:.4in;overflow:hidden;page-break-after:always;break-after:page}
  .pg:last-child{page-break-after:auto;break-after:auto}
  .hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:8px}
  .hd h1{font-size:18px;margin:0;letter-spacing:.06em} .hd .meta{text-align:right;color:#333}
  .pic{margin:6px 0 8px;text-align:center} .pic svg{display:inline-block}
  .cols{display:flex;gap:.3in;align-items:flex-start} table{border-collapse:collapse} th,td{border:1px solid #777;padding:3px 6px;text-align:left;vertical-align:top}
  th{background:#e8e8e8;font-weight:600} td.n{text-align:right;white-space:nowrap} .kv th{width:1.1in}
  .stale{color:#8a5a00;font-weight:600}
  </style></head><body>${pages.join('')}</body></html>`;
  return { html, pageSize: { width: 279400, height: 215900 }, landscape: true, preferCSSPageSize: true, margins: { top: 0, right: 0, bottom: 0, left: 0 }, defaultName: `${safeName(docName)} sheet report.pdf`, sheets: pages.length, outline };
}

/**
 * The part labels' print job: a label for every part cut (its name, the design (the job), how many of it, the
 * material and the sheet it is on), on Letter label sheets (machines.json labels).
 */
export function labelsJob(items, { docName = 'Untitled', nameOf = (id) => id, qtyOf = () => null } = {}) {
  const L = MACHINES.labels;
  const per = L.cols * L.rows;
  const labels = [];
  for (const { nest, sheets } of items) {
    for (const k of sheets) {
      for (const c of sheetCounts(nest, k, nameOf)) {
        for (let i = 0; i < c.count; i++) labels.push({ name: c.name, job: docName, qty: qtyOf(c.id), mat: stockWords(nest.material, nest.T, nest.gauge), sheet: `S${k + 1}` });
      }
    }
  }
  const pages = [];
  for (let p = 0; p * per < labels.length; p++) {
    const cells = labels.slice(p * per, (p + 1) * per).map((l, i) => {
      const col = i % L.cols, row = Math.floor(i / L.cols);
      const x = L.left + col * (L.w + L.gapX), y = L.top + row * (L.h + L.gapY);
      return `<div class="lb" style="left:${x}in;top:${y}in"><b>${esc(l.name)}</b><div>${esc(l.job)}</div><div>Qty ${esc(l.qty ?? '')} · ${esc(l.mat)} · ${esc(l.sheet)}</div></div>`;
    }).join('');
    pages.push(`<div class="pg">${cells}</div>`);
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docName)} part labels</title><style>
  @page{size:${L.page[0]}in ${L.page[1]}in;margin:0} html,body{margin:0;padding:0;background:#fff}
  body{font:9px/1.25 "Segoe UI",Arial,sans-serif;color:#111}
  .pg{position:relative;width:${L.page[0]}in;height:${L.page[1]}in;overflow:hidden;page-break-after:always;break-after:page}
  .pg:last-child{page-break-after:auto;break-after:auto}
  .lb{position:absolute;width:${L.w}in;height:${L.h}in;padding:.08in .12in;overflow:hidden;box-sizing:border-box}
  .lb b{font-size:11px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .lb div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  </style></head><body>${pages.join('')}</body></html>`;
  return { html, pageSize: { width: Math.round(L.page[0] * 25400), height: Math.round(L.page[1] * 25400) }, landscape: false, preferCSSPageSize: true, margins: { top: 0, right: 0, bottom: 0, left: 0 }, defaultName: `${safeName(docName)} part labels.pdf`, labels: labels.length };
}

export { isCircle, loopPoly };
