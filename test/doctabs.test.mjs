// The open designs (0.112.0): AlmostCAD's tab per design, its drawings after it - the list's rules (src/doc/openDocs.js)
// and how the app's tab commands, File menu, palette and AI tool read them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { samePath, isUntouched, findOpen, placeDoc, closeDoc, stepDoc, stepTab, dirtyNames, drawingTabName, docTabs } from '../src/doc/openDocs.js';
import { Doc } from '../src/doc/document.js';

const src = (p) => fs.readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');
const mk = (name, extra = {}) => ({ name, path: null, dirty: false, edited: false, data: { id: `doc_${name}`, drawings: [] }, ...extra });

test('a path is the same file the way Windows reads it: case, slashes, a trailing slash', () => {
  assert.ok(samePath('C:\\Users\\me\\Jobs\\Plate.ac3d', 'c:/users/me/jobs/plate.AC3D'));
  assert.ok(!samePath('C:\\a\\Plate.ac3d', 'C:\\b\\Plate.ac3d'));
  assert.ok(!samePath(null, null), 'no path is no file');
  assert.ok(!samePath('', 'C:\\a.ac3d'));
});

test('untouched = never edited and never saved; a real Doc is untouched until its first change', () => {
  assert.ok(isUntouched(mk('Untitled')));
  assert.ok(!isUntouched(mk('A', { path: 'C:\\A.ac3d' })), 'saved');
  assert.ok(!isUntouched(mk('A', { dirty: true })), 'changed');
  assert.ok(!isUntouched(mk('A', { edited: true })), 'changed and the change undone');
  const d = new Doc();
  assert.ok(isUntouched(d));
  d.touch('x');
  assert.ok(!isUntouched(d) && d.edited && d.dirty);
  d.dirty = false;
  assert.ok(!isUntouched(d), 'once edited, never untouched again');
});

test('findOpen: the open design saved at a path, else null', () => {
  const a = mk('A', { path: 'C:\\Jobs\\A.ac3d' }), b = mk('B');
  assert.equal(findOpen([a, b], 'c:/jobs/a.ac3d'), a);
  assert.equal(findOpen([a, b], 'C:\\Jobs\\B.ac3d'), null);
  assert.equal(findOpen([a, b], null), null, 'a design with no file is never found by path');
  assert.equal(findOpen(null, 'x'), null);
});

test('placeDoc: added at the end; a lone untouched Untitled gives way; a design already there is not added twice', () => {
  const u = mk('Untitled'), a = mk('A', { path: 'C:\\A.ac3d' }), b = mk('B');
  let r = placeDoc([u], a);
  assert.deepEqual(r.docs, [a]);
  assert.equal(r.replaced, u);
  r = placeDoc([a], b);
  assert.deepEqual(r.docs, [a, b]);
  assert.equal(r.replaced, null);
  r = placeDoc([a, u], b);
  assert.deepEqual(r.docs, [a, u, b], 'an untouched Untitled beside others stays');
  r = placeDoc([mk('Untitled', { dirty: true })], b);
  assert.equal(r.docs.length, 2, 'an edited Untitled stays');
  r = placeDoc([a, b], b);
  assert.deepEqual(r.docs, [a, b]);
  r = placeDoc([], a);
  assert.deepEqual(r.docs, [a]);
  r = placeDoc([u], u);
  assert.deepEqual(r.docs, [u], 'the Untitled itself is not replaced by itself');
});

test('closeDoc: the tab after the one shown comes up, else the one before; closing another tab leaves the one shown', () => {
  const a = mk('A'), b = mk('B'), c = mk('C');
  assert.deepEqual(closeDoc([a, b, c], b, b), { docs: [a, c], show: c });
  assert.deepEqual(closeDoc([a, b, c], c, c), { docs: [a, b], show: b });
  assert.deepEqual(closeDoc([a, b, c], a, c), { docs: [b, c], show: c });
  assert.deepEqual(closeDoc([a], a, a), { docs: [], show: null }, 'the last: none (the app makes a fresh Untitled)');
  assert.deepEqual(closeDoc([a, b], mk('Z'), a), { docs: [a, b], show: a }, 'not open: nothing changes');
});

test('stepDoc / stepTab: next and previous go round the ends; nothing with one open', () => {
  const a = mk('A'), b = mk('B'), c = mk('C');
  assert.equal(stepDoc([a, b, c], a, 1), b);
  assert.equal(stepDoc([a, b, c], c, 1), a);
  assert.equal(stepDoc([a, b, c], a, -1), c);
  assert.equal(stepDoc([a], a, 1), null);
  const tabs = [{ n: 1 }, { n: 2, active: true }, { n: 3 }];
  assert.equal(stepTab(tabs, 1).n, 3);
  assert.equal(stepTab(tabs, -1).n, 1);
  tabs[1].active = false; tabs[2].active = true;
  assert.equal(stepTab(tabs, 1).n, 1);
  assert.equal(stepTab([{ active: true }], 1), null);
});

test('dirtyNames: the unsaved designs, in tab order (the close question lists them)', () => {
  assert.deepEqual(dirtyNames([mk('A', { dirty: true }), mk('B'), mk('', { dirty: true })]), ['A', 'Untitled']);
  assert.deepEqual(dirtyNames([]), []);
});

test('docTabs: a tab per design, its open drawings right after it as "<design> - <drawing>", the shown one active', () => {
  const a = mk('Bracket', { dirty: true, path: 'C:\\Jobs\\Bracket.ac3d' });
  a.data.drawings = [{ id: 'dw1', name: 'Bracket Drawing', open: true }, { id: 'dw2', name: 'Closed', open: false }];
  const b = mk('Plate');
  b.data.drawings = [{ id: 'dw3', name: 'Plate Drawing', open: true }];
  let t = docTabs([a, b], { doc: a, workspace: 'design', drawingId: null });
  assert.deepEqual(t.map((x) => [x.kind, x.label, x.active]), [
    ['model', 'Bracket*', true], ['drawing', 'Bracket - Bracket Drawing*', false], ['model', 'Plate', false], ['drawing', 'Plate - Plate Drawing', false]]);
  assert.equal(t[0].tip, 'C:\\Jobs\\Bracket.ac3d', 'the path in the tooltip');
  assert.equal(t[1].drawingId, 'dw1');
  t = docTabs([a, b], { doc: a, workspace: 'drawing', drawingId: 'dw1' });
  assert.deepEqual(t.map((x) => x.active), [false, true, false, false], 'DRAWING shows the drawing tab');
  t = docTabs([a, b], { doc: a, workspace: 'drawing', drawingId: 'dw2' });
  assert.deepEqual(t.map((x) => x.label), ['Bracket*', 'Bracket - Bracket Drawing*', 'Bracket - Closed*', 'Plate', 'Plate - Plate Drawing'], 'the drawing shown counts as open; a drawing tab carries its design\'s unsaved mark');
  assert.equal(t[1].name, 'Bracket - Bracket Drawing', 'the name (tooltip, window title) without the mark');
  assert.equal(t.find((x) => x.drawingId === 'dw2').active, true);
  assert.equal(drawingTabName('', ''), 'Untitled - Drawing');
});

test('the commands: File menu, Ctrl+K and the keys read the same ids; no key clash in AlmostCAD', async () => {
  const cmds = src('src/commands/index.js');
  for (const [id, label] of [['file.saveAll', 'Save All'], ['file.close', 'Close Tab'], ['file.closeAll', 'Close All Designs'], ['file.next', 'Next Tab'], ['file.previous', 'Previous Tab']]) {
    assert.match(cmds, new RegExp(`id: '${id.replace('.', '\\.')}', label: '${label}'`), id);
    assert.match(src('src/app.js'), new RegExp(`app\\.runCommand\\('${id.replace('.', '\\.')}'\\)`), `${id} on the File menu`);
  }
  const pal = src('src/app/palette.js');
  for (const id of ['file.saveAll', 'file.close', 'file.closeAll', 'file.next', 'file.previous']) assert.ok(pal.includes(`'${id}'`), `${id} in the palette's File menu`);
  assert.match(pal, /'file\.close': 'Ctrl\+W', 'file\.next': 'Ctrl\+PageDown', 'file\.previous': 'Ctrl\+PageUp'/);
  const app = src('src/app/App.js');
  assert.match(app, /k === 'PageDown' \? 'file\.next' : k === 'PageUp' \? 'file\.previous' : 'file\.close'/);
  // Ctrl+W and Ctrl+PageUp / PageDown were free: nothing else in AlmostCAD's renderer takes them
  const others = ['src/app.js', 'src/app/actions.js', 'src/drawings/workspace.js', 'src/takeoff/workspace.js'].map(src).join('\n');
  assert.ok(!/ctrlKey[^\n]*key === '[wW]'/.test(others));
});
