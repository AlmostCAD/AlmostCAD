// The live building model (0.106.0, B1): run, refusals, the edit log, sync, checkpoints, bake, Read Again, types, display, plan.
// Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { createLive, newBuilding, DEFAULT_LEVELS, Live, LivePlan, LiveDisplay, readBuilding, loadEngine, starterTypes, TYPE_NOTE, CHECKPOINT_EVERY } from '../src/building/index.js';

const B = await loadEngine();
const SQ = [[0, 0], [6000, 0], [6000, 4000], [0, 4000]].map(([x, y]) => ({ x, y }));
const fresh = async (opts = {}) => { const b = await newBuilding({ name: 'T', engine: B, ...opts }); return { b, live: await createLive({ building: b, engine: B }), L1: b.levels[0].id, L2: b.levels[1]?.id }; };
const box = (live, L1, L2, label = 'Room walls') => { const p = live.newPrefix(); return live.run({ type: 'create_elements', idPrefix: p, kind: 'wall', levelId: L1, points: SQ, closed: true, ...(L2 ? { topLevelId: L2 } : {}) }, label).then((r) => ({ r, p })); };

test('New Building: the default levels, one place, and levels as an argument', async () => {
  assert.deepEqual(DEFAULT_LEVELS.map((l) => [l.name, l.elevationMm]), [['Level 1', 0], ['Level 2', 3048]]);
  const { b } = await fresh();
  assert.equal(b.levels.length, 2);
  assert.equal(b.levels[1].elevationMm, 3048);
  const one = await newBuilding({ engine: B, levels: [{ name: 'Ground', elevationMm: 0 }] });
  assert.equal(one.levels.length, 1);
  assert.equal(one.levels[0].name, 'Ground');
  assert.match(one.levels[0].id, /^ac-\d+$/);
});

test('starter types: shop words, header, loaded as records beside the engine four', async () => {
  assert.match(TYPE_NOTE, /Types/);
  const { b } = await fresh();
  const types = Object.values(b.elements).filter((e) => e.kind === 'element_type');
  assert.ok(types.length >= 15, `types ${types.length}`);
  const names = types.map((t) => t.name).join('|');
  for (const w of ['2-HR', 'CMU wall, 8"', '3\'-0"', '4"']) assert.ok(names.includes(w), `has ${w}`);
  assert.ok(starterTypes(B).some((t) => t.record === false), 'roof and stair are presets, not records');
});

test('run: draws, answers in words, ids are ac-<n>, and the type sets the size', async () => {
  const { live, L1, L2 } = await fresh();
  const { r, p } = await box(live, L1, L2);
  assert.ok(r.ok, r.message);
  assert.match(r.words, /4 walls/);
  assert.match(p, /^ac-\d+$/);
  assert.equal(live.log.length, 1);
  const w = await live.run({ type: 'create_elements', idPrefix: live.newPrefix(), kind: 'wall', levelId: L1, points: [{ x: 0, y: 6000 }, { x: 3000, y: 6000 }], typeId: 'ac.type.wall_stud_6' });
  assert.ok(w.ok, w.message);
  assert.ok(Math.abs(live.head.elements[w.ids[0]].thickness - 184.15) < 1, 'thickness from the type');
});

test('run: a refusal comes back as plain words and the model is unchanged', async () => {
  const { live, L1 } = await fresh();
  const rev = live.revision;
  const a = await live.run({ type: 'no_such_command' });
  assert.equal(a.ok, false);
  assert.match(a.message, /do not know the command/);
  const b = await live.run({ type: 'create_hosted', elementId: 'ac-99', kind: 'opening', openingType: 'door', hostId: 'nothing', s: 100, side: 1 });
  assert.equal(b.ok, false);
  assert.ok(b.message.length > 5);
  assert.doesNotMatch(JSON.stringify([a, b]), /mutiny/i);
  assert.equal(live.log.length, 0);
  assert.equal(live.revision, rev);
  assert.ok(L1);
});

test('run: the order of calls is kept (async queue)', async () => {
  const { live, L1 } = await fresh();
  const rs = await Promise.all([0, 1, 2, 3].map((i) => live.run({ type: 'create_elements', idPrefix: live.newPrefix(), kind: 'wall', levelId: L1, points: [{ x: 0, y: i * 1000 }, { x: 900, y: i * 1000 }] })));
  assert.ok(rs.every((r) => r.ok));
  assert.equal(live.log.length, 4);
});

test('preview: solids of a temporary record, nothing committed', async () => {
  const { live, L1, L2 } = await fresh();
  const rev = live.revision;
  const r = await live.preview({ type: 'create_elements', idPrefix: 'tmp', kind: 'wall', levelId: L1, points: SQ, closed: true, topLevelId: L2 });
  assert.ok(r.ok, r.message);
  assert.ok(r.elements.length >= 4);
  assert.equal(live.log.length, 0);
  assert.equal(live.revision, rev);
  assert.equal(Object.values(live.head.elements).filter((e) => e.kind === 'wall').length, 0);
});

test('replay equals the direct run; sync: same, append, rewind (undo), other history', async () => {
  const { b, live, L1, L2 } = await fresh();
  await box(live, L1, L2);
  await live.run({ type: 'create_elements', idPrefix: live.newPrefix(), kind: 'wall', levelId: L1, points: [{ x: 0, y: 6000 }, { x: 3000, y: 6000 }] });
  const log = live.log.slice();
  const other = await createLive({ building: b, engine: B });
  assert.deepEqual((await other.sync(log)).mode, 'append');
  assert.deepEqual(JSON.parse(JSON.stringify(other.head.elements)), JSON.parse(JSON.stringify(live.head.elements)), 'replay equals the direct run');
  assert.equal((await other.sync(log)).mode, 'same');
  const undone = await other.sync(log.slice(0, 1));
  assert.equal(undone.mode, 'rewind');
  assert.equal(Object.values(other.head.elements).filter((e) => e.kind === 'wall').length, 4);
  const redo = await other.sync(log);
  assert.equal(redo.mode, 'append');
  assert.equal(Object.values(other.head.elements).filter((e) => e.kind === 'wall').length, 5);
  // another history: the first step the same, the second different
  const alt = [log[0], { label: 'x', cmd: { type: 'create_elements', idPrefix: 'ac-77', kind: 'wall', levelId: L1, points: [{ x: 0, y: 7000 }, { x: 1000, y: 7000 }] } }];
  const o = await other.sync(alt);
  assert.equal(o.mode, 'rewind');
  assert.ok(other.head.elements['ac-77-1']);
});

test('sync keeps a step that no longer fits in line, and lists it', async () => {
  const { b, live, L1 } = await fresh();
  const bad = { label: 'door', cmd: { type: 'create_hosted', elementId: 'ac-50', kind: 'opening', openingType: 'door', hostId: 'gone', s: 100, side: 1 } };
  const good = { label: 'wall', cmd: { type: 'create_elements', idPrefix: 'ac-51', kind: 'wall', levelId: L1, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] } };
  const r = await live.sync([bad, good]);
  assert.equal(r.skipped.length, 1);
  assert.equal(r.skipped[0].index, 0);
  assert.ok(live.head.elements['ac-51-1']);
  assert.equal((await live.sync([bad, good])).mode, 'same');
  assert.ok(b);
});

test('checkpoints every CHECKPOINT_EVERY steps; a rewind starts from one', async () => {
  const { live, L1 } = await fresh();
  for (let i = 0; i < CHECKPOINT_EVERY + 5; i++) await live.run({ type: 'create_elements', idPrefix: `ac-${100 + i}`, kind: 'wall', levelId: L1, points: [{ x: i * 1000, y: 0 }, { x: i * 1000 + 900, y: 0 }] });
  assert.ok(live.checkpoints.has(CHECKPOINT_EVERY));
  const log = live.log.slice();
  const r = await live.sync(log.slice(0, CHECKPOINT_EVERY + 2));
  assert.equal(r.mode, 'rewind');
  assert.equal(r.replayed, 2);
  assert.equal(Object.values(live.head.elements).filter((e) => e.kind === 'wall').length, CHECKPOINT_EVERY + 2);
});

test('steps: one atomic macro; a failing step undoes the whole macro', async () => {
  const { live, L1 } = await fresh();
  const ok = await live.run({ type: 'steps', commands: [
    { type: 'create_elements', idPrefix: 'ac-60', kind: 'wall', levelId: L1, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] },
    { type: 'create_elements', idPrefix: 'ac-61', kind: 'wall', levelId: L1, points: [{ x: 0, y: 500 }, { x: 1000, y: 500 }] },
  ] }, 'two walls');
  assert.ok(ok.ok);
  assert.equal(live.log.length, 1);
  const bad = await live.run({ type: 'steps', commands: [
    { type: 'create_elements', idPrefix: 'ac-62', kind: 'wall', levelId: L1, points: [{ x: 0, y: 900 }, { x: 1000, y: 900 }] },
    { type: 'delete_elements', ids: ['nothing'], policy: 'refuse' },
  ] });
  assert.equal(bad.ok, false);
  assert.equal(live.head.elements['ac-62-1'], undefined);
});

test('bake: the head becomes the new base and the log is empty', async () => {
  const { live, L1, L2 } = await fresh();
  await box(live, L1, L2);
  const before = Object.keys(live.head.elements).sort();
  const nb = await live.bake();
  assert.equal(live.log.length, 0);
  assert.deepEqual(Object.keys(live.head.elements).sort(), before);
  assert.equal(Object.keys(nb.elements).length, before.length);
  const again = await createLive({ building: nb, engine: B });
  assert.deepEqual(Object.keys(again.head.elements).sort(), before);
  assert.ok(live.seq >= 1);
});

test('Read Again with edits: a new base from the file, the log replayed by id, drawn kept, the rest skipped and listed', async () => {
  const text = fs.readFileSync(new URL('./fixtures/building/sample-office-ifc4-mm.ifc', import.meta.url), 'utf8');
  const first = (await readBuilding(text, { name: 's', engine: B, shapes: false })).building;
  const live = await createLive({ building: first, engine: B });
  const wall = Object.values(first.elements).find((e) => e.kind === 'wall');
  const L = first.levels[0].id;
  const mv = await live.run({ type: 'move_elements', ids: [wall.id], delta: { x: 100, y: 0 } }, 'Move a wall');
  assert.ok(mv.ok, mv.message);
  const mine = await live.run({ type: 'create_elements', idPrefix: live.newPrefix(), kind: 'wall', levelId: L, points: [{ x: -5000, y: 0 }, { x: -4000, y: 0 }] }, 'My wall');
  assert.ok(mine.ok, mine.message);
  const gone = await live.run({ type: 'move_elements', ids: [wall.id], delta: { x: 0, y: 10 } }, 'Nudge');
  assert.ok(gone.ok);
  // the file now has no such wall: remove it from the new read
  const second = JSON.parse(JSON.stringify((await readBuilding(text, { name: 's', engine: B, shapes: false })).building));
  delete second.elements[wall.id];
  const r = await live.readAgain(second);
  assert.equal(r.skipped.length, 2, JSON.stringify(r.skipped));
  assert.deepEqual(r.skipped.map((s) => s.label), ['Move a wall', 'Nudge']);
  assert.ok(live.head.elements[mine.ids[0]], 'drawn kept');
  assert.equal(live.head.elements[wall.id], undefined);
  assert.equal(live.log.length, 3, 'the log stays aligned with the design');
  // and with the wall still there, nothing is skipped and the move is replayed
  const third = (await readBuilding(text, { name: 's', engine: B, shapes: false })).building;
  const r2 = await live.readAgain(third);
  assert.equal(r2.skipped.length, 0);
  assert.ok(Math.abs(live.head.elements[wall.id].start.x - (wall.start.x + 100)) < 0.01);
});

test('display: re-makes what a run touched, masks an opened element in place, and gives it back on undo', async () => {
  const text = fs.readFileSync(new URL('./fixtures/building/sample-office-ifc4-mm.ifc', import.meta.url), 'utf8');
  const { building, shapes } = await readBuilding(text, { name: 's', engine: B });
  const { prepareDisplay } = await import('../src/building/display.js');
  const prepared = prepareDisplay(building, shapes, B);
  const live = await createLive({ building, engine: B });
  const disp = new LiveDisplay(live, { prepared, shapes });
  const wall = Object.values(building.elements).find((e) => e.kind === 'wall');
  const before = disp.stats();
  const box = prepared.elements.find((e) => e.id === wall.id).box;
  const mid = [0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2);
  const ray = new THREE.Ray(new THREE.Vector3(mid[0], mid[1], box.max[2] + 500), new THREE.Vector3(0, 0, -1));
  assert.ok(disp.hits(ray).some((h) => h.id === wall.id), 'the wall is hit before it is deleted');
  const r = await live.run({ type: 'delete_elements', ids: [wall.id], policy: 'cascade' }, 'Delete');
  assert.ok(r.ok, r.message);
  assert.ok(disp.stats().masked > before.masked, 'the opened wall is masked');
  assert.ok(!disp.hits(ray).some((h) => h.id === wall.id), 'a masked element is never hit');
  await live.sync([]);
  assert.equal(disp.stats().masked, before.masked, 'unmasked again');
  assert.ok(disp.hits(ray).some((h) => h.id === wall.id), 'and hit again');
  // drawn
  const { L1 } = { L1: building.levels[0].id };
  await live.run({ type: 'create_elements', idPrefix: live.newPrefix(), kind: 'wall', levelId: L1, points: [{ x: 0, y: -9000 }, { x: 2000, y: -9000 }] });
  assert.ok(disp.parts().some((p) => p.elements.length > 0));
  disp.dispose();
});

test('plan: poche with a door gap, lines, labels, and the slot for the sheet', async () => {
  const { live, L1, L2 } = await fresh();
  const { p } = await box(live, L1, L2);
  const plan = new LivePlan(live);
  const solid = plan.level(L1);
  await live.run({ type: 'create_hosted', elementId: live.newId(), kind: 'opening', openingType: 'door', hostId: `${p}-1`, s: 3000, side: 1, typeId: 'ac.type.door_3070', mark: '101' }, 'Door');
  plan.invalidate();
  const cut = plan.level(L1);
  assert.deepEqual(cut.order, ['sheet', 'poche', 'lines', 'texts']);
  assert.equal(cut.sheet.slot, true);
  assert.equal(cut.sheet.levelId, L1);
  assert.ok(cut.z.sheetIn < cut.z.cutIn);
  assert.ok(cut.poche.length >= solid.poche.length, 'the door cuts the wall into more pieces');
  assert.ok(cut.lines.length > solid.lines.length, 'swing and sash lines are added');
  assert.ok(cut.texts.some((t) => t.text === '101'), 'the door mark is a text');
  assert.ok(cut.poche.every((q) => Array.isArray(q.pts || q) ));
});
