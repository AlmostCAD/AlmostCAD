// The GENERATIVE DESIGN workspace (0.113.0 c117g): a generative study over the design's bodies. DEFINE: the design
// space (preserve geometry tinted green, obstacles red, the starting shape blue), the active load case's constraints
// and loads drawn on their faces (SIMULATION's own marks: src/sim/solidView.js StudyView), the design criteria,
// materials and Generate — every material with every manufacturing method an outcome, solved two at a time in the sim
// worker with each run's progress and the shape converging in the canvas; EXPLORE: the outcomes (src/gen/explore.js)
// and Export Outcome (src/gen/export.js). Picking and selection are DESIGN's (designLike).
//
// The study is the design's (doc.data.generative, src/gen/study.js; every change one undo step). The outcomes are kept
// with the design when a generation ends (each a document asset; Generate is then one undo step). A run cut short by
// Cancel, or a design saved while it runs, keeps only the outcomes already finished: a run does not resume.
import * as THREE from 'three';
import { h, showMenu, toast, promptText } from '../ui/dom.js';
import { shopPanel, section, hint, button, infoRows, fill } from '../shop/panel.js';
import { COLORS } from '../view/viewport.js';
import { clearGroup } from '../sim/glyphs.js';
import { StudyView } from '../sim/solidView.js';
import { itemWords, SUPPORT_KINDS } from '../sim/solidStudy.js';
import { gradeRow } from '../sim/solidRun.js';
import { fmtSf, fmtIn, fmtMove, fmtKsi } from '../sim/results.js';
import { bodyName } from '../fab/run.js';
import { METHODS } from '../sim/topo/mfg.js';
import { RESOLUTIONS } from '../sim/topo/generative.js';
import { stepSurface, outcomeWarnings } from '../sim/topo/generative.js';
import { activeGen, genData, newGenStudy, activeCase, newCase, setActiveGen, deleteGen, removeCaseItem, methodWords, objectiveWords, genProblem, combos } from './study.js';
import { buildGenJobs, runQueue, packOutcome, unpackOutcome, outcomeRecord, GenerateCancelled } from './run.js';

export const GEN = 'generative';
export const DEFINE_TAB = 'genDefine';
export const EXPLORE_TAB = 'genExplore';
const MARK_PX = 14;
const TINT = { preserve: COLORS.simPreserve, obstacle: COLORS.simObstacle, start: COLORS.simStart };
const LIVE_MS = 1200; // the converging shape is cut again at most this often
const SHAPE_MAT = new THREE.MeshLambertMaterial({ color: COLORS.simShape, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const fmtLbs = (v) => `${v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 1000) / 1000} lb`;
export const fmtSec = (s) => (s >= 90 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s * 10) / 10} s`);
/** An outcome's name: its material and method. */
export const outcomeName = (rec, st) => `${gradeRow(rec.material)?.name || rec.material}, ${METHODS[rec.kind]?.label || rec.kind}`;

/** The active load case as SIMULATION's view reads a solid study (moments tinted as its plain face lists). */
function caseAsStudy(cs) {
  if (!cs) return null;
  return { kind: 'solid', type: 'static', supports: cs.supports || [], loads: (cs.loads || []).filter((l) => l.kind !== 'moment'), thermal: [], mesh: { refine: (cs.loads || []).filter((l) => l.kind === 'moment') }, shape: {} };
}

export class GenWorkspace {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.active = false;
    this.designLike = true;
    this.group = new THREE.Group();
    this.group.name = 'generative';
    this.group.visible = false;
    this.vp.groups.overlay.add(this.group);
    // SIMULATION's view draws the load case's marks: it reads its study through this shim
    const self = this;
    this.view = new StudyView({ app, vp: app.vp, get run() { return null; }, study: () => caseAsStudy(activeCase(self.study())), refresh: () => self.refresh() });
    this.runs = new Map();     // key -> {status, stage, share, it, error, label}
    this.live = new Map();     // key -> {lite, density, it, step}
    this.watch = null;         // the run whose shape the canvas shows while generating
    this.running = null;       // {ac, st, started}
    this.cache = new Map();    // outcome id -> the outcome itself (unpacked)
    this.shown = null;         // {id, step: null | n}: the outcome the canvas shows on EXPLORE
    this.panel = null;
    const soon = () => { if (this.active) this.refresh(); };
    app.on('regenerated', () => { this.view.forget(); soon(); });
    for (const ev of ['display', 'docRestored', 'selection']) app.on(ev, soon);
    app.on('tab', () => { this.panelClosed = false; soon(); });
    app.on('docLoaded', () => { this.cache.clear(); this.shown = null; this.view.forget(); this.runs.clear(); this.live.clear(); soon(); });
    this.vp.on('view', () => {
      if (!this.active || this._viewSoon) return;
      this._viewSoon = true;
      requestAnimationFrame(() => { this._viewSoon = false; if (this.active && Math.abs(this.markSize() / (this._drawnSize || 1) - 1) > 0.15) this.refresh(); });
    });
  }

  study() { return activeGen(this.app.doc.data); }
  studies() { return this.app.doc.data.generative?.studies || []; }
  change(label, fn) { this.app.editState(label, (doc) => fn(doc.data)); }
  get onExplore() { return this.app.workspace === GEN && this.app.tab === EXPLORE_TAB; }

  async activate() {
    this.active = true;
    this.group.visible = true;
    this.refresh();
    this.app.browser.render();
  }
  async deactivate() {
    this.active = false;
    this.group.visible = false;
    clearGroup(this.group);
    this.panel?.hide();
    this.app.browser.render();
    this.vp.requestRender();
  }

  markSize() {
    const box = new THREE.Box3();
    for (const b of this.vp.bodies.values()) if (b.mesh?.geometry?.boundingBox && b.group.visible) box.union(b.mesh.geometry.boundingBox);
    if (box.isEmpty()) return 1;
    const c = [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2];
    const diag = Math.hypot(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z);
    const p = this.vp.toScreen(c), q = this.vp.toScreen([c[0] + 10, c[1], c[2]]);
    const px = Math.hypot(q.x - p.x, q.y - p.y) / 10;
    return px > 0 ? Math.min(diag * 0.2, MARK_PX / px) : diag * 0.02;
  }

  /** A body's every face tinted (the design space's roles). */
  tintBody(id, color) {
    const d = this.vp.bodies.get(id)?.data;
    if (!d) return;
    for (let i = 0; i * 2 < d.faceRanges.length; i++) { const t = this.view.faceTint({ bodyId: id, i }, color); if (t) { t.material.opacity = 0.32; this.group.add(t); } }
  }

  // ------------------------------------------------------------------ drawing
  refresh() {
    if (!this.active) return;
    clearGroup(this.group);
    const st = this.study();
    const size = this.markSize();
    this._drawnSize = size;
    const explore = this.onExplore;
    if (st && !explore) {
      const pend = this.app.command?.pendingBodies?.();
      const roleOf = new Map();
      for (const id of st.preserve || []) roleOf.set(id, 'preserve');
      for (const id of st.obstacles || []) roleOf.set(id, 'obstacle');
      if (st.start) roleOf.set(st.start, 'start');
      if (pend) {
        // the open dialog's bodies stand in for its role's list
        for (const [id, r] of [...roleOf]) if (r === pend.role) roleOf.delete(id);
        for (const id of pend.ids) roleOf.set(id, pend.role);
      }
      for (const [id, r] of roleOf) this.tintBody(id, TINT[r]);
      this.view.drawSetup(this.group, size);
    }
    // the outcome shown (EXPLORE), or the shape converging while a generation runs
    const surf = explore ? this.shownSurface() : this.liveSurface();
    if (surf) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(surf.positions, 3));
      geo.setIndex(new THREE.BufferAttribute(surf.indices, 1));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, SHAPE_MAT);
      m.renderOrder = 4;
      m.userData.noPick = true;
      this.group.add(m);
    }
    if (!this.panelClosed) this.showPanel(); else this.panel?.hide();
    this.vp.requestRender();
  }

  /** The surface of the run watched, at its latest step (cut again at most every LIVE_MS). */
  liveSurface() {
    if (!this.running) return null;
    const key = this.watch && this.live.has(this.watch) ? this.watch : [...this.live.keys()].pop();
    const L = key ? this.live.get(key) : null;
    if (!L?.lite || !L.density) return null;
    if (L.surf && L.surfIt === L.it) return L.surf;
    const t = Date.now();
    if (L.surf && t - (L.cutAt || 0) < LIVE_MS) { clearTimeout(this._liveTimer); this._liveTimer = setTimeout(() => this.refresh(), LIVE_MS); return L.surf; }
    try { L.surf = stepSurface(L.lite, L.density, { smooth: 2, share: L.step?.mass }); L.surfIt = L.it; L.cutAt = t; } catch { /* the next step */ }
    return L.surf;
  }
  /** The outcome shown on EXPLORE, at the step picked (its own shape at the end). */
  shownSurface() {
    const o = this.shown && this.cache.get(this.shown.id);
    if (!o) return null;
    const n = this.shown.step;
    if (n === null || n === undefined || n >= o.snapshots.length) return o.surface;
    o._steps ||= new Map();
    if (!o._steps.has(n)) o._steps.set(n, stepSurface(o.lite, o.snapshots[n - 1] || o.snapshots[0], { share: o.history?.[n - 1]?.mass }));
    return o._steps.get(n);
  }

  /** An outcome itself (unpacked from the design once). */
  async outcome(rec) {
    if (!rec) return null;
    if (this.cache.has(rec.id)) return this.cache.get(rec.id);
    const text = this.app.doc.asset(rec.asset);
    if (!text) throw new Error('The outcome\'s shape is missing from the design');
    const o = await unpackOutcome(text);
    this.cache.set(rec.id, o);
    return o;
  }
  /** Show an outcome in the canvas (EXPLORE), at a step or its end. */
  async show(rec, step = null) {
    if (!rec) { this.shown = null; this.refresh(); return; }
    await this.outcome(rec);
    this.shown = { id: rec.id, step };
    if (this.app.tab !== EXPLORE_TAB) this.app.setTab(EXPLORE_TAB);
    this.refresh();
  }

  // ------------------------------------------------------------------ Generate
  /** Generate every outcome of the active study: -> the outcome records kept (or null when it could not start). */
  async generate({ only = null, quiet = false } = {}) {
    const app = this.app;
    const st = this.study();
    const problem = genProblem(st);
    if (problem) { if (!quiet) toast(problem, 'info', 4000); throw new Error(problem); }
    if (this.running) throw new Error('A generation is running: wait for it, or Cancel it');
    const built = await buildGenJobs(app, st, { only });
    if (!built.jobs.length) throw new Error('Nothing to generate');
    const ac = new AbortController();
    this.running = { ac, st: st.id, started: Date.now(), total: built.jobs.length };
    this.runs.clear(); this.live.clear(); this.watch = built.jobs[0].key;
    for (const j of built.jobs) this.runs.set(j.key, { status: 'queued', label: `${gradeRow(j.material)?.name || j.material}, ${METHODS[j.method.kind].label}`, method: j.method });
    if (built.lost && !quiet) toast(`${count(built.lost, 'face')} of the study could not be found: they are left out`, 'warn', 4000);
    this.panelClosed = false;
    this.refresh();
    let outs = [];
    try {
      outs = await runQueue(built.jobs, {
        signal: ac.signal,
        onRun: (key, s) => {
          const r = this.runs.get(key);
          Object.assign(r, s);
          if (s.status === 'done') { r.seconds = s.outcome?.wall; r.share = 1; }
          this.soonPanel();
        },
        onIteration: (key, it, density, step, lite) => {
          const L = this.live.get(key) || {};
          if (lite) L.lite = lite;
          Object.assign(L, { it, density, step });
          this.live.set(key, L);
          if (key === this.watch || !this.live.has(this.watch)) this.soonRefresh();
        },
      });
    } finally {
      this.running = null;
    }
    // the finished outcomes kept with the design: one undo step
    const recs = [];
    for (const o of outs) {
      const method = built.jobs.find((j) => j.key === o.key).method;
      const text = await packOutcome(o);
      const asset = app.doc.putAsset(text);
      const rec = outcomeRecord(o, asset, method);
      this.cache.set(rec.id, o);
      recs.push(rec);
    }
    if (recs.length) {
      this.change(recs.length === built.jobs.length ? 'Generate' : `Generate (${recs.length} of ${built.jobs.length} outcomes)`, (d) => {
        const s = (d.generative?.studies || []).find((x) => x.id === st.id);
        if (s) (s.outcomes ||= []).push(...recs);
      });
    }
    const failed = [...this.runs.values()].filter((r) => r.status === 'failed');
    if (!quiet) {
      if (ac.signal.aborted) toast(`Generate cancelled: ${count(recs.length, 'outcome')} kept`, 'info', 4000);
      else if (failed.length) toast(`${count(failed.length, 'outcome')} could not be made: ${failed[0].error}`, 'error', 6000);
      else toast(`${count(recs.length, 'outcome')} made: EXPLORE shows them`, 'ok', 4000);
    }
    this.refresh();
    app.browser.render();
    app.refreshToolbarState();
    return recs;
  }
  cancel() { this.running?.ac.abort(); }
  soonPanel() { if (this._panelSoon) return; this._panelSoon = setTimeout(() => { this._panelSoon = null; if (this.active && !this.panelClosed) this.showPanel(); }, 250); }
  soonRefresh() { if (this._refSoon) return; this._refSoon = setTimeout(() => { this._refSoon = null; this.refresh(); }, 300); }

  // ------------------------------------------------------------------ the panel
  showPanel() {
    if (!this.panel) this.panel = shopPanel(this.app, { id: 'gen-panel', title: 'GENERATE', key: 'gen-panel', minW: 280, minH: 160, onClose: () => { this.panelClosed = true; } });
    const p = this.panel, st = this.study(), app = this.app;
    if (!st) {
      fill(p.body, hint('No generative study yet: STUDY > New Generative Study makes one.'), button('New Generative Study', 'gen-study', () => app.runCommand('gen.newStudy'), false, 'Make a generative study', { primary: true }));
      p.show();
      return;
    }
    const problem = genProblem(st);
    const n = combos(st).length;
    const rows = [
      ['Design space', `${count((st.preserve || []).length, 'preserve body', 'preserve bodies')}, ${count((st.obstacles || []).length, 'obstacle')}${st.start ? ', a starting shape' : ''}`],
      ['Load cases', (st.cases || []).map((c) => c.name).join(', ') || 'none'],
      ['Objective', objectiveWords(st)],
      ['Outcomes', `${count((st.materials || []).length, 'material')} x ${count((st.methods || []).length, 'method')} = ${count(n, 'outcome')}`, 'Each material with each manufacturing method makes one outcome'],
      ['Resolution', RESOLUTIONS[st.resolution || 'medium'].label],
    ];
    const runRows = [...this.runs.entries()].map(([key, r]) => {
      const bar = h('progress', { class: 'sim-prog', max: '1', value: String(r.status === 'done' ? 1 : r.share || 0), 'aria-label': `${r.label} progress` });
      const words = r.status === 'queued' ? 'Waiting' : r.status === 'running' ? (r.stage ? `${r.stage}${r.it ? `, step ${r.it}` : ''}` : `Solving ${r.label}…`) : r.status === 'done' ? `Done in ${fmtSec(r.seconds || 0)}` : r.status === 'cancelled' ? 'Cancelled' : `Failed: ${r.error}`;
      const row = h('div', { class: `gen-run${key === this.watch ? ' picked' : ''}${r.status === 'failed' ? ' failed' : ''}`, title: this.running ? 'Show this run\'s shape in the canvas' : undefined }, h('div', { class: 'gen-run-name' }, r.label), bar, h('div', { class: 'gen-run-line' }, words));
      row.onclick = () => { this.watch = key; this.refresh(); };
      return row;
    });
    const outs = st.outcomes || [];
    fill(p.body,
      section('STUDY', infoRows(rows)),
      problem ? hint(problem) : null,
      this.running ? null : button('Generate', 'gen-generate', () => app.runCommand('gen.generate'), !!problem, problem || `Make ${count(n, 'outcome')}: each material with each method`, { primary: true }),
      runRows.length ? section(this.running ? 'GENERATING' : 'LAST GENERATION', h('div', { class: 'gen-runs' }, ...runRows)) : null,
      this.running ? button('Cancel', 'close', () => this.cancel(), false, 'Stop the runs: the outcomes already finished are kept') : null,
      outs.length ? section('OUTCOMES', hint(`${count(outs.length, 'outcome')}. Explore compares them; Export Outcome brings one into the design.`),
        h('div', { class: 'gen-btns' }, button('Explore', 'gen-explore', () => app.runCommand('gen.explore'), false, 'The outcomes side by side'), button('Export Outcome', 'gen-export', () => app.runCommand('gen.export'), false, 'Bring an outcome into the design, or save it as a file'))) : null,
      this.running ? hint('A run does not resume: Cancel, closing the design or saving it now keeps only the outcomes already finished.') : null);
    p.show();
  }

  // ------------------------------------------------------------------ the browser
  renderBrowser(B) {
    const app = this.app, studies = this.studies(), act = this.study();
    const menuAt = (e, items) => showMenu(items, { x: e.clientX, y: e.clientY });
    if (!studies.length) {
      B.row({ key: 'genNone', label: 'No generative study yet', icon: 'gen-study', onDbl: () => app.runCommand('gen.newStudy'), onMenu: (e) => menuAt(e, [{ label: 'New Generative Study', icon: 'gen-study', action: () => app.runCommand('gen.newStudy') }]) });
      return;
    }
    for (const st of studies) {
      const key = `genStudy_${st.id}`, on = st === act;
      B.open[key] ??= on;
      B.row({
        key, label: st.name, icon: 'gen-study', radio: on, badge: (st.outcomes || []).length ? `${(st.outcomes || []).length}` : undefined,
        onRadio: () => this.change('Activate Generative Study', (d) => setActiveGen(d, st.id)),
        editable: (n) => { const t = String(n || '').trim(); if (t && t !== st.name) this.change('Rename Generative Study', (d) => { const s = genData(d).studies.find((x) => x.id === st.id); if (s) s.name = t; }); },
        onMenu: (e) => menuAt(e, [
          { label: 'Activate', icon: 'gen-study', disabled: on, action: () => this.change('Activate Generative Study', (d) => setActiveGen(d, st.id)) },
          { label: 'Rename…', icon: 'edit', action: async () => { const n = (await promptText('Rename study', 'Name', st.name))?.trim(); if (n && n !== st.name) this.change('Rename Generative Study', (d) => { const s = genData(d).studies.find((x) => x.id === st.id); if (s) s.name = n; }); } },
          { sep: true },
          { label: 'New Generative Study', icon: 'gen-study', action: () => app.runCommand('gen.newStudy') },
          { label: 'Delete', icon: 'delete', disabled: !!this.running, action: () => this.change('Delete Generative Study', (d) => deleteGen(d, st.id)) },
        ]),
      });
      if (B.open[key] && on) this.browserStudy(B, st);
    }
  }

  browserStudy(B, st) {
    const app = this.app, nameOf = (id) => bodyName(app, id);
    const menuAt = (e, items) => showMenu(items, { x: e.clientX, y: e.clientY });
    const folder = (key, label, icon, n, kids, onMenu, depth = 1) => {
      B.open[key] ??= false;
      B.row({ depth, key: n ? key : undefined, label, icon, badge: `(${n})`, onMenu });
      if (n && B.open[key]) kids();
    };
    const keepSt = (label, fn) => this.change(label, (d) => fn(activeGen(d)));
    const ds = (st.preserve || []).length + (st.obstacles || []).length + (st.start ? 1 : 0) + (st.symmetry || []).length;
    folder('genSpace', 'Design Space', 'folder', ds, () => {
      for (const id of st.preserve || []) B.row({ depth: 2, label: nameOf(id), icon: 'gen-preserve', badge: 'Preserve', onDbl: () => app.runCommand('gen.preserve'), onMenu: (e) => menuAt(e, [{ label: 'Edit…', icon: 'edit', action: () => app.runCommand('gen.preserve') }, { label: 'Remove', icon: 'delete', action: () => keepSt('Remove Preserve Geometry', (s) => { s.preserve = s.preserve.filter((x) => x !== id); }) }]) });
      for (const id of st.obstacles || []) B.row({ depth: 2, label: nameOf(id), icon: 'gen-obstacle', badge: 'Obstacle', onDbl: () => app.runCommand('gen.obstacle'), onMenu: (e) => menuAt(e, [{ label: 'Edit…', icon: 'edit', action: () => app.runCommand('gen.obstacle') }, { label: 'Remove', icon: 'delete', action: () => keepSt('Remove Obstacle Geometry', (s) => { s.obstacles = s.obstacles.filter((x) => x !== id); }) }]) });
      if (st.start) B.row({ depth: 2, label: nameOf(st.start), icon: 'gen-start', badge: 'Starting shape', onDbl: () => app.runCommand('gen.start'), onMenu: (e) => menuAt(e, [{ label: 'Remove', icon: 'delete', action: () => keepSt('Remove Starting Shape', (s) => { s.start = null; }) }]) });
      for (const sy of st.symmetry || []) B.row({ depth: 2, label: itemWords(sy, 'shape.symmetry', nameOf), icon: 'sim-symmetry', onDbl: () => app.runCommand('gen.symmetry', { edit: sy.id }), onMenu: (e) => menuAt(e, [{ label: 'Edit…', icon: 'edit', action: () => app.runCommand('gen.symmetry', { edit: sy.id }) }, { label: 'Delete', icon: 'delete', action: () => keepSt('Delete Symmetry Plane', (s) => { s.symmetry = s.symmetry.filter((x) => x.id !== sy.id); }) }]) });
    }, (e) => menuAt(e, [['gen.preserve', 'Preserve Geometry', 'gen-preserve'], ['gen.obstacle', 'Obstacle Geometry', 'gen-obstacle'], ['gen.start', 'Starting Shape', 'gen-start'], ['gen.symmetry', 'Symmetry Plane', 'sim-symmetry']].map(([id, label, icon]) => ({ label, icon, action: () => app.runCommand(id) }))));
    if (st.offset > 0) B.row({ depth: 2, label: `Obstacle offset ${fmtIn(st.offset)}`, icon: 'gen-obstacle', onDbl: () => app.runCommand('gen.obstacle') });
    // load cases: the active one's radio; its constraints and loads under it
    const ac = activeCase(st);
    folder('genCases', 'Load Cases', 'folder', (st.cases || []).length, () => {
      for (const cs of st.cases) {
        const ck = `genCase_${cs.id}`;
        B.open[ck] ??= cs === ac;
        B.row({
          depth: 2, key: ck, label: cs.name, icon: 'gen-case', radio: cs === ac, onRadio: () => keepSt('Activate Load Case', (s) => { s.activeCase = cs.id; }),
          editable: (n) => { const t = String(n || '').trim(); if (t && t !== cs.name) keepSt('Rename Load Case', (s) => { const c = s.cases.find((x) => x.id === cs.id); if (c) c.name = t; }); },
          onMenu: (e) => menuAt(e, [
            { label: 'Activate', icon: 'gen-case', disabled: cs === ac, action: () => keepSt('Activate Load Case', (s) => { s.activeCase = cs.id; }) },
            { label: 'Rename…', icon: 'edit', action: async () => { const n = (await promptText('Rename load case', 'Name', cs.name))?.trim(); if (n && n !== cs.name) keepSt('Rename Load Case', (s) => { const c = s.cases.find((x) => x.id === cs.id); if (c) c.name = n; }); } },
            { label: 'Duplicate', icon: 'gen-case', action: () => app.runCommand('gen.case', { copy: cs.id }) },
            { label: 'Delete', icon: 'delete', disabled: st.cases.length < 2, action: () => keepSt('Delete Load Case', (s) => { s.cases = s.cases.filter((x) => x.id !== cs.id); if (s.activeCase === cs.id) s.activeCase = s.cases[0]?.id || null; }) },
          ]),
        });
        if (!B.open[ck]) continue;
        const items = [...(cs.supports || []).map((it) => ({ it, list: 'supports' })), ...(cs.loads || []).map((it) => ({ it, list: 'loads' }))];
        for (const { it, list } of items) {
          const cmd = list === 'supports' ? 'gen.support' : it.kind === 'pressure' ? 'gen.pressure' : it.kind === 'moment' ? 'gen.moment' : 'gen.force';
          const label = it.kind === 'moment' ? `Moment ${Math.round(it.inlb * 1000) / 1000} in·lb about ${String(it.axis).toUpperCase()} on ${count((it.faces || []).length, 'face')}` : itemWords(it, list, nameOf);
          const icon = list === 'supports' ? (it.kind === 'fixed' ? 'sim-fixed' : it.kind === 'pin' ? 'sim-pinned' : 'sim-roller') : it.kind === 'pressure' ? 'sim-pressure' : it.kind === 'moment' ? 'gen-moment' : 'sim-force';
          B.row({ depth: 3, label, icon, onDbl: () => app.runCommand(cmd, { edit: it.id }), onMenu: (e) => menuAt(e, [{ label: 'Edit…', icon: 'edit', action: () => app.runCommand(cmd, { edit: it.id }) }, { label: 'Delete', icon: 'delete', action: () => keepSt(`Delete ${list === 'supports' ? SUPPORT_KINDS[it.kind] + ' Constraint' : 'Load'}`, (s) => removeCaseItem(s, it.id)) }]) });
        }
        B.row({ depth: 3, label: 'Gravity', icon: 'gen-gravity', badge: cs.gravity ? 'On' : 'Off', onDbl: () => app.runCommand('gen.gravity', { case: cs.id }), onMenu: (e) => menuAt(e, [{ label: 'Gravity', icon: 'gen-gravity', checked: !!cs.gravity, action: () => app.runCommand('gen.gravity', { case: cs.id }) }]) });
      }
    }, (e) => menuAt(e, [{ label: 'New Load Case', icon: 'gen-case', action: () => app.runCommand('gen.case') }]));
    // design criteria and materials
    B.row({ depth: 1, label: objectiveWords(st), icon: 'gen-objectives', onDbl: () => app.runCommand('gen.objectives'), onMenu: (e) => menuAt(e, [{ label: 'Edit…', icon: 'edit', action: () => app.runCommand('gen.objectives') }]) });
    folder('genMethods', 'Manufacturing', 'folder', (st.methods || []).length, () => {
      for (const m of st.methods) B.row({ depth: 2, label: methodWords(m, (v) => app.fmtLen(v)), icon: 'gen-mfg', onDbl: () => app.runCommand('gen.mfg', { edit: m.id }), onMenu: (e) => menuAt(e, [{ label: 'Edit…', icon: 'edit', action: () => app.runCommand('gen.mfg', { edit: m.id }) }, { label: 'Delete', icon: 'delete', disabled: st.methods.length < 2, action: () => keepSt('Delete Manufacturing Method', (s) => { s.methods = s.methods.filter((x) => x.id !== m.id); }) }]) });
    }, (e) => menuAt(e, [{ label: 'Add Method…', icon: 'gen-mfg', action: () => app.runCommand('gen.mfg') }]));
    folder('genMaterials', 'Materials', 'folder', (st.materials || []).length, () => {
      for (const k of st.materials) B.row({ depth: 2, label: gradeRow(k)?.name || k, icon: 'gen-materials', onDbl: () => app.runCommand('gen.materials') });
    }, (e) => menuAt(e, [{ label: 'Study Materials…', icon: 'gen-materials', action: () => app.runCommand('gen.materials') }]));
    // outcomes: a click shows one in the canvas
    const outs = st.outcomes || [];
    folder('genOutcomes', 'Outcomes', 'folder', outs.length, () => {
      for (const o of outs) {
        const row = B.row({ depth: 2, label: o.name || outcomeName(o, st), icon: 'gen-explore', badge: o.numbers?.mass !== undefined ? fmtLbs(o.numbers.mass) : undefined, status: o.numbers?.failed || o.numbers?.leastSf < 1 ? 'error' : outcomeWarnings(o.numbers, st?.objective).length ? 'warn' : undefined, title: o.numbers?.failed ? `Failed: ${o.numbers.failed}` : `Safety factor ${o.numbers?.leastSf ? fmtSf(o.numbers.leastSf) : '?'}${o.numbers?.targetMissed ? ` (target not reached: ${o.numbers.targetMissed})` : ''}, stress ${o.numbers?.maxVm ? fmtKsi(o.numbers.maxVm) : '?'}, moves ${o.numbers?.maxMove !== undefined ? fmtMove(o.numbers.maxMove) : '?'}${outcomeWarnings(o.numbers, st?.objective).map((w) => `. ${w.key === 'yields' ? 'Yields' : 'Target mass missed'}: ${w.words}`).join('')}`,
          onClick: () => { this.show(o).catch((e) => toast(e.message, 'error')); },
          onDbl: () => app.runCommand('gen.explore', { outcome: o.id }),
          onMenu: (e) => menuAt(e, [
            { label: 'Show', icon: 'gen-explore', action: () => this.show(o).catch((er) => toast(er.message, 'error')) },
            { label: 'Explore…', icon: 'gen-explore', action: () => app.runCommand('gen.explore', { outcome: o.id }) },
            { label: 'Export Outcome…', icon: 'gen-export', action: () => app.runCommand('gen.export', { outcome: o.id }) },
            { label: 'Delete', icon: 'delete', action: () => keepSt('Delete Outcome', (s) => { s.outcomes = s.outcomes.filter((x) => x.id !== o.id); }) },
          ]) });
        if (this.shown?.id === o.id) row?.classList?.add('selected');
      }
    });
  }
}

export { GenerateCancelled, newCase, newGenStudy };
