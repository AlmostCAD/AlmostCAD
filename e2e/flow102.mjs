// Hems and Corner Closure (0.102.0), as a user and through Ask AI's tools:
//   - a 16 ga sheet: a 6 x 4 base flange and two 1 in flanges at x = 6 and y = 4 (tool calls)
//   - Hem on the base's free edge at x = 0: the Type list has six types; each type shows the size rows it uses and
//     previews without an error (a picture of each), the hint only for Flat and Double; Flip Direction; Override Rules
//     greys the corner overrides for every hem and the bend relief override for a teardrop (its Bend Relief Shape); a
//     teardrop Gap as wide as its round keeps OK off and says why, in the user's length format; OK makes it
//   - Corner Closure on the two flanges' top edges (the dialog open: Symmetric gap, then Overlap gap, a picture of
//     each): Overlap gap at 0 (an open corner), then 1 (half-open) through edit_feature, a picture of each; a Gap of 0
//     keeps OK off and says why; its timeline icon is Corner Closure's own
//   - the flat pattern: three bends (the leading flange's ends at the relief: no short extra bend), none shorter than
//     the rule's relief width, no warnings, its card's Hem column names the teardrop, the DXF's bend note says
//     TEARDROP HEM
//   - describe_command sm.hem lists the six types; add_feature sm.hem makes a double hem on a flange's top edge; a hem
//     the numbers cannot make is refused ("Nothing was added"); flat_pattern names the hem folds
//   - Fab Check finds a teardrop opening under a quarter of the thickness
//   - no console errors
// JDCAD_SHOTS=<folder>: the pictures go there (else scratch/shots).
import path from 'node:path';
import fs from 'node:fs';
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

const h = await launch();
const { page, check } = h;
const S = steps(page);
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), timeout: 120000 }); else await h.shot(`102-${name}`); };
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const feats = () => ev(() => { const a = window.jdcad; return a.doc.features.map((f) => `${f.type}:${a.regen.status.get(f.id)?.status || '?'}`); });
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
// a shown edge of a body whose midpoint is nearest p (the canvas's own edge list), as the dialog picks it
const edgeNear = (bodyId, p) => ev(([bodyId, p]) => {
  const d = window.jdcad.vp.bodies.get(bodyId).data; let best = null;
  for (let ei = 0; ei < d.edgeRanges.length / 2; ei++) {
    const s = d.edgeRanges[ei * 2], c = d.edgeRanges[ei * 2 + 1]; if (s < 0) continue;
    const a = [0, 1, 2].map((k) => d.edgePositions[s * 3 + k]), e = [0, 1, 2].map((k) => d.edgePositions[(s + c - 1) * 3 + k]);
    const m = a.map((v, k) => (v + e[k]) / 2);
    const dd = Math.hypot(m[0] - p[0], m[1] - p[1], m[2] - p[2]);
    if (!best || dd < best.d) best = { i: ei, d: dd };
  }
  return best;
}, [bodyId, p]);
const pick = async (bodyId, p) => { const e = await edgeNear(bodyId, p); await ev(([b, i]) => window.jdcad.command.dlg.pickItem({ kind: 'edge', bodyId: b, i }), [bodyId, e.i]); await wait(900); };
const dlgState = () => ev(() => {
  const m = document.querySelector('.cmd-dialog .msg');
  const shown = m && m.style.display !== 'none';
  return { msg: shown ? m.textContent : '', error: !!shown && m.classList.contains('error'), ok: !document.querySelector('.cmd-dialog .btn.primary').disabled };
});
const rowsShown = (labels) => ev((ls) => ls.filter((l) => { const r = document.querySelector(`.cmd-dialog .drow:has(label[title="${l}"])`); return r && r.style.display !== 'none'; }).join(', '), labels);
const rowOff = (label) => ev((l) => { const r = document.querySelector(`.cmd-dialog .drow:has(label[title="${l}"])`); const i = r?.querySelector('input'); return r ? { off: r.classList.contains('ss-off') && !!i?.disabled, why: r.title || '' } : null; }, label);
/** Look at a spot from a direction, close up. */
const look = (dir, lo, hi) => ev(([dir, lo, hi]) => {
  const vp = window.jdcad.vp; const V3 = vp.nav.target.constructor; const B3 = vp.contentBox().constructor;
  vp.nav.setView(new V3(...dir), new V3(0, 0, 1), { face: false, instant: true });
  vp.fitBox(new B3(new V3(...lo), new V3(...hi)));
}, [dir, lo, hi]);

const SIZES = ['Length', 'Gap', 'Angle', 'Radius', 'Setback'];
const USES = { flat: 'Length', open: 'Length, Gap', rolled: 'Angle, Radius', teardrop: 'Length, Gap, Radius', rope: 'Length, Gap, Radius', double: 'Length, Gap, Setback' };
const T = 0.0598;

try {
  // ---------------------------------------------------------------- the sheet: a 6 x 4 base and two flanges
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: 'origin', size: [6, 4] }] }, 'blank sketch');
  const base = await ok('add_feature', { command: 'sm.flange', inputs: { sel: { sketch: 'Sketch1' }, rule: 'galv-16' } }, 'base flange 16 ga');
  const sheet = base?.bodies_created?.[0];
  await ok('add_feature', { command: 'sm.flange', inputs: { sel: { body: sheet, edge: { near: [6, 2, T] } }, height: '1 in' } }, 'flange at x = 6');
  await ok('add_feature', { command: 'sm.flange', inputs: { sel: { body: sheet, edge: { near: [3, 4, T] } }, height: '1 in' } }, 'flange at y = 4');
  await settle();
  const bodyId = await ev(() => window.jdcad.bodyList.find((b) => b.kind === 'sheet').id);
  await page.evaluate(() => window.jdcad.setTab('sheet'));
  const top = await ev((id) => { const b = window.jdcad.vp.bodies.get(id); const p = b.data.edgePositions; let z = -1e9; for (let k = 2; k < p.length; k += 3) z = Math.max(z, p[k]); return z; }, bodyId);

  // ---------------------------------------------------------------- Hem: the six types
  await S.run('sm.hem'); await wait(400);
  const labels = await ev(() => [...document.querySelectorAll('.cmd-dialog .drow > label')].map((l) => l.textContent).filter((t) => t));
  check(labels.slice(0, 2).join() === 'Type,Edges', `Type, then Edges (${labels.slice(0, 4).join(', ')})`);
  check(labels.includes('Flip Direction') && !labels.includes('Flip') && labels.includes('Bend Relief Shape') && !labels.includes('Relief Shape'), `Flip Direction and Bend Relief Shape, as the family writes them (${labels.join(', ')})`);
  const types = await ev(() => [...document.querySelectorAll('.cmd-dialog .drow:has(label[title="Type"]) select option')].map((o) => o.textContent).join(', '));
  check(types === 'Flat, Open, Rolled, Teardrop, Rope, Double', `the six types (${types})`);
  const posWords = await ev(() => [...document.querySelectorAll('.cmd-dialog .drow:has(label[title="Bend Position"]) select option')].map((o) => o.textContent).join(', '));
  check(posWords === 'Adjacent, Tangent', `Bend Position: Adjacent or Tangent (${posWords})`);
  await pick(bodyId, [0, 2, T]);
  await look([-1, -1.1, 0.8], [-0.5, 1.2, -0.4], [0.6, 2.8, 0.6]);
  const hintShown = () => ev(() => { const el = window.jdcad.command.hintEl; return el && el.style.display !== 'none' ? el.textContent : ''; });
  const HINTS = { flat: /^A flat hem is modeled with the rule's Closed Hem Gap; a Hem Deduction in the rule sets its flat length\.$/, double: /^A Hem Deduction in the rule sets a double hem's flat length\.$/ };
  for (const t of ['flat', 'open', 'rolled', 'teardrop', 'rope', 'double']) {
    await S.setSelect('Type', t); await wait(1800);
    const st = await dlgState();
    const rows = await rowsShown(SIZES);
    check(rows === USES[t] && st.ok && !st.error, `${t}: ${rows} shown, previews (${st.msg || 'no message'})`);
    const hint = await hintShown();
    check(HINTS[t] ? HINTS[t].test(hint) : hint === '', `${t}: ${HINTS[t] ? 'its one-sentence hint' : 'no hint'} (${hint || 'none'})`);
    await shot(`hem-${t}`);
  }
  // Override Rules: a hem's corner overrides grey; a teardrop's bend relief override greys, an open hem's does not
  await S.setSelect('Type', 'teardrop'); await wait(600);
  await ev(() => { const i = document.querySelector('.cmd-dialog .drow:has(label[title="Override Rules"]) input'); i.click(); });
  await wait(500);
  const c2 = await rowOff('2-Bend Corner Override'), c3 = await rowOff('3-Bend Corner Override'), rel = await rowOff('Bend Relief Override');
  check(c2?.off && c3?.off && /Corner overrides do not apply to hems/.test(c2.why), `corner overrides greyed for a hem (${JSON.stringify(c2)})`);
  check(rel?.off && /for Open and Double hems/.test(rel.why), `bend relief override greyed for a teardrop (${JSON.stringify(rel)})`);
  await S.setSelect('Type', 'open'); await wait(600);
  check(!(await rowOff('Bend Relief Override'))?.off, 'bend relief override open for an open hem');
  await shot('hem-override-rules');
  await ev(() => { const i = document.querySelector('.cmd-dialog .drow:has(label[title="Override Rules"]) input'); i.click(); });
  // a teardrop whose Gap is as wide as its round: OK stays off and the dialog says why
  await S.setSelect('Type', 'teardrop'); await wait(800);
  await S.setField('Gap', '0.25'); await wait(1200);
  let st = await dlgState();
  const quarter = await ev(() => window.jdcad.fmtLen(0.25));
  check(!st.ok && st.msg === `The teardrop gap must be smaller than the bend's inside diameter (2 x radius = ${quarter}); use an Open hem for a wider gap`, `a gap the teardrop cannot take keeps OK off, its length in the user's format (${st.msg})`);
  await shot('hem-refused');
  await S.setField('Gap', '1/16'); await wait(1500);
  st = await dlgState();
  check(st.ok && !st.error, `back to a Gap it can take (${st.msg || 'no message'})`);
  await S.ok(); await settle();
  let fs1 = await feats();
  check(/^smHem:(ok|warn)$/.test(fs1[4] || ''), `the teardrop hem is made (${fs1.join(' ')})`);
  const hemF = await ev(() => { const f = window.jdcad.doc.features.find((x) => x.type === 'smHem'); return { name: f.name, type: f.hemType }; });
  check(hemF.type === 'teardrop', `saved as a teardrop (${JSON.stringify(hemF)})`);

  // ---------------------------------------------------------------- Corner Closure: open, then half-open
  await S.run('sm.corner'); await wait(400);
  const cl = await ev(() => [...document.querySelectorAll('.cmd-dialog .drow > label')].map((l) => l.textContent).filter((t) => t).join(', '));
  check(/^Edges, Alignment, Gap, Overlap, Flip Overlap, Corner Relief Shape, (Relief Size, )?Width Extents, Bend Transition, 2-Bend Corner Override/.test(cl), `Corner Closure's rows (${cl})`);
  await pick(bodyId, [6, 2, top]);
  await pick(bodyId, [3, 4, top]);
  // the dialog open on the box corner: Symmetric gap (its default), then Overlap gap
  await look([1, 1, 0.9], [5.2, 3.2, -0.1], [6.2, 4.2, 1.1]);
  await wait(1500);
  st = await dlgState();
  check(st.ok && !st.error, `a symmetric gap previews (${st.msg || 'no message'})`);
  await shot('corner-dialog-symmetric');
  await S.setSelect('Alignment', 'overlap'); await wait(1500);
  await shot('corner-dialog-overlap');
  await S.setField('Gap', '0'); await wait(1200);
  st = await dlgState();
  check(!st.ok && /The gap must be greater than zero \(walls that touch cannot be unfolded\)/.test(st.msg), `a Gap of 0 keeps OK off (${st.msg})`);
  await S.setField('Gap', '1/16'); await wait(400);
  await S.setField('Overlap', '0'); await wait(2500);
  st = await dlgState();
  check(st.ok && !st.error, `an open corner previews (${st.msg || 'no message'})`);
  const greyed = await rowOff('3-Bend Corner Override');
  check(greyed?.off && /This is a 2-bend corner/.test(greyed.why), `the 3-bend override greys at a 2-bend corner (${JSON.stringify(greyed)})`);
  await S.ok(); await settle();
  fs1 = await feats();
  check(fs1[5] === 'smCorner:ok', `the corner closure is made (${fs1.join(' ')})`);
  const ccName = await ev(() => window.jdcad.doc.features.find((x) => x.type === 'smCorner').name);
  check(ccName === 'CornerClosure1', `named CornerClosure1 (${ccName})`);
  // its timeline icon is Corner Closure's own (the ribbon's), not Flange's
  const icons = await ev(() => {
    const a = window.jdcad; const of = (type) => document.querySelector(`.tl-item[data-id="${a.doc.features.find((x) => x.type === type).id}"] .ico-wrap`)?.innerHTML || '';
    return { corner: of('smCorner'), flange: of('smFlange'), ribbon: document.querySelector('[data-cmd="sm.corner"] .ico-wrap')?.innerHTML || '' };
  });
  check(!!icons.corner && icons.corner !== icons.flange && icons.corner === icons.ribbon, `Corner Closure's timeline icon is its own (${icons.corner.length} / flange ${icons.flange.length} / ribbon ${icons.ribbon.length} chars)`);
  await look([1, 1, 0.9], [5.2, 3.2, -0.1], [6.2, 4.2, 1.1]);
  await wait(800);
  await shot('corner-open');
  await ok('edit_feature', { feature: ccName, inputs: { overlap: '1' } }, 'edit: Overlap 1 (half-open)');
  await settle();
  fs1 = await feats();
  check(fs1[5] === 'smCorner:ok', `the half-open corner is made (${fs1.join(' ')})`);
  await look([1, 1, 0.9], [5.2, 3.2, -0.1], [6.2, 4.2, 1.1]);
  await wait(800);
  await shot('corner-half-open');

  // ---------------------------------------------------------------- the flat pattern and its DXF
  await page.evaluate(() => window.jdcad.vp.fitAll());
  await S.iso(); await wait(400);
  await S.run('sm.flat'); await wait(300);
  const face = await S.scr([3, 2, T]);
  await page.mouse.move(face.x, face.y); await wait(100);
  await page.mouse.click(face.x, face.y); await wait(2500);
  const flat = await ev((id) => { const a = window.jdcad; const d = a.flat?.data; return { mode: a.mode, bends: d?.bends.map((b) => b.hem || '-'), lengths: d?.bends.map((b) => Math.round(b.length * 1e4) / 1e4), warnings: d?.warnings, reliefW: a.bodyList.find((b) => b.id === id)?.meta?.sheet?.reliefW }; }, bodyId);
  // the half-open corner's leading flange ends its bend at the corner relief: three bends, none a short piece past it
  check(flat.mode === 'flat' && flat.bends?.filter((b) => b === 'teardrop').length === 1 && flat.bends.length === 3 && !flat.warnings?.length, `flat pattern: three bends, one a teardrop, no warnings (${JSON.stringify(flat)})`);
  check(flat.reliefW > 0 && flat.lengths?.every((l) => l >= flat.reliefW), `no bend shorter than the rule's relief width ${flat.reliefW} (${flat.lengths?.join(', ')})`);
  const head = await ev(() => [...document.querySelectorAll('.fc-bends th')].map((t) => t.textContent).join(' '));
  const hemCells = await ev(() => [...document.querySelectorAll('.fc-bends tr')].slice(1).map((r) => r.lastElementChild.textContent));
  check(head === '# Dir Angle Radius BA Hem' && hemCells.includes('Teardrop'), `the card's Hem column (${head} | ${hemCells.join(',')})`);
  await shot('flat-card');
  await S.run('flat.exportDxf'); await wait(400);
  await ev(() => { const l = [...document.querySelectorAll('.modal label.chk-row')].find((x) => /Bend notes/.test(x.textContent)); const cb = l.querySelector('input'); if (!cb.checked) cb.click(); });
  const noteLabel = await ev(() => [...document.querySelectorAll('.modal label.chk-row')].map((x) => x.textContent).find((t) => /Bend notes/.test(t)));
  check(noteLabel === 'Bend notes (UP/DN, angle, radius, hem) on TEXT', `DXF option words (${noteLabel})`);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('.modal .btn.primary')]);
  const dxf = fs.readFileSync(await dl.path(), 'utf8');
  check(/TEARDROP HEM/.test(dxf), `the DXF's bend note names the teardrop (${(dxf.match(/[^\n]*HEM[^\n]*/) || [''])[0].trim()})`);
  await S.run('flat.finish'); await wait(600);

  // ---------------------------------------------------------------- Ask AI's tools
  const desc = await ok('describe_command', { command: 'sm.hem' });
  const typeIn = desc?.inputs?.find((i) => i.id === 'hemType');
  const opts = (typeIn?.options || []).map((o) => (typeof o === 'string' ? o : o.value)).join(',');
  check(opts === 'flat,open,rolled,teardrop,rope,double', `describe_command lists the six types (${opts})`);
  check(['setback', 'miter', 'position', 'flip'].every((id) => desc?.inputs?.some((i) => i.id === id)), 'and Setback, Miter Corners, Bend Position, Flip');
  const sheetName = await ev((id) => window.jdcad.doc.bodyState(id).name, bodyId);
  const dbl = await ok('add_feature', { command: 'sm.hem', inputs: { hemType: 'double', edges: { body: sheetName, edge: { near: [3, 4, top] } }, length: '1/2 in', gap: '1/16 in' } }, 'add_feature: a double hem on the flange at y = 4');
  check(/^(ok|warn)$/.test(dbl?.feature?.status || dbl?.status || ''), `the double hem is made (${JSON.stringify(dbl?.feature || dbl)?.slice(0, 160)})`);
  const bad = await call('add_feature', { command: 'sm.hem', inputs: { hemType: 'double', edges: { body: sheetName, edge: { near: [0, 2, T] } }, length: '1/2 in', gap: '1/16 in', setback: '0.6 in' } });
  check(!bad.ok && /Setback must be smaller than its Length/.test(bad.error) && /Nothing was added/.test(bad.error), `a hem the numbers cannot make is refused (${bad.error})`);
  const fp = await ok('flat_pattern', { body: sheetName });
  const folds = (fp?.bends || []).filter((b) => b.hem).map((b) => `${b.hem}${b.hem_fold}`).sort().join(',');
  check(folds === 'double1,double2,teardrop1' && !(fp?.warnings || []).length, `flat_pattern names the hem folds (${folds}; ${JSON.stringify(fp?.warnings)})`);

  // ---------------------------------------------------------------- Fab Check: a teardrop opening under 1/4 x T
  await ok('edit_feature', { feature: hemF.name, inputs: { gap: '0.01 in' } }, 'edit: teardrop Gap 0.01');
  await settle();
  const fc = await ok('fab_check');
  const tear = fc?.findings?.find((f) => /Teardrop hem opening is 0\.010"; leave at least 0\.015" \(1\/4 x T\)/.test(f.what_to_fix || ''));
  check(!!tear && tear.severity === 'warning', `Fab Check finds the narrow teardrop (${JSON.stringify(tear || fc?.findings?.map((f) => f.what_to_fix))})`);
} finally {
  console.log('logs:', h.logs.join('\n') || '(none)');
  check(h.logs.length === 0, 'no console errors or warnings');
  await h.close();
}
