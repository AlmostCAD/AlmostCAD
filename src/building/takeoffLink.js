// TAKEOFF uses the building (0.105.0, part B3): the rooms' real edges and each room's ceiling height go into a takeoff's rooms,
// and the building's walls, doors, floors and frame stand in TAKEOFF's Models folder as one more model (its prepared form is
// Load Model's: architecture and structure, a wall's FireRating on its `rated`). Pure (Node-tested): the screens that call it are
// src/takeoff/models.js (the Building row), src/building/ui.js (Use Rooms in Takeoff) and src/takeoff/modify.js (Heights).
//
//   takeoffForm(prepared) -> a prepared model (clash.js) whose trades are TAKEOFF's, the way Load Model sorts an IFC (ifcmesh.js
//       tradeOf, by the element's IFC class): wall, door, window and ceiling are architecture; floor (IfcSlab), roof, stair, column
//       and beam are structure (hanger rods find the structure above through that trade, Clash Check groups by it); a shape by its
//       IFC class; a room is no solid and is left out of the trades. Geometry and hierarchies are the building's own, never copied.
//   roomsForTakeoff(building, levelId, { matrix, extent, reach }) -> { rooms: [{ number, name, poly (the takeoff's inches), ceiling
//       (inches above the level's floor, or null), ceilingFrom, area (sq ft) }], left: { noNumber, far }, assumed }
//   levelForTakeoff(building, { elevation, known, name }) -> { level } | { choose: [levels with rooms] } | { why }
//   mergeWords({ total, matched, added, ... }) -> "9 rooms from the building: 7 matched by number, 2 added"
import { tradeOf } from '../takeoff/ifcmesh.js';
import { roomsOf, levelsOf } from './props.js';
import { MM_PER_IN } from './read.js';

const ARCH = new Set(['wall', 'door', 'window', 'ceiling']);
const STRUCT = new Set(['column', 'beam', 'floor', 'roof', 'stair']);   // (as Load Model does an IFC: IfcSlab, a roof deck and stairs are structure)
/** The kinds of ceiling height the building knows (a ceiling over the room, the room's own height): 'next-level' is only assumed. */
export const KNOWN_CEILING = new Set(['ceiling', 'finish-ceiling-height', 'room-height', 'room-body']);

/** The takeoff trade of one building element (a category, or a shape's IFC class). */
export function takeoffTrade(e) {
  if (!e.real) return tradeOf(e.ifc, '', '');
  const byClass = e.ifc ? tradeOf(e.ifc, '', '') : 'other';
  if (byClass === 'architecture' || byClass === 'structure') return byClass;
  if (ARCH.has(e.trade)) return 'architecture';
  if (STRUCT.has(e.trade)) return 'structure';
  return null;   // a room (a place, not a solid), a grid
}

export function takeoffForm(prepared) {
  const elements = prepared.elements.map((e) => ({ ...e, trade: takeoffTrade(e) || e.trade, building: e.trade, storey: e.level }));
  const trades = [];
  prepared.trades.forEach((t) => {
    const first = prepared.elements[t.list[0]];
    const trade = first ? takeoffTrade(first) : null;
    if (!trade) return;
    trades.push({ ...t, trade, source: t.trade });
  });
  return { ...prepared, trades, elements };
}

const centroid = (poly) => {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    a += f; cx += (poly[j][0] + poly[i][0]) * f; cy += (poly[j][1] + poly[i][1]) * f;
  }
  if (Math.abs(a) < 1e-9) return [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];
  return [cx / (3 * a), cy / (3 * a)];
};

export function roomsForTakeoff(building, levelId, { matrix, extent = null, reach = 300 } = {}) {
  const m = matrix || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const O = building.origin || [0, 0, 0];
  const rooms = [], left = { noNumber: 0, far: 0 };
  let assumed = 0;
  for (const r of roomsOf(building, { level: levelId })) {
    const number = String(r.number ?? '').trim();
    if (!number) { left.noNumber++; continue; }
    const poly = r.outline.map((p) => {
      const x = p.x / MM_PER_IN - O[0], y = p.y / MM_PER_IN - O[1];
      return [m[0] * x + m[4] * y + m[12], m[1] * x + m[5] * y + m[13]];
    });
    if (extent) {
      const lo = [Math.min(...poly.map((p) => p[0])), Math.min(...poly.map((p) => p[1]))], hi = [Math.max(...poly.map((p) => p[0])), Math.max(...poly.map((p) => p[1]))];
      if (hi[0] < extent.min[0] - reach || lo[0] > extent.max[0] + reach || hi[1] < extent.min[1] - reach || lo[1] > extent.max[1] + reach) { left.far++; continue; }
    }
    const known = KNOWN_CEILING.has(r.ceilingFrom) && r.ceilingMm > 0;
    if (!known) assumed++;
    rooms.push({ number, name: String(r.name || '').trim(), poly, xy: centroid(poly), ceiling: known ? Math.round((r.ceilingMm / MM_PER_IN) * 16) / 16 : null, ceilingFrom: r.ceilingFrom, area: r.areaSqFt });
  }
  return { rooms, left, assumed };
}

/** Which level of the building a takeoff is on: the one at its Export IFC elevation (when the design says it), else the one it is named for, else the only one with rooms. */
export function levelForTakeoff(building, { elevation = 0, known = false, name = '' } = {}) {
  const withRooms = levelsOf(building).map((l) => ({ ...l, rooms: roomsOf(building, { level: l.id }).length })).filter((l) => l.rooms);
  if (!withRooms.length) return { why: 'The building has no rooms' };
  if (known) { const hit = withRooms.filter((l) => Math.abs(l.elevationIn - elevation) < 6); if (hit.length === 1) return { level: hit[0] }; }
  const n = String(name || '').trim().toLowerCase();
  if (n) { const hit = withRooms.filter((l) => l.name.trim().toLowerCase() === n); if (hit.length === 1) return { level: hit[0] }; }
  if (withRooms.length === 1) return { level: withRooms[0] };
  return { choose: withRooms };
}

const n = (v, one, many = `${one}s`) => `${v.toLocaleString('en-US')} ${v === 1 ? one : many}`;
/** What Use Rooms did, in words: "9 rooms from the building: 7 matched by number, 2 added". */
export function mergeWords({ total, matched, added, left = { noNumber: 0, far: 0 }, assumed = 0, levelName = '' }) {
  const bits = [];
  if (matched) bits.push(`${matched} matched by number`);
  if (added) bits.push(`${added} added`);
  const out = [`${n(total, 'room')} from the building${levelName ? ` (${levelName})` : ''}: ${bits.join(', ') || 'none used'}`];
  if (left.far) out.push(`${n(left.far, 'room')} beyond the takeoff's plan left out`);
  if (left.noNumber) out.push(`${n(left.noNumber, 'room')} with no number left out`);
  if (assumed) out.push(`${n(assumed, 'room')} with no ceiling in the model ${assumed === 1 ? 'keeps' : 'keep'} the job's ceiling`);
  return out.join('; ');
}
