// Clashes with other trades' models (0.94.0, the shop drawing plan's update 5, part 3b): the duct's clash boxes
// (geometry.js buildModel: model.boxes, oriented boxes in the takeoff's inches - straight duct, fittings, risers, boxes,
// dampers, units) against the elements of the IFC models loaded in (ifcmesh.js), through a bounding volume hierarchy of
// each trade's triangles (three-mesh-bvh, as the 3D view's picking). Pure: Node-tested.
//
//   prepareModel(meshes) -> { trades: [{ trade, geometry, bvh, elem, list }], elements, origin, ... }
//       meshes: ifcMeshes' answer. One geometry a trade (positions from the model's origin), its hierarchy, and `elem`:
//       the element (an index into elements) of each vertex - the hierarchy reorders the triangles, the vertices stay;
//       `list` the trade's elements.
//   packModel(prepared) -> { data, transfer }, unpackModel(data) -> prepared: a worker's model handed over, its
//       hierarchies kept (built once, off the UI thread: ifcmeshWorker.js)
//   elementAt(part, triangle) -> the index into elements of a triangle of a trade's geometry (a pick, a clash)
//   elementGeometry(prepared, k) -> a geometry of element k's own triangles (lit when its clash is picked)
//   clashesOf(boxes, models, { clearance, tolerance, accepted }) -> [clash]
//       models: [{ id, name, prepared, matrix: 16 numbers (column-major: the model's inches from its origin into the
//       takeoff's), trades: Set of trade keys to check (null: all) }]
//       clearance: inches kept clear round the duct (0: only what it hits); tolerance: an overlap no deeper is no clash
//       (1/8": a duct on a slab, a beam's flange touching); accepted: a Set of clash keys the person accepted.
//   clash: { key: '<item key>#<piece>|<model id>|<element guid or id>', item (the duct item's key), piece, kind (the
//            box's), model, element: { index, id,
//            guid, name, ifc, type, tag, trade, storey }, at: [x, y, z] (takeoff inches: the middle of the overlap),
//            size: [u, v, w] (the overlap along the box's own axes), depth (the least of them), hard (it hits; else
//            it is only within the clearance), gap (how far off, when only within the clearance), inside (the duct
//            wholly inside the element), accepted }
//   Deepest first; one a piece and an element (a piece of several boxes keeps its deepest).
//   elementWords(element) -> "W-Wide Flange:W12X26 (beam)": what the CHECKS rows call it
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

/** The model's elements in one geometry a trade, each with its hierarchy. keep: false lets go of each element's own
 *  arrays once they are in their trade's (half the memory: the worker's way; elementGeometry finds them again). */
export function prepareModel(meshes, { keep = true } = {}) {
  const groups = new Map();
  meshes.elements.forEach((e, k) => { if (!groups.has(e.trade)) groups.set(e.trade, []); groups.get(e.trade).push(k); });
  const trades = [];
  for (const [trade, list] of groups) {
    let nv = 0, ni = 0;
    for (const k of list) { nv += meshes.elements[k].positions.length / 3; ni += meshes.elements[k].indices.length; }
    if (!ni) continue;
    const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni), elem = new Uint32Array(nv);
    let v = 0, i = 0;
    for (const k of list) {
      const e = meshes.elements[k];
      pos.set(e.positions, v * 3);
      for (let j = 0; j < e.indices.length; j++) idx[i + j] = e.indices[j] + v;
      elem.fill(k, v, v + e.positions.length / 3);
      v += e.positions.length / 3;
      i += e.indices.length;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setIndex(new THREE.BufferAttribute(idx, 1));
    const bvh = new MeshBVH(geometry, { targetLeafSize: 8 });
    geometry.boundsTree = bvh;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    trades.push({ trade, geometry, bvh, elem, list });
  }
  if (!keep) for (const e of meshes.elements) { delete e.positions; delete e.indices; }
  return { trades, elements: meshes.elements, origin: meshes.origin, storeys: meshes.storeys, unit: meshes.unit, schema: meshes.schema, skipped: meshes.skipped, warnings: meshes.warnings };
}

/** A prepared model as a worker hands it over: { data, transfer } (its arrays moved, not copied). */
export function packModel(P) {
  const transfer = [];
  const trades = P.trades.map((t) => {
    const position = t.geometry.attributes.position.array, ser = MeshBVH.serialize(t.bvh, { cloneBuffers: false });
    transfer.push(position.buffer, ser.index.buffer, t.elem.buffer, ...ser.roots);
    return { trade: t.trade, position, index: ser.index, roots: ser.roots, elem: t.elem, list: t.list };
  });
  const { trades: _, ...rest } = P;
  return { data: { ...rest, trades }, transfer };
}

/** The prepared model a worker handed over, its hierarchies as they were built. */
export function unpackModel(data) {
  const trades = data.trades.map((t) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(t.position, 3));
    const bvh = MeshBVH.deserialize({ version: 1, roots: t.roots, index: t.index, indirectBuffer: null }, geometry, { setIndex: true });
    geometry.boundsTree = bvh;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return { trade: t.trade, geometry, bvh, elem: t.elem, list: t.list };
  });
  return { ...data, trades };
}

/** One element's own triangles (a clash's element lit, a picked one): from its trade's geometry. */
export function elementGeometry(P, k) {
  // (a building's parts - walls, doors, floors - are several in one trade: the element is in one of them)
  const parts = P.trades.filter((t) => t.trade === P.elements[k]?.trade);
  const g = new THREE.BufferGeometry();
  if (!parts.length) return g;
  const out = [];
  for (const part of parts) {
    const idx = part.geometry.index.array, pos = part.geometry.attributes.position.array, elem = part.elem;
    for (let t = 0; t < idx.length; t += 3) {
      if (elem[idx[t]] !== k) continue;
      for (let j = 0; j < 3; j++) { const v = idx[t + j] * 3; out.push(pos[v], pos[v + 1], pos[v + 2]); }
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(out), 3));
  return g;
}

/** The element a triangle of a trade's geometry belongs to. */
export const elementAt = (part, tri) => part.elem[part.geometry.index.array[tri * 3]];

/** A polygon (points in a box's own frame) cut to the box (half sizes h). */
function clipToBox(P, h) {
  let poly = P;
  for (let j = 0; j < 3 && poly.length; j++) {
    for (const s of [1, -1]) {
      const out = [];
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k], b = poly[(k + 1) % poly.length];
        const da = h[j] - s * a[j], db = h[j] - s * b[j];
        if (da >= 0) out.push(a);
        if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
      }
      poly = out;
      if (!poly.length) break;
    }
  }
  return poly;
}
const grow = (r, P) => { for (const q of P) for (let j = 0; j < 3; j++) { if (q[j] < r.lo[j]) r.lo[j] = q[j]; if (q[j] > r.hi[j]) r.hi[j] = q[j]; } };
const region = () => ({ lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });

/** The duct's boxes against the models (see the header). cache: a Map kept between runs - a box and a model checked
 *  before, as they were, are not checked again (an edit changes a few boxes; the reading adds a few at a time). */
export function clashesOf(boxes, models, { clearance = 0, tolerance = 0.125, accepted = null, cache = null } = {}) {
  const found = new Map();
  if (cache && cache.size > 50000) cache.clear();
  for (const md of models) {
    const sigOf = cache ? `${md.id}|${md.serial ?? ''}|${md.matrix.map((v) => Math.round(v * 1e6) / 1e6).join(',')}|${md.trades ? [...md.trades].sort().join(',') : '*'}|${clearance}|${tolerance}` : '';
    for (const b of boxes) {
      const sig = cache ? `${sigOf}|${b.key}#${b.piece ?? 0}|${b.c}|${b.h}|${b.ax}` : '';
      let raw = cache ? cache.get(sig) : null;
      if (!raw) {
        raw = boxAgainst(b, md, { clearance, tolerance });
        if (cache) cache.set(sig, raw);
      }
      const P = md.prepared;
      for (const r of raw) {
        const e = P.elements[r.k];
        const key = `${b.key}#${b.piece ?? 0}|${md.id}|${e.guid || e.id}`;
        const c = {
          key, item: b.key, piece: b.piece ?? 0, kind: b.kind, model: md.id,
          element: { index: r.k, id: e.id, guid: e.guid, name: e.name, ifc: e.ifc, type: e.type, tag: e.tag, trade: e.trade, storey: e.storey },
          at: r.at, size: r.size, depth: r.depth, hard: r.hard, gap: r.gap, inside: r.inside, accepted: !!accepted?.has(key),
        };
        const was = found.get(key);
        // (a piece of several boxes: its deepest; a hit over a near miss)
        if (!was || (c.hard && !was.hard) || (c.hard === was.hard && (c.hard ? c.depth > was.depth : c.gap < was.gap))) found.set(key, c);
      }
    }
  }
  return [...found.values()].sort((x, y) => (y.hard - x.hard) || (y.depth - x.depth) || (x.gap - y.gap) || (x.key < y.key ? -1 : 1));
}

const _toModel = new THREE.Matrix4(), _frame = new THREE.Matrix4(), _frameInv = new THREE.Matrix4();
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _corner = new THREE.Vector3(), _mid = new THREE.Vector3();
const _big = new THREE.Box3();
// (a ray off the axes, so it does not run along an edge)
const RAY_DIR = new THREE.Vector3(0.5771, 0.5779, 0.5774).normalize();

/** One box against one model: [{ k (the element), hard, inside, size, at, depth, gap }]. */
function boxAgainst(b, md, { clearance, tolerance }) {
  const out = [];
  const P = md.prepared;
  _toModel.fromArray(md.matrix).invert();
  _X.fromArray(b.ax[0]); _Y.fromArray(b.ax[1]); _Z.fromArray(b.ax[2]);
  _frame.makeBasis(_X, _Y, _Z).setPosition(b.c[0], b.c[1], b.c[2]).premultiply(_toModel);
  _frameInv.copy(_frame).invert();
  const h = b.h, hg = [h[0] + clearance, h[1] + clearance, h[2] + clearance];
  // the box (with its clearance) in the model's frame, as an axis box first
  _big.makeEmpty();
  for (const su of [-1, 1]) for (const sv of [-1, 1]) for (const sw of [-1, 1]) _big.expandByPoint(_corner.set(su * hg[0], sv * hg[1], sw * hg[2]).applyMatrix4(_frame));
  _mid.set(0, 0, 0).applyMatrix4(_frame);
  const report = (k, R, kind) => {
    let size, at, gap = 0;
    if (kind === 'inside') { size = [2 * h[0], 2 * h[1], 2 * h[2]]; at = b.c.slice(); }
    else {
      size = [0, 1, 2].map((j) => R.hi[j] - R.lo[j]);
      const m = [0, 1, 2].map((j) => (R.lo[j] + R.hi[j]) / 2);
      at = [0, 1, 2].map((j) => b.c[j] + m[0] * b.ax[0][j] + m[1] * b.ax[1][j] + m[2] * b.ax[2][j]);
      if (kind === 'near') gap = Math.hypot(...[0, 1, 2].map((j) => Math.max(0, R.lo[j] - h[j], -h[j] - R.hi[j])));
    }
    const hard = kind !== 'near';
    out.push({ k, hard, inside: kind === 'inside', size, at, depth: hard ? Math.min(...size) : 0, gap });
  };
  const some = (R) => R.hi[0] >= R.lo[0];
  for (const part of P.trades) {
    if (md.trades && !md.trades.has(part.trade)) continue;
    if (!part.geometry.boundingBox.intersectsBox(_big)) continue;
    const per = new Map();
    const idx = part.geometry.index.array;
    part.bvh.shapecast({
      intersectsBounds: (bx) => bx.intersectsBox(_big),
      intersectsTriangle: (tri, ti) => {
        _a.copy(tri.a).applyMatrix4(_frameInv); _b.copy(tri.b).applyMatrix4(_frameInv); _c.copy(tri.c).applyMatrix4(_frameInv);
        const inBig = clipToBox([[_a.x, _a.y, _a.z], [_b.x, _b.y, _b.z], [_c.x, _c.y, _c.z]], hg);
        if (inBig.length < 3) return false;
        const k = part.elem[idx[ti * 3]];
        if (!per.has(k)) per.set(k, { hard: region(), near: region() });
        const r = per.get(k);
        const inBox = clearance > 0 ? clipToBox(inBig, h) : inBig;
        if (inBox.length >= 3) grow(r.hard, inBox); else grow(r.near, inBig);
        return false;
      },
    });
    for (const [k, r] of per) {
      // (an overlap no deeper than the tolerance only touches: within the clearance, 0 off, when there is one)
      if (some(r.hard) && Math.min(...[0, 1, 2].map((j) => r.hard.hi[j] - r.hard.lo[j])) > tolerance) report(k, r.hard, 'hard');
      else if (clearance > 0 && some(r.hard)) report(k, r.hard, 'near');
      else if (clearance > 0 && some(r.near)) report(k, r.near, 'near');
    }
    // (wholly inside an element, no face of it near: a ray from the box's middle crosses its faces an odd number of
    // times, the middle inside its box)
    if (!part.geometry.boundingBox.containsPoint(_mid)) continue;
    const counts = new Map();
    for (const x of part.bvh.raycast(new THREE.Ray(_mid.clone(), RAY_DIR), THREE.DoubleSide)) {
      const k = part.elem[idx[x.faceIndex * 3]];
      if (!per.has(k)) counts.set(k, (counts.get(k) || 0) + 1);
    }
    const w = [_mid.x + P.origin[0], _mid.y + P.origin[1], _mid.z + P.origin[2]];
    for (const [k, n] of counts) {
      const eb = P.elements[k].box;
      if (n % 2 === 1 && w[0] > eb.min[0] && w[0] < eb.max[0] && w[1] > eb.min[1] && w[1] < eb.max[1] && w[2] > eb.min[2] && w[2] < eb.max[2]) report(k, null, 'inside');
    }
  }
  return out;
}

// what an element is, in the shop's words (the CHECKS rows, the AI's answers)
const IFC_WORDS = {
  IFCBEAM: 'beam', IFCBEAMSTANDARDCASE: 'beam', IFCCOLUMN: 'column', IFCCOLUMNSTANDARDCASE: 'column', IFCMEMBER: 'member', IFCMEMBERSTANDARDCASE: 'member',
  IFCPLATE: 'plate', IFCPLATESTANDARDCASE: 'plate', IFCSLAB: 'slab', IFCSLABSTANDARDCASE: 'slab', IFCFOOTING: 'footing', IFCPILE: 'pile', IFCROOF: 'roof',
  IFCSTAIR: 'stair', IFCSTAIRFLIGHT: 'stair', IFCRAMP: 'ramp', IFCRAMPFLIGHT: 'ramp', IFCWALL: 'wall', IFCWALLSTANDARDCASE: 'wall', IFCCURTAINWALL: 'curtain wall',
  IFCDOOR: 'door', IFCWINDOW: 'window', IFCCOVERING: 'covering', IFCRAILING: 'railing', IFCCHIMNEY: 'chimney', IFCPIPESEGMENT: 'pipe', IFCPIPEFITTING: 'pipe fitting',
  IFCVALVE: 'valve', IFCPUMP: 'pump', IFCTANK: 'tank', IFCSANITARYTERMINAL: 'plumbing fixture', IFCFIRESUPPRESSIONTERMINAL: 'sprinkler head',
  IFCCABLECARRIERSEGMENT: 'cable tray or conduit', IFCCABLECARRIERFITTING: 'cable tray or conduit fitting', IFCCABLESEGMENT: 'cable', IFCLIGHTFIXTURE: 'light fixture',
  IFCLAMP: 'lamp', IFCJUNCTIONBOX: 'junction box', IFCELECTRICDISTRIBUTIONBOARD: 'panel', IFCDISTRIBUTIONBOARD: 'panel', IFCDUCTSEGMENT: 'duct', IFCDUCTFITTING: 'duct fitting',
  IFCAIRTERMINAL: 'air device', IFCAIRTERMINALBOX: 'VAV box', IFCDAMPER: 'damper', IFCUNITARYEQUIPMENT: 'unit', IFCFAN: 'fan', IFCFLOWSEGMENT: 'segment',
  IFCFLOWFITTING: 'fitting', IFCFLOWTERMINAL: 'terminal', IFCFLOWCONTROLLER: 'valve or damper', IFCENERGYCONVERSIONDEVICE: 'equipment', IFCFLOWMOVINGDEVICE: 'pump or fan',
  IFCDISCRETEACCESSORY: 'accessory', IFCBUILDINGELEMENTPROXY: 'element', IFCFURNISHINGELEMENT: 'furniture', IFCFURNITURE: 'furniture',
};
/** An element in words: its name or type (a model's "Family:Type:id" without the id) and what it is: "W-Wide Flange:W12X26 (beam)". */
export function elementWords(e) {
  const word = IFC_WORDS[e?.ifc] || String(e?.ifc || 'element').replace(/^IFC/, '').toLowerCase();
  const label = String(e?.name || e?.type || '').replace(/:\d+$/, '').trim();
  return label ? (label.toLowerCase().includes(word) ? label : `${label} (${word})`) : `a ${word}`;
}

/** The matrix that takes a model's inches (from its origin) into the takeoff's, by the design's Export IFC placement:
 *  the IFC's world is the takeoff turned by `turn` (degrees counter-clockwise about its 0,0), moved by `offset`
 *  ([x, y, z] inches) and raised by the level's `elevation`, so the takeoff is that undone. */
export function modelMatrix(origin, { offset = [0, 0, 0], turn = 0, elevation = 0 } = {}) {
  const m = new THREE.Matrix4().makeRotationZ((-turn * Math.PI) / 180);
  m.multiply(new THREE.Matrix4().makeTranslation(origin[0] - offset[0], origin[1] - offset[1], origin[2] - offset[2] - elevation));
  return m.toArray();
}
