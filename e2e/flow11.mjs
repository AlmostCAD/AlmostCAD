// AI control: drive JDCAD only through the automation API (what the MCP bridge calls) — parameters, sketches on planes
// and faces, extrude / cut / fillet with references, edits that ripple, describe_command, snapshots, measure, errors,
// busy refusal, undo / redo, sheet metal + flat pattern, steel frame + cut list, duct fittings, drawings, export.
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
/** A call that must succeed: returns its result, logs the error otherwise. */
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
/** A call that must fail with a message matching re. */
const fails = async (method, params, re, label) => {
  const r = await call(method, params);
  check(!r.ok && re.test(r.error || ''), `${label} -> ${r.ok ? 'succeeded?!' : r.error}`);
  return r;
};
const PI = Math.PI;

try {
  // ---------------------------------------------------------------- empty design
  let st = await ok('get_state');
  check(st.timeline.length === 0 && st.bodies.length === 0 && st.document.unsaved_changes === false, 'fresh design is empty');

  // ---------------------------------------------------------------- parameters + sketch + extrude
  await ok('set_parameter', { name: 'W', expression: '6 in', comment: 'plate width' });
  await ok('set_parameter', { name: 'T', expression: '2 in' });
  await fails('set_parameter', { name: 'd7', expression: '1 in' }, /model parameter/, 'user parameter named like d7 refused');
  await fails('set_parameter', { name: 'X', expression: '3 in +' }, /X = 3 in \+/, 'bad expression refused');

  const sk1 = await ok('create_sketch', {
    plane: 'XY',
    geometry: [
      { type: 'rectangle', id: 'plate', corner: 'origin', size: ['W', 4] },
      { type: 'circle', id: 'hole', center: [3, 2], diameter: 1 },
    ],
  });
  check(sk1?.sketch === 'Sketch1' && sk1.status === 'ok', `Sketch1 created (${sk1?.status})`);
  check(sk1?.regions.length === 2 && sk1.regions.filter((r) => r.outer).length === 1, 'two regions, one outer');
  check(sk1?.dimensions.length === 3 && sk1.dimensions[0].expression === 'W', `driving dims, width = W (${sk1?.dimensions.map((d) => d.expression)})`);
  check(sk1?.plane?.normal?.join() === '0,0,1', 'XY sketch normal +Z');

  const ex1 = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: 'T' } });
  check(ex1?.feature?.name === 'Extrude1' && ex1.feature.status === 'ok', 'Extrude1 ok');
  check(ex1?.bodies_created?.length === 1, `one body created (${JSON.stringify(ex1?.bodies_created)})`);
  const body = ex1?.bodies_created?.[0];
  let b = await ok('get_body', { body });
  near(b?.volume_in3, (24 - PI * 0.25) * 2, 1e-4, 'plate volume (6 x 4 - hole) x 2');
  check(b?.bbox?.size?.join() === '6,4,2', `bbox 6 x 4 x 2 (${b?.bbox?.size})`);

  // ---------------------------------------------------------------- sketch on a face with model points, cut
  const top = await ok('find_geometry', { body, kind: 'face', normal: [0, 0, 1] });
  check(top?.items?.length === 1 && Math.abs(top.items[0].center[2] - 2) < 1e-9, 'one top face at z = 2');
  const sk2 = await ok('create_sketch', {
    plane: { body, face: { normal: [0, 0, 1] } },
    geometry: [{ type: 'circle', id: 'pin', center: { world: [5, 3, 2] }, diameter: 0.5 }],
  });
  check(sk2?.regions?.length === 1, 'Sketch2 on the top face has one region');
  const ex2 = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: -2, op: 'cut' }, name: 'PinHole' });
  check(ex2?.feature?.name === 'PinHole', 'feature named on creation');
  b = await ok('get_body', { body });
  near(b?.volume_in3, (24 - PI * 0.25 - PI * 0.0625) * 2, 1e-4, 'second hole cut through at (5, 3)');
  const pinEdge = await ok('find_geometry', { body, kind: 'edge', type: 'CIRCLE', near: [5, 3, 2], limit: 1 });
  near(pinEdge?.items?.[0]?.radius, 0.25, 1e-6, 'the cut sits at the model point (5, 3)');
  near(Math.hypot(pinEdge.items[0].center[0] - 5, pinEdge.items[0].center[1] - 3), 0, 1e-6, 'hole center at x 5, y 3');

  // ---------------------------------------------------------------- fillet by edge references
  const corners = [[0, 0, 1], [6, 0, 1], [6, 4, 1], [0, 4, 1]].map((p) => ({ body, edge: { near: p } }));
  const fl = await ok('add_feature', { command: 'fillet', inputs: { edges: corners, r: 0.25 } });
  check(fl?.feature?.status === 'ok', 'Fillet1 ok');
  const filletLoss = 4 * (0.0625 - PI * 0.0625 / 4) * 2;
  b = await ok('get_body', { body });
  near(b?.volume_in3, (24 - PI * 0.25 - PI * 0.0625) * 2 - filletLoss, 1e-4, 'four corner fillets');

  // a failing feature comes off the timeline again; keep_on_error keeps it
  const n0 = (await ok('get_state')).timeline.length;
  // (0.86.0) the corners are round now: a point on one of a round's two edges, not between them (a tie is refused)
  const rounded = [[0.25, 0, 1], [6, 0.25, 1], [5.75, 4, 1], [0, 3.75, 1]].map((p) => ({ body, edge: { near: p } }));
  await fails('add_feature', { command: 'fillet', inputs: { edges: rounded, r: 5 } }, /failed.*removed again/, 'fillet r = 5 fails and is removed');
  check((await ok('get_state')).timeline.length === n0, 'timeline unchanged after the failed fillet');
  await fails('add_feature', { command: 'extrude', inputs: { d1: 2, op: 'new' } }, /Profiles \(profiles\) needs a selection/, 'missing profile reported by input');
  await fails('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, ext1: 'sideways' } }, /not one of distance, to \(To Object\), all/, 'bad option lists the choices');
  await fails('add_feature', { command: 'extrude', inputs: { wiggle: 1 } }, /no input "wiggle"/, 'unknown input lists the inputs');
  await fails('add_feature', { command: 'sketch.create' }, /create_sketch/, 'sketches point to create_sketch');

  // ---------------------------------------------------------------- parameters and edits ripple
  const sp = await ok('set_parameter', { name: 'W', expression: '8 in' });
  check(sp?.parameter?.value === 8 && sp.used_by.includes('Sketch1'), `W = 8 used by Sketch1 (${sp?.used_by})`);
  b = await ok('get_body', { body });
  near(b?.volume_in3, (32 - PI * 0.25 - PI * 0.0625) * 2 - filletLoss, 1e-4, 'W = 8 widens the plate');
  const ed = await ok('edit_feature', { feature: 'Extrude1', inputs: { d1: '3 in' } });
  check(ed?.feature?.status === 'ok', 'Extrude1 edited to 3 in');
  b = await ok('get_body', { body });
  near(b?.bbox?.size?.[2], 3, 1e-9, 'plate now 3 thick');
  near(b?.volume_in3, (32 - PI * 0.25) * 3 - PI * 0.0625 * 2 - 4 * (0.0625 - PI * 0.0625 / 4) * 3, 1e-4, 'blind pin hole 2 deep, fillets 3 tall');
  const ss = await ok('edit_sketch', { sketch: 'Sketch1', set_dimensions: [{ dimension: sk1.dimensions[2].parameter, value: 1.5 }] });
  check(ss?.status === 'ok', 'hole diameter set through edit_sketch');
  b = await ok('get_body', { body });
  near(b?.volume_in3, (32 - PI * 0.5625) * 3 - PI * 0.0625 * 2 - 4 * (0.0625 - PI * 0.0625 / 4) * 3, 1e-4, 'hole 1 1/2 dia');
  const add = await ok('edit_sketch', { sketch: 'Sketch1', geometry: [{ type: 'circle', id: 'hole2', center: [6.5, 1], radius: 0.25 }] });
  check(add?.names?.hole2 && add.names['plate.left'], 'edit_sketch keeps earlier names and adds new ones');
  const gs = await ok('get_sketch', { sketch: 'Sketch1' });
  check(gs?.circles?.length === 2 && gs.frame?.normal?.join() === '0,0,1' && gs.names['hole.center'], 'get_sketch lists circles, frame and names');

  // ---------------------------------------------------------------- describe, measure, snapshot
  const dc = await ok('describe_command', { command: 'extrude' });
  const ext1 = dc?.inputs?.find((i) => i.id === 'ext1');
  check(ext1?.options?.map((o) => o.value).join() === 'distance,to,all', 'extrude Extent Type options');
  check(dc?.inputs?.find((i) => i.id === 'profiles')?.accepts?.length === 2, 'profiles accept profiles and faces');
  check((await page.evaluate(() => window.jdcad.command)) === null, 'describe_command closed its dialog');
  const de = await ok('describe_command', { feature: 'Fillet1' });
  check(de?.inputs?.find((i) => i.id === 'r')?.expression === '0.25 in' && de.inputs.find((i) => i.id === 'edges').current.length === 4, 'edit dialog shows current values');
  const dm = await ok('describe_command', { command: 'fr.insert' });
  check(dm?.inputs?.some((i) => i.id === 'section' && i.hint) && dm.inputs.some((i) => i.id === 'anchor' && i.options.length >= 9), 'frame section picker described as inputs');

  // (0.86.0) the top and a floor below it both face up: outermost says the top
  const m = await ok('measure', { a: { body, face: { normal: [0, 0, 1], outermost: true } }, b: { body, face: { normal: [0, 0, -1] } } });
  near(m?.distance, 3, 1e-9, 'top to bottom face 3');
  check(m?.distance_display === '3"', `fractional display (${m?.distance_display})`);
  b = await ok('get_body', { body });
  near(b?.volume_in3, (32 - PI * 0.5625 - PI * 0.0625) * 3 - PI * 0.0625 * 2 - 4 * (0.0625 - PI * 0.0625 / 4) * 3, 1e-4, 'second sketch hole added by edit_sketch');
  const mv = await ok('measure', { a: { body } });
  near(mv?.volume_in3, b.volume_in3, 1e-9, 'measure a body = its volume');

  const camBefore = await page.evaluate(() => { const n = window.jdcad.vp.nav; return [n.yaw, n.pitch, n.dist, n.target.x, n.target.y, n.target.z, window.jdcad.vp.width]; });
  const snap = await ok('snapshot', { view: 'top', width: 640, height: 480 });
  const dims = await page.evaluate((b64) => new Promise((res) => { const im = new Image(); im.onload = () => res([im.width, im.height]); im.onerror = () => res(null); im.src = `data:image/png;base64,${b64}`; }), snap?.image || '');
  check(dims?.join() === '640,480', `snapshot is a 640 x 480 PNG (${dims})`);
  const camAfter = await page.evaluate(() => { const n = window.jdcad.vp.nav; return [n.yaw, n.pitch, n.dist, n.target.x, n.target.y, n.target.z, window.jdcad.vp.width]; });
  check(JSON.stringify(camBefore) === JSON.stringify(camAfter), 'the user camera and canvas size are restored');

  // ---------------------------------------------------------------- busy refusal
  await page.evaluate(() => window.jdcad.runCommand('chamfer'));
  await fails('add_feature', { command: 'extrude', inputs: {} }, /Chamfer command is open/, 'refuses while the user has a dialog open');
  await page.evaluate(() => window.jdcad.cancelCommand());

  // ---------------------------------------------------------------- rename, suppress, marker, delete, undo/redo
  await ok('rename', { feature: 'Fillet1', name: 'CornerRounds' });
  await fails('rename', { feature: 'CornerRounds', name: 'PinHole' }, /already named/, 'duplicate feature names refused');
  await ok('rename', { body, name: 'BasePlate' });
  st = await ok('get_state');
  check(st.bodies.some((x) => x.name === 'BasePlate') && st.timeline.some((f) => f.name === 'CornerRounds'), 'renamed body and feature');
  const sup = await ok('suppress_features', { features: ['CornerRounds'], suppressed: true });
  check(sup?.suppressed?.[0] === 'CornerRounds', 'suppressed');
  await ok('suppress_features', { features: ['CornerRounds'], suppressed: false });
  const mk = await ok('set_timeline_marker', { after: 'Extrude1' });
  check(mk?.rolled_back?.length === 3, `marker after Extrude1 rolls back 3 (${mk?.rolled_back})`);
  await ok('set_timeline_marker', { end: true });
  const del = await ok('delete_features', { features: ['Sketch2'] });
  check(del?.now_failing?.[0]?.feature === 'PinHole', `deleting Sketch2 breaks PinHole (${JSON.stringify(del?.now_failing)})`);
  const un = await ok('undo');
  check(un?.undone?.[0]?.startsWith('Delete'), 'undo the delete');
  st = await ok('get_state');
  check(st.timeline.find((f) => f.name === 'PinHole')?.status === 'ok', 'PinHole back to ok');
  await ok('redo');
  await ok('undo');
  const vis = await ok('set_visibility', { sketches: ['all'], visible: false });
  check(vis?.hidden?.sketches?.length === 2, 'hid both sketches');

  // ---------------------------------------------------------------- sheet metal
  // (0.112.0) new adds a tab: the design with unsaved changes stays open beside it (discard_unsaved still accepted)
  const nw = await ok('document', { action: 'new', discard_unsaved: true, name: 'Tray' });
  check(nw?.documents?.length === 2 && nw.documents.find((d) => !d.active)?.unsaved_changes === true && nw.documents.find((d) => d.active)?.name === 'Tray', `new: a tab of its own, the unsaved design stays open (${JSON.stringify(nw?.documents)})`);
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', corner: 'origin', size: [10, 6] }] });
  const base = await ok('add_feature', { command: 'sm.flange', inputs: { sel: { sketch: 'Sketch1' } } });
  check(base?.feature?.status === 'ok', `base flange ${base?.feature?.status}`);
  const sheet = base?.bodies_created?.[0];
  const sb = await ok('get_body', { body: sheet });
  check(sb?.kind === 'sheet' && sb.sheet_metal?.thickness > 0, `sheet metal body (${sb?.kind}, T ${sb?.sheet_metal?.thickness})`);
  const T = sb.sheet_metal.thickness;
  const fe = await ok('add_feature', { command: 'sm.flange', inputs: { sel: { body: sheet, edge: { near: [5, 0, T + 1] } }, height: 1.5 } });
  check(fe?.feature?.status === 'ok', `edge flange ${fe?.feature?.status} ${fe?.feature?.message || ''}`);
  const fp = await ok('flat_pattern', { body: sheet });
  check(fp?.bends?.length === 1 && fp.bends[0].angle_deg === 90, `flat pattern: one 90 deg bend (${JSON.stringify(fp?.bends)})`);
  check(fp?.blank?.height > 6 + 1 && fp.blank.height < 6 + 1.5 + T, `blank grows by the flange less bend deduction (${fp?.blank?.height})`);

  // ---------------------------------------------------------------- steel frame + cut list
  await ok('document', { action: 'new', discard_unsaved: true });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'polyline', id: 'f', points: [[0, 0], [24, 0], [24, 12], [0, 12]], closed: true }] });
  const fr = await ok('add_feature', { command: 'fr.insert', inputs: { path: { sketch: 'Sketch1', curves: 'all' }, section: 'hss2x2x1/4', corners: 'miter' } });
  check(fr?.feature?.status === 'ok' && fr.bodies_created?.length === 4, `four members (${fr?.bodies_created?.length})`);
  const cl = await ok('cut_list');
  check(cl?.items?.length === 2 && cl.items.every((i) => i.qty === 2 && /HSS2/i.test(i.section)), `cut list: 2 lengths x 2 (${JSON.stringify(cl?.items?.map((i) => [i.section, i.length, i.qty]))})`);
  check(cl?.items?.[0]?.end_cuts_deg?.join() === '45,45', `mitered ends (${cl?.items?.[0]?.end_cuts_deg})`);
  await fails('add_feature', { command: 'fr.insert', inputs: { path: { sketch: 'Sketch1', curves: 'all' }, section: 'HSS99X1' } }, /unknown steel size/, 'unknown steel size');

  // ---------------------------------------------------------------- duct fittings
  await ok('document', { action: 'new', discard_unsaved: true });
  const d1 = await ok('add_feature', { command: 'duct.straight', inputs: { conn: { point: [0, 0, 0] }, dir: '+X', W: 20, D: 12, L: 48 } }); // 0.85.0: a start point (no conn is refused)
  check(d1?.feature?.status === 'ok', `straight duct (${d1?.feature?.status} ${d1?.feature?.message || ''})`);
  const duct = d1?.bodies_created?.[0];
  const d2 = await ok('add_feature', { command: 'duct.radiusElbow', inputs: { conn: { body: duct, end: 'open' } } });
  check(d2?.feature?.status === 'ok', `elbow on the open end (${d2?.feature?.status} ${d2?.feature?.message || ''})`);
  const elbow = await ok('get_feature', { feature: d2?.feature?.name });
  check(elbow?.inputs?.place?.attach?.end === 'b', `attached to end b (${JSON.stringify(elbow?.inputs?.place)})`);
  const dw = await ok('get_feature', { feature: d2?.feature?.name });
  check(dw?.parameters?.some((p) => p.value === 20), 'elbow width follows the duct (20)');

  // ---------------------------------------------------------------- drawing + export (browser: downloads)
  const drw = await ok('create_drawing', { name: 'Duct drawing', parts_list: true });
  check(drw?.views?.length === 4 && drw.parts_list, `drawing with 4 views and a parts list (${drw?.views?.length})`);
  const ds = await ok('snapshot', { target: 'drawing', width: 1100, height: 850 });
  check(ds?.width === 1100 && ds.height === 712 && ds.image.length > 2000, `drawing snapshot ${ds?.width} x ${ds?.height}`);
  const dl = page.waitForEvent('download', { timeout: 10000 });
  const exp = await ok('export', { format: 'step', path: 'C:\\temp\\duct.step' });
  const file = await dl.catch(() => null);
  check(exp?.bytes > 1000 && file?.suggestedFilename() === 'duct.step', `STEP export (${exp?.bytes} bytes, ${file?.suggestedFilename()})`);
  await fails('export', { format: 'step', path: 'duct.step' }, /not absolute/, 'relative export path refused');
  const lst = await ok('list_commands');
  check(lst?.commands?.some((c) => c.id === 'duct.tee') && lst.commands.some((c) => c.id === 'sm.flange') && !lst.commands.some((c) => c.id === 'delete'), 'list_commands: modeling commands only');

  // the activity log keeps every call
  const logN = await page.evaluate(() => window.jdcad.automation.log.length);
  check(logN > 60, `activity log has the calls (${logN})`);
  h.check(h.logs.filter((l) => l.includes('pageerror')).length === 0, `no page errors (${h.logs.filter((l) => l.includes('pageerror')).join(' | ').slice(0, 400)})`);
  await h.shot('flow11_end');
} catch (e) {
  console.log('FAIL exception', e.stack || e);
  process.exitCode = 1;
}
await h.close();
