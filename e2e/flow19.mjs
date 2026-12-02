// Components (0.9) by hand: the ASSEMBLE buttons, New Component (empty: activated, the rest fades, the
// timeline dims the other steps; from bodies), the browser tree (<name>:1 rows with the radio, eye, Origin and
// folders), modeling in the active component, Move/Copy with Move Object = Components (bodies + sketch go along),
// Ground (the mark, Move/Copy refuses with OK off and no handle), Move to Component…, Create Components from Bodies,
// Insert Part's hardware going into the plate's component, the "New Component" operation, Create Sketch / Box on the
// active component's origin, inline rename, Properties, Delete Component, the component eye, undo / redo, the
// automation tool, save + reopen; no console errors.
import { launch } from './harness.mjs';

const h = await launch({ width: 1400, height: 860 });
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const fails = async (method, params, re, label) => {
  const r = await call(method, params);
  check(!r.ok && re.test(r.error || ''), `${label} refused (${r.error})`);
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const rowsShown = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector(':scope > label')?.textContent || '(?)'));
const dlgInput = (label) => page.locator(`.cmd-dialog .drow:has(> label:text-is("${label}")) input`);
const pressOK = async () => {
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {});
  await settle();
};
const cancel = async () => {
  await page.click('.cmd-dialog .btn:not(.primary)');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {});
  await settle();
};
const title = () => page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim());
const msgShown = () => page.evaluate(() => { const m = window.jdcad.command?.dlg.msgEl; return m && m.style.display !== 'none' ? m.textContent : ''; });
const box = async (name) => (await call('get_body', { body: name })).result?.bbox;
const sameBox = (b, want, tol, label) => check(!!b && want.every((v, k) => Math.abs((k < 3 ? b.min[k] : b.max[k - 3]) - v) <= tol), `${label} ${JSON.stringify(b && [...b.min, ...b.max])} vs ${JSON.stringify(want)}`);
const ghosts = () => page.evaluate(() => [...window.jdcad.vp.ghost].map((id) => window.jdcad.doc.bodyState(id).name || id).sort());
const compOf = (name) => page.evaluate((n) => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((x) => a.doc.bodyState(x).name === n); const c = id && a.compOfBody(id); return c ? a.compLabel(c) : null; }, name);
const feats = () => page.evaluate(() => window.jdcad.doc.features.map((f) => f.name));
/** The browser tree as text: two spaces per level, (•) / ( ) for the radio, [mark title]. */
const tree = () => page.evaluate(() => [...document.querySelectorAll('#browser .tree-row')].map((r) => `${'  '.repeat(Math.round((parseFloat(r.style.paddingLeft) - 4) / 14))}${r.querySelector('.radio') ? (r.querySelector('.radio.on') ? '(•) ' : '( ) ') : ''}${r.querySelector('.tn').textContent}${r.querySelector('.tstatus[title]') ? ` [${r.querySelector('.tstatus').title}]` : ''}`));
const openComps = () => page.evaluate(() => { const b = window.jdcad.browser; for (const c of window.jdcad.components()) { b.open[`comp:${c.id}`] = true; } b.render(); });
const compRow = (label) => page.locator('#browser .tree-row[data-comp]:not([data-comp=""])').filter({ has: page.locator(`.tn:text-is("${label}")`) });
const bodyRow = (name) => page.locator('#browser .tree-row[data-body]:not([data-body=""])').filter({ has: page.locator(`.tn:text-is("${name}")`) });
const menuItems = () => page.evaluate(() => [...document.querySelectorAll('.menu .menu-item, .menu .menu-sep')].map((m) => (m.classList.contains('menu-sep') ? '---' : m.querySelector('.mi-label')?.textContent.trim())));
const menuClick = (label) => page.locator('.menu .menu-item', { has: page.locator(`.mi-label:text-is("${label}")`) }).first().click();
const sub = (lines, from, n) => { const i = lines.findIndex((l) => l.trim() === from || l.trim().endsWith(` ${from}`)); return i < 0 ? [] : lines.slice(i, i + n).map((l) => l.trim()); };

try {
  // ---------------------------------------------------------------- the design: a plate with a hole and a block
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [12, 8] }, { type: 'circle', id: 'h', center: [2, 2], diameter: 0.406 }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } }, 'the plate');
  await ok('rename', { body: 'Body1', name: 'Plate' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [20, 0], size: [4, 4] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '2 in', op: 'new' } }, 'the block');
  await ok('rename', { body: 'Body2', name: 'Block' });
  await ok('set_view', { view: 'iso' });

  // ---------------------------------------------------------------- ribbon: ASSEMBLE
  const asm = await page.evaluate(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.querySelector('.tb-group-label')?.textContent.trim().startsWith('ASSEMBLE')); return g ? [...g.querySelectorAll('.tb-big')].map((b) => b.dataset.cmd) : null; });
  check(JSON.stringify(asm) === JSON.stringify(['component.new', 'joint', 'anchor']), `ASSEMBLE: New Component first, then Joint (#87) and Anchor (${asm})`);

  // ---------------------------------------------------------------- New Component (empty): activated, the rest fades
  await page.click('.tb-big[data-cmd="component.new"]');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'component.new', null, { timeout: 10000 }).catch(() => {});
  check(await title() === 'NEW COMPONENT', `the dialog is NEW COMPONENT (${await title()})`);
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Type', 'Name', 'Parent', 'Activate']), `Empty Component rows (${await rowsShown()})`);
  const nc0 = await page.evaluate(() => { const c = window.jdcad.command; return { type: c.type.value, name: c.name.value, parent: c.parent.el.selectedOptions[0]?.textContent, activate: c.activate.value }; });
  check(nc0.type === 'empty' && nc0.name === 'Component1' && nc0.parent === 'Untitled (top level)' && nc0.activate === true, `defaults: Empty, Component1, top level, Activate on (${JSON.stringify(nc0)})`);
  // Empty Component picks nothing: a click on a body leaves the dialog as it is
  check(await page.evaluate(() => window.jdcad.command.dlg.activeSel === null), 'Empty Component: no selection row is picking');
  const plateAt = await page.evaluate(() => { const a = window.jdcad; const s = a.vp.toScreen([6, 4, 0.5]); const r = a.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; });
  await page.mouse.click(plateAt.x, plateAt.y);
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.jdcad.command.type.value === 'empty' && window.jdcad.command.bodies.items.length === 0), 'a click on the plate changes nothing');
  await page.selectOption('.cmd-dialog .drow:has(> label:text-is("Type")) select', 'bodies');
  await page.waitForTimeout(200);
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Type', 'Bodies', 'Name', 'Parent', 'Activate']), `From Bodies shows Bodies (${await rowsShown()})`);
  check(await page.evaluate(() => window.jdcad.command.dlg.activeSel?.id === 'bodies'), 'and Bodies is picking');
  check(await page.evaluate(() => window.jdcad.command.activate.value === false), 'Activate follows the type: off for From Bodies');
  await page.selectOption('.cmd-dialog .drow:has(> label:text-is("Type")) select', 'empty');
  check(await page.evaluate(() => window.jdcad.command.activate.value === true), 'and on again for Empty Component');
  await dlgInput('Name').fill('Frame');
  await pressOK();
  check(JSON.stringify((await feats()).slice(-1)) === JSON.stringify(['Frame']), 'the component step "Frame" on the timeline');
  const frameId = await page.evaluate(() => window.jdcad.doc.activeComp);
  check(!!frameId && await page.evaluate((id) => window.jdcad.compLabel(id), frameId) === 'Frame:1', 'Frame:1 is the active component');
  check(JSON.stringify(await ghosts()) === JSON.stringify(['Block', 'Plate']), `the bodies outside it fade (${await ghosts()})`);
  const ghostLook = await page.evaluate(() => { const a = window.jdcad; const id = [...a.vp.ghost][0]; const b = a.vp.bodies.get(id); return { op: b.mesh.material.opacity, tr: b.mesh.material.transparent, edge: b.edges.material.opacity }; });
  check(ghostLook.tr && Math.abs(ghostLook.op - 0.22) < 1e-9 && Math.abs(ghostLook.edge - 0.22) < 1e-9, `faded faces and edges (${JSON.stringify(ghostLook)})`);
  await openComps();
  let t = await tree();
  check(t[0] === '( ) Untitled *' && t.includes('  (•) Frame:1') && t.includes('    Origin'), `the tree: the top level's radio off, Frame:1 on with its Origin (${t.join(' | ')})`);
  const tlOther = await page.evaluate(() => [...document.querySelectorAll('.tl-item')].map((e) => e.classList.contains('other')));
  check(JSON.stringify(tlOther) === JSON.stringify([true, true, true, true, false]), `the timeline dims the other steps (${tlOther})`);
  await h.shot('flow19_active');

  await compRow('Frame:1').locator('.tn').click({ button: 'right' });
  await page.waitForTimeout(200);
  check(!(await menuItems()).includes('Activate Component'), `the active component's menu has no Activate Component (${(await menuItems()).join(' | ')})`);
  await page.keyboard.press('Escape');

  // ---------------------------------------------------------------- modeling inside Frame
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r', corner: [0, 12], size: [10, 2] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch3' }, d1: '3 in', op: 'new' } }, 'a rail in Frame');
  await ok('rename', { body: 'Body3', name: 'Rail' });
  check(await compOf('Rail') === 'Frame:1', 'the rail is in Frame');
  await openComps();
  t = await tree();
  check(JSON.stringify(sub(t, '(•) Frame:1', 6)) === JSON.stringify(['(•) Frame:1', 'Origin', 'Sketches', 'Sketch3', 'Bodies', 'Rail']), `Frame:1 holds Origin, its sketch and its body (${sub(t, '(•) Frame:1', 6)})`);
  const st0 = await ok('get_state');
  check(st0?.active_component === 'Frame:1' && st0.components?.[0]?.name === 'Frame:1' && st0.bodies.find((b) => b.name === 'Rail')?.component === 'Frame:1', 'get_state: the components, the active one, a body\'s component');

  // ---------------------------------------------------------------- the top level's radio
  await page.click('#browser .tree-row[data-key="root"] .radio');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.jdcad.doc.activeComp) === null && (await ghosts()).length === 0, 'the top level active again: nothing fades');
  check(await page.evaluate(() => document.querySelectorAll('.tl-item.other').length) === 0, 'and no step dims');

  // ---------------------------------------------------------------- Move/Copy the whole component
  await compRow('Frame:1').locator('.tn').click();
  await page.waitForTimeout(200);
  check(await page.evaluate(() => window.jdcad.selection.length === 1 && window.jdcad.selection[0].kind === 'comp'), 'a click on the row selects the component');
  check(await compRow('Frame:1').evaluate((r) => r.classList.contains('selected')), 'its row shows selected');
  await page.keyboard.press('m');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Move Object', 'Components', 'Move Type', 'Set Pivot', 'X Distance', 'Y Distance', 'Z Distance', 'X Angle', 'Y Angle', 'Z Angle', 'Create Copy']), `MOVE/COPY: Move Object = Components first (${await rowsShown()})`);
  check(await page.evaluate(() => window.jdcad.command.object.value === 'comps' && window.jdcad.command.comps.items.length === 1), 'with Frame picked');
  await page.click('.cmd-dialog .seg:not(.seg-one) button:nth-child(2)');
  await page.waitForTimeout(250);
  await dlgInput('X Distance').fill('30');
  await page.waitForTimeout(600);
  await pressOK();
  sameBox(await box('Rail'), [30, 12, 0, 40, 14, 3], 1e-9, 'the rail moved 30" with its component');
  sameBox(await box('Plate'), [0, 0, 0, 12, 8, 0.5], 1e-9, 'the plate (top level) stayed');
  const sk3 = await page.evaluate(() => window.jdcad.regen.sketches.get(window.jdcad.doc.features.find((f) => f.name === 'Sketch3').id)?.frame?.o);
  check(JSON.stringify(sk3) === JSON.stringify([30, 0, 0]), `its sketch moved along (${JSON.stringify(sk3)})`);

  // ---------------------------------------------------------------- Ground: the mark; Move/Copy refuses
  await compRow('Frame:1').locator('.tn').click({ button: 'right' });
  await page.waitForTimeout(200);
  const cm = await menuItems();
  // 0.18: Appearance… after Properties (Remove Appearance Override follows it when the component has one)
  check(JSON.stringify(cm) === JSON.stringify(['Activate Component', 'New Component…', 'Move/Copy…', 'Copy', 'Ground', 'Hide Component', 'Isolate', 'Rename', 'Properties', 'Appearance…', '---', 'Delete Component']), `the component menu (${cm.join(' | ')})`);
  await menuClick('Ground');
  await settle();
  check((await tree()).some((l) => l.trim() === '( ) Frame:1 [Grounded: Move/Copy leaves it in place]'), 'the grounded mark with its tip');
  await compRow('Frame:1').locator('.tn').click();
  await page.keyboard.press('m');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(400);
  check(await msgShown() === 'Frame:1 is grounded: unground it to move it', `the dialog says why (${await msgShown()})`);
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .btn.primary').disabled), 'OK is off');
  check(await page.evaluate(() => !window.jdcad.command.manip), 'no handle to drag');
  await cancel();
  await fails('add_feature', { command: 'move', inputs: { object: 'components', comps: ['Frame'], type: 'translate', dx: '1 in' } }, /Frame:1 is grounded: unground it to move it/, 'automation: moving a grounded component');
  await compRow('Frame:1').locator('.tn').click({ button: 'right' });
  await page.waitForTimeout(200);
  await menuClick('Unground');
  await settle();
  check(!(await tree()).some((l) => l.includes('[Grounded')), 'Unground takes the mark off');

  // ---------------------------------------------------------------- Move to Component… (body menu)
  await page.evaluate(() => { const b = window.jdcad.browser; b.open.bodies = true; b.render(); });
  await bodyRow('Plate').click({ button: 'right' });
  await page.waitForTimeout(200);
  const bm = await menuItems();
  const ci = bm.indexOf('Create Components from Bodies');
  check(ci > 0 && bm[ci + 1] === 'Move to Component…' && bm.indexOf('---') > ci, `the body menu: Create Components from Bodies, Move to Component… before the separator (${bm.join(' | ')})`);
  await menuClick('Move to Component…');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'component.assign', null, { timeout: 10000 }).catch(() => {});
  check(await title() === 'MOVE TO COMPONENT' && JSON.stringify(await rowsShown()) === JSON.stringify(['Bodies', 'Component']), `MOVE TO COMPONENT: Bodies, Component (${await title()} ${await rowsShown()})`);
  const opts = await page.evaluate(() => [...window.jdcad.command.to.el.options].map((o) => o.textContent));
  check(JSON.stringify(opts) === JSON.stringify(['Untitled (top level)', 'Frame:1']), `the components to choose from, top level first (${opts})`);
  check(await page.evaluate(() => window.jdcad.command.bodies.items.length === 1), 'the plate already in Bodies');
  await page.selectOption('.cmd-dialog .drow:has(> label:text-is("Component")) select', frameId);
  await pressOK();
  check(await compOf('Plate') === 'Frame:1', 'the plate is in Frame now');
  sameBox(await box('Plate'), [0, 0, 0, 12, 8, 0.5], 1e-9, 'where it sits did not change');
  check((await feats()).slice(-1)[0] === 'MoveToComponent1', 'a MoveToComponent step');

  // ---------------------------------------------------------------- Create Components from Bodies
  await bodyRow('Block').click({ button: 'right' });
  await page.waitForTimeout(200);
  await menuClick('Create Components from Bodies');
  await settle();
  check(await compOf('Block') === 'Block:1', 'the block became component Block:1');
  check((await feats()).slice(-1)[0] === 'Block', 'its step on the timeline');

  // ---------------------------------------------------------------- Insert Part: the hardware goes into the plate's component
  const bolt = await ok('add_feature', { command: 'part.insert', inputs: { part: '3/8-16 x 1-1/4 hex cap screw', at: { body: 'Plate', edge: { near: [2.203, 2, 0.5] } }, nut: 'hex' } }, 'a bolt in the plate\'s hole');
  const boltBodies = bolt?.bodies_created || [];
  check(boltBodies.length === 2, `bolt and nut (${boltBodies})`);
  for (const b of boltBodies) check(await compOf(b) === 'Frame:1', `${b} is in Frame (the plate's component)`);
  await openComps();
  t = await tree();
  check(t.some((l) => l.trim() === 'Hardware (2)'), 'Frame:1 > Bodies > Hardware (2)');

  // ---------------------------------------------------------------- the "New Component" operation
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'n', corner: [0, -10], size: [3, 3] }] });
  await page.evaluate(() => window.jdcad.runCommand('extrude'));
  await page.waitForTimeout(500);
  const opOpts = await page.evaluate(() => [...window.jdcad.command.op.el.options].map((o) => o.textContent));
  check(opOpts.includes('New Component') && opOpts[opOpts.length - 1] === 'New Component', `Operation offers New Component (${opOpts})`);
  await cancel();
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch4' }, d1: '1 in', op: 'New Component' } }, 'extrude as a new component');
  check(await compOf('Body4') === 'Component2:1', `the new body in its own component (${await compOf('Body4')})`);

  // ---------------------------------------------------------------- inline rename: the name alone
  await openComps();
  await compRow('Component2:1').locator('.tn').dblclick();
  await page.waitForTimeout(200);
  check(await page.evaluate(() => document.querySelector('#browser .tn.editing')?.textContent) === 'Component2', 'double-click edits the name without ":1"');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Foot');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  check(await compRow('Foot:1').count() === 1, 'renamed to Foot:1');

  // ---------------------------------------------------------------- Properties
  await page.evaluate(() => { window.jdcad.compProperties(window.jdcad.findComp('Foot')); });
  await page.waitForTimeout(600);
  const props = await page.evaluate(() => document.querySelector('.modal')?.innerText || '');
  check(/Foot:1 — Properties/.test(props) && /Bodies: 1/.test(props) && /Bounding box: 3" × 3" × 1"/.test(props), `Properties (${props.replace(/\n/g, ' / ')})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ---------------------------------------------------------------- Create Sketch and Box on the active component's origin
  await ok('component', { action: 'activate', component: 'Frame' });
  await ok('set_view', { view: 'iso' });
  await page.evaluate(() => window.jdcad.runCommand('sketch.create'));
  await page.waitForTimeout(500);
  const planes = await page.evaluate(() => { const out = []; window.jdcad.constructLayer.group.traverse((o) => { const p = o.userData.pick; if (p?.kind === 'plane') out.push(`${p.ref.name}${p.ref.comp ? '@' + window.jdcad.compLabel(p.ref.comp) : ''}`); }); return out; });
  check(JSON.stringify(planes) === JSON.stringify(['XY@Frame:1', 'XZ@Frame:1', 'YZ@Frame:1']), `Create Sketch shows the active component's origin planes (${planes})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const sk = await ok('create_sketch', { plane: { plane: 'XY', component: 'Frame' }, geometry: [{ type: 'circle', id: 'c', center: [2, 2], radius: 0.5 }] }, 'a sketch on Frame\'s XY');
  check(JSON.stringify(sk?.plane?.origin) === JSON.stringify([30, 0, 0]), `it sits where Frame is (${JSON.stringify(sk?.plane?.origin)})`);
  await page.evaluate(() => window.jdcad.runCommand('box'));
  await page.waitForTimeout(600);
  check(await page.evaluate(() => { const r = window.jdcad.command?.plane.items[0]?.ref; return r?.kind === 'origin' && r.name === 'XY' && window.jdcad.compLabel(r.comp) === 'Frame:1'; }), 'Box starts on Frame\'s XY');
  await cancel();

  // ---------------------------------------------------------------- a component's Origin: its planes, each with an eye
  await openComps();
  await page.evaluate((id) => { const b = window.jdcad.browser; b.open[`comp:${id}:origin`] = true; b.render(); }, frameId);
  t = await tree();
  const oi = t.findIndex((l) => l.trim() === '(•) Frame:1');
  check(JSON.stringify(t.slice(oi + 1, oi + 5).map((l) => l.trim())) === JSON.stringify(['Origin', 'XY', 'XZ', 'YZ']), `Frame:1 > Origin > XY, XZ, YZ (${t.slice(oi + 1, oi + 5)})`);
  const originRow = page.locator('#browser .tree-row').filter({ has: page.locator('.tn:text-is("Origin")') }).nth(1);   // the top level's is first
  await originRow.locator('.vis').click();
  await page.waitForTimeout(200);
  const drawn = () => page.evaluate(() => { const out = []; window.jdcad.constructLayer.group.traverse((o) => { const p = o.userData.pick; if (p?.kind === 'plane' && p.ref.comp) out.push(p.ref.name); }); return out.join(','); });
  check(await drawn() === 'XY,XZ,YZ', `its eye shows Frame's origin planes (${await drawn()})`);
  await page.locator('#browser .tree-row').filter({ has: page.locator('.tn:text-is("XZ")') }).last().locator('.vis').click();
  await page.waitForTimeout(200);
  check(await drawn() === 'XY,YZ', `XZ's eye hides that plane alone (${await drawn()})`);
  await originRow.locator('.vis').click();
  await page.waitForTimeout(200);
  check(await drawn() === '', 'Origin\'s eye hides them all');
  // the Parent list shows nesting
  await page.evaluate(() => window.jdcad.runCommand('component.new'));
  await page.waitForTimeout(400);
  const parents = await page.evaluate(() => [...window.jdcad.command.parent.el.options].map((o) => o.textContent));
  check(parents[0] === 'Untitled (top level)' && parents.includes('Frame:1'), `Parent lists the top level first, then the components (${parents.join(' | ')})`);
  await cancel();

  // ---------------------------------------------------------------- the eye, Isolate
  await ok('component', { action: 'activate', component: 'top level' });
  await openComps();
  await compRow('Frame:1').locator('.vis').click();
  await page.waitForTimeout(300);
  const vis = await page.evaluate(() => [...window.jdcad.vp.bodies.values()].filter((b) => b.visible).map((b) => window.jdcad.doc.bodyState(b.id).name).sort());
  check(JSON.stringify(vis) === JSON.stringify(['Block', 'Body4']), `the eye hides Frame and everything in it (${vis})`);
  check(await page.evaluate(() => { const a = window.jdcad; const f = a.doc.features.find((x) => x.name === 'Sketch3'); return !a.sketchShown(f); }), 'its sketches too');
  await compRow('Frame:1').locator('.vis').click();
  await page.waitForTimeout(300);
  await ok('component', { action: 'isolate', component: 'Block' });
  const iso = await page.evaluate(() => [...window.jdcad.vp.bodies.values()].filter((b) => b.visible).map((b) => window.jdcad.doc.bodyState(b.id).name));
  check(JSON.stringify(iso) === JSON.stringify(['Block']), `Isolate: Block alone (${iso})`);
  await openComps();
  check(await compRow('Frame:1').evaluate((r) => !!r.querySelector('.vis.off')) && await compRow('Foot:1').evaluate((r) => !!r.querySelector('.vis.off')), 'the other components show their eye off');
  await compRow('Block:1').locator('.tn').click({ button: 'right' });
  await page.waitForTimeout(200);
  check((await menuItems()).includes('Unisolate'), 'the menu offers Unisolate');
  await menuClick('Unisolate');
  await page.waitForTimeout(300);
  const back = await page.evaluate(() => [...window.jdcad.vp.bodies.values()].filter((b) => !b.visible).length);
  check(back === 0, `Unisolate shows everything again (${back} hidden)`);

  // ---------------------------------------------------------------- automation
  await ok('component', { action: 'rename', component: 'Frame', name: 'Base Frame' });
  await fails('component', { action: 'ground', component: 'Nope' }, /No component "Nope"/, 'an unknown component');
  await fails('component', { action: 'fly' }, /action: one of/, 'an unknown action');
  const mv = await ok('add_feature', { command: 'move', inputs: { comps: ['Base Frame'], type: 'translate', dy: '2 in' } }, 'move a component by name (Move Object follows)');
  check(mv?.bodies_modified?.length === 4, `its four bodies moved (${mv?.bodies_modified})`);
  sameBox(await box('Rail'), [30, 14, 0, 40, 16, 3], 1e-9, 'the rail moved 2" in Y');
  const fb = await ok('component', { action: 'from_bodies', bodies: ['Rail'] }, 'from_bodies');
  check(JSON.stringify(fb?.made) === JSON.stringify(['Rail:1']), `Rail:1 made (${JSON.stringify(fb)})`);
  const st1 = await ok('get_state');
  check(st1?.components?.find((c) => c.name === 'Rail:1')?.parent === 'Base Frame:1', 'Rail:1 is inside Base Frame (where the body was)');
  const nc = await ok('add_feature', { command: 'component.new', inputs: { bodies: ['Block'], name: 'Holder', parent: 'Base Frame' } }, 'component.new from bodies by automation');
  check(!!nc && await compOf('Block') === 'Holder:1', `the block went into Holder (${await compOf('Block')})`);
  const st2 = await ok('get_state');
  check(st2?.components?.find((c) => c.name === 'Holder:1')?.parent === 'Base Frame:1', 'Holder:1 inside Base Frame');

  await page.evaluate(() => window.jdcad.runCommand('component.assign'));
  await page.waitForTimeout(400);
  const nested = await page.evaluate(() => [...window.jdcad.command.to.el.options].map((o) => o.textContent));
  check(nested.includes('\u2003Holder:1') && nested.includes('\u2003Rail:1') && nested.includes('Base Frame:1'), `a component inside another is indented in the list (${JSON.stringify(nested)})`);
  await cancel();

  // ---------------------------------------------------------------- Delete Component (the Delete key, then the menu; both ask)
  await openComps();
  await compRow('Foot:1').locator('.tn').click();
  await page.waitForTimeout(200);
  await page.evaluate(() => { window.jdcad.runCommand('delete'); });   // not awaited: it waits for the question
  await page.waitForTimeout(400);
  const ask0 = await page.evaluate(() => document.querySelector('.modal')?.innerText || '');
  check(/Foot:1 and the 1 body in it will be removed\. Delete\?/.test(ask0), `Delete on the selected component asks (${ask0.replace(/\n/g, ' / ')})`);
  await page.locator('.modal .btn:not(.primary)').first().click();
  await page.waitForTimeout(200);
  check(await compRow('Foot:1').count() === 1, 'Cancel keeps it');
  await compRow('Foot:1').locator('.tn').click({ button: 'right' });
  await page.waitForTimeout(200);
  await menuClick('Delete Component');
  await page.waitForTimeout(400);
  const ask = await page.evaluate(() => document.querySelector('.modal')?.innerText || '');
  check(/Foot:1 and the 1 body in it will be removed\. Delete\?/.test(ask), `it asks first (${ask.replace(/\n/g, ' / ')})`);
  await page.locator('.modal .btn.primary').first().click();
  await settle();
  check(await compRow('Foot:1').count() === 0 && !(await page.evaluate(() => [...window.jdcad.vp.bodies.keys()].some((id) => window.jdcad.doc.bodyState(id).name === 'Body4'))), 'Foot:1 and its body are gone');
  check(/^Remove\d+$/.test((await feats()).slice(-1)[0]), 'a Remove step on the timeline');

  // ---------------------------------------------------------------- undo / redo
  await page.keyboard.press('Control+z');
  await settle();
  await openComps();
  check(await compRow('Foot:1').count() === 1, 'undo brings Foot:1 back');
  await page.keyboard.press('Control+y');
  await settle();
  check(await compRow('Foot:1').count() === 0, 'redo deletes it again');

  // ---------------------------------------------------------------- deleting a component's step warns about what is in it
  await page.evaluate(() => { const a = window.jdcad; a.deleteFeatures([a.doc.features.find((x) => x.name === 'Frame').id]); });
  await page.waitForTimeout(500);
  const ask2 = await page.evaluate(() => document.querySelector('.modal')?.innerText || '');
  check(/Move1, .*depend on the selection and will show errors\./.test(ask2) && /Sketch3, Extrude3 are in a component it makes and will go to the top level\./.test(ask2),
    `deleting Frame's step says what uses it and what is in it (${ask2.replace(/\n/g, ' / ')})`);
  await page.locator('.modal .btn:not(.primary)').first().click();
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.jdcad.doc.features.some((x) => x.name === 'Frame')), 'Cancel keeps it');

  // ---------------------------------------------------------------- names: unique, the browser's name in the step's dialog
  await openComps();
  await compRow('Holder:1').locator('.tn').dblclick();
  await page.waitForTimeout(200);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Base Frame');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  check(await compRow('Holder:1').count() === 1, 'a name another component has is refused (Holder:1 kept)');
  const dupRename = await call('component', { action: 'rename', component: 'Holder', name: 'Rail' });
  check(!dupRename.ok && /A component named Rail already exists/.test(dupRename.error), `automation too (${dupRename.error})`);
  await page.evaluate(() => window.jdcad.runCommand('component.new'));
  await page.waitForTimeout(400);
  await dlgInput('Name').fill('Rail');
  await page.waitForTimeout(300);
  check(await msgShown() === 'A component named Rail already exists' && await page.evaluate(() => document.querySelector('.cmd-dialog .btn.primary').disabled), `NEW COMPONENT: a name in use is said at once, OK off (${await msgShown()})`);
  await dlgInput('Name').fill('Rail Guard');
  await page.waitForTimeout(300);
  check(await msgShown() === '' && await page.evaluate(() => !document.querySelector('.cmd-dialog .btn.primary').disabled), 'a free name clears it');
  await cancel();
  // the step's dialog shows the name the browser shows; a name typed there is the component's name
  await page.evaluate(() => { const a = window.jdcad; a.editFeature(a.doc.features.find((x) => x.name === 'Holder').id); });
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'component.new', null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(400);
  check(await title() === 'EDIT NEW COMPONENT' && await page.evaluate(() => window.jdcad.command.name.value) === 'Holder', `EDIT NEW COMPONENT shows Holder (${await page.evaluate(() => window.jdcad.command.name.value)})`);
  await dlgInput('Name').fill('Clamp');
  await pressOK();
  await openComps();
  check(await compRow('Clamp:1').count() === 1 && await compOf('Block') === 'Clamp:1', 'renamed Clamp in the dialog: the browser shows Clamp:1');
  // copies take the names the browser shows, "(1)"; the bodies in a copied component keep theirs
  const cpy = await ok('add_feature', { command: 'move', inputs: { comps: ['Clamp'], type: 'translate', dz: '10 in', copy: true } }, 'copy Clamp');
  await openComps();
  check(await compRow('Clamp (1):1').count() === 1, 'the copy is Clamp (1):1');
  check(JSON.stringify((await ok('get_state'))?.components?.find((c) => c.name === 'Clamp (1):1')?.bodies) === JSON.stringify(['Block']), 'its body keeps the name Block');
  await page.keyboard.press('Control+z');
  await settle();
  const bc = await ok('add_feature', { command: 'move', inputs: { bodies: ['Block'], type: 'translate', dz: '12 in', copy: true } }, 'copy the Block body');
  check(JSON.stringify(bc?.bodies_created) === JSON.stringify(['Block (1)']), `a copied body is "Block (1)" (${bc?.bodies_created})`);
  await page.keyboard.press('Control+z');
  await settle();
  // several bodies picked, then the menu of one of them: one component each
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'a', corner: [60, 0], size: [2, 2] }, { type: 'rectangle', id: 'b', corner: [70, 0], size: [2, 2] }] });
  const two = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch6', region: 'all' }, d1: '1 in', op: 'new' } }, 'two loose blocks');
  const [l1, l2] = two?.bodies_created || [];
  await ok('rename', { body: l1, name: 'Lug A' });
  await ok('rename', { body: l2, name: 'Lug B' });
  await page.evaluate(() => { const b = window.jdcad.browser; b.open.bodies = true; b.render(); });
  await bodyRow('Lug A').click();
  await bodyRow('Lug B').click({ modifiers: ['Control'] });
  await bodyRow('Lug B').click({ button: 'right' });
  await page.waitForTimeout(200);
  await menuClick('Create Components from Bodies');
  await settle();
  check(await compOf('Lug A') === 'Lug A:1' && await compOf('Lug B') === 'Lug B:1', `both picked bodies became components (${await compOf('Lug A')}, ${await compOf('Lug B')})`);
  // activating a hidden component shows it
  await ok('component', { action: 'hide', component: 'Lug A' });
  await ok('component', { action: 'activate', component: 'Lug A' });
  check(await page.evaluate(() => { const a = window.jdcad; return a.compShown(a.findComp('Lug A')); }), 'activating a hidden component shows it');
  await ok('component', { action: 'activate', component: 'top level' });
  // Show All Components (the top level's menu)
  await ok('component', { action: 'hide', component: 'Lug B' });
  await page.locator('#browser .tree-row[data-key="root"] .tn').click({ button: 'right' });
  await page.waitForTimeout(200);
  await menuClick('Show All Components');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.jdcad.components().every((c) => window.jdcad.compShown(c.id))), 'Show All Components shows every component');
  // a component deleted with its sketch: the sketch leaves the browser and get_state; editing its step says why not
  await ok('add_feature', { command: 'component.new', inputs: { name: 'Temp', activate: true } }, 'a component to delete');
  await ok('create_sketch', { plane: { plane: 'XY', component: 'Temp' }, name: 'TempSketch', geometry: [{ type: 'circle', id: 'c', center: [0, -20], radius: 1 }] });
  await ok('component', { action: 'activate', component: 'top level' });
  await ok('component', { action: 'delete', component: 'Temp' });
  await openComps();
  const listed = await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row .tn')].some((e) => e.textContent === 'TempSketch'));
  check(!listed, 'the deleted component\'s sketch is not listed any more');
  check(!(await ok('get_state'))?.sketches?.some((x) => x.name === 'TempSketch'), 'nor in get_state');
  await page.evaluate(() => { const a = window.jdcad; a.editSketch(a.doc.features.find((x) => x.name === 'TempSketch').id); });
  await page.waitForTimeout(400);
  check(await page.evaluate(() => window.jdcad.mode) === 'model' && /TempSketch was deleted with its component/.test(await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '))), 'editing it says it went with its component');
  await page.keyboard.press('Control+z');
  await settle();
  await openComps();
  check(await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row .tn')].some((e) => e.textContent === 'TempSketch')), 'undo brings the sketch back with its component');

  // ---------------------------------------------------------------- ground persists; save + reopen
  await ok('component', { action: 'ground', component: 'Base Frame' });
  const saved = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await settle();
  await openComps();
  t = await tree();
  check(t.some((l) => l.trim() === '( ) Base Frame:1 [Grounded: Move/Copy leaves it in place]') && t.some((l) => l.trim() === '( ) Rail:1') && t.some((l) => l.trim() === '( ) Clamp:1'), `reopened: names, nesting and Ground kept (${t.join(' | ')})`);
  check(await compOf('Plate') === 'Base Frame:1' && await compOf('Rail') === 'Rail:1' && await compOf('Block') === 'Clamp:1', 'and every body where it was');
  await h.shot('flow19_reopen');
  check(h.logs.length === 0, `no console errors (${h.logs.join(' | ')})`);
} catch (e) {
  check(false, `flow19 threw: ${e.stack}`);
} finally {
  await h.close();
}
