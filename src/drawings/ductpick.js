// The duct of a shop drawing's plan picked on the sheet (0.69.0, update A: fixing issues in the 2D drawing space like working on plan views):
// what is under the pointer on a Duct Plan view, what a box takes, and what lights up for what is picked - each a piece
// of the takeoff (TAKEOFF's own reference, edit.js refOf), so the sheet picks what TAKEOFF picks and changes it the same
// way. Pure (Node-tested): no DOM.
//
//   pickTargets(items, model) -> [{ item, key, ref, mid, bb, top, joint }]   one per plan item (ductplan.js planItems,
//       which keeps each item's model piece `mi` or part `mp`); ref: what TAKEOFF picks for it; mid: its model piece's id
//       (cuts.js modelPieceIds: the shop pieces it is made of); joint: a joint's line (lit with its straight, never
//       picked on its own: it is the straight's)
//   targetAt(targets, p, { tol, skip }) -> the target under plan point p (plan inches): inside an outline first - the one
//       standing highest, then the smallest - else the nearest line within tol; skip(key): what is looked through
//   targetsInBox(targets, box, { crossing, clip }) -> what a box [x0, y0, x1, y1] takes: whole inside it (a box dragged
//       left to right), or anything it touches (right to left, crossing); only what is inside `clip` (the view's crop)
//   litBy(targets, picks) -> Set(target) what lights up for picks [{ key, ref }] (a whole line, a box, an air device
//       with its runout and flex; a fitting alone)
//   shopPieceAt(pieces, mid, p) -> the shop piece (shoppieces.js) of a model piece under p: a straight's cut nearest it
//   pieceWords(sp, { numbers }) -> { no, size, len, top, bottom } a shop piece's words as its labels write them
import { refOf, sameRef } from '../takeoff/edit.js';
import { modelPieceIds } from '../takeoff/cuts.js';
import { sizeWords, inchWords, heightWords } from './shoppieces.js';
import { TOL_TOP } from './ductplan.js';

const INF = Infinity;

function bbOfItem(it) {
  let x0 = INF, y0 = INF, x1 = -INF, y1 = -INF;
  const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  for (const ln of it.lines) for (let k = 0; k + 1 < ln.pts.length; k += 2) add(ln.pts[k], ln.pts[k + 1]);
  for (const f of it.feet) for (const p of f) add(p[0], p[1]);
  return x0 <= x1 ? [x0, y0, x1, y1] : null;
}

/** Is p inside polygon poly ([[x, y], ...])? */
export function insidePoly(poly, p) {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    if ((b[1] > p[1]) !== (a[1] > p[1]) && p[0] < ((a[0] - b[0]) * (p[1] - b[1])) / (a[1] - b[1]) + b[0]) r = !r;
  }
  return r;
}

function polyArea(poly) {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return Math.abs(s) / 2;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = L2 > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
  return Math.hypot(ax + dx * t - px, ay + dy * t - py);
}

/** The nearest of an item's lines to p. */
function lineDist(it, p) {
  let d = INF;
  for (const ln of it.lines) {
    const q = ln.pts;
    for (let k = 0; k + 3 < q.length; k += 2) d = Math.min(d, segDist(p[0], p[1], q[k], q[k + 1], q[k + 2], q[k + 3]));
  }
  return d;
}

/** What can be picked of a plan (see the header). */
export function pickTargets(items, model) {
  const ids = modelPieceIds(model);
  const out = [];
  for (const it of items || []) {
    let ref = null, mid = null;
    if (Number.isInteger(it.mi)) {
      const p = model?.pieces?.[it.mi];
      if (!p) continue;
      ref = refOf(p, it.key);
      mid = ids[it.mi];
    } else if (Number.isInteger(it.mp)) {
      ref = refOf(null, it.key, { base: it.kind === 'flex' ? 'flex' : 'device' });
    } else continue;
    const bb = bbOfItem(it);
    if (!bb) continue;
    const src = Number.isInteger(it.mi) ? model.pieces[it.mi] : null;
    out.push({ item: it, key: it.key, ref, mid, bb, top: it.z[1], joint: it.kind === 'joint', rising: src?.rising ?? null });
  }
  return out;
}

/**
 * (0.91.0) The hangers a duct plan shows as targets (ductplan.js hangerPlanItems): each picked on its trapeze, band or
 * straps and its rods - over the duct under it (it is clicked on, so it is what is meant).
 */
export function hangerTargets(items, { top = 1e6, pad = 1 } = {}) {
  const out = [];
  for (const it of items || []) {
    const bb = bbOfItem(it);
    if (!bb) continue;
    const feet = [[[bb[0] - pad, bb[1] - pad], [bb[2] + pad, bb[1] - pad], [bb[2] + pad, bb[3] + pad], [bb[0] - pad, bb[3] + pad]]];
    // (the box round a trapeze across a duct at a slant covers some of the duct: only its line and its rods pick it)
    const slim = it.lines.length && Math.min(bb[2] - bb[0], bb[3] - bb[1]) > 4 * pad;
    out.push({ item: slim ? { ...it, feet: [] } : { ...it, feet }, key: it.key, ref: { hanger: it.hanger }, mid: null, bb: [bb[0] - pad, bb[1] - pad, bb[2] + pad, bb[3] + pad], top, joint: false, hanger: true });
  }
  return out;
}

/** The target under plan point p (see the header). */
export function targetAt(targets, p, { tol = 1, skip = null } = {}) {
  let best = null;
  for (const t of targets || []) {
    if (t.joint) continue;
    // (0.70.0) what a tool looks through (TAKEOFF's hitAt skip: the duct being drawn, a line of another system)
    if (skip && skip(t.key)) continue;
    const b = t.bb;
    if (p[0] < b[0] - tol || p[0] > b[2] + tol || p[1] < b[1] - tol || p[1] > b[3] + tol) continue;
    let foot = null;
    for (const f of t.item.feet) if (f.length >= 3 && insidePoly(f, p)) { foot = f; break; }
    let c;
    if (foot) c = { t, inside: true, top: t.top, area: polyArea(foot) };
    else {
      const d = lineDist(t.item, p);
      if (!(d <= tol)) continue;
      c = { t, inside: false, d };
    }
    if (!best) { best = c; continue; }
    // (0.91.0) a hanger's line within reach wins over the duct it hangs (it is drawn over it)
    if (t.hanger && !c.inside && best.inside) { best = c; continue; }
    if (best.t.hanger && !best.inside && c.inside) continue;
    if (c.inside !== best.inside) { if (c.inside) best = c; continue; }
    if (c.inside) {
      // the one standing over the other (a duct passing over), else the smaller (a fitting on its duct, a box's inlet)
      if (c.top > best.top + TOL_TOP || (Math.abs(c.top - best.top) <= TOL_TOP && c.area < best.area)) best = c;
    } else if (c.d < best.d) best = c;
  }
  return best?.t || null;
}

function segHitsBox(ax, ay, bx, by, box) {
  // Liang-Barsky
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  const clip = (p, q) => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  return clip(-dx, ax - box[0]) && clip(dx, box[2] - ax) && clip(-dy, ay - box[1]) && clip(dy, box[3] - ay);
}

const overlapsBox = (b, box) => b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1];

/** What a box takes (see the header). */
export function targetsInBox(targets, box, { crossing = false, clip = null } = {}) {
  const B = [Math.min(box[0], box[2]), Math.min(box[1], box[3]), Math.max(box[0], box[2]), Math.max(box[1], box[3])];
  const out = [];
  for (const t of targets || []) {
    if (t.joint) continue;
    const b = t.bb;
    if (clip && !overlapsBox(b, clip)) continue;
    // what the view's crop shows of it is what counts
    const seen = clip ? [Math.max(b[0], clip[0]), Math.max(b[1], clip[1]), Math.min(b[2], clip[2]), Math.min(b[3], clip[3])] : b;
    if (seen[0] >= B[0] && seen[2] <= B[2] && seen[1] >= B[1] && seen[3] <= B[3]) { out.push(t); continue; }
    if (!crossing || !overlapsBox(b, B)) continue;
    let hit = false;
    for (const ln of t.item.lines) {
      const q = ln.pts;
      for (let k = 0; k + 3 < q.length && !hit; k += 2) hit = segHitsBox(q[k], q[k + 1], q[k + 2], q[k + 3], B);
      if (hit) break;
    }
    // a box drawn inside a duct, touching none of its lines
    if (!hit) hit = t.item.feet.some((f) => f.length >= 3 && insidePoly(f, [(B[0] + B[2]) / 2, (B[1] + B[3]) / 2]));
    if (hit) out.push(t);
  }
  return out;
}

/** What lights up for these picks (see the header). */
export function litBy(targets, picks) {
  const out = new Set();
  if (!picks?.length) return out;
  const byKey = new Map();
  for (const t of targets || []) { let l = byKey.get(t.key); if (!l) byKey.set(t.key, (l = [])); l.push(t); }
  for (const pk of picks) {
    const r = pk.ref || {};
    const list = byKey.get(pk.key) || [];
    const whole = r.kind === 'line' || r.vav || r.equipment || (r.terminal && r.part === 'device');
    for (const t of list) {
      if (whole) out.add(t);
      else if (r.terminal && r.part === 'flex') { if (t.item.kind === 'flex') out.add(t); }
      else if (r.terminal && r.part === 'runout') { if (Number.isInteger(t.item.mi)) out.add(t); }
      else if (sameRef(t.ref, r)) out.add(t);
      // a rising branch lights with its riser
      else if (r.kind === 'accessory' && t.rising != null && t.rising === r.acc) out.add(t);
      // a straight's joints light with it
      else if (t.joint && r.kind === 'straight' && t.ref.seg === r.seg && t.ref.run === r.run) out.add(t);
    }
  }
  return out;
}

/** The shop piece of model piece `mid` under p: a straight's cut nearest it, else its one piece. */
export function shopPieceAt(pieces, mid, p) {
  let best = null, bd = INF;
  for (const sp of pieces || []) {
    if (sp.mid !== mid) continue;
    const d = sp.a && sp.b ? segDist(p[0], p[1], sp.a[0], sp.a[1], sp.b[0], sp.b[1]) : sp.at ? Math.hypot(sp.at[0] - p[0], sp.at[1] - p[1]) : INF;
    if (!best || d < bd) { best = sp; bd = d; }
  }
  return best;
}

/** A shop piece's words, as its labels write them: its number on this sheet, size, length, top and bottom. */
export function pieceWords(sp, { numbers = {} } = {}) {
  if (!sp) return null;
  const size = sp.sizeB && sizeWords(sp.sizeB) !== sizeWords(sp.size) ? `${sizeWords(sp.size)} to ${sizeWords(sp.sizeB)}` : sizeWords(sp.size);
  return {
    no: numbers[sp.id] ?? null,
    size,
    len: Number.isFinite(sp.len) && sp.len > 0 ? inchWords(sp.len) : '',
    top: Number.isFinite(sp.top) ? `T=${heightWords(sp.top)}` : '',
    bottom: Number.isFinite(sp.bottom) ? `B=${heightWords(sp.bottom)}` : '',
  };
}
