// 3D viewport: renderer, scene, cameras, body display, highlights, labels overlay.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { Emitter } from '../core/events.js';
import { Navigator } from './navigation.js';
import { Grid } from './grid.js';
import { RealisticLook } from './realistic.js';
import { appearanceById, materialRecord } from '../render/appearances.js';
import { lookKey, displayColor, displayOpacity } from '../render/appearanceLayers.js';

export const COLORS = {
  body: 0xa9b1ba,
  bodySheet: 0xb4bcc3,
  bodyFrame: 0x7d858d,
  bodyDuct: 0xbcc3c9,
  edge: 0x15191d,
  hoverFace: 0x6db8ff,
  selFace: 0x1e88e5,
  hoverEdge: 0x48a8ff,
  selEdge: 0x0b6fd0,
  preview: 0x7fb4e0,
  previewCut: 0xe0533f,
  trail: 0x7a8794,          // exploded view trail lines: the icon set's mid-tone line colour, reads on both themes
  newPart: 0xf08a24,        // build steps: the parts a step puts on (the icon set's orange, "thing being added")
  // Version History > Compare: what was added, removed and changed between two versions
  versionAdded: 0x3aa655,   // (= --green)
  versionRemoved: 0xe0533f, // (= --red)
  versionChanged: 0xe7b416, // (= --yellow)
  // SHOP workspace: generic machine paint and what the machines work on
  machine: 0x2c4a69,        // machine bodies and frames
  machineDark: 0x222a33,    // bases, covers, rails, cabinets
  machineMove: 0x2f7fc4,    // the moving parts (gantries, heads, rams): the accent blue
  safety: 0xe7b416,         // light-curtain posts, rail edges, pedals (= --yellow)
  stop: 0xe0533f,           // stop buttons (= --red)
  tooling: 0xb3bdc8,        // punches, dies, rolls, blades, electrodes
  stock: 0xcbd4dd,          // sheet stock and parts (galvanized)
  floor: 0x50565e,          // the shop floor slab
  cutGlow: 0xf08a24,        // the torch / beam while it cuts, and the path already cut (the icon set's orange)
  pathTodo: 0x6b7887,       // cuts still to come
  pathRapid: 0x2f8fd8,      // rapid moves (the accent)
  weld: 0x8f7b62,           // weld beads, spots and pins
  // TAKEOFF workspace: the duct systems (supply blue, return green), the takeoff's states
  supply: 0x6f9fd0,         // supply air duct
  return: 0x67b07c,         // return air duct
  exhaust: 0xc7a35a,        // exhaust air duct
  outside: 0x5fb3b3,        // outside air duct
  transfer: 0x9a8fc4,       // transfer duct
  galv: 0xb9c3cd,           // VAV casings, spin-ins, collars: bare galvanized
  joint: 0x3d4a58,          // transverse joints (TDC frames) and the controls box on a VAV
  deviceFace: 0xe9edf1,     // diffuser and grille faces in the ceiling
  deviceCore: 0x4a5561,     // a grille's open core
  flex: 0xd6dbe0,           // flex duct jacket
  unit: 0x8c96a0,           // rooftop units and their curbs
  buildingNow: 0x55c3ff,    // the item the engine is reading now (lit)
  check: 0xe7b416,          // an item with something to check (= --yellow)
  problem: 0xe0533f,        // an item that cannot be built as read (= --red)
  sheetFrame: 0x6b7887,     // the sheet's edge under the takeoff
  roof: 0x8c96a0,           // the patch of roof deck a rooftop unit stands on (see-through)
  // SIMULATION: the frame study's marks
  simSupport: 0x2f8fd8,     // supports and pinned ends (the accent)
  simLoad: 0xe7b416,        // loads (= --yellow)
  simJoint: 0xe8edf2,       // the joints a support or a load can go on (a light dot in a dark ring)
  simMoved: 0xcfe0ff,       // the moved (deformed) shape, dashed
  // --- 0.116.0 m116 --- the solid studies' and generative design's regions and shapes (were literals in sim/ and gen/)
  simPreserve: 0x3aa655,    // preserve regions / bodies (= --green)
  simObstacle: 0xd9483b,    // obstacle regions / bodies (the interference red)
  simStart: 0x2f8fd8,       // generative design's starting shape (the accent)
  simShape: 0x9aa5b1,       // an optimized or generated shape: plain steel
  surfaceBack: 0xd8a46a,    // a surface body's back side: warm, so front and back read apart on both themes
  // INSPECT's analyses (Curvature Map, Draft, Minimum Radius, combs): the icon set's colours, which read on both themes
  analysisBlue: 0x2f8fd8,   // (the accent)
  analysisOrange: 0xf08a24, // (= newPart)
  analysisRed: 0xd9483b,    // (= simObstacle)
  analysisGreen: 0x3aa655,  // (= --green)
  analysisYellow: 0xe7b416, // (= --yellow)
  // FORM's cage (src/form/editor.js): picked in the selection blue, hover lighter, creased edges dark, the smooth surface
  formPicked: 0x2f8fd8,
  formHover: 0x6fb6ee,
  formCrease: 0x1d2833,
  formSurface: 0x9fb6c9,
  // --- end 0.116.0 m116 ---
  // --- c121c --- MANUFACTURE: toolpath leads and plunges, the WCS triad (cuts are cutGlow, rapids pathRapid, stock stock)
  camLead: 0x3aa655,        // leads, links and ramps (= --green)
  camPlunge: 0xe0533f,      // straight plunges (= --red)
  camWcsX: 0xe0533f, camWcsY: 0x3aa655, camWcsZ: 0x2f8fd8,  // the WCS's X, Y, Z (red, green, the accent blue)
  // --- end c121c ---
};

const ZERO = Object.freeze([0, 0, 0]);
const LIFT_UP = new THREE.Vector3();
/** The workspaces' own groups (shown only in their workspace): picked, fitted and clipped like bodies there. */
const WS_GROUPS = ['shop', 'takeoff', 'building', 'cut', 'print', 'cam']; // 'cut': 0.116.0 c116n, the CUT workspace's sheets; 'print': c120m, PRINT's bed; 'cam': c121c, MANUFACTURE's stock and toolpaths (fitted and clipped, never picked: its meshes say noPick)
const GHOST_OPACITY = 0.22;   // bodies outside the active component
const FALLBACK_APPEARANCE = 'metal.steel.satin';
// a MeshPhysicalMaterial's lobes as three.js starts them: an appearance without a lobe gets it back (an edit can take one off)
const PHYSICAL_DEFAULTS = {
  ior: 1.5, clearcoat: 0, clearcoatRoughness: 0, transmission: 0, thickness: 0, sheen: 0, sheenRoughness: 1, iridescence: 0,
  iridescenceIOR: 1.3, specularIntensity: 1, attenuationDistance: Infinity, emissiveIntensity: 1,
};

/** A body's colour: its own (library parts by material), else its kind's. */
export function bodyColor(kind, color) {
  return color ?? (kind === 'sheet' ? COLORS.bodySheet : kind === 'frame' ? COLORS.bodyFrame : kind === 'duct' ? COLORS.bodyDuct : COLORS.body);
}

export class Viewport extends Emitter {
  /**
   * `lateEnvironment` (c119w, AlmostCAD's start): the Performance look's soft room is made when releaseEnvironment()
   * says so, not here (it renders and blurs a small scene, a moment on a slow graphics card, and the window shows first).
   */
  constructor(host, overlay, { lateEnvironment = false } = {}) {
    super();
    this.host = host;
    this.overlay = overlay;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 0);
    this.dom = this.renderer.domElement;
    this.dom.classList.add('main-canvas');
    this.dom.tabIndex = 0;
    host.prepend(this.dom);

    this.scene = new THREE.Scene();
    // the Performance look (Display Settings > Graphics Preset): a soft room, a light from the camera, a sky / ground
    // tint. Quality and Custom swap these for an environment while they are on (src/view/realistic.js).
    this._roomEnv = null;
    if (!lateEnvironment) this.scene.environment = this.roomEnv;
    this.scene.environmentIntensity = 0.55;
    this.persp = new THREE.PerspectiveCamera(30, 1, 0.01, 10000);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -10000, 10000);
    this.headlight = new THREE.DirectionalLight(0xffffff, 0.55);
    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0x6f757c, 0.35);
    this.scene.add(this.hemiLight);
    this.scene.add(this.headlight);
    this.scene.add(this.headlight.target);

    this.groups = {};
    for (const g of ['world', 'shop', 'takeoff', 'building', 'cut', 'print', 'cam', 'construct', 'bodies', 'fold', 'trails', 'sketch', 'overlay', 'preview', 'highlight', 'gizmo']) {
      this.groups[g] = new THREE.Group();
      this.groups[g].name = g;
      this.scene.add(this.groups[g]);
    }
    // the SHOP workspace's floor and machines, the TAKEOFF workspace's sheet and duct: each shown only in its own
    // workspace, where the orbit pivot, zoom to the cursor, fitting and the clip range take it in (userData.box: its
    // extent, kept by the workspace)
    this.groups.shop.visible = false;
    this.groups.takeoff.visible = false;
    this.groups.building.visible = false;
    this.groups.cut.visible = false; // 0.116.0 c116n: the CUT workspace's nested sheets
    this.groups.print.visible = false; // c120m: the PRINT workspace's bed, parts and layers
    this.grid = new Grid();
    this.groups.world.add(this.grid.group);

    this.width = 1; this.height = 1;
    this.nav = new Navigator(this);
    this.bodies = new Map();
    this.labels = new Set();
    this.lineMats = new Set();
    this._needs = true;
    // body edges: fat anti-aliased lines (1.25 px) so outlines read on every view, incl. head-on ortho
    this.edgeMat = new LineMaterial({ color: COLORS.edge, linewidth: 1.25, transparent: true, opacity: 0.92 });
    this.lineMats.add(this.edgeMat);
    // bodies outside the active component fade: their faces and edges at GHOST_OPACITY
    this.edgeMatGhost = new LineMaterial({ color: COLORS.edge, linewidth: 1.25, transparent: true, opacity: GHOST_OPACITY });
    this.lineMats.add(this.edgeMatGhost);
    this.ghost = new Set();
    this.visualStyle = 'shadedEdges';
    this.matCache = new Map();
    // Graphics Preset: 'performance' draws as always; 'quality' / 'custom' through RealisticLook (made on first use)
    this.look = { preset: 'performance' };
    this.realistic = null;
    this.realisticOn = false;
    // the app's appearance layers (src/app/appearance.js): (body) -> the appearance id it shows whole (its own, its
    // component's, the top level's, else its default); (body) -> the one set on it that way (null: its default, which the
    // plain look shows as the body's own colour); (id) -> the record. Faces of their own: b.faceApps (setFaceAppearances)
    this.appearanceOf = null;
    this.appearanceOverrideOf = null;
    this.appearanceRecord = null;
    this.hl = { hover: null, sel: [], problem: [] };
    this.showGrid = true;
    // exploded view: offsets per body (inches, fully apart) shown at amount t; see setExplode
    this.explode = { offsets: {}, t: 0, trails: false };

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(host);
    this.resize();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  resize() {
    const r = this.host.getBoundingClientRect();
    this.width = Math.max(1, Math.round(r.width));
    this.height = Math.max(1, Math.round(r.height));
    this.renderer.setSize(this.width, this.height, false);
    for (const m of this.lineMats) m.resolution.set(this.width, this.height);
    this.nav.applyToCameras();
    this.requestRender();
  }

  requestRender() { this._needs = true; }
  /** Scene extent changed (bodies / sketches): recompute clip range on the next frame. */
  markSceneDirty() { this._sceneDirty = true; this._needs = true; this.realistic?.shadow.markDirty(); }

  /**
   * The look (Display Settings): {preset: 'performance' | 'quality' | 'custom', environment, effects}. Performance is
   * the plain look; the others light the design with an environment and draw bodies in their appearances. forMoment:
   * Performance only for a moment (a printed picture), so Quality's GPU targets are kept for the way back.
   */
  setLook(look, { forMoment = false } = {}) {
    // 'render': the RENDER workspace's scene (Scene Settings), drawn by the same realistic look
    const on = look.preset === 'quality' || look.preset === 'custom' || look.preset === 'render';
    this.look = { ...look };
    if (on) {
      this.realistic ??= new RealisticLook(this);
      this.realistic.apply(look);
    } else if (this.realisticOn) this.realistic.release({ keep: forMoment });
    if (on !== this.realisticOn) {
      this.realisticOn = on;
      for (const b of this.bodies.values()) { b.look = null; this.styleBody(b); }
    }
    this.markSceneDirty();
  }
  onViewChanged() { this.emit('view'); }

  /** The Performance look's soft room (made the first time it is asked for). */
  get roomEnv() {
    if (!this._roomEnv) this._roomEnv = new THREE.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    return this._roomEnv;
  }

  /** (c119w) A late environment (constructor's `lateEnvironment`): made now, unless a look has put its own. */
  releaseEnvironment() {
    if (!this.scene.environment) this.scene.environment = this.roomEnv;
    this.requestRender();
  }

  _loop() {
    requestAnimationFrame(this._loop);
    if (!this._needs) return;
    this._needs = false;
    this.render();
  }

  render() {
    if (this._sceneDirty) { this._sceneDirty = false; this.updateSceneSphere(); this.nav.applyToCameras(); }
    const cam = this.nav.camera;
    this.headlight.position.copy(cam.position);
    const f = this.nav.forward();
    this.headlight.target.position.copy(cam.position).addScaledVector(f, 10).add(new THREE.Vector3(0, 0, -2));
    this.grid.update(this.nav);
    this.grid.group.visible = this.showGrid;
    this.emit('beforeRender', cam);
    if (this.realisticOn) this.realistic.render(this.scene, cam);
    else this.renderer.render(this.scene, cam);
    this.updateLabels();
    this.emit('afterRender', cam);
  }

  // ---------------------------------------------------------------- coordinate helpers
  toScreen(v) {
    const p = new THREE.Vector3(v.x ?? v[0], v.y ?? v[1], v.z ?? v[2]).project(this.nav.camera);
    return { x: (p.x * 0.5 + 0.5) * this.width, y: (-p.y * 0.5 + 0.5) * this.height, z: p.z };
  }
  ray(x, y) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.nav.camera);
    return rc.ray;
  }
  raycaster(x, y) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.nav.camera);
    rc.params.Line.threshold = 0;
    return rc;
  }
  /** First hit point on visible body meshes. */
  raycastPoint(x, y) {
    const rc = this.raycaster(x, y);
    const meshes = [];
    // bodies put away with their whole group (the flat pattern, the SHOP floor) are not under the cursor
    if (this.groups.bodies.visible) for (const b of this.bodies.values()) if (b.mesh.visible && b.group.visible) meshes.push(b.mesh);
    this.groups.preview.traverse((o) => { if (o.isMesh && o.visible) meshes.push(o); });
    for (const g of WS_GROUPS) if (this.groups[g].visible) this.groups[g].traverseVisible((o) => { if (o.isMesh && !o.userData.noPick) meshes.push(o); });
    const hits = rc.intersectObjects(meshes, false);
    return hits.length ? hits[0].point.clone() : null;
  }
  /** Intersection with the plane through `point` facing the camera. */
  planePoint(x, y, point) {
    const ray = this.ray(x, y);
    const n = this.nav.forward();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, point);
    const out = new THREE.Vector3();
    return ray.intersectPlane(plane, out) ? out : point.clone();
  }
  /** Intersection with an arbitrary plane (frame: o, n). */
  framePoint(x, y, frame) {
    const ray = this.ray(x, y);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...frame.n), new THREE.Vector3(...frame.o));
    const out = new THREE.Vector3();
    return ray.intersectPlane(plane, out) ? out : null;
  }

  // ---------------------------------------------------------------- materials
  bodyMaterial(kind, color) {
    const key = `${kind}:${color ?? ''}`;
    if (!this.matCache.has(key)) {
      const c = bodyColor(kind, color);
      this.matCache.set(key, new THREE.MeshStandardMaterial({
        color: c, metalness: kind === 'frame' ? 0.3 : 0.18, roughness: kind === 'duct' ? 0.45 : 0.55,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2, side: THREE.DoubleSide,
      }));
    }
    return this.matCache.get(key);
  }
  lineMaterial(color, width, opts = {}) {
    const m = new LineMaterial({ color, linewidth: width, transparent: true, depthTest: opts.depthTest ?? true, dashed: !!opts.dashed, dashSize: opts.dashSize ?? 0.3, gapSize: opts.gapSize ?? 0.2, opacity: opts.opacity ?? 1 });
    m.resolution.set(this.width, this.height);
    this.lineMats.add(m);
    return m;
  }
  fatLines(positions, color, width, opts) {
    const g = new LineSegmentsGeometry();
    g.setPositions(positions);
    const l = new LineSegments2(g, this.lineMaterial(color, width, opts));
    if (opts?.dashed) l.computeLineDistances();
    l.renderOrder = opts?.renderOrder ?? 5;
    return l;
  }
  disposeObject(o) {
    o.traverse?.((c) => {
      if (!c.userData?.sharedGeo) c.geometry?.dispose?.();
      // a body with faces of their own draws with a list of the shared materials: none of them is its own
      for (const m of Array.isArray(c.material) ? c.material : [c.material]) {
        if (!m) continue;
        if (m.isLineMaterial) this.lineMats.delete(m);
        if (!this.isSharedMat(m)) m.dispose?.();
      }
    });
  }
  isSharedMat(m) { return m === this.edgeMat || m === this.edgeMatGhost || [...this.matCache.values()].includes(m); }

  /** An appearance's record (the app's: the design's copy, else the library's; a missing one: the satin steel). */
  recordFor(id) { return this.appearanceRecord?.(id) || appearanceById(id) || appearanceById(FALLBACK_APPEARANCE); }

  /**
   * An appearance in the Quality / Custom look: one physical material per appearance (and per ghost), shared by every
   * body and face showing it. An edit to the appearance changes that material in place, so all of them follow at once.
   * Lengths in the record are inches, the viewport's own unit. Anisotropy waits for texture coordinates (Texture Map
   * Controls): without them it has no direction.
   */
  appearanceMaterial(id, ghost = false) {
    const rec = this.recordFor(id);
    const key = `app:${id}${ghost ? ':ghost' : ''}`;
    let m = this.matCache.get(key);
    if (!m) {
      m = new THREE.MeshPhysicalMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2, side: THREE.DoubleSide });
      m.userData.appearance = id;
      this.matCache.set(key, m);
    }
    const look = lookKey(rec);
    if (m.userData.look !== look) {
      const r = materialRecord(rec, 1);
      m.color.set(r.color);
      m.metalness = r.metalness;
      m.roughness = r.roughness;
      for (const [k, v] of Object.entries(PHYSICAL_DEFAULTS)) m[k] = r[k] !== undefined ? r[k] : v;
      m.sheenColor.set(r.sheenColor || '#000000');
      m.attenuationColor.set(r.attenuationColor || '#ffffff');
      m.emissive.set(r.emissive || '#000000');
      const op = Math.min(r.opacity ?? 1, ghost ? GHOST_OPACITY : 1);
      m.transparent = op < 1; m.opacity = op; m.depthWrite = op >= 1;
      m.needsUpdate = true;   // a lobe switched on or off, or see-through now: the shader is picked again
      m.userData.look = look;
    }
    return m;
  }

  /**
   * An appearance set on a body or face, in the Performance look: the plain shading of the body's kind in the
   * appearance's plain colour (displayColor: metals a little darker), glass see-through. Changed in place by an edit.
   */
  perfMaterial(id, kind, ghost = false) {
    const rec = this.recordFor(id);
    const key = `perf:${id}:${kind}${ghost ? ':ghost' : ''}`;
    let m = this.matCache.get(key);
    if (!m) { m = this.bodyMaterial(kind, null).clone(); m.userData = { appearance: id }; this.matCache.set(key, m); }
    const color = displayColor(rec), op = Math.min(displayOpacity(rec), ghost ? GHOST_OPACITY : 1);
    // Self Illumination glows in the plain look too (its own colour, up to full strength)
    const glow = rec?.emissive && /^#[0-9a-f]{6}$/i.test(rec.emissive) ? rec.emissive : null;
    const glowK = glow ? Math.min(1, Math.max(0, rec.emissiveIntensity ?? 1)) : 0;
    const look = `${color}:${op}:${glow}:${glowK}`;
    if (m.userData.look !== look) {
      m.color.set(color);
      if (m.emissive) { m.emissive.set(glow || '#000000'); m.emissiveIntensity = glow ? glowK : 1; }
      m.transparent = op < 1; m.opacity = op; m.depthWrite = op >= 1;
      m.needsUpdate = true;
      m.userData.look = look;
    }
    return m;
  }

  /** Bodies' appearances changed (applied, taken off, the active look): each body picks its materials again. */
  restyleBodies() {
    for (const b of this.bodies.values()) { b.look = null; this.styleBody(b); }
    this.realistic?.shadow.markDirty();
    this.requestRender();
  }
  /** The faces of a body with appearances of their own: Map face index -> appearance id (null: none). */
  setFaceAppearances(id, map) {
    const b = this.bodies.get(id);
    if (!b) return;
    const next = map && map.size ? map : null;
    const same = (!next && !b.faceApps) || (next && b.faceApps && next.size === b.faceApps.size && [...next].every(([f, a]) => b.faceApps.get(f) === a));
    if (same) return;
    b.faceApps = next;
    b.look = null;
    this.styleBody(b);
    this.requestRender();
  }

  // ---------------------------------------------------------------- bodies
  /** Replace displayed bodies. list: [{id, kind, mesh:{positions,...}, name, visible, color}] */
  setBodies(list, { keep = false } = {}) {
    const seen = new Set();
    for (const b of list) {
      seen.add(b.id);
      const old = this.bodies.get(b.id);
      if (old) { this.groups.bodies.remove(old.group); this.disposeObject(old.group); }
      if (!b.mesh) continue;
      const nb = this.makeBody(b);
      this.bodies.set(b.id, nb);
      this.placeBody(nb);
      this.groups.bodies.add(nb.group);
    }
    if (!keep) {
      for (const [id, old] of this.bodies) {
        if (!seen.has(id)) { this.groups.bodies.remove(old.group); this.disposeObject(old.group); this.bodies.delete(id); }
      }
    }
    this.refreshHighlights();
    this.markSceneDirty();
  }

  makeBody(b) {
    const d = b.mesh;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(d.normals, 3));
    geo.setIndex(new THREE.BufferAttribute(d.indices, 1));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const mesh = new THREE.Mesh(geo, this.bodyMaterial(b.kind, b.color));
    mesh.userData = { bodyId: b.id, kind: 'body' };
    let edges;
    if (d.edgePositions.length >= 6) {
      const eg = new LineSegmentsGeometry();
      eg.setPositions(d.edgePositions);
      edges = new LineSegments2(eg, this.edgeMat);
      edges.renderOrder = 1;
    } else edges = new THREE.Group();
    edges.userData = { bodyId: b.id, kind: 'edges', noPick: true };
    edges.visible = this.visualStyle !== 'shaded';
    mesh.visible = this.visualStyle !== 'wireframe';
    const group = new THREE.Group();
    group.add(mesh, edges);
    group.visible = b.visible !== false;
    // triangle -> face lookup table
    const triFace = new Int32Array(d.indices.length / 3).fill(-1);
    const fr = d.faceRanges;
    for (let fi = 0; fi < fr.length / 2; fi++) {
      const s = fr[fi * 2], c = fr[fi * 2 + 1];
      if (s < 0) continue;
      for (let t = s / 3; t < (s + c) / 3; t++) triFace[t] = fi;
    }
    // baseColor: the look the body has of itself (a library part's finish), shown again when its material is taken off
    return { id: b.id, kind: b.kind, color: b.color, baseColor: b.baseColor !== undefined ? b.baseColor : b.color, meta: b.meta, axis: b.axis || null, data: d, mesh, edges, group, triFace, name: b.name, visible: b.visible !== false };
  }

  setBodyVisible(id, v) {
    const b = this.bodies.get(id);
    if (b) {
      b.visible = v;
      this.styleBody(b);
      this.realistic?.shadow.markDirty();
      if (this.explode.trails && this.explode.t > 0) this.drawTrails(); // a hidden body's trail goes with it
      this.requestRender();
      this.emit('visibility', { id, visible: v });
    }
  }
  /** A body material faded for bodies outside the active component (shared per kind and colour). */
  ghostMaterial(kind, color) {
    const key = `ghost:${kind}:${color ?? ''}`;
    if (!this.matCache.has(key)) {
      const m = this.bodyMaterial(kind, color).clone();
      m.transparent = true; m.opacity = GHOST_OPACITY; m.depthWrite = false;
      this.matCache.set(key, m);
    }
    return this.matCache.get(key);
  }
  /** The bodies drawn faded (outside the active component); they stay pickable. */
  setGhosted(ids) {
    this.ghost = new Set(ids);
    for (const b of this.bodies.values()) this.styleBody(b);
    this.realistic?.shadow.markDirty();   // faded bodies cast no ground shadow
    this.requestRender();
  }

  /** Bounding box of visible content. */
  /** Bounding sphere of everything in the scene (bodies + sketches + construction + grid area); drives clip planes. */
  updateSceneSphere() {
    const box = this.contentBox(true);
    box.expandByPoint(new THREE.Vector3(0, 0, 0));
    const s = box.getBoundingSphere(new THREE.Sphere());
    this.sceneSphere = { center: s.center, radius: Math.max(s.radius, 12) };
  }
  contentBox(includeSketch = true) {
    const box = new THREE.Box3();
    if (this.groups.bodies.visible) {
      for (const b of this.bodies.values()) {
        if (!b.group.visible || !b.mesh.geometry.boundingBox) continue;
        const o = this.bodyOffset(b.id);
        box.union(o === ZERO ? b.mesh.geometry.boundingBox : b.mesh.geometry.boundingBox.clone().translate(new THREE.Vector3(o[0], o[1], o[2])));
      }
    }
    for (const g of WS_GROUPS) {
      const grp = this.groups[g];
      if (!grp.visible) continue;
      const sb = grp.userData.box;
      if (sb) box.union(sb);
      else { grp.updateMatrixWorld(true); box.union(new THREE.Box3().setFromObject(grp, false)); }
    }
    if (this.groups.overlay.children.length) {
      this.groups.overlay.updateMatrixWorld(true);
      const ob = new THREE.Box3().setFromObject(this.groups.overlay, false);
      if (!ob.isEmpty()) box.union(ob);
    }
    if (includeSketch) {
      // a group put away whole (the SHOP floor hides the design's sketches and construction) takes no room
      if (this.groups.sketch.visible) {
        this.groups.sketch.updateMatrixWorld(true);
        const sb = new THREE.Box3().setFromObject(this.groups.sketch, false);
        if (!sb.isEmpty()) box.union(sb);
      }
      const cb = new THREE.Box3();
      if (this.groups.construct.visible) for (const c of this.groups.construct.children) if (c.visible && !c.userData.noFit) cb.expandByObject(c);
      if (!cb.isEmpty()) box.union(cb);
    }
    return box;
  }
  fitAll() {
    const box = this.contentBox();
    if (box.isEmpty()) { this.nav.fitSphere(new THREE.Vector3(0, 0, 0), 12); return; }
    const s = box.getBoundingSphere(new THREE.Sphere());
    this.nav.fitSphere(s.center, Math.max(s.radius, 0.5));
  }
  fitBox(box) {
    if (box.isEmpty()) return;
    const s = box.getBoundingSphere(new THREE.Sphere());
    this.nav.fitSphere(s.center, Math.max(s.radius, 0.25));
  }

  // ---------------------------------------------------------------- highlighting
  /** item: {kind:'face'|'edge'|'vertex'|'body', bodyId, i}, or a list of them (a component's bodies), or null. */
  setHover(item) { this.hl.hover = Array.isArray(item) ? (item.length ? item : null) : item; this.refreshHighlights(); }
  setSelected(items) { this.hl.sel = items || []; this.refreshHighlights(); }
  /**
   * Picks a command could not use, drawn in the problem red over the selection: a fillet's edges that broke it. [] = none.
   */
  setProblem(items) {
    const next = items || [];
    if (!next.length && !this.hl.problem.length) return;
    this.hl.problem = next;
    this.refreshHighlights();
  }

  refreshHighlights() {
    const g = this.groups.highlight;
    for (const c of [...g.children]) { g.remove(c); this.disposeObject(c); }
    const add = (it, hover, problem = false) => {
      if (!it) return;
      const b = this.bodies.get(it.bodyId);
      if (!b || !b.group.visible) return;
      // drawn where the body is shown (pulled apart in an exploded view); the item keeps model coordinates
      const off = this.bodyOffset(b.id);
      const at = (o) => { o.userData.hlBody = b.id; o.position.set(off[0], off[1], off[2]); g.add(o); };
      if (it.kind === 'face') {
        const s = b.data.faceRanges[it.i * 2], c = b.data.faceRanges[it.i * 2 + 1];
        if (s < 0) return;
        const geo = subGeometry(b.data, s, c);
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: problem ? COLORS.problem : hover ? COLORS.hoverFace : COLORS.selFace, transparent: true, opacity: hover ? 0.42 : 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, side: THREE.DoubleSide }));
        m.renderOrder = problem ? 7 : 6;
        m.userData.noPick = true;
        at(m);
      } else if (it.kind === 'edge') {
        const s = b.data.edgeRanges[it.i * 2], c = b.data.edgeRanges[it.i * 2 + 1];
        if (s < 0) return;
        const pos = b.data.edgePositions.slice(s * 3, (s + c) * 3);
        const l = this.fatLines(pos, problem ? COLORS.problem : hover ? COLORS.hoverEdge : COLORS.selEdge, 3.2, { depthTest: false, renderOrder: problem ? 9 : 8 });
        l.userData.noPick = true;
        if (problem) l.userData.problem = true;
        at(l);
      } else if (it.kind === 'vertex') {
        const p = it.p;
        const sp = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: hover ? COLORS.hoverEdge : COLORS.selEdge, depthTest: false }));
        sp.position.set(p[0] + off[0], p[1] + off[1], p[2] + off[2]);
        const s = this.nav.worldPerPixel(sp.position) * 4.5;
        sp.scale.setScalar(s);
        sp.renderOrder = 9;
        sp.userData = { noPick: true, hlBody: b.id, hlAt: [p[0], p[1], p[2]] };
        g.add(sp);
      } else if (it.kind === 'body') {
        if (!hover && this.outlineBodies) {
          // its edges only: the body's own colour shows through (Physical Material shows the picked bodies in it)
          const l = this.fatLines(b.data.edgePositions, COLORS.selEdge, 2.4, { renderOrder: 8 });
          l.userData.noPick = true;
          at(l);
          return;
        }
        // the body's own triangles drawn over it (shared, not copied: a big part lights up at once)
        const m = new THREE.Mesh(b.mesh.geometry, new THREE.MeshBasicMaterial({ color: hover ? COLORS.hoverFace : COLORS.selFace, transparent: true, opacity: hover ? 0.3 : 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, side: THREE.DoubleSide }));
        m.renderOrder = 6;
        m.userData = { noPick: true, sharedGeo: true };
        m.raycast = () => {};
        at(m);
      }
    };
    const bad = this.hl.problem;
    for (const it of this.hl.sel) if (!bad.some((p) => sameItem(p, it))) add(it, false);
    const hov = this.hl.hover ? (Array.isArray(this.hl.hover) ? this.hl.hover : [this.hl.hover]) : [];
    for (const it of hov) if (!this.hl.sel.some((s) => sameItem(s, it)) && !bad.some((p) => sameItem(p, it))) add(it, true);
    for (const it of bad) add(it, false, true);
    this.requestRender();
  }

  // ---------------------------------------------------------------- exploded view
  /**
   * Show the bodies pulled apart: offsets {bodyId: [dx, dy, dz]} (inches, fully apart) at amount t (0 = assembled,
   * 1 = fully apart), with dashed trail lines from where each piece sits to where it is shown. Everything else keeps
   * model coordinates: picking takes the offset off, highlights, labels, followers and fits put it on.
   */
  setExplode(offsets, t, { trails = false } = {}) {
    this.explode = { offsets: offsets || {}, t: Math.max(0, Math.min(1, Number(t) || 0)), trails: !!trails };
    for (const b of this.bodies.values()) this.placeBody(b);
    for (const c of this.groups.overlay.children) this.placeFollower(c);
    // highlights move with their bodies (rebuilt only when the selection changes)
    for (const c of this.groups.highlight.children) {
      const id = c.userData.hlBody;
      if (id === undefined) continue;
      const o = this.bodyOffset(id), a = c.userData.hlAt || ZERO;
      c.position.set(a[0] + o[0], a[1] + o[1], a[2] + o[2]);
    }
    this.drawTrails();
    this.markSceneDirty();
  }
  /**
   * Where a body is shown from where it sits: [dx, dy, dz] (the shared ZERO when it is in place) — pulled apart in an
   * exploded view, and / or dragged by Component Drag and not captured yet (posOffsets).
   */
  bodyOffset(id) {
    const e = this.explode;
    const o = e.t > 0 ? e.offsets[id] : null;
    const q = this.posOffsets?.get(id);
    if (!q) return o && (o[0] || o[1] || o[2]) ? [o[0] * e.t, o[1] * e.t, o[2] * e.t] : ZERO;
    return o ? [o[0] * e.t + q[0], o[1] * e.t + q[1], o[2] * e.t + q[2]] : q;
  }
  /** Bodies shown moved by a component drag not captured yet: {bodyId: [dx, dy, dz]} (a Map), or null for none. */
  setPosOffsets(map) {
    this.posOffsets = map && map.size ? map : null;
    for (const b of this.bodies.values()) this.placeBody(b);
    for (const c of this.groups.overlay.children) this.placeFollower(c);
    for (const c of this.groups.highlight.children) {
      const id = c.userData.hlBody;
      if (id === undefined) continue;
      const o = this.bodyOffset(id), a = c.userData.hlAt || ZERO;
      c.position.set(a[0] + o[0], a[1] + o[1], a[2] + o[2]);
    }
    this.markSceneDirty();
  }
  placeBody(b) {
    const o = this.bodyOffset(b.id);
    b.group.position.set(o[0], o[1], o[2]);
    this.posePlace?.(b, o);   // (0.113.0 c115r) a storyboard's move and turn on top
    b.group.updateMatrixWorld(true);
    this.styleBody(b);
  }

  /**
   * Build step view (the step player and the build sheets): `hide` = bodies not put on yet, `tint` = the parts the step
   * puts on (drawn orange). null = off. A body hidden in the browser stays hidden either way.
   */
  setStepView(view) {
    this.stepView = view ? { hide: new Set(view.hide || []), tint: new Set(view.tint || []) } : null;
    for (const b of this.bodies.values()) this.styleBody(b);
    this.drawTrails();
    this.refreshHighlights();
    this.markSceneDirty();
  }
  /** Show a body in another colour (its physical material, or back to its own look with its base colour). */
  setBodyColor(id, color) {
    const b = this.bodies.get(id);
    if (!b || b.color === color) return;
    b.color = color;
    b.look = null; // styleBody picks the material again
    this.styleBody(b);
    this.requestRender();
  }

  /** The sheet metal bodies the fold view draws folding (motion/folder.js): hidden while it does. */
  setFoldHide(ids) {
    const next = ids && ids.size ? ids : null;
    const was = this.foldHide;
    if (!next && !was) return;
    if (next && was && next.size === was.size && [...next].every((id) => was.has(id))) return;
    this.foldHide = next;
    for (const b of this.bodies.values()) this.styleBody(b);
    this.markSceneDirty();
  }

  styleBody(b) {
    const sv = this.stepView;
    // a body a command's preview stands in for stays hidden until the preview goes; so does one the fold view draws
    const shown = b.visible !== false && !b.previewHidden && !(sv && sv.hide.has(b.id)) && !(this.foldHide && this.foldHide.has(b.id)) && !(this.animHide && this.animHide.has(b.id));
    if (shown !== b.group.visible) this.realistic?.shadow.markDirty();
    b.group.visible = shown;
    const tint = !!(sv && sv.tint.has(b.id));
    const ghost = !tint && this.ghost.has(b.id);
    const real = this.realisticOn;
    const look = `${tint ? 'tint' : ghost ? 'ghost' : 'plain'}${real ? ':real' : ''}`;
    // a look of null (its colour or appearance changed: a physical material, an appearance, undo) picks the materials again
    if (look !== b.look) {
      b.look = look;
      let base;
      if (tint) base = this.bodyMaterial('new', COLORS.newPart);
      else if (real) base = this.appearanceMaterial(this.appearanceOf?.(b) || FALLBACK_APPEARANCE, ghost);
      else {
        // the plain look: an appearance set on the body (or its component, or the top level) shows in its plain colour;
        // else the body's own colour (its physical material's) as always
        const set = this.appearanceOverrideOf?.(b);
        base = set ? this.perfMaterial(set, b.kind, ghost) : ghost ? this.ghostMaterial(b.kind, b.color) : this.bodyMaterial(b.kind, b.color);
      }
      this.setFaceMaterials(b, base, tint ? null : b.faceApps, ghost, real);
      if (b.edges.isLineSegments2) b.edges.material = ghost ? this.edgeMatGhost : this.edgeMat;
      this.fadeBody?.(b);   // (0.113.0 c115r) a storyboard's fade
    }
  }
  /**
   * Faces with appearances of their own: the body's triangles in runs (geometry groups), each run drawn with its face's
   * appearance, the rest with the body's (material list slot 0). No such faces: one material, no groups.
   */
  setFaceMaterials(b, base, faceApps, ghost, real) {
    const geo = b.mesh.geometry;
    if (!faceApps || !faceApps.size) {
      if (geo.groups.length) geo.clearGroups();
      b.mesh.material = base;
      return;
    }
    const mats = [base];
    const slot = new Map();
    const slotOf = (id) => {
      let k = slot.get(id);
      if (k === undefined) { k = mats.length; slot.set(id, k); mats.push(real ? this.appearanceMaterial(id, ghost) : this.perfMaterial(id, b.kind, ghost)); }
      return k;
    };
    geo.clearGroups();
    const tf = b.triFace, n = tf.length;
    let start = 0, cur = -1;
    for (let t = 0; t <= n; t++) {
      const k = t < n ? (faceApps.has(tf[t]) ? slotOf(faceApps.get(tf[t])) : 0) : -1;
      if (k !== cur) { if (cur >= 0) geo.addGroup(start * 3, (t - start) * 3, cur); start = t; cur = k; }
    }
    b.mesh.material = mats;
  }
  /** An overlay object drawn in a body's model coordinates (duct end outlines, bend lines) moves with that body. */
  follow(obj, bodyId) {
    obj.userData.followBody = bodyId;
    this.placeFollower(obj);
    return obj;
  }
  placeFollower(obj) {
    const id = obj.userData.followBody;
    if (id === undefined) return;
    const o = this.bodyOffset(id);
    obj.position.set(o[0], o[1], o[2]);
    obj.updateMatrixWorld(true);
  }
  /**
   * Trail lines: one dashed line per piece that moved, from the middle of where it sits to the middle of where it is
   * shown (bodies moved by the same amount that touch, like the members of one frame, are one piece).
   */
  drawTrails() {
    const g = this.groups.trails;
    for (const c of [...g.children]) { g.remove(c); this.disposeObject(c); }
    const e = this.explode;
    if (!e.trails || !(e.t > 0)) return;
    const moved = [];
    for (const b of this.bodies.values()) {
      const o = this.bodyOffset(b.id);
      if (o === ZERO || !b.group.visible || !b.mesh.geometry.boundingBox) continue;
      moved.push({ o, box: b.mesh.geometry.boundingBox, key: o.map((v) => Math.round(v * 1000)).join(',') });
    }
    if (!moved.length) return;
    // pieces: same offset and touching boxes
    const parent = moved.map((_, i) => i);
    const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    for (let i = 0; i < moved.length; i++) {
      for (let j = i + 1; j < moved.length; j++) {
        if (moved[i].key !== moved[j].key) continue;
        const a = moved[i].box.clone().expandByScalar(0.02);
        if (a.intersectsBox(moved[j].box)) parent[root(j)] = root(i);
      }
    }
    const pieces = new Map();
    for (let i = 0; i < moved.length; i++) {
      const r = root(i);
      if (!pieces.has(r)) pieces.set(r, { o: moved[i].o, box: new THREE.Box3() });
      pieces.get(r).box.union(moved[i].box);
    }
    const all = this.contentBox(false);
    const ext = all.isEmpty() ? 12 : all.getSize(new THREE.Vector3()).length();
    const dash = Math.min(2, Math.max(0.04, ext / 90));
    const pos = [];
    for (const { o, box } of pieces.values()) {
      const c = box.getCenter(new THREE.Vector3());
      pos.push(c.x, c.y, c.z, c.x + o[0], c.y + o[1], c.z + o[2]);
    }
    const l = this.fatLines(pos, COLORS.trail, 1.4, { dashed: true, dashSize: dash, gapSize: dash * 0.7, renderOrder: 3 });
    l.userData.noPick = true;
    g.add(l);
  }

  // ---------------------------------------------------------------- labels (HTML overlay anchored to 3D points)
  /** opts: dx / dy (pixels), bodyId (a point on that body: the label moves with it in an exploded view). */
  addLabel(el, pos, opts = {}) {
    // lift: a world distance the label sits above its point on screen (a ring's radius: the tag beside its ring, not on it)
    const rec = { el, pos: pos.clone ? pos.clone() : new THREE.Vector3(...pos), dx: opts.dx || 0, dy: opts.dy || 0, lift: opts.lift || 0, hideBehind: !!opts.hideBehind, bodyId: opts.bodyId ?? null };
    // placed right away: a label rebuilt between the two clicks of a double-click must already be under the pointer
    this.placeLabel(rec);
    this.overlay.append(el);
    this.labels.add(rec);
    this.requestRender();
    return {
      set: (p) => { rec.pos.copy(p.clone ? p : new THREE.Vector3(...p)); this.requestRender(); },
      remove: () => { el.remove(); this.labels.delete(rec); },
      rec,
    };
  }
  placeLabel(rec) {
    const o = rec.bodyId !== null ? this.bodyOffset(rec.bodyId) : ZERO;
    const p = o === ZERO ? [rec.pos.x, rec.pos.y, rec.pos.z] : [rec.pos.x + o[0], rec.pos.y + o[1], rec.pos.z + o[2]];
    const s = this.toScreen(p);
    if (s.z > 1 || s.z < -1) { rec.el.style.display = 'none'; return; }
    let dy = rec.dy;
    if (rec.lift) {
      // the lift measured on screen along the camera's up (whatever the zoom and the orbit)
      const up = LIFT_UP.set(0, 1, 0).applyQuaternion(this.nav.camera.quaternion);
      const q = this.toScreen([p[0] + up.x * rec.lift, p[1] + up.y * rec.lift, p[2] + up.z * rec.lift]);
      dy -= Math.hypot(q.x - s.x, q.y - s.y) + 4;
    }
    rec.el.style.display = '';
    rec.el.style.left = `${s.x + rec.dx}px`;
    rec.el.style.top = `${s.y + dy}px`;
  }
  updateLabels() {
    for (const rec of this.labels) this.placeLabel(rec);
  }

  /** Green orbit-pivot dot. */
  showPivot(p) {
    if (!this._pivotEl) { this._pivotEl = document.createElement('div'); this._pivotEl.className = 'pivot-dot'; }
    this._pivotLabel?.remove();
    this._pivotLabel = this.addLabel(this._pivotEl, p);
  }
  hidePivot() { this._pivotLabel?.remove(); this._pivotLabel = null; }

  setTheme(theme) {
    this.theme = theme;   // what draws its own colours by theme (the Move handle's centre ball) reads it
    this.grid.setTheme(theme);
    this.edgeMat.color.set(theme === 'light' ? 0x111418 : 0x101316);
    this.edgeMatGhost.color.copy(this.edgeMat.color);
    this.requestRender();
  }

  /** PNG snapshot of the canvas. */
  snapshot() {
    this.render();
    return this.dom.toDataURL('image/png');
  }
}

export function sameItem(a, b) {
  if (!a || !b) return false;
  return a.kind === b.kind && a.bodyId === b.bodyId && a.i === b.i && a.key === b.key;
}

/** Compact geometry holding only the vertices used by indices[s, s+c). */
function subGeometry(d, s, c) {
  const map = new Map();
  const idx = new Uint32Array(c);
  const pos = [], nor = [];
  for (let k = 0; k < c; k++) {
    const v = d.indices[s + k];
    let n = map.get(v);
    if (n === undefined) {
      n = pos.length / 3;
      map.set(v, n);
      pos.push(d.positions[v * 3], d.positions[v * 3 + 1], d.positions[v * 3 + 2]);
      nor.push(d.normals[v * 3], d.normals[v * 3 + 1], d.normals[v * 3 + 2]);
    }
    idx[k] = n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
