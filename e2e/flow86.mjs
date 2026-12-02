// Spot elevations and tags on the plan, update D2 (0.78.0, item D of the shop drawing roadmap: Spot Elevation tags a
// piece's top and bottom at a click, Tag All Not Tagged fills in missing numbers and sizes), as a user on the made-up
// sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine, its shop drawing made by New
// Shop Drawing):
//   - DRAWING > DUCT > ANNOTATE: Spot Elevation, Tag, Tag All Not Tagged; Spot Elevation in DIMENSIONS, Tag and Tag All in
//     LABELS; EL and TG typed (EL stays Ellipse on the DRAFT tab)
//   - Spot Elevation, Top & Bottom: the value shows while pointing, a click on the duct and one for the words; the words
//     are the duct's T= / B=; it follows the duct raised a foot in TAKEOFF; its prefix changed by double-click
//   - Tag: a deleted number comes back with a click; "tagged already"; Tag All Not Tagged puts back a number and a size
//     in one step, with a leader when asked; the air devices' words the style turned off come back by category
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
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(200); };
const settle = async () => { await wait(300); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(250); };
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const tool = () => ws(() => window.jdcad.drawingWs.tool?.id || null);
const dims = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.drawingWs.sheet.dims)));
const modelDim = (id) => ws((i) => { const d = window.jdcad.drawingWs.model?.dims?.find((x) => x.id === i); return d ? { lines: d.lines, kind: d.kind } : null; }, id);
const keys = async (s) => { for (const c of s) { await page.keyboard.type(c); await wait(60); } };
const scr = (p) => ws((pp) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id); return w.toClient(X.P(pp)); }, p);
const labelIds = () => ws(() => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); return (w.viewData.get(v.id)?.labels || []).map((L) => L.id); });
const labelOf = (id) => ws((i) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); const L = (w.viewData.get(v.id)?.labels || []).find((x) => x.id === i); return L ? { id: L.id, lines: L.lines, leader: L.leader, c: L.c } : null; }, id);
const plabel = (id) => ws((i) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); return JSON.parse(JSON.stringify(v.plabels?.[i] || null)); }, id);
const hide = (ids) => ws((list) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); return w.edit('Delete', () => { v.plabels ||= {}; for (const i of list) v.plabels[i] = { ...(v.plabels[i] || {}), hide: true }; }); }, ids);
const toasts = () => ws(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
const toDrawing = async () => { await ws(() => window.jdcad.setWorkspace('drawing')); await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.sheet, null, { timeout: 15000 }); await settle(); };
const group = (tab, name) => ws(([t, n]) => {
  const g = [...document.querySelectorAll('.tb-group')].find((x) => x.dataset.group === n && x.offsetParent);
  return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null;
}, [tab, name]);
const tab = async (id) => { await ws((t) => window.jdcad.setTab(t), id); await wait(300); };
// the sheet writes heights to the half inch: 10'-4", 9'-2 1/2"
const FR = { 8: '1/2' };
const hw = (v) => { const t = Math.round(v * 2) / 2, a = Math.abs(t), ft = Math.floor(a / 12 + 1e-9), inch = a - ft * 12, w = Math.floor(inch), f = Math.round((inch - w) * 16); return `${t < 0 ? '-' : ''}${ft}'-${f ? (w ? `${w} ${FR[f]}` : FR[f]) : w}"`; };

try {
  // ── the sample set's shop drawing ──
  await run('takeoff.open');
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

  // ── where the tools are ──
  await tab('drawing');
  const dimsG = await group('drawing', 'DIMENSIONS'), labelsG = await group('drawing', 'LABELS');
  check(!!dimsG?.includes('dw.spot'), `DIMENSIONS has Spot Elevation (${dimsG})`);
  check(!!labelsG && ['dw.tag', 'dw.tagAll'].every((c) => labelsG.includes(c)), `LABELS has Tag and Tag All Not Tagged (${labelsG})`);
  await tab('dwduct');
  const ann = await group('dwduct', 'ANNOTATE');
  check(!!ann && ['dw.spot', 'dw.tag', 'dw.tagAll'].every((c) => ann.includes(c)), `DRAWING > DUCT > ANNOTATE: Spot Elevation, Tag, Tag All Not Tagged (${ann})`);

  // a straight of the plan inside its crop, long, its middle clear of the plan's points
  const s = await ws(() => {
    const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), d = w.viewData.get(v.id), b = d.bbox;
    const inside = (p) => p[0] >= b[0] + 24 && p[0] <= b[2] - 24 && p[1] >= b[1] + 24 && p[1] <= b[3] - 24;
    const job = window.jdcad.takeoffWs.job;
    const pts = [...job.runs.flatMap((r) => r.pts), ...(job.terminals || []).map((t) => t.xy), ...(job.vavs || []).map((t) => t.xy)].filter(Boolean);
    let best = null;
    for (const r of job.runs) {
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i], c = r.pts[i + 1], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (L < 72 || !inside(a) || !inside(c)) continue;
        const m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        const clear = Math.min(...pts.filter((p) => p !== a && p !== c).map((p) => Math.hypot(p[0] - m[0], p[1] - m[1])));
        if (!best || clear > best.clear) best = { run: r.id, i, a, b: c, m, clear, w: r.segs[i]?.size?.w || 0 };
      }
    }
    return best;
  });
  check(!!s, `a long straight on the plan (${s?.run}, ${s?.clear?.toFixed(0)}" clear of other points)`);
  await ws(([m]) => {
    const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id);
    w.zoomToPaper(X.P(m), 2.5);
  }, [s.m]);
  await settle();

  // ── Spot Elevation, Top & Bottom ──
  await run('dw.spot');
  check((await tool()) === 'dw.spot', 'Spot Elevation runs');
  check(await ws(() => [...document.querySelectorAll('.cmd-dialog, .cdlg, .dialog')].some((d) => /SPOT ELEVATION/.test(d.textContent))), 'its SPOT ELEVATION box is up');
  await ws(() => {
    const dlg = [...document.querySelectorAll('.cmd-dialog, .cdlg, .dialog')].find((d) => /SPOT ELEVATION/.test(d.textContent));
    const sel = [...dlg.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'both'));
    sel.value = 'both'; sel.dispatchEvent(new Event('change'));
  });
  const pm = await scr(s.m);
  await page.mouse.move(pm.x + 3, pm.y + 3, { steps: 3 });
  await page.mouse.move(pm.x, pm.y, { steps: 2 });
  await wait(250);
  const preview = await ws(() => [...document.querySelectorAll('.dw-overlay text')].map((t) => t.textContent).filter((t) => /^[TB]=/.test(t)));
  check(preview.length === 2, `pointing at the duct shows its heights (${preview.join(' / ')})`);
  if (process.env.SHOTS) await h.shot('flow86-spot-hover');
  const n0 = await steps();
  await page.mouse.click(pm.x, pm.y);
  await wait(200);
  await page.mouse.move(pm.x + 70, pm.y - 70, { steps: 4 });
  await wait(200);
  await page.mouse.click(pm.x + 70, pm.y - 70);
  await settle();
  let D = await dims();
  const sp = D.filter((x) => x.kind === 'spot').at(-1);
  check((await steps()) === n0 + 1 && (await lastStep()) === 'Spot Elevation', `one undo step (${await lastStep()})`);
  check(sp?.a?.duct?.run === s.run && sp.a.duct.side === 0 && sp.show === 'both' && sp.leader === true, `a spot on ${s.run}'s center line, Top & Bottom, with a leader (${JSON.stringify({ duct: sp?.a?.duct, show: sp?.show })})`);
  // the duct's own heights: its shop piece where the spot is
  const el = await ws(([run, p]) => {
    const w = window.jdcad.drawingWs;
    let best = null;
    for (const q of w.ductShop().pieces) {
      if (q.run !== run || q.top == null) continue;
      const a = q.a || q.at, b = q.b || q.at, dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
      const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
      if (!best || d < best.d) best = { d, top: q.top, bottom: q.bottom };
    }
    return best;
  }, [s.run, sp.a.p]);
  let md = await modelDim(sp.id);
  check(!!md && md.lines?.[0] === `T=${hw(el.top)}` && md.lines?.[1] === `B=${hw(el.bottom)}`, `its words are the duct's top and bottom (${md?.lines?.join(' / ')})`);
  if (process.env.SHOTS) await h.shot('flow86-spot');
  await page.keyboard.press('Escape');
  await wait(150);
  if ((await tool()) === 'dw.spot') await page.keyboard.press('Escape');
  await wait(200);
  check((await tool()) == null, 'Esc ends it');

  // ── it follows the duct: raised a foot in TAKEOFF ──
  const up = await call('takeoff', { action: 'edit', op: 'elevation', pieces: [{ run: s.run, kind: 'line' }], value: el.bottom + 12, at: 'bottom' });
  check(up?.ok, `${s.run} raised a foot in TAKEOFF (${up?.ok ? 'ok' : up?.error})`);
  await toDrawing();
  md = await modelDim(sp.id);
  check(md?.lines?.[1] === `B=${hw(el.bottom + 12)}` && md?.lines?.[0] === `T=${hw(el.top + 12)}`, `the spot reads the new heights (${md?.lines?.join(' / ')})`);

  // ── the duct split ahead of the spot: the spot stays where it was on it (its anchor is found again on the run) ──
  const was = (await dims()).find((x) => x.id === sp.id).a.p;
  const sq = [s.a[0] + (s.b[0] - s.a[0]) * 0.25, s.a[1] + (s.b[1] - s.a[1]) * 0.25];
  const sres = await call('takeoff', { action: 'edit', op: 'split', pieces: [{ run: s.run, kind: 'straight', seg: s.i }], point: sq });
  check(sres?.ok, `${s.run} split ahead of the spot in TAKEOFF (${sres?.ok ? 'ok' : sres?.error})`);
  await toDrawing();
  const now = (await dims()).find((x) => x.id === sp.id).a;
  check(Math.hypot(now.p[0] - was[0], now.p[1] - was[1]) < 0.01 && now.duct.seg === s.i + 1, `the spot stays where it was on the duct, on the piece after the split (${now.p.map((v) => v.toFixed(1))}, segment ${now.duct.seg})`);

  // ── double-click: its prefix ──
  await run('drawing.editItem', { id: sp.id });
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'SPOT ELEVATION'), null, { timeout: 5000 });
  await ws(() => {
    const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'SPOT ELEVATION');
    const row = [...m.querySelectorAll('.drow')].find((r) => r.querySelector('label')?.textContent === 'Single/Upper Value Prefix');
    const inp = row.querySelector('input'); inp.value = 'TOD '; inp.dispatchEvent(new Event('input'));
    [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click();
  });
  await settle();
  md = await modelDim(sp.id);
  check(md?.lines?.[0] === `TOD ${hw(el.top + 12)}` && /^B=/.test(md?.lines?.[1] || ''), `the upper value's prefix is its own (${md?.lines?.join(' / ')})`);
  check((await lastStep()) === 'Edit spot elevation', `one undo step (${await lastStep()})`);

  // ── Tag: a deleted number comes back ──
  const before = await labelIds();
  const num = before.find((i) => i.startsWith('n:') && i.includes(`run:${s.run}|straight`)) || before.find((i) => i.startsWith('n:'));
  check(!!num, `a piece number on the plan (${num})`);
  const numL = await labelOf(num);
  await hide([num]);
  await settle();
  check(!(await labelIds()).includes(num), 'deleted: it is gone');
  // its piece on the plan: the shop piece of that number label
  const pc = await ws((id) => { const w = window.jdcad.drawingWs; const p = w.ductShop().pieces.find((q) => `n:${q.id}` === id || `n:${q.mid}` === id); return p ? p.at : null; }, num);
  await run('dw.tag');
  check((await tool()) === 'dw.tag', 'Tag runs');
  const pp = await scr(pc);
  await page.mouse.move(pp.x, pp.y, { steps: 3 });
  await wait(150);
  const nt = await steps();
  await page.mouse.click(pp.x, pp.y);
  await settle();
  check((await labelIds()).includes(num), 'a click on its piece: the number is back');
  check((await steps()) === nt + 1 && (await lastStep()) === 'Tag', `one undo step (${await lastStep()})`);
  const ov = await plabel(num);
  check(ov?.tag === true && !ov.hide, `kept as tagged (${JSON.stringify(ov)})`);
  await page.mouse.click(pp.x, pp.y);
  await wait(300);
  check((await toasts()).some((t) => /tagged already/.test(t)), 'again: it is tagged already');
  // the plan's labels off: Tag turns them on first (a tag category is turned on before it tags)
  await ws(() => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); return w.edit('Labels Off', () => { v.labels = false; }); });
  await settle();
  check((await labelIds()).length === 0, 'the plan\'s labels turned off');
  await page.mouse.click(pp.x, pp.y);
  await settle();
  check((await labelIds()).includes(num) && (await lastStep()) === 'Labels On', `a click on a piece turns them on first, a step of its own (${await lastStep()})`);
  check((await toasts()).some((t) => /labels were off/.test(t)), 'and says so');
  await page.keyboard.press('Escape');
  await wait(200);

  // ── Tag All Not Tagged: a number and a size in one step, with a leader ──
  const ids = await labelIds();
  const num2 = ids.find((i) => i.startsWith('n:') && i !== num);
  const size = ids.find((i) => i.startsWith('s:'));
  check(!!num2 && !!size, `a number and a size to delete (${num2}, ${size})`);
  await hide([num2, size]);
  await settle();
  const after = await labelIds();
  check(!after.includes(num2) && !after.includes(size), 'both deleted');
  await run('dw.tagAll');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'TAG ALL NOT TAGGED'), null, { timeout: 5000 });
  const form = await ws(() => {
    const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'TAG ALL NOT TAGGED');
    return { text: m.textContent, radios: [...m.querySelectorAll('input[type=radio]')].map((r) => ({ v: r.value, on: r.checked, off: r.disabled })) };
  });
  check(['All objects in current view', 'Only selected objects in current view', 'Piece numbers', 'Duct sizes and heights', 'Air devices', 'VAV boxes and units', 'Leader', 'Leader Length', 'Tag Orientation'].every((t) => form.text.includes(t)), 'its box: the scope, the categories, Leader, Leader Length, Tag Orientation');
  check(form.radios[0]?.on && form.radios[1]?.off, `All objects in current view, Only selected off with nothing picked (${JSON.stringify(form.radios)})`);
  await ws(() => {
    const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'TAG ALL NOT TAGGED');
    const lead = [...m.querySelectorAll('.drow')].find((r) => r.querySelector('label')?.textContent === 'Leader')?.querySelector('input');
    lead.checked = true;
    [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click();
  });
  await settle();
  const back = await labelIds();
  check(back.includes(num2) && back.includes(size), 'both are back');
  check((await lastStep()) === 'Tag All Not Tagged', `one undo step (${await lastStep()})`);
  check((await toasts()).some((t) => /^2 tags$/.test(t.trim())), `it says how many (${(await toasts()).join(' | ')})`);
  const L2 = await labelOf(num2);
  check(!!L2?.leader, `with a leader out to it (${JSON.stringify(L2?.leader)})`);
  if (process.env.SHOTS) { await ws((c) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id); w.zoomToPaper(X.P(c), 3); }, L2.c); await settle(); await h.shot('flow86-tagall'); }

  // ── a category the style turned off: the air devices' words ──
  const devs = (await labelIds()).filter((i) => i.startsWith('d:'));
  if (devs.length) {
    await ws(() => { const w = window.jdcad.drawingWs; return w.edit('Label style', () => { w.drawing.style.labels = { ...(w.drawing.style.labels || {}), devices: false }; }); });
    await settle();
    check(!(await labelIds()).some((i) => i.startsWith('d:')), 'the label style turns the air devices\' words off');
    await run('dw.tagAll');
    await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'TAG ALL NOT TAGGED'), null, { timeout: 5000 });
    await ws(() => {
      const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'TAG ALL NOT TAGGED');
      for (const l of m.querySelectorAll('label.chk')) { const b = l.querySelector('input[type=checkbox]'); const t = l.textContent.trim(); if (b && ['Piece numbers', 'Duct sizes and heights', 'Air devices', 'VAV boxes and units'].includes(t)) b.checked = t === 'Air devices'; }
      const lead = [...m.querySelectorAll('.drow')].find((r) => r.querySelector('label')?.textContent === 'Leader')?.querySelector('input');
      lead.checked = false;
      [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click();
    });
    await settle();
    const dv = (await labelIds()).filter((i) => i.startsWith('d:'));
    check(dv.length === devs.length, `Tag All Not Tagged, Air devices: their words are back (${dv.length} of ${devs.length})`);
  } else check(true, 'no air device words on this plan to turn off');

  // ── typed keys ──
  await page.mouse.move(pm.x + 200, pm.y + 150);
  await keys('tg');
  await wait(400);
  check((await tool()) === 'dw.tag', 'TG: Tag');
  await page.keyboard.press('Escape');
  await wait(200);
  if ((await tool())) await page.keyboard.press('Escape');
  await keys('el');
  await wait(400);
  check((await tool()) === 'dw.spot', 'EL on the DUCT tab: Spot Elevation');
  await page.keyboard.press('Escape');
  await wait(200);
  if ((await tool())) await page.keyboard.press('Escape');
  await wait(200);
  await tab('dwdraft');
  await keys('el');
  await wait(400);
  check(/ellipse/i.test((await tool()) || ''), `EL on the DRAFT tab: still Ellipse (${await tool()})`);
  await page.keyboard.press('Escape');
  await wait(200);
  if ((await tool())) await page.keyboard.press('Escape');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow86 threw: ${e?.stack || e}`);
}
await h.close();
