// The real Help knowledge base (help/, 0.34.0): every link goes somewhere, every command an article names is one a
// program has, no two documents share an id, every program's commands have a page, the search finds the shop's words,
// and no job's data is in it. Plus the hub's pure rules for docking Help (electron/helpdock.cjs) and a walkthrough's
// "done when" (src/help/ui/app.js stepDone).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readSources } from '../tools/build-help.mjs';
import { assemble } from '../src/help/kb.js';
import { buildIndex, search } from '../src/help/search.js';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const helpdock = require('../electron/helpdock.cjs');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = readSources();
const kb = assemble(src);
const ix = buildIndex(kb.docs, { synonyms: kb.synonyms });

test('the knowledge base has no broken links, unknown commands or twin ids', () => {
  assert.deepEqual(kb.problems, []);
});

test('every command of AlmostCAD, AlmostTakeoff, AlmostPDF and AlmostVector has a page; most are written, not made from a tooltip', () => {
  for (const [program, rows] of Object.entries(src.commands)) {
    const pages = new Set(kb.docs.filter((d) => d.kind === 'command').flatMap((d) => (d.cmds || []).filter((c) => c.program === program).map((c) => c.id)));
    for (const r of rows) assert.ok(pages.has(r.id), `${program}:${r.id} has no page`);
  }
  const generated = kb.docs.filter((d) => d.generated).length;
  const commands = kb.docs.filter((d) => d.kind === 'command').length;
  assert.ok(generated / commands < 0.1, `${generated} of ${commands} command pages are only a tooltip`);
});

test('every program has its getting-started page, guides and walkthroughs; the glossary and What\'s New are in', () => {
  const ids = new Set(kb.docs.map((d) => d.id));
  for (const id of ['suite-getting-started', 'cad-getting-started', 'tk-getting-started', 'pdf-getting-started', 'vec-getting-started', 'cam-getting-started']) assert.ok(ids.has(id), id);
  for (const p of ['suite', 'jdcad', 'takeoff', 'jdpdf', 'jdvector', 'jductcam']) assert.ok(kb.docs.some((d) => d.program === p && d.kind === 'guide'), `${p} has a guide`);
  assert.ok(kb.docs.filter((d) => d.kind === 'walkthrough').length >= 3);
  assert.ok(kb.docs.filter((d) => d.kind === 'term').length >= 100);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(ids.has(`whatsnew-${pkg.version.replace(/\./g, '-')}`), `What's New has ${pkg.version}`);
});

test('a walkthrough step that shows a button or ticks itself off names a real command and a known check', () => {
  for (const w of src.walkthroughs) {
    for (const s of w.steps) {
      if (!s.done) continue;
      const keys = Object.keys(s.done);
      assert.ok(keys.length === 1 && ['cmd', 'ws', 'mode', 'program'].includes(keys[0]), `${w.id}: done ${JSON.stringify(s.done)}`);
      if (s.done.cmd) assert.ok((src.commands[s.program || w.program] || []).some((c) => c.id === s.done.cmd), `${w.id}: done.cmd ${s.done.cmd}`);
    }
  }
});

test('the search finds what a person in the shop types', () => {
  const top = (q, opts) => search(ix, q, opts).results.slice(0, 5).map((r) => r.doc.title);
  assert.ok(top('flat patern', { program: 'jdcad' }).some((t) => /^Flat patterns?$/i.test(t)));
  assert.ok(top('square to round', { program: 'jdcad' }).includes('Square to Round'));
  assert.ok(top('revision cloud', { program: 'jdpdf' }).includes('Cloud'));
  assert.ok(top('restart and update').some((t) => /update/i.test(t)));
  assert.equal(search(ix, 'flnage').didYouMean, 'flange');
});

// (no job data in the Help: test/no-job-data.test.mjs checks the whole repo, the Help with it)

test('helpdock: the panel beside the program, the Help Center as its own tab', () => {
  const area = { x: 0, y: 34, width: 1600, height: 866 };
  const off = helpdock.helpLayout(area, 'off', 'jdcad');
  assert.deepEqual(off.program, area);
  assert.equal(off.help, null);
  const panel = helpdock.helpLayout(area, 'panel', 'jdcad');
  assert.equal(panel.program.width + panel.help.width, 1600);
  assert.equal(panel.help.x, panel.program.width);
  assert.equal(panel.help.width, helpdock.PANEL_W);
  // a narrow window: the program keeps its minimum, Help never under its own
  const narrow = helpdock.helpLayout({ ...area, width: 800 }, 'panel', 'jdcad');
  assert.equal(narrow.program.width, 800 - helpdock.MIN_W >= helpdock.MIN_PROGRAM_W ? 800 - narrow.help.width : narrow.program.width);
  assert.ok(narrow.help.width >= helpdock.MIN_W && narrow.program.width >= 480 - 1);
  const center = helpdock.helpLayout(area, 'center', 'help');
  assert.deepEqual(center.help, area);
  assert.equal(center.showHelp, true);
  assert.equal(helpdock.helpLayout(area, 'center', 'jdcad').showHelp, false);
  assert.deepEqual(helpdock.tabOrder(['jdcad'], 'center'), ['jdcad', 'help']);
  assert.deepEqual(helpdock.tabOrder(['jdcad'], 'panel'), ['jdcad']);
});

test('helpdock: what pages send is checked', () => {
  const c = helpdock.cleanContext({ area: 'DESIGN', hover: { id: 'extrude', label: 'Extrude' }, recent: [{ id: 'sk.rect', t: 5 }, { id: 'bad id!', t: 1 }, null], now: 9 });
  assert.deepEqual(c.hover, { id: 'extrude', label: 'Extrude' });
  assert.deepEqual(c.recent, [{ id: 'sk.rect', t: 5 }]);
  assert.equal(helpdock.cleanContext({ hover: { id: '<script>' } }).hover, null);
  assert.deepEqual(helpdock.cleanOpen({ mode: 'center', topic: 'cad-extrude', list: 'nope' }), { mode: 'center', topic: 'cad-extrude', list: '', query: '' });
  assert.equal(helpdock.cleanOpen({ topic: '../x' }).topic, '');
  assert.deepEqual(helpdock.cleanShowReply({ ok: false, reason: 'not on screen' }), { ok: false, reason: 'not on screen' });
  assert.deepEqual(helpdock.cleanShowReply({ ok: true, extra: 1 }), { ok: true });
});

test('a walkthrough step ticks itself off: a command run since the step began, a workspace, a mode, a program', async () => {
  const { stepDone } = await import('../src/help/walk.js');
  const c = { active: 'jdcad', ws: 'DESIGN', mode: 'sketch', recent: [{ id: 'extrude', t: 100 }] };
  assert.equal(stepDone({ cmd: 'extrude' }, c, 50), true);
  assert.equal(stepDone({ cmd: 'extrude' }, c, 150), false); // run before the step began
  assert.equal(stepDone({ ws: 'design' }, c), true);
  assert.equal(stepDone({ mode: 'sketch' }, c), true);
  assert.equal(stepDone({ mode: 'model' }, c), false);
  assert.equal(stepDone({ program: 'jdcad' }, c), true);
  assert.equal(stepDone(null, c), false);
  assert.equal(stepDone({ cmd: 'x' }, null), false);
});
