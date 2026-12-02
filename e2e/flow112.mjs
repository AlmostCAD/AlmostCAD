// Export Building IFC… (0.106.0, part B4), as a user on a made-up drawn building (no job's data):
//   - BUILDING > SEND lists Export Building IFC… (one line, after Use Rooms in Takeoff); with no building it says why
//   - the EXPORT BUILDING IFC window: Project name (the design's), Project number (blank), its hint, Export / Cancel
//   - Export saves the file (IFC 4.3 in millimeters, the project's name and number in it); the toast says what was written
//   - the choices are kept with the design in one undo step; the window opens with them again
//   - Enter exports; Cancel changes nothing
//   - TAKEOFF reads the drawn building: the Models folder's Building row, "The building changed: use rooms again"
// JDCAD_SHOTS=<folder> saves the window's picture (E2E_THEME=light for the light one).
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(300); };
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const toastText = () => ws(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const dlgOpen = () => ws(() => [...document.querySelectorAll('.modal .mh-title')].some((t) => t.textContent === 'EXPORT BUILDING IFC'));
const rows = () => ws(() => [...document.querySelectorAll('.modal .tk-dlg .drow')].map((r) => ({ label: r.querySelector('label')?.textContent || '', value: r.querySelector('input.inp')?.value ?? null })));
const exportBtn = '.modal .modal-foot .btn.primary';
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${name}-${process.env.E2E_THEME || 'dark'}.png`) }); };
const readDownload = async (dl) => fs.readFileSync(await dl.path(), 'utf8');

try {
  // no building: the command is not offered and says why
  await ws(() => window.jdcad.setWorkspace('building'));
  await wait(300);
  const off = await ws(() => { const c = window.jdcad.cmds.get('building.ifc'); return { has: !!c, enabled: !!c?.enabled?.(window.jdcad), reason: c?.reason?.(window.jdcad) || '' }; });
  check(off.has && !off.enabled && /Open Building Model/.test(off.reason), `no building: Export Building IFC… is greyed out and says why (${off.reason})`);
  const grp = await ws(() => { const g = window.jdcad.workspaces?.building?.tabs?.[0]?.groups?.find((x) => x.label === 'SEND'); return g ? g.buttons : null; });
  check(Array.isArray(grp) && grp.join() === 'building.toTakeoff,building.ifc,building.csv', `the SEND group lists it (${grp})`);

  // a drawn building: new, four walls, a door, a room
  const nb = await call('building', { action: 'new', name: 'Made-up office' });
  const wl = await call('building', { action: 'add_wall', points: [[0, 0], [240, 0], [240, 144], [0, 144]], closed: true, fire_rating: '2 HR' });
  await call('building', { action: 'add_door', host: wl.result.ids[0], at_in: 120, mark: '101' });
  const rm = await call('building', { action: 'add_room', point: [120, 72], name: 'Office' });
  check(nb.ok && wl.ok && rm.ok, `a building is drawn (${[nb, wl, rm].map((x) => x.ok || JSON.stringify(x)).join(' ')})`);
  await ws(() => window.jdcad.setWorkspace('building'));
  await wait(500);

  // the window
  await run('building.ifc');
  check(await dlgOpen(), 'the EXPORT BUILDING IFC window opens');
  let rs = await rows();
  check(rs.length === 2 && rs[0].label === 'Project name' && rs[1].label === 'Project number' && rs[1].value === '', `Project name and Project number, the number blank (${JSON.stringify(rs)})`);
  check(rs[0].value.length > 0, `the name is the design's (${rs[0].value})`);
  const hint = await ws(() => document.querySelector('.modal .sl-hint')?.textContent || '');
  check(/IFC 4\.3, in millimeters/.test(hint) && !/shapes? (is|are) not written/.test(hint), `the hint says the schema and units, no shapes to leave out (${hint.slice(0, 80)})`);
  const focused = await ws(() => document.activeElement?.className + '|' + document.activeElement?.value);
  check(/inp/.test(focused), `the first box has the focus (${focused})`);
  await shot('flow112-export-building-ifc');
  await page.click('.modal .modal-foot .btn:not(.primary)');
  await wait(200);
  check(!(await dlgOpen()), 'Cancel closes it');

  // Export: the file, the toast, the choices kept in one undo step
  await run('building.ifc');
  await page.fill('.modal .tk-dlg .drow:nth-child(1) input.inp', 'Made-up office');
  await page.fill('.modal .tk-dlg .drow:nth-child(2) input.inp', 'T-106');
  const u0 = await steps();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click(exportBtn)]);
  await wait(700);
  const text = await readDownload(dl);
  check(dl.suggestedFilename().endsWith('building.ifc'), `the file is named for the design (${dl.suggestedFilename()})`);
  check(/^ISO-10303-21/.test(text) && /FILE_SCHEMA\(\('IFC4X3/.test(text) && /Made-up office/.test(text) && /T-106/.test(text) && /IFCWALL/.test(text) && !/mutiny|permitzip/i.test(text), 'IFC 4.3, the walls, the project name and number are in it, the engine\'s name is not');
  const tt = await toastText();
  check(/Building IFC saved: .*\(\d+ elements\)/.test(tt), `the toast says what was written (${tt.slice(0, 100)})`);
  check((await steps()) === u0 + 1 && (await ws(() => window.jdcad.doc.data.building.ifc?.number)) === 'T-106', 'the choices are kept with the design in one undo step');
  await run('building.ifc');
  rs = await rows();
  check(rs[1].value === 'T-106', 'the window opens with the choices again');
  await shot('flow112-export-building-ifc-kept');
  // Enter exports
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.press('.modal .tk-dlg .drow:nth-child(2) input.inp', 'Enter')]);
  check(/^ISO-10303-21/.test(await readDownload(dl2)), 'Enter exports');
  await wait(300);
  check(!(await dlgOpen()), 'and closes the window');

  // TAKEOFF reads the drawn building
  await run('takeoff.open');
  await wait(400);
  const tj = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
  check((await call('takeoff', { action: 'load', takeoff: tj, play: false })).ok, 'a takeoff opens');
  const row = await ws(() => window.jdcad.takeoffWs.models.entries.map((m) => m.name));
  check(row.some((n) => /^Building: Made-up office/.test(n)), `the Models folder has the Building row from the drawn building (${row})`);
  const tk = await call('building', { action: 'to_takeoff', level: 'Level 1' });
  check(tk.ok && (tk.result.matched + tk.result.added) === 1, `Use Rooms takes the drawn room (${tk.ok ? tk.result.words : tk.error})`);
  const w0 = await ws(() => window.jdcad.takeoffWs.models.buildingStale());
  await call('building', { action: 'add_window', host: wl.result.ids[1], at_in: 100, mark: 'W1' });
  await wait(400);
  const w1 = await ws(() => window.jdcad.takeoffWs.models.buildingStale());
  const t2 = await toastText();
  check(w0 === false && w1 === true && /The building changed: use rooms again/.test(t2), `a change to the building says "The building changed: use rooms again" (${w0} ${w1})`);
  const rooms = await ws(() => window.jdcad.takeoffWs.job.rooms.filter((r) => r.fromBuilding).length);
  check(rooms === 1, 'and nothing was rewritten');
  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
