// Records the golden parts (test/golden/parts.mjs): their numbers to test/golden/kernel-parts.json and each as a STEP
// file to test/golden/step/<name>.step. Run it when a golden part is added or a kernel change is meant to change a
// number (then the diff of kernel-parts.json is the review). `node tools/kernel-golden.mjs [--steps-only]`.
import fs from 'node:fs';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { PARTS, measurePart } from '../test/golden/parts.mjs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await handlers.init({ wasmUrl: path.join(root, 'node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const stepsOnly = process.argv.includes('--steps-only');
const stepDir = path.join(root, 'test/golden/step');
fs.mkdirSync(stepDir, { recursive: true });

const out = { kernel: 'OCCT (replicad-opencascadejs 1.1.0)', recorded: new Date().toISOString().slice(0, 10), units: 'in', parts: [] };
for (const part of PARTS) {
  const t0 = performance.now();
  const m = await measurePart(part);
  const ms = Math.round(performance.now() - t0);
  const { text } = await handlers.exportSTEP({ index: m.last, ids: null });
  fs.writeFileSync(path.join(stepDir, `${part.name}.step`), text);
  const { last, ...rest } = m;
  void last;
  out.parts.push(rest);
  const bad = m.bodies.filter((b) => b.valid === false).length;
  console.log(`${part.name.padEnd(18)} ${m.status.join(' ')}  bodies ${m.bodies.length}  volume ${m.bodies.reduce((s, b) => s + b.volume, 0).toFixed(4)}  ${bad ? `INVALID ${bad}  ` : ''}${ms} ms`);
  for (const msg of m.messages) console.log(`   ${msg}`);
}
if (!stepsOnly) fs.writeFileSync(path.join(root, 'test/golden/kernel-parts.json'), JSON.stringify(out, null, 1) + '\n');
console.log('gate', handlers.stats().gate);
