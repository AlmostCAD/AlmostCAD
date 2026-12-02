// Single line or double line per view, update E2 (0.82.0, item E of the shop drawing roadmap: single line or double
// line per view, for overall and key plans), as a user on the made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf:
// M-101 read by AlmostTakeoff's engine, one of its duct lines made lined, its shop drawing made by New Shop Drawing):
//   - Detail Level on the DUCT tab's VIEW group, the sheet's nav bar and a duct plan's right-click
//   - Coarse: the duct single line (about half the line of double line), no dashed duct under another, its labels still
//     placed; one undo step; Edit View has the level
//   - Fine: a lined duct's liner dashed inside its walls; Medium: back to double line
//   - the title block's key plan single line (open lines), or double line from Document Settings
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
// (one duct line lined, 1" liner: what Fine draws inside its walls)
const lined = (T.runs || []).find((r) => r.id === 'SA-1');
if (lined) { lined.walls = lined.sizes.map(() => 'lined'); lined.liners = lined.sizes.map(() => 1); }

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(250); };
const settle = async () => { await wait(300); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(250); };
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const esc = async (n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press('Escape'); await wait(150); } };
const menuLabels = () => ws(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => ({ t: r.textContent.trim(), on: r.classList.contains('checked') })));
const sheetSvg = () => ws(() => window.jdcad.drawingWs.paperEl.querySelector('svg')?.outerHTML || '');
// the duct plan as drawn: how many polylines of each kind, and the length (paper inches) of its duct lines
const planData = () => ws(() => {
  const w = window.jdcad.drawingWs;
  const v = w.sheet.views.find((x) => x.type === 'plan');
  const d = v && w.viewData?.get(v.id);
  if (!d) return null;
  const len = (list) => (list || []).reduce((s, pl) => { for (let k = 0; k + 3 < pl.length; k += 2) s += Math.hypot(pl[k + 2] - pl[k], pl[k + 3] - pl[k + 1]); return s; }, 0);
  return { level: v.detailLevel || 'medium', detail: d.detail, n: Object.fromEntries(Object.entries(d.curves).map(([k, l]) => [k, l.length])), visLen: len(d.curves.visible), labels: (d.labels || []).length, err: d.bgError || d.error || null };
});

try {
  // ── the sample set's shop drawing ──
  await run('takeoff.open');
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'the sample set\'s takeoff opens in TAKEOFF (SA-1 lined)');
  await ws(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  await call('takeoff', { action: 'all' });
  await wait(500);
  check(await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'SA-1')?.segs.every((s) => s.wall === 'lined')), 'SA-1 is lined');
  await run('drawing.newShop');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 15000 });
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'NEW SHOP DRAWING'); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); });
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
  await settle();
  await ws(() => window.jdcad.setTab('dwduct'));
  await wait(300);
  check(await ws(() => ['dw.detailCoarse', 'dw.detailMedium', 'dw.detailFine'].every((c) => window.jdcad.cmds.get(c))), 'the three Detail Levels are there');
  // (the DUCT tab still fits a 1600 px window: Detail Level is on the nav bar and in VIEW's menu, not a third button)
  const fit = await ws(() => { const p = document.querySelector('.tb-panels'); return p ? { sw: p.scrollWidth, cw: p.clientWidth } : null; });
  check(fit && fit.sw <= fit.cw + 1, `the DUCT tab fits the window (${JSON.stringify(fit)})`);

  const med = await planData();
  const diag = med ? '' : await ws(() => { const w = window.jdcad.drawingWs; return JSON.stringify({ sheets: w.drawing?.sheets.map((s) => s.views.map((v) => v.type)), data: [...(w.viewData?.entries() || [])].map(([k, d]) => [k, Object.keys(d || {}).slice(0, 12), d?.error || null]), lastErr: window.__lastErr || null }); });
  check(med && med.level === 'medium' && med.n.visible > 10 && med.n.thin > 10 && !med.err, `a new duct plan is Medium: double line with its joints (${JSON.stringify(med?.n)}${diag})`);
  if (!med) throw new Error('no duct plan data');
  // the title block's key plan: single line to start (open center lines)
  let svg = await sheetSvg();
  const kp = (s) => (s.match(/data-field="keyplan"[\s\S]*?<\/g>/) || [''])[0];
  check(/<polyline/.test(kp(svg)), 'the key plan draws the job\'s duct');

  // ── Coarse: single line ──
  await run('dw.detailCoarse');
  await settle();
  const co = await planData();
  check(co.level === 'coarse' && co.detail === 'coarse' && /^Detail Level: Coarse$/.test(await lastStep()), `Detail Level: Coarse, one undo step (${await lastStep()})`);
  check(co.n.visible > 0 && co.visLen < med.visLen * 0.7 && co.visLen > med.visLen * 0.3, `single line: about half the duct line of double line (${co.visLen.toFixed(1)}" of ${med.visLen.toFixed(1)}")`);
  check(!co.n.thin || co.n.thin < med.n.thin, `no joints across it (${co.n.thin || 0} thin lines, ${med.n.thin} double line)`);
  check(!co.n.hidden, 'no duct dashed under another: single line breaks it');
  check(co.labels > 0, `its labels still placed (${co.labels})`);
  if (process.env.SHOTS) {
    await ws(() => window.jdcad.drawingWs.fit());
    await wait(600);
    await h.shot('flow90-coarse');
    // up close where SA-1's branches leave it
    const c = await ws(() => { const w = window.jdcad.drawingWs, r = window.jdcad.takeoffWs.job.runs.find((x) => x.id === 'SA-1'); const v = w.sheet.views.find((x) => x.type === 'plan'); return w.xfs.get(v.id).P(r.pts[1]); });
    await ws((q) => window.jdcad.drawingWs.zoomToPaper(q, 5), c);
    await wait(700);
    await h.shot('flow90-coarse-zoom');
    await ws(() => window.jdcad.drawingWs.fit());
    await wait(500);
  }
  // the menus show it lit: DUCT > VIEW's menu
  await ws(() => document.querySelector('.tb-group[data-group="VIEW"] .tb-group-label')?.click());
  await wait(300);
  let ml = await menuLabels();
  check(ml.find((x) => /^Detail Level: Coarse/.test(x.t))?.on && !ml.find((x) => /^Detail Level: Medium/.test(x.t))?.on && ml.some((x) => /^Detail Level: Fine/.test(x.t)), `DUCT > VIEW's menu: Detail Level: Coarse ticked (${ml.slice(0, 4).map((x) => `${x.t}${x.on ? ' *' : ''}`).join(', ')})`);
  await esc(1);
  // the nav bar's button
  const nb = await ws(() => { const b = [...document.querySelectorAll('#dw-navbar .nb-btn')].find((x) => x.querySelector('[data-icon="dw-detail"], .ic-dw-detail') || /Detail Level/.test(x.getAttribute('aria-label') || '') || /Detail Level/.test(x.dataset.tip || '')); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const nbIdx = await ws(() => [...document.querySelectorAll('#dw-navbar .nb-btn')].length);
  if (nb) {
    await page.mouse.click(nb.x, nb.y);
    await wait(300);
    ml = await menuLabels();
    check(ml.length === 3 && ml.some((x) => x.on && /Coarse/.test(x.t)), `the sheet's nav bar: Detail Level (${ml.map((x) => x.t).join(', ')})`);
    await esc(1);
  } else {
    // (the button found by its place: the fourth of the bar, before the sunglasses)
    const b4 = await ws(() => { const b = [...document.querySelectorAll('#dw-navbar .nb-btn')][3]; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.click(b4.x, b4.y);
    await wait(300);
    ml = await menuLabels();
    check(ml.length === 3 && ml.some((x) => x.on && /Coarse/.test(x.t)), `the sheet's nav bar (button 4 of ${nbIdx}): Detail Level (${ml.map((x) => x.t).join(', ')})`);
    await esc(1);
  }
  // a duct plan's right-click: Detail Level
  const vbox = await ws(() => { const g = document.querySelector('g[data-kind="view"]'); const r = g.getBoundingClientRect(); return { x: r.left + r.width * 0.08, y: r.top + r.height * 0.08 }; });
  await page.mouse.click(vbox.x, vbox.y, { button: 'right' });
  await wait(350);
  ml = await menuLabels();
  check(ml.some((x) => /^Detail Level/.test(x.t)), `the duct plan's right-click has Detail Level (${ml.map((x) => x.t).slice(0, 8).join(', ')})`);
  await esc(2);
  // Edit View: the level
  await ws(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); w.sel = new Set([v.id]); });
  await run('drawing.editItem');
  await wait(400);
  const ev = await ws(() => { const m = [...document.querySelectorAll('.modal')].at(-1); const row = m && [...m.querySelectorAll('.drow')].find((r) => r.querySelector('label')?.textContent === 'Detail Level'); return row ? row.querySelector('select')?.value : null; });
  check(ev === 'coarse', `Edit View's Detail Level: ${ev}`);
  await ws(() => { const m = [...document.querySelectorAll('.modal')].at(-1); [...(m?.querySelectorAll('.modal-foot button') || [])].find((x) => x.textContent === 'Cancel')?.click(); });
  await wait(300);
  await ws(() => { const w = window.jdcad.drawingWs; w.sel = new Set(); w.renderOverlay?.(); });

  // ── Fine: the lined duct's liner ──
  await run('dw.detailFine');
  await settle();
  const fi = await planData();
  check(fi.level === 'fine' && fi.n.liner > 0 && fi.n.visible >= med.n.visible - 2, `Fine: double line and SA-1's liner (${fi.n.liner} dashed lines)`);
  svg = await sheetSvg();
  check(/class="liner"/.test(svg), 'the liner drawn dashed on the sheet');
  if (process.env.SHOTS) {
    const c = await ws(() => { const w = window.jdcad.drawingWs, job = window.jdcad.takeoffWs.job, r = job.runs.find((x) => x.id === 'SA-1'); const v = w.sheet.views.find((x) => x.type === 'plan'); const X = w.xfs.get(v.id); return X.P(r.pts[1]); });
    await ws((q) => window.jdcad.drawingWs.zoomToPaper(q, 3), c);
    await wait(600);
    await h.shot('flow90-fine');
  }

  // ── Medium: double line again ──
  await run('dw.detailMedium');
  await settle();
  const me2 = await planData();
  check(me2.level === 'medium' && !me2.n.liner && me2.n.visible === med.n.visible, `Medium: double line again (${me2.n.visible} duct lines)`);
  await ws(() => window.jdcad.runCommand('undo'));
  await settle();
  check((await planData()).level === 'fine', 'Undo: Fine again');

  // ── the key plan: double line from Document Settings ──
  const kpSingle = kp(await sheetSvg());
  await run('dw.settings');
  await wait(400);
  const hasKp = await ws(() => { const m = [...document.querySelectorAll('.modal')].at(-1); const row = m && [...m.querySelectorAll('.drow')].find((r) => r.querySelector('label')?.textContent === 'Key plan'); if (!row) return false; const s = row.querySelector('select'); s.value = 'double'; s.dispatchEvent(new Event('change')); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); return true; });
  check(hasKp, 'Document Settings has the key plan\'s Single line / Double line');
  await settle();
  await wait(300);
  const kpDouble = kp(await sheetSvg());
  check(kpDouble && kpDouble !== kpSingle && await ws(() => window.jdcad.drawingWs.drawing.style.keyplan === 'double'), 'the key plan double line now');
  if (process.env.SHOTS) await h.shot('flow90-keyplan');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow90 threw: ${e?.stack || e}`);
  console.log(`console: ${h.logs.slice(-8).join(' | ')}`);
}
await h.close();
