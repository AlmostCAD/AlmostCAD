// JDCAD geometry engine: owns the OpenCascade kernel and the per-feature model states.
// Used by the Web Worker (worker.js) and directly by Node tests.
import { pointInside } from './features/common.js';
import { initOCC, R, V, ORIGIN_FRAMES, frameFromNormal, toUV, P, bboxOf, bboxUnion, bboxDiag, areaOf, massProps, offsetFrame, keepShapes, heapBytes, isFatal, transformShape, opStats, withReason, isValidShape, cleanedCopy, gateStats } from './occ.js';
import { State } from './state.js';
import { meshBody, transferables } from './mesh.js';
import { transformMesh, copyMesh, unposed, isIdentity, invertRigid, mulMat, applyPoint, applyDir } from './xform.js';
import { faceSignature, edgeSignature, faceScore, edgeScore, bestMatch, faceBrief, transformSig } from './naming.js';
import { SOLID_FEATURES, edgesByBody } from './features/solid.js';
import { filletPaths } from './features/fillet.js';
import { EXTRA_FEATURES } from './features/extra.js';
import { SHEET_FEATURES, panelEdgeInfo } from './sheet/features.js';
import { FRAME_FEATURES, cutListRows } from './frames/features.js';
import { DUCT_FEATURES } from './duct/features.js';
import { PART_FEATURES } from './parts/features.js';
import { MCM_FEATURES, inspectMcm } from './parts/mcmaster.js';
import { readStep, writeStep } from './step.js';
import { unfoldSheet, unfoldOpts } from './sheet/unfold.js';
import { viewFrame, toView, hlrProject, sectionCut, hatchLoops, bodySnaps, anchorPoint, swapped, visibleTargets, bbox2, faceAxis, axisPoint } from './drawing/project.js';
import { threadLines } from './drawing/threads.js';
import { analyzeBodies, interference, partAxis, crashSample, __failPairForTests } from './fab/analyze.js';
import { COMP_FEATURES, compOrigin, compMatrix } from './features/comps.js';
import { JOINT_FEATURES, jointOrigin, jointPlacement, asBuiltRel } from './features/joint.js';
import { LINK_FEATURES, pullBack, refreshLinks } from './features/links.js';
// --- 0.113.0 c113p ---
import * as P113 from './features/patterns.js';
import { SHAPE_FEATURES } from './features/shapes.js';
import { CONSTRUCT_FEATURES } from './features/construct2.js';
import { GEN_FEATURES } from './features/gen.js'; // --- 0.113.0 c117g ---
// --- end 0.113.0 c113p ---
// --- 0.113.0 c119t --- the Form step (a form's control cage made a body)
import { FORM_FEATURES, formCacheStats } from './features/form.js';
// --- end 0.113.0 c119t ---
import { dofLine } from './joints.js';
import { beginJournal, endJournal, WEAK, faceIndex } from './history.js';
// --- 0.113.0 c115r ---
import { DECAL_FEATURES } from './features/decal.js';

const FEATURES = { ...SOLID_FEATURES, ...SHEET_FEATURES, ...FRAME_FEATURES, ...DUCT_FEATURES, ...EXTRA_FEATURES, ...PART_FEATURES, ...MCM_FEATURES, ...COMP_FEATURES, ...JOINT_FEATURES, ...LINK_FEATURES, ...DECAL_FEATURES };
// --- 0.113.0 c113p --- patterns and mirrors of every object type, the new shapes and construction
Object.assign(FEATURES, { pattern: P113.pattern, mirror: P113.mirror }, SHAPE_FEATURES, CONSTRUCT_FEATURES);
// --- 0.113.0 c117g --- generative design's outcome made a body
Object.assign(FEATURES, GEN_FEATURES);
// --- end c117g ---
P113.setFeatureTable(FEATURES, { stateAt: (i) => stateAt(i), resolverFor: (st, ctx) => makeResolver(st, { ctx }), State });
// --- end 0.113.0 c113p ---
Object.assign(FEATURES, FORM_FEATURES); // 0.113.0 c119t

let ready = false;
const base = new State();
const states = []; // states[i] = model state after feature i
const sigCache = new WeakMap(); // shape -> {faces:[sig], edges:[sig]}

// --- 0.113.0 c115d --- exploded drawing views' moved copies of bodies, by the body's shape and its offset
const explodedShapes = new Map();
const stateAt = (i) => (i < 0 ? base : states[Math.min(i, states.length - 1)] || base);
// (0.113.0) the step built at each index and the cosmetic threads it handed back (for drawings), and the design built
// again for drawings with every modeled thread drawn simply: simple[i] = { state, cosmetic } (simpleAt)
const featAt = [];
const cosAt = [];
const simple = [];

let freedShapes = 0; // shapes dropStates has freed (stats)
// tests: the id of a feature that stops the engine whenever it is built (init: it is given to every new engine)
let fatalFeature = null;
let fatal = null;    // an error OpenCascade stopped part way on (isFatal): the engine must not be used again

/** The fatal error seen (a feature's builder ran out of stack or memory), or null. worker.js restarts the engine. */
export const fatalError = () => fatal;

/**
 * Can the engine still work? A tiny box made, moved and measured: after a fatal error caught somewhere inside (a
 * helper that turns failures into "nothing"), every operation fails, and this does too.
 */
export function healthy() {
  if (!ready) return true;
  let b = null, m = null;
  try {
    // a box (makeBaseBox centres it in x and y) moved by (1/2, 1/4, 0): the same size, its corner moved that much
    b = R.makeBaseBox(1, 2, 3);
    m = transformShape(b, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.5, 0.25, 0, 1]);
    const b0 = bboxOf(b), bb = bboxOf(m);
    const size = [1, 2, 3];
    return [0, 1, 2].every((i) => Math.abs(bb.max[i] - bb.min[i] - size[i]) < 1e-6 && Math.abs(b0.max[i] - b0.min[i] - size[i]) < 1e-6)
      && Math.abs(bb.min[0] - b0.min[0] - 0.5) < 1e-6 && Math.abs(bb.min[1] - b0.min[1] - 0.25) < 1e-6 && Math.abs(bb.min[2] - b0.min[2]) < 1e-6;
  } catch {
    return false;
  } finally {
    try { b?.delete?.(); m?.delete?.(); } catch { /* */ }
  }
}

/**
 * Drop the states from `from` on and free at once the shapes only they hold. An OCCT shape is otherwise freed only when
 * its JS wrapper is garbage collected, and a wrapper is a few bytes of JS heap, so the collector has no reason to run:
 * a crash check's hundreds of rebuilds (every moving part made again at each place) grew the WASM heap by gigabytes
 * until the geometry engine broke. A shape a kept state still holds (a body no feature from `from` on changed, the
 * base a moved body was moved from) stays, and so does one a cache keeps (keepShapes). Freeing a wrapper only lets go of
 * its own handle: the geometry another wrapper shares stays alive.
 */
function dropStates(from) {
  const n = states.length;
  from = Math.max(0, from);
  if (from >= n) return 0;
  const kept = new Set();
  const hold = (st) => {
    for (const rec of st.bodies.values()) {
      kept.add(rec.shape);
      if (rec.xform) { kept.add(rec.xform.base); kept.add(rec.xform.shape); }
      if (rec.pose) { kept.add(rec.pose.base); kept.add(rec.pose.shape); }
    }
  };
  hold(base);
  for (let i = 0; i < from; i++) if (states[i]) hold(states[i]);
  const gone = new Set();
  for (let i = from; i < n; i++) {
    const st = states[i];
    if (!st) continue;
    for (const rec of st.bodies.values()) {
      for (const s of [rec.shape, rec.xform?.base, rec.pose?.base]) if (s && !kept.has(s) && !keepShapes.has(s)) gone.add(s);
    }
  }
  states.length = from;
  // (0.113.0) the drawings' simplified builds share shapes with these states: they are made again when asked for
  simple.length = 0;
  featAt.length = Math.min(featAt.length, from); cosAt.length = Math.min(cosAt.length, from);
  let freed = 0;
  for (const s of gone) { try { s.delete?.(); freed++; } catch { /* already freed */ } }
  freedShapes += freed;
  return freed;
}

function scaleOf(state) {
  let bb = null;
  for (const rec of state.bodies.values()) { try { bb = bboxUnion(bb, bboxOf(rec.shape)); } catch { /* */ } }
  return bb ? Math.max(bboxDiag(bb), 1) : 10;
}

function shapeSigs(shape) {
  let c = sigCache.get(shape);
  if (!c) { c = {}; sigCache.set(shape, c); }
  return c;
}
function faceSigs(shape) {
  const c = shapeSigs(shape);
  if (!c.faces) {
    const faces = shape.faces;
    c.faces = faces.map((f) => faceSignature(f, areaOf));
    faces.forEach((f) => f.delete?.());
  }
  return c.faces;
}
function edgeSigs(shape) {
  const c = shapeSigs(shape);
  if (!c.edges) {
    const edges = shape.edges;
    const adj = edgeFaces(shape, edges);
    c.adj = adj; // (which faces each edge joins: a joint origin snaps to a face's own edges)
    const fs = faceSigs(shape);
    c.edges = edges.map((e, k) => {
      const sig = edgeSignature(e);
      // the faces the edge joins (kept with the reference, so a corner never re-attaches to a hole seam)
      sig.f = adj[k].map((fi) => faceBrief(fs[fi]));
      // 0.116.0 m116: a seam is used twice by its one face (a cylinder closing on itself); an open edge of a surface
      // is used once - both have one face, and only the seam is no edge anyone picks
      if (adj[k].length === 1 && adj.seams) { if (adj.seams[k]) sig.seam = true; else sig.open = true; }
      return sig;
    });
    edges.forEach((e) => e.delete?.());
  }
  return c.edges;
}

/** For every edge of a shape, the indices of the faces that use it (a seam: once). */
function edgeFaces(shape, edges) {
  const byHash = new Map();
  edges.forEach((e, k) => {
    const h = e.hashCode;
    if (!byHash.has(h)) byHash.set(h, []);
    byHash.get(h).push(k);
  });
  const adj = edges.map(() => []);
  const seams = new Uint8Array(edges.length); // an edge on the closing line of its face (a cylinder's join)
  const faces = shape.faces;
  const O = R.getOC();
  faces.forEach((f, fi) => {
    const curved = f.geomType !== 'PLANE';
    for (const fe of f.edges) {
      const cands = byHash.get(fe.hashCode) || [];
      const k = cands.length === 1 ? cands[0] : cands.find((x) => edges[x].isSame(fe));
      if (k !== undefined && curved && !seams[k]) { try { if (O.BRep_Tool.IsClosed(O.TopoDS.Edge(fe.wrapped), O.TopoDS.Face(f.wrapped))) seams[k] = 1; } catch (e) { if (isFatal(e)) throw e; } }
      if (k !== undefined && !adj[k].includes(fi)) adj[k].push(fi);
      fe.delete?.();
    }
    f.delete?.();
  });
  adj.seams = seams;
  return adj;
}

/** What OpenCascade could not build, in words: its own C++ exception says nothing a user can read. */
const PLAIN = {
  revolve: 'Revolve failed (does the profile cross its axis?)', sweep: 'Sweep failed (does the path turn tighter than the profile?)',
  loft: 'Loft failed (are the sections in order and alike?)', extrude: 'Extrude failed', fillet: 'Fillet failed (radius too large?)',
  chamfer: 'Chamfer failed (distance too large?)', shell: 'Shell failed', mirror: 'Mirror failed', pattern: 'Pattern failed', hole: 'Hole failed',
};
function plainMessage(f, e) {
  const text = PLAIN[f.type] || `${String(f.type || 'The feature').replace(/^./, (c) => c.toUpperCase())} failed`;
  if (typeof WebAssembly !== 'undefined' && WebAssembly.Exception && e instanceof WebAssembly.Exception) return withReason(text, e);
  if (typeof e === 'number') return text; // an older build throws the C++ exception's address
  // a message that carries the exception's object text: the words before it
  return String(e?.message || e).replace(/:?\s*\[object WebAssembly\.Exception\]/g, '') || 'The feature could not be built';
}

/** The move a machine axis or a component move has put a body in, or null when it stands as made. */
const poseOf = (rec) => (rec?.pose && rec.pose.shape === rec.shape && rec.pose.m && !isIdentity(rec.pose.m, 1e-9) ? rec.pose.m : null);
/** The move a body stands in when a machine axis or a component move holds it, at home too (identity), or null. */
const moveOf = (rec) => (rec?.pose && rec.pose.shape === rec.shape && rec.pose.m ? rec.pose.m : null);
/** A frame {o, x, y, n} moved by a 4x4 matrix. */
const moveFrame = (fr, M) => ({ ...fr, o: applyPoint(M, fr.o), x: applyDir(M, fr.x), y: applyDir(M, fr.y), n: applyDir(M, fr.n) });

/** A body's face names when they are its shape's (worked out by the step that made it), or null. */
const namesOf = (rec) => (rec?.nm && rec.nm.shape === rec.shape && rec.nm.faces ? rec.nm : null);
/** The name a face's name stands for now (a face merged into another is found under the other's name). */
function aliasOf(nm, n) {
  let t = n;
  for (let hop = 0; hop < 8 && nm.alias && Object.hasOwn(nm.alias, t); hop++) t = nm.alias[t];
  return t;
}
/** Each edge of a body as the names of the two faces it joins, in order ('' when either has none): cached with the names. */
function edgeNamesOf(rec) {
  const nm = namesOf(rec);
  if (!nm) return null;
  if (nm.edges && nm.edgesOf === nm.faces) return nm.edges;
  edgeSigs(rec.shape);
  const adj = shapeSigs(rec.shape).adj || [];
  nm.edges = adj.map((fs) => {
    if (fs.length < 1 || fs.length > 2) return null;
    const a = nm.faces[fs[0]], b = nm.faces[fs[fs.length - 1]];
    if (!a || !b || a === WEAK || b === WEAK) return null;
    return a <= b ? [a, b] : [b, a];
  });
  nm.edgesOf = nm.faces;
  return nm.edges;
}
/** The name a pick stores for a face or edge of a body (strings only: kernel-neutral), or null when it has none. */
function nameAt(rec, kind, i) {
  const nm = namesOf(rec);
  if (!nm) return null;
  if (kind === 'face') { const n = nm.faces[i]; return n && n !== WEAK ? n : null; }
  const e = edgeNamesOf(rec)?.[i];
  return e ? e.slice() : null;
}
/** A pick that is gone: the step says which (its name, when it had one). */
const lostError = (kind, ref) => Object.assign(new Error(kind === 'face' ? 'A referenced face was lost' : 'A referenced edge was lost'),
  { lostRef: { kind, body: ref?.body ?? null, ...(ref?.nm ? { nm: ref.nm } : {}) } });
// two candidates this near where the pick was are a tie (the step goes yellow and says so)
const TIE_IN = 1e-5, TIE_SCORE = 1e-6;

/**
 * Reference resolver bound to a state. faceTwins: a face that moved far is still found when exactly one face of the
 * body is its kind facing its way (naming.bestMatch; face appearances ask for it). ctx (a step being built): picks that
 * are gone or tie are written in ctx.lost / ctx.ties, and tryFace / tryEdge drop a pick that is gone.
 *
 * (0.103.0) A pick that stores the name of its face (or of the two faces of its edge) is found by that name, wherever
 * the face went; a name nothing has any more is a pick that is gone (never the nearest look-alike). A face split in
 * pieces gives each its name: the piece nearest where it was picked is taken (two as near: a tie). A pick with no name
 * (made before 0.103.0, or on a face whose making nobody named: an import, a duct fitting) is found by its shape, as it
 * always was.
 */
function makeResolver(state, { faceTwins = false, ctx = null } = {}) {
  const scale = scaleOf(state);
  const bodyOf = (ref) => {
    let rec = state.body(ref.body);
    if (!rec) {
      // body id may have been split (id~n): try siblings
      for (const [id, r] of state.bodies) if (id.split('~')[0] === String(ref.body).split('~')[0]) { rec = r; break; }
    }
    if (!rec) throw Object.assign(new Error('A referenced body no longer exists'), { lostRef: { kind: ref.kind || 'face', body: ref.body ?? null, ...(ref.nm ? { nm: ref.nm } : {}), body_gone: true } });
    return rec;
  };
  // a reference made on a moved part (a machine axis turned it, a component move put it) carries the move it was made
  // in (pm): wherever the part has been moved since (a slider), the face / edge is looked for where that move puts it now
  const wanted = (ref, rec) => {
    if (!ref.pm || !ref.sig) return ref.sig;
    const now = poseOf(rec);
    const rel = now ? mulMat(now, invertRigid(ref.pm)) : invertRigid(ref.pm);
    return isIdentity(rel, 1e-9) ? ref.sig : transformSig(ref.sig, rel);
  };
  const tie = (kind, ref) => { if (ctx && !ctx.ties.some((t) => t.ref === ref)) ctx.ties.push({ kind, ref, body: ref.body ?? null, ...(ref.nm ? { nm: ref.nm } : {}) }); };
  /** Of a family of faces / edges that carry the pick's name: the one nearest where it was picked (and whether two tie). */
  const nearest = (fam, sigs, want, kind) => {
    if (fam.length === 1) return { i: fam[0], tie: false };
    const t = want?.t;
    const same = t ? fam.filter((i) => sigs[i]?.t === t) : fam;
    const pool = same.length ? same : fam;
    const at = (s) => (kind === 'face' ? s?.c : s?.m);
    const w = at(want);
    if (!w) return { i: pool[0], tie: pool.length > 1 };
    const ds = pool.map((i) => ({ i, d: at(sigs[i]) ? V.dist(at(sigs[i]), w) : Infinity })).sort((a, b) => a.d - b.d || a.i - b.i);
    return { i: ds[0].i, tie: ds.length > 1 && ds[1].d - ds[0].d <= TIE_IN };
  };
  /** today's match by shape, with its tie (two candidates scoring the same). */
  const byShape = (want, sigs, scoreFn, opts) => {
    const m = bestMatch(want, sigs, scoreFn, scale, 0.6, opts);
    if (!m) return null;
    let close = 0;
    for (let i = 0; i < sigs.length && close < 2; i++) if (i !== m.index && Math.abs(scoreFn(want, sigs[i], scale) - m.score) <= TIE_SCORE) close++;
    return { index: m.index, tie: close > 0 };
  };
  // which face / edge a reference is (index and signature) without building the shape's face / edge list
  const faceInfo = (ref) => {
    const rec = bodyOf(ref);
    const sigs = faceSigs(rec.shape);
    const nm = typeof ref.nm === 'string' && ref.nm !== WEAK ? namesOf(rec) : null;
    if (nm) {
      const name = aliasOf(nm, ref.nm);
      const fam = [];
      nm.faces.forEach((n, i) => { if (n === name || n === ref.nm) fam.push(i); });
      if (!fam.length) throw lostError('face', ref);
      const r = nearest(fam, sigs, wanted(ref, rec), 'face');
      if (r.tie) tie('face', ref);
      return { bodyId: rec.id, rec, index: r.i, sig: sigs[r.i], how: 'name' };
    }
    let idx = -1;
    if (ref.sig) {
      const m = byShape(wanted(ref, rec), sigs, faceScore, { faceTwins });
      if (!m) throw lostError('face', ref);
      if (m.tie) tie('face', ref);
      idx = m.index;
    } else idx = ref.index;
    if (!sigs[idx]) throw lostError('face', ref);
    return { bodyId: rec.id, rec, index: idx, sig: sigs[idx], how: 'shape' };
  };
  const edgeInfo = (ref) => {
    const rec = bodyOf(ref);
    const sigs = edgeSigs(rec.shape);
    const nm = Array.isArray(ref.nm) && ref.nm.length === 2 ? namesOf(rec) : null;
    if (nm) {
      const names = edgeNamesOf(rec) || [];
      const want = ref.nm.map((n) => aliasOf(nm, n)).sort();
      const raw = ref.nm.slice().sort();
      const fam = [];
      names.forEach((e, i) => { if (e && ((e[0] === want[0] && e[1] === want[1]) || (e[0] === raw[0] && e[1] === raw[1]))) fam.push(i); });
      if (!fam.length) throw lostError('edge', ref);
      const r = nearest(fam, sigs, wanted(ref, rec), 'edge');
      if (r.tie) tie('edge', ref);
      return { bodyId: rec.id, rec, index: r.i, sig: sigs[r.i], how: 'name' };
    }
    let idx = -1;
    if (ref.sig) {
      const m = byShape(wanted(ref, rec), sigs, edgeScore);
      if (!m) throw lostError('edge', ref);
      if (m.tie) tie('edge', ref);
      idx = m.index;
    } else idx = ref.index;
    if (!sigs[idx]) throw lostError('edge', ref);
    return { bodyId: rec.id, rec, index: idx, sig: sigs[idx], how: 'shape' };
  };
  const face = (ref) => {
    const { rec, index: idx, sig } = faceInfo(ref);
    const f = rec.shape.faces[idx];
    if (!f) throw lostError('face', ref);
    return { bodyId: rec.id, rec, face: f, index: idx, sig, name: nameAt(rec, 'face', idx) };
  };
  /** (0.103.0) The names of a found face's edges (in its own edge order: the walls a prism of it makes), null each unnamed. */
  const faceEdgeNames = (r) => {
    const names = edgeNamesOf(r.rec);
    if (!names) return null;
    const body = faceIndex(r.rec.shape.wrapped, 'EDGE'), fe = faceIndex(r.face.wrapped, 'EDGE');
    try { return fe.list.map((e) => { const k = body.index(e); return k >= 0 && names[k] ? names[k].join('|') : null; }); } finally { body.free(); fe.free(); }
  };
  const edge = (ref) => {
    const { rec, index: idx, sig } = edgeInfo(ref);
    const e = rec.shape.edges[idx];
    if (!e) throw lostError('edge', ref);
    // (its name as found now: the same whether the pick was found by its name or by its shape)
    return { bodyId: rec.id, edge: e, index: idx, sig, name: nameAt(rec, 'edge', idx) };
  };
  // a pick of many (a fillet's edges, a flange's, a hem's, a rip's) that is gone is left out and written down: the step
  // builds with the rest and says what it lost
  const dropped = (fn) => (ref) => {
    try { return fn(ref); } catch (e) {
      if (!e?.lostRef || !ctx) throw e;
      ctx.lost.push({ ...e.lostRef, ref });
      return null;
    }
  };
  const vertex = (ref) => ({ point: ref.p });
  const plane = (pref) => {
    if (!pref) throw new Error('Missing plane');
    // a component's origin planes sit where the component is now
    if (pref.kind === 'origin') return pref.comp ? compOrigin(state, pref.comp, 'plane', pref.name) : ORIGIN_FRAMES[pref.name];
    if (pref.kind === 'cplane') {
      const fr = state.planes.get(pref.id);
      if (!fr) throw new Error('Construction plane is missing');
      return fr;
    }
    if (pref.kind === 'frame') return pref.frame;
    if (pref.kind === 'face') {
      const ref = pref.ref || pref;
      const r = face(ref);
      if (r.face.geomType !== 'PLANE') throw new Error('Selected face is not planar');
      // the face's own plane at full precision: a signature is rounded to 1e-6, and on a tilted face a sketch from it
      // sits a hair off the face (a pocket cut from it left a skin over the pocket)
      const s = exactPlane(r.face) || r.sig;
      // a sketch on a moved part's face rides on the part: the face's frame as made, moved with the part (the same on
      // the part wherever a slider puts it). A reference made without the move keeps the frame it always had
      const now = ref.pm ? poseOf(r.rec) : null;
      if (now) return moveFrame(faceFrame(transformSig(s, invertRigid(now))), now);
      return faceFrame(s);
    }
    throw new Error('Unknown plane reference');
  };
  const axisOf = (aref) => {
    if (!aref) throw new Error('Missing axis');
    if (aref.kind === 'origin') return aref.comp ? compOrigin(state, aref.comp, 'axis', aref.name) : { o: [0, 0, 0], d: { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }[aref.name] };
    if (aref.kind === 'caxis') { const a = state.axes.get(aref.id); if (!a) throw new Error('Construction axis is missing'); return a; }
    if (aref.kind === 'line') return { o: aref.o, d: V.norm(aref.d) };
    if (aref.kind === 'edge') {
      const r = edgeInfo(aref.ref || aref);
      const s = r.sig;
      if (s.t === 'CIRCLE') return { o: s.cc, d: s.ax };
      return { o: s.s, d: V.norm(V.sub(s.e, s.s)) };
    }
    if (aref.kind === 'face') {
      const r = faceInfo(aref.ref || aref);
      if (!r.sig.ax) throw new Error('Select a cylindrical face');
      return { o: r.sig.ap, d: r.sig.ax };
    }
    throw new Error('Unknown axis reference');
  };
  return { face, edge, faceInfo, edgeInfo, tryFace: dropped(face), tryEdge: dropped(edge), faceEdgeNames, vertex, plane, axisOf, faceSig: (r) => r.sig, edgeSig: (r) => r.sig, scale };
}

/** A planar face's centre and unit normal at full precision (a signature's are rounded), or null. */
function exactPlane(f) {
  try {
    const c = f.center, n = f.normalAt();
    const out = { t: 'PLANE', c: [c.x, c.y, c.z], n: V.norm([n.x, n.y, n.z]) };
    c.delete?.(); n.delete?.();
    return Number.isFinite(out.c[0]) && Number.isFinite(out.n[0]) ? out : null;
  } catch { return null; }
}

/** Sketch frame for a planar face signature: origin = projection of world origin, x along a world axis. */
function faceFrame(sig) {
  const n = sig.n;
  const d = V.dot(V.sub([0, 0, 0], sig.c), n);
  const o = V.sub([0, 0, 0], V.mul(n, d));
  return frameFromNormal(o, n);
}

/** What naming costs (stats: bodies named, milliseconds). */
const namingStats = { bodies: 0, ms: 0 };

async function evalOne(index, f, store, { prev: from = null, simple: simplified = false } = {}) {
  const prev = from || stateAt(index - 1);
  const state = new State(prev);
  const ctx = { prev, state, f, ref: null, result: { created: [], modified: [], removed: [] }, warnings: [], lost: [], ties: [], picks: null };
  // (0.113.0) a dialog's preview, not a step kept: a builder may show a slow result a quicker way (a modeled thread)
  if (!store && !simplified) ctx.preview = true;
  // (a drawing's build: modeled threads as cosmetic ones)
  if (simplified) ctx.simple = true;
  ctx.ref = makeResolver(state, { ctx });
  const builder = FEATURES[f.type];
  if (!builder) throw new Error(`Unknown feature type "${f.type}"`);
  let status = 'ok', message = '';
  if (f.suppressed) {
    if (store) states[index] = new State(prev);
    return { status: 'suppressed', message: '', result: ctx.result, state: prev };
  }
  // (0.103.0) a step kept in the timeline records how its faces were made, and names them after it is built
  const jr = store ? beginJournal(f.id, prev) : null;
  try {
    // tests: a feature that runs the engine out of stack every time it is built (init fatalFeature)
    if (fatalFeature && f.id === fatalFeature) throw new RangeError('Maximum call stack size exceeded (a test)');
    await builder(ctx);
    xrefGuard(ctx); // 0.113.0 c114j: a linked design's bodies are moved here, never changed
    belongs(ctx);
    // linked copies (#88): what the step did inside a copy is done to the component it shows; then every copy is
    // made again from its component
    pullBack(ctx);
    validityGate(ctx);
    refreshPoses(state);
    refreshLinks(ctx);
    if (jr) nameBodies(ctx, jr);
    if (ctx.warnings.length) { status = 'warn'; message = ctx.warnings.join('\n'); }
    if (ctx.lost.length || ctx.ties.length) status = 'warn';
  } catch (e) {
    console.warn('[feature]', f.type, e);
    if (isFatal(e)) fatal = e;
    status = 'error';
    message = plainMessage(f, e);
    if (store) states[index] = new State(prev);
    // a fillet or chamfer that names the edges that broke it: the body and each edge's index before this step
    const faulty = Array.isArray(e?.faulty) && e.faulty.length ? e.faulty.map(({ body, i }) => ({ body, i })) : null;
    // (and what its words were made from: the app says the size in its own length format)
    const fault = faulty && e?.fault ? e.fault : null;
    // (0.103.0) the picks that are gone: one the step cannot do without, or every one of its picks
    const lost = e?.lostRef ? [...ctx.lost, e.lostRef] : Array.isArray(e?.lostAll) ? e.lostAll : null;
    return { status, message, result: ctx.result, state: prev, ...(faulty ? { faulty } : {}), ...(fault ? { fault } : {}), ...picksOut(ctx, lost) };
  } finally {
    if (jr) { endJournal(); jr.free(); }
  }
  if (store) states[index] = state;
  return { status, message, result: ctx.result, state, ...picksOut(ctx, ctx.lost) };
}

/** The lost / tied picks of an evaluation, as the handlers hand them over. */
const lostOf = (r) => ({ ...(r.lost ? { lost: r.lost } : {}), ...(r.ties ? { ties: r.ties } : {}), ...(r.picks ? { picks: r.picks } : {}) });

/** The picks a step lost or found tied, for the app's words (plain data: kind, body, name; how many it had). */
function picksOut(ctx, lost) {
  const out = {};
  const clean = (x) => ({ kind: x.kind, body: x.body ?? null, ...(x.nm ? { nm: x.nm } : {}), ...(x.body_gone ? { bodyGone: true } : {}) });
  if (lost?.length) out.lost = lost.map(clean);
  if (ctx.ties.length) out.ties = ctx.ties.map(clean);
  if (ctx.picks && (out.lost || out.ties)) out.picks = { ...ctx.picks };
  return out;
}

/**
 * (0.103.0) The names of the faces of every body the step changed (history.js): traced through the step's journal to
 * the faces it came from. A body the step did not touch keeps the names it had.
 */
function nameBodies(ctx, jr) {
  const t0 = performance.now();
  for (const [id, rec] of ctx.state.bodies) {
    if (!rec?.shape || (rec.nm && rec.nm.shape === rec.shape)) continue;
    const was = namesOf(ctx.prev.body(id));
    let nm = null;
    try { nm = jr.namesFor(rec.shape, was); } catch (e) { if (isFatal(e)) throw e; console.warn('[naming]', e); nm = null; }
    rec.nm = { shape: rec.shape, faces: nm ? nm.faces : null, alias: nm?.alias || {} };
    namingStats.bodies++;
  }
  namingStats.ms += performance.now() - t0 + jr.ms;
}

/**
 * The validity gate: every body the feature made or changed is checked the way the kernel checks its own shapes
 * (isValidShape). One that fails is repaired when a cleaned copy passes (cleanedCopy: internal edges a tangent fuse
 * left) and the feature says so; one that cannot be repaired is kept - the design goes on - but the feature carries a
 * warning naming the body, so the bad shape is seen at the step that made it, not at the drawing or the STEP export
 * that trips on it later. Sheet bodies, parts and duct keep their records (only the shape is swapped).
 */
function validityGate(ctx) {
  const t0 = performance.now();
  const ids = new Set([...ctx.result.created, ...ctx.result.modified]);
  for (const id of ids) {
    const rec = ctx.state.body(id);
    if (!rec || !rec.shape) continue;
    if (rec.kind === 'surface') { gateSurfaceBody(ctx, id, rec); continue; } // 0.113.0 c118f: an open shell's own gate
    gateStats.checked++;
    let ok = false;
    try { ok = isValidShape(rec.shape); } catch (e) { if (isFatal(e)) throw e; ok = true; }
    if (ok) continue;
    const clean = cleanedCopy(rec.shape);
    if (clean) {
      gateStats.repaired++;
      ctx.state.setBody(id, { ...rec, shape: clean });
      ctx.warnings.push(`${rec.nameHint || id}: the body came out with loose internal edges and was repaired`);
    } else {
      gateStats.bad++;
      ctx.warnings.push(`${rec.nameHint || id}: the body is not valid after this step (the kernel's own check fails); a later fillet, drawing or STEP export may fail on it`);
    }
  }
  gateStats.ms += performance.now() - t0;
}

/**
 * A feature that changed a posed body (a cut, a hole or a fillet after a machine axis or a component move) keeps its pose:
 * the body as made is its new shape taken back through the pose, so its own drawing still shows it square. (A record a
 * builder copied with { ...rec, shape } carries the old pose, whose shape is no longer the record's.)
 */
function refreshPoses(state) {
  for (const [id, rec] of state.bodies) {
    const p = rec.pose;
    if (!p || !p.m || !rec.shape || p.shape === rec.shape) continue;
    let base = rec.shape;
    if (!isIdentity(p.m)) {
      try { base = transformShape(rec.shape, invertRigid(p.m)); } catch (e) { if (isFatal(e)) throw e; base = null; }
    }
    // (a shape that cannot be taken back is drawn where it stands: no pose)
    state.bodies.set(id, base ? { ...rec, pose: { m: p.m, base, shape: rec.shape } } : { ...rec, pose: null });
  }
}

/**
 * Components: the feature belongs to its component (its sketch / construction moves with it), and a body it made
 * without a component of its own (a builder sets one when the body belongs elsewhere: hardware goes with the part it
 * is in, a piece of a body stays with it) goes into the feature's component.
 */
function belongs(ctx) {
  const f = ctx.f, st = ctx.state;
  const comp = f.comp && st.comps.has(f.comp) ? f.comp : null;
  st.owner.set(f.id, comp);
  for (const id of ctx.result.created) {
    const rec = st.bodies.get(id);
    if (rec && rec.comp === undefined) st.setBody(id, { ...rec, comp });
  }
}

function bodyInfo(rec, state = null) {
  const info = { id: rec.id, kind: rec.kind, meta: rec.meta || {}, nameHint: rec.nameHint || null };
  // a linked copy's body (#88): the copy it is in, the body it shows and the one whose history it is
  if (rec.mirror && rec.id === `${rec.mirror.occ}/${rec.mirror.src}`) info.mirror = { occ: rec.mirror.occ, src: rec.mirror.src, root: rec.mirror.root, T: rec.mirror.Troot };
  // the component it is in (while that component exists)
  if (rec.comp && (!state || state.comps.has(rec.comp))) info.comp = rec.comp;
  // the body it rides on (Move/Copy and machine axes carry it along), while that body exists
  if (rec.anchor && (!state || state.body(rec.anchor))) info.anchor = rec.anchor;
  if (rec.color !== undefined) info.color = rec.color; // library parts show their finish (zinc, black oxide...)
  // a library part's seat and axis (its +Z points out of the material): the exploded view pulls it out along it
  if (rec.meta?.part) {
    const ax = partAxis(rec);
    // a part that went into its hole the other way round (a pin, a self-clinching nut) comes out against its +Z
    if (ax) info.axis = rec.meta.part.inward ? { o: ax.o, z: V.mul(ax.z, -1) } : ax;
  }
  // unfolded sheet bodies carry their bend lines for display
  if (rec.member) info.member = { a: rec.member.a, b: rec.member.b, x: rec.member.x, y: rec.member.y, z: rec.member.z, label: rec.member.label };
  if (rec.unfold?.bends3d) info.unfoldBends = rec.unfold.bends3d.map((b) => ({ center: b.center, start: b.start, end: b.end, up: b.up }));
  return info;
}

const tokens = new WeakMap();
let tokenSeq = 0;
function tokenOf(shape) {
  let t = tokens.get(shape);
  if (!t) { t = ++tokenSeq; tokens.set(shape, t); }
  return t;
}

/** Tests only: the OCCT shape of a body after feature `index`. */
export const __shapeForTests = (index, id) => stateAt(index).body(id)?.shape || null;

const baseMeshes = new WeakMap(); // shape -> Map(quality -> mesh kept in the worker) for bodies that only moved
let crashRun = null; // the crash check under way: each body's place and the overlaps at the study's first place

/** Display mesh of a body: a moved body's base mesh transformed (no tessellation), else a fresh one. */
function bodyMesh(rec, quality) {
  const x = rec.xform;
  if (x && x.shape === rec.shape && x.base) {
    let byQ = baseMeshes.get(x.base);
    if (!byQ) { byQ = new Map(); baseMeshes.set(x.base, byQ); }
    let base = byQ.get(quality);
    if (!base) { base = copyMesh(meshBody(x.base, quality)); byQ.set(quality, base); }
    return transformMesh(base, x.m);
  }
  return meshBody(rec.shape, quality);
}

function displayList(state, ids, quality, known = null) {
  const out = [];
  const transfer = [];
  for (const [id, rec] of state.bodies) {
    if (ids && !ids.includes(id)) continue;
    if (rec.gone) continue; // the history of a component only its linked copies show
    const token = tokenOf(rec.shape);
    if (known && known[id] === token) { out.push({ ...bodyInfo(rec, state), token, same: true }); continue; }
    try {
      const d = bodyMesh(rec, quality);
      out.push({ ...bodyInfo(rec, state), token, mesh: d });
      transfer.push(...transferables(d));
    } catch (e) {
      out.push({ ...bodyInfo(rec, state), token, error: e.message || String(e) });
    }
  }
  return { out, transfer };
}

// ------------------------------------------------------------------ handlers
/**
 * (0.118.0) A part's name as a STEP file can carry it: printable ASCII kept ("LIFTING LUG (2)", "Plate #3, 1/4"), an
 * apostrophe, a backslash or any other character made "_" (the file's strings are quoted with apostrophes and escape
 * with backslashes).
 */
export const stepName = (n) => String(n ?? '').replace(/[^\x20-\x7e]|['\\]/g, '_').trim() || 'Body';

export const handlers = {
  async init({ wasmUrl, fatalFeature: ff = null }) {
    await initOCC(wasmUrl);
    fatalFeature = ff;
    ready = true;
    return { ok: true };
  },

  /** Drop states from index `from` onward (they will be re-evaluated), freeing the shapes only they held. */
  truncate({ from }) {
    const freed = dropStates(Math.max(0, Math.min(from, states.length)));
    return { count: states.length, freed };
  },

  /** How the engine stands: ready, states kept, bodies in the last one, shapes freed so far, the WASM heap (bytes). */
  stats() {
    const last = stateAt(states.length - 1);
    return { ready, states: states.length, bodies: last.bodies.size, freed: freedShapes, heap: heapBytes(), ops: { ...opStats }, gate: { ...gateStats }, names: { ...namingStats }, formCache: { ...formCacheStats } };
  },

  /** Resolve a sketch plane in the state before feature `index`. */
  frame({ index, plane }) {
    const st = stateAt(index - 1);
    const rs = makeResolver(st);
    try {
      return { frame: rs.plane(plane) };
    } catch (e) {
      // (0.103.0) the face a sketch is on is gone: said with its name, the app words it
      if (e?.lostRef) return { frame: null, error: e.message, lost: [{ kind: e.lostRef.kind, body: e.lostRef.body, ...(e.lostRef.nm ? { nm: e.lostRef.nm } : {}) }] };
      throw e;
    }
  },

  async evalFeature({ index, feature }) {
    const r = await evalOne(index, feature, true);
    featAt[index] = feature; cosAt[index] = r.status === 'error' ? [] : r.result.cosmetic || [];
    if (simple.length > index) simple.length = index;
    return { status: r.status, message: r.message, result: r.result, ...(r.faulty ? { faulty: r.faulty } : {}), ...(r.fault ? { fault: r.fault } : {}), ...lostOf(r) };
  },

  /** Evaluate a feature on top of state `index-1` without storing; return display of changed bodies. */
  async preview({ index, feature, quality = 0.7 }) {
    const r = await evalOne(index, feature, false);
    if (r.status === 'error') return { status: 'error', message: r.message, ...(r.faulty ? { faulty: r.faulty } : {}), ...(r.fault ? { fault: r.fault } : {}), ...lostOf(r) };
    const ids = [...new Set([...r.result.created, ...r.result.modified])];
    const { out, transfer } = displayList(r.state, ids, quality);
    // (0.102.0) a corner closure says which corner it found (two bends meeting, or three): its dialog greys the other override
    return { result: { status: r.status, message: r.message, bodies: out, removed: [...r.result.removed, ...r.result.modified], ...(r.result.corner ? { corner: r.result.corner } : {}), ...lostOf(r) }, transfer };
  },

  /** Meshes for bodies in the state after feature `index` (all bodies, or `ids`). */
  display({ index, ids = null, quality = 1, known = null }) {
    const st = stateAt(index);
    const { out, transfer } = displayList(st, ids, quality, known);
    // a component's history only its linked copies show (#88) is listed as gone: the app keeps it out of sight
    const list = [...st.bodies.values()].map((r) => (r.gone ? { ...bodyInfo(r, st), gone: true } : bodyInfo(r, st)));
    const planes = [...st.planes].map(([id, fr]) => ({ id, frame: fr }));
    const axes = [...st.axes].map(([id, a]) => ({ id, ...a }));
    const points = [...st.points].map(([id, p]) => ({ id, p })); // 0.113.0 c113p: construction points
    const comps = [...st.comps.values()].map((c) => ({
      id: c.id, name: c.name, parent: c.parent, m: c.m, ...(c.src ? { src: c.src } : {}),
      // linked copies (#88): a copy shows component `link` (number n); a component inside one shows `mirrorOf`
      ...(c.link ? { link: c.link, n: c.n } : {}), ...(c.mirrorOf ? { mirrorOf: c.mirrorOf, occ: c.occ, ...(c.n ? { n: c.n } : {}) } : {}),
      ...(c.gone ? { gone: true } : {}),
    }));
    return { result: { bodies: out, all: list, planes, axes, points, comps }, transfer };
  },

  /**
   * Signature of a face/edge of a body (for storing a reference). made: of the part as made (its pose undone), as a
   * part's own drawing view shows it (projectView), so a dimension there is anchored where the view drew the edge.
   */
  sig({ index, bodyId, kind, i, made = false }) {
    const st = stateAt(index);
    const rec = st.body(bodyId);
    if (!rec) throw new Error('No such body');
    const shape = made ? unposed(rec) : rec.shape;
    // made on a part that stands moved: the move goes with the reference (pm), so the face / edge is found again after a
    // slider moves the part (the resolver's `wanted`)
    const pm = made ? null : moveOf(rec);
    const extra = pm ? { pm: pm.slice() } : {};
    // (0.103.0) and its name (the face's, or the two faces' of an edge), so the pick follows it through later edits
    const nm = made ? null : nameAt(rec, kind, i);
    if (nm) extra.nm = nm;
    if (kind === 'face') return { sig: faceSigs(shape)[i], ...extra };
    if (kind === 'edge') return { sig: edgeSigs(shape)[i], ...extra };
    throw new Error('bad kind');
  },

  /**
   * (0.103.0) Picks found by their shape (an older design's) given their names: for each item, its refs looked for in
   * the state before step `index`, each answered with the name it stores from now on (null: none, or gone).
   */
  nameRefs({ items }) {
    return {
      names: (items || []).map(({ index, refs }) => {
        const rs = makeResolver(stateAt(index - 1));
        return (refs || []).map((ref) => {
          try {
            const plain = { ...ref, nm: undefined };
            if (ref.kind === 'face') { const r = rs.faceInfo(plain); return nameAt(r.rec, 'face', r.index); }
            if (ref.kind === 'edge') { const r = rs.edgeInfo(plain); return nameAt(r.rec, 'edge', r.index); }
          } catch { /* not found: it keeps no name */ }
          return null;
        });
      }),
    };
  },

  /** (0.103.0) The names of faces / edges of bodies after step `index` (an Edit dialog's picks, named on hover): [nm|null]. */
  pickNames({ index, items }) {
    const st = stateAt(index);
    return { names: (items || []).map((it) => { const rec = st.body(it.bodyId); return rec && Number.isInteger(it.i) ? nameAt(rec, it.kind, it.i) : null; }) };
  },

  /** All face and edge signatures of a body (tests, inspection). */
  topoSigs({ index, bodyId }) {
    const st = stateAt(index);
    const rec = st.body(bodyId);
    if (!rec) throw new Error('No such body');
    const nm = namesOf(rec);
    return { faces: faceSigs(rec.shape), edges: edgeSigs(rec.shape), kind: rec.kind, meta: rec.meta || {}, names: nm ? { faces: nm.faces.slice(), edges: (edgeNamesOf(rec) || []).map((e) => e && e.slice()) } : null };
  },

  /**
   * Resolve a list of refs in a state -> current indices (for highlighting a feature's selections). faceTwins: faces
   * that moved far are found by their kind and facing when only one matches (face appearances).
   */
  resolveRefs({ index, refs, faceTwins = false }) {
    const st = stateAt(index);
    const rs = makeResolver(st, { faceTwins: !!faceTwins });
    return refs.map((ref) => {
      try {
        if (ref.kind === 'face') { const r = rs.face(ref); return { bodyId: r.bodyId, kind: 'face', i: r.index }; }
        if (ref.kind === 'edge') { const r = rs.edge(ref); return { bodyId: r.bodyId, kind: 'edge', i: r.index }; }
      } catch { /* lost */ }
      return null;
    });
  },

  /**
   * The contours a fillet's edges make in the state after feature `index` (the Fillet dialog's Variable tags: where
   * each contour starts and ends, and the points between): [{ body, edges, closed, length, pts }]. Lost refs are left out.
   */
  filletPaths({ index, edges }) {
    const st = stateAt(index);
    const rs = makeResolver(st);
    const ok = [];
    for (const ref of edges || []) { try { rs.edgeInfo(ref); ok.push(ref); } catch { /* lost */ } }
    return { paths: filletPaths(edgesByBody({ ref: rs }, ok), st) };
  },

  /** Frame of a planar face (for sketch-on-face / construction planes). */
  faceFrame({ index, bodyId, i }) {
    const st = stateAt(index);
    const rec = st.body(bodyId);
    const sig = faceSigs(rec.shape)[i];
    if (sig.t !== 'PLANE') throw new Error('Face is not planar');
    return { frame: faceFrame(sig), sig };
  },

  /** Project body edges/faces into a sketch plane -> 2D curves. */
  project({ index, frame, refs }) {
    const st = stateAt(index - 1);
    const rs = makeResolver(st);
    const curves = [];
    for (const ref of refs) {
      try {
        if (ref.kind === 'edge') {
          const r = rs.edge(ref);
          curves.push(...projectEdge(r.edge, frame, ref.key));
        } else if (ref.kind === 'face') {
          const r = rs.face(ref);
          for (const e of r.face.edges) curves.push(...projectEdge(e, frame, ref.key));
        } else if (ref.kind === 'vertex') {
          curves.push({ type: 'point', p: toUV(frame, ref.p), key: ref.key });
        } else if (ref.kind === 'point') {
          // 0.113.0 c113p: a construction point (read where it is now) or a model point projected into the sketch
          const q = ref.ref?.kind === 'cpoint' ? st.points.get(ref.ref.id) : ref.p;
          if (!q) throw new Error('The construction point is missing');
          curves.push({ type: 'point', p: toUV(frame, q), key: ref.key });
        }
      } catch (e) {
        curves.push({ type: 'lost', key: ref.key, error: e.message });
      }
    }
    return { curves };
  },

  /** The kernel's own validity check of a body (the validity gate's question, asked again; geom: with the geometric controls). */
  checkBody({ index, bodyId, geom = false }) {
    const st = stateAt(index);
    const rec = st.body(bodyId);
    if (!rec) throw new Error('No such body');
    return { valid: isValidShape(rec.shape, { geom }) };
  },

  massProps({ index, bodyId }) {
    const st = stateAt(index);
    const rec = st.body(bodyId);
    if (!rec) throw new Error('No such body');
    const mp = massProps(rec.shape);
    let area = 0;
    try { const sp = R.measureShapeSurfaceProperties(rec.shape); area = sp.area; sp.delete?.(); } catch { /* */ }
    return { volume: mp.volume, center: mp.center, area, bbox: bboxOf(rec.shape) };
  },

  /**
   * (0.86.0) Which of these points lie inside a body of the state (ids: only those bodies). A hole drilled from a
   * sketch point looks a little way along its line both ways to tell into the metal from out of it.
   */
  insidePoints({ index, points, ids = null }) {
    const st = stateAt(index);
    const want = ids ? new Set(ids) : null;
    const recs = [...st.bodies.values()].filter((r) => r?.shape?.wrapped && (!want || want.has(r.id)));
    const inside = (points || []).map((p) => recs.some((r) => { try { return pointInside(r.shape, p); } catch { return false; } }));
    return { inside };
  },

  measure({ index, a, b }) {
    const st = stateAt(index);
    const rs = makeResolver(st);
    const toShape = (x) => {
      if (x.kind === 'face') return rs.face(x).face;
      if (x.kind === 'edge') return rs.edge(x).edge;
      if (x.kind === 'body') return st.body(x.body).shape;
      if (x.kind === 'point') return R.makeVertex(x.p);
      throw new Error('bad measure target');
    };
    const sa = toShape(a);
    const out = {};
    if (b) {
      const sb = toShape(b);
      const dq = new R.DistanceTool();
      out.distance = dq.distanceBetween(sa, sb);
      try {
        const [p1, p2] = closestPoints(sa, sb);
        out.p1 = p1; out.p2 = p2;
        out.dx = Math.abs(p2[0] - p1[0]); out.dy = Math.abs(p2[1] - p1[1]); out.dz = Math.abs(p2[2] - p1[2]);
      } catch { /* */ }
      if (a.kind === 'face' && b.kind === 'face') {
        const fa = rs.face(a).sig, fb = rs.face(b).sig;
        if (fa.n && fb.n) out.angle = Math.acos(Math.max(-1, Math.min(1, Math.abs(V.dot(fa.n, fb.n))))) * 180 / Math.PI;
      }
      if (a.kind === 'edge' && b.kind === 'edge') {
        const ea = rs.edge(a).sig, eb = rs.edge(b).sig;
        if (ea.d && eb.d) out.angle = Math.acos(Math.max(-1, Math.min(1, Math.abs(V.dot(ea.d, eb.d))))) * 180 / Math.PI;
      }
    } else {
      if (a.kind === 'face') { const r = rs.face(a); out.area = areaOf(r.face); out.sig = r.sig; }
      if (a.kind === 'edge') { const r = rs.edge(a); out.length = r.edge.length; out.sig = r.sig; }
      if (a.kind === 'body') { const mp = massProps(sa); out.volume = mp.volume; out.center = mp.center; out.bbox = bboxOf(sa); }
      if (a.kind === 'point') out.point = a.p;
    }
    return out;
  },

  /** Faces or edges of a body nearest to a point (exact distances): [{i, d}] sorted, at most `limit`. */
  nearestTopo({ index, bodyId, kind, p, limit = 10 }) {
    const st = stateAt(index);
    let rec = st.body(bodyId);
    if (!rec) for (const [id, r] of st.bodies) if (id.split('~')[0] === String(bodyId).split('~')[0]) { rec = r; break; }
    if (!rec) throw new Error('No such body');
    const v = R.makeVertex(p);
    const dq = new R.DistanceTool();
    const list = kind === 'face' ? rec.shape.faces : rec.shape.edges;
    const out = [];
    list.forEach((s, i) => {
      try { out.push({ i, d: dq.distanceBetween(v, s) }); } catch { /* degenerate */ }
      s.delete?.();
    });
    dq.delete?.(); v.delete?.();
    out.sort((a, b) => a.d - b.d);
    return { items: out.slice(0, Math.max(1, limit)) };
  },

  /** Indices (into the body's edge list) of the edges bounding face `i`. */
  faceEdges({ index, bodyId, i }) {
    const st = stateAt(index);
    let rec = st.body(bodyId);
    if (!rec) for (const [id, r] of st.bodies) if (id.split('~')[0] === String(bodyId).split('~')[0]) { rec = r; break; }
    if (!rec) throw new Error('No such body');
    const faces = rec.shape.faces;
    const face = faces[i];
    if (!face) { faces.forEach((f) => f.delete?.()); throw new Error('No such face'); }
    const all = rec.shape.edges;
    const out = [];
    for (const fe of face.edges) {
      const k = all.findIndex((e) => e.hashCode === fe.hashCode && e.isSame(fe));
      if (k >= 0 && !out.includes(k)) out.push(k);
      fe.delete?.();
    }
    all.forEach((e) => e.delete?.());
    faces.forEach((f) => f.delete?.());
    return { edges: out };
  },

  /**
   * Every face's edges (indices into the body's edge list) in one call: faces that share an edge touch (Seed And
   * Boundary walks across them).
   */
  faceAdjacency({ index, bodyId }) {
    const st = stateAt(index);
    let rec = st.body(bodyId);
    if (!rec) for (const [id, r] of st.bodies) if (id.split('~')[0] === String(bodyId).split('~')[0]) { rec = r; break; }
    if (!rec) throw new Error('No such body');
    const all = rec.shape.edges;
    // edges by hash first: an edge is found again without comparing it with every edge of the body
    const byHash = new Map();
    all.forEach((e, k) => { const h = e.hashCode; let l = byHash.get(h); if (!l) byHash.set(h, (l = [])); l.push(k); });
    const faces = rec.shape.faces;
    const out = faces.map((face) => {
      const list = [];
      for (const fe of face.edges) {
        const k = (byHash.get(fe.hashCode) || []).find((j) => all[j].isSame(fe));
        if (k !== undefined && !list.includes(k)) list.push(k);
        fe.delete?.();
      }
      return list;
    });
    all.forEach((e) => e.delete?.());
    faces.forEach((f) => f.delete?.());
    return { faceEdges: out };
  },

  exportSTEP({ index, ids, names = null }) {
    const st = stateAt(index);
    const shapes = [];
    // (0.118.0) each part named as the browser names its body (names: {id: name}, from the renderer); before, a body with
    // no name hint (a box, an extrude) went out as its internal id ("primitive_...")
    for (const [id, rec] of st.bodies) if (!rec.gone && (!ids || ids.includes(id))) shapes.push({ shape: rec.shape.clone(), name: names?.[id] || rec.nameHint || id });
    if (!shapes.length) throw new Error('Nothing to export');
    // labelled inches (0.10: before, inch numbers went out labelled millimetres and came in 25.4 times too small)
    return writeStep(shapes.map((s) => ({ shape: s.shape, name: stepName(s.name) }))).then((text) => ({ text }));
  },

  exportSTL({ index, ids, binary = true }) {
    const st = stateAt(index);
    let shapes = [];
    for (const [id, rec] of st.bodies) if (!rec.gone && (!ids || ids.includes(id))) shapes.push(rec.shape.clone());
    if (!shapes.length) throw new Error('Nothing to export');
    const comp = shapes.length === 1 ? shapes[0] : R.compoundShapes(shapes);
    const blob = comp.blobSTL({ tolerance: 0.002, angularTolerance: 0.1, binary });
    return blob.arrayBuffer().then((buf) => ({ result: { bytes: new Uint8Array(buf) }, transfer: [buf] }));
  },

  /** A McMaster-Carr STEP file read and studied (kept for the feature): its kind and measured size. */
  inspectMcm({ text, key }) {
    return inspectMcm({ text, key });
  },

  /** Validate a STEP file; return bbox + solid count. */
  async inspectSTEP({ text, units = 'file' }) {
    const shape = readStep(text, { units });
    const solids = shape.solids?.length ?? 0;
    return { solids, bbox: bboxOf(shape) };
  },

  /**
   * Drawing view projection. dir = toward the viewer, x = screen right (view coords u, v in model inches).
   * section = {o, n} cuts away the material on the +n side and hatches the cut faces.
   * anchors = [{body, sig, at}] edge-signature anchors of drawing dimensions, resolved to {p: [u, v], r} (or null) in
   * the current model, so dimensions follow the design (associativity).
   * simple (drawings): the design with modeled threads drawn simply, and the threads' lines (`thread`, flat
   * polylines) and notes' places (`threadNotes`: kernel/drawing/threads.js).
   * Returns {center (projected centre of the bodies' bounding box), bbox, visible, hidden, tangent, hatch,
   * circles, bodies: [{id, center, bbox, target, snaps: {pts, circles}}], anchors[, thread, threadNotes]}.
   */
  projectView(o) {
    // (0.113.0) simple: the design as a drawing shows it (modeled threads drawn simply, never from the helix), with
    // its threads' lines and notes; built once and kept until the design changes
    if (o.simple && heavyUpTo(o.index) >= 0) return simpleAt(o.index).then((sm) => projectOn(sm.state, sm.cosmetic, o));
    return projectOn(stateAt(o.index), o.simple ? cosmeticUpTo(o.index) : null, o);
  },

  /** Hidden-line projection of bodies for drawings: visible + hidden 2D polylines. */
  hlr({ index, ids, dir, up, quality = 1 }) {
    const st = stateAt(index);
    const shapes = [];
    for (const [id, rec] of st.bodies) if (!rec.gone && (!ids || ids.includes(id))) shapes.push(rec.shape.clone());
    if (!shapes.length) return { visible: [], hidden: [] };
    const comp = shapes.length === 1 ? shapes[0] : R.compoundShapes(shapes);
    return hiddenLines(comp, dir, up, quality);
  },

  /**
   * Flat pattern of a sheet metal body: 2D outline (outer + holes), bend lines, bend table, and a display
   * mesh of the flat body lying on the stationary face's plane.
   */
  flatPattern({ index, bodyId, stationary = null, quality = 1, mesh = true }) {
    const st = stateAt(index);
    const rec = st.body(bodyId);
    if (!rec) throw new Error('The body no longer exists');
    const sm = rec.meta?.sheet;
    if (!sm) throw new Error('Not a sheet metal body');
    // exact flat sources: a currently unfolded body, or a refolded body that has not changed since
    const src = rec.unfold ? { flat: rec.shape, bends3d: rec.unfold.bends3d, nS: rec.unfold.nS }
      : (rec.flatExact && rec.flatExact.shape === rec.shape ? rec.flatExact : null);
    let r;
    if (src) {
      // stationary = the flat's face looking along the unfold's A-side normal
      let sI = null;
      src.flat.faces.forEach((fc, i) => { if (sI === null && fc.geomType === 'PLANE') { const n = fc.normalAt(); if (n.x * src.nS[0] + n.y * src.nS[1] + n.z * src.nS[2] > 0.999 * Math.hypot(n.x, n.y, n.z)) sI = i; n.delete?.(); } fc.delete?.(); });
      r = unfoldSheet(src.flat, { T: sm.T, K: sm.K ?? 0.44, stationary: sI, quality });
      const fr = r.frame;
      const to2 = (p) => { const d = V.sub(p, fr.o); return [V.dot(d, fr.x), V.dot(d, fr.y)]; };
      r.bends = (src.bends3d || []).map((b) => ({ ...b, start: b.start.map(to2), end: b.end.map(to2), center: b.center.map(to2), line3: b.center }));
      r.extents = r.bends.flatMap((b) => [b.start, b.end]);
    } else {
      let sIdx = null;
      if (stationary) {
        // a linked copy's part (#88) keeps its component's flat pattern: the face picked there, found where the copy is
        let ref = { ...stationary, body: bodyId };
        if (rec.mirror && stationary.sig && !stationary.pm) ref = { ...ref, sig: transformSig(stationary.sig, rec.mirror.Troot) };
        try { sIdx = makeResolver(st).face(ref).index; } catch { sIdx = null; }
      }
      r = unfoldSheet(rec.shape, { ...unfoldOpts(rec), stationary: sIdx, quality });
    }
    const out = {
      frame: r.frame, outer: r.outer, holes: r.holes, others: r.others, bends: r.bends, extents: r.extents,
      bbox: r.bbox, size: r.size, area: r.area, warnings: r.warnings, stationary: r.stationary,
      stationarySig: faceSigs(rec.shape)[r.stationary], rule: sm,
    };
    const transfer = [];
    if (mesh && r.flatShape) {
      try {
        const d = meshBody(r.flatShape, quality);
        out.mesh = d;
        transfer.push(...transferables(d));
      } catch (e) { out.warnings.push(`Flat body display failed: ${e.message || e}`); }
    }
    return { result: out, transfer };
  },

  /** Rim edge analysis of a sheet body (flange preview arrows). */
  sheetEdgeInfo({ index, bodyId, ref }) {
    const st = stateAt(index);
    const rec = st.body(bodyId);
    if (!rec) throw new Error('No such body');
    const T = rec.meta?.sheet?.T;
    if (!T) throw new Error('Not a sheet metal body');
    const r = makeResolver(st).edge({ ...ref, body: bodyId });
    const info = panelEdgeInfo(rec.shape, r.edge, T);
    return { E0: info.E0, E1: info.E1, n: info.n, w: info.w, d: info.d, len: info.len };
  },

  /** Frame member cut list rows (long-point length, end angles, weight) for the state after `index`. */
  cutList({ index }) {
    return { rows: cutListRows(stateAt(index)) };
  },

  /**
   * (SIMULATION) The frame members after `index`: each member body's line (its sketch line's ends, where the analysis
   * puts it), its axes (z along it, y the section's up, x across), its placed section outline and its names, moved
   * where a machine axis or a component move holds it.
   */
  frameMembers({ index }) {
    const out = [];
    for (const rec of stateAt(index).bodies.values()) {
      const m = rec.member;
      if (!m || rec.gone) continue;
      const M = moveOf(rec);
      const P = (p) => (M ? applyPoint(M, p) : [...p]), D = (d) => (M ? applyDir(M, d) : [...d]);
      out.push({
        bodyId: rec.id, feature: rec.meta?.frame?.feature || null, a: P(m.p0), b: P(m.p1), x: D(m.x), y: D(m.y), z: D(m.z),
        outer: m.loops.outer, holes: m.loops.holes, place: m.place || { rotation: 0, mirror: false }, label: m.label, name: m.name, family: m.family, wpf: m.wpf,
      });
    }
    return { members: out };
  },

  /** Fab check measurements (src/kernel/fab/analyze.js) of the bodies after `index` (ids: the ones to check). */
  fabAnalyze({ index, ids = null }) {
    return { bodies: analyzeBodies(stateAt(index), ids) };
  },

  /** Exact overlaps between bodies: a time-boxed batch of candidate pairs per call (the caller loops on `next`). */
  fabInterference({ index, ids = null, from = 0, budgetMs = 150, engaged = [], minVolume = 1e-6 }) {
    return interference(stateAt(index), ids, { from, budgetMs, engaged, minVolume });
  },

  /**
   * One place of a motion study for the crash check (src/motion/crash.js): reset at the first place (what it finds
   * there is kept here, in the worker, for the places after it), then one call per place.
   */
  /** Tests: run the garbage collector when the page was started with --js-flags=--expose-gc (else nothing). */
  __gcForTests() { if (typeof globalThis.gc === 'function') { globalThis.gc(); return { gc: true }; } return { gc: false }; },

  /** Tests: stop the engine the way running out of stack does, now ({}) or at a crash check's pair ({a, b}). */
  __fatalForTests({ a, b } = {}) {
    if (a && b) { __failPairForTests(`${a}|${b}`); return { armed: true }; }
    throw new RangeError('Maximum call stack size exceeded (a test)');
  },

  crashSample({ index, ids = null, reset = false, minVolume = 1e-4, engaged = [], sub = false, skip = [], clearance = 0 }) {
    if (reset || !crashRun) crashRun = {};
    return crashSample(stateAt(index), ids, crashRun, { minVolume, engaged, sub, skip, clearance });
  },

  /** A machine axis's line as the kernel moves about it: the axis reference resolved before step `index`. */
  axisLine({ index, axis }) {
    const ax = makeResolver(stateAt(index - 1)).axisOf(axis);
    return { o: ax.o, d: V.norm(ax.d) };
  },

  /**
   * (#87) The joint origin a pick snaps to: on an edge its centre (round) or its nearest end or middle; on a face the
   * nearest of its centre and its own edges' snaps to the picked point p. eye: the way the camera looks (a straight
   * edge's Z is the flat face it joins that faces the camera). -> { snap (stored in the joint), frame, what } | null.
   */
  jointSnap({ index, bodyId, kind, i, p, eye = null }) {
    const st = stateAt(index);
    const rec = st.body(bodyId);
    if (!rec) return null;
    const pm = moveOf(rec);
    const ref = (k, sig) => ({ kind: k, body: bodyId, sig, ...(pm ? { pm: pm.slice() } : {}) });
    const es = edgeSigs(rec.shape);
    const toEye = eye ? V.mul(V.norm(eye), -1) : null;
    const dist = (q) => (p ? V.dist(q, p) : 0);
    const edgeSnaps = (k, zHint) => {
      const s = es[k];
      if (!s) return [];
      if (s.cc) return [{ snap: { kind: 'snap', at: 'center', ref: ref('edge', s), ...(zHint ? { zHint } : {}) }, at: s.cc, what: 'Centre of a round edge' }];
      const facing = zHint || (() => {
        const planes = (s.f || []).filter((b) => b && b.t === 'PLANE' && b.n);
        if (!planes.length) return null;
        return toEye ? planes.slice().sort((a, b) => V.dot(b.n, toEye) - V.dot(a.n, toEye))[0].n : planes[0].n;
      })();
      const z = facing ? { zHint: facing } : {};
      // (the middle first: an edge given with no point - automation - snaps at its middle)
      return [
        { snap: { kind: 'snap', at: 'mid', ref: ref('edge', s), ...z }, at: s.m, what: 'Middle of an edge' },
        { snap: { kind: 'snap', at: 'end', end: 's', ref: ref('edge', s), ...z }, at: s.s, what: 'End of an edge' },
        { snap: { kind: 'snap', at: 'end', end: 'e', ref: ref('edge', s), ...z }, at: s.e, what: 'End of an edge' },
      ];
    };
    let cands = [];
    if (kind === 'edge') cands = edgeSnaps(i, null);
    else if (kind === 'face') {
      const fs = faceSigs(rec.shape);
      const s = fs[i];
      if (!s) return null;
      if (s.t === 'PLANE' || s.ax) {
        const centre = s.t === 'PLANE' ? s.c : V.add(s.ap, V.mul(V.norm(s.ax), V.dot(V.sub(s.c, s.ap), V.norm(s.ax))));
        cands.push({ snap: { kind: 'snap', at: 'face', ref: ref('face', s), ...(toEye && s.t !== 'PLANE' ? { zHint: toEye } : {}) }, at: centre, what: s.t === 'PLANE' ? 'Centre of a face' : 'Axis of a round face' });
      }
      // the face's own edges: their snaps with Z the face's normal (a flat face), or their own axis (a round one)
      const adj = shapeSigs(rec.shape).adj || [];
      adj.forEach((faces, k) => { if (faces.includes(i)) cands.push(...edgeSnaps(k, s.t === 'PLANE' && s.n ? s.n : null)); });
    }
    if (!cands.length) return null;
    const best = cands.slice().sort((a, b) => dist(a.at) - dist(b.at))[0];
    const frame = jointOrigin({ state: st, ref: makeResolver(st) }, best.snap, 'the joint origin');
    return { snap: best.snap, frame, what: best.what };
  },

  /**
   * (#87) A joint's frames at its step (before it moves anything): component 1's and 2's joint origins, the joint frame
   * its motion is about, the whole move, its degrees of motion and their values (the dialog's handle; dragging a jointed
   * part along its motion). joint: the joint as the kernel takes it (resolved).
   */
  jointFrames({ index, joint }) {
    const st = stateAt(index - 1);
    const r = jointPlacement({ state: st, ref: makeResolver(st), warnings: [], f: joint }, joint);
    return { F1: r.F1, F2: r.F2, joint: r.joint, target: r.target, m: r.m, dofs: r.dofs, values: r.values };
  },

  /** (#87) What an As-Built joint keeps: component 1's placement seen from component 2's at this step (a 4x4). */
  jointRel({ index, comp1, comp2 = null }) {
    const st = stateAt(index);
    if (!st.comps.has(comp1)) throw new Error('Component 1 is missing');
    return asBuiltRel(st, comp1, comp2);
  },

  /**
   * (#87) The line a joint's motion `dof` turns about or slides along (dragging a jointed part follows it), where the
   * parts stand after step `end` (the timeline's last): component 2 moved since the joint takes the line along.
   * joint: the joint as the kernel takes it (resolved). -> { o, d }.
   */
  jointAxisLine({ index, joint, dof = 0, end = null }) {
    const st = stateAt(index - 1);
    const r = jointPlacement({ state: st, ref: makeResolver(st), warnings: [], f: joint }, joint);
    const line = dofLine(r.joint, r.dofs, r.values, dof);
    if (!line) throw new Error(`${joint.name || 'The joint'} has no motion ${dof + 1}`);
    const c2 = joint.comp2;
    if (c2 && Number.isInteger(end) && end >= index && st.comps.has(c2)) {
      const se = stateAt(end);
      if (se.comps.has(c2)) {
        const dm = mulMat(compMatrix(se, c2), invertRigid(compMatrix(st, c2)));
        return { o: applyPoint(dm, line.o), d: V.norm(applyDir(dm, line.d)) };
      }
    }
    return { o: line.o, d: V.norm(line.d) };
  },

};

// --- 0.113.0 c113p --- where a pattern's copies land (the dialog's markers for suppressing copies, every copy listed)
handlers.patternMarks = async ({ index, feature }) => {
  const prev = stateAt(index - 1);
  const state = new State(prev);
  const ctx = { prev, state, f: { ...feature, skip: [] }, ref: null, result: { created: [], modified: [], removed: [] }, warnings: [], lost: [], ties: [], picks: null };
  ctx.ref = makeResolver(state, { ctx });
  return P113.patternMarks(ctx);
};
// --- end 0.113.0 c113p ---

function closestPoints(a, b) {
  const oc = R.getOC();
  // the two-shape constructor (this OCCT build has no Extrema_ExtFlag enum for the longer one)
  const ext = new oc.BRepExtrema_DistShapeShape(a.wrapped, b.wrapped);
  const p1 = ext.PointOnShape1(1), p2 = ext.PointOnShape2(1);
  const out = [[p1.X(), p1.Y(), p1.Z()], [p2.X(), p2.Y(), p2.Z()]];
  ext.delete();
  return out;
}

/** Edge -> 2D curves in a frame (line, arc/circle when parallel, else polyline). */
function projectEdge(edge, frame, key) {
  const t = edge.geomType;
  const n = frame.n;
  const pts = [];
  const N = t === 'LINE' ? 1 : 48;
  for (let i = 0; i <= N; i++) {
    const p = edge.pointAt(i / N);
    pts.push(toUV(frame, [p.x, p.y, p.z]));
    p.delete?.();
  }
  if (t === 'LINE') return [{ type: 'line', a: pts[0], b: pts[1], key }];
  if (t === 'CIRCLE') {
    const sig = edgeSignature(edge);
    if (sig.ax && Math.abs(Math.abs(V.dot(sig.ax, n)) - 1) < 1e-6) {
      const c = toUV(frame, sig.cc);
      if (edge.isClosed) return [{ type: 'circle', c, r: sig.r, key }];
      const a0 = Math.atan2(pts[0][1] - c[1], pts[0][0] - c[0]);
      const a1 = Math.atan2(pts[N][1] - c[1], pts[N][0] - c[0]);
      const am = Math.atan2(pts[N >> 1][1] - c[1], pts[N >> 1][0] - c[0]);
      // orientation: is mid between a0->a1 going ccw?
      const norm = (x) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const ccw = norm(am - a0) < norm(a1 - a0);
      return [ccw ? { type: 'arc', c, r: sig.r, a0, a1, key } : { type: 'arc', c, r: sig.r, a0: a1, a1: a0, key }];
    }
  }
  return [{ type: 'polyline', pts, closed: !!edge.isClosed, key }];
}

/** HLR via replicad's projection helpers. Returns polylines in the view's 2D (x right, y up). */
/**
 * Edge a drawing anchor attaches to after the model changed: the naming match first; failing that (the edge moved
 * a long way), a circle of the same radius and axis, or a line of the same direction that kept one end or its
 * length, nearest to where it was. null = orphaned.
 */
function matchAnchor(want, sigs, scale) {
  const m = bestMatch(want, sigs, edgeScore, scale);
  if (m) return m.index;
  const par = (a, b) => !a || !b || Math.abs(Math.abs(V.dot(a, b)) - 1) < 1e-6;
  let best = null, bd = Infinity;
  sigs.forEach((h, i) => {
    if (!h || h.t !== want.t) return;
    if (want.t === 'CIRCLE') {
      if (!(Math.abs((h.r ?? 0) - (want.r ?? 0)) <= 1e-6 * Math.max(1, want.r ?? 1)) || !par(want.ax, h.ax)) return;
    } else if (want.t === 'LINE') {
      if (!par(want.d, h.d)) return;
      const keptEnd = [want.s, want.e].some((p) => V.dist(p, h.s) < 1e-6 || V.dist(p, h.e) < 1e-6);
      if (!keptEnd && Math.abs((h.l ?? 0) - (want.l ?? 0)) > 1e-6) return;
    } else return;
    const d = V.dist(want.cc || want.m, h.cc || h.m);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

/**
 * (0.118.0 c118d) The round face an axis anchor attaches to when the naming match fails (a post made much longer: its
 * wall's centre and area moved a long way): the same kind of face with the same radius on a parallel axis, nearest the
 * axis it was on. null = orphaned.
 */
function matchAxisFace(want, faces) {
  if (!want?.ax || !want.ap) return null;
  const w = V.norm(want.ax);
  let best = null, bd = Infinity;
  faces.forEach((h, i) => {
    if (!h || h.t !== want.t || !h.ax || !h.ap) return;
    if (Math.abs(Math.abs(V.dot(V.norm(h.ax), w)) - 1) > 1e-6) return;
    if (!(Math.abs((h.r ?? 0) - (want.r ?? 0)) <= 1e-6 * Math.max(1, want.r ?? 1))) return;
    const d0 = V.sub(h.ap, want.ap), along = V.dot(d0, w);
    const d = V.len(V.sub(d0, V.mul(w, along)));
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

const projCache = new Map();
const r6 = (v) => Math.round(v * 1e6) / 1e6;

/** Projection of body records (no caching): HLR curves, section hatch, per-body snaps and balloon targets. */
/**
 * A drawing view's projection on a state (projectView's work): see projectView. cosmetic: the threads to draw (null:
 * none asked for).
 */
function projectOn(st, cosmetic, { index, ids = null, hide = null, dir, x, hidden = true, tangent = true, tol = 0.01, section = null, anchors = [], offsets = null }) {
  void index;
  let recs = [];
  // a listed body's '~' pieces come with it (a body split after the drawing listed it); (0.118.1 B9) except the ones
  // the view hides by their own id (Body2 of a two-profile extrude, "x~1", hidden while Body1 "x" is shown)
  for (const [id, rec] of st.bodies) if (!rec.gone && (!ids || ids.includes(id) || (ids.includes(id.split('~')[0]) && !hide?.includes(id)))) recs.push(rec);
  // --- 0.113.0 c115d --- an exploded drawing view: each body pulled out as the design's Explode sets it (a moved copy;
  // the design's own shapes are not touched)
  if (offsets && typeof offsets === 'object') {
    recs = recs.map((r) => {
      const o = offsets[r.id] || offsets[String(r.id).split('~')[0]];
      if (!Array.isArray(o) || o.length !== 3 || !o.some((v) => v)) return r;
      const k = `${tokenOf(r.shape)}|${o.join(',')}`;
      let sh = explodedShapes.get(k);
      if (!sh) {
        try { sh = transformShape(r.shape, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, o[0], o[1], o[2], 1]); } catch (e) { if (isFatal(e)) throw e; return r; }
        explodedShapes.set(k, sh);
        // the oldest moved copies are let go (64 kept: a few exploded views of a design)
        if (explodedShapes.size > 64) { const [k0, s0] = explodedShapes.entries().next().value; explodedShapes.delete(k0); try { s0.delete?.(); } catch { /* gone */ } }
      }
      return { ...r, shape: sh };
    });
  }
  // a part's own drawing (one body) shows it as made, wherever its component moves and machine axes have put it (a
  // lever drawn square, not at the angle the study left it): its pose undone. `pose` (as made -> where it stands)
  // comes back so model points given where the part stands can be found on the sheet
  const posed = recs.length === 1 && unposed(recs[0]) !== recs[0].shape ? recs[0] : null;
  if (posed) recs = [{ ...posed, shape: unposed(posed) }];
  const fr = viewFrame(dir, x);
  let bb = null;
  for (const r of recs) { try { bb = bboxUnion(bb, bboxOf(r.shape)); } catch { /* empty */ } }
  const key = JSON.stringify({ b: recs.map((r) => [r.id, tokenOf(r.shape)]), d: fr.d.map(r6), x: fr.x.map(r6), hidden, tangent, tol: r6(tol), section });
  let res = projCache.get(key);
  if (!res) {
    res = projectBodies(recs, fr, bb, { hidden, tangent, tol, section });
    projCache.set(key, res);
    if (projCache.size > 40) projCache.delete(projCache.keys().next().value);
  }
  // asMade: a part's own view (one body), drawn as made: dimension anchors on it are signed as made (sig made)
  const out = { ...res, anchors: [], pose: posed ? posed.pose.m : null, asMade: recs.length === 1 };
  // (0.113.0) threads drawn the simplified way: their lines (dashed) and where their notes go
  if (cosmetic) {
    const th = threadLines(recs, cosmetic, fr, (rec) => faceSigs(rec.shape));
    out.thread = th.lines; out.threadNotes = th.notes;
  }
  if (anchors?.length) {
    const scale = scaleOf(st);
    for (const a of anchors) {
      try {
        let rec = st.body(a.body);
        if (!rec) for (const [id, r] of st.bodies) if (id.split('~')[0] === String(a.body).split('~')[0]) { rec = r; break; }
        if (!rec) { out.anchors.push(null); continue; }
        // the part as made, as the view shows it. An anchor stored as made (a.made) is found there; one stored before
        // (0.15.0, or a drawing made while the part was not posed) was taken where the part stood: found among the
        // edges where it stands now when it still stands there (the same edge, by its place in the part), else as made
        const legacy = posed && rec.id === posed.id && !a.made ? rec : null;
        if (posed && rec.id === posed.id) rec = recs[0];
        // (0.118.0 c118d) a point on a round face's axis (a post, a pipe, a hole seen from the side): its place along the
        // axis (a.t: 0 at one end of the face, 1 at the other) follows the face as it grows or moves
        if (a.kind === 'axis') {
          const es = edgeSigs(rec.shape), fs = faceSigs(rec.shape), adj = shapeSigs(rec.shape).adj || [];
          const m = (legacy && bestMatch(a.sig, faceSigs(legacy.shape), faceScore, scale)) || bestMatch(a.sig, fs, faceScore, scale);
          const fi = m ? m.index : matchAxisFace(a.sig, fs);
          const A = fi === null ? null : faceAxis(fs[fi], fi, es, adj);
          out.anchors.push(A ? { p: toView(fr, axisPoint(A, a.t)) } : null);
          continue;
        }
        if (a.kind === 'face') {
          // a hole known by its wall (a cross hole through a round tube has no circular edge): its axis is its centre
          const fs = faceSigs(rec.shape);
          const m = (legacy && bestMatch(a.sig, faceSigs(legacy.shape), faceScore, scale)) || bestMatch(a.sig, fs, faceScore, scale);
          const have = m && fs[m.index];
          out.anchors.push(have?.ap ? { p: toView(fr, have.ap), r: have.r } : null);
          continue;
        }
        const sigs = edgeSigs(rec.shape);
        const was = legacy ? bestMatch(a.sig, edgeSigs(legacy.shape), edgeScore, scale) : null;
        const i = was && sigs[was.index]?.t === a.sig.t ? was.index : matchAnchor(a.sig, sigs, scale);
        if (i === null) { out.anchors.push(null); continue; }
        const have = sigs[i];
        const p = anchorPoint(have, a.at, swapped(a.sig, have), fr);
        out.anchors.push(p ? { p: toView(fr, p), r: a.at === 'c' ? have.r : undefined } : null);
      } catch { out.anchors.push(null); }
    }
  }
  return out;
}

// ------------------------------------------------------------------ (0.113.0) drawings of threads
/** A step that cuts a modeled thread (slow to draw from: its helix): drawn simply on drawings. */
const heavy = (f) => !!f && !f.suppressed && !!f.modeled && (f.type === 'thread' || (f.type === 'hole' && (f.tap === 'tapped' || f.tap === 'tapered')));
/** The first step up to `index` that cuts a modeled thread, or -1. */
function heavyUpTo(index) {
  const n = Math.min(index, featAt.length - 1);
  for (let i = 0; i <= n; i++) if (heavy(featAt[i])) return i;
  return -1;
}
/** The cosmetic threads of the kept steps up to `index`. */
function cosmeticUpTo(index) {
  const out = [];
  for (let i = 0; i <= Math.min(index, cosAt.length - 1); i++) for (const c of cosAt[i] || []) out.push(c);
  return out;
}
/**
 * The design up to `index` built for a drawing: from the first step that cuts a modeled thread on, every step built
 * again with modeled threads drawn as cosmetic ones (no helix: a drawing's hidden lines take a second, not minutes),
 * kept until the design changes (dropStates, evalFeature). { state, cosmetic: every thread to draw }.
 */
async function simpleAt(index) {
  const k = heavyUpTo(index);
  const last = Math.min(index, featAt.length - 1);
  const cos = [];
  for (let i = 0; i < k; i++) for (const c of cosAt[i] || []) cos.push(c);
  let prev = stateAt(k - 1);
  for (let i = k; i <= last; i++) {
    if (!simple[i]) {
      const r = await evalOne(i, featAt[i], false, { prev, simple: true });
      simple[i] = { state: r.state, cosmetic: r.status === 'error' ? [] : r.result.cosmetic || [] };
    }
    prev = simple[i].state;
    for (const c of simple[i].cosmetic) cos.push(c);
  }
  return { state: prev, cosmetic: cos };
}

function projectBodies(recs, fr, bb, { hidden, tangent, tol, section }) {
  const center3 = bb ? V.mul(V.add(bb.min, bb.max), 0.5) : [0, 0, 0];
  const empty = { center: toView(fr, center3), center3, bbox: null, visible: [], hidden: [], tangent: [], hatch: [], circles: [], bodies: [] };
  if (!recs.length) return empty;
  let shapes = recs.map((r) => r.shape);
  let hatch = [];
  let cutShapes = null;
  if (section && bb) {
    const cut = sectionCut(shapes, section, bb);
    hatch = hatchLoops(cut.faces, fr, tol);
    cut.faces.forEach((f) => f.delete?.());
    cutShapes = cut.kept;
    shapes = cut.kept;
    if (!shapes.length) return { ...empty, hatch };
  }
  const comp = R.compoundShapes(shapes.map((s) => s.clone()));
  let hl;
  try { hl = hlrProject(comp, fr, { hidden, tangent, tol }); } finally { comp.delete?.(); }
  const bodies = recs.map((rec, i) => {
    let b3 = null;
    try { b3 = bboxOf(rec.shape); } catch { /* */ }
    const c3 = b3 ? V.mul(V.add(b3.min, b3.max), 0.5) : center3;
    let bb2 = null;
    if (b3) {
      const cs = [];
      for (const X of [b3.min[0], b3.max[0]]) for (const Y of [b3.min[1], b3.max[1]]) for (const Z of [b3.min[2], b3.max[2]]) cs.push(...toView(fr, [X, Y, Z]));
      bb2 = bbox2([[cs]]);
    }
    let snaps = { pts: [], circles: [] };
    try {
      if (cutShapes) {
        const s = cutShapes[i];
        snaps = s ? bodySnaps(s.edges.map((e) => { const g = edgeSignature(e); e.delete?.(); return g; }), fr) : snaps;
      } else { const es = edgeSigs(rec.shape); snaps = bodySnaps(es, fr, faceSigs(rec.shape), shapeSigs(rec.shape).adj || []); }
    } catch { /* no snaps */ }
    return { id: rec.id, center: toView(fr, c3), bbox: bb2, snaps, assoc: !cutShapes };
  });
  const targets = visibleTargets(bodies, hl.visible, Math.max(tol * 2, 1e-3));
  for (const b of bodies) b.target = targets[b.id] || null;
  if (cutShapes) cutShapes.forEach((s) => s.delete?.());
  return {
    center: toView(fr, center3), center3, bbox: bbox2([hl.visible, hl.hidden, hl.tangent, hatch]),
    visible: hl.visible, hidden: hl.hidden, tangent: hl.tangent, hatch, circles: hl.circles, bodies,
  };
}

function hiddenLines(shape, dir, up, quality) {
  const cam = new R.ProjectionCamera(V.mul(dir, 1), V.norm(dir), up);
  const { visible, hidden } = R.makeProjectedEdges(shape, cam, true);
  const toPolys = (edges) => {
    const out = [];
    for (const e of edges) {
      try {
        const t = e.geomType;
        const N = t === 'LINE' ? 1 : Math.max(8, Math.round(48 * quality));
        const pts = [];
        for (let i = 0; i <= N; i++) { const p = e.pointAt(i / N); pts.push([p.x, p.y]); p.delete?.(); }
        out.push(pts);
      } catch { /* skip */ }
      e.delete?.();
    }
    return out;
  };
  return { visible: toPolys(visible), hidden: toPolys(hidden) };
}


export const isReady = () => ready;

// --- 0.113.0 c113f ---
// the 0.113.0 dialogs' questions about the model before a step (a thread's round faces, a hole's offsets): f113.js
import { f113Query } from './features/f113.js';
handlers.f113Query = ({ index, ask, ...o }) => { const st = stateAt(index); return f113Query(ask, o, st, makeResolver(st)); };

// --- 0.113.0 c114j ---
// assembly upgrades (features/asm114.js): rigid groups, motion links, contact sets, Tangent / Center constraints, joint
// origins, linked designs and Derive; and the handlers Interference, contact sets and linked designs ask
import { ASM114_FEATURES, makeHandlers as asm114Handlers, xrefGuard } from './features/asm114.js';
Object.assign(FEATURES, ASM114_FEATURES);
Object.assign(handlers, asm114Handlers(stateAt));
// --- end 0.113.0 c114j ---
// --- 0.113.0 c114i --- mesh bodies (Insert Mesh, Convert Mesh) and the CAD formats (IGES, BREP, STEP assemblies):
// their features, handlers and display, put on top of the engine's own (kernel/meshEngine.js, kernel/exchange.js,
// kernel/features/meshes.js). Mesh bodies live in state.meshes, never in state.bodies: nothing above meets one unasked.
import { MESH_FEATURES, meshDisplay, meshInfo, moveMeshes, removeMeshes } from './features/meshes.js';
import { addMeshHandlers } from './meshEngine.js';
import { EXCHANGE_FEATURES, addExchangeHandlers } from './exchange.js';
import { moveMatrixOf } from './features/solid.js';
Object.assign(FEATURES, MESH_FEATURES, EXCHANGE_FEATURES);
addMeshHandlers(handlers, stateAt);
addExchangeHandlers(handlers, stateAt);
{
  const meshEntry = (rec, state) => ({ id: rec.id, kind: 'mesh', meta: { mesh: meshInfo(rec) }, nameHint: rec.name, ...(rec.comp && state.comps.has(rec.comp) ? { comp: rec.comp } : {}) });
  /** Mesh bodies of a state in a display list (only `ids` when given); `known` tokens are not sent again. */
  const meshList = (state, ids, known, out, transfer) => {
    for (const [id, rec] of state.meshes || []) {
      if (ids && !ids.includes(id)) continue;
      const token = tokenOf(rec.pos);
      if (known && known[id] === token) { out.push({ ...meshEntry(rec, state), token, same: true }); continue; }
      const d = meshDisplay(rec);
      out.push({ ...meshEntry(rec, state), token, mesh: d });
      transfer.push(...transferables(d));
    }
  };
  const display0 = handlers.display;
  handlers.display = function (args) {
    const r = display0.call(this, args);
    const st = stateAt(args.index);
    if (!st.meshes?.size) return r;
    const out = [], transfer = [];
    meshList(st, args.ids || null, args.known || null, out, transfer);
    r.result.bodies.push(...out);
    r.result.all.push(...[...st.meshes.values()].map((rec) => meshEntry(rec, st)));
    r.transfer.push(...transfer);
    return r;
  };
  // the preview shows the meshes a step makes or changes too (Insert Mesh, a Move of a mesh)
  handlers.preview = async function ({ index, feature, quality = 0.7 }) {
    const r = await evalOne(index, feature, false);
    if (r.status === 'error') return { status: 'error', message: r.message, ...(r.faulty ? { faulty: r.faulty } : {}), ...(r.fault ? { fault: r.fault } : {}), ...lostOf(r) };
    const ids = [...new Set([...r.result.created, ...r.result.modified])];
    const { out, transfer } = displayList(r.state, ids, quality);
    meshList(r.state, ids, null, out, transfer);
    return { result: { status: r.status, message: r.message, bodies: out, removed: [...r.result.removed, ...r.result.modified], ...(r.result.corner ? { corner: r.result.corner } : {}), ...lostOf(r) }, transfer };
  };
  // a mesh made in a component belongs to it (as bodies do: belongs())
  const own = (fn) => async (ctx) => {
    await fn(ctx);
    const comp = ctx.f.comp && ctx.state.comps.has(ctx.f.comp) ? ctx.f.comp : null;
    for (const id of ctx.result.created) { const m = ctx.state.meshes.get(id); if (m && m.comp === undefined) ctx.state.meshes.set(id, { ...m, comp }); }
  };
  FEATURES.mesh = own(FEATURES.mesh);
  // Move/Copy, Delete, Move to Component and Create Components from Bodies take mesh bodies too
  const withoutMeshes = async (ctx, fn, bodies) => {
    const save = ctx.f;
    ctx.f = { ...save, bodies };
    try { await fn(ctx); } finally { ctx.f = save; }
  };
  const move0 = FEATURES.move;
  FEATURES.move = async (ctx) => {
    const f = ctx.f, st = ctx.state;
    if (f.faces?.length) return move0(ctx);
    const comps = (f.comps || []).filter((c) => st.comps.has(c));
    const inComps = comps.length ? st.subtree(comps) : null;
    const meshIds = inComps ? [...st.meshes.values()].filter((m) => m.comp && inComps.has(m.comp)).map((m) => m.id) : (f.bodies || []).filter((id) => st.meshes.has(id));
    if (!meshIds.length) return move0(ctx);
    const others = (f.bodies || []).filter((id) => !st.meshes.has(id));
    if (comps.length || others.length) await withoutMeshes(ctx, move0, others);
    let compCopy = null;
    if (f.copy && comps.length) {
      compCopy = new Map();
      for (const c of st.comps.values()) if (c.src && String(c.id).startsWith(`${f.id}#`)) compCopy.set(c.src, c.id);
    }
    moveMeshes(ctx, meshIds, moveMatrixOf(ctx, f), { copy: !!f.copy, compCopy });
  };
  const remove0 = FEATURES.remove;
  FEATURES.remove = async (ctx) => {
    const st = ctx.state;
    const before = new Set(st.comps.keys());
    const meshIds = (ctx.f.bodies || []).filter((id) => st.meshes.has(id));
    if (meshIds.length) await withoutMeshes(ctx, remove0, (ctx.f.bodies || []).filter((id) => !st.meshes.has(id)));
    else await remove0(ctx);
    const gone = new Set([...before].filter((c) => !st.comps.has(c)));
    removeMeshes(ctx, meshIds, gone.size ? gone : null);
  };
  const assign0 = FEATURES.assign;
  FEATURES.assign = async (ctx) => {
    const f = ctx.f, st = ctx.state;
    const meshIds = (f.bodies || []).filter((id) => st.meshes.has(id));
    if (!meshIds.length) return assign0(ctx);
    const others = (f.bodies || []).filter((id) => !st.meshes.has(id));
    if (others.length || (f.comps || []).length) await withoutMeshes(ctx, assign0, others);
    else if (f.to && !st.comps.has(f.to)) throw new Error('That component no longer exists');
    for (const id of meshIds) { st.meshes.set(id, { ...st.meshes.get(id), comp: f.to || null }); ctx.result.modified.push(id); }
  };
  const component0 = FEATURES.component;
  FEATURES.component = async (ctx) => {
    const f = ctx.f, st = ctx.state;
    const list = f.comps || [];
    const meshesOf = list.map((e) => (e.bodies || []).filter((id) => st.meshes.has(id)));
    if (!meshesOf.some((l) => l.length)) return component0(ctx);
    const save = ctx.f;
    ctx.f = { ...save, comps: list.map((e) => ({ ...e, bodies: (e.bodies || []).filter((id) => !st.meshes.has(id)) })) };
    try { await component0(ctx); } finally { ctx.f = save; }
    meshesOf.forEach((ids, k) => { for (const id of ids) { st.meshes.set(id, { ...st.meshes.get(id), comp: `${f.id}#${k}` }); ctx.result.modified.push(id); } });
  };
}
// --- 0.116.0 c116n ---
// (CUT) A flat plate's outline and holes, the way its face lies: the body must be one plate of even thickness (two
// parallel faces, the picked one and its back, every other face square to them - no bend, no bevel). Its thickness is
// how far the back face stands off the picked one. The same flat outline maker as a sheet metal flat pattern
// (unfoldSheet with the picked face kept still), so arcs come back as arcs. Refused in words otherwise.
// No face given (the body picked whole): the plate lies on its biggest flat face.
import { topology as plateTopology, faceArea as plateFaceArea } from './sheet/topo.js';
handlers.plateFlat = ({ index, bodyId, face = null }) => {
  const st = stateAt(index);
  const rec = st.body(bodyId);
  if (!rec) throw new Error('The body is no longer in the design');
  let fi = null;
  if (face) {
    try { fi = makeResolver(st).face({ ...face, body: bodyId }).index; } catch { throw new Error('The face it was picked by is no longer on the body: pick the plate again'); }
  }
  const topo = plateTopology(rec.shape);
  let T = null;
  try {
    if (fi === null) {
      let best = -1;
      for (const g of topo.faces) if (g.g.type === 'plane') { const a = plateFaceArea(g.face); if (a > best + 1e-9) { best = a; fi = g.index; } }
      if (fi === null) throw new Error('It is not a flat plate: it has no flat face');
    }
    const f = topo.faces[fi];
    if (!f || f.g.type !== 'plane') throw new Error('Pick a flat face of the plate');
    const n = f.g.n, o = f.g.o;
    for (const g of topo.faces) {
      if (g.index === fi) continue;
      if (g.g.type === 'plane') {
        const c = V.dot(g.g.n, n);
        if (c < -1 + 1e-7) { const d = V.dot(V.sub(o, g.g.o), n); if (d > 1e-6) T = T === null ? d : Math.max(T, d); continue; }
        if (Math.abs(c) < 1e-7) continue; // a side, square to the face
        if (c > 1 - 1e-7) {
          const d = Math.abs(V.dot(V.sub(g.g.o, o), n));
          if (d < 1e-6) continue; // another face in the same plane
        }
        throw new Error('It is not a flat plate: a face of it is at an angle to the face picked (a bevel or a bend). A sheet metal part is added by its flat pattern.');
      }
      if (g.g.type === 'cyl') {
        if (Math.abs(V.dot(g.g.ax, n)) > 1 - 1e-7) continue; // a round hole or a round corner through the plate
        throw new Error('It is not a flat plate: it has a bend or a round face across it. A sheet metal part is added by its flat pattern.');
      }
      throw new Error('It is not a flat plate: it has a face that is not flat or round through the plate');
    }
  } finally { topo.dispose(); }
  if (!(T > 0)) throw new Error('It is not a flat plate: no back face parallel to the face picked');
  const r = unfoldSheet(rec.shape, { T, K: 0.44, stationary: fi, buildSolid: false });
  if ((r.bends || []).length) throw new Error('It is not a flat plate: it has bends. A sheet metal part is added by its flat pattern.');
  return { outer: r.outer, holes: r.holes, T, frame: r.frame, size: r.size, area: r.area, warnings: r.warnings || [] };
};
// --- end 0.116.0 c116n ---
// --- 0.113.0 c118f ---
// Surface bodies (src/kernel/features/surface.js): the SURFACE tab's steps; the validity gate for an open shell; a
// surface measured by its area (no volume, no weight); the dialogs' and analyses' questions (surfaceTools.js).
import { SURFACE_FEATURES, surfaceGate, cellsOf } from './features/surface.js';
import * as ST from './surfaceTools.js';
Object.assign(FEATURES, SURFACE_FEATURES);

/** The validity gate of a surface body: its own check (surfaceGate), repaired by sewing it again, else a warning. */
function gateSurfaceBody(ctx, id, rec) {
  gateStats.checked++;
  const g = surfaceGate(rec.shape);
  if (g.repaired) { gateStats.repaired++; ctx.state.setBody(id, { ...rec, shape: g.shape }); ctx.warnings.push(`${rec.nameHint || id}: the surface came out with loose joints and was sewn again`); }
  else if (g.bad) { gateStats.bad++; ctx.warnings.push(`${rec.nameHint || id}: the surface is not valid after this step (the kernel's own check fails); a later step or export may fail on it`); }
}

const surfaceProps = (rec) => {
  const sp = R.measureShapeSurfaceProperties(rec.shape);
  const out = { volume: 0, area: sp.area, center: sp.centerOfMass ? [...sp.centerOfMass] : null, bbox: bboxOf(rec.shape), surface: true };
  sp.delete?.();
  return out;
};
{
  const massProps0 = handlers.massProps;
  handlers.massProps = (a) => {
    const rec = stateAt(a.index).body(a.bodyId);
    return rec?.kind === 'surface' ? surfaceProps(rec) : massProps0(a);
  };
  const measure0 = handlers.measure;
  handlers.measure = (a) => {
    if (a.a?.kind === 'body' && !a.b) {
      const rec = stateAt(a.index).body(a.a.body);
      if (rec?.kind === 'surface') { const p = surfaceProps(rec); return { area: p.area, center: p.center, surfaceBbox: p.bbox, surface: true }; }
    }
    return measure0(a);
  };
}

/**
 * Surface analysis and tools: what = 'curvature' (the body's mesh with each point's principal curvatures and its
 * tightest radius), 'iso' (lines of constant u / v: nu, nv, dir), 'comb' (edges: [refs] -> each edge's comb points),
 * 'minRadius', 'cells' (Boundary Fill: the cells tools make: [{ c, v, inside, mesh }]), 'flat' (a Flat Development's
 * outline and inner lines in its plane's 2D).
 */
handlers.surfaceAnalysis = ({ index, what, bodyId = null, quality = 1, nu = 8, nv = 8, dir = 'both', edges = [], tools = [], n = 40 }) => {
  const st = stateAt(index);
  const rec = bodyId ? st.body(bodyId) : null;
  if (bodyId && !rec) throw new Error('No such body');
  if (what === 'curvature') {
    const r = ST.curvatureMesh(rec.shape, quality);
    const m = r.mesh;
    return { result: { mesh: m, k1: r.k1, k2: r.k2, minRadius: r.minRadius }, transfer: [m.positions.buffer, m.normals.buffer, m.indices.buffer, r.k1.buffer, r.k2.buffer].filter((b, i, a) => a.indexOf(b) === i) };
  }
  if (what === 'minRadius') return { minRadius: ST.minRadius(rec.shape, quality) };
  if (what === 'iso') return { lines: ST.isoCurves(rec.shape, nu, nv, dir) };
  if (what === 'comb') {
    const rs = makeResolver(st);
    return { combs: edges.map((ref) => { try { return ST.edgeComb(rs.edge(ref).edge, n); } catch (e) { if (isFatal(e)) throw e; return null; } }).filter(Boolean) };
  }
  if (what === 'cells') {
    const ctx = { prev: st, state: st, ref: makeResolver(st) };
    return { cells: cellsOf(ctx, tools).map((c, k) => ({ k, c: c.c, v: c.v, inside: c.inside, mesh: meshBody(c.shape, 0.6) })) };
  }
  if (what === 'flat') {
    const fr = rec.meta?.flat?.frame;
    if (!fr) throw new Error('That body is not a flat development');
    return ST.flatOutline(rec.shape, fr);
  }
  throw new Error(`Unknown analysis ${what}`);
};
// --- end 0.113.0 c118f ---
// --- 0.116.0 m116 --- FORM + SURFACE: a form with open edges finishes as a surface body (each connected piece a body,
// the form's meta kept) instead of being refused; a closed form stays a solid (features/form.js).
import { setSurfaceMaker } from './features/form.js';
import { putSurfaces } from './features/surface.js';
setSurfaceMaker((ctx, id, shell, meta) => putSurfaces(ctx, id, shell, { meta }));
// GENERATIVE DESIGN's Export Outcome as Mesh Body puts its triangles in state.meshes (features/gen.js): a mesh body like
// Insert Mesh's, so it belongs to the component the step was made in, as Insert Mesh's do (c114i's own() above)
{
  const genshape0 = FEATURES.genshape;
  FEATURES.genshape = async (ctx) => {
    await genshape0(ctx);
    if (ctx.f.as !== 'mesh' || !(ctx.state.meshes instanceof Map)) return;
    const comp = ctx.f.comp && ctx.state.comps.has(ctx.f.comp) ? ctx.f.comp : null;
    for (const id of ctx.result.created) { const m = ctx.state.meshes.get(id); if (m && m.comp === undefined) ctx.state.meshes.set(id, { ...m, comp }); }
  };
}
// --- end 0.116.0 m116 ---
// --- c120m --- the MESH tools (Repair, Remesh, Reduce, Smooth, Plane Cut, Separate, Combine, Erase and Fill, Shell,
// Reverse Normal, Make Closed Mesh, Generate Face Groups: kernel/features/meshtools.js), Convert Mesh's Prismatic
// method (kernel/features/meshbrep.js) and what each mesh step found (meshReport; the preview carries it as `report`).
import { MESH_TOOL_FEATURES, MESH_REPORTS, meshNumbers } from './features/meshtools.js';
import { prismaticSolid } from './features/meshbrep.js';
{
  Object.assign(FEATURES, MESH_TOOL_FEATURES);
  const faceted = FEATURES.meshsolid;
  FEATURES.meshsolid = async (ctx) => {
    const f = ctx.f;
    if (f.method !== 'prismatic') return faceted(ctx);
    const ids = (f.bodies || []).filter((id) => ctx.state.meshes.has(id));
    if (!(f.bodies || []).length) throw new Error('Select a mesh body to convert');
    if (!ids.length) throw new Error('The mesh bodies this convert takes are gone');
    const said = [];
    ids.forEach((id, k) => {
      const rec = ctx.state.meshes.get(id);
      let r;
      try { r = prismaticSolid(rec, { angle: f.groupAngle ?? 20 }); } catch (e) {
        throw new Error(`Prismatic could not make a solid of ${rec.name} (${String(e.message || e).replace(/\.$/, '')}): try Method Faceted, or Repair the mesh first`);
      }
      const out = k === 0 ? f.id : `${f.id}~${k}`;
      ctx.state.setBody(out, { shape: r.shape, kind: 'solid', meta: { fromMesh: rec.name, fromMeshId: id }, nameHint: rec.name, comp: rec.comp });
      ctx.result.created.push(out);
      said.push(`${rec.name}: ${r.planes} flat, ${r.cylinders} round${r.facets ? `, ${r.facets} faceted` : ''} face group${r.planes + r.cylinders + r.facets === 1 ? '' : 's'}`);
      if (!f.keep) { ctx.state.meshes.delete(id); ctx.result.removed.push(id); }
    });
    MESH_REPORTS.set(f.id, { text: said.join('\n') });
  };
  const preview0 = handlers.preview;
  handlers.preview = async function (args) {
    if (args?.feature?.id) MESH_REPORTS.delete(args.feature.id);
    const r = await preview0.call(this, args);
    const rep = args?.feature?.id ? MESH_REPORTS.get(args.feature.id) : null;
    if (rep && r?.result) r.result.report = rep;
    return r;
  };
  /** What a mesh step found (Repair's report, Reduce's counts): null when it found nothing to say. */
  handlers.meshReport = ({ id }) => MESH_REPORTS.get(id) || null;
  /** A mesh body's numbers: triangles, closed, holes, volume, area, box, face groups. */
  handlers.meshNumbers = ({ index, bodyId }) => { const rec = stateAt(index).meshes?.get(bodyId); return rec ? meshNumbers(rec) : null; };
}
// --- end c120m ---
// --- c121c --- (MANUFACTURE) what a setup machines: each body's fine mesh (chords within 0.0005") with its
// faces' triangle ranges and edge polylines, and its flat and round faces as the toolpaths read them (holes and bosses
// by their axis, radius and length along it). Read-only: golden parts unchanged.
import { topology as camTopology } from './sheet/topo.js';
handlers.camModel = ({ index, ids = null }) => {
  const st = stateAt(index);
  const out = [];
  const transfer = [];
  for (const [id, rec] of st.bodies) {
    if (ids && !ids.includes(id)) continue;
    if (rec.gone) continue;
    const diag = bboxDiag(bboxOf(rec.shape));
    const quality = Math.max(1, Math.min(12, (diag * 0.0004) / 0.0005));
    let mesh;
    try { mesh = bodyMesh(rec, quality); } catch (e) { out.push({ id, name: rec.name, error: e.message || String(e) }); continue; }
    const P = mesh.positions, I = mesh.indices, FR = mesh.faceRanges;
    const cyls = [], planes = [];
    let topo = null;
    try {
      topo = camTopology(rec.shape);
      for (const f of topo.faces) {
        const s = FR[f.index * 2], c = FR[f.index * 2 + 1];
        if (f.g.type === 'plane') { planes.push({ face: f.index, o: f.g.o, n: f.g.n }); continue; }
        if (f.g.type !== 'cyl' || s < 0) continue;
        const { o, ax, r, convex } = f.g;
        let lo = Infinity, hi = -Infinity;
        const ang = [];
        // a frame square to the axis for the angle the face covers
        const u = Math.abs(ax[0]) < 0.9 ? V.norm(V.cross(ax, [1, 0, 0])) : V.norm(V.cross(ax, [0, 1, 0]));
        const w = V.cross(ax, u);
        for (let k = s; k < s + c; k++) {
          const p = [P[I[k] * 3], P[I[k] * 3 + 1], P[I[k] * 3 + 2]];
          const q = V.sub(p, o);
          const t = V.dot(q, ax);
          if (t < lo) lo = t; if (t > hi) hi = t;
          ang.push(Math.atan2(V.dot(q, w), V.dot(q, u)));
        }
        ang.sort((a, b) => a - b);
        let gap = ang.length ? ang[0] + 2 * Math.PI - ang[ang.length - 1] : 2 * Math.PI;
        for (let k = 1; k < ang.length; k++) gap = Math.max(gap, ang[k] - ang[k - 1]);
        cyls.push({ face: f.index, o, ax, r, convex, lo, hi, sweep: 2 * Math.PI - gap });
      }
    } catch { /* a body whose faces cannot be read gives its mesh alone */ } finally { topo?.dispose?.(); }
    out.push({ id, name: rec.name, kind: rec.kind || null, positions: P, indices: I, faceRanges: FR, faceTypes: mesh.faceTypes, edgePositions: mesh.edgePositions, edgeRanges: mesh.edgeRanges, bbox: mesh.bbox, cyls, planes });
    transfer.push(P.buffer, I.buffer, FR.buffer, mesh.edgePositions.buffer, mesh.edgeRanges.buffer);
  }
  return { result: { bodies: out }, transfer };
};
// --- end c121c ---
// --- 0.118.0 c118p --- what a body's shape is whatever way it faces (identical plain bodies share a parts-list row)
import { makeHandlers as shapeKeyHandlers } from './shapekeys.js';
Object.assign(handlers, shapeKeyHandlers(stateAt));
// --- end 0.118.0 c118p ---
