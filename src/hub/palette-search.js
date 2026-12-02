// The command palette's search (pure, Node-tested): plain words and the shop's own words for a command find it.
// Entries: { key, label, where, keys, words: [extra words], enabled, kind ('command' | 'program' | 'file'), boost (added
// to its score: a program named outright comes before a command that shares the word) }.
// A query is split into words; every word must match something of an entry (its name first, then a word the shop uses
// for it, then where it lives); the best matches come first, what can run before what cannot, a recent pick before an
// equal one that is not.

/**
 * Words that mean the same thing at the shop and in the programs: typing any of them finds a command named by another.
 * Each group is a set of interchangeable words (phrases allowed).
 */
export const SYNONYM_GROUPS = [
  ['delete', 'remove', 'erase', 'trash', 'get rid of'],
  ['extrude', 'pull', 'push', 'pad', 'boss', 'thicken'],
  ['press pull', 'presspull', 'push pull', 'offset face'],
  ['fillet', 'round', 'radius', 'blend'],
  ['chamfer', 'bevel', 'edge break'],
  ['hole', 'drill', 'bore', 'tap hole', 'thread'],
  ['sketch', 'draw', '2d', 'profile'],
  ['rectangle', 'rect', 'box', 'square'],
  ['circle', 'round hole'],
  ['dimension', 'dim', 'size it'],
  ['measure', 'distance', 'ruler', 'tape', 'inspect', 'how long', 'length'],
  ['move', 'drag', 'translate', 'shift', 'position', 'slide'],
  ['rotate', 'turn', 'spin', 'swing'],
  ['copy', 'duplicate', 'clone'],
  ['mirror', 'flip', 'reflect'],
  ['pattern', 'array', 'repeat'],
  ['save', 'keep', 'store'],
  ['open', 'load', 'browse'],
  ['export', 'save as', 'write out', 'send out'],
  ['insert', 'import', 'bring in', 'place', 'add'],
  ['flat pattern', 'flat', 'unfold', 'blank', 'layout', 'develop'],
  ['flange', 'lip', 'leg'],
  ['bend', 'fold', 'brake'],
  ['hem', 'fold over'],
  ['sheet metal', 'gauge', 'galv', 'tin'],
  ['drawing', 'print', 'blueprint', 'shop drawing', 'sheet'],
  ['undo', 'go back', 'revert', 'oops'],
  ['redo', 'do again'],
  ['preferences', 'settings', 'options', 'setup', 'config'],
  ['appearance', 'color', 'colour', 'finish', 'paint', 'look'],
  ['physical material', 'material', 'steel', 'aluminum', 'weight'],
  ['render', 'picture', 'photo', 'image', 'capture'],
  ['markup', 'annotate', 'comment', 'redline', 'red line'],
  ['cloud', 'revision cloud', 'bubble'],
  ['text', 'note', 'label', 'type', 'words'],
  ['highlight', 'marker', 'yellow'],
  ['stamp', 'approved', 'seal'],
  ['signature', 'sign', 'initials'],
  ['scale', 'calibrate', 'set scale'],
  ['area', 'square feet', 'sq ft'],
  ['count', 'tally', 'how many'],
  ['page', 'sheet'],
  ['zoom', 'magnify', 'fit', 'enlarge'],
  ['find', 'search', 'look for'],
  ['takeoff', 'estimate', 'quantity', 'quantities', 'bid'],
  ['check', 'review', 'look at'],
  ['accept', 'ok', 'approve', 'confirm', 'good'],
  ['send', 'transfer', 'hand off', 'push to'],
  ['duct', 'ductwork', 'fitting', 'fittings'],
  ['elbow', 'ell', 'turn', 'bend duct'],
  ['transition', 'reducer', 'increaser'],
  ['tee', 'tap', 'branch', 'takeoff fitting'],
  ['offset', 'jog', 'gooseneck'],
  ['damper', 'vd', 'volume damper'],
  ['recover', 'restore', 'crash', 'autosave', 'unsaved', 'lost work'],
  ['hide', 'show', 'visibility', 'toggle', 'eye'],
  ['component', 'assembly', 'part', 'group'],
  ['explode', 'exploded', 'pull apart'],
  ['steel', 'frame', 'tube', 'angle iron', 'channel', 'beam'],
  ['bill of materials', 'bom', 'parts list'],
  ['cut list', 'saw list'],
  ['plasma', 'cut', 'torch', 'cnc', 'g-code', 'gcode', 'nest'],
  ['program', 'tab', 'app', 'switch'],
  ['recent', 'last', 'history'],
  ['csv', 'excel', 'spreadsheet'],
  ['dxf', 'cad file', 'autocad'],
  ['step', 'stp', '3d file'],
  ['help', 'about', 'version'],
];

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[…"“”'’]/g, '').replace(/[^a-z0-9+.#ø×]+/g, ' ').trim();
const wordsOf = (s) => norm(s).split(' ').filter(Boolean);

/**
 * The synonym groups an entry's own words fall in -> the other members of those groups: one-word members as words, a
 * phrase ("red line", "save as") kept whole (it matches only when the phrase is typed: "line" is not "red line").
 */
function synonymWords(text) {
  const t = ` ${norm(text)} `;
  const words = new Set();
  const phrases = new Set();
  for (const g of SYNONYM_GROUPS) {
    if (!g.some((w) => t.includes(` ${norm(w)} `))) continue;
    for (const w of g) {
      const n = norm(w);
      if (!n) continue;
      if (n.includes(' ')) phrases.add(n);
      else words.add(n);
    }
  }
  return { words, phrases };
}

/** One entry's search words, worked out once: label words, extra words, synonyms, where, initials. */
export function indexEntry(e) {
  const label = wordsOf(e.label);
  const own = (e.words || []).flatMap(wordsOf);
  const { words: syn, phrases } = synonymWords([e.label, ...(e.words || [])].join(' '));
  for (const w of [...label, ...own]) syn.delete(w);
  const ownText = ` ${[norm(e.label), ...own].join(' ')} `;
  return {
    e,
    label,
    labelText: norm(e.label),
    own,
    syn: [...syn],
    synPhrases: [...phrases].filter((p) => !ownText.includes(` ${p} `)),
    where: wordsOf(e.where),
    // the shop's words for where it lives (AlmostPDF's MARKUP tab: "redline", "comment") and the words of its tooltip
    // ("Bend a part on the press brake..."): the weakest real matches
    whereSyn: [...synonymWords(e.where || '').words].filter((w) => !label.includes(w) && !own.includes(w)),
    tip: wordsOf(e.tip),
    initials: label.map((w) => w[0]).join(''),
    keys: norm(e.keys),
  };
}

/** How well one query word matches an indexed entry (0 = not at all). */
function wordScore(x, q) {
  let best = 0;
  for (const w of x.label) {
    if (w === q) best = Math.max(best, 12);
    else if (w.startsWith(q)) best = Math.max(best, 10);
    else if (q.length >= 3 && w.includes(q)) best = Math.max(best, 6);
  }
  for (const w of x.own) {
    if (w === q) best = Math.max(best, 9);
    else if (w.startsWith(q)) best = Math.max(best, 7);
  }
  if (best < 5) for (const w of x.syn) if (w === q || (q.length >= 3 && w.startsWith(q))) { best = Math.max(best, 5); break; }
  if (best < 3) for (const w of x.where) if (w.startsWith(q)) { best = Math.max(best, 3); break; }
  if (best < 2) for (const w of x.whereSyn || []) if (w === q || (q.length >= 3 && w.startsWith(q))) { best = 2; break; }
  if (best < 2) for (const w of x.tip || []) if (w === q || (q.length >= 4 && w.startsWith(q))) { best = 2; break; }
  return best;
}

/**
 * Score an indexed entry for a query: 0 when a word of the query matches nothing. A phrase typed in order scores more;
 * the initials (ef -> Edge Flange) count as a match of the whole query.
 */
export function scoreEntry(x, query) {
  const qn = norm(query);
  let qs = qn.split(' ').filter(Boolean);
  if (!qs.length) return 0;
  let total = 0;
  // a synonym phrase typed whole ("red line", "save as") is one match of its words
  const q2 = ` ${qn} `;
  for (const p of x.synPhrases || []) {
    if (!q2.includes(` ${p} `)) continue;
    const pw = p.split(' ');
    qs = qs.filter((q) => !pw.includes(q));
    total += 5;
  }
  if (!qs.length) return total + (x.labelText.startsWith(qn) ? 4 : 0);
  // the first word of a synonym phrase ("write" of "write out" -> Export) is the weakest match there is: it ranks below
  // anything that matches better, so it is lit only when nothing does
  const lead = (q) => q.length >= 3 && (x.synPhrases || []).some((p) => p.startsWith(`${q} `));
  for (const q of qs) {
    let s = wordScore(x, q);
    if (!s && lead(q)) s = 1;
    if (!s) {
      if (qs.length === 1 && q.length >= 2 && x.initials.startsWith(q)) return 8;
      return 0;
    }
    total += s;
  }
  if (qs.length > 1 && x.labelText.includes(qn)) total += 6;
  if (x.labelText.startsWith(qn)) total += 4;
  return total;
}

/**
 * The palette's search: entries matching `query`, best first. recent: keys picked before (newest first) lift their
 * entries; what cannot run sinks below an equal match that can. limit caps the list.
 */
export function searchEntries(indexed, query, opts = {}) {
  return searchScored(indexed, query, opts).map((o) => o.e);
}

/** Whether a query word names a program row's program (its `names`: "almostpdf", "pdf"). */
function namesProgram(e, query) {
  const names = (e.names || []).map(norm);
  return norm(query).split(' ').some((q) => q && names.some((n) => n === q || (q.length >= 3 && n.startsWith(q))));
}

/** searchEntries with each entry's score: [{ e, score }]. */
export function searchScored(indexed, query, { recent = [], limit = 40 } = {}) {
  const rank = new Map(recent.map((k, i) => [k, i]));
  const out = [];
  for (const x of indexed) {
    const s = scoreEntry(x, query);
    if (!s) continue;
    const r = rank.has(x.e.key) ? 3 - Math.min(2, rank.get(x.e.key)) * 0.5 : 0;
    // a program row comes first only when the query names the program ("pdf", "almostcam"); else after the commands
    const boost = x.e.kind === 'program' ? (namesProgram(x.e, query) ? 8 : -4) : Number(x.e.boost) || 0;
    out.push({ e: x.e, score: s + r + boost });
  }
  // what cannot run comes after everything that can, however well it matches (in its own order below them)
  out.sort((a, b) => (a.e.enabled === false) - (b.e.enabled === false) || b.score - a.score || a.e.label.localeCompare(b.e.label));
  for (const o of out) if (o.e.enabled === false) o.score -= 1000; // sections that hold only greyed rows sort last too
  return out.slice(0, limit);
}

/**
 * What the palette lists: with no query, the recent picks, then the programs, then the recent files; with a query, the
 * commands that match, then the programs and files that match. -> [{ head, items }] (empty sections left out).
 */
export function paletteSections({ commands = [], programs = [], files = [] }, query, { recent = [] } = {}) {
  const q = norm(query);
  const ix = (list) => list.map(indexEntry);
  if (!q) {
    const byKey = new Map(commands.map((c) => [c.key, c]));
    const rec = recent.map((k) => byKey.get(k)).filter(Boolean).slice(0, 6);
    return [
      { head: 'Recent', items: rec },
      { head: 'Switch To', items: programs },
      { head: 'Open Recent', items: files.slice(0, 8) },
    ].filter((s) => s.items.length);
  }
  // the section with the best match first (a program or file named outright comes before a command that only shares a
  // word with it); commands win a tie
  const secs = [
    { head: 'Commands', hits: searchScored(ix(commands), q, { recent, limit: 40 }) },
    { head: 'Switch To', hits: searchScored(ix(programs), q, { limit: 6 }) },
    { head: 'Open Recent', hits: searchScored(ix(files), q, { limit: 8 }) },
  ].filter((x) => x.hits.length);
  const top = (x) => x.hits[0].score;
  secs.sort((a, b) => top(b) - top(a) || 0);
  return secs.map((x) => ({ head: x.head, items: x.hits.map((o) => o.e) }));
}
