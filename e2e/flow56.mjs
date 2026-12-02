// Copy and Paste between designs (round 9) by hand: a plate made of a sketch, an extrude on a user parameter and a cut,
// with a name, a physical material and an appearance; a block beside it that is not copied. Ctrl+C on the plate, File
// > New, Ctrl+V: the plate's steps come in (named in the new design's numbering, with the parameter), Move/Copy opens
// on it (Esc leaves it where it was); the plate is the same (volume, name, material, appearance) and its steps are its
// own (the parameter changed makes it thicker); a second Ctrl+V and its move are one undo step; a component copied
// from the browser menu comes in as a component in the active one; the menus offer Copy and Paste; save + reopen;
// no console errors.
import { launch } from './harness.mjs';

const h = await launch({ width: 1400, height: 860 });
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const bodyId = (name) => page.evaluate((n) => { const a = window.jdcad; return [...a.vp.bodies.keys()].find((x) => a.doc.bodyState(x).name === n) || null; }, name);
const bodyNames = () => page.evaluate(() => { const a = window.jdcad; return [...a.vp.bodies.keys()].map((x) => a.doc.bodyState(x).name).sort(); });
const feats = () => page.evaluate(() => window.jdcad.doc.features.map((f) => f.name));
const toastText = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const canvasKey = async (key) => { await page.evaluate(() => window.jdcad.vp.dom.focus()); await page.keyboard.press(key); };
const cmdId = () => page.evaluate(() => window.jdcad.command?.def?.id || null);
const menuItems = () => page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map((m) => m.querySelector('.mi-label')?.textContent.trim()));
const closeMenus = () => page.keyboard.press('Escape');

try {
  // ---------------------------------------------------------------- the first design
  await ok('set_parameter', { name: 'thick', expression: '1/2 in' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [12, 8] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: 'thick', op: 'new' } }, 'the plate on "thick"');
  await ok('rename', { body: 'Body1', name: 'Plate' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'h', center: [3, 3], diameter: 2 }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '2 in', op: 'cut' } }, 'a hole cut through it');
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [20, 0], size: [4, 4] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch3' }, d1: '2 in', op: 'new' } }, 'the block');
  await ok('rename', { body: 'Body2', name: 'Block' });
  await ok('physical_material', { action: 'set', material: 'Aluminum 6061', bodies: ['Plate'] }, 'the plate in aluminum');
  await ok('appearance', { action: 'set', appearance: 'Steel - Black Oxide', bodies: ['Plate'] }, 'and black oxide');
  await ok('set_view', { view: 'iso' });
  const src = await ok('get_body', { body: 'Plate' });
  near(src?.volume_in3, 96 * 0.5 - Math.PI * 0.5, 1e-4, 'the plate: 12 x 8 x 1/2 less a 2" hole');
  const srcLook = await page.evaluate(async () => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((x) => a.doc.bodyState(x).name === 'Plate'); return { ap: a.appearanceShown(id), mat: a.doc.materialOf(id) }; });

  // ---------------------------------------------------------------- the menus offer Copy
  const plateId = await bodyId('Plate');
  await page.evaluate(() => { const b = window.jdcad.browser; b.open.bodies = true; b.render(); });
  const plateRow = page.locator('#browser .tree-row[data-body]:not([data-body=""])').filter({ has: page.locator('.tn:text-is("Plate")') });
  await plateRow.click({ button: 'right' });
  await page.waitForTimeout(200);
  const bm = await menuItems();
  check(bm[0] === 'Move/Copy…' && bm[1] === 'Copy', `the body menu: Move/Copy…, then Copy (${bm.slice(0, 3).join(', ')})`);
  await closeMenus();

  // ---------------------------------------------------------------- Ctrl+C on the picked plate
  await page.evaluate((id) => window.jdcad.setSelection([{ kind: 'body', bodyId: id }]), plateId);
  await canvasKey('Control+c');
  await page.waitForTimeout(200);
  const clip = await page.evaluate(() => { const c = window.jdcad.designClip; return c && { steps: c.steps.map((f) => f.name), bodies: c.keepBodies.length, params: Object.keys(c.params) }; });
  check(JSON.stringify(clip?.steps) === JSON.stringify(['Sketch1', 'Extrude1', 'Sketch2', 'Extrude2']), `the plate's steps copied, not the block's (${clip?.steps})`);
  check(clip?.params.includes('thick'), `with its parameter (${clip?.params})`);
  check(/Copied Plate \(4 steps\)/.test(await toastText()), `it says what was copied (${await toastText()})`);

  // ---------------------------------------------------------------- File > New, then something of its own
  await ok('document', { action: 'new', name: 'Second', discard_unsaved: true });
  check((await bodyNames()).length === 0, 'a new design');
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'q', corner: [-10, 0], size: [2, 2] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1 in', op: 'new' } }, 'its own block');
  await ok('set_parameter', { name: 'thick', expression: '3 in' });
  const undoBefore = await page.evaluate(() => window.jdcad.doc.history.undoStack.length);

  // ---------------------------------------------------------------- the root menu offers Paste; Ctrl+V
  await page.locator('#browser .tree-row').first().click({ button: 'right' });
  await page.waitForTimeout(200);
  check((await menuItems()).includes('Paste'), 'the design\'s own row: Paste');
  await closeMenus();
  await canvasKey('Control+v');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 30000 }).catch(() => {});
  check(await cmdId() === 'move', 'Move/Copy opens on what came in');
  const picked = await page.evaluate(() => window.jdcad.command?.bodies?.items.map((i) => window.jdcad.doc.bodyState(i.bodyId).name));
  check(JSON.stringify(picked) === JSON.stringify(['Plate']), `with the plate in it (${picked})`);
  await canvasKey('Escape');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {});
  await settle();
  check(JSON.stringify(await bodyNames()) === JSON.stringify(['Body1', 'Plate']), `Esc leaves it where it was: the plate and this design's block, no block of the first (${await bodyNames()})`);
  const f2 = await feats();
  check(JSON.stringify(f2) === JSON.stringify(['Sketch1', 'Extrude1', 'Sketch2', 'Extrude2', 'Sketch3', 'Extrude3']), `its steps at the end, named in this design's numbering (${f2})`);
  const P = await page.evaluate(() => Object.fromEntries(Object.entries(window.jdcad.doc.data.params).filter(([, p]) => p.user).map(([k, p]) => [k, p.expr])));
  check(P.thick === '3 in' && P.thick_2 === '1/2 in', `this design's "thick" left alone, the plate's as thick_2 (${JSON.stringify(P)})`);
  const got = await ok('get_body', { body: 'Plate' });
  near(got?.volume_in3, src?.volume_in3, 1e-6, 'the pasted plate is the same plate');
  check(JSON.stringify(got?.bbox) === JSON.stringify(src?.bbox), 'where it was in the first design');
  const look = await page.evaluate(async () => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((x) => a.doc.bodyState(x).name === 'Plate'); return { ap: a.appearanceShown(id), mat: a.doc.materialOf(id) }; });
  check(look.ap === srcLook.ap && look.mat === srcLook.mat, `its material and appearance came along (${JSON.stringify(look)})`);
  check(await page.evaluate(() => window.jdcad.doc.history.undoStack.length) === undoBefore + 1, 'the paste is one undo step');
  const errs = await page.evaluate(() => [...window.jdcad.regen.status.values()].filter((s) => s.status === 'error').length);
  check(errs === 0, 'no step has a problem');
  await h.shot('flow56_pasted');

  // ---------------------------------------------------------------- its steps are its own
  await ok('set_parameter', { name: 'thick_2', expression: '1 in' });
  const thicker = await ok('get_body', { body: 'Plate' });
  near(thicker?.volume_in3, 2 * src.volume_in3, 1e-4, 'thick_2 at 1": the pasted plate is twice as thick');
  await ok('undo', {});

  // ---------------------------------------------------------------- a second paste, moved: one undo step
  const before2 = await page.evaluate(() => ({ undo: window.jdcad.doc.history.undoStack.length, n: window.jdcad.doc.features.length }));
  await canvasKey('Control+v');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 30000 }).catch(() => {});
  await page.click('.cmd-dialog .seg:not(.seg-one) button:nth-child(2)');
  await page.waitForTimeout(250);
  const dy = page.locator('.cmd-dialog .drow:has(> label:text-is("Y Distance")) input');
  await dy.fill('10 in');
  await dy.press('Tab');
  await page.waitForTimeout(600);
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {});
  await settle();
  const plates = await page.evaluate(() => { const a = window.jdcad; return [...a.vp.bodies.keys()].filter((x) => a.doc.bodyState(x).name === 'Plate').length; });
  check(plates === 2, `two plates (${plates})`);
  const after2 = await page.evaluate(() => ({ undo: window.jdcad.doc.history.undoStack.length, n: window.jdcad.doc.features.length }));
  check(after2.n === before2.n + 5, `the paste's 4 steps and the move (${after2.n - before2.n})`);
  await ok('undo', {});
  await ok('undo', {});
  const back = await page.evaluate(() => { const a = window.jdcad; return [...a.vp.bodies.keys()].filter((x) => a.doc.bodyState(x).name === 'Plate').length; });
  check(back === 1 && (await feats()).length === before2.n, `Ctrl+Z twice: the move, then the paste (${back} plate)`);

  // ---------------------------------------------------------------- a component, copied from its menu
  await ok('add_feature', { command: 'component.new', inputs: { bodies: ['Body1'], name: 'Bracket' } }, 'a component of this design\'s block');
  await page.evaluate(() => { const b = window.jdcad.browser; for (const c of window.jdcad.components()) b.open[`comp:${c.id}`] = true; b.render(); });
  const compRow = page.locator('#browser .tree-row[data-comp]:not([data-comp=""])').filter({ has: page.locator('.tn:text-is("Bracket:1")') });
  await compRow.click({ button: 'right' });
  await page.waitForTimeout(200);
  const cm = await menuItems();
  check(cm.includes('Copy'), `the component menu: Copy (${cm.join(', ')})`);
  await page.locator('.menu .menu-item', { has: page.locator('.mi-label:text-is("Copy")') }).first().click();
  await page.waitForTimeout(200);
  check(/Copied Bracket/.test(await toastText()), `copied the component (${await toastText()})`);
  await ok('add_feature', { command: 'component.new', inputs: { name: 'Frame' } }, 'an empty component, active');
  await canvasKey('Control+v');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 30000 }).catch(() => {});
  check(await page.evaluate(() => window.jdcad.command?.object?.value) === 'comps', 'Move/Copy on the pasted component (Move Object: Components)');
  await canvasKey('Escape');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {});
  await settle();
  const comps = await page.evaluate(() => { const a = window.jdcad; return a.components().map((c) => `${a.compName(c.id)}<${c.parent ? a.compName(c.parent) : 'top'}`).sort(); });
  check(JSON.stringify(comps) === JSON.stringify(['Bracket<Frame', 'Bracket<top', 'Frame<top']), `the copy is in the active component (${comps})`);

  // ---------------------------------------------------------------- the marking menu
  await page.evaluate(() => { const a = window.jdcad; a.setSelection([]); a.emit('markingMenu', { x: 400, y: 300 }); });
  await page.waitForTimeout(200);
  const mm = await menuItems();
  check(mm.includes('Copy') && mm.includes('Paste'), `the marking menu lists Copy and Paste (${mm.join(', ')})`);
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.getElementById('mm')?.remove());

  // ---------------------------------------------------------------- save + reopen
  const saved = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await settle();
  const re = await ok('get_body', { body: 'Plate' });
  near(re?.volume_in3, src.volume_in3, 1e-6, 'reopened: the pasted plate');
  check(await page.evaluate(() => [...window.jdcad.regen.status.values()].every((s) => s.status !== 'error')), 'reopened: no step has a problem');

  if (h.logs.length) console.log(h.logs.join('\n'));
  check(!h.logs.length, 'no console errors');
} catch (e) {
  console.log('FAIL exception', e.stack || e);
  process.exitCode = 1;
} finally {
  await h.close();
}
