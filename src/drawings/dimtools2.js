// DRAWING's dimensions of update D4 (0.80.0): Ordinate Dimension (DOR), Arc Length, Dimension Space, Dimension Break
// and Jogged Linear (DJL) on the sheet. Each makes
// sheet dimensions (sheet.dims) or changes them, one undo step each; on a duct plan they stand on the duct (plandims.js) and
// follow it.
//
//   ordinateTool(app)  the origin (its 0 where you click), then each point: its distance across (X) or up and down (Y)
//                      from the origin at the end of a leader, the words lined up (or each where you click)
//   arcLenTool(app)    a radius elbow's center line, throat or heel on a duct plan, or a drafting arc - all of it or a
//                      part - and its length along the arc, the arc mark before the words or over them
//   dimSpaceTool(app)  a base dimension, and the ones parallel to it (or about the same center) spaced out from it evenly,
//                      or lined up with it
//   dimBreakTool(app)  Auto: gaps where other lines and words cross a dimension's lines (they follow what moves); Manual:
//                      two points of your own on one of its lines; Remove: none again
//   jogTool(app)       a jog in a linear dimension's line where you click (its length is not drawn to scale)
//   spaceMoves(base, list, step) -> [{ id, at }]   (pure) where Dimension Space puts each paper dimension's text point
//   pickDim(w, q, test?) -> paper dimension | null  the sheet's dimension under a paper point (its lines, arcs or words)
//   arcsOf(w) -> [{ view, X, arc, a, paper }]       the arcs an arc length can measure on the sheet now
import { toast } from '../ui/dom.js';
import { CommandDialog } from '../ui/dialog.js';
import { did, measureDim, dimDisplay } from './model.js';
import { layoutDim } from './render.js';
import { ductArcs } from './plandims.js';
import { breakable, BREAK_SIZE } from './dimbreak.js';
import { draftElems, frameOf, paperFrame } from './draft.js';

const ws = (app) => app.drawingWs;
const TAU = Math.PI * 2;
const norm = (a) => ((a % TAU) + TAU) % TAU;
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
// Dimension Space's Auto: Baseline's step (dimtools.js BASE_STEP, 3/8")
export const SPACE_AUTO = 0.375;

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
/** Where p falls along a segment: its fraction (0 its start, 1 its end), not clamped. */
function fracOn(p, s) {
  const dx = s[2] - s[0], dy = s[3] - s[1], L2 = dx * dx + dy * dy;
  return L2 ? ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / L2 : 0;
}
/** How far p is from a paper arc {c, r, a0, a1} (a1 > a0). */
function arcDist(p, ac) {
  const ang = Math.atan2(p[1] - ac.c[1], p[0] - ac.c[0]);
  if (norm(ang - ac.a0) <= ac.a1 - ac.a0 + 1e-9) return Math.abs(Math.hypot(p[0] - ac.c[0], p[1] - ac.c[1]) - ac.r);
  const e = (a) => [ac.c[0] + ac.r * Math.cos(a), ac.c[1] + ac.r * Math.sin(a)];
  return Math.min(Math.hypot(...[0, 1].map((k) => p[k] - e(ac.a0)[k])), Math.hypot(...[0, 1].map((k) => p[k] - e(ac.a1)[k])));
}
/** Is p inside a text box (flat corners, 4 points)? */
function inCorners(p, f) {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const xi = f[2 * i], yi = f[2 * i + 1], xj = f[2 * j], yj = f[2 * j + 1];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The sheet's dimension under paper point q - its lines, arcs or words - that passes `test` (the built one), or null. */
export function pickDim(w, q, test = null) {
  let best = null, bd = w.tolPaper * 1.5;
  for (const pd of w.model?.dims || []) {
    if (test && !test(pd)) continue;
    const L = layoutDim(pd);
    if (!L) continue;
    let d = Infinity;
    for (const sg of L.segments || []) d = Math.min(d, segDist(q, [sg.p[0], sg.p[1]], [sg.p[2], sg.p[3]]));
    for (const ac of [L.arc, ...(L.arcExt || [])]) if (ac) d = Math.min(d, arcDist(q, ac));
    for (const t of [L.text, L.text2]) if (t?.corners && inCorners(q, t.corners)) d = 0;
    if (d < bd) { bd = d; best = pd; }
  }
  return best;
}

/** A dimension of the sheet by id (the sheet's own record). */
const sheetDim = (w, id) => { const it = w.item(id); return it?.kind === 'dim' ? it.obj : null; };

/** A dialog's list or box gives the keys back to the sheet once changed (Enter, Esc, the tool's own keys). */
function blurInputs() {
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'SELECT' || (ae.tagName === 'INPUT' && (ae.type === 'checkbox' || ae.type === 'radio')))) ae.blur();
}

// ===================================================================================================== Ordinate Dimension

/** A snap for an ordinate: a point, or the point under the pointer on a line (a duct's: it stands on the duct). */
function ordSnap(w, q, view) {
  const s = w.snapAt(q, { kinds: new Set(['point', 'line']), view });
  if (!s) return null;
  if (s.type === 'point') return s;
  if (s.type !== 'line') return null;
  const X = w.xfs.get(s.view);
  if (!X) return null;
  const u = X.U(q), a = s.a, b = s.b;
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((u[0] - a[0]) * dx + (u[1] - a[1]) * dy) / L2)) : 0;
  const p = [a[0] + dx * t, a[1] + dy * t];
  return { type: 'point', view: s.view, p, q: X.P(p), ref: s.ref || null, a, b, kind: s.kind, onLine: true };
}

/** Ordinate Dimension (see the header). Esc: back a step; on the origin, ends. */
export function ordinateTool(app) {
  const w = ws(app);
  if (!w?.sheet) return;
  const P = (w.ordPrefs ||= { axis: 'auto', line: true, zero: true });
  // stage: 'origin' -> ('zero') -> 'point' -> ('at') -> 'point' ...
  const st = { stage: 'origin', o: null, oAn: null, view: null, axis: null, lineAt: null, a: null };
  let snap = null, cursor = null;
  const hints = {
    origin: 'Ordinate Dimension: click the origin (its 0)',
    zero: 'Ordinate Dimension: click where the origin\'s 0 goes (up or down for across, X; to a side for up and down, Y)',
    point: 'Ordinate Dimension: click a point to dimension from the origin (Esc: a new origin)',
    at: 'Ordinate Dimension: click where its words go',
  };
  const hintNow = () => w.hint(hints[st.stage]);
  const dlg = new CommandDialog(app, {
    title: 'ORDINATE DIMENSION', icon: 'dw-ordinate', okLabel: 'Done',
    onOK: () => { w.endTool(); return true; },
    onCancel: () => w.endTool(),
  });
  const ax = dlg.seg('axis', 'Measure', [{ value: 'auto', label: 'By the Leader' }, { value: 'x', label: 'Across (X)' }, { value: 'y', label: 'Up and Down (Y)' }], P.axis);
  const line = dlg.check('line', 'Line Up the Words', P.line);
  const zero = dlg.check('zero', 'Show 0 at the Origin', P.zero);
  dlg.info('Each one is its distance from the origin. By the Leader: a leader up or down measures across (X), one to a side measures up and down (Y). Lined up, each point after the first is one click.');
  dlg.onChange(() => {
    P.axis = ax.value; P.line = line.value; P.zero = zero.value;
    if (P.axis !== 'auto') st.axis = P.axis;
    if (!P.line) st.lineAt = null;
    w.renderOverlay();
    blurInputs();
  });
  const X = () => w.xfs.get(st.view);
  /** The way it measures for a leader from paper point p to `at`. */
  const axisFor = (p, at) => (st.axis || (P.axis !== 'auto' ? P.axis : (Math.abs(at[1] - p[1]) >= Math.abs(at[0] - p[0]) ? 'x' : 'y')));
  /** Where a point's words go when they are lined up. */
  const linedAt = (pq) => (st.axis === 'y' ? [st.lineAt, pq[1]] : [pq[0], st.lineAt]);
  const lined = () => P.line && st.lineAt != null && st.axis;
  /** The paper dimension for a point (view coords) with its words at `at`. */
  const paperDim = (a, at) => {
    const x = X();
    if (!x || !st.o) return null;
    const pq = x.P(a), axis = axisFor(pq, at);
    const val = measureDim({ kind: 'ordinate', axis }, { a, o: st.o.p });
    return { kind: 'ordinate', p: pq, o: x.P(st.o.p), axis, at, text: dimDisplay({ kind: 'ordinate' }, val, w.drawing.style) };
  };
  const make = async (s, at) => {
    const v = w.item(st.view)?.obj;
    const x = X();
    if (!v || !x) return;
    const axis = axisFor(x.P(s.p), at);
    const a = s === st.o ? JSON.parse(JSON.stringify(st.oAn)) : await w.anchorFor(s);
    const dm = { id: did('d'), kind: 'ordinate', view: st.view, axis, o: JSON.parse(JSON.stringify(st.oAn)), a, off: [at[0] - v.at[0], at[1] - v.at[1]] };
    await w.edit('Ordinate Dimension', (d, sheet) => { sheet.dims.push(dm); }, { recompute: false });
    w.lastDimId = dm.id;
    // the first one says the way for the rest, and where their words line up
    if (!st.axis) st.axis = axis;
    if (P.line && st.lineAt == null) st.lineAt = axis === 'y' ? at[0] : at[1];
  };
  const tool = {
    id: 'dw.dimOrdinate', hint: hints.origin,
    move(q) { cursor = q; snap = st.stage === 'origin' || st.stage === 'point' ? ordSnap(w, q, st.view) : null; },
    down() {},
    async up(q) {
      if (st.stage === 'origin') {
        if (!snap) { toast('Click a point or a line on a view', 'info', 1800); return; }
        st.o = snap; st.view = snap.view; st.oAn = await w.anchorFor(snap);
        st.axis = P.axis !== 'auto' ? P.axis : null; st.lineAt = null;
        st.stage = P.zero ? 'zero' : 'point';
        snap = null; hintNow();
        return;
      }
      if (st.stage === 'zero') { await make(st.o, q); st.stage = 'point'; hintNow(); return; }
      if (st.stage === 'point') {
        if (!snap) return;
        if (lined()) { await make(snap, linedAt(X().P(snap.p))); snap = null; return; }
        st.a = snap; st.stage = 'at'; snap = null; hintNow();
        return;
      }
      if (st.stage === 'at') { await make(st.a, q); st.a = null; st.stage = 'point'; hintNow(); }
    },
    escape() {
      if (st.stage === 'at') { st.a = null; st.stage = 'point'; hintNow(); return true; }
      if (st.stage !== 'origin') { Object.assign(st, { stage: 'origin', o: null, oAn: null, view: null, axis: null, lineAt: null }); hintNow(); return true; }
      return false;
    },
    key(e) { if (e.key === 'Enter') { w.endTool(); dlg.close(true); return true; } return false; },
    overlay() {
      let s = snap ? w.snapMarkup(snap) : '';
      if (st.o) s += w.snapMarkup({ ...st.o, type: 'point' });
      if (!cursor) return s;
      const x = X();
      if (st.stage === 'zero') { const pv = paperDim(st.o.p, cursor); if (pv) s += w.dimMarkup(pv); }
      else if (st.stage === 'point' && snap && x) { const pv = paperDim(snap.p, lined() ? linedAt(x.P(snap.p)) : [x.P(snap.p)[0], x.P(snap.p)[1] - 0.5]); if (pv) s += w.dimMarkup(pv); }
      else if (st.stage === 'at' && st.a) { const pv = paperDim(st.a.p, cursor); if (pv) s += w.dimMarkup(pv); }
      return s;
    },
    cancel() { dlg.close(true); },
  };
  w.startTool(tool);
  hintNow();
}

// ===================================================================================================== Arc Length

/**
 * The arcs an arc length can measure on the sheet now (worked out again when the sheet is): each duct plan's level radius
 * elbows - center line, throat and heel (plandims.js ductArcs) - and the drafting's arcs. { view (null: the bare paper),
 * X (its frame), arc {c, r, a0, da} (view coords, y up), a (what it stands on: an elbow's run point and side, or the
 * drafting and its arc's number), paper {c, r, a0, a1} (a1 > a0), words }.
 */
export function arcsOf(w) {
  if (w._arcs?.snaps === w.snaps && w._arcs.sheet === w.sheet) return w._arcs.list;
  const list = [];
  const toPaper = (X, A) => {
    const c = X.P(A.c), r = A.r * X.s, a0 = 0 - A.a0, da = 0 - A.da;
    return da >= 0 ? { c, r, a0, a1: a0 + da } : { c, r, a0: a0 + da, a1: a0 };
  };
  const P = w.engine?.planOfTakeoff?.();
  const job = w.app.takeoffWs?.job || P?.job;
  const shown = w.tempOf?.() ? new Set((w.ductTargets?.() || []).map((t) => t.key)) : null;
  for (const v of w.sheet?.views || []) {
    if (v.type !== 'plan' || !P?.model || !job) continue;
    const X = w.xfs.get(v.id), data = w.viewData?.get(v.id);
    if (!X || !data?.plan) continue;
    for (const A of ductArcs(job, P.model.pieces, Array.isArray(data.bbox) ? data.bbox : null)) {
      if (shown && !shown.has(`run:${A.ref.vtx.run}`)) continue;
      const words = `${A.ref.vtx.run} ${A.ref.side === 'in' ? 'elbow throat' : A.ref.side === 'out' ? 'elbow heel' : 'elbow center line'}`;
      list.push({ view: v.id, X, arc: { c: A.c, r: A.r, a0: A.a0, da: A.da }, a: A.ref, paper: toPaper(X, A), words });
    }
  }
  for (const d of w.sheet?.drafts || []) {
    const X = frameOf(d, w.xfs);
    if (!X) continue;
    let els = [];
    try { els = draftElems(d); } catch { els = []; }
    els.forEach((el, ei) => {
      if (el.t !== 'arc' || !(el.r > 0)) return;
      const arc = { c: [el.c[0], el.c[1]], r: el.r, a0: el.a0, da: el.da };
      list.push({ view: d.view || null, X, arc, a: { draft: d.id, ei }, paper: toPaper(X, arc), words: 'Drafting arc' });
    });
  }
  w._arcs = { snaps: w.snaps, sheet: w.sheet, list };
  return list;
}

/** Where a paper point falls along an arc: its fraction from a0 to a0 + da (view coords' arc, through its frame). */
function arcFrac(A, q) {
  const c = A.X.P(A.arc.c), ang = Math.atan2(q[1] - c[1], q[0] - c[0]);
  const a0 = 0 - A.arc.a0, da = 0 - A.arc.da; // on the paper
  const t = da >= 0 ? norm(ang - a0) / da : norm(a0 - ang) / -da;
  if (t <= 1) return t;
  // past its ends: the nearer one
  return norm(ang - (a0 + da / 2)) < Math.PI ? (da >= 0 ? 1 : 0) : (da >= 0 ? 0 : 1);
}

/** Arc Length (see the header). Esc: back a step; with nothing picked, ends. */
export function arcLenTool(app) {
  const w = ws(app);
  if (!w?.sheet) return;
  const P = (w.arcPrefs ||= { sym: 'before', part: false });
  const st = { stage: 'pick', A: null, t0: 0, t1: 1 };
  let hover = null, cursor = null;
  const hints = {
    pick: 'Arc Length: click an arc - a radius elbow\'s center line, throat or heel, or a drafting arc',
    from: 'Arc Length: click where the part measured starts on the arc',
    to: 'Arc Length: click where it ends',
    place: 'Arc Length: click where the dimension goes (Esc: another arc)',
  };
  const hintNow = () => w.hint(hints[st.stage]);
  const dlg = new CommandDialog(app, {
    title: 'ARC LENGTH', icon: 'dw-dim-arc', okLabel: 'Done',
    onOK: () => { w.endTool(); return true; },
    onCancel: () => w.endTool(),
  });
  const sym = dlg.seg('sym', 'Arc Length Symbol', [{ value: 'before', label: 'Before' }, { value: 'above', label: 'Above' }, { value: 'none', label: 'None' }], P.sym);
  const part = dlg.check('part', 'Part of the Arc', P.part);
  dlg.info('On a duct plan it follows the elbow when the duct is resized or moved. Part of the Arc: two more clicks on the arc for where the part starts and ends.');
  dlg.onChange(() => { P.sym = sym.value; P.part = part.value; w.renderOverlay(); blurInputs(); });
  const near = (q) => {
    let best = null, bd = w.tolPaper * 1.2;
    for (const A of arcsOf(w)) { const d = arcDist(q, A.paper); if (d < bd) { bd = d; best = A; } }
    return best;
  };
  /** The paper dimension of the arc (or its part) picked, its words at `at`. */
  const paperDim = (A, at, t0 = st.t0, t1 = st.t1) => {
    const lo = Math.min(t0, t1), hi = Math.max(t0, t1);
    const arc = { c: A.arc.c, r: A.arc.r, a0: A.arc.a0 + A.arc.da * lo, da: A.arc.da * (hi - lo) };
    const val = measureDim({ kind: 'arclen' }, { arc });
    return { kind: 'arclen', arc: { c: A.X.P(arc.c), r: arc.r * A.X.s, a0: 0 - arc.a0, da: 0 - arc.da }, at, sym: P.sym, text: dimDisplay({ kind: 'arclen' }, val, w.drawing.style) };
  };
  const arcMarkup = (A) => {
    const k = 1 / (96 * w.zoom), a = A.paper;
    const p0 = [a.c[0] + a.r * Math.cos(a.a0), a.c[1] + a.r * Math.sin(a.a0)], p1 = [a.c[0] + a.r * Math.cos(a.a1), a.c[1] + a.r * Math.sin(a.a1)];
    return `<path d="M${f4(p0[0])} ${f4(p0[1])}A${f4(a.r)} ${f4(a.r)} 0 ${a.a1 - a.a0 > Math.PI ? 1 : 0} 1 ${f4(p1[0])} ${f4(p1[1])}" fill="none" stroke="#e05a00" stroke-width="${f4(3 * k)}" stroke-opacity="0.6"/>`;
  };
  const make = async (q) => {
    const A = st.A;
    const v = A.view ? w.item(A.view)?.obj : null;
    if (A.view && !v) return;
    const at0 = v ? v.at : [0, 0];
    const lo = Math.min(st.t0, st.t1), hi = Math.max(st.t0, st.t1);
    const dm = {
      id: did('d'), kind: 'arclen', view: A.view, arc: JSON.parse(JSON.stringify(A.arc)), a: JSON.parse(JSON.stringify(A.a)),
      ...(hi - lo < 1 - 1e-9 ? { part: [lo, hi] } : {}), sym: P.sym, off: [q[0] - at0[0], q[1] - at0[1]],
    };
    await w.edit('Arc Length', (d, sheet) => { sheet.dims.push(dm); }, { recompute: false });
    w.lastDimId = dm.id;
  };
  const tool = {
    id: 'dw.dimArc', hint: hints.pick,
    move(q) { cursor = q; hover = st.stage === 'pick' ? near(q) : null; },
    down() {},
    async up(q) {
      if (st.stage === 'pick') {
        const A = near(q);
        if (!A) { toast('Click an arc: a radius elbow on a duct plan, or a drafting arc (a mitered elbow has none)', 'info', 2500); return; }
        st.A = A; st.t0 = 0; st.t1 = 1;
        st.stage = P.part ? 'from' : 'place';
        hover = null; hintNow();
        return;
      }
      if (st.stage === 'from') { st.t0 = arcFrac(st.A, q); st.t1 = st.t0; st.stage = 'to'; hintNow(); return; }
      if (st.stage === 'to') {
        st.t1 = arcFrac(st.A, q);
        if (Math.abs(st.t1 - st.t0) < 1e-3) { toast('Click a second point farther along the arc', 'info', 1800); return; }
        st.stage = 'place'; hintNow();
        return;
      }
      if (st.stage === 'place') { await make(q); Object.assign(st, { stage: 'pick', A: null, t0: 0, t1: 1 }); hintNow(); }
    },
    escape() {
      if (st.stage !== 'pick') { Object.assign(st, { stage: 'pick', A: null, t0: 0, t1: 1 }); hintNow(); return true; }
      return false;
    },
    overlay() {
      let s = '';
      if (hover) s += arcMarkup(hover);
      if (st.A) s += arcMarkup(st.A);
      if (!cursor || !st.A) return s;
      if (st.stage === 'to') { const pv = paperDim(st.A, [cursor[0], cursor[1]], st.t0, arcFrac(st.A, cursor)); if (pv && Math.abs(pv.arc.da) > 1e-6) s += w.dimMarkup({ ...pv, at: [pv.arc.c[0] + (pv.arc.r + 0.375) * Math.cos(pv.arc.a0 + pv.arc.da / 2), pv.arc.c[1] + (pv.arc.r + 0.375) * Math.sin(pv.arc.a0 + pv.arc.da / 2)] }); }
      if (st.stage === 'place') { const pv = paperDim(st.A, cursor); if (pv) s += w.dimMarkup(pv); }
      return s;
    },
    cancel() { dlg.close(true); },
  };
  w.startTool(tool);
  hintNow();
}

// ===================================================================================================== Dimension Space

/** A paper dimension's way across its dimension line (linear) or its center (angular, arc length), for spacing. */
function spaceKey(pd) {
  if (pd.kind === 'linear') {
    let n;
    if (pd.orient === 'h') n = [0, 1];
    else if (pd.orient === 'v') n = [1, 0];
    else { const d = [pd.b[0] - pd.a[0], pd.b[1] - pd.a[1]], l = Math.hypot(d[0], d[1]); if (!(l > 1e-9)) return null; n = [-d[1] / l, d[0] / l]; }
    return { kind: 'line', n, s: pd.at[0] * n[0] + pd.at[1] * n[1], m: pd.a[0] * n[0] + pd.a[1] * n[1] };
  }
  if (pd.kind === 'angular' || pd.kind === 'arclen') {
    const c = pd.kind === 'angular' ? pd.c : pd.arc?.c;
    if (!c) return null;
    const R = Math.hypot(pd.at[0] - c[0], pd.at[1] - c[1]);
    return { kind: 'round', c, s: R, m: pd.kind === 'arclen' ? Math.abs(pd.arc.r) : 0 };
  }
  return null;
}

/**
 * Where Dimension Space puts the paper dimensions of `list` spaced from `base` (see the header): the linear ones parallel to
 * it - their dimension lines `step` apart out from the base's, each on the side it is on now, in the order they are now
 * (step 0: on the base's line) - and the angular ones and arc lengths about the same center, their arcs the same way.
 * -> [{ id, at }] (the others are left as they are).
 */
export function spaceMoves(base, list, step) {
  const B = spaceKey(base);
  if (!B) return [];
  const same = (pd) => {
    const K = spaceKey(pd);
    if (!K || K.kind !== B.kind || pd.id === base.id) return null;
    if (B.kind === 'line') return Math.abs(K.n[0] * B.n[1] - K.n[1] * B.n[0]) <= Math.sin(Math.PI / 180) ? K : null;
    return Math.hypot(K.c[0] - B.c[0], K.c[1] - B.c[1]) <= 1e-3 ? K : null;
  };
  const sides = new Map([[1, []], [-1, []]]);
  // (a dimension right on the base's line goes out the way the base stands off what it measures)
  const away = Math.sign(B.s - B.m) || 1;
  for (const pd of list) {
    const K = same(pd);
    if (!K) continue;
    // (the same normal the other way round, for a line: read its place along the base's normal)
    const s = B.kind === 'line' ? pd.at[0] * B.n[0] + pd.at[1] * B.n[1] : K.s;
    const d = s - B.s;
    sides.get(Math.sign(d) || away).push({ pd, s, d: Math.abs(d) });
  }
  const out = [];
  for (const [sg, arr] of sides) {
    arr.sort((p, q) => p.d - q.d);
    arr.forEach((x, k) => {
      const want = B.s + sg * (k + 1) * step;
      const pd = x.pd;
      if (B.kind === 'line') {
        const dd = want - x.s;
        out.push({ id: pd.id, at: [pd.at[0] + B.n[0] * dd, pd.at[1] + B.n[1] * dd] });
      } else {
        const c = B.c, u = [pd.at[0] - c[0], pd.at[1] - c[1]], l = Math.hypot(u[0], u[1]) || 1;
        const R = Math.max(0.05, want);
        out.push({ id: pd.id, at: [c[0] + (u[0] / l) * R, c[1] + (u[1] / l) * R] });
      }
    });
  }
  return out.filter((m) => { const pd = list.find((x) => x.id === m.id); return Math.hypot(m.at[0] - pd.at[0], m.at[1] - pd.at[1]) > 1e-9; });
}

const SPACINGS = [
  { value: 'auto', label: 'Auto (3/8", as Baseline)', v: SPACE_AUTO }, { value: '0.25', label: '1/4"', v: 0.25 }, { value: '0.5', label: '1/2"', v: 0.5 },
  { value: '0.625', label: '5/8"', v: 0.625 }, { value: '0.75', label: '3/4"', v: 0.75 }, { value: '1', label: '1"', v: 1 },
  { value: '0', label: 'In line with the base (0)', v: 0 },
];
const spaceable = (pd) => pd.kind === 'linear' || pd.kind === 'angular' || pd.kind === 'arclen';

/** Dimension Space (see the header). With two or more picked: click the base among them. Else: the base, then the rest. */
export function dimSpaceTool(app) {
  const w = ws(app);
  if (!w?.sheet) return;
  const P = (w.spacePrefs ||= { step: 'auto' });
  const picked = [...w.sel].map((id) => (w.model?.dims || []).find((d) => d.id === id)).filter((pd) => pd && spaceable(pd));
  const st = { base: null, list: picked.length >= 2 ? picked : [] };
  const fromPick = picked.length >= 2;
  let hover = null;
  const hintNow = () => w.hint(!st.base ? (fromPick ? 'Dimension Space: click the base dimension among those picked' : 'Dimension Space: click the base dimension')
    : 'Dimension Space: click the dimensions to space (again to leave one out), then Enter or Space Them');
  const stepOf = () => (SPACINGS.find((x) => x.value === P.step) || SPACINGS[0]).v;
  const apply = async () => {
    if (!st.base) { toast('Click the base dimension first', 'info', 1800); return false; }
    const moves = spaceMoves(st.base, st.list, stepOf());
    const others = st.list.filter((pd) => pd.id !== st.base.id);
    if (!others.length) { toast('Click the dimensions to space from the base', 'info', 2000); return false; }
    if (!moves.length) {
      toast(others.some((pd) => spaceMoves(st.base, [pd], stepOf()).length || spaceKey(pd)?.kind === spaceKey(st.base)?.kind) ? 'They are spaced already' : 'None of them is parallel to the base', 'info', 2200);
      return false;
    }
    await w.edit('Dimension Space', () => {
      for (const m of moves) {
        const dm = sheetDim(w, m.id), pd = st.list.find((x) => x.id === m.id);
        if (!dm || !pd) continue;
        dm.off = [dm.off[0] + (m.at[0] - pd.at[0]), dm.off[1] + (m.at[1] - pd.at[1])];
      }
    }, { recompute: false });
    const left = others.length - moves.length;
    toast(`${moves.length} spaced${left > 0 ? `; ${left} not parallel to the base or already in place` : ''}`, 'ok', 2000);
    return true;
  };
  const dlg = new CommandDialog(app, {
    title: 'DIMENSION SPACE', icon: 'dw-dim-space', okLabel: 'Space Them',
    onOK: () => { apply().then((done) => { if (done) w.endTool(); }); return false; },
    onCancel: () => w.endTool(),
  });
  const step = dlg.dropdown('step', 'Spacing', SPACINGS.map((x) => ({ value: x.value, label: x.label })), P.step);
  dlg.info('Linear dimensions parallel to the base, and angles or arc lengths about the same center, go out from it evenly, each on its side, in their order. 0 lines them up with the base.');
  dlg.onChange(() => { P.step = step.value; w.renderOverlay(); blurInputs(); });
  const tool = {
    id: 'dw.dimSpace', hint: '',
    move(q) { hover = pickDim(w, q, spaceable); },
    down() {},
    async up(q) {
      const pd = pickDim(w, q, spaceable);
      if (!pd) return;
      if (!st.base) {
        if (fromPick && !st.list.some((x) => x.id === pd.id)) { toast('Click one of the dimensions picked', 'info', 1800); return; }
        st.base = pd;
        if (fromPick) { if (await apply()) { w.endTool(); dlg.close(true); } return; }
        hintNow();
        return;
      }
      if (pd.id === st.base.id) return;
      const i = st.list.findIndex((x) => x.id === pd.id);
      if (i >= 0) st.list.splice(i, 1); else st.list.push(pd);
      w.renderOverlay();
    },
    escape() { if (st.base && !fromPick) { st.base = null; st.list = []; hintNow(); return true; } return false; },
    key(e) { if (e.key === 'Enter') { apply().then((done) => { if (done) { w.endTool(); dlg.close(true); } }); return true; } return false; },
    overlay() {
      let s = '';
      for (const pd of st.list) if (!st.base || pd.id !== st.base.id) s += w.dimMarkup(pd, '#1f7ac0');
      if (st.base) s += w.dimMarkup(st.base, '#e05a00');
      if (hover && hover.id !== st.base?.id) s += w.dimMarkup(hover, '#2f8fd8');
      if (st.base && st.list.length) for (const m of spaceMoves(st.base, st.list, stepOf())) { const pd = st.list.find((x) => x.id === m.id); if (pd) s += w.dimMarkup({ ...pd, at: m.at }, '#7fb4e0'); }
      return s;
    },
    cancel() { dlg.close(true); },
  };
  w.startTool(tool);
  hintNow();
}

// ===================================================================================================== Dimension Break

const BREAK_SIZES = [
  { value: '0.0625', label: '1/16"' }, { value: '0.09375', label: '3/32"' }, { value: '0.125', label: '1/8"' }, { value: '0.1875', label: '3/16"' }, { value: '0.25', label: '1/4"' },
];
const breakableDim = (pd) => pd.kind === 'linear' || pd.kind === 'angular' || pd.kind === 'arclen' || pd.kind === 'ordinate';

/** A dimension's breakable line under paper point q: { pd, role, i, t } (its line as laid out without breaks), or null. */
function lineAt(w, q, only = null) {
  let best = null, bd = w.tolPaper * 1.5;
  for (const pd of w.model?.dims || []) {
    if (!breakableDim(pd) || (only && pd.id !== only)) continue;
    const L = layoutDim({ ...pd, gaps: undefined });
    for (const b of breakable(L)) {
      const d = segDist(q, [b.s[0], b.s[1]], [b.s[2], b.s[3]]);
      if (d < bd) { bd = d; best = { pd, role: b.role, i: b.i, s: b.s, t: Math.max(0, Math.min(1, fracOn(q, b.s))) }; }
    }
  }
  return best;
}

/** Dimension Break (see the header). With dimensions picked, Auto and Remove act on them at once. */
export function dimBreakTool(app) {
  const w = ws(app);
  if (!w?.sheet) return;
  const P = (w.breakPrefs ||= { mode: 'auto', size: '0.125' });
  const st = { first: null };
  let hover = null, cursor = null;
  const hintNow = () => w.hint(P.mode === 'manual'
    ? (st.first ? 'Dimension Break: click the second point of the break on the same line' : 'Dimension Break: click the first point of a break on a dimension\'s line')
    : P.mode === 'remove' ? 'Dimension Break: click a dimension to take its breaks out' : 'Dimension Break: click a dimension to break it where lines cross it');
  const sizeOf = () => Number(P.size) || BREAK_SIZE;
  /** Auto or Remove on these dimensions (sheet records), one undo step. */
  const act = async (ids) => {
    const dims = ids.map((id) => sheetDim(w, id)).filter(Boolean);
    if (!dims.length) return;
    if (P.mode === 'remove') {
      if (!dims.some((d) => d.brk)) { toast('They have no breaks', 'info', 1800); return; }
      await w.edit('Remove Breaks', () => { for (const d of dims) delete d.brk; }, { recompute: false });
      return;
    }
    await w.edit('Dimension Break', () => { for (const d of dims) d.brk = { ...(d.brk || {}), auto: true, size: sizeOf() }; }, { recompute: false });
    const gapped = (w.model?.dims || []).filter((pd) => ids.includes(pd.id) && pd.gaps?.length).length;
    toast(gapped ? `${gapped} broken where lines cross them; the breaks follow when things move` : 'Nothing crosses them now: they break when something does', 'info', 2600);
  };
  const dlg = new CommandDialog(app, {
    title: 'DIMENSION BREAK', icon: 'dw-dim-break', okLabel: 'Done',
    onOK: () => { w.endTool(); return true; },
    onCancel: () => w.endTool(),
  });
  const mode = dlg.seg('mode', 'Break', [{ value: 'auto', label: 'Auto' }, { value: 'manual', label: 'Manual' }, { value: 'remove', label: 'Remove' }], P.mode);
  const size = dlg.dropdown('size', 'Break Size', BREAK_SIZES, P.size);
  dlg.info('Auto: a gap where another line or word crosses its extension lines, dimension line or leader; it moves when they move. Manual: two points on one of its lines. Remove: its breaks taken out.');
  dlg.onChange(() => { P.mode = mode.value; P.size = size.value; st.first = null; dlg.show('size', P.mode !== 'remove'); hintNow(); w.renderOverlay(); blurInputs(); });
  dlg.show('size', P.mode !== 'remove');
  const tool = {
    id: 'dw.dimBreak', hint: '',
    move(q) { cursor = q; hover = P.mode === 'manual' ? null : pickDim(w, q, breakableDim); },
    down() {},
    async up(q) {
      if (P.mode !== 'manual') {
        const pd = pickDim(w, q, breakableDim);
        if (!pd) return;
        await act([pd.id]);
        return;
      }
      if (!st.first) {
        const hit = lineAt(w, q);
        if (!hit) { toast('Click on a dimension\'s extension line, dimension line or leader', 'info', 2000); return; }
        st.first = hit; hintNow();
        return;
      }
      const t1 = Math.max(0, Math.min(1, fracOn(q, st.first.s)));
      const f = st.first;
      st.first = null;
      if (Math.abs(t1 - f.t) < 1e-3) { hintNow(); return; }
      const dm = sheetDim(w, f.pd.id);
      if (!dm) return;
      await w.edit('Dimension Break', () => {
        const b = (dm.brk ||= { auto: false, size: sizeOf() });
        (b.manual ||= []).push({ role: f.role, i: f.i, t0: Math.min(f.t, t1), t1: Math.max(f.t, t1) });
      }, { recompute: false });
      hintNow();
    },
    escape() { if (st.first) { st.first = null; hintNow(); return true; } return false; },
    overlay() {
      let s = '';
      if (hover) s += w.dimMarkup(hover, '#2f8fd8');
      if (st.first && cursor) {
        const t1 = Math.max(0, Math.min(1, fracOn(cursor, st.first.s))), sg = st.first.s;
        const p = (t) => [sg[0] + (sg[2] - sg[0]) * t, sg[1] + (sg[3] - sg[1]) * t];
        const a = p(st.first.t), b = p(t1);
        s += `<line x1="${f4(a[0])}" y1="${f4(a[1])}" x2="${f4(b[0])}" y2="${f4(b[1])}" stroke="#e05a00" stroke-width="${f4(4 / (96 * w.zoom))}" stroke-opacity="0.7"/>`;
      }
      return s;
    },
    cancel() { dlg.close(true); },
  };
  // dimensions picked first: Auto and Remove on them at once, the tool stays for more
  const pickedIds = [...w.sel].filter((id) => { const pd = (w.model?.dims || []).find((d) => d.id === id); return pd && breakableDim(pd); });
  w.startTool(tool);
  hintNow();
  if (pickedIds.length && P.mode !== 'manual') act(pickedIds);
}

/** Remove Breaks on the dimensions picked (or the one right-clicked). */
export async function removeBreaks(app, id = null) {
  const w = ws(app);
  const ids = id ? [id] : [...w.sel];
  const dims = ids.map((x) => sheetDim(w, x)).filter((d) => d?.brk);
  if (!dims.length) { toast('No breaks to take out', 'info', 1800); return; }
  await w.edit('Remove Breaks', () => { for (const d of dims) delete d.brk; }, { recompute: false });
}

// ===================================================================================================== Jogged Linear

/** Jogged Linear (DJL, Jogged Linear): click a linear dimension where the jog goes. Esc ends. */
export function jogTool(app) {
  const w = ws(app);
  if (!w?.sheet) return;
  let hover = null, cursor = null;
  const isLinear = (pd) => pd.kind === 'linear';
  const jogAt = (pd, q) => { const L = layoutDim({ ...pd, jog: undefined, gaps: undefined }); return L?.dimLine ? Math.max(0.15, Math.min(0.85, fracOn(q, L.dimLine))) : 0.5; };
  const tool = {
    id: 'dw.dimJog', hint: 'Jogged Linear: click a linear dimension where the jog goes (its length not to scale)',
    move(q) { cursor = q; hover = pickDim(w, q, isLinear); },
    down() {},
    async up(q) {
      const pd = pickDim(w, q, isLinear);
      if (!pd) { toast('Click a linear dimension', 'info', 1800); return; }
      const dm = sheetDim(w, pd.id);
      if (!dm) return;
      const t = jogAt(pd, q);
      await w.edit('Jogged Linear', () => { dm.jog = t; }, { recompute: false });
    },
    escape: () => false,
    overlay() { return hover && cursor ? w.dimMarkup({ ...hover, jog: jogAt(hover, cursor), gaps: undefined }, '#2f8fd8') : ''; },
    cancel() {},
  };
  w.startTool(tool);
  w.hint(tool.hint);
}

/** Remove Jog on the dimensions picked (or the one right-clicked). */
export async function removeJog(app, id = null) {
  const w = ws(app);
  const dims = (id ? [id] : [...w.sel]).map((x) => sheetDim(w, x)).filter((d) => d && Number.isFinite(d.jog));
  if (!dims.length) return;
  await w.edit('Remove Jog', () => { for (const d of dims) delete d.jog; }, { recompute: false });
}

/** Reset Text Position: a linear dimension's words back to the middle of its line (Grips move them along it). */
export async function resetDimText(app, id = null) {
  const w = ws(app);
  const dims = (id ? [id] : [...w.sel]).map((x) => sheetDim(w, x)).filter((d) => d && (Number.isFinite(d.tpos) || d.tside || d.tlead));
  if (!dims.length) return;
  await w.edit('Reset Text Position', () => { for (const d of dims) { delete d.tpos; delete d.tside; delete d.tlead; } }, { recompute: false });
}

/**
 * (0.118.0 c118d) Flip Arrows: a linear dimension's arrows the other way (inside <-> outside of its extension lines; its
 * words stay between them when the arrows go outside). One undo step.
 */
export async function flipArrows(app, id = null) {
  const w = ws(app);
  const ids = id ? [id] : [...w.sel];
  const dims = ids.map((x) => sheetDim(w, x)).filter((d) => d?.kind === 'linear');
  if (!dims.length) { toast('Pick a linear dimension to flip its arrows', 'info', 1800); return; }
  const now = new Map((w.model?.dims || []).map((pd) => [pd.id, layoutDim(pd)?.outside]));
  await w.edit('Flip Arrows', () => { for (const d of dims) d.arrows = now.get(d.id) ? 'inside' : 'outside'; }, { recompute: false });
}

/** (0.118.0 c118d) Text on a Leader: a linear dimension's words off its line, up and to the right, on a leader (drag them). */
export async function textOnLeader(app, id = null) {
  const w = ws(app);
  const ids = id ? [id] : [...w.sel];
  const dims = ids.map((x) => sheetDim(w, x)).filter((d) => d?.kind === 'linear' && !d.tlead);
  if (!dims.length) return;
  await w.edit('Text on a Leader', () => { for (const d of dims) { d.tlead = [0.35, -0.4]; delete d.tpos; delete d.tside; } }, { recompute: false });
}

export { paperFrame };
