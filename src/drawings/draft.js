// Drafting on the sheet (0.72.0, update B3; pure, no DOM): the lines, shapes, regions and symbols drawn on a sheet, and
// what each one draws on the paper. render.js turns the shapes into SVG (the PDF prints that), dxf.js into DXF entities.
//
// sheet.drafts = [{ id, kind, view?, style, color?, ...geometry }]. An entity on a view (`view` set) keeps the view's
// coordinates (inches, y up): it moves with the view and is cropped with it. One on the paper keeps paper inches with
// y up from the sheet's top-left corner ([x, -y]). Both reach the paper through an xform (model.js): paperFrame() is
// the paper's. Lengths typed for an entity on a view are real (building) inches, on the paper paper inches; line
// styles, hatch patterns, arrowheads, break-line zigzags and text are always paper inches.
//
// Kinds and their geometry (frame units):
//   line { a, b }    pline { pts, bulges, closed, shape? }    circle { c, r }    arc { c, r, a0, da }
//   ellipse { c, ax, ratio, t0?, t1? }    spline { pts, closed }    point { p, look: dot | cross | x | circle }
//   xline { p, dir }    ray { p, dir }    refplane { a, b, name? } (never printed)
//   arrow { a, b, ends: end | both, head: filled | open | dot | tick, size (paper) }    donut { c, r0, r1 }
//   dline { pts, w, just: center | left | right, caps: both | none | start | end }    breakline { a, b, size (paper) }
//   matchline { a, b, text }    insulation { pts, w }
//   region { loops: [{ pts, bulges }], fill: pattern id, pscale, pang, edge: style id | 'none', mask? }
//   symbol { sym, at, ang (degrees), size, len?, flip? }
//
//   LINE_STYLES, STYLE_IDS, DRAFT_COLORS, aciOf(color), KIND_LABELS, SYMBOLS, SYMBOL_IDS
//   paperFrame() -> the paper's xform; frameOf(d, xfs) -> the entity's xform (null when its view is gone)
//   draftShape(d, X, { clip, ext }) -> { id, kind, layer, color, w, dash, prims, fills, hatch, texts, mask, noPrint,
//       clip, bbox } on the paper (y down): prims [{ t: line | poly | circle | arc, ... }], fills [[loop]] (even-odd),
//       hatch { segs, dots }, texts [{ p, text, size, ang, anchor }]
//   draftGeom(d, k, ext) -> the same in the entity's frame (y up), before hatching; k = frame units per paper inch
//   translateDraft(d, v) moves an entity by v (frame units) in place
//   draftElems(d) -> its path elements in its frame (line / arc / circle): picking, divide, measure, fillets
//   draftSnaps(d) -> [{ p, kind: end | mid | center | quad | node }] in its frame
//   draftLoops(d) -> its closed outlines in its frame (a region picked from a shape), or []
//   shapeSegs(shape) -> its strokes as paper segments [[x1, y1, x2, y2]] (a boundary picked inside)
import {
  arcFromBulge, polyPts, ellipsePts, splinePts, dlineSides, breakLine, insulationPts, arrowHead, polyElems,
} from './draftgeom.js';
import { hatchSegments, HATCH_PATTERNS } from './draftfill.js';

// ------------------------------------------------------------------------------------------ styles

/** The line styles: stroke width and dash in paper inches, the DXF layer and linetype. */
export const LINE_STYLES = Object.freeze({
  thin: { label: 'Thin Lines', w: 0.005, dash: null, layer: 'DRAFT-THIN' },
  medium: { label: 'Medium Lines', w: 0.01, dash: null, layer: 'DRAFT-MEDIUM' },
  wide: { label: 'Wide Lines', w: 0.02, dash: null, layer: 'DRAFT-WIDE' },
  hidden: { label: 'Hidden Lines', w: 0.008, dash: [0.08, 0.04], layer: 'DRAFT-HIDDEN', linetype: 'HIDDEN' },
  center: { label: 'Center Lines', w: 0.006, dash: [0.6, 0.08, 0.1, 0.08], layer: 'DRAFT-CENTER', linetype: 'CENTER' },
  phantom: { label: 'Phantom Lines', w: 0.008, dash: [0.6, 0.08, 0.1, 0.08, 0.1, 0.08], layer: 'DRAFT-PHANTOM', linetype: 'PHANTOM' },
  dashed: { label: 'Dashed Lines', w: 0.008, dash: [0.15, 0.06], layer: 'DRAFT-DASHED', linetype: 'DASHED' },
  overhead: { label: 'Overhead', w: 0.005, dash: [0.04, 0.03], layer: 'DRAFT-OVERHEAD', linetype: 'HIDDEN2' },
});
export const STYLE_IDS = Object.keys(LINE_STYLES);

/** The colors a drafting line can take (black first), each with the AutoCAD Color Index it goes to the DXF as. */
export const DRAFT_COLORS = Object.freeze([
  { id: '#000000', label: 'Black', aci: 7 },
  { id: '#d00000', label: 'Red', aci: 1 },
  { id: '#e07000', label: 'Orange', aci: 30 },
  { id: '#1a9e2a', label: 'Green', aci: 3 },
  { id: '#00a0c0', label: 'Cyan', aci: 4 },
  { id: '#1f50d0', label: 'Blue', aci: 5 },
  { id: '#b000b0', label: 'Magenta', aci: 6 },
  { id: '#808080', label: 'Gray', aci: 8 },
  { id: '#b8b8b8', label: 'Light Gray', aci: 9 },
]);
const HEX = /^#[0-9a-f]{6}$/i;
/** The color Index of a color (the nearest of DRAFT_COLORS); 7 (black / white) for none. */
export function aciOf(color) {
  if (typeof color !== 'string' || !HEX.test(color)) return 7;
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const c = rgb(color);
  let best = 7, bd = Infinity;
  for (const k of DRAFT_COLORS) {
    const q = rgb(k.id);
    const d = (c[0] - q[0]) ** 2 + (c[1] - q[1]) ** 2 + (c[2] - q[2]) ** 2;
    if (d < bd) { bd = d; best = k.aci; }
  }
  return best;
}

/** What each kind is called (the browser, the undo list, the hint). */
export const KIND_LABELS = Object.freeze({
  line: 'Line', pline: 'Polyline', circle: 'Circle', arc: 'Arc', ellipse: 'Ellipse', spline: 'Spline', point: 'Point',
  xline: 'Construction Line', ray: 'Ray', refplane: 'Reference Plane', arrow: 'Arrow', donut: 'Donut', dline: 'Double Line',
  breakline: 'Break Line', matchline: 'Match Line', insulation: 'Insulation', region: 'Filled Region', symbol: 'Symbol',
});

// ------------------------------------------------------------------------------------------ small helpers

const isPt = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const mul = (p, k) => [p[0] * k, p[1] * k];
const len = (p) => Math.hypot(p[0], p[1]);
const unit = (p) => { const L = len(p); return L > 1e-12 ? [p[0] / L, p[1] / L] : null; };
const perp = (p) => [-p[1], p[0]];
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const pos = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d);
const ptsOk = (a) => (Array.isArray(a) ? a.filter(isPt) : []);
const TAU = Math.PI * 2;

/** The paper's frame: paper inches, y up from the top-left corner (see the header). */
export function paperFrame() {
  return { at: [0, 0], c: [0, 0], s: 1, P: (p) => [p[0], -p[1]], U: (q) => [q[0], -q[1]] };
}

/** The xform an entity is drawn through: its view's (xfs: Map(view id -> xform)), the paper's, or null (view gone). */
export function frameOf(d, xfs) {
  if (!d?.view) return paperFrame();
  return xfs?.get?.(d.view) || null;
}

// ------------------------------------------------------------------------------------------ symbols

/**
 * The symbols gallery. Each draws in its own frame (y up, x along the symbol's angle, its insertion point at the origin)
 * from { s (its size in frame units), k (frame units per paper inch), len (a flex's length) }. `paper` symbols are
 * sized on the paper (a north arrow); the others in real inches on a view (a damper as wide as its duct) and, on the
 * bare paper (a legend), as at 1/4" = 1'-0".
 */
export const SYMBOLS = Object.freeze({
  north: { label: 'North Arrow', paper: true, size: 1, sizeLabel: 'Size', draw: ({ s }) => {
    const tip = [0, 0.5 * s], r = [0.16 * s, -0.4 * s], m = [0, -0.24 * s], l = [-0.16 * s, -0.4 * s];
    return {
      prims: [{ t: 'circle', c: [0, 0], r: 0.4 * s }, { t: 'poly', pts: [tip, r, m, l], closed: true }],
      fills: [[[tip, r, m]]],
      texts: [{ p: [0, 0.56 * s], text: 'N', size: 0.2 * s, ang: 0, anchor: 'middle' }],
    };
  } },
  hanger: { label: 'Hanger', paper: true, size: 0.12, sizeLabel: 'Size', draw: ({ s }) => {
    const r = s / 2, q = r * 0.7071;
    return { prims: [{ t: 'circle', c: [0, 0], r }, { t: 'line', a: [-q, -q], b: [q, q] }, { t: 'line', a: [-q, q], b: [q, -q] }] };
  } },
  trapeze: { label: 'Trapeze', paper: false, size: 16, sizeLabel: 'Rod spacing', draw: ({ s, k }) => {
    const over = 0.05 * k, rod = 0.025 * k;
    return {
      prims: [{ t: 'line', a: [0, -s / 2 - over], b: [0, s / 2 + over] }],
      fills: [[circleLoop([0, -s / 2], rod)], [circleLoop([0, s / 2], rod)]],
    };
  } },
  damper: { label: 'Volume Damper', paper: false, size: 12, sizeLabel: 'Duct width', draw: ({ s, k }) => {
    const r = Math.min(Math.max(1.2, 0.03 * k), s / 3);
    return { prims: [{ t: 'line', a: [0, -s / 2], b: [0, s / 2] }, { t: 'circle', c: [0, s / 2 + r * 1.35], r }] };
  } },
  fireDamper: { label: 'Fire Damper', paper: false, size: 12, sizeLabel: 'Duct width', draw: ({ s, k }) => {
    const t = Math.max(1, 0.03 * k), out = Math.max(1, 0.03 * k);
    const box = [[-t, -s / 2 - out], [t, -s / 2 - out], [t, s / 2 + out], [-t, s / 2 + out]];
    return {
      prims: [{ t: 'line', a: [0, -s / 2 - out], b: [0, s / 2 + out] }, { t: 'poly', pts: box, closed: true }],
      texts: [{ p: [0, -s / 2 - out - 0.15 * k], text: 'FD', size: 0.1 * k, ang: 0, anchor: 'middle' }],
    };
  } },
  accessDoor: { label: 'Access Door', paper: false, size: 12, sizeLabel: 'Door length', draw: ({ s, k }) => {
    const d = Math.max(1.5, 0.04 * k);
    return {
      prims: [{ t: 'poly', pts: [[-s / 2, 0], [-s / 2, d], [s / 2, d], [s / 2, 0]], closed: false }],
      texts: [{ p: [0, d + 0.05 * k], text: 'AD', size: 0.09 * k, ang: 0, anchor: 'middle' }],
    };
  } },
  vanes: { label: 'Turning Vanes', paper: false, size: 12, sizeLabel: 'Duct width', draw: ({ s }) => {
    // a square elbow from +x to +y, the vanes along its miter (from the inside corner to the outside one)
    const n = Math.max(3, Math.round(s / 3)), I = [-s / 2, s / 2], O = [s / 2, -s / 2], rho = (0.9 * s) / n;
    const prims = [];
    for (let i = 0; i < n; i++) {
      const m = add(I, mul(sub(O, I), (i + 0.5) / n));
      const S = sub(m, [rho / 2, rho / 2]);
      prims.push({ t: 'arc', c: add(S, [0, rho]), r: rho, a0: -Math.PI / 2, da: Math.PI / 2 });
    }
    return { prims };
  } },
  flex: { label: 'Flex Duct', paper: false, size: 8, sizeLabel: 'Diameter', twoPoint: true, draw: ({ s, k, len: L }) => {
    const Ln = pos(L, s * 4), amp = s * 0.08, per = Math.max(s * 0.6, 0.06 * k);
    const nper = Math.max(1, Math.round(Ln / per)), n = nper * 12;
    const wall = (y0) => { const out = []; for (let i = 0; i <= n; i++) { const x = (Ln * i) / n; out.push([x, y0 + amp * Math.sin((TAU * nper * i) / n)]); } return out; };
    return {
      prims: [{ t: 'poly', pts: wall(s / 2), closed: false }, { t: 'poly', pts: wall(-s / 2), closed: false },
        { t: 'line', a: [0, -s / 2], b: [0, s / 2] }, { t: 'line', a: [Ln, -s / 2], b: [Ln, s / 2] }],
    };
  } },
});
export const SYMBOL_IDS = Object.keys(SYMBOLS);

function circleLoop(c, r, n = 32) {
  const out = [];
  for (let i = 0; i < n; i++) { const t = (TAU * i) / n; out.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
  return out;
}

// ------------------------------------------------------------------------------------------ geometry in the frame

/** The part of the line through p along u inside box [x0, y0, x1, y1]: [a, b], or null (ray: from p on only). */
function lineInBox(p, u, box, ray = false) {
  let t0 = ray ? 0 : -Infinity, t1 = Infinity;
  for (const [pi, ui, lo, hi] of [[p[0], u[0], box[0], box[2]], [p[1], u[1], box[1], box[3]]]) {
    if (Math.abs(ui) < 1e-15) { if (pi < lo || pi > hi) return null; continue; }
    let a = (lo - pi) / ui, b = (hi - pi) / ui;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
  }
  if (!(t1 > t0) || !Number.isFinite(t0) || !Number.isFinite(t1)) return null;
  return [add(p, mul(u, t0)), add(p, mul(u, t1))];
}

/** A text kept readable: turned by a half turn when it would read upside down (degrees, counterclockwise). */
const readable = (deg) => { let a = ((deg % 360) + 540) % 360 - 180; if (a > 90.0001) a -= 180; else if (a < -90.0001) a += 180; return a; };

/**
 * An entity's drawing in its own frame (see the header): { prims, fills, texts, loops (a region's outlines, tessellated),
 * w?, dash? (a look of its own, a match line's) } or null when it cannot be drawn. k = frame units per paper inch,
 * ext = the frame's box the sheet covers (construction lines run to it).
 */
export function draftGeom(d, k = 1, ext = null) {
  if (!d || typeof d !== 'object') return null;
  const out = { prims: [], fills: [], texts: [], loops: null };
  switch (d.kind) {
    case 'line':
      if (!isPt(d.a) || !isPt(d.b)) return null;
      out.prims.push({ t: 'line', a: d.a, b: d.b });
      break;
    case 'pline': {
      const pts = ptsOk(d.pts);
      if (pts.length < 2) return null;
      out.prims.push({ t: 'poly', pts, bulges: Array.isArray(d.bulges) ? d.bulges.map((b) => num(b, 0)) : null, closed: !!d.closed });
      break;
    }
    case 'circle':
      if (!isPt(d.c) || !(d.r > 0)) return null;
      out.prims.push({ t: 'circle', c: d.c, r: d.r });
      break;
    case 'arc':
      if (!isPt(d.c) || !(d.r > 0) || !Number.isFinite(d.a0) || !(Math.abs(num(d.da, 0)) > 1e-9)) return null;
      out.prims.push({ t: 'arc', c: d.c, r: d.r, a0: d.a0, da: Math.max(-TAU, Math.min(TAU, d.da)) });
      break;
    case 'ellipse': {
      if (!isPt(d.c) || !isPt(d.ax) || !(len(d.ax) > 1e-12) || !(d.ratio > 0)) return null;
      const full = !(Number.isFinite(d.t0) && Number.isFinite(d.t1));
      const t0 = full ? 0 : d.t0;
      let t1 = full ? TAU : d.t1;
      while (t1 <= t0) t1 += TAU;
      const pts = ellipsePts({ c: d.c, ax: d.ax, ratio: Math.min(1, d.ratio) }, t0, t1);
      if (!pts || pts.length < 2) return null;
      if (full && pts.length > 2) pts.pop();
      out.prims.push({ t: 'poly', pts, closed: full });
      break;
    }
    case 'spline': {
      const fit = ptsOk(d.pts);
      if (fit.length < 2) return null;
      const pts = splinePts(fit, !!d.closed);
      if (!pts || pts.length < 2) return null;
      if (d.closed && pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-9) pts.pop();
      out.prims.push({ t: 'poly', pts, closed: !!d.closed });
      break;
    }
    case 'point': {
      if (!isPt(d.p)) return null;
      const r = 0.04 * k, p = d.p, look = d.look || 'cross';
      if (look === 'dot') out.fills.push([circleLoop(p, 0.016 * k, 16)]);
      if (look === 'cross' || look === 'circle') out.prims.push({ t: 'line', a: [p[0] - r, p[1]], b: [p[0] + r, p[1]] }, { t: 'line', a: [p[0], p[1] - r], b: [p[0], p[1] + r] });
      if (look === 'x') { const q = r * 0.7071; out.prims.push({ t: 'line', a: [p[0] - q, p[1] - q], b: [p[0] + q, p[1] + q] }, { t: 'line', a: [p[0] - q, p[1] + q], b: [p[0] + q, p[1] - q] }); }
      if (look === 'circle') out.prims.push({ t: 'circle', c: p, r: r * 0.75 });
      break;
    }
    case 'xline':
    case 'ray': {
      const u = isPt(d.dir) ? unit(d.dir) : null;
      if (!isPt(d.p) || !u) return null;
      const box = ext || [d.p[0] - 1e4, d.p[1] - 1e4, d.p[0] + 1e4, d.p[1] + 1e4];
      const s = lineInBox(d.p, u, box, d.kind === 'ray');
      if (!s) return out;
      out.prims.push({ t: 'line', a: s[0], b: s[1] });
      break;
    }
    case 'refplane': {
      if (!isPt(d.a) || !isPt(d.b) || len(sub(d.b, d.a)) < 1e-12) return null;
      out.prims.push({ t: 'line', a: d.a, b: d.b });
      if (d.name) {
        const u = unit(sub(d.b, d.a));
        const ang = readable((Math.atan2(u[1], u[0]) * 180) / Math.PI);
        out.texts.push({ p: add(d.b, mul(u, 0.08 * k)), text: String(d.name), size: 0.08 * k, ang, anchor: 'start' });
      }
      break;
    }
    case 'arrow': {
      if (!isPt(d.a) || !isPt(d.b)) return null;
      const u = unit(sub(d.b, d.a));
      if (!u) return null;
      const size = pos(d.size, 0.125) * k, kind = ['filled', 'open', 'dot', 'tick'].includes(d.head) ? d.head : 'filled';
      const both = d.ends === 'both';
      // the shaft stops at a filled head's back (its point stays sharp)
      const back = kind === 'filled' ? size * 0.9 : 0;
      const a = both ? add(d.a, mul(u, back)) : d.a, b = sub(d.b, mul(u, back));
      if (len(sub(b, a)) > 1e-12) out.prims.push({ t: 'line', a, b });
      const head = (tip, dir) => {
        const H = arrowHead(tip, dir, size, kind);
        if (!H) return;
        if (H.circle) out.fills.push([circleLoop(H.circle.c, H.circle.r, 16)]);
        else if (H.line) out.prims.push({ t: 'line', a: H.line[0], b: H.line[1] });
        else if (H.pts && kind === 'filled') out.fills.push([H.pts]);
        else if (H.pts) out.prims.push({ t: 'poly', pts: H.pts, closed: !!H.closed });
      };
      head(d.b, u);
      if (both) head(d.a, mul(u, -1));
      break;
    }
    case 'donut': {
      if (!isPt(d.c) || !(d.r1 > 0)) return null;
      const r0 = Math.max(0, Math.min(num(d.r0, 0), d.r1 * 0.999));
      out.fills.push(r0 > 0 ? [circleLoop(d.c, d.r1, 48), circleLoop(d.c, r0, 48)] : [circleLoop(d.c, d.r1, 48)]);
      break;
    }
    case 'dline': {
      const pts = ptsOk(d.pts);
      if (pts.length < 2 || !(d.w > 0)) return null;
      const S = dlineSides(pts, d.w, d.just || 'center');
      if (!S) return null;
      out.prims.push({ t: 'poly', pts: S.left, closed: false }, { t: 'poly', pts: S.right, closed: false });
      const caps = d.caps || 'both';
      if (caps === 'both' || caps === 'start') out.prims.push({ t: 'line', a: S.left[0], b: S.right[0] });
      if (caps === 'both' || caps === 'end') out.prims.push({ t: 'line', a: S.left[S.left.length - 1], b: S.right[S.right.length - 1] });
      break;
    }
    case 'breakline': {
      if (!isPt(d.a) || !isPt(d.b)) return null;
      const pts = breakLine(d.a, d.b, pos(d.size, 0.25) * k);
      if (!pts) return null;
      out.prims.push({ t: 'poly', pts, closed: false });
      break;
    }
    case 'matchline': {
      if (!isPt(d.a) || !isPt(d.b)) return null;
      const u = unit(sub(d.b, d.a));
      if (!u) return null;
      out.prims.push({ t: 'line', a: d.a, b: d.b });
      // the plan's own match-line look: a heavy long dash and two short ones
      out.w = 0.024;
      out.dash = [0.75, 0.1, 0.12, 0.1, 0.12, 0.1];
      const text = String(d.text ?? '').trim();
      if (text) {
        let ang = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
        const r = readable(ang);
        const flip = Math.abs(r - ang) > 1;
        ang = r;
        const n = perp(u);
        const mid = mul(add(d.a, d.b), 0.5);
        // above the line as it reads
        out.texts.push({ p: add(mid, mul(n, (flip ? -1 : 1) * 0.07 * k)), text, size: 0.1 * k, ang, anchor: 'middle', bold: true });
      }
      break;
    }
    case 'insulation': {
      const pts = ptsOk(d.pts);
      if (pts.length < 2 || !(d.w > 0)) return null;
      for (let i = 0; i + 1 < pts.length; i++) {
        const q = insulationPts(pts[i], pts[i + 1], d.w);
        if (q && q.length > 1) out.prims.push({ t: 'poly', pts: q, closed: false });
      }
      if (!out.prims.length) return null;
      break;
    }
    case 'region': {
      const loops = [];
      for (const L of Array.isArray(d.loops) ? d.loops : []) {
        const pts = ptsOk(L?.pts);
        if (pts.length < 3) continue;
        const poly = { pts, bulges: Array.isArray(L.bulges) ? L.bulges.map((b) => num(b, 0)) : pts.map(() => 0), closed: true };
        const t = polyPts(poly);
        if (!t || t.length < 3) continue;
        if (t.length > 3 && Math.hypot(t[0][0] - t[t.length - 1][0], t[0][1] - t[t.length - 1][1]) < 1e-9) t.pop();
        loops.push(t);
        if (d.edge && d.edge !== 'none') out.prims.push({ t: 'poly', pts, bulges: poly.bulges, closed: true });
      }
      if (!loops.length) return null;
      out.loops = loops;
      // a solid fill in its color (a masking region's white is the shape's mask, drawn by render.js / dxf.js)
      if (!d.mask && d.fill === 'solid') out.fills.push(loops);
      break;
    }
    case 'symbol': {
      const S = SYMBOLS[d.sym];
      if (!S || !isPt(d.at)) return null;
      // a real-size symbol on the bare paper (a legend) is drawn as at 1/4" = 1'-0": in real inches (its smallest parts
      // too: a fire damper's 1" box), then made 1/48 of that on the paper. Its size is real inches; a flex's length is
      // where it was clicked (frame units: paper inches here)
      const f = k === 1 && !d.view && !S.paper ? 1 / 48 : 1;
      const s = S.paper ? pos(d.size, S.size) * k : pos(d.size, S.size);
      const L = S.twoPoint ? (num(d.len, 0) > 0 ? d.len / f : s * 4) : 0;
      const g = S.draw({ s, k: k / f, len: L });
      const a = (num(d.ang, 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), fy = d.flip ? -1 : 1;
      const T = (p) => [d.at[0] + f * (p[0] * ca - p[1] * fy * sa), d.at[1] + f * (p[0] * sa + p[1] * fy * ca)];
      for (const p of g.prims || []) {
        if (p.t === 'line') out.prims.push({ t: 'line', a: T(p.a), b: T(p.b) });
        else if (p.t === 'poly') out.prims.push({ t: 'poly', pts: p.pts.map(T), closed: !!p.closed, bulges: p.bulges ? p.bulges.map((b) => b * fy) : null });
        else if (p.t === 'circle') out.prims.push({ t: 'circle', c: T(p.c), r: p.r * f });
        else if (p.t === 'arc') {
          const c = T(p.c);
          // turned by a; a flip mirrors it (its angles negate and it runs the other way)
          out.prims.push(fy > 0 ? { t: 'arc', c, r: p.r * f, a0: p.a0 + a, da: p.da } : { t: 'arc', c, r: p.r * f, a0: -p.a0 + a, da: -p.da });
        }
      }
      for (const F of g.fills || []) out.fills.push(F.map((loop) => loop.map(T)));
      for (const t of g.texts || []) out.texts.push({ ...t, p: T(t.p), size: t.size * f, ang: readable(num(d.ang, 0) + (t.ang || 0)) });
      break;
    }
    default:
      return null;
  }
  return out;
}

// ------------------------------------------------------------------------------------------ on the paper

/** An arc in the frame (y up, counterclockwise) as one on the paper (y down: its angles negate). */
const arcToPaper = (p, X) => ({ t: 'arc', c: X.P(p.c), r: p.r * X.s, a0: -p.a0, da: -p.da });

/** A frame primitive on the paper. Bulges keep their sign: they turn the same way as seen. */
function primToPaper(p, X) {
  if (p.t === 'line') return { t: 'line', a: X.P(p.a), b: X.P(p.b) };
  if (p.t === 'poly') return { t: 'poly', pts: p.pts.map(X.P), bulges: p.bulges || null, closed: !!p.closed };
  if (p.t === 'circle') return { t: 'circle', c: X.P(p.c), r: p.r * X.s };
  if (p.t === 'arc') return arcToPaper(p, X);
  return null;
}

/** The paper box of a primitive list (and fills, texts roughly). */
function boxOf(prims, fills, texts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const pt = (p) => { if (isPt(p)) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); } };
  for (const p of prims) {
    if (p.t === 'line') { pt(p.a); pt(p.b); } else if (p.t === 'poly') p.pts.forEach(pt);
    else if (p.t === 'circle' || p.t === 'arc') { pt([p.c[0] - p.r, p.c[1] - p.r]); pt([p.c[0] + p.r, p.c[1] + p.r]); }
  }
  for (const F of fills) for (const L of F) L.forEach(pt);
  for (const t of texts) { const w = 0.6 * t.size * String(t.text).length; pt([t.p[0] - w, t.p[1] - t.size]); pt([t.p[0] + w, t.p[1] + t.size]); }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

/**
 * An entity as drawn on the paper (see the header). X: its frame's xform; clip: { rect: [x0, y0, x1, y1] } or
 * { circle: { cx, cy, r } } (its view's crop, paper inches); sheet: { w, h } (construction lines run to its edges).
 */
export function draftShape(d, X, { clip = null, sheet = null } = {}) {
  if (!d || !X) return null;
  const k = 1 / (X.s || 1);
  let ext = null;
  if (sheet && sheet.w > 0 && sheet.h > 0) {
    const a = X.U([0, 0]), b = X.U([sheet.w, sheet.h]);
    ext = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  }
  let g;
  try { g = draftGeom(d, k, ext); } catch { g = null; }
  if (!g) return null;
  const st = LINE_STYLES[d.style] || LINE_STYLES[d.kind === 'region' ? (d.edge && d.edge !== 'none' ? d.edge : 'thin') : 'thin'];
  const edgeSt = d.kind === 'region' && d.edge && LINE_STYLES[d.edge] ? LINE_STYLES[d.edge] : st;
  const color = typeof d.color === 'string' && HEX.test(d.color) ? d.color : '#000000';
  const prims = g.prims.map((p) => primToPaper(p, X)).filter(Boolean);
  const fills = g.fills.map((F) => F.map((L) => L.map(X.P)));
  const texts = g.texts.map((t) => ({ ...t, p: X.P(t.p), size: t.size * X.s }));
  let hatch = null;
  if (d.kind === 'region' && !d.mask && g.loops && d.fill && d.fill !== 'solid' && HATCH_PATTERNS[d.fill]) {
    // paper-relative patterns (drafting patterns), from the region's first corner so they move with it; worked out y up
    const paper = g.loops.map((L) => L.map(X.P));
    const o = paper[0][0];
    const up = paper.map((L) => L.map((p) => [p[0], -p[1]]));
    const H = hatchSegments(up, { pattern: d.fill, scale: pos(d.pscale, 1), angle: num(d.pang, 0), origin: [o[0], -o[1]] });
    hatch = { segs: (H?.segs || []).map((s) => [s[0], -s[1], s[2], -s[3]]), dots: (H?.dots || []).map((p) => [p[0], -p[1]]), capped: !!H?.capped };
  }
  const loops = g.loops ? g.loops.map((L) => L.map(X.P)) : null;
  const shape = {
    id: d.id, kind: d.kind, view: d.view || null,
    layer: d.kind === 'refplane' ? 'DRAFT-REFPLANE' : (d.kind === 'region' ? edgeSt.layer : st.layer),
    linetype: (d.kind === 'region' ? edgeSt : st).linetype || null,
    color, w: g.w ?? (d.kind === 'region' ? edgeSt.w : st.w), dash: g.dash !== undefined ? g.dash : (d.kind === 'region' ? edgeSt.dash : st.dash),
    prims, fills, hatch, texts, loops,
    mask: !!(d.kind === 'region' && d.mask), noPrint: d.kind === 'refplane',
    clip: clip || null,
  };
  if (d.kind === 'refplane') { shape.color = '#1a9e2a'; shape.w = 0.006; shape.dash = [0.12, 0.05]; }
  if (d.kind === 'matchline') shape.layer = 'DRAFT-MATCHLINE';
  shape.bbox = boxOf(prims, fills.concat(loops ? [loops] : []), texts);
  return shape;
}

// ------------------------------------------------------------------------------------------ editing helpers

const PT_KEYS = ['a', 'b', 'c', 'p', 'at'];

/** Move an entity by v (frame units) in place. */
export function translateDraft(d, v) {
  if (!d || !isPt(v)) return d;
  for (const key of PT_KEYS) if (isPt(d[key])) d[key] = add(d[key], v);
  if (Array.isArray(d.pts)) d.pts = d.pts.map((p) => (isPt(p) ? add(p, v) : p));
  if (Array.isArray(d.loops)) for (const L of d.loops) if (Array.isArray(L?.pts)) L.pts = L.pts.map((p) => (isPt(p) ? add(p, v) : p));
  return d;
}

/** Path elements (y up, its frame) of a polyline-ish point list. */
const lineElems = (pts, closed) => {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) out.push({ t: 'line', a: pts[i], b: pts[i + 1] });
  if (closed && pts.length > 2) out.push({ t: 'line', a: pts[pts.length - 1], b: pts[0] });
  return out;
};

/** An entity's path elements in its frame (see the header). */
export function draftElems(d) {
  if (!d) return [];
  switch (d.kind) {
    case 'line': case 'arrow': case 'matchline': case 'refplane': case 'breakline':
      return isPt(d.a) && isPt(d.b) ? [{ t: 'line', a: d.a, b: d.b }] : [];
    case 'pline': {
      const pts = ptsOk(d.pts);
      return pts.length > 1 ? polyElems({ pts, bulges: Array.isArray(d.bulges) ? d.bulges : pts.map(() => 0), closed: !!d.closed }) || [] : [];
    }
    case 'circle': return isPt(d.c) && d.r > 0 ? [{ t: 'circle', c: d.c, r: d.r }] : [];
    case 'arc': return isPt(d.c) && d.r > 0 ? [{ t: 'arc', c: d.c, r: d.r, a0: d.a0, da: d.da }] : [];
    case 'xline': case 'ray': {
      const u = isPt(d.dir) ? unit(d.dir) : null;
      if (!isPt(d.p) || !u) return [];
      return [{ t: 'line', a: d.kind === 'ray' ? d.p : sub(d.p, mul(u, 1e4)), b: add(d.p, mul(u, 1e4)) }];
    }
    case 'ellipse': case 'spline': case 'dline': case 'insulation': case 'region': {
      const g = draftGeom(d, 1);
      if (!g) return [];
      if (d.kind === 'region') return g.loops ? g.loops.flatMap((L) => lineElems(L, true)) : [];
      return g.prims.flatMap((p) => (p.t === 'poly' ? lineElems(p.pts, p.closed) : p.t === 'line' ? [{ t: 'line', a: p.a, b: p.b }] : []));
    }
    default: return [];
  }
}

/** Snap points of an entity in its frame (see the header). */
export function draftSnaps(d) {
  const out = [];
  const P = (p, kind) => { if (isPt(p)) out.push({ p, kind }); };
  if (!d) return out;
  switch (d.kind) {
    case 'line': case 'arrow': case 'matchline': case 'refplane': case 'breakline':
      P(d.a, 'end'); P(d.b, 'end');
      if (isPt(d.a) && isPt(d.b)) P(mul(add(d.a, d.b), 0.5), 'mid');
      break;
    case 'pline': {
      const pts = ptsOk(d.pts);
      pts.forEach((p) => P(p, 'end'));
      const el = draftElems(d);
      for (const e of el) {
        if (e.t === 'line') P(mul(add(e.a, e.b), 0.5), 'mid');
        else if (e.t === 'arc') { const m = e.a0 + e.da / 2; P([e.c[0] + e.r * Math.cos(m), e.c[1] + e.r * Math.sin(m)], 'mid'); P(e.c, 'center'); }
      }
      break;
    }
    case 'circle': case 'donut': {
      const r = d.kind === 'circle' ? d.r : d.r1;
      P(d.c, 'center');
      if (isPt(d.c) && r > 0) for (let i = 0; i < 4; i++) P([d.c[0] + r * Math.cos((i * Math.PI) / 2), d.c[1] + r * Math.sin((i * Math.PI) / 2)], 'quad');
      break;
    }
    case 'arc': {
      if (!isPt(d.c)) break;
      P(d.c, 'center');
      for (const t of [d.a0, d.a0 + d.da]) P([d.c[0] + d.r * Math.cos(t), d.c[1] + d.r * Math.sin(t)], 'end');
      const m = d.a0 + d.da / 2;
      P([d.c[0] + d.r * Math.cos(m), d.c[1] + d.r * Math.sin(m)], 'mid');
      break;
    }
    case 'ellipse':
      P(d.c, 'center');
      if (isPt(d.c) && isPt(d.ax)) { const q = mul(perp(d.ax), d.ratio || 1); [d.ax, mul(d.ax, -1), q, mul(q, -1)].forEach((v) => P(add(d.c, v), 'quad')); }
      break;
    case 'spline': case 'dline': case 'insulation': ptsOk(d.pts).forEach((p) => P(p, 'end')); break;
    case 'point': P(d.p, 'node'); break;
    case 'xline': case 'ray': P(d.p, 'node'); break;
    case 'region': for (const L of Array.isArray(d.loops) ? d.loops : []) ptsOk(L?.pts).forEach((p) => P(p, 'end')); break;
    case 'symbol': P(d.at, 'node'); break;
    default: break;
  }
  return out;
}

/** An entity's closed outlines in its frame (tessellated), for a region made from a picked shape; [] for an open one. */
export function draftLoops(d) {
  if (!d) return [];
  if (d.kind === 'region') return (draftGeom(d, 1)?.loops) || [];
  if (d.kind === 'circle' && isPt(d.c) && d.r > 0) return [circleLoop(d.c, d.r, 72)];
  if (d.kind === 'donut' && isPt(d.c) && d.r1 > 0) return d.r0 > 0 ? [circleLoop(d.c, d.r1, 72), circleLoop(d.c, d.r0, 72)] : [circleLoop(d.c, d.r1, 72)];
  if ((d.kind === 'pline' || d.kind === 'spline') && d.closed) {
    const g = draftGeom(d, 1);
    const p = g?.prims?.[0];
    if (!p) return [];
    const pts = p.t === 'poly' && p.bulges ? polyPts({ pts: p.pts, bulges: p.bulges, closed: true }) : p.pts;
    if (!pts || pts.length < 3) return [];
    const q = pts.slice();
    if (q.length > 3 && Math.hypot(q[0][0] - q[q.length - 1][0], q[0][1] - q[q.length - 1][1]) < 1e-9) q.pop();
    return [q];
  }
  if (d.kind === 'ellipse' && !(Number.isFinite(d.t0) && Number.isFinite(d.t1))) {
    const g = draftGeom(d, 1);
    return g?.prims?.[0]?.pts?.length > 2 ? [g.prims[0].pts] : [];
  }
  return [];
}

/** Paper points along a primitive on the paper (arcs and bulges cut into short pieces). */
export function primPts(p, perQuarter = 6) {
  if (p.t === 'line') return [p.a, p.b];
  if (p.t === 'poly') {
    if (!p.bulges || p.bulges.every((b) => !b)) return p.closed ? [...p.pts, p.pts[0]] : p.pts;
    // bulges on the paper turn as seen: worked out with y up
    const up = { pts: p.pts.map((q) => [q[0], -q[1]]), bulges: p.bulges, closed: p.closed };
    const t = polyPts(up, perQuarter) || [];
    return t.map((q) => [q[0], -q[1]]);
  }
  if (p.t === 'circle' || p.t === 'arc') {
    const a0 = p.t === 'arc' ? p.a0 : 0, da = p.t === 'arc' ? p.da : TAU;
    const n = Math.max(2, Math.ceil((Math.abs(da) / (Math.PI / 2)) * perQuarter));
    const out = [];
    for (let i = 0; i <= n; i++) { const t = a0 + (da * i) / n; out.push([p.c[0] + p.r * Math.cos(t), p.c[1] + p.r * Math.sin(t)]); }
    return out;
  }
  return [];
}

/** A shape's strokes as paper segments (see the header). */
export function shapeSegs(shape) {
  const out = [];
  if (!shape) return out;
  for (const p of shape.prims || []) {
    const q = primPts(p);
    for (let i = 0; i + 1 < q.length; i++) out.push([q[i][0], q[i][1], q[i + 1][0], q[i + 1][1]]);
  }
  for (const L of shape.loops || []) for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; out.push([a[0], a[1], b[0], b[1]]); }
  return out;
}

/** A bulge segment's arc on the paper (y down), for render.js / dxf.js: { r, large, sweep } of the SVG arc. */
export function bulgeSvg(p, q, b) {
  const A = arcFromBulge([p[0], -p[1]], [q[0], -q[1]], b);
  if (!A) return null;
  // seen counterclockwise (b > 0) is SVG's negative direction on the y-down paper
  return { r: A.r, large: Math.abs(A.da) > Math.PI ? 1 : 0, sweep: b > 0 ? 0 : 1 };
}
