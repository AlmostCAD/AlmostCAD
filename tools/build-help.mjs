// The Help knowledge base (0.34.0): help/ -> dist/help/kb.json (src/help/kb.js assemble). build.mjs runs it; it
// fails the build on a broken link, a duplicate id or a command no program has (the problems are listed).
//
//   help/articles/<program>/<id>.md   articles (src/help/markdown.js says the format)
//   help/generated/commands.json      the programs' commands (tools/help-commands.mjs)
//   help/whatsnew.json                [{ version, date, notes }]
//   help/glossary.json                [{ term, def, aka?, see?, program? }]
//   help/walkthroughs/<id>.json       { id, title, program, summary, steps: [{ text, program?, show?, done?, more? }] }
//   help/synonyms.json                [["square to round", "rectangular to round", ...], ...]
//   help/images/*                     pictures articles show (copied as dist/help/images)
import fs from 'node:fs';
import path from 'node:path';
import { assemble } from '../src/help/kb.js';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const readJson = (p, dflt) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : dflt);
function walk(dir, ext) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) out.push(...walk(p, ext));
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

/** The knowledge base's sources read from help/ (or another folder): what assemble() takes. */
export function readSources(dir = path.join(ROOT, 'help')) {
  const articles = walk(path.join(dir, 'articles'), '.md').map((p) => {
    const rel = path.relative(path.join(dir, 'articles'), p);
    const program = rel.split(path.sep).length > 1 ? rel.split(path.sep)[0] : '';
    return { path: path.relative(ROOT, p), fileId: path.basename(p, '.md'), program, text: fs.readFileSync(p, 'utf8') };
  });
  return {
    articles,
    commands: readJson(path.join(dir, 'generated', 'commands.json'), { programs: {} }).programs || {},
    whatsnew: readJson(path.join(dir, 'whatsnew.json'), []),
    glossary: readJson(path.join(dir, 'glossary.json'), []),
    walkthroughs: walk(path.join(dir, 'walkthroughs'), '.json').map((p) => readJson(p, null)).filter(Boolean),
    synonyms: readJson(path.join(dir, 'synonyms.json'), []),
  };
}

/** strict: false (a dev build) writes the knowledge base anyway and returns the problems; a release build fails on them. */
export function buildHelp({ out = path.join(ROOT, 'dist', 'help'), version = '', strict = true } = {}) {
  const src = readSources();
  const kb = assemble(src);
  if (kb.problems.length && strict) {
    const list = kb.problems.slice(0, 40).map((p) => `  - ${p}`).join('\n');
    throw new Error(`the Help knowledge base has ${kb.problems.length} problem${kb.problems.length === 1 ? '' : 's'}:\n${list}`);
  }
  fs.mkdirSync(out, { recursive: true });
  const counts = {};
  for (const d of kb.docs) counts[d.kind] = (counts[d.kind] || 0) + 1;
  // (the paths are the writers' business, not the page's)
  const docs = kb.docs.map(({ path: _p, ...d }) => d);
  fs.writeFileSync(path.join(out, 'kb.json'), JSON.stringify({ version, counts, docs, nav: kb.nav, synonyms: kb.synonyms }));
  // Home's small file: the newest versions' first lines and the walkthroughs' titles (Home never loads the whole knowledge base)
  const home = {
    whatsnew: (src.whatsnew || []).slice(-6).map((v) => ({ version: v.version, lines: String(v.notes || '').split('\n').map((l) => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean).slice(0, 2) })),
    walkthroughs: (src.walkthroughs || []).slice().sort((a, b) => (a.order ?? 100) - (b.order ?? 100)).map((w) => ({ id: w.id, title: w.title, program: w.program || 'suite' })),
  };
  fs.writeFileSync(path.join(out, 'home.json'), JSON.stringify(home));
  const img = path.join(ROOT, 'help', 'images');
  if (fs.existsSync(img)) fs.cpSync(img, path.join(out, 'images'), { recursive: true });
  return { counts, docs: docs.length, problems: kb.problems };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  try {
    const r = buildHelp({ version: pkg.version });
    console.log(`[help] dist/help/kb.json: ${r.docs} documents (${Object.entries(r.counts).map(([k, v]) => `${v} ${k}`).join(', ')})`);
  } catch (e) {
    console.error(`[help] ${e.message}`);
    process.exit(1);
  }
}
