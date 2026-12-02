// Scene lights (RENDER > SETUP > Scene Light, 0.113.0): the records, their colour temperature, the physical numbers each
// renderer takes, the undo words, and the render data the path tracer gets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLight, cleanLights, newLight, kelvinToHex, lightHex, physicalIntensity, viewportIntensity, lightsToRender, lightChange, nextLightName, UNITS_PER_LUX, LIGHT_KINDS } from '../src/render/lights.js';
import { toRenderPoint } from '../src/render/scene.js';
import { buildSceneData } from '../src/render/scene.js';
import { Doc } from '../src/doc/document.js';

const near = (a, b, tol = 1e-9, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m}${a} != ${b}`);

test('a light is cleaned: unknown kinds refused, every field in range, an aim on the light points down', () => {
  assert.equal(cleanLight({ kind: 'laser' }), null);
  assert.equal(cleanLight(null), null);
  const l = cleanLight({ kind: 'spot', at: [0, 0, 10], aim: [0, 0, 10], intensity: -5, angle: 400, falloff: 3, kelvin: 50, color: 'red', __proto__: { on: false } });
  assert.deepEqual(l.aim, [0, 0, 9]);
  assert.equal(l.intensity, 0);
  assert.equal(l.angle, 170);
  assert.equal(l.falloff, 1);
  assert.equal(l.kelvin, 1000);
  assert.equal(l.color, '#ffffff');
  assert.equal(l.on, true);
  for (const k of LIGHT_KINDS) assert.equal(newLight(k).kind, k);
  const list = cleanLights([{ kind: 'point', id: 'a' }, { kind: 'point', id: 'a' }, { kind: 'nope' }, 7]);
  assert.deepEqual(list.map((x) => x.id), ['a', 'a-2']);
  assert.equal(nextLightName([{ name: 'Point Light 1' }], 'point'), 'Point Light 2');
});

test('colour temperature: warm is orange, 6500 K is near white, cold is blue', () => {
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [r1, g1, b1] = rgb(kelvinToHex(2000));
  assert.ok(r1 === 255 && g1 < 160 && b1 < 60, kelvinToHex(2000));
  const [r6, g6, b6] = rgb(kelvinToHex(6500));
  assert.ok(r6 > 240 && g6 > 235 && b6 > 230, kelvinToHex(6500));
  const [r12, , b12] = rgb(kelvinToHex(12000));
  assert.ok(b12 === 255 && r12 < 210, kelvinToHex(12000));
  assert.equal(lightHex({ colorMode: 'kelvin', kelvin: 6500 }), kelvinToHex(6500));
  assert.equal(lightHex({ colorMode: 'color', color: '#123456' }), '#123456');
});

test('physical numbers: lumens to candela / nits, lux as it is; the viewport (inches) keeps the same light at the same distance', () => {
  const p = cleanLight({ kind: 'point', intensity: 4 * Math.PI * 1000 });
  near(physicalIntensity(p), 1000 * UNITS_PER_LUX, 1e-9, 'point: ');
  const s = cleanLight({ kind: 'spot', intensity: Math.PI * 1000 });
  near(physicalIntensity(s), 1000 * UNITS_PER_LUX, 1e-9, 'spot: ');
  const a = cleanLight({ kind: 'area', intensity: Math.PI * 100, width: 1 / 0.0254, height: 1 / 0.0254 });
  near(physicalIntensity(a), 100 * UNITS_PER_LUX, 1e-9, 'area (1 m2): ');
  const d = cleanLight({ kind: 'directional', intensity: 500 });
  near(physicalIntensity(d), 500 * UNITS_PER_LUX, 1e-12, 'directional: ');
  // E = I / d2: 1 m in metres vs 39.37 in inches gives the same illuminance
  near(viewportIntensity(p) / (1 / 0.0254) ** 2, physicalIntensity(p) / 1, 1e-9, 'same light at 1 m: ');
  near(viewportIntensity(d), physicalIntensity(d), 1e-12, 'lux does not depend on the unit: ');
});

test('render data: lights that shine, in the render frame (metres, Y up), into the scene data as copies', () => {
  const lights = [cleanLight({ kind: 'spot', id: 's', at: [0, 0, 100], aim: [0, 0, 0], angle: 60 }), cleanLight({ kind: 'point', id: 'off', on: false })];
  const r = lightsToRender(lights, toRenderPoint);
  assert.equal(r.length, 1);
  near(r[0].position[1], 2.54, 1e-12, 'up is Y: ');
  near(r[0].angle, Math.PI / 6, 1e-12, 'the half cone: ');
  const data = buildSceneData({ items: [], lights: r });
  assert.deepEqual(data.lights, r);
  assert.notEqual(data.lights[0], r[0]);
});

test('undo words: add, delete, turn on / off, edit; nothing changed is no step', () => {
  const a = cleanLight({ kind: 'point', id: 'x', name: 'Bulb' });
  assert.equal(lightChange(null, a), 'Add Bulb');
  assert.equal(lightChange(a, null), 'Delete Bulb');
  assert.equal(lightChange(a, { ...a, on: false }), 'Turn off Bulb');
  assert.equal(lightChange(a, { ...a, intensity: 10 }), 'Edit Bulb');
  assert.equal(lightChange(a, { ...a }), null);
});

test('saved with the design and read back; a design without lights opens as before', () => {
  const doc = new Doc();
  doc.data.lights = [cleanLight({ kind: 'area', id: 'p', name: 'Panel', width: 48 })];
  const back = Doc.parse(doc.serialize());
  assert.deepEqual(cleanLights(back.data.lights), cleanLights(doc.data.lights));
  const plain = Doc.parse(new Doc().serialize());
  assert.equal(plain.data.lights, undefined);
  assert.deepEqual(cleanLights(plain.data.lights), []);
});
