// Selection (0.11) by hand: one click picks the whole part (Body Priority, on by default), a second plain
// click keeps it, Shift / Ctrl add or drop, empty space clears, a double-click picks the component; the SELECT group
// (last on the tab, before FINISH in a sketch) with the modes (1 / 2 / 3), Selection Tools, Component Drag, Selection
// Priority and Selection Filters (a check list that stays open); window / crossing boxes, Freeform and Paint; Select
// Other (hold still: Depth | Parents); a right-click picks before the menu (Create Selection Set, Find in Browser);
// Move/Copy picking (whole-body hover, the faint handle, the handle at the click, preselection, a box and
// browser rows feeding it, the body menu's Move/Copy…); Component Drag (POSITION: Capture Position / Revert, Ctrl+Z,
// a command captures first, grounded and top-level parts stay put); Select By Name / Size / Boundary, Seed And
// Boundary, Invert Selection; selection sets (browser folder, select, rename, update, delete, undo, save + reopen);
// no console errors.
import { launch } from './harness.mjs';

const h = await launch({ width: 1500, height: 900 });
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const wait = (ms = 150) => page.waitForTimeout(ms);
/** The selection as words: body:Plate, face:Plate#3, comp:Post:1. */
const sel = () => page.evaluate(() => window.jdcad.selection.map((s) => (s.kind === 'comp' ? `comp:${window.jdcad.compLabel(s.comp)}` : `${s.kind}:${window.jdcad.doc.bodyState(s.bodyId).name}${s.kind === 'face' || s.kind === 'edge' ? `#${s.i}` : ''}`)));
const selIs = async (want, label) => { const got = await sel(); check(JSON.stringify([...got].sort()) === JSON.stringify([...want].sort()), `${label} (${got.join(', ') || 'nothing'})`); return got; };
/** A model point where it shows on screen (page coordinates); a dragged component's offset added when given. */
const scr = (p) => page.evaluate((q) => { const s = window.jdcad.vp.toScreen(q); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
/** An empty canvas point near (x, y): nothing pickable under it, nothing over the canvas. */
const empty = (x, y) => page.evaluate(([x0, y0]) => {
  const a = window.jdcad, r = a.vp.dom.getBoundingClientRect();
  for (let d = 0; d < 500; d += 6) for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, -d], [d, -d], [-d, d]]) {
    const x = x0 + dx, y = y0 + dy;
    if (document.elementFromPoint(x, y) !== a.vp.dom) continue;
    if (!a.pickClick(x - r.left, y - r.top) && !a.pickAt(x - r.left, y - r.top, new Set(['face', 'body']))) return { x, y };
  }
  return null;
}, [x, y]);
const click = async (q, mods = []) => { for (const m of mods) await page.keyboard.down(m); await page.mouse.move(q.x, q.y); await wait(40); await page.mouse.click(q.x, q.y); for (const m of mods) await page.keyboard.up(m); await wait(150); };
const clickAt = async (p, mods = []) => click(await scr(p), mods);
const drag = async (a, b, steps = 10) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps }); await page.mouse.up(); await wait(250); };
const hold = async (q) => { await page.mouse.move(q.x, q.y); await page.mouse.down(); await wait(1250); await page.mouse.up(); await wait(150); };
const menuItems = () => page.evaluate(() => [...document.querySelectorAll('.menu')].map((m) => [...m.querySelectorAll('.menu-item, .menu-sep')].map((x) => (x.classList.contains('menu-sep') ? '---' : `${x.classList.contains('checked') ? '[x] ' : ''}${x.querySelector('.mi-label')?.textContent.trim()}`))));
const menuClick = (label) => page.locator('.menu .menu-item', { has: page.locator(`.mi-label:text-is("${label}")`) }).last().click();
const groups = () => page.evaluate(() => [...document.querySelectorAll('.tb-group-label')].map((l) => l.textContent.trim()));
const feats = () => page.evaluate(() => window.jdcad.doc.features.map((f) => f.name));
const box = async (name) => (await call('get_body', { body: name })).result?.bbox;
const hint = () => page.evaluate(() => (document.getElementById('hint').classList.contains('show') ? document.getElementById('hint').textContent : ''));
const cmdId = () => page.evaluate(() => window.jdcad.command?.id || window.jdcad.command?.def?.id || null);
const pressOK = async () => { await page.click('.cmd-dialog .btn.primary'); await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 15000 }).catch(() => {}); await settle(); };
const cancel = async () => { await page.click('.cmd-dialog .btn:not(.primary)'); await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {}); };
const dlgInput = (label) => page.locator(`.cmd-dialog .drow:has(> label:text-is("${label}")) input`).first();
const typeInto = async (label, text) => { const i = dlgInput(label); await i.click({ clickCount: 3 }); await page.keyboard.press('Control+A'); await i.type(text); await wait(250); };
const info = () => page.evaluate(() => window.jdcad.command?.countEl?.textContent || '');
const rows = () => page.evaluate(() => [...document.querySelectorAll('#browser .tree-row .tn')].map((x) => x.textContent));
const bodyRow = (name) => page.locator('#browser .tree-row[data-body]:not([data-body=""])').filter({ has: page.locator(`.tn:text-is("${name}")`) });

try {
  // ---------------------------------------------------------------- the design: two parts at the top level, two components
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [12, 8] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } }, 'the plate');
  await ok('rename', { body: 'Body1', name: 'Plate' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [16, 0], size: [4, 4] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '2 in', op: 'new' } }, 'the block');
  await ok('rename', { body: 'Body2', name: 'Block' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'q', corner: [4, 12], size: [2, 2] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch3' }, d1: '6 in', op: 'new' } }, 'the post');
  await ok('rename', { body: 'Body3', name: 'Post' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'f', corner: [20, 12], size: [3, 3] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch4' }, d1: '1 in', op: 'new' } }, 'the foot');
  await ok('rename', { body: 'Body4', name: 'Foot' });
  await ok('component', { action: 'from_bodies', bodies: ['Post', 'Foot'] }, 'Post and Foot as components');
  await ok('component', { action: 'ground', component: 'Foot' }, 'Foot grounded');
  await ok('set_view', { view: 'iso' });
  await settle();
  await page.evaluate(() => window.jdcad.vp.fitAll());
  await wait(300);

  // ---------------------------------------------------------------- the SELECT group and its menu
  const g = await groups();
  check(g[g.length - 1] === 'SELECT', `SELECT is the last group of the SOLID tab (${g.join(' | ')})`);
  const selBtn = await page.evaluate(() => { const b = document.querySelector('.tb-big[data-cmd="select"]'); return b ? b.innerHTML.length > 0 : false; });
  check(selBtn, 'the SELECT button');
  await page.locator('.tb-group-label', { hasText: 'SELECT' }).click();
  await wait(200);
  check(JSON.stringify((await menuItems())[0]) === JSON.stringify(['[x] Window Selection', 'Freeform Selection', 'Paint Selection', '---', 'Selection Tools', '[x] Component Drag', 'Selection Priority', 'Selection Filters']), `the SELECT menu (${(await menuItems())[0].join(' | ')})`);
  await page.locator('.menu .menu-item', { hasText: 'Selection Tools' }).hover();
  await wait(350);
  check(JSON.stringify((await menuItems())[1]) === JSON.stringify(['Select By Name', 'Select By Boundary', 'Select By Size', 'Invert Selection', 'Seed And Boundary']), `Selection Tools (words, ${(await menuItems())[1]?.join(' | ')})`);
  await page.locator('.menu .menu-item', { hasText: 'Selection Priority' }).hover();
  await wait(350);
  check(JSON.stringify((await menuItems())[1]) === JSON.stringify(['[x] Select Body Priority', 'Select Face Priority', 'Select Edge Priority', 'Select Component Priority']), `Body Priority is on by default (${(await menuItems())[1]?.join(' | ')})`);
  await page.locator('.menu .menu-item', { hasText: 'Selection Filters' }).hover();
  await wait(350);
  check(JSON.stringify((await menuItems())[1]) === JSON.stringify(['Select Through', 'Select All', '[x] Bodies', 'Body Edges', 'Body Faces', 'Body Vertices', 'Components', 'Construction Geometry']), `with Body Priority on, Bodies alone shows ticked (${(await menuItems())[1]?.join(' | ')})`);
  await page.keyboard.press('Escape');
  await wait(100);

  // ---------------------------------------------------------------- clicks
  const plateTop = await scr([6, 4, 0.5]), blockTop = await scr([18, 2, 2]);
  const blank = await empty(750, 230);
  check(!!blank, `an empty spot in the canvas (${JSON.stringify(blank)})`);
  await click(plateTop);
  await selIs(['body:Plate'], 'one click picks the whole part');
  check(await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row.selected .tn')].map((x) => x.textContent).join()) === 'Plate', 'its browser row lights up');
  await click(plateTop);
  await selIs(['body:Plate'], 'a second plain click keeps it picked');
  await click(blockTop, ['Control']);
  await selIs(['body:Plate', 'body:Block'], 'Ctrl+click adds');
  await click(blockTop, ['Shift']);
  await selIs(['body:Plate'], 'Shift+click drops a picked one');
  await click(blockTop, ['Shift']);
  await selIs(['body:Plate', 'body:Block'], 'Shift+click adds');
  await click(blockTop);
  await selIs(['body:Block'], 'a plain click on another part picks it alone');
  await click(blank);
  await selIs([], 'a click on empty space clears');
  // hover lights exactly what a click would pick
  await page.mouse.move(plateTop.x, plateTop.y); await wait(150);
  check(await page.evaluate(() => { const hv = window.jdcad.vp.hl.hover; const l = Array.isArray(hv) ? hv : [hv]; return l.length === 1 && l[0]?.kind === 'body'; }), 'the cursor over a part lights the whole part');
  // double-click: the component
  const postSide = await scr([5, 12, 3]);
  await page.mouse.dblclick(postSide.x, postSide.y); await wait(250);
  await selIs(['comp:Post:1'], 'a double-click on a part in a component picks the component');
  await page.mouse.dblclick(plateTop.x, plateTop.y); await wait(250);
  await selIs(['body:Plate'], 'a double-click on a part at the top level picks the part');
  // priority off: faces; Component Priority: components; Face Priority via the menu
  await page.evaluate(() => window.jdcad.togglePriority('body'));
  await click(plateTop);
  check(/^face:Plate#\d+$/.test((await sel()).join()), `Body Priority off: a click picks the face (${(await sel()).join()})`);
  await page.evaluate(() => window.jdcad.togglePriority('comp'));
  await click(postSide);
  await selIs(['comp:Post:1'], 'Component Priority: a click picks the component');
  await click(plateTop);
  await selIs([], 'Component Priority: a part at the top level picks nothing');
  await page.evaluate(() => window.jdcad.togglePriority('body'));

  // ---------------------------------------------------------------- filters: a check list that stays open
  await page.locator('.tb-group-label', { hasText: 'SELECT' }).click();
  await page.locator('.menu .menu-item', { hasText: 'Selection Filters' }).hover();
  await wait(350);
  await menuClick('Body Faces');
  await wait(150);
  const fm = await menuItems();
  check(fm.length === 2, `the filter list stays open after a tick (${fm.length} menus)`);
  check(JSON.stringify(fm[1]) === JSON.stringify(['Select Through', 'Select All', '[x] Bodies', 'Body Edges', '[x] Body Faces', 'Body Vertices', 'Components', 'Construction Geometry']), `ticking a filter turns the priority off and starts from what showed (${fm[1]?.join(' | ')})`);
  await menuClick('Select All');
  await wait(150);
  check((await menuItems())[1]?.slice(1).every((x) => x.startsWith('[x]')), `Select All ticks every type (${(await menuItems())[1]?.join(' | ')})`);
  await menuClick('Select All');
  await wait(150);
  check((await menuItems())[1]?.slice(1).every((x) => !x.startsWith('[x]')), 'Select All again clears them');
  await page.keyboard.press('Escape');
  await click(plateTop);
  await selIs([], 'with nothing ticked, a click picks nothing');
  await page.evaluate(() => { window.jdcad.setAllFilters(true); window.jdcad.togglePriority('body'); });
  check(await page.evaluate(() => JSON.stringify(window.jdcad.prefs.select.priority)) === '"body"', 'the settings are kept in the preferences');

  // ---------------------------------------------------------------- regions: window, crossing, freeform, paint
  const corners = [];
  for (let i = 0; i < 8; i++) corners.push(await scr([i & 1 ? 20 : 16, i & 2 ? 4 : 0, i & 4 ? 2 : 0]));
  const bx = { x0: Math.min(...corners.map((q) => q.x)) - 25, y0: Math.min(...corners.map((q) => q.y)) - 25, x1: Math.max(...corners.map((q) => q.x)) + 25, y1: Math.max(...corners.map((q) => q.y)) + 25 };
  const bl = await empty(bx.x0, bx.y1);
  bx.x0 = Math.min(bx.x0, bl.x); bx.y1 = Math.max(bx.y1, bl.y);
  await drag(bl, { x: bx.x1, y: bx.y0 });
  await selIs(['body:Block'], 'a window (left to right) picks the part wholly inside');
  check(await page.evaluate(() => !document.querySelector('.selbox')), 'the box is gone after the release');
  const plateFar = await scr([12, 0, 0.5]);
  const br = await empty(bx.x1, bx.y1);
  await drag(br, { x: plateFar.x - 8, y: Math.min(plateFar.y, bx.y0) - 8 });
  await selIs(['body:Plate', 'body:Block'], 'a crossing (right to left) picks what it touches');
  await drag(blank, { x: blank.x + 60, y: blank.y + 40 });
  await selIs([], 'a box over nothing clears');
  // a press on a part never starts a box: it is a click (the plate does not drag: it is at the top level)
  await drag(plateTop, { x: plateTop.x + 120, y: plateTop.y + 60 });
  await selIs(['body:Plate'], 'a drag that starts on a top-level part is a click on it');
  check((await box('Plate')).min[0] === 0 && await page.evaluate(() => !window.jdcad.pendingPos?.size), 'and the plate stayed put');
  const btn1 = await page.evaluate(() => document.querySelector('.tb-big[data-cmd="select"]').innerHTML);
  await page.keyboard.press('2');
  check(await page.evaluate(() => window.jdcad.selectOpts().mode) === 'freeform', 'key 2: Freeform Selection');
  check(await page.evaluate((b) => document.querySelector('.tb-big[data-cmd="select"]').innerHTML !== b && window.jdcad.cmds.get('select').label === 'Freeform Selection', btn1), 'the SELECT button shows the mode');
  await page.mouse.move(bl.x, bl.y); await page.mouse.down();
  for (const [x, y] of [[bx.x0, bx.y0], [bx.x1, bx.y0], [bx.x1, bx.y1], [bl.x + 2, bl.y - 2]]) await page.mouse.move(x, y, { steps: 8 });
  const lasso = await page.evaluate(() => { const l = document.querySelector('.sellasso'); return l ? { crossing: l.classList.contains('crossing'), n: l.querySelector('polygon')?.getAttribute('points').split(' ').length } : null; });
  check(!!lasso && !lasso.crossing && lasso.n > 10, `the freeform outline is drawn, clockwise = window (${JSON.stringify(lasso)})`);
  await page.mouse.up(); await wait(250);
  await selIs(['body:Block'], 'Freeform Selection picks the part inside the outline');
  await page.keyboard.press('3');
  const s3 = await empty(plateTop.x, plateTop.y - 140);
  await page.mouse.move(s3.x, s3.y); await page.mouse.down();
  await page.mouse.move(plateTop.x, plateTop.y, { steps: 12 }); await page.mouse.move(blockTop.x, blockTop.y, { steps: 14 });
  check(await page.evaluate(() => !!document.querySelector('.sellasso polyline.paint')), 'the paint stroke shows');
  await page.mouse.up(); await wait(250);
  await selIs(['body:Plate', 'body:Block'], 'Paint Selection picks what the stroke passes over');
  await page.keyboard.press('1');
  check(await page.evaluate(() => window.jdcad.selectOpts().mode) === 'window', 'key 1: back to Window Selection');

  // ---------------------------------------------------------------- Select Other: hold still
  await click(blank);
  await hold(postSide);
  const so = await page.evaluate(() => { const m = document.querySelector('.selother'); return m ? { tabs: [...m.querySelectorAll('.seg button')].map((b) => `${b.classList.contains('on') ? '*' : ''}${b.textContent}`), rows: [...m.querySelectorAll('.menu-item .mi-label')].map((x) => x.textContent) } : null; });
  check(!!so && JSON.stringify(so.tabs) === JSON.stringify(['*Depth', 'Parents']), `holding still opens Select Other on Depth (${JSON.stringify(so)})`);
  check(so?.rows[0] === 'Body · Post', `Depth lists what is under the cursor (${so?.rows.join(' | ')})`);
  await selIs([], 'the release picked nothing');
  await page.locator('.selother .seg button', { hasText: 'Parents' }).click();
  await wait(100);
  const par = await page.evaluate(() => [...document.querySelectorAll('.selother .menu-item .mi-label')].map((x) => x.textContent));
  check(JSON.stringify(par) === JSON.stringify(['Face · Post', 'Body · Post', 'Component · Post:1', 'Design · Untitled']), `Parents: face, body, component, design (${par.join(' | ')})`);
  await page.locator('.selother .menu-item', { hasText: 'Component · Post:1' }).hover();
  check(await page.evaluate(() => { const hv = window.jdcad.vp.hl.hover; return Array.isArray(hv) && hv.length === 1 && hv[0].kind === 'body'; }), 'hovering a row lights it');
  await page.locator('.selother .menu-item', { hasText: 'Component · Post:1' }).click();
  await wait(150);
  await selIs(['comp:Post:1'], 'a Parents row picks it');
  check(await page.evaluate(() => !document.querySelector('.selother')), 'and the pop-up closes');
  await hold(plateTop);
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => !document.querySelector('.selother')), 'Escape closes Select Other');

  // ---------------------------------------------------------------- right-click: picks first, then the menu
  await click(blank);
  await page.mouse.click(blockTop.x, blockTop.y, { button: 'right' });
  await wait(300);
  await selIs(['body:Block'], 'a right-click picks what is under the cursor');
  const mm = (await menuItems())[0] || [];
  check(mm[0] === 'Create Selection Set' && mm[mm.length - 1] === 'Find in Browser', `the menu's list: Create Selection Set first, Find in Browser last (${mm.join(' | ')})`);
  await menuClick('Create Selection Set');
  await wait(300);
  check(JSON.stringify(await page.evaluate(() => window.jdcad.selectionSets().map((s) => s.name))) === '["Selection Set1"]', 'Create Selection Set makes "Selection Set1"');
  const r1 = await rows();
  check(r1.indexOf('Selection Sets') === r1.indexOf('Named Views') + 1 && r1[r1.indexOf('Selection Sets') + 1] === 'Selection Set1', `the Selection Sets folder after Named Views (${r1.join(' | ')})`);
  await page.keyboard.press('Escape');
  await click(plateTop);
  await click(blockTop, ['Control']);
  await page.mouse.click(blockTop.x, blockTop.y, { button: 'right' });
  await wait(300);
  await selIs(['body:Plate', 'body:Block'], 'a right-click on a picked part keeps what is picked');
  await page.keyboard.press('Escape');
  await click(blockTop);
  await page.mouse.click(plateTop.x, plateTop.y, { button: 'right' });
  await wait(300);
  await selIs(['body:Plate'], 'a right-click on a part not picked picks it alone');
  await page.keyboard.press('Escape');
  await click(postSide);
  await page.mouse.click(postSide.x, postSide.y, { button: 'right' });
  await wait(300);
  await menuClick('Find in Browser');
  await wait(300);
  check(await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row.flash .tn')].map((x) => x.textContent).join()) === 'Post', 'Find in Browser opens the component and flashes the part\'s row');

  // ---------------------------------------------------------------- Move/Copy picks
  await click(blank);
  await page.keyboard.press('m');
  await page.waitForFunction(() => window.jdcad.command?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  await page.mouse.move(blockTop.x, blockTop.y); await wait(200);
  check(await page.evaluate(() => { const hv = window.jdcad.vp.hl.hover; const l = Array.isArray(hv) ? hv : [hv]; return l.length === 1 && l[0]?.kind === 'body'; }), 'Move: the cursor over a part lights the whole part');
  check(await page.evaluate(() => !!window.jdcad.command.ghost), 'Move: a faint handle follows the cursor before anything is picked');
  check(await hint() === 'Select bodies to move', `Move's prompt (${await hint()})`);
  await click(blockTop);
  const mv = await page.evaluate(() => { const c = window.jdcad.command; return { n: c.bodies.items.length, ghost: !!c.ghost, o: c.pivot().o }; });
  check(mv.n === 1 && !mv.ghost, 'Move: a click picks the part (the faint handle goes)');
  check(Math.abs(mv.o[0] - 18) < 0.3 && Math.abs(mv.o[1] - 2) < 0.3 && Math.abs(mv.o[2] - 2) < 1e-3, `Move: the handle sits where the part was clicked (${mv.o.map((v) => v.toFixed(2))})`);
  await click(plateTop);
  check(await page.evaluate(() => window.jdcad.command.bodies.items.length) === 2, 'Move: another click adds');
  await click(plateTop);
  check(await page.evaluate(() => window.jdcad.command.bodies.items.length) === 1, 'Move: a click on a picked part drops it');
  await drag(br, { x: plateFar.x - 8, y: Math.min(plateFar.y, bx.y0) - 8 });
  check(await page.evaluate(() => window.jdcad.command.bodies.items.length) === 2, 'Move: a crossing box adds the parts it touches');
  await bodyRow('Plate').click();
  await wait(150);
  check(await page.evaluate(() => window.jdcad.command.bodies.items.length) === 1, 'Move: a browser row toggles the part in the selection');
  await page.keyboard.press('Escape');
  await wait(200);
  // preselection: a face alone (no priority) comes in as a face (Move Object: Faces, since 0.53.0), the handle
  // at the click
  await page.evaluate(() => window.jdcad.togglePriority('body'));
  await click(blockTop);
  await page.keyboard.press('m');
  await page.waitForFunction(() => window.jdcad.command?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  const pre = await page.evaluate(() => { const c = window.jdcad.command; return { obj: c.object.value, items: c.faces.items.map((i) => i.kind), o: c.pivot().o }; });
  check(pre.obj === 'faces' && JSON.stringify(pre.items) === '["face"]' && Math.abs(pre.o[2] - 2) < 1e-3, `Move: a face picked first comes in as a face, the handle at the pick (${JSON.stringify(pre)})`);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.jdcad.togglePriority('body'));
  // the body menu's Move/Copy…
  await bodyRow('Block').click({ button: 'right' });
  await wait(200);
  check((await menuItems())[0]?.[0] === 'Move/Copy…', `the body menu starts with Move/Copy… (${(await menuItems())[0]?.slice(0, 3).join(' | ')})`);
  await menuClick('Move/Copy…');
  await page.waitForFunction(() => window.jdcad.command?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  check(await page.evaluate(() => window.jdcad.command?.bodies.items.map((i) => window.jdcad.doc.bodyState(i.bodyId).name).join()) === 'Block', 'and it opens Move/Copy with that part');
  await page.keyboard.press('Escape');
  await wait(200);

  // ---------------------------------------------------------------- Component Drag: POSITION, Capture, Revert
  await click(blank);
  const postTop = await scr([5, 13, 6]);
  const before = await box('Post');
  await drag(postTop, { x: postTop.x + 90, y: postTop.y + 15 });
  const pend = await page.evaluate(() => [...(window.jdcad.pendingPos || new Map())].map(([c, d]) => [window.jdcad.compLabel(c), d]));
  check(pend.length === 1 && pend[0][0] === 'Post:1' && Math.hypot(...pend[0][1]) > 0.5, `dragging a part moves its component (${JSON.stringify(pend)})`);
  check((await groups()).includes('POSITION'), `the POSITION group shows while the move waits (${(await groups()).join(' | ')})`);
  check(/Capture Position/.test(await hint()), `the hint says what to do (${await hint()})`);
  check(JSON.stringify(await box('Post')) === JSON.stringify(before), 'nothing in the model moved yet');
  check((await feats()).every((n) => !/^Position/.test(n)), 'no timeline step yet');
  await h.shot('flow21_position');
  await page.locator('.tb-big[data-cmd="position.capture"]').click();
  await settle();
  const fs1 = await feats();
  check(fs1[fs1.length - 1] === 'Position1', `Capture Position: a Position1 step (${fs1.join(', ')})`);
  const after = await box('Post');
  check(Math.abs(after.min[0] - before.min[0] - pend[0][1][0]) < 1e-3 && Math.abs(after.min[2] - before.min[2] - pend[0][1][2]) < 1e-3, `the part is where it was dragged (${after.min.map((v) => v.toFixed(3))})`);
  check(!(await groups()).includes('POSITION') && !(await hint()), 'the POSITION group and the hint go');
  // drag again, Revert
  const postTop2 = await scr([5 + pend[0][1][0], 13 + pend[0][1][1], 6 + pend[0][1][2]]);
  await drag(postTop2, { x: postTop2.x - 60, y: postTop2.y });
  check((await groups()).includes('POSITION'), 'a second drag waits again');
  await page.locator('.tb-big[data-cmd="position.revert"]').click();
  await wait(200);
  check(!(await groups()).includes('POSITION') && await page.evaluate(() => !window.jdcad.vp.posOffsets), 'Revert puts it back');
  // drag, Ctrl+Z puts it back first
  await drag(postTop2, { x: postTop2.x - 60, y: postTop2.y });
  await page.keyboard.press('Control+z');
  await wait(200);
  check(!(await groups()).includes('POSITION') && (await feats()).includes('Position1'), 'Ctrl+Z takes the waiting drag back first (the captured step stays)');
  // drag, then a command: captured first
  await drag(postTop2, { x: postTop2.x - 60, y: postTop2.y });
  await page.keyboard.press('m');
  await page.waitForFunction(() => window.jdcad.command?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  await settle();
  check((await feats()).includes('Position2') && !(await groups()).includes('POSITION'), `a command captures what waits first (${(await feats()).slice(-2).join(', ')})`);
  await page.keyboard.press('Escape');
  await wait(200);
  // the grounded Foot and the top-level Block stay put
  const footTop = await scr([21.5, 13.5, 1]);
  const fb = await box('Foot');
  await drag(footTop, { x: footTop.x + 80, y: footTop.y });
  check(await page.evaluate(() => !window.jdcad.pendingPos?.size) && JSON.stringify(await box('Foot')) === JSON.stringify(fb), 'a grounded component does not drag');
  await selIs(['body:Foot'], 'the press on it was a click');
  // Component Drag off: a drag on the post draws a box; Alt drags anyway
  await page.evaluate(() => window.jdcad.setSelectOpts({ compDrag: false }));
  const pp = await page.evaluate(() => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((x) => a.doc.bodyState(x).name === 'Post'); const bb = a.vp.bodies.get(id).mesh.geometry.boundingBox; return [(bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, bb.max.z]; });
  const postTop3 = await scr(pp);
  await drag(postTop3, { x: postTop3.x + 80, y: postTop3.y + 20 });
  check(await page.evaluate(() => !window.jdcad.pendingPos?.size), 'Component Drag off: the part does not drag');
  await page.keyboard.down('Alt');
  await drag(postTop3, { x: postTop3.x + 80, y: postTop3.y + 20 });
  await page.keyboard.up('Alt');
  check(await page.evaluate(() => window.jdcad.pendingPos?.size === 1), 'Component Drag off: Alt drags it');
  await page.locator('.tb-big[data-cmd="position.revert"]').click();
  await page.evaluate(() => window.jdcad.setSelectOpts({ compDrag: true }));

  // ---------------------------------------------------------------- Selection Tools
  await click(blockTop);
  await page.locator('.tb-group-label', { hasText: 'SELECT' }).click();
  await page.locator('.menu .menu-item', { hasText: 'Selection Tools' }).hover();
  await wait(350);
  await menuClick('Select By Name');
  await page.waitForFunction(() => window.jdcad.command?.id === 'select.byName', null, { timeout: 10000 }).catch(() => {});
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title').textContent.trim()) === 'SELECT BY NAME', 'the Select By Name dialog');
  await page.waitForFunction(() => document.activeElement?.closest?.('.cmd-dialog') && document.activeElement.tagName === 'INPUT', null, { timeout: 3000 }).catch(() => {});
  await page.keyboard.type('PLA');
  await wait(250);
  await selIs(['body:Plate'], 'Select By Name: the matches light up as you type (not case-sensitive)');
  check(await info() === '1 body found.', `the count (${await info()})`);
  await typeInto('Name', 'Post*');
  await selIs(['body:Post', 'comp:Post:1'], 'a * wildcard; bodies and components');
  await page.locator('.cmd-dialog .drow:has(> label:text-is("Bodies")) input').uncheck();
  await wait(200);
  await selIs(['comp:Post:1'], 'Bodies off: components only');
  await cancel();
  await selIs(['body:Block'], 'Cancel puts back what was picked before');
  await page.evaluate(() => window.jdcad.runCommand('select.byName'));
  await wait(200);
  await page.keyboard.type('foot');
  await page.keyboard.press('Enter');
  await wait(250);
  check(!(await cmdId()), 'Enter is OK');
  await selIs(['body:Foot', 'comp:Foot:1'], 'OK keeps the matches picked');

  await page.evaluate(() => window.jdcad.runCommand('select.bySize'));
  await wait(250);
  const sz = await page.evaluate(() => { const c = window.jdcad.command; return [c.min.expr, c.max.expr]; });
  check(JSON.stringify(sz) === JSON.stringify(['4 11/32"', '14 7/16"']), `Select By Size starts from the smallest to the largest part (${sz.join(' to ')})`);
  await selIs(['body:Plate', 'body:Block', 'body:Post', 'body:Foot'], 'every part fits at first');
  await typeInto('Maximum Size', '6');
  await selIs(['body:Block', 'body:Foot'], 'Maximum 6": the small ones');
  await page.evaluate(() => { const r = document.querySelectorAll('.cmd-dialog .drange')[1]; r.value = '1000'; r.dispatchEvent(new Event('input')); });
  await wait(200);
  check(await page.evaluate(() => window.jdcad.command.max.expr) === '14 7/16"', 'the slider sets the size');
  await typeInto('Minimum Size', '7');
  await selIs(['body:Plate'], 'Minimum 7": the big one');
  check(await page.evaluate(() => Number(document.querySelectorAll('.cmd-dialog .drange')[0].value)) > 0, 'the size typed moves its slider');
  await pressOK();
  await selIs(['body:Plate'], 'OK keeps it');

  await click(blockTop);
  await page.evaluate(() => window.jdcad.runCommand('select.byBoundary'));
  await wait(300);
  const bd = await page.evaluate(() => { const c = window.jdcad.command; return { centroid: c.centroid.items.length, rows: [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector(':scope > label')?.textContent).filter(Boolean), sizes: [c.sx.expr, c.sy.expr, c.sz.expr], arrows: c.manips.length, shape: !!c.shapeObj }; });
  check(bd.centroid === 1 && JSON.stringify(bd.rows) === JSON.stringify(['Centroid', 'Boundary Shape', 'Selection Type', 'Intersected', 'X-Axis', 'Y-Axis', 'Z-Axis']), `Select By Boundary: the picked part is the centroid; its rows (${bd.rows.join(' | ')})`);
  check(JSON.stringify(bd.sizes) === JSON.stringify(['4"', '4"', '2"']) && bd.arrows === 3 && bd.shape, `the box fits the part, three size arrows, the boundary drawn (${JSON.stringify(bd)})`);
  await selIs(['body:Block'], 'Inside Boundary: the part itself');
  await page.selectOption('.cmd-dialog .drow:has(> label:text-is("Selection Type")) select', 'outside');
  await wait(200);
  await selIs(['body:Plate', 'body:Post', 'body:Foot'], 'Outside Boundary: everything else');
  await page.selectOption('.cmd-dialog .drow:has(> label:text-is("Selection Type")) select', 'inside');
  await typeInto('X-Axis', '14');
  await page.locator('.cmd-dialog .drow:has(> label:text-is("Intersected")) input').check();
  await wait(200);
  await selIs(['body:Block', 'body:Plate'], 'a wider box, Intersected: the plate it reaches counts');
  await page.selectOption('.cmd-dialog .drow:has(> label:text-is("Boundary Shape")) select', 'sphere');
  await wait(200);
  const sph = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector(':scope > label')?.textContent).filter(Boolean), r: window.jdcad.command.r.expr, arrows: window.jdcad.command.manips.length }));
  check(sph.rows.slice(-1)[0] === 'Radius' && !sph.rows.includes('X-Axis') && sph.r === '3"' && sph.arrows === 1, `Sphere: Radius only, set to hold the part (${JSON.stringify(sph)})`);
  await page.selectOption('.cmd-dialog .drow:has(> label:text-is("Boundary Shape")) select', 'cylinder');
  await wait(200);
  const cy = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector(':scope > label')?.textContent).filter(Boolean), r: window.jdcad.command.r.expr }));
  check(cy.rows.includes('X-Axis') && cy.rows.includes('Radius') && !cy.rows.includes('Y-Axis') && cy.r === '2 1/4"', `Cylinder: X-Axis and Radius, set to hold the part seen down X (${JSON.stringify(cy)})`);
  await h.shot('flow21_boundary');
  await pressOK();
  check(!(await cmdId()) && await page.evaluate(() => !window.jdcad.vp.groups.overlay.children.some((c) => c.userData.noFit)), 'OK: the boundary is gone from the canvas');

  await click(blank);
  await page.evaluate(() => window.jdcad.togglePriority('body'));
  await page.evaluate(() => window.jdcad.runCommand('select.seed'));
  await wait(200);
  check(await hint() === 'Select faces or edges to stop at', `Seed And Boundary asks for the boundary first (${await hint()})`);
  await click(plateTop);
  await page.locator('.cmd-dialog .drow:has(> label:text-is("Seed Object")) .selinp').click();
  await click(await scr([6, 0, 0.25]));
  await page.waitForFunction(() => /5 faces/.test(window.jdcad.command?.countEl?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  check(await info() === '5 faces found.', `the faces from the seed to the boundary (${await info()})`);
  await pressOK();
  const seedSel = await sel();
  check(seedSel.length === 5 && seedSel.every((s) => /^face:Plate#/.test(s)), `OK picks those faces (${seedSel.join(', ')})`);
  await page.evaluate(() => window.jdcad.togglePriority('body'));
  await page.evaluate(() => window.jdcad.runCommand('select.invert'));
  await wait(150);
  await selIs(['body:Plate', 'body:Block', 'body:Post', 'body:Foot'], 'Invert Selection: the faces drop out, every part the filters allow comes in');
  await click(blockTop);
  await page.evaluate(() => window.jdcad.runCommand('select.invert'));
  await selIs(['body:Plate', 'body:Post', 'body:Foot'], 'Invert Selection: all but the picked part');

  // ---------------------------------------------------------------- selection sets
  await page.locator('#browser .tree-row[data-set]:not([data-set=""])').first().click();
  await wait(200);
  await selIs(['body:Block'], 'a click on the set picks its parts again');
  await click(plateTop);
  await page.locator('#browser .tree-row[data-set]:not([data-set=""])').first().click({ button: 'right' });
  await wait(150);
  check(JSON.stringify((await menuItems())[0]) === JSON.stringify(['Select', 'Update', 'Rename', '---', 'Delete']), `the set's menu (${(await menuItems())[0]?.join(' | ')})`);
  await page.keyboard.press('Escape');
  await click(plateTop);
  await click(blockTop, ['Control']);
  await page.locator('#browser .tree-row[data-set]:not([data-set=""])').first().click({ button: 'right' });
  await menuClick('Update');
  await wait(200);
  await click(blank);
  await page.locator('#browser .tree-row[data-set]:not([data-set=""])').first().click();
  await wait(200);
  await selIs(['body:Plate', 'body:Block'], 'Update keeps what was picked then');
  await page.locator('#browser .tree-row[data-set]:not([data-set=""]) .tn').first().dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Base Plates');
  await page.keyboard.press('Enter');
  await wait(200);
  check(JSON.stringify(await page.evaluate(() => window.jdcad.selectionSets().map((s) => s.name))) === '["Base Plates"]', 'a double-click renames the set in place');
  await page.keyboard.press('Control+z');
  await wait(200);
  check(JSON.stringify(await page.evaluate(() => window.jdcad.selectionSets().map((s) => s.name))) === '["Selection Set1"]', 'Ctrl+Z undoes the rename');
  await page.keyboard.press('Control+y');
  await wait(200);
  const saved = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await settle();
  check(JSON.stringify(await page.evaluate(() => window.jdcad.selectionSets().map((s) => s.name))) === '["Base Plates"]', 'saved and reopened: the set is kept');
  await page.evaluate(() => window.jdcad.selectSet(window.jdcad.selectionSets()[0].id));
  await wait(200);
  await selIs(['body:Plate', 'body:Block'], 'and still picks its parts');
  await page.locator('#browser .tree-row[data-set]:not([data-set=""])').first().click({ button: 'right' });
  await menuClick('Delete');
  await wait(200);
  check((await rows()).every((r) => r !== 'Selection Sets'), 'Delete: with no set left the folder goes');

  // ---------------------------------------------------------------- the browser: Shift picks a run of rows
  await bodyRow('Plate').click();
  await bodyRow('Block').click({ modifiers: ['Shift'] });
  await selIs(['body:Plate', 'body:Block'], 'Shift+click in the browser picks the run of rows');
  await bodyRow('Plate').click({ modifiers: ['Control'] });
  await selIs(['body:Block'], 'Ctrl+click drops one');

  // ---------------------------------------------------------------- the sketch tab: SELECT before FINISH
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'line', id: 'l', from: [0, -4], to: [6, -4] }] });
  await page.evaluate(() => window.jdcad.editSketch(window.jdcad.doc.features.find((f) => f.name === 'Sketch5').id));
  await wait(400);
  const sg = await groups();
  check(sg[sg.length - 1] === 'FINISH' && sg[sg.length - 2] === 'SELECT', `in a sketch SELECT comes just before FINISH (${sg.join(' | ')})`);
  await page.evaluate(() => window.jdcad.runCommand('sketch.finish'));
  await settle();

  await h.shot('flow21_end');
  const errs = h.logs.filter((l) => !/favicon|DevTools/.test(l));
  check(errs.length === 0, `no console errors or warnings${errs.length ? `: ${errs.slice(0, 5).join(' / ')}` : ''}`);
} finally {
  await h.close();
}
