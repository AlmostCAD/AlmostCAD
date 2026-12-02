// What the live building shows of one element (0.106.0, part B1): the side-table entry (the PROPERTIES / list words), the solid
// (display data in inches from the origin, the form display.js makes for an opened file), and the plan linework and poche. The
// elements are the engine's records as they stand in Live.head, drawn by the person or opened from a file and edited. Pure
// (Node-tested): the engine is handed in (engine.js); nothing here touches the page.
//
//   displayKind(rec) -> 'wall'|'door'|'window'|'floor'|'ceiling'|'roof'|'stair'|'room'|'column'|'beam'|'grid'|null
//   levelIdOf(rec, elements) -> the level id an element stands on, or null
//   fireOf(B, elements, rec) -> { text, minutes, kind, known } | { text, minutes: 0, kind, known: false, rated: false } | null
//        (a wall's own rating value, else its type's; parseRating's reading, as an opened file's FireRating)
//   infoOf(B, elements, rec) -> the side-table entry of a drawn element (read.js's shape, plus drawn: true)
//   meshOf(B, model, rec, info, origin, floorMm) -> a display element (display.js's shape) | null, { why } when the kind has no solid
//   neighboursOf(B, elements, id) -> [ids joined to a wall]
//   planOf(B, model, id, ctxCache) -> { graphics, pieces } | null   the engine's plan lines (mm) and, for a wall, its solid pieces
//   toPlanPrims(graphics, origin) -> [prim] in inches from the origin; prim = { k: 'line'|'poly'|'text', pen, pts|at, ... }
import { Tris, loft, plate } from './display.js';
import { parseRating } from '../takeoff/ratedwalls.js';
import { MM_PER_IN } from './read.js';

const CEILING_PLATE_MM = 16;
export const KIND_OF_RECORD = Object.freeze({ wall: 'wall', slab: 'floor', ceiling: 'ceiling', 'architecture.roof': 'roof', 'architecture.stair': 'stair', space: 'room', room: 'room', column: 'column', beam: 'beam', grid: 'grid' });
export const displayKind = (rec) => (rec?.kind === 'opening' ? (rec.openingType === 'window' ? 'window' : 'door') : KIND_OF_RECORD[rec?.kind] || null);

export function levelIdOf(rec, elements) {
  if (!rec) return null;
  if (rec.kind === 'opening') return levelIdOf(elements[rec.hostId], elements);
  return rec.placement?.levelId ?? rec.levelId ?? null;
}

const elevOf = (elements, levelId) => { const l = elements[levelId]; return l?.kind === 'level' ? l.elevationMm : 0; };

export function fireOf(B, elements, rec) {
  if (!rec || (rec.kind !== 'wall' && rec.kind !== 'opening')) return null;
  const key = rec.kind === 'wall' ? B.FIRE_RESISTANCE_KEY : B.DOOR_FIRE_RATING_KEY;
  let v = rec.values?.[key];
  if ((v === undefined || v === null || v === '') && rec.typeId) v = elements[rec.typeId]?.values?.[key];
  if (v === undefined || v === null || v === '') return null;
  const r = parseRating(String(v), '');
  return r ? { text: String(v), minutes: r.minutes, kind: r.kind, known: r.known } : { text: String(v), minutes: 0, kind: 'fire', known: false, rated: false };
}

/** The side-table entry (read.js's shape) of a record the person drew. */
export function infoOf(B, elements, rec) {
  const kind = displayKind(rec);
  const type = rec.typeId ? elements[rec.typeId]?.name || '' : '';
  const lv = levelIdOf(rec, elements);
  const e = { id: rec.id, guid: null, ifc: '', kind, real: true, name: type || '', tag: '', mark: rec.mark || '', type, level: lv, material: '', psets: {}, quantities: {}, fire: fireOf(B, elements, rec), notes: [], drawn: true };
  switch (rec.kind) {
    case 'wall': e.name = type || rec.wallType || 'Wall'; break;
    case 'opening': {
      e.hostId = rec.hostId; e.name = type || (kind === 'window' ? 'Window' : 'Door');
      const sill = rec.values?.[B.OPENING_SILL_KEY];
      e.sillMm = typeof sill === 'number' ? sill : 0;
      break;
    }
    case 'space': e.number = rec.number; e.roomName = rec.name; e.mark = rec.number; e.name = rec.name || 'Room'; break;
    case 'grid': e.mark = rec.label; e.name = `Grid ${rec.label}`; break;
    case 'slab': e.name = type || 'Floor'; break;
    case 'ceiling': e.name = type || 'Ceiling'; break;
    case 'architecture.roof': e.name = 'Roof'; break;
    case 'architecture.stair': e.name = 'Stair'; break;
    default: break;
  }
  return e;
}

/** The z range (mm, absolute) of a slab or ceiling plate: an opened one keeps what its file said (info.zMm) unless it moved. */
function plateZ(rec, info, floor) {
  if (info?.zMm && !info.drawn && info.zMm[1] > info.zMm[0]) return info.zMm;
  if (rec.kind === 'ceiling') { const z0 = floor + (rec.heightMm || 0); return [z0, z0 + CEILING_PLATE_MM]; }
  const off = rec.placement?.offsetMm || 0;
  const t = rec.thickness || 0;
  if (rec.placement?.vertical === 'bottom') return [floor + off, floor + off + t];
  return [floor + off - t, floor + off];
}

const finishMesh = (t, meta, O) => {
  if (!t.p.length || !t.i.length) return null;
  const positions = new Float32Array(t.p.length);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < t.p.length; k += 3) for (let j = 0; j < 3; j++) {
    const inch = t.p[k + j] / MM_PER_IN;
    positions[k + j] = inch - O[j];
    if (inch < lo[j]) lo[j] = inch;
    if (inch > hi[j]) hi[j] = inch;
  }
  return { ...meta, positions, indices: Uint32Array.from(t.i), box: { min: lo, max: hi }, approx: [] };
};

/** One element's display data, or null when its kind has no solid ({ why } is then on `meshOf.last`, for the skipped list). */
export function meshOf(B, model, rec, info, O = [0, 0, 0]) {
  const els = model.elements;
  const kind = displayKind(rec);
  if (!kind || !info) return null;
  const floor = elevOf(els, levelIdOf(rec, els));
  const t = new Tris();
  switch (rec.kind) {
    case 'wall': case 'opening': case 'architecture.roof': case 'architecture.stair': case 'column':
      for (const p of B.elementSolid(model, rec, floor)?.pieces || []) loft(t, p.r0, p.r1);
      break;
    case 'slab': case 'ceiling': { const [z0, z1] = plateZ(rec, info, floor); plate(t, rec.outline, z0, z1); break; }
    case 'space': case 'room': plate(t, rec.kind === 'space' ? (rec.bounds?.outline || []) : rec.outline, floor + 1, floor + 13); break;
    default: return null;
  }
  const meta = { id: rec.id, guid: info.guid, ifc: info.ifc, kind, real: true, name: info.name, type: info.type, tag: info.tag, level: info.level, trade: kind };
  const out = finishMesh(t, meta, O);
  if (!out) return null;
  // a wall with a rating carries its triangles before its doors and windows are cut (TAKEOFF's Rated Walls), as display.js does
  if (rec.kind === 'wall' && info.fire) {
    if (info.fire.rated === false) out.rated = { text: String(info.fire.text ?? ''), minutes: 0, rated: false };
    else {
      const w = new Tris();
      for (const p of B.elementSolid({ ...model, elements: { [rec.id]: rec } }, rec, floor)?.pieces || []) loft(w, p.r0, p.r1);
      if (w.i.length) {
        const q = new Float32Array(w.p.length);
        for (let k = 0; k < w.p.length; k += 3) for (let j = 0; j < 3; j++) q[k + j] = w.p[k + j] / MM_PER_IN - O[j];
        out.rated = { text: info.fire.text, minutes: info.fire.minutes, kind: info.fire.kind, known: info.fire.known, uncut: { positions: q, indices: Uint32Array.from(w.i) } };
      }
    }
  }
  return out;
}

export function neighboursOf(B, elements, id) {
  const j = elements[id] ? B.lineJoinsOf(elements, id) : null;
  return j ? [...new Set(j.cleanups.flatMap((c) => c.with))] : [];
}

// ───────────────────────── plan ─────────────────────────
const arcSteps = (sweep) => Math.max(2, Math.ceil(Math.abs(sweep) / 11.25));
function arcPts(g) {
  const n = arcSteps(g.sweepDeg), out = [];
  for (let i = 0; i <= n; i++) { const a = ((g.startDeg + (g.sweepDeg * i) / n) * Math.PI) / 180; out.push({ x: g.center.x + g.radiusMm * Math.cos(a), y: g.center.y + g.radiusMm * Math.sin(a) }); }
  return out;
}
const rectPts = (c, s) => [{ x: c.x - s.x / 2, y: c.y - s.y / 2 }, { x: c.x + s.x / 2, y: c.y - s.y / 2 }, { x: c.x + s.x / 2, y: c.y + s.y / 2 }, { x: c.x - s.x / 2, y: c.y + s.y / 2 }];

/** The engine's plan graphics (mm) of a record, else our own lines for the kinds it draws none of; null when the record has no plan form. */
export function planOf(B, model, rec, ctx) {
  if (!rec) return null;
  let g = B.planGraphicsOf(rec, ctx);
  if (!g) {
    switch (rec.kind) {
      case 'slab': g = [{ form: 'polyline', points: rec.outline, closed: true, pen: 'thin', layer: 'floor' }]; break;
      case 'ceiling': g = [{ form: 'polyline', points: rec.outline, closed: true, pen: 'thin', layer: 'ceiling' }]; break;
      case 'space': g = rec.bounds?.outline ? [{ form: 'polyline', points: rec.bounds.outline, closed: true, pen: 'thin', layer: 'room' }] : null; break;
      case 'room': g = [{ form: 'polyline', points: rec.outline, closed: true, pen: 'thin', layer: 'room' }]; break;
      case 'grid': g = [{ form: 'line', a: rec.start, b: rec.end, pen: 'grid', layer: 'grid' }]; break;
      case 'column': g = rec.position && rec.size ? [{ form: 'polyline', points: rectPts(rec.position, rec.size), closed: true, pen: 'cut', layer: 'column' }] : null; break;
      default: g = null;
    }
  }
  return g;
}

/** Plan graphics (mm) as drawable primitives in inches from the origin: line { pts: [[x, y], [x, y]] }, poly { pts, closed }, text { at, text, rotDeg, anchor }. */
export function toPlanPrims(graphics, O = [0, 0, 0]) {
  const P = (p) => [p.x / MM_PER_IN - O[0], p.y / MM_PER_IN - O[1]];
  const out = [];
  for (const g of graphics || []) {
    const extra = g.layer ? { layer: g.layer } : {};
    switch (g.form) {
      case 'line': out.push({ k: 'line', pen: g.pen, pts: [P(g.a), P(g.b)], ...extra }); break;
      case 'polyline': out.push({ k: 'poly', pen: g.pen, pts: g.points.map(P), closed: !!g.closed, ...extra }); break;
      case 'arc': out.push({ k: 'poly', pen: g.pen, pts: arcPts(g).map(P), closed: false, arc: true, ...extra }); break;
      case 'rect': out.push({ k: 'poly', pen: g.pen, pts: rectPts(g.center, g.size).map(P), closed: true, ...extra }); break;
      case 'text': case 'tag_place': out.push({ k: 'text', pen: g.pen || 'thin', at: P(g.at), text: String(g.text ?? ''), rotDeg: g.rotationDeg || 0, anchor: g.anchor || 'middle', tag: g.form === 'tag_place', ...extra }); break;
      default: break;
    }
  }
  return out;
}

/** A wall's solid pieces as poche pieces: [{ ring: [[x, y] mm], z0, z1 }] (absolute mm); empty for another kind. */
export function wallPieces(B, model, rec) {
  if (rec?.kind !== 'wall') return [];
  const floor = elevOf(model.elements, levelIdOf(rec, model.elements));
  const out = [];
  for (const p of B.elementSolid(model, rec, floor)?.pieces || []) {
    const z0 = Math.min(...p.r0.map((q) => q.z)), z1 = Math.max(...p.r1.map((q) => q.z));
    out.push({ ring: p.r0.map((q) => [q.x, q.y]), z0, z1 });
  }
  return out;
}

/** What must be made again after a change: the touched elements, the walls joined to them (before and after), the doors and windows
 *  hosted in a touched wall and the wall of a touched door. { ids: Set, full } — full: a level moved, so everything that stands on it. */
export function touchedIds(B, prev, next, changed, removed) {
  const ids = new Set([...changed, ...removed]);
  const pe = prev?.elements || {}, ne = next.elements;
  let host = null;
  const hosted = (id) => {
    if (!host) { host = new Map(); for (const r of Object.values(ne)) if (r.kind === 'opening') { if (!host.has(r.hostId)) host.set(r.hostId, []); host.get(r.hostId).push(r.id); } }
    return host.get(id) || [];
  };
  for (const id of [...ids]) {
    const rec = ne[id] || pe[id];
    if (!rec) continue;
    if (rec.kind === 'level') return { ids, full: true };
    if (rec.kind === 'wall') {
      for (const n of neighboursOf(B, ne, id)) ids.add(n);
      for (const n of neighboursOf(B, pe, id)) if (ne[n]) ids.add(n);
      for (const o of hosted(id)) ids.add(o);
    } else if (rec.kind === 'opening' && (ne[rec.hostId] || pe[rec.hostId])) ids.add(rec.hostId);
  }
  return { ids, full: false };
}
