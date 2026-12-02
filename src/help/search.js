// Help search (0.34.0): every article and every command of the suite, offline and instant. Pure (Node-tested).
//
//   const ix = buildIndex(docs, { synonyms })   docs: [{ id, title, program, area, kind, keywords, aliases,
//                                                 heads, body, cmd? }] (articles and command pages alike)
//   search(ix, query, { program, area, limit }) -> { results: [{ id, score, doc, snippet: { text, marks } }],
//                                                   tokens, didYouMean }
//
// How a query is read: words lower-cased, accents and the shop's marks folded (Ø = round, x between numbers kept as
// "16x12"), plurals and -ing / -ed taken back to a stem, little words dropped; the last word also matches as the
// start of a longer one (search as you type); a word not in the knowledge base is matched to a near spelling (one
// letter wrong, two in a long word); the shop's words (help/synonyms.json: "square to round" = "rectangular to round
// transition", "s&d" = "s and drive"...) bring in their other names at a lower weight. Scored BM25 over weighted
// fields (title, keywords, the command's name, headings, body), a document matching every word of the query ahead of
// one matching some, then the program and area you are in a little ahead of the rest.

const STOP = new Set('a an and are as at be by can do does for from how i if in into is it its me my of on or so that the then this to was what when where which who why will with you your'.split(' '));
const FIELD_W = { title: 6, cmd: 5, keywords: 4, aliases: 4, heads: 2.2, area: 1.5, body: 1 };
const K1 = 1.2, B = 0.55;

/** Text -> the search's word list (folded, not yet stemmed). */
export function words(text) {
  let s = String(text ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  s = s.replace(/[øØ⌀]/g, ' round ').replace(/(\d)\s*[×x]\s*(\d)/g, '$1x$2').replace(/&/g, ' and ').replace(/['’]/g, '');
  return s.match(/[a-z0-9]+(?:x[0-9]+)?/g) || [];
}

/** A word's stem: plurals, -ing and -ed taken off (good enough for English help text). */
export function stem(w) {
  if (w.length <= 3 || /^\d/.test(w)) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('sses')) return w.slice(0, -2);
  if (w.endsWith('ing') && w.length > 5) { const r = w.slice(0, -3); return /(.)\1$/.test(r) && !/ll$|ss$/.test(r) ? r.slice(0, -1) : r; }
  if (w.endsWith('ed') && w.length > 4) { const r = w.slice(0, -2); return /(.)\1$/.test(r) && !/ll$|ss$/.test(r) ? r.slice(0, -1) : r; }
  if (w.endsWith('es') && /(ch|sh|x|z)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) return w.slice(0, -1);
  return w;
}

/** Text -> stemmed terms, little words out. */
export function terms(text) {
  return words(text).filter((w) => !STOP.has(w)).map(stem);
}

/** Damerau-Levenshtein distance, stopping once it passes `max`. */
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array(b.length + 1), prev = new Array(b.length + 1), cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let low = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < low) low = v;
    }
    if (low > max) return max + 1;
    for (let j = 0; j <= b.length; j++) { prev2[j] = prev[j]; prev[j] = cur[j]; }
  }
  return prev[b.length];
}

/** The synonym groups as term lists: [["squar", "round"], ["rectangular", "round", "transition"]] per group. */
function synGroups(synonyms) {
  return (synonyms || []).map((g) => g.map((p) => terms(p)).filter((t) => t.length));
}

export function buildIndex(docs, { synonyms = [] } = {}) {
  const post = new Map();   // term -> Map(docIndex -> weighted tf)
  const lens = [];
  const list = [];
  docs.forEach((d, di) => {
    list.push(d);
    const tf = new Map();
    let len = 0;
    for (const [field, w] of Object.entries(FIELD_W)) {
      const v = field === 'keywords' || field === 'aliases' ? (d[field] || []).join(' ') : d[field];
      const ts = terms(v);
      if (field === 'body') len = ts.length;
      for (const t of ts) tf.set(t, (tf.get(t) || 0) + w);
    }
    lens.push(Math.max(1, len));
    for (const [t, v] of tf) {
      if (!post.has(t)) post.set(t, new Map());
      post.get(t).set(di, v);
    }
  });
  const avg = lens.reduce((a, b) => a + b, 0) / Math.max(1, lens.length);
  const vocab = [...post.keys()].sort();
  return { docs: list, post, lens, avg, vocab, syn: synGroups(synonyms), N: list.length };
}

/** The vocabulary words a query word stands for: itself, words it starts (the word being typed), near spellings. */
function expand(ix, t, { last, raw = t }) {
  const out = new Map();
  if (ix.post.has(t)) out.set(t, 1);
  if (last && t.length >= 2) {
    // (a sorted vocabulary: the words starting with t are together)
    let lo = 0, hi = ix.vocab.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ix.vocab[mid] < t) lo = mid + 1; else hi = mid; }
    for (let k = lo, n = 0; k < ix.vocab.length && ix.vocab[k].startsWith(t) && n < 40; k++, n++) if (!out.has(ix.vocab[k])) out.set(ix.vocab[k], 0.75);
  }
  if (!out.size && t.length >= 4 && !/^\d/.test(t)) {
    const max = t.length >= 8 ? 2 : 1;
    for (const v of ix.vocab) {
      if (Math.abs(v.length - t.length) > max + 3 || (v[0] !== t[0] && max === 1)) continue;
      // (against the stem, and against the stem with its ending put back: "nestng" is "nesting" mistyped, kept as "nest")
      let d = editDistance(t, v, max);
      if (d > max) for (const end of ['ing', 's', 'ed', 'es']) d = Math.min(d, editDistance(raw, v + end, max));
      if (d <= max) out.set(v, d === 1 ? 0.6 : 0.4);
    }
    out.fuzzy = true; // (only near spellings stand for this word: the search says what it read it as)
  }
  return out;
}

/** BM25 of one term's postings, scaled. */
function addTerm(ix, scores, term, scale, qi, hits) {
  const p = ix.post.get(term);
  if (!p) return;
  const idf = Math.log(1 + (ix.N - p.size + 0.5) / (p.size + 0.5));
  for (const [di, tf] of p) {
    const norm = tf * (K1 + 1) / (tf + K1 * (1 - B + B * ix.lens[di] / ix.avg));
    scores.set(di, (scores.get(di) || 0) + idf * norm * scale);
    if (!hits.has(di)) hits.set(di, new Set());
    hits.get(di).add(qi);
  }
}

/** The best sentence of a document for the query, and where the words are in it. */
export function snippet(doc, qwords, max = 180) {
  const src = [doc.summary, doc.body].filter(Boolean).join('\n');
  const sentences = src.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const stems = new Set(qwords.map(stem));
  let best = sentences[0] || '', bestN = -1;
  for (const s of sentences) {
    const n = new Set(words(s).map(stem).filter((w) => stems.has(w))).size;
    if (n > bestN) { best = s; bestN = n; }
  }
  const text = best.length > max ? `${best.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : best;
  const marks = [];
  const re = /[A-Za-z0-9Øø]+/g;
  let m;
  while ((m = re.exec(text))) if (words(m[0]).some((w) => stems.has(stem(w)) || [...stems].some((q) => q.length >= 3 && stem(w).startsWith(q)))) marks.push([m.index, m.index + m[0].length]);
  return { text, marks };
}

export function search(ix, query, { program = '', area = '', limit = 30, kinds = null } = {}) {
  const qw = words(query).filter((w) => !STOP.has(w));
  const qt = qw.map(stem);
  if (!qt.length) return { results: [], tokens: [], didYouMean: '' };
  const scores = new Map(), hits = new Map();
  const matched = new Set(); // every vocabulary word the query stands for (the title bonus below)
  const readAs = []; // the query as read: a mistyped word as its nearest spelling (did you mean)
  qt.forEach((t, qi) => {
    const ex = expand(ix, t, { last: qi === qt.length - 1, raw: qw[qi] });
    for (const [v, s] of ex) { matched.add(v); addTerm(ix, scores, v, s, qi, hits); }
    let word = qw[qi];
    if (ex.fuzzy && ex.size) word = [...ex].sort((a, b) => b[1] - a[1] || (ix.post.get(b[0])?.size || 0) - (ix.post.get(a[0])?.size || 0))[0][0];
    readAs.push(word);
  });
  // the shop's other names: a group whose phrase is in the query brings in the group's other phrases (all their words)
  let extra = 0;
  for (const g of ix.syn) {
    const has = g.some((ph) => ph.every((t) => qt.includes(t)));
    if (!has) continue;
    for (const ph of g) {
      if (ph.every((t) => qt.includes(t))) continue;
      const qi = qt.length + extra++;
      const sc = new Map(), h = new Map();
      for (const t of ph) addTerm(ix, sc, t, 0.7, qi, h);
      for (const [di, s] of sc) {
        // the whole phrase has to be there, not one of its words
        if ([...ph].every((t) => ix.post.get(t)?.has(di))) {
          scores.set(di, (scores.get(di) || 0) + s);
          if (!hits.has(di)) hits.set(di, new Set());
          // a synonym phrase stands for every query word of the phrase it replaced
          for (let k = 0; k < qt.length; k++) if (g.some((p) => p.includes(qt[k]))) hits.get(di).add(k);
        }
      }
    }
  }
  const qlow = String(query).toLowerCase().trim();
  const out = [];
  for (const [di, s0] of scores) {
    const d = ix.docs[di];
    if (kinds && !kinds.includes(d.kind)) continue;
    const cover = (hits.get(di)?.size || 0) / qt.length;
    let s = s0 * (0.35 + 0.65 * Math.min(1, cover) ** 2);
    const title = String(d.title || '').toLowerCase();
    // a glossary word or a version's notes behind the pages that explain or are the thing
    if (d.kind === 'term' || d.kind === 'version') s *= 0.65;
    if (title === qlow) s *= 2.2;
    else if (qlow.length >= 3 && title.includes(qlow)) s *= 1.5;
    // a title the query covers ahead of a longer one it only touches ("flat patern": Flat Patterns before Finish
    // Flat Pattern), when every query word is found
    if (cover >= 1) {
      const tt = terms(d.title);
      if (tt.length) s *= 1 + 0.6 * (tt.filter((t) => matched.has(t)).length / tt.length) ** 2;
    }
    // the written articles a little ahead of the pages made from a command's tooltip
    if (d.generated) s *= 0.85;
    if (program && d.program === program) s *= 1.15;
    if (area && d.area && d.area.toLowerCase() === area.toLowerCase()) s *= 1.15;
    out.push({ id: d.id, score: s, doc: d });
  }
  out.sort((a, b) => b.score - a.score || String(a.doc.title).localeCompare(String(b.doc.title)));
  const results = out.slice(0, limit).map((r) => ({ ...r, snippet: snippet(r.doc, qw) }));
  let didYouMean = readAs.join(' ') !== qw.join(' ') ? readAs.join(' ') : '';
  if (!results.length) {
    const fixed = qw.map((w) => {
      if (ix.post.has(stem(w))) return w;
      let best = '', bd = 3;
      for (const v of ix.vocab) { if (Math.abs(v.length - w.length) > 2) continue; const dd = editDistance(w, v, 2); if (dd < bd) { bd = dd; best = v; } }
      return best || w;
    });
    if (fixed.join(' ') !== qw.join(' ')) didYouMean = fixed.join(' ');
  }
  return { results, tokens: qw, didYouMean };
}
