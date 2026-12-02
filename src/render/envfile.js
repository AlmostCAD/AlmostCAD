// Environment pictures from files: a Radiance .hdr or an OpenEXR .exr panorama (Scene Settings > Attach Custom
// Environment, the bundled Poly Haven ones) read into the same image the recipes make (envgen.js): an equirectangular
// RGBA float image, row 0 = straight down, linear light. Then, like the recipes, scaled so a face looking up receives
// `targetUp` — every environment lights a part about as brightly at 1000 lx, whatever the photo's own units (the plan's
// "lux = target / the picture's horizontal illuminance"). Thumbnails for the library are drawn from it on the CPU.
//
// Uses three.js's file readers (no DOM): runs in the page and in Node (the tests, the manifest tool).
import { FloatType, RGBAFormat } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { irradiance } from './envgen.js';

/** The widest panorama kept (a wider one is halved until it fits: 4096 x 2048 is 64 MB on the GPU in half floats). */
export const MAX_ENV_WIDTH = 4096;
/** The most a file may weigh (bytes): an 8k EXR is about 150 MB. */
export const MAX_ENV_BYTES = 256 * 1024 * 1024;
const HALF_MAX = 65504;

/** What kind of picture these bytes are: 'hdr' | 'exr' | null (by its first bytes, whatever the file is called). */
export function envKind(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u.length >= 4 && u[0] === 0x76 && u[1] === 0x2f && u[2] === 0x31 && u[3] === 0x01) return 'exr';
  const head = String.fromCharCode(...u.subarray(0, 11));
  if (head.startsWith('#?RADIANCE') || head.startsWith('#?RGBE')) return 'hdr';
  return null;
}

class EnvError extends Error {}

/**
 * Read an environment picture. bytes: Uint8Array | ArrayBuffer. Returns {width, height, data: Float32Array RGBA, kind}.
 * Throws an error in plain words when it is not a panorama JDcad can light with.
 */
export function readEnvironment(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!u.length) throw new EnvError('the file is empty');
  if (u.length > MAX_ENV_BYTES) throw new EnvError(`the file is larger than ${Math.round(MAX_ENV_BYTES / 1048576)} MB`);
  const kind = envKind(u);
  if (!kind) throw new EnvError('it is not a Radiance HDR (.hdr) or OpenEXR (.exr) picture');
  const buf = u.byteOffset === 0 && u.byteLength === u.buffer.byteLength ? u.buffer : u.slice().buffer;
  let t;
  try {
    if (kind === 'hdr') { const l = new HDRLoader(); l.setDataType(FloatType); t = l.parse(buf); }
    else { const l = new EXRLoader(); l.setDataType(FloatType); l.setOutputFormat?.(RGBAFormat); t = l.parse(buf); }
  } catch (e) {
    throw new EnvError(`the picture is damaged (${String(e?.message || e).replace(/^THREE\.\w+:\s*/, '')})`);
  }
  const w = t?.width | 0, h = t?.height | 0;
  if (!(w > 0 && h > 0) || !t.data || t.data.length < w * h * 4) throw new EnvError('the picture has no pixels AlmostCAD can read');
  if (w < 64 || h < 32) throw new EnvError(`it is too small (${w} x ${h}: at least 64 x 32)`);
  const ratio = w / h;
  if (ratio < 1.9 || ratio > 2.1) throw new EnvError(`it is not a panorama: a 360° environment is twice as wide as it is tall (this one is ${w} x ${h})`);
  // row 0 = straight down (envgen's): the HDR reader gives the top row first, the EXR reader the bottom one
  const src = t.data;
  const data = new Float32Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    const from = (kind === 'hdr' ? h - 1 - j : j) * w * 4;
    const to = j * w * 4;
    for (let i = 0; i < w * 4; i += 4) {
      for (let c = 0; c < 3; c++) {
        const v = src[from + i + c];
        data[to + i + c] = Number.isFinite(v) && v > 0 ? Math.min(HALF_MAX, v) : 0;
      }
      data[to + i + 3] = 1;
    }
  }
  let img = { width: w, height: h, data, kind };
  while (img.width > MAX_ENV_WIDTH) img = halve(img);
  return img;
}

/** The picture at half size (each pixel the mean of four). */
export function halve(img) {
  const w = Math.max(1, img.width >> 1), h = Math.max(1, img.height >> 1);
  const out = new Float32Array(w * h * 4);
  const W = img.width, d = img.data;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = (j * w + i) * 4;
    for (let c = 0; c < 4; c++) {
      const a = ((2 * j) * W + 2 * i) * 4 + c, b = a + 4, e = a + W * 4, f = e + 4;
      out[o + c] = (d[a] + d[b] + d[e] + d[f]) / 4;
    }
  }
  return { ...img, width: w, height: h, data: out };
}

/** The picture resampled to w x h (box filter over each output pixel's area). */
export function resample(img, w, h) {
  const out = new Float32Array(w * h * 4);
  const sx = img.width / w, sy = img.height / h, W = img.width, d = img.data;
  for (let j = 0; j < h; j++) {
    const y0 = Math.floor(j * sy), y1 = Math.max(y0 + 1, Math.floor((j + 1) * sy));
    for (let i = 0; i < w; i++) {
      const x0 = Math.floor(i * sx), x1 = Math.max(x0 + 1, Math.floor((i + 1) * sx));
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * W + x) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; }
      const o = (j * w + i) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 1;
    }
  }
  return { width: w, height: h, data: out };
}

/** How much a face looking straight up receives from the picture (luminance; render frame Y up). */
export function upIrradiance(img) {
  const small = img.width > 128 ? resample(img, 128, 64) : img;
  const e = irradiance(small, [0, 1, 0]);
  return 0.2126 * e[0] + 0.7152 * e[1] + 0.0722 * e[2];
}

/** The picture scaled so a face looking up receives `targetUp` (as the recipes are). Returns {image, scale}. */
export function normalizeEnvironment(img, targetUp = 3.0) {
  const e = upIrradiance(img);
  if (!(e > 0)) return { image: img, scale: 1 };
  const k = targetUp / e;
  const data = new Float32Array(img.data.length);
  for (let i = 0; i < data.length; i += 4) { data[i] = Math.min(HALF_MAX, img.data[i] * k); data[i + 1] = Math.min(HALF_MAX, img.data[i + 1] * k); data[i + 2] = Math.min(HALF_MAX, img.data[i + 2] * k); data[i + 3] = 1; }
  return { image: { ...img, data }, scale: k };
}

function neutral(r, g, b) {
  const start = 0.8 - 0.04, des = 0.15;
  const x = Math.min(r, g, b), off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  let c0 = r - off, c1 = g - off, c2 = b - off;
  const peak = Math.max(c0, c1, c2);
  if (peak < start) return [c0, c1, c2];
  const d = 1 - start, np = 1 - d * d / (peak + d - start);
  c0 *= np / peak; c1 *= np / peak; c2 *= np / peak;
  const k = 1 - 1 / (des * (peak - np) + 1);
  return [c0 + (np - c0) * k, c1 + (np - c1) * k, c2 + (np - c2) * k];
}
const srgb8 = (v) => { const x = Math.max(0, Math.min(1, v)); return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)); };

/**
 * A thumbnail of a (normalized) environment for the library: w x h RGBA bytes, the whole panorama with the front (where
 * the Front view stands) in the middle and the sky up, Neutral tone mapped as the view draws.
 */
export function thumbnail(img, w = 192, h = 96, exposure = 0.55) {
  const small = resample(img, w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  const shift = Math.round(w * 0.25);
  for (let y = 0; y < h; y++) {
    const j = h - 1 - y;
    for (let x = 0; x < w; x++) {
      const i = (x + shift) % w;
      const o = (j * w + i) * 4, p = (y * w + x) * 4;
      const c = neutral(small.data[o] * exposure, small.data[o + 1] * exposure, small.data[o + 2] * exposure);
      out[p] = srgb8(c[0]); out[p + 1] = srgb8(c[1]); out[p + 2] = srgb8(c[2]); out[p + 3] = 255;
    }
  }
  return { width: w, height: h, rgba: out };
}

/** A Radiance .hdr file (RGBE, uncompressed scanlines) of an image (row 0 = down): the tests' own pictures. */
export function writeHdr(img) {
  const { width: w, height: h, data } = img;
  const head = new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`);
  const out = new Uint8Array(head.length + w * h * 4);
  out.set(head);
  let p = head.length;
  for (let y = 0; y < h; y++) {
    const j = h - 1 - y;       // the file's first row is the top
    for (let i = 0; i < w; i++) {
      const o = (j * w + i) * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const m = Math.max(r, g, b);
      if (m < 1e-32) { out[p++] = 0; out[p++] = 0; out[p++] = 0; out[p++] = 0; continue; }
      const e = Math.floor(Math.log2(m)) + 1;     // frexp's: m / 2^e in [0.5, 1)
      const s = 256 / 2 ** e;
      out[p++] = Math.min(255, Math.floor(r * s)); out[p++] = Math.min(255, Math.floor(g * s)); out[p++] = Math.min(255, Math.floor(b * s)); out[p++] = e + 128;
    }
  }
  return out;
}
