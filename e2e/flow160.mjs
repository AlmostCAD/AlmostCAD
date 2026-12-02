// 0.118.1 B9: the skill writers' bugs 51-60, through the real AI tools, on made-up parts (two 6 x 3 x 1/2 plates cut by
// one extrude, a RAILS component of two rails and a post, a 1 in shaft with a 1-1/16 flange, a 6-face box mesh):
//   51 create_sketch "dimensions": true: refused in words naming auto_constrain, no sketch made (it was a JS error)
//   52 Unstitch of a solid made from a mesh: its pieces named io, io (2) ... - each one can be picked by its name
//   53 a lathe bar thinner than the part: edit_setup refused with the part's largest diameter, the stock kept
//   54 hiding Body2 of the two-plate extrude hides Body2 alone: the view keeps Body1's size, then Body1 alone the same
//   55 hide_bodies of a linked copy's body the view does not show names it by its path and lists the view's by theirs; a
//      shared name hides the one the view shows
//   56 drawing_layout title_block: approved / rev refused with drawing_sheet set_title's words, the strip unchanged
//   57 a key spelled wrong inside dims (edit's bogus, add's text_postion) refused by its path, nothing changed
//   58 a parts list given a PART NUMBER column stays inside the drawing area (it ran past the sheet's right border)
//   59 balloon auto on a view at the top of the drawing area: no balloon in the heading's strip
//   60 origin_free lists the ordinate dimensions by their list indexes; words_drawn past_end, not "b"
import { launch } from './harness.mjs';
import { writeSTL } from '../src/io/meshfiles.js';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
const wait = (ms) => page.waitForTimeout(ms);
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
// calls made wrong on purpose (test/argcheck.test.mjs reads every call made through call / ok)
const wrongCall = call;
const ev = (fn, arg) => page.evaluate(fn, arg);
const settle = () => ev(() => window.jdcad.automation.settle());
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const bodies = () => ev(() => { const a = window.jdcad; return (a.bodyList || []).filter((b) => a.vp.bodies.has(b.id)).map((b) => ({ id: b.id, name: a.doc.bodyState(b.id).name })); });
const idOf = async (name) => (await bodies()).find((b) => b.name === name)?.id;
const dl = (p) => call('drawing_layout', p);
const inside = (b, a, tol = 1e-3) => b[0] >= a[0] - tol && b[1] >= a[1] - tol && b[2] <= a[2] + tol && b[3] <= a[3] + tol;

try {
  // ---------------------------------------------------------------- 51
  const nSk = await ev(() => window.jdcad.doc.features.filter((f) => f.type === 'sketch').length);
  const r51 = await wrongCall('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r', corner: [0, 0], size: [6, 3] }], dimensions: true });
  check(!r51.ok && /^dimensions: a list of dimensions \[\{a, b, value\}\], not true\. To have AutoConstrain add the dimensions, give "auto_constrain": \{"dimensions": true\}$/.test(r51.error || ''), `51: "dimensions": true refused in words naming auto_constrain (${r51.error})`);
  check((await ev(() => window.jdcad.doc.features.filter((f) => f.type === 'sketch').length)) === nSk, '51: no sketch made');

  // ---------------------------------------------------------------- the two plates of one extrude (54, 57, 58, 59, 60)
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'a', corner: [0, 0], size: [6, 3] }, { type: 'rectangle', id: 'b', corner: [8, 0], size: [6, 3] }] }, 'two 6 x 3 rectangles in one sketch');
  const ex = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk.sketch }, d1: '1/2 in', op: 'new' } }, 'one 1/2 extrude of both');
  check(ex?.bodies_created?.length === 2, `two bodies (${ex?.bodies_created})`);
  const [b1, b2] = [await idOf(ex.bodies_created[0]), await idOf(ex.bodies_created[1])];
  check(b2 === `${b1}~1` || b2?.startsWith(`${b1}~`), `the second body's id is the first's variant (${b1}, ${b2})`);
  await ok('create_drawing', { bodies: [b1, b2], base_view: 'top', top: false, side: false, iso: false, project: 'P1', title: 'TWO PLATES' }, 'a drawing of the two plates, top view only');
  let L = await dl({ action: 'list' });
  const V = L.result.views[0];
  const box0 = V.box_paper, w0 = box0[2] - box0[0], h0 = box0[3] - box0[1];

  // ---------------------------------------------------------------- 54
  let r = await dl({ action: 'edit_view', view: V.label, hide_bodies: [ex.bodies_created[1]] });
  let v = r.ok ? (await dl({ action: 'list' })).result.views[0] : null;

  check(r.ok && JSON.stringify(v.hidden_bodies.map((x) => x.id)) === JSON.stringify([b2]) && v.box_paper[2] - v.box_paper[0] > 0.3 * w0 && v.box_paper[2] - v.box_paper[0] < 0.6 * w0 && Math.abs((v.box_paper[3] - v.box_paper[1]) - h0) < 0.05, `54: Body2 hidden, Body1 still drawn: the view about half as wide (${w0.toFixed(2)} -> ${v ? (v.box_paper[2] - v.box_paper[0]).toFixed(2) : r.error}), its bodies ${v?.bodies}`);
  check(v && v.box_paper[0] < box0[0] + 0.05, `54: what is left is the left plate (Body1) (box ${v?.box_paper})`);
  r = await dl({ action: 'edit_view', view: V.label, show_bodies: [ex.bodies_created[1]], hide_bodies: [ex.bodies_created[0]] });
  v = r.ok ? (await dl({ action: 'list' })).result.views[0] : null;
  check(r.ok && JSON.stringify(v.hidden_bodies.map((x) => x.id)) === JSON.stringify([b1]) && v.box_paper[2] > box0[2] - 0.05 && v.box_paper[0] > box0[0] + 0.3 * w0, `54: Body1 hidden instead: the right plate alone (box ${v?.box_paper || r.error})`);
  await dl({ action: 'edit_view', view: V.label, show_bodies: 'all' });

  // ---------------------------------------------------------------- 56
  const tb0 = (await dl({ action: 'list' })).result.title_block;
  r = await dl({ action: 'title_block', fields: { approved: 'ZZ', rev: 'B' } });
  const tb1 = (await dl({ action: 'list' })).result.title_block;
  check(!r.ok && /^approved, rev: the approvals, signatures, trades, revisions and notes of the title strip are the person's \(Title Block in the DRAWING workspace\)\. title_block sets project, title, drawn, date/.test(r.error || '') && tb1.approved === tb0.approved && tb1.rev === tb0.rev, `56: approved and rev refused with set_title's words, the strip unchanged (${r.error})`);
  check((await dl({ action: 'title_block', fields: { drawn: 'AB' } })).ok, '56: drawn is still the AI\'s to set');

  // ---------------------------------------------------------------- 60 (origin_free) and 57
  r = await call('drawing_dimensions', { action: 'add', dims: [{ view: V.label, type: 'linear', a: [0, 0, 0.5], b: [6, 0, 0.5], direction: 'horizontal', side: 'below' }] });
  check(r.ok && r.result.added === 1, `a 6 in dimension (${r.error || ''})`);
  r = await call('drawing_dimensions', { action: 'add', dims: [{ view: V.label, type: 'ordinate', origin: [-0.7, 1.3, 0.5], points: [[0, 0, 0.5], [6, 0, 0.5]], direction: 'horizontal', side: 'above' }] });
  const D = r.ok ? r.result.dimensions : [];
  check(r.ok && r.result.origin_free?.length === 3 && r.result.origin_free.every((k) => D[k - 1]?.kind === 'ordinate') && !r.result.origin_free.includes(0) && /their indexes, as list gives them/.test(r.result.origin_note), `60: origin_free lists the 3 ordinate dimensions by their list indexes (${JSON.stringify(r.result?.origin_free)} of ${D.map((d) => d.kind)})`);
  const before57 = JSON.stringify((await call('drawing_dimensions', { action: 'list' })).result.dimensions);
  r = await wrongCall('drawing_dimensions', { action: 'edit', dims: [{ index: 1, bogus: 1 }] });
  check(!r.ok && /^drawing_dimensions: unknown key "dims\[0\]\.bogus"\. Nothing was done\./.test(r.error || ''), `57: edit's bogus key refused by its path (${r.error})`);
  r = await wrongCall('drawing_dimensions', { action: 'add', dims: [{ view: V.label, type: 'linear', a: [8, 0, 0.5], b: [14, 0, 0.5], text_postion: 'above' }] });
  check(!r.ok && /"dims\[0\]\.text_postion" \(did you mean "dims\[0\]\.text_position"\?\)/.test(r.error || ''), `57: add's text_postion refused, its right spelling named (${r.error})`);
  r = await wrongCall('drawing_dimensions', { action: 'edit', dims: [{ index: 1, view: V.label, offset: 0.75 }] });
  check(!r.ok && /^dims\[0\]\.view: an edit takes index, offset, side, direction, text_position, text_leader, arrows, breaks, break_size\. Nothing was changed$/.test(r.error || ''), `57: an add's key in an edit refused (${r.error})`);
  r = await wrongCall('drawing_dimensions', { action: 'add', dims: [{ view: V.label, type: 'diameter', at: [3, 1.5, 0.5], points: [[0, 0, 0.5]] }] });
  check(!r.ok && /^dims\[0\]\.points: a diameter dimension takes view, type, at, size, qty, precision, offset\. Nothing was added$/.test(r.error || ''), `57: a key the dimension's type does not take refused (${r.error})`);
  check(JSON.stringify((await call('drawing_dimensions', { action: 'list' })).result.dimensions) === before57, '57: nothing changed by the refused calls');

  // ---------------------------------------------------------------- 60 (words_drawn)
  r = await call('drawing_dimensions', { action: 'edit', dims: [{ index: 1, text_position: 'end' }] });
  const d1 = r.ok ? r.result.dimensions[0] : null;
  check(r.ok && d1.words_drawn === 'past_end', `60: words past the end read past_end, not "b" (${d1?.words_drawn || r.error})`);
  const words = (r.result?.dimensions || []).map((d) => d.words_drawn).filter(Boolean);
  check(words.every((x) => ['between', 'above', 'leader', 'past_start', 'past_end'].includes(x)), `60: every words_drawn in words (${words})`);

  // ---------------------------------------------------------------- 58: the parts list with a PART NUMBER column
  await ok('create_drawing', { bodies: [b1, b2], new_drawing: true, base_view: 'top', top: false, side: false, iso: true, parts_list: true, project: 'P1', title: 'PLATES LIST' }, 'a drawing of the plates with a parts list');
  L = await dl({ action: 'list' });
  const area = L.result.drawing_area_paper;
  const t0 = L.result.tables.find((t) => t.kind === 'parts');
  await ok('rename', { body: ex.bodies_created[0], name: ex.bodies_created[0], part_number: 'PN-100245-LEFT-PLATE' }, 'Body1 given a part number');
  await settle();
  await wait(600);
  L = await dl({ action: 'list' });
  const t1 = L.result.tables.find((t) => t.kind === 'parts');
  const pnCol = await ev(() => [...document.querySelectorAll('g[data-kind="table"] text')].some((t) => t.textContent === 'PART NUMBER'));
  check(pnCol && t1.box_paper[2] - t1.box_paper[0] > t0.box_paper[2] - t0.box_paper[0] + 1, `58: the list has a PART NUMBER column, wider (${(t0.box_paper[2] - t0.box_paper[0]).toFixed(2)} -> ${(t1.box_paper[2] - t1.box_paper[0]).toFixed(2)} in)`);
  check(t1.box_paper[2] <= area[2] + 0.02 && t1.box_paper[0] >= area[0] - 0.02, `58: its right edge inside the drawing area (${t1.box_paper[2]} <= ${area[2]})`);

  // ---------------------------------------------------------------- 59: balloons clear of the heading
  const tv = L.result.views.find((x) => x.kind === 'base');
  const up = tv.box_paper[1] - area[1];
  r = await dl({ action: 'edit_view', view: tv.label, at_paper: [tv.at_paper[0], tv.at_paper[1] - up] });
  L = await dl({ action: 'list' });
  const tv2 = L.result.views.find((x) => x.kind === 'base');
  check(r.ok && Math.abs(tv2.box_paper[1] - area[1]) < 0.05, `the top view moved up to the drawing area's top (${tv2.box_paper[1]} vs ${area[1]}; ${r.error || ''})`);
  r = await dl({ action: 'balloon', op: 'auto', view: tv.label });
  const balls = r.ok ? r.result.balloons : [];
  check(r.ok && balls.length >= 2 && balls.every((b) => b.at_paper && b.at_paper[1] - 0.18 >= area[1] - 1e-3), `59: every balloon below the heading's strip (top ${area[1]}): ${JSON.stringify(balls.map((b) => b.at_paper))} ${r.error || ''}`);
  const head = await ev(() => { const g = document.querySelector('g[data-kind="heading"]'); if (!g) return null; const b = g.getBBox(); return [b.x, b.y, b.x + b.width, b.y + b.height]; });
  check(!head || balls.every((b) => !(b.at_paper[0] + 0.18 > head[0] && b.at_paper[0] - 0.18 < head[2] && b.at_paper[1] + 0.18 > head[1] && b.at_paper[1] - 0.18 < head[3])), `59: no balloon over the heading's words (${JSON.stringify(head)})`);

  // ---------------------------------------------------------------- 55: a linked copy's bodies
  const rk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r1', corner: [0, 10], size: [10, 1] }, { type: 'rectangle', id: 'r2', corner: [0, 13], size: [10, 1] }, { type: 'rectangle', id: 'p', corner: [4.5, 11.25], size: [1, 1.5] }] }, 'two rails and a post');
  const rx = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: rk.sketch }, d1: '1 in', op: 'new' } }, 'extruded');
  const rIds = [];
  for (const nm of rx.bodies_created) rIds.push(await idOf(nm));
  // which body is which: the post is the one whose box is 1 x 1.5
  const sizes = await ev(async (ids) => { const a = window.jdcad; const out = []; for (const id of ids) { const m = await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: id }); out.push([id, m.bbox.min, m.bbox.max]); } return out; }, rIds);
  const post = sizes.find((s) => Math.abs(s[2][0] - s[1][0] - 1) < 1e-3)[0];
  const rails = sizes.filter((s) => s[0] !== post).sort((a, b) => a[1][1] - b[1][1]).map((s) => s[0]);
  await ok('rename', { body: rails[0], name: 'Rail 1' }, 'Rail 1');
  await ok('rename', { body: rails[1], name: 'Rail 2' }, 'Rail 2');
  await ok('rename', { body: post, name: 'Post' }, 'Post');
  const comp = await ok('component', { action: 'new', bodies: [rails[0], rails[1], post], name: 'Rails' }, 'a RAILS component of the three');
  await settle();
  await ok('create_drawing', { bodies: [rails[0], rails[1], post], new_drawing: true, base_view: 'top', top: false, side: false, iso: false, title: 'FRAMING' }, 'a drawing of RAILS, made before the copy');
  L = await dl({ action: 'list' });
  const FV = L.result.views[0].label;
  const compLabel = await ev(() => { const a = window.jdcad; return a.compLabel(a.compOfBody([...a.vp.bodies.keys()].find((id) => a.doc.bodyState(id).name === 'Post'))); });
  await ok('component', { action: 'paste', component: compLabel, move: [0, 10, 0] }, `a linked copy of ${compLabel}`);
  await settle();
  const copyLabel = compLabel.replace(/:\d+$/, ':2');
  r = await dl({ action: 'edit_view', view: FV, hide_bodies: [`${copyLabel}/Rail 1`] });
  check(!r.ok && r.error.startsWith(`hide_bodies: ${copyLabel}/Rail 1 is not in ${FV} (it shows ${compLabel}/Rail 1, ${compLabel}/Rail 2, ${compLabel}/Post)`.slice(0, 40)) && r.error.includes(`${copyLabel}/Rail 1 is not in ${FV}`) && r.error.includes(`${compLabel}/Rail 1`) && r.error.includes(`${compLabel}/Post`), `55: the copy's Rail 1 named by its path, the view's bodies by theirs (${r.error})`);
  r = await dl({ action: 'edit_view', view: FV, hide_bodies: ['Rail 1'] });
  v = r.ok ? (await dl({ action: 'list' })).result.views[0] : null;
  check(r.ok && JSON.stringify(v.hidden_bodies.map((x) => x.id)) === JSON.stringify([rails[0]]) && !r.result.name_matched, `55: the shared name "Rail 1" hides the Rail 1 the view shows (${JSON.stringify(v?.hidden_bodies) || r.error})`);
  void comp;

  // ---------------------------------------------------------------- 53: a lathe bar thinner than the part
  const pts = [[0, 20], [0.5, 20], [0.5, 23], [0.53125, 23], [0.53125, 23.25], [0, 23.25]];
  const ssk = await ok('create_sketch', { plane: 'XY', geometry: pts.map((p, i) => ({ type: 'line', from: p, to: pts[(i + 1) % pts.length] })) }, 'a 1 in shaft with a 1-1/16 flange (profile)');
  const rev = await ok('add_feature', { command: 'revolve', inputs: { profiles: { sketch: ssk.sketch }, axis: 'Y', mode: 'full', op: 'new' } }, 'revolved');
  const shaft = rev.bodies_created[0];
  await ok('cam', { action: 'create_setup', kind: 'turn', name: 'Shaft', wcs: { z_axis: '+Y' }, model: [shaft], material: 'steel' }, 'a turning setup');
  const st0 = (await call('cam', { action: 'state' })).result.setups.find((s) => s.name === 'Shaft');
  r = await wrongCall('cam', { action: 'edit_setup', setup: 'Shaft', stock: { diameter: 0.9 } });
  const st1 = (await call('cam', { action: 'state' })).result.setups.find((s) => s.name === 'Shaft');
  check(!r.ok && /^stock\.diameter: 0\.9 in is thinner than the part, whose largest diameter is 1\.06\d* in: give a bar at least that big .*Nothing was changed$/.test(r.error || ''), `53: a 0.9 bar for a 1-1/16 flange refused (${r.error})`);
  check(JSON.stringify(st1.stock_size) === JSON.stringify(st0.stock_size) && st0.stock_size.diameter > 1.0625, `53: the stock kept (${JSON.stringify(st0.stock_size)} -> ${JSON.stringify(st1.stock_size)})`);
  r = await call('cam', { action: 'edit_setup', setup: 'Shaft', stock: { diameter: 1.25 } });
  const st2 = (await call('cam', { action: 'state' })).result.setups.find((s) => s.name === 'Shaft');
  check(r.ok && st2.stock_size.diameter === 1.25, `53: a 1-1/4 bar is taken (${r.error || JSON.stringify(st2.stock_size)})`);
  r = await wrongCall('cam', { action: 'create_setup', kind: 'turn', name: 'Shaft 2', wcs: { z_axis: '+Y' }, model: [shaft], stock: { diameter: '1 in' } });
  check(!r.ok && /thinner than the part/.test(r.error || '') && !(await call('cam', { action: 'state' })).result.setups.some((s) => s.name === 'Shaft 2'), `53: create_setup with a 1 in bar refused, no setup made (${r.error})`);
  await ev(() => window.jdcad.setWorkspace('design'));
  await wait(400);

  // ---------------------------------------------------------------- 52: Unstitch of a solid made from a mesh
  const P = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [0, 1, 0], [0, 0, 1], [2, 0, 1], [2, 1, 1], [0, 1, 1]];
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  const stl = writeSTL([{ pos: new Float32Array(P.flat()), idx: new Uint32Array(F.flat()), name: 'io' }], { binary: true });
  await ev(([n, b]) => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(b)], n)); window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, ['io.stl', [...stl]]);
  await page.waitForFunction(() => [...window.jdcad.vp.bodies.values()].some((b) => b.kind === 'mesh'), null, { timeout: 60000 });
  await settle();
  const cv = await ok('add_feature', { command: 'mesh.convert', inputs: { bodies: ['io'], method: 'faceted' } }, 'the io mesh converted to a solid');
  void cv;
  const un = await ok('add_feature', { command: 'surf.unstitch', inputs: { pick: 'io' } }, 'the io solid unstitched');
  const names = [...(un?.bodies_modified || []), ...(un?.bodies_created || [])];
  check(names.length === 6 && new Set(names).size === 6 && names.includes('io') && names.includes('io (2)') && names.includes('io (6)'), `52: six pieces, each its own name (${names})`);
  const g = await call('get_body', { body: 'io (3)' });
  check(g.ok, `52: a piece picked by its name (io (3): ${g.error || 'ok'})`);

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|GPU stall|WebGL/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(h.logs.slice(0, 5).join('\n'));
} finally {
  await h.close();
}
