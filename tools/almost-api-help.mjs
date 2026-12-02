// Scripts and add-ins (0.113.0 c115a): the scripting API's Help pages, made from src/scripting/almost.d.ts (the one
// reference): an index page, a page for each part of the `almost` object, and a page of the shapes the calls take.
//   node tools/almost-api-help.mjs [outDir]     (default help/articles/jdcad/scripting, where the pages live)
// Run it again after almost.d.ts changes (test/scripting.test.mjs checks the pages are not stale).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDts } from '../src/scripting/dts.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The parts of the API and what each is for (the index page's words; the order of the pages). */
export const PARTS = [
  ['', 'almost', 'The design as a whole: what is in it, pictures, measuring, the bill of materials, exports, undo, expressions, transactions.'],
  ['sketch', 'almost.sketch', 'Sketches: make one on a plane or a flat face, add to it, read it.'],
  ['features', 'almost.features', 'Features on the timeline: add one with a command and its inputs, change, delete, suppress, rename.'],
  ['commands', 'almost.commands', 'The commands features.add takes, and each one\'s inputs.'],
  ['bodies', 'almost.bodies', 'Bodies: their sizes, faces and edges, names, visibility, materials and finishes.'],
  ['parameters', 'almost.parameters', 'User parameters: make, change, delete and list them.'],
  ['components', 'almost.components', 'Components: make them, put bodies in them, activate, ground, show and hide them.'],
  ['joints', 'almost.joints', 'Joints between components, and machine axes and motion studies.'],
  ['sheetMetal', 'almost.sheetMetal', 'Sheet metal flanges and flat patterns.'],
  ['duct', 'almost.duct', 'Duct fittings, connected opening to opening.'],
  ['drawings', 'almost.drawings', 'Shop drawings: make them, dimension them, write them as PDF or DXF.'],
  ['document', 'almost.document', 'Designs: save, open, start a new one, list the ones open.'],
  ['selection', 'almost.selection', 'What is picked in the canvas.'],
  ['ui', 'almost.ui', 'Commands on the ribbon, dialogs, messages and questions (add-ins).'],
  ['events', 'almost.events', 'Run when a design opens, saves or closes, the selection changes or a command ends.'],
  ['files', 'almost.files', 'Files the person picks to read or save.'],
  ['net', 'almost.net', 'The network, for an add-in that asks for it and is allowed.'],
  ['tools', 'almost.tools', 'Any AI-control tool by its name.'],
];

const idOf = (ns) => `cad-scripting-api${ns ? `-${ns.toLowerCase()}` : ''}`;
const fence = (s) => `\`\`\`\n${s}\n\`\`\``;

export function apiPages(dtsText) {
  const { members, types } = parseDts(dtsText);
  const pages = {};
  const front = (o) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : v}`).join('\n')}\n---\n`;
  // the index
  const idx = [front({ program: 'jdcad', area: 'DESIGN', kind: 'reference', keywords: ['api', 'almost', 'javascript', 'script reference', 'add-in reference', 'almost.d.ts'], related: ['cad-guide-writing-scripts', 'cad-guide-making-addins', 'cad-scripting-api-types'], order: 120 }),
    '# Scripting API reference', '',
    'Scripts, add-ins and the Text Commands line reach AlmostCAD through one object, `almost`. Lengths are inches, angles degrees, and Z is up. A call that changes the design goes through the same checks as the AI-control tools, and everything one script run, one add-in command or one Text Commands line changes is one undo step. A call that fails throws an error whose words say what to fix.', '',
    'The file almost.d.ts lists every call with its words. **Create…** in the Scripts and Add-Ins window puts a copy beside each new script, so an editor that reads it offers each call as you type.', '',
    '| Part | What it is for |', '| --- | --- |',
    ...PARTS.map(([ns, title, what]) => `| [${title}](help:${idOf(ns)}) | ${what} |`),
    `| [Shapes the calls take](help:cad-scripting-api-types) | References, picks, dialog fields and command specs. |`, ''];
  pages[idOf('')] = idx.join('\n');
  for (const [ns, title, what] of PARTS) {
    const list = members.filter((m) => m.ns === ns);
    const out = [front({ program: 'jdcad', area: 'DESIGN', kind: 'reference', keywords: [title, ...list.map((m) => m.path)], related: ['cad-scripting-api', 'cad-guide-writing-scripts'], order: 121 + PARTS.findIndex((p) => p[0] === ns) }),
      `# ${title}`, '', what, ''];
    for (const m of list) {
      out.push(`## almost.${m.path}`, '', m.doc, '', fence(m.signature), '');
    }
    out.push('See also: [Scripting API reference](help:cad-scripting-api).', '');
    pages[idOf(ns)] = out.join('\n');
  }
  const t = [front({ program: 'jdcad', area: 'DESIGN', kind: 'reference', keywords: ['Ref', 'PickRef', 'Field', 'CommandSpec', 'DialogValues', 'Vec3', 'dialog fields'], related: ['cad-scripting-api', 'cad-guide-making-addins'], order: 140 }),
    '# Shapes the calls take', '', 'What a reference, a pick, a dialog field and a command look like in a script.', ''];
  for (const ty of types) t.push(`## ${ty.name}`, '', ty.doc || '', '', fence(ty.text.trim()), '');
  t.push('See also: [Scripting API reference](help:cad-scripting-api).', '');
  pages['cad-scripting-api-types'] = t.join('\n');
  return pages;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const out = path.resolve(process.argv[2] || path.join(ROOT, 'help', 'articles', 'jdcad', 'scripting'));
  fs.mkdirSync(out, { recursive: true });
  const pages = apiPages(fs.readFileSync(path.join(ROOT, 'src/scripting/almost.d.ts'), 'utf8'));
  for (const [id, text] of Object.entries(pages)) fs.writeFileSync(path.join(out, `${id}.md`), text);
  console.log(`${Object.keys(pages).length} pages in ${out}`);
}
