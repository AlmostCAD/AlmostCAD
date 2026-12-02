// (0.113.0 c115d) The sheet side of the shop drawing symbols, tolerances and the new views: what buildSheet (model.js)
// calls for them. Pure: the data it reads comes in `data` (data.holes: Map(view id -> viewHoles), data.props: the
// fields' values).
import { symbolOut, tagPrims, holeNoteLines, chamferSizes, holeDec, linesText, isSym } from './shopsyms.js';
import { applyTol } from './tolerance.js';
import { breakLinePrims, cropOutlinePrims, explodeTrails } from './viewmods.js';
import { holeSizeKey } from './holes.js';
import { lengthText } from './model.js';
import { partsToString } from './dimtext.js';
import { layoutDim } from './render.js';

const isPt = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const TOL_KINDS = new Set(['linear', 'diameter', 'radius', 'angular', 'ordinate', 'arclen']);

/** A dimension's own tolerance, else the drawing's default one (style.tol); a dimension set to None keeps none. */
export function dimTol(dm, style) {
  if (!TOL_KINDS.has(dm.kind)) return null;
  if (dm.tol !== undefined) return dm.tol;
  return style?.tol || null;
}

/** The dimension's words with its tolerance. */
export function withTol(dm, text, value, style) {
  const t = dimTol(dm, style);
  return t ? applyTol(text, value, t, { angular: dm.kind === 'angular' }) : text;
}

/**
 * (Slot length) a linear dimension between two arcs or circles measured to their centres, or across them ('max': their
 * far sides, a slot's overall length) or between them ('min'): the anchors moved along the way it measures.
 */
export function arcEnds(dm, pts) {
  const m = dm.arcs;
  if (dm.kind !== 'linear' || !m || m.mode === 'center' || !isPt(pts?.a) || !isPt(pts?.b)) return pts;
  const ra = Math.abs(dm.a?.r ?? m.ra ?? 0), rb = Math.abs(dm.b?.r ?? m.rb ?? 0);
  let u;
  if (dm.orient === 'h') u = [Math.sign(pts.b[0] - pts.a[0]) || 1, 0];
  else if (dm.orient === 'v') u = [0, Math.sign(pts.b[1] - pts.a[1]) || 1];
  else { const L = Math.hypot(pts.b[0] - pts.a[0], pts.b[1] - pts.a[1]) || 1; u = [(pts.b[0] - pts.a[0]) / L, (pts.b[1] - pts.a[1]) / L]; }
  const k = m.mode === 'min' ? -1 : 1;
  return { ...pts, a: [pts.a[0] - u[0] * ra * k, pts.a[1] - u[1] * ra * k], b: [pts.b[0] + u[0] * rb * k, pts.b[1] + u[1] * rb * k] };
}

/** A chamfer note's words: "1/8 X 45°" (distance x angle) or "1/8 X 3/16" (distance x distance). */
export function chamferText(dm, sizes, style) {
  if (!sizes) return dm.saved || '?';
  const len = (v) => (dm.fmt === 'dec' ? holeDec(v, dm.places || 3) : partsToString(lengthText(v, style, { denom: dm.denom || null, styleOverride: dm.style || 'bare' })));
  const ang = Math.round(sizes.angle * 10) / 10;
  if (dm.form === 'dxd') return `${len(sizes.d1)} X ${len(sizes.d2)}`;
  return `${len(sizes.d1)} X ${ang}°`;
}

/** The point of a hole a note's leader goes to: its circle's edge toward the words, or its axis. */
function holeTip(h, X, pos) {
  const c = X.P(h.c);
  if (h.endOn) {
    const d = [pos[0] - c[0], pos[1] - c[1]], L = Math.hypot(d[0], d[1]) || 1, r = h.r * X.s;
    return [c[0] + (d[0] / L) * r, c[1] + (d[1] / L) * r];
  }
  return c;
}

/** The words of a hole note from the view's holes (its count: how many of the same size the view shows, when asked). */
export function holeNoteOf(dm, holes) {
  const h = (holes || []).find((x) => x.key === dm.hole);
  if (!h) return { hole: null, lines: dm.saved ? [[dm.saved]] : [['?']] };
  const n = dm.count === 'all' ? holes.filter((x) => holeSizeKey(x) === holeSizeKey(h) && x.endOn === h.endOn).length : 1;
  return { hole: h, lines: holeNoteLines(h, { places: dm.places || 3, count: n, oneLine: !!dm.oneLine }) };
}

/**
 * Every symbol of the sheet as drawn, into out.syms: `list` the sheet's symbol records (sheet.dims of SYM_KINDS),
 * xf: Map(view id -> its paper mapping), out: the sheet model so far (its dims: what a frame or a datum hangs on).
 */
export function sheetSymbols(list, { xf, data, out, style }) {
  const lays = new Map((out.dims || []).map((d) => [d.id, d]));
  for (const dm of list) {
    if (!isSym(dm)) continue;
    const X = dm.view ? xf.get(dm.view) : null;
    if (dm.view && !X) continue;
    const off = Array.isArray(dm.off) ? dm.off : [0, 0];
    const base = X ? X.at : [0, 0];
    const pos = [base[0] + off[0], base[1] + off[1]];
    const tp = dm.ta?.p || dm.ta;
    const tgt = isPt(tp) ? (X ? X.P(tp) : tp) : null;
    const ctx = { pos, tgt, tgtDir: null, dimLay: null, lines: null };
    if (dm.dim) {
      const pd = lays.get(dm.dim);
      if (!pd) continue; // the dimension it hung on is gone
      ctx.dimLay = layoutDim(pd);
    }
    if (dm.kind === 'datum' && Array.isArray(dm.ta?.dir) && X) {
      // the way the face looks: square to the edge it stands on, toward the box
      const e = dm.ta.dir, n = [-e[1], e[0]];
      const pn = [n[0], -n[1]];
      const toBox = tgt ? [pos[0] - tgt[0], pos[1] - tgt[1]] : [0, -1];
      ctx.tgtDir = pn[0] * toBox[0] + pn[1] * toBox[1] >= 0 ? pn : [-pn[0], -pn[1]];
    }
    if (dm.kind === 'holenote') {
      const r = holeNoteOf(dm, data?.holes?.get(dm.view));
      ctx.lines = r.lines;
      if (r.hole && X) ctx.tgt = holeTip(r.hole, X, pos);
    }
    if (dm.kind === 'chamfer') {
      const a = dm.a?.p, b = dm.b?.p;
      const sz = isPt(a) && isPt(b) && Array.isArray(dm.u1) && Array.isArray(dm.u2) ? chamferSizes(a, b, dm.u1, dm.u2) : null;
      ctx.lines = [[chamferText(dm, sz, style)]];
      if (isPt(a) && isPt(b) && X) ctx.tgt = X.P([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    }
    const s = symbolOut(dm, ctx);
    if (s) (out.syms ||= []).push(s);
  }
}

/** A drawn view's own extras: its break lines, its crop outline (Show Boundary), an exploded view's trails. */
export function viewExtras(v, X, d, entry, out) {
  const prims = [];
  const box = paperBox(entry.curves);
  if (X?.breaks && box) prims.push(...breakLinePrims(X, box, v.breakStyle || 'jagged'));
  if (X?.crop && v.cropShow) prims.push(...cropOutlinePrims(X));
  if (v.explode && v.trails !== false && d?.trails?.length) for (const t of d.trails) { const a = X.P([t[0], t[1]]), b = X.P([t[2], t[3]]); prims.push({ t: 'l', p: [a[0], a[1], b[0], b[1]], dash: true }); }
  if (prims.length) (out.syms ||= []).push({ id: `${v.id}:extra`, kind: 'viewextra', owner: v.id, prims, bbox: null, hits: [] });
}

function paperBox(curves) {
  let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity;
  for (const k of ['visible', 'hidden']) for (const pl of curves?.[k] || []) for (let i = 0; i + 1 < pl.length; i += 2) { a = Math.min(a, pl[i]); c = Math.max(c, pl[i]); b = Math.min(b, pl[i + 1]); e = Math.max(e, pl[i + 1]); }
  return a <= c ? [a, b, c, e] : null;
}

/** Columns of a hole table. */
export const HOLE_COLUMNS = [
  { key: 'tag', label: 'HOLE', w: 0.55, align: 'center' },
  { key: 'x', label: 'X LOC', w: 0.75, align: 'center' },
  { key: 'y', label: 'Y LOC', w: 0.75, align: 'center' },
  { key: 'size', label: 'SIZE', w: 1.3, align: 'left' },
  { key: 'depth', label: 'DEPTH', w: 0.75, align: 'center' },
  { key: 'thread', label: 'THREAD', w: 1.9, align: 'left' },
];

/**
 * A hole table's rows and its tags at the holes: every hole its view shows end on, tagged A1, A2 ... (a letter for each
 * size when grouped, else H1, H2 ...) with X / Y from the origin it was given (view inches), in rows by tag.
 * Returns { rows, tags: [{ key, tag, c }] } (c in view inches).
 */
export function holeTableRows(t, holes) {
  const list = (holes || []).filter((h) => h.endOn);
  const o = Array.isArray(t.origin) ? t.origin : [0, 0];
  const places = t.places || 3;
  const d = (v) => holeDec(v, places);
  const sx = (v) => (Math.abs(v) < 0.5 * 10 ** -places ? d(0) : `${v < 0 ? '-' : ''}${d(v)}`);
  // in reading order: along X, then Y
  list.sort((p, q) => (Math.abs(p.c[1] - q.c[1]) > 1e-4 ? q.c[1] - p.c[1] : p.c[0] - q.c[0]));
  const groups = new Map();
  for (const h of list) { const k = t.group === false ? 'all' : holeSizeKey(h); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(h); }
  const LET = 'ABCDEFGHJKLMNPRTUVWY';
  const rows = [], tags = [];
  [...groups.values()].forEach((g, gi) => {
    g.forEach((h, i) => {
      const tag = t.group === false ? `H${i + 1}` : `${LET[gi % LET.length]}${gi >= LET.length ? Math.floor(gi / LET.length) : ''}${i + 1}`;
      const [first, ...rest] = holeNoteLines(h, { places });
      const size = linesText([first.filter((x) => x !== 'THRU' && !(x?.glyph === 'depth')).slice(0, 3)]).trim();
      const extra = rest.filter((l) => l[0]?.glyph === 'cbore' || l[0]?.glyph === 'csink');
      rows.push({
        tag, x: sx(h.c[0] - o[0]), y: sx(h.c[1] - o[1]),
        size: [size, ...extra.map((l) => linesText([l]))].join(' '),
        depth: h.through ? 'THRU' : h.depth > 0 ? d(h.depth) : '',
        thread: h.thread?.note ? `${h.thread.note}${h.thread.length > 0 && !(h.through && h.thread.full) ? ` ↧${d(h.thread.length)}` : h.through ? ' THRU' : ''}` : '',
      });
      tags.push({ key: h.key, tag, c: h.c });
    });
  });
  return { rows, tags };
}

/** A hole table as the sheet draws it: { table fields } and its tags' and origin's prims (paper). */
export function holeTableOut(t, X, holes) {
  const { rows, tags } = holeTableRows(t, holes);
  const prims = X ? tagPrims(tags.map((g) => { const q = X.P(g.c); return { x: q[0], y: q[1], tag: g.tag }; })) : [];
  if (X && Array.isArray(t.origin)) {
    const q = X.P(t.origin);
    prims.push({ t: 'l', p: [q[0] - 0.12, q[1], q[0] + 0.12, q[1]] }, { t: 'l', p: [q[0], q[1] - 0.12, q[0], q[1] + 0.12] }, { t: 'c', c: q, r: 0.05 });
    prims.push({ t: 'tx', x: q[0] + 0.08, y: q[1] + 0.16, s: 0.08, text: 'X0 Y0', anchor: 'start' });
  }
  return { table: { title: t.title ?? 'HOLE TABLE', columns: HOLE_COLUMNS, rows: rows.length ? rows : [{ tag: '', x: '', y: '', size: 'No holes seen end on in its view', depth: '', thread: '' }], rowH: 0.22 }, prims };
}
