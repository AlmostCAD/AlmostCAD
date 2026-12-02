// Scope tags (pure, Node-tested): the words a shop sorts its work by, on every TAKEOFF item (a duct line, a VAV box, an
// air device, a unit) and on every piece sent to AlmostCAM. The same six fields as AlmostCAM's ductlib/scopes.py
// (branch feat/d-paper): drawing, floor, system, change_order, user1, user2 — free text, at most 60 characters, blank =
// not tagged. They are labels of the work, never part of the shape: nothing that builds, checks or cuts reads them.
//
// Where they live: `item.scope = { drawing?, floor?, system?, change_order?, user1?, user2? }` (only the ones set) and
// the job's own `job.scope` (what every item starts with: the drawing = the sheet the takeoff was read from). An item's
// tags are the job's with its own over them; its drawing falls back to the sheet its source names (`src.sheet`, what
// AlmostTakeoff writes as source_sheet) before the job's, so a takeoff of several sheets keeps each item's own.

import { airSystemOf } from './job.js';

/** (round 8) Services of their own that are one air system's: what a duct line typed so goes as (its colour, its checks). */
export const SERVICE_SYS = {
  'boiler flue': 'EA', flue: 'EA', breeching: 'EA', 'dryer vent': 'EA', 'dryer exhaust': 'EA',
  'boiler combustion air': 'OA', 'combustion air': 'OA',
};
/** The own systems a line's System box offers beside the air systems (the boiler's: the engine tags them so). */
export const SERVICE_WORDS = ['Boiler flue', 'Boiler combustion air', 'Dryer vent'];

export const SCOPE_FIELDS = [
  ['drawing', 'Drawing'],
  ['floor', 'Floor'],
  ['system', 'System'],
  ['change_order', 'Change order'],
  ['user1', 'User 1'],
  ['user2', 'User 2'],
];
export const SCOPE_KEYS = SCOPE_FIELDS.map(([k]) => k);
export const SCOPE_LABEL = Object.fromEntries(SCOPE_FIELDS);
/** The longest tag kept (a label line holds about this many characters: AlmostCAM's MAX_LEN). */
export const SCOPE_MAX = 60;
// other spellings a file may use for a field (AlmostCAM's QR writes the change order as `chg`)
const ALIASES = { change_order: ['change_order', 'changeOrder', 'chg', 'co'], user1: ['user1', 'user_1'], user2: ['user2', 'user_2'], drawing: ['drawing', 'dwg'], floor: ['floor', 'level_name'], system: ['system'] };

/** A tag as kept: text with its spaces collapsed, '' for nothing. Numbers are words too (floor 2). */
export function scopeText(v) {
  if (v == null || typeof v === 'boolean') return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim();
}

/** Check a tag a person typed: its text, or an Error saying why not (too long). */
export function checkScopeValue(key, v) {
  if (!SCOPE_LABEL[key]) return new Error(`"${key}" is not a scope tag (they are ${SCOPE_KEYS.join(', ')})`);
  const t = scopeText(v);
  if (t.length > SCOPE_MAX) return new Error(`${SCOPE_LABEL[key]} is ${t.length} characters: keep it to ${SCOPE_MAX}`);
  return t;
}

/**
 * The scope tags a file gives an item: its `scope` object, or the fields on the item itself (drawing, floor,
 * change_order / chg, user1, user2; `system` only from `scope` or when `flatSystem` — a design run's `sys` is its air
 * system, not this tag). -> { key: text } with only the tags set, or undefined when none.
 */
export function readScope(o, { flatSystem = false } = {}) {
  if (!o || typeof o !== 'object') return undefined;
  const out = {};
  const from = o.scope && typeof o.scope === 'object' ? o.scope : null;
  for (const key of SCOPE_KEYS) {
    let v = '';
    if (from) for (const a of ALIASES[key]) { v = scopeText(from[a]); if (v) break; }
    if (!v && (key !== 'system' || flatSystem)) for (const a of ALIASES[key]) { v = scopeText(o[a]); if (v) break; }
    if (v) out[key] = v.slice(0, SCOPE_MAX);
  }
  return Object.keys(out).length ? out : undefined;
}

/** What a job file keeps of an item's tags (only those set). */
export function scopeOut(scope) {
  const out = {};
  for (const k of SCOPE_KEYS) { const t = scopeText(scope?.[k]); if (t) out[k] = t; }
  return Object.keys(out).length ? out : undefined;
}

/** The job's own tags, its drawing the sheet it was read from when nothing says otherwise. */
export function jobScope(job) {
  const own = scopeOut(job?.scope) || {};
  if (!own.drawing && job?.sheet?.name) own.drawing = scopeText(job.sheet.name);
  return own;
}

/** An item's tags: the job's, then the sheet its source names, then its own. -> { key: text } for all six keys. */
export function scopeOf(job, it) {
  const base = jobScope(job);
  const out = {};
  for (const k of SCOPE_KEYS) out[k] = base[k] || '';
  const srcSheet = scopeText(it?.src?.sheet);
  if (srcSheet) out.drawing = srcSheet;
  // a duct line's system is its own (its air system unless it has words of its own): never the takeoff's
  if (Array.isArray(it?.segs)) out.system = '';
  for (const k of SCOPE_KEYS) { const t = scopeText(it?.scope?.[k]); if (t) out[k] = t; }
  return out;
}

/** What an item would have with its own tag `key` taken off (the placeholder a blank box shows). */
export function inheritedScope(job, it, key) {
  return scopeOf(job, { ...it, scope: { ...(it?.scope || {}), [key]: '' } })[key];
}

/** The items a set of TAKEOFF picks tag: their duct lines, boxes, air devices and units (each once). */
export function scopeOwners(job, refs) {
  const out = [];
  const seen = new Set();
  const add = (kind, it) => { if (!it) return; const k = `${kind}:${it.id ?? it.tag}`; if (!seen.has(k)) { seen.add(k); out.push({ kind, item: it }); } };
  for (const r of refs || []) {
    if (!r) continue;
    if (r.vav) add('vav', job.vavs.find((v) => v.tag === r.vav));
    else if (r.terminal) add('terminal', job.terminals.find((t) => t.tag === r.terminal));
    else if (r.equipment) add('equipment', job.equipment.find((e) => e.tag === r.equipment));
    else if (r.run) add('run', job.runs.find((x) => x.id === r.run));
  }
  return out;
}

/**
 * Set (or with '' take off) one tag on the items the picks name, in place. -> { ok, n (items changed), reason }.
 * A tag equal to what the item inherits is not kept as its own (the file stays as small as it was).
 */
export function setScope(job, refs, key, value) {
  const t = checkScopeValue(key, value);
  if (t instanceof Error) return { ok: false, reason: t.message };
  const owners = scopeOwners(job, refs);
  if (!owners.length) return { ok: false, reason: 'Nothing picked takes scope tags' };
  let n = 0;
  for (const { kind, item } of owners) {
    // a duct line's System is one field (job.js settleRunSystem): a word naming an air system sets that, other words
    // are its own system (and leave the air system as it was), nothing typed puts the air system's word back
    if (key === 'system' && kind === 'run') {
      const code = airSystemOf(t);
      const own = scopeText(item.scope?.system);
      if (code ? item.sys === code && !own : own === t) continue;
      if (code) item.sys = code;
      // (round 8) a service of its own that is one air system's: a boiler's flue goes out as exhaust, its combustion
      // air comes in as outside air - the line takes that air system and keeps its words
      else if (t && SERVICE_SYS[t.toLowerCase()]) item.sys = SERVICE_SYS[t.toLowerCase()];
      const s = { ...(item.scope || {}) };
      if (code || !t) delete s.system; else s.system = t;
      if (Object.keys(s).length) item.scope = s; else delete item.scope;
      n++;
      continue;
    }
    const before = scopeText(item.scope?.[key]);
    const inherited = inheritedScope(job, item, key);
    const keep = t && t !== inherited ? t : '';
    if (before === keep) continue;
    const s = { ...(item.scope || {}) };
    if (keep) s[key] = keep; else delete s[key];
    if (Object.keys(s).length) item.scope = s; else delete item.scope;
    n++;
  }
  return { ok: true, n };
}

/**
 * The tags several items share, for a bulk-set panel: { key: text } where all agree, '' where none is set, and null
 * where they differ (the box says "varies").
 */
export function commonScope(job, items) {
  const out = {};
  for (const k of SCOPE_KEYS) {
    const vals = new Set(items.map((it) => scopeOf(job, it)[k]));
    out[k] = vals.size === 1 ? [...vals][0] : null;
  }
  return out;
}

/**
 * The fields AlmostCAM's items take (drawing, floor, system, change_order, user1, user2), only those with words: an
 * item's tags, its system falling back to `sysCode` (the duct's air system, as the send always wrote it).
 */
export function camScope(job, it, sysCode = '') {
  const s = scopeOf(job, it);
  const out = {};
  for (const k of SCOPE_KEYS) {
    const v = k === 'system' ? s.system || scopeText(sysCode) : s[k];
    if (v) out[k] = v;
  }
  return out;
}
