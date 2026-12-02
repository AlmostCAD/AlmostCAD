// McMaster-Carr parts (0.10): what JDCAD knows about a part from its number, its file name and its description — never
// from McMaster-Carr's web site. Their terms of use forbid other programs from showing their pages inside themselves
// or fetching from the site, so JDCAD only opens a part's page in the user's own web browser and reads the 3-D STEP
// file he downloaded there (Insert McMaster-Carr Part, src/commands/mcmaster.js).
//
//   parsePartNumber(text) -> '91251A540' | null        mcmasterUrl(pn) -> 'https://www.mcmaster.com/91251A540/'
//   fromFileName(name) -> {pn, desc}                   the number and the words McMaster-Carr puts in its file names
//   mcmMaterial(desc) -> {label, dwg, density, color} | null       the material the description names (BOM weight, colour)
//   mcmName(pn, desc) -> '91251A540 Socket Head Screw'  (the body)   mcmDesc(pn, desc) -> 'SOCKET HEAD SCREW, MCMASTER-CARR 91251A540'
//   measuredSize(info) -> '1/4" dia × 1-1/8" long'      (from the part's own geometry)
//   stepTextOf(name, bytes) -> {text, inner}            a downloaded .step / .stp, or the STEP inside a .zip
import { fracName } from './catalog.js';
import { zipEntries } from '../io/zip.js';

export const MCMASTER = 'McMaster-Carr';
export const MCMASTER_PART = 'McMaster-Carr Part';
const SITE = 'https://www.mcmaster.com/';

// a McMaster-Carr number: digits, one or two letters, digits (91251A540, 6655K14, 47065T101, 1346K17)
const PN_CORE = '\\d{3,6}[A-Za-z]{1,2}\\d{1,5}';
const PN_ANY = new RegExp(`(?<![A-Za-z0-9])(${PN_CORE})(?![A-Za-z0-9])`);
const PN_ONLY = new RegExp(`^${PN_CORE}$`);

/** The McMaster-Carr number in what was typed or pasted (a number, a page address, a file name), upper case; or null. */
export function parsePartNumber(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  if (PN_ONLY.test(s)) return s.toUpperCase();
  const m = PN_ANY.exec(s);
  return m ? m[1].toUpperCase() : null;
}

/** The part's page on McMaster-Carr (their home page without a number); opened in the user's own browser only. */
export function mcmasterUrl(pn) {
  const n = parsePartNumber(pn);
  return n ? `${SITE}${encodeURIComponent(n)}/` : SITE;
}

/**
 * The number and the description in a downloaded file's name: McMaster-Carr names its CAD files
 * "<number>_<description>.STEP"; a browser adds " (1)" to a second copy. {pn: null} when the name carries no number.
 */
export function fromFileName(name) {
  let base = String(name ?? '').split(/[\\/]/).pop();
  base = base.replace(/\.(step|stp|zip)$/i, '').replace(/\s*\(\d+\)$/, '').trim();
  const pn = parsePartNumber(base);
  let desc = base;
  if (pn) {
    const i = base.toUpperCase().indexOf(pn);
    desc = (base.slice(0, i) + ' ' + base.slice(i + pn.length));
  }
  desc = desc.replace(/_/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–,.]+|[\s\-–,.]+$/g, '');
  return { pn, desc };
}

/** Body name: "91251A540 Socket Head Screw" (the description alone without a number, the number alone without words). */
export const mcmName = (pn, desc) => [pn || '', String(desc || '').trim()].filter(Boolean).join(' ') || MCMASTER_PART;

/** What a drawing's parts list says (in its capitals, like the library parts): "SOCKET HEAD SCREW, MCMASTER-CARR 91251A540". */
export function mcmDesc(pn, desc) {
  const d = String(desc || '').trim().toUpperCase();
  if (!pn) return d || 'PURCHASED PART';
  return `${d ? `${d}, ` : ''}${MCMASTER.toUpperCase()} ${pn}`;
}

// ------------------------------------------------------------------ materials named in a description
// Densities in lb/in³ (the metals as in the parts tables); display colours as the library parts draw their finishes.
const STEEL = 0.2836;
const COL = {
  black: 0x3b3f44, zinc: 0xc6ccd2, yellow: 0xcdb977, stainless: 0xb3bac1, steel: 0xa9b0b7, aluminum: 0xd3d7db,
  brass: 0xc9a94a, bronze: 0xb08d57, copper: 0xb87333, titanium: 0x9ea3a8, iron: 0x56616c, plastic: 0xdcd8cc, dark: 0x2e3134,
};
const PLASTICS = [
  { re: /\bnylon\b/, label: 'Nylon', density: 0.0412 },
  { re: /\b(acetal|delrin)\b/, label: 'Acetal', density: 0.0513 },
  { re: /\b(ptfe|teflon)\b/, label: 'PTFE', density: 0.0784 },
  { re: /\bpolycarbonate\b/, label: 'Polycarbonate', density: 0.0433 },
  { re: /\bpvc\b/, label: 'PVC', density: 0.0505 },
  { re: /\b(uhmw|polyethylene)\b/, label: 'Polyethylene', density: 0.0339 },
  { re: /\bpolypropylene\b/, label: 'Polypropylene', density: 0.0325 },
  { re: /\babs\b/, label: 'ABS', density: 0.0376 },
  { re: /\b(neoprene|epdm|buna-n|nitrile|silicone|rubber)\b/, label: 'Rubber', density: 0.045, dark: true },
];

/** The material a McMaster-Carr description names ("Black-Oxide Alloy Steel Socket Head Screw"), or null. */
export function mcmMaterial(desc) {
  const t = String(desc || '').toLowerCase();
  if (!t) return null;
  const black = /\bblack\b/.test(t);
  const m = (label, dwg, density, color) => ({ label, dwg, density, color });
  if (/stainless/.test(t)) {
    if (/\b316\b/.test(t)) return m('316 stainless steel', '316 STAINLESS', 0.289, black ? COL.black : COL.stainless);
    if (/\b18-8\b/.test(t)) return m('18-8 stainless steel', '18-8 STAINLESS', 0.289, black ? COL.black : COL.stainless);
    if (/\b410\b/.test(t)) return m('410 stainless steel', '410 STAINLESS', 0.28, COL.stainless);
    return m('Stainless steel', 'STAINLESS', 0.289, black ? COL.black : COL.stainless);
  }
  if (/\btitanium\b/.test(t)) return m('Titanium', 'TITANIUM', 0.163, COL.titanium);
  if (/\baluminum\b/.test(t)) return m('Aluminum', 'ALUMINUM', 0.0975, black ? COL.black : COL.aluminum);
  if (/\bbrass\b/.test(t)) return m('Brass', 'BRASS', 0.307, COL.brass);
  if (/\bbronze\b/.test(t)) return m('Bronze', 'BRONZE', 0.318, COL.bronze);
  if (/\bcopper\b/.test(t)) return m('Copper', 'COPPER', 0.323, COL.copper);
  if (/\bcast iron\b/.test(t)) return m('Cast iron', 'CAST IRON', 0.26, COL.iron);
  if (/\bsteel\b/.test(t)) {
    const grade = /\bgrade 8\b/.test(t) ? 'Grade 8 steel' : /\bgrade 5\b/.test(t) ? 'Grade 5 steel' : /\balloy steel\b/.test(t) ? 'Alloy steel' : 'Steel';
    if (/black[- ]oxide/.test(t)) return m(`${grade}, black oxide`, grade.toUpperCase(), STEEL, COL.black);
    if (/(yellow|zinc yellow)/.test(t) && /zinc|chromate/.test(t)) return m(`${grade}, yellow zinc`, grade.toUpperCase(), STEEL, COL.yellow);
    if (/zinc|galvanized/.test(t)) return m(`${grade}, zinc plated`, grade.toUpperCase(), STEEL, COL.zinc);
    return m(grade, grade.toUpperCase(), STEEL, black ? COL.black : COL.steel);
  }
  for (const p of PLASTICS) if (p.re.test(t)) return m(p.label, p.label.toUpperCase(), p.density, p.dark || black ? COL.dark : COL.plastic);
  return null;
}

/** A display colour for a description (the material's, else a plain steel grey). */
export const mcmPartColor = (desc) => mcmMaterial(desc)?.color ?? COL.steel;

// ------------------------------------------------------------------ measured size
/** Inch text of a measured size: a fraction when it is one (to 1/64), else three places (".190"). */
export function sizeText(v) {
  const f = Math.round(v * 64) / 64;
  if (f > 0 && Math.abs(v - f) <= 0.0015) return `${fracName(f)}"`;
  return `${(+v).toFixed(3).replace(/^0\./, '.')}"`;
}

/**
 * The part's size in shop words from its geometry (inspectMcm / meta.part): a screw by its shank and its length under
 * the head; a pin, a washer or a nut by its diameter (across the flats when it has them, as a hex nut's wrench size)
 * and its length or thickness; a block W × D × H.
 */
export function measuredSize(info) {
  if (!info) return '';
  if (info.kind === 'axial' && info.dia > 0 && info.length > 0) {
    if (info.headed && info.shankDia > 0 && info.under > 0) return `${sizeText(info.shankDia)} dia × ${sizeText(info.under)} long`;
    const across = info.flats > 0 ? `${sizeText(info.flats)} across flats` : `${sizeText(info.dia)} dia`;
    return `${across} × ${sizeText(info.length)} ${info.length < (info.flats || info.dia) ? 'thick' : 'long'}`;
  }
  const s = info.size;
  if (Array.isArray(s) && s.length === 3) return s.map(sizeText).join(' × ');
  return '';
}

// ------------------------------------------------------------------ the downloaded file
/** The STEP text of a downloaded file: a .step / .stp as it is, or the (largest) STEP inside a .zip. */
export async function stepTextOf(name, bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const zip = /\.zip$/i.test(String(name || '')) || (b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4);
  let data = b, inner = null;
  if (zip) {
    const steps = zipEntries(b).filter((x) => /\.(step|stp)$/i.test(x.name));
    if (!steps.length) throw new Error('There is no STEP file in this zip');
    const pick = steps.reduce((x, y) => (y.size > x.size ? y : x));
    data = await pick.read();
    inner = pick.name.split('/').pop();
  }
  const text = new TextDecoder().decode(data);
  if (!/ISO-10303-21/.test(text.slice(0, 4000))) throw new Error('This is not a STEP file');
  return { text, inner };
}
