// The RENDER workspace (R2 of the render plan): the design drawn as a picture is set up — lit by the scene's
// environment (Scene Settings: src/render/sceneSettings.js), on its background, with its ground shadow, through its camera
// (type, focal length, exposure) and framed by its aspect ratio. Everything else works as in DESIGN (the browser, picking,
// Appearance, Physical Material, Move/Copy): `designLike` tells the App so. Entering puts DESIGN's look, camera, grid and
// edge lines aside; leaving puts them back exactly.
//
// The scene is the design's (doc.data.scene; every change one undo step, app.editState); a design with none of its own
// shows the saved defaults (prefs.sceneDefaults, Save As Defaults) or JDcad's. Environments from files (the bundled photos,
// My Environments) are read here (envfile.js) and handed to the look ready; a recipe's is drawn by the look itself.
import { h } from '../ui/dom.js';
import { host } from '../io/host.js';
import * as S from './sceneSettings.js';
import { builtinEnvironment, namedEnvironment, myEnvFile, environmentLabel, myEnvLabel, myEnvId } from './environments.js';
import { readEnvironment, normalizeEnvironment, thumbnail } from './envfile.js';
import { generateNormalized, RECIPES } from './envgen.js';
import { isAxisAligned } from '../view/navigation.js';

const KEEP_IMAGES = 2;        // pictures from files kept in memory (the one shown and the last one)
const ENV_TARGET_UP = 3.0;    // as the recipes: every environment lights a part about as brightly at 1000 lx

export class RenderWorkspace {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.active = false;
    this.designLike = true;
    this.images = new Map();      // environment id -> {image} | {error} (pictures from files, read and scaled)
    this.loading = new Map();     // environment id -> Promise
    this.shownEnv = null;         // the environment the look draws now (a file's may still be loading)
    this.envProblem = null;       // {id, message}: the scene's environment could not be shown
    this.myEnvs = null;           // My Environments: {folder, items}
    this.manifest = null;         // assets/environments/manifest.json (the bundled photos' thumbnails and sources)
    this.thumbs = new Map();      // environment id -> data URL
    this.offs = [];
    this.frameEl = null;
    this.appliedKey = '';
  }

  // ------------------------------------------------------------------ the scene
  /** The saved defaults (Save As Defaults) or JDcad's. */
  defaults() {
    const d = this.app.prefs.sceneDefaults;
    return hasFields(d) ? S.cleanScene(d) : { ...S.SCENE_DEFAULTS };
  }
  hasSavedDefaults() { return hasFields(this.app.prefs.sceneDefaults); }
  /** The design has a scene of its own (Scene Settings changed it once): defaults saved later no longer change it. */
  hasOwnScene() { return hasFields(this.app.doc.data.scene); }
  /** The design's scene as kept (cleaned), else the defaults. */
  savedScene() {
    const own = this.app.doc.data.scene;
    return hasFields(own) ? S.cleanScene(own, this.defaults()) : this.defaults();
  }
  /** The scene shown: the kept one with a change being tried (a slider being dragged, the colour picker open) on top. */
  scene() {
    const s = this.savedScene();
    return this._preview ? S.cleanScene({ ...s, ...this._preview }, s) : s;
  }
  /** Show a change without keeping it (no undo step): a slider dragged, the colour picker open. null: back to the kept. */
  preview(patch) {
    const was = this._preview;
    this._preview = patch && typeof patch === 'object' ? { ...(was || {}), ...patch } : null;
    if (!was && !this._preview) return;
    this.apply();
  }

  /**
   * Change the scene: one undo step named for what changed (none when nothing does). patch: some fields of a scene.
   * The design keeps the whole scene from then on (defaults saved later no longer change it).
   */
  setScene(patch, { label = null } = {}) {
    const cur = this.savedScene();
    const next = S.cleanScene({ ...cur, ...patch }, cur);
    const changed = S.sceneChanges(cur, next);
    if (!changed.length) return false;
    // editState says 'display': the workspace draws the scene again from there (applyIfChanged)
    this.app.editState(label || S.changeLabel(changed), (doc) => { doc.data.scene = next; });
    return true;
  }
  /** Restore Saved Defaults / Restore Defaults: the whole scene at once (one step). */
  resetScene(saved) {
    const to = saved ? this.defaults() : { ...S.SCENE_DEFAULTS };
    return this.setScene(to, { label: saved ? 'Restore saved scene defaults' : 'Restore scene defaults' });
  }
  /** Save As Defaults: this scene for every design with none of its own (preferences). */
  saveDefaults() {
    this.app.prefs.sceneDefaults = this.scene();
    this.app.savePrefs();
    this.app.emit('sceneDefaults');
  }

  // ------------------------------------------------------------------ the look
  /** The look RENDER draws (vp.setLook): the realistic look with the scene's environment, light, exposure, background. */
  look() {
    const s = this.scene();
    const want = s.environment;
    const img = this.imageFor(want);
    // a file's picture still loading (or failed): the one shown so far stays, else the default's recipe
    let env = want, envImage = null;
    if (!this.isRecipe(want)) {
      if (img?.image) envImage = img.image;
      else if (this.shownEnv && (this.isRecipe(this.shownEnv) || this.imageFor(this.shownEnv)?.image)) { env = this.shownEnv; envImage = this.imageFor(env)?.image || null; }
      else env = S.SCENE_DEFAULTS.environment;
    }
    this.shownEnv = env;
    return {
      preset: 'render',
      environment: env,
      envImage,
      effects: { environmentDome: s.background === 'environment', groundShadow: s.ground, ambientOcclusion: true, antiAliasing: true },
      scene: { light: S.lightScale(s), exposure: S.exposureScale(s), rotation: s.rotation, groundOffset: s.groundOffset },
    };
  }
  isRecipe(id) { const b = builtinEnvironment(id); return !!(b && b.recipe && RECIPES[b.recipe]); }
  imageFor(id) { return this.images.get(id) || null; }

  /** Draw the scene as it is now (after a change, undo, a design opened, the window resized). */
  apply() {
    if (!this.active) return;
    const s = this.scene();
    this.ensureImage(s.environment);
    this.vp.setLook(this.look());
    this.paintBackground(s);
    this.applyCamera();
    this.renderFrame(s);
    this.appliedKey = JSON.stringify(s);
    this.app.emit('scene', s);
  }
  /** Draw again only if the scene changed (the app's 'display' / 'docRestored' / 'docLoaded'). */
  applyIfChanged() {
    if (!this.active) return;
    if (JSON.stringify(this.scene()) !== this.appliedKey) this.apply();
  }

  /** Solid Color: the canvas's own background, behind a see-through canvas (exact, never tone mapped). */
  paintBackground(s) {
    const wrap = this.app.ui.canvasWrap;
    if (this.active && s.background === 'color') {
      wrap.style.setProperty('--canvas-top', s.color);
      wrap.style.setProperty('--canvas-bot', s.color);
    } else {
      wrap.style.removeProperty('--canvas-top');
      wrap.style.removeProperty('--canvas-bot');
    }
  }

  // ------------------------------------------------------------------ the camera
  /**
   * The scene's camera on the view: Perspective or Orthographic, and a field of view that makes the frame's height span
   * the lens's. `from`: the field of view the view had (entering RENDER): the camera moves so what was shown stays the
   * same size. Changing the lens moves it too (keepLens), so what is in the frame stays the same size.
   */
  applyCamera({ from = null } = {}) {
    const nav = this.vp.nav, s = this.scene();
    // zoomed since this last set the distance: the view was moved in RENDER (leaving keeps it, in DESIGN's lens)
    if (this._ownDist != null && Math.abs(nav.dist - this._ownDist) > 1e-9 * Math.max(1, nav.dist)) this._zoomed = true;
    const fov = S.cameraFov(s, this.vp.width, this.vp.height);
    if (from != null) nav.dist = S.keepFraming(nav.dist, from, fov);
    else if (this._lens != null && Math.abs(this._lens - s.focalLength) > 1e-9) {
      nav.dist = S.keepFraming(nav.dist, S.lensFov(this._lens), S.lensFov(s.focalLength));
    }
    this._lens = s.focalLength;
    nav.prefs.camera = s.camera === 'orthographic' ? 'orthographic' : 'perspective';
    nav.orthoNow = s.camera === 'orthographic';
    nav.prefs.fov = fov;
    // the distance this set (a zoom in RENDER changes it): leaving with it unchanged puts DESIGN's back exactly
    this._ownDist = nav.dist;
    this.app.viewcube?.setCameraMode(nav.prefs.camera);
    nav.changed();
  }
  /** The ViewCube's camera menu in RENDER sets the scene's camera (Perspective or Orthographic). */
  setCameraFromMenu(mode) {
    this.setScene({ camera: mode === 'orthographic' ? 'orthographic' : 'perspective' });
  }

  // ------------------------------------------------------------------ the frame (Aspect Ratio)
  renderFrame(s) {
    const show = this.active && s.aspect !== 'viewport';
    if (!show) { this.frameEl?.remove(); this.frameEl = null; return; }
    if (!this.frameEl) {
      // the frame inside a clip the canvas's size: its shade outside stops at the canvas's edges
      this.frameEl = h('div', { class: 'rw-frame-clip', 'aria-hidden': 'true' }, h('div', { class: 'rw-frame' }, h('span', { class: 'rw-frame-tag' })));
      this.app.ui.canvasWrap.append(this.frameEl);
    }
    const r = S.frameRect(this.vp.width, this.vp.height, S.aspectRatio(s, this.vp.width / Math.max(1, this.vp.height)));
    const f = this.frameEl.firstChild;
    Object.assign(f.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    f.firstChild.textContent = s.aspect === 'custom' ? `${round2(s.aspectW)}:${round2(s.aspectH)}` : s.aspect;
  }
  /** The frame in canvas pixels {x, y, w, h} (the whole canvas with Current Viewport). */
  frame() {
    const s = this.scene();
    return S.frameRect(this.vp.width, this.vp.height, S.aspectRatio(s, this.vp.width / Math.max(1, this.vp.height)));
  }

  // ------------------------------------------------------------------ entering and leaving
  async activate() {
    const app = this.app, vp = this.vp, nav = vp.nav;
    this.active = true;
    app.ui.main.closest('#app')?.classList.add('render-mode');
    // DESIGN's set-up, put back on leaving: the edge lines (its visual style), the grid, the camera
    this.saved = { style: vp.visualStyle, grid: vp.showGrid, camera: nav.prefs.camera, fov: nav.prefs.fov, orthoNow: nav.orthoNow, q: nav.quaternion(), target: nav.target.clone(), dist: nav.dist, groups: {} };
    // the picture is the product: sketches and construction geometry step aside, and so does a Section Analysis's cut
    // (DESIGN's inspection; the browser leaves its row out here) — all put back on leaving
    for (const g of ['sketch', 'construct']) { this.saved.groups[g] = vp.groups[g].visible; vp.groups[g].visible = false; }
    this.saved.clip = vp.renderer.clippingPlanes;
    vp.renderer.clippingPlanes = [];
    this.setEdges('shaded');
    vp.showGrid = false;
    // bodies outside DESIGN's active component are not faded in the picture
    app.refreshGhosts?.();
    this._lens = null;
    this._ownDist = null;
    this._zoomed = false;
    // RENDER's camera is Perspective or Orthographic: the ViewCube's menu leaves DESIGN's third mode out
    app.viewcube?.setMenuItemHidden?.('perspectiveOrtho', true);
    const s = this.scene();
    this.ensureImage(s.environment);
    vp.setLook(this.look());
    this.paintBackground(s);
    this.applyCamera({ from: this.saved.fov });
    this.renderFrame(s);
    this.appliedKey = JSON.stringify(s);
    const on = (ev, fn) => this.offs.push(app.on(ev, fn));
    on('display', () => this.applyIfChanged());
    on('docRestored', () => this.applyIfChanged());
    on('docLoaded', () => { this._lens = null; this.apply(); });
    // Preferences' OK and the ViewCube's camera menu put DESIGN's camera and grid back: RENDER's again
    on('prefs', () => { if (!this.active) return; vp.showGrid = false; this.applyCamera(); });
    const ro = new ResizeObserver(() => { if (this.active) { this.applyCamera(); this.renderFrame(this.scene()); } });
    ro.observe(app.ui.canvasWrap);
    this.offs.push(() => ro.disconnect());
    vp.markSceneDirty();
    // the browser shows what RENDER works on: bodies and components, no sketches, construction or origins
    app.browser?.render();
    app.emit('scene', s);
  }

  async deactivate() {
    const app = this.app, vp = this.vp, nav = vp.nav;
    // the in-canvas render is RENDER's: leaving stops it
    app.inCanvas?.stop();
    for (const off of this.offs.splice(0)) { try { off(); } catch { /* gone */ } }
    const fov = nav.prefs.fov;
    this.active = false;
    this.paintBackground(this.scene());
    this.renderFrame(this.scene());
    app.ui.main.closest('#app')?.classList.remove('render-mode');
    const sv = this.saved || {};
    for (const [g, v] of Object.entries(sv.groups || {})) vp.groups[g].visible = v;
    // DESIGN's section cut, if it is still on (a design opened meanwhile may have none)
    vp.renderer.clippingPlanes = app.sectionPlane && sv.clip ? sv.clip : [];
    this.setEdges(app.visualStyle || sv.style || 'shadedEdges');
    app.refreshGhosts?.();
    vp.showGrid = app.prefs.showGrid !== false;
    nav.prefs.camera = app.prefs.camera || sv.camera || 'perspectiveOrtho';
    nav.prefs.fov = app.prefs.fov || sv.fov || 30;
    // the view as RENDER left it, in DESIGN's lens; not moved in RENDER (turned, panned or zoomed): DESIGN's own, exactly
    // (RENDER's lens follows the window, which changes size as the timeline comes and goes)
    const turned = !(sv.q && Math.abs(Math.abs(nav.quaternion().dot(sv.q)) - 1) < 1e-9);
    const zoomed = this._zoomed || this._ownDist == null || Math.abs(nav.dist - this._ownDist) > 1e-9 * Math.max(1, nav.dist);
    const moved = turned || zoomed || !sv.target || nav.target.distanceTo(sv.target) > 1e-9;
    nav.dist = moved ? S.keepFraming(nav.dist, fov, nav.prefs.fov) : sv.dist;
    // Perspective with Ortho Faces: a face view comes back flat. The view not turned in RENDER: as it was on entering;
    // turned: flat only if it ended on a face (as the ViewCube's face views are), else in perspective (as after an orbit).
    if (nav.prefs.camera === 'perspectiveOrtho') nav.orthoNow = turned ? isAxisAligned(nav.forward()) : !!sv.orthoNow;
    else nav.orthoNow = nav.prefs.camera === 'orthographic';
    app.viewcube?.setMenuItemHidden?.('perspectiveOrtho', false);
    app.viewcube?.setCameraMode(nav.prefs.camera);
    vp.setLook(app.lookState());
    nav.changed();
    vp.markSceneDirty();
    app.browser?.render();
  }

  /** The viewport's edge lines for a visual style, without touching DESIGN's setting (app.visualStyle). */
  setEdges(mode) {
    const vp = this.vp;
    vp.visualStyle = mode;
    for (const b of vp.bodies.values()) { b.edges.visible = mode !== 'shaded'; b.mesh.visible = mode !== 'wireframe'; }
    vp.realistic?.shadow.markDirty();
    vp.requestRender();
  }

  // ------------------------------------------------------------------ environments from files
  /** Start reading a file environment's picture (no-op for a recipe or one read already); draws again when it is in. */
  ensureImage(id) {
    if (this.isRecipe(id) || this.images.has(id) || this.loading.has(id)) return this.loading.get(id) || Promise.resolve();
    const p = this.readImage(id)
      .then((image) => { this.remember(id, { image }); if (this.envProblem?.id === id) this.envProblem = null; })
      .catch((e) => { this.remember(id, { error: e.message || String(e) }); this.envProblem = { id, message: e.message || String(e) }; })
      .finally(() => {
        this.loading.delete(id);
        if (this.active && this.scene().environment === id) { this.vp.setLook(this.look()); this.app.emit('scene', this.scene()); }
        this.app.emit('sceneEnvironment', id);
      });
    this.loading.set(id, p);
    return p;
  }
  remember(id, v) {
    this.images.delete(id);
    this.images.set(id, v);
    for (const k of [...this.images.keys()]) if (this.images.size > KEEP_IMAGES && k !== id && k !== this.shownEnv) this.images.delete(k);
  }
  /** Settles once the scene's environment is read (or failed): the AI tool and the tests wait on it. */
  async settled() {
    const id = this.scene().environment;
    await this.ensureImage(id);
  }

  /** A file environment's bytes: a bundled photo (dist/environments) or a file of My Environments. */
  async fileBytes(id) {
    const b = builtinEnvironment(id);
    if (b?.file) {
      const res = await fetch(new URL(`environments/${b.file}`, location.href));
      if (!res.ok) throw new Error(`${b.label} is missing from this copy of AlmostCAD (environments/${b.file})`);
      return new Uint8Array(await res.arrayBuffer());
    }
    const file = myEnvFile(id);
    if (!file) throw new Error(namedEnvironment(id) ? `${environmentLabel(id)} is not in this copy of AlmostCAD` : `"${id}" is not an environment AlmostCAD knows`);
    try {
      return (await host.myEnvironmentRead({ file })).bytes;
    } catch {
      throw new Error(`${myEnvLabel(file)} is not in My Environments on this PC: attach it again (Scene Settings > Environment Library)`);
    }
  }
  async readImage(id) {
    const bytes = await this.fileBytes(id);
    try {
      return normalizeEnvironment(readEnvironment(bytes), ENV_TARGET_UP).image;
    } catch (e) {
      throw new Error(`${environmentLabel(id)} could not be read: ${e.message}`);
    }
  }

  /** My Environments (the list is read again when asked fresh). */
  async myEnvironments({ fresh = false } = {}) {
    if (!fresh && this.myEnvs) return this.myEnvs;
    try {
      const r = await host.myEnvironmentsList();
      this.myEnvs = { folder: r.folder || null, items: (r.items || []).filter((it) => typeof it.file === 'string') };
    } catch (e) {
      this.myEnvs = { folder: null, items: [], error: e.message || String(e) };
    }
    return this.myEnvs;
  }

  /**
   * Attach Custom Environment: a picked .hdr / .exr ({name, bytes}) read first (a damaged or flat picture is refused in
   * words), then kept in My Environments; returns its id. It does not become the scene's environment by itself.
   */
  async attach({ name, bytes }) {
    let image;
    try {
      image = normalizeEnvironment(readEnvironment(bytes), ENV_TARGET_UP).image;
    } catch (e) {
      throw new Error(`${name || 'The picture'} could not be read as an environment: ${e.message}`);
    }
    const r = await host.myEnvironmentAdd({ name, bytes });
    const id = myEnvId(r.file);
    this.remember(id, { image });
    this.thumbs.delete(id);
    if (this.envProblem?.id === id) this.envProblem = null;
    await this.myEnvironments({ fresh: true });
    // the scene already names it (a file deleted, then attached again under its name): the new picture is drawn
    if (this.active && this.scene().environment === id) this.apply();
    this.app.emit('sceneLibrary');
    return { id, file: r.file, folder: r.folder, path: r.path };
  }
  /**
   * Delete a file of My Environments (the Recycle Bin). The scenes that use it keep its name (shown as missing): the
   * scene shown is lit by the default at once, and the library says why.
   */
  async deleteMyEnvironment(file) {
    const r = await host.myEnvironmentDelete({ file });
    const id = myEnvId(file);
    this.images.delete(id);
    this.thumbs.delete(id);
    await this.myEnvironments({ fresh: true });
    if (this.scene().environment === id) {
      if (this.active) this.apply();
      else this.envProblem = { id, message: `${myEnvLabel(file)} is not in My Environments on this PC: attach it again (Scene Settings > Environment Library)` };
    }
    this.app.emit('sceneLibrary');
    return r;
  }

  // ------------------------------------------------------------------ thumbnails
  /** The bundled photos' manifest (thumbnails, sources), read once. */
  async loadManifest() {
    if (this.manifest) return this.manifest;
    try {
      const res = await fetch(new URL('environments/manifest.json', location.href));
      this.manifest = res.ok ? await res.json() : { files: [] };
    } catch {
      this.manifest = { files: [] };
    }
    return this.manifest;
  }
  /** A data URL of an environment's thumbnail, or null when it cannot be drawn yet (then `ready` says when). */
  thumb(id) {
    if (this.thumbs.has(id)) return this.thumbs.get(id);
    const b = builtinEnvironment(id);
    if (b?.recipe && RECIPES[b.recipe]) {
      const url = toDataUrl(thumbnail(generateNormalized(RECIPES[b.recipe], 192, 96)));
      this.thumbs.set(id, url);
      return url;
    }
    return null;
  }
  /** Draw a file environment's thumbnail (the manifest's for a bundled photo; read from the file for My Environments). */
  async thumbAsync(id) {
    if (this.thumbs.has(id)) return this.thumbs.get(id);
    const b = builtinEnvironment(id);
    if (b?.file) {
      const m = await this.loadManifest();
      const hit = (m.files || []).find((f) => f.file === b.file);
      if (hit?.thumb) { this.thumbs.set(id, hit.thumb); return hit.thumb; }
    }
    try {
      let img = this.imageFor(id)?.image;
      if (!img) img = await this.readImage(id);
      const url = toDataUrl(thumbnail(img));
      this.thumbs.set(id, url);
      return url;
    } catch {
      return null;
    }
  }
}

const round2 = (v) => Math.round(v * 100) / 100;
/** A scene kept somewhere (a design's, the saved defaults): an object with fields (a list, or nothing in it, is none). */
const hasFields = (o) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length > 0;

/** RGBA bytes as a PNG data URL (a 2D canvas: the page only). */
function toDataUrl(t) {
  const c = document.createElement('canvas');
  c.width = t.width; c.height = t.height;
  c.getContext('2d').putImageData(new ImageData(t.rgba, t.width, t.height), 0, 0);
  return c.toDataURL('image/png');
}
