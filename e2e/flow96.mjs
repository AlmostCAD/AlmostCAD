// Export IFC, the shop drawing plan's update 5, part 3 (0.93.0; the roadmap's: the duct exports as IFC for other coordination programs), as a user on the made-up sample set (its takeoff over its sheet) - no job's data:
//   - TAKEOFF > BUILD > SEND: Export IFC… (button and menu), the browser's root menu; with nothing built it says so
//   - its window (EXPORT IFC): Length unit, Level, Elevation, Move X / Y / Z, Turn, What goes (a row each; Hangers waits for
//     a layout), the hints, Export / Cancel; a bad length is refused with its box marked and the window stays
//   - the file (a download in the web build) read back by AlmostTakeoff's own IFC reader: feet, on Level 2 at its
//     elevation, each cut of straight duct a segment with its size and system, moved and turned into the project; the
//     boxes and air devices by their tags; the choices kept with the design (one undo step) and the window opens with them
//   - hangers laid out: the next file has them (Enter exports)
//   - the AI: takeoff ifc (units, level, include), its refusals; no console errors
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './harness.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';
import { readIfc, parseStep } from '../src/jdtakeoff/engine/ifc.js';

const SET = fs.readFileSync(new URL('../test/fixtures/jdtakeoff/sample-set.pdf', import.meta.url));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(250); };
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const toastText = () => ws(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const dlgOpen = () => ws(() => [...document.querySelectorAll('.modal .mh-title')].some((t) => t.textContent === 'EXPORT IFC'));
const at = (rs, label) => rs.find((r) => r.label === label) || {};
const rows = () => ws(() => [...document.querySelectorAll('.modal .tk-dlg .drow')].map((r) => ({ label: r.querySelector('label')?.textContent || '', value: r.querySelector('select')?.value ?? r.querySelector('input.inp')?.value ?? null, box: r.querySelector('input[type=checkbox]') ? { on: r.querySelector('input[type=checkbox]').checked, off: r.querySelector('input[type=checkbox]').disabled, words: r.querySelector('.chk span')?.textContent || '' } : null })));
const rowSel = (label, what) => `xpath=//div[contains(@class,"modal")]//div[contains(@class,"drow")][label[normalize-space()="${label}"]]//${what}`;
const fill = async (label, text) => { await page.fill(rowSel(label, 'input[contains(@class,"inp")]'), text); };
const exportBtn = '.modal .modal-foot .btn.primary';
const readDownload = async (dl) => fs.readFileSync(await dl.path(), 'utf8');

try {
  await run('takeoff.open');
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'the sample set\'s takeoff opens in TAKEOFF');
  await ws(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  // nothing built yet: it says so, no window
  await run('takeoff.ifc');
  check(!(await dlgOpen()) && /Nothing built yet: build the takeoff first \(BUILD > Build All\)/.test(await toastText()), `nothing built: it says to build first (${(await toastText()).slice(0, 80)})`);
  await call('takeoff', { action: 'all' });
  await wait(600);

  // ── BUILD > SEND ──
  await ws(() => { const t = [...document.querySelectorAll('.tb-tabs .tb-tab')].find((x) => x.textContent === 'BUILD'); t?.click(); });
  await wait(300);
  const grp = await ws(() => { const g = document.querySelector('.tb-group[data-group="SEND"]'); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(grp && grp.indexOf('takeoff.ifc') === grp.indexOf('takeoff.csv') + 1, `BUILD > SEND: Export IFC… after Export Takeoff List… (${grp})`);
  await page.click('.tb-group[data-group="SEND"] .tb-group-label');
  await wait(250);
  const menu = await ws(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => r.textContent.trim()));
  check(menu.some((t) => t.startsWith('Export IFC…')), `its menu has Export IFC… (${menu.join(' | ')})`);
  await page.keyboard.press('Escape'); await wait(200);
  const tip = await ws(() => window.jdcad.cmds.get('takeoff.ifc')?.tip || '');
  check(/for coordination tools/.test(tip), `its tip (${tip.slice(0, 60)})`);

  // ── the window ──
  await page.click('.tb-group[data-group="SEND"] [data-cmd="takeoff.ifc"]');
  await wait(500);
  check(await dlgOpen(), 'the EXPORT IFC window opens');
  let rs = await rows();
  check(rs.map((r) => r.label).join('|') === 'Length unit|Schema|Base quantities|Connections|Level|Elevation|Move X|Move Y|Move Z|Turn|Duct|Fittings|Accessories|Air devices|VAV boxes|Units|Flex|Hangers', `its rows (${rs.map((r) => r.label).join(', ')})`);
  check(at(rs, 'Length unit').value === 'mm' && at(rs, 'Level').value === 'Level 1' && /^0'?-?\s?0/.test(at(rs, 'Elevation').value) && at(rs, 'Turn').value === '0°', `at first: millimeters, Level 1, at 0, no move, no turn (${rs.filter((r) => !r.box).map((r) => r.value).join(', ')})`);
  check(rs.slice(10, 17).every((r) => r.box?.on && !r.box.off), 'Duct to Flex ticked');
  const hg = at(rs, 'Hangers').box;
  check(hg && !hg.on && hg.off && /^none laid out yet \(MODIFY > HANGERS\)$/.test(hg.words), `Hangers waits for a layout (${hg?.words})`);
  check(at(rs, 'Base quantities').box?.on && !at(rs, 'Base quantities').box.off && at(rs, 'Base quantities').box.words === 'lengths, areas and weight of each duct piece', `Base quantities is ticked at first (${at(rs, 'Base quantities').box?.words})`);
  const hints = await ws(() => [...document.querySelectorAll('.modal .tk-dlg .sl-hint')].map((x) => x.textContent));
  check(hints.length === 4 && /^Base quantities: each straight and fitting/.test(hints[1]) && /^Connections: each piece/.test(hints[2]) && /^Open the file beside the other models/.test(hints[3]) && /kept with the design/.test(hints[3]), 'its hints: what goes, base quantities, connections, where the file goes');
  check(await ws(() => document.activeElement?.closest('.drow')?.querySelector('label')?.textContent) === 'Level', 'the level is ready to type over');
  const foot = await ws(() => [...document.querySelectorAll('.modal .modal-foot .btn')].map((b) => b.textContent));
  check(foot.join() === 'Export,Cancel', `Export, Cancel (${foot})`);
  await h.shot('flow96-window');
  // a bad length: refused, the box marked, the window stays
  await fill('Move X', 'abc');
  await page.click(exportBtn); await wait(400);
  check(await dlgOpen() && await ws(() => !!document.querySelector('.modal .drow input.inp.bad')) && /"abc" is not a length/.test(await toastText()), `a bad length is refused (${(await toastText()).slice(-60)})`);
  // feet, Level 2 at 14 ft, moved 100 ft east and 50 ft north, turned a quarter
  await page.selectOption(rowSel('Length unit', 'select'), 'ft');
  await fill('Level', 'Level 2');
  await fill('Elevation', "14'");
  await fill('Move X', "100'");
  await fill('Move Y', "50'");
  await fill('Turn', '90');
  const s0 = await steps();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click(exportBtn)]);
  await wait(600);
  check(!(await dlgOpen()) && /\.ifc$/.test(dl.suggestedFilename()), `Export: the window closes, the file comes (${dl.suggestedFilename()})`);
  check(/IFC saved: .+ \(\d+ elements, \d+ connections, \d+ open ends\)/.test(await toastText()), `it says how many elements (${(await toastText()).slice(-60)})`);
  check((await steps()) === s0 + 1 && (await undoTop()) === 'Export IFC settings', `the choices kept with the design, one undo step (${await undoTop()})`);
  const text = await readDownload(dl);
  check(/^ISO-10303-21;/.test(text) && /FILE_SCHEMA\(\('IFC4'\)\);/.test(text), 'an IFC4 file');
  const M = readIfc(text);
  check(M.unit === 1 && M.storeys.length === 1 && M.storeys[0].name === 'Level 2' && Math.abs(M.storeys[0].elev - 14) < 1e-9, `in feet, on Level 2 at 14 ft (${M.storeys.map((s) => `${s.name} ${s.elev}`)})`);
  const segs = M.elements.filter((e) => e.kind === 'segment' && !/Flex/.test(e.name));
  check(segs.length > 10 && segs.every((e) => e.size && e.sys), `${segs.length} pieces of straight duct, each with its size and system`);
  // the first straight's first cut: turned a quarter about 0,0, then moved 100 ft and 50 ft, on the level
  const first = await ws(() => { const w = window.jdcad.takeoffWs; const m = w.tm.model(w.order.slice(0, w.shown)); const p = m.pieces.find((x) => x.kind === 'straight' && !w.job.runs.find((r) => r.id === x.run)?.leftOut); return { a: p.a, size: p.size, run: p.run }; });
  const want = [(-first.a[1] + 1200) / 12, (first.a[0] + 600) / 12, 14 + first.a[2] / 12];
  const got = segs.find((e) => Math.hypot(...e.axis.a.map((v, k) => v - want[k])) < 0.01);
  check(!!got && got.props.Line === first.run, `${first.run}'s first piece where it belongs in the project (${want.map((v) => v.toFixed(2))})`);
  const boxes = M.elements.filter((e) => e.kind === 'vav').map((e) => e.tag);
  const tagsIn = await ws(() => window.jdcad.takeoffWs.job.vavs.map((v) => v.tag));
  check(boxes.length === tagsIn.length && tagsIn.every((t) => boxes.includes(t)), `the VAV boxes by their tags (${boxes.join(', ')})`);
  check(M.elements.filter((e) => e.kind === 'terminal').length > 0 && M.systems.some((s) => s.sys === 'SA'), 'the air devices, the supply system');
  // base quantities: on at first, on every duct segment and fitting, read back by the reader
  const E1 = parseStep(text);
  const qsets = [...E1.values()].filter((e) => e.type === 'IFCELEMENTQUANTITY');
  const nameOf = (id) => E1.get(id).args[2];
  const nSeg = [...E1.values()].filter((e) => e.type === 'IFCDUCTSEGMENT').length, nFit = [...E1.values()].filter((e) => e.type === 'IFCDUCTFITTING').length;
  check(qsets.filter((q) => q.args[2] === 'Qto_DuctSegmentBaseQuantities').length === nSeg && qsets.filter((q) => q.args[2] === 'Qto_DuctFittingBaseQuantities').length === nFit && nSeg > 10 && nFit > 0, `a quantity set on each of the ${nSeg} segments and ${nFit} fittings`);
  const seg0 = M.elements.find((e) => e.kind === 'segment' && !/Flex/.test(e.name));
  check(['Length', 'GrossCrossSectionArea', 'OuterSurfaceArea'].every((k) => Number.isFinite(seg0.props[k])) && !('GrossWeight' in seg0.props), `a segment read back with its length and areas, no weight with no gauge set (${Object.keys(seg0.props).filter((k) => /Area|Weight/.test(k))})`);
  void nameOf;
  // the window opens with them
  await run('takeoff.ifc');
  rs = await rows();
  check(at(rs, 'Length unit').value === 'ft' && at(rs, 'Level').value === 'Level 2' && /14'/.test(at(rs, 'Elevation').value) && /100'/.test(at(rs, 'Move X').value) && /50'/.test(at(rs, 'Move Y').value) && at(rs, 'Turn').value === '90°', `the window opens with them (${rs.filter((r) => !r.box).map((r) => r.value).join(', ')})`);
  await page.click('.modal .modal-foot .btn:not(.primary)'); await wait(300);
  check(!(await dlgOpen()), 'Cancel closes it');

  // ── hangers laid out: the next file has them ──
  const lay = await call('takeoff', { action: 'layout_hangers' });
  check(lay.ok && lay.result.hung > 0, `hangers laid out (${lay.result?.hung})`);
  await run('takeoff.ifc');
  rs = await rows();
  check(at(rs, 'Hangers').box?.on && !at(rs, 'Hangers').box.off && at(rs, 'Hangers').box.words === 'rods, struts and straps', 'Hangers ticked now');
  check(at(rs, 'Base quantities').box?.on, 'Base quantities still ticked: it was kept on');
  // untick Base quantities: the next file has none
  await page.uncheck(rowSel('Base quantities', 'input[@type="checkbox"]'));
  await page.click(rowSel('Level', 'input[contains(@class,"inp")]'));
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.keyboard.press('Enter')]);
  await wait(500);
  const t2 = await readDownload(dl2);
  const nh = [...parseStep(t2).values()].filter((e) => e.type === 'IFCDISCRETEACCESSORY').length;
  check(nh === lay.result.hung, `Enter exports; the file has every hanger (${nh})`);
  check(!/IFCELEMENTQUANTITY|MASSUNIT/.test(t2), 'Base quantities unticked: the file has none');
  check((await ws(() => window.jdcad.doc.data.takeoff.ifc.quantities)) === false, 'the choice is kept with the design');
  await run('takeoff.ifc');
  rs = await rows();
  check(at(rs, 'Base quantities').box && !at(rs, 'Base quantities').box.on, 'the window opens with Base quantities unticked');
  await page.click('.modal .modal-foot .btn:not(.primary)'); await wait(300);
  await h.shot('flow96-after');

  // ── the browser's root menu ──
  const rootItems = await ws(() => window.jdcad.takeoffWs.rootMenu().map((x) => x.label).filter(Boolean));
  check(rootItems.indexOf('Export IFC…') === rootItems.indexOf('Export Takeoff List…') + 1, 'the browser\'s right-click: Export IFC… after Export Takeoff List…');

  // ── the AI ──
  const before = await steps();
  const [dl3, r3] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), call('takeoff', { action: 'ifc', path: 'C:\\x\\duct.ifc', units: 'mm', include: ['duct'], level: 'Level 3' })]);
  check(r3.ok && r3.result.elements > 10 && Object.keys(r3.result.groups).join() === 'duct' && r3.result.units === 'mm' && r3.result.level === 'Level 3', `the AI: ifc writes the duct alone in mm on Level 3 (${JSON.stringify(r3.result?.groups)})`);
  const M3 = readIfc(await readDownload(dl3));
  check(Math.abs(M3.unit - 0.003280839895) < 1e-12 && M3.storeys[0].name === 'Level 3' && M3.elements.every((e) => e.kind === 'segment'), 'its file: millimeters, Level 3, duct only');
  check((await steps()) === before && (await ws(() => window.jdcad.doc.data.takeoff.ifc.units)) === 'ft', 'the AI\'s choices are for its file only: no undo step, the design\'s kept');
  check(!/IFCELEMENTQUANTITY/.test(await readDownload(dl3)) && r3.result.quantities === false, 'the AI follows the design: no quantities');
  const [dl4, r4] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), call('takeoff', { action: 'ifc', path: 'C:\\x\\q.ifc', include: ['duct', 'fittings'], quantities: true })]);
  const T4 = await readDownload(dl4);
  check(r4.ok && r4.result.quantities === true && /Qto_DuctSegmentBaseQuantities/.test(T4) && /Qto_DuctFittingBaseQuantities/.test(T4), 'the AI: quantities true writes them for this file');
  check((await ws(() => window.jdcad.doc.data.takeoff.ifc.quantities)) === false, 'and the design\'s choice stays off');
  for (const [args, re] of [[{ quantities: 'yes' }, /quantities: true or false/], [{ units: 'm' }, /units: "mm"/], [{ include: ['pipes'] }, /include: a list of duct, fittings/], [{ offset: [1] }, /offset: \[x, y\]/]]) {
    const r = await call('takeoff', { action: 'ifc', path: 'C:\\x\\bad.ifc', ...args });
    check(!r.ok && re.test(r.error), `refused: ${JSON.stringify(args)} (${(r.error || '').slice(0, 70)})`);
  }
  const rel = await call('takeoff', { action: 'ifc', path: 'duct.ifc' });
  check(!rel.ok && /give the full path of the IFC file/.test(rel.error), `a path that is not whole is refused (${(rel.error || '').slice(0, 60)})`);

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
