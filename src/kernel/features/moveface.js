// Moving faces (#86, Move/Copy with Move Object = Faces): "Move shifts the location of the cylinder and
// does not affect the diameter" - the picked faces go where the move takes them and the body closes up behind them.
//
// What this kernel can do without OpenCascade's defeaturing (not in the replicad build):
// - A FEATURE on a face - a hole, a pocket, a slot, a boss: the picked faces and every face joined to them across an
//   edge of its own outline (a hole's two half-cylinders and its floor, a boss's sides and top) make an island whose
//   edge with the rest of the body runs round inner loops of the faces around it (the hole's circle in the top and the
//   bottom face). The body without it = those faces left out, the loops taken out of the faces around (each rebuilt on
//   its own surface from its outer loop and the loops it keeps), sewn shut. What the feature added (a boss) and what
//   it took away (a hole) are then put back moved: (healed + moved(added)) - moved(taken). Any rigid move: Free Move,
//   Translate, Rotate, Point to Point / Position.
// - A FLAT FACE that is no island (a side of a block, a step's top): moved along its normal as Press Pull does (a move
//   within its own plane changes nothing). Turning such a face is not possible here yet: it says so.
// Anything else is refused with what can be moved.
import { R, V, vec, volumeOf, transformShape, isValidShape } from '../occ.js';
import { prismNamed, nameRebuilt } from '../history.js';

const EPS_VOL = 1e-9;

/** An edge's key for the maps (replicad's hash; isSame decides between edges with the same hash). */
const sameEdge = (a, b) => a.hashCode === b.hashCode && a.isSame(b);

/**
 * The faces of a body and, for each, its outer loop's edges and its inner loops (each a list of edges); the edge ->
 * faces table across the body. Everything returned is replicad objects the caller frees with free().
 */
export function topology(shape) {
  const faces = shape.faces;
  // replicad's outerWire() / innerWires() free the face they are asked on: asked on copies
  const info = faces.map((f) => {
    const ow = f.clone().outerWire();
    const outer = ow.edges;
    ow.delete?.();
    const inner = f.clone().innerWires().map((w) => { const es = w.edges; return { wire: w, edges: es }; });
    return { face: f, outer, inner };
  });
  const byHash = new Map();
  info.forEach((fi, i) => {
    const add = (e, where, loop) => {
      let l = byHash.get(e.hashCode);
      if (!l) byHash.set(e.hashCode, (l = []));
      l.push({ e, face: i, where, loop });
    };
    for (const e of fi.outer) add(e, 'outer', -1);
    fi.inner.forEach((lp, k) => { for (const e of lp.edges) add(e, 'inner', k); });
  });
  /** The faces an edge bounds (other than `but`), with where it sits in each: [{ face, where, loop }]. */
  const across = (e, but) => (byHash.get(e.hashCode) || []).filter((x) => x.face !== but && x.e.isSame(e));
  const free = () => {
    for (const f of faces) f.delete?.();
    for (const fi of info) {
      for (const e of fi.outer) e.delete?.();
      for (const lp of fi.inner) { for (const e of lp.edges) e.delete?.(); lp.wire.delete?.(); }
    }
  };
  return { faces, info, across, free };
}

/**
 * The island of picked faces (indices into `topo.faces`): grown across every edge that lies on the OUTER loop of the
 * face beyond it; an edge on an inner loop of the face beyond is the island's shore. -> { island: Set, shore: Map(face
 * -> Set of inner loop indices to take out) } or null when the island is the whole body or a shore loop is not all
 * shore (the feature reaches the outline of a face around it: a notch at the edge of a plate).
 */
export function islandOf(topo, picked) {
  const island = new Set(picked);
  const queue = [...picked];
  while (queue.length) {
    const i = queue.pop();
    const fi = topo.info[i];
    const edges = [...fi.outer, ...fi.inner.flatMap((lp) => lp.edges)];
    for (const e of edges) {
      for (const x of topo.across(e, i)) {
        if (island.has(x.face)) continue;
        if (x.where === 'outer') { island.add(x.face); queue.push(x.face); }
      }
    }
  }
  if (island.size >= topo.faces.length) return null;
  // the shore: inner loops of the faces around, every edge of each shared with the island
  const shore = new Map();
  for (const i of island) {
    const fi = topo.info[i];
    const edges = [...fi.outer, ...fi.inner.flatMap((lp) => lp.edges)];
    for (const e of edges) {
      for (const x of topo.across(e, i)) {
        if (island.has(x.face)) continue;
        if (x.where !== 'inner') return null;
        if (!shore.has(x.face)) shore.set(x.face, new Set());
        shore.get(x.face).add(x.loop);
      }
    }
  }
  if (!shore.size) return null;
  for (const [j, loops] of shore) {
    for (const k of loops) {
      const lp = topo.info[j].inner[k];
      // every edge of the loop borders the island
      if (!lp.edges.every((e) => topo.across(e, j).some((x) => island.has(x.face)))) return null;
    }
  }
  return { island, shore };
}

/**
 * The body without the island: the faces around rebuilt without their shore loops (each on its own surface from its
 * outer loop and the inner loops it keeps, the loops' sides then put right), sewn shut into a solid. -> replicad Solid.
 */
function healed(topo, isl) {
  const oc = R.getOC();
  const faces = [];
  topo.info.forEach((fi, j) => {
    if (isl.island.has(j)) return;
    const loops = isl.shore.get(j);
    if (!loops) { faces.push(fi.face.clone()); return; }
    const surf = oc.BRep_Tool.Surface(fi.face.wrapped);
    const outer = oc.BRepTools.OuterWire(fi.face.wrapped);
    const mf = new oc.BRepBuilderAPI_MakeFace(surf, outer, true);
    try {
      fi.inner.forEach((lp, k) => { if (!loops.has(k)) mf.Add(lp.wire.wrapped); });
      if (!mf.IsDone()) throw new Error('a face around the moved faces could not be rebuilt');
      const fix = new oc.ShapeFix_Face(mf.Face());
      fix.FixOrientation();
      faces.push(R.cast(fix.Face()));
      fix.delete?.();
    } finally {
      mf.delete?.();
    }
  });
  // sewn into one shell, made a solid facing out (replicad's makeSolid: sewing + ShapeFix_Solid)
  return R.makeSolid(faces);
}

/** Moves the picked faces of one body by the 4x4 move `m` (xform.js's order). -> { shape, how: island | pull | none }. */
export function moveFacesOf(shape, pickedFaces, m, { warn = () => {}, names = null } = {}) {
  const topo = topology(shape);
  try {
    const picked = [];
    for (const pf of pickedFaces) {
      const k = topo.faces.findIndex((f) => f.hashCode === pf.hashCode && f.isSame(pf));
      if (k < 0) throw new Error('A picked face is not on that body any more');
      if (!picked.includes(k)) picked.push(k);
    }
    const isl = islandOf(topo, picked);
    if (isl) {
      const B1 = healed(topo, isl);
      if (!(volumeOf(B1) > EPS_VOL) || !isValidShape(B1)) { B1.delete?.(); throw new Error('The body could not be closed up where the faces were'); }
      // (0.103.0) the faces around, rebuilt without the island, keep their names (found by their surface)
      nameRebuilt(shape, B1);
      // what the feature added (a boss) and took away (a hole), put back moved
      const added = shape.cut(B1);
      const taken = B1.cut(shape);
      let out = B1;
      const step = (next) => { out.delete?.(); out = next; };
      if (volumeOf(added) > EPS_VOL) { const mv = transformShape(added, m); step(out.fuse(mv)); mv.delete?.(); }
      added.delete?.();
      if (volumeOf(taken) > EPS_VOL) { const mv = transformShape(taken, m); step(out.cut(mv)); mv.delete?.(); }
      taken.delete?.();
      return { shape: out, how: 'island', faces: isl.island.size };
    }
    // a flat face that is no island: along its normal, as Press Pull
    if (picked.length !== 1) throw new Error('These faces cannot move together: pick the faces of one hole, pocket, slot or boss, or one flat face');
    const face = topo.faces[picked[0]];
    if (face.geomType !== 'PLANE') throw new Error('This face cannot move: pick the faces of a hole, pocket, slot or boss, or a flat face');
    const turn = [m[0] - 1, m[1], m[2], m[4], m[5] - 1, m[6], m[8], m[9], m[10] - 1].some((x) => Math.abs(x) > 1e-9);
    if (turn) throw new Error('Turning this face is not possible yet: a flat face moves along itself or its normal; turn a hole, pocket, slot or boss');
    const nn = face.normalAt();
    const n = [nn.x, nn.y, nn.z];
    nn.delete?.();
    const t = [m[12], m[13], m[14]];   // xform.js: three.js order, the move in 12..14
    const dn = V.dot(t, n);
    if (Math.abs(dn) < 1e-9) { warn('The move runs along the face: it changes nothing'); return { shape: shape.clone(), how: 'none' }; }
    const tool = names ? prismNamed(face.clone(), V.mul(n, dn), names) : R.basicFaceExtrusion(face.clone(), vec(V.mul(n, dn)));
    return { shape: dn > 0 ? shape.fuse(tool) : shape.cut(tool), how: 'pull', d: dn };
  } finally {
    topo.free();
  }
}
