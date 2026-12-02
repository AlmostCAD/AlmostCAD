// Crash Check in the kernel (crashSample): a slide on a machine axis run through its travel past a post. Pairs that
// keep their places relative to each other overlap as at the first place (worked out once); pairs that move against
// each other are worked out exactly at every place; parts that only touch are not crashes.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { crashFindings, closeCalls, crashReportCSV } from '../src/motion/crash.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const rect = (w, h, x0 = 0, y0 = 0) => ({
  outer: [
    { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
    { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
  ], holes: [],
});
const box = (id, w, h, d, x0 = 0, y0 = 0) => ({ id, type: 'extrude', profiles: [{ frame: XY, region: rect(w, h, x0, y0) }], mode: 'one', ext1: 'distance', d1: d, op: 'new' });
const axis = (pos) => ({ id: 'x', type: 'maxis', name: 'X', bodies: ['slide', 'rider'], kind: 'linear', axis: { kind: 'origin', name: 'X' }, pos, min: null, max: null });
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

// the post (fixed), the slide and a block bolted on it overlapped (they ride together), and a rail the slide runs
// along face to face
const parts = [box('post', 1, 1, 4, 6, 0), box('slide', 2, 1, 1), box('rider', 1, 1, 1), box('rail', 10, 1, 1, 0, 1)];

test('crash check: a slide run past a post; the block riding on it; a rail it only touches', async () => {
  handlers.truncate({ from: 0 });
  for (let i = 0; i < parts.length; i++) await handlers.evalFeature({ index: i, feature: parts[i] });
  const ax = parts.length;
  const places = [];
  const moved = new Set(), movers = new Set();
  let exact = 0;
  for (let k = 0; k <= 8; k++) {
    // only the axis is worked out again (as the app's rebuild from the first feature the study moves)
    handlers.truncate({ from: ax });
    const st = await handlers.evalFeature({ index: ax, feature: axis(k) });
    assert.equal(st.status, 'ok');
    const r = handlers.crashSample({ index: ax, reset: k === 0, minVolume: 1e-4 });
    places.push({ t: k / 8, hits: r.hits });
    r.moved.forEach((x) => moved.add(x));
    r.movers.forEach((x) => movers.add(x));
    exact += r.checked;
    if (k === 0) assert.equal(r.movers.length, 0, 'nothing has moved at the first place');
    else assert.deepEqual(r.movers.sort(), ['rider', 'slide']);
  }
  // slide|rider never move against each other; the rail and the post never move
  assert.deepEqual([...moved].sort(), ['post|rider', 'post|slide', 'rider|rail', 'slide|rail'].sort());
  const f = crashFindings(places, moved, movers);
  assert.equal(f.crashes.length, 2, JSON.stringify(f.crashes));
  const slide = f.crashes.find((c) => c.a === 'slide');
  assert.deepEqual([slide.b, slide.from, slide.to, slide.places], ['post', 5 / 8, 6 / 8, 2]);
  near(slide.worst.volume, 1, 1e-6);
  near(slide.worst.at[0], 6.5, 1e-6); near(slide.worst.at[2], 0.5, 1e-6);
  const rider = f.crashes.find((c) => c.a === 'rider');
  assert.deepEqual([rider.b, rider.from, rider.to], ['post', 6 / 8, 6 / 8]);
  // the block bolted on overlapped: still, left to FAB CHECK
  assert.equal(f.still.length, 1);
  assert.deepEqual([f.still[0].a, f.still[0].b], ['slide', 'rider']);
  near(f.still[0].volume, 1, 1e-6);
  // the still pair was worked out once (at the first place), not at every place
  assert.ok(exact < 9 * 6, `${exact} exact checks`);
});

test('clearance (round 9): a slide passing 1/8" from a post is a close call; the rail it rides on touching all the way is a fit', async () => {
  const ps = [box('slide', 2, 1, 1), box('post', 1, 1, 4, 6, 1.125), box('rail', 10, 1, 1, 0, -1), box('far', 1, 1, 1, 0, 6)];
  const ax = { id: 'x', type: 'maxis', name: 'X', bodies: ['slide'], kind: 'linear', axis: { kind: 'origin', name: 'X' }, pos: 0, min: null, max: null };
  handlers.truncate({ from: 0 });
  for (let i = 0; i < ps.length; i++) await handlers.evalFeature({ index: i, feature: ps[i] });
  const places = [];
  const moved = new Set(), movers = new Set();
  for (let k = 0; k <= 8; k++) {
    handlers.truncate({ from: ps.length });
    await handlers.evalFeature({ index: ps.length, feature: { ...ax, pos: k } });
    const r = handlers.crashSample({ index: ps.length, reset: k === 0, minVolume: 1e-4, clearance: 0.25 });
    assert.equal(r.hits.length, 0, 'nothing runs into anything');
    places.push({ t: k / 8, hits: r.hits, near: r.near });
    r.moved.forEach((x) => moved.add(x));
    r.movers.forEach((x) => movers.add(x));
    if (k === 0) assert.deepEqual(r.near.map((x) => `${x.a}|${x.b}`), ['slide|rail'], 'at the start only the rail is within the clearance');
    assert.ok(!r.near.some((x) => x.a === 'far' || x.b === 'far'), 'a part further than the clearance is not worked out');
  }
  const close = closeCalls(places, moved, new Set(), movers, 0.25);
  assert.equal(close.length, 1, JSON.stringify(close));
  const c = close[0];
  assert.deepEqual([c.a, c.b, c.touches], ['slide', 'post', false]);
  near(c.d, 0.125, 1e-6);
  assert.equal(c.t, 4 / 8, 'first closest where the slide reaches the post (x 4 to 7: places 4 to 7 of 8)');
  assert.equal(c.places, 4);
  near(c.p1[1], 1, 1e-6); near(c.p2[1], 1.125, 1e-6);
  // a smaller clearance asks for none
  assert.equal(closeCalls(places, moved, new Set(), movers, 0.1).length, 0);
  const csv = crashReportCSV({ study: { seconds: 4 }, crashes: [], close }, (id) => id.toUpperCase(), (v) => `${v} in`);
  assert.equal(csv.split('\r\n')[1], 'Close,SLIDE,POST,,,50,2,,0.125 in,0.1250');
});
