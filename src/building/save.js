// Saving a building in its design (0.105.0), so it opens and can be clicked with the architect's file gone.
//
//   doc.data.building = { v: 1, name, file, path?, origin, summary, kinds: [{ kind, label, real, shape, total }], levels: [{ id, name }],
//                         shapeBoxes (shapes kept only as boxes, 0 = all kept whole), view: { mode, level, cutMm, shown }, assets: { model, shapes } }
//   two doc.assets (strings, outside the undo snapshots; Doc.usedAssets() carries them into the file):
//     model   gzip + base64 of JSON { v: 1, building }        the engine's records, the side table, the report
//     shapes  gzip + base64 of the shapes' triangles          int16 positions at 1/16" (a bigger shape at a coarser step), uint16 / uint32 indices
//
//   packBuilding(building, shapes, { cap = SHAPE_CAP, view? }) -> Promise<{ meta, assets: { model, shapes }, shapeBoxes, sizes }>
//   unpackBuilding(meta, assets) -> Promise<{ building, shapes }>     (assets: { model: string, shapes: string } or a (key) => string)
//   saveToDoc(doc, building, shapes, { path, view }) -> Promise<meta>    puts the two assets in the doc, returns what doc.data.building is
//   loadFromDoc(doc) -> Promise<{ building, shapes } | null>             null: the design has no building
//   shapesOfPrepared(prepared) -> [{ id, positions, indices, box }]      the shapes out of display data (a worker's answer)
//   SHAPE_CAP  25 MB (of the shapes asset, base64): above it the shapes are saved as boxes (their own box, 12 triangles each),
//              Counts says so and Read Again (with the file there) restores them; the elements, rooms and levels are never cut.
//   gzipText / gunzipText, toBase64 / fromBase64
// Not guessed: nothing is dropped quietly. A shape that is boxed is counted (`shapeBoxes`); a quantised shape is within 1/16"
// (a shape wider than 170 ft is stored at a step of its span / 32,000: 1/16" per 170 ft).
export const SHAPE_CAP = 25 * 1024 * 1024;

// ── bytes ──
export async function gzip(u8) {
  const s = new Blob([u8]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
export async function gunzip(u8) {
  const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
export function toBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const gzipText = async (text) => toBase64(await gzip(new TextEncoder().encode(text)));
export const gunzipText = async (b64) => new TextDecoder().decode(await gunzip(fromBase64(b64)));

// ── the shapes' triangles ──
const STEP = 1 / 16;
const pad4 = (n) => (n + 3) & ~3;
/** Shapes -> bytes: [uint32 header length][header JSON][pad][per shape: int16 xyz (padded), indices (padded)]. */
export function encodeShapes(shapes) {
  const meta = [];
  let size = 0;
  for (const s of shapes) {
    const nv = s.positions.length / 3, ni = s.indices.length;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < s.positions.length; k += 3) for (let j = 0; j < 3; j++) { const v = s.positions[k + j]; if (v < lo[j]) lo[j] = v; if (v > hi[j]) hi[j] = v; }
    const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 0);
    const step = Math.max(STEP, span / 32000);
    const wide = nv > 65535;
    meta.push({ id: s.id, nv, ni, min: lo.map((v) => (Number.isFinite(v) ? v : 0)), step: Math.round(step * 1e6) / 1e6, wide, box: s.box });
    size += pad4(nv * 6) + pad4(ni * (wide ? 4 : 2));
  }
  const header = new TextEncoder().encode(JSON.stringify({ v: 1, shapes: meta }));
  const start = pad4(4 + header.length);
  const out = new Uint8Array(start + size);
  new DataView(out.buffer).setUint32(0, header.length, true);
  out.set(header, 4);
  let at = start;
  shapes.forEach((s, n) => {
    const m = meta[n];
    const q = new Int16Array(out.buffer, at, m.nv * 3);
    for (let k = 0; k < s.positions.length; k += 3) for (let j = 0; j < 3; j++) q[k + j] = Math.round((s.positions[k + j] - m.min[j]) / m.step);
    at += pad4(m.nv * 6);
    if (m.wide) new Uint32Array(out.buffer, at, m.ni).set(s.indices); else new Uint16Array(out.buffer, at, m.ni).set(s.indices);
    at += pad4(m.ni * (m.wide ? 4 : 2));
  });
  return out;
}
export function decodeShapes(bytes) {
  const u8 = new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); // aligned
  const hl = new DataView(u8.buffer).getUint32(0, true);
  const { shapes: meta } = JSON.parse(new TextDecoder().decode(u8.subarray(4, 4 + hl)));
  let at = pad4(4 + hl);
  return meta.map((m) => {
    const q = new Int16Array(u8.buffer, at, m.nv * 3);
    const positions = new Float32Array(m.nv * 3);
    for (let k = 0; k < positions.length; k += 3) for (let j = 0; j < 3; j++) positions[k + j] = q[k + j] * m.step + m.min[j];
    at += pad4(m.nv * 6);
    const indices = m.wide ? Uint32Array.from(new Uint32Array(u8.buffer, at, m.ni)) : Uint32Array.from(new Uint16Array(u8.buffer, at, m.ni));
    at += pad4(m.ni * (m.wide ? 4 : 2));
    return { id: m.id, positions, indices, box: m.box };
  });
}

/** A shape's box as a shape of its own (12 triangles), positions in inches from the origin. */
export function boxShape(s, origin) {
  const [lo, hi] = [s.box.min.map((v, j) => v - origin[j]), s.box.max.map((v, j) => v - origin[j])];
  const p = [];
  for (const z of [lo[2], hi[2]]) for (const [x, y] of [[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]]) p.push(x, y, z);
  const q = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return { id: s.id, positions: Float32Array.from(p), indices: Uint32Array.from(q.flat()), box: s.box };
}

export function shapesOfPrepared(P) {
  const out = [];
  for (const part of P.trades) {
    if (!part.trade.startsWith('shape:')) continue;
    const idx = part.geometry.index.array, pos = part.geometry.attributes.position.array, elem = part.elem;
    const per = new Map();
    for (let t = 0; t < idx.length; t += 3) { const k = elem[idx[t]]; if (!per.has(k)) per.set(k, []); per.get(k).push(idx[t], idx[t + 1], idx[t + 2]); }
    for (const [k, tris] of per) {
      const remap = new Map(), p = [], ind = [];
      for (const v of tris) { if (!remap.has(v)) { remap.set(v, p.length / 3); p.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); } ind.push(remap.get(v)); }
      const e = P.elements[k];
      out.push({ id: e.id, positions: Float32Array.from(p), indices: Uint32Array.from(ind), box: e.box });
    }
  }
  const order = new Map(P.elements.map((e, i) => [e.id, i]));
  return out.sort((a, b) => order.get(a.id) - order.get(b.id));
}

// ── packing ──
export async function packBuilding(building, shapes, { cap = SHAPE_CAP, view = null, path = null } = {}) {
  const model = await gzipText(JSON.stringify({ v: 1, building }));
  let shapeBytes = await gzip(encodeShapes(shapes));
  let shapesText = toBase64(shapeBytes);
  let boxed = 0;
  if (shapesText.length > cap) {
    boxed = shapes.length;
    shapeBytes = await gzip(encodeShapes(shapes.map((s) => boxShape(s, building.origin))));
    shapesText = toBase64(shapeBytes);
  }
  const r = building.report;
  const meta = {
    v: 1, name: building.name, file: building.file, ...(path ? { path } : {}), origin: building.origin, summary: r.summary, kinds: r.kinds,
    levels: building.levels.map((l) => ({ id: l.id, name: l.name })), shapeBoxes: boxed,
    view: view || { mode: '3d', level: null, cutMm: 1219.2, shown: {} }, assets: { model: null, shapes: null },
  };
  return { meta, assets: { model, shapes: shapesText }, shapeBoxes: boxed, sizes: { model: model.length, shapes: shapesText.length } };
}

export async function unpackBuilding(meta, assets) {
  const get = (k) => (typeof assets === 'function' ? assets(k) : assets?.[k]);
  const m = get('model');
  if (typeof m !== 'string') throw new Error("This design's building is missing its saved data");
  const parsed = JSON.parse(await gunzipText(m));
  if (parsed.v !== 1) throw new Error('This design was saved by a newer AlmostCAD: its building cannot be read here');
  const building = parsed.building;
  const sh = get('shapes');
  const shapes = typeof sh === 'string' && sh ? decodeShapes(await gunzip(fromBase64(sh))) : [];
  if (meta?.shapeBoxes) building.report = { ...building.report, shapeBoxes: meta.shapeBoxes };
  return { building, shapes };
}

export async function saveToDoc(doc, building, shapes, opts = {}) {
  const packed = await packBuilding(building, shapes, opts);
  packed.meta.assets = { model: doc.putAsset(packed.assets.model), shapes: doc.putAsset(packed.assets.shapes) };
  return packed.meta;
}
export async function loadFromDoc(doc) {
  const meta = doc.data?.building;
  if (!meta?.assets) return null;
  return { meta, ...(await unpackBuilding(meta, (k) => doc.asset(meta.assets[k]))) };
}
