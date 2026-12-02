// MANUFACTURE (CAM), milling: the made-up test plate (a pocket, a slot, holes, a bore, a blind tap drill hole) set up on
// the 3-axis mill, every operation generated, the program simulated on the stock and the stock left measured against the
// model, posted for the four mill controls and every program checked. Prints the toolpath times.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testPlate } from './helpers/campart.mjs';
import { buildContext } from '../src/cam/model.js';
import { generateOp } from '../src/cam/generate.js';
import { toolById, feedsFor } from '../src/cam/tools.js';
import { MillSim, timeline, compareMill } from '../src/cam/sim.js';
import { postSetup, postOf, fmtNum } from '../src/cam/post.js';
import { checkProgram, readProgram, checkMaps } from '../src/cam/gcheck.js';
import { MACHINES } from '../src/cam/doc.js';

const bodies = await testPlate();
const setup = { kind: 'mill', wcs: { zAxis: '+Z', level: 'top', spot: 'front-left', offset: 54 }, stock: { mode: 'box', side: 0.0625, top: 0.05, bottom: 0 }, place: { x: 15, y: 8, zTable: 2 } };
const ctx = buildContext(setup, bodies, { pad: 1.3 });
const mach = MACHINES.mills[0];
const b = bodies[0];
const floor = (z) => b.planes.find((p) => Math.abs(p.o[2] - z) < 1e-6 && p.n[2] > 0.99).face;
const gen = (type, tid, extra = {}) => {
  const tool = toolById(null, tid);
  const feeds = feedsFor(tool, 'aluminum', mach);
  const P = { type, tolerance: 0.001, ...extra };
  const r = generateOp(ctx, P, tool, feeds, mach);
  return { ...r, tool, feeds, type, P, name: `${type} ${tid}` };
};
const secs = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

test('the plate in its WCS: the stock round the model, the holes found by their round faces', () => {
  assert.deepEqual([ctx.stock.box.x1 - ctx.stock.box.x0, ctx.stock.box.y1 - ctx.stock.box.y0].map((v) => +v.toFixed(4)), [6.125, 4.125], 'stock: the model plus 1/16 a side');
  assert.ok(Math.abs(ctx.stock.box.z1) < 1e-9, 'the WCS on the stock\'s top');
  assert.ok(Math.abs(ctx.box.z1 + 0.05) < 1e-6, 'the model\'s top 0.05 under the stock\'s');
  const ds = ctx.holes.map((h) => +h.d.toFixed(3)).sort();
  assert.deepEqual(ds, [0.201, 0.25, 0.25, 0.75], 'four holes by their diameters');
  const blind = ctx.holes.find((h) => Math.abs(h.d - 0.201) < 1e-3);
  assert.ok(Math.abs(blind.zTop - blind.zBottom - 0.5) < 1e-3, 'the blind hole 1/2 deep');
});

test('every milling operation works out a toolpath on the plate', () => {
  const ops = [
    ['face', 'fm-200', {}], ['adaptive2d', 'em-250', { region: 'pockets' }], ['pocket2d', 'em-250', { region: 'faces', faces: [{ body: b.id, face: floor(0.5) }] }],
    ['slot', 'em-250', { faces: [{ body: b.id, face: floor(0.625) }] }], ['contour2d', 'em-250', { region: 'outside', multiDepth: true, stepdown: 0.4, finishPasses: 1, comp: 'control' }],
    ['drill', 'sp-500', { holes: 'all' }], ['drill', 'dr-250', { holes: 'diameter', dMin: 0.24, dMax: 0.26, cycle: 'peck', peck: 0.1 }], ['drill', 'tp-1420', { holes: 'diameter', dMin: 0.2, dMax: 0.21 }],
    ['bore', 'em-250', { holes: 'diameter', dMin: 0.7, dMax: 0.8 }], ['thread', 'tm-375', { holes: 'diameter', dMin: 0.7, dMax: 0.8, designation: '7/8-9 UNC' }],
    ['chamfer', 'ch-500', { geometry: 'holes' }], ['chamfer', 'ch-500', { geometry: 'outside' }], ['trace', 'ch-500', { edges: [{ body: b.id, edge: 0 }], depth: 0.01 }],
    ['adaptive3d', 'em-500', {}], ['pocket3d', 'em-500', {}], ['parallel', 'bn-250', { stepover: 0.08 }], ['contour3d', 'bn-250', { stepdown: 0.08 }], ['scallop', 'bn-250', { stepover: 0.08 }],
  ];
  const times = [];
  for (const [type, tid, extra] of ops) {
    const r = gen(type, tid, extra);
    assert.ok(r.moves.some((m) => m.k === 'feed' || m.k === 'cycle'), `${type} with ${tid} cuts (${r.warnings.join('; ')})`);
    assert.ok(Number.isFinite(r.stats.time) && r.stats.time > 0 && r.stats.time < 3600, `${type}: a time (${r.stats.time})`);
    for (const m of r.moves) if (m.k !== 'cycle') assert.ok([m.x, m.y, m.z].every(Number.isFinite), `${type}: every move a point`);
    times.push(`${type} (${tid}) ${secs(r.stats.time)}`);
  }
  console.log(`toolpath times: ${times.join(', ')}`);
  // the slot's tool runs down its middle; the 1/4 drill finds the two 1/4 holes; the tap only the tap drill hole
  const slot = gen('slot', 'em-250', { faces: [{ body: b.id, face: floor(0.625) }] });
  const ys = slot.moves.filter((m) => m.k === 'feed').map((m) => m.y);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 0.02, 'the slot along one line');
  assert.equal(gen('drill', 'dr-250', { holes: 'diameter', dMin: 0.24, dMax: 0.26 }).moves.filter((m) => m.k === 'cycle').length, 2);
  const tap = gen('drill', 'tp-1420', { holes: 'diameter', dMin: 0.2, dMax: 0.21 });
  assert.equal(tap.moves.filter((m) => m.k === 'cycle' && m.cyc === 'tap').length, 1, 'one tapping cycle');
  assert.deepEqual(tap.warnings, [], 'the hole is the 1/4-20 tap drill');
  // a 1/2 tool cannot go into the 1/4 slot: the adaptive says so, never cuts it
  const narrow = gen('adaptive2d', 'em-500', { region: 'faces', faces: [{ body: b.id, face: floor(0.625) }] });
  assert.ok(narrow.warnings.some((w) => /too narrow/.test(w)), 'too narrow, in words');
});

test('the plate cut in simulation: faced, the pocket and slot cleared, the outside contoured through, the holes drilled - the stock left matches the model', () => {
  const prog = [
    gen('face', 'fm-200'),
    gen('adaptive2d', 'em-250', { region: 'pockets' }),
    gen('slot', 'em-125', { faces: [{ body: b.id, face: floor(0.625) }] }),
    gen('contour2d', 'em-250', { region: 'outside', multiDepth: true, stepdown: 0.4 }),
    gen('drill', 'dr-250', { holes: 'diameter', dMin: 0.24, dMax: 0.26, cycle: 'peck', peck: 0.15 }),
    gen('bore', 'em-375', { holes: 'diameter', dMin: 0.7, dMax: 0.8 }),
    gen('drill', 'dr-201', { holes: 'diameter', dMin: 0.2, dMax: 0.21 }),
  ];
  const program = prog.map((p) => ({ tool: p.tool, moves: p.moves }));
  const tl = timeline(program, mach);
  const sim = new MillSim(ctx, mach, setup.place).run(tl, program);
  assert.deepEqual(sim.events, [], 'no collisions, no rapids into the stock, in the travel');
  const c = compareMill(ctx, sim.S, { leave: 0, tol: 0.002, wall: 0.125 + ctx.g.res });
  const pct = (a, n) => (100 * a) / n;
  console.log(`plate: cycle ${secs(tl.duration)} (${prog.map((p) => `${p.name} ${secs(p.stats.time)}`).join(', ')}); stock left: ${pct(c.within, c.samples).toFixed(2)}% of ${c.samples} points within ±0.002", ${pct(c.withinAway, c.samplesAway).toFixed(2)}% away from walls; most left ${c.maxOver.toFixed(4)}" (inside corners), most gouged ${c.maxGouge.toFixed(4)}"`);
  assert.ok(pct(c.withinAway, c.samplesAway) >= 99.8, `away from the walls the stock is the model (${pct(c.withinAway, c.samplesAway).toFixed(3)}%)`);
  assert.ok(c.maxGouge <= 0.002, `nothing cut into the model (${c.maxGouge})`);
  assert.ok(pct(c.within, c.samples) >= 98.5, 'all but the inside corners within tolerance');
  assert.ok(c.maxOver <= 0.25 + 0.002, 'what is left over is in the corners a 1/4 tool rounds: no taller than the pocket is deep');
  // with stock to leave: the floors stand 0.01 high
  const left = gen('adaptive2d', 'em-250', { region: 'pockets', leaveA: 0.01, leaveR: 0.01 });
  const sim2 = new MillSim(ctx, mach, null).run(timeline([{ tool: left.tool, moves: left.moves }], mach), [{ tool: left.tool, moves: left.moves }]);
  const pocketFloor = ctx.g;
  const k = Math.floor((1.75 + 0.0625 - pocketFloor.x0) / pocketFloor.res) + Math.floor((2 + 0.0625 - pocketFloor.y0) / pocketFloor.res) * pocketFloor.nx;
  assert.ok(Math.abs(sim2.S[k] - (ctx.M[k] + 0.01)) < 0.002, `the pocket floor left 0.01 high (${sim2.S[k] - ctx.M[k]})`);
});

test('tabs: a through contour leaves the part held by its tabs', () => {
  const r = gen('contour2d', 'em-250', { region: 'outside', multiDepth: true, stepdown: 0.4, tabs: true, tabCount: 4, tabWidth: 0.25, tabHeight: 0.0625 });
  const sim = new MillSim(ctx, mach, null).run(timeline([{ tool: r.tool, moves: r.moves }], mach), [{ tool: r.tool, moves: r.moves }]);
  const g = ctx.g, zb = ctx.stock.box.z0;
  let tall = 0;
  // a ring just outside the part: cells at the tool's middle path
  for (let k = 0; k < g.N; k++) if (ctx.S0[k] > -1e8 && ctx.M[k] < -1e8 && sim.S[k] > zb + 0.05) tall++;
  assert.ok(tall > 20, `material stands at the tabs (${tall} cells)`);
  assert.ok(r.moves.some((m) => m.k === 'feed' && Math.abs(m.z - (zb + 0.0625)) < 1e-6), 'the tool rises to the tab top');
});

test('posts: each mill control\'s program, read back and played on the stock, checks clean', () => {
  const prog = [gen('face', 'fm-200'), gen('adaptive2d', 'em-250', { region: 'pockets' }), gen('contour2d', 'em-250', { region: 'outside', multiDepth: true, stepdown: 0.4, comp: 'control' }), gen('drill', 'dr-250', { holes: 'diameter', dMin: 0.24, dMax: 0.26, cycle: 'peck', peck: 0.15 })];
  const items = prog.map((p) => ({ name: p.name, type: p.type, tool: p.tool, feeds: p.feeds, coolant: 'flood', moves: p.moves, info: p.info, P: p.P }));
  const tools = prog.map((p) => p.tool);
  // 0.118: GRBL has no cutter compensation: the contour in control is refused there, and posted with the computer's
  const computerItems = items.map((it, k) => (it.type === 'contour2d' ? (() => { const p = gen('contour2d', 'em-250', { region: 'outside', multiDepth: true, stepdown: 0.4, comp: 'computer' }); return { ...it, moves: p.moves, info: p.info, P: p.P }; })() : it));
  assert.throws(() => postSetup(setup, items, postOf('grbl'), {}), /no cutter compensation \(G41 \/ G42\)/);
  for (const id of ['fanuc', 'haas', 'linuxcnc', 'grbl']) {
    const post = postOf(id);
    const its = post.cutterComp === false ? computerItems : items;
    const r = postSetup(setup, its, post, { programNumber: 1001, name: 'TEST PLATE' });
    const L = r.text.split('\n');
    assert.ok(/^(N\d+ )?G20$/m.test(r.text), `${id}: inch`);
    assert.ok(r.text.includes('G54'), `${id}: the work offset`);
    assert.ok(/\bG0?2 .*I-?[\d.]+ J-?[\d.]+|\bG0?3 .*I-?[\d.]+ J-?[\d.]+/.test(r.text), `${id}: arcs with I J`);
    if (post.cutterComp === false) assert.ok(!/G4[12]/.test(r.text), `${id}: no cutter compensation`);
    else assert.ok(/G41 D03/.test(r.text) && /G40/.test(r.text), `${id}: the control's compensation on and off`);
    if (post.cannedCycles) assert.ok(/G83 X[\d.]+ Y[\d.]+ Z-[\d.]+ R[\d.]+ Q[\d.]+ F[\d.]+/.test(r.text) && r.text.includes('G80'), `${id}: a peck cycle`);
    else assert.ok(!/G8[1-9]/.test(r.text), `${id}: no canned cycles, written out`);
    if (post.toolChange) assert.ok(r.text.includes('T3 M06') && (!post.lengthOffset || r.text.includes('H03')), `${id}: tool change and length offset`);
    else assert.ok(/\nT3\nM00/.test(r.text), `${id}: a stop for the tool change by hand`);
    if (post.programNumber) assert.ok(/^O1001 \(TEST PLATE\)$/m.test(r.text), `${id}: program number`);
    assert.ok(/M30|M02/.test(L.at(-2) + L.at(-3)), `${id}: ends`);
    const c = checkProgram(r.text, ctx, { tools, machine: mach, place: setup.place, ...checkMaps(its) });
    assert.equal(c.errors, 0, `${id}: ${JSON.stringify(c.checks.filter((x) => x.sev === 'error').slice(0, 3))}`);
    assert.ok(Math.abs(c.time - timeline(its.map((i) => ({ tool: i.tool, moves: i.moves })), mach).duration) / c.time < 0.05, `${id}: the program's time is the toolpath's`);
  }
  assert.equal(fmtNum(1, postOf('fanuc')), '1.');
  assert.equal(fmtNum(-0.25, postOf('fanuc')), '-0.25');
  assert.equal(fmtNum(0.00001, postOf('fanuc')), '0.');
  assert.equal(fmtNum(2.5, postOf('grbl')), '2.5');
});

test('the program check catches what is wrong: another tool, an open arc, a rapid into the stock, a cut off the stock, past the travel', () => {
  const tools = [toolById(null, 'em-250')];
  const head = '%\nO1000\nG20\nG00 G17 G40 G49 G80 G90\nT3 M06\nS8000 M03\nG54\n';
  const check = (body, place = setup.place) => checkProgram(`${head}${body}\nM30\n%\n`, ctx, { tools, machine: mach, place });
  const ok = check('G00 X-0.2 Y-0.2\nG43 Z0.5 H03\nG01 Z-0.1 F20.\nX1.\nG00 Z0.5');
  assert.equal(ok.errors, 0, JSON.stringify(ok.checks));
  assert.ok(check('T5 M06\nG00 X1 Y1').checks.some((c) => c.sev === 'error' && /T5 is not one of the setup's tools/.test(c.text)));
  assert.ok(check('G00 X1 Y1\nG43 Z0.5 H07').checks.some((c) => c.sev === 'error' && /H7/.test(c.text)));
  assert.ok(check('G00 X1 Y1 Z0.5\nG01 Z-0.1 F20\nG02 X2 Y1 I0.6 J0').checks.some((c) => c.sev === 'error' && /arc does not close/.test(c.text)));
  assert.ok(check('G00 X3 Y2 Z0.5\nG00 Z-0.3').checks.some((c) => c.sev === 'error' && /rapid move goes into the stock/.test(c.text)));
  assert.ok(check('G00 X3 Y2 Z0.5\nG01 Z0.1 F20\nX12. Y2.').checks.some((c) => c.sev === 'error' && /outside the stock/.test(c.text)));
  assert.ok(check('G00 X3 Y2 Z0.5\nG00 X3 Y12.', { x: 15, y: 8, zTable: 2 }).checks.some((c) => c.sev === 'error' && /travel/.test(c.text)));
  assert.ok(checkProgram(`${head}G00 X1 Y1\n`, ctx, { tools, machine: mach }).checks.some((c) => /never ends/.test(c.text)));
  // the holder: a long reach down into a deep spot with a short tool
  const shortTool = { ...tools[0], stickout: 0.4, fluteLen: 0.3 };
  const deep = checkProgram(`${head}G00 X3 Y2 Z0.5\nG01 Z-0.75 F10\nG00 Z0.5\nM30\n`, ctx, { tools: [shortTool], machine: mach });
  assert.ok(deep.checks.some((c) => /holder runs into the stock/.test(c.text)), JSON.stringify(deep.checks));
  // read back: a canned cycle's holes, G98 / G99, modal X Y
  const r = readProgram('G20\nT3 M06\nG00 X1 Y1 Z1\nG98 G81 X1 Y1 Z-0.5 R0.1 F10\nX2 Y1\nG80\nM30');
  assert.equal(r.segments[0].moves.filter((m) => m.k === 'cycle').length, 2);
});
