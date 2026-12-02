// New Component and Move to Component (0.9). New Component makes an empty component (activate it to
// model in it) or one from the picked bodies (their hardware comes along), under a parent component. Move to Component
// puts bodies in another component (or back at the top level). Both are timeline steps ('component' / 'assign').
import { FeatureCommand, inputError } from './feature.js';

const BODY_FILTER = new Set(['body', 'face']);
const TYPES = [{ value: 'empty', label: 'Empty Component' }, { value: 'bodies', label: 'From Bodies' }];

/** The components to choose from: the top level first, then every component as the browser lists them (inside ones indented). */
function compOptions(app, skip = null) {
  const out = [{ value: '', label: `${app.doc.name} (top level)` }];
  const walk = (parent, depth) => {
    for (const c of app.compChildren(parent)) {
      if (skip && app.compSubtree(skip).has(c.id)) continue;
      // nested components indented with em spaces (an option collapses plain ones)
      out.push({ value: c.id, label: `${'\u2003'.repeat(depth)}${app.compLabel(c.id)}` });
      walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export class NewComponentCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    const e = f?.comps?.[0];
    // bodies picked before (faces stand for their bodies) start it as From Bodies
    const pre = [...new Set(app.selection.filter((s) => (s.kind === 'body' || s.kind === 'face') && s.bodyId).map((s) => s.bodyId))];
    const fromBodies = f ? !!e?.bodies?.length : pre.length > 0;
    this.type = d.dropdown('type', 'Type', TYPES, fromBodies ? 'bodies' : 'empty');
    this.bodies = d.selection('bodies', 'Bodies', { filter: BODY_FILTER, multi: true, prompt: 'Select bodies for the component' });
    // the name shown (a blank Name keeps it): the next free ComponentN, or the name the component shows (editing rolls
    // the timeline back to this step, so the component itself is not there to ask: the browser's name, else its own)
    let n = (app.doc.data.counters.Component || 0) + 1;
    while (!f && app.compNameTaken(`Component${n}`)) n++;
    this.defaultName = f ? (app.doc.data.comps?.[`${f.id}#0`]?.name || e?.name || f.name) : `Component${n}`;
    this.name = d.text('name', 'Name', this.defaultName);
    const parent = f ? (f.parent ?? null) : (this.args?.parent !== undefined ? this.args.parent : app.doc.activeComp);
    this.parent = d.dropdown('parent', 'Parent', compOptions(app, f ? `${f.id}#0` : null), parent || '');
    this.activate = d.check('activate', 'Activate', !f && !fromBodies);
    this.note = d.info('');
    if (f) this.bodies.set((e?.bodies || []).map((b) => ({ kind: 'body', bodyId: b })));
    else if (fromBodies) this.bodies.set(pre.map((b) => ({ kind: 'body', bodyId: b })));
    if (f) this.dlg.show('activate', false);
    // automation: the parent by name ("Bracket", "top level")
    this.parent.apply = (v) => { this.parent.value = app.findComp(v) || ''; this.dlg._changed('parent'); };
    d.onChange((id) => {
      // bodies given while the type is Empty (automation: the row takes no canvas picks while hidden) make it From Bodies
      if (id === 'bodies' && this.bodies.items.length && this.type.value !== 'bodies') { this.type.value = 'bodies'; this.layout(); }
      if (id === 'type') this.layout();
      if (id === 'activate') this.activateSet = true;
    });
    this.layout();
  }

  layout() {
    const fromBodies = this.type.value === 'bodies';
    this.dlg.show('bodies', fromBodies);
    // a hidden input never keeps picks or highlights (as Explode's), and takes no canvas clicks
    if (!fromBodies && this.bodies.items.length) this.bodies.set([]);
    this.dlg.activateSelection(fromBodies ? this.bodies : null);
    // Activate follows the type (an empty component is made to model in) until it is set by hand
    if (!this.editing && !this.activateSet) this.activate.value = !fromBodies;
    this.note.textContent = fromBodies
      ? 'The bodies, and the hardware on them, move into the new component.'
      : 'New sketches and features go in the active component.';
    this.dlg.refresh();
  }

  acceptPick(sel, it) { if (it.kind === 'face') { it.kind = 'body'; delete it.i; } return true; }

  /** The name typed (or the one shown when the dialog opened). */
  nameNow() { return this.name.value.trim() || this.defaultName; }

  /** Component names are unique: said at once, OK stays off. */
  problem() {
    const n = this.nameNow();
    return this.app.compNameTaken(n, this.editing ? `${this.editing.id}#0` : null) ? `A component named ${n} already exists` : null;
  }

  changed(id) {
    // a problem leaves with its cause (cleared here too: an unfinished dialog draws no preview that would clear it)
    if (this.dlg && !this.problem()) this.dlg.message('');
    super.changed(id);
  }

  docForm() {
    const why = this.problem();
    if (why) throw inputError(why);
    const fromBodies = this.type.value === 'bodies';
    const bodies = fromBodies ? [...new Set(this.bodies.items.map((i) => i.bodyId))] : [];
    if (fromBodies && !bodies.length) return null;
    const parent = this.parent.value || null;
    return { id: this.editing?.id || '__preview', type: 'component', parent, comp: parent, comps: [{ name: this.nameNow(), bodies }] };
  }

  async fill(f, doc) {
    const why = this.problem();
    if (why) throw inputError(why);
    const fromBodies = this.type.value === 'bodies';
    const bodies = fromBodies ? [...new Set(this.bodies.items.map((i) => i.bodyId))] : [];
    if (fromBodies && !bodies.length) throw inputError('Select bodies for the component');
    const parent = this.parent.value || null;
    f.parent = parent;
    f.comp = parent;
    f.name = this.nameNow();
    f.comps = [{ name: f.name, bodies }];
    // edited: the name typed here is the component's name (a name given in the browser gives way to it)
    if (this.editing && doc.data.comps?.[`${f.id}#0`]) delete doc.data.comps[`${f.id}#0`].name;
  }

  afterAdd(f) { this._made = `${f.id}#0`; }

  async commit() {
    const activate = !this.editing && this.activate.value;
    await super.commit();
    if (activate && this._made) this.app.activateComponent(this._made);
  }
}

export class AssignCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    this.bodies = d.selection('bodies', 'Bodies', { filter: BODY_FILTER, multi: true, prompt: 'Select bodies to move to the component' });
    this.to = d.dropdown('to', 'Component', compOptions(app), f ? (f.to || '') : (this.args?.to ?? app.doc.activeComp ?? ''));
    d.info('The bodies, and the hardware on them, move into the component; where they sit does not change.');
    // automation: the component by name ("Bracket", "top level")
    this.to.apply = (v) => { this.to.value = app.findComp(v) || ''; this.dlg._changed('to'); };
    if (f) this.bodies.set((f.bodies || []).map((b) => ({ kind: 'body', bodyId: b })));
    else {
      const pre = app.selection.filter((s) => s.kind === 'body');
      if (pre.length) this.bodies.set(pre);
    }
  }
  acceptPick(sel, it) { if (it.kind === 'face') { it.kind = 'body'; delete it.i; } return true; }
  docForm() {
    const bodies = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    // a step the browser's drag and drop made can move components too (#88): they stay in it
    const comps = this.editing?.comps?.length ? this.editing.comps.slice() : null;
    if (!bodies.length && !comps) return null;
    return { id: this.editing?.id || '__preview', type: 'assign', bodies, to: this.to.value || null, ...(comps ? { comps } : {}) };
  }
  async fill(f) {
    f.bodies = [...new Set(this.bodies.items.map((i) => i.bodyId))];
    f.to = this.to.value || null;
  }
}
