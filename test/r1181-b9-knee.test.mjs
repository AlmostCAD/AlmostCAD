// 0.118.1 B9 (62): a 3/4 contour round a 6 x 4 block on the knee mill (16 x 9 travel, the WCS where the mill's home
// puts it): 0.118.0's lead-in off the middle of the long back side swung out to Y 4.625 in the WCS - past the 9 in Y -
// and post refused the program. The lead now shrinks (or another side is taken) to stay inside the travel; a program
// that is past it is told by the limit and how far past.
import test from 'node:test';
import assert from 'node:assert/strict';
import { initKernel, handlers } from './helpers/campart.mjs';
import { run, rect } from './golden/parts.mjs';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { buildContext } from '../src/cam/model.js';
import { generateOp, travelBox } from '../src/cam/generate.js';
import { toolById, feedsFor } from '../src/cam/tools.js';
import { MillSim, timeline } from '../src/cam/sim.js';
import { MACHINES } from '../src/cam/doc.js';

await initKernel();
await run([{ id: 'blk', type: 'extrude', profiles: [{ frame: ORIGIN_FRAMES.XY, region: rect(6, 4) }], mode: 'one', ext1: 'distance', d1: 1, op: 'new' }]);
const bodies = handlers.camModel({ index: 0 }).result.bodies;
const knee = MACHINES.mills.find((m) => m.id === 'knee-cnc');
const place = { x: knee.home.x, y: knee.home.y, zTable: 2 };
const setup = { kind: 'mill', wcs: { zAxis: '+Z', level: 'top', spot: 'front-left', offset: 54 }, stock: { mode: 'box', side: 0.0625, top: 0.05, bottom: 0 }, place };
const ctx = buildContext(setup, bodies, { pad: 1.5 });
const tool = toolById(null, 'em-750');
const feeds = feedsFor(tool, 'aluminum', knee);
const contour = (pl) => generateOp(ctx, { type: 'contour2d', tolerance: 0.001, region: 'outside' }, tool, feeds, knee, pl);
const travelEvents = (r) => {
  const program = [{ tool, moves: r.moves }];
  return new MillSim(ctx, knee, place).run(timeline(program, knee), program).events.filter((e) => e.kind === 'travel');
};

test('62: the knee mill and the 6 x 4 block: the room the tool centre has in the WCS', () => {
  assert.deepEqual(knee.travel, { x: 16, y: 9, z: 5 });
  assert.deepEqual(travelBox(knee, place), [-8, -4.5, 8, 4.5]);
  assert.equal(travelBox(knee, null), null);
  assert.equal(travelBox(null, place), null);
});

test('62: without the travel (as 0.118.0 generated it) the lead-in goes past the 9 in Y; with it the leads stay inside', () => {
  const was = contour(null);
  const ys = was.moves.filter((m) => m.k !== 'cycle').map((m) => m.y);
  assert.ok(Math.max(...ys) > 4.5 + 1e-6, `0.118.0's lead swung past Y 4.5 in the WCS (${Math.max(...ys)})`);
  const ev = travelEvents(was);
  assert.equal(ev.length, 1, 'the simulation finds it past the travel');
  assert.match(ev[0].text, /^Past the machine's Y travel by 0\.\d+": the table moves Y 0" to 9", the program goes to Y 9\.\d+"$/, ev[0].text);
  const now = contour(place);
  const all = now.moves.filter((m) => m.k !== 'cycle');
  assert.ok(all.every((m) => m.y <= 4.5 + 1e-6 && m.y >= -4.5 - 1e-6 && m.x <= 8 + 1e-6 && m.x >= -8 - 1e-6), `every move inside the travel (Y up to ${Math.max(...all.map((m) => m.y))})`);
  assert.deepEqual(travelEvents(now), [], 'nothing past the travel');
  assert.ok(now.info.leadForTravel, 'it says the leads were placed for the travel');
  assert.ok(now.moves.some((m) => m.f === 'lead'), 'it still has its leads');
  assert.ok(!now.warnings.some((w) => /No room for the lead/.test(w)), now.warnings.join('; '));
  assert.deepEqual(now.errors, [], 'no gouge');
});
