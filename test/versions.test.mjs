// Version history (0.113.0 c114v): the rules (src/doc/versions.js), the desktop's versions folder
// (electron/versions.cjs), a Save that keeps the version it replaces through the host (src/app/versions.js), a version
// opened read-only, and two versions compared by the geometry engine (src/app/versionCompare.js). Made-up designs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  planSave, prune, planPromote, planDelete, setMilestone, versionRows, cleanIndex, emptyIndex, diffFeatures, diffBodies,
  diffWords, versionTabName, rowTitle, rowSub, versionPrefs, topNumber, DEFAULT_KEEP, KEEP_CHOICES, INDEX_FORMAT,
} from '../src/doc/versions.js';
import { Doc } from '../src/doc/document.js';
import { Emitter } from '../src/core/events.js';

const require = createRequire(import.meta.url);
const { VersionStore, folderFor, STORE_NAME } = require('../electron/versions.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'acv-'));
const T0 = Date.UTC(2026, 10, 18, 15, 0, 0);

// ------------------------------------------------------------------ the rules
test('a first Save makes v1 the latest; each Save after keeps the one it replaces with its words and picture', () => {
  let p = planSave(null, { exists: false, time: T0, user: 'pat', desc: 'first', thumb: true, path: 'C:\\Jobs\\Bracket.ac3d', name: 'Bracket' });
  assert.equal(p.keepAs, null, 'nothing replaced');
  assert.deepEqual(p.latest, { n: 1, time: T0, user: 'pat', desc: 'first', thumb: 'v1.png', milestone: false, mname: '' });
  assert.equal(p.index.format, INDEX_FORMAT);
  assert.equal(p.index.file, 'C:\\Jobs\\Bracket.ac3d');
  p = planSave(p.index, { exists: true, time: T0 + 1000, user: 'lee', desc: 'holes moved', thumb: false });
  assert.equal(p.keepAs, 1, 'the file replaced is kept as v1');
  assert.equal(p.latest.n, 2);
  assert.equal(p.latest.thumb, '', 'no picture this time');
  assert.deepEqual(p.index.versions.map((e) => [e.n, e.file, e.desc, e.user, e.thumb]), [[1, 'v1.ac3d', 'first', 'pat', 'v1.png']]);
  assert.deepEqual(versionRows(p.index).map((r) => [r.n, r.latest]), [[2, true], [1, false]], 'newest first, the latest marked');
});

test('a file saved before versions were kept becomes v1 dated by the file; numbers are never used twice', () => {
  const p = planSave(null, { exists: true, mtime: T0 - 5000, time: T0, desc: '' });
  assert.equal(p.keepAs, 1);
  assert.equal(p.index.versions[0].time, T0 - 5000);
  assert.equal(p.latest.n, 2);
  const d = planDelete(p.index, 1);
  assert.deepEqual(d.remove, ['v1.ac3d']);
  const q = planSave(d.index, { exists: true, time: T0 + 1 });
  assert.equal(q.keepAs, 2);
  assert.equal(q.latest.n, 3, 'v1 is gone but its number is not used again');
  assert.equal(topNumber(q.index), 3);
});

test('pruning keeps the newest N besides the latest; milestones are never pruned', () => {
  let ix = null;
  for (let i = 0; i < 6; i++) ix = planSave(ix, { exists: i > 0, time: T0 + i, keep: 100, thumb: true }).index;
  // v1..v5 kept, v6 latest
  ix = setMilestone(ix, 2, true, 'Sent to the shop');
  const p = planSave(ix, { exists: true, time: T0 + 10, keep: 2, thumb: true });
  // v6 kept as a version; newest plain: v6, v5 kept; v4, v3, v1 pruned; v2 a milestone
  assert.deepEqual(p.index.versions.map((e) => e.n).sort((a, b) => a - b), [2, 5, 6]);
  assert.deepEqual(p.remove.sort(), ['v1.ac3d', 'v1.png', 'v3.ac3d', 'v3.png', 'v4.ac3d', 'v4.png'].sort());
  assert.equal(p.latest.n, 7);
  const m = p.index.versions.find((e) => e.n === 2);
  assert.equal(m.milestone, true);
  assert.equal(m.mname, 'Sent to the shop');
  assert.equal(prune(p.index, 0).index.versions.length, 1, 'keep 0: only the milestone stays');
});

test('promote: the version becomes the next number, the design as it is now is kept, the picture copied', () => {
  let ix = null;
  for (let i = 0; i < 3; i++) ix = planSave(ix, { exists: i > 0, time: T0 + i, thumb: true, desc: `s${i + 1}` }).index;
  const p = planPromote(ix, 1, { exists: true, time: T0 + 9, user: 'pat' });
  assert.equal(p.keepAs, 3);
  assert.equal(p.latest.n, 4);
  assert.equal(p.latest.desc, 'Promoted from v1');
  assert.deepEqual(p.copyThumb, ['v1.png', 'v4.png']);
  assert.throws(() => planPromote(p.index, 4), /latest version already/);
  assert.throws(() => planPromote(p.index, 9), /no version 9/);
});

test('delete refuses the latest; milestones can be named, starred and taken off; rows read in words', () => {
  let ix = planSave(null, { exists: false, time: T0 }).index;
  ix = planSave(ix, { exists: true, time: T0 + 1, desc: 'Holes 1/2 in' }).index;
  assert.throws(() => planDelete(ix, 2), /latest version is the design file itself/);
  ix = setMilestone(ix, 2, true, '');
  assert.equal(ix.latest.mname, 'v2', 'a blank name: its number');
  assert.equal(rowTitle(versionRows(ix)[0]), 'v2 · Latest · Milestone: v2');
  assert.equal(rowSub({ time: T0, user: 'pat', desc: 'Holes 1/2 in' }, () => 'Nov 18'), 'Nov 18 · pat · Holes 1/2 in');
  ix = setMilestone(ix, 2, false);
  assert.equal(ix.latest.milestone, false);
  assert.equal(versionTabName('Bracket', 7), 'Bracket v7');
});

test('an index read from disk is cleaned: other formats, bad entries, repeated numbers and stray names are dropped', () => {
  assert.deepEqual(cleanIndex({ format: 'other' }, 'C:\\a.ac3d'), emptyIndex('C:\\a.ac3d'));
  const ix = cleanIndex({ format: INDEX_FORMAT, latest: { n: 3, desc: 'x\u0000y', thumb: '../../evil.png' }, versions: [{ n: 1, time: 5 }, { n: 1 }, { n: -2 }, { n: 3 }, null, { n: 2, milestone: true, mname: 'A'.repeat(200) }] });
  assert.equal(ix.latest.desc, 'x y');
  assert.equal(ix.latest.thumb, '', 'a picture name not its own is dropped');
  assert.deepEqual(ix.versions.map((e) => e.n), [2, 1]);
  assert.equal(ix.versions[0].mname.length, 80);
  assert.equal(ix.versions[1].file, 'v1.ac3d');
});

test('Preferences: 50 kept and no question by default; Off is 0', () => {
  assert.deepEqual(versionPrefs({}), { keep: DEFAULT_KEEP, ask: false, folder: '' });
  assert.equal(DEFAULT_KEEP, 50);
  assert.deepEqual(versionPrefs({ versions: { keep: 0, ask: true, folder: ' D:\\Versions ' } }), { keep: 0, ask: true, folder: 'D:\\Versions' });
  assert.deepEqual(versionPrefs({ versions: { keep: -3 } }).keep, 50);
  assert.ok(KEEP_CHOICES.some(([v, w]) => v === 0 && w === 'Off') && KEEP_CHOICES.some(([v]) => v === 50));
});

test('compare: steps and bodies told apart by id and by what they hold', () => {
  const a = { features: [{ id: 's1', type: 'sketch', name: 'Sketch1', sk: { x: 1 } }, { id: 'e1', type: 'extrude', name: 'Extrude1', d1: 'd1' }, { id: 'f1', type: 'fillet', name: 'Fillet1' }], marker: 3 };
  const b = { features: [{ id: 's1', type: 'sketch', name: 'Sketch1', sk: { x: 2 } }, { id: 'e1', type: 'extrude', name: 'Extrude1', d1: 'd1' }, { id: 'h1', type: 'hole', name: 'Hole1' }], marker: 3 };
  const f = diffFeatures(a, b);
  assert.deepEqual([f.added.map((x) => x.name), f.removed.map((x) => x.name), f.changed.map((x) => x.name), f.same.map((x) => x.name)], [['Hole1'], ['Fillet1'], ['Sketch1'], ['Extrude1']]);
  assert.deepEqual(diffFeatures(a, { ...a, marker: 2 }).rolled, { from: 0, to: 1 }, 'a step rolled back');
  assert.equal(diffFeatures(a, b).rolled, undefined, 'steps added at the end are no rolled-back marker');
  const m = (v, x = 0) => ({ volume: v, area: 6 * v, center: [x, 0, 0], bbox: { min: [x - 1, -1, -1], max: [x + 1, 1, 1] } });
  const bd = diffBodies([{ id: 'p', name: 'Plate', ...m(8) }, { id: 'q', name: 'Gusset', ...m(1) }, { id: 'r', name: 'Pin', ...m(2) }],
    [{ id: 'p', name: 'Plate', ...m(8 + 1e-9) }, { id: 'q', name: 'Gusset', ...m(1, 0.5) }, { id: 's', name: 'Bolt', ...m(3) }]);
  assert.deepEqual([bd.added, bd.removed, bd.changed, bd.same].map((l) => l.map((x) => x.name)), [['Bolt'], ['Pin'], ['Gusset'], ['Plate']]);
  assert.equal(diffWords(bd, 'body', 'bodies'), '3 bodies: 1 added, 1 removed, 1 changed');
  assert.equal(diffWords({ added: [], removed: [], changed: [], same: [] }, 'feature'), 'No feature changed');
});

// ------------------------------------------------------------------ the desktop's versions folder
test('the versions folder: hidden beside the design, or in a folder of its own choosing (two designs of one name apart)', () => {
  assert.equal(folderFor('C:\\Jobs\\Bracket.ac3d', { platform: 'win32' }), 'C:\\Jobs\\Bracket.versions');
  assert.equal(folderFor('C:\\Jobs\\Old.jdcad', { platform: 'win32' }), 'C:\\Jobs\\Old.versions');
  assert.equal(folderFor('/home/me/Bracket.ac3d', { platform: 'linux', folder: '/home/me/V' }), '/home/me/V/Bracket.versions');
  const other = folderFor('/home/me/b/Bracket.ac3d', { platform: 'linux', folder: '/home/me/V', readIndex: () => ({ file: '/home/me/a/Bracket.ac3d' }) });
  assert.match(other, /^\/home\/me\/V\/Bracket-[0-9a-f]{8}\.versions$/);
  assert.equal(folderFor('C:\\Jobs\\Bracket.ac3d', { platform: 'win32', folder: 'D:\\V', readIndex: () => ({ file: 'c:\\jobs\\BRACKET.ac3d' }) }), 'D:\\V\\Bracket.versions', 'Windows names ignore case');
  assert.throws(() => folderFor('Bracket.ac3d', { platform: 'linux' }), /absolute path/);
  assert.throws(() => folderFor('/x/notes.txt', { platform: 'linux' }), /only a design file/);
  assert.throws(() => folderFor('/x/a.ac3d', { platform: 'linux', folder: 'relative' }), /full path/);
  for (const bad of ['../x.ac3d', 'v0.ac3d', 'v1.exe', 'v1.ac3d/..', 'versions.json.bak']) assert.ok(!STORE_NAME.test(bad), bad);
});

test('the store keeps, writes, reads and lists; it never writes a name a versions folder does not hold', async () => {
  const dir = tmp();
  const file = path.join(dir, 'Bracket.ac3d');
  const hidden = [];
  const store = new VersionStore({ user: 'pat', hide: async (d) => { hidden.push(d); return true; } });
  let l = await store.list({ path: file });
  assert.equal(l.exists, false);
  assert.equal(l.index, null);
  assert.equal(l.user, 'pat');
  assert.deepEqual(await store.keep({ path: file, n: 1 }), { kept: false, dir: path.join(dir, 'Bracket.versions') });
  fs.writeFileSync(file, 'ONE');
  assert.equal((await store.keep({ path: file, n: 1 })).kept, true);
  assert.deepEqual(hidden, [path.join(dir, 'Bracket.versions')], 'the folder beside the design is hidden once made');
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  await store.write({ path: file, files: [{ name: 'v2.png', dataUrl: png }, { name: 'v3.png', copy: 'v2.png' }], index: { format: INDEX_FORMAT, latest: { n: 2 } } });
  l = await store.list({ path: file });
  assert.equal(l.exists, true);
  assert.equal(l.index.latest.n, 2);
  assert.deepEqual(Object.keys(l.thumbs).sort(), ['v2.png', 'v3.png']);
  assert.equal(l.thumbs['v2.png'], png);
  assert.equal((await store.read({ path: file, name: 'v1.ac3d' })).text, 'ONE');
  assert.equal((await store.read({ path: file, name: 'latest' })).text, 'ONE');
  await store.write({ path: file, remove: ['v3.png', 'v1.ac3d'] });
  await assert.rejects(store.read({ path: file, name: 'v1.ac3d' }), /not in the versions folder any more/);
  await assert.rejects(store.write({ path: file, files: [{ name: '../escape.ac3d', text: 'x' }] }), /not a versions-folder name/);
  await assert.rejects(store.write({ path: file, files: [{ name: 'v4.png', dataUrl: 'data:text/html;base64,AAAA' }] }), /PNG data URL/);
  await assert.rejects(store.read({ path: file, name: 'versions.json' }), /only a design/);
  assert.ok(!fs.existsSync(path.join(dir, 'escape.ac3d')));
  // a folder of its own choosing is not hidden
  const shared = tmp();
  await store.keep({ path: file, folder: shared, n: 5 });
  assert.ok(fs.existsSync(path.join(shared, 'Bracket.versions', 'v5.ac3d')));
  assert.equal(hidden.length, 1);
});

// ------------------------------------------------------------------ Save through the host, read-only versions
async function appWith(store, prefs = { versions: { keep: 50 } }) {
  const { installVersions } = await import('../src/app/versions.js');
  class FakeApp extends Emitter {
    constructor() { super(); this.prefs = prefs; this.docs = []; this.doc = null; this.mode = 'model'; this.workspace = 'design'; this.vp = { bodies: new Map() }; }
  }
  installVersions(FakeApp);
  globalThis.jdcadHost = {
    versionsList: (o) => store.list(o), versionsKeep: (o) => store.keep(o), versionsWrite: (o) => store.write(o), versionsRead: (o) => store.read(o),
    saveFile: async ({ path: p, text }) => { fs.writeFileSync(p, text); return { path: p }; },
  };
  return new FakeApp();
}

test('Save keeps the version it replaces: the file holds the latest, the folder the rest, Promote and Delete through the host', async () => {
  const dir = tmp();
  const file = path.join(dir, 'Plate.ac3d');
  const store = new VersionStore({ user: 'pat' });
  const app = await appWith(store, { versions: { keep: 50 } });
  const doc = new Doc();
  doc.data.name = 'Plate';
  doc.path = file;
  const saveText = async (text, desc) => app.saveVersioned(doc, file, text, { desc, write: async () => { fs.writeFileSync(file, text); } });
  // the first save of a new file: nothing to keep
  assert.equal(await app.saveVersioned(doc, file, 'T1', { desc: 'start', fresh: true, write: async () => {} }), 1);
  fs.writeFileSync(file, 'T1');
  assert.equal(await saveText('T2', 'wider'), 2);
  assert.equal(await saveText('T3', ''), 3);
  assert.equal(fs.readFileSync(file, 'utf8'), 'T3');
  const vdir = path.join(dir, 'Plate.versions');
  assert.equal(fs.readFileSync(path.join(vdir, 'v1.ac3d'), 'utf8'), 'T1');
  assert.equal(fs.readFileSync(path.join(vdir, 'v2.ac3d'), 'utf8'), 'T2');
  let { index } = await app.readVersions(file);
  assert.deepEqual(versionRows(index).map((r) => [r.n, r.desc, r.user]), [[3, '', 'pat'], [2, 'wider', 'pat'], [1, 'start', 'pat']]);
  assert.equal(await app.versionText(file, 1, index), 'T1');
  // promote v1: the design file holds T1 again as v4; T3 kept as v3
  assert.equal(await app.promoteVersion(file, 1), 4);
  assert.equal(fs.readFileSync(file, 'utf8'), 'T1');
  ({ index } = await app.readVersions(file));
  assert.equal(index.latest.desc, 'Promoted from v1');
  assert.equal(await app.versionText(file, 3, index), 'T3');
  await app.deleteVersion(file, 2);
  assert.ok(!fs.existsSync(path.join(vdir, 'v2.ac3d')));
  await assert.rejects(app.deleteVersion(file, 4), /cannot be deleted/);
  const e = await app.markMilestone(file, 3, true, 'Quoted');
  assert.equal(e.mname, 'Quoted');
  // Off: a save writes the design and keeps nothing new
  app.prefs.versions.keep = 0;
  assert.equal(await saveText('T5', ''), null);
  assert.equal(fs.readFileSync(file, 'utf8'), 'T5');
  assert.ok(!fs.existsSync(path.join(vdir, 'v4.ac3d')));
  delete globalThis.jdcadHost;
});

test('a shell without the versions calls saves as before (versions skipped); a read-only version refuses changes in words', async () => {
  const { versionsAvailable, readOnlyWords, sourceOf } = await import('../src/app/versions.js');
  const store = new VersionStore({});
  const app = await appWith(store);
  delete globalThis.jdcadHost.versionsList;
  assert.equal(versionsAvailable(), false);
  let wrote = 0;
  assert.equal(await app.saveVersioned(new Doc(), '/x/a.ac3d', 'T', { write: async () => { wrote++; } }), null);
  assert.equal(wrote, 1);
  delete globalThis.jdcadHost;
  const v = new Doc();
  v.data.name = 'Plate v2';
  v.readOnly = { path: 'C:\\Jobs\\Plate.ac3d', n: 2, name: 'Plate' };
  app.doc = v;
  assert.deepEqual(sourceOf(v), { path: 'C:\\Jobs\\Plate.ac3d', name: 'Plate' });
  assert.throws(() => app.assertWritable(), /Plate v2 is an older version, open read-only: Promote it in Version History/);
  assert.equal(app.readOnlyRefusal({ id: 'extrude', context: 'model' }), readOnlyWords(v));
  assert.equal(app.readOnlyRefusal({ id: 'measure', context: 'any' }), null, 'what only looks goes on');
  assert.equal(app.readOnlyRefusal({ id: 'edit.copy', context: 'model' }), null, 'copying from an old version goes on');
  // (0.114.0) Delete runs anywhere but changes the design: refused before it starts
  assert.equal(app.readOnlyRefusal({ id: 'delete', context: 'any' }), readOnlyWords(v), 'Delete is refused in words');
  app.doc = new Doc();
  assert.doesNotThrow(() => app.assertWritable());
});

// ------------------------------------------------------------------ two versions worked out and compared
test('compare: two versions of a made-up design worked out in the geometry engine; the changed, added and same bodies found', async () => {
  const { handlers } = await import('../src/kernel/engine.js');
  const { buildVersion } = await import('../src/app/versionCompare.js');
  const { diffBodies: diff } = await import('../src/doc/versions.js');
  await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
  const kernel = { call: async (m, a) => { const r = await handlers[m](a); return r && r.transfer && Object.hasOwn(r, 'result') ? r.result : r; } };
  const box = (d, id, name, w, l, h, x = 0) => {
    const f = { id, name, type: 'primitive', shape: 'box', plane: { kind: 'origin', name: 'XY' }, wParam: d.newParam(`${w} in`), lParam: d.newParam(`${l} in`), hParam: d.newParam(`${h} in`), p0: [x - w / 2, -l / 2], op: 'new' };
    d.addFeature(f);
  };
  const v1 = new Doc();
  box(v1, 'b1', 'Box1', 4, 2, 1);
  box(v1, 'b2', 'Box2', 1, 1, 1, 10);
  const v2 = Doc.parse(v1.serialize());
  v2.setParamExpr(v2.features[0].hParam, '2 in'); // Box1 twice as tall
  box(v2, 'b3', 'Box3', 1, 1, 3, -10);
  const A = await buildVersion(kernel, v1.serialize(), {});
  const B = await buildVersion(kernel, v2.serialize(), {});
  assert.equal(A.errors + B.errors, 0);
  assert.deepEqual(A.bodies.map((b) => b.id), ['b1', 'b2']);
  const vol = (V, id) => V.bodies.find((b) => b.id === id).volume;
  assert.ok(Math.abs(vol(A, 'b1') - 8) < 1e-6 && Math.abs(vol(B, 'b1') - 16) < 1e-6, 'the kernel\'s own volumes');
  assert.ok(B.bodies.every((b) => b.mesh?.positions?.length), 'each body drawn');
  const d = diff(A.bodies, B.bodies);
  assert.deepEqual([d.added, d.removed, d.changed, d.same].map((l) => l.map((x) => x.id)), [['b3'], [], ['b1'], ['b2']]);
  const fd = diffFeatures(A.doc.data, B.doc.data, { valueA: (n) => A.doc.paramValue(n), valueB: (n) => B.doc.paramValue(n) });
  assert.deepEqual(fd.added.map((x) => x.name), ['Box3']);
  assert.deepEqual(fd.changed.map((x) => x.name), ['Box1'], 'its height parameter has another value: the step is changed');
  assert.deepEqual(fd.same.map((x) => x.name), ['Box2']);
});
