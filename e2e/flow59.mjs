// TAKEOFF, round 9: a box on an existing main (the engine marks its inlet inlet_existing): CHECK says a note, not "has
// no inlet duct"; the box's PROPERTIES shows its Inlet duct "On existing duct" and turns it "To draw" (one undo step: the
// error is back) and back; a box with its inlet drawn has no such row (saving it: test/takeoff-existing-inlet-r9). A made-up takeoff; no console
// errors.
import { launch } from './harness.mjs';

const T = {
  job: 'Boxes on existing mains', z: { ceil: 9, joist: 13 },
  vavs: [
    { tag: 'VAV-1', cfm: 500, inlet: 8, xy: [20, 10], dir: [1, 0], inlet_existing: true },
    { tag: 'VAV-2', cfm: 400, inlet: 8, xy: [20, 30], dir: [1, 0] },
  ],
  runs: [
    { id: 'SA-1', sys: 'SA', pts: [[22, 10], [34, 10]], sizes: [[12, 10]], start: { k: 'vav_out', tag: 'VAV-1' }, end: { k: 'cap' } },
    { id: 'SA-2', sys: 'SA', pts: [[22, 30], [34, 30]], sizes: [[12, 10]], start: { k: 'vav_out', tag: 'VAV-2' }, end: { k: 'cap' } },
    { id: 'SA-3', sys: 'SA', pts: [[5, 30], [18, 30]], sizes: [[8]], start: { k: 'open', existing: true, tap_existing: true }, end: { k: 'vav_in', tag: 'VAV-2' } },
  ],
};

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const problem = (key) => ws((k) => { const f = (window.jdcad.takeoffWs.problems || []).find((x) => x.key === k); return f ? { sev: f.sev, text: f.text } : null; }, key);
/** The PROPERTIES select row with this label: its shown choice, or null. */
const rowOf = (label) => ws((l) => { const s = [...document.querySelectorAll('.fpanel select')].find((x) => x.offsetParent && x.getAttribute('aria-label') === l); return s ? s.options[s.selectedIndex].textContent : null; }, label);
const choose = (label, value) => ws(([l, v]) => { const s = [...document.querySelectorAll('.fpanel select')].find((x) => x.offsetParent && x.getAttribute('aria-label') === l); s.value = v; s.dispatchEvent(new Event('change')); }, [label, value]);
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(500);
  await ws(() => window.jdcad.takeoffWs.runChecksNow());
  await wait(300);
  const note = await problem('vavex:VAV-1');
  check(note?.sev === 'info' && note.text === "VAV-1's inlet is on existing duct", `CHECK: a note for VAV-1's inlet (${JSON.stringify(note)})`);
  check(!(await problem('vavin:VAV-1')), 'not "VAV-1 has no inlet duct"');
  // its PROPERTIES
  await ws(() => window.jdcad.takeoffWs.select('vav:VAV-1'));
  await wait(400);
  check((await rowOf('Inlet duct')) === 'On existing duct', `VAV-1's PROPERTIES: Inlet duct "${await rowOf('Inlet duct')}"`);
  await h.shot('flow59_box_on_existing');
  await choose('Inlet duct', 'draw');
  await wait(500);
  check((await undoTop()) === "VAV-1's inlet duct to draw", `one undo step (${await undoTop()})`);
  check((await problem('vavin:VAV-1'))?.sev === 'error', 'to draw: "VAV-1 has no inlet duct" is back');
  check((await rowOf('Inlet duct')) === 'To draw (no duct yet)', 'the row says so');
  await page.keyboard.press('Control+z');
  await wait(500);
  check((await ws(() => window.jdcad.takeoffWs.job.vavs.find((v) => v.tag === 'VAV-1').inletExisting)) === true, 'Ctrl+Z: on existing duct again');
  // a box with its inlet drawn: no such row
  await ws(() => window.jdcad.takeoffWs.select('vav:VAV-2'));
  await wait(400);
  check((await rowOf('Inlet duct')) === null, 'VAV-2 (SA-3 on its inlet): no Inlet duct row');

  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack}`);
  process.exitCode = 1;
} finally {
  await h.close();
}
