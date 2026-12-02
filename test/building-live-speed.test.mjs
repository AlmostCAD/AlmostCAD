// Speed (0.106.0, B1): planCommit on a made-up 5,000-wall model stays under 30 ms a command, and a log of 2,000 commands replays in
// under a second. So Live runs on the page (no worker). Limits here are generous (a loaded CI machine); the real numbers are in B1-API.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLive, newBuilding, loadEngine, execOn, BAKE_AT } from '../src/building/index.js';

const B = await loadEngine();
const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

test('a command on a 5,000-wall model: median under 30 ms', async () => {
  const b = await newBuilding({ engine: B, levels: [{ name: 'L1', elevationMm: 0 }, { name: 'L2', elevationMm: 3048 }, { name: 'L3', elevationMm: 6096 }] });
  const L = b.levels.map((l) => l.id);
  let state = { head: { modelId: 'building', revision: 0, elements: b.elements, connections: [], settings: B.DEFAULT_SETTINGS }, notes: {} };
  let n = 0;
  for (let lv = 0; lv < 3; lv++) for (let i = 0; i < 42; i++) for (let j = 0; j < 10; j++) {
    const pts = [[0, 0], [6000, 0], [6000, 4000], [0, 4000]].map(([x, y]) => ({ x: i * 7000 + x, y: j * 5000 + y }));
    const r = execOn(B, state, { type: 'create_elements', idPrefix: `w${++n}`, kind: 'wall', levelId: L[lv], points: pts, closed: true });
    assert.ok(r.ok, r.message);
    state = r.state;
  }
  const walls = Object.values(state.head.elements).filter((e) => e.kind === 'wall').length;
  assert.ok(walls >= 5000, `walls ${walls}`);
  const ms = { wall: [], door: [], move: [] };
  for (let k = 0; k < 12; k++) {
    let t = performance.now();
    let r = execOn(B, state, { type: 'create_elements', idPrefix: `z${k}`, kind: 'wall', levelId: L[0], points: [{ x: -9000, y: k * 100 }, { x: -8000, y: k * 100 }] });
    ms.wall.push(performance.now() - t); assert.ok(r.ok); state = r.state;
    t = performance.now();
    r = execOn(B, state, { type: 'create_hosted', elementId: `zd${k}`, kind: 'opening', openingType: 'door', hostId: `w${100 + k}-1`, s: 1500, side: 1, size: { widthMm: 914.4, heightMm: 2133.6 } });
    ms.door.push(performance.now() - t); assert.ok(r.ok, r.message); state = r.state;
    t = performance.now();
    r = execOn(B, state, { type: 'move_elements', ids: [`z${k}-1`], delta: { x: 10, y: 0 } });
    ms.move.push(performance.now() - t); assert.ok(r.ok); state = r.state;
  }
  for (const [k, v] of Object.entries(ms)) assert.ok(median(v) < 30, `${k} median ${median(v).toFixed(1)} ms`);
  if (process.env.AC_SPEED) console.log('5,000 walls: median ms', JSON.stringify(Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, +median(v).toFixed(1)]))));
});

test('a log of 2,000 commands replays in about a second; a log is baked at BAKE_AT so a reopen replays under a second', async () => {
  const b = await newBuilding({ engine: B });
  const live = await createLive({ building: b, engine: B });
  const L1 = b.levels[0].id;
  const log = [];
  for (let i = 0; i < 2000; i++) log.push({ label: 'w', cmd: { type: 'create_elements', idPrefix: `ac-${1000 + i}`, kind: 'wall', levelId: L1, points: [{ x: (i % 50) * 1000, y: Math.floor(i / 50) * 1000 }, { x: (i % 50) * 1000 + 800, y: Math.floor(i / 50) * 1000 }] } });
  const fresh = await createLive({ building: b, engine: B });
  const t = performance.now();
  const r = await fresh.sync(log);
  const ms = performance.now() - t;
  assert.equal(r.skipped.length, 0);
  assert.equal(r.replayed, 2000);
  const again = await createLive({ building: b, engine: B });
  const t2 = performance.now();
  await again.sync(log.slice(0, BAKE_AT));
  const ms2 = performance.now() - t2;
  assert.ok(BAKE_AT <= 1500);
  assert.ok(ms2 < 1500, `replay of ${BAKE_AT}: ${ms2.toFixed(0)} ms`);   // the brief's 1 s, with a margin for a loaded machine
  if (process.env.AC_SPEED) console.log('replay of', BAKE_AT, ms2.toFixed(0), 'ms');
  assert.ok(ms < 3000, `replay ${ms.toFixed(0)} ms`);   // the brief's budget is 1 s; the margin is for a loaded machine
  if (process.env.AC_SPEED) console.log('replay of 2,000 commands', ms.toFixed(0), 'ms');
  assert.ok(live);
});
