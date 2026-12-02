// Sheet metal: 4-flange tray with default corner reliefs, unfold -> cut across a bend -> refold, flat pattern.
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';
const h = await launch();
const { page } = h;
const S = steps(page);
const st = () => page.evaluate(() => { const a = window.jdcad; return { mode: a.mode, feats: a.doc.features.map(f => f.type + ':' + (a.regen.status.get(f.id)?.status || '?') + (a.regen.status.get(f.id)?.message ? '(' + a.regen.status.get(f.id).message + ')' : '')) }; });
const edgeNear = (bodyId, p) => page.evaluate(([bodyId, p]) => {
  const b = window.jdcad.vp.bodies.get(bodyId); const d = b.data; let best = null;
  for (let ei = 0; ei < d.edgeRanges.length / 2; ei++) {
    const s = d.edgeRanges[ei * 2], c = d.edgeRanges[ei * 2 + 1]; if (s < 0) continue;
    const a = [d.edgePositions[s * 3], d.edgePositions[s * 3 + 1], d.edgePositions[s * 3 + 2]];
    const e = [d.edgePositions[(s + c - 1) * 3], d.edgePositions[(s + c - 1) * 3 + 1], d.edgePositions[(s + c - 1) * 3 + 2]];
    const m = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2, (a[2] + e[2]) / 2];
    const dd = Math.hypot(m[0] - p[0], m[1] - p[1], m[2] - p[2]);
    if (!best || dd < best.d) best = { i: ei, d: dd };
  }
  return best;
}, [bodyId, p]);
const faceNear = (bodyId, p, nz) => page.evaluate(([bodyId, p, nz]) => {
  const b = window.jdcad.vp.bodies.get(bodyId); const d = b.data; let best = null;
  for (let fi = 0; fi < d.faceRanges.length / 2; fi++) {
    const s = d.faceRanges[fi * 2], c = d.faceRanges[fi * 2 + 1]; if (s < 0) continue;
    let cx = 0, cy = 0, cz = 0, n = 0, nzs = 0;
    for (let k = s; k < s + c; k++) { const vi = d.indices[k]; cx += d.positions[vi * 3]; cy += d.positions[vi * 3 + 1]; cz += d.positions[vi * 3 + 2]; nzs += d.normals[vi * 3 + 2]; n++; }
    cx /= n; cy /= n; cz /= n; nzs /= n;
    if (nz !== null && Math.abs(nzs - nz) > 0.05) continue;
    const dd = Math.hypot(cx - p[0], cy - p[1], cz - p[2]);
    if (!best || dd < best.d) best = { i: fi, d: dd };
  }
  return best;
}, [bodyId, p, nz]);
try {
  await page.evaluate(() => window.jdcad.setTab('sheet'));
  await S.run('sketch.create'); await page.waitForTimeout(250);
  await S.click([4, 3, 0]); await page.waitForTimeout(600);
  await S.run('sk.rect'); await S.click([0, 0, 0]); await S.click([5, 3, 0]); await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const ed = window.jdcad.sketch; const sk = ed.sk;
    const lines = Object.entries(sk.ents).filter(([k, e]) => e.t === 'line');
    const hl = lines.find(([k]) => sk.cons.some((c) => c.t === 'horizontal' && c.a === k));
    const vl = lines.find(([k]) => sk.cons.some((c) => c.t === 'vertical' && c.a === k));
    ed.begin('dims');
    sk.dims.push({ id: 'dW', t: 'distance', a: hl[0], param: window.jdcad.doc.newParam('6 in', 'length', ed.feature.id) }, { id: 'dH', t: 'distance', a: vl[0], param: window.jdcad.doc.newParam('4 in', 'length', ed.feature.id) });
    ed.solve();
  });
  await S.run('sketch.finish'); await page.waitForTimeout(700);
  await S.run('sm.flange'); await page.waitForTimeout(300);
  await page.selectOption('.cmd-dialog .drow:has(label[title="Rule"]) select', 'galv-16');
  await S.click([3, 2, 0]); await page.waitForTimeout(500);
  await S.ok();
  const bodyId = await page.evaluate(() => window.jdcad.bodyList[0].id);
  const T = await page.evaluate((id) => window.jdcad.bodyList.find(b => b.id === id).meta.sheet.T, bodyId);
  console.log('base', JSON.stringify(await st()), 'T', T);
  await S.iso(); await page.waitForTimeout(200);
  await S.run('sm.flange'); await page.waitForTimeout(300);
  for (const p of [[6, 2, T], [0, 2, T], [3, 0, T], [3, 4, T]]) {
    const e = await edgeNear(bodyId, p);
    await page.evaluate(([bodyId, i]) => window.jdcad.command.dlg.pickItem({ kind: 'edge', bodyId, i }), [bodyId, e.i]);
  }
  await page.waitForTimeout(800);
  await S.setField('Height', '1.5'); await page.waitForTimeout(1000);
  await h.shot('50-tray-preview');
  await S.ok();
  // a four-edge flange can take more than the OK step's wait on a busy machine: wait for its rebuild to finish
  await page.waitForFunction(() => { const a = window.jdcad; return a.doc.features.every((f) => a.regen.status.get(f.id)?.status); }, null, { timeout: 15000 }).catch(() => {});
  console.log('tray', JSON.stringify(await st()));
  { const s = await st(); h.check(s.feats.length === 3 && s.feats.every((f) => /:ok$/.test(f)), 'four-sided tray from one flange command'); }
  h.near(T, 0.0598, 1e-9, '16 ga rule thickness');
  await S.iso(); await page.waitForTimeout(300);
  await h.shot('51-tray');
  // flat pattern
  await page.evaluate((id) => window.jdcad.enterFlatPattern(id), bodyId); await page.waitForTimeout(1500);
  const flat1 = await page.evaluate(() => { const d = window.jdcad.flat.data; return { size: d.size, bends: d.bends.length, holes: d.holes.length, warnings: d.warnings }; });
  console.log('flat', JSON.stringify(flat1));
  h.check(flat1.bends === 4 && flat1.holes === 0 && !flat1.warnings.length, 'tray flat: 4 bends, no holes');
  h.near(flat1.size.w, 8.792128826585925, 1e-4, 'tray flat width'); h.near(flat1.size.h, 6.792128826585923, 1e-4, 'tray flat height');
  await h.shot('52-tray-flat');
  await S.run('flat.finish'); await page.waitForTimeout(400);
  // unfold from the top face of the floor
  await S.run('sm.unfold'); await page.waitForTimeout(300);
  const tf = await faceNear(bodyId, [3, 2, T], 1);
  await page.evaluate(([bodyId, i]) => window.jdcad.command.dlg.pickItem({ kind: 'face', bodyId, i }), [bodyId, tf.i]);
  await page.waitForTimeout(800);
  await S.ok();
  console.log('unfold', JSON.stringify(await st()));
  await S.iso(); await page.waitForTimeout(300);
  await h.shot('53-unfolded');
  // slot across the x=6 bend: sketch on the flat's top face, rectangle straddling the bend zone, cut
  await page.evaluate(() => { const V = window.jdcad.vp.nav.target.constructor; window.jdcad.vp.nav.setView(new V(0, 0, 1), new V(0, 1, 0), { face: true }); window.jdcad.vp.fitAll(); });
  await page.waitForTimeout(200);
  await S.run('sketch.create'); await page.waitForTimeout(250);
  await S.click([3, 2, T]); await page.waitForTimeout(700);
  console.log('sketch on face', JSON.stringify(await st()), await page.evaluate(() => window.jdcad.mode));
  await S.run('sk.rect'); await S.click([5.6, 1.75, T]); await S.click([6.4, 2.25, T]); await page.keyboard.press('Escape');
  await S.run('sketch.finish'); await page.waitForTimeout(700);
  await S.run('extrude'); await page.waitForTimeout(300);
  console.log('extrude pre-sel', await page.evaluate(() => JSON.stringify(window.jdcad.command.dlg.inputs.get('profiles').items.map(i => ({ k: i.kind, key: i.key, area: i.area, sketch: i.sketch })))));
  await S.click([6.2, 2.0, T]); await page.waitForTimeout(400);
  console.log('extrude sel', await page.evaluate(() => JSON.stringify(window.jdcad.command.dlg.inputs.get('profiles').items.map(i => ({ k: i.kind, key: i.key, area: i.area, sketch: i.sketch })))));
  await S.setField('Distance', '-0.25'); await page.waitForTimeout(300);
  await S.setSelect('Operation', 'cut');
  await h.shot('54-cut-flat');
  await S.ok(); await page.waitForTimeout(2000);
  console.log('cut', JSON.stringify(await st()));
  await S.run('sm.refold'); await page.waitForTimeout(500);
  await S.ok(); await page.waitForTimeout(3000);
  const bb = await page.evaluate(async (id) => { const app = window.jdcad; const mp = await app.kernel.call('massProps', { index: app.doc.marker - 1, bodyId: id }); return mp.bbox; }, bodyId);
  console.log('refold', JSON.stringify(await st()), JSON.stringify(bb));
  { const s = await st(); h.check(s.feats.length === 7 && s.feats.every((f) => /:ok$/.test(f)), 'unfold, cut across the bend and refold are ok'); }
  h.check(Math.abs(bb.max[0] - 6) < 1e-6 && Math.abs(bb.max[1] - 4) < 1e-6 && Math.abs(bb.max[2] - 1.5) < 1e-6, 'refolded tray is back to 6 x 4 x 1.5');
  await S.iso(); await page.waitForTimeout(300);
  await h.shot('55-refolded');
  await page.evaluate((id) => window.jdcad.enterFlatPattern(id), bodyId); await page.waitForTimeout(1500);
  const flat2 = await page.evaluate(() => { const d = window.jdcad.flat.data; return { size: d.size, bends: d.bends.length, holes: d.holes.length, warnings: d.warnings }; });
  console.log('flat after refold', JSON.stringify(flat2));
  h.check(flat2.bends === 4 && flat2.holes === 1 && Math.abs(flat2.size.w - flat1.size.w) < 1e-6, 'flat after refold keeps its size and shows the slot across the bend');
  await h.shot('56-refolded-flat');
} finally {
  console.log('logs:', h.logs.join('\n') || '(none)');
  h.check(h.logs.length === 0, 'no console errors or warnings');
  await h.close();
}
