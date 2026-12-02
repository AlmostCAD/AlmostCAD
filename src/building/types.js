// BUILDING's starter types (0.106.0): src/building/types.json is written in shop words (inches, names); this turns it into
// what the engine takes. Pure (Node-tested).
//
//   TYPE_NOTE                       the header's words (a building's Types window shows them): "defaults the person changes"
//   starterTypes(B?) -> [Starter]   every starter, in the file's order:
//        { id, group: 'walls'|'doors'|'windows'|'floors'|'ceilings'|'roofs'|'stairs', kind: 'wall'|'door'|'window'|'floor'|'ceiling'|'roof'|'stair',
//          name, record (true: the engine keeps it as an element type; false: roof and stair, which it cannot type — they are
//          presets B2 reads), forKinds (the engine's), values (the engine's), size: { thicknessMm?, widthMm?, heightMm?, sillMm? },
//          fire: '1 HR' | null }
//   typeCommands(existingIds?) -> [create_element_type command]   for the starters a model does not have yet
//   sizeOfType(typeRecord) -> { thicknessMm?, widthMm?, heightMm?, sillMm? }   what a type says it is drawn at (our keys, else the wall's
//        architecture.total_thickness); {} for a type with no size
//   TYPE_KEYS                       the value keys the starters use
import raw from './types.json' with { type: 'json' };

const MM = 25.4;
const mm = (inch) => Math.round(inch * MM * 100) / 100;
export const TYPE_NOTE = raw.about;
export const TYPE_KEYS = Object.freeze({ thickness: 'almost.thickness_mm', width: 'almost.width_mm', height: 'almost.height_mm', sill: 'almost.sill_mm', wallThickness: 'architecture.total_thickness', fire: 'arch.fire_resistance', doorOperation: 'architecture.door_operation' });

/** The engine's keys come from the engine (the page and the tests pass it); the strings here are the ones the pack fixes. */
export function starterTypes(B = null) {
  const fireKey = B?.FIRE_RESISTANCE_KEY || TYPE_KEYS.fire;
  const opKey = B?.DOOR_OPERATION_KEY || TYPE_KEYS.doorOperation;
  const out = [];
  for (const w of raw.walls) {
    const t = mm(w.thicknessIn);
    out.push({ id: w.id, group: 'walls', kind: 'wall', name: w.name, record: true, forKinds: ['wall'], size: { thicknessMm: t }, fire: w.fire || null,
      values: { [TYPE_KEYS.wallThickness]: t, [TYPE_KEYS.thickness]: t, 'architecture.is_external': !!w.external, 'architecture.wall_function': w.function, ...(w.fire ? { [fireKey]: w.fire } : {}) } });
  }
  for (const d of raw.doors) {
    out.push({ id: d.id, group: 'doors', kind: 'door', name: d.name, record: true, forKinds: ['opening'], size: { widthMm: mm(d.widthIn), heightMm: mm(d.heightIn) }, fire: null,
      values: { [TYPE_KEYS.width]: mm(d.widthIn), [TYPE_KEYS.height]: mm(d.heightIn), [opKey]: d.operation } });
  }
  for (const w of raw.windows) {
    out.push({ id: w.id, group: 'windows', kind: 'window', name: w.name, record: true, forKinds: ['opening'], size: { widthMm: mm(w.widthIn), heightMm: mm(w.heightIn), sillMm: mm(w.sillIn) }, fire: null,
      values: { [TYPE_KEYS.width]: mm(w.widthIn), [TYPE_KEYS.height]: mm(w.heightIn), [TYPE_KEYS.sill]: mm(w.sillIn) } });
  }
  for (const f of raw.floors) out.push({ id: f.id, group: 'floors', kind: 'floor', name: f.name, record: true, forKinds: ['slab'], size: { thicknessMm: mm(f.thicknessIn) }, fire: null, values: { [TYPE_KEYS.thickness]: mm(f.thicknessIn) } });
  for (const c of raw.ceilings) out.push({ id: c.id, group: 'ceilings', kind: 'ceiling', name: c.name, record: true, forKinds: ['ceiling'], size: { thicknessMm: mm(c.thicknessIn) }, fire: null, values: { [TYPE_KEYS.thickness]: mm(c.thicknessIn) } });
  for (const r of raw.roofs) out.push({ id: r.id, group: 'roofs', kind: 'roof', name: r.name, record: false, forKinds: [], size: { thicknessMm: mm(r.thicknessIn) }, fire: null, values: {} });
  for (const s of raw.stairs) out.push({ id: s.id, group: 'stairs', kind: 'stair', name: s.name, record: false, forKinds: [], size: { widthMm: mm(s.widthIn) }, fire: null, values: {} });
  return out;
}

/** create_element_type commands for the starters that are records and are not in the model yet. */
export function typeCommands(B = null, have = new Set()) {
  return starterTypes(B).filter((t) => t.record && !have.has(t.id)).map((t) => ({ type: 'create_element_type', typeId: t.id, name: t.name, forKinds: t.forKinds, values: t.values }));
}

export function sizeOfType(rec) {
  const v = rec?.values || {};
  const num = (k) => (typeof v[k] === 'number' && v[k] > 0 ? v[k] : undefined);
  const out = {};
  const t = num(TYPE_KEYS.thickness) ?? num(TYPE_KEYS.wallThickness);
  if (t) out.thicknessMm = t;
  if (num(TYPE_KEYS.width)) out.widthMm = num(TYPE_KEYS.width);
  if (num(TYPE_KEYS.height)) out.heightMm = num(TYPE_KEYS.height);
  if (typeof v[TYPE_KEYS.sill] === 'number' && v[TYPE_KEYS.sill] >= 0) out.sillMm = v[TYPE_KEYS.sill];
  return out;
}
