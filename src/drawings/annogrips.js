// Grips on the leaders of a duct label and a note picked on the sheet (0.79.0, update D3): a leader on or off, and its end and bend.
// The leader's end (dragged, it is a free end there: the
// label's override `end`, a note's `leader`) and its bend (the label's override `elbow`; on a straight leader the grip
// sits at its middle, and a drag puts a bend in). The workspace calls these beside the drafting's grips (workspace.js):
// annoGripsMarkup(w), annoGripHoverAt(w, q), annoGripDown(w, q, e) - a drag carries the grip (a click alone changes
// nothing), Esc leaves it; one undo step.
import { toast } from '../ui/dom.js';

const PPI = 96;
const BLUE = '#1f6fd0', HOT = '#e05a00';
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const MAX_ITEMS = 40;

/** The paper label (the built sheet's) of a picked label item 'pl~<view>~<label>', with its view id. */
export function paperLabel(w, id) {
  const m = /^pl~([^~]+)~(.+)$/.exec(id || '');
  if (!m) return null;
  const e = (w.model?.views || []).find((v) => v.id === m[1]);
  const L = (e?.plabels || []).find((x) => x.id === m[2]);
  return L ? { view: m[1], labelId: m[2], L } : null;
}

/** The leader grips of the labels and notes picked, on the paper: [{ id, key: 'end' | 'elbow', q, kind }]. */
export function annoGrips(w) {
  const out = [];
  if (!w.sheet || w.tool) return out;
  const ids = [...w.sel];
  if (!ids.length || ids.length > MAX_ITEMS) return out;
  for (const id of ids) {
    const it = w.item(id);
    if (it?.kind === 'plabel') {
      const pl = paperLabel(w, id);
      const ld = pl?.L?.leader;
      if (!ld) continue;
      out.push({ id, key: 'end', kind: 'plabel', q: [ld[2], ld[3]] });
      const el = pl.L.elbow;
      out.push({ id, key: 'elbow', kind: 'plabel', q: el ? [el[0], el[1]] : [(ld[0] + ld[2]) / 2, (ld[1] + ld[3]) / 2], add: !el });
    } else if (it?.kind === 'note' && it.obj?.leader) {
      const n = (w.model?.notes || []).find((x) => x.id === id);
      if (n?.leader) out.push({ id, key: 'end', kind: 'note', q: [n.leader[0], n.leader[1]] });
    }
  }
  return out;
}

/** The leader grip under paper point q (within the snap reach), or null. */
export function annoGripAt(w, q) {
  let best = null, bd = w.tolPaper;
  for (const g of annoGrips(w)) { const d = dist(g.q, q); if (d <= bd) { bd = d; best = g; } }
  return best;
}

/** The leader grips' overlay: squares the same size on the screen at any zoom; a bend still to put in is a hollow one. */
export function annoGripsMarkup(w) {
  const gs = annoGrips(w);
  if (!gs.length) return '';
  const k = 1 / (PPI * w.zoom), r = 4 * k;
  const hot = w.annoGripHover;
  let s = '';
  for (const g of gs) {
    const col = hot && hot.id === g.id && hot.key === g.key ? HOT : BLUE;
    s += g.add
      ? `<rect x="${f4(g.q[0] - r)}" y="${f4(g.q[1] - r)}" width="${f4(2 * r)}" height="${f4(2 * r)}" fill="#fff" stroke="${col}" stroke-width="${f4(1.2 * k)}"/>`
      : `<rect x="${f4(g.q[0] - r)}" y="${f4(g.q[1] - r)}" width="${f4(2 * r)}" height="${f4(2 * r)}" fill="${col}" stroke="#fff" stroke-width="${f4(0.8 * k)}"/>`;
  }
  return s;
}

/** The pointer over the sheet with nothing running: the leader grip under it lights. true when one is under it. */
export function annoGripHoverAt(w, q) {
  const g = annoGripAt(w, q);
  const was = w.annoGripHover;
  w.annoGripHover = g;
  if ((g?.id !== was?.id) || (g?.key !== was?.key)) w.renderOverlay();
  if (g) w.wrap.style.cursor = 'move';
  return !!g;
}

/** Where a leader grip let go at paper point p puts its end or bend (see the header): one undo step. */
async function commit(w, g, p) {
  if (g.kind === 'plabel') {
    const pl = paperLabel(w, g.id);
    const X = pl && w.xfs.get(pl.view);
    const v = pl && w.item(g.id)?.obj;
    if (!X || !v) return;
    const u = X.U(p);
    await w.edit(g.key === 'end' ? 'Grip: Leader end' : 'Grip: Leader bend', () => {
      const pls = (v.plabels ||= {});
      const o = { ...(pls[pl.labelId] || {}) };
      delete o.hide;
      // (a label placed by AlmostCAD keeps its place: the leader is changed, not where the label sits)
      if (!Array.isArray(o.at) && !(o.tag && o.lead > 0)) { const L = w.item(g.id)?.label; if (L?.c && L?.anchor) o.at = [L.c[0] - L.anchor[0], L.c[1] - L.anchor[1]]; }
      if (g.key === 'end') o.end = [u[0], u[1]]; else o.elbow = [u[0], u[1]];
      if (o.ldr === 'off') delete o.ldr;
      pls[pl.labelId] = o;
    });
    return;
  }
  const n = (w.sheet.notes || []).find((x) => x.id === g.id);
  if (!n) return;
  const X = n.view ? w.xfs.get(n.view) : null;
  await w.edit('Grip: Leader end', () => {
    n.leader = X && n.leaderView !== false ? X.U(p) : [p[0], p[1]];
  }, { recompute: false });
}

/** A press on a leader grip of a picked label or note: it is carried (see the header). true when one was under it. */
export function annoGripDown(w, q, e) {
  if (e.ctrlKey || e.metaKey) return false;
  const up = w._lastUp;
  if (up && performance.now() - up.t < 450 && dist(up.q, q) < w.tolPaper) return false;
  const g = annoGripAt(w, q);
  if (!g) return false;
  const st = { q0: q, down: true, moved: false, cur: q };
  const finish = async (p) => {
    w.endTool();
    try { await commit(w, g, p); } catch (err) { toast(String(err?.message || err), 'warn', 2500); w.render(); }
  };
  const tool = {
    id: 'dw.leaderGrip', hint: g.key === 'end' ? 'Leader end: drag it where it goes (its end is free there); Esc leaves it' : 'Leader bend: drag it where the leader bends; Esc leaves it',
    move: (qq) => { if (dist(qq, st.q0) > w.tolPaper * 0.5) st.moved = true; st.cur = qq; },
    down: (qq) => { if (!st.down) finish(qq); },
    up: (qq) => {
      if (!st.down) return;
      st.down = false;
      if (st.moved) finish(qq);
      else { w.endTool(); w.render(); }
    },
    escape: () => false,
    overlay: () => {
      const k = 1 / (PPI * w.zoom);
      return `<line x1="${f4(g.q[0])}" y1="${f4(g.q[1])}" x2="${f4(st.cur[0])}" y2="${f4(st.cur[1])}" stroke="${HOT}" stroke-width="${f4(k)}" stroke-dasharray="${f4(4 * k)} ${f4(3 * k)}"/>`
        + `<rect x="${f4(st.cur[0] - 4 * k)}" y="${f4(st.cur[1] - 4 * k)}" width="${f4(8 * k)}" height="${f4(8 * k)}" fill="${HOT}"/>`;
    },
    cancel: () => { st.down = false; },
  };
  w.annoGripHover = null;
  w.startTool(tool);
  return true;
}
