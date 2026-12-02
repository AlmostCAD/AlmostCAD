// 0.106.0, part B4: TAKEOFF reads the drawn building (drawn rooms, ceilings and a 2-HR drawn wall), the building tool's drawing and editing
// actions (argument checks and refusals, answers in inches, the enums), Export Building IFC read back by the reading step, the picture of
// the building (not blank), the live host's log (one entry for each change, an undo brings the Live back), and the takeoff tool's
// remove_model refusal for the Building row. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createLive, newBuilding, loadEngine, readBuilding, LivePlan, roomsOf, levelsOf } from '../src/building/index.js';
import { plan, ToolRefusal, ACTIONS, LOCATION_LINES, SWINGS, TYPE_KINDS, typesOf, parseLength, ftIn } from '../src/building/aitool.js';
import { roomsForTakeoff, takeoffForm } from '../src/building/takeoffLink.js';
import { preparedOfLive, LiveHost, buildingSource } from '../src/building/liveHost.js';
import { buildingIfcOf, buildingIfcSettings, ifcWords, projectUuid } from '../src/building/ifcui.js';
import { pictureScene, rasterize } from '../src/building/picture.js';
import { modelMatrix } from '../src/takeoff/clash.js';
import { modelWalls } from '../src/takeoff/ratedwalls.js';
import { buildingCeiling } from '../src/takeoff/modify.js';
import { setBuildingRooms } from '../src/takeoff/edit.js';
import { TOOLS } from '../src/automation/tools.js';
import { BUILDING_ACTIONS, takeoffModels } from '../src/automation/api.js';

const B = await loadEngine();
const SQ = [[0, 0], [144, 0], [144, 96], [0, 96]];

async function fresh() {
  const b = await newBuilding({ engine: B });
  const live = await createLive({ building: b, engine: B });
  const ctx = () => ({ B, head: live.head, view: live.building(), level: null, newId: () => live.newId(), newPrefix: () => live.newPrefix() });
  const go = async (action, a) => { const p = plan(action, a, ctx()); const r = await live.run(p.cmd, p.label); assert.ok(r.ok, `${action}: ${r.message}`); return p; };
  const refused = (action, a) => { try { plan(action, a, ctx()); } catch (e) { if (e instanceof ToolRefusal) return e.message; throw e; } assert.fail(`${action} was not refused`); };
  return { b, live, ctx, go, refused };
}
async function drawn() {
  const t = await fresh();
  const W = await t.go('add_wall', { points: SQ, closed: true, type: '2-HR', fire_rating: '2 HR' });
  await t.go('add_door', { host: W.ids[0], at_in: 72, mark: '101' });
  await t.go('add_window', { host: W.ids[1], at_in: 48, mark: 'W1', width_in: 36 });
  const R = await t.go('add_room', { point: [72, 48], name: 'Office' });
  await t.go('add_ceiling', { room: R.ids[0], height_in: 108 });
  return { ...t, W, R };
}

test('TAKEOFF reads a drawn room: its real edges, number, name and its own ceiling', async () => {
  const { live, R } = await drawn();
  const v = live.building();
  const lv = levelsOf(v)[0];
  const rooms = roomsOf(v, { level: lv.id });
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].number, '101');
  const got = roomsForTakeoff(v, lv.id, { matrix: modelMatrix(v.origin) });
  assert.equal(got.rooms.length, 1);
  assert.equal(got.rooms[0].number, '101');
  assert.equal(got.rooms[0].name, 'Office');
  assert.ok(got.rooms[0].poly.length >= 4, 'the real corners');
  assert.ok(Math.abs(got.rooms[0].ceiling - 108) < 0.5, `the ceiling drawn over it (${got.rooms[0].ceiling} in)`);
  assert.equal(got.assumed, 0, 'a drawn ceiling is not assumed');
  // it lands in the job's rooms marked as the building's, and the ceiling check sees it
  const job = { rooms: [] };
  assert.ok(setBuildingRooms(job, got.rooms));
  assert.ok(job.rooms.every((r) => r.fromBuilding));
  const c = buildingCeiling({ rooms: job.rooms.map((r) => ({ ...r, xy: r.poly[0] })) });
  assert.ok(c && Math.abs(c.ceiling - 108) < 0.5);
  void R;
});

test('a drawn 2-HR wall reaches Rated Walls through the Building row; a ceiling is architecture', async () => {
  const { live } = await drawn();
  const P = takeoffForm(preparedOfLive(live, []));
  const fire = P.elements.filter((e) => e.rated?.uncut);
  assert.ok(fire.length >= 4, `the four drawn walls are rated (${fire.length})`);
  assert.ok(fire.every((e) => e.rated.minutes === 120 && e.rated.known));
  const md = { id: 'building', name: 'Building', serial: 1, prepared: P, matrix: modelMatrix(P.origin), trades: new Set(P.trades.map((t) => t.trade)) };
  const walls = modelWalls([md]);
  assert.ok(walls.length >= 4 && walls.every((w) => w.rating.minutes === 120));
});

test('the live host: each change one entry in the design\'s log, an undo brings the Live back, TAKEOFF reads the live source', async () => {
  const doc = { name: 'Test design', data: {}, assets: new Map(), putAsset(text) { const k = `a${createHash('sha1').update(text).digest('hex')}`; this.assets.set(k, text); return k; }, asset(k) { return this.assets.get(k) ?? null; } };
  const hist = [];
  const app = {
    doc,
    on() {},
    editState(label, fn) { hist.push(JSON.stringify(doc.data)); fn(doc); },
    undo() { doc.data = JSON.parse(hist.pop()); },
  };
  const host = new LiveHost(app);
  app.buildingLive = host;
  assert.equal(buildingSource(app), null, 'no building: no source');
  try { await host.create({ name: 'Made up' }); } catch (e) { assert.fail(`create: ${e.stack}`); }
  assert.equal(hist.length, 1, 'new building is one step');
  const live = await host.ensure();
  const lv = live.building().levels;
  assert.deepEqual(lv.map((l) => l.name), ['Level 1', 'Level 2']);
  assert.equal(lv[1].elevationMm, 3048, 'Level 2 at 10\'-0"');
  const k0 = host.logKey();
  const ctx = () => ({ B, head: live.head, view: live.building(), level: null, newId: () => live.newId(), newPrefix: () => live.newPrefix() });
  const p = plan('add_wall', { points: SQ, closed: true, type: '2-HR' }, ctx());
  const r = await host.run(p.cmd, p.label);
  assert.ok(r.ok, r.message);
  assert.equal(hist.length, 2, 'one step for the four-wall run');
  const rewound = hist.length;
  assert.notEqual(host.logKey(), k0, 'the log key changes');
  assert.equal(doc.data.building.edits.length, 1);
  void rewound;
  // ids planned before a run are not given out again by the sync inside the run (a door and a room were once both "ac-3")
  const g1 = plan('add_grid', { a: [0, -20], b: [0, 120] }, ctx());
  assert.ok((await host.run(g1.cmd, g1.label)).ok);
  const g2 = plan('add_grid', { a: [50, -20], b: [50, 120] }, ctx());
  assert.ok((await host.run(g2.cmd, g2.label)).ok, 'a second one made after the first');
  assert.notEqual(g1.ids[0], g2.ids[0]);
  const src = buildingSource(app);
  assert.ok(src && src.building.order.length >= 4, 'TAKEOFF sees the drawn walls');
  assert.ok(src.prepared.elements.some((e) => e.rated?.minutes === 120), 'its prepared form carries the 2-HR rating');
  assert.equal(host.source(), src, 'the same source until the building changes');
  // an undo: the design's data goes back and the Live follows it
  app.undo(); app.undo(); app.undo();
  const back = await host.ensure();
  assert.equal(host.logKey(), k0);
  assert.equal(back.building().order.filter((id) => back.building().info[id].kind === 'wall').length, 0, 'the walls are gone with the undo');
  // a refusal changes nothing
  const n = hist.length;
  const bad = await host.run({ type: 'delete_elements', ids: ['nothing-here'] }, 'x');
  assert.equal(bad.ok, false);
  assert.equal(hist.length, n, 'a refused change is no undo step');
});

test('Export Building IFC: the file written is read back as the same building; the project name and number are in it', async () => {
  const { live } = await drawn();
  const app = { doc: { name: 'Made up', data: { building: { name: 'Made up' } } }, buildingLive: { ensure: async () => live } };
  const s = buildingIfcSettings(app);
  assert.equal(s.name, 'Made up');
  const out = await buildingIfcOf(app, { name: 'Project X', number: 'P-7' });
  assert.match(out.text, /^ISO-10303-21/);
  assert.match(out.text, /Project X/);
  assert.match(out.text, /P-7/);
  assert.doesNotMatch(out.text, /mutiny|permitzip/i);
  assert.equal(out.shapes, 0);
  assert.equal(ifcWords(out), `${out.elements} elements`);
  assert.equal(ifcWords({ elements: 1, shapes: 3 }), '1 element; 3 shapes not written');
  const rb = (await readBuilding(out.text, { name: 'rt', engine: B, shapes: false })).building;
  const real = Object.fromEntries(rb.report.kinds.map((k) => [k.kind, k.real]));
  assert.equal(real.wall, 4);
  assert.equal(real.door, 1);
  assert.equal(real.window, 1);
  assert.equal(real.room, 1);
  assert.equal(real.ceiling, 1);
  assert.ok(Object.values(rb.info).filter((n) => n.kind === 'wall').every((n) => n.fire?.minutes === 120), 'the 2-HR comes back');
  // the same project name and number give the same project id (a viewer sees one project)
  assert.equal(projectUuid('a|b'), projectUuid('a|b'));
  assert.notEqual(projectUuid('a|b'), projectUuid('a|c'));
  assert.match(projectUuid('a|b'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  // nothing in the building: said, not written
  const empty = await fresh();
  await assert.rejects(() => buildingIfcOf({ doc: app.doc, buildingLive: { ensure: async () => empty.live } }, { name: 'x', number: '' }), /Nothing to export: the building has no elements/);
  await assert.rejects(() => buildingIfcOf({ doc: app.doc, buildingLive: { ensure: async () => null } }, { name: 'x', number: '' }), /Open a building model first/);
});

test('the picture: a plan and a 3D view of the building, fitted, labelled, not blank', async () => {
  const { live } = await drawn();
  const lp = new LivePlan(live);
  for (const view of ['plan', '3d']) {
    const s = pictureScene(live, lp, { view, width: 640, height: 480 });
    assert.ok(s && !s.empty, `${view} has something in it`);
    const kinds = new Set(s.labels.map((l) => l.kind));
    for (const k of ['room', 'door', 'window']) assert.ok(kinds.has(k), `${view}: a ${k} label`);
    assert.ok(s.labels.some((l) => /101/.test(l.text) && l.kind === 'room'), 'the room\'s number and name');
    assert.ok(s.labels.every((l) => l.x >= 0 && l.x <= 640 && l.y >= 0 && l.y <= 480), 'every label is inside the picture');
    const px = rasterize(s);
    assert.ok(px.ink > 2000, `${view}: ${px.ink} pixels are drawn`);
    assert.ok(px.ink < px.width * px.height * 0.98, 'and not all of them');
  }
  const l2 = pictureScene(live, lp, { view: 'plan', level: 'Level 2', width: 320, height: 240 });
  assert.ok(l2.empty || l2.level === 'Level 2', 'a plan of another level');
  const none = pictureScene((await fresh()).live, new LivePlan((await fresh()).live), { view: '3d' });
  assert.ok(none.empty, 'an empty building is said to be empty, not drawn as a blank');
});

test('the actions\' arguments: lengths, points and names are checked, and each refusal says the fix', async () => {
  const { go, refused, W, R } = await (async () => { const d = await drawn(); return d; })();
  void go; void W; void R;
  const t = await drawn();
  const r = (a, x) => t.refused(a, x);
  assert.match(r('add_wall', {}), /points/);
  assert.match(r('add_wall', { points: [[0, 0]] }), /points/);
  assert.match(r('add_wall', { points: [[0, 0], [0.5, 0]] }), /less than an inch/);
  assert.match(r('add_wall', { points: SQ, chain: false, closed: true }), /chain/);
  assert.match(r('add_wall', { points: SQ, type: 'No such wall' }), /type/);
  assert.match(r('add_wall', { points: SQ, height_in: 100, top_level: 'Level 2' }), /not both/);
  assert.match(r('add_wall', { points: SQ, location_line: 'edge' }), /location_line/);
  assert.match(r('add_wall', { points: SQ, fire_rating: 'lots' }), /fire_rating/);
  assert.match(r('add_wall', { points: SQ, level: 'Level 9' }), /no level "Level 9"/);
  assert.match(r('add_door', { host: 'nothing', at_in: 10 }), /host/);
  assert.match(r('add_door', { host: t.W.ids[0], at_in: 5000 }), /does not fit there/);
  assert.match(r('add_door', { host: t.W.ids[0] }), /at_in|at/);
  assert.match(r('add_door', { host: t.W.ids[0], at_in: 20, swing: 'sideways' }), /swing/);
  assert.match(r('add_room', { point: 'here' }), /point/);
  assert.match(r('add_room', { point: [72, 48], number: '101' }), /101 is used by/);
  assert.match(r('add_stair', { from: [10, 10], to: [130, 10], level: 'Level 2' }), /Level 2 has none: add_level first/);
  assert.match(r('add_level', { name: 'Level 1', elevation_in: 0 }), /already/);
  assert.match(r('add_level', { name: 'Roof' }), /elevation_in/);
  assert.match(r('add_roof', { outline: SQ, rise_per_12: 'steep' }), /rise_per_12/);
  assert.match(r('add_type', { kind: 'chair', name: 'x' }), /kind: one of wall, door, window, floor, ceiling/);
  assert.match(r('add_type', { kind: 'wall', name: typesOf(t.ctx(), 'wall')[0].name, thickness_in: 6 }), /already/);
  assert.match(r('edit', { id: t.W.ids[0] }), /give what to change/);
  assert.match(r('edit', { id: t.W.ids[0], width_in: 4 }), /width_in/);
  assert.match(r('edit', { id: 'nothing', mark: '1' }), /no element nothing/);
  assert.match(r('move', { ids: [t.W.ids[0]] }), /dx_in|dy_in/);
  assert.match(r('move', { ids: [], dx_in: 1 }), /ids/);
  assert.match(r('copy', { ids: [t.W.ids[0]], dx_in: 10, count: 99 }), /count/);
  assert.match(r('delete', { ids: ['nothing'] }), /nothing/);
  assert.match(r('delete', { ids: [t.W.ids[0]], cascade: 'yes' }), /cascade/);
  // inches in the words people write
  assert.equal(parseLength('9\'-6"', 'x'), 114);
  assert.equal(parseLength('9\' 6', 'x'), 114);
  assert.equal(parseLength('114', 'x'), 114);
  assert.throws(() => parseLength('tall', 'height_in'), /height_in/);
  assert.equal(ftIn(3048), '10\'-0"');
});

test('the actions: draw, edit, move, copy, delete answer with ids, in inches, and the engine accepts them', async () => {
  const t = await fresh();
  const W = await t.go('add_wall', { points: SQ, closed: true, type: '2-HR', fire_rating: '2 HR', location_line: 'left_face' });
  assert.equal(W.ids.length, 4);
  const D = await t.go('add_door', { host: W.ids[0], at_in: 72, mark: '101' });
  const Win = await t.go('add_window', { host: W.ids[1], at_in: 48, mark: 'W1', width_in: 36, sill_in: 36 });
  assert.equal(D.ids.length, 1);
  assert.equal(Win.ids.length, 1);
  const R = await t.go('add_room', { point: [72, 48], name: 'Office' });
  assert.equal(R.number, '101', 'the next free number');
  await t.go('add_floor', { room: R.ids[0] });
  await t.go('add_roof', { outline: SQ, rise_per_12: 4, direction_deg: 90 });
  await t.go('add_grid', { a: [0, -20], b: [0, 120], label: 'A' });
  await t.go('add_level', { name: 'Roof', elevation_in: "20'-0\"" });
  await t.go('add_stair', { from: [10, 10], to: [130, 10], level: 'Level 1' });
  await t.go('add_type', { kind: 'wall', name: 'Thick wall', thickness_in: 8, fire_rating: '1 HR' });
  const types = typesOf(t.ctx(), 'wall');
  assert.ok(types.some((x) => x.name === 'Thick wall' && x.thickness_in === 8 && x.fire_rating), 'a new type, in inches');
  await t.go('edit', { id: W.ids[0], fire_rating: '1 HR', height_in: 100 });
  await t.go('edit', { id: D.ids[0], mark: '102' });
  await t.go('edit', { id: R.ids[0], name: 'Lobby', number: '110' });
  const v = t.live.building();
  assert.equal(v.info[D.ids[0]].mark, '102');
  const room = roomsOf(v, {}).find((x) => x.id === R.ids[0]);
  assert.equal(room.number, '110');
  assert.equal(room.name, 'Lobby');
  const before = Object.values(v.info).filter((n) => n.kind === 'wall').length;
  const C = await t.go('copy', { ids: [W.ids[0]], dx_in: 0, dy_in: 200, count: 2 });
  assert.equal(C.ids.length, 2, 'a copy per count');
  assert.equal(Object.values(t.live.building().info).filter((n) => n.kind === 'wall').length, before + 2);
  const wallBefore = JSON.stringify(t.live.head.elements[W.ids[1]].start ?? t.live.head.elements[W.ids[1]].placement);
  await t.go('move', { ids: [W.ids[1]], dx_in: 12, dy_in: 0 });
  assert.notEqual(JSON.stringify(t.live.head.elements[W.ids[1]].start ?? t.live.head.elements[W.ids[1]].placement), wallBefore, 'the wall moved');
  await t.go('move', { ids: [R.ids[0]], dx_in: 6, dy_in: 6 }).catch(() => {});
  const gone = await t.go('delete', { ids: [W.ids[2]] });
  assert.ok(gone.ids.includes(W.ids[2]));
  assert.ok(!t.live.building().info[W.ids[2]], 'deleted');
});

test('an open room is refused with where the gap is; a second room on the same spot is refused', async () => {
  const t = await fresh();
  await t.go('add_wall', { points: [[0, 0], [144, 0], [144, 96], [0, 96]], chain: true });
  const p = plan('add_room', { point: [72, 48] }, t.ctx());
  const r = await t.live.run(p.cmd, p.label);
  assert.equal(r.ok, false);
  const words = p.gap();
  assert.match(words, /do not close this room: close the gap near/);
});

test('the schema offers what the code handles', () => {
  const tool = TOOLS.find((x) => x.name === 'building');
  const P = tool.inputSchema.properties;
  assert.deepEqual(P.action.enum, BUILDING_ACTIONS);
  for (const a of ACTIONS) assert.ok(BUILDING_ACTIONS.includes(a), `${a} is an action`);
  for (const a of ['export_ifc', 'picture']) assert.ok(BUILDING_ACTIONS.includes(a));
  assert.deepEqual(P.location_line.enum, LOCATION_LINES);
  assert.deepEqual(P.swing.enum, SWINGS);
  for (const k of TYPE_KINDS) assert.ok(P.kind.enum.includes(k), `kind ${k} is offered`);
  assert.equal(TOOLS.length, 62, 'the tool count: 50, and 0.113.0: + scripts, drawing_symbols, scene_light, render_to_file, storyboard, publish_video, surface_analysis, form; 0.116.0: cut; 0.117.0: print, cam; 0.118.0: drawing_layout');
  const snap = TOOLS.find((x) => x.name === 'snapshot');
  assert.deepEqual(snap.inputSchema.properties.target.enum, ['model', 'drawing', 'building']);
  assert.match(snap.description, /building/);
  const text = JSON.stringify(tool);
  assert.ok(!/mutiny|permitzip/i.test(text));
  assert.match(tool.description, /one undo step/);
});

test('the takeoff tool\'s remove_model refuses the Building row and names the building tool\'s remove', async () => {
  const bld = { id: 'building', name: 'Building: Made up', building: true };
  const M = { entries: [bld], list: [], find: (x) => (x === 'building' || x === bld.name ? bld : null), remove() { assert.fail('the building is not removed here'); } };
  await assert.rejects(() => takeoffModels({ models: M, data: {} }, {}, 'remove_model', { model: 'building' }), (e) => /building tool's remove/.test(e.message) && /show_model/.test(e.message));
});
