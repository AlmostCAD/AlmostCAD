// Version history of a design file (0.113.0 c114v), the pure part (Node-tested in test/versions.test.mjs). The store
// (electron/versions.cjs on the desktop, the browser's own storage on the web) only reads and writes files; every rule is
// here:
//   - every Save keeps the version it replaces: the design file always holds the latest (version n); the one it replaced
//     goes into the versions folder as v<n-1>.ac3d, with its date, who saved it, its description and a small picture
//     (v<n>.png, written when it was saved)
//   - versions are numbered v1, v2 ... and a number is never used twice (a deleted one leaves its gap)
//   - at most `keep` versions are kept besides the latest (Preferences > Versions, 50 by default); older ones are pruned
//     on Save; a milestone (a named, starred version) is never pruned
//   - Promote makes an older version the latest: the design as it is now is kept as a version too, and the promoted one
//     is saved as the next number ("Promoted from v3")
//   - the latest cannot be deleted (it is the design file itself)
// The index (versions.json in the folder): { format, v, file, name, latest: Entry, versions: [Entry ...] } where an
// Entry = { n, time, user, desc, thumb ('v<n>.png' or ''), milestone (bool), mname (the milestone's name) } and an older
// version's Entry also has file ('v<n>.ac3d').

export const INDEX_FORMAT = 'almostcad-versions';
export const INDEX_NAME = 'versions.json';
/** How many versions are kept besides the latest when Preferences say nothing. */
export const DEFAULT_KEEP = 50;
/** Preferences > Versions > Versions kept: [value, words] (0 = Off: no version is kept, the folder is left as it is). */
export const KEEP_CHOICES = [[0, 'Off'], [10, '10'], [25, '25'], [50, '50'], [100, '100'], [250, '250']];
/** The longest description and milestone name kept. */
export const DESC_MAX = 240;
export const MNAME_MAX = 80;

/** A version's design file and picture names in the folder. */
export const versionFile = (n) => `v${n}.ac3d`;
export const thumbFile = (n) => `v${n}.png`;
/** The only names a versions folder holds (the store refuses any other). */
export const STORE_NAME = /^(v[1-9]\d{0,6}\.(ac3d|png)|versions\.json)$/;

const cleanText = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const posInt = (v) => (Number.isInteger(v) && v > 0 && v < 1e7 ? v : null);

/** The versions settings from the preferences: { keep, ask, folder }. */
export function versionPrefs(prefs) {
  const v = prefs?.versions && typeof prefs.versions === 'object' ? prefs.versions : {};
  const keep = Number.isInteger(v.keep) && v.keep >= 0 && v.keep <= 10000 ? v.keep : DEFAULT_KEEP;
  return { keep, ask: v.ask === true, folder: typeof v.folder === 'string' ? v.folder.trim() : '' };
}

function cleanEntry(e, { older = false } = {}) {
  if (!e || typeof e !== 'object') return null;
  const n = posInt(e.n);
  if (!n) return null;
  const out = {
    n,
    time: Number.isFinite(e.time) ? e.time : 0,
    user: cleanText(e.user, 64),
    desc: cleanText(e.desc, DESC_MAX),
    thumb: e.thumb === thumbFile(n) ? e.thumb : '',
    milestone: e.milestone === true,
    mname: e.milestone === true ? cleanText(e.mname, MNAME_MAX) : '',
  };
  if (older) out.file = versionFile(n);
  return out;
}

/** A fresh index for a design file. */
export function emptyIndex(path = '', name = '') {
  return { format: INDEX_FORMAT, v: 1, file: String(path || ''), name: String(name || ''), latest: null, versions: [] };
}

/** An index as read (anything else, or nothing: an empty one). Bad entries dropped; numbers made unique. */
export function cleanIndex(raw, path = '', name = '') {
  const ix = emptyIndex(path, name);
  if (!raw || typeof raw !== 'object' || raw.format !== INDEX_FORMAT) return ix;
  if (typeof raw.file === 'string' && raw.file) ix.file = raw.file;
  if (typeof raw.name === 'string' && raw.name && !name) ix.name = raw.name;
  ix.latest = cleanEntry(raw.latest);
  const seen = new Set(ix.latest ? [ix.latest.n] : []);
  for (const e of Array.isArray(raw.versions) ? raw.versions : []) {
    const c = cleanEntry(e, { older: true });
    if (!c || seen.has(c.n)) continue;
    seen.add(c.n);
    ix.versions.push(c);
  }
  ix.versions.sort((a, b) => b.n - a.n);
  return ix;
}

/** The highest number the index has used. */
export function topNumber(ix) {
  return Math.max(0, ix?.latest?.n || 0, ...(ix?.versions || []).map((e) => e.n));
}

/**
 * Older versions past `keep` (milestones never): -> { index (a copy without them), removed: [Entry] }. Newest kept first.
 */
export function prune(ix, keep) {
  const out = { ...ix, versions: [...ix.versions] };
  const plain = out.versions.filter((e) => !e.milestone).sort((a, b) => b.n - a.n);
  const k = Math.max(0, Number.isInteger(keep) ? keep : DEFAULT_KEEP);
  const removed = plain.slice(k);
  const gone = new Set(removed.map((e) => e.n));
  out.versions = out.versions.filter((e) => !gone.has(e.n));
  return { index: out, removed };
}

/** The files an entry has in the folder (its design and its picture). */
export const entryFiles = (e) => [e.file || versionFile(e.n), ...(e.thumb ? [e.thumb] : [])];

/**
 * A Save of the design file. now: { exists (a design file is there now, replaced by this Save), mtime (its time),
 * time (now), user, desc, thumb (true: a picture of what is saved is written), keep }.
 * -> { index, keepAs (the number the replaced file is kept as, or null), latest (the new latest Entry), remove: [file names] }
 */
export function planSave(ix0, { exists = false, mtime = 0, time = Date.now(), user = '', desc = '', thumb = false, keep = DEFAULT_KEEP, path = '', name = '' } = {}) {
  const ix = { ...cleanIndex(ix0, path || ix0?.file, name || ix0?.name), file: path || ix0?.file || '', name: name || ix0?.name || '' };
  let keepAs = null;
  // a latest whose file is gone (deleted, moved away): nothing to keep of it but its picture, which goes
  const orphan = !exists && ix.latest?.thumb ? [ix.latest.thumb] : [];
  if (exists) {
    // the file replaced: what the index says of it, or (a file saved before versions, or changed by another program
    // copy) a version of its own dated by the file
    const was = ix.latest || { n: topNumber(ix) + 1, time: mtime || 0, user: '', desc: '', thumb: '', milestone: false, mname: '' };
    keepAs = was.n;
    ix.versions = [{ ...was, file: versionFile(was.n) }, ...ix.versions.filter((e) => e.n !== was.n)];
  }
  const n = topNumber(ix) + 1;
  const latest = { n, time, user: cleanText(user, 64), desc: cleanText(desc, DESC_MAX), thumb: thumb ? thumbFile(n) : '', milestone: false, mname: '' };
  ix.latest = latest;
  const p = prune(ix, keep);
  p.index.versions.sort((a, b) => b.n - a.n);
  return { index: p.index, keepAs, latest, remove: [...orphan, ...p.removed.flatMap(entryFiles)] };
}

/** The entry of version n (the latest or an older one), or null. */
export function entryOf(ix, n) {
  if (!ix) return null;
  if (ix.latest?.n === n) return ix.latest;
  return ix.versions.find((e) => e.n === n) || null;
}

/**
 * Promote version k: like a Save of k's design, described "Promoted from v<k>" (or `desc`), its picture copied.
 * -> planSave's answer + { copyThumb: [from, to] | null } | throws when k is not an older version.
 */
export function planPromote(ix, k, now = {}) {
  const e = entryOf(ix, k);
  if (!e) throw new Error(`There is no version ${k}`);
  if (ix.latest?.n === k) throw new Error(`v${k} is the latest version already`);
  const plan = planSave(ix, { ...now, desc: now.desc || `Promoted from v${k}`, thumb: !!e.thumb });
  return { ...plan, copyThumb: e.thumb ? [e.thumb, plan.latest.thumb] : null };
}

/** Delete version k: -> { index, remove: [file names] } | throws for the latest or a number not there. */
export function planDelete(ix, k) {
  if (ix.latest?.n === k) throw new Error('The latest version is the design file itself: it cannot be deleted');
  const e = ix.versions.find((x) => x.n === k);
  if (!e) throw new Error(`There is no version ${k}`);
  return { index: { ...ix, versions: ix.versions.filter((x) => x !== e) }, remove: entryFiles(e) };
}

/** Version k made a milestone (named, starred, never pruned) or not: -> a new index | throws when k is not there. */
export function setMilestone(ix, k, on, mname = '') {
  const e = entryOf(ix, k);
  if (!e) throw new Error(`There is no version ${k}`);
  const put = (x) => (x.n === k ? { ...x, milestone: !!on, mname: on ? cleanText(mname, MNAME_MAX) || `v${k}` : '' } : x);
  return { ...ix, latest: ix.latest ? put(ix.latest) : null, versions: ix.versions.map(put) };
}

/** The rows of the Version History panel, newest first: { ...Entry, latest }. */
export function versionRows(ix) {
  if (!ix) return [];
  const rows = ix.versions.map((e) => ({ ...e, latest: false }));
  if (ix.latest) rows.push({ ...ix.latest, latest: true });
  return rows.sort((a, b) => b.n - a.n);
}

/** A version opened read-only: its tab's name ("Bracket v7"). */
export const versionTabName = (name, n) => `${name || 'Untitled'} v${n}`;

/** "v7 · Latest", "v5 · Milestone: Sent to the shop", "v3". */
export function rowTitle(r) {
  const parts = [`v${r.n}`];
  if (r.latest) parts.push('Latest');
  if (r.milestone) parts.push(`Milestone: ${r.mname || `v${r.n}`}`);
  return parts.join(' · ');
}

/** "Nov 18 3:42 PM · pat · Holes moved 1/2" (when, who, what), the parts it has. `when` turns a time into words. */
export function rowSub(r, when) {
  return [r.time ? when(r.time) : '', r.user, r.desc].filter(Boolean).join(' · ');
}

// ------------------------------------------------------------------ comparing two versions

const featKey = (f) => {
  const { id, ...rest } = f || {};
  return JSON.stringify(rest);
};

/** The parameter names a step uses (keys 'param' / '...Param', a duct fitting's dims), as Doc.featureParams finds them. */
function paramsOf(f) {
  const out = new Set();
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string' && (k === 'param' || k.endsWith('Param'))) out.add(v);
      else if (k === 'dims' && v && typeof v === 'object' && !Array.isArray(v)) { for (const x of Object.values(v)) if (typeof x === 'string' && x) out.add(x); }
      else if (v && typeof v === 'object') walk(v);
    }
  };
  walk(f);
  return out;
}

/**
 * The timeline steps of two designs (their data) told apart by id: -> { added, removed, changed, same } of
 * { id, name, type } (in B's order; removed ones in A's), and `params` (the user parameters added, removed or changed:
 * { name, from, to }). A step is changed when what it holds changed, or a size it reads (a parameter) has another value
 * (valueA / valueB: name -> value, the documents' own; without them the parameters' expressions are compared).
 */
export function diffFeatures(a, b, { valueA = null, valueB = null } = {}) {
  const fa = Array.isArray(a?.features) ? a.features : [];
  const fb = Array.isArray(b?.features) ? b.features : [];
  const ma = new Map(fa.map((f) => [f.id, f]));
  const mb = new Map(fb.map((f) => [f.id, f]));
  const row = (f) => ({ id: f.id, name: f.name || f.type || f.id, type: f.type || '' });
  const out = { added: [], removed: [], changed: [], same: [] };
  const pa = a?.params || {}, pb = b?.params || {};
  const sameParam = (n) => {
    if (valueA && valueB) { const x = valueA(n), y = valueB(n); return Number.isFinite(x) && Number.isFinite(y) ? Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x)) : x === y; }
    return (pa[n]?.expr ?? null) === (pb[n]?.expr ?? null);
  };
  for (const f of fb) {
    const o = ma.get(f.id);
    if (!o) out.added.push(row(f));
    else if (featKey(o) !== featKey(f) || [...paramsOf(f)].some((n) => !sameParam(n))) out.changed.push(row(f));
    else out.same.push(row(f));
  }
  out.params = [];
  for (const n of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
    const x = pa[n], y = pb[n];
    if (!(x?.user || y?.user)) continue;
    if ((x?.expr ?? null) !== (y?.expr ?? null)) out.params.push({ name: n, from: x?.expr ?? null, to: y?.expr ?? null });
  }
  for (const f of fa) if (!mb.has(f.id)) out.removed.push(row(f));
  // steps rolled back (the timeline marker before the end) in one and not as many in the other: a change of its own
  const ra = fa.length - (Number.isInteger(a?.marker) ? a.marker : fa.length), rb = fb.length - (Number.isInteger(b?.marker) ? b.marker : fb.length);
  if (ra !== rb) out.rolled = { from: ra, to: rb };
  return out;
}

const TOL = 1e-6;
const near = (x, y, tol) => Math.abs((x || 0) - (y || 0)) <= tol * Math.max(1, Math.abs(x || 0), Math.abs(y || 0));
const nearV = (p, q, tol) => Array.isArray(p) && Array.isArray(q) && p.length === q.length && p.every((v, i) => near(v, q[i], tol));
const boxOf = (b) => (b && Array.isArray(b.min) && Array.isArray(b.max) ? [...b.min, ...b.max] : Array.isArray(b) ? b : null);

/** Two measures of one body ({ volume, area, center, bbox }) the same within a millionth. */
export function sameShape(p, q, tol = TOL) {
  if (!p || !q) return false;
  return near(p.volume, q.volume, tol) && near(p.area, q.area, tol) && nearV(p.center, q.center, tol) && nearV(boxOf(p.bbox), boxOf(q.bbox), tol);
}

/**
 * The bodies of two versions told apart by id: lists of { id, name, volume, area, center, bbox } -> { added, removed,
 * changed, same } of { id, name } (a body renamed but the same shape is the same; its new name is shown).
 */
export function diffBodies(listA, listB) {
  const ma = new Map((listA || []).map((x) => [x.id, x]));
  const mb = new Map((listB || []).map((x) => [x.id, x]));
  const out = { added: [], removed: [], changed: [], same: [] };
  for (const b of listB || []) {
    const a = ma.get(b.id);
    const row = { id: b.id, name: b.name || b.id };
    if (!a) out.added.push(row);
    else if (!sameShape(a, b)) out.changed.push(row);
    else out.same.push(row);
  }
  for (const a of listA || []) if (!mb.has(a.id)) out.removed.push({ id: a.id, name: a.name || a.id });
  return out;
}

/** "2 bodies changed · 1 added", or "No body changed". */
export function diffWords(d, noun, plural = `${noun}s`) {
  const n = (k) => d[k].length;
  const parts = [];
  if (n('added')) parts.push(`${n('added')} added`);
  if (n('removed')) parts.push(`${n('removed')} removed`);
  if (n('changed')) parts.push(`${n('changed')} changed`);
  if (!parts.length) return `No ${noun} changed`;
  const total = n('added') + n('removed') + n('changed');
  return `${total} ${total === 1 ? noun : plural}: ${parts.join(', ')}`;
}
