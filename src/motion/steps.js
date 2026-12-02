// Build steps (Stage 13b): the order a design goes together, made from its exploded view. Pure (no DOM, no kernel):
// the app keeps the steps in the design (doc.data.build), plays them in the BUILD STEPS panel and prints them.
//
//   makeSteps(bodies, offsets, {nameOf}) -> [{name, bodies: [ids]}]
//     bodies: [{id, kind, meta, axis, bbox}] (the visible ones)   offsets: the exploded view's {id: [dx, dy, dz]}
//     - step 1: everything that stays put (no offset)
//     - then every piece that comes off, closest first (taking it apart in reverse); a piece = bodies moved by the same
//       amount that touch each other, or the members of one frame
//     - library parts (screws, washers, nuts, rivets...) go in with the last of the bodies they hold together: the bolt
//       goes in with the plate it fastens to the frame
//   stepIndexOf(steps) -> Map(bodyId -> step index)
//   stepState(steps, k) -> {done, now, later} (Sets of body ids; k = 0 is the overview: everything, nothing new)
//   moveToStep(steps, ids, k), mergeIntoPrevious(steps, k), swapSteps(steps, a, b), removeStep(steps, k)
//   stepName(ids, {nameOf, metaOf}) -> words for a step's bodies
import { isHardware, stackOf, hostOf, stackReach } from './explode.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const ZERO = [0, 0, 0];
const touches = (a, b, pad = 0.02) => [0, 1, 2].every((i) => a.min[i] - pad <= b.max[i] && b.min[i] - pad <= a.max[i]);
const unionOf = (boxes) => ({
  min: [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b.min[i]))),
  max: [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b.max[i]))),
});
const centerOf = (bb) => [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2);

/** Words for a set of bodies: a frame by its members, one body by its name, several by the first and a count. */
export function stepName(ids, { nameOf = (id) => id, metaOf = () => ({}) } = {}) {
  if (!ids.length) return 'Empty step';
  const metas = ids.map((id) => metaOf(id) || {});
  const frame = metas.every((m) => m.frame);
  if (frame && ids.length > 1) {
    const labels = [...new Set(metas.map((m) => m.frame.label).filter(Boolean))];
    return labels.length === 1 ? `Frame (${ids.length} × ${labels[0]})` : `Frame (${ids.length} members)`;
  }
  if (ids.length === 1) return nameOf(ids[0]);
  return `${nameOf(ids[0])} + ${ids.length - 1} more`;
}

/** Pieces of the bodies that are not library parts: same offset and touching (or one frame) -> one piece. */
function piecesOf(bodies, offsets) {
  const key = (id) => (offsets[id] || ZERO).map((v) => r3(v)).join(',');
  const parent = bodies.map((_, i) => i);
  const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j];
      if (key(a.id) !== key(b.id)) continue;
      const sameFrame = a.meta?.frame?.feature && a.meta.frame.feature === b.meta?.frame?.feature;
      if (sameFrame || touches(a.bbox, b.bbox)) parent[root(j)] = root(i);
    }
  }
  const map = new Map();
  bodies.forEach((b, i) => {
    const r = root(i);
    if (!map.has(r)) map.set(r, { ids: [], boxes: [], first: i, off: offsets[b.id] || ZERO });
    const p = map.get(r);
    p.ids.push(b.id);
    p.boxes.push(b.bbox);
  });
  return [...map.values()].map((p) => ({ ...p, bbox: unionOf(p.boxes) }));
}

export function makeSteps(bodies, offsets = {}, { nameOf = (id) => id } = {}) {
  if (!bodies.length) return [];
  const metaOf = new Map(bodies.map((b) => [b.id, b.meta || {}]));
  const name = (ids) => stepName(ids, { nameOf, metaOf: (id) => metaOf.get(id) });
  const hw = bodies.filter(isHardware);
  const rest = bodies.filter((b) => !isHardware(b));
  const pieces = piecesOf(rest, offsets);

  // what stays put is the first step; the rest come on closest first (ties: the order they were modeled)
  const base = pieces.filter((p) => len(p.off) < 1e-6);
  const moving = pieces.filter((p) => len(p.off) >= 1e-6).sort((a, b) => r3(len(a.off)) - r3(len(b.off)) || a.first - b.first);
  const steps = [];
  if (base.length) steps.push({ pieces: base });
  for (const p of moving) steps.push({ pieces: [p] });
  if (!steps.length) steps.push({ pieces: [] });
  const stepOfPiece = new Map();
  steps.forEach((s, k) => s.pieces.forEach((p) => stepOfPiece.set(p, k)));

  // library parts: a whole stack goes in with the last of the bodies it holds together
  const stacks = new Map();
  for (const b of hw) {
    const k = stackOf(b.id);
    if (!stacks.has(k)) stacks.set(k, []);
    stacks.get(k).push(b);
  }
  const extra = steps.map(() => []);
  for (const parts of stacks.values()) {
    const reach = stackReach(parts);
    let k = -1;
    for (const b of parts) {
      const host = hostOf(b, pieces, reach);
      if (host) k = Math.max(k, stepOfPiece.get(host));
    }
    if (k < 0) {
      // holds nothing it can be traced to: with the piece nearest to it
      const c = centerOf(unionOf(parts.map((b) => b.bbox)));
      let best = null;
      for (const p of pieces) {
        const d = len(centerOf(p.bbox).map((v, i) => v - c[i]));
        if (!best || d < best.d) best = { d, p };
      }
      k = best ? stepOfPiece.get(best.p) : steps.length - 1;
    }
    extra[k].push(...parts.map((b) => b.id));
  }

  return steps.map((s, k) => {
    const main = s.pieces.flatMap((p) => p.ids);
    const names = s.pieces.map((p) => name(p.ids));
    const title = !names.length ? 'Hardware' : names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} + ${names.length - 2} more`;
    return { name: title, bodies: [...main, ...extra[k]] };
  });
}

/** Map from body id to the index of the step it is in. */
export function stepIndexOf(steps) {
  const m = new Map();
  steps.forEach((s, k) => { for (const id of s.bodies) m.set(id, k); });
  return m;
}

/**
 * The bodies of a step view: done (before step k, in place), now (step k, the new parts), later (after it, not yet
 * on). k counts from 1; 0 is the overview (every step done, nothing new).
 */
export function stepState(steps, k) {
  const done = new Set(), now = new Set(), later = new Set();
  steps.forEach((s, i) => {
    const into = k === 0 || i + 1 < k ? done : i + 1 === k ? now : later;
    for (const id of s.bodies) into.add(id);
  });
  return { done, now, later };
}

/** Steps with `ids` moved into step k (0-based, at its end); other steps left empty are dropped. */
export function moveToStep(steps, ids, k) {
  if (k < 0 || k >= steps.length) return steps;
  const list = [...new Set(ids)];
  const set = new Set(list);
  const out = steps.map((s) => ({ ...s, bodies: s.bodies.filter((id) => !set.has(id)) }));
  out[k].bodies.push(...list);
  return out.filter((s, i) => s.bodies.length || i === k);
}

/** Step k (0-based) merged into the one before it. */
export function mergeIntoPrevious(steps, k) {
  if (k <= 0 || k >= steps.length) return steps;
  const out = steps.map((s) => ({ ...s, bodies: [...s.bodies] }));
  out[k - 1].bodies.push(...out[k].bodies);
  if (out[k].note && !out[k - 1].note) out[k - 1].note = out[k].note;
  else if (out[k].note) out[k - 1].note = `${out[k - 1].note}\n${out[k].note}`;
  out.splice(k, 1);
  return out;
}

/** Steps a and b (0-based) traded places. */
export function swapSteps(steps, a, b) {
  if (a === b || a < 0 || b < 0 || a >= steps.length || b >= steps.length) return steps;
  const out = [...steps];
  [out[a], out[b]] = [out[b], out[a]];
  return out;
}

/** Step k (0-based) taken out; its bodies go into the step before it (or after it, for the first). */
export function removeStep(steps, k) {
  if (k < 0 || k >= steps.length || steps.length < 2) return steps;
  const to = k > 0 ? k - 1 : 1;
  const out = steps.map((s) => ({ ...s, bodies: [...s.bodies] }));
  out[to].bodies.push(...out[k].bodies);
  out.splice(k, 1);
  return out;
}
