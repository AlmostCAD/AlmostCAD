// The web version as a zip to hand over (0.31): AlmostCAD-Web-<version>.zip with
//   site/                      the website (tools/build-web.mjs's dist-web/) - upload this folder to host it
//   Preview AlmostCAD Web.bat  serve.py   try it on this PC (Python serves the site at http://127.0.0.1:8480/)
//   HOSTING.txt                what it is, how to put it on the web, what differs from the desktop suite
//
//   node build.mjs --release && node tools/build-web.mjs && node tools/package-web.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const site = path.join(root, 'dist-web');
if (!fs.existsSync(path.join(site, 'index.html'))) throw new Error('Build the web version first: node tools/build-web.mjs');
const outDir = path.resolve(process.argv[2] || path.join(root, 'release'));
fs.mkdirSync(outDir, { recursive: true });
const name = `AlmostCAD-Web-${pkg.version}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'almost-web-'));
const top = path.join(tmp, name);
fs.mkdirSync(top);
fs.cpSync(site, path.join(top, 'site'), { recursive: true });
for (const f of ['serve.py', 'Preview AlmostCAD Web.bat', 'HOSTING.txt']) fs.copyFileSync(path.join(root, 'web', f), path.join(top, f));
const zip = path.join(outDir, `${name}.zip`);
fs.rmSync(zip, { force: true });
execFileSync('zip', ['-qr', zip, name], { cwd: tmp });
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`[web] ${path.relative(root, zip) || zip}  ${(fs.statSync(zip).size / 1048576).toFixed(1)} MB`);
