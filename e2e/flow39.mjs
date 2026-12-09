// TAKEOFF edits like plan-view editing (0.26.0: add and connect all of the different fitting types, flex connections):
//   - the connectors of what is picked are drawn (free: orange ring with a plus; connected: a grey dot)
//   - a duct's free end dragged onto a duct taps on it; onto a box's side runs into it; a click on it draws duct on
//   - DUCT draws new duct from a duct to a box; ADD FITTING places a tee, an elbow on its open end, a transition,
//     an offset, a damper, a cap; Cancel takes back what it placed
//   - FLEX: a diffuser, then the duct it comes off; a device's connector dragged onto a duct does the same
//   - Move's handle has the turn dot: dragged, the line turns in plan; Rotate (R) types the angle; Set Pivot
//   - the right-click list offers what can be done to what is picked
//   - every edit is one undo step; no console errors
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
const picks = () => ws(() => window.jdcad.takeoffWs.mod.picks.map((p) => p.ref));
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const undoLen = () => ws(() => window.jdcad.doc.history.undoStack.length);
const toolKind = () => ws(() => window.jdcad.takeoffWs.mod.tool?.kind || null);
/** A 3D point (inches) on screen, page pixels. */
const scr = (p) => ws((q) => {
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...q));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, p);
/** Where a piece of an item is on screen. */
const spot = (key, match, t = 0.5) => ws(([k, m, tt]) => {
  const w = window.jdcad.takeoffWs;
  const p = w.tm.item(k).pieces.find((x) => Object.entries(m).every(([a, b]) => x[a] === b));
  if (!p) return null;
  const at = p.at || p.a.map((a, i) => a + (p.b[i] - a) * tt);
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...at));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [key, match, t]);
/** A connector's spot on screen (by its id, e.g. "end:X:end"), if it is drawn. */
const conn = (id, all = false) => ws(([i, a]) => {
  const m = window.jdcad.takeoffWs.mod;
  const c = (a ? m.connectorList() : m.connShown).find((x) => x.id === i);
  if (!c) return null;
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...c.at));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y, free: c.free };
}, [id, all]);
const clickAt = async (p) => { await page.mouse.move(p.x, p.y, { steps: 3 }); await wait(120); await page.mouse.click(p.x, p.y); await wait(300); };
const drag = async (a, b) => {
  await page.mouse.move(a.x, a.y, { steps: 2 }); await wait(120);
  await page.mouse.down(); await wait(80);
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 6 }); await wait(80);
  await page.mouse.move(b.x, b.y, { steps: 6 }); await wait(200);
  await page.mouse.up(); await wait(450);
};
const plan = (x, y, z) => scr([x, y, z]);
const ftIn = (v) => v * 12;
const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(300);
  // straight down on the plan, the takeoff filling the view
  await ws(() => { const w = window.jdcad.takeoffWs; const V = window.jdcad.vp.nav.target.constructor; window.jdcad.vp.nav.setView(new V(0, 0, 1), new V(0, 1, 0), { instant: true, face: false }); w.fitAll(); });
  await wait(500);
  const zOf = async (id) => (await run(id)).segs[0].z;

  // ---------------------------------------------------------------- connectors drawn for what is picked
  await clickAt(await spot('run:X', { kind: 'straight', seg: 0 }));
  let shown = await ws(() => window.jdcad.takeoffWs.mod.connShown.map((c) => `${c.id}${c.free ? '+' : ''}`));
  check(shown.includes('end:X:start+') && shown.includes('end:X:end+'), `X picked: its two free ends drawn (${shown})`);
  await h.shot('f39-connectors');

  // ---------------------------------------------------------------- drag X's end onto M: a tap
  let u0 = await undoLen();
  const xEnd = await conn('end:X:end');
  await drag(xEnd, await spot('run:M', { kind: 'straight', seg: 0 }, 0.3));
  let x = await run('X');
  check(x.start.k === 'tap' && x.start.on === 'M', `X's end dragged onto M taps on it (${JSON.stringify(x.start)})`);
  check(near(x.pts[0][1], 0, 0.01) && near(x.pts[0][0], 60, 0.01), `along X's own line onto M's centre line (${x.pts[0]})`);
  check(await undoLen() === u0 + 1, `one undo step (${await undoTop()})`);
  await ws(() => window.jdcad.undo());
  await wait(500);
  x = await run('X');
  check(x.start.k === 'cap' && x.end.k === 'cap', 'Undo lets it go again');

  // ---------------------------------------------------------------- drag X's start into V2's inlet
  await clickAt(await spot('run:X', { kind: 'straight', seg: 0 }));
  const vIn = await conn('port:V2:in', true);
  await drag(await conn('end:X:start'), vIn);
  x = await run('X');
  check(x.end.k === 'vav_in' && x.end.tag === 'V2', `X's start dragged onto V2's inlet: into the box (${JSON.stringify(x.end)})`);
  check(!(await ws(() => window.jdcad.takeoffWs.problems.filter((p) => p.items?.includes('run:X') && p.sev === 'error').map((p) => p.text))).length, 'no problem with X');
  await ws(() => window.jdcad.undo());
  await wait(500);

  // ---------------------------------------------------------------- a click on R's open end draws duct on from it
  // (PROPERTIES folded first: with its SCOPE row it reaches up over R's end at this window size)
  await ws(() => { const p = document.getElementById('takeoff-props'); if (p && !p.classList.contains('collapsed')) p.querySelector('.fp-btn[title="Collapse"]')?.click(); });
  await wait(150);
  await clickAt(await spot('run:R', { kind: 'straight', seg: 0 }));
  await clickAt(await conn('end:R:end'));
  check(await toolKind() === 'duct', `a click on R's open end: Duct, drawing on from it (${await toolKind()})`);
  const rz = (await run('R')).segs[0].z;
  await clickAt(await plan(ftIn(-2), ftIn(18), rz));
  await page.keyboard.press('Enter');
  await wait(500);
  const r = await run('R');
  check(r.pts.length === 3 && near(r.pts[2][0], -24, 1) && near(r.pts[2][1], 216, 1), `R carries on: up to (-2, 18) ft (${JSON.stringify(r.pts)})`);
  check(/^Duct/.test(await undoTop()), `one undo step: ${await undoTop()}`);

  // ---------------------------------------------------------------- DUCT: from M's side to V2's inlet
  await page.keyboard.press('Escape');
  await ws(() => window.jdcad.runCommand('takeoff.duct'));
  await wait(300);
  await page.fill('.cmd-dialog .drow:has(label:text-is("Size")) input', '8Ø');
  const mz = await zOf('M');
  await clickAt(await spot('run:M', { kind: 'straight', seg: 0 }, 0.85));
  await clickAt(await plan(ftIn(17), ftIn(-6), mz));
  await clickAt(await plan(ftIn(36), ftIn(-6), mz));
  await clickAt(await conn('port:V2:in', true));
  const made = await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.start.k === 'tap' && r.end.k === 'vav_in' && r.end.tag === 'V2')?.id || null);
  check(!!made, `Duct from M's side to V2's inlet: tapped on M, into V2 (${made})`);
  if (made) check((await run(made)).segs[0].size.w === 8, 'its size as typed');

  // ---------------------------------------------------------------- ADD FITTING: a tee on M, an elbow on its end
  await ws(() => window.jdcad.runCommand('takeoff.addFitting'));
  await wait(300);
  await page.click('.cmd-dialog .af-tile[data-kind="tee"]');
  const nRuns0 = await ws(() => window.jdcad.takeoffWs.job.runs.length);
  const teeAt = await spot('run:M', { kind: 'straight', seg: 0 }, 0.15);
  await clickAt({ x: teeAt.x, y: teeAt.y + 3 });
  // (0.30: a real tee - M is cut, the branch and M's other half meet it)
  const tee = await ws(() => { const j = window.jdcad.takeoffWs.job; const r = j.runs.find((x) => x.start.k === 'tee' && x.end.k === 'open'); return r ? JSON.parse(JSON.stringify(r)) : null; });
  check((await ws(() => window.jdcad.takeoffWs.job.runs.length)) === nRuns0 + 2 && tee && tee.start.with.includes('M') && tee.start.jt?.type === 'tee_rect', `a tee placed on M (${JSON.stringify(tee?.start)})`);
  check(tee.end.k === 'open', 'with an open end to draw on from');
  await page.click('.cmd-dialog .af-tile[data-kind="elbow"]');
  const tEnd = await conn(`end:${tee.id}:end`, true);
  await clickAt({ x: tEnd.x + 25, y: tEnd.y });
  const tee2 = await run(tee.id);
  check(tee2.pts.length === 3, `an elbow on the tee's open end (${tee2.pts.length} points)`);
  // transition, offset, damper, cap
  await page.click('.cmd-dialog .af-tile[data-kind="transition"]');
  await page.fill('.cmd-dialog .drow:has(label:text-is("Size after")) input', '16x12');
  await clickAt(await spot('run:M', { kind: 'straight', seg: 0 }, 0.6));
  const m1 = await run('M');
  check(m1.segs.some((s) => s.size.w === 16 && s.size.d === 12), `a transition on M: 16x12 after it (${m1.segs.map((s) => s.size.w)})`);
  await page.click('.cmd-dialog .af-tile[data-kind="offset"]');
  await clickAt(await spot('run:O', { kind: 'straight', seg: 0 }, 0.5));
  const o1 = await run('O');
  check(o1.segs.length === 2 && near(o1.segs[1].z - o1.segs[0].z, 6, 0.01), `an offset up 6" in O (${o1.segs.map((s) => s.z)})`);
  await page.click('.cmd-dialog .af-tile[data-kind="damper"]');
  await clickAt(await spot('run:B', { kind: 'straight', seg: 0 }, 0.3));
  check(((await run('B')).acc || []).length === 1, 'a damper in B');
  await page.click('.cmd-dialog .af-tile[data-kind="end"]');
  // (the End is a list: round 7, six ends side by side did not fit)
  await page.selectOption('.cmd-dialog .drow:has(label:text-is("End")) select', 'riser');
  const oEnd = await conn('end:O:end', true);
  await clickAt(oEnd);
  check((await run('O')).end.k === 'riser', 'O\'s end made a riser');
  await h.shot('f39-add-fitting');
  // Cancel takes back the six placed
  const before = await undoLen();
  await ws(() => document.querySelector('.cmd-dialog .fpanel-foot .btn:not(.primary)').click());
  await wait(1200);
  check(await undoLen() === before - 6, `Cancel takes back what ADD FITTING placed (${before} -> ${await undoLen()})`);
  check(!(await run(tee.id)) && (await run('O')).end.k === 'cap', 'the tee and the riser are gone');

  // ---------------------------------------------------------------- FLEX: D2, then X
  await ws(() => window.jdcad.runCommand('takeoff.flex'));
  await wait(200);
  await clickAt(await ws(() => { const p = window.jdcad.takeoffWs.tm.item('terminal:D2').parts.find((q) => q.kind === 'diffuser'); const V = window.jdcad.vp.nav.target.constructor; const s = window.jdcad.vp.toScreen(new V(p.at[0] + 6, p.at[1] + 6, p.at[2])); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }));
  await clickAt(await spot('run:X', { kind: 'straight', seg: 0 }, 0.6));
  let d2 = await term('D2');
  check(d2.feed?.run === 'X' && d2.feed.flex === true, `Flex: D2 fed by flex off X (${JSON.stringify(d2.feed)})`);
  const flexPart = await ws(() => window.jdcad.takeoffWs.tm.item('terminal:D2').parts.find((p) => p.kind === 'flex')?.length || 0);
  check(flexPart > 6, `its flex drawn (${Math.round(flexPart)}")`);
  await ws(() => window.jdcad.undo());
  await wait(500);
  // the same by dragging D2's connector onto X (D2 picked: its neck's connector drawn; a click on it would start Flex)
  await ws(() => window.jdcad.takeoffWs.select('terminal:D2'));
  await wait(300);
  const neck = await conn('neck:D2');
  if (false) console.log('dbg', JSON.stringify(await ws(() => { const m = window.jdcad.takeoffWs.mod; try { return { list: m.connectorList().filter((c) => c.kind === 'neck').map((c) => c.id), shown: m.shownConnectors().map((c) => c.id), tool: m.tool?.kind, hover: m.hover?.key, hc: m.hoverConn?.id }; } catch (e) { return e.stack; } })), h.logs.slice(-3));
  if (!neck) console.log('picks', JSON.stringify(await picks()), JSON.stringify(await ws(() => window.jdcad.takeoffWs.mod.connShown.map((c) => c.id))), JSON.stringify(await term('D2')));
  check(neck?.free, 'D2 picked: its neck\'s connector drawn free');
  await drag(neck, await spot('run:X', { kind: 'straight', seg: 0 }, 0.4));
  d2 = await term('D2');
  check(d2.feed?.run === 'X', `D2's connector dragged onto X: flex (${JSON.stringify(d2.feed)})`);
  await h.shot('f39-flex');

  // ---------------------------------------------------------------- Move's turn dot; Rotate typed; Set Pivot
  await page.keyboard.press('Escape');
  await clickAt(await spot('run:X', { kind: 'straight', seg: 0 }));
  await page.keyboard.press('Tab');
  await clickAt(await spot('run:X', { kind: 'straight', seg: 0 }));
  check((await picks())[0]?.kind === 'line', 'X\'s whole line picked');
  const x0 = await run('X');
  await page.keyboard.press('m');
  await wait(300);
  const dot = await ws(() => { const t = window.jdcad.takeoffWs.mod.tool; const hd = t.manip.handles.find((q) => q.kind === 'ring'); const p = hd.meshes[1].position; const s = window.jdcad.vp.toScreen(p); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y, ox: r.left + window.jdcad.vp.toScreen(t.manip.o).x, oy: r.top + window.jdcad.vp.toScreen(t.manip.o).y }; });
  check(!!dot, 'Move\'s handle has the turn dot (about Z)');
  // swing the dot a quarter turn round the handle
  const R0 = Math.hypot(dot.x - dot.ox, dot.y - dot.oy), a0 = Math.atan2(dot.y - dot.oy, dot.x - dot.ox);
  await page.mouse.move(dot.x, dot.y, { steps: 2 }); await wait(150);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { const a = a0 - (Math.PI / 2) * (i / 10); await page.mouse.move(dot.ox + R0 * Math.cos(a), dot.oy + R0 * Math.sin(a)); await wait(30); }
  await page.mouse.up(); await wait(300);
  const angTxt = await page.inputValue('.cmd-dialog .drow:has(label:text-is("Z Angle")) input');
  check(/^-?\d+(\.\d+)? deg$/.test(angTxt) && Math.abs(Math.abs(parseFloat(angTxt)) - 90) <= 2, `dragging the turn dot writes the Z Angle (${angTxt})`);
  await ws(() => document.querySelector('.cmd-dialog .fpanel-foot .btn.primary').click());
  await wait(600);
  const x1 = await run('X');
  const dir0 = [x0.pts[1][0] - x0.pts[0][0], x0.pts[1][1] - x0.pts[0][1]], dir1 = [x1.pts[1][0] - x1.pts[0][0], x1.pts[1][1] - x1.pts[0][1]];
  const turned = Math.abs(Math.atan2(dir0[0] * dir1[1] - dir0[1] * dir1[0], dir0[0] * dir1[0] + dir0[1] * dir1[1]) * 180 / Math.PI);
  check(Math.abs(turned - Math.abs(parseFloat(angTxt))) < 0.5, `OK: X turned ${turned.toFixed(1)}° in plan`);
  check(/Turn X/.test(await undoTop()), `one undo step: ${await undoTop()}`);
  // Rotate (R) with the angle typed, about a pivot set on X's start connector
  await page.keyboard.press('r');
  await wait(300);
  check(await ws(() => document.activeElement?.closest('.drow')?.querySelector('label')?.textContent) === 'Z Angle', 'R: MOVE with Z Angle ready to type');
  await ws(() => window.jdcad.takeoffWs.mod.tool.togglePivot());
  const xs = await conn('end:X:start', true);
  await clickAt(xs);
  await ws(() => window.jdcad.takeoffWs.mod.tool.togglePivot());
  const o = await ws(() => { const m = window.jdcad.takeoffWs.mod.tool.manip; return [m.o.x, m.o.y]; });
  check(near(o[0], x1.pts[0][0], 0.5) && near(o[1], x1.pts[0][1], 0.5), `Set Pivot: the handle on X's start (${o.map((v) => v.toFixed(1))})`);
  await page.fill('.cmd-dialog .drow:has(label:text-is("Z Angle")) input', '45');
  await page.press('.cmd-dialog .drow:has(label:text-is("Z Angle")) input', 'Enter');
  await wait(600);
  const x2 = await run('X');
  check(near(x2.pts[0][0], x1.pts[0][0], 0.01) && near(x2.pts[0][1], x1.pts[0][1], 0.01), 'turned 45° about its start: the start stays');
  const d2a = Math.atan2(x2.pts[1][1] - x2.pts[0][1], x2.pts[1][0] - x2.pts[0][0]) - Math.atan2(dir1[1], dir1[0]);
  check(Math.abs(((d2a * 180 / Math.PI + 540) % 360) - 180 - 45) < 0.5, `and the line is 45° round (${((d2a * 180 / Math.PI + 540) % 360 - 180).toFixed(1)}°)`);

  // ---------------------------------------------------------------- the right-click list
  await page.keyboard.press('Escape');
  await ws(() => window.jdcad.takeoffWs.mod.setPicks([{ key: 'run:B', ref: { run: 'B', kind: 'cap', which: 'end' } }]));
  const capB = await spot('run:B', { kind: 'straight', seg: 0 }, 0.8);
  await page.mouse.move(capB.x, capB.y); await wait(150);
  await page.mouse.click(capB.x, capB.y, { button: 'right' });
  await wait(400);
  const menu = await ws(() => [...document.querySelectorAll('.menu .mi, .ctx-menu .mi, .menu-item')].map((e) => e.textContent.trim()));
  check(['Move', 'Rotate', 'Extend from Here', 'Make It a Riser (Up)', 'Properties'].every((w) => menu.some((t) => t.includes(w))), `right-click on B's cap: ${menu.slice(0, 10).join(' | ')}`);
  await h.shot('f39-context');
  await page.keyboard.press('Escape');
  await wait(200);

  // ---------------------------------------------------------------- the AI's takeoff tool does the same edits
  const ed = async (o) => { const r = await call('takeoff', { action: 'edit', ...o }); return r.ok ? r.result : { ok: false, why: r.error }; };
  let res = await ed({ op: 'disconnect', pieces: [{ run: 'B', kind: 'collar', which: 'start' }] });
  check(res.ok && (await run('B')).start.k === 'open', 'AI disconnect: B let go of M');
  res = await ed({ op: 'connect', pieces: [{ run: 'B', kind: 'line' }], which: 'start', to: { run: 'M', point: [130, 0] } });
  check(res.ok && (await run('B')).start.on === 'M', 'AI connect: B tapped on M again');
  res = await ed({ op: 'tee', pieces: [{ run: 'M', kind: 'straight', seg: 0 }], point: [40, 0], side: 'right', angle: 45, type: 'rect_y_branch' });
  check(res.ok && res.made.length === 1, `AI tee: a Y on M (${res.made})`);
  res = await ed({ op: 'elbow', pieces: [{ run: res.made[0], kind: 'line' }], which: 'end', value: -90 });
  check(res.ok, 'AI elbow on its open end');
  res = await ed({ op: 'end', pieces: [{ run: 'R', kind: 'line' }], which: 'end', type: 'drop' });
  check(res.ok && (await run('R')).end.k === 'drop', 'AI end: R drops');
  res = await ed({ op: 'flex', pieces: [{ terminal: 'G1', part: 'device' }], to: { run: 'R', point: [-60, 120] } });
  check(res.ok && (await term('G1')).feed?.flex, 'AI flex: G1 on flex off R');
  res = await ed({ op: 'rotate', pieces: [{ run: 'X', kind: 'line' }], angle: -45 });
  check(res.ok, `AI rotate (${res.why || ''})`);
  res = await ed({ op: 'duct', points: [[160, -20], [160, -120]], size: '10x8', system: 'SA', from: { run: 'M', point: [160, 0] } });
  check(res.ok && res.made.length === 1, `AI duct: from a point near M (${JSON.stringify(res)})`);
  res = await ed({ op: 'rotate', pieces: [{ run: 'X', kind: 'line' }], angle: 0 });
  check(res.ok === false, `AI rotate refuses no turn at all (${res.why})`);

  // ---------------------------------------------------------------- a vertical offset's rise and direction (round 137)
  res = await ed({ op: 'duct', points: [[300, 40], [300, 240]], size: '12\u00d8', system: 'SA' });
  check(res.ok && res.made.length === 1, `a round duct drawn for the offset (${JSON.stringify(res)})`);
  const vid = res.made[0];
  res = await ed({ op: 'vert_add', pieces: [{ run: vid, kind: 'straight', seg: 0 }], point: [300, 140] });
  check(res.ok && (await run(vid)).vert?.length === 1 && (await run(vid)).vert[0].rise == null, `AI vert_add: an offset with no rise (${res.why || ''})`);
  await ws((id) => window.jdcad.takeoffWs.mod.setPicks([{ key: `run:${id}`, ref: { run: id, kind: 'line' } }]), vid);
  await wait(400);
  const rowInput = (label) => ws((l) => { const r = [...document.querySelectorAll('#takeoff-props .row, #takeoff-props .sp-row, #takeoff-props label, #takeoff-props div')].find((e) => e.textContent.trim().startsWith(l) && e.querySelector('input, select')); return r ? r.querySelector('input, select') !== null : false; }, label);
  check(await rowInput('Offset rise') && await rowInput('Offset direction'), 'PROPERTIES has the Offset rise and Offset direction rows');
  const u1 = await undoLen();
  await page.evaluate(() => {
    const r = [...document.querySelectorAll('#takeoff-props div, #takeoff-props label')].find((e) => e.textContent.trim().startsWith('Offset rise') && e.querySelector('input'));
    const i = r.querySelector('input');
    i.focus(); i.value = '1\'-6"'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true }));
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); i.blur();
  });
  await wait(500);
  check((await run(vid)).vert[0].rise === 18, `typing 1'-6" in Offset rise sets 18 in (${(await run(vid)).vert?.[0]?.rise})`);
  check(await undoLen() === u1 + 1, `one undo step (${await undoTop()})`);
  check(!(await call('takeoff', { action: 'problems' })).result?.problems?.some?.((p) => String(p.key).startsWith('vertrise:')), 'the check warning is gone once a rise is set');
  await ws(() => window.jdcad.undo());
  check((await run(vid)).vert[0].rise == null, 'Undo puts the rise back to check');
  res = await ed({ op: 'vert_rise', pieces: [{ run: vid, kind: 'line' }], value: 12, direction: 'up' });
  check(res.ok && (await run(vid)).vert[0].dir === 'up', 'AI vert_rise: 12 in, up');
  res = await ed({ op: 'vert_remove', pieces: [{ run: vid, kind: 'line' }] });
  check(res.ok && !(await run(vid)).vert, 'AI vert_remove');

  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack}`);
  process.exitCode = 1;
} finally {
  await h.close();
}
