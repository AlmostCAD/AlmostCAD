// (0.113.0 c114c) Parameter names inside a configuration table (src/doc/configs.js), renamed: when a parameter is
// renamed in the design (Doc.renameParam) and when an inserted design's parameters take this design's names. Pure, and
// apart from configs.js so the document model can use it without importing the rest.

const wordRe = (n) => new RegExp(`(?<![A-Za-z0-9_])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'g');

/** Parameter names in a table (columns, {Name} in part numbers, rules) renamed after a paste (pmap old -> new). */
export function renameTableParams(t, pmap) {
  if (!t || !pmap?.size) return t;
  const pairs = [...pmap].filter(([a, b]) => a !== b);
  if (!pairs.length) return t;
  const swap = (s) => { let out = String(s ?? ''); const tmp = pairs.map(([a, b], k) => [a, `zzcfg${k}x`, b]); for (const [a, x] of tmp) out = out.replace(wordRe(a), x); for (const [, x, b] of tmp) out = out.split(x).join(b); return out; };
  for (const c of t.columns) if ((c.kind === 'param' || c.kind === 'joint') && pmap.has(c.key)) c.key = pmap.get(c.key);
  // in part numbers and descriptions only the {Name} places are names (the rest is words)
  const braces = (x) => String(x ?? '').replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (m, n) => (pmap.has(n) ? `{${pmap.get(n)}}` : m));
  for (const r of t.rows) { r.partNumber = braces(r.partNumber); r.description = braces(r.description); }
  t.rules = (t.rules || []).map((x) => (typeof x === 'string' ? swap(x) : { ...x, text: swap(x.text) }));
  return t;
}

