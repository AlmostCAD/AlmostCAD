// BROWSER tree: document settings, named views, origin, construction, sketches, bodies.
import { h, iconEl, showMenu, promptText, toast } from './dom.js';
import { compItem, samePick } from '../app/selection.js';
import * as THREE from 'three';
import { partSection } from '../parts/sections.js'; // (c119w: not the catalog's tables)
import { configBrowserRow } from './configTable.js'; // 0.113.0 c114c

export class BrowserPanel {
  constructor(app) {
    this.app = app;
    this.el = app.ui.browserBody;
    this.open = { root: true, settings: false, views: false, selsets: true, origin: false, construct: true, sketches: true, bodies: true, hardware: false, flats: true, cutlist: true, ducts: true, drawings: true };
    app.on('display', () => this.render());
    app.on('regen', () => this.render());
    app.on('docLoaded', () => this.render());
    app.on('selection', () => this.markSelection());
    app.on('mode', () => this.render());
    // an info card (part, duct fitting, flat pattern) below the tree keeps its room: the tree stops above it and
    // scrolls. The script measures where the card's top is (also when it grows: the duct card fills in its weight
    // later, or when it is moved or resized by hand) and hands the room under it to the stylesheet as --card-room (the
    // #browser rule adds the card's 10px from the bottom and a gap). A card moved out of the tree's column, or up next
    // to the tree's top, takes no room; nor does a tree sized by hand
    const wrap = app.ui.canvasWrap;
    let watched = null;
    const room = () => {
      const card = watched?.isConnected ? watched : null;
      const br = app.ui.browser;
      if (!card || br.classList.contains('wf-sized-h')) { wrap.style.removeProperty('--card-room'); return; }
      const c = card.getBoundingClientRect(), b = br.getBoundingClientRect(), w = wrap.getBoundingClientRect();
      const inColumn = c.left < b.right && c.right > b.left;
      if (!inColumn || c.top < b.top + 120) { wrap.style.removeProperty('--card-room'); return; }
      wrap.style.setProperty('--card-room', `${Math.max(0, Math.round(w.bottom - c.top - 10))}px`);
    };
    const sizes = new ResizeObserver(room);
    // (a SHOP panel that sits below the tree — the BEND PROFILE — marks itself .card-room and gets the same room)
    const update = () => {
      const card = wrap.querySelector(':scope > .flat-card') || wrap.querySelector(':scope > .card-room');
      if (card !== watched) {
        if (watched) sizes.unobserve(watched);
        watched = card;
        if (card) sizes.observe(card);
      }
      room();
    };
    new MutationObserver(update).observe(wrap, { childList: true });
    wrap.addEventListener('wf-moved', update);
    document.addEventListener('wf-reset', update);
    this.installDrag();
  }

  /**
   * Drag and drop (browser, #88): a body's row (with the bodies picked along with it) dropped on a component's
   * row goes into that component, as Move to Component; a component's row the same, staying where it stands; the
   * design's own row is the top level. One step, one undo. Esc lets go.
   */
  installDrag() {
    const el = this.el;
    let drag = null;
    const rowOf = (t) => t?.closest?.('.tree-row') || null;
    const targetOf = (r) => (!r || !el.contains(r) ? undefined : r.dataset.comp ? r.dataset.comp : r.dataset.key === 'root' ? null : undefined);
    const clear = () => { for (const r of el.querySelectorAll('.tree-row.drop-ok, .tree-row.drop-no')) r.classList.remove('drop-ok', 'drop-no'); };
    const end = () => {
      drag?.ghost?.remove();
      clear();
      drag = null;
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('keydown', key, true);
    };
    const move = (e) => {
      if (!drag) return;
      if (!drag.on) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
        drag.on = true;
        drag.ghost = h('div', { class: 'tree-drag' }, drag.label);
        document.body.append(drag.ghost);
      }
      drag.ghost.style.left = `${e.clientX + 14}px`;
      drag.ghost.style.top = `${e.clientY + 10}px`;
      clear();
      const r = rowOf(document.elementFromPoint(e.clientX, e.clientY));
      const to = targetOf(r);
      drag.to = undefined;
      drag.why = null;
      if (to === undefined) return;
      const why = this.app.browserDropProblem(drag.items, to);
      r.classList.add(why ? 'drop-no' : 'drop-ok');
      if (why) drag.why = why; else drag.to = to;
    };
    const up = async () => {
      const d = drag;
      end();
      if (!d?.on) return;
      // the click that ends a drag picks nothing
      this.noClick = true;
      setTimeout(() => { this.noClick = false; }, 0);
      if (d.to === undefined) { if (d.why && !d.why.quiet) toast(String(d.why), 'info', 3500); return; }
      await this.app.browserDrop(d.items, d.to);
    };
    const key = (e) => { if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); end(); } };
    el.addEventListener('pointerdown', (e) => {
      const app = this.app;
      if (e.button !== 0 || app.workspace !== 'design' || app.mode !== 'model' || app.command) return;
      if (e.target.closest?.('.vis, .radio, .tw, .tn.editing')) return;
      const r = rowOf(e.target);
      if (!r || !(r.dataset.body || r.dataset.comp)) return;
      const item = r.dataset.body ? { kind: 'body', bodyId: r.dataset.body } : compItem(r.dataset.comp);
      // the row dragged and, when it is picked, what is picked with it
      const picked = app.selection.some((s) => samePick(s, item));
      const items = picked ? app.selection.filter((s) => (s.kind === 'body' && s.bodyId) || (s.kind === 'comp' && s.comp)) : [item];
      drag = { x: e.clientX, y: e.clientY, items, on: false, label: app.dragLabel(items) };
      document.addEventListener('pointermove', move, true);
      document.addEventListener('pointerup', up, true);
      document.addEventListener('keydown', key, true);
    });
    el.addEventListener('click', (e) => { if (this.noClick) { e.stopPropagation(); e.preventDefault(); } }, true);
  }

  row({ depth = 0, key, label, icon, vis, onVis, onClick, onDbl, onMenu, badge, status, rolled, radio, onRadio, editable, editName, body, comp, set, mark, title }) {
    const r = h('div', { class: `tree-row${rolled ? ' rolled' : ''}`, dataset: { key: key || '', body: body || '', comp: comp || '', set: set || '' }, style: { paddingLeft: `${4 + depth * 14}px` } });
    // (c1181s) the row's tip (an outcome's numbers and what is wrong with it; a body taken as A36): it was dropped
    if (title) r.title = title;
    const hasKids = this.open[key] !== undefined;
    const tw = iconEl(hasKids ? (this.open[key] ? 'chevron-down' : 'chevron-right') : 'chevron-right', `tw${hasKids ? '' : ' empty'}`);
    if (hasKids) tw.onclick = (e) => { e.stopPropagation(); this.open[key] = !this.open[key]; this.render(); };
    r.append(tw);
    if (radio !== undefined) {
      const rd = h('span', { class: `radio${radio ? ' on' : ''}`, title: radio ? 'Active' : 'Activate' });
      if (onRadio) rd.onclick = (e) => { e.stopPropagation(); onRadio(); };
      r.append(rd);
    }
    if (vis !== undefined) {
      const v = iconEl(vis ? 'eye' : 'eye-off', `vis${vis ? '' : ' off'}`);
      v.onclick = (e) => { e.stopPropagation(); onVis?.(!vis); };
      r.append(v);
    }
    if (icon) r.append(iconEl(icon, 'ti'));
    const nameEl = h('span', { class: 'tn' }, label);
    r.append(nameEl);
    if (badge) r.append(h('span', { class: 'badge' }, badge));
    // a trailing mark with its own tip (an anchored body: the part it rides on)
    if (mark) { const m = iconEl(mark.icon, 'tstatus'); m.title = mark.title; r.append(m); }
    if (status === 'error') r.append(iconEl('error', 'tstatus'));
    if (status === 'warn') r.append(iconEl('warning', 'tstatus'));
    r.onclick = (e) => onClick?.(e);
    // a row that shows more than its name ("Bracket:1") edits the name alone
    r.ondblclick = (e) => {
      if (!editable) { onDbl?.(e); return; }
      if (editName !== undefined) nameEl.textContent = editName;
      this.inlineRename(nameEl, editName ?? label, editable, label);
    };
    r.oncontextmenu = (e) => { e.preventDefault(); onMenu?.(e); };
    this.el.append(r);
    return r;
  }

  inlineRename(el, current, apply, shown = current) { inlineRename(el, current, apply, shown); }

  render() {
    const app = this.app, doc = app.doc;
    this.el.innerHTML = '';
    // a workspace with its own tree (DRAWING, SHOP) renders it
    const view = app.wsView?.();
    if (view?.renderBrowser) { view.renderBrowser(this); return; }
    const d = doc.data;
    // RENDER: the picture is the product — origins, construction, sketches, analyses, the toolsets' folders (flat
    // patterns, cut lists) and activating components wait for DESIGN, as they step aside from the canvas
    const render = app.workspace === 'render';
    this.renderOnly = render;
    this.row({ key: 'root', label: doc.name + (doc.dirty ? ' *' : ''), icon: 'component', radio: render ? undefined : !doc.activeComp, onRadio: render ? undefined : () => app.activateComponent(null), onMenu: (e) => showMenu([
      { label: 'Rename', icon: 'edit', action: async () => { const n = (await promptText('Rename design', 'Name', doc.name))?.trim(); if (n && n !== doc.name) app.editState('Rename design', (dc) => { dc.data.name = n; }); } },
      // Paste (Ctrl+V): what was copied, here or from another design
      ...(render ? [] : [
        { label: 'Paste', icon: 'paste', key: 'Ctrl+V', disabled: !app.designClip, action: () => app.pasteClip({ parent: null }) },
        { label: 'Paste New', icon: 'paste', key: 'Ctrl+Shift+V', disabled: !app.designClip, action: () => app.pasteNew({ parent: null }) },
      ]),
      { label: 'Show All Bodies', icon: 'eye', action: () => this.setAllBodies(true) },
      { label: 'Hide All Bodies', icon: 'eye-off', action: () => this.setAllBodies(false) },
      ...(app.components().length ? [{ label: 'Show All Components', icon: 'eye', action: () => app.showAllComponents() }] : []),
      ...(doc.isolation ? [{ label: 'Unisolate', icon: 'eye', action: () => app.unisolate() }] : []),
      // an appearance dropped on the design's own row (all of it that has none of its own shows it)
      ...app.appearanceMenuItems({ kind: 'top' }, []),
    ], { x: e.clientX, y: e.clientY }) });
    if (!this.open.root) return;
    if (!render) configBrowserRow(this); // 0.113.0 c114c: the active configuration, switched here
    // document settings
    this.row({ depth: 1, key: 'settings', label: 'Document Settings', icon: 'doc-settings' });
    if (this.open.settings) {
      const fmt = { fractional: 'Fractional in', decimal: 'Decimal in', architectural: 'Architectural', mm: 'Millimeter' }[d.settings.displayFormat] || d.settings.displayFormat;
      this.row({ depth: 2, label: `Units: ${fmt}`, icon: 'units', onDbl: () => app.runCommand('units'), onClick: () => app.runCommand('units') });
    }
    // named views
    this.row({ depth: 1, key: 'views', label: 'Named Views', icon: 'named-view' });
    if (this.open.views) {
      const std = [['Top', [0, 0, 1], [0, 1, 0]], ['Front', [0, -1, 0], [0, 0, 1]], ['Right', [1, 0, 0], [0, 0, 1]], ['Home', null, null]];
      for (const [n, dir, up] of std) this.row({ depth: 2, label: n, icon: 'named-view', onDbl: () => { if (dir) app.vp.nav.setView(new THREE.Vector3(...dir), new THREE.Vector3(...up)); else app.vp.nav.goHome(() => app.vp.fitAll()); } });
      for (const v of d.namedViews) this.row({ depth: 2, label: v.name, icon: 'named-view', onDbl: () => app.restoreView(v), onMenu: (e) => showMenu([
        { label: 'Rename', icon: 'edit', action: async () => { const n = (await promptText('Rename named view', 'Name', v.name))?.trim(); if (n && n !== v.name) app.editState('Rename named view', (dc) => { const x = dc.data.namedViews.find((y) => y === v) || dc.data.namedViews.find((y) => y.name === v.name); if (x) x.name = n; }); } },
        { label: 'Delete', icon: 'trash', action: () => app.editState('Delete named view', (dc) => { const i = dc.data.namedViews.indexOf(v); dc.data.namedViews.splice(i >= 0 ? i : dc.data.namedViews.findIndex((y) => y.name === v.name), 1); }) },
      ], { x: e.clientX, y: e.clientY }) });
    }
    // selection sets (folder, made from the canvas's right-click menu): a click picks the set's things again
    const sets = app.selectionSets?.() || [];
    if (sets.length) {
      this.row({ depth: 1, key: 'selsets', label: 'Selection Sets', icon: 'folder' });
      if (this.open.selsets) for (const st of sets) this.setRow(st);
    }
    // origin
    if (!render) this.row({ depth: 1, key: 'origin', label: 'Origin', icon: 'origin', vis: !!d.originVisible, onVis: (v) => { d.originVisible = v; app.constructLayer.rebuild(); this.render(); } });
    if (this.open.origin && !render) {
      for (const n of ['XY', 'XZ', 'YZ']) {
        const k = `origin:${n}`;
        const vis = d.planeVis[k] !== false;
        this.row({ depth: 2, label: n, icon: 'plane', vis, onVis: (v) => { d.planeVis[k] = v; app.constructLayer.rebuild(); this.render(); } });
      }
    }
    // analysis
    if (app.sectionPlane && !render) {
      this.row({ depth: 1, label: 'Section Analysis', icon: 'section', vis: true, onVis: () => { app.runCommand('section.off'); } });
    }
    if (!render) app.analysisFolder?.(this); // 0.113.0 c118f: the surface analyses (Zebra, Curvature Map, ...)
    // the top level's construction, sketches and bodies, then its components
    this.section(null, 1);
    for (const c of app.compChildren(null)) this.compRow(c, 1);
    // toolset sections (flat patterns, cut lists, ...)
    if (!render) for (const fn of app.browserSections || []) { try { fn(this); } catch (e) { console.warn('browser section', e); } }
    // --- 0.113.0 c115r --- the scene's own folders (Lights, Decals), in DESIGN and RENDER alike
    for (const fn of app.sceneSections || []) { try { fn(this); } catch (e) { console.warn('browser section', e); } }
    this.markSelection();
  }

  /**
   * A component's Construction, Sketches and Bodies (null: the top level's), each folder only when it has something.
   * Folder keys: the top level keeps 'construct' / 'sketches' / 'bodies' / 'hardware' (and 'strut', 'hangers', 'equipment'); a component's are prefixed.
   */
  section(compId, depth) {
    const app = this.app, doc = app.doc, d = doc.data;
    const k = (name) => (compId ? `comp:${compId}:${name}` : name);
    // a sketch / construction removed by a later step (Delete Component) is not listed (as a deleted body is not)
    const mine = (f) => app.compOfFeature(f) === compId && !app.regen.dropped?.has(f.id);
    for (const name of ['construct', 'sketches', 'bodies']) if (this.open[k(name)] === undefined) this.open[k(name)] = true;
    if (this.open[k('hardware')] === undefined) this.open[k('hardware')] = false;
    if (this.open[k('equipment')] === undefined) this.open[k('equipment')] = false;
    if (this.open[k('strut')] === undefined) this.open[k('strut')] = false;
    if (this.open[k('hangers')] === undefined) this.open[k('hangers')] = false;
    // construction
    const cfeat = this.renderOnly ? [] : doc.features.filter((f) => (f.type === 'cplane' || f.type === 'caxis' || f.type === 'cpoint') && mine(f)); // cpoint: 0.113.0 c113p
    if (cfeat.length) {
      this.row({ depth, key: k('construct'), label: 'Construction', icon: 'folder' });
      if (this.open[k('construct')]) {
        for (const f of cfeat) {
          const vis = d.planeVis[f.id] !== false;
          const rolled = doc.featureIndex(f.id) >= doc.marker;
          this.row({ depth: depth + 1, label: f.name, icon: f.type === 'cplane' ? 'plane' : f.type === 'cpoint' ? 'point-glyph' : 'axis-glyph', vis, rolled, status: app.regen.status.get(f.id)?.status,
            onVis: (v) => { d.planeVis[f.id] = v; app.constructLayer.rebuild(); this.render(); },
            onDbl: () => app.editFeature(f.id),
            onMenu: (e) => showMenu(app.featureMenu(f), { x: e.clientX, y: e.clientY }) });
        }
      }
    }
    // sketches
    const sketches = this.renderOnly ? [] : doc.features.filter((f) => f.type === 'sketch' && mine(f));
    if (sketches.length) {
      this.row({ depth, key: k('sketches'), label: 'Sketches', icon: 'folder', vis: sketches.some((s) => d.sketchVis[s.id] !== false), onVis: (v) => { for (const s of sketches) d.sketchVis[s.id] = v; app.sketchLayer.rebuild(); this.render(); } });
      if (this.open[k('sketches')]) {
        for (const f of sketches) {
          const vis = d.sketchVis[f.id] !== false;
          const rolled = doc.featureIndex(f.id) >= doc.marker;
          const editing = app.sketch?.feature.id === f.id;
          const st = app.regen.status.get(f.id);
          this.row({ depth: depth + 1, key: null, label: f.name + (editing ? ' (editing)' : ''), icon: 'sketch-node', vis, rolled, status: st?.status,
            onVis: (v) => { d.sketchVis[f.id] = v; app.sketchLayer.rebuild(); this.render(); },
            onDbl: () => app.editSketch(f.id),
            editable: null,
            onMenu: (e) => showMenu(this.sketchMenu(f, vis), { x: e.clientX, y: e.clientY }) });
        }
      }
    }
    // bodies
    // --- 0.113.0 c114i --- mesh bodies go in a Meshes folder of their own (commands/fileformats.js meshFolder)
    const bodies = [...app.vp.bodies.values()].filter((b) => app.compOfBody(b.id) === compId && b.kind !== 'mesh');
    if (bodies.length) {
      this.row({ depth, key: k('bodies'), label: 'Bodies', icon: 'folder', vis: bodies.some((b) => doc.bodyState(b.id).visible !== false), onVis: (v) => this.setAllBodies(v, bodies) });
      if (this.open[k('bodies')]) {
        // library hardware (screws, nuts, washers...) in its own folder, closed at first: a few bolted joints are dozens of
        // bodies; strut fittings (0.98.0), hangers and supports (0.99.0) and bought equipment (0.97.0: rack cabinets, floor
        // panels) in folders of their own beside it, as the bill of materials lists them
        const parts = bodies.filter((b) => b.kind === 'part');
        const of = (key) => parts.filter((b) => partSection(b.meta?.part?.family) === key);
        for (const b of bodies) if (b.kind !== 'part') this.bodyRow(b, depth + 1);
        for (const [key, label, list] of [['hardware', 'Hardware', of('hardware')], ['strut', 'Strut Fittings', of('strut')], ['hangers', 'Hangers and Supports', of('hangers')], ['equipment', 'Equipment', of('equipment')]]) {
          if (!list.length) continue;
          this.row({ depth: depth + 1, key: k(key), label: `${label} (${list.length})`, icon: 'folder', vis: list.some((b) => doc.bodyState(b.id).visible !== false),
            onVis: (v) => this.setAllBodies(v, list),
            onDbl: () => app.runCommand('bom') });
          if (this.open[k(key)]) for (const b of list) this.bodyRow(b, depth + 2);
        }
      }
    }
    if (!this.renderOnly) app.meshFolder?.(this, compId, depth, k); // (0.113.0 c114i) the Meshes folder after Bodies
  }

  /** A selection set: click picks its things, double-click renames it, its menu selects, updates, renames, deletes. */
  setRow(st) {
    const app = this.app;
    this.row({ depth: 2, key: null, set: st.id, label: st.name, icon: 'sel-set',
      onClick: () => app.selectSet(st.id),
      editable: (name) => app.renameSet(st.id, name),
      onMenu: (e) => showMenu([
        { label: 'Select', icon: 'select', action: () => app.selectSet(st.id) },
        { label: 'Update', icon: 'sel-set', tooltip: 'The set keeps what is picked now.', disabled: !app.selection.length, action: () => app.updateSet(st.id) },
        { label: 'Rename', icon: 'edit', action: async () => { const n = (await promptText('Rename selection set', 'Name', st.name))?.trim(); if (n && n !== st.name) app.renameSet(st.id, n); } },
        { sep: true },
        { label: 'Delete', icon: 'trash', action: () => app.deleteSet(st.id) },
      ], { x: e.clientX, y: e.clientY }) });
  }

  /**
   * A body or component row clicked: inside a command it goes to the command's selection box when
   * the box takes it; Shift picks the run of rows from the last one clicked, Ctrl adds or drops one, a plain click picks
   * it alone.
   */
  rowClick(e, item) {
    const app = this.app;
    if (app.command?.browserPick) { app.command.browserPick(item); return; }
    const key = item.kind === 'comp' ? `comp:${item.comp}` : `body:${item.bodyId}`;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.shiftKey && this.anchorKey && this.anchorKey !== key) {
      const rows = [...this.el.querySelectorAll('.tree-row')].filter((r) => r.dataset.body || r.dataset.comp);
      const keyOf = (r) => (r.dataset.body ? `body:${r.dataset.body}` : `comp:${r.dataset.comp}`);
      const a = rows.findIndex((r) => keyOf(r) === this.anchorKey), b = rows.findIndex((r) => keyOf(r) === key);
      if (a >= 0 && b >= 0) {
        const run = rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => (r.dataset.body ? { kind: 'body', bodyId: r.dataset.body } : compItem(r.dataset.comp)));
        const keep = ctrl ? app.selection.filter((s) => !run.some((x) => samePick(x, s))) : [];
        app.setSelection([...keep, ...run]);
        return;   // the run keeps starting where it started
      }
    }
    this.anchorKey = key;
    app.clickSelect(item, ctrl || e.shiftKey);
  }

  /**
   * Find in Browser: the folders holding these bodies and components open, the browser shows, and the first one's row
   * scrolls into view with a short flash.
   */
  reveal(items) {
    const app = this.app;
    this.open.root = true;
    app.ui.browser.classList.remove('collapsed');
    for (const it of items) {
      if (it.kind === 'comp') { for (const c of app.compPath(it.comp).slice(0, -1)) this.open[`comp:${c}`] = true; continue; }
      if (!it.bodyId) continue;
      const c = app.compOfBody(it.bodyId);
      for (const x of app.compPath(c)) this.open[`comp:${x}`] = true;
      const k = (name) => (c ? `comp:${c}:${name}` : name);
      this.open[k('bodies')] = true;
      const b = app.vp.bodies.get(it.bodyId);
      if (b?.kind === 'part') this.open[k(partSection(b.meta?.part?.family))] = true;
    }
    this.render();
    const rows = [...this.el.querySelectorAll('.tree-row')].filter((r) => items.some((it) => (it.kind === 'comp' ? r.dataset.comp === it.comp : it.bodyId && r.dataset.body === it.bodyId)));
    for (const r of rows) { r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 1400); }
    rows[0]?.scrollIntoView?.({ block: 'nearest' });
    return rows.length;
  }

  /** A sketch row's menu. */
  sketchMenu(f, vis) {
    const app = this.app, doc = app.doc, d = doc.data;
    return [
      { label: 'Edit Sketch', icon: 'sketch-create', action: () => app.editSketch(f.id) },
      // (0.103.0) Redefine Sketch Plane
      { label: 'Redefine Sketch Plane', icon: 'sketch-redefine', action: () => app.redefineSketchPlane(f.id) },
      { label: vis ? 'Hide' : 'Show', icon: vis ? 'eye-off' : 'eye', action: () => { d.sketchVis[f.id] = !vis; app.sketchLayer.rebuild(); this.render(); } },
      { label: 'Look At', icon: 'look-at', action: () => app.lookAtSketch(f.id) },
      { label: 'Rename', icon: 'edit', action: async () => { const n = await promptText('Rename sketch', 'Name', f.name); if (n) await app.commit('Rename', () => { f.name = n; }, doc.featureIndex(f.id)); } },
      { label: 'Save as DXF', icon: 'export-dxf', action: () => app.runCommand('export.sketchDxf', { sketchId: f.id }) },
      { sep: true },
      { label: 'Delete', icon: 'trash', action: () => app.deleteFeatures([f.id]) },
    ];
  }

  /** A component: "<name>:1" with its activate radio and eye, then (open) its Origin, folders and the components in it. */
  compRow(c, depth) {
    const app = this.app, doc = app.doc;
    const key = `comp:${c.id}`;
    if (this.open[key] === undefined) this.open[key] = false;
    const st = doc.data.comps?.[c.id] || {};
    this.row({ depth, key, comp: c.id, label: app.compLabel(c.id), icon: 'component',
      // activating a component is DESIGN's (the rest fades): RENDER shows no radio
      radio: this.renderOnly ? undefined : doc.activeComp === c.id, onRadio: this.renderOnly ? undefined : () => app.activateComponent(c.id),
      vis: st.visible !== false, onVis: (v) => { app.setCompVisible(c.id, v); this.render(); },
      onClick: (e) => this.rowClick(e, compItem(c.id)),
      editable: (name) => { if (app.renameComp(c.id, name)) this.render(); }, editName: app.compName(c.id),
      onMenu: (e) => showMenu(app.compMenu(c.id), { x: e.clientX, y: e.clientY }),
      mark: app.isGrounded(c.id) ? { icon: 'pin', title: 'Grounded: Move/Copy leaves it in place' }
        : c.link ? { icon: 'link', title: `A linked copy of ${app.compName(c.id)}: a change to one changes every copy` } : (app.compMark114?.(c) || null) }); // 0.113.0 c114j: a linked design
    if (!this.open[key]) return;
    // its Origin, like the top level's: an eye, and the three planes (each with its own eye) inside
    const ok = `${key}:origin`;
    if (this.open[ok] === undefined) this.open[ok] = false;
    if (!this.renderOnly) this.row({ depth: depth + 1, key: ok, label: 'Origin', icon: 'origin', vis: !!st.originVisible,
      onVis: (v) => { doc.compState(c.id).originVisible = v; app.constructLayer.rebuild(); this.render(); } });
    if (this.open[ok] && !this.renderOnly) {
      const d = doc.data;
      for (const n of ['XY', 'XZ', 'YZ']) {
        const k = `origin:${n}@${c.id}`;
        this.row({ depth: depth + 2, label: n, icon: 'plane', vis: d.planeVis[k] !== false, onVis: (v) => { d.planeVis[k] = v; app.constructLayer.rebuild(); this.render(); } });
      }
    }
    this.section(c.id, depth + 1);
    for (const ch of app.compChildren(c.id)) this.compRow(ch, depth + 1);
  }

  /** A body row (the anchor mark when it rides on another body). */
  bodyRow(b, depth) {
    const app = this.app, doc = app.doc;
    const st = doc.bodyState(b.id);
    const a = app.anchorOf?.(b.id);
    this.row({ depth, key: null, body: b.id, label: st.name || b.id, icon: app.bodyIconFor?.(b) || (b.kind === 'sheet' ? 'sm-flange' : b.kind === 'frame' ? 'fr-angle' : b.kind === 'duct' ? 'duct-straight' : 'body'),
      vis: st.visible !== false,
      onVis: (v) => { st.visible = v; app.vp.setBodyVisible(b.id, app.bodyShown(b.id)); doc.dirty = true; app.setTitle(); this.render(); app.configAfterEdit?.(); /* 0.113.0 c114c */ },
      onClick: (e) => this.rowClick(e, { kind: 'body', bodyId: b.id }),
      // a linked copy's body is its component's body (#88): the name changes on every copy
      editable: (name) => app.editState('Rename body', (dc) => { dc.bodyState(app.bodyRoot(b.id)).name = name; }),
      onMenu: (e) => showMenu(app.bodyMenu(b.id), { x: e.clientX, y: e.clientY }),
      badge: b.meta?.label || null, mark: a ? { icon: 'anchor-mark', title: `Rides on ${doc.bodyState(a).name || a}` } : null });
  }

  /** Show / hide bodies (all of them, or a folder's). */
  setAllBodies(v, list = null) {
    const app = this.app;
    for (const b of list || app.vp.bodies.values()) { app.doc.bodyState(b.id).visible = v; app.vp.setBodyVisible(b.id, app.bodyShown(b.id)); }
    app.doc.dirty = true;
    app.setTitle();
    this.render();
    app.configAfterEdit?.(); // 0.113.0 c114c
  }

  markSelection() {
    const sel = new Set(this.app.selection.filter((s) => s.kind === 'body').map((s) => s.bodyId));
    const comps = new Set(this.app.selection.filter((s) => s.kind === 'comp').map((s) => s.comp));
    for (const r of this.el.querySelectorAll('.tree-row')) r.classList.remove('selected');
    if (!sel.size && !comps.size) return;
    // by body id: library parts (and copies) share names
    for (const r of this.el.querySelectorAll('.tree-row[data-body]')) if (r.dataset.body && sel.has(r.dataset.body)) r.classList.add('selected');
    for (const r of this.el.querySelectorAll('.tree-row[data-comp]')) if (r.dataset.comp && comps.has(r.dataset.comp)) r.classList.add('selected');
  }
}

/**
 * Rename a row's name in place: Enter or click-away keeps the new name, Escape puts the old one back (`shown`: what the
 * row showed before, when it is more than the name).
 */
export function inlineRename(el, current, apply, shown = current) {
  el.contentEditable = 'true';
  el.classList.add('editing');
  el.focus();
  document.getSelection().selectAllChildren(el);
  let finished = false;
  // runs once: Enter / click-away commit, Escape cancels (leaving edit mode blurs, which must not commit again)
  const done = (ok) => {
    if (finished) return;
    finished = true;
    el.onblur = null; el.onkeydown = null;
    const v = el.textContent.trim();
    el.contentEditable = 'false';
    el.classList.remove('editing');
    if (ok && v && v !== current) apply(v); else el.textContent = shown;
  };
  el.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') { e.preventDefault(); done(false); } };
  el.onblur = () => done(true);
}
