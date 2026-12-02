// Read Spec, the shop drawing plan's update 6 (0.90.0; the roadmap's "Read the spec": "Open the job's Division 23 duct
// sections and AlmostCAD finds the pressure, seal and leakage classes, test pressures, gauges, flex length and damper
// rules. Each shows with its page, for you to accept into the job's standards and the construction table"), as a user on
// the made-up sample set (its shop drawing made by New Shop Drawing) and a made-up spec (test/fixtures/spec/a-schedule.txt
// laid out as a PDF: no job's spec):
//   - DRAWING > TABLES and DUCT > CHECK have Read Spec; TAKEOFF > SETTINGS > STANDARDS has Read Spec…
//   - the READ SPEC window: the file and its sections, the findings by kind (classes by system, leakage tests, the job's
//     standards), each with where it goes and its page; the systems this takeoff has no row for left out, saying why;
//     the page beside the list, the spec's words lit; the construction table as Accept leaves it; the note under it
//   - a row picked shows its page; a finding unticked or sent elsewhere changes the table after Accept; the note typed
//   - Accept: one undo step, the job's standards and the construction table on the sheet filled; a new construction
//     table comes filled; read again, every finding is so already; Undo takes it all back
//   - the Shop Drawing Check uses the spec's rules: a branch with no damper, a gauge under the spec's lightest
//   - no console errors
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './harness.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';
import { specPdf, specText } from '../test/fixtures/specfix.mjs';

const SET = fs.readFileSync(new URL('../test/fixtures/jdtakeoff/sample-set.pdf', import.meta.url));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }
const SPEC = Buffer.from(await specPdf(specText('a-schedule.txt')));

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(150); };
const settle = async () => { await wait(300); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(250); };
const job = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job)));
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const dlg = () => ws(() => {
  const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'READ SPEC');
  if (!m) return null;
  const rows = [...m.querySelectorAll('tr.sr-row:not(.sr-said)')].map((tr) => ({
    on: tr.querySelector('input[type=checkbox]')?.checked, disabled: tr.querySelector('input[type=checkbox]')?.disabled,
    what: tr.querySelector('.sr-what')?.textContent || '', val: tr.querySelector('.sr-val')?.textContent || '', to: tr.querySelector('select')?.value ?? null,
    note: tr.querySelector('.sr-flag, td:nth-child(2) > span.sr-dim')?.textContent || '', page: tr.querySelector('.sr-pg')?.textContent || '', sel: tr.classList.contains('sel'),
  }));
  const groups = [...m.querySelectorAll('tr.grp td')].map((t) => t.textContent);
  const after = [...m.querySelectorAll('.sr-ct tr')].slice(1).map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
  const changed = m.querySelectorAll('.sr-ct td.sr-new').length;
  const canvas = m.querySelector('.sr-page canvas');
  const hits = m.querySelectorAll('.sr-page .sr-hit').length;
  const accept = [...m.querySelectorAll('.modal-foot button')].find((b) => b.classList.contains('primary'));
  return {
    file: m.querySelector('.sr-file')?.textContent || '', secs: [...m.querySelectorAll('.sr-chip')].map((c) => c.textContent), rows, groups, after, changed,
    pv: m.querySelector('.sr-pv-title')?.textContent || '', canvas: canvas ? { w: canvas.width, h: canvas.height } : null, hits,
    note: m.querySelector('.sr-note textarea')?.value ?? null, accept: accept ? { text: accept.textContent, disabled: accept.disabled } : null,
  };
});
const press = (label) => ws((l) => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'READ SPEC'); const b = [...(m?.querySelectorAll('.modal-foot button') || [])].find((x) => x.textContent.startsWith(l)); b?.click(); return !!b; }, label);
const openSpec = async (buf = SPEC, name = 'Made-up Spec.pdf') => {
  await ws(async ([b64, nm]) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    window.jdcad.runCommand(window.jdcad.workspace === 'takeoff' ? 'takeoff.readSpec' : 'dw.readSpec', { file: { name: nm, path: '', bytes } });
  }, [buf.toString('base64'), name]);
  await page.waitForFunction(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'READ SPEC'); return m && m.querySelector('.sr-ct') && m.querySelector('.sr-page canvas'); }, null, { timeout: 240000 });
  await wait(600);
};

try {
  // ── the sample set's shop drawing ──
  await run('takeoff.open');
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'the sample set\'s takeoff opens in TAKEOFF');
  await ws(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  await call('takeoff', { action: 'all' });
  await wait(500);
  // (TAKEOFF > SETTINGS > STANDARDS)
  const std = await ws(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.dataset.group === 'STANDARDS'); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(!std || std.includes('takeoff.readSpec'), `TAKEOFF > SETTINGS > STANDARDS: Read Spec… (${std})`);
  check(await ws(() => !!window.jdcad.cmds.get('takeoff.readSpec')), 'TAKEOFF has Read Spec…');
  await run('drawing.newShop');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 15000 });
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'NEW SHOP DRAWING'); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); });
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
  await settle();
  // a construction table before the spec: SMACNA's classes, leakage and test blank
  const placed = await call('drawing_sheet', { action: 'table', kind: 'construction' });
  check(placed.ok, `a construction table placed first (${placed.error || placed.result?.placed})`);
  await settle();
  const ct0 = await ws(() => window.jdcad.drawingWs.sheet.tables.find((t) => t.kind === 'construction'));
  check(ct0?.rows?.every((r) => !r.rect && !r.test), `its leakage and test columns blank (${ct0?.rows?.map((r) => r.system).join(', ')})`);

  // ── the commands ──
  await page.click('.tb-group[data-group="TABLES"] .tb-group-label');
  await wait(250);
  const menu = await ws(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => r.textContent.trim()));
  check(menu.some((t) => t.startsWith('Read Spec')), `DRAWING > TABLES has Read Spec (${menu.join(' | ')})`);
  await page.keyboard.press('Escape'); await wait(200);
  await page.locator('.tb-tab', { hasText: 'DUCT' }).first().click(); await wait(250);
  await page.click('.tb-group[data-group="CHECK"] .tb-group-label');
  await wait(250);
  const menu2 = await ws(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => r.textContent.trim()));
  check(menu2.some((t) => t.startsWith('Read Spec')), `DUCT > CHECK's menu has Read Spec too (${menu2.slice(-3).join(' | ')})`);
  await page.keyboard.press('Escape'); await wait(200);

  // ── the window, before a spec: what the job holds ──
  await run('dw.readSpec');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'READ SPEC'), null, { timeout: 10000 });
  let D = await dlg();
  check(/Open the job's Division 23/.test(D.file), `READ SPEC opens with what to open (${D.file.slice(0, 60)})`);
  check(await ws(() => /None yet/.test(document.querySelector('.sr-list')?.textContent || '')), 'and that the job holds no spec values yet');
  check(D.accept?.disabled, 'Accept waits for a spec');
  await press('Close'); await wait(300);

  // ── a spec read ──
  await openSpec();
  D = await dlg();
  check(/Made-up Spec\.pdf/.test(D.file) && /4 pages · 10 found/.test(D.file), `the file, its pages and what was found (${D.file})`);
  check(D.secs.length === 3 && D.secs[0] === '23 31 13 METAL DUCTS', `the sections read (${D.secs.join(' | ')})`);
  check(D.groups.join('|') === "CLASSES BY SYSTEM|LEAKAGE TESTS|THE JOB'S STANDARDS", `the findings by kind (${D.groups.join(' | ')})`);
  const up = D.rows.find((r) => r.what === 'Supply upstream of the VAV boxes');
  const down = D.rows.find((r) => r.what === 'Supply downstream of the VAV boxes');
  check(up?.on && up.to === 'row:SUPPLY UPSTREAM OF VAV BOXES' && /^3" W.C. · seal A · leakage rect. 6, round 3, flat oval 3$/.test(up.val) && /^p\. 1 \(23 31 13 - 1\)$/.test(up.page), `the upstream supply: its classes, its row and its page (${up?.val} → ${up?.to}, ${up?.page})`);
  check(down?.on && down.to === 'row:SUPPLY DOWNSTREAM OF VAV BOXES', `the downstream supply to its row (${down?.to})`);
  const ret = D.rows.find((r) => r.what === 'Return');
  check(ret && !ret.on && ret.disabled && /no return row/.test(ret.note), `return left out: this takeoff has none (${ret?.note})`);
  const kitchen = D.rows.find((r) => r.what === 'Lightest gauge' && /16 ga/.test(r.val));
  check(kitchen && !kitchen.on && /Kitchen only/.test(kitchen.note), `the kitchen hood's gauge left out (${kitchen?.note})`);
  check(['Lightest gauge', 'Volume dampers', 'Flex length'].every((w) => D.rows.some((r) => r.what === w && r.on && r.to === 'job')), 'the lightest gauge, the dampers and the flex length to the job\'s standards');
  const test = D.rows.find((r) => r.what === 'Leakage test');
  check(test?.on && /25% of supply 2" W.C. and up/.test(test.val), `the leakage test (${test?.val})`);
  check(D.canvas && D.canvas.w > 400 && D.hits >= 1 && /^Page 1 of 4 · 23 31 13 - 1$/.test(D.pv), `the first finding's page beside the list, its words lit (${D.pv}, ${D.hits} line${D.hits === 1 ? '' : 's'})`);
  const upRow = D.after.find((r) => r[0] === 'SUPPLY UPSTREAM OF VAV BOXES');
  check(upRow?.join('|') === 'SUPPLY UPSTREAM OF VAV BOXES|3" W.C.|A|6|3|3|3" W.C.', `the table after Accept (${upRow?.join(' | ')})`);
  check(D.changed >= 10, `its new cells marked (${D.changed})`);
  check(/^LEAKAGE TEST PER SPECIFICATION SECTION 23 31 13: 50% OF DUCT OVER 3" W.C.; 25% OF SUPPLY 2" W.C. AND UP/.test(D.note || ''), `the note under the table (${(D.note || '').slice(0, 70)}…)`);
  check(/^Accept \(\d+\)$/.test(D.accept?.text) && !D.accept.disabled, `Accept counts what it changes (${D.accept?.text})`);
  await h.shot('flow93-read');

  // ── a row picked: its page ──
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'READ SPEC'); [...m.querySelectorAll('tr.sr-row')].find((tr) => tr.querySelector('.sr-what')?.textContent === 'Flex length')?.click(); });
  await page.waitForFunction(() => /^Page 4 of 4/.test(document.querySelector('.sr-pv-title')?.textContent || ''), null, { timeout: 20000 });
  await wait(500);
  D = await dlg();
  check(/^Page 4 of 4 · 23 33 46 - 1$/.test(D.pv) && D.hits >= 1 && D.rows.find((r) => r.what === 'Flex length')?.sel, `Flex length picked: its page (${D.pv}), lit, its row lit`);
  // zoom
  const w0 = D.canvas.w;
  await ws(() => document.querySelector('.sr-pv-btns button:last-child')?.click());
  await wait(800);
  D = await dlg();
  check(D.canvas.w > w0 * 1.3, `the page bigger (${w0} → ${D.canvas.w})`);

  // ── a finding unticked, one sent elsewhere, the note typed ──
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'READ SPEC'); const tr = [...m.querySelectorAll('tr.sr-row')].find((x) => x.querySelector('.sr-what')?.textContent === 'Volume dampers'); const cb = tr.querySelector('input[type=checkbox]'); cb.click(); });
  await wait(300);
  D = await dlg();
  check(D.rows.find((r) => r.what === 'Volume dampers')?.on === false, 'Volume dampers unticked');
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'READ SPEC'); const tr = [...m.querySelectorAll('tr.sr-row')].find((x) => x.querySelector('.sr-what')?.textContent === 'Supply downstream of the VAV boxes'); const s = tr.querySelector('select'); s.value = 'sys:SA'; s.dispatchEvent(new Event('change')); });
  await wait(300);
  D = await dlg();
  const upAfter = D.after.find((r) => r[0] === 'SUPPLY UPSTREAM OF VAV BOXES'), downAfter = D.after.find((r) => r[0] === 'SUPPLY DOWNSTREAM OF VAV BOXES');
  check(D.rows.find((r) => r.what === 'Supply downstream of the VAV boxes')?.to === 'sys:SA' && upAfter?.[1] === '3" W.C.' && downAfter?.[1] === '1" W.C.', `sent to every supply row: the upstream row keeps its own finding's class, a row's own over every row (${upAfter?.[1]}, ${downAfter?.[1]})`);
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'READ SPEC'); const tr = [...m.querySelectorAll('tr.sr-row')].find((x) => x.querySelector('.sr-what')?.textContent === 'Supply downstream of the VAV boxes'); const s = tr.querySelector('select'); s.value = 'row:SUPPLY DOWNSTREAM OF VAV BOXES'; s.dispatchEvent(new Event('change')); });
  await wait(300);
  await ws(() => { const ta = document.querySelector('.sr-note textarea'); ta.value = 'LEAKAGE TEST PER SPEC 23 31 13. SEE SPEC FOR WHAT IS TESTED.'; ta.dispatchEvent(new Event('input')); ta.dispatchEvent(new Event('change')); });
  await wait(300);
  D = await dlg();
  check(D.note === 'LEAKAGE TEST PER SPEC 23 31 13. SEE SPEC FOR WHAT IS TESTED.', 'the note typed stays');
  if (process.env.E2E_THEME === 'light') await h.shot('flow93-read-light');

  // ── Accept ──
  const s0 = await steps();
  check(await press('Accept'), 'Accept');
  await page.waitForFunction(() => ![...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'READ SPEC'), null, { timeout: 15000 });
  await settle();
  const s1 = await steps();
  check(s1 === s0 + 1 && (await lastStep()) === 'Accept from Made-up Spec.pdf', `one undo step (${s1 - s0}: ${await lastStep()})`);
  let J = await job();
  const sd = J.spec?.duct;
  check(sd?.file === 'Made-up Spec.pdf' && sd.gauge === '26' && sd.flexFt === 5 && !sd.dampers, `the job's standards: the lightest gauge, the flex, no damper rule (${JSON.stringify({ g: sd?.gauge, f: sd?.flexFt, d: sd?.dampers })})`);
  check(sd?.rows?.['SUPPLY UPSTREAM OF VAV BOXES']?.test === '3" W.C.' && sd.from?.['row:SUPPLY UPSTREAM OF VAV BOXES:pressure']?.label === '23 31 13 - 1', 'each value kept with where it came from');
  const ct1 = await ws(() => window.jdcad.drawingWs.sheet.tables.find((t) => t.kind === 'construction'));
  const r1 = ct1.rows.find((r) => r.system === 'SUPPLY UPSTREAM OF VAV BOXES');
  check(r1 && [r1.pressure, r1.seal, r1.rect, r1.round, r1.oval, r1.test].join('|') === '3" W.C.|A|6|3|3|3" W.C.', `the sheet's construction table filled (${JSON.stringify(r1)})`);
  check(ct1.note === 'LEAKAGE TEST PER SPEC 23 31 13. SEE SPEC FOR WHAT IS TESTED.', 'with the note typed');
  // a new construction table comes filled
  await call('drawing_sheet', { action: 'delete', ids: [ct1.id] });
  await settle();
  const again = await call('drawing_sheet', { action: 'table', kind: 'construction' });
  await settle();
  const ct2 = await ws(() => window.jdcad.drawingWs.sheet.tables.find((t) => t.kind === 'construction'));
  check(again.ok && ct2?.rows.find((r) => r.system === 'SUPPLY DOWNSTREAM OF VAV BOXES')?.rect === '12' && ct2.note === ct1.note, `a new construction table comes filled from the job (${again.result?.note?.slice(0, 60)}…)`);

  // ── read again: so already ──
  await openSpec();
  D = await dlg();
  const ticked = D.rows.filter((r) => r.on);
  check(ticked.length === 1 && ticked[0].what === 'Volume dampers', `read again: only what was not taken is ticked (${ticked.map((r) => r.what).join(', ')})`);
  check(D.rows.filter((r) => /has this already/.test(r.note)).length >= 4, 'the rest: the job has them already');
  // The Job's Values: what the job holds, with the page each came from
  await ws(() => [...document.querySelectorAll('.sr-file .btn')].find((b) => b.textContent === "The Job's Values")?.click());
  await wait(300);
  const jv = await ws(() => [...document.querySelectorAll('.sr-list tr')].slice(1).map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent)));
  check(jv.some((r) => r[0] === 'LONGEST FLEX' && r[1] === "5'-0\"" && /^p\. 4/.test(r[2])) && jv.some((r) => r[0] === 'SUPPLY UPSTREAM OF VAV BOXES') && (await ws(() => !!document.querySelector('.sr-list .btn') && /Clear Them/.test(document.querySelector('.sr-list').textContent))), `The Job's Values lists what the job holds, with pages, and Clear Them (${jv.length} rows)`);
  check((await dlg()).accept?.disabled, 'Accept waits while the job\'s values show');
  await ws(() => [...document.querySelectorAll('.sr-file .btn')].find((b) => /^Back to /.test(b.textContent))?.click());
  await wait(300);
  check((await dlg()).rows.length >= 10, 'Back to the spec: its findings again');
  await press('Close'); await wait(300);
  // the window without a spec shows what the job holds (the last read stays for this session)
  check(await ws(() => !!window.jdcad._specRead), 'the spec read stays for this session');

  // ── the Shop Drawing Check reads the spec's rules ──
  await openSpec();
  await press('Accept');
  await page.waitForFunction(() => ![...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'READ SPEC'), null, { timeout: 15000 });
  await settle();
  J = await job();
  check(J.spec?.duct?.dampers?.branches === true, 'the damper rule accepted too');
  await run('dw.check');
  await page.waitForFunction(() => window.jdcad.drawingWs.check.ran && !window.jdcad.drawingWs.check.busy, null, { timeout: 30000 });
  await settle();
  const probs = await ws(() => window.jdcad.drawingWs.check.problems.map((p) => ({ key: p.key, text: p.text, sub: p.sub, fix: p.fix })));
  const br = probs.filter((p) => p.key.startsWith('vdb:'));
  check(br.length >= 1 && br.every((p) => /^Branch with no damper: /.test(p.text) && p.fix?.do === 'branchDamper'), `a branch with no damper, with its fix (${br.map((p) => p.text).join(', ')})`);
  const vd = probs.filter((p) => p.key.startsWith('vd:'));
  check(vd.length === 0 || vd.every((p) => /^The spec calls for a volume damper in every runout/.test(p.sub)), `the runouts: the spec's words (${vd.length})`);
  const g = probs.filter((p) => p.key.startsWith('gauge:') && p.key !== 'gauge:none');
  check(g.every((p) => /lighter than the spec|under the/.test(p.text)), `gauges read against the spec's lightest (${g.length}: ${g.slice(0, 2).map((p) => p.text).join(', ')})`);
  if (br[0]) {
    const before = (J.runs.find((r) => r.id === br[0].fix.run)?.acc || []).length;
    await ws((k) => { const w = window.jdcad.drawingWs; const q = w.check.problems.find((p) => p.key === k); return w.check.fix(q); }, br[0].key);
    await settle();
    await page.waitForFunction(() => !window.jdcad.drawingWs.check.busy, null, { timeout: 30000 });
    J = await job();
    const after = (J.runs.find((r) => r.id === br[0].fix.run)?.acc || []).length;
    check(after === before + 1 && (await lastStep()) === `Volume damper on ${br[0].fix.run}`, `Add a Volume Damper puts one in the branch (${before} → ${after}, ${await lastStep()})`);
  }

  // ── Undo takes Accept back ──
  await ws(() => window.jdcad.drawingWs.check.hide());
  const back = async () => { await call('undo'); await wait(500); };
  while ((await lastStep()) !== 'Accept from Made-up Spec.pdf' && (await steps()) > 0) await back();
  await back();
  await settle();
  J = await job();
  check(J.spec?.duct?.dampers === undefined && J.spec?.duct?.flexFt === 5, `Undo takes back an Accept (the damper rule gone, the first Accept's flex kept: ${JSON.stringify(J.spec?.duct?.dampers)})`);

  // ── TAKEOFF's Read Spec… opens the same window ──
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(600);
  await run('takeoff.readSpec');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'READ SPEC'), null, { timeout: 10000 });
  await wait(600);
  D = await dlg();
  check(D && D.rows.length >= 10, `TAKEOFF > SETTINGS > STANDARDS > Read Spec… shows the spec read (${D?.rows.length} findings)`);
  await press('Close'); await wait(300);

  // ── a scanned spec: its page read by OCR, what it gives marked to check ──
  const SCAN = fs.readFileSync(new URL('../test/fixtures/spec/b-scan.pdf', import.meta.url));
  await openSpec(SCAN, 'Scanned Spec.pdf');
  D = await dlg();
  const warnTxt = await ws(() => document.querySelector('.sr-warn')?.textContent || '');
  check(/Scanned Spec\.pdf/.test(D.file) && /Page 1 had no text \(a scan\) and was read by OCR/.test(warnTxt), `a scan: read by OCR, and said so (${warnTxt.slice(0, 80)})`);
  const upScan = D.rows.find((r) => r.what === 'Supply upstream of the VAV boxes');
  check(/^2" W\.C\./.test(upScan?.val || '') && /Read by OCR/.test(upScan?.note || ''), `its findings, each marked to check against the page (${upScan?.val}: ${upScan?.note})`);
  check(D.rows.filter((r) => /^(Supply|Return|Exhaust|Transfer)/.test(r.what)).length >= 5, `the class list read (${D.rows.map((r) => r.what).join(', ')})`);
  if (process.env.E2E_THEME !== 'light') await h.shot('flow93-scan');
  await press('Close'); await wait(300);

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow93 threw: ${e.stack || e}`);
}
await h.close();
