// Duct fittings: catalog (JDuctCAM item mapping, slip/drive rule, auto sizes) and the kernel feature (placement on
// open ends so a run stays connected, taps that cut their opening, connector flanges).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import {
  FITTINGS, fittingDefaults, geomSpec, jductcamItem, resolveDriveOn, slipDriveText, roundBranchLayout, branchSaddle, gaugeT, apiType, sizeText,
} from '../src/duct/catalog.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const nearV = (a, b, tol = 1e-6) => a.forEach((x, i) => near(x, b[i], tol));
const T24 = gaugeT('galvanized', '24');

/** Kernel payload for a duct fitting (what the resolver sends). */
function payload(id, fit, v, place, extra = {}) {
  const o = { ...fittingDefaults(fit), ...(extra.opts || {}) };
  return {
    id, type: 'duct', fit, api: apiType(fit, v, o), family: FITTINGS[fit].family, label: `${FITTINGS[fit].short} ${sizeText(fit, v)}`,
    spec: geomSpec(fit, v, o, gaugeT(o.material, o.gauge)), conn: { a: o.endA, b: o.endB, c: o.endC, d: o.endD }, flange: { a: o.flangeA, b: o.flangeB },
    display: { tdc: 1.375, tdf: 1, ductmate: 1.375 }, place, roll: extra.roll || 0, cutHost: extra.cutHost !== false,
  };
}
async function model(features) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (let i = 0; i < features.length; i++) {
    const r = await handlers.evalFeature({ index: i, feature: features[i] });
    out.push(r);
  }
  return out;
}
const endsOf = (index, bodyId) => handlers.topoSigs({ index, bodyId }).meta.duct.ends;
const massBox = (index, id) => handlers.massProps({ index, bodyId: id });

test('slip / drive rule matches JDuctCAM drive_side.py (shorter side drives, square -> depth, override)', () => {
  assert.equal(resolveDriveOn('auto', 20, 12), 'depth');
  assert.equal(resolveDriveOn('auto', 12, 20), 'width');
  assert.equal(resolveDriveOn('auto', 6, 6), 'depth');
  assert.equal(resolveDriveOn(undefined, 6, 16), 'width');
  assert.equal(resolveDriveOn('width', 20, 12), 'width');
  assert.throws(() => resolveDriveOn('both', 2, 3), /auto, width or depth/);
  const t = slipDriveText('straight', { W: 20, D: 12, L: 48 }, fittingDefaults('straight'));
  assert.equal(t.side, 'depth');
  assert.match(t.text, /DRIVE on the depth sides \(12"\), SLIP on the width sides \(20"\)/);
  assert.equal(slipDriveText('roundStraight', { dia: 12, L: 48 }, fittingDefaults('roundStraight')), null);
});

test('JDuctCAM items carry the takeoff fields (straight, elbows, transition, boot, sq-to-round, tee, round work)', () => {
  const o = (fit, x = {}) => ({ ...fittingDefaults(fit), ...x });
  let it = jductcamItem('straight', { W: 20, D: 12, L: 48 }, o('straight', { qty: 2, gauge: '22' }), 'D-1');
  assert.deepEqual([it.type, it.name, it.width, it.depth, it.length, it.qty, it.gauge, it.seam, it.end_a, it.end_b, it.construction, it.drive_on],
    ['straight_rect', 'D-1', 20, 12, 48, 2, '22', 'pittsburgh', 's_and_drive', 's_and_drive', 'two_L', 'auto']);
  assert.equal(it.gauge_table, 'GALVANIZED');
  it = jductcamItem('radiusElbow', { W: 12, D: 8, throat: 4, angle: 45, leg: 0 }, o('radiusElbow'));
  assert.equal(it.type, 'radius_elbow');
  assert.deepEqual(it.fit_params, { dia: 12, dia2: 8, throat: 4, angle: 45, gores: 5 });
  it = jductcamItem('sqThroatElbow', { W: 12, D: 8, angle: 90, leg: 2 }, o('sqThroatElbow'));
  assert.equal(it.fit_params.throat, 0); assert.equal(it.fit_params.throat_leg, 2);
  it = jductcamItem('sqElbow', { W: 16, D: 10, W2: 14, legA: 6, legB: 8, angle: 45 }, o('sqElbow'));
  assert.equal(it.type, 'elbow_sq_throat_heel');
  assert.deepEqual([it.fit_params.throat_vertical, it.fit_params.throat_horizontal, it.fit_params.upper_width, it.fit_params.angle_deg], [6, 8, 14, 45]);
  it = jductcamItem('transition', { W: 20, D: 12, W2: 14, D2: 8, L: 12, ox: 3, oy: -2 }, o('transition'));
  assert.deepEqual([it.width2, it.depth2, it.offset_x, it.offset_y, it.piece_construction], [14, 8, 3, -2, 'four_panel_pitts']);
  // boot: JDuctCAM's frame is width = the flat back (D1 -> D2), depth = W1 -> W2
  it = jductcamItem('boot', { W1: 13, D1: 6, W2: 8, D2: 6, L: 12, str: 6 }, o('boot'));
  assert.deepEqual([it.width, it.depth, it.width2, it.depth2, it.length, it.piece_construction, it.fit_params.straight, it.end_a, it.end_a_flange, it.seam],
    [6, 13, 6, 8, 12, 'two_piece_u_str', 6, 'flange_out', 1, 'lg_pittsburgh']);
  assert.equal(jductcamItem('boot', { W1: 13, D1: 6, W2: 8, D2: 6, L: 12, str: 0 }, o('boot')).piece_construction, 'two_piece_u_scoop');
  it = jductcamItem('sqToRound', { W: 20, D: 12, dia: 10, L: 12, ox: 0, oy: 0 }, o('sqToRound'));
  assert.deepEqual([it.type, it.diameter, it.fit_params.dia, it.seam, it.end_b], ['square_to_round', 10, 10, 'sq2r_half_lap', 'raw']);
  it = jductcamItem('sqToRound', { W: 20, D: 12, dia: 10, L: 12, ox: 0, oy: 1 }, o('sqToRound'));
  assert.equal(it.type, 'ecc_square_to_round'); assert.equal(it.fit_params.offset_y, 1);
  it = jductcamItem('tee', { W: 20, D: 12, L: 24, bw: 10, bh: 0, bl: 12 }, o('tee'));
  assert.deepEqual([it.fit_params.branch_width, it.fit_params.branch_depth, it.fit_params.branch_length, it.fit_params.branch_face], [12, 10, 12, 'depth1']);
  // the Branch connector picked goes with it (AlmostCAM's fit_params.branch_end), a round tee's too
  assert.equal(it.fit_params.branch_end, 's_and_drive');
  assert.equal(jductcamItem('tee', { W: 20, D: 12, L: 24, bw: 10, bh: 0, bl: 12 }, o('tee', { endC: 'tdc' })).fit_params.branch_end, 'tdc');
  assert.equal(jductcamItem('roundTee', { dia2: 14, dia: 8, L: 0, bl: 0 }, o('roundTee', { endC: 'ductmate' })).fit_params.branch_end, 'ductmate');
  it = jductcamItem('roundStraight', { dia: 12, L: 48 }, o('roundStraight'));
  assert.deepEqual([it.type, it.diameter, it.end_a, it.seam, 'drive_on' in it], ['straight_round', 12, 'raw', 'butt_weld', false]);
  it = jductcamItem('goreElbow', { dia: 12, angle: 90, gores: 5, throat: 6 }, o('goreElbow'));
  assert.deepEqual([it.type, it.fit_params.pieces, it.fit_params.throat], ['gore_elbow', 5, 6]);
  assert.equal(jductcamItem('reducer', { dia: 14, dia2: 10, L: 8 }, o('reducer', { eccentric: true })).type, 'ecc_cone_reducer');
  it = jductcamItem('lateral', { dia2: 14, dia: 8, angle: 45, L: 0, bl: 0 }, o('lateral'));
  assert.deepEqual([it.type, it.length, it.diameter, it.fit_params.dia2, it.fit_params.angle, it.fit_params.branch_length], ['round_lateral', 0, 8, 14, 45, 0]);
});

test('round branch auto sizes follow JDuctCAM: main = hole + 2 x 2", branch = saddle top + 2"', () => {
  const s = branchSaddle(14, 8, 90);
  near(s.tmax, 7, 1e-9); near(s.zlo, -4, 1e-9); near(s.zhi, 4, 1e-9);
  const lay = roundBranchLayout('roundTee', { dia2: 14, dia: 8, L: 0, bl: 0 });
  near(lay.L, 12, 1e-9); near(lay.zb, 6, 1e-9); near(lay.bl, 9, 1e-9);
  const lat = roundBranchLayout('lateral', { dia2: 14, dia: 8, angle: 45, L: 0, bl: 0 });
  near(lat.L - 4, lat.saddle.zhi - lat.saddle.zlo, 1e-9);
  near(lat.zb + (lat.saddle.zlo + lat.saddle.zhi) / 2, lat.L / 2, 1e-9);
  const typed = roundBranchLayout('roundTee', { dia2: 14, dia: 8, L: 20, bl: 15 });
  near(typed.L, 20); near(typed.bl, 15); near(typed.zb, 10);
});

test('a run stays connected: straight -> elbow on its B end -> straight; editing the first length moves the rest', async () => {
  const s1 = (L) => payload('s1', 'straight', { W: 20, D: 12, L }, { o: [0, 0, 0], z: [1, 0, 0] });
  const el = payload('e1', 'radiusElbow', { W: 20, D: 12, throat: 4, angle: 90, leg: 0 }, { attach: { body: 's1', end: 'b' } });
  const s2 = payload('s2', 'straight', { W: 20, D: 12, L: 24 }, { attach: { body: 'e1', end: 'b' } });
  let r = await model([s1(48), el, s2]);
  for (const x of r) assert.equal(x.status, 'ok', x.message);
  // straight along +X, width horizontal (world Y), depth vertical (world Z)
  let bb = massBox(0, 's1').bbox;
  near(bb.min[0], 0); near(bb.max[0], 48); near(bb.max[1], 10 + T24); near(bb.max[2], 6 + T24);
  // the elbow turns toward the opening's width direction (+Y): Rc = 4 + 10 = 14
  bb = massBox(2, 's2').bbox;
  near(bb.min[1], 14, 1e-6); near(bb.max[1], 38, 1e-6); near((bb.min[0] + bb.max[0]) / 2, 48 + 14, 1e-6);
  r = await model([s1(60), el, s2]);
  bb = massBox(2, 's2').bbox;
  near((bb.min[0] + bb.max[0]) / 2, 60 + 14, 1e-6);
  // turn "up": roll 90 turns the elbow toward the opening's depth direction (world +Z)
  const up = payload('e1', 'radiusElbow', { W: 12, D: 20, throat: 4, angle: 90, leg: 0 }, { attach: { body: 's1', end: 'b' } }, { roll: 90 });
  r = await model([s1(48), up, s2]);
  assert.equal(r[1].status, 'ok', r[1].message);
  bb = massBox(2, 's2').bbox;
  near(bb.min[2], 4 + 6, 1e-6); // Rc = 4 + 12/2 = 10 above the axis
  // the opening a fitting connects to was removed
  r = await model([payload('x', 'straight', { W: 20, D: 12, L: 10 }, { o: [0, 0, 0], z: [1, 0, 0] }), payload('e9', 'radiusElbow', { W: 20, D: 12, throat: 4, angle: 90, leg: 0 }, { attach: { body: 'gone', end: 'b' } })]);
  assert.equal(r[1].status, 'error');
  assert.match(r[1].message, /is gone/);
});

test('connector flanges (TDC, flange out) add their ring; a tap cuts its opening in the duct it sits on', async () => {
  const base = payload('s', 'straight', { W: 20, D: 12, L: 48 }, { o: [0, 0, 0], z: [1, 0, 0] });
  await model([base]);
  const v0 = massBox(0, 's').volume;
  const tdc = payload('s', 'straight', { W: 20, D: 12, L: 48 }, { o: [0, 0, 0], z: [1, 0, 0] }, { opts: { endA: 'tdc', endB: 'flange_out', flangeB: 1 } });
  await model([tdc]);
  const v1 = massBox(0, 's').volume;
  const ring = (h) => ((20 + 2 * T24 + 2 * h) * (12 + 2 * T24 + 2 * h) - (20 + 2 * T24) * (12 + 2 * T24)) * T24;
  near(v1 - v0, ring(1.375) + ring(1), 1e-6);
  // tap 10 x 6 on the top face (world +Z side), opening cut through the duct wall
  await model([base]);
  const top = { kind: 'face', body: 's', index: findFace(0, 's', [24, 0, 6 + T24]) };
  const tap = payload('t', 'tap', { W: 10, D: 6, L: 2 }, { face: top, p: [24, 0, 6 + T24] });
  const r = await model([base, tap]);
  assert.equal(r[1].status, 'ok', r[1].message);
  near(massBox(1, 's').volume, v0 - 10 * 6 * T24, 1e-6);
  const tb = massBox(1, 't').bbox;
  near(tb.max[2], 6 + T24 + 2, 1e-6); // collar stands 2" off the face
  near(tb.max[0] - tb.min[0], 10 + 2 * T24 + 2, 1e-6); // flange 1" each side along the run
});

/** Index of the planar face of a body whose center is nearest a point. */
function findFace(index, bodyId, p) {
  const sigs = handlers.topoSigs({ index, bodyId }).faces;
  let best = -1, bd = Infinity;
  sigs.forEach((s, i) => { const d = Math.hypot(s.c[0] - p[0], s.c[1] - p[1], s.c[2] - p[2]); if (d < bd) { bd = d; best = i; } });
  return best;
}

test('every catalog fitting builds through the kernel feature with ends in world coordinates', async () => {
  const vals = {
    straight: { W: 20, D: 12, L: 48 }, radiusElbow: { W: 12, D: 8, throat: 4, angle: 90, leg: 0 }, sqThroatElbow: { W: 12, D: 8, angle: 90, leg: 2 },
    sqElbow: { W: 16, D: 10, W2: 16, legA: 6, legB: 6, angle: 90 }, transition: { W: 20, D: 12, W2: 14, D2: 8, L: 12, ox: 0, oy: 0 },
    boot: { W1: 13, D1: 6, W2: 8, D2: 6, L: 12, str: 6 }, sqToRound: { W: 20, D: 12, dia: 10, L: 12, ox: 0, oy: 0 },
    tee: { W: 20, D: 12, L: 24, bw: 10, bh: 0, bl: 12 }, cross: { W: 20, D: 12, L: 24, bw: 10, bh: 8, bl: 12 }, endCap: { W: 20, D: 12, L: 2 },
    roundStraight: { dia: 12, L: 48 }, goreElbow: { dia: 12, angle: 90, gores: 5, throat: 6 }, reducer: { dia: 14, dia2: 10, L: 8 },
    roundTee: { dia2: 14, dia: 8, L: 0, bl: 0 }, lateral: { dia2: 14, dia: 8, angle: 45, L: 0, bl: 0 }, roundCross: { dia2: 14, dia: 8, L: 0, bl: 0 },
    roundCap: { dia: 12 },
  };
  for (const [fit, v] of Object.entries(vals)) {
    const r = await model([payload('f', fit, v, { o: [10, 0, 0], z: [0, 1, 0] })]);
    assert.notEqual(r[0].status, 'error', `${fit}: ${r[0].message}`);
    const ends = endsOf(0, 'f');
    assert.equal(ends.length, FITTINGS[fit].ends.length, `${fit} ends`);
    // side A sits on the placement point and faces back along the flow
    nearV(ends[0].o, [10, 0, 0], 1e-6); nearV(ends[0].n, [0, -1, 0], 1e-9);
  }
});
