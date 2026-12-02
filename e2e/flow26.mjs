// TAKEOFF workspace (0.14.1): Open Sheet on a drawing set of several pages — the pages as pictures to pick from.
//   - a set opened with no takeoff: every page shown, nothing picked, Open off until a page is picked (it was the
//     cover sheet, page 1, before)
//   - a pick opens that page; the design keeps which page of how many
//   - a takeoff that was read from another page of the same set says so (the browser cannot read the set again; the
//     desktop app turns the sheet to that page: e2e/electron-takeoff.mjs)
//   - with the takeoff open, its own page is picked and in sight, captioned with its sheet name; a double-click opens
//   - Cancel changes nothing; a one-page PDF has no pictures to pick from
//   - the pictures are drawn as they come into sight, not all at once (a long set: the ones far down wait until
//     scrolled to)
//   - a short window: the pictures give way, the rows never run into each other
//   - no console errors
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { launch } from './harness.mjs';

const require = createRequire(import.meta.url);
const { PDFDocument, rgb, StandardFonts } = require('@cantoo/pdf-lib');
const SAMPLE = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-flow26-'));

/** A drawing set: a cover, a schedule sheet, the plan (the sample's duct at 1/8" = 1'-0", plan 0,0 at 72,72), and as many more blank sheets as asked. */
async function makeSet(file, { extra = 0 } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const sheet = (title, num) => {
    const pg = doc.addPage([2592, 1728]);
    pg.drawRectangle({ x: 36, y: 36, width: 2520, height: 1656, borderColor: rgb(0, 0, 0), borderWidth: 2 });
    pg.drawText(title, { x: 2000, y: 100, size: 18, font });
    pg.drawText(num, { x: 2380, y: 60, size: 36, font });
    return pg;
  };
  const cover = sheet('COVER SHEET', 'M-000');
  cover.drawText('SAMPLE BUILDING', { x: 600, y: 900, size: 96, font });
  sheet('SCHEDULES', 'M-601').drawText('VAV SCHEDULE', { x: 300, y: 1400, size: 36, font });
  const plan = sheet('FIRST FLOOR HVAC PLAN', 'M-101');
  const P = ([x, y]) => [72 + x * 9, 72 + y * 9];
  for (const r of SAMPLE.runs) for (let i = 0; i < r.pts.length - 1; i++) {
    const a = P(r.pts[i]), b = P(r.pts[i + 1]);
    plan.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: 6, color: rgb(0.1, 0.1, 0.1) });
  }
  for (let i = 0; i < extra; i++) sheet(`SHEET ${i + 4}`, `M-${i + 4}0${i % 10}`);
  fs.writeFileSync(file, await doc.save());
  return file;
}

const SET = await makeSet(path.join(work, 'Sample Set.pdf'), { extra: 33 });   // 36 pages
const ONE = path.join(work, 'M-101 alone.pdf');
{
  const src = await PDFDocument.load(fs.readFileSync(SET));
  const one = await PDFDocument.create();
  const [p] = await one.copyPages(src, [2]);
  one.addPage(p);
  fs.writeFileSync(ONE, await one.save());
}

const h = await launch();
const { page, check } = h;
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const dialogState = () => ws(() => ({
  open: !!document.querySelector('.modal .tk-dlg'),
  cards: document.querySelectorAll('.tk-pages .tk-page').length,
  picked: [...document.querySelectorAll('.tk-page.picked')].map((e) => +e.dataset.page),
  caption: document.querySelector('.tk-page.picked .tk-page-cap')?.textContent || null,
  openOff: document.querySelector('.modal-foot .btn.primary')?.disabled ?? null,
  drawn: [...document.querySelectorAll('.tk-page[data-drawn]')].map((e) => +e.dataset.page),
}));
/** SHEETS > Open Sheet… and the file picked in the chooser; resolves when the OPEN SHEET window is up. */
const openSheetDialog = async (file) => {
  const fc = page.waitForEvent('filechooser', { timeout: 10000 });
  await ws(() => { window.jdcad.runCommand('takeoff.openSheet'); });
  await (await fc).setFiles(file);
  await page.waitForSelector('.modal .tk-dlg', { timeout: 30000 });
  await wait(300);
};
const clickButton = (label) => ws((l) => [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent === l).click(), label);
const sheetNow = () => ws(() => { const s = window.jdcad.doc.data.takeoff?.sheet; return s ? { name: s.name, page: s.srcPage, count: s.srcCount, o: s.originPt.map((v) => Math.round(v * 100) / 100) } : null; });
const undoLen = () => ws(() => window.jdcad.doc.history.undoStack.length);

try {
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(400);

  // ---------------------------------------------------------------- a set with no takeoff open
  await openSheetDialog(SET);
  let d = await dialogState();
  check(d.cards === 36, `the set's 36 pages are shown (${d.cards})`);
  check(d.picked.length === 0 && d.openOff === true, `nothing picked, Open off until a page is picked (${JSON.stringify(d.picked)}, off ${d.openOff})`);
  // the pictures in sight (and a margin ahead) are drawn, from the top; then nothing more until the grid scrolls
  await page.waitForFunction(() => document.querySelectorAll('.tk-page[data-drawn]').length >= 3, null, { timeout: 30000 });
  for (let last = -1, n = 0; n !== last;) { last = n; await wait(1500); n = (await dialogState()).drawn.length; }
  d = await dialogState();
  check(d.drawn.includes(1) && d.drawn.length < 36 && !d.drawn.includes(36), `the pages in sight are drawn, the rest wait (${d.drawn.length} of 36 drawn)`);
  await ws(() => { const g = document.querySelector('.tk-pages'); g.scrollTop = g.scrollHeight; });
  await page.waitForFunction(() => !!document.querySelector('.tk-page[data-page="36"][data-drawn]'), null, { timeout: 30000 }).catch(() => {});
  check((await dialogState()).drawn.includes(36), 'scrolled to the end, the last pages are drawn as they come into sight');
  const u0 = await undoLen();
  await clickButton('Cancel');
  await wait(300);
  check(!(await dialogState()).open && (await sheetNow()) === null && (await undoLen()) === u0, 'Cancel: no sheet, no Undo step');

  await openSheetDialog(SET);
  await ws(() => document.querySelector('.tk-page[data-page="2"]').click());
  d = await dialogState();
  check(d.picked.join() === '2' && d.openOff === false, `a click picks page 2 and Open comes on (${d.picked}, off ${d.openOff})`);
  // the top of the fourth row shows under three whole rows; a card picked there scrolls whole into sight
  const inGrid = (n) => ws((k) => { const c = document.querySelector(`.tk-page[data-page="${k}"]`).getBoundingClientRect(), g = document.querySelector('.tk-pages').getBoundingClientRect(); return { whole: c.top >= g.top - 1 && c.bottom <= g.bottom + 1, shows: c.top < g.bottom - 10 }; }, n);
  const r10 = await inGrid(10);
  check(r10.shows && !r10.whole && (await inGrid(9)).whole, `three rows whole, the next one showing its top (${JSON.stringify(r10)})`);
  await ws(() => document.querySelector('.tk-page[data-page="10"]').click());
  await wait(200);
  check((await inGrid(10)).whole && (await dialogState()).picked.join() === '10', 'a click on it picks it and brings it whole into sight');
  await ws(() => document.querySelector('.tk-page[data-page="2"]').click());
  await wait(200);
  await clickButton('Open');
  await page.waitForFunction(() => window.jdcad.takeoffWs.sheetDrawn, null, { timeout: 30000 });
  let s = await sheetNow();
  check(s?.page === 2 && s.count === 36 && s.name === 'Sample Set p2', `page 2 of the 36 is under the takeoff (${JSON.stringify(s)})`);

  // ---------------------------------------------------------------- a takeoff read from page 3 of that set
  // (its file with a folder in front: the set is told by its file name)
  const job = { ...SAMPLE, sheet: { ...SAMPLE.sheet, file: 'Drawings/Sample Set.pdf', page: 3 } };
  await ws(async (o) => { await window.jdcad.takeoffWs.openTakeoff(o, { name: 'sample.json', play: false }); }, job);
  await wait(400);
  check(await ws(() => window.jdcad.takeoffWs.sheetNote === 'other-page'), 'the takeoff sees it was read from another page of this set');
  check((await texts('.toast')).some((t) => /read from page 3 of Sample Set\.pdf \(M-101\); the sheet under it is page 2\. SHEETS > Open Sheet and pick page 3/.test(t)), 'and says which page to open (in the browser it cannot read the set again)');

  // ---------------------------------------------------------------- with the takeoff open: its page picked
  await openSheetDialog(SET);
  d = await dialogState();
  check(d.picked.join() === '3' && d.caption === 'Page 3 · M-101' && d.openOff === false, `the takeoff's page 3 is picked, captioned with its sheet name (${d.picked}, ${d.caption})`);
  check(await ws(() => { const c = document.querySelector('.tk-page.picked').getBoundingClientRect(), g = document.querySelector('.tk-pages').getBoundingClientRect(); return c.top >= g.top - 1 && c.bottom <= g.bottom + 1; }), 'and in sight');
  await page.waitForFunction(() => !!document.querySelector('.tk-page.picked[data-drawn]'), null, { timeout: 30000 });
  check(true, 'its picture is drawn first');
  // a short window: the pictures give way (and scroll), the rows below stay clear of them
  await page.setViewportSize({ width: 1024, height: 460 });
  await wait(400);
  const rows = await ws(() => [...document.querySelectorAll('.tk-dlg > *')].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; }));
  const gridH = await ws(() => document.querySelector('.tk-pages').getBoundingClientRect().height);
  check(rows.every((r, i) => !i || r[0] >= rows[i - 1][1]) && gridH < 360 && gridH >= 60, `a short window: the pictures give way (${Math.round(gridH)}px), no row runs into the next (${JSON.stringify(rows)})`);
  await page.setViewportSize({ width: 1600, height: 960 });
  await wait(400);
  await ws(() => document.querySelector('.tk-page.picked').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  await page.waitForFunction(() => window.jdcad.doc.data.takeoff?.sheet?.srcPage === 3 && window.jdcad.takeoffWs.sheetDrawn, null, { timeout: 30000 });
  await wait(300);
  s = await sheetNow();
  check(!(await dialogState()).open && s.name === 'M-101' && s.o.join() === '72,72', `a double-click opens it: M-101 at the takeoff's place (${JSON.stringify(s)})`);

  // ---------------------------------------------------------------- a one-page PDF
  await openSheetDialog(ONE);
  d = await dialogState();
  check(d.cards === 0 && d.openOff === false, 'a one-page PDF: no pictures to pick from, Open on');
  await clickButton('Open');
  await page.waitForFunction(() => window.jdcad.doc.data.takeoff?.sheet?.srcCount === 1 && window.jdcad.takeoffWs.sheetDrawn, null, { timeout: 30000 });
  s = await sheetNow();
  check(s.count === 1 && s.name === 'M-101' && s.o.join() === '72,72', `its one page is the takeoff's sheet, at its place (${JSON.stringify(s)})`);

  // ---------------------------------------------------------------- the light theme
  await h.shot('flow26-open-sheet');
  check(!h.logs.length, `no console errors${h.logs.length ? `: ${h.logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack || e}`);
  process.exitCode = 1;
} finally {
  await h.close();
  fs.rmSync(work, { recursive: true, force: true });
}
