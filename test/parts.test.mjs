// Parts library (Stage 11): the catalog (sizes, names, search, hole fits, every size builds a geometry record) and the
// kernel's Insert Part feature — placement on hole edges, hole walls, faces and points; Fit to Hole (screw size from
// the hole, stock length from the material clamped, stacked plates counted together, a gap ends the stack); the
// fastener stack; rivet size from the drill size; flip, rotation and offset; identical copies reuse one base shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  PART_FAMILIES, PART_MATERIALS, sizesOf, lengthsOf, normalizeSpec, partGeom, partName, partDesc, partInfo, threadOf,
  holeFit, findParts, materialsOf, partFamily, hardwareRank, HARDWARE_ORDER, partRow, variantsOf, searchParts, partWeight,
  materialMatches,
} from '../src/parts/catalog.js';
import { fmtWeight } from '../src/parts/bom.js';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';

const near = (a, b, tol = 1e-4, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);

// ====================================================================== catalog
test('every family has sizes, materials, a short standard and an icon; every size and length builds a geometry record', () => {
  assert.ok(PART_FAMILIES.length >= 13);
  let n = 0;
  for (const f of PART_FAMILIES) {
    assert.ok(f.label && f.icon && f.group, f.id);
    assert.ok(f.standard && f.standard.length <= 24, `${f.id}: short standard "${f.standard}"`);
    assert.ok(f.standardFull, f.id);
    const sizes = sizesOf(f.id);
    assert.ok(sizes.length > 0, `${f.id} has sizes`);
    assert.ok(materialsOf(f.id).length > 0, `${f.id} has materials`);
    // bought equipment is weighed by its maker's printed weight ('supplied' has no density); everything else by its metal
    for (const m of materialsOf(f.id)) assert.ok(m.label && m.pick && (m.density > 0 || m.id === 'supplied') && m.dwg, `${f.id} material ${m.id}`);
    assert.ok(HARDWARE_ORDER.includes(f.id), `${f.id} has a place in hardware lists`);
    for (const size of sizes) {
      const lens = lengthsOf(f.id, size);
      for (const length of lens.length ? lens : [undefined]) {
        const spec = normalizeSpec({ family: f.id, size, length });
        assert.equal(spec.size, size);
        const g = partGeom(spec);
        assert.ok(g && typeof g.kind === 'string', `${f.id} ${size} ${length}`);
        for (const [k, v] of Object.entries(g)) if (typeof v === 'number') assert.ok(Number.isFinite(v) && v >= 0, `${f.id} ${size} ${length}: ${k} = ${v}`);
        n++;
      }
    }
  }
  assert.ok(n > 500, `${n} geometries`);
  assert.equal(hardwareRank('hex_cap_screw'), 0);
  assert.ok(hardwareRank('hex_nut') > hardwareRank('blind_rivet'));
  assert.equal(hardwareRank('nope'), 99);
});

test('dimensions follow the published tables (head bigger than the shank, washer ring, nut across flats)', () => {
  for (const size of sizesOf('hex_cap_screw')) {
    const g = partGeom(normalizeSpec({ family: 'hex_cap_screw', size, length: lengthsOf('hex_cap_screw', size)[0] }));
    assert.ok(g.F > g.d && g.G > g.F && g.H > 0 && g.dp < g.d, `hex cap screw ${size}`);
    assert.ok(g.LT <= g.L + 1e-9, `thread length within the screw ${size}`);
  }
  for (const fam of ['flat_washer_sae', 'flat_washer_uss', 'lock_washer']) {
    for (const size of sizesOf(fam)) {
      const g = partGeom(normalizeSpec({ family: fam, size }));
      assert.ok(g.OD > g.ID && g.T > 0, `${fam} ${size}`);
    }
  }
  for (const size of sizesOf('hex_nut')) {
    const g = partGeom(normalizeSpec({ family: 'hex_nut', size }));
    assert.ok(g.F > threadOf(size).d, `nut ${size}`);
    const types = variantsOf('hex_nut', size).map((v) => v.value);
    if (types.includes('jam')) assert.ok(partGeom(normalizeSpec({ family: 'hex_nut', size, variant: 'jam' })).H < g.H, `jam nut ${size}`);
    else assert.equal(normalizeSpec({ family: 'hex_nut', size, variant: 'jam' }).variant, 'regular', `no ${size} jam nut`);
  }
  assert.deepEqual(variantsOf('hex_nut', '#10-24').map((v) => v.value), ['regular']);
  assert.deepEqual(variantsOf('hex_nut', '1/2-13').map((v) => v.value), ['regular', 'jam']);
  assert.equal(variantsOf('hex_cap_screw', '1/2-13'), null);
  // 1/4-20: 7/16 across flats, 5/32 high; 2D + 1/4 of thread on a 1-1/4 screw
  const s = partGeom(normalizeSpec({ family: 'hex_cap_screw', size: '1/4-20', length: 1.25 }));
  near(s.F, 0.4375); near(s.H, 0.15625); near(s.LT, 0.75);
  const t = threadOf('1/4-20');
  assert.equal(t.tap_drill, '#7');
  near(t.clearance_close, 0.266); near(t.clearance_normal, 0.281);
  assert.equal(threadOf('3/8').size, '3/8-16', 'a washer size maps to its coarse thread');
});

test('names, descriptions and facts', () => {
  assert.equal(partName({ family: 'hex_cap_screw', size: '3/8-16', length: 1 }), '3/8-16 x 1 Hex Cap Screw, Grade 5 zinc');
  assert.equal(partDesc({ family: 'hex_cap_screw', size: '3/8-16', length: 1 }), 'HEX CAP SCREW 3/8-16 X 1 GRADE 5 ZINC');
  assert.equal(partName({ family: 'hex_nut', size: '1/2-13', variant: 'jam' }), '1/2-13 Jam Nut, Grade 5 zinc');
  assert.match(partName({ family: 'blind_rivet', size: '1/8', length: '4-2' }), /^1\/8 Blind Rivet 4-2 \(grip \.063"-\.125"\)/);
  assert.match(partName({ family: 'ball_bearing', size: '6204' }), /^6204-2RS Ball Bearing, 20 x 47 x 14 mm/);
  const facts = Object.fromEntries(partInfo({ family: 'hex_cap_screw', size: '1/4-20', length: 1.25 }).map((f) => [f.k, f.v]));
  assert.equal(facts.Standard, 'ASME B18.2.1');
  assert.equal(facts.Head, '7/16" across flats, 5/32" high');
  assert.equal(facts['Thread length'], '3/4"');
  assert.equal(facts['Tap drill'], '#7 (.2010")');
  assert.equal(PART_MATERIALS.steel_gr5.pick, 'Grade 5, zinc');
  assert.equal(partRow('blind_rivet', '1/8').drill, '#30');
});

test('hole fit words: tapped, close, normal, loose', () => {
  assert.equal(holeFit('1/4-20', 0.201), 'tapped');
  assert.equal(holeFit('1/4-20', 0.266), 'close');
  assert.equal(holeFit('1/4-20', 0.281), 'normal');
  assert.equal(holeFit('1/4-20', 0.4), 'loose');
});

test('search: shop words find the part, size, length, material and type', () => {
  const one = (q) => findParts(q, { limit: 1 })[0]?.spec;
  assert.deepEqual(one('3/8-16 x 1 hex cap screw'), { family: 'hex_cap_screw', size: '3/8-16', length: 1, material: 'steel_gr5', variant: null });
  assert.deepEqual(one('3/8 x 1-1/2 hex bolt'), { family: 'hex_cap_screw', size: '3/8-16', length: 1.5, material: 'steel_gr5', variant: null });
  assert.equal(one('grade 8 1/2-13 x 2 bolt').material, 'steel_gr8');
  assert.deepEqual(one('jam nut 1/2'), { family: 'hex_nut', size: '1/2-13', length: null, material: 'steel_gr5', variant: 'jam' });
  assert.equal(one('1/4-20 hex nut stainless').material, 'ss18_8');
  assert.equal(one('1/2 uss washer').family, 'flat_washer_uss');
  assert.equal(one('5/16 lock washer').family, 'lock_washer');
  assert.deepEqual(one('3/8 all thread 36'), { family: 'threaded_rod', size: '3/8-16', length: 36, material: 'steel_zinc', variant: null });
  assert.equal(one('1/4-20 x 3/4 socket head').family, 'socket_head_cap_screw');
  assert.deepEqual(one('#10 x 3/4 self-drilling screw'), { family: 'self_drilling_screw', size: '#10-16', length: 0.75, material: 'steel_zinc', variant: null });
  assert.equal(one('#8 x 1/2 zip screw').family, 'sheet_metal_screw');
  assert.deepEqual(one('1/8 rivet 4-2'), { family: 'blind_rivet', size: '1/8', length: '4-2', material: 'al_steel_mandrel', variant: null });
  assert.equal(one('6204 bearing').size, '6204');
  assert.equal(one('r8 bearing').size, 'R8');
  assert.equal(one('UCP205 pillow block').size, 'UCP205');
  assert.equal(one('NEMA 23').size, 'NEMA 23');
  assert.equal(findParts('purple elephant', { limit: 1 }).length, 0);
});

test('search refuses what the library lacks, and says when it guessed', () => {
  for (const q of ['nylock nut 1/4', 'lock nut 3/8', 'wing nut', 'carriage bolt 3/8 x 2', 'fender washer 1/4', 'grade 2 1/2-13 x 2 bolt',
    '#10-32 x 1/2 machine screw', 'flat head screw #8 x 1', 'M8 bolt', '1/4 flange nut', 'u-bolt']) {
    const r = searchParts(q);
    assert.ok(r.refused && !r.matches.length, `${q} refused (${JSON.stringify(r)})`);
  }
  assert.match(searchParts('nylock nut 1/4').refused, /nylon-insert/);
  let r = searchParts('hex nut');
  assert.equal(r.matches[0].name, '3/8-16 Hex Nut, Grade 5 zinc');
  assert.match(r.matches[0].notes[0], /no size given/);
  r = searchParts('1/4-20 x 100 hex bolt');
  assert.equal(r.matches[0].spec.length, 6);
  assert.match(r.matches[0].notes[0], /not a stock length .* 6"/);
  r = searchParts('3/8 x 37 all thread');
  assert.equal(r.matches[0].spec.length, 37, 'rod is cut to any length');
  assert.deepEqual(searchParts('1/4-20 x 1 hex cap screw').matches[0].notes, []);
  assert.ok(materialMatches('steel_gr8', 'Grade 8') && materialMatches('ss18_8', 'stainless') && !materialMatches('steel_gr5', 'grade 8'));
});

test('weights: published masses for bearings and motors, the model volume for the rest', () => {
  near(partWeight({ family: 'ball_bearing', size: '6204' }, 99), partRow('ball_bearing', '6204').mass_kg * 2.20462, 1e-9);
  const n17 = lengthsOf('nema_motor', 'NEMA 17');
  near(partWeight({ family: 'nema_motor', size: 'NEMA 17', length: n17.at(-1) }, 99), 0.36 * 2.20462, 1e-9);
  near(partWeight({ family: 'hex_cap_screw', size: '1/4-20', length: 1 }, 0.1), 0.1 * 0.2836, 1e-12);
  near(partWeight({ family: 'blind_rivet', size: '1/8', length: '4-2' }, 0.01), 0.01 * 0.0975, 1e-12);
});

test('data center parts (0.97.0): rack cabinets and raised floor panels at their makers\' printed sizes, weighed as printed, found by model and size words', () => {
  assert.deepEqual(sizesOf('rack_cabinet'), ['AR3100 42U', 'AR3300 42U', 'AR3350 42U', 'AR3357 48U', 'VR3100 42U', 'SR42UBWD 42U']);
  assert.equal(partFamily('rack_cabinet').group, 'Data Center');
  const rack = normalizeSpec({ family: 'rack_cabinet' });
  assert.equal(rack.size, 'AR3100 42U');
  assert.equal(rack.material, 'supplied');
  assert.deepEqual(partGeom(rack), { kind: 'cabinet', W: 23.62, D: 42.13, H: 78.39, u: 42, opening: 17.72, holeC: 18.312, panelW: 19, U: 1.75 });
  assert.equal(partName(rack), 'AR3100 42U Rack Cabinet, 600 x 1070 mm');
  assert.equal(partDesc(rack), 'RACK CABINET APC NETSHELTER SX AR3100 42U 600 X 1070 MM');
  const facts = Object.fromEntries(partInfo(rack).map((f) => [f.k, f.v]));
  assert.equal(facts.Size, '23.62" W x 42.13" D x 78.39" H (600 x 1070 x 1991 mm)');
  assert.match(facts.Rails, /^42U of 19" rails: 1\.75" a U, holes 18\.312" apart across, 17\.72" clear/);
  assert.equal(facts['Empty weight'], undefined, 'the weight is on the card\'s weight line, as for every part');
  assert.equal(facts['Load rating'], '3750 lb static, 2250 lb rolling');
  assert.equal(facts.Note, undefined, 'the APC datasheets agree');
  assert.match(Object.fromEntries(partInfo({ family: 'rack_cabinet', size: 'VR3100 42U' }).map((f) => [f.k, f.v])).Note, /disagree/);
  near(partWeight(rack, 1e6), 275.78, 1e-9, 'the empty weight the datasheet prints, not the box\'s volume');
  // floor panels: square and thickness as printed; a weight only where the sheet prints one
  const perf = normalizeSpec({ family: 'floor_panel', size: 'DirectPerf 25%' });
  assert.deepEqual(partGeom(perf), { kind: 'floorpanel', S: 24, t: 1.375, open: 25 });
  assert.equal(partName(perf), 'DirectPerf 25% Raised Floor Panel, 24 x 24 in');
  near(partWeight(perf, 1), 6.85 * 4, 1e-9, '6.85 lb a square foot, 4 square feet');
  assert.equal(partWeight({ family: 'floor_panel', size: 'ConCore 1000' }, 999), null, 'no weight printed: none made up');
  assert.equal(partGeom({ family: 'floor_panel', size: 'DirectAire 68%' }).S, 23.985);
  assert.match(Object.fromEntries(partInfo({ family: 'floor_panel', size: 'DirectAire 68%' }).map((f) => [f.k, f.v])).Size, /^23\.975" to 23\.995" square, 2" thick/);
  // search: models, U, width x depth, makers; panels by name, open area, load; what is not here yet is refused
  const names = (q) => searchParts(q).matches.map((m) => m.spec.size);
  assert.equal(names('apc ar3350')[0], 'AR3350 42U');
  assert.deepEqual(names('48u rack'), ['AR3357 48U']);
  assert.deepEqual(names('600 x 1200 rack cabinet'), ['AR3300 42U']);
  assert.equal(names('42u rack').length, 5);
  assert.deepEqual(names('25% perforated floor tile'), ['DirectPerf 25%']);
  assert.deepEqual(names('concore 1250'), ['ConCore 1250']);
  assert.match(searchParts('ladder rack').refused, /no raised floor pedestals or stringers, ladder rack, cable tray or aisle containment yet/);
  assert.match(searchParts('rack').matches[0].notes[0], /no size given: the default AR3100/);
});

test('weights read like a shop: three places for small hardware', () => {
  assert.equal(fmtWeight(0.0044), '0.004');
  assert.equal(fmtWeight(0.022), '0.022');
  assert.equal(fmtWeight(2.345), '2.35');
  assert.equal(fmtWeight(123.45), '123.5');
  assert.equal(fmtWeight(null), '');
  assert.equal(fmtWeight(0), '0');
  assert.equal(fmtWeight(0.0003), '<0.001', 'a rivet');
});

// ====================================================================== kernel
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const XY = ORIGIN_FRAMES.XY;
const rectLoop = (w, h, x0 = 0, y0 = 0) => [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
];
const circleLoop = (r, c) => [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];
/** A plate w x h, `t` thick, from z0, with round holes [{c, d}]. */
const plate = (id, w, h, t, holes = [], z0 = 0) => ({
  id, type: 'extrude', profiles: [{ frame: { ...XY, o: [0, 0, z0] }, region: { outer: rectLoop(w, h), holes: holes.map((x) => circleLoop(x.d / 2, x.c)) } }],
  mode: 'one', ext1: 'distance', d1: t, op: 'new',
});
const part = (id, spec, at, extra = {}) => ({ id, type: 'part', spec, fit: false, stack: null, at, flip: false, angle: 0, offset: 0, ...extra });

async function run(features) {
  handlers.truncate({ from: 0 });
  const status = [];
  for (let i = 0; i < features.length; i++) status.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return status;
}
/** Index of the round edge of a body's hole at (x, y, z). */
async function holeEdge(index, body, x, y, z) {
  const { edges } = handlers.topoSigs({ index, bodyId: body });
  const i = edges.findIndex((e) => e.t === 'CIRCLE' && e.cc && Math.hypot(e.cc[0] - x, e.cc[1] - y, e.cc[2] - z) < 1e-6);
  assert.ok(i >= 0, `hole edge at ${x}, ${y}, ${z}`);
  return { kind: 'edge', ref: { kind: 'edge', body, index: i } };
}
/** Bodies of the state after feature `index`: [{id, meta, bbox, volume}]. */
async function bodiesAt(index) {
  const d = handlers.display({ index, quality: 0.5 });
  const out = [];
  for (const b of d.result.all) {
    const mp = await handlers.massProps({ index, bodyId: b.id });
    out.push({ id: b.id, kind: b.kind, meta: b.meta, bbox: mp.bbox, volume: mp.volume });
  }
  return out;
}

test('a hex cap screw on a hole edge: fit to the hole and the plate, with its full stack', async () => {
  const feats = [plate('p', 6, 4, 0.5, [{ c: [1, 1], d: 0.281 }])];
  await run(feats);
  const at = await holeEdge(0, 'p', 1, 1, 0.5);
  const st = await run([...feats, part('s', { family: 'hex_cap_screw', size: '1/2-13', length: 3 }, [at], {
    fit: true, stack: { headWasher: 'sae', nut: 'hex', nutWasher: 'sae', lock: true },
  })]);
  assert.equal(st[1].status, 'ok', st[1].message);
  assert.deepEqual(new Set(st[1].result.created), new Set(['s~0w', 's~0', 's~0nw', 's~0lw', 's~0n']));
  const bodies = await bodiesAt(1);
  const by = Object.fromEntries(bodies.map((b) => [b.id, b]));
  const screw = by['s~0'];
  assert.equal(screw.kind, 'part');
  assert.equal(screw.meta.part.size, '1/4-20', 'the largest screw that passes a .281 hole');
  assert.equal(screw.meta.part.length, 1.25, 'shortest stock length through washer, plate, washer, lock washer, nut + 2 threads');
  near(screw.meta.part.grip, 0.5);
  near(screw.meta.part.hole, 0.281, 1e-6);
  assert.equal(screw.meta.part.desc, 'HEX CAP SCREW 1/4-20 X 1-1/4 GRADE 5 ZINC');
  // stack along the hole: washer on top, head on the washer, the far side washer / lock washer / nut under the plate
  const w = partGeom(normalizeSpec({ family: 'flat_washer_sae', size: '1/4' }));
  const lw = partGeom(normalizeSpec({ family: 'lock_washer', size: '1/4' }));
  const nut = partGeom(normalizeSpec({ family: 'hex_nut', size: '1/4-20' }));
  near(by['s~0w'].bbox.min[2], 0.5, 1e-4); near(by['s~0w'].bbox.max[2], 0.5 + w.T, 1e-4);
  near(screw.bbox.max[2], 0.5 + w.T + 0.15625, 2e-3, 'head top ');
  near(screw.bbox.min[2], 0.5 + w.T - 1.25, 2e-3, 'screw tip ');
  near(by['s~0nw'].bbox.max[2], 0, 1e-4); near(by['s~0nw'].bbox.min[2], -w.T, 1e-4);
  near(by['s~0lw'].bbox.max[2], -w.T, 1e-4);
  near(by['s~0n'].bbox.max[2], -w.T - lw.T, 1e-4); near(by['s~0n'].bbox.min[2], -w.T - lw.T - nut.H, 1e-4);
  for (const b of [screw, by['s~0n']]) { near((b.bbox.min[0] + b.bbox.max[0]) / 2, 1, 1e-3); near((b.bbox.min[1] + b.bbox.max[1]) / 2, 1, 1e-3); }
  assert.equal(by['s~0w'].meta.part.role, 'washer');
  assert.equal(by['s~0n'].meta.part.role, 'nut');
  assert.equal(by['s~0n'].meta.part.material, 'steel_gr5');
});

test('fit size from the hole; a thicker plate takes a longer screw; plates that touch clamp together, a gap ends the stack', async () => {
  // a .406 hole takes 3/8-16 (normal clearance)
  let feats = [plate('p', 6, 4, 0.5, [{ c: [2, 2], d: 0.406 }])];
  await run(feats);
  let at = await holeEdge(0, 'p', 2, 2, 0.5);
  let st = await run([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 1 }, [at], { fit: true, stack: { nut: 'hex' } })]);
  let screw = (await bodiesAt(1)).find((b) => b.id === 's~0');
  assert.equal(screw.meta.part.size, '3/8-16');
  // two 1/4 plates touching: grip 1/2; a 1/8 gap between them: only the top plate is clamped
  for (const [gap, grip] of [[0, 0.5], [0.125, 0.25]]) {
    feats = [plate('a', 6, 4, 0.25, [{ c: [2, 2], d: 0.281 }], 0.25 + gap), plate('b', 6, 4, 0.25, [{ c: [2, 2], d: 0.281 }], 0)];
    await run(feats);
    at = await holeEdge(1, 'a', 2, 2, 0.5 + gap);
    st = await run([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 1 }, [at], { fit: true, stack: { nut: 'hex' } })]);
    assert.equal(st[2].status, 'ok', st[2].message);
    screw = (await bodiesAt(2)).find((b) => b.id === 's~0');
    near(screw.meta.part.grip, grip, 1e-3, `gap ${gap}: `);
  }
  // a plate thicker than any stock length: the longest screw, flagged
  feats = [plate('p', 6, 4, 8, [{ c: [2, 2], d: 0.281 }])];
  await run(feats);
  at = await holeEdge(0, 'p', 2, 2, 8);
  st = await run([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 1 }, [at], { fit: true, stack: { nut: 'hex' } })]);
  assert.equal(st[1].status, 'warn');
  assert.match(st[1].message, /longest stock 1\/4-20 \(6"\) is shorter/);
});

test('blind rivets: size from the drill size, grip code from the sheets; an oversize hole is flagged', async () => {
  const ga16 = 0.0598;
  let feats = [plate('a', 4, 4, ga16, [{ c: [1, 1], d: 0.1285 }], ga16), plate('b', 4, 4, ga16, [{ c: [1, 1], d: 0.1285 }], 0)];
  await run(feats);
  let at = await holeEdge(1, 'a', 1, 1, 2 * ga16);
  let st = await run([...feats, part('r', { family: 'blind_rivet', size: '3/16', length: '6-2' }, [at], { fit: true })]);
  assert.equal(st[2].status, 'ok', st[2].message);
  let rivet = (await bodiesAt(2)).find((b) => b.id === 'r~0');
  assert.equal(rivet.meta.part.size, '1/8', 'a #30 hole takes a 1/8 rivet');
  assert.equal(rivet.meta.part.length, '4-2', 'grip .063-.125 for two 16 ga sheets');
  feats = [plate('p', 4, 4, 0.25, [{ c: [1, 1], d: 0.4 }])];
  await run(feats);
  at = await holeEdge(0, 'p', 1, 1, 0.25);
  st = await run([...feats, part('r', { family: 'blind_rivet', size: '1/8', length: '4-2' }, [at], { fit: true })]);
  assert.equal(st[1].status, 'warn');
  assert.match(st[1].message, /\.400" hole is oversize for a 1\/4 rivet/);
});

test('hole wall, flat face + point, a point; flip, rotation and offset', async () => {
  const feats = [plate('p', 6, 4, 0.5, [{ c: [3, 2], d: 0.281 }])];
  await run(feats);
  const { faces } = handlers.topoSigs({ index: 0, bodyId: 'p' });
  const wall = faces.findIndex((f) => f.t === 'CYLINDRE');
  const top = faces.findIndex((f) => f.t === 'PLANE' && f.n && f.n[2] > 0.99);
  // a hole wall picked near the bottom: the part goes in from the bottom end
  let st = await run([...feats, part('n', { family: 'hex_nut', size: '1/4-20' }, [{ kind: 'face', ref: { kind: 'face', body: 'p', index: wall }, p: [3.14, 2, 0.05] }])]);
  assert.equal(st[1].status, 'ok', st[1].message);
  let nut = (await bodiesAt(1)).find((b) => b.id === 'n~0');
  near(nut.bbox.max[2], 0, 1e-4); // seated under the plate, pointing down
  // a flat face at a point: seated on the face
  st = await run([...feats, part('n', { family: 'hex_nut', size: '1/4-20' }, [{ kind: 'face', ref: { kind: 'face', body: 'p', index: top }, p: [5, 1, 0.5] }])]);
  nut = (await bodiesAt(1)).find((b) => b.id === 'n~0');
  near(nut.bbox.min[2], 0.5, 1e-4);
  near((nut.bbox.min[0] + nut.bbox.max[0]) / 2, 5, 1e-3); near((nut.bbox.min[1] + nut.bbox.max[1]) / 2, 1, 1e-3);
  // a point with a normal, flipped, offset 1/4 along the normal
  st = await run([...feats, part('m', { family: 'nema_motor', size: 'NEMA 17' }, [{ kind: 'point', p: [10, 0, 0], n: [0, 0, 1] }], { flip: true, offset: 0.25 })]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const motor = (await bodiesAt(1)).find((b) => b.id === 'm~0');
  // flipped: the body hangs below the point, the shaft (measured from the mounting face) points up
  const mg = partGeom(normalizeSpec({ family: 'nema_motor', size: 'NEMA 17' }));
  near(motor.bbox.max[2], -0.25 + mg.shaftL, 2e-3);
  near(motor.bbox.min[2], -0.25 - mg.bodyL, 2e-3);
  // rotation turns a hex nut about its axis: 30 degrees swaps across-flats and across-corners in X
  const flats = async (angle) => {
    await run([...feats, part('n', { family: 'hex_nut', size: '1/2-13' }, [{ kind: 'point', p: [0, 0, 0], n: [0, 0, 1] }], { angle })]);
    const b = (await bodiesAt(1)).find((x) => x.id === 'n~0').bbox;
    return [b.max[0] - b.min[0], b.max[1] - b.min[1]];
  };
  const [x0, y0] = await flats(0), [x30, y30] = await flats(30);
  near(x0, y30, 2e-3); near(y0, x30, 2e-3);
  assert.ok(Math.abs(x0 - y0) > 0.05, 'a hex is wider across corners than across flats');
});

test('data center parts on a floor: a rack cabinet stands on the face, centred where it is dropped, turned by Rotation; a floor panel lies on it', async () => {
  const feats = [plate('slab', 120, 120, 6)];
  await run(feats);
  const { faces } = handlers.topoSigs({ index: 0, bodyId: 'slab' });
  const top = faces.findIndex((f) => f.t === 'PLANE' && f.n && f.n[2] > 0.99);
  const on = (p) => [{ kind: 'face', ref: { kind: 'face', body: 'slab', index: top }, p }];
  let st = await run([...feats, part('r', { family: 'rack_cabinet', size: 'AR3350 42U' }, on([40, 50, 6]))]);
  assert.equal(st[1].status, 'ok', st[1].message);
  let r = (await bodiesAt(1)).find((b) => b.id === 'r~0');
  near(r.bbox.min[2], 6, 1e-4); near(r.bbox.max[2], 6 + 78.39, 1e-3);
  near(r.bbox.max[0] - r.bbox.min[0], 29.53, 1e-3); near(r.bbox.max[1] - r.bbox.min[1], 47.24, 1e-3);
  near((r.bbox.min[0] + r.bbox.max[0]) / 2, 40, 1e-3); near((r.bbox.min[1] + r.bbox.max[1]) / 2, 50, 1e-3);
  assert.equal(r.meta.part.desc, 'RACK CABINET APC NETSHELTER SX AR3350 42U 750 X 1200 MM');
  st = await run([...feats, part('r', { family: 'rack_cabinet', size: 'AR3350 42U' }, on([40, 50, 6]), { angle: 90 })]);
  r = (await bodiesAt(1)).find((b) => b.id === 'r~0');
  near(r.bbox.max[0] - r.bbox.min[0], 47.24, 1e-3, 'turned 90: the depth along X '); near(r.bbox.max[1] - r.bbox.min[1], 29.53, 1e-3);
  st = await run([...feats, part('f', { family: 'floor_panel', size: 'GrateAire 56%' }, on([12, 12, 6]))]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const f = (await bodiesAt(1)).find((b) => b.id === 'f~0');
  near(f.bbox.max[0] - f.bbox.min[0], 24, 1e-3); near(f.bbox.min[2], 6, 1e-4); near(f.bbox.max[2], 6 + 1.6875, 1e-4);
});

test('a hole wall by signature (as documents store it) and a face point: found again after a rebuild', async () => {
  const feats = [plate('p', 6, 4, 0.5, [{ c: [3, 2], d: 0.281 }])];
  await run(feats);
  const { faces } = handlers.topoSigs({ index: 0, bodyId: 'p' });
  const wall = faces.find((f) => f.t === 'CYLINDRE');
  near(Math.hypot(...wall.n), 1, 1e-6, 'unit normal on a curved face ');
  const top = faces.find((f) => f.t === 'PLANE' && f.n[2] > 0.99);
  const st = await run([...feats, part('n', { family: 'hex_nut', size: '1/4-20' }, [
    { kind: 'face', ref: { kind: 'face', body: 'p', sig: wall }, p: [3.14, 2, 0.45] },
    { kind: 'face', ref: { kind: 'face', body: 'p', sig: top }, p: [5, 1, 0.5] },
  ])]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const nuts = (await bodiesAt(1)).filter((b) => b.kind === 'part');
  assert.equal(nuts.length, 2);
  near(nuts.find((b) => b.id === 'n~0').bbox.min[2], 0.5, 1e-4, 'on the wall picked near the top: seated on top ');
  // an old document: a cylinder signature saved with the radius-long normal still resolves
  const old = { ...wall, n: wall.n.map((x) => x * 0.1405) };
  const st2 = await run([...feats, part('n', { family: 'hex_nut', size: '1/4-20' }, [{ kind: 'face', ref: { kind: 'face', body: 'p', sig: old }, p: [3.14, 2, 0.45] }])]);
  assert.equal(st2[1].status, 'ok', st2[1].message);
});

test('warnings: a screw bigger than its hole, a tek past its drill capacity, a point off its face', async () => {
  let feats = [plate('p', 6, 4, 0.5, [{ c: [1, 1], d: 0.281 }])];
  await run(feats);
  const at = await holeEdge(0, 'p', 1, 1, 0.5);
  let st = await run([...feats, part('s', { family: 'hex_cap_screw', size: '1/2-13', length: 1.5 }, [at])]);
  assert.equal(st[1].status, 'warn');
  assert.match(st[1].message, /a 1\/2-13 screw is bigger than the \.281" hole/);
  st = await run([...feats, part('r', { family: 'blind_rivet', size: '1/8', length: '4-2' }, [at])]);
  assert.match(st[1].message || '', /a 1\/8 rivet needs a #30 \(\.129"\) hole; this hole is \.281"/);
  feats = [plate('q', 4, 4, 0.25)];
  await run(feats);
  const { faces } = handlers.topoSigs({ index: 0, bodyId: 'q' });
  const top = faces.findIndex((f) => f.t === 'PLANE' && f.n[2] > 0.99);
  st = await run([...feats, part('t', { family: 'self_drilling_screw', size: '#10-16', length: 0.75 }, [{ kind: 'face', ref: { kind: 'face', body: 'q', index: top }, p: [2, 2, 0.25] }])]);
  assert.equal(st[1].status, 'warn');
  assert.match(st[1].message, /self-drilling screw drills up to .* the material here is \.250"/);
  st = await run([...feats, part('n', { family: 'hex_nut', size: '1/4-20' }, [{ kind: 'face', ref: { kind: 'face', body: 'q', index: top }, p: [9, 9, 0.25] }])]);
  assert.equal(st[1].status, 'warn');
  assert.match(st[1].message, /off its face: the part sits at the nearest point of the face/);
  const nut = (await bodiesAt(1)).find((b) => b.id === 'n~0');
  near((nut.bbox.min[0] + nut.bbox.max[0]) / 2, 4, 1e-3, 'at the face corner nearest the point ');
  near((nut.bbox.min[1] + nut.bbox.max[1]) / 2, 4, 1e-3);
});

test('identical parts are built once: copies share the base shape and have equal volumes', async () => {
  const holes = [[1, 1], [5, 1], [1, 3], [5, 3]].map((c) => ({ c, d: 0.281 }));
  const feats = [plate('p', 6, 4, 0.25, holes)];
  await run(feats);
  const at = [];
  for (const [x, y] of [[1, 1], [5, 1], [1, 3], [5, 3]]) at.push(await holeEdge(0, 'p', x, y, 0.25));
  const st = await run([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 1 }, at, { fit: true, stack: { headWasher: 'sae', nut: 'hex' } })]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const bodies = (await bodiesAt(1)).filter((b) => b.kind === 'part');
  assert.equal(bodies.length, 12);
  const screws = bodies.filter((b) => b.meta.part.role === 'part');
  assert.equal(new Set(screws.map((b) => b.meta.part.desc)).size, 1);
  for (const b of screws) near(b.volume, screws[0].volume, 1e-6);
  // the display of a copy is the base mesh moved (no new tessellation)
  const d = handlers.display({ index: 1, ids: screws.map((b) => b.id), quality: 0.5 });
  const counts = d.result.bodies.map((b) => b.mesh.positions.length);
  assert.equal(new Set(counts).size, 1);
});

test('a placement that is not round or flat is refused with a clear message', async () => {
  const feats = [plate('p', 6, 4, 0.5)];
  await run(feats);
  const { edges } = handlers.topoSigs({ index: 0, bodyId: 'p' });
  const line = edges.findIndex((e) => e.t === 'LINE');
  const st = await run([...feats, part('s', { family: 'hex_cap_screw', size: '1/4-20', length: 1 }, [{ kind: 'edge', ref: { kind: 'edge', body: 'p', index: line } }])]);
  assert.equal(st[1].status, 'error');
  assert.match(st[1].message, /round hole edge/);
});
