// TAKEOFF's ADD FITTING as tiles (0.30: add and connect any
// fitting): three groups of tiles (on an end, off a straight, in a straight); the picked tile lit; its rows and its
// Type list (the AlmostCAM fittings it places, for the duct under the pointer); placed through the dialog:
//   - a split (pants) on an end, a plenum box picked as a grille box, a hood
//   - a cross and a Y off a straight; a coupling in a round straight; a reducing elbow taking the size after it
//   - each one undo step; the takeoff sent to AlmostCAM carries each as itself; Cancel takes them all back
//   - no console errors
import fs from 'node:fs';
import { launch } from './harness.mjs';

const T = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-connect.json', import.meta.url), 'utf8'));

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = (id) => ws((i) => { const r = window.jdcad.takeoffWs.job.runs.find((x) => x.id === i); return r ? JSON.parse(JSON.stringify(r)) : null; }, id);
const runs = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job.runs)));
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const undoLen = () => ws(() => window.jdcad.doc.history.undoStack.length);
const scr = (q) => ws((p) => {
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...p));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, q);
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
const endSpot = async (id) => { const at = await ws((i) => window.jdcad.takeoffWs.mod.connectorList().find((c) => c.id === i)?.at, id); return at ? scr(at) : null; };
const clickAt = async (p) => { await page.mouse.move(p.x, p.y, { steps: 3 }); await wait(150); await page.mouse.click(p.x, p.y); await wait(400); };
const tile = async (kind) => { await page.click(`.cmd-dialog .af-tile[data-kind="${kind}"]`); await wait(150); };
const typeList = () => ws(() => { const r = [...document.querySelectorAll('.cmd-dialog .drow')].find((x) => x.querySelector('label')?.textContent === 'Type'); return { shown: r && r.style.display !== 'none', options: r ? [...r.querySelectorAll('option')].map((o) => o.value) : [], value: r?.querySelector('select').value }; });
const setType = (v) => ws((val) => { const d = window.jdcad.takeoffWs.mod; const dlg = window.jdcad.command?.dlg || null; const sel = [...document.querySelectorAll('.cmd-dialog .drow')].find((x) => x.querySelector('label')?.textContent === 'Type').querySelector('select'); sel.value = val; sel.dispatchEvent(new Event('change')); return !!d && !!dlg; }, v);
const sentTypes = () => ws(() => window.jdcad.takeoffWs.jductcamDoc().items.map((i) => i.type));

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(300);
  await ws(() => { const w = window.jdcad.takeoffWs; const V = window.jdcad.vp.nav.target.constructor; window.jdcad.vp.nav.setView(new V(0, 0, 1), new V(0, 1, 0), { instant: true, face: false }); w.fitAll(); });
  await wait(500);
  const u0 = await undoLen();

  // ---------------------------------------------------------------- the dialog: three groups of tiles, the picked one lit
  await ws(() => window.jdcad.runCommand('takeoff.addFitting'));
  await wait(400);
  const dlg = await ws(() => ({
    heads: [...document.querySelectorAll('.cmd-dialog .dgroup-head')].map((x) => x.textContent.trim()),
    tiles: [...document.querySelectorAll('.cmd-dialog .af-tile')].map((x) => x.dataset.kind),
    picked: [...document.querySelectorAll('.cmd-dialog .af-tile.picked')].map((x) => x.dataset.kind),
    swatch: [...document.querySelectorAll('.cmd-dialog .af-tile')].every((x) => x.classList.contains('ap-sw') && x.querySelector('.af-pic svg') && x.querySelector('.ap-cap')),
  }));
  // (round 7: DESIGN's Connectors & Seam and Material & Gauge under the tiles)
  check(dlg.heads.join('|') === 'ON AN END|OFF A STRAIGHT|IN A STRAIGHT|Connectors & Seam|Material & Gauge', `three groups of tiles, then the choices (${dlg.heads})`);
  // (25 since the sound attenuator got its tile; 28 with round 7's tee up, duct coil / heater and tee down)
  check(dlg.tiles.length === 28 && dlg.swatch, `28 tiles, each a swatch with a picture and its name (${dlg.tiles.length})`);
  check(dlg.picked.join() === 'elbow', `Elbow picked first (${dlg.picked})`);
  await tile('box');
  check((await ws(() => [...document.querySelectorAll('.cmd-dialog .af-tile.picked')].map((x) => x.dataset.kind).join())) === 'box', 'a click picks a tile');
  let tl = await typeList();
  check(tl.shown && tl.options.join() === 'plenum_box,grille_box,filter_box,slotted_plenum,skip_box', `the box's Type list (${tl.options})`);

  // ---------------------------------------------------------------- on an end: a grille box, a hood, a split
  await setType('grille_box');
  await clickAt(await endSpot('end:X:start'));
  check((await run('X')).start.jt?.type === 'grille_box' && /^Grille box on X/.test(await undoTop()), `X's start a grille box (${JSON.stringify((await run('X')).start)} / ${await undoTop()})`);
  await tile('hood');
  await clickAt(await endSpot('end:B:end'));
  check((await run('B')).end.jt?.type === 'pyramid_hood', `B's end a pyramid hood (${JSON.stringify((await run('B')).end)})`);
  await tile('split');
  const n0 = (await runs()).length;
  await clickAt(await endSpot('end:R:end'));
  const rs = await runs();
  const r = rs.find((x) => x.id === 'R');
  check(rs.length === n0 + 2 && r.end.k === 'tee' && r.end.with.length === 2, `R's open end split in two legs (${JSON.stringify(r.end)})`);

  // ---------------------------------------------------------------- off a straight: a cross, a Y
  await tile('cross');
  const nc = (await runs()).length;
  await clickAt(await spot('run:M', { kind: 'straight', seg: 0 }, 0.75));
  check((await runs()).length === nc + 3 && /cross on M$/.test(await undoTop()), `a cross on M: two branches and M's other half (${(await runs()).length - nc} / ${await undoTop()})`);
  await tile('y');
  await clickAt(await spot('run:O', { kind: 'straight', seg: 0 }, 0.5));
  check(/ on O$/.test(await undoTop()), `a Y on O (${await undoTop()})`);

  // ---------------------------------------------------------------- in a straight: the Type list follows the duct; a coupling in a round one
  await tile('coupling');
  const xs = await spot('run:X', { kind: 'straight', seg: 0 }, 0.6);
  await page.mouse.move(xs.x, xs.y, { steps: 3 }); await wait(250);
  tl = await typeList();
  check(tl.value === 'round_coupling', `over the round X, Coupling is a round coupling (${tl.value} of ${tl.options})`);
  await page.mouse.click(xs.x, xs.y); await wait(400);
  check(((await run('X')).acc || []).some((a) => a.type === 'round_coupling'), 'a round coupling in X');

  // ---------------------------------------------------------------- a reducing elbow on an open end, the size after it
  await tile('relbow');
  await page.fill('.cmd-dialog .drow:has(label:text-is("Size after")) input', '10x8');
  const legId = r.end.with[0];
  const le = await endSpot(`end:${legId}:end`);
  await clickAt({ x: le.x + 20, y: le.y + 4 });
  const leg = await run(legId);
  check(leg.pts.length === 3 && leg.segs.at(-1).size.w === 10 && ['reducing_elbow', 'drop_cheek_elbow'].includes(leg.fit?.[1]?.jElbow?.type), `a reducing elbow on ${legId}'s end, 10x8 after it (${JSON.stringify(leg.fit)} ${leg.segs.map((s) => s.size.w)})`);
  const noTr = await ws((id) => !window.jdcad.takeoffWs.tm.item(`run:${id}`).pieces.some((p) => p.kind === 'transition'), legId);
  check(noTr, 'no transition after the reducing elbow (it is the elbow\'s)');

  // ---------------------------------------------------------------- 0.30.1: every fitting for every duct shape ("ALL FITTINGS AND DUCT TYPES")
  await tile('tee');
  // (M's far half after the cross: its long leg to V1)
  const oSt = await spot('run:Mb', { kind: 'straight', seg: 1 }, 0.5);
  // (counted before the pointer is on the duct: over it, the tee is shown where it would go)
  const oRuns = (await runs()).length;
  await page.mouse.move(oSt.x, oSt.y, { steps: 3 }); await wait(250);
  const groups = await ws(() => [...document.querySelectorAll('.cmd-dialog .drow')].find((x) => x.querySelector('label')?.textContent === 'Type').querySelectorAll('optgroup')).then(() => ws(() => [...[...document.querySelectorAll('.cmd-dialog .drow')].find((x) => x.querySelector('label')?.textContent === 'Type').querySelectorAll('optgroup')].map((g) => g.label)));
  check(groups.join() === 'Rectangular,Round,Flat oval', `over a rectangular duct the Tee's Type list has all three shapes, its own first (${groups})`);
  await setType('round_tee');
  await page.mouse.click(oSt.x, oSt.y); await wait(500);
  const oShapes = (await runs()).filter((x) => x.id.startsWith('M')).flatMap((x) => x.segs.map((g) => g.size.shape));
  check((await runs()).length > oRuns && oShapes.includes('round') && (await sentTypes()).includes('round_tee'), `a round tee in rectangular M: M made round around it (${oShapes} / ${await undoTop()})`);
  await tile('boot');
  // (X's coupling, placed above, was sent as itself)
  check((await sentTypes()).includes('round_coupling'), 'the round coupling sent');
  await clickAt(await endSpot('end:X:end'));
  const xr = await run('X');
  check(xr.end.jt?.type === 'boot_rect' && xr.segs.at(-1).size.shape === 'rect' && xr.segs[0].size.shape === 'round', `a boot on round X: a round-to-square, then the boot (${xr.segs.map((g) => g.size.shape)} / ${await undoTop()})`);

  // ---------------------------------------------------------------- what is sent: each as itself
  const types = await sentTypes();
  for (const t of ['grille_box', 'pyramid_hood', 'cross_rect', 'reducing_elbow', 'boot_rect']) check(types.includes(t) || (t === 'reducing_elbow' && types.includes('drop_cheek_elbow')), `sent to AlmostCAM: ${t}`);
  check(types.some((t) => /y_branch|pants|lateral|tee/.test(t)), `sent: the split and the Y (${types.filter((t) => /y_|pants|tee|lateral/.test(t))})`);
  await h.shot('f43-add-fitting');

  // ---------------------------------------------------------------- Cancel takes it all back
  const placed = (await undoLen()) - u0;
  check(placed === 9, `nine placed, one undo step each (${placed})`);
  await ws(() => document.querySelector('.cmd-dialog .fpanel-foot .btn:not(.primary)').click());
  await wait(2000);
  check((await undoLen()) === u0 && !(await run('X')).start.jt && (await run('R')).end.k !== 'tee', `Cancel takes back the nine (${await undoLen()} of ${u0})`);

  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack}`);
  process.exitCode = 1;
} finally {
  await h.close();
}
