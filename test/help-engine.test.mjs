// The Help knowledge base's engine (0.34.0): the articles' Markdown and the search.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArticle, inline, splitFront, referencesOf } from '../src/help/markdown.js';
import { buildIndex, search, words, stem, terms, editDistance, snippet } from '../src/help/search.js';

const ART = `---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.disconnect]
keywords: [unhook, detach]
related: [takeoff-flex-back]
order: 5
---
# Disconnect

Parts what is picked from what it is connected to: **nothing is deleted** and nothing moves ({{key:D}}).

## Where it is
{{ui:MODIFY > EDIT}}, the right-click list and PROPERTIES.

- A duct line lets go at both ends
- A box lets go of its ducts
  and stays where it is

> Tip: drag the end onto the right duct after.

{{show:takeoff.disconnect|Show me the button}}

| Picked | What lets go |
| --- | --- |
| A line | both ends |

See [Flex Back](help:takeoff-flex-back) and [Copy](cmd:takeoff.copy).
`;

test('help markdown: front matter, title from the first heading, blocks and inline marks', () => {
  const a = parseArticle(ART, { fileId: 'takeoff-disconnect' });
  assert.equal(a.id, 'takeoff-disconnect');
  assert.equal(a.title, 'Disconnect');
  assert.equal(a.program, 'jdcad');
  assert.equal(a.area, 'TAKEOFF');
  assert.deepEqual(a.keywords, ['unhook', 'detach']);
  assert.equal(a.order, 5);
  assert.match(a.summary, /^Parts what is picked/);
  const kinds = a.blocks.map((b) => b.t);
  assert.deepEqual(kinds, ['p', 'h2', 'p', 'ul', 'note', 'show', 'table', 'p']);
  assert.equal(a.blocks[3].items.length, 2, 'a wrapped line belongs to its item');
  assert.match(a.blocks[3].items[1].map((n) => n.v).join(''), /and stays where it is/);
  assert.equal(a.blocks[4].kind, 'tip');
  assert.deepEqual(a.blocks[5], { t: 'show', target: 'takeoff.disconnect', label: 'Show me the button' });
  const p = a.blocks[0].inl;
  assert.ok(p.some((n) => n.t === 'b' && n.v === 'nothing is deleted'));
  assert.ok(p.some((n) => n.t === 'key' && n.v === 'D'));
  assert.match(a.text.heads, /Where it is/);
  assert.match(a.text.body, /both ends/);
  const refs = referencesOf(a);
  assert.deepEqual(refs.help.sort(), ['takeoff-flex-back']);
  assert.deepEqual(refs.commands.sort(), ['takeoff.copy', 'takeoff.disconnect']);
  assert.deepEqual(refs.shows, ['takeoff.disconnect']);
});

test('help markdown: what is not an article is refused in words', () => {
  assert.throws(() => parseArticle('no heading, no id', {}), /no title|without an id/);
  assert.throws(() => parseArticle('---\nprogram: nosuchprogram\n---\n# X', { fileId: 'x' }), /program/);
  assert.throws(() => parseArticle('---\nid: Bad Id\n---\n# X'), /lower case/);
  assert.deepEqual(splitFront('# Just text').meta, {});
  assert.deepEqual(inline('a {{show:x.y}} b').map((n) => n.t), ['text', 'show', 'text']);
});

test('help search: words fold the shop marks and stems take plurals and -ing off', () => {
  assert.deepEqual(words('16 x 12 Ø8 S&D'), ['16x12', 'round', '8', 's', 'and', 'd']);
  assert.equal(stem('fittings'), 'fitting');
  assert.equal(stem('nesting'), 'nest');
  assert.equal(stem('copies'), 'copy');
  assert.equal(stem('boxes'), 'box');
  assert.deepEqual(terms('How do I connect the branches?'), ['connect', 'branch']);
  assert.equal(editDistance('flexx', 'flex'), 1);
  assert.equal(editDistance('trasnition', 'transition'), 1, 'two letters swapped are one mistake');
  assert.ok(editDistance('elbow', 'damper', 2) > 2);
});

const DOCS = [
  { id: 'disconnect', title: 'Disconnect', program: 'jdcad', area: 'TAKEOFF', kind: 'command', keywords: ['unhook'], heads: '', body: 'Parts what is picked from what it is connected to. A diffuser loses its flex.' },
  { id: 'flexback', title: 'Flex Back', program: 'jdcad', area: 'TAKEOFF', kind: 'command', heads: '', body: 'Put a deleted flex back on its runout.' },
  { id: 'transitions', title: 'Transitions', program: 'jdcad', area: 'DUCT', kind: 'guide', heads: 'Rectangular to round', body: 'A rectangular to round transition joins a square duct to a round one.' },
  { id: 'nest', title: 'Nesting a job', program: 'jductcam', kind: 'guide', heads: '', body: 'AlmostCAM nests the blanks on the sheets of your plasma table.' },
  { id: 'update', title: 'An update does not show', program: 'suite', kind: 'troubleshoot', heads: 'Check for Updates', body: 'Help > Check for Updates looks at once; the program checks every four hours.' },
  { id: 'pdfmark', title: 'Markups', program: 'jdpdf', kind: 'guide', heads: '', body: 'Draw clouds, text and arrows on a sheet. Disconnect is not a markup.' },
];
const SYN = [['square to round', 'rectangular to round', 'transition'], ['nest', 'nesting', 'layout on the sheet']];

test('help search: ranks by where the words are, takes the word being typed and forgives a typo', () => {
  const ix = buildIndex(DOCS, { synonyms: SYN });
  assert.equal(search(ix, 'disconnect').results[0].id, 'disconnect', 'a title beats a passing mention');
  assert.equal(search(ix, 'unhook').results[0].id, 'disconnect', 'keywords count');
  assert.equal(search(ix, 'flex ba').results[0].id, 'flexback', 'the last word as the start of one');
  assert.equal(search(ix, 'trasnitions').results[0].id, 'transitions', 'a typo');
  assert.equal(search(ix, 'updates not showing').results[0].id, 'update');
  assert.equal(search(ix, 'the and of').results.length, 0, 'little words alone find nothing');
});

test('help search: the shop words bring in their other names; the program you are in comes a little first', () => {
  const ix = buildIndex(DOCS, { synonyms: SYN });
  assert.equal(search(ix, 'square to round').results[0].id, 'transitions');
  const r = search(ix, 'disconnect', { program: 'jdpdf' }).results.map((x) => x.id);
  assert.equal(r[0], 'disconnect', 'a title match still wins over the program you are in');
  assert.ok(r.includes('pdfmark'));
  const none = search(ix, 'flexxxxx boxx');
  assert.equal(none.results.length, 0);
  assert.equal(search(ix, 'dampr').results.length, 0);
  assert.equal(search(ix, 'nestng').results[0].id, 'nest');
});

test('help search: the snippet is the sentence with the words, marked', () => {
  const s = snippet({ summary: '', body: 'First a sentence. Then the flex runout sentence here. Last.' }, ['flex', 'runout']);
  assert.equal(s.text, 'Then the flex runout sentence here.');
  assert.equal(s.marks.length, 2);
  assert.equal(s.text.slice(...s.marks[0]), 'flex');
});
