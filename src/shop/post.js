// SHOP workspace: a cutting program made from the design, so the Toolpath Check can play a piece of the job — flat
// parts nested on a sheet and written the way the shop's plasma reads them (the compact dialect: G90 G70 and a feed,
// three decimals and no spaces in a move, holes first counter-clockwise, outlines clockwise, M03 pierce on a vertex
// and M05 off, full circles as G03 with I / J and no end point, a separation cut last, then park). A demonstration:
// the shop's real programs come from AlmostCAM or your CNC software. Pure: no DOM, no three.js.
//
//   part   = { name, outer: loop, holes: [loop] }, loop = [[x, y], ...] (a polygon) or { circle: [cx, cy, r] }
//   nestParts(parts, sheet, { gap }) -> { placed: [{ name, outer, holes }] (moved onto the sheet), left: [names] }
//   writeProgram(placed, { feed, name, sheet })  -> program text (holes drawn twice cut once, points along a straight
//                                                 edge left out: cleanParts)
//   SAMPLE_PARTS                                  -> a few generic duct pieces (the check works with no design)
import SIZES from './machines.json' with { type: 'json' };

const POST = SIZES.post;
const f3 = (v) => (Math.round(v * 1000) / 1000).toFixed(3);

const isCircle = (lp) => !!lp && !Array.isArray(lp) && Array.isArray(lp.circle);
function loopBox(lp) {
  if (isCircle(lp)) { const [cx, cy, r] = lp.circle; return { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r }; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of lp) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}
const mapLoop = (lp, fn) => (isCircle(lp) ? { circle: [...fn(lp.circle[0], lp.circle[1]), lp.circle[2]] } : lp.map(([x, y]) => fn(x, y)));
/** Signed area (counter-clockwise > 0). */
function area(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
/** The loop without a repeated last point and without points closer than 0.0005" to the one before. */
function clean(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 5e-4) out.push([p[0], p[1]]);
  }
  while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 5e-4) out.pop();
  return out;
}

/**
 * Nest parts on a sheet in shelves: tallest first, left to right along X, rows up Y; a part that fits better turned
 * a quarter turn is turned. sheet: { w (along X), h (along Y) }. -> { placed, left, used: { w, h } }
 */
export function nestParts(parts, sheet, { gap = POST.gap } = {}) {
  const items = parts.map((p) => {
    const b = [p.outer, ...(p.holes || [])].map(loopBox).reduce((a, q) => ({ x0: Math.min(a.x0, q.x0), y0: Math.min(a.y0, q.y0), x1: Math.max(a.x1, q.x1), y1: Math.max(a.y1, q.y1) }));
    let w = b.x1 - b.x0, ht = b.y1 - b.y0, turn = false;
    // long parts run along the sheet's length; a part taller than the sheet turns
    if ((ht > w && ht <= sheet.w - 2 * gap) || ht > sheet.h - 2 * gap) { turn = true; [w, ht] = [ht, w]; }
    return { p, b, w, h: ht, turn };
  }).sort((a, c) => c.h - a.h);
  const placed = [], left = [];
  let x = gap, y = gap, rowH = 0, usedW = 0;
  for (const it of items) {
    // a part bigger than the sheet is left off before anything moves (the row it would have ended stays open)
    if (it.w > sheet.w - 2 * gap + 1e-9 || it.h > sheet.h - 2 * gap + 1e-9) { left.push(it.p.name); continue; }
    // the next row only when it does not fit in this one, and only if it fits there
    let nx = x, ny = y, nh = rowH;
    if (nx + it.w > sheet.w - gap + 1e-9) { nx = gap; ny = y + rowH + gap; nh = 0; }
    if (ny + it.h > sheet.h - gap + 1e-9) { left.push(it.p.name); continue; }
    x = nx; y = ny; rowH = nh;
    const { b, turn } = it;
    // move the part's box to (x, y) on the sheet (turned: x' = -y, y' = x, then moved)
    const to = turn ? (px, py) => [x + (b.y1 - py), y + (px - b.x0)] : (px, py) => [x + (px - b.x0), y + (py - b.y0)];
    placed.push({ name: it.p.name, outer: mapLoop(it.p.outer, to), holes: (it.p.holes || []).map((hl) => mapLoop(hl, to)) });
    x += it.w + gap;
    usedW = Math.max(usedW, x);
    rowH = Math.max(rowH, it.h);
  }
  return { placed, left, used: { w: usedW, h: y + rowH + gap } };
}

/**
 * Points along a straight edge go (one move, not two): every point left out lies within 0.0005" of the ORIGINAL chord
 * that replaces it, between its ends (each chord is tested against all the drawn points it spans, never against points
 * already left out, so the error does not add up along a fine curve). The program's three decimals round each kept
 * point on top of that, as they always have. Starts at a corner (anywhere on a loop with none).
 */
export function straightenLoop(pts) { return straightened(pts); }
function straightened(pts) {
  const n = pts.length;
  if (n <= 3) return pts.slice();
  const T = 5e-4;
  const off = (a, b, p) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L <= T) return Infinity;
    const along = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (L * L);
    if (!(along > 0 && along < 1)) return Infinity;
    return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L;
  };
  // a corner to start from: a point that is not on the chord of its neighbours
  const at = (k) => pts[((k % n) + n) % n];
  let s = -1;
  for (let k = 0; k < n && s < 0; k++) if (off(at(k - 1), at(k + 1), at(k)) > T) s = k;
  if (s < 0) s = 0; // a smooth loop (a fine circle): any point will do
  const ring = Array.from({ length: n + 1 }, (_, k) => at(s + k)); // back to the start corner
  const out = [ring[0]];
  let a = 0;
  for (let j = 2; j <= n; j++) {
    // can the chord from the anchor reach ring[j], every point between within T of it?
    let ok = true;
    for (let k = a + 1; k < j && ok; k++) if (!(off(ring[a], ring[j], ring[k]) <= T)) ok = false;
    if (!ok) { out.push(ring[j - 1]); a = j - 1; }
  }
  return out;
}

/** Two loops that cut the same path (either way round, from any vertex), within 0.0005". */
function sameLoop(a, b) {
  const t = 5e-4;
  if (isCircle(a) || isCircle(b)) return isCircle(a) && isCircle(b) && a.circle.every((v, i) => Math.abs(v - b.circle[i]) <= t);
  const p = straightened(clean(a)), q = straightened(clean(b));
  if (p.length !== q.length || p.length < 3) return false;
  const n = p.length;
  const at = (i) => q[((i % n) + n) % n];
  for (let k = 0; k < n; k++) {
    if (Math.hypot(p[0][0] - q[k][0], p[0][1] - q[k][1]) > t) continue;
    for (const dir of [1, -1]) if (p.every((v, i) => Math.hypot(v[0] - at(k + dir * i)[0], v[1] - at(k + dir * i)[1]) <= t)) return true;
  }
  return false;
}

/**
 * The post's overkill (src/io/overkill.js for loops): a hole that repeats another hole or the outline is cut once, and a
 * point along a straight edge goes (repeated points already do, in clean). -> { parts, removed: duplicate holes }.
 */
export function cleanParts(placed) {
  let removed = 0;
  const parts = (placed || []).map((p) => {
    const holes = [];
    for (const hl of p.holes || []) {
      if (sameLoop(hl, p.outer) || holes.some((x) => sameLoop(x, hl))) { removed++; continue; }
      holes.push(hl);
    }
    return { ...p, holes };
  });
  return { parts, removed };
}

/** The lines that cut one loop: rapid to its pierce vertex, M03, around (cw or ccw), M05. */
function cutLoop(lp, cw) {
  if (isCircle(lp)) {
    const [cx, cy, r] = lp.circle;
    return [`G00X${f3(cx + r)}Y${f3(cy)}`, 'M03', `${cw ? 'G02' : 'G03'}I${f3(-r)}J${f3(0)}`, 'M05'];
  }
  let pts = straightened(clean(lp));
  if (pts.length < 3) return [];
  if ((area(pts) < 0) !== cw) pts = pts.reverse();
  // pierce on the lowest-left corner (a vertex of the contour, the usual way)
  let k = 0;
  pts.forEach((p, i) => { if (p[1] < pts[k][1] - 1e-6 || (Math.abs(p[1] - pts[k][1]) <= 1e-6 && p[0] < pts[k][0])) k = i; });
  pts = [...pts.slice(k), ...pts.slice(0, k)];
  const out = [`G00X${f3(pts[0][0])}Y${f3(pts[0][1])}`, 'M03'];
  for (const p of [...pts.slice(1), pts[0]]) out.push(`G01X${f3(p[0])}Y${f3(p[1])}`);
  out.push('M05');
  return out;
}

/**
 * The program for nested parts: each part's holes first (counter-clockwise), then its outline (clockwise), the parts
 * from right to left; a separation cut the sheet's height just right of the parts; park at the sheet's far end.
 */
export function writeProgram(placed, { feed = POST.cutFeed, name = 'AlmostCAD', sheet = null, separation = true } = {}) {
  const lines = [`(${String(name).replace(/[()]/g, '')} - written by AlmostCAD for the Toolpath Check)`, 'G90', 'G70', `F${Math.round(feed)}`];
  const tidy = cleanParts(placed);
  if (tidy.removed) lines.splice(1, 0, `(clean-up: ${tidy.removed} hole${tidy.removed === 1 ? '' : 's'} drawn twice cut once)`);
  let right = 0;
  // right to left: every rapid to the next part runs over sheet that is not cut yet (no tip-up over a cut part)
  const order = [...tidy.parts].sort((a, b) => {
    const pa = loopBox(a.outer), pb = loopBox(b.outer);
    return pb.x0 - pa.x0 || pb.y0 - pa.y0;
  });
  for (const p of order) {
    for (const hl of p.holes || []) lines.push(...cutLoop(hl, false));
    lines.push(...cutLoop(p.outer, true));
    right = Math.max(right, loopBox(p.outer).x1);
  }
  if (separation && sheet && placed.length && right + POST.gap < sheet.w - 1) {
    const x = right + POST.gap;
    lines.push(`G00X${f3(x)}Y${f3(0)}`, 'M03', `G01X${f3(x)}Y${f3(sheet.h)}`, 'M05');
  }
  lines.push(`G00X${f3(sheet ? sheet.w : right)}Y${f3(0)}`, 'M30');
  return `${lines.join('\n')}\n`;
}

/** A rectangle with notched corners (a duct wrap's blank), counter-clockwise. */
function notched(w, ht, n) {
  return [[n, 0], [w - n, 0], [w - n, n], [w, n], [w, ht - n], [w - n, ht - n], [w - n, ht], [n, ht], [n, ht - n], [0, ht - n], [0, n], [n, n]];
}
/**
 * Generic duct pieces for a sheet: two wrap blanks with corner notches, a cheek with a round take-off hole, a
 * round cap, two cleats. Display shapes for the check (not the shop's numbers).
 */
export const SAMPLE_PARTS = [
  { name: 'Wrap 1', outer: notched(40, 18, 1), holes: [] },
  { name: 'Wrap 2', outer: notched(40, 18, 1), holes: [] },
  { name: 'Cheek', outer: [[0, 0], [24, 0], [24, 16], [0, 16]], holes: [{ circle: [12, 8, 4] }] },
  { name: 'Cap', outer: { circle: [7, 7, 7] }, holes: [] },
  { name: 'Cleat 1', outer: [[0, 0], [30, 0], [30, 2], [0, 2]], holes: [] },
  { name: 'Cleat 2', outer: [[0, 0], [30, 0], [30, 2], [0, 2]], holes: [] },
];

// --- 0.116.0 c116n --- CUT workspace: a nested sheet's program for the shop's plasma (src/cut/). The same dialect
// as above with the outlines' true arcs: G90 G70 and ONE modal feed; X and Y on every move at three decimals, no
// spaces; M03 pierce on a vertex of the contour (or at a lead-in's start when one is asked for: off on the plasma,
// whose control needs none), M05 off; arcs as G02 / G03 with X Y and I J from the arc's start to its centre; a full
// circle as one block with I J and no end point; holes counter-clockwise and outlines clockwise; no kerf
// compensation (the outlines as drawn: the control offsets the torch); inside-out (a part in another part's hole is
// cut before that hole, every part's holes before its outline); a separation cut last on coil; park; M30.
//
//   writeNestProgram(parts, { feed, park, sheetH, sheetW (leads kept on the sheet), separationX, leadIn, leadOut }) -> program text
//     parts = [{ name, outer, holes }] placed on the sheet: loops as src/cut/geom.js keeps them ({pts, b} | {circle})
const fx = (v) => f3(Math.abs(v) < 5e-4 ? 0 : v);
function nbulge(L, i) { return Number.isFinite(L.b?.[i]) ? L.b[i] : 0; }
function nLoop(lp) {
  if (isCircle(lp)) return { circle: [...lp.circle] };
  const pts = Array.isArray(lp) ? lp : lp.pts;
  return { pts: pts.map((p) => [p[0], p[1]]), b: pts.map((_, i) => (Array.isArray(lp) ? 0 : nbulge(lp, i))) };
}
/** Signed area of a bulged loop (arcs exact). */
function bArea(L) {
  let a = area(L.pts);
  for (let i = 0, n = L.pts.length; i < n; i++) {
    const b = L.b[i];
    if (!b) continue;
    const p = L.pts[i], q = L.pts[(i + 1) % n], s = 4 * Math.atan(b), c = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const r = c / (2 * Math.abs(Math.sin(s / 2)));
    a += (r * r / 2) * (s - Math.sin(s));
  }
  return a;
}
function bReverse(L) {
  const n = L.pts.length, pts = [], b = [];
  for (let i = 0; i < n; i++) { pts.push(L.pts[(n - i) % n]); b.push(-L.b[(n - i - 1 + n) % n] || 0); }
  return { pts, b };
}
/** The centre of the arc p -> q with bulge b. */
function bCentre(p, q, b) {
  const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy), s = 4 * Math.atan(b);
  const r = L / (2 * Math.abs(Math.sin(s / 2)));
  const h = Math.sqrt(Math.max(0, r * r - (L / 2) ** 2)) * (Math.abs(s) > Math.PI ? -1 : 1) * Math.sign(s);
  return [(p[0] + q[0]) / 2 - (dy / L) * h, (p[1] + q[1]) / 2 + (dx / L) * h];
}
/** The direction a loop leaves its first point (unit), for a lead's square-off. */
function startDir(L) {
  const p = L.pts[0], q = L.pts[1 % L.pts.length], b = L.b[0];
  if (!b) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / d, (q[1] - p[1]) / d]; }
  const c = bCentre(p, q, b), r = Math.hypot(p[0] - c[0], p[1] - c[1]) || 1;
  const t = b > 0 ? [-(p[1] - c[1]) / r, (p[0] - c[0]) / r] : [(p[1] - c[1]) / r, -(p[0] - c[0]) / r];
  return t;
}
/** The direction a loop arrives back at its first point (unit). */
function endDir(L) {
  const n = L.pts.length, p = L.pts[n - 1], q = L.pts[0], b = L.b[n - 1];
  if (!b) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / d, (q[1] - p[1]) / d]; }
  const c = bCentre(p, q, b), r = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
  return b > 0 ? [-(q[1] - c[1]) / r, (q[0] - c[0]) / r] : [(q[1] - c[1]) / r, -(q[0] - c[0]) / r];
}

/**
 * (0.118.0) A lead from s along n kept on the sheet (0..w, 0..h): as long as asked, or shortened to end on the sheet's
 * edge (a part at a 1/8" margin had its lead-in start off the sheet, at X-0.052). No sheet given: as asked.
 */
export function leadOnSheet(s, n, len, sheet) {
  if (!(len > 0) || !sheet) return len;
  let t = len;
  const lim = [[n[0], s[0], 0], [n[0], s[0], sheet.w], [n[1], s[1], 0], [n[1], s[1], sheet.h]];
  for (const [d, p, edge] of lim) {
    if (Math.abs(d) < 1e-12) continue;
    const k = (edge - p) / d;
    if (k >= 0) t = Math.min(t, k);
  }
  return t >= 0.01 ? t : 0;
}

/** The lines that cut one bulged loop or circle: cw for an outline, ccw for a hole; leads into the scrap side. */
function cutBLoop(lp, cw, { leadIn = 0, leadOut = 0, sheet = null } = {}) {
  const left = (t) => [-t[1], t[0]]; // walking an outline clockwise or a hole counter-clockwise, the scrap is on the left
  if (isCircle(lp)) {
    const [cx, cy, r] = lp.circle;
    const s = [cx + r, cy];
    const t0 = cw ? [0, -1] : [0, 1];
    const n = left(t0);
    const li = leadOnSheet(s, n, Math.min(leadIn, cw ? Infinity : r * 0.8), sheet), lo = leadOnSheet(s, n, Math.min(leadOut, cw ? Infinity : r * 0.8), sheet);
    const out = [];
    if (li > 0) out.push(`G00X${fx(s[0] + n[0] * li)}Y${fx(s[1] + n[1] * li)}`, 'M03', `G01X${fx(s[0])}Y${fx(s[1])}`);
    else out.push(`G00X${fx(s[0])}Y${fx(s[1])}`, 'M03');
    out.push(`${cw ? 'G02' : 'G03'}I${fx(-r)}J${fx(0)}`);
    if (lo > 0) out.push(`G01X${fx(s[0] + n[0] * lo)}Y${fx(s[1] + n[1] * lo)}`);
    out.push('M05');
    return out;
  }
  let L = nLoop(lp);
  // points closer than 0.0005" go (as clean does), keeping the bulge of the segment that stays
  const pts = [], b = [];
  for (let i = 0; i < L.pts.length; i++) {
    const p = L.pts[i], q = pts[pts.length - 1];
    if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) <= 5e-4) { b[b.length - 1] = L.b[i] || b[b.length - 1]; continue; }
    pts.push(p); b.push(L.b[i]);
  }
  while (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 5e-4) { pts.pop(); b.pop(); }
  if (pts.length < 2 || (pts.length === 2 && !b[0] && !b[1])) return [];
  L = { pts, b };
  if ((bArea(L) < 0) !== cw) L = bReverse(L);
  // pierce on the lowest-left vertex
  let k = 0;
  L.pts.forEach((p, i) => { if (p[1] < L.pts[k][1] - 1e-6 || (Math.abs(p[1] - L.pts[k][1]) <= 1e-6 && p[0] < L.pts[k][0])) k = i; });
  L = { pts: [...L.pts.slice(k), ...L.pts.slice(0, k)], b: [...L.b.slice(k), ...L.b.slice(0, k)] };
  const s = L.pts[0];
  const out = [];
  // a lead goes into the scrap along the bisector of the corner it starts at (the pierce vertex is the contour's
  // lowest-left one: a corner that points out of the outline, or out of the hole into its slug)
  const nl = left(startDir(L)), ne = left(endDir(L)), nb = [nl[0] + ne[0], nl[1] + ne[1]], nn = Math.hypot(nb[0], nb[1]);
  const lead = nn > 1e-6 ? [nb[0] / nn, nb[1] / nn] : nl;
  const li = leadOnSheet(s, lead, leadIn, sheet), lo = leadOnSheet(s, lead, leadOut, sheet);
  if (li > 0) {
    const n = lead;
    out.push(`G00X${fx(s[0] + n[0] * li)}Y${fx(s[1] + n[1] * li)}`, 'M03', `G01X${fx(s[0])}Y${fx(s[1])}`);
  } else out.push(`G00X${fx(s[0])}Y${fx(s[1])}`, 'M03');
  for (let i = 0; i < L.pts.length; i++) {
    const p = L.pts[i], q = L.pts[(i + 1) % L.pts.length], bb = L.b[i];
    if (!bb) { out.push(`G01X${fx(q[0])}Y${fx(q[1])}`); continue; }
    const c = bCentre(p, q, bb);
    out.push(`${bb < 0 ? 'G02' : 'G03'}X${fx(q[0])}Y${fx(q[1])}I${fx(c[0] - p[0])}J${fx(c[1] - p[1])}`);
  }
  if (lo > 0) {
    const n = lead;
    out.push(`G01X${fx(s[0] + n[0] * lo)}Y${fx(s[1] + n[1] * lo)}`);
  }
  out.push('M05');
  return out;
}

/** A point inside a placed part's outline (its first vertex, or a circle's centre side): for the inside-out order. */
const firstPoint = (lp) => (isCircle(lp) ? [lp.circle[0] + lp.circle[2], lp.circle[1]] : (Array.isArray(lp) ? lp : lp.pts)[0]);
const ringOf = (lp) => {
  if (isCircle(lp)) { const [cx, cy, r] = lp.circle; return Array.from({ length: 64 }, (_, i) => [cx + r * Math.cos((i / 64) * Math.PI * 2), cy + r * Math.sin((i / 64) * Math.PI * 2)]); }
  return (Array.isArray(lp) ? lp : lp.pts);
};
function inRing(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * The order the parts are cut in: a part inside another's outline (in its hole) first - inside-out - then right to
 * left, as writeProgram does (each rapid runs over sheet not cut yet).
 */
export function cutOrder(parts) {
  const rings = parts.map((p) => ringOf(p.outer));
  const depth = parts.map((p, i) => rings.reduce((t, r, j) => t + (j !== i && inRing(firstPoint(p.outer), r) ? 1 : 0), 0));
  return parts.map((p, i) => ({ p, i, d: depth[i], x0: loopBox(isCircle(p.outer) ? p.outer : ringOf(p.outer)).x0, y0: loopBox(isCircle(p.outer) ? p.outer : ringOf(p.outer)).y0 }))
    .sort((a, b) => b.d - a.d || b.x0 - a.x0 || b.y0 - a.y0 || a.i - b.i).map((e) => e.i);
}

/** The program for a nested sheet (see the block's header). */
export function writeNestProgram(parts, { feed = POST.cutFeed, park = [120, 0], sheetH = null, sheetW = null, separationX = null, leadIn = 0, leadOut = 0 } = {}) {
  const lines = ['G90', 'G70', `F${Math.round(feed)}`];
  // (0.118.0) the leads stay on the sheet when its size is known
  const sheet = Number.isFinite(sheetW) && Number.isFinite(sheetH) ? { w: sheetW, h: sheetH } : null;
  for (const i of cutOrder(parts)) {
    const p = parts[i];
    for (const hl of p.holes || []) lines.push(...cutBLoop(hl, false, { leadIn, leadOut, sheet }));
    lines.push(...cutBLoop(p.outer, true, { leadIn, leadOut, sheet }));
  }
  if (Number.isFinite(separationX) && Number.isFinite(sheetH)) {
    lines.push(`G00X${fx(separationX)}Y${fx(0)}`, 'M03', `G01X${fx(separationX)}Y${fx(sheetH)}`, 'M05');
  }
  lines.push(`G00X${fx(park[0])}Y${fx(park[1])}`, 'M30');
  return `${lines.join('\n')}\n`;
}
// --- end 0.116.0 c116n ---
