// Physical materials (MODIFY > Physical Material): the shop's list (data/materials.json), finding one by the words a
// script or Claude writes, its colour, and the bill of materials naming and weighing bodies by it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MATERIALS, MATERIAL_GROUPS, materialById, materialOptions, materialColor, bodyMaterial, findMaterial } from '../src/parts/materials.js';
import { billOfMaterials } from '../src/parts/bom.js';
import { Doc } from '../src/doc/document.js';

const near = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);

test('the materials list: unique ids, known groups, real densities, colours and drawing text', () => {
  assert.ok(MATERIALS.length >= 20);
  assert.equal(new Set(MATERIALS.map((m) => m.id)).size, MATERIALS.length, 'ids are unique');
  assert.equal(new Set(MATERIALS.map((m) => m.name)).size, MATERIALS.length, 'names are unique');
  for (const m of MATERIALS) {
    assert.ok(MATERIAL_GROUPS.includes(m.group), `${m.id}: group ${m.group}`);
    assert.ok(m.density > 0.02 && m.density < 0.35, `${m.id}: density ${m.density} lb/in³`);
    assert.match(m.color, /^#[0-9a-f]{6}$/i, m.id);
    assert.equal(m.dwg, m.dwg.toUpperCase(), `${m.id}: drawing text in capitals`);
    assert.ok(Object.isFrozen(m), 'entries cannot be changed by a caller');
  }
  // the published typical values the list carries
  near(materialById('al6061').density, 0.0975);
  near(materialById('st1018').density, 0.2836);
  near(materialById('acetal').density, 0.0513);
  assert.equal(materialById('nope'), null);
  assert.equal(materialById(''), null);
  assert.equal(materialById(null), null);
});

test('the dropdown: None first, then every material in its group order', () => {
  const opts = materialOptions();
  assert.deepEqual(opts[0], { value: '', label: 'None (default look)' });
  assert.equal(opts.length, MATERIALS.length + 1);
  const groups = opts.slice(1).map((o) => materialById(o.value).group);
  const order = groups.map((g) => MATERIAL_GROUPS.indexOf(g));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'grouped in the list order');
});

test('colours as numbers for the viewport; none or unknown is no colour', () => {
  assert.equal(materialColor('al6061'), 0xb9c1ca);
  assert.equal(materialColor('vinyl_red'), 0xc62a32);
  assert.equal(materialColor(''), null);
  assert.equal(materialColor('nope'), null);
});

test('a material by the words a script writes: id, name, drawing text, a few words, the plainest of several', () => {
  assert.equal(findMaterial('al6061').id, 'al6061');
  assert.equal(findMaterial('Aluminum 6061-T6').id, 'al6061');
  assert.equal(findMaterial('aluminum 6061-t6').id, 'al6061');
  assert.equal(findMaterial('6061-T6 ALUMINUM').id, 'al6061', 'what a parts list writes');
  assert.equal(findMaterial('6061-T6').id, 'al6061', 'the plain one, not the anodized one');
  assert.equal(findMaterial('6061 anodized').id, 'al6061_anod');
  assert.equal(findMaterial('delrin').id, 'acetal');
  assert.equal(findMaterial('Acetal (Delrin)').id, 'acetal');
  assert.equal(findMaterial('4140').id, 'st4140');
  assert.equal(findMaterial('4140 hardened').id, 'st4140_ht');
  assert.equal(findMaterial('music wire').id, 'music_wire');
  assert.equal(findMaterial('urethane').id, 'urethane90');
  // (0.118.0) plain Steel is a material of its own: "steel" is it (its name exactly); zinc-plated steel by its words
  assert.equal(findMaterial('steel').id, 'st_plain');
  assert.equal(findMaterial('zinc plated').id, 'st_zinc');
  // several equally plain: not a guess
  assert.equal(findMaterial('stainless'), null);
  assert.equal(findMaterial('bronze'), null);
  assert.equal(findMaterial('unobtainium'), null);
  assert.equal(findMaterial(''), null);
  assert.equal(findMaterial(null), null);
});

test('a body\'s material is its own setting in the design', () => {
  const doc = { data: { bodies: { a: { name: 'Jaw', material: 'al6061' }, b: { name: 'Pin' }, c: { material: 'gone' } } } };
  assert.equal(bodyMaterial(doc, 'a').id, 'al6061');
  assert.equal(bodyMaterial(doc, 'b'), null);
  assert.equal(bodyMaterial(doc, 'c'), null, 'a material no longer in the list');
  assert.equal(bodyMaterial(doc, 'zz'), null);
  assert.equal(bodyMaterial(null, 'a'), null);
});

test('the bill of materials names and weighs bodies by their material; the same part in two materials is two rows', async () => {
  const states = {
    a: { name: 'Jaw', material: 'al6061' },
    b: { name: 'Jaw', material: 'al6061' },
    c: { name: 'Jaw', material: 'st1018' },
    d: { name: 'Pad', material: 'urethane90' },
    e: { name: 'Block' },
    s: { name: 'Bracket', material: 'ss304' },
  };
  const volumes = { a: 2, b: 2, c: 2, d: 0.5, e: 3, s: 1.25 };
  const bodyList = [
    ...['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, kind: 'solid' })),
    { id: 's', kind: 'sheet', meta: { sheet: { material: 'Steel', gauge: 16, T: 0.0598 } } },
  ];
  const app = {
    bodyList, cutList: [], regen: { status: new Map() },
    doc: { marker: 3, data: { bodies: states }, bodyState: (id) => (states[id] ||= { name: null }), activeFeatures: () => [], materialOf(id) { return Doc.prototype.materialOf.call(this, id); } },
    kernel: {
      call: async (m, a) => {
        if (m === 'massProps') return { volume: volumes[a.bodyId] };
        if (m === 'flatPattern') return { size: { w: 6, h: 4 } };
        throw new Error(m);
      },
    },
  };
  const bom = await billOfMaterials(app);
  const other = bom.sections.find((s) => s.key === 'other').rows;
  const jawAl = other.find((r) => r.desc === 'Jaw' && r.material === 'Aluminum 6061-T6');
  const jawSt = other.find((r) => r.desc === 'Jaw' && r.material === 'Steel 1018, cold rolled');
  assert.equal(jawAl.qty, 2);
  near(jawAl.wEach, 2 * 0.0975);
  near(jawAl.wTotal, 4 * 0.0975);
  assert.equal(jawSt.qty, 1);
  near(jawSt.wEach, 2 * 0.2836);
  const pad = other.find((r) => r.desc === 'Pad');
  assert.equal(pad.material, 'Urethane 90A');
  near(pad.wEach, 0.5 * 0.0433);
  // no material: no weight guessed
  const block = other.find((r) => r.desc === 'Block');
  assert.equal(block.material, '');
  assert.equal(block.wEach, null);
  assert.equal(block.wTotal, null);
  // sheet metal with a physical material: the material's name and density over the gauge rule's metal
  const sheet = bom.sections.find((s) => s.key === 'sheet').rows[0];
  assert.equal(sheet.material, 'Stainless 304');
  near(sheet.wEach, 1.25 * 0.289);
  near(bom.totals.weight, 4 * 0.0975 + 2 * 0.2836 + 0.5 * 0.0433 + 1.25 * 0.289, 1e-9);
});

test('a copy keeps the material of the body it was copied from (Move/Copy, Mirror, Pattern); its own setting wins', () => {
  const d = new Doc();
  d.bodyState('plate').material = 'brass360';
  assert.equal(d.materialOf('plate'), 'brass360');
  assert.equal(d.materialOf('mv1:plate'), 'brass360', 'a Move/Copy copy');
  assert.equal(d.materialOf('pat1:plate:3'), 'brass360', 'a pattern copy');
  assert.equal(d.materialOf('mir1:pat1:plate:3'), 'brass360', 'a mirror of a pattern copy');
  d.bodyState('mv1:plate').material = 'al6061';
  assert.equal(d.materialOf('mv1:plate'), 'al6061', 'its own setting wins');
  assert.equal(d.materialOf('mir2:mv1:plate'), 'al6061', 'a copy of that copy takes the copy\'s');
  assert.equal(d.materialOf('other'), null);
  assert.equal(d.materialOf('f1:other:2'), null);
});

test('the bill of materials: hardware and duct fittings given a physical material are lines of their own, in it', async () => {
  const states = { s2: { name: 'Screw', material: 'ss316' }, d2: { name: 'Duct', material: 'ss304' } };
  const part = (id) => ({ id, kind: 'solid', meta: { part: { desc: '1/4-20 x 1 hex cap screw', name: '1/4-20 x 1 Hex Cap Screw', family: 'hex_cap_screw', material: 'steel_zinc', volume: 0.06 } } });
  const app = {
    bodyList: [part('s1'), part('s2'), part('s3')], cutList: [], regen: { status: new Map() },
    doc: { marker: 2, data: { bodies: states }, bodyState: (id) => (states[id] ||= { name: null }), activeFeatures: () => [], materialOf(id) { return Doc.prototype.materialOf.call(this, id); } },
    kernel: { call: async (m) => { if (m === 'massProps') return { volume: 0.06 }; throw new Error(m); } },
  };
  const bom = await billOfMaterials(app);
  const hw = bom.sections.find((s) => s.key === 'hardware').rows;
  assert.equal(hw.length, 2, JSON.stringify(hw.map((r) => [r.qty, r.material])));
  const ss = hw.find((r) => r.material === 'Stainless 316');
  assert.equal(ss?.qty, 1);
  near(ss.wEach, 0.06 * materialById('ss316').density);
  assert.equal(hw.find((r) => r !== ss).qty, 2);
});
