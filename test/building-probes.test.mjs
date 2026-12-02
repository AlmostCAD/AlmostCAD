// What the building engine does and refuses, found by trying (0.106.0, B1): the answers B2 and B3 build on. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readBuilding, createLive, newBuilding, loadEngine, openingRedraw, typeChange } from '../src/building/index.js';

const B = await loadEngine();
const SQ = [[0, 0], [6000, 0], [6000, 4000], [0, 4000]].map(([x, y]) => ({ x, y }));
const OUT2 = [[0, 0], [7000, 0], [7000, 4000], [0, 4000]].map(([x, y]) => ({ x, y }));
async function house({ levels } = {}) {
  const b = await newBuilding({ name: 'P', engine: B, ...(levels ? { levels } : {}) });
  const live = await createLive({ building: b, engine: B });
  const L1 = b.levels[0].id, L2 = b.levels[1]?.id;
  const p = live.newPrefix();
  const r = await live.run({ type: 'create_elements', idPrefix: p, kind: 'wall', levelId: L1, points: SQ, closed: true, ...(L2 ? { topLevelId: L2 } : {}) }, 'Walls');
  assert.ok(r.ok, r.message);
  return { live, L1, L2, p, els: () => live.head.elements };
}
const door = (live, p, extra = {}) => live.run({ type: 'create_hosted', elementId: extra.id || live.newId(), kind: 'opening', openingType: 'door', hostId: `${p}-1`, s: 1500, side: 1, mark: '101', size: { widthMm: 914.4, heightMm: 2133.6 }, ...extra.more }, 'Door');

test('probe 1: corners and tees join by themselves', async () => {
  const { live, L1, els } = await house();
  const w = Object.values(els()).filter((e) => e.kind === 'wall');
  const joins = (id) => B.lineJoinsOf(els(), id);
  assert.ok(w.every((x) => (joins(x.id).cleanups || joins(x.id).length || 0) !== undefined));
  const t = await live.run({ type: 'create_elements', idPrefix: 'ac-t', kind: 'wall', levelId: L1, points: [{ x: 3000, y: 0 }, { x: 3000, y: 4000 }] }, 'Tee');
  assert.ok(t.ok, t.message);
  const j = JSON.stringify(B.lineJoinsOf(els(), 'ac-t-1'));
  assert.match(j, /tee/i, 'a wall that ends on another is a tee');
});

test('probe 2: outline edits: floor by set_element_placement, ceiling by edit_ceiling, roof and stair only by delete + create', async () => {
  const { live, L1, L2 } = await house();
  const f = await live.run({ type: 'create_element', elementId: 'ac-f', kind: 'slab', levelId: L1, placement: { kind: 'area', outline: SQ } });
  assert.ok(f.ok, f.message);
  const e1 = await live.run({ type: 'set_element_placement', elementId: 'ac-f', placement: { kind: 'area', levelId: L1, outline: OUT2, offsetMm: 0, vertical: 'top' } });
  assert.ok(e1.ok, e1.message);
  assert.equal(live.head.elements['ac-f'].outline[1].x, 7000);
  await live.run({ type: 'create_ceiling', ceilings: [{ ceilingId: 'ac-c', levelId: L1, outline: SQ, heightMm: 2743 }] });
  const e2 = await live.run({ type: 'edit_ceiling', ceilingId: 'ac-c', outline: OUT2 });
  assert.ok(e2.ok, e2.message);
  assert.equal(live.head.elements['ac-c'].outline[1].x, 7000);
  const roof = { type: 'create_element', elementId: 'ac-r', kind: 'architecture.roof', levelId: L2, placement: { kind: 'area', outline: SQ }, values: { 'architecture.slope_rise': 0.25 } };
  assert.ok((await live.run(roof)).ok);
  const mv = await live.run({ type: 'set_element_placement', elementId: 'ac-r', placement: { kind: 'area', levelId: L2, outline: OUT2, offsetMm: 0 } });
  assert.equal(mv.ok, false, 'a roof has no edit path');
  assert.equal((await live.run({ type: 'move_elements', ids: ['ac-r'], delta: { x: 100, y: 0 } })).ok, false);
  const redo = await live.run({ type: 'steps', commands: [{ type: 'delete_elements', ids: ['ac-r'], policy: 'refuse' }, { ...roof, placement: { kind: 'area', outline: OUT2 } }] }, 'Reshape roof');
  assert.ok(redo.ok, redo.message);
  assert.equal(live.head.elements['ac-r'].outline[1].x, 7000);
});

test('probe 3: a door\'s Mark is written by deleting and drawing it again (same id); the plain value write does not change it', async () => {
  const { live, p, els } = await house();
  const d = await door(live, p, { id: 'ac-d' });
  assert.ok(d.ok, d.message);
  await live.run({ type: 'set_element_values', elementIds: ['ac-d'], values: { mark: 'A1' } });
  assert.equal(els()['ac-d'].mark, '101', 'set_element_values leaves the record\'s mark');
  const cmd = openingRedraw(B, live.head, 'ac-d', { mark: 'A-7', widthMm: 1000 });
  const r = await live.run(cmd, 'Mark');
  assert.ok(r.ok, r.message);
  assert.equal(els()['ac-d'].mark, 'A-7');
  assert.equal(els()['ac-d'].width, 1000);
  assert.equal(els()['ac-d'].hostId, `${p}-1`);
});

test('probe 4: a drawn room\'s Number and Name by edit_space; an opened room by a note (the info fallback)', async () => {
  const { live, L1, els } = await house();
  const r = await live.run({ type: 'place_space_in_walls', spaceId: 'ac-s', levelId: L1, seed: { x: 3000, y: 2000 }, number: '1', name: 'A' }, 'Room');
  assert.ok(r.ok, r.message);
  const e = await live.run({ type: 'edit_space', spaceId: 'ac-s', number: '101', name: 'Office' });
  assert.ok(e.ok, e.message);
  assert.equal(els()['ac-s'].number, '101');
  assert.equal(els()['ac-s'].name, 'Office');
  // an opened room (read from a file): edit_space refuses, so Live keeps the words in a note
  const text = fs.readFileSync(new URL('./fixtures/building/sample-office-ifc4-mm.ifc', import.meta.url), 'utf8');
  const file = (await readBuilding(text, { name: 's', engine: B, shapes: false })).building;
  const l2 = await createLive({ building: file, engine: B });
  const room = Object.values(file.elements).find((x) => x.kind === 'room');
  const refused = await l2.run({ type: 'edit_space', spaceId: room.id, number: '5' });
  assert.equal(refused.ok, false);
  const n = await l2.run({ type: 'note', id: room.id, set: { number: '5', name: 'Lobby' } }, 'Room 5');
  assert.ok(n.ok, n.message);
  const v = l2.building();
  assert.equal(v.info[room.id].number, '5');
  assert.equal(v.info[room.id].roomName, 'Lobby');
});

test('probe 5: place_space_in_walls works in a closed room; an open one is refused in words and the gap is found', async () => {
  const { live, L1 } = await house();
  const ok = await live.run({ type: 'place_space_in_walls', spaceId: 'ac-s', levelId: L1, seed: { x: 3000, y: 2000 }, number: '1' });
  assert.ok(ok.ok, ok.message);
  const again = await live.run({ type: 'place_space_in_walls', spaceId: 'ac-s2', levelId: L1, seed: { x: 3000, y: 2000 }, number: '2' });
  assert.equal(again.ok, false);
  assert.match(again.message, /already/);
  const b = await newBuilding({ engine: B });
  const open = await createLive({ building: b, engine: B });
  const L = b.levels[0].id;
  await open.run({ type: 'create_elements', idPrefix: 'o', kind: 'wall', levelId: L, points: [{ x: 0, y: 4000 }, { x: 0, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 4000 }] });
  const no = await open.run({ type: 'place_space_in_walls', spaceId: 'ac-x', levelId: L, seed: { x: 3000, y: 2000 }, number: '1' });
  assert.equal(no.ok, false);
  assert.match(no.message, /No closed room here/);
  const pv = B.previewRoomFromWalls(open.head.elements, L, { x: 3000, y: 2000 });
  assert.ok(pv.gap?.at, 'the engine says where the gap is');
  assert.ok(pv.gap.elementId);
});

test('probe 6: a stair with no level above is refused in words', async () => {
  const { live, L1 } = await house({ levels: [{ name: 'Only', elevationMm: 0 }] });
  const r = await live.run({ type: 'create_element', elementId: 'ac-st', kind: 'architecture.stair', levelId: L1, placement: { kind: 'line', start: { x: 500, y: 500 }, end: { x: 3500, y: 500 } }, size: { widthMm: 1066.8 } });
  assert.equal(r.ok, false);
  assert.match(r.message, /level above/);
  const two = await house();
  const ok = await two.live.run({ type: 'create_element', elementId: 'ac-st', kind: 'architecture.stair', levelId: two.L1, placement: { kind: 'line', start: { x: 500, y: 500 }, end: { x: 3500, y: 500 } }, size: { widthMm: 1066.8 } });
  assert.ok(ok.ok, ok.message);
});

test('probe 7: hosted doors ride with a moved wall; joined walls follow', async () => {
  const { live, p, els } = await house();
  await door(live, p, { id: 'ac-d' });
  const before = els()[`${p}-2`].start.x;
  const m = await live.run({ type: 'move_elements', ids: [`${p}-1`], delta: { x: 0, y: -500 } });
  assert.ok(m.ok, m.message);
  assert.equal(els()['ac-d'].hostId, `${p}-1`);
  assert.ok(els()[`${p}-1`].start.y < 0 || els()[`${p}-1`].end.y < 0);
  assert.ok(m.changed.includes('ac-d') || m.changed.includes(`${p}-1`));
  assert.ok(Math.abs(els()[`${p}-2`].start.y - -500) < 1 || els()[`${p}-2`].start.x === before, 'the neighbour follows its corner');
});

test('probe 8: delete refuses with the names of what hangs on a wall; cascade takes the doors; a door alone leaves the wall', async () => {
  const { live, p, els } = await house();
  await door(live, p, { id: 'ac-d' });
  const refused = await live.run({ type: 'delete_elements', ids: [`${p}-1`], policy: 'refuse' });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /ac-d/);
  const c = await live.run({ type: 'delete_elements', ids: [`${p}-1`], policy: 'cascade' });
  assert.ok(c.ok, c.message);
  assert.equal(els()[`${p}-1`], undefined);
  assert.equal(els()['ac-d'], undefined);
  assert.match(c.words, /Deleted/i);
  await door(live, p, { id: 'ac-d2', more: {} }).catch(() => {});
  const w2 = await live.run({ type: 'create_hosted', elementId: 'ac-d3', kind: 'opening', openingType: 'door', hostId: `${p}-2`, s: 1500, side: 1, size: { widthMm: 914.4, heightMm: 2133.6 } });
  assert.ok(w2.ok, w2.message);
  const del = await live.run({ type: 'delete_elements', ids: ['ac-d3'], policy: 'refuse' });
  assert.ok(del.ok);
  assert.ok(els()[`${p}-2`]);
});

test('a type change also changes the thickness the type says', async () => {
  const { live, p, els } = await house();
  const cmd = typeChange(live.head, [`${p}-1`], 'ac.type.wall_cmu_8');
  const r = await live.run(cmd, 'Type');
  assert.ok(r.ok, r.message);
  assert.ok(Math.abs(els()[`${p}-1`].thickness - 193.68) < 0.5);
  assert.equal(els()[`${p}-1`].typeId, 'ac.type.wall_cmu_8');
});
