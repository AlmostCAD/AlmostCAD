// Writes test/fixtures/jdtakeoff/sample-set.dwg (0.61.0): the made-up sample set's DXF (sample-set.dxf, written by
// tools/jdtakeoff-fixtures.py --dxf) as an AutoCAD 2018 DWG, through CadCraft 0.8's own DWG writer (cc-dwg, Apache-2.0:
// the same library whose reader AlmostTakeoff carries in src/jdtakeoff/engine/ccdwg; its writer is not carried, so a
// CadCraft checkout is needed to run this). CadCraft reads a DXF's layout names (group 410) only for the one paper space,
// so each layout is read on its own and the three are put together in one drawing, on 34 x 22 paper.
//   node tools/jdtakeoff-dwg-fixture.mjs <cadcraft folder>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const cc = process.argv[2];
if (!cc || !fs.existsSync(path.join(cc, 'app', 'dwg-save.js'))) { console.error('usage: node tools/jdtakeoff-dwg-fixture.mjs <cadcraft folder (with app/dwg-save.js)>'); process.exit(1); }
const url = (f) => new URL(`file://${path.resolve(cc, 'app', f)}`).href;
const { readDxf } = await import(url('dxf.js'));
const { saveDwg } = await import(url('dwg-save.js'));
const { Doc } = await import(url('doc.js'));

const src = path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.dxf'), out = path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.dwg');
const lines = fs.readFileSync(src, 'utf8').replace(/\r/g, '').split('\n');
const iE = lines.findIndex((l, i) => l.trim() === 'ENTITIES' && lines[i - 1].trim() === '2');
const iEnd = lines.findIndex((l, i) => i > iE && l.trim() === 'ENDSEC');
const iObj = lines.findIndex((l, i) => l.trim() === 'OBJECTS' && lines[i - 1].trim() === '2');
const ents = [];
for (let i = iE + 1; i < iEnd - 1; i += 2) {
  if (lines[i].trim() === '0') ents.push([]);
  ents[ents.length - 1].push(lines[i], lines[i + 1]);
}
const layoutOf = (e) => { for (let k = 0; k < e.length; k += 2) if (e[k].trim() === '410') return e[k + 1].trim(); return null; };
const names = [...new Set(ents.map(layoutOf).filter(Boolean))];
// one layout's DXF: the model and that layout's entities (as the one paper space), no OBJECTS section
const variant = (L) => {
  const keep = ents.filter((e) => { const n = layoutOf(e); return !n || n === L; }).flatMap((e) => e.filter((x, k) => !(k % 2 === 0 ? x.trim() === '410' : e[k - 1].trim() === '410')));
  return [...lines.slice(0, iE + 1), ...keep, '0', 'ENDSEC', ...lines.slice(iEnd + 1, iObj - 3), '0', 'EOF'].join('\n');
};
const docs = names.map((L) => { const d = new Doc(); const r = readDxf(variant(L)); d.load({ ...r, meta: { ...r.meta, name: 'Sample Set' } }); return d; });
const doc = docs[0];
doc.layouts = docs.map((d, k) => ({ ...d.layouts[0], name: names[k], paper: { x0: 0, y0: 0, w: 34, h: 22, unit: 'in' } }));
const r = saveDwg(doc, { version: '2018', created: new Date('2026-10-01T12:00:00Z') });
fs.writeFileSync(out, r.bytes);
console.log(`wrote ${out}: ${r.bytes.length} bytes, ${r.report.version}, layouts ${names.join(', ')}${r.report.notes.length ? `; ${r.report.notes.join('; ')}` : ''}`);
