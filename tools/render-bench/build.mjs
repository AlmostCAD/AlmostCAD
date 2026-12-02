// P0 render bench: builds the kit folder that runs on the user's PC with AlmostCAD's own Electron runtime.
//   node tools/render-bench/build.mjs --out <kit folder> --scenes <folder of .jdrs> --weights <folder of .tza>
// The kit: package.json + main.cjs (Electron side), bench.html + bench.js (bundled: three/webgpu, the tracer,
// oidn-webgpu, src/render), scenes/*.jdrs, weights/*.tza, bench-config.json. Nothing here goes into JDcad's dist/.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(arg('out', process.env.RENDER_BENCH_KIT || 'render-bench-kit'));
const scenesDir = arg('scenes', null);
const weightsDir = arg('weights', null);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'scenes'), { recursive: true });
fs.mkdirSync(path.join(out, 'weights'), { recursive: true });

await esbuild.build({
  entryPoints: [path.join(here, 'bench.js')],
  outfile: path.join(out, 'bench.js'),
  bundle: true, format: 'esm', target: ['chrome120'], minify: false, sourcemap: false, logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
  nodePaths: [path.join(root, 'node_modules')],
});
for (const f of ['main.cjs', 'bench.html']) fs.copyFileSync(path.join(here, f), path.join(out, f));
fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify({ name: 'jdcad-render-bench', version: '0.0.1', main: 'main.cjs' }, null, 1));

const scenes = [];
if (scenesDir) {
  const files = fs.readdirSync(scenesDir).filter((f) => f.endsWith('.jdrs')).sort();
  for (const f of files) { fs.copyFileSync(path.join(scenesDir, f), path.join(out, 'scenes', f)); scenes.push({ name: f.replace(/\.jdrs$/, ''), file: `scenes/${encodeURIComponent(f)}` }); }
}
let weights = null;
if (weightsDir) {
  for (const f of ['rt_hdr_alb_nrm.tza', 'rt_hdr.tza']) fs.copyFileSync(path.join(weightsDir, f), path.join(out, 'weights', f));
  fs.writeFileSync(path.join(out, 'weights', 'NOTICE.txt'), 'Intel Open Image Denoise weights (github.com/RenderKit/oidn-weights), Apache License 2.0.\n');
  weights = { aux: 'weights/rt_hdr_alb_nrm.tza', color: 'weights/rt_hdr.tza' };
}
const synth = [
  { name: 'synthetic 100k tris, 10 bodies', synth: { triangles: 100000, bodies: 10 } },
  { name: 'synthetic 500k tris, 100 bodies', synth: { triangles: 500000, bodies: 100 } },
  { name: 'synthetic 2M tris, 500 bodies', synth: { triangles: 2000000, bodies: 500 } },
  { name: 'synthetic 2M tris, 100 copies of one part', synth: { triangles: 2000000, bodies: 100, repeated: true } },
];
const cfg = {
  w: 1920, h: 1080, seconds1080: 25, seconds4k: 8, denoiseSamples: 64,
  scenes: [...scenes, ...synth],
  denoiseScene: scenes[0] || synth[0],
  weights,
  traps: true,
};
fs.writeFileSync(path.join(out, 'bench-config.json'), JSON.stringify(cfg, null, 1));
console.log(`kit: ${out} (${scenes.length} real scenes, ${synth.length} synthetic)`);
