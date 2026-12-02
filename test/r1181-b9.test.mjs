// 0.118.1 B9: the skill writers' bugs 51-60 that a unit can hold (the rest are in e2e/flow160.mjs):
//   51 create_sketch "dimensions": true refused in words naming auto_constrain (it was a raw JS error)
//   53 a lathe bar thinner than the part: wcsOf gives the part's largest radius; create/edit_setup refuse; turning warns
//   54 hiding one body of a two-profile extrude hides that body alone (isHidden by id; "x~1" is not "x")
//   56 drawing_layout title_block refuses the person's fields with drawing_sheet set_title's words: one shared list
//   60 words_drawn in words (past_start / past_end); origin_free as list indexes
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applySketchSpec, SketchSpecError } from '../src/automation/sketchgen.js';
import { newSketchData } from '../src/sketch/model.js';
import { wcsOf } from '../src/cam/model.js';
import { isHidden, setHidden, hiddenOf } from '../src/drawings/viewhide.js';
import { PERSON_FIELDS, personFieldsRefusal } from '../src/drawings/sheetops.js';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const env = { names: {}, len: (e) => parseFloat(e), ang: (e) => parseFloat(e), newParam: () => 'd1' };

test('51: a list given as something else is refused in words; "dimensions": true names auto_constrain', () => {
  const rect = [{ type: 'rectangle', id: 'r', corner: [0, 0], size: [6, 3] }];
  assert.throws(() => applySketchSpec(newSketchData(), { geometry: rect, dimensions: true }, env), (e) => e instanceof SketchSpecError
    && /^dimensions: a list of dimensions \[\{a, b, value\}\], not true\. To have AutoConstrain add the dimensions, give "auto_constrain": \{"dimensions": true\}$/.test(e.message));
  assert.throws(() => applySketchSpec(newSketchData(), { geometry: { type: 'point', at: [0, 0] } }, env), /geometry: a list \[\{\.\.\.\}, \.\.\.\], not \{"type":"point"/);
  assert.throws(() => applySketchSpec(newSketchData(), { geometry: rect, constraints: 'none' }, env), /constraints: a list/);
  // the lists as lists still work
  const r = applySketchSpec(newSketchData(), { geometry: rect, constraints: [], dimensions: [] }, env);
  assert.ok(r && Object.keys(r.names || {}).length, 'the rectangle is made');
});

test('53: wcsOf gives a lathe setup the part\'s largest radius beside the bar\'s', () => {
  const ring = (r, z) => { const out = []; for (let k = 0; k < 32; k++) { const a = (k / 32) * 2 * Math.PI; out.push(r * Math.cos(a), r * Math.sin(a), z); } return out; };
  // a 1 in shaft 3 in long with a 1-1/16 flange at its end
  const positions = new Float32Array([...ring(0.5, 0), ...ring(0.5, 3), ...ring(1.0625 / 2, 3), ...ring(1.0625 / 2, 3.25)]);
  const thin = wcsOf({ kind: 'turn', wcs: { zAxis: '+Z' }, stock: { diameter: 0.9 } }, [{ id: 'b', positions }]);
  assert.equal(thin.stock.r, 0.45);
  assert.ok(Math.abs(thin.stock.partR - 1.0625 / 2) < 1e-6, `the flange's radius (${thin.stock.partR})`);
  const auto = wcsOf({ kind: 'turn', wcs: { zAxis: '+Z' }, stock: { radial: 0.0625 } }, [{ id: 'b', positions }]);
  assert.ok(auto.stock.r > auto.stock.partR, 'no diameter: the part plus radial');
  assert.equal(wcsOf({ kind: 'mill', wcs: { zAxis: '+Z' }, stock: { mode: 'box' } }, [{ id: 'b', positions }]).stock.partR, undefined, 'a mill setup has none');
  const ai = read('src/cam/ai.js');
  assert.match(ai, /if \(kind === 'turn'\) await refuseThinBar\(app, withFields\(newSetup\('turn'/, 'create_setup checks before it makes the setup');
  assert.match(ai, /if \(s\.kind === 'turn'\) await refuseThinBar\(app, withFields\(s, f\)\);\n    editSetup/, 'edit_setup checks before it changes it');
  assert.match(ai, /is thinner than the part, whose largest diameter is .*Nothing was changed/);
  assert.match(read('src/cam/turn.js'), /if \(tp\.rStock < partR - 1e-4\) warnings\.push\(`The bar/, 'a turning operation warns (a setup the person made)');
});

test('54: one body of a two-profile extrude hidden in a view hides that body alone', () => {
  assert.ok(!isHidden(['extrude_X~1'], 'extrude_X'), 'Body2 hidden: Body1 still shown');
  assert.ok(!isHidden(['extrude_X'], 'extrude_X~1'), 'Body1 hidden: Body2 still shown');
  assert.ok(isHidden(['extrude_X~1'], 'extrude_X~1'));
  // a child that agreed with its parent takes the change for that body alone
  const sh = { views: [{ id: 'p', type: 'base', hideBodies: [] }, { id: 'c', type: 'projected', parent: 'p', hideBodies: [] }] };
  setHidden(sh, sh.views[0], ['extrude_X~1']);
  assert.deepEqual(hiddenOf(sh, sh.views[1]), ['extrude_X~1']);
  setHidden(sh, sh.views[0], ['extrude_X']);
  assert.deepEqual(hiddenOf(sh, sh.views[1]), ['extrude_X'], 'showing Body2 leaves Body1 hidden');
  assert.ok(!/split\('~'\)\[0\] !== id\.split/.test(read('src/automation/drawlayout.js')), 'show_bodies takes the body by its id too');
});

test('56: drawing_layout title_block refuses the person\'s fields with set_title\'s words, from one list', () => {
  assert.deepEqual(PERSON_FIELDS, ['approved', 'checked', 'trades', 'revisions', 'revision', 'rev', 'notes', 'signed_by']);
  assert.equal(personFieldsRefusal(['drawn', 'date'], 'x'), null);
  const r = personFieldsRefusal(['approved', 'drawn', 'rev'], 'title_block sets drawn, date');
  assert.equal(r, 'approved, rev: the approvals, signatures, trades, revisions and notes of the title strip are the person\'s (Title Block in the DRAWING workspace). title_block sets drawn, date');
  const api = read('src/automation/api.js'), dl = read('src/automation/drawlayout.js');
  assert.match(api, /const person = personFieldsRefusal\(Object\.keys\(o\)/, 'set_title uses it');
  assert.match(dl, /const person = personFieldsRefusal\(Object\.keys\(f\), `title_block sets/, 'title_block uses it');
  assert.ok(!/approved: 'approved'|rev: 'rev'|checked: 'checked'/.test(dl), 'title_block writes none of them');
  assert.ok(!/the approvals, signatures, trades/.test(api + dl), 'the words are written once (sheetops.js)');
});

test('60: drawing_dimensions answers in words: words_drawn past_start / past_end, origin_free as list indexes', () => {
  const api = read('src/automation/api.js');
  assert.match(api, /const WORDS_DRAWN = \{ a: 'past_start', b: 'past_end' \};/);
  assert.match(api, /words_drawn: WORDS_DRAWN\[L\?\.textAt\]/);
  assert.match(api, /origin_free: freeOrigins\.map\(\(dm\) => w\.sheet\.dims\.findIndex\(\(x\) => x\.id === dm\.id\) \+ 1\)/);
  const tools = read('src/automation/tools.js');
  assert.match(tools, /words_drawn: between, above, leader, past_start or past_end/);
});

test('54: the view\'s projection leaves out a body it hides by its own id, though a listed body\'s pieces come with it', async () => {
  const path = await import('node:path');
  const { handlers } = await import('../src/kernel/engine.js');
  await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
  handlers.truncate({ from: 0 });
  // two plates as one two-profile extrude makes them: "ex" and its piece "ex~1"
  await handlers.evalFeature({ index: 0, feature: { id: 'ex', type: 'primitive', shape: 'box', p0: [0, 0], w: 6, l: 3, h: 0.5, op: 'new' } });
  await handlers.evalFeature({ index: 1, feature: { id: 'ex~1', type: 'primitive', shape: 'box', p0: [8, 0], w: 6, l: 3, h: 0.5, op: 'new' } });
  const TOP = { index: 1, dir: [0, 0, 1], x: [1, 0, 0], tol: 0.01 };
  const ids = (r) => r.bodies.map((b) => b.id).sort();
  assert.deepEqual(ids(await handlers.projectView({ ...TOP, ids: ['ex'] })), ['ex', 'ex~1'], 'a listed body\'s pieces come with it (a split after the drawing)');
  assert.deepEqual(ids(await handlers.projectView({ ...TOP, ids: ['ex'], hide: ['ex~1'] })), ['ex'], 'Body2 hidden: Body1 alone');
  assert.deepEqual(ids(await handlers.projectView({ ...TOP, ids: ['ex~1'], hide: ['ex'] })), ['ex~1'], 'Body1 hidden: Body2 alone');
  assert.match(read('src/drawings/views.js'), /hide: sheet \? hiddenOf\(sheet,/, 'a drawing view hands the engine its hidden bodies');
});
