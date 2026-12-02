// The Quality / Custom look of the 3D view (Display Settings > Graphics Preset): the design lit by an
// environment (Display Settings > Environment, drawn from a recipe in src/render/envgen.js, no image files), bodies in
// their appearances (src/render/appearances.js), Khronos PBR Neutral tone mapping, and the Effects: Ground Shadow,
// Ambient Occlusion, Anti-Aliasing, Environment Dome. Performance is the plain look the viewport always had; this
// object only exists while Quality or Custom is on, and release() puts every setting back.
//
// Drawing: RenderPass -> (GTAO) -> OutputPass through one EffectComposer into the canvas. Tone mapping and the sRGB
// step happen once, in OutputPass. The ambient occlusion pre-pass sees only surfaces: lines, the grid, sketches,
// highlights, handles and labels are left out of it (AOPass below), so they never get dark halos.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RECIPES, generateNormalized } from '../render/envgen.js';
import { QUALITY_EFFECTS } from '../render/display.js';
import { GroundShadow } from './groundShadow.js';

/** GTAO's reach on screen: 0.8 x 100 pixels, whatever the design's size (a 1" bracket and a 40' duct run shade alike). */
export const AO_RADIUS = 0.8;

/**
 * How far in depth (world units) a surface may sit from the point being shaded and still shade it: two AO radii, measured
 * where the view is looking. GTAO's radius follows the screen but its thickness is in world units; without this, a
 * design in inches viewed whole gets almost no ambient occlusion and a tiny one gets halos. Pure, tested.
 */
export function aoThickness(camera, target, heightPx) {
  const h = Math.max(1, heightPx);
  const perPx = camera.isPerspectiveCamera
    ? 2 * camera.position.distanceTo(target) * Math.tan(camera.fov * Math.PI / 360) / h / (camera.zoom || 1)
    : (camera.top - camera.bottom) / (camera.zoom || 1) / h;
  return 2 * AO_RADIUS * 100 * perPx;
}

/** three.js's Neutral tone mapping (Khronos PBR Neutral, the numbers of its shader) on a linear colour, exposure 1. */
export function neutralToneMap([r, g, b]) {
  const start = 0.8 - 0.04, desaturation = 0.15;
  const x = Math.min(r, g, b), offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  let c = [r - offset, g - offset, b - offset];
  const peak = Math.max(...c);
  if (peak < start) return c;
  const d = 1 - start, newPeak = 1 - d * d / (peak + d - start);
  c = c.map((v) => v * newPeak / peak);
  const k = 1 - 1 / (desaturation * (peak - newPeak) + 1);
  return c.map((v) => v + (newPeak - v) * k);
}
/** The linear colour that Neutral tone mapping turns into `want` (it only ever brightens or darkens it a little: a
 *  fixed-point search settles it). Pure, tested. */
export function beforeNeutral(want) {
  let c = want.slice();
  for (let i = 0; i < 200; i++) {
    const t = neutralToneMap(c);
    c = c.map((v, j) => Math.min(4, Math.max(0, v + (want[j] - t[j]))));
  }
  return c;
}

/**
 * The colour a see-through finish should see behind it where nothing is drawn, for a background `mid` (linear): a light
 * one sits where tone mapping compresses (a clear pane came out darker than the light theme's background), so it is
 * the colour tone mapping turns into it; a dark one is left as it is (there tone mapping only takes off a little, and
 * the pane's own reflection of the room puts that back: measured, a pane over nothing matches the dark background).
 * Pure, tested.
 */
export function backdropClear(mid) {
  const x = Math.min(...mid), offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  return Math.max(...mid) - offset < 0.8 - 0.04 ? mid.slice() : beforeNeutral(mid);
}

/** Groups that are drawn but never shade the surfaces around them. */
const NO_AO_GROUPS = ['world', 'construct', 'sketch', 'overlay', 'preview', 'highlight', 'gizmo', 'trails'];

/** GTAO whose pre-pass leaves out every line (fat lines too), the grid, sketches, highlights and see-through overlays. */
class AOPass extends GTAOPass {
  _overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      if (!o.visible) return;
      const skip = o.isPoints || o.isLine || o.isLine2 || o.isLineSegments2 || o.userData?.noAO
        || (o.isMesh && o.material && !Array.isArray(o.material) && o.material.transparent && o.material.opacity < 0.99);
      if (skip) { o.visible = false; cache.push(o); }
    });
  }
}

/**
 * The scene pass. three.js draws a panorama background (an equirect `scene.background`: Environment Dome, RENDER's
 * Environment background) only through a perspective camera — an orthographic one sees a tiny box around itself, so
 * the dome vanished in Orthographic and in Ortho Faces' straight-on views. Through an orthographic camera the panorama
 * is drawn first through a perspective twin that looks the same way with the view's own field of view (`fov()`), then
 * the design over it as usual.
 */
class ScenePass extends RenderPass {
  constructor(scene, camera, fov) {
    super(scene, camera);
    this.fov = fov;
    this.twin = new THREE.PerspectiveCamera();
    this.backdrop = new THREE.Scene();
  }

  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    const scene = this.scene, cam = this.camera, bg = scene.background;
    if (!cam?.isOrthographicCamera || !bg?.isTexture || bg.mapping !== THREE.EquirectangularReflectionMapping) {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      return;
    }
    const t = this.twin;
    cam.updateMatrixWorld();
    t.position.setFromMatrixPosition(cam.matrixWorld);
    t.quaternion.setFromRotationMatrix(cam.matrixWorld);
    t.fov = Math.min(170, Math.max(1, this.fov?.() || 30));
    t.aspect = (cam.right - cam.left) / Math.max(1e-9, cam.top - cam.bottom);
    t.near = 0.01;
    t.far = 10;
    t.updateProjectionMatrix();
    t.updateMatrixWorld(true);
    const b = this.backdrop;
    b.background = bg;
    b.backgroundRotation.copy(scene.backgroundRotation);
    b.backgroundIntensity = scene.backgroundIntensity;
    b.backgroundBlurriness = scene.backgroundBlurriness;
    const oldAutoClear = renderer.autoClear, clear = this.clear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    if (clear) renderer.clear(renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil);
    renderer.render(b, t);
    renderer.autoClear = oldAutoClear;
    b.background = null;
    // the design over it: this pass as always, without clearing what was just drawn nor drawing the panorama again
    this.clear = false;
    scene.background = null;
    try {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    } finally {
      this.clear = clear;
      scene.background = bg;
    }
  }
}

export class RealisticLook {
  constructor(vp) {
    this.vp = vp;
    this.renderer = vp.renderer;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envs = new Map();          // environment id -> {equirect, target, pmrem, dome}: the one in use
    this.state = null;
    this.shadow = new GroundShadow(vp);
    vp.scene.add(this.shadow.group);
    for (const k of NO_AO_GROUPS) if (vp.groups[k]) vp.groups[k].userData.noAO = true;
    this.composer = null;
    this.size = [0, 0, 0];
  }

  /**
   * The environment's two textures (made once): the equirect image (background) and its PMREM (lighting). A recipe's
   * (envgen.js) is drawn here; a picture from a file (RENDER's photographed ones, My Environments) comes in as `image`,
   * read and scaled already (envfile.js), and is kept under its id.
   */
  environment(id, image = null) {
    const key = image ? `file:${id}` : RECIPES[id] ? id : 'photoBooth';
    let e = this.envs.get(key);
    // another picture under the same id (a file of My Environments deleted and attached again): drawn anew
    if (e && image && e.image !== image) { e.equirect.dispose(); e.target.dispose(); this.envs.delete(key); e = null; }
    if (!e) {
      const img = image || generateNormalized(RECIPES[key], 1024, 512);
      const n = img.width * img.height * 4;
      const u16 = new Uint16Array(n);
      for (let i = 0; i < n; i++) u16[i] = THREE.DataUtils.toHalfFloat(img.data[i]);
      const equirect = new THREE.DataTexture(u16, img.width, img.height, THREE.RGBAFormat, THREE.HalfFloatType);
      equirect.mapping = THREE.EquirectangularReflectionMapping;
      equirect.colorSpace = THREE.LinearSRGBColorSpace;
      equirect.wrapS = THREE.RepeatWrapping;
      equirect.magFilter = THREE.LinearFilter;
      equirect.minFilter = THREE.LinearFilter;
      equirect.generateMipmaps = false;
      equirect.needsUpdate = true;
      // the PMREM is a render target's texture: only the target's dispose() frees it on the GPU (the texture's own
      // dispose() does not, for a render target's texture), so the target is kept with it
      const target = this.pmrem.fromEquirectangular(equirect);
      e = { equirect, target, pmrem: target.texture, dome: image ? 1 : RECIPES[key].dome ?? 1, image };
      this.envs.set(key, e);
    }
    return e;
  }

  /**
   * Apply a look: {environment, effects: {environmentDome, groundShadow, ambientOcclusion, antiAliasing}}; RENDER's
   * (preset 'render') also carries `envImage` (a file's picture) and `scene` (Scene Settings, sceneSettings.js):
   * {light: how bright the environment lights, exposure: the picture's multiplier, rotation (radians about Z),
   * groundOffset (inches)}. A solid background is the canvas's own (the window paints it behind a see-through canvas,
   * so it shows exactly the colour picked: tone mapping never touches it).
   */
  apply(state) {
    const vp = this.vp, scene = vp.scene, r = this.renderer;
    const effects = { ...QUALITY_EFFECTS, ...(state.effects || {}) };
    const sc = state.scene || null;
    this.state = { environment: state.environment, effects, scene: sc };
    const env = this.environment(state.environment, state.envImage || null);
    const light = sc ? Math.max(0, sc.light) : 1, rot = sc?.rotation || 0;
    // the environments are Y up (three.js's convention); JDcad is Z up: turn them so their sky is overhead, then about
    // the up axis by the scene's rotation
    scene.environment = env.pmrem;
    scene.environmentIntensity = light;
    scene.environmentRotation.set(Math.PI / 2, rot, 0);
    scene.background = effects.environmentDome ? env.equirect : null;
    scene.backgroundRotation.set(Math.PI / 2, rot, 0);
    // one environment kept on the GPU (about 10 MB): another is drawn again when it is picked (a fraction of a second)
    for (const [k, e] of this.envs) if (e !== env) { e.equirect.dispose(); e.target.dispose(); this.envs.delete(k); }
    scene.backgroundIntensity = env.dome * light;
    vp.headlight.visible = false;
    vp.hemiLight.visible = false;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = sc ? Math.max(0, sc.exposure) : 1;
    // the composer is made once, and again only when Anti-Aliasing changes (its target's samples); render() sizes it
    if (!this.composer || this.composerAA !== effects.antiAliasing) this.buildComposer();
    this.aoPass.enabled = effects.ambientOcclusion;
    this.shadow.setOffset(sc?.groundOffset || 0);
    this.shadow.setEnabled(effects.groundShadow);
    this._back = null;          // the canvas's background may have changed with the look (RENDER's solid colour)
    vp.requestRender();
  }

  /** The passes' and the composer's GPU targets and materials, freed (a composer made again must not leave them). */
  disposeComposer() {
    for (const p of this.composer?.passes || []) p.dispose?.();
    this.composer?.dispose();
    this.composer = null;
    this.aoPass = null;
  }

  buildComposer() {
    this.disposeComposer();
    const r = this.renderer;
    this.composerAA = this.state.effects.antiAliasing;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: this.state.effects.antiAliasing ? 4 : 0 });
    this.composer = new EffectComposer(r, target);
    this.composer.setPixelRatio(1);
    this.composer.setSize(size.x, size.y);
    this.renderPass = new ScenePass(this.vp.scene, this.vp.nav.camera, () => this.vp.nav.prefs.fov);
    this.composer.addPass(this.renderPass);
    this.aoCamera = this.vp.nav.camera;
    this.aoPass = this.makeAOPass(size.x, size.y);
    this.composer.addPass(this.aoPass);
    this.composer.addPass(new OutputPass());
    this.size = [size.x, size.y, r.getPixelRatio()];
  }

  makeAOPass(w, h) {
    const p = new AOPass(this.vp.scene, this.vp.nav.camera, w, h);
    // the radius follows the screen, not the design's size (the thickness follows the view each frame: render())
    p.updateGtaoMaterial({ radius: AO_RADIUS, distanceExponent: 1.4, thickness: 1, scale: 1, samples: 16, distanceFallOff: 1, screenSpaceRadius: true });
    p.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    p.blendIntensity = 1;
    p.enabled = this.state?.effects.ambientOcclusion ?? true;
    return p;
  }

  /** Draw a frame (the viewport's render() calls this instead of renderer.render while Quality / Custom is on). */
  render(scene, camera) {
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    if (size.x !== this.size[0] || size.y !== this.size[1]) {
      this.composer.setSize(size.x, size.y);
      this.size = [size.x, size.y, r.getPixelRatio()];
    }
    // the camera can change (perspective <-> orthographic faces): the passes follow; GTAO compiles per camera kind
    this.renderPass.camera = camera;
    if (this.aoCamera !== camera) {
      const kindChanged = !!this.aoCamera?.isPerspectiveCamera !== !!camera.isPerspectiveCamera;
      this.aoCamera = camera;
      this.aoPass.camera = camera;
      if (kindChanged) {
        const i = this.composer.passes.indexOf(this.aoPass);
        this.aoPass.dispose();
        this.aoPass = this.makeAOPass(size.x, size.y);
        this.composer.passes[i] = this.aoPass;
      }
    }
    if (this.aoPass.enabled) this.aoPass.gtaoMaterial.uniforms.thickness.value = aoThickness(camera, this.vp.nav.target, size.y);
    this.shadow.update(r, scene);
    // a see-through finish (glass, acrylic) shows what three.js's transmission pass drew behind it; with no backdrop
    // drawn (Environment Dome off: the window's own background shows through the canvas) three.js clears that pass to
    // half-white, so a clear pane over nothing read as a light grey slab. While this frame draws, that clear is the
    // view's own background colour (the middle of its gradient).
    const back = scene.background ? null : this.backdrop();
    const setClear = r.setClearColor;
    if (back) r.setClearColor = function (color, alpha) { return color === 0xffffff && alpha === 0.5 ? setClear.call(this, back, 1) : setClear.call(this, color, alpha); };
    try {
      this.composer.render();
    } finally {
      if (back) r.setClearColor = setClear;
    }
  }

  /**
   * The view's background (its CSS gradient's middle, as the theme draws it) for the transmission pass's clear
   * (backdropClear: the pass goes through tone mapping, the CSS behind the canvas does not). Read again when the theme
   * changes.
   */
  backdrop() {
    const theme = this.vp.theme || 'dark';
    const wrap = this.vp.dom.parentElement || document.documentElement;
    // read again when the theme or the canvas's own colours change (RENDER's Solid Color sets them on the canvas, inline:
    // reading those needs no style pass, so this stays cheap on every frame)
    const key = `${theme}|${wrap.style?.getPropertyValue('--canvas-top') || ''}|${wrap.style?.getPropertyValue('--canvas-bot') || ''}|${this.state?.scene?.exposure ?? 1}`;
    if (!this._back || this._backKey !== key) {
      const cs = getComputedStyle(wrap);
      const top = cs.getPropertyValue('--canvas-top').trim(), bot = cs.getPropertyValue('--canvas-bot').trim();
      const srgb = (v, fb) => new THREE.Color(v || fb).getRGB(new THREE.Color(), THREE.SRGBColorSpace);
      const a = srgb(top, '#1a2333'), b = srgb(bot, '#05070b');
      const mid = new THREE.Color().setRGB((a.r + b.r) / 2, (a.g + b.g) / 2, (a.b + b.b) / 2, THREE.SRGBColorSpace);
      // RENDER's exposure multiplies what is drawn before tone mapping: the clear is that much dimmer
      const k = Math.max(1e-6, this.state?.scene?.exposure ?? 1);
      const [r, g, bl] = backdropClear([mid.r, mid.g, mid.b]).map((v) => v / k);
      this._back = new THREE.Color().setRGB(r, g, bl);   // linear (the working colour space)
      this._backKey = key;
    }
    return this._back;
  }

  /**
   * Back to the Performance look exactly as the viewport always drew it. The composer's canvas-sized targets shrink to
   * a pixel (Performance is the lean preset: the GPU memory goes back) but its passes and their compiled shaders stay,
   * so Quality comes back at once at the canvas's size; `keep` (a printed picture's moment) keeps the targets too.
   */
  release({ keep = false } = {}) {
    const vp = this.vp, scene = vp.scene, r = this.renderer;
    scene.environment = vp.roomEnv;
    scene.environmentIntensity = 0.55;
    scene.environmentRotation.set(0, 0, 0);
    scene.background = null;
    scene.backgroundRotation.set(0, 0, 0);
    scene.backgroundIntensity = 1;
    vp.headlight.visible = true;
    vp.hemiLight.visible = true;
    r.toneMapping = THREE.NoToneMapping;
    this.shadow.setEnabled(false);
    if (!keep && this.composer) { this.composer.setSize(1, 1); this.size = [1, 1, 0]; }
    this.state = null;
  }

  dispose() {
    this.disposeComposer();
    for (const e of this.envs.values()) { e.equirect.dispose(); e.target.dispose(); }
    this.envs.clear();
    this.pmrem.dispose();
    this.vp.scene.remove(this.shadow.group);
    this.shadow.dispose();
  }
}
