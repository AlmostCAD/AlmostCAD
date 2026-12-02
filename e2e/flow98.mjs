// The Parts Library (0.95.0; 0.97.0 its Data Center folder: a rack dropped on a slab, search, the BOM's EQUIPMENT): the
// parts library as tiles dragged onto the model, as a user:
//   - SOLID > INSERT has Parts Library after Insert Part; it opens a Close-only dialog PARTS LIBRARY: LIBRARY with a
//     search and a folder for each group (Fasteners open at first), a tile for each kind of part with its side view
//   - folders fold by click and by Enter, and stay folded the next time it opens
//   - search: kinds of part by name ("nut"), a part by its size ("3/8-16 hex nut"), Escape clears it; nothing found says so
//   - a Hex Cap Screw dragged onto a plate's hole edge: the edge lights while held; let go, one Insert Part (one undo
//     step), the screw sized to the hole (Fit to Hole); a Flat Washer dragged onto the plate's top: on that face
//   - a Hex Nut dragged onto a sketch point goes there; a Hex Cap Screw on a hole's wall fits the hole; a drag let go
//     with Escape, places nothing; dropped on the empty canvas (0.107.0) it goes in free on the ground under the pointer, on a face it cannot sit
//     on (a ball's) free where it was let go; Ctrl+Z with the dialog open takes the screw back
//   - Enter on a tile opens INSERT PART with that part chosen (and puts nothing in yet); the tile's right-click: Insert Part…
//   - no console errors
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const dlgTitle = (t) => ev((x) => [...document.querySelectorAll('.cmd-dialog .fp-title')].some((m) => m.textContent.trim() === x), t);
const dlgOpen = () => dlgTitle('PARTS LIBRARY');
const tiles = () => ev(() => [...document.querySelectorAll('.pt-tile')].map((t) => ({ name: t.getAttribute('aria-label'), family: t.dataset.family, pic: !!t.querySelector('svg.pt-pic path, svg.pt-pic circle') })));
const folders = () => ev(() => [...document.querySelectorAll('.ap-lib .tree-row.ap-folder')].map((r) => ({ name: r.querySelector('.tn').textContent, count: r.querySelector('.badge').textContent, open: r.getAttribute('aria-expanded') === 'true' })));
const parts = () => ev(() => window.jdcad.doc.data.features.filter((f) => f.type === 'part').map((f) => ({ id: f.id, family: f.spec.family, size: f.spec.size, fit: f.fit, at: f.at[0]?.kind })));
const undoTop = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const search = async (text) => { await page.fill('.ap-search input', text); await wait(400); };
/** A model point's place on the screen (page coordinates). */
const screenOf = (p) => ev((q) => { const vp = window.jdcad.vp; const s = vp.toScreen(q); const r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
/** Press a tile, drag to a point in small steps, and (unless `hold`) let go there. */
async function drag(name, to, { hold = false } = {}) {
  const b = await ev((n) => { const t = [...document.querySelectorAll('.pt-tile')].find((x) => x.getAttribute('aria-label') === n); t.scrollIntoView({ block: 'center' }); const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, name);
  await page.mouse.move(b.x, b.y);
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) { await page.mouse.move(b.x + ((to.x - b.x) * k) / 12, b.y + ((to.y - b.y) * k) / 12); await wait(30); }
  await wait(250);
  if (!hold) { await page.mouse.up(); await wait(1200); }
}

try {
  // ---------------------------------------------------------------- the ribbon
  await page.waitForSelector('.tb-big[data-cmd="part.insert"]', { timeout: 15000 }).catch(() => {});
  const insert = await ev(() => { const g = document.querySelector('.tb-big[data-cmd="part.insert"]')?.closest('.tb-group'); return g ? [...g.querySelectorAll('.tb-big[data-cmd]')].map((b) => b.dataset.cmd) : []; });
  check(insert.indexOf('part.library') === insert.indexOf('part.insert') + 1, `SOLID > INSERT: Parts Library right after Insert Part (${insert.join(', ')})`);
  check(await ev(() => !!document.querySelector('.tb-big[data-cmd="part.library"] svg')), 'Parts Library has its icon');

  // ---------------------------------------------------------------- a plate with holes (automation)
  const holes = [[4, 4], [12, 4]];
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [16, 8] }, ...holes.map(([x, y], i) => ({ type: 'circle', id: `h${i}`, center: [x, y], diameter: 0.5625 }))] });
  const plate = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '3/8 in', op: 'new' } }, 'a plate with two 9/16" holes'))?.bodies_created?.[0];
  check(!!plate, 'the plate is built');
  // a sketch point on the plate's top, away from the holes
  await ok('create_sketch', { plane: { body: plate, face: { near: [14, 6.5, 0.375] } }, geometry: [{ type: 'point', id: 'pt', at: { world: [14, 6.5, 0.375] } }] }, 'a sketch point on the plate');
  await ok('set_view', { view: 'iso' });
  await wait(600);

  // ---------------------------------------------------------------- the dialog
  await ev(() => { window.jdcad.runCommand('part.library'); });
  await page.waitForFunction(() => document.querySelector('.pt-tile'), null, { timeout: 15000 });
  check(await dlgOpen(), 'the PARTS LIBRARY dialog opens');
  const btns = await ev(() => { const m = [...document.querySelectorAll('.cmd-dialog')].find((x) => x.querySelector('.fp-title')?.textContent.trim() === 'PARTS LIBRARY'); return m ? [...m.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()) : []; });
  check(btns.includes('Close') && !btns.includes('Cancel'), `Close only (${btns.join(', ')})`);
  check(await ev(() => !!document.querySelector('.ap-libgroup .ap-search input[placeholder="Search"][aria-label="Search parts"]')), 'LIBRARY: the search box');
  let fs0 = await folders();
  check(fs0.length >= 3 && fs0[0].name === 'Fasteners' && fs0[0].open && fs0.slice(1).every((f) => !f.open), `a folder for each group, Fasteners open (${fs0.map((f) => `${f.name} ${f.count}${f.open ? ' open' : ''}`).join(' | ')})`);
  let ts = await tiles();
  check(ts.length >= 7 && ts.every((t) => t.pic) && ts.some((t) => t.name === 'Hex Cap Screw'), `a tile with a side view for each fastener (${ts.map((t) => t.name).join(', ')})`);
  check(await ev(() => /Drag a part onto a hole, a face, a sketch point or the empty canvas/.test(document.body.textContent)), 'the hint: Drag a part onto a hole, a face, a sketch point or the empty canvas');
  // folding: click, then the keyboard
  await page.click('.ap-lib .tree-row.ap-folder:nth-of-type(1)');
  await wait(200);
  fs0 = await folders();
  check(!fs0[0].open && (await tiles()).length === 0, 'Fasteners folds on a click');
  await page.focus('.ap-lib .tree-row.ap-folder[data-group="Fasteners"]');
  await page.keyboard.press('Enter');
  await wait(200);
  check((await folders())[0].open && (await tiles()).length >= 7, 'and opens again on Enter');
  await page.click('.ap-lib .tree-row.ap-folder[data-group="Bearings & Motion"]');
  await wait(200);
  check(await ev(() => (window.jdcad.prefs.partsLibrary?.open || []).includes('Bearings & Motion')), 'the folders open are kept');

  // ---------------------------------------------------------------- search
  await search('nut');
  ts = await tiles();
  check(ts.length >= 1 && ts.every((t) => /nut/i.test(t.name)), `"nut" finds the nuts (${ts.map((t) => t.name).join(', ')})`);
  await search('3/8-16 hex nut');
  ts = await tiles();
  check(ts.some((t) => /3\/8-16/.test(t.name) && /Nut/.test(t.name)), `a part by its size: "3/8-16 hex nut" (${ts.map((t) => t.name).join(', ')})`);
  await search('zzzz');
  check(await ev(() => /No part matches "zzzz"/.test(document.querySelector('.ap-lib').textContent)), 'nothing found says so');
  await page.focus('.ap-search input');
  await page.keyboard.press('Escape');
  await wait(300);
  check(await dlgOpen() && (await ev(() => document.querySelector('.ap-search input').value)) === '' && (await folders()).length >= 3, 'Escape clears the search first (the dialog stays)');

  // ---------------------------------------------------------------- dragging onto the model
  const before = (await parts()).length;
  // a point on the hole's top rim away from its seam (the seam sits at +x)
  const rim = (x, y) => [x - 0.28125 * Math.SQRT1_2, y + 0.28125 * Math.SQRT1_2, 0.375];
  const onCanvas = (q) => ev((pt) => document.elementFromPoint(pt.x, pt.y) === window.jdcad.vp.dom, q);
  const edgePt = await screenOf(rim(4, 4));
  check(await onCanvas(edgePt), `the hole is in sight on the canvas (${JSON.stringify(edgePt)})`);
  await drag('Hex Cap Screw', edgePt, { hold: true });
  const lit = await ev(() => (window.jdcad.vp.hl.hover || []).map?.((x) => x.kind) || []);
  check(lit.includes('edge'), `the hole's edge lights while the tile is held over it (${JSON.stringify(lit)})`);
  check(await ev(() => !!document.querySelector('.pt-ghost svg.pt-pic') && document.querySelector('.pt-tile.ap-lifted') !== null), 'a ghost of the part follows the pointer; the tile is lifted');
  await page.mouse.up();
  await page.waitForFunction((n) => window.jdcad.doc.data.features.filter((f) => f.type === 'part').length > n, before, { timeout: 30000 }).catch(() => {});
  await wait(1500);
  let ps = await parts();
  const screw = ps.at(-1) || {};
  // its body comes a moment after the feature (later still under load): wait for it, not a fixed time
  await page.waitForFunction((id) => [...window.jdcad.vp.bodies.entries()].some(([bid, b]) => bid.startsWith(`${id}~`) && b.meta?.part?.role === 'part'), screw.id, { timeout: 30000 }).catch(() => {});
  const toasts = () => ev(() => [...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent));
  check(ps.length === before + 1 && screw.family === 'hex_cap_screw' && screw.fit === true && screw.at === 'edge', `one Insert Part on the hole edge, Fit to Hole (${JSON.stringify(screw)}; toasts ${JSON.stringify(await toasts())}; logs ${h.logs.slice(-3).join(' | ')})`);
  check((await undoTop()) === 'Insert Part', `one undo step: Insert Part (${await undoTop()})`);
  const fitted = await ev((id) => [...window.jdcad.vp.bodies.entries()].filter(([bid, b]) => bid.startsWith(`${id}~`) && b.meta?.part?.role === 'part').map(([, b]) => b.meta.part)[0] || null, screw.id);
  check(!!fitted && /^1\/2-13$/.test(fitted.size), `the screw sized to the 9/16" hole: 1/2-13 (${fitted?.size})`);
  check(await ev(() => !document.querySelector('.pt-ghost') && !document.querySelector('.pt-tile.ap-lifted')), 'the ghost is gone after the drop');
  // a washer on the plate's top face
  const facePt = await screenOf([8, 6, 0.375]);
  check(await onCanvas(facePt), 'the plate\'s top is in sight on the canvas');
  await drag('Flat Washer (SAE)', facePt);
  ps = await parts();
  check(ps.length === before + 2 && ps.at(-1).family === 'flat_washer_sae' && ps.at(-1).at === 'face' && ps.at(-1).fit === false, `a Flat Washer (SAE) on the top face (${JSON.stringify(ps.at(-1))})`);
  // a hex nut on the sketch point
  const ptPt = await screenOf([14, 6.5, 0.375]);
  await drag('Hex Nut', ptPt);
  ps = await parts();
  check(ps.length === before + 3 && ps.at(-1).family === 'hex_nut' && ps.at(-1).at === 'sketchPoint' && ps.at(-1).fit === false, `a Hex Nut on the sketch point (${JSON.stringify(ps.at(-1))})`);
  // a cap screw on the far wall of the second hole (seen through its opening): fits the hole as on its edge
  const wallPt = await ev(([cx, cy, r, zm]) => {
    const vp = window.jdcad.vp, cam = vp.nav.camera, v = cam.getWorldDirection(cam.position.clone());
    const L = Math.hypot(v.x, v.y) || 1;
    const s = vp.toScreen([cx + (v.x / L) * r, cy + (v.y / L) * r, zm]), b = vp.dom.getBoundingClientRect();
    return { x: b.left + s.x, y: b.top + s.y };
  }, [12, 4, 0.28125, 0.1875]);
  const wallAt = await ev((q) => { const t = window.jdcad.command.dropTarget(q.x, q.y); return t ? `${t.kind} ${t.item.faceType || ''}`.trim() : null; }, wallPt);
  check(wallAt === 'face CYLINDRE', `the far wall of the hole is under the pointer (${wallAt})`);
  await drag('Hex Cap Screw', wallPt);
  ps = await parts();
  const wallScrew = ps.at(-1) || {};
  const wallFit = await ev((id) => [...window.jdcad.vp.bodies.entries()].filter(([bid, b]) => bid.startsWith(`${id}~`) && b.meta?.part?.role === 'part').map(([, b]) => b.meta.part)[0] || null, wallScrew.id);
  check(ps.length === before + 4 && wallScrew.family === 'hex_cap_screw' && wallScrew.at === 'face' && wallScrew.fit === true && wallFit?.size === '1/2-13', `a Hex Cap Screw on the hole's wall fits the hole (${JSON.stringify(wallScrew)} ${wallFit?.size})`);
  // Escape lets go; the empty canvas takes nothing
  await drag('Hex Nut', await screenOf(rim(12, 4)), { hold: true });
  await page.keyboard.press('Escape');
  await wait(200);
  check(await ev(() => !document.querySelector('.pt-ghost') && !(window.jdcad.vp.hl.hover || null)), 'Escape: the ghost and the lit edge go at once');
  await page.mouse.up();
  await wait(800);
  check((await parts()).length === before + 4 && (await dlgOpen()), 'Escape lets go of the drag: nothing placed, the dialog stays');
  const empty = await ev(() => {
    const vp = window.jdcad.vp, r = vp.dom.getBoundingClientRect();
    for (const [fx, fy] of [[0.3, 0.85], [0.7, 0.85], [0.2, 0.7], [0.5, 0.12], [0.15, 0.4]]) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (document.elementFromPoint(x, y) === vp.dom && window.jdcad.command.dropTarget(x, y)?.kind === 'free') return { x, y };
    }
    return null;
  });
  check(!!empty, `an empty spot of the canvas (${JSON.stringify(empty)})`);
  if (empty) await drag('Hex Nut', empty);
  // (0.107.0) the empty canvas: the nut goes in free where the pointer's ray meets the ground (Z = 0), axis +Z, one undo step
  ps = await parts();
  const freeNut = ps.at(-1) || {};
  const freeAt = await ev((id) => { const f = window.jdcad.doc.data.features.find((x) => x.id === id); const d = window.jdcad.doc; return f?.at?.[0] ? { kind: f.at[0].kind, along: f.at[0].along, p: ['xParam', 'yParam', 'zParam'].map((k) => d.paramValue(f.at[0][k])), anchor: f.anchor } : null; }, freeNut.id);
  check(ps.length === before + 5 && freeNut.family === 'hex_nut' && freeNut.at === 'free' && freeAt?.along === '+Z' && freeAt.p[2] === 0 && freeAt.anchor === false, `dropped on the empty canvas: a free Hex Nut on the ground (${JSON.stringify(freeAt)})`);
  const under = await ev((q) => { const vp = window.jdcad.vp, s = vp.toScreen(q), r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, freeAt.p);
  check(Math.hypot(under.x - empty.x, under.y - empty.y) < 12, `the nut sits under the pointer (${Math.round(under.x - empty.x)}, ${Math.round(under.y - empty.y)} px off)`);
  check((await undoTop()) === 'Insert Part' && (await ev(() => [...document.querySelectorAll('#toasts .toast.error')].length)) === 0, 'one undo step, no message');
  await page.keyboard.press('Control+z');
  await wait(1500);
  check((await parts()).length === before + 4 && (await dlgOpen()), 'Ctrl+Z takes the free nut back (one step)');
  // undo with the dialog open
  await page.keyboard.press('Control+z');
  await wait(1500);
  check((await parts()).length === before + 3 && (await dlgOpen()), 'Ctrl+Z with the dialog open takes the last screw back');

  // ---------------------------------------------------------------- the keyboard way: Enter opens Insert Part
  const menu = await ev(() => { const t = [...document.querySelectorAll('.pt-tile')].find((x) => x.getAttribute('aria-label') === 'Hex Nut'); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 200 })); return [...document.querySelectorAll('.menu .menu-item .mi-label')].map((m) => m.textContent.trim()); });
  check(menu.some((m) => /Insert Part…/.test(m)), `the tile's right-click: Insert Part… (${menu.join(' | ')})`);
  // (the menu takes its keys a moment after it opens, as after a person's right-click: then Escape closes it alone)
  await ev(() => new Promise((r) => setTimeout(r, 60)));
  await page.keyboard.press('Escape');
  await wait(200);
  check(await ev(() => !document.querySelector('.menu')) && (await dlgOpen()), 'Escape closes the menu; the library stays');
  await ev(() => { const t = [...document.querySelectorAll('.pt-tile')].find((x) => x.getAttribute('aria-label') === 'Hex Nut'); t.focus(); });
  const nEnter = (await parts()).length;
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => [...document.querySelectorAll('.cmd-dialog .fp-title')].some((t) => t.textContent.trim() === 'INSERT PART'), null, { timeout: 15000 }).catch(() => {});
  await wait(800);
  const chosen = await ev(() => document.querySelector('.part-picker select')?.value || '');
  check(chosen === 'hex_nut' && !(await dlgOpen()), `Enter on Hex Nut opens INSERT PART with it chosen (${chosen})`);
  // (0.107.0) the same Enter does not press its OK: Insert Part with nothing picked would put the nut in free at once
  check((await dlgTitle('INSERT PART')) && (await parts()).length === nEnter, `the same Enter puts nothing in: INSERT PART stays open (${(await parts()).length - nEnter} parts added)`);
  await page.keyboard.press('Escape');
  await wait(300);

  // ---------------------------------------------------------------- 0.107.0: a face a part cannot sit on (a ball's)
  // dropped there the part goes in free where it was let go on that face, axis +Z, one undo step (then taken back, with
  // the ball, so what follows sees the design as before)
  const ballSk = (await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'arc', id: 'a', center: [-6, 0], start: [-4, 0], end: [-8, 0] }, { type: 'line', id: 'l', from: [-8, 0], to: [-4, 0] }] }, 'a half circle for a ball'))?.sketch;
  const ball = (await ok('add_feature', { command: 'revolve', inputs: { profiles: { sketch: ballSk }, axis: 'X', mode: 'full', op: 'new' } }, 'a 4" ball beside the plate'))?.bodies_created?.[0];
  await ok('set_view', { view: 'iso' });
  await wait(600);
  await ev(() => { window.jdcad.runCommand('part.library'); });
  await page.waitForFunction(() => document.querySelector('.pt-tile[aria-label="Hex Nut"]'), null, { timeout: 15000 }).catch(() => {});
  const ballPt = await screenOf([-6, 0, 2]);
  check(await onCanvas(ballPt), `the ball's top is in sight (${JSON.stringify(ballPt)})`);
  const ballAt = await ev((q) => { const t = window.jdcad.command.dropTarget(q.x, q.y); return t ? `${t.kind} ${t.item?.faceType || ''}`.trim() : null; }, ballPt);
  check(!!ball && ballAt === 'free', `over the ball's face the drop target is a free spot (${ballAt})`);
  const nBall = (await parts()).length;
  await drag('Hex Nut', ballPt);
  ps = await parts();
  const ballNut = await ev((id) => { const f = window.jdcad.doc.data.features.find((x) => x.id === id); const d = window.jdcad.doc; const a = f?.at?.[0]; return a ? { kind: a.kind, along: a.along, p: ['xParam', 'yParam', 'zParam'].map((k) => d.paramValue(a[k])) } : null; }, ps.at(-1)?.id);
  const off = ballNut?.p ? Math.hypot(ballNut.p[0] + 6, ballNut.p[1], ballNut.p[2]) : NaN;
  check(ps.length === nBall + 1 && ballNut?.kind === 'free' && ballNut.along === '+Z' && Math.abs(off - 2) < 0.06 && ballNut.p[2] > 1, `dropped on the ball: a free Hex Nut where it was let go on its face (${JSON.stringify(ballNut)}, ${off.toFixed(3)}" from the ball's centre)`);
  check((await undoTop()) === 'Insert Part', 'one undo step');
  await page.keyboard.press('Control+z');
  await wait(1500);
  check((await parts()).length === nBall, 'Ctrl+Z takes it back');
  await page.keyboard.press('Escape');
  await wait(300);
  await ok('undo', {}, 'undo the ball');
  await ok('undo', {}, 'undo its sketch');
  check(!(await call('get_body', { body: ball })).ok, 'the ball is gone again');

  // ---------------------------------------------------------------- 0.97.0: the Data Center folder
  const slabSk = (await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 's', corner: [-110, -50], size: [90, 90] }] }, 'a floor slab sketch'))?.sketch;
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: slabSk }, d1: '6 in', op: 'new' } }, 'a 6 in floor slab beside the plate');
  await ok('set_view', { view: 'iso' });
  await wait(600);
  await ev(() => { window.jdcad.runCommand('part.library'); });
  await page.waitForFunction(() => document.querySelector('.ap-lib .tree-row.ap-folder[data-group="Data Center"]'), null, { timeout: 15000 }).catch(() => {});
  const dc = (await folders()).find((f) => f.name === 'Data Center');
  check(!!dc && dc.count.replace(/\D/g, '') === '2', `a Data Center folder with its 2 parts (${JSON.stringify(dc)})`);
  if (!dc?.open) { await page.click('.ap-lib .tree-row.ap-folder[data-group="Data Center"]'); await wait(250); }
  ts = await tiles();
  check(!!ts.find((x) => x.name === 'Rack Cabinet')?.pic && !!ts.find((x) => x.name === 'Raised Floor Panel')?.pic, `a Rack Cabinet and a Raised Floor Panel tile, each with its picture (${ts.map((x) => x.name).join(', ')})`);
  const slabPt = await screenOf([-65, -5, 6]);
  check(await onCanvas(slabPt), `the slab's top is in sight (${JSON.stringify(slabPt)})`);
  const n0 = (await parts()).length;
  await drag('Rack Cabinet', slabPt);
  await page.waitForFunction((n) => window.jdcad.doc.data.features.filter((f) => f.type === 'part').length > n, n0, { timeout: 30000 }).catch(() => {});
  await wait(1500);
  const rackF = (await parts()).at(-1) || {};
  check(rackF.family === 'rack_cabinet' && rackF.size === 'AR3100 42U' && rackF.at === 'face', `a Rack Cabinet dropped on the slab: the AR3100 on its face (${JSON.stringify(rackF)})`);
  const rackName = await ev((id) => { const bid = [...window.jdcad.vp.bodies.keys()].find((b) => b.startsWith(`${id}~`)); return bid ? window.jdcad.doc.bodyState(bid).name : null; }, rackF.id);
  const rb = (await call('get_body', { body: rackName })).result?.bbox;
  const span = rb ? [rb.max[0] - rb.min[0], rb.max[1] - rb.min[1]].sort((a, b) => a - b) : [];
  check(!!rb && Math.abs(rb.min[2] - 6) < 0.01 && Math.abs(rb.max[2] - 84.39) < 0.01 && Math.abs(span[0] - 23.62) < 0.01 && Math.abs(span[1] - 42.13) < 0.01, `it stands on the slab: 23.62 x 42.13, 78.39 tall (${rackName}: ${JSON.stringify(rb)})`);
  await search('48u rack');
  ts = await tiles();
  check(ts.length === 1 && /AR3357/.test(ts[0].name), `"48u rack" finds the 48U AR3357 (${ts.map((x) => x.name).join(', ')})`);
  await search('ladder rack');
  const lr = await ev(() => document.querySelector('.ap-lib .ap-empty')?.textContent || '');
  check(/^The parts library has no .*ladder rack.* yet/.test(lr), `a ladder rack is not there yet, and the library says so (${lr})`);
  await page.click('.cmd-dialog .btn:not(.primary)').catch(() => {});
  await wait(300);
  const bom = (await call('bill_of_materials')).result;
  const eq = bom?.sections?.find((s) => s.section === 'EQUIPMENT')?.items || [];
  check(eq.length === 1 && /AR3100/.test(eq[0].description) && eq[0].weight_each_lb === 275.78, `the BOM lists the rack under EQUIPMENT at its printed 275.78 lb (${JSON.stringify(eq)})`);

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
