// The live building's plan (0.106.0, part B1): the engine's plan linework per element, and the wall poche filled at the cut, as
// display data in inches from the origin (the form part 1's display data has). Pure data (Node-tested); B2 draws it.
//
//   const plan = new LivePlan(live)             follows the live model: only what a change touched is made again
//   plan.level(levelId, { cutMm = 1219.2, include? }) -> LevelPlan
//       LevelPlan = {
//         levelId, levelName, elevationMm, cutMm,
//         z: { floorIn, sheetIn, cutIn },       inches from the origin; sheetIn sits a hair under the cut: B6's textured sheet plane goes there
//         order: ['sheet', 'poche', 'lines', 'texts'],   the groups bottom to top: the sheet (B6) lies under the poche, the poche under the lines
//         sheet: { slot: true, levelId, zIn },  the place B6 puts the sheet in (this module draws nothing there)
//         poche: [{ id, kind: 'wall', pts: [[x, y]] }],   the wall pieces the cut passes through, door and window gaps left open
//         lines: [{ id, kind, k: 'line'|'poly', pen, pts, closed?, layer?, arc? }],   pens: 'cut' 'heavy' 'medium' 'thin' 'grid'; layer: 'ceiling' 'room' 'floor' 'grid' 'column' when a toggle may hide it
//         texts: [{ id, kind, k: 'text', at, text, rotDeg, anchor, tag, layer? }],    door / window marks, stair and roof words, room tags, grid labels
//         count }
//   plan.elementPlan(id) -> { id, kind, level, prims, pieces } | null    one element's plan (the engine's linework in prims)
//   plan.invalidate()                          forget everything (a rebase)
// An element is on a level plan when it stands on that level; a wall the cut passes above is left out. Shapes (an opened file's
// other elements) have no engine plan: part 1's clipped plan draws them.
import { levelIdOf, planOf, toPlanPrims, wallPieces, touchedIds, displayKind } from './drawn.js';
import { MM_PER_IN } from './read.js';

export const DEFAULT_CUT_MM = 1219.2;   // 4'-0" above the level
const SHEET_BELOW_IN = 0.01;

export class LivePlan {
  constructor(live) {
    this.live = live;
    this.cache = new Map();   // id -> entry (or null for no plan)
    this.ctx = new Map();     // levelId -> { head, ctx }
    this._unsub = live.subscribe((ev) => this._on(ev));
  }
  dispose() { this._unsub?.(); }
  invalidate() { this.cache.clear(); this.ctx.clear(); }

  _on({ prev, next, changed, removed, full, rebased }) {
    this.ctx.clear();
    if (full || rebased || !prev) { this.cache.clear(); return; }
    const t = touchedIds(this.live.B, prev, next, changed, removed);
    if (t.full) { this.cache.clear(); return; }
    for (const id of t.ids) this.cache.delete(id);
  }

  _ctx(levelId) {
    const head = this.live.state.head;
    const c = this.ctx.get(levelId);
    if (c && c.head === head) return c.ctx;
    const ctx = this.live.B.planGraphicsContext(head, { scale: 1, levelId, detail: 'medium', drawing: 'plan' });
    this.ctx.set(levelId, { head, ctx });
    return ctx;
  }

  elementPlan(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    const live = this.live, B = live.B, head = live.state.head, rec = head.elements[id];
    let e = null;
    const info = rec ? live.building().info[id] : null;
    const level = info?.level ?? levelIdOf(rec, head.elements);
    if (rec && level && displayKind(rec) && info?.real !== false) {
      const O = live.base.origin || [0, 0, 0];
      let graphics = null;
      try { graphics = planOf(B, head, rec, this._ctx(level)); } catch { graphics = null; }
      if (rec.kind === 'room') graphics = [...(graphics || []), ...roomTag(rec.outline, rec.number, rec.name)];
      if (rec.kind === 'space') graphics = [...(graphics || []), ...roomTag(rec.bounds?.outline, info.number, info.roomName)];
      if (rec.kind === 'grid') graphics = [...(graphics || []), { form: 'text', at: rec.end, text: String(rec.label ?? ''), rotationDeg: 0, anchor: 'middle', pen: 'grid', layer: 'grid' }];
      if (graphics) e = { id, kind: displayKind(rec), level, prims: toPlanPrims(graphics, O), pieces: rec.kind === 'wall' ? wallPieces(B, head, rec) : [] };
    }
    this.cache.set(id, e);
    return e;
  }

  level(levelId, { cutMm = DEFAULT_CUT_MM } = {}) {
    const live = this.live, v = live.building(), head = live.state.head;
    const lv = v.levels.find((l) => l.id === levelId);
    const O = live.base.origin || [0, 0, 0];
    const floorMm = head.elements[levelId]?.elevationMm ?? lv?.elevationMm ?? 0;
    const out = {
      levelId, levelName: lv?.name || '', elevationMm: lv?.elevationMm ?? floorMm, cutMm,
      z: { floorIn: floorMm / MM_PER_IN - O[2], sheetIn: (floorMm + cutMm) / MM_PER_IN - O[2] - SHEET_BELOW_IN, cutIn: (floorMm + cutMm) / MM_PER_IN - O[2] },
      order: ['sheet', 'poche', 'lines', 'texts'], sheet: { slot: true, levelId, zIn: 0 }, poche: [], lines: [], texts: [], count: 0,
    };
    out.sheet.zIn = out.z.sheetIn;
    const cutZ = floorMm + cutMm;
    for (const id of v.order) {
      const n = v.info[id];
      if (!n.real || n.level !== levelId) continue;
      const rec = head.elements[id];
      if (!rec) continue;
      if (rec.kind === 'wall' && rec.height > 0 && floorMm + (rec.placement?.startOffsetMm || 0) + rec.height < cutZ) continue;
      const e = this.elementPlan(id);
      if (!e) continue;
      out.count++;
      for (const p of e.prims) {
        if (p.k === 'text') out.texts.push({ id, kind: e.kind, ...p });
        else out.lines.push({ id, kind: e.kind, ...p });
      }
      for (const pc of e.pieces) if (pc.z0 <= cutZ && cutZ <= pc.z1) out.poche.push({ id, kind: 'wall', pts: pc.ring.map(([x, y]) => [x / MM_PER_IN - O[0], y / MM_PER_IN - O[1]]) });
    }
    return out;
  }
}

function roomTag(outline, number, name) {
  if (!outline?.length) return [];
  let x = 0, y = 0;
  for (const p of outline) { x += p.x; y += p.y; }
  const at = { x: x / outline.length, y: y / outline.length };
  const text = [number, name].filter((s) => s !== undefined && s !== null && String(s) !== '').join('  ');
  return text ? [{ form: 'text', at, text, rotationDeg: 0, anchor: 'middle', pen: 'thin', layer: 'room' }] : [];
}
