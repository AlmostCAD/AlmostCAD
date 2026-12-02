// MANUFACTURE (c121c): milling and turning driven as a person would.
//   - a made-up plate (6 x 4 x 3/4: a pocket, two 1/4 holes) made through the AI tools; MANUFACTURE from the workspace
//     menu: MILLING and TURNING tabs and their groups
//   - SETUP: the Setup dialog (machine, WCS on the stock's top front-left corner, stock offsets) previewed and kept; the
//     browser's Setups folder
//   - 2D Adaptive (pockets) and 2D Contour (outside, depths, tabs) and Drill (by diameter, peck) from the ribbon: each
//     dialog previews its toolpath (worked out in the worker) and generates on OK; the TOOLPATH panel tells its time
//   - Edit by double-click (the dialog says EDIT), a field changed with a parameter's expression, one undo step back
//   - Suppress / Unsuppress from the row's menu; Generate (ribbon); Simulate: the SIMULATE panel played to the end at
//     64x - no collisions, the stock left within tolerance away from the walls
//   - Post Process (generic Fanuc): the program saved, G20, O1001, T3 M06 / G43 H03, G54, arcs G02 / G03 I J, G83, M30,
//     checked clean; Setup Sheet to PDF (tools, operations, times)
//   - Tool Library: a sample tool copied to My Tools, its diameter changed, kept in the settings
//   - save + reopen: the setups and operations come back, generate again the same
//   - turning through the cam tool on a made-up shaft: setup, face / rough / finish / groove / thread / part, simulate,
//     post (G76, G96), the TURNING tab's buttons
//   - no console errors
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const texts = (sel) => ev((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim()), sel);
const dlgTitle = async () => { await page.waitForFunction(() => !!document.querySelector('.cmd-dialog .fp-title'), null, { timeout: 15000 }).catch(() => {}); return ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() || null); };
const groupMenu = async (group, label) => { await page.click(`.tb-group[data-group="${group}"] .tb-group-label`); await wait(300); await page.locator('.menu .menu-item', { hasText: label }).first().click(); await wait(500); };
const ribbon = async (id) => { await page.click(`.tb-big[data-cmd="${id}"], .tb-btn[data-cmd="${id}"]`); await wait(500); };
const okBtn = async () => { await page.click('.cmd-dialog .fpanel-foot .btn.primary'); await wait(700); };
const row = (label) => `.cmd-dialog .drow:has(> label[title="${label}"])`;
const pick = (label, value) => page.selectOption(`${row(label)} select`, value);
const fill = async (label, v) => { await page.fill(`${row(label)} input`, v); await wait(200); };
const cam = () => ev(() => JSON.parse(JSON.stringify(window.jdcad.doc.data.cam || null)));
const status = () => ev(() => document.querySelector('.cmd-dialog .fpanel-body > div:last-child')?.textContent || '');
const toasts = [];
await page.exposeFunction('noteToast', (t) => toasts.push(t));
await ev(() => new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('toast')) window.noteToast(n.textContent); }).observe(document.body, { childList: true, subtree: true }));
const desk = () => ev(() => {
  window.__files = []; window.__prints = [];
  const own = {
    exportFile: async ({ defaultName, data }) => { const p = `C:\\Users\\me\\Jobs\\${defaultName}`; window.__files.push({ path: p, data }); return p; },
    writeFile: async ({ path, data }) => { window.__files.push({ path, data }); return { path, size: data.length }; },
    printPdf: async (job) => { window.__prints.push(job); return `C:\\Users\\me\\Jobs\\${job.defaultName}`; },
    printPdfTo: async (job) => { window.__prints.push(job); return { path: job.path, size: job.html.length }; },
  };
  window.jdcadHost = new Proxy({}, { get: (_t, k) => own[k] || (async () => null) });
});
const browserAgain = () => ev(() => { delete window.jdcadHost; });
const waitGen = (n) => page.waitForFunction((k) => { const w = window.jdcad.camWs; const s = w.setup(); return s && s.ops.filter((o) => !o.suppressed).every((o) => w.paths.get(o.id)?.result || w.paths.get(o.id)?.error) && s.ops.length >= k; }, n, { timeout: 120000 });

try {
  // ---------------------------------------------------------------- the made-up plate
  const sk = await call('create_sketch', { plane: 'XY', geometry: [
    { type: 'rectangle', corner: [0, 0], size: [6, 4] }, { type: 'rectangle', corner: [0.75, 1.25], size: [2, 1.5] },
    { type: 'circle', center: [4.5, 1], radius: 0.125 }, { type: 'circle', center: [4.5, 3], radius: 0.125 },
  ] });
  const regions = sk.result?.regions || [];
  const outer = regions.reduce((a, r, i) => (r.area > (regions[a]?.area ?? -1) ? i : a), 0);
  const pocket = regions.findIndex((r) => Math.abs(r.area - 3) < 1e-6);
  const e1 = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1', region: outer }, d1: '3/4 in', op: 'new' } });
  const e2 = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1', region: pocket }, d1: '1/2 in', op: 'join' } });
  check(sk.ok && e1.ok && e2.ok && pocket >= 0, `a plate with a 1/4" deep pocket and two holes (${sk.error || e1.error || e2.error || JSON.stringify(regions.map((r) => r.area))})`);

  // ---------------------------------------------------------------- MANUFACTURE
  await ev(() => window.jdcad.setWorkspace('manufacture'));
  await wait(500);
  const tabs = await texts('.tb-tabs > *');
  check(tabs.includes('MILLING') && tabs.includes('TURNING'), `MILLING and TURNING tabs (${tabs.join(', ')})`);
  const groups = await texts('.tb-group .tb-group-label');
  check(['SETUP', '2D', '3D', 'DRILLING', 'ACTIONS', 'MANAGE'].every((g) => groups.includes(g)), `MILLING's groups (${groups.join(', ')})`);
  const menuWs = await ev(() => Object.keys(window.jdcad.workspaces));
  // (0.117.0 m117) one order for the shop's output workspaces: CUT, PRINT, MANUFACTURE
  check(menuWs.indexOf('printing') === menuWs.indexOf('cutting') + 1 && menuWs.indexOf('manufacture') === menuWs.indexOf('printing') + 1, `MANUFACTURE right after PRINT, PRINT right after CUT (${menuWs.join(', ')})`);

  // ---------------------------------------------------------------- Setup
  await ribbon('cam.setup');
  check(await dlgTitle() === 'SETUP', `the Setup dialog (${await dlgTitle()})`);
  await pick('Box Point', 'front-left');
  await fill('Side Offset', '1/16 in');
  await fill('Top Offset', '0.05 in');
  await wait(600);
  const sstat = await ev(() => document.querySelector('.cmd-dialog').textContent);
  check(/Stock 6 1\/8" x 4 1\/8" x 0?\.?8|Stock 6 1\/8" x 4 1\/8"/.test(sstat), `the stock's size previewed (${(sstat.match(/Stock [^·]+/) || [''])[0]})`);
  check(await ev(() => !!window.jdcad.camWs.root.getObjectByName('cam-stock')), 'the stock drawn while the dialog is open');
  await okBtn();
  let c = await cam();
  check(c?.setups?.length === 1 && c.setups[0].wcs.spot === 'front-left' && c.setups[0].machine === 'vmc-30', 'a setup kept: the machine, the WCS');
  check((await texts('#browser .tree-row .tn')).some((t) => t === 'Setup1'), 'the browser lists Setup1');

  // ---------------------------------------------------------------- Face, then 2D Adaptive
  await ribbon('cam.face');
  check(await dlgTitle() === 'FACE', 'Face opens');
  check(await ev(() => document.querySelector('.cmd-dialog .drow:has(> label[title="Tool"]) select').value) === 'fm-200', 'the face mill picked for Face');
  await page.waitForFunction(() => /\d+:\d\d · \d+ moves/.test(document.querySelector('.cmd-dialog')?.textContent || ''), null, { timeout: 60000 });
  await okBtn();
  await waitGen(1);
  await ribbon('cam.adaptive2d');
  check(await dlgTitle() === '2D ADAPTIVE', '2D Adaptive opens');
  check(await ev(() => [...document.querySelectorAll('.cmd-dialog .dgroup-head')].map((e) => e.textContent.trim()).join(',')) === 'TOOL,GEOMETRY,HEIGHTS,PASSES,LINKING', 'its sections: tool, geometry, heights, passes, linking');
  await pick('Tool', 'em-250');
  await page.waitForFunction(() => /\d+:\d\d · \d+ moves/.test(document.querySelector('.cmd-dialog')?.textContent || ''), null, { timeout: 60000 });
  check(await ev(() => !!window.jdcad.camWs.preview?.moves?.length), 'its toolpath previewed (worked out in the worker)');
  await okBtn();
  await waitGen(2);
  c = await cam();
  check(c.setups[0].ops[1]?.type === 'adaptive2d' && c.setups[0].ops[1].tool === 'em-250', 'the operation kept with its tool');
  const panel = await ev(() => document.getElementById('cam-toolpath')?.textContent || '');
  check(/2D ADAPTIVE1/.test(panel) && /Time\d+:\d\d/.test(panel), `the TOOLPATH panel tells its time (${panel.slice(0, 80)})`);

  // ---------------------------------------------------------------- 2D Contour with tabs
  await ribbon('cam.contour2d');
  await pick('Tool', 'em-250');
  await page.check(`${row('Multiple Depths')} input`);
  await fill('Maximum Stepdown', '0.4 in');
  await page.check(`${row('Tabs')} input`);
  await wait(300);
  check(await ev(() => getComputedStyle(document.querySelector('.cmd-dialog .drow:has(> label[title="Number of Tabs"])')).display !== 'none'), 'the tab fields show when Tabs is on');
  await page.waitForFunction(() => /\d+:\d\d · \d+ moves/.test(document.querySelector('.cmd-dialog')?.textContent || ''), null, { timeout: 60000 });
  await okBtn();
  // ---------------------------------------------------------------- Drill by diameter, peck
  await ribbon('cam.drill');
  await pick('Tool', 'dr-250');
  await pick('Holes', 'diameter');
  await fill('Smallest Diameter', '0.24 in');
  await fill('Largest Diameter', '0.26 in');
  await pick('Cycle', 'peck');
  await page.waitForFunction(() => /\d+:\d\d · \d+ moves/.test(document.querySelector('.cmd-dialog')?.textContent || ''), null, { timeout: 60000 });
  await okBtn();
  await waitGen(4);
  c = await cam();
  check(c.setups[0].ops.map((o) => o.type).join(',') === 'face,adaptive2d,contour2d,drill', `four operations in order (${c.setups[0].ops.map((o) => o.type)})`);
  const st = await call('cam', { action: 'state' });
  check(st.ok && st.result.setups[0].operations.every((o) => o.status === 'ok' && o.time_s > 0), `each generated, with its time (${st.ok ? st.result.setups[0].operations.map((o) => `${o.name} ${o.status} ${o.time_s}s`).join(', ') : st.error})`);

  // ---------------------------------------------------------------- edit by double-click, an expression, one undo step
  const sp = await call('set_parameter', { name: 'depth', expression: '0.2 in' });
  check(sp.ok, `a parameter (${sp.error || ''})`);
  // (the design's tools work in DESIGN: back to MANUFACTURE)
  await ev(() => window.jdcad.setWorkspace('manufacture'));
  await wait(400);
  await page.locator('#browser .tree-row', { hasText: '2D Adaptive1' }).first().dblclick();
  await wait(600);
  check(await dlgTitle() === 'EDIT 2D ADAPTIVE', `the edit dialog (${await dlgTitle()})`);
  await fill('Maximum Stepdown', 'depth');
  await wait(300);
  const bad = await ev(() => document.querySelector('.cmd-dialog .drow:has(> label[title="Maximum Stepdown"]) input').classList.contains('bad'));
  check(!bad, 'a parameter in the field');
  await okBtn();
  c = await cam();
  check(c.setups[0].ops[1].params.stepdown === 'depth', 'the expression kept');
  await page.keyboard.press('Control+z');
  await wait(500);
  c = await cam();
  check(c.setups[0].ops[1].params.stepdown !== 'depth' && c.setups[0].ops.length === 4, 'one undo step takes the edit back');
  await page.keyboard.press('Control+y');
  await wait(400);

  // ---------------------------------------------------------------- suppress from the row's menu
  await page.locator('#browser .tree-row', { hasText: 'Drill1' }).first().click({ button: 'right' });
  await wait(300);
  await page.locator('.menu .menu-item', { hasText: 'Suppress' }).first().click();
  await wait(400);
  check((await cam()).setups[0].ops[3].suppressed === true && await ev(() => !!document.querySelector('#browser .tree-row.cam-off')), 'suppressed: faded in the browser');
  await page.locator('#browser .tree-row', { hasText: 'Drill1' }).first().click({ button: 'right' });
  await wait(300);
  await page.locator('.menu .menu-item', { hasText: 'Unsuppress' }).first().click();
  await wait(400);

  // ---------------------------------------------------------------- Generate, Simulate
  await page.locator('#browser .tree-row', { hasText: 'Setup1' }).first().click();
  await ribbon('cam.generate');
  await waitGen(4);
  await ribbon('cam.simulate');
  await page.waitForFunction(() => !!document.getElementById('cam-simulate') && getComputedStyle(document.getElementById('cam-simulate')).display !== 'none', null, { timeout: 120000 });
  await page.click('#cam-simulate .sp-speed button:has-text("64x")');
  await page.click('#cam-simulate .btn.primary');
  await page.waitForFunction(() => window.jdcad.camWs.sim?.done, null, { timeout: 300000 });
  await wait(500);
  const simText = await ev(() => document.getElementById('cam-simulate').textContent);
  check(/No collisions, no cuts into the model/.test(simText), `no collisions, no cuts into the model (${simText.slice(0, 200)})`);
  const away = /Away from walls(\d+\.\d)%/.exec(simText);
  check(away && Number(away[1]) >= 99.5, `the stock left against the model, away from the walls (${away?.[1]}%)`);
  check(await ev(() => !!window.jdcad.camWs.sim.group.getObjectByName('cam-sim-stock')), 'the cut stock drawn');
  await h.shot('flow138_simulate');
  const st2 = await ev(() => { const w = window.jdcad.camWs; return w.setup().ops.map((o) => [o.name, w.statusOf(o).s, w.statusOf(o).words]); });
  check(st2.every((o) => o[1] === 'ok'), `every operation up to date after Generate (${st2.map((o) => o.join(' ')).join('; ')})`);
  await page.click('#cam-simulate .fp-btn[title="Close"]');
  await wait(400);

  // ---------------------------------------------------------------- Post Process, Setup Sheet
  await desk();
  await ribbon('cam.post');
  const pt = await dlgTitle();
  check(/POST PROCESS$/.test(pt || ''), `Post Process opens (${pt})`);
  check(await ev(() => !/Millimeter|G21/.test(document.querySelector('.cmd-dialog')?.textContent || '')), 'inches only: no millimeter choice (c121c fix round)');
  await okBtn();
  await page.waitForFunction(() => window.__files?.length > 0, null, { timeout: 120000 });
  const nc = (await ev(() => window.__files))[0];
  const L = nc.data.split('\n');
  check(/\.nc$/.test(nc.path), `the program saved (${nc.path})`);
  check(L[0] === '%' && /^O1001/.test(L[1]) && L.includes('G20') && L.includes('G54'), 'O1001, G20, G54');
  check(L.includes('T3 M06') && L.some((l) => /^G43 Z[\d.]+ H03$/.test(l)), 'the tool change and its length offset');
  check(L.some((l) => /^G0[23] X-?[\d.]+ Y-?[\d.]+ (Z-?[\d.]+ )?I-?[\d.]+ J-?[\d.]+/.test(l)), 'arcs with I J');
  check(L.some((l) => /^G98 G83 X[\d.]+ Y[\d.]+ Z-[\d.]+ R[\d.]+ Q[\d.]+ F/.test(l)) && L.includes('G80'), 'the peck cycle');
  check(L.includes('M30'), 'M30');
  await wait(500);
  check(toasts.some((t) => /^Program saved: C:\\Users\\me\\Jobs\\.*\.nc$/.test(t)), `said, checked clean (${toasts.slice(-1)})`);
  await groupMenu('ACTIONS', 'Setup Sheet');
  await page.waitForFunction(() => window.__prints?.length > 0, null, { timeout: 120000 });
  const job = (await ev(() => window.__prints))[0];
  check(/SETUP SHEET/.test(job.html) && /TOOLS/.test(job.html) && /OPERATIONS/.test(job.html) && /Total cycle time \d+:\d\d/.test(job.html) && /<svg/.test(job.html), 'the setup sheet: tools, operations, times, a top view');
  await browserAgain();

  // ---------------------------------------------------------------- Tool Library
  await ribbon('cam.tools');
  check(await dlgTitle() === 'TOOL LIBRARY', 'the Tool Library opens');
  await pick('Tool', 'sample:em-250');
  await page.click('.cmd-dialog button:has-text("Copy to My Tools")');
  await wait(300);
  await fill('Diameter', '0.2 in');
  await okBtn();
  const mine = await ev(() => window.jdcad.prefs.camTools?.tools || []);
  check(mine.length === 1 && Math.abs(mine[0].d - 0.2) < 1e-9 && mine[0].type === 'flat', `My Tools keeps the copy with its new diameter (${JSON.stringify(mine.map((t) => t.d))})`);

  // ---------------------------------------------------------------- save + reopen
  const text = await ev(() => window.jdcad.doc.serialize());
  await ev(async (tx) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(tx)); }, text);
  await wait(800);
  await ev(() => window.jdcad.setWorkspace('manufacture'));
  c = await cam();
  check(c?.setups?.[0]?.ops?.length === 4, 'the setup and its operations come back');
  const g2 = await call('cam', { action: 'generate' });
  check(g2.ok && g2.result.operations.every((o) => o.time_s > 0 && !o.error), `generated again after reopening (${g2.error || g2.result.operations.map((o) => o.time_s)})`);

  // ---------------------------------------------------------------- turning, through the tool
  const pts = [[0, 10], [0.5, 10], [0.5, 11.4], [0.4, 11.4], [0.4, 11.588], [0.5, 11.588], [0.5, 13], [0.375, 13], [0.375, 14], [0, 14]];
  const ssk = await call('create_sketch', { plane: 'XY', geometry: pts.map((p, i) => ({ type: 'line', from: p, to: pts[(i + 1) % pts.length] })) });
  const rev = await call('add_feature', { command: 'revolve', inputs: { profiles: { sketch: ssk.result?.sketch || 'Sketch2' }, axis: 'Y', mode: 'full', op: 'new' } });
  check(ssk.ok && rev.ok, `a made-up shaft (${ssk.error || rev.error || ''})`);
  const shaft = rev.result?.bodies_created?.[0];
  const ts = await call('cam', { action: 'create_setup', kind: 'turn', name: 'Lathe', wcs: { z_axis: '+Y' }, model: [shaft], material: 'steel' });
  check(ts.ok, `a turning setup (${ts.error || ''})`);
  for (const [type, tool, params] of [['tface', 'lt-rough', {}], ['trough', 'lt-rough', { leaveR: 0.01, leaveA: 0.005 }], ['tfinish', 'lt-finish', {}], ['tgroove', 'lt-groove', {}], ['tthread', 'lt-thread', { designation: '3/4-10 UNC', length: 0.75 }], ['tpart', 'lt-part', {}]]) {
    const r = await call('cam', { action: 'add_operation', setup: 'Lathe', type, tool, params });
    check(r.ok && r.result.time_s > 0 && !r.result.warnings?.length, `${type} (${r.error || `${r.result.time_s}s ${JSON.stringify(r.result.warnings)}`})`);
  }
  const ts2 = await call('cam', { action: 'simulate', setup: 'Lathe' });
  check(ts2.ok && ts2.result.collisions.length === 0 && ts2.result.stock_left.away_from_shoulders_pct === 100 && ts2.result.stock_left.parted, `the shaft turned: ${ts2.ok ? `${ts2.result.cycle_time_s}s, ${ts2.result.stock_left.within_pct}% within, ${ts2.result.stock_left.away_from_shoulders_pct}% away from shoulders` : ts2.error}`);
  const tp = await call('cam', { action: 'post', setup: 'Lathe' });
  check(tp.ok && /G76 X0\.6273 Z-0\.75/.test(tp.result.text) && /G96 S\d+ M03/.test(tp.result.text) && tp.result.checks.every((x) => x.sev !== 'error'), `the lathe program, checked (${tp.error || tp.result.checks.map((x) => x.text).join('; ')})`);
  await ev(() => window.jdcad.setWorkspace('manufacture'));
  await wait(300);
  await page.click('.tb-tabs > *:has-text("TURNING")');
  await wait(300);
  const tb = await ev(() => [...document.querySelectorAll('.tb-big[data-cmd]')].map((b) => b.dataset.cmd));
  check(['cam.setupTurn', 'cam.tface', 'cam.trough', 'cam.tfinish', 'cam.tgroove', 'cam.tthread', 'cam.tpart', 'cam.simulate', 'cam.post'].every((x) => tb.includes(x)), `TURNING's buttons (${tb.join(', ')})`);
  await page.locator('#browser .tree-row', { hasText: 'Profile Roughing1' }).first().click();
  await wait(400);
  await h.shot('flow138_turning');

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|GPU stall|swiftshader|WebGL/i.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(h.logs.slice(0, 5).join('\n'));
} finally {
  await h.close();
}
