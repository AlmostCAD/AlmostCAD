/**
 * dxf.js - export a JDCAD drawing sheet as DXF text.
 *
 * Takes the SAME sheet model as renderSheetSVG (render.js) and draws it from the same layout functions (frameLayout,
 * titleBlockLayout, viewLayout, layoutMark, layoutDim, noteLayout, balloonLayout, tableLayout), so positions, text and
 * arrowheads always agree with the SVG. No DOM, no dependencies besides writeDXF (../io/dxf.js).
 *
 * Coordinates: the sheet model is in paper inches with its origin at the TOP-LEFT and y DOWN; the DXF is in inches with its
 * origin at the sheet's BOTTOM-LEFT and y up, so every point goes to (x, sheet.h - y). Rotations and arc angles flip sign.
 *
 * Layers (ACI colour, linetype):
 *   BORDER 7, TITLE 7, HEADING 7, VISIBLE 7, HIDDEN 8 DASHED, TANGENT 8, BEND 3 CENTER, HATCH 8, DIM 7, DIMTEXT 7,
 *   NOTES 7, NOTES_RED 1, BALLOONS 7, TABLES 7, MARKS 7, VIEWLABELS 7, and a duct plan's (0.64.0): DUCT-FITTING, DUCT-CAP,
 *   DUCT-MARKS, DUCT-MARKS-DN (DASHED), DEVICES, FLEX, (0.82.0) DUCT-LINER (DASHED), BACKGROUND 8, BACKGROUND-GRID 8 CENTER,
 *   BACKGROUND-TEXT 8,
 *   MATCHLINE CENTER, and its labels (0.65.0) DUCT-LABELS, (0.91.0) its hangers' rod lengths HANGERS, (0.92.0) a duct
 *   section's sizes and heights SECTION-TEXT, (0.72.0) the sheet's drafting by line style: DRAFT-THIN,
 *   DRAFT-MEDIUM, DRAFT-WIDE, DRAFT-HIDDEN HIDDEN, DRAFT-CENTER CENTER, DRAFT-PHANTOM PHANTOM, DRAFT-DASHED DASHED,
 *   DRAFT-OVERHEAD HIDDEN2, DRAFT-MATCHLINE PHANTOM, and DRAFT-FILL, DRAFT-HATCH 8, DRAFT-MASK, DRAFT-TEXT
 *   (all of them are always in the LAYER table). A drafting line's color goes with it (its own ACI); a filled region is
 *   SOLIDs, a hatch its pattern's LINEs, a masking region white SOLIDs drawn over the views; reference planes stay out.
 *
 * What does not carry over: logo images (R12 has no image entity), line weights, bold type, and stacked fractions - a DXF TEXT is
 * one line, so a dimension reads `10 11/16`, `36 1/16in`, `Ø2 1/2`. TEXT heights are the sheet's font sizes in inches.
 * Clipped (detail) views keep only the part of every curve inside the clip circle. Hatching is real geometry: 45 degree LINEs
 * 0.1" apart, clipped to the hatch polygons with the even-odd rule (a polygon inside another is a hole).
 *
 * Unknown or malformed items are skipped, never thrown for; only a `sheet` that is not an object throws.
 */
import { writeDXF } from '../io/dxf.js';
import { overkill } from '../io/overkill.js';
import { partsToString } from './dimtext.js';
import { tolBlock } from './tolerance.js';
import { primsDXF, symLayer, SYM_LAYERS } from './shopsyms.js';
import {
  frameLayout, headingLayout, titleBlockLayout, titleBlockRect, viewLayout, layoutMark, layoutDim, noteLayout, balloonLayout,
  tableLayout, cleanPts, plabelLayout, leaderSegs, cloudDelta, CLOUD_ARC,
} from './render.js';
import { cloudBulges } from './clouds.js';
import { aciOf, primPts } from './draft.js';
import { fillTrapezoids } from './draftfill.js';

// ------------------------------------------------------------------------------------------ layers

/** The layers every sheet export defines: {name, color (ACI), linetype?}. */
export const SHEET_LAYERS = Object.freeze(
  [
    { name: 'BORDER', color: 7 },
    { name: 'TITLE', color: 7 },
    { name: 'HEADING', color: 7 },
    { name: 'VISIBLE', color: 7 },
    { name: 'HIDDEN', color: 8, linetype: 'DASHED' },
    { name: 'TANGENT', color: 8 },
    { name: 'BEND', color: 3, linetype: 'CENTER' },
    { name: 'HATCH', color: 8 },
    { name: 'DIM', color: 7 },
    { name: 'DIMTEXT', color: 7 },
    { name: 'NOTES', color: 7 },
    { name: 'NOTES_RED', color: 1 },
    { name: 'BALLOONS', color: 7 },
    { name: 'TABLES', color: 7 },
    { name: 'MARKS', color: 7 },
    { name: 'VIEWLABELS', color: 7 },
    // (0.64.0) a duct plan's lines (ductplan.js) and the sheet's architecture under them (sheetbg.js)
    { name: 'DUCT-FITTING', color: 7 },
    { name: 'DUCT-CAP', color: 7 },
    { name: 'DUCT-MARKS', color: 7 },
    { name: 'DUCT-MARKS-DN', color: 7, linetype: 'DASHED' },
    { name: 'DEVICES', color: 7 },
    { name: 'FLEX', color: 7 },
    // (0.82.0, update E2) a lined duct's liner, drawn at the Fine detail level
    { name: 'DUCT-LINER', color: 7, linetype: 'DASHED' },
    { name: 'BACKGROUND', color: 8 },
    { name: 'BACKGROUND-GRID', color: 8, linetype: 'CENTER' },
    { name: 'BACKGROUND-TEXT', color: 8 },
    { name: 'MATCHLINE', color: 7, linetype: 'CENTER' },
    // (0.65.0) the duct labels: piece numbers, lengths, sizes and heights, fittings' words, air devices
    { name: 'DUCT-LABELS', color: 7 },
    // (0.91.0) the hangers' rod lengths on a duct plan; (0.92.0) a duct section's sizes and heights
    { name: 'HANGERS', color: 7 },
    { name: 'SECTION-TEXT', color: 7 },
    // (0.67.0) revision clouds and their deltas
    { name: 'REVISIONS', color: 7 },
    // (0.72.0) drafting on the sheet (draft.js): a layer per line style, its fills, hatches, masks and words
    { name: 'DRAFT-THIN', color: 7 },
    { name: 'DRAFT-MEDIUM', color: 7 },
    { name: 'DRAFT-WIDE', color: 7 },
    { name: 'DRAFT-HIDDEN', color: 7, linetype: 'HIDDEN' },
    { name: 'DRAFT-CENTER', color: 7, linetype: 'CENTER' },
    { name: 'DRAFT-PHANTOM', color: 7, linetype: 'PHANTOM' },
    { name: 'DRAFT-DASHED', color: 7, linetype: 'DASHED' },
    { name: 'DRAFT-OVERHEAD', color: 7, linetype: 'HIDDEN2' },
    { name: 'DRAFT-MATCHLINE', color: 7, linetype: 'PHANTOM' },
    { name: 'DRAFT-FILL', color: 7 },
    { name: 'DRAFT-HATCH', color: 8 },
    { name: 'DRAFT-MASK', color: 7 },
    { name: 'DRAFT-TEXT', color: 7 },
    // --- 0.113.0 c115d --- the shop symbols (GD&T, surface, edge), the weld symbols, break lines' and trails' phantom
    ...SYM_LAYERS,
  ].map((l) => Object.freeze({ ...l })),
);

/** Curve kinds of a view and the layer each one goes to (a duct plan's own kinds too: render.js PLAN_CURVES). */
const CURVE_LAYERS = [['back', 'BACKGROUND'], ['backDash', 'BACKGROUND-GRID'], ['device', 'DEVICES'], ['flex', 'FLEX'], ['thin', 'DUCT-FITTING'],
  ['symbol', 'DUCT-MARKS'], ['symdash', 'DUCT-MARKS-DN'], ['cap', 'DUCT-CAP'], ['liner', 'DUCT-LINER'], ['match', 'MATCHLINE'], ['visible', 'VISIBLE'], ['hidden', 'HIDDEN'], ['tangent', 'TANGENT'], ['bend', 'BEND'],
  // (0.113.0) thread lines go out dashed, with the hidden lines
  ['thread', 'HIDDEN']];

const HATCH_PITCH = 0.1; // distance between hatch lines, measured across them (same as the SVG pattern)
const HATCH_STEP = HATCH_PITCH * Math.SQRT2; // the same spacing measured along x + y
const HATCH_PHASE = HATCH_STEP / 2; // the SVG pattern draws its line half way across each tile
const MAX_HATCH_LINES = 20000; // a hatch region needing more lines than this is left unhatched (outline only)
const RED_NOTE = /^(#d00000|#f00|#ff0000|red)$/i;
const LIMIT = 1e9; // no real sheet coordinate comes near this; bigger numbers are treated as malformed
const EPS = 1e-12;
const MIN = 1e-6; // the DXF writer keeps 6 decimals: a length, radius or text height below this would be written as 0

// ------------------------------------------------------------------------------------------ small helpers

const ok = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < LIMIT;
const posNum = (v, d) => (ok(v) && v > 0 ? v : d);
const asList = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const alignOf = (anchor) => (anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left');

/** Rectangle {x, y, w, h} as 4 corner points. */
const rectPts = (r) => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];

/** Flat [x, y, ...] as [[x, y], ...]: non-finite pairs and immediately repeated points are dropped. */
function ptsOf(flat) {
  const c = cleanPts(flat);
  const out = [];
  for (let i = 0; i + 1 < c.length; i += 2) {
    const last = out[out.length - 1];
    if (!last || last[0] !== c[i] || last[1] !== c[i + 1]) out.push([c[i], c[i + 1]]);
  }
  return out;
}

// ------------------------------------------------------------------------------------------ entity sink

/**
 * Collects writeDXF entities. Everything is given in PAPER coordinates and flipped here (y -> H - y). Anything with a
 * non-finite or absurdly large number, or that would be degenerate (empty text, a length, radius or height below the 6
 * decimals the file keeps), is dropped.
 */
function makeSink(H) {
  const out = [];
  const flip = (y) => H - y;
  return {
    out,
    line(layer, x1, y1, x2, y2, color) {
      if (!ok(x1) || !ok(y1) || !ok(x2) || !ok(y2) || Math.hypot(x2 - x1, y2 - y1) < MIN) return;
      out.push({ type: 'LINE', layer, a: [x1, flip(y1)], b: [x2, flip(y2)], ...(color ? { color } : {}) });
    },
    poly(layer, pts, closed, color) {
      if (pts.length < (closed ? 3 : 2) || !pts.every((p) => ok(p[0]) && ok(p[1]))) return;
      out.push({ type: 'POLYLINE', layer, pts: pts.map((p) => [p[0], flip(p[1])]), closed, ...(color ? { color } : {}) });
    },
    /** (0.72.0) A polyline with arcs: bulges turn the same way as seen, so they keep their sign through the flip. */
    bpoly(layer, pts, bulges, closed, color) {
      if (pts.length < (closed ? 3 : 2) || !pts.every((p) => ok(p[0]) && ok(p[1]))) return;
      const b = pts.map((_, i) => (ok(bulges?.[i]) ? bulges[i] : 0));
      out.push({ type: 'POLYLINE', layer, pts: pts.map((p) => [p[0], flip(p[1])]), bulges: b, closed, ...(color ? { color } : {}) });
    },
    /** (0.72.0) A filled three- or four-sided shape (its corners in order round it). */
    solid(layer, pts, color) {
      if (pts.length < 3 || pts.length > 4 || !pts.every((p) => ok(p[0]) && ok(p[1]))) return;
      const L = Math.max(...pts.map((p) => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1])));
      if (!(L >= MIN)) return;
      out.push({ type: 'SOLID', layer, pts: pts.map((p) => [p[0], flip(p[1])]), ...(color ? { color } : {}) });
    },
    circle(layer, cx, cy, r, color) {
      if (ok(cx) && ok(cy) && ok(r) && r >= MIN) out.push({ type: 'CIRCLE', layer, c: [cx, flip(cy)], r, ...(color ? { color } : {}) });
    },
    /** (0.67.0) A revision cloud round paper points: one closed polyline of scallops, bulging out once flipped. */
    cloud(layer, pts, arc) {
      if (pts.length < 3 || !pts.every((p) => ok(p[0]) && ok(p[1]))) return;
      const v = cloudBulges(pts.map((p) => [p[0], flip(p[1])]), { arc });
      if (v.length >= 3) out.push({ type: 'POLYLINE', layer, pts: v.map((q) => [q[0], q[1]]), bulges: v.map((q) => q[2]), closed: true });
    },
    /** Arc about (cx, cy) in paper space from angle a0 to a1 (radians, a1 > a0, increasing angle = clockwise on the paper). */
    arc(layer, cx, cy, r, a0, a1, color) {
      if (!ok(cx) || !ok(cy) || !ok(r) || r < MIN || !ok(a0) || !ok(a1) || !(a1 - a0 > MIN)) return;
      // the y flip mirrors the arc: paper angle t becomes DXF angle -t, and DXF arcs run counter-clockwise from start to end
      out.push({ type: 'ARC', layer, c: [cx, flip(cy)], r, start: (-a1 * 180) / Math.PI, end: (-a0 * 180) / Math.PI, ...(color ? { color } : {}) });
    },
    /** One-line text with its baseline anchor at (x, y); `rot` is DXF degrees (counter-clockwise, y up). */
    text(layer, x, y, h, text, align = 'left', rot = 0, color) {
      if (typeof text !== 'string' || text.trim() === '' || !ok(x) || !ok(y) || !ok(h) || h < MIN || !ok(rot)) return;
      out.push({ type: 'TEXT', layer, p: [x, flip(y)], h, text, rot: rot + 0, align, ...(color ? { color } : {}) });
    },
  };
}

// ------------------------------------------------------------------------------------------ clipping to a circle

const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
const inDisk = (p, c) => (p[0] - c.cx) ** 2 + (p[1] - c.cy) ** 2 <= c.r * c.r * (1 + 1e-12) + 1e-12;

/** The part [t0, t1] (0 = p, 1 = q) of the segment p -> q that lies inside the disk `c` {cx, cy, r}; null when it misses the disk. */
function segInDisk(p, q, c) {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const fx = p[0] - c.cx;
  const fy = p[1] - c.cy;
  const a = dx * dx + dy * dy;
  const k = fx * fx + fy * fy - c.r * c.r;
  if (a < 1e-24) return k <= 0 ? [0, 1] : null;
  const b = fx * dx + fy * dy; // |p + t d - c|^2 = r^2  <=>  a t^2 + 2 b t + k = 0
  const disc = b * b - a * k;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  const t0 = Math.max(0, (-b - root) / a);
  const t1 = Math.min(1, (-b + root) / a);
  return t0 <= t1 ? [t0, t1] : null;
}

/** Clip an open polyline [[x, y], ...] to the disk: the pieces inside, each as its own polyline (split where it leaves). */
function clipOpen(pts, c) {
  const pieces = [];
  let cur = null; // the piece still growing: only while the polyline is inside the disk at its last vertex
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    const iv = segInDisk(p, q, c);
    if (!iv) {
      cur = null;
      continue;
    }
    const a = iv[0] <= EPS ? p : lerp(p, q, iv[0]);
    const b = iv[1] >= 1 - EPS ? q : lerp(p, q, iv[1]);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-9) {
      cur = null; // the segment only grazes the circle
      continue;
    }
    if (cur && iv[0] <= EPS) {
      cur.push(b);
    } else {
      cur = [a, b];
      pieces.push(cur);
    }
    if (iv[1] < 1 - EPS) cur = null;
  }
  return pieces;
}

/** Clip a closed polygon to the disk: `closed` = the polygon itself when it lies entirely inside, else `open` = the pieces inside. */
function clipRing(ring, c) {
  const start = ring.findIndex((p) => !inDisk(p, c));
  if (start < 0) return { closed: ring, open: [] };
  const rotated = [...ring.slice(start), ...ring.slice(0, start), ring[start]]; // begins and ends outside: no piece spans the seam
  return { closed: null, open: clipOpen(rotated, c) };
}

// ------------------------------------------------------------------------------------------ hatching

/**
 * 45 degree hatch lines (paper space) inside a set of polygons under the even-odd rule. The lines are the SVG hatch pattern's:
 * x + y = sqrt(2) * (0.05 + 0.1 k), i.e. 0.1" apart across their length, running from lower-left to upper-right on the paper.
 * @param {number[][][]} rings polygons as [[x, y], ...]
 * @returns {number[][]} segments [x1, y1, x2, y2]
 */
function hatchLines(rings) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const ring of rings) {
    for (const p of ring) {
      lo = Math.min(lo, p[0] + p[1]);
      hi = Math.max(hi, p[0] + p[1]);
    }
  }
  if (!(hi > lo)) return [];
  const lineAt = (k) => HATCH_PHASE + k * HATCH_STEP;
  const k0 = Math.ceil((lo - HATCH_PHASE) / HATCH_STEP) - 1;
  const count = Math.floor((hi - HATCH_PHASE) / HATCH_STEP) + 2 - k0;
  if (count > MAX_HATCH_LINES) return [];
  const crossings = Array.from({ length: count }, () => []);
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % ring.length];
      const sp = p[0] + p[1];
      const sq = q[0] + q[1];
      if (sp === sq) continue; // parallel to the hatch lines
      const a = Math.min(sp, sq);
      const b = Math.max(sp, sq);
      // the lines with a <= c < b cross this edge; half-open, so a vertex lying on a line is counted by exactly one of its edges
      let k = Math.ceil((a - HATCH_PHASE) / HATCH_STEP) - 1;
      while (lineAt(k) < a) k++;
      for (; lineAt(k) < b; k++) {
        const slot = crossings[k - k0];
        if (slot) slot.push(lerp(p, q, (lineAt(k) - sp) / (sq - sp)));
      }
    }
  }
  const out = [];
  for (const pts of crossings) {
    pts.sort((m, n) => m[0] - n[0] || m[1] - n[1]); // x grows along every hatch line
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const [p, q] = [pts[i], pts[i + 1]]; // entering and leaving the region
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-9) out.push([p[0], p[1], q[0], q[1]]);
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------ sheet furniture

/** Border rectangle and the four centre tick arrows. */
function addFrame(sink, w, h) {
  const F = frameLayout(w, h);
  if (!(F.border.w > 0 && F.border.h > 0)) return;
  sink.poly('BORDER', rectPts(F.border), true);
  for (const t of F.ticks) sink.poly('BORDER', ptsOf(t.pts), true);
}

/** Every title block cell outline, label and value, and the company line (the logo image cannot be written). */
function addTitleBlock(sink, w, h, title, layout = null) {
  for (const it of titleBlockLayout(titleBlockRect({ w, h, titleBlock: layout }), title, layout)) {
    if (it.kind === 'cell') {
      sink.poly('TITLE', rectPts(it.rect), true);
      for (const tx of it.texts) sink.text('TITLE', tx.x, tx.y, tx.size, tx.text, alignOf(tx.anchor));
    } else if (it.kind === 'grid') {
      // (0.64.0) a shop drawing's block: its box, its rules and its words (turned ones reading up)
      sink.poly('TITLE', rectPts(it.rect), true);
      for (const l of it.lines) sink.line('TITLE', l[0], l[1], l[2], l[3]);
      for (const l of it.bold || []) sink.line('TITLE', l[0], l[1], l[2], l[3]);
      for (const pl of it.polys || []) { const pts = []; for (let k = 0; k + 1 < pl.length; k += 2) pts.push([pl[k], pl[k + 1]]); if (pts.length >= 2) sink.poly('TITLE', pts, false); }
      for (const tx of it.texts) sink.text('TITLE', tx.x, tx.y, tx.size, tx.text, alignOf(tx.anchor), -(tx.angle || 0));
    } else if (it.kind === 'logocell' || it.kind === 'outline') {
      sink.poly('TITLE', rectPts(it.rect), true);
    } else if (it.kind === 'company') {
      sink.text('TITLE', it.text.x, it.text.y, it.text.size, it.text.text, alignOf(it.text.anchor));
    }
  }
}

/** The heading text and its underline. */
function addHeading(sink, w, heading) {
  const H = headingLayout(w, heading);
  if (!H) return;
  sink.text('HEADING', H.x, H.y, H.size, H.text, 'center');
  sink.line('HEADING', ...H.underline);
}

// ------------------------------------------------------------------------------------------ sheet items

/** A view: its curves by kind, hatch outlines and hatch lines, the clip circle of a detail view, label and sublabel. */
function addView(sink, view) {
  const raw = view.curves && typeof view.curves === 'object' ? view.curves : {};
  const cv = {};
  for (const k of ['visible', 'hidden', 'tangent', 'bend', 'hatch', ...CURVE_LAYERS.map(([k2]) => k2)]) cv[k] = Array.isArray(raw[k]) ? raw[k] : [];
  const V = viewLayout({ ...view, curves: cv });
  const clip = V.clip;
  const open = (layer, pts) => {
    if (pts.length === 2) sink.line(layer, pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
    else sink.poly(layer, pts, false);
  };
  const openClipped = (layer, pts) => {
    for (const piece of clip ? clipOpen(pts, clip) : [pts]) if (piece.length >= 2) open(layer, piece);
  };
  for (const [kind, layer] of CURVE_LAYERS) for (const flat of cv[kind]) openClipped(layer, ptsOf(flat));
  const rings = [];
  for (const flat of cv.hatch) {
    const pts = ptsOf(flat);
    const n = pts.length;
    if (n > 1 && pts[0][0] === pts[n - 1][0] && pts[0][1] === pts[n - 1][1]) pts.pop(); // an explicit closing point
    if (pts.length >= 3) rings.push(pts);
  }
  for (const ring of rings) {
    const r = clip ? clipRing(ring, clip) : { closed: ring, open: [] };
    if (r.closed) sink.poly('HATCH', r.closed, true);
    for (const piece of r.open) open('HATCH', piece);
  }
  for (const s of hatchLines(rings)) {
    const iv = clip ? segInDisk([s[0], s[1]], [s[2], s[3]], clip) : [0, 1];
    if (!iv) continue;
    const a = lerp([s[0], s[1]], [s[2], s[3]], iv[0]);
    const b = lerp([s[0], s[1]], [s[2], s[3]], iv[1]);
    sink.line('HATCH', a[0], a[1], b[0], b[1]);
  }
  if (clip) sink.circle('VISIBLE', clip.cx, clip.cy, clip.r);
  // (a duct plan) its background's words, turned as they read (their angle is counter-clockwise, as a DXF's is)
  for (const t of Array.isArray(view.texts) ? view.texts : []) {
    if (typeof t?.text === 'string' && t.text && Number.isFinite(t.x) && Number.isFinite(t.y) && t.size > 0) sink.text(t.kind === 'match' ? 'MATCHLINE' : t.kind === 'hanger' ? 'HANGERS' : t.kind === 'section' ? 'SECTION-TEXT' : 'BACKGROUND-TEXT', t.x, t.y, t.size, t.text, 'left', Number(t.ang) || 0);
  }
  if (V.label) {
    sink.text('VIEWLABELS', V.label.x, V.label.y, V.label.size, V.label.text, alignOf(V.label.anchor));
    sink.line('VIEWLABELS', ...V.underline);
  }
  if (V.sublabel) sink.text('VIEWLABELS', V.sublabel.x, V.sublabel.y, V.sublabel.size, V.sublabel.text, alignOf(V.sublabel.anchor));
  // (0.65.0) its duct labels (render.js plabelLayout): numbers' circles, words, leaders - turned about their middles
  for (const L of Array.isArray(view.plabels) ? view.plabels : []) addPlabel(sink, L);
}

/** A duct label on DUCT-LABELS: its circle (or rounded box), its words, its leader and dot, turned as it reads. */
function addPlabel(sink, L) {
  const P = plabelLayout(L);
  if (!P) return;
  const a = (P.rot * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  // a visual counter-clockwise turn on paper whose y runs down
  const T = (x, y) => { const dx = x - P.cx, dy = y - P.cy; return [P.cx + dx * ca + dy * sa, P.cy - dx * sa + dy * ca]; };
  if (P.leader) {
    for (const sg of leaderSegs(P)) sink.line('DUCT-LABELS', ...sg);
    sink.circle('DUCT-LABELS', P.dot.cx, P.dot.cy, P.dot.r);
  }
  if (P.ring?.kind === 'circle') { const c = T(P.ring.cx, P.ring.cy); sink.circle('DUCT-LABELS', c[0], c[1], P.ring.r); }
  if (P.ring?.kind === 'stadium') {
    const { x, y, w, r } = P.ring, pts = [];
    for (let i = 0; i <= 8; i++) { const t = -Math.PI / 2 + (Math.PI * i) / 8; pts.push(T(x + w - r + r * Math.cos(t), y + r + r * Math.sin(t))); }
    for (let i = 0; i <= 8; i++) { const t = Math.PI / 2 + (Math.PI * i) / 8; pts.push(T(x + r + r * Math.cos(t), y + r + r * Math.sin(t))); }
    sink.poly('DUCT-LABELS', pts, true);
  }
  for (const t of P.texts) { const q = T(t.x, t.y); sink.text('DUCT-LABELS', q[0], q[1], t.size, t.text, t.anchor === 'middle' ? 'center' : 'left', P.rot); }
}

/** A section / detail / centre mark, drawn from layoutMark (everything continuous, on MARKS). */
function addMark(sink, mark) {
  const L = layoutMark(mark);
  if (!L) return;
  for (const s of L.segments) sink.line('MARKS', ...s.p);
  for (const ar of L.arrows) sink.poly('MARKS', ptsOf(ar.pts), true);
  for (const c of L.circles) sink.circle('MARKS', c.cx, c.cy, c.r);
  for (const t of L.texts) sink.text('MARKS', t.x, t.y, t.size, t.text, alignOf(t.anchor));
}

/** A dimension: lines, arrowheads and arcs on DIM, its one-line text on DIMTEXT rotated like the SVG text. */
function addDim(sink, dim) {
  const L = layoutDim(dim);
  if (!L) return;
  for (const s of L.segments) sink.line('DIM', ...s.p);
  for (const ar of L.arrows) sink.poly('DIM', ptsOf(ar.pts), true);
  for (const ac of [L.arc, ...L.arcExt]) if (ac) sink.arc('DIM', ac.c[0], ac.c[1], ac.r, ac.a0, ac.a1);
  // (0.80.0, update D4) an arc length's arc mark goes with its words
  if (L.sym) sink.arc('DIMTEXT', L.sym.c[0], L.sym.c[1], L.sym.r, L.sym.a0, L.sym.a1);
  if (L.text && L.text.parts?.tol) addTolText(sink, L.text);
  else if (L.text) sink.text('DIMTEXT', L.text.x, L.text.y, L.text.size, partsToString(L.text.parts), alignOf(L.text.anchor), -L.text.angle);
  // (0.78.0) a spot elevation's second line (Top & Bottom)
  if (L.text2) sink.text('DIMTEXT', L.text2.x, L.text2.y, L.text2.size, partsToString(L.text2.parts), alignOf(L.text2.anchor), -L.text2.angle);
}

// --- 0.113.0 c115d --- a dimension's number with its tolerance (tolerance.js tolBlock): the number from the left of the
// whole text, the tolerance's lines after it, Basic's box round them, all turned with the text
function addTolText(sink, T) {
  const { tol, ...base } = T.parts;
  const B = tolBlock(tol, T.size);
  const mainW = textW(partsToString(base), T.size);
  const W = mainW + (B ? B.width : 0);
  const x0 = T.anchor === 'middle' ? -W / 2 : T.anchor === 'end' ? -W : 0;
  const a = (T.angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const at = (lx, ly) => [T.x + c * lx - s * ly, T.y + s * lx + c * ly];
  const pad = B?.box ? B.width / 2 : 0;
  const m = at(x0 + pad, 0);
  sink.text('DIMTEXT', m[0], m[1], T.size, partsToString(base), 'left', -T.angle);
  for (const it of B?.items || []) { const q = at(x0 + pad + mainW + it.dx, it.dy); sink.text('DIMTEXT', q[0], q[1], it.size, it.text, 'left', -T.angle); }
  if (B?.box) sink.poly('DIMTEXT', [at(x0, -0.95 * T.size), at(x0 + W, -0.95 * T.size), at(x0 + W, 0.25 * T.size), at(x0, 0.25 * T.size)], true);
}
const textW = (str, size) => Array.from(String(str)).length * size * 0.55;

/** A note: one TEXT per line, and the leader with its arrowhead; red notes (#d00000) go to NOTES_RED. */
function addNote(sink, note) {
  const N = noteLayout(note);
  if (!N) return;
  const layer = typeof note.color === 'string' && RED_NOTE.test(note.color.trim()) ? 'NOTES_RED' : 'NOTES';
  for (const l of N.lines) sink.text(layer, l.x, l.y, N.size, l.text, alignOf(N.anchor));
  if (N.leader) {
    sink.line(layer, ...N.leader.line);
    sink.poly(layer, ptsOf(N.leader.arrow.pts), true);
  }
}

/** A balloon: circle, centred number, leader and the small circle on its target. */
function addBalloon(sink, bl) {
  const B = balloonLayout(bl);
  if (!B) return;
  sink.circle('BALLOONS', B.x, B.y, B.r);
  sink.text('BALLOONS', B.x, B.y + 0.36 * B.size, B.size, B.text, 'center');
  if (B.line) sink.line('BALLOONS', ...B.line);
  if (B.dot) sink.circle('BALLOONS', B.dot.cx, B.dot.cy, B.dot.r);
}

/** A table: outer frame, inner rules and every cell text with the SVG's alignment and truncation. */
/** (0.67.0) A revision cloud on REVISIONS: its scallops as one closed polyline of arcs, its delta and the revision. */
function addCloud(sink, c) {
  const pts = asList(c.pts).filter((q) => ok(q[0]) && ok(q[1]));
  if (pts.length < 3) return;
  sink.cloud('REVISIONS', pts, CLOUD_ARC);
  const D = cloudDelta(c);
  if (!D) return;
  sink.poly('REVISIONS', ptsOf(D.pts), true);
  if (D.text) sink.text('REVISIONS', D.c[0], D.c[1] + D.size * 0.36, D.size, D.text, 'center');
}

function addTable(sink, table) {
  const T = tableLayout(table);
  if (!T) return;
  // (the frame alone: a table's note sits under it, 0.66.0)
  const fh = T.frameH ?? T.h;
  if (T.w > 0 && fh > 0) sink.poly('TABLES', rectPts({ x: T.x, y: T.y, w: T.w, h: fh }), true);
  for (const g of T.grid) sink.line('TABLES', ...g);
  // a legend's piece number in its ring: a circle, or a rounded box for more figures
  for (const rg of T.rings || []) {
    if (rg.w <= 2 * rg.r + 1e-6) { sink.circle('TABLES', rg.x + rg.r, rg.y + rg.r, rg.r); continue; }
    const pts = [];
    for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (Math.PI * i) / 8; pts.push([rg.x + rg.w - rg.r + rg.r * Math.cos(a), rg.y + rg.r + rg.r * Math.sin(a)]); }
    for (let i = 0; i <= 8; i++) { const a = Math.PI / 2 + (Math.PI * i) / 8; pts.push([rg.x + rg.r + rg.r * Math.cos(a), rg.y + rg.r + rg.r * Math.sin(a)]); }
    sink.poly('TABLES', pts, true);
  }
  for (const tx of T.texts) sink.text('TABLES', tx.x, tx.y, tx.size, tx.text, alignOf(tx.anchor));
}

// ------------------------------------------------------------------------------------------ drafting (0.72.0)

/** The part [t0, t1] of the segment p -> q inside the rectangle [x0, y0, x1, y1] (Liang-Barsky), or null. */
function segInRect(p, q, R) {
  let t0 = 0, t1 = 1;
  const d = [q[0] - p[0], q[1] - p[1]];
  for (const [pi, di, lo, hi] of [[p[0], d[0], R[0], R[2]], [p[1], d[1], R[1], R[3]]]) {
    if (Math.abs(di) < EPS) { if (pi < lo || pi > hi) return null; continue; }
    let a = (lo - pi) / di, b = (hi - pi) / di;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t1 < t0) return null;
  }
  return [t0, t1];
}

/** A ring cut by a convex ring (Sutherland-Hodgman; the convex one counter-clockwise or clockwise either way). */
function clipConvex(ring, conv) {
  let out = ring;
  const n = conv.length;
  const area = conv.reduce((s2, p, i) => { const q = conv[(i + 1) % n]; return s2 + p[0] * q[1] - q[0] * p[1]; }, 0);
  const sgn = area >= 0 ? 1 : -1;
  for (let i = 0; i < n && out.length; i++) {
    const a = conv[i], b = conv[(i + 1) % n];
    const side = (p) => sgn * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    const inp = out;
    out = [];
    for (let j = 0; j < inp.length; j++) {
      const P = inp[j], Q = inp[(j + 1) % inp.length];
      const sp = side(P), sq = side(Q);
      if (sp >= 0) out.push(P);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
    }
  }
  return out;
}

/**
 * A drafting shape (draft.js draftShape, paper inches): its strokes on its line style's layer (a polyline with arcs as
 * one POLYLINE), a filled region as SOLIDs, a hatch as its pattern's LINEs, a mask as white SOLIDs, its words on
 * DRAFT-TEXT, all in its own color. A shape its view crops is cut to the crop (curves as short lines there).
 */
function addDraft(sink, d) {
  if (!d || d.noPrint) return;
  const black = typeof d.color !== 'string' || /^#0{6}$/.test(d.color);
  const col = black ? null : aciOf(d.color);
  const R = d.clip?.rect && d.clip.rect.every(ok) ? d.clip.rect : null;
  const C = d.clip?.circle && ok(d.clip.circle.cx) && ok(d.clip.circle.cy) && ok(d.clip.circle.r) ? d.clip.circle : null;
  const b = Array.isArray(d.bbox) && d.bbox.every(ok) ? d.bbox : null;
  const inside = (!R && !C) || (b && (R ? b[0] >= R[0] && b[1] >= R[1] && b[2] <= R[2] && b[3] <= R[3]
    : [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].every((p) => inDisk(p, C))));
  const conv = R ? [[R[0], R[1]], [R[2], R[1]], [R[2], R[3]], [R[0], R[3]]]
    : C ? Array.from({ length: 64 }, (_, i) => [C.cx + C.r * Math.cos((i * Math.PI) / 32), C.cy + C.r * Math.sin((i * Math.PI) / 32)]) : null;
  const segOut = (layer, p, q, color) => {
    if (inside) { sink.line(layer, p[0], p[1], q[0], q[1], color); return; }
    const iv = R ? segInRect(p, q, R) : segInDisk(p, q, C);
    if (!iv) return;
    const a = lerp(p, q, iv[0]), e = lerp(p, q, iv[1]);
    sink.line(layer, a[0], a[1], e[0], e[1], color);
  };
  const fillOut = (layer, loops, color) => {
    const rings = loops.map((L) => asList(L).filter((p) => ok(p[0]) && ok(p[1]))).map((L) => (inside ? L : clipConvex(L, conv))).filter((L) => L.length >= 3);
    if (!rings.length) return;
    for (const t of fillTrapezoids(rings)) sink.solid(layer, t, color);
  };
  // a mask: white over the views, under everything after it
  if (d.mask && Array.isArray(d.loops)) fillOut('DRAFT-MASK', d.loops, 255);
  for (const F of asList(d.fills)) fillOut('DRAFT-FILL', F, col);
  if (d.hatch) {
    for (const g of asList(d.hatch.segs)) if (g.length === 4 && g.every(ok)) segOut('DRAFT-HATCH', [g[0], g[1]], [g[2], g[3]], col);
    // a dot is a tiny line (a POINT would be drawn the file's own way)
    for (const p of asList(d.hatch.dots)) if (ok(p[0]) && ok(p[1])) segOut('DRAFT-HATCH', [p[0] - 0.003, p[1]], [p[0] + 0.003, p[1]], col);
  }
  const layer = typeof d.layer === 'string' && d.layer ? d.layer : 'DRAFT-THIN';
  for (const p of asList(d.prims)) {
    if (inside) {
      if (p.t === 'line' && isPtOk(p.a) && isPtOk(p.b)) sink.line(layer, p.a[0], p.a[1], p.b[0], p.b[1], col);
      else if (p.t === 'poly' && Array.isArray(p.pts)) {
        if (Array.isArray(p.bulges) && p.bulges.some((v) => v)) sink.bpoly(layer, p.pts, p.bulges, !!p.closed, col);
        else if (p.pts.length === 2 && !p.closed) sink.line(layer, p.pts[0][0], p.pts[0][1], p.pts[1][0], p.pts[1][1], col);
        else sink.poly(layer, p.pts, !!p.closed, col);
      } else if (p.t === 'circle' && isPtOk(p.c)) sink.circle(layer, p.c[0], p.c[1], p.r, col);
      else if (p.t === 'arc' && isPtOk(p.c) && ok(p.a0) && ok(p.da)) {
        // paper angles: increasing turns clockwise on the paper
        if (p.da > 0) sink.arc(layer, p.c[0], p.c[1], p.r, p.a0, p.a0 + p.da, col); else sink.arc(layer, p.c[0], p.c[1], p.r, p.a0 + p.da, p.a0, col);
      }
      continue;
    }
    // cropped: cut into short lines and kept inside the crop
    const q = primPts(p);
    for (let i = 0; i + 1 < q.length; i++) segOut(layer, q[i], q[i + 1], col);
  }
  for (const t of asList(d.texts)) {
    if (!isPtOk(t.p) || !ok(t.size)) continue;
    if (!inside && (R ? !(t.p[0] >= R[0] && t.p[0] <= R[2] && t.p[1] >= R[1] && t.p[1] <= R[3]) : !inDisk(t.p, C))) continue;
    sink.text('DRAFT-TEXT', t.p[0], t.p[1], t.size, String(t.text ?? ''), alignOf(t.anchor), Number(t.ang) || 0, col);
  }
}
const isPtOk = (p) => Array.isArray(p) && ok(p[0]) && ok(p[1]);

// ------------------------------------------------------------------------------------------ the sheet

/** An option that is on unless it is explicitly set to a false value. */
const flag = (v) => (v === undefined || v === null ? true : !!v);

/**
 * Convert a drawing sheet to DXF text (inches, y up, origin at the sheet's bottom-left; see the module comment for the layers).
 * Takes the same sheet model as renderSheetSVG: { w, h, heading, title, views, marks, dims, notes, balloons, tables }.
 * Items that are malformed or unknown are skipped, never thrown for; a sheet with no arrays at all exports just the border and
 * the title block. An invalid sheet size falls back to 17 x 11.
 *
 * @param {object} sheet the sheet model
 * @param {{version?: 'R12'|'R2000', include?: {title?: boolean, border?: boolean}}} [opts]
 *   version: DXF flavour handed to writeDXF (default 'R12'; an unknown value makes writeDXF throw a RangeError).
 *   include: `border: false` leaves out the border and centre ticks, `title: false` the title block (both default true).
 * @returns {string} ASCII DXF, LF line endings
 * @throws {TypeError} when `sheet` is not an object
 */
export function sheetToDXF(sheet, opts = {}) {
  return sheetToDXFReport(sheet, opts).text;
}

/**
 * sheetToDXF with the clean-up's report: { text, report } (src/io/overkill.js: a line, arc or circle drawn twice exactly on a
 * layer goes once, and zero-length pieces go; lines that only partly overlap stay - a section mark's heavy end over its
 * line, a centre mark's arms - and shared edges are not looked for: a hidden line under a visible one is meant). opts.clean false writes everything as drawn.
 */
export function sheetToDXFReport(sheet, opts = {}) {
  if (!sheet || typeof sheet !== 'object') throw new TypeError('sheetToDXF: sheet must be an object');
  const o = opts && typeof opts === 'object' ? opts : {};
  const inc = o.include && typeof o.include === 'object' ? o.include : {};
  const get = (key) => {
    try {
      return sheet[key];
    } catch {
      return undefined; // a property that cannot even be read counts as missing
    }
  };
  const w = posNum(get('w'), 17);
  const h = posNum(get('h'), 11);
  const sink = makeSink(h);
  // each piece runs on its own: one that fails half way (garbage deep inside an item) leaves nothing of itself behind
  const part = (fn) => {
    const n = sink.out.length;
    try {
      fn();
    } catch {
      sink.out.length = n;
    }
  };
  const each = (key, add) => {
    let list = [];
    try {
      list = asList(sheet[key]);
    } catch {
      // a list that cannot be read contributes nothing
    }
    for (const item of list) part(() => add(sink, item));
  };
  if (flag(inc.border)) part(() => addFrame(sink, w, h));
  if (flag(inc.title)) part(() => addTitleBlock(sink, w, h, sheet.title || {}, sheet.titleBlock));
  part(() => addHeading(sink, w, sheet.heading));
  each('views', addView);
  // (0.72.0) drafting: masking regions over the views (drawn first: a DXF draws in order), then the rest
  let drafts = [];
  try { drafts = asList(sheet.drafts); } catch { drafts = []; }
  for (const d of drafts) if (d.mask) part(() => addDraft(sink, d));
  for (const d of drafts) if (!d.mask) part(() => addDraft(sink, d));
  each('marks', addMark);
  each('tables', addTable);
  each('clouds', addCloud);
  each('dims', addDim);
  // --- 0.113.0 c115d --- the shop symbols, break lines, trails and a hole table's tags (shopsyms.js prims)
  each('syms', (sk, sy) => primsDXF(sk, asList(sy.prims), symLayer(sy.kind)));
  each('notes', addNote);
  each('balloons', addBalloon);
  const clean = o.clean === false ? { entities: sink.out, report: null } : overkill(sink.out, { shared: false, overlap: false });
  return { text: writeDXF({ units: 'in', version: o.version || 'R12', layers: SHEET_LAYERS, entities: clean.entities }), report: clean.report };
}
