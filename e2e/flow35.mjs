// 0.19.0 the RENDER workspace, asserted in the real app with the pointer and keys as a person uses them:
//  1 the workspace menu puts RENDER after DESIGN; RENDER's ribbon (SETUP, IN-CANVAS RENDER, SELECT); the design drawn as
//    the scene sets it up: no timeline, no grid, no edge lines, sketches and construction put aside (not pickable), the
//    browser without them; DESIGN's look, camera, grid and edges come back exactly on leaving
//  2 SCENE SETTINGS (Close only): Environment, a dragged Brightness slider (shown while dragged, one step on release),
//    Rotation typed, Background Environment / Solid Color with its colour, Ground Plane and Offset, Snap to Face,
//    Perspective / Orthographic (Focal Length greyed), Focal Length keeps the view's size, Exposure, Aspect Ratio and its
//    frame (Custom W:H); every change one undo step named for it; Ctrl+Z with the dialog open; Escape closes it
//  3 the Environment Library: folders, double-click, Enter, a tile dragged onto the canvas (Escape lets go), Attach Custom
//    Environment… (a .hdr kept in My Environments, made current; a broken one refused in words), Delete from My
//    Environments; Defaults: Save As Defaults (a new design shows them), Restore Defaults, Restore Saved Defaults
//  4 CAPTURE IMAGE: sizes, Custom width keeps the frame's proportions, PNG with a transparent background, JPG; the file
//    saved is the frame at the size asked
//  5 the scene_settings and capture_image tools (beside the open dialog, refusals in words), snapshot and display_settings
//    in RENDER, the ViewCube's camera menu, keys (A works, E does not), save and open again, no console errors
//  and what the 0.19 checks found: DESIGN's tags stay off the picture, Space / Enter / Delete do not reach DESIGN from
//  RENDER, Ctrl+Z from a slider, Snap to Face ends with its tab, a tile let go over the ViewCube, the current My
//  Environment deleted, boxes that refuse out of range (an angle wraps), Capture Image's pixel boxes, focused rows follow a
//  tool, Perspective with Ortho Faces back exactly
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';
import { writeHdr } from '../src/render/envfile.js';
import { generateNormalized, RECIPES } from '../src/render/envgen.js';
import * as S from '../src/render/sceneSettings.js';

const h = await launch({ width: 1400, height: 900, theme: 'dark' });
const { page, check, near } = h;
const watchdog = setTimeout(() => { console.log('FAIL flow35 watchdog'); process.exit(1); }, 1200000);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-flow35-'));
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const refused = async (m, p, re, label) => { const r = await call(m, p); check(!r.ok && re.test(r.error), `${label} (${r.ok ? 'not refused' : r.error})`); return r; };
const ws = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const scene = () => ws(() => window.jdcad.renderWs.scene());
const undoLabels = () => ws(() => window.jdcad.doc.history.undoStack.map((s) => s.label));
const lastUndo = async () => (await undoLabels()).pop();
const texts = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].map((e) => e.textContent.trim()), sel);
const toasts = () => ws(() => window.__toasts.slice());
const center = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
const clickSel = async (sel) => { const p = await center(sel); if (!p) throw new Error(`nothing at ${sel}`); await page.mouse.click(p.x, p.y); await wait(250); };
/** A dialog row's control by its label (SCENE SETTINGS / CAPTURE IMAGE). */
const rowSel = (label, inner) => `.cmd-dialog .drow:has(> label[title="${label}"]) ${inner}`;
const rowShown = (label) => page.evaluate((label) => { const r = [...document.querySelectorAll('.cmd-dialog .drow')].find((x) => x.querySelector(':scope > label')?.textContent === label); return !!r && r.offsetParent !== null; }, label);
/** Type into a box and keep it (Enter). */
/** The dialog's rows drawn again after a change (they follow on the next frame; SwiftShader can make it late). */
const synced = () => page.waitForFunction(() => { const c = window.jdcad.command; return !c?.frame; }, null, { timeout: 30000 });
const typeBox = async (sel, text) => { await page.fill(sel, text); await page.press(sel, 'Enter'); await wait(200); await synced(); };
const shown = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return !!e && e.offsetParent !== null && getComputedStyle(e).display !== 'none'; }, sel);
/** A model point on screen (the canvas under it). */
const screenOf = async (p) => page.evaluate((p) => { const vp = window.jdcad.vp, s = vp.toScreen(p), r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y, bare: document.elementFromPoint(r.left + s.x, r.top + s.y) === vp.dom }; }, p);
/** The DESIGN set-up RENDER must put back. */
const designState = () => ws(() => {
  const a = window.jdcad, vp = a.vp, nav = vp.nav;
  return {
    camera: nav.prefs.camera, fov: nav.prefs.fov, ortho: nav.orthoNow, dist: nav.dist, target: nav.target.toArray(), grid: vp.showGrid, style: vp.visualStyle,
    edges: [...vp.bodies.values()].every((b) => b.edges.visible), sketch: vp.groups.sketch.visible, construct: vp.groups.construct.visible,
    preset: vp.look?.preset ?? 'performance', timeline: getComputedStyle(document.getElementById('timeline')).display !== 'none',
    rows: [...document.querySelectorAll('#browser .tree-row .tn')].map((t) => t.textContent),
  };
});

try {
  const noteToasts = () => {
    window.__toasts = [];
    const seen = (el) => window.__toasts.push(el.textContent.replace(/\s+/g, ' ').trim());
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType !== 1) continue; if (n.matches('.toast')) seen(n); n.querySelectorAll?.('.toast').forEach(seen); } }).observe(document, { childList: true, subtree: true });
  };
  await page.addInitScript(noteToasts);
  await page.evaluate(noteToasts);

  // ---------------------------------------------------------------- a small design: a plate, a block, a post; a sketch shown, a plane
  const parts = [[{ type: 'rectangle', id: 'p', corner: 'origin', size: [14, 9] }, 0.5, 'st_galv', 'Plate'], [{ type: 'rectangle', id: 'b', corner: [1.5, 3.5], size: [3, 3] }, 3.5, 'ss304', 'Block'],
    [{ type: 'circle', id: 'c', center: [8, 6], diameter: 2 }, 5, 'al6061', 'Post']];
  let n = 0;
  for (const [g, d, m, name] of parts) {
    n++;
    await ok('create_sketch', { plane: 'XY', geometry: [g] }, `sketch ${n}`);
    await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: `Sketch${n}` }, d1: d, ...(n > 1 ? { op: 'new' } : {}) } }, `extrude ${name}`);
    await ok('rename', { body: `Body${n}`, name }, `name ${name}`);
    await ok('physical_material', { bodies: [name], material: m }, `${name} is ${m}`);
  }
  // a sketch left showing beside the plate (its profile is where nothing else is) and a construction plane
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'q', corner: [18, 0], size: [4, 4] }] }, 'a loose sketch');
  await ok('set_visibility', { sketches: ['Sketch4'], visible: true }, 'it shows');
  await ok('add_feature', { command: 'plane.offset', inputs: { base: 'XZ', d: '20 in' } }, 'an offset plane');
  await ok('set_view', { view: 'iso' });
  await page.evaluate(() => window.jdcad.automation.settle());
  const design0 = await designState();
  check(design0.sketch && design0.construct && design0.grid && design0.edges && design0.timeline, 'DESIGN: sketches, construction, the grid, edges and the timeline show');
  check(['Origin', 'Construction', 'Sketches', 'Bodies'].every((r) => design0.rows.includes(r)), `DESIGN's browser (${design0.rows.join(', ')})`);

  // DESIGN's last command (Measure, cancelled): Space would repeat it here, never in RENDER
  await ws(() => window.jdcad.runCommand('measure'));
  await page.waitForFunction(() => window.jdcad.command?.id === 'measure', null, { timeout: 10000 });
  await ws(() => window.jdcad.cancelCommand());
  const tags0 = await ws(() => [...document.querySelectorAll('#overlay > *')].filter((e) => getComputedStyle(e).display !== 'none').length);
  check(tags0 > 0, `DESIGN shows tags on the canvas (the plane's: ${tags0})`);

  // ---------------------------------------------------------------- 1 the workspace
  await page.click('.ws-switch');
  await wait(250);
  const wsItems = await texts('.menu .menu-item .mi-label');
  check(wsItems[0] === 'DESIGN' && wsItems[1] === 'RENDER', `RENDER comes right after DESIGN (${wsItems.join(', ')})`);
  await page.locator('.menu .menu-item', { hasText: 'RENDER' }).click();
  await page.waitForFunction(() => window.jdcad.workspace === 'render' && window.jdcad.renderWs.active, null, { timeout: 30000 });
  await wait(600);
  check(await ws(() => document.getElementById('app').classList.contains('render-mode')), 'render-mode on');
  check((await texts('.tb-tab')).join(',') === 'RENDER', `one tab RENDER (${(await texts('.tb-tab')).join(',')})`);
  const groups = await texts('.tb-group-label, .tb-panel .tb-label');
  check(/SETUP/.test(groups.join(' ')) && /IN-CANVAS RENDER/.test(groups.join(' ')) && /SELECT/.test(groups.join(' ')), `groups SETUP, IN-CANVAS RENDER, SELECT (${groups.join(' | ')})`);
  const bigs = await ws(() => [...document.querySelectorAll('.tb-big')].map((b) => b.dataset.cmd));
  // (0.113.0 c115r) SETUP took Scene Light and Decal after Scene Settings, and a RENDER group Render and Render Gallery
  check(bigs.slice(0, 10).join(',') === 'appearance,render.sceneSettings,render.light,decal,material,move,render.inCanvas,render.capture,render.final,render.gallery', `the buttons in order (${bigs.join(',')})`);
  const r0 = await designState();
  check(!r0.grid && !r0.sketch && !r0.construct && !r0.timeline && r0.preset === 'render', `no grid, sketches, construction or timeline; the scene's look (${JSON.stringify({ grid: r0.grid, sketch: r0.sketch, construct: r0.construct, timeline: r0.timeline, preset: r0.preset })})`);
  check(await ws(() => [...window.jdcad.vp.bodies.values()].every((b) => !b.edges.visible && b.mesh.visible)), 'shaded, no edge lines');
  check(!['Origin', 'Construction', 'Sketches'].some((r) => r0.rows.includes(r)) && ['Plate', 'Block', 'Post'].every((r) => r0.rows.includes(r)), `RENDER's browser: the bodies, no origin, construction or sketches (${r0.rows.join(', ')})`);
  check(!(await shown('#navbar .nb-grid')), 'the nav bar has no grid button');
  check(await ws(() => getComputedStyle(document.getElementById('app')).gridTemplateRows.trim().split(/\s+/).pop() === '0px'), 'no empty strip under the canvas: the timeline\'s row goes to it');
  const tagsR = await ws(() => [...document.querySelectorAll('#overlay > *')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.className));
  check(tagsR.length === 0, `no DESIGN tags on the picture (${tagsR.join(', ')})`);
  check(await ws(() => !window.jdcad.runsHere(window.jdcad.cmds.get('measure')) && !window.jdcad.runsHere(window.jdcad.cmds.get('delete')) && window.jdcad.runsHere(window.jdcad.cmds.get('appearance'))), 'RENDER runs its own commands and Appearance, not Measure or Delete');
  check(r0.camera === 'perspective' && near(r0.fov, S.cameraFov(S.SCENE_DEFAULTS, ...(await ws(() => [window.jdcad.vp.width, window.jdcad.vp.height]))), 1e-6, 'the 90 mm lens'), 'the scene\'s camera');
  check(near(r0.dist * Math.tan(r0.fov * Math.PI / 360), design0.dist * Math.tan(design0.fov * Math.PI / 360), 1e-6 * design0.dist, 'what showed stays the same size'), 'the camera moved back for the longer lens');
  // the Display Settings menu in RENDER
  const dispAt = await ws(() => { const r = window.jdcad.navbar.dispBtn.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(dispAt.x, dispAt.y);
  await wait(250);
  const disp = await texts('.menu .menu-item .mi-label');
  check(disp.join('|') === 'Scene Settings…|Save Named View', `Display Settings in RENDER (${disp.join('|')})`);
  await page.keyboard.press('Escape');
  await wait(200);
  // a click on a body picks it; a click on the loose sketch's profile picks nothing (put aside)
  await page.evaluate(() => window.jdcad.setSelection([]));
  const blockTop = await screenOf([3, 5, 3.5]);
  await page.mouse.click(blockTop.x, blockTop.y);
  await wait(300);
  check(await ws(() => window.jdcad.selection.some((s) => s.kind === 'body' && window.jdcad.doc.bodyState(s.bodyId).name === 'Block')), 'a click picks the block');
  // nothing is deleted in RENDER, and Space / Enter do not start DESIGN's last command
  const kept0 = await ws(() => ({ bodies: window.jdcad.bodyList.length, steps: window.jdcad.doc.history.undoStack.length }));
  await page.keyboard.press('Delete');
  await page.keyboard.press(' ');
  await page.keyboard.press('Enter');
  await wait(500);
  const kept1 = await ws(() => ({ bodies: window.jdcad.bodyList.length, steps: window.jdcad.doc.history.undoStack.length, cmd: window.jdcad.command?.id ?? null }));
  check(kept1.bodies === kept0.bodies && kept1.steps === kept0.steps && !kept1.cmd, `Delete, Space and Enter do nothing to the design in RENDER (${JSON.stringify(kept1)})`);
  await page.keyboard.press('Escape');
  const loose = await screenOf([20, 2, 0]);
  if (loose.bare) {
    await page.mouse.click(loose.x, loose.y);
    await wait(300);
    check(await ws(() => !window.jdcad.selection.some((s) => s.kind === 'profile')), 'the loose sketch\'s profile is not picked in RENDER');
  } else check(true, 'the loose sketch is under a window (not clicked)');

  // ---------------------------------------------------------------- 2 SCENE SETTINGS
  await clickSel('.tb-big[data-cmd="render.sceneSettings"]');
  await page.waitForFunction(() => window.jdcad.command?.id === 'render.sceneSettings', null, { timeout: 10000 });
  await wait(300);
  check((await texts('.cmd-dialog .fpanel-head'))[0]?.includes('SCENE SETTINGS'), 'SCENE SETTINGS opens');
  check((await texts('.cmd-dialog .ss-tabs button')).join('|') === 'Settings|Environment Library', 'its two tabs');
  check((await texts('.cmd-dialog .dgroup-head')).filter(Boolean).slice(0, 3).join('|') === 'ENVIRONMENT|GROUND|CAMERA', 'ENVIRONMENT, GROUND, CAMERA');
  const labels = await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow > label[title]')].filter((l) => l.offsetParent).map((l) => l.textContent));
  // (0.113.0 c115r) CAMERA ends with Depth of Field, Focus Distance and Aperture
  check(labels.join('|') === 'Environment|Brightness|Rotation|Background|Color|Ground Plane|Offset|Camera|Focal Length|Exposure|Aspect Ratio|Depth of Field|Focus Distance|Aperture', `the rows in order (${labels.join('|')})`);
  check(await ws(() => { const d = document.querySelector('.cmd-dialog'); return d.querySelector('.fpanel-foot .btn.primary').textContent === 'Close' && getComputedStyle([...d.querySelectorAll('.fpanel-foot .btn')].find((b) => b.textContent === 'Cancel')).display === 'none'; }), 'Close only');
  check((await texts('.cmd-dialog .ss-defaults'))[0] === 'Defaults', 'Defaults at the foot');
  check(await page.inputValue(rowSel('Brightness', '.ss-slider .inp')) === '1000 lx' && await page.inputValue(rowSel('Exposure', '.ss-slider .inp')) === '8.6 EV', 'the defaults: 1000 lx, 8.6 EV');
  const steps0 = (await undoLabels()).length;

  // Environment
  await page.selectOption(rowSel('Environment', 'select'), 'softLight');
  await wait(300);
  await synced();
  check((await scene()).environment === 'softLight' && await lastUndo() === 'Change environment', 'Environment: Soft Light, one step "Change environment"');
  check(await ws(() => window.jdcad.vp.realistic?.state?.environment === 'softLight'), 'the look lights the design with it');
  // Brightness: dragged — shown while dragged, kept (one step) when let go
  const range = await page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x0: r.left + 8, x1: r.right - 8, y: r.top + r.height / 2 }; }, rowSel('Brightness', '.drange'));
  const mid = await page.evaluate((sel) => Number(document.querySelector(sel).value) / 1000, rowSel('Brightness', '.drange'));
  const thumbX = range.x0 + (range.x1 - range.x0) * mid;
  await page.mouse.move(thumbX, range.y);
  await page.mouse.down();
  await page.mouse.move(thumbX + 8, range.y, { steps: 4 });
  await wait(200);
  const during = await ws(() => ({ light: window.jdcad.vp.realistic?.state?.scene?.light, kept: window.jdcad.renderWs.savedScene().brightness, steps: window.jdcad.doc.history.undoStack.length }));
  check(during.light > 1.05 && during.kept === 1000 && during.steps === steps0 + 1, `brighter while dragged, nothing kept yet (${JSON.stringify(during)})`);
  await page.mouse.move(thumbX + 14, range.y, { steps: 4 });
  await page.mouse.up();
  await wait(400);
  const lux = (await scene()).brightness;
  check(lux > 1000 && await lastUndo() === 'Change brightness' && (await undoLabels()).length === steps0 + 2, `let go: ${lux} lx kept, one step "Change brightness"`);
  check(await page.inputValue(rowSel('Brightness', '.ss-slider .inp')) === S.fmtLux(lux), 'its box shows it');
  // changed your mind: Ctrl+Z with the slider still in focus takes the drag back (the slider follows), Ctrl+Y again
  check(await ws((sel) => document.activeElement === document.querySelector(sel), rowSel('Brightness', '.drange')), 'the slider keeps the focus after the drag');
  await page.keyboard.press('Control+z');
  await wait(300);
  await synced();
  check((await scene()).brightness === 1000 && await page.inputValue(rowSel('Brightness', '.ss-slider .inp')) === '1000 lx'
    && Number(await page.inputValue(rowSel('Brightness', '.drange'))) === Math.round(S.toSlider('brightness', 1000) * 1000), 'Ctrl+Z from the slider: 1000 lx again, the slider and its box follow');
  await page.keyboard.press('Control+y');
  await wait(300);
  await synced();
  check((await scene()).brightness === lux, 'Ctrl+Y: the drag again');
  // Rotation typed
  await typeBox(rowSel('Rotation', '.ss-slider .inp'), '90');
  check(near((await scene()).rotation, Math.PI / 2, 1e-9, 'Rotation 90°') && await lastUndo() === 'Change rotation', 'Rotation typed: one step "Change rotation"');
  check(await page.inputValue(rowSel('Rotation', '.ss-slider .inp')) === '90°', 'the box reads 90°');
  await typeBox(rowSel('Rotation', '.ss-slider .inp'), 'sideways');
  check(await ws((sel) => document.querySelector(sel).classList.contains('bad'), rowSel('Rotation', '.ss-slider .inp')) && near((await scene()).rotation, Math.PI / 2, 1e-9, 'kept'), 'a word that is no angle is marked, nothing changes');
  // any angle is a turn: 270° is -90°
  await typeBox(rowSel('Rotation', '.ss-slider .inp'), '270');
  check(near((await scene()).rotation, -Math.PI / 2, 1e-9, 'Rotation 270° = -90°') && await page.inputValue(rowSel('Rotation', '.ss-slider .inp')) === '-90°', 'Rotation 270: the box reads -90°');
  await typeBox(rowSel('Rotation', '.ss-slider .inp'), '90');
  // a value out of range is refused (marked, nothing kept); leaving the box shows what is kept again
  const stepsB = (await undoLabels()).length;
  await typeBox(rowSel('Brightness', '.ss-slider .inp'), '200000');
  check(await ws((sel) => document.querySelector(sel).classList.contains('bad'), rowSel('Brightness', '.ss-slider .inp')) && (await scene()).brightness === lux && (await undoLabels()).length === stepsB, 'Brightness 200000 lx: refused, nothing changes');
  await page.mouse.click(300, 700);
  await synced();
  check(await page.inputValue(rowSel('Brightness', '.ss-slider .inp')) === S.fmtLux(lux) && !(await ws((sel) => document.querySelector(sel).classList.contains('bad'), rowSel('Brightness', '.ss-slider .inp'))), 'leaving the box: it shows what is kept');
  // Background: the environment behind the design, then a solid colour of our own
  await page.selectOption(rowSel('Background', 'select'), 'environment');
  await wait(300);
  await synced();
  check(await ws(() => !!window.jdcad.vp.scene.background) && !(await rowShown('Color')) && await lastUndo() === 'Change background', 'Background Environment: the environment shows behind, no Color row');
  await page.selectOption(rowSel('Background', 'select'), 'color');
  await wait(300);
  await synced();
  check(await rowShown('Color') && await ws(() => !window.jdcad.vp.scene.background), 'Solid Color: its Color row, the canvas\'s own colour');
  await typeBox(rowSel('Color', '.ap-color .inp'), '40, 50, 60');
  check((await scene()).color === '#28323c' && await lastUndo() === 'Change background color', 'the colour typed: "Change background color"');
  check(await ws(() => getComputedStyle(window.jdcad.ui.canvasWrap).getPropertyValue('--canvas-top').trim() === '#28323c'), 'the canvas shows it exactly (no tone mapping)');
  // Ground Plane and Offset; Snap to Face
  await clickSel(rowSel('Ground Plane', 'label.chk'));
  check((await scene()).ground === false && await ws(() => !window.jdcad.vp.realistic.shadow.group.visible || !window.jdcad.vp.realistic.state.effects.groundShadow) && await lastUndo() === 'Change ground plane', 'Ground Plane off: no shadow');
  await clickSel(rowSel('Ground Plane', 'label.chk'));
  await typeBox(rowSel('Offset', '.ss-offset .inp'), '1 1/2');
  check(near((await scene()).groundOffset, 1.5, 1e-9, 'Offset 1 1/2') && await lastUndo() === 'Change ground offset', 'Offset typed in inches');
  for (const t of ['20000', '']) {
    await typeBox(rowSel('Offset', '.ss-offset .inp'), t);
    check(await ws((sel) => document.querySelector(sel).classList.contains('bad'), rowSel('Offset', '.ss-offset .inp')) && near((await scene()).groundOffset, 1.5, 1e-9, 'kept'), `Offset "${t}": refused, nothing changes`);
  }
  await page.mouse.click(300, 700);
  await synced();
  await clickSel(rowSel('Offset', '.ss-snap'));
  check(await ws(() => window.jdcad.command.snapping) && (await texts('.hint, #hint')).some((t) => /Select a flat face to put the ground on/.test(t)), 'Snap to Face asks for a flat face');
  const top = await screenOf([3, 5, 3.5]);
  await page.mouse.move(top.x, top.y);
  await wait(200);
  await page.mouse.click(top.x, top.y);
  await page.waitForFunction(() => !window.jdcad.command.snapping, null, { timeout: 15000 }).catch(() => {});
  check(near((await scene()).groundOffset, 3.5, 1e-6, 'the ground level with the block\'s top'), 'Snap to Face: the ground goes level with the face picked');
  // Snap to Face is the Settings tab's: the Environment Library tab ends it
  await clickSel(rowSel('Offset', '.ss-snap'));
  check(await ws(() => window.jdcad.command.snapping), 'Snap to Face again');
  await clickSel('.cmd-dialog .ss-tabs button:nth-child(2)');
  check(await ws(() => !window.jdcad.command.snapping && document.querySelector('.ss-snap').getAttribute('aria-pressed') === 'false'), 'the Environment Library tab ends it');
  await clickSel('.cmd-dialog .ss-tabs button:nth-child(1)');
  // Camera: Orthographic greys Focal Length; Perspective again; a longer lens keeps the view's size
  await clickSel('.cmd-dialog .ss-cam button[aria-label="Orthographic"]');
  await synced();
  check((await scene()).camera === 'orthographic' && await ws(() => window.jdcad.vp.nav.orthoNow) && await ws((sel) => document.querySelector(sel).disabled, rowSel('Focal Length', '.drange')), 'Orthographic: the view is, Focal Length greyed');
  await clickSel('.cmd-dialog .ss-cam button[aria-label="Perspective"]');
  const before35 = await ws(() => ({ d: window.jdcad.vp.nav.dist, f: window.jdcad.vp.nav.prefs.fov }));
  await typeBox(rowSel('Focal Length', '.ss-slider .inp'), '35');
  const after35 = await ws(() => ({ d: window.jdcad.vp.nav.dist, f: window.jdcad.vp.nav.prefs.fov }));
  check((await scene()).focalLength === 35 && after35.f > before35.f && near(after35.d * Math.tan(after35.f * Math.PI / 360), before35.d * Math.tan(before35.f * Math.PI / 360), 1e-6 * before35.d, 'same size'), 'a 35 mm lens: wider, the camera moved in');
  // Exposure: one EV more halves the light
  await typeBox(rowSel('Exposure', '.ss-slider .inp'), '9.6 EV');
  check(near(await ws(() => window.jdcad.vp.renderer.toneMappingExposure), 0.5, 1e-9, 'EV 9.6 halves it') && await lastUndo() === 'Change exposure', 'Exposure typed');
  // Aspect Ratio: the frame
  await page.selectOption(rowSel('Aspect Ratio', 'select'), '16:9');
  await wait(300);
  await synced();
  const fr = await ws(() => { const f = document.querySelector('.rw-frame'); const r = f?.getBoundingClientRect(), c = window.jdcad.vp.dom.getBoundingClientRect(); return f ? { x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height, tag: f.textContent, cw: c.width, ch: c.height } : null; });
  const want = fr && S.frameRect(fr.cw, fr.ch, 16 / 9);
  check(!!fr && fr.tag === '16:9' && Math.abs(fr.w - want.w) < 1.5 && Math.abs(fr.h - want.h) < 1.5 && Math.abs(fr.x - want.x) < 1.5, `the 16:9 frame in the canvas (${JSON.stringify(fr)})`);
  await page.selectOption(rowSel('Aspect Ratio', 'select'), 'custom');
  await wait(300);
  await synced();
  check(await rowShown('Width') && await rowShown('Height'), 'Custom: its Width and Height');
  await typeBox(rowSel('Width', 'input'), '3');
  await typeBox(rowSel('Height', 'input'), '2');
  check((await texts('.rw-frame-tag'))[0] === '3:2' && await lastUndo() === 'Change aspect ratio', 'a 3:2 frame');
  // at most ten times as wide as tall: 30:2 is refused
  await typeBox(rowSel('Width', 'input'), '30');
  check(await ws((sel) => document.querySelector(sel).classList.contains('bad'), rowSel('Width', 'input')) && (await scene()).aspectW === 3, 'a 30:2 frame is refused (1:10 to 10:1)');
  await page.mouse.click(300, 700);
  await synced();
  // Ctrl+Z with the dialog open takes back the last change; the dialog stays and its rows follow
  await page.mouse.click(300, 700);
  await page.keyboard.press('Control+z');
  await wait(400);
  await synced();
  check((await scene()).aspectH === 9 && await ws(() => window.jdcad.command?.id === 'render.sceneSettings'), 'Ctrl+Z: the height back, the dialog stays');
  check(await page.inputValue(rowSel('Height', 'input')) === '9', 'its box follows');
  await page.keyboard.press('Control+y');
  await wait(400);
  check((await scene()).aspectH === 2, 'Ctrl+Y: again');

  // ---------------------------------------------------------------- 3 the Environment Library
  await clickSel('.cmd-dialog .ss-tabs button:nth-child(2)');
  await page.waitForFunction(() => document.querySelectorAll('.ss-tile img[src^="data:image/png"]').length >= 8, null, { timeout: 60000 });
  check((await texts('.ss-current-name'))[0] === 'Soft Light', 'CURRENT ENVIRONMENT: Soft Light');
  const folders = await texts('.ss-lib .ss-folder .tn');
  check(folders[0] === 'Studio' && folders.includes('My Environments') && folders.includes('Outdoor'), `the library's folders (${folders.join(', ')})`);
  await page.dblclick('.ss-tile[data-env="gridLight"]');
  // the tile is marked on the next frame after the scene changes (SwiftShader bakes the environment first)
  await page.waitForFunction(() => window.jdcad.renderWs.scene().environment === 'gridLight' && document.querySelector('.ss-tile.current')?.dataset.env === 'gridLight', null, { timeout: 15000 }).catch(() => {});
  const dc = await ws(() => ({ env: window.jdcad.renderWs.scene().environment, cur: document.querySelector('.ss-tile.current')?.dataset.env ?? null, tiles: document.querySelectorAll('.ss-tile').length }));
  check(dc.env === 'gridLight' && dc.cur === 'gridLight', `a double-click: Grid Light, the tile marked (${JSON.stringify(dc)})`);
  await page.focus('.ss-tile[data-env="coolLight"]');
  await page.keyboard.press('Enter');
  await wait(400);
  check((await scene()).environment === 'coolLight', 'Enter on a tile: Cool Light');
  // dragged onto the canvas (Escape lets go first, then a real drop)
  const tile = await center('.ss-tile[data-env="darkSky"]');
  const drop = { x: 500, y: 500 };
  await page.mouse.move(tile.x, tile.y);
  await page.mouse.down();
  await page.mouse.move(tile.x - 10, tile.y + 6, { steps: 2 });
  await page.mouse.move(drop.x, drop.y, { steps: 10 });
  await wait(200);
  check(await ws(() => !!document.querySelector('.ss-ghost') && window.jdcad.ui.canvasWrap.classList.contains('ss-drop')), 'the tile follows the pointer, the canvas lights up');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await wait(300);
  check((await scene()).environment === 'coolLight' && !(await ws(() => !!document.querySelector('.ss-ghost'))), 'Escape lets go: nothing changes');
  await page.mouse.move(tile.x, tile.y);
  await page.mouse.down();
  await page.mouse.move(tile.x - 10, tile.y + 6, { steps: 2 });
  await page.mouse.move(drop.x, drop.y, { steps: 10 });
  await page.mouse.up();
  await wait(400);
  check((await scene()).environment === 'darkSky' && await lastUndo() === 'Change environment', 'dropped on the canvas: Dark Sky');
  // let go over the ViewCube (it keeps its own pointer events): the drag is over, a later click on the canvas drops nothing
  const cube = await center('.jdcad-viewcube canvas, .jdcad-viewcube');
  const tile2 = await center('.ss-tile[data-env="gridLight"]');
  await page.mouse.move(tile2.x, tile2.y);
  await page.mouse.down();
  await page.mouse.move(tile2.x - 10, tile2.y + 6, { steps: 2 });
  await page.mouse.move(cube.x, cube.y, { steps: 10 });
  await page.mouse.up();
  await wait(300);
  check(!(await ws(() => !!document.querySelector('.ss-ghost') || window.jdcad.ui.canvasWrap.classList.contains('ss-drop'))) && (await scene()).environment === 'darkSky', 'let go over the ViewCube: the drag is over, nothing changes');
  await page.mouse.move(drop.x, drop.y, { steps: 4 });
  await page.mouse.click(drop.x, drop.y);
  await wait(300);
  check((await scene()).environment === 'darkSky' && await ws(() => window.jdcad.command?.id === 'render.sceneSettings'), 'a click on the canvas after it drops nothing');
  // a folder folds and stays folded
  await clickSel('.ss-lib .ss-folder[data-group="outdoor"]');
  check(!(await shown('.ss-tile[data-env="darkSky"]')) && await ws(() => window.jdcad.prefs.sceneSettings.closed.includes('outdoor')), 'Outdoor folds (remembered)');
  await clickSel('.ss-lib .ss-folder[data-group="outdoor"]');
  // Attach Custom Environment…: a .hdr of our own goes into My Environments and lights the scene
  const hdrFile = path.join(TMP, 'Loading Dock.hdr');
  fs.writeFileSync(hdrFile, writeHdr(generateNormalized(RECIPES.riverRubicon, 256, 128)));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), clickSel('.cmd-dialog .ss-attach')]);
  await chooser.setFiles(hdrFile);
  // reading and lighting with a new panorama takes the software renderer a while when the machine is busy: 90 s
  await page.waitForFunction(() => window.jdcad.renderWs.scene().environment === 'my:Loading Dock.hdr', null, { timeout: 90000 });
  await page.waitForFunction(() => !!document.querySelector('.ss-tile[data-env="my:Loading Dock.hdr"]'), null, { timeout: 15000 });
  check((await toasts()).includes('Loading Dock added to My Environments'), 'the toast says where it went');
  check(await ws(() => window.jdcad.vp.realistic?.state?.environment === 'my:Loading Dock.hdr'), 'its picture lights the design');
  check((await texts('.ss-current-name'))[0] === 'Loading Dock', 'CURRENT ENVIRONMENT: Loading Dock');
  const bad = path.join(TMP, 'Broken.hdr');
  fs.writeFileSync(bad, '#?RADIANCE\nnot really a picture');
  const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), clickSel('.cmd-dialog .ss-attach')]);
  await chooser2.setFiles(bad);
  await page.waitForFunction(() => window.__toasts.some((t) => /could not be read as an environment/.test(t)), null, { timeout: 15000 }).catch(() => {});
  check((await toasts()).some((t) => /^Broken\.hdr could not be read as an environment: /.test(t)), `a broken file is refused in words (${(await toasts()).slice(-1)})`);
  check(!(await ws(() => !!document.querySelector('.ss-tile[data-env="my:Broken.hdr"]'))), 'and is not kept');
  // the tool sees it by its name
  const g1 = await ok('scene_settings', {}, 'scene_settings get beside the dialog');
  check(g1?.scene.environment === 'Loading Dock' && g1.scene.my_environment_file === 'Loading Dock.hdr' && g1.choices.environments.find((x) => x.group === 'My Environments')?.names.includes('Loading Dock'), 'the tool reports it');
  // Delete from My Environments (its menu): the scene keeps its name, shown as missing
  const dTile = await center('.ss-tile[data-env="my:Loading Dock.hdr"]');
  await page.mouse.click(dTile.x, dTile.y, { button: 'right' });
  await wait(250);
  check((await texts('.menu .menu-item .mi-label')).join('|') === 'Delete', `a web page's My Environments menu (${(await texts('.menu .menu-item .mi-label')).join('|')})`);
  await page.locator('.menu .menu-item', { hasText: 'Delete' }).click();
  await page.waitForFunction(() => !document.querySelector('.ss-tile[data-env="my:Loading Dock.hdr"]'), null, { timeout: 15000 }).catch(() => {});
  check(!(await ws(() => !!document.querySelector('.ss-tile[data-env="my:Loading Dock.hdr"]'))) && (await toasts()).some((t) => /Loading Dock deleted from My Environments/.test(t)), 'deleted from My Environments');
  // the picture no longer lights the design: the default does at once, and the library says why
  await page.waitForFunction(() => window.jdcad.renderWs.envProblem?.id === 'my:Loading Dock.hdr', null, { timeout: 15000 }).catch(() => {});
  await synced();
  check(await ws(() => window.jdcad.vp.realistic?.state?.environment === 'sharpHighlights'), 'the default lights the design meanwhile');
  check(/not in My Environments on this PC: attach it again/.test((await texts('.ss-current-note'))[0] || '') && /Loading Dock \(missing\)/.test((await texts('.ss-current-name'))[0] || ''), `the library says why (${(await texts('.ss-current-name'))[0]}: ${(await texts('.ss-current-note'))[0]})`);
  await clickSel('.cmd-dialog .ss-tabs button:nth-child(1)');
  await synced();
  check(await ws(() => [...document.querySelector('.cmd-dialog .drow select').options].some((o) => o.selected && /Loading Dock \(missing\)/.test(o.textContent))), 'the scene\'s environment shows as missing');
  await page.selectOption(rowSel('Environment', 'select'), 'sharpHighlights');
  await wait(300);
  // Defaults: Save As Defaults, Restore Defaults, Restore Saved Defaults
  // (0.113.0 c115r: the dialog grew three Depth of Field rows, so its foot sits down where the toasts stack; they are
  // there for 3.8 s and take the click: let them go, as a person would)
  await page.waitForFunction(() => !document.querySelector('#toasts .toast'), null, { timeout: 15000 });
  await clickSel('.cmd-dialog .ss-defaults');
  check((await texts('.menu .menu-item .mi-label')).join('|') === 'Save As Defaults|Restore Saved Defaults|Restore Defaults', 'the three');
  check(await ws(() => [...document.querySelectorAll('.menu .menu-item')][1].getAttribute('aria-disabled') === 'true'), 'Restore Saved Defaults greyed: none saved yet');
  await page.locator('.menu .menu-item', { hasText: 'Save As Defaults' }).click();
  await wait(300);
  check((await toasts()).includes('Scene settings saved as defaults') && await ws(() => window.jdcad.prefs.sceneDefaults?.color === '#28323c'), 'saved as defaults');
  const mine = await scene();
  await clickSel('.cmd-dialog .ss-defaults');
  await page.locator('.menu .menu-item', { hasText: 'Restore Defaults' }).click();
  await wait(400);
  check(JSON.stringify(await scene()) === JSON.stringify(S.SCENE_DEFAULTS) && await lastUndo() === 'Restore scene defaults', 'Restore Defaults: JDcad\'s, one step');
  await clickSel('.cmd-dialog .ss-defaults');
  await page.locator('.menu .menu-item', { hasText: 'Restore Saved Defaults' }).click();
  await wait(400);
  check(JSON.stringify(await scene()) === JSON.stringify(mine) && await lastUndo() === 'Restore saved scene defaults', 'Restore Saved Defaults: ours again');
  // Escape closes the dialog
  await page.mouse.click(300, 700);
  await page.keyboard.press('Escape');
  await wait(300);
  check(await ws(() => !window.jdcad.command && !document.querySelector('.cmd-dialog')), 'Escape closes SCENE SETTINGS');

  // ---------------------------------------------------------------- 4 CAPTURE IMAGE
  await ok('scene_settings', { action: 'set', aspect_ratio: '16:9' }, '16:9 for the pictures');
  await clickSel('.tb-big[data-cmd="render.capture"]');
  await page.waitForFunction(() => window.jdcad.command?.id === 'render.capture', null, { timeout: 10000 });
  const sizes = await page.evaluate(() => [...document.querySelector('.cmd-dialog .drow select').options].map((o) => o.textContent));
  check(/^Current View \(\d+ x \d+\)$/.test(sizes[0]) && sizes.slice(1).join('|') === '1280 x 720 (HD)|1920 x 1080 (Full HD)|3840 x 2160 (4K)|Custom', `Image Size (${sizes.join('|')})`);
  check((await page.inputValue(rowSel('Width', 'input'))) === '1920 px' && (await page.inputValue(rowSel('Height', 'input'))) === '1080 px', 'Full HD to start, in pixels');
  await page.selectOption(rowSel('Image Size', 'select'), '1280');
  check((await page.inputValue(rowSel('Height', 'input'))) === '720 px', '1280 x 720');
  // a height past the limit: on leaving the box both show the pair that will be saved, and the dialog says why
  await page.fill(rowSel('Height', 'input'), '3000');
  await page.press(rowSel('Height', 'input'), 'Tab');
  await wait(200);
  check((await page.inputValue(rowSel('Width', 'input'))) === '4096 px' && (await page.inputValue(rowSel('Height', 'input'))) === '2304 px' && /16 to 4096 pixels a side: 4096 x 2304/.test((await texts('.cmd-dialog .msg'))[0] || ''), `Height 3000: 4096 x 2304 kept in the frame's proportions (${(await texts('.cmd-dialog .msg'))[0]})`);
  await page.fill(rowSel('Width', 'input'), '800');
  await wait(200);
  check((await page.inputValue(rowSel('Height', 'input'))) === '450 px' && (await page.inputValue(rowSel('Image Size', 'select'))) === 'custom' && !(await shown('.cmd-dialog .msg')), 'a width typed: the height follows, Custom, the message gone');
  await clickSel(rowSel('Transparent', 'label.chk'));
  const note = (await texts('.cmd-dialog .ap-note'))[0];
  check(/the 16:9 frame/.test(note) && /no background/.test(note), `the note says what is captured (${note})`);
  const pictureOf = async (bytes, mime) => page.evaluate(async ([b64, mime]) => {
    const img = new Image(); img.src = `data:${mime};base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let clear = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 8) clear++;
    return { w: img.width, h: img.height, clear: clear / (d.length / 4) };
  }, [bytes.toString('base64'), mime]);
  const [dl1] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), clickSel('.cmd-dialog .fpanel-foot .btn.primary')]);
  const png = fs.readFileSync(await dl1.path());
  const p1 = await pictureOf(png, 'image/png');
  check(dl1.suggestedFilename() === 'Untitled.png' && png.subarray(1, 4).toString() === 'PNG' && p1.w === 800 && p1.h === 450, `Save…: Untitled.png, 800 x 450 (${dl1.suggestedFilename()} ${p1.w} x ${p1.h})`);
  check(p1.clear > 0.3, `transparent: no background (${(p1.clear * 100).toFixed(0)} % see-through)`);
  await wait(300);
  check((await toasts()).includes('Image saved: Untitled.png') && await ws(() => !window.jdcad.command), 'the toast, the dialog closed');
  await clickSel('.tb-big[data-cmd="render.capture"]');
  await page.waitForFunction(() => window.jdcad.command?.id === 'render.capture', null, { timeout: 10000 });
  check((await page.inputValue(rowSel('Width', 'input'))) === '800 px' && await ws((sel) => document.querySelector(sel).checked, rowSel('Transparent', 'input')), 'it remembers the size and Transparent');
  await clickSel('.cmd-dialog .seg button[title="JPG"]');
  check(await ws((sel) => { const c = document.querySelector(sel); return c.disabled && !c.checked && c.closest('.drow').classList.contains('ss-off'); }, rowSel('Transparent', 'input')), 'JPG: Transparent off and greyed, the whole row');
  await clickSel('.cmd-dialog .seg button[title="PNG"]');
  check(await ws((sel) => { const c = document.querySelector(sel); return !c.disabled && c.checked && !c.closest('.drow').classList.contains('ss-off'); }, rowSel('Transparent', 'input')), 'PNG again: Transparent as chosen');
  await clickSel('.cmd-dialog .seg button[title="JPG"]');
  // Enter in a width just typed saves, as OK does (once: the dialog closes, no late event from the box)
  await page.fill(rowSel('Width', 'input'), '800');
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.press(rowSel('Width', 'input'), 'Enter')]);
  const jpg = fs.readFileSync(await dl2.path());
  const p2 = await pictureOf(jpg, 'image/jpeg');
  check(dl2.suggestedFilename() === 'Untitled.jpg' && jpg[0] === 0xff && jpg[1] === 0xd8 && p2.w === 800 && p2.h === 450 && p2.clear === 0, `a JPG on the scene's colour (${dl2.suggestedFilename()} ${p2.w} x ${p2.h})`);
  await clickSel('.tb-big[data-cmd="render.capture"]');
  await page.waitForFunction(() => window.jdcad.command?.id === 'render.capture', null, { timeout: 10000 });
  // the window resized while it is open: the list and the boxes follow the frame (Current View: its size on screen)
  await page.selectOption(rowSel('Image Size', 'select'), 'view');
  await wait(200);
  const view0 = await page.inputValue(rowSel('Width', 'input'));
  await page.setViewportSize({ width: 1200, height: 860 });
  await page.waitForFunction((v) => document.querySelector('.cmd-dialog .drow:has(> label[title="Width"]) input')?.value !== v, view0, { timeout: 10000 }).catch(() => {});
  const viewNow = await page.evaluate(() => ({ label: document.querySelector('.cmd-dialog .drow select').options[0].textContent, w: document.querySelector('.cmd-dialog .drow:has(> label[title="Width"]) input').value, h: document.querySelector('.cmd-dialog .drow:has(> label[title="Height"]) input').value }));
  check(viewNow.w !== view0 && viewNow.label === `Current View (${parseInt(viewNow.w)} x ${parseInt(viewNow.h)})`, `a smaller window: Current View follows (${JSON.stringify(viewNow)}, was ${view0})`);
  await page.setViewportSize({ width: 1400, height: 900 });
  await wait(400);
  await page.selectOption(rowSel('Image Size', 'select'), '1280');
  // a tall frame's 3840 is the size the list calls it, also when its height is the limit (3:7: 1755 x 4096)
  await clickSel('.cmd-dialog .fpanel-foot .btn:not(.primary)');
  await ok('scene_settings', { action: 'set', aspect_ratio: '3:7' }, 'a 3:7 frame');
  await clickSel('.tb-big[data-cmd="render.capture"]');
  await page.waitForFunction(() => window.jdcad.command?.id === 'render.capture', null, { timeout: 10000 });
  await page.selectOption(rowSel('Image Size', 'select'), '3840');
  await wait(200);
  const tall = await page.evaluate(() => ({ label: [...document.querySelector('.cmd-dialog .drow select').options].find((o) => o.value === '3840').textContent, w: document.querySelector('.cmd-dialog .drow:has(> label[title="Width"]) input').value, h: document.querySelector('.cmd-dialog .drow:has(> label[title="Height"]) input').value, pair: window.jdcad.command.pair }));
  check(tall.label === '1755 x 4096' && tall.w === '1755 px' && tall.h === '4096 px' && tall.pair.w === 1755 && tall.pair.h === 4096, `3:7: the list, the boxes and the size saved agree (${JSON.stringify(tall)})`);
  await page.selectOption(rowSel('Image Size', 'select'), '1280');
  await clickSel('.cmd-dialog .fpanel-foot .btn:not(.primary)');
  check(await ws(() => !window.jdcad.command && !document.querySelector('.cmd-dialog')), 'Cancel closes CAPTURE IMAGE');
  await ok('scene_settings', { action: 'set', aspect_ratio: '16:9' }, 'back to 16:9');

  // ---------------------------------------------------------------- 5 the tools, keys, the ViewCube, saving
  await ok('scene_settings', { action: 'open', dialog: true }, 'open with the dialog');
  await clickSel('.cmd-dialog .ss-tabs button:nth-child(1)');
  await page.focus(rowSel('Brightness', '.ss-slider .inp'));
  const s1 = await ok('scene_settings', { action: 'set', environment: 'warm light', brightness_lux: 2000, rotation_deg: 270, background: 'environment', ground_offset: '-2 in', exposure_ev: 8, aspect_ratio: '3:2' }, 'set beside the open dialog');
  check(s1?.changed && s1.scene.environment === 'Warm Light' && s1.scene.rotation_deg === -90 && s1.scene.background === 'environment' && s1.scene.ground_offset_in === -2 && s1.scene.aspect_ratio === '3:2' && s1.from === 'design', `one call, the scene as asked (${JSON.stringify(s1?.scene)})`);
  check(await lastUndo() === 'Change scene settings', 'one step "Change scene settings"');
  await synced();
  check((await page.inputValue(rowSel('Brightness', '.ss-slider .inp'))) === '2000 lx' && (await page.inputValue(rowSel('Environment', 'select'))) === 'warmLight', 'the open dialog follows, the box in focus too');
  await page.press(rowSel('Brightness', '.ss-slider .inp'), 'Enter');
  await wait(200);
  check(await lastUndo() === 'Change scene settings', 'Enter in it then changes nothing (no step)');
  const s2 = await ok('scene_settings', { action: 'set', aspect_ratio: '1:1' }, 'a ratio of the list');
  check(s2?.scene.aspect_ratio === '1:1', '1:1');
  check(!(await ok('scene_settings', { action: 'set', aspect_ratio: '1:1' }, 'the same again'))?.changed && await lastUndo() === 'Change aspect ratio', 'nothing changed: no step');
  for (const [p, re, label] of [
    [{ action: 'set', environment: 'moon' }, /environment: no environment "moon"/, 'an environment that is not there'],
    [{ action: 'set', brightness_lux: -5 }, /brightness_lux: a number from 0 to 100000/, 'brightness out of range'],
    [{ action: 'set', color: 'teal' }, /color: "#rrggbb"/, 'a colour in words'],
    [{ action: 'set', aspect_ratio: 'wide' }, /aspect_ratio: "current_viewport"/, 'a ratio in words'],
    [{ action: 'set' }, /give what to change/, 'nothing to set'],
    [{ action: 'set', camera: 'fisheye' }, /camera: "perspective" or "orthographic"/, 'a camera there is not'],
    [{ action: 'attach_environment', path: 'C:\\x\\sky.png' }, /\.hdr or \.exr/, 'attach a .png'],
    [{ action: 'attach_environment', path: 'C:\\x\\sky.hdr' }, /could not be read: A web page cannot read a file by its path/, 'attach by path in a web page'],
    [{ action: 'fly' }, /action: one of get, set/, 'an action there is not'],
    [{ action: 'set', aspect_ratio: '20:1' }, /aspect_ratio: .*from 1:10 to 10:1/, 'a ratio past 10:1'],
  ]) await refused('scene_settings', p, re, label);
  check((await scene()).aspect === '1:1', 'refused calls change nothing');
  await ok('scene_settings', { action: 'set', aspect_ratio: '16:9' }, 'back to 16:9');
  await refused('capture_image', { path: 'C:\\x\\a.png', width: 800, height: 800 }, /800 x 800 does not keep the frame's proportions \(aspect ratio 16:9, 1\.778 wide to 1 high\): 800 x 450 or 1422 x 800 does/, 'sides that do not keep the frame');
  await refused('capture_image', { path: 'C:\\x\\a.jpg', transparent: true }, /a JPG has no see-through background/, 'a transparent JPG');
  await refused('capture_image', { path: 'pictures\\a.png' }, /is not absolute/, 'a path that is not absolute');
  await refused('capture_image', { path: 'C:\\x\\a.png', width: 99999 }, /16 to 4096/, 'too wide');
  await refused('capture_image', { path: 'C:\\x\\' }, /is a folder: give the file's name too/, 'a folder for a path');
  await refused('capture_image', { path: 'C:\\x\\CON.png' }, /a name Windows keeps for a device/, 'a device\'s name');
  await refused('capture_image', { path: 'C:\\x\\photo.bmp' }, /a \.png or \.jpg or \.jpeg file \(not \.bmp\)/, 'another kind of picture');
  // (0.105.0) the picture is drawn in software here (SwiftShader): 25-40 s on main and on 0.105.0 alike, past the 30 s default
  const [dl3, cap] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), call('capture_image', { path: 'C:\\x\\Picture.png', height: 300, preview: true })]);
  check(cap.ok && cap.result.width === 533 && cap.result.height === 300 && cap.result.mime === 'image/png' && cap.result.image?.length > 1000 && cap.result.background === 'the environment', `capture_image: 533 x 300 with a preview (${cap.ok ? JSON.stringify({ ...cap.result, image: cap.result.image?.length }) : cap.error})`);
  check(dl3.suggestedFilename() === 'Picture.png', 'the file written (a web page downloads it)');
  check(await ws(() => window.jdcad.command?.id === 'render.sceneSettings'), 'the dialog stayed open through it');
  const snap = await ok('snapshot', { view: 'current', width: 320, height: 200 }, 'snapshot in RENDER');
  check(!!snap?.image, 'a picture in the scene\'s look');
  const ds = await ok('display_settings', {}, 'display_settings in RENDER');
  check(ds?.camera === 'perspective_ortho_faces' && /DESIGN's display settings/.test(ds.note || ''), `it reports DESIGN's camera (${ds?.camera})`);
  // keys: A opens Appearance (RENDER carries it), E (Extrude) does nothing here
  await page.mouse.click(300, 700);
  await page.keyboard.press('Escape');
  await page.mouse.move(700, 450);
  await page.keyboard.press('e');
  await wait(400);
  check(await ws(() => !window.jdcad.command), 'E does nothing in RENDER');
  await page.keyboard.press('a');
  await page.waitForFunction(() => window.jdcad.command?.id === 'appearance', null, { timeout: 15000 }).catch(() => {});
  check(await ws(() => window.jdcad.command?.id === 'appearance'), 'A opens Appearance');
  await page.keyboard.press('Escape');
  await wait(300);
  // the ViewCube's camera menu sets the scene's camera
  await clickSel('.jdcad-viewcube .vc-menubtn');
  await page.locator('.jdcad-viewcube .vc-menu button', { hasText: /^Orthographic$/ }).click();
  await wait(300);
  check((await scene()).camera === 'orthographic' && await lastUndo() === 'Change camera', 'the ViewCube\'s Orthographic: the scene\'s camera, one step');
  const vcItems = await ws(() => [...document.querySelectorAll('.jdcad-viewcube .vc-menu .vc-item')].filter((b) => b.style.display !== 'none').map((b) => b.textContent.trim()));
  check(!vcItems.some((t) => /Ortho Faces/.test(t)) && vcItems.some((t) => /Perspective$/.test(t)), `RENDER's ViewCube menu: Perspective and Orthographic only (${vcItems.join(' | ')})`);
  const o1 = await ok('scene_settings', { action: 'set', camera: 'orthographic' }, 'Orthographic again');
  check(o1 && !o1.changed && o1.note === 'The scene already was so: nothing changed' && /focal length is kept for Perspective/.test(o1.camera_note || ''), `nothing changed is said so; the lens note is its own (${JSON.stringify({ note: o1?.note, camera_note: o1?.camera_note })})`);
  // the environment behind the design shows through an orthographic camera too (three.js draws a panorama only through a
  // perspective one: the view draws it through a twin looking the same way): the picture's corner is the environment
  const [, ortho] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), call('capture_image', { path: 'C:\\x\\Ortho.png', width: 240, preview: true })]);
  const corner = ortho.ok ? await page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return [...g.getImageData(2, 2, 1, 1).data];
  }, ortho.result.image) : null;
  check(ortho.ok && ortho.result.background === 'the environment' && corner?.[3] === 255 && corner[0] > 20, `Orthographic: the environment drawn behind (${JSON.stringify(corner)})`);
  // saved with the design and opened again
  const text = await ws(() => window.jdcad.doc.serialize());
  check(JSON.parse(text).scene?.camera === 'orthographic' || /"scene"/.test(text), 'the scene goes in the file');
  await ws(async (t) => { const a = window.jdcad; await a.loadDoc(a.doc.constructor.parse(t)); }, text);
  await page.evaluate(() => window.jdcad.automation.settle());
  await wait(600);
  check((await scene()).camera === 'orthographic' && (await scene()).environment === 'warmLight' && await ws(() => window.jdcad.vp.nav.orthoNow && window.jdcad.vp.realistic?.state?.environment === 'warmLight'), 'opened again: RENDER draws its scene');
  // a new design shows the saved defaults
  await ok('document', { action: 'new', discard_unsaved: true }, 'a new design');
  const g2 = await ok('scene_settings', {}, 'its scene');
  check(g2?.from === 'saved_defaults' && g2.scene.color === '#28323c', `a new design shows the saved defaults (${g2?.from})`);

  // ---------------------------------------------------------------- back to DESIGN: exactly as it was
  await ws(async (t) => { const a = window.jdcad; await a.loadDoc(a.doc.constructor.parse(t)); }, text);
  await page.evaluate(() => window.jdcad.automation.settle());
  await ok('scene_settings', { action: 'close' }, 'close: back to DESIGN');
  await wait(600);
  const back = await designState();
  check(back.camera === design0.camera && back.fov === design0.fov && back.grid && back.style === design0.style && back.edges && back.sketch && back.construct && back.timeline && back.preset === design0.preset,
    `DESIGN's set-up back (${JSON.stringify({ ...back, rows: undefined })})`);
  check(['Origin', 'Construction', 'Sketches'].every((r) => back.rows.includes(r)), 'its browser back');
  check(await ws(() => window.jdcad.ui.canvasWrap.style.getPropertyValue('--canvas-top') === '' && !document.querySelector('.rw-frame-clip')), 'no scene colour, no frame');
  check(await ws(() => [...document.querySelectorAll('.jdcad-viewcube .vc-menu .vc-item')].some((b) => /Ortho Faces/.test(b.textContent) && b.style.display !== 'none')), 'DESIGN\'s ViewCube menu has Perspective with Ortho Faces again');
  // Perspective with Ortho Faces on the Front view: flat in DESIGN, and exactly so after a visit to RENDER
  await ok('display_settings', { action: 'set', camera: 'perspective_ortho_faces' }, 'Perspective with Ortho Faces');
  await ok('set_view', { view: 'front' }, 'the Front view');
  const front0 = await ws(() => { const n = window.jdcad.vp.nav; return { ortho: n.isOrtho, dist: n.dist, fov: n.prefs.fov, target: n.target.toArray() }; });
  check(front0.ortho, 'Front is drawn flat');
  await ok('scene_settings', { action: 'open' }, 'RENDER');
  await ok('scene_settings', { action: 'close' }, 'DESIGN');
  const front1 = await ws(() => { const n = window.jdcad.vp.nav; return { ortho: n.isOrtho, dist: n.dist, fov: n.prefs.fov, target: n.target.toArray() }; });
  check(JSON.stringify(front1) === JSON.stringify(front0), `Front comes back flat, exactly (${JSON.stringify(front1)} vs ${JSON.stringify(front0)})`);
  // a Section Analysis is DESIGN's: RENDER's picture is the whole design (the cut steps aside, as its browser row does)
  await ws(async () => { const a = window.jdcad; await a.runCommand('section'); const c = a.command; c.pl.set([{ kind: 'plane', ref: { kind: 'origin', name: 'XZ' } }]); await c.apply(); c.done(true); });
  check(await ws(() => window.jdcad.vp.renderer.clippingPlanes.length === 1 && !!window.jdcad.sectionPlane), 'a section analysis cuts DESIGN\'s view');
  await ok('scene_settings', { action: 'open' }, 'RENDER with the section on');
  check(await ws(() => window.jdcad.vp.renderer.clippingPlanes.length === 0 && ![...document.querySelectorAll('#browser .tree-row .tn')].some((t) => t.textContent === 'Section Analysis')), 'RENDER draws the design whole, no Section Analysis row');
  await ok('scene_settings', { action: 'close' }, 'DESIGN again');
  check(await ws(() => window.jdcad.vp.renderer.clippingPlanes.length === 1 && [...document.querySelectorAll('#browser .tree-row .tn')].some((t) => t.textContent === 'Section Analysis')), 'DESIGN is cut again, its row back');
  await ws(() => window.jdcad.runCommand('section.off'));
  // DESIGN's active component fades the rest there; the picture shows everything as it is (and DESIGN fades it again)
  await ok('add_feature', { command: 'component.new', inputs: { type: 'bodies', bodies: ['Post'], name: 'Upright' } }, 'a component Upright');
  await ok('component', { action: 'activate', component: 'Upright' }, 'Upright active');
  const faded = () => ws(() => window.jdcad.vp.ghost.size);
  check(await faded() === 2, `DESIGN fades the plate and the block (${await faded()})`);
  await ok('scene_settings', { action: 'open' }, 'RENDER again');
  check(await faded() === 0, `RENDER draws nothing faded (${await faded()})`);
  await ok('scene_settings', { action: 'close' }, 'DESIGN again');
  check(await faded() === 2 && await ws(() => !!window.jdcad.doc.activeComp), 'DESIGN fades them again, Upright still active');
  const errs = h.logs.filter((l) => !/Failed to load resource.*favicon/.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.join(' / ')}` : ''}`);
} catch (e) {
  check(false, `exception: ${e.stack || e}`);
} finally {
  clearTimeout(watchdog);
  fs.rmSync(TMP, { recursive: true, force: true });
  await h.close();
}
