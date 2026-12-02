// TAKEOFF's direct drags (0.30: smooth and easy to adjust branch runs; elbows stay square, the ducts on each side stretch). With no tool running, a press on a piece and a
// move drags it:
//   - hovering a piece that drags shows the grab cursor and "Drag moves it" in the hint
//   - a straight goes square to itself (a branch tapped on it comes along); an elbow's corner follows the pointer
//   - a tap slides its branch along the main; a free end stretches its own straight (square)
//   - an air device moves anywhere in plan
//   - the takeoff is drawn as it will be while dragging (a preview), Esc puts it back, a press without a move only picks
//   - each drag is one undo step; no console errors
import fs from 'node:fs';
import { launch } from './harness.mjs';

const T = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-connect.json', import.meta.url), 'utf8'));

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = (id) => ws((i) => { const r = window.jdcad.takeoffWs.job.runs.find((x) => x.id === i); return r ? JSON.parse(JSON.stringify(r)) : null; }, id);
const term = (tag) => ws((t) => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job.terminals.find((x) => x.tag === t) || null)), tag);
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const undoLen = () => ws(() => window.jdcad.doc.history.undoStack.length);
const undo = async () => { await ws(() => window.jdcad.undo()); await wait(400); };
/** A piece's spot: { x, y } on the page and { w } in the world (inches). */
const spot = (key, match, t = 0.5) => ws(([k, m, tt]) => {
  const w = window.jdcad.takeoffWs;
  const p = w.tm.item(k).pieces.find((x) => Object.entries(m).every(([a, b]) => x[a] === b));
  if (!p) return null;
  const at = p.at || p.a.map((a, i) => a + (p.b[i] - a) * tt);
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...at));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y, w: at };
}, [key, match, t]);
/** A device's spot (its diffuser's middle). */
const devSpot = (tag) => ws((t) => {
  const p = window.jdcad.takeoffWs.tm.item(`terminal:${t}`).parts.find((q) => q.kind === 'diffuser' || q.kind === 'grille');
  const at = [p.at[0] + 9, p.at[1] + 9, p.at[2]]; // (near its edge: its middle is the neck's connector)
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...at));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y, w: at };
}, tag);
/** The page spot of a world point. */
const scr = (p) => ws((q) => {
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...q));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, p);
const off = (a, dx, dy) => scr([a.w[0] + dx, a.w[1] + dy, a.w[2]]);
/** Press at a, move to b in steps; look at the state mid-drag (look), then let go (or Esc). */
const drag = async (a, b, { look = null, esc = false } = {}) => {
  await page.mouse.move(a.x, a.y, { steps: 2 }); await wait(150);
  await page.mouse.down(); await wait(60);
  for (let i = 1; i <= 8; i++) { await page.mouse.move(a.x + (b.x - a.x) * i / 8, a.y + (b.y - a.y) * i / 8); await wait(25); }
  await wait(150);
  const seen = look ? await look() : null;
  if (esc) { await page.keyboard.press('Escape'); await wait(200); }
  await page.mouse.up(); await wait(450);
  return seen;
};
const mid = () => ws(() => ({ tool: window.jdcad.takeoffWs.mod.tool?.kind || null, previewing: !!window.jdcad.takeoffWs.previewing, hint: document.getElementById('hint')?.textContent || window.jdcad.hintText || '', cursor: window.jdcad.vp.dom.style.cursor }));
const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;
const square = (r) => r.pts.every((p, k) => k === 0 || Math.abs(p[0] - r.pts[k - 1][0]) < 1e-6 || Math.abs(p[1] - r.pts[k - 1][1]) < 1e-6);

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(300);
  await ws(() => { const w = window.jdcad.takeoffWs; const V = window.jdcad.vp.nav.target.constructor; window.jdcad.vp.nav.setView(new V(0, 0, 1), new V(0, 1, 0), { instant: true, face: false }); w.fitAll(); });
  await wait(500);

  // ---------------------------------------------------------------- hover: the grab cursor and the hint
  const st = await spot('run:M', { kind: 'straight', seg: 0 }, 0.3);
  await page.mouse.move(st.x, st.y, { steps: 3 }); await wait(250);
  const hv = await mid();
  check(hv.cursor === 'grab', `hovering a straight shows the grab cursor (${hv.cursor})`);
  const hint = await ws(() => window.jdcad.takeoffWs.mod.hoverDrags);
  check(!!hint, 'hovering a straight: it drags');

  // ---------------------------------------------------------------- a straight square to itself, its branch along
  let n0 = await undoLen();
  const b0 = await run('B');
  const seen = await drag(st, await off(st, 30, -24), { look: mid });
  check(seen?.tool === 'piece-drag' && seen.previewing, `while dragging: the drag runs and the takeoff is drawn as it will be (${JSON.stringify(seen)})`);
  let m = await run('M');
  check(near(m.pts[0][1], -24) && near(m.pts[1][1], -24) && near(m.pts[1][0], 240) && near(m.pts[2][1], 180), `M's straight went 24" down only, its elbow square (${JSON.stringify(m.pts)})`);
  const b1 = await run('B');
  check(near(b1.pts[0][1], b0.pts[0][1] - 24) && near(b1.pts[0][0], b0.pts[0][0]), `B tapped on it came along (${JSON.stringify(b1.pts)})`);
  check((await undoLen()) === n0 + 1 && /^Move M's straight/.test(await undoTop()), `one undo step "Move M's straight" (${await undoTop()})`);
  check(!(await ws(() => !!window.jdcad.takeoffWs.previewing)), 'the preview is over after letting go');
  await undo();
  m = await run('M');
  check(near(m.pts[0][1], 0) && near(m.pts[1][1], 0), 'undo puts it back');

  // ---------------------------------------------------------------- Esc puts it back
  n0 = await undoLen();
  const st2 = await spot('run:M', { kind: 'straight', seg: 0 }, 0.3);
  await drag(st2, await off(st2, 0, -36), { esc: true });
  m = await run('M');
  check(near(m.pts[0][1], 0) && (await undoLen()) === n0 && !(await ws(() => !!window.jdcad.takeoffWs.previewing)), 'Esc in a drag: nothing changes, the preview is gone');

  // ---------------------------------------------------------------- a press without a move only picks
  const st3 = await spot('run:M', { kind: 'straight', seg: 1 }, 0.5);
  await page.mouse.move(st3.x, st3.y); await wait(120);
  await page.mouse.down(); await wait(60); await page.mouse.move(st3.x + 2, st3.y + 1); await wait(60); await page.mouse.up(); await wait(350);
  const pk = await ws(() => window.jdcad.takeoffWs.mod.picks.map((p) => p.ref));
  check((await undoLen()) === n0 && pk.some((r) => r.run === 'M'), `a press that does not move picks (${JSON.stringify(pk)})`);

  // ---------------------------------------------------------------- an elbow: its corner follows the pointer
  n0 = await undoLen();
  const el = await spot('run:M', { kind: 'elbow', vtx: 1 });
  await drag(el, await off(el, 12, -24));
  m = await run('M');
  const corner = m.pts.find((p) => near(p[0], 252) && near(p[1], -24));
  check(corner && square(m), `the elbow went to (252, -24), every leg square (${JSON.stringify(m.pts)})`);
  check((await undoLen()) === n0 + 1 && /^Move M's elbow/.test(await undoTop()), `one undo step "Move M's elbow" (${await undoTop()})`);
  await undo();

  // ---------------------------------------------------------------- a tap slides its branch along the main
  // (2" into the collar: its own spot is on the main's side)
  const tp = await ws(() => {
    const p = window.jdcad.takeoffWs.tm.item('run:B').pieces.find((x) => x.kind === 'collar');
    if (!p) return null;
    const at = p.at.map((v, i) => v + p.axis[i] * 2);
    const V = window.jdcad.vp.nav.target.constructor;
    const s = window.jdcad.vp.toScreen(new V(...at));
    const r = window.jdcad.vp.dom.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y, w: at };
  });
  check(!!tp, 'B has a tap');
  if (tp) {
    const bb = await run('B');
    await drag(tp, await off(tp, 36, 10));
    const ba = await run('B');
    check(near(ba.pts[0][0], bb.pts[0][0] + 36, 1) && near(ba.pts[0][1], bb.pts[0][1], 1) && ba.start.k === 'tap' && ba.start.on === 'M' && square(ba), `B's tap slid 36" along M, still on it, its branch square (${JSON.stringify(ba.pts)} ${JSON.stringify(ba.start)})`);
    check(/^(Move|Slide) B's tap/.test(await undoTop()), `one undo step for the tap (${await undoTop()})`);
    await undo();
  }

  // ---------------------------------------------------------------- a free end stretches its own straight, square
  const cap = await ws(() => { const c = window.jdcad.takeoffWs.mod.connectorList().find((x) => x.id === 'end:B:end'); return c && c.at; });
  const ca = { ...(await scr(cap)), w: cap };
  const bb = await run('B');
  await drag(ca, await off(ca, 9, -24));
  const be = await run('B');
  check(near(be.pts.at(-1)[0], bb.pts.at(-1)[0]) && near(be.pts.at(-1)[1], bb.pts.at(-1)[1] - 24, 1), `B's end stretched 24" straight down, not sideways (${JSON.stringify(be.pts)})`);
  await undo();

  // ---------------------------------------------------------------- an air device anywhere in plan
  const d0 = await term('D2');
  const ds = await devSpot('D2');
  await drag(ds, await off(ds, 24, 12), { look: mid });
  const d1 = await term('D2');
  check(near(d1.xy[0], d0.xy[0] + 24, 1) && near(d1.xy[1], d0.xy[1] + 12, 1), `D2 moved 24", 12" (${JSON.stringify(d0.xy)} -> ${JSON.stringify(d1.xy)})`);
  check(/^Move D2/.test(await undoTop()), `one undo step "Move D2" (${await undoTop()})`);

  // ---------------------------------------------------------------- the Duct tool: drawn as it goes, it still ends on what is under it
  // (started in the open with Return picked, ended on supply duct O: it takes O's system and connects)
  await ws(() => window.jdcad.runCommand('takeoff.duct'));
  await wait(300);
  await page.selectOption('.cmd-dialog .drow:has(label:text-is("System")) select', 'RA');
  const zO = (await run('O')).segs[0].z;
  const p1 = await scr([300, 60, zO]), p2 = await scr([300, 260, zO]);
  for (const p of [p1, p2]) { await page.mouse.move(p.x, p.y, { steps: 3 }); await wait(150); await page.mouse.click(p.x, p.y); await wait(300); }
  const oS = await spot('run:O', { kind: 'straight', seg: 0 }, 0.3);
  await page.mouse.move(oS.x, oS.y, { steps: 3 }); await wait(250);
  await page.mouse.click(oS.x, oS.y); await wait(500);
  const made = await ws(() => { const r = window.jdcad.takeoffWs.job.runs.find((x) => [x.start, x.end].some((e) => e.k === 'tap' && e.on === 'O')); return r && { id: r.id, sys: r.sys }; });
  check(made && made.sys === 'SA' && /taps onto O/.test(await undoTop()), `a duct started in the open ends on O, taking supply (${JSON.stringify(made)} / ${await undoTop()})`);

  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack}`);
  process.exitCode = 1;
} finally {
  await h.close();
}
