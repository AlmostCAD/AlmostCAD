// Section cuts on the duct plan, the shop drawing's update 5, part 2 (0.92.0; the roadmap: "A section cut anywhere on the
// plan shows duct, ceiling and structure with heights"), as a user on the made-up sample set - no job's data:
//   - the sample set's takeoff built in TAKEOFF, its hangers laid out (the AI's layout_hangers); New Shop Drawing
//   - DRAWING > CREATE > Section View, the duct plan clicked; the cut line's start and end clicked across the longest
//     main, the side to look from clicked (the arrows show the way it looks), the view placed clear of the plan: one undo
//     step "Section View"; SECTION A-A with its scale under it; the cut line on the plan with its letter and its arrows
//     the way it looks; the main cut (its section and its marks), its size and B= beside it; the ceiling and the
//     structure; the hangers' rods; the words drawn on the sheet
//   - the duct plan's right-click menu: Section View
//   - Edit View: Depth, Look the other way, Hangers, Sizes and heights; 5'-0" and the other way: the arrows turn;
//     a depth out of range refused
//   - Delete and Undo; deleting the plan names its section first (Cancel)
//   - the AI: drawing_sheet section (across the main, looking along it), refused along its line and too short; read
//     lists it with what it cuts; edit_view on it; delete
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
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const hint = () => ws(() => document.querySelector('#cmd-hint, .cmd-hint, .hint')?.textContent || window.jdcad.drawingWs?.tool?.hint || '');
const near = (a, b, tol) => Math.abs(a - b) <= tol;
// a plan point of the sheet's duct plan, on the screen
const planClient = (p) => ws((q) => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); const X = w.xfs.get(v.id); return w.toClient(X.P(q)); }, p);
const paperClient = (q) => ws((x) => window.jdcad.drawingWs.toClient(x), q);
const clickAt = async (c, opts) => { await page.mouse.move(c.x, c.y); await wait(150); await page.mouse.click(c.x, c.y, opts); await wait(350); };
const sections = () => ws(() => window.jdcad.drawingWs.sheet.views.filter((v) => v.type === 'ductsection').map((v) => ({ id: v.id, parent: v.parent, label: v.label, scale: v.scale, at: v.at, cut: JSON.parse(JSON.stringify(v.cut)), hangers: v.hangers, labels: v.labels })));
const secData = (id) => ws((i) => { const d = window.jdcad.drawingWs.viewData.get(i); return d ? { error: d.error || null, cuts: (d.cuts || []).map((c) => ({ run: c.run, w: c.size?.w, d: c.size?.d, shape: c.size?.shape, bottom: c.bottom, top: c.top })), visible: (d.curves?.visible || []).length, symbol: (d.curves?.symbol || []).length, back: (d.curves?.back || []).length, texts: (d.texts || []).map((t) => t.t), heights: d.heights || null, bbox: d.bbox } : null; }, id);
const markOf = (id) => ws((i) => { const m = window.jdcad.drawingWs.sheetModel().marks.find((x) => x.id === `${i}:cut`); return m ? { label: m.label, dir: m.dir, a: m.a, b: m.b } : null; }, id);
const modalRow = (title, label) => ws(([t, l]) => {
  const m = [...document.querySelectorAll('.modal')].find((x) => (x.querySelector('.mh-title')?.textContent || '').includes(t));
  const r = m && [...m.querySelectorAll('.drow')].find((x) => x.querySelector('label')?.textContent.trim() === l);
  const inp = r?.querySelector('input, select');
  return inp ? { type: inp.type || inp.tagName, value: inp.type === 'checkbox' ? inp.checked : inp.value } : null;
}, [title, label]);
const setModal = (title, label, value) => ws(([t, l, v]) => {
  const m = [...document.querySelectorAll('.modal')].find((x) => (x.querySelector('.mh-title')?.textContent || '').includes(t));
  const r = m && [...m.querySelectorAll('.drow')].find((x) => x.querySelector('label')?.textContent.trim() === l);
  const inp = r?.querySelector('input, select');
  if (!inp) return false;
  if (inp.type === 'checkbox') inp.checked = !!v; else inp.value = v;
  inp.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}, [title, label, value]);
const modalButton = (title, text) => ws(([t, b]) => { const m = [...document.querySelectorAll('.modal')].find((x) => (x.querySelector('.mh-title')?.textContent || '').includes(t)); const btn = m && [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent.trim() === b); btn?.click(); return !!btn; }, [title, text]);
const toastText = () => ws(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));

try {
  // ═══════════════ the takeoff, its hangers, the shop drawing ═══════════════
  await run('takeoff.open');
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'the sample set\'s takeoff opens in TAKEOFF');
  await ws(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  await call('takeoff', { action: 'all' });
  await wait(600);
  const lay = await call('takeoff', { action: 'layout_hangers' });
  check(lay.ok && lay.result.hung > 0, `its hangers laid out (${lay.result?.hung})`);
  await run('drawing.newShop');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 15000 });
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'NEW SHOP DRAWING'); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); });
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
  await settle();

  // the longest level straight of the takeoff: the cut goes across its middle, the section looks along it
  const M = await ws(() => {
    const P = window.jdcad.drawingWs.engine.planOfTakeoff();
    let best = null;
    for (const p of P.model.pieces) {
      if (p.kind !== 'straight' || !p.size || Math.abs(p.b[2] - p.a[2]) > 1) continue;
      const L = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
      if (!best || L > best.L) best = { L, a: p.a, b: p.b, size: p.size, run: p.run };
    }
    const d = [(best.b[0] - best.a[0]) / best.L, (best.b[1] - best.a[1]) / best.L];
    const m = [(best.a[0] + best.b[0]) / 2, (best.a[1] + best.b[1]) / 2];
    return { ...best, d, n: [-d[1], d[0]], m, z: (best.a[2] + best.b[2]) / 2 };
  });
  const off = M.size.w / 2 + 30;
  const A = [M.m[0] - M.n[0] * off, M.m[1] - M.n[1] * off], B = [M.m[0] + M.n[0] * off, M.m[1] + M.n[1] * off];
  const FROM = [M.m[0] - M.d[0] * 40, M.m[1] - M.d[1] * 40];
  const plan = await ws(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); return { id: v.id, scale: v.scale, rect: w.viewRect(v), paper: [w.drawing.w, w.drawing.h] }; });
  check(!!M.run && M.L > 48, `the main to cut: ${M.run}, ${M.size.w}${M.size.shape === 'round' ? 'Ø' : `x${M.size.d}`}, ${Math.round(M.L)}" long`);

  // ═══════════════ CREATE > Section View, as a user ═══════════════
  await page.locator('.tb-tab', { hasText: 'DRAWING' }).first().click(); await wait(250);
  const btn = await ws(() => !!document.querySelector('.tb-group[data-group="CREATE"] [data-cmd="dv.section"]'));
  check(btn, 'DRAWING > CREATE has Section View');
  await page.click('.tb-group[data-group="CREATE"] [data-cmd="dv.section"]');
  await wait(300);
  // the plan clicked (where there is no duct): the cut line's first click
  await ws((c) => window.jdcad.drawingWs.zoomToPaper(c, 7), await ws((q) => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); return w.xfs.get(v.id).P(q); }, M.m));
  await wait(400);
  await clickAt(await planClient(FROM));
  check(await ws(() => window.jdcad.drawingWs.tool?.id === 'dv.section'), `the duct plan picked: the section's tool is on (${await hint()})`);
  await clickAt(await planClient(A));
  await clickAt(await planClient(B));
  // the side to look from
  await page.mouse.move(...Object.values(await planClient(FROM))); await wait(250);
  const arrows = await ws(() => (window.jdcad.drawingWs.overlay?.innerHTML || '').split('<path').length - 1);
  check(arrows >= 2, `moved to a side: an arrow at each end of the line shows the way it looks (${arrows})`);
  await clickAt(await planClient(FROM));
  await wait(800);
  // where it goes: clear of the plan
  const spot = plan.rect[3] + 3 < plan.paper[1] - 4 ? [(plan.rect[0] + plan.rect[2]) / 2, plan.rect[3] + 2] : plan.rect[2] + 3 < plan.paper[0] - 2 ? [plan.rect[2] + 2.5, plan.rect[1] + 3] : [plan.rect[0] + 3, plan.rect[1] + 3];
  await ws((c) => window.jdcad.drawingWs.zoomToPaper(c, 10), spot);
  await wait(400);
  const sc = await paperClient(spot);
  await page.mouse.move(sc.x - 20, sc.y); await wait(200);
  await page.mouse.move(sc.x, sc.y); await wait(300);
  const ghost = await ws(() => (window.jdcad.drawingWs.overlay?.innerHTML || '').includes('#2f8fd8'));
  check(ghost, 'a ghost of the section follows the pointer');
  await clickAt(sc);
  await settle();
  let S = await sections();
  check(S.length === 1 && S[0].parent === plan.id && S[0].cut.letter === 'A' && S[0].label === 'SECTION A-A', `the section view: SECTION A-A on the duct plan (${JSON.stringify(S.map((x) => [x.label, x.cut.letter]))})`);
  check((await undoTop()) === 'Section View', `one undo step (${await undoTop()})`);
  const SV = S[0];
  check(near(SV.cut.a[0], A[0], 8) && near(SV.cut.a[1], A[1], 8) && near(SV.cut.b[0], B[0], 8) && near(SV.cut.b[1], B[1], 8), `its line where it was clicked (${SV.cut.a.map(Math.round)} to ${SV.cut.b.map(Math.round)})`);
  check(near(SV.scale, plan.scale, 1e-9) && SV.cut.depth === 120, `at the plan's scale, looking 10'-0" past the cut (${SV.cut.depth})`);
  let D = await secData(SV.id);
  const cut = D.cuts.find((c) => c.run === M.run);
  check(!D.error && !!cut, `it cuts ${M.run} (${D.cuts.map((c) => c.run).join(', ')}${D.error ? `; ${D.error}` : ''})`);
  check(cut && near(cut.bottom, M.z - (M.size.shape === 'round' ? M.size.w : M.size.d) / 2, 1), `its bottom where the takeoff has it (${cut?.bottom} vs ${M.z})`);
  const sizeWord = M.size.shape === 'round' ? `${M.size.w}ø` : `${M.size.w}x${M.size.d}`;
  check(D.texts.includes(sizeWord) && D.texts.some((t) => /^B=\d+'-/.test(t)), `its size and bottom beside it (${D.texts.join(' | ')})`);
  check(D.texts.some((t) => /^STRUCTURE \d+'-/.test(t)) && D.back >= 2, `the structure (and the ceiling) across it (${D.heights?.ceiling} / ${D.heights?.structure})`);
  check(D.visible > 0 && D.symbol > 0, `its duct drawn, the cut marked, the hangers' rods (${D.visible} walls, ${D.symbol} marks and rods)`);
  const mk = await markOf(SV.id);
  // looks along the main: on the paper, plan y runs up
  check(mk && mk.label === 'A' && near(mk.dir[0], M.d[0], 0.05) && near(mk.dir[1], -M.d[1], 0.05), `the cut line on the plan: A at its ends, its arrows the way it looks (${mk && mk.dir.map((v) => v.toFixed(2))})`);
  const lab = await ws((i) => { const e = window.jdcad.drawingWs.sheetModel().views.find((x) => x.id === i); return e ? `${e.label} / ${e.sublabel}` : ''; }, SV.id);
  check(/^SECTION A-A \/ SCALE /.test(lab), `its label and scale (${lab})`);
  const svg = await ws(() => document.querySelectorAll('.sectiontext').length);
  check(svg >= 3, `its words on the sheet (${svg})`);
  const row = await ws((i) => [...document.querySelectorAll('.tree-row .tn')].some((x) => x.textContent === 'SECTION A-A'), SV.id);
  check(row, 'the browser lists SECTION A-A');
  await ws((c) => window.jdcad.drawingWs.zoomToPaper(c, 4), SV.at);
  await wait(900);
  await h.shot('flow95-section');

  // ═══════════════ the duct plan's right-click ═══════════════
  await ws(() => window.jdcad.drawingWs.fit?.());
  await wait(300);
  await ws((c) => window.jdcad.drawingWs.zoomToPaper(c, 7), await ws((q) => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); return w.xfs.get(v.id).P(q); }, M.m));
  await wait(400);
  await clickAt(await planClient(FROM), { button: 'right' });
  const menu = await ws(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => r.textContent.trim()));
  check(menu.some((t) => t === 'Section View'), `the duct plan's right-click has Section View (${menu.slice(0, 12).join(', ')})`);
  await page.keyboard.press('Escape'); await wait(200);
  await ws(() => document.querySelectorAll('.menu').forEach((m) => m.remove()));
  await h.shot('flow95-plan-cut');

  // ═══════════════ Edit View ═══════════════
  await run('drawing.editItem', { id: SV.id });
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => /EDIT VIEW/.test(x.textContent)), null, { timeout: 10000 });
  const rows = {};
  for (const l of ['Scale', 'Letter', 'Depth', 'Look the other way', 'Hangers', 'Sizes and heights', 'Label', 'Show label']) rows[l] = await modalRow('EDIT VIEW', l);
  check(rows.Depth?.value === '10\'-0"' && rows['Look the other way']?.value === false && rows.Hangers?.value === true && rows['Sizes and heights']?.value === true && rows.Letter?.value === 'A' && !!rows.Scale, `Edit View: Scale, Letter, Depth 10'-0", Look the other way, Hangers, Sizes and heights (${JSON.stringify(rows)})`);
  check(!(await modalRow('EDIT VIEW', 'Style')) && !(await modalRow('EDIT VIEW', 'Tangent edges')), 'no model-view rows (Style, Tangent edges)');
  // out of range: refused, the window stays
  await setModal('EDIT VIEW', 'Depth', '200\'');
  await modalButton('EDIT VIEW', 'OK'); await wait(400);
  check(/Depth: how far past the cut line/.test(await toastText()) && (await ws(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => /EDIT VIEW/.test(x.textContent)))), `a depth over 100 ft refused (${(await toastText()).slice(0, 70)})`);
  await setModal('EDIT VIEW', 'Depth', '5\'-0"');
  await setModal('EDIT VIEW', 'Look the other way', true);
  await modalButton('EDIT VIEW', 'OK');
  await settle();
  S = await sections();
  const mk2 = await markOf(SV.id);
  check(S[0].cut.depth === 60 && mk2 && near(mk2.dir[0], -mk.dir[0], 0.05) && near(mk2.dir[1], -mk.dir[1], 0.05), `5'-0" and the other way: the arrows turned (${S[0].cut.depth}; ${mk2?.dir.map((v) => v.toFixed(2))})`);
  check((await undoTop()) === 'Edit view', `one undo step (${await undoTop()})`);
  D = await secData(SV.id);
  check(D.cuts.some((c) => c.run === M.run), 'it still cuts the main');
  await page.keyboard.press('Control+z'); await settle();
  S = await sections();
  check(S[0].cut.depth === 120, 'Undo puts it back');

  // ═══════════════ Delete, Undo; the plan's section goes with it ═══════════════
  await ws((i) => { const w = window.jdcad.drawingWs; w.sel.clear(); w.sel.add(i); w.render(); }, SV.id);
  await page.keyboard.press('Delete'); await settle();
  check((await sections()).length === 0 && (await undoTop()) === 'Delete', 'Delete: the section and its cut line go');
  check(!(await markOf(SV.id)), 'no cut line left on the plan');
  await page.keyboard.press('Control+z'); await settle();
  check((await sections()).length === 1 && !!(await markOf(SV.id)), 'Undo brings them back');
  await ws((i) => { const w = window.jdcad.drawingWs; w.sel.clear(); w.sel.add(i); w.render(); }, plan.id);
  await page.keyboard.press('Delete'); await wait(500);
  const ask = await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => /Delete views/.test(x.querySelector('.mh-title')?.textContent || '')); return m ? m.textContent : ''; });
  check(/SECTION A-A depends on the selected view/.test(ask), `deleting the plan names its section first (${ask.slice(0, 80)})`);
  await ws(() => { const m = [...document.querySelectorAll('.modal')].at(-1); [...(m?.querySelectorAll('button') || [])].find((b) => b.textContent.trim() === 'Cancel')?.click(); });
  await wait(300);
  check((await sections()).length === 1, 'Cancel keeps both');

  // ═══════════════ the AI ═══════════════
  const bad1 = await call('drawing_sheet', { action: 'section', view: plan.id, a_plan: [0, 0], b_plan: [0, 240], look: 'north' });
  check(!bad1.ok && /runs along the line/.test(bad1.error), `the AI: a look along the line refused (${bad1.error?.slice(0, 70)})`);
  const bad2 = await call('drawing_sheet', { action: 'section', view: plan.id, a_plan: A, b_plan: [A[0] + 3, A[1]], look: 'north' });
  check(!bad2.ok && /a foot long at least/.test(bad2.error), 'too short refused');
  // across the main again, looking along it: north/south/east/west when the main runs that way, else left of a to b
  const way = Math.abs(M.d[0]) > 0.98 ? (M.d[0] > 0 ? 'east' : 'west') : Math.abs(M.d[1]) > 0.98 ? (M.d[1] > 0 ? 'north' : 'south') : 'left';
  const A2 = way === 'left' ? A : A, B2 = way === 'left' ? B : B;
  const r1 = await call('drawing_sheet', { action: 'section', view: plan.id, a_plan: way === 'left' ? B2 : A2, b_plan: way === 'left' ? A2 : B2, look: way, depth_in: 96 });
  check(r1.ok && r1.result.view.type === 'ductsection' && r1.result.view.section.letter === 'B' && r1.result.view.section.depth_in === 96, `the AI's section: B, 8'-0" deep (${r1.error || r1.result.view.label})`);
  check(r1.ok && r1.result.view.cuts.some((c) => c.run === M.run && c.size === sizeWord && c.bottom_in > 0), `its answer: the duct it cuts (${r1.ok ? r1.result.view.cuts.map((c) => `${c.run} ${c.size} B ${c.bottom_in}`).join('; ') : ''})`);
  check(r1.ok && /One undo step/.test(r1.result.note) && (await undoTop()) === 'Section View', 'one undo step');
  const rd = await call('drawing_sheet', { action: 'read', lists: ['views'] });
  const rv = rd.ok ? rd.result.views.filter((v) => v.type === 'ductsection') : [];
  check(rv.length === 2 && rv.every((v) => v.section && Array.isArray(v.cuts) && v.heights), `read lists both sections with what they cut (${rv.map((v) => `${v.label}: ${v.cuts.length}`).join(', ')})`);
  const e1 = await call('drawing_sheet', { action: 'edit_view', view: r1.result.view.id, look_other_way: true, hangers: 'off' });
  check(e1.ok && e1.result.changed && e1.result.view.section.hangers === 'off', `edit_view on it: the other way, no hangers (${e1.error || e1.result.view.section.looks})`);
  const e2 = await call('drawing_sheet', { action: 'edit_view', view: r1.result.view.id, detail: 'coarse' });
  check(!e2.ok && /a duct plan's/.test(e2.error), 'a plan\'s setting refused on a section');
  const dl = await call('drawing_sheet', { action: 'delete', ids: [r1.result.view.id] });
  check(dl.ok && (await sections()).length === 1, `delete takes it away (${dl.error || ''})`);
  await settle();
  await h.shot('flow95-sheet');

  // a section along the main, 3 ft in front of it: the main's walls and joints as seen, its taps cut where they cross
  const side = M.size.w / 2 + 36;
  const a3 = [M.m[0] - M.d[0] * 240 - M.n[0] * side, M.m[1] - M.d[1] * 240 - M.n[1] * side];
  const b3 = [M.m[0] + M.d[0] * 240 - M.n[0] * side, M.m[1] + M.d[1] * 240 - M.n[1] * side];
  const r3 = await call('drawing_sheet', { action: 'section', view: plan.id, a_plan: a3, b_plan: b3, look: 'left', depth_in: 180, at_paper: [spot[0] + 0.5, spot[1] + 4] });
  check(r3.ok && r3.result.view.section.depth_in === 180, `the AI's section along the main, looking at it (${r3.error || r3.result.view.label})`);
  if (r3.ok) {
    await settle();
    const D3 = await secData(r3.result.view.id);
    check(D3.visible >= 2 && D3.back >= 2 && D3.texts.some((t) => /^STRUCTURE /.test(t)), `the main's walls seen along it, the ceiling and structure (${D3.visible} walls, cuts ${D3.cuts.map((c) => c.run).join(', ') || 'none'})`);
    await ws((c) => window.jdcad.drawingWs.zoomToPaper(c, 12), r3.result.view.at_paper);
    await wait(900);
    await h.shot('flow95-along');
  }

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React|GPU stall|swiftshader|WebGL/i.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
