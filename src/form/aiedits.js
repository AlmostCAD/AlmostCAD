// (0.113.0 c119t) The AI control's form words, pure (Node-tested in test/automation.test.mjs): a primitive's cage from
// the tool's words, the edits done in turn by vertex / edge / face numbers, a cage read back. The tool itself is
// src/automation/form.js.
import * as C from './cage.js';

export const fail = (m) => { throw Object.assign(new Error(m), { userInput: true }); };
const PLANES = {
  XY: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] },
  XZ: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] },
  YZ: { o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] },
};
const AXES = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const num = (v, d) => (v === undefined || v === null ? d : Number.isFinite(+v) ? +v : fail(`"${v}" is not a number (inches, degrees or a count)`));

/** A primitive's cage from the tool's words. */
export function primitiveCage(o) {
  const s = o.size || {}, n = o.faces || {};
  const pl = PLANES[String(o.plane || 'XY').toUpperCase()] || fail('plane: XY, XZ or YZ');
  const c = o.center ? o.center.map((v) => num(v, 0)) : [0, 0, 0];
  const frame = { ...pl, o: c };
  const sym = o.symmetry || 'none';
  const mirror = new Set((o.mirror || ['x']).map((x) => String(x).toLowerCase()));
  const ms = sym === 'mirror' ? { x: mirror.has('x'), y: mirror.has('y'), z: mirror.has('z') } : null;
  // 0.116.0 m116: sizes of 0 or less (a negative box, a sphere of 0) refused with the size named
  const DEF = { box: { l: 4, w: 4, h: 4 }, plane: { l: 6, w: 4 }, cylinder: { d: 4, h: 4 }, sphere: { d: 4 }, torus: { d1: 6, d2: 2 }, quadball: { d: 4 } }[o.primitive];
  if (DEF) { const sz = Object.fromEntries(Object.entries(DEF).map(([k, d]) => [k, num(s[k], d)])); const bad = C.primitiveProblem(o.primitive, sz); if (bad) fail(`size: ${bad}`); }
  switch (o.primitive) {
    case 'box': return C.boxCage({ l: num(s.l, 4), w: num(s.w, 4), h: num(s.h, 4), nl: num(n.l, 2), nw: num(n.w, 2), nh: num(n.h, 2), frame, sym: ms });
    case 'plane': return C.planeCage({ l: num(s.l, 6), w: num(s.w, 4), nl: num(n.l, 4), nw: num(n.w, 4), frame, sym: ms });
    case 'cylinder': return C.cylinderCage({ d: num(s.d, 4), h: num(s.h, 4), nd: num(n.d, 8), nh: num(n.h, 2), frame, sym: sym === 'circular' });
    case 'sphere': return C.sphereCage({ d: num(s.d, 4), nlong: num(n.long, 8), nlat: num(n.lat, 4), frame, sym: sym === 'circular' });
    case 'torus': return C.torusCage({ d1: num(s.d1, 6), d2: num(s.d2, 2), n1: num(n.d1, 8), n2: num(n.d2, 6), frame, sym: sym === 'circular' });
    case 'quadball': return C.quadballCage({ d: num(s.d, 4), span: num(n.span, 2), frame, sym: sym === 'mirror' });
    default: return fail('primitive: box, plane, cylinder, sphere, torus or quadball');
  }
}

/** The cage with each edit done in turn (the tool's "edits"). */
export function applyEdits(cage, edits = []) {
  let c = cage;
  const verts = (e) => {
    const out = C.selVerts(c, { verts: e.vertices || [], edges: keys(e.edges), faces: e.faces || [] });
    for (const i of out) if (!(i >= 0 && i < c.v.length)) fail(`vertex ${i} does not exist (the form has ${c.v.length})`);
    return [...out];
  };
  const keys = (list) => (list || []).map((p) => {
    if (!Array.isArray(p) || p.length !== 2) fail('an edge is a pair of vertex numbers, e.g. [0, 3]');
    const k = C.ek(p[0], p[1]);
    if (!C.edgesOf(c).includes(k)) fail(`there is no edge between vertices ${p[0]} and ${p[1]}`);
    return k;
  });
  const faces = (list) => { for (const f of list || []) if (!(f >= 0 && f < c.f.length)) fail(`face ${f} does not exist (the form has ${c.f.length})`); return list || []; };
  const sym = (sel) => C.symExpand(c, sel);
  (edits || []).forEach((e, k) => {
    try {
      switch (e.op) {
        case 'move': {
          const d = (e.by || [0, 0, 0]).map((v) => num(v, 0));
          c = C.transformVerts(c, verts(e), C.moveBy(d), e.soft ? { radius: num(e.soft, 0), type: e.falloff || 'smooth' } : null);
          break;
        }
        case 'turn': {
          const ids = verts(e);
          const H = C.handles(c);
          const ctr = e.about ? e.about.map((v) => num(v, 0)) : ids.reduce((s, i) => s.map((x, q) => x + H[i][q] / ids.length), [0, 0, 0]);
          c = C.transformVerts(c, ids, C.turnBy(ctr, AXES[String(e.axis || 'Z').toUpperCase()] || fail('axis: X, Y or Z'), num(e.angle, 0) * Math.PI / 180));
          break;
        }
        case 'scale': {
          const ids = verts(e);
          const H = C.handles(c);
          const ctr = e.about ? e.about.map((v) => num(v, 0)) : ids.reduce((s, i) => s.map((x, q) => x + H[i][q] / ids.length), [0, 0, 0]);
          if (!(num(e.s, 1) > 0)) fail('s (the scale) must be greater than zero');
          c = C.transformVerts(c, ids, C.scaleBy(ctr, num(e.s, 1)));
          break;
        }
        case 'crease': case 'uncrease': { const s = sym({ edges: keys(e.edges), verts: e.vertices || [] }); c = C.setCrease(c, { edges: s.edges, verts: s.verts }, e.op === 'crease'); break; }
        case 'insert_edge': c = C.insertEdge(c, sym({ edges: keys([e.edge]) }).edges, num(e.t, 0.5)); break;
        case 'subdivide': c = C.subdivideFaces(c, e.mode === 'exact' ? [] : sym({ faces: faces(e.faces) }).faces, e.mode || 'simple'); break;
        case 'extrude': {
          const r = e.faces?.length ? C.extrudeFaces(c, faces(e.faces)) : C.extrudeEdges(c, keys(e.edges));
          c = C.transformVerts(r.cage, r.verts, C.moveBy((e.by || [0, 0, 0]).map((v) => num(v, 0))));
          break;
        }
        case 'fill_hole': c = C.fillHole(c, keys([e.edge])[0], e.mode || 'star'); break;
        case 'bridge': c = C.bridge(c, { edges: keys(e.a?.edges), faces: faces(e.a?.faces) }, { edges: keys(e.b?.edges), faces: faces(e.b?.faces) }, num(e.segments, 1)); break;
        case 'weld': c = C.weldVertices(c, e.vertices || [], e.mode || 'midpoint', num(e.tol, 0.05)); break;
        case 'unweld': c = C.unweldEdges(c, sym({ edges: keys(e.edges) }).edges); break;
        case 'bevel': c = C.bevelEdges(c, sym({ edges: keys(e.edges) }).edges, num(e.t, 0.25), num(e.segments, 1)); break;
        case 'slide': c = C.slideEdges(c, keys(e.edges), num(e.s, 0.25)); break;
        case 'flatten': c = C.flatten(c, verts(e)); break;
        case 'thicken': c = C.thicken(c, num(e.t, 0.25), { dir: e.dir || 'out', type: e.type || 'sharp' }); break;
        case 'freeze': case 'unfreeze': c = C.setFrozen(c, verts(e), e.op === 'freeze'); break;
        case 'delete': c = C.deleteParts(c, sym({ faces: faces(e.faces), edges: keys(e.edges), verts: e.vertices || [] })); break;
        case 'interpolate': c = C.setMode(c, e.mode === 'control' ? 'control' : 'point'); break;
        case 'make_uniform': c = C.makeUniform(c, num(e.passes, 5)); break;
        case 'make_quads': c = C.makeQuads(c).cage; break;
        case 'repair': c = C.repairCage(c).cage; break;
        case 'symmetry': {
          const kind = e.kind || 'mirror';
          if (kind === 'none') { c = C.clearSymmetry(c); break; }
          if (kind === 'mirror') {
            const pl = typeof e.plane === 'string' ? PLANES[e.plane.toUpperCase()] : e.plane;
            if (!pl?.n) fail('symmetry mirror: plane "XY", "XZ", "YZ" or { "o": [x, y, z], "n": [x, y, z] }');
            const nv = pl.n.map((v) => num(v, 0)), nl = Math.hypot(...nv) || fail('symmetry mirror: the plane\'s n has no length');
            const plane = { o: (pl.o || [0, 0, 0]).map((v) => num(v, 0)), n: nv.map((v) => v / nl) };
            c = e.duplicate ? C.mirrorDuplicate(c, plane) : C.setSymmetry(c, { kind: 'mirror', planes: [...(c.sym?.kind === 'mirror' ? c.sym.planes : []), plane] }).cage;
          } else {
            const d = AXES[String(e.axis || 'Z').toUpperCase()] || fail('symmetry circular: axis X, Y or Z');
            const o = (e.origin || [0, 0, 0]).map((v) => num(v, 0));
            c = e.duplicate ? C.circularDuplicate(c, o, d, num(e.n, 4)) : C.setSymmetry(c, { kind: 'circular', o, d, n: Math.max(2, Math.round(num(e.n, 4))) }).cage;
          }
          break;
        }
        default: fail(`op: one of move, turn, scale, crease, uncrease, insert_edge, subdivide, extrude, fill_hole, bridge, weld, unweld, bevel, slide, flatten, thicken, freeze, unfreeze, delete, interpolate, make_uniform, make_quads, repair, symmetry ("${e.op}" is not)`);
      }
    } catch (err) {
      fail(`edits[${k}] (${e.op}): ${err.message}`);
    }
  });
  return c;
}

/** A form's cage as the tool reads it back. */
export function cageRows(cage, limit = 400) {
  return {
    ...C.cageStats(cage),
    vertex_list: cage.v.slice(0, limit).map((p, i) => ({ i, at: p.map(r4) })),
    face_list: cage.f.slice(0, limit),
    creases: (cage.crease || []).map((k) => C.parseKey(k)),
    ...(cage.v.length > limit ? { vertices_more: cage.v.length - limit } : {}),
  };
}

