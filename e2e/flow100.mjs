// Strut and Fittings (0.98.0): strut fittings and channel nuts from the Parts Library on an Insert Frame strut, as a user:
//   - a P1000 strut along a sketch line (Insert Frame, automation); the Parts Library has a Strut and Fittings folder with
//     its 7 tiles, each with a picture
//   - a 90° Angle Fitting dragged onto the strut's slot face: the P1026 on that face, centred across the strut, its seat on
//     the face; a Channel Nut dragged onto the slot face hangs under the lips (9/32 down), centred across
//   - search: "4-hole angle" finds P1325 and B104, each tile with its part number on the first line; "b-line 45" says B-Line's
//     angled fittings are not in yet
//   - the Bill of Materials lists both under STRUT FITTINGS with the maker and the printed weights; the browser's Bodies
//     has a Strut Fittings (2) folder
//   - Insert Part with the 90° Angle Fitting: each line of the size list is a part number and its legs, the line under it
//     "Unistrut · four 9/16 holes · 1/4 thick" for the P1325, and "4-hole" in the filter leaves the P1325 and the B104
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
const tiles = () => ev(() => [...document.querySelectorAll('.pt-tile')].map((t) => ({ name: t.getAttribute('aria-label'), family: t.dataset.family, pic: !!t.querySelector('svg.pt-pic path, svg.pt-pic circle, svg.pt-pic rect, svg.pt-pic polygon'), line1: t.querySelector('.ap-cap1')?.textContent || '', line2: t.querySelector('.ap-cap2')?.textContent || '' })));
const folders = () => ev(() => [...document.querySelectorAll('.ap-lib .tree-row.ap-folder')].map((r) => ({ name: r.querySelector('.tn').textContent, count: r.querySelector('.badge').textContent, open: r.getAttribute('aria-expanded') === 'true' })));
const parts = () => ev(() => window.jdcad.doc.data.features.filter((f) => f.type === 'part').map((f) => ({ id: f.id, family: f.spec.family, size: f.spec.size, at: f.at[0]?.kind })));
const search = async (text) => { await page.fill('.ap-search input', text); await wait(400); };
const screenOf = (p) => ev((q) => { const vp = window.jdcad.vp; const s = vp.toScreen(q); const r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const onCanvas = (q) => ev((pt) => document.elementFromPoint(pt.x, pt.y) === window.jdcad.vp.dom, q);
/** The bounding box of the body a part feature made. */
const boxOf = async (featId) => {
  const name = await ev((id) => { const bid = [...window.jdcad.vp.bodies.keys()].find((b) => b.startsWith(`${id}~`)); return bid ? window.jdcad.doc.bodyState(bid).name : null; }, featId);
  return name ? (await call('get_body', { body: name })).result?.bbox || null : null;
};
/** Press a tile, drag to a point in small steps, let go there. */
async function drag(name, to) {
  const b = await ev((n) => { const t = [...document.querySelectorAll('.pt-tile')].find((x) => x.getAttribute('aria-label') === n); t.scrollIntoView({ block: 'center' }); const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, name);
  await page.mouse.move(b.x, b.y);
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) { await page.mouse.move(b.x + ((to.x - b.x) * k) / 12, b.y + ((to.y - b.y) * k) / 12); await wait(30); }
  await wait(250);
  await page.mouse.up();
  await wait(1200);
}
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

try {
  // ---------------------------------------------------------------- a P1000 strut, 24 in along X, its slot face up
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'line', id: 'st', from: [0, 0], to: [24, 0] }] }, 'a sketch line');
  const fr = await ok('add_feature', { command: 'fr.insert', inputs: { path: { sketch: sk?.sketch, curve: sk?.names?.st }, section: 'p1000' } }, 'Insert Frame: a P1000 strut on it');
  const strut = fr?.bodies_created?.[0];
  const sb = strut ? (await call('get_body', { body: strut })).result?.bbox : null;
  check(!!sb && near(sb.max[2], 0.8125) && near(sb.min[2], -0.8125) && near(sb.max[1] - sb.min[1], 1.625), `the strut: 1-5/8 square, centred on the line (${strut}: ${JSON.stringify(sb)})`);
  await ok('set_view', { view: 'top' });
  await wait(800);

  // ---------------------------------------------------------------- the folder
  await ev(() => { window.jdcad.runCommand('part.library'); });
  await page.waitForFunction(() => document.querySelector('.ap-lib .tree-row.ap-folder[data-group="Strut and Fittings"]'), null, { timeout: 15000 }).catch(() => {});
  const sf = (await folders()).find((f) => f.name === 'Strut and Fittings');
  check(!!sf && sf.count.replace(/\D/g, '') === '7', `a Strut and Fittings folder with its 7 kinds (${JSON.stringify(sf)})`);
  if (!sf?.open) { await page.click('.ap-lib .tree-row.ap-folder[data-group="Strut and Fittings"]'); await wait(300); }
  let ts = (await tiles()).filter((t) => ['channel_nut', 'strut_washer', 'strut_plate', 'strut_angle', 'strut_angular', 'strut_z', 'strut_u'].includes(t.family));
  check(ts.length === 7 && ts.every((t) => t.pic), `7 tiles, each with its picture (${ts.map((t) => `${t.name}${t.pic ? '' : ' NO PICTURE'}`).join(', ')})`);

  // ---------------------------------------------------------------- a 90° angle fitting on the slot face, off the centre line
  const anglePt = await screenOf([8, 0.45, 0.8125]);
  check(await onCanvas(anglePt), `the slot face is in sight (${JSON.stringify(anglePt)})`);
  const n0 = (await parts()).length;
  await drag('90° Angle Fitting', anglePt);
  await page.waitForFunction((n) => window.jdcad.doc.data.features.filter((f) => f.type === 'part').length > n, n0, { timeout: 30000 }).catch(() => {});
  await wait(1500);
  const angleF = (await parts()).at(-1) || {};
  check(angleF.family === 'strut_angle' && angleF.size === 'P1026' && angleF.at === 'face', `the 90° Angle Fitting goes in as the P1026, on a face (${JSON.stringify(angleF)})`);
  const ab = await boxOf(angleF.id);
  check(!!ab && near((ab.min[1] + ab.max[1]) / 2, 0) && near(ab.max[1] - ab.min[1], 1.625) && near(ab.min[2], 0.8125), `it sits on the slot face, centred across the strut (${JSON.stringify(ab)})`);
  check(!!ab && near(ab.max[2] - ab.min[2], 1.875) && (near(ab.max[0] - ab.min[0], 2) || near(ab.max[0] - ab.min[0], 1.625)), 'its legs: 2 along the strut, 1-7/8 up');

  // ---------------------------------------------------------------- a channel nut on the slot face
  const nutPt = await screenOf([16, -0.4, 0.8125]);
  await drag('Channel Nut', nutPt);
  await page.waitForFunction((n) => window.jdcad.doc.data.features.filter((f) => f.type === 'part').length > n, n0 + 1, { timeout: 30000 }).catch(() => {});
  await wait(1500);
  const nutF = (await parts()).at(-1) || {};
  check(nutF.family === 'channel_nut' && nutF.size === 'P1008', `the Channel Nut goes in as the P1008 (${JSON.stringify(nutF)})`);
  const nb = await boxOf(nutF.id);
  check(!!nb && near(nb.max[2], 0.8125 - 0.28125) && near(nb.max[2] - nb.min[2], 0.375) && near((nb.min[1] + nb.max[1]) / 2, 0) && near(nb.max[1] - nb.min[1], 1.359375) && near(nb.max[0] - nb.min[0], 0.75), `it hangs under the lips, 3/8 thick, 1-23/64 across, 3/4 along (${JSON.stringify(nb)})`);

  // ---------------------------------------------------------------- search
  await search('4-hole angle');
  ts = await tiles();
  check(ts.length === 2 && ts[0].line1 === 'P1325' && ts[1].line1 === 'B104' && /4-1\/8/.test(ts[0].line2), `"4-hole angle": P1325 and B104, the part number on the first line (${ts.map((t) => `${t.line1} / ${t.line2}`).join(', ')})`);
  await search('b-line 45');
  const bl = await ev(() => document.querySelector('.ap-lib .ap-empty')?.textContent || '');
  check(bl === 'The parts library has no B-Line angled fittings yet (only Unistrut\'s).', `"b-line 45": B-Line's angled fittings are not in yet, and the library says so (${bl})`);
  await page.click('.cmd-dialog .btn:not(.primary)').catch(() => {});
  await wait(400);

  // ---------------------------------------------------------------- the BOM and the browser
  const bom = (await call('bill_of_materials')).result;
  const st = bom?.sections?.find((s) => s.section === 'STRUT FITTINGS')?.items || [];
  const row = (pn) => st.find((x) => x.description.startsWith(pn));
  check(st.length === 2 && row('P1026')?.detail === 'Unistrut' && row('P1026')?.weight_each_lb === 0.38 && row('P1008')?.weight_each_lb === 0.1, `the BOM: STRUT FITTINGS with the maker and the printed weights (${JSON.stringify(st.map((x) => [x.description, x.detail, x.weight_each_lb]))})`);
  check((bom?.sections?.find((s) => s.section === 'FRAMING')?.items || []).some((x) => /P1000/.test(x.description)), 'the strut itself under FRAMING');
  const tree = await ev(() => [...document.querySelectorAll('#browser .tree-row')].map((r) => r.textContent.trim()));
  check(tree.includes('Strut Fittings (2)'), `Bodies: a Strut Fittings (2) folder (${tree.filter((t) => /\(\d+\)$/.test(t)).join(' | ')})`);

  // ---------------------------------------------------------------- Insert Part: the size list's lines
  await ev(() => { window.jdcad.prefs.partSpec = { family: 'strut_angle', size: 'P1325', material: 'steel_zinc' }; window.jdcad.runCommand('part.insert'); });
  await page.waitForFunction(() => [...document.querySelectorAll('.cmd-dialog .fp-title')].some((t) => t.textContent.trim() === 'INSERT PART'), null, { timeout: 15000 }).catch(() => {});
  await wait(600);
  const list = await ev(() => [...document.querySelectorAll('.cmd-dialog select.sp-sizes option')].map((o) => o.textContent));
  const facts = await ev(() => document.querySelector('.cmd-dialog .sp-info')?.textContent || '');
  check(list.includes('P1325 4-1/8 x 3-1/2') && list.includes('P1026 2 x 1-7/8'), `each line: the part number and its legs (${list.slice(0, 4).join(' | ')})`);
  check(facts === 'Unistrut · four 9/16 holes · 1/4 thick', `the line under the list (${facts})`);
  await page.fill('.cmd-dialog .section-picker input', '4-hole');
  await wait(500);
  const filtered = await ev(() => [...document.querySelectorAll('.cmd-dialog select.sp-sizes option')].map((o) => o.value));
  check(filtered.join(',') === 'P1325,B104', `"4-hole" in the filter: P1325 and B104 (${filtered.join(', ')})`);
  await page.keyboard.press('Escape');
  await wait(300);

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
