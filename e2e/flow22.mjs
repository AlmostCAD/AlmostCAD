// SHOP workspace (0.13.0): the workspace switcher, the shop floor (12 generic machines, name tags, the browser tree),
// picking and dragging a machine (snapped, undo / redo in SHOP), Rotate / Remove / Add Machine, the MACHINE panel; the
// Toolpath Check (the sample sheet, play / step, the checks, a bad program from the automation with its finding
// pinned and played to); the Bend Sequence of a sheet metal part of the design (steps, checks, the BEND PROFILE panel,
// the bar's step chips); every other simulation opens and plays; the job flow plays the piece through the shop; the
// shop tool (state, simulate, toolpath, seek); Preferences > Shop Machines (the new machines and speeds, a plasma table
// size that rebuilds the floor's table); back to DESIGN with the design as it was; no console errors.
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const wait = (ms) => page.waitForTimeout(ms);
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const ws = (fn, arg) => page.evaluate(fn, arg);
const visible = (sel) => page.evaluate((s) => { const el = document.querySelector(s); return !!el && el.offsetParent !== null && getComputedStyle(el).display !== 'none'; }, sel);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
/** Where a machine stands on screen (its footprint's middle, a third of its height up). */
const machineAt = (id) => page.evaluate((mid) => {
  const app = window.jdcad, w = app.shopWs, md = w.floor.model(mid);
  md.group.updateMatrixWorld(true);
  const fp = md.footprint;
  const p = md.group.localToWorld(new md.group.position.constructor((fp.x0 + fp.x1) / 2, (fp.y0 + fp.y1) / 2, md.top / 3));
  const s = app.vp.toScreen(p), r = app.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, id);

try {
  // ---------------------------------------------------------------- a sheet metal part in the design (a piece of the job)
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: 'origin', size: [24, 10] }] }, 'blank sketch');
  await ok('add_feature', { command: 'sm.flange', inputs: { sel: { sketch: 'Sketch1' }, rule: 'galv-20' } }, 'base flange 20 ga');
  const T = 0.0359;
  for (const near of [[12, 0, T], [12, 10, T]]) {
    const body = await page.evaluate(() => window.jdcad.bodyList.find((b) => b.kind === 'sheet').id);
    await ok('add_feature', { command: 'sm.flange', inputs: { sel: { body, edge: { near } }, height: '2 in' } }, `flange at y ${near[1]}`);
  }
  await settle();
  const designView = await ws(() => { const n = window.jdcad.vp.nav; return { t: n.target.toArray(), d: n.dist }; });

  // ---------------------------------------------------------------- the workspace switcher
  await page.click('.ws-switch');
  await wait(200);
  const wsItems = await texts('.menu .menu-item .mi-label');
  check(wsItems.includes('DESIGN') && wsItems.includes('DRAWING') && wsItems.includes('SHOP'), `the switcher lists DESIGN, DRAWING, SHOP (${wsItems.join(', ')})`);
  await page.locator('.menu .menu-item', { hasText: 'SHOP' }).click();
  await wait(1200);
  check(await ws(() => window.jdcad.workspace === 'shop' && document.getElementById('app').classList.contains('shop-mode')), 'SHOP is on (shop-mode)');
  check(await visible('#shop-bar') && !(await visible('#timeline')), 'the shop bar takes the timeline\'s row');
  check((await texts('.tb-tab')).join(',') === 'FLOOR,CUT,FORM,ASSEMBLE,SETTINGS', `ribbon tabs (${(await texts('.tb-tab')).join(',')})`);
  check(await ws(() => !window.jdcad.vp.groups.bodies.visible && window.jdcad.vp.groups.shop.visible), 'the design steps aside, the floor shows');
  const st0 = await ok('shop', { action: 'state' }, 'shop state');
  check(st0?.machines.length === 12, `12 generic machines (${st0?.machines.length})`);
  check(st0?.pieces.length === 1 && st0.pieces[0].route.join(' > ') === 'Cut · plasma > Press brake > Weld + assemble', `the job: one piece and its route (${JSON.stringify(st0?.pieces)})`);
  const tags = await texts('#overlay .shop-lbl .sl-name');
  check(tags.length === 12 && tags.includes('Press brake') && tags.includes('Plasma table'), `a name tag per machine (${tags.length})`);
  const rows = await texts('#browser .tree-row .tn');
  for (const r of ['Shop floor', 'Cutting', 'Forming', 'Welding', 'Plasma table', 'Press brake', 'TDC machine', 'Jobs', 'Body1']) check(rows.includes(r), `browser row ${r}`);
  check((await texts('#shop-bar .sb-chip')).join(' | ') === 'Cut · plasma | Press brake | Weld + assemble', 'the bar shows the piece\'s job flow');

  // ---------------------------------------------------------------- pick and drag a machine (snapped), undo / redo
  await page.locator('#browser .tree-row', { hasText: 'Shear' }).first().click();
  await wait(300);
  check(await visible('#shop-machine'), 'a machine row opens the MACHINE panel');
  check((await texts('#shop-machine .dc-v'))[0] === 'Shear', 'it is the shear');
  const before = await ws(() => { const m = window.jdcad.shopWs.layout.machines.find((x) => x.id === 'shear'); return { x: m.x, y: m.y }; });
  const at = await machineAt('shear');
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  for (let k = 1; k <= 8; k++) await page.mouse.move(at.x + k * 12, at.y - k * 2);     // to the right, clear of the plasma
  await page.mouse.up();
  await wait(300);
  const after = await ws(() => { const m = window.jdcad.shopWs.layout.machines.find((x) => x.id === 'shear'); return { x: m.x, y: m.y, saved: window.jdcad.prefs.shop?.machines?.find((q) => q.id === 'shear') }; });
  check(after.x !== before.x || after.y !== before.y, `the drag moved the shear (${JSON.stringify(before)} -> ${after.x}, ${after.y})`);
  check(Math.abs(after.x / 6 - Math.round(after.x / 6)) < 1e-9 && Math.abs(after.y / 6 - Math.round(after.y / 6)) < 1e-9, 'it snapped to 6"');
  check(after.saved && after.saved.x === after.x, 'the layout is saved in the preferences');
  await page.keyboard.press('Control+z');
  await wait(300);
  check(await ws(([x, y]) => { const m = window.jdcad.shopWs.layout.machines.find((q) => q.id === 'shear'); return m.x === x && m.y === y; }, [before.x, before.y]), 'Ctrl+Z puts it back');
  await page.keyboard.press('Control+y');
  await wait(300);
  check(await ws((x) => window.jdcad.shopWs.layout.machines.find((q) => q.id === 'shear').x === x, after.x), 'Ctrl+Y moves it again');
  await page.keyboard.press('r');
  await wait(200);
  check(await ws(() => window.jdcad.shopWs.layout.machines.find((q) => q.id === 'shear').rot === 90), 'R turns it a quarter turn');
  await page.keyboard.press('Delete');
  await wait(300);
  check(await ws(() => !window.jdcad.shopWs.layout.machines.some((q) => q.id === 'shear') && !window.jdcad.shopWs.floor.model('shear')), 'Delete takes it off the floor');
  await page.keyboard.press('Control+z');
  await wait(300);
  check(await ws(() => window.jdcad.shopWs.layout.machines.some((q) => q.id === 'shear')), 'and Undo brings it back');
  await page.evaluate(() => window.jdcad.runCommand('shop.add.rolls'));
  await wait(300);
  check(await ws(() => window.jdcad.shopWs.layout.machines.some((q) => q.id === 'rolls-2') && window.jdcad.shopWs.sel === 'rolls-2'), 'Add Machine puts a second rolls on the floor and picks it');
  await page.keyboard.press('Control+z');
  await wait(300);
  await page.keyboard.press('Escape');
  // dropped on another machine: red while it is there, put back where it stood when let go
  const shear0 = await ws(() => { const m = window.jdcad.shopWs.layout.machines.find((x) => x.id === 'shear'); return { x: m.x, y: m.y, rot: m.rot }; });
  const sAt = await machineAt('shear'), pAt = await machineAt('plasma');
  await page.mouse.move(sAt.x, sAt.y);
  await page.mouse.down();
  for (let k = 1; k <= 10; k++) await page.mouse.move(sAt.x + ((pAt.x - sAt.x) * k) / 10, sAt.y + ((pAt.y - sAt.y) * k) / 10);
  await wait(150);
  check(await ws(() => window.jdcad.shopWs.floor.items.get('shear').hl === 'bad'), 'over the plasma table the shear shows red');
  await page.mouse.up();
  await wait(300);
  check(await ws((s0) => { const m = window.jdcad.shopWs.layout.machines.find((x) => x.id === 'shear'); return m.x === s0.x && m.y === s0.y; }, shear0), 'dropped on the plasma table it goes back where it stood');
  check((await texts('.toast')).some((t) => /would stand on the plasma table/.test(t)), `and says why (${(await texts('.toast')).join(' | ')})`);
  check(await ws(() => window.jdcad.shopWs.badIds.size === 0), 'no machine stands on another');

  // ---------------------------------------------------------------- Toolpath Check: the sample sheet
  await page.evaluate(() => window.jdcad.setTab('cut'));
  await wait(200);
  await page.click('.tb-big[data-cmd="shop.toolpath"]');
  await page.waitForSelector('#shop-toolpath', { state: 'visible', timeout: 20000 });
  await wait(600);
  let facts = await ok('shop', { action: 'state' }, 'state with the toolpath open');
  check(facts?.simulation?.kind === 'TOOLPATH CHECK' && /Body1/.test(facts.simulation.facts.File), `the bar's piece is cut (${facts?.simulation?.facts.File})`);
  await page.locator('#shop-toolpath button', { hasText: 'Sample Sheet' }).click();
  await wait(500);
  facts = await ok('shop', { action: 'state' }, 'state with the sample sheet');
  const tf = facts?.simulation?.facts || {};
  check(/Sample sheet · Plasma/.test(tf.File || ''), `the sample program reads as Plasma (${tf.File})`);
  check(tf['Parts / pierces'] === '6 / 8', `parts / pierces (${tf['Parts / pierces']})`);
  check(facts.simulation.checks.length === 11 && facts.simulation.checks.filter((c) => c.severity === 'ok').length >= 8, `eleven checks, the clean ones ticked (${JSON.stringify(facts.simulation.checks.map((c) => c.severity))})`);
  check(await visible('#shop-bar .sb-scrub'), 'the bar shows the toolpath\'s time line');
  await page.locator('#shop-toolpath button', { hasText: 'Step' }).click();
  await wait(300);
  const t1 = await ws(() => window.jdcad.shopWs.player.t);
  check(t1 > 0, `Step plays to the first part (${t1})`);
  await page.locator('#shop-toolpath button', { hasText: 'Run' }).click();
  await wait(1500);
  const t2 = await ws(() => window.jdcad.shopWs.player.t);
  check(t2 > t1, `Run plays (${t1} -> ${t2})`);
  check(await ws(() => window.jdcad.shopWs.floor.model('plasma').state.torch !== undefined), 'the torch follows');
  await page.locator('#shop-toolpath button', { hasText: 'Stop' }).click();
  await wait(200);
  check(await ws(() => window.jdcad.shopWs.player.t === 0 && !window.jdcad.shopWs.player.playing), 'Stop goes back to the start');

  // a program with problems, from the automation: a rapid with the torch on, a hole cut after its part
  const bad = ['G90', 'G70', 'F200',
    'G00X2.000Y2.000', 'M03', 'G01X2.000Y8.000', 'G01X12.000Y8.000', 'G01X12.000Y2.000', 'G01X2.000Y2.000', 'M05',   // a part's outline
    'G00X8.000Y5.000', 'M03', 'G03I-1.000J0.000', 'M05',                                                           // its hole, cut after it
    'G00X30.000Y2.000', 'M03', 'G00X40.000Y2.000', 'M05',                                                          // a rapid with the torch on
    'G00X120.000Y0.000', 'M30'].join('\n');
  const tp = await ok('shop', { action: 'toolpath', program: bad }, 'shop toolpath with a bad program');
  const sevOf = (re) => tp?.simulation?.checks.find((c) => re.test(c.text))?.severity;
  check(sevOf(/Rapid with the torch on/) === 'error', 'the rapid with the torch on is an error');
  check(sevOf(/Hole cut after its part/) === 'warn', 'the late hole is a warning');
  await page.locator('#shop-toolpath .sp-check.finding', { hasText: 'Rapid with the torch on' }).click();
  await wait(300);
  check(await visible('#overlay .fab-pin.error'), 'a finding pins its spot');
  check(await ws(() => window.jdcad.shopWs.player.t > 0), 'and plays to where it happens');

  // ---------------------------------------------------------------- Bend Sequence of the design's part
  const bs = await ok('shop', { action: 'simulate', machine: 'brake', piece: 'Body1' }, 'shop simulate brake Body1');
  check(bs?.simulation?.kind === 'BEND SEQUENCE' && bs.simulation.steps.length === 2, `two bends planned (${JSON.stringify(bs?.simulation?.steps)})`);
  check(bs?.simulation?.checks.length >= 5 && bs.simulation.checks.every((c) => c.severity === 'ok'), `the U part bends clean (${JSON.stringify(bs?.simulation?.checks.map((c) => c.severity))})`);
  check(await visible('#shop-bend-profile'), 'the BEND PROFILE panel shows');
  check((await texts('#shop-bar .sb-chip')).length === 2, 'the bar shows a chip per bend');
  await ok('shop', { action: 'seek', step: 2 }, 'seek to bend 2');
  check(await ws(() => window.jdcad.shopWs.player.markIndex() === 1), 'at bend 2');
  check(/STEP 2/.test((await texts('#shop-bend-profile .fp-title'))[0] || ''), 'the profile follows the step');
  // in the middle of bend 1's stroke (each step: gauge, place, approach, then the bend)
  await page.evaluate(() => { const p = window.jdcad.shopWs.player; p.seek(p.marks[0].t + 2.5); });
  await wait(300);
  check((await texts('#shop-bend-profile svg text')).some((t) => /clears the ram/.test(t)), 'the profile says the flange clears the ram');

  // ---------------------------------------------------------------- every other simulation opens and plays
  for (const [cmd, kind] of [['shop.shear', 'SHEAR'], ['shop.tdc', 'ROLL FORMING'], ['shop.pittsburgh', 'ROLL FORMING'], ['shop.edger', 'ROLL FORMING'], ['shop.beader', 'ROLL FORMING'], ['shop.rolls', 'ROLLS'], ['shop.weld', 'WELDING'], ['shop.spot', 'SPOT WELDING'], ['shop.pins', 'PIN SPOTTER']]) {
    await page.evaluate((c) => window.jdcad.runCommand(c), cmd);
    await wait(900);
    const r = await ws(() => { const w = window.jdcad.shopWs, p = w.player; const t0 = p.t; p.seek(p.duration / 2); return { kind: w.sim?.constructor.title, dur: p.duration, marks: p.marks.length, moved: p.t > t0 }; });
    // the welding table gets the design's U part: no two flanges meet, so there is no seam (no marks) — it assembles
    check(r.kind === kind && r.dur > 0 && (r.marks > 0 || kind === 'WELDING') && r.moved, `${cmd} opens ${kind} and plays (${JSON.stringify(r)})`);
  }
  await page.keyboard.press('Escape');
  await wait(300);
  check(await ws(() => !window.jdcad.shopWs.sim && window.jdcad.shopWs.floor.model('pinSpotter').state.down === 0), 'Escape closes the simulation and puts the machine back');

  // ---------------------------------------------------------------- the job flow: the piece through the shop
  await page.click('#shop-bar .tl-ctrl[aria-label="Play this piece through the shop"]');
  const seen = new Set();
  // the flow plays each machine at its flow speed (about a minute in all); a busy machine plays it slower, so wait
  // until it ends, up to 3 minutes
  for (let i = 0; i < 360; i++) {
    await wait(500);
    const f = await ws(() => ({ run: !!window.jdcad.shopWs.flowRun, sim: window.jdcad.shopWs.sim?.constructor.id }));
    if (f.sim) seen.add(f.sim);
    if (!f.run) break;
  }
  check(['toolpath', 'bend', 'weld'].every((s) => seen.has(s)), `the flow played cut, brake, weld (${[...seen].join(', ')})`);
  check(!(await ws(() => !!window.jdcad.shopWs.flowRun)), 'and ended');
  check(await ws(() => !window.jdcad.shopWs.sim && !document.querySelector('#overlay .shop-lbl.sim')), 'at the end the last machine puts its work away and the name tags come back');
  check(await ws(() => document.querySelectorAll('#shop-bar .sb-chip .sb-done').length === 3), 'every step of the piece is ticked done');
  await page.keyboard.press('Escape');

  // ---------------------------------------------------------------- Preferences > Shop Machines
  await page.evaluate(() => window.jdcad.runCommand('shop.machines'));
  await page.waitForSelector('.prefs', { timeout: 10000 });
  const labels = await texts('.prefs-page .drow label');
  for (const l of ['Rapid speed (in/min)', 'Pierce time (seconds)', 'Roll stations', 'Thickest sheet', 'Feed speed (ft/min)', 'Roll length', 'Welding speed (in/min)', 'Throat depth']) check(labels.includes(l), `Shop Machines row: ${l}`);
  const heads = await texts('.prefs-page h3');
  for (const hd of ['TDC machine', 'Pittsburgh machine', 'Edger', 'Beader', 'Rolls', 'Welding table', 'Spot welder']) check(heads.includes(hd), `Shop Machines section: ${hd}`);
  const len = page.locator('.prefs-page .drow', { hasText: 'Cutting area length' }).first().locator('input');
  await len.fill('144');
  const wid = page.locator('.prefs-page .drow', { hasText: 'Cutting area width' }).first().locator('input');
  await wid.fill('72');
  await page.locator('.modal button', { hasText: 'OK' }).click();
  await wait(800);
  check(await ws(() => window.jdcad.shopWs.floor.items.get('plasma').params.bedX === 144 && window.jdcad.shopWs.floor.items.get('plasma').params.bedY === 72), 'the floor\'s plasma table takes the shop\'s 6\' x 12\'');
  check((await texts('#overlay .shop-lbl .sl-sub')).includes("6' x 12'"), 'its name tag says so');

  // ---------------------------------------------------------------- back to DESIGN
  await page.evaluate(() => window.jdcad.setWorkspace('design'));
  await wait(800);
  check(await ws(() => window.jdcad.vp.groups.bodies.visible && !window.jdcad.vp.groups.shop.visible && !document.getElementById('app').classList.contains('shop-mode')), 'DESIGN: the design is back, the floor gone');
  check(await visible('#timeline') && !(await visible('#shop-bar')), 'the timeline is back');
  check((await texts('#overlay .shop-lbl')).length === 0, 'no shop name tags left');
  const view2 = await ws(() => { const n = window.jdcad.vp.nav; return { t: n.target.toArray(), d: n.dist }; });
  check(Math.abs(view2.d - designView.d) < 1e-6 && view2.t.every((v, i) => Math.abs(v - designView.t[i]) < 1e-6), 'the design\'s view is as it was');
  await ok('shop', { action: 'open' }, 'shop open');
  check(await ws(() => window.jdcad.workspace === 'shop'), 'the shop tool opens SHOP again');
  await ok('shop', { action: 'close' }, 'shop close');

  await h.shot('flow22_end');
  const errs = h.logs.filter((l) => !/favicon|DevTools/.test(l));
  check(errs.length === 0, `no console errors or warnings${errs.length ? `: ${errs.slice(0, 5).join(' / ')}` : ''}`);
} finally {
  await h.close();
}
