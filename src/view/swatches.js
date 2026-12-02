// Appearance swatches (the Appearance dialog's balls): each appearance drawn as a ball in a small studio (the room the
// Performance look lights the design with), tone-mapped like the Quality look, by a renderer of its own — its own small
// canvas and WebGL context, so the 3D view is never touched — and kept as a PNG by the look it shows (an edit draws it
// again). A few are drawn per frame, so a dialog opening on a whole library stays quick. The renderer lives while the
// dialog is open and is freed with it (dispose: its GPU textures and its context); the pictures stay for next time.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { materialRecord } from '../render/appearances.js';
import { lookKey } from '../render/appearanceLayers.js';

const PER_FRAME = 4;
const KEEP = 600;                 // pictures kept (about 10 KB each)
const pictures = new Map();       // `${px}:${lookKey}` -> PNG data URL

const LOBES = ['ior', 'clearcoat', 'clearcoatRoughness', 'transmission', 'thickness', 'sheen', 'sheenRoughness', 'iridescence', 'iridescenceIOR', 'specularIntensity', 'attenuationDistance', 'emissiveIntensity'];
const STARTS = { ior: 1.5, clearcoat: 0, clearcoatRoughness: 0, transmission: 0, thickness: 0, sheen: 0, sheenRoughness: 1, iridescence: 0, iridescenceIOR: 1.3, specularIntensity: 1, attenuationDistance: Infinity, emissiveIntensity: 1 };

/** A swatch already drawn (its PNG), or null. */
export function swatchPicture(rec, px) { return pictures.get(`${px}:${lookKey(rec)}`) || null; }

export class SwatchRenderer {
  constructor() {
    this.queue = [];
    this.frame = 0;
    this.timer = 0;
    this.r = null;
    this.dead = false;
  }

  /** The studio: made on the first swatch. */
  setup() {
    if (this.r || this.dead) return !!this.r;
    const canvas = document.createElement('canvas');
    let r;
    try {
      r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    } catch (e) {
      console.warn('[swatches] no WebGL for the swatches:', e.message);
      this.dead = true;
      return false;
    }
    r.setPixelRatio(1);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.setClearColor(0x000000, 0);
    this.pmrem = new THREE.PMREMGenerator(r);
    const room = new RoomEnvironment();
    this.envTarget = this.pmrem.fromScene(room, 0.04);
    room.dispose();
    this.scene = new THREE.Scene();
    this.scene.environment = this.envTarget.texture;
    this.camera = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
    this.camera.position.set(0, 1.1, 5.5);
    this.camera.lookAt(0, 0, 0);
    this.geo = new THREE.SphereGeometry(1, 64, 40);
    this.mat = new THREE.MeshPhysicalMaterial();
    this.scene.add(new THREE.Mesh(this.geo, this.mat));
    // behind a see-through finish a grey checker, so glass reads as glass (on nothing it would be nearly invisible)
    const n = 8, data = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = (x + y) % 2 ? 96 : 168, o = (y * n + x) * 4; data.set([v, v, v, 255], o); }
    this.checker = new THREE.DataTexture(data, n, n);
    this.checker.colorSpace = THREE.SRGBColorSpace;
    this.checker.magFilter = THREE.NearestFilter;
    this.checker.needsUpdate = true;
    this.backGeo = new THREE.PlaneGeometry(2.6, 2.6);
    this.backMat = new THREE.MeshBasicMaterial({ map: this.checker });
    this.back = new THREE.Mesh(this.backGeo, this.backMat);
    this.back.position.set(0, -0.15, -1.6);
    this.back.lookAt(this.camera.position);
    this.scene.add(this.back);
    this.r = r;
    return true;
  }

  /** Draw a swatch now: its PNG (also kept). */
  draw(rec, px) {
    const key = `${px}:${lookKey(rec)}`;
    const have = pictures.get(key);
    if (have) return have;
    if (!this.setup()) return null;
    const m = this.mat, r = materialRecord(rec, 1);
    m.color.set(r.color);
    m.metalness = r.metalness;
    m.roughness = r.roughness;
    for (const k of LOBES) m[k] = r[k] !== undefined ? r[k] : STARTS[k];
    m.sheenColor.set(r.sheenColor || '#000000');
    m.attenuationColor.set(r.attenuationColor || '#ffffff');
    m.emissive.set(r.emissive || '#000000');
    m.needsUpdate = true;
    this.back.visible = (r.transmission ?? 0) > 0;
    this.r.setSize(px, px, false);
    this.r.render(this.scene, this.camera);
    const url = this.r.domElement.toDataURL('image/png');
    pictures.set(key, url);
    if (pictures.size > KEEP) pictures.delete(pictures.keys().next().value);
    return url;
  }

  /** Draw a swatch soon (a few a frame); cb(url) when it is ready (at once when it was drawn before). */
  request(rec, px, cb) {
    const have = swatchPicture(rec, px);
    if (have) { cb(have); return; }
    this.queue.push({ rec, px, cb });
    this.schedule();
  }
  /**
   * The next few after the next frame is on screen (a frame, then a task): the dialog shows before the first swatches
   * are drawn (the studio's first set-up is the slow part), and the window stays live between batches.
   */
  schedule() {
    if (this.frame || this.timer || this.dead) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.timer = setTimeout(() => { this.timer = 0; this.pump(); }, 0); });
  }
  pump() {
    for (let k = 0; k < PER_FRAME && this.queue.length; k++) {
      const { rec, px, cb } = this.queue.shift();
      let url = null;
      try { url = this.draw(rec, px); } catch (e) { console.warn('[swatches]', e.message); }
      if (url) cb(url);
    }
    if (this.queue.length) this.schedule();
  }

  /** Free the GPU side: its textures, buffers, programs and the context itself (the pictures stay). */
  dispose() {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.frame = 0;
    this.timer = 0;
    this.queue = [];
    this.dead = true;
    if (!this.r) return;
    this.geo.dispose(); this.mat.dispose();
    this.backGeo.dispose(); this.backMat.dispose(); this.checker.dispose();
    this.envTarget.dispose();
    this.pmrem.dispose();
    this.r.dispose();
    this.r.forceContextLoss();
    this.r = null;
  }
}
