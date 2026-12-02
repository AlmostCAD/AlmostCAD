// What was corrected in a takeoff the engine read (0.31.1: study the corrections so
// the engine can be trained and shown the many places it went wrong): the engine's reading (kept when the
// takeoff opened, `doc.data.takeoff.read`) against the takeoff as it was left, item by item. Pure: two jobs (job.js
// shape) in, a record out - what TAKEOFF saves as "<name> engine corrections.json" (CHECK > Engine Corrections) for
// the engine's training, and what the AlmostTakeoff engine work reads back.
//
//   corrections(read, now) -> { summary: { <kind>: n }, items: [{ kind, item, what, before?, after? }] }
// kinds: line-deleted, line-drawn, system, connection, size, moved, reshaped, height, fitting, accessory,
//        box-deleted, box-moved, box-added, device-deleted, device-moved, device-added, feed, flex, collar
import { SYSTEMS } from './job.js';

const SYS = (s) => SYSTEMS[s]?.label || s || '?';
export const sizeWord = (s) => (!s ? '?' : s.shape === 'round' ? `${s.w}Ø` : `${s.w}x${s.d}${s.shape === 'oval' ? ' FO' : ''}`);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round = (v) => Math.round(v * 10) / 10;
export const endWord = (e) => {
  if (!e) return '?';
  switch (e.k) {
    case 'tap': return `tapped on ${e.on}`;
    case 'tee': return `a tee${e.with?.length ? ` with ${e.with.join(', ')}` : ''}`;
    case 'vav_in': return `${e.tag}'s inlet`;
    case 'vav_out': return `${e.tag}'s discharge`;
    case 'unit': return `on ${e.tag}`;
    case 'drop': return e.grille ? `a drop to ${e.grille}` : 'a drop';
    case 'riser': return 'a riser';
    case 'cap': return 'a cap';
    case 'open': return e.existing ? 'at existing duct' : e.sheet ? 'on to another sheet' : 'open';
    default: return e.k;
  }
};
// what an end is connected to (the cap and the fitting type are its make-up, not its connection)
export const endKey = (e) => JSON.stringify({ k: e?.existing ? 'existing' : e?.sheet ? 'sheet' : e?.k === 'cap' ? 'open' : e?.k, on: e?.on, tag: e?.tag, grille: e?.grille, with: e?.with ? [...e.with].sort() : undefined });

/** The two ends of a line as connections, either way round (a line turned end for end is the same line). */
function endsOf(r) {
  return [endKey(r.start), endKey(r.end)].sort().join('|');
}

/**
 * The takeoff with each line that was named again since it was read (readAs) under the name it was read as, and what
 * names it (taps, tees, feeds, collars) the same - so a rename is no correction of its own. A line drawn by hand and
 * named again keeps its new name (nothing read had its old one). -> { now, named: Map(read name -> name now) }
 */
function asReadNames(now, readIds) {
  const back = new Map();
  const ids = new Set((now.runs || []).map((r) => r.id));
  for (const r of now.runs || []) if (r.readAs && r.readAs !== r.id && readIds.has(r.readAs) && !ids.has(r.readAs)) back.set(r.id, r.readAs);
  if (!back.size) return { now, named: new Map() };
  const m = (id) => back.get(id) ?? id;
  const end = (e) => (e ? { ...e, ...(e.on != null ? { on: m(e.on) } : {}), ...(Array.isArray(e.with) ? { with: e.with.map(m) } : {}) } : e);
  return {
    now: {
      ...now,
      runs: now.runs.map((r) => ({ ...r, id: m(r.id), start: end(r.start), end: end(r.end) })),
      terminals: (now.terminals || []).map((t) => (t.feed?.run ? { ...t, feed: { ...t.feed, run: m(t.feed.run) } } : t)),
      collars: (now.collars || []).map((c) => ({ ...c, run: m(c.run) })),
    },
    named: new Map([...back].map(([to, from]) => [from, to])),
  };
}

/** How far a line's points moved (the most any point did), when it has the same number of points. */
function moved(a, b) {
  if (a.pts.length !== b.pts.length) return null;
  const same = Math.max(...a.pts.map((p, i) => dist(p, b.pts[i])));
  const flip = Math.max(...a.pts.map((p, i) => dist(p, b.pts[b.pts.length - 1 - i])));
  return Math.min(same, flip);
}

/**
 * Whether a line's dampers and accessories are the same: the same kinds and marks in order, each within 6" of where it
 * was (a line solved again moves its accessories a few hundredths of an inch: no one corrected that).
 */
function sameAcc(A = [], B = []) {
  if (A.length !== B.length) return false;
  return A.every((a, i) => {
    const b = B[i];
    const { xy: xa, ...ra } = a, { xy: xb, ...rb } = b;
    if (JSON.stringify(ra) !== JSON.stringify(rb)) return false;
    return !xa || !xb ? !xa === !xb : dist(xa, xb) <= 6;
  });
}

export function corrections(read, now) {
  const items = [];
  const add = (kind, item, what, before, after) => items.push({ kind, item, what, ...(before !== undefined ? { before } : {}), ...(after !== undefined ? { after } : {}) });
  const byId = (list, key) => new Map((list || []).map((x) => [x[key], x]));

  // ---------------------------------------------------------------- duct lines
  // lines named again since they were read (a system changed: SA-27 -> RA-27) are compared by the names they were read as
  const { now: N0, named } = asReadNames(now, new Set((read.runs || []).map((r) => r.id)));
  now = N0;
  const R = byId(read.runs, 'id'), N = byId(now.runs, 'id');
  for (const [id, a] of R) {
    const b = N.get(id);
    if (!b) {
      // a line cut in two by an edit keeps its id on one part and the other is "<id>b": still there
      add('line-deleted', id, `${id} (${SYS(a.sys)}, ${sizeWord(a.segs[0]?.size)}) was deleted`);
      continue;
    }
    if (a.sys !== b.sys) add('system', id, `${id}${named.has(id) ? ` (now ${named.get(id)})` : ''} is ${SYS(b.sys)}, the engine read ${SYS(a.sys)}`, a.sys, b.sys);
    if (endsOf(a) !== endsOf(b)) add('connection', id, `${id}: ${endWord(a.start)} / ${endWord(a.end)} -> ${endWord(b.start)} / ${endWord(b.end)}`, [a.start, a.end], [b.start, b.end]);
    const sa = a.segs.map((s) => sizeWord(s.size)), sb = b.segs.map((s) => sizeWord(s.size));
    if ([...new Set(sa)].join(' > ') !== [...new Set(sb)].join(' > ')) add('size', id, `${id}: ${[...new Set(sa)].join(' > ')} -> ${[...new Set(sb)].join(' > ')}`, sa, sb);
    const m = moved(a, b);
    if (m == null) add('reshaped', id, `${id}: ${a.pts.length} points -> ${b.pts.length} (drawn again, extended, split or cut)`, a.pts, b.pts);
    else if (m > 6) add('moved', id, `${id} moved ${round(m)}" (its points)`, a.pts, b.pts);
    if (b.fixedZ) {
      const za = a.segs.map((s) => s.z), zb = b.segs.map((s) => s.z);
      if (JSON.stringify(za) !== JSON.stringify(zb)) add('height', id, `${id}: heights set by hand`, za, zb);
    }
    const fa = JSON.stringify(a.fit || {}) + JSON.stringify([a.start.jt, a.end.jt]), fb = JSON.stringify(b.fit || {}) + JSON.stringify([b.start.jt, b.end.jt]);
    if (fa !== fb) add('fitting', id, `${id}: fittings changed`, { fit: a.fit || {}, ends: [a.start.jt || null, a.end.jt || null] }, { fit: b.fit || {}, ends: [b.start.jt || null, b.end.jt || null] });
    if (!sameAcc(a.acc || [], b.acc || [])) add('accessory', id, `${id}: dampers / accessories changed`, a.acc || [], b.acc || []);
  }
  for (const [id, b] of N) {
    if (R.has(id)) continue;
    const base = id.replace(/-copy\d*$/, '').replace(/b\d*$/, '');
    const how = /-copy\d*$/.test(id) ? `a copy of ${base}` : R.has(base) && id !== base ? `split off ${base}` : 'drawn by hand';
    add('line-drawn', id, `${id} (${SYS(b.sys)}, ${sizeWord(b.segs[0]?.size)}): ${how}, ${endWord(b.start)} / ${endWord(b.end)}`, undefined, { pts: b.pts, start: b.start, end: b.end });
  }

  // ---------------------------------------------------------------- VAV boxes
  const VR = byId(read.vavs, 'tag'), VN = byId(now.vavs, 'tag');
  for (const [tag, a] of VR) {
    const b = VN.get(tag);
    if (!b) { add('box-deleted', tag, `${tag} was deleted`); continue; }
    if (a.xy && b.xy && dist(a.xy, b.xy) > 6) add('box-moved', tag, `${tag} moved ${round(dist(a.xy, b.xy))}"`, a.xy, b.xy);
  }
  for (const [tag] of VN) if (!VR.has(tag)) add('box-added', tag, `${tag} was added`);

  // ---------------------------------------------------------------- air devices
  const TR = byId(read.terminals, 'tag'), TN = byId(now.terminals, 'tag');
  for (const [tag, a] of TR) {
    const b = TN.get(tag);
    if (!b) { add('device-deleted', tag, `${tag} was deleted`); continue; }
    if (dist(a.xy, b.xy) > 6) add('device-moved', tag, `${tag} moved ${round(dist(a.xy, b.xy))}"`, a.xy, b.xy);
    if (a.sys !== b.sys) add('system', tag, `${tag} is ${SYS(b.sys)}, the engine read ${SYS(a.sys)}`, a.sys, b.sys);
    const fa = a.feed, fb = b.feed;
    if ((fa?.run || null) !== (fb?.run || null)) add('feed', tag, `${tag}: fed from ${fa?.run || 'nothing'} -> ${fb?.run || 'nothing'}`, fa || null, fb || null);
    else if (fa && fb && (JSON.stringify(fa.path || []) !== JSON.stringify(fb.path || []) || !!fa.flex !== !!fb.flex || dist(fa.tap, fb.tap) > 6)) add('feed', tag, `${tag}: its runout redrawn on ${fb.run}`, fa, fb);
    if (fb && !!fa?.noFlex !== !!fb.noFlex) add('flex', tag, fb.noFlex ? `${tag}: its flex taken off (the runout kept)` : `${tag}: its flex put on`);
  }
  for (const [tag] of TN) if (!TR.has(tag)) add('device-added', tag, `${tag} was added`);

  // ---------------------------------------------------------------- grille collars
  const CR = new Map((read.collars || []).map((c) => [c.grille, c])), CN = new Map((now.collars || []).map((c) => [c.grille, c]));
  for (const [g, a] of CR) {
    const b = CN.get(g);
    if (!b) add('collar', g, `${g}'s collar on ${a.run} taken off`);
    else if (a.run !== b.run) add('collar', g, `${g}: collar on ${a.run} -> ${b.run}`, a, b);
  }
  for (const [g, b] of CN) if (!CR.has(g)) add('collar', g, `${g}: a collar put on ${b.run}`, undefined, b);

  const summary = {};
  for (const it of items) summary[it.kind] = (summary[it.kind] || 0) + 1;
  return { summary, items };
}

/** The words for a summary ("12 systems, 30 connections, 4 lines deleted ..."). */
export const KIND_WORDS = {
  'line-deleted': ['line deleted', 'lines deleted'], 'line-drawn': ['line drawn', 'lines drawn'], system: ['system', 'systems'],
  connection: ['connection', 'connections'], size: ['size', 'sizes'], moved: ['line moved', 'lines moved'], reshaped: ['line reshaped', 'lines reshaped'],
  height: ['height', 'heights'], fitting: ['fitting', 'fittings'], accessory: ['accessory', 'accessories'], 'box-deleted': ['box deleted', 'boxes deleted'],
  'box-moved': ['box moved', 'boxes moved'], 'box-added': ['box added', 'boxes added'], 'device-deleted': ['air device deleted', 'air devices deleted'],
  'device-moved': ['air device moved', 'air devices moved'], 'device-added': ['air device added', 'air devices added'], feed: ['runout', 'runouts'],
  flex: ['flex', 'flex'], collar: ['collar', 'collars'],
};
export function summaryText(summary) {
  const parts = Object.entries(summary).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${(KIND_WORDS[k] || [k, k])[n === 1 ? 0 : 1]}`);
  return parts.length ? parts.join(', ') : 'no corrections';
}

// ───────────────────────────── the correction log (0.32.0) ─────────────────────────────
// Every correction as one typed record the engine's training reads back: what was corrected, what it was before and
// after, and WHY in a reason code the eval can count by - a branch given its main's system, a tap moved, a false duct
// taken out. One JSON line each in userData/jdtakeoff/corrections/<set>.jsonl (appended as the takeoff is edited);
// the same records go in the exported "engine corrections.json".
//
//   reason codes
//   system:      branch_takes_main_system (the line now has the system of the main it taps - the engine 1.4 bug),
//                device_service (the system of the air device it feeds), system_by_hand
//   connection:  cross_system_cap_reconnected (an end the engine capped as "another system" tapped again),
//                tap_moved, tap_added, tap_removed, feed_changed, connection_by_hand
//   size:        unlabelled_size_set (the engine had no label there), size_by_hand
//   line-deleted: false_duct_removed (a weak, short or unsized line), line_removed
//   line-drawn:  line_added;  others: their kind

const KEY_OF = (it) => `${it.kind}|${it.item}|${JSON.stringify(it.after ?? null)}`;

function tapOn(r) {
  return [r?.start, r?.end].find((e) => e?.k === 'tap' && e.on)?.on || null;
}

/** The reason code and evidence for one corrections() item, from the two jobs. */
export function reasonOf(it, read, now) {
  const R = new Map((read?.runs || []).map((r) => [r.id, r])), N = new Map((now?.runs || []).map((r) => [r.id, r]));
  const a = R.get(it.item), b = N.get(it.item);
  const ev = {};
  if (a?.src?.sysFrom) ev.read_from = a.src.sysFrom;
  if (a?.src?.sysMain) ev.read_main = a.src.sysMain;
  if (a?.src?.confidence) ev.read_confidence = a.src.confidence;
  if (a?.note) ev.read_note = a.note;
  switch (it.kind) {
    case 'system': {
      const main = b ? N.get(tapOn(b)) : null;
      if (main) { ev.main = main.id; ev.main_sys = main.sys; }
      const fed = (now?.terminals || []).find((t) => t.feed?.run === it.item || [b?.start, b?.end].some((e) => e?.grille === t.tag));
      if (fed) { ev.device = fed.tag; ev.device_sys = fed.sys; }
      if (main && main.sys === it.after) return { reason: 'branch_takes_main_system', evidence: ev };
      if (fed && fed.sys === it.after) return { reason: 'device_service', evidence: ev };
      return { reason: 'system_by_hand', evidence: ev };
    }
    case 'connection': {
      const [a0, a1] = it.before || [], [b0, b1] = it.after || [];
      const wasCap = [a0, a1].some((e) => e?.k === 'cap' && /another system/.test(e.note || ''));
      const taps = (p) => [p?.[0], p?.[1]].filter((e) => e?.k === 'tap').map((e) => e.on);
      const ta = taps([a0, a1]), tb = taps([b0, b1]);
      if (wasCap && tb.length > ta.length) return { reason: 'cross_system_cap_reconnected', evidence: ev };
      if (ta.length && tb.length && ta.join() !== tb.join()) return { reason: 'tap_moved', evidence: { ...ev, from: ta, to: tb } };
      if (tb.length > ta.length) return { reason: 'tap_added', evidence: { ...ev, to: tb } };
      if (tb.length < ta.length) return { reason: 'tap_removed', evidence: { ...ev, from: ta } };
      const drops = (p) => [p?.[0], p?.[1]].filter((e) => e?.k === 'drop').map((e) => e.grille || '');
      if (drops([a0, a1]).join() !== drops([b0, b1]).join()) return { reason: 'feed_changed', evidence: ev };
      return { reason: 'connection_by_hand', evidence: ev };
    }
    case 'size': return { reason: /size not label{1,2}ed/.test(a?.note || '') ? 'unlabelled_size_set' : 'size_by_hand', evidence: ev };
    case 'line-deleted': {
      const weak = a?.src?.confidence === 'review' || /size not label{1,2}ed/.test(a?.note || '') || (a?.pts && a.pts.length === 2 && Math.hypot(a.pts[1][0] - a.pts[0][0], a.pts[1][1] - a.pts[0][1]) < 36);
      return { reason: weak ? 'false_duct_removed' : 'line_removed', evidence: ev };
    }
    case 'line-drawn': return { reason: 'line_added', evidence: ev };
    default: return { reason: it.kind, evidence: ev };
  }
}

/**
 * The records of every correction: corrections() items with a reason, evidence and where they belong.
 * ctx: { set (the drawing set file), sheet, view, engine, app, t }. -> [{ t, app, engine, set, sheet, view, kind,
 * item, reason, what, before, after, evidence }]
 */
export function correctionRecords(read, now, { set = '', sheet = '', view = '', engine = '', app = '', t = new Date().toISOString() } = {}) {
  const rec = corrections(read, now);
  // (the evidence looked up by the names the lines were read as, as corrections() compares them)
  const asRead = asReadNames(now, new Set((read?.runs || []).map((r) => r.id))).now;
  return rec.items.map((it) => {
    const { reason, evidence } = reasonOf(it, read, asRead);
    return { t, app, engine, set, sheet, view, kind: it.kind, item: it.item, reason, what: it.what, before: it.before ?? null, after: it.after ?? null, evidence };
  });
}

/** The records not logged yet (by kind, item and what they became), and the keys to remember them by. */
export function newRecords(records, loggedKeys) {
  const out = [];
  for (const r of records) {
    const k = KEY_OF(r);
    if (loggedKeys.has(k)) continue;
    loggedKeys.add(k);
    out.push(r);
  }
  return out;
}

/** Records as JSON lines (one each, no pretty printing: a file that grows). */
export const toJsonl = (records) => records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : '');

/** The latest record per kind and item of a log read back (lines in order; a bad line is skipped). */
export function latestRecords(text) {
  const by = new Map();
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r && r.kind && r.item != null) by.set(`${r.kind}|${r.item}`, r); } catch { /* a cut line */ }
  }
  return [...by.values()];
}
