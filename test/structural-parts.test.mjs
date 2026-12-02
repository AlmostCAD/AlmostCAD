// Structural bolting in the parts library (0.118.0): heavy hex structural bolts (ASME B18.2.6, ASTM F3125 A325 / A490),
// heavy hex nuts (ASME B18.2.2, A563 DH / A194 2H) and F436 hardened washers at the published tables' sizes; their names,
// parts-list descriptions and search words; a structural bolt's stack in the kernel (F436 washers, a heavy hex nut, fit to
// the hole and the steel); and Offset lifting the head only (the nut stays on the far face).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  sizesOf, lengthsOf, normalizeSpec, partGeom, partName, partDesc, partInfo, threadOf, threadBase, holeFit, searchParts,
  materialsOf, partRow, hardwareRank,
} from '../src/parts/catalog.js';
import { stackChoices, stackValueFor } from '../src/commands/parts.js';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';

const near = (a, b, tol = 1e-4, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);

test('structural bolts, heavy hex nuts and F436 washers: the published sizes, 1/2 to 1-1/2 in', () => {
  const sizes = ['1/2-13', '5/8-11', '3/4-10', '7/8-9', '1-8', '1-1/8-7', '1-1/4-7', '1-3/8-6', '1-1/2-6'];
  assert.deepEqual(sizesOf('structural_bolt'), sizes);
  assert.deepEqual(sizesOf('heavy_hex_nut'), sizes);
  assert.deepEqual(sizesOf('hardened_washer'), ['1/2', '5/8', '3/4', '7/8', '1', '1-1/8', '1-1/4', '1-3/8', '1-1/2']);
  // ASME B18.2.6 Table 1: 5/8 = F 1-1/16, G 1.227, H 25/64, LT 1.25; 1-1/2 = F 2-3/8, G 2.742, H 15/16, LT 2.25
  let r = partRow('structural_bolt', '5/8-11');
  near(r.F, 1.0625); near(r.G, 1.227); near(r.H, 25 / 64); near(r.LT, 1.25);
  r = partRow('structural_bolt', '1-1/2-6');
  near(r.F, 2.375); near(r.G, 2.742); near(r.H, 15 / 16); near(r.LT, 2.25);
  // heavy hex nuts: 3/4 = 1-1/4 across flats, 47/64 thick; 1-1/4 = 2 across flats, 1-7/32 thick
  near(partRow('heavy_hex_nut', '3/4-10').H, 47 / 64); near(partRow('heavy_hex_nut', '1-1/4-7').F, 2); near(partRow('heavy_hex_nut', '1-1/4-7').H, 1 + 7 / 32);
  // F436: 7/8 = .938 ID, 1.750 OD, .136 to .177 thick (drawn in the middle)
  r = partRow('hardened_washer', '7/8');
  near(r.ID, 0.938); near(r.OD, 1.75); near(r.T_min, 0.136); near(r.T_max, 0.177); near(r.T, (0.136 + 0.177) / 2);
  // the lengths a hex cap screw of the size offers (1 in and over: the 1-8 list)
  assert.deepEqual(lengthsOf('structural_bolt', '5/8-11'), lengthsOf('hex_cap_screw', '5/8-11'));
  assert.deepEqual(lengthsOf('structural_bolt', '1-1/4-7'), lengthsOf('hex_cap_screw', '1-8'));
  // every size and length builds; a heavy hex head is bigger than a cap screw's of the size
  for (const size of sizes) {
    for (const L of lengthsOf('structural_bolt', size)) {
      const g = partGeom(normalizeSpec({ family: 'structural_bolt', size, length: L }));
      assert.equal(g.kind, 'hexbolt');
      assert.ok(g.F > g.d && g.G > g.F && g.LT <= g.L + 1e-9 && g.LT <= partRow('structural_bolt', size).LT + 1e-9, `${size} x ${L}`);
    }
    const n = partGeom(normalizeSpec({ family: 'heavy_hex_nut', size }));
    assert.ok(n.kind === 'hexnut' && n.bore < n.d && n.F > n.d, size);
  }
  assert.ok(partRow('structural_bolt', '3/4-10').F > partRow('hex_cap_screw', '3/4-10').F, 'heavy hex: wider across flats');
  assert.ok(hardwareRank('structural_bolt') < hardwareRank('heavy_hex_nut') && hardwareRank('heavy_hex_nut') < hardwareRank('hardened_washer'));
});

test('threads over 1 in, the base of a thread size, and holes with no published clearance', () => {
  const t = threadOf('1-1/8-7');
  assert.equal(t.d, 1.125); assert.equal(t.tpi, 7);
  assert.equal(threadOf('1-1/8').size, '1-1/8-7', 'a washer size names its thread');
  assert.equal(threadOf('1').size, '1-8');
  assert.equal(threadBase('1-1/8-7'), '1-1/8'); assert.equal(threadBase('1-8'), '1'); assert.equal(threadBase('#10-24'), '#10'); assert.equal(threadBase('1/4-20'), '1/4');
  assert.equal(threadBase('1-1/2'), '1-1/2', 'a size with no pitch stays');
  assert.equal(holeFit('1-1/4-7', 1.375), 'clear');
  assert.equal(holeFit('1-1/4-7', 1.1), 'tapped');
  assert.equal(holeFit('3/4-10', 0.812), 'normal');
  const info = partInfo({ family: 'structural_bolt', size: '1-1/4-7', length: 4 });
  assert.ok(!info.some((f) => f.k === 'Clearance hole'), 'no clearance numbers where the tables have none');
  assert.ok(info.some((f) => f.k === 'Note' && /ASME B18\.2\.8/.test(f.v)));
});

test('names, descriptions and facts the way a structural parts list writes them', () => {
  const bolt = { family: 'structural_bolt', size: '5/8-11', length: 2, material: 'f3125_a325' };
  assert.equal(partDesc(bolt), '5/8-11 x 2 HEAVY HEX STRUCTURAL BOLT, F3125 A325');
  assert.equal(partDesc({ ...bolt, material: 'f3125_a325_hdg' }), '5/8-11 x 2 HEAVY HEX STRUCTURAL BOLT, F3125 A325 HDG');
  assert.equal(partDesc({ ...bolt, size: '1-1/8-7', length: 4.5, material: 'f3125_a490' }), '1-1/8-7 x 4-1/2 HEAVY HEX STRUCTURAL BOLT, F3125 A490');
  assert.equal(partName(bolt), '5/8-11 x 2 Heavy Hex Structural Bolt, A325');
  assert.equal(partDesc({ family: 'heavy_hex_nut', size: '5/8-11' }), '5/8-11 HEAVY HEX NUT, A563 DH');
  assert.equal(partDesc({ family: 'heavy_hex_nut', size: '5/8-11', material: 'a194_2h' }), '5/8-11 HEAVY HEX NUT, A194 2H');
  assert.equal(partDesc({ family: 'hardened_washer', size: '5/8', material: 'f436_hdg' }), '5/8 HARDENED WASHER, F436 HDG');
  assert.equal(partName({ family: 'hardened_washer', size: '5/8' }), '5/8 Hardened Washer, F436');
  assert.deepEqual(materialsOf('structural_bolt').map((m) => m.id), ['f3125_a325', 'f3125_a490', 'f3125_a325_hdg']);
  const info = partInfo({ ...bolt, length: 1 });
  assert.equal(info.find((f) => f.k === 'Standard').v, 'ASME B18.2.6');
  assert.match(info.find((f) => f.k === 'Thread length').v, /^1" \(threaded to the head\)$/);
  assert.match(info.find((f) => f.k === 'Head').v, /1-1\/16" across flats, 25\/64" high/);
  assert.match(partInfo({ family: 'hardened_washer', size: '1' }).find((f) => f.k === 'Washer').v, /1\.063" ID, 2\.000" OD, \.136" to \.177" thick/);
});

test('search: structural words and grades find the bolt, the nut and the washer; A490 galvanized is refused', () => {
  const one = (q) => { const r = searchParts(q, { limit: 3 }); return r.refused ? { refused: r.refused } : r.matches[0]; };
  let m = one('5/8-11 x 2 a325 structural bolt');
  assert.deepEqual([m.spec.family, m.spec.size, m.spec.length, m.spec.material], ['structural_bolt', '5/8-11', 2, 'f3125_a325']);
  m = one('3/4 x 2-1/2 a325 bolt hdg');
  assert.deepEqual([m.spec.family, m.spec.size, m.spec.material], ['structural_bolt', '3/4-10', 'f3125_a325_hdg']);
  m = one('1-1/2 heavy hex nut');
  assert.deepEqual([m.spec.family, m.spec.size, m.spec.material], ['heavy_hex_nut', '1-1/2-6', 'a563_dh'], 'the 1/2 of 1-1/2 names no 1/2-13');
  m = one('7/8 a194 2h nut');
  assert.deepEqual([m.spec.family, m.spec.size, m.spec.material], ['heavy_hex_nut', '7/8-9', 'a194_2h']);
  m = one('1-1/8 f436 washer');
  assert.deepEqual([m.spec.family, m.spec.size], ['hardened_washer', '1-1/8']);
  m = one('1-8 x 3 a490 structural bolt');
  assert.deepEqual([m.spec.family, m.spec.size, m.spec.length, m.spec.material], ['structural_bolt', '1-8', 3, 'f3125_a490']);
  assert.match(one('3/4 a490 hdg bolt').refused, /no hot-dip galvanized A490/);
  // the plain hardware still refuses a finish it does not come in, and a plain nut is still a plain nut
  assert.match(one('1/2-13 hex cap screw hdg').refused, /no parts in that grade or material/);
  assert.equal(one('1/2-13 hex nut').spec.family, 'hex_nut');
  assert.equal(one('1/2 flat washer').spec.family, 'flat_washer_sae');
});

test('Insert Part\'s stack choices follow the family, each value carried over', () => {
  const [W, N] = stackChoices('structural_bolt');
  assert.deepEqual(W.map((o) => o.value), ['none', 'f436']);
  assert.deepEqual(N.map((o) => o.value), ['none', 'heavy']);
  assert.deepEqual(stackChoices('hex_cap_screw')[1].map((o) => o.value), ['none', 'hex', 'jam']);
  assert.equal(stackValueFor('structural_bolt', 'washer', 'uss'), 'f436');
  assert.equal(stackValueFor('structural_bolt', 'nut', 'jam'), 'heavy');
  assert.equal(stackValueFor('hex_cap_screw', 'washer', 'f436'), 'sae');
  assert.equal(stackValueFor('hex_cap_screw', 'nut', 'heavy'), 'hex');
  assert.equal(stackValueFor('hex_cap_screw', 'nut', 'none'), 'none');
});

// ====================================================================== kernel
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const XY = ORIGIN_FRAMES.XY;
const rectLoop = (w, h) => [
  { type: 'line', a: [0, 0], b: [w, 0] }, { type: 'line', a: [w, 0], b: [w, h] }, { type: 'line', a: [w, h], b: [0, h] }, { type: 'line', a: [0, h], b: [0, 0] },
];
const circleLoop = (r, c) => [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];
const plate = (id, w, h, t, holes = []) => ({
  id, type: 'extrude', profiles: [{ frame: XY, region: { outer: rectLoop(w, h), holes: holes.map((x) => circleLoop(x.d / 2, x.c)) } }],
  mode: 'one', ext1: 'distance', d1: t, op: 'new',
});
const part = (id, spec, at, extra = {}) => ({ id, type: 'part', spec, fit: false, stack: null, at, flip: false, angle: 0, offset: 0, ...extra });
async function run(features) {
  handlers.truncate({ from: 0 });
  const status = [];
  for (let i = 0; i < features.length; i++) status.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return status;
}
async function holeEdge(index, body, x, y, z) {
  const { edges } = handlers.topoSigs({ index, bodyId: body });
  const i = edges.findIndex((e) => e.t === 'CIRCLE' && e.cc && Math.hypot(e.cc[0] - x, e.cc[1] - y, e.cc[2] - z) < 1e-6);
  assert.ok(i >= 0, `hole edge at ${x}, ${y}, ${z}`);
  return { kind: 'edge', ref: { kind: 'edge', body, index: i } };
}
async function bodiesAt(index) {
  const d = handlers.display({ index, quality: 0.5 });
  const out = {};
  for (const b of d.result.all) {
    const mp = await handlers.massProps({ index, bodyId: b.id });
    out[b.id] = { id: b.id, meta: b.meta, bbox: mp.bbox, volume: mp.volume };
  }
  return out;
}

test('a structural bolt through a 1/4 in deck plate: fit to its 13/16 hole, F436 washers and a heavy hex nut, A325 parts', async () => {
  // a made-up 6 ft x 4 ft skid's 1/4 in deck plate, a 13/16 bolt hole (a 3/4 bolt's standard hole)
  const feats = [plate('deck', 72, 48, 0.25, [{ c: [6, 6], d: 0.8125 }])];
  await run(feats);
  const at = await holeEdge(0, 'deck', 6, 6, 0.25);
  const st = await run([...feats, part('b', { family: 'structural_bolt', size: '1/2-13', length: 2, material: 'f3125_a325' }, [at], {
    fit: true, stack: { headWasher: 'f436', nut: 'heavy', nutWasher: 'f436', lock: true },
  })]);
  assert.equal(st[1].status, 'ok', st[1].message);
  assert.deepEqual(new Set(st[1].result.created), new Set(['b~0w', 'b~0', 'b~0nw', 'b~0n']), 'no lock washer in a structural joint');
  const by = await bodiesAt(1);
  const bolt = by['b~0'].meta.part;
  assert.equal(bolt.size, '3/4-10', 'the largest structural bolt that passes a 13/16 hole');
  const w = partGeom(normalizeSpec({ family: 'hardened_washer', size: '3/4' }));
  const n = partGeom(normalizeSpec({ family: 'heavy_hex_nut', size: '3/4-10' }));
  // washer + 1/4 deck + washer + nut + 2 threads = 1.330: the 1-1/2 stock length
  assert.equal(bolt.length, 1.5);
  assert.equal(bolt.desc, '3/4-10 x 1-1/2 HEAVY HEX STRUCTURAL BOLT, F3125 A325');
  assert.equal(by['b~0n'].meta.part.family, 'heavy_hex_nut');
  assert.equal(by['b~0n'].meta.part.material, 'a563_dh');
  assert.equal(by['b~0n'].meta.part.desc, '3/4-10 HEAVY HEX NUT, A563 DH');
  assert.equal(by['b~0w'].meta.part.desc, '3/4 HARDENED WASHER, F436');
  near(by['b~0w'].bbox.min[2], 0.25, 1e-4); near(by['b~0w'].bbox.max[2], 0.25 + w.T, 1e-4);
  near(by['b~0'].bbox.max[2], 0.25 + w.T + 15 / 32, 2e-3, 'heavy head top ');
  near(by['b~0n'].bbox.max[2], -w.T, 1e-4); near(by['b~0n'].bbox.min[2], -w.T - n.H, 1e-4);
  // a galvanized bolt brings galvanized nut and washers
  const st2 = await run([...feats, part('b', { family: 'structural_bolt', size: '3/4-10', length: 2, material: 'f3125_a325_hdg' }, [at], { stack: { headWasher: 'none', nut: 'heavy', nutWasher: 'f436' } })]);
  assert.equal(st2[1].status, 'ok', st2[1].message);
  const by2 = await bodiesAt(1);
  assert.equal(by2['b~0n'].meta.part.material, 'a563_dh_hdg');
  assert.equal(by2['b~0nw'].meta.part.material, 'f436_hdg');
});

test('Offset lifts the bolt head and what is under it; the nut and its washer stay on the far face (fit grows the length)', async () => {
  const feats = [plate('p', 8, 8, 0.25, [{ c: [2, 2], d: 0.6875 }])];
  await run(feats);
  const at = await holeEdge(0, 'p', 2, 2, 0.25);
  const stack = { headWasher: 'none', nut: 'heavy', nutWasher: 'f436' };
  const w = partGeom(normalizeSpec({ family: 'hardened_washer', size: '5/8' }));
  const n = partGeom(normalizeSpec({ family: 'heavy_hex_nut', size: '5/8-11' }));
  for (const off of [0, 0.25]) {
    const st = await run([...feats, part('b', { family: 'structural_bolt', size: '5/8-11', length: 2, material: 'f3125_a325' }, [at], { stack, offset: off })]);
    assert.equal(st[1].status, 'ok', st[1].message);
    const by = await bodiesAt(1);
    near(by['b~0'].bbox.max[2], 0.25 + off + 25 / 64, 2e-3, `offset ${off}: head top `);
    near(by['b~0nw'].bbox.max[2], 0, 1e-4, `offset ${off}: the nut's washer against the plate's underside `);
    near(by['b~0n'].bbox.max[2], -w.T, 1e-4, `offset ${off}: the nut under its washer `);
    near(by['b~0n'].bbox.min[2], -w.T - n.H, 1e-4);
  }
  // fit: the 1/4 lift needs 1/4 more length (5/8: plate .25 + washer .1495 + nut .609 + 2 threads .182 = 1.19 -> 1-1/4;
  // + .25 = 1.44 -> 1-1/2)
  const need0 = 0.25 + w.T + n.H + 2 / 11;
  const stock = (need) => lengthsOf('structural_bolt', '5/8-11').find((L) => L >= need - 1e-6);
  assert.deepEqual([stock(need0), stock(need0 + 0.25)], [1.25, 1.5]);
  const lens = [];
  for (const off of [0, 0.25]) {
    await run([...feats, part('b', { family: 'structural_bolt', size: '5/8-11', length: 2, material: 'f3125_a325' }, [at], { stack, offset: off, fit: true })]);
    lens.push((await bodiesAt(1))['b~0'].meta.part.length);
  }
  assert.deepEqual(lens, [1.25, 1.5]);
  // a hex cap screw's stack the same (an earlier bug: the nut had moved up 1/4 into the plate)
  const st = await run([...feats, part('s', { family: 'hex_cap_screw', size: '1/2-13', length: 2 }, [at], { stack: { nut: 'hex' }, offset: 0.25 })]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const by = await bodiesAt(1);
  near(by['s~0n'].bbox.max[2], 0, 1e-4, 'the nut stays under the plate ');
});

// ---------------------------------------------------------------------- the nut seats under what the bolt clamps
const XZ = ORIGIN_FRAMES.XZ;
const polyLoop = (pts) => pts.map((a, i) => ({ type: 'line', a, b: pts[(i + 1) % pts.length] }));
/** A beam lying along -Y from a section drawn in XZ (x across, z up), `len` long. */
const beam = (id, pts, len = 24) => ({ id, type: 'extrude', profiles: [{ frame: XZ, region: { outer: polyLoop(pts), holes: [] } }], mode: 'one', ext1: 'distance', d1: len, op: 'new' });
/** A round hole down through the top `depth` of a body from z = top, at (x, y). */
const holeDown = (id, x, y, top, depth, d) => ({ id, type: 'extrude', op: 'cut', targets: null, profiles: [{ frame: { ...XY, o: [0, 0, top] }, region: { outer: circleLoop(d / 2, [x, y]), holes: [] } }], mode: 'one', ext1: 'distance', d1: -depth });
const overlap = (index, a, b) => (handlers.interference114({ index, groups: [[a], [b]] }).result.pairs.find((p) => !p.touch)?.volume || 0);

// a made-up W6x12 (d 6.03, bf 4, tf .28, tw .23, its fillets drawn as straight corners out to k1 9/16); the hole 1-3/8
// off the web, so its washer and nut clear the fillet
const W = { d: 6.03, bf: 4, tf: 0.28, tw: 0.23, k1: 0.5625, fv: 0.25 };
const wPts = (() => {
  const { d, bf, tf, tw, k1, fv } = W, b = bf / 2, w = tw / 2;
  return [[-b, 0], [b, 0], [b, tf], [k1, tf], [w, tf + fv], [w, d - tf - fv], [k1, d - tf], [b, d - tf], [b, d], [-b, d], [-b, d - tf], [-k1, d - tf], [-w, d - tf - fv], [-w, tf + fv], [-k1, tf], [-b, tf]];
})();

test('a bolt through a W-shape\'s top flange: its nut under the top flange, not under the beam (a hole, and a face point on the web line)', async () => {
  const feats = [beam('w', wPts), holeDown('h', 1.375, -12, W.d, W.tf + 0.05, 0.8125)];
  let st = await run(feats);
  assert.equal(st[1].status, 'ok', st[1].message);
  const at = await holeEdge(1, 'w', 1.375, -12, W.d);
  const stack = { headWasher: 'f436', nut: 'heavy', nutWasher: 'f436' };
  st = await run([...feats, part('b', { family: 'structural_bolt', size: '3/4-10', length: 2, material: 'f3125_a325' }, [at], { fit: true, stack })]);
  assert.equal(st[2].status, 'ok', st[2].message);
  let by = await bodiesAt(2);
  const w = partGeom(normalizeSpec({ family: 'hardened_washer', size: '3/4' }));
  near(by['b~0nw'].bbox.max[2], W.d - W.tf, 1e-4, 'the washer against the flange\'s underside ');
  near(by['b~0n'].bbox.max[2], W.d - W.tf - w.T, 1e-4, 'the nut under it ');
  near(by['b~0'].meta.part.grip, W.tf, 1e-3, 'it clamps the flange ');
  const need = w.T + W.tf + w.T + partGeom(normalizeSpec({ family: 'heavy_hex_nut', size: '3/4-10' })).H + 2 / 10;
  assert.equal(by['b~0'].meta.part.length, lengthsOf('structural_bolt', '3/4-10').find((L) => L >= need), 'fit for the flange, not the beam');
  // the same bolt put on the top face on the web's line (no hole drawn): the nut under the flange, and said that the web
  // is in its way (before: the probe ran down the web and put the nut under the whole beam, at z = 0)
  const { faces } = handlers.topoSigs({ index: 1, bodyId: 'w' });
  const top = faces.findIndex((f) => f.t === 'PLANE' && f.n?.[2] > 0.99 && Math.abs(f.c[2] - W.d) < 1e-6);
  st = await run([...feats, part('b', { family: 'structural_bolt', size: '3/4-10', length: 2, material: 'f3125_a325' }, [{ kind: 'face', ref: { kind: 'face', body: 'w', index: top }, p: [0, -6, W.d] }], { stack })]);
  by = await bodiesAt(2);
  assert.ok(by['b~0n'].bbox.min[2] > W.d - 1.5, `the nut under the top flange (${by['b~0n'].bbox.min[2]}), not at the bottom of the beam`);
  assert.ok(by['b~0nw'].bbox.max[2] <= W.d - W.tf + 1e-4, 'its washer no higher than the flange\'s underside (down on the fillets: clear of them)');
  assert.match(st[2].message || '', /web or its fillet/);
});

// a made-up C6x8.2 lying on its back (web at x 0 to .2, flanges out to 1.92 at the top and bottom), its flanges' inner
// faces sloping 1:6: .200 thick at the toe, .343 in the middle, .486 at the web
const C = { d: 6, bf: 1.92, tw: 0.2, tf: 0.343 };
const tAt = (x) => C.tf + ((C.tw + (C.bf - C.tw) / 2) - x) / 6;
const cPts = [[0, 0], [C.bf, 0], [C.bf, tAt(C.bf)], [C.tw, tAt(C.tw)], [C.tw, C.d - tAt(C.tw)], [C.bf, C.d - tAt(C.bf)], [C.bf, C.d], [0, C.d]];

test('a bolt through a C-channel\'s tapered flange: the nut clear of the slope, and a beveled washer seats it square', async () => {
  const feats = [beam('c', cPts), holeDown('h', 1.1, -12, C.d, 0.6, 0.8125)];
  let st = await run(feats);
  assert.equal(st[1].status, 'ok', st[1].message);
  const at = await holeEdge(1, 'c', 1.1, -12, C.d);
  const bolt = { family: 'structural_bolt', size: '3/4-10', length: 2.5, material: 'f3125_a325' };
  // a flat F436 washer and the nut: down to the flange's thickest point under them, nothing in the flange; said
  st = await run([...feats, part('b', bolt, [at], { stack: { headWasher: 'none', nut: 'heavy', nutWasher: 'f436' } })]);
  assert.equal(st[2].status, 'warn', st[2].message);
  assert.match(st[2].message, /slopes about 1:6/);
  let by = await bodiesAt(2);
  assert.ok(overlap(2, 'c', 'b~0nw') < 1e-6 && overlap(2, 'c', 'b~0n') < 1e-6, `the washer and nut clip nothing (${overlap(2, 'c', 'b~0nw')}, ${overlap(2, 'c', 'b~0n')})`);
  const w = partGeom(normalizeSpec({ family: 'hardened_washer', size: '3/4' }));
  // its deepest point under the washer (1.468 OD, centred at x 1.1): toward the web, x .366
  assert.ok(C.d - by['b~0nw'].bbox.max[2] <= tAt(1.1 - w.OD / 2) + 2e-3 && C.d - by['b~0nw'].bbox.max[2] >= tAt(1.1 - w.OD / 2) - 0.02, `down to the slope's deepest under the washer (${C.d - by['b~0nw'].bbox.max[2]} vs ${tAt(1.1 - w.OD / 2)})`);
  // a beveled washer: its sloped face on the flange, thick side out at the toe, the nut square under it
  st = await run([...feats, part('b', bolt, [at], { stack: { headWasher: 'none', nut: 'heavy', nutWasher: 'bevel' } })]);
  assert.equal(st[2].status, 'ok', st[2].message);
  by = await bodiesAt(2);
  assert.equal(by['b~0nw'].meta.part.desc, '3/4 BEVELED WASHER 1:6, F436');
  assert.ok(overlap(2, 'c', 'b~0nw') < 2e-4, `the beveled washer lies on the slope (overlap ${overlap(2, 'c', 'b~0nw')})`);
  const bw = partGeom(normalizeSpec({ family: 'beveled_washer', size: '3/4' }));
  near(by['b~0n'].bbox.max[2], C.d - tAt(1.1) - bw.T, 0.01, 'the nut under the washer\'s flat face ');
  // the washer is thick where the flange is thin: its lowest point (its flat face) is level, its top follows the flange
  near(by['b~0nw'].bbox.min[2], C.d - tAt(1.1) - bw.T, 0.01, 'its flat face square to the bolt ');
  // the beveled washer on a flat plate is said to be the wrong one
  const pf = [plate('p', 8, 8, 0.5, [{ c: [2, 2], d: 0.8125 }])];
  await run(pf);
  const pat = await holeEdge(0, 'p', 2, 2, 0.5);
  st = await run([...pf, part('b', bolt, [pat], { stack: { headWasher: 'none', nut: 'heavy', nutWasher: 'bevel' } })]);
  assert.match(st[1].message || '', /flat: a beveled washer is for a tapered/);
  by = await bodiesAt(1);
  assert.ok(overlap(1, 'p', 'b~0nw') < 1e-6, 'and it clips nothing there either');
});

test('beveled washers (ASTM F436): 1-3/4 square to 1 in, 2-1/4 above, 5/16 thick in the middle, 1:6', () => {
  const r = partRow('beveled_washer', '3/4');
  near(r.A, 1.75); near(r.D, 13 / 16); near(r.T, 0.3125); near(r.slope, 1 / 6);
  near(partRow('beveled_washer', '1-1/4').A, 2.25); near(partRow('beveled_washer', '1-1/2').D, 1.625);
  assert.equal(searchParts('3/4 beveled washer').matches[0].spec.family, 'beveled_washer');
  const [, , NW] = stackChoices('structural_bolt');
  assert.deepEqual(NW.map((o) => o.value), ['none', 'f436', 'bevel']);
});

test('the 5/8 parts agree: head and nut 1-1/16 across the flats, head 25/64 high, nut 39/64 thick', () => {
  const b = partGeom(normalizeSpec({ family: 'structural_bolt', size: '5/8-11', length: 2 }));
  const n = partGeom(normalizeSpec({ family: 'heavy_hex_nut', size: '5/8-11' }));
  assert.equal(b.F, 17 / 16); assert.equal(b.H, 25 / 64);
  assert.equal(n.F, 17 / 16); assert.equal(n.H, 39 / 64);
});

test('plain steel and zinc-plated hardware: the everyday bolts, nuts, washers and rod come plain too; new structural parts are plain', () => {
  for (const f of ['hex_cap_screw', 'hex_nut', 'flat_washer_sae', 'flat_washer_uss', 'lock_washer', 'threaded_rod']) {
    const ids = materialsOf(f).map((m) => m.id);
    assert.ok(ids.includes('steel_plain') && ids.includes('steel_zinc'), `${f}: ${ids}`);
  }
  assert.equal(partDesc({ family: 'hex_cap_screw', size: '1/2-13', length: 2, material: 'steel_plain' }), 'HEX CAP SCREW 1/2-13 X 2 PLAIN');
  assert.equal(normalizeSpec({ family: 'hex_cap_screw' }).material, 'steel_gr5', 'the cap screw\'s default stays');
  assert.equal(normalizeSpec({ family: 'structural_bolt' }).material, 'f3125_a325');
  assert.equal(normalizeSpec({ family: 'heavy_hex_nut' }).material, 'a563_dh');
  assert.equal(normalizeSpec({ family: 'hardened_washer' }).material, 'f436');
  assert.equal(searchParts('1/2-13 x 2 hex cap screw plain').matches[0].spec.material, 'steel_plain');
});

// (0.119.0, a report on 0.118.1: the heavy nut landed one nut thickness off the steel, past the bolt's end)
// A nut and washer modeled by hand on the hole (a set being moved over to library parts) are not steel the bolt clamps:
// the library nut seats where they are, against the plate, and says so.
const hexLoop = (F, c) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 6 + (i * Math.PI) / 3, R = F / Math.sqrt(3); return [c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)]; });
/** A heavy hex nut modeled by hand: a hex prism across flats F with a bore, H thick, from z = top down. */
const handNut = (id, c, F, H, bore, top) => ({ id, type: 'extrude', profiles: [{ frame: { ...XY, o: [0, 0, top] }, region: { outer: polyLoop(hexLoop(F, c)), holes: [circleLoop(bore / 2, c)] } }], mode: 'one', ext1: 'distance', d1: -H, op: 'new' });

test('a nut modeled by hand on the hole is no steel to clamp: the library nut seats tight to the plate (it was one nut thickness off)', async () => {
  const n = partGeom(normalizeSpec({ family: 'heavy_hex_nut', size: '5/8-11' }));
  const bolt = { family: 'structural_bolt', size: '5/8-11', length: 1.25, material: 'f3125_a325' };
  // a 1/4 base plate and a 3/8 deck under it (made up), the 11/16 hole through both, a hand nut tight under the deck
  const feats = [plate('base', 8, 8, 0.25, [{ c: [2, 2], d: 0.6875 }]), { ...plate('deck', 8, 8, 0.375, [{ c: [2, 2], d: 0.6875 }]), profiles: [{ frame: { ...XY, o: [0, 0, -0.375] }, region: { outer: rectLoop(8, 8), holes: [circleLoop(0.6875 / 2, [2, 2])] } }] }];
  await run(feats);
  const at = await holeEdge(0, 'base', 2, 2, 0.25);
  const stack = { headWasher: 'none', nut: 'heavy', nutWasher: 'none' };
  let st = await run([...feats, part('b', bolt, [at], { stack })]);
  assert.equal(st[2].status, 'ok', st[2].message);
  let by = await bodiesAt(2);
  near(by['b~0n'].bbox.max[2], -0.375, 1e-4, 'no hand nut: tight under the deck ');
  // the same with a hand-modeled heavy nut where the library one goes
  const hn = handNut('hn', [2, 2], n.F, n.H, 0.625, -0.375);
  st = await run([...feats, hn, part('b', bolt, [at], { stack })]);
  assert.ok(st[3].status === 'ok' || st[3].status === 'warn', st[3].message);
  by = await bodiesAt(3);
  near(by['b~0n'].bbox.max[2], -0.375, 1e-4, 'with a hand nut there: still tight under the deck, not a nut thickness lower ');
  near(by['b~0'].meta.part.grip, 0.625, 1e-3, 'it clamps the plate and the deck, not the hand nut ');
  assert.match(st[3].message || '', /modeled by hand/);
  // fit sizes the bolt for the steel, not the steel and the hand nut
  st = await run([...feats, hn, part('b', bolt, [at], { stack, fit: true })]);
  by = await bodiesAt(3);
  const need = 0.625 + n.H + 2 / 11;
  assert.equal(by['b~0'].meta.part.length, lengthsOf('structural_bolt', '5/8-11').find((L) => L >= need - 1e-6));
});
