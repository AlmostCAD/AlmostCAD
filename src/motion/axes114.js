// (0.113.0 c114j) What the motion tools list besides joints and machine axes (values.js machineAxes calls this):
// a joint's motion a Motion Link drives is marked `linked` (driving it drives its leader: doc/motionlinks.js leaderFor)
// and a Tangent / Center constraint whose offset has limits is a motion of its own (its Offset row in the Sliders
// panel's JOINTS and in Drive Joints, held by those limits; it is not dragged in the canvas: `dof` -1).
import { linkPairs } from '../doc/motionlinks.js';

export function addAsm114Axes(doc, out, { isDriven }) {
  const pairs = linkPairs(doc);
  if (pairs.length) {
    for (const a of out) {
      const p = a.joint && pairs.find((x) => x.follower === a.param);
      if (p) a.linked = { leader: p.leader, link: p.link.name, linkId: p.link.id };
    }
  }
  const v = (n) => (n ? doc.paramValue(n) : NaN);
  let added = false;
  doc.features.forEach((f, i) => {
    if (f.type !== 'aconstraint' || !f.offsetParam || !f.minParam || !f.maxParam || !doc.param(f.offsetParam)) return;
    const expr = doc.param(f.offsetParam).expr ?? '';
    out.push({
      feature: f, id: `${f.id}:offset`, letter: f.offsetParam, param: f.offsetParam, kind: 'linear',
      pos: v(f.offsetParam), min: v(f.minParam), max: v(f.maxParam), home: v(f.restParam), homeParam: f.restParam || null,
      active: i < doc.marker && !f.suppressed, bodies: [], driven: isDriven(expr), expr, joint: true, dof: -1, comp: f.comp1 || null, label: 'Offset', constraint: true,
    });
    added = true;
  });
  // in timeline order with the joints
  if (added) {
    const at = new Map(doc.features.map((f, i) => [f.id, i]));
    const keyed = out.map((a, k) => ({ a, k, i: at.get(a.feature.id) ?? 1e9 }));
    keyed.sort((p, q) => p.i - q.i || p.k - q.k);
    out.splice(0, out.length, ...keyed.map((x) => x.a));
  }
  return out;
}
