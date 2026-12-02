// AlmostTakeoff's Layers (0.32.0), in the browser with the stand-in host (e2e/fixtures/jdtakeoff-host.js):
//   - a plan sheet on show: the Layers section (Show as layers, Color by layer); on a schedule sheet it is not there
//   - Show as layers: the sheet sorted (busy), the tree with its counts (ductwork by system, air devices, tags, text...),
//     the sheet drawn from its own lines (view.layered), the whole-sheet picture and the sharp tile
//   - a layer's box: hidden (its children follow, the review keeps it); a child back brings its parent; Show all
//   - Color by layer; a click names the line or word under it (the caption, the list); a right click: Hide, Mark as…
//     (the review keeps the mark, the counts move); the fold caret
//   - another sheet: the layers go with the sheet (a schedule sheet draws pdf.js's picture); back: kept, no re-sort
//   - Read Again brings the layers' state back; no console errors
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIX = { 'Sample Set.pdf': path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf') };
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.join(ROOT, 'scratch/shots'), { recursive: true });

const ctx = await browser.newContext({ viewport: { width: 1500, height: 860 }, colorScheme: 'dark', deviceScaleFactor: 1 });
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
await page.addInitScript(() => { window.__mock.recent = [{ path: 'C:\\Jobs\\Sample Set.pdf', name: 'Sample Set.pdf', time: 1 }]; });
await page.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
await page.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
const idle = () => page.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 120000 });
const shot = (name) => page.screenshot({ path: path.join(ROOT, `scratch/shots/flow45-${name}.png`) });
const layersEl = () => page.evaluate(() => {
  const rows = [...document.querySelectorAll('.tk-layer')].map((r) => ({ id: r.dataset.layer, depth: +r.dataset.depth, on: r.querySelector('input').checked, disabled: r.querySelector('input').disabled, n: r.querySelector(':scope > span:last-child').textContent, selected: r.classList.contains('selected'), off: r.classList.contains('off'), fold: r.querySelector('button.tk-fold')?.textContent || '' }));
  const tools = [...document.querySelectorAll('.tk-layer-tools label')].map((l) => [l.textContent, l.querySelector('input').checked, l.querySelector('input').disabled]);
  const a = window.jdtakeoff;
  return { rows, tools, layered: !!a.view.layered, cacheN: a.layers.cache.size, state: a.review?.layers || null, caption: document.querySelector('.tk-caption')?.textContent || '', foot: document.querySelector('.tk-layer-foot')?.textContent || '', ident: a.layers.ident ? { cls: a.layers.ident.hit.cls, kind: a.layers.ident.hit.kind } : null };
});
/** Where a sheet point is on the screen. */
const screenOf = (x, y) => page.evaluate(([x, y]) => {
  const v = window.jdtakeoff.view;
  const r = v.stage.getBoundingClientRect();
  const [vx, vy] = v.pagePx(x, y);
  return { x: r.left + v.tx + v.z * vx, y: r.top + v.ty + v.z * vy };
}, [x, y]);

// ── the set read, the plan sheet picked ──
await page.click('.jp-recent-item');
await page.waitForFunction(() => window.jdtakeoff.model, null, { timeout: 120000 });
await idle();
await sleep(500);
{
  const L = await layersEl();
  check(L.tools.length === 0, 'a schedule sheet on show: no Layers section');
}
await page.click('.tk-sheet[data-n="2"]');
await sleep(800);
{
  const L = await layersEl();
  check(L.tools.length === 2 && L.tools[0][0] === 'Show as layers' && !L.tools[0][1] && L.tools[1][0] === 'Color by layer' && L.tools[1][2], `the plan sheet: the Layers section with its two switches, Color off until layers are on (${JSON.stringify(L.tools)})`);
  check(L.rows.length === 0 && !L.layered, 'off: no tree, pdf.js\'s picture');
  check(await page.evaluate(() => /Turn on Show as layers/.test(document.querySelector('.tk-found').textContent)), 'the words say how to sort the sheet');
}

// ── Show as layers ──
await page.locator('.tk-layer-tools label:has-text("Show as layers") input').check();
await idle();
await sleep(1200);
let tree;
{
  const L = await layersEl();
  tree = L.rows;
  const ids = tree.map((r) => r.id);
  check(L.layered && L.cacheN === 1 && L.state?.on === true, `on: the sheet drawn by layers, one sheet sorted, kept in the review (${L.cacheN}, ${JSON.stringify(L.state)})`);
  check(ids.includes('duct') && ids.includes('device') && ids.includes('tag') && ids.includes('text') && ids.includes('sheet'), `the tree: ductwork, air devices, tags, text, the sheet (${ids.join(' ')})`);
  check(tree.some((r) => r.id === 'duct.SA' && r.depth === 1 && +r.n.replace(/,/g, '') > 0), `supply ducts under Ductwork with a count (${tree.find((r) => r.id === 'duct.SA')?.n})`);
  check(tree.every((r) => r.on && !r.off), 'every layer on');
  check(/by what was read/.test(L.foot) && /by pen and shape/.test(L.foot), `the foot says how many each tier sorted (${L.foot})`);
  check(!tree.some((r) => r.id === 'other'), 'nothing unclassified');
  check(L.tools[1][2] === false, 'Color by layer can be switched now');
  // the base picture and the tile are the page's own drawing (a canvas each)
  check(await page.evaluate(() => !!document.querySelector('.tk-paper canvas.jp-base') && window.jdtakeoff.view.layered.cls.paths.length > 0), 'the whole-sheet picture drawn from the lines');
}
await shot('on');

// ── a layer hidden: its children follow; back by a child; Show all ──
await page.locator('.tk-layer[data-layer="tag"] input').uncheck();
await sleep(500);
{
  const L = await layersEl();
  const tag = L.rows.find((r) => r.id === 'tag'), kid = L.rows.find((r) => r.id.startsWith('tag.'));
  check(tag && !tag.on && tag.off && kid && !kid.on && kid.off && kid.disabled, `Tags hidden: its children off and greyed (${JSON.stringify(kid)})`);
  check(L.state.hidden.length === 1 && L.state.hidden[0] === 'tag', `the review keeps the hidden layer (${L.state.hidden})`);
  check(L.layered, 'the sheet drawn again without them');
}
// a child back: its parent comes back with it
await page.evaluate(() => window.jdtakeoff.setLayerHidden('tag.size', false));
await sleep(400);
{
  const L = await layersEl();
  check(L.state.hidden.length === 0 && L.rows.find((r) => r.id === 'tag').on, 'a child shown again brings its parent back');
}
await page.locator('.tk-layer[data-layer="duct.SA"] input').uncheck();
await page.locator('.tk-layer[data-layer="text"] input').uncheck();
await sleep(400);
check((await layersEl()).state.hidden.sort().join(',') === 'duct.SA,text', 'two layers hidden, kept');
await page.click('.tk-layer-foot button');
await sleep(400);
{
  const L = await layersEl();
  check(L.state.hidden.length === 0 && L.rows.every((r) => r.on), 'Show All: every layer on again');
}
// off: the one identified goes from the caption
await page.locator('.tk-layer-tools label:has-text("Show as layers") input').uncheck();
await sleep(500);
check(!(await layersEl()).ident && !/right-click/.test((await layersEl()).caption), 'layers off: nothing identified any more');
await page.locator('.tk-layer-tools label:has-text("Show as layers") input').check();
await idle();
await sleep(600);

// ── Color by layer; identify; the right-click menu; Mark as… ──
await page.locator('.tk-layer-tools label:has-text("Color by layer") input').check();
await sleep(500);
check((await layersEl()).state.colour === true && await page.evaluate(() => window.jdtakeoff.view.layered.colour === true), 'Color by layer: on, in the review and on the sheet');
const word = await page.evaluate(() => { const a = window.jdtakeoff; const ld = a.layeredOf(a.sheetN); const w = ld.words.find((q) => /^[A-Z][A-Z]+$/.test(q.t) && q.size > 4) || ld.words[0]; return { t: w.t, cx: w.cx, cy: w.cy }; });
{
  const at = await screenOf(word.cx, word.cy);
  await page.mouse.click(at.x, at.y);
  await sleep(500);
  const L = await layersEl();
  check(L.ident?.kind === 'word' && new RegExp(`${L.ident.cls.replace('.', '\\.')}|a word`).test(L.caption) && /a word; right-click/.test(L.caption), `a click names the word under it (${word.t}: ${L.ident?.cls}; ${L.caption})`);
  check(L.rows.some((r) => r.selected && r.id === L.ident.cls), 'its layer is marked in the list');
  check(await page.evaluate(() => document.querySelectorAll('.tk-ui rect.jp-sn-box.title').length === 1), 'the word outlined on the sheet');
  // the menu
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await sleep(400);
  const items = await page.evaluate(() => [...document.querySelectorAll('.jp-menu .jp-menu-item, .jp-menu .jp-menu-head')].map((e) => e.textContent.trim()));
  check(items.length === 5 && /a word$/.test(items[0]) && /^Hide /.test(items[1]) && /^Mark As…/.test(items[2]) && items[3] === 'Show All Layers' && items[4] === 'Read a Duct Plan Here…', `the right-click menu: the layer, Hide, Mark As…, Show All Layers, and (0.68.0) Read a Duct Plan Here… (${items.join(' | ')})`);
  await page.locator('.jp-menu-item:has-text("Mark as")').hover();
  await sleep(300);
  const subN = await page.locator('.jp-menu.sub .jp-menu-item').count();
  check(subN > 10 && subN < 20, `Mark As… lists the top-level layers, the parents opening (${subN})`);
  await page.locator('.jp-menu.sub .jp-menu-item:has-text("Text")').first().hover();
  await sleep(300);
  await page.locator('.jp-menu.sub .jp-menu.sub .jp-menu-item:has-text("Dimension text")').click();
  await sleep(600);
  const L2 = await layersEl();
  const m = L2.state.marks?.['2'] || [];
  check(m.length === 1 && m[0].k === 'w' && m[0].c === 'text.dim' && m[0].was === L.ident.cls && m[0].fp.startsWith(`${word.t}@`), `the mark kept in the review, with the word it names (${JSON.stringify(m)})`);
  check(L2.ident?.cls === 'text.dim' && /Dimension text/.test(L2.caption), `the caption and the list follow (${L2.caption})`);
  const was = tree.find((r) => r.id === 'text.dim')?.n || '0';
  check(+(L2.rows.find((r) => r.id === 'text.dim')?.n || 0) === +was + 1, `the counts moved (Dimension text ${was} -> ${L2.rows.find((r) => r.id === 'text.dim')?.n})`);
  check(await page.evaluate(() => /Marked as Dimension text/.test([...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('|'))), 'it says so');
  // the same word marked back as it was: no mark left
  await page.evaluate((cls) => window.jdtakeoff.markLayer(2, window.jdtakeoff.layers.ident.hit, cls), L.ident.cls);
  await sleep(300);
  check(((await layersEl()).state.marks?.['2'] || []).length === 0, 'marked back as read: the mark goes');
  // Hide from the menu
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await sleep(300);
  await page.locator('.jp-menu-item:has-text("Hide ")').click();
  await sleep(400);
  const L3 = await layersEl();
  check(L3.state.hidden.length === 1 && L3.state.hidden[0] === L.ident.cls, `Hide from the menu hides that layer (${L3.state.hidden})`);
  await page.click('.tk-layer-foot button');
  await sleep(300);
}
await shot('coloured');

// ── the fold caret ──
{
  await page.click('.tk-layer[data-layer="tag"] button.tk-fold');
  await sleep(300);
  const L = await layersEl();
  check(!L.rows.some((r) => r.id.startsWith('tag.')) && L.rows.find((r) => r.id === 'tag').fold === '▸', 'Tags folded: its children out of the list');
  await page.click('.tk-layer[data-layer="tag"] button.tk-fold');
  await sleep(300);
  check((await layersEl()).rows.some((r) => r.id.startsWith('tag.')), 'unfolded again');
}

// ── another sheet, and back ──
await page.click('.tk-sheet[data-n="1"]');
await sleep(800);
{
  const L = await layersEl();
  check(!L.layered && L.tools.length === 2 && L.rows.length === 0, 'a schedule sheet: pdf.js\'s picture, the switches stay, no tree');
  check(await page.evaluate(() => !!document.querySelector('.tk-paper canvas.jp-base')), 'its picture drawn');
}
await page.click('.tk-sheet[data-n="2"]');
await sleep(800);
{
  const L = await layersEl();
  check(L.layered && L.cacheN === 1 && L.rows.length > 10, 'back on the plan: by layers again, from what was sorted (no second sort)');
}
// a row picked in the list does not sort or draw the sheet again
{
  const seq0 = await page.evaluate(() => window.jdtakeoff.view.seq);
  await page.click('.jp-ml-row');
  await sleep(500);
  const seq1 = await page.evaluate(() => window.jdtakeoff.view.seq);
  check(seq1 === seq0 && (await layersEl()).layered, `a row picked: the sheet by layers stays as drawn (${seq0} -> ${seq1})`);
}

// ── Read Again keeps the layers' state ──
await page.locator('.tk-layer[data-layer="text"] input').uncheck();
await sleep(300);
await page.evaluate(() => { window.jdtakeoff.run('reread'); });
await idle();
await sleep(800);
await page.click('.tk-sheet[data-n="2"]');
await idle();
await sleep(1200);
{
  const L = await layersEl();
  check(L.state?.on === true && L.state.colour === true && L.state.hidden.join(',') === 'text', `Read Again: on, coloured, Text hidden as before (${JSON.stringify(L.state)})`);
  check(L.layered && L.rows.find((r) => r.id === 'text')?.off, 'the plan sheet by layers again with Text off');
}
// off again: pdf.js's picture
await page.locator('.tk-layer-tools label:has-text("Show as layers") input').uncheck();
await sleep(600);
check(!(await layersEl()).layered, 'Show as layers off: pdf.js\'s picture again');

await shot('end');
if (logs.length) console.log(logs.join('\n'));
check(!logs.length, 'no console errors');
await ctx.close();
await browser.close();
server.kill();
if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; } else console.log('flow45 ok');
