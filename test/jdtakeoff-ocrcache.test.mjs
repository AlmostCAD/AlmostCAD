// AlmostTakeoff keeps what OCR read on a sheet (src/jdtakeoff/ui/ocrcache.js): a set read again skips Tesseract. The
// key: the set's contents, the page, the places read and how OCR reads; a failing store reads as if nothing were kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedOcr, ocrKey, sha256Hex } from '../src/jdtakeoff/ui/ocrcache.js';

test('the key: the set, the page, the places read and the way of reading each make another', async () => {
  assert.equal(await sha256Hex(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const base = { format: 'f1', setHash: 'h1', n: 3, regions: null };
  const k = await ocrKey(base);
  assert.match(k, /^[0-9a-f]{40}$/);
  assert.equal(await ocrKey({ ...base }), k);
  for (const other of [{ format: 'f2' }, { setHash: 'h2' }, { n: 4 }, { regions: [[1, 2, 3, 4]] }]) assert.notEqual(await ocrKey({ ...base, ...other }), k, JSON.stringify(other));
  // places differing past a hundredth of a point are the same places
  assert.equal(await ocrKey({ ...base, regions: [[1.0001, 2, 3, 4]] }), await ocrKey({ ...base, regions: [[1, 2, 3, 4]] }));
});

test('a reading kept is given back without reading; one not kept is read and kept; a store that fails only reads', async () => {
  const store = new Map();
  let reads = 0, hits = 0;
  const read = async (a) => { reads++; return [{ t: `p${a.n}`, conf: 90 }]; };
  const ocr = cachedOcr(read, { format: 'f', setHash: 'h', get: async (k) => store.get(k) ?? null, set: async (k, w) => { store.set(k, w); }, onHit: () => { hits++; } });
  assert.deepEqual(await ocr({ n: 1 }), [{ t: 'p1', conf: 90 }]);
  assert.deepEqual(await ocr({ n: 1 }), [{ t: 'p1', conf: 90 }]);
  assert.deepEqual(await ocr({ n: 2 }), [{ t: 'p2', conf: 90 }]);
  assert.equal(reads, 2);
  assert.equal(hits, 1);
  assert.equal(store.size, 2);
  const broken = cachedOcr(read, { format: 'f', setHash: 'h', get: async () => { throw new Error('no store'); }, set: async () => { throw new Error('full'); } });
  assert.deepEqual(await broken({ n: 5 }), [{ t: 'p5', conf: 90 }]);
  assert.equal(reads, 3);
});

test('a sheet read by its title block alone (round 7): kept under its own key, given back while it still says stop; a whole reading is kept as before', async () => {
  const store = new Map();
  let reads = 0, hits = 0;
  // the reader reads the title block first: page 1 says "details" (stop), page 2 its plan (go on: all of it)
  const read = async (a) => {
    reads++;
    const head = [{ t: a.n === 1 ? 'DETAILS' : 'PLAN', conf: 90 }];
    if (a.head && a.head.decide(head) === 'stop') { head.stopped = true; return head; }
    return [...head, { t: 'body', conf: 90 }];
  };
  read.head = true;
  const ocr = cachedOcr(read, { format: 'f', setHash: 'h', get: async (k) => store.get(k) ?? null, set: async (k, w) => { store.set(k, JSON.parse(JSON.stringify(w))); }, onHit: () => { hits++; } });
  assert.equal(ocr.head, true, 'it reads a title block first, as its reader does');
  const head = { box: [800, 0, 1000, 200], decide: (ws) => (ws.some((w) => w.t === 'DETAILS') ? 'stop' : 'go') };
  const a = await ocr({ n: 1, head });
  assert.equal(a.stopped, true);
  assert.deepEqual(a.map((w) => w.t), ['DETAILS']);
  const again = await ocr({ n: 1, head });
  assert.equal(again.stopped, true, 'kept: given back stopped (JSON loses the mark: put back)');
  assert.equal(reads, 1);
  assert.equal(hits, 1);
  // the same sheet when the engine would now read it whole (decide says go): read again, whole, and kept as a page
  const all = await ocr({ n: 1, head: { ...head, decide: () => 'go' } });
  assert.equal(reads, 2);
  assert.ok(!all.stopped, 'read whole');
  assert.deepEqual(all.map((w) => w.t), ['DETAILS', 'body']);
  // (then the whole reading is what is kept for that sheet, whatever the title block says)
  assert.deepEqual((await ocr({ n: 1, head })).map((w) => w.t), ['DETAILS', 'body']);
  assert.equal(reads, 2);
  // a plan sheet: read whole, kept under the page's key; given back next time without reading
  const p2 = await ocr({ n: 2, head });
  assert.deepEqual(p2.map((w) => w.t), ['PLAN', 'body']);
  await ocr({ n: 2, head });
  assert.equal(reads, 3);
  assert.ok(await ocrKey({ format: 'f', setHash: 'h', n: 1, head: head.box }) !== await ocrKey({ format: 'f', setHash: 'h', n: 1 }), 'a title block\'s key is not the page\'s');
});
