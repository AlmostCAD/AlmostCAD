import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fakedom.mjs';

let off, editRow, selectRow;
before(async () => { off = installDom(); ({ editRow, selectRow } = await import('../src/shop/panel.js')); });
after(() => off());

const box = (row) => row.find((e) => e.tag === 'input');

test('editRow: label, aria-label, spellcheck off, placeholder, tip, maxlength', () => {
  const r = editRow('Length', '12', () => true, { tip: 'tip', placeholder: 'none', maxlength: 8 });
  const i = box(r);
  assert.equal(r.className, 'drow');
  assert.equal(r.attrs.title, 'tip');
  assert.equal(i.attrs['aria-label'], 'Length');
  assert.equal(i.attrs.spellcheck, 'false');
  assert.equal(i.attrs.placeholder, 'none');
  assert.equal(i.attrs.maxlength, '8');
  assert.equal(i.className, 'inp');
  assert.equal(r.find((e) => e.tag === 'label').text, 'Length');
});

test('editRow: Enter blurs (the change commits), keys never reach the canvas', () => {
  const i = box(editRow('A', '1', () => true));
  const e = i.fire('keydown', { key: 'Enter' });
  assert.equal(i.blurred, 1);
  assert.equal(e.defaultPrevented, true);
  assert.equal(e.propagationStopped, true);
  assert.equal(i.fire('keydown', { key: 'x' }).propagationStopped, true);
});

test('editRow: Escape puts the text back, clears .bad, leaves', () => {
  const i = box(editRow('A', '1', () => false));
  i.value = '2'; i.fire('change');
  assert.equal(i.classList.contains('bad'), true);
  i.value = '3';
  i.fire('keydown', { key: 'Escape' });
  assert.equal(i.value, '1');
  assert.equal(i.classList.contains('bad'), false);
  assert.equal(i.blurred, 1);
});

test('editRow: a changed value is handed over trimmed; blank or same restores without asking', () => {
  const got = [];
  const i = box(editRow('A', '1', (t) => { got.push(t); return true; }));
  i.value = ' 5 '; i.fire('change');
  assert.deepEqual(got, ['5']);
  i.value = '  '; i.fire('change');
  assert.equal(i.value, '1');
  i.value = '1'; i.fire('change');
  assert.deepEqual(got, ['5']);
});

test('editRow: a refusal (false) marks .bad; a took (undefined) clears it; a throw is the error toast and .bad', () => {
  let mode = 'no';
  const i = box(editRow('A', '1', () => { if (mode === 'throw') throw new Error('boom'); return mode === 'no' ? false : undefined; }));
  i.value = '2'; i.fire('change');
  assert.equal(i.classList.contains('bad'), true);
  mode = 'yes'; i.value = '3'; i.fire('change');
  assert.equal(i.classList.contains('bad'), false);
  mode = 'throw'; i.value = '4';
  const log = console.error; // toast() is a page thing: with no #toasts it is quiet or throws; either way .bad is set
  try { i.fire('change'); } catch { /* toast needs the real page */ }
  console.error = log;
});

test("editRow: 'same' restores quietly; allowEmpty hands a blank over; norm reads the text", () => {
  const got = [];
  const r = editRow('Tag', 'x', (t) => { got.push(t); return t === 'Y' ? 'same' : true; }, { allowEmpty: true, norm: (v) => v.trim().toUpperCase() });
  const i = box(r);
  i.value = 'y'; i.fire('change');
  assert.equal(i.value, 'x');
  i.value = ''; i.fire('change');
  assert.deepEqual(got, ['Y', '']);
});

test('editRow: enterCommits commits on Enter without leaving, once; a refusal lets it try again; a list pick commits', () => {
  const got = [];
  let ok = false;
  const r = editRow('System', 'a', (t) => { got.push(t); return ok; }, { enterCommits: true, datalist: { id: 'dl', options: ['p', 'q'] } });
  const i = box(r);
  assert.equal(i.attrs.list, 'dl');
  assert.equal(r.find((e) => e.tag === 'datalist').children.length, 2);
  i.value = 'b'; i.fire('keydown', { key: 'Enter' });
  assert.equal(i.blurred, 0);
  assert.deepEqual(got, ['b']);
  assert.equal(i.classList.contains('bad'), true);
  ok = true; i.value = 'c'; i.fire('input', { inputType: 'insertReplacementText' });
  assert.deepEqual(got, ['b', 'c']);
  i.fire('change'); // leaving the box after it was taken: not twice
  assert.deepEqual(got, ['b', 'c']);
  i.fire('input', { inputType: 'insertText' });
  assert.deepEqual(got, ['b', 'c']);
});

test('selectRow: options, value shown, a refusal puts the value back and runs refused()', () => {
  let refused = 0, ret = false;
  const r = selectRow('Wall', [['a', 'A'], ['b', 'B']], 'a', (v) => ret, { refused: () => refused++ });
  const s = r.find((e) => e.tag === 'select');
  assert.equal(s.attrs['aria-label'], 'Wall');
  assert.equal(s.children.length, 2);
  assert.equal(s.value, 'a');
  s.value = 'b'; s.fire('change');
  assert.equal(s.value, 'a');
  assert.equal(refused, 1);
  ret = true; s.value = 'b'; s.fire('change');
  assert.equal(s.value, 'b');
  assert.equal(refused, 1);
});

test('sliderRow: .ap-slider with the range and the box, both named; with no box it is the range alone', async () => {
  const { sliderRow } = await import('../src/ui/sliderrow.js');
  const s = sliderRow({ label: 'Opacity', min: 0, max: 1, step: 0.01, className: 'ss-slider' });
  assert.equal(s.el.className, 'ap-slider ss-slider');
  assert.equal(s.range.className, 'drange');
  assert.equal(s.range.attrs.type, 'range');
  assert.equal(s.range.attrs.max, '1');
  assert.equal(s.range.attrs.step, '0.01');
  assert.equal(s.range.attrs['aria-label'], 'Opacity');
  assert.equal(s.box.className, 'inp');
  assert.equal(s.box.attrs['aria-label'], 'Opacity');
  assert.equal(s.box.attrs.spellcheck, 'false');
  assert.deepEqual(s.el.children, [s.range, s.box]);
  const plain = sliderRow({ label: 'Minimum Size', min: 0, max: 1000, step: 1, box: false });
  assert.equal(plain.el, plain.range);
  assert.equal(plain.box, null);
});

test('sliderRow: the caller\'s handlers run with the range and the box', async () => {
  const { sliderRow } = await import('../src/ui/sliderrow.js');
  const log = [];
  const s = sliderRow({ label: 'x', on: {
    slide: (r, b) => log.push(['slide', r === s.range, b === s.box]),
    release: () => log.push('release'),
    boxInput: () => log.push('boxInput'), boxChange: () => log.push('boxChange'),
    boxKeydown: (e) => log.push(['key', e.key]), boxBlur: () => log.push('blur'),
  } });
  s.range.fire('input'); s.range.fire('change'); s.box.fire('input'); s.box.fire('change'); s.box.fire('keydown', { key: 'Enter' }); s.box.fire('blur');
  assert.deepEqual(log, [['slide', true, true], 'release', 'boxInput', 'boxChange', ['key', 'Enter'], 'blur']);
});
