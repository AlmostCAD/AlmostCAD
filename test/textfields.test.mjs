// 0.114.0 (round 2 follow-up): a sketch Text's {Name} fields show a parameter's value - a text parameter's words or a
// number's plain value - and follow the parameter: the text is laid out again before the design is rebuilt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Doc } from '../src/doc/document.js';
import { newSketchData } from '../src/sketch/model.js';
import { makeText, updateText, shownText, hasFields, fieldsStale } from '../src/sketch/textmake.js';
import { staleTexts, refreshTextFields, textFiller } from '../src/sketch/textfields.js';
import { readFont } from '../src/jdtakeoff/engine/truetype.js';

const REG = { ttf: readFont(fs.readFileSync(new URL('../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url))), italicMade: false };
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

/** A made-up tag plate: W (length) and Finish (text), a part number made of them, and a sketch with two texts. */
function tagPlate() {
  const doc = new Doc();
  doc.setUserParam('W', '24 in');
  doc.setUserParam('Finish', "'Galv'", 'text');
  doc.setUserParam('PN', "'TP-' + Finish", 'text');
  const sk = newSketchData();
  const fill = textFiller(doc);
  const a = makeText(sk, { text: 'P/N {PN} W{W}', at: [0, 0], height: 0.5 }, REG, { fields: fill });
  const b = makeText(sk, { text: 'PLAIN', at: [0, 2], height: 0.5 }, REG, { fields: fill });
  doc.data.features = [{ id: 'box', type: 'primitive', name: 'Box1' }, { id: 'sk1', type: 'sketch', name: 'Sketch1', sk }];
  doc.data.marker = 2;
  return { doc, sk, a, b };
}

test('a text\'s {Name} fields read the parameter: a text parameter\'s words, a number\'s plain value; the letters are laid out from them', () => {
  const { doc, sk, a, b } = tagPlate();
  assert.equal(doc.textValue('PN'), 'TP-Galv');
  assert.equal(sk.ents[a].text, 'P/N {PN} W{W}', 'the text keeps its fields as typed');
  assert.equal(sk.ents[a].shown, 'P/N TP-Galv W24', 'and the words it shows');
  assert.equal(sk.ents[b].shown, undefined, 'a text with no field keeps no shown words');
  assert.equal(hasFields('A {W}'), true); assert.equal(hasFields('A {1x}'), false);
  assert.equal(shownText('{Nope} x', textFiller(doc)), '{Nope} x', 'an unknown name stays as typed');
  assert.equal(shownText('{W}', null), '{W}', 'no filler: as typed');
  // the letters are those of the words shown: as many outlines as "P/N TP-Galv W24" has
  const plain = newSketchData();
  const c = makeText(plain, { text: 'P/N TP-Galv W24', at: [0, 0], height: 0.5 }, REG);
  assert.deepEqual(sk.ents[a].shape, plain.ents[c].shape);
  assert.deepEqual(staleTexts(doc), []);
});

test('a parameter change makes the text stale; refreshing lays it out again and says from which step to rebuild', async () => {
  const { doc, sk, a } = tagPlate();
  const before = JSON.stringify(sk.ents[a].shape);
  doc.setParamExpr('Finish', "'Black'");
  doc.setParamExpr('W', '30 in');
  const stale = staleTexts(doc);
  assert.equal(stale.length, 1); assert.equal(stale[0].id, a); assert.equal(stale[0].index, 1);
  const asked = [];
  const k = await refreshTextFields(doc, async (family, o) => { asked.push([family, o]); return REG; });
  assert.equal(k, 1, 'the rebuild starts at the sketch');
  assert.deepEqual(asked, [['Liberation Sans', { bold: false, italic: false }]], 'the text\'s own font');
  assert.equal(sk.ents[a].shown, 'P/N TP-Black W30');
  assert.notEqual(JSON.stringify(sk.ents[a].shape), before);
  assert.equal(sk.ents[a].text, 'P/N {PN} W{W}');
  assert.equal(await refreshTextFields(doc, async () => REG), -1, 'nothing more to do');
  // editing the text keeps the fields working
  updateText(sk, a, { text: '{Finish}' }, REG, { fields: textFiller(doc) });
  assert.equal(sk.ents[a].shown, 'Black');
  updateText(sk, a, { text: 'NO FIELDS' }, REG, { fields: textFiller(doc) });
  assert.equal(sk.ents[a].shown, undefined);
  assert.equal(fieldsStale(sk.ents[a], textFiller(doc)), false);
});

test('a font that cannot be read leaves the text as it was', async () => {
  const { doc, sk, a } = tagPlate();
  doc.setParamExpr('Finish', "'Zinc'");
  const warn = console.warn; console.warn = () => {};
  try { assert.equal(await refreshTextFields(doc, async () => { throw new Error('gone'); }), -1); } finally { console.warn = warn; }
  assert.equal(sk.ents[a].shown, 'P/N TP-Galv W24');
});

test('the app lays out texts with fields before it rebuilds; the Text dialog previews the fields', () => {
  const app = read('src/app/App.js');
  assert.match(app, /const k = await refreshTextFields\(this\.doc, fontFor\); if \(k >= 0 && k < from\) from = k;[^\n]*\n\s*try \{\n\s*await this\.regen\.run\(from, opts\);/);
  const cmd = read('src/commands/sketch113.js');
  assert.equal((cmd.match(/\{ fields: this\.fields \}/g) || []).length, 4, 'every makeText / updateText of the command fills the fields');
  assert.match(cmd, /\{Name\} shows parameter Name\\'s value\./);
});

test('the AI\'s sketch text takes {Name} fields (create_sketch / edit_sketch)', async () => {
  const { TOOLS } = await import('../src/automation/tools.js');
  for (const n of ['create_sketch', 'edit_sketch']) assert.match(TOOLS.find((t) => t.name === n).inputSchema.properties.geometry.items.properties.text.description, /\{Name\} shows parameter Name's value/);
});
