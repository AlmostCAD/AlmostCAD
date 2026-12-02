import { launch } from './harness.mjs';
import { steps } from './steps.mjs';
const h = await launch();
const { page } = h;
const S = steps(page);
await S.box(8, 4, 2);
console.log('box', JSON.stringify(await S.state()), 'vol', await S.vol());
h.near(await S.vol(), 64, 1e-6, 'box volume');
const allOk = async (n) => { const st = await S.state(); return st.feats.length === n && st.feats.every((f) => /:ok$/.test(f)); };
await S.iso(); await page.waitForTimeout(300);
await h.shot('10-iso');
// orbit with shift+middle drag
const c = await S.scr([4, 2, 1]);
await page.mouse.move(c.x, c.y);
await page.keyboard.down('Shift');
await page.mouse.down({ button: 'middle' });
await page.mouse.move(c.x + 120, c.y + 40, { steps: 8 });
await page.mouse.up({ button: 'middle' });
await page.keyboard.up('Shift');
await page.waitForTimeout(200);
await h.shot('11-orbited');
// wheel zoom
await page.mouse.move(c.x, c.y);
await page.mouse.wheel(0, -400);
await page.waitForTimeout(200);
await h.shot('12-zoomed');
await S.iso(); await page.waitForTimeout(300);
// fillet the 4 vertical edges: pick edges at the box corners (vertical edges at x in {0,8}, y in {0,4})
await S.run('fillet'); await page.waitForTimeout(300);
for (const p of [[8, 0, 1], [0, 0, 1], [8, 4, 1]]) await S.click(p);
await page.waitForTimeout(300);
await S.setField('Radius', '1/2');
await page.waitForTimeout(800);
await h.shot('13-fillet-preview');
await S.ok();
console.log('fillet', JSON.stringify(await S.state()), 'vol', await S.vol(), 'expected', 64 - 3 * (0.25 - Math.PI * 0.25 / 4) * 2);
const vFillet = await S.vol();
h.check(await allOk(3), 'fillet is ok');
h.near(vFillet, 64 - 3 * (0.25 - Math.PI * 0.25 / 4) * 2, 1e-6, 'all three picked edges are filleted');
await h.shot('14-filleted');
// shell from top face
await S.run('shell'); await page.waitForTimeout(300);
await S.click([4, 2, 2]);
await S.setField('Inside Thickness', '1/8');
await page.waitForTimeout(800);
await S.ok();
console.log('shell', JSON.stringify(await S.state()), 'vol', await S.vol());
const vShell = await S.vol();
h.check(await allOk(4), 'shell is ok');
h.near(vShell, 9.355663151002492, 1e-4, 'shelled volume');
await h.shot('15-shelled');
// undo/redo
await page.keyboard.press('Control+z'); await page.waitForTimeout(1200);
console.log('undo', JSON.stringify(await S.state()), 'vol', await S.vol());
h.near(await S.vol(), vFillet, 1e-9, 'Ctrl+Z restores the filleted body');
await page.keyboard.press('Control+y'); await page.waitForTimeout(1200);
console.log('redo', JSON.stringify(await S.state()), 'vol', await S.vol());
h.near(await S.vol(), vShell, 1e-9, 'Ctrl+Y restores the shell');
// edit the extrude distance via parameters (change d of extrude)
const pname = await page.evaluate(() => window.jdcad.doc.features.find(f => f.type === 'extrude').d1Param);
await page.evaluate(async (n) => { const app = window.jdcad; await app.commit('p', (d) => d.setParamExpr(n, '3 in'), 0); }, pname);
await page.waitForTimeout(1500);
console.log('param edit', JSON.stringify(await S.state()), 'vol', await S.vol());
h.check(await allOk(4), 'every feature ok after the parameter edit');
h.near(await S.vol(), 12.222746923367293, 1e-4, 'shelled volume with a 3 in extrude');
await h.shot('16-param-edit');

// ---------------------------------------------------------------- a fillet that fails names its edges;
// Radius Type: Variable (start, end, points along the edge) and Chord Length. Two fresh parts beside the box
// (set up through the automation calls), then the Fillet dialog worked as a user would.
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const part = async (x0, t) => {
  const sk = await call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r', corner: [x0, 0], size: [4, 2] }] });
  const ex = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk.result?.sketch }, d1: `${t} in`, op: 'new' } });
  h.check(ex.ok, `a 4 x 2 x ${t} part at x ${x0} (${ex.error || ex.result.bodies_created})`);
  const id = await page.evaluate((x) => [...window.jdcad.vp.bodies.values()].find((b) => Math.abs(b.mesh.geometry.boundingBox.min.x - x) < 1e-6)?.id, x0);
  return { id, name: ex.result?.bodies_created?.[0] };
};
const { id: block, name: blockName } = await part(12, 1);
const { id: plate, name: plateName } = await part(20, 0.375);
await S.iso(); await page.waitForTimeout(200);
// the view on the two new parts (the whole scene is 24 in across: their edges would be small to click)
await page.evaluate(([a, b]) => {
  const vp = window.jdcad.vp;
  const box = vp.bodies.get(a).mesh.geometry.boundingBox.clone().union(vp.bodies.get(b).mesh.geometry.boundingBox);
  vp.fitBox(box);
}, [block, plate]);
await page.waitForTimeout(400);
const volOf = (id) => page.evaluate(async (id) => (await window.jdcad.kernel.call('massProps', { index: window.jdcad.doc.marker - 1, bodyId: id })).volume, id);
const dlgState = () => page.evaluate(() => {
  const m = document.querySelector('.cmd-dialog .msg');
  const vp = window.jdcad.vp;
  return { msg: m && m.style.display !== 'none' ? m.textContent : '', problem: vp.hl.problem.map((p) => ({ body: p.bodyId, i: p.i })), red: vp.groups.highlight.children.filter((c) => c.userData.problem).length, edges: window.jdcad.command?.edges?.items.length ?? null };
});
const edgeSig = (body, i) => page.evaluate(async ([b, i]) => (await window.jdcad.kernel.call('sig', { index: window.jdcad.doc.marker - 1, bodyId: b, kind: 'edge', i })).sig, [body, i]);
const nFeats = async () => (await S.state()).feats.length;

// a 1/2 fillet on a 3/8 plate's two vertical front edges and its two long top edges: the long ones can't take it
await S.run('fillet'); await page.waitForTimeout(300);
for (const p of [[20, 0, 0.19], [22, 0, 0.375], [24, 0, 0.19], [22, 2, 0.375]]) await S.click(p);
await S.setField('Radius', '1/2');
await page.waitForFunction(() => window.jdcad.vp.hl.problem.length > 0, null, { timeout: 60000 }).catch(() => {});
let ds = await dlgState();
console.log('failed fillet', JSON.stringify(ds));
h.check(ds.msg === 'These 2 edges can\'t take a 1/2" fillet: the radius is bigger than the faces beside them allow', `the dialog says which edges and why (${ds.msg})`);
h.check(ds.problem.length === 2 && ds.red === 2 && ds.problem.every((p) => p.body === plate), 'the 2 edges are lit red on the plate');
const redSigs = await Promise.all(ds.problem.map((p) => edgeSig(p.body, p.i)));
h.check(redSigs.every((s) => s.t === 'LINE' && Math.abs(s.s[2] - 0.375) < 1e-9 && Math.abs(s.e[2] - 0.375) < 1e-9 && Math.abs(Math.abs(s.e[0] - s.s[0]) - 4) < 1e-9), 'the red ones are the two long top edges');
h.check(ds.edges === 4, 'the rest of the selection is kept (4 edges in the box)');
await h.shot('17-fillet-failed-edges');
// Ctrl + click the red ones out: the vertical edges take the 1/2 fillet, the red is gone
for (const p of [[22, 0, 0.375], [22, 2, 0.375]]) await S.click(p, { modifiers: ['Control'] });
await page.waitForFunction(() => window.jdcad.vp.hl.problem.length === 0 && window.jdcad.command?.edges?.items.length === 2, null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(800);
ds = await dlgState();
h.check(ds.edges === 2 && ds.problem.length === 0 && ds.red === 0 && !ds.msg, `the two red edges taken out: nothing red, no message (${JSON.stringify(ds)})`);
await S.ok();
h.check((await S.state()).feats.at(-1) === 'fillet:ok', 'the fillet on the two vertical edges is ok');
h.near(await volOf(plate), 3 - 2 * (1 - Math.PI / 4) * 0.25 * 0.375, 1e-6, 'two 1/2 fillets on 3/8 tall edges');

// Variable: Start 1/4, End 1/2, a point from Add Point, another by a click on the picked edge
const vBlock0 = await volOf(block);
await S.run('fillet'); await page.waitForTimeout(300);
await S.click([14, 2, 1]);
await S.setSelect('Radius Type', 'variable');
await S.setField('Start Radius', '1/4');
await S.setField('End Radius', '1/2');
await page.click('.cmd-dialog .btn.small:has-text("Add Point")');
await page.waitForFunction(() => document.querySelectorAll('#overlay .member-lbl').length === 3, null, { timeout: 30000 }).catch(() => {});
const varState = () => page.evaluate(() => {
  const c = window.jdcad.command;
  return { n: c.nPoints, pts: c.slots.slice(0, c.nPoints).map((s) => [s.t.expr, s.r.expr]), tags: [...document.querySelectorAll('#overlay .member-lbl')].map((e) => e.textContent).sort(), shown: [...document.querySelectorAll('.cmd-dialog .drow > label')].filter((l) => l.offsetParent).map((l) => l.textContent) };
});
let vs = await varState();
console.log('variable', JSON.stringify(vs));
h.check(vs.n === 1 && vs.pts[0][0] === '0.5' && vs.pts[0][1] === '3/8"', `Add Point: halfway along at the radius halfway between (${JSON.stringify(vs.pts)})`);
h.check(JSON.stringify(vs.tags) === JSON.stringify(['End · 1/2"', 'Point 1 · 3/8"', 'Start · 1/4"']), `the canvas tags the start, the end and the point (${vs.tags})`);
h.check(['Radius Type', 'Start Radius', 'End Radius', 'Point 1 Radius', 'Point 1 Position'].every((l) => vs.shown.includes(l)) && !vs.shown.includes('Radius') && !vs.shown.includes('Chord Length'), `Variable's rows (${vs.shown})`);
// the edge runs one way or the other: a click a quarter of the way from its x = 12 end lands at 0.25 or 0.75
await S.click([13, 2, 1]);
await page.waitForFunction(() => window.jdcad.command?.nPoints === 2, null, { timeout: 30000 }).catch(() => {});
vs = await varState();
h.check(vs.n === 2 && ['0.25', '0.75'].includes(vs.pts[1][0]) && vs.pts[1][1] === (vs.pts[1][0] === '0.25' ? '5/16"' : '7/16"'), `a click on the picked edge adds a point there (${JSON.stringify(vs.pts)})`);
await h.shot('18-fillet-variable');
await page.waitForTimeout(800);
await S.ok();
const vf = await page.evaluate(() => window.jdcad.doc.features.at(-1));
h.check((await S.state()).feats.at(-1) === 'fillet:ok' && vf.radiusType === 'variable' && vf.points.length === 2 && vf.r2Param, 'one timeline feature with its Variable values');
const vVar = await volOf(block);
const K = 1 - Math.PI / 4;
h.check(vVar < 8 - K * 0.0625 * 4 && vVar > 8 - K * 0.25 * 4, `between a 1/4 and a 1/2 fillet all along (${vVar})`);
// edit it: the dialog comes back with its type, sizes and points, the edge lit; switched to Chord Length 1/2
await page.evaluate((id) => { window.jdcad.editFeature(id); }, vf.id);
await page.waitForFunction(() => window.jdcad.command?.def?.id === 'fillet' && window.jdcad.vp.hl.sel.length === 1, null, { timeout: 30000 }).catch(() => {});
const es = await page.evaluate(() => { const c = window.jdcad.command; return { type: c.type.value, start: c.rStart.expr, end: c.rEnd.expr, n: c.nPoints, lit: window.jdcad.vp.hl.sel.map((s) => Number.isInteger(s.i)) }; });
h.check(es.type === 'variable' && es.start === '1/4' && es.end === '1/2' && es.n === 2 && es.lit.join() === 'true', `EDIT FILLET restores Variable (${JSON.stringify(es)})`);
await S.setSelect('Radius Type', 'chord');
await S.setField('Chord Length', '1/2');
await S.ok();
const cf = await page.evaluate((id) => { const f = window.jdcad.doc.feature(id); const ps = window.jdcad.doc.data.params; return { f, left: Object.values(ps).filter((p) => p.owner === id).length }; }, vf.id);
h.check(cf.f.radiusType === 'chord' && !cf.f.points && !cf.f.r2Param && cf.left === 1, `Chord Length keeps only its own parameter (${JSON.stringify(cf.f)}, ${cf.left})`);
h.near(await volOf(block), 8 - K * 0.125 * 4, 1e-6, 'a 1/2 chord across the square edge = a 1/2 / sqrt 2 radius');
await page.keyboard.press('Control+z'); await page.waitForTimeout(1500);
h.near(await volOf(block), vVar, 1e-9, 'Ctrl+Z puts the variable fillet back');
await page.keyboard.press('Control+y'); await page.waitForTimeout(1500);
h.near(await volOf(block), 8 - K * 0.125 * 4, 1e-9, 'Ctrl+Y the chord length fillet');
h.near(vBlock0, 8, 1e-9, 'the block was 4 x 2 x 1 before its fillet');

// a chamfer too big for the plate says it the same way and lights the same edges; Cancel takes the red away
await S.run('chamfer'); await page.waitForTimeout(300);
for (const p of [[22, 0, 0.375], [22, 2, 0.375]]) await S.click(p);
await S.setField('Distance', '1/2');
await page.waitForFunction(() => window.jdcad.vp.hl.problem.length === 2, null, { timeout: 60000 }).catch(() => {});
ds = await dlgState();
h.check(ds.msg === 'These 2 edges can\'t take a 1/2" chamfer: the distance is bigger than the faces beside them allow' && ds.red === 2 && ds.edges === 2, `the chamfer names its 2 edges (${JSON.stringify(ds)})`);
await page.click('.cmd-dialog .fpanel-foot .btn:not(.primary)'); await page.waitForTimeout(500);
h.check(await page.evaluate(() => window.jdcad.vp.hl.problem.length === 0 && !window.jdcad.vp.groups.highlight.children.some((c) => c.userData.problem)), 'Cancel takes the red away');
h.check(await nFeats() === 10, `the timeline: 2 more parts (sketch + extrude each) and 2 fillets (${await nFeats()})`);

// AI control: the Radius Type and the points are inputs of add_feature; a failure names its edges by find_geometry's numbers
const desc = await call('describe_command', { command: 'fillet' });
const ins = Object.fromEntries((desc.result?.inputs || []).map((x) => [x.id, x]));
// (0.113.0: Asymmetric is a fourth Radius Type, a contract changed on purpose)
h.check(desc.ok && ins.type?.options?.map((o) => o.label).join() === 'Constant,Chord Length,Variable,Asymmetric' && ['r', 'chord', 'rStart', 'rEnd', 'points'].every((k) => ins[k]) && ins.points.shown === false && !ins.p1r, `describe_command lists Radius Type and its inputs, the points as one list (${Object.keys(ins)})`);
const bad = await call('add_feature', { command: 'fillet', inputs: { edges: { body: plateName, edges: { parallel: [1, 0, 0] } }, r: '1/2 in' } });
h.check(!bad.ok && new RegExp(`^Fillet failed: These 4 edges can't take a 1/2" fillet: the radius is bigger than the faces beside them allow \\(edges that broke it: ${plateName} edges \\d+, \\d+, \\d+, \\d+\\)\\. It was removed again`).test(bad.error || ''), `add_feature names the edges that broke it (${bad.error})`);
h.check(await nFeats() === 10, 'the failed fillet was taken off again');
const ai = await call('add_feature', { command: 'fillet', inputs: { edges: { body: blockName, edge: { near: [14, 0, 1] } }, type: 'variable', rStart: '1/8 in', rEnd: '1/4 in', points: [{ position: 0.5, radius: '3/16 in' }] } });
const af = await page.evaluate(() => { const f = window.jdcad.doc.features.at(-1); const p = window.jdcad.doc.data.params; return { type: f.radiusType, start: p[f.rParam]?.expr, end: p[f.r2Param]?.expr, pts: (f.points || []).map((x) => [p[x.tParam]?.expr, p[x.rParam]?.expr]) }; });
h.check(ai.ok && ai.result.feature.status === 'ok' && af.type === 'variable' && af.start === '1/8 in' && af.end === '1/4 in' && JSON.stringify(af.pts) === '[["0.5","3/16 in"]]', `add_feature makes a variable fillet with a point (${ai.error || JSON.stringify(af)})`);

// the failed previews' own words in the kernel's log are expected (2 red edges, then 1 after the first Ctrl + click, the
// chamfer's 2, the 4 the AI's fillet broke on); nothing else may be logged. (0.114.0: on a loaded machine the chamfer's
// preview can run while "1/2" is half typed, at 1": the same words for the same edges)
const logs = h.logs.filter((l) => !/^\[warning\] \[feature\] (fillet|chamfer) Error: (These \d edges|This edge) can't take a (1\/2|1)" (fillet|chamfer)/.test(l));
console.log('logs:', logs.join('\n') || '(none)');
h.check(logs.length === 0, 'no console errors or warnings');
await h.close();
