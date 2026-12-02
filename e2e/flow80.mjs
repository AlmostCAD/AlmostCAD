// Drafting on the sheet, update B3 (0.72.0), as a user on the made-up sample set
// (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine, its shop drawing made by New Shop
// Drawing), in a clear part of the duct plan:
//   - DRAWING > DRAFT: LINES, SHAPES, DETAIL, REGION, CONSTRUCT, SYMBOLS, STYLE
//   - Line (DL) with Chain, a typed length and Shift; Rectangle (REC); Circle (CI) with a typed radius; POL / PO told apart;
//     Point; 3-Point Arc; Filled Region picked inside; Hatch; Masking Region drawn; Match Line; Reference Plane; Symbol
//     (SY) fitted to a duct; Boundary (BO); Divide (DIV); Freehand (SK); Construction Line (XL); Fillet Arc
//   - drafting picked by a click, deleted, brought back, dragged; Line Style from its right-click; its edit window
//   - it is on the plan view: it moves with it; the DXF carries it on its layers; each one undo step; no console errors
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './harness.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';

const SET = fs.readFileSync(new URL('../test/fixtures/jdtakeoff/sample-set.pdf', import.meta.url));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }
const OUT = process.env.JDCAD_E2E_OUT || '/tmp';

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
const settle = async () => { await wait(350); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(250); };
const undo = async () => { await page.keyboard.press('Control+z'); await settle(); };
const drafts = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.drawingWs.sheet.drafts || [])));
const toolId = () => ws(() => window.jdcad.drawingWs.tool?.id || null);
const planId = () => ws(() => window.jdcad.drawingWs.sheet.views.find((x) => x.type === 'plan').id);
/** The screen point of a plan point (takeoff inches) on the sheet's duct plan. */
const scr = (p) => ws((pp) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id); return w.toClient(X.P(pp)); }, p);
const keys = async (s, gap = 60) => { for (const c of s) { await page.keyboard.type(c); await wait(gap); } };
/** The tool's options window out of the way (bottom left). */
const parkDialog = () => ws(() => { const p = [...document.querySelectorAll('.fpanel.cmd-dialog')].pop(); if (p) { p.style.left = '6px'; p.style.top = `${Math.max(60, window.innerHeight - p.offsetHeight - 60)}px`; p.style.right = 'auto'; p.style.bottom = 'auto'; } return !!p; });
/** An option of the tool's window: its row's input or select set (by its label). */
const field = (label, value) => ws(([l, v]) => {
  const p = [...document.querySelectorAll('.fpanel.cmd-dialog')].pop();
  const row = [...(p?.querySelectorAll('.drow') || [])].find((r) => r.querySelector(':scope > label')?.textContent === l);
  const el = row?.querySelector('input, select');
  if (!el) return false;
  if (el.type === 'checkbox') { el.checked = !!v; el.dispatchEvent(new Event('change')); } else { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); }
  return true;
}, [label, value]);
/** The input on the row after `label`'s (Radius's value). */
const fieldAfter = (label, value) => ws(([l, v]) => {
  const p = [...document.querySelectorAll('.fpanel.cmd-dialog')].pop();
  const rows = [...(p?.querySelectorAll('.drow') || [])];
  const i = rows.findIndex((r) => r.querySelector(':scope > label')?.textContent === l);
  const el = i >= 0 ? rows[i + 1]?.querySelector('input') : null;
  if (!el) return false;
  el.value = v; el.dispatchEvent(new Event('input'));
  return true;
}, [label, value]);
const segPick = (label) => ws((l) => { const p = [...document.querySelectorAll('.fpanel.cmd-dialog')].pop(); const b = [...(p?.querySelectorAll('.seg button') || [])].find((x) => x.textContent === l); b?.click(); return !!b; }, label);
/** Click plan points one after another (the pointer moved there first). */
const clicks = async (pts, { shift = false } = {}) => {
  for (const q of pts) {
    const s = await scr(q);
    await page.mouse.move(s.x, s.y, { steps: 3 });
    await wait(90);
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.click(s.x, s.y);
    if (shift) await page.keyboard.up('Shift');
    await wait(110);
  }
};
const near = (a, b, t = 0.6) => Math.abs(a - b) <= t;
const nearPt = (p, q, t = 0.6) => near(p[0], q[0], t) && near(p[1], q[1], t);
const newOnes = (before, after) => after.filter((d) => !before.some((b) => b.id === d.id));
/** A clear spot on the plan (as flow79's): its plan point. */
const clearSpot = (room = 30) => ws((rm) => {
  const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), d = w.viewData.get(v.id), X = w.xfs.get(v.id);
  const Tg = w.engine.pickOfTakeoff();
  const r = w.wrap.getBoundingClientRect();
  const b = d.bbox;
  const onSheet = (pp) => {
    if (pp[0] < b[0] || pp[0] > b[2] || pp[1] < b[1] || pp[1] > b[3]) return false;
    const sc = w.toClient(X.P(pp));
    if (sc.x < r.left + 30 || sc.x > r.right - 30 || sc.y < r.top + 30 || sc.y > r.bottom - 30) return false;
    const el = document.elementFromPoint(sc.x, sc.y);
    // (not under the nav bar either: it sits on the sheet, and grew in 0.75.0)
    return !!el && w.wrap.contains(el) && !el.closest('g[data-kind="plabel"]') && !el.closest('#dw-navbar');
  };
  for (let fy = 0.1; fy <= 0.9; fy += 0.04) for (let fx = 0.08; fx <= 0.7; fx += 0.04) {
    const p = [b[0] + fx * (b[2] - b[0]), b[1] + fy * (b[3] - b[1])];
    const far = Tg.every((t) => p[0] + 200 < t.bb[0] - rm || p[0] - 20 > t.bb[2] + rm || p[1] + 290 < t.bb[1] - rm || p[1] - 20 > t.bb[3] + rm);
    if (!far) continue;
    let ok = true;
    for (let dx = -20; dx <= 200 && ok; dx += 19) for (let dy = -20; dy <= 290 && ok; dy += 19) ok = onSheet([p[0] + dx, p[1] + dy]);
    if (ok) return p;
  }
  return null;
}, room);
/** A spot on a duct straight no label covers (as flow77's). */
const spot = (sel) => ws((s) => {
  const w = window.jdcad.drawingWs, Tg = w.engine.pickOfTakeoff(), v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const t = Tg.find((x) => !x.joint && x.key === s.key && same(x.ref, s.ref));
  if (!t) return null;
  const wide = t.bb[2] - t.bb[0] >= t.bb[3] - t.bb[1];
  for (const f of [0.5, 0.35, 0.65, 0.2, 0.8, 0.42, 0.58]) {
    for (const g of [0.5, 0.3, 0.7]) {
      const c = wide ? [t.bb[0] + f * (t.bb[2] - t.bb[0]), t.bb[1] + g * (t.bb[3] - t.bb[1])] : [t.bb[0] + g * (t.bb[2] - t.bb[0]), t.bb[1] + f * (t.bb[3] - t.bb[1])];
      const q = X.P(c), sc = w.toClient(q);
      const el = document.elementFromPoint(sc.x, sc.y);
      if (el && !el.closest('g[data-kind="plabel"]') && w.ductAt(q)?.target === t) return { x: sc.x, y: sc.y, at: c };
    }
  }
  return null;
}, sel);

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
  const PLAN = await planId();

  // ── DRAWING > DRAFT ──
  await page.locator('.tb-tab', { hasText: 'DRAFT' }).first().click();
  await wait(300);
  const groups = await ws(() => [...document.querySelectorAll('.tb-group')].filter((g) => g.offsetParent).map((g) => g.dataset.group));
  check(['LINES', 'SHAPES', 'DETAIL', 'REGION', 'CONSTRUCT', 'SYMBOLS', 'STYLE'].every((g) => groups.includes(g)), `the DRAFT tab's groups (${groups.join(', ')})`);
  const cmds = await ws(() => [...window.jdcad.cmds.keys()].filter((k) => k.startsWith('dw.dl.')));
  check(cmds.length >= 45, `every drafting tool is a command (${cmds.length})`);

  // zoomed in on a clear part of the plan
  {
    const p = await clearSpot(10);
    const s = await scr(p);
    await ws(([x, y]) => { const w = window.jdcad.drawingWs, r = w.wrap.getBoundingClientRect(); w.zoomBy(3, x - r.left, y - r.top); }, [s.x, s.y]);
    await wait(500);
  }
  const p0 = await clearSpot(10);
  check(!!p0, `a clear spot on the plan (${p0?.map(Math.round)})`);
  const P = (dx, dy) => [p0[0] + dx, p0[1] + dy];
  await page.mouse.move(10, 300);

  // ── Line (DL): Chain, then Esc ──
  let before = await drafts();
  let n0 = await steps();
  await keys('dl');
  await wait(300);
  check(await toolId() === 'dw.dl.line', 'DL starts Line');
  await parkDialog();
  // (the plan's own lines are everywhere: the clicks go where they are put, F3 turning the snaps off)
  await page.keyboard.press('F3');
  await wait(150);
  check(/snaps off/.test(await ws(() => window.jdcad.ui.hint.textContent)), 'F3: snaps off, the hint says so');
  await clicks([P(0, 0), P(60, 0), P(60, 40)]);
  await page.keyboard.press('Escape');
  await settle();
  let made = newOnes(before, await drafts());
  check(made.length === 2 && made.every((d) => d.kind === 'line' && d.view === PLAN), `a chain of 2 lines on the plan view (${made.map((d) => `${d.kind} on ${d.view}`).join(', ')} / ${PLAN})`);
  check(made.length === 2 && nearPt(made[0].a, P(0, 0)) && nearPt(made[0].b, P(60, 0)) && nearPt(made[1].b, P(60, 40)), `where they were clicked (plan inches): ${JSON.stringify(made.map((d) => [d.a, d.b].map((q) => [q[0] - p0[0], q[1] - p0[1]].map((v) => +v.toFixed(2)))))}`);
  check(await steps() === n0 + 1 && await lastStep() === 'Lines', `one undo step: ${await lastStep()}`);
  const LINE1 = made[0];

  // a typed length
  before = await drafts();
  await clicks([P(0, 60)]);
  { const s = await scr(P(40, 61)); await page.mouse.move(s.x, s.y, { steps: 3 }); await wait(100); }
  await keys("3'");
  await page.keyboard.press('Enter');
  await wait(200);
  await page.keyboard.press('Escape');
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && near(Math.hypot(made[0].b[0] - made[0].a[0], made[0].b[1] - made[0].a[1]), 36, 0.01), `3' typed: a line 36" long (${made[0] && Math.hypot(made[0].b[0] - made[0].a[0], made[0].b[1] - made[0].a[1]).toFixed(2)})`);
  const TYPED = made[0];
  // Shift: straight across
  before = await drafts();
  await clicks([P(80, 60)]);
  await clicks([P(140, 66)], { shift: true });
  await page.keyboard.press('Escape');
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && near(made[0].a[1], made[0].b[1], 1e-6), 'Shift holds it straight across');
  await page.keyboard.press('Escape');
  await wait(200);
  check(await toolId() === null, 'Esc again: the tool ends');

  // ── Rectangle (REC) and Circle (CI) with a typed radius ──
  before = await drafts();
  await keys('rec');
  await wait(300);
  check(await toolId() === 'dw.dl.rect', 'REC starts Rectangle');
  await parkDialog();
  await clicks([P(80, 0), P(140, 40)]);
  await settle();
  made = newOnes(before, await drafts());
  const RECT = made[0];
  check(made.length === 1 && RECT.kind === 'pline' && RECT.closed && RECT.shape === 'rect' && RECT.pts.length === 4, 'a closed rectangle');
  await page.keyboard.press('Escape');
  before = await drafts();
  await keys('ci');
  await wait(300);
  await parkDialog();
  await clicks([P(110, 80)]);
  { const s = await scr(P(125, 80)); await page.mouse.move(s.x, s.y, { steps: 3 }); await wait(100); }
  await keys("1'");
  await page.keyboard.press('Enter');
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && made[0].kind === 'circle' && near(made[0].r, 12, 1e-6) && nearPt(made[0].c, P(110, 80)), `CI and 1' typed: a circle 12" in radius (${made[0]?.r})`);
  const CIRCLE = made[0];
  await page.keyboard.press('Escape');

  // ── POL and PO: the longer key waits for its last letter ──
  await keys('pol');
  await wait(300);
  check(await toolId() === 'dw.dl.polygon', 'POL starts Polygon (not Point)');
  await page.keyboard.press('Escape');
  await wait(200);
  await keys('po');
  await wait(1000);
  check(await toolId() === 'dw.dl.point', 'PO, and a moment: Point');
  await parkDialog();
  before = await drafts();
  await clicks([P(160, 100)]);
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && made[0].kind === 'point', 'a point');
  await page.keyboard.press('Escape');

  // ── 3-Point Arc ──
  before = await drafts();
  await run('dw.dl.arc3');
  await wait(300);
  await parkDialog();
  await clicks([P(0, 150), P(20, 170), P(40, 150)]);
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && made[0].kind === 'arc' && near(made[0].r, 20, 0.05), `a 3-point arc (r ${made[0]?.r?.toFixed(2)}, c ${made[0] && [made[0].c[0] - p0[0], made[0].c[1] - p0[1]].map((v) => v.toFixed(2))})`);
  await page.keyboard.press('Escape');

  // ── Filled Region picked inside the rectangle; Hatch; Masking Region drawn ──
  before = await drafts();
  await run('dw.dl.region');
  await wait(300);
  await parkDialog();
  check(await segPick('Pick Inside'), 'Filled Region: Pick Inside');
  await clicks([P(110, 20)]);
  await settle();
  made = newOnes(before, await drafts());
  const inRect = (pts) => pts.every((q) => q[0] >= P(80, 0)[0] - 0.6 && q[0] <= P(140, 0)[0] + 0.6 && q[1] >= P(0, 0)[1] - 0.6 && q[1] <= P(0, 40)[1] + 0.6);
  check(made.length === 1 && made[0].kind === 'region' && made[0].fill === 'solid' && made[0].loops.length >= 1 && inRect(made[0].loops[0].pts), `a filled region inside the rectangle (${made[0]?.loops?.[0]?.pts?.length} corners: ${JSON.stringify(made[0]?.loops?.[0]?.pts?.slice(0, 8).map((q) => [q[0] - p0[0], q[1] - p0[1]].map((v) => +v.toFixed(1))))}; the rectangle ${JSON.stringify(RECT.pts.map((q) => [q[0] - p0[0], q[1] - p0[1]].map((v) => +v.toFixed(1))))})`);
  await page.keyboard.press('Escape');
  before = await drafts();
  await run('dw.dl.hatch');
  await wait(300);
  await parkDialog();
  await clicks([P(100, 30)]);
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && made[0].fill === 'diagonalUp' && made[0].edge === 'none', 'Hatch: picked inside, Diagonal up, no line round it');
  await page.keyboard.press('Escape');
  before = await drafts();
  await run('dw.dl.mask');
  await wait(300);
  await parkDialog();
  await clicks([P(0, 100), P(40, 100), P(40, 130)]);
  await page.keyboard.press('Enter');
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && made[0].mask === true && made[0].loops[0].pts.length === 3, 'a masking region drawn round three corners');
  const masked = await ws((id) => { const g = document.querySelector(`g[data-kind="draft"][data-id="${id}"]`); return { n: g ? g.querySelectorAll('path.mask').length : -1, html: g ? g.outerHTML.slice(0, 300) : 'none', ids: [...document.querySelectorAll('g[data-kind="draft"]')].map((x) => x.getAttribute('data-id')).slice(-4) }; }, made[0]?.id);
  check(masked.n === 1, `it is white on the sheet (${JSON.stringify(masked)})`);
  await page.keyboard.press('Escape');

  // ── Match Line, Reference Plane ──
  before = await drafts();
  await run('dw.dl.matchline');
  await wait(300);
  await parkDialog();
  await clicks([P(0, 190), P(80, 190)]);
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && made[0].kind === 'matchline' && /^MATCH LINE - SEE SHEET/.test(made[0].text), `a match line with its words ("${made[0]?.text}")`);
  await page.keyboard.press('Escape');
  before = await drafts();
  await keys('rp');
  await wait(300);
  await parkDialog();
  await clicks([P(90, 150), P(140, 150)]);
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && made[0].kind === 'refplane', 'RP: a reference plane');
  await page.keyboard.press('Escape');

  // ── Symbol (SY): a damper fitted to a duct ──
  {
    const sp = await spot({ key: 'run:SA-1', ref: { run: 'SA-1', kind: 'straight', seg: 0 } });
    before = await drafts();
    await keys('sy');
    await wait(300);
    await parkDialog();
    await field('Symbol', 'damper');
    await wait(100);
    if (sp) {
      await page.mouse.move(sp.x, sp.y, { steps: 3 });
      await wait(150);
      await page.mouse.click(sp.x, sp.y);
      await settle();
    }
    made = newOnes(before, await drafts());
    const run1 = await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'SA-1'));
    const u = [run1.pts[1][0] - run1.pts[0][0], run1.pts[1][1] - run1.pts[0][1]];
    const ang = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
    const W = run1.segs[0].size.w;
    check(!!sp && made.length === 1 && made[0].sym === 'damper' && near(made[0].size, W, 0.01) && near(((made[0].ang - ang) % 180 + 180) % 180, 0, 0.5),
      `a damper on SA-1: as wide as it (${made[0]?.size} vs ${W}), along it (${made[0]?.ang?.toFixed(1)} vs ${ang.toFixed(1)})`);
    await page.keyboard.press('Escape');
  }

  // ── picked, deleted, brought back, dragged ──
  await page.keyboard.press('Escape');
  {
    const m = await scr(P(30, 0));
    await page.mouse.move(m.x, m.y, { steps: 3 });
    await wait(150);
    await page.mouse.click(m.x, m.y);
    await wait(300);
    check(await ws((id) => window.jdcad.drawingWs.sel.has(id), LINE1.id), 'a click picks the drafting line');
    await page.keyboard.press('Delete');
    await settle();
    check(!(await drafts()).some((d) => d.id === LINE1.id), 'Delete takes it away');
    await undo();
    check((await drafts()).some((d) => d.id === LINE1.id), 'Undo brings it back');
    // drag it 20" up the plan
    const a = await scr(P(30, 0)), b = await scr(P(30, 20));
    await page.mouse.move(a.x, a.y, { steps: 2 });
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
    await settle();
    const moved = (await drafts()).find((d) => d.id === LINE1.id);
    check(near(moved.a[1] - LINE1.a[1], 20, 0.8) && near(moved.a[0], LINE1.a[0], 0.8), `dragged 20" up (${(moved.a[1] - LINE1.a[1]).toFixed(2)})`);
    await undo();
  }
  // Line Style from its right-click; its edit window
  {
    const m = await scr(P(30, 0));
    await page.mouse.click(m.x, m.y);
    await wait(250);
    await page.mouse.click(m.x, m.y, { button: 'right' });
    await wait(300);
    await page.locator('.menu .menu-item', { hasText: 'Line Style' }).first().hover();
    await wait(500);
    await page.locator('.menu .menu-item', { hasText: 'Wide Lines' }).first().click();
    await settle();
    check((await drafts()).find((d) => d.id === LINE1.id)?.style === 'wide' && await lastStep() === 'Line Style', 'the right-click\'s Line Style: Wide Lines');
    const c = await scr([CIRCLE.c[0] + CIRCLE.r, CIRCLE.c[1]]);
    await page.mouse.dblclick(c.x, c.y);
    await waitModal('CIRCLE');
    await inModal(/^CIRCLE$/, 'const s = [...m.querySelectorAll(".drow")].find((r) => r.querySelector("label")?.textContent === "Line Style")?.querySelector("select"); s.value = "hidden"; return true;');
    await press(/^CIRCLE$/, 'OK');
    await settle();
    check((await drafts()).find((d) => d.id === CIRCLE.id)?.style === 'hidden', 'its edit window: Hidden Lines');
    await page.keyboard.press('Escape');
  }

  // ── Boundary (BO), Divide (DIV), Freehand (SK), Construction Line (XL) ──
  before = await drafts();
  await keys('bo');
  await wait(300);
  await parkDialog();
  await clicks([P(125, 10)]);
  await settle();
  made = newOnes(before, await drafts());
  check(made.length >= 1 && made[0].kind === 'pline' && made[0].closed && made[0].shape === 'boundary' && inRect(made[0].pts), 'BO: a closed polyline round the area clicked');
  await page.keyboard.press('Escape');
  before = await drafts();
  await keys('div');
  await wait(300);
  await parkDialog();
  await field('Parts', '4');
  await clicks([[(TYPED.a[0] + TYPED.b[0]) / 2 + 3, TYPED.a[1]]]);
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 3 && made.every((d) => d.kind === 'point') && near(made[1].p[0], (TYPED.a[0] + TYPED.b[0]) / 2, 0.05), `DIV 4: three points along the line (${made.length})`);
  await page.keyboard.press('Escape');
  before = await drafts();
  await keys('sk');
  await wait(300);
  await parkDialog();
  {
    const a = await scr(P(150, 150));
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) { const q = await scr(P(150 + i * 3, 150 + 8 * Math.sin(i / 2))); await page.mouse.move(q.x, q.y, { steps: 2 }); }
    await page.mouse.up();
    await settle();
  }
  made = newOnes(before, await drafts());
  check(made.length === 1 && made[0].kind === 'pline' && made[0].shape === 'freehand' && made[0].pts.length >= 3, `SK: a freehand stroke (${made[0]?.pts?.length} points)`);
  await page.keyboard.press('Escape');
  before = await drafts();
  await keys('xl');
  await wait(300);
  await parkDialog();
  await clicks([P(170, 0), P(190, 20)]);
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && made[0].kind === 'xline' && near(made[0].dir[0], Math.SQRT1_2, 0.02) && near(made[0].dir[1], Math.SQRT1_2, 0.02), 'XL: a construction line through the point at 45 degrees');
  await page.keyboard.press('Escape');

  // ── Polyline (PL): a straight, an arc carrying on from it (A), a straight again (L) ──
  before = await drafts();
  await keys('pl');
  await wait(300);
  await parkDialog();
  await clicks([P(100, 200), P(140, 200)]);
  await keys('a');
  await clicks([P(160, 220)]);
  await keys('l');
  await clicks([P(160, 260)]);
  await page.keyboard.press('Enter');
  await settle();
  made = newOnes(before, await drafts());
  check(made.length === 1 && made[0].kind === 'pline' && made[0].pts.length === 4 && near(made[0].bulges[1], Math.tan(Math.PI / 8), 0.01) && !made[0].bulges[0] && !made[0].bulges[2],
    `PL with A and L: a straight, a quarter arc carrying on from it, a straight (${JSON.stringify(made[0]?.bulges?.map((b) => +b.toFixed(3)))})`);
  await page.keyboard.press('Escape');

  // ── Fillet Arc between two lines, Radius 10" ──
  before = await drafts();
  await keys('dl');
  await wait(300);
  await parkDialog();
  await field('Chain', false);
  await clicks([P(0, 220), P(50, 220), P(70, 230), P(70, 280)]);
  await page.keyboard.press('Escape');
  await settle();
  const two = newOnes(before, await drafts());
  check(two.length === 2, 'two lines with Chain off');
  await page.keyboard.press('Escape');
  before = await drafts();
  await run('dw.dl.arcFillet');
  await wait(300);
  await parkDialog();
  await field('Radius', true);
  await fieldAfter('Radius', '10"');
  await clicks([P(25, 220), P(70, 255)]);
  await settle();
  made = newOnes(before, await drafts());
  const after = await drafts();
  const L1 = after.find((d) => d.id === two[0].id), L2 = after.find((d) => d.id === two[1].id);
  check(made.length === 1 && made[0].kind === 'arc' && near(made[0].r, 10, 0.01), `a fillet arc of 10" (${made[0]?.r})`);
  check(L1 && L2 && nearPt(L1.b, P(60, 220), 0.05) && nearPt(L2.b, P(70, 230), 0.05), 'the two lines cut back to the arc');
  await page.keyboard.press('Escape');

  // ── on the plan view: it moves with it ──
  {
    const q0 = await ws((id) => { const w = window.jdcad.drawingWs; const s = w.model.drafts.find((d) => d.id === id); return s.prims[0].a; }, LINE1.id);
    await ws(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); return w.edit('Move', () => { v.at = [v.at[0] + 0.5, v.at[1] + 0.25]; }, { recompute: false }); });
    await settle();
    const q1 = await ws((id) => { const w = window.jdcad.drawingWs; const s = w.model.drafts.find((d) => d.id === id); return s.prims[0].a; }, LINE1.id);
    check(near(q1[0] - q0[0], 0.5, 1e-6) && near(q1[1] - q0[1], 0.25, 1e-6), 'the plan moved half an inch: its drafting went with it');
    await undo();
  }

  // (a picture of the drafting, for a look: flow80-drafting.png)
  if (process.env.JDCAD_E2E_SHOT) {
    // the drafting's area filling the window
    await ws((cp) => {
      const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id), r = w.wrap.getBoundingClientRect();
      const q = X.P(cp), lo = X.P([cp[0] - 115, cp[1] + 165]), hi = X.P([cp[0] + 115, cp[1] - 165]);
      w.zoom = Math.min((r.width - 40) / ((hi[0] - lo[0]) * 96), (r.height - 40) / ((hi[1] - lo[1]) * 96));
      w.pan = [r.width / 2 - q[0] * 96 * w.zoom, r.height / 2 - q[1] * 96 * w.zoom];
      w.applyTransform();
      w.renderOverlay();
    }, P(90, 140));
    await page.mouse.move(5, 5);
    await wait(600);
    await page.screenshot({ path: `${OUT}/flow80-drafting.png` });
  }

  // ── the DXF: on its layers ──
  {
    const file = `${OUT}/flow80-sheet.dxf`;
    // (the test's host hands a file written over as a download)
    const dl = page.waitForEvent('download', { timeout: 20000 });
    const r = await call('export_drawing', { format: 'dxf', path: file, overwrite: true });
    const f = await dl.catch(() => null);
    const t = r?.ok && f ? fs.readFileSync(await f.path(), 'utf8').replace(/\r\n/g, '\n') : '';
    const ents = t.slice(t.indexOf('ENTITIES'));
    const want = ['DRAFT-WIDE', 'DRAFT-THIN', 'DRAFT-HIDDEN', 'DRAFT-FILL', 'DRAFT-HATCH', 'DRAFT-MASK', 'DRAFT-MATCHLINE', 'DRAFT-TEXT'];
    const missing = want.filter((l) => !ents.includes(`\n${l}\n`));
    check(t.length > 0 && !missing.length, `the DXF has the drafting on its layers${missing.length ? ` (missing ${missing.join(', ')}; ${JSON.stringify(r).slice(0, 200)})` : ''}`);
    check(!ents.includes('\nDRAFT-REFPLANE\n'), 'the reference plane stays out of it');
  }

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow80 threw: ${e.stack || e}`);
}
await h.close();
