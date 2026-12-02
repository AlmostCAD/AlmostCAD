// (0.118.0) Bodies hidden in one drawing view (pure, Node-tested). A body hidden in DESIGN drops out of every view; a
// body hidden in a VIEW drops out of that view alone, so a framing plan without the deck can sit on the sheet beside
// the plan with the deck. Stored on the view as `hideBodies: [bodyId, ...]` (the GUI's Edit View > Bodies and
// right-click > Hide in This View, and the AI's edit_view hide_bodies / show_bodies, write the same field).
//
//   ownHidden(view) -> the view's own list, or null when it has none (never set)
//   hiddenOf(sheet, view) -> the body ids the view leaves out: its own list; a projected, section or auxiliary view
//       with no list of its own follows its parent's (live); a detail view always shows what its parent shows
//   isHidden(list, id) -> whether a body id is in a list (by its id alone: the bodies one step makes - two plates of
//       one multi-profile extrude, "x" and "x~1" - are bodies of their own, each hidden or shown by itself)
//   followsParent(sheet, view) -> whether the view's hidden bodies come from its parent
//   setHidden(sheet, view, ids) -> sets the view's own list and carries the change to the child views that have lists
//       of their own where they agreed with the view before (a body hidden in a plan is hidden in the elevation
//       projected from it, unless the elevation had been set otherwise); returns the views changed
//   hideIn(sheet, view, ids) / showAllIn(sheet, view) -> setHidden with ids added / with none
//   annotBodies(dm) -> the body ids a dimension, symbol or center mark hangs on (its anchors' bodies)
//   hiddenAnnots(sheet) -> { dims: Set, balloons: Set, marks: Set } of the annotations that hang on a body hidden in
//       their view: kept in the file (they come back when the body is shown), not drawn, printed or exported

const CHILD = new Set(['projected', 'section', 'aux', 'detail']);

/** The view's own list, or null when it has none. */
export const ownHidden = (view) => (Array.isArray(view?.hideBodies) ? view.hideBodies : null);

/**
 * Whether a body id is in a list. (0.118.1 B9) By its id alone: "x~1" used to count as "x", so hiding Body2 of a
 * two-profile extrude (ids extrude_X and extrude_X~1) hid Body1 too and the view went empty.
 */
export function isHidden(list, id) {
  if (!list?.length || id == null) return false;
  return list.includes(id);
}

const parentOf = (sheet, view) => (view?.parent ? (sheet?.views || []).find((v) => v.id === view.parent) || null : null);

/** Whether the view's hidden bodies come from its parent (see the header). */
export function followsParent(sheet, view) {
  if (!view || !CHILD.has(view.type)) return false;
  if (view.type !== 'detail' && ownHidden(view)) return false;
  return !!parentOf(sheet, view);
}

/** The body ids the view leaves out (see the header). */
export function hiddenOf(sheet, view, depth = 0) {
  if (!view || depth > 20) return [];
  if (followsParent(sheet, view)) return hiddenOf(sheet, parentOf(sheet, view), depth + 1);
  return ownHidden(view) ? [...view.hideBodies] : [];
}

const uniq = (a) => [...new Set((a || []).filter((x) => typeof x === 'string' && x))];

/** Sets the view's own list and carries the change to its children (see the header). Returns the views changed. */
export function setHidden(sheet, view, ids) {
  const changed = [];
  const walk = (v, next, depth) => {
    if (depth > 20) return;
    const before = hiddenOf(sheet, v);
    v.hideBodies = uniq(next);
    changed.push(v);
    for (const c of sheet?.views || []) {
      if (c.parent !== v.id || c.type === 'detail' || !ownHidden(c)) continue;
      // a child with a list of its own takes the change body by body where it agreed with its parent before
      let mine = [...c.hideBodies];
      const after = v.hideBodies;
      for (const id of new Set([...before, ...after])) {
        const was = isHidden(before, id), now = isHidden(after, id);
        if (was === now || isHidden(mine, id) !== was) continue;
        mine = now ? [...mine, id] : mine.filter((x) => x !== id);
      }
      if (mine.length !== c.hideBodies.length || mine.some((x, i) => x !== c.hideBodies[i])) walk(c, mine, depth + 1);
    }
  };
  if (view?.type === 'detail') return changed; // a detail view shows what its parent shows
  walk(view, ids, 0);
  return changed;
}

/** Adds bodies to the view's hidden ones. */
export const hideIn = (sheet, view, ids) => setHidden(sheet, view, [...hiddenOf(sheet, view), ...uniq(ids)]);

/** Shows every body the view hides. */
export const showAllIn = (sheet, view) => setHidden(sheet, view, []);

/** The body ids a dimension, symbol or center mark hangs on. */
export function annotBodies(dm) {
  const out = [];
  const take = (an) => { if (an && typeof an === 'object' && an.body != null) out.push(an.body); };
  if (!dm || typeof dm !== 'object') return out;
  take(dm.a); take(dm.b); take(dm.circle); take(dm.ta); take(dm.o); take(dm.ref);
  if (Array.isArray(dm.lines)) for (const l of dm.lines) if (Array.isArray(l)) { take(l[0]); take(l[1]); }
  return out;
}

/** The annotations hanging on a body hidden in their view (see the header). */
export function hiddenAnnots(sheet) {
  const out = { dims: new Set(), balloons: new Set(), marks: new Set() };
  const views = sheet?.views || [];
  if (!views.some((v) => ownHidden(v)?.length)) return out;
  const hid = new Map(views.map((v) => [v.id, hiddenOf(sheet, v)]));
  const on = (viewId, ids) => { const h = hid.get(viewId); return !!h?.length && ids.some((id) => isHidden(h, id)); };
  for (const dm of sheet.dims || []) if (dm?.view && on(dm.view, annotBodies(dm))) out.dims.add(dm.id);
  for (const b of sheet.balloons || []) if (b?.view && b.body != null && on(b.view, [b.body])) out.balloons.add(b.id);
  for (const m of sheet.marks || []) if (m?.view && on(m.view, annotBodies(m))) out.marks.add(m.id);
  return out;
}
