// TAKEOFF: deleting a diffuser's flex takes off the flex only (a delete of one flex connection used to delete the entire branch). Before, the flex and the hard runout from the branch were one feed and
// Delete took both.
//   - a click on the flex picks the flex; Delete takes it off: the runout (spin-in, straights, elbows) stays, the
//     branch it comes off stays, the diffuser is flagged "not fed" (no flex from its runout); one undo step
//   - the diffuser's PROPERTIES has Flex Back: the flex is drawn again from the runout's end
//   - Delete on the runout takes the runout with its flex
//   - Disconnect (D, the ribbon, PROPERTIES; disconnecting stuff from other
//     stuff must be simple): nothing is deleted - a diffuser's flex comes off, a line lets go at its ends, a box of its ducts
//   - Ctrl+C / Ctrl+V: the copy follows the pointer, a click puts it there
//   - no console errors
import fs from 'node:fs';
import { launch } from './harness.mjs';

const T = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-connect.json', import.meta.url), 'utf8'));

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const term = (tag) => ws((t) => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job.terminals.find((x) => x.tag === t) || null)), tag);
const picks = () => ws(() => window.jdcad.takeoffWs.mod.picks.map((p) => p.ref));
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const undoLen = () => ws(() => window.jdcad.doc.history.undoStack.length);
const item = (key) => ws((k) => { const m = window.jdcad.takeoffWs.tm.item(k); return { pieces: m.pieces.map((p) => p.kind), flex: m.parts.filter((p) => p.kind === 'flex').length }; }, key);
const runIds = () => ws(() => window.jdcad.takeoffWs.job.runs.map((r) => r.id));
const problem = (key) => ws((k) => { const f = (window.jdcad.takeoffWs.problems || []).find((x) => x.key === k); return f ? `${f.text} - ${f.sub}` : null; }, key);
/** The middle of D1's flex on screen. */
const flexSpot = () => ws(() => {
  const p = window.jdcad.takeoffWs.tm.item('terminal:D1').parts.find((x) => x.kind === 'flex');
  if (!p) return null;
  const q = p.path[Math.floor(p.path.length / 2)];
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...q));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
});
const clickAt = async (p) => { await page.mouse.move(p.x, p.y, { steps: 3 }); await wait(120); await page.mouse.click(p.x, p.y); await wait(300); };
const propsButton = (word) => ws((w) => { const b = [...document.querySelectorAll('.fpanel button')].find((x) => x.offsetParent && x.textContent.trim() === w); if (b) b.click(); return !!b; }, word);

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(300);
  // looking down at a slant so the flex (it drops to the neck) shows apart from its runout
  await ws(() => { const w = window.jdcad.takeoffWs; const V = window.jdcad.vp.nav.target.constructor; window.jdcad.vp.nav.setView(new V(0.3, -0.6, 0.75).normalize(), new V(0, 0, 1), { instant: true, face: false }); w.fitAll(); });
  await wait(500);
  const before = await item('terminal:D1');
  check(before.flex === 1 && before.pieces.length > 1, `D1 has its runout (${before.pieces.join(', ')}) and its flex`);
  const runsBefore = await runIds();

  // ---------------------------------------------------------------- pick the flex, Delete
  await clickAt(await flexSpot());
  const p = await picks();
  check(p.length === 1 && p[0].terminal === 'D1' && p[0].part === 'flex', `a click on the flex picks the flex (${JSON.stringify(p)})`);
  const n0 = await undoLen();
  await page.keyboard.press('Delete');
  await wait(600);
  const after = await item('terminal:D1');
  check(after.flex === 0, 'the flex is gone');
  check(JSON.stringify(after.pieces) === JSON.stringify(before.pieces), `the runout stays (${after.pieces.join(', ')})`);
  check(JSON.stringify(await runIds()) === JSON.stringify(runsBefore), 'every duct line stays');
  const d1 = await term('D1');
  check(d1.feed?.run === 'B' && d1.feed.noFlex === true && d1.feed.path.length === 1, `D1 keeps its runout on B (${JSON.stringify(d1.feed)})`);
  check((await undoLen()) === n0 + 1 && (await undoTop()) === 'Delete D1 flex', `one undo step (${await undoTop()})`);
  const pr = await problem('fed:D1');
  check(!!pr && /no flex/i.test(pr), `D1 is flagged (${pr})`);
  await h.shot('f44-flex-deleted');

  // ---------------------------------------------------------------- Ctrl+Z puts it back; Delete again; Flex Back
  await page.keyboard.press('Control+z');
  await wait(600);
  check((await item('terminal:D1')).flex === 1 && !(await term('D1')).feed.noFlex, 'Ctrl+Z: the flex is back');
  await clickAt(await flexSpot());
  await page.keyboard.press('Delete');
  await wait(600);
  check((await item('terminal:D1')).flex === 0, 'deleted again');
  await ws(() => window.jdcad.takeoffWs.select('terminal:D1'));
  await wait(400);
  check(await propsButton('Flex Back'), 'the diffuser\'s PROPERTIES offers Flex Back');
  await wait(600);
  check((await item('terminal:D1')).flex === 1 && !(await term('D1')).feed.noFlex, 'Flex Back: the flex is drawn again');
  check((await undoTop()) === 'Flex back on D1', `its undo step (${await undoTop()})`);
  check(!(await problem('fed:D1')), 'D1 is fed again');
  check(!(await propsButton('Flex Back')), 'no Flex Back once it is on');

  // ---------------------------------------------------------------- the runout: Delete takes it with its flex
  const roSpot = await ws(() => {
    const p = window.jdcad.takeoffWs.tm.item('terminal:D1').pieces.find((x) => x.kind === 'straight');
    const at = p.at || p.a.map((a, i) => (a + p.b[i]) / 2);
    const V = window.jdcad.vp.nav.target.constructor;
    const s = window.jdcad.vp.toScreen(new V(...at));
    const r = window.jdcad.vp.dom.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  await clickAt(roSpot);
  const p2 = await picks();
  check(p2.length === 1 && p2[0].part === 'runout', `a click on the runout picks the runout (${JSON.stringify(p2)})`);
  await page.keyboard.press('Delete');
  await wait(600);
  const gone = await item('terminal:D1');
  check(gone.flex === 0 && gone.pieces.length === 0 && (await term('D1')).feed === null, 'Delete on the runout: the runout and its flex go');
  check(JSON.stringify(await runIds()) === JSON.stringify(runsBefore), 'the branch stays');
  await page.keyboard.press('Control+z');
  await wait(600);

  // ---------------------------------------------------------------- Disconnect (D, the ribbon, PROPERTIES): nothing deleted
  await ws(() => window.jdcad.takeoffWs.select('terminal:D1'));
  await wait(400);
  check(await propsButton('Disconnect'), 'the diffuser\'s PROPERTIES offers Disconnect');
  await wait(600);
  const dd = await term('D1');
  check(dd.feed?.noFlex === true && (await item('terminal:D1')).pieces.length > 0, `Disconnect on a diffuser: its flex off, the runout kept (${JSON.stringify(dd.feed)})`);
  await page.keyboard.press('Control+z');
  await wait(600);
  // the branch B, picked by a click on its straight, then D: it lets go of M where it taps, and stays where it is
  const bSpot = await ws(() => {
    const p = window.jdcad.takeoffWs.tm.item('run:B').pieces.find((x) => x.kind === 'straight');
    const at = p.a.map((a, i) => (a + p.b[i]) / 2);
    const V = window.jdcad.vp.nav.target.constructor;
    const s = window.jdcad.vp.toScreen(new V(...at));
    const r = window.jdcad.vp.dom.getBoundingClientRect();
    return { x: r.left + s.x, y: r.top + s.y };
  });
  const bPts = JSON.stringify((await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'B'))).pts);
  const zs = () => ws(() => window.jdcad.takeoffWs.job.runs.filter((r) => r.id === 'B' || r.id === 'M').map((r) => r.segs.map((s) => s.z)));
  const zBefore = JSON.stringify(await zs());
  await clickAt(bSpot);
  await page.keyboard.press('d');
  await wait(700);
  const B = await ws(() => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'B'))));
  const b0p = JSON.parse(bPts);
  check(B.start.k === 'open' && B.pts.length === b0p.length && Math.hypot(B.pts[0][0] - b0p[0][0], B.pts[0][1] - b0p[0][1]) <= 12 && JSON.stringify(B.pts.slice(1)) === JSON.stringify(b0p.slice(1)), `D: B lets go of M and ends at M's side, the rest where it was (${JSON.stringify(B.pts)} was ${bPts})`);
  check(JSON.stringify(await zs()) === zBefore, `no heights change, B's or M's (${JSON.stringify(await zs())})`);
  check((await undoTop()).startsWith('Disconnect B'), `its undo step (${await undoTop()})`);
  check((await term('D1')).feed?.run === 'B', 'what hangs on B stays on it');
  await page.keyboard.press('Control+z');
  await wait(600);
  // the box from the ribbon's Disconnect: its inlet and discharge ducts let go, the box stays
  await ws(() => window.jdcad.takeoffWs.select('vav:V1'));
  await wait(300);
  await ws(() => window.jdcad.runCommand('takeoff.disconnect'));
  await wait(700);
  const mEnd = await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'M').end.k);
  const oStart = await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'O').start.k);
  check(mEnd === 'open' && oStart === 'open' && (await ws(() => window.jdcad.takeoffWs.job.vavs.some((v) => v.tag === 'V1'))), `the ribbon's Disconnect on V1: M and O let go, V1 stays (${mEnd}, ${oStart})`);
  await page.keyboard.press('Control+z');
  await wait(600);

  // ---------------------------------------------------------------- Ctrl+C, Ctrl+V where the pointer is, a click puts it there
  await clickAt(bSpot);
  await page.keyboard.press('Control+c');
  await wait(300);
  check(await ws(() => window.jdcad.takeoffClip?.runs?.map((r) => r.id).join(',') === 'B'), 'Ctrl+C: B copied (a fitting picked copies its line)');
  const z = await ws(() => window.jdcad.takeoffClip.z);
  const clipAt = await ws(() => window.jdcad.takeoffClip.at);
  // a spot on the plan that is canvas (not under a panel), off the duct
  let target = null, tp = null, off = null;
  for (const o of [[-96, -48], [-96, 48], [96, -48], [-48, -96], [48, 96], [-144, 0]]) {
    const q = [clipAt[0] + o[0], clipAt[1] + o[1]];
    const sp = await ws(([qq, zz]) => {
      const V = window.jdcad.vp.nav.target.constructor;
      const s = window.jdcad.vp.toScreen(new V(qq[0], qq[1], zz));
      const r = window.jdcad.vp.dom.getBoundingClientRect();
      const x = r.left + s.x, y = r.top + s.y;
      return { x, y, canvas: document.elementFromPoint(x, y) === window.jdcad.vp.renderer.domElement };
    }, [q, z]);
    if (sp.canvas) { target = q; tp = sp; off = o; break; }
  }
  check(!!tp, 'a free spot on the plan to paste at');
  await page.mouse.move(tp.x, tp.y, { steps: 4 });
  await wait(200);
  const n1 = await undoLen();
  await page.keyboard.press('Control+v');
  await wait(400);
  check((await ws(() => window.jdcad.takeoffWs.mod.tool?.kind)) === 'paste', 'Ctrl+V: the copy follows the pointer');
  await page.mouse.move(tp.x + 2, tp.y + 1, { steps: 2 });
  await page.mouse.move(tp.x, tp.y, { steps: 2 });
  await wait(300);
  await page.mouse.click(tp.x, tp.y);
  await wait(900);
  const C = await ws(() => { const r = window.jdcad.takeoffWs.job.runs.find((x) => x.id === 'B-copy'); return r ? JSON.parse(JSON.stringify(r)) : null; });
  const b0 = JSON.parse(bPts)[0];
  check(!!C && Math.abs(C.pts[0][0] - (b0[0] + off[0])) < 1.5 && Math.abs(C.pts[0][1] - (b0[1] + off[1])) < 1.5, `a click: B-copy put where the pointer is (${JSON.stringify(C?.pts)})`);
  check(C?.start.k === 'open', 'the copy is not connected (its main was not copied)');
  check((await undoLen()) === n1 + 1 && (await undoTop()) === 'Paste B', `one undo step (${await undoTop()})`);
  check(JSON.stringify(await picks()) === JSON.stringify([{ run: 'B-copy', kind: 'line' }]), 'the copy is picked (move it, drag its end onto a duct)');
  const bottom = () => ws(() => [...document.querySelectorAll('.fpanel input[aria-label="Bottom"]')].find((x) => x.offsetParent)?.value ?? null);
  const bot1 = await bottom();
  check(await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'B-copy').segs.every((x) => Number.isFinite(x.z))), 'AlmostCAD sets the copy\'s heights (it drops under a duct it crosses)');
  // the ribbon's Copy is Ctrl+C's (it pairs with Paste); Copy and Move is C's
  await ws(() => { window.jdcad.takeoffClip = null; window.jdcad.takeoffWs.mod.setPicks([{ key: 'run:X', ref: { run: 'X', kind: 'line' } }]); window.jdcad.runCommand('takeoff.copy'); });
  await wait(300);
  check(await ws(() => window.jdcad.takeoffClip?.runs?.map((r) => r.id).join(',') === 'X'), 'the ribbon\'s Copy copies to paste');
  check(!(await ws(() => window.jdcad.takeoffWs.mod.tool)), 'and opens no move');
  // Disconnect is offered on the right-click list only when something picked is connected (as PROPERTIES)
  const ctx = (ref) => ws((rf) => { const m = window.jdcad.takeoffWs.mod; m.setPicks([{ key: rf.run ? `run:${rf.run}` : `terminal:${rf.terminal}`, ref: rf }]); return m.contextItems().map((x) => x.label).filter(Boolean); }, ref);
  check(!(await ctx({ run: 'X', kind: 'line' })).includes('Disconnect'), 'X (capped at both ends): no Disconnect');
  check((await ctx({ run: 'B', kind: 'line' })).includes('Disconnect'), 'B (tapped on M): Disconnect');
  await ws(() => window.jdcad.takeoffWs.mod.setPicks([{ key: 'run:B-copy', ref: { run: 'B-copy', kind: 'line' } }]));
  // again: Paste from the ribbon, Esc stops it with nothing made
  await ws(() => window.jdcad.runCommand('takeoff.paste'));
  await wait(300);
  await page.keyboard.press('Escape');
  await wait(300);
  check((await undoLen()) === n1 + 1 && !(await ws(() => window.jdcad.takeoffWs.mod.tool)), 'Esc: no paste');
  check((await bottom()) === bot1, `after Esc PROPERTIES shows the copy as before (${await bottom()})`);
  await h.shot('f44-pasted');

  // ---------------------------------------------------------------- several picked: PROPERTIES has Copy, Copy and Move, Disconnect
  await ws(() => window.jdcad.takeoffWs.mod.setPicks([{ key: 'run:B', ref: { run: 'B', kind: 'line' } }, { key: 'run:X', ref: { run: 'X', kind: 'line' } }]));
  await wait(400);
  const many = await ws(() => [...document.querySelectorAll('.fpanel .btn-row button')].filter((x) => x.offsetParent).map((x) => x.textContent.trim()));
  check(JSON.stringify(many.slice(-5)) === JSON.stringify(['Move', 'Copy', 'Copy and Move', 'Disconnect', 'Delete']), `two lines picked: ${many.join(', ')}`);

  // ---------------------------------------------------------------- two systems: the line connected takes the main's
  check(!!(await ws(() => window.jdcad.takeoffWs.engineRead())), 'what the engine read is kept with the design');
  const xEnd = await ws(() => { const w = window.jdcad.takeoffWs; const r = w.job.runs.find((q) => q.id === 'X'); return r.end.k; });
  const res = await call('takeoff', { action: 'edit', op: 'connect', pieces: [{ run: 'X', kind: 'cap', which: 'end' }], to: { run: 'R', point: [-60, 120] } });
  const X = await ws(() => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job.runs.find((q) => q.id === 'X'))));
  check(res.ok && X.sys === 'RA' && [X.start, X.end].some((e) => e.k === 'tap' && e.on === 'R'), `X (supply) tapped onto R (return): connected, X is return now (${JSON.stringify(res.error || [X.start, X.end])} ${X.sys}, was ${xEnd})`);
  // ---------------------------------------------------------------- CHECK > Engine Corrections: the file to train the engine with
  const dl = page.waitForEvent('download', { timeout: 15000 });
  await ws(() => window.jdcad.runCommand('takeoff.corrections'));
  const file = await dl;
  const rec = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
  check(/engine corrections\.json$/.test(file.suggestedFilename()), `saved as ${file.suggestedFilename()}`);
  check(rec.format === 'almostcad-engine-corrections' && rec.read?.runs?.length && rec.corrected?.runs?.length, 'with both takeoffs');
  const kinds = new Set(rec.items.map((x) => x.kind));
  check(kinds.has('system') && kinds.has('connection') && kinds.has('line-drawn'), `it lists the corrections (${JSON.stringify(rec.summary)})`);
  check(rec.items.some((x) => x.kind === 'system' && x.item === 'X' && /Return/.test(x.what)), 'X: Return, the engine read Supply');

  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack}`);
  process.exitCode = 1;
} finally {
  await h.close();
}
