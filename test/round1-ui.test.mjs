// (0.113.0 round 1 fixes, what the person sees) The UI checkers' list, held in place by reading the source as the
// family's other source checks do (sketch-curves.test.mjs): the timeline's words and icons for every new step, the
// family's dialog words (Flip Direction, Rotation with Right Hand / Left Hand, Extent Type, the pick box first), the
// theme's shadow on the pattern markers, the sketch's own icon name, a hole's sizes from the data, row tooltips set
// the family's way.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the timeline: every new step has its words and a tl- icon that is drawn; Pattern on Path its own icon', () => {
  const tl = read('src/ui/timeline.js');
  const icons = read('src/ui/icons.js');
  const desc = tl.slice(tl.indexOf('const F113_DESC'), tl.indexOf('};', tl.indexOf('const F113_DESC')));
  for (const [type, words] of [['pipe', 'Pipe'], ['sphere', 'Sphere'], ['torus', 'Torus'], ['rib', 'Rib'], ['web', 'Web'], ['emboss', 'Emboss'], ['thicken', 'Thicken'], ['cpoint', 'Construction point'], ['thread', 'Thread'], ['splitbody', 'Split body']]) {
    assert.match(desc, new RegExp(`\\b${type}: '${words}'`), `${type}'s words`);
  }
  for (const m of tl.matchAll(/Object\.assign\(TL_ICON, \{([^}]*)\}\)/g)) {
    for (const [, type, ic] of m[1].matchAll(/(\w+): '([a-z0-9-]+)'/g)) {
      assert.ok(ic.startsWith('tl-'), `${type}: a timeline icon (${ic})`);
      assert.ok(icons.includes(`'${ic}':`), `${ic} is drawn`);
    }
  }
  assert.match(tl, /f\.kind === 'path' \? 'tl-pattern-path'/, 'Pattern on Path uses its own icon');
  assert.match(tl, /'Pattern on path'/, 'and its own words');
});

test('dialog words: Flip Direction where a direction flips, Rotation (Right Hand / Left Hand), Extent Type; the Hole\'s pick box first', () => {
  const f113 = read('src/commands/f113.js'), shapes = read('src/commands/shapes113.js');
  assert.doesNotMatch(f113, /Flip Pull Direction/);
  assert.doesNotMatch(shapes, /'Flip Side'|'Thickness Options'|'Depth Options'/);
  assert.match(shapes, /d\.check\('flip', 'Flip Direction'/);
  assert.match(shapes, /d\.dropdown\('depth', 'Extent Type'/);
  assert.match(f113, /HANDS = \[\{ value: 'right', label: 'Right Hand' \}, \{ value: 'left', label: 'Left Hand' \}\]/);
  assert.match(f113, /hand`, 'Rotation'/);
  const hole = f113.slice(f113.indexOf('class HolePlusCmd'));
  assert.ok(hole.indexOf("d.selection('points'") < hole.indexOf("d.dropdown('placement'"), 'the pick box before Placement');
  assert.doesNotMatch(f113, /closest\('\.drow'\)/, 'row tooltips on the row itself');
  assert.doesNotMatch(f113, /function own\(/, 'parameters through FeatureCommand.param');
  assert.doesNotMatch(f113, /'13\/32 in'/, 'the hole size from the data');
});

test('looks and names: the pattern markers take the theme\'s shadow; the sketch icon is sketch-autoconstrain; Text\'s notice in its dialog', () => {
  const css = read('src/styles/app.css');
  const mark = css.slice(css.indexOf('.pat-mark {'), css.indexOf('}', css.indexOf('.pat-mark {')));
  assert.match(mark, /box-shadow: var\(--shadow\)/);
  const icons = read('src/ui/icons.js'), sk = read('src/commands/sketch113.js');
  assert.ok(icons.includes("'sketch-autoconstrain':") && !icons.includes("  'autoconstrain':"));
  assert.match(sk, /icon: 'sketch-autoconstrain'/);
  assert.doesNotMatch(sk, /toast\('Click the opposite corner/);
  assert.match(sk, /dlg\.message\('Click the opposite corner away from the first', 'warn'\)/);
  assert.doesNotMatch(sk, /noRepeat: false/);
});
