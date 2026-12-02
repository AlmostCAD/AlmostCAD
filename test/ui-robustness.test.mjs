// The 0.112 code review's UI findings, each driven as the page would drive it with small stand-ins for the window and
// the document (no browser): a lost press (pointercancel, the window losing focus) ends every drag, pan and box; a
// failure nobody waited for is said in a toast; a failed face read is asked again; a menu or the Toolbox closed at once
// leaves no listener behind; a failed sheet read leaves a newer one alone.
import test from 'node:test';
import assert from 'node:assert/strict';

// ── stand-ins ──
class FakeEl extends EventTarget {
  constructor(tag = 'div') { super(); this.tag = tag; this.children = []; this.style = {}; this.dataset = {}; this.attrs = {}; this.parent = null; this.className = ''; this.removed = 0; this.textContent = ''; this.value = ''; }
  get classList() { const el = this; const set = () => new Set(el.className.split(/\s+/).filter(Boolean)); return { add: (c) => { const s = set(); s.add(c); el.className = [...s].join(' '); }, remove: (c) => { const s = set(); s.delete(c); el.className = [...s].join(' '); }, contains: (c) => set().has(c), toggle: (c, on) => { const s = set(); (on ?? !s.has(c)) ? s.add(c) : s.delete(c); el.className = [...s].join(' '); } }; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  append(...c) { for (const x of c) { if (x instanceof FakeEl) x.parent = this; this.children.push(x); } }
  insertBefore(x) { this.append(x); }
  remove() { this.removed++; if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  contains(x) { for (let n = x; n; n = n.parent) if (n === this) return true; return false; }
  querySelectorAll() { return []; }
  querySelector() { return null; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 }; }
  setPointerCapture() {}
  focus() {}
  select() {}
  set innerHTML(v) { this._html = v; }
  get isConnected() { return !!this.parent; }
}
class FakeDoc extends EventTarget {
  constructor() { super(); this.body = new FakeEl('body'); this.added = []; }
  createElement(t) { return new FakeEl(t); }
  createTextNode(t) { return String(t); }
  addEventListener(t, f, o) { this.added.push(t); super.addEventListener(t, f, o); }
  removeEventListener(t, f, o) { const i = this.added.indexOf(t); if (i >= 0) this.added.splice(i, 1); super.removeEventListener(t, f, o); }
  querySelectorAll() { return []; }
}
globalThis.window = new EventTarget();
Object.assign(globalThis.window, { innerWidth: 1600, innerHeight: 900 });
globalThis.document = new FakeDoc();
globalThis.Node = FakeEl;
const ev = (type, props = {}) => {
  const e = new Event(type);
  for (const [k, v] of Object.entries(props)) Object.defineProperty(e, k, { value: v, configurable: true });
  return e;
};
const tick = () => new Promise((r) => setTimeout(r, 0));

const { followPointer } = await import('../src/ui/pointerdrag.js');
const { faultText, faultToaster, installFaultToasts } = await import('../src/app/faults.js');
const { cachedAsk } = await import('../src/core/selectMath.js');
const { TimelinePanel } = await import('../src/ui/timeline.js');
const { SketchEditor } = await import('../src/sketch/editor.js');
const { DrawingWorkspace } = await import('../src/drawings/workspace.js');
const { showMenu, closeMenus } = await import('../src/ui/dom.js');
const { Toolbox } = await import('../src/ui/panels.js');
const { SheetUnder } = await import('../src/sheet/under.js');

test('followPointer: up ends it once; a pointercancel or a lost window focus ends it too; a failing end is said', async () => {
  const w = new EventTarget();
  const seen = [];
  followPointer({ move: () => seen.push('move'), up: () => seen.push('up'), cancel: () => seen.push('cancel') }, w);
  w.dispatchEvent(ev('pointermove'));
  w.dispatchEvent(ev('blur'));
  w.dispatchEvent(ev('pointermove'));
  w.dispatchEvent(ev('pointerup'));
  assert.deepEqual(seen, ['move', 'cancel'], 'after the window lost focus nothing more is followed');
  const errs = [];
  followPointer({ up: async () => { throw new Error('reorder failed'); }, onError: (e) => errs.push(e.message) }, w);
  w.dispatchEvent(ev('pointerup'));
  await tick();
  assert.deepEqual(errs, ['reorder failed']);
});

test('the timeline: a lost press puts the marker back and drops nothing; a failed drop is said and the row drawn again', async () => {
  const renders = [];
  const marks = [];
  const tl = Object.create(TimelinePanel.prototype);
  Object.assign(tl, { track: new FakeEl(), render: () => renders.push('render'), setMarker: async (n) => { marks.push(n); }, app: { doc: { marker: 3, featureIndex: () => 5 }, reorderFeature: async () => { throw new Error('a step uses it'); } } });
  tl.dragMarker(ev('pointerdown', { currentTarget: new FakeEl(), preventDefault() {} }));
  window.dispatchEvent(ev('blur'));
  window.dispatchEvent(ev('pointerup'));
  assert.deepEqual(marks, [], 'no roll from a lost press');
  assert.deepEqual(renders, ['render'], 'the row drawn as it was');
  // a feature dragged, then the window loses focus mid-drag: not left "dragging"
  const el = new FakeEl();
  tl.dragItem(ev('pointerdown', { clientX: 0 }), { id: 'f1' }, el);
  window.dispatchEvent(ev('pointermove', { clientX: 50 }));
  assert.ok(el.classList.contains('dragging'));
  window.dispatchEvent(ev('pointercancel'));
  assert.ok(!el.classList.contains('dragging'), 'the drag ends');
  // a drop that fails: said (a toast) and the row drawn again
  const toasts = [];
  const origErr = console.error; console.error = () => {};
  try {
    const el2 = new FakeEl();
    tl.dragItem(ev('pointerdown', { clientX: 0 }), { id: 'f1' }, el2);
    window.dispatchEvent(ev('pointermove', { clientX: 150 }));
    renders.length = 0;
    window.dispatchEvent(ev('pointerup', { clientX: 150 }));
    await tick(); await tick();
    assert.ok(renders.length >= 1, 'drawn again after the failed reorder');
    toasts.push(...[...document.body.children].filter((c) => c.attrs.id === 'toasts').flatMap((t) => t.children.map((x) => x.children.join(''))));
  } finally { console.error = origErr; }
  assert.ok(toasts.some((t) => /a step uses it/.test(t)), `said in a toast (${toasts})`);
});

test('a sketch dimension\'s label: a lost press is never a click afterwards', () => {
  const picked = [];
  const ed = Object.create(SketchEditor.prototype);
  Object.assign(ed, { vp: { dom: new FakeEl(), requestRender() {} }, toUV: () => [0, 0], renderLabels() {}, selectKey: (k) => picked.push(k) });
  ed.startLabelDrag(ev('pointerdown', { clientX: 0, clientY: 0 }), { id: 'd1' }, new FakeEl());
  window.dispatchEvent(ev('blur'));
  window.dispatchEvent(ev('pointerup', { clientX: 0, clientY: 0 }));
  assert.deepEqual(picked, [], 'the later pointerup is not the label\'s click');
  // dragged, then lost: kept where it got to, as a change
  ed.startLabelDrag(ev('pointerdown', { clientX: 0, clientY: 0 }), { id: 'd2' }, new FakeEl());
  window.dispatchEvent(ev('pointermove', { clientX: 30, clientY: 0 }));
  window.dispatchEvent(ev('pointercancel'));
  assert.equal(ed.changed, true);
});

test('a drawing sheet: a middle-drag pan stops when the window loses focus; a drag ends, a box and a held right-click go', () => {
  const ws = Object.create(DrawingWorkspace.prototype);
  Object.assign(ws, { wrap: new FakeEl(), active: true, pan: [0, 0], zoom: 1, app: { prefs: {} }, renderOverlay() {}, applyTransform() {}, tool: { move() {} } });
  ws.bindEvents();
  const w = ws.wrap;
  w.dispatchEvent(ev('pointerdown', { button: 1, clientX: 10, clientY: 10, pointerId: 1 }));
  assert.ok(w.classList.contains('panning'));
  window.dispatchEvent(ev('blur'));
  assert.ok(!w.classList.contains('panning'), 'the pan stops');
  w.dispatchEvent(ev('pointermove', { clientX: 90, clientY: 60 }));
  assert.deepEqual(ws.pan, [0, 0], 'the sheet no longer follows the pointer');
  let ended = 0;
  ws.dragEnd = () => { ended++; ws.drag = null; };
  Object.assign(ws, { drag: { moved: true }, box: { q0: [0, 0] }, _rdown: { x: 1 } });
  w.dispatchEvent(ev('pointercancel'));
  assert.deepEqual([ended, ws.box, ws._rdown], [1, null, null]);
});

test('an unhandled failure is said in a toast, once for one fault; a cancel is no fault', () => {
  assert.equal(faultText(new Error('The file is locked')), 'The file is locked');
  assert.equal(faultText(Object.assign(new Error('x'), { name: 'AbortError' })), null);
  assert.match(faultText(new Error('')), /stopped part way/);
  let t = 0;
  const said = [];
  const say = faultToaster((m, kind) => said.push([m, kind]), { now: () => t });
  say(new Error('Paste failed')); say(new Error('Paste failed'));
  t = 5000; say(new Error('Paste failed'));
  assert.deepEqual(said, [['Paste failed', 'error'], ['Paste failed', 'error']]);
  const win = new EventTarget();
  const got = [];
  installFaultToasts(win, (m) => got.push(m));
  win.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('Save failed: disk full') }));
  assert.deepEqual(got, ['Save failed: disk full']);
});

test('cachedAsk: a failed ask is forgotten (asked again next time); a good one is kept', async () => {
  const cache = new Map();
  let n = 0;
  const ask = () => { n++; return n === 1 ? Promise.reject(new Error('engine hiccup')) : Promise.resolve(['faces']); };
  await assert.rejects(cachedAsk(cache, 'b1', ask), /hiccup/);
  await tick();
  assert.deepEqual(await cachedAsk(cache, 'b1', ask), ['faces']);
  assert.deepEqual(await cachedAsk(cache, 'b1', ask), ['faces']);
  assert.equal(n, 2);
});

test('a menu or the Toolbox closed before its listeners went on leaves none behind (Escape stays the page\'s)', async () => {
  const doc = globalThis.document;
  doc.added.length = 0;
  showMenu([{ label: 'One', action() {} }], { x: 0, y: 0 });
  closeMenus();
  await tick(); await tick();
  assert.deepEqual(doc.added, [], 'no pointerdown / keydown listener added after the menu closed');
  showMenu([{ label: 'Two', action() {} }], { x: 0, y: 0 });
  await tick(); await tick();
  assert.deepEqual(doc.added.sort(), ['keydown', 'pointerdown'], 'an open menu listens');
  closeMenus();
  assert.deepEqual(doc.added, []);
  const app = { on() {}, workspace: 'design', mode: 'model', cmds: new Map(), workspaces: {}, searchExtras: [] };
  const tb = new Toolbox(app);
  tb.open({ x: 0, y: 0 });
  tb.close();
  await tick(); await tick();
  assert.deepEqual(doc.added, [], 'the Toolbox closed at once: no listener added later');
  tb.open({ x: 0, y: 0 });
  await tick(); await tick();
  assert.deepEqual(doc.added, ['pointerdown']);
  tb.close();
  assert.deepEqual(doc.added, []);
});

test('the sheet\'s snap lines: a failed read leaves a newer read alone and is not read again on every ask', async () => {
  const under = Object.create(SheetUnder.prototype);
  const reads = [];
  under.readLines = (bytes) => new Promise((res, rej) => reads.push({ res, rej, bytes }));
  under.bytes = { key: 'a1', bytes: new Uint8Array(1) };
  under.snap = null;
  const rec = (x) => ({ asset: 'a1', originPt: [x, 0], ptPerFt: 10, rotationDeg: 0 });
  const origErr = console.error; console.error = () => {};
  try {
    assert.equal(under.snapIndex(rec(0)), null);
    assert.equal(under.snapIndex(rec(5)), null, 'the sheet moved: a newer read');
    reads[0].rej(new Error('bad page'));
    await tick();
    assert.ok(under.snap?.pending, 'the newer read is still awaited');
    reads[1].res([[0, 0, 10, 0, 0]]);
    await tick();
    assert.ok(under.snapIndex(rec(5)), 'and lands');
    // a read that fails for the sheet as it is: not read again on every ask
    assert.equal(under.snapIndex(rec(9)), null);
    reads[2].rej(new Error('bad page'));
    await tick();
    assert.equal(under.snapIndex(rec(9)), null);
    assert.equal(under.snapIndex(rec(9)), null);
    assert.equal(reads.length, 3);
  } finally { console.error = origErr; }
});
