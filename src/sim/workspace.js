// The SIMULATION workspace (0.96.0): a frame study of the design's frame members (Insert Frame). SETUP: the study's supports, loads, pinned member ends and grades, drawn on the frame;
// RESULTS: the members coloured by the result picked (safety factor, stress, deflection, axial force), the legend at
// the canvas's top left, the moved shape dashed, the RESULTS panel (the least safety factor and why, each member, the
// one picked in full). Picking and selection are DESIGN's (designLike); the browser shows the studies.
//
// The study is the design's (doc.data.simulation, src/sim/doc.js; every change one undo step, app.editState). The
// results are not kept: they are worked out again by Solve, and say when the study or the frame changed since.
import * as THREE from 'three';
import { h, showMenu, toast, promptText } from '../ui/dom.js';
import { shopPanel, section, hint, button, stepRows, infoRows, checkRows, fill } from '../shop/panel.js';
import { host } from '../io/host.js';
import { buildFrameModel } from './model.js';
import { activeStudy, simData, newStudy, setActive, renameStudy, deleteStudy, removeItem, setEnd, STUDY_KINDS } from './doc.js';
import { frameMembersOf, solveStudy, gradeByKey, defaultGrade } from './run.js';
import { RESULT_KINDS, scaleOf, colorAt, legendBar, stationValue, leastWords, bandOf, fmtSf, fmtSpan, fmtKsi, fmtIn, fmtMove, fmtLb, whereOn, CHECK_NOTE, loadWords } from './results.js';
import { jointMark, supportMark, forceMark, spreadMark, pinMark, movedLine, clearGroup } from './glyphs.js';
import { simReportHTML } from './report.js';
// --- c117s --- the new study types (src/sim/solidView.js, solidRun.js, solidStudy.js)
import { StudyView, resultsOf } from './solidView.js';
import { solveSolid, solveFrameDynamic } from './solidRun.js';
import { SolveCancelled } from './solidClient.js';
import { isSolid, typeOf, typeLabel } from './solidStudy.js';
import { studyReportHTML } from './report117.js';
import { modal } from '../ui/dom.js';
// --- end c117s ---

export const SIM = 'simulation';
export const SETUP_TAB = 'simSetup';
export const RESULTS_TAB = 'simResults';
const JOINT_PX = 10;        // a pick this close to a joint on screen takes the joint
const MARK_PX = 14;         // a support's or a load's size on screen (pixels)
const MOVED_SHARE = 0.08;   // the moved shape drawn so its largest move is this share of the frame's size
const SEV = { fail: 'error', close: 'warn' };

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const fmtXYZ = (p) => p.map((v) => `${Math.round(v * 100) / 100}`).join(', ');
const SUPPORT_ICON = { fixed: 'sim-fixed', pinned: 'sim-pinned', roller: 'sim-roller' };

export class SimWorkspace {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.active = false;
    this.designLike = true;
    this.members = [];
    this.membersSig = null;
    this.membersStale = true;
    this.joints = [];
    this.run = null;            // the last solve (study.js runStudy + results), or null
    this.solvedKey = null;      // what it was solved from (the study and the frame)
    this.result = 'sf';         // the result the members are coloured by
    this.moved = true;          // the moved shape shown
    this.picked = null;         // the member picked in the RESULTS panel (its body id)
    this.hoverJoint = null;     // the joint under the pointer while a dialog takes joints
    this.panel = null;
    this.legend = null;
    this.colored = new Set();
    this.group = new THREE.Group();
    this.group.name = 'simulation';
    this.group.visible = false;
    this.vp.groups.overlay.add(this.group);
    // (c117s) each study's last results (by study id), the view of the new study types, the model's rebuilds
    this.runs = new Map();
    this.view = new StudyView(this);
    this.modelGen = 0;
    const soon = () => { if (this.active) this.refresh(); };
    const reload = () => this.loadMembers().then(() => { this.refresh(); app.browser.render(); });
    app.on('regenerated', () => { this.membersStale = true; this.modelGen++; this.view.forget(); if (this.active) reload(); });
    for (const ev of ['display', 'docRestored']) app.on(ev, soon);
    app.on('tab', (id) => { if (id === RESULTS_TAB) this.panelClosed = false; soon(); });
    // a member clicked in the canvas on RESULTS is the one the panel shows in full
    app.on('selection', (items) => {
      if (this.active && this.onResults && !app.command) {
        const one = items?.length === 1 && items[0].bodyId && this.isMember(items[0].bodyId) ? items[0].bodyId : null;
        this.picked = one;
      }
      soon();
    });
    // the marks keep their size on screen: drawn again when the view turns or zooms (one frame later, once)
    this.vp.on('view', () => {
      if (!this.active || this._viewSoon) return;
      this._viewSoon = true;
      requestAnimationFrame(() => { this._viewSoon = false; if (this.active && Math.abs(this.markSize() / (this._drawnSize || 1) - 1) > 0.15) this.refresh(); });
    });
    app.on('docLoaded', () => { this.run = null; this.solvedKey = null; this.picked = null; this.membersStale = true; this.runs = new Map(); this.view.clearResults(); this.view.forget(); if (this.active) reload(); });
    // (c117s) a click on a result's surface while Probe is on
    this.pointerDown = (info) => (this.active && this.onResults && !app.command ? this.view.probeAt(info.x, info.y) : false);
  }

  // ------------------------------------------------------------------ the study and the frame
  study() { return activeStudy(this.app.doc.data); }
  studies() { return this.app.doc.data.simulation?.studies || []; }
  /** A change to the design's studies: one undo step. */
  change(label, fn) { this.app.editState(label, (doc) => fn(doc.data)); }

  /** The frame members as the design stands (the kernel's), and the joints a support or a load can go on. */
  async loadMembers() {
    if (!this.membersStale) return this.members;
    this.membersStale = false;
    this.members = await frameMembersOf(this.app);
    this.membersSig = JSON.stringify(this.members.map((m) => [m.bodyId, m.a, m.b, m.name]));
    const model = buildFrameModel(this.members.map((m) => ({ id: m.bodyId, a: m.a, b: m.b, up: m.y, sec: {}, mat: {} })), { tol: 1e-3 });
    this.joints = [...model.joints].map(([id, j]) => ({ id, at: j.at, lines: [...j.lines] }));
    this.size = this.frameSize();
    return this.members;
  }
  member(bodyId) { return this.members.find((m) => m.bodyId === bodyId) || null; }
  isMember(bodyId) { return !!this.member(bodyId); }
  /** The marks' size (inches): about MARK_PX pixels on screen at the frame's middle, as the view shows it now. */
  markSize() {
    if (!this.members.length) return 2;
    const c = [0, 1, 2].map((k) => this.members.reduce((t, m) => t + m.a[k] + m.b[k], 0) / (2 * this.members.length));
    const p = this.vp.toScreen(c), q = this.vp.toScreen([c[0], c[1], c[2] + 10]);
    const right = this.vp.toScreen([c[0] + 10, c[1], c[2]]), back = this.vp.toScreen([c[0], c[1] + 10, c[2]]);
    const px = Math.max(Math.hypot(q.x - p.x, q.y - p.y), Math.hypot(right.x - p.x, right.y - p.y), Math.hypot(back.x - p.x, back.y - p.y)) / 10;
    if (!(px > 0)) return this.frameSize();
    return Math.min(this.frameSize() * 4, MARK_PX / px);
  }
  /** The frame's own size share (inches): the moved shape is drawn to it. */
  frameSize() {
    if (!this.members.length) return 2;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const m of this.members) for (const p of [m.a, m.b]) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    this.diag = dist(lo, hi);
    return Math.max(0.4, Math.min(8, this.diag * 0.012));
  }
  /** The joint nearest a screen point (page pixels in the canvas), within JOINT_PX: {kind: 'joint', p, key}. */
  pickJoint(x, y) {
    let best = null;
    for (const j of this.joints) {
      const s = this.vp.toScreen(j.at);
      if (s.z > 1 || s.z < -1) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= JOINT_PX && (!best || d < best.d)) best = { d, j };
    }
    return best ? { kind: 'joint', p: [...best.j.at], key: `joint:${best.j.id}:${best.j.at.join(',')}` } : null;
  }
  /** Where a pick on a member lies along it: {bodyId, t (0 at its start), p (on its line)}. */
  onMember(bodyId, p) {
    const m = this.member(bodyId);
    if (!m || !p) return null;
    const d = [m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]], L2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    const t = Math.max(0, Math.min(1, L2 > 0 ? ((p[0] - m.a[0]) * d[0] + (p[1] - m.a[1]) * d[1] + (p[2] - m.a[2]) * d[2]) / L2 : 0));
    return { bodyId, t, p: [m.a[0] + d[0] * t, m.a[1] + d[1] * t, m.a[2] + d[2] * t] };
  }

  // ------------------------------------------------------------------ the workspace shown
  async activate() {
    this.active = true;
    this.group.visible = true;
    this.membersStale = true;
    await this.loadMembers();
    if (!this.members.length) toast('No frame to study yet: DESIGN > STEEL > CREATE > Insert Frame builds one', 'info', 5000);
    this.refresh();
    this.app.browser.render();
  }

  async deactivate() {
    this.active = false;
    this.group.visible = false;
    clearGroup(this.group);
    this.uncolor();
    if (this.vp.outlineBodies) { this.vp.outlineBodies = false; this.vp.refreshHighlights(); }
    this.panel?.hide();
    this.legend?.remove();
    this.legend = null;
    this.view.clearResults();
    this.app.browser.render();
    this.vp.requestRender();
  }

  get onResults() { return this.app.workspace === SIM && this.app.tab === RESULTS_TAB; }
  /** What the study was solved from: a later change makes its results out of date. */
  // (c117s) named studyKey: a workspace view's key(e) answers the keyboard, and the old key() ate every key in SIMULATION
  studyKey() { return this.keyOf(this.study()); }
  /** (c117s) What a study's results were solved from: the study, the frame, and for solid bodies the model's rebuilds. */
  keyOf(st) { return `${JSON.stringify(st || null)}|${this.membersSig}${isSolid(st) ? `|${this.modelGen}` : ''}`; }
  get stale() { return !!this.run && this.studyKey() !== (this.run.key ?? this.solvedKey); }
  /** (c117s) A study of the new kinds: solid bodies, or a frame's vibration or buckling. */
  isNew(st) { return !!st && (isSolid(st) || typeOf(st) !== 'static'); }

  /** Draw what the study shows now: its marks, and on RESULTS its colours, legend and panel. */
  refresh() {
    if (!this.active) return;
    clearGroup(this.group);
    // (c117s) the results shown are the active study's own
    const st0 = this.study();
    this.run = st0 ? this.runs.get(st0.id) || (this.run?.studyId === st0.id ? this.run : null) : null;
    if (this.isNew(st0)) { this.refreshNew(st0); return; }
    this.view.clearResults();
    const results = this.onResults && this.run?.ok;
    if (results) {
      this.drawMoved();
      this.color();
      this.showLegend();
    } else {
      this.uncolor();
      this.legend?.remove();
      this.legend = null;
    }
    this.drawMarks(!results);
    // a member picked shows by its edges, so its result colours stay in sight (as Physical Material shows its bodies)
    if (this.vp.outlineBodies !== !!results) { this.vp.outlineBodies = !!results; this.vp.refreshHighlights(); }
    if (this.onResults && !this.panelClosed) this.showPanel(); else this.panel?.hide();
    this.vp.requestRender();
  }

  // ------------------------------------------------------------------ marks on the frame
  drawMarks(joints) {
    const st = this.study(), s = this.markSize();
    this._drawnSize = s;
    const picked = new Set((this.app.selection || []).filter((i) => i.kind === 'joint').map((i) => i.p.join(',')));
    const hov = this.hoverJoint?.p.join(',');
    if (joints) for (const j of this.joints) this.group.add(jointMark(j.at, s, picked.has(j.at.join(',')) || hov === j.at.join(',')));
    for (const i of this.app.selection || []) if (i.kind === 'memberPoint') this.group.add(jointMark(i.p, s, true));
    if (!st) return;
    for (const sp of st.supports || []) this.group.add(supportMark(sp.at, sp.kind, s, sp.dir));
    for (const ld of st.loads || []) {
      if (ld.kind === 'force') { const a = forceMark(ld.at, ld.F, s); if (a) this.group.add(a); }
      else if (ld.kind === 'point') {
        const on = this.member(ld.member);
        if (!on) continue;
        const p = on.a.map((v, k) => v + (on.b[k] - v) * ld.t);
        const a = forceMark(p, ld.F, s);
        if (a) this.group.add(a);
      } else if (ld.kind === 'line') {
        for (const id of ld.members || []) {
          const m = this.member(id);
          const g = m && spreadMark(m.a, m.b, ld.w, s);
          if (g) this.group.add(g);
        }
      }
    }
    for (const e of st.ends || []) {
      const m = this.member(e.member);
      if (!m) continue;
      const L = dist(m.a, m.b), d = m.b.map((v, k) => (v - m.a[k]) / (L || 1)), k = Math.min(0.12, (s * 1.2) / (L || 1));
      if (e.end !== 'b') this.group.add(pinMark(m.a.map((v, i) => v + d[i] * k * L), d, s));
      if (e.end !== 'a') this.group.add(pinMark(m.b.map((v, i) => v - d[i] * k * L), d, s));
    }
  }

  /** The joint under the pointer while a dialog takes joints (lit). */
  setHoverJoint(j) {
    const was = this.hoverJoint?.key || null;
    this.hoverJoint = j || null;
    if ((j?.key || null) !== was) this.refresh();
  }

  // ------------------------------------------------------------------ results on the frame
  results() { return this.run?.results || new Map(); }

  /** Each member in the colours of the result shown, along its length (vertex colours over its own look). */
  color() {
    const res = this.results();
    const scale = scaleOf(this.result, res);
    const now = new Set();
    const c = new THREE.Color();
    for (const [id, r] of res) {
      const b = this.vp.bodies.get(id);
      if (!b?.mesh || !r.stations.length) continue;
      const m = this.member(id);
      if (!m) continue;
      const geo = b.mesh.geometry, pos = geo.attributes.position;
      b.mesh.updateMatrixWorld();
      const mw = b.mesh.matrixWorld, v = new THREE.Vector3();
      const d = [m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]], L = Math.hypot(...d) || 1;
      const u = d.map((x) => x / L);
      const cols = new Float32Array(pos.count * 3);
      const st = r.stations;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mw);
        const s = Math.max(0, Math.min(L, (v.x - m.a[0]) * u[0] + (v.y - m.a[1]) * u[1] + (v.z - m.a[2]) * u[2]));
        // the station at or just past s, and the one before: the value between them
        let k = 1;
        while (k < st.length - 1 && st[k].s < s) k++;
        const p = st[k - 1], q = st[k] || p, f = q.s > p.s ? (s - p.s) / (q.s - p.s) : 0;
        const val = this.result === 'sf'
          ? Math.min(stationValue('sf', r, p), stationValue('sf', r, q))
          : stationValue(this.result, r, p) * (1 - f) + stationValue(this.result, r, q) * f;
        c.set(colorAt(this.result, val, scale));
        cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      b.mesh.material = RESULT_MAT;
      b.simColored = true;
      now.add(id);
    }
    for (const id of this.colored) if (!now.has(id)) this.restoreLook(id);
    this.colored = now;
  }

  uncolor() {
    for (const id of this.colored) this.restoreLook(id);
    this.colored = new Set();
  }

  restoreLook(id) {
    const b = this.vp.bodies.get(id);
    if (!b) return;
    if (b.mesh?.geometry?.attributes?.color) b.mesh.geometry.deleteAttribute('color');
    b.simColored = false;
    b.look = null;
    this.vp.styleBody(b);
  }

  /** The moved shape: each member's stations moved by the loads, drawn so the largest move is a share of the frame. */
  drawMoved() {
    if (!this.moved) return;
    const res = this.results();
    let most = 0;
    for (const r of res.values()) most = Math.max(most, r.maxMove);
    if (!(most > 0)) return;
    this.movedScale = ((this.diag || 100) * MOVED_SHARE) / most;
    for (const r of res.values()) {
      if (!r.stations.length) continue;
      const pts = r.stations.map((st) => st.p.map((v, k) => v + st.d[k] * this.movedScale));
      this.group.add(movedLine(pts, this.markSize()));
    }
  }

  showLegend() {
    const kind = this.result, scale = scaleOf(kind, this.results());
    const el = h('div', { class: 'sim-legend', role: 'img', 'aria-label': `${RESULT_KINDS[kind].legend} legend` },
      h('div', { class: 'sim-lg-title' }, `${RESULT_KINDS[kind].legend}${scale.unit ? ` (${scale.unit})` : ''}`),
      h('div', { class: 'sim-lg-bar', style: { background: legendBar(kind) } }),
      h('div', { class: 'sim-lg-ticks' }, scale.ticks.map((t) => h('span', { style: { left: `${t.at * 100}%` } }, t.text))),
      h('div', { class: 'sim-lg-sub' }, scale.sub));
    this.legend?.remove();
    this.legend = el;
    this.app.ui.canvasWrap.append(el);
    // beside the browser when the browser is at the canvas's left (the mockup's place), else at the canvas's corner
    const br = document.getElementById('browser'), wrap = this.app.ui.canvasWrap.getBoundingClientRect();
    const r = br?.offsetParent ? br.getBoundingClientRect() : null;
    if (r && r.left - wrap.left < 40 && r.top - wrap.top < 40) el.style.left = `${Math.round(r.right - wrap.left + 8)}px`;
  }

  // ------------------------------------------------------------------ solving
  async solve() {
    const app = this.app;
    let st = this.study();
    if (!st) {
      this.change('New Study', (data) => newStudy(data));
      st = this.study();
    }
    if (this.isNew(st)) return this.solveStudy(st); // (c117s)
    this.membersStale = true;
    await this.loadMembers();
    if (!this.members.length) { toast('No frame members to check: DESIGN > STEEL > CREATE > Insert Frame builds them', 'error', 5000); return null; }
    let run;
    try {
      run = solveStudy(app, st, this.members);
    } catch (e) {
      toast(`Solve failed: ${e.message || e}`, 'error', 6000);
      return null;
    }
    if (!run.ok) {
      toast(run.error, 'error', 7000);
      this.run = null;
      this.refresh();
      return run;
    }
    this.run = run;
    this.solvedKey = this.studyKey();
    run.key = this.solvedKey; run.studyId = st.id; this.runs.set(st.id, run); // (c117s)
    this.panelClosed = false;
    if (this.picked && !run.results.has(this.picked)) this.picked = null;
    if (app.tab !== RESULTS_TAB) app.setTab(RESULTS_TAB); else this.refresh();
    app.browser.render();
    app.refreshToolbarState();
    return run;
  }

  setResult(kind) {
    // (c117s) the new studies' results
    if (this.run?.ok && this.isNew(this.study())) { this.view.setResult(kind); if (this.app.tab !== RESULTS_TAB) this.app.setTab(RESULTS_TAB); else this.refresh(); this.app.browser.render(); this.app.refreshToolbarState(); return; }
    if (!RESULT_KINDS[kind]) return;
    this.result = kind;
    if (this.app.tab !== RESULTS_TAB) this.app.setTab(RESULTS_TAB); else this.refresh();
    this.app.browser.render();
    this.app.refreshToolbarState();
  }

  setMoved(on) { this.moved = !!on; this.refresh(); this.app.refreshToolbarState(); }

  finishResults() { this.app.setTab(SETUP_TAB); }

  async report() {
    const app = this.app;
    if (!this.run?.ok) { toast('Solve the study first: SETUP > SOLVE > Solve', 'info'); return null; }
    if (this.isNew(this.study())) return this.reportNew(); // (c117s)
    try {
      const path = await host.printPdf({ html: simReportHTML(this.run, { docName: app.doc.name, study: this.study(), stale: this.stale, gradeOf: (m) => gradeByKey(this.study()?.grades?.[m.bodyId] || defaultGrade(app, m)), members: this.members }), landscape: false, pageSize: 'Letter', defaultName: `${app.doc.name} frame study.pdf` });
      if (path) toast(`PDF saved: ${path}`, 'ok');
      return path;
    } catch (e) {
      toast(`Print failed: ${e.message}`, 'error');
      return null;
    }
  }

  // ------------------------------------------------------------------ the RESULTS panel
  showPanel() {
    if (!this.panel) this.panel = shopPanel(this.app, { id: 'sim-results', title: 'RESULTS', key: 'sim-results', minW: 260, minH: 200, onClose: () => { this.panelClosed = true; this.picked = null; this.app.setSelection([]); } });
    const p = this.panel;
    const run = this.run;
    if (run?.ok && this.isNew(this.study())) { this.showPanelNew(); return; } // (c117s)
    if (!run?.ok) {
      fill(p.body, hint(this.isNew(this.study()) ? 'Solve the study to see its results: SETUP > SOLVE > Solve.' : 'Solve the study to see how the frame holds: SETUP > SOLVE > Solve.'), button('Solve', 'sim-solve', () => this.solve(), false, 'Solve the study', { primary: true }));
      p.show();
      return;
    }
    const res = this.results();
    const least = leastWords(res);
    const rows = [...res.values()].sort((a, b) => a.sf - b.sf);
    const steps = rows.map((r) => ({ label: `${r.role} ${r.name}`, icon: 'sim-member', badge: fmtSf(r.sf), status: SEV[bandOf(r.sf)], title: `${r.role} ${r.name}: safety factor ${fmtSf(r.sf)}` }));
    const list = stepRows(steps, { onPick: (i) => this.pickMember(rows[i].bodyId) });
    const k = rows.findIndex((r) => r.bodyId === this.picked);
    if (k >= 0) list.setCurrent(k, -1);
    const r = this.picked ? res.get(this.picked) : null;
    fill(p.body,
      this.stale ? h('div', { class: 'sim-stale' }, hint('Out of date: the study or the frame changed since it was solved.'), button('Solve Again', 'sim-solve', () => this.solve(), false, 'Solve the study again')) : null,
      h('div', { class: 'sim-least' }, h('span', { class: `sim-sf ${least.band}` }, fmtSf(least.sf)), hint(least.text)),
      run.issues?.length ? checkRows(run.issues.map((x, i) => ({ key: `i${i}`, sev: 'warn', text: x.text }))).el : null,
      section('MEMBERS', list.el),
      r ? section(`${r.role.toUpperCase()} ${r.name}`, infoRows(this.memberRows(r))) : null,
      hint(CHECK_NOTE));
    p.show();
  }

  memberRows(r) {
    const m = this.member(r.bodyId);
    const g = gradeByKey(this.study()?.grades?.[r.bodyId] || (m ? defaultGrade(this.app, m) : null));
    return [
      ['Safety factor', `${fmtSf(r.sf)}: ${r.why === 'buckling under compression' ? 'buckling' : r.why === 'shear' ? 'shear' : 'bending and axial force'}`],
      ['Where', r.why === 'buckling under compression' ? 'its whole length' : whereOn(r, r.sfAt)],
      ['Grade', g ? `${g.name}, Fy ${g.Fy_ksi} ksi` : null],
      ['Stress', fmtKsi(r.sigma), 'The largest edge stress along it'],
      ['Sag', r.role === 'Column' ? null : `${fmtSpan(r.span)} (${fmtMove(r.sag)})`, 'How far it bows from the line between its moved ends'],
      ['Moves', fmtMove(r.maxMove), 'The most any point of it moves'],
      ['Tension', r.tension > 0.5 ? `${fmtLb(r.tension)} lb` : null],
      ['Compression', r.compression > 0.5 ? `${fmtLb(r.compression)} lb` : null],
      ['Buckling', r.buckle ? `safety factor ${fmtSf(r.buckle.sf)}` : null, 'AISC 360 E3, its length between joints, K = 1'],
      ['Bending', r.moment > 0.5 ? `${fmtLb(r.moment)} lb·in${r.weak ? ', about its weak axis' : ''}` : null, r.weak ? 'It lies on its side: turn it 90° in Insert Frame (Rotation) if it stands the other way' : undefined],
      ['Shear', r.shear > 0.5 ? `${fmtLb(r.shear)} lb` : null],
    ];
  }

  /** A member picked in the panel or the canvas: lit, and shown in full in the panel. */
  pickMember(bodyId) {
    this.picked = this.picked === bodyId ? null : bodyId;
    this.app.setSelection(this.picked ? [{ kind: 'body', bodyId }] : []);
    this.refresh();
    this.app.browser.render();
  }

  // ------------------------------------------------------------------ the browser: the studies
  renderBrowser(B) {
    const studies = this.studies();
    const act = this.study();
    if (!studies.length) {
      B.row({ key: 'simNone', label: 'No study yet', icon: 'sim-study', onDbl: () => this.app.runCommand('sim.newStudy'), onMenu: (e) => showMenu([{ label: 'New Study', icon: 'sim-study', action: () => this.app.runCommand('sim.newStudy') }], { x: e.clientX, y: e.clientY }) });
      return;
    }
    for (const st of studies) {
      const key = `simStudy_${st.id}`;
      const on = st === act;
      B.open[key] ??= on;
      B.row({
        key, label: st.name, icon: 'sim-study', radio: on, badge: this.isNew(st) ? typeLabel(st) : undefined, onRadio: () => this.change('Activate Study', (d) => setActive(d, st.id)),
        editable: (n) => { const t = String(n || '').trim(); if (t && t !== st.name) this.change('Rename Study', (d) => renameStudy(d, st.id, t)); },
        onMenu: (e) => showMenu([
          { label: 'Activate', icon: 'sim-study', disabled: on, action: () => this.change('Activate Study', (d) => setActive(d, st.id)) },
          { label: 'Rename…', icon: 'edit', action: async () => { const n = (await promptText('Rename study', 'Name', st.name))?.trim(); if (n && n !== st.name) this.change('Rename Study', (d) => renameStudy(d, st.id, n)); } },
          { sep: true },
          { label: 'New Study', icon: 'sim-study', action: () => this.app.runCommand('sim.newStudy') },
          { label: 'Delete', icon: 'delete', action: () => this.change('Delete Study', (d) => deleteStudy(d, st.id)) },
        ], { x: e.clientX, y: e.clientY }),
      });
      if (!B.open[key] || !on) continue;
      if (isSolid(st)) this.view.browserStudy(B, st); else this.browserStudy(B, st); // (c117s)
    }
  }

  browserStudy(B, st) {
    const app = this.app;
    // (c117s) a frame's vibration or buckling: its modes row
    if (this.isNew(st) && this.run?.ok) B.row({ depth: 1, label: `Results: ${this.run.modes.length} mode${this.run.modes.length === 1 ? '' : 's'}`, icon: 'sim-results', status: this.stale ? 'warn' : undefined, onClick: () => app.setTab(RESULTS_TAB) });
    const menuAt = (e, items) => showMenu(items, { x: e.clientX, y: e.clientY });
    const folder = (key, label, icon, count, kids, onMenu) => {
      B.open[key] ??= false;
      B.row({ depth: 1, key: count ? key : undefined, label, icon, badge: `(${count})`, onMenu });
      if (count && B.open[key]) kids();
    };
    // Members: each with its section and grade
    folder('simMembers', 'Members', 'folder', this.members.length, () => {
      for (const m of this.members) {
        const g = gradeByKey(st.grades?.[m.bodyId] || defaultGrade(app, m));
        const r = this.run?.results?.get(m.bodyId);
        const row = B.row({ depth: 2, label: m.label || m.name || 'Member', icon: 'sim-member', badge: g ? g.name.replace(/^ASTM /, '') : undefined, status: r ? SEV[bandOf(r.sf)] : undefined, onClick: () => this.pickMember(m.bodyId), onMenu: (e) => menuAt(e, [{ label: 'Study Materials…', icon: 'sim-materials', action: () => app.runCommand('sim.materials', { members: [m.bodyId] }) }]) });
        if (m.bodyId === this.picked) row.classList.add('selected');
      }
    });
    folder('simSupports', 'Supports', 'folder', (st.supports || []).length, () => {
      for (const s of st.supports) {
        B.row({ depth: 2, label: `${STUDY_KINDS[s.kind]} at ${fmtXYZ(s.at)}`, icon: SUPPORT_ICON[s.kind], onDbl: () => app.runCommand('sim.support', { edit: s.id }), onMenu: (e) => menuAt(e, [
          { label: 'Edit…', icon: 'edit', action: () => app.runCommand('sim.support', { edit: s.id }) },
          { label: 'Delete', icon: 'delete', action: () => this.change('Delete Support', (d) => removeItem(activeStudy(d), s.id)) },
        ]) });
      }
    }, (e) => menuAt(e, ['fixed', 'pinned', 'roller'].map((k) => ({ label: STUDY_KINDS[k], icon: SUPPORT_ICON[k], action: () => app.runCommand(`sim.${k}`) }))));
    folder('simLoads', 'Loads', 'folder', (st.loads || []).length, () => {
      for (const ld of st.loads) {
        const cmd = ld.kind === 'line' ? 'sim.spread' : 'sim.force';
        B.row({ depth: 2, label: loadWords(ld, this), icon: ld.kind === 'line' ? 'sim-spread' : 'sim-force', onDbl: () => app.runCommand(cmd, { edit: ld.id }), onMenu: (e) => menuAt(e, [
          { label: 'Edit…', icon: 'edit', action: () => app.runCommand(cmd, { edit: ld.id }) },
          { label: 'Delete', icon: 'delete', action: () => this.change('Delete Load', (d) => removeItem(activeStudy(d), ld.id)) },
        ]) });
      }
    });
    B.row({ depth: 2, label: 'Own Weight', icon: 'sim-weight', badge: st.selfWeight !== false ? 'On' : 'Off', onDbl: () => app.runCommand('sim.ownWeight'), onMenu: (e) => menuAt(e, [{ label: 'Own Weight', icon: 'sim-weight', checked: st.selfWeight !== false, action: () => app.runCommand('sim.ownWeight') }]) });
    folder('simEnds', 'Pinned Ends', 'folder', (st.ends || []).length, () => {
      for (const e of st.ends) {
        const m = this.member(e.member);
        B.row({ depth: 2, label: `${m?.label || 'Member'}: ${e.end === 'both' ? 'both ends' : e.end === 'a' ? 'start' : 'end'}`, icon: 'sim-ends', onMenu: (ev) => menuAt(ev, [
          { label: 'Not Pinned', icon: 'delete', action: () => this.change('Pinned Ends Off', (d) => setEnd(activeStudy(d), e.member, null)) },
        ]) });
      }
    });
    if (this.run?.ok && this.run.results) {
      const least = leastWords(this.results());
      B.row({ depth: 1, label: `Results: ${RESULT_KINDS[this.result].label}`, icon: 'sim-results', badge: fmtSf(least.sf), status: this.stale ? 'warn' : SEV[least.band], onClick: () => app.setTab(RESULTS_TAB) });
    }
  }

  // --- c117s --- the new study types: drawing, solving, the panel, the report
  /** Draw a new-kind study: its marks on SETUP, its results on RESULTS. */
  refreshNew(st) {
    const solid = isSolid(st);
    this.uncolor();
    const size = solid ? this.solidMarkSize() : this.markSize();
    this._drawnSize = size;
    const results = this.onResults && this.run?.ok;
    if (solid) {
      if (!results) this.view.drawSetup(this.group, size);
    } else this.drawMarks(!results);
    if (results) {
      this.view.drawResults(this.group, size);
      this.showLegendNew();
    } else {
      this.view.clearResults();
      this.legend?.remove();
      this.legend = null;
    }
    if (this.vp.outlineBodies) { this.vp.outlineBodies = false; this.vp.refreshHighlights(); }
    if (this.onResults && !this.panelClosed) this.showPanel(); else this.panel?.hide();
    this.vp.requestRender();
  }
  /** The marks' size over solid bodies: about MARK_PX on screen at the bodies' middle. */
  solidMarkSize() {
    // the study's bodies' own boxes (not the overlay: the marks would grow themselves)
    const box = new THREE.Box3();
    for (const b of this.vp.bodies.values()) if (b.mesh?.geometry?.boundingBox && (b.group.visible || this.view.hidden.has(b.id))) box.union(b.mesh.geometry.boundingBox);
    if (box.isEmpty()) return 1;
    const c = [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2];
    this.diag = Math.hypot(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z);
    const p = this.vp.toScreen(c), q = this.vp.toScreen([c[0] + 10, c[1], c[2]]), r = this.vp.toScreen([c[0], c[1], c[2] + 10]);
    const px = Math.max(Math.hypot(q.x - p.x, q.y - p.y), Math.hypot(r.x - p.x, r.y - p.y)) / 10;
    return px > 0 ? Math.min(this.diag * 0.2, MARK_PX / px) : this.diag * 0.02;
  }
  showLegendNew() {
    const spec = this.view.legendSpec();
    this.legend?.remove();
    this.legend = null;
    if (!spec) return;
    const el = h('div', { class: 'sim-legend', role: 'img', 'aria-label': `${spec.title} legend` },
      h('div', { class: 'sim-lg-title' }, spec.title),
      spec.bar ? h('div', { class: 'sim-lg-bar', style: { background: spec.bar } }) : null,
      spec.ticks.length ? h('div', { class: 'sim-lg-ticks' }, spec.ticks.map((t) => h('span', { style: { left: `${t.at * 100}%` } }, t.text))) : null,
      h('div', { class: 'sim-lg-sub' }, spec.sub));
    this.legend = el;
    this.app.ui.canvasWrap.append(el);
    const br = document.getElementById('browser'), wrap = this.app.ui.canvasWrap.getBoundingClientRect();
    const r = br?.offsetParent ? br.getBoundingClientRect() : null;
    if (r && r.left - wrap.left < 40 && r.top - wrap.top < 40) el.style.left = `${Math.round(r.right - wrap.left + 8)}px`;
  }

  /**
   * Solve a study of the new kinds (a solid study in the worker with a progress window and Cancel; a frame's modes or
   * buckling here). show: false keeps the view where it is (Compare solving a study). -> the run, or null.
   */
  async solveStudy(st, { show = true } = {}) {
    const app = this.app;
    let run;
    if (!isSolid(st)) {
      this.membersStale = true;
      await this.loadMembers();
      if (!this.members.length) { toast('No frame members to check: DESIGN > STEEL > CREATE > Insert Frame builds them', 'error', 5000); return null; }
      try { run = solveFrameDynamic(app, st, this.members); } catch (e) { toast(`Solve failed: ${e.message || e}`, 'error', 6000); return null; }
    } else {
      if (this.solving) { toast('A solve is running: wait for it, or Cancel it', 'info'); return null; }
      const ac = new AbortController();
      const line = h('div', { class: 'sim-prog-line' }, `Solving ${st.name}…`);
      const bar = h('progress', { class: 'sim-prog', max: '1', value: '0', 'aria-label': 'Solve progress' });
      const prog = modal({ title: 'SOLVING', key: 'modal:SOLVING', width: 380, body: h('div', { class: 'ms-dlg sim-prog-body' }, line, bar), buttons: [{ label: 'Cancel', action: () => { ac.abort(); return false; } }] });
      this.solving = { study: st.id, ac, prog, stage: '', share: 0 };
      const t0 = Date.now();
      try {
        run = await solveSolid(app, st, {
          signal: ac.signal,
          onProgress: (stage, share) => {
            if (this.solving) { this.solving.stage = stage; this.solving.share = share; }
            line.textContent = `${st.name}: ${stage}… (${Math.round((Date.now() - t0) / 1000)} s)`;
            bar.value = String(Math.max(0, Math.min(1, share || 0)));
          },
        });
      } catch (e) {
        prog.close();
        this.solving = null;
        if (e instanceof SolveCancelled || e?.name === 'SolveCancelled') { toast('Solve stopped', 'info', 2500); return { ok: false, error: 'Solve cancelled', cancelled: true }; }
        const msg = e?.message || String(e);
        toast(`Solve failed: ${msg}`, 'error', 7000); // (0.116.0 m116: as the frame path says it)
        return { ok: false, error: msg };
      }
      prog.close();
      this.solving = null;
    }
    if (!run.ok) { toast(run.error, 'error', 7000); return run; }
    run.studyId = st.id;
    run.key = this.keyOf(st);
    this.runs.set(st.id, run);
    if (!show || this.study()?.id !== st.id) return run;
    this.run = run;
    this.view.mode = 0;
    this.view.threshold = null;
    this.view.clearProbes();
    this.panelClosed = false;
    if (app.tab !== RESULTS_TAB) app.setTab(RESULTS_TAB); else this.refresh();
    app.browser.render();
    app.refreshToolbarState();
    if (run.lost) toast(`${run.lost} picked face${run.lost === 1 ? ' is' : 's are'} gone from the model: left out of the solve`, 'warn', 5000);
    return run;
  }

  showPanelNew() {
    const p = this.panel;
    fill(p.body,
      this.stale ? h('div', { class: 'sim-stale' }, hint('Out of date: the study or the model changed since it was solved.'), button('Solve Again', 'sim-solve', () => this.solve(), false, 'Solve the study again')) : null,
      ...this.view.panelRows());
    p.show();
  }

  async reportNew() {
    const app = this.app, st = this.study();
    try {
      const path = await host.printPdf({ html: studyReportHTML(this.run, { docName: app.doc.name, study: st, stale: this.stale, view: this.view, members: this.members }), landscape: false, pageSize: 'Letter', defaultName: `${app.doc.name} ${st.name}.pdf` });
      if (path) toast(`PDF saved: ${path}`, 'ok');
      return path;
    } catch (e) {
      toast(`Print failed: ${e.message}`, 'error');
      return null;
    }
  }
  /** The results a run can show (the ribbon's buttons ask). */
  canShow(kind) { return resultsOf(this.run).includes(kind); }
  // --- end c117s ---

}

// the results' colours: lit like the bodies, each vertex its own colour
const RESULT_MAT = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
