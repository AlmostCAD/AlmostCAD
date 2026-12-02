// (0.113.0 c114j) Motion links: one joint's motion follows another's (gear pairs, rack and pinion, a screw's lead).
// A Motion Link step ({ type: 'motionlink', j1, k1, j2, k2, a1Param, a2Param, offParam, reverse }) couples joint 2's
// motion k2 to joint 1's motion k1: when joint 1's moves by a1, joint 2's moves by a2 (Reverse: the other way), from
// joint 2's Offset when joint 1's is at 0. The coupling lives in the parameters: while the link is in force joint 2's
// motion parameter is worked out from joint 1's (linkedExprs: Doc.evalParams and Doc.dependents read it), so every
// place that moves joint 1 (Drive Joints, the Sliders, a motion study, the drag) moves joint 2; and a move of joint 2
// is turned into joint 1's (leaderFor: LiveParams.set), so driving either drives the other. Its own parameter keeps
// the value it had: suppress or delete the link and joint 2 moves on its own again.

/** The active motion links in timeline order (before the marker, not suppressed). */
export function activeLinks(doc) {
  const feats = doc.data?.features || doc.features || [];
  const marker = doc.data?.marker ?? doc.marker ?? feats.length;
  const out = feats.filter((f, i) => f.type === 'motionlink' && i < marker && !f.suppressed);
  // a Motion Link dialog's preview (doc._linkPreview), in place of the link it edits
  const pv = doc._linkPreview;
  return pv ? [...out.filter((f) => f.id !== pv.replaces), pv] : out;
}

/** Joint `j`'s motion `k` as { joint, dof } when both are in force, else null. */
export function jointMotion(doc, j, k) {
  const feats = doc.data?.features || doc.features || [];
  const marker = doc.data?.marker ?? doc.marker ?? feats.length;
  const i = feats.findIndex((f) => f.id === j);
  const f = feats[i];
  if (!f || f.type !== 'joint' || f.suppressed || i >= marker) return null;
  const d = (f.dofs || []).find((x) => x.key === k) || null;
  return d && d.param ? { joint: f, dof: d } : null;
}

/** Each active link as { link, leader, follower, a1, a2, off, sign } (parameter names), the ones that can work. */
export function linkPairs(doc) {
  const out = [];
  const taken = new Set();
  for (const f of activeLinks(doc)) {
    const m1 = jointMotion(doc, f.j1, f.k1), m2 = jointMotion(doc, f.j2, f.k2);
    if (!m1 || !m2 || !f.a1Param || !f.a2Param) continue;
    const follower = m2.dof.param, leader = m1.dof.param;
    if (follower === leader || taken.has(follower)) continue;   // a motion follows one link (the first)
    taken.add(follower);
    out.push({ link: f, leader, follower, a1: f.a1Param, a2: f.a2Param, off: f.offParam || null, sign: f.reverse ? -1 : 1, kind1: m1.dof.kind, kind2: m2.dof.kind });
  }
  return out;
}

const zero = (kind) => (kind === 'rotary' ? '0 deg' : '0 in');

/** follower parameter -> the expression it is worked out from while its link is in force. */
export function linkedExprs(doc) {
  const out = new Map();
  for (const p of linkPairs(doc)) {
    const off = p.off || `(${zero(p.kind2)})`;
    out.set(p.follower, `(${off}) ${p.sign < 0 ? '-' : '+'} (${p.leader}) / (${p.a1}) * (${p.a2})`);
  }
  return out;
}

/** A key that changes whenever the links in force do (Doc.evalParams keeps its cache by it). */
export function linkKey(doc) {
  const feats = doc.data?.features || [];
  if (!doc._linkPreview && !feats.some((f) => f.type === 'motionlink')) return '';
  let s = doc._linkPreview ? `P${JSON.stringify(doc._linkPreview)};` : '';
  feats.forEach((f, i) => {
    const on = `${f.suppressed ? 0 : 1}${i < doc.data.marker ? 1 : 0}`;
    if (f.type === 'motionlink') s += `L${f.id}:${on}:${f.j1}.${f.k1}>${f.j2}.${f.k2}:${f.a1Param}:${f.a2Param}:${f.offParam}:${f.reverse ? 1 : 0};`;
    else if (f.type === 'joint') s += `J${f.id}:${on}:${(f.dofs || []).map((d) => `${d.key}=${d.param}`).join(',')};`;
  });
  return s;
}

/**
 * A move asked of a follower turned into its leader's (up the chain: a link that follows a link): { name, value }.
 * value: the follower's wanted value (inches / degrees as the parameter reads). A parameter no link drives is itself.
 */
export function leaderFor(doc, name, value) {
  const pairs = linkPairs(doc);
  let n = name, v = value;
  for (let hop = 0; hop < 16; hop++) {
    const p = pairs.find((x) => x.follower === n);
    if (!p) break;
    const a1 = doc.paramValue(p.a1), a2 = doc.paramValue(p.a2), off = p.off ? doc.paramValue(p.off) : 0;
    if (!Number.isFinite(a1) || !Number.isFinite(a2) || Math.abs(a2) < 1e-12) break;
    v = ((v - off) * p.sign * a1) / a2;
    n = p.leader;
  }
  return { name: n, value: v };
}

/** The link that drives parameter `name` (it is joint 2's motion), or null. */
export function linkDriving(doc, name) {
  return linkPairs(doc).find((p) => p.follower === name) || null;
}
