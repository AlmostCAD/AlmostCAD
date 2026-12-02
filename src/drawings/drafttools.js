// The drafting tools of a drawing sheet (0.72.0, update B3): the draw tools on the sheet,
// each drawing draft.js entities onto a view (they move and crop with it) or onto the paper.
//
// One engine (runDraft) carries what every tool shares: the options window (Line Style, Color, Draw On, and where the
// tool has them Chain, Offset and Radius, in the options bar), the snaps (drafting ends, middles, centers, quadrants,
// points and where drafting crosses; the views' corners, edges and circles), Shift for straight across or up and down,
// a length (and <angle) typed at the pointer, Enter / Esc / Backspace, the preview and one undo step per thing drawn.
// Each tool is a spec in TOOLS: its clicks and what they make.
//
//   DRAFT_TOOL_IDS: the tools' keys; startDraft(app, key, opts) starts one (commands.js); draftSnapAt(w, q) the snap
//   at a paper point, draftSnapList(w, q) every snap there (Tab's list).
//
// (0.73.0, update B4) The pointer: the object snaps of draftsnap.js as the Drafting Settings run them (the overrides
// typed as S and a letter, Tab to the next snap under the pointer), then the status bar's aids (draftinput.js: object
// snap tracking from the points rested on, ORTHO, POLAR, the grid) and the dynamic input box (draftstatus.js).
import { draftFrom } from './annotops.js';
import { CommandDialog } from '../ui/dialog.js';
import { toast, h } from '../ui/dom.js';
import { did } from './model.js';
import { draftPath } from './render.js';
import {
  draftShape, paperFrame, frameOf, draftElems, draftLoops, LINE_STYLES, STYLE_IDS, DRAFT_COLORS, SYMBOLS, SYMBOL_IDS, KIND_LABELS,
} from './draft.js';
import {
  arc3, circle3, arcStartEndRadius, arcCenterEnds, arcTangent, filletArc, circleTTR, rect2, rect3, rectCenter, polygon, slot,
  roundCorners, ellipseFrom3, ellipseParamAt, offsetPoly, polyElems, pointsAlong, nearestOnElem, intersectElems, bulgeOf,
  arcFromBulge,
} from './draftgeom.js';
import { HATCH_PATTERNS, PATTERN_IDS, boundaryAt } from './draftfill.js';
import { snapCandidates, OVERRIDE_KEYS, SNAP_LABELS } from './draftsnap.js';
import { orthoAt, polarAt, gridAt, trackAt, paperAngle, ftInches } from './draftinput.js';
import { draftPrefs, showDyn, hideDyn } from './draftstatus.js';
import { sheetCue, CUE_INK } from './sheetcue.js';

const ws = (app) => app.drawingWs;
const PPI = 96;
const BLUE = '#1f7ac0';
const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const mul = (p, k) => [p[0] * k, p[1] * k];
const len = (p) => Math.hypot(p[0], p[1]);
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const unit = (p) => { const L = len(p); return L > 1e-12 ? [p[0] / L, p[1] / L] : null; };
const TAU = Math.PI * 2;

/** What each tool remembers between uses (this session): its options window's last values. */
const MEM = new Map();
const COMMON = { style: 'thin', color: '#000000', place: 'auto' };
const memOf = (key) => { if (!MEM.has(key)) MEM.set(key, {}); return MEM.get(key); };

// ------------------------------------------------------------------------------------------ snaps

/**
 * Every snap at paper point q, best first (draftsnap.js snapCandidates on the sheet's scene: the drafting, the views'
 * corners, edges and circles, the duct's center lines, ends and air devices), as the Drafting Settings run them:
 * [{ q, kind, view?, id?, el?, guide? }]. opts: skip (an id left out), from (the paper point drawn from: perpendicular,
 * tangent, parallel), only (a snap override: one kind, or 'off'), acquired (the curves the pointer rested on).
 */
export function draftSnapList(w, q, { skip = null, from = null, only = null, acquired = [] } = {}) {
  const P = draftPrefs(w.app);
  if (only === 'off' || (!only && !P.modes.osnap)) return [];
  const S = w.snaps?.scene;
  if (!S) return [];
  return snapCandidates(S, q, { tol: w.tolPaper, kinds: P.snaps, only, from, acquired, skip });
}

/** The snap at paper point q (the best of draftSnapList), or null. */
export function draftSnapAt(w, q, opts = {}) { return draftSnapList(w, q, opts)[0] || null; }

/** The overlay mark of a snap (screen-sized, the snap markers) and its name beside it. */
export function snapMark(w, s, { label = true } = {}) {
  if (!s) return '';
  const k = 1 / (PPI * w.zoom), r = 4.5 * k, [x, y] = s.q, st = `fill="none" stroke="${BLUE}" stroke-width="${f4(1.6 * k)}"`;
  const P = (d) => `<path d="${d}" ${st}/>`;
  const X = `M${f4(x - r)} ${f4(y - r)}L${f4(x + r)} ${f4(y + r)}M${f4(x - r)} ${f4(y + r)}L${f4(x + r)} ${f4(y - r)}`;
  let m;
  switch (s.kind) {
    case 'mid': m = `<polygon points="${f4(x)},${f4(y - r)} ${f4(x + r)},${f4(y + r * 0.8)} ${f4(x - r)},${f4(y + r * 0.8)}" ${st}/>`; break;
    case 'center': m = `<circle cx="${f4(x)}" cy="${f4(y)}" r="${f4(r)}" ${st}/>`; break;
    case 'quad': m = `<polygon points="${f4(x)},${f4(y - r)} ${f4(x + r)},${f4(y)} ${f4(x)},${f4(y + r)} ${f4(x - r)},${f4(y)}" ${st}/>`; break;
    case 'inter': m = P(X); break;
    case 'appint': m = P(X) + `<rect x="${f4(x - r)}" y="${f4(y - r)}" width="${f4(2 * r)}" height="${f4(2 * r)}" ${st}/>`; break;
    case 'node': m = `<circle cx="${f4(x)}" cy="${f4(y)}" r="${f4(r)}" ${st}/>` + P(X); break;
    case 'near': m = P(`M${f4(x - r)} ${f4(y - r)}L${f4(x + r)} ${f4(y - r)}L${f4(x - r)} ${f4(y + r)}L${f4(x + r)} ${f4(y + r)}Z`); break;
    case 'perp': m = P(`M${f4(x - r)} ${f4(y - r)}V${f4(y + r)}H${f4(x + r)}M${f4(x - r)} ${f4(y)}H${f4(x)}V${f4(y + r)}`); break;
    case 'tan': m = `<circle cx="${f4(x)}" cy="${f4(y + r * 0.2)}" r="${f4(r * 0.8)}" ${st}/>` + P(`M${f4(x - r)} ${f4(y - r * 0.6)}H${f4(x + r)}`); break;
    case 'ext': m = P(`M${f4(x - r * 0.7)} ${f4(y)}H${f4(x + r * 0.7)}M${f4(x)} ${f4(y - r * 0.7)}V${f4(y + r * 0.7)}`); break;
    case 'par': m = P(`M${f4(x - r)} ${f4(y + r * 0.4)}L${f4(x + r * 0.4)} ${f4(y - r)}M${f4(x - r * 0.4)} ${f4(y + r)}L${f4(x + r)} ${f4(y - r * 0.4)}`); break;
    default: m = `<rect x="${f4(x - r)}" y="${f4(y - r)}" width="${f4(2 * r)}" height="${f4(2 * r)}" ${st}/>`;
  }
  const name = label ? SNAP_LABELS[s.kind] : '';
  if (!name) return m;
  const fs = 10.5 * k;
  return `${m}<text x="${f4(x + 9 * k)}" y="${f4(y + 17 * k)}" font-size="${f4(fs)}" font-family="Arial, Helvetica, sans-serif" fill="${BLUE}" stroke="#fff" stroke-width="${f4(2.6 * k)}" paint-order="stroke" stroke-linejoin="round">${name}</text>`;
}

/** A guide of the pointer (dotted): a tracking or polar line, a curve's extension, an apparent intersection's lines. */
function guideMark(w, g, at) {
  const k = 1 / (PPI * w.zoom);
  // (0.108.0) the guides are the cue's neutral: green now means plumb
  const st = `fill="none" stroke="${CUE_INK}" stroke-width="${f4(k)}" stroke-dasharray="${f4(3 * k)} ${f4(3 * k)}"`;
  const line = (a, b) => `<line x1="${f4(a[0])}" y1="${f4(a[1])}" x2="${f4(b[0])}" y2="${f4(b[1])}" ${st}/>`;
  if (!g) return '';
  if (g.a && g.b) return line(g.a, g.b);
  if (g.arc) {
    const { c, r, from, to } = g.arc;
    const a0 = Math.atan2(from[1] - c[1], from[0] - c[0]), a1 = Math.atan2(to[1] - c[1], to[0] - c[0]);
    let d = a1 - a0;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    return `<path d="M${f4(from[0])} ${f4(from[1])}A${f4(r)} ${f4(r)} 0 0 ${d > 0 ? 1 : 0} ${f4(to[0])} ${f4(to[1])}" ${st}/>`;
  }
  if (g.from && at) {
    let s = '';
    for (const el of g.from) {
      const ends = el.t === 'line' ? [el.a, el.b] : el.t === 'arc' ? [[el.c[0] + el.r * Math.cos(el.a0), el.c[1] + el.r * Math.sin(el.a0)], [el.c[0] + el.r * Math.cos(el.a0 + el.da), el.c[1] + el.r * Math.sin(el.a0 + el.da)]] : [];
      if (ends.length) s += line(dist(ends[0], at) <= dist(ends[1], at) ? ends[0] : ends[1], at);
    }
    return s;
  }
  return '';
}

/** A point object snap tracking rests on: a small cross. */
function trackMark(w, t) {
  const k = 1 / (PPI * w.zoom), r = 3.5 * k;
  return `<path d="M${f4(t[0] - r)} ${f4(t[1])}H${f4(t[0] + r)}M${f4(t[0])} ${f4(t[1] - r)}V${f4(t[1] + r)}" stroke="${CUE_INK}" stroke-width="${f4(1.4 * k)}"/>`;
}

/** The drafting element (a line, an arc, a circle) of the sheet nearest paper point q: { id, el (paper) } or null. */
export function elemAt(w, q, { kinds = null } = {}) {
  let best = null, bd = w.tolPaper;
  for (const e of w.snaps?.delems || []) {
    if (kinds && !kinds.has(e.el.t)) continue;
    const r = nearestOnElem(e.el, q);
    if (r && r.d < bd) { bd = r.d; best = e; }
  }
  return best;
}

// ------------------------------------------------------------------------------------------ frames

/** A paper element in frame X's coordinates (y up there; a paper arc's angles negate). */
export function elemToFrame(el, X) {
  if (el.t === 'line') return { t: 'line', a: X.U(el.a), b: X.U(el.b) };
  if (el.t === 'circle') return { t: 'circle', c: X.U(el.c), r: el.r / X.s };
  if (el.t === 'arc') return { t: 'arc', c: X.U(el.c), r: el.r / X.s, a0: -el.a0, da: -el.da };
  return null;
}

/** A line of a view (snaps.lines) or of the drafting under paper point q, in paper inches: { a, b, view?, id? } or null. */
export function lineAt(w, q) {
  const e = elemAt(w, q, { kinds: new Set(['line']) });
  if (e) return { a: e.el.a, b: e.el.b, id: e.id };
  const v = w.snapAt(q, { kinds: new Set(['line']) });
  return v?.type === 'line' ? { a: v.qa, b: v.qb, view: v.view } : null;
}

// ------------------------------------------------------------------------------------------ the engine

const styleOptions = () => STYLE_IDS.map((k) => ({ value: k, label: LINE_STYLES[k].label }));
const colorOptions = () => DRAFT_COLORS.map((c) => ({ value: c.id, label: c.label }));

/**
 * Run a drafting tool (see the header): T = TOOLS[key]. The tool's own hooks get `c` = the run's context:
 *   c.pts (frame points clicked so far), c.view (the frame's view, null = the paper, undefined before the first click),
 *   c.X (its xform), c.cur (the pointer in the frame), c.q (the pointer on the paper), c.snap, c.opt(id) (an option's
 *   value), c.len(id) (a length option in frame units), c.commit(ents, label), c.hint(text), c.reset()
 */
function runDraft(app, key, args = {}) { return runTool(app, TOOLS[key], args, key); }

/**
 * (0.73.0) Run tool spec T on the engine: a drafting tool of TOOLS, or one of draftmodify.js's MODIFY tools (their own
 * spec, key and command id: T.key, T.cmdId). Also: T.from(c) the paper point drawn from before any click (a move's base
 * point for Perpendicular and Parallel), T.skipId(c) a drafting id the snaps leave out, T.typedText(c, text) a typed
 * entry the tool reads itself (an angle, a count, a scale), T.down / T.up (the press and the let-go: a window).
 */
export function runTool(app, T, args = {}, key = T?.key) {
  const w = ws(app);
  if (!w?.drawing || !T) return;
  w.endTool();
  const mem = memOf(key);
  const c = { app, w, T, pts: [], view: undefined, X: null, cur: null, q: null, snap: null, typed: '', flip: 1, extra: {}, args,
    only: null, tracks: [], acq: [], guides: [], snapList: [], cycle: null, rawQ: null, rawE: null };
  const dlg = new CommandDialog(app, { title: T.title, icon: T.icon, okLabel: T.okLabel || 'OK', onOK: () => (T.okEnter ? T.enter?.(c) : c.finish?.()), onCancel: () => {} });
  const fields = new Map();
  const field = (id, inp) => { fields.set(id, inp); return inp; };
  if (!T.noStyle) {
    field('style', dlg.dropdown('dstyle', T.styleLabel || 'Line Style', (T.styleNone ? [{ value: 'none', label: 'None (no line)' }] : []).concat(styleOptions()), mem.style ?? (T.style || COMMON.style)));
  }
  if (!T.noColor) field('color', dlg.dropdown('dcolor', 'Color', colorOptions(), mem.color ?? COMMON.color));
  if (!T.noPlace) field('place', dlg.dropdown('dplace', 'Draw On', [{ value: 'auto', label: 'View clicked, or paper' }, { value: 'paper', label: 'Paper only' }], mem.place ?? COMMON.place));
  if (T.chain) field('chain', dlg.check('dchain', 'Chain', mem.chain ?? true));
  if (T.offset) field('offset', dlg.value('doffset', 'Offset', { kind: 'length', expr: mem.offset ?? '0' }));
  if (T.radius) {
    field('radiusOn', dlg.check('dradon', T.radiusLabel || 'Radius', mem.radiusOn ?? !!T.radiusDefault));
    field('radius', dlg.value('dradius', '', { kind: 'length', expr: mem.radius ?? (T.radiusExpr || '6"') }));
  }
  T.fields?.(dlg, mem, field, c);
  // (0.73.0) Create Similar: the look of the drafting it was started from
  const sim = args?.similar;
  if (sim) {
    const st = sim.kind === 'region' ? sim.edge : sim.style;
    if (st && fields.get('style')?.options?.some((o) => o.value === st)) fields.get('style').value = st;
    if (fields.get('color')) fields.get('color').value = sim.color || '#000000';
  }
  if (T.info) dlg.info(T.info);
  const val = (id) => { const f = fields.get(id); if (!f) return undefined; return f.type === 'value' ? (f.ok ? f.value : NaN) : f.value; };
  c.opt = (id) => val(id);
  c.len = (id) => { const v = val(id); return Number.isFinite(v) ? v : 0; };
  c.radius = () => (T.radius && val('radiusOn') && c.len('radius') > 0 ? c.len('radius') : 0);
  c.offset = () => (T.offset ? c.len('offset') * c.flip : 0);
  const remember = () => {
    for (const [id, f] of fields) mem[id] = f.type === 'value' ? f.expr : f.value;
    for (const k of ['style', 'color', 'place']) if (mem[k] !== undefined) COMMON[k] = mem[k];
  };
  // the frame: decided by the first click (a view under it, else the paper; or the paper when Draw On says so)
  c.frameAt = (q, snap) => {
    if (val('place') === 'paper' || T.paperOnly) return null;
    if (snap && snap.view !== undefined && snap.kind !== 'near') return snap.view || null;
    return w.viewAt(q, 0)?.id || null;
  };
  const frameX = (view) => (view ? w.xfs.get(view) || null : paperFrame());
  c.fix = (q, snap) => {
    if (c.view !== undefined) return true;
    c.view = c.frameAt(q, snap);
    c.X = frameX(c.view);
    if (!c.X) { c.view = null; c.X = paperFrame(); }
    // (0.73.0) a tool that works on the paper (MODIFY) types and shows lengths in the units of the view its first point
    // is on: real feet and inches there, paper inches on the bare paper
    if (T.paperOnly) {
      const uv = snap && snap.view !== undefined && snap.kind !== 'near' ? snap.view : w.viewAt(q, 0)?.id;
      c.uX = (uv && w.xfs.get(uv)) || null;
    }
    return true;
  };
  // (what was drawn keeps its frame for the commit that follows a reset)
  c.reset = () => { if (c.view !== undefined) c.held = { view: c.view, X: c.X }; c.pts = []; c.view = undefined; c.X = null; c.typed = ''; c.extra = {}; };
  c.frameView = () => (c.view !== undefined ? c.view : c.held ? c.held.view : null);
  c.frameXf = () => c.X || c.held?.X || paperFrame();
  c.toFrame = (q) => (c.X || frameX(c.frameAt(q, c.snap)) || paperFrame()).U(q);
  c.k = () => 1 / ((c.X || paperFrame()).s || 1);
  c.uX = null;
  c.units = () => (c.view || c.uX ? '' : ' (paper inches)');
  // (0.73.0) a length on a view in real feet and inches; on the paper as the document writes lengths
  c.fmt = (v) => (c.view ? ftInches(v) : c.uX ? ftInches(v / (c.uX.s || 1)) : app.fmtLen(v));
  c.hint = (t) => w.hint(t);
  c.commit = async (ents, label) => {
    const list = (ents || []).filter(Boolean);
    if (!list.length) return [];
    remember();
    const style = T.noStyle ? undefined : val('style');
    const color = T.noColor ? null : val('color');
    const view = c.frameView();
    const recs = list.map((e) => draftFrom(e, { style, color, view }));
    await w.edit(label || T.undo || KIND_LABELS[list[0].kind] || 'Draft', (d, s) => { (s.drafts ||= []).push(...recs); }, { recompute: false });
    return recs;
  };
  const say = () => {
    const P = draftPrefs(app);
    const ov = c.only === 'off' ? '  (no snap for the next click; SS undoes it)'
      : c.only ? `  (${SNAP_LABELS[c.only]} only for the next click; SS undoes it)` : '';
    const base = (typeof T.hint === 'function' ? T.hint(c) : T.hint) + (!P.modes.osnap && !c.only ? '  (snaps off: F3)' : '') + ov;
    c.hint(c.typed ? `${base}  —  typed: ${c.typed} (Enter)` : base);
  };
  /** The point drawn from (paper): the last point clicked, or what the tool says (a move's base point). */
  const fromPt = () => (c.pts.length && c.X ? c.X.P(c.pts[c.pts.length - 1]) : (T.from?.(c) || null));
  // the pointer: snapped (Tab: the next snap there), else held square (Shift); else object snap tracking, ORTHO, POLAR
  // (or the soft ease onto 0 / 45 / 90 degrees), the grid
  const pointer = (q, e) => {
    const P = draftPrefs(app);
    c.rawQ = q; c.rawE = e;
    // (Shift after the first point holds the line square: no snap then)
    const square = !!e?.shiftKey && c.pts.length > 0 && !T.free;
    const last = fromPt();
    c.guides = [];
    c.how = null;
    let list = [];
    if (!T.noSnap && !square && !c.picking) list = draftSnapList(w, q, { from: last, only: c.only, acquired: c.acq, skip: T.skipId?.(c) || null });
    if (c.cycle && dist(c.cycle.q, q) > w.tolPaper * 0.35) c.cycle = null;
    c.snapList = list;
    const snap = list.length ? list[c.cycle ? c.cycle.i % list.length : 0] : null;
    c.snap = snap;
    let p = snap ? snap.q : q;
    if (snap?.guide) c.guides.push(snap.guide);
    if (!snap && !T.free) {
      const g = P.modes.gsnap ? gridAt(q, P.grid) : q;
      let done = false;
      if (last && square) {
        const v = sub(p, last), L = len(v);
        if (L > 1e-9) { const ang = Math.round(Math.atan2(v[1], v[0]) / (Math.PI / 2)) * (Math.PI / 2); p = add(last, [L * Math.cos(ang), L * Math.sin(ang)]); }
        done = true;
      }
      if (!done && P.modes.otrack && P.modes.osnap && c.tracks.length) {
        const t = trackAt(q, { tracks: c.tracks, from: last, polar: P.modes.polar ? P.polarInc : 0, tol: w.tolPaper });
        if (t) { p = t.p; c.guides.push(...t.guides); c.how = 'track'; done = true; }
      }
      if (!done && last && P.modes.ortho) { p = orthoAt(last, g); c.how = 'ortho'; done = true; }
      if (!done && last && P.modes.polar) {
        const pl = polarAt(last, q, P.polarInc, w.tolPaper * 1.5);
        if (pl) { p = pl.p; c.guides.push(pl.guide); c.how = 'polar'; done = true; }
      }
      if (!done && last && !P.modes.polar) {
        // the soft ease: within 2 degrees of 0 / 45 / 90 it goes onto it
        const v = sub(g, last), L = len(v);
        if (L > 1e-9) {
          let ang = Math.atan2(v[1], v[0]);
          const step = Math.PI / 4;
          if (Math.abs(ang - Math.round(ang / step) * step) < (2 * Math.PI) / 180) { ang = Math.round(ang / step) * step; p = add(last, [L * Math.cos(ang), L * Math.sin(ang)]); done = true; c.how = 'ease'; }
        }
      }
      if (!done && P.modes.gsnap) { p = g; c.how = 'grid'; }
    }
    c.q = p;
    c.cur = c.toFrame(p);
    return p;
  };
  // (0.108.0) the cue of the straight run from the last point to the pointer: the tools whose rubber band is
  // a straight segment (T.cue); null for the rest, before the first point and for a run with no length
  c.cueNow = () => {
    const on = typeof T.cue === 'function' ? T.cue(c) : T.cue;
    if (!on || !c.q || freehand || !c.pts.length || !c.X) return null;
    const a = fromPt();
    if (!a) return null;
    return sheetCue(w, a, c.q, { dims: !!draftPrefs(app).modes.dyn });
  };
  // dynamic input (F12): what is typed, else the length and angle from the last point, beside the pointer (on the cue's
  // dimension and arc where there is one)
  const dyn = () => {
    if (!c.q || freehand) { hideDyn(w); return; }
    if (c.typed) { showDyn(w, c.q, { typed: c.typed }); return; }
    const last = c.pts.length && c.X ? c.pts[c.pts.length - 1] : null;
    if (!last || !c.cur) { hideDyn(w); return; }
    const cu = c.cueNow()?.cue;
    if (cu?.length && cu?.angle) { showDyn(w, c.q, { parts: [c.fmt(dist(last, c.cur)), `${Math.round(cu.angle.value * 10) / 10}°`], at: [cu.length.at, cu.angle.at] }); return; }
    const ang = paperAngle(c.X.P(last), c.q);
    showDyn(w, c.q, { parts: [c.fmt(dist(last, c.cur)), `${Math.round(ang * 10) / 10}°`] });
  };
  // object snap tracking and the curves' extensions: a point or a curve the pointer rests on is taken up (again: let go)
  const acquireLater = (q) => {
    clearTimeout(c.acqT);
    const P = draftPrefs(app);
    if (!P.modes.osnap || T.noSnap) return;
    c.acqT = setTimeout(() => {
      if (w.tool !== tool || !c.rawQ || dist(c.rawQ, q) > 1e-9) return;
      let changed = false;
      const sn = c.snap;
      if (P.modes.otrack && sn && sn.kind !== 'near' && sn.kind !== 'par') {
        const i = c.tracks.findIndex((t) => dist(t, sn.q) < 1e-9);
        if (i >= 0) c.tracks.splice(i, 1); else { c.tracks.push(sn.q); if (c.tracks.length > 6) c.tracks.shift(); }
        changed = true;
      }
      const ne = draftSnapList(w, q, { only: 'near', skip: T.skipId?.(c) || null })[0];
      if (ne?.el && !c.acq.some((a) => a.el === ne.el)) { c.acq.push({ el: ne.el, id: ne.id, view: ne.view }); if (c.acq.length > 3) c.acq.shift(); changed = true; }
      if (changed) { pointer(q, c.rawE); T.move?.(c); w.renderOverlay(); say(); dyn(); }
    }, 420);
  };
  let freehand = null;
  const tool = {
    id: T.cmdId || `dw.dl.${key}`, hint: '', hostKeys: true, draft: true,
    // (the run's state, for automation and the tests: its snap, its points)
    ctx: c,
    move: (q, e) => {
      if (freehand) { if (dist(freehand[freehand.length - 1], q) > 1.5 / (PPI * w.zoom)) freehand.push(q); c.q = q; return; }
      pointer(q, e);
      T.move?.(c);
      say();
      dyn();
      acquireLater(q);
    },
    down: async (q, e) => {
      if (T.freehand) { freehand = [q]; c.fix(q, null); return; }
      // (0.73.0) a tool that takes the press itself (a window over drafting to pick)
      if (T.down && T.down(c, q, e) === true) { w.renderOverlay(); return; }
      const p = pointer(q, e);
      c.fix(p, c.snap);
      c.cur = c.X.U(p);
      c.typed = '';
      clearTimeout(c.acqT);
      try { await T.click(c, c.cur, e); } catch (err) { console.error(err); toast(err.message || String(err), 'error'); }
      // an override is for one click; tracking starts again from the next point
      c.only = null; c.tracks = []; c.acq = []; c.cycle = null; c.guides = [];
      if (w.tool === tool) { say(); dyn(); w.renderOverlay(); }
    },
    up: async (q, e) => {
      if (T.up && !freehand) { try { await T.up(c, q, e); } catch (err) { console.error(err); } if (w.tool === tool) { say(); w.renderOverlay(); } return; }
      if (!freehand) return;
      const pts = freehand.concat([q]);
      freehand = null;
      try { await T.stroke(c, pts); } catch (err) { console.error(err); }
      c.reset();
    },
    key: (e) => {
      const k = e.key;
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      // The snap overrides: S and a letter (SE endpoint, SM midpoint ... SO none, SS back to all); any other S-key
      // goes on to the sheet's keys (SL, SY ...)
      if (c.sAt && performance.now() - c.sAt < 1500 && plain && k.length === 1) {
        c.sAt = 0;
        const kind = OVERRIDE_KEYS[k.toUpperCase()];
        if (kind) {
          c.only = kind === 'clear' ? null : kind;
          c.cycle = null;
          if (c.rawQ) { pointer(c.rawQ, c.rawE); T.move?.(c); }
          w.renderOverlay(); say(); dyn();
          return true;
        }
        w.sheetKey?.({ key: 's' });
        return w.sheetKey?.(e) || false;
      }
      if ((k === 's' || k === 'S') && plain && !c.typed) { c.sAt = performance.now(); return true; }
      if (k === 'Tab' && plain) {
        // dynamic input: on to the angle once a length is typed
        if (c.typed && !c.typed.includes('<')) { c.typed += '<'; say(); dyn(); return true; }
        // the next snap under the pointer (Shift+Tab: the one before)
        if (c.snapList.length > 1 && c.rawQ) {
          const n = c.snapList.length;
          c.cycle = { q: c.rawQ, i: (((c.cycle?.i ?? 0) + (e.shiftKey ? -1 : 1)) % n + n) % n };
          pointer(c.rawQ, c.rawE); T.move?.(c); w.renderOverlay(); say(); dyn();
        }
        return true;
      }
      if (k === 'Enter') { if (c.typed) { const t = c.typed; c.typed = ''; typedEnter(t); } else if (T.enter) T.enter(c); else finishOrEnd(); w.renderOverlay(); return true; }
      if (k === 'Backspace') {
        if (c.typed) { c.typed = c.typed.slice(0, -1); say(); dyn(); return true; }
        if (T.back?.(c)) { w.renderOverlay(); say(); return true; }
        if (c.pts.length) { c.pts.pop(); if (!c.pts.length) c.reset(); w.renderOverlay(); say(); return true; }
        return true;
      }
      if (k === ' ' && T.offset && !c.typed) { c.flip = -c.flip; T.move?.(c); w.renderOverlay(); return true; }
      if (T.key?.(c, e)) { w.renderOverlay(); say(); return true; }
      // a length typed at the pointer (and <angle): 10'6", 3'<45, 1/2
      if (!e.ctrlKey && !e.metaKey && !e.altKey && k.length === 1 && /[0-9.'"/<\-, ]/.test(k) && (c.pts.length || T.typedFirst) && T.typed !== false) {
        if (k === ' ' && !c.typed) return false;
        c.typed += k;
        say();
        dyn();
        return true;
      }
      return false;
    },
    escape: () => {
      if (c.typed) { c.typed = ''; say(); dyn(); return true; }
      if (c.only) { c.only = null; if (c.rawQ) pointer(c.rawQ, c.rawE); say(); return true; }
      if (T.escape?.(c)) { w.renderOverlay(); say(); return true; }
      if (c.pts.length) { finishOrEnd(); w.renderOverlay(); say(); return true; }
      return false;
    },
    overlay: () => overlayOf(c, freehand),
    cancel: () => {
      clearTimeout(c.acqT);
      hideDyn(w);
      try { if (c.pts.length && T.finish) T.finish(c); } catch (err) { console.warn(err); }
      if (dlg.el.isConnected) dlg.close(true);
    },
    // (0.73.0) a mode turned on or off (F3, F7 - F12, the status bar): the pointer worked out again
    modesChanged: () => { if (c.rawQ) { pointer(c.rawQ, c.rawE); T.move?.(c); } say(); dyn(); },
  };
  c.finish = () => { if (T.finish && c.pts.length) T.finish(c); };
  const finishOrEnd = () => { if (T.finish) { T.finish(c); } else c.reset(); };
  // a typed length: from the last point toward the pointer (or at the angle typed)
  const typedEnter = (t) => {
    // (0.73.0) what the tool reads itself: an angle, a count, a scale
    if (T.typedText && T.typedText(c, t) !== false) return;
    // two lengths (a rectangle's width,height)
    if (t.includes(',')) {
      const [A, B] = t.split(',').map((x) => { try { return app.doc.evalExpr(x.trim() || '0', 'length'); } catch { return NaN; } });
      if (T.typedPair && Number.isFinite(A) && Number.isFinite(B)) T.typedPair(c, A, B);
      else toast(`"${t}" is not two lengths: 6',3'`, 'info', 2500);
      return;
    }
    const m = t.split('<');
    let L;
    try { L = app.doc.evalExpr(m[0].trim() || '0', 'length'); } catch { L = NaN; }
    let ang = null;
    if (m[1] !== undefined) { const a = Number(m[1].trim().replace(/deg$/i, '')); if (Number.isFinite(a)) ang = (a * Math.PI) / 180; }
    if (!Number.isFinite(L)) { toast(`"${t}" is not a length: 10'6", 3'<45`, 'info', 2500); return; }
    if (T.typedValue) { T.typedValue(c, L, ang); return; }
    const last = c.pts[c.pts.length - 1];
    if (!last) return;
    const dir = ang !== null ? [Math.cos(ang), Math.sin(ang)] : unit(sub(c.cur || add(last, [1, 0]), last)) || [1, 0];
    // (a tool on the paper: a length typed on a view is real, so it is that view's scale on the paper)
    const p = add(last, mul(dir, !c.view && c.uX ? L * (c.uX.s || 1) : L));
    c.cur = p;
    T.click(c, p, {});
  };
  // the options window closed (its X or OK): the tool ends with it
  const close = dlg.close.bind(dlg);
  dlg.close = (silent) => { close(silent); if (w.tool === tool) w.endTool(); };
  w.startTool(tool);
  T.start?.(c);
  say();
}

/** (0.73.0) A drafting entity drawn on the overlay in frame X (a preview: a tool's, a grip's), in one color. */
export function entMarkup(w, ent, X, col = BLUE, wpx = 1.5) {
  const k = 1 / (PPI * w.zoom);
  let s = '';
  const sh = draftShape({ id: 'preview', style: 'thin', ...ent }, X, { sheet: { w: w.drawing.w, h: w.drawing.h } });
  if (!sh) return '';
  const d = draftPath(sh.prims);
  if (d) s += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${f4(wpx * k)}" stroke-linejoin="round"/>`;
  for (const F of sh.fills) s += `<path d="${F.map((L) => `M${L.map((q) => `${f4(q[0])} ${f4(q[1])}`).join('L')}Z`).join('')}" fill="${col}" fill-opacity=".35" fill-rule="evenodd" stroke="none"/>`;
  if (sh.loops && (ent.kind === 'region')) s += `<path d="${sh.loops.map((L) => `M${L.map((q) => `${f4(q[0])} ${f4(q[1])}`).join('L')}Z`).join('')}" fill="${col}" fill-opacity=".12" fill-rule="evenodd" stroke="${col}" stroke-width="${f4(k)}"/>`;
  if (sh.hatch?.segs?.length) s += `<path d="${sh.hatch.segs.slice(0, 4000).map((g) => `M${f4(g[0])} ${f4(g[1])}L${f4(g[2])} ${f4(g[3])}`).join('')}" stroke="${col}" stroke-width="${f4(0.8 * k)}"/>`;
  for (const t of sh.texts) s += `<text x="${f4(t.p[0])}" y="${f4(t.p[1])}" font-size="${f4(t.size)}" font-family="Arial, Helvetica, sans-serif" fill="${col}" text-anchor="${t.anchor || 'start'}"${Math.abs(t.ang || 0) > 0.01 ? ` transform="rotate(${f4(-t.ang)} ${f4(t.p[0])} ${f4(t.p[1])})"` : ''}>${String(t.text).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`;
  return s;
}

/** A guide (polar, tracking) that lies along the cue's level / plumb run: the cue draws that line. */
function guideOnCue(g, sc) {
  if (!g?.a || !g?.b) return false;
  const lvl = sc.kind === 'level', i = lvl ? 1 : 0, e = 1e-6;
  return Math.abs(g.a[i] - g.b[i]) < e && Math.abs(g.a[i] - sc.a0[i]) < e;
}

/** The overlay: the snap, what the tool would make (blue), its rubber band. */
function overlayOf(c, freehand) {
  const w = c.w;
  const k = 1 / (PPI * w.zoom);
  let s = '';
  if (freehand && freehand.length > 1) s += `<polyline points="${freehand.map((p) => `${f4(p[0])},${f4(p[1])}`).join(' ')}" fill="none" stroke="${BLUE}" stroke-width="${f4(1.5 * k)}"/>`;
  const sc = c.cueNow?.() || null;
  for (const t of c.tracks || []) s += trackMark(w, t);
  // (a polar or tracking guide that lies along the level / plumb run is the cue's: it draws it)
  for (const g of c.guides || []) { if (sc?.kind && guideOnCue(g, sc)) continue; s += guideMark(w, g, c.snap?.q || c.q); }
  s += snapMark(w, c.snap);
  let ents = [];
  try { ents = c.T.preview?.(c) || []; } catch (e) { console.warn(e); }
  const X = c.X || (c.q ? (c.frameAt(c.q, c.snap) ? w.xfs.get(c.frameAt(c.q, c.snap)) : paperFrame()) : paperFrame()) || paperFrame();
  for (const e of ents) {
    if (!e) continue;
    // (0.73.0) a preview in its own frame (_X: the MODIFY tools' copies, each on its view) and a lit one (_hl: picked)
    const Xe = e._X || X, col = e._hl ? '#e07000' : BLUE;
    if (e.rubber) { const a = e.paper ? e.a : Xe.P(e.a), b = e.paper ? e.b : Xe.P(e.b); s += `<line x1="${f4(a[0])}" y1="${f4(a[1])}" x2="${f4(b[0])}" y2="${f4(b[1])}" stroke="${col}" stroke-width="${f4(k)}" stroke-dasharray="${f4(4 * k)} ${f4(3 * k)}"/>`; continue; }
    if (e.paperMark) { s += e.paperMark; continue; }
    const { _X, _hl, ...ent } = e;
    s += entMarkup(w, { ...ent, ...(_X ? {} : c.view ? { view: c.view } : {}) }, Xe, col, _hl ? 2.5 : 1.5);
  }
  // (0.108.0) the cue: the rubber band in the level / plumb tint, the run-on, the symbol; the arc and the length dimension
  if (sc) {
    if (sc.kind && !(c.T.offset && c.offset())) { const a = sc.a0, b = c.q; s += `<line class="cue-band" x1="${f4(a[0])}" y1="${f4(a[1])}" x2="${f4(b[0])}" y2="${f4(b[1])}" stroke="${sc.cue.tint}" stroke-width="${f4(1.5 * k)}" stroke-linecap="round"/>`; }
    s += sc.svg();
  }
  // (0.73.0) what a tool draws itself (a window, a measure's lines and words)
  if (c.T.overlay) { try { s += c.T.overlay(c) || ''; } catch (e) { console.warn(e); } }
  return s;
}

// ------------------------------------------------------------------------------------------ building blocks

/** Lines (and the arcs of Radius) of a chain of frame points, Offset first: what Line draws. */
function chainEnts(pts, { offset = 0, radius = 0, closed = false } = {}) {
  let P = pts;
  if (P.length < 2) return [];
  if (offset) { const o = offsetPoly({ pts: P, bulges: P.map(() => 0), closed }, offset); if (o?.pts?.length > 1) P = o.pts; }
  if (radius > 0 && P.length > 2) {
    const r = roundCorners({ pts: P, bulges: P.map(() => 0), closed }, radius);
    if (r) {
      const out = [];
      for (const el of polyElems(r) || []) {
        if (el.t === 'line') out.push({ kind: 'line', a: el.a, b: el.b });
        else if (el.t === 'arc') out.push({ kind: 'arc', c: el.c, r: el.r, a0: el.a0, da: el.da });
      }
      return out;
    }
  }
  const out = [];
  for (let i = 0; i + 1 < P.length; i++) if (dist(P[i], P[i + 1]) > 1e-9) out.push({ kind: 'line', a: P[i], b: P[i + 1] });
  if (closed && P.length > 2) out.push({ kind: 'line', a: P[P.length - 1], b: P[0] });
  return out;
}

/** A closed shape (a poly) as a pline entity, rounded (Radius) and offset (Offset: out from the shape) as asked. */
function shapeEnt(poly, c, shape) {
  if (!poly) return null;
  let P = poly;
  const r = c.radius();
  if (r > 0) P = roundCorners(P, r) || P;
  const off = c.offset();
  // a counterclockwise loop's left is its inside: Offset goes out
  if (off) { const o = offsetPoly(P, -off); if (o) P = o; }
  return { kind: 'pline', pts: P.pts, bulges: P.bulges, closed: true, shape };
}

/** Its frame's point of a paper point (another view's line seen in this frame). */
const framed = (c, q) => c.X.U(q);

/** A region's loops (frame) from paper loops. */
const loopsToFrame = (c, loops) => loops.map((L) => ({ pts: L.map((q) => c.X.U(q)), bulges: L.map(() => 0) }));

/** Every stroke of the sheet near paper point q as paper segments (a boundary picked inside): drafting and views. */
function segsNear(w, q, R) {
  const box = [q[0] - R, q[1] - R, q[0] + R, q[1] + R];
  const hit = (a, b) => !(Math.max(a[0], b[0]) < box[0] || Math.min(a[0], b[0]) > box[2] || Math.max(a[1], b[1]) < box[1] || Math.min(a[1], b[1]) > box[3]);
  const out = [];
  for (const l of w.snaps?.lines || []) if (hit(l.qa, l.qb)) out.push([l.qa[0], l.qa[1], l.qb[0], l.qb[1]]);
  for (const sh of w.model?.drafts || []) {
    if (!sh.bbox || sh.bbox[2] < box[0] || sh.bbox[0] > box[2] || sh.bbox[3] < box[1] || sh.bbox[1] > box[3] || sh.noPrint) continue;
    for (const p of sh.prims || []) {
      const pts = primPtsPaper(p);
      for (let i = 0; i + 1 < pts.length; i++) if (hit(pts[i], pts[i + 1])) out.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
    }
    for (const L of sh.loops || []) for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; if (hit(a, b)) out.push([a[0], a[1], b[0], b[1]]); }
  }
  // circles of the views
  for (const ci of w.snaps?.circles || []) {
    if (dist(ci.q, q) - ci.rq > R) continue;
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a = [ci.q[0] + ci.rq * Math.cos((TAU * i) / n), ci.q[1] + ci.rq * Math.sin((TAU * i) / n)];
      const b = [ci.q[0] + ci.rq * Math.cos((TAU * (i + 1)) / n), ci.q[1] + ci.rq * Math.sin((TAU * (i + 1)) / n)];
      out.push([a[0], a[1], b[0], b[1]]);
    }
  }
  return out;
}

/** A paper primitive's points (draft.js primPts without the import cycle's cost). */
function primPtsPaper(p) {
  if (p.t === 'line') return [p.a, p.b];
  if (p.t === 'poly') {
    if (!p.bulges || p.bulges.every((b) => !b)) return p.closed ? [...p.pts, p.pts[0]] : p.pts;
    const out = [];
    const n = p.pts.length;
    for (let i = 0; i < (p.closed ? n : n - 1); i++) {
      const a = p.pts[i], b = p.pts[(i + 1) % n], bu = p.bulges[i] || 0;
      out.push(a);
      if (!bu) continue;
      // seen counterclockwise: worked out y up
      const A = arcFromBulge([a[0], -a[1]], [b[0], -b[1]], bu);
      if (A) for (let k = 1; k < 12; k++) { const t = A.a0 + (A.da * k) / 12; out.push([A.c[0] + A.r * Math.cos(t), -(A.c[1] + A.r * Math.sin(t))]); }
    }
    if (!p.closed) out.push(p.pts[n - 1]); else out.push(p.pts[0]);
    return out;
  }
  if (p.t === 'circle' || p.t === 'arc') {
    const a0 = p.t === 'arc' ? p.a0 : 0, da = p.t === 'arc' ? p.da : TAU, n = Math.max(8, Math.ceil(Math.abs(da) / (Math.PI / 24)));
    const out = [];
    for (let i = 0; i <= n; i++) { const t = a0 + (da * i) / n; out.push([p.c[0] + p.r * Math.cos(t), p.c[1] + p.r * Math.sin(t)]); }
    return out;
  }
  return [];
}

/** The angle (radians) of q seen from c in a frame, and its sweep followed as the pointer moves (center-ends arcs). */
function follow(c, center, q) {
  const a = Math.atan2(q[1] - center[1], q[0] - center[0]);
  const e = c.extra;
  if (e.lastAng === undefined) { e.lastAng = a; e.sweep = 0; return 0; }
  let d = a - e.lastAng;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  e.sweep += d;
  e.lastAng = a;
  return e.sweep;
}

// ------------------------------------------------------------------------------------------ the tools

/** Two clicks make one thing: a and b. */
const twoClick = (make, label) => ({
  click: async (c, p) => {
    c.pts.push(p);
    if (c.pts.length < 2) return;
    const [a, b] = c.pts;
    c.reset();
    if (dist(a, b) < 1e-9) return;
    await c.commit([make(a, b, c)], label);
  },
  preview: (c) => (c.pts.length === 1 && c.cur ? [make(c.pts[0], c.cur, c)] : []),
});

const LINE_INFO = 'Click each point, or type a length (10\'6", 3\'<45) and press Enter. Shift: straight across or up and down. Space: the offset to the other side. Esc or Enter ends.';

export const TOOLS = {
  // ---------------------------------------------------------------- lines
  line: {
    cue: true,
    title: 'LINE', icon: 'line', undo: 'Line', chain: true, offset: true, radius: true, radiusLabel: 'Radius (round each corner)',
    info: LINE_INFO,
    hint: (c) => (c.pts.length ? `Line: click the next point${c.cur ? ` (${c.fmt(dist(c.pts[c.pts.length - 1], c.cur))}${c.units()})` : ''}, or type a length; Enter or Esc ends` : 'Line (DL): click where it starts'),
    click: async (c, p) => {
      c.pts.push(p);
      if (c.pts.length >= 2 && !c.opt('chain')) {
        const ents = chainEnts(c.pts, { offset: c.offset() });
        c.reset();
        await c.commit(ents, 'Line');
      }
    },
    preview: (c) => {
      if (!c.pts.length || !c.cur) return [];
      const pts = [...c.pts, c.cur];
      return chainEnts(pts, { offset: c.offset(), radius: c.radius() });
    },
    finish: async (c) => {
      const ents = chainEnts(c.pts, { offset: c.offset(), radius: c.radius() });
      c.reset();
      if (ents.length) await c.commit(ents, ents.length > 1 ? 'Lines' : 'Line');
    },
  },
  pline: {
    cue: (c) => !c.extra.arc,
    title: 'POLYLINE', icon: 'dl-polyline', undo: 'Polyline', offset: true, radius: true, radiusLabel: 'Radius (round each corner)',
    info: 'Click each point. A: the next part is an arc (it carries on from the last one); L: a straight again; C: close it. Backspace takes the last point back. Enter ends.',
    hint: (c) => (c.pts.length ? `Polyline (${c.extra.arc ? 'arc' : 'line'}): the next point; A arc, L line, C close, Enter ends` : 'Polyline (PL): click where it starts'),
    start: (c) => { c.extra.bulges = []; },
    key: (c, e) => {
      const k = e.key.toLowerCase();
      if (!c.pts.length || e.ctrlKey || e.metaKey) return false;
      if (k === 'a') { c.extra.arc = true; return true; }
      if (k === 'l') { c.extra.arc = false; return true; }
      if (k === 'c' && c.pts.length > 2) { TOOLS.pline.finish(c, true); return true; }
      return false;
    },
    bulgeTo: (c, p) => {
      if (!c.extra.arc || !c.pts.length) return 0;
      const n = c.pts.length, a = c.pts[n - 1];
      let dir;
      if (n >= 2) {
        const prev = c.pts[n - 2], b = c.extra.bulges[n - 2] || 0;
        if (b) {
          // the last arc's direction at its end
          const A = arcFromBulge(prev, a, b);
          const t = A.a0 + A.da;
          dir = A.da > 0 ? [-Math.sin(t), Math.cos(t)] : [Math.sin(t), -Math.cos(t)];
        } else dir = sub(a, prev);
      } else dir = [1, 0];
      const A = arcTangent(a, dir, p);
      return A ? bulgeOf(A) : 0;
    },
    click: (c, p) => {
      if (!c.extra.bulges) c.extra.bulges = [];
      if (c.pts.length) c.extra.bulges[c.pts.length - 1] = TOOLS.pline.bulgeTo(c, p);
      c.pts.push(p);
    },
    back: (c) => { if (c.pts.length) { c.pts.pop(); c.extra.bulges.length = Math.max(0, c.pts.length - 1); if (!c.pts.length) c.reset(); return true; } return false; },
    ent: (c, pts, bulges, closed) => {
      let P = { pts, bulges: pts.map((_, i) => bulges[i] || 0), closed };
      const r = c.radius();
      if (r > 0) P = roundCorners(P, r) || P;
      const off = c.offset();
      if (off) { const o = offsetPoly(P, off); if (o) P = o; }
      return { kind: 'pline', pts: P.pts, bulges: P.bulges, closed };
    },
    preview: (c) => {
      if (!c.pts.length || !c.cur) return [];
      const b = [...(c.extra.bulges || [])];
      b[c.pts.length - 1] = TOOLS.pline.bulgeTo(c, c.cur);
      return [TOOLS.pline.ent(c, [...c.pts, c.cur], b, false)];
    },
    finish: async (c, closed = false) => {
      const pts = c.pts, bulges = c.extra.bulges || [];
      c.reset();
      c.extra.bulges = [];
      if (pts.length < 2) return;
      await c.commit([TOOLS.pline.ent(c, pts, bulges, closed && pts.length > 2)], 'Polyline');
    },
  },
  arc3: {
    title: 'ARC - 3 POINT', icon: 'arc-3pt', undo: 'Arc', info: 'Click where the arc starts, a point it passes through, then where it ends.',
    hint: (c) => ['3-Point Arc: click its start', 'Click a point the arc passes through', 'Click where the arc ends'][c.pts.length] || '',
    click: async (c, p) => {
      c.pts.push(p);
      if (c.pts.length < 3) return;
      const [a, m, b] = c.pts;
      c.reset();
      const A = arc3(a, m, b);
      if (A) await c.commit([{ kind: 'arc', ...A }], 'Arc');
    },
    preview: (c) => {
      if (c.pts.length === 1 && c.cur) return [{ rubber: true, a: c.pts[0], b: c.cur }];
      if (c.pts.length === 2 && c.cur) { const A = arc3(c.pts[0], c.pts[1], c.cur); return A ? [{ kind: 'arc', ...A }] : []; }
      return [];
    },
  },
  arcSER: {
    title: 'ARC - START-END-RADIUS', icon: 'arc-3pt', undo: 'Arc', radius: true, radiusLabel: 'Radius',
    info: 'Click where the arc starts and where it ends, then move the pointer to its size. With Radius on, the last click picks the side.',
    hint: (c) => ['Start-End-Radius Arc: click its start', 'Click where the arc ends', 'Move to its size and click'][c.pts.length] || '',
    make: (c, a, b, m) => {
      const r = c.radius();
      return r > 0 ? arcStartEndRadius(a, b, r, m) : arc3(a, m, b);
    },
    click: async (c, p) => {
      c.pts.push(p);
      if (c.pts.length < 3) return;
      const [a, b, m] = c.pts;
      c.reset();
      const A = TOOLS.arcSER.make(c, a, b, m);
      if (A) await c.commit([{ kind: 'arc', ...A }], 'Arc'); else toast('That radius is shorter than half the chord', 'info', 2500);
    },
    preview: (c) => {
      if (c.pts.length === 1 && c.cur) return [{ rubber: true, a: c.pts[0], b: c.cur }];
      if (c.pts.length === 2 && c.cur) { const A = TOOLS.arcSER.make(c, c.pts[0], c.pts[1], c.cur); return A ? [{ kind: 'arc', ...A }] : []; }
      return [];
    },
  },
  arcCenter: {
    title: 'ARC - CENTER-ENDS', icon: 'arc-center', undo: 'Arc', radius: true, radiusLabel: 'Radius',
    info: 'Click the center, then where the arc starts (its radius), then where it ends: it runs the way you move.',
    hint: (c) => ['Center-Ends Arc: click its center', 'Click where the arc starts', 'Move round the way it runs, and click where it ends'][c.pts.length] || '',
    move: (c) => { if (c.pts.length === 2 && c.cur) follow(c, c.pts[0], c.cur); },
    make: (c, ctr, a, b) => {
      const r = c.radius();
      const A = r > 0 ? add(ctr, mul(unit(sub(a, ctr)) || [1, 0], r)) : a;
      const ccw = (c.extra.sweep ?? 1) >= 0;
      return arcCenterEnds(ctr, A, b, ccw);
    },
    click: async (c, p) => {
      c.pts.push(p);
      if (c.pts.length === 2) { c.extra.lastAng = undefined; follow(c, c.pts[0], p); }
      if (c.pts.length < 3) return;
      const [ctr, a, b] = c.pts;
      const A = TOOLS.arcCenter.make(c, ctr, a, b);
      c.reset();
      if (A) await c.commit([{ kind: 'arc', ...A }], 'Arc');
    },
    preview: (c) => {
      if (c.pts.length === 1 && c.cur) return [{ rubber: true, a: c.pts[0], b: c.cur }];
      if (c.pts.length === 2 && c.cur) { const A = TOOLS.arcCenter.make(c, c.pts[0], c.pts[1], c.cur); return A ? [{ kind: 'arc', ...A }] : []; }
      return [];
    },
  },
  arcTangent: {
    title: 'ARC - TANGENT END', icon: 'arc-tangent', undo: 'Arc',
    info: 'Click the end of a line or an arc of the drafting: the arc starts there, carrying on from it. Then click where it ends.',
    hint: (c) => (c.pts.length ? 'Tangent End Arc: click where the arc ends' : 'Tangent End Arc: click the end of a drafting line or arc'),
    click: async (c, p) => {
      if (!c.pts.length) {
        // the end clicked and its direction out of the line or arc
        const e = elemAt(c.w, c.q);
        if (!e) { toast('Click the end of a drafting line or arc', 'info', 2500); c.reset(); return; }
        const el = elemToFrame(e.el, c.X);
        let start, dir;
        if (el.t === 'line') {
          const ea = dist(p, el.a) < dist(p, el.b);
          start = ea ? el.a : el.b; dir = ea ? sub(el.a, el.b) : sub(el.b, el.a);
        } else if (el.t === 'arc') {
          const p0 = add(el.c, [el.r * Math.cos(el.a0), el.r * Math.sin(el.a0)]), t1 = el.a0 + el.da, p1 = add(el.c, [el.r * Math.cos(t1), el.r * Math.sin(t1)]);
          const atStart = dist(p, p0) < dist(p, p1), t = atStart ? el.a0 : t1, s = Math.sign(el.da);
          const tan = [-Math.sin(t) * s, Math.cos(t) * s];
          start = atStart ? p0 : p1; dir = atStart ? mul(tan, -1) : tan;
        } else { toast('Click the end of a drafting line or arc', 'info', 2500); c.reset(); return; }
        c.pts.push(start);
        c.extra.dir = dir;
        return;
      }
      const A = arcTangent(c.pts[0], c.extra.dir, p);
      c.reset();
      if (A) await c.commit([{ kind: 'arc', ...A }], 'Arc');
    },
    preview: (c) => { if (c.pts.length === 1 && c.cur) { const A = arcTangent(c.pts[0], c.extra.dir, c.cur); return A ? [{ kind: 'arc', ...A }] : []; } return []; },
  },
  arcFillet: {
    title: 'ARC - FILLET', icon: 'sketch-fillet', undo: 'Fillet Arc', radius: true, radiusLabel: 'Radius',
    info: 'Click two drafting lines on the sides to keep, then move to the arc\'s size and click (or have Radius on). The lines are cut back to the arc.',
    hint: (c) => ['Fillet Arc: click the first line (on the side to keep)', 'Click the second line', 'Move to the arc\'s size and click'][c.extra.picks?.length || 0] || '',
    noSnap: true,
    pickLine: (c) => {
      const e = elemAt(c.w, c.q, { kinds: new Set(['line']) });
      return e ? { id: e.id, a: c.X.U(e.el.a), b: c.X.U(e.el.b), pick: c.cur } : null;
    },
    plan: (c, r) => {
      const [l1, l2] = c.extra.picks;
      return filletArc({ a: l1.a, b: l1.b }, { a: l2.a, b: l2.b }, r, l1.pick, l2.pick);
    },
    radiusAt: (c, q) => {
      // the arc through the pointer: its middle on the bisector at the pointer's distance from the corner
      const [l1, l2] = c.extra.picks;
      const F = filletArc({ a: l1.a, b: l1.b }, { a: l2.a, b: l2.b }, 1, l1.pick, l2.pick);
      if (!F) return 0;
      const corner = intersectLines(l1.a, l1.b, l2.a, l2.b);
      if (!corner) return 0;
      const half = Math.asin(Math.min(1, dist(F.arc.c, F.t1) / dist(F.arc.c, corner)));
      const t = dist(q, corner);
      const s = Math.sin(half);
      return s < 1 ? (t / (1 - s)) * s : 0;
    },
    click: async (c, p) => {
      c.extra.picks ||= [];
      if (c.extra.picks.length < 2) {
        const L = TOOLS.arcFillet.pickLine(c);
        if (!L) { toast('Click a drafting line', 'info', 2000); if (!c.extra.picks.length) c.reset(); return; }
        if (c.extra.picks.some((x) => x.id === L.id)) { toast('Click another line', 'info', 2000); return; }
        c.extra.picks.push(L);
        if (c.extra.picks.length < 2 || !(c.radius() > 0)) { c.pts = [p]; return; }
      }
      const r = c.radius() > 0 ? c.radius() : TOOLS.arcFillet.radiusAt(c, p);
      const F = r > 0 ? TOOLS.arcFillet.plan(c, r) : null;
      const picks = c.extra.picks;
      c.reset();
      if (!F) { toast('Those lines do not make a corner a fillet fits', 'info', 2500); return; }
      await filletCommit(c, picks, F);
    },
    preview: (c) => {
      if ((c.extra.picks?.length || 0) < 2 || !c.cur) return [];
      const r = c.radius() > 0 ? c.radius() : TOOLS.arcFillet.radiusAt(c, c.cur);
      const F = r > 0 ? TOOLS.arcFillet.plan(c, r) : null;
      return F ? [{ kind: 'arc', ...F.arc }] : [];
    },
  },
  spline: {
    title: 'SPLINE', icon: 'spline', undo: 'Spline', info: 'Click the points it passes through. C closes it, Backspace takes the last point back, Enter ends.',
    hint: (c) => (c.pts.length ? 'Spline: the next point; C closes, Enter ends' : 'Spline (SPL): click where it starts'),
    key: (c, e) => { if (e.key.toLowerCase() === 'c' && c.pts.length > 2 && !e.ctrlKey) { TOOLS.spline.finish(c, true); return true; } return false; },
    click: (c, p) => { c.pts.push(p); },
    preview: (c) => (c.pts.length && c.cur ? [{ kind: 'spline', pts: [...c.pts, c.cur], closed: false }] : []),
    finish: async (c, closed = false) => {
      const pts = c.pts;
      c.reset();
      if (pts.length >= 2) await c.commit([{ kind: 'spline', pts, closed: closed && pts.length > 2 }], 'Spline');
    },
  },
  freehand: {
    title: 'FREEHAND', icon: 'dl-freehand', undo: 'Freehand', freehand: true, noSnap: true,
    info: 'Press and draw: each stroke is a line of its own.',
    hint: 'Freehand (SK): press and draw',
    click: () => {},
    stroke: async (c, qs) => {
      if (qs.length < 2) return;
      const pts = simplify(qs.map((q) => c.X.U(q)), 0.6 / (PPI * c.w.zoom) / (c.X.s || 1));
      if (pts.length >= 2) await c.commit([{ kind: 'pline', pts, bulges: pts.map(() => 0), closed: false, shape: 'freehand' }], 'Freehand');
    },
  },
  // ---------------------------------------------------------------- shapes
  rect: {
    title: 'RECTANGLE', icon: 'rect-2pt', undo: 'Rectangle', offset: true, radius: true, radiusLabel: 'Radius (rounded corners)',
    info: 'Click one corner, then the opposite one; or type the width and height (6\',3\') and press Enter.', typedFirst: false,
    hint: (c) => (c.pts.length ? `Rectangle: click the opposite corner, or type width,height${c.cur ? ` (${c.fmt(Math.abs(c.cur[0] - c.pts[0][0]))} x ${c.fmt(Math.abs(c.cur[1] - c.pts[0][1]))})` : ''}` : 'Rectangle (REC): click a corner'),
    make: (c, a, b) => shapeEnt(rect2(a, b), c, 'rect'),
    typedValue: () => { toast('Type the width and height: 6\',3\'', 'info', 2500); },
    typedPair: async (c, W, H) => {
      if (!c.pts.length || !(W > 0) || !(H > 0)) return;
      const a = c.pts[0], cur = c.cur || add(a, [1, 1]);
      const b = add(a, [W * (Math.sign(cur[0] - a[0]) || 1), H * (Math.sign(cur[1] - a[1]) || 1)]);
      c.reset();
      const e = TOOLS.rect.make(c, a, b);
      if (e) await c.commit([e], 'Rectangle');
    },
    ...twoClickShape('rect'),
  },
  rect3: {
    cue: (c) => c.pts.length === 1,
    title: 'RECTANGLE - 3 POINT', icon: 'rect-3pt', undo: 'Rectangle', offset: true, radius: true, radiusLabel: 'Radius (rounded corners)',
    info: 'Click the two ends of one side, then how wide it is: it can lie at any angle.',
    hint: (c) => ['3-Point Rectangle: click one end of a side', 'Click the other end of that side', 'Click how wide it is'][c.pts.length] || '',
    click: async (c, p) => {
      c.pts.push(p);
      if (c.pts.length < 3) return;
      const [a, b, m] = c.pts;
      c.reset();
      const e = shapeEnt(rect3(a, b, m), c, 'rect');
      if (e) await c.commit([e], 'Rectangle');
    },
    preview: (c) => {
      if (c.pts.length === 1 && c.cur) return [{ rubber: true, a: c.pts[0], b: c.cur }];
      if (c.pts.length === 2 && c.cur) { const e = shapeEnt(rect3(c.pts[0], c.pts[1], c.cur), c, 'rect'); return e ? [e] : []; }
      return [];
    },
  },
  rectCenter: {
    title: 'RECTANGLE - CENTER', icon: 'rect-center', undo: 'Rectangle', offset: true, radius: true, radiusLabel: 'Radius (rounded corners)',
    info: 'Click the center, then a corner.',
    hint: (c) => (c.pts.length ? 'Center Rectangle: click a corner' : 'Center Rectangle: click the center'),
    make: (c, a, b) => shapeEnt(rectCenter(a, b), c, 'rect'),
    ...twoClickShape('rectCenter'),
  },
  polygon: {
    title: 'POLYGON', icon: 'polygon', undo: 'Polygon', offset: true, radius: true, radiusLabel: 'Radius (rounded corners)',
    fields: (dlg, mem, field) => {
      field('sides', dlg.value('dsides', 'Sides', { kind: 'count', expr: mem.sides ?? '6', hint: false }));
      field('pmode', dlg.dropdown('dpmode', 'Size By', [{ value: 'inscribed', label: 'A corner (inscribed)' }, { value: 'circumscribed', label: 'The middle of a side (circumscribed)' }], mem.pmode ?? 'inscribed'));
    },
    info: 'Click the center, then a corner (or the middle of a side), or type its radius.', typedFirst: false,
    hint: (c) => (c.pts.length ? 'Polygon: click a corner (or the middle of a side), or type the radius' : 'Polygon (POL): click the center'),
    make: (c, a, b) => {
      const n = Math.max(3, Math.min(1024, Math.round(c.opt('sides') || 6)));
      return shapeEnt(polygon(a, b, n, c.opt('pmode') || 'inscribed'), c, 'polygon');
    },
    typedValue: async (c, L) => {
      if (!c.pts.length) return;
      const a = c.pts[0], dir = unit(sub(c.cur || add(a, [1, 0]), a)) || [1, 0];
      const e = TOOLS.polygon.make(c, a, add(a, mul(dir, L)));
      c.reset();
      if (e) await c.commit([e], 'Polygon');
    },
    ...twoClickShape('polygon'),
  },
  circle: {
    title: 'CIRCLE', icon: 'circle-center', undo: 'Circle', radius: true, radiusLabel: 'Radius (one click places it)',
    info: 'Click the center, then a point on it; or type the radius. With Radius on, a click places a circle that size.', typedFirst: false,
    hint: (c) => (c.pts.length ? `Circle: click a point on it, or type the radius${c.cur ? ` (${c.fmt(dist(c.pts[0], c.cur))}${c.units()})` : ''}` : 'Circle (C): click the center'),
    click: async (c, p) => {
      const r0 = c.radius();
      if (r0 > 0) { c.reset(); await c.commit([{ kind: 'circle', c: p, r: r0 }], 'Circle'); return; }
      c.pts.push(p);
      if (c.pts.length < 2) return;
      const [a, b] = c.pts;
      c.reset();
      if (dist(a, b) > 1e-9) await c.commit([{ kind: 'circle', c: a, r: dist(a, b) }], 'Circle');
    },
    typedValue: async (c, L) => { if (!c.pts.length || !(L > 0)) return; const a = c.pts[0]; c.reset(); await c.commit([{ kind: 'circle', c: a, r: L }], 'Circle'); },
    preview: (c) => {
      const r0 = c.radius();
      if (r0 > 0 && c.cur) return [{ kind: 'circle', c: c.cur, r: r0 }];
      return c.pts.length === 1 && c.cur && dist(c.pts[0], c.cur) > 1e-9 ? [{ kind: 'circle', c: c.pts[0], r: dist(c.pts[0], c.cur) }] : [];
    },
  },
  circle2: {
    title: 'CIRCLE - 2 POINT', icon: 'circle-2pt', undo: 'Circle', info: 'Click the two ends of a diameter.',
    hint: (c) => (c.pts.length ? '2-Point Circle: click the other end of the diameter' : '2-Point Circle: click one end of a diameter'),
    ...twoClick((a, b) => ({ kind: 'circle', c: mul(add(a, b), 0.5), r: dist(a, b) / 2 }), 'Circle'),
  },
  circle3: {
    title: 'CIRCLE - 3 POINT', icon: 'circle-3pt', undo: 'Circle', info: 'Click three points on the circle.',
    hint: (c) => ['3-Point Circle: click a point on it', 'Click a second point', 'Click a third point'][c.pts.length] || '',
    click: async (c, p) => {
      c.pts.push(p);
      if (c.pts.length < 3) return;
      const C = circle3(...c.pts);
      c.reset();
      if (C) await c.commit([{ kind: 'circle', c: C.c, r: C.r }], 'Circle');
    },
    preview: (c) => {
      if (c.pts.length === 1 && c.cur) return [{ rubber: true, a: c.pts[0], b: c.cur }];
      if (c.pts.length === 2 && c.cur) { const C = circle3(c.pts[0], c.pts[1], c.cur); return C ? [{ kind: 'circle', c: C.c, r: C.r }] : []; }
      return [];
    },
  },
  circleTTR: {
    title: 'CIRCLE - TANGENT', icon: 'circle-tangent', undo: 'Circle', noSnap: true,
    fields: (dlg, mem, field) => { field('tr', dlg.value('dtr', 'Radius', { kind: 'length', expr: mem.tr ?? '6"' })); },
    info: 'Click two lines, circles or arcs (the drafting, or a view\'s lines) near where the circle touches them: a circle of that radius touches both.',
    hint: (c) => ((c.extra.objs?.length || 0) ? 'Tangent Circle: click the second line, circle or arc' : 'Tangent Circle (TTR): click the first line, circle or arc'),
    obj: (c) => {
      const e = elemAt(c.w, c.q, { kinds: new Set(['line', 'circle', 'arc']) });
      if (e) { const el = elemToFrame(e.el, c.X); return el.t === 'line' ? { t: 'line', a: el.a, b: el.b } : { t: 'circle', c: el.c, r: el.r }; }
      const v = c.w.snapAt(c.q, { kinds: new Set(['line', 'circle']) });
      if (v?.type === 'circle') return { t: 'circle', c: framed(c, v.q), r: v.rq / (c.X.s || 1) };
      return v?.type === 'line' ? { t: 'line', a: framed(c, v.qa), b: framed(c, v.qb) } : null;
    },
    click: async (c, p) => {
      c.extra.objs ||= [];
      const o = TOOLS.circleTTR.obj(c);
      if (!o) { toast('Click a line, a circle or an arc', 'info', 2000); if (!c.extra.objs.length) c.reset(); return; }
      c.extra.objs.push({ o, pick: p });
      if (c.extra.objs.length < 2) { c.pts = [p]; return; }
      const [A, B] = c.extra.objs, r = c.len('tr');
      c.reset();
      const C = r > 0 ? circleTTR(A.o, A.pick, B.o, B.pick, r) : null;
      if (!C) { toast('No circle of that radius touches both', 'info', 2500); return; }
      await c.commit([{ kind: 'circle', c: C.c, r: C.r }], 'Circle');
    },
    preview: (c) => {
      if ((c.extra.objs?.length || 0) !== 1 || !c.cur) return [];
      const o = TOOLS.circleTTR.obj(c);
      const r = c.len('tr');
      const C = o && r > 0 ? circleTTR(c.extra.objs[0].o, c.extra.objs[0].pick, o, c.cur, r) : null;
      return C ? [{ kind: 'circle', c: C.c, r: C.r }] : [];
    },
  },
  ellipse: {
    title: 'ELLIPSE', icon: 'dl-ellipse', undo: 'Ellipse', info: 'Click the center, then the end of one axis, then how wide the other way.',
    hint: (c) => ['Ellipse (EL): click the center', 'Click the end of one axis', 'Click how wide it is the other way'][c.pts.length] || '',
    click: async (c, p) => {
      c.pts.push(p);
      if (c.pts.length < 3) return;
      const E = ellipseFrom3(...c.pts);
      c.reset();
      if (E) await c.commit([{ kind: 'ellipse', c: E.c, ax: E.ax, ratio: E.ratio }], 'Ellipse');
    },
    preview: (c) => {
      if (c.pts.length === 1 && c.cur) return [{ rubber: true, a: c.pts[0], b: c.cur }];
      if (c.pts.length === 2 && c.cur) { const E = ellipseFrom3(c.pts[0], c.pts[1], c.cur); return E ? [{ kind: 'ellipse', c: E.c, ax: E.ax, ratio: E.ratio }] : []; }
      return [];
    },
  },
  ellipseArc: {
    title: 'PARTIAL ELLIPSE', icon: 'dl-ellipse-arc', undo: 'Partial Ellipse', info: 'Click the center, the end of one axis and how wide the other way; then where it starts and where it ends (counterclockwise).',
    hint: (c) => ['Partial Ellipse: click the center', 'Click the end of one axis', 'Click how wide it is the other way', 'Click where it starts', 'Click where it ends'][c.pts.length] || '',
    click: async (c, p) => {
      c.pts.push(p);
      if (c.pts.length === 3) { c.extra.E = ellipseFrom3(...c.pts); if (!c.extra.E) c.reset(); return; }
      if (c.pts.length < 5) return;
      const E = c.extra.E;
      const t0 = ellipseParamAt(E, c.pts[3]), t1 = ellipseParamAt(E, c.pts[4]);
      c.reset();
      if (E && t0 !== null && t1 !== null) await c.commit([{ kind: 'ellipse', c: E.c, ax: E.ax, ratio: E.ratio, t0, t1: t1 > t0 ? t1 : t1 + TAU }], 'Partial Ellipse');
    },
    preview: (c) => {
      if (c.pts.length === 1 && c.cur) return [{ rubber: true, a: c.pts[0], b: c.cur }];
      if (c.pts.length === 2 && c.cur) { const E = ellipseFrom3(c.pts[0], c.pts[1], c.cur); return E ? [{ kind: 'ellipse', ...E }] : []; }
      const E = c.extra.E;
      if (!E || !c.cur) return [];
      if (c.pts.length === 3) return [{ kind: 'ellipse', ...E }, { rubber: true, a: E.c, b: c.cur }];
      const t0 = ellipseParamAt(E, c.pts[3]), t1 = ellipseParamAt(E, c.cur);
      return t0 !== null && t1 !== null ? [{ kind: 'ellipse', ...E, t0, t1: t1 > t0 ? t1 : t1 + TAU }] : [];
    },
  },
  slot: {
    cue: (c) => c.pts.length === 1,
    title: 'SLOT', icon: 'slot', undo: 'Slot', offset: true,
    info: 'Click the center of one end, then the other, then how wide.',
    hint: (c) => ['Slot: click the center of one end', 'Click the center of the other end', 'Click how wide it is'][c.pts.length] || '',
    make: (c, a, b, m) => {
      const u = unit(sub(b, a));
      if (!u) return null;
      const n = [-u[1], u[0]], w = 2 * Math.abs((m[0] - a[0]) * n[0] + (m[1] - a[1]) * n[1]);
      const P = slot(a, b, w);
      if (!P) return null;
      const off = c.offset();
      const Q = off ? offsetPoly(P, -off) || P : P;
      return { kind: 'pline', pts: Q.pts, bulges: Q.bulges, closed: true, shape: 'slot' };
    },
    click: async (c, p) => {
      c.pts.push(p);
      if (c.pts.length < 3) return;
      const e = TOOLS.slot.make(c, ...c.pts);
      c.reset();
      if (e) await c.commit([e], 'Slot');
    },
    preview: (c) => {
      if (c.pts.length === 1 && c.cur) return [{ rubber: true, a: c.pts[0], b: c.cur }];
      if (c.pts.length === 2 && c.cur) { const e = TOOLS.slot.make(c, c.pts[0], c.pts[1], c.cur); return e ? [e] : []; }
      return [];
    },
  },
  donut: {
    title: 'DONUT', icon: 'dl-donut', undo: 'Donut', noStyle: true,
    fields: (dlg, mem, field) => {
      field('din', dlg.value('ddin', 'Inside Diameter', { kind: 'length', expr: mem.din ?? '1"' }));
      field('dout', dlg.value('ddout', 'Outside Diameter', { kind: 'length', expr: mem.dout ?? '2"' }));
    },
    info: 'Click where each donut goes (inside diameter 0 makes a filled dot). Esc ends.',
    hint: 'Donut (DO): click its center',
    make: (c, p) => {
      const d0 = c.len('din'), d1 = c.len('dout');
      return d1 > 0 ? { kind: 'donut', c: p, r0: Math.max(0, Math.min(d0, d1)) / 2, r1: Math.max(d0, d1) / 2 } : null;
    },
    click: async (c, p) => { const e = TOOLS.donut.make(c, p); c.reset(); if (e) await c.commit([e], 'Donut'); },
    preview: (c) => (c.cur ? [TOOLS.donut.make(c, c.cur)] : []),
  },
  point: {
    title: 'POINT', icon: 'point', undo: 'Point', noStyle: true,
    fields: (dlg, mem, field) => { field('look', dlg.dropdown('dlook', 'Looks Like', [{ value: 'cross', label: 'A cross' }, { value: 'dot', label: 'A dot' }, { value: 'x', label: 'An X' }, { value: 'circle', label: 'A circle with a cross' }], mem.look ?? 'cross')); },
    info: 'Click where each point goes. Esc ends.',
    hint: 'Point (PO): click where it goes',
    click: async (c, p) => { c.reset(); await c.commit([{ kind: 'point', p, look: c.opt('look') || 'cross' }], 'Point'); },
    preview: (c) => (c.cur ? [{ kind: 'point', p: c.cur, look: c.opt('look') || 'cross' }] : []),
  },
  // ---------------------------------------------------------------- construction
  xline: {
    cue: true,
    title: 'CONSTRUCTION LINE', icon: 'construction', undo: 'Construction Line',
    info: 'Click a point it passes through, then each click makes one through that point at the angle clicked. Backspace picks another point. Esc ends.',
    hint: (c) => (c.pts.length ? 'Construction Line: click another point on it (each click makes one); Backspace for a new point' : 'Construction Line (XL): click a point it passes through'),
    style: 'thin',
    click: async (c, p) => {
      if (!c.pts.length) { c.pts.push(p); return; }
      const d = sub(p, c.pts[0]);
      if (len(d) > 1e-9) await c.commit([{ kind: 'xline', p: c.pts[0], dir: unit(d) }], 'Construction Line');
    },
    back: (c) => { if (c.pts.length) { c.reset(); return true; } return false; },
    preview: (c) => (c.pts.length && c.cur && dist(c.pts[0], c.cur) > 1e-9 ? [{ kind: 'xline', p: c.pts[0], dir: unit(sub(c.cur, c.pts[0])) }] : []),
  },
  ray: {
    cue: true,
    title: 'RAY', icon: 'dl-ray', undo: 'Ray', info: 'Click where it starts, then each click makes one from there. Backspace picks another start. Esc ends.',
    hint: (c) => (c.pts.length ? 'Ray: click the way it runs (each click makes one)' : 'Ray: click where it starts'),
    click: async (c, p) => {
      if (!c.pts.length) { c.pts.push(p); return; }
      const d = sub(p, c.pts[0]);
      if (len(d) > 1e-9) await c.commit([{ kind: 'ray', p: c.pts[0], dir: unit(d) }], 'Ray');
    },
    back: (c) => { if (c.pts.length) { c.reset(); return true; } return false; },
    preview: (c) => (c.pts.length && c.cur && dist(c.pts[0], c.cur) > 1e-9 ? [{ kind: 'ray', p: c.pts[0], dir: unit(sub(c.cur, c.pts[0])) }] : []),
  },
  refplane: {
    cue: true,
    title: 'REFERENCE PLANE', icon: 'dl-refplane', undo: 'Reference Plane', noStyle: true, noColor: true,
    fields: (dlg, mem, field) => { field('rpname', dlg.text('drpname', 'Name', '', { placeholder: 'Optional' })); },
    info: 'Click its two ends. A reference plane is green and dashed on the screen and never prints.',
    hint: (c) => (c.pts.length ? 'Reference Plane: click its other end' : 'Reference Plane (RP): click one end'),
    ...twoClick((a, b, c) => ({ kind: 'refplane', a, b, ...(String(c.opt('rpname') || '').trim() ? { name: String(c.opt('rpname')).trim() } : {}) }), 'Reference Plane'),
  },
  pickLines: {
    title: 'PICK LINES', icon: 'dl-pick-lines', undo: 'Pick Lines', offset: true, noSnap: true,
    info: 'Click a line on the sheet - a duct\'s side, a wall, a grid line, a view\'s edge or a drafting line - and a drafting line is drawn on it (Offset: that far toward the side the pointer is on).',
    hint: 'Pick Lines: click a duct\'s side, a wall, a grid line or a view\'s edge',
    plan: (c) => {
      const L = lineAt(c.w, c.q);
      if (!L) return null;
      const X = c.X || (L.view ? c.w.xfs.get(L.view) : null) || paperFrame();
      let a = X.U(L.a), b = X.U(L.b);
      const off = c.offset();
      if (off) {
        const u = unit(sub(b, a)); if (!u) return null;
        const n = [-u[1], u[0]], q = X.U(c.q);
        const side = (q[0] - a[0]) * n[0] + (q[1] - a[1]) * n[1] >= 0 ? 1 : -1;
        a = add(a, mul(n, off * side)); b = add(b, mul(n, off * side));
      }
      return { view: L.view ?? null, ent: { kind: 'line', a, b } };
    },
    click: async (c) => {
      // its frame: the view of the line picked, else the view under it, else the paper
      const L = lineAt(c.w, c.q);
      if (!L) { toast('Click a line', 'info', 1800); c.reset(); return; }
      c.view = c.opt('place') === 'paper' ? null : (L.view || c.w.viewAt(c.q, 0)?.id || null);
      c.X = c.view ? c.w.xfs.get(c.view) || paperFrame() : paperFrame();
      const P = TOOLS.pickLines.plan(c);
      if (P) await c.commit([P.ent], 'Pick Lines');
      c.reset();
    },
    preview: (c) => { const P = c.q ? TOOLS.pickLines.plan(c) : null; return P ? [P.ent] : []; },
  },
  // ---------------------------------------------------------------- detail lines
  arrow: {
    cue: true,
    title: 'ARROW', icon: 'dl-arrow', undo: 'Arrow',
    fields: (dlg, mem, field) => {
      field('heads', dlg.dropdown('dheads', 'Heads', [{ value: 'end', label: 'At the end' }, { value: 'both', label: 'At both ends' }], mem.heads ?? 'end'));
      field('head', dlg.dropdown('dhead', 'Head', [{ value: 'filled', label: 'Filled' }, { value: 'open', label: 'Open' }, { value: 'dot', label: 'Dot' }, { value: 'tick', label: 'Tick' }], mem.head ?? 'filled'));
      field('asize', dlg.value('dasize', 'Head Size (paper)', { kind: 'length', expr: mem.asize ?? '1/8"' }));
    },
    info: 'Click its tail, then its point. Esc ends.',
    hint: (c) => (c.pts.length ? 'Arrow: click its point' : 'Arrow: click its tail'),
    ...twoClick((a, b, c) => ({ kind: 'arrow', a, b, ends: c.opt('heads') || 'end', head: c.opt('head') || 'filled', size: c.len('asize') || 0.125 }), 'Arrow'),
  },
  dline: {
    cue: true,
    title: 'DOUBLE LINE', icon: 'dl-dline', undo: 'Double Line',
    fields: (dlg, mem, field) => {
      field('dw', dlg.value('ddw', 'Width', { kind: 'length', expr: mem.dw ?? '12"' }));
      field('just', dlg.dropdown('djust', 'Drawn By', [{ value: 'center', label: 'Its middle' }, { value: 'left', label: 'Its left side' }, { value: 'right', label: 'Its right side' }], mem.just ?? 'center'));
      field('caps', dlg.dropdown('dcaps', 'Ends', [{ value: 'both', label: 'Closed at both ends' }, { value: 'none', label: 'Open' }, { value: 'start', label: 'Closed at the start' }, { value: 'end', label: 'Closed at the end' }], mem.caps ?? 'both'));
    },
    info: 'Click each point of its path (a wall, a duct drawn by hand), or type lengths. Enter ends.',
    hint: (c) => (c.pts.length ? 'Double Line: the next point; Enter ends' : 'Double Line (DL2): click where it starts'),
    ent: (c, pts) => ({ kind: 'dline', pts, w: c.len('dw') || 12, just: c.opt('just') || 'center', caps: c.opt('caps') || 'both' }),
    click: (c, p) => { c.pts.push(p); },
    preview: (c) => (c.pts.length && c.cur ? [TOOLS.dline.ent(c, [...c.pts, c.cur])] : []),
    finish: async (c) => { const pts = c.pts; c.reset(); if (pts.length >= 2) await c.commit([TOOLS.dline.ent(c, pts)], 'Double Line'); },
  },
  breakline: {
    cue: true,
    title: 'BREAK LINE', icon: 'dl-breakline', undo: 'Break Line',
    fields: (dlg, mem, field) => { field('bsize', dlg.value('dbsize', 'Zigzag Size (paper)', { kind: 'length', expr: mem.bsize ?? '1/4"' })); },
    info: 'Click its two ends: the zigzag goes in its middle.',
    hint: (c) => (c.pts.length ? 'Break Line: click its other end' : 'Break Line: click one end'),
    ...twoClick((a, b, c) => ({ kind: 'breakline', a, b, size: c.len('bsize') || 0.25 }), 'Break Line'),
  },
  matchline: {
    cue: true,
    title: 'MATCH LINE', icon: 'dl-matchline', undo: 'Match Line', noStyle: true,
    fields: (dlg, mem, field) => { field('mtext', dlg.text('dmtext', 'Words', mem.mtext ?? 'MATCH LINE - SEE SHEET ', { placeholder: 'MATCH LINE - SEE SHEET M-102' })); },
    info: 'Click its two ends: the heavy dash-dot line with its words over the middle.',
    hint: (c) => (c.pts.length ? 'Match Line: click its other end' : 'Match Line: click one end'),
    ...twoClick((a, b, c) => ({ kind: 'matchline', a, b, text: String(c.opt('mtext') ?? '').trim() }), 'Match Line'),
  },
  insulation: {
    cue: true,
    title: 'INSULATION', icon: 'dl-insulation', undo: 'Insulation',
    fields: (dlg, mem, field) => { field('iw', dlg.value('diw', 'Width (thickness)', { kind: 'length', expr: mem.iw ?? '2"' })); },
    info: 'Click each point along it: the batts run between, as thick as the width. Enter ends.',
    hint: (c) => (c.pts.length ? 'Insulation: the next point; Enter ends' : 'Insulation: click where it starts'),
    ent: (c, pts) => ({ kind: 'insulation', pts, w: c.len('iw') || 2 }),
    click: (c, p) => { c.pts.push(p); },
    preview: (c) => (c.pts.length && c.cur ? [TOOLS.insulation.ent(c, [...c.pts, c.cur])] : []),
    finish: async (c) => { const pts = c.pts; c.reset(); if (pts.length >= 2) await c.commit([TOOLS.insulation.ent(c, pts)], 'Insulation'); },
  },
  // ---------------------------------------------------------------- regions
  region: regionTool({ title: 'FILLED REGION', icon: 'dl-region', undo: 'Filled Region', fill: 'solid', edge: 'thin', mode: 'draw' }),
  hatch: regionTool({ title: 'HATCH', icon: 'dl-hatch', undo: 'Hatch', fill: 'diagonalUp', edge: 'none', mode: 'inside' }),
  mask: regionTool({ title: 'MASKING REGION', icon: 'dl-mask', undo: 'Masking Region', mask: true, edge: 'none', mode: 'draw' }),
  boundary: {
    title: 'BOUNDARY', icon: 'dl-boundary', undo: 'Boundary', noSnap: true,
    info: 'Click inside an area closed in by lines (the drafting, a view\'s lines): a closed polyline is drawn round it, and round the islands in it.',
    hint: 'Boundary (BO): click inside a closed area',
    click: async (c) => {
      const B = boundaryNear(c.w, c.q);
      c.reset();
      if (!B) { toast('That area is not closed in', 'info', 2500); return; }
      c.view = c.frameAt(c.q, null);
      c.X = c.view ? c.w.xfs.get(c.view) || paperFrame() : paperFrame();
      const loops = [B.outer, ...B.holes].map((L) => L.map((q) => c.X.U(q)));
      await c.commit(loops.map((pts) => ({ kind: 'pline', pts, bulges: pts.map(() => 0), closed: true, shape: 'boundary' })), 'Boundary');
      c.reset();
    },
  },
  // ---------------------------------------------------------------- along a line
  divide: {
    title: 'DIVIDE', icon: 'dl-divide', undo: 'Divide', noStyle: true, noPlace: true, noSnap: true,
    fields: (dlg, mem, field) => { field('parts', dlg.value('dparts', 'Parts', { kind: 'count', expr: mem.parts ?? '4', hint: false })); },
    info: 'Click a drafting line, arc, circle or polyline: points go where it splits into that many equal parts.',
    hint: 'Divide (DIV): click a drafting line, arc or curve',
    click: async (c) => {
      const n = Math.max(2, Math.round(c.opt('parts') || 4));
      const r = alongPick(c);
      c.reset();
      if (!r) { toast('Click a drafting line, arc, circle or polyline', 'info', 2500); return; }
      c.view = r.d.view || null; c.X = r.X;
      const pts = pointsAlong(r.elems, { count: n }) || [];
      await c.commit(pts.map((x) => ({ kind: 'point', p: x.p, look: 'cross' })), 'Divide');
      c.reset();
    },
  },
  measure: {
    title: 'MEASURE', icon: 'dl-measure', undo: 'Measure', noStyle: true, noPlace: true, noSnap: true,
    fields: (dlg, mem, field) => { field('step', dlg.value('dstep', 'Every', { kind: 'length', expr: mem.step ?? '4\'' })); },
    info: 'Click a drafting line, arc or curve near the end to measure from: a point goes every length along it.',
    hint: 'Measure: click a drafting line or curve near the end to measure from',
    click: async (c) => {
      const step = c.len('step');
      const r = alongPick(c);
      c.reset();
      if (!r || !(step > 0)) { toast('Click a drafting line, arc, circle or polyline', 'info', 2500); return; }
      c.view = r.d.view || null; c.X = r.X;
      const fromEnd = r.u > 0.5;
      const pts = pointsAlong(r.elems, { step, from: fromEnd ? 'end' : 'start' }) || [];
      await c.commit(pts.map((x) => ({ kind: 'point', p: x.p, look: 'cross' })), 'Measure');
      c.reset();
    },
  },
  // ---------------------------------------------------------------- symbols
  symbol: {
    title: 'SYMBOL', icon: 'dl-symbol', undo: 'Symbol',
    fields: (dlg, mem, field, c) => {
      const pick = c.args?.sym && SYMBOLS[c.args.sym] ? c.args.sym : (mem.sym && SYMBOLS[mem.sym] ? mem.sym : 'north');
      const fSym = field('sym', dlg.dropdown('dsym', 'Symbol', SYMBOL_IDS.map((k) => ({ value: k, label: SYMBOLS[k].label })), pick));
      const fSize = field('ssize', dlg.value('dssize', SYMBOLS[pick].sizeLabel || 'Size', { kind: 'length', expr: mem[`size:${pick}`] ?? `${SYMBOLS[pick].size}"` }));
      field('sang', dlg.value('dsang', 'Angle', { kind: 'angle', expr: mem.sang ?? '0 deg' }));
      field('sflip', dlg.check('dsflip', 'Flip', mem.sflip ?? false));
      field('sfit', dlg.check('dsfit', 'Fit to the duct clicked', mem.sfit ?? true));
      // the gallery: a tile a symbol
      const tiles = h('div', { class: 'dl-gallery', style: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', margin: '4px 0' } });
      const paint = () => { for (const t of tiles.children) t.classList.toggle('on', t.dataset.sym === fSym.value); };
      for (const k of SYMBOL_IDS) {
        const b = h('button', { class: 'btn small', 'data-sym': k, title: SYMBOLS[k].label, style: { padding: '3px 2px', fontSize: '10.5px', whiteSpace: 'normal', lineHeight: '1.15' } }, SYMBOLS[k].label);
        b.onclick = () => { fSym.value = k; fSym.el.dispatchEvent(new Event('change')); };
        tiles.append(b);
      }
      dlg.custom(tiles);
      fSym.el.addEventListener('change', () => {
        const S = SYMBOLS[fSym.value];
        fSize.setExpr(mem[`size:${fSym.value}`] ?? `${S.size}"`);
        const lab = fSize.row?.querySelector(':scope > label');
        if (lab) lab.textContent = S.sizeLabel || 'Size';
        paint();
      });
      paint();
    },
    info: 'Pick a symbol and click where it goes (a flex duct: its two ends). On a duct plan a volume damper, a fire damper, an access door or a trapeze clicked on a duct takes that duct\'s width and runs with it. Space turns a one-click symbol 90 degrees.',
    hint: (c) => (SYMBOLS[c.opt('sym')]?.twoPoint ? (c.pts.length ? 'Flex Duct: click its other end' : 'Flex Duct: click one end') : `${SYMBOLS[c.opt('sym')]?.label || 'Symbol'}: click where it goes; Space turns it`),
    key: (c, e) => { if (e.key === ' ') { c.extra.turn = ((c.extra.turn || 0) + 90) % 360; return true; } return false; },
    ent: (c, at, b = null) => {
      const sym = c.opt('sym') || 'north', S = SYMBOLS[sym];
      const ang0 = ((Number(c.opt('sang')) || 0) * 180) / Math.PI;
      const e = { kind: 'symbol', sym, at, ang: ang0 + (c.extra.turn || 0), size: c.len('ssize') || S.size, ...(c.opt('sflip') ? { flip: true } : {}) };
      if (S.twoPoint && b) { const v = sub(b, at); e.len = len(v); e.ang = (Math.atan2(v[1], v[0]) * 180) / Math.PI; }
      // on a duct plan, a duct's symbol clicked on a straight: across that duct, as wide as it (a trapeze's rods 2" out
      // each side; an access door on the duct's side, its length kept)
      if (FITS.has(sym) && c.opt('sfit') && c.fit && c.view === c.fit.view) {
        e.ang = c.fit.ang + (c.extra.turn || 0);
        if (sym === 'accessDoor') {
          const a = (c.fit.ang * Math.PI) / 180, n = [-Math.sin(a), Math.cos(a)];
          e.at = add(c.fit.at, mul(n, (c.opt('sflip') ? -1 : 1) * (c.fit.w / 2)));
          if (c.opt('sflip')) delete e.flip;
        } else {
          e.at = c.fit.at;
          e.size = sym === 'trapeze' ? c.fit.w + 4 : c.fit.w;
        }
      }
      return e;
    },
    move: (c) => { c.fit = ductFit(c); },
    click: async (c, p) => {
      const S = SYMBOLS[c.opt('sym') || 'north'];
      c.fit = ductFit(c);
      if (S.twoPoint) {
        c.pts.push(p);
        if (c.pts.length < 2) return;
        const [a, b] = c.pts;
        c.reset();
        if (dist(a, b) > 1e-9) await c.commit([TOOLS.symbol.ent(c, a, b)], S.label);
        return;
      }
      const e = TOOLS.symbol.ent(c, p);
      const mem = memOf('symbol');
      mem[`size:${e.sym}`] = c.app.fmtLen(c.len('ssize'));
      c.reset();
      await c.commit([e], S.label);
    },
    preview: (c) => {
      if (!c.cur) return [];
      const S = SYMBOLS[c.opt('sym') || 'north'];
      if (S.twoPoint) return c.pts.length ? [TOOLS.symbol.ent(c, c.pts[0], c.cur)] : [];
      return [TOOLS.symbol.ent(c, c.cur)];
    },
  },
};

/** The symbols a duct clicked on a duct plan fits: they go across it, as wide as it (an access door on its side). */
const FITS = new Set(['damper', 'fireDamper', 'trapeze', 'accessDoor']);

/** Click, click: a shape from its two points (Rectangle, Center Rectangle, Polygon: T.make). */
function twoClickShape(key) {
  return {
    click: async (c, p) => {
      c.pts.push(p);
      if (c.pts.length < 2) return;
      const [a, b] = c.pts;
      c.reset();
      const e = TOOLS[key].make(c, a, b);
      if (e) await c.commit([e], TOOLS[key].undo);
    },
    preview: (c) => { if (c.pts.length !== 1 || !c.cur) return []; const e = TOOLS[key].make(c, c.pts[0], c.cur); return e ? [e] : []; },
  };
}

/** The point two infinite lines cross at. */
function intersectLines(a, b, p, q) {
  const d1 = sub(b, a), d2 = sub(q, p), den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((p[0] - a[0]) * d2[1] - (p[1] - a[1]) * d2[0]) / den;
  return add(a, mul(d1, t));
}

/** A fillet made: its arc, and the two drafting lines cut back to it (each kept on the side clicked). */
async function filletCommit(c, picks, F) {
  const w = c.w;
  const ents = [{ kind: 'arc', ...F.arc }];
  const st = c.opt('style'), col = c.opt('color');
  const view = c.frameView(), FX = c.frameXf();
  const arc = { id: did('k'), kind: 'arc', ...F.arc, style: st || 'thin', ...(col && col !== '#000000' ? { color: col } : {}), ...(view ? { view } : {}) };
  await w.edit('Fillet Arc', (d, s) => {
    for (const [i, L] of picks.entries()) {
      const ent = (s.drafts || []).find((x) => x.id === L.id);
      if (!ent || ent.kind !== 'line') continue;
      const X = frameOf(ent, w.xfs);
      if (!X) continue;
      // the tangent point in the line's own frame (the arc's frame may be another)
      const t = X.U(FX.P(i === 0 ? F.t1 : F.t2));
      const keep = (i === 0 ? F.keep1 : F.keep2) === 'a' ? ent.a : ent.b;
      ent.a = keep; ent.b = t;
    }
    (s.drafts ||= []).push(arc);
  }, { recompute: false });
  return ents;
}

/** The drafting element picked along (Divide, Measure): its entity, its frame, its path, where along it was clicked. */
function alongPick(c) {
  const e = elemAt(c.w, c.q);
  if (!e) return null;
  const it = c.w.item(e.id);
  if (!it || it.kind !== 'draft') return null;
  const d = it.obj;
  const X = frameOf(d, c.w.xfs);
  if (!X) return null;
  const elems = draftElems(d);
  if (!elems.length) return null;
  // where along the whole path the click was
  const q = X.U(c.q);
  let total = 0, at = 0, bd = Infinity;
  for (const el of elems) {
    const r = nearestOnElem(el, q);
    const L = el.t === 'line' ? dist(el.a, el.b) : el.t === 'arc' ? el.r * Math.abs(el.da) : TAU * el.r;
    if (r && r.d < bd) { bd = r.d; at = total + r.u * L; }
    total += L;
  }
  return { d, X, elems, u: total > 0 ? at / total : 0 };
}

/** The duct straight under the pointer on a duct plan (a symbol fitted to it): { at, ang, w } in the plan's inches. */
function ductFit(c) {
  const w = c.w;
  if (!c.q || !w.ductAt) return null;
  const v = w.viewAt(c.q, 0);
  if (!v || v.type !== 'plan') return null;
  const hit = w.ductAt(c.q);
  const ref = hit?.ref;
  if (!ref?.run || (ref.kind !== 'straight' && ref.kind !== 'joint')) return null;
  const job = w.ductMod?.()?.job || w.app.takeoffWs?.job;
  const run = job?.runs?.find((r) => r.id === ref.run);
  const seg = ref.seg ?? 0;
  if (!run?.pts?.[seg + 1]) return null;
  const X = w.xfs.get(v.id);
  if (!X) return null;
  const a = run.pts[seg], b = run.pts[seg + 1], u = unit(sub(b, a));
  if (!u) return null;
  const q = X.U(c.q), t = (q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1];
  const at = add(a, mul(u, t));
  // (a job's piece of duct: its size { shape, w, d }, w across the plan)
  const size = run.segs?.[seg]?.size || run.segs?.[0]?.size;
  const wd = Number(size?.w) || 0;
  if (!(wd > 0)) return null;
  return { at, ang: (Math.atan2(u[1], u[0]) * 180) / Math.PI, w: wd, view: v.id };
}

/** A region tool (Filled Region, Hatch, Masking Region): drawn, picked inside, or a closed shape picked. */
function regionTool({ title, icon, undo, fill = 'solid', edge = 'thin', mode = 'draw', mask = false }) {
  const T = {
    title, icon, undo, styleNone: true, styleLabel: 'Boundary Line', style: edge,
    fields: (dlg, mem, field) => {
      if (!mask) {
        field('fill', dlg.dropdown('dfill', 'Pattern', PATTERN_IDS.map((k) => ({ value: k, label: HATCH_PATTERNS[k].label })), mem.fill ?? fill));
        field('pscale', dlg.value('dpscale', 'Pattern Scale', { kind: 'scalar', expr: mem.pscale ?? '1', hint: false }));
        field('pang', dlg.value('dpang', 'Pattern Angle', { kind: 'angle', expr: mem.pang ?? '0 deg' }));
      }
      field('rmode', dlg.seg('drmode', 'Boundary', [{ value: 'draw', label: 'Draw' }, { value: 'inside', label: 'Pick Inside' }, { value: 'shape', label: 'Pick Shape' }], mem.rmode ?? mode));
    },
    info: `${mask ? 'A masking region hides what is under it (white, no line round it unless you pick one). ' : ''}Draw: click its corners (A: an arc, L: straight, Backspace: take one back), Enter closes it. Pick Inside: click inside an area closed in by lines. Pick Shape: click a closed drafting shape (a rectangle, a circle, a closed polyline).`,
    hint: (c) => {
      const m = c.opt('rmode');
      if (m === 'inside') return `${title[0]}${title.slice(1).toLowerCase()}: click inside an area closed in by lines`;
      if (m === 'shape') return `${title[0]}${title.slice(1).toLowerCase()}: click a closed drafting shape`;
      return c.pts.length ? `${title[0]}${title.slice(1).toLowerCase()}: the next corner; A arc, L line, Enter closes it` : `${title[0]}${title.slice(1).toLowerCase()}: click its first corner`;
    },
    start: (c) => { c.extra.bulges = []; },
    region: (c, loops) => {
      const e = { kind: 'region', loops };
      if (mask) { e.mask = true; e.fill = 'none'; } else {
        e.fill = c.opt('fill') || fill;
        const sc = Number(c.opt('pscale'));
        if (Number.isFinite(sc) && sc > 0 && sc !== 1) e.pscale = sc;
        const pa = ((Number(c.opt('pang')) || 0) * 180) / Math.PI;
        if (pa) e.pang = pa;
      }
      e.edge = c.opt('style') || edge;
      return e;
    },
    key: (c, e) => {
      if (c.opt('rmode') !== 'draw' || !c.pts.length || e.ctrlKey) return false;
      const k = e.key.toLowerCase();
      if (k === 'a') { c.extra.arc = true; return true; }
      if (k === 'l') { c.extra.arc = false; return true; }
      if (k === 'c' && c.pts.length > 2) { T.finish(c); return true; }
      return false;
    },
    click: async (c, p) => {
      const m = c.opt('rmode');
      if (m === 'inside') {
        const B = boundaryNear(c.w, c.q);
        c.reset();
        if (!B) { toast('That area is not closed in', 'info', 2500); return; }
        c.view = c.frameAt(c.q, null);
        c.X = c.view ? c.w.xfs.get(c.view) || paperFrame() : paperFrame();
        await c.commit([T.region(c, loopsToFrame(c, [B.outer, ...B.holes]))], undo);
        c.reset();
        return;
      }
      if (m === 'shape') {
        const e = elemAt(c.w, c.q);
        const it = e ? c.w.item(e.id) : null;
        const d = it?.kind === 'draft' ? it.obj : null;
        const L = d ? draftLoops(d) : [];
        c.reset();
        if (!L.length) { toast('Click a closed drafting shape: a rectangle, a circle, a closed polyline', 'info', 3000); return; }
        c.view = d.view || null;
        c.X = frameOf(d, c.w.xfs) || paperFrame();
        await c.commit([T.region(c, L.map((pts) => ({ pts, bulges: pts.map(() => 0) })))], undo);
        c.reset();
        return;
      }
      // drawn: corners (and arcs)
      if (c.pts.length) c.extra.bulges[c.pts.length - 1] = TOOLS.pline.bulgeTo(c, p);
      c.pts.push(p);
    },
    back: (c) => { if (c.pts.length) { c.pts.pop(); c.extra.bulges.length = Math.max(0, c.pts.length - 1); if (!c.pts.length) c.reset(); return true; } return false; },
    preview: (c) => {
      if (c.opt('rmode') !== 'draw' || !c.pts.length || !c.cur) return [];
      const b = [...(c.extra.bulges || [])];
      b[c.pts.length - 1] = TOOLS.pline.bulgeTo(c, c.cur);
      const pts = [...c.pts, c.cur];
      return pts.length > 2 ? [T.region(c, [{ pts, bulges: pts.map((_, i) => b[i] || 0) }])] : [{ kind: 'pline', pts, bulges: b, closed: false }];
    },
    finish: async (c) => {
      const pts = c.pts, b = c.extra.bulges || [];
      c.reset();
      c.extra.bulges = [];
      if (pts.length < 3) return;
      await c.commit([T.region(c, [{ pts, bulges: pts.map((_, i) => b[i] || 0) }])], undo);
    },
  };
  return T;
}

/** The closed area round paper point q (Boundary, Pick Inside): grown out until it closes in, or null. */
export function boundaryNear(w, q) {
  const radii = [0.5, 1.5, 4.5, 13.5];
  for (const R of radii) {
    const segs = segsNear(w, q, R);
    if (segs.length < 3) continue;
    // (a plan's background can hold tens of thousands of lines: past this many, no wider look)
    if (segs.length > 8000) return null;
    const B = boundaryAt(segs.map((s) => [s[0], -s[1], s[2], -s[3]]), [q[0], -q[1]]);
    if (!B) continue;
    // y up for the search: back to the paper
    const outer = B.outer.map((p) => [p[0], -p[1]]);
    // closed in by lines all inside the search square: else look wider
    const inside = outer.every((p) => Math.abs(p[0] - q[0]) < R * 0.999 && Math.abs(p[1] - q[1]) < R * 0.999);
    if (!inside && R < radii[radii.length - 1]) continue;
    return { outer, holes: (B.holes || []).map((L) => L.map((p) => [p[0], -p[1]])) };
  }
  return null;
}

/** Douglas-Peucker: a freehand stroke's points within tol of it. */
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    let m = -1, md = tol;
    const a = pts[i], b = pts[j], ab = sub(b, a), L = len(ab);
    for (let k = i + 1; k < j; k++) {
      const p = pts[k];
      const d = L > 1e-12 ? Math.abs((p[0] - a[0]) * ab[1] - (p[1] - a[1]) * ab[0]) / L : dist(p, a);
      if (d > md) { md = d; m = k; }
    }
    if (m >= 0) { keep[m] = true; stack.push([i, m], [m, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

export const DRAFT_TOOL_IDS = Object.keys(TOOLS);

/** Start drafting tool `key` (commands.js). */
export function startDraft(app, key, args = {}) {
  runDraft(app, key, args);
}

/** (for the Line Style / Color commands) The drafting picked on the sheet. */
export function pickedDrafts(app) {
  const w = ws(app);
  return w ? [...w.sel].map((id) => w.item(id)).filter((x) => x?.kind === 'draft').map((x) => x.obj) : [];
}
