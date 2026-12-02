// Render and animation by hand (0.113.0, c115r): a plate and a round post; in RENDER a Spot Light put in with its dialog
// (Type, the boxes, OK: one undo step, its gizmo, the Lights folder, edited from the folder, turned off by its eye); a
// Decal chosen from a file and clicked onto the plate's top (the timeline step, its picture in the design, its triangles
// on the plate, undo / redo, edited from the Decals folder); Scene Settings' Depth of Field rows; Render (the dialog, the
// queue, the Render Gallery: a picture opened, saved and deleted); ANIMATION: Transform Components with the handle's
// boxes, Auto Explode, Capture View, Show / Hide, a second storyboard, an action dragged on the time bar, scrubbing;
// Publish Video as MP4 and GIF; the storyboards, lights and decal saved and opened again; the AI tools; no console errors.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { launch } from './harness.mjs';

const h = await launch({ width: 1500, height: 900 });
const { page, check, near } = h;
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const call = (method, params = {}) => ev(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => ev(() => window.jdcad.automation.settle());
const undoLen = () => ev(() => window.jdcad.doc.history.undoStack.length);
const center = (sel) => ev((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }, sel);
const clickSel = async (sel) => { const p = await center(sel); if (!p) throw new Error(`nothing at ${sel}`); await page.mouse.click(p.x, p.y); await wait(250); };
const screenOf = (p) => ev((q) => { const vp = window.jdcad.vp; const s = vp.toScreen(q); const r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'flow126-'));

/** A small PNG (an orange square with a see-through border) written by hand. */
function png(w, hgt) {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(hgt, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * hgt);
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
    const o = y * (w * 4 + 1) + 1 + x * 4, edge = x < 2 || y < 2 || x >= w - 2 || y >= hgt - 2;
    raw[o] = 240; raw[o + 1] = 138; raw[o + 2] = 36; raw[o + 3] = edge ? 0 : 255;
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

try {
  // ---------------------------------------------------------------- a plate and a round post
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [-6, -4], size: [12, 8] }] }, 'plate sketch');
  let sk = (await ok('get_state'))?.sketches?.at(-1)?.name;
  const plate = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk }, d1: 1, op: 'new' } }, 'the plate');
  await ok('rename', { body: plate?.bodies_created?.[0], name: 'Plate' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'c', center: [12, 0], radius: 1.5 }] }, 'post sketch');
  sk = (await ok('get_state'))?.sketches?.at(-1)?.name;
  const post = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk }, d1: 6, op: 'new' } }, 'the round post');
  await ok('rename', { body: post?.bodies_created?.[0], name: 'Post' });
  const bodies = await ev(() => window.jdcad.bodyList.map((b) => b.id));
  check(bodies.length === 2, `the design has its two bodies (${bodies.length})`);
  await ok('set_view', { view: 'iso' });
  await settle();

  // ---------------------------------------------------------------- RENDER: its ribbon
  await page.click('.ws-switch');
  await page.locator('.menu .menu-item', { hasText: 'RENDER' }).click();
  await page.waitForFunction(() => window.jdcad.workspace === 'render', null, { timeout: 15000 });
  const groups = await ev(() => window.jdcad.workspaces.render.tabs[0].groups.map((g) => `${g.label}:${g.buttons.join(',')}`));
  check(groups.some((g) => /^SETUP:.*render\.light.*decal/.test(g)) && groups.some((g) => g === 'RENDER:render.final,render.gallery'), `RENDER's ribbon: Scene Light and Decal in SETUP, Render and Render Gallery in RENDER (${groups.join(' | ')})`);
  const wsOrder = await ev(() => Object.keys(window.jdcad.workspaces));
  check(wsOrder.indexOf('animation') === wsOrder.indexOf('render') + 1, `ANIMATION right after RENDER (${wsOrder.join(', ')})`);

  // ---------------------------------------------------------------- 1 SCENE LIGHT
  let u0 = await undoLen();
  await clickSel('.tb-big[data-cmd="render.light"]');
  await page.waitForFunction(() => window.jdcad.command?.id === 'render.light', null, { timeout: 10000 });
  check(await ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.includes('SCENE LIGHT')), 'the SCENE LIGHT dialog opens');
  // Type: Spot (its cone rows show, the area's do not)
  await ev(() => { const s = window.jdcad.command.dlg.get('kind').el; s.value = 'spot'; s.dispatchEvent(new Event('change')); });
  await wait(200);
  const rows = await ev(() => { const d = window.jdcad.command.dlg; return ['angle', 'falloff', 'width', 'aimX'].map((id) => d.get(id).row.style.display !== 'none'); });
  check(rows[0] && rows[1] && !rows[2] && rows[3], `a spot shows Cone Angle, Falloff and its aim, not Width (${rows})`);
  for (const [id, v] of [['x', '-10'], ['y', '-10'], ['z', '20'], ['intensity', '3000'], ['angle', '50 deg']]) {
    await ev(([i, val]) => { const inp = window.jdcad.command.dlg.get(i); inp.el.value = val; inp.el.dispatchEvent(new Event('input')); }, [id, v]);
  }
  await wait(300);
  check(await ev(() => window.jdcad.lights.shown().some((l) => l.id === 'new' && l.kind === 'spot' && l.at[2] === 20)), 'the light shows while it is set (no undo step yet)');
  check((await undoLen()) === u0, 'nothing kept before OK');
  await ev(() => window.jdcad.command.dlg.okBtn.click());
  await wait(500);
  let L = await ev(() => window.jdcad.lights.list());
  check(L.length === 1 && L[0].kind === 'spot' && L[0].intensity === 3000 && L[0].angle === 50 && L[0].name === 'Spot Light 1', `OK keeps the spot (${JSON.stringify(L.map((l) => [l.name, l.kind, l.intensity, l.angle]))})`);
  check((await undoLen()) === u0 + 1, 'one undo step');
  check(await ev(() => window.jdcad.lights.gizmos.children.length === 1 && window.jdcad.lights.shine.children.some((o) => o.isSpotLight)), 'its gizmo in RENDER and a spot light in the realistic look');
  const lightRow = await ev(() => [...document.querySelectorAll('.tree-row')].map((r) => r.textContent.trim()).filter((t) => /Lights|Spot Light 1/.test(t)));
  check(lightRow.includes('Lights') && lightRow.includes('Spot Light 1'), `the browser's Lights folder lists it (${lightRow})`);
  await page.keyboard.press('Control+z'); await wait(300);
  check((await ev(() => window.jdcad.lights.list().length)) === 0, 'undo takes it away');
  await page.keyboard.press('Control+y'); await wait(300);
  check((await ev(() => window.jdcad.lights.list().length)) === 1, 'redo puts it back');
  // edited from the folder (double-click), Temperature
  await page.locator('.tree-row', { hasText: 'Spot Light 1' }).first().dblclick();
  await page.waitForFunction(() => window.jdcad.command?.id === 'render.light', null, { timeout: 10000 });
  check(await ev(() => /EDIT SPOT LIGHT 1/.test(document.querySelector('.cmd-dialog .fp-title')?.textContent)), 'double-click edits it');
  await ev(() => { const d = window.jdcad.command.dlg; const seg = d.get('colorMode'); seg.value = 'kelvin'; d._changed('colorMode'); const k = d.get('kelvin'); k.el.value = '2700'; k.el.dispatchEvent(new Event('input')); });
  await wait(200);
  await ev(() => window.jdcad.command.dlg.okBtn.click());
  await wait(400);
  L = await ev(() => window.jdcad.lights.list());
  check(L[0].colorMode === 'kelvin' && L[0].kelvin === 2700, `a warm 2700 K light (${L[0].colorMode} ${L[0].kelvin})`);
  // its eye turns it off
  await ev(() => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.textContent.trim() === 'Spot Light 1'); r.querySelector('.vis').click(); });
  await wait(300);
  check(await ev(() => window.jdcad.lights.list()[0].on === false && !window.jdcad.lights.shine.children.some((o) => o.isLight)), 'its eye turns it off');
  await page.keyboard.press('Control+z'); await wait(300);

  // ---------------------------------------------------------------- 2 DECAL from a file, clicked onto the plate's top
  const pic = path.join(tmp, 'Nameplate.png');
  fs.writeFileSync(pic, png(32, 16));
  u0 = await undoLen();
  await clickSel('.tb-big[data-cmd="decal"]');
  await page.waitForFunction(() => window.jdcad.command?.id === 'decal', null, { timeout: 10000 });
  const chooser = page.waitForEvent('filechooser', { timeout: 10000 });
  await clickSel('.cmd-dialog .dc-pic .btn');
  await (await chooser).setFiles(pic);
  await page.waitForFunction(() => window.jdcad.command?.pic?.w === 32, null, { timeout: 30000 }).catch(async (e) => {
    console.log('diag', JSON.stringify(await ev(() => ({ cmd: window.jdcad.command?.id, pic: window.jdcad.command?.pic, msg: document.querySelector('.cmd-dialog .msg')?.textContent, toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent) }))), h.logs.slice(-5).join(' | '));
    throw e;
  });
  check(await ev(() => window.jdcad.command.hgt.value === window.jdcad.command.w.value / 2), 'Keep Proportions: Height follows the picture (2:1)');
  const at = await screenOf([-3, -1, 1]);
  // a press held past Select Other's time (the busy software GL can hold the page that long) picks nothing: once more
  for (let k = 0; k < 4 && !(await ev(() => window.jdcad.command?.faces?.items.length)); k++) {
    if (k) { await clickSel('.cmd-dialog .fp-title'); await wait(1000); }   // (a Select Other menu, if one opened, closes)
    await page.mouse.click(at.x, at.y);
    await wait(1000);
  }
  await page.waitForFunction(() => window.jdcad.command?.faces?.items.length === 1, null, { timeout: 10000 });
  await page.waitForFunction(() => !!window.jdcad.decals.previewed?.data?.triangles, null, { timeout: 20000 });
  check(true, 'the decal shows on the face while it is set');
  check(await ev(() => !!window.jdcad.command.mover && !!window.jdcad.command.sizer), 'its move / turn handle and its size arrow');
  await ev(() => { const r = window.jdcad.command.dlg.get('rot'); r.el.value = '15 deg'; r.el.dispatchEvent(new Event('input')); });
  await wait(300);
  await ev(() => window.jdcad.command.dlg.okBtn.click());
  await page.waitForFunction(() => window.jdcad.decals.shown.length === 1, null, { timeout: 30000 });
  const dec = await ev(() => { const a = window.jdcad; const f = a.doc.features.find((x) => x.type === 'decal'); const s = a.decals.shown[0]; return { name: f?.name, asset: !!a.doc.asset(f?.asset), rot: a.doc.paramValue(f.rotParam), tris: s.data.triangles, body: s.bodyId, status: a.regen.status.get(f.id)?.status }; });
  check(dec.name === 'Decal1' && dec.asset && dec.rot === 15 && dec.tris > 0 && dec.status === 'ok', `Decal1 on the timeline, its picture in the design, its triangles on the face (${JSON.stringify(dec)})`);
  check((await undoLen()) === u0 + 1, 'one undo step');
  await page.keyboard.press('Control+z'); await wait(800);
  check((await ev(() => window.jdcad.decals.shown.length)) === 0, 'undo takes it off');
  await page.keyboard.press('Control+y');
  await page.waitForFunction(() => window.jdcad.decals.shown.length === 1, null, { timeout: 30000 });
  check(true, 'redo puts it back');
  await page.locator('.tree-row', { hasText: 'Decal1' }).first().dblclick();
  await page.waitForFunction(() => window.jdcad.command?.id === 'decal' && window.jdcad.command.editing, null, { timeout: 10000 });
  await ev(() => { const r = window.jdcad.command.dlg.get('opacity'); r.el.value = '0.5'; r.el.dispatchEvent(new Event('input')); });
  await wait(300);
  await ev(() => window.jdcad.command.dlg.okBtn.click());
  await page.waitForFunction(() => window.jdcad.decals.shown[0]?.opacity === 0.5, null, { timeout: 30000 });
  check(true, 'edited from the Decals folder: half see-through');

  // ---------------------------------------------------------------- 3 Depth of Field in Scene Settings
  await clickSel('.tb-big[data-cmd="render.sceneSettings"]');
  await page.waitForFunction(() => window.jdcad.command?.id === 'render.sceneSettings', null, { timeout: 10000 });
  const off0 = await ev(() => window.jdcad.command.focusRow.classList.contains('ss-off'));
  check(off0, 'Focus Distance greyed while Depth of Field is off');
  await ev(() => window.jdcad.command.dof.el.click());
  await wait(300);
  check(await ev(() => window.jdcad.renderWs.scene().dof === true && !window.jdcad.command.focusRow.classList.contains('ss-off')), 'Depth of Field on (one step)');
  await page.fill('input[aria-label="Focus distance"]', '30');
  await page.press('input[aria-label="Focus distance"]', 'Enter');
  await page.fill('input[aria-label="Aperture"]', 'f/2');
  await page.press('input[aria-label="Aperture"]', 'Enter');
  await wait(300);
  const sc = await ev(() => window.jdcad.renderWs.scene());
  check(sc.focusDistance === 30 && sc.fStop === 2, `Focus Distance 30, Aperture f/2 (${sc.focusDistance}, ${sc.fStop})`);
  await page.keyboard.press('Escape');
  await wait(300);

  // ---------------------------------------------------------------- 4 RENDER to the gallery
  await clickSel('.tb-big[data-cmd="render.final"]');
  await page.waitForSelector('.modal .mh-title:text("RENDER")', { timeout: 10000 });
  await page.selectOption('.modal select[aria-label="Size"]', 'custom');
  await page.fill('.modal input[aria-label="Width"]', '64');
  await page.fill('.modal input[aria-label="Height"]', '36');
  await page.selectOption('.modal select[aria-label="Quality"]', 'custom');
  await page.fill('.modal input[aria-label="Samples"]', '2');
  await page.dispatchEvent('.modal input[aria-label="Samples"]', 'input');
  const hint = await ev(() => document.querySelector('.modal .sl-hint').textContent);
  check(/64 x 36 pixels, 2 samples/.test(hint), `the dialog says what it renders (${hint.slice(0, 60)})`);
  await page.locator('.modal .btn.primary', { hasText: 'Render' }).click();
  await page.waitForFunction(() => window.jdcad.renderQueue.jobs.length === 1, null, { timeout: 10000 });
  check(await ev(() => window.jdcad.renderGallery.open && !!document.querySelector('#rgallery .rg-job')), 'the Render Gallery opens with the render in its queue');
  await page.waitForFunction(() => ['done', 'failed'].includes(window.jdcad.renderQueue.jobs[0].state), null, { timeout: 240000 });
  const job = await ev(() => { const j = window.jdcad.renderQueue.jobs[0]; return { state: j.state, problem: j.problem, words: document.querySelector('#rgallery .rg-words')?.textContent }; });
  if (job.state === 'failed') check(/graphics card|WebGPU/.test(job.problem) && job.words === job.problem, `no graphics card here: the render says so in its row (${job.words})`);
  else check(job.state === 'done' && (await ev(() => window.jdcad.renderQueue.gallery().length)) === 1, 'the render finished into the gallery');
  // a finished picture in the gallery: picked, opened, saved, deleted
  await ev(async () => {
    const a = window.jdcad, c = document.createElement('canvas');
    c.width = 64; c.height = 36; const g = c.getContext('2d'); g.fillStyle = '#2f8fd8'; g.fillRect(0, 0, 64, 36);
    const bytes = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
    a.renderQueue.keep({ id: 'flow126', name: 'Render9', plan: { w: 64, h: 36, format: 'png' }, samples: 2, elapsed: 1, doc: a.doc }, bytes, c.toDataURL('image/jpeg'));
  });
  await page.waitForSelector('#rgallery .tk-page', { timeout: 5000 });
  check(await ev(() => window.jdcad.doc.dirty && window.jdcad.renderQueue.gallery().length >= 1), 'a finished render is in the design (it changed: saved with it)');
  await page.locator('#rgallery .tk-page', { hasText: 'Render9' }).click();
  check(await ev(() => !!document.querySelector('#rgallery .tk-page.picked')), 'a click picks it');
  await page.locator('#rgallery .btn', { hasText: 'Open' }).click();
  await page.waitForSelector('.modal.rg-view img.rg-full', { timeout: 5000 });
  check(true, 'Open shows the picture');
  const dl = page.waitForEvent('download', { timeout: 15000 });
  await page.locator('.modal.rg-view .btn', { hasText: 'Save As…' }).click();
  const saved = await dl;
  const savedPath = path.join(tmp, 'r.png');
  await saved.saveAs(savedPath);
  check(fs.readFileSync(savedPath).subarray(1, 4).toString() === 'PNG', `Save As… writes the PNG (${saved.suggestedFilename()})`);
  await page.locator('.modal.rg-view .btn', { hasText: 'Delete' }).click();
  await page.locator('.modal .btn.primary', { hasText: 'Delete' }).last().click();
  await wait(400);
  check(await ev(() => !window.jdcad.renderQueue.gallery().some((r) => r.name === 'Render9')), 'Delete takes it out of the gallery');
  await ev(() => document.querySelectorAll('.modal-back').forEach((b) => b.querySelector('.mh-title + .fp-btn')?.click()));
  await wait(300);

  // ---------------------------------------------------------------- 5 ANIMATION
  await page.click('.ws-switch');
  await page.locator('.menu .menu-item', { hasText: 'ANIMATION' }).click();
  await page.waitForFunction(() => window.jdcad.workspace === 'animation', null, { timeout: 15000 });
  check(await ev(() => document.querySelector('#storyboard')?.offsetParent !== null && getComputedStyle(document.querySelector('#timeline')).display === 'none'), 'the time bar takes the timeline\'s place');
  u0 = await undoLen();
  // Transform Components: the plate picked in the canvas, Move Z 10 typed
  await clickSel('.tb-big[data-cmd="anim.transform"]');
  await page.waitForFunction(() => window.jdcad.command?.id === 'anim.transform', null, { timeout: 10000 });
  const pAt = await screenOf([-4, -3, 1]);
  for (let k = 0; k < 4 && !(await ev(() => window.jdcad.command?.targets?.items.length)); k++) {
    if (k) { await clickSel('.cmd-dialog .fp-title'); await wait(1000); }
    await page.mouse.click(pAt.x, pAt.y);
    await wait(1000);
  }
  await page.waitForFunction(() => window.jdcad.command?.targets?.items.length === 1, null, { timeout: 10000 });
  await ev(() => { const d = window.jdcad.command.dlg.get('dz'); d.el.value = '10'; d.el.dispatchEvent(new Event('input')); const r = window.jdcad.command.dlg.get('dur'); r.el.value = '2'; r.el.dispatchEvent(new Event('input')); });
  await wait(300);
  check(await ev(() => !!window.jdcad.command.handle && window.jdcad.vp.animPose?.size === 1), 'the move shows (at its end) with its handle');
  await ev(() => window.jdcad.command.dlg.okBtn.click());
  await wait(500);
  let sb = await ev(() => window.jdcad.animWs.current());
  check(sb?.name === 'Storyboard1' && sb.actions.length === 1 && sb.actions[0].kind === 'transform' && sb.actions[0].dur === 2, `Storyboard1 with the move (${JSON.stringify(sb?.actions.map((a) => [a.kind, a.start, a.dur]))})`);
  check((await undoLen()) === u0 + 1, 'one undo step (the storyboard with it)');
  // scrub: a click half way along the bar's scale
  const scale = await ev(() => { const r = document.querySelector('#storyboard .sb-scale').getBoundingClientRect(); const bar = window.jdcad.storyboardPanel.bar; return { x: r.left + (r.width * 1) / bar, y: r.top + r.height / 2 }; });
  await page.mouse.click(scale.x, scale.y);
  await wait(300);
  const mid = await ev(() => ({ t: window.jdcad.animWs.t, z: window.jdcad.vp.animPose ? [...window.jdcad.vp.animPose.values()][0][14] : 0 }));
  check(Math.abs(mid.t - 1) < 0.15 && mid.z > 3 && mid.z < 7, `scrubbing to 1 s shows the plate half way up (${JSON.stringify(mid)})`);
  // Auto Explode all levels, Capture View, Show / Hide
  await ev(() => window.jdcad.animWs.setTime(2));
  await clickSel('.tb-big[data-cmd="anim.explodeAll"]');
  await wait(400);
  await ok('set_view', { view: 'front' });
  check(await ev(() => window.jdcad.workspace === 'animation'), 'set_view keeps ANIMATION');
  await ev(() => window.jdcad.runCommand('anim.view'));
  await page.waitForFunction(() => window.jdcad.command?.id === 'anim.view', null, { timeout: 10000 });
  await ev(() => window.jdcad.command.dlg.okBtn.click());
  await wait(400);
  await ev(() => window.jdcad.runCommand('anim.showHide'));
  await page.waitForFunction(() => window.jdcad.command?.id === 'anim.showHide', null, { timeout: 10000 });
  await ev(() => window.jdcad.command.targets.apply('Plate'));
  await ev(() => window.jdcad.command.dlg.okBtn.click());
  await wait(400);
  sb = await ev(() => window.jdcad.animWs.current());
  check(sb.actions.map((a) => a.kind).join(',') === 'transform,explode,view,visibility', `four actions on the bar (${sb.actions.map((a) => a.kind)})`);
  const lanes = await ev(() => [...document.querySelectorAll('#storyboard .sb-name')].map((e) => e.textContent).filter(Boolean));
  check(lanes.includes('Camera') && lanes.includes('Explode') && lanes.includes('Plate'), `the bar's rows: Camera, Explode, Plate (${lanes})`);
  // drag the move's bar half a second later (one undo step)
  u0 = await undoLen();
  const barBox = await ev(() => { const e = document.querySelector('#storyboard .sb-act.sb-transform'); const r = e.getBoundingClientRect(); const t = document.querySelector('#storyboard .sb-track').getBoundingClientRect(); return { x: r.left + 12, y: r.top + r.height / 2, perSec: t.width / window.jdcad.storyboardPanel.bar }; });
  await page.mouse.move(barBox.x, barBox.y);
  await page.mouse.down();
  await page.mouse.move(barBox.x + barBox.perSec * 0.25, barBox.y, { steps: 3 });
  await page.mouse.move(barBox.x + barBox.perSec * 0.5, barBox.y, { steps: 3 });
  await page.mouse.up();
  await wait(400);
  const moved = await ev(() => window.jdcad.animWs.current().actions.find((a) => a.kind === 'transform').start);
  near(moved, 0.5, 0.11, 'dragging the bar moves the action to 0.5 s');
  check((await undoLen()) === u0 + 1, 'one undo step for the drag');
  // a second storyboard (+), back to the first
  await clickSel('#storyboard .sb-top .btn');
  await wait(300);
  const two = await ev(() => window.jdcad.animWs.data().storyboards.map((s) => s.name));
  check(two.join(',') === 'Storyboard1,Storyboard2', `+ makes Storyboard2 (${two})`);
  await page.locator('#storyboard .sb-tabs button', { hasText: 'Storyboard1' }).click();
  await wait(300);
  check(await ev(() => window.jdcad.animWs.current().name === 'Storyboard1'), 'its tab shows Storyboard1 again');

  // ---------------------------------------------------------------- 6 PUBLISH VIDEO: MP4 and GIF
  await clickSel('.tb-big[data-cmd="anim.publish"]');
  await page.waitForSelector('.modal .mh-title:text("PUBLISH VIDEO")', { timeout: 10000 });
  const srcOpts = await ev(() => [...document.querySelectorAll('.modal select[aria-label="Source"] option')].map((o) => o.textContent));
  check(srcOpts.includes('Storyboard: Storyboard1') && srcOpts.some((s) => /Turntable/.test(s)), `Source: the storyboards and a turntable (${srcOpts})`);
  await page.selectOption('.modal select[aria-label="Size"]', '720p');
  await page.selectOption('.modal select[aria-label="Frame Rate"]', '24');
  const mp4Dl = page.waitForEvent('download', { timeout: 600000 });
  await page.locator('.modal .btn.primary', { hasText: 'Publish' }).click();
  const mp4 = await mp4Dl;
  const mp4Path = path.join(tmp, 'v.mp4');
  await mp4.saveAs(mp4Path);
  const mb = fs.readFileSync(mp4Path);
  check(mb.subarray(4, 8).toString() === 'ftyp' && mb.includes(Buffer.from('avcC')) && mb.includes(Buffer.from('mdat')) && mb.length > 2000, `an MP4 (H.264) of the storyboard (${mb.length} bytes, ${mp4.suggestedFilename()})`);
  await wait(500);
  check(await ev(() => window.jdcad.workspace === 'animation' && window.jdcad.animWs.current().name === 'Storyboard1'), 'the storyboard is put back after');
  await ev(() => window.jdcad.runCommand('anim.publish'));
  await page.waitForSelector('.modal .mh-title:text("PUBLISH VIDEO")', { timeout: 10000 });
  await page.selectOption('.modal select[aria-label="Source"]', 'turntable');
  await page.fill('.modal input[aria-label="Turntable Seconds"]', '1');
  await page.selectOption('.modal select[aria-label="Format"]', 'gif');
  await page.selectOption('.modal select[aria-label="Frame Rate"]', '24');
  const gifDl = page.waitForEvent('download', { timeout: 600000 });
  await page.locator('.modal .btn.primary', { hasText: 'Publish' }).click();
  const gif = await gifDl;
  const gifPath = path.join(tmp, 'v.gif');
  await gif.saveAs(gifPath);
  check(fs.readFileSync(gifPath).subarray(0, 6).toString() === 'GIF89a', `a turntable GIF (${gif.suggestedFilename()})`);

  // ---------------------------------------------------------------- 7 saved and opened again
  const text = await ev(() => window.jdcad.doc.serialize());
  const o = JSON.parse(text);
  check(o.lights?.length === 1 && o.animation?.storyboards?.length === 2 && o.features.some((f) => f.type === 'decal') && Object.keys(o.assets || {}).length >= 1 && o.scene?.dof === true, 'the saved design carries its lights, storyboards, decal and its picture, and Depth of Field');
  await ev(async (t) => { const a = window.jdcad; await a.loadDoc(a.doc.constructor.parse(t)); }, text);
  await wait(1500);
  await settle();
  await page.waitForFunction(() => window.jdcad.decals.shown.length === 1, null, { timeout: 30000 });
  const back = await ev(() => ({ lights: window.jdcad.lights.list().length, boards: window.jdcad.animWs.data().storyboards.length, acts: window.jdcad.animWs.data().storyboards[0].actions.length }));
  check(back.lights === 1 && back.boards === 2 && back.acts === 4, `opened again: the light, the storyboards and the decal (${JSON.stringify(back)})`);

  // ---------------------------------------------------------------- 8 the AI tools
  await ev(() => window.jdcad.setWorkspace('design'));
  await wait(500);
  const al = await ok('scene_light', { action: 'add', kind: 'area', at: [0, 0, 30], aim: [0, 0, 0], width: '2 ft', kelvin: 5000, intensity: 6000 }, 'scene_light add');
  check(al?.added?.kind === 'area' && /2'|24/.test(al?.added?.width || ''), `an area light 2 ft wide (${al?.added?.width})`);
  const bad = await call('scene_light', { action: 'add', kind: 'laser', at: [0, 0, 1] });
  check(!bad.ok && /kind: point, spot, area, directional/.test(bad.error), `a wrong kind is refused in words (${bad.error})`);
  const url = `data:image/png;base64,${png(8, 8).toString('base64')}`;
  const top = await ok('find_geometry', { body: 'Plate', kind: 'face', normal: [0, 0, 1] }, 'the plate\'s top face');
  const topFace = top?.items?.[0];
  const ad = await ok('add_feature', { command: 'decal', inputs: { image: url, faces: { body: 'Plate', face: topFace?.index ?? 0 }, w: '3 in', keepRatio: true, rot: '0 deg' } }, 'add_feature decal');
  check(!!ad, 'a decal by the tool');
  await page.waitForFunction(() => window.jdcad.decals.shown.length === 2, null, { timeout: 30000 }).catch(() => null);
  check((await ev(() => window.jdcad.decals.shown.length)) === 2, 'the tool\'s decal shows');
  const st = await ok('storyboard', { action: 'add_action', kind: 'opacity', targets: ['Plate'], opacity: 0.3, start: 5, duration: 1 }, 'storyboard add_action opacity');
  check(st?.added?.words === 'Fade Plate to 30 %', `the action in words (${st?.added?.words})`);
  const rf = await call('render_to_file', { action: 'start', size: 'custom', width: 32, height: 32, samples: 1, wait: true, wait_seconds: 120 });
  check(rf.ok ? rf.result.render.state === 'done' : /graphics card|WebGPU/.test(rf.error), `render_to_file: done, or no graphics card said in words (${rf.ok ? rf.result.render.state : rf.error})`);
  const sd = await ok('scene_settings', { action: 'set', dof: false, f_stop: 8 }, 'scene_settings dof');
  check(sd?.scene?.dof === false && sd?.scene?.f_stop === 8, 'scene_settings sets depth of field');
  const lst = await ok('render_to_file', { action: 'list' });
  check(Array.isArray(lst?.gallery) && Array.isArray(lst?.queue), 'render_to_file list');
  await ev(() => window.jdcad.setWorkspace('design'));
  await wait(500);

  // ---------------------------------------------------------------- no console errors
  const errs = h.logs.filter((l) => /\[(error|pageerror)\]/.test(l) && !/Failed to load resource|favicon|WebGPU|webgpu|adapter/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow126 stopped: ${e.message}`);
  console.log(e.stack);
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* gone */ }
  await h.close();
}
