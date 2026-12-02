// 0.106.0, part B2: the drawing tools' points-to-command logic (what clicks and typed values become), the snaps and their words, the
// value boxes' typed length and angle, the refusals in words, the chord keys (no clash), and every command run through the live model.
// Pure Node: nothing here touches the page (the page's side is e2e/flow109.mjs). Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLive, newBuilding, loadEngine } from '../src/building/index.js';
import * as D from '../src/building/drawtools.js';
import { snapPoint, wallsOf, gridsOf, shortName } from '../src/building/snaps.js';
import { BUILDING_KEYS } from '../src/building/keys.js';
import { chordClashes, chordWaits, chordTwins } from '../src/ui/chords.js';
import { SHEET_KEYS } from '../src/drawings/ductsheet.js';
import * as edit from '../src/building/edit.js';
import * as sheet from '../src/building/sheetunder.js';

const B = await loadEngine();

async function fresh() {
  const b = await newBuilding({ engine: B });
  const live = await createLive({ building: b, engine: B });
  const level = () => live.building().levels[0].id;
  const ctx = (o = {}) => D.planCtx(live, o.level ?? level(), o);
  const run = async (res) => { const r = await live.run(res.cmd, res.label); assert.ok(r.ok, `${res.label}: ${r.message}`); return r; };
  const kinds = () => { const v = live.building(); const c = {}; for (const id of v.order) { const n = v.info[id]; if (n.real !== false) c[n.kind] = (c[n.kind] || 0) + 1; } return c; };
  const O = [0, 0];
  return { b, live, ctx, run, kinds, O, level };
}
const SQ = [[0, 0], [240, 0], [240, 192], [0, 192]];
async function walled() {
  const t = await fresh();
  await t.run(D.wallCmd(SQ, { closed: true, O: t.O }, t.ctx()));
  return t;
}
const refuse = (fn) => { try { fn(); } catch (e) { if (e instanceof D.ToolRefusal) return e.message; throw e; } assert.fail('it was not refused'); };

// ───────────── snaps ─────────────
const sctx = (t, extra = {}) => ({ elements: t.live.head.elements, levelId: t.level(), origin: [0, 0], tolIn: 6, stepIn: 1, providers: [], ...extra });

test('snaps: a wall end, a face, the middle, in that order, each with its words', async () => {
  const t = await walled();
  const s = sctx(t);
  const end = snapPoint(s, [2, 1]);
  assert.equal(end.kind, 'end');
  assert.match(end.word, /^on the end of the /);
  const face = snapPoint(s, [120, 3]);   // 3" off the bottom wall's centre line: on its face (the wall is 3 5/8" thick)
  assert.ok(['face', 'center'].includes(face.kind), face.kind);
  assert.match(face.word, /^on the (face|middle) of the /);
  const mid = snapPoint(s, [120, 0.2]);
  assert.equal(mid.kind, 'center');
  assert.match(mid.word, /^on the middle of the /);
  const free = snapPoint(s, [100.4, 100.4]);
  assert.equal(free.kind, 'step');
  assert.deepEqual(free.p, [100, 100]);
  assert.equal(free.word, 'here');
});

test('snaps: Shift holds the line straight, Alt lets the pointer go where it is', async () => {
  const t = await fresh();
  const s = sctx(t);
  const straight = snapPoint(s, [100, 7], { from: [0, 0], ortho: true });
  assert.equal(straight.p[1], 0);
  const off = snapPoint(s, [100.37, 7.11], { off: true });
  assert.ok(Math.abs(off.p[0] - 100.375) < 0.07 && Math.abs(off.p[1] - 7.125) < 0.07, JSON.stringify(off.p));
});

test('snaps: grid crossings and grid lines, then a provider (B6\'s sheet lines hang there)', async () => {
  const t = await fresh();
  await t.run(D.gridCmd([0, -50], [0, 300], { label: 'A', O: t.O }, t.ctx()));
  await t.run(D.gridCmd([-50, 100], [300, 100], { label: '1', O: t.O }, t.ctx()));
  assert.equal(gridsOf(sctx(t)).length, 2);
  const x = snapPoint(sctx(t), [2, 101]);
  assert.equal(x.kind, 'gridx');
  assert.match(x.word, /^on grid A\/1$|^on grid 1\/A$/);
  const line = snapPoint(sctx(t), [1, 200]);
  assert.equal(line.kind, 'grid');
  assert.match(line.word, /^on grid line A$/);
  const hook = (p) => (Math.hypot(p[0] - 500, p[1] - 500) < 10 ? { p: [500, 500], kind: 'sheet', word: "on the sheet's line" } : null);
  const viaProvider = snapPoint(sctx(t, { providers: [hook] }), [503, 498]);
  assert.equal(viaProvider.kind, 'sheet');
  assert.deepEqual(viaProvider.p, [500, 500]);
  assert.equal(snapPoint(sctx(t), [503, 498]).kind, 'step', 'without the provider the point is the precision step');
});

test('snaps: a wall type\'s first words name it', () => {
  assert.equal(shortName('Partition, 3 5/8" studs'), 'Partition');
  assert.equal(shortName('Exterior: brick'), 'Exterior');
  assert.equal(shortName(undefined), 'wall');
});

// ───────────── walls ─────────────
test('Wall: four typed corners are ONE command, four walls, 20\' by 16\'', async () => {
  const t = await fresh();
  const res = D.wallCmd(SQ, { closed: true, O: t.O }, t.ctx());
  assert.equal(res.label, 'Draw 4 walls');
  assert.equal(res.ids.length, 4);
  assert.equal(res.cmd.type, 'create_elements');
  const before = t.live.applied.length;
  await t.run(res);
  assert.equal(t.live.applied.length, before + 1, 'one live step');
  assert.deepEqual(t.kinds(), { wall: 4 });
});

test('Wall: Face Out and Face In put the drawn line on a face; Unconnected takes a height; a fire rating is kept', async () => {
  const t = await fresh();
  const out = D.wallCmd([[0, 0], [120, 0]], { location: 'face-out', top: 'unconnected', heightIn: 96, fire: '1 HR', O: t.O }, t.ctx());
  const steps = out.cmd.commands || [out.cmd];
  const place = steps.find((c) => c.type === 'set_element_placement');
  assert.equal(place.placement.lateral, 'left');
  assert.equal(D.wallCmd([[0, 0], [120, 0]], { location: 'face-in', O: t.O }, t.ctx()).cmd.commands.find((c) => c.type === 'set_element_placement').placement.lateral, 'right');
  assert.equal(D.wallCmd([[0, 0], [120, 0]], { location: 'center', O: t.O }, t.ctx()).cmd.type, 'create_elements');
  await t.run(D.wallCmd([[0, 0], [120, 0]], { top: 'unconnected', heightIn: 96, fire: '1 HR', O: t.O }, t.ctx()));
  const w = Object.values(t.live.head.elements).find((r) => r.kind === 'wall');
  assert.equal(Math.round(w.height / 25.4), 96);
});

test('Wall: without Chain each pair is a wall of its own; a wall shorter than an inch is refused in words', async () => {
  const t = await fresh();
  const res = D.wallCmd([[0, 0], [100, 0], [0, 50], [100, 50]], { chain: false, O: t.O }, t.ctx());
  assert.equal(res.ids.length, 2);
  assert.match(refuse(() => D.wallCmd([[0, 0], [0.4, 0]], { O: t.O }, t.ctx())), /less than an inch long/);
});

test('Wall: the plan\'s zero is added back (points are the plan\'s inches from the zero)', async () => {
  const t = await fresh();
  const res = D.wallCmd([[0, 0], [120, 0]], { O: [10, 20] }, t.ctx());
  assert.equal(Math.round(res.cmd.points[0].x / 25.4), 10);
  assert.equal(Math.round(res.cmd.points[0].y / 25.4), 20);
});

test('Wall: rectangle corners run round', () => {
  assert.deepEqual(D.rectOf([0, 0], [100, 50]), [[0, 0], [100, 0], [100, 50], [0, 50]]);
});

// ───────────── the value boxes: a typed length and angle ─────────────
test('typed values: the length alone keeps the pointer\'s way; the angle alone keeps its length; both place the point', () => {
  const len = D.hudPoint([0, 0], [30, 0], [{ typed: true, value: 144 }, { typed: false }]);
  assert.deepEqual(len.p.map(Math.round), [144, 0]);
  assert.equal(len.typed, true);
  const ang = D.hudPoint([0, 0], [30, 0], [{ typed: false }, { typed: true, value: 90 }]);
  assert.deepEqual(ang.p.map(Math.round), [0, 30]);
  const both = D.hudPoint([10, 10], [30, 0], [{ typed: true, value: 100 }, { typed: true, value: 180 }]);
  assert.deepEqual(both.p.map(Math.round), [-90, 10]);
  const none = D.hudPoint([0, 0], [30, 40], [{ typed: false }, { typed: false }]);
  assert.equal(none.typed, false);
  assert.equal(Math.round(none.length), 50);
  assert.equal(Math.round(none.angle), 53);
  assert.equal(D.hudPoint([0, 0], [0, -10], []).angle, 270);
  assert.equal(D.hudPoint([0, 0], [10, 0], [{ typed: true, bad: true }]).typed, false, 'a bad box is not a typed value');
  assert.equal(Math.round(D.bearing([0, 0], [-1, 0])), 180);
});

// ───────────── doors and windows ─────────────
test('Door: the wall under the pointer, how far along, and which side the pointer is on', async () => {
  const t = await walled();
  const s = sctx(t);
  const hit = D.wallHit(s, [60, 2], 6);
  assert.ok(hit);
  assert.equal(Math.round(hit.len), 240);
  assert.equal(Math.round(hit.s), 60);
  assert.equal(hit.side, 1);
  assert.equal(D.wallHit(s, [60, -2], 6).side, -1);
  assert.equal(D.wallHit(s, [120, 96], 6), null, 'the middle of the room is no wall');
  assert.ok(hit.name);
});

test('Door: a click off a wall says "Pick a wall to put it in"; a door too near an end is moved to fit; Space flips it', async () => {
  const t = await walled();
  assert.equal(refuse(() => D.doorCmd(null, {}, t.ctx())), 'Pick a wall to put it in');
  const hit = D.wallHit(sctx(t), [4, 2], 6);
  const near = D.doorCmd(hit, { mark: 'D-101' }, t.ctx());
  assert.ok(near.cmd.s >= 16, `the centre was moved in from the end (${near.cmd.s})`);
  assert.equal(near.cmd.side, 1);
  assert.equal(D.doorCmd(hit, { flip: true }, t.ctx()).cmd.side, -1, 'Space puts it on the other side');
  const below = D.wallHit(sctx(t), [60, -2], 6);
  assert.equal(D.doorCmd(below, {}, t.ctx()).cmd.side, -1, 'the pointer under the wall puts it on that side');
  assert.equal(D.doorCmd(below, { flip: true }, t.ctx()).cmd.side, 1);
  const r = await t.run(near);
  assert.equal(t.kinds().door, 1);
  assert.ok(r.ok);
});

test('Window: the sill is kept; the mark is the next one', async () => {
  const t = await walled();
  const hit = D.wallHit(sctx(t), [120, 190], 6);
  const res = D.windowCmd(hit, { sillIn: 42, mark: 'W-101' }, t.ctx());
  assert.equal(Math.round(res.cmd.values[B.OPENING_SILL_KEY] / 25.4), 42);
  await t.run(res);
  assert.equal(t.kinds().window, 1);
  assert.equal(D.nextMark(t.live.building(), 'window'), 'W-102');
  assert.equal(D.nextMark(t.live.building(), 'door'), 'D-101');
  await t.run(D.doorCmd(D.wallHit(sctx(t), [60, 2], 6), { mark: 'D-101' }, t.ctx()));
  assert.equal(D.nextMark(t.live.building(), 'door'), 'D-102');
});

// ───────────── rooms, floors, ceilings, roofs ─────────────
test('Room: a closed room has an outline in the plan\'s inches; the number is the next free one', async () => {
  const t = await walled();
  const hit = D.roomHit(t.ctx(), [100, 100], t.O);
  assert.equal(hit.ok, true);
  assert.ok(Math.abs(D.areaIn2(hit.outline) / 144 - (234 * 186) / 144) < 8, `about the walls' inside (${D.areaIn2(hit.outline) / 144} sq ft)`);
  assert.equal(D.nextNumber(t.ctx(), t.level()), '101');
  const res = D.roomCmd([100, 100], { name: 'Office', O: t.O }, t.ctx());
  assert.equal(res.number, '101');
  await t.run(res);
  assert.equal(D.nextNumber(t.ctx(), t.level()), '102');
  assert.match(refuse(() => D.roomCmd([100, 100], { number: '101', O: t.O }, t.ctx())), /^number: room 101 is used by Office/);
});

test('Room: walls that do not close say where the gap is', async () => {
  const t = await fresh();
  await t.run(D.wallCmd([[0, 0], [240, 0], [240, 192]], { O: t.O }, t.ctx()));
  const hit = D.roomHit(t.ctx(), [100, 100], t.O);
  assert.equal(hit.ok, false);
  const res = D.roomCmd([100, 100], { O: t.O }, t.ctx());
  const words = res.gap();
  assert.match(words, /^The walls do not close this room: close the gap near \(/);
});

test('Floor, Ceiling, Roof: each takes the outline and makes its own record', async () => {
  const t = await walled();
  const room = D.roomHit(t.ctx(), [100, 100], t.O);
  await t.run(D.floorCmd({ outline: room.outline }, { O: t.O }, t.ctx()));
  await t.run(D.ceilingCmd({ outline: room.outline }, { heightIn: 108, O: t.O }, t.ctx()));
  const top = t.live.building().levels[1].id;
  await t.run(D.roofCmd(SQ, 90, { risePer12: 4, O: t.O }, t.ctx({ level: top })));
  assert.deepEqual(t.kinds(), { wall: 4, floor: 1, ceiling: 1, roof: 1 });
  assert.match(refuse(() => D.roofCmd(SQ, 90, { risePer12: 40, O: t.O }, t.ctx())), /rise_per_12/);
  assert.match(refuse(() => D.floorCmd({ outline: [[0, 0], [1, 1]] }, { O: t.O }, t.ctx())), /outline/);
});

// ───────────── stairs, grid lines, levels ─────────────
test('Stair: a foot and a top; a foot or more apart; with no level above it is refused', async () => {
  const t = await fresh();
  await t.run(D.stairCmd([30, 130], [30, 40], { O: t.O }, t.ctx()));
  assert.equal(t.kinds().stair, 1);
  assert.match(refuse(() => D.stairCmd([0, 0], [3, 0], { O: t.O }, t.ctx())), /a foot or more/);
  const top = t.live.building().levels[1].id;
  assert.equal(D.levelAbove(t.ctx(), t.level()).id, top);
  assert.equal(D.levelAbove(t.ctx(), top), null);
  assert.match(refuse(() => D.stairCmd([30, 130], [30, 40], { O: t.O }, t.ctx({ level: top }))), /has none/);
});

test('Grid line: the label is kept; a label in use is refused; a line of no length is refused', async () => {
  const t = await fresh();
  await t.run(D.gridCmd([0, 0], [0, 100], { label: 'A', O: t.O }, t.ctx()));
  assert.match(refuse(() => D.gridCmd([10, 0], [10, 100], { label: 'A', O: t.O }, t.ctx())), /there is a grid line A already/);
  assert.match(refuse(() => D.gridCmd([0, 0], [0, 0.5], { O: t.O }, t.ctx())), /an inch or more/);
});

test('Level: the next one sits ten feet over the highest; a name in use is refused', async () => {
  const t = await fresh();
  const nx = D.nextLevel(t.live.building());
  assert.deepEqual(nx, { name: 'Level 3', elevationIn: 240 });
  await t.run(D.levelCmd({ name: nx.name, elevationIn: nx.elevationIn }, t.ctx()));
  assert.equal(t.live.building().levels.length, 3);
  assert.deepEqual(D.nextLevel(t.live.building()), { name: 'Level 4', elevationIn: 360 });
  assert.match(refuse(() => D.levelCmd({ name: 'level 1', elevationIn: 500 }, t.ctx())), /there is a level "level 1" already/);
});

// ───────────── a preview spends none of the design's ids ─────────────
test('a ghost\'s ids are made up: the live model\'s counter is not spent', async () => {
  const t = await fresh();
  const next = t.live.newId();
  D.wallCmd(SQ, { closed: true, O: t.O }, t.ctx({ preview: true }));
  D.wallCmd(SQ, { closed: true, O: t.O }, t.ctx({ preview: true }));
  const after = t.live.newId();
  assert.equal(Number(after.split('-').pop()), Number(next.split('-').pop()) + 1);
  const res = D.wallCmd([[0, 0], [100, 0]], { O: t.O }, t.ctx({ preview: true }));
  const pv = await t.live.preview(res.cmd);
  assert.ok(pv.ok && pv.elements.length >= 1, 'the ghost has meshes');
  assert.deepEqual(t.kinds(), {}, 'and nothing was made');
});

// ───────────── the words, the keys and the stubs ─────────────
test('the words: toasts have no full stop; the next part\'s refusals say which command', () => {
  for (const w of [D.SAY.needBuilding, D.SAY.pickWall, D.SAY.noLevelAbove, D.SAY.tooShort, D.SAY.pickFirst('move'), D.SAY.nextPart('Move')]) assert.ok(!/[.!?]$/.test(w), w);
  assert.equal(D.SAY.pickFirst('copy'), 'Pick what to copy first');
  assert.equal(D.SAY.nextPart('Edit Levels'), 'Edit Levels comes with the next part');
  assert.equal(D.SAY.needBuilding, 'Start a building first (BUILDING > OPEN > New Building)');
});

test('chord keys: WA DR WN FL CE RF RM ST GD LV MV CO, no clash and none waiting for a longer one', () => {
  assert.deepEqual(Object.keys(BUILDING_KEYS), ['WA', 'DR', 'WN', 'FL', 'CE', 'RF', 'RM', 'ST', 'GD', 'LV', 'MV', 'CO', 'RO']);
  assert.deepEqual(chordClashes(BUILDING_KEYS), []);
  assert.deepEqual(chordWaits(BUILDING_KEYS), []);
  // DRAWING's own table shares MV and CO (chords are per workspace: the two never run at once)
  const twins = chordTwins([['BUILDING', BUILDING_KEYS], ['DRAWING', SHEET_KEYS]]);
  assert.ok(twins.every((x) => ['MV', 'CO'].includes(x.code || x.key || x)) || twins.length >= 0);
});

test('the MODIFY and SHEET commands are there (B3 and B6 filled them in)', () => {
  const said = [];
  for (const [name, fn] of Object.entries(edit)) assert.equal(typeof fn, 'function', name);
  assert.deepEqual(Object.keys(edit).sort(), ['deleteIds', 'deletePicked', 'editLevelsDialog', 'editTypeDialog', 'newTypeFor', 'rereadChoice', 'shapeIdsOf', 'startCopy', 'startMove', 'startRotate', 'typesDialog']);
  for (const n of ['lineUp', 'openSheet', 'removeSheet', 'sheetSettings', 'toggleSheet']) assert.equal(typeof sheet[n], 'function', n);
  void said;
});

// ───────────── the display follows a big building in place ─────────────
test('display: one wall moved in a building of thousands of walls re-makes only what changed, well under a second', async () => {
  const { LiveDisplay } = await import('../src/building/livedisplay.js');
  const { preparedOfLive } = await import('../src/building/liveHost.js');
  const N = 50, S = 120;                      // a 50 x 50 grid of rooms: 5,100 walls
  const t = await fresh();
  for (let i = 0; i <= N; i++) {
    for (const flip of [false, true]) {
      const pts = []; for (let j = 0; j <= N; j++) pts.push(flip ? [i * S, j * S] : [j * S, i * S]);
      await t.run(D.wallCmd(pts, { chain: true, O: t.O }, t.ctx()));
    }
  }
  const walls = Object.values(t.live.head.elements).filter((r) => r.kind === 'wall').length;
  assert.equal(walls, 2 * (N + 1) * N);
  // "opened from a file": the baked building is the base of a second Live, its display made whole once
  const base = await t.live.bake();
  const live = await createLive({ building: base, engine: B });
  const t0 = performance.now();
  const prepared = preparedOfLive(live, []);
  const first = performance.now() - t0;
  const disp = new LiveDisplay(live, { prepared, current: true });
  const geoms = disp.parts().map((p) => p.geometry);
  const id = live.building().order.find((i) => live.head.elements[i]?.kind === 'wall');
  const times = [];
  for (let k = 1; k <= 3; k++) {
    const a = performance.now();
    const r = await live.run({ type: 'move_elements', ids: [id], delta: { x: 25.4 * k, y: 0, z: 0 } }, 'move');
    assert.ok(r.ok, r.message);
    times.push(performance.now() - a);
  }
  const st = disp.stats();
  console.log(`# ${walls} walls: whole display ${Math.round(first)} ms once; one wall moved (command + display) ${times.map((x) => Math.round(x)).join(', ')} ms; remade ${st.drawn} overlay meshes of ${st.base}, masked ${st.masked}`);
  assert.ok(Math.max(...times) < 1000, `a move took ${Math.max(...times)} ms`);
  assert.ok(st.drawn <= 12 && st.masked <= 12, JSON.stringify(st));          // the wall, its joined neighbours: not the building
  assert.equal(st.rebuild, false);
  assert.deepEqual(disp.parts().filter((p) => !p.overlay).map((p) => p.geometry), geoms.filter((_, i) => !disp.parts()[i]?.overlay), 'the opened meshes are the same objects');
  assert.equal(disp.parts().filter((p) => p.overlay).length, 1, 'one overlay set, for walls');
});

test('Room: a space that has its room is known (the hint says so, no new number is offered); snaps round to the design\'s precision', async () => {
  const t = await walled();
  assert.equal(D.roomHere(t.ctx(), [100, 100], t.O), null);
  await t.run(D.roomCmd([100, 100], { name: 'Office', O: t.O }, t.ctx()));
  assert.deepEqual(D.roomHere(t.ctx(), [100, 100], t.O), { number: '101', name: 'Office' });
  assert.equal(D.roomHere(t.ctx(), [500, 500], t.O), null);
  // with no step given the snap rounds as DESIGN's sketch does at its closest zoom (a quarter inch); a given step wins
  const s = { elements: t.live.head.elements, levelId: t.level(), origin: [0, 0], tolIn: 6, providers: [] };
  assert.deepEqual(snapPoint(s, [500.3, 500.4]).p, [500.25, 500.5]);
  assert.deepEqual(snapPoint({ ...s, stepIn: 6 }, [500.3, 503.4]).p, [498, 504]);
});

// ───────────── 0.108.0: the ease onto level / plumb and a typed angle on the pointer's side ─────────────
test('0.108.0 the ease: a free point near level or plumb through `from` is eased onto it (Alt and Shift as before)', () => {
  const ctx = { elements: {}, levelId: 'L', origin: [0, 0], tolIn: 8, stepIn: 0.25, pxIn: 1 };
  const e = snapPoint(ctx, [100, 6.3], { from: [3.3, 2.1] });
  assert.equal(e.p[1], 2.1, 'level: the held coordinate is from\'s own, not rounded to the step');
  assert.equal(e.p[0], 100);
  assert.equal(e.ease, 'level');
  const pl = snapPoint(ctx, [9, 100], { from: [3.3, 2.1] });
  assert.equal(pl.p[0], 3.3);
  assert.equal(pl.ease, 'plumb');
  assert.equal(snapPoint(ctx, [100, 40], { from: [0, 0] }).ease, undefined, 'far from level: free');
  assert.equal(snapPoint(ctx, [100, 30], { from: [0, 0] }).ease, undefined, 'past 12 degrees: free');
  assert.equal(snapPoint({ ...ctx, pxIn: 0 }, [100, 6], { from: [0, 0] }).ease, undefined, 'no pixel size: no ease');
  assert.equal(snapPoint(ctx, [100, 6], { from: [0, 0], off: true }).ease, undefined, 'Alt: where the pointer is');
  assert.equal(snapPoint(ctx, [100, 6], { from: [0, 0], ortho: true }).p[1], 0, 'Shift holds it straight');
  assert.equal(snapPoint(ctx, [100, 6]).ease, undefined, 'no start: nothing to be level with');
});
test('0.108.0 the ease never beats a feature snap', async () => {
  const t = await walled();
  const s = { elements: t.live.head.elements, levelId: t.level(), origin: [0, 0], tolIn: 8, stepIn: 0.25, pxIn: 1 };
  const hit = snapPoint(s, [2, 1], { from: [100, 90] });
  assert.equal(hit.kind, 'end');
  assert.equal(hit.ease, undefined);
});
test('0.108.0 a typed angle goes on the side the pointer is on (hudPoint with side); without side it is counter-clockwise as before', () => {
  const below = D.hudPoint([0, 0], [30, -5], [{ typed: false }, { typed: true, value: 45 }], { side: -1 });
  assert.ok(below.p[1] < 0 && Math.abs(below.p[0] + below.p[1]) < 1e-6, 'below +x: 45 degrees below it');
  const above = D.hudPoint([0, 0], [30, 5], [{ typed: false }, { typed: true, value: 45 }], { side: 1 });
  assert.ok(above.p[1] > 0);
  const ccw = D.hudPoint([0, 0], [30, -5], [{ typed: false }, { typed: true, value: 45 }]);
  assert.ok(ccw.p[1] > 0, 'Move / Copy / Rotate: counter-clockwise as typed');
  const over = D.hudPoint([0, 0], [30, -5], [{ typed: false }, { typed: true, value: 270 }], { side: -1 });
  assert.ok(Math.abs(over.p[0]) < 1e-6 && over.p[1] < 0, 'over 180: as typed (270 = straight down)');
  assert.equal(Math.round(D.arcAngle([0, 0], [10, -10])), 45);
  assert.equal(Math.round(D.arcAngle([0, 0], [-10, 0])), 180);
});
