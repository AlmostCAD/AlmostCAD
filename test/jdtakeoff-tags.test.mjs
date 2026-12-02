// Air device tags written as a type over a bar over the cfm ("K2-2" / "185", engine 1.9): a set whose side-wall
// registers on round ducts are drawn as no more than their tag and a small box on the duct read no devices until these
// were read. Each tag counts its devices ("TYP. OF 6": six); a unit's tag written the same way (a terminal unit over
// its cfm, a fan coil over its number) is no air device; a type the schedule does not list counts when it is written
// like the ones it does, flagged. Made-up words and lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findTypeTags, findCfmLabels, linkTags } from '../src/jdtakeoff/engine/tags.js';
import { SegIndex } from '../src/jdtakeoff/engine/geom.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';

const S = 9; // the text's size, points
const word = (t, x, y) => ({ t, x0: x, y0: y, x1: x + 0.6 * S * t.length, y1: y + S, cx: x + 0.3 * S * t.length, cy: y + S / 2, size: S, ang: 0 });
/** A tag at (x, y): its type, a bar under it, its cfm under the bar; a leader from its left to `to` (a thin line). */
function tag(t, cfm, x, y, to, { segs, paths, words }) {
  const w = word(t, x, y), n = word(cfm, x + 2, y - 11);
  words.push(w, n);
  paths.push({ w: 1.7 });
  segs.push({ x1: w.x0 - 1, y1: y - 1.5, x2: w.x1 + 1, y2: y - 1.5, p: paths.length - 1 });
  if (to) {
    paths.push({ w: 0.5 });
    segs.push({ x1: w.x0 - 3, y1: y + 4, x2: w.x0 - 14, y2: y + 4, p: paths.length - 1 }, { x1: w.x0 - 14, y1: y + 4, x2: to[0], y2: to[1], p: paths.length - 1 });
  }
  return w;
}

test('a type over a bar over its cfm, its leader to the device; TYP. OF 6; units and unlisted types', () => {
  const segs = [], paths = [], words = [];
  const ctx = { segs, paths, words };
  tag('K2-2', '185', 500, 500, [420, 470], ctx);
  tag('K2-7', '240', 800, 500, [760, 440], ctx);
  words.push({ ...word('(TYP.OF', 735, 500), t: '(TYP.OF 6)' });
  tag('VAV-9', '1150', 500, 300, [450, 280], ctx); // a terminal unit over its cfm
  tag('X4-1', '410', 800, 300, null, ctx); // the schedule lists X4-2: written like it, counted, flagged
  tag('XQ-7', '90', 1100, 300, null, ctx); // written like no type the schedule lists
  words.push(word('12"', 300, 700), word('SA', 330, 700)); // a size label is no tag
  const index = new SegIndex(segs);
  const lines = words.filter((w) => /TYP/.test(w.t));
  const tags = findTypeTags(words, segs, index, { letters: new Set(['K2-1', 'K2-2', 'K2-7', 'X4-2', 'R5-1']), paths, lines });
  assert.deepEqual(tags.map((t) => [t.letter, t.cfm, t.typ, !!t.unknownType]), [['K2-2', 185, 1, false], ['K2-7', 240, 6, false], ['X4-1', 410, 1, true]]);
  const [a] = tags;
  assert.deepEqual(a.leader, [420, 470], 'the leader followed to its far end');
  assert.equal(tags[2].leader, null, 'no leader: the device is at its tag');
  // no schedule known: any type written so, not a unit's tag
  const loose = findTypeTags(words, segs, index, { paths, lines });
  assert.deepEqual(loose.map((t) => t.letter).sort(), ['K2-2', 'K2-7', 'X4-1', 'XQ-7']);
});

test('a bar tag with no symbol found counts its devices at its leader, and says it is to check', () => {
  const segs = [], paths = [], words = [];
  tag('K2-7', '240', 800, 500, [760, 440], { segs, paths, words });
  words.push({ ...word('(TYP.OF', 735, 500), t: '(TYP.OF 6)' });
  const tags = findTypeTags(words, segs, new SegIndex(segs), { letters: new Set(['K2-7']), paths, lines: words.filter((w) => /TYP/.test(w.t)) });
  for (const t of tags) { t.devices = []; t.flags = []; }
  const plan = { page: 1, sheet: 'M-101', view: { title: 'PLAN', scale: '1/4" = 1\'-0"', x0: 0, y0: 0, x1: 2000, y1: 2000 }, ptPerFt: 18, region: [0, 0, 2000, 2000], rooms: [], devices: [], tags, vavs: [], stretches: [], links: [], runs: [], marks: [], keyed: [], flags: [] };
  const R = { sheets: [{ n: 1, number: 'M-101', w: 2000, h: 2000, frame: { shown: [1, 0, 0, 1, 0, 0], rotate: 0 } }], airTypes: { 'K2-7': { service: 'SA', faceIn: null, neckIn: null } }, takeoffSchedules: {}, schedules: [] };
  const d = designTakeoff(R, plan);
  assert.equal(d.terminals.length, 6);
  for (const t of d.terminals) {
    assert.equal(t.type, 'K2-7');
    assert.equal(t.cfm, 240);
    assert.equal(t.confidence, 'review');
    assert.match(t.flags.join(' '), /counted from its tag/);
  }
});

test('a type in an oval drawn as a ring of short lines, its cfm under it', () => {
  const segs = [], paths = [], words = [];
  const w = word('S5', 500, 500), n = word('230', 498, 488);
  words.push(w, n);
  // the oval: 20 chords, each a path of its own (the way an arc is printed as a polygon)
  const cx = w.cx, cy = w.cy, rx = 11, ry = 8;
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * 2 * Math.PI, b = ((k + 1) / 20) * 2 * Math.PI;
    paths.push({ w: 0.24 });
    segs.push({ x1: cx + rx * Math.cos(a), y1: cy + ry * Math.sin(a), x2: cx + rx * Math.cos(b), y2: cy + ry * Math.sin(b), p: paths.length - 1 });
  }
  // a plain word with no ring, a number under it: no tag
  words.push(word('S3', 700, 500), word('300', 698, 488));
  const tags = findTypeTags(words, segs, new SegIndex(segs), { letters: new Set(['S1', 'S5', 'S3']), paths });
  assert.deepEqual(tags.map((t) => [t.letter, t.cfm, t.style]), [['S5', 230, 'oval']]);
  assert.equal(tags[0].leader, null, 'no line leaves the oval');
});

test('cfm labels with no type ("135" over "CFM", "615 CFM") take the device beside them', () => {
  const w1 = word('135', 300, 520), c1 = word('CFM', 300, 508);
  const l1 = { t: 'CFM', words: [c1], x0: c1.x0, y0: c1.y0, x1: c1.x1, y1: c1.y1, cx: c1.cx, cy: c1.cy, size: S, ang: 0 };
  const w2 = word('615', 600, 520), c2 = word('CFM', 625, 520);
  const l2 = { t: '615 CFM', words: [w2, c2], x0: w2.x0, y0: w2.y0, x1: c2.x1, y1: c2.y1, cx: (w2.x0 + c2.x1) / 2, cy: w2.cy, size: S, ang: 0 };
  const labels = findCfmLabels([w1, c1, w2, c2], [l1, l2, { t: '135', words: [w1], ...w1 }], { reachFt: 4 });
  assert.deepEqual(labels.map((t) => [t.cfm, t.style, t.letter]), [[135, 'cfm', ''], [615, 'cfm', '']]);
  // a supply diffuser 2 ft from the first label, one 9 ft from the second (out of its reach)
  const dev = (cx, cy) => ({ cx, cy, x0: cx - 9, y0: cy - 9, x1: cx + 9, y1: cy + 9, w: 18, h: 18, diag: 'x' });
  const near = dev(300 + 18, 520 - 18), far = dev(600 + 81, 520);
  linkTags(labels, [near, far], {}, { ptPerFt: 9 });
  assert.equal(near.cfm, 135);
  assert.equal(far.cfm, null, 'a cfm label reaches only so far (standards.json cfmLabelReachFt)');
  assert.deepEqual(labels[1].flags, ['no device found for this tag']);
});

test('a cfm label under a face size and type is that type, TYPICAL OF n counts; a unit\'s or an open end\'s cfm is no device', () => {
  const line = (t, x, y) => { const w = word(t, x, y); return { ...w, words: [w] }; };
  const lines = [
    line('18X14 SR', 100, 512), line('1650 CFM', 100, 500), line('TYPICAL OF', 100, 488), // OCR put the 3 apart
    line('EF-6', 400, 512), line('2800 CFM', 400, 500), // a fan's cfm
    line('VU-7 (E)', 700, 512), line('5200 CFM', 700, 500), // an existing unit's
    line('14"x6" OA OED', 1000, 512), line('180 CFM', 1000, 500), // an open-ended duct's
    line('615 CFM', 1300, 500), // a cfm alone: a device of no type
  ];
  const three = word('3.', 100 + 0.6 * S * 'TYPICAL OF'.length + 3, 488);
  const words = [...lines.flatMap((l) => l.words), three];
  const labels = findCfmLabels(words, lines, { letters: new Set(['SR', 'RG']) });
  assert.deepEqual(labels.map((t) => [t.letter, t.cfm, t.typ]), [['SR', 1650, 3], ['', 615, 1]]);
  assert.deepEqual(labels[0].faceIn, [18, 14]);
});

// every way a set writes "typical of" is read beside every kind of tag: the diamond, the type over its bar, the cfm alone
test('TYP 5, TYP. OF 5 and TYPICAL OF 4 beside a diamond, a bar tag and a cfm label', async () => {
  const { findTags } = await import('../src/jdtakeoff/engine/tags.js');
  const forms = [['TYP', '3'], ['TYP.', 'OF', '3'], ['TYPICAL', 'OF', '3'], ['(TYP.', 'OF', '3)']];
  for (const form of forms) {
    // a diamond round A, its cfm off its right point, the typical words beside it, a little above
    const segs = [], words = [];
    const a = word('A', 500, 500), r = 1.2 * S, cx = a.cx, cy = a.cy;
    const pts = [[cx + r, cy], [cx, cy + r], [cx - r, cy], [cx, cy - r]];
    pts.forEach((p, k) => { const q = pts[(k + 1) % 4]; segs.push({ x1: p[0], y1: p[1], x2: q[0], y2: q[1] }); });
    words.push(a, word('150', cx + r + 2.5, cy - 0.35 * S - S / 2));
    let x = cx + r + 2.5;
    for (const t of form) { const w = word(t, x, cy + 1.1 * S - S / 2); words.push(w); x = w.x1 + 1.4; }
    const [d] = findTags(words, segs, new SegIndex(segs), { letters: new Set(['A']) });
    assert.deepEqual([d.letter, d.cfm, d.typ], ['A', 150, 3], `diamond: ${form.join(' ')}`);
  }
  // beside a bar tag and beside a cfm label, the words as one line
  for (const t of ['TYP 4', 'TYP. OF 4', 'TYPICAL OF 4', '(TYP.OF 4)', 'TYPICAL OF 4.']) {
    const segs = [], paths = [], words = [];
    tag('K2-7', '240', 800, 500, null, { segs, paths, words });
    const l = { ...word('X', 840, 500), t };
    const bars = findTypeTags(words, segs, new SegIndex(segs), { letters: new Set(['K2-7']), paths, lines: [l] });
    assert.deepEqual(bars.map((b) => [b.letter, b.typ]), [['K2-7', 4]], `bar: ${t}`);
    const c = { ...word('150', 500, 500), words: [] }, cw = { ...word('CFM', 500, 489), words: [] };
    c.words = [c]; cw.words = [cw];
    const typ = { ...word('X', 530, 500), t, words: [] };
    const cfms = findCfmLabels([c, cw], [c, cw, typ], { letters: new Set(['K2-7']) });
    assert.deepEqual(cfms.map((b) => [b.cfm, b.typ]), [[150, 4]], `cfm label: ${t}`);
  }
});
