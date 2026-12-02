// SIMULATION from the model: the kernel's frame members (engine frameMembers) through the section properties and the
// frame solver - a cantilever HSS against PL³/3EI, and a wide flange turned 90° bending about its weak axis.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { handlers } from '../src/kernel/engine.js';
import { createLibrary, sectionProfile, sectionLabel, weightPerFoot } from '../src/frames/sections.js';
import { analysisSection, outlineProps } from '../src/sim/sections.js';
import { buildFrameModel, nearestJoint } from '../src/sim/model.js';
import { solveFrame } from '../src/sim/frame.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const LIB = createLibrary(JSON.parse(fs.readFileSync('src/frames/aisc-shapes.json', 'utf8')));
const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg} ${a} vs ${b}`);
const STEEL = { E: 29e6, G: 11.2e6 };
const FIX = ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'];

function section(name) {
  const rec = LIB.get(name);
  const p = sectionProfile(rec);
  return { outer: p.outer, holes: p.holes, label: sectionLabel(rec), name: rec.name, family: rec.family, wpf: weightPerFoot(rec), depth: rec.depth, width: rec.width, anchors: p.anchors };
}
async function members(features) {
  handlers.truncate({ from: 0 });
  for (let i = 0; i < features.length; i++) {
    const r = await handlers.evalFeature({ index: i, feature: features[i] });
    assert.notEqual(r.status, 'error', r.message);
  }
  return handlers.frameMembers({ index: features.length - 1 }).members;
}
/** The solver's lines from the kernel's members: the sketch line, the section's up, the placed outline. */
const lines = (ms) => ms.map((m) => {
  const sec = analysisSection(LIB.get(m.name), { outer: m.outer, holes: m.holes });
  return { id: m.bodyId, a: m.a, b: m.b, up: m.y, sec: { A: sec.A, Iy: sec.Iy, Iz: sec.Iz, J: sec.J }, mat: STEEL, _sec: sec };
});

test('a cantilever HSS from the model: the kernel gives its line and outline, the tip drops PL³/3EI', async () => {
  const L = 60, P = 500;
  const ms = await members([{ id: 'fr', type: 'frame', segments: [{ a: [0, 0, 0], b: [L, 0, 0], up: [0, 0, 1] }], section: section('HSS3X3X3/16'), place: { anchor: [0, 0] } }]);
  assert.equal(ms.length, 1);
  assert.deepEqual(ms[0].a, [0, 0, 0]); assert.deepEqual(ms[0].b, [L, 0, 0]);
  const ls = lines(ms);
  const m = buildFrameModel(ls);
  const r = solveFrame({ ...m, supports: [{ node: nearestJoint(m, [0, 0, 0]).id, fix: FIX }], loads: [{ node: nearestJoint(m, [L, 0, 0]).id, F: [0, 0, -P] }] });
  assert.ok(r.ok, r.error);
  const I = ls[0]._sec.Iy;
  near(r.nodes.get(nearestJoint(m, [L, 0, 0]).id).disp[2], (-P * L ** 3) / (3 * STEEL.E * I), 1e-9, 'tip');
  // the outline's own I: the square tube's, the same both ways
  near(ls[0]._sec.Iy, ls[0]._sec.Iz, 1e-9);
});

test('a wide flange turned 90°: a vertical load bends it about its weak axis', async () => {
  const L = 120, P = 1000;
  const run = async (rotation) => {
    const ms = await members([{ id: 'fr', type: 'frame', segments: [{ a: [0, 0, 0], b: [L, 0, 0], up: [0, 0, 1] }], section: section('W8X31'), place: { anchor: [0, 0], rotation } }]);
    const ls = lines(ms);
    const m = buildFrameModel(ls);
    const r = solveFrame({ ...m, supports: [{ node: nearestJoint(m, [0, 0, 0]).id, fix: FIX }], loads: [{ node: nearestJoint(m, [L, 0, 0]).id, F: [0, 0, -P] }] });
    assert.ok(r.ok, r.error);
    return { dz: r.nodes.get(nearestJoint(m, [L, 0, 0]).id).disp[2], sec: ls[0]._sec };
  };
  const up = await run(0), turned = await run(90);
  const p = outlineProps(sectionProfile(LIB.get('W8X31')).outer, []);
  near(up.sec.Iy, p.Ixx, 1e-9, 'standing: strong axis');
  near(turned.sec.Iy, p.Iyy, 1e-6, 'turned: weak axis');
  near(turned.dz / up.dz, p.Ixx / p.Iyy, 1e-6, 'it drops by the ratio of the two');
});
