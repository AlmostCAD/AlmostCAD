// Scripts and add-ins (0.113.0 c115a): an add-in's command icon (an SVG drawing it hands over) rebuilt from a short list
// of shapes and drawing attributes - nothing that runs, loads or links (no script, event handler, href, url(), style,
// foreignObject, entity or comment survives). Pure: a small tag reader, no DOM. -> the clean SVG text, or null.

const TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'title']);
const ATTRS = new Set(['viewbox', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'points',
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'fill-rule', 'clip-rule', 'opacity',
  'fill-opacity', 'stroke-opacity', 'transform', 'xmlns']);
const MAX = 20000;

export function sanitizeSvg(text) {
  const src = String(text ?? '').trim();
  if (!src || src.length > MAX || /<!|<\?|&|\]\]>/.test(src)) return null;
  const out = [];
  const stack = [];
  const re = /<\s*(\/?)\s*([A-Za-z][\w:-]*)([^<>]*?)(\/?)\s*>|([^<]+)/g;
  let m, pos = 0, title = false;
  while ((m = re.exec(src))) {
    if (m.index !== pos) return null;
    pos = re.lastIndex;
    if (m[5] !== undefined) {
      // text: only a <title>'s words, or white space
      if (/\S/.test(m[5]) && !title) return null;
      if (title) out.push(m[5].replace(/[<>"]/g, ''));
      continue;
    }
    const [, close, rawTag, attrs, self] = m;
    const tag = rawTag.toLowerCase();
    if (!TAGS.has(tag)) return null;
    if (close) {
      if (stack.pop() !== tag) return null;
      if (tag === 'title') title = false;
      out.push(`</${tag}>`);
      continue;
    }
    if (!stack.length && tag !== 'svg') return null;
    const kept = [];
    const ar = /([A-Za-z][\w:-]*)\s*=\s*("([^"]*)"|'([^']*)')|(\S+)/g;
    let a;
    while ((a = ar.exec(attrs))) {
      if (a[5] !== undefined) return null;   // a bare word or a broken attribute
      const name = a[1].toLowerCase();
      const value = a[3] ?? a[4] ?? '';
      if (!ATTRS.has(name)) { if (name.startsWith('on') || name.includes('href') || name === 'style') return null; continue; }
      if (/url\s*\(|javascript:|expression\s*\(|[<>"]/i.test(value)) return null;
      if (name === 'xmlns' && value !== 'http://www.w3.org/2000/svg') return null;
      kept.push(`${name === 'viewbox' ? 'viewBox' : name}="${value}"`);
    }
    if (tag === 'svg' && !kept.some((k) => k.startsWith('viewBox='))) kept.push('viewBox="0 0 32 32"');
    if (tag === 'svg' && !kept.some((k) => k.startsWith('xmlns='))) kept.unshift('xmlns="http://www.w3.org/2000/svg"');
    out.push(`<${tag}${kept.length ? ` ${kept.join(' ')}` : ''}${self ? '/' : ''}>`);
    if (!self) { stack.push(tag); if (tag === 'title') title = true; }
  }
  if (pos !== src.length || stack.length) return null;
  const svg = out.join('');
  return svg.startsWith('<svg') ? svg : null;
}
