// An MP4 writer for one H.264 video track (Publish Video): the encoder's frames (the browser's WebCodecs VideoEncoder,
// AVC format: NAL units with 4-byte lengths, and its avcC record) -> the bytes of an .mp4 file any player opens. Written
// here rather than taken from a library (no outside code in the app). Pure; Node-tested by reading the boxes back.
//
//   muxMP4({width, height, fps, avcC: Uint8Array, samples: [{data: Uint8Array, key: bool}]}) -> Uint8Array
//
// The file is laid out to start playing at once ("fast start"): ftyp, moov (every table), then mdat with the frames in
// one chunk. Times: the track counts fps x 1000 ticks a second, each frame 1000 ticks (24, 25, 30 and 60 exactly).

const enc = new TextEncoder();

/** A box: 4-byte size, 4-character type, then its parts (Uint8Arrays). */
function box(type, ...parts) {
  const body = concat(parts);
  const out = new Uint8Array(8 + body.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, out.length);
  out.set(enc.encode(type), 4);
  out.set(body, 8);
  return out;
}
/** A full box: a box whose body starts with a version byte and three flag bytes. */
const fullBox = (type, version, flags, ...parts) => box(type, u8(version), u24(flags), ...parts);

function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const u8 = (v) => Uint8Array.of(v & 255);
const u16 = (v) => Uint8Array.of((v >>> 8) & 255, v & 255);
const u24 = (v) => Uint8Array.of((v >>> 16) & 255, (v >>> 8) & 255, v & 255);
const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0); return b; };
const zeros = (n) => new Uint8Array(n);
const str = (s) => enc.encode(s);
/** The unity matrix of mvhd / tkhd (16.16 and 2.30 fixed point). */
const MATRIX = concat([u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)]);

export function muxMP4({ width, height, fps, avcC, samples }) {
  if (!(width > 0 && height > 0)) throw new Error('a video needs a size');
  if (!(fps > 0)) throw new Error('a video needs a frame rate');
  if (!(avcC instanceof Uint8Array) || avcC.length < 7) throw new Error('the encoder gave no H.264 set-up (avcC)');
  if (!samples?.length) throw new Error('a video needs frames');
  const timescale = Math.round(fps * 1000), delta = 1000;
  const duration = samples.length * delta;                       // track ticks
  const movieScale = 1000, movieDuration = Math.round((samples.length / fps) * 1000);
  const ftyp = box('ftyp', str('isom'), u32(0x200), str('isom'), str('iso2'), str('avc1'), str('mp41'));

  const moovFor = (chunkOffset) => {
    const mvhd = fullBox('mvhd', 0, 0, u32(0), u32(0), u32(movieScale), u32(movieDuration), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(2));
    const tkhd = fullBox('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(movieDuration), zeros(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width << 16), u32(height << 16));
    const mdhd = fullBox('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u16(0x55c4 /* 'und' */), u16(0));
    const hdlr = fullBox('hdlr', 0, 0, u32(0), str('vide'), zeros(12), str('AlmostCAD video\0'));
    const vmhd = fullBox('vmhd', 0, 1, zeros(8));
    const dinf = box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1)));
    const avc1 = box('avc1', zeros(6), u16(1), zeros(16), u16(width), u16(height), u32(0x00480000), u32(0x00480000), u32(0), u16(1),
      u8(9), str('AlmostCAD'), zeros(22), u16(0x0018), u16(0xffff), box('avcC', avcC), box('pasp', u32(1), u32(1)));
    const stsd = fullBox('stsd', 0, 0, u32(1), avc1);
    const stts = fullBox('stts', 0, 0, u32(1), u32(samples.length), u32(delta));
    const keys = samples.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean);
    const stss = fullBox('stss', 0, 0, u32(keys.length), ...keys.map(u32));
    const stsc = fullBox('stsc', 0, 0, u32(1), u32(1), u32(samples.length), u32(1));
    const stsz = fullBox('stsz', 0, 0, u32(0), u32(samples.length), ...samples.map((s) => u32(s.data.length)));
    const stco = fullBox('stco', 0, 0, u32(1), u32(chunkOffset));
    const stbl = box('stbl', stsd, stts, stss, stsc, stsz, stco);
    const minf = box('minf', vmhd, dinf, stbl);
    const mdia = box('mdia', mdhd, hdlr, minf);
    const trak = box('trak', tkhd, mdia);
    return box('moov', mvhd, trak);
  };
  const size = moovFor(0).length;
  let mdatBody = 0;
  for (const s of samples) mdatBody += s.data.length;
  if (ftyp.length + size + 8 + mdatBody > 0xffffffff) throw new Error('the video is over 4 GB: make it shorter or smaller');
  const moov = moovFor(ftyp.length + size + 8);
  const mdatHead = new Uint8Array(8);
  new DataView(mdatHead.buffer).setUint32(0, 8 + mdatBody);
  mdatHead.set(str('mdat'), 4);
  return concat([ftyp, moov, mdatHead, ...samples.map((s) => s.data)]);
}

/** The boxes of an MP4 (for tests and checks): [{type, start, size, children?}] with the containers opened. */
export function readBoxes(bytes, start = 0, end = bytes.length) {
  const out = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'dinf']);
  let o = start;
  while (o + 8 <= end) {
    const size = dv.getUint32(o);
    const type = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
    if (size < 8 || o + size > end) throw new Error(`box ${type} at ${o} runs past its parent`);
    const b = { type, start: o, size };
    if (CONTAINERS.has(type)) b.children = readBoxes(bytes, o + 8, o + size);
    if (type === 'stsd') b.children = readBoxes(bytes, o + 16, o + size);
    if (type === 'avc1') b.children = readBoxes(bytes, o + 8 + 78, o + size);
    out.push(b);
    o += size;
  }
  return out;
}

/** The H.264 profile string ("avc1.640028") an avcC record says. */
export function codecOf(avcC) {
  const h = (v) => v.toString(16).padStart(2, '0');
  return `avc1.${h(avcC[1])}${h(avcC[2])}${h(avcC[3])}`;
}
