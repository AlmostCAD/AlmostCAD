// TAKEOFF workspace (0.14.0): a takeoff rebuilt in 3D item by item over its sheet, and checked as it lands.
//   - the workspace: ribbon tabs, the empty panel, the bar
//   - a takeoff loaded through the takeoff tool (the made-up sample: every problem the checks look for is in it)
//   - Step (→) and Play read it; each settled run of the player is one Undo step; Undo / Redo put the count back
//   - the checks while it reads (nothing still to come is a problem) and when it is all read (the sample's 16)
//   - a click on the duct picks it (the list and the browser follow); Go to Problem flies there and tags it
//   - the sheet: a PDF page under the takeoff, kept with the design (save, open again: there again)
//   - Line Up the Sheet: two points on a sheet put in the wrong place go where they belong
//   - the engine adding what it read (the takeoff tool's add): on the end of the order, built and checked at once
//   - Preferences > Takeoff Standards: a longer flex limit takes the flex check away; a check kind turned off is not run
//   - the panel's X puts it away until the next thing done here (or SETTINGS > DISPLAY > Takeoff Panel)
//   - the takeoff list (CSV, with the UTF-8 mark), Remove Takeoff (undoable), back to DESIGN with the design as it was
//   - no console errors
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { launch } from './harness.mjs';

const require = createRequire(import.meta.url);
const { PDFDocument, rgb, StandardFonts } = require('@cantoo/pdf-lib');

const SAMPLE = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));

/** The sample's sheet: a 36 x 24 page with its duct drawn double-line at 1/8" = 1'-0", plan 0,0 at (72, 72) points. */
async function samplePdf() {
  const doc = await PDFDocument.create();
  const pg = doc.addPage([2592, 1728]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const P = ([x, y]) => [72 + x * 9, 72 + y * 9];
  for (const r of SAMPLE.runs) {
    const w = (r.sizes[0][0] / 12) * 9;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = P(r.pts[i]), b = P(r.pts[i + 1]);
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = (-dy / L) * (w / 2), ny = (dx / L) * (w / 2);
      for (const s of [1, -1]) pg.drawLine({ start: { x: a[0] + s * nx, y: a[1] + s * ny }, end: { x: b[0] + s * nx, y: b[1] + s * ny }, thickness: 0.8, color: rgb(0.1, 0.1, 0.1) });
    }
  }
  pg.drawText('M-101 FIRST FLOOR HVAC PLAN', { x: 1900, y: 100, size: 18, font });
  pg.drawText('SCALE: 1/8" = 1\'-0"', { x: 1900, y: 76, size: 12, font });
  return Buffer.from(await doc.save()).toString('base64');
}

const h = await launch();
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const refused = async (method, params, re, label) => {
  const r = await call(method, params);
  check(!r.ok && re.test(r.error || ''), `${label} (${r.ok ? 'accepted' : r.error})`);
};
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const state = () => ws(() => { const w = window.jdcad.takeoffWs; return { shown: w.shown, total: w.total, count: window.jdcad.doc.data.takeoff?.count ?? null, playing: !!w.player.playing }; });
/** Screen point (page pixels) of a plan point (inches). */
const screenOf = (p) => ws((q) => { const vp = window.jdcad.vp, s = vp.toScreen(q), r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const topView = (cx, cy, r) => ws(({ cx, cy, r }) => {
  const nav = window.jdcad.vp.nav, V = nav.target.constructor;
  nav.setView(new V(0, 0, 1), new V(0, 1, 0), { instant: true, face: true });
  nav.fitSphere(new V(cx, cy, 60), r);
  window.jdcad.vp.requestRender();
}, { cx, cy, r });

try {
  // ---------------------------------------------------------------- the workspace
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(500);
  check(await ws(() => window.jdcad.workspace === 'takeoff' && document.getElementById('app').classList.contains('takeoff-mode')), 'Takeoff opens the TAKEOFF workspace');
  check(JSON.stringify(await texts('.tb-tabs .tb-tab')) === JSON.stringify(['SHEETS', 'BUILD', 'DUCT', 'MODIFY', 'CHECK', 'SETTINGS']), `tabs SHEETS / BUILD / DUCT / MODIFY / CHECK / SETTINGS (${await texts('.tb-tabs .tb-tab')})`);
  check(await ws(() => getComputedStyle(document.getElementById('takeoff-bar')).display === 'flex' && getComputedStyle(document.getElementById('timeline')).display === 'none'), 'its own bar in the timeline\'s row');
  check((await texts('#takeoff-panel .fp-title'))[0] === 'TAKEOFF' && (await texts('#takeoff-panel .btn')).some((t) => t.includes('Open Takeoff')), 'the TAKEOFF panel offers Open Takeoff… when none is open');
  check((await texts('#takeoff-bar .sb-right'))[0]?.includes('No takeoff open'), 'the bar says no takeoff is open');

  // ---------------------------------------------------------------- loading a takeoff
  await refused('takeoff', { action: 'load', takeoff: { hello: 1 } }, /Not a takeoff file/, 'a JSON that is not a takeoff is refused');
  const loaded = await ok('takeoff', { action: 'load', takeoff: SAMPLE, play: false }, 'load the sample takeoff');
  check(loaded?.takeoff?.items === 19 && loaded.takeoff.read === 0, `19 items to read, none read (${loaded?.takeoff?.items}, ${loaded?.takeoff?.read})`);
  check(await ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label === 'Open takeoff' && window.jdcad.doc.dirty), 'opening a takeoff is an Undo step and marks the design changed');
  check((await texts('#takeoff-panel .sp-steps .tree-row .tn')).length === 19, 'the panel lists the 19 items in their reading order');

  // ---------------------------------------------------------------- Step and Play
  await page.mouse.click(800, 500);   // the canvas has the keys
  await page.keyboard.press('ArrowRight');
  await wait(150);
  await page.keyboard.press('ArrowRight');
  await wait(700);
  let st = await state();
  check(st.shown === 2 && st.count === 2, `→ twice reads two items, kept in the design (${st.shown}, ${st.count})`);
  check(await ws(() => window.jdcad.takeoffWs.scene.items.size === 2 && window.jdcad.vp.groups.takeoff.visible), 'two items in the 3D view');
  const mid = await ws(() => window.jdcad.takeoffWs.problems.map((p) => p.text));
  check(!mid.some((t) => /was not built|open end|has no/.test(t)), `nothing still to come is a problem while it reads (${mid.join(' | ')})`);
  // the CHECKS list while it reads: what was found so far, and no check marked passed (most wait for the end)
  await ws(() => { const w = window.jdcad.takeoffWs; w.filter = 'problems'; w.renderPanel(); });
  const checksHead = await texts('#takeoff-panel .dgroup-head');
  const passed = await texts('#takeoff-panel .sp-check:not(.finding) .sp-text');
  check(checksHead.includes('CHECKS') && passed.length === 0, `Problems shows CHECKS, no check passed before everything is built (${passed.join(' | ')})`);
  const segTips = await ws(() => [...document.querySelectorAll('#takeoff-panel .tk-filter button')].map((b) => b.textContent));
  check(segTips[0] === 'All' && /^Problems/.test(segTips[1] || ''), `the list's switch: All / Problems (${segTips.join(' / ')})`);
  await ws(() => { const w = window.jdcad.takeoffWs; w.filter = 'all'; w.renderPanel(); });
  check((await texts('#takeoff-panel .fpanel-foot .btn')).join(' | ') === 'Play | Step | Go to Problem', `the run row: Play, Step, Go to Problem (${(await texts('#takeoff-panel .fpanel-foot .btn')).join(' | ')})`);
  await ws(() => window.jdcad.takeoffWs.setSpeed(16));
  await page.keyboard.press(' ');
  await wait(400);
  check((await state()).playing && (await texts('#takeoff-panel .fp-title'))[0] === 'TAKEOFF · READING', 'Space plays it (the panel says READING)');
  check(await ws(() => !!document.querySelector('#overlay .tk-tag.now')), 'a tag on the item being read');
  await page.waitForFunction(() => !window.jdcad.takeoffWs.player.playing, null, { timeout: 10000 });
  await wait(300);
  st = await state();
  check(st.shown === 19 && st.count === 19, `it plays to the end: 19 read (${st.shown}, ${st.count})`);
  const labels = await ws(() => window.jdcad.doc.history.undoStack.map((u) => u.label));
  check(labels.slice(-3).join(' | ') === 'Read 1 item | Read 1 item | Build all', `one Undo step per step and one for the run (${labels.slice(-3).join(' | ')})`);
  await page.keyboard.press('Control+z');
  await wait(400);
  st = await state();
  check(st.shown === 2 && st.count === 2 && !st.playing, `Ctrl+Z puts it back to two read (${st.shown})`);
  await page.keyboard.press('Control+y');
  await wait(400);
  check((await state()).shown === 19, 'Ctrl+Y reads them all again');

  // ---------------------------------------------------------------- the checks when it is all read
  const keys = await ws(() => window.jdcad.takeoffWs.problems.map((p) => `${p.sev} ${p.key}`));
  check(keys.length === 17 && keys.filter((k) => k.startsWith('error')).length === 7 && keys.filter((k) => k.startsWith('warn')).length === 8, `the sample's 17 problems: 7 errors, 8 to check, 2 notes (the main's duct sizing note since 0.47.0) (${keys.length})`);
  for (const k of ['error clash:run:IN-1|run:RA-M', 'error ceil:run:RB-1', 'error struct:run:X-1', 'error open:X-1:end', 'warn boxcfm:VAV-2', 'warn neck:G1', 'warn flex:D3', 'warn sched:VAV-9']) check(keys.includes(k), `found: ${k}`);
  check((await texts('#takeoff-bar .sb-right'))[0] === '19 of 19 items · 7 problems · 8 to check', `the bar counts them (${(await texts('#takeoff-bar .sb-right'))[0]})`);
  check(await ws(() => window.jdcad.takeoffWs.scene.marks.children.length === 15), 'a ring on each error and check');
  check(await ws(() => { const it = window.jdcad.takeoffWs.scene.items.get('run:X-1'); return it.state === 'error'; }), 'an item with a problem is tinted (X-1)');
  const browser = await texts('#browser .tree-row .tn');
  check(browser.includes('Supply (SA)') && browser.includes('Return (RA)') && browser.includes('Problems'), 'the browser: the systems and the problems');

  // ---------------------------------------------------------------- picking on the canvas, Go to Problem
  await topView(300, 650, 26 * 12);
  await wait(400);
  const sp = await screenOf([200, 600, 126]);
  await page.mouse.click(sp.x, sp.y);
  await wait(300);
  check(await ws(() => window.jdcad.takeoffWs.sel === 'run:SA-M'), 'a click on the supply main picks SA-M');
  check((await texts('#takeoff-panel .dgroup .sl-hint')).some((t) => t.startsWith('SA-M · ')) && (await texts('#browser .tree-row.selected .tn')).includes('SA-M'), 'the panel (under the list) and the browser show it picked');
  // 0.23.0: a click picks the fitting under it (MODIFY), lit on its own; the list and browser show its item
  check(await ws(() => { const it = window.jdcad.takeoffWs.scene.items.get('run:SA-M'); return it.state === 'sel' || /\dsel/.test(it.sig); }), 'it is lit as picked (the fitting clicked)');
  await page.keyboard.press('Escape');
  await wait(200);
  check(await ws(() => window.jdcad.takeoffWs.sel === null), 'Esc lets go');
  const d0 = await ws(() => window.jdcad.vp.nav.target.toArray());
  await ws(() => window.jdcad.runCommand('takeoff.next'));
  await wait(400);
  const pp = await ws(() => { const w = window.jdcad.takeoffWs; return { picked: w.pickedProblem, filter: w.filter, tag: !!document.querySelector('#overlay .tk-tag.picked'), t: window.jdcad.vp.nav.target.toArray() }; });
  check(pp.picked === 'fed:D5' && pp.filter === 'problems' && pp.tag, `Next Problem goes to the first one, tagged (${pp.picked})`);
  check(Math.hypot(pp.t[0] - d0[0], pp.t[1] - d0[1]) > 100, 'and the view goes there');
  check((await texts('#takeoff-panel .sp-check.sel')).length === 1, 'the problems list shows it picked');
  check((await texts('#takeoff-panel .dgroup .sl-hint')).some((t) => /No branch or flex goes to it/.test(t)), 'its detail under the list');
  // a second click on the picked row lets go of it (its ring and tag too)
  await ws(() => document.querySelector('#takeoff-panel .sp-check.sel').click());
  await wait(300);
  check(await ws(() => window.jdcad.takeoffWs.pickedProblem === null && !document.querySelector('#overlay .tk-tag.picked')), 'a second click on it lets go');
  // the panel's X puts it away; the next thing done here brings it back
  await ws(() => document.querySelector('#takeoff-panel .fp-btn[title="Close"]').click());
  await wait(200);
  check(await ws(() => document.getElementById('takeoff-panel').style.display === 'none'), 'X puts the panel away');
  await ws(() => window.jdcad.runCommand('takeoff.next'));
  await wait(300);
  check(await ws(() => document.getElementById('takeoff-panel').style.display !== 'none'), 'Next Problem brings it back');
  await ws(() => window.jdcad.runCommand('takeoff.panel'));
  await wait(200);
  check(await ws(() => document.getElementById('takeoff-panel').style.display === 'none'), 'Takeoff Panel (SETTINGS > DISPLAY) puts it away');
  await ws(() => window.jdcad.runCommand('takeoff.panel'));
  await wait(200);
  check(await ws(() => document.getElementById('takeoff-panel').style.display !== 'none'), 'and shows it again');

  // ---------------------------------------------------------------- the sheet
  const pdf = await samplePdf();
  const sheet = await ws(async (b64) => {
    const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    // put it in the wrong place on purpose: Line Up the Sheet puts it right
    return window.jdcad.takeoffWs.openSheet(u, { file: 'M-101.pdf', page: 1, ptPerFt: 9, originPt: [100, 72] });
  }, pdf);
  await page.waitForFunction(() => window.jdcad.takeoffWs.sheet.loaded, null, { timeout: 20000 });
  check(sheet?.asset && sheet.ptPerFt === 9, 'the sheet opens (one page kept with the design)');
  check(await ws(() => !!window.jdcad.doc.asset(window.jdcad.doc.data.takeoff.sheet.asset) && window.jdcad.doc.history.undoStack.at(-1).label === 'Open sheet'), 'its page is kept as the design\'s asset; Open sheet is an Undo step');
  check((await texts('#browser .tree-row .tn')).includes('M-101'), 'the browser lists the sheet');
  // Line Up the Sheet: the riser and the main's end, drawn 28 pt off, go where they belong
  await topView(300, 600, 30 * 12);
  await wait(500);
  await ws(() => window.jdcad.runCommand('takeoff.lineUp'));
  await wait(200);
  check(await ws(() => !!window.jdcad.takeoffWs.lining && /^Click a point on the sheet/.test(window.jdcad.ui.hint.textContent.trim())), 'Line Up the Sheet asks for the first point');
  const off = (28 / 9) * 12;
  for (const p of [[120 - off, 600, 0], [120, 600, 126], [480 - off, 600, 0], [480, 600, 126]]) {
    const s = await screenOf(p);
    await page.mouse.click(s.x, s.y);
    await wait(150);
  }
  await page.waitForFunction(() => !window.jdcad.takeoffWs.lining, null, { timeout: 5000 });
  const cal = await ws(() => window.jdcad.doc.data.takeoff.sheet);
  near(cal.originPt[0], 72, 1.5, 'lined up: the plan origin is where it was drawn, x');
  near(cal.originPt[1], 72, 1.5, 'and y');
  near(cal.ptPerFt, 9, 0.05, 'the scale stays 1/8" = 1\'-0"');
  near(cal.rotationDeg, 0, 0.3, 'not turned');
  check(await ws(() => window.jdcad.doc.history.undoStack.at(-1).label === 'Line up the sheet'), 'lining up is an Undo step');

  // ---------------------------------------------------------------- the design keeps the takeoff and its sheet
  const reopened = await ws(async () => {
    const app = window.jdcad;
    const text = app.doc.serialize();
    const o = JSON.parse(text);
    const DocClass = app.doc.constructor;
    const d = DocClass.parse(text);
    await app.loadDoc(d, { fit: false });
    await new Promise((r) => setTimeout(r, 300));
    return { assets: Object.keys(o.assets || {}).length, count: app.doc.data.takeoff?.count, shown: app.takeoffWs.shown, sheet: app.doc.data.takeoff?.sheet?.name, read: !!app.takeoffWs.engineRead()?.runs?.length };
  });
  await page.waitForFunction(() => window.jdcad.takeoffWs.sheet.loaded, null, { timeout: 20000 });
  // (0.31.1: two assets - the sheet and what the engine read, kept for CHECK > Engine Corrections)
  check(reopened.assets === 2 && reopened.read && reopened.count === 19 && reopened.shown === 19 && reopened.sheet === 'M-101', `saved and opened again: the takeoff, what was read and the sheet are there (${JSON.stringify(reopened)})`);

  // ---------------------------------------------------------------- the engine adds what it read
  const add = await ok('takeoff', { action: 'add', part: { terminals: [{ tag: 'D6', type: 'B', sys: 'SA', cfm: 200, xy: [26, 76], vav: 'VAV-1', neck: 8, feed: { run: 'V1', tap: [26, 80], path: [[26, 79]] } }] } }, 'the engine adds a diffuser');
  check(add?.added?.join() === 'terminal:D6' && add.takeoff.items === 20 && add.takeoff.read === 20, 'it goes on the end and is built at once');
  check(add?.new_problems?.some((p) => /VAV-1: diffusers add up to 950 cfm, the box is 750 cfm/.test(p.text)), 'and is checked: VAV-1 is now over');
  check(await ws(() => window.jdcad.takeoffWs.scene.items.has('terminal:D6')), 'D6 is in the 3D view');
  await page.keyboard.press('Control+z');
  await wait(400);
  check(await ws(() => window.jdcad.takeoffWs.total === 19 && !window.jdcad.takeoffWs.scene.items.has('terminal:D6')), 'Undo takes it out again');

  // ---------------------------------------------------------------- Preferences > Takeoff Standards
  await ws(() => window.jdcad.vp.showGrid = false);
  await ws(() => { window.jdcad.runCommand('takeoff.standards'); });
  await wait(500);
  check((await texts('.prefs-nav .on'))[0] === 'Takeoff Standards', 'Takeoff Standards… opens Preferences at its page');
  const clashBox = await ws(() => {
    const row = [...document.querySelectorAll('.prefs-page .drow')].find((r) => r.querySelector('label')?.textContent.startsWith('Overlap that is a crash'));
    const i = row.querySelector('input');
    i.value = '1 1/2';
    i.dispatchEvent(new Event('input'));
    const bad = i.classList.contains('bad');
    i.value = '';
    i.dispatchEvent(new Event('input'));
    return { bad, placeholder: i.placeholder };
  });
  check(!clashBox.bad && /^2" \(standard\)$/.test(clashBox.placeholder), `lengths are typed the usual way (1 1/2 reads; the standard shows ${clashBox.placeholder})`);
  await ws(() => {
    const row = [...document.querySelectorAll('.prefs-page .drow')].find((r) => r.querySelector('label')?.textContent.startsWith('Longest flex'));
    const i = row.querySelector('input');
    i.value = '12';
    i.dispatchEvent(new Event('input'));
    const box = [...document.querySelectorAll('.prefs-page label.chk')].find((l) => l.textContent.startsWith('Counts vs schedules')).querySelector('input');
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent === 'OK').click();
  });
  await wait(600);
  const after = await ws(() => window.jdcad.takeoffWs.problems.map((p) => p.key));
  check(!after.includes('flex:D3'), 'a 12 ft flex limit takes D3\'s flex check away');
  check(!after.some((k) => /^(sched|schedcfm|neck|notype|room):/.test(k)), 'Counts vs the schedules turned off: none of its findings');
  check(after.includes('clash:run:IN-1|run:RA-M'), 'the other checks still run');
  check(await ws(() => window.jdcad.prefs.takeoff?.std?.flexMaxFt?.value === 12), 'a bare number in the flex box is feet (12 ft)');
  check(await ws(() => window.jdcad.vp.showGrid === false), 'OK in Preferences leaves the ground grid away in TAKEOFF');
  await ws(() => { window.jdcad.prefs.takeoff = {}; window.jdcad.emit('prefs'); });
  await wait(300);
  check((await ws(() => window.jdcad.takeoffWs.problems.length)) === 17, 'back to the standards: the 17 again');

  // ---------------------------------------------------------------- the takeoff list
  const csv = await ws(() => window.jdcad.takeoffWs.csvText());
  check(csv.startsWith('Takeoff: Sample Building - 1st Floor (S-100)\r\n') && csv.includes('Item,What,System,Size,Length,CFM,Problems') && csv.includes('Group,Item,Size,Qty,Unit'), 'the takeoff list: the items, then the totals');
  check(csv.includes('Units,Rooftop unit,RTU-1,1,ea') && csv.includes('VAV boxes,VAV box,"10"" inlet",1,ea'), 'with the units and the boxes');
  await refused('takeoff', { action: 'csv' }, /path/, 'the takeoff tool needs a path to write the list');
  const dl = page.waitForEvent('download', { timeout: 10000 });
  await ws(() => { window.jdcad.runCommand('takeoff.csv'); });
  const file = await dl.catch(() => null);
  const csvFile = file ? await fs.promises.readFile(await file.path(), 'utf8') : '';
  check(file?.suggestedFilename() === 'Sample Building - 1st Floor takeoff list.csv' && csvFile.charCodeAt(0) === 0xFEFF && csvFile.includes('Group,Item,Size,Qty,Unit'), `Export Takeoff List: a CSV for Excel, with the UTF-8 mark (${file?.suggestedFilename()})`);
  await wait(200);
  check((await texts('.toast')).some((t) => /^Takeoff list saved: /.test(t)), 'the toast says where it went');
  const probs = await ok('takeoff', { action: 'problems' }, 'the problems through the takeoff tool');
  const sev = [...new Set((probs?.problems || []).map((p) => p.severity))].sort().join(',');
  check(sev === 'error,note,warning', `in the project's severity words (${sev})`);
  const st2 = await ok('takeoff', { action: 'state' }, 'the state through the takeoff tool');
  check(st2?.problems?.errors === 7 && st2.problems.warnings === 8 && st2.problems.notes === 2, `the tally: errors, warnings, notes (${JSON.stringify(st2?.problems)})`);

  // ---------------------------------------------------------------- Remove Takeoff, back to DESIGN
  await ws(() => { window.jdcad.runCommand('takeoff.remove'); });
  await wait(300);
  await ws(() => [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent === 'Remove Takeoff').click());
  await wait(400);
  check(await ws(() => !window.jdcad.doc.data.takeoff && window.jdcad.takeoffWs.scene.items.size === 0 && !window.jdcad.takeoffWs.sheet.loaded), 'Remove Takeoff takes the takeoff and its sheet out');
  check(await ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label === 'Remove takeoff'), 'as one Undo step');
  await page.keyboard.press('Control+z');
  await wait(500);
  await page.waitForFunction(() => window.jdcad.takeoffWs.sheet.loaded, null, { timeout: 20000 });
  check(await ws(() => window.jdcad.doc.data.takeoff?.count === 19 && window.jdcad.takeoffWs.scene.items.size === 19), 'Undo brings them back');
  await ws(() => window.jdcad.setWorkspace('design'));
  await wait(400);
  check(await ws(() => !document.getElementById('app').classList.contains('takeoff-mode') && !window.jdcad.vp.groups.takeoff.visible && window.jdcad.vp.groups.bodies.visible && getComputedStyle(document.getElementById('timeline')).display !== 'none'), 'back to DESIGN: the takeoff put away, the design and its timeline back');
  check(!(await ws(() => document.querySelector('#takeoff-panel').style.display !== 'none')), 'the TAKEOFF panel is put away too');
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(400);
  check(await ws(() => window.jdcad.takeoffWs.scene.items.size === 19 && window.jdcad.vp.groups.takeoff.visible), 'and TAKEOFF again shows it as it was');
  await h.shot('flow24-takeoff');

  check(!h.logs.length, `no console errors${h.logs.length ? `: ${h.logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack || e}`);
  process.exitCode = 1;
} finally {
  await h.close();
}
