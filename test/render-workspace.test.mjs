// 0.19.0 the RENDER workspace: Scene Settings' scene (src/render/sceneSettings.js: cleaning, undo words, light and
// exposure, the camera and the Aspect Ratio frame, the boxes and sliders, Capture Image's sizes), the Environment Library
// (src/render/environments.js), environment pictures from files (src/render/envfile.js: .hdr / .exr read, scaled,
// thumbnails), My Environments on disk (electron/myenvironments.cjs), RENDER's studio recipes (src/render/envgen.js) and
// the photos' manifest writer (tools/env-manifest.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { EXRExporter } from 'three/examples/jsm/exporters/EXRExporter.js';
import * as S from '../src/render/sceneSettings.js';
import { CATALOGUE, ENVIRONMENTS, ENV_GROUPS, availableEnvironments, builtinEnvironment, namedEnvironment, environmentByWords, environmentLabel, myEnvId, myEnvFile, myEnvLabel, myEnvLabels, missingRecipes } from '../src/render/environments.js';
import { safeName } from '../src/fab/package.js';
import { parsePx } from '../src/commands/captureImage.js';
import { envKind, readEnvironment, normalizeEnvironment, upIrradiance, thumbnail, halve, resample, writeHdr, MAX_ENV_WIDTH } from '../src/render/envfile.js';
import { RECIPES, generateNormalized, generateEnvironment, irradiance, recipeDir } from '../src/render/envgen.js';
import { encodePng, entryFor, SOURCES } from '../tools/env-manifest.mjs';

const require = createRequire(import.meta.url);
const myEnvs = require('../electron/myenvironments.cjs');
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const D = Math.PI / 180;

// ───────────────────────────── the scene ─────────────────────────────

test('a scene from anything: every field checked and kept in range, unknown keys dropped, missing ones from the base', () => {
  assert.deepEqual(S.cleanScene(null), { ...S.SCENE_DEFAULTS });
  assert.deepEqual(S.cleanScene({ nonsense: 1, __proto__: { brightness: 5 } }), { ...S.SCENE_DEFAULTS });
  const s = S.cleanScene({
    environment: 'softLight', brightness: 1e9, rotation: 7 * Math.PI / 2, background: 'environment', color: '#ABCDEF', ground: false,
    groundOffset: -2e6, camera: 'orthographic', focalLength: 1, exposure: 99, aspect: '4:5', aspectW: 0, aspectH: 'x',
  });
  assert.equal(s.environment, 'softLight');
  assert.equal(s.brightness, S.LIMITS.brightness[1]);
  assert.ok(Math.abs(s.rotation - -Math.PI / 2) < 1e-12, `7/2 pi wraps to -pi/2 (${s.rotation})`);
  // -180° and 180° stay as they are (a slider at either end keeps its end)
  assert.equal(S.cleanScene({ rotation: -Math.PI }).rotation, -Math.PI);
  assert.equal(S.cleanScene({ rotation: Math.PI }).rotation, Math.PI);
  assert.ok(Math.abs(S.wrapAngle(3 * Math.PI / 2) + Math.PI / 2) < 1e-12);
  // custom proportions within 1:10 .. 10:1: the longer side kept
  assert.deepEqual([S.cleanScene({ aspect: 'custom', aspectW: 10000, aspectH: 0.01 }).aspectW, S.cleanScene({ aspect: 'custom', aspectW: 10000, aspectH: 0.01 }).aspectH], [10000, 1000]);
  assert.deepEqual([S.cleanScene({ aspect: 'custom', aspectW: 1, aspectH: 50 }).aspectW, S.cleanScene({ aspect: 'custom', aspectW: 1, aspectH: 50 }).aspectH], [5, 50]);
  assert.equal(S.ASPECT_LIMIT, 10);
  assert.equal(s.color, '#abcdef');
  assert.equal(s.groundOffset, S.LIMITS.groundOffset[0]);
  assert.equal(s.focalLength, S.LIMITS.focalLength[0]);
  assert.equal(s.exposure, S.LIMITS.exposure[1]);
  assert.ok(Math.abs(s.aspectW - 0.9) < 1e-12, `the width clamped to 0.01, then brought to 1:10 of the height (${s.aspectW})`);
  assert.equal(s.aspectH, S.SCENE_DEFAULTS.aspectH);
  // what is not a value of its own keeps the base's
  const base = { ...S.SCENE_DEFAULTS, environment: 'gridLight', color: '#101010', camera: 'orthographic' };
  const t = S.cleanScene({ environment: '../evil', color: 'red', camera: 'fisheye', background: 'sky', aspect: '3:2', brightness: NaN }, base);
  assert.deepEqual([t.environment, t.color, t.camera, t.background, t.aspect, t.brightness], ['gridLight', '#101010', 'orthographic', 'color', 'viewport', 1000]);
  // environment ids: the library's, a file of My Environments; never a path or a prototype name
  for (const id of ['sharpHighlights', 'my:Garage.hdr', 'my:shop (2).exr']) assert.equal(S.cleanScene({ environment: id }).environment, id);
  for (const id of ['my:../x.hdr', 'my:a/b.hdr', 'my:x.png', '__proto__', '', 7, 'my:C:\\x.hdr']) assert.equal(S.cleanScene({ environment: id }).environment, S.SCENE_DEFAULTS.environment, String(id));
});

test('the undo words name what changed (one field) or say scene settings (several); nothing changed is no step', () => {
  const a = { ...S.SCENE_DEFAULTS };
  assert.deepEqual(S.sceneChanges(a, a), []);
  assert.deepEqual(S.sceneChanges(a, { ...a, brightness: 1000 + 1e-12 }), []);
  assert.deepEqual(S.sceneChanges(a, { ...a, exposure: 9, color: '#000000' }), ['color', 'exposure']);
  const words = { environment: 'Change environment', brightness: 'Change brightness', rotation: 'Change rotation', background: 'Change background', color: 'Change background color', ground: 'Change ground plane', groundOffset: 'Change ground offset', camera: 'Change camera', focalLength: 'Change focal length', exposure: 'Change exposure', aspect: 'Change aspect ratio', aspectW: 'Change aspect ratio', aspectH: 'Change aspect ratio' };
  for (const [k, w] of Object.entries(words)) assert.equal(S.changeLabel([k]), w);
  assert.equal(S.changeLabel(['aspect', 'aspectW', 'aspectH']), 'Change aspect ratio');
  assert.equal(S.changeLabel(['exposure', 'color']), 'Change scene settings');
});

test('light and exposure: 1000 lx at EV 8.6 draws as DESIGN\'s look; twice the lux doubles it, one EV more halves it', () => {
  const s = { ...S.SCENE_DEFAULTS };
  assert.equal(S.lightScale(s), 1);
  assert.equal(S.exposureScale(s), 1);
  assert.equal(S.lightScale({ ...s, brightness: 2000 }), 2);
  assert.equal(S.lightScale({ ...s, brightness: 0 }), 0);
  assert.ok(Math.abs(S.exposureScale({ ...s, exposure: 9.6 }) - 0.5) < 1e-12);
  assert.ok(Math.abs(S.exposureScale({ ...s, exposure: 6.6 }) - 4) < 1e-12);
});

test('the camera: a 35 mm lens\'s height, the frame spans it, the camera keeps the view the same size when the lens changes', () => {
  assert.ok(Math.abs(S.lensFov(50) - 26.99) < 0.01, `50 mm sees 27° tall (${S.lensFov(50)})`);
  assert.ok(Math.abs(S.lensFov(90) - 15.19) < 0.01);
  for (const f of [10, 35, 90, 300]) assert.ok(Math.abs(S.focalForFov(S.lensFov(f)) - f) < 1e-9);
  // Current Viewport: the canvas is the frame, its height is the lens's
  const vp = { ...S.SCENE_DEFAULTS, aspect: 'viewport' };
  assert.ok(Math.abs(S.cameraFov(vp, 1600, 900) - S.lensFov(90)) < 1e-9);
  assert.deepEqual(S.frameRect(1600, 900, S.aspectRatio(vp, 1600 / 900)), { x: 0, y: 0, w: 1600, h: 900 });
  // a wide frame on a tall canvas: the frame is shorter, the camera sees more above and below it
  const wide = { ...S.SCENE_DEFAULTS, aspect: '16:9' };
  const fr = S.frameRect(1000, 1000, S.aspectRatio(wide, 1));
  assert.deepEqual([fr.x, fr.w, Math.round(fr.h), Math.round(fr.y)], [0, 1000, 563, 219]);
  const fov = S.cameraFov(wide, 1000, 1000);
  assert.ok(fov > S.lensFov(90));
  assert.ok(Math.abs(Math.tan(fov * D / 2) * (fr.h / 1000) - Math.tan(S.lensFov(90) * D / 2)) < 1e-12, 'the frame\'s height spans the lens');
  // a tall frame on a wide canvas: as tall as the canvas, the lens as it is
  const tall = { ...S.SCENE_DEFAULTS, aspect: '4:5' };
  const ft = S.frameRect(1600, 900, S.aspectRatio(tall, 16 / 9));
  assert.deepEqual([Math.round(ft.w), ft.h, Math.round(ft.x)], [720, 900, 440]);
  assert.ok(Math.abs(S.cameraFov(tall, 1600, 900) - S.lensFov(90)) < 1e-9);
  // custom proportions; a bad ratio is the whole canvas
  assert.equal(S.aspectRatio({ ...S.SCENE_DEFAULTS, aspect: 'custom', aspectW: 3, aspectH: 2 }), 1.5);
  assert.deepEqual(S.frameRect(10, 20, NaN), { x: 0, y: 0, w: 10, h: 20 });
  // the camera's distance for the same size on screen when the field of view changes
  const d = S.keepFraming(100, 30, 15);
  assert.ok(Math.abs(d * Math.tan(7.5 * D) - 100 * Math.tan(15 * D)) < 1e-9);
});

test('the boxes read what people type, in their units; the sliders round to what the box shows and reach both ends', () => {
  assert.equal(S.parseBox('lux', '1500 lx'), 1500);
  assert.equal(S.parseBox('lux', ' 2.5e3 LUX '), 2500);
  assert.equal(S.parseBox('focal', '35mm'), 35);
  assert.equal(S.parseBox('ev', '-2.5 EV'), -2.5);
  assert.ok(Math.abs(S.parseBox('deg', '-90°') + Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(S.parseBox('deg', '45 deg') - Math.PI / 4) < 1e-12);
  assert.equal(S.parseBox('ratio', '2.35'), 2.35);
  for (const [k, t] of [['lux', 'bright'], ['focal', '35 in'], ['ev', ''], ['deg', '1/2'], ['ratio', '1:2']]) assert.equal(S.parseBox(k, t), null, `${k} "${t}"`);
  assert.equal(S.fmtLux(1000), '1000 lx');
  assert.equal(S.fmtLux(2.345), '2.35 lx');
  assert.equal(S.fmtFocal(90), '90 mm');
  assert.equal(S.fmtEV(8.6), '8.6 EV');
  assert.equal(S.fmtDeg(-Math.PI / 2), '-90°');
  for (const key of Object.keys(S.SLIDERS)) {
    assert.equal(S.toSlider(key, S.fromSlider(key, 0)), 0, `${key} low end`);
    assert.equal(S.toSlider(key, S.fromSlider(key, 1)), 1, `${key} high end`);
  }
  // 1000 lx and EV 8.6 sit where a person can find them again on the slider
  assert.equal(S.fromSlider('brightness', S.toSlider('brightness', 1000)), 1000);
  assert.equal(S.fromSlider('exposure', S.toSlider('exposure', 8.6)), 8.6);
  assert.equal(S.fromSlider('focalLength', S.toSlider('focalLength', 90)), 90);
  assert.equal(S.toSlider('brightness', 1), 0, 'below the slider: at its end');
  assert.equal(S.fromSlider('rotation', 0.5), 0);
  // the rotation slider's left end reads -180°, its right end 180° (both ends are the same turn)
  assert.equal(S.fmtDeg(S.wrapAngle(S.fromSlider('rotation', 0))), '-180°');
  assert.equal(S.fmtDeg(S.wrapAngle(S.fromSlider('rotation', 1))), '180°');
  // any angle typed is the same turn within -180°..180° (270° is -90°, 361° is 1°)
  for (const [deg, want] of [[270, -90], [-190, 170], [361, 1], [720, 0], [-180, -180]]) assert.ok(Math.abs(S.wrapAngle(deg * D) / D - want) < 1e-9, `${deg}°`);
});

test('Capture Image\'s sizes: the frame on screen, three widths (16:9 named as screens), Custom; one side gives the other', () => {
  const sizes = S.captureSizes(16 / 9, 1210, 681);
  assert.deepEqual(sizes.map((s) => s.label), ['Current View (1210 x 681)', '1280 x 720 (HD)', '1920 x 1080 (Full HD)', '3840 x 2160 (4K)', 'Custom']);
  assert.deepEqual(S.captureSizes(1, 500, 500).map((s) => s.label).slice(1, 4), ['1280 x 1280', '1920 x 1920', '3840 x 3840']);
  assert.deepEqual(S.captureFit(16 / 9, { w: 1920 }), { w: 1920, h: 1080 });
  assert.deepEqual(S.captureFit(16 / 9, { h: 1080 }), { w: 1920, h: 1080 });
  // never more than MAX_CAPTURE a side, never less than 16: the other side gives way
  assert.deepEqual(S.captureFit(0.25, { w: 4096 }), { w: 1024, h: 4096 });
  assert.deepEqual(S.captureFit(4, { h: 4096 }), { w: 4096, h: 1024 });
  // never more than MAX_CAPTURE a side, never less than MIN_CAPTURE, always in the frame's proportions
  assert.deepEqual(S.captureFit(16 / 9, { w: 1 }), { w: 28, h: 16 });
  assert.deepEqual(S.captureFit(16 / 9, { h: 3000 }), { w: 4096, h: 2304 });
  assert.deepEqual(S.captureFit(16 / 9, { h: 4096 }), { w: 4096, h: 2304 });
  assert.equal(S.MAX_CAPTURE, 4096);
  assert.equal(S.MIN_CAPTURE, 16);
  // the list names what will be saved: a 4:5 frame's 3840 wide is 3277 x 4096
  assert.deepEqual(S.captureSizes(4 / 5, 400, 500).map((s) => s.label).slice(1, 4), ['1280 x 1600', '1920 x 2400', '3277 x 4096']);
  // the Width / Height boxes read pixels as people write them ("1920 px"); a fraction is rounded, anything else refused
  for (const [t, v] of [['1920', 1920], ['1920 px', 1920], ['800PX', 800], [' 64 px ', 64], ['1920.7', 1921]]) assert.equal(parsePx(t), v, t);
  for (const t of ['1e3', 'abc', '', '-5', '12 mm', 'px']) assert.ok(Number.isNaN(parsePx(t)), t);
});

// ───────────────────────────── the Environment Library ─────────────────────────────

test('the library: unique ids and names, every recipe there, the groups known; photos only when this copy carries them', () => {
  assert.deepEqual(missingRecipes(), []);
  assert.equal(new Set(CATALOGUE.map((e) => e.id)).size, CATALOGUE.length);
  assert.equal(new Set(CATALOGUE.map((e) => e.label.toLowerCase())).size, CATALOGUE.length);
  for (const e of CATALOGUE) {
    assert.ok(ENV_GROUPS.some((g) => g.id === e.group && g.id !== 'my'), e.id);
    assert.ok(!!e.recipe !== !!e.file, `${e.id}: a recipe or a file`);
    assert.match(e.id, S.ENV_ID, e.id);
    if (e.file) assert.ok(SOURCES[e.file], `${e.file}: its source is known (tools/env-manifest.mjs)`);
  }
  assert.equal(CATALOGUE.filter((e) => e.file).length, 8, 'the 8 Poly Haven photos');
  // unbundled (the tests): the whole catalogue
  assert.equal(ENVIRONMENTS.length, CATALOGUE.length);
  // a copy without the photos offers the drawn ones only; a copy with two of them offers those two
  assert.deepEqual(availableEnvironments(new Set()).map((e) => e.id), CATALOGUE.filter((e) => e.recipe).map((e) => e.id));
  assert.deepEqual(availableEnvironments(new Set(['autoshop_01_1k.hdr', 'dresden_square_1k.hdr'])).filter((e) => e.file).map((e) => e.id), ['shopFloor', 'plaza']);
  // the default is drawn (every copy has it)
  assert.ok(builtinEnvironment(S.SCENE_DEFAULTS.environment)?.recipe);
});

test('environments by words: an id, a name in any case or spacing, a file of My Environments by its name', () => {
  const my = ['Garage.hdr', 'Shop Floor.exr', 'night (2).hdr'];
  assert.equal(environmentByWords('softLight', my), 'softLight');
  assert.equal(environmentByWords('SOFT light', my), 'softLight');
  assert.equal(environmentByWords('rimhighlights', my), 'rimHighlights');
  assert.equal(environmentByWords('Garage', my), 'my:Garage.hdr');
  assert.equal(environmentByWords('garage.HDR', my), 'my:Garage.hdr');
  assert.equal(environmentByWords('my:night (2).hdr', my), 'my:night (2).hdr');
  assert.equal(environmentByWords('Shop Floor', my), 'shopFloor', 'the library\'s comes first');
  assert.equal(environmentByWords('Shop Floor.exr', my), 'my:Shop Floor.exr');
  for (const w of ['', '   ', 'nowhere', null]) assert.equal(environmentByWords(w, my), null);
  assert.equal(myEnvFile(myEnvId('a b.exr')), 'a b.exr');
  assert.equal(myEnvLabel('Garage (2).hdr'), 'Garage (2)');
  assert.equal(myEnvFile('softLight'), null);
  assert.equal(environmentLabel('my:Garage.hdr'), 'Garage');
  assert.equal(environmentLabel('gridLight'), 'Grid Light');
  // a photo this copy does not carry still has its name (a design made on a copy with it)
  assert.equal(namedEnvironment('photoStudio').label, 'Photo Studio');
  assert.equal(environmentLabel('somethingElse'), 'somethingElse');
  // two files of one name (Pair.hdr, Pair.exr): the library shows their whole file names, so they are told apart
  assert.deepEqual([...myEnvLabels(['Pair.hdr', 'pair.exr', 'Garage.hdr'])], [['Pair.hdr', 'Pair.hdr'], ['pair.exr', 'pair.exr'], ['Garage.hdr', 'Garage']]);
  assert.equal(environmentByWords('pair.exr', ['Pair.hdr', 'pair.exr']), 'my:pair.exr');
  assert.equal(environmentByWords('Pair', ['Pair.hdr', 'pair.exr']), null, 'a bare name of two files names neither');
  // words written with spaces, dashes or underscores (the AI's "soft_light")
  for (const w of ['soft_light', 'soft-light', 'Soft  Light', 'SOFT_LIGHT']) assert.equal(environmentByWords(w, []), 'softLight', w);
});

test('a file name for Windows: no forbidden characters, no device name (CON, NUL, COM1), not too long', () => {
  assert.equal(safeName('Push Bar 3/8'), 'Push Bar 3-8');
  assert.equal(safeName('a<b>:c?'), 'a_b__c_');
  for (const [n, want] of [['CON', 'CON_'], ['nul', 'nul_'], ['COM1', 'COM1_'], ['lpt9.x', 'lpt9_.x'], ['Conveyor', 'Conveyor'], ['Console Rack', 'Console Rack']]) assert.equal(safeName(n), want, n);
  assert.equal(safeName('x'.repeat(300)).length, 120);
  assert.equal(safeName(' . ', 'Design'), 'Design');
});

// ───────────────────────────── pictures from files ─────────────────────────────

test('a Radiance .hdr and an OpenEXR .exr read back as written, row 0 straight down, and are told apart by their bytes', async () => {
  const img = generateNormalized(RECIPES.sharpHighlights, 256, 128);
  const hdr = writeHdr(img);
  assert.equal(envKind(hdr), 'hdr');
  const a = readEnvironment(hdr);
  assert.deepEqual([a.width, a.height, a.kind], [256, 128, 'hdr']);
  let worst = 0;
  for (let i = 0; i < img.data.length; i += 4) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(img.data[i + c] - a.data[i + c]) / Math.max(img.data[i + c], 1e-3));
  assert.ok(worst < 0.01, `RGBE keeps 1 % (${worst})`);
  const tex = new THREE.DataTexture(img.data, img.width, img.height, THREE.RGBAFormat, THREE.FloatType);
  const exr = await new EXRExporter().parse(tex, { type: THREE.FloatType, compression: 0 });
  assert.equal(envKind(exr), 'exr');
  const b = readEnvironment(exr);
  assert.deepEqual([b.width, b.height, b.kind], [256, 128, 'exr']);
  let worstE = 0;
  for (let i = 0; i < img.data.length; i += 4) for (let c = 0; c < 3; c++) worstE = Math.max(worstE, Math.abs(img.data[i + c] - b.data[i + c]));
  assert.ok(worstE < 1e-4, `float EXR is exact (${worstE})`);
  // the sky is up in both (the recipe's overhead light reads brighter above than below)
  for (const r of [a, b]) assert.ok(lum(irradiance(r, [0, 1, 0])) > lum(irradiance(r, [0, -1, 0])) * 3);
});

test('pictures that are not environments are refused in words', () => {
  const words = (bytes) => { try { readEnvironment(bytes); return null; } catch (e) { return e.message; } };
  assert.match(words(new Uint8Array(0)), /empty/);
  assert.match(words(new TextEncoder().encode('just text, not a picture')), /not a Radiance HDR \(\.hdr\) or OpenEXR \(\.exr\)/);
  assert.match(words(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])), /not a Radiance HDR/);
  assert.match(words(new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 99 +X 7\n')), /damaged|no pixels/);
  const small = generateEnvironment(RECIPES.softLight, 32, 16);
  assert.match(words(writeHdr(small)), /too small \(32 x 16/);
  const square = generateEnvironment(RECIPES.softLight, 128, 128);
  assert.match(words(writeHdr(square)), /not a panorama.*128 x 128/);
  assert.equal(envKind(new Uint8Array([0x76, 0x2f, 0x31, 0x01, 0])), 'exr');
  assert.equal(envKind(new TextEncoder().encode('#?RGBE\n')), 'hdr');
});

test('a picture is scaled so it lights a part as the drawn ones do, made smaller by halves, and drawn as a thumbnail', () => {
  const raw = generateEnvironment(RECIPES.photoBooth, 256, 128);
  for (let i = 0; i < raw.data.length; i += 4) { raw.data[i] *= 37; raw.data[i + 1] *= 37; raw.data[i + 2] *= 37; }
  const { image, scale } = normalizeEnvironment(raw, 3);
  assert.ok(Math.abs(upIrradiance(image) - 3) < 0.05, `up ${upIrradiance(image)}`);
  assert.ok(scale > 0.01 && scale < 0.1);
  assert.deepEqual(normalizeEnvironment({ width: 64, height: 32, data: new Float32Array(64 * 32 * 4) }).scale, 1, 'a black picture stays');
  const half = halve(image);
  assert.deepEqual([half.width, half.height], [128, 64]);
  assert.ok(Math.abs(upIrradiance(half) - 3) < 0.1);
  const r = resample(image, 64, 32);
  assert.deepEqual([r.width, r.height], [64, 32]);
  assert.equal(MAX_ENV_WIDTH, 4096);
  // the thumbnail: the front in the middle, the sky up (a bright disc in front, at the horizon, shows in the middle)
  const disc = generateEnvironment({ sky: { top: [0, 0, 0], horizon: [0, 0, 0], bottom: [0, 0, 0] }, lights: [{ shape: 'disc', azimuth: 0, elevation: 30, size: 20, radiance: [5, 5, 5], softness: 1 }] }, 256, 128);
  const t = thumbnail(disc, 192, 96, 1);
  assert.deepEqual([t.width, t.height, t.rgba.length], [192, 96, 192 * 96 * 4]);
  const at = (x, y) => t.rgba[(y * 192 + x) * 4];
  assert.ok(at(96, 32) > 200, `the disc above the middle (${at(96, 32)})`);
  assert.ok(at(96, 64) < 10 && at(0, 32) < 10 && at(150, 32) < 10, 'nothing elsewhere');
  assert.equal(t.rgba[3], 255);
});

// ───────────────────────────── RENDER's studio recipes ─────────────────────────────

test('RENDER\'s environments light a face looking up equally; nothing is pitch black or blinding where a part mirrors it', () => {
  for (const e of CATALOGUE.filter((x) => x.recipe)) {
    const r = RECIPES[e.recipe];
    assert.ok(r.targetUp > 0 && r.dome > 0, `${e.id}: brightness and dome`);
    const img = generateNormalized(r, 128, 64);
    const up = lum(irradiance(img, [0, 1, 0]));
    assert.ok(Math.abs(up - r.targetUp) / r.targetUp < 0.03, `${e.id}: up ${up.toFixed(2)} vs ${r.targetUp}`);
    const side = Math.max(...[[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map((n) => lum(irradiance(img, n))));
    assert.ok(side > 0.25 * up, `${e.id}: the sides are lit too (${side.toFixed(2)} of ${up.toFixed(2)})`);
    // the walls a satin face mirrors are never black, the strongest light never more than a part can show
    const k = r.targetUp / lum(irradiance(generateEnvironment(r, 128, 64), [0, 1, 0]));
    assert.ok(lum(r.sky.horizon) * k >= 0.08, `${e.id}: the horizon reads (${(lum(r.sky.horizon) * k).toFixed(3)})`);
    // (a studio's lamps; outdoors the sun is a small disc as bright as it is)
    const brightest = Math.max(...(r.lights || []).map((L) => lum(L.radiance))) * k;
    if (e.group === 'studio') assert.ok(brightest < 30, `${e.id}: the strongest light ${brightest.toFixed(1)}`);
  }
  // the warm and cool studios are tinted, mildly: a white part stays nearly white
  const tint = (id) => { const c = irradiance(generateNormalized(RECIPES[id], 128, 64), [0, 1, 0]); return c[0] / c[2]; };
  assert.ok(tint('warmLight') > 1.08 && tint('warmLight') < 1.3, `warm ${tint('warmLight').toFixed(3)}`);
  assert.ok(tint('coolLight') < 0.92 && tint('coolLight') > 0.78, `cool ${tint('coolLight').toFixed(3)}`);
  // Grid Light: panels all round the ceiling (a shiny top shows the grid from any side)
  const grid = generateNormalized(RECIPES.gridLight, 256, 128);
  const ceilingAt = (az) => lum(irradiance(grid, recipeDir(az, 60)));
  assert.ok(Math.max(...[0, 90, 180, -90].map(ceilingAt)) / Math.min(...[0, 90, 180, -90].map(ceilingAt)) < 1.25, 'even all round');
});

// ───────────────────────────── My Environments on disk ─────────────────────────────

test('My Environments: one file each, named after the picked file, never a name Windows refuses; read back; a missing folder is empty', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-envs-')), 'My Environments');
  assert.deepEqual(await myEnvs.list(dir), { folder: dir, items: [], problems: [] });
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const a = await myEnvs.add(dir, 'Garage.HDR', bytes);
  assert.deepEqual([a.file, a.folder], ['Garage.hdr', dir]);
  // the same name twice at once: two files, the second numbered
  const [b, c] = await Promise.all([myEnvs.add(dir, 'Garage.hdr', bytes), myEnvs.add(dir, 'garage.hdr', bytes)]);
  assert.deepEqual([b.file, c.file].sort(), ['Garage (2).hdr', 'garage (3).hdr']);
  assert.equal((await myEnvs.add(dir, 'night sky.exr', bytes)).file, 'night sky.exr');
  assert.equal((await myEnvs.add(dir, 'CON.hdr', bytes)).file, '_CON.hdr');
  assert.equal((await myEnvs.add(dir, 'a<b>:c?.hdr', bytes)).file, 'a-b--c-.hdr');
  assert.equal((await myEnvs.add(dir, '...', bytes)).file, 'Environment.hdr');
  assert.equal((await myEnvs.add(dir, `${'x'.repeat(300)}.hdr`, bytes)).file, `${'x'.repeat(100)}.hdr`);
  assert.equal(myEnvs.fileNameFor('photo.jpg'), 'photo.jpg.hdr');
  await assert.rejects(myEnvs.add(dir, 'empty.hdr', new Uint8Array(0)), /empty/);
  const l = await myEnvs.list(dir);
  assert.ok(l.items.every((it) => /\.(hdr|exr)$/.test(it.file) && it.size === 4));
  assert.equal(l.items.length, 8);
  assert.deepEqual([...await myEnvs.read(dir, 'Garage.hdr')], [1, 2, 3, 4]);
  // only a bare file name of the folder: no paths, no other kinds of file
  for (const bad of ['../x.hdr', 'a/b.hdr', 'a\\b.hdr', 'x.png', '.hidden.hdr', '', 'CON.hdr', 'nul.exr', 'COM1.hdr', 'lpt3.hdr']) assert.throws(() => myEnvs.resolveFile(dir, bad), /not a My Environments file name/, bad);
  // a file placed there by hand with a device's name is not listed (Windows cannot open it as a file)
  fs.writeFileSync(path.join(dir, 'aux.hdr'), Buffer.from([1]));
  assert.ok(!(await myEnvs.list(dir)).items.some((it) => it.file === 'aux.hdr'));
  // a picture anywhere on the PC (the AI tool's attach by path)
  const pick = path.join(path.dirname(dir), 'Sky.exr');
  fs.writeFileSync(pick, Buffer.from([9, 9]));
  assert.deepEqual(await myEnvs.readPicked(pick).then((r) => [r.name, [...r.bytes]]), ['Sky.exr', [9, 9]]);
  await assert.rejects(myEnvs.readPicked('Sky.exr'), /full path/);
  await assert.rejects(myEnvs.readPicked(path.join(path.dirname(dir), 'Sky.png')), /\.hdr or \.exr/);
  await assert.rejects(myEnvs.readPicked(path.join(path.dirname(dir), 'gone.hdr')), /there is no such file/);
  fs.rmSync(path.dirname(dir), { recursive: true, force: true });
});

// ───────────────────────────── the photos' manifest ─────────────────────────────

test('the manifest\'s thumbnails are real PNGs; a picture that is not Poly Haven\'s file is refused', () => {
  const t = thumbnail(generateNormalized(RECIPES.softLight, 256, 128));
  const png = encodePng(t);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.readUInt32BE(16), 192);
  assert.equal(png.readUInt32BE(20), 96);
  // the pixels come back out of the IDAT, each row after its filter byte
  const at = png.indexOf(Buffer.from('IDAT'));
  const raw = zlib.inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)));
  assert.equal(raw.length, (192 * 4 + 1) * 96);
  assert.deepEqual([...raw.subarray(1 + 4 * 50, 1 + 4 * 51)], [...t.rgba.subarray(4 * 50, 4 * 51)]);
  assert.throws(() => entryFor('studio_small_03_1k.hdr', writeHdr(generateEnvironment(RECIPES.softLight, 128, 64))), /not Poly Haven's file/);
  assert.throws(() => entryFor('other.hdr', new Uint8Array(4)), /not one of AlmostCAD's photos/);
});

test('the photos this repo carries match their manifest (sizes, SHA-256, sources, the library\'s ids)', { skip: !fs.existsSync(new URL('../assets/environments/manifest.json', import.meta.url)) && 'no photos in assets/environments' }, async () => {
  const crypto = await import('node:crypto');
  const dir = new URL('../assets/environments/', import.meta.url);
  const m = JSON.parse(fs.readFileSync(new URL('manifest.json', dir), 'utf8'));
  assert.ok(m.files.length > 0);
  for (const f of m.files) {
    const bytes = fs.readFileSync(new URL(f.file, dir));
    assert.equal(bytes.length, f.bytes, f.file);
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), f.sha256, f.file);
    assert.equal(f.license, 'CC0-1.0');
    assert.equal(CATALOGUE.find((e) => e.file === f.file)?.id, f.id);
    assert.match(f.thumb, /^data:image\/png;base64,/);
  }
});
