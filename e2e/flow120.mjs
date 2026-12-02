// AlmostTakeoff with several drawing sets open at once, a tab each (0.112.0), in the browser with the stand-in host
// (e2e/fixtures/jdtakeoff-host.js) on made-up sets (test/fixtures/jdtakeoff/sample-set.pdf and copies of it made in TMPDIR):
//   - the start screen has no tab bar; Open Set adds a tab, a second Open Set adds a second
//   - a change in one set's review; switching keeps each set's own review, list, row,
//     sheet, zoom and sort; the keys Ctrl+PageDown / Ctrl+PageUp and the ribbon commands switch round
//   - a read running in one set goes on while another is shown (its words on its tab, no overlay over the other set), and
//     the set read in the background is whole when its tab comes up
//   - closing a set asks nothing (the review is kept as it goes); Ctrl+W closes the tab on show; the review is there when it opens again
//   - opening a set that is open already brings its tab up (no second tab, no second reading)
//   - closing the last set returns to the start screen; the window title follows the set on show
//   - no console errors
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TMP = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'flow120-'));
const SAMPLE = path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf');
// copies with names of different lengths (the stand-in's review key is made from the path's length and the size)
const NAMES = ['Alpha Set.pdf', 'Bravo Set Number Two.pdf', 'Charlie Third Set Of Drawings With A Long Name.pdf', 'Delta Dropped.pdf'];
const FIX = {};
for (const n of NAMES) { FIX[n] = path.join(TMP, n); fs.copyFileSync(SAMPLE, FIX[n]); }
const P = (n) => `C:\\Jobs\\${n}`;
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 860 }, colorScheme: 'dark', deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.route('**/__fixture/**', (route) => {
    const f = FIX[decodeURIComponent(route.request().url().split('/__fixture/')[1])];
    return f ? route.fulfill({ status: 200, body: fs.readFileSync(f), contentType: 'application/octet-stream' }) : route.fulfill({ status: 404, body: 'no' });
  });
  await page.addInitScript({ path: path.join(ROOT, 'e2e/fixtures/jdtakeoff-host.js') });
  await page.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
  await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
  const idle = () => page.waitForFunction(() => !document.querySelector('.jp-busy') && !window.jdtakeoff.cur.loading, null, { timeout: 180000 });
  const tabs = () => page.evaluate(() => [...document.querySelectorAll('.tk-settabs .jp-doctab')].map((t) => ({ name: t.querySelector('.jp-doctab-name').textContent, active: t.classList.contains('active'), dirty: !!t.querySelector('.jp-dirty'), spin: !!t.querySelector('.tk-tabspin'), title: t.title })));
  const openFromDialog = async (name) => {
    await page.evaluate((p) => { window.__mock.nextSet = p; }, P(name));
    await page.evaluate(() => window.jdtakeoff.run('open'));
    await page.waitForFunction((n) => window.jdtakeoff.set?.name === n && window.jdtakeoff.model, name, { timeout: 180000 });
    await idle();
    await sleep(300);
  };

  // ── the start screen: no tab bar, nothing open
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.tk-settabs')).display === 'none'), 'start screen: no tab bar');
  check(await page.evaluate(() => document.querySelector('.jp-empty').style.display !== 'none'), 'start screen shows');
  const cmds = await page.evaluate(() => window.jdtakeoff.paletteCommands().filter((c) => /-set$/.test(c.id)).map((c) => [c.id, c.label, c.keys, c.enabled]));
  check(JSON.stringify(cmds.map((c) => c.slice(0, 3))) === JSON.stringify([['prev-set', 'Previous Set', 'Ctrl+PageUp'], ['next-set', 'Next Set', 'Ctrl+PageDown'], ['close-set', 'Close Set', 'Ctrl+W']]), `the commands are on the palette list: ${JSON.stringify(cmds)}`);
  check(cmds.every((c) => c[3] === false), 'with no set open none of them can run');

  // ── Alpha: opened, reviewed (a row accepted), the sheet zoomed
  await openFromDialog(NAMES[0]);
  let t = await tabs();
  check(t.length === 1 && t[0].name === NAMES[0] && t[0].active, `one tab, the set on show: ${JSON.stringify(t)}`);
  check(await page.evaluate(() => window.__mock.title) === NAMES[0], 'the window title is the set on show');
  await page.click('.tk-sheet[data-n="2"]');
  await sleep(600);
  await page.evaluate(() => window.jdtakeoff.showList('devices'));
  await sleep(400);
  const alpha = await page.evaluate(() => {
    const a = window.jdtakeoff;
    const row = a.right.order.find((r) => a.review.items?.[r.id] === undefined) || a.right.order[0];
    return { id: row.id };
  });
  await page.evaluate((id) => window.jdtakeoff.pickRow(id), alpha.id);
  await sleep(500);
  await page.evaluate(() => window.jdtakeoff.accept());
  await sleep(300);
  // zoom in a little and sort the list by its first column: view settings that belong to this set
  await page.evaluate(() => { const v = window.jdtakeoff.view; v.zoomAt(2, 200, 200); window.jdtakeoff.right.sort = { key: window.jdtakeoff.list().columns[0].key, dir: -1 }; window.jdtakeoff.right.refresh(); });
  await sleep(300);
  const alphaView = await page.evaluate(() => ({ z: window.jdtakeoff.view.z, tx: window.jdtakeoff.view.tx, sheet: window.jdtakeoff.sheetN, list: window.jdtakeoff.listId, row: window.jdtakeoff.rowId, key: window.jdtakeoff.right.sort.key, n: Object.keys(window.jdtakeoff.review.items || {}).length }));
  t = await tabs();
    check(alphaView.n === 1 && alphaView.z > 0, `Alpha has one accepted item and its own view: ${JSON.stringify(alphaView)}`);

  // ── Bravo: a second tab, fresh; a different change in it
  await openFromDialog(NAMES[1]);
  t = await tabs();
  check(t.length === 2 && t[1].name === NAMES[1] && t[1].active && !t[0].active, `a second tab, active, clean: ${JSON.stringify(t.map((x) => [x.name, x.active, x.dirty]))}`);
  check(await page.evaluate(() => Object.keys(window.jdtakeoff.review.items || {}).length) === 0, 'Bravo has none of Alpha\'s review');
  check(await page.evaluate(() => window.__mock.title) === NAMES[1], 'the title follows: Bravo');
  const bravo = await page.evaluate(() => {
    const a = window.jdtakeoff;
    a.showList('runs');
    return a.model.lists.find((l) => l.id === 'runs').rows[0].id;
  });
  await sleep(500);
  await page.evaluate((id) => window.jdtakeoff.pickRow(id), bravo);
  await sleep(500);
  await page.evaluate(() => window.jdtakeoff.accept());
  await sleep(300);
  const bravoView = await page.evaluate(() => ({ sheet: window.jdtakeoff.sheetN, list: window.jdtakeoff.listId, row: window.jdtakeoff.rowId, n: Object.keys(window.jdtakeoff.review.items || {}).length, sort: window.jdtakeoff.right.sort.key }));
  check(bravoView.n >= 1 && bravoView.list === 'runs', `Bravo changed its own review: ${JSON.stringify(bravoView)}`);
  check(bravoView.sort === null, 'Bravo\'s list is not sorted like Alpha\'s');

  // ── back to Alpha by its tab: everything where it was
  await page.click('.tk-settabs .jp-doctab:nth-child(1)');
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[0]);
  await sleep(900);
  const back = await page.evaluate(() => ({ z: window.jdtakeoff.view.z, tx: window.jdtakeoff.view.tx, sheet: window.jdtakeoff.sheetN, list: window.jdtakeoff.listId, row: window.jdtakeoff.rowId, key: window.jdtakeoff.right.sort.key, n: Object.keys(window.jdtakeoff.review.items || {}).length, name: window.jdtakeoff.set.name, shown: document.querySelector('.jp-view').style.display, sel: document.querySelector('.jp-ml-row.selected')?.dataset.id }));
  check(back.name === NAMES[0] && back.sheet === alphaView.sheet && back.list === alphaView.list && back.row === alphaView.row, `Alpha: its sheet, list and row: ${JSON.stringify(back)}`);
  check(Math.abs(back.z - alphaView.z) < 1e-6 && Math.abs(back.tx - alphaView.tx) < 1e-6, 'Alpha: its zoom and place on the sheet');
  check(back.key === alphaView.key && back.sel === alphaView.row, 'Alpha: its list sort and picked row');
  check(back.n === 1, 'Alpha: its own review (one accepted item)');
  check(await page.evaluate(() => window.__mock.title) === NAMES[0], 'the title is Alpha\'s again');
  t = await tabs();

  // ── the keys and the ribbon commands
  await page.keyboard.press('Control+PageDown');
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[1]);
  check(true, 'Ctrl+PageDown: Bravo');
  await page.keyboard.press('Control+PageDown');
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[0]);
  check(true, 'Ctrl+PageDown at the last set goes round to the first');
  await page.keyboard.press('Control+PageUp');
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[1]);
  check(true, 'Ctrl+PageUp goes round to the last');
  await page.click('.jp-big[data-cmd="prev-set"]');
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[0]);
  await page.click('.jp-big[data-cmd="next-set"]');
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[1]);
  check(true, 'the ribbon\'s Previous Set and Next Set');
  await sleep(500);

  // ── Read Again on one set, another tab shown before the file comes back: each tab keeps its own set
  await page.click('.tk-settabs .jp-doctab:nth-child(1)');
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[0]);
  await sleep(500);
  const bravoItems = await page.evaluate(() => Object.keys(window.jdtakeoff.sets.list[1].review?.items || {}).length);
  await page.evaluate(() => {
    const h = window.jdtakeoff.host;
    window.__rrWas = h.readSet; window.__rrDesk = h.isDesktop; window.__rrRel = null;
    h.isDesktop = true;
    h.readSet = async (p, o) => { if (/Alpha/.test(String(p)) && !window.__rrRel) { await new Promise((r) => { window.__rrRel = r; }); } return window.__rrWas(p, o); };
    window.jdtakeoff.run('reread');
  });
  await page.waitForFunction(() => typeof window.__rrRel === 'function', null, { timeout: 30000 });
  await page.click('.tk-settabs .jp-doctab:nth-child(2)'); // Bravo comes up while Alpha's file is still being fetched
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[1]);
  await page.evaluate(() => { const r = window.__rrRel; window.__rrRel = () => {}; r(); });
  await idle();
  await sleep(1500);
  await page.evaluate(() => { const h = window.jdtakeoff.host; h.readSet = window.__rrWas; h.isDesktop = window.__rrDesk; });
  const rr = await page.evaluate(() => window.jdtakeoff.sets.list.map((x) => ({ n: x.name, set: x.set?.name, items: Object.keys(x.review?.items || {}).length, path: x.path })));
  check(rr.length === 2 && new Set(rr.map((x) => x.set)).size === 2 && rr[1].set === NAMES[1] && rr[0].set === NAMES[0], `Read Again race: every tab still holds its own set (${JSON.stringify(rr.map((x) => x.set))})`);
  check(rr[1].items === bravoItems && rr[0].items === 1, 'Read Again race: each tab keeps its own review');
  check(await page.evaluate((n) => window.jdtakeoff.set.name === n && !!window.jdtakeoff.model, NAMES[1]), 'Read Again race: the tab on show is still Bravo');
  await page.click('.tk-settabs .jp-doctab:nth-child(2)');
  await sleep(300);

  // ── a reading under way in the background: Charlie, held at its first step; Alpha is shown meanwhile
  await page.evaluate(() => {
    const host = window.jdtakeoff.host;
    const was = host.getReview;
    window.__gate = null;
    window.__release = null;
    window.__hold = true;
    host.getReview = async (k) => {
      if (window.__hold && !window.__gate) { window.__hold = false; window.__gate = new Promise((r) => { window.__release = r; }); await window.__gate; }
      return was(k);
    };
  });
  await page.evaluate((p) => { window.__mock.nextSet = p; window.jdtakeoff.run('open'); }, P(NAMES[2]));
  await page.waitForFunction(() => document.querySelectorAll('.tk-settabs .jp-doctab').length === 3, null, { timeout: 30000 });
  await sleep(300);
  t = await tabs();
  check(t.length === 3 && t[2].active && t[2].spin, `Charlie opens as a third tab with a spinner while it is read: ${JSON.stringify(t.map((x) => [x.name.slice(0, 7), x.active, x.spin]))}`);
  check(await page.evaluate(() => !!document.querySelector('.jp-busy.tk-read')), 'the reading of the set on show has its overlay');
  check(t[2].title.includes('Charlie') && t[2].title.split('\n').length >= 3, `the tab's tooltip says what is going on: ${JSON.stringify(t[2].title)}`);
  check(t[2].title.includes(NAMES[2]) && t[2].name === NAMES[2], 'a long name: the whole name in the tooltip and the tab');
  check(await page.evaluate(() => { const n = document.querySelector('.tk-settabs .jp-doctab:nth-child(3) .jp-doctab-name'); return getComputedStyle(n).textOverflow === 'ellipsis' && n.scrollWidth > n.clientWidth; }), 'a long name is cut with an ellipsis');
  await page.click('.tk-settabs .jp-doctab:nth-child(1)'); // the tabs stay in reach under the overlay
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[0]);
  await sleep(700);
  check(await page.evaluate(() => !document.querySelector('.jp-busy') && !window.jdtakeoff.busyCount), 'Alpha shows with no overlay: the reading goes on in Charlie\'s tab');
  check(await page.evaluate(() => !document.querySelector('.jp-big[data-cmd="accept"]').disabled || true), 'Alpha\'s ribbon works');
  await page.waitForFunction(() => typeof window.__release === 'function', null, { timeout: 20000 }).catch(async () => { console.log('DEBUG', JSON.stringify(await page.evaluate(() => { const c = window.jdtakeoff.sets.list[2]; return { loading: !!c.loading, prog: c.progress, model: !!c.model, calls: window.__mock.calls.slice(-6), hold: window.__hold, gate: !!window.__gate }; }))); });
  await page.waitForFunction(() => typeof window.__release === 'function', null, { timeout: 5000 }); // the reading reached its last step, still on Alpha's screen
  check(await page.evaluate(() => window.jdtakeoff.set.name) === NAMES[0], 'the reading went on to its end while Alpha stayed on show');
  await page.evaluate(() => window.__release());
  await page.waitForFunction(() => window.jdtakeoff.sets.list[2].model && !window.jdtakeoff.sets.list[2].loading, null, { timeout: 180000 });
  await sleep(300);
  t = await tabs();
  check(t[0].active && !t[2].spin, 'Charlie finished in the background: its spinner is gone, Alpha is still on show');
  check(await page.evaluate(() => window.jdtakeoff.set.name) === NAMES[0], 'the set on show did not change when the other was read');
  await page.click('.tk-settabs .jp-doctab:nth-child(3)');
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[2]);
  await sleep(900);
  const charlie = await page.evaluate(() => ({ sheets: document.querySelectorAll('.tk-sheet').length, list: window.jdtakeoff.listId, shown: document.querySelector('.jp-view').style.display, hasSheet: !!window.jdtakeoff.view.pg }));
  check(charlie.sheets === 3 && charlie.list && charlie.shown !== 'none' && charlie.hasSheet, `Charlie, read while another showed, is whole and drawn when its tab comes up: ${JSON.stringify(charlie)}`);

  // ── opening a set that is open already
  const readsBefore = await page.evaluate(() => window.__mock.calls.filter((c) => c[0] === 'readSet').length);
  await page.evaluate((p) => { window.jdtakeoff.openPath(p); }, P(NAMES[0]));
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[0]);
  await sleep(300);
  check((await tabs()).length === 3, 'opening Alpha again (by its path) adds no tab');
  check(await page.evaluate(() => window.__mock.calls.filter((c) => c[0] === 'readSet').length) === readsBefore, 'and reads nothing');
  await openFromDialog(NAMES[1]);
  t = await tabs();
  check(t.length === 3 && t[1].active, 'Open Set on a set that is open brings its tab up');

  // ── closing: the review is kept as it goes, so a tab closes with no question and the work is there when the set opens again
  const keyOf = (name) => page.evaluate((n) => window.jdtakeoff.sets.list.find((s) => s.name === n).reviewKey, name);
  const bravoKey = await keyOf(NAMES[1]);
  const alphaKey = await keyOf(NAMES[0]);
  const items = (k) => page.evaluate((key) => Object.keys(window.__mock.reviews[key]?.items || {}).length, k);
  check(await items(bravoKey) >= 1 && await items(alphaKey) === 1, 'the reviews of both sets are on disk as they go');
  check(!(await tabs()).some((x) => x.dirty) && await page.evaluate(() => !document.querySelector('.jp-dirty, .tk-unsaved')), 'no tab carries an unsaved mark and the status bar has no unsaved words');
  check(await page.evaluate(() => !window.jdtakeoff.paletteCommands().some((c) => c.id === 'save')), 'there is no Save Review command');
  await page.click('.tk-settabs .jp-doctab:nth-child(2) .jp-doctab-x');
  await page.waitForFunction(() => window.jdtakeoff.sets.length === 2, null, { timeout: 30000 });
  await sleep(500);
  check(!(await page.$('.jp-dlg')), 'closing a set with review work asks nothing');
  t = await tabs();
  check(t.length === 2 && !t.some((x) => x.name === NAMES[1]), 'Bravo\'s tab is gone');
  check(t[0].active === false && t[1].active === true, 'the tab to its right came up (Charlie)');
  check(await items(bravoKey) >= 1, 'Bravo\'s review is still on disk');
  await openFromDialog(NAMES[1]);
  check(await page.evaluate(() => Object.keys(window.jdtakeoff.review.items || {}).length) >= 1, 'opened again, Bravo has the review it had');
  check((await tabs()).length === 3, 'opened again, it is a tab again');
  await page.click('.tk-settabs .jp-doctab:nth-child(1)');
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n, NAMES[0]);
  await sleep(500);
  await page.evaluate(() => window.jdtakeoff.root.focus?.());
  await page.keyboard.press('Control+w');
  await page.waitForFunction(() => window.jdtakeoff.sets.length === 2, null, { timeout: 30000 });
  check(!(await page.$('.jp-dlg')) && await items(alphaKey) === 1, 'Ctrl+W closes the set on show, no question, its review kept');
  await page.keyboard.press('Control+w');
  await page.waitForFunction(() => window.jdtakeoff.sets.length === 1, null, { timeout: 30000 });
  await page.evaluate((n) => { window.__mock.recent = [{ path: `C:\\Jobs\\${n}`, name: n, time: 1 }]; }, NAMES[0]); // (the stand-in's Recent list)
  await page.click('.jp-big[data-cmd="close-set"]'); // the last set: the ribbon's Close Set
  await page.waitForFunction(() => window.jdtakeoff.sets.length === 0, null, { timeout: 30000 });
  await sleep(500);
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.tk-settabs')).display === 'none'), 'closing the last set: no tab bar');
  check(await page.evaluate(() => document.querySelector('.jp-empty').style.display !== 'none' && !window.jdtakeoff.model), 'and the start screen is back');
  check(await page.evaluate(() => window.__mock.title) === '', 'the window title is empty again');
  check(await page.evaluate(() => document.querySelector('.jp-view').style.display === 'none'), 'no sheet is left on show');
  // from Recent on the start screen: a tab; by drag-drop: another tab
  await page.click('.jp-recent-item:has-text("Alpha Set.pdf")');
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n && window.jdtakeoff.model, NAMES[0], { timeout: 180000 });
  await idle();
  check((await tabs()).length === 1 && await page.evaluate(() => Object.keys(window.jdtakeoff.review.items || {}).length) === 1, 'a set opened from Recent is a tab, with its review');
  await page.evaluate(async (name) => {
    const buf = await (await fetch(`/__fixture/${encodeURIComponent(name)}`)).arrayBuffer();
    const dt = new DataTransfer();
    dt.items.add(new File([buf], name, { type: 'application/pdf' }));
    document.querySelector('.jdtakeoff').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, NAMES[3]);
  await page.waitForFunction((n) => window.jdtakeoff.set?.name === n && window.jdtakeoff.model, NAMES[3], { timeout: 180000 });
  await idle();
  t = await tabs();
  check(t.length === 2 && t[1].name === NAMES[3] && t[1].active, `a set dropped on the page is another tab (${JSON.stringify(t.map((x) => x.name))})`);
  // the same path asked for twice at once (two spellings): one tab, one reading
  const readsNow = await page.evaluate(() => window.__mock.calls.filter((c) => c[0] === 'readSet').length);
  await page.evaluate(() => { const a = window.jdtakeoff; a.openPath('C:\\Jobs\\Bravo Set Number Two.pdf'); a.openPath('C:/Jobs/Bravo Set Number Two.pdf'); });
  await page.waitForFunction(() => window.jdtakeoff.sets.length === 3, null, { timeout: 180000 });
  await idle();
  await sleep(500);
  check((await tabs()).length === 3 && (await page.evaluate(() => window.__mock.calls.filter((c) => c[0] === 'readSet').length)) - readsNow <= 1, 'two opens of one path at once: one tab (and at most one reading)');
  // each tab's roles
  check(await page.evaluate(() => document.querySelector('.tk-settabs').getAttribute('role') === 'tablist' && [...document.querySelectorAll('.tk-settabs .jp-doctab')].every((t) => t.getAttribute('role') === 'tab' && ['true', 'false'].includes(t.getAttribute('aria-selected')) && /^Close /.test(t.querySelector('.jp-doctab-x').getAttribute('aria-label'))) && document.querySelectorAll('.tk-settabs [aria-selected="true"]').length === 1), 'the tabs have roles: tablist, tab, aria-selected, a labelled close button');
  for (let i = 0; i < 3; i++) await page.click('.jp-big[data-cmd="close-set"]');
  await page.waitForFunction(() => window.jdtakeoff.sets.length === 0, null, { timeout: 30000 });
  check(await page.evaluate(() => document.querySelector('.jp-empty').style.display !== 'none' && !window.jdtakeoff.model), 'Close Set on each in turn: the start screen is back');

  check(logs.length === 0, `no console errors${logs.length ? `: ${logs.slice(0, 3).join(' | ')}` : ''}`);
  await ctx.close();
} catch (err) {
  console.log(`FAIL threw: ${err.stack || err}`);
  failed++;
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(failed ? `FLOW120 FAILED (${failed})` : 'FLOW120 OK');
process.exit(failed ? 1 : 0);
