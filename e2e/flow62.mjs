// Move/Copy in a sketch with the Move/Copy handle (#86): a free triangle and a rectangle on the origin in a sketch;
// SKETCH > MODIFY > Move/Copy (and M) opens the MOVE/COPY dialog with what was picked (Move Object: Sketch Objects,
// the five move types, Create Copy); Translate by the fields; the handle's X arrow and turn dot dragged (lengths land
// on 1/16", angles on whole degrees); Rotate about a picked point; Point to Point; Point to Position; Set Pivot leaves
// the geometry where it is; Create Copy leaves the originals; the rectangle's constraints hold it (the dialog says so);
// Esc puts everything back; each OK is one undo step; no console errors.
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

const h = await launch();
const { page, check, near } = h;
const S = steps(page);
const pts = () => page.evaluate(() => {
  const sk = window.jdcad.sketch.sk;
  return Object.fromEntries(Object.entries(sk.ents).filter(([, e]) => e.t === 'point' && !e.origin).map(([k, e]) => [k, [e.x, e.y]]));
});
const lines = () => page.evaluate(() => Object.entries(window.jdcad.sketch.sk.ents).filter(([, e]) => e.t === 'line').map(([k]) => k));
const select = (ids) => page.evaluate((ids) => { const ed = window.jdcad.sketch; ed.sel.clear(); for (const id of ids) ed.sel.add(`e:${id}`); ed.render(); }, ids);
const dlg = () => page.evaluate(() => {
  const d = document.querySelector('.cmd-dialog');
  if (!d) return null;
  const rows = [...d.querySelectorAll('.drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector(':scope > label')?.textContent || '');
  return {
    title: d.querySelector('.fp-title')?.textContent, rows,
    object: d.querySelector('.drow:has(label[title="Move Object"]) select')?.value, objectOff: d.querySelector('.drow:has(label[title="Move Object"]) select')?.disabled,
    picked: d.querySelector('.drow:has(label[title="Sketch Objects"]) .si-text')?.textContent,
    types: [...d.querySelectorAll('.drow:has(label[title="Move Type"]) button')].map((b) => b.title),
    note: [...d.querySelectorAll('.fpanel-body > div:not(.drow)')].map((x) => x.textContent).join(' ').trim(),
  };
});
const type = (t) => page.click(`.cmd-dialog .drow:has(label[title="Move Type"]) button[title="${t}"]`);
const undoDepth = () => page.evaluate(() => window.jdcad.sketch.undoStack.length);
const moved = (a, b, d) => Object.keys(a).every((k) => Math.abs(b[k][0] - a[k][0] - d[0]) < 1e-6 && Math.abs(b[k][1] - a[k][1] - d[1]) < 1e-6);

try {
  await S.run('sketch.create'); await page.waitForTimeout(250);
  await S.click([4, 3, 0]); await page.waitForTimeout(700);
  // a free triangle (slanted sides: nothing holds it)
  await S.run('sk.line');
  for (const p of [[2, 1, 0], [7, 2, 0], [4, 6, 0], [2, 1, 0]]) await S.click(p);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const tri = await lines();
  const p0 = await pts();
  check(tri.length === 3 && Object.keys(p0).length === 3, `a triangle: 3 lines, 3 corners (${tri.length}, ${Object.keys(p0).length})`);

  // ── the dialog: opened on what was picked ──
  await select(tri);
  await page.keyboard.press('m');
  await page.waitForSelector('.cmd-dialog');
  let d = await dlg();
  check(d.title === 'MOVE/COPY' && d.object === 'sketch' && d.objectOff === true, `M in the sketch opens MOVE/COPY, Move Object = Sketch Objects (${d.title}, ${d.object})`);
  check(d.picked === '3 selected', `what was picked comes in (${d.picked})`);
  check(JSON.stringify(d.types) === JSON.stringify(['Free Move', 'Translate', 'Rotate', 'Point to Point', 'Point to Position']), `the five move types (${d.types})`);
  check(JSON.stringify(d.rows) === JSON.stringify(['Move Object', 'Sketch Objects', 'Move Type', 'Set Pivot', 'X Distance', 'Y Distance', 'Angle', 'Create Copy']), `Free Move's rows (${d.rows.join(', ')})`);
  check(await page.evaluate(() => !!window.jdcad.command?.manip), 'the handle is up');

  // ── Translate by the fields ──
  await type('Translate'); await page.waitForTimeout(200);
  d = await dlg();
  check(JSON.stringify(d.rows) === JSON.stringify(['Move Object', 'Sketch Objects', 'Move Type', 'X Distance', 'Y Distance', 'Create Copy']), `Translate's rows (${d.rows.join(', ')})`);
  await S.setField('X Distance', '2');
  await S.setField('Y Distance', '1 1/2');
  check(moved(p0, await pts(), [2, 1.5]), 'the preview moves every corner by (2, 1 1/2)');
  // and its profile goes with it (the shading was left behind until OK)
  const regCorners = await page.evaluate(() => window.jdcad.sketch.regions.map((r) => r.outer.filter((g) => g.type === 'line').map((g) => g.a)));
  const q15 = Object.values(await pts());
  check(regCorners.length === 1 && q15.every((q) => regCorners[0].some((a) => Math.hypot(a[0] - q[0], a[1] - q[1]) < 1e-6)), `the preview's profile is where the triangle went (${JSON.stringify(regCorners)})`);
  const u0 = await undoDepth();
  await S.ok();
  check(!(await page.$('.cmd-dialog')) && moved(p0, await pts(), [2, 1.5]), 'OK: moved, the dialog closed');
  check(await undoDepth() === u0 + 1, 'one undo step');
  await page.evaluate(() => window.jdcad.sketch.undo());
  check(moved(p0, await pts(), [0, 0]), 'undo puts it back');

  // ── Free Move: the X arrow and the turn dot ──
  await select(tri);
  await S.run('sk.move'); await page.waitForSelector('.cmd-dialog');
  const arrow = await page.evaluate(() => {
    const m = window.jdcad.command.manip;
    const a = m.anchorPoint(m.handles.find((x) => x.kind === 'axis' && x.axes[0] === 0));
    const o = window.jdcad.vp.toScreen(m.o), s = window.jdcad.vp.toScreen(a), r = window.jdcad.vp.dom.getBoundingClientRect();
    const tip = m.o.clone().addScaledVector(m.ax[0], 1);
    const t = window.jdcad.vp.toScreen(tip);
    return { x: r.left + s.x, y: r.top + s.y, ox: r.left + o.x, oy: r.top + o.y, perIn: Math.hypot(t.x - o.x, t.y - o.y) };
  });
  // grab the arrow's shaft near the head and push it back about 3.1 in (away from the dialog on the right, which the
  // handle would go under)
  const gx = arrow.ox + (arrow.x - arrow.ox) * 0.7, gy = arrow.oy + (arrow.y - arrow.oy) * 0.7;
  await page.mouse.move(gx, gy); await page.waitForTimeout(80);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) { await page.mouse.move(gx - (3.1 * arrow.perIn * i) / 6, gy); await page.waitForTimeout(40); }
  const hud = await page.evaluate(() => [...document.querySelectorAll('.hud input')].map((i) => i.value));
  await page.mouse.up(); await page.waitForTimeout(200);
  const fx = await page.evaluate(() => window.jdcad.command.dx.value);
  check(Math.abs(fx * 16 - Math.round(fx * 16)) < 1e-9 && Math.abs(fx + 3.1) < 0.2, `the X arrow: X Distance lands on 1/16" (${fx})`);
  check(hud.length === 1, `the value box beside the arrow while it is dragged (${hud})`);
  check(moved(p0, await pts(), [fx, 0]), 'the triangle followed the arrow');
  // the turn dot: whole degrees, about the pivot
  const ring = await page.evaluate(() => {
    const m = window.jdcad.command.manip;
    const hd = m.handles.find((x) => x.kind === 'ring');
    const p = window.jdcad.vp.toScreen(hd.meshes[1].position), o = window.jdcad.vp.toScreen(m.o), r = window.jdcad.vp.dom.getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y, ox: r.left + o.x, oy: r.top + o.y };
  });
  await page.mouse.move(ring.x, ring.y); await page.waitForTimeout(80);
  await page.mouse.down();
  const R = Math.hypot(ring.x - ring.ox, ring.y - ring.oy), a0 = Math.atan2(ring.y - ring.oy, ring.x - ring.ox);
  for (let i = 1; i <= 8; i++) { const a = a0 - (i * 0.5) / 8; await page.mouse.move(ring.ox + R * Math.cos(a), ring.oy + R * Math.sin(a)); await page.waitForTimeout(40); }
  await page.mouse.up(); await page.waitForTimeout(200);
  const ang = await page.evaluate(() => window.jdcad.command.angle.value);
  check(Math.abs(ang - Math.round(ang)) < 1e-9 && Math.abs(ang) > 10, `the turn dot: Angle in whole degrees (${ang})`);
  // Set Pivot: the pivot moves, the geometry stays
  const before = await pts();
  await page.click('.cmd-dialog button[title="Set Pivot"]');
  await S.click([2, 1, 0].map((v, i) => (i < 2 ? v + 5 : v)));   // somewhere off the triangle
  await page.waitForTimeout(200);
  const after = await pts();
  check(Object.keys(before).every((k) => Math.hypot(after[k][0] - before[k][0], after[k][1] - before[k][1]) < 1e-6), 'Set Pivot: a click puts the pivot there, the triangle does not move');
  await page.click('.cmd-dialog button[title="Done"]');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check(!(await page.$('.cmd-dialog')) && moved(p0, await pts(), [0, 0]), 'Esc: the dialog closes and the triangle is back');

  // ── Rotate about a picked corner ──
  await select(tri);
  await S.run('sk.move'); await page.waitForSelector('.cmd-dialog');
  await type('Rotate'); await page.waitForTimeout(200);
  d = await dlg();
  check(JSON.stringify(d.rows) === JSON.stringify(['Move Object', 'Sketch Objects', 'Move Type', 'Center Point', 'Angle', 'Create Copy']), `Rotate's rows: the point to turn about, the angle (${d.rows.join(', ')})`);
  await S.click([2, 1, 0]);
  await S.setField('Angle', '90');
  let q = await pts();
  const pk = Object.keys(p0);
  // (about the corner as drawn: the clicks left it a hair off (2, 1))
  const [cx, cy] = p0[pk[0]];
  const turned = pk.every((k) => Math.hypot(q[k][0] - (cx - (p0[k][1] - cy)), q[k][1] - (cy + (p0[k][0] - cx))) < 1e-6);
  check(turned, 'a quarter turn about the corner at (2, 1)');
  await S.ok();
  await page.evaluate(() => window.jdcad.sketch.undo());

  // ── Point to Point, Point to Position ──
  await select(tri);
  await S.run('sk.move'); await page.waitForSelector('.cmd-dialog');
  await type('Point to Point'); await page.waitForTimeout(200);
  await S.click([7, 2, 0]);          // the origin point: a corner
  await S.click([0, 0, 0]);          // the target: the sketch's origin
  q = await pts();
  check(moved(p0, q, [-7, -2]), 'Point to Point: the corner at (7, 2) onto the origin');
  check(!(await page.evaluate(() => !!window.jdcad.command.manip)), 'Point to Point has no handle');
  await type('Point to Position'); await page.waitForTimeout(200);
  await S.click([7, 2, 0]);
  d = await dlg();
  check(JSON.stringify(d.rows) === JSON.stringify(['Move Object', 'Sketch Objects', 'Move Type', 'Origin Point', 'X Position', 'Y Position', 'Create Copy']), `Point to Position's rows (${d.rows.join(', ')})`);
  const pos0 = await page.evaluate(() => [window.jdcad.command.px.value, window.jdcad.command.py.value]);
  check(Math.abs(pos0[0] - p0[Object.keys(p0)[1]][0]) < 1e-6 && Math.abs(pos0[1] - p0[Object.keys(p0)[1]][1]) < 1e-6, `the position starts where the point is (${pos0})`);
  await S.setField('X Position', '10');
  await S.setField('Y Position', '0');
  check(moved(p0, await pts(), [3, -2]), 'Point to Position: the corner to (10, 0)');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // ── Create Copy ──
  await select(tri);
  await S.run('sk.move'); await page.waitForSelector('.cmd-dialog');
  await type('Translate'); await page.waitForTimeout(150);
  await page.click('.cmd-dialog .drow:has(label[title="Create Copy"]) input');
  await S.setField('X Distance', '10');
  await S.ok();
  const all = await pts();
  const l2 = await lines();
  check(l2.length === 6 && Object.keys(all).length === 6, `Create Copy: 6 lines, 6 corners (${l2.length}, ${Object.keys(all).length})`);
  check(moved(p0, Object.fromEntries(Object.keys(p0).map((k) => [k, all[k]])), [0, 0]), 'the originals stay');
  await page.evaluate(() => window.jdcad.sketch.undo());
  check((await lines()).length === 3, 'undo takes the copy away');

  // ── constraints hold: a rectangle on the origin turned ──
  await S.run('sk.rect');
  await S.click([0, 0, 0]); await S.click([-4, -2, 0]);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  const rect = (await lines()).filter((k) => !tri.includes(k));
  const r0 = await pts();
  await select(rect);
  await S.run('sk.move'); await page.waitForSelector('.cmd-dialog');
  await S.setField('Angle', '30');
  d = await dlg();
  check(/constraints hold part of it in place/.test(d.note), `the dialog says the constraints hold it (${d.note.slice(0, 90)})`);
  const r1 = await pts();
  const origin = Object.keys(r0).find((k) => Math.hypot(r0[k][0], r0[k][1]) < 1e-9);
  check(!origin || Math.hypot(r1[origin][0], r1[origin][1]) < 1e-6, 'the corner on the origin stays on it');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const r2 = await pts();
  check(Object.keys(r0).every((k) => Math.hypot(r2[k][0] - r0[k][0], r2[k][1] - r0[k][1]) < 1e-9), 'Esc: the rectangle back as it was');
  await h.shot('flow62_sketch_move');

  check(h.logs.length === 0, `no console errors${h.logs.length ? `: ${h.logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (err) {
  check(false, `flow62 crashed: ${err.message}`);
}
await h.close();
