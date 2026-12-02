// Sheet metal UI flow: base flange from a sketch, edge flange, hem, flat pattern + DXF export, rules dialog.
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';
import fs from 'node:fs';
const h = await launch();
const { page } = h;
const S = steps(page);
const st = () => page.evaluate(() => { const a = window.jdcad; return { mode: a.mode, tab: a.tab, feats: a.doc.features.map(f => f.type + ':' + (a.regen.status.get(f.id)?.status || '?') + (a.regen.status.get(f.id)?.message ? '(' + a.regen.status.get(f.id).message + ')' : '')), bodies: (a.bodyList || []).map(b => b.id + '/' + b.kind) }; });
// find an edge of a body whose segment midpoint is near p (displayed edge data)
const edgeNear = (bodyId, p) => page.evaluate(([bodyId, p]) => {
  const b = window.jdcad.vp.bodies.get(bodyId); const d = b.data; let best = null;
  for (let ei = 0; ei < d.edgeRanges.length / 2; ei++) {
    const s = d.edgeRanges[ei * 2], c = d.edgeRanges[ei * 2 + 1]; if (s < 0) continue;
    const a = [d.edgePositions[s * 3], d.edgePositions[s * 3 + 1], d.edgePositions[s * 3 + 2]];
    const e = [d.edgePositions[(s + c - 1) * 3], d.edgePositions[(s + c - 1) * 3 + 1], d.edgePositions[(s + c - 1) * 3 + 2]];
    const m = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2, (a[2] + e[2]) / 2];
    const dd = Math.hypot(m[0] - p[0], m[1] - p[1], m[2] - p[2]);
    if (!best || dd < best.d) best = { i: ei, d: dd, m };
  }
  return best;
}, [bodyId, p]);
try {
  // SHEET METAL tab
  await page.click('.tb-tab:has-text("SHEET METAL")').catch(async () => { await page.evaluate(() => window.jdcad.setTab('sheet')); });
  await page.waitForTimeout(200);
  console.log('tab', JSON.stringify(await st()));
  await h.shot('40-sheet-tab');
  // sketch 6x4 rectangle on XY with exact dims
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
  // base flange from the profile
  await S.run('sm.flange'); await page.waitForTimeout(300);
  await S.click([3, 2, 0]); await page.waitForTimeout(500);
  await h.shot('41-base-flange-dialog');
  await S.ok();
  console.log('base flange', JSON.stringify(await st()), 'vol', await S.vol(0));
  h.near(await S.vol(0), 0.9504, 1e-6, 'base flange volume (6 x 4 x 0.0396)');
  const bodyId = await page.evaluate(() => window.jdcad.bodyList[0].id);
  const T = await page.evaluate((id) => window.jdcad.bodyList.find(b => b.id === id).meta.sheet.T, bodyId);
  // edge flange on the x=6 top edge
  await S.iso(); await page.waitForTimeout(300);
  await S.run('sm.flange'); await page.waitForTimeout(300);
  let e = await edgeNear(bodyId, [6, 2, T]);
  await page.evaluate(([bodyId, i]) => window.jdcad.command.dlg.pickItem({ kind: 'edge', bodyId, i }), [bodyId, e.i]);
  await page.waitForTimeout(800);
  await S.setField('Height', '1.5');
  await page.waitForTimeout(800);
  await h.shot('42-edge-flange-preview');
  await S.ok();
  console.log('edge flange', JSON.stringify(await st()), 'vol', await S.vol(0));
  h.near(await S.vol(0), 1.177688999806961, 1e-5, 'volume with the 1.5 in edge flange');
  // hem on the y=0 top edge
  await S.run('sm.hem'); await page.waitForTimeout(300);
  e = await edgeNear(bodyId, [3, 0, T]);
  await page.evaluate(([bodyId, i]) => window.jdcad.command.dlg.pickItem({ kind: 'edge', bodyId, i }), [bodyId, e.i]);
  await page.waitForTimeout(800);
  // (0.102.0) the six types: the size rows follow the type picked; a teardrop previews, then back to Flat
  const hemRows = () => page.evaluate(() => ['Length', 'Gap', 'Angle', 'Radius', 'Setback'].filter((l) => { const r = document.querySelector(`.cmd-dialog .drow:has(label[title="${l}"])`); return r && r.style.display !== 'none'; }).join(', '));
  const types = await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow:has(label[title="Type"]) select option')].map((o) => o.textContent).join(', '));
  h.check(types === 'Flat, Open, Rolled, Teardrop, Rope, Double', `Hem offers six types (${types})`);
  h.check(await hemRows() === 'Length', 'a flat hem asks for its Length only');
  await S.setSelect('Type', 'teardrop'); await page.waitForTimeout(1500);
  const tear = await page.evaluate(() => { const m = document.querySelector('.cmd-dialog .msg'); return { msg: m && m.style.display !== 'none' ? m.textContent : '', error: !!m && m.style.display !== 'none' && m.classList.contains('error'), ok: !document.querySelector('.cmd-dialog .btn.primary').disabled }; });
  // (it reaches the flange at the corner: shortened, said as a warning)
  h.check(await hemRows() === 'Length, Gap, Radius' && tear.ok && !tear.error, `a teardrop asks for Length, Gap and Radius and previews (${JSON.stringify(tear)})`);
  await h.shot('43a-hem-teardrop-preview');
  await S.setSelect('Type', 'flat'); await page.waitForTimeout(800);
  await S.ok();
  console.log('hem', JSON.stringify(await st()));
  { const s = await st(); h.check(s.feats.length === 4 && /^smHem:(ok|warn)/.test(s.feats[3]) && s.feats.slice(0, 3).every((f) => /:ok$/.test(f)), 'hem added on the flange'); }
  await S.iso(); await page.waitForTimeout(300);
  await h.shot('43-flange-hem');
  // flat pattern from the top face
  await S.run('sm.flat'); await page.waitForTimeout(200);
  const top = await S.scr([2, 2, T]);
  await page.mouse.move(top.x, top.y); await page.waitForTimeout(100);
  await page.mouse.click(top.x, top.y); await page.waitForTimeout(1500);
  const flat = await page.evaluate(() => { const a = window.jdcad; const d = a.flat?.data; return { mode: a.mode, size: d?.size, bends: d?.bends.map(b => [Math.round(b.angle), b.up]), warnings: d?.warnings, holes: d?.holes.length }; });
  console.log('flat', JSON.stringify(flat));
  h.check(flat.mode === 'flat' && flat.bends?.length === 2 && !flat.warnings?.length, 'flat pattern with 2 bends and no warnings');
  h.near(flat.size?.w, 7.431173089739153, 1e-4, 'flat width'); h.near(flat.size?.h, 4.481247073664097, 1e-4, 'flat height');
  await h.shot('44-flat-pattern');
  // DXF export through the dialog (browser fallback = download)
  await S.run('flat.exportDxf'); await page.waitForTimeout(300);
  await h.shot('45-dxf-dialog');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('.modal .btn.primary')]);
  const p = await dl.path();
  const dxf = fs.readFileSync(p, 'utf8');
  const layers = [...new Set([...dxf.matchAll(/\n\s*8\r?\n([A-Z_0-9]+)\r?\n/g)].map(m => m[1]))];
  console.log('dxf bytes', dxf.length, 'layers', layers.join(','), 'LINE', (dxf.match(/\nLINE\r?\n/g) || []).length, 'ARC', (dxf.match(/\nARC\r?\n/g) || []).length);
  fs.writeFileSync('scratch/flow4.dxf', dxf);
  h.check(layers.includes('OUTER_PROFILES') && layers.includes('BEND_UP') && (dxf.match(/\nLINE\r?\n/g) || []).length >= 6, 'DXF has the outline and bend layers');
  // finish
  await S.run('flat.finish'); await page.waitForTimeout(400);
  console.log('after finish', JSON.stringify(await st()));
  // rules dialog: change thickness of the design rule to 16 ga
  await S.run('sm.rules'); await page.waitForTimeout(400);
  await h.shot('46-rules-dialog');
  const thick = await page.$('.smr-grid input.inp:not([disabled])');
  const inputs = await page.$$('.smr-grid input.inp');
  // inputs[0] = material, [1] = thickness
  await inputs[1].click({ clickCount: 3 }); await page.keyboard.type('0.0598 in'); await page.waitForTimeout(200);
  await page.click('.modal .btn.primary'); await page.waitForTimeout(2500);
  const T2 = await page.evaluate((id) => window.jdcad.bodyList.find(b => b.id === id)?.meta.sheet.T, bodyId);
  console.log('after rules edit T', T, '->', T2, JSON.stringify(await st()));
  h.near(T2, 0.0598, 1e-9, 'rules edit changes the thickness to 16 ga');
  void thick;
  // body context menu entries
  const menu = await page.evaluate((id) => window.jdcad.bodyMenu(id).filter(Boolean).map(i => i.label || (i.sep ? '-' : '')), bodyId);
  console.log('body menu', menu.join(' | '));
  h.check(menu.includes('Create Flat Pattern') && menu.includes('Export Flat Pattern DXF…'), 'sheet body menu has the flat pattern entries');
  await page.evaluate(() => window.jdcad.browser?.render?.());
  await h.shot('47-after-rules');
} finally {
  console.log('logs:', h.logs.join('\n') || '(none)');
  h.check(h.logs.length === 0, 'no console errors or warnings');
  await h.close();
}
