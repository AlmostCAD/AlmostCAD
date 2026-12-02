// MANUFACTURE (CAM), turning: the made-up shaft (a 1" body, a 3/4" front threaded 3/4-10, a groove .188 wide) set up on
// the 2-axis lathe: faced, roughed, finished, grooved, threaded, drilled on center, parted off; simulated on the bar
// and measured against the model; posted for the generic lathe control and checked. Prints the toolpath times.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testShaft, handlers } from './helpers/campart.mjs';
import { buildContext, radiusAt } from '../src/cam/model.js';
import { generateOp } from '../src/cam/generate.js';
import { toolById, feedsFor } from '../src/cam/tools.js';
import { TurnSim, timeline, compareTurn } from '../src/cam/sim.js';
import { groovesOf, reachOf } from '../src/cam/turn.js';
import { postSetup, postOf } from '../src/cam/post.js';
import { checkProgram, checkMaps } from '../src/cam/gcheck.js';
import { MACHINES } from '../src/cam/doc.js';

const bodies = await testShaft();
const setup = { kind: 'turn', wcs: { zAxis: '+Y', origin: 'model-front' }, stock: { radial: 0.0625, front: 0.05, back: 1.5 } };
const ctx = buildContext(setup, bodies);
const mach = MACHINES.lathes[0];
const gen = (type, tid, extra = {}) => {
  const tool = toolById(null, tid);
  const feeds = feedsFor(tool, 'steel', mach);
  return { ...generateOp(ctx, { type, ...extra }, tool, feeds, mach), tool, feeds, type, name: `${type} ${tid}` };
};
const secs = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

test('the shaft on the lathe: its turned profile, the bar, the groove found', () => {
  const tp = ctx.turn;
  assert.ok(Math.abs(ctx.box.z1) < 1e-9 && Math.abs(ctx.box.z0 + 4) < 1e-6, 'Z 0 on the front face, the back at -4');
  assert.ok(Math.abs(radiusAt(tp, -0.5) - 0.375) < 1e-3 && Math.abs(radiusAt(tp, -2) - 0.5) < 1e-3 && Math.abs(radiusAt(tp, -2.5) - 0.4) < 1e-3, 'the radii along it');
  assert.ok(Math.abs(tp.rStock - 0.5625) < 1e-6, 'the bar 1 1/8" across');
  const gv = groovesOf(ctx);
  assert.equal(gv.length, 1, 'one groove');
  assert.ok(Math.abs(gv[0].z1 - gv[0].z0 - 0.188) < 0.006 && Math.abs(gv[0].floor - 0.4) < 1e-3, `its width and floor (${gv[0].z0}..${gv[0].z1})`);
  // the roughing insert cannot follow the groove's far wall down; it follows the shoulder up
  const pr = reachOf(tp, 5, ctx.box.z0, ctx.box.z1);
  const at = (z) => pr.R[Math.round((z - pr.z0) / pr.dz)];
  assert.ok(at(-2.5) > 0.49, 'the rough reach rides over the groove');
});

test('the shaft turned in simulation: faced, roughed, finished, grooved, threaded and parted - the bar left matches the model', () => {
  const prog = [gen('tface', 'lt-rough'), gen('trough', 'lt-rough', { leaveR: 0.01, leaveA: 0.005 }), gen('tfinish', 'lt-finish'), gen('tgroove', 'lt-groove'), gen('tthread', 'lt-thread', { designation: '3/4-10 UNC', length: 0.75 }), gen('tpart', 'lt-part')];
  for (const p of prog) assert.deepEqual(p.warnings, [], `${p.name}: no warnings`);
  const program = prog.map((p) => ({ tool: p.tool, moves: p.moves }));
  const tl = timeline(program, mach, { lathe: true });
  const sim = new TurnSim(ctx, mach).run(tl, program);
  assert.deepEqual(sim.events, [], 'no rapids into the bar, the chuck missed');
  const zone = prog[4].info.zone;
  const c = compareTurn(ctx, sim, { skip: [zone], tol: 0.002, wall: 0.0157 });
  console.log(`shaft: cycle ${secs(tl.duration)} (${prog.map((p) => `${p.name} ${secs(p.stats.time)}`).join(', ')}); bar left: ${c.within} of ${c.samples} points within ±0.002" (${c.withinAway} of ${c.samplesAway} away from the shoulders), most left ${c.maxOver.toFixed(4)}" (the nose radius in an inside corner), most under ${c.maxUnder.toFixed(4)}"; parted at ${c.parted}`);
  assert.equal(c.withinAway, c.samplesAway, 'every point away from the shoulders within tolerance');
  assert.equal(c.maxUnder, 0, 'nothing cut under the model');
  assert.ok(c.maxOver < 0.08, 'left over only in the inside corner');
  assert.equal(c.frontLeft, 0, 'faced to the front');
  assert.ok(c.parted !== null && Math.abs(c.parted - (-4.125)) < 0.003, 'cut off behind the back face');
  // the thread: down to its root over its length
  const k = Math.round((-0.4 - sim.z0) / sim.dz);
  assert.ok(Math.abs(sim.R[k] - 0.6273 / 2) < 0.002, `the thread's root (${sim.R[k] * 2} across)`);
});

test('drilling on center to a depth; a groove narrower than the blade refused in words', () => {
  const d = gen('tdrill', 'lt-drill', { depth: 1, peck: 0.25 });
  const cyc = d.moves.find((m) => m.k === 'cycle');
  assert.ok(cyc && cyc.x === 0 && cyc.q === 0.25, 'a peck cycle on the axis');
  assert.ok(Math.abs(cyc.z - -1) < 1e-9, 'to the depth asked');
  const w = gen('tgroove', 'lt-part', {});
  assert.deepEqual(w.warnings, [], 'the .125 part blade fits the .188 groove');
  const blade = { ...toolById(null, 'lt-groove'), width: 0.25 };
  const r = generateOp(ctx, { type: 'tgroove' }, blade, feedsFor(blade, 'steel', mach), mach);
  assert.ok(r.warnings.some((x) => /narrower than the 0.25" blade/.test(x)));
});

test('the lathe post: diameters, constant surface speed, the threading cycle, tool and offset numbers - checked clean', () => {
  const prog = [gen('tface', 'lt-rough'), gen('trough', 'lt-rough', { leaveR: 0.01, leaveA: 0.005 }), gen('tfinish', 'lt-finish'), gen('tgroove', 'lt-groove'), gen('tthread', 'lt-thread', { designation: '3/4-10 UNC', length: 0.75 }), gen('tdrill', 'lt-center', { depth: 0.1 }), gen('tpart', 'lt-part')];
  const items = prog.map((p) => ({ name: p.name, type: p.type, tool: p.tool, feeds: p.feeds, coolant: 'flood', moves: p.moves, info: p.info, P: { type: p.type } }));
  const r = postSetup(setup, items, postOf('fanuc-lathe'), { programNumber: 2001, name: 'SHAFT' });
  assert.ok(/^O2001 \(SHAFT\)$/m.test(r.text) && r.text.includes('G20') && r.text.includes('G99'));
  assert.ok(r.text.includes('T0101') && r.text.includes('T0505') && r.text.includes('G50 S') && /G96 S\d+ M03/.test(r.text), 'tools with offsets, surface speed under a top speed');
  assert.ok(/G76 P010060 Q20 R0\.001/.test(r.text) && /G76 X0\.6273 Z-0\.75 R0\. P613 Q\d+ F0\.1/.test(r.text), 'the threading cycle: root diameter, end, depth, pitch');
  assert.ok(/G74 R0\.02/.test(r.text) || /G01 Z-0\.1/.test(r.text), 'drilling on center');
  assert.ok(/X1\.0 |X1\. |X1\.\n/.test(r.text) || /X1\./.test(r.text), 'diameters, not radii');
  assert.ok(!/[^\x09\x0a\x0d\x20-\x7e]/.test(r.text), 'plain ASCII');
  // what the operations may cut past the model (the thread, the center hole the model leaves out) from the operations
  const c = checkProgram(r.text, ctx, { tools: prog.map((p) => p.tool), machine: mach, lathe: true, ...checkMaps(items) });
  assert.equal(c.errors, 0, JSON.stringify(c.checks));
  const bad = checkProgram(r.text.replace('T0303', 'T0909'), ctx, { tools: prog.map((p) => p.tool), machine: mach, lathe: true });
  assert.ok(bad.checks.some((x) => /T9 is not one of the setup's tools/.test(x.text)));
});

test('the camModel handler leaves the golden parts alone: it only reads', () => {
  const before = handlers.stats();
  handlers.camModel({ index: 0 });
  const after = handlers.stats();
  assert.equal(after.gate?.bad ?? 0, before.gate?.bad ?? 0);
});
