// Hangers and supports (0.99.0): beam clamps, rod couplings and continuous concrete inserts at the part numbers the
// Unistrut 17A and B-Line SS-18 catalogs print, each solid against its printed weight, names, card facts and search
// (part numbers, rod sizes, flanges, finishes; what is not here yet refused by name, with why), the bill of materials'
// section, and the parts placed: a beam clamp on the flanges of W, S, C, MC, WT and L members (its fit warnings), the
// second round's clamps drawn from their pictures (a channel C, a wedge clamp on top of its flange with the rod past the
// edge, strut-to-beam clamps across a flange), a rod hung from a clamp, a coupling on the rod's end, a rod on the
// coupling, an insert on the underside of a slab.
import { useHangerTables } from './helpers/hanger-tables.mjs';
useHangerTables(); // the hanger tables are the shop's own: these tests use made-up ones
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  sizesOf, lengthsOf, normalizeSpec, partGeom, partName, partDesc, partInfo, partWeight, searchParts, materialsOf, HANGERS, STRUT,
  partMaker, partFamily, partSection, sizeLabel, sizeWords, strutFacts, insertPn, PART_MATERIALS,
} from '../src/parts/catalog.js';
import HG from '../src/parts/data/hangers.json' with { type: 'json' };
import ST from '../src/parts/data/strut.json' with { type: 'json' };
import { handlers } from '../src/kernel/engine.js';
import { partShape } from '../src/kernel/parts/build.js';
import { volumeOf, ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { frameLibrary, sectionPayload } from '../src/frames/library.js';
import { sectionProfile, sectionLabel, weightPerFoot } from '../src/frames/sections.js';
import { billOfMaterials, BOM_SECTIONS } from '../src/parts/bom.js';

const near = (a, b, tol = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const FAMS = ['beam_clamp', 'rod_coupling', 'concrete_insert', 'retainer_strap', 'swivel_nut'];
const rowOf = (f, size) => HG[f].sizes.find((r) => r.size === size);
const info = (spec) => Object.fromEntries(partInfo(spec).map((x) => [x.k, x.v]));

test('the hanger families: the makers\' part numbers with their printed weight, page and finishes', () => {
  assert.deepEqual([...HANGERS].sort(), [...FAMS].sort());
  const count = {};
  for (const f of FAMS) {
    assert.equal(partFamily(f).group, 'Hangers and Supports');
    assert.equal(partSection(f), 'hangers');
    for (const size of sizesOf(f)) {
      const r = rowOf(f, size);
      assert.ok(r.brand === 'Unistrut' || r.brand === 'B-Line', size);
      assert.ok(r.pages.length > 0, `${size}: its catalog page`);
      assert.ok(r.sizes_from?.printed?.length, `${size}: what its catalog prints`);
      assert.equal(partMaker({ family: f, size }), r.brand);
      const mats = materialsOf(f, size).map((m) => m.id);
      assert.ok(mats.length && mats.every((m) => r.materials.includes(m)), `${size}: the finishes printed for it`);
      // a continuous insert: each printed length its own part number and weight
      const ls = f === 'concrete_insert' ? r.lengths : [r];
      for (const l of ls) {
        const spec = f === 'concrete_insert' ? { family: f, size, length: l.L } : { family: f, size };
        assert.ok(l.weight_lb > 0, `${l.pn || size}: a printed weight`);
        assert.equal(partWeight(spec, 999), l.weight_lb, 'weighed as printed, not by the model');
        if (f === 'concrete_insert') assert.equal(insertPn(spec), l.pn);
        count[`${f} ${r.brand}`] = (count[`${f} ${r.brand}`] || 0) + 1;
      }
    }
  }
  assert.deepEqual(count, {
    'beam_clamp Unistrut': 48, 'beam_clamp B-Line': 45, 'rod_coupling Unistrut': 9, 'rod_coupling B-Line': 13,
    'concrete_insert B-Line': 57, 'concrete_insert Unistrut': 18, 'retainer_strap Unistrut': 8, 'retainer_strap B-Line': 26,
    'swivel_nut Unistrut': 3,
  });
  assert.deepEqual(lengthsOf('concrete_insert', 'B22-I').slice(0, 4), [12, 16, 20, 24]);
  // a length no catalog prints: no part number, weighed straight between the printed lengths either side
  assert.equal(insertPn({ family: 'concrete_insert', size: 'B22-I', length: 30 }), null);
  near(partWeight({ family: 'concrete_insert', size: 'B22-I', length: 30 }, 1), 4.2 + (5.53 - 4.2) * 6 / 8, 1e-9);
  // the materials: malleable iron by its density (cited), the 67SS in stainless
  near(PART_MATERIALS.malleable.density, 7150 / 27679.9, 1e-4);
  assert.deepEqual(materialsOf('beam_clamp', '67SS-3/8').map((m) => m.id), ['stainless']);
  // the steel clamps in steel (each its own finishes), never a malleable fallback
  assert.deepEqual(materialsOf('beam_clamp', 'B303').map((m) => m.id), ['steel_zinc', 'steel_hdg']);
  assert.equal(normalizeSpec({ family: 'beam_clamp', size: 'P2785' }).material, 'steel_zinc');
  assert.deepEqual(materialsOf('beam_clamp', 'B3033-5/8').map((m) => m.id), ['malleable']);
  assert.deepEqual(materialsOf('rod_coupling', 'B655-1/2').map((m) => m.id), ['steel_zinc', 'ss18_8']);
  assert.deepEqual(materialsOf('rod_coupling', 'HRCN050').map((m) => m.id), ['steel_zinc', 'steel_defender']);
});

test('the shapes: clamps\' jaws, rod hole and set screw; a coupling\'s hex and bores; an insert\'s channel and anchors', () => {
  const pfl = partGeom({ family: 'beam_clamp', size: 'PFL050' });
  assert.equal(pfl.kind, 'clamp'); assert.equal(pfl.style, 'flange');
  near(pfl.max, 29 / 32); near(pfl.reach, 1.09375);
  near(pfl.rod.d, 0.5625, 1e-9, 'a 9/16 clear rod hole ');
  assert.ok(pfl.rod.y < 0, 'its rod hole beyond the flange\'s edge');
  near(pfl.screw.L, 1.875); near(pfl.screw.F, 0.375, 1e-9, 'a square head the screw size across ');
  near(rowOf('beam_clamp', 'PFL050').body_w, 0.8125, 1e-9, 'its body 13/16 wide, read off the top view ');
  // the second round (outlines read off the drawings): a channel C, a wedge on top of its flange, strut-to-beam clamps
  const ch = partGeom({ family: 'beam_clamp', size: 'B303' });
  assert.equal(ch.style, 'outline'); assert.equal(ch.seat, 'under');
  assert.deepEqual(ch.extra.map((e) => [e.t, e.op]), [['box', 'cut']], 'pressed into a channel: its inside cut out');
  near(ch.W, 1.0625); near(ch.max, 0.875); assert.equal(ch.screw.dir, 1); assert.equal(ch.screw.nut, false);
  const wj = partGeom({ family: 'beam_clamp', size: 'B3033-5/8' });
  assert.equal(wj.seat, 'over'); assert.equal(wj.screw.dir, -1, 'its set screw comes up from below');
  assert.ok(wj.rod.y < 0, 'its rod hangs past the flange\'s edge');
  const sb = partGeom({ family: 'beam_clamp', size: 'P2785' });
  assert.equal(sb.seat, 'over'); assert.equal(sb.screw, null);
  assert.deepEqual(sb.extra.map((e) => e.t).sort(), ['cyl', 'cyl', 'hex', 'hex', 'tube'], 'its U-bolt and nuts');
  const jh = partGeom({ family: 'beam_clamp', size: 'B760-22-J4' });
  assert.equal(jh.screw, null); assert.ok(jh.extra.some((e) => e.t === 'tube'), 'its J-hook and U-bolt');
  const ss = partGeom({ family: 'beam_clamp', size: '67SS-1/2' });
  assert.equal(ss.style, 'bent');
  near(ss.t, 0.375); near(ss.TO, 0.875); near(ss.W, 1.5); near(ss.reach, 2.1875);
  near(ss.leg - ss.rod.y, 1.625, 1e-9, 'its rod hole 1-5/8 from the front ');
  near(ss.leg - ss.screw.y, 0.625, 1e-9, 'its set screw 5/8 from the front ');
  near(ss.screw.L, 2);
  const k = partGeom({ family: 'rod_coupling', size: 'HRCN050' });
  assert.equal(k.kind, 'coupling'); near(k.L, 1.75); near(k.af, 0.625);
  assert.equal(k.bores.length, 1);
  const red = partGeom({ family: 'rod_coupling', size: 'B656-1/2 x 3/8' });
  assert.equal(red.bores.length, 2);
  assert.ok(red.bores[0].d > red.bores[1].d, 'a reducing coupling: 1/2-13 one end, 3/8-16 the other');
  const ins = partGeom({ family: 'concrete_insert', size: 'B22-I', length: 24 });
  assert.equal(ins.kind, 'insert'); near(ins.L, 24); near(ins.h, 1.625); near(ins.anchor.pitch, 4); near(ins.anchor.rise, 1.5);
  assert.ok(ins.cap, 'B-Line inserts come with their end caps');
  const pu = partGeom({ family: 'concrete_insert', size: 'P3300 series', length: 16 });
  near(pu.h, 0.875); near(pu.anchor.pitch, 8); assert.equal(pu.cap, null);
});

test('names, descriptions and card facts: maker, rod, flanges, design load and its basis, listed, equivalent, page', () => {
  assert.equal(partName({ family: 'beam_clamp', size: 'PFL050' }), 'PFL050 Flange Clamp, 9/16 clear rod hole');
  assert.equal(partName({ family: 'beam_clamp', size: 'B303' }), 'B303 Beam Clamp, 1/4-20 rod hole');
  assert.equal(partName({ family: 'beam_clamp', size: 'P2785' }), 'P2785 Strut Beam Clamp, U-Bolt');
  assert.equal(partName({ family: 'beam_clamp', size: '67SS-3/8' }), '67SS-3/8 C-Type Beam Clamp, 3/8-16 rod hole');
  assert.equal(partName({ family: 'rod_coupling', size: 'HRCN050' }), 'HRCN050 Coupler Nut, 1/2-13');
  assert.equal(partName({ family: 'rod_coupling', size: 'B656-1/2 x 3/8' }), 'B656-1/2 x 3/8 Reducing Rod Coupling, 1/2-13 to 3/8-16');
  assert.equal(partName({ family: 'concrete_insert', size: 'B22-I', length: 120 }), 'B22-I-120 Continuous Concrete Insert, 120 long');
  assert.equal(partName({ family: 'concrete_insert', size: 'P3300 series', length: 24 }), 'P3356 Continuous Concrete Insert, 24 long');
  assert.equal(partName({ family: 'concrete_insert', size: 'B22-I', length: 30 }), 'B22-I Continuous Concrete Insert, 30 long');
  assert.equal(partDesc({ family: 'beam_clamp', size: 'PFL050' }), 'FLANGE CLAMP UNISTRUT PFL050 MALLEABLE IRON');
  assert.equal(partDesc({ family: 'rod_coupling', size: 'B655-1/2', material: 'ss18_8' }), 'ROD COUPLING B-LINE B655-1/2 18-8 STAINLESS');
  assert.equal(partDesc({ family: 'concrete_insert', size: 'B22-I', length: 120 }), 'CONTINUOUS CONCRETE INSERT B-LINE B22-I-120 X 120 PRE-GALVANIZED');
  const c = info({ family: 'beam_clamp', size: 'PFL050' });
  assert.equal(c.Maker, 'Unistrut');
  assert.equal(c.Rod, '1/2, through a 9/16 clear hole');
  assert.equal(c['Fits flanges'], 'up to 29/32 thick');
  assert.equal(c['Set screw'], '3/8-16 x 1-7/8 square head, with lock nut');
  assert.equal(c['Design load'], '700 lb (most allowed, safety factor 4)');
  assert.equal(c.Catalog, 'Unistrut 17A p. 101');
  assert.equal(c.Shape, 'Drawn from the catalog picture');
  // what the catalog does not print: short, at the end of the Note (as a strut part's Note says it)
  assert.equal(c['Not printed'], undefined);
  assert.equal(c.Note, 'Malleable iron; a cup point set screw and lock nut come with it. Jaws, body width and set screw place read off the maker\'s drawing; set screw head from a distributor\'s listing; the model weighs within 16% of the printed weight.');
  // every hanger part's Note stays short: its own note in one sentence, at most three sizes from each source
  for (const f of FAMS) for (const size of sizesOf(f)) assert.ok(info({ family: f, size }).Note.length <= 300, `${size}: ${info({ family: f, size }).Note}`);
  const ch = info({ family: 'beam_clamp', size: 'B303' });
  assert.equal(ch['Fits flanges'], '1/16 to 7/8 thick');
  assert.equal(ch['Set screw'], '3/8-16 x 2 hex head');
  assert.match(ch.Note, /^Steel pressed into a channel C; the flange goes through the notch in its sides\. Channel width, walls under the notch, set screw and rod place and more read off the maker's drawing; the model weighs within 19% of the printed weight\.$/);
  assert.equal(info({ family: 'retainer_strap', size: 'P1656A' })['Goes with'], 'P1648S to P1651S, P2398S, P2401S and P2403S');
  assert.equal(info({ family: 'beam_clamp', size: 'B3033-5/8' })['Set screw'], '1/2-13 x 2-3/8 square head, with lock nut');
  const sb = info({ family: 'beam_clamp', size: 'P2785' });
  assert.equal(sb.Rod, undefined, 'a strut-to-beam clamp holds strut, not a rod');
  assert.match(sb['Holds strut'], /^P1000, .* \(1-5\/8 deep\), under the flange, across the beam$/);
  assert.equal(sb.Bolts, '3/8 U-bolt and two hex nuts');
  assert.equal(info({ family: 'beam_clamp', size: 'B760-22-J4' })['Fits flanges'], 'up to 1 thick, 4 to 5-7/8 wide');
  const s = info({ family: 'beam_clamp', size: '67SS-1/2' });
  assert.equal(s.Maker, 'B-Line');
  assert.equal(s.Listed, 'UL listed');
  assert.equal(s['Design load'], '4050 lb (most recommended, safety factor 5, set screw up or down)');
  const k = info({ family: 'rod_coupling', size: 'HRCN050' });
  assert.equal(k.Equivalent, 'B-Line B655-1/2');
  assert.equal(info({ family: 'rod_coupling', size: 'B655-1/2' }).Equivalent, 'Unistrut HRCN050');
  assert.equal(info({ family: 'rod_coupling', size: 'B655-1/2' })['Design load'], '1350 lb (recommended load)');
  assert.equal(k.Size, '1-3/4" long, 5/8" across flats');
  assert.equal(k.Note, 'Neither catalog prints its hex. Hex across flats worked out from the printed weight; the model weighs within 1% of the printed weight.');
  const ins = info({ family: 'concrete_insert', size: 'B22-I', length: 120 });
  assert.equal(ins.Channel, 'B22, 1-5/8 x 1-5/8, 12 ga');
  assert.equal(ins.Length, '120 (B22-I-120)');
  assert.equal(ins['Design load'], '2000 lb per foot (design load, safety factor 3 in 3000 psi concrete); 1000 lb (most within 2 in of an end)');
  assert.equal(ins.Rod, 'on a B22 channel nut in its slot');
  assert.equal(info({ family: 'concrete_insert', size: 'B22-I', length: 30 }).Length, '30 (not a printed length)');
  assert.equal(info({ family: 'concrete_insert', size: 'P3300 series', length: 24 })['Point loads'], 'at least 12 apart');
  // every hanger part says it was drawn from the picture and names what its catalog does not print
  for (const f of FAMS) for (const size of sizesOf(f)) {
    const i = info({ family: f, size });
    assert.equal(i.Shape, 'Drawn from the catalog picture', size);
    assert.ok(i.Catalog && i.Maker, size);
  }
});

test('size list lines, library tile words and the picker\'s facts line', () => {
  assert.equal(sizeLabel('beam_clamp', 'PFL050'), 'PFL050 9/16 clear');
  assert.equal(sizeLabel('beam_clamp', '67SS-1/2'), '67SS-1/2 1/2-13');
  assert.equal(sizeLabel('rod_coupling', 'HRCN050'), 'HRCN050 x 1-3/4');
  assert.equal(sizeLabel('concrete_insert', 'B22-I'), 'B22-I 1-5/8 deep');
  assert.equal(sizeWords('beam_clamp', 'PFL050', true), '1/2 rod, 29/32 flange');
  assert.equal(sizeWords('beam_clamp', 'P2785', true), 'strut, 3/4 flange');
  assert.equal(sizeWords('rod_coupling', 'HRCN050', true), '1/2-13 x 1-3/4');
  assert.equal(sizeWords('concrete_insert', 'P3300 series', true), '1-5/8 x 7/8');
  for (const f of HANGERS) for (const s of sizesOf(f)) assert.ok(sizeLabel(f, s).length <= 22, `${sizeLabel(f, s)} is too long for the size list`);
  assert.equal(strutFacts({ family: 'beam_clamp', size: 'PFL050' }), 'Unistrut · 1/2, through a 9/16 clear hole · flanges up to 29/32 thick');
  assert.equal(strutFacts({ family: 'rod_coupling', size: 'B656-1/2 x 3/8' }), 'B-Line · 1/2-13 to 3/8-16 · 1-1/4" long, 37/64" across flats');
  assert.equal(strutFacts({ family: 'concrete_insert', size: 'B22-I', length: 24 }), 'B-Line · B22, 1-5/8 x 1-5/8, 12 ga · tabs 1-1/2 high every 4');
});

test('search: part numbers, series, rod sizes, flanges, makers and finishes; every name finds its part again', () => {
  const top = (q, n = 8) => searchParts(q, { limit: n }).matches.map((m) => m.spec.size);
  assert.deepEqual(top('PFL050'), ['PFL050']);
  assert.match(searchParts('pfl050t').refused, /^the parts library has no PFL050T yet: .*28% more than printed/);
  assert.deepEqual(top('67SS-1/2'), ['67SS-1/2']);
  assert.deepEqual(top('HRCN050'), ['HRCN050']);
  assert.deepEqual(top('B656-1/2x3/8'), ['B656-1/2 x 3/8'], 'a part number written without its spaces');
  assert.deepEqual(top('B655'), sizesOf('rod_coupling').filter((z) => z.startsWith('B655')), 'a series');
  assert.deepEqual(top('b655 1/2'), ['B655-1/2']);
  assert.deepEqual(top('67ss'), ['67SS-3/8', '67SS-1/2']);
  assert.deepEqual(top('3/8 coupler nut'), ['HRCN037', 'B655-3/8']);
  assert.deepEqual(top('b-line 1/2 rod coupling'), ['B655-1/2']);
  assert.deepEqual(top('reducing coupling 1/2 to 3/8'), ['B656-1/2 x 3/8']);
  const clamps = (pick) => sizesOf('beam_clamp').filter((z) => pick(rowOf('beam_clamp', z))).sort();
  assert.deepEqual(top('1/2 rod beam clamp', 99).sort(), clamps((r) => r.rod === '1/2' && !r.strut_clamp));
  assert.deepEqual(top('clear flange clamp', 99).sort(), clamps((r) => (r.style === 'flange' || /\bFlange Clamp\b/.test(r.words)) && r.hole.kind === 'clear'));
  assert.deepEqual(top('b-line beam clamp', 99).sort(), clamps((r) => r.brand === 'B-Line'));
  assert.deepEqual(top('unistrut beam clamp', 99).sort(), clamps((r) => r.brand === 'Unistrut'));
  // the kinds by their shop words
  assert.deepEqual(top('strut to beam clamp', 99).sort(), clamps((r) => r.strut_clamp));
  assert.deepEqual(top('unistrut to beam clamp', 99).sort(), clamps((r) => r.strut_clamp && r.brand === 'Unistrut'));
  assert.deepEqual(top('wedge clamp', 99).sort(), clamps((r) => /\bWedge\b/.test(r.words)));
  assert.deepEqual(top('wide jaw clamp', 99).sort(), clamps((r) => /\bWide Jaw\b/.test(r.words)));
  assert.deepEqual(top('top beam clamp'), ['P8000', 'P8001'], 'the top beam clamps');
  // the second round's families: a retainer strap by part number, series or kind; a swivel nut by its rod
  assert.deepEqual(top('B3363'), ['B3363-6', 'B3363-8', 'B3363-10', 'B3363-12']);
  assert.deepEqual(top('3/8 swivel nut'), ['P2679-6']);
  assert.deepEqual(top('retainer strap', 1), ['P1656A'], 'no size given: the default');
  assert.deepEqual(top('universal beam clamp', 99).sort(), clamps((r) => /\bUniversal\b/.test(r.words)));
  assert.deepEqual(top('wide throat beam clamp', 99).sort(), clamps((r) => /\bWide Throat\b/.test(r.words)));
  // a flange thickness: the clamps that take it, or said when none does
  assert.deepEqual(top('beam clamp 7/8 flange', 99).sort(), clamps((r) => r.flange_max >= 0.875));
  assert.deepEqual(top('beam clamp 29/32 flange', 99).sort(), clamps((r) => r.flange_max >= 29 / 32));
  assert.equal(searchParts('beam clamp 4 inch flange').refused, 'the parts library has no beam clamp for a 4 flange yet (the thickest flange its clamps take is 3-3/4)');
  // inserts: a printed length by its part number, any length asked for (cut), a channel named
  const b = searchParts('B22-I-120').matches[0].spec;
  assert.deepEqual([b.size, b.length], ['B22-I', 120]);
  const u = searchParts('P3300 insert 4 ft').matches[0];
  assert.deepEqual([u.spec.size, u.spec.length, u.name], ['P3300 series', 48, 'P3359 Continuous Concrete Insert, 48 long']);
  assert.deepEqual([searchParts('b22 insert 30 in').matches[0].spec.length], [30]);
  assert.equal(searchParts('B22-I hot-dip 10 ft').matches[0].spec.length, 120);
  assert.match(searchParts('concrete insert').matches[0].notes[0], /no size given: the default B22-I x 24/);
  // finishes: made in it, or said
  const st = searchParts('1/2 coupler nut stainless').matches;
  assert.deepEqual(st.map((m) => [m.spec.size, m.spec.material]), [['B655-1/2', 'ss18_8']]);
  assert.equal(searchParts('B22-I-120 green').matches[0].spec.material, 'steel_green');
  assert.equal(searchParts('hrcn050 stainless').refused, 'the parts library has no HRCN050 in stainless: it comes zinc or Defender');
  assert.equal(searchParts('b655 hot-dip').refused, 'the parts library has no B655 in hot-dip galvanized: they come zinc or 18-8 stainless');
  assert.equal(searchParts('P3356 green').refused, 'the parts library has no P3356 in green epoxy: it comes pre-galvanized or hot-dip galvanized');
  assert.equal(searchParts('beam clamp stainless').matches[0].spec.size, '67SS-3/8');
  // every part's name (with its finish words when not the first) finds that part again: what find_part hands
  // add_feature part.insert
  let n = 0;
  for (const f of FAMS) {
    for (const size of sizesOf(f)) {
      for (const L of f === 'concrete_insert' ? lengthsOf(f, size) : [null]) {
        const mats = materialsOf(f, size).map((m) => m.id);
        for (const mat of mats) {
          const spec = normalizeSpec({ family: f, size, ...(L ? { length: L } : {}), material: mat });
          const q = partName(spec) + (mat === mats[0] ? '' : ` ${PART_MATERIALS[mat].short}`);
          const m = searchParts(q, { limit: 1 }).matches[0];
          assert.ok(m && m.spec.size === size && (L === null || m.spec.length === L) && m.spec.material === mat && !m.notes.length, `${q} -> ${JSON.stringify(m?.spec)}`);
          n++;
        }
      }
    }
  }
  assert.ok(n > 300, `${n} names`);
});

test('what is not here yet is refused by name, with why: every not_yet part number, the kinds of hangers, the strut ones', () => {
  let n = 0;
  for (const src of [HG, ST]) {
    for (const e of src.not_yet.filter((x) => x.pns)) {
      for (const pn of e.pns) {
        assert.equal(searchParts(pn).refused, `the parts library has no ${pn}${e.never ? '' : ' yet'}: ${e.why}`, pn);
        n++;
      }
    }
  }
  assert.ok(n >= 330, `${n} part numbers`);
  // the strut parts 0.98.0 left out are named one by one now
  for (const pn of ['P1750', 'P1028', 'B132', 'P1357', 'P1359', 'P1315']) assert.match(searchParts(pn).refused, new RegExp(`^the parts library has no ${pn} yet: `));
  // a part number in the library is never refused, and is that part
  for (const f of FAMS) {
    for (const size of sizesOf(f)) {
      const pns = f === 'concrete_insert' ? rowOf(f, size).lengths.map((l) => l.pn) : [size];
      for (const pn of pns) {
        const r = searchParts(pn, { limit: 1 });
        assert.ok(!r.refused && r.matches[0]?.spec.size === size, `${pn}: ${r.refused || JSON.stringify(r.matches[0]?.spec)}`);
      }
    }
  }
  for (const f of STRUT) for (const size of sizesOf(f)) assert.equal(searchParts(size, { limit: 1 }).refused, null, size);
  // a series with none of it here; the kinds of hangers by their shop words
  // a maker's part number without its size: every part number of it that waits, refused by name with why; a series with
  // parts in the library lists them as usual
  const why = (pn) => HG.not_yet.find((e) => e.pns?.includes(pn)).why;
  assert.equal(searchParts('P1640').refused, `the parts library has no P1640 yet (P1640-025, P1640-037 or P1640-050): ${why('P1640-025')}`);
  assert.equal(searchParts('b444').refused, `the parts library has no B444 yet (B444-1/4, B444-5/16, B444-3/8 or B444-1/2): ${why('B444-1/4')}`);
  assert.equal(searchParts('65XT').refused, `the parts library has no 65XT yet (65XT-3/8): ${why('65XT-3/8')}`);
  assert.deepEqual(searchParts('B3033').matches.map((m) => m.spec.size), ['B3033-5/8', 'B3033-3/4']);
  // a part-number-shaped query that names nothing here never falls through to another family's near match
  assert.deepEqual(searchParts('P1640').matches, [], 'no 1640 bearing for P1640');
  assert.equal(searchParts('P9999').refused, 'the parts library has no P9999');
  for (const [q, size] of [['6204zz', '6204'], ['6204-2rs', '6204'], ['nema17', 'NEMA 17'], ['ucp205', 'UCP205'], ['P1008', 'P1008'], ['b22', 'B22-I']]) {
    assert.equal(searchParts(q, { limit: 1 }).matches[0]?.spec.size, size, q);
  }
  assert.deepEqual(searchParts('P2898').matches.map((m) => m.spec.size), ['P2898-37', 'P2898-50', 'P2898-75', 'P2898-87'], 'the sizes that are here');
  assert.match(searchParts('P2898-62').refused, /^the parts library has no P2898-62 yet: .*68% more than printed$/);
  assert.match(searchParts('68SS').refused, /^the parts library has no 68SS yet: /);
  assert.match(searchParts('j-bolt beam clamp').refused, /J-bolt beam clamps yet/);
  assert.match(searchParts('clevis hanger').refused, /clevis or swing hangers/);
  assert.match(searchParts('spot insert').refused, /spot, deck or heavy duty concrete inserts yet/);
  assert.equal(searchParts('wedge anchor').refused, 'the parts library has no anchors');
  assert.equal(searchParts('HTHR037').refused, 'the parts library has no HTHR037: the makers\' threaded rod is the Fasteners folder\'s Threaded Rod (cut to any length)');
});

// ====================================================================== kernel
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

test('every clamp and coupling builds and weighs close to its printed weight; inserts at their shortest, middle and longest', () => {
  const off = [];
  const weigh = (spec, printed, tol, check) => {
    const shape = partShape(partGeom(spec));
    const lb = volumeOf(shape) * PART_MATERIALS[normalizeSpec(spec).material].density;
    shape.delete?.();
    const d = lb / printed - 1;
    if (Math.abs(d) > tol) off.push(`${partName(spec)} ${lb.toFixed(3)} lb vs ${printed}`);
    // the data's own weight check is the kernel's
    if (check !== undefined && Math.abs(d - check) > 0.006) off.push(`${partName(spec)}: weight_check ${check} but the solid is ${d.toFixed(3)}`);
  };
  // a clamp drawn from its picture (the sizes read off its drawing to scale) within 25%; the printed shapes within 11%
  for (const size of sizesOf('beam_clamp')) {
    const r = rowOf('beam_clamp', size);
    weigh({ family: 'beam_clamp', size }, r.weight_lb, r.style === 'outline' || r.style === 'flange' ? 0.25 : 0.11, r.weight_check);
  }
  // the straps and swivel nuts (0.99.1): 25% where a size is read off the drawing or worked out from the weight
  for (const f of ['retainer_strap', 'swivel_nut']) {
    for (const size of sizesOf(f)) {
      const r = rowOf(f, size), sf = r.sizes_from;
      weigh({ family: f, size }, r.weight_lb, sf.drawing?.length || sf.weight?.length || sf.listing?.length ? 0.25 : 0.11, r.weight_check);
    }
  }
  // a coupling's hex is solved so it weighs its printed weight
  for (const size of sizesOf('rod_coupling')) { const r = rowOf('rod_coupling', size); weigh({ family: 'rod_coupling', size }, r.weight_lb, 0.01, r.weight_check); }
  for (const size of sizesOf('concrete_insert')) {
    const r = rowOf('concrete_insert', size), ls = r.lengths;
    // B-Line prints 12 ga channel's weight as its own; Unistrut's run close
    const tol = r.brand === 'B-Line' ? 0.16 : 0.09;
    for (const l of [ls[0], ls[Math.floor(ls.length / 2)], ls[ls.length - 1]]) weigh({ family: 'concrete_insert', size, length: l.L }, l.weight_lb, tol, l.weight_check);
    for (const l of ls) assert.ok(Math.abs(l.weight_check) <= tol, `${l.pn}: ${l.weight_check}`);
  }
  assert.deepEqual(off, []);
});

const LIB = frameLibrary();
/** A section as Insert Frame sends it (with its flange and web thickness, 0.99.0). */
function section(name) {
  const s = sectionPayload({ name });
  return { outer: s.outer, holes: s.holes, label: s.label, name: s.name, family: s.family, wpf: s.wpf, depth: s.depth, width: s.width, ...(s.tf ? { tf: s.tf, tw: s.tw } : {}), ...(s.t ? { t: s.t } : {}) };
}
/** A section as members made before 0.99.0 carry it: no flange thickness (read off its loop). */
function oldSection(name) {
  const rec = LIB.get(name), p = sectionProfile(rec);
  return { outer: p.outer, holes: p.holes, label: sectionLabel(rec), name: rec.name, family: rec.family, wpf: weightPerFoot(rec), depth: rec.depth, width: rec.width };
}
async function run(features) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (let i = 0; i < features.length; i++) out.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return out;
}
const bbox = async (index, id) => (await handlers.massProps({ index, bodyId: id })).bbox;
const metaOf = (index, id) => handlers.display({ index, quality: 0.5 }).result.all.find((b) => b.id === id)?.meta?.part;
const member = (sec) => ({ id: 'fr', type: 'frame', segments: [{ a: [0, 0, 0], b: [48, 0, 0], up: [0, 0, 1] }], section: sec, place: { anchor: [0, 0] } });
const part = (id, spec, at, extra = {}) => ({ id, type: 'part', spec, fit: false, stack: null, at, flip: false, angle: 0, offset: 0, anchor: true, ...extra });
/** A face of a body (the first one the test picks out of its faces). */
function faceOf(index, body, pick) {
  const { faces } = handlers.topoSigs({ index, bodyId: body });
  const i = faces.findIndex(pick);
  assert.ok(i >= 0, `a face of ${body}`);
  return { i, f: faces[i], on: (p) => ({ kind: 'face', ref: { kind: 'face', body, index: i }, p }) };
}

test('a beam clamp on a W: the flange edge nearest the drop, its jaws on the flange, the set screw down onto it; top or bottom', async () => {
  const fr = member(section('W12X26')); // 12.2 deep, 6.49 wide, 0.38 flanges
  await run([fr]);
  const under = faceOf(0, 'fr_m1', (f) => f.t === 'PLANE' && f.n[2] < -0.99 && f.c[2] < -6.09);
  const top = faceOf(0, 'fr_m1', (f) => f.t === 'PLANE' && f.n[2] > 0.99 && f.c[2] > 6.09);
  const st = await run([fr,
    part('c', { family: 'beam_clamp', size: '67SS-3/8' }, [under.on([12, 2.9, -6.1])]),
    part('t', { family: 'beam_clamp', size: 'PFL050' }, [top.on([30, -2.9, 6.1])])]);
  assert.ok(st.every((s) => s.status === 'ok'), st.map((s) => s.message).join(' '));
  // the 67SS under the bottom flange's +y edge: its 1 wide body centred where it was dropped, its legs 2-3/16 in from
  // the flange's tip, the round back 7/16 + 3/8 out past it, the lower leg 3/8 under the flange
  const c = await bbox(1, 'c~0');
  near(c.min[0], 11.5); near(c.max[0], 12.5);
  near(c.min[1], 3.245 - 2.1875, 1e-6, 'its legs reach in from the tip ');
  near(c.max[1], 3.245 + 0.4375 + 0.375, 1e-6, 'its back round past the tip ');
  near(c.min[2], -6.1 - 0.375, 1e-6, 'its lower leg under the flange ');
  assert.deepEqual(metaOf(1, 'c~0').flange, { t: 0.38, name: 'bottom flange' }, 'its set screw grips the 0.38 flange');
  // the PFL050 on the top flange's -y edge: its lower jaw under the flange, its jaw 1-3/32 in from the tip
  const t = await bbox(2, 't~0');
  near((t.min[0] + t.max[0]) / 2, 30);
  near(t.max[1], -3.245 + 1.09375, 1e-6, 'its jaw reaches in from the tip ');
  near(t.min[1], -3.245 - (2 - 1.09375), 1e-6, 'its back outside the tip ');
  near(t.min[2], 6.1 - 0.38 - 0.3125, 1e-6, 'its lower jaw under the top flange ');
  assert.deepEqual(metaOf(2, 't~0').flange, { t: 0.38, name: 'top flange' });
  // a member made before 0.99.0 carries no flange thickness: read off its section
  const old = member(oldSection('W12X26'));
  const st2 = await run([old, part('c', { family: 'beam_clamp', size: '67SS-3/8' }, [under.on([12, 2.9, -6.1])])]);
  assert.equal(st2[1].status, 'ok', st2[1].message);
  near(metaOf(1, 'c~0').flange.t, 0.38, 1e-3, 'the flange read off the loop ');
});

test('a beam clamp on S, C, MC, WT and L members; a flange too thick or too narrow for it is said', async () => {
  const cases = [
    // [section, clamp, drop y, drop z, what it lands on, warning]
    ['S6X12.5', 'PFL050', 1.5, -3, 'bottom flange', null],
    ['C6X8.2', 'PFL050', 0.9, 3, 'top flange', null],
    ['C6X8.2', '67SS-3/8', 0.9, -3, 'bottom flange', /^a 67SS-3\/8's jaws reach 2-3\/16" in from the flange's edge; this C6x8\.2's bottom flange runs 1\.720" clear of the web$/],
    ['MC6X12', '67SS-1/2', 1.2, -3, 'bottom flange', null],
    ['WT6X20', 'PFL050', 3.9, 2.9, 'flange', null],
    ['L3X3X1/4', 'PFL050', 1.4, -1.5, 'horizontal leg', null],
    ['L2X2X1/4', '67SS-3/8', 0.9, -1, 'horizontal leg', /^a 67SS-3\/8's jaws reach 2-3\/16" in from the flange's edge; this L2x2x1\/4's horizontal leg runs 1\.750" clear of the other leg$/],
    ['W14X145', 'PFL050', 7.7, -7.4, 'bottom flange', /^a PFL050 takes flanges up to 29\/32"; this W14x145's bottom flange is 1\.090" thick$/],
  ];
  for (const [name, size, y, z, lands, warn] of cases) {
    const s = section(name);
    const fr = member(s);
    await run([fr]);
    const any = faceOf(0, 'fr_m1', (f) => f.t === 'PLANE');
    const st = await run([fr, part('c', { family: 'beam_clamp', size }, [any.on([20, y, z])])]);
    if (warn) { assert.equal(st[1].status, 'warn', `${name} ${size}`); assert.match(st[1].message, warn); } else assert.equal(st[1].status, 'ok', `${name} ${size}: ${st[1].message}`);
    const m = metaOf(1, 'c~0');
    assert.equal(m.flange.name, lands, `${name} ${size}`);
    near(m.flange.t, s.tf || s.t, 1e-9, `${name}: `);
    // on the member's flange edge: the clamp straddles the tip (its jaws inside, its back outside the section)
    const b = await bbox(1, 'c~0');
    near((b.min[0] + b.max[0]) / 2, 20, 1e-6, `${name} ${size} where it was dropped `);
    const tip = s.width / 2;
    assert.ok((b.min[1] < tip && b.max[1] > tip) || (b.min[1] < -tip && b.max[1] > -tip), `${name} ${size}: astride the flange's tip (${b.min[1].toFixed(3)} .. ${b.max[1].toFixed(3)})`);
    const g = partGeom({ family: 'beam_clamp', size });
    // a lower jaw under the flange: a bottom flange's outside face, a top flange's inside face
    const under = lands === 'top flange' || lands === 'flange' ? s.depth / 2 - s.tf : -s.depth / 2;
    near(b.min[2], under - (g.style === 'bent' ? g.t : g.bot[1]), 1e-6, `${name} ${size}: the lower jaw under the flange `);
  }
});

test('the second round\'s clamps on a W: a channel C, a wedge clamp on top of its flange, strut-to-beam clamps across it', async () => {
  const fr = member(section('W12X26')); // 12.2 deep, 6.49 wide, 0.38 flanges
  await run([fr]);
  const under = faceOf(0, 'fr_m1', (f) => f.t === 'PLANE' && f.n[2] < -0.99 && f.c[2] < -6.09);
  const top = faceOf(0, 'fr_m1', (f) => f.t === 'PLANE' && f.n[2] > 0.99 && f.c[2] > 6.09);
  const three = [part('c', { family: 'beam_clamp', size: 'B303' }, [under.on([12, 2.9, -6.1])]),
    part('w', { family: 'beam_clamp', size: 'B3033-5/8' }, [top.on([24, 2.9, 6.1])]),
    part('s', { family: 'beam_clamp', size: 'P2785' }, [top.on([36, -2.9, 6.1])])];
  const st = await run([fr, ...three]);
  assert.ok(st.every((x) => x.status === 'ok'), st.map((x) => x.message).join(' '));
  const tip = 6.49 / 2;
  // the B303 on the bottom flange's +y edge: the flange through its notch, lying on the walls under it (11/16), its
  // notch 1-1/8 deep from the front, its back 2-1/2 out from the front
  const c = await bbox(1, 'c~0');
  near(c.min[2], -6.1 - 0.6875, 1e-6, 'its walls under the flange ');
  near(c.min[1], tip - 1.125, 1e-6, 'its notch reaches in from the tip ');
  near(c.max[1], tip + 2.5 - 1.125, 1e-6, 'its back outside the tip ');
  assert.equal(metaOf(1, 'c~0').flange.name, 'bottom flange');
  // the B3033-5/8 on the top flange's +y edge: its wide jaw lies ON the flange (its top 3/4 above it), the bottom jaw
  // and the set screw under the flange, the rod hole in its back past the edge
  const w = await bbox(2, 'w~0');
  near(w.max[2], 6.1 + 0.75, 1e-6, 'its jaw on top of the flange ');
  assert.ok(w.min[2] < 6.1 - 0.38 - 1, 'its lower jaw and set screw under the flange');
  assert.ok(w.max[1] > tip + 0.5 && w.min[1] < tip - 0.5, 'astride the flange\'s edge');
  const g = partGeom({ family: 'beam_clamp', size: 'B3033-5/8' });
  assert.ok(g.rod.y < 0 && g.rod.y - g.rod.d / 2 > -1, 'its rod hole just past the flange\'s edge');
  // a rod dropped on it (Fit on) hangs from that hole at its 5/8-11, beside the flange
  const wf = faceOf(2, 'w~0', (f) => f.t === 'PLANE');
  const str = await run([fr, ...three, part('wr', { family: 'threaded_rod', size: '1/2-13', length: 12 }, [wf.on(wf.f.c)], { fit: true })]);
  assert.equal(str[4].status, 'ok', str[4].message);
  assert.equal(metaOf(4, 'wr~0').size, '5/8-11');
  const wr = await bbox(4, 'wr~0');
  near((wr.min[1] + wr.max[1]) / 2, tip - g.rod.y, 1e-6, 'past the flange\'s edge ');
  near(wr.max[2], 6.1 + g.rod.z, 1e-6, 'from the top of its hole ');
  // the P2785 on the top flange's -y edge: its plate on the flange, hanging 7/8 past the tip; the U-bolt comes down past
  // the edge and wraps a 1-5/8 strut under the flange (3/4 flange room + 1-5/8 + 3/8 below the flange's top)
  const sb = await bbox(3, 's~0');
  near(sb.min[1], -tip - 0.875, 1e-6, 'its plate past the tip ');
  near(sb.max[1], -tip + 1.625, 1e-6, 'its plate over the flange ');
  near(sb.min[2], 6.1 - (0.75 + 1.625 + 0.375), 1e-6, 'its U-bolt under the strut ');
  near(sb.max[0] - sb.min[0], 3, 1e-6, '3 wide along the beam ');
  // the B760-22-J9 on a 10 wide flange (its J-hook for 9 to 11-7/8): the flange on the J-hook's shank, the hook past the
  // far edge
  const wide = member(section('W12X53')); // 12.1 deep, 10.0 wide, 0.575 flanges
  await run([wide]);
  const u2 = faceOf(0, 'fr_m1', (f) => f.t === 'PLANE' && f.n[2] < -0.99 && f.c[2] < -6.0);
  const st2 = await run([wide, part('j', { family: 'beam_clamp', size: 'B760-22-J9' }, [u2.on([20, -4.9, -6.05])])]);
  assert.equal(st2[1].status, 'ok', st2[1].message);
  const j = await bbox(1, 'j~0');
  assert.ok(j.max[1] > 5, `its J-hook reaches past the far edge (${j.max[1].toFixed(3)})`);
  assert.ok(j.min[1] < -5, 'its plate outside the near edge');
});

test('a retainer strap on a placed clamp, under it on its rod and across the flange; a swivel nut on a rod\'s end and a clamp\'s rod hole', async () => {
  const fr = member(section('W12X26')); // 12.2 deep, 6.49 wide, 0.38 flanges
  await run([fr]);
  const under = faceOf(0, 'fr_m1', (f) => f.t === 'PLANE' && f.n[2] < -0.99 && f.c[2] < -6.09);
  const clamp = part('c', { family: 'beam_clamp', size: '67SS-3/8' }, [under.on([12, 2.9, -6.1])]);
  await run([fr, clamp]);
  const anyC = faceOf(1, 'c~0', (f) => f.t === 'PLANE');
  // the P1656A (flat, 9 long, its narrow end on the rod): its rod hole on the clamp's rod, its top against the lower leg
  // (3/8 under the flange), running from the clamp across the bottom flange (toward -y, into the flange from its +y tip)
  const st = await run([fr, clamp, part('s', { family: 'retainer_strap', size: 'P1656A' }, [anyC.on(anyC.f.c)])]);
  assert.equal(st[2].status, 'ok', st[2].message);
  const sb = await bbox(2, 's~0');
  const rodY = 3.245 - (2.1875 - 1.625);
  near(sb.max[2], -6.1 - 0.375, 1e-6, 'its top against the clamp\'s lower leg ');
  near(sb.min[2], -6.1 - 0.375 - 0.1063, 1e-6, '12 gage ');
  near(sb.max[1], rodY + 1.25, 1e-6, 'its narrow end 1-1/4 past the rod ');
  near(sb.min[1], rodY - 7.75, 1e-6, 'and 7-3/4 the other way, across the flange ');
  near((sb.min[0] + sb.max[0]) / 2, 12, 1e-6, 'centred on the clamp ');
  // a hooked strap (P1654A): its tab (with the hole) against the clamp, its flat 3/4 lower
  const st2 = await run([fr, clamp, part('h', { family: 'retainer_strap', size: 'P1654A' }, [anyC.on(anyC.f.c)])]);
  assert.equal(st2[2].status, 'ok', st2[2].message);
  const hb = await bbox(2, 'h~0');
  near(hb.max[2], -6.475, 1e-6, 'its tab against the clamp ');
  near(hb.min[2], -6.475 - 0.875, 1e-6, 'its flat 7/8 down from the tab\'s top ');
  // a swivel nut on a hung rod's lower end: over the rod, flush with its end; on the clamp: on its rod hole, top up
  const rod = part('r', { family: 'threaded_rod', size: '3/8-16', length: 24 }, [anyC.on(anyC.f.c)]);
  await run([fr, clamp, rod]);
  const rodFace = faceOf(2, 'r~0', (f) => f.t === 'CYLINDRE');
  const st3 = await run([fr, clamp, rod, part('n', { family: 'swivel_nut', size: 'P2679-6' }, [rodFace.on([12, rodY, -28])])]);
  assert.equal(st3[3].status, 'ok', st3[3].message);
  const nb = await bbox(3, 'n~0');
  near(nb.min[2], -6.1 - 24, 1e-6, 'flush with the rod\'s end ');
  near(nb.max[2] - nb.min[2], rowOf('swivel_nut', 'P2679-6').height, 1e-3, 'over the rod ');
  near((nb.min[1] + nb.max[1]) / 2, rodY, 1e-6, 'on the rod ');
  const st4 = await run([fr, clamp, part('n2', { family: 'swivel_nut', size: 'P2679-6' }, [anyC.on(anyC.f.c)])]);
  assert.equal(st4[2].status, 'ok', st4[2].message);
  const n2 = await bbox(2, 'n2~0');
  near(n2.min[2], -6.1, 1e-6, 'on the clamp\'s rod hole ');
  near((n2.min[1] + n2.max[1]) / 2, rodY, 1e-6);
  // put where they do not go (the beam's flange): in there, and said, as a fit warning is
  const st5 = await run([fr, part('s2', { family: 'retainer_strap', size: 'P1656A' }, [under.on([20, 2.9, -6.1])]),
    part('n3', { family: 'swivel_nut', size: 'P2679-6' }, [under.on([30, 2.9, -6.1])])]);
  assert.equal(st5[1].status, 'warn'); assert.equal(st5[1].message, 'a P1656A goes on a beam clamp\'s rod: drop it on a placed clamp');
  assert.equal(st5[2].status, 'warn'); assert.equal(st5[2].message, 'a P2679-6 goes on a threaded rod\'s end or a beam clamp\'s rod hole: drop it on one');
});

test('a rod hung from a clamp, a coupling on the rod\'s end, a rod on the coupling; Fit takes their sizes', async () => {
  const fr = member(section('W12X26'));
  await run([fr]);
  const under = faceOf(0, 'fr_m1', (f) => f.t === 'PLANE' && f.n[2] < -0.99 && f.c[2] < -6.09);
  const clamp = part('c', { family: 'beam_clamp', size: '67SS-3/8' }, [under.on([12, 2.9, -6.1])]);
  await run([fr, clamp]);
  const anyC = faceOf(1, 'c~0', (f) => f.t === 'PLANE');
  // a 1/2 rod asked for, Fit on: the clamp's 3/8-16 rod, hanging down from its tapped hole in the lower leg
  const rod = part('r', { family: 'threaded_rod', size: '1/2-13', length: 24 }, [anyC.on(anyC.f.c)], { fit: true });
  const st = await run([fr, clamp, rod]);
  assert.equal(st[2].status, 'ok', st[2].message);
  assert.equal(metaOf(2, 'r~0').size, '3/8-16');
  const r = await bbox(2, 'r~0');
  near((r.min[0] + r.max[0]) / 2, 12, 1e-6, 'under the clamp ');
  near((r.min[1] + r.max[1]) / 2, 3.245 - (2.1875 - 1.625), 1e-6, 'at its rod hole, 1-5/8 back from the front of its legs ');
  near(r.max[2], -6.1, 1e-6, 'from the top of the lower leg ');
  near(r.min[2], -6.1 - 24, 1e-6, 'down ');
  // a coupling dropped near the rod's lower end, Fit on: the 3/8 coupling, half over the rod, on along it
  const rodFace = faceOf(2, 'r~0', (f) => f.t === 'CYLINDRE');
  const cpl = part('k', { family: 'rod_coupling', size: 'HRCN050' }, [rodFace.on([12, r.min[1], -28])], { fit: true });
  const st2 = await run([fr, clamp, rod, cpl]);
  assert.equal(st2[3].status, 'ok', st2[3].message);
  assert.equal(metaOf(3, 'k~0').size, 'HRCN037', 'the same maker\'s coupling for the rod\'s thread');
  const k = await bbox(3, 'k~0');
  near((k.min[2] + k.max[2]) / 2, -30.1, 1e-6, 'centred on the rod\'s end ');
  near(k.max[2] - k.min[2], 1.75, 1e-6);
  near((k.min[1] + k.max[1]) / 2, (r.min[1] + r.max[1]) / 2, 1e-6, 'along the rod ');
  // a rod dropped on the coupling goes on out of it, down
  const cf = faceOf(3, 'k~0', (f) => f.t === 'PLANE');
  const r2 = part('r2', { family: 'threaded_rod', size: '3/8-16', length: 12 }, [cf.on(cf.f.c)]);
  const st3 = await run([fr, clamp, rod, cpl, r2]);
  assert.equal(st3[4].status, 'ok', st3[4].message);
  const b2 = await bbox(4, 'r2~0');
  near(b2.max[2], -30.1, 1e-6, 'from the coupling\'s middle ');
  near(b2.min[2], -42.1, 1e-6, 'on down ');
});

test('a concrete insert on the underside of a slab: its slot in the face, its anchors up in the concrete; a rod from its slot', async () => {
  const XY = ORIGIN_FRAMES.XY;
  const rect = (w, h) => [{ type: 'line', a: [0, 0], b: [w, 0] }, { type: 'line', a: [w, 0], b: [w, h] }, { type: 'line', a: [w, h], b: [0, h] }, { type: 'line', a: [0, h], b: [0, 0] }];
  const slab = { id: 's', type: 'extrude', profiles: [{ frame: { ...XY, o: [0, 0, 100] }, region: { outer: rect(60, 40), holes: [] } }], mode: 'one', ext1: 'distance', d1: 6, op: 'new' };
  await run([slab]);
  const under = faceOf(0, 's', (f) => f.t === 'PLANE' && f.n[2] < -0.99);
  const ins = part('i', { family: 'concrete_insert', size: 'B22-I', length: 24 }, [under.on([30, 20, 100])]);
  const st = await run([slab, ins]);
  assert.equal(st[1].status, 'ok', st[1].message);
  const b = await bbox(1, 'i~0');
  near(b.min[2], 100, 1e-6, 'its slot in the slab\'s underside ');
  near(b.max[2], 100 + 1.625 + 1.5, 1e-6, 'its channel and anchor tabs up in the concrete ');
  const len = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]);
  near(len, 24, 1e-6, 'its length along the face ');
  near((b.min[0] + b.max[0]) / 2, 30, 1e-6); near((b.min[1] + b.max[1]) / 2, 20, 1e-6);
  // a rod dropped on the insert hangs from its slot at the drop, along the insert
  const along = b.max[0] - b.min[0] > b.max[1] - b.min[1] ? [36, 20] : [30, 26];
  const iface = faceOf(1, 'i~0', (f) => f.t === 'PLANE' && f.n[2] < -0.99);
  const rod = part('r', { family: 'threaded_rod', size: '3/8-16', length: 18 }, [iface.on([...along, 100])]);
  const st2 = await run([slab, ins, rod]);
  assert.equal(st2[2].status, 'ok', st2[2].message);
  const r = await bbox(2, 'r~0');
  near((r.min[0] + r.max[0]) / 2, along[0], 1e-6, 'where it was dropped along the slot ');
  near((r.min[1] + r.max[1]) / 2, along[1], 1e-6);
  near(r.max[2], 100 + 0.28125, 1e-6, 'its top just inside the slot, under the lips ');
  near(r.min[2], 100 + 0.28125 - 18, 1e-6, 'hanging down ');
});

test('the bill of materials: hanger parts under HANGERS AND SUPPORTS, after the strut fittings, with the maker and printed weight', async () => {
  assert.deepEqual(BOM_SECTIONS.map((s) => s.key).slice(3, 6), ['hardware', 'strut', 'hangers']);
  assert.equal(BOM_SECTIONS.find((s) => s.key === 'hangers').label, 'HANGERS AND SUPPORTS');
  const fr = member(section('W12X26'));
  await run([fr]);
  const under = faceOf(0, 'fr_m1', (f) => f.t === 'PLANE' && f.n[2] < -0.99 && f.c[2] < -6.09);
  await run([fr,
    part('c', { family: 'beam_clamp', size: 'PFL050' }, [under.on([12, 2.9, -6.1]), under.on([30, 2.9, -6.1])]),
    part('n', { family: 'channel_nut', size: 'P1008' }, [under.on([40, 0, -6.1])])]);
  const app = {
    bodyList: handlers.display({ index: 2, quality: 0.5 }).result.all, doc: { marker: 3, bodyState: () => ({}), materialOf: () => null, activeFeatures: () => [] },
    regen: { status: new Map() }, kernel: { call: async (m, a) => handlers[m](a) }, cutList: [],
  };
  const bom = await billOfMaterials(app);
  const keys = bom.sections.map((s) => s.key);
  assert.ok(keys.indexOf('strut') < keys.indexOf('hangers'), keys.join(' '));
  const h = bom.sections.find((s) => s.key === 'hangers');
  assert.equal(h.label, 'HANGERS AND SUPPORTS');
  assert.equal(h.rows.length, 1);
  const row = h.rows[0];
  assert.equal(row.qty, 2);
  assert.equal(row.desc, 'PFL050 Flange Clamp, 9/16 clear rod hole');
  assert.equal(row.detail, 'Unistrut');
  assert.equal(row.material, 'Malleable iron');
  assert.equal(row.wEach, 0.4);
  near(row.wTotal, 0.8, 1e-9);
  assert.equal(row.icon, 'pt-beamclamp');
});
