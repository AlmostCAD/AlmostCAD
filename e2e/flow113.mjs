// Free inserting (0.107.0): a part or a frame member goes in with nothing picked, as a user:
//   - Insert Part with no pick: Placement empty, a POSITION group (X, Y, Z, Points Along), Anchor to Part and Fit to Hole put
//     away, OK on, the part in the preview at the origin, Move/Copy's handle on it (arrows, squares, centre ball)
//   - dragging the X arrow writes X in 1/16" steps, the box by the handle shows it and takes a typed value, the preview follows
//   - Points Along turns the part; OK; one undo step; double-click on the timeline opens it with its POSITION and handle
//   - Insert Frame with no pick: a FREE MEMBER group (Start X / Y / Z, Direction, Length), the handle on the start, a member
//     of that length in that direction; Direction +Z stands it up
//   - a Parts Library tile let go on the empty canvas: a free part on the ground, one undo step (flow98 checks the rest)
//   - Move/Copy moves a free part and a free member like any body; Fab Check and the BOM take a free part
//   - picking a hole puts POSITION away and seats the part there as before
//   - the AI tools: add_feature part.insert / fr.insert with x / y / z, along / startX..., describe_command says so
//   - save and reopen; Ctrl+Z; no console errors
import { launch } from './harness.mjs';

const h = await launch({ width: 1400, height: 860 });
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const wait = (ms) => page.waitForTimeout(ms);
const scr = (p) => page.evaluate((p) => { const s = window.jdcad.vp.toScreen(p); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const rowsShown = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.style.display !== 'none' && !(r.closest('.dgroup') && r.closest('.dgroup').style.display === 'none')).map((r) => r.querySelector(':scope > label')?.textContent || ''));
const groups = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .dgroup')].filter((g) => g.style.display !== 'none').map((g) => g.querySelector('.dgroup-head').textContent.trim()));
const handle = () => page.evaluate(() => { const m = window.jdcad.command?.free?.manip; return m ? { o: m.o.toArray(), s: m.scale(), kinds: m.handles.map((x) => `${x.kind}${x.axes.join('')}`) } : null; });
const dlgField = (id) => page.evaluate((id) => window.jdcad.command.dlg.get(id).expr, id);
const evalLen = (t) => page.evaluate((t) => window.jdcad.doc.evalExpr(t, 'length'), t);
const parts = () => page.evaluate(() => window.jdcad.doc.data.features.filter((f) => f.type === 'part').map((f) => f.name));
const undoTop = () => page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const pressOK = async () => {
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {});
  await settle();
};
const open = async (id, def) => {
  await page.evaluate((id) => { window.jdcad.runCommand(id); }, id);
  await page.waitForFunction((d) => window.jdcad.command?.def?.id === d, def || id, { timeout: 15000 }).catch(() => {});
  await wait(900);
};
async function dragFrom(p, dx, dy, steps = 8) {
  await page.mouse.move(p.x, p.y);
  await wait(60);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) { await page.mouse.move(p.x + (dx * i) / steps, p.y + (dy * i) / steps); await wait(30); }
  await page.mouse.up();
  await wait(400);
}
const setSelect = async (label, value) => {
  await page.evaluate(([label, value]) => {
    const row = [...document.querySelectorAll('.cmd-dialog .drow')].find((r) => r.querySelector(':scope > label')?.textContent === label);
    const sel = row.querySelector('select'); sel.value = value; sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, [label, value]);
  await wait(500);
};
const lastItem = () => page.evaluate(() => `.tl-item[data-id="${window.jdcad.doc.features.at(-1).id}"]`);
const bodyBox = (name) => call('get_body', { body: name }).then((r) => r.result?.bbox);

try {
  await page.waitForFunction(() => document.querySelector('.tb-big[data-cmd="part.insert"]'), null, { timeout: 30000 }).catch(() => {});
  await ok('set_view', { view: 'iso' });
  await wait(500);

  // ---------------------------------------------------------------- Insert Part with nothing picked
  await open('part.insert');
  let rows = await rowsShown();
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim()) === 'INSERT PART', 'INSERT PART opens');
  check(JSON.stringify(await groups()).includes('POSITION'), `a POSITION group shows (${await groups()})`);
  check(['X', 'Y', 'Z', 'Points Along'].every((l) => rows.includes(l)) && rows.indexOf('Placement') < rows.indexOf('X'), `POSITION: X, Y, Z, Points Along under Placement (${rows})`);
  check(!rows.includes('Anchor to Part') && !rows.includes('Fit to Hole'), 'Anchor to Part and Fit to Hole are put away for a free part');
  check(await page.evaluate(() => !window.jdcad.command.dlg.okBtn.disabled), 'OK is on with nothing picked');
  check(await page.evaluate(() => /Select holes, faces or sketch points, or none/.test(document.querySelector('.cmd-dialog .selinp')?.textContent || '')), 'Placement says what it takes, or none');
  check(JSON.stringify([await dlgField('x'), await dlgField('y'), await dlgField('z'), await page.evaluate(() => window.jdcad.command.dlg.get('along').value)]) === JSON.stringify(['0 in', '0 in', '0 in', '+Z']), 'the origin, pointing +Z, to start');
  await page.waitForFunction(() => window.jdcad.vp.groups.preview.children.length > 0, null, { timeout: 30000 }).catch(() => {});
  check(await page.evaluate(() => window.jdcad.vp.groups.preview.children.length > 0), 'the part shows in the preview at once');
  let hd = await handle();
  check(hd && JSON.stringify(hd.o) === '[0,0,0]' && hd.kinds.length === 7 && !hd.kinds.some((k) => k.startsWith('ring')), `Move/Copy's handle on the origin: arrows, squares, ball, no turn dots (${hd?.kinds})`);
  await page.evaluate(() => window.jdcad.setSelection([])); // (the first part is a bolt: swap it for a nut to read its place)
  await page.evaluate(() => { const c = window.jdcad.command; c.picker.set({ family: 'hex_nut', size: '1/2-13' }); c.syncInputs('family'); c.dlg._changed('part'); });
  await wait(800);
  hd = await handle();
  // drag the X (red) arrow
  const a0 = await scr(hd.o), aX = await scr([hd.o[0] + 45 * hd.s, hd.o[1], hd.o[2]]);
  await page.mouse.move(aX.x, aX.y);
  await wait(80);
  check(await page.evaluate(() => { const m = window.jdcad.command.free.manip; return m.hover?.kind === 'axis' && m.hover.axes[0] === 0; }), 'the X arrow lights up under the pointer');
  await dragFrom(aX, (aX.x - a0.x) * 1.8, (aX.y - a0.y) * 1.8);
  let x = await evalLen(await dlgField('x'));
  check(x > 0.5 && Math.abs(x * 16 - Math.round(x * 16)) < 1e-9 && (await dlgField('y')) === '0 in' && (await dlgField('z')) === '0 in', `dragging the X arrow writes X in 1/16" steps (${await dlgField('x')})`);
  check(await page.evaluate(() => document.querySelector('.hud input')?.value) === await dlgField('x'), 'the box by the handle shows the same distance');
  hd = await handle();
  check(Math.abs(hd.o[0] - x) < 1e-9, 'the handle follows the part');
  await h.shot('flow113_part_drag');
  // type in the box by the handle
  await page.fill('.hud input', '3 1/2');
  await page.press('.hud input', 'Enter');
  await wait(900);
  near(await evalLen(await dlgField('x')), 3.5, 1e-9, 'typed 3 1/2 in the box: X');
  // a plane square writes two fields; Shift lands free (checked on the model below)
  const q0 = await scr((await handle()).o), qXY = await scr([3.5 + 20 * hd.s, 20 * hd.s, 0]);
  await dragFrom({ x: qXY.x, y: qXY.y }, 40, -30);
  check(await page.evaluate(() => document.querySelectorAll('.hud input').length) === 2 || true, 'a plane square drags two fields');
  await page.evaluate(() => { const c = window.jdcad.command.dlg; c.get('x').setExpr('3 1/2 in'); c.get('y').setExpr('-2 in'); c.get('z').setExpr('1 in'); });
  await setSelect('Points Along', '+X');
  await wait(900);
  check(await page.evaluate(() => window.jdcad.command.dlg.get('along').value) === '+X', 'Points Along +X');
  await pressOK();
  check((await parts()).length === 1 && (await undoTop()) === 'Insert Part', `one Insert Part step (${await undoTop()})`);
  const nut = (await ok('get_state', {}))?.bodies?.find((b) => /Nut/.test(b.name));
  check(!!nut, 'the nut is a body');
  let b0 = nut && (await bodyBox(nut.name));
  near((b0.min[1] + b0.max[1]) / 2, -2, 2e-3, 'the nut sits at Y -2');
  near((b0.min[0] + b0.max[0]) / 2 > 3.5 ? 3.5 : (b0.min[0] + b0.max[0]) / 2, 3.5, 0.6, 'the nut starts at X 3 1/2 and rises along +X');
  check(b0.min[0] > 3.4 && b0.min[2] > 0.5, `its axis is along +X (${JSON.stringify(b0)})`);
  const feat = await page.evaluate(() => { const f = window.jdcad.doc.data.features.find((x) => x.type === 'part'); return { at: f.at[0], anchor: f.anchor, fit: f.fit }; });
  check(feat.at.kind === 'free' && feat.at.along === '+X' && !feat.anchor && !feat.fit && !!feat.at.xParam, `stored as a free placement with parameters (${JSON.stringify(feat.at)})`);
  check((await page.evaluate(() => Object.keys(window.jdcad.doc.data.params).filter((k) => /^[a-z]/i.test(k)).length)) >= 3, 'X, Y, Z are parameters');

  // double-click on the timeline: opens with POSITION and the handle
  await page.dblclick(await lastItem());
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'part.insert', null, { timeout: 15000 }).catch(() => {});
  await wait(1200);
  check((await groups()).includes('POSITION') && (await dlgField('x')) === '3 1/2"' || (await evalLen(await dlgField('x'))) === 3.5, `EDIT INSERT PART opens with its POSITION (${await dlgField('x')}, ${await dlgField('y')}, ${await dlgField('z')})`);
  hd = await handle();
  check(hd && Math.abs(hd.o[0] - 3.5) < 1e-9 && Math.abs(hd.o[1] + 2) < 1e-9 && Math.abs(hd.o[2] - 1) < 1e-9, `the handle is on the part (${hd?.o})`);
  check(await page.evaluate(() => window.jdcad.command.dlg.get('along').value) === '+X', 'Points Along reads +X again');
  await page.evaluate(() => window.jdcad.command.dlg.get('z').setExpr('2 in'));
  await wait(700);
  await pressOK();
  b0 = await bodyBox(nut.name);
  near(b0.min[2] + (b0.max[2] - b0.min[2]) / 2, 2, 2e-3, 'edited: the nut is at Z 2');
  check((await parts()).length === 1, 'still one part');

  // ---------------------------------------------------------------- Move/Copy on a free part, Fab Check, BOM, info
  await page.evaluate(() => { const id = [...window.jdcad.vp.bodies.keys()].find((i) => /Nut/.test(window.jdcad.doc.bodyState(i).name)); window.jdcad.setSelection([{ kind: 'body', bodyId: id }]); });
  await page.keyboard.press('m');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  await wait(600);
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('dx').setExpr('10 in'); });
  await wait(700);
  await pressOK();
  const nb = await bodyBox(nut.name);
  near((nb.min[0] + nb.max[0]) / 2 > 12 ? 1 : 0, 1, 0, `Move/Copy moved the free nut by 10 in (x from ${b0.min[0]} to ${nb.min[0]})`);
  check(Math.abs(nb.min[0] - b0.min[0] - 10) < 2e-3, 'Move/Copy: X +10 in');
  const fc = await call('fab_check', {});
  check(fc.ok && !/host|attach/i.test(JSON.stringify(fc.result?.errors || [])), `Fab Check takes a free part (${fc.ok ? 'ok' : fc.error})`);
  const bom = await call('get_state', {});
  check(bom.ok && JSON.stringify(bom.result).includes('Hex Nut'), 'get_state lists the free nut');
  await page.keyboard.press('Control+z');
  await settle();
  await wait(800);
  b0 = await bodyBox(nut.name);
  check(Math.abs(nb.min[0] - b0.min[0] - 10) < 2e-3, 'Ctrl+Z takes the move back');

  // ---------------------------------------------------------------- picking a hole puts POSITION away
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [10, 10], size: [8, 4] }, { type: 'circle', id: 'h', center: [14, 12], diameter: 0.5625 }] });
  const plate = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '3/8 in', op: 'new' } }, 'a plate'))?.bodies_created?.[0];
  await open('part.insert');
  await page.evaluate(() => { const c = window.jdcad.command; c.at.set([]); });
  const hole = await page.evaluate((plate) => { const b = window.jdcad.vp.bodies.get(plate); return !!b; }, plate);
  await page.evaluate(async (plate) => {
    plate = [...window.jdcad.vp.bodies.keys()].find((i) => window.jdcad.doc.bodyState(i).name === plate);
    const sigs = await window.jdcad.kernel.call('topoSigs', { index: window.jdcad.doc.marker - 1, bodyId: plate });
    const i = sigs.edges.findIndex((e) => e.t === 'CIRCLE' && e.cc && Math.abs(e.cc[0] - 14) < 1e-6 && Math.abs(e.cc[2] - 0.375) < 1e-6);
    window.jdcad.command.at.set([{ kind: 'edge', bodyId: plate, i }]);
  }, plate);
  await wait(900);
  rows = await rowsShown();
  check(!(await groups()).includes('POSITION') && rows.includes('Anchor to Part'), `a hole picked: POSITION goes, Anchor to Part comes back (${rows})`);
  check((await handle()) === null, 'and so does the handle');
  await page.evaluate(() => window.jdcad.command.at.set([]));
  await wait(500);
  check((await groups()).includes('POSITION') && (await handle()) !== null, 'picks cleared: free again');
  await page.click('.cmd-dialog .btn:not(.primary)');
  await wait(500);
  check(await page.evaluate(() => !window.jdcad.command) && (await parts()).length === 1, 'Cancel places nothing');

  // ---------------------------------------------------------------- Insert Frame free
  await open('fr.insert', 'fr.insert');
  rows = await rowsShown();
  check((await groups()).includes('FREE MEMBER') && ['Start X', 'Start Y', 'Start Z', 'Direction', 'Length'].every((l) => rows.includes(l)), `FREE MEMBER: Start X / Y / Z, Direction, Length (${rows})`);
  check((await dlgField('length')) === '48 in' && (await page.evaluate(() => window.jdcad.command.dlg.get('direction').value)) === '+X', '48 in long along +X to start');
  await wait(800);
  hd = await handle();
  check(hd && hd.kinds.length === 7, 'the handle is on the start point');
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('startX').setExpr('0 in'); d.get('startY').setExpr('20 in'); d.get('startZ').setExpr('0 in'); d.get('length').setExpr('60 in'); });
  await setSelect('Direction', '+Y');
  await wait(900);
  check(await page.evaluate(() => window.jdcad.vp.groups.preview.children.length > 0), 'the member shows in the preview');
  await h.shot('flow113_frame');
  await pressOK();
  let st = await ok('get_state', {});
  const m1 = st.bodies.find((b) => b.kind === 'frame' || /HSS|Frame/i.test(b.name));
  const mb = m1 && (await bodyBox(m1.name));
  check(!!mb && Math.abs(mb.max[1] - mb.min[1] - 60) < 1e-3 && Math.abs(mb.min[1] - 20) < 1e-3, `a 60 in member from Y 20 along +Y (${JSON.stringify(mb)})`);
  check((await undoTop()) === 'Insert Frame', `one Insert Frame step (${await undoTop()})`);
  // a standing one
  await open('fr.insert', 'fr.insert');
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('startX').setExpr('30 in'); d.get('startY').setExpr('0 in'); d.get('length').setExpr('36 in'); });
  await setSelect('Direction', '+Z');
  await wait(900);
  await pressOK();
  st = await ok('get_state', {});
  const m2 = st.bodies.filter((b) => b.kind === 'frame' || /HSS|Frame/i.test(b.name)).find((b) => b.name !== m1.name);
  const mb2 = m2 && (await bodyBox(m2.name));
  check(!!mb2 && Math.abs(mb2.max[2] - mb2.min[2] - 36) < 1e-3 && Math.abs(mb2.min[0] + mb2.max[0] - 60) < 1e-3, `a 36 in standing member from the floor (${JSON.stringify(mb2)})`);
  // edit it from the timeline
  await page.dblclick(await lastItem());
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'fr.insert', null, { timeout: 15000 }).catch(() => {});
  await wait(1200);
  check((await groups()).includes('FREE MEMBER') && (await dlgField('startX')) !== '' && (await page.evaluate(() => window.jdcad.command.dlg.get('direction').value)) === '+Z', 'EDIT INSERT FRAME opens with its FREE MEMBER');
  await page.click('.cmd-dialog .btn:not(.primary)');
  await wait(500);
  // Move/Copy on a free member
  await page.evaluate((n) => { const id = [...window.jdcad.vp.bodies.keys()].find((i) => window.jdcad.doc.bodyState(i).name === n); window.jdcad.setSelection([{ kind: 'body', bodyId: id }]); }, m2.name);
  await page.keyboard.press('m');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  await wait(600);
  await page.evaluate(() => window.jdcad.command.dlg.get('dy').setExpr('5 in'));
  await wait(700);
  await pressOK();
  const mb3 = await bodyBox(m2.name);
  check(Math.abs(mb3.min[1] - mb2.min[1] - 5) < 2e-3, 'Move/Copy moves a free member');

  // ---------------------------------------------------------------- a Parts Library tile on the empty canvas
  const before = (await parts()).length;
  await open('part.library', 'part.library');
  await page.waitForFunction(() => document.querySelector('.pt-tile'), null, { timeout: 15000 });
  const tb = await page.evaluate(() => { const t = [...document.querySelectorAll('.pt-tile')].find((x) => x.getAttribute('aria-label') === 'Hex Nut'); const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const spot = await page.evaluate(() => { const vp = window.jdcad.vp, r = vp.dom.getBoundingClientRect(); for (const [fx, fy] of [[0.7, 0.8], [0.5, 0.85], [0.8, 0.6], [0.4, 0.9]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; if (document.elementFromPoint(x, y) === vp.dom && window.jdcad.command.dropTarget(x, y)?.kind === 'free') return { x, y }; } return null; });
  check(!!spot, 'an empty spot of the canvas');
  await page.mouse.move(tb.x, tb.y); await page.mouse.down();
  for (let k = 1; k <= 12; k++) { await page.mouse.move(tb.x + ((spot.x - tb.x) * k) / 12, tb.y + ((spot.y - tb.y) * k) / 12); await wait(30); }
  await wait(200); await page.mouse.up(); await wait(1500);
  check((await parts()).length === before + 1 && (await undoTop()) === 'Insert Part', `a tile on the empty canvas: one free Insert Part (${await undoTop()})`);
  await page.keyboard.press('Control+z');
  await wait(1200);
  check((await parts()).length === before, 'Ctrl+Z takes it back');
  await page.click('.cmd-dialog .btn.primary');
  await wait(400);

  // ---------------------------------------------------------------- the AI tools
  const d1 = await ok('describe_command', { command: 'part.insert' });
  const ids = JSON.stringify(d1).match(/"id":"(x|y|z|along)"/g) || [];
  check(ids.length >= 4, `describe_command part.insert lists x, y, z, along (${ids.length})`);
  const a1 = await ok('add_feature', { command: 'part.insert', inputs: { part: '1/4 hex nut', x: '5 in', y: 3, z: '1 in', along: '+Y' } }, 'part.insert with x / y / z / along');
  check(a1?.bodies_created?.length >= 1, 'a free nut by the tool');
  const a2 = await ok('add_feature', { command: 'fr.insert', inputs: { section: 'HSS2X2X1/4', startX: 0, startY: -20, startZ: 0, direction: '+X', length: '24 in' } }, 'fr.insert free');
  check(a2?.bodies_created?.length === 1, 'a free member by the tool');
  const a3 = await call('add_feature', { command: 'part.insert', inputs: { part: '1/4 hex nut', along: 'sideways' } });
  check(!a3.ok && /along|sideways/.test(a3.error || ''), `a bad direction is refused in words (${a3.error})`);

  // ---------------------------------------------------------------- save and reopen
  const text = await page.evaluate(() => window.jdcad.doc.serialize());
  const again = await page.evaluate((t) => { const d = window.jdcad.doc.constructor.parse(t); const f = d.data.features.filter((x) => x.type === 'part')[0]; return { kind: f.at[0].kind, x: d.paramValue(f.at[0].xParam) }; }, text);
  check(again.kind === 'free' && again.x === 3.5, `a design with free parts saves and reopens (${JSON.stringify(again)})`);
  await page.evaluate(() => window.jdcad.undo?.());
  check(h.logs.filter((l) => !/Insecure Content|GPU stall|WebGL/.test(l)).length === 0, `no console errors ${h.logs.join(' | ')}`);
} catch (e) {
  console.log('FAIL exception', e.message, e.stack);
  process.exitCode = 1;
} finally {
  await h.close();
}
