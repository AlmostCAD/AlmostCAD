// textexpr.js - text parameters (0.113.0, configurations): a parameter whose value is words, not a number - a part
// number's piece, a finish, a size written out ("24x12"). Pure and dependency-free.
//
// A text expression is one of:
//   quoted text          'Galvanized'   "24x12 duct"          (a quote inside is written twice: 'O''Brien')
//   joined pieces        'SR-' + W + 'x' + H                    (quoted text and parameter names, joined by +)
//   plain words          Galvanized                              (anything that is not the two above is taken as typed)
// A number parameter in a joined piece gives its value as a plain number (a length in inches, an angle in degrees):
// W = 24 in gives "24". A number expression can never use a text parameter (it says so).

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The pieces of a joined text expression, or null when it is not one: [{text} | {name}]. */
export function textPieces(src) {
  const s = String(src ?? '').trim();
  if (!s) return [];
  const out = [];
  let i = 0;
  const skip = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  while (i < s.length) {
    skip();
    const c = s[i];
    if (c === "'" || c === '"') {
      let j = i + 1, t = '';
      for (;;) {
        if (j >= s.length) return null;                       // an open quote: plain words
        if (s[j] === c) { if (s[j + 1] === c) { t += c; j += 2; continue; } break; }
        t += s[j++];
      }
      out.push({ text: t });
      i = j + 1;
    } else {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
      if (!m) return null;
      out.push({ name: m[0] });
      i += m[0].length;
    }
    skip();
    if (i >= s.length) break;
    if (s[i] !== '+') return null;
    i++;
    skip();
    if (i >= s.length) return null;                          // a trailing +
  }
  return out;
}

/** Parameter names a text expression uses (none for plain words). */
export function textReferences(src) {
  const p = textPieces(src);
  return p ? [...new Set(p.filter((x) => x.name).map((x) => x.name))] : [];
}

const plainNumber = (v) => String(Math.round(v * 1e4) / 1e4);

/**
 * The value of a text expression. lookup(name) -> {text} for a text parameter, {value} for a number one, or undefined
 * for no such parameter (it may also throw: "W has an error"). Joined pieces naming only parameters that exist are
 * joined; anything else is the expression as typed (one quoted text loses its quotes).
 */
export function evalText(src, lookup = () => undefined) {
  const s = String(src ?? '').trim();
  const pieces = textPieces(s);
  // one bare word that names no parameter is plain words ("Galvanized"); a name that is a parameter is its value
  if (pieces && pieces.length === 1 && pieces[0].name && lookup(pieces[0].name) === undefined) return s;
  if (pieces) {
    return pieces.map((p) => {
      if (p.text !== undefined) return p.text;
      const v = lookup(p.name);
      if (v === undefined) throw new Error(`"${p.name}" is not a parameter (put words in quotes: 'SR-' + W)`);
      if (v.text !== undefined) return v.text;
      if (!Number.isFinite(v.value)) throw new Error(`"${p.name}" has no value`);
      return plainNumber(v.value);
    }).join('');
  }
  return s;
}

/** A value typed as plain words written as a quoted text expression ('...' with inside quotes doubled). */
export function quoteText(t) { return `'${String(t ?? '').replace(/'/g, "''")}'`; }

/** Whether a string could be a parameter name inside a text expression. */
export const isTextName = (n) => IDENT.test(String(n || ''));

/** Rename a parameter inside a text expression (only its name pieces; quoted words and plain words stay as typed). */
export function renameInText(src, oldName, newName) {
  const p = textPieces(src);
  if (!p || !p.some((x) => x.name === oldName)) return String(src ?? '');
  if (p.length === 1) return newName;
  return p.map((x) => (x.text !== undefined ? quoteText(x.text) : x.name === oldName ? newName : x.name)).join(' + ');
}
