// MANUFACTURE (CAM): the setup sheet - a print job (Letter, portrait) for the machinist: the setup (machine, post,
// program, material), the stock and where the WCS sits on it (a top view: the stock, the part's outline, the origin),
// every tool (number, type, size, flutes, stickout, holder) and every operation (tool, speed, feed, stepover / stepdown,
// stock to leave, time), with the total time. Pure: the printed reports' look (Segoe UI 11px, .hd h1 18px, #777 / #e8e8e8).
import { isoLines } from './grid.js';
import { TYPE_WORDS, inchWords, gaugeLength } from './tools.js';
import { OP_WORDS } from './mill.js';
import { AXIS_WORDS, BOX_SPOTS, BOX_LEVELS, TURN_ORIGINS } from './model.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function clockWords(s) {
  const v = Math.max(0, Math.round(s || 0));
  const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), x = v % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Untitled';

/** A top view of the stock with the part's outline and the WCS origin (SVG, inches). */
function topView(ctx, w = 3.2, h = 2.4) {
  if (ctx.kind === 'turn') {
    const tp = ctx.turn;
    const L = tp.zFront - tp.zBack, R = tp.rStock;
    const pts = [];
    for (let i = 0; i < tp.n; i += Math.max(1, Math.floor(tp.n / 300))) pts.push([tp.z0 + i * tp.dz, tp.R[i]]);
    const sx = (z) => ((z - tp.zBack) / L) * (w - 0.4) + 0.2, sy = (r) => h / 2 - (r / R) * (h / 2 - 0.2);
    const prof = pts.map(([z, r]) => `${sx(z).toFixed(3)},${sy(r).toFixed(3)}`).join(' ');
    const mir = pts.map(([z, r]) => `${sx(z).toFixed(3)},${(h - sy(r)).toFixed(3)}`).reverse().join(' ');
    return `<svg width="${w}in" height="${h}in" viewBox="0 0 ${w} ${h}"><rect x="${sx(tp.zBack)}" y="${sy(R)}" width="${sx(tp.zFront) - sx(tp.zBack)}" height="${h - 2 * sy(R)}" fill="#eee" stroke="#777" stroke-width="0.01"/><polygon points="${prof} ${mir}" fill="#cfd6dd" stroke="#111" stroke-width="0.012"/><line x1="${sx(0)}" y1="0.1" x2="${sx(0)}" y2="${h - 0.1}" stroke="#d9483b" stroke-width="0.012" stroke-dasharray="0.05 0.03"/><circle cx="${sx(0)}" cy="${h / 2}" r="0.05" fill="#d9483b"/><text x="${sx(0) + 0.07}" y="${h / 2 - 0.08}" font-size="0.13" fill="#d9483b">WCS</text></svg>`;
  }
  const sb = ctx.stock.box;
  const pad = 0.15;
  const s = Math.min((w - 2 * pad) / (sb.x1 - sb.x0), (h - 2 * pad) / (sb.y1 - sb.y0));
  const X = (x) => pad + (x - sb.x0) * s, Y = (y) => h - pad - (y - sb.y0) * s;
  const lines = isoLines(ctx.g, ctx.M, ctx.box.z0 + 1e-3, null).map((l) => `<polyline points="${(l.closed ? [...l.pts, l.pts[0]] : l.pts).filter((_, i, a) => i % 2 === 0 || i === a.length - 1).map(([x, y]) => `${X(x).toFixed(3)},${Y(y).toFixed(3)}`).join(' ')}" fill="none" stroke="#111" stroke-width="0.012"/>`).join('');
  return `<svg width="${w}in" height="${h}in" viewBox="0 0 ${w} ${h}"><rect x="${X(sb.x0)}" y="${Y(sb.y1)}" width="${(sb.x1 - sb.x0) * s}" height="${(sb.y1 - sb.y0) * s}" fill="#eee" stroke="#777" stroke-width="0.01"/>${lines}<line x1="${X(0)}" y1="${Y(0)}" x2="${X(0) + 0.35}" y2="${Y(0)}" stroke="#d9483b" stroke-width="0.02"/><line x1="${X(0)}" y1="${Y(0)}" x2="${X(0)}" y2="${Y(0) - 0.35}" stroke="#3aa655" stroke-width="0.02"/><circle cx="${X(0)}" cy="${Y(0)}" r="0.045" fill="#2f8fd8"/><text x="${X(0) + 0.38}" y="${Y(0) + 0.04}" font-size="0.12" fill="#d9483b">X</text><text x="${X(0) - 0.04}" y="${Y(0) - 0.38}" font-size="0.12" fill="#3aa655">Y</text></svg>`;
}

function opNumbersRow(it, fmt) {
  const P = it.P || {};
  const f = it.feeds || {};
  const spd = f.css ? `${Math.round(f.sfm)} SFM (≤ ${Math.round(f.maxRpm)} rpm)` : `${Math.round(f.rpm || 0)} rpm`;
  const feed = it.tool?.kind === 'turn' || f.ipr && f.css !== undefined ? `${(f.ipr || 0).toFixed(4)} in/rev` : `${(f.feed || 0).toFixed(1)} in/min`;
  return { spd, feed };
}

/** The print job. items: the setup's program (actions.programOf), each with its stats. */
export function setupSheetHtml({ docName = 'Untitled', setup, ctx, items, machine, post, material, fmt = (v) => `${v.toFixed(4)}"`, date = new Date() }) {
  const turn = setup.kind === 'turn';
  const tools = [...new Map(items.map((i) => [i.tool.number, i.tool])).values()].sort((a, b) => a.number - b.number);
  const total = items.reduce((t, i) => t + (i.stats?.time || 0), 0) + Math.max(0, tools.length - 1) * (machine?.toolChange || 0);
  const sb = ctx.stock.box;
  const size = turn ? `Bar ${fmt(2 * ctx.turn.rStock)} diameter x ${fmt(ctx.turn.zFront - ctx.turn.zBack)} long` : `${fmt(sb.x1 - sb.x0)} x ${fmt(sb.y1 - sb.y0)} x ${fmt(sb.z1 - sb.z0)}`;
  const mb = ctx.box;
  const msize = turn ? `${fmt(2 * Math.max(...ctx.turn.R))} diameter x ${fmt(mb.z1 - mb.z0)} long` : `${fmt(mb.x1 - mb.x0)} x ${fmt(mb.y1 - mb.y0)} x ${fmt(mb.z1 - mb.z0)}`;
  const w = setup.wcs || {};
  // the tool axis in words: "Z up (+Z)", "Z along +Y" (0.118: it read "Z Z up (+Z)")
  const zWords = (() => { const t = AXIS_WORDS[w.zAxis] || AXIS_WORDS['+Z']; return /^Z /.test(t) ? t : `Z ${t[0].toLowerCase()}${t.slice(1)}`; })();
  const wcsWords = turn ? `${TURN_ORIGINS[w.origin] || TURN_ORIGINS['model-front']}, on the spindle's axis; ${zWords}` : `${w.origin === 'model' ? 'Model' : 'Stock'} box, ${(BOX_LEVELS[w.level] || 'Top').toLowerCase()} ${(BOX_SPOTS[w.spot] || 'Front left').toLowerCase()}; ${zWords}`;
  const toolRows = tools.map((t) => {
    const size2 = t.kind === 'turn' ? (t.width ? `${fmt(t.width)} wide` : t.d ? `${fmt(t.d)} dia` : `${fmt(t.noseR || 0)} nose`) : `${fmt(t.d)} dia${t.corner ? `, ${fmt(t.corner)} corner` : ''}`;
    const uses = items.filter((i) => i.tool.number === t.number).map((i) => esc(i.name)).join(', ');
    return `<tr><td class="n">T${t.number}</td><td>${esc(TYPE_WORDS[t.type] || t.type)}</td><td>${esc(t.desc || '')}</td><td>${esc(size2)}</td><td class="n">${t.flutes || ''}</td><td>${t.kind === 'turn' ? '' : `${fmt(t.stickout || 0)} / ${fmt(gaugeLength(t))}`}</td><td>${esc(t.holder?.name || (t.kind === 'turn' ? t.insert || '' : ''))}</td><td>${uses}</td></tr>`;
  }).join('');
  const opRows = items.map((it, i) => {
    const { spd, feed } = opNumbersRow(it, fmt);
    const P = it.P || {};
    const step = [P.stepover ? `over ${fmt(P.stepover)}` : P.load ? `load ${fmt(P.load)}` : '', P.stepdown ? `down ${fmt(P.stepdown)}` : ''].filter(Boolean).join(', ');
    const lv = [P.leaveR ? fmt(P.leaveR) : '0', P.leaveA ? fmt(P.leaveA) : '0'].join(' / ');
    return `<tr><td class="n">${i + 1}</td><td>${esc(it.name)}</td><td>${esc(OP_WORDS[it.type] || it.type)}</td><td class="n">T${it.tool.number}</td><td>${esc(spd)}</td><td>${esc(feed)}</td><td>${esc(step)}</td><td>${esc(lv)}</td><td class="n">${clockWords(it.stats?.time)}</td></tr>`;
  }).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docName)} setup sheet</title><style>
  @page{size:8.5in 11in;margin:0} *{box-sizing:border-box} html,body{margin:0;padding:0;background:#fff}
  body{font:11px/1.4 "Segoe UI",Arial,sans-serif;color:#111}
  .pg{width:8.5in;min-height:11in;padding:.45in}
  .hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:10px}
  .hd h1{font-size:18px;margin:0;letter-spacing:.06em} .hd .meta{text-align:right;color:#333}
  .row{display:flex;gap:.25in;align-items:flex-start;margin-bottom:10px}
  h2{font-size:12px;letter-spacing:.06em;margin:12px 0 4px}
  table{border-collapse:collapse;width:100%} th,td{border:1px solid #777;padding:3px 5px;text-align:left;vertical-align:top}
  th{background:#e8e8e8;font-weight:600} td.n{text-align:right;white-space:nowrap} .kv th{width:1.2in} .kv{width:auto;flex:1}
  .tot{font-weight:600;margin-top:6px}
  </style></head><body><div class="pg"><div class="hd"><div><h1>SETUP SHEET</h1><div>${esc(docName)} · ${esc(setup.name)} · ${turn ? 'Turning' : 'Milling'}</div></div><div class="meta">${esc(new Date(date).toLocaleDateString())}<br>${esc(machine?.name || '')}</div></div>
  <div class="row"><table class="kv"><tbody>
    <tr><th>Program</th><td>${post?.programNumber ? `O${String(setup.programNumber).padStart(4, '0')} ` : ''}${esc(setup.programName || `${docName} ${setup.name}`)}</td></tr>
    <tr><th>Post</th><td>${esc(post?.name || setup.post)}</td></tr>
    <tr><th>Work offset</th><td>G${setup.wcs?.offset || 54}</td></tr>
    <tr><th>WCS</th><td>${esc(wcsWords)}</td></tr>
    <tr><th>Material</th><td>${esc(material)}</td></tr>
    <tr><th>Stock</th><td>${esc(size)}</td></tr>
    <tr><th>Part</th><td>${esc(msize)}</td></tr>
    <tr><th>Tools</th><td>${tools.length}</td></tr>
    <tr><th>Operations</th><td>${items.length}</td></tr>
    <tr><th>Cycle time</th><td>${clockWords(total)} (tool changes ${machine?.toolChange || 0} s each)</td></tr>
  </tbody></table><div>${topView(ctx)}</div></div>
  <h2>TOOLS</h2><table><thead><tr><th>#</th><th>Type</th><th>Description</th><th>Size</th><th>Flutes</th><th>Stickout / gauge</th><th>Holder / insert</th><th>Used by</th></tr></thead><tbody>${toolRows}</tbody></table>
  <h2>OPERATIONS</h2><table><thead><tr><th>#</th><th>Operation</th><th>Type</th><th>Tool</th><th>Speed</th><th>Feed</th><th>Step</th><th>Leave (side / floor)</th><th>Time</th></tr></thead><tbody>${opRows}</tbody></table>
  <div class="tot">Total cycle time ${clockWords(total)}</div>
  </div></body></html>`;
  return { html, pageSize: { width: 215900, height: 279400 }, landscape: false, preferCSSPageSize: true, margins: { top: 0, right: 0, bottom: 0, left: 0 }, defaultName: `${safeName(docName)} ${safeName(setup.name)} setup sheet.pdf`, sheets: 1 };
}
export { inchWords };
