// CUT workspace (0.116.0): what the design keeps (doc.data.cut) and the shop's stock and machines (its settings), pure.
//
//   doc.data.cut = {
//     parts:    [{ id, name, src, qty, material, T, gauge, grain, priority }]
//               src = { kind: 'flat', body }                      a sheet metal body's flat pattern
//                   | { kind: 'face', body, face: storedRef }     a flat plate body, by the face it lies on
//                   | { kind: 'profile', sketch, key }            a closed sketch profile (its holes with it)
//                   | { kind: 'dxf', asset, file, index }         outline `index` of a DXF file kept in the design
//     settings: { gap, margin, step, inHoles, remnantsFirst, timeLimit (s), tries, machine, sizes: [size ids] | null }
//     nests:    [{ id, key (material|T), material, T, gauge, machine, settings, sigs: { partId: sig }, made,
//                  sheets: [{ stock, length, placed: [{ id, n, x, y, a }], area, used, util }], left: [{ id, count }] }]
//   }
// Every change is one undo step (app.editState, nothing rebuilds). The parts' outlines are not kept: they are worked
// out again from the design (src/cut/sources.js), and a nest whose parts changed since is out of date (`sigs`).
//
//   prefs.cutStock    = { library: [{ id, size, material ('*' any), T (null any), onHand (null: not counted) }],
//                         remnants: [{ id, name, material, T, gauge, w, h, outline | null, from, made }] }
//   prefs.cutMachines = { plasma: { feeds, leads, leadIn, leadOut }, laser: {...} }   the shop's own numbers
import STOCK from './stock.json' with { type: 'json' };
import MACHINES from './machines.json' with { type: 'json' };
import { STANDARDS as SHEET } from '../sheet/rules.js';
import { uid } from '../core/events.js';
import { GRAINS } from './nest.js';

export { STOCK, MACHINES };
export const MATERIALS = SHEET.materials.map((m) => ({ id: m.id, name: m.name, gauges: m.gauges || [], plates: m.plates || [] }));
export const GRAIN_WORDS = { free: 'Free', '0-180': '0 or 180 only', none: 'None (as drawn)' };
export const SOURCE_WORDS = { flat: 'Flat pattern', face: 'Flat plate', profile: 'Sketch profile', dxf: 'DXF file' };
export const PRIORITY_DEFAULT = 5;

/** A material by its id (or its name, any case). */
export function materialOf(id) {
  const k = String(id ?? '').trim().toLowerCase();
  return MATERIALS.find((m) => m.id === k || m.name.toLowerCase() === k) || null;
}
/** The thicknesses a material comes in: [{ T, gauge (or null), label }]. */
export function thicknessesOf(material) {
  const m = materialOf(material);
  if (!m) return [];
  return [
    ...m.gauges.map(([g, T]) => ({ T, gauge: String(g), label: `${g} ga (${T.toFixed(4)}")` })),
    ...m.plates.map((T) => ({ T, gauge: null, label: `${fracIn(T)} (${T.toFixed(4)}")` })),
  ];
}
/** 0.1875 -> 3/16" (to 1/64), else the decimal. */
export function fracIn(T) {
  for (const d of [2, 4, 8, 16, 32, 64]) { const n = Math.round(T * d); if (Math.abs(n / d - T) < 1e-6 && n) { const g = gcd(n, d); return `${n / g}/${d / g}"`; } }
  return `${T.toFixed(4)}"`;
}
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
/** "Galvanized steel 24 ga" / "Carbon steel plate 3/16"" */
export function stockWords(material, T, gauge) {
  const m = materialOf(material);
  const name = m ? m.name : String(material || 'Any material');
  if (gauge) return `${name} ${gauge} ga`;
  return Number.isFinite(T) ? `${name} ${fracIn(T)}` : name;
}
/** The key one nest is made for: one material at one thickness (one nest per material and gauge). */
export const groupKey = (material, T) => `${material}|${Number(T).toFixed(4)}`;

// ------------------------------------------------------------------ the design's cutting data
export function nestDefaults() {
  const n = MACHINES.nest;
  return { gap: n.gap, margin: n.margin, step: n.step, inHoles: true, remnantsFirst: true, timeLimit: n.timeLimit, tries: n.tries, machine: 'plasma', sizes: null };
}
/** The design's cutting data, made the first time it is asked for when `make`. */
export function cutData(data, make = false) {
  if (!data.cut && make) data.cut = { parts: [], nests: [], settings: nestDefaults() };
  const c = data.cut;
  if (c) {
    if (!Array.isArray(c.parts)) c.parts = [];
    if (!Array.isArray(c.nests)) c.nests = [];
    c.settings = { ...nestDefaults(), ...(c.settings || {}) };
  }
  return c || null;
}
export const partsOf = (data) => data.cut?.parts || [];
export const nestsOf = (data) => data.cut?.nests || [];
export const settingsOf = (data) => ({ ...nestDefaults(), ...(data.cut?.settings || {}) });

/** A clean part record from what a dialog or a tool gives. Throws in words. */
export function cleanPart(p) {
  const m = materialOf(p.material);
  if (!m) throw new Error(`Material: "${p.material}" is not one of ${MATERIALS.map((x) => x.name).join(', ')}`);
  const T = Number(p.T);
  if (!(T > 0)) throw new Error('Thickness: pick a gauge or thickness');
  const th = thicknessesOf(m.id).find((x) => Math.abs(x.T - T) < 1e-6);
  const qty = Math.round(Number(p.qty ?? 1));
  if (!(qty >= 1 && qty <= 10000)) throw new Error('Quantity: a whole number from 1 to 10,000');
  const grain = p.grain ?? 'free';
  if (!GRAINS.includes(grain)) throw new Error(`Rotation: "${grain}" is not one of free, 0-180, none`);
  const priority = Math.round(Number(p.priority ?? PRIORITY_DEFAULT));
  if (!(priority >= 1 && priority <= 9)) throw new Error('Priority: a whole number from 1 (nested first) to 9 (last)');
  // 0.115.0 fix: Tauto = the thickness is the design's (a flat pattern's rule, a plate's own) and follows it; Mauto = the
  // material is the sheet metal rule's and follows it (followDesign)
  const fromDesign = p.src?.kind === 'flat' || p.src?.kind === 'face';
  return { id: p.id || uid('cutp'), name: String(p.name || 'Part').trim() || 'Part', src: p.src, qty, material: m.id, T, gauge: th?.gauge ?? (p.gauge || null), grain, priority,
    ...(fromDesign && p.Tauto ? { Tauto: true } : {}), ...(p.src?.kind === 'flat' && p.Mauto ? { Mauto: true } : {}) };
}

/**
 * A design thickness on a material's list: the nearest gauge or plate within 0.003", else the thickness itself.
 * -> { T, gauge }
 */
export function snapThickness(material, designT) {
  const list = thicknessesOf(material);
  const near = list.reduce((b, x) => (!b || Math.abs(x.T - designT) < Math.abs(b.T - designT) ? x : b), null);
  if (near && Math.abs(near.T - designT) <= 0.003) return { T: near.T, gauge: near.gauge };
  return { T: Math.round(designT * 10000) / 10000, gauge: null };
}

/**
 * 0.115.0 fix: the parts follow the design. A part whose thickness is the design's (Tauto) takes the thickness its
 * source has now, and a flat pattern whose material is its rule's (Mauto) the rule's material - so a part may move to
 * another material and thickness (another nest; the one it was in is then out of date). geom: Map(partId -> what
 * sources.js partGeometry gave: { T, M }). Changes the part records in place (they are worked out from the design,
 * like the outlines: Undo of the design change brings the old ones back). -> [{ id, name, from, to }] (words)
 */
export function followDesign(data, geom) {
  const out = [];
  for (const p of partsOf(data)) {
    const r = geom?.get(p.id);
    if (!r?.geom) continue;
    const from = stockWords(p.material, p.T, p.gauge);
    let material = p.material, T = p.T, gauge = p.gauge;
    if (p.Mauto && r.M && materialOf(r.M) && r.M !== material) material = r.M;
    if (p.Tauto && r.T > 0) ({ T, gauge } = snapThickness(material, r.T));
    else if (material !== p.material) gauge = thicknessesOf(material).find((x) => Math.abs(x.T - T) < 1e-6)?.gauge ?? null;
    if (material === p.material && Math.abs(T - p.T) < 1e-6 && (gauge || null) === (p.gauge || null)) continue;
    Object.assign(p, { material, T, gauge: gauge || null });
    out.push({ id: p.id, name: p.name, from, to: stockWords(material, T, gauge) });
  }
  return out;
}

/** A name no part has yet: "Bracket", "Bracket (2)"... */
export function freeName(data, name) {
  const used = new Set(partsOf(data).map((p) => p.name.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let k = 2; ; k++) if (!used.has(`${name} (${k})`.toLowerCase())) return `${name} (${k})`;
}

export function addParts(data, list) {
  const c = cutData(data, true);
  const out = [];
  for (const p of list) { const q = cleanPart({ ...p, name: freeName(data, p.name || 'Part') }); c.parts.push(q); out.push(q); }
  return out;
}
export function editPart(data, id, fields) {
  const c = cutData(data, true);
  const k = c.parts.findIndex((p) => p.id === id);
  if (k < 0) throw new Error('That part is no longer in the list');
  const was = c.parts[k];
  // a thickness picked by hand stops following the design (Tauto only when the edit asks for the design's again); a
  // material picked by hand stops following the sheet metal rule
  const link = {};
  if (fields.T !== undefined) link.Tauto = !!fields.Tauto && Math.abs(Number(fields.T) - was.T) < 1e-6 ? true : !!fields.Tauto;
  if (fields.material !== undefined && fields.material !== was.material) link.Mauto = !!fields.Mauto;
  const next = cleanPart({ ...was, ...fields, ...link, id });
  if (fields.name && next.name.toLowerCase() !== c.parts[k].name.toLowerCase()) next.name = freeName({ cut: { parts: c.parts.filter((_, i) => i !== k) } }, next.name);
  c.parts[k] = next;
  return next;
}
export function removeParts(data, ids) {
  const c = cutData(data, true);
  const set = new Set(ids);
  c.parts = c.parts.filter((p) => !set.has(p.id));
  // a nest keeps its record (out of date: a part is gone) until it is nested again or removed
}
export function setSettings(data, s) {
  const c = cutData(data, true);
  c.settings = { ...c.settings, ...s };
}

/** The parts by the nest they go into: Map(key -> { key, material, T, gauge, parts }). */
export function groupsOf(data) {
  const g = new Map();
  for (const p of partsOf(data)) {
    const k = groupKey(p.material, p.T);
    if (!g.has(k)) g.set(k, { key: k, material: p.material, T: p.T, gauge: p.gauge, parts: [] });
    g.get(k).parts.push(p);
  }
  return g;
}

/** Keep a nest made for one material and thickness (it replaces the one before it). */
export function putNest(data, rec) {
  const c = cutData(data, true);
  const k = c.nests.findIndex((n) => n.key === rec.key);
  const n = { id: rec.id || uid('nest'), ...rec };
  if (k >= 0) c.nests[k] = n; else c.nests.push(n);
  return n;
}
export function removeNest(data, id) {
  const c = cutData(data, true);
  c.nests = c.nests.filter((n) => n.id !== id);
}

/**
 * Why a nest is out of date (words), or null: a part changed shape, quantity, material, turn rule or priority, a part
 * was added to its material and thickness or taken away. sigNow: Map(partId -> geometry fingerprint now).
 */
export function staleWhy(data, nest, sigNow) {
  const parts = partsOf(data).filter((p) => groupKey(p.material, p.T) === nest.key);
  const had = nest.sigs || {};
  const now = new Set(parts.map((p) => p.id));
  for (const id of Object.keys(had)) {
    if (now.has(id)) continue;
    const moved = partsOf(data).find((p) => p.id === id);
    return moved ? `${moved.name} is now ${stockWords(moved.material, moved.T, moved.gauge)} (its material or thickness changed)` : 'a part was taken off the list';
  }
  for (const p of parts) {
    const h = had[p.id];
    if (!h) return `${p.name} was added`;
    if (h.qty !== p.qty || h.grain !== p.grain || h.priority !== p.priority) return `${p.name}'s quantity or nesting rules changed`;
    const s = sigNow?.get(p.id);
    if (s && s !== h.sig) return `${p.name} changed in the design`;
    // 0.115.0 fix: a part whose source is gone is left out of the programs (said there), not a reason to nest again
  }
  return null;
}

/** Turn and move one placed part (a manual edit); `n` = which of its copies. */
export function movePlaced(data, nestId, sheetIdx, pk, pose) {
  const n = nestsOf(data).find((x) => x.id === nestId);
  const sh = n?.sheets?.[sheetIdx];
  if (!sh?.placed?.[pk]) throw new Error('That part is no longer on the sheet');
  Object.assign(sh.placed[pk], pose);
  n.edited = true;
}

// ------------------------------------------------------------------ the shop's stock (its settings)
export const SIZES = STOCK.sizes;
export const sizeOf = (id) => SIZES.find((s) => s.id === id) || null;

export function stockPrefs(prefs) {
  const c = prefs?.cutStock && typeof prefs.cutStock === 'object' ? prefs.cutStock : {};
  const library = Array.isArray(c.library) ? c.library.filter((r) => r && sizeOf(r.size)) : STOCK.library.map((r, i) => ({ id: `lib${i + 1}`, ...r }));
  const remnants = Array.isArray(c.remnants) ? c.remnants.filter((r) => r && r.w > 0 && r.h > 0) : [];
  return { library: library.map((r, i) => ({ id: r.id || `lib${i + 1}`, size: r.size, material: r.material || '*', T: Number.isFinite(r.T) ? r.T : null, onHand: Number.isFinite(r.onHand) ? r.onHand : null })), remnants };
}
const matches = (r, material, T) => (r.material === '*' || r.material === material) && (r.T === null || Math.abs(r.T - T) < 1e-6);

/** The library rows a material and thickness can be nested on (remnants of it too). */
export function stockRowsFor(prefs, material, T) {
  const s = stockPrefs(prefs);
  return { library: s.library.filter((r) => matches(r, material, T)), remnants: s.remnants.filter((r) => r.material === material && Math.abs(r.T - T) < 1e-6) };
}

/**
 * What a nest may use, in the order it is offered: the remnants of its material and thickness first (when asked; when
 * not, only when there is no new stock for it), then the sizes chosen (or every size the library has for it), each with how many there are (Infinity when not
 * counted) - only what the machine's bed holds. -> { stock: [nest.js stock], refused: [words] }
 */
export function stockFor(prefs, { material, T, sizes = null, remnantsFirst = true, bed = [120, 60] }) {
  const rows = stockRowsFor(prefs, material, T);
  const fitsBed = (w, h) => (w <= bed[0] + 1e-6 && h <= bed[1] + 1e-6) || (h <= bed[0] + 1e-6 && w <= bed[1] + 1e-6);
  const out = [], refused = [];
  const rem = rows.remnants.map((r) => ({ id: r.id, name: r.name, kind: 'remnant', w: r.w, h: r.h, outline: r.outline || null, qty: 1, remnant: r.id }));
  if (remnantsFirst) out.push(...rem.filter((r) => fitsBed(r.w, r.h)));
  const bySize = new Map();
  for (const r of rows.library) {
    if (sizes && !sizes.includes(r.size)) continue;
    const prev = bySize.get(r.size);
    // a row for this very material and thickness counts over an "any" row
    const specific = (r.material !== '*') + (r.T !== null);
    if (!prev || specific > prev.specific) bySize.set(r.size, { r, specific });
  }
  for (const { r } of bySize.values()) {
    const z = sizeOf(r.size);
    let w = z.w;
    if (z.kind === 'coil') w = Math.min(z.maxLength || z.w, bed[0]);
    if (!fitsBed(w, z.h)) { refused.push(`${z.name} does not fit the table`); continue; }
    if (r.onHand === 0) { refused.push(`no ${z.name} on hand`); continue; }
    out.push({ id: r.size, name: z.name, kind: z.kind, w, h: z.h, qty: r.onHand === null ? Infinity : r.onHand });
  }
  // (0.118.0) Remnants First off: new stock only (the nester took the remnant anyway when it fitted better); the
  // remnants only when the library has no sheet or coil of this material and thickness at all
  if (!remnantsFirst && !out.length) out.push(...rem.filter((r) => fitsBed(r.w, r.h)));
  return { stock: out, refused };
}

/** A remnant record for the library from a nested sheet's offcut. */
export function remnantRecord({ material, T, gauge, rem, from, n }) {
  return { id: uid('rem'), name: `Remnant ${n} ${Math.round(rem.w * 10) / 10}" x ${Math.round(rem.h * 10) / 10}"${rem.kind === 'shape' ? ' (shaped)' : ''}`, material, T, gauge: gauge || null, w: rem.w, h: rem.h, outline: rem.outline || null, from: from || '', made: new Date().toISOString() };
}

// ------------------------------------------------------------------ machines (data file + the shop's own numbers)
/** A cutting machine with the shop's numbers over the data file's; bed from Shop Machines when the shop sized it. */
export function machineOf(prefs, id = 'plasma') {
  const base = MACHINES.machines[id] || MACHINES.machines.plasma;
  const own = prefs?.cutMachines?.[id] || {};
  const m = { id: MACHINES.machines[id] ? id : 'plasma', ...base, ...own, feeds: { ...base.feeds, ...(own.feeds || {}) } };
  const shop = prefs?.fab?.cutting?.[m.id];
  if (shop && Number(shop.x) > 0 && Number(shop.y) > 0) m.bed = [Math.max(shop.x, shop.y), Math.min(shop.x, shop.y)];
  m.ready = !!m.post;
  return m;
}
export const MACHINE_IDS = Object.keys(MACHINES.machines);

/** The feed (in/min) for a material and thickness: the table's row, else between its rows, else the machine's. */
export function feedFor(machine, material, T) {
  const rows = (machine.feeds?.[material] || []).slice().sort((a, b) => a[0] - b[0]);
  if (!rows.length) return { feed: machine.feed, from: 'machine' };
  const hit = rows.find((r) => Math.abs(r[0] - T) < 1e-6);
  if (hit) return { feed: hit[1], from: 'table' };
  if (T <= rows[0][0]) return { feed: rows[0][1], from: 'nearest' };
  if (T >= rows[rows.length - 1][0]) return { feed: rows[rows.length - 1][1], from: 'nearest' };
  for (let i = 1; i < rows.length; i++) {
    if (T < rows[i][0]) { const [t0, f0] = rows[i - 1], [t1, f1] = rows[i]; return { feed: Math.round(f0 + ((T - t0) / (t1 - t0)) * (f1 - f0)), from: 'between' }; }
  }
  return { feed: machine.feed, from: 'machine' };
}
