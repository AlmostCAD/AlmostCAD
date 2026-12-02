// Writing the live building as an IFC (0.106.0, part B1 proves the path; B4 builds the dialog). The engine's writer (exportIfc,
// IFC 4.3, millimetres) is run on a copy of the model made ready for it, and its text is finished by us where the writer leaves
// a gap that matters to the people who read the file:
//   - a room (space) is written with its body only when it has a ceiling height: each room gets the height the building view says;
//   - a wall's or door's fire rating is written only from its TYPE's values, and under the key's own name: each rating the person
//     set on an element (or the file gave) goes into a type of its own for the copy, and the property is named FireRating;
//   - a ceiling is written with no shape at all: its outline is added as a flat slab at its height above its level.
// Linked shapes (an opened file's other elements) are not written; `report.shapesLeftOut` counts them.
//
//   exportBuildingIfc(live, { project: { id, name, number }, timeStamp }) -> { text, bytes, report, notes }
//       report: the engine's counts + { shapesLeftOut, ceilings }; notes: what was worked out, in words
import { execOn } from './live.js';
import { scrub } from './read.js';

const real = (n) => { const s = String(Math.round(n * 1000) / 1000); return /[.eE]/.test(s) ? s : `${s}.`; };

export function exportBuildingIfc(live, { project, timeStamp = null } = {}) {
  const B = live.B, v = live.building();
  const notes = [];
  let state = { head: live.state.head, notes: {} };
  const els0 = state.head.elements;
  // 1. each room's height, each rating in a type of its own
  const cmds = [];
  for (const id of v.order) {
    const rec = els0[id], n = v.info[id];
    if (!rec || !n?.real) continue;
    if (rec.kind === 'space' && !(rec.ceilingHeightMm > 0) && n.ceilingMm > 0) cmds.push({ type: 'edit_space', spaceId: id, ceilingHeightMm: n.ceilingMm });
  }
  const made = new Map();
  let k = 0;
  for (const id of v.order) {
    const rec = els0[id], n = v.info[id];
    if (!rec || !n?.real || !n.fire || !(rec.kind === 'wall' || rec.kind === 'opening') || !n.fire.text) continue;
    const key = rec.kind === 'wall' ? B.FIRE_RESISTANCE_KEY : B.DOOR_FIRE_RATING_KEY;
    const typ = rec.typeId ? els0[rec.typeId] : null;
    const sig = `${rec.typeId || ''}|${key}|${n.fire.text}`;
    let tid = made.get(sig);
    if (!tid) {
      tid = `ac-fire-${++k}`;
      made.set(sig, tid);
      cmds.push({ type: 'create_element_type', typeId: tid, name: typ?.name || (rec.kind === 'wall' ? 'Wall' : 'Door'), forKinds: [rec.kind], values: { ...(typ?.values || {}), [key]: n.fire.text } });
    }
    cmds.push({ type: 'set_element_type', elementIds: [id], typeId: tid });
  }
  for (const c of cmds) {
    const r = execOn(B, state, c);
    if (!r.ok) { notes.push(`One thing was written as it stands (${scrub(r.message)})`); continue; }
    state = r.state;
  }
  // 2. ceilings carry their id as a name for the moment, so the text can be finished
  const ceilings = Object.values(state.head.elements).filter((e) => e.kind === 'ceiling');
  const out = B.exportIfc({ model: state.head, project: project || { id: '0b7f4c52-6a1e-4d2b-9a43-5d2f0c9e7a11', name: v.name || 'Building', number: '' }, ...(timeStamp ? { timeStamp } : {}) });
  let text = out.text;
  // 3. the property's name, the ceilings' shapes
  // (a drawn room is written as a SPACE; readers know an INTERNAL one as a room)
  text = text.replace(/(=IFCSPACE\([^;]*,\.ELEMENT\.,)\.SPACE\.(,\$\);)/g, '$1.INTERNAL.$2');
  // (the file's origin and its property sets carry our name, not the engine's: a person can read them in any viewer)
  text = text.replace(/MutinyBIM bim-ifc [0-9.]+/g, 'AlmostCAD').replace(/MutinyBIM/g, 'AlmostCAD');
  text = text.replace(/IFCPROPERTYSINGLEVALUE\('arch\.fire_(?:resistance|rating)'/g, "IFCPROPERTYSINGLEVALUE('FireRating'");
  const ctx = /IFCSHAPEREPRESENTATION\((#\d+),'Body'/.exec(text)?.[1];
  let max = 0;
  for (const m of text.matchAll(/^#(\d+)=/gm)) max = Math.max(max, +m[1]);
  const add = [];
  const ref = (body) => { add.push(`#${++max}=${body};`); return `#${max}`; };
  let done = 0;
  for (const c of ceilings) {
    const guid = out.report?.globalIds?.[c.id];
    const m = guid ? new RegExp(`(#\\d+=IFCCOVERING\\('${guid.replace(/\$/g, '\\$')}',\\$,)\\$(,\\$,\\$,)\\$,\\$(,\\$,\\.CEILING\\.\\);)`).exec(text) : null;
    const lv = els0[c.levelId];
    if (!m || !ctx || !lv || !(c.outline?.length >= 3)) { if (!m) notes.push(`A ceiling could not be given its shape in the file (${c.id})`); continue; }
    const pts = [...c.outline, c.outline[0]].map((p) => ref(`IFCCARTESIANPOINT((${real(p.x)},${real(p.y)}))`));
    const line = ref(`IFCPOLYLINE((${pts.join(',')}))`);
    const prof = ref(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line})`);
    const o = ref('IFCCARTESIANPOINT((0.,0.,0.))');
    const ax = ref(`IFCAXIS2PLACEMENT3D(${o},$,$)`);
    const dir = ref('IFCDIRECTION((0.,0.,1.))');
    const solid = ref(`IFCEXTRUDEDAREASOLID(${prof},${ax},${dir},16.)`);
    const rep = ref(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${solid}))`);
    const pds = ref(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
    const at = ref(`IFCCARTESIANPOINT((0.,0.,${real(lv.elevationMm + (c.heightMm || 0))}))`);
    const ax2 = ref(`IFCAXIS2PLACEMENT3D(${at},$,$)`);
    const place = ref(`IFCLOCALPLACEMENT($,${ax2})`);
    const name = (c.typeId && els0[c.typeId]?.name) || 'Ceiling';
    text = text.replace(m[0], `${m[1]}'${name.replace(/'/g, "''")}'${m[2]}${place},${pds}${m[3]}`);
    done++;
  }
  if (add.length) text = text.replace(/ENDSEC;(?![\s\S]*ENDSEC;)/, `${add.join('\n')}\nENDSEC;`);
  const shapesLeftOut = v.order.filter((id) => !v.info[id].real).length;
  if (shapesLeftOut) notes.push(`${shapesLeftOut} ${shapesLeftOut === 1 ? 'shape' : 'shapes'} from the file you opened ${shapesLeftOut === 1 ? 'is' : 'are'} not written`);
  return { text, bytes: new TextEncoder().encode(text), report: { ...(out.report || {}), shapesLeftOut, ceilings: done }, notes: notes.map(scrub) };
}
