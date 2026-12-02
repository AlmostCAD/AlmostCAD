// SHOP workspace: the generic machines (src/shop/models.js). Numbers, not "no throw": where the torch, punch, rolls
// and electrodes end up for a given state, that the frames the callers aim at are where the machines are, and that
// dispose() frees every geometry a machine made.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as shop from '../src/shop/models.js';
import { COLORS } from '../src/view/viewport.js';

const { MACHINES, machineDefaults, buildMachine } = shop;

const EPS = 1e-6;
const GEO = 1e-5;     // sizes read back from vertices: three keeps them as float32
const near = (a, b, eps = EPS, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`.trim());
const nearV = (v, w, eps = EPS, msg = '') => assert.ok(v.distanceTo(new THREE.Vector3(...w)) <= eps, `${msg} ${v.toArray()} vs ${w}`.trim());
const worldOf = (obj) => { obj.updateWorldMatrix(true, false); return obj.getWorldPosition(new THREE.Vector3()); };
const meshesOf = (group) => { const out = []; group.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };
const boxOf = (obj) => { obj.updateWorldMatrix(true, true); return new THREE.Box3().setFromObject(obj); };
const TYPES = MACHINES.map((m) => m.type);

// every machine of the catalog, built once with its default sizes
const built = new Map(TYPES.map((t) => [t, null]));
const get = (t) => { if (!built.get(t)) built.set(t, buildMachine(t)); return built.get(t); };

test('the catalog lists the twelve machines in shop words, in order, each with its default sizes', () => {
  assert.deepEqual(MACHINES.map((m) => [m.type, m.label, m.group]), [
    ['plasma', 'Plasma table', 'cut'], ['laser', 'Laser table', 'cut'], ['shear', 'Shear', 'cut'],
    ['brake', 'Press brake', 'form'], ['tdc', 'TDC machine', 'form'], ['pittsburgh', 'Pittsburgh machine', 'form'],
    ['edger', 'Edger', 'form'], ['beader', 'Beader', 'form'], ['rolls', 'Rolls', 'form'],
    ['weldTable', 'Welding table', 'join'], ['spotWelder', 'Spot welder', 'join'], ['pinSpotter', 'Pin spotter', 'join'],
  ]);
  assert.deepEqual(machineDefaults('plasma'), { bedX: 120, bedY: 60, tableZ: 30, cutHeight: 0.0625 });
  assert.deepEqual(machineDefaults('laser'), { bedX: 240, bedY: 60, tableZ: 34, coilDia: 48, coilWidth: 60 });
  assert.deepEqual(machineDefaults('brake'), { length: 144, tons: 120, dieV: 0.5, dieTop: 38, open: 6 });
  assert.deepEqual(machineDefaults('shear'), { length: 120, bedZ: 34 });
  assert.deepEqual(machineDefaults('tdc'), { length: 168, stations: 14, passZ: 36, passY: -6 });
  assert.deepEqual(machineDefaults('pittsburgh'), { length: 110, stations: 11, passZ: 36, passY: -6 });
  assert.deepEqual(machineDefaults('edger'), { length: 66, stations: 6, passZ: 36, passY: -6 });
  assert.deepEqual(machineDefaults('beader'), { length: 60, stations: 2, passZ: 36, passY: 0, throat: 24 });
  assert.deepEqual(machineDefaults('rolls'), { rollLength: 48, topDia: 3, bottomDia: 3, backDia: 2.5, pinchZ: 36 });
  assert.deepEqual(machineDefaults('weldTable'), { topX: 72, topY: 40, topZ: 35 });
  assert.deepEqual(machineDefaults('spotWelder'), { throat: 18, tipZ: 38 });
  assert.deepEqual(machineDefaults('pinSpotter'), { tableX: 60, tableY: 48, tableZ: 34 });
  for (const m of MACHINES) assert.deepEqual({ ...m.defaults }, machineDefaults(m.type));
  // a copy: changing it does not change the catalog
  const d = machineDefaults('plasma'); d.bedX = 1;
  assert.equal(machineDefaults('plasma').bedX, 120);
  assert.throws(() => machineDefaults('lathe'), /Unknown machine type/);
  assert.throws(() => buildMachine('lathe'), /Unknown machine type/);
});

test('plasma: the torch tip goes to the G-code point on the slat tops, plus the cut height and the lift', () => {
  const m = buildMachine('plasma');
  assert.equal(m.type, 'plasma');
  assert.equal(m.label, 'Plasma table');
  assert.equal(m.group.name, 'plasma');
  assert.deepEqual(m.params, { bedX: 120, bedY: 60, tableZ: 30, cutHeight: 0.0625 });
  const [ox, oy, oz] = m.frames.work.origin;
  near(ox, -60); near(oy, -30); near(oz, 30);       // the bed's -x/-y corner, on the slat tops
  assert.deepEqual(m.frames.work.x, [1, 0, 0]);
  assert.deepEqual(m.frames.work.y, [0, 1, 0]);
  // the machine stands somewhere in the shop, turned: the numbers hold in world space
  m.group.position.set(300, -120, 0);
  m.group.rotation.z = 0.7;
  m.set({ x: 10, y: 20, z: 0 });
  m.group.updateMatrixWorld(true);
  const want = m.group.localToWorld(new THREE.Vector3(ox + 10, oy + 20, oz + 0.0625));
  nearV(worldOf(m.parts.tip), want.toArray(), EPS, 'tip');
  // the same in the model's own space
  m.group.position.set(0, 0, 0); m.group.rotation.z = 0;
  m.set({ x: 33.5, y: 7.25, z: 2 });
  nearV(worldOf(m.parts.tip), [ox + 33.5, oy + 7.25, oz + 0.0625 + 2], EPS, 'tip lifted');
  // the gantry and the carriage follow: the beam is 9" behind the torch, the carriage sits under the torch axis
  near(m.parts.gantry.position.x, ox + 33.5 - 9);
  near(m.parts.carriage.position.x, ox + 33.5);
  near(m.parts.carriage.position.y, oy + 7.25);
  // the corners of the bed
  m.set({ x: 0, y: 0, z: 0 });
  nearV(worldOf(m.parts.tip), [-60, -30, 30.0625]);
  m.set({ x: 120, y: 60 });
  nearV(worldOf(m.parts.tip), [60, 30, 30.0625]);
  // the arc shows only while cutting
  assert.equal(m.parts.arc.visible, false);
  m.set({ torch: true });
  assert.equal(m.parts.arc.visible, true);
  assert.equal(m.state.torch, true);
  assert.equal(m.state.x, 120);                       // set() merges: what is not named stays
  m.set({ torch: false });
  assert.equal(m.parts.arc.visible, false);
  // the cut height param moves the tip
  const m2 = buildMachine('plasma', { bedX: 96, bedY: 48, tableZ: 28, cutHeight: 0.125 });
  m2.set({ x: 1, y: 2, z: 0 });
  nearV(worldOf(m2.parts.tip), [-48 + 1, -24 + 2, 28 + 0.125]);
  assert.deepEqual(m2.frames.work.origin, [-48, -24, 28]);
});

test('laser: the head tip goes to the G-code point on the slat tops; the beam shows only while cutting', () => {
  const m = buildMachine('laser');
  const [ox, oy, oz] = m.frames.work.origin;
  near(ox, -120); near(oy, -30); near(oz, 34);
  m.group.position.set(-80, 140, 0);
  m.group.rotation.z = -1.1;
  m.set({ x: 10, y: 20, z: 0 });
  m.group.updateMatrixWorld(true);
  const want = m.group.localToWorld(new THREE.Vector3(ox + 10, oy + 20, oz));
  nearV(worldOf(m.parts.tip), want.toArray(), EPS, 'head tip');
  m.group.position.set(0, 0, 0); m.group.rotation.z = 0;
  m.set({ x: 240, y: 60, z: 3 });
  nearV(worldOf(m.parts.tip), [120, 30, 37]);
  near(m.parts.gantry.position.x, 120 - 8);
  assert.equal(m.parts.beam.visible, false);
  m.set({ beam: true });
  assert.equal(m.parts.beam.visible, true);
});

test('laser: the coil turns with coilAngle, the feed rolls turn against each other, the strip runs from the feeder to its leading edge', () => {
  const m = buildMachine('laser');
  const { coil, mandrel, feedRolls, strip } = m.parts;
  assert.equal(coil.rotation.y, 0);
  // a mark on the coil face goes round the mandrel axis
  const mark = coil.children[0];
  const centre = worldOf(coil);
  const at0 = worldOf(mark).sub(centre);
  m.set({ coilAngle: 0.5 });
  near(coil.rotation.y, 0.5);
  near(mandrel.rotation.y, 0.5);
  const at1 = worldOf(mark).sub(centre);
  near(at1.length(), at0.length(), 1e-9, 'radius');
  near(at1.y, at0.y, 1e-9, 'the mark stays on its face');
  near(Math.atan2(-(at1.z), at1.x) - Math.atan2(-(at0.z), at0.x), 0.5, 1e-9, 'turn');
  // the coil sits on the mandrel at the -x end, beyond the feeder
  assert.ok(centre.x < m.frames.feed.xIn - 100);
  near(coil.geometry.parameters.radiusTop, 24);
  near(coil.geometry.parameters.height, 60);
  // rolls: the ones under the strip and the ones over it turn in opposite senses
  m.set({ rollAngle: 0.3 });
  const turns = feedRolls.children.map((r) => r.rotation.y);
  assert.equal(turns.length, 9);
  assert.ok(turns.every((a) => Math.abs(Math.abs(a) - 0.3) < EPS));
  assert.ok(turns.some((a) => a > 0) && turns.some((a) => a < 0));
  // the strip: flat at feed.z, its leading edge on xIn + stripX, still joined to the feeder
  const edge = () => { strip.updateWorldMatrix(true, false); const b = boxOf(strip); return b; };
  near(m.frames.feed.z, 34);
  near(m.frames.feed.xIn, -120);
  near(edge().max.x, -120, 1e-6, 'leading edge at xIn');
  const backAt0 = edge().min.x;
  m.set({ stripX: 75 });
  near(edge().max.x, -120 + 75, 1e-6, 'advanced');
  near(edge().min.x, backAt0, 1e-6, 'back end stays in the feeder');
  near(edge().min.z, 34, 1e-6);
  near(edge().max.z - edge().min.z, 0.0625, 1e-6);
  near(edge().max.y - edge().min.y, 60, 1e-6);
  m.set({ stripX: 9999 });
  near(edge().max.x, 120, 1e-6, 'it can not go past the bed');
  m.set({ stripX: -5 });
  near(edge().max.x, -120, 1e-6);
});

test('brake: the punch tip sits at the die top with ram 0 and rises by the ram value; the ram is open by default', () => {
  const m = buildMachine('brake');
  assert.deepEqual(m.params, { length: 144, tons: 120, dieV: 0.5, dieTop: 38, open: 6 });
  assert.equal(m.state.ram, 6);
  nearV(worldOf(m.parts.punchTip), [0, 0, 38 + 6]);              // fully open: 6" over the die top
  m.set({ ram: 0 });
  nearV(worldOf(m.parts.punchTip), [0, 0, 38]);                  // the die top level, on the V centre line
  m.set({ ram: 4 });
  nearV(worldOf(m.parts.punchTip), [0, 0, 42]);
  m.set({ ram: -0.25 });
  nearV(worldOf(m.parts.punchTip), [0, 0, 37.75]);
  assert.deepEqual(m.frames.die.axis, [0, 0, 38]);
  // somewhere else in the shop, turned
  m.group.position.set(250, 90, 0); m.group.rotation.z = Math.PI / 2;
  m.set({ ram: 4 });
  m.group.updateMatrixWorld(true);
  nearV(worldOf(m.parts.punchTip), m.group.localToWorld(new THREE.Vector3(0, 0, 42)).toArray());
  // a different die height moves everything with it
  const m2 = buildMachine('brake', { dieTop: 40, open: 8 });
  nearV(worldOf(m2.parts.punchTip), [0, 0, 48]);
  m2.set({ ram: 0 });
  nearV(worldOf(m2.parts.punchTip), [0, 0, 40]);
  assert.deepEqual(m2.frames.die.axis, [0, 0, 40]);
});

test('brake: the punch is a pointed blade over the V die, both on the same centre line', () => {
  const m = buildMachine('brake');
  m.set({ ram: 0 });
  m.group.updateMatrixWorld(true);
  const punchBox = boxOf(m.parts.punch), dieBox = boxOf(m.parts.die);
  near(punchBox.min.z, 38, 1e-9, 'punch bottom at the die top');
  near(dieBox.max.z, 38, 1e-9, 'die top');
  near((punchBox.min.x + punchBox.max.x) / 2, 0, 1e-9);
  near((dieBox.min.x + dieBox.max.x) / 2, 0, 1e-9);
  near(dieBox.max.x - dieBox.min.x, 144, 1e-9, 'the die is the brake length');
  // the lowest vertices of the punch are one line on y = 0 (a point seen from the end), the die has a V in it
  const pos = m.parts.punch.geometry.attributes.position;
  let lowest = Infinity;
  for (let i = 0; i < pos.count; i++) lowest = Math.min(lowest, pos.getZ(i));
  const ys = new Set();
  for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getZ(i) - lowest) < 1e-9) ys.add(Math.round(pos.getY(i) * 1e6));
  assert.deepEqual([...ys], [0]);
  const dpos = m.parts.die.geometry.attributes.position;
  let vLow = Infinity;
  for (let i = 0; i < dpos.count; i++) if (Math.abs(dpos.getY(i)) < 1e-9) vLow = Math.min(vLow, dpos.getZ(i));
  // a 1/2" V at 88 degrees is 0.259" deep, its lowest point on y = 0
  assert.ok(Math.abs((38 - vLow) - 0.25 / Math.tan((44 * Math.PI) / 180)) < 1e-5, `V depth ${38 - vLow}`);   // float32 vertices
  // the V opening is dieV wide on the die top
  const widths = [];
  for (let i = 0; i < dpos.count; i++) if (Math.abs(dpos.getZ(i) - 38) < 1e-9 && Math.abs(dpos.getY(i)) < 1) widths.push(Math.abs(dpos.getY(i)));
  near(Math.max(...widths), 0.25, 1e-9, 'half of the V opening');
  // the lower tooling stack: die on its holder on the bed, nothing over the die but the punch
  const holder = boxOf(m.parts.dieHolder), bed = boxOf(m.parts.bed);
  near(holder.max.z, dieBox.min.z, 1e-9);
  assert.ok(bed.max.z <= holder.min.z + 1e-9);
});

test('brake: the back gauge fingers face the die at y = bgY and lift with bgZ', () => {
  const m = buildMachine('brake');
  const fingers = m.parts.fingers.children;
  assert.equal(fingers.length, 2);
  const faceOf = (f) => { m.group.updateMatrixWorld(true); return boxOf(f); };
  for (const bg of [6, 12.5, 30, 2.5]) {
    m.set({ bgY: bg });
    for (const f of fingers) near(faceOf(f).min.y, bg, 1e-9, `finger face at ${bg}`);
  }
  assert.equal(m.state.bgY, 2.5);
  const z0 = faceOf(fingers[0]).min.z;
  m.set({ bgZ: 3 });
  for (const f of fingers) near(faceOf(f).min.z, z0 + 3, 1e-9);
  assert.equal(m.state.bgY, 2.5, 'bgY stays when only bgZ is set');
  assert.equal(m.state.ram, 6, 'ram stays when only the back gauge is set');
  // the two fingers stand on both sides of the middle, the stop faces at the height of the die top
  const [a, b] = fingers.map(faceOf);
  assert.ok(a.max.x < 0 && b.min.x > 0);
  m.set({ bgZ: 0 });
  assert.ok(faceOf(fingers[0]).min.z < 38 && faceOf(fingers[0]).max.z > 38);
  // a back gauge: the whole gauge moves, its beam stays behind the fingers
  const beam = m.parts.backgauge.getObjectByName('bgBeam');
  assert.ok(boxOf(beam).min.y >= faceOf(fingers[0]).min.y);
});

test('brake: frames name the die line, the housings inner faces and the throat; the housings are C shapes open to the operator', () => {
  const m = buildMachine('brake');
  assert.deepEqual(m.frames.die, { axis: [0, 0, 38], length: 144, V: 0.5 });
  const inner = m.frames.sideFrames.inner;
  assert.ok(inner >= 72 && inner <= 76, `inner ${inner}`);
  const l = boxOf(m.parts.housingLeft), r = boxOf(m.parts.housingRight);
  near(l.max.x, -inner, 1e-9); near(r.min.x, inner, 1e-9);
  assert.ok(r.max.x - r.min.x >= 8);
  // the back of the C is the throat behind the die axis, the C is open toward -y: no housing material in the
  // throat window in front of the back (checked on the profile vertices)
  const throat = m.frames.throat;
  assert.ok(throat >= 16 && throat <= 40);
  near(throat, 24, 1e-9, '120 ton throat');
  const pos = m.parts.housingRight.geometry.attributes.position;
  const window = new Set();
  for (let i = 0; i < pos.count; i++) if (pos.getZ(i) > 20 && pos.getZ(i) < 60 && pos.getY(i) > -1) window.add(Math.round(pos.getY(i) * 1e4) / 1e4);
  assert.ok([...window].every((y) => y >= throat - 1e-9), `the C opening is clear in front of y = ${throat}: ${[...window]}`);
  assert.ok(r.max.y > throat && r.min.y < 0, 'the jaws reach in front of the die axis');
  // the housings are taller than the open ram and the lower jaws carry the bed
  assert.ok(r.max.z > 38 + 6 + 24.5);
  // the ram runs between the housings; the punch is shorter than the die
  const ramBox = boxOf(m.parts.ramBeam), punch = boxOf(m.parts.punch);
  assert.ok(ramBox.max.x <= inner + 1e-9 && ramBox.min.x >= -inner - 1e-9);
  assert.ok(punch.max.x - punch.min.x <= 144);
  // more tons, bigger housings
  const big = buildMachine('brake', { tons: 300 });
  assert.ok(big.frames.throat > throat);
  assert.ok(boxOf(big.parts.housingRight).max.x - boxOf(big.parts.housingRight).min.x > r.max.x - r.min.x);
});

test('brake: collisionMeshes lists what a bent part must not hit, all inside the model group', () => {
  const m = buildMachine('brake');
  const list = shop.collisionMeshes(m);
  const names = list.map((o) => o.name);
  for (const n of ['punch', 'ramBeam', 'die', 'dieHolder', 'bed', 'housingLeft', 'housingRight', 'finger0', 'finger1']) assert.ok(names.includes(n), `${n} is listed`);
  for (const o of list) {
    assert.ok(o.isMesh, `${o.name} is a mesh`);
    let up = o; while (up.parent) up = up.parent;
    assert.equal(up, m.group, `${o.name} hangs on the model group`);
  }
  assert.equal(new Set(list).size, list.length);
  assert.ok(list.includes(m.parts.punch) && list.includes(m.parts.die) && list.includes(m.parts.bed));
  // it is a fresh array: changing it does not change the machine
  list.length = 0;
  assert.ok(shop.collisionMeshes(m).length >= 9);
  assert.deepEqual(shop.collisionMeshes(buildMachine('plasma')), []);
  // the ram's meshes move with it, the die's do not (the caller updates the matrices)
  m.set({ ram: 0 });
  m.group.updateMatrixWorld(true);
  const dieTop = boxOf(m.parts.die).max.z;
  m.set({ ram: 5 });
  m.group.updateMatrixWorld(true);
  near(boxOf(m.parts.die).max.z, dieTop, 1e-9);
  near(boxOf(m.parts.punch).min.z, 38 + 5, 1e-9);
});

test('shear: the blade comes down raked onto the bed, the hold-downs clamp, the stops sit at bgY behind the cut line', () => {
  const m = buildMachine('shear');
  assert.deepEqual(m.params, { length: 120, bedZ: 34 });
  assert.equal(m.frames.blade.z, 34);
  assert.equal(m.frames.blade.y, 0);
  const rise = m.frames.blade.rise;
  near(rise, 120 * Math.sin(Math.PI / 180), 1e-9);          // a 1 degree rake along the 10 ft edge: about 2 1/16"
  const edge = (x) => { m.group.updateMatrixWorld(true); return m.parts.blade.localToWorld(new THREE.Vector3(x, 1, 0)); };
  // up: the low (-x) end of the cutting edge stands 5" over the bed, the +x end higher by the rake
  m.set({ blade: 0 });
  near(edge(-60).z, 39, 1e-9); near(edge(60).z, 39 + rise, 1e-9);
  assert.ok(edge(-60).z < edge(60).z, 'raked: one end lower');
  // the cut starts at the low end; through: even the high end of the edge is just under the bed top
  m.set({ blade: 0.5 });
  assert.ok(edge(-60).z < 39 && edge(-60).z > 34 - rise);
  m.set({ blade: 1 });
  near(edge(60).z, 34 - 0.25, 1e-9);
  near(edge(-60).z, 34 - 0.25 - rise, 1e-9);
  m.set({ blade: 7 });                                    // past the end of the stroke it stays at the end
  near(edge(60).z, 34 - 0.25, 1e-9);
  m.set({ blade: -1 });
  near(edge(-60).z, 39, 1e-9);
  // the blades pass each other on the cut line: the lower one's rear face is y = 0, the upper one's front face is at it
  const lower = boxOf(m.parts.lowerBlade);
  near(lower.max.y, 0, 1e-9); near(lower.max.z, 34, 1e-9);
  near(lower.max.x - lower.min.x, 120, 1e-9);
  const bar = boxOf(m.parts.blade.getObjectByName('bladeBar'));
  assert.ok(bar.min.y >= 0 && bar.min.y < 0.2);
  assert.ok(bar.max.x - bar.min.x >= 119.9);
  // hold-downs: feet 3.5" over the bed when up, on it when clamped
  const feet = m.parts.holdDowns.children.filter((o) => o.name.startsWith('holdFoot'));
  assert.ok(feet.length >= 8);
  m.set({ hold: 0 }); m.group.updateMatrixWorld(true);
  for (const f of feet) near(boxOf(f).min.z, 34 + 3.5, 1e-9);
  m.set({ hold: 1 }); m.group.updateMatrixWorld(true);
  for (const f of feet) near(boxOf(f).min.z, 34, 1e-9);
  m.set({ hold: 0.5 }); m.group.updateMatrixWorld(true);
  near(boxOf(feet[0]).min.z, 34 + 1.75, 1e-9);
  // the feet are in front of the cut line (the kept side), the stops behind it
  for (const f of feet) assert.ok(boxOf(f).max.y < 0);
  const stops = m.parts.backgauge.children.filter((o) => o.name.startsWith('stop'));
  assert.equal(stops.length, 2);
  assert.equal(m.state.bgY, 12);
  for (const s of stops) near(boxOf(s).min.y, 12, 1e-9, 'stop face at the default');
  m.set({ bgY: 30.5 }); m.group.updateMatrixWorld(true);
  for (const s of stops) near(boxOf(s).min.y, 30.5, 1e-9);
  assert.equal(m.state.blade, -1, 'set() keeps the other state');
  // the table the sheet lies on is the bed top = bedZ
  assert.equal(boxOf(m.group.getObjectByName('bed')).max.z, 34);
  const m2 = buildMachine('shear', { length: 72, bedZ: 36 });
  assert.equal(m2.frames.blade.z, 36);
  assert.equal(boxOf(m2.group.getObjectByName('bed')).max.z, 36);
});

test('roll formers: the stations are sorted, inside the pass from entry to exit, and there are as many as asked', () => {
  const want = { tdc: [168, 14, 56], pittsburgh: [110, 11, 22], edger: [66, 6, 12], beader: [60, 2, 4] };
  for (const [type, [length, stations, rollCount]] of Object.entries(want)) {
    const m = buildMachine(type);
    const pass = m.frames.pass;
    assert.equal(pass.z, 36, `${type} pass z`);
    assert.equal(pass.y, type === 'beader' ? 0 : -6, `${type} pass y`);
    near(pass.xIn, -length / 2); near(pass.xOut, length / 2);
    assert.equal(pass.stations.length, stations, `${type} stations`);
    assert.deepEqual([...pass.stations], [...pass.stations].sort((a, b) => a - b));
    for (let i = 1; i < stations; i++) assert.ok(pass.stations[i] > pass.stations[i - 1], `${type} strictly increasing`);
    for (const x of pass.stations) assert.ok(x >= pass.xIn && x <= pass.xOut, `${type} station ${x} in the pass`);
    assert.equal(m.parts.rolls.children.length, rollCount, `${type} rolls`);
    assert.equal(m.parts.stands.children.length, stations);
    // the entry table is at the -x end at the pass height, the sheet's body lies on it toward the operator (-y)
    const table = boxOf(m.parts.entryTable.getObjectByName('tableTop'));
    near(table.max.x, pass.xIn, GEO); near(table.max.z, 36, GEO); near(table.min.x, pass.xIn - 40, GEO);
    assert.ok(table.min.y < pass.y - 20 && table.max.y > pass.y, `${type} table reaches the operator side`);
    // a machine of its own size
    const own = buildMachine(type, { length: length + 20, stations: stations + 1, passZ: 38, passY: pass.y - 1 });
    assert.equal(own.frames.pass.stations.length, stations + 1);
    near(own.frames.pass.xOut, (length + 20) / 2);
    assert.equal(own.frames.pass.z, 38);
    assert.equal(own.frames.pass.y, pass.y - 1);
  }
});

test('roll formers: every pair of rolls touches on the pass line and turns so the sheet goes +x; rolls turn about y', () => {
  for (const type of ['tdc', 'pittsburgh', 'edger', 'beader']) {
    const m = buildMachine(type);
    const pass = m.frames.pass;
    for (const r of m.parts.rolls.children) {
      const rad = r.geometry.parameters.radiusTop;
      const lower = r.userData.dir > 0;
      near(lower ? r.position.z + rad : r.position.z - rad, pass.z, 1e-9, `${type} ${r.name} touches the pass line`);
    }
    // the first row is on the pass line y
    const first = m.parts.rolls.children[0];
    near(first.position.y, pass.y, 1e-9);
    // spin: the line of contact of a lower roll goes +x, of an upper roll goes +x too (the sheet between them)
    m.group.updateMatrixWorld(true);
    const contact = (r) => r.localToWorld(new THREE.Vector3(0, 0, r.userData.dir > 0 ? r.geometry.parameters.radiusTop : -r.geometry.parameters.radiusTop));
    const before = m.parts.rolls.children.map(contact);
    m.set({ rollAngle: 0.1 });
    m.group.updateMatrixWorld(true);
    m.parts.rolls.children.forEach((r, i) => {
      near(Math.abs(r.rotation.y), 0.1, 1e-12);
      assert.equal(r.rotation.x, 0); assert.equal(r.rotation.z, 0);
      assert.ok(contact(r).x - before[i].x > 0, `${type} ${r.name} carries the sheet to +x`);
    });
    const dirs = new Set(m.parts.rolls.children.map((r) => Math.sign(r.rotation.y)));
    assert.deepEqual([...dirs].sort(), [-1, 1]);
    assert.equal(m.state.rollAngle, 0.1);
  }
});

test('roll formers: what makes each one different (two rows on the TDC, male over female on the beader), the cabinet and the top plate', () => {
  const tdc = buildMachine('tdc'), pitt = buildMachine('pittsburgh');
  const rows = (m) => new Set(m.parts.rolls.children.map((r) => r.position.y)).size;
  assert.equal(rows(tdc), 2);
  assert.equal(rows(pitt), 1);
  assert.ok(Math.abs([...new Set(tdc.parts.rolls.children.map((r) => r.position.y))].reduce((a, b) => Math.abs(a - b)) - 8) < 1e-9);
  const bead = buildMachine('beader');
  const names = bead.parts.rolls.children.map((r) => r.children.map((c) => c.name).join(' ')).join(' ');
  assert.match(names, /Bead/);
  assert.match(names, /Groove/);
  const male = bead.parts.rolls.children.find((r) => r.userData.dir < 0), female = bead.parts.rolls.children.find((r) => r.userData.dir > 0);
  assert.ok(male.position.z > female.position.z, 'male wheel over the female');
  near(male.position.x, female.position.x, 1e-12, 'one pair of wheels per station');
  for (const m of [tdc, pitt, bead]) {
    const plate = boxOf(m.parts.topPlate), cab = boxOf(m.parts.cabinet);
    near(cab.max.z, plate.min.z, GEO);
    const lowest = Math.min(...m.parts.rolls.children.map((r) => boxOf(r).min.z));
    assert.ok(plate.max.z < lowest, 'the rolls clear the top plate');
    assert.ok(boxOf(m.parts.stands).max.z > 36, 'the stands carry the upper shafts');
    assert.ok(boxOf(m.parts.motor).max.y > boxOf(m.parts.cabinet).max.y, 'the motor box is behind the cabinet');
    assert.ok(m.parts.stopButton.name === 'stopButton' && boxOf(m.parts.stopButton).min.y < boxOf(m.parts.cabinet).min.y + 1e-9);
  }
});

test('rolls: the top and bottom roll pinch at x = 0 on the sheet plane, the back roll goes where it is told', () => {
  const m = buildMachine('rolls');
  assert.deepEqual(m.params, { rollLength: 48, topDia: 3, bottomDia: 3, backDia: 2.5, pinchZ: 36 });
  assert.deepEqual(m.frames.pinch, { x: 0, z: 36, rollLength: 48 });
  const { top, bottom, back } = m.parts;
  near(top.position.x, 0); near(bottom.position.x, 0);
  near(top.position.z - top.geometry.parameters.radiusTop, 36, 1e-9, 'top roll bottom on the sheet');
  near(bottom.position.z + bottom.geometry.parameters.radiusTop, 36, 1e-9, 'bottom roll top on the sheet');
  near(top.geometry.parameters.height, 48); near(back.geometry.parameters.height, 48);
  near(back.geometry.parameters.radiusTop, 1.25);
  nearV(worldOf(back), [3.5, 0, 37.2]);                    // the default state
  m.set({ back: { x: 3, z: 40 } });
  nearV(worldOf(back), [3, 0, 40]);
  m.set({ back: { x: 5 } });                                  // one coordinate: the other stays
  nearV(worldOf(back), [5, 0, 40]);
  assert.deepEqual({ ...m.state.back }, { x: 5, z: 40 });
  m.group.position.set(40, 200, 0); m.group.rotation.z = 2;
  m.set({ back: { x: -2.25, z: 33.5 } });
  m.group.updateMatrixWorld(true);
  nearV(worldOf(back), m.group.localToWorld(new THREE.Vector3(-2.25, 0, 33.5)).toArray());
  // the rolls turn about y, the sheet goes +x between the top and bottom roll
  m.group.position.set(0, 0, 0); m.group.rotation.z = 0;
  m.group.updateMatrixWorld(true);
  m.set({ rollAngle: 0.25 });
  near(bottom.rotation.y, 0.25); near(top.rotation.y, -0.25); near(back.rotation.y, -0.25);
  // other roll sizes: a bigger top roll lifts its centre so it still touches the sheet plane
  const big = buildMachine('rolls', { topDia: 5, bottomDia: 4, backDia: 3, rollLength: 60, pinchZ: 40 });
  near(big.parts.top.position.z, 42.5); near(big.parts.bottom.position.z, 38);
  assert.deepEqual(big.frames.pinch, { x: 0, z: 40, rollLength: 60 });
  nearV(worldOf(big.parts.back), [3.5, 0, 41.2]);
  // housings at both ends of the rolls, a motor box and a foot switch
  const hf = boxOf(m.parts.housingFront), hb = boxOf(m.parts.housingBack);
  assert.ok(hf.max.y < -24 && hb.min.y > 24);
  assert.ok(boxOf(m.parts.motor).min.y >= hb.max.y - 1e-9);
  assert.ok(boxOf(m.parts.footSwitch).max.y < hf.min.y);
});

test('weldTable: the gun tip goes where it is told, the arc shows while welding, the cable follows from the welder to the handle', () => {
  const m = buildMachine('weldTable');
  assert.deepEqual(m.params, { topX: 72, topY: 40, topZ: 35 });
  assert.deepEqual(m.frames.top, { z: 35, x0: -36, x1: 36, y0: -20, y1: 20 });
  m.set({ gun: [10, -5, 40], arc: true });
  nearV(worldOf(m.parts.gun), [10, -5, 40]);
  assert.equal(m.parts.arc.visible, true);
  nearV(worldOf(m.parts.arc), [10, -5, 40.1], 1e-9);              // the glow is at the tip
  m.set({ arc: false });
  assert.equal(m.parts.arc.visible, false);
  nearV(worldOf(m.parts.gun), [10, -5, 40], EPS, 'set() keeps the gun when only the arc is set');
  // anywhere in model space, also when the model stands turned in the shop
  m.group.position.set(-150, 80, 0); m.group.rotation.z = 0.4;
  m.set({ gun: [-30, 12.5, 35.5] });
  m.group.updateMatrixWorld(true);
  nearV(worldOf(m.parts.gun), m.group.localToWorld(new THREE.Vector3(-30, 12.5, 35.5)).toArray());
  m.group.position.set(0, 0, 0); m.group.rotation.z = 0; m.group.updateMatrixWorld(true);

  // the cable is one chain from the welder's port to the end of the handle, resting on the table where it crosses it
  const segs = m.parts.cable.children;
  assert.ok(segs.length >= 10);
  const ends = (s) => [s.localToWorld(new THREE.Vector3(0, -0.5, 0)), s.localToWorld(new THREE.Vector3(0, 0.5, 0))];
  for (const gunAt of [[-30, 12.5, 35.5], [20, -18, 45], [0, 0, 39]]) {
    m.set({ gun: gunAt });
    m.group.updateMatrixWorld(true);
    const port = m.parts.welder.localToWorld(new THREE.Vector3(-11.6 - 0.7, 0, 28));
    nearV(ends(segs[0])[0], port.toArray(), 1e-6, 'cable starts at the welder');
    const handle = m.parts.gun.getObjectByName('gunBody').localToWorld(new THREE.Vector3(0, 0, 10.5));
    nearV(ends(segs[segs.length - 1])[1], handle.toArray(), 1e-6, 'cable ends at the handle');
    for (let i = 1; i < segs.length; i++) nearV(ends(segs[i])[0], ends(segs[i - 1])[1].toArray(), 1e-6, 'chain');
    for (const s of segs) for (const e of ends(s)) {
      if (e.x > -36 && e.x < 36 && e.y > -20 && e.y < 20) assert.ok(e.z >= 35.4, `cable above the table: ${e.z}`);
    }
  }
  // the handle is on the operator's side of the tip: the gun leans toward -y, the way it is held
  const body = m.parts.gun.getObjectByName('gunBody');
  assert.ok(body.localToWorld(new THREE.Vector3(0, 0, 10)).y < worldOf(m.parts.gun).y);

  // the table: a plate with a hole grid, top face at topZ; the welder and its gas bottle beside it at +x
  const top = m.parts.top;
  near(boxOf(top).max.z, 35, GEO);
  assert.equal(top.geometry.parameters.shapes.holes.length, 17 * 9);
  near(boxOf(top).max.x, 36, GEO); near(boxOf(top).min.y, -20, GEO);
  const welder = boxOf(m.parts.welder);
  assert.ok(welder.min.x > 36 && welder.max.z > 55);
  const bottle = m.parts.welder.getObjectByName('bottle');
  assert.ok(boxOf(bottle).max.z > 45 && boxOf(bottle).min.z >= 8 - GEO);
  // sized: a smaller table has fewer holes and a table top at its own height
  const small = buildMachine('weldTable', { topX: 48, topY: 24, topZ: 33 });
  assert.equal(small.frames.top.z, 33);
  near(boxOf(small.parts.top).max.z, 33, GEO);
  assert.equal(small.parts.top.geometry.parameters.shapes.holes.length, 11 * 5);
});

test('spotWelder: the upper electrode comes down onto the lower one as close goes 0 to 1', () => {
  const m = buildMachine('spotWelder');
  assert.deepEqual(m.params, { throat: 18, tipZ: 38 });
  assert.deepEqual(m.frames.tip.at, [0, 0, 38]);
  nearV(worldOf(m.parts.lowerTip), m.frames.tip.at);
  nearV(worldOf(m.parts.upperTip), [0, 0, 43]);                 // open: 5" apart
  m.set({ close: 0.5 });
  nearV(worldOf(m.parts.upperTip), [0, 0, 40.5]);
  m.set({ close: 1 });
  assert.ok(worldOf(m.parts.upperTip).distanceTo(worldOf(m.parts.lowerTip)) < 0.01);
  nearV(worldOf(m.parts.upperTip), [0, 0, 38]);
  m.set({ close: 3 });
  nearV(worldOf(m.parts.upperTip), [0, 0, 38], EPS, 'it can not go past the lower tip');
  m.set({ close: -2 });
  nearV(worldOf(m.parts.upperTip), [0, 0, 43]);
  // the electrodes are the tooling that is really there: the lower tip is the top of its cone, the upper tip the bottom of its
  m.set({ close: 1 });
  near(boxOf(m.parts.lowerTip.parent.getObjectByName('lowerElectrode')).max.z, 38, GEO);
  near(boxOf(m.parts.upper.getObjectByName('upperElectrode')).min.z, 38, GEO);
  // the throat is the depth from the electrode axis to the column; the operator side is open
  near(boxOf(m.group.getObjectByName('column')).min.y, 18, GEO);
  assert.ok(boxOf(m.parts.upper).min.y < 0 && boxOf(m.parts.upper).max.y > -1 && boxOf(m.parts.upper).max.y < 18);
  assert.ok(boxOf(m.parts.pedal).max.y < 0, 'pedal on the operator side');
  const big = buildMachine('spotWelder', { throat: 30, tipZ: 40 });
  assert.deepEqual(big.frames.tip.at, [0, 0, 40]);
  near(boxOf(big.group.getObjectByName('column')).min.y, 30, GEO);
  big.set({ close: 1 });
  nearV(worldOf(big.parts.upperTip), [0, 0, 40]);
  big.group.position.set(60, -30, 0); big.group.rotation.z = Math.PI;
  big.group.updateMatrixWorld(true);
  assert.ok(worldOf(big.parts.upperTip).distanceTo(worldOf(big.parts.lowerTip)) < 0.01);
});

test('pinSpotter: the head goes over the table point and down onto the panel; the swing arm carries it there', () => {
  const m = buildMachine('pinSpotter');
  assert.deepEqual(m.params, { tableX: 60, tableY: 48, tableZ: 34 });
  assert.deepEqual(m.frames.table, { z: 34, x0: -30, x1: 30, y0: -24, y1: 24 });
  nearV(worldOf(m.parts.tip), [0, 0, 44]);                       // up: 10" over the panel
  m.set({ head: [10, -5], down: 0 });
  nearV(worldOf(m.parts.tip), [10, -5, 44]);
  m.set({ down: 0.5 });
  nearV(worldOf(m.parts.tip), [10, -5, 39]);
  m.set({ down: 1 });
  nearV(worldOf(m.parts.tip), [10, -5, 34]);
  assert.deepEqual(m.state.head, [10, -5], 'set() keeps the head when only down is set');
  m.set({ down: 9 });
  nearV(worldOf(m.parts.tip), [10, -5, 34]);
  nearV(worldOf(m.parts.head), [10, -5, 34]);
  // the end of the arm is over the head wherever it goes on the table, corners and middle included
  const link2 = m.parts.forearm.getObjectByName('link2');
  const l = link2.geometry.parameters.width;
  const pts = [[-30, -24], [30, -24], [-30, 24], [30, 24], [0, 0], [12.5, -7.25], [-22, 18], [29.5, 23.5]];
  for (const [x, y] of pts) {
    m.set({ head: [x, y], down: 0 });
    m.group.updateMatrixWorld(true);
    const end = m.parts.forearm.localToWorld(new THREE.Vector3(l, 0, 0));
    near(end.x, x, 1e-9, `arm end x at ${x},${y}`); near(end.y, y, 1e-9, `arm end y at ${x},${y}`);
    assert.ok(boxOf(link2).min.z > 34 + 10 + 14, 'the arm is overhead');
  }
  // the arm does not flip while the head crosses the table: its shoulder angle changes smoothly
  let last = null;
  for (let i = 0; i <= 80; i++) {
    m.set({ head: [-30 + (60 * i) / 80, 24 - (48 * i) / 80] });
    const a = m.parts.arm.rotation.z;
    if (last !== null) assert.ok(Math.abs(a - last) < 0.15, `shoulder jump ${last} -> ${a}`);
    last = a;
  }
  // the quill stays inside the carrier at both ends of the stroke
  for (const down of [0, 1]) {
    m.set({ down });
    const quill = boxOf(m.parts.head.getObjectByName('quill')), carrier = boxOf(m.parts.forearm.getObjectByName('carrier'));
    assert.ok(quill.max.z <= carrier.max.z && quill.max.z >= carrier.min.z, `quill ${quill.max.z} in carrier ${carrier.min.z}..${carrier.max.z}`);
  }
  assert.ok(boxOf(m.parts.pedal).max.y < -24, 'pedal on the operator side');
  const big = buildMachine('pinSpotter', { tableX: 96, tableY: 60, tableZ: 36 });
  assert.deepEqual(big.frames.table, { z: 36, x0: -48, x1: 48, y0: -30, y1: 30 });
  big.set({ head: [48, -30], down: 1 });
  nearV(worldOf(big.parts.tip), [48, -30, 36]);
  const l2 = big.parts.forearm.getObjectByName('link2').geometry.parameters.width;
  big.group.updateMatrixWorld(true);
  const end = big.parts.forearm.localToWorld(new THREE.Vector3(l2, 0, 0));
  near(end.x, 48, 1e-9); near(end.y, -30, 1e-9);
});

// ---------------------------------------------------------------- what every machine has
const REQUIRED_PARTS = {
  plasma: ['gantry', 'carriage', 'torch', 'tip', 'arc'],
  laser: ['gantry', 'head', 'tip', 'beam', 'coil', 'mandrel', 'feedRolls'],
  brake: ['ram', 'punch', 'punchTip', 'die', 'backgauge', 'fingers'],
  shear: ['blade', 'holdDowns', 'backgauge'],
  tdc: ['rolls'], pittsburgh: ['rolls'], edger: ['rolls'], beader: ['rolls'],
  rolls: ['top', 'bottom', 'back'],
  weldTable: ['gun', 'arc'],
  spotWelder: ['upper'],
  pinSpotter: ['arm', 'head'],
};
const DEFAULT_STATE = {
  plasma: { x: 0, y: 0, z: 0, torch: false },
  laser: { x: 0, y: 0, z: 0, beam: false, coilAngle: 0, rollAngle: 0, stripX: 0 },
  brake: { ram: 6, bgY: 6, bgZ: 0 },
  shear: { blade: 0, hold: 0, bgY: 12 },
  tdc: { rollAngle: 0 }, pittsburgh: { rollAngle: 0 }, edger: { rollAngle: 0 }, beader: { rollAngle: 0 },
  rolls: { rollAngle: 0, back: { x: 3.5, z: 37.2 } },
  weldTable: { gun: [0, 0, 39], arc: false },
  spotWelder: { close: 0 },
  pinSpotter: { head: [0, 0], down: 0 },
};
// the working area of each machine in its own coordinates: [x0, x1, y0, y1]
const WORK_AREA = {
  plasma: (m) => { const [x, y] = m.frames.work.origin; return [x, x + m.params.bedX, y, y + m.params.bedY]; },
  laser: (m) => { const [x, y] = m.frames.work.origin; return [x, x + m.params.bedX, y, y + m.params.bedY]; },
  brake: (m) => [-m.params.length / 2, m.params.length / 2, -2, 36],
  shear: (m) => [-m.params.length / 2, m.params.length / 2, -32, 28],    // the bed in front, the back gauge travel behind
  tdc: (m) => [m.frames.pass.xIn - 40, m.frames.pass.xOut, -34, 14], pittsburgh: (m) => [m.frames.pass.xIn - 40, m.frames.pass.xOut, -34, 14],
  edger: (m) => [m.frames.pass.xIn - 40, m.frames.pass.xOut, -34, 14], beader: (m) => [m.frames.pass.xIn - 40, m.frames.pass.xOut, -34, 14],
  rolls: (m) => [-3, 8, -m.params.rollLength / 2, m.params.rollLength / 2],
  weldTable: (m) => { const t = m.frames.top; return [t.x0, t.x1, t.y0, t.y1]; },
  spotWelder: () => [-3, 3, -3, 18],
  pinSpotter: (m) => { const t = m.frames.table; return [t.x0, t.x1, t.y0, t.y1]; },
};

test('every machine builds to the same shape: model fields, named parts, frames, footprint around its working area', () => {
  for (const { type, label, defaults } of MACHINES) {
    const m = get(type);
    assert.equal(m.type, type);
    assert.equal(m.label, label);
    assert.ok(m.group instanceof THREE.Group, `${type} group`);
    assert.equal(m.group.name, type);
    assert.deepEqual(m.params, defaults, `${type} params are the defaults`);
    assert.equal(typeof m.set, 'function'); assert.equal(typeof m.dispose, 'function');
    assert.ok(m.frames && typeof m.frames === 'object');
    for (const name of REQUIRED_PARTS[type]) {
      const part = m.parts[name];
      assert.ok(part instanceof THREE.Object3D, `${type}.parts.${name}`);
      assert.ok(part.name, `${type}.parts.${name} is named`);
      let up = part; while (up.parent) up = up.parent;
      assert.equal(up, m.group, `${type}.parts.${name} hangs on the model group`);
    }
    for (const [name, part] of Object.entries(m.parts)) assert.ok(part instanceof THREE.Object3D, `${type}.parts.${name} is an Object3D`);
    assert.deepEqual(JSON.parse(JSON.stringify(m.state)), DEFAULT_STATE[type], `${type} default state`);
    // footprint: a plan view rectangle around the working area
    const fp = m.footprint;
    assert.ok(fp.x1 > fp.x0 && fp.y1 > fp.y0, `${type} footprint is a rectangle`);
    const [x0, x1, y0, y1] = WORK_AREA[type](m);
    assert.ok(fp.x0 <= x0 + 1e-9 && fp.x1 >= x1 - 1e-9 && fp.y0 <= y0 + 1e-9 && fp.y1 >= y1 - 1e-9, `${type} footprint ${JSON.stringify(fp)} holds its working area ${[x0, x1, y0, y1]}`);
    // the footprint is the plan view of what is there, to the hundredth of an inch
    const bb = boxOf(m.group);
    const slack = type === 'pinSpotter' ? 40 : 0.011;                   // the swing arm reaches out further than it stands
    assert.ok(fp.x0 <= bb.min.x + 1e-9 && bb.min.x - fp.x0 < slack && fp.x1 >= bb.max.x - 1e-9 && fp.x1 - bb.max.x < slack, `${type} footprint x`);
    assert.ok(fp.y0 <= bb.min.y + 1e-9 && bb.min.y - fp.y0 < slack && fp.y1 >= bb.max.y - 1e-9 && fp.y1 - bb.max.y < slack, `${type} footprint y`);
    // the label point is above the machine, inside its footprint
    assert.equal(m.labelAt.length, 3);
    assert.ok(m.labelAt[2] > m.top, `${type} label above the machine`);
    assert.ok(m.labelAt[0] >= fp.x0 && m.labelAt[0] <= fp.x1 && m.labelAt[1] >= fp.y0 && m.labelAt[1] <= fp.y1);
  }
});

test('footprints: the plasma span is the bed or more, the laser span holds the bed and the whole decoil line', () => {
  const pl = get('plasma');
  assert.ok(pl.footprint.x1 - pl.footprint.x0 >= 120);
  assert.ok(pl.footprint.y1 - pl.footprint.y0 >= 60);
  const bigPlasma = buildMachine('plasma', { bedX: 180, bedY: 72 });
  assert.ok(bigPlasma.footprint.x1 - bigPlasma.footprint.x0 >= 180 && bigPlasma.footprint.y1 - bigPlasma.footprint.y0 >= 72);
  const la = get('laser');
  assert.ok(la.footprint.x1 - la.footprint.x0 >= 240 + 48 + 46, 'bed + coil + feeder at least');
  const coil = boxOf(la.parts.coil);
  assert.ok(la.footprint.x0 <= coil.min.x && la.footprint.x1 >= -120 + 240, 'from the coil to the end of the bed');
  assert.ok(la.footprint.y0 <= coil.min.y && la.footprint.y1 >= coil.max.y);
  // the decoil line is at the -x end, the cell and the bed are centred on the origin
  assert.ok(coil.max.x < -120 - 50);
  const biggerCoil = buildMachine('laser', { coilDia: 60, coilWidth: 48 });
  near(biggerCoil.parts.coil.geometry.parameters.radiusTop, 30); near(biggerCoil.parts.coil.geometry.parameters.height, 48);
  assert.ok(biggerCoil.footprint.x0 < la.footprint.x0, 'a bigger coil needs more room');
});

test('top is the highest point of every machine, also at the far end of its moves', () => {
  for (const type of TYPES) {
    const m = buildMachine(type);
    const bb = boxOf(m.group);
    assert.ok(m.top >= bb.max.z - 1e-9 && m.top - bb.max.z < 0.5, `${type} top ${m.top} vs ${bb.max.z}`);
    for (const mesh of meshesOf(m.group)) assert.ok(boxOf(mesh).max.z <= m.top + 1e-9, `${type} ${mesh.name} reaches ${boxOf(mesh).max.z} over top ${m.top}`);
    assert.ok(m.top > 30 && m.top < 200, `${type} top ${m.top} is a believable height`);
  }
  // moving parts stay under it: plasma torch lifted, brake ram fully open, shear blade up, pin head up, spot open
  const checks = [
    ['plasma', { x: 60, y: 30, z: 8, torch: true }], ['laser', { x: 100, y: 20, z: 6, beam: true, stripX: 240 }],
    ['brake', { ram: 6, bgY: 30, bgZ: 4 }], ['shear', { blade: 0, hold: 0, bgY: 36 }], ['rolls', { back: { x: 8, z: 40 } }],
    ['spotWelder', { close: 0 }], ['pinSpotter', { head: [-30, 24], down: 0 }], ['weldTable', { gun: [30, 15, 50], arc: true }],
  ];
  for (const [type, patch] of checks) {
    const m = buildMachine(type);
    m.set(patch);
    for (const mesh of meshesOf(m.group)) assert.ok(boxOf(mesh).max.z <= m.top + 1e-9, `${type} ${mesh.name} after ${JSON.stringify(patch)}`);
  }
});

test('operator side is -y: consoles, pedals and pendants stand in front, motors and back gauges behind', () => {
  const front = (m, ...names) => names.forEach((n) => assert.ok(boxOf(m.parts[n]).max.y <= 0 || boxOf(m.parts[n]).min.y < -10, `${m.type}.${n} on the operator side`));
  front(get('plasma'), 'console'); front(get('laser'), 'console'); front(get('brake'), 'pedal', 'pendant');
  front(get('shear'), 'pedal', 'pendant'); front(get('spotWelder'), 'pedal'); front(get('pinSpotter'), 'pedal', 'pendant');
  front(get('rolls'), 'footSwitch');
  for (const t of ['tdc', 'pittsburgh', 'edger', 'beader']) assert.ok(boxOf(get(t).parts.motor).min.y > 0, `${t} motor behind`);
  assert.ok(boxOf(get('brake').parts.backgauge).min.y > 0 && boxOf(get('shear').parts.backgauge).min.y > 0);
  assert.ok(boxOf(get('plasma').parts.console).max.x > boxOf(get('plasma').parts.table).max.x, 'plasma console at the +x end');
});

test('paint: only the COLORS shop entries, one shared material per look, shinier tooling than frames; no colour literal in the source', async () => {
  const { readFileSync } = await import('node:fs');
  const SHOP = ['machine', 'machineDark', 'machineMove', 'safety', 'stop', 'tooling', 'stock', 'floor', 'cutGlow', 'pathTodo', 'pathRapid', 'weld'].map((k) => COLORS[k]);
  assert.ok(SHOP.every((c) => Number.isInteger(c)));
  const byName = new Map();
  for (const type of TYPES) {
    for (const mesh of meshesOf(get(type).group)) {
      const mat = mesh.material;
      assert.ok(mat.isMeshStandardMaterial, `${type} ${mesh.name} is a MeshStandardMaterial`);
      assert.ok(SHOP.includes(mat.color.getHex()), `${type} ${mesh.name}: colour ${mat.color.getHexString()} is a shop colour`);
      assert.ok(mat.emissive.getHex() === 0 || SHOP.includes(mat.emissive.getHex()), `${type} ${mesh.name}: emissive`);
      assert.ok(mat.metalness >= 0 && mat.metalness <= 0.9 && mat.roughness >= 0.1 && mat.roughness <= 1, `${type} ${mesh.name}: metalness / roughness`);
      if (byName.has(mat.name)) assert.equal(byName.get(mat.name), mat, `${mat.name} is one shared material`);
      byName.set(mat.name, mat);
    }
  }
  for (const n of ['machine', 'machineDark', 'machineMove', 'safety', 'stop', 'tooling', 'stock', 'cutGlow', 'glass', 'screen']) assert.ok(byName.has(n), `${n} is used`);
  assert.ok(byName.get('tooling').metalness > byName.get('machine').metalness && byName.get('tooling').roughness < byName.get('machine').roughness);
  assert.ok(byName.get('stock').metalness > byName.get('machineDark').metalness);
  // looks: the glass is see-through, the screen face glows a little, the arc glows a lot
  assert.ok(byName.get('glass').transparent && byName.get('glass').opacity < 0.3 && byName.get('glass').depthWrite === false);
  assert.ok(byName.get('screen').emissiveIntensity > 0 && byName.get('screen').emissiveIntensity < 1);
  assert.ok(byName.get('cutGlow').emissiveIntensity > 1);
  assert.equal(byName.get('stop').color.getHex(), COLORS.stop);
  assert.equal(byName.get('safety').color.getHex(), COLORS.safety);
  // glow only where it cuts: the arc and the beam use the glow paint
  assert.equal(get('plasma').parts.arc.material, byName.get('cutGlow'));
  assert.equal(get('laser').parts.beam.material, byName.get('cutGlow'));
  assert.equal(get('weldTable').parts.arc.material, byName.get('cutGlow'));
  // the source: paint comes from COLORS, no hex or rgb literal, no DOM
  const src = readFileSync(new URL('../src/shop/models.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /0x[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(src, /#[0-9a-f]{6}\b/i);
  assert.doesNotMatch(src, /\brgba?\(/);
  assert.doesNotMatch(src, /\b(document|window|localStorage)\b/);
  assert.match(src, /import \{ COLORS \} from '\.\.\/view\/viewport\.js';/);
});

test('geometry is shared where parts repeat, and set() only moves what is there', () => {
  const pl = buildMachine('plasma');
  const slats = pl.group.getObjectByName('tableSlats').children;
  assert.equal(slats.length, 40);
  assert.equal(new Set(slats.map((s) => s.geometry)).size, 1, 'slats share one geometry');
  for (const type of TYPES) {
    const m = buildMachine(type);
    const meshes = meshesOf(m.group);
    const geos = new Set(meshes.map((o) => o.geometry));
    // the spot welder has nothing that repeats; everything else shares (slats, legs, rolls, stands, wheels ...)
    assert.ok(type === 'spotWelder' ? geos.size <= meshes.length : geos.size < meshes.length, `${type}: ${geos.size} geometries for ${meshes.length} meshes`);
    for (const o of meshes) assert.ok(o.name, `${type}: a mesh without a name`);
    m.group.traverse((o) => assert.ok(o === m.group || o.name, `${type}: an object without a name`));
  }
  // many set() calls make no new objects and no new geometry
  const states = {
    plasma: (i) => ({ x: i % 120, y: (i * 7) % 60, z: (i % 5) / 2, torch: i % 2 === 0 }),
    laser: (i) => ({ x: i % 240, y: (i * 3) % 60, z: i % 4, beam: i % 3 === 0, coilAngle: i / 9, rollAngle: i / 5, stripX: (i * 5) % 240 }),
    brake: (i) => ({ ram: (i % 7) - 1, bgY: 4 + (i % 30), bgZ: i % 3 }),
    shear: (i) => ({ blade: (i % 11) / 10, hold: (i % 3) / 2, bgY: 4 + (i % 20) }),
    tdc: (i) => ({ rollAngle: i / 7 }), pittsburgh: (i) => ({ rollAngle: i / 7 }), edger: (i) => ({ rollAngle: i / 7 }), beader: (i) => ({ rollAngle: i / 7 }),
    rolls: (i) => ({ rollAngle: i / 7, back: { x: 3 + (i % 5) / 2, z: 36 + (i % 4) } }),
    weldTable: (i) => ({ gun: [(i % 60) - 30, (i % 30) - 15, 36 + (i % 8)], arc: i % 2 === 0 }),
    spotWelder: (i) => ({ close: (i % 10) / 9 }),
    pinSpotter: (i) => ({ head: [(i % 60) - 30, (i % 48) - 24], down: (i % 5) / 4 }),
  };
  for (const type of TYPES) {
    const m = buildMachine(type);
    const count = () => { let n = 0; const geos = new Set(); m.group.traverse((o) => { n += 1; if (o.geometry) geos.add(o.geometry); }); return [n, geos]; };
    const [n0, g0] = count();
    const state0 = m.state;
    for (let i = 0; i < 200; i++) assert.equal(m.set(states[type](i)), m, 'set() returns the model');
    const [n1, g1] = count();
    assert.equal(n1, n0, `${type}: set() adds no objects`);
    assert.deepEqual([...g1], [...g0], `${type}: set() makes no geometry`);
    assert.equal(m.state, state0, `${type}: the state object stays the same one`);
  }
});

test('set(): merges a partial state, ignores bad numbers, keeps nested values it was not given', () => {
  const m = buildMachine('plasma');
  m.set({ x: 5, y: 6 });
  m.set({ x: Number.NaN, y: undefined, z: Infinity });
  assert.equal(m.state.x, 5); assert.equal(m.state.y, 6); assert.equal(m.state.z, 0);
  nearV(worldOf(m.parts.tip), [-60 + 5, -30 + 6, 30.0625]);
  m.set();
  m.set({});
  nearV(worldOf(m.parts.tip), [-60 + 5, -30 + 6, 30.0625]);
  m.set({ nothingLikeThis: 3 });                              // an unknown key is kept in the state and moves nothing
  nearV(worldOf(m.parts.tip), [-60 + 5, -30 + 6, 30.0625]);
  // arrays are copied, not shared with the caller
  const w = buildMachine('weldTable');
  const gun = [1, 2, 40];
  w.set({ gun });
  gun[0] = 99;
  assert.deepEqual(w.state.gun, [1, 2, 40]);
  nearV(worldOf(w.parts.gun), [1, 2, 40]);
  w.set({ gun: [Number.NaN, 3, 41] });                        // a bad coordinate falls back to 0 for that axis only
  nearV(worldOf(w.parts.gun), [0, 3, 41]);
  // two models of one type do not share a state
  const a = buildMachine('brake'), b = buildMachine('brake');
  a.set({ ram: 1 });
  assert.equal(b.state.ram, 6);
  assert.notEqual(a.group, b.group);
});

test('buildMachine: missing and bad params take the defaults, the caller\'s object is left alone', () => {
  const given = { bedX: 'wide', bedY: Number.NaN, tableZ: 31, extra: 'kept' };
  const m = buildMachine('plasma', given);
  assert.deepEqual(m.params, { bedX: 120, bedY: 60, tableZ: 31, cutHeight: 0.0625, extra: 'kept' });
  assert.deepEqual(given, { bedX: 'wide', bedY: Number.NaN, tableZ: 31, extra: 'kept' });
  assert.deepEqual(buildMachine('brake', { length: 100 }).params, { length: 100, tons: 120, dieV: 0.5, dieTop: 38, open: 6 });
  assert.deepEqual(buildMachine('beader', { passY: 0 }).params, machineDefaults('beader'));
  assert.equal(buildMachine('tdc', { stations: 6.4 }).frames.pass.stations.length, 6);
  assert.equal(buildMachine('tdc', { stations: 0 }).frames.pass.stations.length, 1);
  assert.deepEqual(buildMachine('tdc', { stations: 1 }).frames.pass.stations, [0]);
  assert.deepEqual(buildMachine('tdc', { stations: 6.4 }).params.stations, 6);
});

test('dispose(): every geometry a machine made is disposed once, the shared paint is left alone, other machines are not touched', () => {
  for (const type of TYPES) {
    const m = buildMachine(type);
    const meshes = meshesOf(m.group);
    const geos = new Set(meshes.map((o) => o.geometry));
    const mats = new Set(meshes.map((o) => o.material));
    const calls = new Map();
    const restore = [];
    for (const g of geos) {
      const orig = g.dispose;
      g.dispose = function dispose() { calls.set(g, (calls.get(g) || 0) + 1); return orig.call(this); };
      restore.push(() => { g.dispose = orig; });
    }
    const matCalls = [];
    for (const mat of mats) {
      const orig = mat.dispose;
      mat.dispose = function dispose() { matCalls.push(mat.name); return orig.call(this); };
      restore.push(() => { mat.dispose = orig; });
    }
    assert.equal(calls.size, 0);
    m.dispose();
    for (const g of geos) assert.equal(calls.get(g), 1, `${type}: ${g.type} disposed exactly once`);
    assert.deepEqual(matCalls, [], `${type}: the shared materials are not disposed`);
    restore.forEach((f) => f());
    // the machine still stands there (an animation frame may still call set())
    assert.doesNotThrow(() => m.set({}));
  }
  // two machines of one type: disposing one leaves the other's geometry alone
  const a = buildMachine('shear'), b = buildMachine('shear');
  const bGeos = new Set(meshesOf(b.group).map((o) => o.geometry));
  const aGeos = new Set(meshesOf(a.group).map((o) => o.geometry));
  for (const g of aGeos) assert.ok(!bGeos.has(g), 'no geometry shared between machines');
  let hits = 0;
  for (const g of bGeos) { const orig = g.dispose; g.dispose = function () { hits += 1; return orig.call(this); }; }
  a.dispose();
  assert.equal(hits, 0);
  // building again after a dispose works and reuses the same paint
  const c = buildMachine('shear');
  assert.equal(meshesOf(c.group)[0].material, meshesOf(b.group)[0].material);
});

test('footprints hold what moves out: the swing arm over the whole table, the gantry and the gauge at the ends of their travel', () => {
  const inside = (m, what) => {
    const fp = m.footprint, b = boxOf(m.group);
    assert.ok(b.min.x >= fp.x0 - 1e-9 && b.max.x <= fp.x1 + 1e-9 && b.min.y >= fp.y0 - 1e-9 && b.max.y <= fp.y1 + 1e-9, `${what}: ${JSON.stringify(b.min)} ${JSON.stringify(b.max)} in ${JSON.stringify(fp)}`);
  };
  const pin = buildMachine('pinSpotter');
  for (const [x, y] of [[-30, -24], [30, -24], [-30, 24], [30, 24], [0, 0], [-30, 0], [17.5, 11], [0, 24], [30, 0], [-7, 20]]) {
    pin.set({ head: [x, y], down: 1 });
    inside(pin, `pin head at ${x},${y}`);
  }
  // folded or stretched, the arm stays about over its table: the footprint is not much more than the table and the column
  assert.ok(pin.footprint.x1 - pin.footprint.x0 < 60 + 60 && pin.footprint.y1 - pin.footprint.y0 < 48 + 80, JSON.stringify(pin.footprint));
  const pl = buildMachine('plasma');
  for (const [x, y, z] of [[0, 0, 0], [120, 60, 10], [60, 30, 5]]) { pl.set({ x, y, z }); inside(pl, `plasma at ${x},${y}`); }
  const la = buildMachine('laser');
  for (const [x, y, s] of [[0, 0, 0], [240, 60, 240], [120, 30, 120]]) { la.set({ x, y, stripX: s }); inside(la, `laser at ${x},${y}`); }
  const br = buildMachine('brake');
  for (const patch of [{ ram: 0, bgY: 36, bgZ: 4 }, { ram: -3, bgY: 2.5 }, { ram: 6, bgY: 20 }]) { br.set(patch); inside(br, `brake ${JSON.stringify(patch)}`); }
  const sh = buildMachine('shear');
  for (const patch of [{ blade: 1, hold: 1, bgY: 24 }, { blade: 0.5, bgY: 3 }]) { sh.set(patch); inside(sh, `shear ${JSON.stringify(patch)}`); }
});

test('the words for each machine: a size for every one, what it does for every one (never its size), its name inside a sentence', async () => {
  const { machineSpec, machineDoes, machineWord, machineSubtitle } = await import('../src/shop/floor.js');
  const { machineParams } = await import('../src/shop/layout.js');
  const does = new Set();
  for (const t of TYPES) {
    const p = machineParams(t, {});
    const size = machineSpec(t, p), d = machineDoes(t);
    assert.ok(size.length > 0, `${t} has a size`);
    assert.match(d, /^[a-z][^.]*[a-z)]$/, `${t} does: ${d}`);
    assert.notEqual(d, size, `${t}: what it does is not its size`);
    assert.notEqual(d, machineSubtitle(t, p), `${t}: what it does is not the tag's second line`);
    does.add(d);
  }
  assert.equal(does.size, TYPES.length, 'every machine does something of its own');
  assert.equal(machineDoes('brake'), 'bends sheet metal parts');
  assert.equal(machineWord('plasma'), 'plasma table');
  assert.equal(machineWord('tdc'), 'TDC machine');
  assert.equal(machineWord('pittsburgh'), 'Pittsburgh machine');
  assert.equal(machineWord('weldTable'), 'welding table');
});

test('the beader\'s stands stand its throat behind the pass line (24" generic), the edge machines\' at 7"; cabinet and motor go back with them', () => {
  const face = (m) => { const s = m.parts.stands.children[0]; return boxOf(s).min.y; };
  const bead = get('beader');
  near(face(bead), bead.frames.pass.y + 24, GEO, 'beader stand face');
  for (const t of ['tdc', 'pittsburgh', 'edger']) near(face(get(t)), 7, GEO, `${t} stand face`);
  assert.ok(boxOf(bead.parts.cabinet).max.y >= face(bead) + 7 - GEO, 'the cabinet reaches under the stands');
  assert.ok(boxOf(bead.parts.motor).min.y >= face(bead) + 7 - GEO, 'the motor sits behind them');
  // a shop beader with a deeper throat (a build size): the stands follow
  near(face(buildMachine('beader', { throat: 30 })), 30, GEO, 'throat 30');
});
