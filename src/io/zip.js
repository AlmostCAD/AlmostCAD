// Minimal ZIP writer (stored, no compression): the web fallback of the fab package, where a browser can only hand over
// one download. Pure: works in Node and the browser. Paths use '/' and may contain folders; text goes in as UTF-8.
// And a reader for archives other programs made (stored or deflated: a McMaster-Carr download that came as a zip).
//
//   makeZip([{name: 'DXF/Base plate.dxf', data: string | Uint8Array, date?: Date}]) -> Uint8Array
//   zipEntries(bytes) -> [{name, size, read(): Promise<Uint8Array>}]      (deflate through DecompressionStream)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 of bytes (the ZIP / PNG polynomial). */
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** MS-DOS time and date words of a Date (local time, 2-second steps, 1980 at the earliest). */
function dosTime(d) {
  const y = Math.max(d.getFullYear(), 1980);
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export function makeZip(files) {
  const enc = new TextEncoder();
  const locals = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(String(f.name).replace(/\\/g, '/').replace(/^\/+/, ''));
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data || []);
    const crc = crc32(data);
    const { time, date } = dosTime(f.date instanceof Date ? f.date : new Date());
    const head = new Uint8Array(30 + name.length);
    const hv = new DataView(head.buffer);
    hv.setUint32(0, 0x04034b50, true); // local file header
    hv.setUint16(4, 20, true);         // version needed
    hv.setUint16(6, 0x0800, true);     // UTF-8 names
    hv.setUint16(8, 0, true);          // stored
    hv.setUint16(10, time, true); hv.setUint16(12, date, true);
    hv.setUint32(14, crc, true); hv.setUint32(18, data.length, true); hv.setUint32(22, data.length, true);
    hv.setUint16(26, name.length, true); hv.setUint16(28, 0, true);
    head.set(name, 30);
    locals.push(head, data);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true); // central directory header
    cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true); cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    central.push(cen);
    offset += head.length + data.length;
  }
  const cenSize = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); // end of central directory
  ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cenSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + cenSize + 22);
  let p = 0;
  for (const part of [...locals, ...central, end]) { out.set(part, p); p += part.length; }
  return out;
}

/** Names and contents back out of a stored ZIP (for tests and the web fallback's own check). */
export function readZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let e = bytes.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a ZIP file');
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const dec = new TextDecoder();
  const out = [];
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Bad central directory');
    const size = v.getUint32(p + 24, true), nameLen = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), comment = v.getUint16(p + 32, true);
    const crc = v.getUint32(p + 16, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const lName = v.getUint16(local + 26, true), lExtra = v.getUint16(local + 28, true);
    const data = bytes.subarray(local + 30 + lName + lExtra, local + 30 + lName + lExtra + size);
    out.push({ name, data, crcOk: crc32(data) === crc });
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

/** The most one file of a zip may unpack to (a part's STEP is a few MB): a zip bomb stops here, not in memory. */
export const MAX_UNZIPPED = 256 * 1024 * 1024;

/**
 * Raw deflate data inflated (the browser's and Node's own DecompressionStream), read piece by piece: more than `limit`
 * bytes coming out stops it at once (0.112: it inflated everything before the size check, so a zip bomb filled memory).
 */
export async function inflateRaw(data, limit = MAX_UNZIPPED, name = 'A file') {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      throw new Error(`${name} in the zip file unpacks to more than it says it holds (a damaged or harmful zip)`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/** The files in a ZIP archive (stored or deflated), each read on demand and checked against its CRC. */
export function zipEntries(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let e = bytes.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a ZIP file');
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const dec = new TextDecoder();
  const out = [];
  for (let i = 0; i < n; i++) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('Bad ZIP directory');
    const method = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true);
    const comp = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), comment = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    if (name.endsWith('/')) continue; // a folder
    out.push({
      name, size,
      async read() {
        if (v.getUint32(local, true) !== 0x04034b50) throw new Error(`Bad ZIP entry ${name}`);
        const at = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const raw = bytes.subarray(at, at + comp);
        let data;
        if (size > MAX_UNZIPPED) throw new Error(`${name} is too big to unpack (${Math.round(size / 1048576)} MB)`);
        if (method === 0) data = raw;
        else if (method === 8) data = await inflateRaw(raw, size, name);
        else throw new Error(`${name} is packed in a way AlmostCAD cannot unpack (method ${method})`);
        if (data.length !== size || crc32(data) !== crc) throw new Error(`${name} is damaged in the zip file`);
        return data;
      },
    });
  }
  return out;
}
