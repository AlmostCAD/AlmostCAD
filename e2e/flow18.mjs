// Move/Copy + anchors (0.8): a recorded workflow by hand — the 30 x 30 x 3 plate, Move/Copy (M),
// drag the Y arrow (1/16" steps), type -2 47/64 in the box by the handle, Set Pivot on a corner, turn with the Z dot,
// OK = exact; edit from the timeline; undo / redo; Translate with Create Copy; Rotate about the Z axis; Point to Point
// corner to corner and onto a hole's center (exact); Point to Position; anchors: Insert Part's bolt rides on its
// plate (the browser mark, the dialog's "Also moves" line, moved together), Anchor To… from the body menu, Release
// Anchor, a loop refused; automation (every type, anchor, get_state rides_on); save + reopen; no console errors.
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
const scr = (p) => page.evaluate((p) => { const s = window.jdcad.vp.toScreen(p); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const idOf = (name) => page.evaluate((n) => [...window.jdcad.vp.bodies.keys()].find((id) => window.jdcad.doc.bodyState(id).name === n), name);
const box = async (name) => (await call('get_body', { body: name })).result?.bbox;
const sameBox = (b, want, tol, label) => check(!!b && want.every((v, k) => Math.abs((k < 3 ? b.min[k] : b.max[k - 3]) - v) <= tol), `${label} ${JSON.stringify(b && [...b.min, ...b.max])} vs ${JSON.stringify(want)}`);
const fields = (ids = ['dx', 'dy', 'dz', 'ax', 'ay', 'az']) => page.evaluate((ids) => { const c = window.jdcad.command; return c ? ids.map((k) => c.dlg.get(k).expr) : null; }, ids);
const rowsShown = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector(':scope > label')?.textContent || '(?)'));
const evalLen = (t) => page.evaluate((t) => window.jdcad.doc.evalExpr(t, 'length'), t);
const pressOK = async () => {
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {});
  await settle();
};
const cancel = async () => {
  await page.click('.cmd-dialog .btn:not(.primary)');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {});
  await settle();
};
const setType = async (value) => {
  const i = ['free', 'translate', 'rotate', 'p2p', 'p2pos'].indexOf(value);
  await page.click(`.cmd-dialog .seg:not(.seg-one) button:nth-child(${i + 1})`);
  await page.waitForTimeout(250);
};
const pickBody = (name) => page.evaluate((n) => { const id = [...window.jdcad.vp.bodies.keys()].find((x) => window.jdcad.doc.bodyState(x).name === n); window.jdcad.setSelection(id ? [{ kind: 'body', bodyId: id }] : []); }, name);
const handle = () => page.evaluate(() => { const m = window.jdcad.command?.manip; return m ? { o: m.o.toArray(), s: m.scale(), kinds: m.handles.map((x) => `${x.kind}${x.axes.join('')}`) } : null; });
/** Press on a handle part and drag the mouse by (dx, dy) pixels in steps. */
async function dragFrom(p, dx, dy, steps = 8) {
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(60);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) { await page.mouse.move(p.x + (dx * i) / steps, p.y + (dy * i) / steps); await page.waitForTimeout(30); }
  await page.mouse.up();
  await page.waitForTimeout(300);
}
const ringDot = (k) => page.evaluate((k) => { const m = window.jdcad.command.manip; const hd = m.handles.find((x) => x.kind === 'ring' && x.axes[0] === k); return hd ? hd.meshes[1].position.toArray() : null; }, k);
const timeline = () => page.evaluate(() => window.jdcad.doc.features.map((f) => f.name));

try {
  // ---------------------------------------------------------------- ribbon
  // the ribbon is drawn a moment after boot on a busy machine (two lanes at once): wait for SOLID's MODIFY group
  await page.waitForFunction(() => [...document.querySelectorAll('.tb-group')].some((g) => g.offsetParent && g.querySelector('.tb-big[data-cmd="presspull"]')), null, { timeout: 30000 }).catch(() => {});
  const groups = await page.evaluate(() => [...document.querySelectorAll('.tb-group')].filter((g) => g.offsetParent).map((g) => ({ label: g.querySelector('.tb-group-label')?.textContent?.trim(), cmds: [...g.querySelectorAll('.tb-big')].map((b) => b.dataset.cmd) })));
  const modify = groups.find((g) => g.cmds.includes('presspull'));
  check(modify && modify.cmds.includes('move'), `SOLID MODIFY shows Move/Copy as a button (${modify?.cmds})`);
  const asm = groups.find((g) => g.cmds.includes('anchor'));
  check(!!asm, `an ASSEMBLE group with Anchor (${JSON.stringify(groups.map((g) => g.cmds))})`);
  check(groups.indexOf(asm) === groups.indexOf(modify) + 1, 'ASSEMBLE right after MODIFY (the ribbon order)');

  // ---------------------------------------------------------------- the recorded plate
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [-30, 0], size: [30, 30] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '3 in', op: 'new' } }, 'plate 30 x 30 x 3');
  await ok('rename', { body: 'Body1', name: 'Plate' });
  await ok('set_view', { view: 'iso' });
  await settle();
  await pickBody('Plate');
  await page.keyboard.press('m');
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() === 'MOVE/COPY'), 'M opens MOVE/COPY with the picked plate');
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Move Object', 'Bodies', 'Move Type', 'Set Pivot', 'X Distance', 'Y Distance', 'Z Distance', 'X Angle', 'Y Angle', 'Z Angle', 'Create Copy']), `Free Move rows (${await rowsShown()})`);
  const types = await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .seg:not(.seg-one) button')].map((b) => `${b.title}${b.classList.contains('on') ? '*' : ''}${b.querySelector('svg') ? '' : '(no icon)'}`));
  check(JSON.stringify(types) === JSON.stringify(['Free Move*', 'Translate', 'Rotate', 'Point to Point', 'Point to Position']), `the five move types as icons, Free Move on (${types})`);
  let hd = await handle();
  check(hd && JSON.stringify(hd.o) === JSON.stringify([-30, 0, 0]), `the handle sits on the plate's lowest corner (${JSON.stringify(hd?.o)})`);
  check(hd && hd.kinds.length === 10, `three arrows, three squares, three turn dots and the ball (${hd?.kinds})`);
  await h.shot('flow18_open');

  // drag the Y (green) arrow: lands on 1/16"
  const a0 = await scr(hd.o), aY = await scr([hd.o[0], hd.o[1] + 45 * hd.s, hd.o[2]]);
  await page.mouse.move(aY.x, aY.y);
  await page.waitForTimeout(80);
  check(await page.evaluate(() => { const m = window.jdcad.command.manip; return m.hover?.kind === 'axis' && m.hover.axes[0] === 1; }), 'the Y arrow lights up under the pointer');
  await dragFrom(aY, (aY.x - a0.x) * 1.7, (aY.y - a0.y) * 1.7);
  let f = await fields();
  const dy = await evalLen(f[1]);
  check(dy > 0.5 && Math.abs(dy * 16 - Math.round(dy * 16)) < 1e-9 && f[0] === '0"' && f[2] === '0"', `dragging the Y arrow writes Y Distance in 1/16" steps (${f})`);
  check(await page.evaluate(() => document.querySelector('.hud input')?.value) === f[1], 'the box by the handle shows the same distance');
  check(await page.evaluate(() => window.jdcad.vp.groups.preview.children.length > 0), 'the plate shows moved (preview)');
  // type the recorded value in the box by the handle
  await page.fill('.hud input', '-2 47/64');
  await page.press('.hud input', 'Enter');
  await page.waitForTimeout(700);
  f = await fields();
  near(await evalLen(f[1]), -2.734375, 1e-9, 'typed -2 47/64 in the box: Y Distance');

  // Set Pivot on the moved plate's corner (0, -2 47/64, 3)
  await page.click('.cmd-dialog .seg-one button');
  check(await page.evaluate(() => /Select a corner, hole, edge or face/.test(document.querySelector('#hint')?.textContent || '') && document.querySelector('.cmd-dialog .seg-one button').classList.contains('on')), 'Set Pivot: the hint says what to click, the button shows ✓');
  const corner = await scr([0, -2.734375, 3]);
  await page.mouse.click(corner.x, corner.y);
  await page.waitForTimeout(400);
  const piv = await page.evaluate(() => window.jdcad.command.P);
  check(JSON.stringify(piv.o.map((v) => Math.round(v * 1e6) / 1e6)) === JSON.stringify([0, 0, 3]), `the pivot goes on that corner (kept where it sits before the move: ${JSON.stringify(piv.o)})`);
  f = await fields();
  near(await evalLen(f[1]), -2.734375, 1e-9, 'setting the pivot leaves the plate where it is');
  hd = await handle();
  check(Math.hypot(hd.o[0], hd.o[1] + 2.734375, hd.o[2] - 3) < 1e-6, `the handle moved to the corner (${hd.o})`);
  await page.click('.cmd-dialog .seg-one button');
  check(await page.evaluate(() => !window.jdcad.command.settingPivot), '✓ ends Set Pivot');

  // turn with the Z (blue) dot, then type 90
  const dot = await ringDot(2), dS = await scr(dot), oS = await scr(hd.o);
  await page.mouse.move(dS.x, dS.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    const t = (Math.PI / 2) * (i / 10), vx = dS.x - oS.x, vy = dS.y - oS.y;
    await page.mouse.move(oS.x + vx * Math.cos(t) - vy * Math.sin(t), oS.y + vx * Math.sin(t) + vy * Math.cos(t));
    await page.waitForTimeout(30);
  }
  await page.mouse.up();
  await page.waitForTimeout(300);
  f = await fields();
  const az = await page.evaluate((t) => window.jdcad.doc.evalExpr(t, 'angle'), f[5]);
  check(Math.abs(az) > 45 && Number.isInteger(az), `the Z dot turns the plate in whole degrees (${f[5]})`);
  await page.fill('.hud input', '90');
  await page.press('.hud input', 'Enter');
  await page.waitForTimeout(700);
  await h.shot('flow18_turned');
  await pressOK();
  sameBox(await box('Plate'), [-30, -32.734375, 0, 0, -2.734375, 3], 1e-6, 'OK: moved -2 47/64 along Y and turned 90 about Z at the corner — exactly');
  check(JSON.stringify(await timeline()) === JSON.stringify(['Sketch1', 'Extrude1', 'Move1']), 'one Move on the timeline');
  const mv1 = await page.evaluate(() => JSON.parse(JSON.stringify(window.jdcad.doc.features.find((x) => x.name === 'Move1'))));
  check(mv1.moveType === 'free' && JSON.stringify(mv1.pivot.o) === JSON.stringify([0, 0, 3]), 'the feature keeps Free Move and its pivot');

  // undo / redo
  await page.keyboard.press('Control+z');
  await settle();
  sameBox(await box('Plate'), [-30, 0, 0, 0, 30, 3], 1e-6, 'undo puts the plate back');
  await page.keyboard.press('Control+y');
  await settle();
  sameBox(await box('Plate'), [-30, -32.734375, 0, 0, -2.734375, 3], 1e-6, 'redo moves it again');

  // edit from the timeline: the same rows and numbers come back
  await page.evaluate(() => window.jdcad.editFeature(window.jdcad.doc.features.find((x) => x.name === 'Move1').id));
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(600);
  f = await fields();
  check(await page.evaluate(() => window.jdcad.command.type.value) === 'free' && Math.abs((await evalLen(f[1])) + 2.734375) < 1e-9 && f[5] === '90', `EDIT MOVE/COPY opens with Free Move and the numbers (${f})`);
  hd = await handle();
  check(Math.hypot(hd.o[0], hd.o[1] + 2.734375, hd.o[2] - 3) < 1e-6, 'the handle is back on the pivot corner');
  await cancel();
  sameBox(await box('Plate'), [-30, -32.734375, 0, 0, -2.734375, 3], 1e-6, 'Cancel changes nothing');

  // ---------------------------------------------------------------- Translate + Create Copy
  await pickBody('Plate');
  await page.evaluate(() => window.jdcad.runCommand('move'));
  await page.waitForTimeout(500);
  await setType('translate');
  // (0.53.0) Translate's Direction (Design XYZ / Component XYZ / Pick Direction)
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Move Object', 'Bodies', 'Move Type', 'Direction', 'X Distance', 'Y Distance', 'Z Distance', 'Create Copy']), `Translate rows (${await rowsShown()})`);
  hd = await handle();
  check(hd && !hd.kinds.some((k) => k.startsWith('ring')), 'Translate: arrows and squares, no turn dots');
  await page.fill('.cmd-dialog .drow:has(> label:text-is("Z Distance")) input', '10');
  await page.check('.cmd-dialog .drow:has(> label:text-is("Create Copy")) input');
  await page.waitForTimeout(600);
  await pressOK();
  const bodies = await page.evaluate(() => [...window.jdcad.vp.bodies.keys()].map((id) => window.jdcad.doc.bodyState(id).name));
  check(bodies.length === 2, `Create Copy: two plates (${bodies})`);
  const copyName = bodies.find((n) => n !== 'Plate');
  sameBox(await box(copyName), [-30, -32.734375, 10, 0, -2.734375, 13], 1e-6, 'the copy 10" up');
  sameBox(await box('Plate'), [-30, -32.734375, 0, 0, -2.734375, 3], 1e-6, 'the original stays');

  // ---------------------------------------------------------------- Rotate about the Z axis
  await pickBody(copyName);
  await page.evaluate(() => window.jdcad.runCommand('move'));
  await page.waitForTimeout(500);
  await setType('rotate');
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Move Object', 'Bodies', 'Move Type', 'Axis', 'Angle', 'Create Copy']), `Rotate rows (${await rowsShown()})`);
  check(await page.evaluate(() => window.jdcad.command.dlg.activeSel?.id === 'axis'), 'with the bodies in, the Axis box is the one picking');
  await page.evaluate(() => window.jdcad.command.axis.set([{ kind: 'axis', ref: { kind: 'origin', name: 'Z' }, key: 'axis:origin:Z' }]));
  await page.waitForTimeout(300);
  hd = await handle();
  check(hd && JSON.stringify(hd.kinds) === JSON.stringify(['ring2']), `Rotate: one turn dot about the axis (${hd?.kinds})`);
  await page.fill('.cmd-dialog .drow:has(> label:text-is("Angle")) input', '180');
  await page.waitForTimeout(600);
  await pressOK();
  sameBox(await box(copyName), [0, 2.734375, 10, 30, 32.734375, 13], 1e-6, 'turned 180 about Z');

  // ---------------------------------------------------------------- Point to Point: corner onto corner, then a hole's center
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [40, 40], size: [6, 6] }, { type: 'circle', id: 'hole', center: [43, 43], diameter: 1 }] });
  const blk = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '2 in', op: 'new' } }, 'a block with a hole'))?.bodies_created?.[0];
  await ok('rename', { body: blk, name: 'Block' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 's', corner: [60, 0], size: [2, 3] }] });
  const sml = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch3' }, d1: '1 in', op: 'new' } }, 'a small block'))?.bodies_created?.[0];
  await ok('rename', { body: sml, name: 'Small' });
  await ok('set_view', { view: 'iso', fit: true });
  await settle();
  await pickBody('Small');
  await page.evaluate(() => window.jdcad.runCommand('move'));
  await page.waitForTimeout(500);
  await setType('p2p');
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Move Object', 'Bodies', 'Move Type', 'Origin Point', 'Target Point', 'Create Copy']), `Point to Point rows (${await rowsShown()})`);
  check(await page.evaluate(() => window.jdcad.command.dlg.activeSel?.id === 'from'), 'Origin Point is picking');
  const sc = await scr([60, 0, 1]);
  await page.mouse.click(sc.x, sc.y);
  await page.waitForTimeout(300);
  const fromItem = await page.evaluate(() => window.jdcad.command.from.items[0]);
  check(fromItem?.kind === 'vertex' && Math.hypot(fromItem.p[0] - 60, fromItem.p[1], fromItem.p[2] - 1) < 1e-4, `a click on the corner picks it (${JSON.stringify(fromItem?.p)})`);
  check(await page.evaluate(() => window.jdcad.command.dlg.activeSel?.id === 'to'), 'then Target Point picks');
  const tc = await scr([46, 46, 2]);
  await page.mouse.click(tc.x, tc.y);
  await page.waitForTimeout(700);
  await pressOK();
  sameBox(await box('Small'), [46, 46, 1, 48, 49, 2], 1e-9, 'Point to Point: the corner lands on the block corner exactly');
  // edit it: onto the hole's center instead (a click on the round edge)
  await page.evaluate(() => window.jdcad.editFeature(window.jdcad.doc.features.find((x) => x.type === 'move' && x.moveType === 'p2p').id));
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'move', null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(600);
  check(await page.evaluate(() => window.jdcad.command.type.value === 'p2p' && window.jdcad.command.to.items.length === 1), 'edit: Point to Point with its two points');
  await page.evaluate(() => window.jdcad.command.to.clear());
  await page.evaluate(() => window.jdcad.command.dlg.activateSelection(window.jdcad.command.to));
  const rim = await scr([43.5, 43, 2]);
  await page.mouse.click(rim.x, rim.y);
  await page.waitForTimeout(300);
  const toItem = await page.evaluate(() => window.jdcad.command.to.items[0]);
  check(toItem?.center && Math.hypot(toItem.p[0] - 43, toItem.p[1] - 43, toItem.p[2] - 2) < 1e-3, `a round edge stands for its center (${JSON.stringify(toItem?.p)})`);
  await page.waitForTimeout(500);
  await pressOK();
  sameBox(await box('Small'), [43, 43, 1, 45, 46, 2], 1e-9, 'onto the hole center exactly');

  // ---------------------------------------------------------------- Point to Position
  await pickBody('Small');
  await page.evaluate(() => window.jdcad.runCommand('move'));
  await page.waitForTimeout(500);
  await setType('p2pos');
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Move Object', 'Bodies', 'Move Type', 'Origin Point', 'X Position', 'Y Position', 'Z Position', 'Create Copy']), `Point to Position rows (${await rowsShown()})`);
  // the near corner (0.9: the taller dialog's corner grip sits over the far one)
  const sc2 = await scr([43, 43, 2]);
  await page.mouse.click(sc2.x, sc2.y);
  await page.waitForTimeout(500);
  const pos = await fields(['px', 'py', 'pz']);
  check(JSON.stringify(await Promise.all(pos.map(evalLen))) === JSON.stringify([43, 43, 2]), `the position starts where the point is (${pos})`);
  check(await page.evaluate(() => window.jdcad.vp.groups.preview.children.length > 0), 'nothing moves until the position changes (the preview sits in place)');
  await page.fill('.cmd-dialog .drow:has(> label:text-is("X Position")) input', '50');
  await page.fill('.cmd-dialog .drow:has(> label:text-is("Z Position")) input', '0');
  await page.waitForTimeout(600);
  await pressOK();
  sameBox(await box('Small'), [50, 43, -1, 52, 46, 0], 1e-9, 'Point to Position: that corner goes to X 50, Z 0');

  // ---------------------------------------------------------------- anchors: Insert Part's bolt rides on its plate
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'q', corner: [0, -20], size: [8, 6] }, { type: 'circle', id: 'h', center: [2, -18], diameter: 0.406 }] });
  const bp = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch4' }, d1: '1/2 in', op: 'new' } }, 'a plate with a hole'))?.bodies_created?.[0];
  await ok('rename', { body: bp, name: 'Base' });
  const bolt = await ok('add_feature', { command: 'part.insert', inputs: { part: '3/8-16 x 1-1/4 hex cap screw', at: { body: 'Base', edge: { near: [2.203, -18, 0.5] } }, nut: 'hex' } }, 'a bolt with a nut in the hole');
  const boltNames = bolt?.bodies_created || [];
  const pf = await page.evaluate(() => JSON.parse(JSON.stringify(window.jdcad.doc.features.find((x) => x.type === 'part'))));
  check(pf.anchor === true, 'Insert Part anchors the stack by default');
  check((await ok('get_state'))?.bodies?.filter((b) => b.rides_on === 'Base').length === boltNames.length, 'get_state: the bolt and nut ride on Base');
  // the browser mark
  await page.evaluate(() => { const b = window.jdcad.browser; b.open.hardware = true; b.open.bodies = true; b.render(); });
  const marks = await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row[data-body]')].filter((r) => r.querySelector('.tstatus[title]')).map((r) => r.querySelector('.tstatus').title));
  check(marks.length === boltNames.length && marks.every((t) => t === 'Rides on Base'), `the browser marks them "Rides on Base" (${marks})`);
  // the Insert Part dialog shows the box
  await page.evaluate(() => window.jdcad.editFeature(window.jdcad.doc.features.find((x) => x.type === 'part').id));
  await page.waitForTimeout(800);
  check(await page.evaluate(() => window.jdcad.command?.dlg.get('anchor')?.value === true && window.jdcad.command.dlg.get('anchor').label === 'Anchor to Part'), 'EDIT INSERT PART shows Anchor to Part, ticked');
  await cancel();
  // move the plate by hand: the bolt comes along, the dialog says so
  await pickBody('Base');
  await page.evaluate(() => window.jdcad.runCommand('move'));
  await page.waitForTimeout(500);
  await setType('translate');
  await page.fill('.cmd-dialog .drow:has(> label:text-is("Z Distance")) input', '5');
  await page.waitForTimeout(600);
  const note = await page.evaluate(() => window.jdcad.command.note.textContent);
  check(note === 'Also moves 2 anchored bodies', `the dialog: "${note}"`);
  await pressOK();
  const nutBox = await box(boltNames.find((n) => /NUT/i.test(n)) || boltNames[1]);
  check(nutBox && nutBox.max[2] > 4.5, `the nut moved up with the plate (top at ${nutBox?.max?.[2]})`);
  // Anchor To… from the body menu: the small block rides on Base
  const smallRow = page.locator('#browser .tree-row[data-body]').filter({ hasText: 'Small' });
  await smallRow.click({ button: 'right' });
  await page.waitForTimeout(200);
  const menu = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item .mi-label')].map((m) => m.textContent.trim()));
  check(menu.includes('Anchor To…') && !menu.includes('Release Anchor'), `the body menu offers Anchor To… (${menu.join(' | ')})`);
  await page.locator('.menu .menu-item', { hasText: 'Anchor To…' }).first().click();
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'anchor', null, { timeout: 10000 }).catch(() => {});
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() === 'ANCHOR' && window.jdcad.command.bodies.items.length === 1 && window.jdcad.command.dlg.activeSel?.id === 'to'), 'ANCHOR opens with the block in Bodies and Anchor To picking');
  await page.evaluate((id) => window.jdcad.command.to.set([{ kind: 'body', bodyId: id }]), await idOf('Base'));
  await page.waitForTimeout(300);
  await pressOK();
  check((await ok('get_state'))?.bodies?.find((b) => b.name === 'Small')?.rides_on === 'Base', 'Small rides on Base');
  check(JSON.stringify((await timeline()).slice(-1)) === JSON.stringify(['Anchor1']), 'an Anchor on the timeline');
  // a loop is refused
  await pickBody('Base');
  await page.evaluate(() => window.jdcad.runCommand('anchor'));
  await page.waitForTimeout(400);
  await page.evaluate((id) => window.jdcad.command.to.set([{ kind: 'body', bodyId: id }]), await idOf('Small'));
  await page.waitForTimeout(800);
  const msg = await page.evaluate(() => window.jdcad.command.dlg.msgEl.textContent);
  check(/release it first/.test(msg), `Base riding on Small is refused: "${msg}"`);
  await cancel();
  // move Base: Small comes along
  const smallBefore = await box('Small');
  await ok('add_feature', { command: 'move', inputs: { bodies: { body: 'Base' }, type: 'translate', dx: '3 in' } }, 'automation: translate Base 3"');
  const smallAfter = await box('Small');
  near(smallAfter.min[0] - smallBefore.min[0], 3, 1e-9, 'Small rode along 3"');
  // Release Anchor from the menu
  await smallRow.click({ button: 'right' });
  await page.waitForTimeout(200);
  await page.locator('.menu .menu-item', { hasText: 'Release Anchor' }).first().click();
  await settle();
  check(!(await ok('get_state'))?.bodies?.find((b) => b.name === 'Small')?.rides_on, 'Release Anchor: Small rides on nothing');
  check((await timeline()).slice(-1)[0] === 'ReleaseAnchor1', 'a ReleaseAnchor on the timeline');
  await ok('add_feature', { command: 'move', inputs: { bodies: { body: 'Base' }, type: 'translate', dx: '-3 in' } }, 'Base back');
  near((await box('Small')).min[0], smallAfter.min[0], 1e-9, 'released: Small stays when Base moves');

  // ---------------------------------------------------------------- automation: every type
  await ok('add_feature', { command: 'move', inputs: { bodies: { body: 'Block' }, type: 'free', pivot: [40, 40, 0], az: 90 } }, 'free move with a pivot');
  sameBox(await box('Block'), [34, 40, 0, 40, 46, 2], 1e-9, 'Block turned 90 about Z at its corner');
  await ok('add_feature', { command: 'move', inputs: { bodies: { body: 'Block' }, type: 'p2p', from: { body: 'Block', vertex: { near: [40, 40, 0] } }, to: { point: [100, 100, 0] } } }, 'point to point to a model point');
  sameBox(await box('Block'), [94, 100, 0, 100, 106, 2], 1e-9, 'Block corner at (100, 100, 0)');
  const d = await ok('describe_command', { command: 'move' });
  check(d && JSON.stringify(d.inputs?.find((i) => i.id === 'type')?.options?.map((o) => o.value)) === JSON.stringify(['free', 'translate', 'rotate', 'p2p', 'p2pos']), 'describe_command lists the five types');

  // ---------------------------------------------------------------- save + reopen
  const saved = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await settle();
  await page.waitForTimeout(300);
  sameBox(await box('Plate'), [-30, -32.734375, 0, 0, -2.734375, 3], 1e-6, 'after reopening: the plate where Move1 put it');
  check((await ok('get_state'))?.bodies?.filter((b) => b.rides_on === 'Base').length === boltNames.length, 'after reopening: the bolt still rides on Base');

  check(h.logs.length === 0, `no console errors or warnings${h.logs.length ? `: ${h.logs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow crashed: ${e.stack}`);
}
await h.close();
