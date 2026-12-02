// 0.118.0 (B7) Move/Copy and linked-copy Paste never break a good solid: hex hardware (the library's hex nut and hex
// cap screw, and a heavy hex nut drawn as a six-sided prism with its hole) put through hundreds of seeded random
// compositions of 90 / 180 / 270 degree turns about X, Y and Z through the origin and moves in inches over a 6 ft
// frame - by component moves, linked copies of copies, Move/Copy with Create Copy of bodies and Free Move matrices.
// Every body after every step must be a whole solid the kernel calls valid, with the volume it started with and the
// box its accumulated placement gives.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { IDENTITY, mulMat, rotation, translation, applyPoint, freeMoveMatrix } from '../src/kernel/xform.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const AXES = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
const WORLD = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const hexLoop = (af) => {
  const R = af / Math.sqrt(3);
  const p = Array.from({ length: 6 }, (_, k) => [R * Math.cos((k * Math.PI) / 3), R * Math.sin((k * Math.PI) / 3)]);
  return p.map((a, k) => ({ type: 'line', a, b: p[(k + 1) % 6] }));
};
const circleLoop = (r) => [{ type: 'arc', c: [0, 0], r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c: [0, 0], r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];

// the hardware, each as the first step of a design
const HARDWARE = {
  'hex nut 1/2-13': { id: 'p', type: 'part', spec: { family: 'hex_nut', size: '1/2-13' }, fit: false, stack: null, at: [{ kind: 'point', p: [0, 0, 0], n: [0, 0, 1] }], flip: false, angle: 0, offset: 0 },
  'hex cap screw 3/4-10 x 3': { id: 'p', type: 'part', spec: { family: 'hex_cap_screw', size: '3/4-10', length: 3 }, fit: false, stack: null, at: [{ kind: 'point', p: [2, 1, 0.5], n: [1, 0, 0] }], flip: false, angle: 0, offset: 0 },
  // a heavy hex nut 3/4-10 drawn by hand: 1 1/4 in across the flats, 23/32 in thick, a 13/16 in hole
  'heavy hex prism 3/4-10': { id: 'p', type: 'extrude', comp: null, op: 'new', profiles: [{ frame: ORIGIN_FRAMES.XY, region: { outer: hexLoop(1.25), holes: [circleLoop(0.40625)] } }], mode: 'one', ext1: 'distance', d1: 0.71875 },
};

/** A seeded generator (the same sweep every run). */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function boxOf(bb, m) {
  const c = [];
  for (const x of [bb.min[0], bb.max[0]]) for (const y of [bb.min[1], bb.max[1]]) for (const z of [bb.min[2], bb.max[2]]) c.push(applyPoint(m, [x, y, z]));
  return { min: [0, 1, 2].map((k) => Math.min(...c.map((p) => p[k]))), max: [0, 1, 2].map((k) => Math.max(...c.map((p) => p[k]))) };
}

/**
 * One design: the hardware, then `steps` random steps. mode 'comps': the part made a component, then component moves
 * and linked copies (of the component or of a copy); mode 'bodies': body moves and Move/Copy with Create Copy.
 */
async function sweep(hw, mode, seed, steps) {
  const rnd = rng(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  handlers.truncate({ from: 0 });
  const feats = [HARDWARE[hw]];
  let st = await handlers.evalFeature({ index: 0, feature: feats[0] });
  assert.equal(st.status, 'ok', `${hw}: ${st.message}`);
  const body0 = st.result.created[0];
  const mp0 = handlers.massProps({ index: 0, bodyId: body0 });
  // where each occurrence (component) or body stands, as against the hardware as made
  const at = new Map();
  if (mode === 'comps') {
    feats.push({ id: 'c', type: 'component', parent: null, comp: null, comps: [{ name: 'Hardware', bodies: st.result.created }] });
    st = await handlers.evalFeature({ index: 1, feature: feats[1] });
    assert.equal(st.status, 'ok');
    at.set('c#0', IDENTITY);
  } else at.set(body0, IDENTITY);
  // the body of an occurrence / a body itself
  const bodyOf = (k) => (mode === 'comps' ? (k === 'c#0' ? body0 : `${k}/${body0}`) : k);
  const fails = [];
  let checked = 0;
  for (let s = 0; s < steps; s++) {
    const id = `s${s}`;
    const keys = [...at.keys()];
    let f, m = null;
    if (mode === 'comps' && rnd() < 0.25) {
      const of = pick(keys);
      f = { id, type: 'link', of, n: keys.length + 1, parent: null, comp: null };
      at.set(`${id}#0`, at.get(of));
    } else {
      const key = pick(keys);
      const t = [Math.round((rnd() * 108 - 36) * 16) / 16, Math.round(rnd() * 72 * 16) / 16, Math.round(rnd() * 24 * 16) / 16];
      const kind = pick(['rotate', 'translate', 'both', 'free']);
      const sel = mode === 'comps' ? { bodies: [], comps: [key] } : { bodies: [key], comps: [] };
      f = { id, type: 'move', ...sel, copy: mode === 'bodies' && rnd() < 0.35 };
      if (kind === 'rotate' || kind === 'both') {
        const ax = pick(['X', 'Y', 'Z']), angle = pick([90, -90, 180, 270]);
        f.rotate = { axis: { kind: 'origin', name: ax }, angle };
        m = rotation([0, 0, 0], AXES[ax], angle);
      }
      if (kind === 'translate' || kind === 'both') { f.translate = t; m = mulMat(translation(t), m || IDENTITY); }
      if (kind === 'free') {
        const a = () => pick([0, 0, 90, -90, 180]);
        f.m = freeMoveMatrix(WORLD, t, [a(), a(), a()]);
        m = f.m;
      }
      const placed = mulMat(m, at.get(key));
      if (f.copy) at.set(`${id}:${key}`, placed); else at.set(key, placed);
    }
    feats.push(f);
    const i = feats.length - 1;
    st = await handlers.evalFeature({ index: i, feature: f });
    if (st.status !== 'ok') { fails.push(`${id} ${f.type}: ${st.status} ${st.message}`); continue; }
    for (const [k, M] of at) {
      const b = bodyOf(k);
      checked++;
      let mp = null;
      try { mp = handlers.massProps({ index: i, bodyId: b }); } catch (e) { fails.push(`${id}: ${b} not measured (${e.message})`); continue; }
      const valid = handlers.checkBody({ index: i, bodyId: b }).valid;
      const want = boxOf(mp0.bbox, M);
      const boxOk = [0, 1, 2].every((q) => Math.abs(mp.bbox.min[q] - want.min[q]) < 1e-4 && Math.abs(mp.bbox.max[q] - want.max[q]) < 1e-4);
      if (!valid || !Number.isFinite(mp.volume) || Math.abs(mp.volume - mp0.volume) > 1e-6 * Math.max(1, mp0.volume) || !boxOk) {
        fails.push(`${id}: ${b} valid ${valid} volume ${mp.volume} (of ${mp0.volume}) box ${JSON.stringify(mp.bbox)} (want ${JSON.stringify(want)}) after ${JSON.stringify(feats.slice(1, i + 1).map((x) => x.rotate || x.translate || x.m || x.of))}`);
      }
    }
  }
  return { fails, checked };
}

for (const hw of Object.keys(HARDWARE)) {
  test(`${hw}: seeded random turns about X / Y / Z through the origin and moves, by component moves and linked copies`, async () => {
    let checked = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const r = await sweep(hw, 'comps', seed * 7919, 10);
      assert.deepEqual(r.fails, [], `seed ${seed * 7919}`);
      checked += r.checked;
    }
    assert.ok(checked >= 120, `bodies checked (${checked})`);
  });
  test(`${hw}: seeded random turns and moves of bodies, Move/Copy with Create Copy and Free Move`, async () => {
    let checked = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const r = await sweep(hw, 'bodies', seed * 104729, 10);
      assert.deepEqual(r.fails, [], `seed ${seed * 104729}`);
      checked += r.checked;
    }
    assert.ok(checked >= 100, `bodies checked (${checked})`);
  });
}

test('a turn of a right angle is exact: cos 90 noise never leaves a scale in the move (the shape keeps its volume to 1e-12)', async () => {
  // twelve quarter turns about X then Z, composed one on another: back where it started
  let m = IDENTITY;
  for (let k = 0; k < 12; k++) m = mulMat(rotation([0, 0, 0], k % 2 ? AXES.Z : AXES.X, 90), m);
  handlers.truncate({ from: 0 });
  const feats = [HARDWARE['heavy hex prism 3/4-10'], { id: 'm', type: 'move', bodies: ['p'], comps: [], copy: true, m }];
  for (let i = 0; i < feats.length; i++) assert.equal((await handlers.evalFeature({ index: i, feature: feats[i] })).status, 'ok');
  const a = handlers.massProps({ index: 1, bodyId: 'p' }), b = handlers.massProps({ index: 1, bodyId: 'm:p' });
  assert.ok(Math.abs(a.volume - b.volume) < 1e-12, `${a.volume} vs ${b.volume}`);
  assert.ok(handlers.checkBody({ index: 1, bodyId: 'm:p', geom: true }).valid, 'valid with the geometric controls too');
});
