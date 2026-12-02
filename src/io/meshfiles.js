// (0.113.0 c114i) Mesh files read and written: STL (binary and ASCII), OBJ (with its groups) and 3MF (the core spec:
// its unit, objects with their names, components and build items). Pure: Node-tested, used by the app (export) and the
// geometry engine's worker (Insert Mesh reads the design's own copy).
//
// A mesh here is { name, pos: Float32Array (x y z per vertex), idx: Uint32Array (three vertex numbers per triangle) },
// its vertices shared between the triangles that meet there (welded).
//
//   readMeshFile(name, bytes) -> Promise<{ format, unit: 'mm' | 'in' ... | null (the file names none), objects: [mesh] }>
//   readSTL(bytes) / readOBJ(text) / read3MF(bytes) (async)
//   writeSTL(meshes, { binary, name }) -> Uint8Array | string
//   writeOBJ(meshes, { name }) -> string
//   write3MF(meshes, { unit, groups, name }) -> Uint8Array (a zip)
//   packMeshes(file) / unpackMeshes(text): the form a design keeps an inserted mesh in (base64 in JSON)
import { zipEntries, makeZip } from './zip.js';
import { formatOf, LENGTH_UNITS } from './formats.js';

const dec = new TextDecoder();

// ------------------------------------------------------------------ welding
/** Triangles given as corner points (x y z per corner, three corners a triangle) welded into a mesh. */
export function weldCorners(corners, name = 'Mesh') {
  const n = Math.floor(corners.length / 9) * 3;
  const map = new Map();
  const pos = [];
  const idx = new Uint32Array(n);
  const f = new Float32Array(3);
  const u = new Uint32Array(f.buffer);
  let tris = 0;
  for (let t = 0; t < n; t += 3) {
    const ids = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const o = (t + c) * 3;
      f[0] = corners[o]; f[1] = corners[o + 1]; f[2] = corners[o + 2];
      // -0 and 0 are one point
      if (f[0] === 0) f[0] = 0; if (f[1] === 0) f[1] = 0; if (f[2] === 0) f[2] = 0;
      const key = `${u[0]},${u[1]},${u[2]}`;
      let id = map.get(key);
      if (id === undefined) { id = pos.length / 3; map.set(key, id); pos.push(f[0], f[1], f[2]); }
      ids[c] = id;
    }
    // a triangle with two corners on one point has no area: left out
    if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]) continue;
    idx[tris * 3] = ids[0]; idx[tris * 3 + 1] = ids[1]; idx[tris * 3 + 2] = ids[2];
    tris++;
  }
  return { name, pos: new Float32Array(pos), idx: idx.slice(0, tris * 3) };
}

// ------------------------------------------------------------------ STL
/** Whether STL bytes are the binary kind: the size the triangle count says (some binary files start with "solid"). */
export function isBinarySTL(bytes) {
  if (bytes.length < 84) return false;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = v.getUint32(80, true);
  if (84 + n * 50 === bytes.length) return true;
  const head = dec.decode(bytes.subarray(0, Math.min(bytes.length, 512))).trimStart();
  if (!/^solid\b/i.test(head)) return true;
  return !/facet|endsolid/i.test(head) && bytes.length >= 84 + n * 50;
}

export function readSTL(bytes, name = 'Mesh') {
  if (typeof bytes === 'string') return readAsciiSTL(bytes, name);
  if (isBinarySTL(bytes)) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = v.getUint32(80, true);
    if (84 + n * 50 > bytes.length) throw new Error(`The STL file is cut short: it says ${n} triangles and holds ${Math.floor((bytes.length - 84) / 50)}`);
    const corners = new Float32Array(n * 9);
    for (let t = 0; t < n; t++) {
      const o = 84 + t * 50 + 12;
      for (let k = 0; k < 9; k++) corners[t * 9 + k] = v.getFloat32(o + k * 4, true);
    }
    return { objects: [weldCorners(corners, name)] };
  }
  return readAsciiSTL(dec.decode(bytes), name);
}

function readAsciiSTL(text, name) {
  // a file may hold several solids: each is an object of its own
  const objects = [];
  const re = /\bsolid\b([^\n]*)\n([\s\S]*?)\bendsolid\b/gi;
  let m, any = false;
  while ((m = re.exec(text))) {
    any = true;
    const corners = [];
    const vre = /\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/gi;
    let vm;
    while ((vm = vre.exec(m[2]))) corners.push(Number(vm[1]), Number(vm[2]), Number(vm[3]));
    if (corners.some((x) => !Number.isFinite(x))) throw new Error('The STL file has a vertex that is not a number');
    if (corners.length % 9) throw new Error('The STL file has a facet without three vertices');
    if (!corners.length) continue;
    const label = m[1].trim();
    objects.push(weldCorners(corners, label || name));
  }
  if (!any) {
    // no "solid ... endsolid" around it: the vertices alone
    const corners = [];
    const vre = /\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/gi;
    let vm;
    while ((vm = vre.exec(text))) corners.push(Number(vm[1]), Number(vm[2]), Number(vm[3]));
    if (!corners.length || corners.length % 9) throw new Error('Not an STL file: no facets found');
    objects.push(weldCorners(corners, name));
  }
  if (objects.length === 1 && objects[0].name !== name && !objects[0].name) objects[0].name = name;
  if (!objects.length) throw new Error('The STL file has no triangles in it');
  return { objects };
}

/** Meshes as one STL file (each mesh's triangles; ASCII: one solid each). Numbers as they are (convert first). */
export function writeSTL(meshes, { binary = true, name = 'AlmostCAD' } = {}) {
  if (binary) {
    const n = meshes.reduce((s, m) => s + m.idx.length / 3, 0);
    const out = new Uint8Array(84 + n * 50);
    const v = new DataView(out.buffer);
    const head = new TextEncoder().encode(`Binary STL from AlmostCAD: ${name}`.slice(0, 79));
    out.set(head, 0);
    v.setUint32(80, n, true);
    let o = 84;
    for (const m of meshes) {
      for (let t = 0; t < m.idx.length; t += 3) {
        const a = m.idx[t] * 3, b = m.idx[t + 1] * 3, c = m.idx[t + 2] * 3;
        const nrm = triNormal(m.pos, a, b, c);
        v.setFloat32(o, nrm[0], true); v.setFloat32(o + 4, nrm[1], true); v.setFloat32(o + 8, nrm[2], true);
        let q = o + 12;
        for (const p of [a, b, c]) { v.setFloat32(q, m.pos[p], true); v.setFloat32(q + 4, m.pos[p + 1], true); v.setFloat32(q + 8, m.pos[p + 2], true); q += 12; }
        o += 50;
      }
    }
    return out;
  }
  const lines = [];
  const num = (x) => (Number.isFinite(x) ? Number(x.toPrecision(9)).toExponential(6) : '0');
  for (const m of meshes) {
    const label = cleanName(m.name || name);
    lines.push(`solid ${label}`);
    for (let t = 0; t < m.idx.length; t += 3) {
      const a = m.idx[t] * 3, b = m.idx[t + 1] * 3, c = m.idx[t + 2] * 3;
      const nrm = triNormal(m.pos, a, b, c);
      lines.push(`  facet normal ${num(nrm[0])} ${num(nrm[1])} ${num(nrm[2])}`, '    outer loop');
      for (const p of [a, b, c]) lines.push(`      vertex ${num(m.pos[p])} ${num(m.pos[p + 1])} ${num(m.pos[p + 2])}`);
      lines.push('    endloop', '  endfacet');
    }
    lines.push(`endsolid ${label}`);
  }
  return `${lines.join('\n')}\n`;
}

const cleanName = (s) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim() || 'Mesh';

export function triNormal(pos, a, b, c) {
  const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
  const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

// ------------------------------------------------------------------ OBJ
/** An OBJ file: each group (g) or object (o) is a mesh of its own; faces of more than three corners are fanned. */
export function readOBJ(text, name = 'Mesh') {
  const verts = [];
  const groups = new Map();
  let cur = null;
  const groupFor = (label) => {
    const key = label || name;
    if (!groups.has(key)) groups.set(key, { name: key, corners: [] });
    return groups.get(key);
  };
  const lines = String(text).split(/\r?\n/);
  for (let li = 0; li < lines.length; li++) {
    let line = lines[li];
    // a line ending in a backslash goes on
    while (line.endsWith('\\') && li + 1 < lines.length) line = line.slice(0, -1) + lines[++li];
    const s = line.trim();
    if (!s || s[0] === '#') continue;
    const parts = s.split(/\s+/);
    const tag = parts[0];
    if (tag === 'v') {
      const x = Number(parts[1]), y = Number(parts[2]), z = Number(parts[3]);
      if (![x, y, z].every(Number.isFinite)) throw new Error(`OBJ line ${li + 1}: a vertex that is not three numbers`);
      verts.push(x, y, z);
    } else if (tag === 'g' || tag === 'o') {
      cur = groupFor(parts.slice(1).join(' ').trim());
    } else if (tag === 'f') {
      const nv = verts.length / 3;
      const ids = parts.slice(1).map((p) => {
        const i = parseInt(p.split('/')[0], 10);
        if (!Number.isFinite(i) || i === 0) throw new Error(`OBJ line ${li + 1}: a face corner that names no vertex`);
        const k = i < 0 ? nv + i : i - 1;
        if (k < 0 || k >= nv) throw new Error(`OBJ line ${li + 1}: a face names vertex ${i}, the file has ${nv} by then`);
        return k;
      });
      if (ids.length < 3) continue;
      const g = cur || (cur = groupFor(''));
      for (let k = 1; k + 1 < ids.length; k++) {
        for (const id of [ids[0], ids[k], ids[k + 1]]) g.corners.push(verts[id * 3], verts[id * 3 + 1], verts[id * 3 + 2]);
      }
    }
  }
  const objects = [...groups.values()].filter((g) => g.corners.length).map((g) => weldCorners(g.corners, g.name));
  if (!objects.length) throw new Error('The OBJ file has no faces in it');
  return { objects };
}

export function writeOBJ(meshes, { name = 'AlmostCAD' } = {}) {
  const out = [`# OBJ from AlmostCAD: ${cleanName(name)}`];
  const num = (x) => String(Number(x.toPrecision(9)));
  let base = 1;
  for (const m of meshes) {
    out.push(`o ${cleanName(m.name)}`, `g ${cleanName(m.name)}`);
    for (let i = 0; i < m.pos.length; i += 3) out.push(`v ${num(m.pos[i])} ${num(m.pos[i + 1])} ${num(m.pos[i + 2])}`);
    for (let t = 0; t < m.idx.length; t += 3) out.push(`f ${m.idx[t] + base} ${m.idx[t + 1] + base} ${m.idx[t + 2] + base}`);
    base += m.pos.length / 3;
  }
  return `${out.join('\n')}\n`;
}

// ------------------------------------------------------------------ 3MF
const UNIT_3MF = { micron: 'um', millimeter: 'mm', centimeter: 'cm', inch: 'in', foot: 'ft', meter: 'm' };
const UNIT_OUT = { mm: 'millimeter', cm: 'centimeter', in: 'inch', ft: 'foot', m: 'meter' };
/** Inches per one unit of a 3MF file's own unit word (microns included). */
export const unitOf3MF = (word) => UNIT_3MF[String(word || 'millimeter').toLowerCase()] || null;

const attrs = (s) => {
  const out = {};
  const re = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(s))) out[m[1]] = xmlText(m[3] ?? m[4]);
  return out;
};
const xmlText = (s) => String(s).replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (_, e) => {
  const l = e.toLowerCase();
  if (l === 'lt') return '<'; if (l === 'gt') return '>'; if (l === 'quot') return '"'; if (l === 'apos') return "'"; if (l === 'amp') return '&';
  return String.fromCodePoint(l[1] === 'x' ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10));
});
const xmlEsc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const localName = (tag) => tag.replace(/^[\w.-]+:/, '');

/** A 3MF transform ("m00 m01 m02 m10 ... m32": rows, a point times the matrix) as a function on points. */
export function parseTransform(s) {
  if (!s) return null;
  const v = String(s).trim().split(/\s+/).map(Number);
  if (v.length !== 12 || v.some((x) => !Number.isFinite(x))) throw new Error(`A 3MF transform that is not twelve numbers: "${s}"`);
  return v;
}
const mulT = (a, b) => {
  // apply a then b (row-vector matrices 4x3)
  if (!a) return b; if (!b) return a;
  const A = (r, c) => a[r * 3 + c], B = (r, c) => b[r * 3 + c];
  const out = new Array(12);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) out[r * 3 + c] = A(r, 0) * B(0, c) + A(r, 1) * B(1, c) + A(r, 2) * B(2, c) + (r === 3 ? B(3, c) : 0);
  return out;
};

function parseModel(xml, path) {
  const model = { unit: null, objects: new Map(), build: [] };
  const mm = /<(?:[\w.-]+:)?model\b([^>]*)>/i.exec(xml);
  if (!mm) throw new Error(`${path} is not a 3MF model`);
  model.unit = attrs(mm[1]).unit || 'millimeter';
  const ore = /<(?:[\w.-]+:)?object\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:[\w.-]+:)?object\s*>)/gi;
  let om;
  while ((om = ore.exec(xml))) {
    const a = attrs(om[1]);
    const body = om[3] || '';
    const obj = { id: a.id, name: a.name || null, type: a.type || 'model', mesh: null, components: [] };
    const mesh = /<(?:[\w.-]+:)?mesh\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?mesh\s*>/i.exec(body);
    if (mesh) {
      const pos = [];
      const vre = /<(?:[\w.-]+:)?vertex\b([^>]*)\/?>/gi;
      let vm;
      while ((vm = vre.exec(mesh[1]))) { const v = attrs(vm[1]); pos.push(Number(v.x), Number(v.y), Number(v.z)); }
      const idx = [];
      const tre = /<(?:[\w.-]+:)?triangle\b([^>]*)\/?>/gi;
      let tm;
      const nv = pos.length / 3;
      while ((tm = tre.exec(mesh[1]))) {
        const t = attrs(tm[1]);
        const ids = [Number(t.v1), Number(t.v2), Number(t.v3)];
        if (ids.some((i) => !Number.isInteger(i) || i < 0 || i >= nv)) throw new Error(`${path}: object ${a.id} has a triangle naming a vertex it does not have`);
        if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]) continue;
        idx.push(...ids);
      }
      if (pos.some((x) => !Number.isFinite(x))) throw new Error(`${path}: object ${a.id} has a vertex that is not a number`);
      obj.mesh = { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
    }
    const cre = /<(?:[\w.-]+:)?component\b([^>]*)\/?>/gi;
    let cm;
    while ((cm = cre.exec(body))) {
      const c = attrs(cm[1]);
      obj.components.push({ objectid: c.objectid, path: c['p:path'] || c.path || null, transform: parseTransform(c.transform) });
    }
    model.objects.set(String(a.id), obj);
  }
  const bre = /<(?:[\w.-]+:)?item\b([^>]*)\/?>/gi;
  const buildPart = /<(?:[\w.-]+:)?build\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?build\s*>/i.exec(xml);
  if (buildPart) {
    let bm;
    while ((bm = bre.exec(buildPart[1]))) {
      const it = attrs(bm[1]);
      model.build.push({ objectid: it.objectid, path: it['p:path'] || null, transform: parseTransform(it.transform), name: it.partnumber || null });
    }
  }
  return model;
}

/** A 3MF file: its unit and every build item as a mesh (components put together with their transforms). */
export async function read3MF(bytes, name = 'Mesh') {
  const entries = zipEntries(bytes);
  const byName = new Map(entries.map((e) => [e.name.replace(/^\/+/, ''), e]));
  // the start part: _rels/.rels names it (the 3D model relationship), else the usual place
  let start = '3D/3dmodel.model';
  const rels = byName.get('_rels/.rels');
  if (rels) {
    const xml = dec.decode(await rels.read());
    const re = /<(?:[\w.-]+:)?Relationship\b([^>]*)\/?>/gi;
    let m;
    while ((m = re.exec(xml))) {
      const a = attrs(m[1]);
      if (/3dmodel$/i.test(a.Type || '') && a.Target) { start = a.Target.replace(/^\/+/, ''); break; }
    }
  }
  if (!byName.has(start)) {
    const any = entries.find((e) => /\.model$/i.test(e.name));
    if (!any) throw new Error('Not a 3MF file: it has no 3D model in it');
    start = any.name.replace(/^\/+/, '');
  }
  const models = new Map();
  const load = async (p) => {
    const key = String(p || start).replace(/^\/+/, '');
    if (models.has(key)) return models.get(key);
    const e = byName.get(key);
    if (!e) throw new Error(`The 3MF file names a part it does not hold: ${key}`);
    const m = parseModel(dec.decode(await e.read()), key);
    models.set(key, m);
    return m;
  };
  const root = await load(start);
  const out = [];
  const seen = new Map();
  const corners = async (path, id, T, depth) => {
    if (depth > 32) throw new Error('The 3MF file\'s components go round in a loop');
    const model = await load(path);
    const obj = model.objects.get(String(id));
    if (!obj) throw new Error(`The 3MF file names object ${id}, which it does not hold`);
    const list = [];
    if (obj.mesh) list.push({ mesh: obj.mesh, T });
    for (const c of obj.components) list.push(...(await corners(c.path || path, c.objectid, mulT(c.transform, T), depth + 1)));
    return list;
  };
  for (const item of root.build) {
    const model = await load(item.path || start);
    const obj = model.objects.get(String(item.objectid));
    if (!obj) throw new Error(`The 3MF build names object ${item.objectid}, which the file does not hold`);
    if (obj.type && !['model', 'solidsupport', 'other'].includes(obj.type)) continue; // supports and surfaces of other kinds stay out
    const pieces = await corners(item.path || start, item.objectid, item.transform, 0);
    const cs = [];
    for (const { mesh, T } of pieces) {
      for (let t = 0; t < mesh.idx.length; t++) {
        const i = mesh.idx[t] * 3;
        const x = mesh.pos[i], y = mesh.pos[i + 1], z = mesh.pos[i + 2];
        if (T) cs.push(x * T[0] + y * T[3] + z * T[6] + T[9], x * T[1] + y * T[4] + z * T[7] + T[10], x * T[2] + y * T[5] + z * T[8] + T[11]);
        else cs.push(x, y, z);
      }
    }
    if (!cs.length) continue;
    const base = obj.name || item.name || `${name} ${out.length + 1}`;
    const k = (seen.get(base) || 0) + 1;
    seen.set(base, k);
    out.push(weldCorners(cs, k > 1 ? `${base} (${k})` : base));
  }
  if (!out.length) throw new Error('The 3MF file has nothing to print in it');
  return { objects: out, unit: unitOf3MF(root.unit) };
}

/**
 * Meshes as a 3MF file. unit: the file's unit (mm, cm, in, ft, m; numbers already in it). groups: [{name, members:
 * [mesh numbers]}] made objects of their own (a component and its bodies); meshes in no group are build items alone.
 */
export function write3MF(meshes, { unit = 'mm', groups = [], name = 'AlmostCAD' } = {}) {
  const num = (x) => String(Number(x.toPrecision(9)));
  const objs = [];
  let id = 1;
  const ids = meshes.map(() => id++);
  meshes.forEach((m, k) => {
    const verts = [];
    for (let i = 0; i < m.pos.length; i += 3) verts.push(`<vertex x="${num(m.pos[i])}" y="${num(m.pos[i + 1])}" z="${num(m.pos[i + 2])}"/>`);
    const tris = [];
    for (let t = 0; t < m.idx.length; t += 3) tris.push(`<triangle v1="${m.idx[t]}" v2="${m.idx[t + 1]}" v3="${m.idx[t + 2]}"/>`);
    objs.push(`<object id="${ids[k]}" type="model" name="${xmlEsc(m.name || `Body ${k + 1}`)}"><mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh></object>`);
  });
  const inGroup = new Set();
  const items = [];
  for (const g of groups) {
    const members = (g.members || []).filter((k) => k >= 0 && k < meshes.length && !inGroup.has(k));
    if (!members.length) continue;
    members.forEach((k) => inGroup.add(k));
    const gid = id++;
    objs.push(`<object id="${gid}" type="model" name="${xmlEsc(g.name || 'Component')}"><components>${members.map((k) => `<component objectid="${ids[k]}"/>`).join('')}</components></object>`);
    items.push(gid);
  }
  meshes.forEach((m, k) => { if (!inGroup.has(k)) items.push(ids[k]); });
  const model = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + `<model unit="${UNIT_OUT[unit] || 'millimeter'}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">`
    + `<metadata name="Title">${xmlEsc(name)}</metadata><metadata name="Application">AlmostCAD</metadata>`
    + `<resources>${objs.join('')}</resources><build>${items.map((i) => `<item objectid="${i}"/>`).join('')}</build></model>\n`;
  const types = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>\n';
  const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n';
  return makeZip([{ name: '[Content_Types].xml', data: types }, { name: '_rels/.rels', data: rels }, { name: '3D/3dmodel.model', data: model }]);
}

// ------------------------------------------------------------------ any of them
/** A mesh file read by its extension. unit: the file's own (3MF), null when it names none (STL, OBJ). */
export async function readMeshFile(name, bytes) {
  const fmt = formatOf(name);
  const label = String(name ?? '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '') || 'Mesh';
  if (fmt === 'stl') return { format: 'stl', unit: null, ...readSTL(bytes, label) };
  if (fmt === 'obj') return { format: 'obj', unit: null, ...readOBJ(typeof bytes === 'string' ? bytes : dec.decode(bytes), label) };
  if (fmt === '3mf') {
    if (typeof bytes === 'string') throw new Error('A 3MF file must be read as bytes');
    return { format: '3mf', ...(await read3MF(bytes, label)) };
  }
  throw new Error(`${name} is not a mesh AlmostCAD reads (STL, OBJ or 3MF)`);
}

// ------------------------------------------------------------------ kept in the design
export function bytesToB64(u8) {
  const CH = 0x8000;
  let s = '';
  for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
  return btoa(s);
}
export function b64ToBytes(b64) {
  const s = atob(String(b64 || ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** What a design keeps of an inserted mesh file: its meshes as they were read (file units), in one JSON text. */
export function packMeshes({ format, unit = null, objects }) {
  return JSON.stringify({
    acmesh: 1, format, unit,
    objects: objects.map((m) => ({ name: m.name, pos: bytesToB64(new Uint8Array(m.pos.buffer, m.pos.byteOffset, m.pos.byteLength)), idx: bytesToB64(new Uint8Array(m.idx.buffer, m.idx.byteOffset, m.idx.byteLength)) })),
  });
}

export function unpackMeshes(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('The mesh kept in this design is damaged'); }
  if (!d || d.acmesh !== 1 || !Array.isArray(d.objects)) throw new Error('The mesh kept in this design is damaged');
  return {
    format: d.format || null, unit: Object.hasOwn(LENGTH_UNITS, d.unit) ? d.unit : null,
    objects: d.objects.map((o) => {
      const pb = b64ToBytes(o.pos), ib = b64ToBytes(o.idx);
      const pos = new Float32Array(pb.buffer, 0, pb.length >> 2), idx = new Uint32Array(ib.buffer, 0, ib.length >> 2);
      for (let i = 0; i < idx.length; i++) if (idx[i] * 3 >= pos.length) throw new Error('The mesh kept in this design is damaged');
      return { name: String(o.name || 'Mesh'), pos, idx };
    }),
  };
}
