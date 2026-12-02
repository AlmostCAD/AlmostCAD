// Scripts and add-ins (0.113.0 c115a): almost.d.ts read back as a list of the API's calls and its types - for the Help
// pages (tools/almost-api-help.mjs) and for the test that checks the file and the API agree. Pure; it reads only the
// plain shape almost.d.ts is written in (a JSDoc comment, then one declaration; namespaces one level deep).

/** -> { members: [{ path, kind: 'function' | 'const', name, ns, signature, doc }], types: [{ name, text, doc }], intro } */
export function parseDts(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const members = [];
  const types = [];
  const intro = [];
  let doc = [];
  let inDoc = false;
  const ns = [];          // namespace names open
  let depth = 0;          // brace depth inside "declare namespace almost"
  let inAlmost = false;
  let typeBuf = null;     // { name, lines, depth, doc }
  let started = false;
  const takeDoc = () => { const d = doc.join(' ').replace(/\s+/g, ' ').trim(); doc = []; return d; };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!started && t.startsWith('//')) { intro.push(t.replace(/^\/\/\s?/, '')); continue; }
    if (t) started = true;
    if (typeBuf) {
      typeBuf.lines.push(raw);
      typeBuf.depth += (raw.match(/\{/g) || []).length - (raw.match(/\}/g) || []).length;
      if (typeBuf.depth <= 0 && (/;\s*$/.test(t) || /^\}/.test(t))) { types.push({ name: typeBuf.name, text: typeBuf.lines.join('\n'), doc: typeBuf.doc }); typeBuf = null; }
      continue;
    }
    if (inDoc) {
      const end = t.includes('*/');
      doc.push(t.replace(/\*\/.*$/, '').replace(/^\*\s?/, ''));
      if (end) inDoc = false;
      continue;
    }
    if (t.startsWith('/**')) {
      doc = [];
      const one = t.replace(/^\/\*\*\s?/, '');
      if (one.includes('*/')) doc.push(one.replace(/\s*\*\/.*$/, ''));
      else { doc.push(one); inDoc = true; }
      continue;
    }
    if (!inAlmost) {
      const ty = /^(?:type|interface)\s+([A-Za-z]\w*)/.exec(t);
      if (ty) {
        typeBuf = { name: ty[1], lines: [raw], depth: (raw.match(/\{/g) || []).length - (raw.match(/\}/g) || []).length, doc: takeDoc() };
        if (typeBuf.depth <= 0 && /;\s*$/.test(t)) { types.push({ name: typeBuf.name, text: raw, doc: typeBuf.doc }); typeBuf = null; }
        continue;
      }
      if (/^declare namespace almost\s*\{/.test(t)) { inAlmost = true; depth = 1; doc = []; }
      continue;
    }
    const n = /^namespace\s+([A-Za-z]\w*)\s*\{/.exec(t);
    if (n) { ns.push(n[1]); depth++; doc = []; continue; }
    if (/^\}/.test(t)) {
      depth--;
      if (depth === 0) { inAlmost = false; continue; }
      ns.pop();
      continue;
    }
    const f = /^function\s+([A-Za-z]\w*)/.exec(t);
    const c = /^const\s+([A-Za-z]\w*)\s*:/.exec(t);
    if (f || c) {
      let sig = t;
      // a declaration over several lines ends at its ";"
      while (!/;\s*$/.test(sig) && i + 1 < lines.length) sig += ` ${lines[++i].trim()}`;
      const name = (f || c)[1];
      members.push({ path: [...ns, name].join('.'), kind: f ? 'function' : 'const', name, ns: ns.join('.'), signature: sig.replace(/\s+/g, ' '), doc: takeDoc() });
      continue;
    }
    if (t && !t.startsWith('//')) doc = [];
  }
  return { members, types, intro: intro.join(' ').trim() };
}
