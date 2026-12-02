// The drafting's MODIFY and MEASURE tools on a drawing sheet (0.73.0, update B4): the Modify tools for detail lines,
// on the drafting of draft.js, run on drafttools.js's engine
// (its snaps, ORTHO / POLAR / tracking, typed lengths, preview and one undo step a change), the geometry draftedit.js's.
//
//   Move (MV), Copy (CO), Rotate (RO), Mirror - Pick Axis (MM) and - Draw Axis (DM), Scale (RE), Align (AL), Offset (OF),
//   Array (AR: rectangular, polar, along a path), Trim (TM) and Extend (EX), Trim/Extend Single and Multiple
//   and to Corner (TR), Break (BR), Break at Point (SL), Split with Gap, Fillet (FL), Chamfer (CHA), Stretch,
//   Lengthen (LEN), Join (JO), Explode, Reverse, Overkill, Blend Curve, Edit Polyline (PE), Linework (LW: drafting and a
//   duct plan's background lines), Match Properties (MA), Pin (PN) and Unpin (UP), Create Similar (CS); Measure (DI: a
//   distance, an angle, an area or a picked thing's length, in real feet on a view).
//
// Every tool works in the paper's own frame (inches, y up: drafttools.js's paperFrame) and carries what it does into each
// drafting item's own frame - a view's real inches, or the paper's - by the similarity between them (frameMats), so drafting
// on a 1/4" plan and on the paper move, turn and mirror together. What a tool picked is the sheet's selection (w.sel):
// picked first, or picked in the tool (a click, a window) and Enter.
//
//   MODIFY_TOOLS (key -> spec), startModify(app, key, args), draftContext(app) (is the drafting what MV, CO ... act on),
//   setPinned(app, on), createSimilar(app).
import { toast, h } from '../ui/dom.js';
import { did } from './model.js';
import { runTool, startDraft, elemAt, elemToFrame, boundaryNear, draftSnapList } from './drafttools.js';
import { frameOf, paperFrame, KIND_LABELS, LINE_STYLES, STYLE_IDS } from './draft.js';
import { pointInLoops } from './draftfill.js';
import { nearestOnElem, arc3, bulgeOf, arcFromBulge } from './draftgeom.js';
import * as E from './draftedit.js';
import { frameMats, mapEnt, draftsMoved, draftsTurned } from './annotops.js';
import { paperAngle, ftInches } from './draftinput.js';
import { legCue } from './sheetcue.js';

const ws = (app) => app.drawingWs;
const PPI = 96;
const TAU = Math.PI * 2;
const ORANGE = '#e07000';
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const len = (a) => Math.hypot(a[0], a[1]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (a) => { const L = len(a); return L > 1e-12 ? [a[0] / L, a[1] / L] : null; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const PF = paperFrame();
/** Paper (y down) <-> the paper's frame (y up). */
const toPF = (q) => [q[0], -q[1]];
const fromPF = (p) => [p[0], -p[1]];

// ------------------------------------------------------------------------------------------ frames

// (frameMats and mapEnt are annotops.js's: the drawing_annotate tool moves and turns drafting with them too)
export { frameMats, mapEnt };

/** An entity of frame Xa seen in frame Xb (the same place on the paper). */
function reframe(d, Xa, Xb) {
  const A = frameMats(Xa), B = frameMats(Xb);
  return E.transformDraft(d, E.mMul(B.Fi, A.F));
}

/** A paper curve (y down: its arc angles turn the other way) in the paper's frame. */
function elToPF(el) {
  if (el.t === 'line') return { t: 'line', a: toPF(el.a), b: toPF(el.b) };
  if (el.t === 'circle') return { t: 'circle', c: toPF(el.c), r: el.r };
  if (el.t === 'arc') return { t: 'arc', c: toPF(el.c), r: el.r, a0: -el.a0, da: -el.da };
  return null;
}

/** A curve's box (paper). */
function elBox(el) {
  if (el.t === 'line') return [Math.min(el.a[0], el.b[0]), Math.min(el.a[1], el.b[1]), Math.max(el.a[0], el.b[0]), Math.max(el.a[1], el.b[1])];
  return [el.c[0] - el.r, el.c[1] - el.r, el.c[0] + el.r, el.c[1] + el.r];
}
const boxesMeet = (A, B, pad = 0) => A[0] - pad <= B[2] && B[0] - pad <= A[2] && A[1] - pad <= B[3] && B[1] - pad <= A[3];

// ------------------------------------------------------------------------------------------ the drafting

/** A drafting item by id on the sheet, with its frame: { d, X } or null. */
function byId(w, id) {
  const d = (w.sheet?.drafts || []).find((x) => x.id === id);
  const X = d && frameOf(d, w.xfs);
  return d && X ? { d, X } : null;
}

/** Its drawing on the paper (the sheet model's shape): for its box. */
const shapeOf = (w, id) => (w.model?.drafts || []).find((s) => s.id === id) || null;

/** The drafting under paper point q: its nearest line, arc or circle within reach, a point mark, else a region round q. */
export function draftUnder(w, q, { pinned = false } = {}) {
  let id = elemAt(w, q)?.id || null;
  if (!id) {
    let bd = w.tolPaper;
    for (const s of w.snaps?.dpts || []) { if (s.kind !== 'node') continue; const d = dist(s.q, q); if (d < bd) { bd = d; id = s.id; } }
  }
  if (!id) {
    for (const s of w.model?.drafts || []) {
      if (s.bbox && (q[0] < s.bbox[0] || q[0] > s.bbox[2] || q[1] < s.bbox[1] || q[1] > s.bbox[3])) continue;
      if ((s.loops?.length && pointInLoops(s.loops, q)) || (s.fills?.length && s.fills.some((F) => pointInLoops(F, q)))) { id = s.id; break; }
    }
  }
  const hit = id ? byId(w, id) : null;
  if (hit && hit.d.pinned && !pinned) { pinRefused = Date.now(); toast('That drafting is pinned: Unpin (UP) it first', 'info', 2500); return null; }
  return hit;
}
let pinRefused = 0;
/** A click that found nothing for the tool: said, unless the pinned drafting under it was just told. */
function miss(msg, ms = 2000) { if (Date.now() - pinRefused > 400) toast(msg, 'info', ms); }

/** The drafting picked on the sheet (its selection), pinned ones left out: [{ d, X }]. */
function picked(w) {
  const out = [];
  let pins = 0;
  for (const id of w.sel) {
    const it = byId(w, id);
    if (!it) continue;
    if (it.d.pinned) { pins++; continue; }
    out.push(it);
  }
  if (pins && !w._pinSaid) { w._pinSaid = true; setTimeout(() => { w._pinSaid = false; }, 1500); toast(`${pins} pinned drafting ${pins === 1 ? 'item stays' : 'items stay'} put (Unpin: UP)`, 'info', 2500); }
  return out;
}

/** A line under paper point q - drafting, a duct's wall or center line, the background's, a view's edge: paper { a, b }. */
function anyLineAt(w, q) {
  for (const s of draftSnapList(w, q, { only: 'near' })) if (s.el?.t === 'line') return { a: s.el.a, b: s.el.b, id: s.id };
  return null;
}

/** Any curve under paper point q (a cutting edge, a boundary, a path): its paper element and id. */
function anyCurveAt(w, q) {
  const s = draftSnapList(w, q, { only: 'near' }).find((x) => x.el);
  return s ? { el: s.el, id: s.id, view: s.view } : null;
}

/** The curves of the sheet that may cut or bound a drafting item (paper; within `box`, not the item itself). */
function curvesNear(w, box, skipId) {
  const out = [];
  for (const e of w.snaps?.scene?.elems || []) {
    if (skipId && e.id === skipId) continue;
    if (boxesMeet(elBox(e.el), box, w.tolPaper)) out.push(e.el);
  }
  return out;
}

/** One undo step: drafting changed in place (same ids), taken out, and new (given ids). The new ids. */
async function commit(c, label, { update = [], remove = [], add: adds = [] } = {}) {
  const w = c.w;
  const ids = [];
  if (!update.length && !remove.length && !adds.length) return ids;
  await w.edit(label, (dw, sh) => {
    let list = (sh.drafts ||= []);
    for (const u of update) { const i = list.findIndex((x) => x.id === u.id); if (i >= 0) list[i] = clone(u); }
    if (remove.length) { const gone = new Set(remove); list = list.filter((x) => !gone.has(x.id)); }
    for (const a of adds) { const r = { ...clone(a), id: did('k') }; delete r._X; delete r._hl; ids.push(r.id); list.push(r); }
    sh.drafts = list;
  }, { recompute: false });
  for (const id of remove) w.sel.delete(id);
  return ids;
}

/** The end of a tool run. */
const finishRun = (c) => { c.reset(); if (c.w.tool) c.w.endTool(); };

/** A copy for new drafting: no id, no pin. */
const fresh = (d) => { const r = clone(d); delete r.id; delete r.pinned; return r; };

// ------------------------------------------------------------------------------------------ paths

/** The distance along a path (draftedit.js pathOf) to its nearest point to p. */
function alongOf(path, p) {
  let s = 0, best = Infinity, bs = 0;
  for (const el of path.elems) {
    const r = nearestOnElem(el, p);
    const L = el.t === 'line' ? dist(el.a, el.b) : el.r * (el.t === 'circle' ? TAU : Math.abs(el.da));
    if (r && r.d < best) { best = r.d; bs = s + (el.t === 'line' ? dist(el.a, r.p) : r.u * L); }
    s += L;
  }
  return bs;
}

/** The point at distance s along a path. */
function pointAtS(path, s) {
  let acc = 0;
  for (let i = 0; i < path.elems.length; i++) {
    const el = path.elems[i];
    const L = el.t === 'line' ? dist(el.a, el.b) : el.r * (el.t === 'circle' ? TAU : Math.abs(el.da));
    if (s <= acc + L + 1e-12 || i === path.elems.length - 1) {
      const t = L > 1e-12 ? Math.max(0, Math.min(1, (s - acc) / L)) : 0;
      if (el.t === 'line') return add(el.a, mul(sub(el.b, el.a), t));
      const a = el.t === 'circle' ? TAU * t : el.a0 + el.da * t;
      return [el.c[0] + el.r * Math.cos(a), el.c[1] + el.r * Math.sin(a)];
    }
    acc += L;
  }
  return null;
}

/** Trim/Extend to a boundary b (in d's frame): the part clicked (pick) is kept; a line short of it runs on to it. */
export function trimExtendTo(d, b, pick) {
  const path = E.pathOf(d);
  if (!path || path.closed || !['line', 'arc', 'pline', 'arrow', 'matchline'].includes(d.kind)) return { why: 'Only open lines, arcs and polylines trim or extend to a boundary' };
  const xs = E.crossParams(d, [b]);
  if (xs.length) {
    const s = alongOf(path, pick);
    const x = xs.reduce((best, v) => (Math.abs(v - s) < Math.abs(best - s) ? v : best), xs[0]);
    const end = s > x ? pointAtS(path, 0) : pointAtS(path, path.length);
    const parts = E.breakDraft(d, pointAtS(path, x), end);
    if (!Array.isArray(parts) || !parts.length) return { why: 'It could not be cut there' };
    let keep = parts[0], bd = Infinity;
    for (const p of parts) { const pp = E.pathOf(p); if (!pp) continue; const dd = Math.min(...pp.elems.map((el) => nearestOnElem(el, pick)?.d ?? Infinity)); if (dd < bd) { bd = dd; keep = p; } }
    return { ent: { ...keep, ...(d.id ? { id: d.id } : {}) } };
  }
  // the end nearer the boundary runs on to it
  const a = pointAtS(path, 0), z = pointAtS(path, path.length);
  const na = nearestOnElem(b, a)?.d ?? Infinity, nz = nearestOnElem(b, z)?.d ?? Infinity;
  const r = E.extendDraft(d, [b], na <= nz ? a : z);
  if (!r || r.why) return r || { why: 'It meets nothing that way' };
  return { ent: r };
}

// ------------------------------------------------------------------------------------------ the tool shell

/** What every MODIFY tool is on the engine: no line style, color or Draw On; the paper's frame; its own key and command. */
function M(spec) {
  return { noStyle: true, noColor: true, noPlace: true, paperOnly: true, typedFirst: false, ...spec, cmdId: `dw.dm.${spec.name}` };
}

/** A window's mark (a crossing one dashed), paper. */
function boxMark(w, b) {
  const k = 1 / (PPI * w.zoom);
  const x = Math.min(b.q0[0], b.q[0]), y = Math.min(b.q0[1], b.q[1]);
  const crossing = b.q[0] < b.q0[0];
  return `<rect x="${f4(x)}" y="${f4(y)}" width="${f4(Math.abs(b.q[0] - b.q0[0]))}" height="${f4(Math.abs(b.q[1] - b.q0[1]))}" fill="rgba(47,143,216,.08)" stroke="#2f8fd8" stroke-width="${f4(k)}"${crossing ? ` stroke-dasharray="${f4(4 * k)}"` : ''}/>`;
}

/** The drafting a window takes: inside it (dragged left to right) or touching it too (right to left, crossing). */
function inWindow(w, q0, q1) {
  const x0 = Math.min(q0[0], q1[0]), x1 = Math.max(q0[0], q1[0]), y0 = Math.min(q0[1], q1[1]), y1 = Math.max(q0[1], q1[1]);
  const crossing = q1[0] < q0[0];
  const out = [];
  for (const s of w.model?.drafts || []) {
    const b = s.bbox;
    if (!b) continue;
    const inside = b[0] >= x0 && b[1] >= y0 && b[2] <= x1 && b[3] <= y1;
    const touches = b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0;
    if (inside || (crossing && touches)) out.push(s.id);
  }
  return out;
}

/**
 * A tool on the drafting picked: what is picked already, else picked in the tool - a click picks (or lets go) an item, a
 * window takes several, Enter (or Space) goes on to the tool. spec.picked(c) runs then (Join, Explode: at once).
 */
function onPicks(spec) {
  const T = M(spec);
  const verb = spec.verb || spec.title.toLowerCase();
  T.start = (c) => {
    c.picking = !picked(c.w).length;
    spec.start?.(c);
    if (!c.picking && spec.picked) spec.picked(c);
  };
  T.down = (c, q, e) => {
    if (!c.picking) return spec.down ? spec.down(c, q, e) : false;
    c.extra.box = { q0: q, q };
    return true;
  };
  T.move = (c) => { if (c.picking) { if (c.extra.box) c.extra.box.q = c.rawQ; return; } spec.move?.(c); };
  T.up = (c, q, e) => {
    if (!c.picking) return spec.up?.(c, q, e);
    const b = c.extra.box;
    c.extra.box = null;
    if (!b) return;
    const w = c.w;
    if (dist(b.q0, q) < w.tolPaper) {
      const hit = draftUnder(w, q);
      if (hit) { if (w.sel.has(hit.d.id)) w.sel.delete(hit.d.id); else w.sel.add(hit.d.id); }
    } else for (const id of inWindow(w, b.q0, q)) w.sel.add(id);
    w.render();
  };
  T.enter = (c) => {
    if (c.picking) {
      if (!picked(c.w).length) { toast(`Pick the drafting to ${verb} first`, 'info', 2000); return; }
      c.picking = false;
      if (spec.picked) spec.picked(c);
      return;
    }
    if (spec.enter) spec.enter(c); else finishRun(c);
  };
  T.key = (c, e) => {
    if (c.picking && e.key === ' ') { T.enter(c); return true; }
    return spec.key?.(c, e) || false;
  };
  T.hint = (c) => (c.picking ? `${spec.title[0]}${spec.title.slice(1).toLowerCase()}: pick the drafting to ${verb} (a click, or a window), then Enter`
    : (typeof spec.hint === 'function' ? spec.hint(c) : spec.hint));
  T.overlay = (c) => (c.picking && c.extra.box ? boxMark(c.w, c.extra.box) : '') + (spec.overlay?.(c) || '');
  T.click = (c, p, e) => (c.picking ? null : spec.click?.(c, p, e));
  T.preview = (c) => (c.picking ? [] : spec.preview?.(c) || []);
  return T;
}

/** The picked drafting moved by M (the paper's frame) as previews (in their own frames). */
const ghosts = (c, Mx) => (Mx ? picked(c.w).map(({ d, X }) => ({ ...mapEnt(d, Mx, X), _X: X })) : []);

/** The middle of the picked drafting's boxes on the paper, in the paper's frame. */
function picksMiddle(w) {
  let b = null;
  for (const { d } of picked(w)) {
    const s = shapeOf(w, d.id);
    if (!s?.bbox) continue;
    b = b ? [Math.min(b[0], s.bbox[0]), Math.min(b[1], s.bbox[1]), Math.max(b[2], s.bbox[2]), Math.max(b[3], s.bbox[3])] : [...s.bbox];
  }
  return b ? toPF([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]) : null;
}

/** A point mark (a center, a base point) on the overlay: a cross in a circle. */
function pointMark(w, pf, color = ORANGE) {
  const q = fromPF(pf), k = 1 / (PPI * w.zoom), r = 5 * k;
  return `<circle cx="${f4(q[0])}" cy="${f4(q[1])}" r="${f4(r)}" fill="none" stroke="${color}" stroke-width="${f4(1.4 * k)}"/><path d="M${f4(q[0] - r * 1.5)} ${f4(q[1])}H${f4(q[0] + r * 1.5)}M${f4(q[0])} ${f4(q[1] - r * 1.5)}V${f4(q[1] + r * 1.5)}" stroke="${color}" stroke-width="${f4(k)}"/>`;
}

/** A dashed line on the overlay between two points of the paper's frame. */
function dashLine(w, a, b, color = ORANGE) {
  const k = 1 / (PPI * w.zoom), A = fromPF(a), B = fromPF(b);
  return `<line x1="${f4(A[0])}" y1="${f4(A[1])}" x2="${f4(B[0])}" y2="${f4(B[1])}" stroke="${color}" stroke-width="${f4(k)}" stroke-dasharray="${f4(4 * k)} ${f4(3 * k)}"/>`;
}

/** (0.108.0) A measure's dashed leg: in the level red / plumb green with the Horizontal / Vertical symbol when it is level / plumb. */
function legLine(w, a, b) {
  const A = fromPF(a), B = fromPF(b), lc = legCue(w, A, B);
  return lc ? dashLine(w, a, b, lc.tint) + lc.svg : dashLine(w, a, b);
}

/** Words on the overlay at a paper-frame point, screen-sized, with a white halo. */
function label(w, pf, text, { color = ORANGE, dy = -8 } = {}) {
  const k = 1 / (PPI * w.zoom), q = fromPF(pf);
  const esc = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<text x="${f4(q[0] + 6 * k)}" y="${f4(q[1] + dy * k)}" font-size="${f4(11.5 * k)}" font-family="Arial, Helvetica, sans-serif" font-weight="600" fill="${color}" stroke="#fff" stroke-width="${f4(3 * k)}" paint-order="stroke" stroke-linejoin="round">${esc}</text>`;
}

/** A number typed (a count, degrees, a scale): its value, or NaN. */
const num = (t) => { const v = Number(String(t).trim().replace(/deg$|°$/i, '')); return Number.isFinite(v) ? v : NaN; };

// ------------------------------------------------------------------------------------------ the tools

export const MODIFY_TOOLS = {};
const def = (spec) => { MODIFY_TOOLS[spec.name] = spec; return spec; };

// ---------------------------------------------------------------- Move, Copy
const moveSpec = (copy) => onPicks({
  name: copy ? 'copy' : 'move', title: copy ? 'COPY' : 'MOVE', icon: copy ? 'copy' : 'move-translate', verb: copy ? 'copy' : 'move',
  info: copy ? 'Click the point it is copied from, then where each copy goes (or type how far: 10\'6", 3\'<45). Multiple: copy after copy until Enter (Esc lets go of the point it is copied from).'
    : 'Click the point it moves from, then where it goes, or type how far toward the pointer (10\'6", 3\'<45).',
  fields: copy ? (dlg, mem, field) => { field('multi', dlg.check('dmmulti', 'Multiple', mem.multi ?? true)); } : null,
  hint: (c) => (c.pts.length ? `${copy ? 'Copy' : 'Move'}: click where it goes, or type how far` : `${copy ? 'Copy' : 'Move'}: click the point it ${copy ? 'is copied' : 'moves'} from`),
  click: async (c, p) => {
    c.pts.push(p);
    if (c.pts.length < 2) return;
    const Mx = E.mMove(sub(c.pts[1], c.pts[0]));
    const list = picked(c.w);
    if (copy) {
      await commit(c, 'Copy', { add: list.map(({ d, X }) => fresh(mapEnt(d, Mx, X))) });
      if (c.opt('multi')) { c.pts = [c.pts[0]]; return; }
    } else await commit(c, 'Move', { update: draftsMoved(list, sub(c.pts[1], c.pts[0])) });
    finishRun(c);
  },
  preview: (c) => (c.pts.length && c.cur ? ghosts(c, E.mMove(sub(c.cur, c.pts[0]))) : []),
});
def(moveSpec(false));
def(moveSpec(true));

// ---------------------------------------------------------------- Rotate
def(onPicks({
  name: 'rotate', title: 'ROTATE', icon: 'move-rotate', verb: 'turn', typedFirst: true,
  info: 'It turns about the middle of what is picked: Space (or Place Center) puts the center where you click next. Click where the angle starts, then where it ends, or type the angle (degrees, counterclockwise) and press Enter.',
  fields: (dlg, mem, field, c) => {
    field('copy', dlg.check('dmcopy', 'Copy', mem.copy ?? false));
    dlg.button('Place Center', () => { c.extra.placing = true; c.w.hint('Rotate: click the center of rotation'); });
  },
  start: (c) => { c.extra.center = null; },
  picked: (c) => { c.extra.center = picksMiddle(c.w); },
  from: (c) => c.extra.center && !c.extra.placing ? fromPF(c.extra.center) : null,
  key: (c, e) => { if (e.key === ' ' && !c.typed) { c.extra.placing = true; return true; } return false; },
  hint: (c) => (c.extra.placing ? 'Rotate: click the center of rotation' : c.pts.length ? 'Rotate: click where the angle ends, or type the angle' : 'Rotate: click where the angle starts, or type the angle (Space: the center)'),
  angleNow: (c) => {
    const C = c.extra.center;
    if (!C || !c.pts.length || !c.cur) return 0;
    return Math.atan2(c.cur[1] - C[1], c.cur[0] - C[0]) - Math.atan2(c.pts[0][1] - C[1], c.pts[0][0] - C[0]);
  },
  turn: async (c, ang) => {
    const C = c.extra.center;
    if (!C || !Number.isFinite(ang)) return;
    const Mx = E.mRotate(C, ang);
    const list = picked(c.w);
    if (c.opt('copy')) await commit(c, 'Rotate', { add: list.map(({ d, X }) => fresh(mapEnt(d, Mx, X))) });
    else await commit(c, 'Rotate', { update: draftsTurned(list, C, ang) });
    finishRun(c);
  },
  click: async (c, p) => {
    if (c.extra.placing || !c.extra.center) { c.extra.center = p; c.extra.placing = false; c.pts = []; return; }
    c.pts.push(p);
    if (c.pts.length < 2) return;
    const T = MODIFY_TOOLS.rotate;
    const C = c.extra.center;
    const ang = Math.atan2(c.pts[1][1] - C[1], c.pts[1][0] - C[0]) - Math.atan2(c.pts[0][1] - C[1], c.pts[0][0] - C[0]);
    await T.turn(c, ang);
  },
  typedText: (c, t) => { const v = num(t); if (!Number.isFinite(v)) return false; MODIFY_TOOLS.rotate.turn(c, (v * Math.PI) / 180); return true; },
  preview: (c) => (c.pts.length && c.extra.center ? ghosts(c, E.mRotate(c.extra.center, MODIFY_TOOLS.rotate.angleNow(c))) : []),
  overlay: (c) => {
    const C = c.extra.center;
    if (!C || c.extra.placing) return '';
    let s = pointMark(c.w, C);
    if (c.pts.length) s += dashLine(c.w, C, c.pts[0]);
    if (c.pts.length && c.cur) s += dashLine(c.w, C, c.cur) + label(c.w, c.cur, `${Math.round((MODIFY_TOOLS.rotate.angleNow(c) * 1800) / Math.PI) / 10}°`);
    return s;
  },
}));

// ---------------------------------------------------------------- Mirror
const mirrorBy = async (c, a, b) => {
  const Mx = E.mMirror(a, b);
  if (!Mx) return;
  const list = picked(c.w);
  if (c.opt('copy')) await commit(c, 'Mirror', { add: list.map(({ d, X }) => fresh(mapEnt(d, Mx, X))) });
  else await commit(c, 'Mirror', { update: list.map(({ d, X }) => mapEnt(d, Mx, X)) });
  finishRun(c);
};
def(onPicks({
  name: 'mirrorPick', title: 'MIRROR - PICK AXIS', icon: 'sketch-mirror', verb: 'mirror', noSnap: true,
  info: 'Click a line to mirror about: drafting, a duct\'s side or center line, a wall or a grid line. Copy keeps the original too.',
  fields: (dlg, mem, field) => { field('copy', dlg.check('dmcopy', 'Copy', mem.copy ?? true)); },
  hint: 'Mirror: click the line to mirror about',
  click: async (c) => {
    const L = anyLineAt(c.w, c.q);
    if (!L) { miss('Click a line to mirror about', 2000); return; }
    await mirrorBy(c, toPF(L.a), toPF(L.b));
  },
  preview: (c) => { const L = c.q && anyLineAt(c.w, c.q); return L ? ghosts(c, E.mMirror(toPF(L.a), toPF(L.b))) : []; },
}));
def(onPicks({
  name: 'mirrorDraw', title: 'MIRROR - DRAW AXIS', icon: 'sketch-mirror', verb: 'mirror',
  info: 'Click two points on the line to mirror about. Copy keeps the original too.',
  fields: (dlg, mem, field) => { field('copy', dlg.check('dmcopy', 'Copy', mem.copy ?? true)); },
  hint: (c) => (c.pts.length ? 'Mirror: click the axis\'s second point' : 'Mirror: click the axis\'s first point'),
  click: async (c, p) => { c.pts.push(p); if (c.pts.length === 2 && dist(c.pts[0], c.pts[1]) > 1e-9) await mirrorBy(c, c.pts[0], c.pts[1]); },
  preview: (c) => (c.pts.length && c.cur && dist(c.pts[0], c.cur) > 1e-9 ? ghosts(c, E.mMirror(c.pts[0], c.cur)) : []),
  overlay: (c) => (c.pts.length && c.cur ? dashLine(c.w, c.pts[0], c.cur) : ''),
}));

// ---------------------------------------------------------------- Scale
def(onPicks({
  name: 'scale', title: 'SCALE', icon: 'sketch-scale', verb: 'scale', typedFirst: true,
  info: 'Numerical: click the base point and it is scaled by Scale (2 = twice as big). Graphical: click the base point, a point at the length now, then where that length goes. Typing a number and Enter scales by it.',
  fields: (dlg, mem, field) => {
    field('mode', dlg.seg('dmscmode', 'Mode', [{ value: 'num', label: 'Numerical' }, { value: 'graph', label: 'Graphical' }], mem.mode ?? 'num'));
    field('factor', dlg.value('dmscale', 'Scale', { kind: 'scalar', expr: mem.factor ?? '2' }));
    field('copy', dlg.check('dmcopy', 'Copy', mem.copy ?? false));
  },
  hint: (c) => (c.opt('mode') === 'graph' ? ['Scale: click the base point', 'Click a point at the length it is now', 'Click where that length goes'][c.pts.length] : 'Scale: click the base point (or type the scale)'),
  by: async (c, base, k) => {
    if (!(k > 1e-9) || !Number.isFinite(k)) { toast('The scale must be more than 0', 'info', 2000); return; }
    const Mx = E.mScale(base, k);
    const list = picked(c.w);
    if (c.opt('copy')) await commit(c, 'Scale', { add: list.map(({ d, X }) => fresh(mapEnt(d, Mx, X))) });
    else await commit(c, 'Scale', { update: list.map(({ d, X }) => mapEnt(d, Mx, X)) });
    finishRun(c);
  },
  click: async (c, p) => {
    c.pts.push(p);
    const T = MODIFY_TOOLS.scale;
    if (c.opt('mode') !== 'graph') { await T.by(c, c.pts[0], c.len('factor')); return; }
    if (c.pts.length === 3) { const [b, r, n] = c.pts; const d0 = dist(b, r); if (d0 > 1e-9) await T.by(c, b, dist(b, n) / d0); }
  },
  typedText: (c, t) => {
    const v = num(t);
    if (!Number.isFinite(v)) return false;
    const base = c.pts[0] || picksMiddle(c.w);
    if (base) MODIFY_TOOLS.scale.by(c, base, v);
    return true;
  },
  preview: (c) => {
    if (c.opt('mode') === 'graph' && c.pts.length === 2 && c.cur) { const d0 = dist(c.pts[0], c.pts[1]); return d0 > 1e-9 ? ghosts(c, E.mScale(c.pts[0], dist(c.pts[0], c.cur) / d0)) : []; }
    if (c.opt('mode') !== 'graph' && !c.pts.length && c.cur) { const k = c.len('factor'); return k > 0 ? ghosts(c, E.mScale(c.cur, k)) : []; }
    return [];
  },
}));

// ---------------------------------------------------------------- Align
def(M({
  name: 'align', title: 'ALIGN', icon: 'tk-align', noSnap: true,
  info: 'Click the line to line up with (drafting, a duct, a wall, a grid line), then the drafting line to move onto it. The drafting moves square across to it, whole.',
  hint: (c) => (c.extra.ref ? 'Align: click the drafting line to move onto it' : 'Align: click the line to line up with'),
  click: async (c) => {
    const w = c.w;
    if (!c.extra.ref) { const L = anyLineAt(w, c.q); if (!L) { miss('Click a line to line up with', 2000); return; } c.extra.ref = { a: toPF(L.a), b: toPF(L.b) }; return; }
    const hit = draftUnder(w, c.q);
    const L = hit && anyLineAt(w, c.q);
    if (!hit || !L) { miss('Click a drafting line', 2000); return; }
    const r = c.extra.ref, a = toPF(L.a), b = toPF(L.b);
    const ur = unit(sub(r.b, r.a)), ut = unit(sub(b, a));
    if (!ur || !ut || Math.abs(ur[0] * ut[1] - ur[1] * ut[0]) > Math.sin(Math.PI / 180)) { toast('Those two lines are not parallel: Align moves a line onto one that runs the same way', 'info', 3500); return; }
    const n = [-ur[1], ur[0]];
    const off = dot(sub(r.a, a), n);
    c.extra.ref = null;
    await commit(c, 'Align', { update: [mapEnt(hit.d, E.mMove(mul(n, off)), hit.X)] });
  },
  overlay: (c) => (c.extra.ref ? dashLine(c.w, c.extra.ref.a, c.extra.ref.b, '#1f7ac0') : ''),
}));

// ---------------------------------------------------------------- Offset
def(M({
  name: 'offset', title: 'OFFSET', icon: 'sketch-offset', noSnap: true,
  info: 'Numerical: point at a drafting line, arc, circle or polyline - the copy shows on the side the pointer is - and click. Graphical: click it, then click where the copy goes through. The distance is in the units of what you click (real inches on a view, paper inches on the paper).',
  fields: (dlg, mem, field) => {
    field('mode', dlg.seg('dmofmode', 'Mode', [{ value: 'num', label: 'Numerical' }, { value: 'graph', label: 'Graphical' }], mem.mode ?? 'num'));
    field('dist', dlg.value('dmofdist', 'Offset', { kind: 'length', expr: mem.dist ?? '1\'' }));
    field('copy', dlg.check('dmcopy', 'Copy', mem.copy ?? true));
  },
  hint: (c) => (c.opt('mode') === 'graph' ? (c.extra.target ? 'Offset: click where the copy goes through' : 'Offset: click the drafting to offset') : 'Offset: point at the drafting on the side the copy goes, and click'),
  /** The offset of target {d, X} toward the pointer: in its frame. */
  make: (c, target) => {
    if (!target || !c.q) return null;
    const side = target.X.U(c.rawQ || c.q);
    let D = c.len('dist');
    if (c.opt('mode') === 'graph') {
      const path = E.pathOf(target.d);
      if (!path) return null;
      D = Math.min(...path.elems.map((el) => nearestOnElem(el, side)?.d ?? Infinity));
    }
    if (!(D > 1e-9) || !Number.isFinite(D)) return null;
    return E.offsetDraft(target.d, D, side);
  },
  click: async (c) => {
    const w = c.w, T = MODIFY_TOOLS.offset;
    if (c.opt('mode') === 'graph' && !c.extra.target) { const hit = draftUnder(w, c.q); if (hit) c.extra.target = hit; else miss('Click a drafting line, arc, circle or polyline', 2000); return; }
    const target = c.opt('mode') === 'graph' ? c.extra.target : draftUnder(w, c.rawQ || c.q);
    if (!target) { toast('Point at a drafting line, arc, circle or polyline', 'info', 2000); return; }
    const o = T.make(c, target);
    c.extra.target = null;
    if (!o) { toast('That cannot be offset that far', 'info', 2000); return; }
    if (c.opt('copy')) await commit(c, 'Offset', { add: [fresh(o)] });
    else await commit(c, 'Offset', { update: [{ ...o, id: target.d.id }] });
  },
  preview: (c) => {
    const target = c.opt('mode') === 'graph' ? c.extra.target : (c.rawQ ? draftUnder(c.w, c.rawQ, { pinned: true }) : null);
    const o = target && !target.d.pinned ? MODIFY_TOOLS.offset.make(c, target) : null;
    return o ? [{ ...o, _X: target.X }] : [];
  },
}));

// ---------------------------------------------------------------- Array
def(onPicks({
  name: 'array', title: 'ARRAY', icon: 'sketch-pattern-rect', verb: 'array',
  info: 'Rectangular: rows and columns at the spacings (in the units of the drafting picked: real inches on a view), OK or Enter makes them. Polar: click the center, then OK. Path: click a line, arc, polyline or a duct\'s center line to copy along, then OK.',
  fields: (dlg, mem, field, c) => {
    const type = field('type', dlg.seg('dmartype', 'Type', [{ value: 'rect', label: 'Rectangular' }, { value: 'polar', label: 'Polar' }, { value: 'path', label: 'Path' }], mem.type ?? 'rect'));
    field('rows', dlg.value('dmarrows', 'Rows', { kind: 'count', expr: mem.rows ?? '1' }));
    field('cols', dlg.value('dmarcols', 'Columns', { kind: 'count', expr: mem.cols ?? '4' }));
    field('dy', dlg.value('dmardy', 'Row Spacing', { kind: 'length', expr: mem.dy ?? '2\'' }));
    field('dx', dlg.value('dmardx', 'Column Spacing', { kind: 'length', expr: mem.dx ?? '2\'' }));
    field('count', dlg.value('dmarcount', 'Count', { kind: 'count', expr: mem.count ?? '6' }));
    field('fill', dlg.value('dmarfill', 'Fill Angle', { kind: 'angle', expr: mem.fill ?? '360 deg' }));
    field('rot', dlg.check('dmarrot', 'Rotate Items', mem.rot ?? true));
    field('align', dlg.check('dmaralign', 'Align to Path', mem.align ?? true));
    const show = () => {
      const t = type.value;
      for (const id of ['dmarrows', 'dmarcols', 'dmardy', 'dmardx']) dlg.show(id, t === 'rect');
      dlg.show('dmarcount', t !== 'rect');
      for (const id of ['dmarfill', 'dmarrot']) dlg.show(id, t === 'polar');
      dlg.show('dmaralign', t === 'path');
      c.extra.center = null; c.extra.path = null;
      c.w.renderOverlay();
    };
    dlg.onChange((id) => { if (id === 'dmartype') show(); else c.w.renderOverlay(); });
    setTimeout(show, 0);
  },
  hint: (c) => ({ rect: 'Array: set the rows, columns and spacings; OK or Enter makes them', polar: c.extra.center ? 'Array: OK or Enter makes them (click: another center)' : 'Array: click the center', path: c.extra.path ? 'Array: OK or Enter makes them (click: another path)' : 'Array: click the path to copy along' })[c.opt('type')] || '',
  copies: (c) => {
    const list = picked(c.w);
    if (!list.length) return [];
    const t = c.opt('type');
    const out = [];
    const s0 = list[0].X.s || 1;
    for (const { d, X } of list) {
      const { F, Fi } = frameMats(X);
      const dPF = E.transformDraft(d, F);
      let made = [];
      if (t === 'rect') {
        const rows = Math.max(1, Math.round(c.len('rows'))), cols = Math.max(1, Math.round(c.len('cols')));
        if (rows * cols > 400) continue;
        made = E.arrayRect(dPF, rows, cols, c.len('dx') * s0, c.len('dy') * s0) || [];
      } else if (t === 'polar' && c.extra.center) {
        const n = Math.max(2, Math.min(400, Math.round(c.len('count'))));
        const fill = (c.len('fill') * Math.PI) / 180;
        made = E.arrayPolar(dPF, c.extra.center, n, Math.abs(fill) > 1e-9 ? fill : TAU, !!c.opt('rot')) || [];
      } else if (t === 'path' && c.extra.path) {
        const n = Math.max(2, Math.min(400, Math.round(c.len('count'))));
        made = E.arrayPath(dPF, c.extra.path, n, !!c.opt('align')) || [];
      }
      for (const m of made) out.push({ ent: E.transformDraft(m, Fi), X });
    }
    return out;
  },
  click: (c, p) => {
    const t = c.opt('type');
    if (t === 'polar') c.extra.center = p;
    if (t === 'path') {
      const hit = draftUnder(c.w, c.q, { pinned: true });
      const path = hit ? E.pathOf(E.transformDraft(hit.d, frameMats(hit.X).F)) : null;
      if (path) { c.extra.path = path.elems; return; }
      const cv = anyCurveAt(c.w, c.q);
      if (cv) { c.extra.path = [elToPF(cv.el)].filter(Boolean); return; }
      miss('Click a line, arc, polyline or a duct\'s center line', 2000);
    }
  },
  enter: (c) => MODIFY_TOOLS.array.make(c),
  okEnter: true,
  make: async (c) => {
    const made = MODIFY_TOOLS.array.copies(c);
    if (!made.length) { toast(c.opt('type') === 'polar' ? 'Click the center first' : c.opt('type') === 'path' ? 'Click the path first' : 'Nothing to make', 'info', 2000); return; }
    await commit(c, 'Array', { add: made.map((m) => fresh(m.ent)) });
    finishRun(c);
  },
  preview: (c) => MODIFY_TOOLS.array.copies(c).map((m) => ({ ...m.ent, _X: m.X })),
  overlay: (c) => (c.extra.center ? pointMark(c.w, c.extra.center) : ''),
}));

// ---------------------------------------------------------------- Trim, Extend (every line cuts)
/** The cutting edges or boundaries of drafting item {d, X} (in its frame): everything on the sheet near it, or along its way. */
function edgesFor(w, hit, { reach = 0 } = {}) {
  const s = shapeOf(w, hit.d.id);
  const b = s?.bbox || [0, 0, w.drawing.w, w.drawing.h];
  const box = reach ? [b[0] - reach, b[1] - reach, b[2] + reach, b[3] + reach] : b;
  return curvesNear(w, box, hit.d.id).map((el) => elemToFrame(el, hit.X)).filter(Boolean);
}
const trimAt = async (c, q) => {
  const w = c.w;
  const hit = draftUnder(w, q);
  if (!hit) { miss('Click the part of a drafting line to cut away', 2000); return; }
  const r = E.trimDraft(hit.d, edgesFor(w, hit), hit.X.U(q));
  if (!r || r.why) { toast(r?.why || 'Nothing cuts it there', 'info', 2500); return; }
  await commit(c, 'Trim', { remove: [hit.d.id], add: r.keep.map(fresh) });
};
const extendAt = async (c, q) => {
  const w = c.w;
  const hit = draftUnder(w, q);
  if (!hit) { miss('Click near the end of a drafting line or arc to carry on', 2000); return; }
  const r = E.extendDraft(hit.d, edgesFor(w, hit, { reach: Math.max(w.drawing.w, w.drawing.h) }), hit.X.U(q));
  if (!r || r.why) { toast(r?.why || 'It meets nothing that way', 'info', 2500); return; }
  await commit(c, 'Extend', { update: [{ ...r, id: hit.d.id }] });
};
const trimPreview = (c, extend) => {
  const w = c.w, q = c.rawQ;
  if (!q) return [];
  const hit = draftUnder(w, q, { pinned: true });
  if (!hit || hit.d.pinned) return [];
  if (extend) { const r = E.extendDraft(hit.d, edgesFor(w, hit, { reach: Math.max(w.drawing.w, w.drawing.h) }), hit.X.U(q)); return r && !r.why ? [{ ...r, _X: hit.X }] : []; }
  const r = E.trimDraft(hit.d, edgesFor(w, hit), hit.X.U(q));
  return r && !r.why ? [{ ...hit.d, _X: hit.X, _hl: true }, ...r.keep.map((k) => ({ ...k, _X: hit.X }))] : [];
};
def(M({
  name: 'trim', title: 'TRIM', icon: 'trim', noSnap: true,
  info: 'Click the piece of drafting to cut away: every line on the sheet cuts it - drafting, a duct, the background, a view\'s edges. Shift + click carries a line on instead (Extend).',
  hint: 'Trim: click the piece to cut away (Shift: extend it instead); Enter or Esc ends',
  click: async (c, p, e) => { if (e?.shiftKey) await extendAt(c, c.rawQ || c.q); else await trimAt(c, c.rawQ || c.q); },
  preview: (c) => trimPreview(c, !!c.rawE?.shiftKey),
}));
def(M({
  name: 'extend', title: 'EXTEND', icon: 'extend', noSnap: true,
  info: 'Click near the end of a drafting line or arc: it carries on to the first line it meets that way - drafting, a duct, the background, a view\'s edges. Shift + click cuts away instead (Trim).',
  hint: 'Extend: click near the end to carry on (Shift: trim instead); Enter or Esc ends',
  click: async (c, p, e) => { if (e?.shiftKey) await trimAt(c, c.rawQ || c.q); else await extendAt(c, c.rawQ || c.q); },
  preview: (c) => trimPreview(c, !c.rawE?.shiftKey),
}));

// ---------------------------------------------------------------- Trim/Extend Single, Multiple (the part clicked stays)
const teSpec = (multi) => M({
  name: multi ? 'trimMulti' : 'trimSingle', title: multi ? 'TRIM/EXTEND MULTIPLE ELEMENTS' : 'TRIM/EXTEND SINGLE ELEMENT', icon: 'trim', noSnap: true,
  info: multi ? 'Click the boundary (any line: drafting, a duct, a wall), then each drafting line to trim or extend to it - click the part that stays. Enter: a new boundary.'
    : 'Click the boundary (any line: drafting, a duct, a wall), then the drafting line to trim or extend to it - click the part that stays.',
  hint: (c) => (c.extra.b ? `Trim/Extend: click the drafting to trim or extend (the part that stays)${multi ? '; Enter: a new boundary' : ''}` : 'Trim/Extend: click the boundary'),
  click: async (c) => {
    const w = c.w, q = c.rawQ || c.q;
    if (!c.extra.b) { const cv = anyCurveAt(w, q); if (!cv) { miss('Click a line for the boundary', 2000); return; } c.extra.b = cv; return; }
    const hit = draftUnder(w, q);
    if (!hit) { miss('Click a drafting line, arc or polyline', 2000); return; }
    const r = trimExtendTo(hit.d, elemToFrame(c.extra.b.el, hit.X), hit.X.U(q));
    if (r?.why) { toast(r.why, 'info', 2500); return; }
    if (!multi) c.extra.b = null;
    await commit(c, 'Trim/Extend', { update: [{ ...r.ent, id: hit.d.id }] });
  },
  enter: (c) => { if (c.extra.b) { c.extra.b = null; c.w.renderOverlay(); } else finishRun(c); },
  preview: (c) => {
    const w = c.w, q = c.rawQ;
    if (!c.extra.b || !q) return [];
    const hit = draftUnder(w, q, { pinned: true });
    if (!hit || hit.d.pinned) return [];
    const r = trimExtendTo(hit.d, elemToFrame(c.extra.b.el, hit.X), hit.X.U(q));
    return r?.ent ? [{ ...r.ent, _X: hit.X }] : [];
  },
  overlay: (c) => {
    const el = c.extra.b?.el;
    if (!el) return '';
    const k = 1 / (PPI * c.w.zoom);
    const st = `fill="none" stroke="#1f7ac0" stroke-width="${f4(3 * k)}" stroke-opacity=".7"`;
    if (el.t === 'line') return `<line x1="${f4(el.a[0])}" y1="${f4(el.a[1])}" x2="${f4(el.b[0])}" y2="${f4(el.b[1])}" ${st}/>`;
    return `<circle cx="${f4(el.c[0])}" cy="${f4(el.c[1])}" r="${f4(el.r)}" ${st}/>`;
  },
});
def(teSpec(false));
def(teSpec(true));

// ---------------------------------------------------------------- Trim/Extend to Corner, Fillet, Chamfer (two picks)
/** Two drafting items in the first one's frame: the second seen there, and back again. */
function pairIn(a, b) {
  if (!a || !b) return null;
  const d2 = reframe(b.d, b.X, a.X);
  return { d1: a.d, d2, X: a.X, back: (x) => reframe(x, a.X, b.X) };
}
const twoPick = ({ name, title, icon, info, verb, fields, act }) => M({
  name, title, icon, info, noSnap: true, fields,
  hint: (c) => (c.extra.first ? `${verb}: click the second line (the part that stays)` : `${verb}: click the first line (the part that stays)`),
  click: async (c) => {
    const w = c.w, q = c.rawQ || c.q;
    const hit = draftUnder(w, q);
    if (!hit) { miss('Click a drafting line', 2000); return; }
    if (!c.extra.first) { c.extra.first = { ...hit, q }; return; }
    const a = c.extra.first;
    c.extra.first = null;
    await act(c, a, { ...hit, q });
  },
  overlay: (c) => (c.extra.first ? pointMark(c.w, toPF(c.extra.first.q), '#1f7ac0') : ''),
});
/** Two drafting lines (or two sides of a polyline) worked on in one frame, each kept in its own. */
async function twoLines(c, a, b, label, fn) {
  if (a.d.id === b.d.id) { miss('Click two different lines', 2000); return false; }
  const P = pairIn(a, b);
  const r = fn(P.d1, a.X.U(a.q), P.d2, a.X.U(b.q));
  if (!r || r.why) { toast(r?.why || `${label}: those two do not meet`, 'info', 2500); return true; }
  const [n1, n2, extra] = r.ents;
  await commit(c, label, { update: [{ ...n1, id: a.d.id }, { ...P.back(n2), id: b.d.id }], add: extra ? [{ ...fresh(extra), style: a.d.style || 'thin', ...(a.d.view ? { view: a.d.view } : {}) }] : [] });
  return true;
}
def(twoPick({
  name: 'corner', title: 'TRIM/EXTEND TO CORNER', icon: 'extend', verb: 'Corner',
  info: 'Click two drafting lines on the parts that stay: each runs on, or is cut back, to where they meet.',
  act: (c, a, b) => twoLines(c, a, b, 'Trim/Extend to Corner', (d1, p1, d2, p2) => E.filletDrafts(d1, p1, d2, p2, 0)),
}));
def(twoPick({
  name: 'fillet', title: 'FILLET', icon: 'sketch-fillet', verb: 'Fillet',
  info: 'Click two drafting lines (or two sides of a polyline) on the parts that stay: an arc of the radius rounds the corner. Radius 0: a sharp corner. Trim off keeps the lines as they are.',
  fields: (dlg, mem, field) => {
    field('r', dlg.value('dmfilr', 'Radius', { kind: 'length', expr: mem.r ?? '6"' }));
    field('trim', dlg.check('dmfiltrim', 'Trim', mem.trim ?? true));
  },
  act: async (c, a, b) => {
    const r = Math.max(0, c.len('r'));
    if (a.d.id === b.d.id && a.d.kind === 'pline') {
      // two sides of one polyline: the corner between them
      const X = a.X, pa = X.U(a.q), pb = X.U(b.q), pts = a.d.pts || [];
      let vi = -1, bd = Infinity;
      for (let i = 0; i < pts.length; i++) { const d = dist(pts[i], pa) + dist(pts[i], pb); if (d < bd) { bd = d; vi = i; } }
      const res = vi >= 0 ? E.filletPline(a.d, pts[vi], r) : null;
      if (!res || res.why) { toast(res?.why || 'That corner cannot be rounded', 'info', 2500); return; }
      await commit(c, 'Fillet', { update: [{ ...res, id: a.d.id }] });
      return;
    }
    if (!c.opt('trim')) {
      const P = pairIn(a, b);
      const res = E.filletDrafts(P.d1, a.X.U(a.q), P.d2, a.X.U(b.q), r);
      if (!res || res.why) { toast(res?.why || 'Those two do not meet', 'info', 2500); return; }
      if (res.ents[2]) await commit(c, 'Fillet', { add: [{ ...fresh(res.ents[2]), style: a.d.style || 'thin', ...(a.d.view ? { view: a.d.view } : {}) }] });
      return;
    }
    await twoLines(c, a, b, 'Fillet', (d1, p1, d2, p2) => E.filletDrafts(d1, p1, d2, p2, r));
  },
}));
def(twoPick({
  name: 'chamfer', title: 'CHAMFER', icon: 'chamfer', verb: 'Chamfer',
  info: 'Click two drafting lines on the parts that stay: the corner is cut off the two distances back from it.',
  fields: (dlg, mem, field) => {
    field('d1', dlg.value('dmchd1', 'Distance 1', { kind: 'length', expr: mem.d1 ?? '3"' }));
    field('d2', dlg.value('dmchd2', 'Distance 2', { kind: 'length', expr: mem.d2 ?? '3"' }));
  },
  act: (c, a, b) => twoLines(c, a, b, 'Chamfer', (d1, p1, d2, p2) => E.chamferDrafts(d1, p1, d2, p2, Math.max(0, c.len('d1')), Math.max(0, c.len('d2')))),
}));
def(twoPick({
  name: 'blend', title: 'BLEND CURVE', icon: 'spline', verb: 'Blend',
  info: 'Click near the end of a drafting line, arc or polyline, then near the end of another: a smooth curve joins the two ends.',
  act: async (c, a, b) => {
    const P = pairIn(a, b);
    const r = E.blendCurve(P.d1, a.X.U(a.q), P.d2, a.X.U(b.q));
    if (!r || r.why) { toast(r?.why || 'Those cannot be blended', 'info', 2500); return; }
    await commit(c, 'Blend Curve', { add: [{ ...fresh(r), style: a.d.style || 'thin', ...(a.d.view ? { view: a.d.view } : {}) }] });
  },
}));

// ---------------------------------------------------------------- Break, Break at Point, Split with Gap
def(M({
  name: 'break', title: 'BREAK', icon: 'break',
  info: 'Click the drafting where the break starts, then where it ends: the part between goes (a circle: counterclockwise from the first point).',
  hint: (c) => (c.extra.hit ? 'Break: click where the break ends' : 'Break: click the drafting where the break starts'),
  skipId: () => null,
  click: async (c) => {
    const w = c.w;
    if (!c.extra.hit) { const hit = draftUnder(w, c.q) || draftUnder(w, c.rawQ); if (!hit) { miss('Click a drafting line, arc, circle or polyline', 2000); return; } c.extra.hit = { ...hit, q: c.q }; return; }
    const h0 = c.extra.hit;
    c.extra.hit = null;
    const r = E.breakDraft(h0.d, h0.X.U(h0.q), h0.X.U(c.q));
    if (!Array.isArray(r)) { toast(r?.why || 'That cannot be broken there', 'info', 2500); return; }
    await commit(c, 'Break', { remove: [h0.d.id], add: r.map(fresh) });
  },
  overlay: (c) => (c.extra.hit ? pointMark(c.w, toPF(c.extra.hit.q), '#1f7ac0') : ''),
}));
def(M({
  name: 'breakAt', title: 'BREAK AT POINT', icon: 'break',
  info: 'Click a drafting line, arc or polyline where it splits in two.',
  hint: 'Break at Point: click where the drafting splits; Enter or Esc ends',
  click: async (c) => {
    const hit = draftUnder(c.w, c.q) || draftUnder(c.w, c.rawQ);
    if (!hit) { miss('Click a drafting line, arc or polyline', 2000); return; }
    const p = hit.X.U(c.q);
    const r = E.breakDraft(hit.d, p, p);
    if (!Array.isArray(r)) { toast(r?.why || 'That cannot be split there', 'info', 2500); return; }
    await commit(c, 'Split', { remove: [hit.d.id], add: r.map(fresh) });
  },
}));
def(M({
  name: 'splitGap', title: 'SPLIT WITH GAP', icon: 'break',
  info: 'Click a drafting line where a gap of the width goes. The gap is in the units of what you click (real inches on a view).',
  fields: (dlg, mem, field) => { field('gap', dlg.value('dmgap', 'Joint Gap', { kind: 'length', expr: mem.gap ?? '1"' })); },
  hint: 'Split with Gap: click where the gap goes; Enter or Esc ends',
  click: async (c) => {
    const hit = draftUnder(c.w, c.q) || draftUnder(c.w, c.rawQ);
    if (!hit) { miss('Click a drafting line, arc or polyline', 2000); return; }
    const r = E.splitWithGap(hit.d, hit.X.U(c.q), Math.max(1e-6, c.len('gap')));
    if (!Array.isArray(r)) { toast(r?.why || 'That cannot be split there', 'info', 2500); return; }
    await commit(c, 'Split with Gap', { remove: [hit.d.id], add: r.map(fresh) });
  },
}));

// ---------------------------------------------------------------- Stretch
def(M({
  name: 'stretch', title: 'STRETCH', icon: 'move-p2p',
  info: 'Click two corners of a window over the ends to move, then the base point and where it goes, or type how far. Drafting whole inside the window moves; drafting the window crosses stretches.',
  hint: (c) => (!c.extra.box ? 'Stretch: click the first corner of the window over what stretches' : c.extra.box.q1 ? (c.pts.length ? 'Stretch: click where it goes, or type how far' : 'Stretch: click the base point') : 'Stretch: click the window\'s other corner'),
  click: async (c, p) => {
    if (!c.extra.box) { c.extra.box = { q0: c.q }; return; }
    if (!c.extra.box.q1) { c.extra.box.q1 = c.q; return; }
    c.pts.push(p);
    if (c.pts.length < 2) return;
    const v = sub(c.pts[1], c.pts[0]);
    const ups = MODIFY_TOOLS.stretch.result(c, v);
    await commit(c, 'Stretch', { update: ups.map((u) => u.ent) });
    finishRun(c);
  },
  /** The drafting the window crosses, stretched by v (the paper's frame). */
  result: (c, v) => {
    const w = c.w, b = c.extra.box;
    if (!b?.q1) return [];
    const ids = inWindow(w, [Math.max(b.q0[0], b.q1[0]), b.q0[1]], [Math.min(b.q0[0], b.q1[0]), b.q1[1]]);
    const out = [];
    for (const id of ids) {
      const it = byId(w, id);
      if (!it || it.d.pinned) continue;
      const A = it.X.U(b.q0), B = it.X.U(b.q1);
      const box = [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.max(A[0], B[0]), Math.max(A[1], B[1])];
      const { Fi } = frameMats(it.X);
      const vf = E.mLinear(Fi, v);
      const r = E.stretchDraft(it.d, box, vf);
      if (r && !r.why) out.push({ ent: { ...r, id }, X: it.X });
    }
    return out;
  },
  preview: (c) => (c.pts.length && c.cur ? MODIFY_TOOLS.stretch.result(c, sub(c.cur, c.pts[0])).map((u) => ({ ...u.ent, _X: u.X })) : []),
  overlay: (c) => {
    const b = c.extra.box;
    if (!b) return '';
    return boxMark(c.w, { q0: b.q0, q: b.q1 || c.q || b.q0 });
  },
}));

// ---------------------------------------------------------------- Lengthen
def(M({
  name: 'lengthen', title: 'LENGTHEN', icon: 'extend', noSnap: false, typedFirst: false,
  info: 'Click near the end of a drafting line or arc to change: Delta adds (a minus takes off), Percent makes it that much of its length, Total makes it that long, Dynamic: then click where the end goes. In the units of what you click.',
  fields: (dlg, mem, field) => {
    field('mode', dlg.dropdown('dmlenmode', 'Mode', [{ value: 'delta', label: 'Delta' }, { value: 'percent', label: 'Percent' }, { value: 'total', label: 'Total' }, { value: 'dyn', label: 'Dynamic' }], mem.mode ?? 'delta'));
    field('delta', dlg.value('dmlendelta', 'Delta', { kind: 'length', expr: mem.delta ?? '6"' }));
    field('pct', dlg.value('dmlenpct', 'Percent', { kind: 'scalar', expr: mem.pct ?? '150' }));
    field('total', dlg.value('dmlentot', 'Total', { kind: 'length', expr: mem.total ?? '4\'' }));
    // only the value its mode reads
    const show = (m) => { dlg.show('dmlendelta', m === 'delta'); dlg.show('dmlenpct', m === 'percent'); dlg.show('dmlentot', m === 'total'); };
    dlg.onChange((id, inp) => { if (id === 'dmlenmode') show(inp.value); });
    show(mem.mode ?? 'delta');
  },
  hint: (c) => (c.extra.hit ? 'Lengthen: click where the end goes' : 'Lengthen: click near the end to change; Enter or Esc ends'),
  how: (c) => ({ delta: { delta: c.len('delta') }, percent: { percent: c.len('pct') }, total: { total: c.len('total') } })[c.opt('mode')],
  endOf: (hit, p) => {
    const path = E.pathOf(hit.d);
    if (!path) return 'end';
    return alongOf(path, p) < path.length / 2 ? 'start' : 'end';
  },
  click: async (c) => {
    const w = c.w, T = MODIFY_TOOLS.lengthen;
    if (c.opt('mode') === 'dyn') {
      if (!c.extra.hit) { const hit = draftUnder(w, c.rawQ || c.q); if (!hit) { miss('Click near the end of a drafting line or arc', 2000); return; } c.extra.hit = { ...hit, end: T.endOf(hit, hit.X.U(c.rawQ || c.q)) }; return; }
      const h0 = c.extra.hit;
      c.extra.hit = null;
      const total = T.dynTotal(h0, h0.X.U(c.q));
      if (!(total > 1e-6)) return;
      const r = E.lengthenDraft(h0.d, h0.end, { total });
      if (!r || r.why) { toast(r?.why || 'That cannot be lengthened', 'info', 2500); return; }
      await commit(c, 'Lengthen', { update: [{ ...r, id: h0.d.id }] });
      return;
    }
    const hit = draftUnder(w, c.rawQ || c.q);
    if (!hit) { miss('Click near the end of a drafting line or arc', 2000); return; }
    const r = E.lengthenDraft(hit.d, T.endOf(hit, hit.X.U(c.rawQ || c.q)), T.how(c));
    if (!r || r.why) { toast(r?.why || 'That cannot be lengthened', 'info', 2500); return; }
    await commit(c, 'Lengthen', { update: [{ ...r, id: hit.d.id }] });
  },
  /** Dynamic: the length a line or arc takes to reach (square across from) point p at its end. */
  dynTotal: (h0, p) => {
    const d = h0.d;
    if (d.kind === 'line' || d.kind === 'arrow' || d.kind === 'matchline') {
      const a = h0.end === 'end' ? d.a : d.b, b = h0.end === 'end' ? d.b : d.a;
      const u = unit(sub(b, a));
      return u ? dot(sub(p, a), u) : 0;
    }
    if (d.kind === 'arc') {
      const fixed = h0.end === 'end' ? d.a0 : d.a0 + d.da, sg = h0.end === 'end' ? Math.sign(d.da) : -Math.sign(d.da);
      let t = sg * (Math.atan2(p[1] - d.c[1], p[0] - d.c[0]) - fixed);
      t = ((t % TAU) + TAU) % TAU;
      return t * d.r;
    }
    return 0;
  },
  preview: (c) => {
    const h0 = c.extra.hit;
    if (!h0 || !c.cur) return [];
    const total = MODIFY_TOOLS.lengthen.dynTotal(h0, h0.X.U(c.q));
    const r = total > 1e-6 ? E.lengthenDraft(h0.d, h0.end, { total }) : null;
    return r && !r.why ? [{ ...r, _X: h0.X }] : [];
  },
}));

// ---------------------------------------------------------------- Join, Explode, Reverse, Overkill (on what is picked)
const atOnce = ({ name, title, icon, verb, info, act }) => onPicks({
  name, title, icon, verb, info, hint: `${title[0]}${title.slice(1).toLowerCase()}: pick the drafting, then Enter`,
  picked: async (c) => { try { await act(c, picked(c.w)); } finally { finishRun(c); } },
});
def(atOnce({
  name: 'join', title: 'JOIN', icon: 'joint', verb: 'join',
  info: 'Lines that run on from each other become one line, arcs of one circle one arc, and lines and arcs end to end one polyline.',
  act: async (c, list) => {
    const r = E.joinDrafts(list.map((x) => x.d));
    if (!r?.used?.length) { toast('Nothing to join: their ends must meet', 'info', 2500); return; }
    await commit(c, 'Join', { remove: r.used.map((i) => list[i].d.id), add: r.joined.map(fresh) });
    toast(`${r.used.length} joined into ${r.joined.length}`, 'info', 2000);
  },
}));
def(atOnce({
  name: 'explode', title: 'EXPLODE', icon: 'explode', verb: 'explode',
  info: 'A polyline into lines and arcs, a filled region into its outlines, a double line into lines, a symbol into its lines, circles and arcs (its filled parts into outlines, its text goes), a donut into circles, an arrow into its line and head.',
  act: async (c, list) => {
    const remove = [], adds = [];
    for (const { d, X } of list) {
      const parts = E.explodeDraft(d, 1 / (X.s || 1)) || [];
      if (parts.length === 1 && parts[0].kind === d.kind) continue;
      remove.push(d.id);
      adds.push(...parts.map(fresh));
    }
    if (!remove.length) { toast('Nothing there comes apart', 'info', 2000); return; }
    await commit(c, 'Explode', { remove, add: adds });
  },
}));
def(atOnce({
  name: 'reverse', title: 'REVERSE', icon: 'move-rotate', verb: 'reverse',
  info: 'Lines, arcs, polylines and splines run the other way (an arrow points back; a line style\'s pattern starts from the other end).',
  act: async (c, list) => { await commit(c, 'Reverse', { update: list.map(({ d }) => ({ ...E.reverseDraft(d), id: d.id })) }); },
}));
def(M({
  name: 'overkill', title: 'OVERKILL', icon: 'appearance-remove',
  info: 'Drafting lines drawn twice over each other are taken out, and lines of one style that overlap become one. With nothing picked: every drafting line on the sheet.',
  hint: 'Overkill',
  start: async (c) => {
    const w = c.w;
    const list = picked(w).length ? picked(w) : (w.sheet.drafts || []).filter((d) => !d.pinned).map((d) => ({ d, X: frameOf(d, w.xfs) })).filter((x) => x.X);
    const r = E.overkillDrafts(list.map((x) => x.d));
    const n = (r?.remove?.length || 0);
    if (!n && !r?.replace?.length) { toast('No doubled lines', 'info', 2000); finishRun(c); return; }
    await commit(c, 'Overkill', { remove: r.remove.map((i) => list[i].d.id), update: r.replace.map((x) => ({ ...x.entity, id: list[x.index].d.id })) });
    toast(`${n} doubled ${n === 1 ? 'line' : 'lines'} taken out`, 'info', 2500);
    finishRun(c);
  },
}));

// ---------------------------------------------------------------- Edit Polyline
def(M({
  name: 'pedit', title: 'EDIT POLYLINE', icon: 'dl-polyline',
  info: 'Click a polyline (a line or an arc becomes one). Then click on it to do what Action says, or use the buttons. Enter or Esc ends.',
  fields: (dlg, mem, field, c) => {
    field('act', dlg.dropdown('dmpeact', 'Action', [{ value: 'add', label: 'Add a Vertex' }, { value: 'remove', label: 'Remove a Vertex' }, { value: 'straight', label: 'Straighten a Side' }, { value: 'arc', label: 'Make a Side an Arc' }], mem.act ?? 'add'));
    const T = () => MODIFY_TOOLS.pedit;
    dlg.button('Close / Open', () => T().whole(c, (d) => ({ ...d, closed: !d.closed }), 'Close Polyline'));
    dlg.button('Join What Touches It', () => T().joinTouching(c));
    dlg.button('Straighten All (Decurve)', () => T().whole(c, (d) => ({ ...d, bulges: d.pts.map(() => 0) }), 'Decurve'));
    dlg.button('Make It a Spline', () => T().whole(c, (d) => ({ kind: 'spline', pts: d.pts, closed: !!d.closed, ...(d.style ? { style: d.style } : {}), ...(d.color ? { color: d.color } : {}), ...(d.view ? { view: d.view } : {}) }), 'Spline Fit', true));
    dlg.button('Reverse', () => T().whole(c, (d) => E.reverseDraft(d), 'Reverse'));
  },
  noSnap: false,
  hint: (c) => (c.extra.id ? ({ add: 'Edit Polyline: click a side where the new vertex goes', remove: 'Edit Polyline: click the vertex to take out', straight: 'Edit Polyline: click the side to straighten', arc: c.extra.side != null ? 'Edit Polyline: click a point the arc goes through' : 'Edit Polyline: click the side to make an arc' })[c.opt('act')] : 'Edit Polyline: click the polyline'),
  skipId: (c) => c.extra.id || null,
  target: (c) => byId(c.w, c.extra.id),
  /** A change of the whole polyline. */
  whole: async (c, fn, label, replaceKind = false) => {
    const it = MODIFY_TOOLS.pedit.target(c);
    if (!it) { miss('Click the polyline first', 2000); return; }
    const n = fn(clone(it.d));
    if (!n) return;
    if (replaceKind) { const ids = await commit(c, label, { remove: [it.d.id], add: [n] }); c.extra.id = null; if (ids[0]) c.w.sel.add(ids[0]); return; }
    await commit(c, label, { update: [{ ...n, id: it.d.id }] });
  },
  joinTouching: async (c) => {
    const it = MODIFY_TOOLS.pedit.target(c);
    if (!it) { miss('Click the polyline first', 2000); return; }
    const others = (c.w.sheet.drafts || []).filter((d) => d.id !== it.d.id && (d.view || null) === (it.d.view || null) && !d.pinned && ['line', 'arc', 'pline'].includes(d.kind) && !(d.kind === 'pline' && d.closed));
    const list = [it.d, ...others];
    const r = E.joinDrafts(list);
    const mine = r?.joined?.length ? r : null;
    if (!mine || !r.used.includes(0)) { toast('Nothing touches its ends', 'info', 2000); return; }
    // only the chain the polyline is in
    const ids = await commit(c, 'Join', { remove: r.used.map((i) => list[i].id), add: r.joined.filter(Boolean).map(fresh) });
    c.extra.id = ids.find((id) => byId(c.w, id)?.d.kind === 'pline') || null;
    if (c.extra.id) { c.w.sel.clear(); c.w.sel.add(c.extra.id); c.w.render(); }
  },
  click: async (c) => {
    const w = c.w, T = MODIFY_TOOLS.pedit;
    if (!c.extra.id) {
      const hit = draftUnder(w, c.rawQ || c.q);
      if (!hit || !['pline', 'line', 'arc'].includes(hit.d.kind)) { miss('Click a polyline, a line or an arc', 2000); return; }
      if (hit.d.kind === 'pline') { c.extra.id = hit.d.id; w.sel.clear(); w.sel.add(hit.d.id); w.render(); return; }
      // a line or an arc made a polyline
      const d = hit.d;
      const pl = d.kind === 'line' ? { kind: 'pline', pts: [d.a, d.b], bulges: [0, 0], closed: false }
        : (() => { const s = [d.c[0] + d.r * Math.cos(d.a0), d.c[1] + d.r * Math.sin(d.a0)], e = [d.c[0] + d.r * Math.cos(d.a0 + d.da), d.c[1] + d.r * Math.sin(d.a0 + d.da)]; return { kind: 'pline', pts: [s, e], bulges: [bulgeOf({ c: d.c, r: d.r, a0: d.a0, da: d.da }), 0], closed: false }; })();
      const keep = Object.fromEntries(['style', 'color', 'view'].filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
      const ids = await commit(c, 'Edit Polyline', { remove: [d.id], add: [{ ...pl, ...keep }] });
      c.extra.id = ids[0];
      w.sel.clear(); w.sel.add(ids[0]); w.render();
      return;
    }
    const it = T.target(c);
    if (!it) { c.extra.id = null; return; }
    const d = clone(it.d), p = it.X.U(c.q), n = d.pts.length;
    const segs = d.closed ? n : n - 1;
    const sideAt = () => {
      let bi = -1, bd = Infinity;
      for (let i = 0; i < segs; i++) {
        const a = d.pts[i], b = d.pts[(i + 1) % n], bu = d.bulges?.[i] || 0;
        const el = bu ? (() => { const A = arcFromBulge(a, b, bu); return A ? { t: 'arc', ...A } : { t: 'line', a, b }; })() : { t: 'line', a, b };
        const r = nearestOnElem(el, p);
        if (r && r.d < bd) { bd = r.d; bi = i; }
      }
      return bi;
    };
    const act = c.opt('act');
    if (act === 'add') {
      const i = sideAt();
      if (i < 0) return;
      const bu = d.bulges?.[i] || 0;
      let b1 = 0, b2 = 0, at = p;
      if (bu) {
        // the vertex on the arc, and each half its own bulge
        const A = arcFromBulge(d.pts[i], d.pts[(i + 1) % n], bu);
        if (A) {
          const t = Math.atan2(p[1] - A.c[1], p[0] - A.c[0]);
          at = [A.c[0] + A.r * Math.cos(t), A.c[1] + A.r * Math.sin(t)];
          let ph = Math.sign(A.da) * (t - A.a0);
          ph = ((ph % TAU) + TAU) % TAU;
          const s1 = Math.min(Math.abs(A.da), ph) * Math.sign(A.da), s2 = A.da - s1;
          b1 = Math.tan(s1 / 4); b2 = Math.tan(s2 / 4);
        }
      } else {
        const a = d.pts[i], b = d.pts[(i + 1) % n], v = sub(b, a), L2 = dot(v, v);
        at = L2 > 1e-12 ? add(a, mul(v, Math.max(0, Math.min(1, dot(sub(p, a), v) / L2)))) : a;
      }
      d.pts.splice(i + 1, 0, at);
      const B = d.bulges ? [...d.bulges] : d.pts.map(() => 0);
      B.splice(i, 1, b1, b2);
      d.bulges = B.slice(0, d.pts.length);
      while (d.bulges.length < d.pts.length) d.bulges.push(0);
    } else if (act === 'remove') {
      if (n <= 2) { toast('A polyline keeps two points at least', 'info', 2000); return; }
      let vi = -1, bd = Infinity;
      for (let i = 0; i < n; i++) { const dd = dist(d.pts[i], p); if (dd < bd) { bd = dd; vi = i; } }
      d.pts.splice(vi, 1);
      const B = d.bulges ? [...d.bulges] : [];
      B.splice(vi, 1);
      if (vi > 0) B[vi - 1] = 0;
      d.bulges = d.pts.map((_, i) => B[i] || 0);
    } else if (act === 'straight') {
      const i = sideAt();
      if (i < 0) return;
      d.bulges = d.pts.map((_, j) => (j === i ? 0 : d.bulges?.[j] || 0));
    } else if (act === 'arc') {
      if (c.extra.side == null) { c.extra.side = sideAt(); return; }
      const i = c.extra.side;
      c.extra.side = null;
      const A = arc3(d.pts[i], p, d.pts[(i + 1) % n]);
      if (!A) { toast('Those three points make no arc', 'info', 2000); return; }
      d.bulges = d.pts.map((_, j) => (j === i ? bulgeOf(A) : d.bulges?.[j] || 0));
    }
    delete d.shape;
    await commit(c, 'Edit Polyline', { update: [{ ...d, id: it.d.id }] });
  },
  overlay: (c) => {
    const it = c.extra.id && byId(c.w, c.extra.id);
    if (!it) return '';
    let s = '';
    for (const p of it.d.pts || []) s += pointMark(c.w, toPF(it.X.P(p)), '#1f7ac0');
    return s;
  },
}));

// ---------------------------------------------------------------- Linework, Match Properties
def(M({
  name: 'linework', title: 'LINEWORK', icon: 'dw-line-style', noSnap: true,
  info: 'Pick a line style, then click lines: drafting takes the style; a duct plan\'s background line (a wall, a grid line) takes it on this sheet only, or goes away with &lt;Invisible lines&gt;. &lt;By Category&gt; puts a background line back as it was.',
  fields: (dlg, mem, field) => {
    field('lw', dlg.dropdown('dmlwstyle', 'Line Style', STYLE_IDS.map((k) => ({ value: k, label: LINE_STYLES[k].label })).concat([{ value: 'none', label: '<Invisible lines>' }, { value: 'default', label: '<By Category>' }]), mem.lw ?? 'wide'));
  },
  hint: 'Linework: click lines to change; Enter or Esc ends',
  click: async (c) => {
    const w = c.w, q = c.rawQ || c.q, st = c.opt('lw');
    const hit = draftUnder(w, q, { pinned: true });
    if (hit) {
      if (st === 'none' || st === 'default') { toast(st === 'none' ? 'Drafting is not hidden: delete it instead' : 'Drafting has no category: pick a line style', 'info', 2500); return; }
      const d = clone(hit.d);
      if (d.kind === 'region') d.edge = st; else d.style = st;
      await commit(c, 'Linework', { update: [d] });
      return;
    }
    // a duct plan's background line: the sheet's own look of it (the view keeps it, by the line's place in the background)
    const L = w.backgroundLineAt?.(q);
    if (!L) { miss('Click a drafting line or a duct plan\'s background line', 2500); return; }
    await w.edit('Linework', (dw, sh) => {
      const v = sh.views.find((x) => x.id === L.view);
      if (!v) return;
      const lw = (v.linework ||= {});
      const kind = (lw[L.kind] ||= {});
      if (st === 'default') delete kind[L.pi]; else kind[L.pi] = st;
      if (!Object.keys(kind).length) delete lw[L.kind];
      if (!Object.keys(lw).length) delete v.linework;
    }, { recompute: false });
  },
}));
def(M({
  name: 'match', title: 'MATCH PROPERTIES', icon: 'appearance', noSnap: true,
  info: 'Click the drafting to copy from, then the drafting to give its look: line style, color, and a region\'s pattern, scale and angle. Enter: another to copy from.',
  hint: (c) => (c.extra.src ? 'Match Properties: click the drafting to change (Enter: another to copy from)' : 'Match Properties: click the drafting to copy from'),
  click: async (c) => {
    const w = c.w, q = c.rawQ || c.q;
    if (!c.extra.src) { const hit = draftUnder(w, q, { pinned: true }); if (!hit) { miss('Click drafting to copy from', 2000); return; } c.extra.src = clone(hit.d); return; }
    const hit = draftUnder(w, q);
    if (!hit) { miss('Click drafting to change', 2000); return; }
    const s = c.extra.src, d = clone(hit.d);
    const look = s.kind === 'region' ? s.edge : s.style;
    if (look && look !== 'none') { if (d.kind === 'region') d.edge = look; else d.style = look; }
    if (s.color) d.color = s.color; else delete d.color;
    if (s.kind === 'region' && d.kind === 'region' && !d.mask && !s.mask) for (const k of ['fill', 'pscale', 'pang']) { if (s[k] !== undefined) d[k] = s[k]; else delete d[k]; }
    await commit(c, 'Match Properties', { update: [d] });
  },
  enter: (c) => { if (c.extra.src) { c.extra.src = null; c.w.hint('Match Properties: click the drafting to copy from'); } else finishRun(c); },
}));

// ---------------------------------------------------------------- Measure
/** The real units of where paper point q is: the view under it (real inches) or the paper's, and the words for them. */
function unitsAt(w, q, snap) {
  const vid = snap?.view || w.viewAt(q, 0)?.id || null;
  const X = vid ? w.xfs.get(vid) : null;
  return X ? { s: X.s, view: vid, words: '' } : { s: 1, view: null, words: ' (on the paper)' };
}
def(M({
  name: 'measure', title: 'MEASURE', icon: 'measure',
  info: 'Distance: click points (Enter: start again). Angle: click a point on one leg, the corner, then a point on the other. Area: click round it and Enter, or Pick Inside. Object: click a line, arc, circle or a duct\'s center line. On a view it reads in real feet; on the bare paper in paper inches.',
  fields: (dlg, mem, field, c) => {
    field('mode', dlg.dropdown('dmmeamode', 'Measure', [{ value: 'dist', label: 'Distance' }, { value: 'angle', label: 'Angle' }, { value: 'area', label: 'Area' }, { value: 'object', label: 'An Object\'s Length' }], c.args?.mode || mem.mode || 'dist'));
    field('inside', dlg.check('dmmeain', 'Pick Inside', mem.inside ?? false));
    // (Pick Inside is Area's alone)
    const show = (m) => dlg.show('dmmeain', m === 'area');
    const out = h('div', { class: 'dm-result' }, '—');
    dlg.custom(out);
    c.extra.out = out;
    dlg.button('Copy the Result', () => {
      const t = c.extra.text || '';
      try { navigator.clipboard?.writeText(t).then(() => toast('Copied', 'info', 1200), () => toast(t, 'info', 4000)); } catch { toast(t, 'info', 4000); }
    });
    dlg.onChange((id, inp) => {
      if (id === 'dmmeamode') show(inp.value);
      if (id === 'dmmeamode' || id === 'dmmeain') { c.pts = []; c.extra.res = null; c.extra.u = null; MODIFY_TOOLS.measure.say(c, '—'); c.w.renderOverlay(); }
    });
    show(c.args?.mode || mem.mode || 'dist');
  },
  typedFirst: false,
  say: (c, html, text = '') => { if (c.extra.out) c.extra.out.innerHTML = html; c.extra.text = text; },
  hint: (c) => ({ dist: 'Measure: click the next point (Enter: start again)', angle: ['Measure Angle: click a point on the first leg', 'Click the corner', 'Click a point on the other leg'][c.pts.length] || 'Measure Angle', area: c.opt('inside') ? 'Measure Area: click inside the area' : 'Measure Area: click round it, Enter closes it', object: 'Measure: click a line, arc, circle or a duct\'s center line' })[c.opt('mode')] || 'Measure',
  fmt: (c, v, u) => (u.view ? ftInches(v / u.s) : c.app.fmtLen(v)),
  /** Where it reads: real feet on a view, paper inches on the bare paper. */
  where: (u) => (u.view ? '<span class="dm-where">Real size</span><br>' : '<span class="dm-where">On the paper (paper inches)</span><br>'),
  click: async (c, p) => {
    const T = MODIFY_TOOLS.measure, w = c.w, m = c.opt('mode');
    if (!c.extra.u || !c.pts.length) c.extra.u = unitsAt(w, c.q, c.snap);
    const u = c.extra.u;
    if (m === 'dist') {
      c.pts.push(p);
      if (c.pts.length < 2) { T.say(c, 'Click the next point'); return; }
      let total = 0;
      for (let i = 1; i < c.pts.length; i++) total += dist(c.pts[i - 1], c.pts[i]);
      const a = c.pts[c.pts.length - 2], b = c.pts[c.pts.length - 1];
      const ang = paperAngle(fromPF(a), fromPF(b));
      const last = T.fmt(c, dist(a, b), u);
      // how far across and up or down, with the way it goes
      const way = (d, pos, neg, none) => (Math.abs(d) < 1e-9 ? `${none} ${T.fmt(c, 0, u)}` : `${d > 0 ? pos : neg} ${T.fmt(c, Math.abs(d), u)}`);
      const across = way(b[0] - a[0], 'Right', 'Left', 'Across'), up = way(b[1] - a[1], 'Up', 'Down', 'Up');
      const txt = `Distance ${last}${c.pts.length > 2 ? `, total ${T.fmt(c, total, u)}` : ''}; ${across.toLowerCase()}, ${up.toLowerCase()}; angle ${Math.round(ang * 10) / 10}°`;
      T.say(c, `${T.where(u)}<b>${last}</b>${c.pts.length > 2 ? `<br>Total <b>${T.fmt(c, total, u)}</b>` : ''}<br>${across} · ${up}<br>Angle ${Math.round(ang * 10) / 10}°`, txt + (u.view ? '' : ' (on the paper)'));
      return;
    }
    if (m === 'angle') {
      c.pts.push(p);
      if (c.pts.length < 3) return;
      const [a, v, b] = c.pts;
      c.extra.res = { kind: 'angle', pts: [...c.pts] };
      c.pts = [];
      const deg = (E.angleAt(a, v, b) * 180) / Math.PI;
      T.say(c, `<b>${Math.round(deg * 100) / 100}°</b><br>The other way round: ${Math.round((360 - deg) * 100) / 100}°`, `Angle ${Math.round(deg * 100) / 100}°`);
      return;
    }
    if (m === 'area') {
      if (c.opt('inside')) {
        const B = boundaryNear(w, c.q);
        if (!B) { toast('That area is not closed in', 'info', 2500); return; }
        T.areaOf(c, [B.outer.map(toPF), ...(B.holes || []).map((L) => L.map(toPF))], unitsAt(w, c.q, null));
        return;
      }
      c.pts.push(p);
      if (c.pts.length >= 3) T.areaOf(c, [c.pts], u, true);
      return;
    }
    // an object's length (radius)
    const hit = draftUnder(w, c.rawQ || c.q, { pinned: true });
    if (hit) {
      const d = hit.d, L = E.measureLength(d);
      const f = (v) => (hit.d.view ? ftInches(v) : `${c.app.fmtLen(v)} (on the paper)`);
      if (d.kind === 'circle' || d.kind === 'arc') {
        const txt = `Radius ${f(d.r)}, diameter ${f(2 * d.r)}, length ${f(L)}${d.kind === 'arc' ? `, angle ${Math.round(Math.abs(d.da) * 1800 / Math.PI) / 10}°` : ''}`;
        T.say(c, `Radius <b>${f(d.r)}</b><br>Diameter ${f(2 * d.r)}<br>Length ${f(L)}${d.kind === 'arc' ? `<br>Angle ${Math.round(Math.abs(d.da) * 1800 / Math.PI) / 10}°` : ''}`, txt);
      } else T.say(c, `${KIND_LABELS[d.kind] || 'Drafting'}: <b>${f(L)}</b>`, `${KIND_LABELS[d.kind] || 'Drafting'} ${f(L)}`);
      c.extra.res = { kind: 'object', id: d.id };
      return;
    }
    const cv = anyCurveAt(w, c.rawQ || c.q);
    if (cv) {
      const uu = unitsAt(w, c.q, cv);
      const L = cv.el.t === 'line' ? dist(cv.el.a, cv.el.b) : cv.el.r * (cv.el.t === 'circle' ? TAU : Math.abs(cv.el.da));
      const words = cv.el.t === 'line' ? 'Line' : 'Curve';
      T.say(c, `${words}: <b>${T.fmt(c, L, uu)}</b>${cv.el.t !== 'line' ? `<br>Radius ${T.fmt(c, cv.el.r, uu)}<br>Diameter ${T.fmt(c, 2 * cv.el.r, uu)}` : ''}`, `${words} ${T.fmt(c, L, uu)}${cv.el.t !== 'line' ? `, radius ${T.fmt(c, cv.el.r, uu)}, diameter ${T.fmt(c, 2 * cv.el.r, uu)}` : ''}`);
      c.extra.res = { kind: 'el', el: cv.el };
      return;
    }
    miss('Click a line, arc, circle or a duct', 2000);
  },
  /** An area's words: square feet (or square inches), its perimeter. */
  areaOf: (c, loops, u, open = false) => {
    const r = E.measureArea(loops);
    if (!r) return;
    const A = r.area / (u.s * u.s), P = r.perimeter / u.s;
    const sq = u.view ? `${(A / 144).toFixed(2)} sq ft` : `${A.toFixed(2)} sq in (on the paper)`;
    const per = u.view ? ftInches(P) : `${c.app.fmtLen(P)}${u.words}`;
    MODIFY_TOOLS.measure.say(c, `Area <b>${sq}</b><br>Perimeter ${per}${open ? '<br>(Enter closes it and starts again)' : ''}`, `Area ${sq}, perimeter ${per}`);
    c.extra.res = { kind: 'area', loops };
  },
  enter: (c) => {
    if (c.pts.length || c.extra.res) { c.pts = []; c.extra.res = null; c.extra.u = null; MODIFY_TOOLS.measure.say(c, '—'); c.w.renderOverlay(); return; }
    finishRun(c);
  },
  preview: (c) => (c.opt('mode') === 'dist' && c.pts.length && c.cur ? [{ rubber: true, a: c.pts[c.pts.length - 1], b: c.cur }] : []),
  overlay: (c) => {
    const w = c.w, m = c.opt('mode'), T = MODIFY_TOOLS.measure;
    let s = '';
    const u = c.extra.u || (c.q ? unitsAt(w, c.q, c.snap) : null);
    if (m === 'dist' && u) {
      const pts = c.cur && c.pts.length ? [...c.pts, c.cur] : c.pts;
      for (let i = 1; i < pts.length; i++) s += legLine(w, pts[i - 1], pts[i]) + label(w, mul(add(pts[i - 1], pts[i]), 0.5), T.fmt(c, dist(pts[i - 1], pts[i]), u));
      for (const p of c.pts) s += pointMark(w, p);
    }
    if (m === 'angle') {
      const pts = c.extra.res?.kind === 'angle' ? c.extra.res.pts : (c.cur ? [...c.pts, c.cur] : c.pts);
      if (pts.length >= 2) s += dashLine(w, pts[0], pts[1]);
      if (pts.length >= 3) s += dashLine(w, pts[1], pts[2]) + label(w, pts[1], `${Math.round(E.angleAt(pts[0], pts[1], pts[2]) * 1800 / Math.PI) / 10}°`);
    }
    if (m === 'area') {
      const loops = c.extra.res?.kind === 'area' ? c.extra.res.loops : (c.pts.length ? [c.cur ? [...c.pts, c.cur] : c.pts] : []);
      const k = 1 / (PPI * w.zoom);
      for (const L of loops) if (L.length >= 2) s += `<path d="${L.map((p, i) => `${i ? 'L' : 'M'}${f4(p[0])} ${f4(-p[1])}`).join('')}Z" fill="${ORANGE}" fill-opacity=".12" stroke="${ORANGE}" stroke-width="${f4(1.2 * k)}"/>`;
    }
    if (m === 'object' && c.extra.res?.kind === 'el') {
      const el = c.extra.res.el, k = 1 / (PPI * w.zoom), st = `fill="none" stroke="${ORANGE}" stroke-width="${f4(3 * k)}"`;
      s += el.t === 'line' ? `<line x1="${f4(el.a[0])}" y1="${f4(el.a[1])}" x2="${f4(el.b[0])}" y2="${f4(el.b[1])}" ${st}/>` : `<circle cx="${f4(el.c[0])}" cy="${f4(el.c[1])}" r="${f4(el.r)}" ${st}/>`;
    }
    return s;
  },
}));

// ------------------------------------------------------------------------------------------ starting them

/** Start MODIFY tool `key` (a fresh copy of its spec for this run). */
export function startModify(app, key, args = {}) {
  const spec = MODIFY_TOOLS[key];
  const w = ws(app);
  if (!spec || !w?.drawing) return;
  runTool(app, { ...spec }, args, `dm.${key}`);
}

/**
 * Is the drafting what MODIFY keys act on now? Drafting picked (and no duct), or nothing picked with the DRAFT
 * tab up.
 */
export function draftContext(app) {
  const w = ws(app);
  if (!w || app.workspace !== 'drawing') return false;
  const hasDraft = [...w.sel].some((id) => w.item(id)?.kind === 'draft');
  const duct = (w.ductMod?.()?.picks?.length || 0) > 0;
  if (hasDraft) return true;
  if (duct) return false;
  return app.tab === 'dwdraft';
}

/** Pin or unpin the drafting picked (pinned drafting is not moved, changed or deleted). */
export async function setPinned(app, on) {
  const w = ws(app);
  const ids = [...w.sel].filter((id) => w.item(id)?.kind === 'draft');
  if (!ids.length) { toast('Pick drafting first', 'info', 2000); return; }
  await w.edit(on ? 'Pin' : 'Unpin', (dw, sh) => { for (const d of sh.drafts || []) if (ids.includes(d.id)) { if (on) d.pinned = true; else delete d.pinned; } }, { recompute: false });
  toast(`${ids.length} drafting ${ids.length === 1 ? 'item' : 'items'} ${on ? 'pinned' : 'unpinned'}`, 'info', 1800);
}

/** Create Similar (CS) for drafting: the tool that drew the item picked (or the next one clicked), with its look. */
const SIMILAR = { line: 'line', pline: 'pline', arc: 'arc3', circle: 'circle', ellipse: 'ellipse', spline: 'spline', point: 'point', xline: 'xline', ray: 'ray', refplane: 'refplane', arrow: 'arrow', donut: 'donut', dline: 'dline', breakline: 'breakline', matchline: 'matchline', insulation: 'insulation', symbol: 'symbol' };
export function createSimilar(app, d = null) {
  const w = ws(app);
  const src = d || [...w.sel].map((id) => w.item(id)).find((x) => x?.kind === 'draft')?.obj;
  if (!src) { toast('Pick a drafting item first', 'info', 2000); return false; }
  let key = SIMILAR[src.kind];
  if (src.kind === 'region') key = src.mask ? 'mask' : 'region';
  if (src.kind === 'pline' && src.shape === 'rect') key = 'rect';
  if (src.kind === 'pline' && src.shape === 'polygon') key = 'polygon';
  if (!key) return false;
  startDraft(app, key, { similar: src, ...(src.kind === 'symbol' ? { sym: src.sym } : {}) });
  return true;
}
