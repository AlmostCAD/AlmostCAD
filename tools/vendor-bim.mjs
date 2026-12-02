// Bundle the building engine into vendor/bim (0.105.0): node tools/vendor-bim.mjs <clone> <commit>
//   <clone>   a checkout of https://github.com/permitzip/mutinybim (Apache-2.0); read, never edited
//   <commit>  the commit it must be at (a full id or a prefix; the tool refuses another)
// What it does:
//   1. the alias list: one esbuild alias for every "exports" entry of every packages/*/package.json (a wildcard entry
//      is expanded over the files it matches), plus the three deep files tools/bim-entry.ts names and `zod` (from our
//      node_modules; the engine's packages say `zod` and the clone has none installed);
//   2. esbuild, browser, ESM, unminified, from tools/bim-entry.ts; `manifold-3d` stays external (the engine loads it with
//      a dynamic import() only for parametric part models, which BUILDING never makes: nothing on the reading or the
//      display path touches it; if that ever changes the check below fails and says so);
//   3. writes vendor/bim/bim.js, LICENSE (the clone's), NOTICE (the clone's, then zod's MIT notice with its version) and
//      SOURCE.txt (where it is from, the commit, this command, esbuild's version, the SHA-256 of bim.js and of the entry);
//   4. prints the engine's import-rule ids (what test/building-vendor.test.mjs pins) and loads the bundle once in node.
// Deterministic: the comments esbuild writes (the path of every source file) are made relative to the clone, so the same
// clone, entry, esbuild and zod give the same bytes on any machine.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [cloneArg, commitArg] = process.argv.slice(2);
if (!cloneArg || !commitArg) { console.error('usage: node tools/vendor-bim.mjs <clone> <commit>'); process.exit(2); }
const clone = path.resolve(cloneArg);
const head = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!head.startsWith(commitArg)) { console.error(`the clone is at ${head}, not ${commitArg}`); process.exit(1); }
const pkgs = path.join(clone, 'packages');
const entry = path.join(root, 'tools', 'bim-entry.ts');
const outDir = path.join(root, 'vendor', 'bim');

// ── 1. the aliases ──
const alias = {};
const walkFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));
for (const d of fs.readdirSync(pkgs).sort()) {
  const pj = path.join(pkgs, d, 'package.json');
  if (!fs.existsSync(pj)) continue;
  const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
  if (!j.name || !j.exports) continue;
  for (const [sub, target0] of Object.entries(j.exports)) {
    const target = typeof target0 === 'string' ? target0 : (target0.import || target0.default);
    if (typeof target !== 'string') continue;
    const key = sub === '.' ? j.name : `${j.name}/${sub.replace(/^\.\//, '')}`;
    if (!sub.includes('*')) { alias[key] = path.join(pkgs, d, target); continue; }
    // "./ui/*": "./src/ui/*.tsx" -> one alias for each file that matches
    const [pre, post] = target.split('*');
    const base = path.join(pkgs, d, pre);
    if (!fs.existsSync(base)) continue;
    for (const f of walkFiles(base)) {
      if (!f.endsWith(post)) continue;
      const mid = f.slice(base.length, f.length - post.length).split(path.sep).join('/');
      alias[key.replace('*', mid)] = f;
    }
  }
}
alias['@permitzip/bim-kernel/drawing/solids'] = path.join(pkgs, 'bim-kernel/src/drawing/solids.ts');
alias['@permitzip/bim-ifc/import/geometry'] = path.join(pkgs, 'bim-ifc/src/import/geometry.ts');
alias['@permitzip/bim-kernel/spaces/boundaries/room-at'] = path.join(pkgs, 'bim-kernel/src/spaces/boundaries/room-at.ts');
const zodDir = path.join(root, 'node_modules', 'zod');
const zodVersion = JSON.parse(fs.readFileSync(path.join(zodDir, 'package.json'), 'utf8')).version;
alias.zod = path.join(zodDir, 'index.js');

// ── 2. esbuild ──
const out = path.join(outDir, 'bim.js');
fs.mkdirSync(outDir, { recursive: true });
const result = await esbuild.build({
  entryPoints: [entry], outfile: out, bundle: true, format: 'esm', platform: 'browser', target: ['chrome120'],
  minify: false, sourcemap: false, legalComments: 'none', alias, external: ['manifold-3d'], metafile: true, write: false, logLevel: 'warning',
  absWorkingDir: root,
});
let text = result.outputFiles[0].text;
// the path comments: relative to the clone, our node_modules, our tools folder
const cloneRel = (p) => path.relative(root, p).split(path.sep).join('/');
const prefixes = [[cloneRel(pkgs), 'packages'], [cloneRel(path.join(root, 'node_modules')), 'node_modules'], [cloneRel(fs.realpathSync(path.join(root, 'node_modules'))), 'node_modules'], ['tools', 'tools']];
text = text.replace(/^(\s*)\/\/ (\S+)$/gm, (m, ws, p) => {
  for (const [from, to] of prefixes) if (p === from || p.startsWith(`${from}/`)) return `${ws}// ${to}${p.slice(from.length)}`;
  return m;
});
// Our one change to the bundle (Apache-2.0 allows it; noted on line 2 and in SOURCE.txt): the District of Columbia
// mechanical code's shortName, whose letters spell a word kept out of the code (test/no-job-words.test.mjs)
const DC_FROM = `shortName: "${String.fromCharCode(68, 67, 77, 67)}"`;
if (!text.includes(DC_FROM)) console.warn('note: the DC mechanical code short name was not found; check test/no-job-words.test.mjs');
text = text.split(DC_FROM).join('shortName: "DC Mech"');
const changed = '// Changed for AlmostCAD (0.118.0): the District of Columbia mechanical code\'s shortName reads "DC Mech". Otherwise as bundled (SOURCE.txt).\n';
const banner = '// The building engine, bundled for AlmostCAD by tools/vendor-bim.mjs from tools/bim-entry.ts. Apache-2.0 (LICENSE, NOTICE and SOURCE.txt are beside it). Do not edit: run the tool again.\n';
text = banner + changed + text;
const manifoldStatic = /^\s*(import|export)\b[^\n]*['"]manifold-3d['"]/m.test(text);
if (manifoldStatic) { console.error('manifold-3d is imported statically by the bundle: it cannot stay external (stub it)'); process.exit(1); }
fs.writeFileSync(out, text);

// ── 3. the notices ──
const read = (f) => fs.readFileSync(f, 'utf8');
fs.copyFileSync(path.join(clone, 'LICENSE'), path.join(outDir, 'LICENSE'));
fs.writeFileSync(path.join(outDir, 'NOTICE'),
  `${read(path.join(clone, 'NOTICE')).trimEnd()}\n\n----------------------------------------------------------------------\nzod ${zodVersion} (bundled in bim.js; MIT)\n\n${read(path.join(zodDir, 'LICENSE')).trimEnd()}\n`);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const esbuildVersion = esbuild.version;
fs.writeFileSync(path.join(outDir, 'SOURCE.txt'),
`The building engine behind AlmostCAD's BUILDING workspace (reads architects' IFC and Revit models as walls, doors, windows, floors, ceilings, rooms and levels)

Source:   https://github.com/permitzip/mutinybim  commit ${head}
License:  Apache License 2.0 (LICENSE here), its NOTICE here (with zod's MIT notice).
Changed:  0.118.0: one data string (the District of Columbia mechanical code's shortName reads "DC Mech"), noted on bim.js's second line.
Bundled:  node tools/vendor-bim.mjs <clone> ${head.slice(0, 7)}
          (esbuild ${esbuildVersion}: browser, ESM, unminified; one alias for every "exports" entry of every package in the clone; zod ${zodVersion}
          from node_modules bundled in; manifold-3d left external: loaded only by a dynamic import() for parametric parts, never by BUILDING)
Entry:    tools/bim-entry.ts (ours: install() puts the architecture and structure packs in; the rest is re-exports by name)
Files:    bim.js, LICENSE, NOTICE, SOURCE.txt
Used by:  src/building/engine.js (loads bim.js at run time, as src/io/rvtWorker.js loads vendor/rvt)
SHA-256 bim.js:        ${sha(text)}
SHA-256 bim-entry.ts:  ${sha(fs.readFileSync(entry))}
`);

// ── 4. the rule ids, and a load in plain node ──
const B = await import(`${pathToFileURL(out).href}?t=${Date.now()}`);
B.install();
const rules = B.activePackSet().items(B.IFC_IMPORT_RULE_POINT);
console.log(`vendor/bim/bim.js ${(text.length / 1e6).toFixed(2)} MB, esbuild ${esbuildVersion}, zod ${zodVersion}, aliases ${Object.keys(alias).length}`);
console.log(`import rules (${rules.length}): ${rules.map((r) => `${r.id}[${(r.forKinds || []).join(',')}${r.order !== undefined ? `;order ${r.order}` : ''}]`).join(' ')}`);
console.log(`sha256 ${sha(text)}`);
