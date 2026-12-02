// (0.113.0 c114j) Assembly upgrades, the kernel's side:
//   rigidgroup   components locked together: from this step on, moving one (a joint, Move/Copy, a drag) moves them all
//                (comps.js ridingComps reads the `group` this sets)
//   motionlink   two joints' motions coupled (the coupling is in the parameters: doc/motionlinks.js); nothing to build
//   contactset   components / bodies that stop at touching while joints move (motion/contact.js); nothing to build
//   aconstraint  Tangent / Center: component 1 moved so its face touches / is centred, then it rides on component 2
//   jorigin      a joint origin kept as an item of its own on a component (it moves with it); joints snap to it
//   xref         a design inserted as a linked component: its bodies (STEP text read from that design) in a component
//                of their own, refused for edits while linked (xrefGuard)
//   derive       bodies brought from another design (its sketches and parameters are the app's: app/xref.js)
// The handlers: jointOrigins, contactCheck, interference114 (overlap solids for INSPECT > Interference), designBodies
// (a design's bodies as STEP text each, for the linked designs).
import { V, transformShape, commonOf, volumeOf, bboxOf, bboxOverlap, explodeSolids, isFatal, R } from '../occ.js';
import { chainXform, chainPose, isIdentity, mulMat, invertRigid, applyDir, applyPoint, translation } from '../xform.js';
import { compBodies, compMatrix, moveCompContents, ridingComps } from './comps.js';
import { withAnchored } from './solid.js';
import { jointOrigin } from './joint.js';
import { holdInLimits, squareFrame, moveFrameBy } from '../joints.js';
import { tangentMove, centerMove } from '../asm114math.js';
import { readStep, writeStep } from '../step.js';
import { meshBody, transferables } from '../mesh.js';

const ROT_Z = (F, deg) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const x = V.add(V.mul(F.x, c), V.mul(F.y, s)), y = V.add(V.mul(F.x, -s), V.mul(F.y, c));
  return { o: F.o, x, y, z: F.z };
};

/** Move component `comp` (and what rides on it) by m: its bodies, sketches and construction (as a joint does). */
function moveComp(ctx, comp, m, skip = null) {
  const st = ctx.state;
  // (skip: components moved already in this step: what rides on this one and was moved stays where it is)
  const comps = ridingComps(st, [comp]).filter((c) => !skip || !skip.has(c));
  if (isIdentity(m, 1e-12)) return comps;
  for (const id of withAnchored(st, compBodies(st, comps))) {
    const rec = st.body(id);
    const s = transformShape(rec.shape, m);
    st.setBody(id, { ...rec, shape: s, xform: chainXform(rec, m, s), pose: chainPose(rec, m, s) });
    ctx.result.modified.push(id);
  }
  const frames = moveCompContents(ctx, comps, m);
  ctx.result.frames = { ...(ctx.result.frames || {}), ...frames };
  return comps;
}

/** The refusals a step that moves component 1 against component 2 shares with joints. */
function checkPair(st, c1, c2, what) {
  if (!c1) throw new Error(`Pick ${what} on the component that moves (Component 1)`);
  if (!st.comps.has(c1)) return false;
  if (st.comps.get(c1).mirrorOf) throw new Error('Component 1 is inside a linked copy: constrain it in the component that copy shows');
  if (c2 && st.subtree([c1]).has(c2)) throw new Error('Component 2 is Component 1 or inside it: pick the second face on another component');
  if (c2 && ridingComps(st, [c1]).includes(c2)) throw new Error('Component 2 already moves with Component 1 (a joint, a constraint or a rigid group holds them): constrain them the other way round');
  return true;
}

// ------------------------------------------------------------------ Rigid Group
export function rigidgroup(ctx) {
  const f = ctx.f, st = ctx.state;
  const have = (f.comps || []).filter((c) => st.comps.has(c));
  const lost = (f.comps || []).length - have.length;
  if (have.length < 2) throw new Error(lost ? 'A rigid group needs two components: some it held no longer exist' : 'Select at least two components to lock together');
  if (have.some((c) => st.comps.get(c).mirrorOf)) throw new Error('A component inside a linked copy cannot go in a rigid group: group the component that copy shows');
  // locked as they stood when the group was made (m0): a step before it that moved one of them since (a joint's motion,
  // a Move) moves the others with it here, so the group stays as it was made
  if (f.m0 && typeof f.m0 === 'object') {
    const delta = (c) => (Array.isArray(f.m0[c]) && f.m0[c].length === 16 ? mulMat(compMatrix(st, c), invertRigid(f.m0[c])) : null);
    const moved = have.filter((c) => { const d = delta(c); return d && !isIdentity(d, 1e-9); });
    if (moved.length) {
      const D = delta(moved[0]);
      const apart = moved.filter((c) => !sameMat(delta(c), D));
      if (apart.length) ctx.warnings.push(`${f.name || 'The rigid group'}: its components were moved apart before it; it puts them back together as they were when it was made`);
      const done = new Set(ridingComps(st, [moved[0]]));
      for (const c of have) {
        if (done.has(c)) continue;
        const d = delta(c);
        if (!d) continue;
        const m = mulMat(D, invertRigid(d));
        for (const x of moveComp(ctx, c, m, done)) done.add(x);
      }
    }
  }
  // a component already in a group brings its group along (the groups become one)
  const old = new Set(have.map((c) => st.comps.get(c).group).filter(Boolean));
  for (const [id, c] of st.comps) {
    if (have.includes(id) || (c.group && old.has(c.group))) st.comps.set(id, { ...c, group: f.id });
  }
  if (lost) ctx.warnings.push(`${lost} of its components no longer exist${lost === 1 ? 's' : ''}`);
}

const sameMat = (a, b) => !!a && !!b && a.every((v, i) => Math.abs(v - b[i]) <= (i >= 12 ? 1e-7 : 1e-9));

// ------------------------------------------------------------------ Motion Link / Contact Set (nothing to build)
export function motionlink(ctx) {
  const f = ctx.f;
  if (f.missing) ctx.warnings.push(f.missing);
}
export function contactset(ctx) {
  const f = ctx.f, st = ctx.state;
  const comps = (f.comps || []).filter((c) => st.comps.has(c)), bodies = (f.bodies || []).filter((b) => st.body(b));
  if (comps.length + bodies.length < 2) ctx.warnings.push('A contact set needs two components or bodies that are still here');
}

// ------------------------------------------------------------------ geometry of a picked face
/** A picked face as constraint geometry: { kind: 'plane' | 'cyl' | 'sphere', p, n | d, r, comp }. */
export function faceGeom(ctx, ref, what) {
  let fi;
  try { fi = ctx.ref.faceInfo(ref); } catch { throw new Error(`${what} was lost (its part changed): edit the constraint and pick it again`); }
  const s = fi.sig;
  const comp = ctx.state.body(fi.bodyId)?.comp || null;
  if (s.t === 'PLANE' && s.n) return { kind: 'plane', p: s.c, n: V.norm(s.n), comp };
  if (s.t === 'CYLINDRE' && s.ax && s.ap) {
    const d = V.norm(s.ax);
    return { kind: 'cyl', p: V.add(s.ap, V.mul(d, V.dot(V.sub(s.c, s.ap), d))), d, r: s.r, comp };
  }
  if (s.t === 'SPHERE' && s.ap) return { kind: 'sphere', p: s.ap, r: s.r, comp };
  throw new Error(`${what}: pick a flat face, a cylinder or a sphere`);
}

// ------------------------------------------------------------------ Tangent / Center
/** The move a constraint makes on component 1 at this step (before it moves anything). */
export function constraintMove(ctx, f) {
  const offset = constraintOffset(ctx, f);
  if (f.ctype === 'center') {
    const g1 = (f.g1 || []).map((r, k) => faceGeom(ctx, r, `Component 1's face ${k + 1}`));
    const g2 = (f.g2 || []).map((r, k) => faceGeom(ctx, r, `Component 2's face ${k + 1}`));
    return { ...centerMove(g1, g2, { offset, flip: !!f.flip }), offset };
  }
  const A = f.g1?.[0] ? faceGeom(ctx, f.g1[0], 'Component 1\'s face') : null;
  const B = f.g2?.[0] ? faceGeom(ctx, f.g2[0], 'Component 2\'s face') : null;
  return { ...tangentMove(A, B, { offset, flip: !!f.flip }), offset };
}

function constraintOffset(ctx, f) {
  const lim = f.limits || {};
  const r = holdInLimits(f.offset, lim.min, lim.max);
  if (r.reversed) throw new Error(`${f.name || 'The constraint'}: the offset limits are reversed (minimum above maximum)`);
  if (r.held) ctx.warnings.push(`${f.name || 'The constraint'} is past its offset limit (${+Number(f.offset).toFixed(4)}); it stops at ${+r.v.toFixed(4)}`);
  return r.v;
}

export function aconstraint(ctx) {
  const f = ctx.f, st = ctx.state;
  const c2 = f.comp2 && st.comps.has(f.comp2) ? f.comp2 : null;
  if (!checkPair(st, f.comp1, c2, 'a face')) { ctx.warnings.push('The component this constraint moves no longer exists'); return; }
  const { m } = constraintMove(ctx, f);
  moveComp(ctx, f.comp1, m);
  st.comps.set(f.comp1, { ...st.comps.get(f.comp1), rides: c2 });
}

// ------------------------------------------------------------------ Joint Origin
/** A joint origin's frame where its component stands now ({ o, x, y, z }, its component as F.comp). */
export function jointOriginFrame(st, id, what = 'the joint origin') {
  const j = st.jorigins?.get(id);
  if (!j) throw new Error(`${what} (a Joint Origin) is missing: it was deleted, suppressed or comes later in the timeline`);
  const F = moveFrameBy(compMatrix(st, j.comp), j.local);
  Object.defineProperty(F, 'comp', { value: j.comp, enumerable: false });
  return F;
}

export function jorigin(ctx) {
  const f = ctx.f, st = ctx.state;
  if (!f.o) throw new Error('Select where the joint origin goes: a face, an edge or a corner');
  if (f.o.kind === 'jorigin' && f.o.id === f.id) throw new Error('A joint origin cannot be placed on itself');
  let F = jointOrigin(ctx, f.o, 'its place');
  if (f.flip) F = { o: F.o, x: F.x, y: V.mul(F.y, -1), z: V.mul(F.z, -1) };
  F = ROT_Z(F, Number(f.angle) || 0);
  const off = f.offset || [0, 0, 0];
  const o = V.add(V.add(V.add(F.o, V.mul(F.x, off[0] || 0)), V.mul(F.y, off[1] || 0)), V.mul(F.z, off[2] || 0));
  F = squareFrame(o, F.z, F.x);
  // it belongs to the component of the part it was put on (the feature's own when that is gone)
  const comp = F.comp !== undefined ? F.comp : null;
  const onComp = (f.onComp !== undefined ? f.onComp : comp) || null;
  const c = onComp && st.comps.has(onComp) ? onComp : null;
  const local = moveFrameBy(invertRigid(compMatrix(st, c)), F);
  st.jorigins.set(f.id, { id: f.id, comp: c, local, name: f.name || f.id });
}

// ------------------------------------------------------------------ linked designs (xref) and Derive
function readBodies(ctx, f, compOf) {
  const st = ctx.state;
  const list = f.bodies || [];
  if (!list.length) throw new Error(`${f.fileName || 'The design'} has no bodies to bring in (a hidden body is left out)`);
  let missing = 0;
  list.forEach((b) => {
    if (!b.data) { missing++; return; }
    const shape = readStep(b.data, { units: 'file' });
    const solids = explodeSolids(shape);
    const parts = solids.length ? solids : [shape];
    parts.forEach((s, k) => {
      const id = `${f.id}~${b.key}${k ? `.${k}` : ''}`;
      const sh = f.m && !isIdentity(f.m) ? transformShape(s, f.m) : s;
      const comp = typeof compOf === 'function' ? compOf(b) : compOf;
      st.setBody(id, { shape: sh, kind: 'solid', meta: { imported: b.name, ...(f.type === 'xref' ? { xref: f.id } : { derived: f.id }), src: b.src || b.key }, nameHint: b.name, ...(comp ? { comp } : {}) });
      ctx.result.created.push(id);
    });
  });
  if (missing) ctx.warnings.push(`${missing} bod${missing === 1 ? 'y' : 'ies'} of ${f.fileName || 'the design'} could not be read`);
}

export function xref(ctx) {
  const f = ctx.f, st = ctx.state;
  const id = `${f.id}#0`;
  const parent = f.comp && st.comps.has(f.comp) ? f.comp : null;
  st.comps.set(id, { id, name: f.compName || f.fileName || 'Linked design', parent, m: compMatrix(st, parent).slice(), xref: { linked: f.linked !== false, file: f.fileName || '' } });
  // (0.114.0) the linked design's own components come in as components inside it (`<step>#<n>`, n kept by the step for
  // each of them across Get Latest), parents first; each body goes in the component it is in there
  const ids = new Map();
  for (const t of f.tree || []) {
    const cid = `${f.id}#${t.n}`;
    ids.set(t.src, cid);
    const up = (t.parent && ids.get(t.parent)) || id;
    st.comps.set(cid, { id: cid, name: t.name || 'Component', parent: up, m: compMatrix(st, up).slice(), xrefPart: f.id });
  }
  readBodies(ctx, f, (b) => (b.comp && ids.get(b.comp)) || id);
}

export function derive(ctx) {
  const f = ctx.f, st = ctx.state;
  if (!(f.bodies || []).length) return;   // only sketches or parameters derived: nothing for the kernel
  readBodies(ctx, f, f.comp && st.comps.has(f.comp) ? f.comp : null);
}

const MAY_MOVE = new Set(['move', 'joint', 'aconstraint', 'assign', 'remove', 'rigidgroup', 'xref', 'link', 'anchor', 'maxis', 'component', 'motionlink', 'contactset', 'jorigin']);
/**
 * A linked design's bodies are the other design's: a step here may move them (Move/Copy, joints, constraints, moving
 * the component) but not change them. Called after every builder (engine.js evalOne).
 */
export function xrefGuard(ctx) {
  const f = ctx.f;
  if (MAY_MOVE.has(f.type)) return;
  const touched = [...ctx.result.modified, ...ctx.result.removed];
  for (const id of touched) {
    const rec = ctx.prev.body(id);
    const x = rec?.meta?.xref;
    if (!x) continue;
    const c = ctx.prev.comps.get(`${x}#0`);
    if (c?.xref?.linked === false) continue;
    // a move only (the shape the same, moved): a pattern's copy, a mirror...; a change of shape is refused
    const now = ctx.state.body(id);
    const baseOf = (r) => (r.xform && r.xform.shape === r.shape ? r.xform.base : r.shape);
    if (now && baseOf(now) === baseOf(rec)) continue;
    throw new Error(`${rec.nameHint || id} belongs to the linked design ${c?.xref?.file || ''}: change it in that design (Get Latest brings the change here), or Break Link to make it this design's own`);
  }
}

export const ASM114_FEATURES = { rigidgroup, motionlink, contactset, aconstraint, jorigin, xref, derive };

// ------------------------------------------------------------------ handlers
const boxCache = new WeakMap();
const boxOf = (s) => { let b = boxCache.get(s); if (!b) { b = bboxOf(s); boxCache.set(s, b); } return b; };

function overlapOf(a, b) {
  let com = null;
  try {
    com = commonOf(a, b);
    if (!com) return { volume: 0, com: null };
    return { volume: volumeOf(com), com };
  } catch (e) {
    if (isFatal(e)) throw e;
    com?.delete?.();
    return { volume: 0, com: null, failed: true };
  }
}

function gapOf(a, b) {
  const oc = R.getOC();
  const ext = new oc.BRepExtrema_DistShapeShape(a.wrapped, b.wrapped);
  try {
    if (!ext.IsDone() || ext.NbSolution() < 1) return { d: Infinity };
    const p1 = ext.PointOnShape1(1), p2 = ext.PointOnShape2(1);
    const out = { d: ext.Value(), at: [(p1.X() + p2.X()) / 2, (p1.Y() + p2.Y()) / 2, (p1.Z() + p2.Z()) / 2] };
    p1.delete?.(); p2.delete?.();
    return out;
  } finally { ext.delete(); }
}

export function makeHandlers(stateAt) {
  return {
    /** Where components stand after step `index` (a rigid group keeps them so): { comp: 4x4 }. */
    compMatrices({ index, comps = [] }) {
      const st = stateAt(index);
      return Object.fromEntries(comps.filter((c) => st.comps.has(c)).map((c) => [c, compMatrix(st, c).slice()]));
    },

    /** The joint origins at step `index`: [{ id, name, comp, frame }] where their components stand. */
    jointOrigins({ index }) {
      const st = stateAt(index);
      return [...(st.jorigins || new Map()).values()].map((j) => ({ id: j.id, name: j.name, comp: j.comp, frame: jointOriginFrame(st, j.id) }));
    },

    /**
     * Contact sets: for each set (a list of groups of body ids: a group is one member - a component's bodies or one
     * body), the pairs from two different groups that overlap more than minVolume. -> { hits: [{ a, b, volume }] }.
     */
    contactCheck({ index, sets = [], minVolume = 1e-5, offsets = null }) {
      const st = stateAt(index);
      const hits = [];
      // (0.114.0) offsets: { bodyId: [dx, dy, dz] } - bodies looked at moved by so much (Component Drag's positions,
      // not in the timeline yet); the moved copies are let go after
      const moved = new Map();
      const shapeOf = (r) => {
        const d = offsets && Object.hasOwn(offsets, r.id) ? offsets[r.id] : null;
        if (!d || !(d[0] || d[1] || d[2])) return r.shape;
        if (!moved.has(r.id)) moved.set(r.id, transformShape(r.shape, translation(d)));
        return moved.get(r.id);
      };
      try {
        for (const groups of sets) {
          const recs = groups.map((g) => g.map((id) => st.body(id)).filter((r) => r && r.shape && !r.gone));
          for (let i = 0; i < recs.length; i++) {
            for (let j = i + 1; j < recs.length; j++) {
              for (const a of recs[i]) {
                for (const b of recs[j]) {
                  const sa = shapeOf(a), sb = shapeOf(b);
                  if (!bboxOverlap(boxOf(sa), boxOf(sb), 1e-6)) continue;
                  const r = overlapOf(sa, sb);
                  r.com?.delete?.();
                  if (r.volume > minVolume) hits.push({ a: a.id, b: b.id, volume: r.volume });
                }
              }
            }
          }
        }
      } finally {
        for (const s of moved.values()) s.delete?.();
      }
      return { hits };
    },

    /**
     * INSPECT > Interference: each pair of the bodies (from different picks: groups) that overlaps, its volume and
     * centre, and the overlap solid's mesh; with coincident, also pairs that only touch (faces lying on each other).
     * -> { result: { pairs: [{ a, b, volume, at, touch, mesh }], checked }, transfer }.
     */
    interference114({ index, groups = [], coincident = false, quality = 1, tol = 1e-5 }) {
      const st = stateAt(index);
      const recs = groups.map((g) => g.map((id) => st.body(id)).filter((r) => r && r.shape && !r.gone));
      const pairs = [];
      const transfer = [];
      const seen = new Set();
      let checked = 0;
      for (let i = 0; i < recs.length; i++) {
        for (let j = i; j < recs.length; j++) {
          for (const a of recs[i]) {
            for (const b of recs[j]) {
              if (a.id === b.id) continue;
              const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
              if (seen.has(key)) continue;
              // bodies of one pick (one component) are checked against each other too, as the person picked them
              seen.add(key);
              if (!bboxOverlap(boxOf(a.shape), boxOf(b.shape), coincident ? 1e-4 : 1e-6)) continue;
              checked++;
              const r = overlapOf(a.shape, b.shape);
              if (r.volume > tol * 10) {
                let at = null, mesh = null;
                try { const p = R.measureShapeVolumeProperties(r.com); at = p.centerOfMass; p.delete?.(); } catch { at = null; }
                try { mesh = meshBody(r.com, quality); transfer.push(...transferables(mesh)); } catch { mesh = null; }
                pairs.push({ a: a.id, b: b.id, volume: r.volume, at, touch: false, mesh });
              } else if (coincident) {
                const g = gapOf(a.shape, b.shape);
                if (g.d <= tol) pairs.push({ a: a.id, b: b.id, volume: 0, at: g.at, touch: true, mesh: null });
              }
              r.com?.delete?.();
            }
          }
        }
      }
      pairs.sort((p, q) => q.volume - p.volume);
      return { result: { pairs, checked }, transfer };
    },

    /**
     * A design's bodies for a linked design or Derive: each shown body (ids, or every one) as STEP text of its own
     * with its name and kind. -> { bodies: [{ src, name, kind, data }] }.
     */
    async designBodies({ index, ids = null }) {
      const st = stateAt(index);
      const out = [];
      for (const [id, rec] of st.bodies) {
        if (rec.gone || !rec.shape || (ids && !ids.includes(id))) continue;
        const name = rec.nameHint || id;
        const data = await writeStep([{ shape: rec.shape.clone(), name: String(name).replace(/[^\w.\- ]/g, '_') }]);
        out.push({ src: id, name, kind: rec.kind, comp: rec.comp || null, data });
      }
      return { bodies: out };
    },
  };
}

export { applyDir, applyPoint, mulMat };
