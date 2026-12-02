// Send to Design (0.52.0): TAKEOFF's duct as DESIGN's duct fittings. A made-up takeoff (a main with a cap and a tee at
// its end, a square throat elbow and a turn up into a riser on the through, a damper in the branch, a round branch
// stepping down and getting smaller, a rectangular branch going round) built; BUILD > Send to Design: the dialog (the
// line picked or everything built, what stays in TAKEOFF), Send: DESIGN shows a component for the takeoff with one for
// each line, a body for each fitting named by its mark and size, nothing failed; one undo step; sent again: the same
// bodies (Sent before: Update it); a sent fitting edited in DESIGN stays where it was; no console errors.
import { launch } from './harness.mjs';

const T = {
  job: 'Send to Design', z: { ceil: 9, joist: 13 }, levels: { L1: 0, Roof: 14 },
  runs: [
    { id: 'SA-1', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [[24, 14]], start: { k: 'cap' }, end: { k: 'tee', with: ['SA-2', 'SA-3'] } },
    { id: 'SA-3', sys: 'SA', pts: [[30, 0], [44, 0], [44, 16]], sizes: [[20, 12]], start: { k: 'tee', with: ['SA-1', 'SA-2'] }, end: { k: 'riser', to: 'Roof' }, fit: { 1: { elbow: 'mitered' } } },
    { id: 'SA-2', sys: 'SA', pts: [[30, 0], [30, -14], [36, -14]], sizes: [[12, 10]], start: { k: 'tee', with: ['SA-1', 'SA-3'] }, end: { k: 'cap' }, acc: [{ xy: [30, -6], type: 'damper_sleeve_rect' }] },
    { id: 'SA-4', sys: 'SA', pts: [[12, 0], [12, 10], [12, 18], [12, 26]], sizes: [[10], [10], [8]], zs: [10.5, 10.0, 10.0], start: { k: 'tap', on: 'SA-1' }, end: { k: 'cap' } },
    { id: 'SA-5', sys: 'SA', pts: [[20, 0], [20, -10], [20, -20]], sizes: [[14, 10], [12]], start: { k: 'tap', on: 'SA-1' }, end: { k: 'cap' } },
  ],
};

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ws = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const settle = () => ws(() => window.jdcad.automation.settle());
const dialog = () => ws(() => document.querySelector('.modal')?.innerText || '');
const ducts = () => ws(() => (window.jdcad.bodyList || []).filter((b) => b.kind === 'duct').map((b) => ({ id: b.id, name: window.jdcad.doc.bodyState(b.id).name, comp: b.comp })));
const pressOK = async () => { await page.click('.cmd-dialog .btn.primary'); await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {}); await settle(); };
const sendNow = async (pick) => {
  await ws(() => window.jdcad.runCommand('takeoff.design'));
  await wait(400);
  if (pick) await ws((v) => { const s = document.querySelector('.modal select'); s.value = v; s.dispatchEvent(new Event('change')); }, pick);
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.jdcad.workspace === 'design', null, { timeout: 300000 });
  await settle();
  await wait(800);
};

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(500);
  // BUILD > Send to Design, with a line picked: the dialog
  await ws(() => window.jdcad.takeoffWs.select('run:SA-2'));
  await wait(300);
  await ws(() => window.jdcad.runCommand('takeoff.design'));
  await wait(400);
  let text = await dialog();
  check(/SEND TO DESIGN/.test(text) && /The duct lines picked \(1 duct line, \d+ fittings\)/.test(text), `the dialog: the line picked first (${text.split('\n').slice(0, 3).join(' | ')})`);
  check(/Everything built \(5 duct lines, \d+ fittings\)/.test(await ws(() => [...document.querySelectorAll('.modal option')].map((o) => o.textContent).join('\n'))), 'or everything built: 5 duct lines');
  check(/component in DESIGN/.test(text) && /joint length/.test(text), 'it says what DESIGN gets');
  await h.shot('flow61_dialog');
  await page.click('.modal .btn:not(.primary)');
  await wait(200);
  // everything built
  await sendNow('all');
  check(await ws(() => window.jdcad.workspace) === 'design', 'DESIGN shows them');
  const list = await ducts();
  const comps = await ws(() => window.jdcad.components().map((c) => ({ id: c.id, name: window.jdcad.compName(c.id), parent: c.parent })));
  const top = comps.find((c) => c.name === 'Send to Design duct');
  check(!!top && !top.parent, `a component for the takeoff (${comps.map((c) => c.name).join(', ')})`);
  check(['SA-1', 'SA-2', 'SA-3', 'SA-4', 'SA-5'].every((n) => comps.some((c) => c.name === n && c.parent === top?.id)), 'one in it for each duct line');
  check(list.length >= 30 && list.every((b) => /^[A-Z]+-\d{2} \S/.test(b.name || '')), `a body a fitting, named by its mark and size (${list.length}: ${list.slice(0, 4).map((b) => b.name).join(', ')})`);
  check(list.some((b) => /^TEE-01 Tee 24x14/.test(b.name)) && list.some((b) => /^EL-01 Sq Elbow 20x12/.test(b.name)) && list.some((b) => /damper/i.test(b.name)) && list.some((b) => /^TR-01 Reducer 10 > 8/.test(b.name)), 'the tee, the square throat elbow, the damper\'s piece, the reducer');
  const errs = await ws(() => [...window.jdcad.regen.status.entries()].filter(([, s]) => s.status === 'error').map(([id, s]) => `${id}: ${s.message}`));
  check(!errs.length, `every fitting built (${errs.join('; ')})`);
  check(await ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label) === 'Send to Design', 'one undo step');
  await h.shot('flow61_design');
  // Undo takes them all out; Redo puts them back
  await ws(() => window.jdcad.undo());
  await settle();
  check((await ducts()).length === 0, 'Undo: no duct bodies');
  await ws(() => window.jdcad.redo());
  await settle();
  check((await ducts()).length === list.length, 'Redo: back');
  // SA-2 picked and sent again: Sent before > Update it - SA-2 built again, the other lines as they were: the same bodies
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  await ws(() => window.jdcad.takeoffWs.select('run:SA-2'));
  await wait(300);
  await ws(() => window.jdcad.runCommand('takeoff.design'));
  await wait(400);
  text = await dialog();
  check(/Sent before/.test(text) && /Update it/.test(text) && /The duct lines picked \(1 duct line/.test(text), 'sent before: the dialog asks Update it');
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.jdcad.workspace === 'design', null, { timeout: 300000 });
  await settle();
  await wait(500);
  const again = await ducts();
  check(again.length === list.length && again.every((b) => list.some((x) => x.id === b.id && x.comp === b.comp)), `updated in place: the same ${again.length} bodies in their lines (was ${list.length})`);
  // a sent fitting edited in DESIGN stays where TAKEOFF put it
  const tee = again.find((b) => /^TEE-01/.test(b.name));
  const before = (await call('get_body', { body: tee.name })).result?.bbox;
  await ws((id) => window.jdcad.editFeature(id), tee.id);
  await wait(700);
  check(await ws(() => window.jdcad.command?.keepFrame != null), 'its edit dialog keeps where it is');
  await pressOK();
  const after = (await call('get_body', { body: tee.name })).result?.bbox;
  check(!!before && !!after && before.min.every((v, i) => Math.abs(v - after.min[i]) < 1e-6) && before.max.every((v, i) => Math.abs(v - after.max[i]) < 1e-6), `edited: in the same place (${JSON.stringify(before?.min)} / ${JSON.stringify(after?.min)})`);
  const errsLog = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  if (errsLog.length) console.log(errsLog.join('\n'));
  check(!errsLog.length, 'no console errors');
} catch (e) {
  check(false, `exception: ${e.stack || e}`);
}
await h.close();
