// Fix it on the sheet, update B2 (0.71.0): the MODIFY tools on a shop drawing's Duct Plan, as a user on the made-up sample set
// (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine, its shop drawing made by New Shop
// Drawing), on free duct lines drawn in a clear part of the plan:
//   - DRAWING > DUCT > MODIFY: Move, Copy, Rotate, Mirror, Align, Offset, Array, Trim/Extend to Corner
//   - Move (MV) with a typed distance, Copy (CO), Rotate (RO) with a typed angle, Mirror about a duct (MM), Align (AL) one
//     duct's wall to another's, Offset (OF), Array (AR), Trim/Extend to Corner (TR), Trim/Extend to Duct, Create Similar
//     (CS), Pin (PN) refusing a move and Unpin (UP), a picked piece dragged with a distance typed, the arrow keys
//   - the right-click's MODIFY items; PROPERTIES' Move is the sheet's own now; TAKEOFF's Pin / Unpin
//   - each one undo step; no console errors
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
 * 200" past it all on the sheet itself (no panel, no dialog over it): its plan point.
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
    const far = T.every((t) => p[0] + 200 < t.bb[0] - rm || p[0] - 60 > t.bb[2] + rm || p[1] + 200 < t.bb[1] - rm || p[1] - 70 > t.bb[3] + rm);
    if (!far) continue;
    let ok = true;
    for (let dx = -60; dx <= 200 && ok; dx += 19) for (let dy = -70; dy <= 200 && ok; dy += 19) ok = onSheet([p[0] + dx, p[1] + dy]);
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

  // ── DRAWING > DUCT > MODIFY ──
  await page.locator('.tb-tab', { hasText: 'DUCT' }).first().click();
  await wait(300);
  const groups = await ws(() => [...document.querySelectorAll('.tb-group')].filter((g) => g.offsetParent).map((g) => g.dataset.group));
  check(groups.includes('MODIFY'), `the DUCT tab has MODIFY (${groups.join(', ')})`);
  const modBtns = await ws(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.offsetParent && x.dataset.group === 'MODIFY'); return [...(g?.querySelectorAll('[data-cmd]') || [])].map((b) => b.dataset.cmd); });
  check(['dw.move', 'dw.copy', 'dw.rotate', 'dw.mirrorPick', 'dw.align', 'dw.offset', 'dw.array', 'dw.trimCorner'].every((c) => modBtns.includes(c)), `its buttons (${modBtns.join(', ')})`);

  // (a clear spot, found with PROPERTIES showing as it does once a piece is picked)
  {
    const m = await spot({ key: 'run:SA-1', ref: { run: 'SA-1', kind: 'straight', seg: 0 } });
    await page.mouse.move(m.x, m.y, { steps: 2 });
    await page.mouse.click(m.x, m.y);
    await wait(400);
  }
  const p0 = await clearSpot(12);
  check(!!p0, `a clear spot on the plan (${p0?.map(Math.round)})`);
  await page.keyboard.press('Escape');
  await wait(200);
  const P = (dx, dy) => [p0[0] + dx, p0[1] + dy];
  /** A free duct line drawn with Duct through these plan points: its run. */
  const drawLine = async (pts) => {
    const before = new Set((await runs()).map((r) => r.id));
    await page.mouse.move(10, 300);
    await keys('dt');
    await wait(250);
    for (const q of pts) { const s = await scr(q); await page.mouse.move(s.x, s.y, { steps: 3 }); await wait(120); await page.mouse.click(s.x, s.y); await wait(120); }
    await page.keyboard.press('Enter');
    await settle();
    return (await runs()).find((r) => !before.has(r.id)) || null;
  };
  const runById = async (id) => (await runs()).find((r) => r.id === id) || null;
  /** Click a spot on a run's straight (its middle), picking it. */
  const pickRun = async (id, seg = 0) => {
    const s = await spot({ key: `run:${id}`, ref: { run: id, kind: 'straight', seg } });
    await page.mouse.move(s.x, s.y, { steps: 3 });
    await wait(100);
    await page.mouse.click(s.x, s.y);
    await wait(300);
    return s;
  };
  const near = (a, b, t = 0.6) => Math.abs(a - b) <= t;
  const L1 = await drawLine([P(0, 40), P(96, 40)]);
  const L2 = await drawLine([P(0, 0), P(96, 0)]);
  check(!!L1 && !!L2, `two free duct lines to work on (${L1?.id}, ${L2?.id})`);

  // ── Move (MV): from a point, a distance typed ──
  await pickRun(L1.id);
  let st0 = await steps();
  await keys('mv');
  await wait(250);
  let tl = await tool();
  check(tl.mod === 'move2d' && tl.sheet, `MV: Move on the sheet (${JSON.stringify(tl)})`);
  let a = await scr(P(0, 40));
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await wait(150);
  await page.mouse.click(a.x, a.y);
  let b = await scr(P(40, 40));
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await wait(400);
  check(await orange() > 2 && /click puts it there, or type how far/.test(await hint()), `moving: drawn where it goes (${await hint()})`);
  await h.shot('flow79-move');
  await keys('36');
  await page.keyboard.press('Enter');
  await settle();
  let r1 = await runById(L1.id);
  check(near(r1.pts[0][0], P(36, 0)[0]) && near(r1.pts[0][1], P(0, 40)[1]) && await steps() === st0 + 1 && /^Move /.test(await lastStep()), `typed 36": it moved 36" (${await lastStep()}, ${JSON.stringify(r1.pts[0].map(Math.round))})`);
  await undo();

  // ── Copy (CO): a copy where you click, Enter ends ──
  await pickRun(L1.id);
  const n0 = (await runs()).length;
  await keys('co');
  await wait(250);
  a = await scr(P(0, 40));
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await page.mouse.click(a.x, a.y);
  b = await scr(P(0, 80));
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await wait(300);
  await page.mouse.click(b.x, b.y);
  await settle();
  tl = await tool();
  check((await runs()).length === n0 + 1 && tl.mod === 'copy2d', `CO: a copy, and Copy stays on for the next (${await lastStep()})`);
  await page.keyboard.press('Enter');
  await wait(250);
  check(!(await tool()).mod, 'Enter ends it');
  await undo();

  // ── Rotate (RO): the angle typed ──
  await pickRun(L1.id);
  await keys('ro');
  await wait(250);
  check((await tool()).mod === 'rotate2d', 'RO: Rotate');
  await keys('90');
  await page.keyboard.press('Enter');
  await settle();
  r1 = await runById(L1.id);
  const ang = Math.atan2(r1.pts[1][1] - r1.pts[0][1], r1.pts[1][0] - r1.pts[0][0]) * 180 / Math.PI;
  check(near(Math.abs(ang), 90, 0.5) && /^Rotate .*90°$/.test(await lastStep()), `typed 90: turned 90° about its middle (${Math.round(ang)}°, ${await lastStep()})`);
  await undo();

  // ── Mirror - Pick Axis (MM): about the other duct's center line ──
  await pickRun(L1.id);
  const n1 = (await runs()).length;
  await keys('mm');
  await wait(250);
  const ax = await spot({ key: `run:${L2.id}`, ref: { run: L2.id, kind: 'straight', seg: 0 } });
  await page.mouse.move(ax.x, ax.y, { steps: 4 });
  await wait(400);
  check(/Mirror about .*center line/.test(await hint()) && await orange() > 0, `pointing at a duct: its center line, the copy drawn (${await hint()})`);
  await h.shot('flow79-mirror');
  await page.mouse.click(ax.x, ax.y);
  await settle();
  const Rm = await runs();
  const mir = Rm.find((r) => !Rm.slice(0, n1).some((x) => x.id === r.id) && r.id !== L1.id && r.id !== L2.id) || Rm[Rm.length - 1];
  check(Rm.length === n1 + 1 && near(mir.pts[0][1], P(0, -40)[1], 1), `a mirrored copy on the far side (${mir?.id} at ${Math.round(mir?.pts[0][1] - p0[1])}")`);
  await undo();

  // ── Align (AL): L1's bottom wall onto L2's top wall ──
  await page.keyboard.press('Escape');
  await keys('al');
  await wait(250);
  check((await tool()).mod === 'align', 'AL: Align');
  a = await scr(P(48, 4.5));
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await wait(250);
  check(/Align to .*wall/.test(await hint()), `pointing near a duct's side: its wall (${await hint()})`);
  await page.mouse.click(a.x, a.y);
  b = await scr(P(48, 35.5));
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await wait(400);
  check(/wall onto .*wall/.test(await hint()), `then the other duct's wall: how far (${await hint()})`);
  await page.mouse.click(b.x, b.y);
  await settle();
  r1 = await runById(L1.id);
  check(near(r1.pts[0][1] - p0[1], 12, 1), `L1 moved down so its wall is on L2's (its center at ${Math.round((r1.pts[0][1] - p0[1]) * 10) / 10}")`);
  await page.keyboard.press('Escape');
  await undo();

  // ── Offset (OF): a copy 2' over, on the side pointed at ──
  const n2 = (await runs()).length;
  await keys('of');
  await waitModal('OFFSET').catch(() => {});
  await wait(300);
  check((await tool()).mod === 'offset', 'OF: Offset, its window');
  a = await scr(P(48, 44));
  await page.mouse.move(a.x, a.y, { steps: 4 });
  await wait(400);
  check(/2'-0" over/.test(await hint()), `pointing at the duct: the copy 2' over drawn (${await hint()})`);
  await page.mouse.click(a.x, a.y);
  await settle();
  const Ro = await runs();
  const off = Ro.find((r) => !Ro.slice(0, n2).some((x) => x.id === r.id));
  check(Ro.length === n2 + 1 && !!off && near(off.pts[0][1] - p0[1], 64, 1), `a copy 24" above L1 (${off?.id} at ${off && Math.round(off.pts[0][1] - p0[1])}")`);
  await page.keyboard.press('Escape');
  await wait(250);
  await undo();

  // ── Array (AR): three in a row ──
  await pickRun(L1.id);
  const n3 = (await runs()).length;
  await keys('ar');
  await waitModal('ARRAY').catch(() => {});
  await wait(300);
  a = await scr(P(0, 40));
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await page.mouse.click(a.x, a.y);
  b = await scr(P(0, 70));
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await wait(400);
  await page.mouse.click(b.x, b.y);
  await settle();
  check((await runs()).length === n3 + 2 && /^Array 3 of /.test(await lastStep()), `AR: two more, 30" apart (${await lastStep()})`);
  await undo();

  // ── Trim/Extend to Corner (TR) ──
  const L3 = await drawLine([P(0, 140), P(60, 140)]);
  const L4 = await drawLine([P(110, 80), P(110, 120)]);
  const n4 = (await runs()).length;
  await page.mouse.move(10, 300);
  await keys('tr');
  await wait(250);
  check((await tool()).mod === 'trim-corner', 'TR: Trim/Extend to Corner');
  await pickRun(L3.id);
  const s4 = await spot({ key: `run:${L4.id}`, ref: { run: L4.id, kind: 'straight', seg: 0 } });
  await page.mouse.move(s4.x, s4.y, { steps: 4 });
  await wait(400);
  check(/to their corner/.test(await hint()) && await orange() > 0, `the corner drawn (${await hint()})`);
  await page.mouse.click(s4.x, s4.y);
  await settle();
  const Rt = await runs();
  const joined = Rt.find((r) => r.id === L3.id || r.id === L4.id);
  check(Rt.length === n4 - 1 && joined.pts.some((q) => near(q[0], P(110, 0)[0], 0.6) && near(q[1], P(0, 140)[1], 0.6)), `one line, the elbow at the corner (${await lastStep()})`);
  await page.keyboard.press('Escape');
  await wait(200);

  // ── Trim/Extend to Duct: L5 runs on onto L2 and taps it ──
  const L5 = await drawLine([P(50, -60), P(50, -24)]);
  await run('dw.trimToDuct');
  await wait(300);
  await pickRun(L2.id);
  const s5 = await spot({ key: `run:${L5.id}`, ref: { run: L5.id, kind: 'straight', seg: 0 } });
  await page.mouse.move(s5.x, s5.y, { steps: 4 });
  await wait(400);
  await page.mouse.click(s5.x, s5.y);
  await settle();
  const r5 = await runById(L5.id);
  check(!!r5 && (r5.start === 'tap' || r5.end === 'tap'), `L5 taps onto L2 (${await lastStep()}, ${r5?.start}/${r5?.end})`);
  await page.keyboard.press('Escape');
  await wait(250);

  // ── Create Similar (CS) ──
  await pickRun(L1.id);
  await keys('cs');
  await wait(400);
  check((await tool()).mod === 'duct' && await ws(() => window.jdcad.takeoffWs.mod.lastDuct?.size) === '12×10', `CS: Duct, at the picked duct's size (${await ws(() => window.jdcad.takeoffWs.mod.lastDuct?.size)})`);
  await page.keyboard.press('Escape');
  await wait(250);

  // ── Pin (PN): a move is refused; Unpin (UP) ──
  await pickRun(L1.id);
  await keys('pn');
  await settle();
  check(await ws((id) => !!window.jdcad.takeoffWs.job.runs.find((r) => r.id === id)?.pinned, L1.id) && /^Pin /.test(await lastStep()), `PN: pinned (${await lastStep()})`);
  check(await ws(() => document.querySelectorAll('.dw-pin').length) === 1, 'a pin shows on it');
  await h.shot('flow79-pin');
  const before = (await runById(L1.id)).pts;
  await keys('mv');
  await wait(250);
  a = await scr(P(0, 40));
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await page.mouse.click(a.x, a.y);
  b = await scr(P(30, 40));
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await wait(250);
  await page.mouse.click(b.x, b.y);
  await settle();
  check(JSON.stringify((await runById(L1.id)).pts) === JSON.stringify(before) && (await texts('.toast')).some((t) => /is pinned: unpin it first/.test(t)), 'a move of it is refused: it is pinned');
  await pickRun(L1.id);
  await keys('up');
  await settle();
  check(await ws((id) => !window.jdcad.takeoffWs.job.runs.find((r) => r.id === id)?.pinned, L1.id), `UP: unpinned (${await lastStep()})`);

  // ── the piece picked, dragged: a distance typed ──
  const sp = await pickRun(L1.id);
  await page.mouse.move(sp.x, sp.y);
  await page.mouse.down();
  await page.mouse.move(sp.x, sp.y - 12, { steps: 4 });
  await wait(300);
  tl = await tool();
  check(tl.mod === 'piece-drag' && tl.sheet, `pressed and moved: it drags (${JSON.stringify(tl)})`);
  await keys('30');
  await page.keyboard.press('Enter');
  await page.mouse.up();
  await settle();
  r1 = await runById(L1.id);
  check(near(r1.pts[0][1] - p0[1], 70, 1) && /^Move /.test(await lastStep()), `typed 30 while dragging: it moved 30" across (${Math.round(r1.pts[0][1] - p0[1])}", ${await lastStep()})`);
  await undo();

  // ── the arrow keys nudge it ──
  await pickRun(L1.id);
  const y0 = (await runById(L1.id)).pts[0][1];
  await page.keyboard.press('ArrowUp');
  await settle();
  const y1 = (await runById(L1.id)).pts[0][1];
  check(near(Math.abs(y1 - y0), 1, 0.01) && /^Nudge /.test(await lastStep()), `ArrowUp: 1" (${y1 - y0}, ${await lastStep()})`);
  await undo();

  // ── the right-click; PROPERTIES' Move is the sheet's ──
  const rc = await pickRun(L1.id);
  await page.mouse.click(rc.x, rc.y, { button: 'right' });
  await wait(300);
  const M = await menu();
  check(['Move', 'Copy and Move', 'Rotate', 'Mirror', 'Create Similar', 'Pin'].every((x) => M.includes(x)), `the right-click (${M.join(' | ')})`);
  await page.keyboard.press('Escape');
  await wait(200);
  await ws(() => [...document.querySelectorAll('#takeoff-props button')].find((x) => x.textContent === 'Move')?.click());
  await wait(400);
  check(await ws(() => window.jdcad.workspace) === 'drawing' && (await tool()).mod === 'move2d', 'PROPERTIES\' Move: the sheet\'s own Move, on the sheet');
  await page.keyboard.press('Escape');
  await wait(200);
  check(await ws(() => window.jdcad.cmds.has('takeoff.pin') && window.jdcad.cmds.has('takeoff.unpin')), 'TAKEOFF has Pin and Unpin too');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow79 threw: ${e.stack || e}`);
}
await h.close();
