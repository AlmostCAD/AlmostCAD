// DRAWING's Tag and Tag All Not Tagged on a duct plan (0.78.0, update D2 - the roadmap's D: "Tag All Not Tagged fills in
// missing numbers and sizes"): Tag by Category and Tag All Not Tagged, on the shop drawing's own plan labels
// (ductlabels.js). A tag is the label the plan gives what it names - a piece's number, its stretch's size and T= / B=, an
// air device's type, neck and airflow, a box's or a unit's tag - put back when it was deleted, shown when the drawing's
// label style leaves its kind off, and given to a stub too short for a size of its own. Pure.
//
//   TAG_CATS                      [{ id, label }] numbers, sizes, devices, boxes (VAV boxes and units)
//   TAG_ORIENTS                   [{ id, label, rot }] along the duct (the sheet's way), horizontal, vertical
//   tagIdsOf(thing, ctx) -> [{ id, cat }]   the labels that tag a thing: { piece } (a shop piece) or { part }
//   untagged(ctx, { cats, only }) -> [{ id, cat, at, dir }]   what in the view has no label of a category (only: a Set of
//     shop piece ids and part keys - Tag All's "Only selected objects in current view")
//   tagOverride(o, { lead, side, rot }) -> the label's override with the tag on (and no hide)
//   ctx: { pieces, parts, numbers: { [pieceId]: n } this sheet's, placed: Set(label id) the view's labels as drawn now,
//     box: [x0, y0, x1, y1] what the plan shows, repeat: the style's (ductlabels.js LABEL_STYLE) }
import { sizeStretches, LABEL_STYLE } from './ductlabels.js';

export const TAG_CATS = [
  { id: 'numbers', label: 'Piece numbers' },
  { id: 'sizes', label: 'Duct sizes and heights' },
  { id: 'devices', label: 'Air devices' },
  { id: 'boxes', label: 'VAV boxes and units' },
];
export const TAG_ORIENTS = [
  { id: 'along', label: 'Along the Duct', rot: null },
  { id: 'h', label: 'Horizontal', rot: 0 },
  { id: 'v', label: 'Vertical', rot: 90 },
];

const inBox = (p, box) => !box || (Array.isArray(p) && p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3]);
const numbered = (p, numbers) => numbers?.[p.id] != null && numbers[p.id] !== '';
/** A piece's number label (a riser's cuts share one: n:<model id>). */
const numId = (p) => (p.kind === 'riser' ? `n:${p.mid}` : `n:${p.id}`);
const partId = (q) => `${q.kind === 'device' ? 'd' : 't'}:${q.key}`;
const partCat = (q) => (q.kind === 'device' ? 'devices' : 'boxes');

/** The labels that tag a thing (see the header). */
export function tagIdsOf(thing, ctx) {
  const out = [];
  if (thing?.part) {
    const q = thing.part;
    if (q.kind === 'device' || (q.lines || []).some((t) => String(t).trim())) out.push({ id: partId(q), cat: partCat(q) });
    return out;
  }
  const p = thing?.piece;
  if (!p) return out;
  const nos = ctx?.numbers || {};
  // (a riser: its cuts' numbers on one label)
  const cuts = p.kind === 'riser' ? (ctx?.pieces || []).filter((q) => q.kind === 'riser' && q.mid === p.mid) : [p];
  if (cuts.some((q) => numbered(q, nos))) out.push({ id: numId(p), cat: 'numbers' });
  if (p.kind === 'straight') {
    const st = sizeStretches(ctx?.pieces || [], ctx?.repeat ?? LABEL_STYLE.repeat).find((s) => s.list.some((q) => q.id === p.id));
    if (st) out.push({ id: `s:${st.list[0].id}`, cat: 'sizes' });
  }
  return out;
}

/** What in the view has no label of the categories asked for (see the header), in the order the plan labels them. */
export function untagged(ctx, { cats = TAG_CATS.map((c) => c.id), only = null } = {}) {
  const want = new Set(cats);
  const placed = ctx?.placed || new Set();
  const box = ctx?.box || null;
  const nos = ctx?.numbers || {};
  const pieces = (ctx?.pieces || []).filter((p) => !p.leftOut);
  const out = [];
  const seen = new Set();
  const add = (id, cat, at, dir) => { if (!placed.has(id) && !seen.has(id)) { seen.add(id); out.push({ id, cat, at, dir: dir || null }); } };
  if (want.has('numbers')) {
    for (const p of pieces) {
      if (!inBox(p.at, box) || (only && !only.has(p.id))) continue;
      if (p.kind === 'cap' && p.vertical) continue; // (a riser's foot or top: its riser's label says it)
      if (!numbered(p, nos)) continue;
      add(numId(p), 'numbers', p.at, p.dir);
    }
  }
  if (want.has('sizes')) {
    for (const st of sizeStretches(pieces, ctx?.repeat ?? LABEL_STYLE.repeat)) {
      const here = st.list.filter((p) => inBox(p.at, box));
      if (!here.length || (only && !here.some((p) => only.has(p.id)))) continue;
      const m = here[Math.floor((here.length - 1) / 2)];
      add(`s:${st.list[0].id}`, 'sizes', m.at, m.dir);
    }
  }
  for (const q of ctx?.parts || []) {
    const cat = partCat(q);
    if (!want.has(cat) || !inBox(q.at, box) || (only && !only.has(q.key))) continue;
    if (cat === 'boxes' && !(q.lines || []).some((t) => String(t).trim())) continue; // (a box with no tag: nothing to say)
    add(partId(q), cat, q.at, null);
  }
  return out;
}

/** A label's override with the tag put on (see the header): lead paper inches (0: none), side [x, y], rot degrees. */
export function tagOverride(o, { lead = 0, side = null, rot = null } = {}) {
  const n = { ...(o && typeof o === 'object' ? o : {}) };
  delete n.hide;
  n.tag = true;
  if (lead > 0) { n.lead = lead; delete n.at; if (Array.isArray(side) && side.every(Number.isFinite)) n.side = [side[0], side[1]]; else delete n.side; } else { delete n.lead; delete n.side; }
  if (rot === 0 || rot === 90) n.rot = rot;
  return n;
}
