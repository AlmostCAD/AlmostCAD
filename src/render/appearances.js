// Appearances: how a finish looks — galvanized, #4 stainless, gloss powder coat — apart from what a body is
// made of (Physical Material: density, the BOM's MATERIAL). The rule: a physical material brings its
// default appearance; an appearance never changes weight or the parts list. The library is shop data in
// data/appearances.json (pure; Node-tested).
//
//   APPEARANCES               [{id, name, category: [group, sub?], family, color '#rrggbb' (sRGB), metalness, roughness,
//                               ...glTF-named lobes (clearcoat, transmission, ior, sheen, iridescence, anisotropy...)}]
//   appearanceById(id)        the entry, or null
//   appearanceIdFor(body)     the appearance a body shows by default: its physical material's, else its library part's
//                             finish, else its frame section family's (T-slot is anodized aluminum, strut channel
//                             galvanized), else its kind's ({materialId, kind, part: meta.part, frameFamily})
//   materialRecord(app, s)    the entry as a render material record (scene.js cleanMaterial fields); lengths scaled by s
//                             (inches -> the target's units: 1 for the viewport, 0.0254 for the render frame)
import LIB from './data/appearances.json' with { type: 'json' };

export const APPEARANCE_CATEGORIES = Object.freeze(LIB.categories.map((c) => Object.freeze([...c])));
export const APPEARANCES = Object.freeze(LIB.appearances.map((a) => Object.freeze({ ...a })));
const BY_ID = new Map(APPEARANCES.map((a) => [a.id, a]));
const D = LIB.defaults;

export const appearanceById = (id) => (id ? BY_ID.get(id) || null : null);

/** The default appearance id of a body: {materialId, kind, part (meta.part), frameFamily (meta.frame.family)}. Always an id from the library. */
export function appearanceIdFor({ materialId = null, kind = 'body', part = null, frameFamily = null } = {}) {
  const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : null);
  if (materialId && own(D.physical, materialId)) return D.physical[materialId];
  if (part) {
    if (part.material && own(D.part, part.material)) return D.part[part.material];
    // a McMaster-Carr part: its material words ("18-8 Stainless Steel", "Zinc-Plated Steel", "Black-Oxide")
    const words = `${part.matLabel || ''} ${part.descText || ''}`.toLowerCase();
    for (const [w, id] of D.partWords) if (words.includes(w)) return id;
  }
  if (frameFamily && own(D.frameFamily, String(frameFamily).toUpperCase())) return D.frameFamily[String(frameFamily).toUpperCase()];
  return own(D.kind, kind) || D.kind.body;
}

const LOBES = ['ior', 'clearcoat', 'clearcoatRoughness', 'anisotropy', 'transmission', 'sheen', 'sheenRoughness', 'iridescence', 'iridescenceIOR', 'specularIntensity', 'emissiveIntensity', 'opacity'];

/** An appearance as a material record (glTF-named fields); thickness / attenuation distance (inches) times s. */
export function materialRecord(a, s = 1) {
  if (!a) return null;
  const r = { color: a.color, metalness: a.metalness ?? 0, roughness: a.roughness ?? 0.5 };
  for (const k of LOBES) if (a[k] !== undefined) r[k] = a[k];
  if (a.sheenColor) r.sheenColor = a.sheenColor;
  if (a.emissive) r.emissive = a.emissive;
  if (a.attenuationColor) r.attenuationColor = a.attenuationColor;
  if (a.thickness !== undefined) r.thickness = a.thickness * s;
  if (a.attenuationDistance !== undefined) r.attenuationDistance = a.attenuationDistance * s;
  return r;
}

/** Problems with the library (empty when it is sound): ids unique, colours valid, every default names an entry. */
export function libraryProblems(lib = LIB) {
  const out = [];
  const ids = new Set();
  for (const a of lib.appearances) {
    if (ids.has(a.id)) out.push(`duplicate id ${a.id}`);
    ids.add(a.id);
    if (!/^#[0-9a-f]{6}$/i.test(a.color || '')) out.push(`${a.id}: colour ${a.color}`);
    for (const k of ['metalness', 'roughness']) if (!(a[k] >= 0 && a[k] <= 1)) out.push(`${a.id}: ${k} ${a[k]}`);
    if (!lib.categories.some((c) => c.join('/') === a.category.join('/'))) out.push(`${a.id}: category ${a.category.join('/')}`);
    if (!a.name || !a.source) out.push(`${a.id}: name or source missing`);
  }
  const d = lib.defaults;
  for (const [k, id] of [...Object.entries(d.physical), ...Object.entries(d.part), ...Object.entries(d.frameFamily || {}), ...Object.entries(d.kind), ...d.partWords.map(([w, i]) => [w, i])]) {
    if (!ids.has(id)) out.push(`default ${k} -> ${id} is not in the library`);
  }
  return out;
}
