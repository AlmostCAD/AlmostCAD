// AI control through the real chain: Electron JDCAD (throw-away profile) -> its loopback endpoint -> the renderer, driven
// by the MCP bridge that Electron itself runs as Node (ELECTRON_RUN_AS_NODE=1), exactly as Claude Desktop starts it.
// Also: files written without dialogs (STEP, .jdcad, PDF, the fab package folder), the off switch, and the bridge starting
// JDCAD when closed.
//   xvfb-run -a node e2e/electron-ai.mjs        (needs `node build.mjs` first)
//   JDCAD_APP_PATH=release/AlmostCAD-win32-x64/resources/app.asar xvfb-run -a node e2e/electron-ai.mjs   (the packaged app)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { writeHdr } from '../src/render/envfile.js';
import { generateNormalized, RECIPES } from '../src/render/envgen.js';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT; // e.g. release/.../app.asar
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-ai-profile-'));
const xdg = path.join(profile, 'xdg'); // Electron's appData on Linux: where it looks for Claude Desktop's config
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-ai-out-'));
const docs = path.join(profile, 'Documents');   // JDCAD_DOCUMENTS_DIR: where My Appearances goes (Documents\AlmostCAD\My Appearances)
const myDir = path.join(docs, 'AlmostCAD', 'My Appearances');
const envDir = path.join(docs, 'AlmostCAD', 'My Environments');   // RENDER's attached panoramas
const infoFile = path.join(profile, 'automation.json');
const script = path.join(profile, 'mcp', 'jdcad-mcp.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };

function startJDCAD() {
  const p = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, XDG_CONFIG_HOME: xdg, JDCAD_DOCUMENTS_DIR: docs }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.log = '';
  p.stdout.on('data', (d) => { p.log += d; });
  p.stderr.on('data', (d) => { p.log += d; });
  return p;
}
async function waitFor(fn, ms, what) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(250)) { const v = await fn(); if (v) return v; }
  throw new Error(`timeout: ${what}`);
}
const readInfo = () => { try { return JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch { return null; } };

async function bridge(extraEnv = {}) {
  const client = new Client({ name: 'electron-ai-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: ELECTRON, args: [script], stderr: 'pipe',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile, ...extraEnv },
  });
  await client.connect(transport);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 180000 });
    if (r.isError) return { ok: false, error: r.content?.[0]?.text };
    const text = r.content.find((c) => c.type === 'text')?.text;
    return { ok: true, result: text ? JSON.parse(text) : null, content: r.content };
  };
  return { client, call };
}

let app = startJDCAD();
try {
  const info = await waitFor(() => { const i = readInfo(); return i?.enabled && i.port ? i : null; }, 60000, 'automation.json');
  check(info.pid === app.pid && /^[0-9a-f]{64}$/.test(info.token), `endpoint up on 127.0.0.1:${info.port} (pid ${info.pid})`);
  check(fs.existsSync(script) && fs.readFileSync(script, 'utf8').includes('MCP bridge'), 'bridge script copied out of the app into the profile');

  const { client, call } = await bridge();
  const { tools } = await client.listTools();
  check(tools.length === 65 /* 50 + 0.113.0: scripts, drawing_symbols, scene_light, render_to_file, storyboard, publish_video, surface_analysis, form; 0.116.0: cut; 0.117.0: print, cam; 0.118.0: drawing_layout; the bridge +2; 0.125.0: almostvector */ && tools.some((t) => t.name === 'simulation') && tools.some((t) => t.name === 'almostpdf') && tools.some((t) => t.name === 'almostvector') && tools.some((t) => t.name === 'almosttakeoff') && tools.some((t) => t.name === 'scene_settings') && tools.some((t) => t.name === 'capture_image') && tools.some((t) => t.name === 'in_canvas_render') && tools.some((t) => t.name === 'appearance') && tools.some((t) => t.name === 'display_settings') && tools.some((t) => t.name === 'takeoff') && tools.some((t) => t.name === 'shop') && tools.some((t) => t.name === 'find_part') && tools.some((t) => t.name === 'fab_check') && tools.some((t) => t.name === 'explode') && tools.some((t) => t.name === 'build_steps') && tools.some((t) => t.name === 'component'), `bridge lists ${tools.length} tools`);
  let r = await waitFor(async () => { const x = await call('get_state'); return x.ok ? x : null; }, 60000, 'renderer ready');
  check(r.result.timeline.length === 0, 'get_state through Electron');
  r = await call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: 'origin', size: [10, 5] }] });
  check(r.ok && r.result.regions.length === 1, `create_sketch ${r.ok ? '' : r.error}`);
  r = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in' } });
  check(r.ok && r.result.feature.status === 'ok', `extrude ${r.ok ? '' : r.error}`);
  const body = r.result?.bodies_created?.[0];
  r = await call('get_body', { body });
  check(r.ok && Math.abs(r.result.volume_in3 - 25) < 1e-6, `volume 25 (${r.result?.volume_in3})`);
  // (0.114.0) the Insert commands take a file by its path from the AI (the file picker is a person's)
  {
    const stepPath = path.join(out, 'Plate Copy.step'), stlPath = path.join(out, 'Plate Copy.stl');
    r = await call('export', { format: 'step', path: stepPath, bodies: [body] });
    check(r.ok && fs.existsSync(stepPath), `export step for the insert (${r.ok ? '' : r.error})`);
    r = await call('export', { format: 'stl', path: stlPath, bodies: [body] });
    check(r.ok && fs.existsSync(stlPath), `export stl for the insert (${r.ok ? '' : r.error})`);
    r = await call('add_feature', { command: 'insert.cad', inputs: { file: stepPath } });
    check(r.ok && r.result.feature.status === 'ok' && r.result.bodies_created?.length === 1, `add_feature insert.cad takes "file" (${r.ok ? r.result.bodies_created : r.error})`);
    r = await call('add_feature', { command: 'insert.step', inputs: { file: stepPath } });
    check(r.ok && r.result.feature.status === 'ok', `add_feature insert.step takes "file" (${r.ok ? '' : r.error})`);
    r = await call('add_feature', { command: 'insert.mesh', inputs: { file: stlPath } });
    check(r.ok && r.result.feature.status === 'ok', `add_feature insert.mesh takes "file" (${r.ok ? '' : r.error})`);
    r = await call('add_feature', { command: 'insert.cad', inputs: { file: path.join(out, 'No Such Part.step') } });
    check(!r.ok && /could not be read.*absolute path/.test(r.error), `a file that is not there is refused with what to give (${r.error})`);
    r = await call('add_feature', { command: 'insert.cad', inputs: {} });
    check(!r.ok && /File \(file\): Absolute path/.test(r.error), `no file: the refusal says to give its path (${r.error})`);
    r = await call('add_feature', { command: 'insert.mesh', inputs: { file: stepPath } });
    check(!r.ok && /insert\.cad/.test(r.error), `a STEP given to Insert Mesh is refused with the command to use (${r.error})`);
    for (let k = 0; k < 3; k++) await call('undo');
  }
  r = await call('snapshot', { view: 'iso', width: 800, height: 600 });
  const img = r.content?.find((c) => c.type === 'image');
  const png = img ? Buffer.from(img.data, 'base64') : null;
  check(png && png.slice(1, 4).toString() === 'PNG' && png.readUInt32BE(16) === 800 && png.readUInt32BE(20) === 600, 'snapshot: an 800 x 600 PNG image block');
  // the Quality look in real Electron (environment, ground shadow, ambient occlusion through the composer), then back
  r = await call('display_settings', { action: 'set', graphics_preset: 'quality', environment: 'Grey Room' });
  check(r.ok && r.result.graphics_preset === 'quality' && r.result.environment === 'Grey Room' && r.result.effects.ground_shadow, `display_settings: Quality, Grey Room (${r.ok ? '' : r.error})`);
  r = await call('snapshot', { view: 'iso', width: 400, height: 300 });
  const q = r.content?.find((c) => c.type === 'image');
  check(q && Buffer.from(q.data, 'base64').slice(1, 4).toString() === 'PNG' && Buffer.from(q.data, 'base64').length > 1500, 'a snapshot drawn in the Quality look');
  r = await call('display_settings', { action: 'set', graphics_preset: 'performance' });
  check(r.ok && r.result.graphics_preset === 'performance', 'back to Performance');
  // appearances (0.18) through the real chain: set on the plate, then kept as a file of their own in My Appearances
  r = await call('appearance', { action: 'set', appearance: 'Steel - Black Oxide', bodies: [body] });
  check(r.ok && r.result.targets[0].appearance === 'Steel - Black Oxide' && r.result.targets[0].from === 'its own', `appearance set on the plate (${r.ok ? JSON.stringify(r.result.targets[0]) : r.error})`);
  r = await call('appearance', { action: 'copy_to_my_appearances', appearance: 'Steel - Black Oxide' });
  const myFile = path.join(myDir, 'Steel - Black Oxide.json');
  const kept = fs.existsSync(myFile) ? JSON.parse(fs.readFileSync(myFile, 'utf8')) : null;
  check(r.ok && r.result.saved === myFile && kept?.schema === 'jdcad.appearance/1' && kept.appearance.name === 'Steel - Black Oxide' && /^my_/.test(kept.appearance.id), `My Appearances: a file in Documents\\AlmostCAD\\My Appearances (${r.ok ? r.result.saved : r.error})`);
  r = await call('appearance', { action: 'list' });
  check(r.ok && r.result.my_appearances_folder === myDir && r.result.my_appearances.some((a) => a.name === 'Steel - Black Oxide' && a.file === 'Steel - Black Oxide.json'), 'listed back from the folder');

  // RENDER (0.19) through the real chain: a panorama of their own attached by its path (kept as a file in
  // Documents\AlmostCAD\My Environments, lighting the scene), the scene set, the picture written as a PNG and a JPG
  const sky = path.join(out, 'Yard Sky.hdr');
  fs.writeFileSync(sky, writeHdr(generateNormalized(RECIPES.riverRubicon, 256, 128)));
  r = await call('scene_settings', { action: 'attach_environment', path: sky });
  check(r.ok && r.result.attached === 'Yard Sky' && r.result.file === path.join(envDir, 'Yard Sky.hdr') && fs.existsSync(path.join(envDir, 'Yard Sky.hdr')) && r.result.scene.environment === 'Yard Sky' && r.result.workspace === 'render' && !r.result.environment_problem,
    `attach_environment: kept in My Environments, lighting the scene in RENDER (${r.ok ? r.result.file : r.error})`);
  check(r.ok && r.result.choices.my_environments_folder === envDir && r.result.choices.environments.find((g) => g.group === 'My Environments')?.names.includes('Yard Sky'), 'listed from the folder');
  r = await call('scene_settings', { action: 'attach_environment', path: path.join(out, 'nothere.hdr') });
  check(!r.ok && /nothere\.hdr could not be read: there is no such file/.test(r.error), `a file that is not there (${r.error})`);
  r = await call('scene_settings', { action: 'set', aspect_ratio: '4:3', background: 'solid_color', color: '#202830' });
  check(r.ok && r.result.scene.aspect_ratio === '4:3' && r.result.from === 'design', `scene set (${r.ok ? '' : r.error})`);
  if (r.ok && r.result.choices.environments.some((g) => g.group === 'Shop')) {
    // this copy carries the photos: one loads from the app's own files
    r = await call('scene_settings', { action: 'set', environment: 'Shop Floor' });
    check(r.ok && r.result.scene.environment === 'Shop Floor' && !r.result.environment_problem, `a bundled photo lights the scene (${r.ok ? r.result.environment_problem || 'loaded' : r.error})`);
  }
  const pic = path.join(out, 'plate.png');
  r = await call('capture_image', { path: pic, width: 640, preview: true });
  const pv = r.content?.find((c) => c.type === 'image');
  const picBytes = fs.existsSync(pic) ? fs.readFileSync(pic) : null;
  check(r.ok && picBytes?.slice(1, 4).toString() === 'PNG' && picBytes.readUInt32BE(16) === 640 && picBytes.readUInt32BE(20) === 480 && !!pv, `capture_image: a 640 x 480 PNG on disk and a preview (${r.ok ? r.result.written : r.error})`);
  r = await call('capture_image', { path: pic, width: 640 });
  check(!r.ok && /already exists/.test(r.error), 'an existing picture is kept without overwrite');
  const jpgFile = path.join(out, 'plate.jpg');
  r = await call('capture_image', { path: jpgFile, height: 300 });
  const jb = fs.existsSync(jpgFile) ? fs.readFileSync(jpgFile) : null;
  check(r.ok && jb?.[0] === 0xff && jb[1] === 0xd8 && r.result.width === 400 && r.result.height === 300, `a 400 x 300 JPG (${r.ok ? r.result.written : r.error})`);
  r = await call('scene_settings', { action: 'close' });
  check(r.ok && r.result.workspace === 'design', 'back to DESIGN');

  // files straight to a path (no dialogs): STEP, design, drawing PDF; existing files are not replaced without overwrite
  const step = path.join(out, 'plate.step');
  r = await call('export', { format: 'step', path: step });
  check(r.ok && fs.existsSync(step) && fs.readFileSync(step, 'utf8').startsWith('ISO-10303-21'), `STEP written (${r.ok ? r.result.bytes : r.error})`);
  r = await call('export', { format: 'step', path: step });
  check(!r.ok && /already exists/.test(r.error), 'existing file kept without overwrite');
  r = await call('export', { format: 'step', path: step, overwrite: true });
  check(r.ok, 'overwrite: true replaces it');
  const design = path.join(out, 'sub', 'plate');
  r = await call('document', { action: 'save', path: design });
  check(r.ok && fs.existsSync(`${design}.ac3d`) && JSON.parse(fs.readFileSync(`${design}.ac3d`, 'utf8')).format === 'jdcad', `design saved as .ac3d (0.28) in a new folder (${r.ok ? r.result.saved : r.error})`);
  r = await call('get_state');
  check(r.ok && r.result.document.unsaved_changes === false && r.result.document.name === 'plate', 'document named after the file and clean');
  // (0.112.0) several designs open, a tab each: new adds one, list / switch / close work them, open of a file already
  // open brings its tab up; every tool acts on the active one
  check(r.ok && r.result.documents?.length === 1 && r.result.documents[0].active === true, `get_state lists the open designs (${JSON.stringify(r.result?.documents)})`);
  r = await call('document', { action: 'new', name: 'Scratch' });
  check(r.ok && r.result.documents.length === 2 && r.result.documents.find((d) => d.active).name === 'Scratch', `new: a tab of its own (${r.ok ? JSON.stringify(r.result.documents) : r.error})`);
  r = await call('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'c', center: [0, 0], diameter: 2 }] });
  check(r.ok, 'a change in the new design');
  r = await call('document', { action: 'open', path: `${design}.ac3d` });
  check(r.ok && r.result.already_open === true && r.result.name === 'plate', `open of the file already open brings its tab up (${r.ok ? JSON.stringify(r.result).slice(0, 160) : r.error})`);
  r = await call('get_state');
  check(r.ok && r.result.document.name === 'plate' && r.result.bodies.length === 1, 'the tools act on the plate again');
  r = await call('document', { action: 'close', name: 'Scratch' });
  check(!r.ok && /unsaved changes/.test(r.error), `close refuses unsaved changes (${r.error})`);
  r = await call('document', { action: 'close', name: 'Scratch', discard_unsaved: true });
  check(r.ok && r.result.closed === 'Scratch' && r.result.documents.length === 1 && r.result.active === 'plate', `close with discard_unsaved (${r.ok ? JSON.stringify(r.result) : r.error})`);
  r = await call('create_drawing', { name: 'Plate', parts_list: false });
  check(r.ok && r.result.views.length === 4, `drawing (${r.ok ? r.result.views.length : r.error})`);
  const pdf = path.join(out, 'plate.pdf');
  r = await call('export_drawing', { format: 'pdf', path: pdf });
  check(r.ok && fs.existsSync(pdf) && fs.readFileSync(pdf).slice(0, 5).toString() === '%PDF-', `drawing PDF written (${r.ok ? r.result.bytes : r.error})`);

  // fab check, and the fab package straight into a folder: plasma DXF, lists, drawing and report PDFs, STEP
  r = await call('fab_check');
  check(r.ok && r.result.summary.parts_checked === 1 && Array.isArray(r.result.findings), `fab_check through Electron (${r.ok ? JSON.stringify(r.result.summary) : r.error})`);
  const pkgDir = path.join(out, 'plate - Fab Package');
  r = await call('export', { format: 'fab_package', path: pkgDir });
  const pkgFiles = r.ok && fs.existsSync(pkgDir) ? fs.readdirSync(pkgDir, { recursive: true }).map((f) => String(f).replace(/\\/g, '/')) : [];
  const isPdf = (f) => fs.existsSync(path.join(pkgDir, f)) && fs.readFileSync(path.join(pkgDir, f)).slice(0, 5).toString() === '%PDF-';
  check(r.ok && pkgFiles.includes('Fab Check.pdf') && isPdf('Fab Check.pdf') && isPdf('Bill of Materials.pdf') && pkgFiles.some((f) => /^Drawings\/.+\.pdf$/.test(f) && isPdf(f)), `fab package PDFs (${r.ok ? pkgFiles.join(', ') : r.error})`);
  const dxfName = pkgFiles.find((f) => /^DXF\/.*\.dxf$/.test(f));
  check(!!dxfName && /QTY 1\.dxf$/.test(dxfName) && fs.readFileSync(path.join(pkgDir, dxfName), 'utf8').includes('OUTER_PROFILES'), `plate DXF in the package (${dxfName})`);
  check(pkgFiles.includes('plate.step') && fs.readFileSync(path.join(pkgDir, 'plate.step'), 'utf8').startsWith('ISO-10303-21') && pkgFiles.includes('Bill of Materials.csv'), 'STEP and BOM CSV in the package');
  r = await call('export', { format: 'fab_package', path: pkgDir });
  check(!r.ok && /already holds a package/.test(r.error), `a second package into the same folder is refused (${r.error})`);
  r = await call('export', { format: 'fab_package', path: pkgDir, overwrite: true });
  check(r.ok && r.result.files.length === pkgFiles.filter((f) => /\.[a-z]+$/i.test(f)).length, 'overwrite: true writes it again');

  // the page side, the way Preferences uses it: status, the off switch, adding JDCAD to Claude Desktop
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`);
  const page = browser.contexts()[0].pages().find((p) => /^app:\/\/jdcad\/index\.html/.test(p.url())); // the AlmostCAD tab (the hub page is hub.html)
  const st = await page.evaluate(() => window.jdcadHost.automationStatus());
  check(st.available && st.enabled && st.calls >= 10 && st.bridge.installed, `automationStatus: on, ${st.calls} calls, bridge installed`);
  check(st.claude.length >= 1 && !st.claude[0].added, `Claude Desktop config not added yet (${st.claude[0]?.file})`);
  await page.evaluate(() => window.jdcadHost.automationSetEnabled(false));
  check(readInfo()?.enabled === false && !readInfo()?.token, 'switched off: the info file says so and holds no token');
  r = await call('get_state');
  check(!r.ok && /AI control is turned off/.test(r.error), `bridge reports AI control off (${r.error})`);
  await page.evaluate(() => window.jdcadHost.automationSetEnabled(true));
  r = await call('get_state');
  check(r.ok && r.result.document.name === 'plate', 'switched on again: calls work with the new token');
  // a design that still carries an old CUI flag is a design like any other: calls work
  await page.evaluate(() => { window.jdcad.doc.data.cui = { on: true, banner: 'CUI', lines: {} }; });
  r = await call('get_state');
  check(r.ok && r.result.document.name === 'plate', 'an old CUI flag in a design is ignored: calls work');
  await page.evaluate(() => { delete window.jdcad.doc.data.cui; });
  const add = await page.evaluate(() => window.jdcadHost.automationInstallClaude());
  const cfgFile = add.results[0]?.file;
  const cfg = cfgFile && JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  const entry = cfg?.mcpServers?.jdcad; // (Electron's own path, which a worktree reaches through its node_modules link: compared as real paths)
  check(add.results[0]?.changed && !!entry?.command && fs.realpathSync(entry.command) === fs.realpathSync(ELECTRON) && entry.args[0] === script && entry.env.ELECTRON_RUN_AS_NODE === '1' && entry.env.JDCAD_AUTOMATION_FILE === infoFile,
    `Claude Desktop config written (${cfgFile})`);
  check(add.status.claude[0].added === true, 'status now shows JDCAD added');
  const again = await page.evaluate(() => window.jdcadHost.automationInstallClaude());
  check(again.results[0].changed === false, 'adding twice changes nothing');
  // My Appearances' Delete: never gone for good (the Recycle Bin, else a Deleted folder beside the finishes)
  const del = await page.evaluate(() => window.jdcad.deleteMyAppearance('Steel - Black Oxide.json'));
  check(!fs.existsSync(myFile) && (del.trashed || (del.movedTo && fs.existsSync(del.movedTo))), `deleted from My Appearances: ${del.trashed ? 'to the Recycle Bin' : `moved to ${del.movedTo}`}`);
  const left = await page.evaluate(() => window.jdcad.myAppearances({ fresh: true }).then((m) => m.items.length));
  check(left === 0, 'My Appearances is empty again');
  // My Environments' Delete: the same (never gone for good)
  const delEnv = await page.evaluate(() => window.jdcad.renderWs.deleteMyEnvironment('Yard Sky.hdr'));
  check(!fs.existsSync(path.join(envDir, 'Yard Sky.hdr')) && (delEnv.trashed || (delEnv.movedTo && fs.existsSync(delEnv.movedTo))), `deleted from My Environments: ${delEnv.trashed ? 'to the Recycle Bin' : `moved to ${delEnv.movedTo}`}`);
  // BUILDING through the `building` tool, in the app as it runs (the packaged one: its reading worker and the vendored engine):
  // a made-up office model (the fixture is copied to this run's temp folder first), read as 10 walls, 2 doors, 3 windows, 4 rooms
  const bfile = path.join(out, 'sample-office.ifc');
  fs.copyFileSync(path.join(ROOT, 'test', 'fixtures', 'building', 'sample-office-ifc4-mm.ifc'), bfile);
  const bo = await call('building', { action: 'open', path: bfile });
  const kindOf = (label) => bo.result?.counts?.find((k) => k.kind === label);
  check(bo.ok && kindOf('Walls')?.real === 10 && kindOf('Doors')?.real === 2 && kindOf('Windows')?.real === 3 && kindOf('Rooms')?.real === 4, `building open: 10 walls, 2 doors, 3 windows, 4 rooms, real (${bo.ok ? JSON.stringify(bo.result.counts) : bo.error})`);
  const bl = await call('building', { action: 'list', kind: 'wall', limit: 20 });
  const rated = bl.ok ? bl.result.elements.find((e) => e.mark === '310005') : null;
  const be = rated ? await call('building', { action: 'element', id: rated.id }) : { ok: false, error: bl.error || 'no wall 310005' };
  const prop = (n) => be.result?.properties?.find((x) => x.name === n)?.value;
  check(be.ok && /^0'-7 1\/4"$/.test(prop('Thickness') || '') && prop('Fire rating') === '2 HR', `building element: a wall's thickness and fire rating (${be.ok ? `${prop('Thickness')}, ${prop('Fire rating')}` : be.error})`);
  r = await call('building', { action: 'remove' });
  check(r.ok && r.result.removed === true, 'building removed again (the design is as it was)');
  {
  // (0.106.0) BUILDING drawn through the same tool: new, a four-wall chain, a door, a room by its point, the rooms into a takeoff, an IFC file,
  // a picture that is not blank; each change one undo step, undone once and done again
  const undoLen = () => page.evaluate(() => window.jdcad.doc.history.undoStack.length);
  const probe = async () => { const s2 = await call('building', { action: 'list', limit: 50 }); return s2.ok ? s2.result.elements.map((e) => e.kind).sort().join(',') : `ERR ${s2.error}`; };
  const bstep = async (what, args, kindsAfter) => {
    const u0 = await undoLen(), p0 = await probe();
    const a = await call('building', args);
    const u1 = await undoLen(), p1 = await probe();
    check(a.ok && u1 === u0 + 1, `building ${what}: one undo step (${a.ok ? `${u1 - u0}` : a.error})`);
    if (kindsAfter) check(p1 === kindsAfter, `building ${what}: ${p1}`);
    await call('undo', { steps: 1 });
    const pu = await probe();
    check(pu === p0, `building ${what}: undone once, the building is as it was (${pu})`);
    await call('redo', { steps: 1 });
    check((await probe()) === p1, `building ${what}: done again with redo`);
    return a;
  };
  const nb = await bstep('new', { action: 'new', name: 'Made-up office' });
  check(nb.ok && nb.result.levels.length === 2 && nb.result.levels[1].elevation_in === 120 && nb.result.levels[0].elevation_in === 0, `building new: Level 1 at 0'-0" and Level 2 at 10'-0" (${nb.ok ? JSON.stringify(nb.result.levels) : nb.error})`);
  const again = await call('building', { action: 'new' });
  check(!again.ok && /replace: true/.test(again.error), `building new while one is open is refused and says the fix (${again.error})`);
  const SQ = [[168, 816], [312, 816], [312, 912], [168, 912]];
  const wl = await bstep('four walls', { action: 'add_wall', points: SQ, closed: true, fire_rating: '2 HR' }, 'wall,wall,wall,wall');
  check(wl.ok && wl.result.ids.length === 4 && /^ac-/.test(wl.result.ids[0]), `building add_wall: the answer names the four new ids (${wl.ok ? wl.result.ids : wl.error})`);
  const dr = await bstep('door', { action: 'add_door', host: wl.result.ids[0], at_in: 72, mark: '101' }, 'door,wall,wall,wall,wall');
  check(dr.ok && dr.result.ids.length === 1, 'building add_door: its id');
  const bad = await call('building', { action: 'add_door', host: wl.result.ids[0], at_in: 5000 });
  check(!bad.ok && /does not fit there/.test(bad.error), `building add_door off the wall: refused with the fix (${bad.error})`);
  const rm = await bstep('room', { action: 'add_room', point: [240, 864], name: 'Office' }, 'door,room,wall,wall,wall,wall');
  check(rm.ok && rm.result.number === '101', `building add_room by its point: room ${rm.ok ? rm.result.number : rm.error}`);
  const ty = await call('building', { action: 'types', kind: 'wall' });
  check(ty.ok && ty.result.types.some((t2) => t2.thickness_in > 0), `building types: walls in inches (${ty.ok ? ty.result.total : ty.error})`);
  // the rooms into a takeoff
  const tj = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'takeoff-sample.json'), 'utf8'));
  const tl = await call('takeoff', { action: 'load', takeoff: tj, play: false });
  check(tl.ok, `a takeoff opens (${tl.ok ? 'ok' : tl.error})`);
  const tt = await call('building', { action: 'to_takeoff', level: 'Level 1' });
  check(tt.ok && tt.result.total === 1 && (tt.result.matched + tt.result.added) === 1, `building to_takeoff: the drawn room goes into the takeoff (${tt.ok ? tt.result.words : tt.error})`);
  await call('building', { action: 'add_window', host: wl.result.ids[1], at_in: 48, mark: 'W1' });
  const tstate = await call('building', { action: 'state' });
  check(tstate.ok && tstate.result.drawn === true, 'building state: drawn');
  // an IFC file in this run's temp folder, read back
  const ifcFile = path.join(out, 'made-up-office.ifc');
  const ei = await call('building', { action: 'export_ifc', path: ifcFile, project_name: 'Made-up office', project_number: 'T-1' });
  const ifcText = fs.existsSync(ifcFile) ? fs.readFileSync(ifcFile, 'utf8') : '';
  check(ei.ok && /^ISO-10303-21/.test(ifcText) && /IFCWALL/.test(ifcText) && /Made-up office/.test(ifcText) && !/mutiny|permitzip/i.test(ifcText) && ei.result.elements >= 6, `building export_ifc: the file is written (${ei.ok ? `${ei.result.bytes} bytes, ${ei.result.elements} elements` : ei.error})`);
  const ei2 = await call('building', { action: 'export_ifc', path: ifcFile });
  check(!ei2.ok && /already exists|overwrite/.test(ei2.error), `building export_ifc over a file: refused, overwrite says the fix (${ei2.error})`);
  // every file a tool writes goes through the same path check: no program, script or device name, no file replaced unasked
  const bat = path.join(out, 'run-me.bat');
  for (const [tool, args] of [['building', { action: 'export', path: bat }], ['takeoff', { action: 'save', path: bat }], ['takeoff', { action: 'save', path: path.join(out, 'CON.json') }]]) {
    const r = await call(tool, args);
    check(!r.ok && /not \.bat|device/.test(r.error) && !fs.existsSync(bat), `${tool} ${args.action} to ${path.basename(args.path)}: refused (${r.error})`);
  }
  const tsave = path.join(out, 'made-up takeoff');
  const ts1 = await call('takeoff', { action: 'save', path: tsave });
  check(ts1.ok && ts1.result.written === `${tsave}.json` && fs.existsSync(`${tsave}.json`), `takeoff save: .json added to a bare name (${ts1.ok ? ts1.result.written : ts1.error})`);
  const ts2 = await call('takeoff', { action: 'save', path: `${tsave}.json` });
  check(!ts2.ok && /already exists/.test(ts2.error), `takeoff save over a file: refused (${ts2.error})`);
  // the picture: not blank (the pixels are looked at in the page)
  const pixels = async (b64) => page.evaluate(async (data) => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = `data:image/png;base64,${data}`; });
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let ink = 0; const colors = new Set();
    for (let i = 0; i < d.length; i += 4) { if (d[i] !== 255 || d[i + 1] !== 255 || d[i + 2] !== 255) ink++; if (colors.size < 40) colors.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`); }
    return { w: c.width, h: c.height, ink, colors: colors.size };
  }, b64);
  for (const mode of ['plan', '3d']) {
    const pic = await call('building', { action: 'picture', mode, width: 640, height: 480 });
    const img = pic.ok ? pic.content.find((c) => c.type === 'image') : null;
    const px = img ? await pixels(img.data) : null;
    check(pic.ok && !!img && px.w === 640 && px.h === 480 && px.ink > 3000 && px.colors >= 3 && pic.result.labels >= 3, `building picture (${mode}): not blank (${px ? `${px.ink} pixels drawn, ${px.colors} colors, ${pic.result?.labels} labels` : pic.error})`);
  }
  const sn = await call('snapshot', { target: 'building', width: 400, height: 300 });
  check(sn.ok && sn.result.view && sn.content.some((c) => c.type === 'image'), `snapshot target building gives the same picture (${sn.ok ? sn.result.view : sn.error})`);
  r = await call('building', { action: 'delete', ids: [wl.result.ids[3]] });
  check(r.ok && r.result.removed.length >= 1 && r.result.undo, `building delete: the removed ids are named (${r.ok ? r.result.removed : r.error})`);
  await call('takeoff', { action: 'close' }).catch(() => {});
  r = await call('building', { action: 'remove' });
  check(r.ok, 'the drawn building is removed again (the design is as it was)');
  }
  await browser.close().catch(() => {});
  // quitting with unsaved changes asks the user (as it should): save first so the quit below goes through
  r = await call('document', { action: 'save' });
  check(r.ok && r.result.saved === `${design}.ac3d`, `saved to its file before quitting (${r.ok ? r.result.saved : r.error})`);

  await client.close();

  // bridge starts JDCAD when it is closed: quit it, then call a tool through the entry Claude Desktop would use
  app.kill('SIGTERM');
  await waitFor(() => app.exitCode !== null || app.signalCode !== null, 20000, 'JDCAD to quit');
  check(!readInfo() || readInfo().pid !== app.pid || readInfo().enabled === false, `info file cleared on quit (${JSON.stringify(readInfo())?.slice(0, 80)})`);
  // the config's own launch args plus this sandbox's GPU / no-sandbox flags (running as root under xvfb)
  const launchArgs = [...FLAGS, ...JSON.parse(entry.env.JDCAD_LAUNCH_ARGS || '[]')];
  const b2 = await bridge({ ...entry.env, JDCAD_LAUNCH_ARGS: JSON.stringify(launchArgs), JDCAD_USER_DATA: profile, XDG_CONFIG_HOME: xdg, JDCAD_START_TIMEOUT_MS: '90000' });
  const t0 = Date.now();
  r = await b2.call('get_state');
  check(r.ok && r.result.timeline.length === 0, `first call started JDCAD again (${((Date.now() - t0) / 1000).toFixed(1)} s) ${r.ok ? '' : r.error}`);
  const relaunched = readInfo();
  check(relaunched?.pid && relaunched.pid !== app.pid, `new JDCAD process ${relaunched?.pid}`);
  await b2.client.close();
  try { process.kill(relaunched.pid, 'SIGTERM'); } catch { /* gone */ }
  await sleep(1500);
} catch (e) {
  check(false, `exception: ${e.stack || e}`);
  console.log(app.log.slice(-3000));
}
try { app.kill('SIGKILL'); } catch { /* */ }
const left = readInfo();
if (left?.pid && left.pid !== app.pid) { try { process.kill(left.pid, 'SIGKILL'); } catch { /* gone */ } }
fs.rmSync(out, { recursive: true, force: true });
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
