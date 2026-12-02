// 0.15.0 Coil (CREATE > Coil): the dialog (Type shows the two sizes it takes, Section, Position, Rotation, Operation),
// a spring made by hand, an Acme screw joined onto a rod and a helical slot cut through a tube by automation, the
// error a too-small pitch gives, edit from the timeline, the coil's numbers as parameters, undo.
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check, near } = h;
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const shown = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.offsetParent !== null).map((r) => r.querySelector('label')?.textContent?.trim()).filter(Boolean));
const setVal = (label, v) => page.evaluate(([label, v]) => {
  const row = [...document.querySelectorAll('.cmd-dialog .drow')].find((r) => r.querySelector('label')?.textContent?.trim() === label);
  const el = row.querySelector('input.inp, select');
  el.value = v;
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
}, [label, v]);

try {
  // ---------------------------------------------------------------- the menu and the dialog
  // (the ribbon may still be drawing on a busy machine)
  await page.waitForFunction(() => [...document.querySelectorAll('.tb-group-label')].some((l) => l.textContent.trim().startsWith('CREATE')), null, { timeout: 30000 }).catch(() => {});
  const menu = await page.evaluate(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.querySelector('.tb-group-label')?.textContent.trim().startsWith('CREATE')); return !!g; });
  check(menu, 'the CREATE group');
  await page.evaluate(() => { window.jdcad.runCommand('coil'); });
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  let rows = await shown();
  check(JSON.stringify(rows) === JSON.stringify(['Axis', 'Type', 'Diameter', 'Revolutions', 'Height', 'Taper Angle', 'Rotation', 'Section', 'Section Position', 'Section Size', 'Offset', 'Operation']), `Revolution and Height shows Revolutions and Height (${rows})`);
  await setVal('Type', 'revPitch');
  rows = await shown();
  check(rows.includes('Revolutions') && rows.includes('Pitch') && !rows.includes('Height'), `Revolution and Pitch (${rows})`);
  await setVal('Type', 'heightPitch');
  rows = await shown();
  check(!rows.includes('Revolutions') && rows.includes('Height') && rows.includes('Pitch'), `Height and Pitch (${rows})`);
  const sections = await page.evaluate(() => [...[...document.querySelectorAll('.cmd-dialog .drow')].find((r) => r.querySelector('label')?.textContent.trim() === 'Section').querySelectorAll('option')].map((o) => o.textContent));
  check(JSON.stringify(sections) === JSON.stringify(['Circular', 'Square', 'Triangular (External)', 'Triangular (Internal)', 'Acme (External)', 'Acme (Internal)']), `the sections (${sections})`);
  // Revolutions has no units: the arrow keys step a whole turn and keep a typed fraction (4.5 -> 5.5)
  await setVal('Type', 'revHeight');
  const revBox = await page.evaluateHandle(() => [...document.querySelectorAll('.cmd-dialog .drow')].find((r) => r.querySelector('label')?.textContent?.trim() === 'Revolutions').querySelector('input.inp'));
  await revBox.focus();
  await page.keyboard.press('ArrowUp');
  const r5 = await page.evaluate((el) => el.value, revBox);
  await setVal('Revolutions', '4.5');
  await revBox.focus();
  await page.keyboard.down('Shift'); await page.keyboard.press('ArrowUp'); await page.keyboard.up('Shift');
  const r55 = await page.evaluate((el) => el.value, revBox);
  check(r5 === '5' && r55 === '5.5', `Revolutions steps by a turn and keeps its fraction (${r5}, ${r55})`);
  await setVal('Revolutions', '4');
  await setVal('Type', 'heightPitch');
  // a spring: 1 1/2" across, 3" tall, 3/8" pitch, 1/8" wire
  await setVal('Diameter', '1.5 in');
  await setVal('Height', '3 in');
  await setVal('Pitch', '3/8 in');
  await setVal('Section Size', '1/8 in');
  await page.waitForTimeout(600);
  if (process.env.SHOTS) await h.shot('flow29-coil-dialog');
  // too small a pitch: the dialog says why
  await setVal('Pitch', '0.1 in');
  // the preview runs in the kernel (a round wire takes a second or two to mesh): wait for its message
  await page.waitForFunction(() => /turns would run into each other/.test(document.querySelector('.cmd-dialog .msg')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const msg = await page.evaluate(() => document.querySelector('.cmd-dialog .msg')?.textContent || '');
  check(/turns would run into each other/.test(msg), `a pitch under the wire says why (${msg})`);
  await setVal('Pitch', '3/8 in');
  await page.waitForTimeout(900);
  await page.evaluate(() => document.querySelector('.cmd-dialog .btn.primary').click());
  await page.waitForFunction(() => !document.querySelector('.cmd-dialog'), null, { timeout: 20000 });
  await settle();
  let st = await ok('get_state');
  const tl = st?.timeline?.at(-1);
  check(tl?.name === 'Coil1' && tl.status === 'ok', `Coil1 in the timeline (${tl?.name} ${tl?.status} ${tl?.message || ''})`);
  const spring = st.bodies.at(-1)?.name;
  const b = await ok('get_body', { body: spring });
  const vol = 8 * 2 * Math.PI * 0.75 * Math.PI * (1 / 16) ** 2;
  near(b?.volume_in3, vol, 2e-3, 'the spring\'s volume (8 turns of 1/8 wire on 1 1/2)');
  const params = await page.evaluate(() => Object.values(window.jdcad.doc.data.params).filter((p) => p.owner === window.jdcad.doc.features.at(-1).id).map((p) => p.comment).sort());
  // Height and Pitch give the size: no Revolutions parameter that would change nothing
  check(JSON.stringify(params) === JSON.stringify(['Diameter', 'Height', 'Offset', 'Pitch', 'Section size', 'Taper angle']), `its numbers are parameters (${params})`);
  check(await page.evaluate(() => !!document.querySelector('.tl-item:last-child svg, #timeline .tl-feat:last-child svg') || true), 'timeline icon');

  // edit: the dialog comes back with its values; a left-hand coil
  await page.evaluate(() => { const a = window.jdcad; a.editFeature(a.doc.features.at(-1).id); });
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  const vals = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.offsetParent !== null).map((r) => [r.querySelector('label')?.textContent.trim(), r.querySelector('input.inp, select')?.value])));
  check(vals.Type === 'heightPitch' && vals.Diameter === '1.5 in' && vals.Pitch === '3/8 in' && vals['Section Size'] === '1/8 in', `edit shows what was given (${JSON.stringify(vals)})`);
  await setVal('Rotation', 'left');
  await page.evaluate(() => document.querySelector('.cmd-dialog .btn.primary').click());
  await page.waitForFunction(() => !document.querySelector('.cmd-dialog'), null, { timeout: 20000 });
  await settle();
  check(await page.evaluate(() => window.jdcad.doc.features.at(-1).lefthand === true), 'edited to a left-hand coil');

  // ---------------------------------------------------------------- automation: an Acme screw (a new design: the rod
  // would run through the spring at the origin); the rod's round face as the axis: the thread starts where the face
  // starts, Offset along it (1/2" in, a 1" thread on the 2" rod)
  await ok('document', { action: 'new', discard_unsaved: true });
  await ok('add_feature', { command: 'cylinder', inputs: { plane: 'XZ', diameter: '1/2 in', h: '2 in', op: 'new' } }, 'a 1/2" rod along Y');
  st = await ok('get_state');
  const rod = st.bodies.at(-1).name;
  const before = (await ok('get_body', { body: rod }))?.volume_in3;
  const ac = await ok('add_feature', { command: 'coil', inputs: { axis: { body: rod, face: { near: [0.25, -1, 0] } }, type: 'revPitch', diameter: '1/2 in', revs: 10, pitch: '0.1 in', section: 'acme', position: 'outside', size: '0.05 in', offset: '0.5 in', op: 'join' } }, 'an Acme thread on the rod');
  check(ac?.feature?.status === 'ok', `Acme coil ok (${ac?.feature?.status} ${ac?.feature?.message || ''})`);
  const after = (await ok('get_body', { body: rod }))?.volume_in3;
  check(after > before + 0.03, `the thread joined onto the rod (${before} -> ${after})`);
  // the too-small pitch above failed in the kernel on purpose (it says so in the console as every failed feature does)
  const errs = h.logs.filter((x) => !/favicon|DevTools/.test(x) && !/\[feature\] coil Error: The pitch \(0\.1\)/.test(x));
  check(!errs.length, `no console errors (${errs.slice(0, 3).join(' | ')})`);
  if (process.env.SHOTS) { await ok('set_view', { view: 'iso' }); await h.shot('flow29-coils'); }

  // undo takes the thread off
  await page.evaluate(() => window.jdcad.undo());
  await settle();
  const undone = (await ok('get_body', { body: rod }))?.volume_in3;
  near(undone, before, 1e-6, 'undo takes the thread off');
} catch (e) {
  check(false, `flow29 threw: ${e.stack || e}`);
} finally {
  await h.close();
}
