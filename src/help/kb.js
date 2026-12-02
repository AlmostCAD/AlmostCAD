// The Help knowledge base put together (0.34.0): hand-written articles (help/articles), the command reference each
// program gives (help/generated/commands.json), What's New (help/whatsnew.json), the glossary (help/glossary.json),
// the walkthroughs (help/walkthroughs) and the shop's other words (help/synonyms.json) -> one list of documents the
// Help page searches and shows, plus the contents tree. Pure: tools/build-help.mjs reads the files and writes
// dist/help/kb.json; test/help-kb.test.mjs checks the real knowledge base with it.
import { parseArticle, referencesOf, inline, inlineText, PROGRAMS } from './markdown.js';

export const PROGRAM_NAMES = { suite: 'The suite', jdcad: 'AlmostCAD', takeoff: 'AlmostTakeoff', jdpdf: 'AlmostPDF', jdvector: 'AlmostVector', jductcam: 'AlmostCAM' };
export const KIND_NAMES = { start: 'Getting started', guide: 'Guides', command: 'Commands', walkthrough: 'Walkthroughs', troubleshoot: 'Troubleshooting', reference: 'Reference', version: "What's New", term: 'Glossary' };

/** A command's page id: cmd-<program>-<id> (ids repeat between programs: AlmostTakeoff and AlmostPDF both have "open"). */
export const commandDocId = (program, id) => `cmd-${program}-${String(id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
/** "takeoff.disconnect" in an article of AlmostCAD, or "jdpdf:open" anywhere -> { program, id } */
export function commandRef(ref, program) {
  const m = /^(jdcad|takeoff|jdpdf|jdvector|jductcam):(.+)$/.exec(String(ref));
  return m ? { program: m[1], id: m[2] } : { program, id: String(ref) };
}
/** Where a command lives -> its area ("DESIGN › SOLID › CREATE" -> "DESIGN"; "File menu" stays). */
const areaOf = (where) => String(where || '').split(' › ')[0].trim();

/**
 * Everything -> { docs, nav, problems }. problems: what is wrong (a link to nothing, two articles with one id, a
 * command an article names that no program has...): the build fails on them, the test lists them.
 */
export function assemble({ articles = [], commands = {}, whatsnew = [], glossary = [], walkthroughs = [], synonyms = [] } = {}) {
  const problems = [];
  const docs = [];
  const byId = new Map();
  const add = (d) => {
    if (byId.has(d.id)) { problems.push(`two documents are called ${d.id}`); return; }
    byId.set(d.id, d);
    docs.push(d);
  };
  // ---------------------------------------------------------------- the commands each program gives
  const cmdIndex = new Map();   // "<program>:<id>" -> row
  for (const [program, rows] of Object.entries(commands)) for (const r of rows || []) cmdIndex.set(`${program}:${r.id}`, { ...r, program });
  // ---------------------------------------------------------------- articles (an article naming commands is their page)
  const claimed = new Map();   // "<program>:<id>" -> article id
  const parsed = [];
  for (const a of articles) {
    let art;
    try { art = parseArticle(a.text, { fileId: a.fileId, program: a.program }); } catch (e) { problems.push(`${a.path || a.fileId}: ${e.message}`); continue; }
    art.path = a.path || '';
    parsed.push(art);
    for (const ref of art.commands) {
      const c = commandRef(ref, art.program);
      const key = `${c.program}:${c.id}`;
      if (art.program !== 'jductcam' && c.program !== 'jductcam' && !cmdIndex.has(key)) problems.push(`${art.id}: names command ${key}, which no program has`);
      // the first article naming a command is its page; another one only mentions it
      if (!claimed.has(key) && art.kind === 'command') claimed.set(key, art.id);
    }
  }
  for (const art of parsed) {
    const cmds = art.commands.map((ref) => commandRef(ref, art.program)).map((c) => cmdIndex.get(`${c.program}:${c.id}`)).filter(Boolean);
    add({
      id: art.id, kind: art.kind, title: art.title, program: art.program, area: art.area || (cmds[0] ? areaOf(cmds[0].where) : ''),
      summary: art.summary, keywords: [...art.keywords, ...cmds.flatMap((c) => c.words || [])], aliases: art.aliases, related: art.related,
      order: art.order, blocks: art.blocks, heads: art.text.heads, body: art.text.body,
      cmd: cmds.map((c) => `${c.label} ${c.keys}`).join(' '),
      cmds: cmds.map((c) => ({ program: c.program, id: c.id, label: c.label, keys: c.keys, where: c.where, tip: c.tip, icon: c.icon })),
      path: art.path,
    });
  }
  // ---------------------------------------------------------------- a page for every command no article explains
  for (const [key, c] of cmdIndex) {
    if (claimed.has(key)) continue;
    add({
      id: commandDocId(c.program, c.id), kind: 'command', title: c.label.replace(/…$/, ''), program: c.program, area: areaOf(c.where),
      summary: c.tip || '', keywords: c.words || [], aliases: [], related: [], order: 500, blocks: null,
      heads: '', body: [c.tip, c.where].filter(Boolean).join('\n'), cmd: `${c.label} ${c.keys}`,
      cmds: [{ program: c.program, id: c.id, label: c.label, keys: c.keys, where: c.where, tip: c.tip, icon: c.icon }], generated: true,
    });
  }
  // ---------------------------------------------------------------- What's New: one per version, newest first
  const vkey = (v) => String(v).split('.').map((n) => String(Number(n)).padStart(4, '0')).join('.');
  for (const v of [...whatsnew].sort((a, b) => vkey(b.version).localeCompare(vkey(a.version)))) {
    if (!/^\d+\.\d+\.\d+$/.test(String(v.version))) { problems.push(`whatsnew: "${v.version}" is not a version number`); continue; }
    const lines = String(v.notes || '').split('\n');
    const head = lines.find((l) => l.trim() && !/^\s*-/.test(l)) || '';
    const items = lines.filter((l) => /^\s*-\s+/.test(l)).map((l) => inline(l.replace(/^\s*-\s+/, '')));
    const rest = lines.filter((l) => l.trim() && l !== head && !/^\s*-\s+/.test(l));
    const blocks = [{ t: 'p', inl: inline(head) }, ...rest.map((l) => ({ t: 'p', inl: inline(l.trim()) })), ...(items.length ? [{ t: 'ul', items }] : [])];
    add({
      id: `whatsnew-${v.version.replace(/\./g, '-')}`, kind: 'version', title: `What's new in ${v.version}`, program: 'suite', area: "What's New",
      summary: head.length > 220 ? `${head.slice(0, 217)}…` : head, keywords: [v.version, 'release notes', 'changes', 'update'], aliases: [], related: v.related || [],
      order: 0, blocks, heads: '', body: String(v.notes || ''), version: v.version, date: v.date || '',
    });
  }
  // ---------------------------------------------------------------- the glossary: a document per word, and the list
  const termDocs = [];
  for (const g of glossary) {
    if (!g.term || !g.def) { problems.push(`glossary: an entry without a term or a meaning (${JSON.stringify(g).slice(0, 60)})`); continue; }
    const id = `term-${g.term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    const d = {
      id, kind: 'term', title: g.term, program: g.program && PROGRAMS.includes(g.program) ? g.program : 'suite', area: 'Glossary',
      summary: inlineText(inline(g.def)), keywords: g.aka || [], aliases: g.aka || [], related: g.see ? [].concat(g.see) : [], order: 0,
      blocks: [{ t: 'p', inl: inline(g.def) }], heads: '', body: g.def, term: g.term,
    };
    termDocs.push(d);
    add(d);
  }
  // ---------------------------------------------------------------- walkthroughs
  for (const w of walkthroughs) {
    if (!w.id || !w.title || !Array.isArray(w.steps) || !w.steps.length) { problems.push(`walkthrough ${w.id || '?'}: needs an id, a title and steps`); continue; }
    const steps = w.steps.map((s, i) => {
      if (!s.text) problems.push(`walkthrough ${w.id}: step ${i + 1} has no text`);
      return { text: inline(s.text || ''), program: s.program || w.program || 'jdcad', show: s.show || '', done: s.done || null, more: s.more ? inline(s.more) : null };
    });
    add({
      id: w.id, kind: 'walkthrough', title: w.title, program: w.program || 'suite', area: 'Walkthroughs', summary: w.summary || '',
      keywords: w.keywords || [], aliases: [], related: w.related || [], order: w.order ?? 100, blocks: null,
      heads: '', body: [w.summary, ...w.steps.map((s) => inlineText(inline(s.text || ''))), ...w.steps.map((s) => inlineText(inline(s.more || '')))].filter(Boolean).join('\n'), steps,
    });
  }
  // ---------------------------------------------------------------- links that go nowhere
  for (const art of parsed) {
    const refs = referencesOf(art);
    for (const h of refs.help) if (!byId.has(h)) problems.push(`${art.id}: links to help:${h}, which is not an article`);
    for (const c of refs.commands) { const r = commandRef(c, art.program); if (r.program !== 'jductcam' && !cmdIndex.has(`${r.program}:${r.id}`)) problems.push(`${art.id}: links to cmd:${c}, which no program has`); }
    for (const s of refs.shows) { const r = commandRef(s, art.program); if (r.program !== 'jductcam' && !cmdIndex.has(`${r.program}:${r.id}`) && !/^(panel|ui):/.test(s)) problems.push(`${art.id}: shows ${s}, which no program has`); }
  }
  for (const d of docs) for (const r of d.related || []) if (!byId.has(r)) problems.push(`${d.id}: related ${r} is not a document`);
  for (const w of walkthroughs) for (const s of w.steps || []) if (s.show) { const r = commandRef(s.show, s.program || w.program || 'jdcad'); if (r.program !== 'jductcam' && !cmdIndex.has(`${r.program}:${r.id}`) && !/^(panel|ui):/.test(s.show)) problems.push(`walkthrough ${w.id}: shows ${s.show}, which no program has`); }
  return { docs, nav: navOf(docs), synonyms, problems };
}

/** The contents: program -> area -> documents (articles first by their order, then the generated command pages). */
export function navOf(docs) {
  const out = [];
  for (const p of ['suite', 'jdcad', 'takeoff', 'jdpdf', 'jdvector', 'jductcam']) {
    const mine = docs.filter((d) => d.program === p && !['version', 'term'].includes(d.kind));
    if (!mine.length) continue;
    const areas = new Map();
    for (const d of mine) {
      const a = d.kind === 'walkthrough' ? 'Walkthroughs' : d.area || (d.kind === 'start' ? 'Getting started' : 'General');
      if (!areas.has(a)) areas.set(a, []);
      areas.get(a).push(d);
    }
    const rank = (d) => (d.kind === 'start' ? 0 : d.kind === 'guide' ? 1 : d.kind === 'walkthrough' ? 2 : d.kind === 'troubleshoot' ? 3 : d.kind === 'reference' ? 4 : d.generated ? 6 : 5);
    out.push({
      program: p, name: PROGRAM_NAMES[p],
      areas: [...areas].map(([name, list]) => ({ name, docs: list.sort((a, b) => rank(a) - rank(b) || a.order - b.order || a.title.localeCompare(b.title)).map((d) => d.id) }))
        .sort((a, b) => (a.name === 'Getting started' ? -1 : b.name === 'Getting started' ? 1 : 0)),
    });
  }
  return out;
}
