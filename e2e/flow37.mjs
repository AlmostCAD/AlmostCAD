// TAKEOFF MODIFY and heights (0.23.0): a takeoff with no heights opens with them worked out (the return dropping
// under the supply main where it crosses), and the duct lines are edited fitting by fitting:
//   - a click picks one fitting, Tab steps to its whole line (and the line with what hangs on it), Ctrl+click adds
//   - PROPERTIES shows what is picked; a new size, length, angle, elbow type or height is one undo step
//   - Delete cuts a run in two; Move (typed or the handle) keeps the ducts on each side connected; Copy; Split;
//     Extend from an end; Add Branch; Heights… works them out again with a new ceiling and structure
//   - Send to JDuctCAM sends the fittings as edited (here: no JDuctCAM, so the job is saved as a file); Save Takeoff
//     writes the takeoff with its edits, which opens again the same
//   - no console errors
import fs from 'node:fs';
import { launch } from './harness.mjs';

const H = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-heights.json', import.meta.url), 'utf8'));

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const run = (id) => ws((i) => { const r = window.jdcad.takeoffWs.job.runs.find((x) => x.id === i); return r ? JSON.parse(JSON.stringify(r)) : null; }, id);
const picks = () => ws(() => window.jdcad.takeoffWs.mod.picks.map((p) => p.ref));
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const propsTitle = () => ws(() => document.querySelector('#takeoff-props .dgroup-head')?.textContent || '');
const propsShown = () => ws(() => document.getElementById('takeoff-props').style.display !== 'none');
/** Where a piece of an item is on screen (page pixels): a straight's middle, a fitting's spot. */
const spot = (key, match) => ws(([k, m]) => {
  const w = window.jdcad.takeoffWs;
  const ps = w.tm.item(k).pieces;
  const p = ps.find((x) => Object.entries(m).every(([a, b]) => x[a] === b));
  if (!p) return null;
  const at = p.at || p.a.map((a, i) => (a + p.b[i]) / 2);
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...at));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [key, match]);
/** A point in plan (inches, at height z) on screen. */
const plan = (x, y, z) => ws(([a, b, c]) => {
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(a, b, c));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [x, y, z]);
const clickAt = async (p, opts = {}) => { await page.mouse.move(p.x, p.y); await wait(120); await page.mouse.click(p.x, p.y, opts); await wait(250); };
/** Type in a PROPERTIES box (by its label) and press Enter. */
const setProp = async (label, text) => {
  const sel = await ws((l) => { const rows = [...document.querySelectorAll('#takeoff-props .drow')]; const i = rows.findIndex((r) => r.querySelector('label')?.textContent === l); if (i < 0) return null; rows[i].querySelector('.inp').setAttribute('data-t', '1'); return true; }, label);
  if (!sel) return false;
  await page.fill('#takeoff-props .inp[data-t="1"]', text);
  await page.press('#takeoff-props .inp[data-t="1"]', 'Enter');
  await ws(() => document.querySelector('#takeoff-props .inp[data-t="1"]')?.removeAttribute('data-t'));
  await wait(400);
  return true;
};

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: H, play: false })).ok, 'load a takeoff with no heights');
  await call('takeoff', { action: 'all' });
  await wait(400);
  // looking straight down makes the picks below land where expected
  await ws(() => { window.jdcad.runCommand('takeoff.all'); });

  // ---------------------------------------------------------------- heights worked out on opening
  const m0 = await run('SA-M'), r0 = await run('RA-1'), b0 = await run('SA-B');
  check(m0.segs.every((s) => s.z + s.size.d / 2 === 140 - 1), `the main tight under the structure (top ${m0.segs[0].z + 10})`);
  check(r0.pts.length === 4 && r0.segs[1].z + 5 <= 139 - 20 - 1, `the return drops under the main with a pair of offsets (${r0.pts.length} points, ${r0.segs.map((s) => s.z)})`);
  check(b0.segs[0].z + 4 === 139, 'the branch taps flush with the main\'s top');
  const clashes0 = await ws(() => window.jdcad.takeoffWs.problems.filter((p) => p.kind === 'clash').length);
  check(clashes0 === 0, `nothing crashes (${clashes0})`);
  await h.shot('f37-heights');

  // ---------------------------------------------------------------- picking: a fitting, Tab, Ctrl+click
  const el = await spot('run:SA-M', { kind: 'elbow' });
  await page.mouse.move(el.x, el.y);
  await wait(200);
  check((await ws(() => document.querySelector('.hint-pill, #hint')?.textContent || window.jdcad.ui?.hint?.textContent || '')).length >= 0, 'hover');
  await page.mouse.click(el.x, el.y);
  await wait(300);
  let pk = await picks();
  check(pk.length === 1 && pk[0].kind === 'elbow' && pk[0].vtx === 1, `a click picks the elbow (${JSON.stringify(pk)})`);
  check(await propsShown() && /ELBOW/.test(await propsTitle()), `PROPERTIES shows the elbow (${await propsTitle()})`);
  await page.keyboard.press('Tab');
  await wait(150);
  await page.mouse.click(el.x, el.y);
  await wait(300);
  pk = await picks();
  check(pk.length === 1 && pk[0].kind === 'line' && pk[0].run === 'SA-M', `Tab, then a click: the whole line (${JSON.stringify(pk)})`);
  check(/DUCT LINE/.test(await propsTitle()), 'PROPERTIES: DUCT LINE');
  // a pick starts the next one at the fitting again: Tab twice for the line with what hangs on it
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await wait(150);
  await page.mouse.click(el.x, el.y);
  await wait(300);
  pk = await picks();
  check(pk.length >= 4 && pk.some((r) => r.run === 'SA-B') && pk.some((r) => r.vav === 'VAV-1') && pk.some((r) => r.terminal === 'D1'), `Tab again: the line with all that hangs on it (${pk.length})`);
  // Ctrl+click adds a piece of the return, and a second Ctrl+click takes it away
  const ra = await spot('run:RA-1', { kind: 'straight', seg: 0 });
  await page.keyboard.press('Escape');
  await wait(150);
  check((await picks()).length === 0, 'Esc lets go');
  await clickAt(el);
  await page.keyboard.down('Control');
  await clickAt(ra);
  await page.keyboard.up('Control');
  pk = await picks();
  check(pk.length === 2 && pk[1].run === 'RA-1', `Ctrl+click adds (${JSON.stringify(pk)})`);
  check(/PICKED/.test(await propsTitle()), 'PROPERTIES: what is picked together');
  await page.keyboard.down('Control');
  await clickAt(ra);
  await page.keyboard.up('Control');
  check((await picks()).length === 1, 'Ctrl+click again takes it out');

  // ---------------------------------------------------------------- PROPERTIES: size, angle, type, length, heights
  await ws(() => { const s = [...document.querySelectorAll('#takeoff-props select')].find((x) => x.getAttribute('aria-label') === 'Type'); s.value = 'elbow_sq_throat_heel'; s.dispatchEvent(new Event('change')); });
  await wait(400);
  check((await run('SA-M')).fit?.[1]?.elbow === 'mitered' && /Mitered \(square throat\)/.test(await undoTop()), `the elbow made mitered, one undo step (${await undoTop()})`);
  check(await ws(() => window.jdcad.takeoffWs.tm.item('run:SA-M').pieces.find((p) => p.kind === 'elbow').mitered === true), 'the model has the square-throat elbow');
  check((await picks())[0]?.kind === 'elbow', 'the elbow stays picked');
  await setProp('Angle', '60');
  const m1 = await run('SA-M');
  const ang = Math.atan2(m1.pts[2][1] - m1.pts[1][1], m1.pts[2][0] - m1.pts[1][0]) * 180 / Math.PI;
  check(Math.abs(Math.abs(ang) - 60) < 0.01, `Angle 60: the leg after it swings round (${ang.toFixed(2)})`);
  const v = await ws(() => window.jdcad.takeoffWs.job.vavs[0].xy);
  check(Math.hypot(v[0] - m1.pts[2][0], v[1] - m1.pts[2][1]) < 30, 'the box rode on the end');
  await page.keyboard.press('Control+z');
  await wait(400);
  check(JSON.stringify((await run('SA-M')).pts) === JSON.stringify(m0.pts), 'Undo puts it back');
  await setProp('Size', '24x16');
  check((await run('SA-M')).segs.every((s) => s.size.w === 24 && s.size.d === 16), 'a new size on the elbow: both its legs');
  check(await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'SA-M').segs[0].z + 8) === 139, 'and JDcad keeps it tight up (its top stays)');
  await setProp('Size', 'banana');
  check(await ws(() => document.querySelector('#takeoff-props .inp.bad') !== null), 'a size that cannot be read: the box is marked bad');
  check((await texts('.toast')).some((t) => /not a size/.test(t)), 'and the toast says how to write one');
  await page.keyboard.press('Control+z');
  await wait(400);
  // a straight's length and heights
  await page.keyboard.press('Escape');
  const st = await spot('run:SA-B', { kind: 'straight', seg: 0 });
  await clickAt(st);
  check(/STRAIGHT/.test(await propsTitle()), 'a straight picked');
  await setProp('Length', "14'");
  const b1 = await run('SA-B');
  const stLen = await ws(() => { const p = window.jdcad.takeoffWs.tm.item('run:SA-B').pieces.find((x) => x.kind === 'straight'); return Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]); });
  check(Math.abs(stLen - 168) < 0.01 && b1.pts[1][1] > 264, `Length 14': the straight between its fittings is 14', the branch's end moved out (${stLen.toFixed(2)}, ${b1.pts[1]})`);
  const d1 = await ws(() => window.jdcad.takeoffWs.job.terminals[0].feed);
  check(d1.run === 'SA-B', 'the diffuser stays fed from it');
  await setProp('Bottom', "9'-0\"");
  const b2 = await run('SA-B');
  check(b2.fixedZ === true && b2.segs[0].z - b2.segs[0].size.d / 2 === 108, `Bottom 9'-0": its height set by hand (${b2.segs[0].z})`);
  check(await ws(() => [...document.querySelectorAll('#takeoff-props .dc-row')].some((r) => /set by hand/.test(r.textContent))), 'PROPERTIES says the heights are set by hand');
  await page.keyboard.press('Control+z');
  await wait(400);
  await page.keyboard.press('Control+z');
  await wait(400);
  // a duct line's Start and End (round 7): what each end is, set here; an end on something says what it is on
  await page.keyboard.press('Escape');
  const ra0 = await spot('run:RA-1', { kind: 'straight', seg: 0 });
  await clickAt(ra0);
  await page.keyboard.press('Tab');
  await wait(150);
  await clickAt(ra0);
  const endRows = () => ws(() => [...document.querySelectorAll('#takeoff-props .drow, #takeoff-props .dc-row')].map((r) => [(r.querySelector('label, .dc-k')?.textContent || '').trim(), r.querySelector('select')?.value ?? r.querySelector('.dc-v')?.textContent ?? '']).filter(([k]) => /^(Start|End)( goes up to)?$/.test(k)));
  check(/DUCT LINE/.test(await propsTitle()) && JSON.stringify(await endRows()) === '[["Start","cap"],["End","cap"]]', `DUCT LINE: Start and End (${JSON.stringify(await endRows())})`);
  await ws(() => { const r = [...document.querySelectorAll('#takeoff-props .drow')].find((x) => x.querySelector('label')?.textContent === 'End'); const s = r.querySelector('select'); s.value = 'riser'; s.dispatchEvent(new Event('change')); });
  await wait(400);
  check((await run('RA-1')).end.k === 'riser' && /Riser \(up\) on RA-1's end/.test(await undoTop()), `End: Riser (up), one undo step (${await undoTop()})`);
  check((await endRows()).some(([k]) => k === 'End goes up to') && (await picks())[0]?.kind === 'line', `a riser end asks for its unit, the line stays picked (${JSON.stringify(await endRows())})`);
  await page.keyboard.press('Control+z');
  await wait(400);
  check((await run('RA-1')).end.k === 'cap', 'Undo: a cap again');
  const sm = await spot('run:SA-M', { kind: 'elbow' });
  await page.keyboard.press('Escape');
  await clickAt(sm);
  await page.keyboard.press('Tab');
  await wait(150);
  await clickAt(sm);
  // (round 7: the box end is a choice too - the boxes near it, Into / Out of - showing the one it is on)
  const boxShown = await ws(() => { const r = [...document.querySelectorAll('#takeoff-props .drow')].find((x) => x.querySelector('label')?.textContent === 'End'); const s = r?.querySelector('select'); return s ? s.options[s.selectedIndex]?.textContent || '' : ''; });
  check(JSON.stringify(await endRows()) === '[["Start","cap"],["End","vav:VAV-1:in"]]' && /^Into VAV-1\b/.test(boxShown), `an end on a box says so (${JSON.stringify(await endRows())}, "${boxShown}")`);
  await page.keyboard.press('Escape');

  // ---------------------------------------------------------------- Delete
  await page.keyboard.press('Escape');
  const el2 = await spot('run:SA-M', { kind: 'elbow' });
  await clickAt(el2);
  await page.keyboard.press('Delete');
  await wait(500);
  const ids = await ws(() => window.jdcad.takeoffWs.job.runs.map((r) => r.id));
  check(ids.includes('SA-M') && ids.includes('SA-Mb'), `Delete on the elbow: the run in two (${ids})`);
  check((await run('SA-M')).end.k === 'open' && (await run('SA-Mb')).start.k === 'open', 'with open ends where it was');
  check(/^Delete /.test(await undoTop()), 'one undo step');
  check((await picks()).length === 0 && !(await propsShown()), 'nothing picked after');
  check(await ws(() => window.jdcad.takeoffWs.problems.some((p) => p.kind === 'connection' && /open/i.test(p.text))), 'CHECK finds the open ends');
  await page.keyboard.press('Control+z');
  await wait(500);
  check((await ws(() => window.jdcad.takeoffWs.job.runs.map((r) => r.id))).join() === 'SA-M,RA-1,SA-B,V1', 'Undo: one run again');

  // ---------------------------------------------------------------- Move (typed) and Copy
  const st2 = await spot('run:SA-M', { kind: 'straight', seg: 0 });
  await clickAt(st2);
  await page.keyboard.press('m');
  await wait(300);
  check(await ws(() => document.querySelector('.cmd-dialog .fp-title')?.textContent === 'MOVE'), 'M opens MOVE');
  check(await ws(() => window.jdcad.vp.groups.gizmo.visible && window.jdcad.vp.groups.gizmo.children.length > 0), 'with the handle on what is picked');
  const fy = await ws(() => [...document.querySelectorAll('.cmd-dialog .drow')].findIndex((r) => r.querySelector('label')?.textContent === 'Y Distance'));
  await page.fill(`.cmd-dialog .drow:nth-child(${fy + 1}) input`, '24');
  await wait(300);
  check(await ws(() => window.jdcad.doc.data.takeoff.job.runs.find((r) => r.id === 'SA-M').pts[0][1]) === 120 && (await run('SA-M')).pts[0][1] === 144, 'shown moved; the document is not changed while it shows');
  check(await ws(() => window.jdcad.takeoffWs.previewing !== null && window.jdcad.takeoffWs.previewing !== undefined), 'the move is previewed');
  await ws(() => document.querySelector('.cmd-dialog .btn.primary').click());
  await wait(600);
  const m2 = await run('SA-M');
  check(m2.pts[0][1] === 144 && m2.pts[1][1] === 144 && m2.pts[2][1] === 360, `OK: the straight moved 2 ft, the leg after it got shorter (${JSON.stringify(m2.pts)})`);
  const b3 = await run('SA-B');
  check(b3.pts[0][1] === 144 && b3.pts[1][1] === 264, 'the branch on it followed, its far end stayed');
  check(/^Move /.test(await undoTop()), `one undo step (${await undoTop()})`);
  check(!(await ws(() => window.jdcad.vp.groups.gizmo.visible)), 'the handle went with the dialog');
  await page.keyboard.press('Control+z');
  await wait(500);
  // Copy a whole line
  await page.keyboard.press('Escape');
  const rb = await spot('run:RA-1', { kind: 'straight', seg: 0 });
  await page.mouse.move(rb.x, rb.y);
  await wait(120);
  await page.keyboard.press('Tab');
  await page.mouse.click(rb.x, rb.y);
  await wait(300);
  await page.keyboard.press('c');
  await wait(300);
  check(await ws(() => document.querySelector('.cmd-dialog .fp-title')?.textContent === 'COPY'), 'C opens COPY');
  const fx = await ws(() => [...document.querySelectorAll('.cmd-dialog .drow')].findIndex((r) => r.querySelector('label')?.textContent === 'X Distance'));
  await page.fill(`.cmd-dialog .drow:nth-child(${fx + 1}) input`, "6'");
  await page.press(`.cmd-dialog .drow:nth-child(${fx + 1}) input`, 'Enter');
  await wait(600);
  const cp = await run('RA-1-copy');
  check(cp && Math.abs(cp.pts[0][0] - (20 * 12 + 72)) < 1e-6, `Copy: RA-1-copy 6 ft over (${cp?.pts[0]})`);
  check((await picks())[0]?.run === 'RA-1-copy', 'the copy is picked');
  check(await ws(() => window.jdcad.takeoffWs.isBuilt('run:RA-1-copy')), 'and built');
  await page.keyboard.press('Control+z');
  await wait(500);

  // ---------------------------------------------------------------- Split, Extend, Add Branch
  await page.keyboard.press('Escape');
  await ws(() => window.jdcad.runCommand('takeoff.split'));
  await wait(200);
  const sp = await plan(5 * 12, 10 * 12, 129);
  await clickAt(sp);
  const m3 = await run('SA-M');
  check(m3.pts.length === 4 && m3.fit?.[1]?.split === true, `Split: a point on the main (${m3.pts.length})`);
  await page.keyboard.press('Control+z');
  await wait(400);
  await clickAt(await spot('run:SA-B', { kind: 'straight', seg: 0 }));
  await ws(() => window.jdcad.runCommand('takeoff.extend'));
  await wait(200);
  await clickAt(await plan(10 * 12, 26 * 12, 135));
  await clickAt(await plan(16 * 12, 26 * 12, 135));
  await page.keyboard.press('Enter');
  await wait(500);
  const b4 = await run('SA-B');
  // the first new point is in line with the branch: one straight on to the turn
  check(b4.pts.length === 3 && b4.end.k === 'cap', `Extend: on and round a turn, the cap out at the new end (${JSON.stringify(b4.pts)})`);
  check(Math.abs(b4.pts[2][0] - 192) < 2 && Math.abs(b4.pts[2][1] - 312) < 2 && b4.pts[1][0] === 120, 'the turn landed on 90° and the click');
  await page.keyboard.press('Control+z');
  await wait(400);
  await page.keyboard.press('Escape');
  await ws(() => window.jdcad.runCommand('takeoff.branch'));
  await wait(200);
  await clickAt(await plan(30 * 12, 10 * 12, 129));
  await clickAt(await plan(30 * 12, 2 * 12, 129));
  await page.keyboard.press('Enter');
  await wait(600);
  const nb = await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.start.k === 'tap' && r.start.on === 'SA-M' && r.id !== 'SA-B'));
  check(nb && nb.segs[0].size.shape === 'round' && Math.abs(nb.pts[0][0] - 360) < 4, `Add Branch: a round branch tapped on the main (${nb?.id} ${JSON.stringify(nb?.pts)})`);
  check((await picks())[0]?.run === nb?.id && /DUCT LINE/.test(await propsTitle()), 'the new branch picked, its size there to set');
  await setProp('Size', '12x8');
  check((await run(nb.id)).segs[0].size.w === 12, 'its size set');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await wait(500);

  // ---------------------------------------------------------------- Heights…
  await page.keyboard.press('Escape');
  await ws(() => window.jdcad.runCommand('takeoff.heights'));
  await wait(300);
  check(await ws(() => [...document.querySelectorAll('.modal-head, .modal .fp-title, .modal-title')].some((e) => /HEIGHTS/.test(e.textContent))), 'Heights… opens HEIGHTS');
  await h.shot('f37-heights-dialog');
  await ws(() => { const ins = [...document.querySelectorAll('.modal .tk-dlg .drow .inp')]; ins[0].value = "8'-6\""; ins[1].value = "12'-6\""; });
  await ws(() => [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent === 'Work Out Heights').click());
  await wait(600);
  const hz = await ws(() => window.jdcad.takeoffWs.job.heights);
  check(hz.ceiling === 102 && hz.structure === 150, `the new ceiling and structure (${JSON.stringify(hz)})`);
  check((await run('SA-M')).segs[0].z + 10 === 149, 'the main tight under the new structure');
  check((await texts('.toast')).some((t) => /Heights worked out/.test(t)), 'the toast says what was done');

  // ---------------------------------------------------------------- Send to JDuctCAM, Save Takeoff
  const dl = page.waitForEvent('download', { timeout: 10000 });
  await ws(() => { window.jdcad.runCommand('takeoff.jductcam'); });
  const jf = await dl.catch(() => null);
  const job = jf ? JSON.parse(await fs.promises.readFile(await jf.path(), 'utf8')) : null;
  check(jf?.suggestedFilename() === 'Heights Sample.jductcam.json' && job?.items?.length > 10, `no JDuctCAM here: the job saved to import there (${jf?.suggestedFilename()}, ${job?.items?.length} items)`);
  check(job?.items?.some((it) => / OF-/.test(it.name) && it.type === 'transition_rect' && it.offset_y < 0), 'with the return\'s offsets as fittings');
  const dl2 = page.waitForEvent('download', { timeout: 10000 });
  await ws(() => { window.jdcad.runCommand('takeoff.save'); });
  const tf = await dl2.catch(() => null);
  const saved = tf ? JSON.parse(await fs.promises.readFile(await tf.path(), 'utf8')) : null;
  check(saved?.runs?.find((r) => r.id === 'RA-1')?.zs?.length === 3 && saved.z.ceil === 8.5, 'Save Takeoff: the heights in it');
  const before = await ws(() => JSON.stringify(window.jdcad.takeoffWs.job.runs.map((r) => [r.id, r.pts, r.segs])));
  check((await call('takeoff', { action: 'load', takeoff: saved, play: false })).ok, 'it opens again');
  await call('takeoff', { action: 'all' });
  await wait(400);
  const after = await ws(() => JSON.stringify(window.jdcad.takeoffWs.job.runs.map((r) => [r.id, r.pts.map((p) => p.map((x) => Math.round(x * 1000) / 1000)), r.segs.map((s) => ({ ...s, z: Math.round(s.z * 1000) / 1000 }))])));
  const round = JSON.stringify(JSON.parse(before).map(([id, p, s]) => [id, p.map((q) => q.map((x) => Math.round(x * 1000) / 1000)), s.map((x) => ({ ...x, z: Math.round(x.z * 1000) / 1000 }))]));
  check(after === round, `the same duct, the same heights${after === round ? '' : `: ${after.slice(0, 300)} vs ${round.slice(0, 300)}`}`);

  // ---------------------------------------------------------------- the takeoff tool (the AI control) edits the same way
  const pcs = await call('takeoff', { action: 'pieces', item: 'run:RA-1' });
  check(pcs.ok && pcs.result.pieces.some((p) => p.ref.kind === 'offset' && p.rise_in < 0), `pieces: RA-1's fittings with their refs (${pcs.ok ? pcs.result.pieces.length : pcs.error})`);
  const st0 = pcs.result.pieces.find((p) => p.ref.kind === 'straight');
  const ed = await call('takeoff', { action: 'edit', op: 'size', pieces: [st0.ref], size: '14x10' });
  check(ed.ok && (await run('RA-1')).segs[st0.ref.seg].size.w === 14, `edit size through the tool (${ed.ok ? '' : ed.error})`);
  check(/\(AI\)/.test(await undoTop()), 'one undo step, marked as the AI\'s');
  const bad = await call('takeoff', { action: 'edit', op: 'size', pieces: [{ run: 'RA-1', kind: 'elbow', vtx: 9 }], size: '14x10' });
  check(!bad.ok && /no such piece/.test(bad.error), `a piece that is not there is refused (${bad.error})`);
  const hts = await call('takeoff', { action: 'heights', ceiling: "9'-0\"", structure: 160 });
  check(hts.ok && hts.result.heights.ceiling_in === 108 && hts.result.heights.structure_in === 160, `heights through the tool (${JSON.stringify(hts.result || hts.error)})`);
  const low = await call('takeoff', { action: 'heights', ceiling: 150, structure: 140 });
  check(!low.ok && /over the ceiling/.test(low.error), 'a structure under the ceiling is refused');

  const errs = h.logs.filter((l) => !/Download|favicon/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow37 threw: ${e.stack}`);
} finally {
  await h.close();
}
