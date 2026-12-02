// Other trades' models and clash checks, the shop drawing plan's update 5, part 3b (0.94.0; the roadmap's "other
// trades' models loaded for clash checks"), as a user on the made-up sample set - no job's data. The other trades'
// model is made up here, round one straight duct of the sample's: a beam into its top, a pipe running 2" beside it, a
// wall it passes through by an opening, a sprinkler and a light far off, another drawing of the duct itself:
//   - TAKEOFF > CHECK > COORDINATE: Load Model…, Clash Check… (and its menu: Model Placement…); Clash Check with no
//     model says to load one
//   - Load Model…: the file read off the UI thread, what came in (by trade), the browser's Models folder (its eye, a
//     trade's eye; Mechanical put away at first), the model see-through in the view
//   - CHECKS: the beam it hits (how deep), nothing for the wall's opening; CLASH CHECK's clearance lists the pipe (how
//     far off); picking a clash lights the element; Accept / Not Accepted; a trade put away is not checked; the duct's
//     other drawing shown hits it
//   - Model Placement… moves the model with the placement (one undo step); Remove Model and its undo (no reading again)
//   - the AI: models, clash_check, accept_clash, show_model, load_model (the desktop's: refused here), remove_model;
//     no console errors
//   - (0.101.0) a Revit model with ducts (the Revit reader's decoder stood in for, e2e/fixtures/rvt-stand-in.mjs): its
//     ducts drawn at their real size (a turned one by its own volume, not its box's), the one with no connector placed as
//     its box, said in the message and the AI's models; rvt-rs's own synthetic Revit file read by the real decoder
import fs from 'node:fs';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './harness.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';
import { Step } from '../test/fixtures/ifcstep.mjs';
import { standInRvtReader, REVIT_DUCTS_BYTES } from './fixtures/rvt-stand-in.mjs';

const SET = fs.readFileSync(new URL('../test/fixtures/jdtakeoff/sample-set.pdf', import.meta.url));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }
const DIR = path.join(process.env.TMPDIR || '/tmp', 'flow97');
fs.mkdirSync(DIR, { recursive: true });

const h = await launch();
const { page, check } = h;
await standInRvtReader(page.context());
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = async (id) => { await page.evaluate((i) => { window.jdcad.runCommand(i); }, id); await wait(250); };
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const toastText = () => ws(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const dlgTitle = () => ws(() => [...document.querySelectorAll('.modal .mh-title')].map((t) => t.textContent).join(','));
const trades = () => ws(() => window.jdcad.takeoffWs.problems.filter((p) => p.kind === 'trades').map((p) => ({ sev: p.sev, text: p.text, sub: p.sub, key: p.link?.key, accepted: p.link?.accepted })));
const rowSel = (label) => `xpath=//div[contains(@class,"modal")]//div[contains(@class,"drow")][label[normalize-space()="${label}"]]//input[contains(@class,"inp")]`;
const okBtn = '.modal .modal-foot .btn.primary';
const shot = async (name) => { if (process.env.E2E_SHOTS) { await wait(1500); await h.shot(`flow97-${name}`); } };
const browserRows = () => ws(() => [...document.querySelectorAll('.tree-row')].map((r) => ({ label: r.querySelector('.tn')?.textContent || '', badge: r.querySelector('.badge')?.textContent || '', eye: r.querySelector('.vis') ? !r.querySelector('.vis').classList.contains('off') : null })));

/** The made-up model round a straight duct box (the takeoff's inches, placed into the project as the design's placement says). */
function modelRound(b, place, at0 = { beam: 0.4, pipe: 0.4 }) {
  const s = new Step();
  s.units({ name: 'INCH', m: 0.0254 });
  const o = s.lp();
  const [u, v, w] = b.ax;
  const at = (a, bb, cc) => [0, 1, 2].map((j) => b.c[j] + a * u[j] + bb * v[j] + cc * w[j]);
  const W = (p) => place(p);
  // a box in the duct's own axes (along, across, up from its middle), its corners placed
  const boxOf = (cls, name, a0, a1, b0, b1, c0, c1) => {
    const C = [[a0, b0, c0], [a1, b0, c0], [a1, b1, c0], [a0, b1, c0], [a0, b0, c1], [a1, b0, c1], [a1, b1, c1], [a0, b1, c1]].map(([a, bb, cc]) => W(at(a, bb, cc)));
    const list = s.add('IFCCARTESIANPOINTLIST3D', `(${C.map((p) => `(${p.map((x) => (Number.isInteger(x) ? `${x}.` : String(x))).join(',')})`).join(',')})`);
    const q = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    const tris = q.flatMap((f) => [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]).map((t) => `(${t.map((k) => k + 1).join(',')})`).join(',');
    return s.el(cls, name, o, [s.add('IFCTRIANGULATEDFACESET', list, '$', '.T.', `(${tris})`, '$')]);
  };
  const [hu, hv, hw] = b.h;
  const A = at0.beam * hu, P = at0.pipe * hu;
  boxOf('IFCBEAM', 'W-Wide Flange:W12X26:1001', A - 3, A + 3, -hv - 24, hv + 24, hw - 3, hw + 15);
  boxOf('IFCPIPESEGMENT', 'Copper:Type L:1002', P - 12, P + 12, hv + 2, hv + 4, -1, 1);
  boxOf('IFCFIRESUPPRESSIONTERMINAL', 'Pendent:Standard:1003', 0, 2, hv + 200, hv + 202, -2, 0);
  boxOf('IFCLIGHTFIXTURE', 'Troffer 2x4:1004', 30, 54, hv + 300, hv + 324, -hw - 30, -hw - 26);
  boxOf('IFCDUCTSEGMENT', 'Rectangular Duct:Supply:1005', -hu * 0.9, hu * 0.9, -hv, hv, -hw, hw);
  // a wall across the duct with an opening round it (the wall whole, its opening cut by a relation)
  const wall = boxOf('IFCWALL', 'Basic Wall:Interior 8in:1006', -hu * 0.5 - 4, -hu * 0.5 + 4, -hv - 120, hv + 120, -hw - 60, hw + 60);
  const op = boxOf('IFCOPENINGELEMENT', 'Opening:1007', -hu * 0.5 - 10, -hu * 0.5 + 10, -hv - 4, hv + 4, -hw - 4, hw + 4);
  s.add('IFCRELVOIDSELEMENT', "'v1'", '$', '$', '$', wall, op);
  return s.text();
}

try {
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

  // ── CHECK > COORDINATE ──
  await ws(() => { const t = [...document.querySelectorAll('.tb-tabs .tb-tab')].find((x) => x.textContent === 'CHECK'); t?.click(); });
  await wait(300);
  const groups = await ws(() => [...document.querySelectorAll('.tb-group')].filter((g) => g.offsetParent).map((g) => g.dataset.group));
  const btns = await ws(() => { const g = document.querySelector('.tb-group[data-group="COORDINATE"]'); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(groups.indexOf('COORDINATE') === groups.indexOf('PROBLEMS') + 1 && btns?.join() === 'takeoff.loadModel,takeoff.clashCheck,building.toTakeoff,takeoff.markWall', `CHECK > COORDINATE after PROBLEMS: Load Model…, Clash Check…, Use Rooms in Takeoff, Mark Rated Wall… (${groups} / ${btns})`);
  await page.click('.tb-group[data-group="COORDINATE"] .tb-group-label');
  await wait(250);
  const menu = await ws(() => [...document.querySelectorAll('.menu .menu-item, .ctx-menu .menu-item')].map((m) => m.textContent.trim()).filter(Boolean));
  check(['Load Model…', 'Model Placement…', 'Clash Check…', 'Use Rooms in Takeoff'].every((x, i) => menu.findIndex((m) => m.startsWith(x)) === i), `its menu: Load Model…, Model Placement…, Clash Check…, Use Rooms in Takeoff (${menu.join(', ')})`);
  await page.keyboard.press('Escape');
  await page.locator('.tb-big[data-cmd="takeoff.loadModel"]').hover();
  await wait(900);
  const tip = await ws(() => document.querySelector('.tt-desc')?.textContent || '');
  check(/IFC \(\.ifc\) or Revit \(\.rvt\)/.test(tip) && /see-through/.test(tip), `Load Model's tip (${tip.slice(0, 80)})`);
  check(await ws(() => !window.jdcad.cmds.get('takeoff.clashCheck').enabled(window.jdcad)), 'Clash Check… waits for a model');
  await ws(() => window.jdcad.takeoffWs.models.clashDialog());
  check(/Load another trade's model first \(CHECK > COORDINATE > Load Model…\)/.test(await toastText()), 'with no model it says to load one');

  // ── the model, round a straight duct of the sample's ──
  const b = await ws(() => { const w = window.jdcad.takeoffWs; const bs = w.checked.boxes.filter((x) => x.kind === 'straight' && Math.abs(x.ax[0][2]) < 0.01 && x.h[0] > 48); bs.sort((p, q) => q.h[0] - p.h[0]); return bs[0]; });
  const pl = await ws(() => window.jdcad.takeoffWs.models.placement());
  check(b && pl, `a straight duct to build round (${b?.key}, ${Math.round((b?.h[0] || 0) * 2)}" long) and the placement (${JSON.stringify(pl)})`);
  const rot = (pl.turn * Math.PI) / 180;
  const place = (p) => [p[0] * Math.cos(rot) - p[1] * Math.sin(rot) + pl.offset[0], p[0] * Math.sin(rot) + p[1] * Math.cos(rot) + pl.offset[1], p[2] + pl.offset[2] + pl.elevation];
  // (where along it nothing else of the duct is within 3 ft: the beam's and the pipe's spots)
  const others = await ws((key) => window.jdcad.takeoffWs.checked.boxes.filter((x) => x.key !== key).map((x) => ({ c: x.c, r: [0, 1, 2].map((i) => x.h[0] * Math.abs(x.ax[0][i]) + x.h[1] * Math.abs(x.ax[1][i]) + x.h[2] * Math.abs(x.ax[2][i])) })), b.key);
  const freeAt = (f) => {
    const c = [0, 1, 2].map((j) => b.c[j] + f * b.h[0] * b.ax[0][j]);
    const r = b.h[1] + 36;
    return others.every((o) => [0, 1, 2].some((j) => Math.abs(o.c[j] - c[j]) > o.r[j] + (j === 2 ? b.h[2] + 24 : r)));
  };
  const spots = [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6].filter(freeAt);
  check(spots.length >= 1, `a spot along it clear of the rest of the duct (${spots})`);
  const file = path.join(DIR, 'Coordination Model.ifc');
  fs.writeFileSync(file, modelRound(b, place, { beam: spots[0] ?? 0.4, pipe: spots[1] ?? spots[0] ?? 0.4 }));
  const fc = page.waitForEvent('filechooser', { timeout: 10000 });
  await ws(() => { window.jdcad.runCommand('takeoff.loadModel'); });
  await (await fc).setFiles(file);
  await page.waitForFunction(() => window.jdcad.takeoffWs.models.list.length === 1, null, { timeout: 60000 });
  await wait(500);
  const t1 = await toastText();
  check(/Coordination Model: 6 elements \(Structure 1, Architecture 1, Piping 1, Fire protection 1, Electrical 1, Mechanical 1\); Mechanical put away/.test(t1), `what came in, by trade (${t1.slice(0, 200)})`);
  check((await undoTop()) === 'Load Model', `one undo step: Load Model (${await undoTop()})`);
  const kept = await ws(() => window.jdcad.doc.data.takeoff.models[0]);
  check(kept.name === 'Coordination Model' && kept.file === 'Coordination Model.ifc' && kept.shown === true && kept.hidden.join() === 'mechanical' && !kept.path, `the design keeps it: name, file, shown, Mechanical put away, no path in a browser (${JSON.stringify(kept)})`);
  const view = await ws(() => { const g = window.jdcad.takeoffWs.models.root.children[0]; return g ? g.children.map((m) => ({ name: m.name.split('-').pop(), vis: m.visible, see: m.material.transparent && m.material.opacity < 0.5 })) : null; });
  check(view && view.length >= 6 && view.every((m) => m.see) && view.filter((m) => !m.vis).map((m) => m.name).join() === 'mechanical', `the view: a see-through mesh a trade, Mechanical hidden (${JSON.stringify(view)})`);
  await ws(() => window.jdcad.browser.render());
  await wait(200);
  let rows = await browserRows();
  const mrow = rows.find((r) => r.label === 'Coordination Model');
  check(rows.some((r) => r.label === 'Models' && r.badge === '1') && mrow && mrow.badge === '6' && mrow.eye === true, `the browser: Models (1), Coordination Model with its 6 elements and its eye (${JSON.stringify(mrow)})`);

  await ws(() => window.jdcad.takeoffWs.models.fit(window.jdcad.takeoffWs.models.list[0].id));
  await shot('1-loaded');
  // ── CHECKS ──
  let tr = await trades();
  const beam = tr.find((p) => /hits W-Wide Flange:W12X26 \(beam\)$/.test(p.text));
  check(beam && beam.sev === 'error' && /^Structure, Coordination Model: 3" into it — go over, under or around$/.test(beam.sub), `CHECKS: the duct hits the beam, 3" into it (${JSON.stringify(beam)})`);
  check(!tr.some((p) => /Wall|Rectangular Duct|Pendent|Troffer|Copper/i.test(p.text)), `nothing for the wall's opening, the duct's other drawing put away, what is far off, the pipe 2" away (${tr.map((p) => p.text).join(' | ')})`);
  await ws(() => window.jdcad.runCommand('takeoff.check'));
  await wait(300);
  const listed = await ws(() => [...document.querySelectorAll('#takeoff-panel .sp-check')].map((r) => r.textContent));
  check(listed.some((t) => /hits W-Wide Flange:W12X26 \(beam\)/.test(t)), 'the panel\'s CHECKS lists it');

  // ── CLASH CHECK with a clearance ──
  await run('takeoff.clashCheck');
  check((await dlgTitle()) === 'CLASH CHECK', `CLASH CHECK opens (${await dlgTitle()})`);
  const hint = await ws(() => [...document.querySelectorAll('.modal .sl-hint')].map((x) => x.textContent).join(' '));
  check(/Checked against what is shown: Coordination Model: Structure, Architecture, Piping, Fire protection, Electrical/.test(hint) && !/Mechanical/.test(hint.split('.')[0]), `it says what is checked (${hint.slice(0, 140)})`);
  check((await page.inputValue(rowSel('Clearance'))) === '0"', 'Clearance starts at 0"');
  await shot('2-clash-check');
  await page.fill(rowSel('Clearance'), 'abc');
  await page.click(okBtn);
  await wait(250);
  check((await dlgTitle()) === 'CLASH CHECK' && (await ws(() => document.querySelector('.modal .drow input.bad') !== null)), 'a clearance it cannot read: marked, the window stays');
  await page.fill(rowSel('Clearance'), '3');
  await page.click(okBtn);
  await wait(600);
  tr = await trades();
  const pipe = tr.find((p) => /Copper:Type L/.test(p.text));
  check(pipe && pipe.sev === 'warn' && /is within 3" of Copper:Type L \(pipe\)$/.test(pipe.text) && /2" off — less room than the 3" clearance/.test(pipe.sub), `the pipe 2" off is within the 3" clearance (${JSON.stringify(pipe)})`);
  const nHit = tr.filter((p) => p.sev === 'error').length, nNear = tr.filter((p) => p.sev === 'warn').length;
  check(new RegExp(`${nHit} clash${nHit === 1 ? '' : 'es'}, ${nNear} within the clearance`).test(await toastText()), `it says what it found: ${nHit} hit, ${nNear} within the clearance (${(await toastText()).slice(-80)})`);
  check((await undoTop()) === 'Clash Clearance' && (await ws(() => window.jdcad.doc.data.takeoff.clash.clearance)) === 3, 'the clearance kept with the design (one undo step)');
  const lit = await ws(() => { const m = window.jdcad.takeoffWs.models; return m.lit ? { el: m.lit.element, name: m.loaded.get(m.lit.model).prepared.elements[m.lit.element].name, n: m.lit.mesh.geometry.attributes.position.count } : null; });
  check(lit && /W12X26/.test(lit.name) && lit.n === 36, `the first clash picked: the view there, the beam lit (${JSON.stringify(lit)})`);

  await shot('3-picked');
  // ── Accept ──
  check(await ws(() => !!document.querySelector('#takeoff-panel .btn') && [...document.querySelectorAll('#takeoff-panel .btn')].some((b) => b.textContent.trim() === 'Accept')), 'the picked clash has Accept');
  await ws(() => [...document.querySelectorAll('#takeoff-panel .btn')].find((b) => b.textContent.trim() === 'Accept').click());
  await wait(300);
  tr = await trades();
  check((await undoTop()) === 'Accept Clash' && tr.find((p) => p.key === beam.key)?.sev === 'info' && /^Accepted: .* hits W-Wide Flange:W12X26 \(beam\)$/.test(tr.find((p) => p.key === beam.key)?.text), `Accept: a note from now on (${await undoTop()})`);
  check(await ws(() => [...document.querySelectorAll('#takeoff-panel .btn')].some((b) => b.textContent.trim() === 'Not Accepted')), 'and Not Accepted takes it back');
  await ws(() => [...document.querySelectorAll('#takeoff-panel .btn')].find((b) => b.textContent.trim() === 'Not Accepted').click());
  await wait(300);
  check((await trades()).find((p) => p.key === beam.key)?.sev === 'error' && (await undoTop()) === 'Clash Not Accepted', 'Not Accepted: a clash again');

  // ── a trade's eye, the duct's other drawing ──
  await ws(() => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'Coordination Model'); r?.querySelector('.tw')?.click(); });
  await wait(250);
  rows = await browserRows();
  const tradeRows = ['Structure', 'Architecture', 'Piping', 'Fire protection', 'Electrical', 'Mechanical'].map((l) => rows.find((r) => r.label === l)).filter(Boolean);
  check(tradeRows.length === 6 && tradeRows.every((r) => r.badge === '1') && tradeRows.find((r) => r.label === 'Mechanical').eye === false, `its trades under it, each with its eye, Mechanical's off (${JSON.stringify(tradeRows)})`);
  await ws(() => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'Structure'); r?.querySelector('.vis')?.click(); });
  await wait(400);
  check(!(await trades()).some((p) => /W12X26/.test(p.text)) && (await undoTop()) === 'Hide Structure', `Structure put away: not checked (${await undoTop()})`);
  await ws(() => window.jdcad.takeoffWs.models.setTradeShown(window.jdcad.takeoffWs.models.list[0].id, 'structure', true));
  await ws(() => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'Mechanical'); r?.querySelector('.vis')?.click(); });
  await wait(400);
  const dd = (await trades()).find((p) => /hits Rectangular Duct:Supply$/.test(p.text));
  check(dd && dd.sev === 'error', `Mechanical shown: the duct's other drawing hits it (${dd?.text})`);
  await ws(() => window.jdcad.takeoffWs.models.setTradeShown(window.jdcad.takeoffWs.models.list[0].id, 'mechanical', false));
  await wait(300);

  // ── Model Placement ──
  await run('takeoff.modelPlacement');
  check((await dlgTitle()) === 'MODEL PLACEMENT', `MODEL PLACEMENT opens (${await dlgTitle()})`);
  const prow = await ws(() => [...document.querySelectorAll('.modal .tk-dlg .drow label')].map((l) => l.textContent));
  check(prow.join() === 'Elevation,Move X,Move Y,Move Z,Turn', `its rows (${prow})`);
  await shot('4-placement');
  const m0 = await ws(() => window.jdcad.takeoffWs.models.root.children[0].matrix.elements[12]);
  await page.fill(rowSel('Move X'), "50'");
  await page.click(okBtn);
  await wait(500);
  const m1 = await ws(() => window.jdcad.takeoffWs.models.root.children[0].matrix.elements[12]);
  check(Math.abs((m0 - m1) - 600 * Math.cos(rot)) < 1e-6 && (await undoTop()) === 'Model Placement', `the takeoff's plan 50' east in the project: the model 50' the other way over it (${m0} -> ${m1}; ${await undoTop()})`);
  check(!(await trades()).some((p) => p.key === beam.key), 'and the beam is no longer over that duct');
  check((await ws(() => window.jdcad.doc.data.takeoff.ifc.offset[0])) === 600, 'it is the design\'s Export IFC placement');
  await ws(() => window.jdcad.undo());
  await wait(500);
  check((await trades()).some((p) => /W12X26/.test(p.text)) && Math.abs((await ws(() => window.jdcad.takeoffWs.models.root.children[0].matrix.elements[12])) - m0) < 1e-6, 'Undo: back, the beam hit again');

  // ── the same file again: read again in place (the web version's way back to a model the design keeps) ──
  const fc2 = page.waitForEvent('filechooser', { timeout: 10000 });
  await ws(() => { window.jdcad.runCommand('takeoff.loadModel'); });
  await (await fc2).setFiles(file);
  await page.waitForFunction(() => window.jdcad.doc.history.undoStack.at(-1)?.label === 'Reload Model', null, { timeout: 60000 });
  await wait(400);
  const again = await ws(() => ({ n: window.jdcad.takeoffWs.models.list.length, hidden: window.jdcad.takeoffWs.models.list[0].hidden.join() }));
  check(again.n === 1 && again.hidden === 'mechanical', `the same file again: read again in its own row, as it was (${JSON.stringify(again)})`);

  // ── the model's right-click, Remove and its Undo ──
  await ws(() => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'Coordination Model'); r?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 300 })); });
  await wait(250);
  const rmenu = await ws(() => [...document.querySelectorAll('.menu .menu-item, .ctx-menu .menu-item')].map((m) => m.textContent.trim()).filter(Boolean));
  check(['Hide', 'Fit', 'Reload…', 'Model Placement…', 'Clash Check…', 'Remove Model'].every((x) => rmenu.some((m) => m.startsWith(x))), `the model's right-click (${rmenu.join(', ')})`);
  await page.keyboard.press('Escape');
  await ws(() => window.jdcad.takeoffWs.models.remove(window.jdcad.takeoffWs.models.list[0].id));
  await wait(400);
  check((await undoTop()) === 'Remove Model' && !(await trades()).length && (await ws(() => window.jdcad.takeoffWs.models.root.children.length)) === 0, 'Remove Model: out of the view and the checks');
  await ws(() => window.jdcad.undo());
  await wait(500);
  const back = await ws(() => { const m = window.jdcad.takeoffWs.models; const L = m.loaded.get(m.list[0]?.id); return { n: m.list.length, loaded: !!L?.prepared, reading: !!L?.reading, view: m.root.children.length }; });
  check(back.n === 1 && back.loaded && !back.reading && back.view === 1 && (await trades()).some((p) => /W12X26/.test(p.text)), `Undo brings it back as it was, not read again (${JSON.stringify(back)})`);

  // ── the AI ──
  const ml = await call('takeoff', { action: 'models' });
  check(ml.ok && ml.result.models.length === 1 && ml.result.models[0].trades.structure.elements === 1 && ml.result.models[0].trades.mechanical.shown === false && ml.result.clearance_in === 3, `the AI: models (${JSON.stringify(ml.result?.models?.[0]?.trades || ml.error).slice(0, 160)})`);
  const cc = await call('takeoff', { action: 'clash_check', clearance: 0 });
  const hit = cc.result?.clashes?.find((x) => x.key === beam.key);
  check(cc.ok && cc.result.hits === nHit && cc.result.near === 0 && hit.kind === 'hit' && Math.abs(hit.depth_in - 3) < 0.01 && hit.element.ifc === 'IFCBEAM' && hit.element.trade === 'structure' && hit.model === 'Coordination Model', `clash_check: the beam, 3" (${JSON.stringify(hit || cc.error).slice(0, 220)})`);
  const ac = await call('takeoff', { action: 'accept_clash', key: hit.key });
  const cc2 = await call('takeoff', { action: 'clash_check' });
  check(ac.ok && ac.result.accepted && cc2.result.accepted === 1 && cc2.result.hits === nHit - 1 && cc2.result.clashes.find((x) => x.key === hit.key)?.kind === 'accepted', 'accept_clash: accepted');
  check((await call('takeoff', { action: 'accept_clash', key: hit.key, accepted: false })).ok && (await call('takeoff', { action: 'clash_check' })).result.hits === nHit, 'accepted: false checks it again');
  const sm = await call('takeoff', { action: 'show_model', trades: { structure: false } });
  const cc3 = await call('takeoff', { action: 'clash_check' });
  check(sm.ok && sm.result.model.trades.structure.shown === false && !cc3.result.clashes.some((x) => x.element.trade === 'structure'), 'show_model: Structure put away, nothing of it hit');
  await call('takeoff', { action: 'show_model', trades: { structure: true } });
  for (const [args, re] of [[{ action: 'load_model', path: 'C:\\x\\Structure.ifc' }, /needs the AlmostCAD desktop app/], [{ action: 'load_model', path: 'C:\\x\\Structure.dwg' }, /an IFC \(\.ifc\) or Revit \(\.rvt\)/], [{ action: 'show_model', model: 'nope', shown: true }, /no model "nope"/], [{ action: 'show_model', trades: { pipes: true } }, /trades: \{ trade: true or false \}/], [{ action: 'accept_clash', key: 'x' }, /no clash has that key now/], [{ action: 'clash_check', clearance: -1 }, /clearance: inches kept clear/]]) {
    const r = await call('takeoff', args);
    check(!r.ok && re.test(r.error), `refused: ${JSON.stringify(args)} (${(r.error || '').slice(0, 70)})`);
  }
  const pr = await call('takeoff', { action: 'problems', kinds: ['trades'] });
  check(pr.ok && JSON.stringify(pr.result).includes('W12X26'), 'problems: kind trades lists it');
  const rm = await call('takeoff', { action: 'remove_model' });
  check(rm.ok && rm.result.removed === 'Coordination Model' && !rm.result.models.length, 'remove_model');

  // ── (0.101.0) a Revit model's ducts at their real size: the file read through the Revit reader's worker and rvt-rs's own
  // writer (its decoder stood in for: e2e/fixtures/rvt-stand-in.mjs), a 24x12 duct turned 30 degrees drawn as itself, not
  // as the box round it; the one duct with no connector placed stays its box, and the message says so ──
  const rvtFile = path.join(DIR, 'Made-up Rvt Ducts.rvt');
  fs.writeFileSync(rvtFile, REVIT_DUCTS_BYTES);
  const fcRvt = page.waitForEvent('filechooser', { timeout: 10000 });
  await ws(() => { window.jdcad.runCommand('takeoff.loadModel'); });
  await (await fcRvt).setFiles(rvtFile);
  await page.waitForFunction(() => { const M = window.jdcad.takeoffWs.models; return M.list.length === 1 && !!M.loaded.get(M.list[0].id)?.prepared; }, null, { timeout: 120000 });
  await wait(500);
  const tr1 = await toastText();
  check(/Made-up Rvt Ducts: 15 elements \(Mechanical 15\); Mechanical put away \(its eye in the browser shows it\); 8 of 9 ducts at their Revit size, 1 from its box only/.test(tr1), `what came in, with the ducts at their Revit size (${tr1.slice(-200)})`);
  const vols = await ws(() => {
    const M = window.jdcad.takeoffWs.models, P = M.loaded.get(M.list[0].id).prepared;
    const vol = (name) => {
      const k = P.elements.findIndex((e) => e.name === name);
      const part = P.trades.find((t) => t.trade === P.elements[k].trade);
      const idx = part.geometry.index.array, pos = part.geometry.attributes.position.array;
      let v = 0;
      for (let t = 0; t < idx.length; t += 3) {
        if (part.elem[idx[t]] !== k) continue;
        const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map((i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
        v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
      }
      return { v: v / 6, how: P.elements[k].revit }; // how the .rvt reader drew it: 'real' or 'box'
    };
    return { turned: vol('Rectangular Duct:Radius Elbows / Taps:2002'), round: vol('Round Duct:Taps:2005'), boxed: vol('Duct-2008') };
  });
  check(vols.turned.how === 'real' && Math.abs(vols.turned.v / (24 * 12 * 144) - 1) < 0.005, `the 24x12 turned 30 degrees, 12 ft: its own volume, not its box's (${Math.round(vols.turned.v)} cu in)`);
  check(vols.round.how === 'real' && Math.abs(vols.round.v / (Math.PI * 36 * 96) - 1) < 0.012, `the 12" round turned 135 degrees, 8 ft: its own volume (${Math.round(vols.round.v)} cu in)`);
  check(vols.boxed.how === 'box' && vols.boxed.v > 3 * 16 * 10 * 96, `the duct with no connector placed: its box (${Math.round(vols.boxed.v)} cu in)`);
  const mr = await call('takeoff', { action: 'models' });
  check(mr.ok && JSON.stringify(mr.result.models[0].revit_ducts) === JSON.stringify({ at_revit_size: 8, box_only: 1, own_size: 8 }), `the AI: models says so for the .rvt model (${JSON.stringify(mr.result?.models?.[0]?.revit_ducts || mr.error)})`);
  await call('takeoff', { action: 'remove_model' });
  // rvt-rs's own synthetic Revit file, through the real decoder: nothing in it to show
  const synth = path.join(DIR, 'mep-2024.rvt');
  fs.copyFileSync(new URL('../test/fixtures/rvt/mep-2024.rvt', import.meta.url), synth);
  const fcSynth = page.waitForEvent('filechooser', { timeout: 10000 });
  await ws(() => { window.jdcad.runCommand('takeoff.loadModel'); });
  await (await fcSynth).setFiles(synth);
  await page.waitForFunction(() => /mep-2024\.rvt: nothing in it has a shape to show/.test([...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')), null, { timeout: 120000 }).catch(() => {});
  check(/mep-2024\.rvt: nothing in it has a shape to show/.test(await toastText()), 'rvt-rs\'s synthetic Revit file: the reader read it, nothing in it to show');

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
