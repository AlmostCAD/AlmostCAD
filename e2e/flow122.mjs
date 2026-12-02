// The solid feature tools of 0.113.0 (c113f), as a user: each command opened from its place in the ribbon (DESIGN >
// SOLID > CREATE / MODIFY) or its key, picks made by clicking the model in the canvas, values typed in the dialog's
// boxes, choices picked in its lists, OK clicked; then the model checked through the kernel:
//   - Chamfer: Distance and Angle (a 37.5° bevel on the plate's front edge), Ctrl+Z takes it back as one step
//   - Fillet: Radius Type Asymmetric (two distances), edited from the timeline (double-click) and changed; Type Rule
//     Fillet on the top face, Rounds Only
//   - Thread: cosmetic on a rod (the face's thread look drawn, its note kept for drawings), edited to Modeled (cut in)
//   - Hole: On Face (the top face, two edges, two offsets), Tap Type Tapped 3/8-16 UNC (the tap drill)
//   - Split Body by a face of another body (both pieces kept); Split Face (one body, one more face)
//   - Scale: Non Uniform, X 2; Draft 5°; Offset Face; Replace Face up to another body's top
//   - saved and opened again: the same bodies; Ctrl+K finds the new commands; no console errors
//   - (round 1 fixes) the Distance arrow of Distance and Angle on the narrower face (Flip moves it); through AI control:
//     a hole On Face keeps the offsets given, its drawing writes the thread note and draws thread lines, a modeled
//     Full Length thread keeps the rod, the shell of a box with every edge rounded is valid, Scale of a copy about its
//     corner by the vertex and by coordinates
import path from 'node:path';
import fs from 'node:fs';
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), timeout: 120000 }); };
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const ev = (fn, arg) => page.evaluate(fn, arg);
const settle = () => ev(() => window.jdcad.automation.settle());
const wait = (ms) => page.waitForTimeout(ms);
const vol = (id) => ev(async (b) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: b })).volume; }, id);
const faces = (id) => ev(async (b) => { const a = window.jdcad; return (await a.kernel.call('topoSigs', { index: a.doc.marker - 1, bodyId: b })).faces; }, id);
const bodies = () => ev(() => window.jdcad.bodyList.filter((b) => b.kind === 'solid').map((b) => b.id));
const status = () => ev(() => { const a = window.jdcad; const f = a.doc.features[a.doc.marker - 1]; const s = a.regen.status.get(f.id); return { type: f.type, name: f.name, status: s?.status, message: s?.message || '' }; });
const dialogOpen = () => ev(() => !!document.querySelector('.cmd-dialog'));

/** A model point's place on the page (the canvas' own corner added). */
const screen = (p) => ev((q) => { const a = window.jdcad; const s = a.vp.toScreen(q); const r = a.vp.renderer.domElement.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
/** A click on the model at a point (moved there first: the hover is what a click picks). */
async function clickAt(p) {
  const s = await screen(p);
  await page.mouse.move(s.x, s.y);
  await wait(150);
  await page.mouse.click(s.x, s.y);
  await wait(400);
}
/** A command from its ribbon group's menu (the group's label opens it), as a person does. */
async function fromMenu(group, label) {
  await page.click(`.tb-group[data-group="${group}"] .tb-group-label`);
  await wait(250);
  const item = page.locator('.menu .menu-item', { hasText: new RegExp(`^\\s*${label}\\s*$`) }).first();
  await item.click();
  await page.waitForSelector('.cmd-dialog', { timeout: 30000 });
  await wait(400);
}
/** A dialog row by its label: type into its box, pick in its list, tick its box. */
const anyRow = (label) => page.locator('.cmd-dialog .drow', { has: page.locator(`label:text-is("${label}")`) }).first();
const row = (label) => page.locator('.cmd-dialog .drow:visible', { has: page.locator(`label:text-is("${label}")`) }).first();
async function type(label, text) { const i = row(label).locator('input.inp'); await i.fill(text); await i.dispatchEvent('input'); await wait(250); }
async function choose(label, optionText) { await row(label).locator('select').selectOption({ label: optionText }); await wait(300); }
async function tick(label, on) { const c = row(label).locator('input[type=checkbox]'); if ((await c.isChecked()) !== on) await c.click(); await wait(250); }
async function activate(label) { await row(label).locator('.selinp').click(); await wait(200); }
async function okDialog() {
  await page.waitForFunction(() => { const b = document.querySelector('.cmd-dialog .btn.primary'); return b && !b.disabled; }, null, { timeout: 60000 });
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !document.querySelector('.cmd-dialog'), null, { timeout: 120000 });
  await settle();
}
const undo = async () => { await page.keyboard.press('Control+z'); await settle(); await wait(300); };

try {
  // ---------------------------------------------------------------- the parts to work on (made through AI control)
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'plate', corner: 'origin', size: [4, 2] }] }, 'a 4 x 2 sketch');
  const ext = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1 in' } }, 'the plate, 1 in');
  let plate = ext?.bodies_created?.[0];
  let rod = (await ok('add_feature', { command: 'cylinder', inputs: { dia: '1/2 in', h: '2 in', op: 'new' } }, 'a 1/2" rod'))?.bodies_created?.[0];
  await ok('add_feature', { command: 'move', inputs: { bodies: [rod], type: 'translate', dx: 6, dy: 1, dz: 0 } }, 'the rod put beside the plate');
  const sk2 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'cutter', corner: [2, 4], size: [1, 1] }] }, 'a block sketch');
  let blk = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '1.5 in', op: 'new' } }, 'a block 1.5 tall, off the plate'))?.bodies_created?.[0];
  check(!!plate && !!rod && !!blk && !!sk2, `three bodies (${plate}, ${rod}, ${blk})`);
  // (the kernel's ids of the bodies AI control names)
  const idOf = (n) => ev((x) => { const a = window.jdcad; return [...a.vp.bodies.keys()].find((id) => id === x || a.doc.bodyState(id).name === x) || x; }, n);
  [plate, rod, blk] = [await idOf(plate), await idOf(rod), await idOf(blk)];
  await ev(() => { const a = window.jdcad; a.vp.nav.setView({ x: 1, y: -1, z: 0.8 }, { x: 0, y: 0, z: 1 }); a.vp.fitAll(); });
  const sp = await screen([2, 0, 1]);
  check(Number.isFinite(sp.x) && Number.isFinite(sp.y), `model points have a place on the page (${JSON.stringify(sp)})`);
  await wait(800);
  const v0 = await vol(plate);
  near(v0, 8, 1e-6, 'the plate is 8 cubic inches');

  // ---------------------------------------------------------------- Chamfer: Distance and Angle
  await page.click('.tb-group[data-group="MODIFY"] [data-cmd="chamfer"]');
  await page.waitForSelector('.cmd-dialog');
  await clickAt([2, 0, 1]);
  await choose('Chamfer Type', 'Distance and Angle');
  check(await row('Angle').isVisible() && !(await anyRow('Distance 2').isVisible()), 'Distance and Angle: the Angle row, no Distance 2');
  // (round 1) the arrow shows where Distance goes: down the plate's front face (the narrower face at the edge)
  await page.waitForFunction(() => window.jdcad.command?.arrow?.arrow?.dir, null, { timeout: 30000 });
  let arrowDir = await ev(() => window.jdcad.command.arrow.arrow.dir.toArray().map((x) => Math.round(x * 1e6) / 1e6));
  check(Math.abs(arrowDir[2] + 1) < 1e-6, `the Distance arrow points down the edge face (${arrowDir})`);
  await tick('Flip', true);
  await page.waitForFunction(() => Math.abs(window.jdcad.command?.arrow?.arrow?.dir?.y - 1) < 1e-6, null, { timeout: 30000 }).catch(() => {});
  arrowDir = await ev(() => window.jdcad.command.arrow.arrow.dir.toArray().map((x) => Math.round(x * 1e6) / 1e6));
  check(Math.abs(arrowDir[1] - 1) < 1e-6, `Flip: the arrow goes across the top (${arrowDir})`);
  await tick('Flip', false);
  await type('Distance', '0.5');
  await type('Angle', '37.5 deg');
  await shot('122-chamfer');
  await okDialog();
  let st = await status();
  check(st.type === 'chamfer' && st.status === 'ok', `Chamfer1 builds (${JSON.stringify(st)})`);
  const bevel = 4 * 0.5 * 0.5 * Math.tan(37.5 * Math.PI / 180) / 2;
  near(v0 - (await vol(plate)), bevel, 1e-5, 'the 37.5° bevel 1/2 down the edge takes its wedge off');
  await undo();
  near(await vol(plate), v0, 1e-9, 'Ctrl+Z: the chamfer gone in one step');

  // ---------------------------------------------------------------- Fillet: Asymmetric, edited; Rule Fillet
  await page.keyboard.press('f');
  await page.waitForSelector('.cmd-dialog');
  await clickAt([2, 0, 1]);
  await choose('Radius Type', 'Asymmetric');
  check(await row('Distance 1').isVisible() && await row('Distance 2').isVisible() && !(await anyRow('Radius').isVisible()), 'Asymmetric: Distance 1 and 2, no Radius');
  await type('Distance 1', '1/4');
  await type('Distance 2', '1/2');
  await okDialog();
  st = await status();
  check(st.type === 'fillet' && st.status === 'ok', `Fillet1 (Asymmetric) builds (${JSON.stringify(st)})`);
  near(v0 - (await vol(plate)), (1 - Math.PI / 4) * 0.125 * 4, 1e-5, 'a quarter ellipse 1/4 x 1/2 taken off');
  const fid = await ev(() => window.jdcad.doc.features[window.jdcad.doc.marker - 1].id);
  await page.dblclick(`.tl-item[data-id="${fid}"]`);
  await page.waitForSelector('.cmd-dialog');
  await wait(600);
  check(await ev(() => document.querySelector('.cmd-dialog select')?.value) === 'fillet' && await row('Distance 2').isVisible(), 'Edit Feature: the dialog opens on Asymmetric');
  await type('Distance 2', '3/8');
  await okDialog();
  near(v0 - (await vol(plate)), (1 - Math.PI / 4) * 0.25 * 0.375 * 4, 1e-5, 'edited to 1/4 x 3/8');
  await undo(); await undo();
  near(await vol(plate), v0, 1e-9, 'two undos: the plate as it was');
  await page.keyboard.press('f');
  await page.waitForSelector('.cmd-dialog');
  await choose('Type', 'Rule Fillet');
  check(await row('Faces/Bodies').isVisible() && !(await anyRow('Edges').isVisible()), 'Rule Fillet: Faces/Bodies, no Edges');
  await clickAt([1.5, 1, 1]);
  await choose('Rounds/Fillets', 'Rounds Only');
  await type('Radius', '1/8');
  await okDialog();
  st = await status();
  check(st.status === 'ok', `Rule Fillet builds (${JSON.stringify(st)})`);
  near(v0 - (await vol(plate)), (1 - Math.PI / 4) * (1 / 64) * 12, 3e-3, 'the top face\'s four edges rounded 1/8');
  await undo();

  // ---------------------------------------------------------------- Thread: cosmetic, then modeled
  await fromMenu('CREATE', 'Thread');
  await clickAt([6.25, 1, 1.8]);
  await wait(800);
  check(await ev(() => document.querySelector('.cmd-dialog .drow select[class="inp"]') !== null), 'the Thread dialog with its lists');
  const des = await row('Designation').locator('select').inputValue();
  check(des === '1/2-13 UNC', `the size that fits the 1/2" rod is offered (${des})`);
  await okDialog();
  st = await status();
  check(st.type === 'thread' && st.status === 'ok', `Thread1 (cosmetic) builds (${JSON.stringify(st)})`);
  const rv = await vol(rod);
  near(rv, Math.PI * 0.0625 * 2, 1e-6, 'cosmetic: the rod keeps its size');
  check(await ev(() => window.jdcad.threadLook.meshes().length) >= 1, 'the thread look is drawn on the rod');
  check(await ev(() => window.jdcad.doc.features[window.jdcad.doc.marker - 1].note) === '1/2-13 UNC-2A', 'its note for drawings: 1/2-13 UNC-2A');
  await shot('122-thread-cosmetic');
  const tid = await ev(() => window.jdcad.doc.features[window.jdcad.doc.marker - 1].id);
  await page.dblclick(`.tl-item[data-id="${tid}"]`);
  await page.waitForSelector('.cmd-dialog');
  await wait(500);
  await tick('Modeled', true);
  await tick('Full Length', false);
  await type('Thread Length', '3/4');
  await okDialog();
  st = await status();
  check(st.status === 'ok', `Thread1 modeled builds (${JSON.stringify(st)})`);
  check((await vol(rod)) < rv - 0.003, 'modeled: the groove is cut into the rod');
  await undo();

  // ---------------------------------------------------------------- Hole: On Face, Tapped
  await page.keyboard.press('h');
  await page.waitForSelector('.cmd-dialog');
  await choose('Placement', 'On Face');
  await clickAt([1, 1, 1]);
  await clickAt([2.5, 0, 1]);
  await clickAt([0, 1.5, 1]);
  await type('Offset 1', '0.75');
  await type('Offset 2', '1.25');
  await choose('Tap Type', 'Tapped');
  await choose('Size', '3/8');
  check(await row('Designation').locator('select').inputValue() === '3/8-16 UNC', 'Size 3/8: 3/8-16 UNC first');
  check(!(await anyRow('Diameter').isVisible()), 'a tapped hole takes its drill from the thread: no Diameter row');
  await choose('Extents', 'Distance');
  await type('Depth', '3/4');
  await type('Thread Depth', '1/2');
  await shot('122-hole-tapped');
  await okDialog();
  st = await status();
  check(st.type === 'hole' && st.status === 'ok', `Hole1 tapped on face builds (${JSON.stringify(st)})`);
  const wall = (await faces(plate)).find((f) => f.t === 'CYLINDRE');
  check(!!wall && Math.abs(wall.r - 0.3125 / 2) < 1e-6, `the tap drill's wall (5/16): r ${wall?.r}`);
  check(!!wall && Math.abs(wall.ap[0] - 1.25) < 1e-6 && Math.abs(wall.ap[1] - 0.75) < 1e-6, `at 1.25 from the left edge and 0.75 from the front (${wall?.ap})`);
  await undo();

  // ---------------------------------------------------------------- Split Body, Split Face
  await fromMenu('MODIFY', 'Split Body');
  await clickAt([1, 1, 1]);
  await activate('Splitting Tool');
  await clickAt([3, 4.5, 0.75]);
  await okDialog();
  st = await status();
  check(st.type === 'splitbody' && st.status === 'ok', `Split Body builds (${JSON.stringify(st)})`);
  const all = await bodies();
  check(all.length === 4, `the plate in two pieces, both kept (${all.length} bodies)`);
  const parts = await Promise.all(all.filter((b) => b !== rod && b !== blk).map(vol));
  check(parts.length === 2 && Math.abs(parts[0] + parts[1] - 8) < 1e-6, `the two pieces make the plate (${parts})`);
  await undo();
  await fromMenu('MODIFY', 'Split Face');
  await clickAt([1, 1, 1]);
  await activate('Splitting Tool');
  await clickAt([3, 4.5, 0.75]);
  await okDialog();
  st = await status();
  check(st.status === 'ok' && (await faces(plate)).length === 7 && (await bodies()).length === 3, `Split Face: one body, seven faces (${JSON.stringify(st)})`);
  await undo();

  // ---------------------------------------------------------------- Scale, Draft, Offset Face, Replace Face
  await fromMenu('MODIFY', 'Scale');
  await clickAt([2.5, 4.5, 1.5]);
  await choose('Scale Type', 'Non Uniform');
  await type('X Scale', '2');
  await okDialog();
  st = await status();
  check(st.type === 'scale' && st.status === 'ok', `Scale builds (${JSON.stringify(st)})`);
  near(await vol(blk), 3, 1e-6, 'the block twice as long in X');
  await undo();
  await fromMenu('MODIFY', 'Draft');
  // the fixed plane: the block's top (z 1.5), no origin plane in front of it from this view
  await clickAt([2.5, 4.5, 1.5]);
  await clickAt([2, 0, 0.5]);
  const dp = await ev(() => { const c = window.jdcad.command; return { plane: c.plane.items.map((i) => [i.kind, i.i]), faces: c.faces.items.map((i) => [i.kind, i.i]) }; });
  check(dp.plane.length === 1 && dp.plane[0][0] === 'face' && dp.faces.length === 1, `Draft: the block's top as the fixed plane, the plate's front face to draft (${JSON.stringify(dp)})`);
  await type('Angle', '5 deg');
  await okDialog();
  st = await status();
  check(st.type === 'draft' && st.status === 'ok', `Draft builds (${JSON.stringify(st)})`);
  near(Math.abs((await vol(plate)) - v0), 4 * Math.tan(5 * Math.PI / 180), 1e-5, 'the front face tilted 5° about the line 1.5 up');
  await undo();
  await fromMenu('MODIFY', 'Offset Face');
  await clickAt([1, 1, 1]);
  await type('Distance', '1/4');
  await okDialog();
  near(await vol(plate), 10, 1e-6, 'Offset Face: the top 1/4 up');
  await undo();
  await fromMenu('MODIFY', 'Replace Face');
  await clickAt([1, 1, 1]);
  await activate('Target Faces');
  await clickAt([2.5, 4.5, 1.5]);
  await okDialog();
  st = await status();
  check(st.type === 'replaceface' && st.status === 'ok', `Replace Face builds (${JSON.stringify(st)})`);
  near(await vol(plate), 12, 1e-6, 'the plate\'s top carried up to the block\'s top (1.5)');

  // ---------------------------------------------------------------- saved and opened again; Ctrl+K
  const before = await vol(plate);
  const saved = await ev(() => window.jdcad.doc.serialize());
  await ev(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await settle();
  near(await vol(plate), before, 1e-9, 'saved and opened again: the same plate');
  // the hub's command palette (Ctrl+K) lists what this page hands it: every new command with its place
  const pal = await ev(() => window.__almostProgram.palette({ kind: 'list' }));
  for (const [id, where] of [['thread', 'CREATE'], ['draft', 'MODIFY'], ['scale', 'MODIFY'], ['offsetface', 'MODIFY'], ['replaceface', 'MODIFY'], ['splitface', 'MODIFY'], ['splitbody', 'MODIFY']]) {
    const r = (pal || []).find((x) => x.id === id);
    check(!!r && r.where.includes(`SOLID › ${where}`), `Ctrl+K lists ${id} at ${r?.where}`);
  }

  // ---------------------------------------------------------------- round 1 fixes, through AI control
  // (1) a hole On Face keeps the offsets it is given (they were measured again from the face's middle)
  const hb = (await ok('add_feature', { command: 'box', inputs: { w: '12 in', l: '8 in', h: '3/4 in', op: 'new' } }, 'a 12 x 8 plate'))?.bodies_created?.[0];
  await ok('add_feature', { command: 'move', inputs: { bodies: [hb], type: 'translate', dx: 0, dy: -20, dz: 0 } }, 'put aside');
  const fg = async (q) => (await call('find_geometry', q)).result?.items || [];
  const hTop = (await fg({ body: hb, kind: 'face', normal: [0, 0, 1] }))[0]?.index;
  const hE1 = (await fg({ body: hb, kind: 'edge', direction: [1, 0, 0], near: [0, -24, 0.75], limit: 1 }))[0]?.index;
  const hE2 = (await fg({ body: hb, kind: 'edge', direction: [0, 1, 0], near: [-6, -20, 0.75], limit: 1 }))[0]?.index;
  await ok('add_feature', { command: 'hole', inputs: { placement: 'face', face: { body: hb, face: hTop }, ref1: { body: hb, edge: hE1 }, offset1: '1 in', ref2: { body: hb, edge: hE2 }, offset2: '1.5 in', tap: 'tapped', size: '1/2', designation: '1/2-13 UNC', extent: 'all' } }, 'a tapped hole On Face, offsets 1 and 1 1/2');
  const hw = (await fg({ body: hb, kind: 'face', type: 'CYLINDRE' }))[0];
  check(!!hw && Math.abs(hw.center[0] - (-6 + 1.5)) < 1e-6 && Math.abs(hw.center[1] - (-24 + 1)) < 1e-6, `the hole 1 1/2 from the left edge and 1 from the front (${hw?.center})`);
  // (3) its drawing: thread lines and the note, quickly
  let t0 = Date.now();
  const dr = await ok('create_drawing', { bodies: [hb], new_drawing: true, dimensions: true }, 'a drawing of the tapped plate');
  await page.waitForTimeout(1500);
  const texts = await ev(() => [...document.querySelectorAll('svg text')].map((e) => e.textContent).join(' '));
  check(/1\/2-13 UNC-2B/.test(texts), `the drawing writes the thread note (${dr ? 'made' : 'no drawing'}, ${Date.now() - t0} ms)`);
  check(await ev(() => document.querySelectorAll('svg path.thread').length) >= 1, 'the thread lines are drawn');
  // (2) a modeled thread the whole length of a rod: the body is kept, threaded
  const tr = (await ok('add_feature', { command: 'cylinder', inputs: { dia: '1/2 in', h: '2 in', op: 'new' } }, 'a 1/2 x 2 rod'))?.bodies_created?.[0];
  await ok('add_feature', { command: 'move', inputs: { bodies: [tr], type: 'translate', dx: 20, dy: 0, dz: 0 } }, 'put aside');
  const trv = await vol(await idOf(tr));
  const side = (await fg({ body: tr, kind: 'face', type: 'CYLINDRE' }))[0]?.index;
  t0 = Date.now();
  await ok('add_feature', { command: 'thread', inputs: { faces: [{ body: tr, face: side }], modeled: true, full: true, size: '1/2', designation: '1/2-13 UNC' } }, 'a modeled thread, Full Length');
  st = await status();
  const trv2 = await vol(await idOf(tr));
  check(st.status === 'ok' && trv2 < trv - 0.03 && trv2 > trv - 0.1, `Full Length: the groove the whole rod, the body kept (${trv} -> ${trv2}, ${Date.now() - t0} ms)`);
  // (8) a shell of a box with every edge rounded: a valid body
  const sb = (await ok('add_feature', { command: 'box', inputs: { w: '4 in', l: '4 in', h: '2 in', op: 'new' } }, 'a 4 x 4 x 2 box'))?.bodies_created?.[0];
  await ok('add_feature', { command: 'move', inputs: { bodies: [sb], type: 'translate', dx: 0, dy: 20, dz: 0 } }, 'put aside');
  await ok('add_feature', { command: 'fillet', inputs: { filletType: 'rule', rule: 'all', faces: [{ body: sb }], ruleR: '1/4 in', topology: 'both' } }, 'every edge rounded');
  const sTop = (await fg({ body: sb, kind: 'face', normal: [0, 0, 1] }))[0]?.index;
  await ok('add_feature', { command: 'shell', inputs: { faces: [{ body: sb, face: sTop }], t: '1/8 in', direction: 'inside' } }, 'shelled 1/8');
  st = await status();
  check(st.status === 'ok' && !/not valid/.test(st.message), `the shell of the rounded box is a valid body (${JSON.stringify(st)})`);
  // (9) Scale of a copy about one of its corners: by the vertex, and by its coordinates
  const cb = (await ok('add_feature', { command: 'box', inputs: { w: '2 in', l: '2 in', h: '1 in', op: 'new' } }, 'a 2 x 2 x 1 block'))?.bodies_created?.[0];
  await ok('add_feature', { command: 'move', inputs: { bodies: [cb], type: 'translate', dx: -20, dy: 0, dz: 0, copy: true } }, 'a copy of it 20 in over');
  const copy = (await call('get_state')).result.bodies.at(-1).name;
  const vs = await fg({ body: copy, kind: 'vertex', limit: 20 });
  const lo = vs.reduce((m, v) => (v.point[0] + v.point[1] + v.point[2] < m.point[0] + m.point[1] + m.point[2] ? v : m), vs[0]);
  for (const [how, point] of [['the vertex', { body: copy, vertex: lo?.index }], ['coordinates', lo?.point]]) {
    await ok('add_feature', { command: 'scale', inputs: { entities: [copy], point, s: 2 } }, `scaled 2x about its corner (${how})`);
    const b = (await call('get_body', { body: copy })).result?.bbox;
    check(!!b && b.min.every((x, k) => Math.abs(x - lo.point[k]) < 1e-6) && Math.abs(b.size[0] - 4) < 1e-6, `about ${how}: the corner stays put, twice the size (${b?.min} ${b?.size})`);
    await call('undo');
  }

  const errs = h.logs.filter((l) => /\[(error|pageerror)\]/.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow122 stopped: ${e.message}`);
  console.log(h.logs.slice(-10).join('\n'));
} finally {
  await h.close();
}
