// A section through the takeoff on a shop drawing's duct plan (0.92.0, update 5 part 2 - the roadmap: "A section cut
// anywhere on the plan shows duct, ceiling and structure with heights"). DRAWING > CREATE > Section View on a duct plan
// draws a cut line on the plan (its letter at the ends, its arrows the way it looks) and the section on the sheet: each
// duct the line cuts as its section (an X for supply, one diagonal for the rest) with its size and its bottom (B=), what
// stands behind the cut as far as the section's depth as it is seen (mains along the cut, elbows, transitions, VAV
// boxes, air devices, flex, units), the ceiling and the structure across it with their heights, and the hangers. Pure
// (Node-tested): no DOM.
//
// The section is the plan's own drawing (ductplan.js planItems) of the model turned into the section's frame: x along
// the cut line (0 at its left end as the section is seen), y the height above the floor, z toward the viewer (0 at the
// cut, minus behind it). planItems draws only what lies in the slab [-depth, 0], and what stands behind something nearer
// is hidden the way a plan hides what passes under.
//
//   sectionFrame(cut) -> { o, tx, look, L, X(p), D(d), at2(xy), up, east, toPlan(x) } | null
//       cut = { a: [x, y], b: [x, y] (plan inches), toward: [x, y] (a plan point on the side it is looked from) }
//       X: a model point into the section's frame, D: a direction, at2: a plan point to [x, z]; look: the plan way it
//       looks (away from `toward`); toPlan: a point x along the section back on the plan's cut line
//   flipped(cut) -> the cut looking the other way (its `toward` across the line)
//   turnModel(model, F) -> { pieces, parts } the model's pieces and parts in the section's frame
//   sectionCuts(model, F) -> [{ mi, run, sys, size, top, bottom, x: [x0, x1], mid }] the duct the line cuts, left to right
//   sectionItems(job, model, cut, { standards, hangers, sc, labels }) -> { items, back, texts, box, cuts, heights, depth }
//       items: planItems' shape (with the hangers' own); back: the ceiling's and the structure's lines (flat polylines);
//       texts: [{ t, x, y, size, ang, kind: 'section' }] (section inches); box: [0, y0, L, y1] what the view shows;
//       heights: { ceiling (null with none), structure, exposed }
//   SECTION_DEPTH   inches a section looks past its cut when it says nothing (10'-0")
import { v3 } from '../takeoff/geometry.js';
import { heightRules } from '../takeoff/elevate.js';
import { planItems, boxInSlab } from './ductplan.js';
import { sizeWords, heightWords } from './shoppieces.js';
import { LABEL_STYLE } from './ductlabels.js';

/** Inches a section looks past its cut line when it says nothing: 10'-0". */
export const SECTION_DEPTH = 120;
/** Inches a section may look past its cut: 1 to 100 ft. */
export const SECTION_DEPTH_MIN = 12, SECTION_DEPTH_MAX = 1200;

const pt2 = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const isV3 = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));

/** The section's frame from its cut (see the header), or null when the line is under an inch long. */
export function sectionFrame(cut) {
  if (!cut || !pt2(cut.a) || !pt2(cut.b)) return null;
  const a = cut.a, b = cut.b;
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (!(L >= 1)) return null;
  const t = [dx / L, dy / L], left = [-t[1], t[0]];
  // the side it is looked from (where `toward` is: its right when it says none); it looks away from there, across the line
  const tw = pt2(cut.toward) ? cut.toward : [a[0] - left[0], a[1] - left[1]];
  const side = (tw[0] - a[0]) * left[0] + (tw[1] - a[1]) * left[1] > 0 ? 1 : -1;
  const look = [-side * left[0], -side * left[1]];
  // x runs so that the view looks to its left (a turn of the model, never a mirror): from a when it looks to a->b's left
  const fromA = side < 0;
  const tx = fromA ? t : [-t[0], -t[1]], o = fromA ? a : b;
  const X = (p) => { const u = p[0] - o[0], w = p[1] - o[1]; return [u * tx[0] + w * tx[1], p[2], -(u * look[0] + w * look[1])]; };
  const D = (d) => [d[0] * tx[0] + d[1] * tx[1], d[2], -(d[0] * look[0] + d[1] * look[1])];
  const at2 = (xy) => { const u = xy[0] - o[0], w = xy[1] - o[1]; return [u * tx[0] + w * tx[1], -(u * look[0] + w * look[1])]; };
  return { o, tx, look, L, X, D, at2, up: [0, 1, 0], east: D([1, 0, 0]), toPlan: (x) => [o[0] + tx[0] * x, o[1] + tx[1] * x] };
}

/** The cut looking the other way: its `toward` mirrored across the line. */
export function flipped(cut) {
  const F = sectionFrame(cut);
  if (!F) return cut;
  const a = cut.a, mid = [(a[0] + cut.b[0]) / 2, (a[1] + cut.b[1]) / 2];
  // the new side: where it looked (a point as far off the line as the line is long)
  return { ...cut, toward: [mid[0] + F.look[0] * F.L, mid[1] + F.look[1] * F.L] };
}

/** The model's point and direction fields (geometry.js buildModel's pieces and parts) a turn moves. */
export const TURN_POINTS = ['a', 'b', 'at', 'center', 'start', 'end', 'inletStart', 'casingStart', 'casingEnd', 'outlet', 'damperAt', 'face'];
export const TURN_DIRS = ['axis', 'wdir', 'wAxis', 'dirA', 'dirB', 'from', 'along', 'dir'];

function turnOne(o, F) {
  const r = { ...o };
  for (const k of TURN_POINTS) if (isV3(o[k])) r[k] = F.X(o[k]);
  for (const k of TURN_DIRS) if (isV3(o[k])) r[k] = F.D(o[k]);
  if (Array.isArray(o.path)) r.path = o.path.map((q) => (isV3(q) ? F.X(q) : q));
  if (Array.isArray(o.inlets)) r.inlets = o.inlets.map((i) => (isV3(i?.at) ? { ...i, at: F.X(i.at) } : i));
  if (Array.isArray(o.ports)) r.ports = o.ports.map((p) => ({ ...p, ...(isV3(p?.at) ? { at: F.X(p.at) } : {}), ...(isV3(p?.dir) ? { dir: F.D(p.dir) } : {}) }));
  if (o.shoe && isV3(o.shoe.flare)) r.shoe = { ...o.shoe, flare: F.D(o.shoe.flare) };
  if (o.mount && isV3(o.mount.dir)) r.mount = { ...o.mount, dir: F.D(o.mount.dir) };
  return r;
}

/** The model's pieces and parts turned into the section's frame (what the plan's drawing reads, see the header). */
export function turnModel(model, F) {
  const pieces = (model?.pieces || []).map((p) => {
    const q = { ...p };
    // a transition's sections stand square to its way in plan (ductplan.js): that way, from the world's level
    if (q.kind === 'transition' && !isV3(q.axis) && isV3(q.a) && isV3(q.b)) {
      const lvl = [q.b[0] - q.a[0], q.b[1] - q.a[1], 0];
      q.axis = Math.hypot(lvl[0], lvl[1]) > 1e-6 ? lvl : v3.sub(q.b, q.a);
    }
    return turnOne(q, F);
  });
  const parts = (model?.parts || []).map((pt) => {
    const q = { ...pt };
    let rotDir = null;
    if ((q.kind === 'diffuser' || q.kind === 'grille') && !q.mount && isV3(q.at)) {
      // a ceiling device's turn in plan as a way, and how far its neck rises over its face
      const r = Number.isFinite(q.rot) ? q.rot : 0;
      rotDir = [Math.cos(r), Math.sin(r), 0];
      if (Number.isFinite(q.neckTop)) q.neckRise = q.neckTop - q.at[2];
    }
    const t = turnOne(q, F);
    if (rotDir) t.rotDir = F.D(rotDir);
    return t;
  });
  return { pieces, parts };
}

/** A level duct's section at `q` running along u (world): its corners (round: its circle's four quarters). */
function sectionCorners(q, u, wdir, size) {
  const ww = wdir && Math.abs(v3.dot(wdir, u)) < 0.9 ? v3.norm(v3.sub(wdir, v3.mul(u, v3.dot(wdir, u)))) : v3.norm(v3.cross([0, 0, 1], u));
  const e1 = v3.len(ww) > 1e-6 ? ww : [1, 0, 0];
  const e2 = v3.norm(v3.cross(u, e1));
  const h1 = size.w / 2, h2 = (size.shape === 'round' ? size.w : (size.d || size.w)) / 2;
  if (size.shape === 'round') return [v3.add(q, v3.mul(e1, h1)), v3.sub(q, v3.mul(e1, h1)), v3.add(q, v3.mul(e2, h1)), v3.sub(q, v3.mul(e2, h1))];
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([s, k]) => v3.add(q, v3.add(v3.mul(e1, s * h1), v3.mul(e2, k * h2))));
}

/**
 * The duct the cut line crosses (see the header): each level straight crossing it between its ends, where it crosses -
 * its section's span along the section (x) and its top and bottom there (inches over the floor), left to right.
 */
export function sectionCuts(model, F) {
  const out = [];
  (model?.pieces || []).forEach((p, mi) => {
    if (p.kind !== 'straight' || !isV3(p.a) || !isV3(p.b) || !p.size) return;
    const u = v3.norm(v3.sub(p.b, p.a));
    if (Math.abs(u[2]) > 0.7) return; // a riser or a drop: it stands along the cut, never across it
    const A = F.X(p.a), B = F.X(p.b);
    if ((A[2] > 0) === (B[2] > 0) || Math.abs(B[2] - A[2]) < 1e-9) return;
    const t = A[2] / (A[2] - B[2]);
    const q = v3.lerp(p.a, p.b, t);
    const xm = A[0] + (B[0] - A[0]) * t;
    if (xm < -1e-6 || xm > F.L + 1e-6) return;
    // the cut face: the duct's long edges (its section's corners run along it) where they cross the cut
    const U = F.D(u);
    const face = sectionCorners(q, u, p.wdir, p.size).map((c) => {
      const C = F.X(c), k = Math.abs(U[2]) > 1e-9 ? -C[2] / U[2] : 0;
      return [C[0] + U[0] * k, C[1] + U[1] * k];
    });
    const xs = face.map((c) => c[0]), ys = face.map((c) => c[1]);
    out.push({ mi, run: p.run || null, sys: p.sys || '', size: p.size, top: Math.max(...ys), bottom: Math.min(...ys), x: [Math.min(...xs), Math.max(...xs)], mid: xm });
  });
  return out.sort((a, b) => a.mid - b.mid);
}

/**
 * The hangers in the section: each rod and strap a line standing up to the structure, a trapeze's member an outline
 * under its duct - each an item of its own (a rod behind its duct is hidden by it, the one in front is not).
 */
function hangerItems(parts, F, slab) {
  const out = [];
  const [lo, hi] = slab;
  for (const hp of parts || []) {
    if (hp.off || !isV3(hp.at) || !hp.size) continue;
    const item = (z0, z1) => ({ key: `hanger:${hp.id}`, kind: 'hanger', sys: hp.sys || '', lines: [], feet: [], z: [z0, z1], hides: false, vertical: false, hanger: hp.id });
    const stand = (xy, y0, y1) => {
      const [x, z] = F.at2(xy);
      if (z < lo - 1e-6 || z > hi + 1e-6 || !(y1 > y0)) return;
      const it = item(z, z);
      it.lines.push({ cls: 'symbol', pts: [x, y0, x, y1] });
      out.push(it);
    };
    for (const r of hp.rods || []) if (pt2(r.xy)) stand(r.xy, r.bottom, r.top);
    if (hp.type === 'strap' && isV3(hp.wdir) && Number.isFinite(hp.structure)) {
      for (const sg of [-1, 1]) stand([hp.at[0] + hp.wdir[0] * sg * (hp.size.w / 2), hp.at[1] + hp.wdir[1] * sg * (hp.size.w / 2)], hp.bottom, hp.structure);
    }
    if (hp.type === 'trapeze' && isV3(hp.wdir) && isV3(hp.axis)) {
      const mh = hp.member?.h || 1.625, len = hp.member?.len ?? hp.size.w + 4;
      const c = F.X([hp.at[0], hp.at[1], hp.bottom - mh / 2]);
      const b = boxInSlab(c, [F.D(hp.wdir), F.D(hp.axis), F.up], [len / 2, 1.625 / 2, mh / 2], slab);
      if (b) {
        const it = item(b.z[0], b.z[1]);
        it.lines.push({ cls: 'symbol', pts: [...b.hull, b.hull[0]].flat() });
        out.push(it);
      }
    }
  }
  return out;
}

/** A box [x0, y0, x1, y1] of the items' outlines (feet). */
const feetBoxes = (items) => {
  const out = [];
  for (const it of items) {
    for (const f of it.feet || []) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of f) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      if (x0 <= x1) out.push([x0, y0, x1, y1]);
    }
  }
  return out;
};
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** The section: its items, background, words and box (see the header), or null when its cut line is too short. */
export function sectionItems(job, model, cut, { standards = {}, hangers = null, sc = 1 / 48, labels = true } = {}) {
  const F = sectionFrame(cut);
  if (!F) return null;
  const depth = Number.isFinite(cut.depth) && cut.depth > 0 ? Math.min(SECTION_DEPTH_MAX, Math.max(SECTION_DEPTH_MIN, cut.depth)) : SECTION_DEPTH;
  const slab = [-depth, 0];
  const items = planItems(turnModel(model, F), { slab, up: F.up, east: F.east });
  if (hangers?.length) items.push(...hangerItems(hangers, F, slab));
  const R = heightRules(job || {}, standards);
  const exposed = !!job?.heights?.exposed;
  const ceiling = exposed ? null : R.ceiling, structure = R.structure;
  // how high and low what is drawn reaches along the cut, the ceiling and the structure with it
  let y0 = Infinity, y1 = -Infinity;
  for (const it of items) {
    for (const ln of it.lines) {
      for (let k = 0; k + 1 < ln.pts.length; k += 2) {
        const x = ln.pts[k], y = ln.pts[k + 1];
        if (x < -1e-6 || x > F.L + 1e-6) continue;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  const k = 1 / (sc > 0 ? sc : 1 / 48);
  const lo = Math.min(Number.isFinite(y0) ? y0 : Infinity, ceiling ?? Infinity, structure) - 12;
  const hi = Math.max(Number.isFinite(y1) ? y1 : -Infinity, structure) + Math.max(12, 0.2 * k);
  const box = [0, lo, F.L, hi];
  // the ceiling a line across; the structure a line with short slashes over it (its deck)
  const back = [];
  if (ceiling != null) back.push([0, ceiling, F.L, ceiling]);
  back.push([0, structure, F.L, structure]);
  const step = 0.125 * k, tick = 0.05 * k;
  for (let x = step / 2; x + tick <= F.L; x += step) back.push([x, structure, x + tick, structure + tick]);
  const cuts = sectionCuts(model, F);
  const texts = [];
  if (labels) {
    const size = LABEL_STYLE.text * k, lh = 1.3 * size, gap = 0.06 * k;
    const taken = feetBoxes(items);
    const width = (lines) => Math.max(...lines.map((t) => String(t).length)) * 0.6 * size;
    const place = (lines, x, yTop) => {
      lines.forEach((t, i) => texts.push({ t, x, y: yTop - (i + 0.85) * lh, size, ang: 0, kind: 'section' }));
      const b = [x, yTop - lines.length * lh, x + width(lines), yTop];
      taken.push(b);
      return b;
    };
    // the ceiling's and the structure's heights at the left end (the right when something stands there)
    const level = (word, y, above) => {
      const lines = [`${word} ${heightWords(y)}`];
      const yTop = above ? y + 0.07 * k + lh : y - 0.03 * k;
      for (const x of [0.05 * k, F.L - 0.05 * k - width(lines)]) {
        const b = [x, yTop - lh, x + width(lines), yTop];
        if (!taken.some((o) => overlaps(o, b))) { place(lines, x, yTop); return; }
      }
      place(lines, 0.05 * k, yTop);
    };
    if (ceiling != null) level('CEILING', ceiling, false);
    level('STRUCTURE', structure, true);
    // each duct the line cuts: its size and its bottom beside it (right, left, over, under: the first that is clear)
    for (const c of cuts) {
      const lines = [sizeWords(c.size), `B=${heightWords(c.bottom)}`];
      const w = width(lines), h = lines.length * lh, ym = (c.top + c.bottom) / 2, xm = (c.x[0] + c.x[1]) / 2;
      const spots = [[c.x[1] + gap, ym + h / 2], [c.x[0] - gap - w, ym + h / 2], [xm - w / 2, c.top + gap + h], [xm - w / 2, c.bottom - gap]];
      // (within the section's width: a word past its ends would sit off the view)
      const inBox = (x) => x >= 0 && x + w <= F.L;
      const free = spots.find(([x, yTop]) => inBox(x) && !taken.some((o) => overlaps(o, [x, yTop - h, x + w, yTop])))
        || spots.find(([x]) => inBox(x));
      const [x, yTop] = free || spots[0];
      place(lines, x, yTop);
    }
  }
  return { items, back, texts, box, cuts, heights: { ceiling, structure, exposed }, depth, frame: F };
}
