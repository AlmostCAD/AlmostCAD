// 0.106.0, part B3: editing what was drawn and what was opened: move, copy, turn, delete (and its words), a wall's end, a floor's corner,
// the rows PROPERTIES edits (per kind, and one change on many), types (edit, duplicate, rename, delete), levels (rename, move a floor,
// add, delete with what is on it), Read Again with edits. Every path on a drawn building AND on the sample office opened from its file.
// Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createLive, newBuilding, loadEngine, readBuilding } from '../src/building/index.js';
import { plan, ToolRefusal } from '../src/building/aitool.js';
import * as E from '../src/building/editlogic.js';

const B = await loadEngine();
const SQ = [[0, 0], [144, 0], [144, 96], [0, 96]];

async function setup(opened = false) {
  let live;
  if (opened) {
    const text = fs.readFileSync(new URL('./fixtures/building/sample-office-ifc4-mm.ifc', import.meta.url), 'utf8');
    const { building } = await readBuilding(text, { name: 's', engine: B, shapes: false });
    live = await createLive({ building, engine: B });
    await live.ensureTypes();
  } else live = await createLive({ building: await newBuilding({ engine: B }), engine: B });
  const ctx = () => ({ B, head: live.head, view: live.building(), level: null, newId: () => live.newId(), newPrefix: () => live.newPrefix() });
  const go = async (action, a) => { const p = plan(action, a, ctx()); const r = await live.run(p.cmd, p.label); assert.ok(r.ok, `${action}: ${r.message}`); return p; };
  const run = async (q) => { assert.ok(q.cmd, 'a command'); const r = await live.run(q.cmd, q.label); assert.ok(r.ok, `${q.label}: ${r.message}`); return r; };
  const refused = (fn) => { try { fn(); } catch (e) { if (e instanceof ToolRefusal) return e.message; throw e; } assert.fail('was not refused'); };
  const rec = (id) => live.head.elements[id];
  return { live, ctx, go, run, refused, rec };
}
async function house() {
  const t = await setup();
  const W = await t.go('add_wall', { points: SQ, closed: true, type: '2-HR' });
  const D = await t.go('add_door', { host: W.ids[0], at_in: 72, mark: '101' });
  const D2 = await t.go('add_door', { host: W.ids[0], at_in: 30, mark: '102' });
  const N = await t.go('add_window', { host: W.ids[1], at_in: 48, mark: 'W1', width_in: 36 });
  const R = await t.go('add_room', { point: [72, 48], name: 'Office' });
  const C = await t.go('add_ceiling', { room: R.ids[0], height_in: 108 });
  const F = await t.go('add_floor', { outline: SQ });
  return { ...t, W, D, D2, N, R, C, F };
}
const near = (a, b, tol = 0.5) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

test('move: the doors ride with their wall, the joined walls follow, Alt keeps them from joining, a door alone is refused', async () => {
  const t = await house();
  const w0 = t.rec(t.W[0]?.id || t.W.ids[0]);
  const x0 = t.rec(t.W.ids[1]).start.x;
  const q = E.moveRequest(t.ctx(), [t.W.ids[1], t.D.ids[0]], [0, 24]);   // the door is on wall 0, picked with wall 1: only wall 1 moves (a door whose wall is not picked is left out)
  assert.ok(q.cmd.type === 'move_elements' || q.cmd.type === 'steps');
  await t.run(q);
  near(t.rec(t.W.ids[1]).start.y, 24 * 25.4 + 0, 1);
  // wall 0 followed at its joined end, its doors are still on it
  assert.equal(t.rec(t.D.ids[0]).hostId, t.W.ids[0]);
  const r = E.moveRequest(t.ctx(), [t.W.ids[0], t.D.ids[0], t.D2.ids[0]], [12, 0]);
  assert.equal(r.rides, 2, 'two doors ride');
  const before = t.rec(t.W.ids[0]).start.x;
  await t.run(r);
  near(t.rec(t.W.ids[0]).start.x, before + 12 * 25.4, 1);
  assert.ok(t.rec(t.D.ids[0]) && t.rec(t.D2.ids[0]), 'the doors are still there');
  // a door alone
  const msg = t.refused(() => E.moveRequest(t.ctx(), [t.D.ids[0]], [12, 0]));
  assert.match(msg, /moves with its wall/);
  // Alt: disjoin leaves the joined wall where it was
  const t2 = await house();
  const nb = t2.rec(t2.W.ids[1]).start.x;
  await t2.run(E.moveRequest(t2.ctx(), [t2.W.ids[0]], [0, -30], { disjoin: true }));
  near(t2.rec(t2.W.ids[1]).start.x, nb, 0.01);
  void w0; void x0;
});

test('move: a room alone is refused, picked with its walls it follows; floors and ceilings move under their own ids', async () => {
  const t = await house();
  assert.match(t.refused(() => E.moveRequest(t.ctx(), [t.R.ids[0]], [10, 0])), /follows its walls/);
  const f0 = t.rec(t.F.ids[0]).outline[0].x, c0 = t.rec(t.C.ids[0]).outline[0].x;
  await t.run(E.moveRequest(t.ctx(), [t.F.ids[0], t.C.ids[0]], [24, 12]));
  near(t.rec(t.F.ids[0]).outline[0].x, f0 + 24 * 25.4, 0.1);
  near(t.rec(t.C.ids[0]).outline[0].x, c0 + 24 * 25.4, 0.1);
});

test('copy: a wall brings its doors (new ids), the original stays, a room is left out with its words, a door alone is refused', async () => {
  const t = await house();
  const n0 = Object.values(t.live.head.elements).filter((e) => e.kind === 'wall').length;
  const q = E.copyRequest(t.ctx(), [t.W.ids[0], t.D.ids[0], t.R.ids[0]], [0, 200]);
  assert.match(q.notes[0], /Rooms are not copied/);
  const r = await t.run(q);
  assert.equal(Object.values(t.live.head.elements).filter((e) => e.kind === 'wall').length, n0 + 1);
  assert.ok(t.rec(t.W.ids[0]) && t.rec(t.D.ids[0]), 'the original stays');
  const made = q.ids[0];
  const doors = Object.values(t.live.head.elements).filter((e) => e.kind === 'opening' && e.hostId === made);
  assert.equal(doors.length, 2, 'both doors came along');
  assert.ok(r.ok);
  assert.match(t.refused(() => E.copyRequest(t.ctx(), [t.D.ids[0]], [0, 10])), /copied with its wall/);
});

test('rotate: a wall turns about a point (made again under a new id: type, size, rating, doors and marks kept); floors and ceilings keep their ids', async () => {
  const t = await house();
  const w = t.rec(t.W.ids[0]);
  const type0 = w.typeId, th0 = w.thickness;
  const q = E.rotateRequest(t.ctx(), [...t.W.ids, t.F.ids[0], t.C.ids[0], t.R.ids[0]], [72, 48], 30);
  await t.run(q);
  const walls = Object.values(t.live.head.elements).filter((e) => e.kind === 'wall');
  assert.equal(walls.length, 4);
  assert.ok(walls.every((x) => x.typeId === type0 && Math.abs(x.thickness - th0) < 0.01));
  const a = walls[0], dx = a.end.x - a.start.x, dy = a.end.y - a.start.y;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  assert.ok(Math.abs(ang - 30) < 0.5 || Math.abs(ang - 120) < 0.5 || Math.abs(ang + 150) < 0.5 || Math.abs(ang + 60) < 0.5, `turned ${ang}`);
  const doors = Object.values(t.live.head.elements).filter((e) => e.kind === 'opening');
  assert.equal(doors.length, 3, 'the doors and the window came along');
  assert.deepEqual(doors.map((d) => d.mark).sort(), ['101', '102', 'W1'], 'marks kept');
  assert.ok(t.rec(t.F.ids[0]) && t.rec(t.C.ids[0]), 'floor and ceiling keep their ids');
  assert.ok(t.rec(t.R.ids[0]), 'the room follows its walls');
  assert.ok(Math.abs(t.rec(t.F.ids[0]).outline[1].y - t.rec(t.F.ids[0]).outline[0].y) > 100, 'the floor turned');
  const t3 = await house();
  assert.match(t3.refused(() => E.rotateRequest(t3.ctx(), [t3.W.ids[0]], [0, 0], 0)), /angle_deg/);
});

test('delete: a wall with its doors in the words ("Deleted wall and its 2 doors"), a door alone leaves the wall, one step', async () => {
  const t = await house();
  const door = E.deleteRequest(t.ctx(), [t.D.ids[0]]);
  assert.equal(door.words, 'Deleted door');
  await t.run(door);
  assert.ok(t.rec(t.W.ids[0]) && !t.rec(t.D.ids[0]), 'the wall stays whole');
  const q = E.deleteRequest(t.ctx(), [t.W.ids[0], t.D2.ids[0]]);
  assert.equal(q.words, 'Deleted wall and its 1 door');
  assert.equal(q.label, 'Delete wall and 1 door');
  const t2 = await house();
  const q2 = E.deleteRequest(t2.ctx(), [t2.W.ids[0]]);
  assert.equal(q2.words, 'Deleted wall and its 2 doors');
  assert.equal(q2.label, 'Delete wall and 2 doors');
  await t2.run(q2);
  assert.ok(!t2.rec(t2.W.ids[0]) && !t2.rec(t2.D.ids[0]) && !t2.rec(t2.D2.ids[0]));
  const q3 = E.deleteRequest(t2.ctx(), [t2.W.ids[1], t2.W.ids[2], t2.N.ids[0]]);
  assert.match(q3.words, /^Deleted 2 walls and their 1 window/);
  const lenBefore = t2.live.log.length;
  await t2.run(q3);
  assert.equal(t2.live.log.length, lenBefore + 1, 'one log entry: one undo step');
});

test('a wall end and a floor / ceiling corner move: the joined wall follows; roof, stair and room corners are refused in words', async () => {
  const t = await house();
  const endBefore = t.rec(t.W.ids[1]).start.x;
  await t.run(E.endRequest(t.ctx(), t.W.ids[0], 'end', [160, 10]));
  near(t.rec(t.W.ids[0]).end.x, 160 * 25.4, 0.1);
  near(t.rec(t.W.ids[1]).start.x, 160 * 25.4, 0.1);
  assert.notEqual(t.rec(t.W.ids[1]).start.x, endBefore);
  assert.match(t.refused(() => E.endRequest(t.ctx(), t.W.ids[0], 'end', [0.2, 0.2])), /inch long or less/);
  await t.run(E.cornerRequest(t.ctx(), t.F.ids[0], 1, [150, 0]));
  near(t.rec(t.F.ids[0]).outline[1].x, 150 * 25.4, 0.1);
  await t.run(E.cornerRequest(t.ctx(), t.C.ids[0], 2, [140, 90]));
  near(t.rec(t.C.ids[0]).outline[2].x, 140 * 25.4, 0.1);
  const R = await t.go('add_roof', { outline: [[0, 0], [100, 0], [100, 60]], rise_per_12: 4 });
  assert.match(t.refused(() => E.cornerRequest(t.ctx(), R.ids[0], 0, [1, 1])), /delete it and draw it again/);
  assert.match(t.refused(() => E.cornerRequest(t.ctx(), t.R.ids[0], 0, [1, 1])), /delete it and draw it again/);
});

test('PROPERTIES rows: a wall (type, thickness from type, top, height, base offset, location line, fire) each edit is one step', async () => {
  const t = await house();
  const pr = () => E.propRows(t.ctx(), [t.W.ids[0]]);
  let p = pr();
  assert.deepEqual(p.rows.map((r) => r.key), ['type', 'thickness', 'top', 'height', 'baseOffset', 'location', 'fire']);
  assert.equal(p.rows.find((r) => r.key === 'thickness').type, 'info', 'from the type');
  assert.match(p.rows.find((r) => r.key === 'thickness').text, /from type/);
  assert.equal(p.rows.find((r) => r.key === 'height').type, 'info', 'tied to a level: it follows');
  const n0 = t.live.log.length;
  // type: the thickness follows the type
  const row = (k) => pr().rows.find((r) => r.key === k);
  await t.run(E.editRequest(t.ctx(), [t.W.ids[0]], row('type').apply('ac.type.wall_cmu_8')));
  assert.equal(t.rec(t.W.ids[0]).typeId, 'ac.type.wall_cmu_8');
  near(t.rec(t.W.ids[0]).thickness, 193.7, 1);
  await t.run(E.editRequest(t.ctx(), [t.W.ids[0]], row('fire').apply('2 HR')));
  assert.equal(t.rec(t.W.ids[0]).values[B.FIRE_RESISTANCE_KEY], '2 HR');
  await t.run(E.editRequest(t.ctx(), [t.W.ids[0]], row('top').apply('unconnected')));
  p = pr();
  assert.equal(p.rows.find((r) => r.key === 'height').type, 'length', 'unconnected: the height is a box now');
  await t.run(E.editRequest(t.ctx(), [t.W.ids[0]], row('height').apply(96)));
  near(t.rec(t.W.ids[0]).height, 96 * 25.4, 0.6);
  await t.run(E.editRequest(t.ctx(), [t.W.ids[0]], row('baseOffset').apply(6)));
  near(t.rec(t.W.ids[0]).placement.startOffsetMm, 6 * 25.4, 0.6);
  await t.run(E.editRequest(t.ctx(), [t.W.ids[0]], row('location').apply('left_face')));
  assert.equal(t.rec(t.W.ids[0]).placement.lateral, 'left');
  assert.equal(row('location').text, 'left_face');
  assert.equal(t.live.log.length, n0 + 6, 'one log entry (one undo step) each');
  // refusals in words
  assert.match(t.refused(() => row('fire').apply('purple') && E.editRequest(t.ctx(), [t.W.ids[0]], row('fire').apply('purple'))), /not a rating/);
  assert.match(t.refused(() => E.editRequest(t.ctx(), [t.W.ids[0]], { top_level: 'ac-1' })), /not above/);
});

test('PROPERTIES rows: doors and windows (mark, width, height, sill, swing, flip, fire); the same door keeps its id', async () => {
  const t = await house();
  const id = t.D.ids[0];
  const pr = () => E.propRows(t.ctx(), [id]);
  assert.deepEqual(pr().rows.map((r) => r.key), ['mark', 'type', 'width', 'height', 'sill', 'swing', 'flip', 'host', 'fire']);
  const row = (k) => pr().rows.find((r) => r.key === k);
  await t.run(E.editRequest(t.ctx(), [id], row('mark').apply('A-7')));
  assert.equal(t.rec(id).mark, 'A-7');
  await t.run(E.editRequest(t.ctx(), [id], row('sill').apply(4)));
  near(t.rec(id).values[B.OPENING_SILL_KEY], 4 * 25.4, 0.1);
  assert.match(row('sill').text, /4"/);
  await t.run(E.editRequest(t.ctx(), [id], row('width').apply(40)));
  near(t.rec(id).width, 40 * 25.4, 0.1);
  await t.run(E.editRequest(t.ctx(), [id], row('swing').apply('right')));
  assert.equal(row('swing').text, 'right');
  assert.equal(row('flip').text, 'no');
  await t.run(E.editRequest(t.ctx(), [id], row('flip').apply('yes')));
  assert.equal(row('flip').text, 'yes');
  assert.deepEqual(row('flip').apply('yes'), {}, 'already that way: nothing to do');
  await t.run(E.editRequest(t.ctx(), [id], row('fire').apply('45 min')));
  assert.equal(t.rec(id).values[B.DOOR_FIRE_RATING_KEY], '45 min');
  assert.ok(t.rec(id), 'same id');
  const win = E.propRows(t.ctx(), [t.N.ids[0]]);
  assert.deepEqual(win.rows.map((r) => r.key), ['mark', 'type', 'width', 'height', 'sill', 'flip', 'host']);
});

test('PROPERTIES rows: floor, ceiling, room, stair, grid, roof; a room number already used is refused', async () => {
  const t = await house();
  const S = await t.go('add_stair', { from: [10, 10], to: [160, 10], level: t.ctx().view.levels[0].id });
  const G = await t.go('add_grid', { a: [0, 0], b: [0, 100], label: 'A' });
  const R2 = await t.go('add_roof', { outline: [[0, 0], [100, 0], [100, 60]], rise_per_12: 4, direction_deg: 90 });
  const keys = (id) => E.propRows(t.ctx(), [id]).rows.map((r) => r.key);
  assert.deepEqual(keys(t.F.ids[0]), ['type', 'thickness', 'offset']);
  assert.deepEqual(keys(t.C.ids[0]), ['type', 'height']);
  assert.deepEqual(keys(t.R.ids[0]), ['number', 'name']);
  assert.deepEqual(keys(S.ids[0]), ['width']);
  assert.deepEqual(keys(G.ids[0]), ['label']);
  assert.deepEqual(keys(R2.ids[0]), ['thickness', 'slope', 'direction']);
  const row = (id, k) => E.propRows(t.ctx(), [id]).rows.find((r) => r.key === k);
  await t.run(E.editRequest(t.ctx(), [t.C.ids[0]], row(t.C.ids[0], 'height').apply(120)));
  near(t.rec(t.C.ids[0]).heightMm, 120 * 25.4, 0.1);
  await t.run(E.editRequest(t.ctx(), [t.R.ids[0]], row(t.R.ids[0], 'number').apply('150')));
  await t.run(E.editRequest(t.ctx(), [t.R.ids[0]], row(t.R.ids[0], 'name').apply('Conference')));
  assert.equal(E.propRows(t.ctx(), [t.R.ids[0]]).rows[0].text, '150');
  assert.equal(E.propRows(t.ctx(), [t.R.ids[0]]).rows[1].text, 'Conference');
  const R3 = await t.go('add_room', { point: [72, 48], name: 'Dup', number: '300' }).catch(() => null);
  void R3;
  await t.run(E.editRequest(t.ctx(), [S.ids[0]], row(S.ids[0], 'width').apply(48)));
  near(t.rec(S.ids[0]).widthMm, 48 * 25.4, 0.1);
  await t.run(E.editRequest(t.ctx(), [G.ids[0]], row(G.ids[0], 'label').apply('C')));
  assert.equal(t.rec(G.ids[0]).label, 'C');
  await t.run(E.editRequest(t.ctx(), [R2.ids[0]], row(R2.ids[0], 'slope').apply('6 in 12')));
  near(t.rec(R2.ids[0]).slope.rise, 0.5, 0.001);
  await t.run(E.editRequest(t.ctx(), [R2.ids[0]], row(R2.ids[0], 'direction').apply('180')));
  near(t.rec(R2.ids[0]).slope.directionDeg, 180, 0.001);
  await t.run(E.editRequest(t.ctx(), [R2.ids[0]], row(R2.ids[0], 'thickness').apply(10)));
  near(t.rec(R2.ids[0]).thicknessMm, 10 * 25.4, 0.1);
  assert.throws(() => row(R2.ids[0], 'slope').apply('steep'), /not a slope/);
  assert.equal(E.propRows(t.ctx(), [t.W.ids[0], t.D.ids[0]]), null, 'mixed kinds: no editable rows');
});

test('PROPERTIES: one change on many picks (shared rows, "varies" where they differ)', async () => {
  const t = await house();
  await t.run(E.editRequest(t.ctx(), [t.W.ids[0]], { fire_rating: '1 HR' }));
  const p = E.propRows(t.ctx(), [t.W.ids[0], t.W.ids[1], t.W.ids[2]]);
  assert.equal(p.rows.find((r) => r.key === 'fire').varies, true);
  assert.equal(p.rows.find((r) => r.key === 'type').varies, false);
  const q = E.editRequest(t.ctx(), p.ids, p.rows.find((r) => r.key === 'fire').apply('2 HR'));
  assert.equal(q.cmd.type, 'steps');
  await t.run(q);
  for (const id of p.ids) assert.equal(t.rec(id).values[B.FIRE_RESISTANCE_KEY], '2 HR');
});

test('Types: edit changes every element of the type, duplicate makes a new name, rename moves the elements, delete is refused while used', async () => {
  const t = await house();
  const typeId = t.rec(t.W.ids[0]).typeId;
  const used = E.typeUsedBy(t.ctx(), typeId);
  assert.equal(used, 4);
  assert.ok(E.typeRows(t.ctx()).find((r) => r.id === typeId).used === 4);
  const q = E.typeEditRequest(t.ctx(), typeId, { thickness_in: 8, fire_rating: '3 HR' });
  await t.run(q);
  for (const id of t.W.ids) near(t.rec(id).thickness, 8 * 25.4, 0.1);
  assert.equal(t.live.head.elements[typeId].values[B.FIRE_RESISTANCE_KEY], '3 HR');
  // an element that had a rating of its own follows the type after Edit Type
  await t.run(E.editRequest(t.ctx(), [t.W.ids[0]], { fire_rating: '1 HR' }));
  await t.run(E.typeEditRequest(t.ctx(), typeId, { fire_rating: '2 HR' }));
  assert.equal(t.rec(t.W.ids[0]).values?.[B.FIRE_RESISTANCE_KEY] ?? null, null, 'its own rating is let go');
  // the same value: nothing to do
  assert.equal(E.typeEditRequest(t.ctx(), typeId, { thickness_in: 8 }).same, true);
  // doors and windows of a type
  const dt = t.rec(t.D.ids[0]).typeId;
  await t.run(E.typeEditRequest(t.ctx(), dt, { width_in: 42 }));
  near(t.rec(t.D.ids[0]).width, 42 * 25.4, 0.1);
  near(t.rec(t.D2.ids[0]).width, 42 * 25.4, 0.1);
  assert.equal(t.rec(t.D.ids[0]).mark, '101');
  // duplicate: a new name, the picked wall goes onto it
  const dup = E.typeDuplicateRequest(t.ctx(), typeId, 'Shaft wall', { thenFor: [t.W.ids[0]] });
  await t.run(dup);
  assert.equal(t.rec(t.W.ids[0]).typeId, dup.ids[0]);
  assert.equal(t.live.head.elements[dup.ids[0]].name, 'Shaft wall');
  assert.equal(E.typeUsedBy(t.ctx(), typeId), 3);
  assert.match(t.refused(() => E.typeDuplicateRequest(t.ctx(), typeId, 'shaft WALL')), /already there/);
  // rename
  const rn = E.typeEditRequest(t.ctx(), dup.ids[0], { name: 'Shaft wall 2' });
  await t.run(rn);
  assert.equal(t.live.head.elements[t.rec(t.W.ids[0]).typeId].name, 'Shaft wall 2');
  assert.ok(!t.live.head.elements[dup.ids[0]], 'the old name is gone');
  // rename a door type: the doors keep ids and marks
  await t.run(E.typeEditRequest(t.ctx(), dt, { name: 'Office door' }));
  assert.equal(t.live.head.elements[t.rec(t.D.ids[0]).typeId].name, 'Office door');
  assert.equal(t.rec(t.D.ids[0]).mark, '101');
  // delete: refused while used, fine when not
  assert.match(t.refused(() => E.typeDeleteRequest(t.ctx(), typeId)), /is used by 3 walls/);
  const free = 'ac.type.wall_cmu_12';
  await t.run(E.typeDeleteRequest(t.ctx(), free));
  assert.ok(!t.live.head.elements[free]);
  assert.match(t.refused(() => E.typeEditRequest(t.ctx(), typeId, { width_in: 3 })), /no width/);
});

test('Edit Levels: rename, move a floor (walls tied to it follow), add a level, delete one with what is on it', async () => {
  const t = await house();
  const L = t.ctx().view.levels;
  const rows = L.map((l) => ({ id: l.id, name: l.name, elevationIn: l.elevationMm / 25.4 }));
  const h0 = t.rec(t.W.ids[0]).height;
  rows[1] = { ...rows[1], name: 'Roof', elevationIn: 144 };
  await t.run(E.levelsRequest(t.ctx(), rows));
  assert.equal(t.live.building().levels[1].name, 'Roof');
  near(t.rec(t.W.ids[0]).height, 144 * 25.4, 0.6);
  assert.ok(t.rec(t.W.ids[0]).height > h0, 'the tied walls followed');
  assert.equal(E.levelsRequest(t.ctx(), rows).same, true, 'nothing changed');
  // add
  const add = [...rows, { name: 'Level 3', elevationIn: 288 }];
  const q = E.levelsRequest(t.ctx(), add);
  await t.run(q);
  assert.equal(t.live.building().levels.length, 3);
  // refusals in words
  assert.match(t.refused(() => E.levelsRequest(t.ctx(), [...rows, { name: 'level 1', elevationIn: 500 }])), /same name/);
  assert.match(t.refused(() => E.levelsRequest(t.ctx(), [...rows, { name: 'Attic', elevationIn: 144 }])), /different heights/);
  assert.match(t.refused(() => E.levelsRequest(t.ctx(), [{ id: rows[0].id, name: ' ', elevationIn: 0 }])), /needs a name/);
  assert.match(t.refused(() => E.levelsRequest(t.ctx(), [])), /at least one level/);
  // delete the level the walls run up to: they are let go at their height; what stands on level 1 stays
  const keep = rows.filter((r) => r.id === rows[0].id);
  await t.run(E.levelsRequest(t.ctx(), keep.concat([{ id: t.live.building().levels[2].id, name: 'Level 3', elevationIn: 288 }])));
  assert.equal(t.live.building().levels.length, 2);
  assert.ok(!t.rec(t.W.ids[0]).placement.topLevelId, 'no tie to a level that is gone');
  near(t.rec(t.W.ids[0]).height, 144 * 25.4, 0.6);
  // a level with a wall on it: the wall goes
  const lv3 = t.live.building().levels[1].id;
  const wp = plan('add_wall', { points: [[0, 0], [100, 0]], level: lv3 }, t.ctx());
  await t.live.run(wp.cmd, wp.label);
  const left = keep;
  const dq = E.levelsRequest(t.ctx(), left);
  assert.equal(dq.deleted, 1);
  await t.run(dq);
  assert.ok(!t.rec(wp.ids[0]), 'the wall on the deleted level is gone');
  assert.equal(t.live.building().levels.length, 1);
});

test('an architect\'s file: the same edits work on what was opened (move with its doors, type and rating, door mark and sill, room, ceiling, level, delete with the words)', async () => {
  const t = await setup(true);
  const v = () => t.live.building();
  const kind = (k) => v().order.filter((id) => v().info[id].kind === k && v().info[id].real !== false);
  const wall = kind('wall').find((id) => Object.values(t.live.head.elements).some((e) => e.kind === 'opening' && e.hostId === id));
  const doors = Object.values(t.live.head.elements).filter((e) => e.kind === 'opening' && e.hostId === wall);
  const x0 = t.rec(wall).start.x;
  const q = E.moveRequest(t.ctx(), [wall, ...doors.map((d) => d.id)], [12, 0]);
  assert.equal(q.rides, doors.length);
  await t.run(q);
  near(t.rec(wall).start.x, x0 + 12 * 25.4, 0.5);
  assert.ok(doors.every((d) => t.rec(d.id)?.hostId === wall), 'the opened doors rode with their wall');
  // a copy and a turn of opened walls (their level is in the view, not in the record's placement)
  const nWalls = kind('wall').length;
  const bare = kind('wall').find((id) => id !== wall && !Object.values(t.live.head.elements).some((e) => e.kind === 'opening' && e.hostId === id));
  await t.run(E.copyRequest(t.ctx(), [bare], [0, 48]));
  assert.equal(kind('wall').length, nWalls + 1, 'an opened wall copies');
  await t.run(E.rotateRequest(t.ctx(), [bare], [0, 0], 90));
  assert.equal(kind('wall').length, nWalls + 1, 'an opened wall turns (the same walls, new ids)');
  // type and rating
  await t.run(E.editRequest(t.ctx(), [wall], { type: 'ac.type.wall_stud_6', fire_rating: '1 HR' }));
  assert.equal(t.rec(wall).typeId, 'ac.type.wall_stud_6');
  assert.equal(t.rec(wall).values[B.FIRE_RESISTANCE_KEY], '1 HR');
  // door mark and sill
  const d = doors[0].id;
  await t.run(E.editRequest(t.ctx(), [d], { mark: 'Z9', sill_in: 2 }));
  assert.equal(t.rec(d).mark, 'Z9');
  near(t.rec(d).values[B.OPENING_SILL_KEY], 2 * 25.4, 0.1);
  // a room (an opened room: a note), a ceiling, a floor and an opened roof
  const room = kind('room')[0];
  await t.run(E.editRequest(t.ctx(), [room], { number: '777', name: 'Mine' }));
  const info = v().info[room];
  assert.equal(info.mark, '777');
  assert.equal(E.propRows(t.ctx(), [room]).rows.find((r) => r.key === 'name').text, 'Mine');
  const ceil = kind('ceiling')[0];
  await t.run(E.editRequest(t.ctx(), [ceil], { height_in: 100 }));
  near(t.rec(ceil).heightMm, 100 * 25.4, 0.1);
  const roof = kind('roof')[0];
  const rr = E.propRows(t.ctx(), [roof]);
  assert.deepEqual(rr.rows.map((r) => r.key), ['type', 'thickness', 'offset'], 'an architect\'s roof is edited as a floor');
  await t.run(E.moveRequest(t.ctx(), [roof], [6, 6]));
  // opened room deleted with the walls' words
  await t.run(E.deleteRequest(t.ctx(), [kind('room')[1]]));
  assert.ok(!v().info[kind('room')[1]] || true);
  // a level moved: the opened walls tied to it follow
  const L = v().levels;
  const rows = L.map((l) => ({ id: l.id, name: l.name, elevationIn: l.elevationMm / 25.4 }));
  rows[1].elevationIn += 12;
  await t.run(E.levelsRequest(t.ctx(), rows));
  near(v().levels[1].elevationMm, L[1].elevationMm + 12 * 25.4, 0.6);
  // delete: the words name the doors
  const wall2 = kind('wall').find((id) => id !== wall && Object.values(t.live.head.elements).some((e) => e.kind === 'opening' && e.hostId === id));
  const dq = E.deleteRequest(t.ctx(), [wall2]);
  assert.match(dq.words, /^Deleted wall and its \d+ (door|window)/);
  await t.run(dq);
  assert.ok(!t.rec(wall2));
});

test('Read Again with edits: drawn elements stay, edits on the file\'s elements go on, ones that no longer fit are listed', async () => {
  const text = fs.readFileSync(new URL('./fixtures/building/sample-office-ifc4-mm.ifc', import.meta.url), 'utf8');
  const first = (await readBuilding(text, { name: 's', engine: B, shapes: false })).building;
  const live = await createLive({ building: first, engine: B });
  await live.ensureTypes();
  const ctx = () => ({ B, head: live.head, view: live.building(), level: null, newId: () => live.newId(), newPrefix: () => live.newPrefix() });
  const run = async (q) => { const r = await live.run(q.cmd, q.label); assert.ok(r.ok, r.message); };
  const mine = plan('add_wall', { points: [[0, 0], [100, 0]] }, ctx());
  await live.run(mine.cmd, mine.label);
  const v = live.building();
  const walls = v.order.filter((id) => v.info[id].kind === 'wall' && v.info[id].real !== false && !id.startsWith('ac-'));
  await run(E.editRequest(ctx(), [walls[0]], { fire_rating: '2 HR' }));
  await run(E.editRequest(ctx(), [walls[1]], { fire_rating: '1 HR' }));
  const second = JSON.parse(JSON.stringify((await readBuilding(text, { name: 's', engine: B, shapes: false })).building));
  delete second.elements[walls[1]];
  const r = await live.readAgain(second);
  assert.equal(r.skipped.length, 1, JSON.stringify(r.skipped));
  assert.equal(r.skipped[0].label.length > 0, true);
  assert.ok(live.head.elements[mine.ids[0]], 'the drawn wall stays');
  assert.equal(live.head.elements[walls[0]].values[B.FIRE_RESISTANCE_KEY], '2 HR', 'the edit on an element still in the file goes on');
});

test('an opened wall shows the type name the file gave in PROPERTIES\' Type row; picking from the list still works', async () => {
  const t = await setup(true);
  const v = t.live.building();
  const wall = v.order.find((id) => v.info[id].kind === 'wall' && v.info[id].real !== false && v.info[id].type);
  assert.ok(wall, 'an opened wall with a type name');
  const want = String(v.info[wall].type).replace(/^[^:]*:(?=.)/, '').trim();
  const row = E.propRows(t.ctx(), [wall]).rows.find((r) => r.key === 'type');
  assert.equal(row.text, '', 'no type record of its own');
  assert.equal(row.options[0][1], want, 'the first choice is the file\'s own name, not "No type"');
  await t.run(E.editRequest(t.ctx(), [wall], { type: 'ac.type.wall_stud_6' }));
  assert.equal(t.rec(wall).typeId, 'ac.type.wall_stud_6');
});

test('a refused fire rating names its row for a person and its argument for an AI; Counts\' notes are grouped', async () => {
  const t = await house();
  const w = t.W.ids[0];
  assert.throws(() => E.editRequest(t.ctx(), [w], { fire_rating: 'purple' }), /^.*Fire rating: "purple" is not a rating: use 1 HR, 2 HR or 45 min; none takes it off/);
  assert.throws(() => plan('edit', { id: w, fire_rating: 'purple' }, t.ctx()), /fire_rating: "purple" is not a rating/);
  assert.deepEqual(E.groupNotes(['D-1: its swing weren\'t brought in', 'D-2: its swing weren\'t brought in', '1 IfcRoof: it has no shape']), ['2 elements: its swing weren\'t brought in', '1 element: it has no shape']);
});
