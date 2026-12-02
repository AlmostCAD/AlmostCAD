// Temporary Hide/Isolate and Thin Lines on the sheet, update C2 (0.75.0, item C of the shop drawing roadmap:
// Temporary Hide/Isolate (by system, category or pick, never printed) and Thin Lines clear the view while you work), as a
// user on the made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine, its shop
// drawing made by New Shop Drawing):
//   - DRAWING > DUCT > VIEW and the sheet's nav bar: the sunglasses' menu and Thin Lines
//   - Hide Element (HH) a duct line: its duct and labels go from the plan on screen, a cyan frame says so, the PDF's and
//     DXF's sheet keeps it; Reset (HR) brings it back
//   - Isolate Element (HI): only it, the architecture gone; Hide Category (HC) with a duct label picked: the duct tags go;
//     Isolate Category (IC); Isolate System; Hide Background; per sheet; Thin Lines (TL): one pixel lines, on screen only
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
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(150); };
const settle = async () => { await wait(300); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(250); };
/** What the plan on screen draws: its duct lines, fittings' lines, the architecture, labels; and the cyan frame. */
const shown = () => ws(() => {
  const w = window.jdcad.drawingWs;
  const v = w.sheet.views.find((x) => x.type === 'plan');
  const d = v ? w.viewData.get(v.id) : null;
  const ov = w.overlay;
  return {
    duct: d?.curves?.visible?.length || 0, thin: d?.curves?.thin?.length || 0, back: (d?.curves?.back?.length || 0) + (d?.curves?.backDash?.length || 0),
    labels: d?.labels?.length || 0, keys: [...new Set((d?.labels || []).map((L) => L.piece).filter(Boolean))].length,
    frame: [...ov.querySelectorAll('rect')].some((r) => r.getAttribute('stroke') === '#00a3cc') && /Temporary Hide\/Isolate/.test(ov.textContent),
    lit: !!w.navTempBtn?.classList.contains('active'),
  };
});
/** The same plan as the PDF and the DXF work it out (the engine with no temporary state). */
const printed = () => ws(async () => {
  const w = window.jdcad.drawingWs;
  const v = w.sheet.views.find((x) => x.type === 'plan');
  const data = await w.engine.sheet(w.drawing, w.sheet);
  const d = data.get(v.id);
  return { duct: d?.curves?.visible?.length || 0, labels: d?.labels?.length || 0 };
});
const pickLine = (run) => ws((r) => { const m = window.jdcad.takeoffWs.mod; m.setPicks(m.levelPicks({ key: `run:${r}`, ref: null }, 1)); return m.picks.length; }, run);

try {
  // ── the sample set's shop drawing ──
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
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 15000 });
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'NEW SHOP DRAWING'); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); });
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
  await settle();

  // ── where they are ──
  await page.locator('.tb-tab', { hasText: 'DUCT' }).first().click(); await wait(250);
  const grp = await ws(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.dataset.group === 'VIEW' && x.offsetParent); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(!!grp && grp.includes('dw.tempMenu') && grp.includes('dw.thinLines'), `the DUCT tab has a VIEW group: Temporary Hide/Isolate, Thin Lines (${grp})`);
  const nav = await ws(() => !!window.jdcad.drawingWs.navTempBtn?.isConnected && !!window.jdcad.drawingWs.navThinBtn?.isConnected);
  check(nav, 'the sheet\'s nav bar has the sunglasses and Thin Lines');
  await ws(() => window.jdcad.drawingWs.navTempBtn.click()); await wait(250);
  const menu = await ws(() => [...document.querySelectorAll('.menu .menu-item')].map((x) => x.textContent.trim()));
  check(['Isolate Category', 'Hide Category', 'Isolate Element', 'Hide Element', 'Isolate System', 'Hide System', 'Hide Background', 'Reset Temporary Hide/Isolate'].every((l) => menu.some((m) => m.startsWith(l))), `the sunglasses' menu (${menu.join(' | ')})`);
  await page.keyboard.press('Escape'); await wait(200);

  const base = await shown();
  check(base.duct > 2 && base.labels > 0 && !base.frame && !base.lit, `before: the plan's duct, labels and architecture (${JSON.stringify(base)})`);
  const lines = await ws(() => [...new Set(window.jdcad.takeoffWs.job.runs.filter((r) => !r.leftOut).map((r) => r.id))]);
  const runId = lines.find((r) => /^SA-/.test(r)) || lines[0];

  // ── Hide Element (HH) ──
  check(await pickLine(runId) > 0, `${runId} picked`);
  await run('dw.tempHideElem');
  await settle();
  let s = await shown();
  check(s.duct < base.duct || s.thin < base.thin, `Hide Element: ${runId}'s duct goes from the plan (${base.duct} -> ${s.duct} lines)`);
  check(s.labels < base.labels, `its labels go with it (${base.labels} -> ${s.labels})`);
  check(s.frame && s.lit, 'a cyan frame round the plan says Temporary Hide/Isolate, and the sunglasses are lit');
  check(await ws(() => window.jdcad.takeoffWs.mod.picks.length) === 0, 'what is hidden is picked no more');
  check(!(await ws((r) => (window.jdcad.drawingWs.ductTargets() || []).some((t) => t.key === `run:${r}`), runId)), 'and it cannot be pointed at or picked');
  const pr = await printed();
  check(pr.duct === base.duct && pr.labels === base.labels, `the PDF's and the DXF's plan keeps it all (${pr.duct} lines, ${pr.labels} labels)`);
  // ── Reset (HR), by its key ──
  await ws(() => window.jdcad.drawingWs.wrap.focus?.());
  await page.mouse.move(700, 420);
  await page.keyboard.type('hr'); await wait(200);
  await settle();
  s = await shown();
  check(s.duct === base.duct && s.labels === base.labels && !s.frame && !s.lit, `HR: everything back, the frame gone (${s.duct} lines)`);

  // ── Hide Element by its key HH ──
  await pickLine(runId);
  await page.mouse.move(700, 420);
  await page.keyboard.type('hh'); await wait(200);
  await settle();
  check((await shown()).labels < base.labels, 'HH hides what is picked');
  await run('dw.tempReset'); await settle();

  // ── Isolate Element (HI) ──
  await pickLine(runId);
  await run('dw.tempIsoElem');
  await settle();
  s = await shown();
  check(s.duct < base.duct && s.duct > 0, `Isolate Element: only ${runId} (${s.duct} lines)`);
  check(base.back === 0 || s.back === 0, `the architecture goes while it is isolated (${base.back} -> ${s.back})`);
  check(s.keys >= 1, `its own labels stay (${s.keys} pieces labelled)`);
  check(await ws(() => window.jdcad.takeoffWs.mod.picks.length) > 0, 'what is isolated stays picked');
  await run('dw.tempReset'); await settle();

  // ── Hide Category (HC) with a duct label picked: the duct tags ──
  const lab = await ws(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); const L = w.viewData.get(v.id).labels[0]; return L ? `pl~${v.id}~${L.id}` : null; });
  await ws((id) => { const w = window.jdcad.drawingWs; w.clearDuctPicks(); w.sel.clear(); w.sel.add(id); w.render(); }, lab);
  await run('dw.tempHideCat');
  await settle();
  s = await shown();
  check(s.labels === 0 && s.duct === base.duct, `Hide Category with a label picked: every duct tag goes, the duct stays (${s.labels} labels, ${s.duct} lines)`);
  await run('dw.tempReset'); await settle();

  // ── Hide Element with a duct label picked: that label only ──
  const lab2 = await ws(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); const L = w.viewData.get(v.id).labels[0]; return L ? { id: `pl~${v.id}~${L.id}`, label: L.id } : null; });
  await ws((id) => { const w = window.jdcad.drawingWs; w.clearDuctPicks(); w.sel.clear(); w.sel.add(id); w.render(); }, lab2.id);
  await run('dw.tempHideElem');
  await settle();
  s = await shown();
  const gone = await ws((lid) => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); return !w.viewData.get(v.id).labels.some((L) => L.id === lid); }, lab2.label);
  check(gone && s.labels === base.labels - 1 && s.duct === base.duct, `Hide Element with a label picked: that one label goes (${base.labels} -> ${s.labels})`);
  await run('dw.tempReset'); await settle();
  // ── Isolate Category with only a label picked: the tags alone ──
  await ws((id) => { const w = window.jdcad.drawingWs; w.clearDuctPicks(); w.sel.clear(); w.sel.add(id); w.render(); }, lab2.id);
  await run('dw.tempIsoCat');
  await settle();
  s = await shown();
  check(s.duct === 0 && s.labels === base.labels, `Isolate Category with a label picked: just the tags (${s.labels} labels, ${s.duct} duct lines)`);
  await run('dw.tempReset'); await settle();

  // ── Isolate Category (IC) with a straight picked: the ducts only ──
  const straight = await ws(() => { const w = window.jdcad.drawingWs; const t = (w.ductTargets() || []).find((x) => x.item.kind === 'straight'); return t ? { key: t.key, ref: t.ref } : null; });
  await ws((p) => { const w = window.jdcad.drawingWs; w.sel.clear(); w.render(); const m = window.jdcad.takeoffWs.mod; m.setPicks([p]); }, straight);
  await run('dw.tempIsoCat');
  await settle();
  s = await shown();
  check(s.labels === 0 && (s.thin < base.thin || s.duct < base.duct), `Isolate Category (Ducts): the fittings, devices and tags go (${s.duct} lines, ${s.thin} thin, ${s.labels} labels)`);
  await run('dw.tempReset'); await settle();

  // ── Isolate System ──
  await pickLine(runId);
  await run('dw.tempIsoSys');
  await settle();
  const sysShown = await ws(() => { const w = window.jdcad.drawingWs; const t = w.tempOf(); return t?.iso?.sys || null; });
  s = await shown();
  check(Array.isArray(sysShown) && sysShown.length === 1 && s.duct <= base.duct, `Isolate System: only ${sysShown} (${s.duct} lines)`);
  await run('dw.tempReset'); await settle();

  // ── Hide Background ──
  await run('dw.tempHideBg');
  await settle();
  s = await shown();
  check(s.back === 0 && s.duct === base.duct && s.frame, `Hide Background: the architecture goes, the duct stays (${base.back} -> ${s.back})`);

  // ── per sheet ──
  await run('dw.newSheet');
  await settle();
  check(!(await shown()).lit, 'another sheet: nothing hidden there');
  await ws(() => window.jdcad.drawingWs.setSheet(0));
  await settle();
  check((await shown()).frame, 'back on the first sheet: still hidden');
  await run('dw.tempReset'); await settle();

  // ── Thin Lines (TL) ──
  await run('dw.thinLines');
  await wait(300);
  const thin = await ws(() => { const w = window.jdcad.drawingWs; const p = w.paperEl.querySelector('svg path[stroke], svg polyline, svg line'); return { on: w.paperEl.classList.contains('thin'), sw: p ? getComputedStyle(p).strokeWidth : null, lit: w.navThinBtn.classList.contains('active') }; });
  check(thin.on && thin.sw === '1px' && thin.lit, `Thin Lines: every line one pixel wide on screen (${thin.sw}), its button lit`);
  // the same sheet drawn outside the screen's paper (as the PDF has it): its lines keep their weights
  const off = await ws(() => {
    const w = window.jdcad.drawingWs;
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:-5000px;top:0;width:800px;height:600px';
    d.innerHTML = w.paperEl.innerHTML;
    document.body.append(d);
    const ws0 = [...d.querySelectorAll('path[stroke-width], line[stroke-width], polyline[stroke-width]')].slice(0, 40).map((x) => getComputedStyle(x).strokeWidth);
    d.remove();
    return ws0;
  });
  check(off.length > 0 && off.some((x) => x !== '1px'), `the sheet printed keeps its line weights (${[...new Set(off)].slice(0, 4).join(', ')})`);
  await page.mouse.move(700, 420);
  await page.keyboard.type('tl'); await wait(300);
  check(!(await ws(() => window.jdcad.drawingWs.paperEl.classList.contains('thin'))), 'TL again: the line weights are back');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow83 threw: ${e.stack || e}`);
}
await h.close();
