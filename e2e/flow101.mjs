// Hangers and Supports (0.99.0): a beam clamp, a rod and a coupling from the Parts Library on an Insert Frame beam, as a user:
//   - a W12x26 along a sketch line (Insert Frame, automation); the Parts Library has a Hangers and Supports folder with its
//     5 tiles, each with a picture
//   - seen from below, the Beam Clamp tile dragged onto the bottom flange near an edge: the 67SS-3/8 on that flange's
//     edge, where it was dropped along the beam, gripping it (its legs 2-3/16 in from the tip, the lower one under the
//     flange, its set screw down onto it)
//   - the Threaded Rod tile dragged onto the clamp's rod hole: Fit on, the clamp's 3/8-16, hanging straight down from the
//     hole; the Rod Coupling tile dragged onto the rod's lower end: the coupling for its thread, centred on the end
//   - search: "3/8 beam clamp" finds the 67SS-3/8 first (its part number on the first line) and the other 3/8 rod
//     clamps, "strut to beam clamp" the strut-to-beam clamps, "HRCN050" the coupler nut; "B3033-3/8" and "P1750" say
//     why they are not here yet, in the library
//   - the Bill of Materials lists the clamp and the coupling under HANGERS AND SUPPORTS with the makers and the printed
//     weights, the rod under HARDWARE; the browser's Bodies has a Hangers and Supports (2) folder
//   - Insert Part with the Beam Clamp: each line of the size list (93) is a part number and its rod hole (a strut-to-beam
//     clamp's "for strut"), the line under it "Unistrut · 1/2, through a 9/16 clear hole · flanges up to 29/32 thick" for
//     the PFL050, and "1/2-13" in the filter leaves the eight clamps for 1/2-13 rod
//   - Insert Part with a continuous insert cut to 30 (a length no catalog prints): the Length list keeps it, among the
//     printed lengths with their part numbers
//   - a tool call puts a 1/2-13 rod on the clamp with fit on: it takes the clamp's 3/8-16 and hangs from the rod hole
//   - a C6x8.2 beside it and a Beam Clamp dragged onto its bottom flange: the 67SS-3/8's jaws reach past where the
//     flange runs clear of the web, and the drop says so in words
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
const parts = () => ev(() => window.jdcad.doc.data.features.filter((f) => f.type === 'part').map((f) => ({ id: f.id, family: f.spec.family, size: f.spec.size, fit: !!f.fit, at: f.at[0]?.kind })));
const search = async (text) => { await page.fill('.ap-search input', text); await wait(400); };
const screenOf = (p) => ev((q) => { const vp = window.jdcad.vp; const s = vp.toScreen(q); const r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const onCanvas = (q) => ev((pt) => document.elementFromPoint(pt.x, pt.y) === window.jdcad.vp.dom, q);
/** The body a part feature made: its name, size and bounding box. */
const bodyOf = async (featId) => {
  const b = await ev((id) => { const bid = [...window.jdcad.vp.bodies.keys()].find((x) => x.startsWith(`${id}~`)); return bid ? { name: window.jdcad.doc.bodyState(bid).name, size: window.jdcad.vp.bodies.get(bid)?.meta?.part?.size } : null; }, featId);
  if (!b) return null;
  return { ...b, bbox: (await call('get_body', { body: b.name })).result?.bbox || null };
};
/** Press a tile, drag to a point in small steps, let go there; wait for the part to come in. */
async function drag(name, to) {
  const n0 = (await parts()).length;
  const b = await ev((n) => { const t = [...document.querySelectorAll('.pt-tile')].find((x) => x.getAttribute('aria-label') === n); t.scrollIntoView({ block: 'center' }); const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, name);
  await page.mouse.move(b.x, b.y);
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) { await page.mouse.move(b.x + ((to.x - b.x) * k) / 12, b.y + ((to.y - b.y) * k) / 12); await wait(30); }
  await wait(250);
  await page.mouse.up();
  await page.waitForFunction((n) => window.jdcad.doc.data.features.filter((f) => f.type === 'part').length > n, n0, { timeout: 30000 }).catch(() => {});
  // the part's body, once the kernel has made it
  const id = (await parts()).at(-1)?.id;
  await page.waitForFunction((fid) => [...window.jdcad.vp.bodies.keys()].some((x) => x.startsWith(`${fid}~`)), id, { timeout: 60000 }).catch(() => {});
  return (await parts()).at(-1) || {};
}
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

try {
  // ---------------------------------------------------------------- a W12x26, 36 in along X (12.2 deep, 6.49 wide)
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'line', id: 'bm', from: [0, 0], to: [36, 0] }] }, 'a sketch line');
  const fr = await ok('add_feature', { command: 'fr.insert', inputs: { path: { sketch: sk?.sketch, curve: sk?.names?.bm }, section: 'w12x26' } }, 'Insert Frame: a W12x26 on it');
  const beam = fr?.bodies_created?.[0];
  const bb = beam ? (await call('get_body', { body: beam })).result?.bbox : null;
  check(!!bb && near(bb.max[2], 6.1) && near(bb.min[2], -6.1) && near(bb.max[1] - bb.min[1], 6.49), `the beam: 12.2 deep, 6.49 wide, centred on the line (${beam}: ${JSON.stringify(bb)})`);
  const tip = bb ? bb.max[1] : 3.245;
  await ok('set_view', { view: 'bottom' });
  await wait(800);

  // ---------------------------------------------------------------- the folder
  await ev(() => { window.jdcad.runCommand('part.library'); });
  await page.waitForFunction(() => document.querySelector('.ap-lib .tree-row.ap-folder[data-group="Hangers and Supports"]'), null, { timeout: 15000 }).catch(() => {});
  const hf = (await folders()).find((f) => f.name === 'Hangers and Supports');
  check(!!hf && hf.count.replace(/\D/g, '') === '5', `a Hangers and Supports folder with its 5 kinds (${JSON.stringify(hf)})`);
  if (!hf?.open) { await page.click('.ap-lib .tree-row.ap-folder[data-group="Hangers and Supports"]'); await wait(300); }
  let ts = (await tiles()).filter((t) => ['beam_clamp', 'rod_coupling', 'concrete_insert', 'retainer_strap', 'swivel_nut'].includes(t.family));
  check(ts.length === 5 && ts.every((t) => t.pic), `5 tiles, each with its picture (${ts.map((t) => `${t.name}${t.pic ? '' : ' NO PICTURE'}`).join(', ')})`);

  // ---------------------------------------------------------------- a beam clamp on the bottom flange, near its +y edge
  const clampPt = await screenOf([10, tip - 0.4, -6.1]);
  check(await onCanvas(clampPt), `the bottom flange is in sight from below (${JSON.stringify(clampPt)})`);
  const clampF = await drag('Beam Clamp', clampPt);
  check(clampF.family === 'beam_clamp' && clampF.size === '67SS-3/8' && clampF.at === 'face', `the Beam Clamp goes in as the 67SS-3/8, on a face (${JSON.stringify(clampF)})`);
  const cb = (await bodyOf(clampF.id))?.bbox;
  check(!!cb && near((cb.min[0] + cb.max[0]) / 2, 10) && near(cb.max[0] - cb.min[0], 1), `where it was dropped along the beam, 1 wide (${JSON.stringify(cb)})`);
  check(!!cb && near(cb.min[1], tip - 2.1875) && near(cb.max[1], tip + 0.4375 + 0.375), 'on the flange\'s edge: its legs 2-3/16 in from the tip, its round back past it');
  check(!!cb && near(cb.min[2], -6.1 - 0.375) && cb.max[2] > -6.1 + 0.875, 'gripping the flange: the lower leg under it, the upper one and the set screw over it');

  // ---------------------------------------------------------------- a rod in the clamp's rod hole, a coupling on its end
  await search('');
  const fh = (await folders()).find((f) => f.name === 'Fasteners');
  if (fh && !fh.open) { await page.click('.ap-lib .tree-row.ap-folder[data-group="Fasteners"]'); await wait(300); }
  // the rod hole: tapped through the lower leg, 1-5/8 back from the front of the legs (a point on its edge)
  const holeY = tip - (2.1875 - 1.625);
  const rodPt = await screenOf([10 + 0.15, holeY, -6.1 - 0.375]);
  const rodF = await drag('Threaded Rod', rodPt);
  const rod = await bodyOf(rodF.id);
  check(rodF.family === 'threaded_rod' && rodF.fit && rod?.size === '3/8-16', `the Threaded Rod dropped on the rod hole: Fit on, the clamp's 3/8-16 (${JSON.stringify(rodF)} ${rod?.size})`);
  const rb = rod?.bbox;
  check(!!rb && near((rb.min[0] + rb.max[0]) / 2, 10) && near((rb.min[1] + rb.max[1]) / 2, holeY) && near(rb.max[0] - rb.min[0], rb.max[1] - rb.min[1]) && rb.max[0] - rb.min[0] < 0.4, `straight down through the hole (${JSON.stringify(rb)})`);
  check(!!rb && near(rb.max[2], -6.1) && near(rb.max[2] - rb.min[2], 36), 'from under the flange, its 36 in down');
  const cplPt = await screenOf([10, holeY, rb ? rb.min[2] : -42.1]);
  check(await onCanvas(cplPt), `the rod's lower end is in sight (${JSON.stringify(cplPt)})`);
  const cplF = await drag('Rod Coupling', cplPt);
  const cpl = await bodyOf(cplF.id);
  check(cplF.family === 'rod_coupling' && cpl?.size === 'HRCN037', `the Rod Coupling dropped on the rod's end: the HRCN037, for its 3/8-16 (${JSON.stringify(cplF)} ${cpl?.size})`);
  const kb = cpl?.bbox;
  check(!!kb && !!rb && near((kb.min[2] + kb.max[2]) / 2, rb.min[2]) && near(kb.max[2] - kb.min[2], 1.75) && near((kb.min[1] + kb.max[1]) / 2, holeY) && near((kb.min[0] + kb.max[0]) / 2, 10), `centred on the rod's end, along it (${JSON.stringify(kb)})`);

  // ---------------------------------------------------------------- search
  await search('3/8 beam clamp');
  ts = await tiles();
  check(ts.length >= 2 && ts[0].line1 === '67SS-3/8' && ts[0].line2 === '3/8 rod, 7/8 flange' && ts.some((t) => t.line1 === 'B3036L-3/8'), `"3/8 beam clamp": the 67SS-3/8 first, the part number first, and the other 3/8 rod clamps (${ts.map((t) => `${t.line1} / ${t.line2}`).join(', ')})`);
  await search('strut to beam clamp');
  ts = await tiles();
  check(ts.length >= 3 && ts[0].line1 === 'P2785' && ts[0].line2 === 'strut, 3/4 flange', `"strut to beam clamp": the strut-to-beam clamps (${ts.map((t) => `${t.line1} / ${t.line2}`).join(', ')})`);
  await search('HRCN050');
  ts = await tiles();
  check(ts.length === 1 && ts[0].line1 === 'HRCN050' && ts[0].line2 === '1/2-13 x 1-3/4', `"HRCN050": the coupler nut (${ts.map((t) => `${t.line1} / ${t.line2}`).join(', ')})`);
  await search('B3033-3/8');
  const b30 = await ev(() => document.querySelector('.ap-lib .ap-empty')?.textContent || '');
  check(b30 === 'The parts library has no B3033-3/8 yet: the drawing\'s one reading holds for the 5/8 and 3/4 sizes (within 10%) but makes these 60% and 40% heavier than printed.', `"B3033-3/8": why it is not here yet (${b30})`);
  await search('P1750');
  const p17 = await ev(() => document.querySelector('.ap-lib .ap-empty')?.textContent || '');
  check(/^The parts library has no P1750 yet: /.test(p17), `"P1750", a strut part: why it is not here yet (${p17})`);
  await page.click('.cmd-dialog .btn:not(.primary)').catch(() => {});
  await wait(400);

  // ---------------------------------------------------------------- the BOM and the browser
  const bom = (await call('bill_of_materials')).result;
  const hs = bom?.sections?.find((s) => s.section === 'HANGERS AND SUPPORTS')?.items || [];
  const row = (pn) => hs.find((x) => x.description.startsWith(pn));
  check(hs.length === 2 && row('67SS-3/8')?.qty === 1 && row('67SS-3/8')?.detail === 'B-Line' && row('67SS-3/8')?.weight_each_lb === 0.68 && row('HRCN037')?.detail === 'Unistrut' && row('HRCN037')?.weight_each_lb === 0.09, `the BOM: HANGERS AND SUPPORTS with the makers and the printed weights (${JSON.stringify(hs.map((x) => [x.qty, x.description, x.detail, x.weight_each_lb]))})`);
  const order = (bom?.sections || []).map((s) => s.section);
  check(order.indexOf('HARDWARE') >= 0 && order.indexOf('HARDWARE') < order.indexOf('HANGERS AND SUPPORTS') && (bom?.sections?.find((s) => s.section === 'HARDWARE')?.items || []).some((x) => /Threaded Rod/.test(x.description)), `the rod under HARDWARE, before the hangers (${order.join(', ')})`);
  const tree = await ev(() => [...document.querySelectorAll('#browser .tree-row')].map((r) => r.textContent.trim()));
  check(tree.includes('Hangers and Supports (2)'), `Bodies: a Hangers and Supports (2) folder (${tree.filter((t) => /\(\d+\)$/.test(t)).join(' | ')})`);

  // ---------------------------------------------------------------- Insert Part: the size list's lines
  await ev(() => { window.jdcad.prefs.partSpec = { family: 'beam_clamp', size: 'PFL050', material: 'malleable' }; window.jdcad.runCommand('part.insert'); });
  await page.waitForFunction(() => [...document.querySelectorAll('.cmd-dialog .fp-title')].some((t) => t.textContent.trim() === 'INSERT PART'), null, { timeout: 15000 }).catch(() => {});
  await wait(600);
  const list = await ev(() => [...document.querySelectorAll('.cmd-dialog select.sp-sizes option')].map((o) => o.textContent));
  const facts = await ev(() => document.querySelector('.cmd-dialog .sp-info')?.textContent || '');
  check(list.length === 93 && list.slice(0, 4).join(' | ') === 'PFL050 9/16 clear | 67SS-3/8 3/8-16 | 67SS-1/2 1/2-13 | B3036L-3/8 3/8-16' && list.includes('P2785 for strut'), `each line: the part number and its rod hole (${list.length}: ${list.slice(0, 6).join(' | ')} ...)`);
  check(facts === 'Unistrut · 1/2, through a 9/16 clear hole · flanges up to 29/32 thick', `the line under the list (${facts})`);
  await page.fill('.cmd-dialog .section-picker input', '1/2-13');
  await wait(500);
  const filtered = await ev(() => [...document.querySelectorAll('.cmd-dialog select.sp-sizes option')].map((o) => o.value));
  check(filtered.join(',') === '67SS-1/2,B3036L-1/2,P2898-50,P2899-50,B307,B308,B321-2,B210,P2894-50,P2895-50,P2896-50,P8001,P1651S,P2403S,65-1/2,66-1/2,B351L-1/2', `"1/2-13" in the filter: the clamps for 1/2-13 rod (${filtered.join(', ')})`);
  await page.keyboard.press('Escape');
  await wait(300);

  // ---------------------------------------------------------------- Insert Part: an insert cut to a length no catalog prints
  await ev(() => { window.jdcad.prefs.partSpec = { family: 'concrete_insert', size: 'B22-I', length: 30, material: 'steel_pregalv' }; window.jdcad.runCommand('part.insert'); });
  await page.waitForFunction(() => [...document.querySelectorAll('.cmd-dialog .fp-title')].some((t) => t.textContent.trim() === 'INSERT PART'), null, { timeout: 15000 }).catch(() => {});
  await wait(600);
  const len = await ev(() => { const l = [...document.querySelectorAll('.cmd-dialog label')].find((x) => x.textContent.trim() === 'Length'); const s = l?.parentElement?.querySelector('select'); return s ? { value: s.value, text: s.selectedOptions[0]?.textContent, all: [...s.options].map((o) => o.textContent) } : null; });
  check(len?.value === '30' && len.text === '30"' && len.all.includes('24" B22-I-24') && len.all.includes('32" B22-I-32'), `a B22-I cut to 30 keeps its length among the printed ones (${JSON.stringify(len)})`);
  await page.keyboard.press('Escape');
  await wait(300);

  // ---------------------------------------------------------------- Fit by a tool call: a 1/2 rod asked for on the 3/8 clamp
  const clampName = (await bodyOf(clampF.id))?.name;
  const tr = await ok('add_feature', { command: 'part.insert', inputs: { part: '1/2-13 x 12 threaded rod', at: { body: clampName, face: { near: [10, holeY + 0.4, -6.475] } }, fit: true } }, 'a rod on the clamp by a tool call, fit on');
  const trb = tr?.bodies_created?.[0] ? (await call('get_body', { body: tr.bodies_created[0] })).result : null;
  check(!!trb && /3\/8-16/.test(tr.bodies_created[0]) && near(trb.bbox.max[2], -6.1) && near(trb.bbox.max[2] - trb.bbox.min[2], 12) && near((trb.bbox.min[1] + trb.bbox.max[1]) / 2, holeY), `it takes the clamp's 3/8-16 and hangs from its rod hole (${tr?.bodies_created?.[0]}: ${JSON.stringify(trb?.bbox)})`);

  // ---------------------------------------------------------------- a clamp whose jaws reach past a narrow channel's web: said
  const sk2 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'line', id: 'ch', from: [0, 20], to: [36, 20] }] }, 'a second sketch line');
  const fr2 = await ok('add_feature', { command: 'fr.insert', inputs: { path: { sketch: sk2?.sketch, curve: sk2?.names?.ch }, section: 'c6x8.2' } }, 'Insert Frame: a C6x8.2 on it');
  const chan = fr2?.bodies_created?.[0];
  const chb = chan ? (await call('get_body', { body: chan })).result?.bbox : null;
  await ok('set_view', { view: 'bottom' });
  await wait(800);
  await ev(() => { window.jdcad.runCommand('part.library'); });
  await page.waitForFunction(() => [...document.querySelectorAll('.pt-tile')].some((t) => t.getAttribute('aria-label') === 'Beam Clamp'), null, { timeout: 15000 }).catch(() => {});
  const chPt = await screenOf([18, chb ? (chb.min[1] + chb.max[1]) / 2 : 20, chb ? chb.min[2] : -3]);
  check(await onCanvas(chPt), `the channel's bottom flange is in sight (${JSON.stringify(chPt)})`);
  const warnF = await drag('Beam Clamp', chPt);
  const said = await ev(() => [...document.querySelectorAll('#toasts .toast.warn')].map((t) => t.textContent).join(' | '));
  check(warnF.family === 'beam_clamp' && said === 'Insert Part: a 67SS-3/8\'s jaws reach 2-3/16" in from the flange\'s edge; this C6x8.2\'s bottom flange runs 1.720" clear of the web', `on a C6x8.2 the 67SS-3/8's jaws reach past the web, and the drop says so (${said})`);

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
