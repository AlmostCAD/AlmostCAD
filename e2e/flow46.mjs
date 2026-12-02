// Help's command reference is current (0.34.0): help/generated/commands.json is what the built programs list for Ctrl+K
// today (each command's name, where it lives, its keys, its tooltip). A command added, renamed or moved without
// running `node tools/help-commands.mjs` fails here, so Help's command pages never drift from the programs.
//   node build.mjs && node e2e/flow46.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dumpCommands } from '../tools/help-commands.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const want = `${JSON.stringify(await dumpCommands(), null, 1)}\n`;
const have = fs.readFileSync(path.join(ROOT, 'help', 'generated', 'commands.json'), 'utf8');
const ok = want === have;
if (!ok) {
  const a = JSON.parse(have).programs, b = JSON.parse(want).programs;
  for (const p of Object.keys(b)) {
    const ia = new Map((a[p] || []).map((r) => [r.id, JSON.stringify(r)]));
    for (const r of b[p]) if (ia.get(r.id) !== JSON.stringify(r)) console.log(`  ${p}:${r.id} ${ia.has(r.id) ? 'changed' : 'new'}`);
    const ib = new Set(b[p].map((r) => r.id));
    for (const r of a[p] || []) if (!ib.has(r.id)) console.log(`  ${p}:${r.id} gone`);
  }
}
console.log(`${ok ? 'PASS' : 'FAIL'} help/generated/commands.json is current${ok ? '' : ': run node tools/help-commands.mjs'}`);
console.log(ok ? 'ALL PASSED' : 'FAILED CHECKS: 1');
process.exit(ok ? 0 : 1);
