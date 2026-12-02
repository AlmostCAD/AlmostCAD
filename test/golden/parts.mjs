// The golden parts: the shop's kinds of geometry as feature lists the kernel builds, each with what is measured of it.
// tools/kernel-golden.mjs records their numbers (test/golden/kernel-parts.json) and writes each as STEP
// (test/golden/step/<name>.step) for another kernel to be tried on; test/kernel-golden.test.mjs checks the engine
// still makes the same parts. A kernel swap (OCCT 8 through occt-wasm, SMLib, a native addon) must pass this file.
import { handlers } from '../../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../../src/kernel/occ.js';
import { FITTINGS, fittingDefaults, geomSpec, gaugeT, apiType, sizeText } from '../../src/duct/catalog.js';
import { threadSpec } from '../../src/parts/threads.js';
import { packMeshes } from '../../src/io/meshfiles.js';

const XY = ORIGIN_FRAMES.XY;
const eq = (a, b, t = 1e-6) => Math.abs(a - b) < t;

export const rect = (w, h, x0 = 0, y0 = 0) => ({ outer: [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] }], holes: [] });
export const circle = (r, c = [0, 0]) => [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];
const poly = (pts) => ({ outer: pts.map((p, i) => ({ type: 'line', a: p, b: pts[(i + 1) % pts.length] })), holes: [] });
const ext = (id, region, d1, extra = {}) => ({ id, type: 'extrude', profiles: [{ frame: XY, region }], mode: 'one', ext1: 'distance', d1, op: 'new', ...extra });

/** A reference to the first edge / face of a body (in the state after feature `index`) the predicate picks. */
export const edgeRef = (index, body, pred) => {
  const { edges } = handlers.topoSigs({ index, bodyId: body });
  const k = edges.findIndex(pred);
  if (k < 0) throw new Error(`golden: edge not found on ${body}`);
  return { kind: 'edge', body, sig: edges[k] };
};
export const faceRef = (index, body, pred) => {
  const { faces } = handlers.topoSigs({ index, bodyId: body });
  const k = faces.findIndex(pred);
  if (k < 0) throw new Error(`golden: face not found on ${body}`);
  return { kind: 'face', body, sig: faces[k] };
};

const T = 0.0598, RB = 0.0598, K = 0.44;
export const SHEET_RULE = { name: 'Galvanized 16 ga', T, K, R: RB, reliefShape: 'round', reliefW: T, reliefD: T * 0.5, cornerShape: 'none', cornerSize: 0.25, miterGap: T, hemGap: 0.01 };

/** Kernel payload for a duct fitting (what the resolver sends). */
function duct(id, fit, v, place, extra = {}) {
  const o = { ...fittingDefaults(fit), ...(extra.opts || {}) };
  return {
    id, type: 'duct', fit, api: apiType(fit, v, o), family: FITTINGS[fit].family, label: `${FITTINGS[fit].short} ${sizeText(fit, v)}`,
    spec: geomSpec(fit, v, o, gaugeT(o.material, o.gauge)), conn: { a: o.endA, b: o.endB, c: o.endC, d: o.endD }, flange: { a: o.flangeA, b: o.flangeB },
    display: { tdc: 1.375, tdf: 1, ductmate: 1.375 }, place, roll: extra.roll || 0, cutHost: extra.cutHost !== false,
  };
}

/**
 * Each part: { name, what, features: async () => [feature...] } - `features` may build earlier features to pick edges
 * and faces (it runs with the engine truncated to nothing). Inches.
 */
/** (0.113.0 c114i) An L-shaped block 1/2 thick as a closed mesh, kept the way the design keeps an inserted mesh. */
function lBlockMesh() {
  const L = [[0, 0], [3, 0], [3, 1], [1, 1], [1, 2], [0, 2]], t = 0.5, n = L.length;
  const pos = [...L.flatMap(([x, y]) => [x, y, 0]), ...L.flatMap(([x, y]) => [x, y, t])];
  const idx = [];
  for (let k = 1; k + 1 < n; k++) { idx.push(0, k + 1, k); idx.push(n, n + k, n + k + 1); }
  for (let k = 0; k < n; k++) { const a = k, b = (k + 1) % n; idx.push(a, b, n + b, a, n + b, n + a); }
  return packMeshes({ format: 'stl', unit: null, objects: [{ name: 'L Block', pos: new Float32Array(pos), idx: new Uint32Array(idx) }] });
}

export const PARTS = [
  {
    name: 'plate-holes', what: 'an 8 x 4 x 1/2 plate with four 1/2" through holes and a 1" counterbore on one',
    features: async () => [
      ext('a', rect(8, 4, -4, -2), 0.5),
      { id: 'h', type: 'hole', points: [[-3, -1], [3, -1], [-3, 1]].map(([x, y]) => ({ p: [x, y, 0.5], d: [0, 0, -1] })), dia: 0.5, through: true, kind: 'simple' },
      { id: 'cb', type: 'hole', points: [{ p: [3, 1, 0.5], d: [0, 0, -1] }], dia: 0.5, through: true, kind: 'counterbore', cbDia: 1, cbDepth: 0.25 },
    ],
  },
  {
    name: 'bracket-fillet', what: 'an L bracket (3 x 3 x 2, 1/4 thick) with a 1/4 fillet inside the corner and a 1/8 chamfer outside',
    features: async () => {
      const L = ext('a', poly([[0, 0], [3, 0], [3, 0.25], [0.25, 0.25], [0.25, 3], [0, 3]]), 2);
      await run([L]);
      const inner = edgeRef(0, 'a', (e) => e.t === 'LINE' && eq(e.s[0], 0.25) && eq(e.s[1], 0.25) && eq(e.e[0], 0.25) && eq(e.e[1], 0.25));
      const outer = edgeRef(0, 'a', (e) => e.t === 'LINE' && eq(e.s[0], 0) && eq(e.s[1], 0) && eq(e.e[0], 0) && eq(e.e[1], 0));
      return [L, { id: 'f', type: 'fillet', edges: [inner], r: 0.25 }, { id: 'c', type: 'chamfer', edges: [outer], d: 0.125 }];
    },
  },
  {
    name: 'shelled-box', what: 'a 6 x 4 x 3 box shelled open at the top, 1/8 walls',
    features: async () => {
      const box = ext('a', rect(6, 4), 3);
      await run([box]);
      const top = faceRef(0, 'a', (f) => eq(f.c[2], 3));
      return [box, { id: 's', type: 'shell', faces: [top], t: 0.125 }];
    },
  },
  {
    name: 'boss-fuse', what: 'a 4 x 4 x 1/2 plate with a 1" boss fused on top and a 3/8 hole through both (a tangent fuse)',
    features: async () => [
      ext('a', rect(4, 4, -2, -2), 0.5),
      { id: 'b', type: 'primitive', shape: 'cylinder', frame: XY, r: 0.5, h: 1.5, center: [0, 0], op: 'join' },
      { id: 'h', type: 'hole', points: [{ p: [0, 0, 1.5], d: [0, 0, -1] }], dia: 0.375, through: true, kind: 'simple' },
    ],
  },
  {
    name: 'reducer-revolve', what: 'a revolved reducer wall (a trapezoid profile turned full circle round Y)',
    features: async () => [
      { id: 'r', type: 'revolve', profiles: [{ frame: XY, region: poly([[4, 0], [4.1, 0], [3.1, 6], [3, 6]]) }], axis: { kind: 'line', o: [0, 0, 0], d: [0, 1, 0] }, mode: 'full', op: 'new' },
    ],
  },
  {
    name: 'pattern-posts', what: 'a 1 x 1 x 2 post in a 3 x 2 rectangular pattern and a 1/2" rod in a circular pattern of 6',
    features: async () => [
      ext('a', rect(1, 1), 2),
      { id: 'p', type: 'pattern', kind: 'rect', bodies: ['a'], dir1: { kind: 'origin', name: 'X' }, n1: 3, s1: 3, extent1: false, dir2: { kind: 'origin', name: 'Y' }, n2: 2, s2: 4, extent2: false },
      ext('rod', { outer: circle(0.25, [6, 0]), holes: [] }, 1),
      { id: 'cp', type: 'pattern', kind: 'circ', bodies: ['rod'], axis: { kind: 'origin', name: 'Z' }, n: 6, full: true },
    ],
  },
  {
    name: 'sheet-box', what: 'a 16 ga sheet body: a 6 x 4 base with two 1" edge flanges folded up',
    features: async () => {
      const base = { id: 'p', type: 'smFlange', profiles: [{ frame: XY, region: rect(6, 4) }], rule: SHEET_RULE, side: 'one', op: 'new' };
      await run([base]);
      const topEdge = (pred) => (e) => e.t === 'LINE' && eq(e.s[2], T) && eq(e.e[2], T) && pred(e);
      const e1 = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
      const e2 = edgeRef(0, 'p', topEdge((x) => eq(x.s[1], 4) && eq(x.e[1], 4)));
      const fl = (id, edges) => ({ id, type: 'smFlange', edges, rule: SHEET_RULE, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } });
      return [base, fl('f1', [e1]), fl('f2', [e2])];
    },
  },
  {
    // (0.102.0) hem types and Corner Closure
    name: 'sheet-hems', what: 'a 16 ga bracket: the sheet box with its corner closed as an open corner, a teardrop hem under the free end, a double hem on a flange',
    features: async () => {
      const base = { id: 'p', type: 'smFlange', profiles: [{ frame: XY, region: rect(6, 4) }], rule: SHEET_RULE, side: 'one', op: 'new' };
      await run([base]);
      const topEdge = (pred) => (e) => e.t === 'LINE' && eq(e.s[2], T) && eq(e.e[2], T) && pred(e);
      const e1 = edgeRef(0, 'p', topEdge((x) => eq(x.s[0], 6) && eq(x.e[0], 6)));
      const e2 = edgeRef(0, 'p', topEdge((x) => eq(x.s[1], 4) && eq(x.e[1], 4)));
      const fl = (id, edges) => ({ id, type: 'smFlange', edges, rule: SHEET_RULE, height: 1, angle: 90, datum: 'outer', position: 'inside', extent: { type: 'full' } });
      const f = [base, fl('f1', [e1]), fl('f2', [e2])];
      await run(f);
      // the walls' top edges: the flange at x = 6 runs over the end of the one at y = 4 (Overlap 0: an open corner)
      const wallTop = (pred) => edgeRef(2, 'p', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && pred(e));
      f.push({ id: 'cc', type: 'smCorner', rule: SHEET_RULE, edges: [wallTop((e) => eq(e.s[0], 6) && eq(e.e[0], 6)), wallTop((e) => eq(e.s[1], 4) && eq(e.e[1], 4))], alignment: 'overlap', overlap: 0, gap: T, relief: 'default', extents: 'align', transition: 'smooth' });
      await run(f);
      f.push({ id: 'h1', type: 'smHem', rule: SHEET_RULE, edges: [edgeRef(3, 'p', topEdge((x) => eq(x.s[0], 0) && eq(x.e[0], 0)))], hemType: 'teardrop', length: 0.5, gap: 1 / 16, radius: 0.125, position: 'tangent', flip: true });
      await run(f);
      f.push({ id: 'h2', type: 'smHem', rule: SHEET_RULE, edges: [edgeRef(4, 'p', (e) => e.t === 'LINE' && eq(e.s[2], 1) && eq(e.e[2], 1) && eq(e.s[1], 4) && eq(e.e[1], 4))], hemType: 'double', length: 0.5, gap: 1 / 16, setback: T, position: 'tangent' });
      return f;
    },
  },
  {
    // (0.113.0) the Chamfer's Distance and Angle (a 37.5° weld bevel with a land) and a modeled tapped hole
    name: 'weld-bevel-tapped', what: 'a 6" round plate, 1/2 thick, its rim beveled 37.5° down to a 1/16 land, a 3/8-16 tapped (modeled) hole through its center',
    features: async () => {
      const disc = ext('a', { outer: circle(3), holes: [] }, 0.5);
      await run([disc]);
      const rim = edgeRef(0, 'a', (e) => e.t === 'CIRCLE' && eq(e.s[2], 0.5));
      const side = faceRef(0, 'a', (f) => f.t === 'CYLINDRE');
      void side;
      const spec = { ...threadSpec({ type: 'unified', designation: '3/8-16 UNC' }, true), internal: true };
      return [disc,
        { id: 'c', type: 'chamfer', chamferType: 'angle', edges: [rim], d: 0.4375, angle: 37.5, flip: false },
        { id: 'h', type: 'hole', points: [{ p: [0, 0, 0.5], d: [0, 0, -1] }], kind: 'simple', through: true, dia: 0, tap: 'tapped', thread: spec, modeled: true, fullTap: true, threadDepth: 0 }];
    },
  },
  {
    name: 'duct-elbow', what: 'a 20 x 12 straight, 24 long, with a 90 radius elbow on its end',
    features: async () => [
      duct('s1', 'straight', { W: 20, D: 12, L: 24 }, { o: [0, 0, 0], z: [1, 0, 0] }),
      duct('e1', 'radiusElbow', { W: 20, D: 12, throat: 4, angle: 90, leg: 0 }, { attach: { body: 's1', end: 'b' } }),
    ],
  },
  // --- 0.113.0 c113p --- tube along a bend (Pipe), a gusset (Rib) and a feature pattern of a hole (Identical)
  {
    name: 'pipe-rib-pattern', what: 'a 1" tube (1/8 wall) along a line, a 3" radius quarter bend and a line; a 12 x 4 x 1/2 plate with a 1/2" post braced by a 1/8 rib; a 3/8 hole patterned 4 times as a feature',
    features: async () => [
      { id: 'tube', type: 'pipe', path: [{ type: 'line', a: [0, 10, 0], b: [5, 10, 0] }, { type: 'arc', s: [5, 10, 0], m: [5 + 3 * Math.SQRT1_2, 13 - 3 * Math.SQRT1_2, 0], e: [8, 13, 0] }, { type: 'line', a: [8, 13, 0], b: [8, 18, 0] }], pathEdges: [], section: 'circle', size: 1, hollow: true, wall: 0.125, dist: 1, op: 'new' },
      ext('plate', rect(12, 4, -6, -2), 0.5),
      ext('post', { outer: circle(0.25), holes: [] }, 1.5, { op: 'join' }),
      { id: 'rib', type: 'rib', frame: ORIGIN_FRAMES.XZ, curves: [[{ type: 'line', a: [0.25, 0, 1.2], b: [2, 0, 0.5] }]], thick: 'symmetric', t: 0.125, depth: 'next', op: 'join' },
      { id: 'h', type: 'hole', points: [{ p: [-4, 1, 0.5], d: [0, 0, -1] }], kind: 'simple', through: true, dia: 0.375, depth: 0, tipAngle: 118 },
      { id: 'hp', type: 'pattern', kind: 'rect', objects: 'features', compute: 'identical', feats: [{ id: 'h', type: 'hole', points: [{ p: [-4, 1, 0.5], d: [0, 0, -1] }], kind: 'simple', through: true, dia: 0.375, depth: 0, tipAngle: 118, at: 4 }], dir1: { kind: 'origin', name: 'X' }, n1: 4, s1: 1, extent1: false, dir2: null, n2: 1, s2: 0, skip: ['2.0'] },
    ],
  },
  // --- end 0.113.0 c113p ---
  // --- 0.113.0 c114i --- a mesh (what a 3D print site or scanner gives) made a solid by Convert Mesh
  {
    name: 'mesh-convert', what: 'an L-shaped block 3 x 2 x 1/2 drawn as a 20-triangle mesh, converted to a solid of eight flat faces',
    features: async () => [{ id: 'm', type: 'mesh', data: lBlockMesh(), units: 'in', fileName: 'L Block' }, { id: 'c', type: 'meshsolid', bodies: ['m'] }],
  },
  // --- 0.113.0 c118f --- surface bodies: an L of sheet with a 1/2" bend (an open surface), thickened 14 ga into a solid,
  // a square-to-round surface lofted above it, and the L laid out flat (its flat development)
  {
    name: 'surface-transition', what: 'an open L surface (two 4" legs, a 1/2" radius bend, 6" long) thickened 0.0598 into a solid; a 12" square to 10" round lofted surface 12" tall; the L\'s flat development',
    features: async () => {
      const L = (a, b) => ({ type: 'line', a, b });
      const r = 0.5, s2 = Math.SQRT1_2;
      const prof = [L([0, 0, 4], [0, 0, r]), { type: 'arc', s: [0, 0, r], m: [r - r * s2, 0, r - r * s2], e: [r, 0, 0] }, L([r, 0, 0], [4, 0, 0])];
      const surf = { id: 'L', type: 'surfExtrude', chains: [{ segs: prof, n: [0, -1, 0] }], mode: 'one', d1: 6, op: 'new' };
      await run([surf]);
      const faces = handlers.topoSigs({ index: 0, bodyId: 'L' }).faces.map((sig) => ({ kind: 'face', body: 'L', sig }));
      const sq = [L([-6, -6, 10], [6, -6, 10]), L([6, -6, 10], [6, 6, 10]), L([6, 6, 10], [-6, 6, 10]), L([-6, 6, 10], [-6, -6, 10])];
      return [
        surf,
        { id: 'th', type: 'thicken', faces, t: 0.0598, dir: 'one', op: 'new' },
        { id: 'lo', type: 'surfLoft', sections: [{ chains: [{ segs: sq }] }, { chains: [{ segs: [{ type: 'circle', c: [0, 0, 22], r: 5, n: [0, 0, 1] }] }] }], op: 'new' },
        { id: 'fd', type: 'developSurface', body: 'L' },
      ];
    },
  },
  // --- end 0.113.0 c118f ---
  // --- 0.113.0 c119t --- a Form: a 6 x 4 x 3 box of faces, a corner pulled out and up, its top rim creased, a loop
  // inserted and the top faces pulled out (the cage's smooth surface as patches, sewn into a solid)
  {
    name: 'form-cage', what: 'a freeform body: a 6 x 4 x 3 cage, one corner moved, the top rim creased, an edge loop inserted and the top faces extruded 1"',
    features: async () => {
      const C = await import('../../src/form/cage.js');
      let c = C.boxCage({ l: 6, w: 4, h: 3 });
      const corner = c.v.findIndex((p) => p[0] > 2.99 && p[1] > 1.99 && p[2] > 2.99);
      c = C.transformVerts(c, [corner], C.moveBy([1, 1, 1]));
      const top = C.edgesOf(c).filter((k) => C.parseKey(k).every((i) => c.v[i][2] > 2.99) && C.parseKey(k).some((i) => Math.abs(c.v[i][1]) > 1.99));
      c = C.setCrease(c, { edges: top });
      c = C.insertEdge(c, [C.edgesOf(c).find((k) => C.parseKey(k).every((i) => Math.abs(c.v[i][2] - 1.5) < 1e-9))], 0.5);
      const faces = c.f.map((f, i) => [f, i]).filter(([f]) => f.every((i) => c.v[i][2] > 2.99 && Math.abs(c.v[i][0]) < 3.01 && Math.abs(c.v[i][1]) < 2.01)).map(([, i]) => i).slice(0, 2);
      const ex = C.extrudeFaces(c, faces);
      c = C.transformVerts(ex.cage, ex.verts, C.moveBy([0, 0, 1]));
      return [{ id: 'form', type: 'form', cage: c, accuracy: 'standard' }];
    },
  },
  // --- end 0.113.0 c119t ---
];

/** Evaluates features from scratch (the engine truncated); returns the statuses. */
export async function run(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}

const r6 = (v) => Math.round(v * 1e6) / 1e6;
const v6 = (a) => a.map(r6);

/** Builds a golden part and measures every body of it: { name, status, bodies: [{ id, kind, volume, area, center, bbox, faces, edges, valid }] }. */
export async function measurePart(part) {
  const features = await part.features();
  const status = await run(features);
  const last = features.length - 1;
  const disp = handlers.display({ index: last, quality: 0.5 }).result;
  const bodies = [];
  for (const b of disp.all) {
    const mp = handlers.massProps({ index: last, bodyId: b.id });
    const sg = handlers.topoSigs({ index: last, bodyId: b.id });
    const valid = handlers.checkBody ? handlers.checkBody({ index: last, bodyId: b.id }).valid : null;
    bodies.push({ id: b.id, kind: b.kind, volume: r6(mp.volume), area: r6(mp.area), center: v6(mp.center), bbox: { min: v6(mp.bbox.min), max: v6(mp.bbox.max) }, faces: sg.faces.length, edges: sg.edges.length, valid });
  }
  bodies.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { name: part.name, what: part.what, status: status.map((s) => s.status), messages: status.map((s) => s.message).filter(Boolean), bodies, last };
}
