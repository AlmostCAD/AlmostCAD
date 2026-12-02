// A duct plan's tags (src/drawings/tagging.js and the tag overrides of ductlabels.js, 0.78.0, update D2): what tags a piece,
// an air device, a box; what in a view has no label; a tag puts a deleted label back, shows one the style leaves off, gives a
// stub its size, and places it with a leader of a set length, along, level or plumb. Made-up takeoffs (feet in, inches out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { shopPieces, shopParts, numberSheets } from '../src/drawings/shoppieces.js';
import { placeLabels, sizeStretches } from '../src/drawings/ductlabels.js';
import { TAG_CATS, tagIdsOf, untagged, tagOverride } from '../src/drawings/tagging.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
const MAIN = { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [40, 0]], sizes: [[24, 14], [18, 10]], zs: [10.5, 128 / 12], start: { k: 'cap' }, end: { k: 'cap' } };
// a stub 8" long between two caps: too short for a size of its own
const STUB = { id: 'S', sys: 'SA', pts: [[0, 10], [8 / 12, 10]], sizes: [[10, 8]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } };
const shopOf = (job) => { const m = buildModel(job, { standards: STD }); return { pieces: shopPieces(m, job, { standards: STD }), parts: shopParts(m, job) }; };
const numbersOf = (pieces) => numberSheets(pieces, [{ id: 's1', boxes: [null] }], {}).s1 || {};
const place = (shop, numbers, { style = {}, overrides = {} } = {}) => placeLabels({ pieces: shop.pieces, parts: shop.parts, numbers, box: [-200, -200, 800, 300], sc: 1 / 48, style, overrides });

test('what tags a piece: its number and its stretch\'s size; a fitting its number; a device its words', () => {
  const shop = shopOf(jobOf({ runs: [MAIN] }));
  const numbers = numbersOf(shop.pieces);
  const st = shop.pieces.find((p) => p.kind === 'straight');
  const stretch = sizeStretches(shop.pieces).find((s) => s.list.some((q) => q.id === st.id));
  assert.deepEqual(tagIdsOf({ piece: st }, { pieces: shop.pieces, numbers }), [{ id: `n:${st.id}`, cat: 'numbers' }, { id: `s:${stretch.list[0].id}`, cat: 'sizes' }]);
  const tr = shop.pieces.find((p) => p.kind === 'transition' || p.kind === 'offset');
  if (tr) assert.deepEqual(tagIdsOf({ piece: tr }, { pieces: shop.pieces, numbers }).map((x) => x.cat), numbers[tr.id] != null ? ['numbers'] : []);
  assert.deepEqual(tagIdsOf({ part: { kind: 'device', key: 'k1', lines: ['S-1'] } }, {}), [{ id: 'd:k1', cat: 'devices' }]);
  assert.deepEqual(tagIdsOf({ part: { kind: 'vav', key: 'k2', lines: [''] } }, {}), [], 'a box with no tag has nothing to say');
  assert.deepEqual(tagIdsOf({ part: { kind: 'unit', key: 'k3', lines: ['RTU-1'] } }, {}), [{ id: 't:k3', cat: 'boxes' }]);
});

test('what has no label: hidden or left off by the style; by category, in the view, only what is picked', () => {
  const shop = shopOf(jobOf({ runs: [MAIN] }));
  const numbers = numbersOf(shop.pieces);
  const all = place(shop, numbers);
  const placed = new Set(all.labels.map((L) => L.id));
  const ctx = { pieces: shop.pieces, parts: shop.parts, numbers, placed, box: [-200, -200, 800, 300] };
  assert.deepEqual(untagged(ctx), [], 'everything is labelled');
  // a number and a size deleted
  const st = shop.pieces.find((p) => p.kind === 'straight');
  const sid = `s:${sizeStretches(shop.pieces)[0].list[0].id}`;
  const hid = place(shop, numbers, { overrides: { [`n:${st.id}`]: { hide: true }, [sid]: { hide: true } } });
  const ctx2 = { ...ctx, placed: new Set(hid.labels.map((L) => L.id)) };
  assert.deepEqual(untagged(ctx2).map((x) => x.id).sort(), [`n:${st.id}`, sid].sort());
  assert.deepEqual(untagged(ctx2, { cats: ['sizes'] }).map((x) => x.id), [sid]);
  assert.deepEqual(untagged(ctx2, { only: new Set(['nothing']) }), [], 'only the picked ones');
  assert.deepEqual(untagged(ctx2, { only: new Set([st.id]) }).map((x) => x.cat).sort(), ['numbers', 'sizes'].sort(), 'its number and its stretch');
  assert.deepEqual(untagged({ ...ctx2, box: [5000, 5000, 6000, 6000] }), [], 'none outside the view');
  assert.deepEqual(TAG_CATS.map((c) => c.id), ['numbers', 'sizes', 'devices', 'boxes']);
});

test('a tag shows a label the style leaves off, gives a stub its size, and puts a deleted one back', () => {
  const shop = shopOf(jobOf({ runs: [MAIN, STUB] }));
  const numbers = numbersOf(shop.pieces);
  const stubSt = sizeStretches(shop.pieces).find((s) => s.list[0].run === 'S');
  assert.ok(stubSt && stubSt.length < 12, 'the stub is short');
  const sid = `s:${stubSt.list[0].id}`;
  assert.ok(!place(shop, numbers).labels.some((L) => L.id === sid), 'no size of its own');
  const tagged = place(shop, numbers, { overrides: { [sid]: tagOverride(null) } });
  const L = tagged.labels.find((x) => x.id === sid);
  assert.ok(L, 'tagged: it has one');
  assert.deepEqual(L.lines, ['10x8', 'T=10\'-10"', 'B=10\'-2"']);
  // sizes and heights off by the style: a tagged stretch still shows them, the others do not
  const main0 = `s:${sizeStretches(shop.pieces).find((s) => s.list[0].run === 'M').list[0].id}`;
  const off = place(shop, numbers, { style: { sizes: false, heights: false }, overrides: { [main0]: tagOverride({ hide: true }) } });
  assert.deepEqual(off.labels.filter((x) => x.kind === 'size').map((x) => x.id), [main0], 'only the tagged one, its hide taken off');
  // numbers off: a tagged piece's number shows
  const st = shop.pieces.find((p) => p.kind === 'straight' && p.run === 'M');
  const noNums = place(shop, numbers, { style: { numbers: false }, overrides: { [`n:${st.id}`]: tagOverride(null) } });
  assert.deepEqual(noNums.labels.filter((x) => x.kind === 'num').map((x) => x.id), [`n:${st.id}`]);
});

test('a tag with a leader: that far out on the paper, on the side asked, its leader back; turned level or plumb', () => {
  const shop = shopOf(jobOf({ runs: [MAIN] }));
  const numbers = numbersOf(shop.pieces);
  const st = shop.pieces.find((p) => p.kind === 'straight');
  const id = `n:${st.id}`;
  const o = tagOverride({ hide: true }, { lead: 0.5, side: [0, -3], rot: 90 });
  assert.deepEqual(o, { tag: true, lead: 0.5, side: [0, -3], rot: 90 });
  const L = place(shop, numbers, { overrides: { [id]: o } }).labels.find((x) => x.id === id);
  assert.ok(L, 'placed');
  assert.equal(L.ang, 90, 'plumb');
  // 1/2" on the paper at 1/4" = 1'-0" is 24" on the plan, beyond the duct's side (12" from its center line), below it
  assert.ok(L.c[1] < st.at[1] - 12 - 24 + 1e-6, `below the duct by its half width, the lead and its own size (${L.c})`);
  assert.ok(L.leader, 'a leader back to the duct');
  assert.ok(Math.abs(L.leader[3] - (st.at[1] - 12)) < 1, 'to the duct\'s side');
  assert.deepEqual(tagOverride({ at: [1, 2], lead: 1, side: [1, 0] }, { lead: 0 }), { at: [1, 2], tag: true }, 'no leader: its place kept, no lead');
});
