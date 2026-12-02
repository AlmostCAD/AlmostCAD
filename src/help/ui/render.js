// An article's blocks and inline marks (src/help/markdown.js) drawn with the kit (0.34.0). Links call back into the
// page: help:<id> another article, cmd:<id> a command's page, https: a web page, {{show:..}} the real button.
import { h, ico } from '@jdpdf/ui/dom.js';

/** "Ctrl+Shift+S" -> key caps; "Ctrl+K, then S" keeps its words. */
export function keyCaps(text) {
  const parts = String(text || '').split(/(\s*,\s*|\s+then\s+|\s+or\s+)/);
  return h('span.hp-keys', parts.map((p, i) => {
    if (i % 2) return h('span.hp-keysep', p.trim() ? ` ${p.trim()} ` : ', ');
    return p.split('+').filter(Boolean).map((k, j) => [j ? h('span.hp-plus', '+') : null, h('kbd.hp-kbd', k.trim())]);
  }));
}

/** {{ui:DESIGN › SOLID › CREATE}} -> the place, its steps apart. */
export function uiPath(text) {
  const steps = String(text || '').split(/\s*(?:›|>)\s*/).filter(Boolean);
  return h('span.hp-ui', steps.map((s, i) => [i ? h('span.hp-uisep', '›') : null, h('span', s)]));
}

export function inlineNodes(nodes, ctx) {
  return (nodes || []).map((n) => {
    switch (n.t) {
      case 'text': return n.v;
      case 'b': return h('strong', n.v);
      case 'i': return h('em', n.v);
      case 'code': return h('code.hp-code', n.v);
      case 'key': return keyCaps(n.v);
      case 'ui': return uiPath(n.v);
      case 'show': return showButton(n.target, n.v, ctx, true);
      case 'link': return link(n, ctx);
      default: return n.v || '';
    }
  });
}

function link(n, ctx) {
  const href = String(n.href || '');
  const a = h('a.hp-link', { href: '#' }, n.v);
  if (/^help:/.test(href)) {
    const id = href.slice(5);
    a.dataset.help = id;
    a.addEventListener('click', (e) => { e.preventDefault(); ctx.openDoc(id); });
  } else if (/^cmd:/.test(href)) {
    const id = href.slice(4);
    a.addEventListener('click', (e) => { e.preventDefault(); ctx.openCommand(id); });
  } else if (/^https?:/.test(href)) {
    a.href = href;
    a.classList.add('ext');
    a.addEventListener('click', (e) => { e.preventDefault(); ctx.openLink(href); });
  } else {
    a.removeAttribute('href');
  }
  return a;
}

export function showButton(target, label, ctx, small = false) {
  const b = h(`button.jp-btn${small ? '.small' : ''}.hp-show`, { title: 'Light up the real button in the program' }, ico('hp-show'), label || 'Show me');
  b.addEventListener('click', () => ctx.showMe(target));
  return b;
}

const NOTE = { tip: 'Tip', warning: 'Warning', note: 'Note', 'shop-tip': 'Shop tip' };

/** Blocks -> elements. ctx: { openDoc, openCommand, openLink, showMe, image(src) } */
export function renderBlocks(blocks, ctx) {
  const out = [];
  for (const b of blocks || []) {
    switch (b.t) {
      case 'h1': case 'h2': out.push(h('h2.hp-h2', { id: `s-${b.id}` }, b.text)); break;
      case 'h3': out.push(h('h3.hp-h3', { id: `s-${b.id}` }, b.text)); break;
      case 'p': out.push(h('p', inlineNodes(b.inl, ctx))); break;
      case 'ul': out.push(h('ul', b.items.map((it) => h('li', inlineNodes(it, ctx))))); break;
      case 'ol': out.push(h('ol', b.items.map((it) => h('li', inlineNodes(it, ctx))))); break;
      case 'note': out.push(h(`div.hp-note.${b.kind}`, h('b.hp-note-k', NOTE[b.kind] || 'Note'), h('span', inlineNodes(b.inl, ctx)))); break;
      case 'code': out.push(h('pre.hp-pre', b.text)); break;
      case 'img': out.push(h('img.hp-img', { src: ctx.image ? ctx.image(b.src) : b.src, alt: b.alt || '' })); break;
      case 'show': out.push(h('div.hp-showrow', showButton(b.target, b.label, ctx))); break;
      case 'table':
        out.push(h('div.hp-tablewrap', h('table.hp-table',
          h('thead', h('tr', b.head.map((c) => h('th', inlineNodes(c, ctx))))),
          h('tbody', b.rows.map((r) => h('tr', r.map((c) => h('td', inlineNodes(c, ctx)))))))));
        break;
      default: break;
    }
  }
  return out;
}
