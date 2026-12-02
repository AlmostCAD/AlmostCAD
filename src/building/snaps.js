// What the cursor snaps to while a BUILDING tool draws (0.106.0, part B2): pure (Node-tested), nothing here touches the page.
//
//   snapPoint(ctx, p, { from?, ortho?, off? }) -> { p: [x, y], kind, word, feature? }
//     ctx = { elements (the engine's Live.head.elements), levelId, origin: [ox, oy] (inches: the plan's zero), tolIn (how far the pointer
//           reaches, inches: a few pixels at this zoom), stepIn (the last snap: the design's grid precision at this zoom, the viewport grid's minor step as DESIGN's sketch uses it),
//           providers?: [(p, tolIn, ctx) => { p, kind, word, feature? } | null]  (B6's sheet lines hang here: asked after the grid) }
//     p and the answer are in the plan's inches from its zero, the form the plan's meshes have.
//   The order (the design's section 3): wall ends, wall faces and centre lines, grid crossings, grid lines, the providers, then the
//   precision. Shift (`ortho`) holds the line straight from `from`; `off` (Alt) lets the pointer go where it is, to 1/16".
//   kind: 'end' | 'face' | 'center' | 'gridx' | 'grid' | 'sheet' (a provider's) | 'step' | 'free'.
//   wallsOf(ctx) / gridsOf(ctx) -> what is on the level, in the plan's inches (the tools use them too)
import { snapTo } from '../core/units.js';
import { easeLevelPlumb } from '../core/linecue.js';

const MM = 25.4;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** "Partition, 3 5/8" studs" -> "Partition": the first word-group of a type's name (the words are said in the hint). */
export const shortName = (s) => String(s || 'wall').split(/[,:]/)[0].trim() || 'wall';

/** The walls of the level: { id, a, b (the centre line), t (thickness), name } in the plan's inches. */
export function wallsOf(ctx) {
  const O = ctx.origin || [0, 0], out = [];
  for (const rec of Object.values(ctx.elements)) {
    if (rec.kind !== 'wall') continue;
    const lv = rec.placement?.levelId ?? rec.levelId;
    if (lv !== ctx.levelId) continue;
    const s = rec.start || rec.placement?.start, e = rec.end || rec.placement?.end;
    if (!s || !e) continue;
    const a = [s.x / MM - O[0], s.y / MM - O[1]], b = [e.x / MM - O[0], e.y / MM - O[1]];
    if (dist(a, b) < 1e-6) continue;
    out.push({ id: rec.id, a, b, t: (rec.thickness || 0) / MM, name: shortName(ctx.elements[rec.typeId]?.name || rec.wallType) });
  }
  return out;
}

/** The grid lines (on every level: a grid runs through the whole building): { id, a, b, label }. */
export function gridsOf(ctx) {
  const O = ctx.origin || [0, 0], out = [];
  for (const rec of Object.values(ctx.elements)) {
    if (rec.kind !== 'grid') continue;
    const s = rec.start || rec.placement?.start, e = rec.end || rec.placement?.end;
    if (!s || !e) continue;
    out.push({ id: rec.id, a: [s.x / MM - O[0], s.y / MM - O[1]], b: [e.x / MM - O[0], e.y / MM - O[1]], label: String(rec.label ?? '') });
  }
  return out;
}

/** The nearest point of segment ab to p: { p, d, s (0..1 along) }. */
export function nearOnSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const s = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  const q = [a[0] + dx * s, a[1] + dy * s];
  return { p: q, d: dist(p, q), s };
}

/** Where two lines (each a segment extended by `ext` inches at both ends) cross, or null. */
export function crossing(a1, a2, b1, b2, ext = 0) {
  const d1 = [a2[0] - a1[0], a2[1] - a1[1]], d2 = [b2[0] - b1[0], b2[1] - b1[1]];
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((b1[0] - a1[0]) * d2[1] - (b1[1] - a1[1]) * d2[0]) / den;
  const u = ((b1[0] - a1[0]) * d1[1] - (b1[1] - a1[1]) * d1[0]) / den;
  const l1 = Math.hypot(...d1), l2 = Math.hypot(...d2);
  if (t * l1 < -ext || t * l1 > l1 + ext || u * l2 < -ext || u * l2 > l2 + ext) return null;
  return [a1[0] + d1[0] * t, a1[1] + d1[1] * t];
}

const offsetLine = (a, b, off) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L * off, ny = dx / L * off;
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny]];
};

/** The snap feature nearest `p` (within tolIn) in the order above, not yet rounded. */
export function hitFeature(ctx, p) {
  const tol = ctx.tolIn || 4;
  const walls = wallsOf(ctx), grids = gridsOf(ctx);
  // 1. a wall's end (its centre line's end, and the corners of its two faces)
  let best = null;
  const take = (cand) => { if (cand.d <= tol && (!best || cand.d < best.d)) best = cand; };
  for (const w of walls) {
    for (const q of [w.a, w.b]) take({ p: q, d: dist(p, q), kind: 'end', word: `on the end of the ${w.name}`, feature: [w.a, w.b] });
    if (w.t > 0) for (const off of [-w.t / 2, w.t / 2]) { const f = offsetLine(w.a, w.b, off); for (const q of f) take({ p: q, d: dist(p, q), kind: 'end', word: `on the end of the ${w.name}`, feature: [w.a, w.b] }); }
  }
  if (best) return best;
  // 2. a wall's faces and centre line
  for (const w of walls) {
    const lines = [{ l: [w.a, w.b], kind: 'center', word: `on the middle of the ${w.name}` }];
    if (w.t > 0) for (const off of [-w.t / 2, w.t / 2]) lines.push({ l: offsetLine(w.a, w.b, off), kind: 'face', word: `on the face of the ${w.name}` });
    for (const ln of lines) { const n = nearOnSegment(p, ln.l[0], ln.l[1]); take({ p: n.p, d: n.d, kind: ln.kind, word: ln.word, feature: ln.l }); }
  }
  if (best) return best;
  // 3. a grid crossing, then 4. a grid line
  for (let i = 0; i < grids.length; i++) for (let j = i + 1; j < grids.length; j++) {
    const x = crossing(grids[i].a, grids[i].b, grids[j].a, grids[j].b, tol * 4);
    if (x) take({ p: x, d: dist(p, x), kind: 'gridx', word: `on grid ${grids[i].label}/${grids[j].label}`, feature: null });
  }
  if (best) return best;
  for (const g of grids) { const n = nearOnSegment(p, g.a, g.b); take({ p: n.p, d: n.d, kind: 'grid', word: `on grid line ${g.label}`, feature: [g.a, g.b] }); }
  if (best) return best;
  // the providers (B6's sheet lines)
  for (const f of ctx.providers || []) {
    let r = null;
    try { r = f(p, tol, ctx); } catch { r = null; }
    if (r?.p) { best = { ...r, d: dist(p, r.p) }; break; }
  }
  return best;
}

/** The cursor's point: snapped as the order says. */
export function snapPoint(ctx, p, { from = null, ortho = false, off = false } = {}) {
  if (!p) return null;
  if (off) return { p: [snapTo(p[0], 1 / 16), snapTo(p[1], 1 / 16)], kind: 'free', word: 'here', feature: null };
  let raw = p;
  const straight = (q) => {
    if (!ortho || !from) return q;
    const dx = q[0] - from[0], dy = q[1] - from[1];
    return Math.abs(dx) >= Math.abs(dy) ? [q[0], from[1]] : [from[0], q[1]];
  };
  raw = straight(raw);
  const hit = hitFeature(ctx, raw);
  if (hit) return { p: straight(hit.p), kind: hit.kind, word: hit.word, feature: hit.feature || null };
  const step = ctx.stepIn || 0.25;
  // (0.108.0) near level or plumb through `from`: onto it, the coordinate it holds exact (`from` may be off the step)
  const e = !ortho && from && ctx.pxIn > 0 ? easeLevelPlumb(from, raw, ctx.pxIn) : null;
  if (e) return { p: e.kind === 'level' ? [snapTo(raw[0], step), from[1]] : [from[0], snapTo(raw[1], step)], kind: 'step', word: 'here', feature: null, ease: e.kind };
  return { p: straight([snapTo(raw[0], step), snapTo(raw[1], step)]), kind: 'step', word: 'here', feature: null };
}
