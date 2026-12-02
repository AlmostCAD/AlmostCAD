// Build steps (Stage 13b): the machine stand (welded frame, top plate bolted on with four 1/2-13 bolts, side bracket)
// built through the automation API, then: the BUILD STEPS panel (Make Steps from the exploded view in one undo step,
// the player — Next flies the step's parts in orange, Back, Last, Overview, Play / Pause —, rename inline, the note
// window, Move Up, Merge with Previous, Move Selected Here, Delete Step, undo), hidden bodies leaving the steps, a
// command and the exploded view's amount ending the player, the Sliders panel folding out of the way, the build sheets
// (17 x 11 PDF job: cover, bill of materials, a page per step, pictures off screen with the screen left as it was), the
// web page (one file: opens offline, steps with Back / Next / keys, the model drawn, a phone layout, no WebGL), the
// automation tool and the build exports, get_state, save + reopen, light theme and a small window.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './harness.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const h = await launch();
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
const undoDepth = () => page.evaluate(() => window.jdcad.doc.history.undoStack.length);
const lastUndo = () => page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1)?.label);
const idOf = (name) => page.evaluate((n) => [...window.jdcad.vp.bodies.keys()].find((id) => window.jdcad.doc.bodyState(id).name === n), name);
const off = (id) => page.evaluate((id) => window.jdcad.vp.bodyOffset(id), id);
const stored = () => page.evaluate(() => JSON.parse(JSON.stringify(window.jdcad.doc.data.build ?? null)));
const names = async () => ((await stored())?.steps || []).map((s) => s.name);
const bState = () => page.evaluate(() => { const b = window.jdcad.build; return { k: b.k, n: b.steps().length, playing: b.playing, active: b.active, u: b.u, anim: !!b.anim }; });
const stepView = () => page.evaluate(() => { const sv = window.jdcad.vp.stepView; return sv ? { hide: [...sv.hide], tint: [...sv.tint] } : null; });
const shown = () => page.evaluate(() => [...window.jdcad.vp.bodies.values()].filter((b) => b.group.visible).map((b) => b.id));
const panelOpen = () => page.evaluate(() => getComputedStyle(document.getElementById('build')).display !== 'none');
const panelText = () => page.evaluate(() => document.querySelector('#build .fpanel-body')?.innerText || '');
const rows = () => page.evaluate(() => [...document.querySelectorAll('#build .bs-list .tree-row')].map((r) => ({ label: r.querySelector('.tn').textContent, badge: r.querySelector('.badge')?.textContent || '', on: r.classList.contains('selected') })));
const where = () => page.evaluate(() => document.querySelector('#build .bs-where')?.textContent || '');
const ctrl = (label) => page.locator(`#build .tl-ctrl[aria-label="${label}"]`);
const disabled = (label) => ctrl(label).evaluate((b) => b.disabled);
const flown = () => page.waitForFunction(() => !window.jdcad.build.anim, null, { timeout: 20000 }).catch(() => {});
const counted = () => page.waitForFunction(() => !/Counting/.test(document.querySelector('#build .fpanel-body')?.innerText || ''), null, { timeout: 20000 }).catch(() => {});
const partsRows = () => page.evaluate(() => [...document.querySelectorAll('#build .bs-parts tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent)));
const lastToast = () => page.evaluate(() => document.querySelector('#toasts .toast:last-child')?.textContent || '');
const rowMenu = async (rowText, item) => {
  await page.click(`#build .bs-list .tree-row:has-text("${rowText}")`, { button: 'right' });
  await page.click(`.menu .menu-item:has-text("${item}")`);
  await page.waitForTimeout(250);
};
/** Escape closes a menu (the menu listens a moment after it opens: press again until it is gone). */
const closeMenu = async () => {
  for (let i = 0; i < 5 && await page.evaluate(() => !!document.querySelector('.menu')); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }
};
const STUB = () => {
  const names = ['openFile', 'openPath', 'saveFile', 'saveFileAs', 'importFile', 'pickFolder', 'fileExists', 'getRecent', 'addRecent', 'clearRecent', 'getPrefs', 'setPrefs', 'autosaveWrite', 'autosaveList', 'autosaveClear', 'appInfo', 'showItemInFolder', 'openExternal', 'setTitle', 'setDirty', 'automationStatus', 'automationSetEnabled', 'automationInstallClaude', 'onAutomationCall', 'jductcamRequest', 'jductcamFind', 'jductcamLaunch', 'onOpenFile', 'onRequestDirtyState', 'onRequestSave', 'onRecoveryRequest', 'onPaletteRequest', 'rendererReady'];
  const stub = {};
  for (const n of names) stub[n] = async () => null;
  stub.printPdf = async (o) => { window.__pdf = o; return 'C:/Users/me/Desktop/Machine Stand build instructions.pdf'; };
  stub.exportFile = async (o) => { window.__file = o; return 'C:/Users/me/Desktop/Machine Stand build instructions.html'; };
  stub.printPdfTo = async (o) => { window.__pdfTo = o; return { path: o.path, size: o.html.length }; };
  stub.writeFile = async (o) => { window.__written = o; return { path: o.path, size: o.data.length }; };
  window.jdcadHost = stub;
};
/** Pixels of an element's screenshot, counted in the page: [orange, distinct colours (of 4096 bins)]. */
const pixels = (p, sel) => p.locator(sel).screenshot().then((png) => p.evaluate(async (b64) => {
  const img = new Image();
  img.src = `data:image/png;base64,${b64}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let orange = 0;
  const bins = new Set();
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gr = d[i + 1], b = d[i + 2];
    if (r > 190 && gr > 90 && gr < 175 && b < 110 && r - b > 120) orange++;
    bins.add(((r >> 4) << 8) | ((gr >> 4) << 4) | (b >> 4));
  }
  return { orange, colours: bins.size, hash: d.reduce((a, v, i) => (i % 97 ? a : (a * 31 + v) % 1000000007), 7) };
}, png.toString('base64')));

try {
  // ---------------------------------------------------------------- ribbon and menus
  // the ribbon is drawn a moment after boot on a busy machine (two lanes at once): wait for the motion group's button
  await page.waitForFunction(() => !!document.querySelector('.tb-big[data-cmd="motion.axis"]'), null, { timeout: 30000 }).catch(() => {});
  const motion = await page.evaluate(() => [...document.querySelector('.tb-big[data-cmd="motion.axis"]').closest('.tb-group').querySelectorAll('.tb-big')].map((b) => b.dataset.cmd));
  check(JSON.stringify(motion) === JSON.stringify(['motion.axis', 'motion.study', 'motion.explode', 'motion.sliders', 'motion.build']), `MOTION group: Machine Axis, Motion Study, Explode, Sliders, Build Steps (${motion})`);
  check(await page.evaluate(() => !!document.querySelector('.tb-big[data-cmd="motion.build"] svg')), 'Build Steps has its icon');
  await page.click('.tb-group-label:has-text("EXPORT")');
  await page.waitForTimeout(200);
  const exportItems = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map((e) => e.textContent.trim()));
  check(exportItems.some((t) => /^Export Build Sheets…/.test(t)) && exportItems.some((t) => /^Export Build Web Page…/.test(t)), `EXPORT menu: Export Build Sheets…, Export Build Web Page… (${exportItems.join(' | ')})`);
  await page.keyboard.press('Escape');
  await page.mouse.click(800, 600);

  // ---------------------------------------------------------------- an empty design
  await page.click('.tb-big[data-cmd="motion.build"]');
  await page.waitForTimeout(250);
  check(await panelOpen(), 'Build Steps opens the BUILD STEPS panel');
  check(await page.evaluate(() => document.querySelector('#build .fp-title')?.textContent) === 'BUILD STEPS', 'panel title BUILD STEPS');
  check(/No build steps yet — Make Steps puts the parts in order/.test(await panelText()), 'empty: the hint says how');
  await page.click('#build button:has-text("Make Steps")');
  await page.waitForTimeout(200);
  check(/Nothing to put in steps yet/.test(await lastToast()) && await stored() === null, 'Make Steps on an empty design: a note, nothing made');
  await page.evaluate(() => window.jdcad.runCommand('motion.buildPdf'));
  await page.waitForTimeout(300);
  check(/Nothing to put in steps yet/.test(await lastToast()), 'Build Sheets on an empty design: a note');
  await page.click('#build .fp-btn[title="Close"]');
  check(!(await panelOpen()) && !(await bState()).active, 'Close: the panel goes, the player stops');

  // ---------------------------------------------------------------- the stand (automation)
  await ok('rename', { document: true, name: 'Machine Stand' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'fr', corner: 'origin', size: [36, 24] }] });
  await ok('add_feature', { command: 'fr.insert', inputs: { path: { sketch: 'Sketch1', curves: 'all' }, section: 'hss2x2x1/4', corners: 'miter' } }, 'frame');
  const holes = [[6, 0], [30, 0], [6, 24], [30, 24]];
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [-1, -1], size: [38, 26] }, ...holes.map(([x, y], i) => ({ type: 'circle', id: `h${i}`, center: [x, y], diameter: 0.5625, dimension: false }))] });
  const plateName = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, start: 'offset', offset: '1 in', d1: '3/8 in', op: 'new' } }, 'top plate'))?.bodies_created?.[0];
  for (const [x, y] of holes) await ok('add_feature', { command: 'part.insert', inputs: { part: '1/2-13 x 1-1/2 hex cap screw', at: { body: plateName, edge: { near: [x + 0.28125, y, 1.375] } }, fit: true, nut: 'hex', headWasher: 'sae', nutWasher: 'sae' } }, `bolt at ${x}, ${y}`);
  await ok('rename', { body: plateName, name: 'Top Plate' });
  await ok('create_sketch', { plane: 'YZ', geometry: [{ type: 'rectangle', id: 'b', corner: [8, -4], size: [8, 3] }] });
  const brName = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch3' }, start: 'offset', offset: '37 in', d1: '1/4 in', op: 'new' } }, 'side bracket'))?.bodies_created?.[0];
  await ok('rename', { body: brName, name: 'Bracket' });
  await ok('set_view', { view: 'iso' });
  await settle();
  const plate = await idOf('Top Plate'), bracket = await idOf('Bracket');
  const frame = await page.evaluate(() => [...window.jdcad.vp.bodies.values()].filter((b) => b.kind === 'frame').map((b) => b.id));
  const hardware = await page.evaluate(() => [...window.jdcad.vp.bodies.values()].filter((b) => b.meta?.part).map((b) => b.id));
  check(frame.length === 4 && hardware.length === 16, `4 frame members, 16 hardware bodies (${frame.length}, ${hardware.length})`);
  const g0 = await ok('build_steps', {}, 'build_steps get (none yet)');
  check(g0 && g0.steps.length === 0 && /No build steps yet/.test(g0.note || '') && g0.panel === 'closed', `get with no steps: a note (${JSON.stringify(g0)})`);
  await fails('build_steps', { action: 'rename', step: 1, name: 'X' }, /no build steps yet/, 'rename with no steps');
  await fails('build_steps', { action: 'show', step: 1 }, /no build steps yet/, 'show with no steps');
  await fails('build_steps', { action: 'jump' }, /action: one of/, 'an unknown action');
  check(await page.evaluate(() => window.jdcad.automation.call('get_state').then((r) => r.result.build_steps)) === null, 'get_state: build_steps null');

  // ---------------------------------------------------------------- Make Steps: the exploded view first, one undo step
  const d0 = await undoDepth();
  await page.click('.tb-big[data-cmd="motion.build"]');
  await page.click('#build button:has-text("Make Steps")');
  await page.waitForTimeout(400);
  check(await undoDepth() === d0 + 1 && await lastUndo() === 'Make Build Steps', `one undo step "Make Build Steps" (${await lastUndo()})`);
  let st = await stored();
  check(JSON.stringify(st?.steps.map((s) => s.name)) === JSON.stringify(['Frame (4 × HSS2x2x1/4)', 'Top Plate', 'Bracket']), `steps: the frame that stays put, the plate, the bracket (${st?.steps.map((s) => s.name)})`);
  check(st?.steps[1].bodies.length === 17 && hardware.every((id) => st.steps[1].bodies.includes(id)), 'the bolts, washers and nuts go in with the plate they hold');
  check(await page.evaluate(() => Object.keys(window.jdcad.doc.data.explode?.offsets || {}).length) === 18, 'and the design got its exploded view in the same step');
  let rs = await rows();
  check(JSON.stringify(rs.map((r) => r.label)) === JSON.stringify(['Overview', '1. Frame (4 × HSS2x2x1/4)', '2. Top Plate', '3. Bracket']) && rs[0].on, `rows: Overview + 3 steps, Overview shown (${rs.map((r) => r.label)})`);
  check(JSON.stringify(rs.slice(1).map((r) => r.badge)) === JSON.stringify(['4', '17', '1']), 'each step counts its bodies');
  check(await where() === 'Overview · 3 steps', `player: ${await where()}`);
  check(await disabled('Overview: everything pulled apart') && await disabled('Back one step') && !(await disabled('Next step')) && !(await disabled('Last step')), 'at the overview: Overview and Back are off');
  check(await stepView() === null && (await off(plate))[2] > 5, 'overview: everything pulled apart, nothing orange');
  check(/Build Sheets…/.test(await panelText()) && /Build Web Page…/.test(await panelText()) && /Make Steps/.test(await panelText()), 'the buttons: Make Steps, Build Sheets…, Build Web Page…');
  await page.evaluate(() => window.jdcad.vp.fitAll());
  await page.mouse.move(700, 250);
  await page.waitForTimeout(300);
  await h.shot('flow17_overview');

  // ---------------------------------------------------------------- the player
  await ctrl('Next step').click();
  await flown();
  await counted();
  let s = await bState();
  check(s.k === 1 && await where() === 'Step 1 of 3' && (await rows())[1].on, 'Next: step 1');
  let sv = await stepView();
  check(sv && frame.every((id) => sv.tint.includes(id)) && sv.tint.length === 4, 'step 1: the frame is drawn orange');
  check(JSON.stringify((await shown()).sort()) === JSON.stringify([...frame].sort()), 'step 1: the later steps are not on yet');
  let pr = await partsRows();
  check(pr.length === 2 && pr.every((r) => r[1] === '2' && /HSS2[x×]2[x×]1\/4/.test(r[2])) && pr[0][0] === '1' && pr[1][0] === '2', `PARTS THIS STEP: items 1 and 2, 2 + 2 HSS (${JSON.stringify(pr)})`);
  check(/No note for this step\./.test(await panelText()) && await page.locator('#build button:has-text("Add Note…")').count() === 1, 'NOTE: none yet, Add Note…');
  // every frame of the fly is recorded: how far in the parts are, how high the plate is drawn
  await page.evaluate((id) => {
    const b = window.jdcad.build;
    window.__fly = [];
    b.__redraw = b.redraw;
    b.redraw = () => { b.__redraw(); window.__fly.push([b.u, window.jdcad.vp.bodyOffset(id)[2]]); };
  }, plate);
  await ctrl('Next step').click();
  await flown();
  const fly = await page.evaluate(() => { const b = window.jdcad.build; b.redraw = b.__redraw; delete b.__redraw; return window.__fly; });
  check(fly.length >= 2 && fly[0][0] === 0 && fly[0][1] > 5 && fly.at(-1)[0] === 1 && fly.at(-1)[1] === 0, `Next: the plate flies in from 5 3/4" up (${fly.length} frames: ${fly.map((f) => f[1].toFixed(2)).join(' ')})`);
  await counted();
  sv = await stepView();
  check((await off(plate))[2] === 0 && sv.tint.includes(plate) && hardware.every((id) => sv.tint.includes(id)) && !frame.some((id) => sv.tint.includes(id)), 'step 2: the plate and its bolts in place, orange; the frame done, not orange');
  check(!(await shown()).includes(bracket), 'step 2: the bracket not on yet');
  pr = await partsRows();
  check(pr.length === 4 && pr.some((r) => r[1] === '4' && /Hex Cap Screw/.test(r[2])) && pr.some((r) => r[1] === '8' && /Washer/.test(r[2])) && pr.some((r) => r[1] === '1' && r[2] === 'Top Plate'), `step 2 parts: 4 screws, 4 nuts, 8 washers, the plate (${pr.map((r) => r.join(' ')).join(' / ')})`);
  await page.mouse.move(700, 250);
  await page.waitForTimeout(200);
  await h.shot('flow17_step2');
  await ctrl('Back one step').click();
  s = await bState();
  check(s.k === 1 && !s.anim && s.u === 1, 'Back: step 1 at once (no fly)');
  await ctrl('Last step').click();
  s = await bState();
  check(s.k === 3 && !s.anim && await where() === 'Step 3 of 3' && await disabled('Next step') && await disabled('Last step'), 'Last: step 3 at once; Next and Last off');
  await ctrl('Overview: everything pulled apart').click();
  check((await bState()).k === 0 && await stepView() === null, 'Overview: back to everything pulled apart');
  await ctrl('Play the steps').click();
  await page.waitForFunction(() => window.jdcad.build.k >= 2, null, { timeout: 30000 }).catch(() => {});
  s = await bState();
  check(s.playing && s.k >= 2 && await ctrl('Pause').count() === 1, `Play: the steps come one after another (at ${s.k}), the button turns to Pause`);
  // pressed in the page while it still says Pause (software GL is slow: a play can reach the last step and stop first)
  const pressed = await page.evaluate(() => { const b = document.querySelector('#build .tl-ctrl[aria-label="Pause"]'); b?.click(); return !!b; });
  const sp = await bState();
  await flown();
  const kp = (await bState()).k;
  await page.waitForTimeout(2600);
  const sa = await bState();
  check(!sp.playing && !sa.playing && sa.k === kp, `${pressed ? 'Pause' : 'the last step'}: it stays at the step (${JSON.stringify({ afterClick: sp, after: sa, kp })})`);
  await page.click('#build .bs-list .tree-row:has-text("3. Bracket")');
  await flown();
  check((await bState()).k === 3, 'a click on a step shows it');

  // ---------------------------------------------------------------- rename, note
  let d = await undoDepth();
  await page.dblclick('#build .bs-list .tree-row:has-text("3. Bracket") .tn');
  await page.waitForTimeout(100);
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Side Bracket');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
  check((await names())[2] === 'Side Bracket' && await undoDepth() === d + 1 && await lastUndo() === 'Rename Step', 'double-click renames the step in place: one undo step');
  check((await rows())[3].label === '3. Side Bracket', 'the row shows the new name');
  await page.dblclick('#build .bs-list .tree-row:has-text("3. Side Bracket") .tn');
  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check((await rows())[3].label === '3. Side Bracket' && await undoDepth() === d + 1, 'Escape leaves the row as it was, numbered, no undo step');
  await rowMenu('3. Side Bracket', 'Rename');
  await page.waitForTimeout(100);
  check(await page.evaluate(() => document.querySelector('#build .tn.editing')?.textContent) === 'Side Bracket', 'Rename from the menu edits the bare name');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  check((await names())[2] === 'Side Bracket' && (await rows())[3].label === '3. Side Bracket' && await undoDepth() === d + 1, 'Enter with the name unchanged: nothing renamed, the row numbered again');
  await page.dblclick('#build .bs-list .tree-row:has-text("3. Side Bracket") .tn');
  await page.waitForTimeout(100);
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Bracket X');
  await page.dblclick('#build .tn.editing');
  await page.waitForTimeout(100);
  check(await page.evaluate(() => document.querySelector('#build .tn.editing')?.textContent) === 'Bracket X', 'a double-click inside the name being edited keeps what was typed');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check((await names())[2] === 'Side Bracket' && (await rows())[3].label === '3. Side Bracket', 'Escape: not renamed');
  await page.click('#build button:has-text("Add Note…")');
  await page.waitForSelector('.dw-note-text');
  check(await page.evaluate(() => document.querySelector('.modal .mh-title')?.textContent) === 'STEP NOTE — Side Bracket', 'the note window says which step');
  await page.fill('.dw-note-text', 'Weld the bracket flush\nwith the end of the frame');
  await page.click('.modal-foot .btn.primary');
  await page.waitForTimeout(300);
  check((await stored()).steps[2].note === 'Weld the bracket flush\nwith the end of the frame' && await lastUndo() === 'Step Note', 'OK keeps the note (one undo step)');
  check(/Weld the bracket flush\nwith the end of the frame/.test(await panelText()) && await page.locator('#build button:has-text("Edit Note…")').count() === 1, 'the panel shows it, Edit Note…');
  check(await page.evaluate(() => document.querySelector('#build .bs-list .tree-row.selected')?.title) === 'Weld the bracket flush\nwith the end of the frame', "the step's row shows the note as its tip");

  // ---------------------------------------------------------------- the step menu
  await rowMenu('Side Bracket', 'Move Up');
  check(JSON.stringify(await names()) === JSON.stringify(['Frame (4 × HSS2x2x1/4)', 'Side Bracket', 'Top Plate']) && (await bState()).k === 2 && await lastUndo() === 'Move Step Up', 'Move Up: the step shown moves with it');
  await page.click('#build .bs-list .tree-row:has-text("Frame")', { button: 'right' });
  check(await page.evaluate(() => { const its = [...document.querySelectorAll('.menu .menu-item')].filter((e) => /Move Up|Merge with Previous/.test(e.textContent)); return its.length === 2 && its.every((e) => e.getAttribute('aria-disabled') === 'true'); }), 'the first step: Move Up and Merge with Previous are off');
  await closeMenu();
  await rowMenu('Top Plate', 'Merge with Previous');
  st = await stored();
  check(st.steps.length === 2 && st.steps[1].name === 'Side Bracket' && st.steps[1].bodies.length === 18 && st.steps[1].note === 'Weld the bracket flush\nwith the end of the frame', 'Merge with Previous: the plate and its bolts join the bracket step, the note stays');
  await page.evaluate(() => window.jdcad.undo());
  await page.waitForTimeout(250);
  check((await stored()).steps.length === 3, 'undo: three steps again');
  await page.evaluate((id) => window.jdcad.setSelection([{ kind: 'body', bodyId: id }]), bracket);
  await rowMenu('Frame', 'Move Selected Here (1)');
  st = await stored();
  check(st.steps.length === 2 && st.steps[0].bodies.includes(bracket) && !st.steps.some((x) => x.name === 'Side Bracket'), 'Move Selected Here: the bracket goes in with the frame; its step, left empty, goes');
  await page.evaluate(() => window.jdcad.undo());
  await page.waitForTimeout(200);
  await page.evaluate(() => window.jdcad.setSelection([]));
  await rowMenu('Top Plate', 'Delete Step');
  st = await stored();
  check(st.steps.length === 2 && st.steps[1].bodies.includes(plate) && await lastUndo() === 'Delete Step', 'Delete Step: its bodies join the step before it');
  await page.evaluate(() => window.jdcad.undo());
  await page.waitForTimeout(250);
  check(JSON.stringify(await names()) === JSON.stringify(['Frame (4 × HSS2x2x1/4)', 'Side Bracket', 'Top Plate']), 'undo brings the step back');

  // ---------------------------------------------------------------- a body hidden in the browser leaves the steps
  await page.click('.tree-row:has(.tn:text-is("Bracket")) .vis');
  await page.waitForTimeout(300);
  check((await bState()).n === 2 && !(await rows()).some((r) => /Side Bracket/.test(r.label)), 'hiding the bracket takes its step out of the list');
  await page.click('.tree-row:has(.tn:text-is("Bracket")) .vis');
  await page.waitForTimeout(300);
  check((await bState()).n === 3, 'showing it puts the step back');

  // ---------------------------------------------------------------- a command, the exploded view's amount, the Sliders panel
  await page.click('.tb-big[data-cmd="motion.axis"]');
  await page.waitForSelector('.cmd-dialog');
  await page.waitForTimeout(200);
  check(/Finish or cancel the open command to play the steps\./.test(await panelText()) && await stepView() === null, 'a modeling command: the design put together, the panel says why');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  check(!(/Finish or cancel/.test(await panelText())) && (await rows()).length === 4, 'Cancel: the player again');
  const kSketch = (await bState()).k;
  await page.evaluate(() => { const a = window.jdcad; const f = a.doc.features.find((x) => x.type === 'sketch'); return a.editSketch(f.id); });
  await page.waitForTimeout(500);
  check(!(await panelOpen()) && await page.evaluate(() => getComputedStyle(document.getElementById('sketch-palette')).display !== 'none'), 'in a sketch the panel steps aside for the Sketch Palette (same place)');
  await page.evaluate(() => window.jdcad.exitSketchMode(true));
  await settle();
  await page.waitForTimeout(400);
  check(await panelOpen() && (await rows()).length === 4 && (await bState()).k === kSketch && kSketch > 0, `Finish Sketch: the panel is back, at the step it showed (${kSketch})`);
  await page.click('#build .fp-btn[title="Close"]');
  await page.click('.tb-big[data-cmd="motion.sliders"]');
  await page.waitForTimeout(200);
  await page.click('.tb-big[data-cmd="motion.build"]');
  await page.waitForTimeout(250);
  await counted();
  await page.waitForFunction(() => document.getElementById('sliders').classList.contains('collapsed'), null, { timeout: 5000 }).catch(() => {});
  const fold = await page.evaluate(() => { const a = document.getElementById('build').getBoundingClientRect(), b = document.getElementById('sliders').getBoundingClientRect(); return { folded: document.getElementById('sliders').classList.contains('collapsed'), build: [Math.round(a.top), Math.round(a.bottom)], sliders: [Math.round(b.top), Math.round(b.bottom)], k: window.jdcad.build.k }; });
  check(fold.folded, `Build Steps opens over the Sliders panel: the Sliders panel folds up (${JSON.stringify(fold)})`);
  const overlap = await page.evaluate(() => { const a = document.getElementById('build').getBoundingClientRect(), b = document.getElementById('sliders').getBoundingClientRect(); return { hit: !(a.bottom <= b.top || b.bottom <= a.top || a.right <= b.left || b.right <= a.left), a: [a.top, a.bottom], b: [b.top, b.bottom] }; });
  check(!overlap.hit, `and the two do not overlap (${JSON.stringify(overlap)})`);
  await ok('explode', { action: 'amount', amount: 50 });
  await page.waitForTimeout(250);
  check(!(await panelOpen()) && !(await bState()).active && !(await page.evaluate(() => document.getElementById('sliders').classList.contains('collapsed'))), 'moving the exploded view amount ends the steps: the panel closes, the Sliders panel opens out');
  await ok('explode', { action: 'amount', amount: 100 });
  await page.click('#sliders .fp-btn[title="Close"]');

  // ---------------------------------------------------------------- the build sheets
  await page.click('.tb-big[data-cmd="motion.build"]');
  await page.click('#build .bs-list .tree-row:has-text("2. Side Bracket")');
  await flown();
  await page.evaluate(STUB);
  const before = await page.evaluate(() => { const vp = window.jdcad.vp; return { t: vp.nav.target.toArray(), dist: vp.nav.dist, w: vp.width, h: vp.height, k: window.jdcad.build.k, sv: vp.stepView && [...vp.stepView.tint] }; });
  await page.click('#build button:has-text("Build Sheets…")');
  await page.waitForFunction(() => window.__pdf, null, { timeout: 180000 }).catch(() => {});
  const job = await page.evaluate(() => window.__pdf && { html: window.__pdf.html, pages: window.__pdf.pages, name: window.__pdf.defaultName, size: window.__pdf.pageSize, css: window.__pdf.preferCSSPageSize, landscape: window.__pdf.landscape });
  check(job && job.pages === 5 && job.size.width === 431800 && job.size.height === 279400 && job.css && job.landscape, `build sheets: 17 x 11, 5 pages (cover, bill of materials, 3 steps) (${job?.pages})`);
  check(job?.name === 'Machine Stand build instructions.pdf', `file name (${job?.name})`);
  const imgs = (job?.html.match(/<img src="data:image\/png;base64,[A-Za-z0-9+/=]+"/g) || []).map((x) => x.length);
  check(imgs.length === 4 && imgs.every((n) => n > 20000), `4 pictures: the cover + one per step (${imgs.map((n) => Math.round(n / 1024))} KB)`);
  check(/<h1>STEP 2 OF 3<\/h1><div>Side Bracket<\/div>/.test(job?.html) && /Weld the bracket flush\nwith the end of the frame/.test(job?.html), 'step 2 page: its name and note');
  check(/<h1>BILL OF MATERIALS<\/h1>/.test(job?.html) && /3 steps · 22 pieces/.test(job?.html), 'the bill of materials page; 22 pieces');
  check(/PDF saved: C:\/Users\/me\/Desktop\/Machine Stand build instructions\.pdf/.test(await lastToast()), `toast: ${await lastToast()}`);
  const after = await page.evaluate(() => { const vp = window.jdcad.vp; return { t: vp.nav.target.toArray(), dist: vp.nav.dist, w: vp.width, h: vp.height, k: window.jdcad.build.k, sv: vp.stepView && [...vp.stepView.tint] }; });
  check(JSON.stringify(after) === JSON.stringify(before), 'the screen is left as it was: camera, size, the step shown');
  fs.writeFileSync('scratch/shots/flow17_sheets.html', job?.html || '');

  // ---------------------------------------------------------------- the web page
  await page.click('#build button:has-text("Build Web Page…")');
  await page.waitForFunction(() => window.__file, null, { timeout: 60000 }).catch(() => {});
  const file = await page.evaluate(() => window.__file && { data: window.__file.data, name: window.__file.defaultName, ext: window.__file.filters?.[0]?.extensions });
  check(file && file.name === 'Machine Stand build instructions.html' && file.ext?.[0] === 'html', `web page file (${file?.name})`);
  check(file && file.data.length > 100000 && file.data.length < 3000000, `one file with the model in it (${Math.round((file?.data.length || 0) / 1024)} KB)`);
  check(/Web page saved: /.test(await lastToast()), 'toast: Web page saved');
  const pagePath = path.resolve('scratch/shots/flow17_page.html');
  fs.writeFileSync(pagePath, file?.data || '');
  const ctxPC = await h.browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
  const web = await ctxPC.newPage();
  const webLogs = [];
  web.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') webLogs.push(m.text()); });
  web.on('pageerror', (e) => webLogs.push(e.message));
  web.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) webLogs.push(`went online: ${r.url()}`); });
  await web.goto(`file://${pagePath}`);
  await web.waitForTimeout(1500);
  const wtext = async () => web.evaluate(() => ({ where: document.getElementById('where').textContent, name: document.getElementById('sname').textContent, head: document.getElementById('partsHead').textContent, parts: document.querySelectorAll('#parts tr:not(.grp)').length, note: document.getElementById('noteSec').hidden ? null : document.getElementById('note').textContent, rows: [...document.querySelectorAll('#list .row')].map((r) => r.querySelector('.rn').textContent), on: [...document.querySelectorAll('#list .row')].findIndex((r) => r.classList.contains('on')) }));
  let w = await wtext();
  check(w.where === 'Overview · 3 steps' && w.name === 'Machine Stand' && w.head === 'ALL PARTS' && w.parts === 7, `page opens at the overview with all the parts (${JSON.stringify(w)})`);
  check(JSON.stringify(w.rows) === JSON.stringify(['Overview', '1. Frame (4 × HSS2x2x1/4)', '2. Side Bracket', '3. Top Plate']) && w.on === 0, 'the step list');
  check(await web.evaluate(() => document.getElementById('first').disabled && document.getElementById('back').disabled && !document.getElementById('next').disabled), 'Overview and Back off at the overview');
  let px = await pixels(web, '#gl');
  check(px.colours > 40 && px.orange === 0, `the model is drawn, pulled apart, nothing orange (${px.colours} colours)`);
  await web.screenshot({ path: 'scratch/shots/flow17_web_overview.png' });
  await web.click('#next');
  await web.waitForTimeout(1500);
  w = await wtext();
  px = await pixels(web, '#gl');
  check(w.where === 'Step 1 of 3' && w.head === 'PARTS THIS STEP' && w.parts === 2 && w.on === 1, `Next: step 1 (${w.where})`);
  check(px.orange > 2000, `step 1: the frame drawn orange (${px.orange} px)`);
  await web.click('#next');
  await web.waitForTimeout(1500);
  w = await wtext();
  check(w.where === 'Step 2 of 3' && w.note === 'Weld the bracket flush\nwith the end of the frame', 'step 2: its note');
  await web.screenshot({ path: 'scratch/shots/flow17_web_step2.png' });
  await web.click('#back');
  await web.waitForTimeout(300);
  check((await wtext()).where === 'Step 1 of 3', 'Back');
  await web.keyboard.press('End');
  await web.waitForTimeout(300);
  check((await wtext()).where === 'Step 3 of 3' && await web.evaluate(() => document.getElementById('next').disabled), 'End: the last step, Next off');
  await web.keyboard.press('Home');
  await web.waitForTimeout(300);
  check((await wtext()).where === 'Overview · 3 steps', 'Home: the overview');
  await web.keyboard.press('ArrowRight');
  await web.waitForTimeout(1300);
  check((await wtext()).where === 'Step 1 of 3', 'Arrow right: next step');
  await web.click('#list .row:nth-child(4)');
  await web.waitForTimeout(1300);
  check((await wtext()).where === 'Step 3 of 3', 'a click on a step in the list');
  await web.click('#play');
  await web.waitForTimeout(400);
  check(await web.evaluate(() => document.getElementById('play').classList.contains('on') && document.getElementById('where').textContent === 'Step 1 of 3'), 'Play at the last step starts again from the first');
  await web.click('#play');
  check(await web.evaluate(() => !document.getElementById('play').classList.contains('on')), 'Pause');
  const pa = await pixels(web, '#gl');
  const box = await web.locator('#gl').boundingBox();
  await web.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await web.mouse.down();
  await web.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 30, { steps: 6 });
  await web.mouse.up();
  await web.waitForTimeout(400);
  const pb = await pixels(web, '#gl');
  check(pb.hash !== pa.hash && await web.evaluate(() => document.getElementById('vhint').classList.contains('gone')), 'a drag turns the model (and the hint goes)');
  await web.mouse.wheel(0, -400);
  await web.waitForTimeout(400);
  const pc = await pixels(web, '#gl');
  check(pc.hash !== pb.hash, 'the wheel zooms');
  await web.click('#fit');
  await web.waitForTimeout(400);
  check((await pixels(web, '#gl')).hash !== pc.hash, 'Fit frames it again');
  check(webLogs.length === 0, `no errors, nothing fetched (${webLogs.join(' | ')})`);
  const data = await web.evaluate(() => ({ bodies: window.JDCAD_BUILD.bodies.length, steps: window.JDCAD_BUILD.steps.map((x) => x.bodies.length), trails: window.JDCAD_BUILD.trails }));
  check(data.bodies === 22 && JSON.stringify(data.steps) === JSON.stringify([4, 1, 17]) && data.trails === true, `the model: 22 bodies in 4 + 1 + 17 (${JSON.stringify(data)})`);
  await ctxPC.close();
  // a phone
  const ctxPhone = await h.browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'light' });
  const phone = await ctxPhone.newPage();
  await phone.goto(`file://${pagePath}`);
  await phone.waitForTimeout(1500);
  const lay = await phone.evaluate(() => {
    const v = document.getElementById('view').getBoundingClientRect(), a = document.getElementById('side').getBoundingClientRect();
    const btn = document.getElementById('next').getBoundingClientRect();
    return { below: a.top >= v.bottom - 1, wide: document.scrollingElement.scrollWidth, hint: document.getElementById('vhint').textContent, btnH: btn.height };
  });
  check(lay.below && lay.wide <= 390 && lay.btnH >= 40, `phone: the steps under the model, no sideways scroll, big buttons (${JSON.stringify(lay)})`);
  check(/pinch to zoom · two fingers to move · double-tap to fit/.test(lay.hint), 'phone: the hint is for fingers');
  await phone.tap('#next');
  await phone.waitForTimeout(1300);
  check(await phone.evaluate(() => document.getElementById('where').textContent) === 'Step 1 of 3', 'phone: tap Next');
  await phone.screenshot({ path: 'scratch/shots/flow17_web_phone.png', fullPage: true });
  await ctxPhone.close();
  // a browser with no WebGL
  const noGL = await chromium.launch({ args: ['--disable-webgl', '--disable-3d-apis'] });
  const ng = await noGL.newPage();
  const ngErr = [];
  ng.on('pageerror', (e) => ngErr.push(e.message));
  await ng.goto(`file://${pagePath}`);
  await ng.waitForTimeout(800);
  const ngs = await ng.evaluate(() => ({ nogl: !document.getElementById('nogl').hidden, where: document.getElementById('where').textContent }));
  await ng.click('#next');
  await ng.waitForTimeout(200);
  check(ngs.nogl && ngs.where === 'Overview · 3 steps' && await ng.evaluate(() => document.getElementById('where').textContent) === 'Step 1 of 3' && !ngErr.length, `no WebGL: it says so, the steps still work (${JSON.stringify(ngs)} ${ngErr.join(' | ')})`);
  await noGL.close();

  // ---------------------------------------------------------------- the automation tool
  let g = await ok('build_steps', {}, 'build_steps get');
  check(g && g.steps.length === 3 && g.steps[1].name === 'Side Bracket' && g.steps[1].note === 'Weld the bracket flush\nwith the end of the frame' && /open at step 2 of 3/.test(g.panel), `get: the steps, notes, the panel (${g?.panel})`);
  check(g && g.steps[2].parts.length === 4 && g.steps[2].parts.some((p) => p.qty === 8 && /Washer/.test(p.description)) && g.steps[2].bodies.includes('Top Plate'), 'get: the bodies and the parts each step puts on');
  await ok('build_steps', { action: 'rename', step: 'top plate', name: 'Top Plate + Bolts' }, 'rename by name');
  check((await names())[2] === 'Top Plate + Bolts', 'renamed');
  await ok('build_steps', { action: 'note', step: 3, note: 'Torque to 75 ft-lb' }, 'note');
  await ok('build_steps', { action: 'note', step: 2, note: '' }, 'note "" takes it off');
  st = await stored();
  check(st.steps[2].note === 'Torque to 75 ft-lb' && st.steps[1].note === '', 'the notes');
  await fails('build_steps', { action: 'move', step: 1, direction: 'up' }, /is the first step already/, 'move the first step up');
  await fails('build_steps', { action: 'move', step: 3, direction: 'down' }, /is the last step already/, 'move the last step down');
  await fails('build_steps', { action: 'merge', step: 1 }, /no step before it/, 'merge the first step');
  await fails('build_steps', { action: 'rename', step: 9, name: 'X' }, /step: 1 to 3/, 'a step that is not there');
  await fails('build_steps', { action: 'rename', step: 'Nope', name: 'X' }, /No step named "Nope"/, 'a step name that is not there');
  await ok('build_steps', { action: 'move', step: 3, direction: 'up' }, 'move up');
  check(JSON.stringify(await names()) === JSON.stringify(['Frame (4 × HSS2x2x1/4)', 'Top Plate + Bolts', 'Side Bracket']), 'moved up');
  await ok('build_steps', { action: 'move_bodies', step: 1, bodies: ['Bracket'] }, 'move_bodies');
  check((await stored()).steps.length === 2, 'the bracket went in with the frame, its step went');
  await ok('build_steps', { action: 'merge', step: 2 }, 'merge');
  check((await stored()).steps.length === 1, 'merged into one step');
  g = await ok('build_steps', { action: 'delete', step: 1 }, 'delete the only step');
  check((await stored()) === null && g?.steps.length === 0, 'deleting the only step takes the build steps out');
  await ok('build_steps', { action: 'make' }, 'make again');
  check((await stored()).steps.length === 3 && (await names())[2] === 'Bracket', 'make: the steps from the exploded view again');
  g = await ok('build_steps', { action: 'show', step: 2 }, 'show step 2');
  check(/open at step 2 of 3/.test(g?.panel || '') && (await bState()).k === 2 && await panelOpen(), 'show: the panel at step 2');
  await ok('build_steps', { action: 'show' }, 'show (the overview)');
  check((await bState()).k === 0, 'show with no step: the overview');
  const gs = await page.evaluate(() => window.jdcad.automation.call('get_state').then((r) => r.result.build_steps));
  check(gs && gs.steps === 3 && gs.panel === 'open at the overview', `get_state: build_steps (${JSON.stringify(gs)})`);
  await ok('build_steps', { action: 'close' }, 'close');
  check(!(await panelOpen()), 'close: the panel goes');
  await page.evaluate(() => { window.__pdfTo = null; window.__written = null; });
  const e1 = await ok('export', { format: 'build_pdf', path: 'C:\\Users\\me\\Desktop\\stand steps', view: 'iso' }, 'export build_pdf');
  check(e1 && /stand steps\.pdf$/.test(e1.written) && e1.pages === 5 && e1.steps === 3 && e1.view === 'iso' && !e1.steps_made, `build_pdf (${JSON.stringify(e1)})`);
  check(await page.evaluate(() => window.__pdfTo?.preferCSSPageSize === true && window.__pdfTo?.overwrite === false), 'written with the 17 x 11 page boxes');
  const e2 = await ok('export', { format: 'build_html', path: 'C:\\Users\\me\\Desktop\\stand steps.html' }, 'export build_html');
  check(e2 && e2.bytes > 100000 && await page.evaluate(() => /window\.JDCAD_BUILD=/.test(window.__written?.data || '')), `build_html (${e2?.bytes} bytes)`);
  await fails('export', { format: 'build_pdf', path: 'stand.pdf' }, /not absolute/, 'build_pdf to a relative path');
  await fails('export', { format: 'build_html', path: 'C:\\x.html', view: 'sideways' }, /view: current or one of/, 'build_html with an unknown view');

  // ---------------------------------------------------------------- save + reopen
  await ok('build_steps', { action: 'note', step: 2, note: 'Bolts snug, then torque' });
  const text = await page.evaluate(() => window.jdcad.doc.serialize());
  check(JSON.parse(text).build?.steps?.length === 3, 'the file holds the build steps');
  await page.evaluate(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, text);
  await settle();
  await page.waitForTimeout(300);
  check((await stored()).steps[1].note === 'Bolts snug, then torque' && (await bState()).k === 0, 'reopened: the steps and notes, at the overview');
  // a design with no steps: the export makes them
  await page.evaluate(() => { window.jdcad.doc.data.build = undefined; delete window.jdcad.doc.data.build; });
  const e3 = await ok('export', { format: 'build_html', path: 'C:\\Users\\me\\Desktop\\made.html', overwrite: true }, 'export with no steps');
  check(e3 && /made from the exploded view/.test(e3.steps_made || '') && (await stored())?.steps.length === 3, 'export with no steps: they are made first, and it says so');

  // ---------------------------------------------------------------- light theme + a small window
  await page.evaluate(() => { window.jdcad.prefs.theme = 'light'; window.jdcad.applyPrefs(); });
  await page.click('.tb-big[data-cmd="motion.build"]');
  await page.click('#build .bs-list .tree-row:has-text("2.")');
  await flown();
  await counted();
  await page.mouse.move(700, 250);
  await page.waitForTimeout(300);
  await h.shot('flow17_light');
  await page.setViewportSize({ width: 1050, height: 530 });
  await page.waitForTimeout(400);
  const fit = await page.evaluate(() => {
    const p = document.getElementById('build').getBoundingClientRect();
    const cv = window.jdcad.vp.dom.getBoundingClientRect();
    const body = document.querySelector('#build .fpanel-body');
    return { inside: p.top >= cv.top - 1 && p.bottom <= cv.bottom + 1 && p.left >= cv.left - 1 && p.right <= cv.right + 1, scrolls: body.scrollHeight > body.clientHeight + 1 };
  });
  check(fit.inside, `the panel stays inside the canvas at 1050 x 530 (${JSON.stringify(fit)})`);
  await h.shot('flow17_small');
} catch (err) {
  console.log('FAIL exception', err);
  process.exitCode = 1;
} finally {
  console.log(h.logs.join('\n'));
  await h.close();
}
