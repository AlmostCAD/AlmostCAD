// 0.15.2 the open items of the 0.15.1 verifier, each asserted in the real app (FLOW32_ONLY=5,6 runs only those sections):
//  1 hole positions on round parts are measured from the part's edge to the hole's centre (a collar FRONT read 7/16 for 15/16),
//    and no automatic dimension ends on a stray point
//  2 a body with a cylinder tangent to a flat face of its own body: its drawing does not stop the geometry engine
//  3 drawing_dimensions add ends on the centre of a cross hole in a round tube (a hole known only by its wall)
//  4 while the engine keeps stopping, get_state says so and the tools that read the geometry answer plainly; undo puts it right
//  5 a cut that removes nothing is a warning (timeline item, tooltip); a cut that takes material is ok
//  6 a cut made after a machine axis keeps the part's pose: its own drawing is still drawn as made
//  7 a face or edge picked on a part a machine axis has turned is found again wherever the axis puts the part: a sketch on that
//    face rides on the part (an open pocket on a tilted face, no skin over it), and a fillet on its edge holds
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const q = async (m, p) => { const r = await call(m, p); if (!r.ok) throw new Error(`${m}: ${r.error}`); return r.result; };
const idle = () => page.evaluate(async () => { await window.jdcad.live.idle(); await window.jdcad.automation.settle(); });
const fresh = async () => { await q('document', { action: 'new', discard_unsaved: true }); await idle(); };
const restarts = () => page.evaluate(() => window.jdcad.kernel.restarts);
const toasts = () => page.evaluate(() => window.__toasts.slice());
const engineReady = () => page.evaluate(async () => { await window.jdcad.kernel.waitReady(); await window.jdcad.kernel.rebuilt; });
const watchdog = setTimeout(async () => { console.log('FAIL watchdog: flow32 took more than 10 minutes'); try { await h.close(); } catch { /* */ } process.exit(1); }, 600000);
process.on('SIGTERM', async () => { try { await h.close(); } catch { /* */ } process.exit(1); });
const only = (process.env.FLOW32_ONLY || '').split(',').filter(Boolean);
const section = async (n, name, fn) => {
  if (only.length && !only.includes(String(n))) return;
  console.log(`---- ${n} ${name}`);
  try { await fn(); } catch (e) { check(false, `section ${n} threw: ${e.stack || e.message}`); }
};
// every toast the app shows, whatever its timeout
await page.evaluate(() => {
  window.__toasts = [];
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList?.contains('toast')) window.__toasts.push({ text: n.textContent.trim(), cls: n.className }); }).observe(document.body, { childList: true, subtree: true });
});

// ---------------------------------------------------------------- modelling helpers
const sketch = async (plane, geometry) => { const r = await q('create_sketch', { plane, geometry }); return { sketch: r.sketch, names: r.names || {} }; };
const extrude = (sk, inputs) => q('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk.sketch }, ...inputs } });
const named = async (res, name) => { const id = res?.bodies_created?.[0]; if (!id) throw new Error(`${name}: no body was made`); await q('rename', { body: id, name }); };
const box = async (name, corner, size, dist) => named(await extrude(await sketch('XY', [{ type: 'rectangle', id: name, corner, size, dimension: false }]), { d1: dist, op: 'new' }), name);
const BAR_Y = 13; // the round parts are revolved about the line y = 13, as the push bar concepts build them
const tube = async (name, x0, x1, ri, ro) => {
  const sk = await sketch('XY', [{ type: 'polyline', id: 'p', points: [[x0, BAR_Y + ri], [x1, BAR_Y + ri], [x1, BAR_Y + ro], [x0, BAR_Y + ro]], closed: true, dimension: false }, { type: 'line', id: 'ax', from: [-30, BAR_Y], to: [30, BAR_Y], construction: true }]);
  await named(await q('add_feature', { command: 'revolve', inputs: { profiles: { sketch: sk.sketch }, axis: { sketch: sk.sketch, curve: sk.names.ax }, mode: 'full', op: 'new' } }), name);
};
const xzPlane = async (d) => (await q('add_feature', { command: 'plane.offset', inputs: { base: 'XZ', d: `${d} in` } })).feature.name;
const holeAlongZ = async (x, d) => extrude(await sketch('XY', [{ type: 'circle', id: 'b', center: [x, BAR_Y], diameter: d, dimension: false }]), { direction: 'symmetric', d1: '2.5 in', symWhole: true, op: 'cut' });
const holesAlongY = async (xs, d, y, thick) => extrude(await sketch({ plane: await xzPlane(-y) }, xs.map((x, k) => ({ type: 'circle', id: `h${k}`, center: [x, 0], diameter: d, dimension: false }))), { direction: 'symmetric', d1: `${thick} in`, symWhole: true, op: 'cut' });
const outerTube = async () => { // 1-1/2 OD x 1/8 wall x 9-29/32: a 25/64 pin hole through the near wall (along Y), a 21/64 bolt hole (along Z)
  await tube('Outer tube', -10.90625, -1, 5 / 8, 3 / 4);
  await holesAlongY([-1.75], 25 / 64, 12.3125, 0.225);
  await holeAlongZ(-10.40625, 21 / 64);
};
const collar = async () => { // ring 1-7/8 OD x 1-33/64 ID x 1-1/4 with a 13/16 boss below and a 5/8 hole up into the bore
  await tube('Collar', -2.375, -1.125, (1 + 33 / 64) / 2, 15 / 16);
  const pl = await xzPlane(-11.5625);
  await extrude(await sketch({ plane: pl }, [{ type: 'circle', id: 'b', center: [-1.75, 0], diameter: 13 / 16, dimension: false }]), { d1: '-0.625 in', op: 'join' });
  await extrude(await sketch({ plane: pl }, [{ type: 'circle', id: 't', center: [-1.75, 0], diameter: 5 / 8, dimension: false }]), { d1: `${-(12.35 - 11.5625)} in`, op: 'cut' });
};

// ---------------------------------------------------------------- what is on a sheet
const num = (t) => String(t).trim().split(/\s+/).reduce((s, w) => s + (w.includes('/') ? Number(w.split('/')[0]) / Number(w.split('/')[1]) : Number(w)), 0);
const dimList = async (drawing) => (await q('drawing_dimensions', { action: 'list', drawing })).dimensions;
const texts = (list) => list.map((d) => `${d.view}|${d.direction || d.kind}|${d.text}`);
/** The open sheet's views (lines drawn, the engine's complaint) and its number of dimensions. */
const sheetState = () => page.evaluate(() => {
  const w = window.jdcad.drawingWs;
  return { dims: w.sheet.dims.length, views: w.sheet.views.map((v) => { const d = w.viewData.get(v.id); return { label: v.label, lines: d ? (d.curves?.visible?.length || 0) + (d.curves?.hidden?.length || 0) : -1, error: d?.error || null, asMade: !!d?.asMade, posed: !!d?.pose, size: d?.bbox ? [d.bbox[2] - d.bbox[0], d.bbox[3] - d.bbox[1]] : null }; }) };
});
const drawn = (s) => s.views.filter((v) => v.lines > 0 && !v.error).length;
/** Each linear dimension of the open sheet: where its two ends sit against the part's extent (END), a hole's centre (CENTRE) or neither (STRAY). */
const ends = (bb) => page.evaluate((bb) => {
  const w = window.jdcad.drawingWs, names = new Map(w.sheet.views.map((v) => [v.id, v.label]));
  return w.sheet.dims.filter((d) => d.kind === 'linear' && (d.orient === 'h' || d.orient === 'v')).map((d) => {
    const fr = w.viewData.get(d.view).frame, ax = d.orient === 'h' ? fr.x : fr.y, k = d.orient === 'h' ? 0 : 1, proj = [];
    for (const x of [bb.min[0], bb.max[0]]) for (const y of [bb.min[1], bb.max[1]]) for (const z of [bb.min[2], bb.max[2]]) proj.push(x * ax[0] + y * ax[1] + z * ax[2]);
    const lo = Math.min(...proj), hi = Math.max(...proj), centres = w.snaps.circles.filter((c) => c.view === d.view && c.body).map((c) => c.c[k]);
    const kind = (a) => (Math.abs(a.p[k] - lo) < 2e-3 || Math.abs(a.p[k] - hi) < 2e-3 ? 'END' : centres.some((c) => Math.abs(c - a.p[k]) < 2e-3) ? 'CENTRE' : 'STRAY');
    return { view: names.get(d.view), orient: d.orient, a: kind(d.a), b: kind(d.b), at: [d.a.p[k], d.b.p[k]] };
  });
}, bb);

const VIEW_AXES = { 'FRONT VIEW': [0, 2], 'TOP VIEW': [0, 1] }; // the model axes (x, y, z = 0, 1, 2) a view's horizontal and vertical run along
/** A round part's drawing with dimensions: each hole's position as printed against the model's true distance (from the left end
 *  and up from the bottom edge), and no dimension ending on a stray point. holes: view -> the hole's centre [x, y, z].
 *  The sheet prints to 1/128, so a stray point even 1/32 inside the outline (0.15.1: 23/32 for 3/4) shows in the text. */
async function roundPart(name, holes) {
  const bb = (await q('get_body', { body: name })).bbox;
  await q('create_drawing', { name, bodies: [name], base_view: 'front', top: true, side: true, iso: false, dimensions: true, linear_precision: '1/128' });
  const list = await dimList(name);
  console.log(`INFO  ${name}: ${list.map((d) => `${d.view[0]}:${d.text}`).join(' ')}`);
  for (const [view, c] of Object.entries(holes)) {
    const [iu, iv] = VIEW_AXES[view];
    for (const [dir, what, want] of [['horizontal', 'from the left end', c[iu] - bb.min[iu]], ['vertical', 'up from the bottom edge', c[iv] - bb.min[iv]]]) {
      const got = list.filter((d) => d.view === view && d.direction === dir).map((d) => d.text);
      check(got.some((t) => Math.abs(num(t) - want) <= 1 / 256 + 1e-9), `${name} ${view}: the hole's place ${what} is ${want} in the model and the sheet prints it (${got.join(', ')})`);
    }
  }
  const stray = (await ends(bb)).filter((e) => e.a === 'STRAY' || e.b === 'STRAY');
  check(stray.length === 0, `${name}: no dimension ends on a stray point (${JSON.stringify(stray)})`);
}

try {
  // ---------------------------------------------------------------- 1 round parts: positions from the right point
  await section(1, 'round parts: hole positions measured from the part\'s edge', async () => {
    await fresh();
    await collar();
    await roundPart('Collar', { 'FRONT VIEW': [-1.75, BAR_Y, 0] }); // 0.15.1 printed 7/16 for the 15/16 up
    await fresh();
    await outerTube();
    await roundPart('Outer tube', { 'FRONT VIEW': [-1.75, BAR_Y, 0], 'TOP VIEW': [-10.40625, BAR_Y, 0] }); // 0.15.1 measured 23/32 there and printed 3/4
  });

  // ---------------------------------------------------------------- 2 a cylinder tangent to a flat face of its own body
  await section(2, 'the tangent trap: a drawing does not leave the design out of the engine', async () => {
    const qn = (v) => `${+Number(v).toFixed(9)} in`;
    const ex = (sk, z0, len, op) => extrude(sk, { start: 'offset', offset: qn(z0), d1: qn(len), op });
    await fresh();
    await box('Plain box', [0, 0], [3, 2], 1);
    // a block with a cavity, a bed along its floor and a 3/8 post against the end wall whose edge is at the bed's face (gap 0)
    await named(await ex(await sketch('XY', [{ type: 'rectangle', id: 'r', corner: [20, 0], size: [4, 3], dimension: false }]), -0.75, 0.75, 'new'), 'Tangent post');
    await ex(await sketch('XY', [{ type: 'rectangle', id: 'r', corner: [20.125, 0.125], size: [3.75, 2.75], dimension: false }]), -0.625, 0.725, 'cut');
    await extrude(await sketch('YZ', [{ type: 'rectangle', id: 'r', corner: [1.0, -0.625], size: [0.5, 0.36], dimension: false }]), { start: 'offset', offset: qn(20.125), d1: '3.75 in', op: 'join' });
    await ex(await sketch('XY', [{ type: 'circle', id: 'p', center: [20.3, 1.6875], diameter: 0.375, dimension: false }]), -0.625, 0.625, 'join');
    const draw = async (name, body, wait) => {
      const r0 = await restarts();
      const res = await call('create_drawing', { name, bodies: [body], base_view: 'front', top: true, side: true, iso: false, dimensions: true });
      await page.waitForTimeout(wait); // a stop of the engine and its rebuild would show in this time
      await engineReady();
      return { res, restarts: (await restarts()) - r0, sheet: await sheetState() };
    };
    const intact = async (what) => {
      const st = await q('get_state'), ks = await page.evaluate(() => window.jdcad.kernel.call('stats'));
      check(!st.engine && st.timeline.every((t) => t.status === 'ok'), `${what}: get_state has no engine.stopped and every timeline item is ok (${st.timeline.map((t) => t.status).join(' ')})`);
      check(ks.states === st.timeline.length && ks.bodies === st.bodies.length, `${what}: the engine holds the whole design (${ks.states} of ${st.timeline.length} features, ${ks.bodies} bodies)`);
      check(!(await toasts()).some((t) => /keeps stopping/.test(t.text)), `${what}: no "keeps stopping" toast`);
    };
    let r = await draw('Plain box', 'Plain box', 800);
    check(r.res.ok && drawn(r.sheet) === 3 && r.sheet.dims > 0, `control: the plain box draws (${drawn(r.sheet)}/3 views, ${r.sheet.dims} dimensions)`);
    r = await draw('Tangent post', 'Tangent post', 4000);
    check(r.res.ok, `create_drawing answers${r.res.ok ? '' : `: ${r.res.error}`}`);
    // the fixed app prevents the stop (the body is cleaned for the projection): all three views are drawn, nothing under not_drawn
    check(r.res.ok && !r.res.result.not_drawn && drawn(r.sheet) === 3, `all three views are drawn, none listed under not_drawn (${r.sheet.views.map((v) => `${v.label}=${v.lines}${v.error ? ` [${v.error}]` : ''}`).join(', ')}; ${JSON.stringify(r.res.result?.not_drawn ?? 'none')})`);
    check(r.restarts === 0 && r.sheet.dims >= 4, `the engine was not stopped (restarts +${r.restarts}) and the dimensions are there (${r.sheet.dims})`);
    await intact('after the tangent post\'s drawing');
    r = await draw('Tangent post again', 'Tangent post', 1500);
    check(r.res.ok && !r.res.result.not_drawn && drawn(r.sheet) === 3 && r.restarts === 0, `a second drawing of the same body works (${drawn(r.sheet)}/3 views, restarts +${r.restarts})`);
    r = await draw('Plain box again', 'Plain box', 1500);
    check(r.res.ok && drawn(r.sheet) === 3 && r.sheet.dims > 0 && r.restarts === 0, `and a drawing of another body (${drawn(r.sheet)}/3 views, ${r.sheet.dims} dimensions, restarts +${r.restarts})`);
    await intact('after the three drawings');
  });

  // ---------------------------------------------------------------- 3 add: a hole known only by its wall
  await section(3, 'drawing_dimensions add on a hole known only by its wall', async () => {
    await fresh();
    await tube('Row tube', -7, 10.90625, 7 / 16, 9 / 16); // 1-1/8 OD x 1/8 wall x 17-29/32 with 11 cross holes 25/64 at 1/2 pitch (along Y)
    await holesAlongY(Array.from({ length: 11 }, (_, k) => -3.75 + k * 0.5), 25 / 64, BAR_Y, 1.5);
    await q('create_drawing', { name: 'Row tube', bodies: ['Row tube'], base_view: 'front', top: true, side: true, iso: false, dimensions: false });
    // FRONT VIEW looks down the holes: their rims are splines, so each is known by its wall (a circle among the view's snaps, no vertex at the centre)
    const r = await call('drawing_dimensions', { action: 'add', drawing: 'Row tube', dims: [
      { view: 'FRONT VIEW', type: 'linear', a: [-7, BAR_Y, -0.5625], b: [-3.75, BAR_Y, 0], direction: 'horizontal', side: 'below' }, // the tube's end to the first hole's centre
      { view: 'FRONT VIEW', type: 'linear', a: [-3.75, BAR_Y, 0], b: [-3.25, BAR_Y, 0], direction: 'horizontal', side: 'above' },      // hole to hole
    ] });
    check(r.ok && r.result.added === 2 && !r.result.not_added, `both are added, none under not_added (${r.ok ? JSON.stringify({ added: r.result.added, not_added: r.result.not_added }) : r.error})`);
    const mine = (r.result?.dimensions || []).slice(-2);
    check(mine[0]?.kind === 'linear' && mine[0].direction === 'horizontal' && mine[0].text === '3 1/4', `the tube's end to the hole's centre reads 3 1/4 (${JSON.stringify(mine[0])})`);
    check(mine[1]?.text === '1/2', `hole centre to hole centre reads 1/2 (${mine[1]?.text})`);
    check(mine.length === 2 && mine.every((d) => d.follows_model && !d.orphaned), 'both are anchored to the model (they follow it)');
    const miss = await call('drawing_dimensions', { action: 'add', drawing: 'Row tube', dims: [{ view: 'FRONT VIEW', type: 'linear', a: [-7, BAR_Y, -0.5625], b: [-3.5, BAR_Y, 0.1], direction: 'horizontal' }] });
    check(!miss.ok && /no corner, edge middle, hole centre or centerline of FRONT VIEW is at that point/.test(miss.error || ''), `a point that is no hole centre is still refused (${miss.ok ? 'it was added' : miss.error})`);
  });

  // ---------------------------------------------------------------- 4 clear answers while the engine keeps stopping
  await section(4, 'the engine keeps stopping: clear answers, and undo puts the design back', async () => {
    const SAYS = /^The geometry engine keeps stopping on this design/;
    await fresh();
    await box('Plate', [0, 0], [6, 4], 2);
    const volume = (await q('get_body', { body: 'Plate' })).volume_in3;
    await extrude(await sketch('XY', [{ type: 'rectangle', id: 'st', corner: [20, 20], size: [1, 1], dimension: false }]), { d1: 1, op: 'new' }); // (no rename: one undo takes it off)
    const stopper = await page.evaluate(() => window.jdcad.doc.features.at(-1).id);
    const r0 = await restarts(), seen = (await toasts()).length;
    await page.evaluate((id) => { window.jdcad.kernel.initArgs.fatalFeature = id; }, stopper); // every new engine stops when it builds that feature
    await page.evaluate(() => window.jdcad.kernel.call('__fatalForTests').catch(() => null));
    await page.waitForFunction((r) => window.jdcad.kernel.restarts >= r + 3 && !window.jdcad.kernel.restarting, r0, { timeout: 120000 });
    await engineReady();
    await page.waitForTimeout(2500);
    check(await restarts() === r0 + 3, `the engine stopped, then twice more in its rebuilds, and was not rebuilt again by itself (restarts +${await restarts() - r0})`);
    const t = (await toasts()).slice(seen).filter((x) => /keeps stopping/.test(x.text));
    check(t.length === 1 && /error/.test(t[0].cls) && /Undo the last change/.test(t[0].text), `a red toast says it keeps stopping (${JSON.stringify(t)})`);
    const st = await call('get_state');
    check(st.ok && st.result.engine?.stopped === true && SAYS.test(st.result.engine.note || ''), `get_state answers with engine.stopped and a note (${JSON.stringify(st.result?.engine)})`);
    for (const [m, p] of [['get_body', { body: 'Plate' }], ['measure', { a: { body: 'Plate' } }], ['create_drawing', { name: 'While stopped', bodies: ['Plate'] }]]) {
      const x = await call(m, p);
      check(!x.ok && SAYS.test(x.error || ''), `${m} fails with the plain message (${x.ok ? 'it answered' : x.error})`);
    }
    // the way out the message names: undo the change (fatalFeature back to null); the whole design goes into the engine again
    await page.evaluate(() => { window.jdcad.kernel.initArgs.fatalFeature = null; });
    await ok('undo', {}, 'undo the stopper');
    const back = await q('get_state');
    check(!back.engine && back.bodies.length === 1 && back.timeline.every((x) => x.status === 'ok'), `get_state: no engine.stopped, the design is back (${back.bodies.length} body, ${back.timeline.map((x) => x.status).join(' ')})`);
    const gb = await call('get_body', { body: 'Plate' });
    check(gb.ok && Math.abs(gb.result.volume_in3 - volume) < 1e-9, `get_body works again (${gb.ok ? gb.result.volume_in3 : gb.error} vs ${volume})`);
    check(await restarts() === r0 + 3, 'without stopping the engine again');
    await ok('create_drawing', { name: 'Plate after the undo', bodies: ['Plate'] }, 'create_drawing works again');
  });

  // ---------------------------------------------------------------- 5 a cut that removes nothing warns
  await section(5, 'a cut that removes nothing is a warning', async () => {
    const MSG = 'The cut removes nothing: it does not reach into any body';
    await fresh();
    await q('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r', corner: 'origin', size: [4, 3] }, { type: 'circle', id: 'h', center: [2, 1.5], diameter: 1 }] });
    const plate = await q('add_feature', { command: 'extrude', inputs: { profiles: { sketch: (await q('get_state')).sketches.at(-1).name }, d1: '1/2 in', op: 'new' } });
    await q('rename', { body: plate.bodies_created[0], name: 'Plate' });
    const v0 = (await q('get_body', { body: 'Plate' })).volume_in3;
    const cut = async (center, diameter) => {
      await q('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'c', center, diameter, dimension: false }] });
      return ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: (await q('get_state')).sketches.at(-1).name }, d1: 1, op: 'cut' }, keep_on_error: true }, `cut Ø${diameter} at ${center}`);
    };
    const row = (id) => page.evaluate((i) => { const el = document.querySelector(`.tl-item[data-id="${i}"]`); const s = window.jdcad.regen.status.get(i) || {}; return el && { cls: el.className, shadow: getComputedStyle(el).boxShadow, inner: { status: s.status, message: s.message } }; }, id);
    // a 1/2 cut in the middle of the plate's 1 in hole: inside the plate's box, touching nothing
    const nothing = await cut([2, 1.5], 0.5);
    const f0 = nothing?.feature;
    check(f0?.status === 'warning' && f0.message === MSG, `the cut in the hole is a warning: ${MSG} (${JSON.stringify(f0)})`);
    check(!nothing?.bodies_modified && !nothing?.bodies_removed, `and it changed no body (${JSON.stringify({ m: nothing?.bodies_modified, r: nothing?.bodies_removed })})`);
    const v1 = (await q('get_body', { body: 'Plate' })).volume_in3;
    check(Math.abs(v1 - v0) < 1e-9, `the plate's volume is unchanged (${v1} vs ${v0})`);
    const id1 = await page.evaluate(() => window.jdcad.doc.features.at(-1).id);
    const tl = (await q('get_state')).timeline.at(-1);
    check(tl.status === 'warning' && tl.message === MSG, `get_state lists it as a warning with the message (${JSON.stringify(tl)})`);
    const w1 = await row(id1);
    check(w1?.inner.status === 'warn' && w1.inner.message === MSG, `the regenerator holds status warn (${JSON.stringify(w1?.inner)})`);
    check(w1 && /\btl-item\b/.test(w1.cls) && /\bwarn\b/.test(w1.cls) && !/\berror\b/.test(w1.cls) && w1.shadow !== 'none', `its timeline item is marked as a warning (class "${w1?.cls}", underline ${w1?.shadow})`);
    await page.hover(`.tl-item[data-id="${id1}"]`);
    await page.waitForFunction((m) => document.querySelector('#tooltip.show .tt-desc')?.textContent === m, MSG, { timeout: 5000 }).then(() => check(true, 'and its tooltip says why'), () => check(false, 'its tooltip does not say why'));
    await page.mouse.move(5, 5);
    // a cut that does take material is ok, and its item is not marked
    const real = await cut([0.75, 0.75], 0.25);
    check(real?.feature.status === 'ok' && !real.feature.message && (real.bodies_modified || []).includes('Plate'), `a cut that takes material is ok (${JSON.stringify(real?.feature)})`);
    const v2 = (await q('get_body', { body: 'Plate' })).volume_in3, want = v0 - Math.PI * 0.125 * 0.125 * 0.5;
    check(Math.abs(v2 - want) < 2e-6, `and it takes its Ø1/4 hole out of the plate (${v2} vs ${want})`);
    const w2 = await row(await page.evaluate(() => window.jdcad.doc.features.at(-1).id));
    check(w2 && !/\bwarn\b|\berror\b/.test(w2.cls) && w2.shadow === 'none', `its timeline item is not marked (class "${w2?.cls}", ${w2?.shadow})`);
    check((await row(id1))?.cls.includes('warn'), 'the first cut\'s item is still marked');
  });

  // ---------------------------------------------------------------- 6 a cut after a machine axis keeps the part's pose
  await section(6, 'a cut after a machine axis: the part\'s own drawing is still drawn as made', async () => {
    await fresh();
    await box('Slide', [0, 1.5], [3, 1], 1);
    await box('Lever', [3, 1.5], [0.25, 4], 0.5);
    await q('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: 'Slide' }, { body: 'Lever' }], kind: 'linear', axis: 'X', letter: 'Insert', pos: 0, min: 0, max: 5, home: 0 } });
    await q('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: 'Lever' }], kind: 'rotary', axis: { body: 'Slide', edge: { near: [3, 1.5, 0.5] } }, letter: 'Handle', posA: 0, minA: -120, maxA: 30, homeA: 0 } });
    await q('motion', { action: 'set', name: 'Install', seconds: 2, steps: [{ axis: 'Insert', from: '0 in', to: '4 in', time: 50 }, { axis: 'Handle Axis', from: '0 deg', to: '-90 deg', time: 50 }] });
    await q('motion', { action: 'move', name: 'Install', at: 75 }); // the slide in 4 in, the lever turned 45 deg about the slide's corner edge
    const lv = await q('get_body', { body: 'Lever' });
    check(lv.bbox.size[0] > 2.9 && lv.bbox.size[1] > 2.9 && lv.volume_in3 > 0.4999, `the lever stands turned (a ${lv.bbox.size.slice(0, 2).join(' x ')} box)`);
    // a 1/8 hole through the lever where it stands, made AFTER both axes (a plane sketch at its centre of mass)
    await q('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'hole', center: [lv.center_of_mass[0], lv.center_of_mass[1]], diameter: '1/8 in', dimension: false }] });
    const cut = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: (await q('get_state')).sketches.at(-1).name }, direction: 'symmetric', d1: '2 in', symWhole: true, op: 'cut' } }, 'the hole after the axes');
    check(cut?.feature.status === 'ok' && (cut.bodies_modified || []).includes('Lever'), `it cut the lever (${JSON.stringify(cut?.feature)})`);
    const hole = await q('get_body', { body: 'Lever' });
    check(hole.volume_in3 < lv.volume_in3 - 0.005 && Math.abs(hole.bbox.size[0] - lv.bbox.size[0]) < 1e-4, `and still stands turned with a hole in it (${hole.volume_in3} in3 of ${lv.volume_in3})`);
    // the lever's own drawing: as made, 1/4 x 4 with the hole where it is in the lever
    await ok('create_drawing', { name: 'Lever', bodies: ['Lever'], base_view: 'top', top: false, side: true, iso: false, dimensions: true }, 'a drawing of the lever alone');
    const look = async (drawing) => { const list = texts(await dimList(drawing)); const top = (await sheetState()).views.find((v) => v.label === 'TOP VIEW'); return { list, top }; };
    const asMade = (s, what) => {
      check(s.list.includes('TOP VIEW|horizontal|1/4') && s.list.includes('TOP VIEW|vertical|4'), `${what}: overall 1/4 x 4, the unturned sizes (${s.list.join(', ')})`);
      check(s.top?.asMade && s.top.posed && Math.abs(s.top.size[0] - 0.25) < 1e-3 && Math.abs(s.top.size[1] - 4) < 1e-3, `${what}: the top view is drawn as made, 1/4 x 4 (${JSON.stringify(s.top)})`);
    };
    const first = await look('Lever');
    asMade(first, 'with the hole');
    check(first.list.includes('TOP VIEW|diameter|Ø1/8') && first.list.includes('TOP VIEW|vertical|2') && first.list.includes('TOP VIEW|horizontal|1/8'), 'the hole is dimensioned where it is in the lever: Ø1/8, 2 up, 1/8 in');
    // the axis moves: a little (the hole still cuts the lever), then far (the plane sketch no longer meets it)
    for (const at of [74, 20]) {
      await ok('motion', { action: 'move', name: 'Install', at }, `the study at ${at} %`);
      asMade(await look('Lever'), `the same drawing with the study at ${at} %`);
    }
    await ok('create_drawing', { name: 'Lever at 20', bodies: ['Lever'], base_view: 'top', top: false, side: true, iso: false, dimensions: true }, 'a new drawing of the lever with the study at 20 %');
    asMade(await look('Lever at 20'), 'a new drawing made with the study at 20 %');
  });

  // ---------------------------------------------------------------- 7 a face picked on a turned part rides on the part
  await section(7, 'a pocket and a fillet made on a turned lever stay on it wherever the axis puts it', async () => {
    const [HY, HZ] = [2, 0.5]; // the hinge: the base's top back edge, along X
    await fresh();
    await box('Base', [0, 0], [3, 2], 0.5);
    await box('Lever', [1, 2], [1, 4], 0.5);
    await q('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: 'Lever' }], kind: 'rotary', axis: { body: 'Base', edge: { near: [1.5, HY, HZ] } }, letter: 'Flap', posA: 0, minA: -60, maxA: 160, homeA: 0 } });
    await q('motion', { action: 'set', name: 'Swing', seconds: 2, steps: [{ axis: 'Flap Axis', from: '-50 deg', to: '150 deg', time: 100 }] }); // 2 deg per percent, home at 25
    const go = (at) => q('motion', { action: 'move', name: 'Swing', at });
    const planes = async (extra = {}) => (await q('find_geometry', { body: 'Lever', kind: 'face', type: 'PLANE', ...extra })).items;
    // a face's centre in the lever's own terms: along the lever from the hinge, and up the face normal from the hinge's plane
    const local = (f) => { const [ny, nz] = [f.normal[1], f.normal[2]], v = [f.center[1] - HY, f.center[2] - HZ]; return [Math.abs(v[0] * nz - v[1] * ny), v[0] * ny + v[1] * nz]; };
    const R2 = Math.PI * 0.25 * 0.25; // the pocket: Ø1/2, 1/8 deep
    await go(43); // 36 deg: at 30, 32, 36 and 40 a pocket cut from the face's old rounded plane was closed by a skin (a void); 35 happened to stay open
    const lv0 = await q('get_body', { body: 'Lever' });
    const top = (await planes()).sort((a, b) => b.normal[2] - a.normal[2])[0];
    check(lv0.bbox.size[2] > 2.5 && Math.abs(top.normal[2] - Math.cos(36 * Math.PI / 180)) < 1e-4, `the lever stands turned 36 degrees (a ${lv0.bbox.size[2]} high box, its top face's normal ${top.normal})`);
    // a Ø1/2 pocket 3/4 beyond the top face's middle (away from the hinge), cut 1/8 deep: a sketch on the turned face (a negative distance goes into the part)
    const dir = [top.center[1] - HY, top.center[2] - HZ].map((v, _, a) => v / Math.hypot(...a));
    const sk = await sketch({ body: 'Lever', face: { normal: top.normal } }, [{ type: 'circle', id: 'pk', center: { world: [top.center[0], top.center[1] + 0.75 * dir[0], top.center[2] + 0.75 * dir[1]] }, diameter: 0.5, dimension: false }]);
    const cut = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk.sketch }, d1: '-1/8 in', op: 'cut' } }, 'a pocket from a sketch on the turned top face');
    check(cut?.feature.status === 'ok' && (cut.bodies_modified || []).includes('Lever'), `the pocket cut the lever (${JSON.stringify(cut?.feature)})`);
    const lv1 = await q('get_body', { body: 'Lever' }), flat = await planes({ normal: top.normal });
    const floor = flat.find((f) => Math.abs(f.area - R2) < 1e-4);
    check(Math.abs(lv0.volume_in3 - lv1.volume_in3 - R2 * 0.125) < 2e-6, `the volume drops by the pocket's ${R2 * 0.125} (${lv0.volume_in3 - lv1.volume_in3})`);
    check(lv1.faces === lv0.faces + 2 && flat.length === 2 && !!floor && Math.abs(flat.find((f) => f !== floor).area - (4 - R2)) < 1e-4, `the pocket is open: a wall and a floor, the top face keeps 4 - ${R2.toFixed(5)} (${lv1.faces} faces; with the top normal ${flat.map((f) => f.area)})`);
    check(!!floor && Math.abs(floor.normal.reduce((s, c, k) => s + c * (top.center[k] - floor.center[k]), 0) - 0.125) < 1e-5, 'and its floor is 1/8 below the top face');
    // a 1/16 fillet on the top face's +X long edge, picked while the lever is turned
    const fil = await ok('add_feature', { command: 'fillet', inputs: { edges: { body: 'Lever', edge: { near: [top.center[0] + 0.5, top.center[1], top.center[2]] } }, r: '1/16 in' } }, 'a fillet on the turned lever\'s edge');
    const lv2 = await q('get_body', { body: 'Lever' });
    check(fil?.feature.status === 'ok' && lv2.faces === lv1.faces + 1 && Math.abs(lv1.volume_in3 - lv2.volume_in3 - (1 - Math.PI / 4) * 0.0625 ** 2 * 4) < 2e-6, `the fillet took (1 - pi/4) r2 x 4 off a 4 in edge (${lv1.volume_in3 - lv2.volume_in3}, ${lv2.faces} faces)`);
    const start = { vol: lv2.volume_in3, faces: lv2.faces, at: local(floor) };
    check(Math.abs(start.at[0] - 2.75) < 1e-4 && Math.abs(start.at[1] + 0.125) < 1e-4, `the pocket's floor is ${start.at[0].toFixed(4)} along the lever from the hinge and 1/8 below its top face`);
    // the axis moves: past home the other way, 94 deg beyond where it was made, home, and back where it was made
    for (const [at, deg] of [[15, -20], [90, 130], [25, 0], [43, 36]]) {
      await go(at);
      const st = await q('get_state'), lv = await q('get_body', { body: 'Lever' }), f = (await planes()).find((x) => Math.abs(x.area - R2) < 1e-4), l = f && local(f);
      check(st.machine_axes[0].position === deg && st.timeline.every((t) => t.status === 'ok'), `${deg} deg: every timeline item is ok (${st.timeline.map((t) => t.status + (t.message ? ` (${t.message})` : '')).join(', ')})`);
      check(Math.abs(lv.volume_in3 - start.vol) < 1e-9 && lv.faces === start.faces, `${deg} deg: the lever has the same volume and its ${lv.faces} faces (pocket and fillet in it)`);
      check(!!l && Math.abs(l[0] - start.at[0]) < 1e-4 && Math.abs(l[1] - start.at[1]) < 1e-4, `${deg} deg: the pocket's floor is where it was on the lever (${l?.map((x) => +x.toFixed(5))})`);
      await q('create_drawing', { name: `Lever at ${deg}`, bodies: ['Lever'], base_view: 'top', top: false, side: false, iso: false, dimensions: true });
      const d = texts(await dimList(`Lever at ${deg}`));
      check(d.includes('TOP VIEW|diameter|Ø1/2') && d.includes('TOP VIEW|vertical|2 3/4') && d.includes('TOP VIEW|horizontal|1/2'), `${deg} deg: its own drawing has the pocket 2 3/4 from the lever's end and 1/2 from its side (${d.join(', ')})`);
    }
  });

  const errs = h.logs.filter((l) => /\[pageerror\]|Uncaught/.test(l));
  check(errs.length === 0, `no page errors (${errs.slice(0, 2).join(' | ')})`);
} catch (e) {
  check(false, `flow32 threw: ${e.stack || e.message}`);
} finally {
  clearTimeout(watchdog);
  await h.close();
}
