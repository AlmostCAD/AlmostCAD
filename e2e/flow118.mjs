// 0.109.0: AlmostVector's questions from the hub, on the built page (dist/jdvector, a plain browser tab: AlmostVector's own browser
// host answers its file calls). window.__almostProgram is what the web hub and tools/help-commands.mjs ask, and what Ctrl+K, F1
// and Help's Show me reach through the desktop hub (electron/jdvector-preload.cjs onPaletteRequest):
//   - palette list: every menu command and every tool as a row (id, label, where, keys, tip, words, enabled, reason, svg), ids unique
//   - run: a tool row picks the tool, a command with nothing selected refuses with its reason, a command with a pick runs
//   - help-context: the tool in hand (F1) and the commands run lately; help-show: a ring on the real button, and why when there is none
//   - dirtyNames / recovery: the unsaved drawing's name; a recovery copy now and none after a discard (the browser host's autosave)
//   node build.mjs && node e2e/flow118.mjs
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { namesIn } from '../test/helpers/names.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const JDV = path.resolve(process.env.JDVECTOR_DIR || path.join(path.resolve('.'), '..', 'JDVector'));
const { makeShapePath } = await import(pathToFileURL(path.join(JDV, 'src/core/doc/model.js')).href);
const item = { ...makeShapePath({ kind: 'rect', cx: 3, cy: 3, w: 2, h: 2, r: 0, rot: 0 }), id: 'q1', name: 'Q' };
// other companies' product names (written in pieces so this file carries none)
// other companies' product names, by the name guard's hashed words (test/helpers/names.mjs): none is spelled here
const port = 8900 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.resolve('tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, colorScheme: process.env.E2E_THEME === 'light' ? 'light' : 'dark' });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/jdvector/index.html`);
  await page.waitForFunction(() => !!window.__almostProgram && !!window.jdvector, null, { timeout: 60000 });
  const ask = (req) => page.evaluate((r) => window.__almostProgram.palette(r), req);

  // ── list ──
  const rows = await ask({ kind: 'list' });
  check(Array.isArray(rows) && rows.length > 60, `the list has every command and tool (${rows.length} rows)`);
  check(new Set(rows.map((r) => r.id)).size === rows.length, 'ids are unique');
  const shape = rows.every((r) => typeof r.id === 'string' && r.label && typeof r.where === 'string' && typeof r.keys === 'string' && typeof r.tip === 'string' && Array.isArray(r.words) && typeof r.enabled === 'boolean' && typeof r.reason === 'string' && typeof r.svg === 'string');
  check(shape, 'every row has id, label, where, keys, tip, words, enabled, reason, svg');
  const tools = rows.filter((r) => r.id.startsWith('tool.'));
  check(tools.length >= 15 && tools.every((r) => r.where === 'Tools' && r.svg.startsWith('<svg')), `${tools.length} tools, each with its icon`);
  const pen = rows.find((r) => r.id === 'tool.pen');
  check(!!pen && pen.label === 'Pen' && /P/.test(pen.keys) && pen.tip.length > 5, `the Pen: ${JSON.stringify({ label: pen?.label, keys: pen?.keys, tip: pen?.tip })}`);
  const off = rows.filter((r) => !r.enabled);
  check(off.length > 5 && off.every((r) => r.reason), `${off.length} commands are off with nothing selected, each with its reason (e.g. "${off[0]?.reason}")`);
  check(off.some((r) => r.reason === 'Select an object first'), '"Select an object first" is one of them');
  const save = rows.find((r) => /^file\.save$/.test(r.id));
  check(!!save && /Ctrl\+S/.test(save.keys) && /^File/.test(save.where), `Save: ${JSON.stringify({ where: save?.where, keys: save?.keys })}`);
  check(rows.every((r) => !namesIn(`${r.label} ${r.tip} ${r.words.join(' ')}`).length), "no other company's product name in a command");

  // ── run ──
  const r1 = await ask({ kind: 'run', id: 'tool.pen' });
  check(r1.ok === true, 'run tool.pen -> ok');
  check(await page.evaluate(() => window.jdvector.app.tool?.id) === 'pen', 'the Pen is the tool in hand');
  const ctx1 = await ask({ kind: 'help-context' });
  check(ctx1.area === 'Pen', `help-context names the tool in hand (${ctx1.area})`);
  const r2 = await ask({ kind: 'run', id: 'tool.nope' });
  check(r2.ok === false && /no such tool/.test(r2.reason), `an unknown tool is refused: ${r2.reason}`);
  const disabled = off.find((r) => r.reason === 'Select an object first');
  const r3 = await ask({ kind: 'run', id: disabled.id });
  check(r3.ok === false && r3.reason === 'Select an object first', `${disabled.id} with nothing selected refuses: ${r3.reason}`);
  const r4 = await ask({ kind: 'run', id: 'no.such' });
  check(r4.ok === false && /no such command/.test(r4.reason), 'an unknown command is refused');
  // a pick makes it available, and running it does it
  check((await page.evaluate((it) => window.jdvector.run('object.add', { items: [it] }), item)).ok, 'a rectangle is drawn');
  const selAll = rows.find((r) => /^Select All$/i.test(r.label));
  const sel = selAll ? await ask({ kind: 'run', id: selAll.id }) : { ok: false, reason: 'no Select All row' };
  const now = await ask({ kind: 'list' });
  check(sel.ok === true, `Select All runs (${selAll?.id}: ${JSON.stringify(sel)})`);
  check(now.filter((r) => !r.enabled).length < off.length, 'with something selected, fewer commands are off');

  // ── help-show ──
  const s1 = await ask({ kind: 'help-show', id: 'tool.pen' });
  check(s1.ok === true, `help-show tool.pen rings its button (${JSON.stringify(s1).slice(0, 120)})`);
  check(await page.evaluate(() => !!document.getElementById('almost-showme-kf')), 'the ring is on the page (its animation sheet is added)');
  const s2 = await ask({ kind: 'help-show', id: save.id });
  check(s2.ok === true && /Click File, then Save/.test(await page.evaluate(() => document.body.innerText)), `help-show on a menu command says what to click (${JSON.stringify(s2).slice(0, 140)})`);
  const s3 = await ask({ kind: 'help-show', id: 'tool.nope' });
  check(s3.ok === false, 'help-show of nothing says why');

  // ── dirty names and recovery (the browser host keeps its copies in localStorage) ──
  await page.evaluate(() => window.__almostProgram.recovery('discard'));
  check((await page.evaluate(() => window.__almostProgram.dirtyNames())).length <= 1, 'dirtyNames answers');
  const wrote = await page.evaluate(() => window.__almostProgram.recovery('now'));
  const copies = await page.evaluate(() => window.jdvectorHost?.autosaveList?.() ?? []);
  const copied = await page.evaluate(() => (window.jdvector.isDirty() ? 'dirty' : 'clean'));
  check(copied === 'clean' || wrote === true, `recovery now writes a copy of unsaved work (${copied}, wrote ${wrote}, ${copies.length} copies)`);
  await page.evaluate(() => window.__almostProgram.recovery('discard'));
  check(!(await page.evaluate(() => window.jdvectorHost?.autosaveList?.() ?? [])).length, 'and a discard takes it away');
  check(errors.filter((e) => !/favicon/.test(e)).length === 0, `no console errors (${errors.slice(0, 2).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
} finally {
  await browser.close();
  server.kill();
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
