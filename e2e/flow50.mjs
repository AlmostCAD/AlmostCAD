// AI Fill (0.36.0), the hub's takeoff tab in the browser with the stand-in host (e2e/fixtures/jdtakeoff-host.js):
//   - REVIEW > AI Fill: the dialog (what to fill on this sheet / what to score, the model, Server…), Start
//   - the run: the worker asked one row at a time (a picture each), the rows filled marked as from the AI and still
//     to check, the busy text per row, Stop ends it with the rows so far kept, the toast with the counts
//   - Score: the rows corrected by hand asked again and scored, the score kept (aiSetEval)
//   - Server… from AI Fill writes the suite's settings (aiSetServer); no console errors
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
const shot = (page, name) => page.screenshot({ path: path.join(ROOT, `scratch/shots/flow50-${name}.png`) });
/** Where a box in sheet points is on the screen (the view's own transform). */
const screenOf = (page, box) => page.evaluate((b) => {
  const v = window.jdtakeoff.view;
  const r = v.stage.getBoundingClientRect();
  const [x, y] = v.pagePx((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
  return { x: r.left + v.tx + v.z * x, y: r.top + v.ty + v.z * y };
}, box);

const { ctx, page, logs } = await openPage({ before: () => { window.__mock.recent = [{ path: 'C:\\Jobs\\Sample Set.pdf', name: 'Sample Set.pdf', time: 1 }]; } });
await page.click('.jp-recent-item');
await page.waitForFunction(() => window.jdtakeoff.model, null, { timeout: 120000 });
await idle(page);
await sleep(600);
// a plan sheet with rows to check
await page.evaluate(() => { const a = window.jdtakeoff; const l = a.model.lists.find((x) => x.group === 'plans' && x.rows.length); return a.showList(l.id); });
await sleep(500);
// the rows AI Fill takes: those still to check (the engine's own doubt), on this sheet, with a place on it
const toCheckNow = () => page.evaluate(() => { const a = window.jdtakeoff; return a.model.lists.flatMap((l) => l.rows).filter((r) => r.page === a.sheetN && r.box && (a.review.items[r.id] ? (a.review.items[r.id].ai && a.review.items[r.id].s !== 'accepted') : r.status0 === 'check')).length; });
const before = { sheet: await page.evaluate(() => window.jdtakeoff.sheetN), toCheck: await toCheckNow() };
check(before.toCheck > 0, `a plan sheet with rows to check (${before.toCheck} on sheet ${before.sheet})`);

// ── the dialog ──
await page.evaluate(() => { window.__mock.aiModel = 'qwen/qwen3-vl-8b'; window.jdtakeoff.run('ai-fill'); });
await page.waitForSelector('.jp-dlg');
{
  const d = await page.evaluate(() => ({
    title: document.querySelector('.jp-dlg-head span').textContent, btns: [...document.querySelectorAll('.jp-dlg-btns .jp-btn')].map((b) => b.textContent),
    choices: [...document.querySelectorAll('.jp-dlg label.jp-chk')].map((l) => [l.textContent, l.querySelector('input').checked, l.querySelector('input').disabled]),
    model: document.querySelector('.jp-dlg select.jp-input').value, status: document.querySelector('.jp-dlg .jp-field small')?.textContent || '',
  }));
  check(d.title === 'AI Fill' && JSON.stringify(d.btns) === '["Start","Server…","Cancel"]', `the AI Fill dialog: Start, Server…, Cancel (${d.btns})`);
  check(/^M-101$/.test(await page.evaluate(() => document.querySelector('.jp-dlg .jp-dlg-text b').textContent)), 'the sheet named as the family names it (M-101)');
  check(d.choices.length === 2 && new RegExp(`Fill the ${before.toCheck} rows? still to check on this sheet`).test(d.choices[0][0]) && d.choices[0][1] === true, `fill this sheet's rows, picked (${d.choices[0][0]})`);
  check(/Score it on the rows you corrected \(none yet/.test(d.choices[1][0]) && d.choices[1][2] === true && await page.evaluate(() => document.querySelectorAll('.jp-dlg label.jp-chk')[1].classList.contains('tk-off')), `no corrections yet: Score is greyed with its words (${d.choices[1][0]})`);
  check(d.model === 'qwen/qwen3-vl-8b' && /1 model \(1 text embedding model left out/.test(d.status), `the worker model, the embedding model left out (${d.status})`);
  await shot(page, 'dialog');
}
// Server… from here writes the suite's settings
await page.click('.jp-dlg-btns .jp-btn:has-text("Server…")');
await page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'AI Server');
await page.fill('.jp-dlg input.jp-input', '192.168.1.20:4321');
await page.click('.jp-dlg .jp-btn.primary');
await page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'AI Fill', null, { timeout: 5000 });
check(await page.evaluate(() => window.__mock.calls.some((c) => c[0] === 'aiSetServer' && c[1] === '192.168.1.20' && c[2] === 4321) && window.__mock.prefs.aiHost === '192.168.1.20'), 'Server… keeps the machine:port for every program and this tab');
check(await page.evaluate(() => /the AI server at 192.168.1.20:4321/.test(document.querySelector('.jp-dlg .jp-field small')?.textContent || '')), 'the dialog says where it asks now');

// ── the run: every row of the sheet asked, filled, marked as from the AI ──
await page.evaluate(() => { window.__mock.aiAnswer = { values: { type: 'B', cfm: '275', room: '', vav: '', size: '12x10', sys: 'SA', len: '', to: '' }, sure: true, note: '' }; window.__mock.aiSlow = 150; });
await page.click('.jp-dlg .jp-btn.primary');
await page.waitForSelector('.jp-busy', { timeout: 10000 });
const busyText = await page.evaluate(() => document.querySelector('.jp-busy-box span')?.textContent || '');
check(/^AI Fill: .+ \(1 of \d+\)…$/.test(busyText), `the busy text names the row and the count (${busyText})`);
check(await page.evaluate(() => document.querySelector('.jp-busy .jp-btn')?.textContent === 'Stop'), 'Stop is there');
await idle(page);
{
  const r = await page.evaluate(() => {
    const a = window.jdtakeoff;
    const asks = window.__mock.calls.filter((c) => c[0] === 'aiAsk').length;
    const items = Object.values(a.review.items);
    return { asks, fromAi: items.filter((it) => it.ai && it.s === 'edited').length, toasts: [...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('|'), stillToCheck: a.model.lists.flatMap((l) => l.rows).filter((rr) => rr.page === a.sheetN && rr.box).every((rr) => a.review.items[rr.id]?.ai) };
  });
  check(r.asks >= before.toCheck, `every row to check was asked (${r.asks} asks for ${before.toCheck} rows)`);
  check(r.fromAi >= 1 && /Filled \d+ rows?.*: check them, then Accept/.test(r.toasts), `the rows filled, marked as from the AI, the toast counts them (${r.toasts})`);
  await shot(page, 'filled');
}
// the filled rows still say "to check" and name the AI
{
  const card = await page.evaluate(() => { const a = window.jdtakeoff; const id = Object.keys(a.review.items).find((k) => a.review.items[k].ai); a.pickRow(id); return new Promise((res) => setTimeout(() => res(document.querySelector('.tk-card')?.textContent || ''), 300)); });
  check(/values from the AI: check them, then Accept/.test(card), 'a filled row stays to check and names the AI');
}

// ── Stop part way: the rows so far kept ──
await page.evaluate(() => { const a = window.jdtakeoff; for (const k of Object.keys(a.review.items)) a.resetRow(k); window.__mock.aiSlow = 20000; window.__mock.calls.length = 0; window.jdtakeoff.run('ai-fill'); });
await page.waitForSelector('.jp-dlg');
await page.click('.jp-dlg .jp-btn.primary');
await page.waitForSelector('.jp-busy .jp-btn', { timeout: 10000 });
await sleep(800);
await page.click('.jp-busy .jp-btn');
await idle(page);
check(await page.evaluate(() => window.__mock.calls.some((c) => c[0] === 'aiCancel') && /AI Fill stopped: the rows done so far are kept/.test([...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('|'))), 'Stop: said, the rows so far kept');

// ── Score: a row corrected by hand, the AI asked it again ──
await page.evaluate(() => { const a = window.jdtakeoff; for (const k of Object.keys(a.review.items)) a.resetRow(k); window.__mock.aiSlow = 0; window.__mock.calls.length = 0; });
await page.evaluate(() => { const a = window.jdtakeoff; const rows = a.model.lists.flatMap((l) => l.rows).filter((r) => r.page === a.sheetN && r.box && r.fields.some((f) => f.key === 'cfm')); window.__scoreRow = rows[0].id; return a.pickRow(rows[0].id); });
await sleep(300);
await page.keyboard.press('F2');
await page.waitForSelector('.jp-dlg');
await page.fill('.jp-dlg .jp-field:has-text("CFM") input', '275');
await page.click('.jp-dlg .jp-btn.primary');
await sleep(400);
check(await page.evaluate(() => { const it = window.jdtakeoff.review.items[window.__scoreRow]; return !!it && it.s === 'edited' && !it.ai && it.cells.cfm === '275'; }), 'a row corrected by hand (CFM 275)');
await page.evaluate(() => { window.__mock.aiAnswer = { values: { type: 'B', cfm: '275', room: '', vav: '' }, sure: true, note: '' }; window.jdtakeoff.run('ai-fill'); });
await page.waitForSelector('.jp-dlg');
{
  const d = await page.evaluate(() => [...document.querySelectorAll('.jp-dlg label.jp-chk')].map((l) => [l.textContent, l.querySelector('input').disabled]));
  check(/Score it on the 1 row you corrected yourself/.test(d[1][0]) && d[1][1] === false, `Score offered for the corrected row (${d[1][0]})`);
  await page.click('.jp-dlg label.jp-chk >> nth=1');
  await page.click('.jp-dlg .jp-btn.primary');
}
await page.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'AI Score', null, { timeout: 30000 });
{
  const d = await page.evaluate(() => ({ lead: document.querySelector('.jp-dlg .jp-dlg-text b')?.textContent || '', rows: document.querySelectorAll('.jp-dlg .jp-mrow').length, btns: [...document.querySelectorAll('.jp-dlg-btns .jp-btn')].map((b) => b.textContent) }));
  check(/read 1 of 1 corrected value right/.test(d.lead) && d.rows === 1, `the score: 1 of 1 right, the row listed (${d.lead})`);
  const shown = await page.evaluate(() => { const o = window.__mock.lastAsk; const t = o.messages[1].content.find((c) => c.type === 'text').text; return /What the takeoff program read \(may be wrong\): (\{.*?\})/.exec(t)?.[1] || ''; });
  check(shown && !/"cfm":"275"/.test(shown), `the score shows the worker the engine's reading, never the correction (${shown})`);
  check(JSON.stringify(d.btns) === '["Keep This Score","Close"]', 'Keep This Score / Close');
  await shot(page, 'score');
  await page.click('.jp-dlg .jp-btn.primary');
  await sleep(300);
  check(await page.evaluate(() => window.__mock.calls.some((c) => c[0] === 'aiSetEval' && c[1] === 1 && c[2] === 1)), 'the score kept with the Local AI settings');
}

await shot(page, 'end');
if (logs.length) console.log(logs.join('\n'));
check(!logs.length, 'no console errors');
await ctx.close();
await browser.close();
server.kill();
if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; } else console.log('flow50 ok');
