// Extrude's and Press Pull's drag arrow (0.107.0): the arrow on the middle of a picked face or sketch profile,
// drag it to set the distance (preview grows), the value box beside it shows and takes a number, Two Sides' second arrow,
// dragging back through the face makes it a Cut, Press Pull's arrow, Ctrl+Z after OK.
import { launch } from './harness.mjs';

const h = await launch({ width: 1400, height: 860 });
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => { const r = await call(method, params); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const scr = (p) => page.evaluate((p) => { const s = window.jdcad.vp.toScreen(p); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const topFace = (name) => page.evaluate((n) => {
  const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((x) => a.doc.bodyState(x).name === n); const d = a.vp.bodies.get(id).data;
  let best = -1, bz = -1e9;
  for (let i = 0; i < d.faceRanges.length / 2; i++) {
    const s = d.faceRanges[i * 2]; if (s < 0 || d.faceTypes[i] !== 'PLANE') continue;
    const k = d.indices[s]; if (d.normals[k * 3 + 2] > 0.9 && d.positions[k * 3 + 2] > bz) { bz = d.positions[k * 3 + 2]; best = i; }
  }
  return { kind: 'face', bodyId: id, i: best };
}, name);
const arrows = () => page.evaluate(() => { const c = window.jdcad.command; return [c?.arrow, c?.arrow2].filter(Boolean).map((x) => ({ o: x.arrow.origin.toArray(), d: x.arrow.dir.toArray(), v: x.arrow.value, tip: x.arrow.tip().toArray() })); });
const dist = (id = 'd1') => page.evaluate((id) => window.jdcad.command.dlg.get(id).value, id);
const expr = (id = 'd1') => page.evaluate((id) => window.jdcad.command.dlg.get(id).expr, id);
const near = (a, b, t = 1e-3) => a.every((v, k) => Math.abs(v - b[k]) <= t);
/** Drag an arrow along its own direction by `by` inches' worth of pixels, in steps. */
async function dragArrow(a, px) {
  const s = await page.evaluate(([tip, d]) => { const vp = window.jdcad.vp; const c = window.jdcad.command; const m = (c.arrow || c).arrow.origin.clone().set(tip[0], tip[1], tip[2]); return vp.nav.worldPerPixel(m); }, [a.tip, a.d]);
  const t0 = await scr(a.tip), t1 = await scr(a.tip.map((v, k) => v + a.d[k] * 20 * s)), t2 = await scr(a.tip.map((v, k) => v + a.d[k] * 21 * s));
  const u = [t2.x - t1.x, t2.y - t1.y]; const l = Math.hypot(...u) || 1; u[0] /= l; u[1] /= l;
  const g = t1;
  await page.mouse.move(g.x, g.y); await page.waitForTimeout(80);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(g.x + (u[0] * px * i) / 8, g.y + (u[1] * px * i) / 8); await page.waitForTimeout(30); }
  await page.mouse.up(); await page.waitForTimeout(300); await settle();
}
const pressOK = async () => { await page.click('.cmd-dialog .btn.primary'); await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {}); await settle(); };
const cancel = async () => { await page.click('.cmd-dialog .btn:not(.primary)'); await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 10000 }).catch(() => {}); await settle(); };
const open = async (id, items) => {
  await page.evaluate((it) => window.jdcad.setSelection(it), items);
  await page.evaluate((id) => { window.jdcad.runCommand(id); }, id);
  await page.waitForFunction((id) => window.jdcad.command?.def?.id === id, id, { timeout: 10000 });
  await page.waitForTimeout(500);
};
const hudBox = () => page.evaluate(() => { const i = document.querySelector('.hud input'); return i ? i.value : null; });
const bodies = async () => (await ok('get_state'))?.bodies || [];

try {
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [-30, 0], size: [30, 30] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '3 in', op: 'new' } }, 'plate 30 x 30 x 3');
  await ok('rename', { body: 'Body1', name: 'Plate' });
  await ok('set_view', { view: 'iso' });
  await settle();
  const top = async () => (await call('get_body', { body: 'Plate' })).result?.bbox?.max?.[2];
  const vol0 = await top();

  // ---- a face: the arrow sits on its middle, along its normal
  const face = await topFace('Plate');
  await open('extrude', [face]);
  let ar = await arrows();
  check(ar.length === 1 && near(ar[0].o, [-15, 15, 3]) && near(ar[0].d, [0, 0, 1]), `Extrude: one arrow on the top face's middle, along its normal (${JSON.stringify(ar)})`);
  check(near(ar[0].tip, [-15, 15, 4]), 'its tip is at the Distance (1 in)');
  await h.shot('flow114_face');
  // drag it up: the distance grows by 1/16 steps and the preview follows
  await dragArrow(ar[0], 60);
  const d1 = await dist();
  check(d1 > 1.2 && Math.abs(d1 * 16 - Math.round(d1 * 16)) < 1e-6, `dragging the arrow sets Distance on 1/16 steps (${d1})`);
  check(await page.evaluate(() => !!document.querySelector('.hud input')), 'the value box shows by the arrow');
  check((await hudBox()) === (await expr()), `the box and the dialog row agree (${await hudBox()} / ${await expr()})`);
  const grown = await page.evaluate(() => { const p = window.jdcad.vp.previewBodies || null; return p ? p.size : -1; });
  await h.shot('flow114_drag');
  // type in the box
  await page.fill('.hud input', '2 in'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  check(Math.abs((await dist()) - 2) < 1e-9 && (await expr()) === '2 in', `typing 2 in in the box sets Distance (${await expr()})`);
  ar = await arrows();
  check(near(ar[0].tip, [-15, 15, 5]), `the arrow moved to the typed distance (${JSON.stringify(ar[0].tip)})`);
  // the dialog's row changes the box too
  const row = page.locator('.cmd-dialog .drow', { hasText: /^Distance/ }).first().locator('input').first();
  await row.fill('3 in'); await row.press('Tab'); await page.waitForTimeout(300);
  check((await hudBox()) === '3 in', `a number typed in the dialog shows in the box (${await hudBox()})`);
  // drag back through the face: Cut
  ar = await arrows();
  await dragArrow(ar[0], -250);
  check((await dist()) < 0 && (await page.evaluate(() => window.jdcad.command.op.value)) === 'cut', `dragging back through the face makes a Cut (d ${await dist()})`);
  await h.shot('flow114_cut');
  await cancel();

  // ---- Two Sides: a second arrow the other way
  await open('extrude', [face]);
  await page.evaluate(() => { const c = window.jdcad.command; c.dir.value = 'two'; c.dlg._changed('direction'); });
  await page.waitForTimeout(400);
  ar = await arrows();
  check(ar.length === 2 && near(ar[1].o, ar[0].o) && near(ar[1].d, [0, 0, -1]), `Two Sides: a second arrow from the same middle pointing the other way (${JSON.stringify(ar.map((x) => x.d))})`);
  await dragArrow(ar[1], 50);
  const d2 = await dist('d2');
  check(d2 > 1.2, `the second arrow drives Side Two's Distance (${d2}); Side One stays ${await dist()}`);
  check((await dist()) === 1, 'Side One is unchanged');
  // one value box at a time, by the arrow last touched, named for its side (as Move/Copy's box moves to the handle touched)
  const boxes = () => page.evaluate(() => [...document.querySelectorAll('.hud input')].map((i) => i.title));
  check(JSON.stringify(await boxes()) === JSON.stringify(['Side Two Distance']), `after the second arrow, one box: Side Two's (${JSON.stringify(await boxes())})`);
  await dragArrow((await arrows())[0], 20);
  check(JSON.stringify(await boxes()) === JSON.stringify(['Distance']), `after the first arrow again, one box: Side One's (${JSON.stringify(await boxes())})`);
  await h.shot('flow114_two');
  await page.evaluate(() => { const c = window.jdcad.command; c.dir.value = 'symmetric'; c.dlg._changed('direction'); });
  await page.waitForTimeout(300);
  check((await arrows()).length === 1, 'Symmetric: one arrow');
  await page.evaluate(() => { const c = window.jdcad.command; c.ext.value = 'all'; c.dlg._changed('ext1'); });
  await page.waitForTimeout(300);
  check((await arrows()).length === 0, 'the arrow is gone when the extent is not a Distance');
  await cancel();

  // ---- a sketch profile: the arrow on its middle (an L shape: the area centre is outside, so a point inside)
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'q', corner: [5, 5], size: [10, 6] }] });
  await settle();
  const sk = (await page.evaluate(() => [...window.jdcad.regen.sketches.keys()].pop()));
  const prof = await page.evaluate((sk) => { const r = window.jdcad.regen.sketches.get(sk).regions[0]; return { kind: 'profile', sketch: sk, key: r.key, sample: r.sample, area: r.area }; }, sk);
  await open('extrude', [prof]);
  ar = await arrows();
  check(ar.length === 1 && near(ar[0].o, [10, 8, 0]) && near(ar[0].d, [0, 0, 1]), `a profile: the arrow on its middle (${JSON.stringify(ar[0])})`);
  await dragArrow(ar[0], 70);
  check((await dist()) > 1.2, `dragging the profile's arrow sets Distance (${await dist()})`);
  await pressOK();
  check((await bodies()).length === 2, 'OK makes the extrusion');
  await page.keyboard.press('Control+z'); await settle(); await page.waitForTimeout(300);
  check((await bodies()).length === 1, 'Ctrl+Z after OK takes the extrusion back in one step');

  // ---- editing a face extrude from the timeline: the arrow is there, on the face's middle
  await open('extrude', [face]);
  await pressOK();
  const fid = await page.evaluate(() => [...document.querySelectorAll('.tl-item')].pop()?.dataset.id);
  await page.dblclick(`.tl-item[data-id="${fid}"]`);
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'extrude', null, { timeout: 10000 });
  await page.waitForTimeout(600);
  ar = await arrows();
  check(ar.length === 1 && near(ar[0].o, [-15, 15, 3]) && near(ar[0].d, [0, 0, 1]), `Edit Extrude of a face: the arrow is on the face's middle (${JSON.stringify(ar[0])})`);
  const e0 = await dist();
  await dragArrow(ar[0], 60);
  check((await dist()) > e0 + 0.2, `dragging it in the edit changes Distance (${e0} -> ${await dist()})`);
  await cancel();
  await page.keyboard.press('Control+z'); await settle(); await page.waitForTimeout(300);
  check(Math.abs((await top()) - vol0) < 1e-6, 'the face extrude undone');

  // ---- Press Pull
  await open('presspull', [face]);
  ar = await arrows();
  check(ar.length === 1 && near(ar[0].o, [-15, 15, 3]) && near(ar[0].d, [0, 0, 1]), `Press Pull: the arrow on the face's middle (${JSON.stringify(ar[0])})`);
  await dragArrow(ar[0], 60);
  const pd = await page.evaluate(() => window.jdcad.command.dd.value);
  check(pd > 0.4, `Press Pull's arrow drives Distance (${pd})`);
  await page.fill('.hud input', '-1 in'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  check(Math.abs((await page.evaluate(() => window.jdcad.command.dd.value)) + 1) < 1e-9, 'a negative number typed in the box pushes in');
  await h.shot('flow114_presspull');
  await pressOK();
  const vol1 = await top();
  check(Math.abs(vol1 - 2) < 1e-6, `the face was pushed in 1 in (top ${vol0} -> ${vol1})`);
  await page.keyboard.press('Control+z'); await settle(); await page.waitForTimeout(300);
  check(Math.abs((await top()) - vol0) < 1e-6, 'Ctrl+Z after OK puts the plate back');

  check(h.logs.length === 0, `no console errors or warnings${h.logs.length ? `: ${h.logs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow crashed: ${e.stack}`);
}
await h.close();
