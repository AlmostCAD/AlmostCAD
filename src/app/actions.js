// App-level actions used by the browser, timeline, menus and keyboard (installed onto App.prototype).
import * as THREE from 'three';
import { App } from './App.js';
import { uid } from '../core/events.js';
import { toast, ask, promptText, modal, h } from '../ui/dom.js';
import { host } from '../io/host.js';
import { editorFactory, RedefineSketchPlaneCmd } from '../commands/sketch.js';
import { frameMatrix, sketchColors } from '../sketch/render.js';
import { sketchBBox } from '../sketch/model.js';
import { materialById } from '../parts/materials.js';
import { GRAPHICS_PRESETS, DISPLAY_ENVIRONMENTS, QUALITY_EFFECTS, EFFECT_KEYS } from '../render/display.js';

const P = App.prototype;

P.editSketch = async function (id) {
  if (this.sketch?.feature.id === id) return;
  // removed later with its component: there is nothing to edit at the marker
  const by = this.regen.dropped?.get(id);
  if (by) {
    const f = this.doc.feature(id), r = this.doc.feature(by);
    toast(`${f?.name || 'That sketch'} was deleted with its component (${r?.name || 'a later step'}): roll the history marker back before that step to edit it`, 'info', 6000);
    return;
  }
  await this.cancelCommand();
  await this.enterSketchMode(id, editorFactory);
  this.sketch.lookAt(true);
};

P.editFeature = async function (id) {
  const f = this.doc.feature(id);
  if (!f) return;
  if (f.type === 'sketch') return this.editSketch(id);
  // linked copies (#88): a copy and the placement Paste New gives have nothing to edit
  if (f.type === 'link') { toast(`${f.name} is a linked copy: move it with Move/Copy, or change the component it shows (every copy follows)`, 'info', 5000); return; }
  if (f.type === 'move' && f.place) { toast(`${f.name} puts what was pasted where it was copied from: move it with a Move/Copy of its own`, 'info', 5000); return; }
  const def = [...this.cmds.values()].find((c) => c.edits === f.type && (!c.editsWhen || c.editsWhen(f)));
  if (!def) { toast(`Editing ${f.type} features is not available`, 'warn'); return; }
  if (this.mode === 'sketch') await this.exitSketchMode(true);
  await this.cancelCommand();
  await def.run(this, { edit: f });
};

P.featureMenu = function (f, ids = [f.id]) {
  const doc = this.doc;
  const idx = doc.featureIndex(f.id);
  const items = [
    { label: f.type === 'sketch' ? 'Edit Sketch' : 'Edit Feature', icon: 'edit', action: () => this.editFeature(f.id) },
  ];
  // (0.103.0) Redefine Sketch Plane: put a sketch (one whose face is gone, too) on another plane or face
  if (f.type === 'sketch') items.push({ label: 'Redefine Sketch Plane', icon: 'sketch-redefine', action: () => this.redefineSketchPlane(f.id) });
  const prof = f.profiles?.[0]?.sketch;
  if (prof) items.push({ label: 'Edit Profile Sketch', icon: 'sketch-create', action: () => this.editSketch(prof) });
  // (0.103.0) Review Warning on a step marked yellow or red: its message in the lower right
  const st = this.regen?.status.get(f.id);
  if ((st?.status === 'warn' || st?.status === 'error') && st.message) items.push({ label: 'Review Warning', icon: 'warning', action: () => this.reviewWarning(f.id) });
  items.push(...(this.featureMenu114?.(f) || [])); // 0.113.0 c114j: Get Latest, Break Link, Dissolve, contact sets
  items.push(
    { label: 'Rename', icon: 'edit', action: async () => { const n = await promptText('Rename feature', 'Name', f.name); if (n) await this.commit('Rename', () => { f.name = n; }, idx); } },
    { label: f.suppressed ? 'Unsuppress Features' : 'Suppress Features', icon: 'eye-off', action: () => this.suppressFeatures(ids, !f.suppressed) },
    { label: 'Roll History Marker Here', icon: 'tl-marker', action: async () => { doc.setMarker(idx + 1); doc.dirty = true; await this.regenerate(Math.min(idx, doc.marker)); } },
    { sep: true },
    { label: 'Delete', icon: 'trash', action: () => this.deleteFeatures(ids) },
  );
  return items;
};

/**
 * (0.103.0) Review Warning (from a yellow or red step's right-click): the step's message in the lower right, where
 * the toasts are - what is gone or found twice over, said with what made it - and the step picked in the timeline. 8 s,
 * as long as AlmostCAD's longest toasts; the step's tooltip shows it for as long as it is pointed at. Edit Feature (or a
 * double-click) is where a missing pick is picked again.
 */
P.reviewWarning = function (id) {
  const st = this.regen?.status.get(id);
  if (!st?.message) return null;
  if (this.timeline) { this.timeline.selected = new Set([id]); this.timeline.render(); }
  // a toast keeps no line breaks: a message of several lines (the kernel's own notes) runs on as sentences
  const text = st.message.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => (/[.!?]$/.test(x) || !st.message.includes('\n') ? x : `${x}.`)).join(' ');
  toast(text, st.status === 'error' ? 'error' : 'warn', 8000);
  return text;
};

/**
 * (0.103.0) MODIFY > Compute All (Ctrl+B): every step of the timeline worked out again from the first; one
 * toast says how many turned yellow or red, and the first of them is picked in the timeline. -> { warnings, errors }.
 */
P.computeAll = async function () {
  if (this.mode === 'sketch') await this.exitSketchMode(true);
  await this.cancelCommand();
  await this.regenerate(0, { full: true });
  let warnings = 0, errors = 0, first = null;
  for (const f of this.doc.activeFeatures()) {
    const s = this.regen.status.get(f.id)?.status;
    if (s === 'warn') warnings++;
    if (s === 'error') errors++;
    if ((s === 'warn' || s === 'error') && !first) first = f;
  }
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const said = [warnings ? count(warnings, 'warning', 'warnings') : '', errors ? count(errors, 'error', 'errors') : ''].filter(Boolean).join(', ');
  toast(`Compute All: ${said || 'no warnings or errors'}`, errors ? 'error' : warnings ? 'warn' : 'ok', 5000);
  if (first && this.timeline) { this.timeline.selected = new Set([first.id]); this.timeline.render(); this.emit('timelineSelect', [first.id]); }
  return { warnings, errors, first: first?.id || null };
};

/**
 * (0.103.0) Redefine Sketch Plane (from a sketch's right-click in the timeline or the browser): its dialog, one
 * box for the new plane; OK puts the sketch there (one undo step) and the steps after it rebuild.
 */
P.redefineSketchPlane = async function (id) {
  const f = id && this.doc.feature(id);
  if (!f || f.type !== 'sketch') { toast('Right-click a sketch in the timeline or the browser, then pick Redefine Sketch Plane', 'info'); return; }
  if (this.mode === 'sketch') await this.exitSketchMode(true);
  await this.cancelCommand();
  const def = this.cmds.get('sketch.redefine') || { id: 'sketch.redefine', label: 'Redefine Sketch Plane', icon: 'sketch-redefine' };
  await new RedefineSketchPlaneCmd(this, def, this.doc.feature(id)).start();
};

P.suppressFeatures = async function (ids, v) {
  const first = Math.min(...ids.map((id) => this.doc.featureIndex(id)));
  await this.commit(v ? 'Suppress' : 'Unsuppress', (doc) => { for (const id of ids) { const f = doc.feature(id); if (f) f.suppressed = v; } }, first);
};

P.deleteFeatures = async function (ids) {
  const doc = this.doc;
  if (this.sketch && ids.includes(this.sketch.feature.id)) await this.exitSketchMode(true);
  // warn about dependents (features using what these made) and about features in a component these made (0.9)
  const re = refPattern(ids);
  const rest = doc.features.filter((f) => !ids.includes(f.id));
  const dep = rest.filter((f) => re.test(JSON.stringify({ ...f, id: null, comp: null })));
  const inside = rest.filter((f) => !dep.includes(f) && f.comp && ids.some((i) => f.comp.startsWith(`${i}#`)));
  if (dep.length || inside.length) {
    const why = [
      dep.length ? `${dep.map((f) => f.name).join(', ')} depend on the selection and will show errors.` : '',
      inside.length ? `${inside.map((f) => f.name).join(', ')} ${inside.length === 1 ? 'is' : 'are'} in a component it makes and will go to the top level.` : '',
    ].filter(Boolean).join(' ');
    const r = await ask('Delete', `${why} Delete anyway?`, [{ key: 'ok', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }]);
    if (r !== 'ok') return;
  }
  const first = Math.min(...ids.map((id) => doc.featureIndex(id)));
  await this.commit('Delete', (d) => { for (const id of ids) d.removeFeature(id); }, Math.max(0, first));
  this.emit('timelineSelect', []);
};

/**
 * A pattern for a reference to any of these features: the id, a body / sketch item it produced (`<id>~n`) or a
 * component it made (`<id>#k`, which the features in that component name as theirs).
 */
function refPattern(ids) {
  const alt = ids.map((i) => i.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`"(?:${alt})["~#]`);
}

/** True when feature `a` references feature `b` (or lives in a component `b` made). */
function references(a, b) {
  return refPattern([b.id]).test(JSON.stringify({ ...a, id: null }));
}

/**
 * Why a timeline drop of feature `id` at slot `toIndex` must be refused (a feature cannot move before something it
 * uses, nor after something that uses it), or null when the reorder is allowed.
 */
P.reorderBlocker = function (id, toIndex) {
  const feats = this.doc.features;
  const from = this.doc.featureIndex(id);
  if (from < 0) return null;
  const f = feats[from];
  const to = toIndex > from ? toIndex - 1 : toIndex;
  if (to < from) {
    for (let k = from - 1; k >= to; k--) if (references(f, feats[k])) return `${f.name} uses ${feats[k].name}, so it cannot move before it`;
  } else {
    for (let k = from + 1; k <= to; k++) if (references(feats[k], f)) return `${feats[k].name} uses ${f.name}, so ${f.name} cannot move after it`;
  }
  return null;
};

P.reorderFeature = async function (id, toIndex) {
  const doc = this.doc;
  const from = doc.featureIndex(id);
  if (from < 0) return false;
  const why = this.reorderBlocker(id, toIndex);
  if (why) { toast(why, 'warn'); this.timeline?.render(); return false; }
  await this.commit('Reorder', (d) => d.moveFeature(id, toIndex), Math.max(0, Math.min(from, toIndex)));
  return true;
};

P.bodyMenu = function (bodyId) {
  const st = this.doc.bodyState(bodyId);
  return [
    // first item: Move/Copy with the bodies (the picked ones when the clicked one is among them)
    { label: 'Move/Copy…', icon: 'move-copy', action: () => this.runWith('move', this.menuBodies(bodyId).map((id) => ({ kind: 'body', bodyId: id }))) },
    // Copy (Ctrl+C): the bodies with the steps that make them, to paste here or in another design
    ...(this.workspace === 'design' ? [{ label: 'Copy', icon: 'copy', key: 'Ctrl+C', action: () => this.copyPicked(this.menuBodies(bodyId).map((id) => ({ kind: 'body', bodyId: id }))) }] : []),
    { label: st.visible === false ? 'Show Body' : 'Hide Body', icon: st.visible === false ? 'eye' : 'eye-off', action: () => this.setBodiesVisible([bodyId], st.visible === false) },
    { label: 'Isolate', icon: 'eye', action: () => this.isolate([bodyId]) },
    { label: 'Show All', icon: 'eye', action: () => this.setBodiesVisible([...this.vp.bodies.keys()], true) },
    { label: 'Rename', icon: 'edit', action: async () => { const n = (await promptText('Rename body', 'Name', st.name))?.trim(); if (n && n !== st.name) this.editState('Rename body', (doc) => { doc.bodyState(this.bodyRoot(bodyId)).name = n; }); } },
    { label: 'Properties', icon: 'info', action: () => this.bodyProperties(bodyId) },
    { label: 'Physical Material…', icon: 'material', action: () => this.runWith('material', this.menuBodies(bodyId).map((id) => ({ kind: 'body', bodyId: id }))) },
    // Appearance… with the bodies (the picked ones when the clicked one is among them); Remove Appearance Override: the
    // clicked body's own (and its faces')
    ...this.appearanceMenuItems({ kind: 'body', id: bodyId }, this.menuBodies(bodyId).map((id) => ({ kind: 'body', bodyId: id }))),
    // RENDER keeps what sets the picture up (Render workspace): the model's own edits wait for DESIGN
    ...(this.workspace === 'render' ? [] : [
      { label: 'Export STEP…', icon: 'export-step', action: () => this.runCommand('export.step', { ids: [bodyId] }) },
      ...this.bodyMenuExtras.flatMap((fn) => { try { return fn(bodyId, this.bodyList?.find((b) => b.id === bodyId)) || []; } catch { return []; } }),
      // components (0.9): bodies as components of their own, or into another component — the bodies picked when the
      // clicked one is among them, else the clicked one
      { label: 'Create Components from Bodies', icon: 'comp-from-bodies', action: () => this.componentsFromBodies(this.menuBodies(bodyId)) },
      { label: 'Move to Component…', icon: 'comp-assign', action: () => this.runWith('component.assign', this.menuBodies(bodyId).map((id) => ({ kind: 'body', bodyId: id }))) },
      // anchors: ride on another body, or stop riding
      { label: 'Anchor To…', icon: 'anchor', action: () => this.anchorBodies(bodyId) },
      ...(this.anchorOf(bodyId) ? [{ label: 'Release Anchor', icon: 'anchor-release', action: () => this.releaseAnchors([bodyId]) }] : []),
      { sep: true },
      { label: 'Delete Body', icon: 'trash', action: () => this.deleteBodies([bodyId]) },
    ]),
  ];
};

P.setBodiesVisible = function (ids, v) {
  for (const id of ids) { this.doc.bodyState(id).visible = v; this.vp.setBodyVisible(id, this.bodyShown(id)); }
  this.doc.dirty = true; this.setTitle();
  this.emit('display');
  this.configAfterEdit?.(); // 0.113.0 c114c: a configured body's eye
};
P.isolate = function (ids) {
  for (const id of this.vp.bodies.keys()) { const v = ids.includes(id); this.doc.bodyState(id).visible = v; this.vp.setBodyVisible(id, this.bodyShown(id)); }
  this.doc.dirty = true; this.setTitle();
  this.emit('display');
};

/** The body a body rides on (its anchor), while that body exists; null when it rides on nothing. */
P.anchorOf = function (bodyId) {
  const a = this.bodyList?.find((b) => b.id === bodyId)?.anchor;
  return a && this.vp.bodies.has(a) ? a : null;
};

/** The bodies a body-menu item for several bodies acts on: the picked bodies when the clicked one is among them. */
P.menuBodies = function (bodyId) {
  const picked = [...new Set(this.selection.filter((s) => s.kind === 'body' && s.bodyId).map((s) => s.bodyId))];
  return picked.length > 1 && picked.includes(bodyId) ? picked : [bodyId];
};

/**
 * Run a command on these picks (a menu's item): a command still open is cancelled first, since its cleanup clears the
 * selection the new one would start from.
 */
P.runWith = async function (id, items) {
  if (this.command) await this.cancelCommand();
  this.setSelection(items);
  await this.runCommand(id);
};

/** Anchor To… from a body's menu: the Anchor dialog with that body in Bodies (the menu acts on the body clicked). */
P.anchorBodies = async function (bodyId) {
  await this.runWith('anchor', [{ kind: 'body', bodyId }]);
};

/** Release Anchor: from here on the bodies ride on nothing (one Release Anchor feature, no dialog). */
P.releaseAnchors = async function (ids) {
  await this.commit('Release Anchor', (doc) => {
    doc.addFeature({ id: uid('anchor'), type: 'anchor', name: doc.nextName('ReleaseAnchor'), parts: ids, to: null, release: true });
  }, this.doc.marker);
};

P.deleteBodies = async function (ids) {
  await this.commit('Delete body', (doc) => {
    doc.addFeature({ id: uid('remove'), type: 'remove', name: doc.nextName('Remove'), bodies: ids });
  }, this.doc.marker);
  this.setSelection([]);
};

P.bodyProperties = async function (bodyId) {
  const r = await this.kernel.call('massProps', { index: this.doc.marker - 1, bodyId });
  const L = (v) => this.fmtLen(v);
  const st = this.doc.bodyState(bodyId);
  const b = r.bbox;
  // the weight of its physical material, else as steel
  const m = materialById(this.doc.materialOf(bodyId));
  const weight = m ? `Material: ${m.name}\nWeight (${m.density} lb/in³): ${(r.volume * m.density).toFixed(2)} lb` : `Weight (steel 0.2836 lb/in³): ${(r.volume * 0.2836).toFixed(2)} lb`;
  const text = `Volume: ${r.volume.toFixed(4)} in³\nArea: ${r.area.toFixed(3)} in²\n${weight}\n` +
    `Bounding box: ${L(b.max[0] - b.min[0])} × ${L(b.max[1] - b.min[1])} × ${L(b.max[2] - b.min[2])}\n` +
    `Center of mass: ${r.center.map((v) => L(v)).join(', ')}`;
  // (0.118.0) Part Number: identical bodies with one share a row in the parts list and the bill of materials (a copy
  // keeps its source's until given its own)
  const pn0 = this.doc.partNumberOf(bodyId);
  const inp = h('input', { class: 'inp', value: pn0, placeholder: 'None', 'aria-label': 'Part Number' });
  inp.title = 'Bodies with the same part number are one row in the parts list and the bill of materials';
  const save = () => {
    const v = inp.value.trim();
    if (v === pn0) return;
    this.editState(v ? 'Set part number' : 'Clear part number', (doc) => { doc.bodyState(this.bodyRoot(bodyId)).pn = v; });
  };
  await new Promise((resolve) => {
    const m = modal({
      title: `${st.name} — Properties`, key: 'modal:PROPERTIES', width: 420,
      body: [h('div', { style: { whiteSpace: 'pre-wrap', lineHeight: '1.5' } }, text), h('div', { class: 'drow' }, h('label', null, 'Part Number'), inp)],
      buttons: [{ label: 'OK', primary: true, action: save }, { label: 'Cancel' }],
      onClose: resolve,
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); m.close(); } });
  });
};

P.lookAtSketch = function (id) {
  const sd = this.regen.sketches.get(id);
  const f = this.doc.feature(id);
  if (!sd || !f) return;
  this.vp.nav.setView(new THREE.Vector3(...sd.frame.n), new THREE.Vector3(...sd.frame.y), { face: true });
  const bb = sketchBBox(f.sk);
  if (bb) {
    const M = frameMatrix(sd.frame);
    const box = new THREE.Box3().setFromPoints([new THREE.Vector3(bb.min[0], bb.min[1], 0).applyMatrix4(M), new THREE.Vector3(bb.max[0], bb.max[1], 0).applyMatrix4(M)]);
    this.vp.fitBox(box);
  }
};

P.saveNamedView = async function () {
  const name = await promptText('Named view', 'Name', `View${this.doc.data.namedViews.length + 1}`);
  if (!name) return;
  const nav = this.vp.nav;
  const view = { name, q: nav.quaternion().toArray(), target: nav.target.toArray(), dist: nav.dist, ortho: nav.orthoNow };
  this.editState('New named view', (doc) => { doc.data.namedViews.push(view); });
};
P.restoreView = function (v) {
  const nav = this.vp.nav;
  nav.setQuaternion(new THREE.Quaternion().fromArray(v.q));
  nav.target.fromArray(v.target);
  nav.dist = v.dist;
  nav.orthoNow = !!v.ortho;
  nav.changed();
};

P.setVisualStyle = function (mode) {
  this.visualStyle = mode;
  // RENDER draws without edge lines whatever DESIGN's style is: the setting waits for DESIGN (renderWs puts it back)
  if (this.renderWs?.active) return;
  const vp = this.vp;
  vp.visualStyle = mode;
  for (const b of vp.bodies.values()) {
    b.edges.visible = mode !== 'shaded';
    b.mesh.visible = mode !== 'wireframe';
  }
  vp.realistic?.shadow.markDirty();   // Wireframe has no faces to shade the ground
  vp.requestRender();
};

/** The ground grid on or off (Display Settings > Ground Grid, Grid and Snaps > Layout Grid), saved. */
P.setGroundGrid = function (on) {
  // RENDER shows no grid: the setting is DESIGN's and waits for it
  this.vp.showGrid = this.renderWs?.active ? false : !!on;
  this.prefs.showGrid = !!on;
  this.savePrefs();
  this.vp.requestRender();
};

/** Display Settings > Camera: 'orthographic' | 'perspective' | 'perspectiveOrtho' (saved; the ViewCube's menu ticks it too). */
P.setCamera = function (mode) {
  const nav = this.vp.nav;
  // RENDER's camera is the scene's (Scene Settings): DESIGN's setting is kept for DESIGN
  if (this.renderWs?.active) { this.prefs.camera = mode; this.savePrefs(); return; }
  nav.prefs.camera = mode;
  this.prefs.camera = mode;
  nav.orthoNow = false;
  this.viewcube?.setCameraMode(mode);
  nav.changed();
  this.savePrefs();
};

// ------------------------------------------------------------------ prefs / theme
P.applyPrefs = function () {
  const p = this.prefs;
  const nav = this.vp.nav;
  nav.prefs.scheme = p.navScheme;
  nav.prefs.orbit = p.orbit;
  nav.prefs.pivot = p.cameraPivot;
  nav.prefs.reverseZoom = p.reverseZoom;
  nav.prefs.camera = p.camera;
  nav.prefs.animate = p.animateViews;
  nav.prefs.glide = p.glide;
  nav.prefs.fov = p.fov || 30;
  this.vp.showGrid = p.showGrid !== false;
  this.vp.setLook(this.viewLook());
  this.applyTheme();
  this.viewcube?.setCameraMode(p.camera);
  nav.changed();
  this.setupAutosave();
  this.emit('prefs', p);
};

P.applyTheme = function () {
  const pref = this.prefs.theme;
  let theme = pref;
  if (pref === 'device') theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  this.theme = theme;
  document.documentElement.dataset.theme = theme;
  this.vp.setTheme(theme);
  this.viewcube?.setTheme(theme === 'light' ? 'light' : 'dark');
  this.sketchLayer?.rebuild();
  if (this.sketch) { this.sketch.colors = sketchColors(theme); this.sketch.render(); }
  this.emit('theme', theme);
};

P.savePrefs = function () { host.setPrefs(this.prefs).catch?.(() => {}); };

// ------------------------------------------------------------------ Display Settings: Graphics Preset, Environment, Effects
/** The look the prefs ask for: {preset, environment, effects} (Quality: its fixed effects; Custom: the prefs' own). */
P.lookState = function () {
  const p = this.prefs;
  const preset = GRAPHICS_PRESETS.some((g) => g.id === p.graphicsPreset) ? p.graphicsPreset : 'performance';
  const environment = DISPLAY_ENVIRONMENTS.some((e) => e.id === p.environment) ? p.environment : 'photoBooth';
  const custom = { ...QUALITY_EFFECTS };
  for (const k of EFFECT_KEYS) if (typeof p.effects?.[k] === 'boolean') custom[k] = p.effects[k];
  return { preset, environment, effects: preset === 'custom' ? custom : { ...QUALITY_EFFECTS } };
};

/** The look the view draws now: RENDER's scene in the RENDER workspace, else Display Settings' look. */
P.viewLook = function () {
  return this.renderWs?.active ? this.renderWs.look() : this.lookState();
};

P.applyLook = function () {
  this.vp.setLook(this.viewLook());
  this.savePrefs();
  this.emit('look', this.lookState());
};

/** Display Settings > Graphics Preset. */
P.setGraphicsPreset = function (id) {
  if (!GRAPHICS_PRESETS.some((g) => g.id === id)) throw new Error(`Unknown graphics preset "${id}"`);
  this.prefs.graphicsPreset = id;
  this.applyLook();
};

/** Display Settings > Environment (used by Quality and Custom). */
P.setEnvironment = function (id) {
  if (!DISPLAY_ENVIRONMENTS.some((e) => e.id === id)) throw new Error(`Unknown environment "${id}"`);
  this.prefs.environment = id;
  this.applyLook();
};

/** Display Settings > Effects: one effect on or off. From Quality it becomes Custom (Quality's effects with that change). */
P.setEffect = function (key, on) {
  if (!EFFECT_KEYS.includes(key)) throw new Error(`Unknown effect "${key}"`);
  const cur = this.lookState();
  if (cur.preset === 'performance') throw new Error('Effects belong to the Quality and Custom graphics presets: set one first.');
  this.prefs.effects = { ...cur.effects, [key]: !!on };
  this.prefs.graphicsPreset = 'custom';
  this.applyLook();
};

// P.setupAutosave: the recovery copies' timer, in src/app/recovery.js
