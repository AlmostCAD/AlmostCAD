// Strut fittings and channel nuts (0.98.0): the catalog rows at the sizes the Unistrut 17A and B-Line SS-18 catalogs
// print, every part's solid against its printed weight, hole spacing by the catalogs' rule, names and search, and a
// part put on a strut channel member landing on the slot's centre line with its X along the channel.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  sizesOf, normalizeSpec, partGeom, partName, partDesc, partInfo, partWeight, searchParts, materialsOf, STRUT, partMaker,
  sizeLabel, sizeWords, strutFacts,
} from '../src/parts/catalog.js';
import ST from '../src/parts/data/strut.json' with { type: 'json' };
import { handlers } from '../src/kernel/engine.js';
import { partShape, partExtent } from '../src/kernel/parts/build.js';
import { volumeOf } from '../src/kernel/occ.js';
import { frameLibrary } from '../src/frames/library.js';
import { sectionProfile, sectionLabel, weightPerFoot } from '../src/frames/sections.js';

const rowSpring = (pn) => ST.channel_nut.sizes.find((r) => r.size === pn)?.spring;
const near = (a, b, tol = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const FAMS = ['channel_nut', 'strut_washer', 'strut_plate', 'strut_angle', 'strut_angular', 'strut_z', 'strut_u'];

test('the strut families: sizes are the makers\' part numbers with their printed weight, page and finishes', () => {
  assert.deepEqual([...STRUT].sort(), [...FAMS].sort());
  let n = 0;
  for (const f of FAMS) {
    for (const size of sizesOf(f)) {
      n++;
      const r = ST[f].sizes.find((x) => x.size === size);
      assert.ok(r.brand === 'Unistrut' || r.brand === 'B-Line', size);
      assert.ok(r.weight_lb > 0 && r.pages.length > 0, `${size}: printed weight and page`);
      assert.equal(partMaker({ family: f, size }), r.brand);
      assert.equal(partWeight({ family: f, size }, 999), r.weight_lb, 'weighed as printed, not by the model');
      const mats = materialsOf(f, size).map((m) => m.id);
      assert.ok(mats.length && mats.every((m) => r.materials.includes(m)), `${size}: the finishes printed for it`);
      assert.equal(normalizeSpec({ family: f, size, material: 'steel_green' }).material, mats.includes('steel_green') ? 'steel_green' : mats[0]);
    }
  }
  assert.ok(n > 120, `${n} strut parts`);
  // B-Line nuts only come zinc plated: the picker offers only that
  assert.deepEqual(materialsOf('channel_nut', 'N228').map((m) => m.id), ['steel_zinc']);
});

test('flat plates and washers: the catalogs\' hole spacing (13/16 from the ends, 1-7/8 on centers), placed by a hole', () => {
  const g = partGeom({ family: 'strut_plate', size: 'P1065' });
  assert.equal(g.kind, 'flatplate');
  assert.deepEqual(g.holes.map((h) => [h.x, h.y, h.d]), [[0, 0, 0.5625], [1.875, 0, 0.5625]]);
  const xs = g.outline.map((p) => p[0]);
  near(Math.min(...xs), -0.8125); near(Math.max(...xs), 3.5 - 0.8125);
  // a 3-1/4 plate keeps its two holes 13/16 from the ends: 1-5/8 apart
  near(partGeom({ family: 'strut_plate', size: 'P1924' }).holes[1].x, 1.625);
  // the L corner plate: the corner hole at the origin, one more along each arm
  const L = partGeom({ family: 'strut_plate', size: 'P1036' });
  assert.deepEqual(L.holes.map((h) => [h.x, h.y]), [[0, 0], [1.875, 0], [0, 1.875]]);
  // the tee: three along the bar, the fourth down the stem, the bar's middle hole at the origin
  const T = partGeom({ family: 'strut_plate', size: 'P1031' });
  assert.deepEqual(T.holes.map((h) => [h.x, h.y]), [[-1.875, 0], [0, 0], [1.875, 0], [0, -1.875]]);
  for (const f of ['strut_plate', 'strut_washer']) {
    for (const size of sizesOf(f)) assert.equal(partGeom({ family: f, size }).holes.length, ST[f].sizes.find((r) => r.size === size).holes, size);
  }
  const w = partGeom({ family: 'strut_washer', size: 'P1063' });
  assert.deepEqual(w.holes, [{ x: 0, y: 0, d: 0.4375 }]);
  near(w.t, 0.25);
  near(partGeom({ family: 'strut_washer', size: 'B201' }).t, 7 / 32, 1e-9, 'B-Line prints 7/32 ');
});

test('bent fittings: outside leg lengths, the turns the catalogs print, holes where the drawings put them', () => {
  const a = partGeom({ family: 'strut_angle', size: 'P1026' });
  assert.equal(a.kind, 'bent');
  assert.deepEqual(a.legs.map((l) => l.len), [2, 1.875]);
  assert.deepEqual(a.turns, [90]);
  assert.deepEqual(a.legs.map((l) => l.holes.map((h) => h.at)), [[0.8125], [1.875 - 0.8125]]);
  assert.deepEqual(a.from, [-0.8125, 0], 'the first hole at the origin');
  // a 45 degree bend (P1546) and 45 degrees between the legs (P1186)
  assert.deepEqual(partGeom({ family: 'strut_angular', size: 'P1546' }).turns, [45]);
  assert.deepEqual(partGeom({ family: 'strut_angular', size: 'P1186' }).turns, [135]);
  // P1546's holes are printed 1-1/16 from each free end
  assert.deepEqual(partGeom({ family: 'strut_angular', size: 'P1546' }).legs.map((l) => l.holes.map((h) => h.at)), [[1.0625], [3 - 1.0625]]);
  // a Z: up, then back the other way
  assert.deepEqual(partGeom({ family: 'strut_z', size: 'P3045' }).turns, [90, -90]);
  assert.deepEqual(partGeom({ family: 'strut_u', size: 'P1363C' }).legs.map((l) => l.len), [1.875, 6, 1.875]);
});

test('names, descriptions and card facts', () => {
  assert.equal(partName({ family: 'strut_angle', size: 'P1026' }), 'P1026 2-Hole 90° Angle, 2 x 1-7/8');
  assert.equal(partName({ family: 'strut_plate', size: 'B129' }), 'B129 2-Hole Splice Plate, 3-1/2 long');
  assert.equal(partName({ family: 'strut_washer', size: 'P1064' }), 'P1064 Square Washer, 1/2 bolt');
  assert.equal(partName({ family: 'channel_nut', size: 'P1008' }), 'P1008 Channel Nut, 3/8-16 with spring');
  assert.equal(partName({ family: 'channel_nut', size: 'N225WO' }), 'N225WO Channel Nut, 1/2-13 no spring');
  assert.equal(partName({ family: 'strut_angular', size: 'P1546' }), 'P1546 2-Hole Angle, 45° bend');
  assert.equal(partDesc({ family: 'channel_nut', size: 'P1010', material: 'steel_hdg' }), 'CHANNEL NUT UNISTRUT P1010 1/2-13 WITH SPRING HOT-DIP GALVANIZED');
  assert.equal(partDesc({ family: 'strut_angle', size: 'B101' }), '2-HOLE 90 DEG ANGLE B-LINE B101 ZINC');
  const info = Object.fromEntries(partInfo({ family: 'channel_nut', size: 'P1008' }).map((x) => [x.k, x.v]));
  assert.equal(info.Maker, 'Unistrut');
  assert.equal(info.Equivalent, 'B-Line N228');
  assert.match(info.Holds, /^800 lb slip, 1000 lb pull-out in 12 ga channel/);
  assert.match(info.Note, /distributors/);
  const ang = Object.fromEntries(partInfo({ family: 'strut_angular', size: 'P1186' }).map((x) => [x.k, x.v]));
  assert.equal(ang.Angle, 'the legs 45° apart (a 135° bend)');
  assert.equal(partName({ family: 'strut_angular', size: 'P1186' }), 'P1186 2-Hole Angle, 45° apart');
  assert.equal(partDesc({ family: 'strut_angular', size: 'P1186' }), '2-HOLE ANGLE 45 DEG APART UNISTRUT P1186 ZINC');
  assert.equal(ang.Catalog, 'Unistrut 17A p. 85');
});

test('size list lines, library tile words and the picker\'s facts line', () => {
  // Insert Part's size list: the part number and a few words that tell it from its neighbours
  assert.equal(sizeLabel('strut_plate', 'P1065'), 'P1065 2-hole 3-1/2');
  assert.equal(sizeLabel('strut_plate', 'P1036'), 'P1036 3-hole corner');
  assert.equal(sizeLabel('strut_plate', 'P1031'), 'P1031 4-hole tee');
  assert.equal(sizeLabel('strut_angle', 'P1325'), 'P1325 4-1/8 x 3-1/2');
  assert.equal(sizeLabel('strut_angular', 'P1546'), 'P1546 45° bend');
  assert.equal(sizeLabel('strut_angular', 'P1186'), 'P1186 45° apart');
  assert.equal(sizeLabel('strut_z', 'P3045'), 'P3045 1-3/8 offset');
  assert.equal(sizeLabel('strut_u', 'P1363A'), 'P1363A 4 x 1-7/8');
  assert.equal(sizeLabel('strut_washer', 'P1063'), 'P1063 3/8 bolt');
  assert.equal(sizeLabel('channel_nut', 'P4008'), 'P4008 3/8-16');
  assert.equal(sizeLabel('hex_nut', '3/8-16'), '3/8-16', 'other parts: the size alone');
  // a library tile has two lines for the words: an angled fitting's holes, a nut's spring
  assert.equal(sizeWords('strut_angular', 'P2265', true), '4-hole 45° bend');
  assert.equal(sizeWords('channel_nut', 'P4008', true), '3/8-16 short');
  assert.equal(sizeWords('channel_nut', 'P1008', true), '3/8-16 spring');
  assert.equal(sizeWords('hex_nut', '3/8-16', true), '');
  // every line short enough for the list (about 22 characters beside the picture)
  for (const f of STRUT) for (const s of sizesOf(f)) assert.ok(sizeLabel(f, s).length <= 22, `${sizeLabel(f, s)} is too long for the size list`);
  assert.equal(strutFacts({ family: 'strut_angle', size: 'P1325' }), 'Unistrut · four 9/16 holes · 1/4 thick');
  assert.equal(strutFacts({ family: 'strut_washer', size: 'P1063' }), 'Unistrut · one 7/16 hole · 1/4 thick');
  assert.equal(strutFacts({ family: 'channel_nut', size: 'N528' }), 'B-Line · 3/8-16, 3/8 thick, short spring');
  assert.equal(strutFacts({ family: 'strut_plate', size: 'B129' }), 'B-Line · two 9/16 holes · 7/32 thick');
  assert.equal(strutFacts({ family: 'hex_nut', size: '3/8-16' }), null);
});

test('search: part numbers, threads, springs, bolts, holes, angles and makers; what is not here yet is refused', () => {
  const top = (q) => searchParts(q, { limit: 3 }).matches.map((m) => m.spec.size);
  assert.deepEqual(top('P1026'), ['P1026']);
  assert.deepEqual(top('b101'), ['B101']);
  assert.deepEqual(top('N228'), ['N228']);
  assert.equal(top('3/8 channel nut')[0], 'P1008');
  assert.deepEqual(top('1/2 channel nut no spring'), ['P3010', 'N225WO']);
  assert.equal(top('b-line 3/8 strut nut')[0], 'N228');
  assert.deepEqual(top('square washer 1/2'), ['P1064', 'B202']);
  assert.equal(top('3 hole corner plate')[0], 'P1036');
  assert.equal(top('45 degree closed angle fitting')[0], 'P1186');
  assert.equal(top('4 hole 90 degree angle fitting')[0], 'P1325');
  const hdg = searchParts('hot dip galvanized square washer 3/8').matches[0];
  assert.equal(hdg.spec.material, 'steel_hdg');
  assert.match(searchParts('channel nut').matches[0].notes[0], /no size given: the default P1008/);
  // beam clamps are in Hangers and Supports since 0.99.0; the strut parts not in yet are refused by name, with why
  assert.equal(searchParts('beam clamp').matches[0].spec.family, 'beam_clamp');
  for (const pn of ['P1750', 'P1028', 'B132', 'P1357', 'P1359', 'P1315']) assert.match(searchParts(pn).refused, new RegExp(`^the parts library has no ${pn} yet: .+`));
  assert.match(searchParts('post base').refused, /post bases/);
  // the materials refusal still holds for screws
  assert.match(searchParts('hdg hex bolt').refused, /grade or material/);
  // shop shorthand: "4-hole angle", a bare 90 or 45 beside a maker, "apart"; a finish the part is not made in leaves it out
  assert.deepEqual(top('4-hole angle'), ['P1325', 'B104']);
  assert.equal(top('unistrut 90')[0], 'P2626');
  assert.deepEqual(top('unistrut 45'), ['P1546', 'P1186', 'P2265']);
  assert.deepEqual(top('45 degree apart'), ['P1186']);
  assert.ok(searchParts('3/8 spring nut', { limit: 8 }).matches.every((m) => rowSpring(m.spec.size) !== 'none'), 'a spring nut has a spring');
  assert.equal(searchParts('b-line angled').refused, 'the parts library has no B-Line angled fittings yet (only Unistrut\'s)');
  assert.ok(searchParts('hot-dip channel nut 3/8').matches.every((m) => m.spec.material === 'steel_hdg' && m.spec.size.startsWith('P')), 'B-Line nuts are zinc plated only');
  assert.equal(searchParts('green epoxy splice plate').matches[0].spec.material, 'steel_green');
  assert.equal(searchParts('b-line 45').refused, 'the parts library has no B-Line angled fittings yet (only Unistrut\'s)');
  assert.match(searchParts('b-line z fitting').refused, /no B-Line Z fittings yet/);
});

// ====================================================================== kernel
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

test('every strut part builds; its solid weighs close to the printed weight (B-Line prints 7/32 plate but weighs 1/4)', () => {
  const off = [];
  for (const f of FAMS) {
    for (const size of sizesOf(f)) {
      const spec = normalizeSpec({ family: f, size });
      const shape = partShape(partGeom(spec));
      const lb = volumeOf(shape) * 0.2836;
      shape.delete?.();
      const r = ST[f].sizes.find((x) => x.size === size);
      // nuts: the makers print weights with their springs and not their footprint; B-Line prints 7/32 plate and weighs
      // 1/4; an angled fitting's sharp mitred fold leaves out the metal a real bend keeps (up to ~10% at 37-1/2 degrees)
      const tol = f === 'channel_nut' ? 0.25 : r.brand === 'B-Line' ? 0.16 : f === 'strut_angular' ? 0.11 : 0.09;
      if (Math.abs(lb / r.weight_lb - 1) > tol) off.push(`${size} ${lb.toFixed(3)} lb vs ${r.weight_lb}`);
    }
  }
  assert.deepEqual(off, []);
  // a channel nut hangs under the seat: its top 9/32 below the slot face
  const g = partGeom({ family: 'channel_nut', size: 'P1008' });
  assert.deepEqual(partExtent(g), { below: 0.28125 + 0.375, above: 0 });
});

const LIB = frameLibrary();
function section(name) {
  const rec = LIB.get(name);
  const p = sectionProfile(rec);
  const out = { outer: p.outer, holes: p.holes, label: sectionLabel(rec), name: rec.name, family: rec.family, wpf: weightPerFoot(rec), depth: rec.depth, width: rec.width };
  if (rec.pattern) out.pattern = { ...rec.pattern, at: [0, -rec.h / 2], dir: [0, 1], t: rec.t }; // a punched back (as Insert Frame sends it)
  return out;
}
async function run(features) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (let i = 0; i < features.length; i++) out.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return out;
}
async function bbox(index, id) { return (await handlers.massProps({ index, bodyId: id })).bbox; }

test('on a strut channel member: a fitting and a channel nut land on the slot\'s centre line, X along the channel', async () => {
  // a P1000 run along X, slot up (its slot face at z = 13/16)
  const fr = { id: 'fr', type: 'frame', segments: [{ a: [0, 0, 0], b: [48, 0, 0], up: [0, 0, 1] }], section: section('P1000'), place: { anchor: [0, 0] } };
  await run([fr]);
  const { faces } = handlers.topoSigs({ index: 0, bodyId: 'fr_m1' });
  const lip = faces.findIndex((f) => f.t === 'PLANE' && f.n && f.n[2] > 0.99 && f.c && f.c[1] > 0.3);
  assert.ok(lip >= 0, 'a lip face on the slot side');
  const on = (p) => [{ kind: 'face', ref: { kind: 'face', body: 'fr_m1', index: lip }, p }];
  const part = (id, spec, at) => ({ id, type: 'part', spec, fit: false, stack: null, at, flip: false, angle: 0, offset: 0 });
  const st = await run([fr, part('a', { family: 'strut_angle', size: 'P1026' }, on([10, 0.6, 0.8125])), part('n', { family: 'channel_nut', size: 'P1008' }, on([10, 0.6, 0.8125]))]);
  assert.ok(st.every((s) => s.status === 'ok'), st.map((s) => s.message).join(' '));
  // the angle: picked on a lip 0.6 off centre, it sits across the slot's middle; its first leg runs along the channel
  const a = await bbox(1, 'a~0');
  near((a.min[1] + a.max[1]) / 2, 0, 1e-6, 'centred on the slot ');
  near(a.max[1] - a.min[1], 1.625, 1e-6);
  near(a.min[0], 10 - 0.8125, 1e-6, 'its hole at the pick, along the channel ');
  near(a.max[0], 10 - 0.8125 + 2, 1e-6);
  near(a.min[2], 0.8125, 1e-6, 'on the slot face ');
  near(a.max[2], 0.8125 + 1.875, 1e-6);
  // the nut: under the lips, across the channel, inside its 1.415 clear width
  const n = await bbox(2, 'n~0');
  near((n.min[1] + n.max[1]) / 2, 0, 1e-6);
  near(n.max[1] - n.min[1], 1.359375, 1e-6, 'across the channel ');
  near(n.max[0] - n.min[0], 0.75, 1e-6, 'along the channel ');
  near(n.max[2], 0.8125 - 0.28125, 1e-6, 'its top 9/32 under the slot face ');
  near(n.min[2], 0.8125 - 0.28125 - 0.375, 1e-6);
  assert.ok(1.359375 < 1.625 - 2 * 0.105, 'the nut fits between the walls');
});

test('on a strut channel member, what a drop really hits: through the slot, a lip\'s curl, the back; a punched hole is a hole', async () => {
  const fr = { id: 'fr', type: 'frame', segments: [{ a: [0, 0, 0], b: [48, 0, 0], up: [0, 0, 1] }], section: section('P1000'), place: { anchor: [0, 0] } };
  await run([fr]);
  const { faces } = handlers.topoSigs({ index: 0, bodyId: 'fr_m1' });
  const floor = faces.findIndex((f) => f.t === 'PLANE' && f.n[2] > 0.99 && f.c[2] < 0);
  const curl = faces.findIndex((f) => f.t === 'CYLINDRE' && Math.abs(f.ax[0]) > 0.99 && f.r > 0.1 && f.n[1] < -0.5 && f.n[2] > 0.5 && f.c[1] > 0);
  const back = faces.findIndex((f) => f.t === 'PLANE' && f.n[2] < -0.99 && f.c[2] < -0.8);
  assert.ok(floor >= 0 && curl >= 0 && back >= 0, `the inside floor, a lip's curl and the back (${floor} ${curl} ${back})`);
  const on = (i, p) => [{ kind: 'face', ref: { kind: 'face', body: 'fr_m1', index: i }, p }];
  const part = (id, spec, at) => ({ id, type: 'part', spec, fit: false, stack: null, at, flip: false, angle: 0, offset: 0 });
  const c = faces[curl].c;
  const st = await run([fr,
    part('n', { family: 'channel_nut', size: 'P1008' }, on(floor, [20, -0.3, faces[floor].c[2]])), // dropped into the slot: it lands on the floor
    part('a', { family: 'strut_angle', size: 'P1026' }, on(curl, [30, c[1], c[2]])), // on the lip's curl beside the slot
    part('w', { family: 'strut_washer', size: 'P1063' }, on(back, [40, 0.3, -0.8125])),
    part('m', { family: 'channel_nut', size: 'P1010' }, on(back, [44, 0.3, -0.8125]))]); // a nut on the back goes in the slot
  assert.ok(st.every((s) => s.status === 'ok'), st.map((s) => s.message).join(' '));
  const n = await bbox(1, 'n~0');
  near((n.min[1] + n.max[1]) / 2, 0, 1e-6, 'the nut dropped through the slot: centred ');
  near(n.max[2], 0.8125 - 0.28125, 1e-6, 'and under the lips, as from the slot face ');
  near((n.min[0] + n.max[0]) / 2, 20, 1e-6, 'where it was dropped along the channel ');
  const a = await bbox(2, 'a~0');
  near((a.min[1] + a.max[1]) / 2, 0, 1e-6, 'the angle dropped on a lip\'s curl: across the slot\'s middle ');
  near(a.min[2], 0.8125, 1e-6, 'on the slot face ');
  near(a.min[0], 30 - 0.8125, 1e-6, 'its hole where it was dropped ');
  const w = await bbox(3, 'w~0');
  near((w.min[1] + w.max[1]) / 2, 0, 1e-6, 'the washer on the back: centred ');
  near(w.max[2], -0.8125, 1e-6, 'under the back ');
  near(w.min[2], -0.8125 - 0.25, 1e-6);
  const m = await bbox(4, 'm~0');
  near(m.max[2], 0.8125 - 0.28125, 1e-6, 'a channel nut dropped on the back hangs under the slot\'s lips all the same ');
  near((m.min[1] + m.max[1]) / 2, 0, 1e-6);
  near((m.min[0] + m.max[0]) / 2, 44, 1e-6);
  // a punched back's round hole is a hole: a screw dropped on its wall goes into it, along the hole
  const hs = { ...fr, section: section('P1000HS') };
  await run([hs]);
  const hf = handlers.topoSigs({ index: 0, bodyId: 'fr_m1' }).faces;
  const hole = hf.findIndex((f) => f.t === 'CYLINDRE' && Math.abs(f.ax[2]) > 0.99 && f.r < 0.3);
  assert.ok(hole >= 0, 'a punched hole in the back');
  const hc = hf[hole].c;
  const s2 = await run([hs, part('s', { family: 'hex_cap_screw', size: '1/2-13', length: 1 }, on(hole, [hc[0], hc[1], hc[2]]))]);
  assert.equal(s2[1].status, 'ok', s2[1].message);
  const sb = await bbox(1, 's~0');
  const cx = (sb.min[0] + sb.max[0]) / 2, cy = (sb.min[1] + sb.max[1]) / 2;
  assert.ok(Math.abs(cy) < 0.01 && sb.max[2] - sb.min[2] > 1, `the screw stands in the hole, along it (${JSON.stringify(sb)})`);
  assert.ok(Math.abs(cx - hc[0]) < 0.3, `at the hole (${cx} vs ${hc[0]})`);
});
