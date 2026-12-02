// 0.18.0 Appearance (MODIFY > Appearance): where each body's and face's appearance comes from, the design's
// own appearances (In This Design) and every change the dialog makes (src/render/appearanceLayers.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  layerCtx, subtree, ownRecord, recordOf, cleanRecord, recordProblems, lookKey, typeOf, withType, rgbText, parseRgb,
  displayColor, displayOpacity, searchRecords, libraryTree, copyName, copySources, bodyOverride, compOverride, topOverride,
  faceEntries, faceSource, effective, usage, isUsed, inDesign, references, addToDesign, sameFaceRef, childOverrides, assign,
  removeOverride, hasOverride, replaceAll, unassignAndDelete, canUnassign, deleteAppearance, deleteUnused, duplicate,
  setRecord, APPEARANCE_ID, compOverrideIn,
} from '../src/render/appearanceLayers.js';
import { APPEARANCES, appearanceById } from '../src/render/appearances.js';
import { bestMatch, faceScore } from '../src/kernel/naming.js';

const lib = (id) => appearanceById(id);
const SATIN = 'metal.steel.satin', BLACK = 'metal.steel.black-oxide', RED = 'paint.powder.safety-red', ZINC = 'metal.plated.zinc-yellow';
const ref = (body, c) => ({ kind: 'face', body, sig: { t: 'PLANE', c, a: 1 } });

/** A frame component (an inner bracket component in it), two plates at the top level and a pattern copy of one. */
function design() {
  const data = { bodies: {}, comps: {} };
  const ctx = layerCtx([
    { id: 'plate', comp: null, defaultId: 'metal.galvanized.regular' },
    { id: 'post', comp: 'frame', defaultId: 'metal.aluminum.mill' },
    { id: 'tab', comp: 'bracket', defaultId: 'metal.steel.hot-rolled' },
    { id: 'pat1:plate:1', comp: null, defaultId: 'metal.galvanized.regular' },
  ], [{ id: 'frame', parent: null }, { id: 'bracket', parent: 'frame' }]);
  return { data, ctx };
}

test('records: the design\'s copy comes first; anything from outside is cleaned; ids are file-name safe', () => {
  const data = { appearances: { [SATIN]: { ...lib(SATIN), color: '#123456' } } };
  assert.equal(recordOf(data, SATIN).color, '#123456', 'the design\'s copy wins over the library');
  assert.equal(recordOf(data, BLACK).color, lib(BLACK).color, 'else the library');
  assert.equal(recordOf(data, 'nope.nope'), null);
  assert.equal(ownRecord(data, BLACK), null);
  // ids: never an Object member, never a path
  for (const bad of ['__proto__', 'constructor/x', '../x', '', ' a', 'a'.repeat(81)]) assert.ok(!APPEARANCE_ID.test(bad), bad);
  assert.equal(recordOf({ appearances: {} }, '__proto__'), null);
  assert.equal(cleanRecord({ id: '__proto__', name: 'x', color: '#ffffff' }), null);
  const r = cleanRecord({ id: 'my.x1', name: '  Blue paint ', color: '#1D4E9C', roughness: 7, metalness: -1, ior: 0.2, evil: 'x', sheenColor: 'red', emissive: '#FF0000', category: ['Paint', 'Powder Coat'] });
  assert.deepEqual(r, { id: 'my.x1', name: 'Blue paint', category: ['Paint', 'Powder Coat'], family: 'other', color: '#1d4e9c', metalness: 0, roughness: 1, ior: 1, emissive: '#ff0000', source: 'design' });
  assert.equal(cleanRecord({ id: 'a', name: 'A', color: 'grey' }), null);
  assert.equal(cleanRecord({ id: 'a', name: '   ', color: '#ffffff' }), null);
  assert.deepEqual(cleanRecord({ id: 'a', name: 'A', color: '#ffffff' }).category, ['Other']);
  const p = recordProblems({ id: 'a b', name: '', color: 'x', roughness: 3 });
  assert.ok(p.some((s) => /^id/.test(s)) && p.some((s) => /name/.test(s)) && p.some((s) => /color/.test(s)) && p.some((s) => /roughness/.test(s)), p.join('; '));
  assert.deepEqual(recordProblems(cleanRecord(lib(BLACK))), []);
  for (const a of APPEARANCES) assert.ok(cleanRecord(a), `every library record is usable: ${a.id}`);
  assert.equal(lookKey(lib(SATIN)), lookKey(cleanRecord(lib(SATIN))), 'cleaning keeps the look');
  assert.notEqual(lookKey(lib(SATIN)), lookKey({ ...lib(SATIN), roughness: 0.2 }));
});

test('types, colours and the plain look of an appearance', () => {
  assert.equal(typeOf(lib(SATIN)), 'metal');
  assert.equal(typeOf(lib(BLACK)), 'metal', 'oiled black oxide (a thin coat) is still a metal');
  assert.equal(typeOf(lib(RED)), 'layered', 'gloss powder coat: paint under a clear coat');
  assert.equal(typeOf(lib('plastic.vinyl-red')), 'opaque');
  assert.equal(typeOf(lib('glass.clear')), 'transparent');
  assert.equal(typeOf({ color: '#000000', metalness: 0, clearcoat: 1 }), 'layered');
  const t = withType(lib(RED), 'transparent');
  assert.equal(typeOf(t), 'transparent'); assert.equal(t.ior, 1.5); assert.equal(t.metalness, 0);
  assert.equal(typeOf(withType(lib(RED), 'metal')), 'metal');
  assert.equal(typeOf(withType(lib('glass.clear'), 'opaque')), 'opaque');
  const l = withType(lib(SATIN), 'layered');
  assert.equal(typeOf(l), 'layered'); assert.ok(l.metalness < 0.5 && l.clearcoat > 0, 'painted over');
  assert.equal(typeOf(withType(lib(RED), 'opaque')), 'opaque');
  assert.equal(withType(lib(RED), 'opaque').clearcoat, undefined);
  assert.equal(rgbText('#2a2b2d'), '42, 43, 45');
  assert.equal(parseRgb('42, 43, 45'), '#2a2b2d');
  assert.equal(parseRgb('42 43 45'), '#2a2b2d');
  assert.equal(parseRgb('#2A2B2D'), '#2a2b2d');
  assert.equal(parseRgb('256, 0, 0'), null);
  assert.equal(parseRgb('red'), null);
  // the plain look: a metal darkened (the mill finish lands among the physical materials' own aluminum greys), paint as is
  assert.equal(displayColor(lib(RED)), lib(RED).color);
  assert.equal(displayColor(lib('metal.aluminum.mill')), '#bfc0c0');
  assert.equal(displayOpacity(lib(RED)), 1);
  assert.ok(displayOpacity(lib('glass.clear')) < 0.5, 'glass shows what is behind it');
  // see-through finishes in the plain look: clear glass white and most see-through; a smoke tint darker and less so
  // (its tint over its thickness: Beer's law), so smoked polycarbonate never reads as clear glass
  const clear = lib('glass.clear'), smoke = lib('glass.polycarbonate-smoke');
  assert.equal(displayColor(clear), '#ffffff');
  assert.equal(displayOpacity(clear), 0.35);
  assert.equal(displayColor(smoke), '#5a5a5a');
  assert.ok(Math.abs(displayOpacity(smoke) - 0.452) < 0.005, `smoke: what is behind shows darker, never hidden (${displayOpacity(smoke)})`);
  assert.ok(displayOpacity({ ...clear, attenuationColor: '#000000', attenuationDistance: 0.01 }) <= 0.5 + 1e-9, 'a black tint: at most 0.5');
  assert.equal(displayOpacity({ ...clear, transmission: 0.5 }), 0.675, 'half the light through: as before');
  assert.equal(displayColor({ ...clear, attenuationDistance: Infinity, attenuationColor: '#000000' }), '#ffffff', 'no distance: no tint');
});

test('a face that moved far is found by its kind and facing when only one matches (face appearances ask for it)', () => {
  // a 14 x 9 x 1/2 plate's +X end, after the plate became 7 long: half the model's size away
  const end = { t: 'PLANE', c: [14, 4.5, 0.25], n: [1, 0, 0], a: 4.5 };
  const plate = (L) => [
    { t: 'PLANE', c: [L / 2, 4.5, 0.5], n: [0, 0, 1], a: L * 9 }, { t: 'PLANE', c: [L / 2, 4.5, 0], n: [0, 0, -1], a: L * 9 },
    { t: 'PLANE', c: [L, 4.5, 0.25], n: [1, 0, 0], a: 4.5 }, { t: 'PLANE', c: [0, 4.5, 0.25], n: [-1, 0, 0], a: 4.5 },
    { t: 'PLANE', c: [L / 2, 0, 0.25], n: [0, -1, 0], a: L / 2 }, { t: 'PLANE', c: [L / 2, 9, 0.25], n: [0, 1, 0], a: L / 2 },
  ];
  const scale = Math.hypot(7, 9, 0.5);
  assert.equal(bestMatch(end, plate(7), faceScore, scale), null, 'by score alone it is lost (as features find faces)');
  assert.equal(bestMatch(end, plate(7), faceScore, scale, 0.6, { faceTwins: true })?.index, 2, 'the only face facing +X');
  assert.equal(bestMatch(end, plate(96), faceScore, Math.hypot(96, 9, 0.5), 0.6, { faceTwins: true })?.index, 2, 'and far the other way');
  // two faces facing +X (a step): no guess
  const stepped = [...plate(7), { t: 'PLANE', c: [3, 4.5, 0.75], n: [1, 0, 0], a: 2 }];
  assert.equal(bestMatch(end, stepped, faceScore, scale, 0.6, { faceTwins: true }), null);
  // a hole wall: a cylinder on a parallel axis with the same radius
  const hole = { t: 'CYLINDRE', c: [12, 4.5, 0.25], ax: [0, 0, 1], r: 0.25, a: 0.8 };
  const walls = [{ t: 'CYLINDRE', c: [3, 4.5, 0.25], ax: [0, 0, -1], r: 0.25, a: 0.8 }, { t: 'CYLINDRE', c: [3, 2, 0.25], ax: [0, 0, 1], r: 0.5, a: 1.6 }];
  assert.equal(bestMatch(hole, walls, faceScore, 5, 0.6, { faceTwins: true })?.index, 0);
});

test('a copied component takes the appearance of the one it was copied from, until it has its own', () => {
  const data = { bodies: {}, comps: {} };
  // Frame (with Bracket in it) and its copy "Frame (1)" (with "Bracket (1)"), as Move/Copy's Create Copy makes them
  const ctx = layerCtx([
    { id: 'post', comp: 'frame', defaultId: 'metal.aluminum.mill' }, { id: 'tab', comp: 'bracket', defaultId: 'plastic.vinyl-red' },
    { id: 'mv:post', comp: 'mv#0', defaultId: 'metal.aluminum.mill' }, { id: 'mv:tab', comp: 'mv#1', defaultId: 'plastic.vinyl-red' },
  ], [{ id: 'frame', parent: null }, { id: 'bracket', parent: 'frame' }, { id: 'mv#0', parent: null, src: 'frame' }, { id: 'mv#1', parent: 'mv#0', src: 'bracket' }]);
  assign(data, ctx, [{ kind: 'comp', id: 'frame' }], lib(RED));
  assert.deepEqual(compOverrideIn(data, ctx, 'mv#0'), { id: RED, from: 'frame' });
  assert.deepEqual(effective(data, ctx, 'mv:post'), { id: RED, source: 'component', at: 'mv#0' });
  assert.equal(effective(data, ctx, 'mv:tab').id, RED, 'the copy\'s inner component too (through the copy)');
  assert.ok(hasOverride(data, ctx, { kind: 'comp', id: 'mv#0' }), 'Remove Appearance Override offered on the copy');
  assert.equal(compOverride(data, 'mv#0'), null, 'nothing of its own');
  assert.equal(usage(data, ctx).get(RED).assigned, 1, 'set once (on Frame)');
  // its own over its source's
  assign(data, ctx, [{ kind: 'comp', id: 'mv#0' }], lib(BLACK));
  assert.equal(effective(data, ctx, 'mv:post').id, BLACK);
  assert.equal(effective(data, ctx, 'post').id, RED);
  // Remove on the copy: off for good (marked), so it does not take Frame's either
  assert.ok(removeOverride(data, ctx, { kind: 'comp', id: 'mv#0' }));
  assert.equal(data.comps['mv#0'].appearance, '');
  assert.equal(effective(data, ctx, 'mv:post').source, 'default');
  assert.ok(!hasOverride(data, ctx, { kind: 'comp', id: 'mv#0' }) && !removeOverride(data, ctx, { kind: 'comp', id: 'mv#0' }));
  // following its source again; the top level with Remove: the copy's inherited one counts and comes off
  delete data.comps['mv#0'].appearance;
  assert.deepEqual(childOverrides(data, ctx, [{ kind: 'top' }]).comps.sort(), ['frame', 'mv#0']);
  assign(data, ctx, [{ kind: 'top' }], lib(ZINC), { keep: false });
  for (const b of ctx.bodies) assert.equal(effective(data, ctx, b.id).id, ZINC, b.id);
  assert.equal(data.comps['mv#0'].appearance, undefined, 'Frame\'s came off, so the copy needs no mark');
  // Unassign and Delete on Frame's: the copy follows Frame again (nothing)
  assign(data, ctx, [{ kind: 'comp', id: 'frame' }], lib(RED));
  unassignAndDelete(data, ctx, RED);
  assert.equal(effective(data, ctx, 'mv:post').id, ZINC);
  // a copy of a copy follows the chain
  const ctx2 = layerCtx([{ id: 'b', comp: 'c2', defaultId: SATIN }], [{ id: 'c0', parent: null }, { id: 'c1', parent: null, src: 'c0' }, { id: 'c2', parent: null, src: 'c1' }]);
  const d2 = { comps: { c0: { appearance: RED } } };
  assert.deepEqual(compOverrideIn(d2, ctx2, 'c2'), { id: RED, from: 'c0' });
  // a loop of sources (never made, but read from a file) ends
  const ctx3 = layerCtx([], [{ id: 'x', parent: null, src: 'y' }, { id: 'y', parent: null, src: 'x' }]);
  assert.equal(compOverrideIn({ comps: {} }, ctx3, 'x'), null);
});

test('search and the library\'s folders', () => {
  assert.deepEqual(searchRecords(APPEARANCES, 'black oxide').map((r) => r.id), [BLACK]);
  assert.ok(searchRecords(APPEARANCES, 'STAINLESS').length >= 4, 'a category word, any case');
  assert.equal(searchRecords(APPEARANCES, '  ').length, APPEARANCES.length);
  const tree = libraryTree(APPEARANCES);
  assert.deepEqual(tree.map((g) => g.name), ['Metal', 'Paint', 'Plastic', 'Rubber', 'Glass', 'Other']);
  assert.equal(tree.reduce((n, g) => n + g.count, 0), APPEARANCES.length, 'every finish in one folder');
  const metal = tree[0];
  assert.deepEqual(metal.subs.map((s) => s.name), ['Aluminum', 'Steel', 'Galvanized and Plated', 'Stainless', 'Copper Alloys', 'Other']);
  assert.equal(metal.subs[1].path, 'Metal/Steel');
  assert.ok(metal.subs[1].records.some((r) => r.id === BLACK));
  assert.deepEqual(libraryTree([{ id: 'x', name: 'X', category: ['Nowhere'], color: '#ffffff' }]).map((g) => [g.name, g.count]), [['Other', 1]], 'an unknown category goes under Other');
  assert.equal(copyName('Steel - Satin', []), 'Steel - Satin (1)');
  assert.equal(copyName('Steel - Satin (1)', ['Steel - Satin (1)', 'steel - satin (2)']), 'Steel - Satin (3)');
});

test('where a body\'s appearance comes from: its own, its components inward-out, the top level, its default', () => {
  const { data, ctx } = design();
  assert.deepEqual(effective(data, ctx, 'tab'), { id: 'metal.steel.hot-rolled', source: 'default', at: null });
  data.topAppearance = RED;
  assert.deepEqual(effective(data, ctx, 'tab'), { id: RED, source: 'top', at: null });
  data.comps.frame = { appearance: ZINC };
  assert.deepEqual(effective(data, ctx, 'tab'), { id: ZINC, source: 'component', at: 'frame' }, 'the outer component over the top level');
  data.comps.bracket = { appearance: BLACK };
  assert.deepEqual(effective(data, ctx, 'tab'), { id: BLACK, source: 'component', at: 'bracket' }, 'the inner one over the outer');
  data.bodies.tab = { appearance: SATIN };
  assert.deepEqual(effective(data, ctx, 'tab'), { id: SATIN, source: 'body', at: 'tab' }, 'the body\'s own over all of them');
  assert.equal(effective(data, ctx, 'post').id, ZINC);
  assert.equal(effective(data, ctx, 'plate').id, RED);
  // a pattern copy takes its source's own appearance (as it takes its physical material); '' takes it off here
  assert.deepEqual(copySources('pat1:plate:1'), ['plate:1', 'plate']);
  data.bodies.plate = { appearance: BLACK };
  assert.deepEqual(effective(data, ctx, 'pat1:plate:1'), { id: BLACK, source: 'body', at: 'plate' });
  data.bodies['pat1:plate:1'] = { appearance: '' };
  assert.equal(effective(data, ctx, 'pat1:plate:1').id, RED, 'taken off the copy: the top level\'s again');
  assert.equal(bodyOverride(data, 'pat1:plate:1'), null);
  assert.equal(compOverride(data, 'frame'), ZINC);
  assert.equal(topOverride(data), RED);
  // a name inherited from Object is no override
  assert.equal(compOverride({ comps: {} }, 'constructor'), null);
  assert.equal(bodyOverride({ bodies: { b: { appearance: '__proto__' } } }, 'b'), null);
});

test('face overrides: a body\'s own list; a copy shows its source\'s until it has a list of its own', () => {
  const { data } = design();
  data.bodies.plate = { faceAppearances: [{ ref: ref('plate', [0, 0, 1]), appearance: RED }, { ref: null, appearance: RED }, { ref: ref('plate', [1, 0, 0]), appearance: 'bad id!' }] };
  assert.equal(faceEntries(data, 'plate').length, 1, 'broken entries are skipped');
  assert.equal(faceSource(data, 'plate'), null, 'a body with its own list shows that');
  assert.equal(faceSource(data, 'pat1:plate:1'), 'plate');
  data.bodies['pat1:plate:1'] = { faceAppearances: [] };
  assert.equal(faceSource(data, 'pat1:plate:1'), null, '[] = none here');
  assert.ok(sameFaceRef(ref('a', [1, 2, 3]), ref('a', [1, 2, 3])));
  assert.ok(!sameFaceRef(ref('a', [1, 2, 3]), ref('b', [1, 2, 3])));
});

test('In This Design: what the bodies show and what is set, then the design\'s unused copies; Delete only when unused', () => {
  const { data, ctx } = design();
  let list = inDesign(data, ctx);
  assert.deepEqual(list.map((e) => e.id), ['metal.galvanized.regular', 'metal.aluminum.mill', 'metal.steel.hot-rolled'], 'the defaults, in browser order');
  assert.ok(list.every((e) => e.used && e.onlyDefault));
  assign(data, ctx, [{ kind: 'comp', id: 'bracket' }], lib(BLACK));
  addToDesign(data, lib(ZINC));   // added to the design, set nowhere (dropped into In This Design)
  list = inDesign(data, ctx);
  assert.deepEqual(list.map((e) => e.id), ['metal.galvanized.regular', 'metal.aluminum.mill', BLACK, ZINC]);
  const zinc = list.find((e) => e.id === ZINC);
  assert.ok(!zinc.used && !zinc.onlyDefault);
  assert.equal(list.find((e) => e.id === BLACK).onlyDefault, false);
  const u = usage(data, ctx);
  assert.deepEqual(u.get(BLACK), { shown: ['tab'], defaults: [], faces: 0, assigned: 1 });
  assert.deepEqual(u.get('metal.galvanized.regular').shown, ['plate', 'pat1:plate:1']);
  assert.ok(isUsed(u.get(BLACK)) && !isUsed(u.get(ZINC)) && !isUsed(undefined));
  assert.throws(() => deleteAppearance(data, ctx, BLACK), /in use/);
  deleteAppearance(data, ctx, ZINC);
  assert.equal(ownRecord(data, ZINC), null);
  assert.equal(canUnassign(data, 'metal.aluminum.mill'), false, 'a physical material\'s own appearance: nothing to unassign');
  assert.equal(canUnassign(data, BLACK), true);
});

test('Apply: Keep leaves what is set inside; Remove takes it off so all of it shows the new one', () => {
  const { data, ctx } = design();
  assign(data, ctx, [{ kind: 'body', id: 'tab' }], lib(SATIN));
  assign(data, ctx, [{ kind: 'face', bodyId: 'post', ref: ref('post', [0, 0, 5]) }], lib(RED));
  assert.equal(ownRecord(data, SATIN).name, lib(SATIN).name, 'applied from the library: copied into the design');
  assert.deepEqual(childOverrides(data, ctx, [{ kind: 'comp', id: 'frame' }]), { comps: [], bodies: ['tab'], faces: 1 });
  assert.deepEqual(childOverrides(data, ctx, [{ kind: 'body', id: 'post' }]), { comps: [], bodies: [], faces: 1 });
  assert.deepEqual(childOverrides(data, ctx, [{ kind: 'body', id: 'plate' }]), { comps: [], bodies: [], faces: 0 });
  // Keep
  assign(data, ctx, [{ kind: 'comp', id: 'frame' }], lib(ZINC), { keep: true });
  assert.equal(effective(data, ctx, 'tab').id, SATIN);
  assert.equal(effective(data, ctx, 'post').id, ZINC);
  assert.equal(faceEntries(data, 'post').length, 1);
  // Remove
  assign(data, ctx, [{ kind: 'comp', id: 'frame' }], lib(BLACK), { keep: false });
  assert.equal(effective(data, ctx, 'tab').id, BLACK);
  assert.equal(faceEntries(data, 'post').length, 0);
  assert.deepEqual(childOverrides(data, ctx, [{ kind: 'comp', id: 'frame' }]), { comps: [], bodies: [], faces: 0 });
  // the top level, Remove: every component's and body's own comes off, copies stop taking their source's
  assign(data, ctx, [{ kind: 'body', id: 'plate' }], lib(SATIN));
  assert.equal(effective(data, ctx, 'pat1:plate:1').id, SATIN);
  assign(data, ctx, [{ kind: 'top' }], lib(RED), { keep: false });
  for (const b of ctx.bodies) assert.equal(effective(data, ctx, b.id).id, RED, b.id);
  assert.equal(compOverride(data, 'frame'), null);
  assert.equal(data.bodies['pat1:plate:1']?.appearance, undefined, 'the source\'s came off, so the copy needs no mark');
  // a face set again on the same face replaces its entry (same signature, or the positions the app found for it)
  assign(data, ctx, [{ kind: 'face', bodyId: 'plate', ref: ref('plate', [0, 0, 1]) }], lib(RED));
  assign(data, ctx, [{ kind: 'face', bodyId: 'plate', ref: ref('plate', [0, 0, 1]) }], lib(BLACK));
  assert.deepEqual(faceEntries(data, 'plate').map((e) => e.appearance), [BLACK]);
  assign(data, ctx, [{ kind: 'face', bodyId: 'plate', ref: ref('plate', [0, 0, 1.001]), replace: [0] }], lib(ZINC));
  assert.deepEqual(faceEntries(data, 'plate').map((e) => e.appearance), [ZINC]);
  assert.throws(() => assign(data, ctx, [{ kind: 'top' }], { id: 'x', name: '', color: '#ffffff' }), /cannot be used/);
});

test('Remove Appearance Override: a body (and its faces, and what a copy took from its source), a component, the top level, a face', () => {
  const { data, ctx } = design();
  assign(data, ctx, [{ kind: 'body', id: 'plate' }, { kind: 'face', bodyId: 'plate', ref: ref('plate', [0, 0, 1]) }], lib(BLACK));
  assert.ok(hasOverride(data, ctx, { kind: 'body', id: 'pat1:plate:1' }), 'the copy shows its source\'s');
  assert.ok(removeOverride(data, ctx, { kind: 'body', id: 'pat1:plate:1' }));
  assert.equal(effective(data, ctx, 'pat1:plate:1').id, 'metal.galvanized.regular');
  assert.equal(faceSource(data, 'pat1:plate:1'), null);
  assert.ok(!hasOverride(data, ctx, { kind: 'body', id: 'pat1:plate:1' }));
  assert.equal(effective(data, ctx, 'plate').id, BLACK, 'the source keeps its own');
  assert.ok(removeOverride(data, ctx, { kind: 'face', bodyId: 'plate', positions: [0] }));
  assert.equal(faceEntries(data, 'plate').length, 0);
  assert.ok(removeOverride(data, ctx, { kind: 'body', id: 'plate' }));
  assert.ok(!removeOverride(data, ctx, { kind: 'body', id: 'plate' }), 'nothing left to take off');
  assign(data, ctx, [{ kind: 'comp', id: 'frame' }, { kind: 'top' }], lib(RED));
  assert.ok(hasOverride(data, ctx, { kind: 'comp', id: 'frame' }) && hasOverride(data, ctx, { kind: 'top' }));
  assert.ok(removeOverride(data, ctx, { kind: 'comp', id: 'frame' }));
  assert.ok(removeOverride(data, ctx, { kind: 'top' }));
  assert.ok(!hasOverride(data, ctx, { kind: 'comp', id: 'frame' }) && !hasOverride(data, ctx, { kind: 'top' }));
  assert.equal(effective(data, ctx, 'tab').source, 'default');
});

test('Replace: everything showing one appearance shows another (its defaults too); Unassign and Delete; Delete All Unused', () => {
  const { data, ctx } = design();
  assign(data, ctx, [{ kind: 'body', id: 'tab' }, { kind: 'face', bodyId: 'post', ref: ref('post', [0, 0, 5]) }], lib(RED));
  // the galvanized plate (and its copy) show their physical material's galvanized finish: replaced, they get their own
  const n = replaceAll(data, ctx, 'metal.galvanized.regular', lib(BLACK));
  assert.equal(n, 1, 'the plate gets it; its pattern copy takes the plate\'s');
  assert.equal(effective(data, ctx, 'plate').id, BLACK);
  assert.equal(effective(data, ctx, 'pat1:plate:1').id, BLACK);
  replaceAll(data, ctx, RED, lib(ZINC));
  assert.equal(effective(data, ctx, 'tab').id, ZINC);
  assert.equal(faceEntries(data, 'post')[0].appearance, ZINC);
  assert.equal(ownRecord(data, RED), null, 'the replaced one left the design');
  assert.equal(replaceAll(data, ctx, ZINC, lib(ZINC)), 0);
  // Unassign and Delete: the overrides come off; a body that shows it as its default still does (counted)
  assert.deepEqual(references(data, ZINC), { bodies: 1, faces: 1, comps: 0, top: false });
  assert.equal(unassignAndDelete(data, ctx, ZINC), 0);
  assert.deepEqual(references(data, ZINC), { bodies: 0, faces: 0, comps: 0, top: false });
  assert.equal(effective(data, ctx, 'tab').source, 'default');
  setRecord(data, 'metal.aluminum.mill', { ...lib('metal.aluminum.mill'), color: '#cccccc' });
  assert.equal(unassignAndDelete(data, ctx, 'metal.aluminum.mill'), 1, 'the post still shows its material\'s mill finish');
  assert.equal(recordOf(data, 'metal.aluminum.mill').color, lib('metal.aluminum.mill').color, 'the library\'s again');
  // a copy that had its own over its source's shows the source's again after Unassign
  (data.bodies['pat1:plate:1'] ||= {}).appearance = SATIN; addToDesign(data, lib(SATIN));
  unassignAndDelete(data, ctx, SATIN);
  assert.equal(effective(data, ctx, 'pat1:plate:1').id, BLACK);
  // Delete All Unused
  addToDesign(data, lib(RED)); addToDesign(data, lib(ZINC));
  duplicate(data, BLACK, 'design.d1');
  assert.equal(deleteUnused(data, ctx), 3);
  assert.deepEqual(Object.keys(data.appearances), [BLACK]);
  // an override left on a body that is not there now (rolled back) does not keep a deleted copy in use
  data.bodies.gone = { appearance: 'design.d2' };
  duplicate(data, BLACK, 'design.d2');
  deleteAppearance(data, ctx, 'design.d2');
  assert.equal(data.bodies.gone.appearance, undefined);
});

test('Duplicate and Edit keep their own ids; an edit is cleaned like any record', () => {
  const { data } = design();
  const d = duplicate(data, SATIN, 'design.a1');
  assert.equal(d.name, `${lib(SATIN).name} (1)`);
  assert.equal(duplicate(data, 'design.a1', 'design.a2').name, `${lib(SATIN).name} (2)`);
  assert.throws(() => duplicate(data, 'nope', 'design.a3'), /No such/);
  const e = setRecord(data, 'design.a1', { ...d, id: 'other', name: 'Shop gray', color: '#808080', roughness: 1.4 });
  assert.equal(e.id, 'design.a1');
  assert.equal(e.roughness, 1);
  assert.equal(recordOf(data, 'design.a1').name, 'Shop gray');
  assert.throws(() => setRecord(data, 'design.a1', { name: '', color: '#808080' }), /name and a color/);
  const { comps, bodies } = subtree(layerCtx([{ id: 'a', comp: 'c2' }, { id: 'b', comp: null }], [{ id: 'c1', parent: null }, { id: 'c2', parent: 'c1' }]), 'c1');
  assert.deepEqual([comps, bodies], [['c2'], ['a']]);
});

test('My Appearances on disk: one .json per finish, named after it; bad files are reported, never read as finishes', async () => {
  const { createRequire } = await import('node:module');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const my = createRequire(import.meta.url)('../electron/myappearances.cjs');
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-myapp-')), 'AlmostCAD', 'My Appearances');
  try {
    assert.deepEqual(await my.list(dir), { folder: dir, items: [], problems: [] }, 'no folder yet: an empty library');
    const rec = cleanRecord({ ...lib(BLACK), id: 'my_a1', name: 'Shop black / oiled' });
    const a = await my.save(dir, rec);
    assert.equal(a.file, 'Shop black - oiled.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(a.path, 'utf8')), { schema: 'jdcad.appearance/1', appearance: rec });
    const b = await my.save(dir, { ...rec, id: 'my_a2' });
    assert.equal(b.file, 'Shop black - oiled (2).json', 'another finish with that name');
    assert.equal((await my.save(dir, { ...rec, color: '#000000' })).file, a.file, 'the same finish keeps its file');
    fs.writeFileSync(path.join(dir, 'broken.json'), '{ not json');
    fs.writeFileSync(path.join(dir, 'noid.json'), JSON.stringify({ name: 'X' }));
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignored');
    const l = await my.list(dir);
    assert.deepEqual(l.items.map((it) => [it.file, it.record.id, it.record.color]), [['Shop black - oiled (2).json', 'my_a2', rec.color], ['Shop black - oiled.json', 'my_a1', '#000000']]);
    assert.deepEqual(l.problems.map((p) => p.file).sort(), ['broken.json', 'noid.json']);
    // a finish written by hand without the wrapper is read too
    fs.writeFileSync(path.join(dir, 'Hand made.json'), JSON.stringify({ id: 'my_h', name: 'Hand made', color: '#336699' }));
    assert.ok((await my.list(dir)).items.some((it) => it.record.id === 'my_h'));
    // only bare file names in the folder
    assert.equal(my.resolveFile(dir, 'Hand made.json'), path.join(dir, 'Hand made.json'));
    for (const bad of ['../x.json', 'a/b.json', 'a\\b.json', 'x.txt', '.hidden.json', '']) assert.throws(() => my.resolveFile(dir, bad), /file name/, bad);
    assert.equal(my.fileNameFor('CON'), '_CON.json');
    assert.equal(my.fileNameFor('  a. '), 'a.json');
    assert.equal(my.fileNameFor(''), 'Appearance.json');
    // Windows reads a device name before the first dot (CON.txt is CON); a leading dot would hide the file from the list
    assert.equal(my.fileNameFor('CON.txt'), '_CON.txt.json');
    assert.equal(my.fileNameFor('aux.x.y'), '_aux.x.y.json');
    assert.equal(my.fileNameFor('Console'), 'Console.json');
    assert.equal(my.fileNameFor('.125 Galv'), '_.125 Galv.json');
    assert.equal(my.fileNameFor('..-..-evil'), '_..-..-evil.json');
    const dot = await my.save(dir, { ...rec, id: 'my_dot', name: '.125 Galv' });
    assert.ok((await my.list(dir)).items.some((it) => it.file === dot.file && it.record.id === 'my_dot'), 'a name starting with a dot is listed');
    assert.equal((await my.save(dir, { ...rec, id: 'my_dot', name: '.125 Galv' })).file, dot.file, 'and keeps its file');
    assert.equal(my.resolveFile(dir, dot.file), path.join(dir, dot.file), 'and can be deleted');
    // saves one at a time: new finishes with one name, saved together, each get a file of their own
    const many = await Promise.all([1, 2, 3, 4, 5].map((k) => my.save(dir, { ...rec, id: `my_m${k}`, name: 'Same name' })));
    assert.equal(new Set(many.map((m) => m.file)).size, 5, many.map((m) => m.file).join(', '));
    await assert.rejects(my.save(dir, { id: '__proto__/x', name: 'x' }), /record.id/);
    await assert.rejects(my.save(dir, { id: 'ok', name: ' ' }), /name/);
  } finally {
    fs.rmSync(path.dirname(path.dirname(dir)), { recursive: true, force: true });
  }
});
