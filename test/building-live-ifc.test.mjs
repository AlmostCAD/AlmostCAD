// IFC (0.106.0, B1): a building drawn through Live, written by exportBuildingIfc, read back by the reading step: walls, doors, windows,
// a floor, a room, a ceiling and the fire ratings survive. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLive, newBuilding, loadEngine, readBuilding, exportBuildingIfc } from '../src/building/index.js';

const B = await loadEngine();
const SQ = [[0, 0], [6000, 0], [6000, 4000], [0, 4000]].map(([x, y]) => ({ x, y }));

test('draw, export, read back: walls, doors, rooms, ceilings and fire ratings', async () => {
  const b = await newBuilding({ engine: B });
  const live = await createLive({ building: b, engine: B });
  const [L1, L2] = b.levels.map((l) => l.id);
  const p = live.newPrefix();
  const must = (r) => { assert.ok(r.ok, r.message); return r; };
  must(await live.run({ type: 'create_elements', idPrefix: p, kind: 'wall', levelId: L1, points: SQ, closed: true, typeId: 'ac.type.wall_2hr', topLevelId: L2 }));
  must(await live.run({ type: 'create_hosted', elementId: live.newId(), kind: 'opening', openingType: 'door', hostId: `${p}-1`, s: 1500, side: 1, typeId: 'ac.type.door_3070', mark: '101' }));
  must(await live.run({ type: 'create_hosted', elementId: live.newId(), kind: 'opening', openingType: 'window', hostId: `${p}-2`, s: 2000, side: 1, typeId: 'ac.type.window_3040' }));
  must(await live.run({ type: 'place_space_in_walls', spaceId: live.newId(), levelId: L1, seed: { x: 3000, y: 2000 }, number: '101', name: 'Office' }));
  must(await live.run({ type: 'create_ceiling', ceilings: [{ ceilingId: live.newId(), levelId: L1, outline: SQ, heightMm: 2743, typeId: 'ac.type.ceiling_2x2' }] }));
  must(await live.run({ type: 'create_element', elementId: live.newId(), kind: 'slab', levelId: L1, placement: { kind: 'area', outline: SQ }, typeId: 'ac.type.floor_slab_4' }));

  const out = exportBuildingIfc(live, { project: { id: '0b7f4c52-6a1e-4d2b-9a43-5d2f0c9e7a11', name: 'T', number: '1' }, timeStamp: '2026-11-04T00:00:00' });
  assert.match(out.text, /^ISO-10303-21/);
  assert.equal(out.report.ceilings, 1);
  assert.equal(out.report.shapesLeftOut, 0);
  assert.doesNotMatch(out.text, /mutiny/i, 'nothing a person reads carries the engine\'s name');

  const rb = (await readBuilding(out.text, { name: 'rt', engine: B, shapes: false })).building;
  const real = Object.fromEntries(rb.report.kinds.map((k) => [k.kind, k.real]));
  assert.deepEqual(real, { wall: 4, door: 1, window: 1, floor: 1, ceiling: 1, room: 1 });
  const info = Object.values(rb.info);
  const walls = info.filter((n) => n.kind === 'wall');
  assert.ok(walls.every((n) => n.fire && n.fire.minutes === 120), 'the 2-HR rating comes back on every wall');
  const room = info.find((n) => n.kind === 'room');
  assert.equal(room.number, '101');
  assert.equal(room.roomName, 'Office');
  assert.equal(room.ceilingFrom, 'ceiling');
  assert.equal(room.ceilingMm, 2743);
  assert.equal(info.find((n) => n.kind === 'door').mark, '101');
});
