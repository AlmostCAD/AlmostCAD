// (0.113.0 c114i) A STEP file's assembly tree: its products, which ones are made of which (with where each sits), and
// for every part a STEP file of its own (the part's entities only), so the geometry engine reads each part once and
// places it as often as the assembly uses it. Pure: Node-tested. The engine reads the parts (kernel/exchange.js).
//
//   readStepAssembly(text) -> null (no assembly: one part, or a structure this does not follow)
//                           | { scale (inches per file length unit), roots: [node], parts: Map(key -> { name, text }) }
//   node = { key, name, part: key | null (its own geometry), children: [{ node, T (4x4 column-major, file units) }] }

/** The DATA section of a STEP file as entities: Map(id -> { type, args (raw text), complex: [{type, args}] | null }). */
export function stepEntities(text) {
  const s = String(text);
  const start = s.search(/\bDATA\s*;/i);
  if (start < 0) throw new Error('Not a STEP file: it has no DATA section');
  const out = new Map();
  let i = s.indexOf(';', start) + 1;
  const n = s.length;
  while (i < n) {
    // the next "#id ="
    while (i < n && s[i] !== '#' && !/^ENDSEC/i.test(s.slice(i, i + 6))) i++;
    if (i >= n || s[i] !== '#') break;
    const m = /^#(\d+)\s*=\s*/.exec(s.slice(i, i + 40));
    if (!m) { i++; continue; }
    const id = Number(m[1]);
    let j = i + m[0].length;
    const bodyStart = j;
    let depth = 0, inStr = false;
    for (; j < n; j++) {
      const c = s[j];
      if (inStr) { if (c === "'") { if (s[j + 1] === "'") j++; else inStr = false; } continue; }
      if (c === "'") inStr = true;
      else if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (c === ';' && depth === 0) break;
    }
    const body = s.slice(bodyStart, j).trim();
    out.set(id, parseEntityBody(body));
    i = j + 1;
  }
  return out;
}

function parseEntityBody(body) {
  if (body.startsWith('(')) {
    // a complex entity: ( TYPE1(args) TYPE2(args) ... )
    const parts = [];
    let k = 1;
    const inner = body.slice(1, body.lastIndexOf(')'));
    k = 0;
    while (k < inner.length) {
      const m = /^\s*([A-Za-z_][\w]*)\s*\(/.exec(inner.slice(k));
      if (!m) break;
      const open = k + m[0].length - 1;
      const close = matchParen(inner, open);
      parts.push({ type: m[1].toUpperCase(), args: inner.slice(open + 1, close) });
      k = close + 1;
    }
    return { type: null, args: '', complex: parts };
  }
  const m = /^([A-Za-z_][\w]*)\s*\(/.exec(body);
  if (!m) return { type: null, args: '', complex: null };
  const open = m[0].length - 1;
  return { type: m[1].toUpperCase(), args: body.slice(open + 1, matchParen(body, open)), complex: null };
}

function matchParen(s, open) {
  let depth = 0, inStr = false;
  for (let j = open; j < s.length; j++) {
    const c = s[j];
    if (inStr) { if (c === "'") { if (s[j + 1] === "'") j++; else inStr = false; } continue; }
    if (c === "'") inStr = true;
    else if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return j; }
  }
  return s.length;
}

/** An argument list's text as values: '#12' -> {ref: 12}, strings, numbers, enums ('.T.'), lists, $ / * as null. */
export function parseArgs(args) {
  let k = 0;
  const s = args;
  const val = () => {
    while (/\s/.test(s[k])) k++;
    const c = s[k];
    if (c === '(') {
      k++;
      const list = [];
      for (;;) {
        while (/\s/.test(s[k])) k++;
        if (s[k] === ')') { k++; break; }
        list.push(val());
        while (/\s/.test(s[k])) k++;
        if (s[k] === ',') k++;
        else if (s[k] === ')') { k++; break; }
        else if (k >= s.length) break;
      }
      return list;
    }
    if (c === "'") {
      let out = '';
      k++;
      while (k < s.length) {
        if (s[k] === "'") { if (s[k + 1] === "'") { out += "'"; k += 2; continue; } k++; break; }
        out += s[k++];
      }
      return decodeStepString(out);
    }
    if (c === '#') { const m = /^#(\d+)/.exec(s.slice(k)); k += m[0].length; return { ref: Number(m[1]) }; }
    if (c === '$' || c === '*') { k++; return null; }
    if (c === '.') { const m = /^\.([A-Za-z_0-9]*)\./.exec(s.slice(k)); k += m ? m[0].length : 1; return { enum: m ? m[1] : '' }; }
    const tm = /^([A-Za-z_][\w]*)\s*\(/.exec(s.slice(k));
    if (tm) { k += tm[0].length - 1; const inner = val(); return { typed: tm[1].toUpperCase(), value: inner }; }
    const nm = /^[-+0-9.eE]+/.exec(s.slice(k));
    if (nm) { k += nm[0].length; return Number(nm[0]); }
    k++;
    return null;
  };
  const out = [];
  for (;;) {
    while (/\s/.test(s[k])) k++;
    if (k >= s.length) break;
    out.push(val());
    while (/\s/.test(s[k])) k++;
    if (s[k] === ',') k++;
    else break;
  }
  return out;
}

/** STEP's \X2\...\X0\ (UTF-16 hex) and \X\hh (one byte) escapes in a string. */
export function decodeStepString(s) {
  return String(s)
    .replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_, hex) => { let o = ''; for (let i = 0; i + 4 <= hex.length; i += 4) o += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16)); return o; })
    .replace(/\\X\\([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\S\\(.)/g, (_, c) => String.fromCharCode(c.charCodeAt(0) + 128));
}

const refsIn = (v, out = []) => {
  if (Array.isArray(v)) v.forEach((x) => refsIn(x, out));
  else if (v && typeof v === 'object') { if (v.ref) out.push(v.ref); else if (v.typed) refsIn(v.value, out); }
  return out;
};
/** Every #id an entity's arguments name. */
const refsOfEntity = (e) => {
  const out = [];
  if (e.complex) for (const p of e.complex) refsIn(parseArgs(p.args), out);
  else refsIn(parseArgs(e.args), out);
  return out;
};

const GEOMETRY = /^(MANIFOLD_SOLID_BREP|BREP_WITH_VOIDS|FACETED_BREP|SHELL_BASED_SURFACE_MODEL|GEOMETRIC_CURVE_SET|GEOMETRIC_SET|MAPPED_ITEM)$/;

/** Inches per one length unit of the file (its first length unit; millimeters when it names none). */
export function stepLengthScale(ents) {
  for (const e of ents.values()) {
    if (!e.complex) continue;
    const types = e.complex.map((p) => p.type);
    if (!types.includes('LENGTH_UNIT')) continue;
    const si = e.complex.find((p) => p.type === 'SI_UNIT');
    if (si) {
      const [prefix, name] = parseArgs(si.args);
      if (name?.enum !== 'METRE') continue;
      const pre = { MILLI: 1e-3, CENTI: 1e-2, DECI: 1e-1, KILO: 1e3, MICRO: 1e-6 }[prefix?.enum] ?? 1;
      return pre / 0.0254;
    }
    const cb = e.complex.find((p) => p.type === 'CONVERSION_BASED_UNIT');
    if (cb) {
      const [word] = parseArgs(cb.args);
      const w = String(word || '').toUpperCase();
      if (/INCH/.test(w)) return 1;
      if (/FOOT|FEET/.test(w)) return 12;
      if (/YARD/.test(w)) return 36;
      if (/MILE/.test(w)) return 63360;
    }
  }
  return 1 / 25.4;
}

// ------------------------------------------------------------------ placements
function axisMatrix(ents, id) {
  const e = ents.get(id);
  if (!e || e.type !== 'AXIS2_PLACEMENT_3D') return null;
  const [, loc, axis, ref] = parseArgs(e.args);
  const pt = (r) => { const x = ents.get(r?.ref); if (!x) return null; const a = parseArgs(x.args)[1]; return Array.isArray(a) ? a.map(Number) : null; };
  const o = pt(loc) || [0, 0, 0];
  let z = axis ? pt(axis) : null;
  let x = ref ? pt(ref) : null;
  z = norm(z || [0, 0, 1]);
  x = x ? norm(sub(x, mul(z, dot(x, z)))) : null;
  if (!x || !Number.isFinite(x[0])) x = norm(Math.abs(z[0]) < 0.9 ? cross([0, 1, 0], z) : cross([0, 0, 1], z));
  const y = cross(z, x);
  return [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1];
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function mulMat4(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
export function invRigid(m) {
  // R^T and -R^T t
  const o = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
  const t = [m[12], m[13], m[14]];
  o[12] = -(o[0] * t[0] + o[4] * t[1] + o[8] * t[2]);
  o[13] = -(o[1] * t[0] + o[5] * t[1] + o[9] * t[2]);
  o[14] = -(o[2] * t[0] + o[6] * t[1] + o[10] * t[2]);
  return o;
}
export const IDENT4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// ------------------------------------------------------------------ the tree
export function readStepAssembly(text) {
  const ents = stepEntities(text);
  const by = (type) => [...ents].filter(([, e]) => e.type === type);
  const args = new Map();
  const A = (id) => { if (!args.has(id)) { const e = ents.get(id); args.set(id, e && !e.complex ? parseArgs(e.args) : []); } return args.get(id); };
  const nauos = by('NEXT_ASSEMBLY_USAGE_OCCURRENCE');
  if (!nauos.length) return null;
  // product definitions -> their product's name
  const pdName = new Map();
  for (const [id, e] of ents) {
    if (e.type !== 'PRODUCT_DEFINITION' && e.type !== 'PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS') continue;
    const pdf = A(id)[2]?.ref;
    const prod = pdf ? A(pdf)[2]?.ref : null;
    const pa = prod ? A(prod) : [];
    pdName.set(id, String(pa[1] || pa[0] || `Part ${id}`).trim() || `Part ${id}`);
  }
  // product definition (or a NAUO) -> its shape: PRODUCT_DEFINITION_SHAPE -> SHAPE_DEFINITION_REPRESENTATION
  const pdsOf = new Map(); // definition id -> pds id
  for (const [id] of by('PRODUCT_DEFINITION_SHAPE')) { const d = A(id)[2]?.ref; if (d) pdsOf.set(d, id); }
  const repOfPds = new Map();
  for (const [id] of by('SHAPE_DEFINITION_REPRESENTATION')) { const [pds, rep] = A(id); if (pds?.ref && rep?.ref) repOfPds.set(pds.ref, { sdr: id, rep: rep.ref }); }
  const repOf = (pd) => repOfPds.get(pdsOf.get(pd))?.rep || null;
  const sdrOf = (pd) => repOfPds.get(pdsOf.get(pd))?.sdr || null;
  // plain shape representation relationships (a part's shape and its solid's), and the placed ones (RRWT)
  const plainSrr = [];
  const placed = new Map(); // NAUO pds -> { r1, r2, idt, cdsr }
  for (const [id, e] of ents) {
    if (e.type === 'SHAPE_REPRESENTATION_RELATIONSHIP' || e.type === 'REPRESENTATION_RELATIONSHIP') {
      const [, , r1, r2] = A(id);
      if (r1?.ref && r2?.ref) plainSrr.push({ id, r1: r1.ref, r2: r2.ref });
    } else if (e.complex && e.complex.some((p) => p.type === 'REPRESENTATION_RELATIONSHIP') && !e.complex.some((p) => p.type === 'REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION')) {
      const rr = parseArgs(e.complex.find((p) => p.type === 'REPRESENTATION_RELATIONSHIP').args);
      if (rr[2]?.ref && rr[3]?.ref) plainSrr.push({ id, r1: rr[2].ref, r2: rr[3].ref });
    }
  }
  for (const [id] of by('CONTEXT_DEPENDENT_SHAPE_REPRESENTATION')) {
    const [rel, pds] = A(id);
    const re = ents.get(rel?.ref);
    if (!re?.complex) continue;
    const rr = re.complex.find((p) => p.type === 'REPRESENTATION_RELATIONSHIP');
    const tw = re.complex.find((p) => p.type === 'REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION');
    if (!rr || !tw) continue;
    const ra = parseArgs(rr.args), ta = parseArgs(tw.args);
    const nauoId = pds?.ref ? A(pds.ref)[2]?.ref : null;
    if (nauoId) placed.set(nauoId, { r1: ra[2]?.ref, r2: ra[3]?.ref, idt: ta[0]?.ref, cdsr: id, rel: rel.ref });
  }
  // the reps related to a rep through plain relationships (a part's SHAPE_REPRESENTATION and its ADVANCED_BREP one)
  const related = (rep) => {
    const seen = new Set([rep]);
    const stack = [rep];
    while (stack.length) {
      const r = stack.pop();
      for (const x of plainSrr) for (const [a, b] of [[x.r1, x.r2], [x.r2, x.r1]]) if (a === r && !seen.has(b)) { seen.add(b); stack.push(b); }
    }
    return seen;
  };
  const hasGeometry = (rep) => {
    for (const r of related(rep)) {
      const items = A(r)[1];
      if (Array.isArray(items) && items.some((it) => GEOMETRY.test(ents.get(it?.ref)?.type || ''))) return true;
    }
    return false;
  };
  // the tree
  const childrenOf = new Map();
  const isChild = new Set();
  for (const [id] of nauos) {
    const a = A(id);
    const parent = a[3]?.ref, child = a[4]?.ref;
    if (!parent || !child || !pdName.has(parent) || !pdName.has(child)) return null;
    let T = IDENT4;
    const p = placed.get(id);
    if (p?.idt) {
      const ia = A(p.idt);
      const m1 = axisMatrix(ents, ia[2]?.ref), m2 = axisMatrix(ents, ia[3]?.ref);
      if (!m1 || !m2) return null;
      // rep_1 is the child's (placed into rep_2, the parent's): the child's frame m1 goes onto m2. A file that names
      // them the other way round is read the other way round
      const childReps = repOf(child) ? related(repOf(child)) : new Set();
      const swap = !childReps.has(p.r1) && childReps.has(p.r2);
      T = swap ? mulMat4(m1, invRigid(m2)) : mulMat4(m2, invRigid(m1));
    }
    if (!childrenOf.has(parent)) childrenOf.set(parent, []);
    childrenOf.get(parent).push({ child, T, name: String(a[1] || '').trim() });
    isChild.add(child);
  }
  const roots = [...new Set(nauos.map(([id]) => A(id)[3]?.ref))].filter((pd) => !isChild.has(pd));
  if (!roots.length) return null;
  // the parts: their entities only, as a STEP file each (the original header; the ids kept)
  const head = /^[\s\S]*?\bDATA\s*;/i.exec(text)?.[0] || 'ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;';
  const closure = (startIds) => {
    const seen = new Set();
    const stack = [...startIds];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id) || !ents.has(id)) continue;
      seen.add(id);
      for (const r of refsOfEntity(ents.get(id))) if (!seen.has(r)) stack.push(r);
    }
    return [...seen].sort((a, b) => a - b);
  };
  const raw = new Map();
  const rawText = (id) => {
    if (raw.has(id)) return raw.get(id);
    const e = ents.get(id);
    const body = e.complex ? `(${e.complex.map((p) => `${p.type}(${p.args})`).join('')})` : `${e.type}(${e.args})`;
    const t = `#${id}=${body};`;
    raw.set(id, t);
    return t;
  };
  const parts = new Map();
  const partFor = (pd) => {
    if (parts.has(pd)) return pd;
    const rep = repOf(pd), sdr = sdrOf(pd);
    if (!rep || !sdr || !hasGeometry(rep)) return null;
    const reps = related(rep);
    const starts = [sdr, ...plainSrr.filter((x) => reps.has(x.r1) || reps.has(x.r2)).map((x) => x.id)];
    // styled items (colours) that point into the part come along when they name only its entities
    const ids = closure(starts);
    parts.set(pd, { name: pdName.get(pd), text: `${head}\n${ids.map(rawText).join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n` });
    return pd;
  };
  const build = (pd, depth) => {
    if (depth > 64) throw new Error('The STEP file\'s assembly goes round in a loop');
    const kids = childrenOf.get(pd) || [];
    return { key: pd, name: pdName.get(pd), part: partFor(pd), children: kids.map((k) => ({ node: build(k.child, depth + 1), T: k.T, name: k.name })) };
  };
  const tree = roots.map((r) => build(r, 0));
  if (!parts.size) return null;
  return { scale: stepLengthScale(ents), roots: tree, parts };
}

/** How many parts, placed parts and components a tree makes (Insert's message, the AI's answer). */
export function assemblyCounts(tree) {
  let instances = 0, comps = 0;
  const walk = (n) => { comps++; if (n.part) instances++; for (const c of n.children) walk(c.node); };
  for (const r of tree.roots) walk(r);
  return { parts: tree.parts.size, instances, components: comps };
}
