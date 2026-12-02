// Grips on the dimensions picked on the sheet (0.80.0, update D4): a dimension's words, its dimension line and the ends
// of its extension lines.
//   - the words: a linear dimension's slide along its line and take the line with them square to it ("Move with
//     Dim Line"; Reset Text Position puts them back in the middle); any other's go where they are dropped
//   - the dimension line (a linear one's, at either arrow): moved square to itself
//   - the ends of the extension lines (a linear one's two points, an ordinate's point): dragged to another point, snapping
//     as Dimension does (on a duct plan it then stands on what it snapped to; dropped on nothing, it stays where dropped)
// A drag carries the grip (a click alone changes nothing), Esc leaves it; one undo step. The workspace calls these beside
// the drafting's and the leaders' grips (workspace.js).
//
//   dimGrips(w) -> [{ id, key: 'text' | 'line' | 'a' | 'b', q, pd }]
//   dimGripsMarkup(w), dimGripHoverAt(w, q), dimGripDown(w, q, e)
//   linearNormal(pd) -> [x, y]   the way across a linear paper dimension's line
import { toast } from '../ui/dom.js';
import { layoutDim } from './render.js';
import { measureDim, dimDisplay } from './model.js';

const PPI = 96;
const BLUE = '#1f6fd0', HOT = '#e05a00';
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const MAX_ITEMS = 40;

/** The way across a linear paper dimension's line (its text's `at` moves this way to move the line). */
export function linearNormal(pd) {
  if (pd.orient === 'h') return [0, 1];
  if (pd.orient === 'v') return [1, 0];
  const d = [pd.b[0] - pd.a[0], pd.b[1] - pd.a[1]], l = Math.hypot(d[0], d[1]) || 1;
  return [-d[1] / l, d[0] / l];
}

const textMid = (t) => {
  if (!t?.corners) return null;
  let x = 0, y = 0;
  for (let k = 0; k < 8; k += 2) { x += t.corners[k]; y += t.corners[k + 1]; }
  return [x / 4, y / 4];
};

/** The grips of the dimensions picked, on the paper (see the header). */
export function dimGrips(w) {
  const out = [];
  if (!w.sheet || w.tool) return out;
  const ids = [...w.sel];
  if (!ids.length || ids.length > MAX_ITEMS) return out;
  for (const id of ids) {
    if (w.item(id)?.kind !== 'dim') continue;
    const pd = (w.model?.dims || []).find((d) => d.id === id);
    const L = pd && layoutDim(pd);
    if (!L) continue;
    const tm = textMid(L.text);
    if (tm) out.push({ id, key: 'text', q: tm, pd });
    if (pd.kind === 'linear' && L.dimLine) {
      out.push({ id, key: 'line', q: [L.dimLine[0], L.dimLine[1]], pd }, { id, key: 'line', q: [L.dimLine[2], L.dimLine[3]], pd });
      const dm = w.item(id).obj;
      // (a distance across two parallel lines keeps its points: its second is worked out from its first)
      if (!dm.par) out.push({ id, key: 'a', q: [pd.a[0], pd.a[1]], pd }, { id, key: 'b', q: [pd.b[0], pd.b[1]], pd });
    } else if (pd.kind === 'ordinate') out.push({ id, key: 'a', q: [pd.p[0], pd.p[1]], pd });
  }
  return out;
}

/** The grip under paper point q (within the snap reach), or null. */
function gripAt(w, q) {
  let best = null, bd = w.tolPaper;
  for (const g of dimGrips(w)) { const d = dist(g.q, q); if (d <= bd) { bd = d; best = g; } }
  return best;
}

/** The grips' overlay: squares the same size on the screen at any zoom (the words' grip a diamond). */
export function dimGripsMarkup(w) {
  const gs = dimGrips(w);
  if (!gs.length) return '';
  const k = 1 / (PPI * w.zoom), r = 4 * k;
  const hot = w.dimGripHover;
  let s = '';
  for (const g of gs) {
    const col = hot && hot.id === g.id && hot.key === g.key && dist(hot.q, g.q) < 1e-9 ? HOT : BLUE;
    s += g.key === 'text'
      ? `<path d="M${f4(g.q[0])} ${f4(g.q[1] - 1.3 * r)}L${f4(g.q[0] + 1.3 * r)} ${f4(g.q[1])}L${f4(g.q[0])} ${f4(g.q[1] + 1.3 * r)}L${f4(g.q[0] - 1.3 * r)} ${f4(g.q[1])}Z" fill="${col}" stroke="#fff" stroke-width="${f4(0.8 * k)}"/>`
      : `<rect x="${f4(g.q[0] - r)}" y="${f4(g.q[1] - r)}" width="${f4(2 * r)}" height="${f4(2 * r)}" fill="${col}" stroke="#fff" stroke-width="${f4(0.8 * k)}"/>`;
  }
  return s;
}

/** The pointer over the sheet with nothing running: the grip under it lights. true when one is under it. */
export function dimGripHoverAt(w, q) {
  const g = gripAt(w, q);
  const was = w.dimGripHover;
  w.dimGripHover = g;
  if (g?.id !== was?.id || g?.key !== was?.key || (g && was && dist(g.q, was.q) > 1e-9)) w.renderOverlay();
  if (g) w.wrap.style.cursor = 'move';
  return !!g;
}

/** A point snap for an extension line's end (a line: the point on it under the pointer, standing on that line). */
function endSnap(w, q, view) {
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
  return { type: 'point', view: s.view, p, q: X.P(p), ref: s.ref || null, a, b, kind: s.kind };
}

/** What the drag makes of the paper dimension (the preview) and of the sheet's own (the commit). */
function moved(w, g, q, snap) {
  const pd = g.pd, d = [q[0] - g.q[0], q[1] - g.q[1]];
  // (0.118.0 c118d) words on a leader (or carried off the line with Alt): they go where they are dropped, the leader follows
  if (g.key === 'text' && pd.kind === 'linear' && (g.free || Array.isArray(pd.tlead))) {
    const m = [(pd.a[0] + pd.b[0]) / 2, (pd.a[1] + pd.b[1]) / 2];
    const L0 = layoutDim({ ...pd, gaps: undefined, jog: undefined });
    const lm = L0?.dimLine ? [(L0.dimLine[0] + L0.dimLine[2]) / 2, (L0.dimLine[1] + L0.dimLine[3]) / 2] : m;
    const was = Array.isArray(pd.tlead) ? pd.tlead : [g.q[0] - lm[0], g.q[1] - lm[1]];
    const tlead = [Math.round((was[0] + d[0]) * 1e4) / 1e4, Math.round((was[1] + d[1]) * 1e4) / 1e4];
    return { paper: { ...pd, tlead, tpos: undefined, tside: undefined }, off: [0, 0], tlead };
  }
  if (g.key === 'text' && pd.kind === 'linear') {
    const n = linearNormal(pd), dn = d[0] * n[0] + d[1] * n[1];
    const L = layoutDim({ ...pd, gaps: undefined, jog: undefined });
    const s = L?.dimLine;
    // (0.118.0 c118d) words that do not fit between the arrows slide past either end too (or ride over the line)
    const raw = s ? ((q[0] - s[0]) * (s[2] - s[0]) + (q[1] - s[1]) * (s[3] - s[1])) / (((s[2] - s[0]) ** 2 + (s[3] - s[1]) ** 2) || 1) : 0.5;
    const tpos = L?.outside || L?.textOut ? Math.round(raw * 1e4) / 1e4 : Math.max(0.05, Math.min(0.95, raw));
    return { paper: { ...pd, at: [pd.at[0] + n[0] * dn, pd.at[1] + n[1] * dn], tpos, tside: undefined }, off: [n[0] * dn, n[1] * dn], tpos };
  }
  if (g.key === 'text') return { paper: { ...pd, at: [pd.at[0] + d[0], pd.at[1] + d[1]] }, off: d };
  if (g.key === 'line') {
    const n = linearNormal(pd), dn = d[0] * n[0] + d[1] * n[1];
    return { paper: { ...pd, at: [pd.at[0] + n[0] * dn, pd.at[1] + n[1] * dn] }, off: [n[0] * dn, n[1] * dn] };
  }
  // an extension line's end: where it snapped, else where it was dropped
  const X = w.xfs.get(w.item(g.id)?.obj?.view);
  const P = snap && X ? X.P(snap.p) : q;
  const paper = pd.kind === 'ordinate' ? { ...pd, p: P } : { ...pd, [g.key]: P };
  // the words show the new length
  if (X) {
    const dm = w.item(g.id)?.obj, U = X.U(P);
    const pts = pd.kind === 'ordinate' ? { a: U, o: dm.o?.p } : { a: g.key === 'a' ? U : dm.a?.p, b: g.key === 'b' ? U : dm.b?.p };
    const val = measureDim(dm, pts);
    if (Number.isFinite(val) && dm.text == null) paper.text = dimDisplay(dm, val, w.drawing.style);
  }
  return { paper };
}

/** Where a grip let go at paper point q puts the dimension (see the header): one undo step. */
async function commit(w, g, q, snap) {
  const it = w.item(g.id);
  if (it?.kind !== 'dim') return;
  const dm = it.obj;
  const m = moved(w, g, q, snap);
  if (g.key === 'text' || g.key === 'line') {
    await w.edit(g.key === 'text' ? 'Grip: Dimension text' : 'Grip: Dimension line', () => {
      dm.off = [dm.off[0] + m.off[0], dm.off[1] + m.off[1]];
      if (m.tlead) { dm.tlead = m.tlead; delete dm.tpos; delete dm.tside; } else if (m.tpos != null) { dm.tpos = m.tpos; delete dm.tside; }
    }, { recompute: false });
    return;
  }
  const X = w.xfs.get(dm.view);
  if (!X) return;
  const an = snap ? await w.anchorFor(snap) : { p: X.U(q) };
  if (!an) return;
  const key = g.key === 'b' ? 'b' : 'a';
  const other = dm.kind === 'ordinate' ? dm.o : dm[key === 'a' ? 'b' : 'a'];
  if (other?.p && Math.hypot(an.p[0] - other.p[0], an.p[1] - other.p[1]) < 1e-9) { toast('That is the other end of it', 'info', 1800); return; }
  await w.edit('Grip: Extension line', () => { dm[key] = an; }, { recompute: false });
}

/** A press on a grip of a dimension picked: it is carried (see the header). true when one was under it. */
export function dimGripDown(w, q, e) {
  if (e.ctrlKey || e.metaKey) return false;
  const up = w._lastUp;
  if (up && performance.now() - up.t < 450 && dist(up.q, q) < w.tolPaper) return false;
  const g = gripAt(w, q);
  if (!g) return false;
  // (0.118.0 c118d) Alt on a linear dimension's words: carried off the line onto a leader
  if (g.key === 'text' && e.altKey) g.free = true;
  const st = { q0: q, down: true, moved: false, cur: q, snap: null };
  const view = w.item(g.id)?.obj?.view || null;
  const finish = async (p) => {
    w.endTool();
    try { await commit(w, g, p, st.snap); } catch (err) { toast(String(err?.message || err), 'warn', 2500); w.render(); }
  };
  const hints = {
    text: g.pd.kind === 'linear' && !g.free && !Array.isArray(g.pd.tlead) ? 'Dimension text: slide it along its line (the line comes with it), Alt: off the line on a leader; Esc leaves it' : 'Dimension text: drag it where it goes; Esc leaves it',
    line: 'Dimension line: drag it nearer or farther; Esc leaves it',
    a: 'Extension line: drag its end to another point (it snaps); Esc leaves it',
    b: 'Extension line: drag its end to another point (it snaps); Esc leaves it',
  };
  const tool = {
    id: 'dw.dimGrip', hint: hints[g.key],
    move: (qq) => {
      if (dist(qq, st.q0) > w.tolPaper * 0.5) st.moved = true;
      st.cur = qq;
      st.snap = g.key === 'a' || g.key === 'b' ? endSnap(w, qq, view) : null;
    },
    down: (qq) => { if (!st.down) finish(qq); },
    up: (qq) => {
      if (!st.down) return;
      st.down = false;
      if (st.moved) finish(qq);
      else { w.endTool(); w.render(); }
    },
    escape: () => false,
    overlay: () => {
      let s = '';
      try { s += w.dimMarkup(moved(w, g, st.cur, st.snap).paper, HOT); } catch { /* the preview only */ }
      if (st.snap) s += w.snapMarkup(st.snap);
      return s;
    },
    cancel: () => { st.down = false; },
  };
  w.dimGripHover = null;
  w.startTool(tool);
  return true;
}
