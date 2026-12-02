// Grips on the drafting picked, and Tab through what is under the pointer (0.73.0, update B4). The workspace calls
// these (workspace.js): gripsMarkup(w) draws the grips of the drafting picked (blue squares, the one pointed at orange),
// gripDown(w, q, e) takes a press on one - a drag carries it (as the duct grips do:
// a click alone changes nothing), a length typed while dragging and Enter puts it that far
// toward the pointer, Esc leaves it - with the snaps, ORTHO, POLAR and Shift as the drafting tools have them; one undo step
// (draftedit.js applyGrip). cycleKey(w, e) is Tab over the sheet with nothing running: the next of the things under the
// pointer lights, and a click picks it (Shift+Tab: the one before).
import { toast } from '../ui/dom.js';
import { frameOf, KIND_LABELS } from './draft.js';
import { gripsOf, applyGrip } from './draftedit.js';
import { draftSnapList, snapMark, entMarkup } from './drafttools.js';
import { CUE_INK } from './sheetcue.js';
import { draftPrefs } from './draftstatus.js';
import { orthoAt, polarAt } from './draftinput.js';
import { pointInLoops } from './draftfill.js';
import { nearestOnElem } from './draftgeom.js';

const PPI = 96;
const BLUE = '#1f6fd0', HOT = '#e05a00';
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const MAX_ITEMS = 40;

/** The grips of the drafting picked (not pinned), on the paper: [{ id, key, kind, q }]. */
export function pickedGrips(w) {
  const out = [];
  const sh = w.sheet;
  if (!sh || w.tool) return out;
  const ids = [...w.sel].filter((id) => w.item(id)?.kind === 'draft');
  if (!ids.length || ids.length > MAX_ITEMS) return out;
  for (const id of ids) {
    const d = (sh.drafts || []).find((x) => x.id === id);
    const X = d && !d.pinned ? frameOf(d, w.xfs) : null;
    if (!X) continue;
    let gs = [];
    try { gs = gripsOf(d) || []; } catch { gs = []; }
    for (const g of gs) if (Array.isArray(g.p)) out.push({ id, key: g.key, kind: g.kind, q: X.P(g.p) });
  }
  return out;
}

/** The grip under paper point q (within the snap reach), or null. */
export function gripAt(w, q) {
  let best = null, bd = w.tolPaper;
  for (const g of pickedGrips(w)) { const d = dist(g.q, q); if (d <= bd) { bd = d; best = g; } }
  return best;
}

/** The grips' overlay markup: squares the same size on the screen at any zoom, the one pointed at orange. */
export function gripsMarkup(w) {
  const gs = pickedGrips(w);
  if (!gs.length) return '';
  const k = 1 / (PPI * w.zoom), r = 4 * k;
  const hot = w.gripHover;
  let s = '';
  for (const g of gs) {
    const on = hot && hot.id === g.id && hot.key === g.key;
    const col = on ? HOT : BLUE;
    s += g.kind === 'move' || g.kind === 'rotate'
      ? `<rect x="${f4(g.q[0] - r)}" y="${f4(g.q[1] - r)}" width="${f4(2 * r)}" height="${f4(2 * r)}" fill="${col}" fill-opacity=".35" stroke="${col}" stroke-width="${f4(1.2 * k)}"/>`
      : `<rect x="${f4(g.q[0] - r)}" y="${f4(g.q[1] - r)}" width="${f4(2 * r)}" height="${f4(2 * r)}" fill="${col}" stroke="#fff" stroke-width="${f4(0.8 * k)}"/>`;
  }
  return s;
}

/** The pointer over the sheet with nothing running: the grip under it lights. true when one is under it. */
export function gripHoverAt(w, q) {
  const g = gripAt(w, q);
  const was = w.gripHover;
  w.gripHover = g;
  if ((g?.id !== was?.id) || (g?.key !== was?.key)) w.renderOverlay();
  if (g) w.wrap.style.cursor = 'move';
  return !!g;
}

/**
 * A press on a grip of the drafting picked: the grip is carried (see the header). true when one was under the press.
 */
export function gripDown(w, q, e) {
  if (e.ctrlKey || e.metaKey) return false;
  // the second press of a double-click (the first picked it): its window opens, no grip is taken
  const up = w._lastUp;
  if (up && performance.now() - up.t < 450 && dist(up.q, q) < w.tolPaper) return false;
  const g = gripAt(w, q);
  if (!g) return false;
  const d0 = (w.sheet.drafts || []).find((x) => x.id === g.id);
  const X = d0 && frameOf(d0, w.xfs);
  if (!X) return false;
  const orig = JSON.parse(JSON.stringify(d0));
  const st = { g, q0: q, down: true, moved: false, cur: q, snap: null, typed: '', guides: [] };
  const app = w.app;
  const point = (qq, ev) => {
    const P = draftPrefs(app);
    st.guides = [];
    const square = !!ev?.shiftKey;
    let p = qq, snap = null;
    if (!square) snap = draftSnapList(w, qq, { skip: g.id, from: g.q })[0] || null;
    if (snap) p = snap.q;
    else if (square || P.modes.ortho) p = orthoAt(g.q, qq);
    else if (P.modes.polar) { const pl = polarAt(g.q, qq, P.polarInc, w.tolPaper * 1.5); if (pl) { p = pl.p; st.guides.push(pl.guide); } }
    st.snap = snap;
    st.cur = p;
    return p;
  };
  const result = (p) => { try { return applyGrip(orig, g.key, X.U(p)); } catch { return null; } };
  const finish = async (p) => {
    w.endTool();
    const r = result(p);
    if (!r || r.why) { if (r?.why) toast(r.why, 'info', 2500); w.render(); return; }
    await w.edit(`Grip: ${KIND_LABELS[orig.kind] || 'Drafting'}`, (dw, sh) => {
      const i = (sh.drafts || []).findIndex((x) => x.id === g.id);
      if (i >= 0) sh.drafts[i] = { ...r, id: g.id };
    }, { recompute: false });
  };
  const tool = {
    id: 'dw.grip', hint: 'Grip: drag it where it goes, or type a length and Enter while dragging; Esc leaves it', hostKeys: true,
    move: (qq, ev) => { if (dist(qq, st.q0) > w.tolPaper * 0.5) st.moved = true; point(qq, ev); },
    down: (qq, ev) => { if (!st.down) finish(point(qq, ev)); },
    up: (qq, ev) => {
      if (!st.down) return;
      st.down = false;
      // a drag: put where it was let go (as B2's duct grips); a click on a grip changes nothing
      if (st.moved) finish(point(qq, ev));
      else { w.endTool(); w.render(); }
    },
    key: (ev) => {
      const k = ev.key;
      if (k === 'Enter') {
        if (!st.typed) { finish(st.cur); return true; }
        let L;
        try { L = app.doc.evalExpr(st.typed, 'length'); } catch { L = NaN; }
        st.typed = '';
        if (!Number.isFinite(L)) { toast('Not a length', 'info', 1500); return true; }
        // that far from where the grip was, toward the pointer (frame units: real inches on a view)
        const v = [st.cur[0] - g.q[0], st.cur[1] - g.q[1]], n = Math.hypot(v[0], v[1]) || 1;
        finish([g.q[0] + (v[0] / n) * L * X.s, g.q[1] + (v[1] / n) * L * X.s]);
        return true;
      }
      if (k === 'Backspace') { st.typed = st.typed.slice(0, -1); w.hint(`Grip: typed ${st.typed || '…'} (Enter)`); return true; }
      if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && k.length === 1 && /[0-9.'"/\- ]/.test(k)) { st.typed += k; w.hint(`Grip: typed ${st.typed} (Enter)`); return true; }
      return false;
    },
    escape: () => false,
    overlay: () => {
      const k = 1 / (PPI * w.zoom);
      const r = result(st.cur);
      let s = '';
      // (0.108.0) ORTHO / POLAR guides in the cue's neutral grey, as the DRAFT tools draw them: green now means plumb
      for (const gd of st.guides) s += `<line x1="${f4(gd.a[0])}" y1="${f4(gd.a[1])}" x2="${f4(gd.b[0])}" y2="${f4(gd.b[1])}" stroke="${CUE_INK}" stroke-width="${f4(k)}" stroke-dasharray="${f4(3 * k)} ${f4(3 * k)}"/>`;
      if (r && !r.why) s += entMarkup(w, r, X, HOT, 1.8);
      s += `<line x1="${f4(g.q[0])}" y1="${f4(g.q[1])}" x2="${f4(st.cur[0])}" y2="${f4(st.cur[1])}" stroke="${HOT}" stroke-width="${f4(k)}" stroke-dasharray="${f4(4 * k)} ${f4(3 * k)}"/>`;
      s += `<rect x="${f4(st.cur[0] - 4 * k)}" y="${f4(st.cur[1] - 4 * k)}" width="${f4(8 * k)}" height="${f4(8 * k)}" fill="${HOT}"/>`;
      if (st.snap) s += snapMark(w, st.snap);
      return s;
    },
    cancel: () => { st.down = false; },
  };
  w.gripHover = null;
  w.startTool(tool);
  return true;
}

// ------------------------------------------------------------------------------------------ Tab through what is there

/** Everything of the sheet's own under paper point q: the drafting (its lines, a region's inside, a point), then the rest. */
export function idsUnder(w, q, topId = null) {
  const ids = [];
  const add = (id) => { if (id && !ids.includes(id)) ids.push(id); };
  const tol = w.tolPaper;
  const near = [];
  for (const e of w.snaps?.delems || []) { const r = nearestOnElem(e.el, q); if (r && r.d <= tol) near.push({ id: e.id, d: r.d }); }
  for (const s of w.snaps?.dpts || []) if (s.kind === 'node' && dist(s.q, q) <= tol) near.push({ id: s.id, d: dist(s.q, q) });
  near.sort((a, b) => a.d - b.d);
  for (const n of near) add(n.id);
  for (const s of w.model?.drafts || []) {
    if (!s.id || String(s.id).startsWith('lw~')) continue;
    if (s.bbox && (q[0] < s.bbox[0] || q[0] > s.bbox[2] || q[1] < s.bbox[1] || q[1] > s.bbox[3])) continue;
    if ((s.loops?.length && pointInLoops(s.loops, q)) || (s.fills?.length && s.fills.some((F) => pointInLoops(F, q)))) add(s.id);
  }
  add(topId);
  return ids.filter((id) => w.item(id));
}

/** Tab with nothing running and two or more things under the pointer: the next one lights (a click picks it). */
export function cycleKey(w, e) {
  if (e.key !== 'Tab' || w.tool || !w.cursor) return false;
  const q = w.cursor;
  const top = w.hoverId || null;
  const c = w.cycle && dist(w.cycle.q, q) <= w.tolPaper * 0.5 ? w.cycle : null;
  const ids = c ? c.ids : idsUnder(w, q, top);
  if (ids.length < 2) return false;
  const n = ids.length;
  const i = c ? (((c.i + (e.shiftKey ? -1 : 1)) % n) + n) % n : (e.shiftKey ? n - 1 : 1);
  w.cycle = { q, ids, i };
  w.setHover(ids[i]);
  const it = w.item(ids[i]);
  const name = it?.kind === 'draft' ? (KIND_LABELS[it.obj.kind] || 'Drafting') : it?.kind === 'view' ? (it.obj.label || 'View') : (it?.kind || '');
  w.hint(`Tab: ${i + 1} of ${n} - ${name} (a click picks it)`);
  return true;
}
