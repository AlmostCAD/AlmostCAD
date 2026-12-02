// MANUFACTURE (CAM): the tool library and feeds and speeds. Pure (no DOM): the sample library (data/tools.json), the
// person's own tools (prefs.camTools = { tools: [tool], feeds: { [toolId]: { [material]: { sfm, chip } } } }, a
// setting kept on this PC, not an undo step), the materials (data/feeds.json) and what a tool runs at in a material.
//
//   libraryTools(prefs, kind)          [tool] the sample library and My Tools ('mill' | 'turn'), each with .lib
//   toolById(prefs, id)                a tool from either library (null when none)
//   feedsFor(tool, material, machine, prefs, { engage }) -> { rpm, feed, plunge, ramp, ipr?, sfm, chip, css? }
//   toolWords(tool)                    'T3 1/4" flat end mill, 3 flute'
//   gaugeLength(tool)                  holder length + stickout (spindle nose to tip)
import TOOLS from './data/tools.json' with { type: 'json' };
import FEEDS from './data/feeds.json' with { type: 'json' };

export { TOOLS, FEEDS };
export const MATERIALS = Object.entries(FEEDS.materials).map(([id, m]) => ({ id, name: m.name }));
export const MILL_TYPES = { flat: 'Flat end mill', ball: 'Ball end mill', bull: 'Bull nose end mill', chamfer: 'Chamfer mill', drill: 'Drill', spot: 'Spot drill', tap: 'Tap', threadmill: 'Thread mill', face: 'Face mill' };
export const TURN_TYPES = { turn: 'Turning (rough)', finish: 'Turning (finish)', groove: 'Grooving', lthread: 'Threading', part: 'Parting', ldrill: 'Drill (on center)' };
export const TYPE_WORDS = { ...MILL_TYPES, ...TURN_TYPES };
export const isTurnType = (t) => Object.hasOwn(TURN_TYPES, t);

const holderOf = (t) => (typeof t.holder === 'string' ? TOOLS.holders[t.holder] || null : t.holder || null);
/** A tool as the operations read it: the holder as numbers, the kind, the library it came from. */
export function normTool(t, lib = 'sample') {
  const h = holderOf(t);
  return { ...t, kind: isTurnType(t.type) ? 'turn' : 'mill', holder: h ? { d: h.d, len: h.len, name: h.name || '' } : null, lib };
}
export function camPrefs(prefs) {
  const c = prefs?.camTools;
  return { tools: Array.isArray(c?.tools) ? c.tools : [], feeds: c?.feeds && typeof c.feeds === 'object' ? c.feeds : {} };
}
export function libraryTools(prefs, kind = null) {
  const own = camPrefs(prefs).tools.map((t) => normTool(t, 'mine'));
  const sample = [...TOOLS.mill, ...TOOLS.turn].map((t) => normTool(t, 'sample'));
  return [...own, ...sample].filter((t) => !kind || t.kind === kind);
}
export function toolById(prefs, id) {
  return libraryTools(prefs).find((t) => t.id === id) || null;
}

/** "1/4"" for a common fraction (to 1/64), else 0.201". */
export function inchWords(v) {
  for (const d of [2, 4, 8, 16, 32, 64]) { const n = Math.round(v * d); if (n && Math.abs(n / d - v) < 1e-6) { const g = gcd(n, d); const w = Math.floor(n / d); const r = (n % d) / g; return w && r ? `${w}-${r}/${d / g}"` : w ? `${w}"` : `${n / g}/${d / g}"`; } }
  return `${Math.round(v * 10000) / 10000}"`;
}
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
export const toolWords = (t) => (t ? `T${t.number} ${t.desc || TYPE_WORDS[t.type] || 'Tool'}` : 'No tool');
/** Spindle nose to the tool's tip: the holder's length and the tool's stickout below it. */
export const gaugeLength = (t) => (t?.holder?.len || 0) + (t?.stickout || t?.len || 0);

/** A value read between the rows of a [[d, v], ...] table (the ends held). */
export function between(rows, d) {
  if (!rows?.length) return 0;
  if (d <= rows[0][0]) return rows[0][1];
  for (let i = 1; i < rows.length; i++) {
    if (d <= rows[i][0]) { const [d0, v0] = rows[i - 1], [d1, v1] = rows[i]; return v0 + ((v1 - v0) * (d - d0)) / (d1 - d0); }
  }
  return rows[rows.length - 1][1];
}
export function materialOf(id) {
  return FEEDS.materials[id] ? { id, ...FEEDS.materials[id] } : { id: 'aluminum', ...FEEDS.materials.aluminum };
}

const r0 = (v) => Math.round(v);
const r1 = (v) => Math.round(v * 10) / 10;
/**
 * What a tool runs at in a material on a machine (the shop's own numbers in My Tools win): rpm from the surface speed
 * (held to the machine's top speed), the feed from the chip load per tooth (held to the machine's top feed), the plunge
 * and ramp feeds. engage: the radial engagement (inches) of a constant-engagement path - the chip thins and the feed
 * rises to keep the chip load (at most twice).
 */
export function feedsFor(tool, material, machine, prefs = null, { engage = null } = {}) {
  const m = materialOf(material);
  // My Tools' numbers, else the ones the design kept with its copy of the tool (0.118: a tool taken out of My Tools left
  // its operations on the table's numbers without a word), else the table's
  const own = camPrefs(prefs).feeds[tool?.id]?.[m.id] || tool?.feeds?.[m.id] || null;
  const maxRpm = machine?.maxRpm || 10000, maxFeed = machine?.maxFeed || 500;
  if (!tool) return null;
  if (isTurnType(tool.type)) {
    const tu = m.turn;
    const sfm = own?.sfm ?? tu.sfm;
    const ipr = own?.ipr ?? (tool.type === 'finish' ? tu.finishIpr : tool.type === 'groove' ? tu.grooveIpr : tool.type === 'part' ? tu.partIpr : tool.type === 'ldrill' ? between(m.drillIpr, tool.d || 0.25) : tool.type === 'lthread' ? 0 : tu.roughIpr);
    const drillRpm = tool.type === 'ldrill' ? Math.min(maxRpm, r0((m.drillSfm[tool.material === 'carbide' ? 'carbide' : 'hss'] * 3.82) / (tool.d || 0.25))) : null;
    return { css: tool.type !== 'ldrill' && tool.type !== 'lthread', sfm, ipr, maxRpm, rpm: drillRpm ?? (tool.type === 'lthread' ? Math.min(maxRpm, 600) : Math.min(maxRpm, 1500)), doc: own?.doc ?? tu.doc, threadRpm: Math.min(maxRpm, 600), own: !!own };
  }
  const D = tool.d || 0.25;
  const mat = tool.material === 'hss' ? 'hss' : 'carbide';
  if (tool.type === 'drill' || tool.type === 'spot') {
    const sfm = own?.sfm ?? m.drillSfm[mat];
    const rpm = Math.min(maxRpm, r0((sfm * 3.82) / D));
    const ipr = own?.ipr ?? between(m.drillIpr, D);
    const feed = Math.min(maxFeed, r1(rpm * ipr));
    return { sfm, rpm, ipr, feed, plunge: feed, ramp: feed, own: !!own };
  }
  if (tool.type === 'tap') {
    const sfm = own?.sfm ?? m.tapSfm;
    const rpm = Math.min(maxRpm, r0((sfm * 3.82) / D));
    const pitch = 1 / (tool.tpi || 20);
    const feed = Math.round(rpm * pitch * 1000) / 1000;   // a tap's feed is its pitch a turn
    return { sfm, rpm, ipr: pitch, feed, plunge: feed, ramp: feed, own: !!own };
  }
  const sfm = own?.sfm ?? m.sfm[mat];
  const rpm = Math.min(maxRpm, r0((sfm * 3.82) / D));
  let chip = own?.chip ?? between(m.chip, D);
  if (engage && engage > 0 && engage < D / 2) chip = Math.min(chip * 2, (chip * D) / (2 * Math.sqrt(D * engage - engage * engage)));
  const flutes = Math.max(1, tool.flutes || 2);
  const feed = Math.min(maxFeed, r1(rpm * flutes * chip));
  return { sfm, rpm, chip, feed, plunge: r1(feed * 0.4), ramp: r1(feed * 0.7), own: !!own };
}

/** The default step-overs and step-downs of an operation family for a tool, inches. */
export function passDefaults(family, tool) {
  const p = FEEDS.passes[family] || FEEDS.passes.pocket;
  const D = tool?.d || 0.25;
  const out = {};
  for (const [k, v] of Object.entries(p)) if (typeof v === 'number') out[k] = Math.round(v * D * 10000) / 10000;
  if (tool?.fluteLen && out.stepdown) out.stepdown = Math.min(out.stepdown, Math.round(tool.fluteLen * 0.9 * 10000) / 10000);
  return out;
}

/** A tool record checked before My Tools keeps it: words for what is wrong, else null. */
export function toolProblem(t) {
  if (!t || typeof t !== 'object') return 'No tool';
  if (!Object.hasOwn(TYPE_WORDS, t.type)) return `Type: one of ${Object.entries(TYPE_WORDS).map(([k, w]) => `${w} (${k})`).join(', ')}`;
  if (!(Number.isInteger(t.number) && t.number >= 1 && t.number <= 999)) return 'Tool number: a whole number from 1 to 999';
  if (isTurnType(t.type)) {
    if ((t.type === 'groove' || t.type === 'part') && !(t.width > 0)) return 'Width: more than 0';
    if (t.type === 'ldrill' && !(t.d > 0)) return 'Diameter: more than 0';
    if (t.noseR !== undefined && !(t.noseR >= 0)) return 'Nose radius: 0 or more';
    return null;
  }
  if (!(t.d > 0 && t.d <= 12)) return 'Diameter: more than 0 and at most 12"';
  if (!(t.flutes >= 1 && t.flutes <= 20)) return 'Flutes: 1 to 20';
  if (!(t.fluteLen > 0)) return 'Flute length: more than 0';
  if (!(t.stickout > 0)) return 'Stickout: more than 0';
  if (t.type === 'bull' && !(t.corner > 0 && t.corner < t.d / 2)) return 'Corner radius: more than 0 and less than half the diameter';
  return null;
}
