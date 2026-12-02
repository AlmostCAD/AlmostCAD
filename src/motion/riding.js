// What joints carry (#87), read from the design (no kernel): the app's drag of a jointed part, Component Drag and
// automation use it. The kernel keeps the same in its state (kernel/features/comps.js ridingComps): a joint makes its
// component 1 ride on its component 2, the latest joint of a component winning.

/** The active joints in timeline order (before the marker, not suppressed). */
function activeJoints(doc) {
  // 0.113.0 c114j: a Tangent / Center constraint holds its component 1 on its component 2 as a joint does
  return doc.features.filter((f, i) => (f.type === 'joint' || f.type === 'aconstraint') && i < doc.marker && !f.suppressed && f.comp1);
}

/**
 * (0.113.0 c114j) The rigid groups in force: component -> its group (the kernel's rule, features/asm114.js: a group made
 * with a component already in one takes that whole group in).
 */
export function rigidGroups(doc) {
  const g = new Map();
  doc.features.forEach((f, i) => {
    if (f.type !== 'rigidgroup' || i >= doc.marker || f.suppressed) return;
    const old = new Set((f.comps || []).map((c) => g.get(c)).filter(Boolean));
    for (const [c, id] of g) if (old.has(id)) g.set(c, f.id);
    for (const c of f.comps || []) g.set(c, f.id);
  });
  return g;
}

/**
 * The components a component carries: itself, what is inside it (subtree(id) -> Set of ids), and the components
 * jointed onto those, and onto those in turn.
 */
export function ridingComps(doc, subtree, comp) {
  const out = new Set();
  if (!comp) return out;
  const rides = new Map();
  for (const f of activeJoints(doc)) rides.set(f.comp1, f.comp2 || null);
  for (const c of subtree(comp)) out.add(c);
  const groups = rigidGroups(doc);
  for (let grew = true; grew;) {
    grew = false;
    for (const [c1, c2] of rides) {
      if (out.has(c1) || !c2 || !out.has(c2)) continue;
      for (const c of subtree(c1)) out.add(c);
      grew = true;
    }
    // a rigid group's components move as one (0.113.0 c114j)
    const gs = new Set([...out].map((c) => groups.get(c)).filter(Boolean));
    for (const [c, id] of groups) if (!out.has(c) && gs.has(id)) { for (const x of subtree(c)) out.add(x); grew = true; }
  }
  return out;
}

/** The active joint holding component c (c is its component 1; the latest one), or null. */
export function jointHolding(doc, c) {
  let j = null;
  const groups = rigidGroups(doc), gid = groups.get(c);   // (0.113.0 c114j) a joint on a group mate holds the group
  for (const f of activeJoints(doc)) if (f.comp1 === c || (gid && groups.get(f.comp1) === gid)) j = f;
  return j;
}
