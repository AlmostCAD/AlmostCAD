// (0.118.0) Plain bodies (and sheet metal parts) in the parts list and the bill of materials: one row for identical ones.
// Body names stay unique (lookups rely on it: the second lug is "LIFTING LUG (2)"), so rows are not made by name alone:
//   - a body given a Part Number (body Properties, or AI control's rename with part_number) is listed by it: every body
//     with the same part number (and the same material) is one row, named for the first one (without its " (n)");
//   - otherwise bodies whose names differ only by the " (n)" suffix share a row when they match in shape (volume, surface
//     area, principal moments, sizes along their principal axes and handedness, src/kernel/shapekeys.js) and material;
//     the row is named without the suffix. A look-alike that differs (a longer lug, a mirror-image one) keeps a row of
//     its own under its own name.
// Pure: no DOM, no kernel (the caller asks the kernel for the shape keys of the bodies that might group).
//
//   baseName(name)                         "LIFTING LUG (3)" -> "LIFTING LUG"
//   sameShape(a, b)                        two shape keys within tolerance
//   groupBodies(items, keys)               items [{id, name, pn, key}] -> [{name, pn, ids}] in the items' order
//   needsKeys(items)                       the ids whose shape keys the grouping needs (they share a base name)
//   bodyShapeKeys(app, ids)                the kernel's keys of those bodies (async)

/** A body's name without the " (n)" a second, third ... copy gets. */
export function baseName(name) {
  return String(name ?? '').replace(/\s+\(\d+\)$/, '');
}

const rel = (a, b, tol, abs = 0) => Math.abs(a - b) <= Math.max(abs, tol * Math.max(Math.abs(a), Math.abs(b)));

/** Two shape keys alike within tolerance (null keys never match). */
export function sameShape(a, b) {
  if (!a || !b) return false;
  if (!rel(a.volume, b.volume, 1e-4, 1e-7) || !rel(a.area, b.area, 1e-4, 1e-6)) return false;
  if (!!a.moments !== !!b.moments) return false;
  if (a.moments && !a.moments.every((m, i) => rel(m, b.moments[i], 2e-3, 1e-9))) return false;
  // sizes along the principal axes, when both have them (a part whose moments differ): within 0.01 in
  if (a.extents && b.extents && !a.extents.every((e, i) => Math.abs(e - b.extents[i]) <= Math.max(0.01, 1e-3 * e))) return false;
  // a mirror image: same everything, the other hand
  if (a.hand && b.hand && a.hand !== b.hand) return false;
  return true;
}

/** The ids whose shape keys matter: bodies with no part number that share a base name (and group) with another one. */
export function needsKeys(items) {
  const by = new Map();
  for (const it of items) {
    if (it.pn) continue;
    const k = `${it.group ?? ''}|${baseName(it.name)}`;
    by.set(k, [...(by.get(k) || []), it.id]);
  }
  return [...by.values()].filter((ids) => ids.length > 1).flat();
}

/**
 * Rows of bodies: items [{id, name, pn, group}] (group: what must also match — the material, a sheet's gauge),
 * keys {id: shape key}. [{name, pn, ids}] in the order the items first appear.
 */
export function groupBodies(items, keys = {}) {
  const rows = [];
  const byPn = new Map();
  const buckets = new Map(); // base name + group -> clusters [{ids, key}]
  for (const it of items) {
    const pn = String(it.pn ?? '').trim();
    if (pn) {
      const k = `${it.group ?? ''}|${pn.toLowerCase()}`;
      let r = byPn.get(k);
      if (!r) { r = { name: baseName(it.name), pn, ids: [] }; byPn.set(k, r); rows.push(r); }
      r.ids.push(it.id);
      continue;
    }
    const bk = `${it.group ?? ''}|${baseName(it.name)}`;
    let cl = buckets.get(bk);
    if (!cl) { cl = []; buckets.set(bk, cl); }
    const key = keys[it.id] || null;
    // (one name exactly — bodies imported or kept under one name — is one part, as it always was)
    let r = cl.find((c) => c.names.includes(it.name) || sameShape(c.key, key));
    if (!r) { r = { names: [], pn: '', ids: [], key }; cl.push(r); rows.push(r); }
    r.ids.push(it.id);
    r.names.push(it.name);
  }
  return rows.map((r) => {
    if (r.names === undefined) return { name: r.name, pn: r.pn, ids: r.ids };
    // one body: its own name; several: the name without the suffix, unless another row of look-alikes has that name
    let name = r.names[0];
    if (r.ids.length > 1) {
      const base = baseName(r.names[0]);
      // (the plain name is another row's when a body of that name is in it, or a part number's row goes by it)
      const taken = rows.some((o) => o !== r && (o.names ? o.names.includes(base) : o.name === base));
      name = taken ? r.names[0] : base;
    }
    return { name, pn: '', ids: r.ids };
  });
}

/** The kernel's shape keys of some bodies ({id: key | null}; {} when none are asked or the kernel cannot say). */
export async function bodyShapeKeys(app, ids) {
  if (!ids.length) return {};
  try { return (await app.kernel.call('shapeKeys', { index: app.doc.marker - 1, ids })).keys || {}; } catch { return {}; }
}
