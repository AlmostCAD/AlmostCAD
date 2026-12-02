// 0.114.0 (round 2 merge): follow-ups found while the round's branches were built, each checked here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const zOf = (css, sel) => {
  const m = new RegExp(`(^|\\n)${sel.replace(/[.#]/g, (c) => `\\${c}`)} \\{[^}]*z-index: (\\d+)`).exec(css);
  assert.ok(m, `${sel} has a z-index`);
  return Number(m[2]);
};

test('menus open over every window, the floating ones included (a configuration\'s row menu, Fab Check\'s in-window menu)', () => {
  const css = read('src/styles/app.css');
  const menu = zOf(css, '.menu');
  assert.ok(menu > zOf(css, '.modal-back'), 'over the windows (modal and floating)');
  assert.ok(menu > zOf(css, '#mm') && menu > zOf(css, '#toolbox'), 'over the marking menu and the Toolbox');
  assert.ok(menu < zOf(css, '#tooltip') && menu < zOf(css, '#toasts'), 'under tooltips and toasts');
  assert.ok(!/\.menu\.[a-z-]+ \{ z-index/.test(css), 'no menu of its own lifted (or lowered) one by one');
  assert.ok(!/style\.zIndex = 100\d/.test(read('src/ui/panels.js')), 'the marking menu\'s overflow list keeps the menus\' z-index');
});

test('Version History (c114v UI check): its colours are the viewport\'s, its words and icons its own, rows that do nothing are not clickable, and the keys reach every action', async () => {
  const cmp = read('src/app/versionCompare.js');
  assert.ok(!/0x[0-9a-f]{6}/i.test(cmp), 'no colour literal in versionCompare.js');
  const vp = read('src/view/viewport.js');
  for (const [k, v] of [['versionAdded', '0x3aa655'], ['versionRemoved', '0xe0533f'], ['versionChanged', '0xe7b416']]) assert.match(vp, new RegExp(`${k}: ${v},`), k);
  assert.match(cmp, /export const ADDED = COLORS\.versionAdded;/);
  assert.match(cmp, /checkRows\(featRows\)\.el/, 'the feature rows pick nothing: no onPick');
  const panel = read('src/shop/panel.js');
  assert.match(panel, /c\.sev !== 'ok' && onPick \? ' finding' : ''/, 'a row is a (clickable) finding only when it picks something');
  const vh = read('src/app/versions.js');
  assert.match(vh, /'Make Milestone…'/, 'Make Milestone asks for a name: …');
  assert.match(vh, /btn\('Promote', 'version-promote'/); assert.match(vh, /btn\('Compare', 'versions-compare'/);
  const { ICONS } = await import('../src/ui/icons.js');
  for (const n of ['version-promote', 'versions-compare']) assert.match(ICONS[n], /^<svg/, n);
  assert.notEqual(ICONS['version-promote'], ICONS.undo); assert.notEqual(ICONS['versions-compare'], ICONS.versions);
  for (const k of ["'ArrowDown', 'ArrowUp', 'Home', 'End'", "e.key === ' '", "e.key === 'Enter' && e.shiftKey", "e.key === ' ' && (e.ctrlKey || e.metaKey)"]) assert.ok(vh.includes(k), k);
  assert.match(vh, /querySelector\(`\.vh-row\[data-n="\$\{this\.focusN\}"\]`\)\?\.focus\(\)/, 'the focus stays on the row worked with');
});

test('a drawing view of mesh bodies says so: meshes only -> the view\'s error; solids and meshes -> the solids drawn and a note', async () => {
  const { ViewEngine, meshOnlyWords, meshLeftOutWords } = await import('../src/drawings/views.js');
  const asked = [];
  const app = {
    doc: { marker: 3 },
    vp: { bodies: new Map([['m1', { id: 'm1', kind: 'mesh' }], ['m2', { id: 'm2', kind: 'mesh' }], ['s1', { id: 's1', kind: 'solid' }]]) },
    kernel: { rebuilt: Promise.resolve(), call: async (name, a) => { asked.push(a.ids); return { center: [0, 0], center3: [0, 0, 0], bbox: [-1, -1, 1, 1], visible: [[-1, -1, 1, -1]], hidden: [], tangent: [], hatch: [], circles: [], bodies: ['s1'], anchors: [] }; } },
  };
  const eng = new ViewEngine(app);
  const sheet = { views: [], dims: [], marks: [] };
  const only = await eng.compute({ bodies: ['m1', 'm2'] }, sheet, { id: 'v1', type: 'base', orient: 'front', at: [5, 5] });
  assert.equal(only.error, 'Mesh bodies are not drawn in views: Convert Mesh makes them solids');
  assert.equal(asked.length, 0, 'the geometry engine is not asked for a view of nothing');
  const mixed = await eng.compute({ bodies: ['m1', 's1'] }, sheet, { id: 'v2', type: 'base', orient: 'front', at: [5, 5] });
  assert.equal(mixed.error, undefined);
  assert.equal(mixed.meshNote, '1 mesh body is left out of this view: Convert Mesh makes it a solid');
  assert.equal(mixed.curves.visible.length, 1);
  assert.equal(meshOnlyWords(1), 'A mesh body is not drawn in views: Convert Mesh makes it a solid');
  assert.equal(meshLeftOutWords(2), '2 mesh bodies are left out of this view: Convert Mesh makes them solids');
  const ws = read('src/drawings/workspace.js');
  assert.match(ws, /else if \(d\?\.meshNote\) model\.notes\.push\(/, 'the note is drawn where the view sits');
  assert.match(ws, /d\?\.stale \|\| orph \|\| d\?\.meshNote \? 'warn'/, 'the view\'s browser row is marked');
});

test('contact sets stop a Component Drag where its part touches another member of its set (the drag\'s offsets asked of the kernel)', async () => {
  const { DragContact } = await import('../src/motion/contactDrag.js');
  // made-up: component K (body k, x 0..1) dragged along X toward body w (x 5..6); both in one contact set
  const asked = [];
  const listeners = {};
  const app = {
    doc: { marker: 4, data: { contactOn: true }, features: [{ id: 'cs', type: 'contactset', comps: [], bodies: ['k', 'w'] }], bodyState: (id) => ({ name: id === 'k' ? 'Key' : 'Wall' }) },
    vp: { bodies: new Map([['k', { mesh: null }], ['w', { mesh: null }]]) },
    contact: { enabled: true },
    pendingPositions: () => new Map(),
    dragBodiesOf: (c) => (c === 'K' ? ['k'] : []),
    compById: () => null,
    kernel: { call: async (name, a) => { asked.push(a); const dx = a.offsets?.k?.[0] || 0; const ov = Math.max(0, Math.min(1 + dx, 6) - Math.max(dx, 5)); return { hits: ov > 1e-9 ? [{ a: 'k', b: 'w', volume: ov }] : [] }; } },
    emit: (e, v) => { listeners[e] = v; },
    toastContact: (m) => { listeners.toast = m; },
    shown: null,
    showPendingPositions(x) { this.shown = x; },
  };
  app.cdrag = null;
  const g = new DragContact(app);
  assert.equal(g.guards('K'), true);
  app.contact.enabled = false; assert.equal(g.guards('K'), false, 'contact sets off: a free drag'); app.contact.enabled = true;
  const cd = { comp: 'K', prev: [0, 0, 0], d: [0, 0, 0], contact: true };
  app.cdrag = cd;
  g.begin(cd);
  g.request(cd, [2, 0, 0]);
  g.request(cd, [10, 0, 0]); // merged: the newest wins
  await g.busy;
  assert.ok(Math.abs(cd.d[0] - 4) < 0.01, `stopped touching the wall at x 4 (${cd.d[0]})`);
  assert.equal(app.shown.comp, 'K'); assert.ok(Math.abs(app.shown.d[0] - 4) < 0.01);
  assert.match(listeners.toast, /Stopped at contact: Key touches Wall/);
  assert.ok(asked.every((a) => a.sets.length === 1 && a.offsets.k), 'the kernel is asked with the drag as offsets');
  const src = read('src/app/compDrag.js');
  assert.match(src, /if \(this\.dragContact\?\.guards\(c\)\) \{ this\.cdrag\.contact = true; this\.dragContact\.begin\(this\.cdrag\); \}/);
  assert.match(src, /if \(cd\.contact\) \{ this\.dragContact\.request\(cd, d\); return; \}/);
  assert.match(src, /if \(cd\?\.contact && this\.dragContact\?\.busy\) return this\.dragContact\.busy\.then\(\(\) => this\.finishCompDrag\(cd\)\);/);
  assert.match(read('src/app/asm114.js'), /app\.dragContact = new DragContact\(app\);/);
});
