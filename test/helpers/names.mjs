// The words the name guard looks for (test/no-names.test.mjs), for any test that checks what a person reads: a person's
// name, e-mail or user folder, and other companies' product names. They are kept as short hashes, so the names themselves
// are not written in the repository; every word of a text is hashed and looked up, whole and split at capitals
// (fooBar -> foo, bar).
// Add a word: node -e "console.log(require('crypto').createHash('sha256').update('<lower-case word>').digest('hex').slice(0, 16))"
import crypto from 'node:crypto';

/** A person's name, e-mail or user folder. */
export const PERSONAL = new Set(['136c67657614311f', '251b91de0ed9af1a', 'b729a1b36757b1f0', '4a26cc3e6bc008c8']);
/** Other companies' products: never named. */
export const BRANDS = new Set([
  'f5d36c673cea1d80', '8ae56be495a96f1f', '3754796f9b15f688', 'bd4bdbe846085acf', '1ec201e53077ee19', '063de0773639dd9f',
  '78921cb5cc3ef08e', '65db8c764322e4f5', '3f4a09b92ccf3382', '2769cdab1cd69e1b', 'de6e48a12bf667e2', 'b52829d16074505e',
  '69a11ff2a38f377b', '5971b0dc06256600', '5f37acd72c2cc038', '9044b6bac0e6d022', '559054694ada46f5',
  '544582bc2aa10dec', '46b64f53eaf054af', '82ba7e1f6f4171d3', 'd9dda6b4cb6fe8c9', '285f4698cec5ddc0', 'fd54f15539f2004d',
  'b5608c8abb38bbf2', '4ffac0d0d5caef6e',
  // the shop's CAM / cutting-table software and machine makers (named only where a file format needs them: none does here)
  'acd498ec66301730', '7cfc51c8f4cbd7b2', '8c25011bde60ce32', '4e8ff5bd7ff87fe6',
]);
/** Companies named only in a file format's own words: a PDF font's registry and ordering, the glyph list, a model file's
 *  type ids (vendor.spec..., vendor.unit..., vendor.parameter...). */
export const FORMAT_VENDOR = new Set(['ee9021c84f33366b', '320d597682ed208c']);
export const FORMAT_VENDOR_OK = /registry|ordering|glyph|encoding|identity|cidsysteminfo|cmap|\bafm\b|[a-z]\.(spec|unit|parameter|symbol)\b/i;
/** Named only where the program reads or writes that program's files. */
export const FORMAT_BRANDS = new Set(['de4e9e60784006b2', '50f08e64c5a6192c']);
export const FORMAT_WORDS = new Set(['rvt', 'rfa', 'dwg', 'dxf', 'ifc']);

/** Company names a license or notice file may carry because the license asks for them (a copyright holder, a trademark
 *  notice, a glyph list's author), as hashes like the rest; anything else in a notice file that the guard knows breaks the rule.
 *  (Today: a glyph list's copyright line, and the trademark notice of a file reader's license.) */
export const ATTRIBUTION_OK = new Set(['ee9021c84f33366b', '320d597682ed208c', 'de4e9e60784006b2', '50f08e64c5a6192c', 'd3e2ee7f72007e57']);

const hashes = new Map();
export function hash(word) {
  let h = hashes.get(word);
  if (h === undefined) { h = crypto.createHash('sha256').update(word).digest('hex').slice(0, 16); hashes.set(word, h); }
  return h;
}

/** The words of a line, lower case: each whole word, and its parts split at capitals and digits (fooBar -> foo, bar). */
export function words(line) {
  const out = [];
  for (const tok of line.match(/[A-Za-z0-9]+/g) || []) {
    const low = tok.toLowerCase();
    out.push(low);
    if (tok !== low || /[0-9]/.test(tok)) {
      const parts = tok.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+/g);
      if (parts && parts.length > 1) for (const p of parts) out.push(p.toLowerCase());
    }
  }
  return out;
}
export const has = (set, ws) => ws.some((w) => set.has(hash(w)));

/** The product words (lower case) a line compares this program with: "X style", "X-like", "like X", "the way X does",
 *  "as in X", "as X does", "X's way". Such a line breaks the rule even when a file-type word is on it (a JSON text keeps a
 *  whole entry on one line, so a ".rvt" elsewhere in it used to excuse "X style"). `set`: the hashed words to look for. */
const FILE_TALK = new Set(['writes', 'write', 'wrote', 'saves', 'save', 'saved', 'exports', 'export', 'exported', 'stores',
  'keeps', 'names', 'file', 'files', ...FORMAT_WORDS]);
export function comparisonsIn(line, set = FORMAT_BRANDS) {
  const t = (String(line).match(/[A-Za-z0-9]+/g) || []).map((w) => w.toLowerCase());
  const out = [];
  t.forEach((w, i) => {
    if (!set.has(hash(w))) return;
    const [p2, p1, n1, n2] = [t[i - 2], t[i - 1], t[i + 1], t[i + 2]];
    const doesAfter = ['does', 'do', 'did'].includes(n1 === 's' ? n2 : n1);
    // "the way X writes it" / "the way X's IFC export names things" describe that program's files: allowed
    const fileTalk = t.slice(i + 1, i + 4).some((x) => FILE_TALK.has(x));
    if (n1 === 'style' || n1 === 'styled' || n1 === 'like' || p1 === 'like'
      || (p1 === 'way' && (p2 === 'the' || p2 === 'same') && !fileTalk) || (p2 === 'as' && p1 === 'in')
      || (p1 === 'as' && doesAfter) || (n1 === 's' && (n2 === 'way' || n2 === 'style'))) out.push(w);
  });
  return out;
}

/** The words of `text` that are a person's name or another company's product, as found (lower case); [] when none.
 *  For text a person reads (a label, a tip, a message), where no file format excuses a product's name. */
export function namesIn(text) {
  return words(String(text)).filter((w) => PERSONAL.has(hash(w)) || BRANDS.has(hash(w)) || FORMAT_VENDOR.has(hash(w)) || FORMAT_BRANDS.has(hash(w)));
}
