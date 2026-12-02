// 0.17.0 Display Settings: the appearance library and its defaults (src/render/appearances.js), the presets and
// effects (src/render/display.js), the six environments (src/render/envgen.js RECIPES), the ground shadow's softness
// (src/view/groundShadow.js) and the ambient occlusion's depth (src/view/realistic.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { APPEARANCES, APPEARANCE_CATEGORIES, appearanceById, appearanceIdFor, materialRecord, libraryProblems } from '../src/render/appearances.js';
import { GRAPHICS_PRESETS, EFFECTS, EFFECT_KEYS, QUALITY_EFFECTS, DISPLAY_ENVIRONMENTS } from '../src/render/display.js';
import { RECIPES, generateNormalized, irradiance, pixelDir, recipeDir } from '../src/render/envgen.js';
import { MATERIALS } from '../src/parts/materials.js';
import { PART_MATERIALS } from '../src/parts/catalog.js';
import { shadowSoftness, blurSteps } from '../src/view/groundShadow.js';
import { aoThickness, AO_RADIUS, neutralToneMap, beforeNeutral, backdropClear } from '../src/view/realistic.js';

const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
/** Mean luminance of an environment within `half` degrees of a direction (what a satin finish mirrors there). */
function coneLum(img, dir, half) {
  const { width: w, height: h, data } = img, cmin = Math.cos(half * Math.PI / 180);
  let s = 0, n = 0;
  for (let j = 0; j < h; j++) {
    const wt = Math.cos(((j + 0.5) / h - 0.5) * Math.PI);
    for (let i = 0; i < w; i++) {
      const d = pixelDir(i, j, w, h);
      if (d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2] < cmin) continue;
      const o = (j * w + i) * 4;
      s += lum([data[o], data[o + 1], data[o + 2]]) * wt; n += wt;
    }
  }
  return s / n;
}

test('the appearance library is sound and every default names one of its entries', () => {
  assert.deepEqual(libraryProblems(), []);
  assert.ok(APPEARANCES.length >= 40, `about 60 finishes (${APPEARANCES.length})`);
  for (const a of APPEARANCES) assert.ok(APPEARANCE_CATEGORIES.some((c) => c.join('/') === a.category.join('/')), a.id);
  // a broken library is caught: a default that names nothing, a colour that is not a colour
  const bad = { categories: [['Metal']], appearances: [{ id: 'x', name: 'X', source: 's', category: ['Metal'], color: 'grey', metalness: 1, roughness: 2 }], defaults: { physical: { a: 'nope' }, part: {}, kind: {}, partWords: [] } };
  const p = libraryProblems(bad);
  assert.ok(p.some((s) => /colour grey/.test(s)) && p.some((s) => /roughness 2/.test(s)) && p.some((s) => /nope/.test(s)), p.join('; '));
});

test('each of the 28 physical materials and each library part material brings its own finish', () => {
  assert.equal(MATERIALS.length, 28); // 0.118.0: plain Steel, Steel zinc plated
  for (const m of MATERIALS) {
    const id = appearanceIdFor({ materialId: m.id });
    assert.ok(appearanceById(id), `${m.id} -> ${id}`);
  }
  for (const k of Object.keys(PART_MATERIALS)) assert.ok(appearanceById(appearanceIdFor({ kind: 'part', part: { material: k } })), k);
  // what a shop expects to see
  assert.equal(appearanceIdFor({ materialId: 'st_galv' }), 'metal.galvanized.regular');
  assert.equal(appearanceIdFor({ materialId: 'ss304' }), 'metal.stainless.2b');
  assert.equal(appearanceIdFor({ materialId: 'st_a36' }), 'metal.steel.hot-rolled');
  assert.equal(appearanceIdFor({ materialId: 'al6061' }), 'metal.aluminum.mill');
  assert.match(appearanceIdFor({ materialId: 'acetal' }), /^plastic\./);
});

test('a body without a physical material shows its kind\'s finish; a McMaster-Carr part reads its material words', () => {
  assert.equal(appearanceIdFor({ kind: 'sheet' }), 'metal.galvanized.regular');
  assert.equal(appearanceIdFor({ kind: 'duct' }), 'metal.galvanized.regular');
  assert.equal(appearanceIdFor({ kind: 'frame' }), 'metal.steel.hot-rolled');
  assert.equal(appearanceIdFor({ kind: 'solid' }), appearanceIdFor({ kind: 'body' }), 'an unlisted kind is a plain body');
  assert.equal(appearanceIdFor({}), appearanceIdFor({ kind: 'body' }));
  // the physical material wins over the part and the kind
  assert.equal(appearanceIdFor({ materialId: 'ss316', kind: 'frame', part: { material: 'steel_zinc' } }), 'metal.stainless.2b');
  assert.equal(appearanceIdFor({ kind: 'part', part: { family: 'mcmaster', matLabel: '18-8 Stainless Steel' } }), 'metal.stainless.2b');
  assert.equal(appearanceIdFor({ kind: 'part', part: { family: 'mcmaster', matLabel: 'Black-Oxide Alloy Steel' } }), 'metal.steel.black-oxide');
  assert.equal(appearanceIdFor({ kind: 'part', part: { family: 'mcmaster', descText: 'Zinc-Plated Steel Hex Head Screw' } }), 'metal.plated.zinc-clear');
  // a frame member shows its section's metal: T-slot is anodized aluminum (the BOM says Aluminum), strut galvanized
  assert.equal(appearanceIdFor({ kind: 'frame', frameFamily: 'TSLOT' }), 'metal.aluminum.anodized-clear');
  assert.equal(appearanceIdFor({ kind: 'frame', frameFamily: 'strut' }), 'metal.galvanized.minimized');
  assert.equal(appearanceIdFor({ kind: 'frame', frameFamily: 'HSS' }), 'metal.steel.hot-rolled');
  assert.equal(appearanceIdFor({ materialId: 'al6061', kind: 'frame', frameFamily: 'HSS' }), 'metal.aluminum.mill', 'a physical material still wins');
  // names inherited from Object are no keys of the defaults
  for (const k of ['constructor', 'toString', '__proto__']) {
    assert.equal(appearanceIdFor({ materialId: k }), appearanceIdFor({}));
    assert.equal(appearanceIdFor({ kind: k }), appearanceIdFor({}));
    assert.equal(appearanceIdFor({ kind: 'frame', frameFamily: k }), 'metal.steel.hot-rolled');
    assert.equal(appearanceIdFor({ kind: 'part', part: { material: k } }), appearanceIdFor({ kind: 'part' }));
  }
});

test('an appearance becomes a material record; lengths are scaled to the target\'s units', () => {
  const glass = APPEARANCES.find((a) => a.transmission > 0 && a.thickness !== undefined);
  assert.ok(glass, 'a see-through finish with a thickness');
  const r = materialRecord(glass, 0.0254);
  assert.equal(r.color, glass.color);
  assert.equal(r.transmission, glass.transmission);
  assert.ok(Math.abs(r.thickness - glass.thickness * 0.0254) < 1e-12);
  assert.equal(materialRecord(null), null);
  const steel = materialRecord(appearanceById('metal.steel.satin'));
  assert.deepEqual(Object.keys(steel).sort(), ['color', 'metalness', 'roughness']);
});

test('Graphics Preset and Effects: the words, the Quality preset\'s effects', () => {
  assert.deepEqual(GRAPHICS_PRESETS.map((g) => g.label), ['Performance', 'Quality', 'Custom']);
  for (const g of GRAPHICS_PRESETS) assert.match(g.tip, /^[A-Z].*\.$/, `${g.id}: a sentence`);
  assert.deepEqual(EFFECTS.map((e) => e.label), ['Environment Dome', 'Ground Shadow', 'Ambient Occlusion', 'Anti-Aliasing']);
  assert.deepEqual([...EFFECT_KEYS].sort(), Object.keys(QUALITY_EFFECTS).sort());
  // Quality shows the design on the program's own background (no dome) with the other three effects
  assert.deepEqual({ ...QUALITY_EFFECTS }, { environmentDome: false, groundShadow: true, ambientOcclusion: true, antiAliasing: true });
  assert.deepEqual(DISPLAY_ENVIRONMENTS.map((e) => e.label), ['Photo Booth', 'Grey Room', 'Dark Sky', 'Tranquility Blue', 'Infinity Pool', 'River Rubicon']);
});

test('every environment lights a face looking up equally, and shapes read: top, sides, underside', () => {
  for (const { id } of DISPLAY_ENVIRONMENTS) {
    const r = RECIPES[id];
    assert.ok(r && r.targetUp > 0 && r.dome > 0, `${id} has its recipe, brightness and dome`);
    const img = generateNormalized(r, 128, 64);
    const up = lum(irradiance(img, [0, 1, 0]));
    assert.ok(Math.abs(up - r.targetUp) / r.targetUp < 0.03, `${id}: up ${up.toFixed(2)} vs ${r.targetUp}`);
    const side = Math.max(...[[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map((n) => lum(irradiance(img, n))));
    const down = lum(irradiance(img, [0, -1, 0]));
    assert.ok(side < up * 0.97 && down < side, `${id}: up ${up.toFixed(2)} > sides ${side.toFixed(2)} > down ${down.toFixed(2)}`);
  }
});

test('the studio environments give metal something to mirror: bright softboxes overhead, a darker floor', () => {
  for (const id of ['photoBooth', 'greyRoom', 'darkSky']) {
    const img = generateNormalized(RECIPES[id], 128, 64);
    const over = coneLum(img, recipeDir(0, 60), 30), floor = coneLum(img, recipeDir(0, -35), 25);
    assert.ok(over > floor * 3, `${id}: a satin top mirrors ${over.toFixed(2)}, a side seen from above ${floor.toFixed(2)}`);
  }
  // a tall strip light reaches below the horizon, so side faces of a part catch a bright band (Photo Booth's key light)
  const pb = generateNormalized(RECIPES.photoBooth, 256, 128);
  assert.ok(coneLum(pb, recipeDir(-55, -15), 4) > coneLum(pb, recipeDir(-20, -15), 4) * 3, 'the key strip shows below the horizon');
  // the Photo Booth's backdrop reads white behind the design when the dome is on
  const wall = coneLum(pb, recipeDir(90, 15), 3) * RECIPES.photoBooth.dome;
  assert.ok(wall > 0.7, `Photo Booth's wall in the dome ${wall.toFixed(2)}`);
});

test('the ground shadow is tight under a flat plate and wide under a tall part, bounded by the narrower side', () => {
  const plate = shadowSoftness({ x: 48, y: 24, z: 0.06 }), box = shadowSoftness({ x: 12, y: 12, z: 12 });
  assert.ok(Math.abs(plate - 0.03 * 24) < 1e-9, `a sheet gets the least softness (${plate})`);
  assert.ok(Math.abs(box - 0.25 * 0.35 * 12) < 1e-9, `a cube: from its height, up to its width (${box})`);
  let last = 0;
  for (const z of [0.5, 1, 2, 3, 4]) { const s = shadowSoftness({ x: 20, y: 10, z }); assert.ok(s >= last, `taller is softer (z ${z})`); last = s; }
  for (const s of [{ x: 20, y: 10, z: 200 }, { x: 2, y: 2, z: 60 }]) assert.ok(shadowSoftness(s) <= 0.25 * Math.min(s.x, s.y) + 1e-9);
  // a 40 ft duct run a foot square shades like a foot cube, not like forty feet
  assert.ok(Math.abs(shadowSoftness({ x: 480, y: 12, z: 12 }) - box) < 1e-9);
});

test('the blur passes add up to the softness asked for, in steps no wider than 6 texels', () => {
  for (const [sigma, texel] of [[2.5, 0.06], [0.3, 0.01], [3, 1.4], [40, 0.05]]) {
    const steps = blurSteps(sigma, texel);
    assert.ok(steps.length >= 1 && steps.length <= 12);
    for (const s of steps) assert.ok(s > 0 && s <= 6 * texel + 1e-12, `a step of ${s} with texel ${texel}`);
    const got = Math.sqrt(steps.reduce((a, s) => a + (2.6 * s) ** 2, 0));
    if (steps.length < 12) assert.ok(Math.abs(got - sigma) < 1e-9, `${got} vs ${sigma}`);
    else assert.ok(got <= sigma + 1e-9, 'a huge softness is capped by the pass count');
  }
  assert.deepEqual(blurSteps(0, 0.05), []);
});

test('ambient occlusion reaches the same depth on screen whatever the design\'s size', () => {
  const persp = new THREE.PerspectiveCamera(30, 1.5, 0.01, 1e4);
  persp.position.set(0, -100, 0);
  const t = aoThickness(persp, new THREE.Vector3(0, 0, 0), 800);
  const perPx = 2 * 100 * Math.tan(15 * Math.PI / 180) / 800;
  assert.ok(Math.abs(t - 2 * AO_RADIUS * 100 * perPx) < 1e-9);
  persp.position.set(0, -1000, 0);
  assert.ok(Math.abs(aoThickness(persp, new THREE.Vector3(), 800) - 10 * t) < 1e-9, 'ten times as far: ten times as deep');
  const ortho = new THREE.OrthographicCamera(-30, 30, 20, -20, -1e4, 1e4);
  ortho.zoom = 2;
  assert.ok(Math.abs(aoThickness(ortho, new THREE.Vector3(), 400) - 2 * AO_RADIUS * 100 * (40 / 2 / 400)) < 1e-9);
});

test('a clear pane over nothing shows the view\'s background: the colour Neutral tone mapping turns into it', () => {
  const lin = (hex) => { const n = parseInt(hex.slice(1), 16); return [16, 8, 0].map((sh) => { const c = ((n >> sh) & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); };
  // the two themes' gradient middles: dark (where the offset for dark colours darkens) and light (where it compresses)
  for (const hex of ['#0f1520', '#e7ecf0', '#808080']) {
    const want = lin(hex), back = neutralToneMap(beforeNeutral(want));
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(back[i] - want[i]) < 1e-6, `${hex}: ${back[i]} vs ${want[i]}`);
  }
  assert.ok(neutralToneMap(lin('#e7ecf0'))[0] < lin('#e7ecf0')[0] - 0.01, 'without it the light background came out darker');
  assert.deepEqual(beforeNeutral([0, 0, 0]), [0, 0, 0]);
  assert.ok(beforeNeutral([1, 1, 1]).every((v) => v <= 4), 'white is out of reach: held at 4');
  // the light theme's background is made up for; the dark one is left as it is (the pane's reflection puts back what
  // tone mapping takes off there)
  assert.deepEqual(backdropClear(lin('#0f1520')), lin('#0f1520'));
  const light = backdropClear(lin('#e7ecf0'));
  assert.ok(light.every((v, i) => v > lin('#e7ecf0')[i]) && neutralToneMap(light).every((v, i) => Math.abs(v - lin('#e7ecf0')[i]) < 1e-6));
});

test('three.js still clears its transmission pass with the half-white the Quality look replaces', async () => {
  // RealisticLook.render swaps exactly this call (setClearColor(0xffffff, 0.5) on a see-through canvas) for the view's
  // background; a three.js upgrade that changes it would bring the grey slab behind clear glass back without a word
  const fs = await import('node:fs');
  const { createRequire } = await import('node:module');
  const file = createRequire(import.meta.url).resolve('three').replace(/three\.cjs$/, 'three.module.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.match(src, /if \( _currentClearAlpha < 1 \) _this\.setClearColor\( 0xffffff, 0\.5 \);/);
});
