// (0.113.0 c114j) The `component` tool's assembly actions (api.js component() hands them here):
//   insert_design   path (an .ac3d), move [dx, dy, dz]: the design as a linked component
//   linked_designs  the linked designs and Derive steps: file, path, linked, changed (its file changed since it was read)
//   get_latest      component (or name of a Derive step), default every one: read again, one undo step
//   break_link      component (or name of a Derive step): this design's own from now on
//   derive          path, bodies / sketches / parameters (names in that design): brought in linked
//   interference    components / bodies (names; default every shown body), coincident: each pair that overlaps
//   contact_sets    enabled: true / false (Enable / Disable Contact Sets)
// The rigid groups, motion links, contact sets, constraints and joint origins themselves are add_feature / edit_feature
// commands (rigidgroup, motionlink, contact.new, constrain, joint.origin).
import { AutomationError } from './paths.js';
import { findBodies } from './refs.js';
import { insertDesign, getLatest, breakLink, linkSteps, isLinked, xrefOfComp } from '../app/xref.js';
import { DeriveCmd, setContact } from '../commands/asm114.js';
import { computeInterference } from '../ui/interference.js';
import { bodyName } from '../fab/run.js';

const fail = (msg) => { throw new AutomationError(msg); };
export const ASM114_ACTIONS = ['insert_design', 'linked_designs', 'get_latest', 'break_link', 'derive', 'interference', 'contact_sets'];
const r6 = (v) => Math.round(v * 1e6) / 1e6;

/** A linked step by its component's name (a linked design) or its own name (a Derive step). */
function linkStep(app, v) {
  if (v === undefined || v === null || v === '') return null;
  const t = String(v).trim().toLowerCase();
  const steps = linkSteps(app.doc);
  const byName = steps.find((f) => f.name.toLowerCase() === t || String(f.fileName || '').toLowerCase() === t);
  if (byName) return byName;
  let comp = null;
  try { comp = app.findComp(v); } catch (e) { fail(`${e.message}. Linked designs: ${steps.map((f) => f.fileName || f.name).join(', ') || 'none'}`); }
  const f = comp && xrefOfComp(app, comp);
  if (!f) fail(`${v} is not a linked design (linked: ${steps.map((x) => x.fileName || x.name).join(', ') || 'none'})`);
  return f;
}

function rows(app) {
  return linkSteps(app.doc).map((f) => ({
    name: f.name, kind: f.type === 'xref' ? 'linked design' : 'derive', file: f.fileName, path: f.path || null, linked: isLinked(f),
    changed: !!app._xrefChanged?.has(f.id),
    ...(f.type === 'xref' ? { component: app.compById(`${f.id}#0`) ? app.compLabel(`${f.id}#0`) : null } : { picks: f.picks }),
    bodies: (f.bodies || []).map((b) => b.name),
  }));
}

export async function asm114Action(api, { action, component, path, move, bodies, sketches, parameters, components, coincident, enabled, name } = {}) {
  const app = api.app;
  await api.prepare();
  switch (action) {
    case 'insert_design': {
      if (!path) fail('path: the design file (.ac3d) to insert');
      const before = new Set(app.doc.features.map((f) => f.id));
      await insertDesign(app, { path, move: false });
      await api.settle();
      const f = app.doc.features.find((x) => !before.has(x.id) && x.type === 'xref');
      if (!f) fail(`${path} was not inserted (it could not be read or built, or it is this design)`);
      const comp = `${f.id}#0`;
      if (Array.isArray(move) && move.length === 3 && move.some((v) => Number(v))) await api.add_feature({ command: 'move', inputs: { comps: [app.compLabel(comp)], type: 'translate', dx: move[0], dy: move[1], dz: move[2] } });
      await api.settle();
      return { inserted: f.fileName, component: app.compLabel(comp), step: f.name, bodies: (f.bodies || []).map((b) => b.name), linked: true };
    }
    case 'linked_designs':
      await app.checkLinksNow?.();
      return { linked_designs: rows(app) };
    case 'get_latest': {
      const f = linkStep(app, component ?? name);
      const r = await getLatest(app, { ids: f ? [f.id] : null, force: true, quiet: true });
      await api.settle();
      return { updated: r.updated, ...(r.missing.length ? { could_not_read: r.missing } : {}) };
    }
    case 'break_link': {
      const f = linkStep(app, component ?? name);
      if (!f) fail('component: the linked design (its component\'s name) or the Derive step\'s name');
      if (!isLinked(f)) return { name: f.name, unchanged: true, note: 'its link was broken already' };
      await breakLink(app, f.id);
      await api.settle();
      return { broken: f.fileName || f.name, linked: false };
    }
    case 'derive': {
      if (!path) fail('path: the design file (.ac3d) to derive from');
      if (app.command) await app.cancelCommand();
      const cmd = new DeriveCmd(app, { id: 'derive', label: 'Derive', icon: 'derive' });
      const before = new Set(app.doc.features.map((f) => f.id));
      const ok = await cmd.start({ path });
      if (!ok) fail(`${path} could not be read or built`);
      try { cmd.setPicks({ bodies: bodies || [], sketches: sketches || [], params: parameters || [] }); } catch (e) { cmd.cleanup(); fail(e.message); }
      if (!(await cmd.ok())) { const m = cmd.dlg?.msgEl?.textContent || 'nothing picked'; cmd.cleanup(); fail(m); }
      await api.settle();
      const made = app.doc.features.filter((f) => !before.has(f.id));
      const f = made.find((x) => x.type === 'derive');
      return { step: f?.name, file: f?.fileName, bodies: (f?.bodies || []).map((b) => b.name), sketches: made.filter((x) => x.type === 'sketch').map((x) => x.name), parameters: Object.values(f?.paramNames || {}) };
    }
    case 'interference': {
      const items = [];
      for (const c of [].concat(components ?? [])) { const id = app.findComp(c); if (!id) fail('components: name components (not the top level)'); items.push({ kind: 'comp', comp: id }); }
      for (const b of [].concat(bodies ?? [])) for (const bodyId of findBodies(app, b)) items.push({ kind: 'body', bodyId });
      if (!items.length) for (const id of app.vp.bodies.keys()) if (app.bodyShown(id)) items.push({ kind: 'body', bodyId: id });
      const r = await computeInterference(app, items, { coincident: !!coincident });
      const nm = (id) => bodyName(app, id);
      // (0.118.0) each body by name, id and the component it is in (two bodies called "Body1" in two components told apart)
      const list = r.pairs.map((p) => ({ a: nm(p.a), a_id: p.a, a_component: bodyCompPath(app, p.a), b: nm(p.b), b_id: p.b, b_component: bodyCompPath(app, p.b), ...(p.touch ? { touches: true } : { volume_in3: r6(p.volume), at: p.at ? p.at.map(r6) : null }) }));
      return { interferences: list.filter((p) => !p.touches), ...(coincident ? { touching: list.filter((p) => p.touches) } : {}), pairs_checked: r.checked };
    }
    case 'contact_sets': {
      if (typeof enabled !== 'boolean') fail('enabled: true (Enable Contact Sets) or false (Disable Contact Sets)');
      setContact(app, enabled);
      const sets = app.doc.features.filter((f) => f.type === 'contactset').map((f) => f.name);
      return { contact_sets: enabled ? 'on' : 'off', sets, ...(enabled && !sets.length ? { note: 'No contact set yet: make one with add_feature contact.new (inputs: members)' } : {}) };
    }
    default:
      return fail(`action: one of ${ASM114_ACTIONS.join(', ')}`);
  }
}

export { bodyName };

/** (0.118.0) The components a body is in, outermost first ("Skid:1 > Deck:1"), or "top level". */
export function bodyCompPath(app, id) {
  const path = app.compPath?.(app.compOfBody?.(id)) || [];
  return path.length ? path.map((c) => app.compLabel(c)).join(' > ') : 'top level';
}
