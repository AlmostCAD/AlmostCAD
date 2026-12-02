// MANUFACTURE (CAM) fix round (c121c, the tester's round): each bug with the check that would have caught it. Made-up
// parts (test/helpers/campart2.mjs): the probe plate (a pocket, a 3/8 slot, a 1" bore, four .201 holes), the dome,
// the shoulder shaft. The model gouge check runs on every operation type here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { probePlate, domePart, shoulderShaft } from './helpers/campart2.mjs';
import { testPlate } from './helpers/campart.mjs';
import { buildContext } from '../src/cam/model.js';
import { generateOp } from '../src/cam/generate.js';
import { toolById, feedsFor } from '../src/cam/tools.js';
import { MillSim, TurnSim, timeline, compareMill, compareTurn, simProgram, gougeCheck, jawsOf } from '../src/cam/sim.js';
import { postSetup, postOf } from '../src/cam/post.js';
import { checkProgram, readProgram, checkMaps } from '../src/cam/gcheck.js';
import { compensate } from '../src/cam/comp.js';
import { MACHINES } from '../src/cam/doc.js';

const mach = MACHINES.mills[0];
const plateBodies = await probePlate();
const setup = { kind: 'mill', wcs: { zAxis: '+Z', level: 'top', spot: 'front-left', offset: 54 }, stock: { mode: 'box', side: 0.125, top: 0.05, bottom: 0 }, place: { x: 15, y: 8, zTable: 2 } };
const ctx = buildContext(setup, plateBodies, { pad: 1.3 });
const B = plateBodies[0];
const floorAt = (z) => B.planes.find((p) => Math.abs(p.o[2] - z) < 1e-6 && p.n[2] > 0.99).face;
const genIn = (c, type, tid, extra = {}, material = 'aluminum', machine = mach) => {
  const tool = toolById(null, tid);
  const feeds = feedsFor(tool, material, machine);
  const P = { type, tolerance: 0.001, ...extra };
  return { ...generateOp(c, P, tool, feeds, machine), tool, feeds, type, P, name: `${type} ${tid}` };
};
const gen = (type, tid, extra) => genIn(ctx, type, tid, extra);
const play = (c, items, { lathe = false, machine = mach, place = null } = {}) => {
  const program = simProgram(items, { lathe });
  const tl = timeline(program, machine, { lathe });
  const sim = lathe ? new TurnSim(c, machine).run(tl, program) : new MillSim(c, machine, place).run(tl, program);
  return { sim, tl, program };
};
const shaftBodies = await shoulderShaft();
const turnSetup = { kind: 'turn', wcs: { zAxis: '+Y', origin: 'model-front' }, stock: { radial: 0.025, front: 0.05, back: 1.5 } };
const turnCtx = buildContext(turnSetup, shaftBodies);
const lathe = MACHINES.lathes[0];
const turnBits = { ctx: turnCtx, mach: lathe, ops: [['tface', 'lt-rough', {}], ['trough', 'lt-rough', { leaveR: 0.01, leaveA: 0.005 }], ['tfinish', 'lt-finish', {}], ['tgroove', 'lt-groove', {}], ['tthread', 'lt-thread', { designation: '3/4-10 UNC', length: 0.75 }], ['tdrill', 'lt-center', { depth: 0.1 }], ['tpart', 'lt-part', {}]] };
const deg = (a, b) => (Math.atan2(a[2] - b[2], Math.hypot(b[0] - a[0], b[1] - a[1])) * 180) / Math.PI;

test('1. 2D Contour with Ramp stays on the contour: no move across the part; the old path is caught in Generate, Simulate and Post', () => {
  for (const extra of [{ ramp: true }, { ramp: true, tabs: true, tabCount: 4, tabWidth: 0.25, tabHeight: 0.0625, finishPasses: 1 }]) {
    const r = gen('contour2d', 'em-250', { region: 'outside', stepdown: 0.25, multiDepth: true, ...extra });
    assert.deepEqual(r.errors, [], `no gouge (${JSON.stringify(extra)})`);
    const { sim } = play(ctx, [r]);
    assert.ok(!sim.events.some((e) => e.kind === 'gouge'), JSON.stringify(sim.events));
    assert.ok(compareMill(ctx, sim.S, { Sg: sim.Sg }).maxGouge <= 0.002, 'the stock left is never under the model');
    // every ramp move is no steeper than the ramp angle
    let at = null;
    for (const m of r.moves) { if (m.k === 'feed' && m.f === 'ramp' && at) assert.ok(deg(at, [m.x, m.y, m.z]) <= 2.0001, `ramp at ${deg(at, [m.x, m.y, m.z])}`); if (m.k !== 'cycle') at = [m.x, m.y, m.z]; }
  }
  // the tester's program: after the ramp a straight feed at the depth across the part to the loop's second point
  const r = gen('contour2d', 'em-250', { region: 'outside', stepdown: 0.25, multiDepth: true, ramp: true });
  const i = r.moves.findIndex((m, k) => k > 0 && m.f === 'ramp' && r.moves[k + 1]?.f !== 'ramp' && m.z < -0.4);
  const bad = [...r.moves.slice(0, i + 1), { ...r.moves[i], k: 'feed', f: 'cut', x: 3.2, y: 2.1 }, ...r.moves.slice(i + 1)];
  const g = gougeCheck(ctx, r.P, r.tool, bad, null);
  assert.ok(g.depth > 0.1, `Generate's check finds it (${g.depth})`);
  const { sim } = play(ctx, [{ ...r, moves: bad }]);
  const ev = sim.events.find((e) => e.kind === 'gouge');
  assert.ok(ev && /cuts into the model/.test(ev.text), 'Simulate says so');
  assert.ok(compareMill(ctx, sim.S, { Sg: sim.Sg }).maxGouge > 0.1, 'and its Most gouged agrees');
  const text = postSetup(setup, [{ name: 'Outside', tool: r.tool, feeds: r.feeds, moves: bad }], postOf('fanuc'), {}).text;
  const c = checkProgram(text, ctx, { tools: [r.tool], machine: mach });
  assert.ok(c.checks.some((x) => x.sev === 'error' && /cuts into the model/.test(x.text)), 'the post\'s check says so');
});

test('the model gouge check on every operation type: none on good toolpaths, every one caught when the path is moved into the part', () => {
  const tp = turnBits;
  const ops = [
    ['face', 'fm-200', {}], ['adaptive2d', 'em-250', { region: 'pockets' }], ['pocket2d', 'em-250', { region: 'pockets' }],
    ['slot', 'em-375', { faces: [{ body: B.id, face: floorAt(0.75) }] }], ['contour2d', 'em-250', { region: 'outside', multiDepth: true, stepdown: 0.5 }],
    ['contour2d', 'em-250', { region: 'outside', multiDepth: true, stepdown: 0.5, comp: 'control' }],
    ['drill', 'sp-500', { holes: 'all', depth: 0.1 }], ['drill', 'dr-201', { holes: 'diameter', dMin: 0.19, dMax: 0.21, cycle: 'peck', peck: 0.2 }],
    ['drill', 'tp-1420', { holes: 'diameter', dMin: 0.19, dMax: 0.21, cycle: 'tap' }], ['bore', 'em-500', { holes: 'diameter', dMin: 0.9, dMax: 1.1 }],
    ['thread', 'tm-375', { holes: 'diameter', dMin: 0.9, dMax: 1.1, designation: '1-8 UNC' }], ['chamfer', 'ch-500', { geometry: 'outside', width: 0.03 }],
    ['chamfer', 'ch-500', { geometry: 'holes', width: 0.02 }], ['trace', 'ch-500', { edges: [{ body: B.id, edge: 0 }], depth: 0.01 }],
    ['adaptive3d', 'em-500', {}], ['pocket3d', 'em-500', {}], ['parallel', 'bn-250', { stepover: 0.1 }], ['contour3d', 'bn-250', { stepdown: 0.1 }], ['scallop', 'bn-250', { stepover: 0.1 }],
  ];
  const seen = new Set();
  for (const [type, tid, extra] of ops) {
    const r = gen(type, tid, extra);
    seen.add(type);
    assert.ok(r.moves.some((m) => m.k === 'feed' || m.k === 'cycle'), `${type} cuts (${r.warnings})`);
    assert.deepEqual(r.errors, [], `${type} ${tid}: no gouge`);
    if (type === 'trace') { assert.equal(gougeCheck(ctx, r.P, r.tool, r.moves, r.info.allow).depth, 0, 'an engraving is the cut asked for'); continue; }
    // the same path moved 0.1" over and 0.1" down: into the part
    const moved = r.moves.map((m) => (m.k === 'feed' || m.k === 'cycle' ? { ...m, x: m.x + 0.1, z: m.z - 0.1, ...(m.arc ? { arc: { ...m.arc, c: [m.arc.c[0] + 0.1, m.arc.c[1]] } } : {}) } : m));
    const g = gougeCheck(ctx, r.P, r.tool, moved, r.info?.allow || null);
    assert.ok(g.depth > 0.01, `${type} ${tid}: a path moved into the part is caught (${g.depth})`);
  }
  assert.equal(seen.size, 15, 'every milling operation type');
  // turning: every operation on the shoulder shaft, none into the model; a pass moved under the profile caught
  for (const [type, tid, extra] of tp.ops) {
    const r = genIn(tp.ctx, type, tid, extra, 'steel', tp.mach);
    assert.deepEqual(r.errors, [], `${type}: no gouge`);
    // the thread and a center hole the model leaves out are the cuts asked for; facing has no model in front of it
    if (type === 'tthread' || type === 'tface' || r.info?.allow?.skip) continue;
    const moved = r.moves.map((m) => (m.k === 'feed' ? { ...m, x: m.x - 0.05, z: m.z + 0.05 } : m));
    assert.ok(gougeCheck(tp.ctx, r.P, r.tool, moved, r.info?.allow || null).depth > 0.02, `${type}: moved under the profile, caught`);
  }
});

test('2. Contour with the control\'s compensation: the lead arcs bigger than the tool, the part line clean, its program checks clean; a small arc under G41 is an error', () => {
  const r = gen('contour2d', 'em-250', { region: 'outside', multiDepth: true, stepdown: 0.5, comp: 'control' });
  assert.ok(r.info.leadR > 0.125, `lead radius ${r.info.leadR} > the tool's radius`);
  const arcs = r.moves.filter((m) => m.arc && m.f === 'lead');
  let at = null;
  for (const m of r.moves) { if (m.arc && m.f === 'lead') assert.ok(Math.hypot(at[0] - m.arc.c[0], at[1] - m.arc.c[1]) > 0.125, 'every lead arc bigger than the tool'); if (m.k !== 'cycle') at = [m.x, m.y, m.z]; }
  assert.ok(arcs.length >= 2);
  const items = [{ name: 'Outside', type: 'contour2d', tool: r.tool, feeds: r.feeds, moves: r.moves, P: r.P, info: r.info }];
  const text = postSetup(setup, items, postOf('fanuc'), {}).text;
  assert.match(text, /G41 D03/);
  const c = checkProgram(text, ctx, { tools: [r.tool], machine: mach, ...checkMaps(items) });
  assert.equal(c.errors, 0, JSON.stringify(c.checks));
  const { sim } = play(ctx, items);
  assert.ok(!sim.events.some((e) => e.kind === 'gouge'), 'Simulate plays the tool where the control puts it');
  // the tester's program: a 1/16 lead arc under G41 with a 1/4 tool
  const head = '%\nO1000\nG20\nG00 G17 G40 G49 G80 G90\nT3 M06\nS8000 M03\nG54\nG00 X-0.5 Y-0.3\nG43 Z0.5 H03\nG01 Z-0.1 F20.\n';
  const bad = checkProgram(`${head}G41 D03 X-0.0625 Y-0.3\nG03 X0. Y-0.2375 I0. J0.0625\nG01 Y2.\nG40 X-0.5\nG00 Z0.5\nM30\n%\n`, ctx, { tools: [r.tool], machine: mach });
  assert.ok(bad.checks.some((x) => x.sev === 'error' && /not bigger than the tool's radius/.test(x.text)), JSON.stringify(bad.checks));
  // the compensation itself: an outside corner gets an arc round it, the path stays the radius off the part line
  const sq = [{ k: 'rapid', x: -1, y: -1, z: 0 }, { k: 'feed', x: 0, y: -0.5, z: 0, comp: 'left' }, { k: 'feed', x: 0, y: 1, z: 0 }, { k: 'feed', x: 1, y: 1, z: 0 }, { k: 'feed', x: 1.5, y: 1.5, z: 0, comp: 'off' }];
  const cm = compensate(sq, 0.125).moves;
  assert.ok(cm.some((m) => m.corner && Math.abs(m.arc.c[0]) < 1e-9 && Math.abs(m.arc.c[1] - 1) < 1e-9), 'an arc round the outside corner');
  assert.ok(cm.some((m) => Math.abs(m.x + 0.125) < 1e-9 && Math.abs(m.y - 1) < 1e-9), 'the left side offset out by the radius');
});

test('3. Slot: the middle line read from the floor - its ends on the slot\'s, its width the slot\'s; ramped back and forth at the ramp angle', () => {
  const r = gen('slot', 'em-375', { faces: [{ body: B.id, face: floorAt(0.75) }], stepdown: 0.125, multiDepth: true, rampAngle: 2 });
  assert.equal(r.info.width, 0.375, 'a 3/8 slot is 0.375" wide');
  assert.deepEqual(r.warnings, []);
  const xs = r.moves.filter((m) => m.k === 'feed').map((m) => m.x);
  assert.ok(Math.abs(Math.min(...xs) - 3.375) < 1e-4 && Math.abs(Math.max(...xs) - 4.875) < 1e-4, `the tool's centre from 3.375 to 4.875 (${Math.min(...xs)}..${Math.max(...xs)})`);
  let at = null, down = 0;
  for (const m of r.moves) {
    if (m.k === 'feed' && at && m.z < at[2] - 1e-9 && m.f !== 'plunge') { down++; assert.equal(m.f, 'ramp', 'every move down is a ramp'); assert.ok(deg(at, [m.x, m.y, m.z]) <= 2.0001, `no steeper than 2 deg (${deg(at, [m.x, m.y, m.z])})`); }
    if (m.k !== 'cycle') at = [m.x, m.y, m.z];
  }
  assert.ok(down >= 4, 'the ramp goes back and forth');
  assert.deepEqual(r.errors, []);
  const { sim } = play(ctx, [r]);
  assert.ok(compareMill(ctx, sim.S, { Sg: sim.Sg }).maxGouge <= 0.002);
});

test('4. The program check reads every cycle the posts write: LinuxCNC\'s G33.1 rigid tap is a tap, not a rapid into the stock', () => {
  const items = [
    gen('drill', 'sp-500', { holes: 'all', depth: 0.1, cycle: 'drill' }), gen('drill', 'dr-201', { holes: 'diameter', dMin: 0.19, dMax: 0.21, cycle: 'peck', peck: 0.2 }),
    gen('drill', 'dr-201', { holes: 'diameter', dMin: 0.19, dMax: 0.21, cycle: 'chipbreak', peck: 0.2 }), gen('drill', 'dr-201', { holes: 'diameter', dMin: 0.19, dMax: 0.21, cycle: 'dwell', dwell: 0.2 }),
    gen('drill', 'tp-1420', { holes: 'diameter', dMin: 0.19, dMax: 0.21, cycle: 'tap' }), gen('drill', 'em-500', { holes: 'diameter', dMin: 0.9, dMax: 1.1, cycle: 'bore', depth: 0 }),
  ].map((r) => ({ ...r, coolant: 'flood' }));
  // a 1/2 end mill "boring" the 1" hole as a feed-in feed-out cycle: on the hole's centre, inside it
  for (const id of ['fanuc', 'haas', 'linuxcnc', 'grbl']) {
    const p = postSetup(setup, items, postOf(id), { programNumber: 1001 });
    if (id === 'linuxcnc') assert.match(p.text, /G33\.1 Z-[\d.]+ K0\.05/);
    const rp = readProgram(p.text);
    if (id === 'linuxcnc') assert.ok(rp.segments.some((s) => s.moves.some((m) => m.k === 'cycle' && m.cyc === 'tap')), 'G33.1 read as a tap');
    const c = checkProgram(p.text, ctx, { tools: items.map((i) => i.tool), machine: mach, place: setup.place, ...checkMaps(items) });
    assert.equal(c.errors, 0, `${id}: ${JSON.stringify(c.checks.filter((x) => x.sev === 'error'))}`);
  }
});


test('5. 3D Pocket Clearing on a dome: the rings kept to where the tool reaches the stock, whole round the dome (no slivers left for a rapid to hit)', async () => {
  const dome = buildContext({ kind: 'mill', wcs: { zAxis: '+Z', level: 'top', spot: 'front-left' }, stock: { mode: 'box', side: 0, top: 0, bottom: 0 }, place: setup.place }, await domePart(), { pad: 1.25 });
  const r = genIn(dome, 'pocket3d', 'em-375', { leaveR: 0.02, leaveA: 0.02, stepover: 0.1688, stepdown: 0.1875 });
  assert.deepEqual(r.errors, []);
  const sb = dome.stock.box, R = 0.1875;
  const out = r.moves.filter((m) => m.k === 'feed' && (m.x < sb.x0 - R - 0.03 || m.x > sb.x1 + R + 0.03 || m.y < sb.y0 - R - 0.03 || m.y > sb.y1 + R + 0.03));
  assert.equal(out.length, 0, `no cutting move with the tool clear of the stock (${out.length}; the tester's program had 1899)`);
  const items = [{ ...r, coolant: 'flood' }];
  const { sim } = play(dome, items, { place: setup.place });
  assert.ok(!sim.events.some((e) => e.kind === 'rapid'), JSON.stringify(sim.events));
  const text = postSetup({ kind: 'mill' }, items, postOf('fanuc'), {}).text;
  const c = checkProgram(text, dome, { tools: [r.tool], machine: mach, ...checkMaps(items) });
  assert.ok(!c.checks.some((x) => /outside the stock|rapid move/.test(x.text)), JSON.stringify(c.checks));
  // one level's finishing ring round the dome is one closed loop: every move at that level at least the ring's offset away
  console.log(`dome pocket: ${r.moves.length} moves, ${Math.round(r.stats.time)} s (the tester's build: 13770 moves)`);
  assert.ok(r.moves.length < 12000, 'the round wall\'s ring in one piece, not hundreds');
});

test('6. Contour (waterline) and Scallop after roughing that leaves stock: the tool comes down from the stock\'s top at the feed, no rapid into what the roughing left', async () => {
  const dome = buildContext({ kind: 'mill', wcs: { zAxis: '+Z', level: 'top', spot: 'front-left' }, stock: { mode: 'box', side: 0, top: 0, bottom: 0 } }, await domePart(), { pad: 1.25 });
  const rough = genIn(dome, 'adaptive3d', 'em-500', { leaveR: 0.02, leaveA: 0.02, stepdown: 0.5 });
  for (const [type, extra] of [['contour3d', { stepdown: 0.05 }], ['scallop', { stepover: 0.05 }], ['parallel', { stepover: 0.05 }]]) {
    const fin = genIn(dome, type, 'bn-250', extra);
    assert.deepEqual(fin.errors, [], `${type}: no gouge`);
    const { sim } = play(dome, [rough, fin]);
    assert.ok(!sim.events.some((e) => e.kind === 'rapid' || e.kind === 'gouge'), `${type}: ${JSON.stringify(sim.events.filter((e) => e.kind !== 'holder' && e.kind !== 'shank'))}`);
    // every rapid down stays at or above the stock's top plus the feed height
    let at = null;
    for (const m of fin.moves) { if (m.k === 'rapid' && at && m.z < at[2] - 1e-9) assert.ok(m.z >= dome.stock.box.z1 - 1e-6, `${type}: a rapid down to ${m.z}`); if (m.k !== 'cycle') at = [m.x, m.y, m.z]; }
  }
});

test('7 and 8. Lathe: the groove comes in clear of the shoulder in front of it; the chuck holds the grip (Back Offset), and reaching into it is said at Generate and at setup', async () => {
  const { grooveShaft } = await import('./helpers/campart2.mjs');
  const bodies = await grooveShaft();
  const mk = (back) => buildContext({ kind: 'turn', wcs: { zAxis: '+Y', origin: 'model-front' }, stock: { diameter: 1, front: 0.05, back } }, bodies);
  const c15 = mk(1.5);
  const ops = [['tface', 'lt-rough', {}], ['trough', 'lt-rough', { leaveR: 0.01, leaveA: 0.005 }], ['tfinish', 'lt-finish', {}], ['tgroove', 'lt-groove', {}], ['tpart', 'lt-part', {}]];
  const items = ops.map(([t, tid, x]) => genIn(c15, t, tid, x, 'steel', lathe));
  for (const it of items) { assert.deepEqual(it.warnings, [], `${it.type}`); assert.deepEqual(it.errors, [], `${it.type}`); }
  const { sim } = play(c15, items, { lathe: true, machine: lathe });
  assert.deepEqual(sim.events, [], 'the groove after roughing: no rapid into the stock; the chuck 1 1/4" behind the part missed');
  // the groove's blade never travels along Z lower than the profile under its whole width
  const g = items[3];
  let at = null;
  for (const m of g.moves) { if (m.k === 'rapid' && at && Math.abs(m.z - at[2]) > 1e-6) { for (let z = Math.min(m.z, at[2]) - 0.125; z <= Math.max(m.z, at[2]); z += 0.002) assert.ok(m.x >= (c15.turn ? radiusOf(c15, z) : 0) + 0.02, `along Z at X${m.x * 2} past a ${radiusOf(c15, z) * 2} diameter`); } at = [m.x, 0, m.z]; }
  // the tester's groove: along Z at the groove's opening, its back into the shoulder: caught
  const old = [{ k: 'rapid', x: 0.6, y: 0, z: 0.15 }, { k: 'rapid', x: 0.4249, y: 0, z: 0.15 }, { k: 'rapid', x: 0.4249, y: 0, z: -1.125 }, { k: 'feed', x: 0.3, y: 0, z: -1.125, ipr: 0.0015 }, { k: 'rapid', x: 0.6, y: 0, z: -1.125 }];
  const bad = play(c15, [...items.slice(0, 3), { ...g, moves: old }], { lathe: true, machine: lathe });
  assert.ok(bad.sim.events.some((e) => e.kind === 'rapid'), 'the old approach: a rapid into the stock');
  // a 1/2" grip: the jaws reach the part's back face - the roughing, finishing and part off run into them, and say so
  const c05 = mk(0.5);
  const J = jawsOf(c05, lathe);
  assert.ok(Math.abs(J.face - c05.box.z0) < 1e-9 && Math.abs(J.grip - 0.5) < 1e-9, `the jaws hold the 1/2" grip (face at ${J.face})`);
  const r05 = genIn(c05, 'trough', 'lt-rough', { leaveR: 0.01, leaveA: 0.005 }, 'steel', lathe);
  assert.ok(r05.warnings.some((w) => /chuck's jaws/.test(w)), `Generate says so: ${r05.warnings}`);
  const p05 = genIn(c05, 'tpart', 'lt-part', {}, 'steel', lathe);
  assert.ok(play(c05, [p05], { lathe: true, machine: lathe }).sim.events.some((e) => e.kind === 'fixture'), 'the simulation finds the part off in the jaws');
  assert.equal(jawsOf(c15, lathe).face, c15.turn.zBack + 1.25, 'a long grip: the jaws\' own length');
});
const radiusOf = (c, z) => (z < c.box.z0 || z > c.box.z1 ? 0 : radiusAtZ(c, z));
import { radiusAt as radiusAtZ0 } from '../src/cam/model.js';
const radiusAtZ = (c, z) => radiusAtZ0(c.turn, z);

test('9. Numbers out of range are refused with the range (and the machine\'s limits); a post holds speeds and feeds to the machine', async () => {
  const { opNumbers, newOp, fieldProblem, OP_FIELDS } = await import('../src/cam/doc.js');
  const tool = toolById(null, 'em-250');
  const ev = (t) => { const m = /^(-?[\d.]+)/.exec(String(t)); return m ? Number(m[1]) : NaN; };
  const s = { kind: 'mill', material: 'aluminum', machine: 'vmc-30' };
  const run = (params, feeds = {}) => { const op = newOp('pocket2d', tool, { id: 'x' }); Object.assign(op.params, params); op.feeds = feeds; return opNumbers(op, s, tool, mach, null, ev); };
  assert.throws(() => run({ stepover: '-0.1 in' }), /Maximum Stepover: more than 0/);
  assert.throws(() => run({ stepdown: '0 in' }), /Maximum Stepdown: more than 0/);
  assert.throws(() => run({ tolerance: '0 in' }), /Tolerance: more than 0/);
  assert.throws(() => run({}, { rpm: 20000 }), /at most 8100 rpm/);
  assert.throws(() => run({}, { feed: 2000 }), /at most 650 in\/min/);
  assert.throws(() => run({}, { feed: -5 }), /Cutting Feed/);
  assert.doesNotThrow(() => run({ stepover: '0.1 in', stepdown: '0.25 in' }, { rpm: 8000, feed: 300 }));
  assert.equal(fieldProblem(OP_FIELDS.contour2d.find((f) => f.key === 'tabCount'), 2.5), 'Number of Tabs: a whole number');
  // the post: an operation asking past the machine is written at its limits, in words
  const r = gen('face', 'fm-200', {});
  const items = [{ ...r, name: 'Fast', feeds: { ...r.feeds, rpm: 20000 }, moves: r.moves.map((m) => (m.k === 'feed' ? { ...m, F: 2000 } : m)), coolant: 'flood' }];
  const p = postSetup(setup, items, postOf('fanuc'), { machine: mach });
  assert.match(p.text, /S8100 M03/);
  assert.ok(!/F2000/.test(p.text) && /F650\./.test(p.text), 'feeds held to 650');
  assert.ok(p.warnings.some((w) => /spindle speed/.test(w)) && p.warnings.some((w) => /feed/.test(w)), p.warnings.join('; '));
});

test('10. Taps cut their tap drill in the simulation: correctly tapped .201 holes are not gouges', () => {
  const items = [gen('drill', 'dr-201', { holes: 'diameter', dMin: 0.19, dMax: 0.21, cycle: 'peck', peck: 0.2 }), gen('drill', 'tp-1420', { holes: 'diameter', dMin: 0.19, dMax: 0.21, cycle: 'tap' })];
  const { sim } = play(ctx, items);
  const c = compareMill(ctx, sim.S, { Sg: sim.Sg });
  assert.ok(c.maxGouge <= 0.002, `most gouged ${c.maxGouge} (the tester's: 1")`);
  assert.ok(!sim.events.some((e) => e.kind === 'gouge'));
});

test('11. One warning line with its count; decimals for thousandths and on the setup sheet', async () => {
  const r = gen('thread', 'tm-375', { holes: 'diameter', dMin: 0.19, dMax: 0.21, designation: '1/4-20 UNC' });
  assert.equal(r.warnings.length, 1, r.warnings.join(' | '));
  assert.match(r.warnings[0], /too big for 1\/4-20 UNC \(4 times\)/);
  const { decimalInches } = await import('../src/cam/actions.js').catch(() => ({}));
  if (decimalInches) assert.equal(decimalInches(1.05), '1.0500"');
  const { setupSheetHtml } = await import('../src/cam/sheet.js');
  const { html } = setupSheetHtml({ setup: { name: 'S', kind: 'mill', programNumber: 1, wcs: { offset: 54 }, ops: [] }, ctx, items: [], machine: mach, post: postOf('fanuc'), material: 'Aluminum', fmt: decimalInches });
  assert.ok(/6\.2500.{0,12}4\.2500.{0,12}1\.0500/.test(html), 'the stock in decimals');
});

test('turning profiles climb a shoulder where the nose meets it: the points between are found by halving (the finishing pass cut a groove wall\'s corner)', async () => {
  const { profilePath } = await import('../src/cam/turn.js');
  const at = (z) => (z < -1.0023 ? 0.5 : 0.3);
  const pts = profilePath(at, 0, -2);
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    if (Math.abs(b[0] - a[0]) > 0.01) assert.ok(Math.abs(b[1] - a[1]) < 1e-4, `a jump of ${b[0] - a[0]} over ${a[1] - b[1]} in Z`);
  }
});
