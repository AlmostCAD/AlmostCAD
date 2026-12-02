// (c120m fix round) Where an undo or redo must start rebuilding: the engine keeps every step before the first one that
// differs, so taking back the last step of a big mesh's design does not read and repair the whole mesh again.

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The first feature a rebuild from design data `a` to `b` must start at: where their features first differ, the first
 * feature that uses a parameter that differs (or one whose expression uses one), or either's marker if that is sooner;
 * 0 when anything else a rebuild reads differs (settings, sheet rules, duct standards, flat patterns).
 */
export function firstModelChange(a, b) {
  const rest = (d) => JSON.stringify([d.settings, d.sheetRules, d.activeSheetRule, d.ductStandards, d.flatPatterns]);
  if (rest(a) !== rest(b)) return 0;
  const fa = a.features || [], fb = b.features || [];
  let i = 0;
  while (i < fa.length && i < fb.length && JSON.stringify(fa[i]) === JSON.stringify(fb[i])) i++;
  // parameters that differ, and every parameter whose expression reads one of them
  const pa = a.params || {}, pb = b.params || {};
  const changed = new Set([...new Set([...Object.keys(pa), ...Object.keys(pb)])].filter((n) => JSON.stringify(pa[n]) !== JSON.stringify(pb[n])));
  if (changed.size) {
    const all = { ...pa, ...pb };
    for (let grew = true; grew;) {
      grew = false;
      const re = new RegExp(`(^|[^A-Za-z0-9_])(${[...changed].map(esc).join('|')})(?![A-Za-z0-9_])`);
      for (const [n, p] of Object.entries(all)) if (!changed.has(n) && re.test(JSON.stringify(p))) { changed.add(n); grew = true; }
    }
    const re = new RegExp(`(^|[^A-Za-z0-9_])(${[...changed].map(esc).join('|')})(?![A-Za-z0-9_])`);
    for (let k = 0; k < i; k++) if (re.test(JSON.stringify(fa[k])) || re.test(JSON.stringify(fb[k]))) { i = k; break; }
  }
  const ma = a.marker ?? fa.length, mb = b.marker ?? fb.length;
  return Math.max(0, Math.min(i, ma, mb));
}
