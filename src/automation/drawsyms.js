// (0.113.0 c115d) The drawing_symbols tool: the shop drawing symbols, tolerances, hole notes and tables and the new views
// on a drawing sheet, made by the same records the DRAWING commands make (symops.js), each call one undo step.
import { AutomationError } from './paths.js';
import { did } from '../drawings/model.js';
import { FIELDS_OF, tolFields, editSymFields, OWN_KEYS, datumClash } from '../drawings/symops.js';
import { isSym, chamferSizes } from '../drawings/shopsyms.js';
import { designHoles, viewHoles } from '../drawings/holes.js';
import { threadNotes } from '../view/threadlook.js';
import { cropOutline, cleanBreaks, BREAK_GAP, auxSideOf, auxFit } from '../drawings/viewmods.js';
import { drawingArea, titleBlockRect } from '../drawings/render.js';
import { normExplode } from '../motion/exploder.js';
import { fitScale, measureDim, anchorPoints, scaleOf, viewCenter } from '../drawings/model.js';
import { arcEnds } from '../drawings/symsheet.js';
import { partsToString } from '../drawings/dimtext.js';
import { tolString } from '../drawings/tolerance.js';
import { formatScale } from '../drawings/model.js';
import { bodiesFrom, inTheWay } from '../drawings/layoutops.js'; // 0.118.0 c118v
import { scaleValue } from './drawlayout.js';

const fail = (msg) => { throw new AutomationError(msg); };
const lc = (s) => String(s ?? '').trim().toLowerCase();
const P3 = (v, what) => { if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) fail(`${what}: a model point [x, y, z] in inches`); return v; };
const P2 = (v, what) => { if (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)) fail(`${what}: [x, y] paper inches from the sheet's top-left corner, y down`); return v; };
const MODEL = (v) => v.type === 'base' || v.type === 'projected' || v.type === 'section' || v.type === 'aux';
const TOL_DIMS = new Set(['linear', 'diameter', 'radius', 'angular', 'ordinate', 'arclen']);
const SYM_ACTIONS = { gdt_frame: 'fcf', datum: 'datum', surface: 'surface', edge: 'edge', weld: 'weld', hole_note: 'holenote', chamfer_note: 'chamfer' };
const UNDO = { fcf: 'Feature control frame', datum: 'Datum identifier', surface: 'Surface texture', edge: 'Edge symbol', weld: 'Weld symbol', holenote: 'Hole and thread note', chamfer: 'Chamfer note' };

/** The words of a symbol, for the answer. */
function symRow(dm, sh, model) {
  const v = sh.views.find((x) => x.id === dm.view);
  const row = { id: dm.id, kind: dm.kind, view: v?.label || null };
  if (dm.dim) row.on_dimension = sh.dims.findIndex((x) => x.id === dm.dim) + 1;
  for (const k of ['char', 'tol', 'dia', 'mods', 'proj', 'datums', 'composite', 'letter', 'type', 'ra', 'raMin', 'method', 'lay', 'allowance', 'allAround', 'size', 'size2', 'arrow', 'other', 'field', 'tail', 'stagger', 'dir', 'places', 'count', 'oneLine', 'form', 'fmt']) if (dm[k] !== undefined && dm[k] !== '' && dm[k] !== null) row[k] = dm[k];
  const s = model?.syms?.find((x) => x.id === dm.id);
  const words = (s?.prims || []).filter((p) => p.t === 'tx').map((p) => p.text);
  if (words.length) row.text = words.join(' ');
  return row;
}

export async function drawingSymbols(api, p = {}) {
  const app = api.app;
  const action = p.action || 'list';
  await api.prepare({ design: false });
  const w = app.drawingWs;
  const list = app.doc.data.drawings || [];
  if (!w || !list.length) fail('The design has no drawings (create_drawing makes one)');
  let dw = w.drawing || list[0], si = null;
  if (p.drawing) {
    dw = list.find((d) => d.id === p.drawing || lc(d.name) === lc(p.drawing)) || null;
    if (!dw) for (const d of list) { const i = d.sheets.findIndex((s) => s.id === p.drawing || lc(s.name) === lc(p.drawing)); if (i >= 0) { dw = d; si = i; break; } }
    if (!dw) fail(`No drawing or sheet named "${p.drawing}" (drawings: ${list.map((d) => d.name).join(', ')})`);
  }
  if (p.sheet !== undefined && p.sheet !== null) { const n = Math.round(Number(p.sheet)); if (!(n >= 1 && n <= dw.sheets.length)) fail(`sheet: 1 to ${dw.sheets.length}`); si = n - 1; }
  if (si === null) si = w.drawingId === dw.id ? w.sheetIdx : 0;
  if (app.workspace !== 'drawing' || w.drawingId !== dw.id || w.sheetIdx !== si) await w.open(dw.id, si);
  await w.refresh();
  const sh = w.sheet;
  const viewOf = (key, { model = true } = {}) => {
    if (key === undefined || key === null || key === '') {
      const vs = sh.views.filter(model ? MODEL : () => true);
      if (vs.length === 1) return vs[0];
      fail(`view: which view (${sh.views.map((x) => x.label).join(', ')})`);
    }
    const k = lc(key);
    const v = sh.views.find((x) => x.id === key) || sh.views.find((x) => lc(x.label || '') === k) || sh.views.find((x) => lc(x.label || '').startsWith(k)) || (Number.isInteger(key) ? sh.views[key - 1] : null);
    if (!v) fail(`view: "${key}" is not a view of this sheet (${sh.views.map((x) => x.label).join(', ')})`);
    if (model && !MODEL(v)) fail(`view: ${v.label} is not a view of the model (base, projected, section or auxiliary)`);
    return v;
  };
  const geo = (v) => {
    const d = w.viewData.get(v.id), X = w.xfs.get(v.id);
    if (!d?.frame || !X) fail(`view: ${v.label} has no model geometry yet`);
    return { d, X, toView: (q) => [q[0] * d.frame.x[0] + q[1] * d.frame.x[1] + q[2] * d.frame.x[2], q[0] * d.frame.y[0] + q[1] * d.frame.y[1] + q[2] * d.frame.y[2]] };
  };
  const dimAt = (n, what) => {
    if (!Number.isInteger(n) || n < 1 || n > sh.dims.length) fail(`${what}: a dimension's index in drawing_dimensions "list" (1 to ${sh.dims.length})`);
    return sh.dims[n - 1];
  };
  const answer = (extra = {}) => {
    const model = w.sheetModel();
    return { drawing: dw.name, sheet: si + 1, ...extra, symbols: sh.dims.filter(isSym).map((x) => symRow(x, sh, model)), tables: sh.tables.filter((t) => t.kind === 'holes').map((t) => ({ id: t.id, kind: 'hole_table', view: sh.views.find((v) => v.id === t.view)?.label, rows: model.tables.find((x) => x.id === t.id)?.rows || [] })) };
  };

  if (action === 'list') return answer();
  if (action === 'holes') {
    const v = viewOf(p.view);
    const { d } = geo(v);
    return { view: v.label, holes: viewHoles(designHoles(app, threadNotes(app.doc)), d).map((h) => ({ center: h.p.map((x) => Math.round(x * 1e4) / 1e4), seen: h.endOn ? 'end on' : 'from the side', dia: h.dia, through: h.through, depth: h.depth, kind: h.kind, thread: h.thread?.note || null })) };
  }
  if (action === 'delete') {
    const ids = [].concat(p.ids ?? p.id ?? []);
    if (!ids.length) fail('ids: the symbols\' or hole tables\' ids from "list"');
    for (const id of ids) if (!sh.dims.some((x) => x.id === id && isSym(x)) && !sh.tables.some((t) => t.id === id && t.kind === 'holes')) fail(`ids: ${id} is no symbol or hole table of this sheet`);
    await w.edit('Delete', (d2, s) => { s.dims = s.dims.filter((x) => !ids.includes(x.id) && !ids.includes(x.dim)); s.tables = s.tables.filter((t) => !ids.includes(t.id)); }, { recompute: false });
    return answer({ removed: ids.length });
  }
  if (action === 'edit') {
    const rec = sh.dims.find((x) => x.id === p.id && isSym(x));
    if (!rec) fail('id: a symbol\'s id from "list"');
    // 0.115.0 fix: the add's field names (tolerance as well as tol), unknown ones refused, no undo step for no change
    let ed;
    try { ed = editSymFields(rec, p.fields || {}); } catch (e) { fail(e.message); }
    if (!ed.changed) return answer({ edited: rec.id, unchanged: true });
    const clash = rec.kind === 'datum' ? datumClash(sh.dims, ed.rec.letter, rec.id) : null;
    const copy = ed.rec;
    await w.edit(`Edit ${UNDO[rec.kind].toLowerCase()}`, (d2, s) => { const o = s.dims.find((x) => x.id === rec.id); for (const k of OWN_KEYS[rec.kind]) delete o[k]; Object.assign(o, copy); }, { recompute: false });
    return answer({ edited: rec.id, ...(clash ? { warning: clash } : {}) });
  }
  // ------------------------------------------------------------------ tolerances
  if (action === 'tolerance' || action === 'default_tolerance') {
    let t;
    if (action === 'default_tolerance') {
      try { t = tolFields(p.tolerance || { kind: 'none' }); } catch (e) { fail(e.message); }
      await w.edit('Document settings', (d2) => { if (t && t.kind !== 'none') d2.style = { ...d2.style, tol: t }; else { d2.style = { ...d2.style }; delete d2.style.tol; } }, { recompute: false });
      return answer({ default_tolerance: dw.style.tol || null });
    }
    const dims = [].concat(p.dims ?? []).map((n, k) => dimAt(n, `dims[${k}]`));
    if (!dims.length) fail('dims: the dimensions\' indexes from drawing_dimensions "list"');
    for (const [k, d] of dims.entries()) if (!TOL_DIMS.has(d.kind)) fail(`dims[${k}]: a ${d.kind} takes no tolerance`);
    const docTol = p.tolerance === 'document' || p.tolerance?.kind === 'document';
    if (!docTol) {
      for (const d of dims) {
        const vw = sh.views.find((x) => x.id === d.view), X = w.xfs.get(d.view);
        const size = d.kind === 'angular' ? null : Math.abs(measureDim(d, arcEnds(d, anchorPoints(d, vw && X ? X.U([vw.at[0] + d.off[0], vw.at[1] + d.off[1]]) : null))));
        try { t = tolFields(p.tolerance, Number.isFinite(size) ? size : null); } catch (e) { fail(e.message); }
      }
    }
    await w.edit(dims.length > 1 ? 'Tolerances' : 'Tolerance', () => { for (const d of dims) { if (docTol) delete d.tol; else d.tol = t || { kind: 'none' }; } }, { recompute: false });
    const model = w.sheetModel();
    return { drawing: dw.name, sheet: si + 1, dimensions: dims.map((d) => { const pd = model.dims.find((x) => x.id === d.id); const tx = pd?.text; return { index: sh.dims.indexOf(d) + 1, text: typeof tx === 'string' ? tx : `${partsToString(tx || {})}${tx?.tol ? ` ${tolString(tx.tol)}` : ''}`.trim(), tolerance: d.tol || null }; }) };
  }
  // ------------------------------------------------------------------ symbols and notes
  if (Object.hasOwn(SYM_ACTIONS, action)) {
    const kind = SYM_ACTIONS[action];
    const rec = { id: did('d'), kind };
    try { Object.assign(rec, FIELDS_OF[kind](p.fields || {})); } catch (e) { fail(e.message); }
    const at = p.at_paper !== undefined ? P2(p.at_paper, 'at_paper') : null;
    if ((kind === 'fcf' || kind === 'datum') && p.dim !== undefined) {
      const dm = dimAt(p.dim, 'dim');
      if (!dm.view || isSym(dm)) fail('dim: a dimension on a view');
      Object.assign(rec, { dim: dm.id, view: dm.view, off: [0, 0] });
    } else if (kind === 'holenote') {
      const v = viewOf(p.view);
      const { d, X, toView } = geo(v);
      const holes = viewHoles(designHoles(app, threadNotes(app.doc)), d);
      const c = toView(P3(p.hole, 'hole'));
      const hole = holes.find((h) => Math.hypot(h.c[0] - c[0], h.c[1] - c[1]) < 0.01);
      if (!hole) fail(`hole: no hole a Hole feature, a Thread or a round Extrude cut made is at that point in ${v.label} (action "holes" lists them)`);
      const q = X.P(hole.c);
      Object.assign(rec, { view: v.id, hole: hole.key, off: at ? [at[0] - v.at[0], at[1] - v.at[1]] : [q[0] - v.at[0] - 0.9, q[1] - v.at[1] + 0.8] });
    } else if (kind === 'chamfer') {
      const v = viewOf(p.view);
      const { X, toView } = geo(v);
      const [a3, b3] = Array.isArray(p.edge) && p.edge.length === 2 ? p.edge : fail('edge: the chamfer line\'s two ends, [[x, y, z], [x, y, z]] model inches');
      const a = toView(P3(a3, 'edge[0]')), b = toView(P3(b3, 'edge[1]'));
      const near = (pt) => w.snaps.lines.filter((l) => l.view === v.id).filter((l) => Math.hypot(l.a[0] - pt[0], l.a[1] - pt[1]) < 1e-3 || Math.hypot(l.b[0] - pt[0], l.b[1] - pt[1]) < 1e-3);
      const isCh = (l) => (Math.hypot(l.a[0] - a[0], l.a[1] - a[1]) < 1e-3 && Math.hypot(l.b[0] - b[0], l.b[1] - b[1]) < 1e-3) || (Math.hypot(l.a[0] - b[0], l.a[1] - b[1]) < 1e-3 && Math.hypot(l.b[0] - a[0], l.b[1] - a[1]) < 1e-3);
      const la = near(a).find((l) => !isCh(l)), lb = near(b).find((l) => !isCh(l));
      if (!la || !lb) fail(`edge: ${v.label} has no edges meeting both ends of that line (the chamfer's line seen edge on, between the two edges it cut across)`);
      const way = (l, pt) => { const o = Math.hypot(l.a[0] - pt[0], l.a[1] - pt[1]) < 1e-3 ? l.b : l.a; const dd = [o[0] - pt[0], o[1] - pt[1]], L = Math.hypot(dd[0], dd[1]) || 1; return [dd[0] / L, dd[1] / L]; };
      // 0.115.0 fix: a line that is no chamfer (the edges it meets never cross on a corner it cut off) put "?" on the
      // sheet: refused, as the command refuses it
      if (!chamferSizes(a, b, way(la, a), way(lb, b))) fail(`edge: that line is not a chamfer in ${v.label}: the edges at its ends do not meet at a corner it cut off (they run side by side, or away from each other). Give the chamfer's slanted line, seen edge on`);
      const m = X.P([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      Object.assign(rec, { view: v.id, a: await w.anchorFor({ type: 'point', view: v.id, p: a }), b: await w.anchorFor({ type: 'point', view: v.id, p: b }), u1: way(la, a), u2: way(lb, b), off: at ? [at[0] - v.at[0], at[1] - v.at[1]] : [m[0] - v.at[0] + 0.8, m[1] - v.at[1] - 0.7] });
    } else if (p.point !== undefined) {
      const v = viewOf(p.view);
      const { X, toView } = geo(v);
      const u = toView(P3(p.point, 'point'));
      // a corner, an end or a middle of an edge there: it follows the design
      const s = w.snaps.pts.filter((x) => x.view === v.id).reduce((best, x) => { const dd = Math.hypot(x.p[0] - u[0], x.p[1] - u[1]); return dd < (best?.dd ?? 0.01) ? { ...x, dd } : best; }, null);
      rec.view = v.id;
      rec.ta = s ? await w.anchorFor(s) : { p: u };
      if (kind === 'datum') {
        const l = w.snaps.lines.filter((x) => x.view === v.id).find((x) => { const ab = [x.b[0] - x.a[0], x.b[1] - x.a[1]], L2 = ab[0] ** 2 + ab[1] ** 2; if (!L2) return false; const t = ((u[0] - x.a[0]) * ab[0] + (u[1] - x.a[1]) * ab[1]) / L2; return t >= -1e-6 && t <= 1 + 1e-6 && Math.hypot(x.a[0] + ab[0] * t - u[0], x.a[1] + ab[1] * t - u[1]) < 1e-3; });
        if (l) { const L = Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]); rec.ta.dir = [(l.b[0] - l.a[0]) / L, (l.b[1] - l.a[1]) / L]; }
      }
      const q = X.P(u);
      rec.off = at ? [at[0] - v.at[0], at[1] - v.at[1]] : [q[0] - v.at[0] + 0.9, q[1] - v.at[1] - 0.8];
      if (kind === 'weld' && !p.fields?.dir) rec.dir = (at ? at[0] : q[0] + 0.9) >= q[0] ? 'right' : 'left';
    } else {
      if (kind !== 'fcf' && kind !== 'surface' && kind !== 'edge') fail(kind === 'datum' ? 'point (the edge it stands on, a model point [x, y, z]) and view, or dim' : 'point (where its arrow ends, a model point [x, y, z]) and view');
      if (!at) fail('at_paper: where it goes on the sheet (with no point or dim it has no leader)');
      rec.off = at;
    }
    if (kind === 'weld' && p.fields?.dir) rec.dir = p.fields.dir === 'left' ? 'left' : 'right';
    const clash = kind === 'datum' ? datumClash(sh.dims, rec.letter) : null;
    await w.edit(UNDO[kind], (d2, s) => { s.dims.push(rec); }, { recompute: false });
    return answer({ added: rec.id, ...(clash ? { warning: clash } : {}) });
  }
  if (action === 'hole_table') {
    const v = viewOf(p.view);
    const { d, toView } = geo(v);
    if (!viewHoles(designHoles(app, threadNotes(app.doc)), d).some((h) => h.endOn)) fail(`view: ${v.label} shows no holes end on`);
    const t = { id: did('t'), kind: 'holes', view: v.id, origin: toView(P3(p.origin, 'origin')), at: p.at_paper !== undefined ? P2(p.at_paper, 'at_paper') : [0.75, dw.h - 3], title: p.title || 'HOLE TABLE', group: p.group !== false, places: [1, 2, 3, 4].includes(p.places) ? p.places : 3 };
    await w.edit('Hole table', (d2, s) => { s.tables.push(t); }, { recompute: false });
    return answer({ added: t.id });
  }
  // ------------------------------------------------------------------ views
  if (action === 'aux_view') {
    const parent = viewOf(p.view);
    const { X, toView } = geo(parent);
    const [a3, b3] = Array.isArray(p.edge) && p.edge.length === 2 ? p.edge : fail('edge: the edge to look square at, its two ends [[x, y, z], [x, y, z]] model inches');
    const a = toView(P3(a3, 'edge[0]')), b = toView(P3(b3, 'edge[1]'));
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(L > 1e-6)) fail('edge: its ends are on each other in that view (it is seen end on)');
    const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    let s = 1;
    const side = p.side ? lc(p.side) : null;
    const pa = X.P(a), pb = X.P(b), mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
    // the edge's normal on the paper (y down) for s = 1, the side looked from
    const n1 = [-e[1], -e[0]];
    if (side) {
      // 0.115.0 fix: a side along the edge was taken as one across it (left, right and above all landed together)
      const r0 = auxSideOf(e, side);
      if (r0.why) fail(r0.why);
      s = r0.s;
    } else if (p.at_paper) {
      const q = P2(p.at_paper, 'at_paper');
      s = n1[0] * (q[0] - mid[0]) + n1[1] * (q[1] - mid[1]) >= 0 ? 1 : -1;
    } else fail('side (left, right, above or below the edge on the paper) or at_paper');
    // (0.118.0 c118v) a scale of its own (else its parent's), and its parent's bodies when the parent shows some only
    const own = p.scale !== undefined && p.scale !== null && p.scale !== '' ? scaleValue(p.scale, 'scale') : null;
    const v = { id: did('v'), type: 'aux', parent: parent.id, aux: { e, s }, at: [0, 0], label: p.label || 'AUXILIARY VIEW', ...bodiesFrom(sh, parent), ...(own ? { scale: own } : {}) };
    const data = await w.engine.compute(dw, sh, v);
    if (data?.error) fail(data.error);
    const slide = [n1[0] * s, n1[1] * s];
    const r = w.viewRect(parent);
    // its box about its place: the view's outline at its scale, its center where the view is pinned
    const sc = own || scaleOf(sh, parent);
    const c = viewCenter(sh, v, data) || [0, 0];
    const bb = data?.bbox || [-0.5, -0.5, 0.5, 0.5];
    const rel = [(bb[0] - c[0]) * sc, -(bb[3] - c[1]) * sc, (bb[2] - c[0]) * sc, -(bb[1] - c[1]) * sc];
    const along = (box) => Math.max(...[[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map((q) => (q[0] - parent.at[0]) * slide[0] + (q[1] - parent.at[1]) * slide[1]));
    const ownReach = Math.max(...[[rel[0], rel[1]], [rel[2], rel[1]], [rel[0], rel[3]], [rel[2], rel[3]]].map((q) => -(q[0] * slide[0] + q[1] * slide[1])));
    const kMin = along(r) + ownReach + 0.4;
    const kWant = p.at_paper ? (p.at_paper[0] - parent.at[0]) * slide[0] + (p.at_paper[1] - parent.at[1]) * slide[1] : kMin;
    // on the paper's drawing area, clear of the title block and every other view (0.115.0 fix: views went off the
    // sheet and onto the title block)
    const area = drawingArea(dw), tb = titleBlockRect(dw);
    const bounds = [area.x, area.y, area.x + Math.max(area.w, dw.w - 2 * area.x), dw.h - area.x];
    const obstacles = [[tb.x, tb.y, tb.x + tb.w, tb.y + tb.h], ...sh.views.filter((x) => x.id !== parent.id).map((x) => w.viewRect(x))];
    const k = auxFit({ at0: parent.at, slide, rel, bounds, obstacles, kMin, kWant });
    if (k === null) {
      const W = (rel[2] - rel[0]).toFixed(2), H = (rel[3] - rel[1]).toFixed(2);
      // (0.118.0 c118v) which views stand on its line, so they can be moved or scaled (drawing_layout edit_view)
      const others = sh.views.filter((x) => x.id !== parent.id).map((x) => ({ label: x.label || x.type, box: w.viewRect(x) }));
      const named = new Set();
      for (let kk = kMin; kk <= kMin + Math.hypot(dw.w, dw.h); kk += 0.25) {
        const at = [parent.at[0] + slide[0] * kk, parent.at[1] + slide[1] * kk];
        const b = [at[0] + rel[0], at[1] + rel[1], at[0] + rel[2], at[1] + rel[3]];
        if (b[2] < bounds[0] || b[0] > bounds[2] || b[3] < bounds[1] || b[1] > bounds[3]) break;
        for (const n of inTheWay(b, others, 0.25)) named.add(n);
        if (inTheWay(b, [{ label: 'the title block', box: obstacles[0] }], 0.25).length) named.add('the title block');
      }
      const views = [...named].filter((n) => n !== 'the title block');
      const scaleWords = formatScale(sc, dw.style?.scaleForm);
      fail(`There is no room on the sheet ${side || 'that side'} of ${parent.label} for the auxiliary view (${W}" x ${H}" at ${scaleWords}) clear of the title block and the other views${named.size ? ` (in its way: ${[...named].join(', ')})` : ''}: ${views.length ? `move ${views.join(', ')} or scale ${views.length === 1 ? 'it' : 'them'} down (drawing_layout edit_view at_paper / scale), ` : ''}move or scale ${parent.label} (drawing_layout edit_view), give this view a smaller scale (scale), or put it on another side`);
    }
    v.at = [parent.at[0] + slide[0] * k, parent.at[1] + slide[1] * k];
    await w.edit('Auxiliary view', (d2, s2) => { s2.views.push(v); });
    const asked = p.at_paper && Math.hypot(v.at[0] - p.at_paper[0], v.at[1] - p.at_paper[1]) > 0.01;
    return { drawing: dw.name, sheet: si + 1, added: v.id, view: { id: v.id, label: v.label, at_paper: v.at, scale: formatScale(scaleOf(w.sheet, v), dw.style?.scaleForm) }, ...(asked ? { note: 'at_paper was moved along the view\'s projection line to the nearest spot clear of its parent, the title block and the other views' } : {}) };
  }
  if (action === 'break_view') {
    const v = viewOf(p.view);
    const { toView } = geo(v);
    const br = [].concat(p.breaks || []);
    if (!br.length) fail('breaks: [{direction: "horizontal" | "vertical", from: [x, y, z], to: [x, y, z]}] the stretch taken out, model points at its two ends');
    const pairs = br.map((b, k) => {
      const axis = b.direction === 'vertical' ? 'y' : b.direction === 'horizontal' || !b.direction ? 'x' : fail(`breaks[${k}].direction: horizontal or vertical`);
      const a = toView(P3(b.from, `breaks[${k}].from`)), c = toView(P3(b.to, `breaks[${k}].to`));
      const i = axis === 'x' ? 0 : 1;
      if (Math.abs(a[i] - c[i]) < 1e-4) fail(`breaks[${k}]: from and to are not apart ${axis === 'x' ? 'across' : 'up and down'} the view`);
      return { axis, a: Math.min(a[i], c[i]), b: Math.max(a[i], c[i]) };
    });
    const gap = p.gap ?? BREAK_GAP;
    if (!(gap > 0)) fail('gap: paper inches between the two sides (such as 0.25)');
    const style = ['jagged', 'straight', 'curved'].includes(p.style) ? p.style : p.style ? fail('style: jagged, straight or curved') : 'jagged';
    await w.edit('Break view', () => { v.breaks = [...(v.breaks || []), ...pairs]; v.breakGap = gap; v.breakStyle = style; });
    const cb = cleanBreaks(v.breaks);
    return { drawing: dw.name, view: v.label, breaks: [...cb.x.map(([a, b]) => ({ direction: 'horizontal', from: a, to: b })), ...cb.y.map(([a, b]) => ({ direction: 'vertical', from: a, to: b }))], gap, style };
  }
  if (action === 'crop_view') {
    const v = viewOf(p.view);
    const { toView } = geo(v);
    if (p.remove) { await w.edit('Crop view', () => { delete v.cropShape; delete v.cropShow; }); return { drawing: dw.name, view: v.label, cropped: false }; }
    const pts = [].concat(p.points || []).map((q, k) => toView(P3(q, `points[${k}]`)));
    const shape = p.shape || 'rect';
    let out;
    if (shape === 'rect' || shape === 'circle') { if (pts.length !== 2) fail(`points: ${shape === 'rect' ? 'two opposite corners' : 'the center and a point on the circle'}`); out = cropOutline(shape, pts[0], pts[1]); }
    else if (shape === 'outline') { if (pts.length < 3) fail('points: three corners or more'); out = pts; }
    else fail('shape: rect, circle or outline');
    await w.edit('Crop view', () => { v.cropShape = { pts: out }; if (p.show_boundary) v.cropShow = true; else delete v.cropShow; });
    return { drawing: dw.name, view: v.label, cropped: true, shape };
  }
  if (action === 'exploded_view') {
    if (!Object.keys(normExplode(app.doc.data.explode).offsets).length) fail('The design has no exploded arrangement: make one first (the explode tool)');
    const v = { id: did('v'), type: 'base', orient: p.orientation || 'iso-tr', scale: 1, at: [0, 0], style: p.hidden ? 'hidden' : 'visible', tangent: false, explode: true, trails: p.trails !== false, label: p.label || 'EXPLODED VIEW' };
    const data = await w.engine.compute(dw, sh, v);
    if (data?.error) fail(data.error);
    const e = data?.bbox ? [Math.max(data.bbox[2] - data.bbox[0], 0.5), Math.max(data.bbox[3] - data.bbox[1], 0.5)] : [24, 24];
    v.scale = p.scale !== undefined && p.scale !== null && p.scale !== '' ? scaleValue(p.scale) : fitScale(e, [dw.w * 0.5, dw.h * 0.5], dw.style?.scaleForm);
    v.at = p.at_paper !== undefined ? P2(p.at_paper, 'at_paper') : [dw.w / 2, dw.h / 2];
    await w.edit('Exploded view', (d2, s) => { s.views.push(v); });
    return { drawing: dw.name, sheet: si + 1, added: v.id, view: { id: v.id, label: v.label, scale: v.scale, at_paper: v.at } };
  }
  fail('action: list, holes, tolerance, default_tolerance, gdt_frame, datum, surface, edge, weld, hole_note, chamfer_note, hole_table, aux_view, break_view, crop_view, exploded_view, edit or delete');
}
