// TAKEOFF's pressure drop (0.62.0, BimCraft 0.8's duct network method): each
// system from where its air comes in, the air each piece carries, its friction and fittings, the loss to every device, the
// farthest one and each damper's share. A made-up box discharge, in inches: a 14x10 main 20 ft east, then 10x10 10 ft
// north (an elbow and a size change at the corner); D-1 off it at 10 ft on a 5 ft round runout and its flex, D-2 on the
// main's end through its flex.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pressureDrop, ductNetwork, DUCT_C, PA_PER_INWG, inWgText } from '../src/takeoff/pressure.js';
import { sectionLoss, AIR } from '../src/takeoff/sizing.js';

const rect = (w, d) => ({ shape: 'rect', w, d });
const round = (w) => ({ shape: 'round', w });
const job = (extra = {}) => ({
  runs: [{ id: 'SA-1', sys: 'SA', pts: [[0, 0], [240, 0], [240, 120]], segs: [{ size: rect(14, 10), z: 110 }, { size: rect(10, 10), z: 110 }], start: { k: 'vav_out', tag: 'VAV-1' }, end: { k: 'cap' } }],
  terminals: [
    { tag: 'D-1', type: 'A', sys: 'SA', xy: [120, -84], cfm: 300, neck: round(8), feed: { run: 'SA-1', tap: [120, 0], path: [[120, -60]] } },
    { tag: 'D-2', type: 'A', sys: 'SA', xy: [240, 144], cfm: 200, neck: round(8), feed: { run: 'SA-1', tap: [240, 120], path: [], atEnd: 'end', flex: true } },
  ],
  vavs: [{ tag: 'VAV-1', xy: [-30, 0], cfm: 500 }], collars: [], equipment: [], ...extra,
});
// a piece's loss by sizing.js directly (in. w.g.): friction over its length and k velocity pressures
const loss = (cfm, size, ft, k = 0, mat = 'galv') => {
  const L = sectionLoss({ q: cfm, shape: size.shape, w: size.w, h: size.d || size.w, mat });
  const V = L.V / 196.850394; // fpm -> m/s
  return (L.rate * ft) / 100 + (k * AIR.rho * V * V) / 2 / PA_PER_INWG;
};

test('a box\'s discharge: the air each piece carries, the loss to each device, the farthest and the dampers\' shares', () => {
  const r = pressureDrop(job(), { standards: { frictionInWg: { supplyDownstream: 0.08 } } });
  assert.equal(r.systems.length, 1);
  assert.deepEqual(r.loose, []);
  const s = r.systems[0];
  assert.equal(s.sys, 'SA');
  assert.equal(s.source.label, 'VAV-1\'s discharge');
  assert.equal(s.source.kind, 'box');
  assert.equal(Math.round(s.cfm), 500);
  // the pieces: the main to the tap (500), the main past it (200), its 10x10 leg (200), D-1's runout and flex, D-2's flex
  const by = (run, cfm) => s.pieces.find((p) => p.run === run && Math.round(p.cfm) === cfm);
  const m1 = by('SA-1', 500), m2 = by('SA-1', 200);
  assert.ok(m1 && m2, JSON.stringify(s.pieces.map((p) => [p.run, Math.round(p.cfm)])));
  assert.equal(Math.round(m1.ft * 10) / 10, 10);
  assert.equal(m1.size, '14×10');
  // the main past the tap carries on as the run (0.10), its corner an elbow and a size change
  const legs = s.pieces.filter((p) => p.run === 'SA-1' && Math.round(p.cfm) === 200);
  assert.equal(legs.length, 2, 'cut at the size change');
  const d1 = s.devices.find((d) => d.tag === 'D-1'), d2 = s.devices.find((d) => d.tag === 'D-2');
  // D-1: the main to the tap, then its runout as the branch (0.80), then 2 ft of flex (rough)
  const e1 = loss(500, rect(14, 10), 10) + loss(300, round(8), 5, DUCT_C.tee_branch) + loss(300, round(8), 2, 0, 'flex');
  assert.ok(Math.abs(d1.inWg - e1) < 1e-6, `${d1.inWg} vs ${e1}`);
  // D-2: the main to the tap, on past it as the run (0.10), the leg after the corner with its elbow (0.25) and the size
  // change (0.15), then the flex off the main's end
  const e2 = loss(500, rect(14, 10), 10) + loss(200, rect(14, 10), 10, DUCT_C.tee_run) + loss(200, rect(10, 10), 10, DUCT_C.transition + DUCT_C.elbow90) + loss(200, round(8), 2, 0, 'flex');
  const bendPiece = s.pieces.find((p) => p.run === 'SA-1' && p.size === '14×10' && Math.round(p.cfm) === 200);
  assert.ok(bendPiece.fittings > 0, 'the run\'s tee loss on the piece past the tap');
  assert.ok(Math.abs(d2.inWg - e2) < 1e-6, `${d2.inWg} vs ${e2}`);
  // the farthest, and the other one's damper takes up the difference
  const far = d1.inWg > d2.inWg ? d1 : d2, near = far === d1 ? d2 : d1;
  assert.equal(s.critical, far.tag);
  assert.ok(Math.abs(s.inWg - far.inWg) < 1e-9);
  assert.equal(far.damperInWg, 0);
  assert.ok(Math.abs(near.damperInWg - (far.inWg - near.inWg)) < 1e-9);
  assert.deepEqual(d1.path, ['SA-1']);
  assert.equal(s.devices[0].tag, far.tag, 'the devices listed farthest first');
  assert.ok(s.path.length >= 3 && s.path[0] === m1, 'the critical path from the source');
  assert.equal(inWgText(0.0567), '0.06" w.g.');
});

test('an elbow counts by its angle; a line with no size counts nothing and is named', () => {
  // the same main with its corner at 45 degrees: the elbow's loss scales with the turn
  const j = job();
  j.runs[0].segs[1].size = rect(14, 10); // no size change
  const r90 = pressureDrop(j).systems[0];
  const j45 = job();
  j45.runs[0].pts = [[0, 0], [240, 0], [325, 85]];
  j45.runs[0].segs[1].size = rect(14, 10);
  j45.terminals[1].xy = [340, 100];
  const r45 = pressureDrop(j45).systems[0];
  const fit = (s) => s.pieces.filter((p) => p.run === 'SA-1' && Math.round(p.cfm) === 200).reduce((a, p) => a + p.fittings, 0);
  // (14x10 at 200 cfm: one velocity pressure)
  const vp = loss(200, rect(14, 10), 0, 1);
  assert.ok(Math.abs(fit(r90) - vp * (DUCT_C.tee_run + DUCT_C.elbow90)) < 1e-6, `${fit(r90)} vs ${vp * (DUCT_C.tee_run + DUCT_C.elbow90)}`);
  assert.ok(Math.abs(fit(r45) - vp * (DUCT_C.tee_run + DUCT_C.elbow90 / 2)) < 1e-6);
  // no size on the leg: it counts nothing, and is said
  const jn = job();
  jn.runs[0].segs[1].size = null;
  const sn = pressureDrop(jn).systems[0];
  assert.deepEqual(sn.unsized, ['SA-1']);
});

test('a unit\'s main to the boxes is its own system, each box inlet a device; devices on duct from nowhere are listed', () => {
  const j = job({
    equipment: [{ tag: 'RTU-1', cfm: 1500 }],
    vavs: [{ tag: 'VAV-1', xy: [-30, 0], cfm: 500 }, { tag: 'VAV-2', xy: [600, 300], cfm: 900 }],
  });
  j.runs.push(
    { id: 'SA-M', sys: 'SA', pts: [[-600, 0], [-60, 0]], segs: [{ size: rect(24, 14), z: 120 }], start: { k: 'riser', tag: 'RTU-1' }, end: { k: 'vav_in', tag: 'VAV-1' } },
    { id: 'SA-B', sys: 'SA', pts: [[-300, 0], [-300, 300], [570, 300]], segs: [{ size: rect(16, 12), z: 120 }, { size: rect(16, 12), z: 120 }], start: { k: 'tap', on: 'SA-M' }, end: { k: 'vav_in', tag: 'VAV-2' } },
    // a grille on a duct starting nowhere the takeoff names
    { id: 'RA-9', sys: 'RA', pts: [[0, 600], [120, 600]], segs: [{ size: rect(10, 8), z: 120 }], start: { k: 'open' }, end: { k: 'drop', grille: 'R-1' } },
  );
  j.terminals.push({ tag: 'R-1', type: 'R', sys: 'RA', xy: [120, 600], cfm: 400, neck: rect(10, 8) });
  const r = pressureDrop(j);
  assert.deepEqual(r.systems.map((s) => s.source.label), ['RTU-1\'s riser', 'VAV-1\'s discharge']);
  const main = r.systems[0];
  assert.deepEqual(main.devices.map((d) => d.tag).sort(), ['VAV-1', 'VAV-2']);
  assert.equal(Math.round(main.cfm), 1400);
  assert.equal(main.devices.find((d) => d.tag === 'VAV-2').kind, 'vav');
  assert.deepEqual(main.devices.find((d) => d.tag === 'VAV-2').path, ['SA-M', 'SA-B']);
  assert.deepEqual(r.loose, ['R-1']);
  // the network keeps the box's two sides apart: its discharge is not on the main
  const net = ductNetwork(j);
  const inlet = net.loads.find((l) => l.tag === 'VAV-1');
  const out = net.sources.find((x) => x.tag === 'VAV-1');
  assert.notEqual(inlet.node, out.node);
});
