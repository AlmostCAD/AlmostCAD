// The fold view (#87, the motion work's second half), by hand: a tray (a base flange and two edge flanges) and a plain
// block. MOTION > Fold Animation lays the tray flat and folds it up (the block stays as it is); the Sliders panel's FOLD
// row and its Flat / Folded buttons; at 0 % the tray is drawn flat in its base's plane and the body itself is hidden,
// at 100 % the body is back; a command shows the parts as modeled (the panel says why) and Esc lets them fold again;
// nothing in the design changes (no undo step); no console errors.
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
const undoDepth = () => page.evaluate(() => window.jdcad.doc.history.undoStack.length);
/** What the fold view draws: per body, whether the body is hidden and the drawn fold's box (world). */
const foldState = () => page.evaluate(() => {
  const a = window.jdcad, vp = a.vp, out = {};
  for (const [id, d] of a.folder.drawn) {
    d.group.updateMatrixWorld(true);
    const box = d.mesh.geometry.boundingBox.clone().applyMatrix4(d.mesh.matrixWorld);
    out[a.doc.bodyState(id).name || id] = { bodyHidden: !vp.bodies.get(id).group.visible, min: box.min.toArray(), max: box.max.toArray() };
  }
  return { amount: a.folder.amount, shown: a.folder.shown(), drawn: out };
});
const panelText = () => page.evaluate(() => document.querySelector('#sliders .fpanel-body')?.innerText || '');

try {
  // ---------------------------------------------------------------- a tray and a block
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', corner: 'origin', size: [10, 6] }] });
  const base = await ok('add_feature', { command: 'sm.flange', inputs: { sel: { sketch: 'Sketch1' } } }, 'the base flange');
  const sheet = base?.bodies_created?.[0];
  const T = (await ok('get_body', { body: sheet }))?.sheet_metal?.thickness;
  await ok('add_feature', { command: 'sm.flange', inputs: { sel: { body: sheet, edge: { near: [5, 0, T + 1] } }, height: 2 } }, 'an edge flange');
  await ok('add_feature', { command: 'sm.flange', inputs: { sel: { body: sheet, edge: { near: [5, 6, T + 1] } }, height: 2 } }, 'the opposite flange');
  await ok('rename', { body: sheet, name: 'Tray' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', corner: [14, 0], size: [3, 3] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '3 in', op: 'new' } }, 'a block');
  await ok('rename', { body: 'Body2', name: 'Block' });
  await ok('set_view', { view: 'iso' });
  await settle();
  const tray = (await ok('get_body', { body: 'Tray' }))?.bbox;
  const u0 = await undoDepth();

  // ---------------------------------------------------------------- MOTION > Fold Animation
  const menu = await page.evaluate(() => window.jdcad.workspaces.design.tabs.find((t) => t.id === 'solid').groups.find((g) => g.label === 'MOTION').menu);
  check(menu.indexOf('motion.fold') === menu.indexOf('motion.explode') + 1, `MOTION menu: Fold Animation after Explode (${menu})`);
  const played = page.evaluate(() => window.jdcad.runCommand('motion.fold'));
  await page.waitForFunction(() => window.jdcad.folder.amount < 0.05 && window.jdcad.folder.drawn.size === 1, null, { timeout: 30000 }).catch(() => {});
  let st = await foldState();
  check(st.drawn.Tray && st.drawn.Tray.bodyHidden && !st.drawn.Block, `Fold Animation lays the tray flat, the body hidden; the block is no sheet metal (${JSON.stringify(Object.keys(st.drawn))})`);
  if (st.drawn.Tray) check(st.drawn.Tray.max[2] - st.drawn.Tray.min[2] < T + 0.05, `flat: as thin as the sheet (${(st.drawn.Tray.max[2] - st.drawn.Tray.min[2]).toFixed(4)})`);
  await h.shot('flow66_flat');
  await played;
  await page.waitForTimeout(400);
  st = await foldState();
  check(st.amount === 1 && Object.keys(st.drawn).length === 0, `then folded up to how it is modeled: the body is back (${st.amount})`);
  check(await page.evaluate(() => window.jdcad.sliders.open), 'the Sliders panel opens');

  // ---------------------------------------------------------------- the FOLD row
  check(/FOLD/.test(await panelText()) && await page.locator('#sliders .sl-row[data-fold]').count() === 1, 'the Sliders panel has a FOLD row');
  await page.fill('#sliders .sl-row[data-fold] .inp', '50');
  await page.press('#sliders .sl-row[data-fold] .inp', 'Enter');
  await page.waitForTimeout(800);
  st = await foldState();
  check(Math.abs(st.amount - 0.5) < 1e-9 && st.drawn.Tray, `typed 50 %: half folded (${st.amount})`);
  if (st.drawn.Tray) check(st.drawn.Tray.max[2] > T + 0.5 && st.drawn.Tray.max[2] < tray.max[2] - 0.3, `the flanges part way up (${st.drawn.Tray.max[2].toFixed(3)} of ${tray.max[2].toFixed(3)})`);
  await h.shot('flow66_half');
  await page.click('#sliders button:has-text("Flat")');
  await page.waitForFunction(() => !window.jdcad.folder.anim && window.jdcad.folder.amount === 0, null, { timeout: 15000 }).catch(() => {});
  st = await foldState();
  check(st.amount === 0 && st.drawn.Tray, 'Flat lays it flat');
  // a command shows the parts as modeled, the panel says why; Esc lets them fold again
  await page.evaluate(() => window.jdcad.runCommand('extrude'));
  await page.waitForTimeout(600);
  st = await foldState();
  check(st.shown === 1 && Object.keys(st.drawn).length === 0, 'a command open: the parts show as modeled');
  check(/Finish or cancel the open command/.test(await panelText()), 'the panel says why');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(600);
  st = await foldState();
  check(st.shown === 0 && st.drawn.Tray, 'Esc: flat again');
  await page.click('#sliders button:has-text("Folded")');
  await page.waitForFunction(() => !window.jdcad.folder.anim && window.jdcad.folder.amount === 1, null, { timeout: 15000 }).catch(() => {});
  st = await foldState();
  check(st.amount === 1 && Object.keys(st.drawn).length === 0, 'Folded: as modeled');
  check(await undoDepth() === u0, 'no undo step: the fold view is only a view');
  const after = (await ok('get_body', { body: 'Tray' }))?.bbox;
  check(JSON.stringify(after) === JSON.stringify(tray), 'the tray itself never changed');

  check(h.logs.length === 0, `no console errors${h.logs.length ? `: ${h.logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (err) {
  check(false, `flow66 crashed: ${err.message}`);
}
await h.close();
