// Exploded view (Stage 13a): where each body goes when the design is pulled apart. Pure (no DOM, no kernel): the app
// feeds it the visible bodies, keeps the offsets in the design (doc.data.explode) and the viewport draws them.
//
//   autoExplode(bodies, {gap, keep, frames, from, around}) -> {[id]: [dx, dy, dz]}    inches, model space, fully apart
//     bodies: [{id, kind, bbox: {min: [x, y, z], max: [x, y, z]}, meta?, axis?: {o, z}}]
//     - Parts from the parts library (screw, washers, nut, rivet, bearing...) come straight out of their holes along
//       their own axis: the head side one way, the nut side the other, each further out than the one inside it, the
//       screw clear of its hole. Each travels with the piece it sits on (meta.part.host, found by the kernel; else the
//       first piece its axis goes into).
//     - Every other body peels away from the biggest one (or `keep`), which stays put, along X, Y or Z — whichever way
//       it already sits from it — each clearing whatever it would hit on the way out by `gap`.
//     - frames: 'together' (default) moves the members of one frame (one Insert Frame) as one piece; 'apart' moves
//       each member on its own.
//     - from: the offsets the bodies have now ({id: [dx, dy, dz]}). The piece that stays keeps its own; the others
//       are placed from it. Bodies left out of `bodies` stay where they are (`around`: [{id, bbox}] — parts sitting
//       on one of them travel with it).
//   moveOffsets(offsets, ids, vec), clearOffsets(offsets, ids), scaleOffset(off, t), groupOf(body), stackOf(id),
//   autoGap(bodies), DIRECTIONS

const AXES = ['X', 'Y', 'Z'];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const center = (bb) => [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
const size = (bb) => [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
const vol = (bb) => { const s = size(bb); return Math.max(s[0], 1e-3) * Math.max(s[1], 1e-3) * Math.max(s[2], 1e-3); };
const union = (boxes) => ({
  min: [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b.min[i]))),
  max: [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b.max[i]))),
});
const round = (v) => Math.round(v * 1e4) / 1e4;
const ZERO = [0, 0, 0];
/** How much two boxes overlap along axis i (negative: the gap between them). */
const overlap = (a, b, i) => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]);
/**
 * Does placed piece q (at its offset) stand in the way of p moving along the axis that is not in `lat`? Their outlines
 * across the move overlap by more than a fifth of the smaller one.
 */
function covers(q, p, lat) {
  const o = lat.map((j) => Math.min(q.bbox.max[j] + q.off[j], p.bbox.max[j]) - Math.max(q.bbox.min[j] + q.off[j], p.bbox.min[j]));
  if (o[0] <= 1e-6 || o[1] <= 1e-6) return false;
  const area = (b) => lat.reduce((a, j) => a * Math.max(b.max[j] - b.min[j], 1e-3), 1);
  return o[0] * o[1] > 0.2 * Math.min(area(q.bbox), area(p.bbox));
}

/** A library part that sits on an axis (screw, bolt, washer, nut, rivet, bearing...): it explodes along that axis. */
export const isHardware = (b) => b.kind === 'part' && !!b.meta?.part && !!b.axis;

/** Stack of a library part: the screw, washers and nut of one placement (`${feature}~${k}` + w / nw / lw / n). */
export const stackOf = (id) => {
  const m = /^(.*~\d+)(w|nw|lw|n)?$/.exec(String(id));
  return m ? m[1] : String(id);
};

/** The piece a body moves with: its frame (members of one Insert Frame together) or itself. */
export function groupOf(b, frames = 'together') {
  const f = b.meta?.frame?.feature;
  return frames === 'together' && b.kind === 'frame' && f && !b.meta?.plate ? `frame:${f}` : b.id;
}

/** The spacing used when none is given: 15 % of the design's biggest size to the nearest 1/4", 1/2" to 24". */
export function autoGap(bodies) {
  if (!bodies.length) return 1;
  const maxExt = Math.max(...size(union(bodies.map((b) => b.bbox))), 1e-6);
  return Math.min(24, Math.max(0.5, Math.round(maxExt * 0.15 * 4) / 4));
}

/**
 * Order of a library part out from the material along its axis (head side: washer 1, screw 2; nut side: washer 1,
 * lock washer 2, nut 3) — the further, the further it travels.
 */
function rank(id, role) {
  if (/~\d+w$/.test(id)) return 1;
  if (/~\d+nw$/.test(id)) return 1;
  if (/~\d+lw$/.test(id) || role === 'lock') return 2;
  if (/~\d+n$/.test(id) || role === 'nut') return 3;
  return 2; // the screw / rivet itself
}

/** Distance along a ray (o, d) to where it enters a box (0 when it starts inside), or null when it misses. */
function rayEnter(o, d, bb, pad = 0.01) {
  let t0 = -Infinity, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const lo = bb.min[i] - pad, hi = bb.max[i] + pad;
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < lo || o[i] > hi) return null;
      continue;
    }
    let a = (lo - o[i]) / d[i], b = (hi - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  if (t1 < 0) return null;
  return Math.max(0, t0);
}

/**
 * The piece a library part sits on, from `pieces` ([{ids, bbox}]): the body the kernel found it on (meta.part.host),
 * else the first piece its axis goes into from its seat (within `reach` inches), else null.
 */
export function hostOf(b, pieces, reach = Infinity) {
  const on = b.meta?.part?.host;
  const known = on ? pieces.find((p) => p.ids.includes(on)) : null;
  if (known) return known;
  if (!b.axis) return null;
  const into = mul(norm(b.axis.z), -1);
  let best = null;
  for (const p of pieces) {
    const t = rayEnter(b.axis.o, into, p.bbox);
    if (t === null || t > reach) continue;
    if (!best || t < best.t - 1e-6 || (Math.abs(t - best.t) <= 1e-6 && vol(p.bbox) < vol(best.p.bbox))) best = { t, p };
  }
  return best?.p || null;
}

/** Bounding box of several boxes. */
export const unionBox = union;
/** Reach of a stack's host search: its own size and a half inch. */
export const stackReach = (parts) => len(size(union(parts.map((b) => b.bbox)))) + 0.5;

export function autoExplode(bodies, { gap = null, keep = null, frames = 'together', from = {}, around = [] } = {}) {
  const out = {};
  if (!bodies.length) return out;
  const g = gap ?? autoGap(bodies);
  const now = (id) => from?.[id] || ZERO;

  // ---- pieces: hardware apart; frames as one piece each (unless apart); everything else on its own
  const hw = bodies.filter(isHardware);
  const rest = bodies.filter((b) => !isHardware(b));
  const pieces = new Map();
  for (const b of rest) {
    const k = groupOf(b, frames);
    if (!pieces.has(k)) pieces.set(k, { key: k, ids: [], boxes: [] });
    const p = pieces.get(k);
    p.ids.push(b.id); p.boxes.push(b.bbox);
  }
  const list = [...pieces.values()].map((p) => ({ ...p, bbox: union(p.boxes), off: [0, 0, 0] }));

  // ---- the biggest piece (or the one holding `keep`) stays where it is now; the others peel away from it
  if (list.length) {
    const maxExt = Math.max(...size(union(list.map((p) => p.bbox))), 1e-6);
    const base = (keep && list.find((p) => p.ids.includes(keep))) || list.reduce((a, p) => (vol(p.bbox) > vol(a.bbox) ? p : a));
    const C = center(base.bbox);
    const half = size(base.bbox).map((s) => Math.max(s / 2, 0.1 * maxExt));
    const groups = new Map();
    for (const p of list) {
      if (p === base) continue;
      const d = center(p.bbox).map((v, i) => v - C[i]);
      const u = d.map((v, i) => v / half[i]);
      // the way it can slide off without going through the piece that stays: an axis along which the two only touch
      // or are apart (the one it sits furthest along when there are several); a piece inside the other's box goes
      // the way it sits furthest from the middle. Z first on a tie: plates stacked on a frame go up.
      const clear = [0, 1, 2].filter((i) => overlap(p.bbox, base.bbox, i) <= 1e-6);
      const pool = clear.length ? clear : [0, 1, 2];
      let ax = pool.includes(2) ? 2 : pool[0];
      for (const i of pool) if (Math.abs(u[i]) > Math.abs(u[ax]) + 1e-9) ax = i;
      const s = Math.abs(d[ax]) < 1e-9 ? 1 : Math.sign(d[ax]);
      const key = `${ax}${s}`;
      if (!groups.has(key)) groups.set(key, { ax, s, items: [] });
      groups.get(key).items.push(p);
    }
    for (const { ax, s, items } of groups.values()) {
      const lat = [0, 1, 2].filter((i) => i !== ax);
      items.sort((a, b) => s * (center(a.bbox)[ax] - center(b.bbox)[ax]));
      const placed = [base];
      for (const p of items) {
        // what it would hit on the way out: pieces already placed that cover it sideways (two frame members that only
        // share a corner do not count)
        const hits = placed.filter((q) => covers(q, p, lat));
        let need = g;
        if (hits.length) {
          need = s > 0
            ? Math.max(...hits.map((q) => q.bbox.max[ax] + q.off[ax])) + g - p.bbox.min[ax]
            : p.bbox.max[ax] - (Math.min(...hits.map((q) => q.bbox.min[ax] + q.off[ax])) - g);
        }
        p.off[ax] = s * Math.max(need, g);
        placed.push(p);
      }
    }
    // from where the piece that stays is shown now
    const b0 = now(base.ids[0]);
    for (const p of list) p.off = add(p.off, b0);
  }
  for (const p of list) for (const id of p.ids) out[id] = p.off.map(round);

  // ---- library parts: out of their holes along their axis, each carried by the piece its axis goes into first
  const hosts = [...list, ...around.map((b) => ({ ids: [b.id], bbox: b.bbox, off: now(b.id) }))];
  const stacks = new Map();
  for (const b of hw) {
    const k = stackOf(b.id);
    if (!stacks.has(k)) stacks.set(k, []);
    stacks.get(k).push(b);
  }
  for (const parts of stacks.values()) {
    const screw = parts.find((b) => b.meta.part.role === 'part') || parts[0];
    const L = Math.max(...parts.map((b) => len(size(b.bbox))), 0.25);
    const reach = stackReach(parts);
    const step = Math.min(g, Math.max(0.25, 0.6 * L));
    for (const b of parts) {
      const z = norm(b.axis.z);
      const carry = hostOf(b, hosts, reach)?.off || ZERO;
      const r = rank(b.id, b.meta.part.role);
      // the screw clears its hole: out by its own length and its place in the stack; the others by their place
      const own = typeof b.meta.part.length === 'number' && b.meta.part.length > 0 ? b.meta.part.length : L;
      const along = b === screw && b.meta.part.role === 'part' ? own + step * r : step * r;
      out[b.id] = add(carry, mul(z, along)).map(round);
    }
  }
  // a body shown in place has no offset
  for (const id of Object.keys(out)) if (!out[id].some((v) => v)) delete out[id];
  return out;
}

/** Move bodies by a vector (added to what they already have). */
export function moveOffsets(offsets, ids, vec) {
  const o = { ...offsets };
  for (const id of ids) {
    const v = add(o[id] || ZERO, vec).map(round);
    if (v.some((x) => x)) o[id] = v; else delete o[id];
  }
  return o;
}

/** Back in place: the given bodies (or all). */
export function clearOffsets(offsets, ids = null) {
  if (!ids) return {};
  const o = { ...offsets };
  for (const id of ids) delete o[id];
  return o;
}

/** An offset at t (0 = assembled, 1 = fully exploded). */
export const scaleOffset = (off, t) => [off[0] * t, off[1] * t, off[2] * t];

/** Direction words for the dialog and automation: +X ... -Z -> unit vectors. */
export const DIRECTIONS = Object.fromEntries(AXES.flatMap((a, i) => [1, -1].map((s) => [`${s > 0 ? '+' : '-'}${a}`, [0, 1, 2].map((j) => (j === i ? s : 0))])));
