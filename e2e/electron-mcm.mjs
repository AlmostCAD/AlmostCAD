// Insert McMaster-Carr Part through the real desktop shell: Electron JDCAD (throw-away profile) with its Downloads
// folder pointed at a temporary folder (JDCAD_DOWNLOADS_DIR). The main process lists the folder (a part downloaded
// earlier is found from its number), reads the file (cad:read), watches the folder while the dialog is open (a download
// that finishes — written as .crdownload, then renamed, like Chrome — is picked up, a zip's STEP read from it) and stops
// watching when it closes. The STEP files are made here (none is fetched from McMaster-Carr). Never clicks Open on
// McMaster-Carr (that would start a real web browser).
//   xvfb-run -a node e2e/electron-mcm.mjs        (needs `node build.mjs` first)
//   JDCAD_APP_PATH=release/AlmostCAD-win32-x64/resources/app.asar xvfb-run -a node e2e/electron-mcm.mjs   (the packaged app)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { initOCC } from '../src/kernel/occ.js';
import { makeZip } from '../src/io/zip.js';
import * as F from './mcm-fixtures.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9800 + Math.floor(Math.random() * 150);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-mcm-profile-'));
const dl = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-mcm-downloads-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };

await initOCC(path.join(ROOT, 'node_modules/replicad-opencascadejs/dist/replicad_single.wasm'));
const SHCS = await F.stepOf(F.shcs(), { axis: 'Y', unit: 'MM' });
const NUT = await F.stepOf(F.hexNut(), {});
// a part downloaded earlier (an hour ago)
const old = path.join(dl, '91251A540_Black-Oxide Alloy Steel Socket Head Screw.STEP');
fs.writeFileSync(old, SHCS);
fs.utimesSync(old, Date.now() / 1000 - 3600, Date.now() / 1000 - 3600);
fs.writeFileSync(path.join(dl, 'invoice.pdf'), 'not a part');

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], {
  env: { ...process.env, JDCAD_USER_DATA: profile, XDG_CONFIG_HOME: path.join(profile, 'xdg'), JDCAD_DOWNLOADS_DIR: dl },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
proc.stdout.on('data', (d) => { log += d; });
proc.stderr.on('data', (d) => { log += d; });
let browser = null;
try {
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok; } catch { /* not yet */ } if (!up) await sleep(500); }
  if (!check(up, 'Electron JDCAD started')) throw new Error(log.slice(-1500));
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`);
  const ctx = browser.contexts()[0];
  // the hub: AlmostCAD's page loads behind the loading screen; open its tab so it shows (and renders) like a user's would
  const pageOf = async (re) => { for (let i = 0; i < 240; i++) { const p = ctx.pages().find((x) => re.test(x.url())); if (p) return p; await sleep(250); } throw new Error(`no page ${re}`); };
  const hubPage = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  await hubPage.waitForFunction(() => !!window.jdhub, null, { timeout: 60000 });
  await hubPage.evaluate(() => window.jdhub.open('jdcad'));
  const page = await pageOf(/^app:\/\/jdcad\/index\.html/);
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.waitForFunction(() => window.jdcad && !document.getElementById('app').classList.contains('booting'), null, { timeout: 120000 });
  await page.waitForTimeout(500);
  const status = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .fpanel-body > div:not(.drow):not(.dgroup)')].filter((d) => d.style.display !== 'none').pop()?.textContent || '');
  const waitStatus = (re, ms = 20000) => page.waitForFunction((s) => new RegExp(s).test([...document.querySelectorAll('.cmd-dialog .fpanel-body > div:not(.drow):not(.dgroup)')].filter((d) => d.style.display !== 'none').pop()?.textContent || ''), re.source, { timeout: ms }).then(() => true).catch(() => false);

  // the shell's own calls
  const listed = await page.evaluate(() => window.jdcadHost.cadDownloads({ match: '91251a540' }));
  check(listed.length === 1 && listed[0].name === path.basename(old) && listed[0].path === old, `cad:downloads lists the STEP by its number (${JSON.stringify(listed.map((x) => x.name))})`);
  check((await page.evaluate(() => window.jdcadHost.cadDownloads({}))).every((x) => /\.(step|stp|zip)$/i.test(x.name)), 'only STEP and zip files are listed');
  const read = await page.evaluate((p) => window.jdcadHost.readCadFile(p).then((r) => ({ name: r.name, n: r.bytes.length, head: new TextDecoder().decode(r.bytes.slice(0, 13)) })), old);
  check(read.name === path.basename(old) && read.n === Buffer.byteLength(SHCS) && read.head === 'ISO-10303-21;', `cad:read gives the file's bytes (${read.n})`);
  const refused = await page.evaluate((p) => window.jdcadHost.readCadFile(p).then(() => 'read', (e) => e.message), path.join(dl, 'invoice.pdf'));
  check(/STEP files/.test(refused), `cad:read refuses other files (${refused})`);

  // the dialog: the number finds the earlier download
  await page.evaluate(() => { window.jdcad.runCommand('mcm.insert'); });
  await page.waitForSelector('.cmd-dialog');
  await page.fill('.cmd-dialog input.inp', '91251A540');
  check(await waitStatus(/^Got it: 91251A540_Black-Oxide Alloy Steel Socket Head Screw\.STEP · 1\/4" dia × 1" long$/), `the earlier download, found from its number (${await status()})`);
  // a download finishing while the dialog is open (Chrome writes .crdownload, then renames it)
  await sleep(1200);
  const zipName = '94895A029_Zinc-Plated Steel Hex Nut.zip';
  const part = path.join(dl, `${zipName}.crdownload`);
  fs.writeFileSync(part, Buffer.from(makeZip([{ name: '94895A029_Zinc-Plated Steel Hex Nut.STEP', data: NUT }])));
  await sleep(1500);
  check(/^Got it: 91251A540/.test(await status()), 'an unfinished download is not picked up');
  fs.renameSync(part, path.join(dl, zipName));
  check(await waitStatus(/^Got it: 94895A029_Zinc-Plated Steel Hex Nut\.STEP · 7\/16" across flats × 7\/32" thick$/), `the finished download is picked up, its STEP read from the zip (${await status()})`);
  check(await page.evaluate(() => window.jdcad.command.dlg.get('partNumber').value) === '94895A029', 'its number');
  await page.click('.cmd-dialog .btn:has-text("Cancel")');
  await page.waitForTimeout(500);
  // closed: no longer watched (a new file changes nothing, and nothing fails)
  fs.writeFileSync(path.join(dl, '6655K14_Bracket.STEP'), SHCS);
  await sleep(2500);
  check(await page.evaluate(() => !window.jdcad.command && !document.querySelector('.cmd-dialog')), 'nothing opens after the dialog closed');
  check(logs.length === 0, `no console errors (${logs.join(' | ').slice(0, 600)})`);
} catch (e) {
  console.error(e);
  check(false, `electron-mcm crashed: ${e.message}`);
} finally {
  try { await browser?.close(); } catch { /* gone */ }
  proc.kill('SIGKILL');
  await sleep(300);
  fs.rmSync(profile, { recursive: true, force: true });
  fs.rmSync(dl, { recursive: true, force: true });
  if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; }
}
