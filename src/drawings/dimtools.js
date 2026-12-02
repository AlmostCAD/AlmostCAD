// DRAWING's dimension strings (0.77.0, update D1): Continue (DCO) and Baseline (DBA) and Quick Dimension
// (QDIM) on the sheet - the dimension strings a shop drawing locates its duct by: grid line to duct to duct, each one a
// linear dimension of its own (sheet.dims), anchored as the Dimension tool anchors (plandims.js: on a duct plan they follow
// the duct).
//
//   continueTool(app, { baseline }) - from the last linear dimension made (or one picked): each point picked after it is
//     dimensioned from the one before on the same dimension line (Continue), or from the first one, each a step further
//     out (Baseline); a distance across parallel lines goes on to the next parallel line. Esc ends.
//   quickDimTool(app) - a box across a duct plan: its grid lines and duct center lines square to the box's long way,
//     dimensioned one to the next in a string where you click (one undo step).
import { toast } from '../ui/dom.js';
import { did, measureDim, dimDisplay, inferOrient } from './model.js';
import { layoutDim } from './render.js';
import { foot, quickRefs, tAlong, anchorLine } from './plandims.js';
import { placeOn, quickChain, quickDimRecords } from './annotops.js';
import { dimPreviewColor } from './sheetcue.js';

const ws = (app) => app.drawingWs;
// how far apart Baseline's dimension lines are (paper inches): 3/8"
const BASE_STEP = 0.375;

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** The sheet's linear dimension under paper point q (the sheet's own record), or null. */
export function dimAt(w, q) {
  let best = null, bd = w.tolPaper * 1.5;
  for (const pd of w.model?.dims || []) {
    if (pd.kind !== 'linear') continue;
    const L = layoutDim(pd);
    for (const sg of L?.segments || []) {
      const d = segDist(q, [sg.p[0], sg.p[1]], [sg.p[2], sg.p[3]]);
      if (d < bd) { bd = d; best = pd.id; }
    }
  }
  const it = best ? w.item(best) : null;
  return it?.kind === 'dim' ? it.obj : null;
}

/** An anchor's copy standing on the same thing at point p (a duct's: its place along the duct worked out again). */
function sameRef(an, p, job) {
  const c = JSON.parse(JSON.stringify(an || {}));
  c.p = [p[0], p[1]];
  if (c.duct) { const L = anchorLine(c, job); if (L) c.duct.t = Math.max(0, Math.min(1, tAlong(p, L))); }
  return c;
}

/** A line square to a dimension's way (parallel to the lines a distance across measures between), within a degree. */
function squareTo(dm, [a, b]) {
  const v = [dm.b.p[0] - dm.a.p[0], dm.b.p[1] - dm.a.p[1]], u = [b[0] - a[0], b[1] - a[1]];
  const lv = Math.hypot(...v), lu = Math.hypot(...u);
  if (!(lv > 1e-9) || !(lu > 1e-9)) return false;
  return Math.abs((v[0] * u[0] + v[1] * u[1]) / (lv * lu)) <= Math.sin(Math.PI / 180);
}

/** The paper geometry of a sheet dimension: { X, v, pa, pb, at } or null. */
function paperOf(w, dm) {
  const X = w.xfs.get(dm.view), v = w.item(dm.view)?.obj;
  if (!X || !v || !dm.a?.p || !dm.b?.p) return null;
  return { X, v, pa: X.P(dm.a.p), pb: X.P(dm.b.p), at: [v.at[0] + dm.off[0], v.at[1] + dm.off[1]] };
}

/** Continue (DCO) / Baseline (DBA): see the header. */
export function continueTool(app, { baseline = false } = {}) {
  const w = ws(app);
  if (!w?.drawing) return;
  const name = baseline ? 'Baseline' : 'Continue';
  const st = { base: null, prev: null, count: 0 };
  let snap = null, cursor = null;
  const lastDim = w.lastDimId ? w.item(w.lastDimId)?.obj : null;
  const ask = () => w.hint(st.base ? `${name}: select the next ${st.base.par ? 'parallel line' : 'point'} (Esc ends)` : `${name}: select a linear dimension to go on from`);
  const start = (dm) => { st.base = dm; st.prev = dm; st.count = 0; ask(); };
  if (lastDim?.kind === 'linear' && w.sheet.dims.includes(lastDim)) start(lastDim);
  /** The dimension the next pick makes (its record and its paper preview), or null. */
  const next = (s) => {
    const from = baseline ? st.base : st.prev;
    const ref = paperOf(w, from);
    if (!ref || !s || s.view !== from.view) return null;
    const X = ref.X;
    let a, b, an, bn;
    const job = w.app.takeoffWs?.job || null;
    if (from.par) {
      if (s.type !== 'line' || !squareTo(st.base, [s.a, s.b])) return null;
      // (the line before: where the last dimension ended on it; Baseline: the first line, where the string began)
      a = baseline ? from.a.p : from.b.p;
      b = foot(a, [s.a, s.b]);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) return null;
      an = sameRef(baseline ? from.a : from.b, a, job);
      bn = { p: b, ...(s.ref?.duct ? { duct: { ...s.ref.duct, side: s.ref.duct.side || 0, t: Math.max(0, Math.min(1, tAlong(b, [s.a, s.b]))) } } : s.ref?.g ? { g: s.ref.g, line: [[...s.a], [...s.b]] } : { line: [[...s.a], [...s.b]] }) };
    } else {
      if (s.type !== 'point') return null;
      a = baseline ? from.a.p : from.b.p;
      b = s.p;
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-9) return null;
      an = sameRef(baseline ? from.a : from.b, a, job);
      bn = null; // (made from the snap when placed: w.anchorFor)
    }
    const pa = X.P(a), pb = X.P(b);
    const at = placeOn(ref, from.orient, pa, pb, baseline ? BASE_STEP * (st.count + 1) : 0);
    const val = measureDim({ kind: 'linear', orient: from.orient }, { a, b });
    const pv = { kind: 'linear', orient: from.orient, a: pa, b: pb, at, text: dimDisplay({ kind: 'linear' }, val, w.drawing.style) };
    return { a, b, an, bn, at, pv, ref };
  };
  w.startTool({
    id: baseline ? 'dw.dimBaseline' : 'dw.dimContinue', hint: '',
    move: (q) => {
      cursor = q;
      snap = st.base ? w.snapAt(q, { kinds: st.base.par ? new Set(['line']) : new Set(['point']), view: st.base.view }) : null;
    },
    down: async (q) => {
      if (!st.base) {
        const dm = dimAt(w, q);
        if (!dm) { toast('Pick a linear dimension', 'info', 1800); return; }
        start(dm);
        w.renderOverlay();
        return;
      }
      const n = next(snap);
      if (!n) { toast(st.base.par ? 'Pick a line parallel to the dimension\'s' : 'Pick a point', 'info', 1800); return; }
      const bn = n.bn || await w.anchorFor(snap);
      const dm = { id: did('d'), kind: 'linear', ...(st.base.par ? { par: true } : {}), view: st.base.view, orient: st.base.orient, a: n.an, b: bn, off: [n.at[0] - n.ref.v.at[0], n.at[1] - n.ref.v.at[1]] };
      await w.edit(`${name} Dimension`, (d, s) => { s.dims.push(dm); }, { recompute: false });
      w.lastDimId = dm.id;
      st.prev = dm;
      st.count++;
      snap = null;
      ask();
    },
    overlay: () => {
      let s = snap ? w.snapMarkup(snap) : '';
      if (st.base) {
        const n = next(snap);
        if (n) s += w.dimMarkup(n.pv, dimPreviewColor(n.pv));
      }
      return s;
    },
    escape: () => false,
  });
  ask();
}

/** Quick Dimension (QDIM): see the header. */
export function quickDimTool(app) {
  const w = ws(app);
  if (!w?.drawing) return;
  const st = { c0: null, c1: null, view: null, refs: null, dir: null, mid: null };
  let cursor = null;
  const reset = () => { st.c0 = st.c1 = st.view = st.refs = st.dir = st.mid = null; w.hint('Quick Dimension: drag a box across a duct plan\'s grid lines and duct (click its two corners)'); };
  /** The plan view under paper point q (its sheet view), or null. */
  const viewAt = (q) => {
    for (const v of w.sheet.views) {
      if (v.type !== 'plan') continue;
      const X = w.xfs.get(v.id), d = w.viewData?.get(v.id);
      if (!X || !d?.plan || !Array.isArray(d.bbox)) continue;
      const u = X.U(q), b = d.bbox;
      if (u[0] >= b[0] && u[0] <= b[2] && u[1] >= b[1] && u[1] <= b[3]) return v;
    }
    return null;
  };
  /** The string's dimensions where it is placed at paper point q: [{ a, b, pa, pb, at, ra, rb }]. */
  const chain = (q) => quickChain(st.refs, st.mid, st.dir, w.xfs.get(st.view), q);
  w.startTool({
    id: 'dw.quickDim', hint: '',
    move: (q) => { cursor = q; },
    down: async (q) => {
      if (!st.c0) {
        const v = viewAt(q);
        if (!v) { toast('Start the box on a duct plan', 'info', 1800); return; }
        st.c0 = q; st.view = v.id;
        w.hint('Quick Dimension: click the box\'s other corner');
        return;
      }
      if (!st.refs) {
        const X = w.xfs.get(st.view);
        const u0 = X.U(st.c0), u1 = X.U(q);
        const box = [Math.min(u0[0], u1[0]), Math.min(u0[1], u1[1]), Math.max(u0[0], u1[0]), Math.max(u0[1], u1[1])];
        st.dir = box[2] - box[0] >= box[3] - box[1] ? 'x' : 'y';
        st.mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
        // the grid lines and the duct's center lines of the view (its walls are no locating line)
        const cands = (w.snaps?.lines || []).filter((l) => l.view === st.view && (l.kind === 'grid' || (l.kind === 'duct' && !l.ref?.duct?.side))).map((l) => ({ a: l.a, b: l.b, ref: l.ref, kind: l.kind }));
        const refs = quickRefs(cands, box, st.dir);
        if (refs.length < 2) { toast('The box must cross two grid lines or duct center lines at least, square to its long way', 'info', 3500); reset(); return; }
        st.refs = refs;
        st.c1 = q;
        w.hint(`Quick Dimension: ${refs.length} lines - click where the string goes (Esc to start again)`);
        return;
      }
      const list = chain(q);
      const v = w.item(st.view)?.obj;
      if (!list.length || !v) return;
      const made = quickDimRecords(v, list, w.app.takeoffWs?.job || null);
      await w.edit('Quick Dimension', (d, s) => { s.dims.push(...made); }, { recompute: false });
      w.lastDimId = made.at(-1)?.id || w.lastDimId;
      toast(`${made.length} dimension${made.length === 1 ? '' : 's'}`, 'ok', 1500);
      reset();
    },
    overlay: () => {
      const k = 1 / (96 * w.zoom);
      let s = '';
      if (st.c0 && !st.refs && cursor) {
        const x0 = Math.min(st.c0[0], cursor[0]), y0 = Math.min(st.c0[1], cursor[1]);
        s += `<rect x="${x0}" y="${y0}" width="${Math.abs(cursor[0] - st.c0[0])}" height="${Math.abs(cursor[1] - st.c0[1])}" fill="rgba(31,122,192,.08)" stroke="#1f7ac0" stroke-width="${k}" stroke-dasharray="${4 * k} ${3 * k}"/>`;
      }
      if (st.refs && cursor) {
        const X = w.xfs.get(st.view);
        for (const r of st.refs) s += w.snapMarkup({ type: 'line', view: st.view, qa: X.P(r.a), qb: X.P(r.b) });
        for (const c of chain(cursor)) {
          const val = measureDim({ kind: 'linear', orient: c.orient }, { a: c.a, b: c.b });
          { const pv = { kind: 'linear', orient: c.orient, a: c.pa, b: c.pb, at: c.at, text: dimDisplay({ kind: 'linear' }, val, w.drawing.style) }; s += w.dimMarkup(pv, dimPreviewColor(pv)); }
        }
      }
      return s;
    },
    escape: () => { if (st.c0) { reset(); return true; } return false; },
  });
  reset();
}
