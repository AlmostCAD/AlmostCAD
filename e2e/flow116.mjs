// The drawing cue on the sheet, 0.108.0 (the red level / green plumb line, its run-on and
// symbol, the angle arc and the length dimension), as a
// user on the made-up sample set's shop drawing:
//   - DRAFT > Line level (eased): the tint, the run-on to the edge of the sheet, the Horizontal symbol, DYN's length on the
//     dimension and its angle on the arc; plumb with ORTHO; a POLAR 45 (no red / green, a neutral guide); a free line (no cue,
//     the arc and dimension only); DYN off (no arc, no dimension); a typed 3'<45 still lands at 45; Esc takes it all away
//   - Dimension's preview: red when horizontal, green when vertical, ink when aligned; the placed dimension is ink
//   - Section View's cut line level: the run-on and symbol beside the orange dash-dot line
//   - Measure: a level leg red with the symbol
//   - nothing of the cue is saved; no console errors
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
const THEME = process.env.E2E_THEME || 'dark';
const SHOTS = process.env.E2E_SHOTS || '';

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

const dims = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.drawingWs.sheet.dims || [])));
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${THEME}.png` }); };
/** What the overlay shows of the cue. */
const cueState = () => ws(() => {
  const q = (s) => [...document.querySelectorAll(s)];
  const run = q('.cue-run')[0];
  const dyn = document.getElementById('dw-dyn');
  const boxes = dyn && dyn.style.display !== 'none' ? [...dyn.querySelectorAll('.dd-part')].map((b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, t: b.textContent }; }) : [];
  const ov = q('svg').filter((s) => s.querySelector('.cue-run, .cue-dim, .cue-arc, .cue-glyph, .cue-band') || s.id === 'dw-overlay' || s.classList.contains('dw-overlay'));
  const html = ov.map((s) => s.outerHTML).join('');
  return {
    run: run ? { stroke: run.getAttribute('stroke'), dash: run.getAttribute('stroke-dasharray') } : null,
    band: q('.cue-band').map((e) => e.getAttribute('stroke')),
    glyph: q('.cue-glyph').map((e) => e.dataset.kind),
    dim: q('.cue-dim').length, arc: q('.cue-arc').length,
    split: !!(dyn && dyn.classList.contains('split') && dyn.style.display !== 'none'),
    boxes,
    green: /#2f8f4e/i.test(html), neutralGuide: /stroke="#7a8794"[^>]*stroke-dasharray/.test(html) || /stroke-dasharray[^>]*stroke="#7a8794"/.test(html),
  };
});
const dimLines = () => ws(() => [...document.querySelectorAll('svg line')].map((l) => l.getAttribute('stroke')).filter((c) => c === '#e0533f' || c === '#3aa655' || c === '#000000'));
const setModes = (m) => ws((mm) => { const d = window.jdcad.prefs.drafting ||= {}; d.modes = { ...(d.modes || {}), ...mm }; window.jdcad.drawingWs.tool?.modesChanged?.(); }, m);
const modes = () => ws(() => ({ ...(window.jdcad.prefs.drafting?.modes || {}) }));
const paperPt = (p) => ws((pp) => window.jdcad.drawingWs.toClient(pp), p);
const mv = async (p) => { const s = await paperPt(p); await page.mouse.move(s.x, s.y, { steps: 4 }); await wait(160); };
const clickAt = async (p) => { await mv(p); const s = await paperPt(p); await page.mouse.click(s.x, s.y); await wait(160); };
const near2 = (a, b, t = 4) => Math.hypot(a.x - b.x, a.y - b.y) <= t;
/** Where the cue says its length and angle go, on the screen. */
const cueSpots = () => ws(() => { const c = window.jdcad.drawingWs.tool?.ctx?.cueNow?.(); if (!c?.cue?.length || !c?.cue?.angle) return null; const w = window.jdcad.drawingWs; return { len: w.toClient(c.cue.length.at), ang: w.toClient(c.cue.angle.at), value: c.cue.angle.value }; });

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
  const pid = await planId();
  // the plan's middle, on the paper: the start of everything below (the snaps off so only the engine's own aids act)
  const P0 = await ws(() => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), d = w.viewData.get(v.id), X = w.xfs.get(v.id); const b = d.bbox; return X.P([(b[0] + b[2]) / 2 - 40, (b[1] + b[3]) / 2]); });
  const at = (dx, dy) => [P0[0] + dx, P0[1] + dy];
  // the test lines' length on the paper: 3" or more, and at least 110 px on the screen (the symbol shows with DYN's boxes only
  // on a line 56 px or longer: src/core/linecue.js CUE_PX.minGlyph)
  const PXIN = await ws(() => 96 * window.jdcad.drawingWs.zoom);
  const R = Math.max(3, 110 / PXIN);
  await setModes({ osnap: false, otrack: false, ortho: false, polar: false, dyn: true, gsnap: false, grid: false });
  const before = await ws(() => JSON.stringify(window.jdcad.drawingWs.sheet));

  // ── DRAFT > Line ──
  await run('dw.dl.line');
  await wait(300);
  await parkDialog();
  await field('Draw On', 'paper');
  await clickAt(at(0, 0));
  await mv(at(R, 0.02));
  let c = await cueState();
  check(c.run?.stroke === '#e0533f' && !!c.run.dash, `a line eased level: the red dashed run-on (${JSON.stringify(c.run)})`);
  check(c.band.includes('#e0533f'), 'the rubber band takes the red tint');
  check(c.glyph.join() === 'horizontal', `the Horizontal symbol (${c.glyph})`);
  check(c.dim >= 1 && c.split && c.boxes.length === 2, `DYN on: the dimension and two boxes (${c.dim}, ${c.boxes.length})`);
  let sp = await cueSpots();
  check(sp && near2(c.boxes[0], sp.len) && near2(c.boxes[1], sp.ang), 'DYN\'s length is on the dimension, its angle on the arc');
  check(sp && sp.value < 0.01, `a level line reads 0 degrees (${sp?.value})`);
  check(/3'-0"|3'|36/.test(c.boxes[0]?.t || '') || (c.boxes[0]?.t || '').length > 0, `the length reads (${c.boxes[0]?.t})`);
  await shot('line-level');
  await mv(at(40 / PXIN, 0.02));
  c = await cueState();
  check(c.run?.stroke === '#e0533f' && c.band.includes('#e0533f') && !c.glyph.length && c.boxes.length === 2, `a 40 px level line with DYN on: red, its run-on and DYN's boxes, no symbol for them to cover (${c.glyph}, ${c.boxes.length})`);
  await mv(at(0.02, R));
  c = await cueState();
  check(c.run?.stroke === '#3aa655' && c.band.includes('#3aa655') && c.glyph.join() === 'vertical', `plumb: green run-on, tint and the Vertical symbol (${c.run?.stroke}, ${c.glyph})`);
  await shot('line-plumb');
  await mv(at(R, R / 2));
  c = await cueState();
  check(!c.run && !c.band.length && !c.glyph.length, 'a free line: no tint, no run-on, no symbol');
  check(c.arc >= 1 && c.dim >= 1, 'a free line with DYN on: the arc and the dimension');
  sp = await cueSpots();
  check(sp && sp.value > 25 && sp.value < 28, `the arc reads the angle, 26.6 (${sp?.value})`);
  await shot('line-free');
  // up and to the left reads 0 to 180 on the pointer's side
  await mv(at(-R, -R / 2));
  sp = await cueSpots();
  check(sp && sp.value > 0 && sp.value <= 180, `a line up and to the left reads ${sp?.value} (0 to 180)`);
  // ORTHO
  await page.keyboard.press('F8'); await wait(120);
  await mv(at(R, 0.7));
  c = await cueState();
  check(c.run?.stroke === '#e0533f' && c.glyph.join() === 'horizontal', 'ORTHO, across: level');
  await mv(at(0.7, R));
  c = await cueState();
  check(c.run?.stroke === '#3aa655' && c.glyph.join() === 'vertical', 'ORTHO, up and down: plumb');
  await shot('line-ortho');
  await page.keyboard.press('F8'); await wait(120);
  // POLAR 45 and 0
  await page.keyboard.press('F10'); await wait(120);
  await mv(at(2, 2.01));
  c = await cueState();
  check(!c.run && !c.band.length && !c.glyph.length, 'POLAR at 45: no red, no green, no symbol');
  check(!c.green && c.neutralGuide, `POLAR's guide is the neutral grey, no green (green ${c.green}, grey ${c.neutralGuide})`);
  await shot('line-polar45');
  await mv(at(R, 0.01));
  c = await cueState();
  check(c.run?.stroke === '#e0533f' && c.glyph.join() === 'horizontal' && !c.green, 'POLAR at 0: the cue draws it (red, symbol), no green guide');
  await page.keyboard.press('F10'); await wait(120);
  // DYN off: the tint, run-on and symbol only
  await page.keyboard.press('F12'); await wait(120);
  await mv(at(R, 0.02));
  c = await cueState();
  check(c.run && c.glyph.join() === 'horizontal' && c.dim === 0 && c.arc === 0 && !c.split && !c.boxes.length, `DYN off: the cue's tint, run-on and symbol, no arc, no dimension, no box (${c.dim}, ${c.arc})`);
  await mv(at(R, R / 2));
  c = await cueState();
  check(!c.run && c.dim === 0 && c.arc === 0, 'DYN off, free: nothing');
  await page.keyboard.press('F12'); await wait(120);
  check((await modes()).dyn === true, 'DYN back on');
  // a typed 3'<45 still lands at 45 (paper inches here: 2"<45)
  await mv(at(3, 1.5));
  await keys('2"<45');
  c = await cueState();
  await page.keyboard.press('Enter'); await wait(250);
  const pts = await ws(() => window.jdcad.drawingWs.tool.ctx.pts.map((p) => [...p]));
  check(pts.length === 2 && Math.abs(Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]) * 180 / Math.PI - 45) < 0.01 && Math.abs(Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) - 2) < 1e-6, `a typed 2"<45 lands at 45 (${JSON.stringify(pts)})`);
  // Esc: the cue is gone
  await page.keyboard.press('Escape'); await wait(150);
  await page.keyboard.press('Escape'); await wait(250);
  c = await cueState();
  check(!c.run && !c.glyph.length && !c.dim && !c.arc && !c.band.length && !c.boxes.length, 'Esc: nothing of the cue is left');
  await ws(() => { window.jdcad.drawingWs.endTool?.(); });

  // ── the same on a Construction Line and an Arrow (their own tools) ──
  for (const [id, title] of [['dw.dl.xline', 'CONSTRUCTION LINE'], ['dw.dl.arrow', 'ARROW']]) {
    await run(id); await wait(300); await parkDialog(); await field('Draw On', 'paper');
    await clickAt(at(0, 0)); await mv(at(R, 0.02));
    c = await cueState();
    check(c.run?.stroke === '#e0533f' && c.glyph.join() === 'horizontal', `${title}: level takes the cue`);
    await ws(() => { window.jdcad.drawingWs.endTool?.(); });
    await wait(150);
  }

  // ── Measure ──
  await run('dw.dm.measure'); await wait(300); await parkDialog();
  await clickAt(at(0, 0)); await mv(at(2.5, 0.02));
  c = await cueState();
  const legs = await ws(() => [...document.querySelectorAll('svg line')].filter((l) => l.getAttribute('stroke-dasharray')).map((l) => l.getAttribute('stroke')));
  check(legs.includes('#e0533f') && c.glyph.join() === 'horizontal' && !c.run, `Measure: a level leg is red with the symbol, no run-on (${legs})`);
  await mv(at(2.5, 1.5));
  c = await cueState();
  check(!c.glyph.length, 'Measure: a slanted leg has no symbol');
  await shot('measure-level');
  await ws(() => { window.jdcad.drawingWs.endTool?.(); });
  await wait(150);

  // ── Dimension: the preview's colour ──
  await run('dw.dim'); await wait(250);
  const pair = await ws(() => {
    const w = window.jdcad.drawingWs, pts = w.snaps.pts.filter((s) => s.view);
    const r = w.wrap.getBoundingClientRect();
    const onScr = (q) => { const c = w.toClient(q); return c.x > r.left + 60 && c.x < r.right - 60 && c.y > r.top + 60 && c.y < r.bottom - 60; };
    for (const a of pts) for (const b of pts) {
      if (a.view !== b.view || !onScr(a.q) || !onScr(b.q)) continue;
      if (Math.abs(a.q[0] - b.q[0]) > 0.8 && Math.abs(a.q[1] - b.q[1]) > 0.8) {
        const x0 = Math.min(a.q[0], b.q[0]), x1 = Math.max(a.q[0], b.q[0]), y0 = Math.min(a.q[1], b.q[1]), y1 = Math.max(a.q[1], b.q[1]);
        if (onScr([x1 + 0.5, y1 + 0.5]) && onScr([(x0 + x1) / 2, y0 - 0.5])) return { a: a.q, b: b.q, x0, x1, y0, y1 };
      }
    }
    return null;
  });
  check(!!pair, 'two points on the plan to dimension');
  if (pair) {
    await clickAt(pair.a); await clickAt(pair.b);
    await mv([(pair.x0 + pair.x1) / 2, pair.y0 - 0.4]);
    let l = await dimLines();
    check(l.length && l.every((x) => x === '#e0533f'), `Dimension placed above: the preview is red (${[...new Set(l)]})`);
    await shot('dim-level');
    await mv([pair.x1 + 0.4, (pair.y0 + pair.y1) / 2]);
    l = await dimLines();
    check(l.length && l.every((x) => x === '#3aa655'), `Dimension placed beside: the preview is green (${[...new Set(l)]})`);
    await shot('dim-plumb');
    await mv([pair.x1 + 0.4, pair.y1 + 0.4]);
    l = await dimLines();
    check(l.length && l.every((x) => x === '#000000'), `Dimension placed off a corner (aligned): the preview is ink (${[...new Set(l)]})`);
    await shot('dim-aligned');
    const nDims = (await dims()).length;
    await mv([(pair.x0 + pair.x1) / 2, pair.y0 - 0.4]);
    const s = await paperPt([(pair.x0 + pair.x1) / 2, pair.y0 - 0.4]);
    await page.mouse.click(s.x, s.y); await settle();
    const after = await dims();
    check(after.length === nDims + 1, 'the dimension is placed');
    const col = await ws(() => { const w = window.jdcad.drawingWs; return JSON.stringify(w.sheet.dims.at(-1)); });
    check(!/e0533f|3aa655|color/i.test(col), 'the placed dimension carries no colour');
    await mv([pair.x1 + 0.4, pair.y1 + 0.4]);
    await ws(() => { window.jdcad.drawingWs.endTool?.(); }); await wait(200);
    const placed = await ws(() => [...document.querySelectorAll('g[data-kind="dim"] line, g[data-kind="dim"] polygon')].map((e) => e.getAttribute('stroke') || e.getAttribute('fill')));
    check(placed.length && placed.every((x) => x === '#000' || x === '#000000' || x === 'none'), `the placed dimension is ink (${[...new Set(placed)]})`);
  }

  // ── Section View's cut line ──
  await run('dv.section', { parent: pid }); await wait(500);
  await clickAt(at(0, 0)); await mv(at(2.5, 0.05));
  c = await cueState();
  const cut = await ws(() => [...document.querySelectorAll('svg line')].filter((l) => l.getAttribute('stroke') === '#d9822b').length);
  check(c.run?.stroke === '#e0533f' && c.glyph.join() === 'horizontal' && cut >= 1, `Section View: the cut line level: the run-on and the symbol beside the orange line (${c.run?.stroke}, ${c.glyph}, ${cut})`);
  await shot('section-level');
  await mv(at(0.05, 2.5));
  c = await cueState();
  check(c.run?.stroke === '#3aa655' && c.glyph.join() === 'vertical', 'Section View: plumb');
  await mv(at(2.5, 1.5));
  c = await cueState();
  check(!c.run && !c.glyph.length, 'Section View: a slanted cut line has no cue');
  await page.keyboard.press('Escape'); await wait(150); await page.keyboard.press('Escape'); await wait(200);
  await ws(() => { window.jdcad.drawingWs.endTool?.(); });
  c = await cueState();
  check(!c.run && !c.glyph.length, 'Esc: the cut line\'s cue is gone');

  // ── nothing of it is saved ──
  const afterS = await ws(() => JSON.stringify(window.jdcad.drawingWs.sheet));
  check(!/cue-|e0533f|3aa655/.test(afterS), 'nothing of the cue is in the sheet');
  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow116 threw: ${e.stack || e}`);
}
await h.close();
