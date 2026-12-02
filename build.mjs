// JDCAD build: bundles the renderer (src/app.js) and the geometry worker (src/kernel/worker.js)
// into dist/, copies the WASM binaries and static files, and builds the build instructions page's viewer first (its
// text goes into the renderer). `node build.mjs [--watch] [--min]`.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
// every bundle this build ships, as esbuild's metafile says what went into it: tools/notices.mjs writes the third-party
// license notices (dist/THIRD-PARTY-NOTICES.txt) from them, and the build fails on a package with no license text or a license
// that may not ship
const metafiles = [];
const ship = async (cfg) => { const r = await esbuild.build({ metafile: true, ...cfg }); metafiles.push(r.metafile); return r; };
const dist = path.join(root, 'dist');
const watch = process.argv.includes('--watch');
const release = process.argv.includes('--release'); // minified, no source maps (what the .exe ships)
const minify = release || process.argv.includes('--min');
fs.mkdirSync(dist, { recursive: true });

const copies = [
  ['node_modules/replicad-opencascadejs/dist/replicad_single.wasm', 'occt.wasm'],
  ['node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm', 'planegcs.wasm'],
  ['src/index.html', 'index.html'],
  ['assets/jdcad.png', 'jdcad.png'],
  // the hub: the tab strip + Home, the loading screen, the prompt dialog of the JDuctCAM tab, the logo pictures
  ['src/hub/hub.html', 'hub.html'],
  ['src/hub/splash.html', 'splash.html'],
  ['src/hub/prompt.html', 'prompt.html'],
  ['src/hub/splash.js', 'splash.js'], // (0.112) their scripts are files: the pages allow no inline script (PAGE_CSP)
  ['src/hub/prompt.js', 'prompt.js'],
  ['src/hub/palette.html', 'palette.html'], // the command palette (Ctrl+K): electron/palette.cjs
  ['assets/brand/logo.jpg', 'brand/logo.jpg'],
  ['assets/brand/swirl.jpg', 'brand/swirl.jpg'],
  ['assets/brand/swirl-64.png', 'brand/swirl-64.png'],
  ['assets/brand/wordmark.jpg', 'brand/wordmark.jpg'],
  // In-canvas Render's denoiser (Open Image Denoise's weights, Apache-2.0: assets/oidn/LICENSE.txt)
  ['assets/oidn/rt_hdr_alb_nrm.tza', 'oidn/rt_hdr_alb_nrm.tza'],
  ['assets/oidn/rt_hdr.tza', 'oidn/rt_hdr.tza'],
  ['assets/oidn/LICENSE.txt', 'oidn/LICENSE.txt'],
  ['src/render/gpu/THIRD-PARTY.txt', 'oidn/THIRD-PARTY.txt'],
  // the geometry engine's notices (occt-wasm, MIT: the fillet's variable radius and failed-edge naming)
  ['src/kernel/THIRD-PARTY.txt', 'kernel/THIRD-PARTY.txt'],
];
const walkMaps = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walkMaps(f);
    else if (e.name.endsWith('.map')) fs.rmSync(f);
  }
};
if (release) walkMaps(dist);
// (c119w) app.js's chunks are named by their content: the last build's go first (dist/ ships whole in app.asar)
if (!watch) fs.rmSync(path.join(dist, 'chunks'), { recursive: true, force: true });
for (const [from, to] of copies) {
  const src = path.join(root, from);
  if (!fs.existsSync(src)) continue;
  fs.mkdirSync(path.dirname(path.join(dist, to)), { recursive: true });
  fs.copyFileSync(src, path.join(dist, to));
}

// the Revit reader (rvt-rs, Apache-2.0, built from source: vendor/rvt/SOURCE.txt) goes to dist/vendor/rvt/
{
  const rvtSrc = path.join(root, 'vendor', 'rvt');
  if (fs.existsSync(path.join(rvtSrc, 'rvt_bg.wasm'))) fs.cpSync(rvtSrc, path.join(dist, 'vendor', 'rvt'), { recursive: true });
  else console.warn('[build] vendor/rvt has no rvt_bg.wasm: Revit files will not open in this build');
}

// The building engine (Apache-2.0, bundled from source by tools/vendor-bim.mjs: vendor/bim/SOURCE.txt) goes to dist/vendor/bim/;
// src/building/engine.js loads bim.js at run time, in the building worker (dist/building-worker.js) and in the page
{
  const bimSrc = path.join(root, 'vendor', 'bim');
  if (fs.existsSync(path.join(bimSrc, 'bim.js'))) fs.cpSync(bimSrc, path.join(dist, 'vendor', 'bim'), { recursive: true });
  else console.warn('[build] vendor/bim has no bim.js: building models will not open in this build (node tools/vendor-bim.mjs)');
}

// RENDER's photographed environments (Poly Haven, CC0): the assets/environments/*.hdr its manifest.json lists go to
// dist/environments/ with the manifest (thumbnails, sources); the renderer offers only these (__JDCAD_ENV_FILES__).
// tools/env-manifest.mjs writes the manifest from the files.
const envSrc = path.join(root, 'assets', 'environments');
const envOut = path.join(dist, 'environments');
fs.rmSync(envOut, { recursive: true, force: true });
const envFiles = [];
if (fs.existsSync(path.join(envSrc, 'manifest.json'))) {
  const manifest = JSON.parse(fs.readFileSync(path.join(envSrc, 'manifest.json'), 'utf8'));
  fs.mkdirSync(envOut, { recursive: true });
  for (const f of manifest.files || []) {
    const from = path.join(envSrc, path.basename(String(f.file || '')));
    if (!f.file || !fs.existsSync(from)) throw new Error(`assets/environments/manifest.json lists ${f.file}, which is not there (node tools/env-manifest.mjs writes it from the files)`);
    fs.copyFileSync(from, path.join(envOut, path.basename(f.file)));
    envFiles.push(path.basename(f.file));
  }
  fs.copyFileSync(path.join(envSrc, 'manifest.json'), path.join(envOut, 'manifest.json'));
}

// Emscripten glue references node builtins behind runtime checks; stub them for the browser.
const nodeStubs = {
  name: 'node-stubs',
  setup(b) {
    const mods = ['fs', 'path', 'crypto', 'module', 'url', 'worker_threads', 'os', 'perf_hooks', 'child_process'];
    const re = new RegExp(`^(node:)?(${mods.join('|')})$`);
    b.onResolve({ filter: re }, (a) => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default {}; export const createRequire = () => () => ({}); export const fileURLToPath = (u) => u; export const dirname = (p) => p;', loader: 'js' }));
  },
};

const common = {
  bundle: true,
  format: 'esm',
  target: ['chrome120'],
  sourcemap: release ? false : 'linked',
  minify,
  logLevel: 'info',
  loader: { '.json': 'json', '.wasm': 'file' },
  plugins: [nodeStubs],
  define: { 'process.env.NODE_ENV': '"production"' },
};

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// the build instructions web page's viewer (src/motion/buildview/viewer.js): one small script for older phone
// browsers too, always minified; the app writes its text into each exported page (__JDCAD_BUILD_VIEWER__)
const viewer = await ship({
  entryPoints: [path.join(root, 'src/motion/buildview/viewer.js')], bundle: true, format: 'iife', target: ['es2019'],
  minify: true, legalComments: 'none', write: false, logLevel: 'info',
});
const viewerJs = viewer.outputFiles[0].text;
fs.writeFileSync(path.join(dist, 'build-viewer.js'), viewerJs);

// AlmostPDF, the hub's PDF tab: its own repo beside this one (..\\AlmostPDF or ..\\JDPDF, or JDPDF_DIR), built as its standalone page into
// dist/jdpdf/. Its libraries resolve from this repo's node_modules (the same versions as JD PDF's package.json).
// the folder beside this one: AlmostPDF (as cloned from the code host) or JDPDF (the developer's PCs)
const sibling = (...names) => names.map((n) => path.join(root, '..', n)).find((d) => fs.existsSync(path.join(d, 'src', 'main.js'))) || path.join(root, '..', names[0]);
const jdpdfDir = path.resolve(process.env.JDPDF_DIR || sibling('AlmostPDF', 'JDPDF'));
if (!fs.existsSync(path.join(jdpdfDir, 'src', 'main.js'))) {
  throw new Error(`AlmostPDF's source was not found in ${jdpdfDir} (its repo goes beside this one as AlmostPDF or JDPDF, or set JDPDF_DIR)`);
}
const jdpdfOut = path.join(dist, 'jdpdf');
fs.mkdirSync(jdpdfOut, { recursive: true });
const pdfjsDir = path.join(root, 'node_modules', 'pdfjs-dist');
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const src = path.join(pdfjsDir, d);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(jdpdfOut, 'pdfjs', d), { recursive: true });
}
fs.copyFileSync(path.join(jdpdfDir, 'src', 'index.html'), path.join(jdpdfOut, 'index.html'));
for (const f of ['jdpdf.png', 'jdpdf.ico']) if (fs.existsSync(path.join(jdpdfDir, 'assets', f))) fs.copyFileSync(path.join(jdpdfDir, 'assets', f), path.join(jdpdfOut, f));
const jdpdfPkg = JSON.parse(fs.readFileSync(path.join(jdpdfDir, 'package.json'), 'utf8'));
let jdpdfCommit = '';
try {
  const head = fs.readFileSync(path.join(jdpdfDir, '.git', 'HEAD'), 'utf8').trim();
  const ref = head.startsWith('ref: ') ? head.slice(5) : '';
  jdpdfCommit = ref ? fs.readFileSync(path.join(jdpdfDir, '.git', ref), 'utf8').trim().slice(0, 7) : head.slice(0, 7);
} catch { /* not a git checkout (a copy of the source): no commit */ }
fs.writeFileSync(path.join(jdpdfOut, 'version.json'), JSON.stringify({ version: jdpdfPkg.version, commit: jdpdfCommit }) + '\n');
const jdpdfCommon = { ...common, plugins: [], nodePaths: [path.join(root, 'node_modules')], loader: { '.json': 'json' }, legalComments: 'none' };

// AlmostVector (its repo beside this one as AlmostVector or JDVector, or JDVECTOR_DIR), the hub's vector drawing tab: built with its own
// tools/app-bundle.mjs (the app, the theme + module styles, the license notices) into dist/jdvector/. Its libraries (immer,
// path-bool, pdf-lib, fast-xml-parser) resolve from THIS repo's node_modules even when JDVector has its own.
const jdvDir = path.resolve(process.env.JDVECTOR_DIR || sibling('AlmostVector', 'JDVector'));
if (!fs.existsSync(path.join(jdvDir, 'src', 'main.js'))) {
  throw new Error(`AlmostVector's source was not found in ${jdvDir} (its repo goes beside this one as AlmostVector or JDVector, or set JDVECTOR_DIR)`);
}
const jdvOut = path.join(dist, 'jdvector');
fs.mkdirSync(jdvOut, { recursive: true });
fs.copyFileSync(path.join(jdvDir, 'src', 'index.html'), path.join(jdvOut, 'index.html'));
for (const f of ['jdvector.png', 'jdvector.ico', 'jdvector.svg']) if (fs.existsSync(path.join(jdvDir, 'assets', f))) fs.copyFileSync(path.join(jdvDir, 'assets', f), path.join(jdvOut, f));
const jdvPkg = JSON.parse(fs.readFileSync(path.join(jdvDir, 'package.json'), 'utf8'));
let jdvCommit = '';
try {
  const head = fs.readFileSync(path.join(jdvDir, '.git', 'HEAD'), 'utf8').trim();
  const ref = head.startsWith('ref: ') ? head.slice(5) : '';
  jdvCommit = ref ? fs.readFileSync(path.join(jdvDir, '.git', ref), 'utf8').trim().slice(0, 7) : head.slice(0, 7);
} catch { /* not a git checkout (a copy of the source): no commit */ }
fs.writeFileSync(path.join(jdvOut, 'version.json'), JSON.stringify({ version: jdvPkg.version, commit: jdvCommit }) + '\n');
const jdvFromHere = {
  name: 'jdvector-deps-from-jdcad',
  setup(b) {
    const inJdv = (d) => d && d.startsWith(jdvDir) && !d.includes(`${path.sep}node_modules${path.sep}`);
    b.onResolve({ filter: /^[^./]/ }, async (a) => {
      if (a.pluginData === 'jdv-retry' || a.kind === 'entry-point' || /^(node:|[a-z]:)/i.test(a.path) || !inJdv(a.resolveDir)) return undefined;
      const r = await b.resolve(a.path, { resolveDir: root, kind: a.kind, pluginData: 'jdv-retry' });
      return r.errors.length ? undefined : r;
    });
  },
};
const jdvBuilds = await (async () => {
  const { appBuilds } = await import(pathToFileURL(path.join(jdvDir, 'tools', 'app-bundle.mjs')).href);
  // (the module-styles-alone build, jdvector.css, is for a host that has no theme of its own: the hub's page carries the theme in app.css)
  return appBuilds({ root: jdvDir, dist: jdvOut, release }).filter((b) => !/jdvector\.css$/.test(b.outfile)).map((b) => ({ ...b, plugins: [...(b.plugins || []), jdvFromHere] }));
})();

// JD Takeoff, the hub's takeoff tab: its page (src/jdtakeoff/ui) is written with JD PDF's UI kit (dom helpers, icons,
// theme and classes, from the sibling JDPDF repo through the '@jdpdf' alias); pdf.js's worker and data are JD PDF's
// (dist/jdpdf/). The engine (src/jdtakeoff/engine) is JDcad's own.
const tkOut = path.join(dist, 'jdtakeoff');
fs.mkdirSync(tkOut, { recursive: true });
fs.copyFileSync(path.join(root, 'src', 'jdtakeoff', 'ui', 'index.html'), path.join(tkOut, 'index.html'));
fs.copyFileSync(path.join(root, 'src', 'jdtakeoff', 'THIRD-PARTY.txt'), path.join(tkOut, 'THIRD-PARTY.txt')); // the notices of what it is built on
const tkCommon = { ...jdpdfCommon, alias: { '@jdpdf': path.join(jdpdfDir, 'src') } };
// AlmostTakeoff's OCR (src/jdtakeoff/ui/ocr.js): Tesseract's worker (built here from tesseract.js's own worker source),
// its WebAssembly core (the LSTM builds: plain, SIMD, relaxed SIMD; the worker picks what the PC runs) and the English
// data (tessdata's eng, best int) — files of the program, never fetched. Notices in THIRD-PARTY.txt.
const ocrOut = path.join(tkOut, 'ocr');
fs.rmSync(ocrOut, { recursive: true, force: true });
fs.mkdirSync(path.join(ocrOut, 'core'), { recursive: true });
fs.mkdirSync(path.join(ocrOut, 'lang'), { recursive: true });
const tessCore = path.join(root, 'node_modules', 'tesseract.js-core');
for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) fs.copyFileSync(path.join(tessCore, f), path.join(ocrOut, 'core', f));
// (unpacked here: the worker's own gunzip is a Node build that needs Buffer)
fs.writeFileSync(path.join(ocrOut, 'lang', 'eng.traineddata'), zlib.gunzipSync(fs.readFileSync(path.join(root, 'node_modules', '@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'))));
for (const f of ['LICENSE']) fs.copyFileSync(path.join(tessCore, f), path.join(ocrOut, 'core', 'LICENSE.txt'));
fs.copyFileSync(path.join(root, 'node_modules', 'tesseract.js', 'LICENSE.md'), path.join(ocrOut, 'LICENSE.txt'));
const tkCss = [path.join(jdpdfDir, 'src', 'styles', 'theme.css'), path.join(jdpdfDir, 'src', 'styles', 'jdpdf.css'), path.join(root, 'src', 'jdtakeoff', 'ui', 'jdtakeoff.css')]
  .map((f) => `@import ${JSON.stringify(f.replace(/\\/g, '/'))};`).join('\n');

// The suite's Help (0.34.0): its page (src/help/ui, JD PDF's kit as AlmostTakeoff's) and the knowledge base
// (help/ -> dist/help/kb.json, tools/build-help.mjs: a broken link or an unknown command fails the build).
const helpOut = path.join(dist, 'help');
fs.mkdirSync(helpOut, { recursive: true });
fs.copyFileSync(path.join(root, 'src', 'help', 'ui', 'index.html'), path.join(helpOut, 'index.html'));
{
  const { buildHelp } = await import('./tools/build-help.mjs');
  // (a release fails on a broken link; a dev build says so and goes on)
  const r = buildHelp({ out: helpOut, version: pkg.version, strict: release });
  console.log(`[help] ${r.docs} documents (${Object.entries(r.counts).map(([k, v]) => `${v} ${k}`).join(', ')})`);
  if (r.problems.length) console.warn(`[help] ${r.problems.length} problem(s), a release build fails on them:\n${r.problems.slice(0, 20).map((p) => `  - ${p}`).join('\n')}`);
}
const hostCss = [path.join(jdpdfDir, 'src', 'styles', 'theme.css'), path.join(jdpdfDir, 'src', 'styles', 'jdpdf.css')].map((f) => `@import ${JSON.stringify(f.replace(/\\/g, '/'))};`).join('\n');
const helpCss = [path.join(jdpdfDir, 'src', 'styles', 'theme.css'), path.join(jdpdfDir, 'src', 'styles', 'jdpdf.css'), path.join(root, 'src', 'help', 'ui', 'help.css')]
  .map((f) => `@import ${JSON.stringify(f.replace(/\\/g, '/'))};`).join('\n');

const builds = [
  // (c119w) AlmostCAD's page in parts: app.js holds what its window needs to show; what it registers after (the
  // toolsets, the workspaces) and what a command loads when first used are chunks in dist/chunks/, fetched by app.js
  // as it starts (the web version's first screen shows before they are all in; tools/build-web.mjs lists them for the
  // offline copy)
  { ...common, alias: { '@jdpdf': path.join(jdpdfDir, 'src') }, entryPoints: { app: path.join(root, 'src/app.js') }, outdir: dist, splitting: true, chunkNames: 'chunks/[name]-[hash]', define: { ...common.define, __JDCAD_BUILD_VIEWER__: JSON.stringify(viewerJs), __JDCAD_ENV_FILES__: JSON.stringify(envFiles) } },
  { ...common, entryPoints: [path.join(root, 'src/hub/hub.js')], outfile: path.join(dist, 'hub.js') },
  { ...common, entryPoints: [path.join(root, 'src/hub/hub.css')], outfile: path.join(dist, 'hub.css'), sourcemap: false, plugins: [] },
  { ...common, entryPoints: [path.join(root, 'src/hub/palette.js')], outfile: path.join(dist, 'palette.js') },
  { ...common, entryPoints: [path.join(root, 'src/hub/palette.css')], outfile: path.join(dist, 'palette.css'), sourcemap: false, plugins: [] },
  { ...jdpdfCommon, entryPoints: [path.join(jdpdfDir, 'src/main.js')], outfile: path.join(jdpdfOut, 'app.js') },
  { ...jdpdfCommon, entryPoints: [path.join(pdfjsDir, 'legacy/build/pdf.worker.mjs')], outfile: path.join(jdpdfOut, 'pdf.worker.js') },
  // AlmostPDF 0.6.0's Edit PDF page index (hit tests and edits off the page's thread), beside pdf.worker.js (same assetsBase)
  ...(fs.existsSync(path.join(jdpdfDir, 'src/workers/pageindex.worker.js'))
    ? [{ ...jdpdfCommon, entryPoints: [path.join(jdpdfDir, 'src/workers/pageindex.worker.js')], outfile: path.join(jdpdfOut, 'pageindex.worker.js') }] : []),
  { ...jdpdfCommon, entryPoints: [path.join(jdpdfDir, 'src/styles/app.css')], outfile: path.join(jdpdfOut, 'app.css'), sourcemap: false, format: undefined },
  { ...common, entryPoints: [path.join(root, 'src/kernel/worker.js')], outfile: path.join(dist, 'kernel-worker.js') },
  // RENDER's in-canvas path tracer (R3): three/webgpu (its own copy of three's core), three-gpu-pathtracer and oidn-webgpu,
  // loaded by the app the first time In-canvas Render is turned on (src/render/incanvas.js)
  { ...common, entryPoints: [path.join(root, 'src/render/gpu/session.js')], outfile: path.join(dist, 'render-gpu.js') },
  // the Revit reader's worker (round 9): it loads vendor/rvt/rvt.js (rvt-rs's WebAssembly) at run time
  { ...common, entryPoints: [path.join(root, 'src/io/rvtWorker.js')], outfile: path.join(dist, 'rvt-worker.js') },
  // (0.105.0) BUILDING's reader: an architect's IFC (or the IFC a Revit file gives) as real elements and shapes, off the UI thread
  { ...common, entryPoints: [path.join(root, 'src/building/worker.js')], outfile: path.join(dist, 'building-worker.js') },
  // --- c121c --- MANUFACTURE: the toolpath worker (src/cam/worker.js)
  { ...common, entryPoints: [path.join(root, 'src/cam/worker.js')], outfile: path.join(dist, 'cam-worker.js') },
  // --- end c121c ---
  // (0.94.0) TAKEOFF's reader of other trades' IFC models: the meshes, a trade's geometry and its hierarchy, off the UI thread
  { ...common, entryPoints: [path.join(root, 'src/takeoff/ifcmeshWorker.js')], outfile: path.join(dist, 'ifcmesh-worker.js') },
  // --- c117s --- SIMULATION's solver (meshing, the solid studies, shape optimization) off the page's thread
  { ...common, entryPoints: [path.join(root, 'src/sim/worker.js')], outfile: path.join(dist, 'sim-worker.js') },
  // --- end c117s ---
  // (c120m) PRINT's slicer off the page's thread: the layers and the checked G-code (src/print/sliceWorker.js)
  { ...common, entryPoints: [path.join(root, 'src/print/sliceWorker.js')], outfile: path.join(dist, 'print-slice-worker.js') },
  { entryPoints: [path.join(root, 'node_modules/tesseract.js/src/worker-script/browser/index.js')], outfile: path.join(ocrOut, 'worker.min.js'), bundle: true, format: 'iife', target: ['chrome120'], minify: true, legalComments: 'none', define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' }, logLevel: 'info' },
  { ...tkCommon, entryPoints: [path.join(root, 'src/jdtakeoff/ui/main.js')], outfile: path.join(tkOut, 'app.js') },
  { ...tkCommon, stdin: { contents: tkCss, resolveDir: root, loader: 'css', sourcefile: 'jdtakeoff-app.css' }, outfile: path.join(tkOut, 'app.css'), sourcemap: false, format: undefined },
  { ...tkCommon, entryPoints: [path.join(root, 'src/help/ui/main.js')], outfile: path.join(helpOut, 'app.js') },
  { ...tkCommon, stdin: { contents: helpCss, resolveDir: root, loader: 'css', sourcefile: 'help-app.css' }, outfile: path.join(helpOut, 'app.css'), sourcemap: false, format: undefined },
  // the TAKEOFF workspace's sheet reader (pdf.js + pdf-lib): its own script, loaded when a sheet is first opened
  { ...jdpdfCommon, entryPoints: [path.join(root, 'src/takeoff/pdfsheet.js')], outfile: path.join(dist, 'takeoff-pdf.js') },
  { ...common, entryPoints: [path.join(root, 'src/styles/app.css')], outfile: path.join(dist, 'app.css'), sourcemap: false, plugins: [] },
  // the MCP bridge Claude Desktop runs (JDCAD.exe as Node): one self-contained CommonJS file
  {
    entryPoints: [path.join(root, 'src/automation/bridge.js')], outfile: path.join(dist, 'mcp', 'jdcad-mcp.cjs'),
    bundle: true, platform: 'node', format: 'cjs', target: ['node20'], minify, sourcemap: false, logLevel: 'info',
    define: { __JDCAD_VERSION__: JSON.stringify(pkg.version) },
    banner: { js: `// AlmostCAD ${pkg.version} MCP bridge (generated by build.mjs from src/automation/bridge.js)` },
  },
  // electron-updater for the main process (electron/updates.cjs): one self-contained file, so app.asar still carries no
  // node_modules. 'electron' stays the runtime's own.
  {
    entryPoints: [path.join(root, 'node_modules', 'electron-updater', 'out', 'main.js')], outfile: path.join(dist, 'main', 'electron-updater.cjs'),
    bundle: true, platform: 'node', format: 'cjs', target: ['node20'], minify, sourcemap: false, logLevel: 'warning', external: ['electron'],
    legalComments: 'inline',
  },
  // LM Studio's SDK for the main process (electron/ai.cjs Set Up: downloads and loads the models where they belong),
  // one self-contained file like electron-updater's; loaded only when Set Up runs
  {
    entryPoints: [path.join(root, 'node_modules', '@lmstudio', 'sdk', 'dist', 'index.cjs')], outfile: path.join(dist, 'main', 'lmstudio-sdk.cjs'),
    bundle: true, platform: 'node', format: 'cjs', target: ['node20'], minify, sourcemap: false, logLevel: 'warning', external: ['electron'],
    legalComments: 'inline',
  },
];

if (watch) {
  for (const b of [...builds, ...jdvBuilds]) (await esbuild.context(b)).watch();
  console.log('watching…');
} else {
  await Promise.all(builds.map((b) => ship(b)));
  // AlmostPDF's Recognize Text (OCR, 0.7.0) loads the same Tesseract worker, cores and English data from its own ocr/
  // folder (assetUrl('ocr/')): a copy of AlmostTakeoff's, made once the worker above is built
  fs.rmSync(path.join(jdpdfOut, 'ocr'), { recursive: true, force: true });
  fs.cpSync(ocrOut, path.join(jdpdfOut, 'ocr'), { recursive: true });
  // AlmostVector's bundle and its notices (a bundled package with no license, or one off the list, fails the build as it does there)
  {
    const { appNotices, LICENSES_FILE } = await import(pathToFileURL(path.join(jdvDir, 'tools', 'app-bundle.mjs')).href);
    const { NoticesError } = await import(pathToFileURL(path.join(jdvDir, 'tools', 'notices.mjs')).href);
    fs.rmSync(path.join(jdvOut, LICENSES_FILE), { force: true });
    const results = await Promise.all(jdvBuilds.map((b) => esbuild.build(b)));
    for (const r of results) metafiles.push(r.metafile);
    try {
      const { text, entries } = appNotices(results.map((r) => r.metafile), jdvDir);
      fs.writeFileSync(path.join(jdvOut, LICENSES_FILE), text);
      console.log(`wrote dist/jdvector/${LICENSES_FILE}: ${entries.length} packages`);
    } catch (err) {
      if (!(err instanceof NoticesError)) throw err;
      console.error(`\nAlmostVector's license check failed, so this build cannot be shipped:\n  ${err.problems.join('\n  ')}\n`);
      process.exit(1);
    }
  }
  // The new AlmostPDF (Rust, WebAssembly: a preview, the AlmostPDF tab's other engine): its web build (APDF_WEB_DIR, or
  // ../almostpdf-rs/dist/web) goes to dist/almostpdf-rs/ with its start-up script moved into a file (tools/apdf-web.mjs), and our
  // host page beside it (src/almostpdf-rs/host.js: the iframe, the bridge to the hub). No build: skipped, the hub says the new
  // engine is not installed.
  {
    const { findWebBuild, copyWebBuild } = await import('./tools/apdf-web.mjs');
    const rsOut = path.join(dist, 'almostpdf-rs');
    const webSrc = findWebBuild(root);
    if (copyWebBuild(webSrc, rsOut)) {
      fs.copyFileSync(path.join(root, 'src', 'almostpdf-rs', 'host.html'), path.join(rsOut, 'host.html'));
      // the kit's theme and styles for the dialogs and toasts the host page shows over the program (src/preview/recoveryui.js)
      await ship({ ...jdpdfCommon, stdin: { contents: hostCss, resolveDir: root, loader: 'css', sourcefile: 'almostpdf-rs-host.css' }, outfile: path.join(rsOut, 'host.css'), sourcemap: false, format: undefined });
      await ship({ ...common, plugins: [], alias: { '@jdpdf': path.join(jdpdfDir, 'src') }, entryPoints: [path.join(root, 'src/almostpdf-rs/host.js')], outfile: path.join(rsOut, 'host.js') });
      console.log(`[almostpdf-rs] the new AlmostPDF from ${webSrc}`);
    } else {
      fs.rmSync(rsOut, { recursive: true, force: true });
      console.log('[almostpdf-rs] no web build (APDF_WEB_DIR): the new AlmostPDF preview is not in this build');
    }
  }
  // The new AlmostVector (Rust, WebAssembly: a preview, the AlmostVector tab's other engine): the same way (AVEC_WEB_DIR, or
  // ../almostvector-rs/dist/web) into dist/almostvector-rs/, our host page beside it (src/almostvector-rs/host.js).
  {
    const { findWebBuild, copyWebBuild } = await import('./tools/avec-web.mjs');
    const rsOut = path.join(dist, 'almostvector-rs');
    const webSrc = findWebBuild(root);
    if (copyWebBuild(webSrc, rsOut)) {
      fs.copyFileSync(path.join(root, 'src', 'almostvector-rs', 'host.html'), path.join(rsOut, 'host.html'));
      // the kit's theme and styles for the dialogs and toasts the host page shows over the program (src/preview/recoveryui.js)
      await ship({ ...jdpdfCommon, stdin: { contents: hostCss, resolveDir: root, loader: 'css', sourcefile: 'almostvector-rs-host.css' }, outfile: path.join(rsOut, 'host.css'), sourcemap: false, format: undefined });
      await ship({ ...common, plugins: [], alias: { '@jdpdf': path.join(jdpdfDir, 'src') }, entryPoints: [path.join(root, 'src/almostvector-rs/host.js')], outfile: path.join(rsOut, 'host.js') });
      console.log(`[almostvector-rs] the new AlmostVector from ${webSrc}`);
    } else {
      fs.rmSync(rsOut, { recursive: true, force: true });
      console.log('[almostvector-rs] no web build (AVEC_WEB_DIR): the new AlmostVector preview is not in this build');
    }
  }
  // The new AlmostTakeoff (Rust, WebAssembly: a preview, the AlmostTakeoff tab's other engine): the same way (TKRS_WEB_DIR, or
  // ../almosttakeoff-rs/apps/almosttakeoff-web/dist) into dist/almosttakeoff-rs/, our host page beside it (src/almosttakeoff-rs/host.js).
  {
    const { findWebBuild, copyWebBuild } = await import('./tools/atk-web.mjs');
    const rsOut = path.join(dist, 'almosttakeoff-rs');
    const webSrc = findWebBuild(root);
    if (copyWebBuild(webSrc, rsOut)) {
      fs.copyFileSync(path.join(root, 'src', 'almosttakeoff-rs', 'host.html'), path.join(rsOut, 'host.html'));
      // the kit's theme and styles for the dialogs and toasts the host page shows over the program
      await ship({ ...jdpdfCommon, stdin: { contents: hostCss, resolveDir: root, loader: 'css', sourcefile: 'almosttakeoff-rs-host.css' }, outfile: path.join(rsOut, 'host.css'), sourcemap: false, format: undefined });
      await ship({ ...common, plugins: [], alias: { '@jdpdf': path.join(jdpdfDir, 'src') }, entryPoints: [path.join(root, 'src/almosttakeoff-rs/host.js')], outfile: path.join(rsOut, 'host.js') });
      console.log(`[almosttakeoff-rs] the new AlmostTakeoff from ${webSrc}`);
    } else {
      fs.rmSync(rsOut, { recursive: true, force: true });
      console.log('[almosttakeoff-rs] no web build (TKRS_WEB_DIR): the new AlmostTakeoff preview is not in this build');
    }
  }
  // AlmostCAD's third-party notices: every npm package in a bundle above with its license text, OCCT and planegcs with the LGPL
  // and where their source is, pdf.js's data, the AISC shapes data and the notices of borrowed code (tools/notices.mjs). A
  // package with no license text, or one off the list, fails the build; the installer and the web build ship the file.
  {
    const { writeNotices, NoticesError } = await import('./tools/notices.mjs');
    try {
      const r = writeNotices({ metafiles, root, dist, almostcamRsDir: process.env.JDCAD_ALMOSTCAM_RS_DIR || path.join(root, 'vendor', 'almostcam-rs'), strict: release });
      console.log(`wrote dist/THIRD-PARTY-NOTICES.txt: ${r.entries.length} packages, ${r.sections.length} other components`);
    } catch (err) {
      if (!(err instanceof NoticesError)) throw err;
      console.error(`\nThe license check failed, so this build cannot be shipped:\n  ${err.problems.join('\n  ')}\n`);
      process.exit(1);
    }
  }
  console.log('built dist/');
}
