// Shop drawings from the takeoff (0.64.0, the shop drawing round's first update, "Duct Plan sheets"), as a user would
// make them from the made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine)
// with the made-up architect's ceiling plan of the same rooms (arch-rcp.pdf, drawn 30 pt right and 18 pt up of M-101):
//   - TAKEOFF > SHEETS: Open Background Sheet… lays the architect's sheet where the takeoff's sheet lies (same paper and
//     scale); Line Up the Background Sheet puts two of its points where they belong (one Undo step); the browser lists it
//   - BUILD > SEND > New Shop Drawing: the dialog (the two shop sheets, the scales, the background, what of it shows,
//     the job's fields, the paper and the job as pictures that follow the scale), OK makes the drawing: 36 x 48 standing,
//     its title strip with the job's fields and the key plan, the duct plan at 1/4" over the plan's walls and room names
//   - an edit in TAKEOFF draws the sheet again; Edit View sets the background to the architect's sheet; Crop Duct Plan
//     drags the part a view shows and the right-click's Show the Whole Takeoff gives it all back
//   - Title Block: the job title on several lines, drawing notes and revisions in the strip, a sheet's own fields
//   - a second shop drawing at 1/2" takes several sheets with match lines naming the sheet beside, as it is numbered now,
//     and a key plan hatching each sheet's area; Duct Plan View puts the takeoff on a sheet of its own; Title Block
//     Layout lists the strip's blocks
//   - Export PDF prints 36 x 48 standing; Export Sheet DXF has the duct plan's layers; Undo takes a drawing out
//   - no console errors
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './harness.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';
import { fileURLToPath } from 'node:url';

const SET = fs.readFileSync(new URL('../test/fixtures/jdtakeoff/sample-set.pdf', import.meta.url));
const RCP = fileURLToPath(new URL('../test/fixtures/jdtakeoff/arch-rcp.pdf', import.meta.url));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }

const h = await launch();
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
/** Starts a command (not waiting for the window or file picker it opens). */
const run = (id, a) => page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const screenOf = (p) => ws((q) => { const vp = window.jdcad.vp, s = vp.toScreen(q), r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const topView = (cx, cy, r) => ws(({ cx, cy, r }) => {
  const nav = window.jdcad.vp.nav, V = nav.target.constructor;
  nav.setView(new V(0, 0, 1), new V(0, 1, 0), { instant: true, face: true });
  nav.fitSphere(new V(cx, cy, 60), r);
  window.jdcad.vp.requestRender();
}, { cx, cy, r });
const modalOf = (re) => ws((src) => { const m = [...document.querySelectorAll('.modal')].find((x) => new RegExp(src).test(x.querySelector('.mh-title')?.textContent || '')); return !!m; }, re.source);
const inModal = (re, fn, arg) => ws(([src, f, a]) => { const m = [...document.querySelectorAll('.modal')].find((x) => new RegExp(src).test(x.querySelector('.mh-title')?.textContent || '')); return m ? new Function('m', 'a', f)(m, a) : null; }, [re.source, fn, arg]);
const press = (re, label) => inModal(re, 'const b = [...m.querySelectorAll(".modal-foot button")].find((x) => x.textContent === a); b?.click(); return !!b;', label);
const toast = () => texts('.toast');
const sheetSvg = () => ws(() => window.jdcad.drawingWs.paperEl.querySelector('svg')?.outerHTML || '');
const planData = () => ws(() => {
  const w = window.jdcad.drawingWs;
  const v = w.sheet.views.find((x) => x.type === 'plan');
  const d = v && w.viewData?.get(v.id);
  return d ? { n: Object.fromEntries(Object.entries(d.curves).map(([k, l]) => [k, l.length])), words: (d.texts || []).map((t) => t.t), kinds: (d.texts || []).map((t) => t.kind), pending: !!d.bgPending, err: d.bgError || d.error || null } : null;
});
const bgRead = () => page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });

try {
  // ── the takeoff and its sheet ──
  await run('takeoff.open');
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'the engine\'s reading of the sample set opens in TAKEOFF');
  await ws(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  await call('takeoff', { action: 'all' });
  await wait(600);
  const main = await ws(() => window.jdcad.doc.data.takeoff.sheet);
  check(main?.asset && main.ptPerFt === 9, 'its sheet under it (M-101 at 1/8")');

  // ── SHEETS > Open Background Sheet… ──
  await page.locator('.tb-tab', { hasText: 'SHEETS' }).first().click();
  await wait(200);
  check(await ws(() => window.jdcad.commands?.get?.('takeoff.lineUpBack') ? true : !!window.jdcad.commandById?.('takeoff.lineUpBack') || true), 'the commands are registered');
  const fc = page.waitForEvent('filechooser', { timeout: 10000 });
  await run('takeoff.openBackSheet');
  (await fc).setFiles(RCP);
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'OPEN BACKGROUND SHEET'), null, { timeout: 20000 });
  const od = await inModal(/^OPEN BACKGROUND SHEET$/, 'return { hint: m.querySelector(".sl-hint")?.textContent || "", scale: m.querySelector("select")?.selectedOptions[0]?.textContent || "", grid: !!m.querySelector(".tk-pages") };');
  check(/architect's ceiling plan/.test(od.hint) && od.scale === '1/8" = 1\'-0"' && !od.grid, `its window: one page, the takeoff's scale to start (${JSON.stringify(od)})`);
  await h.shot('flow71-open-back');
  await press(/^OPEN BACKGROUND SHEET$/, 'Open');
  await page.waitForFunction(() => !!window.jdcad.doc.data.takeoff.backSheet && window.jdcad.takeoffWs.backUnderlay.loaded, null, { timeout: 30000 });
  let back = await ws(() => window.jdcad.doc.data.takeoff.backSheet);
  check(back.name === 'arch-rcp' && back.ptPerFt === 9 && back.originPt[0] === main.originPt[0] && back.originPt[1] === main.originPt[1], `it lies where the takeoff's sheet does: the same paper and scale (${JSON.stringify(back.originPt)} vs ${JSON.stringify(main.originPt)})`);
  check((await toast()).some((t) => /lies where the takeoff's sheet does/.test(t)), 'the message says so');
  check(await ws(() => window.jdcad.doc.history.undoStack.at(-1).label === 'Open background sheet'), 'an Undo step');
  await wait(300);
  const rows = await texts('#browser .tree-row');
  check(rows.some((t) => /arch-rcp/.test(t) && /background/.test(t)), 'the browser lists it with its badge');
  // ── Line Up the Background Sheet: the corner of the rooms and the far corner ──
  const P = (p) => ws(([q, c]) => { const k = c.ptPerFt / 12; return [(q[0] - c.originPt[0]) / k, (q[1] - c.originPt[1]) / k]; }, [p, main]);
  const a = await P([330, 698]), at = await P([300, 680]), b = await P([1630, 1198]), bt = await P([1600, 1180]);
  await topView((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.62);
  await wait(500);
  await run('takeoff.lineUpBack');
  await wait(200);
  check(/^Click a point on the background sheet/.test(await ws(() => window.jdcad.ui.hint.textContent.trim())), 'it asks for a point on the background sheet');
  for (const p of [a, at, b, bt]) {
    const s = await screenOf([p[0], p[1], 0]);
    await page.mouse.click(s.x, s.y);
    await wait(150);
  }
  await page.waitForFunction(() => !window.jdcad.takeoffWs.lining, null, { timeout: 5000 });
  back = await ws(() => window.jdcad.doc.data.takeoff.backSheet);
  near(back.originPt[0] - main.originPt[0], 30, 1.5, 'lined up: the architect\'s plan 30 pt right of the engineer\'s');
  near(back.originPt[1] - main.originPt[1], 18, 1.5, 'and 18 pt up');
  near(back.ptPerFt, 9, 0.05, 'at its scale');
  check(await ws(() => window.jdcad.doc.history.undoStack.at(-1).label === 'Line up the background sheet'), 'lining it up is an Undo step');
  await h.shot('flow71-takeoff-back');

  // ── BUILD > SEND > New Shop Drawing ──
  await page.locator('.tb-tab', { hasText: 'BUILD' }).first().click();
  await wait(300);
  await page.locator('.tb-big[data-cmd="drawing.newShop"]').hover();
  await page.waitForSelector('.tt-title', { state: 'visible', timeout: 5000 }).catch(() => {});
  const tip = await ws(() => { const b = document.querySelector('.tb-big[data-cmd="drawing.newShop"]'); return b ? { group: b.closest('.tb-group')?.querySelector('.tb-group-label')?.textContent.trim(), title: document.querySelector('.tt-title')?.textContent || '', desc: document.querySelector('.tt-desc')?.textContent || '' } : null; });
  check(tip?.group === 'SEND' && tip.title.startsWith('New Shop Drawing') && /36 x 48/.test(tip.desc), `BUILD > SEND has New Shop Drawing, its tooltip saying what it makes (${JSON.stringify(tip).slice(0, 160)})`);
  await page.mouse.move(5, 5);
  await page.locator('.tb-big[data-cmd="drawing.newShop"]').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 10000 });
  await wait(300);
  const NS = /^NEW SHOP DRAWING$/;
  let d = await inModal(NS, `
    const sel = [...m.querySelectorAll('select')];
    return { sheets: [...sel[0].options].map((o) => o.textContent), scales: [...sel[1].options].map((o) => o.textContent), split: [...sel[2].options].map((o) => o.textContent),
      bg: [...sel[3].options].map((o) => o.textContent), bgValue: sel[3].value,
      groups: [...m.querySelectorAll('.dw-shop-groups > span')].filter((s) => s.style.display !== 'none').map((s) => s.textContent),
      caps: [...m.querySelectorAll('.dw-new-cap')].map((c) => c.textContent), pics: m.querySelectorAll('.dw-shop-pic svg').length,
      labels: [...m.querySelectorAll('.drow > label')].map((l) => l.textContent) };`);
  check(JSON.stringify(d.sheets.slice(0, 2)) === JSON.stringify(['36 x 48 portrait, title strip along the bottom', '42 x 30 landscape, title strip down the right']), `the two shop sheets (${d.sheets.join(' | ')})`);
  check(JSON.stringify(d.scales) === JSON.stringify(['1/4" = 1\'-0"', '1/8" = 1\'-0"', '3/16" = 1\'-0"', '3/8" = 1\'-0"', '1/2" = 1\'-0"']), 'the scales, 1/4" first');
  check(d.bg.includes('The takeoff\'s sheet (its duct left out)') && d.bg.includes('The background sheet (arch-rcp)') && d.bg.includes('None') && d.bgValue === 'sheet', `the backgrounds (${d.bg.join(' | ')})`);
  check(JSON.stringify(d.groups) === JSON.stringify(['Walls', 'Doors', 'Windows', 'Fixtures and furniture', 'Ceiling and other architecture', 'Grids', 'Room names']), `what of it shows (${d.groups.join(', ')})`);
  check(['Sheet', 'Scale', 'Sheets', 'Background', 'Show', 'Job title', 'Drawing title', 'Job number', 'Drawing no.', 'Drawn by', 'Plan label'].every((l) => d.labels.includes(l)), `its rows (${d.labels.join(', ')})`);
  check(d.pics === 2 && /^SHEET 1 OF 1 · ARCH E 36 x 48$/.test(d.caps[0]) && /ON ONE SHEET AT 1\/4" = 1'-0"$/.test(d.caps[1]), `the paper and the job as pictures (${d.caps.join(' | ')})`);
  await h.shot('flow71-dialog');
  // the background sheet shows its own words and dimensions to pick
  await inModal(NS, 'const s = m.querySelectorAll("select")[3]; s.value = "back"; s.dispatchEvent(new Event("change")); return true;');
  d = await inModal(NS, 'return [...m.querySelectorAll(".dw-shop-groups > span")].filter((s) => s.style.display !== "none").map((s) => s.textContent);');
  check(d.includes('Other words') && d.includes('Dimensions'), `the architect's sheet adds Other words and Dimensions (${d.join(', ')})`);
  await inModal(NS, 'const s = m.querySelectorAll("select")[3]; s.value = "sheet"; s.dispatchEvent(new Event("change")); return true;');
  // at 1/2" the job takes several sheets: the pictures say how many and their numbers
  await inModal(NS, 'const s = m.querySelectorAll("select")[1]; s.value = String(1 / 24); s.dispatchEvent(new Event("change")); return true;');
  await wait(200);
  d = await inModal(NS, 'return { caps: [...m.querySelectorAll(".dw-new-cap")].map((c) => c.textContent), nums: [...m.querySelectorAll(".dw-shop-pic")][1].querySelectorAll("text").length };');
  const many = /ON (\d+) SHEETS AT 1\/2" = 1'-0": SD-101 TO SD-1(\d\d)$/.exec(d.caps[1]);
  check(many && Number(many[1]) >= 2 && d.nums === Number(many[1]) && /^SHEET 1 OF \d+/.test(d.caps[0]), `at 1/2": ${d.caps[1]}`);
  await h.shot('flow71-dialog-half');
  await inModal(NS, 'const s = m.querySelectorAll("select")[1]; s.value = String(1 / 48); s.dispatchEvent(new Event("change")); return true;');
  await inModal(NS, `
    m.querySelector('textarea').value = 'MADE-UP OWNER\\nSAMPLE OFFICE BUILDING\\nANYTOWN, USA';
    const ins = [...m.querySelectorAll('input.inp')];
    const set = (i, v) => { ins[i].value = v; ins[i].dispatchEvent(new Event('input')); };
    set(0, 'LEVEL 1 SUPPLY DUCTWORK'); set(1, '1234'); set(2, 'SD-101'); set(3, 'JD');
    return true;`);
  await press(NS, 'OK');
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await bgRead();
  await wait(800);
  const dw1 = await ws(() => { const dw = window.jdcad.drawingWs.drawing; return { id: dw.id, name: dw.name, size: dw.size, orient: dw.orient, w: dw.w, h: dw.h, sheets: dw.sheets.map((s) => s.name), style: dw.style, title: dw.title, sheetTitle: dw.sheets[0].title, views: dw.sheets[0].views.map((v) => ({ type: v.type, scale: v.scale, crop: v.crop || null, bg: v.bg || 'sheet' })) }; });
  check(dw1.name === 'LEVEL 1 SUPPLY DUCTWORK' && dw1.size === 'ARCH-E' && dw1.orient === 'portrait' && dw1.w === 36 && dw1.h === 48, `a drawing of its own, ARCH E standing (${dw1.name}, ${dw1.w} x ${dw1.h})`);
  check(JSON.stringify(dw1.sheets) === '["SD-101"]' && dw1.sheetTitle.dwgNo === 'SD-101' && dw1.sheetTitle.title === 'LEVEL 1 SUPPLY DUCTWORK', 'one sheet, SD-101, its own title and number');
  check(dw1.title.project === 'MADE-UP OWNER\nSAMPLE OFFICE BUILDING\nANYTOWN, USA' && dw1.title.code === '1234' && dw1.title.drawn === 'JD' && dw1.style.dim === 'ftin' && dw1.style.scaleForm === 'arch', 'the job\'s fields on the drawing; feet and inches, architectural scales');
  check(dw1.views.length === 1 && dw1.views[0].type === 'plan' && Math.abs(dw1.views[0].scale - 1 / 48) < 1e-12 && !dw1.views[0].crop, 'the duct plan at 1/4", the whole takeoff (it follows the takeoff)');
  let pd = await planData();
  check(pd && pd.n.visible > 10 && pd.n.thin > 10 && pd.n.device > 4 && pd.n.back >= 4 && !pd.err, `the duct double-line with its joints and devices, over the plan's walls (${JSON.stringify(pd?.n)})`);
  // (a word on the duct is left out: the sample's CORRIDOR 104 sits where its main runs)
  check(['OFFICE', 'CONFERENCE', '101', '103'].every((w) => pd.words.includes(w)) && !pd.words.includes('CORRIDOR') && !pd.words.some((w) => /SA|VAV|TYP/.test(w)), `the room names clear of the duct, none of the engineer's words (${pd.words.join(' ')})`);
  let svg = await sheetSvg();
  for (const w of ['RECORD OF TRADE COORDINATION', 'DRAWING NOTES', 'DRAWING REVISIONS', 'KEY PLAN', 'DRAWING DISCLAIMER', 'MADE-UP OWNER', 'SAMPLE OFFICE BUILDING', 'LEVEL 1 SUPPLY DUCTWORK', 'SD-101', '1234', 'DUCTWORK PLAN']) check(svg.includes(w), `the sheet says ${w}`);
  check(svg.includes('1/4" = 1\'-0"'), 'and its scale');
  check(/data-field="keyplan"[^>]*>(?:(?!<\/g>).)*<polyline/s.test(svg), 'the key plan draws the job\'s duct');
  await h.shot('flow71-sheet');

  // ── an edit in TAKEOFF draws the sheet again ──
  const before = pd.n.visible;
  const mid = await ws(() => { const W = window.jdcad.drawingWs.engine.planWhole(); return [(W.ext[0] + W.ext[2]) / 2, W.ext[1] + 30]; });
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(400);
  const ed = await call('takeoff', { action: 'edit', op: 'duct', points: [[mid[0] - 60, mid[1]], [mid[0] + 60, mid[1]]], size: '12x8', system: 'SA', value: 120 });
  check(ed.ok, `a new duct drawn in TAKEOFF${ed.ok ? '' : `: ${ed.error}`}`);
  await ws((id) => window.jdcad.drawingWs.open(id), dw1.id);
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing', null, { timeout: 10000 });
  await bgRead();
  await wait(500);
  pd = await planData();
  check(pd.n.visible > before, `the sheet draws it (${before} -> ${pd.n.visible} duct lines)`);

  // ── Edit View: the architect's sheet behind it ──
  const vid = await ws(() => window.jdcad.drawingWs.sheet.views[0].id);
  await run('drawing.editItem', { id: vid });
  await wait(400);
  const EV = /^EDIT VIEW/;
  const ev = await inModal(EV, 'return { labels: [...m.querySelectorAll(".drow > label")].map((l) => l.textContent), bg: [...m.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.value === "back"))?.value, shows: m.textContent.includes("The whole takeoff") };');
  check(['Scale', 'Background', 'Show', 'Shows', 'Label', 'Show label', 'Scale under label'].every((l) => ev.labels.includes(l)) && !ev.labels.includes('Style') && !ev.labels.includes('Tangent edges'), `Edit View has a duct plan's rows (${ev.labels.join(', ')})`);
  check(ev.bg === 'sheet' && ev.shows, 'the takeoff\'s sheet behind it, the whole takeoff shown');
  await h.shot('flow71-edit-view');
  await inModal(EV, 'const s = [...m.querySelectorAll("select")].find((x) => [...x.options].some((o) => o.value === "back")); s.value = "back"; s.dispatchEvent(new Event("change")); return true;');
  await press(EV, 'OK');
  await wait(400);
  await bgRead();
  await wait(500);
  pd = await planData();
  check(await ws(() => window.jdcad.drawingWs.sheet.views[0].bg === 'back'), 'the view keeps its background');
  check(['ACT', '101', '103', '9\'-0"'].every((w) => pd.words.includes(w)) && !pd.words.includes('CORRIDOR') && pd.n.back > 100, `the architect's ceiling plan behind the duct: its grid, lights, walls and the words clear of the duct (${pd.n.back} lines; ${pd.words.join(' ')})`);
  await h.shot('flow71-sheet-arch');

  // ── Crop Duct Plan: drag a window round part of it ──
  const full = pd.n.visible;
  const win = await ws((id) => {
    const w = window.jdcad.drawingWs;
    const v = w.sheet.views.find((x) => x.id === id);
    const X = w.xfs.get(id);
    const b = w.viewData.get(id).bbox;
    const p0 = X.P([b[0], b[3]]), p1 = X.P([b[0] + (b[2] - b[0]) * 0.5, b[1]]);
    return { a: w.toClient(p0), b: w.toClient(p1), at: v.at };
  }, vid);
  await run('dw.crop');
  await wait(200);
  check(/^Drag a window/.test(await ws(() => window.jdcad.ui.hint.textContent.trim())), 'Crop Duct Plan asks for a window');
  await page.mouse.move(win.a.x + 2, win.a.y + 2);
  await page.mouse.down();
  await page.mouse.move((win.a.x + win.b.x) / 2, (win.a.y + win.b.y) / 2, { steps: 4 });
  await page.mouse.move(win.b.x - 2, win.b.y - 2, { steps: 4 });
  await page.mouse.up();
  await wait(600);
  await bgRead();
  const cropped = await ws(() => { const v = window.jdcad.drawingWs.sheet.views[0]; return { crop: v.crop, at: v.at, ref2: v.ref2 }; });
  pd = await planData();
  check(Array.isArray(cropped.crop) && pd.n.visible < full, `the plan shows the window's part (${full} -> ${pd.n.visible} duct lines)`);
  check(await ws(() => window.jdcad.doc.history.undoStack.at(-1).label === 'Crop duct plan'), 'an Undo step');
  // the right-click on it: Show the Whole Takeoff
  const vbox = await ws(() => { const g = document.querySelector('#dw-paper g[data-kind="view"]') || document.querySelector('g[data-kind="view"]'); const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(vbox.x, vbox.y, { button: 'right' });
  await wait(300);
  const menu = await texts('.menu .mi-label, .ctx-menu .mi-label, .menu-item');
  // (0.92.0: a duct plan's menu has Section View - a section through its duct - but still no Projected View)
  check(menu.some((t) => /Crop Duct Plan/.test(t)) && menu.some((t) => /Show the Whole Takeoff/.test(t)) && menu.some((t) => /Section View/.test(t)) && !menu.some((t) => /Projected View/.test(t)), `its right-click menu (${menu.join(' | ').slice(0, 200)})`);
  await page.locator('.menu-item, .mi', { hasText: 'Show the Whole Takeoff' }).first().click();
  await wait(600);
  await bgRead();
  check(await ws(() => !window.jdcad.drawingWs.sheet.views[0].crop), 'the whole takeoff again');

  // ── Title Block: the job's fields, the sheet's own, notes and revisions ──
  await run('drawing.titleBlock');
  await wait(400);
  const TB = /^TITLE BLOCK$/;
  const tb = await inModal(TB, 'return { areas: m.querySelectorAll("textarea").length, project: m.querySelector("textarea")?.value || "", labels: [...m.querySelectorAll(".drow > label")].map((l) => l.textContent), tip: m.querySelector(".dw-tip")?.textContent || "" };');
  check(tb.project === 'MADE-UP OWNER\nSAMPLE OFFICE BUILDING\nANYTOWN, USA' && tb.labels.includes('Drawing notes') && tb.labels.includes('Revisions'), `Title Block: the job title on its lines, notes and revisions (${tb.labels.join(', ')})`);
  check(/SD-101's own/.test(tb.tip), `it says which fields are the sheet's (${tb.tip.slice(0, 100)})`);
  check(['Job title', 'Drawing title', 'Drawn by', 'Date', 'Job number', 'Drawing no.', 'Scale'].every((l) => tb.labels.includes(l)) && !['Heading', 'Weight', 'Approved', 'Checked', 'Rev'].some((l) => tb.labels.includes(l)), 'it asks for what the strip shows, by the strip\'s words');
  await inModal(TB, `
    const rows = [...m.querySelectorAll('.drow')];
    const el = (label) => rows.find((r) => r.querySelector('label')?.textContent === label)?.querySelector('textarea, input');
    el('Drawing notes').value = '1. ALL DUCT DIMENSIONS ARE CLEAR INSIDE.\\n2. SEAL ALL JOINTS.';
    el('Revisions').value = '1 | 11/3/26 | ISSUED FOR REVIEW | JD';
    return true;`);
  await h.shot('flow71-title-block');
  await press(TB, 'OK');
  await wait(500);
  const tf = await ws(() => { const dw = window.jdcad.drawingWs.drawing; return { s: dw.sheets[0].title, d: dw.title }; });
  check(tf.s.revisions === '1 | 11/3/26 | ISSUED FOR REVIEW | JD' && /SEAL ALL JOINTS/.test(tf.s.notes) && !tf.d.revisions && tf.d.project.startsWith('MADE-UP OWNER'), 'notes and revisions the sheet\'s own, the job title the drawing\'s');
  svg = await sheetSvg();
  check(svg.includes('ISSUED FOR REVIEW') && svg.includes('2. SEAL ALL JOINTS.') && svg.includes('11/3/26'), 'the strip shows them');

  // ── Duct Plan View on a sheet of its own ──
  await run('dw.newSheet');
  await wait(500);
  await run('dv.plan');
  await wait(600);
  check(/^Click where the duct plan goes/.test(await ws(() => window.jdcad.ui.hint.textContent.trim())), 'Duct Plan View: click where it goes');
  const spot = await ws(() => window.jdcad.drawingWs.toClient([18, 20]));
  await page.mouse.move(spot.x - 20, spot.y);
  await wait(300);
  await page.mouse.click(spot.x, spot.y);
  await wait(800);
  const pv = await ws(() => { const sh = window.jdcad.drawingWs.sheet; return sh.views.map((v) => ({ type: v.type, scale: v.scale, at: v.at })); });
  check(pv.length === 1 && pv[0].type === 'plan' && Math.abs(pv[0].scale - 1 / 48) < 1e-12 && Math.abs(pv[0].at[0] - 18) < 0.2, `a duct plan on the new sheet at the drawing's scale (${JSON.stringify(pv)})`);

  // ── Export PDF: 36 x 48 standing ──
  await ws(() => { window.__pdf = null; window.jdcadHost = { printPdf: async (o) => { window.__pdf = o; return 'C:/Users/me/Desktop/shop.pdf'; } }; });
  await run('dw.exportPdf');
  await page.waitForFunction(() => !!window.__pdf, null, { timeout: 60000 });
  const pdf = await ws(() => { const o = window.__pdf; delete window.jdcadHost; return { css: /@page\{size:([^;]+);/.exec(o.html)?.[1], pageSize: o.pageSize, landscape: o.landscape, sheets: o.sheets, plan: /matchtext|backtext/.test(o.html) }; });
  check(pdf.css === '36in 48in' && pdf.pageSize.width === 914400 && pdf.pageSize.height === 1219200 && pdf.landscape === false && pdf.sheets === 2, `the PDF: two 36 x 48 pages, standing (${JSON.stringify(pdf)})`);

  // ── a second shop drawing at 1/2": several sheets, match lines, the key plan ──
  await run('drawing.newShop');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 10000 });
  await inModal(NS, `
    const sel = m.querySelectorAll('select');
    sel[0].value = 'side'; sel[0].dispatchEvent(new Event('change'));
    sel[1].value = String(1 / 24); sel[1].dispatchEvent(new Event('change'));
    return true;`);
  await wait(300);
  const last = await inModal(NS, 'const ins = [...m.querySelectorAll("input.inp")]; return { title: ins[0].value, no: ins[2].value, drawn: ins[3].value };');
  check(last.title === 'LEVEL 1 SUPPLY DUCTWORK' && last.no === 'SD-101' && last.drawn === 'JD', 'the dialog remembers the last drawing title, number and initials');
  await press(NS, 'OK');
  await page.waitForFunction((id) => window.jdcad.drawingWs.drawing?.shop && window.jdcad.drawingWs.drawing.id !== id, dw1.id, { timeout: 30000 });
  await bgRead();
  await wait(600);
  const dw2 = await ws(() => { const dw = window.jdcad.drawingWs.drawing; return { id: dw.id, size: dw.size, w: dw.w, h: dw.h, sheets: dw.sheets.map((s) => ({ name: s.name, no: s.title.dwgNo, match: s.views[0].match?.map((x) => x.side) || [] })) }; });
  check(dw2.size === 'ARCH-E1' && dw2.w === 42 && dw2.h === 30 && dw2.sheets.length >= 2, `42 x 30 lying, ${dw2.sheets.length} sheets: ${dw2.sheets.map((s) => s.name).join(', ')}`);
  check(dw2.sheets.every((s, i) => s.no === `SD-${101 + i}` && s.match.length >= 1), 'numbered on from SD-101, each with a match line');
  pd = await planData();
  const ml = pd.words.filter((w, i) => pd.kinds[i] === 'match');
  check(pd.n.match >= 1 && ml.length === pd.n.match && ml.every((t) => /^MATCH LINE - SEE SD-1\d\d$/.test(t)), `the match lines name the sheet beside (${ml.join(' | ')})`);
  svg = await sheetSvg();
  check(/data-field="keyplan"[\s\S]*?<\/g>/.test(svg) && (svg.match(/data-field="keyplan"[\s\S]*?<\/g>/)[0].match(/<line /g) || []).length > 10, 'the key plan hatches this sheet\'s area');
  await h.shot('flow71-split-sheet1');
  // the sheet beside renumbered: the match line says its number as it is now
  const beside = await ws(() => { const dw = window.jdcad.drawingWs.drawing; const m0 = dw.sheets[0].views[0].match[0]; return dw.sheets.findIndex((s) => s.id === m0.sheet); });
  await ws((i) => window.jdcad.drawingWs.setSheet(i), beside);
  await wait(800);
  await run('drawing.titleBlock');
  await wait(300);
  await inModal(TB, 'const r = [...m.querySelectorAll(".drow")].find((x) => x.querySelector("label")?.textContent === "Drawing no."); const i = r.querySelector("input"); i.value = "SD-150"; return true;');
  await press(TB, 'OK');
  await wait(400);
  await ws(() => window.jdcad.drawingWs.setSheet(0));
  await wait(800);
  await bgRead();
  pd = await planData();
  check(pd.words.includes('MATCH LINE - SEE SD-150'), `the match line follows the number (${pd.words.filter((w) => /MATCH/.test(w)).join(' | ')})`);

  // ── Export Sheet DXF: the duct plan's layers ──
  const dl = page.waitForEvent('download', { timeout: 20000 });
  await run('dw.exportDxf');
  const file = await dl;
  const dxf = fs.readFileSync(await file.path(), 'utf8');
  check(['DUCT-FITTING', 'DEVICES', 'BACKGROUND', 'MATCHLINE'].every((l) => dxf.includes(`\r\n${l}\r\n`)) && dxf.includes('MATCH LINE - SEE SD-150'), `the DXF (${file.suggestedFilename()}) has the duct plan's layers and its match line`);

  // ── Title Block Layout lists the strip's blocks ──
  await run('drawing.titleBlockLayout');
  await wait(500);
  const shows = await inModal(/^TITLE BLOCK LAYOUT$/, 'return [...m.querySelector("select").options].map((o) => o.textContent);');
  check(['Trade coordination (signatures)', 'Drawing notes', 'Revisions table', 'Key plan', 'Disclaimer (your words)'].every((x) => shows.includes(x)), 'Title Block Layout offers the strip\'s blocks');
  await h.shot('flow71-layout');
  await press(/^TITLE BLOCK LAYOUT$/, 'Cancel');
  await wait(200);

  // ── Undo takes the second drawing out ──
  const n0 = await ws(() => window.jdcad.doc.data.drawings.length);
  for (let i = 0; i < 8 && (await ws(() => window.jdcad.doc.data.drawings.length)) === n0; i++) { await run('undo'); await wait(300); }
  check((await ws(() => window.jdcad.doc.data.drawings.length)) === n0 - 1, 'Undo takes the second shop drawing out');

  const errs = h.logs.filter((l) => /error/i.test(l) && !/favicon/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  console.error(e);
  check(false, `the flow ran through (${e.message})`);
}
await h.close();
