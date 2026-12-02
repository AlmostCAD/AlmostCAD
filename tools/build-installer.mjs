#!/usr/bin/env node
/**
 * Builds the AlmostCAD Windows installer (NSIS, per user, no admin) and the update files AlmostCAD's updater reads.
 *
 *   node build.mjs --release && node tools/build-installer.mjs [--feed <url>] [--channel latest|beta] [--notes <file>]
 *
 *   release/installer/AlmostCAD-Setup-<version>.exe            the installer (one click, installs into
 *                                                              %LOCALAPPDATA%\Programs\AlmostCAD)
 *   release/installer/AlmostCAD-Setup-<version>.exe.blockmap   lets an update download only the changed blocks
 *   release/installer/<channel>.yml                            what an update check reads (version, file, sha512, notes)
 *
 * Copy those three files into the update folder (tools/publish-update.mjs does it). The exe, the product, the shortcuts and
 * the settings folder (%APPDATA%\AlmostCAD) are AlmostCAD; package.json "name" stays jdcad (internal). The app id is the one
 * electron/main.cjs gives Windows (com.jdfab.almostcad): never change it, Windows tells installs apart by it. JDcad's own id
 * was com.jdfab.jdcad: this installer removes that older install (tools/installer-almostcad.nsh, ARCHITECTURE.md "AlmostCAD").
 *
 * --feed     where installed copies look for updates (baked into resources/app-update.yml; Preferences can point a
 *            copy elsewhere). Default: http://127.0.0.1:8475/ = tools/feed_server.py on this PC (the home test feed).
 * --channel  latest (everyone) or beta (testers): which <channel>.yml this build writes.
 * --notes    a text file with what changed (shown in AlmostCAD's update banner and What's New).
 * --edition  home (default) or work: the copies on the pilot PCs at work (cloud AI switched off for good, electron/
 *            edition.cjs). A work build needs --feed (the work download address) and goes to release/installer-work as
 *            AlmostCAD-Work-Setup-<version>.exe, so it never mixes with the home one.
 * --almostcam  JDuctCAM.exe (or the folder it is in), built on Windows by AlmostCAM's Build Release.bat: carried in the
 *            installer as resources/almostcam/JDuctCAM.exe, its own Python inside, for PCs with no AlmostCAM folder
 *            (electron/jductcam.cjs bundledExe). Never a shop profile: that program holds none (its release audit).
 * --almostcam-rs  the folder holding the new AlmostCAM engine: almostcam.exe (built on Windows from the almostcam-rs repo,
 *            `cargo build --release -p almostcam-cli`) and the page's ui/ folder beside it. Carried as
 *            resources/almostcam-rs/ (electron/jductcam.cjs bundledServe), offered in Preferences > Duct > AlmostCAM engine.
 *            Default: JDCAD_ALMOSTCAM_RS_DIR, else vendor/almostcam-rs; when no almostcam.exe is there the build goes on
 *            without it and the choice is not offered.
 *
 * Built on Linux too: the exe gets its icon and file details from tools/patch-exe.mjs (resedit, pure JS) instead of
 * rcedit, and the uninstaller is read out of the stub installer in JS instead of running it under Wine.
 */
import { fetchLibreDwg, LIBREDWG } from './fetch-libredwg.mjs';
import { addAlmostcamRsNotices, hasOwnLicenses, NoticesError } from './notices.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const argValue = (flag, def) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : def);
const log = (...a) => console.log('[installer]', ...a);
const fail = (msg) => {
  console.error(`[installer] ${msg}`);
  process.exit(1);
};

export const APP_ID = 'com.jdfab.almostcad';
/** JDcad's own app id (the installs up to 0.27): the installer of AlmostCAD removes that install (tools/installer-almostcad.nsh). */
export const OLD_APP_ID = 'com.jdfab.jdcad';
export const DEFAULT_FEED = 'http://127.0.0.1:8475/';
export const CHANNELS = ['latest', 'beta'];
export const EDITIONS = ['home', 'work'];

/** Where a build of an edition goes, and its installer's name (electron-builder's ${version} / ${ext} kept as written). */
export const outputOf = (edition) => (edition === 'work' ? 'release/installer-work' : 'release/installer');
export const artifactOf = (edition) => (edition === 'work' ? 'AlmostCAD-Work-Setup-${version}.${ext}' : 'AlmostCAD-Setup-${version}.${ext}');

/**
 * The Tesseract folder the installer carries, checked: tesseract.exe (a Windows program), tessdata\eng.traineddata and the
 * licences. -> its absolute path; throws with words.
 */
export function checkTesseractDir(dir) {
  const d = path.resolve(dir);
  const exe = path.join(d, 'tesseract.exe');
  if (!fs.existsSync(exe)) throw new Error(`no tesseract.exe in ${d}`);
  const mz = Buffer.alloc(2);
  const fd = fs.openSync(exe, 'r');
  try { fs.readSync(fd, mz, 0, 2, 0); } finally { fs.closeSync(fd); }
  if (mz.toString('latin1') !== 'MZ') throw new Error(`${exe} is not a Windows program`);
  if (!fs.existsSync(path.join(d, 'tessdata', 'eng.traineddata'))) throw new Error(`no tessdata\eng.traineddata in ${d}`);
  for (const f of ['tesseract-LICENSE.txt', 'leptonica-license.txt', 'zlib-LICENSE.txt', 'tessdata_fast-LICENSE.txt']) {
    if (!fs.existsSync(path.join(d, 'licences', f))) throw new Error(`no licences\${f} in ${d}`);
  }
  return d;
}

/**
 * (c132) The new AlmostCAM engine's folder, checked: almostcam.exe (a Windows program) and the page it serves (ui/index.html).
 * -> its absolute path; throws with words.
 */
export function checkAlmostcamRsDir(dir) {
  const d = path.resolve(dir);
  const exe = path.join(d, 'almostcam.exe');
  if (!fs.existsSync(exe)) throw new Error(`no almostcam.exe in ${d}`);
  const mz = Buffer.alloc(2);
  const fd = fs.openSync(exe, 'r');
  try { fs.readSync(fd, mz, 0, 2, 0); } finally { fs.closeSync(fd); }
  if (mz.toString('latin1') !== 'MZ') throw new Error(`${exe} is not a Windows program`);
  if (!fs.existsSync(path.join(d, 'ui', 'index.html'))) throw new Error(`no ui${path.sep}index.html in ${d} (the page the engine serves)`);
  return d;
}

/**
 * Which new AlmostCAM engine the build carries: the folder named (--almostcam-rs: it must be right), else the default one
 * (JDCAD_ALMOSTCAM_RS_DIR or vendor/almostcam-rs) when it holds almostcam.exe; '' = none yet (the build goes on without it).
 */
export function almostcamRsDirOf({ arg = '', env = '', root = ROOT } = {}) {
  if (arg) return checkAlmostcamRsDir(arg);
  const d = path.resolve(env || path.join(root, 'vendor', 'almostcam-rs'));
  return fs.existsSync(path.join(d, 'almostcam.exe')) ? checkAlmostcamRsDir(d) : '';
}

/**
 * The electron-builder configuration (pure: tests read it). almostcamDir: the folder holding the JDuctCAM.exe to carry;
 * almostcamRsDir: the new engine's folder (almostcam.exe + ui/), carried as resources/almostcam-rs.
 */
export function installerConfig({ electronVersion, feed = DEFAULT_FEED, channel = 'latest', notes = '', edition = 'home', almostcamDir = '', almostcamRsDir = '', dwgDir = '', tesseractDir = '' }) {
  if (!CHANNELS.includes(channel)) throw new Error(`channel must be ${CHANNELS.join(' or ')}`);
  if (!/^https?:\/\//i.test(feed)) throw new Error('the update address must start with http:// or https://');
  // the same rule the installed copy reads it with (electron/updates.cjs cleanFeed): http:// only for this PC, else https://
  const bad = require('../electron/updates.cjs').cleanFeed(feed).error;
  if (bad) throw new Error(`the update address: ${bad}`);
  if (!EDITIONS.includes(edition)) throw new Error(`edition must be ${EDITIONS.join(' or ')}`);
  if (edition === 'work' && feed === DEFAULT_FEED) throw new Error('a work build needs --feed: the work download address (this PC\'s test feed is no use at work)');
  const ico = 'assets/jdcad.ico';
  return {
    appId: APP_ID,
    productName: 'AlmostCAD',
    executableName: 'AlmostCAD',
    copyright: `Copyright (c) ${new Date().getFullYear()} AlmostWorks`,
    electronVersion,
    directories: { output: outputOf(edition), buildResources: 'assets' },
    // what app.asar holds: the same as tools/pack-win.mjs (the renderer and the updater are bundled into dist/; RENDER's
    // photographed environments are in dist/environments, so their sources stay out)
    files: ['package.json', 'electron/**/*', 'dist/**/*', 'assets/**/*', '!assets/environments{,/**/*}', '!**/*.map', '!node_modules/**/*'],
    asar: true,
    npmRebuild: false,
    nodeGypRebuild: false,
    buildDependenciesFromSource: false,
    // nothing from node_modules goes in; a work copy knows it is one (electron/edition.cjs reads this)
    extraMetadata: { dependencies: {}, ...(edition === 'work' ? { almostcad: { edition: 'work' } } : {}) },
    // AlmostCAM's own program, for PCs with no AlmostCAM folder (only the exe: never its README, docs or anything else);
    // (#89) LibreDWG's dwg2dxf with its license and source (resources\dwg: AlmostTakeoff converts DWG drawings with it)
    // (round 7) Tesseract for the new AlmostTakeoff's OCR: tesseract.exe, its tessdata and its licences (resources\tesseract;
    // electron/ocr.cjs runs it)
    // (c132) the new AlmostCAM engine: its program and the page it serves, nothing else
    // the license, the notice and the third-party notices travel as plain files too (resources\licenses), not only inside app.asar
    extraResources: [
      { from: 'LICENSE', to: 'licenses/LICENSE' },
      { from: 'NOTICE', to: 'licenses/NOTICE' },
      { from: 'TRADEMARKS.md', to: 'licenses/TRADEMARKS.md' },
      { from: 'dist/THIRD-PARTY-NOTICES.txt', to: 'licenses/THIRD-PARTY-NOTICES.txt' },
      ...(almostcamDir ? [{ from: almostcamDir, to: 'almostcam', filter: ['JDuctCAM.exe'] }] : []),
      ...(almostcamRsDir ? [{ from: almostcamRsDir, to: 'almostcam-rs', filter: ['almostcam.exe', 'ui/**/*', 'licenses/**/*'] }] : []),
      ...(dwgDir ? [{ from: dwgDir, to: 'dwg' }] : []),
      ...(tesseractDir ? [{ from: tesseractDir, to: 'tesseract', filter: ['tesseract.exe', 'tessdata/**/*', 'licences/**/*'] }] : []),
    ],
    // double-clicking a design opens it here: the new kind, and JDcad's older one (the same program icon)
    fileAssociations: [
      { ext: 'ac3d', name: 'AlmostCAD.ac3d', description: 'AlmostCAD Design', icon: 'jdcad.ico', role: 'Editor' },
      { ext: 'jdcad', name: 'AlmostCAD.jdcad', description: 'AlmostCAD Design (older)', icon: 'jdcad.ico', role: 'Editor' },
      // AlmostVector's own drawings (the old class name stays, so a choice made for .jdv stays valid). .pdf / .svg / .dxf are NOT
      // here: fileAssociations takes the default program; those three go in "Open with" only (tools/installer-almostcad.nsh)
      { ext: 'jdv', name: 'JDVector.Drawing', description: 'AlmostVector Drawing', icon: 'almostvector.ico', role: 'Editor' },
    ],
    win: {
      target: [{ target: 'nsis', arch: ['x64'] }],
      icon: ico,
      signAndEditExecutable: false, // no signing certificate yet; the icon and file details come from afterPack
      verifyUpdateCodeSignature: false, // unsigned: the updater still checks every download's sha512
    },
    nsis: {
      oneClick: true,
      perMachine: false,
      allowElevation: false,
      shortcutName: 'AlmostCAD',
      uninstallDisplayName: 'AlmostCAD',
      include: 'tools/installer-almostcad.nsh', // installs into ...\Programs\AlmostCAD and removes the older JDCAD install
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      runAfterFinish: true,
      deleteAppDataOnUninstall: false, // settings, autosave and the shop machines stay in %APPDATA%\AlmostCAD
      differentialPackage: true,
      installerIcon: ico,
      uninstallerIcon: ico,
      artifactName: artifactOf(edition),
    },
    publish: [{ provider: 'generic', url: feed, channel, useMultipleRangeRequest: false }],
    releaseInfo: notes ? { releaseNotes: notes } : undefined,
    detectUpdateChannel: false,
    generateUpdatesFilesForAllChannels: false,
  };
}

/**
 * What a release's dist/ must hold before it is packed (app.asar takes all of dist/): the pages, the updater and every
 * worker a page starts by name (0.117.0 m117: PRINT's slicer and MANUFACTURE's toolpaths beside the kernel's and
 * SIMULATION's; a missing one fails only when the person first slices or generates).
 */
export const RELEASE_FILES = ['dist/index.html', 'dist/hub.html', 'dist/jdvector/index.html', 'dist/main/electron-updater.cjs',
  'dist/kernel-worker.js', 'dist/sim-worker.js', 'dist/print-slice-worker.js', 'dist/cam-worker.js', 'dist/THIRD-PARTY-NOTICES.txt'];

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const f of RELEASE_FILES) {
    if (!fs.existsSync(path.join(ROOT, f))) fail(`${f} not found (run "node build.mjs --release" first)`);
  }
  if (fs.readdirSync(path.join(ROOT, 'dist')).some((n) => n.endsWith('.map'))) fail('dist/ has source maps: run "node build.mjs --release" first');
  // (c119w) AlmostCAD's page in parts: app.js's chunks (dist/chunks/, made by build.mjs) go into app.asar with it
  const chunks = fs.existsSync(path.join(ROOT, 'dist', 'chunks')) ? fs.readdirSync(path.join(ROOT, 'dist', 'chunks')) : [];
  if (!chunks.some((n) => /^toolsets-[^.]+\.js$/.test(n))) fail('dist/chunks/ has no toolsets chunk: run "node build.mjs --release" first');
  if (chunks.some((n) => n.endsWith('.map'))) fail('dist/chunks/ has source maps: run "node build.mjs --release" first');
  const electronVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'electron', 'package.json'), 'utf8')).version;
  const channel = argValue('--channel', 'latest');
  const feed = argValue('--feed', DEFAULT_FEED);
  const notesFile = argValue('--notes', '');
  const notes = notesFile ? fs.readFileSync(notesFile, 'utf8').replace(/^﻿/, '').trim() : '';
  const edition = argValue('--edition', 'home');
  const camArg = argValue('--almostcam', '');
  let almostcamDir = '';
  if (camArg) {
    const p = path.resolve(camArg);
    almostcamDir = fs.existsSync(p) && fs.statSync(p).isDirectory() ? p : path.dirname(p);
    const exe = path.join(almostcamDir, 'JDuctCAM.exe');
    if (!fs.existsSync(exe)) fail(`--almostcam: no JDuctCAM.exe at ${exe} (build it on Windows with AlmostCAM's Build Release.bat)`);
    const mz = Buffer.alloc(2);
    const fd = fs.openSync(exe, 'r');
    try { fs.readSync(fd, mz, 0, 2, 0); } finally { fs.closeSync(fd); }
    if (mz.toString('latin1') !== 'MZ') fail(`--almostcam: ${exe} is not a Windows program`);
    log(`carrying AlmostCAM: ${exe}  ${(fs.statSync(exe).size / 1048576).toFixed(1)} MB`);
  }
  // (c132) the new AlmostCAM engine, when it is there (else the build goes on and Preferences does not offer it)
  let almostcamRsDir = '';
  try { almostcamRsDir = almostcamRsDirOf({ arg: argValue('--almostcam-rs', ''), env: process.env.JDCAD_ALMOSTCAM_RS_DIR || '' }); } catch (err) { fail(`--almostcam-rs: ${err.message}`); }
  if (almostcamRsDir) log(`carrying the new AlmostCAM engine: ${almostcamRsDir}  ${(fs.statSync(path.join(almostcamRsDir, 'almostcam.exe')).size / 1048576).toFixed(1)} MB`);
  else log('no new AlmostCAM engine (no almostcam.exe in vendor/almostcam-rs): AlmostCAM runs on its classic engine only');
  // the engine's page carries its own open-source parts (React, the fonts): their licenses join the notices that ship
  if (almostcamRsDir && !hasOwnLicenses(almostcamRsDir)) fail(`${almostcamRsDir} has no licenses folder (licenses/NOTICE, LICENSE-*, THIRD-PARTY-LICENSES.md from the AlmostCAM-rs repo): the engine cannot ship without its notices`);
  if (almostcamRsDir) {
    try { if (addAlmostcamRsNotices(path.join(ROOT, 'dist', 'THIRD-PARTY-NOTICES.txt'), almostcamRsDir)) log('added the new AlmostCAM page\'s licenses to dist/THIRD-PARTY-NOTICES.txt'); } catch (err) { fail(err instanceof NoticesError ? err.message : `${err.message}`); }
  }
  // (#89) LibreDWG's dwg2dxf, its license and source: fetched (pinned, SHA-256 checked) when not here yet
  let dwgDir;
  try { dwgDir = await fetchLibreDwg({ log }); } catch (err) { fail(`LibreDWG: ${err.message}`); }
  log(`carrying LibreDWG ${LIBREDWG.version}: ${dwgDir}`);
  // (round 7) Tesseract, the new AlmostTakeoff's OCR: JDCAD_TESSERACT_DIR or vendor/tesseract-win (not in git: the folder
  // almosttakeoff-rs's tools/tesseract-win/build.ps1 leaves); never left out by mistake: --no-ocr says so
  let tesseractDir = '';
  if (args.includes('--no-ocr')) log('no Tesseract (--no-ocr): the new AlmostTakeoff will say its scans need OCR');
  else {
    try { tesseractDir = checkTesseractDir(process.env.JDCAD_TESSERACT_DIR || path.join(ROOT, 'vendor', 'tesseract-win')); } catch (err) { fail(`Tesseract: ${err.message} (or build with --no-ocr)`); }
    log(`carrying Tesseract: ${tesseractDir}`);
  }
  let config;
  try {
    config = installerConfig({ electronVersion, feed, channel, notes, edition, almostcamDir, almostcamRsDir, dwgDir, tesseractDir });
  } catch (err) {
    fail(err.message);
  }

  // on Linux / macOS the uninstaller is read out of the stub installer in JS (electron-builder's own reader, used on
  // macOS 10.15+) instead of running the stub under Wine
  if (process.platform !== 'win32') {
    const mv = require('app-builder-lib/out/util/macosVersion');
    mv.isMacOsCatalina = () => true;
  }
  const { patchExe } = await import(pathToFileURL(path.join(HERE, 'patch-exe.mjs')).href);
  config.afterPack = async (ctx) => {
    const exe = path.join(ctx.appOutDir, 'AlmostCAD.exe');
    patchExe(exe, path.join(ROOT, 'assets', 'jdcad.ico'), pkg.version, 'AlmostCAD');
    log(`AlmostCAD.exe: logo icon + file details ${pkg.version}`);
  };

  const outDir = path.join(ROOT, ...outputOf(edition).split('/'));
  fs.rmSync(outDir, { recursive: true, force: true });
  log(`AlmostCAD ${pkg.version}${edition === 'work' ? ' (work version: cloud AI switched off)' : ''}, Electron ${electronVersion}, channel ${channel}, update address ${feed}`);
  const builder = require('electron-builder');
  await builder.build({ targets: builder.Platform.WINDOWS.createTarget('nsis', builder.Arch.x64), config, publish: 'never', projectDir: ROOT });

  const setup = path.join(outDir, artifactOf(edition).replace('${version}', pkg.version).replace('${ext}', 'exe'));
  for (const f of [setup, `${setup}.blockmap`, path.join(outDir, `${channel}.yml`)]) {
    if (!fs.existsSync(f)) fail(`missing after the build: ${path.relative(ROOT, f)}`);
    log(`${path.relative(ROOT, f)}  ${(fs.statSync(f).size / 1048576).toFixed(1)} MB`);
  }
  const yml = path.join(outDir, 'win-unpacked', 'resources', 'app-update.yml');
  if (fs.existsSync(yml)) log(`app-update.yml: ${fs.readFileSync(yml, 'utf8').replace(/\n/g, ' | ')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => fail(err && err.stack ? err.stack : String(err)));
}
