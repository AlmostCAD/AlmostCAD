// AI control for modeling and 3D takeoff (0.86.0: the same things built for modeling in
// almostcad, the takeoff engine, 3d takeoff, the drafting tab and every part of the app). Through the automation API
// (what the MCP bridge calls), the traps the recipe agents found, now answered or refused:
//   modeling - answers give each body's size, corners and volume, a construction plane's origin and normal; once the
//   design has a body a solid needs "op" (it joined silently); a cylinder's size is dia (r was its diameter); a hole
//   given no flip drills into the metal (from a sketch under the plate it nicked it); a cut that removes nothing is
//   refused; a normal that faces several heights, an edge point far from every edge or tied between two are refused
//   with the candidates (outermost: true keeps the old pick); profiles of two sketches are not merged (a loft of two
//   alike sketches said "two profiles"); a sweep path picked out of order goes the whole way; a tapered round extrudes;
//   points "all" are the sketch's own points; an arc end off its circle and a bare number between two nearly parallel
//   lines are refused, "clockwise" arcs; edit_feature lists rebuilt bodies as changed and says what it unlinked; a
//   failed call says there is nothing to undo
//   steel, sheet metal and parts - a plate on a member's far end (by name, or picked near it), where members run and a
//   beam on its side, sizes like an unknown one; sheet edges on both faces refused, a contour of lines drawn one by one,
//   a gap in one said, Convert to Sheet Metal from an end face refused; two bolts on one face named apart; a joint-like
//   parameter name with no joint refused
//   takeoff -answers say how much is read; an unread item is refused with N of M; side is left or right; scope needs
//   its value; replace works
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const fails = async (method, params, re, label) => {
  const r = await call(method, params);
  check(!r.ok && re.test(r.error || ''), `${label} -> ${r.ok ? 'succeeded?!' : r.error}`);
  return r;
};
const near = (a, b, tol = 1e-3) => Array.isArray(a) && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < tol);
const close = (a, b, tol = 1e-3) => Math.abs(a - b) < tol;
const timeline = async () => (await ok('get_state'))?.timeline?.length;
const vol = async (body) => (await ok('get_body', { body }))?.volume_in3;

try {
  // ---------------------------------------------------------------- what an answer says about the body it made
  const box = await ok('add_feature', { command: 'box', inputs: { w: '12', l: '6', h: '4' } }, 'a box in an empty design (no op needed)');
  const b0 = box?.bodies?.[0];
  check(b0?.name === 'Body1' && near(b0.size, [12, 6, 4]) && near(b0.min, [-6, -3, 0]) && near(b0.max, [6, 3, 4]) && close(b0.volume_in3, 288), `its size, corners and volume in the answer (${JSON.stringify(box?.bodies)})`);

  // ---------------------------------------------------------------- op once a body is there; the cylinder's dia
  const n0 = await timeline();
  await fails('add_feature', { command: 'cylinder', inputs: { dia: '3', h: '2' } }, /Operation \(op\): the design already has bodies, so say what this cylinder does to them: "new".*"join".*"cut".*"intersect".*\(Nothing was added, so there is nothing to undo\.\)/, 'a cylinder with no op where a body is');
  check((await timeline()) === n0, 'and nothing was added');
  await fails('add_feature', { command: 'cylinder', inputs: { r: '3', h: '2', op: 'new' } }, /Cylinder has no radius input: its size is "dia", the diameter/, 'r on a cylinder (it was the diameter)');
  const cyl = await ok('add_feature', { command: 'cylinder', inputs: { plane: { plane: 'XY' }, dia: '3', h: '2', op: 'new' } }, 'a cylinder dia 3, a body of its own');
  check(near(cyl?.bodies?.[0]?.size, [3, 3, 2]) && cyl?.bodies_created?.length === 1, `3 across (${JSON.stringify(cyl?.bodies)})`);
  await ok('delete_features', { features: [cyl?.feature?.name, box?.feature?.name] }, 'clear the box and the cylinder');

  // ---------------------------------------------------------------- a plate sketched on XY, holes from the same plane
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'plate', corner: [0, 0], size: [6, 4] }, { type: 'point', id: 'h1', at: [1, 1] }, { type: 'point', id: 'h2', at: [5, 1] }] }, 'a plate sketch with two hole points');
  const plate = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk?.sketch }, d1: '1/4 in', op: 'new' } }, 'the plate, 1/4 up from XY');
  const pv = plate?.bodies?.[0]?.volume_in3;
  check(close(pv, 6), `6 x 4 x 1/4 = 6 (${pv})`);
  const hole = await ok('add_feature', { command: 'hole', inputs: { points: { sketch: sk?.sketch, points: 'all' }, dia: '1/2 in', extent: 'all' } }, 'holes at "all" points, no flip, from the sketch under the plate');
  const hv = await vol(plate?.bodies?.[0]?.name);
  check(close(hv, 6 - 2 * Math.PI * 0.0625 * 0.25), `two holes drilled through (not four corners too, not out of the plate): ${hv}`);
  check(hole?.notes?.some((n) => /^flip: true - from this sketch the hole drills along the sketch plane's normal, which is the way into the metal/.test(n)), `the answer says it was flipped (${JSON.stringify(hole?.notes)})`);

  // ---------------------------------------------------------------- a cut that removes nothing
  const top = await ok('create_sketch', { plane: { body: plate?.bodies?.[0]?.name, face: { normal: [0, 0, 1] } }, geometry: [{ type: 'rectangle', id: 'pk', center: { world: [3, 2.5, 0.25] }, size: [1, 1] }] }, 'a sketch on the plate top');
  const n1 = await timeline();
  await fails('add_feature', { command: 'extrude', inputs: { profiles: { sketch: top?.sketch }, d1: '1/8 in', op: 'cut' } }, /Extrude: the cut removes nothing: it runs out of the face it is sketched on, away from the metal .* Give a negative distance \(d1\) to cut into the body.* It was removed again, so there is nothing to undo\./, 'a cut with a positive distance from a face');
  check((await timeline()) === n1, 'and it is off the timeline');
  const pocket = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: top?.sketch }, d1: '-1/8 in', op: 'cut' } }, 'the same cut, -1/8');
  check(close(pocket?.bodies?.[0]?.volume_in3, hv - 0.125), `a 1 x 1 x 1/8 pocket (${pocket?.bodies?.[0]?.volume_in3})`);

  // ---------------------------------------------------------------- faces facing one way at two heights; edges
  const pb = plate?.bodies?.[0]?.name;
  await fails('create_sketch', { plane: { body: pb, face: { normal: [0, 0, 1] } }, geometry: [] }, /2 faces of the body face \[0, 0, 1\]: centre .*; centre .*\. Add "near" with a point on the one you mean, or "outermost": true for the one furthest out\./, 'the top and the pocket floor both face up');
  await ok('create_sketch', { plane: { body: pb, face: { normal: [0, 0, 1], outermost: true } }, geometry: [] }, 'outermost: true takes the top');
  await fails('add_feature', { command: 'fillet', inputs: { edges: { body: pb, edge: { near: [3, 0, 0.125] } }, r: '1/16 in' } }, /is as near edge \d+ .* as edge \d+ .*: move the point toward the one you mean/, 'a point halfway between the front top and bottom edges');
  await fails('add_feature', { command: 'fillet', inputs: { edges: { body: pb, edge: { near: [3, -10, 0] } }, r: '1/16 in' } }, /the nearest edge, edge \d+ .*, is \d+(\.\d+)? in from \[3, -10, 0\]: give a point on the edge you mean/, 'a point 10 in from the plate');
  const fc = await ok('find_geometry', { body: pb, kind: 'face', type: 'cylinder' }, 'find_geometry: faces of type "cylinder"');
  check(fc?.matched >= 2 && fc.items.every((i) => i.type === 'CYLINDRE'), `the hole walls (${fc?.matched})`);

  // ---------------------------------------------------------------- an edit that unlinks a parameter
  await ok('set_parameter', { name: 'T', expression: '1/4 in' }, 'a parameter T');
  const linked = await ok('edit_feature', { feature: plate?.feature?.name, inputs: { d1: 'T' } }, 'the plate follows T');
  check(linked?.bodies_modified?.includes(pb) && !linked?.bodies_created, `an edit lists the plate as changed, not made (${JSON.stringify([linked?.bodies_modified, linked?.bodies_created])})`);
  const un = await ok('edit_feature', { feature: plate?.feature?.name, inputs: { d1: '5/16 in' } }, 'a plain value where T was');
  check(un?.unlinked?.[0]?.input === 'd1' && un.unlinked[0].no_longer_follows?.[0] === 'T', `the answer says d1 no longer follows T (${JSON.stringify(un?.unlinked)})`);

  // ---------------------------------------------------------------- a construction plane says where it is
  const pl = await ok('add_feature', { command: 'plane.offset', inputs: { plane: 'XY', d: '20 in' } }, 'a plane 20 over XY');
  check(near(pl?.plane?.origin, [0, 0, 20]) && near(pl?.plane?.normal, [0, 0, 1]), `its origin and normal in the answer (${JSON.stringify(pl?.plane)})`);

  // ---------------------------------------------------------------- two alike sketches loft; a sweep picked out of order
  const s1 = await ok('create_sketch', { plane: { plane: pl?.feature?.name }, geometry: [{ type: 'rectangle', id: 'r', center: [20, 0], size: [4, 4] }] }, 'a square on the plane');
  const pl2 = await ok('add_feature', { command: 'plane.offset', inputs: { plane: 'XY', d: '26 in' } }, 'a plane 26 over XY');
  const s2 = await ok('create_sketch', { plane: { plane: pl2?.feature?.name }, geometry: [{ type: 'rectangle', id: 'r', center: [20, 0], size: [2, 2] }] }, 'the same kind of square on the next (the same ids in both sketches)');
  const lf = await ok('add_feature', { command: 'loft', inputs: { sections: [{ sketch: s1?.sketch }, { sketch: s2?.sketch }], op: 'new' } }, 'a loft of the two (it said "Select at least two profiles")');
  check(close(lf?.bodies?.[0]?.volume_in3, (6 / 3) * (16 + 4 + Math.sqrt(64)), 1e-2), `a 4 to 2 square frustum, 6 tall (${lf?.bodies?.[0]?.volume_in3})`);
  const path = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'line', id: 'b', from: [10, -100], to: [10, -94] }, { type: 'line', id: 'a', from: [0, -100], to: [10, -100] }] }, 'a path drawn second leg first');
  const prof = await ok('create_sketch', { plane: 'YZ', geometry: [{ type: 'circle', id: 'c', center: [-100, 0], radius: 0.25 }] }, 'a 1/2 round profile on YZ at the path\'s start');
  const sw = await ok('add_feature', { command: 'sweep', inputs: { profiles: { sketch: prof?.sketch }, path: { sketch: path?.sketch, curves: 'all' }, op: 'new' } }, 'a sweep along all of the path\'s curves');
  const sb = sw?.bodies?.[0];
  check(close(sb?.max?.[0], 10.25, 2e-3) && close(sb?.max?.[1], -94, 2e-3), `it goes round the corner to the end of the second leg (it stopped at the first) (${JSON.stringify(sb)})`);

  // ---------------------------------------------------------------- a tapered round
  const pin = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'p', center: [60, 0], radius: 0.5 }] }, 'a pin sketch');
  const tp = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: pin?.sketch }, d1: '0.3 in', taper1: '-5 deg', op: 'new' } }, 'a round pin with a -5 degree taper (it was "Taper failed")');
  const R = 0.5, r = 0.5 - 0.3 * Math.tan(5 * Math.PI / 180);
  check(close(tp?.bodies?.[0]?.volume_in3, (Math.PI * 0.3 / 3) * (R * R + R * r + r * r), 1e-3), `a frustum (${tp?.bodies?.[0]?.volume_in3})`);

  // ---------------------------------------------------------------- sketches: arcs, near-parallel lines, a slot by its id
  await fails('create_sketch', { plane: 'XY', geometry: [{ type: 'arc', center: [0, 0], start: [0, 4], end: [4.5, 0] }] }, /the end is 0\.5 in off the circle through the start \(radius 4 about \[0, 0\]\)/, 'an arc end off its circle');
  const cw = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'arc', id: 'a', center: [0, -20], start: [0, -16], end: [4, -20], clockwise: true }] }, 'a clockwise arc, the short way round');
  check(!cw?.warnings, `no warning (${JSON.stringify(cw?.warnings)})`);
  const ccw = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'arc', id: 'a', center: [0, -40], start: [0, -36], end: [4, -40] }] }, 'the same arc without clockwise');
  check(ccw?.warnings?.some((w) => /counter-clockwise from start to end, 270 degrees round; give "clockwise": true for the 90 degree one/.test(w)), `the long way round is said (${JSON.stringify(ccw?.warnings)})`);
  const two = { plane: 'XY', geometry: [{ type: 'line', id: 'A', from: [0, -60], to: [10, -60] }, { type: 'line', id: 'B', from: [0, -59], to: [10, -58.9] }] };
  await fails('create_sketch', { ...two, dimensions: [{ a: 'A', b: 'B', value: 1 }] }, /A and B are 0\.\d+ degrees from parallel: say "type": "distance" for the gap between them or "angle"/, 'a bare 1 between two lines nearly parallel (it made a 1 degree angle)');
  const gap = await ok('create_sketch', { ...two, dimensions: [{ a: 'A', b: 'B', value: '1 in' }] }, 'the same with "1 in"');
  check(gap?.dimensions?.[0]?.type === 'lldistance', `a distance (${gap?.dimensions?.[0]?.type})`);
  const slot = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'slot', id: 's', from: [0, -80], to: [4, -80], width: 1 }, { type: 'circle', id: 'k', center: [10, -80], radius: 1 }] }, 'a slot and a circle');
  const del = await ok('edit_sketch', { sketch: slot?.sketch, delete: ['s'] }, 'delete the slot by its id (it was "unknown reference")');
  check(del?.regions?.length === 1 && Array.isArray(del?.all_dimensions), `the circle is left, and every dimension is listed (${del?.regions?.length}, ${JSON.stringify(del?.all_dimensions)?.slice(0, 120)})`);

  // ---------------------------------------------------------------- steel: a member's far end, a beam on its side, sizes
  const col = await ok('create_sketch', { plane: 'XZ', geometry: [{ type: 'line', id: 'c', from: [200, 0], to: [200, 48] }] }, 'a column line 48 up on the front plane');
  const fr = await ok('add_feature', { command: 'fr.insert', inputs: { path: { sketch: col?.sketch, curves: 'all' }, section: 'C4X5.4', corners: 'none' } }, 'a channel on it');
  const mem = fr?.members?.[0];
  check(mem?.runs_along === 'Z' && near(mem?.from, [200, 0, 0]) && near(mem?.to, [200, 0, 48]), `the answer says where the member runs (${JSON.stringify(fr?.members)})`);
  const cb = fr?.bodies_created?.[0];
  const pe = await ok('add_feature', { command: 'fr.plate', inputs: { member: { body: cb }, end: 'end', t: '1/2 in', w: '6 in', l: '6 in', holes: '0' } }, 'a plate on the end of its line, by name (only the start could get one)');
  check(close(pe?.bodies?.[0]?.min?.[2], 48) && close(pe?.bodies?.[0]?.max?.[2], 48.5), `the plate is on top (${JSON.stringify(pe?.bodies?.[0])})`);
  const pn = await ok('add_feature', { command: 'fr.plate', inputs: { member: { body: cb, near: [200, 0, 47] }, t: '1/4 in', w: '5 in', l: '5 in', holes: '0' } }, 'a plate on the member picked near its top');
  check(close(pn?.bodies?.[0]?.min?.[2], 48), `on top too (${JSON.stringify(pn?.bodies?.[0])})`);
  const bl = await ok('create_sketch', { plane: 'XZ', geometry: [{ type: 'line', id: 'b', from: [210, 60], to: [270, 60] }] }, 'a beam line on the front plane');
  const wb = await ok('add_feature', { command: 'fr.insert', inputs: { path: { sketch: bl?.sketch, curves: 'all' }, section: 'W6X12', corners: 'none' } }, 'a W6x12 on it, no rotation');
  check(/lies on its side: its depth \(6\.03 in\) runs along Y\. Rotation \(rot\) 90 deg stands it up/.test(wb?.members?.[0]?.note || ''), `the answer says it lies on its side (${JSON.stringify(wb?.members)})`);
  await fails('add_feature', { command: 'fr.insert', inputs: { path: { sketch: bl?.sketch, curves: 'all' }, section: 'W6X13', corners: 'none' } }, /unknown steel size "W6X13"\. Sizes like it: W6X8\.5, W6X9, W6X12/, 'an unknown steel size lists sizes like it');

  // ---------------------------------------------------------------- sheet metal: edges on both faces, a contour of lines, convert
  const ss = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r', corner: [300, 0], size: [6, 4] }] }, 'a 6 x 4 sheet sketch');
  const sheet = await ok('add_feature', { command: 'sm.flange', inputs: { sel: { sketch: ss?.sketch }, rule: 'galv-18', op: 'new' } }, 'the sheet');
  const sn = sheet?.bodies_created?.[0];
  await fails('add_feature', { command: 'sm.flange', inputs: { sel: { body: sn, edges: { parallel: [1, 0, 0] } }, height: '1 in' } }, /edges parallel to \[1, 0, 0\] are on both faces of the sheet.*Add "on_face"/, 'edges parallel to X with no face (it flanged down from the bottom face\'s)');
  const fl = await ok('add_feature', { command: 'sm.flange', inputs: { sel: { body: sn, edges: { parallel: [1, 0, 0], on_face: { normal: [0, 0, 1] } } }, height: '1 in' } }, 'the top face\'s edges');
  check(fl?.flanges?.length === 2 && fl.flanges.every((x) => x.wall === '+Z'), `two flanges, both standing up (${JSON.stringify(fl?.flanges)})`);
  const ct = await ok('create_sketch', { plane: 'XZ', geometry: [{ type: 'line', id: 'a', from: [320, 2], to: [320, 0] }, { type: 'line', id: 'b', from: [320, 0], to: [324, 0] }, { type: 'line', id: 'c', from: [324, 0], to: [324, 2] }] }, 'a channel drawn as three lines');
  const ch = await ok('add_feature', { command: 'sm.contour', inputs: { path: { sketch: ct?.sketch, curves: 'all' }, rule: 'galv-16', dist: '12 in', op: 'new' } }, 'a contour flange on them (it was "must be one open chain")');
  check(ch?.bodies?.length === 1 && close(ch.bodies[0].size[1], 12, 1e-2), `a 12 in channel (${JSON.stringify(ch?.bodies)})`);
  const gp = await ok('create_sketch', { plane: 'XZ', geometry: [{ type: 'line', id: 'a', from: [340, 0], to: [344, 0] }, { type: 'line', id: 'b', from: [344.25, 0], to: [344.25, 2] }] }, 'two lines 1/4 apart');
  await fails('add_feature', { command: 'sm.contour', inputs: { path: { sketch: gp?.sketch, curves: 'all' }, rule: 'galv-16', dist: '12 in', op: 'new' } }, /2 separate pieces, not one chain: .*\(344, 0\) and \(344\.25, 0\), are 0\.25 in apart/, 'a gap in a contour says where');
  const cs = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r', corner: [360, 0], size: [4, 3] }] }, 'a 4 x 3 plate sketch');
  const cp = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: cs?.sketch }, d1: '0.0478 in', op: 'new' } }, 'an 18 ga plate');
  await fails('add_feature', { command: 'sm.convert', inputs: { face: { body: cp?.bodies_created?.[0], face: { normal: [1, 0, 0] } }, rule: 'galv-18' } }, /measures 4 in through the body.*pick one of the sheet's two broad faces/, 'Convert to Sheet Metal from an end face (it made a sheet 4 in thick)');

  // ---------------------------------------------------------------- two bolts on one face; their names; a joint-like name
  const bolts = await ok('add_feature', { command: 'part.insert', inputs: { part: '3/8-16 x 1-1/2 hex bolt', at: [{ body: pb, face: { normal: [0, 0, 1], near: [1, 3, 0.3125] } }, { body: pb, face: { normal: [0, 0, 1], near: [5, 3, 0.3125] } }] } }, 'a bolt at each of two spots on the plate top');
  const bn = bolts?.bodies_created || [];
  check(bn.length === 2 && bn[1] === `${bn[0]} (2)`, `two bolts, the second named "(2)" (${JSON.stringify(bn)})`);
  await fails('set_parameter', { name: 'Rev1', expression: '30 deg' }, /Rev1 is not a joint of this design, so it would be a new parameter that moves nothing/, 'a parameter named like a joint\'s place, with no joint');

  // ---------------------------------------------------------------- the takeoff: how much is read, refusals
  const job = { runs: [{ id: 'SA-M', pts: [[0, 0], [30, 0]], sizes: [[20, 12]] }, { id: 'SA-N', pts: [[0, 10], [30, 10]], sizes: [[16, 12]] }, { id: 'SA-P', pts: [[0, 20], [30, 20]], sizes: [[14, 10]] }] };
  const ld = await ok('takeoff', { action: 'load', takeoff: job }, 'a takeoff loaded (it plays)');
  check(/items are read/.test(ld?.read_note || '') || ld?.takeoff?.read === ld?.takeoff?.items, `the answer says how much is read (${ld?.read_note})`);
  const pr = await ok('takeoff', { action: 'problems' }, 'problems while it plays');
  if (pr?.complete === false) check(/\{"action": "all"\} reads the rest now/.test(pr.note || ''), `incomplete problems say so (${pr.note})`);
  await ok('takeoff', { action: 'all' }, 'read it all');
  const pc = await ok('takeoff', { action: 'problems' }, 'problems now');
  check(pc?.complete !== false, 'complete');
  await fails('takeoff', { action: 'edit', op: 'tee', pieces: [{ run: 'SA-M', kind: 'straight', seg: 0 }], point: [180, 0], side: 'up', size: '10x8' }, /^side: left or right \(looking along the run from its start\)/, 'tee side "up" (it was taken as left)');
  await fails('takeoff', { action: 'edit', op: 'scope', pieces: [{ run: 'SA-M', kind: 'line' }], key: 'floor' }, /scope: give value \(the tag's words, or "" to clear it\)/, 'scope with no value (it cleared the tag)');
  const stt = await ok('takeoff', { action: 'state' }, 'and the takeoff open is still the one before');
  check(stt?.takeoff?.items >= 3, `(${stt?.takeoff?.items} items)`);

  check(h.logs.filter((l) => l.includes('pageerror')).length === 0, `no page errors (${h.logs.filter((l) => l.includes('pageerror')).join(' | ').slice(0, 400)})`);
  await h.shot('flow92_end');
} catch (e) {
  console.log('FAIL exception', e.stack || e);
  process.exitCode = 1;
}
await h.close();
