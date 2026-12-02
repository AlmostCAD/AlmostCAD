// JDuctCAM's new fittings in JDcad (0.24.0), end to end, with a stand-in JDuctCAM on its port (the list, a 3D box
// for any fitting, a refusal and "not running" on cue):
//   - TAKEOFF > MODIFY: an elbow's Type offers JDuctCAM's elbows (octagonal...), its own values follow; Add Accessory
//     puts a damper in a straight, its Type makes it an access door; the sent job carries them; the AI's edit ops
//   - DESIGN > DUCT > JDuctCAM Fitting: find a fitting, its own fields, JDuctCAM's 3D as the body; a refusal and
//     JDuctCAM not running said in the dialog; edit it; the duct job lists it; the AI's add_feature
//   - no console errors
import fs from 'node:fs';
import { launch } from './harness.mjs';

const H = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-heights.json', import.meta.url), 'utf8'));
const LIST = JSON.parse(fs.readFileSync(new URL('../src/duct/jductcam-fittings.json', import.meta.url), 'utf8'));

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const propsTitle = () => ws(() => document.querySelector('#takeoff-props .dgroup-head')?.textContent || '');
const propRow = (label) => ws((l) => { const r = [...document.querySelectorAll('#takeoff-props .drow')].find((x) => x.querySelector('label')?.textContent === l); return r ? { value: r.querySelector('.inp').value, options: r.querySelector('select') ? [...r.querySelectorAll('option')].map((o) => o.value) : null } : null; }, label);
const pickSelect = async (label, value) => {
  await ws(([l, v]) => { const r = [...document.querySelectorAll('#takeoff-props .drow')].find((x) => x.querySelector('label')?.textContent === l); const s = r.querySelector('select'); s.value = v; s.dispatchEvent(new Event('change')); }, [label, value]);
  await wait(500);
};
const setProp = async (label, text) => {
  const ok = await ws((l) => { const r = [...document.querySelectorAll('#takeoff-props .drow')].find((x) => x.querySelector('label')?.textContent === l); if (!r) return false; r.querySelector('.inp').setAttribute('data-t', '1'); return true; }, label);
  if (!ok) return false;
  await page.fill('#takeoff-props .inp[data-t="1"]', text);
  await page.press('#takeoff-props .inp[data-t="1"]', 'Enter');
  await ws(() => document.querySelector('#takeoff-props .inp[data-t="1"]')?.removeAttribute('data-t'));
  await wait(400);
  return true;
};
const spot = (key, match) => ws(([k, m]) => {
  const w = window.jdcad.takeoffWs;
  const p = w.tm.item(k).pieces.find((x) => Object.entries(m).every(([a, b]) => x[a] === b));
  if (!p) return null;
  const at = p.at || p.a.map((a, i) => (a + p.b[i]) / 2);
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...at));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, [key, match]);
const clickAt = async (p) => { await page.mouse.move(p.x, p.y); await wait(120); await page.mouse.click(p.x, p.y); await wait(300); };

// ── the stand-in JDuctCAM ──
let mode = 'up';
const meshOf = (it) => {
  // a W x D duct L long (round: its diameter square) as JDuctCAM gives it: every triangle its own three points
  const W = it.width || it.fit_params?.dia || it.diameter || 12, D = it.depth || it.fit_params?.dia || it.diameter || 12, L = it.length || 24;
  const x = W / 2, y = D / 2;
  const vertices = [], faces = [], normals = [], pieces = [];
  const side = (name, a, b, c, d, n) => { for (const t of [[a, b, c], [a, c, d]]) { const i = vertices.length; vertices.push(...t); faces.push([i, i + 1, i + 2]); normals.push(n); pieces.push(name); } };
  side('BTM', [-x, -y, 0], [x, -y, 0], [x, -y, L], [-x, -y, L], [0, -1, 0]);
  side('TOP', [-x, y, 0], [-x, y, L], [x, y, L], [x, y, 0], [0, 1, 0]);
  side('RGT', [x, -y, 0], [x, y, 0], [x, y, L], [x, -y, L], [1, 0, 0]);
  side('LFT', [-x, -y, 0], [-x, -y, L], [-x, y, L], [-x, y, 0], [-1, 0, 0]);
  return { type: it.type, kind: 'true', vertices, faces, normals, pieces, meta: {} };
};
let meshAsks = 0;
await page.route('http://127.0.0.1:8474/**', async (route) => {
  if (mode === 'down') return route.abort('connectionrefused');
  const url = new URL(route.request().url());
  const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
  const json = (status, body) => route.fulfill({ status, headers: cors, body: JSON.stringify(body) });
  if (url.pathname === '/api/options') return json(200, { version: '9.9-test', supported_types: LIST.fittings.map((f) => f.type) });
  if (url.pathname === '/api/fittings') return json(200, { ...LIST, version: '9.9-test' });
  if (url.pathname === '/api/mesh') {
    meshAsks++;
    const it = JSON.parse(route.request().postData() || '{}');
    if (mode === 'refuse' || (it.width && it.width > 100)) return json(400, { error: 'the legs are too short to reach the trunk - lengthen them' });
    return json(200, meshOf(it));
  }
  return json(404, { error: 'not here' });
});

try {
  // ═══════════════ TAKEOFF ═══════════════
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: H, play: false })).ok, 'load a takeoff');
  await call('takeoff', { action: 'all' });
  await wait(800);
  await ws(() => { const t = [...document.querySelectorAll('.tb-tabs .tb-tab')].find((x) => x.textContent === 'MODIFY'); t?.click(); });
  await wait(300);
  // (0.26.0: the DUCT group shows Duct, Add Fitting, Flex, Split; Add Accessory is in its menu and ADD FITTING's Damper / Door)
  check(await ws(() => !!document.querySelector('[data-cmd="takeoff.addFitting"], [data-id="takeoff.addFitting"]') && !!window.jdcad.cmds.get('takeoff.accessory')), 'MODIFY > DUCT has Add Fitting, and Add Accessory in its menu');

  // an elbow: its Type lists JDuctCAM's elbows
  const el = await ws(() => { const w = window.jdcad.takeoffWs; for (const k of w.order) { if (!k.startsWith('run:')) continue; const p = w.tm.item(k).pieces.find((x) => x.kind === 'elbow' && x.vtx != null && x.size.shape === 'rect'); if (p) return { key: k, vtx: p.vtx, run: p.run }; } return null; });
  check(!!el, `a rectangular elbow to pick (${el?.run})`);
  await clickAt(await spot(el.key, { kind: 'elbow', vtx: el.vtx }));
  check((await propsTitle()).startsWith('ELBOW'), 'PROPERTIES: ELBOW');
  const ty = await propRow('Type');
  check(ty && ty.value === 'radius_elbow' && ty.options.includes('octagonal_elbow') && ty.options.includes('elbow_sq_throat_heel'), `its Type: ${ty?.options?.join(', ')}`);
  await pickSelect('Type', 'octagonal_elbow');
  check(/Octagonal elbow/.test(await undoTop()), `one undo step: "${await undoTop()}"`);
  const fitE = await ws(([r, k]) => window.jdcad.takeoffWs.job.runs.find((x) => x.id === r).fit?.[k]?.jElbow, [el.run, el.vtx]);
  check(fitE?.type === 'octagonal_elbow', 'the run keeps the picked fitting');
  check((await propRow('Heel radius'))?.value === '2\'-0"' || !!(await propRow('Heel radius')), 'its own value (heel radius) shows');
  check(await setProp('Heel radius', '30'), 'the heel radius typed');
  const fitE2 = await ws(([r, k]) => window.jdcad.takeoffWs.job.runs.find((x) => x.id === r).fit?.[k]?.jElbow, [el.run, el.vtx]);
  check(fitE2?.params?.['fit.heel_radius'] === 30, `its value kept (${JSON.stringify(fitE2?.params)})`);

  // a straight: Add Accessory, then its Type
  const st = await ws(() => { const w = window.jdcad.takeoffWs; for (const k of w.order) { if (!k.startsWith('run:')) continue; const p = w.tm.item(k).pieces.find((x) => x.kind === 'straight' && !x.riser && !x.drop && x.size.shape === 'rect' && Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]) > 60); if (p) return { key: k, seg: p.seg, run: p.run }; } return null; });
  check(!!st, `a long straight (${st?.run})`);
  await ws(() => window.jdcad.runCommand('takeoff.accessory'));
  await wait(200);
  await clickAt(await spot(st.key, { kind: 'straight', seg: st.seg }));
  // (0.43.0: a click on the straight opens a menu of what fits it; pick the damper)
  await wait(200);
  const accMenu = await ws(() => [...document.querySelectorAll('.menu .menu-item')].map((e) => e.textContent.trim()));
  check(accMenu.length > 1, `the accessory menu offers its choices (${accMenu.join(', ')})`);
  await ws(() => { const r = [...document.querySelectorAll('.menu .menu-item')].find((e) => /damper/i.test(e.textContent) && !/fire|back/i.test(e.textContent)); r?.click(); });
  await wait(300);
  check(/damper sleeve in/i.test(await undoTop()), `Add Accessory: "${await undoTop()}"`);
  check((await propsTitle()).startsWith('DAMPER'), `PROPERTIES: ${await propsTitle()}`);
  const acc = await ws((r) => window.jdcad.takeoffWs.job.runs.find((x) => x.id === r).acc, st.run);
  check(acc?.length === 1 && acc[0].type === 'damper_sleeve_rect', 'the damper is in the run');
  check(await ws(() => window.jdcad.takeoffWs.mod.picks[0]?.ref?.kind === 'accessory'), 'the new damper is picked');
  await pickSelect('Type', 'straight_access_door');
  check((await propsTitle()).startsWith('ACCESS DOOR'), `its Type: ${await propsTitle()}`);
  check(await setProp('Length', '20'), 'its length typed');
  const acc2 = await ws((r) => window.jdcad.takeoffWs.job.runs.find((x) => x.id === r).acc, st.run);
  check(acc2?.[0].type === 'straight_access_door' && acc2[0].len === 20, `kept (${JSON.stringify(acc2)})`);
  // undo / redo
  await ws(() => window.jdcad.undo());
  await wait(500);
  check(await ws((r) => window.jdcad.takeoffWs.job.runs.find((x) => x.id === r).acc?.[0]?.len, st.run) !== 20, 'undo puts the length back');
  await ws(() => window.jdcad.redo());
  await wait(500);

  // the AI's ops
  // (0.86.0) each piece's choices are counted (fitting_choice_count); "choices": true lists them
  const pcs = await call('takeoff', { action: 'pieces', item: el.key, choices: true });
  const pe = pcs.result.pieces.find((p) => p.kind === 'elbow' && p.ref.vtx === el.vtx);
  check(pe?.fitting === 'octagonal_elbow' && pe.fitting_choices.includes('radius_elbow') && pe.fitting_values?.some((v) => v.key === 'fit.heel_radius' && v.value === 30), 'pieces lists the fitting, its choices and its values');
  const cap = pcs.result.pieces.find((p) => p.kind === 'cap') || null;
  if (cap) {
    const r1 = await call('takeoff', { action: 'edit', op: 'fitting', pieces: [cap.ref], type: 'cap_with_hole' });
    check(r1.ok, 'AI: a cap made a cap with a hole');
    const r2 = await call('takeoff', { action: 'edit', op: 'fitting_value', pieces: [cap.ref], key: 'fit.hole_dia', value: 8 });
    check(r2.ok, 'AI: its hole 8"');
  }
  const bad = await call('takeoff', { action: 'edit', op: 'fitting', pieces: [pe.ref], type: 'no_such' });
  check(!bad.ok && /type: one of/.test(bad.error || ''), `a fitting it cannot be is refused in words (${bad.error})`);
  const st2 = pcs.result.pieces.find((p) => p.kind === 'straight' && p.length_in > 40);
  if (st2) {
    const mid = st2.from_in.map((v, i) => (v + st2.to_in[i]) / 2);
    const r3 = await call('takeoff', { action: 'edit', op: 'accessory', pieces: [st2.ref], point: [mid[0], mid[1]], type: 'fire_damper' });
    check(r3.ok, 'AI: a fire damper put in a straight');
  }
  // what is sent
  const doc = await ws(() => window.jdcad.takeoffWs.jductcamDoc());
  const items = doc.items || doc.job?.items || [];
  const specials = doc.specials || doc.job?.specials || [];
  check(items.some((i) => i.type === 'octagonal_elbow' && i.fit_params?.heel_radius === 30), 'sent: the octagonal elbow with its heel radius');
  check(items.some((i) => i.type === 'straight_access_door' && i.length === 20), 'sent: the access door at its length');
  if (cap) check(items.some((i) => i.type === 'cap_with_hole' && i.fit_params?.hole_dia === 8), 'sent: the cap with its hole');
  if (st2) check(specials.some((s) => /FIRE DAMPER/.test(s._special || '')), 'the fire damper is listed as bought');

  // (0.43.0) Grille on End: a straight at a line's open or capped end
  // offers it in PROPERTIES; its list holds the schedule's types of the line's system; the pick puts a new device on
  // the end, one undo step
  const ge = await ws(() => { const w = window.jdcad.takeoffWs; for (const k of w.order) { if (!k.startsWith('run:')) continue; const run = w.job.runs.find((r) => `run:${r.id}` === k); if (!run || !['open', 'cap'].includes(run.end.k)) continue; const p = w.tm.item(k).pieces.find((x) => x.kind === 'straight' && x.seg === run.segs.length - 1 && !x.riser && !x.drop); if (p) return { key: k, seg: p.seg, run: run.id, sys: run.sys, types: Object.values(w.job.types || {}).filter((t) => t.service === run.sys).length }; } return null; });
  check(!!ge, `a line with a free end (${ge?.run})`);
  if (ge) {
    // (picked the way a click on it picks it: a short straight's middle is easily a joint's on screen)
    await ws(([k, r, sg]) => window.jdcad.takeoffWs.mod.setPicks([{ key: k, ref: { run: r, kind: 'straight', seg: sg } }]), [ge.key, ge.run, ge.seg]);
    await wait(300);
    const gbtn = await ws(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Grille on End'));
    check(gbtn, 'PROPERTIES offers Grille on End');
    const nT = await ws(() => window.jdcad.takeoffWs.job.terminals.length);
    await ws(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Grille on End')?.click());
    await wait(300);
    const gm = await ws(() => [...document.querySelectorAll('.menu .menu-item')].map((e) => e.textContent.trim()));
    check(gm.length >= 1, `its list (${gm.join(' | ')})`);
    await ws(() => document.querySelector('.menu .menu-item')?.click());
    await wait(400);
    const after = await ws((r) => { const w = window.jdcad.takeoffWs.job; return { n: w.terminals.length, end: w.runs.find((x) => x.id === r).end }; }, ge.run);
    check(after.n === nT + 1 && after.end.k === 'drop' && !!after.end.grille, `a grille on ${ge.run}'s end (${JSON.stringify(after.end)})`);
    check(/^(Grille|Diffuser)( [A-Z0-9]+)? on /.test(await undoTop()), `one undo step: "${await undoTop()}"`);
    await ws(() => window.jdcad.undo());
    await wait(400);
    check(await ws(() => window.jdcad.takeoffWs.job.terminals.length) === nT, 'undo takes it back');
  }

  // ═══════════════ DESIGN ═══════════════
  await ws(() => window.jdcad.setWorkspace('design'));
  await ws(() => { const t = [...document.querySelectorAll('.tb-tabs .tb-tab')].find((x) => x.textContent === 'DUCT'); t?.click(); });
  await wait(300);
  await ws(() => window.jdcad.runCommand('duct.jductcam'));
  await wait(900);
  check(await ws(() => document.querySelector('.cmd-dialog .cd-title, .cmd-dialog .title, .cmd-dialog header')?.textContent?.includes('ALMOSTCAM FITTING') || document.querySelector('.cmd-dialog')?.textContent.includes('ALMOSTCAM FITTING')), 'the ALMOSTCAM FITTING dialog');
  const dlgVal = (id) => ws((i) => window.jdcad.command?.dlg?.get(i)?.value, id);
  await page.fill('.cmd-dialog input[placeholder^="y branch"]', 'y branch');
  await wait(200);
  const opts = await ws(() => window.jdcad.command.jtype.options.map((o) => o.value));
  check(opts.includes('rect_y_branch') && opts.includes('round_y_branch') && !opts.includes('straight_rect'), `Find narrows the list (${opts.join(', ')})`);
  await ws(() => { const c = window.jdcad.command; c.jtype.value = 'rect_y_branch'; c.jtype.el.dispatchEvent(new Event('change')); });
  await wait(900);
  const shown = await ws(() => [...document.querySelectorAll('.cmd-dialog .drow, .cmd-dialog .row')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector('label')?.textContent || ''));
  check(shown.includes('Trunk width') && shown.includes('Left leg width') && !shown.includes('Diameter'), `its own fields by its own names (${shown.slice(0, 9).join(' | ')})`);
  check(meshAsks > 0 && (await ws(() => !!window.jdcad.command.mesh)), 'JDuctCAM\'s 3D came');
  check(String(await dlgVal('jtype')) === 'rect_y_branch', 'the Y branch picked');
  // a refusal
  mode = 'refuse';
  await ws(() => { const c = window.jdcad.command; c.vals.w.setExpr('30 in'); });
  await wait(900);
  check(/legs are too short/.test(await ws(() => document.querySelector('.cmd-dialog .msg')?.textContent || '')), 'JDuctCAM\'s refusal is the dialog\'s message');
  // not running
  mode = 'down';
  await ws(() => { const c = window.jdcad.command; c.vals.w.setExpr('28 in'); });
  await wait(900);
  check(/not running/.test(await ws(() => document.querySelector('.cmd-dialog .msg')?.textContent || '')), 'JDuctCAM not running: said');
  check(await ws(() => window.jdcad.command.startRow.style.display !== 'none'), 'Start JDuctCAM offered');
  mode = 'up';
  await ws(() => { const c = window.jdcad.command; c.vals.w.setExpr('24 in'); });
  await wait(900);
  check(await ws(() => window.jdcad.command.startRow.style.display === 'none'), 'running again: the button goes');
  await ws(() => window.jdcad.command.dlg.ok());
  await wait(1500);
  const f = await ws(() => { const f = window.jdcad.doc.features.find((x) => x.type === 'jdfit'); return f ? { id: f.id, jtype: f.jtype, roles: f.roles, tris: f.mesh?.f?.length / 3 } : null; });
  check(f?.jtype === 'rect_y_branch' && f.roles.w === 24 && f.tris === 8, `the feature: ${JSON.stringify(f)}`);
  const body = await ws((id) => window.jdcad.bodyList.find((b) => b.id === id), f.id);
  check(body?.kind === 'duct' && body.meta?.duct?.fit === 'jductcam', 'a duct body of JDuctCAM\'s 3D');
  check(/^Y branch \d/.test(await ws((id) => window.jdcad.doc.bodyState(id).name, f.id)), `named by JDuctCAM (${await ws((id) => window.jdcad.doc.bodyState(id).name, f.id)})`);
  const st0 = await ws((id) => window.jdcad.regen.status.get(id)?.status, f.id);
  check(st0 === 'ok', `it builds (${st0})`);
  const desc = await call('describe_command', { command: 'duct.jductcam' });
  check(desc.ok && JSON.stringify(desc.result).includes('jtype'), 'describe_command names its inputs');
  // edit it: the values come back, a new width
  await ws((id) => window.jdcad.editFeature(id), f.id);
  await wait(1200);
  check(String(await dlgVal('jtype')) === 'rect_y_branch' && /2'-0"|24/.test(await ws(() => window.jdcad.command.vals.w.expr)), 'Edit: its fitting and sizes come back');
  await ws(() => { window.jdcad.command.vals.w.setExpr('30 in'); });
  await wait(900);
  await ws(() => window.jdcad.command.dlg.ok());
  await wait(1500);
  check(await ws((id) => window.jdcad.doc.feature(id).roles.w, f.id) === 30, 'edited: 30" wide');
  // the AI's add_feature
  const ai = await call('add_feature', { command: 'duct.jductcam', inputs: { jtype: 'damper_box_rect', w: '20 in', d: '12 in', l: '12 in' } });
  check(ai.ok, `AI: add_feature a damper box (${ai.error || ''})`);
  check(await ws(() => window.jdcad.doc.features.filter((x) => x.type === 'jdfit').length) === 2, 'two JDuctCAM fittings in the design');
  mode = 'refuse';
  const ai2 = await call('add_feature', { command: 'duct.jductcam', inputs: { jtype: 'rect_y_branch' } });
  check(!ai2.ok && /too short/.test(ai2.error || ''), `AI: JDuctCAM's refusal comes back in words (${ai2.error})`);
  mode = 'up';
} catch (e) {
  check(false, `flow threw: ${e.stack}`);
}
// the stand-in's refusals and its "not running" show as failed loads in a browser (Electron asks through its shell)
const bad = h.logs.filter((l) => !/favicon|GPU stall|WebGL|swiftshader|8474|Failed to load resource: (the server responded with a status of 400|net::ERR_CONNECTION_REFUSED)/.test(l));
check(!bad.length, `no console errors${bad.length ? `: ${bad.slice(0, 4).join(' | ')}` : ''}`);
await h.close();
