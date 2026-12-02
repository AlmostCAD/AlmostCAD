// timeline: feature icons in order, drag-able history marker, reorder by drag,
// double-click to edit, right-click menu, playback controls.
import { h, iconEl, showMenu, tooltip } from './dom.js';
import { followPointer } from './pointerdrag.js';

const TL_ICON = {
  sketch: 'tl-sketch', extrude: 'tl-extrude', revolve: 'tl-revolve', sweep: 'tl-sweep', loft: 'tl-loft', fillet: 'tl-fillet',
  chamfer: 'tl-chamfer', shell: 'tl-shell', hole: 'tl-hole', combine: 'tl-combine', mirror: 'tl-mirror', pattern: 'tl-pattern',
  move: 'tl-move', anchor: 'tl-anchor', joint: 'tl-joint', anchorRelease: 'tl-anchor-release', component: 'tl-component', assign: 'tl-comp-assign', link: 'tl-link', maxis: 'tl-maxis', part: 'tl-part', mcm: 'tl-mcm', cplane: 'tl-plane', caxis: 'tl-axis', presspull: 'tl-extrude', remove: 'tl-delete', import: 'tl-import',
  primitive: 'tl-extrude', coil: 'tl-coil', smFlange: 'tl-flange', smContour: 'tl-flange', smHem: 'tl-flange', smBend: 'tl-bend',
  smConvert: 'tl-flange', smRip: 'tl-generic', smCorner: 'tl-corner', smUnfold: 'tl-unfold', smRefold: 'tl-unfold', frame: 'tl-frame', frameop: 'tl-frame', duct: 'tl-duct',
  frameMiter: 'fr-miter', frameTrimTo: 'fr-trim-extend', frameTrimFace: 'fr-trim-extend', frameNotch: 'fr-notch', frameLength: 'fr-lengthen',
  framePlate: 'fr-baseplate', frameGusset: 'fr-gusset',
};
// --- 0.113.0 c113f ---
// the 0.113.0 steps' icons and words (src/commands/f113.js)
Object.assign(TL_ICON, { thread: 'tl-thread', draft: 'tl-draft', scale: 'tl-scale', offsetface: 'tl-offset-face', replaceface: 'tl-replace-face', splitface: 'tl-split-face', splitbody: 'tl-split-body' });
const F113_DESC = {
  thread: 'Thread', draft: 'Draft', scale: 'Scale', offsetface: 'Offset face', replaceface: 'Replace face', splitface: 'Split face', splitbody: 'Split body',
  // (c113p) the new shapes and construction points
  pipe: 'Pipe', sphere: 'Sphere', torus: 'Torus', rib: 'Rib', web: 'Web', emboss: 'Emboss', thicken: 'Thicken', cpoint: 'Construction point',
  // (0.114.0) the assembly round's steps and the file formats round's
  jorigin: 'Joint origin', rigidgroup: 'Rigid group', motionlink: 'Motion link', contactset: 'Contact set', xref: 'Linked design', derive: 'Derive',
  meshsolid: 'Convert mesh', part: 'Library part',
  form: 'Form', // 0.113.0 c119t
};
/** (0.114.0) The words of a step whose words depend on it (a constraint's kind, an inserted file's format). */
const descOf = (f) => (f.type === 'aconstraint' ? `${f.ctype === 'center' ? 'Center' : 'Tangent'} constraint`
  : f.type === 'mesh' ? `Mesh${f.fileName ? ` – ${f.fileName}` : ''}`
    : f.type === 'import' ? `Inserted ${(f.format || 'step').toUpperCase()} file${f.fileName ? ` – ${f.fileName}` : ''}` : null);

// --- 0.113.0 c118f --- the surface steps' words (their icons come through app.timelineIconFor)
export function addStepWords(map) { Object.assign(F113_DESC, map); }
// --- end 0.113.0 c118f ---
// --- 0.113.0 c113p --- the new steps' icons (a pattern on a path its own)
Object.assign(TL_ICON, { form: 'tl-form' }); // 0.113.0 c119t: the Form step
Object.assign(TL_ICON, { pipe: 'tl-pipe', sphere: 'tl-sphere', torus: 'tl-torus', rib: 'tl-rib', web: 'tl-web', emboss: 'tl-emboss', thicken: 'tl-thicken', cpoint: 'tl-point' });
/** A step's own icon where its type alone does not say it (a pattern on a path). */
const tlIconOf = (f) => (f.type === 'pattern' && f.kind === 'path' ? 'tl-pattern-path' : null);
// --- end 0.113.0 c113p ---
// --- 0.113.0 c114j --- the assembly upgrades' steps
Object.assign(TL_ICON, { jorigin: 'tl-joint-origin', aconstraint: 'tl-constrain', rigidgroup: 'tl-rigid-group', motionlink: 'tl-motion-link', contactset: 'tl-contact-set', xref: 'tl-insert-design', derive: 'tl-derive' });
// --- end 0.113.0 c114j ---
TL_ICON.decal = 'tl-decal'; // --- 0.113.0 c115r ---
// --- 0.113.0 c117g --- a generative design outcome brought into the design
Object.assign(TL_ICON, { genshape: 'tl-generative' });
F113_DESC.genshape = 'Generative outcome';
// --- end 0.113.0 c117g ---

export class TimelinePanel {
  constructor(app) {
    this.app = app;
    this.el = app.ui.timeline;
    this.selected = new Set();
    app.on('regen', () => this.render());
    app.on('docLoaded', () => this.render());
    app.on('mode', () => this.render());
    // selecting anything else (viewport, browser) ends a timeline selection, so Delete acts on what was picked last
    app.on('selection', (items, meta) => {
      if (meta?.origin === 'timeline' || !items?.length || !this.selected.size) return;
      this.selected.clear();
      this.render();
    });
    this.build();
  }

  build() {
    const app = this.app;
    const ctrl = (icon, title, fn) => { const b = h('button', { class: 'tl-ctrl', onclick: fn }, iconEl(icon)); tooltip(b, { title }); return b; };
    this.ctrls = h('div', { class: 'tl-ctrls' },
      ctrl('tl-first', 'Move to beginning', () => this.setMarker(0)),
      ctrl('tl-prev', 'Move to previous step', () => this.setMarker(app.doc.marker - 1)),
      ctrl('tl-play', 'Move to next step', () => this.setMarker(app.doc.marker + 1)),
      ctrl('tl-last', 'Move to end', () => this.setMarker(app.doc.features.length)));
    this.track = h('div', { class: 'tl-track' });
    this.gear = h('button', { class: 'tl-gear', onclick: (e) => showMenu([
      { label: 'Delete Timeline (keep geometry)', icon: 'trash', disabled: true },
      { label: 'Capture Design History', checked: true, disabled: true },
    ], { anchor: this.gear, align: 'right' }) }, iconEl('gear'));
    this.el.append(this.ctrls, this.track, this.gear);
  }

  async setMarker(n) {
    const app = this.app;
    if (app.mode === 'sketch') await app.exitSketchMode(true);
    if (app.mode === 'form' && !(await app.exitFormMode(true))) return; // 0.113.0 c119t
    n = Math.max(0, Math.min(n, app.doc.features.length));
    if (n === app.doc.marker) return;
    const from = Math.min(n, app.doc.marker);
    app.doc.setMarker(n);
    app.doc.dirty = true;
    await app.regenerate(from);
  }

  render() {
    const app = this.app, doc = app.doc;
    this.track.innerHTML = '';
    const feats = doc.features;
    const mk = () => {
      const m = h('div', { class: 'tl-marker', title: 'History marker (drag to roll back)' });
      m.addEventListener('pointerdown', (e) => this.dragMarker(e));
      return m;
    };
    // while a component is active, the steps of the others dim
    const act = doc.activeComp && app.compById?.(doc.activeComp) ? app.compSubtree(doc.activeComp) : null;
    const other = (f) => act && !act.has(app.compOfFeature(f)) && !(f.type === 'component' && (f.comps || []).some((_, k) => act.has(`${f.id}#${k}`)));
    feats.forEach((f, i) => {
      if (i === doc.marker) this.track.append(mk());
      const st = app.regen.status.get(f.id);
      const cls = ['tl-item'];
      if (i >= doc.marker) cls.push('rolled');
      if (f.suppressed) cls.push('suppressed');
      if (st?.status === 'error') cls.push('error');
      if (st?.status === 'warn') cls.push('warn');
      if (this.selected.has(f.id)) cls.push('selected');
      if (other(f)) cls.push('other');
      if (app.sketch?.feature.id === f.id) cls.push('selected');
      const it = h('div', { class: cls.join(' '), dataset: { id: f.id } }, iconEl(this.app.timelineIconFor?.(f) || tlIconOf(f) || TL_ICON[f.type === 'anchor' && f.release ? 'anchorRelease' : f.type] || 'tl-generic'));
      tooltip(it, () => ({ title: f.name, desc: st?.message || featureDesc(f) }));
      it.addEventListener('click', (e) => {
        if (e.ctrlKey || e.shiftKey) { if (this.selected.has(f.id)) this.selected.delete(f.id); else this.selected.add(f.id); }
        else { this.selected = new Set([f.id]); }
        this.render();
        app.emit('timelineSelect', [...this.selected]);
      });
      it.addEventListener('dblclick', () => app.editFeature(f.id));
      it.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!this.selected.has(f.id)) { this.selected = new Set([f.id]); this.render(); }
        showMenu(app.featureMenu(f, [...this.selected]), { x: e.clientX, y: e.clientY });
      });
      it.addEventListener('pointerdown', (e) => { if (e.button === 0) this.dragItem(e, f, it); });
      this.track.append(it);
    });
    if (doc.marker >= feats.length) this.track.append(mk());
    // keep the marker in view
    const m = this.track.querySelector('.tl-marker');
    if (m) m.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /** Drag the history marker. */
  dragMarker(e) {
    e.preventDefault();
    const items = [...this.track.querySelectorAll('.tl-item')];
    const marker = e.currentTarget;
    let target = this.app.doc.marker;
    const move = (ev) => {
      // index = number of items whose center is left of the pointer
      let n = 0;
      for (const it of items) { const r = it.getBoundingClientRect(); if (ev.clientX > r.left + r.width / 2) n++; }
      target = n;
      // visually move the marker
      const ref = items[n] || null;
      if (ref) this.track.insertBefore(marker, ref); else this.track.append(marker);
      items.forEach((it, i) => it.classList.toggle('rolled', i >= n));
    };
    // window listeners: moving the marker element in the track drops its pointer capture; a lost press (pointercancel,
    // the window losing focus) puts the marker back where it was, a failed roll is said and the row drawn again (0.112)
    followPointer({
      move,
      up: async () => { try { await this.setMarker(target); } catch (err) { this.render(); throw err; } },
      cancel: () => this.render(),
    });
  }

  /** Drag a feature to reorder. */
  dragItem(e, f, el) {
    const x0 = e.clientX;
    let dragging = false, drop = null, toIndex = -1;
    const items = [...this.track.querySelectorAll('.tl-item')];
    const move = (ev) => {
      if (!dragging && Math.abs(ev.clientX - x0) < 6) return;
      if (!dragging) { dragging = true; el.classList.add('dragging'); drop = h('div', { class: 'tl-drop' }); }
      let n = 0;
      for (const it of items) { const r = it.getBoundingClientRect(); if (ev.clientX > r.left + r.width / 2) n++; }
      toIndex = n;
      const ref = items[n] || null;
      if (ref) this.track.insertBefore(drop, ref); else this.track.append(drop);
      // A drop is refused before a feature this one uses (or after one that uses it): show it as not allowed
      const why = this.app.reorderBlocker?.(f.id, n);
      drop.classList.toggle('bad', !!why);
      drop.title = why || '';
      el.style.cursor = why ? 'not-allowed' : '';
    };
    const settle = () => { drop?.remove(); el.classList.remove('dragging'); el.style.cursor = ''; };
    const up = async () => {
      if (!dragging) return;
      settle();
      const from = this.app.doc.featureIndex(f.id);
      if (toIndex === from || toIndex === from + 1) { this.render(); return; }
      try { await this.app.reorderFeature(f.id, toIndex); } catch (err) { this.render(); throw err; }
    };
    // a lost press (pointercancel, the window losing focus) drops nothing: the row as it was (0.112)
    followPointer({ move, up, cancel: () => { if (dragging) { settle(); this.render(); } } });
  }
}

function featureDesc(f) {
  return {
    sketch: 'Sketch', extrude: 'Extrude', revolve: 'Revolve', fillet: 'Fillet', chamfer: 'Chamfer', shell: 'Shell', hole: 'Hole',
    combine: 'Combine', mirror: 'Mirror', pattern: 'Pattern', move: 'Move/Copy', anchor: f.release ? 'Release anchor' : 'Anchor', cplane: 'Construction plane', caxis: 'Construction axis',
    component: (f.comps || []).length > 1 ? 'Components from bodies' : 'New component', assign: 'Move to component', link: 'Linked copy (Paste)',
    smFlange: f.profiles?.length ? 'Sheet metal base flange' : 'Sheet metal flange', smContour: 'Contour flange', smHem: 'Hem', smBend: 'Bend',
    smRip: 'Rip', smCorner: 'Corner closure', smConvert: 'Convert to sheet metal', smUnfold: 'Unfold', smRefold: 'Refold',
    frame: `Frame – ${f.section?.name || 'members'}`, frameMiter: 'Frame miter', frameTrimTo: 'Trim to member', frameTrimFace: 'Trim/extend to face',
    frameNotch: 'Notch', frameLength: 'Lengthen/shorten', framePlate: 'Base plate / end cap', frameGusset: 'Gusset',
    duct: `Duct fitting${f.fit ? ` – ${f.fit}` : ''}`,
  }[f.type] || (f.type === 'pattern' && f.kind === 'path' ? 'Pattern on path' : F113_DESC[f.type]) || descOf(f) || f.type;
}
