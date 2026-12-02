// Export IFC's connections and schema (0.104.0), as a user on the made-up sample set (no job's data):
//   - the EXPORT IFC window: Schema (IFC 4 | IFC 4.3) after Length unit, Connections ticked at first, its hint
//   - the file (IFC 4): ports nested in their pieces and joined (IFCRELCONNECTSPORTS), the toast counts connections and open
//     ends; again in IFC 4.3: FILE_SCHEMA IFC4X3_ADD2, the same pieces; the choices kept with the design (one undo step)
//   - Connections unticked: no ports in the file, no count in the toast
//   - the AI: takeoff ifc with schema and ports (the answer's connections), its refusals; no console errors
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
const rows = () => ws(() => [...document.querySelectorAll('.modal .tk-dlg .drow')].map((r) => ({ label: r.querySelector('label')?.textContent || '', value: r.querySelector('select')?.value ?? r.querySelector('input.inp')?.value ?? null, box: r.querySelector('input[type=checkbox]') ? { on: r.querySelector('input[type=checkbox]').checked, words: r.querySelector('.chk span')?.textContent || '' } : null })));
const at = (rs, label) => rs.find((r) => r.label === label) || {};
const rowSel = (label, what) => `xpath=//div[contains(@class,"modal")]//div[contains(@class,"drow")][label[normalize-space()="${label}"]]//${what}`;
const exportBtn = '.modal .modal-foot .btn.primary';
const readDownload = async (dl) => fs.readFileSync(await dl.path(), 'utf8');
const countOf = (text, type) => [...parseStep(text).values()].filter((e) => e.type === type).length;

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

  await run('takeoff.ifc');
  await wait(400);
  check(await dlgOpen(), 'the EXPORT IFC window opens');
  let rs = await rows();
  check(rs.slice(0, 4).map((r) => r.label).join('|') === 'Length unit|Schema|Base quantities|Connections', `Schema and Connections in the window (${rs.slice(0, 5).map((r) => r.label).join(', ')})`);
  check(at(rs, 'Schema').value === 'IFC4' && at(rs, 'Connections').box?.on && at(rs, 'Connections').box.words === 'where each piece joins the next', `IFC 4 and Connections ticked at first (${at(rs, 'Schema').value}; ${at(rs, 'Connections').box?.words})`);
  const opts = await ws(() => [...document.querySelectorAll('.modal .drow')].find((r) => r.querySelector('label')?.textContent === 'Schema').querySelectorAll('option').length);
  check(opts === 2, 'two schemas to choose from');
  await h.shot('flow106-window');

  // IFC 4 with connections
  const s0 = await steps();
  let [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click(exportBtn)]);
  await wait(600);
  let text = await readDownload(dl);
  const t1 = await toastText();
  const nConn = countOf(text, 'IFCRELCONNECTSPORTS'), nPorts = countOf(text, 'IFCDISTRIBUTIONPORT');
  check(/FILE_SCHEMA\(\('IFC4'\)\);/.test(text) && nPorts > 50 && nConn > 20, `IFC 4 with ${nPorts} ports and ${nConn} connections`);
  check(new RegExp(`${nConn} connections, ${nPorts - 2 * nConn} open ends`).test(t1), `the message counts them (${t1.slice(-90)})`);
  check((await steps()) === s0 + 1 && (await undoTop()) === 'Export IFC settings', `the choices kept with the design (${await undoTop()})`);
  check(readIfc(text).elements.length > 50, 'AlmostTakeoff\'s reader reads it');

  // IFC 4.3
  await run('takeoff.ifc'); await wait(300);
  await page.selectOption(rowSel('Schema', 'select'), 'IFC4X3_ADD2');
  [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click(exportBtn)]);
  await wait(600);
  const text43 = await readDownload(dl);
  check(/FILE_SCHEMA\(\('IFC4X3_ADD2'\)\);/.test(text43) && countOf(text43, 'IFCRELCONNECTSPORTS') === nConn && readIfc(text43).elements.length === readIfc(text).elements.length, 'IFC 4.3: IFC4X3_ADD2, the same connections and pieces');
  check((await ws(() => window.jdcad.doc.data.takeoff.ifc.schema)) === 'IFC4X3_ADD2', 'the design keeps the schema');
  await run('takeoff.ifc'); await wait(300);
  rs = await rows();
  check(at(rs, 'Schema').value === 'IFC4X3_ADD2', 'the window opens with IFC 4.3');

  // Connections off
  await page.uncheck(rowSel('Connections', 'input[@type="checkbox"]'));
  [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click(exportBtn)]);
  await wait(600);
  const text0 = await readDownload(dl);
  check(countOf(text0, 'IFCDISTRIBUTIONPORT') === 0 && countOf(text0, 'IFCRELCONNECTSPORTS') === 0 && !/open ends/.test(await ws(() => [...document.querySelectorAll('.toast')].at(-1)?.textContent || '')), 'Connections off: no ports, no count in the message');

  // the AI
  const before = await steps();
  const [dl2, r2] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), call('takeoff', { action: 'ifc', path: 'C:\\x\\c.ifc', schema: 'IFC4', ports: true })]);
  const text2 = await readDownload(dl2);
  check(r2.ok && r2.result.schema === 'IFC4' && r2.result.ports === true && r2.result.connections === countOf(text2, 'IFCRELCONNECTSPORTS') && r2.result.connections === nConn && r2.result.open_ports === nPorts - 2 * nConn, `the AI: ifc with ports: ${r2.result?.connections} connections, ${r2.result?.open_ports} open ends`);
  check((await steps()) === before && (await ws(() => window.jdcad.doc.data.takeoff.ifc.ports)) === false, 'the AI\'s choices are for its file only');
  for (const [args, re] of [[{ schema: 'IFC2X3' }, /schema: "IFC4" or "IFC4X3_ADD2"/], [{ ports: 'yes' }, /ports: true or false/]]) {
    const r = await call('takeoff', { action: 'ifc', path: 'C:\\x\\bad.ifc', ...args });
    check(!r.ok && re.test(r.error), `refused: ${JSON.stringify(args)} (${(r.error || '').slice(0, 70)})`);
  }
  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React|GPU stall|swiftshader|WebGL/i.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
