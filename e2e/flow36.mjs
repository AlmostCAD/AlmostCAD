// JD Takeoff (0.20.0), the hub's takeoff tab, in the browser with a stand-in host (e2e/fixtures/jdtakeoff-host.js):
//   - the empty screen: Open Drawing Set…, the recent sets
//   - a set read (made up: test/fixtures/jdtakeoff/sample-set.pdf): the sheets with their dots, what was found, the
//     first schedule on the right with its table outlined on the sheet, the status bar, the title, the recent list
//   - a sheet picked on the left shows it (and a list with rows on it); a click on the sheet picks what was read there
//   - Next Check (N), Accept (A) going on to the next, Edit… (F2: a size that does not read is refused), Leave it out,
//     Use the Reading; the counts, dots and marks follow; sorting by a column; arrows through the list
//   - Ask AI: the picture of the row, the answer, Use This Answer (the row stays to check), LM Studio not running
//   - the sheet: wheel zoom toward the cursor, a double middle click and F6 fit, a dragged pan
//   - sends: To JDcad (the reviewed takeoff), To JDuctCAM (its job; JDuctCAM not there: kept as a file), CSV (BOM)
//   - the review is kept: Read Again and opening the set again bring it back
//   - a character no font names: taught by hand (the glyph library), then learned from an installed font by itself
//   - the light theme; no console errors
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIX = {
  'Sample Set.pdf': path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'),
  'Glyph Set.pdf': path.join(ROOT, 'test/fixtures/jdtakeoff/glyph-set.pdf'),
  'testsans.ttf': path.join(ROOT, 'test/fixtures/jdtakeoff/TestSans-mini.ttf'),
};
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.join(ROOT, 'scratch/shots'), { recursive: true });

async function openPage({ theme = 'dark', before = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 860 }, colorScheme: theme, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
  await page.route('**/__fixture/**', (route) => {
    const name = decodeURIComponent(route.request().url().split('/__fixture/')[1]);
    const f = FIX[name];
    if (!f) return route.fulfill({ status: 404, body: 'no' });
    return route.fulfill({ status: 200, body: fs.readFileSync(f), contentType: 'application/octet-stream' });
  });
  await page.addInitScript({ path: path.join(ROOT, 'e2e/fixtures/jdtakeoff-host.js') });
  if (before) await page.addInitScript(before);
  await page.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
  await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
  return { ctx, page, logs };
}
const idle = (page) => page.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 120000 });
const st = (page) => page.evaluate(() => {
  const a = window.jdtakeoff;
  return { list: a.listId, row: a.rowId, sheet: a.sheetN, z: a.view.z, items: a.review ? Object.keys(a.review.items).length : 0, caption: document.querySelector('.tk-caption')?.textContent || '' };
});
const shot = (page, name) => page.screenshot({ path: path.join(ROOT, `scratch/shots/flow36-${name}.png`) });
/** Where a box in sheet points is on the screen (the view's own transform). */
const screenOf = (page, box) => page.evaluate((b) => {
  const v = window.jdtakeoff.view;
  const r = v.stage.getBoundingClientRect();
  const [x, y] = v.pagePx((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
  return { x: r.left + v.tx + v.z * x, y: r.top + v.ty + v.z * y };
}, box);

const { ctx, page, logs } = await openPage({ before: () => { window.__mock.recent = [{ path: 'C:\\Jobs\\Sample Set.pdf', name: 'Sample Set.pdf', time: 1 }]; } });

// ── the empty screen ──
{
  const e = await page.evaluate(() => ({
    logo: document.querySelector('.jp-empty-logo')?.textContent, btn: document.querySelector('.jp-empty .jp-btn.primary')?.textContent,
    disabled: [...document.querySelectorAll('.jp-big')].filter((b) => b.disabled).map((b) => b.dataset.cmd),
    status: document.querySelector('.jp-status').textContent, groups: [...document.querySelectorAll('.jp-group-label')].map((g) => g.textContent),
    words: [...document.querySelectorAll('.jp-big-label')].map((g) => g.textContent), titles: [...document.querySelectorAll('.jp-big')].map((b) => b.title),
    recent: [...document.querySelectorAll('.jp-recent-item')].map((b) => [b.querySelector('span:not(.jp-ico)').textContent, b.title]),
  }));
  check(e.logo === 'AlmostTakeoff' && /Open Drawing Set…/.test(e.btn), `the empty screen: the name and Open Drawing Set… (${e.logo} / ${e.btn})`);
  check(JSON.stringify(e.groups) === '["READ","SETS","REVIEW","SEND"]', `the ribbon groups READ, SETS, REVIEW, SEND (${e.groups})`);
  check(JSON.stringify(e.words) === '["Open Set","Read Again","Duct Plan","Compare","ODA Converter","Previous Set","Next Set","Close Set","Next Check","Accept","Edit","Ask AI","AI Fill","AlmostCAD","AlmostCAM","CSV","Layouts","Changes"]', `the short words under the icons (0.36: AI Fill after Ask AI; 0.51: Compare, Changes; 0.59: ODA Converter; 0.68: Duct Plan; 0.106.1: no CUI Set or AI Access) (${e.words})`);
  check(e.titles.includes('Open Drawing Set… (Ctrl+O)') && e.titles.includes('To AlmostCAD TAKEOFF') && e.titles.includes('Next to Check (N)'), 'the full command and its key in the tooltip');
  check(e.disabled.length === 15 && !e.disabled.includes('open') && e.disabled.includes('compare') && e.disabled.includes('changes-csv') && e.disabled.includes('plan') && !e.disabled.includes('get-oda'), `with no set only Open Set (and the ODA Converter) works (${e.disabled.length} off; Compare, Duct Plan and Changes too)`);
  check(/Open a drawing set/.test(e.status), 'the status bar says what to do');
  // (#89) READ > ODA Converter works with no set: its installer started, and what to do next said
  await page.evaluate(() => { window.jdtakeoff.run('get-oda'); });
  await sleep(300);
  check(await page.evaluate(() => [...document.querySelectorAll('.jp-toast')].some((x) => /installer is open: follow it to install \(you accept the Open Design Alliance's license there\)/.test(x.textContent)) && window.__mock.calls.some((c) => c[0] === 'dwgGetOda')), 'ODA Converter: its installer is started, and the next step said');
  check(e.recent.length === 1 && e.recent[0][0] === 'Sample Set.pdf' && e.recent[0][1] === 'C:\\Jobs\\Sample Set.pdf', `the recent sets on the empty screen (${JSON.stringify(e.recent)})`);
  await shot(page, 'empty');
}
// Open Set, cancelled: nothing changes
await page.evaluate(() => { window.__mock.cancelOpen = true; });
await page.keyboard.press('Control+o');
await sleep(300);
check(await page.evaluate(() => !window.jdtakeoff.model && window.__mock.calls.some((c) => c[0] === 'openSet')), 'Ctrl+O opens the dialog; cancelled, nothing changes');
await page.evaluate(() => { window.__mock.cancelOpen = false; });

// ── a set read (a recent one, by its path) ──
await page.click('.jp-recent-item');
await page.waitForFunction(() => window.jdtakeoff.model, null, { timeout: 120000 });
await idle(page);
await sleep(600);
{
  const s = await page.evaluate(() => ({
    sheets: [...document.querySelectorAll('.tk-sheet')].map((r) => [r.querySelector('.tk-sno').textContent, r.querySelector('.jd-dot').className, r.querySelector('.tk-warn').textContent]),
    counts: [...document.querySelectorAll('.tk-count')].map((r) => r.textContent),
    head: document.querySelector('.tk-head').textContent, cols: [...document.querySelectorAll('.jp-ml-hcell')].map((c) => c.textContent),
    rows: document.querySelectorAll('.jp-ml-row').length, marks: [...document.querySelectorAll('.jp-ml-row .jp-sn-mark')].map((m) => m.textContent).join(''),
    status: document.querySelector('.jp-status').textContent, title: window.__mock.title, empty: getComputedStyle(document.querySelector('.jp-empty')).display,
    outline: document.querySelectorAll('.tk-ui rect.jp-sn-box.title').length, recent: window.__mock.calls.find((c) => c[0] === 'addRecent'),
    card: document.querySelector('.tk-card').textContent, byPath: window.__mock.calls.some((c) => c[0] === 'readSet' && c[1] === 'C:\\Jobs\\Sample Set.pdf'),
  }));
  check(s.byPath, 'a recent set is read by its path');
  check(JSON.stringify(s.sheets) === '[["M-001","jd-dot on",""],["M-101","jd-dot warn","1"],["M-601","jd-dot on",""]]', `the sheets: dots (read / to check) and checks on each (${JSON.stringify(s.sheets)})`);
  // one run to check: the conference room's header has no size label (its runouts are at the B diffusers' 8" neck)
  check(s.counts.includes('Diffusers / grilles3 types') && s.counts.includes('VAV boxes2') && s.counts.includes('Duct runs8 · 1 to check') && s.counts.includes('Air devices5'), `what was found, with what is to check (${s.counts.join(' | ')})`);
  check(/^AIR DEVICE SCHEDULEM-601 · 3 types/.test(s.head) && JSON.stringify(s.cols) === '["Tag","Type","Face","Neck","CFM","Service"]' && s.rows === 3 && s.marks === '✓✓✓', `the first schedule on the right (${s.head} | ${s.cols})`);
  check(s.outline === 1, 'its table outlined on the sheet');
  check(/M-601: 434 of 434 characters read/.test(s.status) && /3 schedules found/.test(s.status) && /3 sheets · 3 schedules · 1 plan view · 1 to check/.test(s.status), `the status bar (${s.status})`);
  check(s.title === 'Sample Set.pdf' && s.empty === 'none', 'the tab is named after the set; the empty screen gone');
  check(s.recent && s.recent[1] === 'C:\\Jobs\\Sample Set.pdf' && s.recent[2] === 3, 'the set goes on the recent list with its sheet count');
  check(/Pick a row/.test(s.card), 'no row picked: the card says what to do');
  await shot(page, 'open');
}

// ── a sheet picked; a click on the sheet ──
await page.click('.tk-sheet[data-n="2"]');
await sleep(800);
{
  const s = await st(page);
  check(s.sheet === 2 && s.list === 'devices', `M-101 picked: its sheet, and a list with rows on it (${s.list})`);
  check(/^M-101 · HVAC - FLOOR PLAN/.test(s.caption), `the caption chip names the sheet (${s.caption})`);
  const box = await page.evaluate(() => window.jdtakeoff.model.listOf.get('devices').rows.find((r) => r.label === 'B-1').box);
  const at = await screenOf(page, box);
  await page.mouse.click(at.x, at.y);
  await sleep(500);
  const s2 = await st(page);
  check(s2.row === 'p0:t:2', `a click on the sheet picks what was read there (${s2.row})`);
  check(/B-1 outlined/.test(s2.caption), 'the caption says what is outlined');
  check(await page.evaluate(() => document.querySelectorAll('.tk-ui rect.jp-sn-box.num').length === 1), 'the picked device outlined');
}

// ── the review ──
await page.keyboard.press('n');
await sleep(700);
let first;
{
  const s = await st(page);
  first = s.row;
  check(s.list === 'runs' && /^p0:r:/.test(s.row), `Next Check: the first row to check (${s.row})`);
  const c = await page.evaluate(() => ({ card: document.querySelector('.tk-card').textContent, line: document.querySelectorAll('.tk-ui polyline.tk-runline').length, sel: document.querySelector('.jp-ml-row.selected .jp-sn-mark').textContent }));
  check(/Status! To check/.test(c.card) && /Checksize not label{1,2}ed/i.test(c.card), `its card: to check, and why (${c.card.slice(0, 120)})`);
  check(c.line === 1 && c.sel === '!', 'a run is shown by its centreline; its mark is !');
  const card = await page.evaluate(() => {
    const tone = (v) => { const p = document.createElement('i'); p.style.color = `var(${v})`; document.querySelector('.jdtakeoff').append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
    const mark = document.querySelector('.tk-card .jp-sn-mark.warn');
    return { mark: mark?.textContent, markC: mark && getComputedStyle(mark).color, yellow: tone('--yellow'), why: [...document.querySelectorAll('.tk-card .tk-why')].map((e) => getComputedStyle(e).color), text: tone('--text') };
  });
  check(card.mark === '!' && card.markC === card.yellow, 'its status carries the ! mark in the to-check colour');
  check(card.why.length >= 1 && card.why.every((c) => c === card.text), `why it is to check reads in the text colour (${card.why})`);
  await shot(page, 'next');
}
await page.keyboard.press('a');
await sleep(600);
{
  const s = await st(page);
  const r = await page.evaluate((id) => window.jdtakeoff.review.items[id], first);
  const said = await page.evaluate(() => [...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('|'));
  check(r?.s === 'accepted' && s.row === first && /That was the last one to check/.test(said), `Accept on the last one to check: kept, said so, the row stays (${s.row})`);
  const counts = await page.evaluate(() => document.querySelector('.tk-count[data-list="runs"]').textContent);
  check(counts === 'Duct runs8', `the count follows (${counts})`);
  const saved = await page.waitForFunction(() => Object.values(window.__mock.reviews).some((r) => Object.keys(r.items || {}).length), null, { timeout: 3000 }).then(() => true, () => false);
  check(saved, 'the review is kept as it is done');
}
// Edit… (F2): a size that does not read is refused, one that does is kept
await page.keyboard.press('F2');
await page.waitForSelector('.jp-dlg');
{
  const d = await page.evaluate(() => ({ title: document.querySelector('.jp-dlg-head span').textContent, labels: [...document.querySelectorAll('.jp-dlg .jp-field > span')].map((s) => s.textContent), omit: !!document.querySelector('.jp-dlg .jp-chk') }));
  check(d.title === 'Edit a Row' && JSON.stringify(d.labels) === '["System","Sizes"]' && d.omit, `Edit a Row: the run's system and sizes, and Leave it out (${d.labels})`);
  await page.fill('.jp-dlg input.jp-input', 'twelve');
  await page.click('.jp-dlg .jp-btn.primary');
  await sleep(200);
  const err = await page.$eval('.jp-dlg-err', (e) => e.textContent).catch(() => '');
  check(/"twelve" is not a size/.test(err), `a size that does not read is refused (${err})`);
  await page.fill('.jp-dlg input.jp-input', '14x10');
  await page.selectOption('.jp-dlg select.jp-input', 'RA');
  await page.click('.jp-dlg .jp-btn.primary');
  await sleep(400);
  const s = await st(page);
  const it = await page.evaluate((id) => window.jdtakeoff.review.items[id], s.row);
  check(!(await page.$('.jp-dlg')) && it?.s === 'edited' && it.cells.size === '14x10' && it.cells.sys === 'RA', `saved: ${JSON.stringify(it?.cells)}`);
  const row = await page.evaluate(() => [...document.querySelectorAll('.jp-ml-row.selected span')].map((x) => x.textContent));
  check(row[1] === 'RA' && row[2] === '14x10' && row.at(-1) === '✓', `the list shows the edit (${row.join(' ')})`);
  const card = await page.evaluate(() => document.querySelector('.tk-card').textContent);
  check(/14x10 \(read: \d+×\d+\)/.test(card), 'the card keeps what was read under the edit');
}
// a device's CFM through the row's menu; a room left out; back to the reading
await page.click('.tk-count[data-list="devices"]');
await sleep(500);
await page.click('.jp-ml-row >> nth=0', { button: 'right' });
await sleep(200);
check(await page.evaluate(() => [...document.querySelectorAll('.jp-menu-item .jp-menu-label')].map((x) => x.textContent).join(',') === 'Accept,Edit…,Ask AI…,Zoom To'), 'a row\'s menu: Accept, Edit…, Ask AI…, Zoom To');
await page.click('.jp-menu-item:has-text("Edit…")');
await page.waitForSelector('.jp-dlg');
await page.fill('.jp-dlg .jp-field:has-text("CFM") input', '175');
await page.click('.jp-dlg .jp-btn.primary');
await sleep(400);
check(await page.evaluate(() => document.querySelector('.jp-ml-row.selected span:nth-child(3)').textContent === '175'), 'a device\'s CFM edited');
await page.click('.tk-count[data-list="rooms"]');
await sleep(400);
await page.click('.jp-ml-row >> nth=3');
await sleep(300);
await page.keyboard.press('F2');
await page.waitForSelector('.jp-dlg');
await page.check('.jp-dlg .jp-chk input');
await page.click('.jp-dlg .jp-btn.primary');
await sleep(400);
{
  const r = await page.evaluate(() => ({ cls: document.querySelector('.jp-ml-row.selected').className, mark: document.querySelector('.jp-ml-row.selected .jp-sn-mark').textContent, count: document.querySelector('.tk-count[data-list="rooms"]').textContent }));
  check(/tk-omit/.test(r.cls) && r.mark === '–' && r.count === 'Rooms3', `a room left out: struck through, marked –, not counted (${r.count})`);
  await page.click('.jp-ml-row.selected', { button: 'right' });
  await page.click('.jp-menu-item:has-text("Use the Reading")');
  await sleep(400);
  const r2 = await page.evaluate(() => ({ cls: document.querySelector('.jp-ml-row.selected').className, count: document.querySelector('.tk-count[data-list="rooms"]').textContent }));
  check(!/tk-omit/.test(r2.cls) && r2.count === 'Rooms4', 'Use the Reading: back as it was read');
}
// sorting; arrows
await page.click('.tk-count[data-list="devices"]');
await sleep(400);
await page.click('.jp-ml-hcell:has-text("CFM")');
await sleep(200);
let cfms = await page.evaluate(() => [...document.querySelectorAll('.jp-ml-row')].map((r) => r.children[2].textContent));
check(JSON.stringify(cfms) === '["150","175","250","250","400"]', `sorted by CFM (${cfms})`);
await page.click('.jp-ml-hcell:has-text("CFM")');
await sleep(200);
cfms = await page.evaluate(() => [...document.querySelectorAll('.jp-ml-row')].map((r) => r.children[2].textContent));
check(JSON.stringify(cfms) === '["400","250","250","175","150"]' && (await page.evaluate(() => document.querySelector('.jp-ml-hcell.sorted.desc')?.textContent)) === 'CFM', 'again: the other way, the head marked');
await page.click('.jp-ml-row >> nth=0');
await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowDown');
await sleep(400);
check(await page.evaluate(() => document.querySelector('.jp-ml-row.selected').children[2].textContent === '250' && [...document.querySelectorAll('.jp-ml-row')].indexOf(document.querySelector('.jp-ml-row.selected')) === 2), 'the arrows go down the list as it shows');

// ── Ask AI ──
await page.click('.tk-count[data-list="s2"]');
await sleep(400);
await page.click('.jp-ml-row >> nth=1');
await sleep(400);
await page.evaluate(() => { window.__mock.aiAnswer = { values: { tag: 'VAV-2', space_served: '103 CONFERENCE', cooling_cfm_max: '650', cooling_cfm_min: '250', inlet_dia_in: '8', notes: '1-3' }, sure: true, note: '' }; });
await page.evaluate(() => { window.jdtakeoff.run('ask'); });
await page.waitForSelector('.jp-dlg');
await sleep(300);
{
  const d = await page.evaluate(() => ({
    title: document.querySelector('.jp-dlg-head span').textContent, pic: document.querySelector('.jp-dlg .tk-aipic canvas')?.width || 0,
    model: document.querySelector('.jp-dlg select.jp-input').value, btns: [...document.querySelectorAll('.jp-dlg-btns .jp-btn')].map((b) => b.textContent),
    q: document.querySelector('.jp-dlg textarea').value, status: document.querySelector('.jp-dlg .jp-field small')?.textContent || '',
  }));
  check(d.title === 'Ask AI' && d.pic > 300, `Ask AI shows the picture it sends (${d.pic} px)`);
  check(d.model === 'qwen/qwen3-vl-8b', `a vision model is picked, not the embedding one (${d.model})`);
  check(/outlined in orange/.test(d.q) && JSON.stringify(d.btns) === '["Ask","Server…","Cancel"]', 'the question; Ask, Server…, Cancel');
  check(/port 1234: 1 model \(1 text embedding model left out: it cannot read a picture\)/.test(d.status), `where it asks, the embedding model left out (${d.status})`);
  await page.click('.jp-dlg .jp-btn.primary');
  await page.waitForSelector('.jp-dlg .jp-reply', { timeout: 15000 });
  await sleep(300);
  const a = await page.evaluate(() => ({ thread: [...document.querySelectorAll('.jp-dlg .jp-reply-text')].map((x) => x.textContent), btns: [...document.querySelectorAll('.jp-dlg-btns .jp-btn')].map((b) => b.textContent), ask: window.__mock.lastAsk }));
  check(a.thread.length === 2 && /Cooling CFM \/ Max: 650/.test(a.thread[1]), `the answer in the thread (${a.thread[1]?.slice(0, 60)})`);
  check(JSON.stringify(a.btns) === '["Use This Answer","Ask Again","Start Over","Server…","Cancel"]', 'Use This Answer, Ask Again, Start Over (there is a conversation to forget), Server…, Cancel');
  await shot(page, 'askai');
  const img = a.ask.messages[1].content.find((x) => x.type === 'image_url')?.image_url.url || '';
  check(/^data:image\/png;base64,/.test(img) && a.ask.schema.required.includes('values') && a.ask.schema.properties.values.required.includes('cooling_cfm_max'), 'it was asked with the picture and the row\'s fields as the answer\'s form');
  await page.click('.jp-dlg .jp-btn.primary');
  await sleep(500);
  const r = await page.evaluate(() => ({ it: window.jdtakeoff.review.items['s2:VAV-2'], mark: document.querySelector('.jp-ml-row.selected .jp-sn-mark').textContent, cell: document.querySelector('.jp-ml-row.selected span:nth-child(2)').textContent, card: document.querySelector('.tk-card').textContent }));
  check(r.it?.ai?.model === 'qwen/qwen3-vl-8b' && JSON.stringify(r.it.cells) === '{"cooling_cfm_max":"650"}', `Use This Answer: only what differs is changed (${JSON.stringify(r.it?.cells)})`);
  check(r.mark === '!' && r.cell === '650' && /values from the AI/.test(r.card) && /answered by qwen/.test(r.card), 'the row stays to check, says the AI answered');
  await page.keyboard.press('a');
  await sleep(400);
  check(await page.evaluate(() => window.jdtakeoff.review.items['s2:VAV-2'].s === 'accepted'), 'Accept vouches for it');
}
await page.evaluate(() => window.jdtakeoff.pickRow('s2:VAV-2')); // Accept went on to the next to check: back to it
await sleep(300);
await page.evaluate(() => { window.__mock.aiDown = true; window.jdtakeoff.run('ask'); });
await page.waitForSelector('.jp-dlg');
await sleep(300);
{
  const d = await page.evaluate(() => ({ status: document.querySelector('.jp-dlg .jp-field small')?.textContent || '', model: document.querySelector('.jp-dlg select.jp-input').textContent, thread: document.querySelectorAll('.jp-dlg .jp-reply').length }));
  check(/LM Studio did not answer: nothing answers on port 1234/.test(d.status) && /Start its server/.test(d.status) && d.model === 'No model to ask', `LM Studio not running: said, with what to do (${d.status.slice(0, 80)})`);
  check(d.thread === 2, 'the earlier answers are kept with the row');
  // a question typed but not asked yet is kept: through an ask that cannot go (no model) and through Server…
  const typed = 'Which inlet size is VAV-2?';
  const kept = () => page.evaluate((t) => document.querySelector('.jp-dlg textarea')?.value === t, typed);
  await page.fill('.jp-dlg textarea', typed);
  await page.click('.jp-dlg .jp-btn.primary');
  await page.waitForFunction(() => /no model is loaded/.test(document.querySelector('.jp-dlg .jp-field small')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => /no model is loaded/.test(document.querySelector('.jp-dlg .jp-field small')?.textContent || '')) && await kept(), 'Ask with no model loaded: said, and the typed question is kept');
  // Server…: where the AI answers (the kit's prompt), kept in JD Takeoff's settings, the models listed from there
  await page.evaluate(() => { window.__mock.aiDown = false; });
  await page.click('.jp-dlg-btns .jp-btn:has-text("Server…")');
  await page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'AI Server');
  check(await page.evaluate(() => /\(Developer tab\)/.test(document.querySelector('.jp-dlg .jp-dlg-body')?.textContent || '')), 'the port prompt names the same place as the Ask AI hint (Developer tab)');
  await shot(page, 'port');
  await page.fill('.jp-dlg input.jp-input', 'x99');
  await page.click('.jp-dlg .jp-btn.primary');
  await page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'Ask AI');
  check(await page.evaluate(() => /whole number from 1 to 65535/.test([...document.querySelectorAll('.jp-toast.error')].map((t) => t.textContent).join('|'))), 'a port that is not a number is refused');
  check(await kept(), 'the typed question is kept through a refused port');
  await page.click('.jp-dlg-btns .jp-btn:has-text("Server…")');
  await page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'AI Server');
  await page.fill('.jp-dlg input.jp-input', '4321');
  await page.click('.jp-dlg .jp-btn.primary');
  await page.waitForFunction(() => /port 4321: 1 model/.test(document.querySelector('.jp-dlg .jp-field small')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => /port 4321: 1 model/.test(document.querySelector('.jp-dlg .jp-field small')?.textContent || '') && window.__mock.prefs.aiPort === 4321), 'a new port: kept, and the models listed from it');
  check(await kept(), 'the typed question is kept through a new port');
  // a slow answer can be stopped: the Stop button, and Esc
  await page.evaluate(() => { window.__mock.aiSlow = 60000; });
  await page.click('.jp-dlg .jp-btn.primary');
  await page.waitForSelector('.jp-busy .jp-btn', { timeout: 10000 });
  check(await page.evaluate(() => document.querySelector('.jp-busy .jp-btn').textContent === 'Stop'), 'a question being asked has Stop');
  await page.click('.jp-busy .jp-btn');
  await page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'Ask AI', null, { timeout: 5000 });
  check(await page.evaluate(() => window.__mock.calls.some((c) => c[0] === 'aiCancel') && /Ask AI stopped/.test([...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('|'))) && await kept(), 'Stop: the question dropped, said so, the dialog back with the question kept');
  await page.click('.jp-dlg .jp-btn.primary');
  await page.waitForSelector('.jp-busy .jp-btn', { timeout: 10000 });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'Ask AI', null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => window.__mock.calls.filter((c) => c[0] === 'aiCancel').length === 2 && !document.querySelector('.jp-busy')), 'Esc stops it too');
  await page.evaluate(() => { window.__mock.aiSlow = 0; });

  // ── 0.100: the answer as it is written, Stop keeps it, a quiet model, the conversation, Start Over ──
  const live = () => page.evaluate(() => document.querySelector('.jp-busy .tk-live')?.textContent || '');
  const head = () => page.evaluate(() => [...document.querySelectorAll('.jp-dlg .jp-reply-head')].map((x) => x.textContent));
  const thread = () => page.evaluate(() => [...document.querySelectorAll('.jp-dlg .jp-reply-text')].map((x) => x.textContent));
  const backToDialog = () => page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'Ask AI' && !document.querySelector('.jp-busy'), null, { timeout: 8000 });
  const before = (await thread()).length;
  // (1) the words appear while the model writes; Stop keeps what came, marked stopped
  await page.evaluate(() => { window.__mock.aiStream = { pieces: ['{"values":{"tag":"VAV-2","space_served":"103 CONF', 'ERENCE","cooling_cfm_max":"65'], gap: 40, then: 'wait' }; });
  await page.fill('.jp-dlg textarea', 'What is the maximum CFM?');
  await page.click('.jp-dlg .jp-btn.primary');
  await page.waitForFunction(() => /Cooling CFM \/ Max: 65/.test(document.querySelector('.jp-busy .tk-live')?.textContent || ''), null, { timeout: 8000 });
  const lv = await live();
  check(/Tag: VAV-2\nSpace Served: 103 CONFERENCE\nCooling CFM \/ Max: 65$/.test(lv) && !/[{"]/.test(lv), `the words come as they are written, as the answer will list them (${JSON.stringify(lv)})`);
  check(await page.evaluate(() => document.querySelector('.jp-busy .jp-btn')?.textContent === 'Stop'), 'Stop is there while it writes');
  await page.click('.jp-busy .jp-btn');
  await backToDialog();
  const t1 = await thread();
  const h1 = await head();
  check(t1.length === before + 2 && /Cooling CFM \/ Max: 65$/.test(t1.at(-1)) && /· stopped$/.test(h1.at(-1)), `Stop keeps what came, marked stopped (${h1.at(-1)})`);
  check(await page.evaluate(() => window.__mock.lastAsk.messages.slice(1, -1).map((m) => m.role).join() === 'user,assistant' && typeof window.__mock.lastAsk.messages.at(-1).content !== 'string'), 'the earlier question and answer go with the new one (words), the picture and the row with the new question alone');
  // (2) a follow-up sends the whole conversation so far (the stopped answer as far as it got)
  await page.evaluate(() => { window.__mock.aiStream = { pieces: ['{"values":{"tag":"VAV-2",', '"cooling_cfm_max":"650"},"sure":true,"note":"read twice"}'], gap: 20 }; });
  await page.fill('.jp-dlg textarea', 'And the minimum?');
  await page.click('.jp-dlg .jp-btn.primary');
  await backToDialog();
  const asks = await page.evaluate(() => window.__mock.asks.at(-1).messages.map((m) => [m.role, typeof m.content === 'string' ? m.content.slice(0, 40) : 'picture + row']));
  check(asks.length === 6 && asks[3][1] === 'What is the maximum CFM?' && /^Tag: VAV-2/.test(asks[4][1]) && asks[5][1] === 'picture + row', `follow-up: the earlier turns, then the new question (${JSON.stringify(asks.map((a) => a[0]))})`);
  const t2 = await thread();
  check(/Note: read twice/.test(t2.at(-1)) && /Sure: yes/.test(t2.at(-1)), 'the finished streamed answer is listed whole');
  check(await page.evaluate(() => !!document.querySelector('.jp-dlg-btns .jp-btn.primary')?.textContent.match(/Use This Answer/)), 'a finished answer can be used');
  // (3) the model goes quiet: said in words, what came is kept
  await page.evaluate(() => { window.__mock.aiStream = { pieces: ['{"values":{"tag":"VAV-2","space_served":"103 CON'], gap: 20, then: 'idle' }; });
  await page.fill('.jp-dlg textarea', 'Any note?');
  await page.click('.jp-dlg-btns .jp-btn:has-text("Ask Again")');
  await backToDialog();
  check(await page.evaluate(() => [...document.querySelectorAll('.jp-dlg small')].some((s) => /went quiet: nothing came from it for 1 second\. What it wrote so far is kept above/.test(s.textContent)) && ![...document.querySelectorAll('.jp-toast')].some((t) => /went quiet/.test(t.textContent))) && /· the model went quiet$/.test((await head()).at(-1)), 'a quiet model: said in words, the words so far kept');
  // (4) a server that does not stream: the whole answer at the end, as before
  await page.evaluate(() => { window.__mock.aiStream = null; window.__mock.aiAnswer = { values: { tag: 'VAV-2', cooling_cfm_max: '640' }, sure: false, note: '' }; });
  await page.fill('.jp-dlg textarea', 'Once more');
  await page.click('.jp-dlg .jp-btn.primary');
  await backToDialog();
  check(/Cooling CFM \/ Max: 640/.test((await thread()).at(-1)), 'no streaming: the full answer at the end');
  // (5) Start Over: asked first (Cancel keeps the conversation), then forgotten, the next question goes alone
  await page.click('.jp-dlg-btns .jp-btn:has-text("Start Over")');
  await page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'Start over?', null, { timeout: 5000 });
  check(await page.evaluate(() => /^Forget the \d+ earlier questions and answers for .+\? The next question goes to the AI on its own\.$/.test(document.querySelector('.jp-dlg .jp-dlg-text')?.textContent || '') && !!document.querySelector('.jp-dlg .jp-btn.primary.danger')), 'Start Over asks first, its button marked like Delete');
  await page.click('.jp-dlg-btns .jp-btn:has-text("Cancel")');
  await backToDialog();
  check(await page.evaluate(() => (window.jdtakeoff.review.threads?.['s2:VAV-2'] || []).length > 0), 'Cancel on the question keeps the conversation');
  await page.click('.jp-dlg-btns .jp-btn:has-text("Start Over")');
  await page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'Start over?', null, { timeout: 5000 });
  await page.click('.jp-dlg .jp-btn.primary');
  await page.waitForFunction(() => /No answers yet/.test(document.querySelector('.jp-dlg .jp-thread')?.textContent || ''), null, { timeout: 5000 });
  check(await page.evaluate(() => !!window.jdtakeoff.review.threads?.['s2:VAV-2'] === false && !document.querySelector('.jp-dlg-btns')?.textContent.includes('Start Over') && /Started over/.test([...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('|'))), 'Start Over: the conversation forgotten (kept review too), said so, the button gone');
  await page.click('.jp-dlg .jp-btn.primary');
  await backToDialog();
  check(await page.evaluate(() => window.__mock.asks.at(-1).messages.length === 2), 'after Start Over the question goes with no earlier turns');
  await page.click('.jp-dlg-btns .jp-btn:has-text("Cancel")');
}

// ── what the AI says goes through the same checks as what is typed ──
await page.evaluate(() => window.jdtakeoff.pickRow('p0:t:3'));
await sleep(300);
await page.evaluate(() => { window.__mock.aiAnswer = { values: { type: 'B', cfm: 'about 250', room: '103', vav: '' }, sure: false, note: '' }; window.jdtakeoff.run('ask'); });
await page.waitForSelector('.jp-dlg');
await page.click('.jp-dlg .jp-btn.primary');
await page.waitForSelector('.jp-dlg .jp-reply', { timeout: 15000 });
await page.click('.jp-dlg .jp-btn.primary');
await sleep(500);
{
  const r = await page.evaluate(() => ({ it: window.jdtakeoff.review.items['p0:t:3'], toasts: [...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('|') }));
  check(r.it?.ai && !('cfm' in (r.it.cells || {})) && /The AI's answer is in the row, but for what does not read \(CFM: "about 250" is not a number\): check it, then Accept/.test(r.toasts), `words where a number goes are left out, and said so in the one toast (${JSON.stringify(r.it?.cells)} | ${r.toasts.slice(0, 200)})`);
  await page.evaluate(() => window.jdtakeoff.resetRow('p0:t:3'));
}

// ── Edit refuses what does not read; the keys ──
await page.evaluate(() => window.jdtakeoff.pickRow('p0:t:1'));
await sleep(300);
await page.keyboard.press('F2');
await page.waitForSelector('.jp-dlg');
for (const [field, value, why] of [['CFM', '-5', /CFM: -5 is outside 1-100000/], ['CFM', '150/200', /not a whole number/], ['Type', 'Z', /"Z" is on no air device schedule of the set \(A, B, R\)/]]) {
  await page.fill(`.jp-dlg .jp-field:has-text("${field}") input`, value);
  await page.click('.jp-dlg .jp-btn.primary');
  await sleep(200);
  const err = await page.$eval('.jp-dlg-err', (e) => e.textContent).catch(() => '');
  check(why.test(err), `Edit refuses ${field} "${value}" (${err})`);
  await page.fill(`.jp-dlg .jp-field:has-text("${field}") input`, field === 'CFM' ? '150' : 'A');
}
await page.click('.jp-dlg-btns .jp-btn:has-text("Cancel")');
await sleep(200);
await page.click('.tk-count[data-list="rooms"]');
await sleep(300);
await page.click('.jp-ml-row >> nth=1');
await page.keyboard.press('End');
await sleep(300);
const atEnd = await page.evaluate(() => window.jdtakeoff.rowId);
await page.keyboard.press('Home');
await sleep(300);
check(atEnd === 'p0:rm:3' && (await page.evaluate(() => window.jdtakeoff.rowId)) === 'p0:rm:0', `End and Home: the last and the first row (${atEnd})`);
{
  // a held A (key repeat) accepts the row on show, not the rows after it
  const before = await page.evaluate(() => Object.keys(window.jdtakeoff.review.items).length);
  await page.keyboard.down('a');
  for (let i = 0; i < 3; i++) await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', repeat: true, bubbles: true })));
  await page.keyboard.up('a');
  await sleep(300);
  const after = await page.evaluate(() => Object.keys(window.jdtakeoff.review.items).length);
  check(after === before + 1, `a held A accepts one row (${after - before})`);
  await page.evaluate(() => window.jdtakeoff.resetRow('p0:rm:0'));
}

// ── the sheet: zoom, fit, pan ──
await page.click('.tk-sheet[data-n="2"]');
await sleep(600);
await page.keyboard.press('F6');
await sleep(200);
{
  const v0 = await st(page);
  const r = await page.evaluate(() => { const b = window.jdtakeoff.view.stage.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  await page.mouse.move(r.x, r.y);
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -300); await sleep(50); }
  await sleep(500);
  const v1 = await st(page);
  check(v1.z > v0.z * 3, `the wheel zooms in (${v0.z.toFixed(3)} → ${v1.z.toFixed(3)})`);
  check(await page.evaluate(() => !!document.querySelector('.tk-paper canvas.jp-tile')), 'the part in sight is drawn sharp at that zoom');
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await page.mouse.move(r.x + 120, r.y + 60, { steps: 6 });
  await page.mouse.up();
  const t1 = await page.evaluate(() => [window.jdtakeoff.view.tx, window.jdtakeoff.view.ty]);
  await page.mouse.click(r.x, r.y, { button: 'middle' });
  await page.mouse.click(r.x, r.y, { button: 'middle' });
  await sleep(300);
  const v2 = await st(page);
  check(Math.abs(v2.z - v0.z) < 1e-6, 'a double middle click fits the sheet');
  check(t1[0] !== 0, 'a left drag pans');
  await page.mouse.wheel(0, -600);
  await sleep(200);
  await page.keyboard.press('F6');
  await sleep(200);
  check(Math.abs((await st(page)).z - v0.z) < 1e-6, 'F6 fits the sheet');
}

// ── sends ──
await page.evaluate(() => { window.jdtakeoff.run('to-jdcad'); });
await page.waitForFunction(() => window.__mock.lastTakeoff, null, { timeout: 10000 });
await idle(page);
{
  const t = await page.evaluate(() => window.__mock.lastTakeoff);
  const a1 = t.json.terminals.find((x) => x.tag === 'A-1');
  check(t.name === 'Sample Set M-101 HVAC - FLOOR PLAN' && t.setPath === 'C:\\Jobs\\Sample Set.pdf', `To JDcad: named after the set and the plan view (${t.name})`);
  check(a1?.cfm === 175 && a1.confidence === 'confirmed' && t.json.sheet.file === 'Sample Set.pdf' && t.json.sheet.page === 2, 'the takeoff sent is the reviewed one, with its sheet');
  const run = t.json.runs.find((r) => r.sys === 'RA' && r.sizes.every((s) => s[0] === 14 && s[1] === 10));
  check(!!run, 'the run edited by hand goes as edited');
  check(await page.evaluate(() => /Sent to AlmostCAD TAKEOFF: 13 items/.test(document.querySelector('.jp-toast:last-of-type')?.textContent || '')), 'it says so');
}
await page.evaluate(() => { window.jdtakeoff.run('to-jductcam'); });
await page.waitForFunction(() => window.__mock.lastJob, null, { timeout: 10000 });
await idle(page);
{
  const j = await page.evaluate(() => window.__mock.lastJob);
  check(j.name === 'Sample Set M-101 HVAC - FLOOR PLAN' && j.doc.items.length > 10 && j.doc.items.every((it) => it.type && it.name), `To JDuctCAM: a job of fitting items (${j.doc.items.length})`);
  check(await page.evaluate(() => /Sent to AlmostCAM as job "Sample Set M-101 HVAC - FLOOR PLAN"/.test([...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('|'))), 'it says so');
  await page.evaluate(() => { window.__mock.jductcamDown = true; window.__mock.lastJob = null; window.jdtakeoff.run('to-jductcam'); });
  await page.waitForFunction(() => window.__mock.lastJob, null, { timeout: 10000 });
  await idle(page);
  await sleep(200);
  const msg = await page.evaluate(() => [...document.querySelectorAll('.jp-toast.error')].map((t) => t.textContent).join('|'));
  check(/AlmostCAM did not take it \(AlmostCAM was not found on this PC\): the job is saved as Sample Set M-101 HVAC - FLOOR PLAN.jductcam.json/.test(msg), `JDuctCAM not there: the job kept as a file (${msg.slice(0, 120)})`);
}
await page.evaluate(() => { window.jdtakeoff.run('csv'); });
await page.waitForFunction(() => window.__mock.lastExport, null, { timeout: 10000 });
{
  const e = await page.evaluate(() => window.__mock.lastExport);
  check(e.defaultName === 'Sample Set takeoff.csv' && e.data.charCodeAt(0) === 0xfeff && /A-1,A,SA,175/.test(e.data) && /VAV-2,103 CONFERENCE,650/.test(e.data), 'CSV: a BOM for Excel, the reviewed values');
}

// ── the review is kept: Read Again, and the set opened again ──
// the review's items with their keys in order (a review read back from disk has them in its own order)
const canonItems = () => page.evaluate(() => { const c = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, c(o[k])])) : o); return JSON.stringify(c(window.jdtakeoff.review.items)); });
const before = await canonItems();
await page.evaluate(() => { window.jdtakeoff.run('reread'); });
await page.waitForFunction(() => window.__mock.calls.filter((c) => c[0] === 'readSet').length >= 1, null, { timeout: 10000 });
await idle(page);
await sleep(500);
{
  const after = await canonItems();
  if (after !== before) console.log('before', before, '\nafter ', after);
  check(after === before, 'Read Again keeps the review');
}
check((await st(page)).sheet === 2, 'and what was on show');
const kept = await page.evaluate(() => window.__mock.reviews);
await page.reload();
await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
await page.evaluate((r) => { window.__mock.reviews = r; window.jdtakeoff.run('open'); }, kept);
await page.waitForFunction(() => window.jdtakeoff.model, null, { timeout: 120000 });
await idle(page);
check((await canonItems()) === before, 'opened again: the review comes back');
check(await page.evaluate(() => document.querySelector('.tk-count[data-list="runs"]').textContent === 'Duct runs8'), 'with its counts');

// ── a set handed over (Home's recent rows) while a dialog is open: it waits for the dialog, and says so ──
await page.evaluate(() => window.jdtakeoff.pickRow('p0:rm:0'));
await sleep(200);
await page.keyboard.press('F2');
await page.waitForSelector('.jp-dlg');
await page.evaluate(() => { window.__mock.openCb('C:\\Jobs\\Glyph Set.pdf'); }); // not awaited: it waits for the dialog
await sleep(600);
check(await page.evaluate(() => window.jdtakeoff.set?.name === 'Sample Set.pdf' && /Glyph Set\.pdf opens when the dialog is closed/.test([...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('|'))), 'a set handed over under an open dialog waits, and says so');
await page.click('.jp-dlg-btns .jp-btn:has-text("Cancel")');

// ── a character no font names ──
await page.waitForFunction(() => window.jdtakeoff.set?.name === 'Glyph Set.pdf', null, { timeout: 120000 });
await idle(page);
await sleep(400);
{
  const g = await page.evaluate(() => ({ count: document.querySelector('.tk-count[data-list="glyphs"]')?.textContent, status: document.querySelector('.jp-status').textContent }));
  check(g.count === 'Not read1 · 1 to check', `the character not read is listed (${g.count})`);
  check(/M-002: 41 of 42 characters/.test(g.status) || /of \d+ characters/.test(g.status), `the status bar says not every character read (${g.status.slice(0, 60)})`);
  await shot(page, 'notread');
  await page.click('.tk-count[data-list="glyphs"]');
  await sleep(300);
  check(await page.evaluate(() => /^M-002 · 1 character · 1 to check$/.test(document.querySelector('.tk-head small')?.textContent || '')), `one of a thing is said so (${await page.evaluate(() => document.querySelector('.tk-head small')?.textContent)})`);
  await page.click('.jp-ml-row >> nth=0');
  await sleep(500);
  check(/Character \w+ outlined/.test((await st(page)).caption), 'it is outlined where it is');
  await page.keyboard.press('F2');
  await page.waitForSelector('.jp-dlg');
  await page.fill('.jp-dlg input.jp-input', 'Σ');
  await page.click('.jp-dlg .jp-btn.primary');
  await sleep(400);
  const lib = await page.evaluate(() => window.__mock.glyphs);
  check(Object.values(lib).join('') === 'Σ', 'taught by hand: into the glyph library');
  await page.evaluate(() => { window.jdtakeoff.run('reread'); });
  await sleep(300);
  await idle(page);
  await sleep(300);
  check(await page.evaluate(() => !window.jdtakeoff.model.listOf.get('glyphs') && /M-002: \d+ of \d+ characters/.test(document.querySelector('.jp-status').textContent)), 'Read Again: it reads now');
  // what the library read is there to see (and to correct): taught wrong, Forget It takes it out and reads again
  check(await page.evaluate(() => document.querySelector('.tk-count[data-list="library"]')?.textContent === 'From the library1'), 'it is listed as read by the glyph library');
  await page.click('.tk-count[data-list="library"]');
  await sleep(300);
  await page.click('.jp-ml-row >> nth=0');
  await sleep(300);
  check(await page.evaluate(() => document.querySelector('.jp-ml-row.selected span').textContent === 'Σ'), 'with its character');
  await page.keyboard.press('F2');
  await page.waitForSelector('.jp-dlg');
  check(await page.evaluate(() => [...document.querySelectorAll('.jp-dlg-btns .jp-btn')].map((b) => b.textContent).join(',') === 'Save,Forget It,Cancel'), 'Edit: Save, Forget It, Cancel');
  await page.click('.jp-dlg-btns .jp-btn:has-text("Forget It")');
  await page.waitForFunction(() => window.jdtakeoff.model?.listOf.get('glyphs') && !document.querySelector('.jp-busy'), null, { timeout: 60000 });
  check(await page.evaluate(() => !Object.keys(window.__mock.glyphs).length && !window.jdtakeoff.model.listOf.get('library')), 'Forget It: out of the library, the set read again, not read again');
  // a character is learned, not accepted
  await page.click('.tk-count[data-list="glyphs"]');
  await sleep(300);
  await page.click('.jp-ml-row >> nth=0');
  await page.keyboard.press('a');
  await sleep(300);
  check(await page.evaluate(() => /A character is learned, not accepted/.test([...document.querySelectorAll('.jp-toast.error')].map((t) => t.textContent).join('|')) && !Object.values(window.jdtakeoff.review.items).some((it) => it.s === 'accepted')), 'Accept with no character: refused, in words');
  await page.keyboard.press('F2');
  await page.waitForSelector('.jp-dlg');
  await page.click('.jp-dlg .jp-btn.primary');
  await sleep(200);
  check((await page.$eval('.jp-dlg-err', (e) => e.textContent).catch(() => '')) === 'Type the character it is', 'Edit with no character: refused');
  await page.click('.jp-dlg-btns .jp-btn:has-text("Cancel")');
}
await page.evaluate(() => { window.__mock.nextSet = 'C:\\Jobs\\Glyph Set.pdf'; window.__mock.glyphs = {}; window.__mock.fonts = [{ path: 'C:\\Windows\\Fonts\\testsans.ttf', names: ['TestSans', 'TestSans Regular'] }]; window.__mock.fontFile = 'testsans.ttf'; window.jdtakeoff.closeSet(); /* (0.112.0: an open set is brought up, not read again) */ window.jdtakeoff.run('open'); });
await page.waitForFunction(() => window.__mock.calls.some((c) => c[0] === 'readFont'), null, { timeout: 30000 }).catch(async (e) => { console.log('DEBUG', JSON.stringify(await page.evaluate(() => ({ sets: window.jdtakeoff.sets.list.map((x) => [x.name, !!x.loading, x.progress]), calls: window.__mock.calls.slice(-5), dlg: !!document.querySelector('.jp-dlg'), busy: document.querySelector('.jp-busy')?.textContent, toasts: [...document.querySelectorAll('.jp-toast')].map((t) => t.textContent) })))); throw e; });
await idle(page);
await sleep(300);
{
  const g = await page.evaluate(() => ({ lib: window.__mock.glyphs, list: !!window.jdtakeoff.model.listOf.get('glyphs'), toasts: [...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('|') }));
  check(Object.values(g.lib).join('') === 'Σ' && !g.list, `learned by itself from the same font installed on the PC (${JSON.stringify(g.lib)})`);
}

// ── a PDF dropped on the page opens (read from the file itself in a plain browser) ──
await page.evaluate(async () => {
  const b = await (await fetch('/__fixture/Sample%20Set.pdf')).arrayBuffer();
  const dt = new DataTransfer();
  dt.items.add(new File([b], 'Dropped Set.pdf', { type: 'application/pdf' }));
  const root = document.querySelector('.jdtakeoff');
  root.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
  window.__dropLook = root.classList.contains('drop') && getComputedStyle(root, '::after').content;
  root.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
});
await page.waitForFunction(() => window.jdtakeoff.set?.name === 'Dropped Set.pdf', null, { timeout: 120000 }).catch(() => {});
await idle(page);
check(await page.evaluate(() => window.jdtakeoff.set?.name === 'Dropped Set.pdf' && /Drop a drawing set \(PDF\) to open it/.test(window.__dropLook || '') && !document.querySelector('.jdtakeoff.drop')), `a PDF dropped on the page opens, JD PDF's drop look while it is over it (${await page.evaluate(() => window.__dropLook)})`);
// a narrow window: the panels give way, the sheet keeps its room
await page.setViewportSize({ width: 1050, height: 600 });
await sleep(500);
{
  const w = await page.evaluate(() => ({ stage: window.jdtakeoff.view.stage.getBoundingClientRect().width, prefs: [window.jdtakeoff.prefs.leftW, window.jdtakeoff.prefs.rightW] }));
  check(w.stage >= 300 && w.prefs.join() === '300,480', `a 1050 px window: the sheet keeps its room, the panel widths kept for a wider one (${Math.round(w.stage)} px)`);
}
{
  // a click on a splitter with no move changes nothing (the set widths stay for a wider window)
  const sp = await page.evaluate(() => { const b = document.querySelectorAll('.jp-split')[0].getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + 200 }; });
  await page.mouse.click(sp.x, sp.y);
  await sleep(200);
  check(await page.evaluate(() => [window.jdtakeoff.prefs.leftW, window.jdtakeoff.prefs.rightW].join() === '300,480'), 'a click on a splitter changes no width');
  // a drag that widens a panel widens it (the other stays put), and stops where the sheet would go under its room
  const at = await page.evaluate(() => { const b = document.querySelectorAll('.jp-split')[0].getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + 200, w: { ...window.jdtakeoff.shownW } }; });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 20, at.y, { steps: 4 });
  const mid = await page.evaluate(() => ({ ...window.jdtakeoff.shownW }));
  await page.mouse.move(at.x + 400, at.y, { steps: 8 });
  await page.mouse.up();
  await sleep(300);
  const end = await page.evaluate(() => ({ w: { ...window.jdtakeoff.shownW }, stage: Math.round(window.jdtakeoff.view.stage.getBoundingClientRect().width) }));
  // (the sheet is at its room already: the panel dragged wider takes it from the other panel, down to its minimum)
  check(mid.left === at.w.left + 20 && mid.right === at.w.right - 20 && end.w.right === 170 && end.w.left === at.w.left + at.w.right - 170 && end.stage >= 319, `a drag in a narrow window: ${at.w.left} -> ${mid.left} -> ${end.w.left}, the other ${at.w.right} -> ${mid.right} -> ${end.w.right}, the sheet ${end.stage} px`);
}
{
  // one panel at its minimum: the other gives the rest (the hub's window is 900 wide at least)
  await page.evaluate(() => { window.jdtakeoff.prefs.leftW = 170; window.jdtakeoff.prefs.rightW = 600; });
  await page.setViewportSize({ width: 900, height: 600 });
  await sleep(500);
  const w = await page.evaluate(() => Math.round(window.jdtakeoff.view.stage.getBoundingClientRect().width));
  check(w >= 319, `a 900 px window with the panels set 170 and 600: the sheet still keeps its room (${w} px)`);
  await page.evaluate(() => { window.jdtakeoff.prefs.leftW = 300; window.jdtakeoff.prefs.rightW = 480; });
}
await page.setViewportSize({ width: 1500, height: 860 });
await sleep(300);

// ── the light theme ──
{
  // a review kept from before, with a device the AI filled in (to check until accepted) besides the run to check
  const seed = () => {
    const get = window.jdtakeoffHost.getReview;
    window.jdtakeoffHost.getReview = async (k) => (await get(k)) || { v: 1, engine: '1.0', items: { 'p0:t:0': { s: 'edited', cells: { cfm: '180' }, ai: { model: 'qwen/qwen3-vl-8b', at: '2026-10-13T08:00:00Z' }, t: '2026-10-13T08:00:00Z' } }, threads: {} };
  };
  const L = await openPage({ theme: 'light', before: seed });
  await L.page.evaluate(() => { window.jdtakeoff.run('open'); });
  await L.page.waitForFunction(() => window.jdtakeoff.model, null, { timeout: 120000 });
  await idle(L.page);
  await sleep(500);
  {
    const status = await L.page.evaluate(() => document.querySelector('.jp-status').textContent);
    check(/· 2 to check/.test(status), `a kept review with an AI answer: two to check (${status})`);
    await L.page.keyboard.press('n');
    await sleep(500);
    const one = await L.page.evaluate(() => window.jdtakeoff.rowId);
    await L.page.keyboard.press('a');
    await sleep(500);
    const two = await L.page.evaluate(() => ({ row: window.jdtakeoff.rowId, it: window.jdtakeoff.review.items['p0:t:0'] }));
    check(one === 'p0:t:0' && two.it?.s === 'accepted' && /^p0:r:/.test(two.row), `Next Check then Accept: kept, and on to the next to check (${one} -> ${two.row})`);
  }
  const t = await L.page.evaluate(() => ({ theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.querySelector('.jdtakeoff')).backgroundColor }));
  check(t.theme === 'light' && t.bg === 'rgb(223, 227, 232)', `the light theme follows Windows (${t.bg})`);
  await L.page.screenshot({ path: path.join(ROOT, 'scratch/shots/flow36-light.png') });
  if (L.logs.length) console.log(L.logs.join('\n'));
  check(!L.logs.length, 'no console errors (light)');
  await L.ctx.close();
}

await shot(page, 'end');
if (logs.length) console.log(logs.join('\n'));
check(!logs.length, 'no console errors');
await ctx.close();
await browser.close();
server.kill();
if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; } else console.log('flow36 ok');
