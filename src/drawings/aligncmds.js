// DRAWING's Align, Distribute and Align Along a Line (0.79.0, update D3): the duct labels and tags, notes, spot elevations
// and balloons picked, moved as alignment.js works it out from what they say on the paper (a leader stays on what it
// names), in one undo step.
//
//   wordsBox(w, id) -> [x0, y0, x1, y1] | null   a picked thing's words on the paper: a label's box turned with it, a
//     note's lines, a spot elevation's words, a balloon's circle
//   alignCmd(app, mode)   an ALIGNS mode on what is picked (2 at least; Distribute 3)
//   alongTool(app)        Align Along a Line: two clicks for the line their words go on
import { toast } from '../ui/dom.js';
import { ALIGNS, alignMoves, alongMoves, boxOfCorners } from './alignment.js';
import { plabelLayout, noteLayout, layoutDim } from './render.js';
import { paperLabel } from './annogrips.js';
import { moveOverride, putOverride } from './annotops.js';

const ws = (app) => app.drawingWs;
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
/** q made level or plumb from p (the nearer). */
const orth = (p, q) => (Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1]) ? [q[0], p[1]] : [p[0], q[1]]);
const flatPts = (a) => { const out = []; for (let i = 0; i + 1 < (a?.length || 0); i += 2) out.push([a[i], a[i + 1]]); return out; };

/** Can a picked item be lined up: a duct label (a tag too), a note, a spot elevation, a balloon. */
export function alignable(w, id) {
  const it = w.item(id);
  return !!it && (it.kind === 'plabel' || it.kind === 'note' || it.kind === 'balloon' || (it.kind === 'dim' && it.obj?.kind === 'spot'));
}

/** A picked thing's words on the paper (see the header). */
export function wordsBox(w, id) {
  const it = w.item(id);
  if (!it || !w.model) return null;
  if (it.kind === 'plabel') {
    const pl = paperLabel(w, id);
    const P = pl && plabelLayout(pl.L);
    if (!P?.box) return null;
    const a = ((P.rot || 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    // (a visual counter-clockwise turn on paper whose y runs down, as the DXF turns it)
    const T = (x, y) => { const dx = x - P.cx, dy = y - P.cy; return [P.cx + dx * ca + dy * sa, P.cy - dx * sa + dy * ca]; };
    const [x0, y0, x1, y1] = P.box;
    return boxOfCorners([T(x0, y0), T(x1, y0), T(x1, y1), T(x0, y1)]);
  }
  if (it.kind === 'note') {
    const n = (w.model.notes || []).find((x) => x.id === id);
    return n ? noteLayout(n)?.box || null : null;
  }
  if (it.kind === 'balloon') {
    const b = (w.model.balloons || []).find((x) => x.id === id);
    return b ? [b.x - b.r, b.y - b.r, b.x + b.r, b.y + b.r] : null;
  }
  if (it.kind === 'dim' && it.obj?.kind === 'spot') {
    const d = (w.model.dims || []).find((x) => x.id === id);
    const L = d ? layoutDim(d) : null;
    return L?.text ? boxOfCorners([...flatPts(L.text.corners), ...flatPts(L.text2?.corners)]) : null;
  }
  return null;
}

/** What is picked that can be lined up, with its words' box: [{ id, box }]. */
function pickedBoxes(w) {
  return [...w.sel].filter((id) => alignable(w, id)).map((id) => ({ id, box: wordsBox(w, id) })).filter((x) => x.box);
}

/** Each one moved (dx, dy on the paper), in one undo step. The duct labels picked that stay put are pinned where they
 *  are too (`ids`, all of them picked): one AlmostCAD placed would be placed again round the ones moved beside it. */
export async function applyMoves(w, label, moves, ids = []) {
  const all = moves.slice();
  for (const id of ids) if (!all.some((m) => m.id === id) && w.item(id)?.kind === 'plabel') all.push({ id, dx: 0, dy: 0 });
  const labels = all.some((m) => w.item(m.id)?.kind === 'plabel');
  await w.edit(label, () => {
    for (const m of all) {
      const it = w.item(m.id);
      if (!it) continue;
      if (it.kind === 'plabel') {
        const v = it.obj, L = it.label, X = w.xfs.get(v.id);
        if (!X || !L?.c || !L?.anchor) continue;
        // (plan inches, y up: the paper's y runs down)
        putOverride(v, it.labelId, moveOverride(v.plabels?.[it.labelId], L, m.dx / X.s, -m.dy / X.s));
      } else if (it.kind === 'note') {
        const n = it.obj;
        if (n.view && Array.isArray(n.off)) n.off = [n.off[0] + m.dx, n.off[1] + m.dy];
        else if (Array.isArray(n.at)) n.at = [n.at[0] + m.dx, n.at[1] + m.dy];
      } else if (Array.isArray(it.obj?.off)) {
        it.obj.off = [it.obj.off[0] + m.dx, it.obj.off[1] + m.dy];
      }
    }
  }, { recompute: labels });
}

/**
 * What Align or Distribute does to the ids given (the data part of the command): { spec, items (with their words' box),
 * need, moves } - moves [] when they are lined up already.
 */
export function alignPlan(w, ids, mode) {
  const spec = ALIGNS.find((a) => a.id === mode);
  const items = ids.filter((id) => alignable(w, id)).map((id) => ({ id, box: wordsBox(w, id) })).filter((x) => x.box);
  const need = mode === 'distH' || mode === 'distV' ? 3 : 2;
  return { spec, items, need, moves: items.length >= need ? alignMoves(items, mode) : [] };
}

/** Align or Distribute (see the header). */
export async function alignCmd(app, mode) {
  const w = ws(app);
  if (!w?.sheet) return;
  const { spec, items, need, moves } = alignPlan(w, [...w.sel], mode);
  if (items.length < need) { toast(`Pick ${need === 3 ? 'three' : 'two'} labels, tags, notes, spot elevations or balloons at least`, 'info', 2500); return; }
  if (!moves.length) { toast('They are lined up already', 'info', 1800); return; }
  await applyMoves(w, spec?.label || 'Align', moves, items.map((x) => x.id));
}

/** Align Along a Line (see the header): Esc ends. */
export function alongTool(app) {
  const w = ws(app);
  if (!w?.sheet) return;
  const items = pickedBoxes(w);
  if (items.length < 2) { toast('Pick two labels, tags, notes, spot elevations or balloons at least, then Align Along a Line', 'info', 3000); return; }
  let p0 = null, cursor = null;
  const tool = {
    id: 'dw.alignAlong', hint: 'Align Along a Line: click where the line starts',
    move(q, e) { cursor = e?.shiftKey && p0 ? orth(p0, q) : q; },
    down() {},
    async up(q0, e) {
      const q = e?.shiftKey && p0 ? orth(p0, q0) : q0;
      if (!p0) { p0 = q; w.hint('Align Along a Line: click its way (Shift: level or plumb)'); return; }
      const moves = alongMoves(items, p0, q);
      w.endTool();
      if (!moves.length) { toast('They are on that line already', 'info', 1800); return; }
      await applyMoves(w, 'Align Along a Line', moves, items.map((x) => x.id));
    },
    overlay() {
      if (!p0 || !cursor) return '';
      const k = 1 / (96 * w.zoom);
      let s = `<line x1="${f4(p0[0])}" y1="${f4(p0[1])}" x2="${f4(cursor[0])}" y2="${f4(cursor[1])}" stroke="#1f7ac0" stroke-width="${f4(1.2 * k)}" stroke-dasharray="${f4(5 * k)} ${f4(3 * k)}"/>`;
      for (const m of alongMoves(items, p0, cursor)) {
        const b = items.find((x) => x.id === m.id)?.box;
        if (b) s += `<rect x="${f4(b[0] + m.dx)}" y="${f4(b[1] + m.dy)}" width="${f4(b[2] - b[0])}" height="${f4(b[3] - b[1])}" fill="none" stroke="#1f7ac0" stroke-width="${f4(k)}"/>`;
      }
      return s;
    },
    escape: () => false,
    cancel() {},
  };
  w.startTool(tool);
  w.hint(tool.hint);
}
