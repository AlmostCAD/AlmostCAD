// src/io/zip.js reading a zip another program made (0.112 code review): a file that unpacks to more than it says stops
// as soon as it passes that, and one that says it is huge is refused before anything is unpacked.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { zipEntries, crc32, inflateRaw, MAX_UNZIPPED } from '../src/io/zip.js';

/** A one-file deflated zip whose directory says `size` (and the crc of `says`). */
function deflatedZip(name, data, size = data.length) {
  const enc = new TextEncoder();
  const nm = enc.encode(name);
  const comp = zlib.deflateRawSync(data);
  const crc = crc32(data);
  const local = new Uint8Array(30 + nm.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(8, 8, true);
  lv.setUint32(14, crc, true); lv.setUint32(18, comp.length, true); lv.setUint32(22, size, true); lv.setUint16(26, nm.length, true);
  local.set(nm, 30);
  const cen = new Uint8Array(46 + nm.length);
  const cv = new DataView(cen.buffer);
  cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 8, true); cv.setUint32(16, crc, true);
  cv.setUint32(20, comp.length, true); cv.setUint32(24, size, true); cv.setUint16(28, nm.length, true); cv.setUint32(42, 0, true);
  cen.set(nm, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true);
  ev.setUint32(12, cen.length, true); ev.setUint32(16, local.length + comp.length, true);
  const out = new Uint8Array(local.length + comp.length + cen.length + end.length);
  out.set(local, 0); out.set(comp, local.length); out.set(cen, local.length + comp.length); out.set(end, local.length + comp.length + cen.length);
  return out;
}

test('a good deflated file still reads', async () => {
  const data = new TextEncoder().encode('ISO-10303-21;\n'.repeat(500));
  const [e] = zipEntries(deflatedZip('91251A540.STEP', data));
  assert.deepEqual(await e.read(), data);
});

test('a file that unpacks to far more than it says stops at what it says (a zip bomb)', async () => {
  const bomb = new Uint8Array(64 * 1024 * 1024); // 64 MB of zeros: about 64 KB packed
  const [e] = zipEntries(deflatedZip('part.step', bomb, 1000));
  await assert.rejects(e.read(), /unpacks to more than it says it holds/);
  await assert.rejects(inflateRaw(zlib.deflateRawSync(bomb), 4096, 'x.step'), /x\.step in the zip file unpacks to more/);
});

test('a file that says it is bigger than anything a part needs is refused before unpacking', async () => {
  const [e] = zipEntries(deflatedZip('huge.step', new Uint8Array(10), MAX_UNZIPPED + 1));
  await assert.rejects(e.read(), /too big to unpack/);
});
