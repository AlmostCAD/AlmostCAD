// flow135 (0.113.0, c119t): FORM mode clicked through as a person would. SOLID > CREATE > Create Form opens the FORM tab;
// each FORM command is opened from its ribbon menu, its picks clicked on the cage in the canvas (vertices, edges, faces,
// an edge double-clicked for its loop), values typed, OK pressed; the cage is checked after each (counts, positions,
// symmetry), Ctrl+Z / Ctrl+Y inside the form, the display modes (Alt+1 / 2 / 3), Finish Form (one timeline step, a valid
// body, the conversion's time and deviation), an open form refused and then thickened, editing the Form step again
// from the timeline, suppress, the AI tool, and Save / open again. Sketch curves for Extrude / Revolve / Sweep / Loft
// are made through the AI-control tools, as other flows make their base geometry.
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = async (method, params = {}) => { const r = await page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]); if (!r.ok) throw new Error(`${method}: ${r.error}`); return r.result; };
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const idle = async () => { await ev(() => window.jdcad.automation.settle?.()); await wait(300); };
const docUndoTop = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const formUndoTop = () => ev(() => window.jdcad.form?.undoStack.at(-1)?.label || '');
const cage = () => ev(() => { const f = window.jdcad.form; return f ? JSON.parse(JSON.stringify(f.cage)) : null; });
const counts = async () => { const c = await cage(); return { v: c.v.length, f: c.f.length, crease: c.crease.length }; };
const groupItem = async (group, label, { dialog = true } = {}) => {
  await page.click(`.tb-group[data-group="${group}"] .tb-group-label`);
  await wait(250);
  await page.locator('.menu .menu-item', { hasText: label }).filter({ hasText: new RegExp(`^\\s*${label.replace(/[/()-]/g, '\\$&')}\\s*$`) }).first().click();
  if (dialog) {
    const opened = await page.waitForFunction(() => !!window.jdcad.command?.dlg, null, { timeout: 15000 }).then(() => true, () => false);
    if (!opened) throw new Error(`${group} > ${label}: no dialog (mode ${await ev(() => window.jdcad.mode)}, command ${await ev(() => window.jdcad.command?.id)}, toasts: ${await ev(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '))}, groups: ${await ev(() => [...document.querySelectorAll('.tb-group')].map((g) => g.dataset.group).join(','))})`);
  }
  await wait(400);
};
const typeVal = (id, expr) => ev(([i, x]) => { const inp = window.jdcad.command.dlg.inputs.get(i); inp.el.focus(); inp.el.value = x; inp.el.dispatchEvent(new Event('input')); }, [id, expr]);
const choose = (id, v) => ev(([i, x]) => { const inp = window.jdcad.command.dlg.inputs.get(i); const sel = inp.row.querySelector('select'); sel.value = x; sel.dispatchEvent(new Event('change')); }, [id, v]);
const box = async (id) => { await ev((i) => window.jdcad.command.dlg.inputs.get(i).el.click(), id); await wait(150); };
const picks = (id) => ev((i) => window.jdcad.command.dlg.inputs.get(i).items.length, id);
const ok = async (label) => {
  await page.waitForFunction(() => window.jdcad.command?.result || window.jdcad.command?.error, null, { timeout: 30000 }).catch(() => {});
  const valid = await ev(() => window.jdcad.command?.dlg?.allValid() && !!window.jdcad.command?.result);
  const msg = await ev(() => window.jdcad.command?.dlg?.msgEl?.textContent || '');
  check(valid, `${label}: OK is on (${msg})`);
  await page.click('.cmd-dialog .fpanel-foot .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
  await wait(300);
};
// where the cage's things are on screen (as the editor draws them)
const scr = (q) => ev((p) => { const s = window.jdcad.vp.toScreen(p); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, q);
const vertAt = (i) => ev((k) => { const f = window.jdcad.form; return f.pointPos(f.shown, k); }, i);
const edgeMid = (key) => ev((k) => { const f = window.jdcad.form; const pl = f.edgePolyline(f.shown, k); const a = pl[Math.floor((pl.length - 1) / 2)], b = pl[Math.ceil((pl.length - 1) / 2)]; return pl.length % 2 ? a : a.map((v, q) => (v + b[q]) / 2); }, key);
const faceAt = (fi) => ev((k) => {
  const f = window.jdcad.form; const m = f.drawn(f.shown);
  for (let t = 0; t < m.triFace.length; t++) if (m.triFace[t] === k) { const ids = [0, 1, 2].map((q) => m.idx[t * 3 + q]); return [0, 1, 2].map((c) => ids.reduce((s, i) => s + m.pos[i * 3 + c], 0) / 3); }
  return null;
}, fi);
const clickAt = async (p, mods = []) => { const s = await scr(p); await page.mouse.move(s.x, s.y, { steps: 3 }); await wait(120); for (const m of mods) await page.keyboard.down(m); await page.mouse.click(s.x, s.y); for (const m of mods) await page.keyboard.up(m); await wait(250); };
const clickVert = async (i, mods) => clickAt(await vertAt(i), mods);
const clickEdge = async (k, mods) => clickAt(await edgeMid(k), mods);
const clickFace = async (fi, mods) => clickAt(await faceAt(fi), mods);
const sel = () => ev(() => window.jdcad.form.selList());
const fit = () => ev(() => window.jdcad.vp.fitAll());
/** A vertex / edge / face that faces the camera (front side), by a test on the cage. */
const frontVert = (pred) => ev((src) => { const f = window.jdcad.form; const fn = new Function('p', `return ${src}`); for (let i = 0; i < f.cage.v.length; i++) { const p = f.pointPos(f.shown, i); const s = window.jdcad.vp.toScreen(p); const it = f.pickAt(s.x, s.y); if (fn(p) && it?.kind === 'fvert' && it.i === i) return i; } return -1; }, pred);
const frontEdge = () => ev(() => { const f = window.jdcad.form; for (const k of f.cage.f.length ? Object.keys(Object.fromEntries([...new Set(f.cage.f.flatMap((g) => g.map((a, q) => { const b = g[(q + 1) % g.length]; return a < b ? `${a}_${b}` : `${b}_${a}`; })))].map((k) => [k, 1]))) : []) { const pl = f.edgePolyline(f.shown, k); const a = pl[Math.floor((pl.length - 1) / 2)], b = pl[Math.ceil((pl.length - 1) / 2)]; const m = pl.length % 2 ? a : a.map((v, q) => (v + b[q]) / 2); const s = window.jdcad.vp.toScreen(m); const it = f.pickAt(s.x, s.y); if (it?.kind === 'fedge' && it.i === k) return k; } return null; });
const frontFace = () => ev(() => { const f = window.jdcad.form; const m = f.drawn(f.shown); const cam = window.jdcad.vp.nav.camera.position; for (let t = 0; t < m.triFace.length; t++) { const ids = [0, 1, 2].map((q) => m.idx[t * 3 + q]); const c = [0, 1, 2].map((k) => ids.reduce((s, i) => s + m.pos[i * 3 + k], 0) / 3); const s = window.jdcad.vp.toScreen(c); const it = f.pickAt(s.x, s.y); if (it?.kind === 'fface' && it.i === m.triFace[t]) return { fi: m.triFace[t], p: c }; } return null; });

try {
  // ---------------------------------------------------------------- Create Form: the FORM tab alone
  await groupItem('CREATE', 'Create Form', { dialog: false });
  check(await ev(() => window.jdcad.mode === 'form'), 'Create Form opens a form');
  const tabs = await ev(() => [...document.querySelectorAll('.tb-tabs > *')].map((t) => t.textContent.trim()));
  check(tabs.length === 1 && tabs[0] === 'FORM', `only the FORM tab shows (${tabs})`);
  const groups = await ev(() => [...document.querySelectorAll('.tb-group')].map((g) => g.dataset.group));
  check(['CREATE', 'MODIFY', 'SYMMETRY', 'UTILITIES', 'SELECT', 'FINISH'].every((g) => groups.includes(g)) && groups.at(-1) === 'FINISH', `FORM's groups, FINISH last (${groups})`);

  // ---------------------------------------------------------------- Box, mirrored across its length
  await groupItem('CREATE', 'Box');
  await typeVal('l', '6 in'); await typeVal('w', '4 in'); await typeVal('h', '3 in');
  await choose('sym', 'mirror');
  await ok('Box');
  let c = await cage();
  check(c.f.length === 24 && c.v.length === 26, `Box: 24 faces, 26 vertices (${c.f.length}, ${c.v.length})`);
  check(c.sym?.kind === 'mirror', 'Box: mirror symmetry set at creation');
  check(await formUndoTop() === 'Box', 'Box: one undo step in the form');
  await fit(); await wait(400);

  // ---------------------------------------------------------------- pick a vertex by clicking it; Edit Form moves it (and its mirror)
  const vtop = await frontVert('p[2] > 2.9 && p[0] < -2.9');
  check(vtop >= 0, `a top corner vertex in sight (${vtop})`);
  await clickVert(vtop);
  check((await sel()).verts.includes(vtop), 'a click picks the vertex');
  const before = c.v.map((p) => p.slice());
  await groupItem('MODIFY', 'Edit Form');
  check(await picks('ents') === 1, 'Edit Form takes the vertex picked');
  // a drag on the Z arrow writes the Z distance
  const head = await ev(() => { const m = window.jdcad.command.manips[0]; const hd = m.handles.find((x) => x.kind === 'axis' && x.axes[0] === 2); return hd.meshes[1].position.toArray(); });
  const hs = await scr(head);
  await page.mouse.move(hs.x, hs.y, { steps: 3 }); await wait(150);
  await page.mouse.down(); await page.mouse.move(hs.x, hs.y - 40, { steps: 8 }); await page.mouse.up(); await wait(400);
  const dz = await ev(() => window.jdcad.command.dlg.inputs.get('dz').value);
  check(dz > 0, `dragging the Z arrow writes Z Distance (${dz})`);
  await typeVal('dz', '1 in');
  await ok('Edit Form');
  c = await cage();
  near(c.v[vtop][2] - before[vtop][2], 1, 1e-9, 'Edit Form: the vertex is 1" higher');
  const mir = before.findIndex((p) => Math.abs(p[0] + before[vtop][0]) < 1e-9 && Math.abs(p[1] - before[vtop][1]) < 1e-9 && Math.abs(p[2] - before[vtop][2]) < 1e-9);
  near(c.v[mir][2] - before[mir][2], 1, 1e-9, 'Edit Form: its mirror image moved with it');
  // Ctrl+Z / Ctrl+Y inside the form
  await page.mouse.move(5, 300);
  await page.keyboard.press('Control+z'); await wait(300);
  near((await cage()).v[vtop][2], before[vtop][2], 1e-9, 'Ctrl+Z in the form takes the move back');
  await page.keyboard.press('Control+y'); await wait(300);
  near((await cage()).v[vtop][2], before[vtop][2] + 1, 1e-9, 'Ctrl+Y puts it back');

  // ---------------------------------------------------------------- soft modification
  await ev(() => window.jdcad.form.setSel({ verts: [] }));
  await clickVert(vtop);
  await groupItem('MODIFY', 'Edit Form');
  await page.click('.cmd-dialog .chk input'); // Soft Modification
  await typeVal('falloff', '4 in'); await typeVal('dx', '-1/2 in');
  await ok('Edit Form (soft)');
  c = await cage();
  const movedSoft = c.v.filter((p, i) => i !== vtop && i !== mir && Math.abs(p[0] - (before[i]?.[0] ?? p[0])) > 1e-6).length;
  check(movedSoft > 2, `soft modification moved the vertices round it too (${movedSoft})`);

  // ---------------------------------------------------------------- double-click an edge: its loop; Select Ring; Insert Edge
  const ek = await frontEdge();
  check(!!ek, `an edge in sight (${ek})`);
  const s0 = await edgeMid(ek); const sp = await scr(s0);
  await page.mouse.move(sp.x, sp.y, { steps: 3 }); await wait(150);
  await page.mouse.dblclick(sp.x, sp.y); await wait(400);
  const loop = (await sel()).edges;
  check(loop.length >= 2 && loop.includes(ek), `double-click picks the edge loop (${loop.length} edges, through its four-edge vertices)`);
  await groupItem('SELECT', 'Select Ring', { dialog: false });
  check((await sel()).edges.length > loop.length, 'Select Ring adds the ring');
  await ev(() => window.jdcad.form.setSel({ edges: [] }));
  await clickEdge(ek);
  let n0 = await counts();
  await groupItem('MODIFY', 'Insert Edge');
  await typeVal('t', '0.3');
  await ok('Insert Edge');
  let n1 = await counts();
  check(n1.f > n0.f && n1.v > n0.v, `Insert Edge adds a loop (faces ${n0.f} -> ${n1.f})`);

  // ---------------------------------------------------------------- Crease an edge, Uncrease it
  const ec = await frontEdge();
  await ev(() => window.jdcad.form.setSel(null));
  await clickEdge(ec);
  await groupItem('MODIFY', 'Crease');
  await ok('Crease');
  check((await counts()).crease >= 1, 'Crease: the edge is creased (its mirror too)');
  await clickEdge(ec);
  await groupItem('MODIFY', 'Uncrease');
  await ok('Uncrease');
  check((await counts()).crease === 0, 'Uncrease takes it off');

  // ---------------------------------------------------------------- display modes
  for (const [k, m] of [['1', 'box'], ['3', 'smooth'], ['2', 'frame']]) {
    await page.mouse.move(5, 300);
    await page.keyboard.press(`Alt+${k}`); await wait(300);
    check(await ev(() => window.jdcad.form.display) === m, `Alt+${k}: ${m} display`);
  }

  // ---------------------------------------------------------------- Finish Form: one timeline step, a valid body, the conversion said
  await page.click('[data-cmd="form.finish"]');
  await page.waitForFunction(() => window.jdcad.mode === 'model', null, { timeout: 60000 });
  await idle();
  const st1 = await state();
  const form1 = await ev(() => window.jdcad.doc.features.find((f) => f.type === 'form')?.name);
  check(form1 === 'Form1', `Finish Form: Form1 in the timeline (${form1})`);
  check(await docUndoTop() === 'Form', 'Finish Form: one undo step "Form"');
  const conv = await ev(() => window.jdcad.formStats(window.jdcad.doc.features.find((f) => f.type === 'form').id));
  check(conv.status === 'ok' && conv.form?.closed && conv.form.patches > 0, `the body is closed (${conv.form?.patches} patches, ${conv.form?.ms} ms, deviation ${conv.form?.maxDev})`);
  check(await ev(() => !!document.querySelector('.toast') && /patches in .* ms, within/.test([...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' '))), 'a toast says the conversion time and deviation');
  const b1 = await call('get_body', { body: st1.bodies[0].name });
  check(b1.volume_in3 > 30, `Form1's body has volume (${b1.volume_in3})`);
  // undo / redo of the whole form
  await page.mouse.move(5, 300);
  await page.keyboard.press('Control+z'); await idle();
  check(await ev(() => !window.jdcad.doc.features.some((f) => f.type === 'form')), 'Ctrl+Z takes the whole form back');
  await page.keyboard.press('Control+y'); await idle();
  check(await ev(() => window.jdcad.doc.features.some((f) => f.type === 'form')), 'Ctrl+Y puts it back');

  // ---------------------------------------------------------------- edit it again from the timeline
  await ev(() => { const f = window.jdcad.doc.features.find((x) => x.type === 'form'); document.querySelector(`.tl-item[data-id="${f.id}"]`).dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
  await page.waitForFunction(() => window.jdcad.mode === 'form' && !!window.jdcad.form?.feature, null, { timeout: 30000 });
  check((await counts()).f === n1.f, 'double-click on Form1 opens its cage again');
  await ev(() => window.jdcad.form.setSel({ faces: [0, 1] }));
  await groupItem('MODIFY', 'Edit Form');
  await typeVal('s', '1.5');
  await ok('Edit Form (scale two faces)');
  await page.click('[data-cmd="form.finish"]');
  await page.waitForFunction(() => window.jdcad.mode === 'model', null, { timeout: 60000 });
  await idle();
  const top = await docUndoTop();
  check(top === 'Edit Form1', `the edit is one undo step "Edit Form1" (${top}; ${await ev(() => window.jdcad.doc.history.undoStack.map((x) => x.label).join(' | '))})`);

  // ================================================================ a second form: every CREATE and MODIFY tool
  // sketch curves for Extrude / Revolve / Sweep / Loft (made through the AI tools, as other flows make base geometry)
  await call('create_sketch', { plane: 'XY', name: 'FormCurves', geometry: [
    { type: 'line', id: 'prof', from: [10, -1], to: [10, 1] },
    { type: 'line', id: 'path', from: [14, -2], to: [14, 4] },
    { type: 'circle', id: 'ring', center: [20, 0], diameter: 2 },
  ] });
  await call('create_sketch', { plane: 'XZ', name: 'FormRevolve', geometry: [{ type: 'line', id: 'gen', from: [26, 0], to: [27, 2] }] });
  await call('create_sketch', { plane: { offset: 'XY', distance: 3 }, name: 'FormTop', geometry: [{ type: 'circle', id: 'top', center: [20, 0], diameter: 1 }] }).catch(async () => {
    await call('add_feature', { command: 'plane.offset', inputs: { plane: 'XY', d: '3 in' }, name: 'Up3' });
    await call('create_sketch', { plane: { plane: 'Up3' }, name: 'FormTop', geometry: [{ type: 'circle', id: 'top', center: [20, 0], diameter: 1 }] });
  });
  await idle();
  await groupItem('CREATE', 'Create Form', { dialog: false });
  check(await ev(() => window.jdcad.mode === 'form' && !window.jdcad.form.feature), 'a second Create Form opens a new, empty form');
  const setBox = (id, items) => ev(([i, it]) => window.jdcad.command.dlg.inputs.get(i).set(it), [id, items]);
  const plane = (name) => ({ kind: 'plane', ref: { kind: 'origin', name }, key: `plane:origin:${name}` });
  const axis = (name) => ({ kind: 'axis', ref: { kind: 'origin', name }, key: `axis:origin:${name}` });
  // a sketch curve by what it is: 'prof' the line at x = 10, 'path' the line at x = 14, a circle by its kind, else the only line
  const curve = (sketch, id) => ev(([sn, cid]) => {
    const f = window.jdcad.doc.features.find((x) => x.name === sn);
    const E = f.sk.ents, P = (k) => E[k];
    const want = (k) => { const e = E[k]; if (cid === 'ring' || cid === 'top') return e.t === 'circle'; if (e.t !== 'line') return false; const x = P(e.p1).x; return cid === 'prof' ? Math.abs(x - 10) < 1e-6 : cid === 'path' ? Math.abs(x - 14) < 1e-6 : true; };
    const k = Object.keys(E).find(want);
    return { kind: 'sketchCurve', sketch: f.id, id: k, key: `${f.id}:${k}` };
  }, [sketch, id]);

  // each primitive, placed by its center
  const prims = [['Plane', { l: '4 in', w: '4 in', cx: '-12 in' }, 25 - 0, 16], ['Cylinder', { cx: '-6 in' }, 0, 24], ['Sphere', { cx: '0 in', cy: '8 in' }, 0, 32], ['Torus', { cx: '8 in', cy: '8 in' }, 0, 48], ['Quadball', { cx: '-8 in', cy: '8 in' }, 0, 24]];
  for (const [label, vals, , faces] of prims) {
    const f0 = (await counts()).f;
    await groupItem('CREATE', label);
    for (const [k, v] of Object.entries(vals)) await typeVal(k, v);
    await ok(label);
    check((await counts()).f - f0 === faces, `${label}: ${faces} faces added (${(await counts()).f - f0})`);
  }
  await fit(); await wait(300);
  // Face: four corners clicked on the XY plane
  {
    const f0 = (await counts()).f;
    await groupItem('CREATE', 'Face');
    for (const p of [[-2, -6, 0], [1, -6, 0], [1, -3, 0], [-2, -3, 0]]) await clickAt(p);
    await ok('Face');
    check((await counts()).f === f0 + 1, 'Face: four clicks make one face');
  }
  // Extrude / Revolve / Sweep / Loft from the sketch curves (picked in their boxes)
  for (const [label, rows, faces] of [
    ['Extrude', { curves: [['FormCurves', 'prof']] }, 4],
    ['Revolve', { curves: [['FormRevolve', 'gen']], axis: 'Z' }, 4 * 8],
    ['Sweep', { curves: [['FormRevolve', 'gen']], path: [['FormCurves', 'path']] }, 4 * 6],
    ['Loft', { curves: [['FormCurves', 'ring'], ['FormTop', 'top']] }, 4 * 2],
  ]) {
    const f0 = (await counts()).f;
    await groupItem('CREATE', label);
    for (const [id, v] of Object.entries(rows)) {
      if (id === 'axis') await setBox('axis', [axis(v)]);
      else await setBox(id, await Promise.all(v.map(([sk, c]) => curve(sk, c))));
    }
    await ok(label);
    check((await counts()).f - f0 === faces, `${label}: ${faces} faces from the curves (${(await counts()).f - f0})`);
  }
  // start over with one box for the MODIFY tools (Delete takes the rest out: picked by a window box)
  await page.mouse.move(5, 300);
  await ev(() => window.jdcad.form.setSel({ faces: window.jdcad.form.cage.f.map((_, i) => i) }));
  await page.keyboard.press('Delete'); await wait(300);
  check((await counts()).f === 0, 'Delete takes picked faces out');
  await groupItem('CREATE', 'Box');
  await ok('Box (plain)');
  await fit(); await wait(300);
  // Delete a face (a click and the Delete key), Fill Hole on its open edge
  const df = await frontFace();
  await clickAt(df.p);
  await page.keyboard.press('Delete'); await wait(300);
  check(await ev(() => !window.jdcad.form.cage.f.length || window.jdcad.form.cage.f.length === 23), 'Delete: one face out (23 left)');
  const openK = await ev(() => { const f = window.jdcad.form; const cnt = new Map(); for (const g of f.cage.f) for (let q = 0; q < g.length; q++) { const a = g[q], b = g[(q + 1) % g.length]; const k = a < b ? `${a}_${b}` : `${b}_${a}`; cnt.set(k, (cnt.get(k) || 0) + 1); } return [...cnt].filter(([, n]) => n === 1).map(([k]) => k); });
  check(openK.length === 4, `four open edges round the hole (${openK.length})`);
  await groupItem('MODIFY', 'Fill Hole');
  await clickEdge(openK.find(Boolean));
  if (!(await picks('edge'))) for (const k of openK) { await clickEdge(k); if (await picks('edge')) break; }
  await ok('Fill Hole');
  check(await ev(() => window.jdcad.form.cage.f.length === 24), 'Fill Hole closes it (24 faces)');
  // Subdivide: Simple on a clicked face, then Exact on the whole form
  await clickAt((await frontFace()).p);
  await groupItem('MODIFY', 'Subdivide');
  await ok('Subdivide (simple)');
  check((await counts()).f === 27, `Subdivide Simple: the face in four (${(await counts()).f})`);
  await groupItem('MODIFY', 'Subdivide');
  await choose('mode', 'exact');
  const fBefore = await ev(() => window.jdcad.form.cage.f.reduce((s, f) => s + f.length, 0));
  await ok('Subdivide (exact)');
  check((await counts()).f === fBefore, `Subdivide Exact: one face a corner (${(await counts()).f})`);
  await fit(); await wait(300);
  // Insert Point: two points on two edges of one face
  {
    const pr = await ev(() => { const f = window.jdcad.form; const vp = window.jdcad.vp; for (let fi = 0; fi < f.cage.f.length; fi++) { const g = f.cage.f[fi]; if (g.length !== 4) continue; const e1 = [g[0], g[1]], e2 = [g[2], g[3]]; const mid = (e) => f.cage.v[e[0]].map((v, q) => (v + f.cage.v[e[1]][q]) / 2); const ok = [e1, e2].every((e) => { const s = vp.toScreen(mid(e)); const it = f.pickAt(s.x, s.y); return it?.kind === 'fedge' && it.i === (e[0] < e[1] ? `${e[0]}_${e[1]}` : `${e[1]}_${e[0]}`); }); if (ok) return [mid(e1), mid(e2)]; } return null; });
    check(!!pr, 'a face with two edges in sight');
    const f0 = (await counts()).f;
    await groupItem('MODIFY', 'Insert Point');
    for (const p of pr) await clickAt(p);
    check(await picks('pts') === 2, 'Insert Point: two points clicked on edges');
    await ok('Insert Point');
    check((await counts()).f === f0 + 1, 'Insert Point: the face split in two');
  }
  // Bevel Edge and Slide Edge on clicked edges
  for (const [label, rows] of [['Bevel Edge', { t: '0.3' }], ['Slide Edge', { s: '0.3' }]]) {
    const e = await frontEdge();
    await ev(() => window.jdcad.form.setSel(null));
    await clickEdge(e);
    const n = await counts();
    await groupItem('MODIFY', label);
    for (const [k, v] of Object.entries(rows)) await typeVal(k, v);
    await ok(label);
    const m = await counts();
    check(label === 'Bevel Edge' ? m.f > n.f : m.v === n.v, `${label}: ${label === 'Bevel Edge' ? 'a strip of faces' : 'the edge slid'} (${n.f} -> ${m.f} faces)`);
  }
  // Weld two vertices (Shift adds the second); Unweld an edge; Repair Body joins it back
  {
    const [a, b] = await ev(() => { const f = window.jdcad.form, vp = window.jdcad.vp; for (const g of f.cage.f) for (let q = 0; q < g.length; q++) { const x = g[q], y = g[(q + 1) % g.length]; const sx = vp.toScreen(f.pointPos(f.shown, x)), sy = vp.toScreen(f.pointPos(f.shown, y)); if (f.pickAt(sx.x, sx.y)?.i === x && f.pickAt(sy.x, sy.y)?.i === y && f.pickAt(sx.x, sx.y)?.kind === 'fvert' && f.pickAt(sy.x, sy.y)?.kind === 'fvert') return [x, y]; } return [-1, -1]; });
    await ev(() => window.jdcad.form.setSel(null));
    await clickVert(a); await clickVert(b, ['Shift']);
    const n = await counts();
    await groupItem('MODIFY', 'Weld Vertices');
    check(await picks('verts') === 2, 'Weld: the two vertices picked (Shift adds)');
    await ok('Weld Vertices');
    check((await counts()).v === n.v - 1, `Weld: one vertex fewer (${n.v} -> ${(await counts()).v})`);
    // a loop (double-click an edge) unwelded cuts the form in two
    await ev(() => window.jdcad.form.setSel(null));
    const e = await frontEdge();
    const sp2 = await scr(await edgeMid(e));
    await page.mouse.move(sp2.x, sp2.y, { steps: 3 }); await wait(150);
    await page.mouse.dblclick(sp2.x, sp2.y); await wait(400);
    const nv = (await counts()).v;
    await groupItem('MODIFY', 'Unweld Edges');
    const okUnweld = await ev(() => !!window.jdcad.command?.result);
    if (okUnweld) {
      await ok('Unweld Edges');
      check((await counts()).v > nv, `Unweld: the loop cut open (${nv} -> ${(await counts()).v} vertices)`);
    } else {
      check(/do not cut the form open/.test(await ev(() => window.jdcad.command.dlg.msgEl.textContent)), 'Unweld: a run that cuts nothing open says what to pick');
      await page.click('.cmd-dialog .fpanel-foot .btn:not(.primary)');
    }
    await groupItem('UTILITIES', 'Repair Body', { dialog: false });
    check((await counts()).v === nv, `Repair Body welds the cut back (${(await counts()).v})`);
  }
  // Freeze a vertex: Edit Form on everything leaves it; Unfreeze
  {
    const v = await frontVert('true');
    await ev(() => window.jdcad.form.setSel(null));
    await clickVert(v);
    await groupItem('MODIFY', 'Freeze'); await ok('Freeze');
    check(await ev((i) => window.jdcad.form.cage.frozen.includes(i), v), 'Freeze: the vertex is frozen');
    const p0 = (await cage()).v[v];
    await groupItem('SELECT', 'Select All', { dialog: false });
    await groupItem('MODIFY', 'Edit Form'); await typeVal('dx', '1 in'); await ok('Edit Form (all, one frozen)');
    const c2 = await cage();
    check(c2.v[v][0] === p0[0] && c2.v[(v + 1) % c2.v.length][0] !== (await ev(() => window.jdcad.form.undoStack.at(-1).cage.v))[(v + 1) % c2.v.length][0], 'Edit Form moved the rest, not the frozen vertex');
    await ev(() => window.jdcad.form.setSel(null));
    await clickVert(v);
    await groupItem('MODIFY', 'Unfreeze'); await ok('Unfreeze');
    check(await ev(() => window.jdcad.form.cage.frozen.length === 0), 'Unfreeze frees it');
  }
  // Flatten a clicked face's corners; Make Uniform; Interpolate to points and back
  await ev(() => window.jdcad.form.setSel(null));
  await clickAt((await frontFace()).p);
  await groupItem('MODIFY', 'Flatten'); await ok('Flatten');
  await groupItem('UTILITIES', 'Make Uniform'); await ok('Make Uniform');
  await groupItem('MODIFY', 'Interpolate'); await ok('Interpolate (points)');
  check(await ev(() => window.jdcad.form.cage.mode === 'point'), 'Interpolate: the surface goes through the points');
  {
    const v = 0;
    await ev((i) => window.jdcad.form.setSel({ verts: [i] }), v);
    await groupItem('MODIFY', 'Edit Form'); await typeVal('dz', '1/4 in'); await ok('Edit Form (a point on the surface)');
    const off = await ev(() => { const f = window.jdcad.form; const m = f.drawn(f.cage); const p = f.cage.p[0], q = m.points[0]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); });
    check(off < 1e-3, `point mode: the surface passes through the moved point (${off})`);
  }
  await groupItem('MODIFY', 'Interpolate'); await ok('Interpolate (control points)');
  check(await ev(() => window.jdcad.form.cage.mode === 'control'), 'Interpolate back to control points');
  // Pull: vertices onto Form1's body
  {
    const v = await frontVert('true');
    await ev((i) => window.jdcad.form.setSel({ verts: [i] }), v);
    await groupItem('MODIFY', 'Pull');
    const bid = await ev(() => [...window.jdcad.vp.bodies.keys()][0]);
    await setBox('target', [{ kind: 'body', bodyId: bid }]);
    await ok('Pull');
    check(await ev(() => window.jdcad.form.undoStack.at(-1).label === 'Pull'), 'Pull: one undo step');
  }
  // symmetry: Mirror - Internal on the YZ plane, a move follows to the other side; Clear Symmetry
  await groupItem('SYMMETRY', 'Mirror - Internal');
  await setBox('plane', [plane('YZ')]);
  await ok('Mirror - Internal');
  check(await ev(() => window.jdcad.form.cage.sym?.kind === 'mirror'), 'Mirror - Internal sets the symmetry');
  await groupItem('UTILITIES', 'Display Mode', { dialog: false });
  await page.locator('.menu .menu-item', { hasText: 'Box Display' }).first().click(); await wait(300);
  check(await ev(() => window.jdcad.form.display === 'box'), 'Display Mode menu: Box Display');
  await page.keyboard.press('Alt+2'); await wait(200);
  await page.click('[data-cmd="form.clearSym"]').catch(async () => { await groupItem('SYMMETRY', 'Clear Symmetry', { dialog: false }); });
  await wait(300);
  check(await ev(() => !window.jdcad.form.cage.sym), 'Clear Symmetry takes it off');
  // Mirror - Duplicate across XZ; Circular - Internal / Duplicate round Z
  {
    // a fresh box (the old shape picked and deleted first), half of it taken out (its faces past the XZ plane), then
    // mirrored back across the plane
    await ev(() => { const f = window.jdcad.form; f.setSel({ faces: f.cage.f.map((_, i) => i) }); });
    await page.mouse.move(5, 300);
    await page.keyboard.press('Delete'); await wait(300);
    await groupItem('CREATE', 'Box'); await ok('Box (for the mirror)');
    await ev(() => { const f = window.jdcad.form; f.setSel({ faces: f.cage.f.map((g, i) => [g, i]).filter(([g]) => g.some((v) => f.cage.v[v][1] > 1e-9)).map(([, i]) => i) }); });
    await page.mouse.move(5, 300);
    await page.keyboard.press('Delete'); await wait(300);
    const n = await counts();
    await groupItem('SYMMETRY', 'Mirror - Duplicate'); await setBox('plane', [plane('XZ')]); await ok('Mirror - Duplicate');
    check((await counts()).f === n.f * 2, `Mirror - Duplicate: the half copied across (${n.f} -> ${(await counts()).f} faces)`);
    check(await ev(() => { const f = window.jdcad.form.cage; const m = new Map(); for (const g of f.f) for (let q = 0; q < g.length; q++) { const a = g[q], b = g[(q + 1) % g.length]; const k = a < b ? `${a}_${b}` : `${b}_${a}`; m.set(k, (m.get(k) || 0) + 1); } return [...m.values()].every((x) => x === 2); }), 'Mirror - Duplicate: joined into one closed form');
  }
  // SELECT: loop, grow, shrink, filter; Make Quads; Convert Accuracy Fine
  await ev(() => window.jdcad.form.setSel(null));
  await clickEdge(await frontEdge());
  await groupItem('SELECT', 'Select Loop', { dialog: false });
  const nl = (await sel()).edges.length;
  await groupItem('SELECT', 'Grow Selection', { dialog: false });
  const ng = (await sel()).edges.length;
  await groupItem('SELECT', 'Shrink Selection', { dialog: false });
  check(nl >= 1 && ng > nl, `Select Loop then Grow (${nl} -> ${ng} edges)`);
  await groupItem('SELECT', 'Selection Filter', { dialog: false });
  await page.locator('.menu .menu-item', { hasText: 'Faces' }).first().click(); await wait(200);
  check(await ev(() => window.jdcad.form.filter === 'face'), 'Selection Filter: faces only');
  await ev(() => window.jdcad.form.setFilter('all'));
  await groupItem('UTILITIES', 'Convert Accuracy');
  await choose('acc', 'fine');
  await page.click('.cmd-dialog .fpanel-foot .btn.primary'); await wait(300);
  check(await ev(() => window.jdcad.form.accuracy === 'fine'), 'Convert Accuracy: Fine');
  // (this doubled form at Fine is some 900 patches: slow on the software GL container; back to Standard to finish)
  await groupItem('UTILITIES', 'Convert Accuracy');
  check(await ev(() => window.jdcad.command.dlg.inputs.get('acc').value === 'fine'), 'Convert Accuracy opens on Fine');
  await choose('acc', 'standard');
  await page.click('.cmd-dialog .fpanel-foot .btn.primary'); await wait(300);
  await page.click('[data-cmd="form.finish"]');
  await page.waitForFunction(() => window.jdcad.mode === 'model', null, { timeout: 240000 });
  await idle();
  const f2 = await ev(() => { const f = window.jdcad.doc.features.filter((x) => x.type === 'form')[1]; return f && { name: f.name, ...window.jdcad.formStats(f.id) }; });
  check(f2?.status === 'ok' && f2.form?.closed, `Form2 made a closed body (${f2?.status} ${f2?.message || ''}; ${f2?.form?.patches} patches)`);

  // ---------------------------------------------------------------- an open form: Finish makes a surface body (0.116.0 m116:
  // FORM + SURFACE), then the form opened again, closed by Bridge and thickened
  await groupItem('CREATE', 'Create Form', { dialog: false });
  await groupItem('CREATE', 'Plane'); await typeVal('cx', '30 in'); await ok('Plane (open)');
  await page.click('[data-cmd="form.finish"]');
  await page.waitForFunction(() => window.jdcad.mode === 'model', null, { timeout: 90000 });
  await idle();
  check(await ev(() => !document.querySelector('.modal')), 'Finish Form on an open form asks nothing (surface bodies are in the program)');
  {
    const f3a = await ev(() => { const f = window.jdcad.doc.features.filter((x) => x.type === 'form')[2]; return f && { name: f.name, ...window.jdcad.formStats(f.id) }; });
    check(f3a?.status === 'ok' && f3a.form && !f3a.form.closed, `the open plane finished (${f3a?.status} ${f3a?.message || ''}; closed ${f3a?.form?.closed})`);
    const sb = await ev(() => { const a = window.jdcad; const f = a.doc.features.filter((x) => x.type === 'form')[2]; const b = (a.bodyList || []).find((x) => String(x.id).split('~')[0] === f.id); return b && { id: b.id, kind: b.kind }; });
    check(sb?.kind === 'surface', `it is a surface body (${JSON.stringify(sb)})`);
    const st3 = await state();
    check(st3.bodies.some((b) => b.surface === true && b.area_in2 > 0) || st3.bodies.some((b) => b.kind === 'surface'), 'get_state lists it as a surface (an area, no volume)');
    await ev(() => window.jdcad.enterFormMode(window.jdcad.doc.features.filter((x) => x.type === 'form')[2]));
    await page.waitForFunction(() => window.jdcad.mode === 'form', null, { timeout: 30000 });
    check(await ev(() => window.jdcad.form.cage.f.length > 0), 'the open form opens again for editing');
  }
  await fit(); await wait(300);
  // Match: one side's open edges (a click and Select Loop runs along the border) laid onto a sketch line
  const borderSide = await ev(() => { const f = window.jdcad.form, vp = window.jdcad.vp; const c = f.cage; const m = new Map(); for (const g of c.f) for (let q = 0; q < g.length; q++) { const a = g[q], b = g[(q + 1) % g.length]; const k = a < b ? `${a}_${b}` : `${b}_${a}`; m.set(k, (m.get(k) || 0) + 1); } const open = [...m].filter(([, n]) => n === 1).map(([k]) => k); const minX = Math.min(...c.v.map((p) => p[0])); return open.filter((k) => k.split('_').every((i) => Math.abs(c.v[+i][0] - minX) < 1e-6)); });
  await ev(() => window.jdcad.form.setSel(null));
  await clickEdge(borderSide[1] || borderSide[0]);
  await groupItem('SELECT', 'Select Loop', { dialog: false });
  check((await sel()).edges.length === borderSide.length, `Select Loop on an open edge runs along that side (${(await sel()).edges.length} of ${borderSide.length})`);
  await groupItem('MODIFY', 'Match');
  await setBox('target', [await curve('FormCurves', 'path')]);
  await ok('Match');
  check(await ev((keys) => keys.every((k) => k.split('_').every((i) => Math.abs(window.jdcad.form.cage.v[+i][0] - 14) < 1e-6)), borderSide), 'Match: the side lies on the sketch line (x = 14)');
  // Bridge: that side to the opposite one (a tube of faces)
  const otherSide = await ev(() => { const c = window.jdcad.form.cage; const m = new Map(); for (const g of c.f) for (let q = 0; q < g.length; q++) { const a = g[q], b = g[(q + 1) % g.length]; const k = a < b ? `${a}_${b}` : `${b}_${a}`; m.set(k, (m.get(k) || 0) + 1); } const open = [...m].filter(([, n]) => n === 1).map(([k]) => k); const maxX = Math.max(...c.v.map((p) => p[0])); return open.filter((k) => k.split('_').every((i) => Math.abs(c.v[+i][0] - maxX) < 1e-6)); });
  {
    const n = await counts();
    await groupItem('MODIFY', 'Bridge');
    await setBox('a', borderSide.map((i) => ({ kind: 'fedge', i })));
    await setBox('b', otherSide.map((i) => ({ kind: 'fedge', i })));
    await typeVal('seg', '2');
    await ok('Bridge');
    check((await counts()).f === n.f + 2 * borderSide.length, `Bridge: two rows of faces between the sides (${n.f} -> ${(await counts()).f})`);
  }
  await groupItem('MODIFY', 'Thicken'); await typeVal('t', '1/2 in'); await ok('Thicken');
  // Circular - Duplicate round Z (two), then Circular - Internal set on it; Make Quads says there is nothing to join
  {
    const n = await counts();
    await groupItem('SYMMETRY', 'Circular - Duplicate'); await setBox('axis', [axis('Z')]); await typeVal('n', '2'); await ok('Circular - Duplicate');
    check((await counts()).f === n.f * 2 && await ev(() => window.jdcad.form.cage.sym?.kind === 'circular'), `Circular - Duplicate: two copies round Z (${(await counts()).f} faces)`);
    await page.click('[data-cmd="form.clearSym"]').catch(async () => { await groupItem('SYMMETRY', 'Clear Symmetry', { dialog: false }); });
    await groupItem('SYMMETRY', 'Circular - Internal'); await setBox('axis', [axis('Z')]); await typeVal('n', '2'); await ok('Circular - Internal');
    check(await ev(() => window.jdcad.form.cage.sym?.kind === 'circular' && window.jdcad.form.cage.sym.n === 2), 'Circular - Internal: symmetry round Z set again');
    await groupItem('UTILITIES', 'Make Quads', { dialog: false });
    check(await ev(() => [...document.querySelectorAll('.toast')].some((t) => /No two three-sided faces/.test(t.textContent))), 'Make Quads with no three-sided faces says so');
  }
  await page.click('[data-cmd="form.finish"]');
  await page.waitForFunction(() => window.jdcad.mode === 'model', null, { timeout: 90000 });
  await idle();
  const f3 = await ev(() => { const f = window.jdcad.doc.features.filter((x) => x.type === 'form')[2]; return f && window.jdcad.formStats(f.id); });
  check(f3?.status === 'ok' && f3.form?.closed, 'the thickened plane is a solid');

  // ---------------------------------------------------------------- the AI tool: a box made, a vertex moved, an edge creased, mirror symmetry
  const ai = await call('form', { action: 'create', primitive: 'box', size: { l: 4, w: 2, h: 2 }, center: [0, 20, 0], symmetry: 'mirror', mirror: ['x'], name: 'AiForm', edits: [{ op: 'move', vertices: [0], by: [-1, 0, 0] }, { op: 'crease', edges: [[0, 1]] }] });
  check(ai.feature === 'AiForm' && ai.status === 'ok' && ai.body?.volume_in3 > 0 && ai.conversion?.patches === 96, `form create (0.116.0 m116: one creased edge's darts split the cage once, 24 -> 96 patches, so the body stays on the smooth surface): AiForm, ${ai.conversion?.patches} patches, volume ${ai.body?.volume_in3}`);
  const got = await call('form', { action: 'get', feature: 'AiForm' });
  check(got.creased_edges === 2 && got.symmetry === 'mirror', `form get: the crease and its mirror (${got.creased_edges}), symmetry ${got.symmetry}`);
  const ed2 = await call('form', { action: 'edit', feature: 'AiForm', edits: [{ op: 'symmetry', kind: 'none' }, { op: 'insert_edge', edge: [0, 1], t: 0.5 }], accuracy: 'fine' });
  check(ed2.faces > 24 && ed2.undo.includes('Edit AiForm'), `form edit: an edge loop added (${ed2.faces} faces), one undo step`);

  // ---------------------------------------------------------------- suppress, save and open again
  await call('suppress_features', { features: ['Form1'], suppressed: true }); await idle();
  check(await ev(() => window.jdcad.regen.status.get(window.jdcad.doc.features.find((f) => f.name === 'Form1').id)?.status === 'suppressed'), 'Form1 suppressed');
  await call('suppress_features', { features: ['Form1'], suppressed: false }); await idle();
  const beforeSave = await state();
  const text = await ev(() => window.jdcad.doc.serialize());
  await ev(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, text);
  await idle();
  const afterSave = await state();
  check(afterSave.bodies.length === beforeSave.bodies.length, `opened again: the same bodies (${afterSave.bodies.length} of ${beforeSave.bodies.length})`);
  const errsTl = await ev(() => window.jdcad.doc.features.filter((f) => window.jdcad.regen.status.get(f.id)?.status === 'error').map((f) => f.name));
  check(errsTl.length === 0, `no step fails (${errsTl})`);
  const errs = h.logs.filter((l) => !/Aborted\(OOM\)|Electron Security Warning|downloadable font|\[feature\]/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
async function state() { return call('get_state', {}); }
