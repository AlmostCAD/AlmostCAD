// The web version (0.31: a downloadable suite and a web version minus AlmostCAM): AlmostCAD, AlmostTakeoff and
// AlmostPDF in a browser, nothing installed; AlmostCAM is in the desktop suite only. Made from the desktop build:
//
//   node build.mjs --release && node tools/build-web.mjs      -> dist-web/  (a static site: host it anywhere)
//
// dist-web/ is dist/ without the desktop-only files (the Electron main process's, the MCP bridge, the loading screen,
// AlmostCAM's prompt) and without source maps, with:
//   index.html       the hub (the desktop hub's own page, src/hub/hub.js) with src/web/webhub.js standing in for the
//                    desktop's tab manager: the programs open in frames under the tab strip
//   cad.html         AlmostCAD (dist/index.html)
//   jdtakeoff/, jdpdf/  AlmostTakeoff, AlmostPDF
//   help/            the suite's Help (src/help/ui; the hub docks it or shows it as the Help Center)
//   sw.js, manifest.webmanifest   the offline copy (the big files are kept after the first visit) and the app's name/icon
//   signin.txt, signed-in.html, 404.html, robots.txt   for a site kept private behind a sign-in (0.84.0; see below)
// Every page gets `window.__ALMOST_WEB__ = true` before its own script: the programs hide what the web version does
// not have (src/core/web.js).
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { coveredBy } from './notices.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const out = path.join(root, process.env.WEB_OUT || 'dist-web');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
if (!fs.existsSync(path.join(dist, 'app.js'))) throw new Error('Build the app first: node build.mjs --release');

// desktop-only: the Electron main process's files, the MCP bridge (AI control), the loading screen, AlmostCAM's prompt,
// the desktop's command palette window (the web hub draws its own), source maps
// and the new AlmostPDF / AlmostVector / AlmostTakeoff previews (desktop tabs only: the web hub has no switch for them, and they are ~315 MB)
const SKIP_DIRS = new Set(['main', 'mcp', 'almostpdf-rs', 'almostvector-rs', 'almosttakeoff-rs']);
// (the desktop's hub page is written below as index.html; splash and prompt are the desktop's loading screen and
// AlmostCAM's prompt)
const SKIP_FILES = new Set(['hub.html', 'splash.html', 'splash.js', 'prompt.html', 'prompt.js', 'palette.html', 'index.html']); // (the hub, AlmostCAD and the palette pages are written below)
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
function copyDir(from, to, top) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.name.endsWith('.map')) continue;
    if (top && (SKIP_DIRS.has(e.name) || SKIP_FILES.has(e.name))) continue;
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b, false);
    else fs.copyFileSync(a, b);
  }
}
copyDir(dist, out, true);

const FLAG = `<script>window.__ALMOST_WEB__ = true; window.__ALMOST_WEB_VERSION__ = ${JSON.stringify(pkg.version)};</script>`;
/** A page with the web flag first in its head (before any of its own scripts run). */
const flagged = (html) => {
  if (!/<head[^>]*>/i.test(html)) throw new Error('a page without <head>');
  // (0.84.0: the manifest asked for with the visitor's sign-in, or a private site's sign-in turns it away and the browser
  // offers no Install)
  return html.replace(/<head[^>]*>/i, (m) => `${m}\n${FLAG}\n<link rel="manifest" href="${'__ROOT__'}manifest.webmanifest" crossorigin="use-credentials">`);
};
const write = (rel, html, depth) => fs.writeFileSync(path.join(out, rel), flagged(html).replace('__ROOT__', '../'.repeat(depth)));
// AlmostCAD: its page, renamed (index.html is the hub)
write('cad.html', fs.readFileSync(path.join(dist, 'index.html'), 'utf8'), 0);
write(path.join('jdtakeoff', 'index.html'), fs.readFileSync(path.join(dist, 'jdtakeoff', 'index.html'), 'utf8'), 1);
write(path.join('jdpdf', 'index.html'), fs.readFileSync(path.join(dist, 'jdpdf', 'index.html'), 'utf8'), 1);
write(path.join('help', 'index.html'), fs.readFileSync(path.join(dist, 'help', 'index.html'), 'utf8'), 1); // Help (0.34.0): its page in a frame of the hub
// Ctrl+K: the desktop's palette page, its bridge the web hub's (it lies in a frame over the programs)
const palHtml = fs.readFileSync(path.join(dist, 'palette.html'), 'utf8')
  .replace('<script type="module" src="palette.js"></script>', '<script>window.jdpalette = window.parent.__almostHub.paletteBridge;</script>\n<script type="module" src="palette.js"></script>');
if (!palHtml.includes('paletteBridge')) throw new Error('the palette page changed: its bridge was not put in');
write('palette.html', palHtml, 0);
// the hub: the desktop's page with the web stand-in for its tab manager loaded first
const hubHtml = fs.readFileSync(path.join(dist, 'hub.html'), 'utf8')
  .replace('<script type="module" src="hub.js"></script>', '<div id="web-views"></div>\n<script src="webhub.js"></script>\n<script type="module" src="hub.js"></script>')
  .replace('<link rel="stylesheet" href="hub.css">', '<link rel="stylesheet" href="hub.css">\n<link rel="stylesheet" href="webhub.css">');
if (!hubHtml.includes('webhub.js')) throw new Error('the hub page changed: webhub.js was not put in');
write('index.html', hubHtml, 0);

const webhub = await esbuild.build({
  entryPoints: [path.join(root, 'src/web/webhub.js')], outfile: path.join(out, 'webhub.js'), bundle: true, format: 'iife',
  target: ['chrome110', 'firefox115', 'safari16'], minify: true, legalComments: 'none', logLevel: 'warning', metafile: true,
});
// the site ships dist/THIRD-PARTY-NOTICES.txt (copied with the rest of dist/): a bundle written here must not carry a package it does not name
{
  const unnamed = coveredBy(fs.readFileSync(path.join(root, 'dist', 'THIRD-PARTY-NOTICES.txt'), 'utf8'), [webhub.metafile], { base: root });
  if (unnamed.length) throw new Error(`webhub.js bundles packages that THIRD-PARTY-NOTICES.txt does not name: ${unnamed.join(', ')}`);
}
fs.copyFileSync(path.join(root, 'src/web/webhub.css'), path.join(out, 'webhub.css'));

// the app's name and icon (a browser offers "Install" from it: a window of its own, still no installer)
fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify({
  name: 'AlmostCAD', short_name: 'AlmostCAD', start_url: './', scope: './', display: 'standalone',
  background_color: '#16191d', theme_color: '#16191d',
  icons: [{ src: 'brand/swirl-64.png', sizes: '64x64', type: 'image/png' }, { src: 'jdcad.png', sizes: '256x256', type: 'image/png' }],
}, null, 2));

// (0.84.0) a site kept private behind a sign-in (web/HOSTING.txt: Cloudflare Access):
//   signin.txt      asked of the server itself by the hub (never answered by the offline copy): a sign-in page in its
//                   place means the visitor's sign-in has run out (src/web/webhub.js)
//   signed-in.html  where the hub's Sign In Again lands once signed in: it tells the hub, and closes
//   404.html        a host's own answer for a file the site does not have (Cloudflare Pages would send the hub page,
//                   and a missing file would come back as a page)
//   robots.txt      no search engine lists the site
// the two small pages in the suite's dark theme: signed-in.html (at the site's top, by the hub) through app.css's own
// colours; 404.html with the same colours written in (a host shows it at any depth, where app.css is not beside it)
const PAGE_CSS = (bg, text, dim) => `body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:${bg};color:${text};font:15px/1.5 "Segoe UI",system-ui,sans-serif}main{max-width:460px;padding:24px;text-align:center}img{width:48px;height:48px}h1{font-size:18px;margin:12px 0 6px}p{margin:0;color:${dim}}`;
const DARK = { bg: '#06080d', text: '#e3e9f1', dim: '#95a5b9' }; // = src/styles/app.css :root (dark) --app-bg, --text, --text-dim
fs.writeFileSync(path.join(out, 'signin.txt'), 'signed in\n');
fs.writeFileSync(path.join(out, 'signed-in.html'), `<!doctype html>
<html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Signed in - AlmostCAD</title><link rel="stylesheet" href="app.css"><style>${PAGE_CSS('var(--app-bg)', 'var(--text)', 'var(--text-dim)')}</style></head>
<body><main><img src="brand/swirl-64.png" alt=""><h1>You are signed in again</h1>
<p>Go back to AlmostCAD and keep working. This tab closes by itself; if it stays open, close it.</p></main>
<script>
try { new BroadcastChannel('almostcad-signin').postMessage({ signedIn: true }); } catch (e) { /* the hub checks again when it is shown */ }
setTimeout(function () { window.close(); }, 1500);
</script></body></html>
`);
fs.writeFileSync(path.join(out, '404.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not found - AlmostCAD</title><style>${PAGE_CSS(DARK.bg, DARK.text, DARK.dim)}</style></head>
<body><main><h1>This page is not part of AlmostCAD</h1><p>Check the address, or open the site's main address again.</p></main></body></html>
`);
fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
// the files the offline copy never answers: they are about the sign-in and the host, not the suite
const NOT_KEPT = new Set(['sw.js', 'signin.txt', 'signed-in.html', '404.html', 'robots.txt']);

// the offline copy: every file of this version listed with a hash of the lot (a new version is a new cache; the old
// one is dropped when the new one is in)
const files = [];
(function walk(d, rel) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(path.join(d, e.name), r);
    else if (e.name !== 'sw.js' && !(rel === '' && NOT_KEPT.has(e.name))) files.push(r);
  }
})(out, '');
const hash = crypto.createHash('sha256');
for (const f of files.sort()) hash.update(f).update(fs.readFileSync(path.join(out, f)));
const version = `${pkg.version}-${hash.digest('hex').slice(0, 10)}`;
// (c119w) AlmostCAD's page in parts (build.mjs: app.js and dist/chunks/): once AlmostCAD has started, the offline copy
// fetches every part it has not kept yet, in the background, one at a time (the parts a command loads when first used
// too), so the suite opens and works with no connection after a first visit
const precache = files.filter((f) => f.startsWith('chunks/'));
if (!precache.length) throw new Error('dist/ has no chunks/: build.mjs splits app.js (node build.mjs --release first)');
fs.writeFileSync(path.join(out, 'sw.js'), fs.readFileSync(path.join(root, 'src/web/sw.js'), 'utf8')
  .replace('__CACHE_VERSION__', version).replace('__FILES__', JSON.stringify(files)).replace('__PRECACHE__', JSON.stringify(precache)));

let bytes = 0;
for (const f of files) bytes += fs.statSync(path.join(out, f)).size;
console.log(`[web] ${path.relative(root, out)}/  ${files.length} files, ${(bytes / 1048576).toFixed(1)} MB  (version ${version})`);
