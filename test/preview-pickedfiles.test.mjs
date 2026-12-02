// The files a person opens inside a new program's page (its own File › Open, a drop): src/preview/pickedfiles.js hands each one
// to the host once, whether the input is on the page, is clicked off the page, or the file is dropped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { watchPickedFiles } from '../src/preview/pickedfiles.js';

class FakeInput extends EventTarget {
  constructor(type) { super(); this.type = type; this.files = []; this.clicked = 0; }
  click() { this.clicked++; }
}

function fakeWindow() {
  const w = new EventTarget();
  w.HTMLInputElement = FakeInput;
  return w;
}

test('a picked or dropped file reaches the host once', () => {
  const w = fakeWindow();
  const got = [];
  watchPickedFiles(w, (f) => got.push(f.name));
  watchPickedFiles(w, (f) => got.push(`again ${f.name}`)); // a second watch of the same window adds nothing
  // an input the program clicks without putting it on the page
  const off = new FakeInput('file');
  off.click();
  assert.equal(off.clicked, 1, 'the program\'s click still happens');
  off.files = [{ name: 'Plan.pdf' }];
  off.dispatchEvent(new Event('change'));
  // an input on the page: its change reaches the window
  const on = { type: 'file', files: [{ name: 'Detail.pdf' }] };
  const change = new Event('change');
  Object.defineProperty(change, 'target', { value: on });
  w.dispatchEvent(change);
  // a drop
  const drop = new Event('drop');
  const same = { name: 'Sheet.pdf' };
  drop.dataTransfer = { files: [same, same] };
  w.dispatchEvent(drop);
  // a text input is not a file pick
  const text = new FakeInput('text');
  text.click();
  text.dispatchEvent(new Event('change'));
  assert.deepEqual(got, ['Plan.pdf', 'Detail.pdf', 'Sheet.pdf']);
});
