// P0 render bench: real JDcad assemblies as render scene files (.jdrs), made here in the cloud (the geometry engine
// runs anywhere) and measured on the user's GPU by the kit.
//   node tools/render-bench/export-scenes.mjs --designs <folder of .jdcad> --takeoff <takeoff .json> --out <folder>
// Uses the e2e harness (dist/ in headless Chromium): open each design, the Home view fitted, then the bodies as they
// show, through src/render/fromViewport.js + scene.js (the same copy the RENDER workspace will make).
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { launch } from '../../e2e/harness.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const designs = arg('designs', process.env.RENDER_REF_DIR || path.resolve('render-ref'));
const takeoff = arg('takeoff', null);
const out = path.resolve(arg('out', process.env.RENDER_BENCH_SCENES || 'render-bench-scenes'));
fs.mkdirSync(out, { recursive: true });

// the scene modules for the page, as one script (window.JDRS)
const inject = await esbuild.build({
  stdin: {
    contents: `export * from './src/render/scene.js'; export * from './src/render/fromViewport.js'; export { materialById } from './src/parts/materials.js';`,
    resolveDir: process.cwd(), loader: 'js',
  },
  bundle: true, format: 'iife', globalName: 'JDRS', write: false, target: ['chrome120'], loader: { '.json': 'json' },
});

const h = await launch({ width: 1600, height: 900 });
const { page } = h;
await page.addScriptTag({ content: inject.outputFiles[0].text });

/** Page side: P0's stand-in appearances (R1 replaces them with the appearance library). */
const exportInPage = async ({ groups }) => {
  const app = window.jdcad, vp = app.vp, R = window.JDRS;
  const V = vp.nav.target.constructor;
  vp.nav.setView(new V(1, -1, 1), new V(0, 0, 1), { instant: true, face: false });
  vp.fitAll();
  vp.render();
  const hex = (c) => `#${c.getHexString()}`;
  const appearanceOf = (b) => {
    const color = hex(b.mesh.material.color);
    const mat = R.materialById(app.doc.materialOf?.(b.id));
    if (mat) {
      if (mat.group === 'Plastics and rubber') return { color, metalness: 0, roughness: /rubber|urethane/i.test(mat.name) ? 0.75 : 0.45 };
      if (/anodized|black oxide/i.test(mat.name)) return { color, metalness: 0.7, roughness: 0.5 };
      if (mat.group === 'Stainless') return { color, metalness: 1, roughness: 0.3 };
      return { color, metalness: 1, roughness: mat.id === 'st_galv' ? 0.38 : 0.42 };
    }
    if (b.kind === 'sheet' || b.kind === 'duct') return { color: '#d8dddf', metalness: 1, roughness: 0.4 };
    if (b.kind === 'frame') return { color, metalness: 1, roughness: 0.5 };
    return { color, metalness: 0.9, roughness: 0.45 };
  };
  const items = R.itemsFromViewport(vp, { appearanceOf, groups });
  const data = R.buildSceneData({ items, camera: R.cameraFromViewport(vp) });
  const buf = R.packScene(data);
  let s = '';
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return { b64: btoa(s), stats: data.stats, bodies: vp.bodies.size };
};

const results = [];
for (const f of fs.readdirSync(designs).filter((x) => /\.(ac3d|jdcad)$/.test(x)).sort()) {
  const text = fs.readFileSync(path.join(designs, f), 'utf8');
  await page.evaluate(async ({ name, text }) => { window.jdcad.doc.dirty = false; await window.jdcad.openDocument({ name, text }); }, { name: f, text });
  await page.waitForTimeout(500);
  const r = await page.evaluate(exportInPage, { groups: [] });
  const name = f.replace(/\.(ac3d|jdcad)$/, '');
  fs.writeFileSync(path.join(out, `${name}.jdrs`), Buffer.from(r.b64, 'base64'));
  results.push({ name, ...r.stats });
  console.log(`${name}: ${r.stats.items} items, ${r.stats.triangles} tris, ${r.stats.vertices} verts`);
}

if (takeoff) {
  const obj = JSON.parse(fs.readFileSync(takeoff, 'utf8'));
  await page.evaluate(async () => { window.jdcad.doc.dirty = false; await window.jdcad.newDocument?.(); });
  await page.evaluate(() => window.jdcad.runCommand('takeoff.open'));
  await page.waitForTimeout(500);
  await page.evaluate(async (obj) => { await window.jdcad.takeoffWs.openTakeoff(obj, { name: 'Takeoff', play: false }); window.jdcad.takeoffWs.buildAll(); }, obj);
  await page.waitForTimeout(2000);
  const r = await page.evaluate(exportInPage, { groups: ['takeoff'] });
  fs.writeFileSync(path.join(out, 'duct takeoff (one area).jdrs'), Buffer.from(r.b64, 'base64'));
  results.push({ name: 'duct takeoff (one area)', ...r.stats });
  console.log(`takeoff: ${r.stats.items} items, ${r.stats.triangles} tris, ${r.stats.vertices} verts`);
}
fs.writeFileSync(path.join(out, 'scenes.json'), JSON.stringify(results, null, 1));
const bad = h.logs.filter((l) => !/Electron Security Warning/.test(l));
if (bad.length) console.log(`console: ${bad.slice(0, 8).join('\n')}`);
await h.close();
