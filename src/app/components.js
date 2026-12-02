// Components (0.9): the tree from the last regeneration, the active component (new work goes in it, the
// rest fades), visibility, Ground, names, and the actions of the browser's component menu. Installed onto
// App.prototype like actions.js.
import { App } from './App.js';
import { uid } from '../core/events.js';
import { ridingComps, jointHolding } from '../motion/riding.js';
import { toast, promptText, ask } from '../ui/dom.js';

const P = App.prototype;

/** The components there are now (from the last regeneration): [{id, name, parent, m}]. */
P.components = function () { return this.compList || []; };
P.compById = function (id) { return (id && (this.compList || []).find((c) => c.id === id)) || null; };
/** A component shown or not (a component's history its linked copies show stays, out of sight, #88). */
P.compAny = function (id) { return (id && (this.compAll || this.compList || []).find((c) => c.id === id)) || null; };
/**
 * The component whose name and history a component's row shows: a linked copy's (#88) the component it is a copy of,
 * a component inside a copy the one it shows there (chased), else itself.
 */
P.compDef = function (id) {
  for (let g = 0; id && g < 64; g++) {
    const c = this.compAny(id);
    if (!c) return id;
    if (c.mirrorOf) { id = c.mirrorOf; continue; }
    return c.link || id;
  }
  return id;
};
/** A component's name: the one typed in the browser, else the one it was made with (a copy's: its component's). */
P.compName = function (id) {
  if (!id) return this.doc.name;
  const d = this.compDef(id);
  return this.doc.data.comps?.[d]?.name || this.doc.data.comps?.[id]?.name || this.compAny(d)?.name || this.compAny(id)?.name || 'Component';
};
/**
 * Every occurrence shows as "<name>:<n>": a component itself is :1, its linked copies (#88) :2, :3 ... in the
 * order they were pasted; a component inside a copy shows the number it has in the component the copy shows.
 */
P.compNumber = function (id) {
  for (let g = 0; id && g < 64; g++) {
    const c = this.compAny(id);
    if (!c) return 1;
    if (c.link) return c.n || 2;
    if (!c.mirrorOf) return 1;
    id = c.mirrorOf;
  }
  return 1;
};
P.compLabel = function (id) { return `${this.compName(id)}:${this.compNumber(id)}`; };
/** A linked copy (#88): a component that shows another one's contents, or one inside such a copy. */
P.isLinkedCopy = function (id) { const c = this.compById(id); return !!(c && (c.link || c.mirrorOf)); };
/** The occurrences of a component's own history (itself unless it was deleted, and its linked copies), ids. */
P.compOccurrences = function (id) {
  const d = this.compDef(id);
  return this.components().filter((c) => c.id === d || (c.link && c.link === d)).map((c) => c.id);
};
/** A body of the last rebuild ({id, comp, kind, meta, mirror ...}), or null. */
P.bodyById = function (id) {
  if (this._bodyMapOf !== this.bodyList) { this._bodyMapOf = this.bodyList; this._bodyMap = new Map((this.bodyList || []).map((b) => [b.id, b])); }
  return this._bodyMap.get(id) || null;
};
/** The body whose history a body shows: a linked copy's body (#88) is its component's body; any other, itself. */
P.bodyRoot = function (id) { return this.bodyById(id)?.mirror?.root || id; };
/** A linked copy's bodies (#88) called what their component's bodies are called: after a rename, before it shows. */
P.syncCopyNames = function () {
  const data = this.doc.data.bodies || {};
  for (const b of this.bodyAll || []) {
    if (!b.mirror) continue;
    const rn = data[b.mirror.root]?.name;
    if (!rn) continue;
    const st = this.doc.bodyState(b.id);
    if (st.name !== rn) { st.name = rn; st.autoName = rn; }
  }
};
P.compChildren = function (parent) { return this.components().filter((c) => (c.parent || null) === (parent || null)); };
/** A component and every component inside it. */
P.compSubtree = function (id) {
  const out = new Set(id && this.compById(id) ? [id] : []);
  let grew = true;
  while (grew) { grew = false; for (const c of this.components()) if (!out.has(c.id) && out.has(c.parent)) { out.add(c.id); grew = true; } }
  return out;
};
/** The component a body is in (null: the top level). */
P.compOfBody = function (bodyId) { const c = this.bodyList?.find((b) => b.id === bodyId)?.comp; return c && this.compById(c) ? c : null; };
/** The component a feature belongs to (null: the top level, or a component that is gone). */
P.compOfFeature = function (f) { return f?.comp && this.compById(f.comp) ? f.comp : null; };
/** The bodies in a component (and the ones inside it). */
P.compBodies = function (id) {
  const set = this.compSubtree(id);
  return (this.bodyList || []).filter((b) => b.comp && set.has(b.comp)).map((b) => b.id);
};
/**
 * The component a body picks as a whole (Move Object = Components, a double-click, Component Priority, Component Drag):
 * the outermost one inside the active component; a body right in the active component picks the active component
 * itself; null: a body at the top level.
 */
P.topCompOf = function (bodyId) {
  const path = this.compPath(this.compOfBody(bodyId));
  const act = this.doc.activeComp;
  const k = act ? path.indexOf(act) : -1;
  if (act && k < 0) return path[0] || null;   // outside the active component: its outermost component
  return path[k + 1] || (k >= 0 ? act : null);
};
/** The components on the way from the top level down to `id` (outermost first). */
P.compPath = function (id) {
  const out = [];
  for (let c = this.compById(id); c; c = this.compById(c.parent)) out.unshift(c.id);
  return out;
};

/**
 * A component by name ("Bracket" or "Bracket:1"), id, or the top level ("top level", the design's name, null / ''):
 * its id, or null for the top level. Unknown names throw (an automation caller's mistake, reported).
 */
P.findComp = function (v) {
  if (v === null || v === undefined) return null;
  const t = String(v).trim();
  const lc = t.toLowerCase();
  if (!t || lc === 'top level' || lc === '(top level)' || lc === 'top' || lc === 'root' || lc === this.doc.name.toLowerCase()) return null;
  const all = this.components();
  const hit = all.find((c) => c.id === t) || all.find((c) => this.compName(c.id).toLowerCase() === lc) || all.find((c) => this.compLabel(c.id).toLowerCase() === lc);
  if (!hit) throw Object.assign(new Error(`No component "${t}" (there ${all.length === 1 ? 'is' : 'are'}: ${all.map((c) => this.compLabel(c.id)).join(', ') || 'none'})`), { userInput: true });
  return hit.id;
};

// ------------------------------------------------------------------ visibility
/** False when the component or one it is inside is hidden. */
P.compShown = function (id) {
  for (const c of this.compPath(id)) if (this.doc.data.comps?.[c]?.visible === false) return false;
  return true;
};
/** A body shows when it and its component (all the way up) are shown. */
P.bodyShown = function (bodyId) {
  return this.doc.bodyState(bodyId).visible !== false && this.compShown(this.compOfBody(bodyId));
};
/** A sketch shows when it and its component are shown (a deleted component's sketches are gone). */
P.sketchShown = function (f) {
  if (this.doc.data.sketchVis[f.id] === false) return false;
  return this.compShown(this.compOfFeature(f));
};
/** Bring the viewport in line with body + component visibility (after a component's eye or Isolate). */
P.applyBodyVisibility = function () {
  for (const [id, b] of this.vp.bodies) { const v = this.bodyShown(id); if (b.visible !== v) this.vp.setBodyVisible(id, v); }
  this.sketchLayer?.rebuild();
  this.constructLayer?.rebuild();
  this.emit('display');
};
P.setCompVisible = function (id, v) {
  this.doc.compState(id).visible = v;
  this.doc.dirty = true; this.setTitle();
  this.applyBodyVisibility();
  this.configAfterEdit?.(); // 0.113.0 c114c: a configured component's eye
};
/**
 * Isolate a component: everything outside it hides — the other components by their eye, the bodies and
 * sketches of the top level and of the components it is inside — and Unisolate puts back exactly what Isolate hid.
 */
P.isolateComp = function (id) {
  if (this.doc.isolation) this.unisolate(false);
  const keep = this.compSubtree(id);
  const path = this.compPath(id);
  const above = new Set(path.slice(0, -1));
  const outside = (c) => !c || above.has(c);           // the top level, or a component it is inside
  const rec = { comp: id, comps: [], bodies: [], sketches: [], shown: [] };
  for (const c of path) if (this.doc.data.comps?.[c]?.visible === false) { this.doc.compState(c).visible = true; rec.shown.push(c); }
  for (const c of this.components()) {
    if (keep.has(c.id) || above.has(c.id) || !outside(c.parent)) continue;
    if (this.doc.data.comps?.[c.id]?.visible !== false) { this.doc.compState(c.id).visible = false; rec.comps.push(c.id); }
  }
  for (const b of this.bodyList || []) {
    const c = b.comp && this.compById(b.comp) ? b.comp : null;
    if (!outside(c) || !this.vp.bodies.has(b.id)) continue;
    if (this.doc.bodyState(b.id).visible !== false) { this.doc.bodyState(b.id).visible = false; rec.bodies.push(b.id); }
  }
  for (const f of this.doc.features) {
    if (f.type !== 'sketch' || !outside(this.compOfFeature(f)) || this.doc.data.sketchVis[f.id] === false) continue;
    this.doc.data.sketchVis[f.id] = false; rec.sketches.push(f.id);
  }
  this.doc.isolation = rec;
  this.doc.dirty = true; this.setTitle();
  this.applyBodyVisibility();
  this.browser?.render();
};
/** Unisolate: show again what Isolate hid (and hide again an outer component it had to show). */
P.unisolate = function (apply = true) {
  const rec = this.doc.isolation;
  if (!rec) return;
  this.doc.isolation = null;
  for (const c of rec.comps) this.doc.compState(c).visible = true;
  for (const b of rec.bodies) this.doc.bodyState(b).visible = true;
  for (const s of rec.sketches) this.doc.data.sketchVis[s] = true;
  for (const c of rec.shown) this.doc.compState(c).visible = false;
  if (!apply) return;
  this.doc.dirty = true; this.setTitle();
  this.applyBodyVisibility();
  this.browser?.render();
};
/** Show All Components: every component's eye on (an isolation ends). */
P.showAllComponents = function () {
  this.doc.isolation = null;
  for (const c of this.components()) this.doc.compState(c.id).visible = true;
  this.doc.dirty = true; this.setTitle();
  this.applyBodyVisibility();
  this.browser?.render();
};

// ------------------------------------------------------------------ the active component
/** Activate a component (null: the top level): new sketches and features go in it; the rest fades. */
P.activateComponent = function (id) {
  const want = id && this.compById(id) ? id : null;
  if (this.doc.activeComp === want) return;
  this.doc.activeComp = want;
  // one cannot model in what does not show: a hidden component (or one it is inside) shows again
  if (want && !this.compShown(want)) {
    for (const c of this.compPath(want)) this.doc.compState(c).visible = true;
    this.doc.dirty = true; this.setTitle();
    this.applyBodyVisibility();
  }
  this.refreshGhosts();
  // a command showing origin planes to pick (Create Sketch...) shows the newly active component's
  this.constructLayer?.rebuild();
  this.emit('activeComp', want);
  this.browser?.render();
  this.timeline?.render();
};
/** Fade what is outside the active component (a component that went away hands back to the top level). */
P.refreshGhosts = function () {
  if (this.doc.activeComp && !this.compById(this.doc.activeComp)) this.doc.activeComp = null;
  const act = this.doc.activeComp;
  const ghost = new Set();
  // RENDER draws the design as the picture: nothing faded there (the active component stays DESIGN's)
  if (act && !this.renderWs?.active) {
    const set = this.compSubtree(act);
    for (const b of this.bodyList || []) if (!(b.comp && set.has(b.comp))) ghost.add(b.id);
  }
  this.vp.setGhosted(ghost);
};

// ------------------------------------------------------------------ Ground, names
/** The components a joint's component 1 carries (#87): see motion/riding.js. */
P.ridingCompsOf = function (comp) { return ridingComps(this.doc, (id) => this.compSubtree(id), comp); };
/** The active joint holding component c in place (its component 1: the latest one), or null (#87). */
P.jointHolding = function (c) { return jointHolding(this.doc, c); };

P.isGrounded = function (id) { return !!this.doc.data.comps?.[id]?.ground; };
/** The first grounded component in these components (or inside them), or null. */
P.groundedIn = function (ids) {
  for (const id of ids) for (const c of this.compSubtree(id)) if (this.isGrounded(c)) return c;
  return null;
};
/**
 * True when a component (other than `skip`) already has this name (component names are unique; a component's
 * linked copies share its name, #88).
 */
P.compNameTaken = function (name, skip = null) {
  const lc = String(name || '').trim().toLowerCase();
  const own = skip ? this.compDef(skip) : null;
  return this.components().some((c) => c.id !== skip && (!own || this.compDef(c.id) !== own) && this.compName(c.id).toLowerCase() === lc);
};
/** `base` if no component has it yet, else "<base> (n)" with the first free n. */
P.uniqueCompName = function (base, taken = null) {
  const used = (n) => this.compNameTaken(n) || (taken && taken.has(n.toLowerCase()));
  let name = base;
  for (let k = 1; used(name); k++) name = `${base} (${k})`;
  taken?.add(name.toLowerCase());
  return name;
};
P.setGround = function (id, v) {
  this.editState(v ? 'Ground' : 'Unground', (doc) => { doc.compState(id).ground = v; });
};
/** Rename a component; returns why it was refused (a name another component has, shown as a toast), else null. */
P.renameComp = function (id, name) {
  // the ":1" shown after a name is the occurrence, not part of the name
  const n = String(name || '').trim().replace(/\s*:\d+$/, '');
  if (!n || n === this.compName(id)) return null;
  if (this.compNameTaken(n, id)) {
    const msg = `A component named ${n} already exists`;
    toast(msg, 'warn');
    return msg;
  }
  // a linked copy is its component: the name changes on every copy (#88)
  const d = this.compDef(id);
  this.editState('Rename component', (doc) => { doc.compState(d).name = n; });
  return null;
};

// ------------------------------------------------------------------ making and removing components
/** Create Components from Bodies: each body becomes a component of its own, named after it, where it is. */
P.componentsFromBodies = async function (ids) {
  const byParent = new Map();
  for (const id of ids) {
    if (!this.vp.bodies.has(id)) continue;
    const p = this.compOfBody(id);
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p).push(id);
  }
  if (!byParent.size) return [];
  const made = [];
  const taken = new Set();
  await this.commit('Create Components from Bodies', (doc) => {
    for (const [parent, bodies] of byParent) {
      // named after the body; a name a component already has gets " (n)"
      const comps = bodies.map((b) => ({ name: this.uniqueCompName(doc.bodyState(b).name || doc.nextName('Component'), taken), bodies: [b] }));
      // one component: the step is named after it (as New Component's); several: ComponentsFromBodies<n>
      const f = doc.addFeature({ id: uid('component'), type: 'component', name: comps.length === 1 ? comps[0].name : doc.nextName('ComponentsFromBodies'), parent, comp: parent, comps });
      made.push(...bodies.map((_, k) => `${f.id}#${k}`));
    }
  }, this.doc.marker);
  return made;
};

/** Delete Component: the component, the ones inside it and everything in them (a Remove step, as Delete Body). */
P.deleteComponents = async function (ids) {
  // a component picked with one inside it: the outer one covers both (its bodies are counted once)
  ids = ids.filter((id) => !ids.some((o) => o !== id && this.compSubtree(o).has(id)));
  const names = ids.map((id) => this.compLabel(id)).join(', ');
  const n = ids.reduce((k, id) => k + this.compBodies(id).length, 0);
  // linked copies (#88) of what goes, outside it, stay (they keep showing it)
  const copies = ids.flatMap((id) => this.compOccurrences(id).filter((o) => o !== id && !ids.some((x) => this.compSubtree(x).has(o))));
  const stay = copies.length ? ` Its linked cop${copies.length === 1 ? 'y' : 'ies'} (${copies.map((c) => this.compLabel(c)).join(', ')}) stay${copies.length === 1 ? 's' : ''}.` : '';
  if (n) {
    const r = await ask('Delete component', `${names} and the ${n} bod${n === 1 ? 'y' : 'ies'} in ${ids.length === 1 ? 'it' : 'them'} will be removed.${stay} Delete?`,
      [{ key: 'ok', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }]);
    if (r !== 'ok') return false;
  }
  await this.removeComponents(ids);
  return true;
};

/** Remove components with everything in them, without asking (one Remove step; the top level becomes active if needed). */
P.removeComponents = async function (ids) {
  if (ids.some((id) => this.compSubtree(id).has(this.doc.activeComp))) this.activateComponent(null);
  await this.commit('Delete component', (doc) => {
    doc.addFeature({ id: uid('remove'), type: 'remove', name: doc.nextName('Remove'), bodies: [], comps: ids.slice(), comp: null });
  }, this.doc.marker);
  this.setSelection([]);
};

// ------------------------------------------------------------------ the browser's drag and drop (#88)
const ALREADY_THERE = Object.freeze({ quiet: true, toString: () => 'Already there' });
/** What a drag in the browser carries, in words: a name, or how many. */
P.dragLabel = function (items) {
  if (items.length === 1) {
    const it = items[0];
    return it.kind === 'comp' ? this.compLabel(it.comp) : this.doc.bodyState(it.bodyId).name || 'Body';
  }
  return `${items.length} items`;
};
/**
 * Why what is dragged cannot go into component `to` (null: the top level): a reason to show, or one marked quiet
 * (already there), or null when it can.
 */
P.browserDropProblem = function (items, to) {
  const bodies = items.filter((s) => s.kind === 'body').map((s) => s.bodyId);
  const comps = items.filter((s) => s.kind === 'comp').map((s) => s.comp);
  if (to && !this.compById(to)) return 'That component is not here any more';
  const tc = to ? this.compById(to) : null;
  for (const c of comps) {
    const rec = this.compById(c);
    if (!rec) continue;
    if (to && this.compSubtree(c).has(to)) return `${this.compLabel(c)} cannot go inside itself`;
    if (rec.mirrorOf) return `${this.compLabel(c)} is in a linked copy and stays there: move it in ${this.compLabel(this.compDef(rec.occ))} (its copies follow)`;
    if (tc && (tc.link || tc.mirrorOf)) return `${this.compLabel(to)} is a linked copy: put it in ${this.compLabel(this.compDef(to))} instead (its copies follow)`;
    // a copy inside what moves must not land inside the component it copies
    for (const x of this.compSubtree(c)) {
      const link = this.compById(x)?.link;
      if (link && to && this.compPath(to).includes(link)) return `A linked copy of ${this.compName(x)} cannot go inside ${this.compName(x)}`;
    }
  }
  for (const b of bodies) {
    const m = this.bodyById(b)?.mirror;
    if (m && !(to && (to === m.occ || String(to).startsWith(`${m.occ}/`)))) return `${this.doc.bodyState(b).name || 'The body'} is in a linked copy and stays there: move it in ${this.compLabel(this.compDef(m.occ))} (its copies follow)`;
  }
  const moving = bodies.filter((b) => (this.compOfBody(b) || null) !== (to || null)).length + comps.filter((c) => (this.compById(c)?.parent || null) !== (to || null)).length;
  if (!moving) return ALREADY_THERE;
  return null;
};
/** Drop what was dragged into `to` (null: the top level): one Move to Component step. Resolves true when it moved. */
P.browserDrop = async function (items, to) {
  if (this.browserDropProblem(items, to)) return false;
  const bodies = [...new Set(items.filter((s) => s.kind === 'body').map((s) => s.bodyId))].filter((b) => (this.compOfBody(b) || null) !== (to || null));
  const comps = [...new Set(items.filter((s) => s.kind === 'comp').map((s) => s.comp))].filter((c) => (this.compById(c)?.parent || null) !== (to || null));
  if (!bodies.length && !comps.length) return false;
  let f = null;
  await this.commit('Move to Component', (doc) => {
    f = doc.addFeature({ id: uid('assign'), type: 'assign', name: doc.nextName('MoveToComponent'), bodies, ...(comps.length ? { comps } : {}), to: to || null, comp: null });
  }, this.doc.marker);
  const st = f ? this.regen.status.get(f.id) : null;
  if (st?.status === 'error') { toast(st.message || 'Could not move it there', 'warn', 4000); return false; }
  toast(`Moved ${this.dragLabel(items)} into ${to ? this.compLabel(to) : this.doc.name}`, 'ok', 2500);
  return true;
};

/** A component's size and weight (its bodies), as the body Properties. */
P.compProperties = async function (id) {
  const bodies = this.compBodies(id);
  if (!bodies.length) { toast(`${this.compLabel(id)} has no bodies yet`, 'info'); return; }
  let vol = 0, area = 0, box = null;
  for (const b of bodies) {
    const r = await this.kernel.call('massProps', { index: this.doc.marker - 1, bodyId: b });
    vol += r.volume; area += r.area;
    box = box ? { min: box.min.map((v, k) => Math.min(v, r.bbox.min[k])), max: box.max.map((v, k) => Math.max(v, r.bbox.max[k])) } : r.bbox;
  }
  const L = (v) => this.fmtLen(v);
  await ask(`${this.compLabel(id)} — Properties`,
    `Bodies: ${bodies.length}\nVolume: ${vol.toFixed(4)} in³\nArea: ${area.toFixed(3)} in²\nWeight (steel 0.2836 lb/in³): ${(vol * 0.2836).toFixed(2)} lb\n` +
    `Bounding box: ${L(box.max[0] - box.min[0])} × ${L(box.max[1] - box.min[1])} × ${L(box.max[2] - box.min[2])}`,
    [{ key: 'ok', label: 'Close', primary: true }], { key: 'modal:PROPERTIES' });
};

/** The browser's right-click menu on a component. */
P.compMenu = function (id) {
  const ground = this.isGrounded(id);
  const shown = this.doc.data.comps?.[id]?.visible !== false;
  // RENDER keeps what sets the picture up: moving, showing, naming, appearances; the model's own edits wait for DESIGN
  if (this.workspace === 'render') {
    return [
      { label: 'Move/Copy…', icon: 'move-copy', action: () => this.runWith('move', [{ kind: 'comp', comp: id, key: `comp:${id}` }]) },
      { label: shown ? 'Hide Component' : 'Show Component', icon: shown ? 'eye-off' : 'eye', action: () => this.setCompVisible(id, !shown) },
      this.doc.isolation ? { label: 'Unisolate', icon: 'eye', action: () => this.unisolate() } : { label: 'Isolate', icon: 'eye', action: () => this.isolateComp(id) },
      { label: 'Rename', icon: 'edit', action: async () => { const n = await promptText('Rename component', 'Name', this.compName(id)); if (n) this.renameComp(id, n); } },
      { label: 'Properties', icon: 'info', action: () => this.compProperties(id) },
      ...this.appearanceMenuItems({ kind: 'comp', id }, [{ kind: 'comp', comp: id, key: `comp:${id}` }]),
    ];
  }
  return [
    // (the active component's own menu has nothing to activate)
    ...(this.doc.activeComp === id ? [] : [{ label: 'Activate Component', icon: 'comp-activate', action: () => this.activateComponent(id) }]),
    { label: 'New Component…', icon: 'comp-new', action: () => this.runCommand('component.new', { parent: id }) },
    { label: 'Move/Copy…', icon: 'move-copy', action: () => this.runWith('move', [{ kind: 'comp', comp: id, key: `comp:${id}` }]) },
    { label: 'Copy', icon: 'copy', key: 'Ctrl+C', action: () => this.copyPicked([{ kind: 'comp', comp: id, key: `comp:${id}` }]) },
    // Paste on a component puts what was copied inside it (a component copied here, as a linked copy)
    ...(this.designClip && !this.isLinkedCopy(id) ? [
      { label: 'Paste', icon: 'paste', key: 'Ctrl+V', action: () => this.pasteClip({ parent: id }) },
      { label: 'Paste New', icon: 'paste', key: 'Ctrl+Shift+V', action: () => this.pasteNew({ parent: id }) },
    ] : []),
    { label: ground ? 'Unground' : 'Ground', icon: ground ? 'unpin' : 'pin', action: () => this.setGround(id, !ground) },
    { label: shown ? 'Hide Component' : 'Show Component', icon: shown ? 'eye-off' : 'eye', action: () => this.setCompVisible(id, !shown) },
    this.doc.isolation ? { label: 'Unisolate', icon: 'eye', action: () => this.unisolate() } : { label: 'Isolate', icon: 'eye', action: () => this.isolateComp(id) },
    { label: 'Rename', icon: 'edit', action: async () => { const n = await promptText('Rename component', 'Name', this.compName(id)); if (n) this.renameComp(id, n); } },
    { label: 'Properties', icon: 'info', action: () => this.compProperties(id) },
    ...this.appearanceMenuItems({ kind: 'comp', id }, [{ kind: 'comp', comp: id, key: `comp:${id}` }]),
    ...(this.compMenu114?.(id) || []), // 0.113.0 c114j: a linked design's Get Latest / Break Link
    ...(this.instanceConfigItems?.(id) || []), // 0.113.0 c114c: an inserted configured design: its configurations
    { sep: true },
    { label: 'Delete Component', icon: 'trash', action: () => this.deleteComponents([id]) },
  ];
};
