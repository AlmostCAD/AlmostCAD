// Fix it on the sheet, update B1 (0.70.0): TAKEOFF's tools that draw and place duct run on a shop drawing's Duct Plan, as a user on
// the made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine, its shop drawing
// made by New Shop Drawing):
//   - DRAWING's DUCT tab: HVAC, RECT, ROUND, EQUIPMENT, EDIT
//   - Duct (DT) on the sheet: a click starts it, what it would make is drawn in orange as the pointer moves, a click is a
//     turn, a length typed and Enter puts the next point that far along, Enter ends it - one undo step, the sheet draws
//     the new duct; Esc stops a tool on both sides
//   - the connectors of what is picked (orange rings with a plus): a click on an open end draws on from it; a drag onto
//     another open end joins them
//   - Fill Between Two Ends (F2E): two ends of two lines joined into one line
//   - a DUCT tab fitting (Rect Tee) clicked on a straight; Add Branch Here; the plan's own menu offers the tools
//   - Ctrl+C / Ctrl+V of a duct line on the sheet
//   - no console errors
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './harness.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';

const SET = fs.readFileSync(new URL('../test/fixtures/jdtakeoff/sample-set.pdf', import.meta.url));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = (id, a) => page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const inModal = (re, fn, arg) => ws(([src, f, a]) => { const m = [...document.querySelectorAll('.modal')].find((x) => new RegExp(src).test(x.querySelector('.mh-title')?.textContent || '')); return m ? new Function('m', 'a', f)(m, a) : null; }, [re.source, fn, arg]);
const press = (re, label) => inModal(re, 'const b = [...m.querySelectorAll(".modal-foot button")].find((x) => x.textContent === a); b?.click(); return !!b;', label);
const waitModal = (title) => page.waitForFunction((t) => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === t), title, { timeout: 15000 });
const bgRead = () => page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const tool = () => ws(() => ({ mod: window.jdcad.takeoffWs.mod.tool?.kind || null, sheet: !!window.jdcad.drawingWs.tool?.hostOf }));
const runs = () => ws(() => window.jdcad.takeoffWs.job.runs.map((r) => ({ id: r.id, n: r.pts.length, start: r.start.k, end: r.end.k, pts: r.pts })));
const hint = () => ws(() => window.jdcad.ui.hint.textContent.trim());
const orange = () => ws(() => document.querySelectorAll('.dw-host path, .dw-host circle').length);
const rings = () => ws(() => document.querySelectorAll('.dw-host .dw-conn').length);
const menu = () => texts('.menu .menu-item .mi-label');
const clickMenu = async (label) => { await page.locator('.menu .menu-item', { hasText: label }).first().click(); };
const settle = async () => { await wait(400); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(300); };
const undo = async () => { await page.keyboard.press('Control+z'); await settle(); };
/** The screen point of a plan point (takeoff inches) on the sheet's duct plan. */
const scr = (p) => ws((pp) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id); return w.toClient(X.P(pp)); }, p);
/** A spot on a piece no label covers ({ key, ref } or the first of a kind), as flow77's. */
const spot = (sel) => ws((s) => {
  const w = window.jdcad.drawingWs, T = w.engine.pickOfTakeoff(), v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const t = T.find((x) => !x.joint && (s.ref ? x.key === s.key && same(x.ref, s.ref) : x.ref.kind === s.kind && (!s.run || x.ref.run === s.run)));
  if (!t) return null;
  const wide = t.bb[2] - t.bb[0] >= t.bb[3] - t.bb[1];
  for (const f of [0.5, 0.35, 0.65, 0.2, 0.8, 0.42, 0.58, 0.28, 0.72, 0.12, 0.88]) {
    for (const g of [0.5, 0.3, 0.7]) {
      const c = wide ? [t.bb[0] + f * (t.bb[2] - t.bb[0]), t.bb[1] + g * (t.bb[3] - t.bb[1])] : [t.bb[0] + g * (t.bb[2] - t.bb[0]), t.bb[1] + f * (t.bb[3] - t.bb[1])];
      const q = X.P(c), sc = w.toClient(q);
      const el = document.elementFromPoint(sc.x, sc.y);
      if (el && !el.closest('g[data-kind="plabel"]') && w.ductAt(q)?.target === t) return { x: sc.x, y: sc.y, key: t.key, ref: t.ref, at: c };
    }
  }
  return null;
}, sel);
/**
 * A clear spot on the plan: inside its crop, no duct within `room` inches of plan, and the square from 60" before it to
 * 130" past it all on the sheet itself (no panel, no dialog over it): its plan point.
 */
const clearSpot = (room = 30) => ws((rm) => {
  const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), d = w.viewData.get(v.id), X = w.xfs.get(v.id);
  const T = w.engine.pickOfTakeoff();
  const r = w.wrap.getBoundingClientRect();
  const b = d.bbox;
  const onSheet = (pp) => {
    if (pp[0] < b[0] || pp[0] > b[2] || pp[1] < b[1] || pp[1] > b[3]) return false;
    const sc = w.toClient(X.P(pp));
    if (sc.x < r.left + 20 || sc.x > r.right - 20 || sc.y < r.top + 20 || sc.y > r.bottom - 20) return false;
    const el = document.elementFromPoint(sc.x, sc.y);
    // (not under the nav bar either: it sits on the sheet, and grew in 0.75.0)
    return !!el && w.wrap.contains(el) && !el.closest('g[data-kind="plabel"]') && !el.closest('#dw-navbar');
  };
  for (let fy = 0.1; fy <= 0.9; fy += 0.04) for (let fx = 0.08; fx <= 0.7; fx += 0.04) {
    const p = [b[0] + fx * (b[2] - b[0]), b[1] + fy * (b[3] - b[1])];
    const far = T.every((t) => p[0] + 130 < t.bb[0] - rm || p[0] - 60 > t.bb[2] + rm || p[1] + 130 < t.bb[1] - rm || p[1] - 60 > t.bb[3] + rm);
    if (!far) continue;
    let ok = true;
    for (let dx = -60; dx <= 130 && ok; dx += 19) for (let dy = -60; dy <= 130 && ok; dy += 19) ok = onSheet([p[0] + dx, p[1] + dy]);
    if (ok) return p;
  }
  return null;
}, room);
const keys = async (s) => { for (const c of s) { await page.keyboard.type(c); await wait(60); } };

try {
  // ── the takeoff, its sheet, and its shop drawing ──
  await run('takeoff.open');
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'the sample set\'s takeoff opens in TAKEOFF');
  await ws(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  await call('takeoff', { action: 'all' });
  await wait(500);
  await run('drawing.newShop');
  await waitModal('NEW SHOP DRAWING');
  await press(/^NEW SHOP DRAWING$/, 'OK');
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await bgRead();
  await settle();
  {
    const s = await spot({ key: 'run:SA-1', ref: { run: 'SA-1', kind: 'straight', seg: 0 } });
    await ws(([x, y]) => { const w = window.jdcad.drawingWs, r = w.wrap.getBoundingClientRect(); w.zoomBy(4, x - r.left, y - r.top); }, [s.x, s.y]);
    await wait(500);
  }

  // ── DRAWING's DUCT tab ──
  check(JSON.stringify(await texts('.tb-tabs .tb-tab')) === JSON.stringify(['DRAWING', 'DUCT', 'DRAFT']), `DRAWING's tabs: DRAWING, DUCT, DRAFT (${await texts('.tb-tabs .tb-tab')})`);
  await page.locator('.tb-tab', { hasText: 'DUCT' }).first().click();
  await wait(300);
  const groups = await ws(() => [...document.querySelectorAll('.tb-group')].filter((g) => g.offsetParent).map((g) => g.dataset.group));
  check(['HVAC', 'RECT', 'ROUND', 'EQUIPMENT', 'EDIT'].every((g) => groups.includes(g)), `the DUCT tab's groups (${groups.join(', ')})`);
  await h.shot('flow78-tab');

  // ── Duct (DT): drawn on the sheet ──
  const n0 = (await runs()).length, st0 = await steps();
  // (with PROPERTIES showing, as it does once a piece is picked: the spot is clear of it too)
  {
    const m = await spot({ key: 'run:SA-1', ref: { run: 'SA-1', kind: 'straight', seg: 0 } });
    await page.mouse.move(m.x, m.y, { steps: 2 });
    await page.mouse.click(m.x, m.y);
    await wait(400);
  }
  const p0 = await clearSpot(12);
  await page.keyboard.press('Escape');
  await wait(200);
  check(!!p0, `a clear spot on the plan (${p0?.map(Math.round)})`);
  await keys('dt');
  await wait(300);
  let tl = await tool();
  check(tl.mod === 'duct' && tl.sheet, `DT: the Duct tool, on the sheet (${JSON.stringify(tl)})`);
  let a = await scr(p0);
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await wait(150);
  check(/^Starts here/.test(await hint()), `its hint: where it starts (${await hint()})`);
  await page.mouse.click(a.x, a.y);
  await wait(150);
  const b = await scr([p0[0] + 60, p0[1]]);
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await wait(400);
  check(await orange() > 2, `the duct it would make is drawn in orange (${await orange()} marks)`);
  check(/click places it/.test(await hint()), `its hint: how long, click places it (${await hint()})`);
  await h.shot('flow78-duct');
  await page.mouse.click(b.x, b.y);
  await wait(150);
  // a length typed: the next point that far along the way the pointer points
  const c = await scr([p0[0] + 60, p0[1] + 30]);
  await page.mouse.move(c.x, c.y, { steps: 3 });
  await wait(200);
  await keys("48");
  check(/^Length: 48/.test(await hint()), `a length typed shows in the hint (${await hint()})`);
  await page.keyboard.press('Enter');
  await wait(200);
  await page.keyboard.press('Enter');
  await settle();
  let R1 = await runs();
  const made = R1.find((r) => !(T.runs || []).some(() => false) && r.n === 3 && Math.abs(r.pts[0][0] - p0[0]) < 2 && Math.abs(r.pts[0][1] - p0[1]) < 2);
  check(R1.length === n0 + 1 && !!made, `Enter ends it: a new duct line of two straights (${R1.length - n0} new)`);
  check(!!made && Math.abs(Math.hypot(made.pts[2][0] - made.pts[1][0], made.pts[2][1] - made.pts[1][1]) - 48) < 0.01, `the typed leg is 48" long (${made && Math.hypot(made.pts[2][0] - made.pts[1][0], made.pts[2][1] - made.pts[1][1])})`);
  check(await steps() === st0 + 1 && /^Duct /.test(await lastStep()), `one undo step (${await lastStep()})`);
  tl = await tool();
  check(!tl.mod && !tl.sheet, 'the tool is done on both sides');
  check(await ws((id) => (window.jdcad.drawingWs.engine.pickOfTakeoff() || []).some((t) => t.key === `run:${id}`), made?.id), 'the sheet draws the new duct (it can be picked)');
  await h.shot('flow78-drawn');

  // ── the connectors: a click on an open end draws on from it ──
  const end = await spot({ key: `run:${made.id}`, ref: { run: made.id, kind: 'straight', seg: 1 } });
  check(!!end, 'a spot on the new duct\'s last straight');
  await page.mouse.move(end.x, end.y, { steps: 3 });
  await wait(150);
  await page.mouse.click(end.x, end.y);
  await wait(300);
  check(await rings() >= 2, `picked: its connectors show, orange rings (${await rings()})`);
  const e1 = await scr(made.pts[2]);
  await page.mouse.move(e1.x, e1.y, { steps: 4 });
  await wait(250);
  check(/click to draw duct on from it/.test(await hint()), `pointing at its open end: drag it to connect it, click to draw on (${await hint()})`);
  await h.shot('flow78-connector');
  await page.mouse.down();
  await page.mouse.up();
  await wait(300);
  tl = await tool();
  check(tl.mod === 'duct' && tl.sheet, `a click on it: Duct from that end (${JSON.stringify(tl)})`);
  const e2 = await scr([made.pts[2][0] + 36, made.pts[2][1]]);
  await page.mouse.move(e2.x, e2.y, { steps: 4 });
  await wait(250);
  await page.mouse.click(e2.x, e2.y);
  await wait(150);
  await page.keyboard.press('Enter');
  await settle();
  check((await runs()).find((r) => r.id === made.id)?.n === 4, `it carries the line on: ${made.id} has one more straight (${(await runs()).find((r) => r.id === made.id)?.n} points)`);
  await undo();
  check((await runs()).find((r) => r.id === made.id)?.n === 3, 'Undo');

  // ── Esc stops a tool on both sides ──
  await keys('dt');
  await wait(250);
  await page.keyboard.press('Escape');
  await wait(250);
  tl = await tool();
  check(!tl.mod && !tl.sheet, `Esc: no tool on either side (${JSON.stringify(tl)})`);

  // ── Fill Between Two Ends (F2E): a second line beside the first, then the two joined ──
  const q0 = [p0[0], p0[1] - 40];
  await keys('dt');
  await wait(250);
  a = await scr(q0);
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await page.mouse.click(a.x, a.y);
  const q1 = await scr([q0[0] + 50, q0[1]]);
  await page.mouse.move(q1.x, q1.y, { steps: 4 });
  await wait(200);
  await page.mouse.click(q1.x, q1.y);
  await page.keyboard.press('Enter');
  await settle();
  const R2 = await runs();
  const second = R2.find((r) => !R1.some((x) => x.id === r.id));
  check(!!second && R2.length === R1.length + 1, `a second line beside it (${second?.id})`);
  await page.mouse.move(10, 10);
  await keys('f2e');
  await wait(300);
  tl = await tool();
  check(tl.mod === 'fill' && tl.sheet, `F2E: Fill Between Two Ends, on the sheet (${JSON.stringify(tl)})`);
  check(await rings() >= 4, `every open end shows (${await rings()})`);
  const f1 = await scr(second.pts[second.pts.length - 1]);
  await page.mouse.move(f1.x, f1.y, { steps: 3 });
  await wait(200);
  await page.mouse.click(f1.x, f1.y);
  await wait(200);
  const f2 = await scr(made.pts[2]);
  await page.mouse.move(f2.x, f2.y, { steps: 4 });
  await wait(500);
  check(await orange() > 3 && /click to join them/.test(await hint()), `the fill is drawn as it will be (${await hint()})`);
  await h.shot('flow78-fill');
  await page.mouse.click(f2.x, f2.y);
  await settle();
  const R3 = await runs();
  check(R3.length === R2.length - 1 && /^Fill between /.test(await lastStep()), `the two lines are one (${await lastStep()}, ${R2.length} -> ${R3.length} lines)`);
  await undo();
  check((await runs()).length === R2.length, 'Undo');

  // ── a DUCT tab fitting on the sheet: Rect Tee clicked on a straight ──
  const main = await spot({ key: 'run:SA-1', ref: { run: 'SA-1', kind: 'straight', seg: 0 } });
  const st1 = await steps();
  await run('dw.fit.tee');
  await wait(400);
  tl = await tool();
  check(tl.sheet && !!tl.mod, `Rect Tee: TAKEOFF's tool on the sheet (${JSON.stringify(tl)})`);
  await page.mouse.move(main.x, main.y + 3, { steps: 4 });
  await wait(300);
  await page.mouse.click(main.x, main.y + 3);
  await settle();
  // (a fitting's dialog may stay for more: OK ends it)
  if ((await tool()).mod) { await page.keyboard.press('Escape'); await wait(300); }
  check(await steps() === st1 + 1, `a click on the straight places it, one undo step (${await lastStep()})`);
  await undo();

  // ── the right-click on a duct: draw from it; the plan's own menu ──
  const st2 = await spot({ key: `run:${made.id}`, ref: { run: made.id, kind: 'straight', seg: 1 } });
  await page.mouse.move(st2.x, st2.y, { steps: 3 });
  await wait(150);
  await page.mouse.click(st2.x, st2.y, { button: 'right' });
  await wait(300);
  let M = await menu();
  check(['Draw Duct from Here', 'Fill Between Two Ends', 'Add Branch Here', 'Copy'].every((x) => M.includes(x)), `the right-click draws from it (${M.join(' | ')})`);
  await clickMenu('Add Branch Here');
  await wait(300);
  tl = await tool();
  check(tl.mod === 'draw' && tl.sheet, `Add Branch Here: the branch is drawn from the spot (${JSON.stringify(tl)})`);
  await page.keyboard.press('Escape');
  await wait(250);
  const off = await scr([p0[0] - 20, p0[1] + 60]);
  await page.mouse.move(off.x, off.y, { steps: 3 });
  await page.mouse.click(off.x, off.y, { button: 'right' });
  await wait(300);
  M = await menu();
  check(['Duct', 'Duct Fitting', 'Flex Duct', 'Air Device', 'Unit', 'Fill Between Two Ends'].every((x) => M.includes(x)), `the plan's own right-click offers the tools (${M.join(' | ')})`);
  await page.keyboard.press('Escape');
  await wait(200);

  // ── Ctrl+C, Ctrl+V on the sheet ──
  await page.mouse.click(st2.x, st2.y);
  await wait(250);
  await page.keyboard.press('Control+c');
  await wait(200);
  const pv = await scr([p0[0] + 20, p0[1] + 90]);
  await page.mouse.move(pv.x, pv.y, { steps: 4 });
  await wait(200);
  await page.keyboard.press('Control+v');
  await wait(300);
  tl = await tool();
  check(tl.mod === 'paste' && tl.sheet, `Ctrl+V: the copies follow the pointer on the sheet (${JSON.stringify(tl)})`);
  const n4 = (await runs()).length;
  await page.mouse.move(pv.x + 30, pv.y, { steps: 3 });
  await wait(300);
  await page.mouse.click(pv.x + 30, pv.y);
  await settle();
  check((await runs()).length === n4 + 1 && /^Paste /.test(await lastStep()), `a click puts the copy there (${await lastStep()})`);

  await undo();

  // ── a connector dragged: the open end onto nothing stretches its straight ──
  const d2 = (await runs()).find((r) => r.id === second.id);
  const mid2 = await spot({ key: `run:${second.id}`, ref: { run: second.id, kind: 'straight', seg: 0 } });
  await page.mouse.move(mid2.x, mid2.y, { steps: 3 });
  await page.mouse.click(mid2.x, mid2.y);
  await wait(300);
  const g0 = await scr(d2.pts[1]);
  await page.mouse.move(g0.x, g0.y, { steps: 4 });
  await wait(250);
  await page.mouse.down();
  const g1 = await scr([d2.pts[1][0] + 30, d2.pts[1][1]]);
  await page.mouse.move(g1.x, g1.y, { steps: 8 });
  await wait(400);
  check(await orange() > 0 && /let go to make it/.test(await hint()), `dragged: what it would make is drawn, the hint says so (${await hint()})`);
  await h.shot('flow78-drag');
  await page.mouse.up();
  await settle();
  const d3 = (await runs()).find((r) => r.id === second.id);
  check(/^Move SA-D2's end$/.test(await lastStep()) && d3.pts[1][0] - d2.pts[1][0] > 20, `let go on nothing: the straight stretches (${await lastStep()}, ${Math.round(d3.pts[1][0] - d2.pts[1][0])}")`);
  await undo();

  // ── a DUCT tab elbow on an open end ──
  const st3 = await steps();
  await run('dw.fit.radiusElbow');
  await wait(300);
  const el = await scr([d2.pts[1][0] + 4, d2.pts[1][1] + 8]);
  await page.mouse.move(el.x, el.y, { steps: 4 });
  await wait(300);
  await page.mouse.click(el.x, el.y);
  await settle();
  if ((await tool()).mod) { await page.keyboard.press('Escape'); await wait(300); }
  check(await steps() === st3 + 1 && (await runs()).find((r) => r.id === second.id)?.n > 2, `Radius Elbow on the open end: placed with a short straight on (${await lastStep()})`);
  await undo();

  // ── Air Device (AT), then Flex (FD) to it from the duct ──
  const nT = await ws(() => window.jdcad.takeoffWs.job.terminals.length);
  await page.mouse.move(10, 300);
  await keys('at');
  await waitModal('AIR DEVICE').catch(() => {});
  await wait(300);
  tl = await tool();
  check(tl.mod === 'device' || (tl.sheet && !!tl.mod), `AT: Air Device on the sheet (${JSON.stringify(tl)})`);
  const ad = await scr([p0[0] - 30, p0[1] + 110]);
  await page.mouse.move(ad.x, ad.y, { steps: 4 });
  await wait(300);
  await page.mouse.click(ad.x, ad.y);
  await settle();
  check(await ws(() => window.jdcad.takeoffWs.job.terminals.length) === nT + 1, `a click puts one in (${await lastStep()})`);
  await page.keyboard.press('Escape');
  await wait(300);
  const tag = await ws(() => window.jdcad.takeoffWs.job.terminals.at(-1).tag);
  await keys('fd');
  await wait(400);
  tl = await tool();
  check(tl.sheet && /flex/.test(tl.mod || ''), `FD: Flex on the sheet (${JSON.stringify(tl)})`);
  const fx = await spot({ key: `run:${second.id}`, ref: { run: second.id, kind: 'straight', seg: 0 } });
  if (/click the diffuser or grille/i.test(await hint())) {
    await page.mouse.move(ad.x, ad.y, { steps: 3 });
    await page.mouse.click(ad.x, ad.y);
    await wait(300);
  }
  await page.mouse.move(fx.x, fx.y, { steps: 4 });
  await wait(300);
  await page.mouse.click(fx.x, fx.y);
  await settle();
  const fed = await ws((t) => window.jdcad.takeoffWs.job.terminals.find((x) => x.tag === t)?.feed || null, tag);
  check(!!fed && JSON.stringify(fed).includes(second.id), `flex from ${second.id} feeds ${tag} (${await lastStep()})`);
  if ((await tool()).mod) { await page.keyboard.press('Escape'); await wait(300); }

  // ── TAKEOFF has Fill Between Two Ends too (MODIFY > DUCT), every open end shown in 3D ──
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await page.waitForFunction(() => window.jdcad.workspace === 'takeoff' && window.jdcad.takeoffWs.active, null, { timeout: 15000 });
  await wait(500);
  check(await ws(() => window.jdcad.takeoffWs.mod.onSheet == null), 'in TAKEOFF the tools are the 3D view\'s again');
  await run('takeoff.fill');
  await wait(400);
  check(await ws(() => window.jdcad.takeoffWs.mod.tool?.kind) === 'fill', 'TAKEOFF: Fill Between Two Ends');
  check(await ws(() => window.jdcad.takeoffWs.mod.connGroup.children.length) >= 2, `its open ends drawn in 3D (${await ws(() => window.jdcad.takeoffWs.mod.connGroup.children.length)})`);
  await page.keyboard.press('Escape');
  await wait(300);
  check(await ws(() => !window.jdcad.takeoffWs.mod.tool), 'Esc stops it');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow78 threw: ${e.stack || e}`);
}
await h.close();
