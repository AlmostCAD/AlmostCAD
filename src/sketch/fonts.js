// The fonts the sketch's Text draws with (0.113.0, c113s): the sans-serif font the program carries (its regular, bold,
// italic and bold italic files, served with AlmostPDF's pdf.js data), the single-stroke shop font, and the TrueType
// fonts installed on the PC (the list AlmostPDF reads, through the host). A font is read once and kept.
import { host } from '../io/host.js';
import { readFont } from '../jdtakeoff/engine/truetype.js';
import { STROKE_FONT } from './textshape.js';

/** The font the program carries: always there, also in the web version. */
export const BUILTIN_FONT = 'Liberation Sans';
const BUILTIN_FILES = { regular: 'LiberationSans-Regular.ttf', bold: 'LiberationSans-Bold.ttf', italic: 'LiberationSans-Italic.ttf', boldItalic: 'LiberationSans-BoldItalic.ttf' };
let fontBase = 'jdpdf/pdfjs/standard_fonts/';
/** Where the carried font's files are served (tests point it elsewhere). */
export function setFontBase(base) { fontBase = base.endsWith('/') ? base : `${base}/`; }

let installed = null;
const parsed = new Map();

/** The installed fonts, by family: Map(family -> [{ path, bold, italic, style }]) (empty in a web page). */
export async function installedFamilies() {
  if (installed) return installed;
  const out = new Map();
  try {
    for (const f of (await host.sketchFonts()) || []) {
      if (!f?.family || !f.path || !/\.ttf$/i.test(f.path)) continue; // TrueType outlines only
      if (!out.has(f.family)) out.set(f.family, []);
      out.get(f.family).push({ path: f.path, bold: !!f.bold, italic: !!f.italic, style: f.style || '' });
    }
  } catch { /* no list: the carried fonts only */ }
  installed = out;
  return out;
}

/** The Font list's choices: the carried font, the single-stroke font, then the installed families A to Z. */
export async function fontChoices() {
  const fams = await installedFamilies();
  const names = [...fams.keys()].filter((n) => n !== BUILTIN_FONT).sort((a, b) => a.localeCompare(b));
  return [BUILTIN_FONT, STROKE_FONT, ...names];
}

async function bytesOf(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`The font file could not be read (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

/**
 * The font for a text: { stroke: true } for the single-stroke font, else { ttf, italicMade } (italicMade: the family
 * has no italic of its own, so the letters are leaned; boldMissing: no bold file, the regular one is used).
 */
export async function fontFor(family, { bold = false, italic = false } = {}) {
  if (family === STROKE_FONT) return { stroke: true, italicMade: !!italic };
  if (!family || family === BUILTIN_FONT) {
    const key = bold && italic ? 'boldItalic' : bold ? 'bold' : italic ? 'italic' : 'regular';
    const id = `builtin:${key}`;
    if (!parsed.has(id)) {
      const ttf = readFont(await bytesOf(new URL(fontBase + BUILTIN_FILES[key], globalThis.location?.href || 'file:///').href));
      if (!ttf) throw new Error('The carried font could not be read');
      parsed.set(id, ttf);
    }
    return { ttf: parsed.get(id), italicMade: false };
  }
  const fams = await installedFamilies();
  const files = fams.get(family);
  if (!files?.length) throw new Error(`The font "${family}" is not installed on this PC: pick another font`);
  const pickFile = (b, i) => files.find((f) => f.bold === b && f.italic === i);
  let f = pickFile(!!bold, !!italic);
  let italicMade = false, boldMissing = false;
  if (!f && italic) { f = pickFile(!!bold, false); italicMade = !!f; }
  if (!f && bold) { f = pickFile(false, !!italic) || pickFile(false, false); boldMissing = !!f; italicMade = italic && !!f && !f.italic; }
  if (!f) f = pickFile(false, false) || files[0];
  if (!parsed.has(f.path)) {
    const ttf = readFont(await host.sketchFontRead(f.path));
    if (!ttf) throw new Error(`The font "${family}" could not be read: pick another font`);
    if (!ttf.hasGlyf) throw new Error(`The font "${family}" keeps its letters in a form AlmostCAD cannot read yet: pick another font`);
    parsed.set(f.path, ttf);
  }
  return { ttf: parsed.get(f.path), italicMade, boldMissing };
}
