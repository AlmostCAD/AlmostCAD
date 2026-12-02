// SHOP workspace: what every simulation shares. A simulation plays one machine: it adds what it shows (the sheet,
// the toolpath, the part) to that machine's own group (so it stands and turns with the machine), loads the player
// (duration, Step marks, apply(t)), fills its panel, and puts everything back when it stops.
//
//   class MySim extends Sim {
//     static id = 'my'; static title = 'MY CHECK'; static types = ['plasma']; static runLabel = 'Check Toolpath';
//     async start() { ...; this.ws.player.load({ duration, marks, apply: (t) => this.show(t), label, speeds }); this.renderPanel(); }
//     stop() { super.stop(); }
//   }
import * as THREE from 'three';
import { COLORS } from '../../view/viewport.js';
import { h } from '../../ui/dom.js';
import { machineLabel, machineSpec } from '../floor.js';

const mats = new Map();
/**
 * A material a simulation draws with, by COLORS name (shared, never disposed): stock (sheet, parts), cutGlow (what is
 * cut, the spark), weld (beads, spots, pins), tooling ... opts: { glow, opacity }
 */
export function simMat(name, { glow = 0, opacity = 1, metal = 0.55, rough = 0.38 } = {}) {
  const key = `${name}:${glow}:${opacity}:${metal}:${rough}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: COLORS[name], metalness: metal, roughness: rough, side: THREE.DoubleSide });
    if (glow) { m.emissive = new THREE.Color(COLORS[name]); m.emissiveIntensity = glow; }
    if (opacity < 1) { m.transparent = true; m.opacity = opacity; m.depthWrite = false; }
    mats.set(key, m);
  }
  return m;
}

const shared = (m) => [...mats.values()].includes(m);

// What a simulation that was stopped while it was still starting (an await for its blanks, a file dialog) gets
// instead of the real player, panel and labels: nothing it does after that reaches the screen.
const noop = () => {};
const STOPPED_PLAYER = Object.freeze({
  load: noop, clear: noop, pause: noop, play: noop, toggle: noop, seek: noop, setSpeed: noop, next: noop, prev: noop,
  first: noop, last: noop, goMark: noop, markIndex: () => -1, on: () => noop, emit: noop,
  t: 0, duration: 0, marks: [], speeds: [1], speed: 1, loaded: false, playing: false, atEnd: true,
});
/** Free what a simulation made: geometry (unless shared), line materials, materials that are not simMat's. */
export function disposeSimObject(vp, o) {
  o.traverse?.((c) => {
    if (!c.userData?.sharedGeo) c.geometry?.dispose?.();
    const m = c.material;
    if (!m || Array.isArray(m)) return;
    if (m.isLineMaterial) { vp.lineMats.delete(m); m.dispose(); return; }
    if (!shared(m) && !vp.isSharedMat(m)) m.dispose?.();
  });
}

export class Sim {
  static id = 'sim';
  static title = 'SIMULATION';
  static types = [];
  static runLabel = 'Simulate';
  static tip = '';

  constructor(ws, machineId, opts = {}) {
    this.ws = ws;
    this.app = ws.app;
    this.vp = ws.app.vp;
    this.machineId = machineId;
    this.opts = opts;
    this.objects = [];
    this.labels = [];
    this.pins = [];
    this.rest = null;
    this.dead = false;          // stopped: a start still running (an await) finds it so and shows nothing more
  }

  get model() { return this.ws.floor.model(this.machineId); }
  get entry() { return this.ws.floor.entry(this.machineId); }
  get params() { return this.ws.floor.items.get(this.machineId)?.params || {}; }
  get panel() {
    if (!this.dead) return this.ws.panelFor(this.constructor);
    // a stopped simulation fills a panel nobody sees (the kind's real panel may already be another one's)
    this._offPanel ??= (() => { const el = h('div'), body = h('div'), foot = h('div'); return { el, head: h('div'), body, foot, setTitle: noop, show: noop, hide: noop, close: noop, shown: false }; })();
    return this._offPanel;
  }
  get player() { return this.dead ? STOPPED_PLAYER : this.ws.player; }
  /** The machine in shop words ("Plasma table", or the shop's own name for it). */
  get machineName() { return this.entry?.name || machineLabel(this.entry?.type); }
  /** The panels' Machine row: the machine and its size ("Press brake · 12' · 120 ton"). */
  machineText() {
    const spec = machineSpec(this.entry?.type, this.params);
    return spec ? `${this.machineName} · ${spec}` : this.machineName;
  }

  /** Remember the machine's state as it stood, so stop() can put it back. */
  keepRest() { this.rest = this.model ? JSON.parse(JSON.stringify(this.model.state)) : null; }

  /** Add an object in the machine's own coordinates (it stands and turns with the machine). */
  add(obj) {
    if (this.dead || !this.model) { disposeSimObject(this.vp, obj); return obj; }
    obj.userData.noPick = true;
    obj.traverse?.((o) => { o.userData.noPick = true; });
    this.model.group.add(obj);
    this.objects.push(obj);
    this.vp.requestRender();
    return obj;
  }
  /** Take one object back out (and free it). */
  remove(obj) {
    if (!obj) return;
    obj.parent?.remove(obj);
    this.objects = this.objects.filter((o) => o !== obj);
    disposeSimObject(this.vp, obj);
  }
  /** Fat lines in the machine's coordinates (positions: x, y, z pairs). */
  lines(positions, colorName, width, opts = {}) {
    const l = this.vp.fatLines(positions, COLORS[colorName], width, opts);
    return this.add(l);
  }

  /** A point of the machine's own coordinates in the world. */
  toWorld(p) {
    this.model.group.updateMatrixWorld(true);
    return new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(this.model.group.matrixWorld);
  }

  /**
   * A label over the 3D view at a point of the machine (machine coordinates), written like the machines' name tags.
   * -> { el, set(p), remove() }
   */
  label(lines, p, cls = '') {
    const el = h('div', { class: `shop-lbl shop-ov${cls ? ` ${cls}` : ''}` }, ...lines.filter((t) => t !== null && t !== undefined).map((t, i) => h('div', { class: i ? 'sl-sub' : 'sl-name' }, t)));
    if (this.dead || !this.model) return { el, set: noop, remove: noop };
    const hd = this.vp.addLabel(el, this.toWorld(p));
    const rec = { el, set: (q) => hd.set(this.toWorld(q)), remove: () => { hd.remove(); this.labels = this.labels.filter((x) => x !== rec); } };
    this.labels.push(rec);
    return rec;
  }
  /** A finding's pin (the Fab Check's) at a point of the machine. */
  pin(p, sev = 'warn') {
    if (this.dead || !this.model) return { remove: noop, set: noop };
    const el = h('div', { class: `fab-pin ${sev} shop-ov` }, '!');
    const hd = this.vp.addLabel(el, this.toWorld(p), { dx: -8, dy: -8 });
    this.pins.push(hd);
    return hd;
  }
  clearPins() { for (const p of this.pins) p.remove(); this.pins = []; }

  /** Put the machine back as it stood and take away everything this simulation showed. */
  stop() {
    this.player.pause();
    const panel = this.panel;
    this.dead = true;
    for (const o of [...this.objects]) { o.parent?.remove(o); disposeSimObject(this.vp, o); }
    this.objects = [];
    for (const l of [...this.labels]) l.remove();
    this.labels = [];
    this.clearPins();
    if (this.rest && this.model) this.model.set(this.rest);
    panel.hide();
    this.vp.requestRender();
  }
}
