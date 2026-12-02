// The Help knowledge base's command reference (0.34.0): every command of AlmostCAD, AlmostTakeoff and AlmostPDF, as
// each program lists it for Ctrl+K (its name, where it lives on the ribbon or menus, its keys, its tooltip, its other
// words), taken from the BUILT pages and written to help/generated/commands.json. The help's command pages are made
// from it at build time, so they say what the program says. Run after a change to commands (e2e/flow46 fails when
// the file is out of date):
//
//   node build.mjs && node tools/help-commands.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'help', 'generated', 'commands.json');
const check = process.argv.includes('--check');

const PAGES = [
  { id: 'jdcad', url: 'index.html', ready: () => window.jdcad && !document.getElementById('app').classList.contains('booting') && window.__almostProgram },
  { id: 'takeoff', url: 'jdtakeoff/index.html', ready: () => !!window.__almostProgram },
  { id: 'jdpdf', url: 'jdpdf/index.html', ready: () => !!window.__almostProgram },
  { id: 'jdvector', url: 'jdvector/index.html', ready: () => !!window.__almostProgram },
];

/** One row as the knowledge base keeps it (what can change at run time - enabled, reason - left out). */
function clean(r) {
  return {
    id: String(r.id), label: String(r.label || ''), where: String(r.where || '').replace(/\s*\(shows [^)]*\)$/, ''),
    keys: String(r.keys || ''), tip: String(r.tip || ''), words: Array.isArray(r.words) ? r.words.map(String) : [], icon: String(r.icon || ''),
  };
}

export async function dumpCommands() {
  const port = 9300 + Math.floor(Math.random() * 400);
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore', cwd: ROOT });
  await new Promise((r) => setTimeout(r, 500));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const programs = {};
  try {
    for (const p of PAGES) {
      const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
      // (every command a program can have, those only AlmostCAD's desktop hub offers too)
      await page.addInitScript(() => { window.__almostHelpList = true; });
      await page.goto(`http://127.0.0.1:${port}/${p.url}`);
      await page.waitForFunction(p.ready, null, { timeout: 90000 });
      await page.waitForTimeout(400);
      const rows = await page.evaluate(async () => {
        const r = await window.__almostProgram.palette({ kind: 'list' });
        return Array.isArray(r) ? r : r?.commands || [];
      });
      // the shop fitting number rows are a lookup, not commands (the help's Shop fitting numbers page explains them)
      programs[p.id] = rows.filter((r) => r && r.id && !String(r.id).startsWith('fab:') && r.label).map(clean);
      await page.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
  return { note: 'Made by tools/help-commands.mjs from the built pages: do not edit by hand.', programs };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = await dumpCommands();
  const text = `${JSON.stringify(data, null, 1)}\n`;
  const counts = Object.entries(data.programs).map(([k, v]) => `${k} ${v.length}`).join(', ');
  if (check) {
    const was = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (was !== text) { console.log(`help/generated/commands.json is out of date (${counts}): run node tools/help-commands.mjs`); process.exit(1); }
    console.log(`help/generated/commands.json is current (${counts})`);
  } else {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, text);
    console.log(`[help] ${path.relative(ROOT, OUT)}: ${counts}`);
  }
}
