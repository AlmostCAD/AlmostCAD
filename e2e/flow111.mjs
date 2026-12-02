// BUILDING part 6 (0.106.0): the architect's sheet under a level's plan, as a user lays one (made-up data only: the synthetic
// sample set test/fixtures/jdtakeoff/sample-set.pdf):
//   New Building, SHEET group (off with no sheet), Open Sheet… on Level 1 (its page pictures, page 2), Show, Line Up with two clicks
//   (and the question for a far scale, Esc), Sheet Settings… (Opacity live, OK one undo step, Cancel puts it back), two walls drawn
//   with their ends on the sheet's lines (the Wall tool's "sheet line" snap), Level 2 (no sheet there), save and reopen, undo.
//   JDCAD_SHOTS=<folder>: a picture of each new screen (E2E_THEME=light for light).
import path from 'node:path';
import fs from 'node:fs';
import { launch } from './harness.mjs';

const SET = path.resolve('test/fixtures/jdtakeoff/sample-set.pdf');
const h = await launch();
const { page, check } = h;
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const tag = process.env.E2E_THEME === 'light' ? '-light' : '';
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}${tag}.png`), timeout: 120000 }); };
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const steps = () => ev(() => window.jdcad.doc.history.undoStack.length);
const undoTop = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
await page.evaluate(() => {
  window.__toasts = [];
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('toast')) window.__toasts.push(n.textContent); }).observe(document, { childList: true, subtree: true });
  window.__errs = [];
  window.addEventListener('error', (e) => window.__errs.push(String(e.message)));
});
const toasts = () => ev(() => window.__toasts.slice());
const hint = () => ev(() => document.getElementById('hint')?.textContent || '');
const px = (x, y) => ev(([x, y]) => { const w = window.jdcad.buildingWs; const m = w.vp.toScreen([x, y, w.tools.z]); const r = w.vp.dom.getBoundingClientRect(); return { x: r.left + m.x, y: r.top + m.y }; }, [x, y]);
const clickAt = async (x, y) => { const p = await px(x, y); await page.mouse.move(p.x, p.y); await wait(120); await page.mouse.down(); await page.mouse.up(); await wait(200); };
const moveTo = async (x, y) => { const p = await px(x, y); await page.mouse.move(p.x, p.y); await wait(250); };
const cmd = (id) => ev((id) => { window.jdcad.runCommand(id); }, id);
const key = async (k) => { await page.keyboard.press(k); await wait(150); };
const busy = async () => { await ev(() => window.jdcad.buildingWs.settled()); await wait(150); };
const tab = async (label) => { await ev((l) => { const t = [...document.querySelectorAll('.tb-tabs > *')].find((x) => x.textContent.trim() === l); t?.click(); }, label); await wait(250); };
const ribbon = () => ev(() => ({ groups: [...document.querySelectorAll('.tb-group-label')].map((g) => g.textContent.trim()), big: Object.fromEntries([...document.querySelectorAll('.tb-big')].map((b) => [b.dataset.cmd || b.getAttribute('data-cmd') || '', b.disabled])), labels: Object.fromEntries([...document.querySelectorAll('.tb-big')].map((b) => [b.dataset.cmd || '', window.jdcad.cmds.get(b.dataset.cmd)?.label])) }));
const rec = () => ev(() => { const w = window.jdcad.buildingWs; const r = w.sheets.record(); return r ? JSON.parse(JSON.stringify(r)) : null; });
const sheetsData = () => ev(() => JSON.parse(JSON.stringify(window.jdcad.doc.data.building?.sheets || null)));
const under = () => ev(() => { const S = window.jdcad.buildingWs.sheets; const u = S.under; return u ? { drawn: u.drawn, visible: !!u.underlay.mesh?.visible, opacity: u.underlay.opacity, z: u.underlay.group.position.z, transparent: !!u.underlay.mesh?.material.transparent } : null; });
const drawn = async () => { await page.waitForFunction(() => window.jdcad.buildingWs.sheets.under?.drawn && window.jdcad.buildingWs.sheets.under.underlay.mesh?.visible, null, { timeout: 60000 }); await wait(300); };
const linesReady = async () => { await page.waitForFunction(() => { const S = window.jdcad.buildingWs.sheets; const r = S.record(); return !!(r && S.under?.drawn && S.under.snapIndex(r)); }, null, { timeout: 60000 }); };
const dialog = () => ev(() => { const d = document.querySelector('.cmd-dialog'); if (!d) return null; return { title: d.querySelector('.fp-title')?.textContent, labels: [...d.querySelectorAll('.drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector('label')?.textContent).filter(Boolean), buttons: [...d.querySelectorAll('.drow .btn')].map((b) => b.textContent), box: d.querySelector('.ap-slider .inp')?.value, show: d.querySelector('.drow input[type=checkbox]')?.checked }; });
const k = (r) => r.ptPerFt / 12;   // page points per plan inch
const ptOf = (r, [x, y]) => [r.originPt[0] + k(r) * x, r.originPt[1] + k(r) * y];   // a plan point's place on the page (no turn)
const planOf = (r, p) => [(p[0] - r.originPt[0]) / k(r), (p[1] - r.originPt[1]) / k(r)];
const walls = () => ev(() => { const w = window.jdcad.buildingWs, O = w.tools.O; return Object.values(window.jdcad.buildingLive.live.head.elements).filter((e) => e.kind === 'wall').map((e) => ({ id: e.id, a: [e.start.x / 25.4 - O[0], e.start.y / 25.4 - O[1]], b: [e.end.x / 25.4 - O[0], e.end.y / 25.4 - O[1]] })); });
const near2 = (a, b, tol = 0.1) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

try {
  await ev(() => window.jdcad.setWorkspace('building'));
  await wait(400);
  await cmd('building.new');
  await busy();
  await wait(500);
  await tab('DRAW');
  let r = await ribbon();
  const sheetBtns = ['building.openSheet', 'building.lineUp', 'building.sheetShow', 'building.sheetSettings'];
  check(r.groups.includes('SHEET'), 'the DRAW tab has a SHEET group');
  check(sheetBtns.every((b) => b in r.big), `SHEET has Open Sheet…, Line Up, Show and Sheet Settings… (${sheetBtns.filter((b) => b in r.big)})`);
  check(r.labels['building.lineUp'] === 'Line Up the Sheet' && r.labels['building.sheetShow'] === 'Show' && r.labels['building.sheetSettings'] === 'Sheet Settings…', `their words are Line Up the Sheet, Show, Sheet Settings… (${r.labels['building.lineUp']}, ${r.labels['building.sheetShow']}, ${r.labels['building.sheetSettings']})`);
  check(r.big['building.openSheet'] === false && r.big['building.lineUp'] === true && r.big['building.sheetShow'] === true && r.big['building.sheetSettings'] === true, 'with no sheet only Open Sheet… is on');
  await shot('01-sheet-group-empty');
  check((await ev(() => window.jdcad.buildingWs.sheet)) === null, 'the level has no sheet');

  // ------------------------------------------------------------ Open Sheet…
  const s0 = await steps();
  const fc = page.waitForEvent('filechooser', { timeout: 10000 });
  await cmd('building.openSheet');
  await (await fc).setFiles(SET);
  await page.waitForSelector('.modal .tk-dlg', { timeout: 30000 });
  await wait(500);
  let d = await ev(() => ({ title: document.querySelector('.modal .mh-title')?.textContent, cards: document.querySelectorAll('.tk-pages .tk-page').length, picked: [...document.querySelectorAll('.tk-page.picked')].map((e) => +e.dataset.page), openOff: document.querySelector('.modal-foot .btn.primary')?.disabled, hint: document.querySelector('.tk-dlg .sl-hint')?.textContent, rows: [...document.querySelectorAll('.tk-dlg .drow > label')].map((l) => l.textContent) }));
  check(d.title === 'OPEN SHEET' && d.cards === 3 && d.picked.length === 0 && d.openOff === true, `OPEN SHEET shows the set's 3 pages, none picked, Open off (${JSON.stringify(d)})`);
  check(/this level's plan/.test(d.hint) && /SHEET > Line Up the Sheet/.test(d.hint) && !/takeoff/i.test(d.hint), `its hint is BUILDING's own words (${d.hint})`);
  await page.waitForFunction(() => document.querySelectorAll('.tk-page[data-drawn]').length === 3, null, { timeout: 30000 });
  await shot('02-open-sheet-dialog');
  await ev(() => document.querySelector('.tk-page[data-page="2"]').click());
  await wait(200);
  await ev(() => [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent === 'Open').click());
  await drawn();
  let R = await rec();
  check(R && R.srcPage === 2 && R.srcCount === 3 && R.name === 'sample-set p2' && R.file === 'sample-set.pdf' && R.ptPerFt === 9 && R.opacity === 0.6, `page 2 of the set is Level 1's sheet at 1/8" and 60 % (${JSON.stringify({ ...R, asset: '…' })})`);
  check((await steps()) === s0 + 1 && (await undoTop()) === 'Open sheet', `one undo step, Open sheet (${await undoTop()})`);
  const sh = await sheetsData();
  const lvl1 = await ev(() => window.jdcad.buildingLive.view().levels[0].id);
  check(sh && Object.keys(sh).join() === lvl1, `kept in the design on its level (building.sheets.${lvl1})`);
  check(await ev((a) => !!window.jdcad.doc.asset(a) && !!window.jdcad.doc.usedAssets()[a], R.asset), 'its one-page PDF is a document asset the saved file carries');
  let u = await under();
  check(u.drawn && u.visible && Math.abs(u.opacity - 0.6) < 1e-9 && u.transparent, `the plane is drawn, shown, 60 % see-through (${JSON.stringify(u)})`);
  const z = await ev(() => { const w = window.jdcad.buildingWs; return { z: w.sheets.under.underlay.group.position.z, cut: w.levelInfo().z + w.cutMm / 25.4 }; });
  check(z.z < z.cut && z.cut - z.z < 1, `it lies just under the plan's cut, under the poche and lines (${z.z.toFixed(2)} of ${z.cut.toFixed(2)})`);
  await tab('DRAW');
  r = await ribbon();
  check(sheetBtns.every((b) => r.big[b] === false), 'with a sheet the four SHEET buttons are on');
  await shot('03-sheet-under-plan');

  // ------------------------------------------------------------ Show
  const s1 = await steps();
  await cmd('building.sheetShow');
  await wait(300);
  u = await under();
  check(!u.visible && (await steps()) === s1, 'Show off: the sheet goes, no undo step');
  await cmd('building.sheetShow');
  await wait(400);
  await drawn();
  u = await under();
  check(u.visible && (await steps()) === s1, 'Show on: it is back, still no undo step');
  const eye = await ev(() => { const rows = [...document.querySelectorAll('.tree-row')]; return rows.map((x) => x.textContent.trim()).filter((t) => /Sheets|sample-set/.test(t)); });
  check(eye.some((t) => /Sheets/.test(t)) && eye.some((t) => /Level 1: sample-set/.test(t) && /1\/8" = 1'-0"/.test(t)) && !eye.some((t) => /^Sheets\s*\d/.test(t)), `the browser has a Sheets folder with the sheet's row (the level in it, the scale short) (${JSON.stringify(eye)})`);

  // ------------------------------------------------------------ Line Up
  await linesReady();
  R = await rec();
  const lines0 = await ev(() => { const S = window.jdcad.buildingWs.sheets; const idx = S.under.snapIndex(S.record()); return idx.lines.map((l) => [l.a, l.b]); });
  // office 101's bottom left corner and the conference room's bottom right: a long line's ends on the sheet, as it lies now
  const near = (pt) => lines0.flat().reduce((b, p) => (Math.hypot(p[0] - pt[0], p[1] - pt[1]) < Math.hypot(b[0] - pt[0], b[1] - pt[1]) ? p : b));
  const C1 = near([-1232, 117]), C2 = near([501, 117]);
  check(near2(C1, [-1232, 117], 2) && near2(C2, [501, 117], 2), `the room corners are found on the sheet (${C1.map(Math.round)}, ${C2.map(Math.round)})`);
  const s2 = await steps();
  await cmd('building.lineUp');
  await wait(300);
  check((await ev(() => window.jdcad.buildingWs.tools.running)) === 'lineUp', 'Line Up starts its tool');
  let hn = await hint();
  check(hn === 'Click a point on the sheet: a wall corner, a grid line crossing', `the first hint (${hn})`);
  await shot('04-line-up-first-point');
  await moveTo(C1[0] + 1.5, C1[1] + 1);
  hn = await hint();
  check(/^Click a point on the sheet: a wall corner/.test(hn) && (hn.match(/:/g) || []).length === 1, `at a sheet corner the hint is the pick's own, one colon (${hn})`);
  await shot('05-line-up-on-the-sheet-line');
  await clickAt(C1[0], C1[1]);
  hn = await hint();
  check(hn === 'Click where that point belongs on the plan', `after the first click: ${hn}`);
  await moveTo(0, 0);
  const T1 = await ev(() => window.jdcad.buildingWs.tools.tool.cur.p.slice());
  await clickAt(0, 0);
  hn = await hint();
  check(/click a second point on the sheet, away from the first$/i.test(hn), `after the second click: ${hn}`);
  await clickAt(C2[0], C2[1]);
  hn = await hint();
  check(/click where the second point belongs$/i.test(hn), `after the third click: ${hn}`);
  await moveTo(1800, 0);
  const T2 = await ev(() => window.jdcad.buildingWs.tools.tool.cur.p.slice());
  await shot('06-line-up-last-point');
  await clickAt(1800, 0);
  await wait(500);
  await busy();
  await drawn();
  const R2 = await rec();
  const want = (Math.hypot(C2[0] - C1[0], C2[1] - C1[1]) / Math.hypot(T2[0] - T1[0], T2[1] - T1[1])) * 9;
  check(Math.abs(R2.ptPerFt - want) < 0.01 && R2.rotationDeg === 0, `the sheet scales to the two clicks (${R2.ptPerFt.toFixed(3)} pt per foot, wanted ${want.toFixed(3)}; turn ${R2.rotationDeg})`);
  const back1 = planOf(R2, ptOf(R, C1)), back2 = planOf(R2, ptOf(R, C2));
  check(near2(back1, T1, 0.5) && near2(back2, T2, 0.5), `the picked corners lie where they were told to (${back1.map((v) => v.toFixed(2))} and ${back2.map((v) => v.toFixed(2))} for ${T1} and ${T2})`);
  check((await steps()) === s2 + 1 && (await undoTop()) === 'Line up the sheet', `one undo step, Line up the sheet (${await undoTop()})`);
  check((await toasts()).some((t) => /^The sheet is lined up: 8\.\d\d pt per foot/.test(t)), 'the toast says how it was lined up');
  check((await ev(() => window.jdcad.buildingWs.tools.running)) === null && (await hint()) === '', 'the tool is done and the hint is gone');
  await shot('07-lined-up');

  // a far scale asks first; Cancel leaves it; Esc cancels in words
  await cmd('building.lineUp');
  await wait(200);
  await clickAt(0, 0);
  await clickAt(0, 0);
  await clickAt(1200, 0);
  const sFar = (await rec()).originPt.join();
  await clickAt(300, 0);
  await wait(400);
  const ask1 = await ev(() => { const m = document.querySelector('.modal'); return m ? { title: m.querySelector('.mh-title')?.textContent, text: m.textContent, btns: [...m.querySelectorAll('.modal-foot button')].map((b) => b.textContent) } : null; });
  check(ask1 && ask1.title === 'Line up the sheet' && /This makes the sheet/.test(ask1.text) && ask1.btns.join('|') === 'Line Up|Cancel', `a far scale asks first, as TAKEOFF does (${JSON.stringify(ask1)})`);
  await shot('08-line-up-ask');
  await ev(() => [...document.querySelectorAll('.modal .modal-foot button')].find((b) => b.textContent === 'Cancel').click());
  await wait(300);
  check((await rec()).originPt.join() === sFar && (await toasts()).includes('The sheet stays where it was') && (await steps()) === s2 + 1, 'Cancel: the sheet stays where it was, no undo step');
  check(!(await toasts()).includes('Line up cancelled'), 'one answer for one action: Cancel says only that the sheet stays');
  await cmd('building.lineUp');
  await wait(200);
  await clickAt(0, 0);
  await key('Escape');
  check((await toasts()).includes('Line up cancelled') && (await ev(() => window.jdcad.buildingWs.tools.running)) === null && (await steps()) === s2 + 1, 'Esc: "Line up cancelled", nothing changed');
  await wait(3200);

  // ------------------------------------------------------------ Sheet Settings…
  const s3 = await steps();
  await cmd('building.sheetSettings');
  await wait(400);
  let g = await dialog();
  check(g && g.title === 'SHEET' && g.labels.join() === 'Page,Show,Opacity' && g.buttons.join() === 'Change' && g.box === '60' && g.show === true, `SHEET: Page with Change, Show, Opacity at 60 (${JSON.stringify(g)})`);
  check(await ev(() => document.querySelector('.cmd-dialog .ap-slider .drange') !== null && document.querySelector('.cmd-dialog .tk-file')?.textContent === 'sample-set p2'), 'the Opacity row is the shared slider row, Page names the sheet');
  await shot('09-sheet-settings');
  await ev(() => { const r = document.querySelector('.cmd-dialog .drange'); r.value = '1'; r.dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(300);
  u = await under();
  check(Math.abs(u.opacity - 1) < 1e-9 && !u.transparent && (await rec()).opacity === 0.6 && (await steps()) === s3, 'the slider shows live (100 %: the paper whole) and keeps nothing yet');
  check((await dialog()).box === '100', 'the box follows the slider (a bare percent)');
  await shot('10-sheet-100');
  await ev(() => { const r = document.querySelector('.cmd-dialog .drange'); r.value = '0.3'; r.dispatchEvent(new Event('input', { bubbles: true })); });
  await ev(() => document.querySelector('.cmd-dialog .fpanel-foot .btn:not(.primary)').click());
  await wait(300);
  u = await under();
  check(Math.abs(u.opacity - 0.6) < 1e-9 && (await rec()).opacity === 0.6 && (await steps()) === s3 && !(await dialog()), 'Cancel puts the opacity back');
  await cmd('building.sheetSettings');
  await wait(300);
  await ev(() => { const b = document.querySelector('.cmd-dialog .ap-slider .inp'); b.value = '40'; b.dispatchEvent(new Event('change', { bubbles: true })); });
  await wait(200);
  u = await under();
  check(Math.abs(u.opacity - 0.4) < 1e-9, 'a percent typed in the box works too');
  await ev(() => document.querySelector('.cmd-dialog .fpanel-foot .btn.primary').click());
  await wait(400);
  check((await rec()).opacity === 0.4 && (await steps()) === s3 + 1 && (await undoTop()) === 'Sheet opacity', `OK keeps it: one undo step, Sheet opacity (${await undoTop()})`);
  // Show in the dialog is live and is no undo step
  await cmd('building.sheetSettings');
  await wait(300);
  await ev(() => document.querySelector('.cmd-dialog .drow input[type=checkbox]').click());
  await wait(300);
  u = await under();
  check(!u.visible, 'Show unticked in the dialog puts the sheet away');
  await ev(() => document.querySelector('.cmd-dialog .fpanel-foot .btn:not(.primary)').click());
  await wait(400);
  await drawn();
  check((await under()).visible && (await steps()) === s3 + 1, 'Cancel brings it back; Show was no undo step');
  await cmd('building.sheetSettings');
  await wait(300);
  await ev(() => { const r = document.querySelector('.cmd-dialog .drange'); r.value = '0.6'; r.dispatchEvent(new Event('input', { bubbles: true })); });
  await ev(() => document.querySelector('.cmd-dialog .fpanel-foot .btn.primary').click());
  await wait(400);
  check((await rec()).opacity === 0.6, 'back to 60 %');

  // ------------------------------------------------------------ walls over the sheet
  await linesReady();
  const R3 = await rec();
  // office 101's bottom wall and the next one up, from the sheet's lines (the rectangle's corners, as they lie now)
  const A = planOf(R3, ptOf(R, C1)), Bp = planOf(R3, ptOf(R, near([-699, 117]))), Cc = planOf(R3, ptOf(R, near([-699, 517])));
  const s4 = await steps();
  await cmd('building.wall');
  await wait(500);
  await moveTo(A[0] + 1.5, A[1] + 1);
  hn = await hint();
  check(/^On the sheet's line: click/.test(hn), `the Wall tool snaps to the sheet's line and says so (${hn})`);
  const snapLines = await ev(() => { const g = window.jdcad.buildingWs.tools.draw.group; return g.children.filter((c) => c.isLine && c.material.color.getHex() === 0xf08a24).length; });
  check(snapLines >= 1, `the line it snaps to is drawn in the sheet snap's orange (${snapLines})`);
  await shot('11-wall-sheet-line-snap');
  await clickAt(A[0] + 1.5, A[1] + 1);
  await clickAt(Bp[0] + 1, Bp[1] - 1);
  await clickAt(Cc[0] - 1, Cc[1] + 1);
  await key('Enter');
  await busy();
  const W = await walls();
  check(W.length === 2, `two walls were drawn (${W.length})`);
  const ends = W.flatMap((w) => [w.a, w.b]);
  check(near2(ends[0], A, 0.1) && (near2(ends[1], Bp, 0.1) || near2(ends[2], Bp, 0.1)) && ends.some((p) => near2(p, Cc, 0.1)), `their ends are the sheet's line ends, to a tenth of an inch (${ends.map((p) => p.map((v) => v.toFixed(2)).join(',')).join(' ')} vs ${[A, Bp, Cc].map((p) => p.map((v) => v.toFixed(2)).join(',')).join(' ')})`);
  check((await steps()) === s4 + 1 && /walls?$/i.test(await undoTop()), `one undo step for the run (${await undoTop()})`);
  await key('Escape');
  await wait(300);
  await shot('12-walls-over-sheet');
  // the picture AI apps are given shows the sheet under the plan while it is shown, and not when it is put away
  const inkOf = () => ev(async () => {
    const r = await window.jdcad.automation.call('building', { action: 'picture', mode: 'plan', level: 'Level 1', width: 800, height: 600 });
    const res = r.result || r;
    const im = new Image(); im.src = `data:image/png;base64,${res.image}`; await im.decode();
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 250 || d[i + 1] < 250 || d[i + 2] < 250) n++;
    return n;
  });
  const inkOn = await inkOf();
  await cmd('building.sheetShow');
  await wait(300);
  const inkOff = await inkOf();
  await cmd('building.sheetShow');
  await wait(600);
  check(inkOn > inkOff + 300, `the BUILDING picture has the sheet under the plan while it is shown (${inkOn} marked pixels, ${inkOff} with it put away)`);
  // Alt = no snapping
  await cmd('building.wall');
  await wait(400);
  await page.keyboard.down('Alt');
  await moveTo(Bp[0] + 1.5, Bp[1] + 1);
  hn = await hint();
  await page.keyboard.up('Alt');
  check(!/sheet's line/.test(hn), `Alt: no snapping, no sheet words (${hn})`);
  await key('Escape');
  await key('Escape');

  // ------------------------------------------------------------ Level 2
  await ev(() => window.jdcad.buildingWs.showPlan(window.jdcad.buildingLive.view().levels[1].id));
  await wait(600);
  check((await ev(() => window.jdcad.buildingWs.sheet)) === null, 'Level 2 has no sheet');
  u = await under();
  check(!u || !u.visible, 'and none is drawn under its plan');
  await tab('DRAW');
  r = await ribbon();
  check(r.big['building.openSheet'] === false && r.big['building.lineUp'] === true && r.big['building.sheetShow'] === true && r.big['building.sheetSettings'] === true, 'there only Open Sheet… is on');
  await shot('13-level-2-no-sheet');
  await cmd('building.lineUp');
  await wait(200);
  await ev(() => window.jdcad.buildingWs.showPlan(window.jdcad.buildingLive.view().levels[0].id));
  await wait(900);
  await drawn();
  check((await ev(() => window.jdcad.buildingWs.sheet?.name)) === 'sample-set p2', 'back on Level 1 its sheet is drawn again');

  // ------------------------------------------------------------ undo
  await ev(() => window.jdcad.undo());
  await wait(500);
  check((await walls()).length === 0 && (await rec())?.ptPerFt === R3.ptPerFt, 'Undo takes the walls back, the sheet stays');
  await ev(() => window.jdcad.redo());
  await wait(500);
  check((await walls()).length === 2, 'Redo puts them back');
  await ev(() => { const a = window.jdcad; while (a.doc.history.undoStack.length && a.doc.history.undoStack.at(-1).label !== 'Line up the sheet') a.undo(); });
  await wait(500);
  await ev(() => window.jdcad.undo());
  await wait(1200);
  await drawn();
  const R5 = await rec();
  check(R5.ptPerFt === 9 && R5.srcPage === 2 && (await walls()).length === 0, `Undo takes Line up the sheet back (${R5?.ptPerFt})`);
  await ev(() => window.jdcad.undo());
  await wait(800);
  check((await rec()) === null && !(await under())?.visible && (await sheetsData()) === null, 'Undo takes Open sheet back: no sheet, nothing kept in the design');
  await shot('15-undone');
  await ev(() => { const a = window.jdcad; while (a.doc.history.redoStack.length) a.redo(); });
  await wait(1500);
  await drawn();
  const R6 = await rec();
  check(R6?.srcPage === 2 && R6.originPt.join() === R3.originPt.join() && R6.opacity === 0.6 && (await walls()).length === 2, 'Redo brings the sheet, its place and the walls back');

  // ------------------------------------------------------------ save and reopen
  const text = await ev(() => { const x = window.jdcad.doc.serialize(); return typeof x === 'string' ? x : JSON.stringify(x); });
  const saved = JSON.parse(text);
  check(saved.building?.sheets?.[lvl1]?.asset && saved.assets?.[saved.building.sheets[lvl1].asset], 'the saved file carries the sheet and its page');
  await ev(async (t) => { const a = window.jdcad; await a.loadDoc(a.doc.constructor.parse(t)); }, text);
  await wait(800);
  await busy();
  await ev(() => window.jdcad.buildingWs.showPlan(window.jdcad.buildingLive.view().levels[0].id));
  await drawn();
  const R4 = await rec();
  check(R4 && R4.srcPage === 2 && Math.abs(R4.ptPerFt - R3.ptPerFt) < 1e-9 && R4.originPt.join() === R3.originPt.join() && R4.opacity === 0.6, 'the reopened design has the sheet at its place');
  check((await walls()).length === 2, 'and the two walls');
  await shot('14-reopened');

  const errs = await ev(() => window.__errs);
  check(errs.length === 0, `no console errors (${errs.join(' | ')})`);
} catch (e) {
  console.log('FAIL', e.stack || e);
  check(false, `flow111 threw: ${e.message}`);
}
await h.close?.();
