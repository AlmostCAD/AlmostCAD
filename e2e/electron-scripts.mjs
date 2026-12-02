// Scripts and add-ins (0.113.0 c115a) in the real desktop app: Electron AlmostCAD on a throw-away profile.
//   - the first start puts the two samples in <user data>\Scripts and AddIns (with .seeded.json); a second start does
//     not put a removed one back
//   - a script written into the folder by hand is listed and runs (the page's blob Worker under the page's own policy:
//     the script's code runs, the network calls are not there), its changes one undo step
//   - Edit starts the person's editor on the file (JDCAD_SCRIPT_EDITOR: a stand-in that writes down what it was given)
//   - Remove takes the folder out (the Recycle Bin, or the .Removed folder where there is none)
//   - the AI's scripts tool lists them
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-scripts.mjs     (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-scripts-profile-'));
const folder = path.join(profile, 'Scripts and AddIns');
const marker = path.join(profile, 'editor-was-given.txt');
const editor = path.join(profile, 'editor.sh');
fs.writeFileSync(editor, `#!/bin/sh\nprintf '%s' "$1" > '${marker}'\n`);
fs.chmodSync(editor, 0o755);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
async function waitFor(fn, ms, what) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(250)) { const v = await fn(); if (v) return v; }
  throw new Error(`timeout: ${what}`);
}

async function start() {
  const port = 9400 + Math.floor(Math.random() * 400);
  const p = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${port}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, JDCAD_DOCUMENTS_DIR: path.join(profile, 'Documents'), JDCAD_SCRIPT_EDITOR: editor }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.log = '';
  p.stdout.on('data', (d) => { p.log += d; });
  p.stderr.on('data', (d) => { p.log += d; });
  const browser = await waitFor(async () => { try { return await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch { return null; } }, 60000, 'CDP');
  const page = await waitFor(async () => {
    for (const c of browser.contexts()) for (const pg of c.pages()) { try { if (await pg.evaluate(() => !!window.jdcad?.scripting)) return pg; } catch { /* not ours */ } }
    return null;
  }, 90000, 'the AlmostCAD page');
  await page.waitForFunction(() => window.jdcad.bootDone && !document.getElementById('app').classList.contains('booting'), null, { timeout: 90000 });
  return { p, browser, page };
}

let run = null;
try {
  run = await start();
  const { page } = run;
  await waitFor(() => fs.existsSync(path.join(folder, '.seeded.json')), 30000, 'the samples');
  check(fs.existsSync(path.join(folder, 'Bolt Circle', 'manifest.json')) && fs.existsSync(path.join(folder, 'Plate Marker', 'Plate Marker.js')), `the samples in ${folder}`);
  // a script written by hand into the folder
  fs.mkdirSync(path.join(folder, 'Disk Script'));
  fs.writeFileSync(path.join(folder, 'Disk Script', 'manifest.json'), JSON.stringify({ name: 'Disk Script', description: 'made on disk' }));
  fs.writeFileSync(path.join(folder, 'Disk Script', 'Disk Script.js'), `async function run() {
  await almost.parameters.set('DA', '2 in');
  await almost.parameters.set('DB', 'DA * 2');
  return [typeof fetch, typeof XMLHttpRequest, typeof importScripts, (await almost.evaluate('DB'))].join(' ');
}\n`);
  const list = await page.evaluate(async () => (await window.jdcad.scripting.list()).map((i) => `${i.name}:${i.type}:${i.missing ? 'missing' : 'ok'}`));
  check(list.join() === 'Bolt Circle:addin:ok,Disk Script:script:ok,Plate Marker:addin:ok', `listed from the folder (${list.join(', ')})`);
  const n0 = await page.evaluate(() => window.jdcad.doc.history.undoStack.length);
  const r = await page.evaluate(async () => { try { return { ok: true, ...(await window.jdcad.scripting.runScript('Disk Script')) }; } catch (e) { return { ok: false, error: e.message }; } });
  check(r.ok && r.value === 'undefined undefined undefined 4', `it runs in the sandbox, no network inside (${JSON.stringify(r)})`);
  const labels = await page.evaluate(() => window.jdcad.doc.history.undoStack.map((s) => s.label));
  check(labels.length === n0 + 1 && labels.at(-1) === 'Disk Script', `one undo step (${labels.slice(n0).join(', ')})`);
  // Edit: the person's editor on the file
  const ed = await page.evaluate(() => window.jdcadHost.scriptsEdit({ name: 'Disk Script', file: 'Disk Script.js' }));
  await waitFor(() => fs.existsSync(marker), 10000, 'the editor').catch(() => {});
  check(ed?.opened && fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === path.join(folder, 'Disk Script', 'Disk Script.js'), `Edit starts the editor on the file (${JSON.stringify(ed)})`);
  const out = await page.evaluate(() => window.jdcadHost.scriptsRead({ name: 'Disk Script', file: '../Bolt Circle/manifest.json' }).then(() => 'read', (e) => e.message));
  check(/outside/.test(out), `nothing outside a script's folder is read (${out})`);
  // the AI's tool
  const t = await page.evaluate(() => window.jdcad.automation.call('scripts', { action: 'list' }));
  check(t.ok && t.result.folder === folder && t.result.scripts.length === 1 && t.result.add_ins.length === 2, `the scripts tool lists them (${JSON.stringify(t).slice(0, 200)})`);
  // Remove: never gone for good
  const rm = await page.evaluate(() => window.jdcadHost.scriptsRemove({ name: 'Plate Marker' }));
  check(!fs.existsSync(path.join(folder, 'Plate Marker')) && (rm.trashed || fs.existsSync(rm.movedTo)), `Remove takes it out of the folder, kept (${JSON.stringify(rm)})`);
  run.p.kill('SIGKILL');
  await run.browser.close().catch(() => {});
  await sleep(1500);
  // a second start: the removed sample stays removed
  run = await start();
  await sleep(3000);
  check(!fs.existsSync(path.join(folder, 'Plate Marker')), 'a second start does not put the removed sample back');
  check(run.p.log.split('\n').filter((l) => /scripts/i.test(l) && /error/i.test(l)).length === 0, 'no scripts errors in the log');
} catch (e) {
  check(false, `electron-scripts threw: ${e.stack || e}${run ? `\n${run.p.log.slice(-2000)}` : ''}`);
} finally {
  if (run) { run.p.kill('SIGKILL'); await run.browser.close().catch(() => {}); }
  fs.rmSync(profile, { recursive: true, force: true });
  console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
  process.exit(failed ? 1 : 0);
}
