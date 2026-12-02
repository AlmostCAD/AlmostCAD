// The Joint feature (#87, ASSEMBLE > Joint and As-Built Joint): component 1 put on component 2 by a joint
// origin on each, then moved by the joint's motion (joints.js holds the math). The components jointed onto component 1
// before move with it, and from here on component 1 rides on component 2: a later move of component 2 (Move/Copy, a
// joint's motion) takes it along, so the joints hold an assembly together.
//
// A joint origin is a snap on a part (stored as a face / edge reference, read exactly from its signature):
//   { kind: 'snap', at: 'face', ref }               a flat face's centre (Z its normal), a round face's axis point
//                                                    nearest its centre (Z its axis)
//   { kind: 'snap', at: 'center', ref, zHint }      a round edge's centre, Z its axis turned to the flat face it bounds
//   { kind: 'snap', at: 'mid' | 'end', ref, end, zHint }  a straight edge's middle or end (s / e), Z the normal of the
//                                                    flat face it joins nearest zHint, X along the edge for a middle
//   { kind: 'corigin', comp }                        a component's origin
// X is the part's component's own X (as it is turned) made square to Z, unless the snap gives one.
import { V } from '../occ.js';
import { applyDir, chainXform, chainPose, isIdentity, mulMat, invertRigid, IDENTITY } from '../xform.js';
import { transformShape } from '../occ.js';
import { compBodies, compMatrix, moveCompContents, ridingComps } from './comps.js';
import { withAnchored } from './solid.js';
import { jointDofs, jointMove, holdInLimits, squareFrame, moveFrameBy } from '../joints.js';
import { jointOriginFrame } from './asm114.js'; // 0.113.0 c114j

const neg = (a) => [-a[0], -a[1], -a[2]];

/** A joint origin as a frame { o, x, y, z } where the part stands now (ctx: { state, ref }). */
export function jointOrigin(ctx, o, what = 'the joint origin') {
  const st = ctx.state, rs = ctx.ref;
  if (!o) throw new Error(`Select ${what}`);
  if (o.kind === 'corigin') {
    if (!st.comps.has(o.comp)) throw new Error(`${what} (a component's origin) is missing`);
    const m = compMatrix(st, o.comp);
    return squareFrame([m[12], m[13], m[14]], applyDir(m, [0, 0, 1]), applyDir(m, [1, 0, 0]));
  }
  if (o.kind === 'jorigin') return jointOriginFrame(st, o.id, what); // 0.113.0 c114j: a Joint Origin of its own
  if (o.kind !== 'snap' || !o.ref) throw new Error(`${what} cannot be read`);
  let p, z, x = null, bodyId;
  try {
    if (o.at === 'face') {
      const fi = rs.faceInfo(o.ref);
      const s = fi.sig;
      bodyId = fi.bodyId;
      if (s.t === 'PLANE' && s.n) { p = s.c; z = s.n; } else if (s.ax && s.ap) {
        const a = V.norm(s.ax);
        p = V.add(s.ap, V.mul(a, V.dot(V.sub(s.c, s.ap), a)));
        z = o.zHint && V.dot(a, o.zHint) < 0 ? neg(a) : a;
      } else throw Object.assign(new Error(`${what}: pick a flat or round face, a round edge, a straight edge or a corner`), { mine: true });
    } else {
      const ei = rs.edgeInfo(o.ref);
      const s = ei.sig;
      bodyId = ei.bodyId;
      // the flat face the edge joins that the snap was made on (nearest the hint), for Z
      const planes = (s.f || []).filter((b) => b && b.t === 'PLANE' && b.n);
      const hint = o.zHint || null;
      const face = planes.length ? planes.slice().sort((a, b) => (hint ? V.dot(b.n, hint) - V.dot(a.n, hint) : 0))[0] : null;
      if (o.at === 'center') {
        if (!s.cc || !s.ax) throw Object.assign(new Error(`${what} is no longer the centre of a round edge`), { mine: true });
        p = s.cc;
        z = V.norm(s.ax);
        const want = face ? face.n : hint;
        if (want && V.dot(z, want) < 0) z = neg(z);
      } else {
        p = o.at === 'mid' ? s.m : (o.end === 'e' ? s.e : s.s);
        if (o.at === 'mid' && s.d) x = s.d;
        z = face ? face.n : (hint || s.d || [0, 0, 1]);
      }
    }
  } catch (e) {
    if (e.mine) throw new Error(e.message);
    throw new Error(`${what} was lost (its part changed): edit the joint and pick it again`);
  }
  const comp = st.body(bodyId)?.comp || null;
  const cm = compMatrix(st, comp);
  const F = squareFrame(p, z, x || applyDir(cm, [1, 0, 0]), [applyDir(cm, [0, 1, 0]), applyDir(cm, [0, 0, 1])]);
  // the part it was read from (an As-Built joint's origin on component 1 moves with it)
  Object.defineProperty(F, 'comp', { value: comp, enumerable: false });
  return F;
}

/**
 * An As-Built joint keeps component 1 where it stood against component 2 when the joint was made: rel = component 2's
 * placement inverted times component 1's (their matrices then). -> the move that puts component 1 back there now
 * (identity when nothing moved since; null rel: older joints, nothing moves).
 */
export function asBuiltMove(st, f) {
  if (!f.rel || f.rel.length !== 16 || !f.comp1 || !st.comps.has(f.comp1)) return IDENTITY.slice();
  const c2 = f.comp2 && st.comps.has(f.comp2) ? f.comp2 : null;
  return mulMat(mulMat(compMatrix(st, c2), f.rel), invertRigid(compMatrix(st, f.comp1)));
}

/** The pose an As-Built joint keeps: component 1's placement seen from component 2's (rel above). */
export function asBuiltRel(st, comp1, comp2) {
  const c2 = comp2 && st.comps.has(comp2) ? comp2 : null;
  return mulMat(invertRigid(compMatrix(st, c2)), compMatrix(st, comp1));
}

/** The joint's degrees of motion held in their limits -> values (a value past a limit is warned and held at it). */
function heldValues(ctx, f, dofs) {
  return dofs.map((d, k) => {
    const lim = (f.limits || [])[k] || {};
    const r = holdInLimits(f.values?.[k], lim.min, lim.max);
    if (r.reversed) throw new Error(`${f.name || 'The joint'}: the ${d.label.toLowerCase()} limits are reversed (minimum above maximum)`);
    if (r.held) ctx.warnings.push(`${f.name || 'The joint'} is past its ${d.label.toLowerCase()} limit (${+Number(f.values?.[k]).toFixed(4)}); it stops at ${+r.v.toFixed(4)}`);
    return r.v;
  });
}

/**
 * Where a joint puts things: { F1, F2, m, joint } at this step (before it moves anything). An As-Built joint first puts
 * component 1 back where it stood against component 2 (asBuiltMove: a joint before it moved component 2 since), its
 * origin with it when it is on component 1.
 */
export function jointPlacement(ctx, f) {
  const st = ctx.state;
  let F2 = jointOrigin(ctx, f.o2, f.asBuilt ? 'the joint origin' : 'the joint origin on Component 2');
  let m0 = null;
  if (f.asBuilt) {
    m0 = asBuiltMove(st, f);
    if (F2.comp && ridingComps(st, [f.comp1]).includes(F2.comp)) F2 = moveFrameBy(m0, F2);
  }
  const F1 = f.asBuilt ? F2 : jointOrigin(ctx, f.o1, 'the joint origin on Component 1');
  const dofs = jointDofs(f.motion, f.choices || {});
  const values = heldValues(ctx, f, dofs);
  const r = jointMove(F1, F2, { type: f.motion, choices: f.choices || {}, angle: Number(f.angle) || 0, offset: f.offset || [0, 0, 0], flip: !!f.flip, values, asBuilt: !!f.asBuilt });
  if (m0) r.m = mulMat(r.m, m0);
  return { F1, F2, dofs, values, ...r };
}

export function joint(ctx) {
  const f = ctx.f, st = ctx.state;
  if (!f.comp1) throw new Error('Pick the joint origin on the component that moves (Component 1)');
  if (!st.comps.has(f.comp1)) { ctx.warnings.push('The component this joint moves no longer exists'); return; }
  // a component inside a linked copy sits where it sits in the component the copy shows (#88)
  if (st.comps.get(f.comp1).mirrorOf) throw new Error('Component 1 is inside a linked copy: joint it in the component that copy shows (every copy follows), or joint the copy itself');
  const c2 = f.comp2 && st.comps.has(f.comp2) ? f.comp2 : null;
  if (c2 && st.subtree([f.comp1]).has(c2)) throw new Error('Component 2 is Component 1 or inside it: pick the second joint origin on another component');
  // no loops: component 2 must not already move with component 1
  if (c2 && ridingComps(st, [f.comp1]).includes(c2)) throw new Error('Component 2 already moves with Component 1 (a joint put it on Component 1): joint them the other way round');
  const { m } = jointPlacement(ctx, f);
  const comps = ridingComps(st, [f.comp1]);
  if (!isIdentity(m, 1e-12)) {
    for (const id of withAnchored(st, compBodies(st, comps))) {
      const rec = st.body(id);
      const s = transformShape(rec.shape, m);
      // a joint places the part: its own shop drawing still shows it as made
      st.setBody(id, { ...rec, shape: s, xform: chainXform(rec, m, s), pose: chainPose(rec, m, s) });
      ctx.result.modified.push(id);
    }
    ctx.result.frames = moveCompContents(ctx, comps, m);
  }
  // from here on component 1 rides on component 2 (none: the top level, which never moves)
  st.comps.set(f.comp1, { ...st.comps.get(f.comp1), rides: c2 });
}

export const JOINT_FEATURES = { joint };
