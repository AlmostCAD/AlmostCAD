// SIMULATION's view of the c117s studies (SimWorkspace hands them over): on SETUP a solid study's supports, loads,
// heat, mesh refinements and shape regions drawn on their faces (each list a tint and a mark at the face); on RESULTS
// the solved mesh's surface coloured by the result picked (safety factor, stress, displacement, temperature, heat flux,
// a mode's shape, the optimized density, or the optimized shape), drawn moved, animated, probed by a click, with its
// legend; a frame's modes and buckling shapes as moved lines. The panel's rows and the browser's study rows are made
// here too. The results are not kept with the design: Solve works them out again.
import * as THREE from 'three';
import { h, showMenu, promptText, toast } from '../ui/dom.js';
import { parseLength } from '../core/units.js'; // 0.116.0 m116: Probe a Point…
import { section, hint, button, infoRows, stepRows, selectRow } from '../shop/panel.js';
import { sliderRow } from '../ui/sliderrow.js';
import { COLORS } from '../view/viewport.js';
import { forceMark, supportMark, movedLine, clearGroup } from './glyphs.js';
import { MOMENT_AXES } from './solid/moment.js'; // 0.116.0 m116
import { RAINBOW, BAND_COLORS, ramp, sfPos, scaleOf, legendBar, fmtSf, fmtKsi, fmtIn, fmtMove, bandOf, ASD_OMEGA } from './results.js';
import { STUDY_TYPES, typeOf, isSolid, itemWords, SUPPORT_KINDS, THERMAL_KINDS, CONTACT_KINDS, DIR_VEC, removeSolidItem, fmtHz, fmtF, fmtFactor, SOLID_NOTE, allItems } from './solidStudy.js';
import { activeStudy } from './doc.js';
import { solidGrade, studyBodies, gradeAssumed } from './solidRun.js';
import { bodyName } from '../fab/run.js';
import { shapeSurface, nodeDensity, shapeVolumeAt } from './topo/shape.js';
import { unpackFaces } from './solid/job.js';

const v3 = (p) => new THREE.Vector3(p[0], p[1], p[2]);
const trim = (v, d) => String(Math.round(v * 10 ** d) / 10 ** d);
const fmtFlux = (q) => `${trim(q, q < 100 ? 2 : 0)} BTU/hr·ft²`;
const pct = (v) => `${trim(v * 100, 1)}%`;

/** The results each kind of run shows, in the ribbon's order: id -> {label, legend, unit, sub}. */
export const SOLID_RESULTS = Object.freeze({
  sf: { label: 'Safety Factor', legend: 'Safety factor', unit: '', sub: 'against yield' },
  stress: { label: 'Stress', legend: 'Von Mises stress', unit: 'ksi', sub: 'the stress that yields the metal' },
  deflection: { label: 'Displacement', legend: 'Displacement', unit: 'in', sub: 'how far it moves' },
  temperature: { label: 'Temperature', legend: 'Temperature', unit: '°F', sub: 'steady state' },
  flux: { label: 'Heat Flux', legend: 'Heat flux', unit: 'BTU/hr·ft²', sub: 'the heat flowing through' },
  mode: { label: 'Mode Shapes', legend: 'Relative movement', unit: '', sub: 'a mode has a shape, not a size' },
  density: { label: 'Shape', legend: 'Material kept', unit: '', sub: 'removed (0) to kept (1)' },
});

/** Which results a run has. */
export function resultsOf(run) {
  if (!run?.ok) return [];
  if (run.kind === 'frame') return ['mode'];
  const f = run.fields || {};
  const out = [];
  if (f.sf) out.push('sf');
  if (f.vm) out.push('stress');
  if (f.umag) out.push('deflection');
  if (f.T) out.push('temperature');
  if (f.flux) out.push('flux');
  if (run.modes?.length) out.push('mode');
  if (run.shape) out.push('density');
  return out;
}

// a result's surface: lit, its own colour at each corner
const RESULT_MAT = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const GHOST_MAT = new THREE.MeshBasicMaterial({ color: COLORS.trail, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
const SHAPE_MAT = new THREE.MeshLambertMaterial({ color: COLORS.simShape, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
// what each list's faces are tinted with on SETUP (the icon set's palette: the accent for supports, yellow loads,
// orange heat in, the trail's mid-tone for convection and radiation, green kept, red empty)
const TINT = { supports: COLORS.simSupport, loads: COLORS.simLoad, thermal: COLORS.cutGlow, 'mesh.refine': COLORS.trail, 'shape.preserve': COLORS.simPreserve, convection: COLORS.trail };

export class StudyView {
  constructor(ws) {
    this.ws = ws;
    this.app = ws.app;
    this.vp = ws.vp;
    this.result = null;        // the result shown (SOLID_RESULTS key)
    this.mode = 0;             // the mode shown (modal, buckling)
    this.animate = false;      // the moved shape swinging
    this.probeOn = false;      // a click on the surface places a probe
    this.probes = [];          // [{p, text, label}]
    this.threshold = null;     // the shape's cut (Shape Optimization)
    this.faceCache = new Map(); // ref json -> {bodyId, i} | null
    this.resGroup = new THREE.Group();
    this.resGroup.name = 'simulation results';
    this.resGroup.visible = false;
    this.vp.groups.overlay.add(this.resGroup);
    this.hidden = new Set();   // bodies put out of sight under a result
  }

  study() { return this.ws.study(); }
  get run() { return this.ws.run; }
  nameOf = (id) => bodyName(this.app, id);

  // ------------------------------------------------------------------ SETUP: the study's marks on its faces
  /** Find the study's stored faces again (once a reference; a redraw follows). */
  async resolve(st) {
    const want = [];
    for (const it of allItems(st)) for (const r of it.item.faces || []) { const k = refKey(r); if (!this.faceCache.has(k) && !want.some((w) => w.k === k)) want.push({ k, r }); }
    if (!want.length) return false;
    let found = [];
    try { found = await this.app.kernel.call('resolveRefs', { index: this.app.doc.marker - 1, refs: want.map(({ r }) => ({ kind: 'face', body: r.body, sig: r.sig, ...(r.nm ? { nm: r.nm } : {}) })) }); } catch { found = []; }
    want.forEach(({ k }, i) => this.faceCache.set(k, found[i] || null));
    return true;
  }
  /** The model was rebuilt: faces are found again. */
  forget() { this.faceCache.clear(); }

  drawSetup(group, size) {
    const st = this.study();
    if (!isSolid(st)) return;
    const missing = [];
    for (const { item, list } of allItems(st)) {
      const faces = (item.faces || []).map((r) => this.faceCache.get(refKey(r))).filter(Boolean);
      if ((item.faces || []).some((r) => !this.faceCache.has(refKey(r)))) missing.push(item);
      const color = item.kind === 'convection' || item.kind === 'radiation' ? TINT.convection : TINT[list] ?? COLORS.trail;
      for (const f of faces) {
        const tint = this.faceTint(f, color);
        if (tint) group.add(tint);
      }
      // a mark at the faces' middle (the first face's): the support's, the force's arrow, a pressure's arrows into it
      const c = faces.length ? this.faceCentre(faces[0]) : null;
      if (!c) continue;
      if (list === 'supports') group.add(supportMark(c.p, item.kind === 'fixed' ? 'fixed' : item.kind === 'pin' ? 'pinned' : 'roller', size, c.n));
      else if (list === 'loads' && item.kind === 'moment') {
        // (0.116.0 m116) a moment: the double arrow along its axis at the faces' middle (right-hand rule)
        const ax = MOMENT_AXES[item.axis] || MOMENT_AXES['+z'];
        for (const q of momentArrows(c.p, ax, size)) { const a = forceMark(q, ax, size); if (a) group.add(a); }
      } else if (list === 'loads') {
        const dir = item.kind === 'pressure' || item.dir === 'normal' ? c.n.map((v) => -v) : DIR_VEC[item.dir] || DIR_VEC.down;
        for (const f of faces) { const cf = this.faceCentre(f); const a = cf && forceMark(cf.p, dir, size); if (a) group.add(a); }
      } else if (list === 'thermal' && item.kind !== 'internal') {
        const a = forceMark(c.p, item.kind === 'heat' ? c.n.map((v) => -v) : c.n, size * 0.8, color);
        if (a) group.add(a);
      }
    }
    // the dialog open: its picks drawn as they will be kept (its preview)
    const pend = this.app.command?.pendingMark?.();
    if (pend) for (const f of pend.faces || []) {
      const c = this.faceCentre(f);
      if (!c) continue;
      if (pend.arrow && pend.twice) { for (const q of momentArrows(c.p, pend.arrow, size)) { const a = forceMark(q, pend.arrow, size, pend.color ?? COLORS.simLoad); if (a) group.add(a); } }
      else if (pend.arrow) { const a = forceMark(c.p, pend.arrow === 'in' ? c.n.map((v) => -v) : pend.arrow === 'out' ? c.n : pend.arrow, size, pend.color ?? COLORS.simLoad); if (a) group.add(a); }
      if (pend.support) group.add(supportMark(c.p, pend.support, size, c.n));
    }
    if (missing.length) this.resolve(st).then((more) => { if (more) this.ws.refresh(); });
  }

  /** A face's triangles as a tint over the body (model coordinates, as the body's own display data). */
  faceTint({ bodyId, i }, color) {
    const b = this.vp.bodies.get(bodyId);
    const d = b?.data;
    if (!d || !b.group.visible) return null;
    const s = d.faceRanges[2 * i], c = d.faceRanges[2 * i + 1];
    if (!(s >= 0)) return null;
    const pos = new Float32Array(c * 3);
    for (let k = 0; k < c; k++) { const v = d.indices[s + k]; pos[3 * k] = d.positions[3 * v]; pos[3 * k + 1] = d.positions[3 * v + 1]; pos[3 * k + 2] = d.positions[3 * v + 2]; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, side: THREE.DoubleSide }));
    m.renderOrder = 6;
    m.userData.noPick = true;
    const off = this.vp.bodyOffset(bodyId);
    m.position.set(off[0], off[1], off[2]);
    return m;
  }
  /** A face's middle (area weighted) and its outward normal (the mean of its triangles'). */
  faceCentre({ bodyId, i }) {
    const d = this.vp.bodies.get(bodyId)?.data;
    if (!d) return null;
    const s = d.faceRanges[2 * i], c = d.faceRanges[2 * i + 1];
    if (!(s >= 0) || !c) return null;
    const P = d.positions, I = d.indices;
    let A = 0;
    const m = [0, 0, 0], n = [0, 0, 0];
    let best = null;
    for (let k = s; k < s + c; k += 3) {
      const a = [P[3 * I[k]], P[3 * I[k] + 1], P[3 * I[k] + 2]], b = [P[3 * I[k + 1]], P[3 * I[k + 1] + 1], P[3 * I[k + 1] + 2]], q = [P[3 * I[k + 2]], P[3 * I[k + 2] + 1], P[3 * I[k + 2] + 2]];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
      const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const ar = Math.hypot(...x) / 2;
      A += ar;
      for (let t = 0; t < 3; t++) { m[t] += (ar * (a[t] + b[t] + q[t])) / 3; n[t] += x[t] / 2; }
      const cen = [(a[0] + b[0] + q[0]) / 3, (a[1] + b[1] + q[1]) / 3, (a[2] + b[2] + q[2]) / 3];
      if (!best || ar > best.ar) best = { ar, cen };
    }
    if (!(A > 0)) return null;
    let p = m.map((v) => v / A);
    const nl = Math.hypot(...n);
    // a curved face's middle can be off it (a hole's axis): its biggest triangle's middle instead
    if (nl < 0.5 * A) p = best.cen;
    const nn = nl > 1e-12 ? n.map((v) => v / nl) : [0, 0, 1];
    const off = this.vp.bodyOffset(bodyId);
    return { p: p.map((v, k) => v + off[k]), n: nn };
  }

  // ------------------------------------------------------------------ RESULTS
  /** The result shown on this run (the first it has when the one picked is not one of its). */
  shown() {
    const have = resultsOf(this.run);
    if (!have.length) return null;
    // a buckling or vibration study opens on its modes, the others on their first result
    if (!have.includes(this.result)) this.result = have.includes('mode') ? 'mode' : have[0];
    return this.result;
  }

  setResult(kind) {
    this.result = kind;
    this.clearProbes();
  }

  /** Draw the results of a solid run, or a frame's mode lines; returns false when there is nothing to draw. */
  drawResults(group, size) {
    const run = this.run;
    if (!run?.ok) return false;
    const kind = this.shown();
    if (run.kind === 'frame') { this.drawFrameMode(group, size); return true; }
    this.buildMesh(kind);
    this.resGroup.visible = true;
    this.hideBodies(true);
    return true;
  }

  /** The values of the result shown, one a node, and its scale. */
  values(kind) { return fieldScale(this.run, kind, this.mode); }
  /** How the surface moves for the result shown: {u (3 a node), scale} or null. */
  movement(kind) {
    const run = this.run;
    if (kind === 'mode') {
      const m = run.modes[this.mode] || run.modes[0];
      return { u: m.shape, scale: (this.diag() * 0.1) / 1 };
    }
    if (run.fields?.u && this.ws.moved && kind !== 'temperature' && kind !== 'flux' && kind !== 'density') {
      const most = run.summary.maxMove || 0;
      return most > 0 ? { u: run.fields.u, scale: (this.diag() * 0.05) / most } : null;
    }
    return null;
  }
  diag() {
    const N = this.run?.mesh?.nodes;
    if (!N) return 10;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < N.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], N[i + k]); hi[k] = Math.max(hi[k], N[i + k]); }
    return Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 10;
  }

  colorOf(val, sc) { return colorOfValue(val, sc); }

  buildMesh(kind) {
    const run = this.run;
    clearGroup(this.resGroup);
    this.meshObj = null;
    if (kind === 'density' && run.shape) { this.buildShape(); return; }
    const N = run.mesh.nodes, tri = run.mesh.tri;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N.length);
    pos.set(N);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(tri, 1));
    geo.setAttribute('color', new THREE.BufferAttribute(vertexColors(this.values(kind)), 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, RESULT_MAT);
    mesh.userData.simResult = true;
    this.resGroup.add(mesh);
    this.meshObj = mesh;
    this.base = N;
    const mv = this.movement(kind);
    this.mv = mv;
    if (mv) {
      // the shape as it was, faint, under the moved one
      const g0 = new THREE.BufferGeometry();
      g0.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(N), 3));
      g0.setIndex(new THREE.BufferAttribute(tri, 1));
      const ghost = new THREE.Mesh(g0, GHOST_MAT);
      ghost.userData.noPick = true;
      ghost.renderOrder = 3;
      this.resGroup.add(ghost);
      this.place(this.animate ? 0 : 1);
    }
    if (this.animate) this.startAnim(); else this.stopAnim();
  }
  /** The moved positions at a share of the movement shown (1: all of it; -1: the other way). */
  place(t) {
    const mesh = this.meshObj, mv = this.mv;
    if (!mesh || !mv) return;
    const pos = mesh.geometry.attributes.position, N = this.base, u = mv.u;
    for (let i = 0; i < N.length; i++) pos.array[i] = N[i] + u[i] * mv.scale * t;
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingSphere();
    this.vp.requestRender();
  }
  startAnim() {
    if (this.raf) return;
    const t0 = performance.now();
    const isMode = this.result === 'mode';
    const step = () => {
      if (!this.animate || !this.ws.active) { this.raf = null; return; }
      const ph = ((performance.now() - t0) / 1600) * 2 * Math.PI;
      const t = isMode ? Math.sin(ph) : (1 - Math.cos(ph)) / 2;
      if (this.run?.kind === 'frame') this.placeFrame(t); else this.place(t);
      this.frames = (this.frames || 0) + 1;
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
  stopAnim() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = null; }
  setAnimate(on) {
    this.animate = !!on;
    if (!this.animate) { this.stopAnim(); if (this.run?.kind === 'frame') this.placeFrame(1); else this.place(1); } else this.startAnim();
  }

  /** The optimized shape: its smooth surface at the threshold (cut again when the slider moves). */
  buildShape() {
    const s = this.run.shape;
    if (this.threshold === null) this.threshold = s.threshold;
    let surf = s;
    if (Math.abs(this.threshold - s.threshold) > 1e-9) {
      const mesh = { nodes: s.nodes, tets: s.corners };
      this._faces ||= unpackFaces(s.faces);
      surf = shapeSurface(mesh, s.density, { threshold: this.threshold, faces: this._faces });
    }
    this.surface = surf;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(surf.positions), 3));
    geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(surf.indices), 1));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, SHAPE_MAT);
    m.userData.simResult = true;
    this.resGroup.add(m);
    this.meshObj = m;
    // the design space, faint
    const N = this.run.mesh.nodes;
    const g0 = new THREE.BufferGeometry();
    g0.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(N), 3));
    g0.setIndex(new THREE.BufferAttribute(this.run.mesh.tri, 1));
    const ghost = new THREE.Mesh(g0, GHOST_MAT);
    ghost.userData.noPick = true;
    this.resGroup.add(ghost);
    this.mv = null;
  }
  /** The kept share at the threshold shown. */
  keptShare() {
    const s = this.run?.shape;
    if (!s) return null;
    return shapeVolumeAt({ nodes: s.nodes, tets: s.corners }, s.density, this.threshold ?? s.threshold);
  }

  /** A frame's mode: the members' moved lines (a mode's shape at a tenth of the frame's size). */
  drawFrameMode(group, size) {
    const m = this.run.modes[this.mode] || this.run.modes[0];
    if (!m) return;
    this.frameLines = [];
    const amp = (this.ws.diag || 100) * 0.1;
    for (const st of m.shape.values()) {
      const pts = st.map((s) => s.p.map((v, k) => v + s.d[k] * amp));
      const line = movedLine(pts, size);
      line.userData.stations = st;
      line.userData.amp = amp;
      group.add(line);
      this.frameLines.push(line);
    }
    if (this.animate) this.startAnim();
  }
  placeFrame(t) {
    for (const line of this.frameLines || []) {
      const st = line.userData.stations, amp = line.userData.amp;
      const pos = line.geometry.attributes.position;
      st.forEach((s, i) => { for (let k = 0; k < 3; k++) pos.array[3 * i + k] = s.p[k] + s.d[k] * amp * t; });
      pos.needsUpdate = true;
      line.computeLineDistances();
    }
    this.vp.requestRender();
  }

  /**
   * Put the bodies out of sight under a result (and back): the whole bodies group, so nothing the view restyles (a
   * selection, a dialog) brings a body back on top of the coloured mesh. `hidden` keeps the study's bodies (sizes).
   */
  hideBodies(on) {
    const g = this.vp.groups.bodies;
    if (on) {
      if (!this.bodiesHidden) { this.bodiesHidden = true; this.bodiesWere = g.visible; }
      g.visible = false;
      for (const id of this.run?.bodyIds || []) this.hidden.add(id);
    } else if (this.bodiesHidden) {
      g.visible = this.bodiesWere !== false;
      this.bodiesHidden = false;
      this.hidden.clear();
    }
    this.vp.requestRender();
  }
  clearResults() {
    this.stopAnim();
    clearGroup(this.resGroup);
    this.resGroup.visible = false;
    this.meshObj = null;
    this.frameLines = null;
    this.hideBodies(false);
    this.clearProbes();
  }

  // ------------------------------------------------------------------ the legend
  legendSpec() {
    const run = this.run, kind = this.shown();
    if (!kind) return null;
    const R = SOLID_RESULTS[kind];
    if (run.kind === 'frame') {
      const m = run.modes[this.mode];
      return { title: m ? `Mode ${this.mode + 1}: ${m.hz !== undefined ? fmtHz(m.hz) : `load x ${fmtFactor(m.factor)}`}` : 'No modes', bar: null, ticks: [], sub: run.type === 'buckling' ? 'the buckled shape (dashed)' : 'the frame as it swings (dashed)' };
    }
    if (kind === 'sf') {
      const s = scaleOf('sf', new Map());
      return { title: R.legend, bar: legendBar('sf'), ticks: s.ticks, sub: R.sub };
    }
    if (kind === 'density' && run.shape) return { title: 'Optimized shape', bar: null, ticks: [], sub: `kept: ${pct(this.keptShare() ?? 0)} of the design space` };
    const sc = this.values(kind);
    const f = (v) => (kind === 'stress' ? trim(v / 1000, v < 10000 ? 2 : 1) : kind === 'deflection' ? fmtMove(v).replace('"', '') : kind === 'temperature' ? trim(v, 1) : kind === 'flux' ? trim(v, v < 100 ? 1 : 0) : trim(v, 2));
    const title = kind === 'mode' ? `Mode ${this.mode + 1}: ${run.modes[this.mode]?.hz !== undefined ? fmtHz(run.modes[this.mode].hz) : `load x ${fmtFactor(run.modes[this.mode]?.factor ?? 0)}`}` : `${R.legend}${R.unit ? ` (${R.unit})` : ''}`;
    return { title, bar: `linear-gradient(90deg, ${RAINBOW.join(', ')})`, ticks: [{ at: 0, text: f(sc.min) }, { at: 0.5, text: f((sc.min + sc.max) / 2) }, { at: 1, text: f(sc.max) }], sub: R.sub };
  }

  // ------------------------------------------------------------------ probes
  /** A click on the result's surface: the value there, as a tag on it. Returns true when it took the click. */
  probeAt(x, y) {
    if (!this.probeOn || !this.meshObj || this.run?.kind !== 'solid') return false;
    const rc = this.vp.raycaster(x, y);
    const hit = rc.intersectObject(this.meshObj, false)[0];
    if (!hit) return false;
    const text = this.valueWords(hit);
    if (!text) return false;
    this.addProbe(hit.point.toArray(), text);
    return true;
  }
  /** The value of the result shown at a hit (barycentric over its triangle's nodes). */
  valueWords(hit) {
    const kind = this.shown();
    const f = hit.face;
    if (!f) return null;
    if (kind === 'density') return `${pct(this.keptShare() ?? 0)} kept`;
    const sc = this.values(kind);
    const P = this.meshObj.geometry.attributes.position;
    const a = new THREE.Vector3().fromBufferAttribute(P, f.a), b = new THREE.Vector3().fromBufferAttribute(P, f.b), c = new THREE.Vector3().fromBufferAttribute(P, f.c);
    const bc = new THREE.Vector3();
    THREE.Triangle.getBarycoord(hit.point, a, b, c, bc);
    const v = sc.v[f.a] * bc.x + sc.v[f.b] * bc.y + sc.v[f.c] * bc.z;
    return this.words(kind, sc.sf ? Math.min(sc.v[f.a], sc.v[f.b], sc.v[f.c]) : v);
  }
  words(kind, v) {
    if (kind === 'sf') return `SF ${fmtSf(v >= 1e8 ? Infinity : v)}`;
    if (kind === 'stress') return fmtKsi(v);
    if (kind === 'deflection') return fmtMove(v);
    if (kind === 'temperature') return fmtF(v);
    if (kind === 'flux') return fmtFlux(v);
    if (kind === 'mode') return `${trim(v, 2)} of the most`;
    return trim(v, 3);
  }
  /** The value of the shown result at a point (the nearest surface node): {value, text, at} (the AI's probe). */
  probePoint(p) {
    const run = this.run;
    if (run?.kind !== 'solid') return null;
    const kind = this.shown();
    if (kind === 'density') return { value: this.keptShare(), text: `${pct(this.keptShare() ?? 0)} kept`, at: p };
    const sc = this.values(kind), N = run.mesh.nodes, tri = run.mesh.tri;
    const used = new Set(tri);
    let best = -1, bd = Infinity;
    for (const n of used) { const d = Math.hypot(N[3 * n] - p[0], N[3 * n + 1] - p[1], N[3 * n + 2] - p[2]); if (d < bd) { bd = d; best = n; } }
    if (best < 0) return null;
    const at = [N[3 * best], N[3 * best + 1], N[3 * best + 2]];
    const value = sc.v[best];
    this.addProbe(at, this.words(kind, value));
    return { value: sc.sf && value >= 1e8 ? Infinity : value, text: this.words(kind, value), at, distance: bd };
  }
  addProbe(p, text) {
    const el = h('div', { class: 'dimlbl sim-probe' }, text);
    const label = this.vp.addLabel(el, p);
    this.probes.push({ p, text, label });
    this.vp.requestRender();
  }
  clearProbes() {
    for (const pr of this.probes) pr.label.remove();
    this.probes = [];
  }
  // --- 0.116.0 m116 --- Probe's keyboard route: a point typed as x, y, z (lengths or expressions; the result's middle to
  // start), tagged at the nearest surface node like the AI's probe
  /** The middle of the solved mesh's box: [x, y, z] (inches) or null. */
  meshMiddle() {
    const N = this.run?.mesh?.nodes;
    if (!N?.length) return null;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < N.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], N[i + k]); hi[k] = Math.max(hi[k], N[i + k]); }
    return lo.map((v, k) => (v + hi[k]) / 2);
  }
  /** Parses "x, y, z" (each a length: 2, 3 in, 1/2, 4 ft, an expression): -> [x, y, z] inches, or throws in words. */
  static parsePoint(text, params = undefined) {
    const parts = String(text || '').split(/[,;]/).map((t) => t.trim()).filter(Boolean);
    if (parts.length !== 3) throw new Error('Type the point as x, y, z (three lengths with commas between them)');
    return parts.map((t, k) => {
      let v;
      try { v = parseLength(t, params); } catch (e) { throw new Error(`${'xyz'[k]}: ${e.message || e}`); }
      if (!Number.isFinite(v)) throw new Error(`${'xyz'[k]}: not a length`);
      return v;
    });
  }
  async probeTyped() {
    if (this.run?.kind !== 'solid') return null;
    const mid = this.meshMiddle() || [0, 0, 0];
    const was = this._probeText || mid.map((v) => String(Math.round(v * 1000) / 1000)).join(', ');
    const t = await promptText('Probe a point', 'Point (x, y, z)', was);
    if (t === null || t === undefined) return null;
    let p;
    try { p = StudyView.parsePoint(t); } catch (e) { toast(e.message, 'error', 4500); return null; }
    this._probeText = t;
    const r = this.probePoint(p);
    if (!r) { toast('Nothing to probe: show a result first', 'info'); return null; }
    toast(`${r.text} at the surface ${this.app.fmtLen(r.distance)} from the point typed`, 'ok', 4500);
    return r;
  }
  // --- end 0.116.0 m116 ---

  // ------------------------------------------------------------------ the RESULTS panel's rows
  panelRows() {
    const run = this.run, ws = this.ws;
    const out = [];
    const st = this.study();
    const type = run.type;
    const lostNote = run.lost ? hint(`${run.lost} picked face${run.lost === 1 ? ' is' : 's are'} gone from the model and left out.`) : null;
    if (run.kind === 'frame') {
      out.push(hint(run.type === 'modal' ? `${STUDY_TYPES.modal.label}: how the frame vibrates${st?.free ? ', held by nothing' : ' on its supports'}.` : run.note || 'Each mode: the multiple of the loads at which the frame buckles that way.'));
      if (run.modes.length) out.push(section(run.type === 'modal' ? 'MODES' : 'BUCKLING MODES', this.modeList()));
      if (run.issues?.length) out.push(hint(run.issues.map((x) => x.text).join(' ')));
      return out;
    }
    const sm = run.summary;
    if (type === 'static' || type === 'thermalStress') {
      const band = bandOf(sm.leastSf);
      out.push(h('div', { class: 'sim-least' }, h('span', { class: `sim-sf ${band}` }, fmtSf(sm.leastSf)),
        hint(`Least safety factor (against yield). ${band === 'fail' ? 'The metal yields there: it does not hold.' : band === 'close' ? `It holds, with less margin than ${ASD_OMEGA}.` : 'It holds with room to spare.'}`)));
      out.push(section('RESULTS', infoRows([
        ['Von Mises stress', `${fmtKsi(sm.maxVm)} most`, 'At a node, averaged where the elements meet'],
        ['Displacement', `${fmtMove(sm.maxMove)} most`],
        ['Temperature', type === 'thermalStress' ? `${fmtF(sm.minT)} to ${fmtF(sm.maxT)}` : null],
        ['Reaction', `${trim(Math.hypot(...sm.reactions), 1)} lb`, 'What the supports hold, in all'],
        ['Weight', sm.weight > 0 ? `${trim(sm.weight, 2)} lb` : null],
        ['Contacts parted', sm.open ? `${sm.open} node pairs` : null],
      ])));
    } else if (type === 'thermal') {
      out.push(section('RESULTS', infoRows([
        ['Temperature', `${fmtF(sm.minT)} to ${fmtF(sm.maxT)}`],
        ['Heat flux', `${fmtFlux(sm.maxFlux)} most`],
        ['Heat inside', sm.heatInside ? `${trim(sm.heatInside, 1)} BTU/hr` : null],
      ])));
    } else if (type === 'modal' || type === 'buckling') {
      out.push(hint(type === 'modal' ? `How it vibrates${st?.free ? ', held by nothing (the first six modes are it moving as a whole)' : ' on its supports'}. Pick a mode to show it.` : 'Each mode: the multiple of the loads at which it buckles that way (under 1: it buckles under these loads). Pick a mode to show it.'));
      out.push(section(type === 'modal' ? 'MODES' : 'BUCKLING MODES', this.modeList()));
      if (type === 'buckling') out.push(infoRows([['Least load multiplier', sm.lowest ? fmtFactor(sm.lowest) : 'none (nothing squeezed)'], ['Von Mises stress', `${fmtKsi(sm.maxVm)} most`]]));
    } else if (type === 'shape') {
      const kept = this.keptShare();
      out.push(section('SHAPE', infoRows([
        ['Mass kept', `${pct(sm.massShare)} (target ${pct(sm.target)})`],
        ['Stiffness', `${trim(sm.first / Math.max(sm.compliance, 1e-30), 2)} x the start's`, 'How much stiffer the shape is than the design space at its target share, the loads the same'],
        ['Steps', `${sm.iterations}${sm.converged ? ', settled' : ', stopped at the most'}`],
        ['Kept regions', `${sm.preserved} elements`, 'Preserve regions and the faces the loads and supports are on'],
        ['Shape volume', `${trim(sm.shapeVolume, 2)} in³`],
      ])));
      const thr = this.threshold ?? run.shape.threshold;
      const row = sliderRow({
        label: 'Threshold', min: 0.05, max: 0.95, step: 0.01,
        on: {
          slide: (range, box) => { box.value = range.value; },
          release: (range) => { this.threshold = +range.value; ws.refresh(); },
          boxChange: (box, range) => { const v = Math.min(0.95, Math.max(0.05, +box.value || thr)); range.value = String(v); box.value = String(v); this.threshold = v; ws.refresh(); },
        },
      });
      row.range.value = String(thr);
      row.box.value = String(thr);
      out.push(h('div', { class: 'drow', title: 'Where the shape is cut: lower keeps more material' }, h('label', null, 'Threshold'), row.el));
      out.push(hint(`The shape at this threshold keeps ${pct(kept ?? 0)} of the design space. Promote to Mesh Body puts it in the design; Export Shape writes it as an STL mesh.`));
      out.push(button('Promote to Mesh Body', 'mesh-body', () => this.app.runCommand('sim.promoteMesh'), false, 'Put the shape in the design as a mesh body (Convert Mesh makes it a solid)')); // 0.116.0 m116
      out.push(button('Export Shape…', 'sim-promote', () => this.app.runCommand('sim.promote'), false, 'Save the optimized shape as an STL mesh'));
    }
    out.push(button('Probe a Point…', 'sim-probe', () => this.probeTyped(), false, 'Type a point (x, y, z): the value of the result shown at the surface nearest it')); // 0.116.0 m116
    const info = run.mesh?.info;
    if (info) {
      out.push(section('MESH AND SOLVE', infoRows([
        ['Elements', `${info.elements.toLocaleString()} tets, ${info.nodes.toLocaleString()} nodes`, '10-node tetrahedra'],
        ['Element size', fmtIn(info.size)],
        ['Mesh volume', info.volumeCad ? `${pct(info.volume / info.volumeCad)} of the bodies'` : null, 'How closely the mesh fills the bodies'],
        ['Solve', `${trim(run.solveSeconds ?? run.seconds, 1)} s, ${run.method === 'direct' ? 'direct' : run.method === 'optimizer' ? 'optimizer' : `${run.iterations} iterations`}`, `Meshing took ${trim(info.seconds, 1)} s`],
      ])));
    }
    if (lostNote) out.push(lostNote);
    if (run.materials?.length) out.push(hint(`Materials: ${run.materials.map((m) => m.name).join(', ')}.`));
    out.push(hint(SOLID_NOTE[type] || ''));
    return out;
  }

  modeList() {
    const run = this.run;
    const steps = run.modes.map((m, i) => ({
      label: `Mode ${i + 1}`, icon: 'sim-mode',
      badge: m.hz !== undefined ? fmtHz(m.hz) : `x ${fmtFactor(m.factor)}`,
      title: m.participation ? `Mode ${i + 1}: ${fmtHz(m.hz)}; mass moving along X ${pct(m.participation[0])}, Y ${pct(m.participation[1])}, Z ${pct(m.participation[2])}` : `Mode ${i + 1}: the loads x ${fmtFactor(m.factor)} buckle it`,
      status: m.factor !== undefined && m.factor < 1 ? 'error' : undefined,
    }));
    const list = stepRows(steps, { onPick: (i) => { this.mode = i; this.result = 'mode'; this.clearProbes(); this.ws.refresh(); this.app.refreshToolbarState(); } });
    list.setCurrent(this.result === 'mode' ? this.mode : -1, -1);
    return list.el;
  }

  // ------------------------------------------------------------------ the browser
  browserStudy(B, st) {
    const app = this.app, ws = this.ws;
    const menuAt = (e, items) => showMenu(items, { x: e.clientX, y: e.clientY });
    const folder = (key, label, icon, count, kids, onMenu) => {
      B.open[key] ??= false;
      B.row({ depth: 1, key: count ? key : undefined, label, icon, badge: `(${count})`, onMenu });
      if (count && B.open[key]) kids();
    };
    const del = (id, what) => ws.change(`Delete ${what}`, (d) => removeSolidItem(activeStudy(d), id));
    const itemRows = (list, cmdOf, iconOf, what) => {
      const arr = list.split('.').reduce((o, k) => o?.[k], st) || [];
      for (const it of arr) {
        const cmd = cmdOf(it);
        B.row({ depth: 2, label: itemWords(it, list, this.nameOf), icon: iconOf(it), onDbl: cmd ? () => app.runCommand(cmd, { edit: it.id }) : undefined, onMenu: (e) => menuAt(e, [
          ...(cmd ? [{ label: 'Edit…', icon: 'edit', action: () => app.runCommand(cmd, { edit: it.id }) }] : []),
          { label: 'Delete', icon: 'delete', action: () => del(it.id, what) },
        ]) });
      }
      return arr.length;
    };
    const bodies = studyBodies(app, st);
    folder('simBodies', 'Bodies', 'folder', bodies.length, () => {
      for (const id of bodies) {
        const g = solidGrade(app, st, id);
        B.row({ depth: 2, label: this.nameOf(id), icon: 'body', badge: g ? g.name.replace(/^ASTM /, '') : undefined, title: gradeAssumed(app, st, id) ? 'No physical material: taken as A36 steel' : undefined, onMenu: (e) => menuAt(e, [{ label: 'Study Materials…', icon: 'sim-materials', action: () => app.runCommand('sim.materials', { bodies: [id] }) }]) });
      }
    });
    const type = typeOf(st);
    if (type !== 'thermal') folder('simSupports', 'Supports', 'folder', (st.supports || []).length, () => itemRows('supports', () => 'sim.support', (it) => (it.kind === 'fixed' ? 'sim-fixed' : it.kind === 'pin' ? 'sim-pinned' : 'sim-roller'), 'Support'),
      (e) => menuAt(e, Object.entries(SUPPORT_KINDS).map(([k, label]) => ({ label, icon: 'sim-fixed', action: () => app.runCommand('sim.support', { kind: k }) }))));
    if (['static', 'buckling', 'shape', 'thermalStress'].includes(type)) {
      folder('simLoads', 'Loads', 'folder', (st.loads || []).length, () => itemRows('loads', (it) => (it.kind === 'pressure' ? 'sim.pressure' : it.kind === 'moment' ? 'sim.moment' : 'sim.force'), (it) => (it.kind === 'pressure' ? 'sim-pressure' : it.kind === 'moment' ? 'gen-moment' : 'sim-force'), 'Load'));
      B.row({ depth: 1, label: 'Own Weight', icon: 'sim-weight', badge: st.selfWeight ? 'On' : 'Off', onDbl: () => app.runCommand('sim.ownWeight'), onMenu: (e) => menuAt(e, [{ label: 'Own Weight', icon: 'sim-weight', checked: !!st.selfWeight, action: () => app.runCommand('sim.ownWeight') }]) });
    }
    if (type === 'thermal' || type === 'thermalStress') {
      folder('simThermal', 'Thermal Loads', 'folder', (st.thermal || []).length, () => itemRows('thermal', (it) => `sim.t.${it.kind}`, () => 'sim-heat', 'Thermal Load'),
        (e) => menuAt(e, Object.entries(THERMAL_KINDS).map(([k, label]) => ({ label, icon: 'sim-heat', action: () => app.runCommand(`sim.t.${k}`) }))));
      if (type === 'thermalStress') B.row({ depth: 1, label: `Stress-free temperature ${fmtF(st.ref ?? 70)}`, icon: 'sim-heat', onDbl: () => app.runCommand('sim.settings') });
    }
    if (type === 'shape') {
      const sh = st.shape || {};
      folder('simShape', 'Shape', 'folder', (sh.preserve || []).length + (sh.obstacles || []).length + (sh.symmetry || []).length, () => {
        itemRows('shape.preserve', () => 'sim.preserve', () => 'sim-preserve', 'Preserve Region');
        itemRows('shape.obstacles', () => 'sim.obstacle', () => 'sim-obstacle', 'Obstacle Region');
        itemRows('shape.symmetry', () => 'sim.symmetry', () => 'sim-symmetry', 'Symmetry Plane');
      });
      B.row({ depth: 1, label: `Target mass ${pct(sh.target ?? 0.4)}`, icon: 'sim-shape', onDbl: () => app.runCommand('sim.shapeGoals') });
    }
    if (bodies.length > 1 || (st.contacts || []).length) folder('simContacts', 'Contacts', 'folder', (st.contacts || []).length, () => itemRows('contacts', () => 'sim.contacts', () => 'sim-contact', 'Contact'));
    const ms = st.mesh || {};
    B.row({ depth: 1, label: `Mesh: ${ms.size > 0 ? fmtIn(ms.size) : 'automatic'}${(ms.refine || []).length ? `, ${ms.refine.length} refined` : ''}`, icon: 'sim-mesh', onDbl: () => app.runCommand('sim.mesh') });
    if (this.run?.ok && this.run.studyId === st.id) {
      const kind = this.shown();
      B.row({ depth: 1, label: `Results: ${SOLID_RESULTS[kind]?.label || 'none'}`, icon: 'sim-results', status: ws.stale ? 'warn' : undefined, onClick: () => app.setTab('simResults') });
    }
  }
}

/** The values of a result over a solid run's nodes and the scale they are coloured on. */
export function fieldScale(run, kind, mode = 0) {
  const f = run.fields || {};
  if (kind === 'sf') return { v: f.sf, min: 0, max: 5, sf: true };
  if (kind === 'stress') return { v: f.vm, min: 0, max: run.summary.maxVm || 1 };
  if (kind === 'deflection') return { v: f.umag, min: 0, max: run.summary.maxMove || 1e-9 };
  if (kind === 'temperature') return { v: f.T, min: run.summary.minT, max: run.summary.maxT };
  if (kind === 'flux') return { v: f.flux, min: 0, max: run.summary.maxFlux || 1 };
  if (kind === 'density') return { v: f.density, min: 0, max: 1 };
  if (kind === 'mode') {
    const m = run.modes[mode] || run.modes[0];
    const s = m.shape, n = s.length / 3, v = new Float32Array(n);
    for (let i = 0; i < n; i++) v[i] = Math.hypot(s[3 * i], s[3 * i + 1], s[3 * i + 2]);
    return { v, min: 0, max: 1 };
  }
  return null;
}
/** A value's colour: the safety factor's bands, else the rainbow from the scale's low to its high. */
export function colorOfValue(val, sc) {
  if (sc.sf) return BAND_COLORS[bandOf(val >= 1e8 ? Infinity : val)];
  return ramp(RAINBOW, (val - sc.min) / (sc.max - sc.min || 1));
}
/** Each node's colour (r, g, b, 0..1) for a scale's values. */
export function vertexColors(sc) {
  const n = sc.v.length, cols = new Float32Array(3 * n), c = new THREE.Color();
  for (let i = 0; i < n; i++) { c.set(colorOfValue(sc.v[i], sc)); cols[3 * i] = c.r; cols[3 * i + 1] = c.g; cols[3 * i + 2] = c.b; }
  return cols;
}
/** A solid run's surface coloured by a result (for Compare), moved as shown on the canvas. */
export function resultObject(run, kind, mode = 0, { moved = true, diag = 10 } = {}) {
  const N = run.mesh.nodes, geo = new THREE.BufferGeometry();
  const pos = Float32Array.from(N);
  const u = kind === 'mode' ? (run.modes[mode] || run.modes[0])?.shape : moved && kind !== 'temperature' && kind !== 'flux' && kind !== 'density' ? run.fields?.u : null;
  if (u) { const most = kind === 'mode' ? 1 : run.summary.maxMove || 0; const sc = most > 0 ? (diag * (kind === 'mode' ? 0.1 : 0.05)) / most : 0; for (let i = 0; i < pos.length; i++) pos[i] += u[i] * sc; }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(run.mesh.tri, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(vertexColors(fieldScale(run, kind, mode)), 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, RESULT_MAT);
}

export const refKey = (r) => JSON.stringify([r.body, r.sig]);
export { CONTACT_KINDS, nodeDensity, sfPos, fmtFactor, fmtHz, fmtF, SOLID_NOTE, allItems };

/** (0.116.0 m116) Where a moment's double arrow is drawn: two arrows along its axis, the second a little behind the first. */
function momentArrows(p, ax, size) { const k = 0.35 * size; return [p, p.map((v, i) => v - ax[i] * k)]; }
