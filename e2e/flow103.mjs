// A timeline that survives edits (0.103.0), as a user:
//   - a 8 x 4 plate with two 1/2" holes (one sketch: a rectangle and two circles), extruded 1 in; a fillet on the
//     top edges of both holes and the plate's end (three edges)
//   - an earlier step edited (Extrude1 made 2 in thick through its dialog): the fillet keeps all three edges, at the
//     new top
//   - hole 1's circle deleted from the sketch: the fillet turns yellow, its tooltip and its message name the edge that
//     is gone ("Fillet1: 1 of 3 edges is gone: the edge of Extrude1 between the end and the side of circle N (circle N
//     was deleted from Sketch1). 2 edges were filleted."), and hole 2 is still filleted
//   - right-click > Review Warning: the message in the lower right (a warning toast)
//   - MODIFY > Compute All (Ctrl+B): "Compute All: 1 warning", the yellow step picked in the timeline
//   - Edit Feature (double-click): the Edges box holds the two that are there, a red row "(missing) the edge ..." under
//     it; hovering the box names its edges ("Edge of Extrude1 between the end and the side of circle M"); OK: the
//     fillet is clean with two edges; Compute All: no warnings or errors
//   - document compute_all (Ask AI's tool) says the same; get_feature gives lost_picks in words while it is yellow
//   - (fix round 1) two parts in one message: a notch cut put in before the fillet splits the end edge it rounds (two
//     pieces as near: a tie) and hole 2's circle deleted: the step's tooltip and Review Warning's toast read the parts
//     as sentences ("... 1 edge was filleted. The edge ... was split ...")
//   - (fix round 1) a block with a construction plane and a sketch on its top: the block suppressed, both turn red; the
//     plane's Edit dialog shows its face "(missing)"; right-click the sketch in the timeline and in the browser: Redefine
//     Sketch Plane; its dialog (dark and light) shows the face "(missing)"; the plate's top picked, OK: the sketch builds
//     there, its post rebuilt on the plate, one undo step "Redefine Sketch Plane"; edit_sketch's plane (Ask AI) refuses a
//     plane that is not there before the sketch, takes "XY", and undo puts it back
//   - no console errors
// JDCAD_SHOTS=<folder>: the pictures go there (else scratch/shots).
import path from 'node:path';
import fs from 'node:fs';
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), timeout: 120000 }); else await h.shot(`103-${name}`); };
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const status = (name) => ev((n) => { const a = window.jdcad; const f = a.doc.features.find((x) => x.name === n); const s = f && a.regen.status.get(f.id); return s ? { status: s.status, message: s.message || '', id: f.id } : null; }, name);
/** The rounds the fillet made: their centres (the kernel's own faces). */
const rounds = () => ev(async () => {
  const a = window.jdcad; const id = a.bodyList.find((b) => b.kind === 'solid')?.id;
  const t = await a.kernel.call('topoSigs', { index: a.doc.marker - 1, bodyId: id });
  return t.faces.filter((f, i) => (t.names?.faces[i] || '').includes('.f(')).map((f) => f.c.map((v) => Math.round(v * 1000) / 1000));
});
const toasts = () => ev(() => [...document.querySelectorAll('#toasts .toast')].map((t) => ({ text: t.textContent, kind: t.className.replace('toast', '').trim(), rect: t.getBoundingClientRect().toJSON() })));
const clearToasts = () => ev(() => document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()));
const tlItem = (id) => `.tl-item[data-id="${id}"]`;

try {
  // ---------------------------------------------------------------- the plate, its two holes, the fillet
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [
    { type: 'rectangle', id: 'plate', corner: 'origin', size: [8, 4] },
    { type: 'circle', id: 'h1', center: [2, 2], radius: 0.25 }, { type: 'circle', id: 'h2', center: [6, 2], radius: 0.25 }] }, 'the plate and two holes in one sketch');
  const ids = sk?.names || {};
  const c1 = String(ids.h1 || ''), c2 = String(ids.h2 || '');
  check(/^c\d+$/.test(c1) && /^c\d+$/.test(c2), `the circles' ids (${c1}, ${c2})`);
  // (the sketch's outer region: the plate with its two holes)
  const ext = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1 in' } }, 'Extrude1: the plate, 1 in');
  const body = ext?.bodies_created?.[0] || 'Body1';
  await ok('add_feature', { command: 'fillet', inputs: { edges: [{ body, edge: { near: [2.25, 2, 1] } }, { body, edge: { near: [6.25, 2, 1] } }, { body, edge: { near: [8, 2, 1] } }], r: '1/16 in' } }, 'Fillet1 on three top edges');
  await settle();
  let r = await rounds();
  check(r.length === 3, `three rounds (${JSON.stringify(r)})`);

  // ---------------------------------------------------------------- an earlier step edited: the later step keeps its picks
  await ok('edit_feature', { feature: 'Extrude1', inputs: { d1: '2 in' } }, 'Extrude1 made 2 in thick (its dialog, OK)');
  await settle();
  let st = await status('Fillet1');
  check(st?.status === 'ok', `Fillet1 still builds clean (${JSON.stringify(st)})`);
  r = await rounds();
  check(r.length === 3 && r.every((c) => c[2] > 1.8), `its three rounds are at the new top (${JSON.stringify(r)})`);
  const named = await ev(() => { const f = window.jdcad.doc.features.find((x) => x.name === 'Fillet1'); return f.edges.map((e) => e.nm); });
  check(named.every((n) => Array.isArray(n) && n.length === 2), `its picks are stored with their names (${JSON.stringify(named)})`);

  // ---------------------------------------------------------------- hole 1's circle deleted: yellow, named
  await ok('edit_sketch', { sketch: 'Sketch1', delete: [c1] }, `circle ${c1} deleted from Sketch1`);
  await settle();
  st = await status('Fillet1');
  const want = new RegExp(`^Fillet1: 1 of 3 edges is gone: the edge of Extrude1 between the end and the side of circle ${c1.slice(1)} \\(circle ${c1.slice(1)} was deleted from Sketch1\\)\\. 2 edges were filleted\\.$`);
  check(st?.status === 'warn', `Fillet1 turns yellow (${st?.status})`);
  check(want.test(st?.message || ''), `its message names the edge that is gone (${st?.message})`);
  r = await rounds();
  check(r.length === 2 && r.some((c) => Math.abs(c[0] - 6) < 0.3), `hole 2 and the end are still filleted (${JSON.stringify(r)})`);
  const cls = await ev((s) => document.querySelector(s)?.className, tlItem(st.id));
  check(/\bwarn\b/.test(cls || ''), `its timeline step is marked yellow (${cls})`);
  // the step's tooltip (its name and message), a picture of the yellow step
  await page.hover(tlItem(st.id));
  await page.waitForFunction(() => document.querySelector('#tooltip.show'), null, { timeout: 5000 }).catch(() => {});
  const tip = await ev(() => document.querySelector('#tooltip.show')?.textContent || '');
  check(tip.startsWith('Fillet1') && /1 of 3 edges is gone/.test(tip), `hovering the step shows its warning (${tip.slice(0, 90)})`);
  await shot('yellow-step');
  const gf = await ok('get_feature', { feature: 'Fillet1' });
  check(gf?.status === 'warning' && Array.isArray(gf.lost_picks) && /side of circle/.test(gf.lost_picks[0] || ''), `get_feature: lost_picks in words (${JSON.stringify(gf?.lost_picks)})`);

  // ---------------------------------------------------------------- right-click > Review Warning: the message in the lower right
  await page.mouse.move(5, 5);
  await clearToasts();
  await page.click(tlItem(st.id), { button: 'right' });
  await wait(300);
  const menu = await ev(() => [...document.querySelectorAll('.menu .menu-item .mi-label')].map((x) => x.textContent));
  check(menu[0] === 'Edit Feature' && menu.includes('Review Warning'), `the step's menu has Review Warning (${menu.join(' | ')})`);
  await ev(() => [...document.querySelectorAll('.menu .menu-item')].find((x) => x.textContent.includes('Review Warning'))?.click());
  await wait(500);
  let ts = await toasts();
  const vw = await ev(() => ({ w: window.innerWidth, h: window.innerHeight }));
  check(ts.length === 1 && ts[0].kind === 'warn' && want.test(ts[0].text), `Review Warning: the warning in a toast (${JSON.stringify(ts.map((t) => t.text))})`);
  check(ts[0] && ts[0].rect.right > vw.w - 40 && ts[0].rect.bottom > vw.h - 120, 'in the lower right');
  await shot('review-warning');

  // ---------------------------------------------------------------- MODIFY > Compute All (Ctrl+B)
  await clearToasts();
  await ev(() => window.jdcad.timeline && (window.jdcad.timeline.selected = new Set(), window.jdcad.timeline.render()));
  await page.mouse.click(vw.w / 2, vw.h / 2 - 100);   // the canvas
  await wait(200);
  await page.keyboard.press('Control+b');
  await page.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].some((t) => /^Compute All/.test(t.textContent)), null, { timeout: 60000 }).catch(() => {});
  ts = await toasts();
  check(ts.some((t) => t.text === 'Compute All: 1 warning' && t.kind === 'warn'), `Ctrl+B: "Compute All: 1 warning" (${JSON.stringify(ts.map((t) => t.text))})`);
  const sel = await ev(() => [...(window.jdcad.timeline?.selected || [])]);
  check(sel.length === 1 && sel[0] === st.id, 'the yellow step is picked in the timeline');
  const inMenu = await ev(() => { const c = window.jdcad.cmds.get('computeAll'); return c ? { label: c.label, key: c.keyLabel } : null; });
  check(inMenu?.label === 'Compute All' && inMenu.key === 'Ctrl+B', 'the command is MODIFY > Compute All, Ctrl+B');

  // ---------------------------------------------------------------- Edit Feature: the missing edge red, the others named on hover
  await clearToasts();
  await page.dblclick(tlItem(st.id));
  await page.waitForSelector('.cmd-dialog .si-missing .msg.error', { timeout: 30000 }).catch(() => {});
  await wait(1200);
  const dlg = await ev(() => ({
    title: document.querySelector('.cmd-dialog .fp-title')?.textContent,
    box: document.querySelector('.cmd-dialog .selinp .si-text')?.textContent,
    missing: [...document.querySelectorAll('.cmd-dialog .si-missing .msg.error')].map((m) => m.textContent),
  }));
  check(dlg.title === 'EDIT FILLET', `the Edit dialog (${dlg.title})`);
  check(dlg.box === '2 edges', `its Edges box holds the two that are there (${dlg.box})`);
  check(dlg.missing.length === 1 && dlg.missing[0] === `(missing) the edge of Extrude1 between the end and the side of circle ${c1.slice(1)}`, `the gone edge red under the box (${JSON.stringify(dlg.missing)})`);
  const warnMsg = await ev(() => { const m = document.querySelector('.cmd-dialog > .msg'); return m && m.style.display !== 'none' ? m.textContent : ''; });
  // the preview is of the two that are there (the missing one is dropped on OK): clean, the red row is the mark
  check(!/is gone/.test(warnMsg), `the dialog's preview of the two edges builds clean (${warnMsg.slice(0, 80)})`);
  await shot('edit-missing');
  // hover the Edges box: its edges named
  await page.hover('.cmd-dialog .selinp');
  await page.waitForFunction(() => document.querySelector('#tooltip.show'), null, { timeout: 5000 }).catch(() => {});
  const hov = await ev(() => [...document.querySelectorAll('#tooltip.show .tt-desc > div')].map((d) => d.textContent));
  check(hov.length === 2 && hov.includes(`Edge of Extrude1 between the end and the side of circle ${c2.slice(1)}`) && hov.some((x) => /^Edge of Extrude1 between the end and the side of line \d+$/.test(x)), `hovering the box names its edges (${JSON.stringify(hov)})`);
  await shot('hover-names');
  await page.mouse.move(5, 5);
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !document.querySelector('.cmd-dialog'), null, { timeout: 60000 }).catch(() => {});
  await settle();
  st = await status('Fillet1');
  check(st?.status === 'ok', `OK: the fillet is clean (${JSON.stringify(st)})`);
  const n = await ev(() => window.jdcad.doc.features.find((x) => x.name === 'Fillet1').edges.length);
  check(n === 2, `with its two edges (${n})`);

  // ---------------------------------------------------------------- Compute All again; Ask AI's compute_all
  await clearToasts();
  await page.mouse.click(vw.w / 2, vw.h / 2 - 100);
  await page.keyboard.press('Control+b');
  await page.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].some((t) => /^Compute All/.test(t.textContent)), null, { timeout: 60000 }).catch(() => {});
  ts = await toasts();
  check(ts.some((t) => t.text === 'Compute All: no warnings or errors' && t.kind === 'ok'), `"Compute All: no warnings or errors" (${JSON.stringify(ts.map((t) => t.text))})`);
  const ca = await ok('document', { action: 'compute_all' });
  check(ca?.warnings === 0 && ca?.errors === 0 && !ca.steps, `document compute_all: none (${JSON.stringify(ca)})`);

  // ---------------------------------------------------------------- (fix round 1) two parts in one message
  await ok('set_timeline_marker', { after: 'Extrude1' }, 'the marker rolled back after Extrude1');
  const nsk = await ok('create_sketch', { plane: { body, face: { near: [3, 1, 2] } }, geometry: [{ type: 'rectangle', id: 'notch', corner: [7, 1.5], size: [2, 1] }] }, 'a notch sketched across the plate\'s end, before the fillet');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: nsk?.sketch }, d1: '-1/2 in', op: 'cut' } }, 'the notch cut 1/2 in deep');
  await ok('set_timeline_marker', { end: true }, 'the marker back at the end');
  await ok('edit_sketch', { sketch: 'Sketch1', delete: [c2] }, `circle ${c2} deleted too`);
  await settle();
  st = await status('Fillet1');
  const two = /^Fillet1: 1 of 2 edges is gone: the edge of Extrude1 between the end and the side of circle \d+ \(circle \d+ was deleted from Sketch1\)\. 1 edge was filleted\. The edge of Extrude1 between the end and the side of line \d+ was split into pieces as near as each other to where it was picked: it took one of them\. Check it, or edit the step and pick the one you mean\.$/;
  check(st?.status === 'warn' && two.test(st.message), `two parts, each a sentence (${st?.message})`);
  await clearToasts();
  await page.hover(tlItem(st.id));
  await page.waitForFunction(() => document.querySelector('#tooltip.show'), null, { timeout: 5000 }).catch(() => {});
  await wait(300);
  const tip2 = await ev(() => document.querySelector('#tooltip.show .tt-desc')?.textContent || '');
  check(tip2 === st.message && tip2.includes('filleted. The edge'), `the step's tooltip reads them apart (${tip2.slice(0, 140)})`);
  await shot('two-part-tooltip');
  await page.mouse.move(5, 5);
  await clearToasts();
  await page.click(tlItem(st.id), { button: 'right' });
  await wait(300);
  await ev(() => [...document.querySelectorAll('.menu .menu-item')].find((x) => x.textContent.includes('Review Warning'))?.click());
  await wait(500);
  ts = await toasts();
  check(ts.length === 1 && ts[0].text === st.message, `Review Warning's toast reads them apart (${JSON.stringify(ts.map((t) => t.text))})`);
  await shot('two-part-toast');
  await clearToasts();

  // ---------------------------------------------------------------- (fix round 1) a sketch and a plane whose face is gone
  const bsk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'blk', corner: [10, 0], size: [2, 2] }] }, 'a 2 x 2 block sketched beside the plate');
  const bext = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: bsk?.sketch }, d1: '3 in', op: 'new' } }, 'the block, 3 in tall, a body of its own');
  const blockBody = bext?.bodies_created?.[0];
  const blockName = await ev(() => window.jdcad.doc.features.at(-1).name);
  await ok('add_feature', { command: 'plane.offset', inputs: { base: { body: blockBody, face: { near: [11, 1, 3] } }, d: '1 in' } }, 'Plane1, 1 in above the block\'s top');
  const psk = await ok('create_sketch', { plane: { body: blockBody, face: { near: [11, 1, 3] } }, geometry: [{ type: 'circle', id: 'post', center: [3, 1], radius: 0.5 }] }, 'a sketch on the block\'s top: a circle over the plate');
  const pname = psk?.sketch;
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: pname }, d1: '1/2 in', op: 'new' } }, 'the post, 1/2 in');
  // (a new body's id is the step's id: bodies_created gives its name)
  const postBody = await ev(() => window.jdcad.doc.features.at(-1).id);
  const postZ = () => ev(async (id) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: id })).bbox.min[2]; }, postBody);
  check(Math.abs((await postZ()) - 3) < 1e-6, 'the post stands at the block\'s top, z = 3');
  await ok('suppress_features', { features: [blockName], suppressed: true }, `${blockName} (the block) suppressed`);
  await settle();
  const sst = await status(pname);
  check(sst?.status === 'error' && sst.message === `${pname}: the face it is on is gone: ${blockName}, end (${blockName} is suppressed).`, `${pname} turns red, its face named (${JSON.stringify(sst)})`);
  const plst = await status('Plane1');
  check(plst?.status === 'error' && plst.message === `Plane1: the face it is made from is gone: ${blockName}, end (${blockName} is suppressed).`, `Plane1 turns red, its face named (${JSON.stringify(plst)})`);

  // the plane's Edit dialog: its face "(missing)" under the box, the box empty
  await page.dblclick(tlItem(plst.id));
  await page.waitForSelector('.cmd-dialog .si-missing .msg.error', { timeout: 30000 }).catch(() => {});
  await wait(800);
  const pdl = await ev(() => ({ title: document.querySelector('.cmd-dialog .fp-title')?.textContent, missing: [...document.querySelectorAll('.cmd-dialog .si-missing .msg.error')].map((m) => m.textContent), ok: document.querySelector('.cmd-dialog .btn.primary')?.disabled }));
  check(pdl.title === 'EDIT OFFSET PLANE' && pdl.missing.length === 1 && pdl.missing[0] === `(missing) the face ${blockName}, end`, `the plane's Edit dialog: its face red under the box (${JSON.stringify(pdl)})`);
  check(pdl.ok === true, 'OK waits for a new pick');
  await page.mouse.move(5, 5);
  await wait(300);
  await shot('plane-missing');
  await ev(() => [...document.querySelectorAll('.cmd-dialog .btn')].find((b) => b.textContent === 'Cancel')?.click());
  await page.waitForFunction(() => !document.querySelector('.cmd-dialog'), null, { timeout: 30000 }).catch(() => {});
  await settle();

  // right-click the red sketch: in the timeline, then in the browser
  await page.click(tlItem(sst.id), { button: 'right' });
  await wait(300);
  const tlMenu = await ev(() => [...document.querySelectorAll('.menu .menu-item .mi-label')].map((x) => x.textContent));
  check(tlMenu[0] === 'Edit Sketch' && tlMenu[1] === 'Redefine Sketch Plane' && tlMenu.includes('Review Warning'), `the timeline's menu: Redefine Sketch Plane after Edit Sketch (${tlMenu.join(' | ')})`);
  await shot('sketch-menu-timeline');
  await page.keyboard.press('Escape');
  await wait(200);
  const rowAt = await ev((n) => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.textContent.trim() === n); r?.scrollIntoView?.({ block: 'nearest' }); const b = r?.getBoundingClientRect(); return b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null; }, pname);
  check(!!rowAt, `${pname}'s row in the browser`);
  if (rowAt) {
    await page.mouse.click(rowAt.x, rowAt.y, { button: 'right' });
    await wait(300);
    const brMenu = await ev(() => [...document.querySelectorAll('.menu .menu-item .mi-label')].map((x) => x.textContent));
    check(brMenu[0] === 'Edit Sketch' && brMenu[1] === 'Redefine Sketch Plane', `the browser's menu: Redefine Sketch Plane after Edit Sketch (${brMenu.join(' | ')})`);
    await shot('sketch-menu-browser');
    await page.keyboard.press('Escape');
    await wait(200);
  }

  // Redefine Sketch Plane from the timeline: the dialog, the face "(missing)"; pictures dark and light
  await page.click(tlItem(sst.id), { button: 'right' });
  await wait(300);
  await ev(() => [...document.querySelectorAll('.menu .menu-item')].find((x) => x.textContent.includes('Redefine Sketch Plane'))?.click());
  await page.waitForSelector('.cmd-dialog .si-missing .msg.error', { timeout: 30000 }).catch(() => {});
  await wait(800);
  const rdl = await ev(() => ({ title: document.querySelector('.cmd-dialog .fp-title')?.textContent, label: document.querySelector('.cmd-dialog .drow > label, .cmd-dialog .drow .dlabel')?.textContent, missing: [...document.querySelectorAll('.cmd-dialog .si-missing .msg.error')].map((m) => m.textContent), ok: document.querySelector('.cmd-dialog .btn.primary')?.disabled }));
  check(rdl.title === 'REDEFINE SKETCH PLANE', `the dialog (${rdl.title})`);
  check(rdl.missing.length === 1 && rdl.missing[0] === `(missing) the face ${blockName}, end`, `the face it was on red under the box (${JSON.stringify(rdl.missing)})`);
  check(rdl.ok === true, 'OK waits for a plane');
  await page.mouse.move(5, 5);
  await wait(300);
  await shot('redefine-missing-dark');
  const theme0 = await ev(() => window.jdcad.prefs.theme);
  await ev(() => { const a = window.jdcad; a.prefs.theme = 'light'; a.applyTheme(); });
  await wait(600);
  await shot('redefine-missing-light');
  await ev((t) => { const a = window.jdcad; a.prefs.theme = t; a.applyTheme(); }, theme0);
  await wait(300);
  // pick the plate's top face in the canvas, looking straight down (the origin planes the dialog shows are edge-on), then OK
  await ev(() => { const a = window.jdcad; a.vp.nav.setView({ x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 0 }, { instant: true }); a.vp.fitAll(); });
  await wait(500);
  const at = await ev(() => { const a = window.jdcad; const s = a.vp.toScreen([5, 3, 2]); const b = a.vp.dom.getBoundingClientRect(); return { x: b.left + s.x, y: b.top + s.y }; });
  await page.mouse.move(at.x, at.y);
  await wait(200);
  await page.mouse.click(at.x, at.y);
  await wait(600);
  const rd2 = await ev(() => ({ box: document.querySelector('.cmd-dialog .selinp .si-text')?.textContent, ok: document.querySelector('.cmd-dialog .btn.primary')?.disabled }));
  check(rd2.ok === false, `the plate's top picked: OK is on (${JSON.stringify(rd2)})`);
  const undo0 = await ev(() => window.jdcad.doc.history.undoStack.length);
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !document.querySelector('.cmd-dialog'), null, { timeout: 60000 }).catch(() => {});
  await settle();
  const sst2 = await status(pname);
  check(sst2?.status === 'ok', `${pname} is no longer red (${JSON.stringify(sst2)})`);
  check(Math.abs((await postZ()) - 2) < 1e-6, 'its post rebuilt on the plate\'s top, z = 2');
  const hist = await ev(() => { const u = window.jdcad.doc.history.undoStack; return { n: u.length, label: u.at(-1)?.label }; });
  check(hist.n === undo0 + 1 && hist.label === 'Redefine Sketch Plane', `one undo step, "Redefine Sketch Plane" (${JSON.stringify(hist)})`);
  check((await status('Plane1'))?.status === 'error', 'Plane1 stays red: its face is still gone');

  // Ask AI: edit_sketch's plane - refused where the plane is not there before the sketch, "XY" taken, undo puts it back
  const bad = await call('edit_sketch', { sketch: pname, plane: { plane: 'Plane1' } });
  check(!bad.ok && /^plane: Plane1 failed: give another plane$/.test(bad.error || ''), `edit_sketch refuses Plane1 (its face is gone): ${bad.error}`);
  const good = await ok('edit_sketch', { sketch: pname, plane: 'XY' }, `edit_sketch puts ${pname} on XY`);
  check(good?.status === 'ok' && Math.abs((await postZ()) - 0) < 1e-6, `the post at z = 0 (${good?.status})`);
  await ok('undo', {}, 'undo');
  await settle();
  check(Math.abs((await postZ()) - 2) < 1e-6 && (await status(pname))?.status === 'ok', 'undo: back on the plate\'s top');
} finally {
  // (the kernel notes each step that fails: Plane1, red on purpose once its block is suppressed)
  const logs = h.logs.filter((l) => !/^\[warning\] \[feature\] cplane Error: A referenced body no longer exists/.test(l));
  console.log('logs:', logs.join('\n') || '(none)');
  check(logs.length === 0, 'no console errors or warnings');
  await h.close();
}
