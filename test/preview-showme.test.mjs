// Help's Show me in the new AlmostPDF and AlmostVector (src/preview/showme-core.js): Help names a command by the classic program's
// id and label; the new program's command is found by its own id, its label or the same last part of its id, its button by its
// name in the program's accessibility tree, and its place turned into the host page's pixels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matchCommand, pickWidget, locate, showText, pageBox, norm, cornersOf } from '../src/preview/showme-core.js';

const PDF_COMMANDS = [
  { id: 'edit.undo', label: 'Undo', menu: 'Edit', shortcut: 'Ctrl+Z' },
  { id: 'edit.redo', label: 'Redo', menu: 'Edit', shortcut: 'Ctrl+Y' },
  { id: 'edit.select_all', label: 'Select All', menu: 'Edit' },
  { id: 'measure.distance', label: 'Measure distance', menu: 'Tools' },
  { id: 'page.sheet_numbers', label: 'Sheet numbers and titles…', menu: 'Organize' },
  { id: 'file.save', label: 'Save', menu: 'File' },
  { id: 'view.save', label: 'Save view', menu: 'View' },
];

test('matchCommand: Help\'s classic ids and labels find the new program\'s command', () => {
  assert.equal(matchCommand(PDF_COMMANDS, { id: 'edit.undo' }).id, 'edit.undo', 'its own id');
  assert.equal(matchCommand(PDF_COMMANDS, { id: 'redo', label: 'Redo' }).id, 'edit.redo', 'the classic id redo');
  assert.equal(matchCommand(PDF_COMMANDS, { id: 'select-all' }).id, 'edit.select_all', 'select-all is select_all');
  assert.equal(matchCommand(PDF_COMMANDS, { id: 'sheet-set', label: 'Sheet Numbers and Titles...' }).id, 'page.sheet_numbers', 'a label with dots for its ellipsis');
  assert.equal(matchCommand(PDF_COMMANDS, { id: 'save' }), null, 'an id part two commands share is not guessed');
  assert.equal(matchCommand(PDF_COMMANDS, { id: 'save', label: 'Save' }).id, 'file.save', 'its label decides');
  assert.equal(matchCommand(PDF_COMMANDS, { id: 'cloud-plus', label: 'Cloud+' }), null, 'what the new program has not');
});

test('pickWidget and locate: the button by its name on screen, else its menu on the menu bar', async () => {
  const widgets = [
    { role: 'Button', label: 'Undo', rect: [0, 0, 0, 0] },
    { role: 'Button', label: 'Undo', rect: [40, 8, 64, 32], enabled: false },
    { role: 'Button', label: 'Undo', rect: [100, 8, 124, 32], enabled: true, clickable: true },
    { role: 'Label', label: 'Undo history', rect: [0, 400, 80, 420] },
  ];
  assert.deepEqual(pickWidget(widgets, 'Undo').rect, [100, 8, 124, 32], 'on screen and enabled first');
  assert.equal(pickWidget(widgets, 'Undo history').label, 'Undo history');
  assert.equal(pickWidget([{ label: 'Measure distance (M)', rect: [1, 1, 30, 30] }], 'Measure distance').label, 'Measure distance (M)', 'a name that starts with the label');
  assert.equal(pickWidget([{ label: 'Measure distances list', rect: [1, 1, 30, 30] }], 'Measure dist'), null, 'not part of a word');
  const asked = [];
  const tree = { Edit: [{ role: 'MenuItem', label: 'Edit', rect: [30, 0, 60, 20] }] };
  const find = async (q) => { asked.push(q); return tree[q] || []; };
  const at = await locate({ find, label: 'Select All', menu: 'Edit' });
  assert.deepEqual(at, { rect: [30, 0, 60, 20], how: 'menu', menu: 'Edit' });
  assert.deepEqual(asked, ['Select All', 'Edit']);
  assert.equal(await locate({ find, label: 'Nowhere', menu: '' }), null);
  const vec = await locate({ find: async (q) => (q === 'Object' ? [{ label: 'Object', rect: [5, 0, 50, 20] }] : []), label: 'Group', menu: 'Object › Group' });
  assert.equal(vec.menu, 'Object', 'a menu path points at its first menu');
});

test('cornersOf: a control ui.find describes ([left, top, width, height]) is found where it is on screen', async () => {
  // the menu bar's Edit, 46 pt from the left and 28 pt wide: as given, its "corners" would cross and it would not be on screen
  const edit = { name: 'Edit', role: 'MenuItem', rect: [46, 2, 28, 20], enabled: true };
  assert.equal(pickWidget([edit], 'Edit'), null, 'read as corners, a control right of its own width has no area');
  const c = cornersOf(edit);
  assert.ok(c.rect[2] > c.rect[0] && c.rect[3] > c.rect[1] && c.rect[0] === edit.rect[0] && c.rect[1] === edit.rect[1]);
  const where = await locate({ find: async (q) => (q === 'Edit' ? [cornersOf(edit)] : []), label: 'Undo', menu: 'Edit' });
  assert.equal(where.how, 'menu');
  assert.ok(where.rect[0] >= 46 && where.rect[2] > 46, 'the ring goes on the menu itself');
  assert.equal(cornersOf({ name: 'x', rect: null }).rect, null);
});

test('showText and pageBox: the callout\'s words; points into the host page\'s pixels', () => {
  assert.deepEqual(showText({ label: 'Redo', menu: 'Edit', shortcut: 'Ctrl+Y' }, { how: 'menu', menu: 'Edit' }), { title: 'Redo', text: 'Click Edit, then Redo (or press Ctrl+Y)' });
  assert.deepEqual(showText({ label: 'Sheet numbers and titles…', menu: 'Organize' }, { how: 'button' }), { title: 'Sheet numbers and titles', text: 'In the Organize menu, and here' });
  assert.deepEqual(pageBox({ left: 10, top: 50 }, [100, 8, 124, 32], 1.25), { left: 135, top: 60, width: 30, height: 30 });
  assert.deepEqual(pageBox({ left: 0, top: 0 }, [4, 4, 4, 4], 0), { left: 4, top: 4, width: 2, height: 2 }, 'no scale is 1, a place has some size');
  assert.equal(norm('Sheet Numbers & Titles...'), 'sheet numbers and titles');
});
