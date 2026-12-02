// Joints (#87, ASSEMBLE > Joint), by hand: a Base plate, a Link bar and a Cap block, each a component.
// ASSEMBLE has Joint (J), As-Built Joint and Drive Joints; Joint's dialog (COMPONENT 1 / 2 snaps, ALIGNMENT, MOTION,
// JOINT MOTION LIMITS); the snap a click would take is marked under the pointer; the Link's top face onto the Base's:
// the preview puts it there face to face; Revolute, Rotation 30, limits -45 / 45, Animate; OK: Rev1 in the timeline,
// a parameter Rev1, the Link turned 30 about the Base's centre; the Sliders panel's JOINTS row (typed 90 stops at 45);
// the Link dragged in the canvas turns about its joint in whole degrees; Drive Joints; editing Rev1 brings everything
// back; As-Built Joint (the Cap onto the Link where it stands) and the Cap follows when Rev1 turns; a joint in a loop
// is refused; undo; no console errors.
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

const h = await launch({ width: 1400, height: 860 });
const { page, check, near } = h;
const S = steps(page);
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const rows = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.offsetParent !== null).map((r) => r.querySelector(':scope > label')?.textContent || '').filter(Boolean));
const boxText = (id) => page.evaluate((id) => window.jdcad.command?.dlg.get(id)?.el.querySelector('.si-text')?.textContent || '', id);
const msg = () => page.evaluate(() => { const m = window.jdcad.command?.dlg?.msgEl; return m && m.style.display !== 'none' ? m.textContent : ''; });
const field = (label) => page.locator(`.cmd-dialog .drow:has(> label[title="${label}"]):visible input`).first();
const setVis = async (label, text) => {
  const inp = field(label);
  await inp.click({ clickCount: 3 });
  await page.keyboard.press('Control+A');
  await inp.type(text);
  await page.waitForTimeout(600);
};
const select = async (label, value) => { await page.selectOption(`.cmd-dialog .drow:has(> label[title="${label}"]) select`, value); await page.waitForTimeout(400); };
const bbox = async (name) => (await call('get_body', { body: name })).result?.bbox;
const centre = (b) => [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2);
const param = (n) => page.evaluate((n) => window.jdcad.doc.paramValue(n), n);
const pressOK = async () => {
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {});
  await settle();
};
const waitSnap = (box) => page.waitForFunction((b) => !!window.jdcad.command?.[b]?.items[0]?.snap, box, { timeout: 15000 }).catch(() => {});
const rot = (p, c, deg) => { const a = (deg * Math.PI) / 180, x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)]; };

try {
  // ---------------------------------------------------------------- the parts, each its own component
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [0, 0], size: [12, 8] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } }, 'the base plate');
  await ok('rename', { body: 'Body1', name: 'Base' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'l', corner: [-10, 0], size: [6, 1] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '1/2 in', op: 'new' } }, 'the link bar');
  await ok('rename', { body: 'Body2', name: 'Link' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'c', corner: [-12, 4], size: [1, 1] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch3' }, d1: '1 in', op: 'new' } }, 'the cap block');
  await ok('rename', { body: 'Body3', name: 'Cap' });
  await ok('component', { action: 'from_bodies', bodies: ['Base', 'Link', 'Cap'] }, 'each part its own component');
  await ok('set_view', { view: 'iso' });
  await settle();

  // ---------------------------------------------------------------- ASSEMBLE
  const asm = await page.evaluate(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.querySelector('.tb-group-label')?.textContent.trim().startsWith('ASSEMBLE')); return g ? [...g.querySelectorAll('.tb-big')].map((b) => b.dataset.cmd) : null; });
  check(JSON.stringify(asm) === JSON.stringify(['component.new', 'joint', 'anchor']), `ASSEMBLE: New Component, Joint, Anchor (${asm})`);
  const lbl = await page.evaluate(() => { const l = [...document.querySelectorAll('.tb-group-label')].find((e) => e.textContent.startsWith('ASSEMBLE')); const r = l.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(lbl.x, lbl.y);
  await page.waitForTimeout(300);
  const menu = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map((m) => m.querySelector('.mi-label')?.textContent.trim()));
  check(['Joint', 'As-Built Joint', 'Drive Joints'].every((x) => menu.includes(x)), `the ASSEMBLE menu has Joint, As-Built Joint and Drive Joints (${menu.join(', ')})`);
  await page.keyboard.press('Escape');

  // ---------------------------------------------------------------- J: the JOINT dialog
  const cv = await page.evaluate(() => { const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + 60, y: r.top + 60 }; });
  await page.mouse.click(cv.x, cv.y);
  await page.keyboard.press('j');
  await page.waitForFunction(() => window.jdcad.command?.id === 'joint', null, { timeout: 10000 }).catch(() => {});
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim()) === 'JOINT', 'J opens JOINT');
  let r = await rows();
  check(JSON.stringify(r) === JSON.stringify(['Snap', 'Snap', 'Angle', 'Offset X', 'Offset Y', 'Offset Z', 'Flip', 'Type']), `Rigid's rows (${r.join(', ')})`);
  const groups = await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .dgroup')].filter((g) => g.style.display !== 'none').map((g) => g.querySelector('.dgroup-head').textContent.trim()));
  check(JSON.stringify(groups) === JSON.stringify(['COMPONENT 1', 'COMPONENT 2', 'ALIGNMENT', 'MOTION']), `its groups (${groups.join(', ')})`);

  // the snap a click would take, marked under the pointer
  const linkTop = [-7, 0.5, 0.5], baseTop = [6, 4, 0.5];
  const scr = (p) => page.evaluate((p) => { const s = window.jdcad.vp.toScreen(p); const rc = window.jdcad.vp.dom.getBoundingClientRect(); return { x: rc.left + s.x, y: rc.top + s.y }; }, p);
  const lt = await scr(linkTop);
  await page.mouse.move(lt.x + 4, lt.y + 2); await page.waitForTimeout(150);
  await page.mouse.move(lt.x, lt.y);
  await page.waitForFunction(() => window.jdcad.command?._markers?.hover?.length === 3, null, { timeout: 10000 }).catch(() => {});
  check(await page.evaluate(() => window.jdcad.command?._markers?.hover?.length === 3), 'a red / green / blue mark shows the snap under the pointer');
  await S.click(linkTop);
  await waitSnap('o1');
  check(await boxText('o1') === 'Centre of a face · Link:1', `component 1: the centre of the Link's top (${await boxText('o1')})`);
  check(await page.evaluate(() => window.jdcad.command.dlg.activeSel?.id) === 'o2', 'the second snap box takes the next pick');
  await S.click(baseTop);
  await waitSnap('o2');
  check(await boxText('o2') === 'Centre of a face · Base:1', `component 2: the centre of the Base's top (${await boxText('o2')})`);
  await page.waitForTimeout(1500);
  check(await page.evaluate(() => window.jdcad.vp.groups.preview.children.length > 0) && !(await msg()), `the preview puts the Link on the Base (${await msg()})`);

  // Revolute, 30 degrees, limits
  await select('Type', 'revolute');
  r = await rows();
  check(JSON.stringify(r.slice(7)) === JSON.stringify(['Type', 'Rotate', 'Rotation', 'Limits', 'Rest']), `Revolute: Rotate, then JOINT MOTION LIMITS (${r.slice(7).join(', ')})`);
  check(await page.evaluate(() => window.jdcad.command.animBtn.parentElement.style.display !== 'none'), 'Animate shows for a joint that moves');
  await setVis('Rotation', '30');
  await page.locator('.cmd-dialog .drow:has(> label[title="Limits"]):visible input[type=checkbox]').first().click();
  await page.waitForTimeout(300);
  r = await rows();
  check(JSON.stringify(r.slice(9)) === JSON.stringify(['Rotation', 'Limits', 'Minimum', 'Maximum', 'Rest']), `Limits on: Minimum and Maximum (${r.slice(9).join(', ')})`);
  await setVis('Minimum', '-45');
  await setVis('Maximum', '45');
  await page.click('.cmd-dialog button:has-text("Animate")');
  await page.waitForTimeout(1200);
  check(await page.evaluate(() => !!window.jdcad.command.anim), 'Animate runs the motion in the preview');
  await page.click('.cmd-dialog button:has-text("Animate")');
  await page.waitForTimeout(600);
  check(await page.evaluate(() => !window.jdcad.command.anim), 'and stops on a second click');
  await h.shot('flow65_joint_dialog');
  await pressOK();
  const feats = await page.evaluate(() => window.jdcad.doc.features.map((f) => f.name));
  check(feats[feats.length - 1] === 'Rev1', `OK: Rev1 in the timeline (${feats.slice(-2).join(', ')})`);
  const rev1 = await page.evaluate(() => { const d = window.jdcad.doc, p = d.param('Rev1'); return p && { kind: p.kind, v: d.paramValue('Rev1'), owner: d.feature(p.owner)?.name }; });
  check(rev1?.kind === 'angle' && Math.abs(rev1.v - 30) < 1e-9 && rev1.owner === 'Rev1', `a parameter Rev1 (30 degrees, the joint's own) (${JSON.stringify(rev1)})`);
  // the Link: turned over onto the Base's top, its middle on the Base's middle, turned 30 degrees
  let b = await bbox('Link');
  const hx = 3 * Math.cos(Math.PI / 6) + 0.5 * Math.sin(Math.PI / 6), hy = 3 * Math.sin(Math.PI / 6) + 0.5 * Math.cos(Math.PI / 6);
  const want30 = [6 - hx, 4 - hy, 0.5, 6 + hx, 4 + hy, 1];
  check(!!b && want30.every((v, k) => Math.abs((k < 3 ? b.min[k] : b.max[k - 3]) - v) < 1e-3), `the Link sits on the Base, turned 30 degrees about its middle (${b && JSON.stringify([...b.min, ...b.max].map((v) => +v.toFixed(3)))})`);

  // ---------------------------------------------------------------- the Sliders panel
  await page.evaluate(() => window.jdcad.sliders.setOpen(true));
  await page.waitForTimeout(500);
  const heads = await page.evaluate(() => [...document.querySelectorAll('#sliders .dgroup-head')].map((e) => e.textContent.trim()));
  check(heads.includes('JOINTS') && !heads.includes('MACHINE AXES'), `the Sliders panel has JOINTS (${heads.join(', ')})`);
  check(await page.evaluate(() => !!document.querySelector('#sliders .sl-row[data-axis="Rev1"]')), 'a Rev1 row');
  await h.shot('flow65_sliders');
  await page.fill('#sliders .sl-row[data-axis="Rev1"] .inp', '90');
  await page.press('#sliders .sl-row[data-axis="Rev1"] .inp', 'Enter');
  await page.waitForTimeout(1600); await settle();
  near(await param('Rev1'), 45, 1e-9, 'typed 90: it stops at its 45 degree limit');
  await page.evaluate(() => window.jdcad.sliders.setOpen(false));

  // ---------------------------------------------------------------- the Link dragged in the canvas turns about its joint
  const at = (deg) => [6 + 2.4 * Math.cos((deg * Math.PI) / 180), 4 + 2.4 * Math.sin((deg * Math.PI) / 180), 1];
  const g0 = await scr(at(45));
  await page.mouse.move(g0.x, g0.y); await page.waitForTimeout(150);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { const q = await scr(at(45 - (30 * i) / 10)); await page.mouse.move(q.x, q.y); await page.waitForTimeout(60); }
  await page.mouse.up(); await page.waitForTimeout(600); await settle();
  const v1 = await param('Rev1');
  check(Number.isInteger(Math.round(v1 * 1e9) / 1e9) && Math.abs(v1 - 15) <= 4, `dragging the Link turns Rev1 in whole degrees (${v1})`);

  // ---------------------------------------------------------------- Drive Joints
  await S.run('joint.drive');
  await page.waitForSelector('.cmd-dialog');
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim()) === 'DRIVE JOINTS', 'Drive Joints opens');
  r = await rows();
  check(JSON.stringify(r) === JSON.stringify(['Joint', 'Rotation']), `its rows: the joint and its rotation (${r.join(', ')})`);
  await setVis('Rotation', '-20');
  await pressOK();
  await page.waitForTimeout(1200); await settle();
  near(await param('Rev1'), -20, 1e-9, 'OK: Rev1 goes to -20');

  // ---------------------------------------------------------------- editing Rev1
  await page.evaluate(() => { const a = window.jdcad; a.editFeature(a.doc.features.find((f) => f.name === 'Rev1').id); });
  await page.waitForFunction(() => window.jdcad.command?.id === 'joint', null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1500);
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim()) === 'EDIT JOINT', 'Edit: EDIT JOINT');
  check(await boxText('o1') === 'Centre of a face · Link:1' && await boxText('o2') === 'Centre of a face · Base:1', `the snaps come back (${await boxText('o1')} / ${await boxText('o2')})`);
  const ed = await page.evaluate(() => { const c = window.jdcad.command; return { type: c.type.value, rot: c.slots[0].posA.expr, lim: c.slots[0].lim.value, min: c.slots[0].minA.expr, max: c.slots[0].maxA.expr }; });
  check(ed.type === 'revolute' && ed.rot === '-20 deg' && ed.lim && ed.min === '-45' && ed.max === '45', `and the motion, its place and limits (${JSON.stringify(ed)})`);
  await select('Type', 'slider');
  r = await rows();
  check(r.includes('Slide') && r.includes('Distance') && !r.includes('Rotation'), `Slider shows its Slide and Distance (${r.slice(7).join(', ')})`);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {});
  await settle();
  check(await page.evaluate(() => window.jdcad.doc.features.find((f) => f.name === 'Rev1')?.motion) === 'revolute', 'Esc: Rev1 stays a revolute joint');

  // ---------------------------------------------------------------- As-Built Joint: the Cap rides on the Link where it stands
  const cap0 = centre(await bbox('Cap'));
  await S.run('joint.asbuilt');
  await page.waitForFunction(() => window.jdcad.command?.id === 'joint.asbuilt', null, { timeout: 10000 }).catch(() => {});
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim()) === 'AS-BUILT JOINT', 'As-Built Joint opens');
  r = await rows();
  check(JSON.stringify(r) === JSON.stringify(['Components', 'Snap', 'Type']), `its rows (${r.join(', ')})`);
  await S.click([-11.5, 4.5, 1]);
  const linkNow = rot([7, 4], [6, 4], -20);
  await S.click([linkNow[0], linkNow[1], 1]);
  check(await boxText('comps') === 'Cap:1 · Link:1', `the two components (${await boxText('comps')})`);
  await page.locator('.cmd-dialog .drow:has(> label[title="Snap"]) .selinp').first().click();
  await S.click([-11.5, 4.5, 1]);
  await waitSnap('o2');
  check(await boxText('o2') === 'Centre of a face · Cap:1', `its joint origin (${await boxText('o2')})`);
  await pressOK();
  const capB = centre(await bbox('Cap'));
  check(capB.every((v, k) => Math.abs(v - cap0[k]) < 1e-6), 'nothing moves when it is made');
  // turning Rev1 now carries the Cap about the Base's middle with the Link
  await S.run('joint.drive');
  await page.waitForSelector('.cmd-dialog');
  await select('Joint', await page.evaluate(() => window.jdcad.doc.features.find((f) => f.name === 'Rev1').id));
  await setVis('Rotation', '10');
  await pressOK();
  await page.waitForTimeout(1200); await settle();
  // (the drive plays to its value: on a busy machine it may still be going)
  const wantC = rot(cap0, [6, 4], 30);
  let capC = centre(await bbox('Cap'));
  for (let k = 0; k < 20 && Math.hypot(capC[0] - wantC[0], capC[1] - wantC[1]) >= 1e-4; k++) { await page.waitForTimeout(500); await settle(); capC = centre(await bbox('Cap')); }
  check(Math.hypot(capC[0] - wantC[0], capC[1] - wantC[1]) < 1e-4 && Math.abs(capC[2] - cap0[2]) < 1e-6, `Rev1 -20 -> 10: the Cap turns 30 degrees with the Link (${capC.map((v) => v.toFixed(3))} vs ${wantC.map((v) => v.toFixed(3))})`);

  // ---------------------------------------------------------------- a joint in a loop is refused
  await page.keyboard.press('j');
  await page.waitForFunction(() => window.jdcad.command?.id === 'joint', null, { timeout: 10000 }).catch(() => {});
  await S.click([1, 1, 0.5]);
  await waitSnap('o1');
  const capTop = centre(await bbox('Cap'));
  await S.click([capTop[0], capTop[1], 1]);
  await waitSnap('o2');
  await page.waitForTimeout(1500);
  check(/already moves with Component 1/.test(await msg()), `the Base onto the Cap (which rides on it): refused (${await msg()})`);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {});

  // ---------------------------------------------------------------- undo
  const n0 = await page.evaluate(() => window.jdcad.doc.features.length);
  await page.evaluate(() => window.jdcad.undo());
  await settle();
  near(await param('Rev1'), -20, 1e-9, 'undo: Drive Joints taken back');
  await page.evaluate(() => window.jdcad.undo());
  await settle();
  check(await page.evaluate(() => window.jdcad.doc.features.length) === n0 - 1, 'undo again: the As-Built joint goes');

  // (the refused loop above is the kernel's warning, expected)
  const errs = h.logs.filter((l) => !/already moves with Component 1/.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (err) {
  check(false, `flow65 crashed: ${err.message}`);
}
await h.close();
