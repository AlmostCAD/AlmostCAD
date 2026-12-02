// Scene lights, the app side (RENDER > SETUP > Scene Light): the design's lights (doc.data.lights, lights.js) drawn as
// gizmos in RENDER, shining in the viewport's realistic look (three.js lights, in the viewport's inches) and handed to the
// path tracer (render frame data). Every change is one undo step (app.editState); the browser lists them under Lights.
//
//   app.lights.list() / get(id)
//   app.lights.add(kind, fields) -> light      app.lights.update(id, patch) / remove(id) / setOn(id, on)
//   app.lights.preview(light | null)           a light being edited in its dialog, drawn without an undo step
//   app.lights.renderData(toPoint)             the lights that shine, for the path tracer
import * as THREE from 'three';
import { uid } from '../core/events.js';
import { cleanLights, cleanLight, newLight, nextLightName, lightHex, viewportIntensity, lightsToRender, lightChange, lightSummary, kindLabel, aims } from './lights.js';
import { COLORS } from '../view/viewport.js';
import { showMenu } from '../ui/dom.js';

export class SceneLights {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this._preview = null;
    // the lights shining in the viewport's realistic look (put in the scene, not a viewport group: pictures keep them)
    this.shine = new THREE.Group();
    this.shine.name = 'sceneLights';
    this.vp.scene.add(this.shine);
    // their gizmos, with the handles (left out of pictures and of the ambient occlusion)
    this.gizmos = new THREE.Group();
    this.gizmos.name = 'lightGizmos';
    this.vp.groups.gizmo.add(this.gizmos);
    this.key = '';
    const sync = () => this.sync();
    for (const ev of ['display', 'docLoaded', 'docRestored', 'workspace', 'lights', 'regen']) app.on(ev, sync);
    // the realistic look comes and goes with Display Settings and RENDER: the lights follow it
    this.vp.on('beforeRender', () => { const on = !!this.vp.realisticOn; if (on !== this.shine.visible) this.shine.visible = on; });
    this.shine.visible = false;
  }

  list() { return cleanLights(this.app.doc.data.lights); }
  get(id) { return this.list().find((l) => l.id === id) || null; }
  /** What shows: the kept lights with the one being edited in its place (or added). */
  shown() {
    const list = this.list();
    const p = this._preview;
    if (!p) return list;
    const i = list.findIndex((l) => l.id === p.id);
    if (i >= 0) list[i] = p; else list.push(p);
    return list;
  }

  /** A light being edited in its dialog, drawn without an undo step (null: back to the kept ones). */
  preview(light) {
    this._preview = light ? cleanLight(light) : null;
    this.sync();
  }

  /** Keep a new list of lights: one undo step named for the change (none when nothing changes). */
  setList(next, label) {
    const cur = this.list();
    const clean = cleanLights(next);
    if (JSON.stringify(cur) === JSON.stringify(clean)) return false;
    this.app.editState(label, (doc) => { doc.data.lights = clean; });
    this.app.emit('lights', clean);
    return true;
  }

  add(kind, fields = {}) {
    const list = this.list();
    const l = cleanLight({ ...newLight(kind), ...fields, kind, id: uid('light').replace(/[^A-Za-z0-9_-]/g, ''), name: fields.name || nextLightName(list, kind) });
    if (list.some((x) => x.name === l.name)) throw new Error(`Name: "${l.name}" names another light`);
    this.setList([...list, l], `Add ${l.name}`);
    return this.get(l.id);
  }
  update(id, patch) {
    const list = this.list();
    const i = list.findIndex((l) => l.id === id);
    if (i < 0) throw new Error(`There is no light "${id}"`);
    const next = cleanLight({ ...list[i], ...patch, id, kind: patch.kind || list[i].kind });
    if (list.some((x, k) => k !== i && x.name === next.name)) throw new Error(`Name: "${next.name}" names another light`);
    const label = lightChange(list[i], next);
    if (!label) return list[i];
    list[i] = next;
    this.setList(list, label);
    return this.get(id);
  }
  remove(id) {
    const list = this.list();
    const l = list.find((x) => x.id === id);
    if (!l) throw new Error(`There is no light "${id}"`);
    this.setList(list.filter((x) => x !== l), `Delete ${l.name}`);
  }
  setOn(id, on) { return this.update(id, { on: !!on }); }
  /** A light by its name or id (the tool's words). */
  find(key) {
    const k = String(key ?? '').trim().toLowerCase();
    return this.list().find((l) => l.id === key || l.name.toLowerCase() === k) || null;
  }

  renderData(toPoint) { return lightsToRender(this.shown(), toPoint); }

  // ------------------------------------------------------------------ the viewport
  /** The scale the gizmos are drawn at: a little of the design's size. */
  gizmoSize() {
    const r = this.vp.sceneSphere?.radius || 24;
    return Math.max(0.5, Math.min(24, r * 0.05));
  }

  sync() {
    const lights = this.shown();
    const showGizmos = this.app.workspace === 'render';
    const key = JSON.stringify([lights, showGizmos, Math.round(this.gizmoSize() * 100)]);
    if (key === this.key) return;
    this.key = key;
    this.clear(this.shine);
    this.clear(this.gizmos);
    for (const l of lights) {
      if (l.on && l.intensity > 0) { const o = this.threeLight(l); if (o) this.shine.add(o); }
      if (showGizmos) this.gizmos.add(this.gizmo(l));
    }
    this.vp.markSceneDirty?.();
    this.vp.requestRender();
  }

  clear(g) {
    for (const c of [...g.children]) { g.remove(c); this.vp.disposeObject?.(c); }
  }

  /** The light shining in the viewport (inches): a point / spot falls off with the square of the distance. */
  threeLight(l) {
    const c = new THREE.Color(lightHex(l));
    const I = viewportIntensity(l);
    let o;
    const at = new THREE.Vector3(...l.at), aim = new THREE.Vector3(...l.aim);
    if (l.kind === 'point') o = new THREE.PointLight(c, I, 0, 2);
    else if (l.kind === 'spot') o = new THREE.SpotLight(c, I, 0, (l.angle * Math.PI) / 360, l.falloff, 2);
    else if (l.kind === 'area') {
      // (c119w) an area light's lookup tables are a part of their own, loaded the first time one shines: until they are
      // in, it is left out and the lights are made again once they are
      if (!areaLibReady()) { loadAreaLib().then(() => { this.key = null; this.sync(); }, (e) => console.error('[area light]', e)); return null; }
      o = new THREE.RectAreaLight(c, I, l.width, l.height);
    }
    else o = new THREE.DirectionalLight(c, I);
    o.position.copy(at);
    if (l.kind === 'area') { o.up.set(0, 0, 1); o.lookAt(aim); }
    if (o.target) { o.target.position.copy(aim); this.shine.add(o.target); }
    o.userData.lightId = l.id;
    return o;
  }

  /** The gizmo: a ball where the light is, its cone, rectangle or rays toward where it shines. */
  gizmo(l) {
    const s = this.gizmoSize();
    const g = new THREE.Group();
    g.userData = { lightId: l.id, noPick: true };
    const lineMat = new THREE.LineBasicMaterial({ color: COLORS.trail, transparent: true, opacity: l.on ? 0.95 : 0.4, depthTest: false });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(s * 0.18, 16, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(lightHex(l)), transparent: true, opacity: l.on ? 1 : 0.35, depthTest: false }));
    ball.renderOrder = 19;
    const at = new THREE.Vector3(...l.at), aim = new THREE.Vector3(...l.aim);
    ball.position.copy(at);
    // its outline: a little larger ball in the icon set's mid-tone drawn first, so a white light reads on the light theme
    const rim = new THREE.Mesh(new THREE.SphereGeometry(s * 0.215, 16, 10), new THREE.MeshBasicMaterial({ color: COLORS.trail, transparent: true, opacity: l.on ? 1 : 0.4, depthTest: false }));
    rim.renderOrder = 18;
    rim.position.copy(at);
    g.add(rim, ball);
    const pts = [];
    const seg = (a, b) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
    const dir = aim.clone().sub(at);
    const dist = dir.length();
    dir.normalize();
    const side = Math.abs(dir.z) < 0.9 ? new THREE.Vector3(0, 0, 1).cross(dir).normalize() : new THREE.Vector3(1, 0, 0).cross(dir).normalize();
    const up = dir.clone().cross(side).normalize();
    if (l.kind === 'point') {
      for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const v = new THREE.Vector3(...d);
        seg(at.clone().addScaledVector(v, s * 0.3), at.clone().addScaledVector(v, s * 0.6));
      }
    } else if (l.kind === 'spot') {
      const L = Math.min(dist, s * 3);
      const r = Math.tan((l.angle * Math.PI) / 360) * L;
      const end = at.clone().addScaledVector(dir, L);
      const N = 24;
      let prev = null;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        const q = end.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
        if (prev) seg(prev, q);
        if (i % 6 === 0 && i < N) seg(at, q);
        prev = q;
      }
      seg(at, aim);
    } else if (l.kind === 'area') {
      const hw = l.width / 2, hh = l.height / 2;
      const c = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => at.clone().addScaledVector(side, x).addScaledVector(up, y));
      for (let i = 0; i < 4; i++) seg(c[i], c[(i + 1) % 4]);
      seg(c[0], c[2]); seg(c[1], c[3]);
      seg(at, at.clone().addScaledVector(dir, Math.min(dist, s * 2)));
    } else {
      // directional: three rays the way it shines
      for (const [x, y] of [[0, 0], [0.35, 0], [-0.35, 0]]) {
        const a = at.clone().addScaledVector(side, x * s).addScaledVector(up, y * s);
        seg(a, a.clone().addScaledVector(dir, s * 1.6));
      }
      seg(at, aim);
    }
    if (aims(l.kind)) {
      const tick = new THREE.Mesh(new THREE.SphereGeometry(s * 0.08, 10, 6), new THREE.MeshBasicMaterial({ color: COLORS.trail, depthTest: false }));
      tick.position.copy(aim);
      tick.renderOrder = 19;
      g.add(tick);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(geo, lineMat);
    lines.renderOrder = 19;
    g.add(lines);
    return g;
  }

  // ------------------------------------------------------------------ the browser
  /** The Lights folder (DESIGN and RENDER): a row per light, its light bulb turns it on and off, double-click edits. */
  browserSection(B) {
    const lights = this.list();
    if (!lights.length) return;
    const app = this.app;
    // a light is edited in RENDER (where it shows with its gizmo)
    const edit = async (id) => { if (app.workspace !== 'render') await app.setWorkspace('render'); app.runCommand('render.light', { edit: id }); };
    if (B.open.lights === undefined) B.open.lights = true;
    B.row({ depth: 1, key: 'lights', label: 'Lights', icon: 'folder' });
    if (!B.open.lights) return;
    for (const l of lights) {
      const r = B.row({
        depth: 2, key: `light:${l.id}`, label: l.name, icon: `light-${l.kind}`,
        vis: l.on, onVis: (v) => this.setOn(l.id, v),
        onDbl: () => edit(l.id),
        onMenu: (e) => showMenu([
          { label: 'Edit Light…', icon: 'edit', action: () => edit(l.id) },
          { label: l.on ? 'Turn Off' : 'Turn On', icon: l.on ? 'lightbulb-off' : 'lightbulb', action: () => this.setOn(l.id, !l.on) },
          { label: 'Delete', icon: 'trash', action: () => this.remove(l.id) },
        ], { x: e.clientX, y: e.clientY }),
      });
      r.title = lightSummary(l);
    }
  }
}

let areaLib = null, areaLibDone = false;
/** Whether three's area light lookup tables are made (they are needed before an area light is drawn). */
const areaLibReady = () => areaLibDone;
/** three's area lights need their lookup tables, made once; (c119w) loaded the first time (about 240 KB). */
function loadAreaLib() {
  areaLib ||= import('three/examples/jsm/lights/RectAreaLightUniformsLib.js').then((m) => { m.RectAreaLightUniformsLib.init(); areaLibDone = true; }, (e) => { areaLib = null; throw e; });
  return areaLib;
}
export { kindLabel };
