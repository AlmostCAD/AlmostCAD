// (0.118.0 B8x) Every AI tool refuses an argument it does not know, in one place, from the tool's own schema: a key
// spelled wrong ("add_geometry" for edit_sketch's "geometry") used to be dropped without a word and the call answered
// "ok" with nothing done. Automation.call (every AlmostCAD tool, from MCP, the Brain panel or a script) and the MCP
// bridge (AlmostTakeoff's and AlmostPDF's tools too) refuse it, naming the arguments the tool takes.
//
// Pure (no DOM, no app): unknownArgs(tool, args) -> the refusal's words, or null when every key is known.

/**
 * Keys a tool's handler takes that its schema does not offer: the words AIs use for another key (aliases) and what the
 * host itself adds to a call (drawing_sheet read_spec: the main process reads the PDF and hands its bytes in).
 */
export const ALSO_ACCEPTED = {
  shop: ['id'],                        // a machine by "id" (machine)
  scene_settings: ['aperture'],        // f_stop
  document: ['target', 'configuration'], // config_column's targets, config_switch's name
  simulation: ['body'],                // bodies
  cam: ['units'],                      // the programs are inches: anything else is refused with the reason
  drawing_sheet: ['bytes'],            // added by the host (read_spec), never by the AI
};

/** How far apart two words are (edits), for "did you mean". */
function distance(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** The known key a wrong one most likely meant (a spelling slip, or one inside the other: add_geometry -> geometry). */
function closest(key, known) {
  const k = key.toLowerCase().replace(/[-\s]/g, '_');
  let best = null, bestD = Infinity;
  for (const w of known) {
    const lw = w.toLowerCase();
    if (lw === k) return w;
    const d = distance(k, lw);
    const inside = lw.length >= 3 && (k.includes(lw) || lw.includes(k));
    const score = inside ? Math.min(d, 1.5) : d;
    if (score < bestD) { bestD = score; best = w; }
  }
  return bestD <= Math.max(1.5, Math.min(3, Math.floor(k.length / 4))) ? best : null;
}

/**
 * (0.118.1 B9) Keys a handler takes inside a nested object or list item that its schema does not describe, by the item's
 * place in the schema ("geometry[]": every item of geometry; "effects": the object itself). '*' takes any key there
 * (display_settings' effects also take the menu's own labels).
 */
export const NESTED_ALSO = {
  create_sketch: { 'geometry[]': ['position', 'horizontal', 'vertical', 'auto_constrain', 'direction', 'center1', 'center2'], 'constraints[]': ['about', 'target'] },
  edit_sketch: { 'geometry[]': ['position', 'horizontal', 'vertical', 'auto_constrain', 'direction', 'center1', 'center2'], 'constraints[]': ['about', 'target'] },
  motion: { 'steps[]': ['param'] },
  takeoff: { 'zones[]': ['id', 'makeupPct'] },
  display_settings: { effects: '*' },
};

/** The keys a schema node describes for an object there, or null when it takes any (no properties, or more allowed). */
function objectKeys(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.properties) return node.additionalProperties === true || (node.additionalProperties && typeof node.additionalProperties === 'object') ? null : node.properties;
  // anyOf / oneOf: the object branches' keys, together; a branch that takes any object takes anything
  const alts = node.anyOf || node.oneOf;
  if (!Array.isArray(alts)) return null;
  const objs = alts.filter((a) => a && (a.type === 'object' || a.properties));
  if (!objs.length) return null;
  const out = {};
  for (const a of objs) {
    const k = objectKeys(a);
    if (!k) return null;
    Object.assign(out, k);
  }
  return out;
}

/** The items schema of an array schema node (directly, or its array branch of an anyOf / oneOf), or null. */
function itemsOf(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.items) return node.items;
  const alts = node.anyOf || node.oneOf;
  return Array.isArray(alts) ? alts.find((a) => a && a.items)?.items || null : null;
}

/** Every unknown key under one value: [{path, key, known}] (path like "dims[0].bogus"; where: the schema place). */
function nestedUnknown(node, value, path, where, also, out) {
  if (Array.isArray(value)) {
    const items = itemsOf(node);
    if (items) value.forEach((v, i) => nestedUnknown(items, v, `${path}[${i}]`, `${where}[]`, also, out));
    return;
  }
  if (!value || typeof value !== 'object') return;
  const props = objectKeys(node);
  if (!props) return;
  const extra = also[where];
  if (extra === '*') return;
  const known = Object.keys(props);
  for (const [k, v] of Object.entries(value)) {
    if (Object.hasOwn(props, k)) nestedUnknown(props[k], v, `${path}.${k}`, `${where}.${k}`, also, out);
    else if (!(extra || []).includes(k)) out.push({ path: `${path}.${k}`, key: k, known, at: path });
  }
}

/**
 * The words refusing a call's unknown keys, or null. tool: {name, inputSchema}; args: the call's arguments. A tool
 * whose schema lists no properties, or allows more (additionalProperties), takes anything. (0.118.1 B9) Inside: an
 * object or a list's items the schema describes (properties) refuse a key they do not list too, named by its path
 * ("dims[0].bogus").
 */
export function unknownArgs(tool, args) {
  if (!tool || !args || typeof args !== 'object' || Array.isArray(args)) return null;
  const schema = tool.inputSchema || {};
  const props = schema.properties || {};
  if (schema.additionalProperties === true || schema.additionalProperties && typeof schema.additionalProperties === 'object') return null;
  const known = Object.keys(props);
  const also = ALSO_ACCEPTED[tool.name] || [];
  const bad = Object.keys(args).filter((k) => !Object.hasOwn(props, k) && !also.includes(k));
  if (bad.length) {
    const hints = bad.map((k) => { const c = closest(k, known); return c ? `"${k}" (did you mean "${c}"?)` : `"${k}"`; });
    const list = known.length ? `${tool.name} takes: ${known.join(', ')}` : `${tool.name} takes no arguments`;
    return `${tool.name}: ${bad.length === 1 ? 'unknown argument' : 'unknown arguments'} ${hints.join(', ')}. Nothing was done. ${list}`;
  }
  const inner = [];
  const nestedAlso = NESTED_ALSO[tool.name] || {};
  for (const [k, v] of Object.entries(args)) nestedUnknown(props[k], v, k, k, nestedAlso, inner);
  if (!inner.length) return null;
  const hints = inner.map((x) => { const c = closest(x.key, x.known); return c ? `"${x.path}" (did you mean "${x.at}.${c}"?)` : `"${x.path}"`; });
  // what each place takes, once a place
  const takes = [...new Map(inner.map((x) => [x.at.replace(/\[\d+\]/g, '[]'), x.known])).entries()].map(([at, ks]) => `${at.replace(/\[\]/g, '[...]')} takes: ${ks.join(', ')}`);
  return `${tool.name}: ${inner.length === 1 ? 'unknown key' : 'unknown keys'} ${hints.join(', ')}. Nothing was done. ${takes.join('; ')}`;
}
