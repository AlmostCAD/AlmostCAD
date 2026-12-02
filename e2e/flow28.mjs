// 0.15.0 drawing dimensions through automation: a plate with two holes drawn with dimensions (create_drawing
// dimensions: true): overall sizes once across the views, the hole size once with its count, hole positions from the
// edges; the dimensions follow a design change; add by model points; list; clear; undo; a hole's count in its text; a
// tube's cross hole (no circular edge: found from its wall) sized, located and following when it moves.
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const texts = (l) => (l?.dimensions || []).map((d) => `${d.view}|${d.direction || d.kind}|${d.text}`);

try {
  await ok('set_parameter', { name: 'W', expression: '6 in', comment: 'plate width' });
  await ok('create_sketch', {
    plane: 'XY',
    geometry: [
      { type: 'rectangle', id: 'r', corner: 'origin', size: ['W', 4] },
      { type: 'circle', id: 'h1', center: [1.5, 1], diameter: 0.406 },
      { type: 'circle', id: 'h2', center: [4.5, 1], diameter: 0.406 },
    ],
  }, 'plate sketch');
  const ex = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } }, 'plate');
  await ok('rename', { body: ex?.bodies_created?.[0], name: 'Plate' });
  const dw = await ok('create_drawing', { name: 'Plate', base_view: 'top', top: false, side: true, iso: false, dimensions: true });
  check(dw?.dimensions?.added?.length >= 5, `create_drawing with dimensions (${JSON.stringify(dw?.dimensions)})`);
  let l = await ok('drawing_dimensions', { action: 'list' });
  let t = texts(l);
  console.log(t.join('\n'));
  check(t.some((x) => /\|diameter\|2X Ø13\/32/.test(x)), 'the hole size once with its count: 2X Ø13/32');
  check(t.some((x) => /\|horizontal\|6(\.0+)?"?$/.test(x) || /\|horizontal\|6"?$/.test(x)), 'the overall width 6');
  check(t.some((x) => /\|vertical\|4/.test(x)), 'the overall height 4');
  check(t.some((x) => /^SIDE VIEW\|horizontal\|1\/2/.test(x)), 'the thickness 1/2 (in the side view)');
  check(t.some((x) => /\|horizontal\|1 1\/2/.test(x)) && t.some((x) => /\|horizontal\|4 1\/2/.test(x)), 'hole positions across 1 1/2 and 4 1/2');
  check(t.filter((x) => /\|horizontal\|6/.test(x)).length === 1, 'the width given once (not again in the top view)');
  check(l.dimensions.every((d) => d.follows_model), 'every dimension anchored to the model');
  if (process.env.SHOTS) await h.shot('flow28-plate-drawing');

  // a design change: the dimensions follow
  await ok('set_parameter', { name: 'W', expression: '7 in' });
  await page.evaluate(async () => { await window.jdcad.automation.settle(); await window.jdcad.drawingWs.refresh(); });
  l = await ok('drawing_dimensions', { action: 'list' });
  t = texts(l);
  check(t.some((x) => /\|horizontal\|7/.test(x)) && !t.some((x) => /\|horizontal\|6/.test(x)), `the width follows to 7 (${t.filter((x) => /horizontal/.test(x)).join(', ')})`);

  // clear, undo, add by model points
  const before = l.dimensions.length;
  const cl = await ok('drawing_dimensions', { action: 'clear' });
  check(cl?.removed === before, `clear removes them (${cl?.removed})`);
  await page.evaluate(() => window.jdcad.undo());
  await page.waitForTimeout(300);
  l = await ok('drawing_dimensions', { action: 'list' });
  check(l.dimensions.length === before, `undo brings them back (${l.dimensions.length})`);
  await ok('drawing_dimensions', { action: 'clear' });
  const views = dw.views.map((v) => v.label);
  const add = await ok('drawing_dimensions', { action: 'add', dims: [
    { view: views[0], type: 'linear', a: [0, 0, 0.5], b: [7, 0, 0.5], direction: 'horizontal', side: 'above', offset: 0.6 },
    { view: views[0], type: 'diameter', at: [1.5, 1, 0.5], qty: 2 },
  ] });
  t = texts(add);
  check(add?.added === 2 && t.some((x) => /\|horizontal\|7/.test(x)) && t.some((x) => /2X Ø13\/32/.test(x)), `add by model points (${t.join(', ')})`);
  const bad = await call('drawing_dimensions', { action: 'add', dims: [{ view: views[0], type: 'linear', a: [0.3, 0.3, 0.5], b: [7, 0, 0.5] }] });
  check(!bad.ok && /no corner, edge middle, hole centre or centerline/.test(bad.error), `a point off the part is refused (${bad.error})`);
  const tools = await page.evaluate(() => window.jdcad.automation.constructor.name);
  check(!!tools, 'automation up');

  // a tube with a cross hole (its edges are 3D curves on the round walls, no circle): the hole is found from its wall,
  // sized and located in the view down its axis, anchored to the wall, and follows when the hole moves
  await ok('document', { action: 'new', discard_unsaved: true });
  await ok('set_parameter', { name: 'HX', expression: '2 in', comment: 'cross hole from the end' });
  await ok('create_sketch', { plane: 'YZ', geometry: [{ type: 'circle', id: 'od', center: [0, 0], diameter: 1.5 }, { type: 'circle', id: 'id', center: [0, 0], diameter: 1.25 }] }, 'tube sketch');
  const tb = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '12 in', op: 'new' } }, 'tube');
  await ok('rename', { body: tb?.bodies_created?.[0], name: 'Tube' });
  await ok('create_sketch', {
    plane: 'XY', geometry: [{ type: 'circle', id: 'x', center: [2, 0], diameter: '21/64' }],
    constraints: [{ type: 'horizontal', a: 'origin', b: 'x.center' }], dimensions: [{ a: 'origin', b: 'x.center', type: 'horizontal', value: 'HX' }],
  }, 'cross hole sketch (HX from the end)');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, direction: 'symmetric', d1: '2 in', symWhole: true, op: 'cut' } }, 'cross hole');
  const td = await ok('create_drawing', { name: 'Tube', bodies: ['Tube'], base_view: 'front', top: true, side: true, iso: false, dimensions: true });
  l = await ok('drawing_dimensions', { action: 'list', drawing: td?.drawing });
  t = texts(l);
  console.log(t.join('\n'));
  const hole = l?.dimensions?.find((d) => /Ø21\/64/.test(d.text));
  check(hole && /TOP/.test(hole.view) && hole.follows_model, `the cross hole sized in the top view, anchored (${JSON.stringify(hole)})`);
  check(t.some((x) => /^TOP VIEW\|horizontal\|2$/.test(x)), 'its place along the tube: 2');
  check(t.some((x) => /\|diameter\|Ø1 1\/2/.test(x)) && t.some((x) => /\|diameter\|Ø1 1\/4/.test(x)), 'the tube\'s outside and inside sizes in the end view');
  await ok('set_parameter', { name: 'HX', expression: '5 in' });
  await page.evaluate(async () => { await window.jdcad.automation.settle(); await window.jdcad.drawingWs.refresh(); });
  l = await ok('drawing_dimensions', { action: 'list', drawing: td?.drawing });
  t = texts(l);
  check(t.some((x) => /^TOP VIEW\|horizontal\|5$/.test(x)) && l.dimensions.some((d) => /Ø21\/64/.test(d.text)), `the hole moves to 5 and keeps its size (${t.join(', ')})`);
  if (process.env.SHOTS) await h.shot('flow28-tube-drawing');

  const errs = h.logs.filter((x) => !/favicon|DevTools/.test(x));
  check(!errs.length, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `flow28 threw: ${e.stack || e}`);
} finally {
  await h.close();
}
