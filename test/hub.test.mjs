// The AlmostCAD hub's pure rules (electron/hub.cjs), AlmostPDF's main-side helpers (electron/jdpdf.cjs), and that the hub's
// pages, AlmostPDF's theme and the logo assets stay in step with AlmostCAD.
import { test } from 'node:test';
import { PDF_DIR, VECTOR_DIR } from './helpers/siblings.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const hub = require('../electron/hub.cjs');
const jdpdf = require('../electron/jdpdf.cjs');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('hub: the five programs, in the order Home shows them', () => {
  assert.deepEqual(hub.PROGRAMS.map((p) => p.id), ['jdcad', 'jductcam', 'takeoff', 'jdpdf', 'jdvector']);
  assert.deepEqual(hub.PROGRAMS.map((p) => p.name), ['AlmostCAD', 'AlmostCAM', 'AlmostTakeoff', 'AlmostPDF', 'AlmostVector']);
  // AlmostTakeoff is a page of its own now (0.20.0), like AlmostCAD and AlmostPDF; no program is "being built"
  assert.deepEqual(hub.PROGRAMS.map((p) => p.kind), ['page', 'server', 'page', 'page', 'page']);
  assert.deepEqual(hub.statusOf({ kind: hub.PROGRAMS[2].kind }), { status: '', text: 'Ready' });
  assert.equal(hub.nameOf('jdpdf'), 'AlmostPDF');
  assert.equal(hub.TAB_H, 34, 'the strip is as tall as the app bar');
});

test('hub: files from the OS go to their program; flags and other files are skipped', () => {
  assert.equal(hub.programForFile('C:\\jobs\\curb.JDCAD'), 'jdcad');
  assert.equal(hub.programForFile('/x/Sample Set.PDF'), 'jdpdf');
  assert.equal(hub.programForFile('notes.txt'), null);
  assert.equal(hub.programForFile('C:\\parts\\Plate.JDV'), 'jdvector');
  assert.equal(hub.programForFile('/x/logo.svg'), 'jdvector');
  assert.equal(hub.programForFile('/x/plate.dxf'), 'jdvector');
  const r = hub.routeOpenPaths(['JDCAD.exe', '--flag', 'a.jdcad', 'b.pdf', 'c.dxf', 'd.jdv', 'e.txt', '', 42], '/work');
  assert.deepEqual(r, { jdcad: [path.resolve('/work', 'a.jdcad')], jdpdf: [path.resolve('/work', 'b.pdf')], jdvector: [path.resolve('/work', 'c.dxf'), path.resolve('/work', 'd.jdv')], first: 'jdcad' });
  assert.equal(hub.routeOpenPaths(['JDCAD.exe', 'b.pdf', 'a.jdcad'], '/work').first, 'jdpdf', 'the first file decides which tab shows');
  assert.equal(hub.routeOpenPaths(['JDCAD.exe', '--flag'], '/work').first, null);
});

test('hub: Ctrl+Tab goes Home -> tabs left to right -> Home, Ctrl+Shift+Tab the other way', () => {
  const tabs = ['jdcad', 'jdpdf'];
  assert.equal(hub.cycleTab(tabs, 'home', 1), 'jdcad');
  assert.equal(hub.cycleTab(tabs, 'jdcad', 1), 'jdpdf');
  assert.equal(hub.cycleTab(tabs, 'jdpdf', 1), 'home');
  assert.equal(hub.cycleTab(tabs, 'home', -1), 'jdpdf');
  assert.equal(hub.cycleTab([], 'home', 1), 'home');
  assert.equal(hub.cycleTab(tabs, 'gone', 1), 'jdcad', 'an unknown tab counts as Home');
});

test('hub: views fill the window under the strip', () => {
  assert.deepEqual(hub.viewBounds({ width: 1600, height: 860 }), { x: 0, y: 34, width: 1600, height: 826 });
  assert.deepEqual(hub.viewBounds({ width: 10, height: 20 }), { x: 0, y: 34, width: 10, height: 0 });
  assert.deepEqual(hub.viewBounds(null), { x: 0, y: 34, width: 0, height: 0 });
});

test('hub: opening a tab adds it once; closing shows the neighbour, else Home', () => {
  assert.deepEqual(hub.withTab([], 'jdcad'), ['jdcad']);
  assert.deepEqual(hub.withTab(['jdcad'], 'jdcad'), ['jdcad']);
  assert.deepEqual(hub.withTab(['jdcad'], 'jdpdf'), ['jdcad', 'jdpdf']);
  assert.throws(() => hub.withTab([], 'excel'), /unknown program/);
  // the tab that showed goes: the one that slides into its place shows, else the one to its left, else Home
  assert.deepEqual(hub.withoutTab(['jdcad', 'jductcam', 'jdpdf'], 'jductcam', 'jductcam'), { tabs: ['jdcad', 'jdpdf'], active: 'jdpdf' });
  assert.deepEqual(hub.withoutTab(['jdcad', 'jdpdf'], 'jdpdf', 'jdpdf'), { tabs: ['jdcad'], active: 'jdcad' });
  assert.deepEqual(hub.withoutTab(['jdpdf'], 'jdpdf', 'jdpdf'), { tabs: [], active: 'home' });
  // another tab goes: what shows stays
  assert.deepEqual(hub.withoutTab(['jdcad', 'jdpdf'], 'jdcad', 'jdpdf'), { tabs: ['jdpdf'], active: 'jdpdf' });
  assert.deepEqual(hub.withoutTab(['jdcad'], 'jdcad', 'home'), { tabs: [], active: 'home' });
});

test('hub: the JDuctCAM tab shows only its own server on its own port', () => {
  assert.equal(hub.isJductcamUrl('http://127.0.0.1:8474/', 8474), true);
  assert.equal(hub.isJductcamUrl('http://127.0.0.1:8474/api/first_cut_checklist', 8474), true);
  assert.equal(hub.isJductcamUrl('http://127.0.0.1:8475/', 8474), false);
  assert.equal(hub.isJductcamUrl('http://localhost:8474/', 8474), false);
  assert.equal(hub.isJductcamUrl('https://127.0.0.1:8474/', 8474), false);
  assert.equal(hub.isJductcamUrl('http://127.0.0.1:8474', 8474), true, 'an origin without a path (permission checks)');
  assert.equal(hub.isJductcamUrl('not a url', 8474), false);
});

test('hub: what Home and the tabs say about a program', () => {
  assert.deepEqual(hub.statusOf({ kind: 'soon' }), { status: 'soon', text: 'Being built for the next update' });
  assert.deepEqual(hub.statusOf({ kind: 'page', state: 'running', open: false }), { status: 'on', text: 'Ready' });
  assert.deepEqual(hub.statusOf({ kind: 'page', state: 'running', open: true }), { status: 'on', text: 'Open' });
  assert.deepEqual(hub.statusOf({ kind: 'server', state: 'starting', detail: 'Starting JDuctCAM…' }), { status: 'busy', text: 'Starting…' });
  assert.deepEqual(hub.statusOf({ kind: 'server', state: 'missing' }), { status: 'warn', text: 'Not found on this PC' });
  assert.deepEqual(hub.statusOf({ kind: 'server', state: 'error', detail: 'python not found' }), { status: 'off', text: 'Could not start' }, 'the error itself is for the waiting panel');
  assert.deepEqual(hub.statusOf({ kind: 'server', state: 'stopped', detail: 'JDuctCAM stopped (exit code 1)' }), { status: 'off', text: 'Stopped' });
  assert.deepEqual(hub.statusOf({ kind: 'server' }), { status: '', text: 'Starts when you open it' });
  assert.deepEqual(hub.statusOf({ kind: 'page' }), { status: '', text: 'Ready' });
});

test('hub: the window title follows what shows', () => {
  assert.equal(hub.windowTitle('home', 'x'), 'AlmostCAD');
  assert.equal(hub.windowTitle('jdcad', 'Roof curb* - AlmostCAD'), 'Roof curb* - AlmostCAD');
  assert.equal(hub.windowTitle('jdcad', ''), 'AlmostCAD');
  assert.equal(hub.windowTitle('jductcam', 'JDuctCAM'), 'AlmostCAM - AlmostCAD'); // the separate Python program still names itself JDuctCAM
  assert.equal(hub.windowTitle('jductcam', 'JDuctCAM — Nesting'), 'JDuctCAM — Nesting - AlmostCAD');
  assert.equal(hub.windowTitle('jdpdf', 'Sample Set.pdf'), 'Sample Set.pdf - AlmostPDF - AlmostCAD');
  assert.equal(hub.windowTitle('jductcam', ''), 'AlmostCAM - AlmostCAD');
  // a page that names itself gets the program's name once, never twice
  assert.equal(hub.windowTitle('jdpdf', 'AlmostPDF'), 'AlmostPDF - AlmostCAD');
  assert.equal(hub.windowTitle('jdvector', 'Plate'), 'Plate - AlmostVector - AlmostCAD');
  assert.equal(hub.windowTitle('jdvector', '• Plate - AlmostVector'), '• Plate - AlmostVector - AlmostCAD');
  assert.equal(hub.windowTitle('jdvector', ''), 'AlmostVector - AlmostCAD');
  assert.equal(hub.windowTitle('jdpdf', '• Sample Set.pdf - AlmostPDF'), '• Sample Set.pdf - AlmostPDF - AlmostCAD');
  assert.equal(hub.windowTitle('jductcam', 'AlmostCAM'), 'AlmostCAM - AlmostCAD');
  assert.equal(hub.windowTitle('jductcam', 'Nesting — AlmostCAM'), 'Nesting - AlmostCAM - AlmostCAD');
  assert.equal(hub.windowTitle('jductcam', 'AlmostCAM (test)'), 'AlmostCAM (test) - AlmostCAD');
  assert.equal(hub.windowTitle('jdpdf', 'Notes on AlmostPDF use.pdf'), 'Notes on AlmostPDF use.pdf - AlmostCAD', 'a file that has the name in it is left as it is');
  assert.equal(hub.windowTitle('jdcad', 'JDCAD'), 'AlmostCAD');
});

test('hub: its own settings file is cleaned (defaults, no junk, a known program as the last one)', () => {
  const memo = { snooze: null, whatsNew: null, lastVersion: '' }; // the updater's (test/updates.test.mjs)
  assert.deepEqual(hub.cleanHubPrefs(null), { showHome: true, lastProgram: 'jdcad', jductcamFolder: '', folders: [], update: memo, palette: { recent: {} }, pdfEngine: 'preview', vectorEngine: 'preview', enginesChosen: false, takeoffEngine: 'preview', takeoffChosen: false });
  assert.deepEqual(hub.cleanHubPrefs({ showHome: false, lastProgram: 'jdpdf', jductcamFolder: 'C:\\DuctCAM', x: 1 }), { showHome: false, lastProgram: 'jdpdf', jductcamFolder: 'C:\\DuctCAM', folders: [], update: memo, palette: { recent: {} }, pdfEngine: 'preview', vectorEngine: 'preview', enginesChosen: false, takeoffEngine: 'preview', takeoffChosen: false });
  assert.equal(hub.cleanHubPrefs({ lastProgram: 'takeoff' }).lastProgram, 'takeoff', 'AlmostTakeoff can be the program that shows at start');
  assert.equal(hub.cleanHubPrefs({ lastProgram: 'rm -rf' }).lastProgram, 'jdcad');
  assert.equal(hub.cleanHubPrefs([1]).showHome, true);
});

test('hub: prompt() / confirm() / alert() text from the JDuctCAM page is strings only, capped', () => {
  assert.deepEqual(hub.cleanPrompt({ message: 'Etch text:', value: undefined }), { kind: 'prompt', message: 'Etch text:', value: '' });
  assert.deepEqual(hub.cleanPrompt(null), { kind: 'prompt', message: '', value: '' });
  assert.equal(hub.cleanPrompt({ message: 'x'.repeat(3000) }).message.length, 2000);
  assert.equal(hub.cleanPrompt({ value: 'y'.repeat(5000) }).value.length, 2000);
  assert.deepEqual(hub.cleanPrompt({ kind: 'confirm', message: 'Delete this favourite?', value: 'z' }), { kind: 'confirm', message: 'Delete this favourite?', value: '' });
  assert.equal(hub.cleanPrompt({ kind: 'alert' }).kind, 'alert');
  assert.equal(hub.cleanPrompt({ kind: 'exec' }).kind, 'prompt', 'anything else is a plain prompt');
});

test('jdpdf: recent list - newest first, one entry per file (any case on Windows), capped', () => {
  let list = [];
  for (let i = 0; i < 20; i++) list = jdpdf.addRecentEntry(list, `C:\\sets\\set${i}.pdf`, i, true);
  assert.equal(list.length, jdpdf.MAX_RECENT);
  assert.equal(list[0].path, 'C:\\sets\\set19.pdf');
  list = jdpdf.addRecentEntry(list, 'c:\\SETS\\set10.PDF', 99, true);
  assert.equal(list[0].path, 'c:\\SETS\\set10.PDF');
  assert.equal(list.filter((e) => e.path.toLowerCase() === 'c:\\sets\\set10.pdf').length, 1);
  assert.deepEqual(jdpdf.addRecentEntry([null, { path: '' }, 'x'], '/a.pdf', 5, false), [{ path: '/a.pdf', name: 'a.pdf', time: 5 }]);
});

test('jdpdf: reads a file by absolute path only; writes through a temp file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jdpdf-test-'));
  const f = path.join(dir, 'a.pdf');
  fs.writeFileSync(f, Buffer.from('%PDF-1.7 test'));
  const r = await jdpdf.readPdfFile(f);
  assert.equal(r.name, 'a.pdf');
  assert.equal(Buffer.from(r.bytes).toString(), '%PDF-1.7 test');
  await assert.rejects(() => jdpdf.readPdfFile('a.pdf'), /absolute path required/);
  await assert.rejects(() => jdpdf.readPdfFile(dir), /is not a file/);
  await jdpdf.writeAtomic(f, new Uint8Array([1, 2, 3]));
  assert.deepEqual([...fs.readFileSync(f)], [1, 2, 3]);
  assert.deepEqual(fs.readdirSync(dir), ['a.pdf'], 'no temp file left');
  assert.throws(() => jdpdf.absPath('rel/x.pdf'), /absolute path required/);
  assert.throws(() => jdpdf.absPath('/x\0y'), /absolute path required/);
  assert.equal(jdpdf.PDF_PAGE.test('app://jdcad/jdpdf/index.html'), true);
  assert.equal(jdpdf.PDF_PAGE.test('app://jdcad/index.html'), false);
});

// ── the pages, the theme and the logo stay in step ──

/** Custom properties of the first rule whose selector starts with `sel`. */
function themeBlock(css, sel) {
  const i = css.indexOf(sel);
  assert.ok(i >= 0, `${sel} not found`);
  const end = css.indexOf('}', i);
  assert.ok(end > i, `${sel}: the block is not closed`);
  const body = css.slice(css.indexOf('{', i) + 1, end);
  return Object.fromEntries([...body.matchAll(/((?:--[\w-]+)|color-scheme):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const jdpdfTheme = path.join(PDF_DIR, 'src', 'styles', 'theme.css');
test('jdpdf: the PDF files of a folder (Combine > Add Folder), and which links may open', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jdpdf-list-'));
  for (const n of ['M-10.pdf', 'M-2.PDF', 'notes.txt', 'A-1.pdf']) fs.writeFileSync(path.join(dir, n), 'x');
  fs.mkdirSync(path.join(dir, 'sub.pdf'));
  const list = await jdpdf.listPdfs(dir);
  assert.deepEqual(list.map((e) => e.name), ['A-1.pdf', 'M-2.PDF', 'M-10.pdf'], 'PDFs only, files only, in sheet order');
  assert.equal(list[0].path, path.join(dir, 'A-1.pdf'));
  await assert.rejects(() => jdpdf.listPdfs('relative'), /absolute path required/);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.deepEqual(jdpdf.linkTarget('https://example.com/spec.pdf'), { kind: 'external', url: 'https://example.com/spec.pdf' });
  assert.deepEqual(jdpdf.linkTarget('mailto:shop@example.com'), { kind: 'external', url: 'mailto:shop@example.com' });
  assert.deepEqual(jdpdf.linkTarget('file:///C:/Jobs/2614/M-401%20details.pdf'), { kind: 'path', path: 'C:\\Jobs\\2614\\M-401 details.pdf' });
  assert.deepEqual(jdpdf.linkTarget('file://server/jobs/a.pdf'), { kind: 'path', path: '\\\\server\\jobs\\a.pdf' });
  assert.deepEqual(jdpdf.linkTarget('C:\\Jobs\\a.pdf'), { kind: 'path', path: 'C:\\Jobs\\a.pdf' });
  assert.equal(jdpdf.linkTarget('\\\\server\\jobs\\a.pdf').kind, 'path');
  for (const bad of ['javascript:alert(1)', 'relative/a.pdf', '', 'ftp://x/y']) assert.throws(() => jdpdf.linkTarget(bad), /only web, mail and file links open/, bad);
});

test('jdpdf: a link opens documents and folders, never a program (a PDF from outside can carry such a link)', async () => {
  const folders = new Set(['\\\\SERVER\\Jobs', '\\\\SERVER\\Jobs\\2023.10 Westfield']);
  const stat = async (p) => {
    if (!folders.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return { isDirectory: () => true };
  };
  assert.equal(await jdpdf.checkLinkPath('C:\\Jobs\\M-401.pdf', stat), 'file');
  assert.equal(await jdpdf.checkLinkPath('C:\\Specs\\23 31 13.DOCX', stat), 'file');
  // (0.112) an office document never opens from a network path (it would hand the server this PC's sign-in, and run macros)
  for (const net of ['\\\\SERVER\\Specs\\23 31 13.DOCX', '\\\\SERVER\\Specs\\takeoff.xlsx', '//server/specs/a.doc', '\\\\10.0.0.5\\x\\notes.rtf']) {
    await assert.rejects(jdpdf.checkLinkPath(net, stat), /never opens an office document from the network/, net);
  }
  assert.equal(await jdpdf.checkLinkPath('\\\\SERVER\\Jobs\\M-401.pdf', stat), 'file', 'a drawing from the network still opens');
  assert.equal(await jdpdf.checkLinkPath('\\\\SERVER\\Jobs', stat), 'folder');
  assert.equal(await jdpdf.checkLinkPath('\\\\SERVER\\Jobs\\2023.10 Westfield', stat), 'folder');
  for (const bad of ['C:\\Windows\\System32\\calc.exe', '\\\\evil\\share\\setup.EXE', 'C:\\x\\run.bat', 'C:\\x\\M-401.pdf.lnk', 'C:\\x\\a.ps1', 'C:\\Windows\\System32\\cmd', 'C:\\x.pdf:evil.exe']) {
    await assert.rejects(jdpdf.checkLinkPath(bad, stat), /never starts a program|files and folders only/, bad);
  }
  for (const bad of ['exe', 'bat', 'cmd', 'ps1', 'vbs', 'js', 'hta', 'msi', 'scr', 'lnk', 'url', 'html', 'docm', 'xlsm']) assert.ok(!jdpdf.LINK_FILE_TYPES.has(bad), bad);
  const theirs = path.join(PDF_DIR, 'electron', 'links.cjs');
  if (fs.existsSync(theirs)) assert.deepEqual([...jdpdf.LINK_FILE_TYPES].sort(), [...createRequire(import.meta.url)(theirs).LINK_FILE_TYPES].sort(), 'the same list as AlmostPDF itself');
});

test('AlmostPDF uses exactly AlmostCAD\'s theme colours (dark and light)', { skip: !fs.existsSync(jdpdfTheme) && 'the JDPDF repo is not beside this one' }, () => {
  const cad = fs.readFileSync(path.join(ROOT, 'src/styles/app.css'), 'utf8');
  const pdf = fs.readFileSync(jdpdfTheme, 'utf8');
  const hubOnly = new Set(['--glow', '--steel-hi', '--steel-lo', '--hub-bg', '--hub-line', '--hub-art']); // the hub's own pages
  for (const sel of [':root, :root[data-theme="dark"]', ':root[data-theme="light"]']) {
    const a = themeBlock(cad, sel);
    const b = themeBlock(pdf, sel);
    for (const [k, v] of Object.entries(b)) assert.equal(a[k], v, `${sel} ${k}: AlmostPDF has ${v}, AlmostCAD ${a[k]}`);
    for (const k of Object.keys(a)) if (!hubOnly.has(k)) assert.ok(k in b, `${sel} ${k} is missing from AlmostPDF's theme`);
  }
});

const JDV_DIR = VECTOR_DIR;
test('AlmostVector uses exactly AlmostCAD\'s theme colours (dark and light)', { skip: !fs.existsSync(path.join(JDV_DIR, 'src', 'styles', 'theme.css')) && 'the JDVector repo is not beside this one' }, () => {
  const cad = fs.readFileSync(path.join(ROOT, 'src/styles/app.css'), 'utf8');
  const vec = fs.readFileSync(path.join(JDV_DIR, 'src', 'styles', 'theme.css'), 'utf8');
  for (const sel of [':root, :root[data-theme="dark"]', ':root[data-theme="light"]']) {
    const a = themeBlock(cad, sel);
    const b = themeBlock(vec, sel);
    for (const [k, v] of Object.entries(b)) assert.equal(a[k], v, `${sel} ${k}: AlmostVector has ${v}, AlmostCAD ${a[k]}`);
  }
});

test('the logo look: the dark theme is the logo palette, every hub value comes from the theme', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/app.css'), 'utf8');
  const dark = themeBlock(css, ':root, :root[data-theme="dark"]');
  const light = themeBlock(css, ':root[data-theme="light"]');
  for (const k of ['--glow', '--steel-hi', '--steel-lo', '--hub-bg', '--hub-line', '--hub-art']) {
    assert.ok(dark[k] && light[k], `${k} is in both themes`);
  }
  assert.equal(dark['--app-bg'], '#06080d');
  assert.equal(dark['--accent'], '#2f8fd8', 'the logo\'s glow blue is AlmostCAD\'s accent');
  const hubCss = fs.readFileSync(path.join(ROOT, 'src/hub/hub.css'), 'utf8');
  // masks only use alpha (black = keep): they are not colours
  const noMasks = hubCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(-webkit-)?mask-image:[^;]+;/g, '');
  assert.deepEqual(noMasks.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) || [], [], 'hub.css colours go through the theme');
});

test('the hub pages and the logo pictures are in the source and go into dist', () => {
  for (const f of ['src/hub/hub.html', 'src/hub/hub.js', 'src/hub/hub.css', 'src/hub/splash.html', 'src/hub/prompt.html',
    'assets/brand/logo.jpg', 'assets/brand/swirl.jpg', 'assets/brand/swirl-64.png', 'assets/brand/wordmark.jpg', 'assets/jdcad.ico', 'assets/jdcad.png']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} exists`);
  }
  const build = fs.readFileSync(path.join(ROOT, 'build.mjs'), 'utf8');
  for (const f of ['hub.html', 'splash.html', 'prompt.html', 'brand/logo.jpg', 'brand/swirl.jpg', 'brand/swirl-64.png', 'brand/wordmark.jpg', "'src/hub/hub.js'", 'jdpdf']) {
    assert.ok(build.includes(f), `build.mjs handles ${f}`);
  }
  // the multi-size app icon (16 .. 256), like the one it replaces
  const ico = fs.readFileSync(path.join(ROOT, 'assets/jdcad.ico'));
  assert.equal(ico.readUInt16LE(2), 1, 'an icon file');
  assert.equal(ico.readUInt16LE(4), 7, 'seven sizes');
});

test('the theme\'s copies follow it: the build instructions page and the ViewCube (dark)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/app.css'), 'utf8');
  const dark = themeBlock(css, ':root, :root[data-theme="dark"]');
  const page = fs.readFileSync(path.join(ROOT, 'src/motion/buildPage.js'), 'utf8');
  const copy = page.slice(page.indexOf('const THEME_DARK = `'), page.indexOf('`;', page.indexOf('const THEME_DARK = `')));
  const norm = (v) => v.replace(/\s+/g, '').replace(/0\.(\d)/g, '.$1');
  for (const [k, v] of copy.matchAll(/(--[\w-]+):([^;`]+)/g).map((m) => [m[1], m[2]])) {
    assert.equal(norm(v), norm(dark[k]), `build page ${k}`);
  }
  const cube = fs.readFileSync(path.join(ROOT, 'src/view/viewcube.js'), 'utf8');
  assert.match(cube, /--vc-bg:#0b0f16;--vc-fg:#e3e9f1;--vc-border:#2b3647/, 'the ViewCube menu uses the panel colours');
});
