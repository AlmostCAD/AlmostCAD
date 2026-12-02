// Appearance overrides (the Appearance command): which finish each body, face and component shows, and the
// design's own appearance records. Pure: plain data in, plain data out (Node-tested); the app wraps every change in one
// undo step (App.editState) and the viewport draws what effective() says.
//
// Where a body's appearance comes from, nearest first:
//   its own        doc.data.bodies[id].appearance — a copy made by Move/Copy, Mirror or a Pattern ("<feature>:<source>"
//                  or "<feature>:<source>:<n>") takes its source's, as it takes its physical material; '' marks one taken
//                  off here, so the source's is not taken either
//   its component's, then each component it is inside, outward      doc.data.comps[id].appearance — a component made
//                  by Move/Copy's Create Copy takes the one it was copied from's (the kernel's src), '' as for bodies
//   the top level's   doc.data.topAppearance (an appearance dropped on the design's own row in the browser)
//   its default    its physical material's appearance, else its library part's, frame family's or kind's (appearanceIdFor)
// A face's own appearance comes before all of them: doc.data.bodies[id].faceAppearances = [{ref, appearance}], the ref a
// face's stored signature ({kind: 'face', body, sig, pm?}), found again after every rebuild (the app resolves them). A
// copy whose own list is missing shows its source's faces (the app checks the faces still match); [] = none here.
//
// The design's appearances (In This Design): an appearance applied from a library is copied into
// doc.data.appearances {id: record} (a copy is kept in the design), so an edit changes this design only, the file
// opens anywhere (My Appearances is a folder on one PC) and a later library change leaves the design as it was. A copy
// keeps its library id; a duplicate gets a new one. recordOf() reads the design's copy first, so every body showing an
// id (its default included) shows the same record.
//
// ctx = layerCtx(bodies, comps): what the last rebuild made — bodies [{id, comp (null: the top level), defaultId}] in
// browser order, comps [{id, parent, src?}] (src: the component a copy was made from).
import { appearanceById, APPEARANCE_CATEGORIES } from './appearances.js';

/** Ids of appearances (library, design, My Appearances): file-name safe, never an Object member such as __proto__. */
export const APPEARANCE_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
export const APPEARANCE_TYPES = Object.freeze([
  { id: 'metal', label: 'Metal' }, { id: 'opaque', label: 'Opaque' }, { id: 'transparent', label: 'Transparent' }, { id: 'layered', label: 'Layered' },
]);
const FALLBACK = 'metal.steel.satin';
const HEX = /^#[0-9a-f]{6}$/i;

const own = (o, k) => (o && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined);
const isId = (id) => typeof id === 'string' && APPEARANCE_ID.test(id);

// ===================================================================== context
/** What the last rebuild made, with its lookups: bodies [{id, comp, defaultId}], comps [{id, parent, src?}]. */
export function layerCtx(bodies = [], comps = []) {
  return {
    bodies,
    comps,
    byId: new Map(bodies.map((b) => [b.id, b])),
    parent: new Map(comps.map((c) => [c.id, c.parent || null])),
    src: new Map(comps.filter((c) => c.src).map((c) => [c.id, c.src])),
  };
}

/** The components inside a component (not itself; the top level: all) and every body in it or in them. */
export function subtree(ctx, compId) {
  const comps = new Set();
  if (compId) {
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of ctx.comps) if (!comps.has(c.id) && (c.parent === compId || comps.has(c.parent))) { comps.add(c.id); grew = true; }
    }
  } else for (const c of ctx.comps) comps.add(c.id);
  const bodies = ctx.bodies.filter((b) => (compId ? b.comp === compId || comps.has(b.comp) : true)).map((b) => b.id);
  return { comps: [...comps], bodies };
}

// ===================================================================== records
/** The design's own copy of an appearance, or null. */
export function ownRecord(data, id) {
  const r = isId(id) ? own(data?.appearances, id) : undefined;
  return r && typeof r === 'object' ? r : null;
}
/** An appearance as this design shows it: its copy in the design, else the library's; null when neither has it. */
export function recordOf(data, id) {
  return isId(id) ? ownRecord(data, id) || appearanceById(id) : null;
}

// glTF-named lobes and their ranges (a record from a file or a tool is clamped into them)
const UNIT = [0, 1];
const LOBE_RANGES = {
  metalness: UNIT, roughness: UNIT, clearcoat: UNIT, clearcoatRoughness: UNIT, transmission: UNIT, sheen: UNIT, sheenRoughness: UNIT,
  iridescence: UNIT, specularIntensity: UNIT, opacity: UNIT, anisotropy: UNIT, ior: [1, 3], iridescenceIOR: [1, 2.333], emissiveIntensity: [0, 10],
  thickness: [0, 1000], attenuationDistance: [1e-4, 1e6],
};
const COLOR_FIELDS = ['sheenColor', 'attenuationColor', 'emissive'];

/**
 * A record from anywhere (the library, a My Appearances file, the AI tool, the editor) as the design keeps it: known
 * fields only, numbers clamped into their ranges, colours as lower-case #rrggbb. null when it has no usable id, name or
 * colour.
 */
export function cleanRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const id = own(rec, 'id'), name = own(rec, 'name'), color = own(rec, 'color');
  if (!isId(id) || typeof name !== 'string' || !name.trim() || typeof color !== 'string' || !HEX.test(color)) return null;
  const cat = own(rec, 'category');
  const out = {
    id,
    name: name.trim().slice(0, 120),
    category: Array.isArray(cat) && cat.length && cat.every((s) => typeof s === 'string' && s) ? cat.slice(0, 3).map((s) => s.slice(0, 60)) : ['Other'],
    family: typeof own(rec, 'family') === 'string' ? own(rec, 'family').slice(0, 40) : 'other',
    color: color.toLowerCase(),
  };
  for (const [k, [lo, hi]] of Object.entries(LOBE_RANGES)) {
    const v = own(rec, k);
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(hi, Math.max(lo, v));
  }
  out.metalness ??= 0;
  out.roughness ??= 0.5;
  for (const k of COLOR_FIELDS) { const v = own(rec, k); if (typeof v === 'string' && HEX.test(v)) out[k] = v.toLowerCase(); }
  const src = own(rec, 'source');
  out.source = typeof src === 'string' && src ? src.slice(0, 120) : 'design';
  return out;
}

/** What is wrong with a record from outside (a file, the AI tool), in words; empty when it is usable. */
export function recordProblems(rec) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return ['not an appearance (an object with id, name and color)'];
  const out = [];
  if (!isId(own(rec, 'id'))) out.push('id: letters, digits, ".", "_" or "-", starting with a letter or digit');
  if (typeof own(rec, 'name') !== 'string' || !own(rec, 'name').trim()) out.push('name is missing');
  if (typeof own(rec, 'color') !== 'string' || !HEX.test(own(rec, 'color'))) out.push('color must be #rrggbb');
  for (const [k, [lo, hi]] of Object.entries(LOBE_RANGES)) {
    const v = own(rec, k);
    if (v !== undefined && !(typeof v === 'number' && v >= lo && v <= hi)) out.push(`${k} must be a number from ${lo} to ${hi}`);
  }
  return out;
}

/** The look a record stands for, as a string: equal strings draw alike (cache keys, "did the edit change anything"). */
export function lookKey(rec) {
  if (!rec) return '';
  const r = { color: rec.color, metalness: rec.metalness ?? 0, roughness: rec.roughness ?? 0.5 };
  for (const k of Object.keys(LOBE_RANGES)) if (rec[k] !== undefined && !(k in r)) r[k] = rec[k];
  for (const k of COLOR_FIELDS) if (rec[k]) r[k] = rec[k];
  return JSON.stringify(r);
}

/**
 * The appearance types, from a record's lobes: transparent (it lets light through), metal (a coat on a metal, as
 * oiled black oxide, keeps it a metal), layered (a paint under a clear top coat) or opaque.
 */
export function typeOf(rec) {
  if ((rec?.transmission ?? 0) > 0) return 'transparent';
  if ((rec?.metalness ?? 0) >= 0.5) return 'metal';
  return (rec?.clearcoat ?? 0) > 0 ? 'layered' : 'opaque';
}
/** A record turned into another type: the lobes that type has, set to where that type starts; the rest kept. */
export function withType(rec, type) {
  const r = { ...rec };
  const noGlass = () => { delete r.transmission; delete r.ior; delete r.thickness; delete r.attenuationColor; delete r.attenuationDistance; };
  const noCoat = () => { delete r.clearcoat; delete r.clearcoatRoughness; };
  if (type === 'metal') { if (!((r.metalness ?? 0) >= 0.5)) r.metalness = 1; noGlass(); }
  else if (type === 'opaque') { r.metalness = 0; noGlass(); noCoat(); }
  else if (type === 'layered') { if ((r.metalness ?? 0) >= 0.5) r.metalness = 0; if (!((r.clearcoat ?? 0) > 0)) r.clearcoat = 1; r.clearcoatRoughness ??= 0.05; noGlass(); }
  else if (type === 'transparent') { if (!((r.transmission ?? 0) > 0)) r.transmission = 1; r.ior ??= 1.5; r.metalness = 0; noCoat(); }
  return r;
}

/** '#2a2b2d' -> '42, 43, 45' (the editor's Color box). */
export function rgbText(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return HEX.test(String(hex)) ? `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}` : '';
}
/** '42, 43, 45' (or '42 43 45', or '#2a2b2d') -> '#2a2b2d'; null when it is not a colour. */
export function parseRgb(text) {
  const t = String(text ?? '').trim();
  if (HEX.test(t)) return t.toLowerCase();
  const m = /^(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})$/.exec(t);
  if (!m) return null;
  const v = m.slice(1, 4).map(Number);
  if (v.some((x) => x > 255)) return null;
  return `#${v.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The colour an appearance shows in the Performance look (its plain colours): a metal's colour is what it reflects
 * head-on, which the plain look's light shows too bright, so a metal is darkened by up to a fifth (the physical
 * materials' own plain colours sit there: 6061 #b9c1ca for the mill finish's #f5f6f6).
 */
export function displayColor(rec) {
  if (!rec || !HEX.test(rec.color || '')) return '#9aa1a9';
  if ((rec.transmission ?? 0) > 0) {
    // see-through: the light it lets through, as it reads over what is behind it (a smoke tint darker than clear)
    return `#${throughLight(rec).map((v) => Math.round(255 * toSrgb(v * v)).toString(16).padStart(2, '0')).join('')}`;
  }
  const k = 1 - 0.22 * Math.min(1, Math.max(0, rec.metalness ?? 0));
  const n = parseInt(rec.color.slice(1), 16);
  return `#${[16, 8, 0].map((s) => Math.round(((n >> s) & 255) * k).toString(16).padStart(2, '0')).join('')}`;
}
/**
 * How opaque an appearance is drawn in the Performance look: glass and see-through plastic show what is behind them —
 * clear ones most (0.35), a tinted one a little less (a smoke tint: its darker colour dims what shows through, never
 * hides it: at most 0.5 for a black tint), one that lets less light through (transmission under 1) more.
 */
export function displayOpacity(rec) {
  const t = rec?.transmission ?? 0, o = rec?.opacity ?? 1;
  if (!(t > 0)) return Math.min(o, 1);
  const [r, g, b] = HEX.test(rec.color || '') ? throughLight(rec) : [1, 1, 1];
  const lum = Math.min(1, 0.2126 * r + 0.7152 * g + 0.0722 * b);
  return Math.min(o, 1, Math.max(0.35, 1 - 0.65 * t) + 0.15 * t * (1 - lum));
}

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (v) => { const x = Math.min(1, Math.max(0, v)); return x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055; };
/**
 * The light a see-through finish lets through (linear, per channel): its colour, dimmed by its tint over its thickness
 * (Beer's law with glTF's attenuation colour and distance; no tint: its colour).
 */
function throughLight(rec) {
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [16, 8, 0].map((s) => toLinear(((n >> s) & 255) / 255)); };
  const base = rgb(rec.color);
  const d = rec.attenuationDistance, th = rec.thickness;
  if (!HEX.test(rec.attenuationColor || '') || !(d > 0) || !(th > 0) || !Number.isFinite(d)) return base;
  const tint = rgb(rec.attenuationColor);
  return base.map((v, i) => v * tint[i] ** (th / d));
}

/** Records whose name or category has every word of the search ('steel black', 'zinc'). */
export function searchRecords(records, text) {
  const words = String(text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...records];
  return records.filter((r) => {
    const hay = `${r.name} ${(r.category || []).join(' ')} ${r.family || ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * A library as the dialog's folders: [{name, path, count, records, subs: [{name, path, records}]}] in the library's
 * category order (folders with nothing in them left out; records with an unknown category under Other).
 */
export function libraryTree(records, categories = APPEARANCE_CATEGORIES) {
  const groups = new Map();
  for (const c of categories) {
    if (!groups.has(c[0])) groups.set(c[0], { name: c[0], path: c[0], records: [], subs: new Map() });
    if (c[1]) groups.get(c[0]).subs.set(c[1], { name: c[1], path: `${c[0]}/${c[1]}`, records: [] });
  }
  for (const r of records) {
    const [g0, s0] = r.category || [];
    let g = groups.get(g0);
    if (!g) { g = groups.get('Other') || { name: 'Other', path: 'Other', records: [], subs: new Map() }; groups.set('Other', g); }
    const sub = g === groups.get(g0) && s0 ? g.subs.get(s0) : null;
    (sub || g).records.push(r);
  }
  const out = [];
  for (const g of groups.values()) {
    const subs = [...g.subs.values()].filter((s) => s.records.length);
    const count = g.records.length + subs.reduce((n, s) => n + s.records.length, 0);
    if (count) out.push({ name: g.name, path: g.path, count, records: g.records, subs });
  }
  return out;
}

/** "Steel - Satin" -> "Steel - Satin (1)", "(2)", ... the first number no other name has (duplicates are numbered). */
export function copyName(name, names) {
  const base = String(name || 'Appearance').replace(/\s*\(\d+\)$/, '');
  const taken = new Set([...names].map((n) => String(n).toLowerCase()));
  for (let k = 1; ; k++) { const n = `${base} (${k})`; if (!taken.has(n.toLowerCase())) return n; }
}

// ===================================================================== where an appearance comes from
/**
 * The body a copy was made from: "<feature>:<source>[:<n>]" -> [source, source without :n]; a linked copy's body
 * "<copy>/<body>" -> [body] (materialOf's rules).
 */
export function copySources(bodyId) {
  const id = String(bodyId ?? '');
  // a linked copy's body ("<copy>/<body>", #88) shows its component's body
  const k = id.indexOf(':'), s = id.indexOf('/');
  if (s > 0 && (k < 0 || s < k)) return [id.slice(s + 1)];
  if (k < 0) return [];
  const rest = id.slice(k + 1);
  return /:\d+$/.test(rest) ? [rest, rest.replace(/:\d+$/, '')] : [rest];
}

/** A body's own override {id, from: the body it is set on (itself, or the source a copy takes it from)}, or null. */
export function bodyOverride(data, bodyId, depth = 0) {
  const v = own(own(data?.bodies, bodyId), 'appearance');
  if (v === '') return null;                      // taken off here: the source's is not taken either
  if (isId(v)) return { id: v, from: bodyId };
  if (depth > 16) return null;
  for (const src of copySources(bodyId)) { const r = bodyOverride(data, src, depth + 1); if (r) return r; }
  return null;
}
/** A component's own override, or null. */
export function compOverride(data, compId) { const v = own(own(data?.comps, compId), 'appearance'); return isId(v) ? v : null; }
/**
 * A component's override {id, from: the component it is set on (itself, or the one a copy was made from)}, or null:
 * a copied component takes its source's until it has its own; '' marks one taken off here.
 */
export function compOverrideIn(data, ctx, compId, depth = 0) {
  const v = own(own(data?.comps, compId), 'appearance');
  if (v === '') return null;
  if (isId(v)) return { id: v, from: compId };
  const src = ctx?.src?.get(compId);
  if (!src || depth > 16) return null;
  return compOverrideIn(data, ctx, src, depth + 1);
}
/** The top level's override (dropped on the design's row), or null. */
export function topOverride(data) { const v = own(data, 'topAppearance'); return isId(v) ? v : null; }

/** A body's own face overrides [{ref, appearance}] (a copy's inherited ones are the app's to find). */
export function faceEntries(data, bodyId) {
  const v = own(own(data?.bodies, bodyId), 'faceAppearances');
  return Array.isArray(v) ? v.filter((e) => e && e.ref && isId(e.appearance)) : [];
}
/** The body whose face overrides a copy shows (its own list missing): the nearest source with a list, or null. */
export function faceSource(data, bodyId, depth = 0) {
  const v = own(own(data?.bodies, bodyId), 'faceAppearances');
  if (Array.isArray(v)) return depth ? (v.length ? bodyId : null) : null;
  if (depth > 16) return null;
  for (const src of copySources(bodyId)) { const r = faceSource(data, src, depth + 1); if (r) return r; }
  return null;
}

/**
 * Where a body's appearance comes from: {id, source: 'body' | 'component' | 'top' | 'default', at} — at: the body the
 * override is on (a copy's source), or the component; null for the top level and the default.
 */
export function effective(data, ctx, bodyId) {
  const b = ctx.byId.get(bodyId);
  const o = bodyOverride(data, bodyId);
  if (o) return { id: o.id, source: 'body', at: o.from };
  for (let c = b?.comp ?? null, guard = 0; c && guard < 64; c = ctx.parent.get(c) ?? null, guard++) {
    const o = compOverrideIn(data, ctx, c);
    if (o) return { id: o.id, source: 'component', at: c };
  }
  const top = topOverride(data);
  if (top) return { id: top, source: 'top', at: null };
  return { id: b?.defaultId || FALLBACK, source: 'default', at: null };
}

/**
 * How the design uses each appearance (present bodies and components only): Map id -> {shown: [body ids showing it
 * whole, any way], defaults: [those showing it as their default], faces: own face overrides, assigned: overrides set
 * (bodies' own, faces, components, the top level)}.
 */
export function usage(data, ctx) {
  const u = new Map();
  const get = (id) => { let e = u.get(id); if (!e) u.set(id, (e = { shown: [], defaults: [], faces: 0, assigned: 0 })); return e; };
  for (const b of ctx.bodies) {
    const e = effective(data, ctx, b.id);
    get(e.id).shown.push(b.id);
    if (e.source === 'default') get(e.id).defaults.push(b.id);
    const mine = own(own(data?.bodies, b.id), 'appearance');
    if (isId(mine)) get(mine).assigned++;
    for (const f of faceEntries(data, b.id)) { const g = get(f.appearance); g.faces++; g.assigned++; }
  }
  for (const c of ctx.comps) { const id = compOverride(data, c.id); if (id) get(id).assigned++; }
  const top = topOverride(data);
  if (top) get(top).assigned++;
  return u;
}
/** Used: a body shows it, or something has it set. */
export const isUsed = (u) => !!u && (u.shown.length > 0 || u.faces > 0 || u.assigned > 0);

/**
 * In This Design: [{id, record, used, onlyDefault}] — every appearance a body, face or component shows or has
 * set, then the design's other copies (unused), in the order the browser shows the bodies. onlyDefault: shown only as
 * bodies' defaults (their physical material's) and set nowhere — Unassign has nothing to take off.
 */
export function inDesign(data, ctx, u = usage(data, ctx)) {
  const ids = [];
  const seen = new Set();
  const add = (id) => { if (isId(id) && !seen.has(id) && recordOf(data, id)) { seen.add(id); ids.push(id); } };
  for (const b of ctx.bodies) { add(effective(data, ctx, b.id).id); for (const f of faceEntries(data, b.id)) add(f.appearance); }
  for (const c of ctx.comps) add(compOverride(data, c.id));
  add(topOverride(data));
  for (const id of Object.keys(data?.appearances || {})) add(id);
  return ids.map((id) => {
    const e = u.get(id);
    return { id, record: recordOf(data, id), used: isUsed(e), onlyDefault: !!e && e.assigned === 0 && e.shown.length > 0 && e.shown.length === e.defaults.length };
  });
}

/** Every override in the design naming an appearance (bodies there now or not): {bodies, faces, comps, top}. */
export function references(data, id) {
  const r = { bodies: 0, faces: 0, comps: 0, top: false };
  for (const st of Object.values(data?.bodies || {})) {
    if (own(st, 'appearance') === id) r.bodies++;
    const fa = own(st, 'faceAppearances');
    if (Array.isArray(fa)) r.faces += fa.filter((e) => e?.appearance === id).length;
  }
  for (const st of Object.values(data?.comps || {})) if (own(st, 'appearance') === id) r.comps++;
  r.top = topOverride(data) === id;
  return r;
}
const refCount = (r) => r.bodies + r.faces + r.comps + (r.top ? 1 : 0);

// ===================================================================== changes (each one undo step in the app)
const bodySt = (data, id) => { data.bodies ||= {}; if (!Object.hasOwn(data.bodies, id)) data.bodies[id] = { name: null, visible: true }; return data.bodies[id]; };
/** A body's entry in the design's data, made as Document.bodyState makes it when it has none. */
export const bodyEntry = bodySt;
const compSt = (data, id) => { data.comps ||= {}; if (!Object.hasOwn(data.comps, id)) data.comps[id] = {}; return data.comps[id]; };

/** Put a record into the design (unless it has its copy already). Returns the id, or null for an unusable record. */
export function addToDesign(data, rec) {
  const r = cleanRecord(rec);
  if (!r) return null;
  if (!data.appearances || typeof data.appearances !== 'object') data.appearances = {};
  if (!ownRecord(data, r.id)) data.appearances[r.id] = r;
  return r.id;
}

/** The same face reference: the same body and signature. */
export function sameFaceRef(a, b) { return !!a && !!b && a.body === b.body && JSON.stringify(a.sig) === JSON.stringify(b.sig); }

/**
 * Take bodies' own overrides off for good: theirs first, then a mark on each copy whose source (outside them) would
 * still give it one, so it shows what its component gives.
 */
function clearBodies(data, ids) {
  for (const id of ids) { const st = own(data?.bodies, id); if (st) { delete st.appearance; delete st.faceAppearances; } }
  for (const id of ids) {
    if (bodyOverride(data, id)) bodySt(data, id).appearance = '';
    if (faceSource(data, id)) bodySt(data, id).faceAppearances = [];
  }
}

/**
 * What Remove would take off under the targets (overrides of their own inside them): {comps, bodies, faces} — ids of
 * components and bodies, and the number of faces. A face target has nothing under it.
 */
export function childOverrides(data, ctx, targets) {
  const comps = new Set(), bodies = new Set();
  let faces = 0;
  const countedFaces = new Set();
  const body = (id, self) => {
    if (!self && bodyOverride(data, id)) bodies.add(id);
    if (!countedFaces.has(id)) {
      countedFaces.add(id);
      const src = faceSource(data, id);
      faces += faceEntries(data, src || id).length;   // a copy showing its source's faces: those
    }
  };
  for (const t of targets) {
    if (t.kind === 'body') body(t.id, true);
    else if (t.kind === 'comp' || t.kind === 'top') {
      const s = subtree(ctx, t.kind === 'comp' ? t.id : null);
      for (const c of s.comps) if (compOverrideIn(data, ctx, c)) comps.add(c);
      for (const b of s.bodies) body(b, false);
    }
  }
  return { comps: [...comps], bodies: [...bodies], faces };
}

/** Take components' own overrides off for good: theirs first, then a mark on each copy whose source would give it one. */
function clearComps(data, ctx, ids) {
  for (const c of ids) delete own(data?.comps, c)?.appearance;
  for (const c of ids) if (compOverrideIn(data, ctx, c)) compSt(data, c).appearance = '';
}

/**
 * Apply an appearance (a drop): targets [{kind: 'body', id} | {kind: 'comp', id} | {kind: 'top'} |
 * {kind: 'face', bodyId, ref, replace?: [positions of the body's own entries this face replaces]}]. keep false (the
 * Remove answer): what was set inside a component, the top level or a body (its faces) is taken off first, so all of it
 * shows the new appearance. The record goes into the design first (addToDesign). Returns the targets changed.
 */
export function assign(data, ctx, targets, rec, { keep = true } = {}) {
  const id = addToDesign(data, rec);
  if (!id) throw new Error('That appearance cannot be used (it has no name or color)');
  if (!keep) {
    for (const t of targets) {
      if (t.kind === 'body') { const st = own(data.bodies, t.id); if (st) delete st.faceAppearances; if (faceSource(data, t.id)) bodySt(data, t.id).faceAppearances = []; }
      else if (t.kind === 'comp' || t.kind === 'top') {
        const s = subtree(ctx, t.kind === 'comp' ? t.id : null);
        clearComps(data, ctx, s.comps);
        clearBodies(data, s.bodies);
      }
    }
  }
  for (const t of targets) {
    if (t.kind === 'body') bodySt(data, t.id).appearance = id;
    else if (t.kind === 'comp') compSt(data, t.id).appearance = id;
    else if (t.kind === 'top') data.topAppearance = id;
    else if (t.kind === 'face') {
      const st = bodySt(data, t.bodyId);
      const list = Array.isArray(st.faceAppearances) ? st.faceAppearances : [];
      const drop = new Set(t.replace || []);
      const kept = list.filter((e, k) => !drop.has(k) && !sameFaceRef(e.ref, t.ref));
      kept.push({ ref: t.ref, appearance: id });
      st.faceAppearances = kept;
    }
  }
  return targets;
}

/**
 * Remove Appearance Override (a browser item): a body's own (and its faces'), a component's own, the top
 * level's, or one face's ({kind: 'face', bodyId, positions: [own entries]}). Returns true when something came off.
 */
export function removeOverride(data, ctx, target) {
  if (target.kind === 'body') {
    const had = !!bodyOverride(data, target.id) || faceEntries(data, target.id).length > 0 || !!faceSource(data, target.id);
    clearBodies(data, [target.id]);
    return had;
  }
  if (target.kind === 'comp') {
    // its own, or the one a copy takes from its source (marked off here)
    if (!compOverrideIn(data, ctx, target.id)) return false;
    clearComps(data, ctx, [target.id]);
    return true;
  }
  if (target.kind === 'top') { const had = !!topOverride(data); delete data.topAppearance; return had; }
  if (target.kind === 'face') {
    const st = own(data.bodies, target.bodyId);
    const list = Array.isArray(st?.faceAppearances) ? st.faceAppearances : [];
    const drop = new Set(target.positions || []);
    if (!drop.size) return false;
    st.faceAppearances = list.filter((e, k) => !drop.has(k));
    return true;
  }
  return false;
}

/** Has this target an override of its own (the menus show Remove Appearance Override only then). */
export function hasOverride(data, ctx, target) {
  if (target.kind === 'body') return !!bodyOverride(data, target.id) || faceEntries(data, target.id).length > 0 || !!faceSource(data, target.id);
  if (target.kind === 'comp') return !!compOverrideIn(data, ctx, target.id);
  if (target.kind === 'top') return !!topOverride(data);
  return false;
}

/**
 * Replace (one In This Design swatch dropped on another): everything showing `fromId` shows `rec` instead — the
 * overrides that name it, and the bodies that show it as their default get it as their own. The replaced appearance's
 * copy leaves the design when nothing uses it any more.
 */
export function replaceAll(data, ctx, fromId, rec) {
  const id = addToDesign(data, rec);
  if (!id) throw new Error('That appearance cannot be used (it has no name or color)');
  if (id === fromId) return 0;
  let n = 0;
  for (const b of ctx.bodies) {
    const e = effective(data, ctx, b.id);
    if (e.id === fromId && e.source === 'default') { bodySt(data, b.id).appearance = id; n++; }
  }
  for (const st of Object.values(data.bodies || {})) {
    if (own(st, 'appearance') === fromId) { st.appearance = id; n++; }
    const fa = own(st, 'faceAppearances');
    if (Array.isArray(fa)) for (const e of fa) if (e?.appearance === fromId) { e.appearance = id; n++; }
  }
  for (const st of Object.values(data.comps || {})) if (own(st, 'appearance') === fromId) { st.appearance = id; n++; }
  if (topOverride(data) === fromId) { data.topAppearance = id; n++; }
  if (!isUsed(usage(data, ctx).get(fromId)) && data.appearances) delete data.appearances[fromId];
  return n;
}

/**
 * Unassign and Delete: every override naming the appearance comes off (bodies there now or not) and its copy leaves
 * the design. Bodies that show it as their default (their physical material's) still do: returns how many.
 */
export function unassignAndDelete(data, ctx, id) {
  // a copy that had this one over its source's shows its source's again (only Remove Appearance Override stops that)
  for (const st of Object.values(data.bodies || {})) {
    if (own(st, 'appearance') === id) delete st.appearance;
    const fa = own(st, 'faceAppearances');
    if (Array.isArray(fa)) st.faceAppearances = fa.filter((e) => e?.appearance !== id);
  }
  for (const st of Object.values(data.comps || {})) if (own(st, 'appearance') === id) delete st.appearance;
  if (topOverride(data) === id) delete data.topAppearance;
  if (data.appearances) delete data.appearances[id];
  return usage(data, ctx).get(id)?.shown.length || 0;
}

/** What Unassign and Delete would do: false when nothing names it and the design has no copy of it. */
export function canUnassign(data, id) { return refCount(references(data, id)) > 0 || !!ownRecord(data, id); }

/** Delete (an unused appearance): its copy leaves the design, with any override left on bodies not there now. */
export function deleteAppearance(data, ctx, id) {
  if (isUsed(usage(data, ctx).get(id))) throw new Error('That appearance is in use: Unassign and Delete takes it off everything first');
  unassignAndDelete(data, ctx, id);
}

/** Delete All Unused: the design's copies nothing uses. Returns how many went. */
export function deleteUnused(data, ctx) {
  const u = usage(data, ctx);
  let n = 0;
  for (const id of Object.keys(data.appearances || {})) if (!isUsed(u.get(id))) { unassignAndDelete(data, ctx, id); n++; }
  return n;
}

/** Duplicate: a copy of an appearance under a new id and the next free "(n)" name. Returns the new record. */
export function duplicate(data, id, newId) {
  const src = recordOf(data, id);
  if (!src) throw new Error('No such appearance');
  const names = Object.values(data.appearances || {}).map((r) => r.name);
  const r = cleanRecord({ ...src, id: newId, name: copyName(src.name, names), source: 'design' });
  if (!r) throw new Error('That appearance cannot be copied');
  data.appearances ||= {};
  data.appearances[newId] = r;
  return r;
}

/** Edit: the design's copy of an appearance becomes `rec` (its id kept). Returns the record kept. */
export function setRecord(data, id, rec) {
  const r = cleanRecord({ ...rec, id });
  if (!r) throw new Error('That appearance needs a name and a color');
  data.appearances ||= {};
  data.appearances[id] = r;
  return r;
}
