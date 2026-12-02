// Physical materials of modeled bodies (MODIFY > Physical Material): what a part is made of sets how it
// shows on screen, its weight and the MATERIAL written in parts lists, the bill of materials and build sheets. The
// materials are shop data in data/materials.json (pure; Node-tested). A body keeps its material in the design:
// doc.bodyState(id).material = a material id (no timeline feature, nothing rebuilds).
//
//   MATERIALS                 [{id, group, name, dwg, density (lb/in³), color '#rrggbb'}] in list order
//   materialById(id)          the entry, or null
//   materialOptions()         [{value, label}] for a dropdown: 'None (default look)' first, then the list in group order
//   materialColor(id)         the colour as a number (0xrrggbb), or null when none / unknown
//   bodyMaterial(doc, id)     the entry a body is made of (its own setting), or null
import LIB from './data/materials.json' with { type: 'json' };

export const MATERIALS = Object.freeze(LIB.materials.map((m) => Object.freeze({ ...m })));
export const MATERIAL_GROUPS = Object.freeze([...LIB.groups]);
const BY_ID = new Map(MATERIALS.map((m) => [m.id, m]));

export const materialById = (id) => (id ? BY_ID.get(id) || null : null);

/** Dropdown options: none first, then every material in its group's order. */
export function materialOptions() {
  const out = [{ value: '', label: 'None (default look)' }];
  for (const g of MATERIAL_GROUPS) for (const m of MATERIALS) if (m.group === g) out.push({ value: m.id, label: m.name });
  for (const m of MATERIALS) if (!MATERIAL_GROUPS.includes(m.group)) out.push({ value: m.id, label: m.name });
  return out;
}

export function materialColor(id) {
  const m = materialById(id);
  if (!m || !/^#[0-9a-f]{6}$/i.test(m.color)) return null;
  return parseInt(m.color.slice(1), 16);
}

/** The material a body is made of (set with Physical Material), or null. */
export function bodyMaterial(doc, bodyId) {
  return materialById(doc?.materialOf ? doc.materialOf(bodyId) : doc?.data?.bodies?.[bodyId]?.material || null);
}

/**
 * A material by its id or its name, as Claude or a script writes it ("al6061", "Aluminum 6061-T6", "6061-T6",
 * "delrin"): exact id, exact name or drawing text, then the entries whose id, name or drawing text hold every word —
 * one of them, or the plainest (fewest words in its name: "6061-T6" is the plain 6061-T6, not the anodized one). null
 * when none fits or the plainest ties ("steel", "stainless").
 */
export function findMaterial(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (BY_ID.has(t)) return BY_ID.get(t);
  const low = t.toLowerCase();
  const exact = MATERIALS.find((m) => m.name.toLowerCase() === low || m.dwg.toLowerCase() === low);
  if (exact) return exact;
  const words = low.split(/[\s,()]+/).filter(Boolean);
  const hits = MATERIALS.filter((m) => { const s = `${m.id} ${m.name} ${m.dwg}`.toLowerCase(); return words.every((w) => s.includes(w)); });
  if (hits.length <= 1) return hits[0] || null;
  const size = (m) => m.name.split(/[\s,()]+/).filter(Boolean).length;
  const least = Math.min(...hits.map(size));
  const plain = hits.filter((m) => size(m) === least);
  return plain.length === 1 ? plain[0] : null;
}
