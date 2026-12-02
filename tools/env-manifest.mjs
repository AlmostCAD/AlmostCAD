// RENDER's photographed environments (Scene Settings > Environment Library): writes assets/environments/manifest.json
// from the .hdr files there — where each came from (Poly Haven, CC0), its size and SHA-256, and its thumbnail for the
// library (192 x 96, drawn the way the app draws the others: src/render/envfile.js) — after reading each one as the app
// does (a damaged or flat picture is refused) and checking it is Poly Haven's file (its MD5). build.mjs copies what the
// manifest lists into dist/environments. Run it after adding or replacing a picture:
//
//   node tools/env-manifest.mjs            (from the repo; files named as in SOURCES, e.g. studio_small_03_1k.hdr)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readEnvironment, normalizeEnvironment, thumbnail } from '../src/render/envfile.js';
import { CATALOGUE } from '../src/render/environments.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENV_DIR = path.join(ROOT, 'assets', 'environments');

/**
 * Where each photo comes from: Poly Haven's asset page, its 1k Radiance HDR download and the MD5 Poly Haven lists for it,
 * its authors (api.polyhaven.com/info and /files, read 2026-10-11). Every Poly Haven asset is CC0 (public domain).
 */
export const SOURCES = {
  'studio_small_03_1k.hdr': { name: 'Studio Small 03', authors: ['Greg Zaal'], asset: 'studio_small_03', md5: '74e6ef69ea9024c2cc25b3a7de8ec2f7' },
  'cyclorama_hard_light_1k.hdr': { name: 'Cyclorama Hard Light', authors: ['Sergej Majboroda'], asset: 'cyclorama_hard_light', md5: 'dc91db55904c205bd6b44e4029972962' },
  'autoshop_01_1k.hdr': { name: 'Autoshop 01', authors: ['Oliksiy Yakovlyev'], asset: 'autoshop_01', md5: '8450e5fed3067f4f9c05bbc890e3a22e' },
  'industrial_workshop_foundry_1k.hdr': { name: 'Industrial Workshop Foundry', authors: ['Dimitrios Savva', 'Jarod Guest'], asset: 'industrial_workshop_foundry', md5: 'd65e13e0b4aff7fd0a2fa32a7c0fd4e3' },
  'empty_warehouse_01_1k.hdr': { name: 'Empty Warehouse 01', authors: ['Sergej Majboroda'], asset: 'empty_warehouse_01', md5: 'ab2931b0191b050b97b1e08ab67b0fb0' },
  'kloofendal_48d_partly_cloudy_puresky_1k.hdr': { name: 'Kloofendal 48d Partly Cloudy (Pure Sky)', authors: ['Greg Zaal', 'Jarod Guest'], asset: 'kloofendal_48d_partly_cloudy_puresky', md5: 'c69498687e876bf68d2a8b8a62234eb9' },
  'autumn_field_1k.hdr': { name: 'Autumn Field', authors: ['Sergej Majboroda'], asset: 'autumn_field', md5: '424c1545dead0f041d47dae561cb8b0d' },
  'dresden_square_1k.hdr': { name: 'Dresden Square', authors: ['Greg Zaal'], asset: 'dresden_square', md5: '8f920bcd6dad8fae5c72917e38730d24' },
};

// ------------------------------------------------------------------ a PNG (RGBA, 8 bits) for the thumbnails
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** {width, height, rgba} -> PNG bytes. */
export function encodePng({ width: w, height: h, rgba }) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;   // 8 bits, RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** The manifest's entry for one picture (it is read and checked as the app reads it). */
export function entryFor(file, bytes) {
  const src = SOURCES[file];
  if (!src) throw new Error(`${file}: not one of AlmostCAD's photos (add its source to SOURCES in tools/env-manifest.mjs)`);
  const env = CATALOGUE.find((e) => e.file === file);
  if (!env) throw new Error(`${file}: no environment in src/render/environments.js uses it`);
  const md5 = crypto.createHash('md5').update(bytes).digest('hex');
  if (md5 !== src.md5) throw new Error(`${file}: not Poly Haven's file (MD5 ${md5}, Poly Haven lists ${src.md5}): download it again`);
  const image = normalizeEnvironment(readEnvironment(bytes)).image;
  return {
    file, id: env.id, label: env.label,
    source: 'Poly Haven', name: src.name, authors: src.authors, license: 'CC0-1.0',
    page: `https://polyhaven.com/a/${src.asset}`, url: `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/${file}`,
    width: image.width, height: image.height, bytes: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    thumb: `data:image/png;base64,${encodePng(thumbnail(image)).toString('base64')}`,
  };
}

export function writeManifest(dir = ENV_DIR) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.hdr$/i.test(f)).sort() : [];
  if (!files.length) throw new Error(`no .hdr files in ${dir}`);
  // the library's order
  const order = (f) => CATALOGUE.findIndex((e) => e.file === f);
  files.sort((a, b) => order(a) - order(b));
  const manifest = {
    note: 'RENDER\'s photographed environments: Poly Haven HDRIs (CC0-1.0, public domain), 1k Radiance HDR. Written by tools/env-manifest.mjs.',
    files: files.map((f) => entryFor(f, fs.readFileSync(path.join(dir, f)))),
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const m = writeManifest();
    for (const f of m.files) console.log(`${f.label.padEnd(14)} ${f.file}  ${f.width} x ${f.height}  ${(f.bytes / 1048576).toFixed(2)} MB`);
    console.log(`assets/environments/manifest.json: ${m.files.length} environments`);
  } catch (e) {
    console.error(`env-manifest: ${e.message}`);
    process.exit(1);
  }
}
