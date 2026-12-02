// What BUILDING draws (0.105.0): the display data of a building, in inches, in the form TAKEOFF's models use
// (src/takeoff/clash.js prepareModel / packModel / unpackModel / elementAt / elementGeometry: one geometry and one bounding
// volume hierarchy per category, so a pick is a raycast and a click finds its element). Pure (Node-tested); the worker
// (worker.js) calls it off the UI thread and hands the packed arrays over.
//
//   meshesOf(building, shapes, engine) -> { elements, origin, storeys, unit, schema, skipped, warnings }
//       elements: [{ id (the building's), guid, ifc, kind, real, name, type, tag, level (level id), trade (the category:
//       'wall' 'door' 'window' 'floor' 'ceiling' 'roof' 'stair' 'column' 'beam' 'room', or 'shape:<IfcClass>' for a shape:
//       one geometry per class, so a class has one eye), positions (Float32, inches from origin), indices, box ({min, max}
//       inches, absolute), approx }]
//   prepareDisplay(building, shapes, engine) -> prepared (clash.js's: trades, elements, origin ...)  [tests, small files]
//   packDisplay(...) -> { data, transfer }  [the worker]
//   categoriesOf(prepared) -> [{ trade, kind, label, count, shape }]  what the browser's folders list
//   KIND_COLORS, tradeLabel(trade)
//
// How each real kind is drawn (the file's elements as the engine holds them, never the source file):
//   wall, door, window (and a roof or stair the engine builds): the engine's own solid (elementSolid: a wall with a door in it is
//   pieces round the opening; a door is frame, leaf and glass), world mm from the level;
//   floor, ceiling, roof deck, beam, column: the element's own extruded body kept in the side table (info.body: a base ring and
//   the way it is pushed; a ring that is not convex is triangulated);
//   room: a thin plate on its floor from its outline (the room is a place, not a solid: a floor-to-ceiling box would hide
//   everything in 3D);
//   a grid line has no solid: it is drawn by the page (building.elements, kind 'grid').
// Not guessed: an element with no body is left out of the geometry (and listed in `skipped`), never drawn as a box.
import { ShapeUtils, Vector2 } from 'three';
import { prepareModel, packModel } from '../takeoff/clash.js';
import { KIND_LABEL, MM_PER_IN } from './read.js';

export const KIND_COLORS = Object.freeze({ wall: 0xd9d4c8, door: 0x9b6b3d, window: 0x7fb7d8, floor: 0xb9b3a6, ceiling: 0xe8e4da, roof: 0x8a8f96, stair: 0xa08f7b, column: 0x9c8b77, beam: 0x7f8a99, room: 0x6fae8c, shape: 0xa79fc0 });
export const tradeLabel = (trade) => (trade.startsWith('shape:') ? trade.slice(6).replace(/^Ifc/, '').replace(/([a-z])([A-Z])/g, '$1 $2') : (KIND_LABEL[trade] || trade));

export class Tris {
  constructor() { this.p = []; this.i = []; }
  v(x, y, z) { this.p.push(x, y, z); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
}
/** A loft between two rings of the same length (the engine's pieces): sides as quads, the ends fanned (rings are convex). */
export function loft(t, r0, r1) {
  const n = r0.length;
  if (n < 3 || r1.length !== n) return;
  const a = r0.map((q) => t.v(q.x, q.y, q.z)), b = r1.map((q) => t.v(q.x, q.y, q.z));
  for (let k = 0; k < n; k++) { const k2 = (k + 1) % n; t.tri(a[k], a[k2], b[k2]); t.tri(a[k], b[k2], b[k]); }
  for (let k = 1; k + 1 < n; k++) { t.tri(a[0], a[k + 1], a[k]); t.tri(b[0], b[k], b[k + 1]); }
}
/** An outline (any simple polygon) as triangles of its own points: indices into `ring`. */
function capFaces(ring) {
  const n = ring.length;
  let nx = 0, ny = 0, nz = 0;
  for (let k = 0; k < n; k++) { const p = ring[k], q = ring[(k + 1) % n]; nx += (p.y - q.y) * (p.z + q.z); ny += (p.z - q.z) * (p.x + q.x); nz += (p.x - q.x) * (p.y + q.y); }
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  const flat = ring.map((q) => (az >= ax && az >= ay ? new Vector2(q.x, q.y) : ay >= ax ? new Vector2(q.x, q.z) : new Vector2(q.y, q.z)));
  let faces = [];
  try { faces = ShapeUtils.triangulateShape(flat, []); } catch { faces = []; }
  if (!faces.length) for (let k = 1; k + 1 < n; k++) faces.push([0, k, k + 1]);
  return faces;
}
/** A ring pushed along a vector: sides and both caps. base: [[x, y, z]] mm; along: [x, y, z]. */
export function extrusion(t, base, along) {
  const ring = base.map((q) => ({ x: q[0], y: q[1], z: q[2] }));
  // a closing point repeated at the end is dropped
  if (ring.length > 3) { const f = ring[0], l = ring[ring.length - 1]; if (Math.hypot(f.x - l.x, f.y - l.y, f.z - l.z) < 0.5) ring.pop(); }
  const n = ring.length;
  if (n < 3) return;
  const a = ring.map((q) => t.v(q.x, q.y, q.z)), b = ring.map((q) => t.v(q.x + along[0], q.y + along[1], q.z + along[2]));
  for (let k = 0; k < n; k++) { const k2 = (k + 1) % n; t.tri(a[k], a[k2], b[k2]); t.tri(a[k], b[k2], b[k]); }
  for (const [x, y, z] of capFaces(ring)) { t.tri(a[x], a[z], a[y]); t.tri(b[x], b[y], b[z]); }
}
/** A flat plate over a plan outline from z0 to z1 (mm). */
export function plate(t, outline, z0, z1) {
  extrusion(t, outline.map((q) => [q.x, q.y, z0]), [0, 0, z1 - z0]);
}

/** The display elements of a building (see the header). `engine` is the loaded engine (engine.js). */
export function meshesOf(building, shapes, B) {
  const elements = [], skipped = {}, warnings = [];
  const model = { modelId: 'building', revision: 1, elements: building.elements, connections: [], settings: B.DEFAULT_SETTINGS };
  const levelElev = new Map(building.levels.map((l) => [l.id, l.elevationMm]));
  const O = building.origin;
  const finish = (t, meta) => {
    const n = t.p.length / 3;
    if (!n || !t.i.length) { skipped[meta.ifc] = (skipped[meta.ifc] || 0) + 1; return; }
    const positions = new Float32Array(t.p.length);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < t.p.length; k += 3) for (let j = 0; j < 3; j++) {
      const inch = t.p[k + j] / MM_PER_IN;
      positions[k + j] = inch - O[j];
      if (inch < lo[j]) lo[j] = inch;
      if (inch > hi[j]) hi[j] = inch;
    }
    elements.push({ ...meta, positions, indices: Uint32Array.from(t.i), box: { min: lo, max: hi }, approx: [] });
  };
  for (const id of building.order) {
    const n = building.info[id];
    if (!n.real || n.kind === 'grid') continue;
    const rec = building.elements[id];
    if (!rec) continue;
    const floor = levelElev.get(n.level) ?? 0;
    const t = new Tris();
    try {
      if (rec.kind === 'wall' || rec.kind === 'opening' || (!n.body && rec.kind !== 'room')) {
        const s = B.elementSolid(model, rec, floor);
        for (const p of s?.pieces || []) loft(t, p.r0, p.r1);
      } else if (rec.kind === 'room') {
        plate(t, rec.outline, floor + 1, floor + 13);
      } else if (n.body) {
        for (const x of n.body) extrusion(t, x.base, x.along);
      }
    } catch (e) { warnings.push(`${n.name || id}: ${e.message}`); }
    // (0.105.0) a wall with a FireRating carries its triangles before its doors and windows are cut (TAKEOFF's Rated Walls: a duct goes
    // through a sleeve in it): the wall alone, in the form ifcmesh.js gives a model's rated wall; a rating that says none: rated false
    let rated = null;
    if (rec.kind === 'wall' && n.fire) {
      if (n.fire.rated === false) rated = { text: String(n.fire.text ?? ''), minutes: 0, rated: false };
      else {
        try {
          const u = new Tris();
          for (const p of B.elementSolid({ ...model, elements: { [id]: rec } }, rec, floor)?.pieces || []) loft(u, p.r0, p.r1);
          if (u.i.length) {
            const q = new Float32Array(u.p.length);
            for (let k = 0; k < u.p.length; k += 3) for (let j = 0; j < 3; j++) q[k + j] = u.p[k + j] / MM_PER_IN - O[j];
            rated = { text: n.fire.text, minutes: n.fire.minutes, kind: n.fire.kind, known: n.fire.known, uncut: { positions: q, indices: Uint32Array.from(u.i) } };
          }
        } catch (e) { warnings.push(`${n.name || id}: ${e.message}`); }
      }
    }
    finish(t, { id, guid: n.guid, ifc: n.ifc, kind: n.kind, real: true, name: n.name, type: n.type, tag: n.tag, level: n.level, trade: n.kind, ...(rated ? { rated } : {}) });
  }
  for (const s of shapes) {
    const n = building.info[s.id];
    if (!n) continue;
    elements.push({ id: s.id, guid: n.guid, ifc: n.ifc, kind: n.kind, real: false, name: n.name, type: n.type, tag: n.tag, level: n.level, trade: n.trade || `shape:${n.ifc}`, positions: s.positions, indices: s.indices, box: s.box, approx: n.approx || [] });
  }
  return { elements, origin: building.origin, storeys: building.levels.map((l) => ({ id: l.id, name: l.name, elev: l.elevationMm / MM_PER_IN })), unit: 'mm', schema: building.schema, skipped, warnings };
}

export const prepareDisplay = (building, shapes, B, opts = {}) => prepareModel(meshesOf(building, shapes, B), { keep: opts.keep !== false });
export const packDisplay = (building, shapes, B) => packModel(prepareModel(meshesOf(building, shapes, B), { keep: false }));

/** The categories of a prepared display, in the browser's order: real kinds first, then one per shape class. */
export function categoriesOf(prepared) {
  const out = [];
  for (const t of prepared.trades) {
    const shape = t.trade.startsWith('shape:');
    out.push({ trade: t.trade, kind: shape ? 'shape' : t.trade, label: tradeLabel(t.trade), count: t.list.length, shape });
  }
  const rank = (c) => (c.shape ? 1000 : Object.keys(KIND_LABEL).indexOf(c.kind));
  return out.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
}
