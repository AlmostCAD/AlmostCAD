// Help articles (0.34.0): the knowledge base's own small Markdown, read into blocks the Help page draws and into plain
// text the search reads. Pure (Node-tested, used by tools/build-help.mjs at build time and by the page).
//
// An article file (help/articles/<program>/<id>.md):
//   ---
//   id: takeoff-disconnect            unique across the knowledge base (default: the file name)
//   title: Disconnect                 (default: the first "# " heading)
//   program: jdcad                    suite | jdcad | takeoff | jdpdf | jdvector | jductcam
//   area: TAKEOFF                     a workspace / screen inside the program (optional)
//   kind: command                     guide | command | walkthrough | troubleshoot | reference | start
//   commands: [takeoff.disconnect]    the command ids it explains (F1 and Show me find it by them)
//   keywords: [unhook, detach]        words people may search with that the text does not use
//   related: [takeoff-flex-back]      other articles' ids
//   order: 10                         its place in the contents (lower first)
//   summary: One line for lists.      (default: the first paragraph)
//   ---
// Blocks: # / ## / ### headings, paragraphs, "- " and "1. " lists, "> " notes ("> Tip:" / "> Warning:" / "> Note:"),
// ``` code, | tables |, ![alt](image.png). Inline: **bold**, *italic*, `code`, [text](help:id) (another article),
// [text](cmd:takeoff.disconnect) (a command's page), [text](https://...) (a web page), {{key:Ctrl+C}} (a key cap),
// {{ui:MODIFY > EDIT}} (a place in the program), {{show:takeoff.disconnect|Show me}} (lights the real button).

const FRONT_KEYS = new Set(['id', 'title', 'program', 'area', 'kind', 'commands', 'keywords', 'related', 'order', 'summary', 'aliases']);
export const PROGRAMS = ['suite', 'jdcad', 'takeoff', 'jdpdf', 'jdvector', 'jductcam'];
export const KINDS = ['start', 'guide', 'command', 'walkthrough', 'troubleshoot', 'reference'];

/** "a, b" / "[a, b]" -> ['a', 'b'] */
function listOf(v) {
  const s = String(v ?? '').trim().replace(/^\[|\]$/g, '');
  return s ? s.split(',').map((x) => x.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean) : [];
}

/** The front matter and the body of an article's text. -> { meta, body } */
export function splitFront(text) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  if (!m) return { meta: {}, body: src };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const k = /^([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!k) continue;
    const key = k[1].toLowerCase();
    if (!FRONT_KEYS.has(key)) continue;
    const v = k[2].trim();
    meta[key] = ['commands', 'keywords', 'related', 'aliases'].includes(key) ? listOf(v) : key === 'order' ? Number(v) || 0 : v.replace(/^['"]|['"]$/g, '');
  }
  return { meta, body: src.slice(m[0].length) };
}

/** Inline text -> nodes: { t: 'text' | 'b' | 'i' | 'code' | 'link' | 'key' | 'ui' | 'show', v, href?, target? } */
export function inline(text) {
  const out = [];
  const s = String(text ?? '');
  const re = /(\*\*([^*]+)\*\*)|(\*([^*\s][^*]*)\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\{\{(key|ui|show):([^}]+)\}\})/g;
  let at = 0;
  let m;
  const push = (n) => {
    const last = out[out.length - 1];
    if (n.t === 'text' && last?.t === 'text') last.v += n.v;
    else if (n.t !== 'text' || n.v) out.push(n);
  };
  while ((m = re.exec(s))) {
    push({ t: 'text', v: s.slice(at, m.index) });
    if (m[1]) push({ t: 'b', v: m[2] });
    else if (m[3]) push({ t: 'i', v: m[4] });
    else if (m[5]) push({ t: 'code', v: m[6] });
    else if (m[7]) push({ t: 'link', v: m[8], href: m[9] });
    else if (m[10]) {
      const kind = m[11], body = m[12].trim();
      if (kind === 'show') { const [target, label] = body.split('|'); push({ t: 'show', target: target.trim(), v: (label || 'Show me').trim() }); }
      else push({ t: kind, v: body });
    }
    at = re.lastIndex;
  }
  push({ t: 'text', v: s.slice(at) });
  return out;
}

/** The plain words of inline nodes (what search reads; a key cap's keys, a place's words). */
export function inlineText(nodes) {
  return (nodes || []).map((n) => (n.t === 'show' ? '' : n.v)).join('');
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** An article's body -> blocks. */
export function parseBlocks(body) {
  const lines = String(body ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  const para = [];
  const flush = () => { if (para.length) { blocks.push({ t: 'p', inl: inline(para.join(' ')) }); para.length = 0; } };
  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { flush(); i++; continue; }
    let m;
    if (t.startsWith('```')) {
      flush();
      const code = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++]);
      i++;
      blocks.push({ t: 'code', text: code.join('\n') });
      continue;
    }
    if ((m = /^(#{1,3})\s+(.*)$/.exec(t))) {
      flush();
      const level = m[1].length;
      blocks.push({ t: `h${level}`, text: m[2].trim(), id: slug(m[2]) });
      i++;
      continue;
    }
    if ((m = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(t))) { flush(); blocks.push({ t: 'img', alt: m[1], src: m[2] }); i++; continue; }
    if ((m = /^\{\{show:([^}]+)\}\}$/.exec(t))) {
      flush();
      const [target, label] = m[1].split('|');
      blocks.push({ t: 'show', target: target.trim(), label: (label || 'Show me').trim() });
      i++;
      continue;
    }
    if (/^[-*]\s+/.test(t) || /^\d+[.)]\s+/.test(t)) {
      flush();
      const ordered = /^\d/.test(t);
      const items = [];
      while (i < lines.length) {
        const x = lines[i].trim();
        const im = ordered ? /^\d+[.)]\s+(.*)$/.exec(x) : /^[-*]\s+(.*)$/.exec(x);
        if (im) { items.push(im[1]); i++; continue; }
        // a wrapped line of the item before it (indented, not a new block)
        if (x && /^\s{2,}/.test(lines[i]) && items.length) { items[items.length - 1] += ` ${x}`; i++; continue; }
        break;
      }
      blocks.push({ t: ordered ? 'ol' : 'ul', items: items.map(inline) });
      continue;
    }
    if (t.startsWith('>')) {
      flush();
      const q = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) q.push(lines[i++].trim().replace(/^>\s?/, ''));
      let text = q.join(' ');
      let kind = 'note';
      const km = /^\**(Tip|Warning|Note|Shop tip)\**\s*:\**\s*/i.exec(text);
      if (km) { kind = km[1].toLowerCase().replace(' ', '-'); text = text.slice(km[0].length); }
      blocks.push({ t: 'note', kind, inl: inline(text) });
      continue;
    }
    if (t.startsWith('|')) {
      flush();
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        i++;
        if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
        rows.push(cells.map(inline));
      }
      if (rows.length) blocks.push({ t: 'table', head: rows[0], rows: rows.slice(1) });
      continue;
    }
    para.push(t);
    i++;
  }
  flush();
  return blocks;
}

/** The plain text of blocks, by field (the search weighs headings above body text). */
export function blocksText(blocks) {
  const heads = [], body = [];
  for (const b of blocks || []) {
    if (/^h[1-3]$/.test(b.t)) heads.push(b.text);
    else if (b.t === 'p' || b.t === 'note') body.push(inlineText(b.inl));
    else if (b.t === 'ul' || b.t === 'ol') for (const it of b.items) body.push(inlineText(it));
    else if (b.t === 'table') for (const r of [b.head, ...b.rows]) body.push(r.map(inlineText).join(' · '));
    else if (b.t === 'code') body.push(b.text);
    else if (b.t === 'img') body.push(b.alt);
  }
  return { heads: heads.join('\n'), body: body.join('\n') };
}

/**
 * An article's text -> the knowledge base's record:
 * { id, title, program, area, kind, commands, keywords, related, aliases, order, summary, blocks, text: { heads, body } }.
 * fileId: the file's name without .md (the id when the front matter names none). Throws on what cannot be an article.
 */
export function parseArticle(text, { fileId = '', program = '' } = {}) {
  const { meta, body } = splitFront(text);
  let blocks = parseBlocks(body);
  let title = meta.title || '';
  // the first # heading is the title (taken out of the body)
  const h1 = blocks.findIndex((b) => b.t === 'h1');
  if (h1 === 0 || (h1 > 0 && !title)) { if (!title) title = blocks[h1].text; blocks = blocks.filter((_, k) => k !== h1); }
  const id = (meta.id || fileId || slug(title)).trim();
  if (!id) throw new Error('an article without an id or title');
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`article id "${id}": lower case letters, numbers and dashes`);
  if (!title) throw new Error(`article ${id}: no title`);
  const prog = meta.program || program || 'suite';
  if (!PROGRAMS.includes(prog)) throw new Error(`article ${id}: program "${prog}" is not one of ${PROGRAMS.join(', ')}`);
  const kind = meta.kind || 'guide';
  if (!KINDS.includes(kind)) throw new Error(`article ${id}: kind "${kind}" is not one of ${KINDS.join(', ')}`);
  const firstP = blocks.find((b) => b.t === 'p');
  const summary = meta.summary || (firstP ? inlineText(firstP.inl) : '');
  return {
    id, title, program: prog, area: meta.area || '', kind, commands: meta.commands || [], keywords: meta.keywords || [],
    related: meta.related || [], aliases: meta.aliases || [], order: meta.order ?? 100,
    summary: summary.length > 220 ? `${summary.slice(0, 217).replace(/\s+\S*$/, '')}…` : summary,
    blocks, text: blocksText(blocks),
  };
}

/** Links and show-me targets an article points at (the build checks they exist). */
export function referencesOf(article) {
  const help = new Set(article.related), cmds = new Set(article.commands), shows = new Set();
  const walk = (nodes) => {
    for (const n of nodes || []) {
      if (n.t === 'link' && n.href.startsWith('help:')) help.add(n.href.slice(5).split('#')[0]);
      if (n.t === 'link' && n.href.startsWith('cmd:')) cmds.add(n.href.slice(4));
      if (n.t === 'show') shows.add(n.target);
    }
  };
  for (const b of article.blocks) {
    if (b.inl) walk(b.inl);
    if (b.items) for (const it of b.items) walk(it);
    if (b.t === 'table') for (const r of [b.head, ...b.rows]) for (const c of r) walk(c);
    if (b.t === 'show') shows.add(b.target);
  }
  return { help: [...help], commands: [...cmds], shows: [...shows] };
}
