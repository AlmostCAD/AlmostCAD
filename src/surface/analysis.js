// (0.113.0 c118f) INSPECT's analyses: Zebra, Curvature Map, Curvature Comb, Draft, Isocurve and Minimum Radius.
// Each is a record of the design (doc.data.analyses: { id, type, name, visible, bodies, edges, curves, opts }) made by
// its dialog as one undo step, listed in the browser's Analysis folder (eye: shown or not; double-click: edit; menu:
// Edit, Show / Hide, Delete) and drawn over the bodies in the viewport, moving with them (exploded, dragged).
// Zebra and Draft are drawn on the graphics card from the bodies' own meshes; the Curvature Map, Minimum Radius,
// Isocurves and edges' Curvature Combs come from the kernel (surfaceTools.js); a sketch curve's comb is worked out here.
import * as THREE from 'three';
import { CommandDialog } from '../ui/dialog.js';
import { showMenu, toast } from '../ui/dom.js';
import { uid } from '../core/events.js';
import { pick } from '../view/picking.js';
import { normalizeItem } from '../app/App.js';
import { curvePolyline } from '../sketch/model.js';
import { COLORS } from '../view/viewport.js';
import { plural, pickCount } from '../ui/words.js'; // (0.116.0 m116: the shared count words)

// the icon set's colours (they read on both themes), as the viewport keeps them (COLORS.analysis*)
const C = { blue: COLORS.analysisBlue, orange: COLORS.analysisOrange, red: COLORS.analysisRed, green: COLORS.analysisGreen, yellow: COLORS.analysisYellow };

export const ANALYSES = {
  zebra: { label: 'Zebra', icon: 'an-zebra', what: 'bodies', tip: 'Stripes reflected on faces: a stripe that kinks or breaks where faces meet shows a crease (no tangency) or a jump in curvature.' },
  curvature: { label: 'Curvature Map', icon: 'an-curvature', what: 'bodies', tip: 'Faces colored by how sharply they bend: blue flat, through green, to red for the tightest bends.' },
  comb: { label: 'Curvature Comb', icon: 'an-comb', what: 'curves', tip: 'Teeth along edges and sketch curves as long as the curve bends there, square to it and pointing away from the center of the bend: a smooth curve has a smooth comb.' },
  draft: { label: 'Draft Analysis', icon: 'an-draft', what: 'bodies', tip: 'Faces colored by their angle to a pull direction: green has the draft angle or more, yellow less, red leans back (undercut).' },
  iso: { label: 'Isocurve Analysis', icon: 'an-iso', what: 'bodies', tip: 'The lines of each face\'s own surface (constant u and v), cut to the face: how the surface is laid out.' },
  minRadius: { label: 'Minimum Radius', icon: 'an-min-radius', what: 'bodies', tip: 'Where faces bend tighter than a radius (red), and the tightest radius found, marked on the model.' },
};
export const ANALYSIS_COMMANDS = Object.keys(ANALYSES).map((t) => `an.${t}`);

const DIR_OPTIONS = [{ value: 'horizontal', label: 'Horizontal' }, { value: 'vertical', label: 'Vertical' }];
const CURV_TYPES = [{ value: 'max', label: 'Maximum' }, { value: 'gaussian', label: 'Gaussian' }, { value: 'mean', label: 'Mean' }];
const ISO_DIRS = [{ value: 'both', label: 'U and V' }, { value: 'u', label: 'U' }, { value: 'v', label: 'V' }];
export const DEFAULT_OPTS = {
  zebra: { dir: 'horizontal', density: 20, lock: false },
  curvature: { kind: 'max', radius: 0 },
  comb: { density: 40, scale: 1 },
  draft: { angle: 3, pull: null },
  iso: { nu: 8, nv: 8, dir: 'both' },
  minRadius: { radius: 0.25 },
};

/** The design's analyses (a list; none: an empty one). */
export const analysesOf = (doc) => (Array.isArray(doc?.data?.analyses) ? doc.data.analyses : []);

// ------------------------------------------------------------------ shaders
const NORMAL_VS = `
varying vec3 vN; varying vec3 vP;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xyz; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const ZEBRA_FS = `
uniform float density; uniform int vertical; uniform int lockStripes; uniform mat4 viewM;
varying vec3 vN; varying vec3 vP;
void main() {
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vP);
  vec3 R = reflect(-V, N);
  vec3 r = lockStripes == 1 ? R : (viewM * vec4(R, 0.0)).xyz;
  float s = vertical == 1 ? r.x : (lockStripes == 1 ? r.z : r.y);
  float t = fract(acos(clamp(s, -1.0, 1.0)) / 3.14159265 * density);
  float w = fwidth(t) * 1.5;
  float band = smoothstep(0.5 - w, 0.5 + w, t);
  vec3 c = mix(vec3(0.05), vec3(0.97), band);
  gl_FragColor = vec4(c, 1.0);
}`;
const DRAFT_FS = `
uniform vec3 pull; uniform float minAng; uniform vec3 cOk; uniform vec3 cLow; uniform vec3 cBad;
varying vec3 vN; varying vec3 vP;
void main() {
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  float a = degrees(asin(clamp(dot(N, normalize(pull)), -1.0, 1.0)));
  vec3 c = a >= minAng - 1e-3 ? cOk : (a > -minAng + 1e-3 ? cLow : cBad);
  float l = 0.55 + 0.45 * abs(dot(N, normalize(cameraPosition - vP)));
  gl_FragColor = vec4(c * l, 1.0);
}`;

/** Blue -> green -> red for t in 0..1. */
function heat(t) {
  t = Math.max(0, Math.min(1, t));
  const a = new THREE.Color(C.blue), b = new THREE.Color(C.green), c = new THREE.Color(C.red);
  return t < 0.5 ? a.lerp(b, t * 2) : b.lerp(c, (t - 0.5) * 2);
}

// ------------------------------------------------------------------ the display
export class AnalysisDisplay {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.group.name = 'surface-analysis';
    app.vp.groups.overlay.add(this.group);
    this.labels = [];
    this.cache = new Map();   // `${type}:${body}:${opts}` -> { data (the mesh it was made from), value }
    this.preview = null;      // a record a dialog shows while open
    this.tok = 0;
    const redraw = () => this.refresh();
    app.on('regenerated', redraw);
    app.on('docLoaded', redraw);
    app.on('display', redraw);
    app.vp.on?.('visibility', redraw);
  }
  records() {
    const list = analysesOf(this.app.doc).filter((a) => a.visible !== false && (!this.preview || a.id !== this.preview.id));
    if (this.preview) list.push(this.preview);
    return this.app.workspace === 'design' && this.app.mode !== 'flat' ? list : [];
  }
  clear() {
    for (const c of [...this.group.children]) { this.group.remove(c); this.app.vp.disposeObject(c); }
    for (const l of this.labels) l.remove();
    this.labels = [];
  }
  /** Everything drawn again (a design change, an analysis shown or hidden, a body hidden). */
  async refresh() {
    const tok = ++this.tok;
    const draw = [];
    for (const rec of this.records()) {
      try { draw.push(...(await this.build(rec))); } catch (e) { console.warn('[analysis]', rec.type, e); }
      if (tok !== this.tok) { for (const o of draw) this.app.vp.disposeObject(o.obj || o); return; }
    }
    this.clear();
    for (const d of draw) {
      if (d.label) { this.labels.push(this.app.vp.addLabel(d.label, d.at, { bodyId: d.bodyId })); continue; }
      this.group.add(d.bodyId ? this.app.vp.follow(d.obj, d.bodyId) : d.obj);
    }
    this.app.vp.requestRender();
  }
  shownBodies(rec) {
    const vp = this.app.vp;
    return (rec.bodies || []).filter((id) => { const b = vp.bodies.get(id); return b && b.group.visible; });
  }
  async kernelData(rec, bodyId, what, args = {}) {
    const b = this.app.vp.bodies.get(bodyId);
    const key = `${what}:${bodyId}:${JSON.stringify(args)}`;
    const hit = this.cache.get(key);
    if (hit && hit.data === b?.data) return hit.value;
    const value = await this.app.kernel.call('surfaceAnalysis', { index: this.app.doc.marker - 1, what, bodyId, ...args });
    this.cache.set(key, { data: b?.data, value });
    return value;
  }
  async build(rec) {
    const o = { ...DEFAULT_OPTS[rec.type], ...(rec.opts || {}) };
    const out = [];
    const vp = this.app.vp;
    if (rec.type === 'zebra' || rec.type === 'draft') {
      for (const id of this.shownBodies(rec)) {
        const b = vp.bodies.get(id);
        const mat = rec.type === 'zebra'
          ? new THREE.ShaderMaterial({ vertexShader: NORMAL_VS, fragmentShader: ZEBRA_FS, uniforms: { density: { value: Math.max(1, o.density) }, vertical: { value: o.dir === 'vertical' ? 1 : 0 }, lockStripes: { value: o.lock ? 1 : 0 }, viewM: { value: vp.nav.camera.matrixWorldInverse } }, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })
          : new THREE.ShaderMaterial({ vertexShader: NORMAL_VS, fragmentShader: DRAFT_FS, uniforms: { pull: { value: new THREE.Vector3(...(o.pull?.d || [0, 0, 1])) }, minAng: { value: Math.abs(o.angle) }, cOk: { value: new THREE.Color(C.green) }, cLow: { value: new THREE.Color(C.yellow) }, cBad: { value: new THREE.Color(C.red) } }, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
        const m = new THREE.Mesh(b.mesh.geometry, mat);
        m.userData = { noPick: true, sharedGeo: true };
        m.renderOrder = 2;
        out.push({ obj: m, bodyId: id });
      }
    } else if (rec.type === 'curvature' || rec.type === 'minRadius') {
      for (const id of this.shownBodies(rec)) {
        const r = await this.kernelData(rec, id, 'curvature', { quality: 1 });
        const n = r.k1.length;
        const val = new Float32Array(n);
        let top = 0;
        for (let i = 0; i < n; i++) {
          const k1 = r.k1[i], k2 = r.k2[i];
          val[i] = rec.type === 'minRadius' ? Math.abs(k1) : o.kind === 'gaussian' ? k1 * k2 : o.kind === 'mean' ? (k1 + k2) / 2 : Math.abs(k1);
          top = Math.max(top, Math.abs(val[i]));
        }
        const colors = new Float32Array(n * 3);
        const lim = rec.type === 'curvature' && o.radius > 0 ? (o.kind === 'gaussian' ? 1 / (o.radius * o.radius) : 1 / o.radius) : top;
        for (let i = 0; i < n; i++) {
          let c;
          if (rec.type === 'minRadius') c = val[i] > 1e-12 && 1 / val[i] < o.radius - 1e-9 ? new THREE.Color(C.red) : new THREE.Color(C.green);
          else if (o.kind === 'gaussian' || o.kind === 'mean') c = heat(lim > 0 ? 0.5 + 0.5 * (val[i] / lim) : 0.5);
          else c = heat(lim > 0 ? val[i] / lim : 0);
          colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(r.mesh.positions, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(r.mesh.normals, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geo.setIndex(new THREE.BufferAttribute(r.mesh.indices, 1));
        const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
        m.userData = { noPick: true };
        m.renderOrder = 2;
        out.push({ obj: m, bodyId: id });
        if (rec.type === 'minRadius' && r.minRadius) {
          // the mark: a dot a few pixels across at the tightest point (in a holder: following the body moves the holder)
          const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: C.red, depthTest: false }));
          dot.position.set(...r.minRadius.at);
          dot.userData = { noPick: true };
          dot.renderOrder = 9;
          const wp = new THREE.Vector3();
          dot.onBeforeRender = (rnd, sc, cam) => { dot.getWorldPosition(wp); const s = vp.nav.worldPerPixel?.(wp) ?? cam.position.distanceTo(wp) * 0.002; dot.scale.setScalar(s * 4); dot.updateMatrixWorld(); };
          const holder = new THREE.Group();
          holder.add(dot);
          holder.userData = { noPick: true };
          out.push({ obj: holder, bodyId: id });
          const el = document.createElement('div');
          el.className = 'member-lbl';
          el.textContent = `R min ${this.app.fmtLen(r.minRadius.r)}`;
          out.push({ label: el, at: r.minRadius.at, bodyId: id });
        }
      }
    } else if (rec.type === 'iso') {
      for (const id of this.shownBodies(rec)) {
        const r = await this.kernelData(rec, id, 'iso', { nu: Math.max(0, Math.round(o.nu)), nv: Math.max(0, Math.round(o.nv)), dir: o.dir });
        const seg = linesToSegments(r.lines);
        if (seg.length) out.push({ obj: vp.fatLines(seg, C.blue, 1.4, { renderOrder: 4 }), bodyId: id });
      }
    } else if (rec.type === 'comb') {
      const combs = [];
      if (rec.edges?.length) {
        const r = await this.app.kernel.call('surfaceAnalysis', { index: this.app.doc.marker - 1, what: 'comb', edges: rec.edges, n: Math.max(4, Math.round(o.density)) });
        combs.push(...r.combs);
      }
      for (const c of rec.curves || []) combs.push(...sketchComb(this.app, c, Math.max(4, Math.round(o.density))));
      const teeth = [], env = [];
      for (const comb of combs) {
        const L = combLength(comb);
        let prev = null;
        for (const q of comb) {
          const tip = [0, 1, 2].map((k) => q.p[k] - q.n[k] * q.k * o.scale * L * 0.15);
          teeth.push(...q.p, ...tip);
          if (prev) env.push(...prev, ...tip);
          prev = tip;
        }
      }
      if (teeth.length) out.push({ obj: vp.fatLines(teeth, C.orange, 1.2, { renderOrder: 4 }) });
      if (env.length) out.push({ obj: vp.fatLines(env, C.blue, 1.8, { renderOrder: 4 }) });
    }
    return out;
  }
}
const combLength = (comb) => { let L = 0; for (let i = 1; i < comb.length; i++) L += Math.hypot(...[0, 1, 2].map((k) => comb[i].p[k] - comb[i - 1].p[k])); return L; };
function linesToSegments(lines) {
  const out = [];
  for (const l of lines || []) for (let i = 1; i < l.length; i++) out.push(...l[i - 1], ...l[i]);
  return out;
}
/** A sketch curve's comb, from its own points (the curvature of the circle through each three neighbours). */
export function sketchComb(app, c, n) {
  const f = app.doc.feature(c.sketch), sd = app.regen?.sketches.get(c.sketch);
  if (!f?.sk || !sd?.frame) return [];
  const poly = curvePolyline(f.sk, c.id, Math.max(n, 16) * 2);
  if (poly.length < 3) return [];
  const fr = sd.frame;
  const to3 = (p) => [0, 1, 2].map((k) => fr.o[k] + fr.x[k] * p[0] + fr.y[k] * p[1]);
  const comb = [];
  const step = Math.max(1, Math.floor((poly.length - 1) / n));
  for (let i = 0; i < poly.length; i += step) {
    const a = poly[Math.max(0, i - 1)], b = poly[i], d = poly[Math.min(poly.length - 1, i + 1)];
    const k = mengerCurvature(a, b, d);
    // toward the center: the side the three points bend to
    const cr = (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]);
    const t = [d[0] - a[0], d[1] - a[1]], tl = Math.hypot(...t) || 1;
    const nn2 = cr >= 0 ? [-t[1] / tl, t[0] / tl] : [t[1] / tl, -t[0] / tl];
    const n3 = [0, 1, 2].map((q) => fr.x[q] * nn2[0] + fr.y[q] * nn2[1]);
    comb.push({ p: to3(b), k, n: n3 });
  }
  return [comb];
}
function mengerCurvature(a, b, c) {
  const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]), ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
  const area2 = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const den = ab * bc * ca;
  return den > 1e-15 ? (2 * area2) / den : 0;
}

// ------------------------------------------------------------------ the dialog
/**
 * An analysis's dialog: its bodies (or edges and sketch curves for a comb) and its options, drawn while the dialog is
 * open; OK keeps it in the design's Analysis folder as one undo step (Cancel leaves the design as it was).
 */
export class AnalysisCmd {
  constructor(app, type, editing = null) {
    this.app = app; this.type = type; this.def = ANALYSES[type]; this.editing = editing; this.id = `an.${type}`;
  }
  get hint() { return this.dlg?.activeSel?.prompt; }
  start() {
    const app = this.app, t = this.type, f = this.editing, o = { ...DEFAULT_OPTS[t], ...(f?.opts || {}) };
    this.dlg = new CommandDialog(app, { title: (f ? `EDIT ${this.def.label}` : this.def.label).toUpperCase(), icon: this.def.icon, onOK: () => this.ok(), onCancel: () => this.done() });
    const d = this.dlg;
    if (this.def.what === 'curves') {
      this.sel = d.selection('curves', 'Edges / Curves', { filter: new Set(['edge', 'sketchCurve']), multi: true, prompt: 'Select edges or sketch curves', describe: (it) => pickCount(it, ['edge', 'sketchCurve']) });
      if (f) this.sel.set([...(f.edges || []).map((r) => ({ ...r, kind: 'edge', bodyId: r.body, i: r.i })), ...(f.curves || []).map((c) => ({ kind: 'sketchCurve', sketch: c.sketch, id: c.id, key: `${c.sketch}:${c.id}` }))]);
    } else {
      this.sel = d.selection('bodies', 'Bodies', { filter: new Set(['body', 'face']), multi: true, prompt: 'Select bodies (surfaces or solids) to analyze', describe: (it) => plural(it.length, 'body', 'bodies') });
      if (f) this.sel.set((f.bodies || []).filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })));
      else { const pre = app.selection.filter((s) => s.kind === 'body'); if (pre.length) this.sel.set(pre); }
    }
    this.rows = {};
    const num = (id, label, v, kind = 'scalar') => { this.rows[id] = d.value(id, label, { kind, expr: kind === 'length' ? `${v} in` : kind === 'angle' ? `${v} deg` : String(v) }); };
    if (t === 'zebra') {
      this.rows.dir = d.dropdown('dir', 'Direction', DIR_OPTIONS, o.dir);
      num('density', 'Density', o.density);
      this.rows.lock = d.check('lock', 'Lock Stripes', !!o.lock);
      this.rows.lock.row.title = 'The stripes stay on the model as the view turns (off: they follow the view)';
    } else if (t === 'curvature') {
      this.rows.kind = d.dropdown('kind', 'Type', CURV_TYPES, o.kind);
      num('radius', 'Radius Scale', o.radius || 0, 'length');
      this.rows.radius.row.title = 'The radius drawn red (0: the tightest bend on the bodies)';
    } else if (t === 'comb') {
      num('density', 'Comb Density', o.density);
      num('scale', 'Comb Scale', o.scale);
    } else if (t === 'draft') {
      this.pull = d.selection('pull', 'Direction', { filter: new Set(['plane', 'face', 'axis', 'edge']), prompt: 'Optional: the pull direction (a plane, flat face, axis or straight edge; else up, +Z)', min: 0 });
      num('angle', 'Draft Angle', o.angle, 'angle');
      this.rows.flip = d.check('flip', 'Flip Direction', !!o.flip);
    } else if (t === 'iso') {
      this.rows.dir = d.dropdown('dir', 'Direction', ISO_DIRS, o.dir);
      num('nu', 'U Count', o.nu);
      num('nv', 'V Count', o.nv);
    } else if (t === 'minRadius') {
      num('radius', 'Minimum Radius', o.radius, 'length');
    }
    d.info(this.def.tip);
    d.onChange(() => this.changed());
    app.setCommand(this);
    this.changed();
  }
  acceptPick(it) {
    if (this.def.what === 'bodies' && it.kind === 'face' && this.dlg.activeSel === this.sel) { it.kind = 'body'; delete it.i; delete it.p; }
    return true;
  }
  pointerMove(info) {
    const sel = this.dlg?.activeSel;
    const it = sel ? pick(this.app.vp, info.x, info.y, sel.filter) : null;
    this.app.vp.setHover(it?.bodyId ? it : null);
    return true;
  }
  click(info) {
    const sel = this.dlg?.activeSel;
    if (!sel) return true;
    let it = null;
    if (sel.filter.has('sketchCurve')) it = this.app.sketchLayer.pickCurve(info.x, info.y, null);
    if (!it) { const p = pick(this.app.vp, info.x, info.y, sel.filter); it = p ? normalizeItem(p) : null; }
    if (it && this.acceptPick(it)) this.dlg.pickItem(it);
    return true;
  }
  browserPick(item) { if (this.dlg?.activeSel === this.sel && this.def.what === 'bodies' && item.kind === 'body') { this.dlg.pickItem(item); return true; } return false; }
  async key() { return false; }
  async enter() { if (this.dlg?.allValid()) await this.dlg.ok(); }
  opts() {
    const o = {};
    for (const [k, inp] of Object.entries(this.rows)) o[k] = inp.type === 'value' ? inp.value : inp.value;
    return o;
  }
  async record() {
    const app = this.app;
    const rec = { id: this.editing?.id || '__preview', type: this.type, name: this.editing?.name || null, visible: true, opts: this.opts() };
    if (this.def.what === 'curves') {
      const edges = this.sel.items.filter((i) => i.kind === 'edge');
      rec.edges = [];
      for (const e of edges) rec.edges.push(e.sig ? { kind: 'edge', body: e.body || e.bodyId, sig: e.sig } : await app.refFor(e, app.doc.marker - 1));
      rec.curves = this.sel.items.filter((i) => i.kind === 'sketchCurve').map((i) => ({ sketch: i.sketch, id: i.id }));
    } else rec.bodies = [...new Set(this.sel.items.map((i) => i.bodyId))];
    if (this.type === 'draft') {
      const it = this.pull.items[0];
      let d = [0, 0, 1];
      if (it) {
        try { d = await pullDirection(app, it); } catch { d = [0, 0, 1]; }
      }
      rec.opts.pull = { d: rec.opts.flip ? d.map((x) => -x) : d, ...(it ? { what: it.kind } : {}) };
    }
    return rec;
  }
  async changed() {
    const tok = (this._tok = (this._tok || 0) + 1);
    if (!this.sel.items.length) { this.app.surfAnalysis.preview = null; this.app.surfAnalysis.refresh(); return; }
    const rec = await this.record();
    if (tok !== this._tok) return;
    this.app.surfAnalysis.preview = rec;
    this.app.surfAnalysis.refresh();
  }
  async ok() {
    const rec = await this.record();
    const app = this.app;
    const label = this.editing ? `Edit ${this.editing.name}` : this.def.label;
    app.editState(label, (doc) => {
      if (!Array.isArray(doc.data.analyses)) doc.data.analyses = [];
      const list = doc.data.analyses;
      if (this.editing) { const k = list.findIndex((a) => a.id === this.editing.id); if (k >= 0) list[k] = { ...rec, id: this.editing.id, name: this.editing.name, visible: true }; }
      else list.push({ ...rec, id: uid('an'), name: nextName(list, this.def.label.replace(/\s+Analysis$/, '').replace(/\s+/g, '')) });
    });
    this.done();
  }
  done() {
    this.app.surfAnalysis.preview = null;
    this.app.surfAnalysis.refresh();
    this.app.vp.setHover(null);
    this.app.setSelection([]);
    if (this.app.command === this) this.app.endCommand();
    this.dlg?.close();
  }
  cancel() { this.done(); }
}
const nextName = (list, base) => { let n = 1; while (list.some((a) => a.name === `${base}${n}`)) n++; return `${base}${n}`; };

/** A pull direction from a pick: a plane's normal, a flat face's normal, an axis or a straight edge. */
async function pullDirection(app, it) {
  const index = app.doc.marker - 1;
  if (it.kind === 'plane') {
    const r = it.ref;
    if (r.kind === 'origin') return { XY: [0, 0, 1], XZ: [0, -1, 0], YZ: [1, 0, 0] }[r.name] || [0, 0, 1];
    const fr = app.regen.planes.get(r.id);
    return fr ? fr.n : [0, 0, 1];
  }
  if (it.kind === 'axis') {
    const r = it.ref;
    if (r.kind === 'origin') return { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }[r.name] || [0, 0, 1];
    const a = app.regen.axes?.get(r.id);
    return a ? a.d : [0, 0, 1];
  }
  if (it.kind === 'face') { const r = await app.kernel.call('faceFrame', { index, bodyId: it.bodyId, i: it.i }); return r.frame.n; }
  if (it.kind === 'edge') {
    const s = await app.kernel.call('sig', { index, bodyId: it.bodyId, kind: 'edge', i: it.i });
    const e = s.sig;
    if (e?.d) return e.d;
    if (e?.s && e?.e) { const d = [0, 1, 2].map((k) => e.e[k] - e.s[k]); const l = Math.hypot(...d) || 1; return d.map((x) => x / l); }
  }
  return [0, 0, 1];
}

// ------------------------------------------------------------------ browser + commands
/** The browser's Analysis folder: every analysis of the design, with its eye. */
export function analysisFolder(panel) {
  const app = panel.app, doc = app.doc;
  const list = analysesOf(doc);
  if (!list.length) return;
  if (panel.open.analysis === undefined) panel.open.analysis = true;
  panel.row({ depth: 1, key: 'analysis', label: 'Analysis', icon: 'folder', vis: list.some((a) => a.visible !== false), onVis: (v) => setShown(app, list.map((a) => a.id), v) });
  if (!panel.open.analysis) return;
  for (const a of list) {
    const def = ANALYSES[a.type];
    if (!def) continue;
    panel.row({
      depth: 2, key: null, label: a.name, icon: def.icon, vis: a.visible !== false,
      onVis: (v) => setShown(app, [a.id], v),
      onDbl: () => editAnalysis(app, a.id),
      onMenu: (e) => showMenu([
        { label: `Edit ${def.label}`, icon: 'edit', action: () => editAnalysis(app, a.id) },
        { label: a.visible !== false ? 'Hide' : 'Show', icon: a.visible !== false ? 'eye-off' : 'eye', action: () => setShown(app, [a.id], a.visible === false) },
        { sep: true },
        { label: 'Delete', icon: 'trash', action: () => deleteAnalysis(app, a.id) },
      ], { x: e.clientX, y: e.clientY }),
    });
  }
}
/** Shown or hidden: a view setting kept with the design (not an undo step, as a body's eye). */
export function setShown(app, ids, v) {
  for (const a of analysesOf(app.doc)) if (ids.includes(a.id)) a.visible = !!v;
  app.doc.touch?.('analysis');
  app.emit('display');
}
export function editAnalysis(app, id) {
  const a = analysesOf(app.doc).find((x) => x.id === id);
  if (!a || !ANALYSES[a.type]) return;
  if (app.command) app.cancelCommand();
  new AnalysisCmd(app, a.type, a).start();
}
export function deleteAnalysis(app, id) {
  const a = analysesOf(app.doc).find((x) => x.id === id);
  if (!a) return;
  app.editState(`Delete ${a.name}`, (doc) => { doc.data.analyses = analysesOf(doc).filter((x) => x.id !== id); });
  toast(`${a.name} deleted`, 'info', 1500);
}

export function analysisCommands() {
  return Object.entries(ANALYSES).map(([type, def]) => ({
    id: `an.${type}`, label: def.label, icon: def.icon, context: 'model', noRepeat: false, tip: def.tip,
    enabled: (app) => app.workspace === 'design',
    run: async (app) => {
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      new AnalysisCmd(app, type).start();
    },
  }));
}
