import { launch } from './harness.mjs';
import { steps } from './steps.mjs';
const h = await launch();
const { page } = h;
const S = steps(page);
try {
const skInfo = () => page.evaluate(() => { const ed = window.jdcad.sketch; if (!ed) return null; const sk = ed.sk; const c = {}; for (const e of Object.values(sk.ents)) c[e.t] = (c[e.t] || 0) + 1; return { counts: c, cons: sk.cons.map(k => k.t).join(','), dims: sk.dims.map(d => d.t).join(','), regions: ed.regions.length, dof: ed.lastSolve?.dof, ok: ed.lastSolve?.ok }; });
// sketch on XY
await S.run('sketch.create'); await page.waitForTimeout(200);
await S.click([4, 3, 0]); await page.waitForTimeout(600);
// line chain making an L shape, closing on first point
await S.run('sk.line');
for (const p of [[0, 0, 0], [6, 0, 0], [6, 2, 0], [2, 2, 0], [2, 5, 0], [0, 5, 0], [0, 0, 0]]) await S.click(p);
console.log('L shape', JSON.stringify(await skInfo()));
{ const i = await skInfo(); h.check(i.ok && i.regions === 1 && i.counts.line === 6 && i.counts.point === 6, 'L shape: 6 lines closing on the first point, one region'); }
await h.shot('20-lshape');
// circle with typed diameter
await S.run('sk.circle');
await S.click([6, -5, 0]);
const cs = await S.scr([7, -5, 0]);
await page.mouse.move(cs.x, cs.y); await page.waitForTimeout(100);
await page.keyboard.type('2');
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
console.log('circle', JSON.stringify(await skInfo()));
// 3-point arc
await S.run('sk.arc3');
await S.click([-12, 0, 0]); await S.click([-8, 0, 0]); await S.click([-10, 2, 0]);
console.log('arc', JSON.stringify(await skInfo()));
// crossing lines then trim
await S.run('sk.line');
await S.click([-12, -6, 0]); await S.click([-8, -2, 0]); await page.keyboard.press('Escape');
await S.run('sk.line');
await S.click([-12, -2, 0]); await S.click([-8, -6, 0]); await page.keyboard.press('Escape');
await S.run('sk.trim');
await S.click([-8.5, -2.5, 0]);
console.log('trim', JSON.stringify(await skInfo()));
await page.keyboard.press('Escape');
// sketch fillet at L corner (6,0): lines along x and y at that corner
await S.run('sk.fillet');
await S.click([4, 0, 0]); await S.click([6, 1, 0]);
console.log('fillet', JSON.stringify(await skInfo()));
await page.keyboard.press('Escape');
await h.shot('21-sketch-tools');
// constraints: select two lines and make them equal via selection
await page.evaluate(() => { const ed = window.jdcad.sketch; ed.sel.clear(); });
await S.click([1, 5, 0], { modifiers: [] });
await S.click([6, 1.5, 0], { modifiers: ['Control'] });
await S.run('sk.c.equal');
console.log('equal', JSON.stringify(await skInfo()));
// offset the circle outward by 1/2
await page.evaluate(() => window.jdcad.sketch.sel.clear());
await S.run('sk.offset');
await S.click([7, -5, 0]);
const os = await S.scr([7.6, -5, 0]);
await page.mouse.move(os.x, os.y); await page.waitForTimeout(150);
await page.keyboard.type('0.5'); await page.keyboard.press('Enter');
await page.waitForTimeout(300);
console.log('offset', JSON.stringify(await skInfo()));
{ const i = await skInfo(); h.check(i.ok && i.regions === 3 && i.counts.circle === 2 && i.counts.arc === 2, 'trim, fillet, equal and offset leave a solvable sketch with 3 regions'); }
await h.shot('22-offset');
await S.run('sketch.finish'); await page.waitForTimeout(800);
console.log('state', JSON.stringify(await S.state()));
// extrude the L profile 1 in
await S.run('extrude'); await page.waitForTimeout(200);
await S.click([1, 3.5, 0]); await page.waitForTimeout(300);
await S.setField('Distance', '1'); await S.ok();
// the consumed sketch is hidden: show it again from the browser eye
await page.click('.tree-row:has(.tn:text-is("Sketch1")) .vis'); await page.waitForTimeout(200);
// extrude the annulus between circle and offset ring
await S.run('extrude'); await page.waitForTimeout(200);
await S.click([7.25, -5, 0]); await page.waitForTimeout(300);
await S.setSelect('Operation', 'new');
await S.setField('Distance', '3'); await S.ok();
console.log('extrudes', JSON.stringify(await S.state()), await S.vol(0), await S.vol(1));
{ const st = await S.state(); h.check(st.bodies === 2 && st.feats.every((f) => /:ok$/.test(f)), 'two extrudes, two bodies'); }
h.near(await S.vol(0), 18.84504604468221, 1e-4, 'L extrude volume');
h.near(await S.vol(1), 11.780972450961725, 1e-4, 'ring extrude volume');
await S.iso(); await page.waitForTimeout(300);
await h.shot('23-two-extrudes');
// edit first extrude via timeline double-click
const items = await page.$$('.tl-item');
await items[1].dblclick();
await page.waitForTimeout(800);
await h.shot('24-edit-extrude');
await S.setField('Distance', '2');
await S.ok();
console.log('after edit', JSON.stringify(await S.state()), await S.vol(0));
h.near(await S.vol(0), 37.69009208936442, 1e-4, 'edited extrude (2 in) volume');
// roll the marker back to after the sketch
await page.evaluate(() => window.jdcad.timeline.setMarker(1));
await page.waitForTimeout(1200);
console.log('rolled back', JSON.stringify(await S.state()));
{ const st = await S.state(); h.check(st.bodies === 0 && st.feats.join() === 'sketch:ok,extrude:rolled,extrude:rolled', 'marker rolled back after the sketch'); }
await h.shot('25-rolled');
await page.evaluate(() => window.jdcad.timeline.setMarker(99));
await page.waitForTimeout(1200);
// save/open roundtrip
const text = await page.evaluate(() => window.jdcad.doc.serialize());
await page.evaluate(async (t) => { const { Doc } = await import('./app.js').catch(() => ({})); }, text).catch(() => {});
const re = await page.evaluate(async (t) => { const app = window.jdcad; const D = app.doc.constructor; const d = D.parse(t); await app.loadDoc(d); return { feats: app.doc.features.length, bodies: app.vp.bodies.size }; }, text);
console.log('reloaded', JSON.stringify(re), await S.vol(0), await S.vol(1));
h.check(re.feats === 3 && re.bodies === 2, 'save / open round trip keeps 3 features and 2 bodies');
h.near(await S.vol(0), 37.69009208936442, 1e-4, 'reopened L body volume');
h.near(await S.vol(1), 11.780972450961725, 1e-4, 'reopened ring volume');
// toolbox
await page.mouse.move(800, 500);
await page.keyboard.press('s'); await page.waitForTimeout(300);
await page.keyboard.type('fill'); await page.waitForTimeout(200);
await h.shot('26-toolbox');
await page.keyboard.press('Enter'); await page.waitForTimeout(400);
console.log('toolbox ->', JSON.stringify(await S.state()));
h.check((await S.state()).cmd === 'fillet', 'S toolbox search runs Fillet');
await page.keyboard.press('Escape'); await page.waitForTimeout(200);
// marking menu
await page.mouse.click(800, 500, { button: 'right' }); await page.waitForTimeout(300);
await h.shot('27-marking');
await page.keyboard.press('Escape');
// viewcube: click top face
const vc = await page.$('#viewcube-host canvas');
const box = await vc.boundingBox();
await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.32); await page.waitForTimeout(300);
await h.shot('28-viewcube-top');
const cam = await page.evaluate(() => { const n = window.jdcad.vp.nav; return { pitch: n.pitch, ortho: n.isOrtho }; });
console.log('after viewcube', JSON.stringify(cam));
h.check(cam.ortho === true, 'ViewCube top face gives the orthographic top view');
} finally {
console.log('logs:', h.logs.join('\n') || '(none)');
h.check(h.logs.length === 0, 'no console errors or warnings');
await h.close();
}
