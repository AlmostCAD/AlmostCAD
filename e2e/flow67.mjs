// Linked copies (#88) by hand: a plate made a component, Bracket; Copy from its browser menu, Ctrl+V: a linked copy
// "Bracket:2" with Move/Copy open on it (Esc leaves it on top); moved 10" by automation; a hole cut through the copy shows
// on both (the bracket's own volume drops); the browser rows (labels, the link mark), get_state's linked_copy_of, the
// parts list's quantity 2; the copy's body renamed renames both, the copy renamed renames the component; Paste New
// (Ctrl+Shift+V) gives a separate copy, "<name> (1)", whose change leaves the bracket alone; automation paste with a
// move (":3"); drag and drop in the browser (a body into a component; a copy's body refused, with the reason); Delete
// Component of the first leaves its copies working; undo brings it back; save + reopen; no console errors.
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
const toastText = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const canvasKey = async (key) => { await page.evaluate(() => window.jdcad.vp.dom.focus()); await page.keyboard.press(key); };
const cmdId = () => page.evaluate(() => window.jdcad.command?.def?.id || null);
const menuItems = () => page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map((m) => m.querySelector('.mi-label')?.textContent.trim()));
const comps = async () => (await ok('get_state'))?.components || [];
const volumeOf = (id) => page.evaluate(async (b) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: b })).volume; }, id);
const bboxOf = (id) => page.evaluate(async (b) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: b })).bbox; }, id);
/** The bodies drawn now: [{ id, name, comp, mirror }] */
const bodies = () => page.evaluate(() => { const a = window.jdcad; return (a.bodyList || []).filter((b) => a.vp.bodies.has(b.id)).map((b) => ({ id: b.id, name: a.doc.bodyState(b.id).name, comp: b.comp || null, mirror: b.mirror || null })); });
const rowOf = (label) => page.locator('#browser .tree-row').filter({ has: page.locator(`.tn:text-is("${label}")`) }).first();
const openAll = () => page.evaluate(() => { const b = window.jdcad.browser; for (const k of Object.keys(b.open)) b.open[k] = true; b.render(); });
/** Components and bodies open, the rest shut: the rows to drag between fit in the browser at once. */
const openParts = () => page.evaluate(() => { const b = window.jdcad.browser; for (const k of Object.keys(b.open)) b.open[k] = !/origin|views|settings|sketches|construction/i.test(k); b.render(); });

try {
  // ---------------------------------------------------------------- a bracket
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [6, 2] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } }, 'the plate');
  await ok('rename', { body: 'Body1', name: 'Plate' });
  await ok('component', { action: 'from_bodies', bodies: ['Plate'] }, 'the plate made a component');
  await ok('component', { action: 'rename', component: 'Plate', name: 'Bracket' });
  await ok('set_view', { view: 'iso' });
  await settle();
  const plate = (await bodies()).find((b) => b.name === 'Plate');
  const v0 = await volumeOf(plate.id);
  near(v0, 6, 1e-6, 'the plate is 6 x 2 x 1/2');

  // ---------------------------------------------------------------- Copy from the browser menu, Ctrl+V
  await openAll();
  await rowOf('Bracket:1').click({ button: 'right' });
  await page.waitForTimeout(200);
  const m1 = await menuItems();
  check(m1.includes('Copy') && !m1.includes('Paste'), `the component menu: Copy, no Paste yet (${m1.join(', ')})`);
  await page.locator('.menu .menu-item').filter({ has: page.locator('.mi-label:text-is("Copy")') }).first().click();
  await page.waitForTimeout(200);
  check(/Copied Bracket/.test(await toastText()), `it says what was copied (${await toastText()})`);
  const undo0 = await page.evaluate(() => window.jdcad.doc.history.undoStack.length);
  await canvasKey('Control+v');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 30000 }).catch(() => {});
  check(await cmdId() === 'move', 'Move/Copy opens on the copy');
  check(/linked/.test(await toastText()), `it says the copy is linked (${await toastText()})`);
  await h.shot('flow67_pasted');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {});
  await settle();
  check(await page.evaluate(() => window.jdcad.doc.history.undoStack.length) === undo0 + 1, 'the paste is one undo step');
  let cs = await comps();
  const c2 = cs.find((c) => c.name === 'Bracket:2');
  check(!!c2 && c2.linked_copy_of === 'Bracket:1', `get_state: Bracket:2, a linked copy of Bracket:1 (${JSON.stringify(cs)})`);
  let bs = await bodies();
  const copyBody = bs.find((b) => b.mirror && b.mirror.root === plate.id);
  check(!!copyBody && copyBody.name === 'Plate', `the copy holds the plate, named as it is (${copyBody?.name})`);
  const bb0 = await bboxOf(copyBody.id);
  near(bb0.min[0], 0, 1e-6, 'Esc: the copy stays on top of the bracket');

  // ---------------------------------------------------------------- moved; a hole cut through the copy shows on both
  await ok('add_feature', { command: 'move', inputs: { comps: ['Bracket:2'], type: 'translate', dx: '10 in' } }, 'the copy moved 10"');
  const bb1 = await bboxOf(copyBody.id);
  near(bb1.min[0], 10, 1e-6, 'the copy moved');
  near((await bboxOf(plate.id)).min[0], 0, 1e-6, 'the bracket stayed');
  const sk2 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'h', center: [13, 1], diameter: 0.5 }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk2?.sketch }, d1: '2 in', op: 'cut' } }, 'a hole cut where the copy is');
  const hole = Math.PI * 0.25 * 0.25 * 0.5;
  near(await volumeOf(plate.id), v0 - hole, 1e-6, 'the bracket itself has the hole');
  near(await volumeOf(copyBody.id), v0 - hole, 1e-6, 'and so does the copy');
  await h.shot('flow67_hole_on_both');

  // ---------------------------------------------------------------- the browser, the parts list
  await openAll();
  const row2 = await page.evaluate(() => { const r = [...document.querySelectorAll('#browser .tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'Bracket:2'); return r ? { mark: r.querySelector('.tstatus')?.title || '' } : null; });
  check(!!row2 && /A linked copy of Bracket/.test(row2.mark), `the browser: Bracket:2 with the link mark (${row2?.mark})`);
  const bom = await ok('bill_of_materials');
  const other = (bom?.sections || []).find((s) => s.section === 'OTHER BODIES')?.items || [];
  check(other.some((r) => r.description === 'Plate' && r.qty === 2), `the parts list: Plate x 2 (${JSON.stringify(other.map((r) => [r.description, r.qty]))})`);

  // ---------------------------------------------------------------- names
  await ok('rename', { body: copyBody.id, name: 'Lug' }, 'the copy\'s body renamed');
  bs = await bodies();
  check(bs.filter((b) => b.name === 'Lug').length === 2 && !bs.some((b) => b.name === 'Plate'), `both are Lug now (${bs.map((b) => b.name)})`);
  await ok('component', { action: 'rename', component: 'Bracket:2', name: 'Hanger' }, 'the copy renamed');
  cs = await comps();
  check(cs.some((c) => c.name === 'Hanger:1') && cs.some((c) => c.name === 'Hanger:2' && c.linked_copy_of === 'Hanger:1'), `the component renamed with it (${cs.map((c) => c.name)})`);

  // ---------------------------------------------------------------- Paste New: a separate copy
  // (the hole was cut on the copy, where it stood: the steps cannot make it again, so it comes in as it stands)
  const nSteps = await page.evaluate(() => window.jdcad.doc.features.length);
  await canvasKey('Control+Shift+v');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 30000 }).catch(() => {});
  check(await cmdId() === 'move', 'Paste New: Move/Copy opens');
  check(/as it stands, without the steps that made it: some of its changes were made on its linked copies/.test(await toastText()), `it says it came in as it stands (${await toastText()})`);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {});
  await settle();
  cs = await comps();
  const pn = cs.find((c) => c.name === 'Hanger (1):1');
  check(!!pn && !pn.linked_copy_of, `a component of its own, Hanger (1) (${cs.map((c) => c.name)})`);
  const added = await page.evaluate((n) => window.jdcad.doc.features.slice(n).map((f) => `${f.type}${f.copy ? ' copy' : ''}`), nSteps);
  check(added.length === 1 && added[0] === 'move copy', `one Move/Copy step with Create Copy (${added})`);
  await ok('add_feature', { command: 'move', inputs: { comps: ['Hanger (1)'], type: 'translate', dy: '10 in' } }, 'moved away');
  const sk5 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'h2', center: [5, 11], diameter: 0.5 }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk5?.sketch }, d1: '2 in', op: 'cut' } }, 'a hole in the separate copy');
  near(await volumeOf(plate.id), v0 - hole, 1e-6, 'the bracket is left alone');
  const sep = (await bodies()).find((b) => b.comp && !b.mirror && b.id !== plate.id && b.name === 'Lug');
  near(sep ? await volumeOf(sep.id) : 0, v0 - 2 * hole, 1e-6, 'the separate copy has both holes');

  // ---------------------------------------------------------------- automation: a third copy, moved
  const p3 = await ok('component', { action: 'paste', component: 'Hanger:1', move: [0, -10, 0] }, 'automation: another linked copy');
  check(JSON.stringify(p3?.linked_copies) === '["Hanger:3"]', `it is Hanger:3 (${JSON.stringify(p3)})`);
  bs = await bodies();
  const third = bs.find((b) => b.mirror && b.comp && b.mirror.root === plate.id && b.id !== copyBody.id);
  near(third ? (await bboxOf(third.id)).min[1] : NaN, -10, 1e-6, 'moved 10" down');
  near(third ? await volumeOf(third.id) : 0, v0 - hole, 1e-6, 'with the hole');

  // ---------------------------------------------------------------- drag and drop in the browser
  const sk6 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [20, 0], size: [2, 2] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk6?.sketch }, d1: '1 in', op: 'new' } }, 'a block');
  bs = await bodies();
  const block = bs.find((b) => !b.comp && b.name !== 'Lug');
  await ok('rename', { body: block.id, name: 'Block' });
  await ok('add_feature', { command: 'component.new', inputs: { type: 'empty', name: 'Box' } }, 'an empty component, Box');
  await ok('component', { action: 'activate', component: 'top level' });
  await openParts();
  // a row is taken by its name (its eye and its activate dot are buttons of their own)
  const drag = async (fromLabel, toLabel) => {
    await rowOf(toLabel).scrollIntoViewIfNeeded();
    const a = await rowOf(fromLabel).locator('.tn').boundingBox(), b = await rowOf(toLabel).locator('.tn').boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 4, { steps: 3 });
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    const lit = await page.evaluate(([x, y]) => ({ ok: !!document.querySelector('#browser .tree-row.drop-ok'), no: !!document.querySelector('#browser .tree-row.drop-no'), ghost: document.querySelector('.tree-drag')?.textContent || '', under: document.elementFromPoint(x, y)?.closest('.tree-row')?.querySelector('.tn')?.textContent || document.elementFromPoint(x, y)?.className || '' }), [b.x + b.width / 2, b.y + b.height / 2]);
    await page.mouse.up();
    await page.waitForTimeout(400);
    await settle();
    return lit;
  };
  const d1 = await drag('Block', 'Box:1');
  check(d1.ok && /Block/.test(d1.ghost), `dragging Block over Box lights it (${JSON.stringify(d1)})`);
  bs = await bodies();
  cs = await comps();
  const boxRow = cs.find((c) => c.name === 'Box:1');
  check(boxRow?.bodies?.includes('Block'), `Block went into Box (${JSON.stringify(boxRow)})`);
  near((await bboxOf(block.id)).min[0], 20, 1e-6, 'and stayed where it is');
  await h.shot('flow67_dropped');
  // Paste New of a component made only with steps of its own: its steps come in
  {
    const n0 = await page.evaluate(() => window.jdcad.doc.features.length);
    await ok('component', { action: 'paste_new', component: 'Box:1' }, 'automation: Paste New of Box');
    cs = await comps();
    check(cs.some((c) => c.name === 'Box (1):1' && !c.linked_copy_of), `Box (1), a component of its own (${cs.map((c) => c.name)})`);
    const kinds = await page.evaluate((n) => window.jdcad.doc.features.slice(n).map((f) => f.type), n0);
    check(kinds.includes('extrude') && kinds.includes('sketch'), `with the steps that made it (${kinds})`);
  }
  await openParts();
  // a copy's body cannot leave its copy: dashed, and the reason on letting go
  const lugRows = await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row[data-body]')].filter((r) => r.querySelector('.tn')?.textContent === 'Lug').map((r) => r.dataset.body));
  const mirrorRow = lugRows.find((id) => id.includes('/'));
  if (mirrorRow) {
    await page.locator('#browser .tree-row').first().scrollIntoViewIfNeeded();
    const r = await page.locator(`#browser .tree-row[data-body="${mirrorRow}"] .tn`).boundingBox();
    const root = await page.locator('#browser .tree-row .tn').first().boundingBox();
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 + 10, r.y + r.height / 2 + 4, { steps: 3 });
    await page.mouse.move(root.x + root.width / 2, root.y + root.height / 2, { steps: 8 });
    const no = await page.evaluate(() => !!document.querySelector('#browser .tree-row.drop-no'));
    await page.mouse.up();
    await page.waitForTimeout(300);
    check(no, 'a copy\'s body over the top level: the row will not take it');
    check(/linked copy and stays there/.test(await toastText()), `it says why (${await toastText()})`);
  } else check(false, 'the copy\'s body row is in the browser');

  // ---------------------------------------------------------------- Delete Component of the first; undo
  const undo1 = await page.evaluate(() => window.jdcad.doc.history.undoStack.length);
  await ok('component', { action: 'delete', component: 'Hanger:1' }, 'Delete Component on Hanger:1');
  cs = await comps();
  check(!cs.some((c) => c.name === 'Hanger:1') && cs.some((c) => c.name === 'Hanger:2') && cs.some((c) => c.name === 'Hanger:3'), `its copies stay (${cs.map((c) => c.name)})`);
  bs = await bodies();
  check(!bs.some((b) => b.id === plate.id) && bs.filter((b) => b.mirror && b.mirror.root === plate.id).length === 2, 'the bracket is out of sight, its two copies are there');
  near(await volumeOf(copyBody.id), v0 - hole, 1e-6, 'the copies keep the hole');
  await h.shot('flow67_first_deleted');
  await page.evaluate(() => window.jdcad.undo());
  await settle();
  check(await page.evaluate(() => window.jdcad.doc.history.undoStack.length) === undo1, 'undo');
  cs = await comps();
  check(cs.some((c) => c.name === 'Hanger:1'), 'Hanger:1 is back');

  // ---------------------------------------------------------------- save + reopen
  const saved = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await settle();
  cs = await comps();
  check(['Hanger:1', 'Hanger:2', 'Hanger:3', 'Hanger (1):1', 'Box:1'].every((n) => cs.some((c) => c.name === n)), `reopened: the components and their copies (${cs.map((c) => c.name)})`);
  near(await volumeOf(copyBody.id), v0 - hole, 1e-6, 'reopened: the copy as it was');
  check(await page.evaluate(() => [...window.jdcad.regen.status.values()].every((s) => s.status !== 'error')), 'reopened: no step has a problem');

  check(h.logs.length === 0, `no console errors${h.logs.length ? `: ${h.logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (err) {
  check(false, `flow67 crashed: ${err.message}`);
}
await h.close();
