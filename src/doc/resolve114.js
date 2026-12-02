// (0.113.0 c114j) The worker payloads of the assembly upgrades: Rigid Group, Motion Link, Contact Set, the Tangent /
// Center constraints, Joint Origin, a linked design (xref) and Derive. Registered on import (src/commands/asm114.js).
import { registerResolvers, paramVal, ResolveError } from './resolve.js';
import { jointMotion } from './motionlinks.js';

const lim = (d, name, what) => (name === undefined || name === null || name === '' ? null : paramVal(d, name, what));

/** A linked design's / Derive's bodies with their STEP text from the design's assets. */
function bodiesOf(ctx, f) {
  return (f.bodies || []).map((b) => {
    const data = ctx.doc.asset?.(b.asset);
    if (!data) throw new ResolveError(`${b.name || 'A body'} of ${f.fileName || 'the linked design'} is missing from this design: Get Latest reads it again`);
    return { key: b.key, name: b.name, src: b.src, data, ...(b.comp ? { comp: b.comp } : {}) };
  });
}

registerResolvers({
  rigidgroup: (ctx, f) => ({ id: f.id, type: 'rigidgroup', name: f.name, comps: (f.comps || []).slice(), ...(f.m0 ? { m0: f.m0 } : {}) }),

  motionlink: (ctx, f) => {
    const d = ctx.doc;
    const m1 = jointMotion(d, f.j1, f.k1), m2 = jointMotion(d, f.j2, f.k2);
    const missing = !m1 ? 'The first joint of this link (or its motion) is gone or suppressed: the link does nothing'
      : !m2 ? 'The second joint of this link (or its motion) is gone or suppressed: the link does nothing' : null;
    // the amounts must work out (a zero amount on joint 1 would divide by zero)
    if (!missing) {
      const a1 = paramVal(d, f.a1Param, 'Joint 1\'s amount');
      paramVal(d, f.a2Param, 'Joint 2\'s amount');
      if (Math.abs(a1) < 1e-12) throw new ResolveError('Joint 1\'s amount is zero: give how far it moves for joint 2\'s amount');
    }
    return { id: f.id, type: 'motionlink', name: f.name, ...(missing ? { missing } : {}) };
  },

  contactset: (ctx, f) => ({ id: f.id, type: 'contactset', name: f.name, comps: (f.comps || []).slice(), bodies: (f.bodies || []).slice() }),

  aconstraint: (ctx, f) => {
    const d = ctx.doc;
    return {
      id: f.id, type: 'aconstraint', name: f.name, ctype: f.ctype === 'center' ? 'center' : 'tangent', comp1: f.comp1 || null, comp2: f.comp2 || null,
      g1: (f.g1 || []).slice(), g2: (f.g2 || []).slice(), flip: !!f.flip,
      offset: paramVal(d, f.offsetParam, 'Offset') ?? 0,
      limits: { min: lim(d, f.minParam, 'Minimum'), max: lim(d, f.maxParam, 'Maximum') },
    };
  },

  jorigin: (ctx, f) => {
    const d = ctx.doc;
    const num = (n, what) => (n ? paramVal(d, n, what) : 0);
    return {
      id: f.id, type: 'jorigin', name: f.name, o: f.o || null, onComp: f.onComp ?? null, flip: !!f.flip,
      angle: num(f.angleParam, 'Angle'), offset: [num(f.oxParam, 'Offset X'), num(f.oyParam, 'Offset Y'), num(f.ozParam, 'Offset Z')],
    };
  },

  // (0.114.0) tree: the linked design's own components ({ src, name, parent, n }), kept as components inside it
  xref: (ctx, f) => ({ id: f.id, type: 'xref', name: f.name, fileName: f.fileName || '', compName: f.compName || f.fileName || 'Linked design', linked: f.linked !== false, bodies: bodiesOf(ctx, f), tree: (f.tree || []).map((t) => ({ ...t })) }),

  derive: (ctx, f) => ({ id: f.id, type: 'derive', name: f.name, fileName: f.fileName || '', linked: f.linked !== false, bodies: bodiesOf(ctx, f) }),
});
