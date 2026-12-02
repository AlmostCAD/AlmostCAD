// TAKEOFF round 7: drops made the way the hint says, and units put away.
//   - a duct's end dragged over PROPERTIES and let go there: the drag ends and nothing changes (before, the end stayed
//     on the pointer with the button up - the canvas never heard the let-go)
//   - a return's end dragged onto the grille drawn right under it (on a collar of that return): the hint says it drops
//     to the grille; let go there and the drop is made - the straight ends at the grille as drawn (no turn back to the
//     grille's tag beside it), the grille stays where it was shown, one undo step
//   - a duct's end dragged onto a diffuser fed by flex: the drop is made, the flex lets go (before, nothing happened and
//     nothing was said)
//   - the browser's Units folder has an eye: put away, a unit is not drawn and a click there does not pick it
//   - no console errors
import fs from 'node:fs';
import { launch } from './harness.mjs';

const T = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-connect.json', import.meta.url), 'utf8'));
// R runs east past grille G1, which is on a collar of R (drawn under R, 4 ft from R's end); G1's tag is beside it; a fan
// coil FCU-1 off to the side
T.terminals.find((t) => t.tag === 'G1').xy = [-1, 8.5];
T.collars = [{ grille: 'G1', run: 'R', xy: [-4, 10] }];
T.units = [{ tag: 'FCU-1', type: 'FCU', xy: [-6, 20], size: { l: 36, w: 24, h: 12 }, dir: [1, 0] }];

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const undoLen = () => ws(() => window.jdcad.doc.history.undoStack.length);
const run = (id) => ws((i) => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job.runs.find((r) => r.id === i) || null)), id);
const term = (tag) => ws((t) => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job.terminals.find((x) => x.tag === t) || null)), tag);
/** A connector on screen: the end of a line, a device's neck. */
const connSpot = (id) => ws((cid) => {
  const m = window.jdcad.takeoffWs.mod;
  const c = m.connectorList().find((x) => x.id === cid);
  if (!c) return null;
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...c.at));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y, at: c.at };
}, id);
const hint = () => ws(() => (window.jdcad.ui.hint?.textContent || '').trim());
/** Pick the line in the browser, then drag its end from a to b as a user does; the hint just before letting go. */
async function dragEnd(line, a, b) {
  await ws((id) => { const row = [...document.querySelectorAll('.tree-row')].find((r) => r.querySelector('.tn')?.textContent === id); row?.click(); }, line);
  await wait(300);
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await wait(200);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await wait(400);
  const said = await hint();
  await page.mouse.up();
  await wait(600);
  return said;
}

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(300);
  await ws(() => { const V = window.jdcad.vp.nav.target.constructor; window.jdcad.vp.nav.setView(new V(0, 0, 1), new V(0, 1, 0), { instant: true, face: true }); window.jdcad.takeoffWs.fitAll(); });
  await wait(500);

  // ---------------------------------------------------------------- let go over a panel
  // (R picked: PROPERTIES opens beside the browser, over G1 - R's end is just clear of it)
  const n00 = await undoLen();
  const rBefore = await run('R');
  await ws(() => { const row = [...document.querySelectorAll('.tree-row')].find((r) => r.querySelector('.tn')?.textContent === 'R'); row?.click(); });
  await wait(400);
  const end0 = await connSpot('end:R:end');
  const g0 = await connSpot('neck:G1');
  const under = await ws(([x, y]) => { const e = document.elementFromPoint(x, y); return e === window.jdcad.vp.dom ? 'canvas' : (e?.closest('.fpanel') ? 'panel' : e?.className || null); }, [g0.x, g0.y]);
  check(under === 'panel', `G1 is under PROPERTIES while R is picked (${under})`);
  const said0 = await dragEnd('R', end0, { x: g0.x, y: g0.y });
  check(/Over a panel/.test(said0), `over the panel, the hint says so: ${said0}`);
  check(!(await ws(() => window.jdcad.takeoffWs.mod.tool)), 'let go over the panel: the drag is over');
  check(JSON.stringify(await run('R')) === JSON.stringify(rBefore) && (await undoLen()) === n00, 'and nothing changed (no undo step)');
  await page.mouse.move(g0.x + 400, g0.y - 200, { steps: 4 });
  await wait(200);
  check(JSON.stringify(await run('R')) === JSON.stringify(rBefore), 'moving on after: R is not carried along');
  // pan the view (middle button) so the grille is clear of PROPERTIES, as a user does
  await page.mouse.move(700, 300);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(1020, 300, { steps: 8 });
  await page.mouse.up({ button: 'middle' });
  await wait(400);

  // ---------------------------------------------------------------- a return's end onto the grille under it
  const shown = await connSpot('neck:G1');
  check(!!shown && Math.abs(shown.at[0] - -48) < 0.5 && Math.abs(shown.at[1] - 120) < 0.5, `G1 is shown under R (${shown && shown.at.slice(0, 2)})`);
  check(await ws(([x, y]) => document.elementFromPoint(x, y) === window.jdcad.vp.dom, [shown.x, shown.y]), 'panned: G1 is in sight');
  const end = await connSpot('end:R:end');
  const n0 = await undoLen();
  const said = await dragEnd('R', end, { x: shown.x + 2, y: shown.y + 1 });
  check(/R drops to G1/.test(said), `the hint: ${said}`);
  const r = await run('R');
  check(r.end.k === 'drop' && r.end.grille === 'G1', `let go there: the drop is made (${JSON.stringify(r.end)})`);
  check(r.pts.length === 2 && Math.abs(r.pts[1][0] - -48) < 0.5 && Math.abs(r.pts[1][1] - 120) < 0.5, `R's straight ends at the grille as drawn, no turn back (${JSON.stringify(r.pts)})`);
  const g1 = await term('G1');
  check(Math.abs(g1.xy[0] - -48) < 0.5 && Math.abs(g1.xy[1] - 120) < 0.5, `G1 stays where it was shown (${g1.xy})`);
  const gz = await ws(() => window.jdcad.takeoffWs.tm.item('terminal:G1')?.parts.find((p) => p.kind === 'grille')?.at[2]);
  check(r.end.mount === undefined && gz < 100, `G1 stays down in the ceiling, R turning down to it (z ${gz}, ${JSON.stringify(r.end)})`);
  check((await undoLen()) === n0 + 1 && (await undoTop()) === 'R drops to G1', `one undo step (${await undoTop()})`);
  await h.shot('f54-drop-grille');

  // ---------------------------------------------------------------- a duct's end onto a diffuser fed by flex
  check(!!(await term('D1')).feed, 'D1 is fed by flex from B');
  const xEnd = await connSpot('end:X:end');
  const d1 = await connSpot('neck:D1');
  const said2 = await dragEnd('X', xEnd, { x: d1.x + 2, y: d1.y + 1 });
  check(/X drops to D1/.test(said2), `the hint: ${said2}`);
  const x = await run('X');
  check(x.end.k === 'drop' && x.end.grille === 'D1', `the drop is made (${JSON.stringify(x.end)}; ${await undoTop()})`);
  check(!(await term('D1')).feed, 'D1\'s flex let go');

  // ---------------------------------------------------------------- the Units folder's eye
  const eye = await ws(() => {
    const row = [...document.querySelectorAll('.tree-row')].find((r) => /^Units/.test(r.querySelector('.tn')?.textContent || ''));
    const e = row?.querySelector('.vis');
    if (!e) return null;
    const b = e.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  check(!!eye, 'the Units folder has an eye');
  const unitSpot = await ws(() => {
    const p = window.jdcad.takeoffWs.tm.item('equipment:FCU-1').parts.find((q) => q.kind === 'unit');
    const V = window.jdcad.vp.nav.target.constructor;
    const s = window.jdcad.vp.toScreen(new V(...p.at));
    const r = window.jdcad.vp.dom.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  await page.mouse.click(unitSpot.x, unitSpot.y);
  await wait(400);
  const picked = await ws(() => window.jdcad.takeoffWs.mod.picks.map((p) => p.key));
  check(picked.includes('equipment:FCU-1'), `a click on FCU-1 picks it (${picked})`);
  await page.keyboard.press('Escape');
  await page.mouse.click(eye.x, eye.y);
  await wait(500);
  check(await ws(() => window.jdcad.takeoffWs.systemsHidden.has('UNITS')), 'the eye puts the units away');
  await page.mouse.click(unitSpot.x, unitSpot.y);
  await wait(400);
  const picked2 = await ws(() => window.jdcad.takeoffWs.mod.picks.map((p) => p.key));
  check(!picked2.includes('equipment:FCU-1'), `put away, a click there does not pick FCU-1 (${picked2})`);
  await h.shot('f54-units-away');

  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack}`);
  process.exitCode = 1;
} finally {
  await h.close();
}
