// RENDER's Environment Library (Scene Settings > Environment Library): what the scene can be lit by. Drawn ones come
// from a recipe in envgen.js (no file); photographed ones are 1k Radiance HDR files from Poly Haven (CC0) shipped in
// dist/environments (assets/environments/manifest.json says where each came from); My Environments are the .hdr / .exr
// pictures the user attaches, kept as files in Documents\JDcad\My Environments ('my:<file name>').
// A photo is offered only when this copy carries its file: build.mjs tells the bundle which ones it copied
// (__JDCAD_ENV_FILES__); code run unbundled (the unit tests) knows them all.
//
// Pure: no DOM, no three.js.
/* global __JDCAD_ENV_FILES__ */
import { RECIPES } from './envgen.js';

export const ENV_GROUPS = Object.freeze([
  { id: 'studio', label: 'Studio' },
  { id: 'shop', label: 'Shop' },
  { id: 'outdoor', label: 'Outdoor' },
  { id: 'my', label: 'My Environments' },
]);

/** Every built-in environment JDcad names, in the library's order. recipe: envgen.js RECIPES key; file: dist/environments/<file>. */
export const CATALOGUE = Object.freeze([
  { id: 'sharpHighlights', label: 'Sharp Highlights', group: 'studio', recipe: 'sharpHighlights' },
  { id: 'softLight', label: 'Soft Light', group: 'studio', recipe: 'softLight' },
  { id: 'warmLight', label: 'Warm Light', group: 'studio', recipe: 'warmLight' },
  { id: 'coolLight', label: 'Cool Light', group: 'studio', recipe: 'coolLight' },
  { id: 'gridLight', label: 'Grid Light', group: 'studio', recipe: 'gridLight' },
  { id: 'rimHighlights', label: 'Rim Highlights', group: 'studio', recipe: 'rimHighlights' },
  { id: 'photoBooth', label: 'Photo Booth', group: 'studio', recipe: 'photoBooth' },
  { id: 'greyRoom', label: 'Grey Room', group: 'studio', recipe: 'greyRoom' },
  { id: 'photoStudio', label: 'Photo Studio', group: 'studio', file: 'studio_small_03_1k.hdr' },
  { id: 'cyclorama', label: 'Cyclorama', group: 'studio', file: 'cyclorama_hard_light_1k.hdr' },
  { id: 'shopFloor', label: 'Shop Floor', group: 'shop', file: 'autoshop_01_1k.hdr' },
  { id: 'workshop', label: 'Workshop', group: 'shop', file: 'industrial_workshop_foundry_1k.hdr' },
  { id: 'warehouse', label: 'Warehouse', group: 'shop', file: 'empty_warehouse_01_1k.hdr' },
  { id: 'darkSky', label: 'Dark Sky', group: 'outdoor', recipe: 'darkSky' },
  { id: 'tranquilityBlue', label: 'Tranquility Blue', group: 'outdoor', recipe: 'tranquilityBlue' },
  { id: 'infinityPool', label: 'Infinity Pool', group: 'outdoor', recipe: 'infinityPool' },
  { id: 'riverRubicon', label: 'River Rubicon', group: 'outdoor', recipe: 'riverRubicon' },
  { id: 'openSky', label: 'Open Sky', group: 'outdoor', file: 'kloofendal_48d_partly_cloudy_puresky_1k.hdr' },
  { id: 'field', label: 'Field', group: 'outdoor', file: 'autumn_field_1k.hdr' },
  { id: 'plaza', label: 'Plaza', group: 'outdoor', file: 'dresden_square_1k.hdr' },
]);

/** The photos' files this copy carries (null: all of them). */
const BUNDLED = typeof __JDCAD_ENV_FILES__ !== 'undefined' && Array.isArray(__JDCAD_ENV_FILES__) ? new Set(__JDCAD_ENV_FILES__) : null;
/** The library: the catalogue's drawn environments and the photos this copy carries. */
export const ENVIRONMENTS = availableEnvironments(BUNDLED);
/** The catalogue as a copy carrying these photo files (a Set of file names; null: all of them) would offer it. */
export function availableEnvironments(files) {
  return Object.freeze(CATALOGUE.filter((e) => !e.file || !files || files.has(e.file)));
}

const BY_ID = new Map(ENVIRONMENTS.map((e) => [e.id, e]));
const NAMED = new Map(CATALOGUE.map((e) => [e.id, e]));
/** A name as words to look up: any case, spaces, dashes and underscores alike ("soft light", "soft_light", "SoftLight"). */
const wordOf = (s) => String(s).toLowerCase().replace(/[\s_-]+/g, '');
const BY_WORD = new Map();
for (const e of ENVIRONMENTS) { BY_WORD.set(wordOf(e.id), e); BY_WORD.set(wordOf(e.label), e); }

/** A built-in environment of the library by its id, or null. */
export const builtinEnvironment = (id) => (typeof id === 'string' && BY_ID.has(id) ? BY_ID.get(id) : null);
/** Any environment of the catalogue by its id (also a photo this copy does not carry), or null. */
export const namedEnvironment = (id) => (typeof id === 'string' && NAMED.has(id) ? NAMED.get(id) : null);

/** A My Environments id for a file name ('my:<file>'), and back. */
export const myEnvId = (file) => `my:${file}`;
export const myEnvFile = (id) => (typeof id === 'string' && /^my:/i.test(id) ? id.slice(3) : null);
/** What a file of My Environments is called in the library: its name without the extension. */
export const myEnvLabel = (file) => String(file).replace(/\.(hdr|exr)$/i, '');
/**
 * The names My Environments shows for its files: each name without its extension, or the whole file name where two files
 * share a name (Pair.hdr and Pair.exr). Map file -> name.
 */
export function myEnvLabels(files) {
  const seen = new Map();
  for (const f of files) { const k = myEnvLabel(f).toLowerCase(); seen.set(k, (seen.get(k) || 0) + 1); }
  return new Map(files.map((f) => [f, seen.get(myEnvLabel(f).toLowerCase()) > 1 ? String(f) : myEnvLabel(f)]));
}

/**
 * An environment by words (a tool's input): its id, its label in any case or spacing ("sharp highlights",
 * "SharpHighlights"), or a My Environments file by its file name or name ('my:Garage.hdr', 'Garage'). `my` is the list of
 * My Environments' files. Returns the id, or null.
 */
export function environmentByWords(words, my = []) {
  const w = String(words ?? '').trim();
  if (!w) return null;
  const k = wordOf(w);
  if (k && BY_WORD.has(k)) return BY_WORD.get(k).id;
  // My Environments: the file's name exactly (any case), then its name in words
  const file = myEnvFile(w) ?? w;
  // the file's own name first; a bare name only when it names one file (Pair is Pair.hdr or Pair.exr: neither, say which)
  const exact = my.find((f) => f.toLowerCase() === file.toLowerCase());
  if (exact) return myEnvId(exact);
  for (const same of [(f) => myEnvLabel(f).toLowerCase() === file.toLowerCase(), (f) => wordOf(myEnvLabel(f)) === wordOf(file)]) {
    const hits = my.filter(same);
    if (hits.length) return hits.length === 1 ? myEnvId(hits[0]) : null;
  }
  return null;
}

/** An environment's name for people: the library's label (also a photo this copy does not carry), a My Environments file's name, else the id. */
export function environmentLabel(id) {
  const b = namedEnvironment(id);
  if (b) return b.label;
  const f = myEnvFile(id);
  return f ? myEnvLabel(f) : String(id ?? '');
}

/** Every built-in recipe the library draws exists (checked by the tests). */
export const missingRecipes = () => CATALOGUE.filter((e) => e.recipe && !RECIPES[e.recipe]).map((e) => e.id);
