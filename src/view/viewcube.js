/**
 * JDCAD ViewCube - navigation cube for a Z-up world.
 *
 *   const vc = new ViewCube(container, {
 *     size: 110, theme: 'dark',
 *     onView(dir, up, kind) {},  // dir = unit vector target -> camera, up = THREE.Vector3, kind 'face'|'edge'|'corner'
 *     onHome() {},               // house button (upper-left, shown on hover)
 *     onRoll(deg) {},            // +90 = image turns clockwise on screen, -90 = counter-clockwise (face views only)
 *     onMenu(action) {},         // 'goHome' | 'orthographic' | 'perspective' | 'perspectiveOrtho' | 'setHome' | 'resetHome'
 *     onOrbit(dxPx, dyPx) {},    // optional: dragging on the cube reports incremental pixel deltas
 *   });
 *   vc.update(camera.quaternion);   // every frame (world rotation of the main camera); re-renders only on change
 *   vc.setTheme('light'); vc.setCameraMode('perspectiveOrtho'); vc.dispose();
 *
 * World is Z-up: TOP +Z, BOTTOM -Z, FRONT -Y (front view looks from -Y toward +Y), BACK +Y, RIGHT +X, LEFT -X.
 * The widget is absolutely positioned at the top-right of `container` (the caller places the container over
 * the 3D canvas). It owns a small transparent WebGL canvas plus DOM overlays and stops pointer events from
 * reaching the viewport underneath.
 */
import * as THREE from 'three';

const DEG = Math.PI / 180;
const FACE_VIEW_COS = Math.cos(0.5 * DEG);  // main camera within 0.5 deg of an axis = "face view"
const SAME_AXIS_COS = Math.cos(5 * DEG);    // TOP/BOTTOM click while already looking down that axis keeps the up
const CELL = 0.2;                           // edge/corner cell width as a fraction of the face width
const CUBE = 1;                             // cube edge length in the private scene
const HALF = CUBE / 2;
const LIFT = 0.003;                         // highlight patches float this far above the faces
const VIEW_HALF = 0.95;                     // ortho frustum half extent (cube bounding sphere radius is 0.866)
const CAM_DIST = 5;
const BLUE = 0x2f8fd8;                      // hover blue
const HOVER_OPACITY = 0.6;
const DRAG_PX = 4;                          // pointer travel before a press becomes a drag
const TEX = 256;                            // face texture size
const REF = 110;                            // layout reference size in px
const FONT = '"Segoe UI", "Helvetica Neue", Arial, Inter, system-ui, sans-serif';

/** Cube faces. n = outward normal; r / u = screen-right / screen-up when the face is viewed upright
 *  (TOP with +Y up, side faces with +Z up, BOTTOM with -Y up). n = r x u. */
const FACES = [
  { name: 'TOP',    n: [0, 0, 1],  r: [1, 0, 0],  u: [0, 1, 0] },
  { name: 'BOTTOM', n: [0, 0, -1], r: [1, 0, 0],  u: [0, -1, 0] },
  { name: 'FRONT',  n: [0, -1, 0], r: [1, 0, 0],  u: [0, 0, 1] },
  { name: 'BACK',   n: [0, 1, 0],  r: [-1, 0, 0], u: [0, 0, 1] },
  { name: 'RIGHT',  n: [1, 0, 0],  r: [0, 1, 0],  u: [0, 0, 1] },
  { name: 'LEFT',   n: [-1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] },
];

/** The 26 hot regions as sign triples: 6 faces, 12 edges, 8 corners (e.g. [1,-1,1] = front-right-top corner). */
const REGIONS = [];
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) REGIONS.push([x, y, z]);

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const regionKey = (r) => r.join(',');
const regionKind = (r) => ['face', 'edge', 'corner'][Math.abs(r[0]) + Math.abs(r[1]) + Math.abs(r[2]) - 1];
const regionDir = (r) => new THREE.Vector3(r[0], r[1], r[2]).normalize();
const cellIndex = (t) => (t < CELL ? 0 : t > 1 - CELL ? 2 : 1);
const cellRange = (i) => [[0, CELL], [CELL, 1 - CELL], [1 - CELL, 1]][i];
const faceOfAxis = (v) => FACES.find((f) => f.n[0] === v.x && f.n[1] === v.y && f.n[2] === v.z);

/** Nearest signed world axis to v (exact unit vector), ignoring the component along `skip` when given. */
function snapAxis(v, skip) {
  let best = -1, bestAbs = -1;
  for (let k = 0; k < 3; k++) {
    if (skip && Math.abs(skip.getComponent(k)) > 0.5) continue;
    const a = Math.abs(v.getComponent(k));
    if (a > bestAbs) { bestAbs = a; best = k; }
  }
  const out = new THREE.Vector3();
  out.setComponent(best, v.getComponent(best) < 0 ? -1 : 1);
  return out;
}

// ---------------------------------------------------------------------------------------------------
// Theme + styling
// ---------------------------------------------------------------------------------------------------
const THEMES = {
  light: { face: '#e9ecef', text: '#2b333b', edge: 0x8a949e, outline: 'rgba(70,80,92,0.55)', grid: 'rgba(52,62,72,0.20)', band: 'rgba(40,50,60,0.05)' },
  dark:  { face: '#c9d1d9', text: '#1d242b', edge: 0x5b6672, outline: 'rgba(40,50,62,0.60)', grid: 'rgba(36,46,56,0.30)', band: 'rgba(20,30,40,0.07)' },
};

const ICONS = {
  home: '<svg viewBox="0 0 24 24"><path d="M12 3 1.6 12.3h3.1V21h5.6v-5.9h3.4V21h5.6v-8.7h3.1z"/></svg>',
  tri: '<svg viewBox="0 0 12 8"><path d="M6 .5 11.6 7.5H.4z"/></svg>',
  roll: '<svg viewBox="2.5 3 21 14"><path d="M4.6 12.2A7.5 7.5 0 0 1 19.4 12.2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M20 16.2 22.8 11.4 16.1 12.6z"/></svg>',
  caret: '<svg viewBox="0 0 10 6"><path d="M.5.5h9L5 5.6z"/></svg>',
};

const CSS = `
.jdcad-viewcube{position:absolute;top:0;right:0;z-index:5;pointer-events:auto;user-select:none;-webkit-user-select:none;touch-action:none;
  font:12px/1.25 "Segoe UI",system-ui,sans-serif;
  --vc-icon:#cdd6e0;--vc-hot:#2f8fd8;--vc-bg:#0b0f16;--vc-fg:#e3e9f1;--vc-border:#2b3647;--vc-sep:#2b3647}
.jdcad-viewcube[data-theme=light]{--vc-icon:#56606b;--vc-hot:#1f78c0;--vc-bg:#ffffff;--vc-fg:#1f2933;--vc-border:#c3cad2;--vc-sep:#dde1e6}
.jdcad-viewcube .vc-canvas{position:absolute;left:0;top:0;display:block}
.jdcad-viewcube .vc-btn{position:absolute;display:flex;align-items:center;justify-content:center;margin:0;padding:0;border:0;
  background:none;color:var(--vc-icon);cursor:pointer;outline:none}
.jdcad-viewcube .vc-btn svg{display:block;width:100%;height:100%;fill:currentColor;pointer-events:none}
.jdcad-viewcube .vc-btn:hover,.jdcad-viewcube .vc-btn:focus-visible{color:var(--vc-hot)}
.jdcad-viewcube .vc-home{opacity:0;transition:opacity .12s}
.jdcad-viewcube .vc-menubtn{opacity:.55;transition:opacity .12s}
.jdcad-viewcube:hover .vc-home,.jdcad-viewcube:hover .vc-menubtn,.jdcad-viewcube.vc-open .vc-menubtn{opacity:1}
.jdcad-viewcube .vc-tris{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none}
.jdcad-viewcube .vc-extra{visibility:hidden}
.jdcad-viewcube.vc-faceview .vc-extra{visibility:visible}
.jdcad-viewcube .vc-roll.vc-ccw svg{transform:scaleX(-1)}
.jdcad-viewcube .vc-menu{position:fixed;left:0;top:0;min-width:210px;padding:4px 0;display:none;z-index:10;
  background:var(--vc-bg);color:var(--vc-fg);border:1px solid var(--vc-border);border-radius:4px;box-shadow:0 6px 18px rgba(0,0,0,.38)}
.jdcad-viewcube .vc-menu.vc-show{display:block}
.jdcad-viewcube .vc-item{display:flex;align-items:center;width:100%;margin:0;padding:5px 14px 5px 6px;border:0;background:none;
  color:inherit;font:inherit;text-align:left;white-space:nowrap;cursor:pointer;outline:none}
.jdcad-viewcube .vc-item:hover,.jdcad-viewcube .vc-item:focus-visible{background:#2f8fd8;color:#fff}
.jdcad-viewcube .vc-check{flex:none;width:18px;text-align:center;font-size:11px}
.jdcad-viewcube .vc-sep{height:1px;margin:4px 0;background:var(--vc-sep)}
`;

const MENU = [
  { key: 'goHome', label: 'Go Home' },
  { sep: true },
  { key: 'orthographic', label: 'Orthographic', mode: true },
  { key: 'perspective', label: 'Perspective', mode: true },
  { key: 'perspectiveOrtho', label: 'Perspective with Ortho Faces', mode: true },
  { sep: true },
  { key: 'setHome', label: 'Set current view as Home' },
  { key: 'resetHome', label: 'Reset Home' },
];

/** Accepts 'perspective-ortho', 'Perspective with Ortho Faces', ... and returns a MENU mode key (or null). */
function normalizeMode(m) {
  const s = String(m == null ? '' : m).toLowerCase().replace(/[^a-z]/g, '');
  if (s === 'orthographic' || s === 'ortho') return 'orthographic';
  if (s === 'perspective') return 'perspective';
  if (/^perspective(with)?ortho(faces)?$/.test(s)) return 'perspectiveOrtho';
  return null;
}

function injectStyle() {
  if (document.getElementById('jdcad-viewcube-style')) return;
  const el = document.createElement('style');
  el.id = 'jdcad-viewcube-style';
  el.textContent = CSS;
  document.head.appendChild(el);
}

// ---------------------------------------------------------------------------------------------------
// Geometry + textures
// ---------------------------------------------------------------------------------------------------
/** One cube face as a quad with UVs running along r (u-coord) and u (v-coord), so labels read upright. */
function faceGeometry(f) {
  const pos = [], uv = [], nor = [];
  for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    for (let k = 0; k < 3; k++) pos.push(f.n[k] * HALF + f.r[k] * (a - 0.5) * CUBE + f.u[k] * (b - 0.5) * CUBE);
    uv.push(a, b);
    nor.push(f.n[0], f.n[1], f.n[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** Highlight patches for a region: its cell on every face it touches (1 for faces, 2 for edges, 3 for corners). */
function regionGeometry(region) {
  const pos = [], idx = [];
  for (const f of FACES) {
    if (dot3(region, f.n) !== 1) continue;
    const [a0, a1] = cellRange(dot3(region, f.r) + 1);
    const [b0, b1] = cellRange(dot3(region, f.u) + 1);
    const base = pos.length / 3;
    for (const [a, b] of [[a0, b0], [a1, b0], [a1, b1], [a0, b1]]) {
      for (let k = 0; k < 3; k++) pos.push(f.n[k] * (HALF + LIFT) + f.r[k] * (a - 0.5) * CUBE + f.u[k] * (b - 0.5) * CUBE);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** Font size (px in the TEX canvas) at which the widest label ("BOTTOM") fits inside the face-center cell. */
function labelFontPx() {
  const g = document.createElement('canvas').getContext('2d');
  g.font = `700 100px ${FONT}`;
  return Math.floor((100 * TEX * 0.54) / g.measureText('BOTTOM').width);
}

/** Paint one face: flat face color, slightly darker edge/corner band, faint 3x3 grid, bold upright label. */
function faceTexture(name, T, fontPx, anisotropy) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = TEX;
  const g = cv.getContext('2d');
  const e = CELL * TEX;
  g.fillStyle = T.face;
  g.fillRect(0, 0, TEX, TEX);
  g.fillStyle = T.band;
  g.fillRect(0, 0, TEX, TEX);
  g.fillStyle = T.face;
  g.fillRect(e, e, TEX - 2 * e, TEX - 2 * e);
  g.strokeStyle = T.grid;
  g.lineWidth = 2;
  g.beginPath();
  for (const t of [e, TEX - e]) { g.moveTo(t, 0); g.lineTo(t, TEX); g.moveTo(0, t); g.lineTo(TEX, t); }
  g.stroke();
  g.strokeStyle = T.outline;
  g.lineWidth = 5;                                   // half of it lands inside this face; the neighbour adds the rest
  g.strokeRect(0, 0, TEX, TEX);
  g.font = `700 ${fontPx}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const asc = g.measureText(name).actualBoundingBoxAscent || fontPx * 0.72;
  g.fillStyle = T.text;
  g.strokeStyle = T.text;
  g.lineJoin = 'round';
  g.lineWidth = fontPx * 0.045;                       // faux-bold: keeps the minified label readable at 1x
  g.strokeText(name, TEX / 2, TEX / 2 + asc / 2);
  g.fillText(name, TEX / 2, TEX / 2 + asc / 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

// ---------------------------------------------------------------------------------------------------
// ViewCube
// ---------------------------------------------------------------------------------------------------
export class ViewCube {
  /**
   * @param {HTMLElement} container  positioned by the caller over the top-right of the 3D canvas
   * @param {object} [opts]          size, theme, onView, onHome, onRoll, onMenu, onOrbit (see file header)
   */
  constructor(container, opts = {}) {
    this.container = container;
    this.opts = opts;
    this.size = Math.max(64, Math.round(opts.size) || REF);
    this.theme = opts.theme === 'light' ? 'light' : 'dark';
    this.cameraMode = null;
    this._hover = null;          // key of the hovered region
    this._drag = null;           // active pointer drag on the cube
    this._pointer = null;        // last pointer position over the canvas (client px), for re-picking after update()
    this._face = null;           // exact face-view info while the main camera looks straight down an axis
    this._haveQ = false;
    this._disposed = false;
    this._lastQ = new THREE.Quaternion();
    this._curDir = new THREE.Vector3(0, 0, 1);   // main view: target -> camera
    this._curUp = new THREE.Vector3(0, 1, 0);    // main view: screen-up in world space
    this._curRight = new THREE.Vector3(1, 0, 0); // main view: screen-right in world space
    this._lightDir = new THREE.Vector3(-0.32, 0.5, 0.8).normalize();  // camera space, from the viewer's upper-left
    this._lightW = new THREE.Vector3();
    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._fontPx = labelFontPx();

    injectStyle();
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    this._buildDom();
    this._buildGL();
    this._buildCube();
    this._buildControls();
    this._bindEvents();
    this.setTheme(this.theme);
    this._layout();
    this._setCamera(new THREE.Quaternion());      // looking straight down until the first update()
    this._updateExtras();
    this._render();
  }

  /** The widget's root element (positioned absolutely inside the container). */
  get element() { return this.root; }

  _buildDom() {
    const root = (this.root = document.createElement('div'));
    root.className = 'jdcad-viewcube';
    root.dataset.theme = this.theme;
    root.style.width = root.style.height = this.size + 'px';
    this.container.appendChild(root);
  }

  _buildGL() {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }));
    r.setClearColor(0x000000, 0);
    this._dpr = Math.min(window.devicePixelRatio || 1, 3);
    r.setPixelRatio(this._dpr);
    r.setSize(this.size, this.size);
    this.canvas = r.domElement;
    this.canvas.className = 'vc-canvas';
    this.canvas.addEventListener('webglcontextrestored', () => this._render());
    this.root.appendChild(this.canvas);
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-VIEW_HALF, VIEW_HALF, VIEW_HALF, -VIEW_HALF, 0.1, 20);
  }

  _buildCube() {
    this._aniso = Math.min(this.renderer.capabilities.getMaxAnisotropy(), 8);
    this.faceMeshes = FACES.map((f, i) => {
      const mat = new THREE.MeshBasicMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const mesh = new THREE.Mesh(faceGeometry(f), mat);
      mesh.userData.face = i;
      this.scene.add(mesh);
      return mesh;
    });
    const box = new THREE.BoxGeometry(CUBE, CUBE, CUBE);
    this.edgeLines = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: 0x888888 }));
    box.dispose();
    this.scene.add(this.edgeLines);
    this._hoverMat = new THREE.MeshBasicMaterial({
      color: BLUE, transparent: true, opacity: HOVER_OPACITY, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    this.regionMeshes = new Map();
    for (const reg of REGIONS) {
      const m = new THREE.Mesh(regionGeometry(reg), this._hoverMat);
      m.visible = false;
      m.renderOrder = 1;
      this.scene.add(m);
      this.regionMeshes.set(regionKey(reg), m);
    }
  }

  /** 'dark' | 'light' - repaints the face textures and recolors the DOM controls. */
  setTheme(theme) {
    if (this._disposed) return;
    this.theme = theme === 'light' ? 'light' : 'dark';
    const T = THEMES[this.theme];
    this.root.dataset.theme = this.theme;
    this.faceMeshes.forEach((m, i) => {
      if (m.material.map) m.material.map.dispose();
      m.material.map = faceTexture(FACES[i].name, T, this._fontPx, this._aniso);
      m.material.needsUpdate = true;
    });
    this.edgeLines.material.color.set(T.edge);
    this._render();
  }

  /** Resize the whole widget (CSS px). */
  setSize(px) {
    if (this._disposed) return;
    this.size = Math.max(64, Math.round(px) || REF);
    this.root.style.width = this.root.style.height = this.size + 'px';
    this.renderer.setSize(this.size, this.size);
    this._layout();
    this._render();
  }

  /** Pose the private camera from the main camera's rotation and shade the faces relative to the viewer. */
  _setCamera(q) {
    const cam = this.cam;
    const qn = cam.quaternion.copy(q).normalize();
    cam.position.set(0, 0, CAM_DIST).applyQuaternion(qn);
    cam.updateMatrixWorld(true);
    this._curDir.set(0, 0, 1).applyQuaternion(qn);
    this._curUp.set(0, 1, 0).applyQuaternion(qn);
    this._curRight.set(1, 0, 0).applyQuaternion(qn);
    this._lightW.copy(this._lightDir).applyQuaternion(qn);
    this.faceMeshes.forEach((m, i) => {
      const n = FACES[i].n;
      const nl = Math.max(0, n[0] * this._lightW.x + n[1] * this._lightW.y + n[2] * this._lightW.z);
      m.material.color.setScalar(Math.min(1, 0.66 + 0.42 * nl));
    });
  }

  _render() {
    if (!this._disposed) this.renderer.render(this.scene, this.cam);
  }

  // -------------------------------------------------------------------------------------------------
  // Pointer interaction: hover highlight, click -> onView, drag -> onOrbit
  // -------------------------------------------------------------------------------------------------
  _bindEvents() {
    const stop = (e) => e.stopPropagation();
    for (const t of ['pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick']) {
      this.root.addEventListener(t, stop);
    }
    this._onContext = (e) => { e.preventDefault(); e.stopPropagation(); this._toggleMenu(); };
    this.root.addEventListener('contextmenu', this._onContext);
    const c = this.canvas;
    this._onDown = (e) => this._pointerDown(e);
    this._onMove = (e) => this._pointerMove(e);
    this._onUp = (e) => this._pointerUp(e);
    this._onCancel = () => { this._drag = null; this._pointer = null; this._setHover(null); };
    this._onLeave = () => { this._pointer = null; if (!this._drag) this._setHover(null); };
    c.addEventListener('pointerdown', this._onDown);
    c.addEventListener('pointermove', this._onMove);
    c.addEventListener('pointerup', this._onUp);
    c.addEventListener('pointercancel', this._onCancel);
    c.addEventListener('pointerleave', this._onLeave);
  }

  /** Region [sx,sy,sz] under a client-space point, or null. The hit cell is taken from the local hit point. */
  _pickAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = clientX - rect.left, y = clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
    this._ndc.set((x / rect.width) * 2 - 1, -(y / rect.height) * 2 + 1);
    this._raycaster.setFromCamera(this._ndc, this.cam);
    const hit = this._raycaster.intersectObjects(this.faceMeshes, false)[0];
    if (!hit) return null;
    const f = FACES[hit.object.userData.face];
    const p = hit.point;                                   // the cube sits unrotated at the origin: world == local
    const a = (p.x * f.r[0] + p.y * f.r[1] + p.z * f.r[2]) / CUBE + 0.5;
    const b = (p.x * f.u[0] + p.y * f.u[1] + p.z * f.u[2]) / CUBE + 0.5;
    const ci = cellIndex(a) - 1, cj = cellIndex(b) - 1;    // -1 | 0 | +1 along the face's r / u axes
    return [0, 1, 2].map((k) => f.n[k] + ci * f.r[k] + cj * f.u[k]);
  }

  _setHover(region, render = true) {
    const key = region ? regionKey(region) : null;
    if (key === this._hover) return;
    if (this._hover) this.regionMeshes.get(this._hover).visible = false;
    this._hover = key;
    if (key) this.regionMeshes.get(key).visible = true;
    this.canvas.style.cursor = key ? 'pointer' : 'default';
    if (render) this._render();
  }

  _pointerDown(e) {
    if (e.button !== 0) return;
    this._closeMenu();
    this._drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: false };
    try { this.canvas.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointer ids */ }
  }

  _pointerMove(e) {
    const d = this._drag;
    if (d && e.pointerId === d.id) {
      if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > DRAG_PX) {
        d.moved = true;
        this._setHover(null);
      }
      if (d.moved) {
        if (this.opts.onOrbit) this.opts.onOrbit(e.clientX - d.x, e.clientY - d.y);
        d.x = e.clientX;
        d.y = e.clientY;
        return;
      }
    }
    this._pointer = { x: e.clientX, y: e.clientY };
    this._setHover(this._pickAt(e.clientX, e.clientY));
  }

  _pointerUp(e) {
    const d = this._drag;
    if (!d || e.pointerId !== d.id) return;
    this._drag = null;
    try { this.canvas.releasePointerCapture(e.pointerId); } catch (_) { /* already released */ }
    this._pointer = { x: e.clientX, y: e.clientY };
    const region = this._pickAt(e.clientX, e.clientY);
    if (!d.moved && region) this._clickRegion(region);
    this._setHover(region);
  }

  /** Face / edge / corner click: dir = unit vector target -> camera. Up is +Z, except TOP (+Y) and BOTTOM (-Y). */
  _clickRegion(region) {
    const dir = regionDir(region);
    const kind = regionKind(region);
    const up = new THREE.Vector3(0, 0, 1);
    if (kind === 'face' && region[2] !== 0) {
      up.set(0, region[2] > 0 ? 1 : -1, 0);
      if (this._curDir.dot(dir) > SAME_AXIS_COS) {         // already looking down this axis: keep the roll, no spin
        const kept = this._curUp.clone().addScaledVector(dir, -this._curUp.dot(dir));
        if (kept.lengthSq() > 1e-6) up.copy(kept.normalize());
      }
    }
    this._emitView(dir, up, kind);
  }

  _emitView(dir, up, kind) {
    if (this.opts.onView) this.opts.onView(dir.clone().normalize(), up.clone().normalize(), kind);
  }

  // -------------------------------------------------------------------------------------------------
  // DOM controls: home, face-view triangles + roll arrows, options menu
  // -------------------------------------------------------------------------------------------------
  _button(cls, icon, title, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'vc-btn ' + cls;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = icon;
    b.style.boxSizing = 'border-box';
    b.addEventListener('click', (e) => { e.preventDefault(); onClick(e); });
    return b;
  }

  _buildControls() {
    const root = this.root;
    this.homeBtn = this._button('vc-home', ICONS.home, 'Home', () => this.opts.onHome && this.opts.onHome());
    this.trisEl = document.createElement('div');
    this.trisEl.className = 'vc-tris';
    this.tris = {};
    for (const [side, rot] of [['top', 0], ['right', 90], ['bottom', 180], ['left', 270]]) {
      const b = this._button('vc-extra vc-tri', ICONS.tri, '', () => this._triClick(side));
      b.style.transform = `rotate(${rot}deg)`;
      b.style.pointerEvents = 'auto';
      this.trisEl.appendChild(b);
      this.tris[side] = b;
    }
    this.rollCCW = this._button('vc-extra vc-roll vc-ccw', ICONS.roll, 'Roll 90\u00b0 counter-clockwise',
      () => this.opts.onRoll && this.opts.onRoll(-90));
    this.rollCW = this._button('vc-extra vc-roll', ICONS.roll, 'Roll 90\u00b0 clockwise',
      () => this.opts.onRoll && this.opts.onRoll(90));
    this.menuBtn = this._button('vc-menubtn', ICONS.caret, 'ViewCube options', () => this._toggleMenu());

    this.menuEl = document.createElement('div');
    this.menuEl.className = 'vc-menu';
    this.menuEl.setAttribute('role', 'menu');
    this._modeChecks = new Map();
    this._items = new Map();
    for (const it of MENU) {
      if (it.sep) {
        const s = document.createElement('div');
        s.className = 'vc-sep';
        this.menuEl.appendChild(s);
        continue;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vc-item';
      b.setAttribute('role', 'menuitem');
      const chk = document.createElement('span');
      chk.className = 'vc-check';
      const txt = document.createElement('span');
      txt.textContent = it.label;
      b.append(chk, txt);
      b.addEventListener('click', () => { this._closeMenu(); if (this.opts.onMenu) this.opts.onMenu(it.key); });
      this.menuEl.appendChild(b);
      this._items.set(it.key, b);
      if (it.mode) this._modeChecks.set(it.key, chk);
    }
    root.append(this.trisEl, this.rollCCW, this.rollCW, this.homeBtn, this.menuBtn, this.menuEl);
    this._docDown = (e) => { if (!this.menuEl.contains(e.target) && !this.menuBtn.contains(e.target)) this._closeMenu(); };
    this._docKey = (e) => { if (e.key === 'Escape') this._closeMenu(); };
    this._docClose = () => this._closeMenu();
  }

  /** Place the controls on the REF-sized layout, scaled to the current widget size. */
  _layout() {
    const k = this.size / REF, px = (v) => Math.round(v * k) + 'px';
    const place = (el, x, y, w, h, pad) => {
      const s = el.style;
      s.left = px(x); s.top = px(y); s.width = px(w); s.height = px(h); s.padding = px(pad);
    };
    place(this.homeBtn, 2, 2, 22, 22, 4);
    place(this.menuBtn, REF - 20, REF - 20, 18, 18, 4);
    place(this.rollCCW, REF - 46, 1, 22, 16, 2);
    place(this.rollCW, REF - 24, 1, 22, 16, 2);
    const c = REF / 2, ring = (HALF / VIEW_HALF) * c + 6.6;       // triangle centers sit just outside the face-on cube
    const spots = { top: [c, c - ring], right: [c + ring, c], bottom: [c, c + ring], left: [c - ring, c] };
    for (const side of Object.keys(spots)) place(this.tris[side], spots[side][0] - 7.5, spots[side][1] - 5.5, 15, 11, 2);
  }

  _toggleMenu() {
    if (this.menuEl.classList.contains('vc-show')) this._closeMenu(); else this._openMenu();
  }

  /** The menu is position:fixed so a clipping (overflow:hidden) container cannot cut it off. */
  _openMenu() {
    const m = this.menuEl, r = this.root.getBoundingClientRect();
    m.classList.add('vc-show');
    this.root.classList.add('vc-open');
    const w = m.offsetWidth, h = m.offsetHeight;
    const left = Math.max(4, Math.min(r.right - w, window.innerWidth - w - 4));
    const top = r.bottom + 3 + h > window.innerHeight - 4 ? Math.max(4, r.top - h - 3) : r.bottom + 3;
    m.style.left = Math.round(left) + 'px';
    m.style.top = Math.round(top) + 'px';
    document.addEventListener('pointerdown', this._docDown, true);
    document.addEventListener('keydown', this._docKey, true);
    window.addEventListener('resize', this._docClose);
  }

  _closeMenu() {
    this.menuEl.classList.remove('vc-show');
    this.root.classList.remove('vc-open');
    document.removeEventListener('pointerdown', this._docDown, true);
    document.removeEventListener('keydown', this._docKey, true);
    window.removeEventListener('resize', this._docClose);
  }

  /** 'orthographic' | 'perspective' | 'perspectiveOrtho' ('Perspective with Ortho Faces'): ticks the menu entry. */
  setCameraMode(mode) {
    if (this._disposed) return;
    this.cameraMode = normalizeMode(mode);
    for (const [key, chk] of this._modeChecks) chk.textContent = key === this.cameraMode ? '\u2713' : '';
  }

  /** Leave a menu entry out (or show it again): a workspace whose camera has no such mode (RENDER: Perspective with Ortho Faces). */
  setMenuItemHidden(key, hidden) {
    if (this._disposed) return;
    const b = this._items.get(key);
    if (b) b.style.display = hidden ? 'none' : '';
  }

  // -------------------------------------------------------------------------------------------------
  // Face-view extras (side triangles, roll arrows) and the per-frame update
  // -------------------------------------------------------------------------------------------------
  /** Show the extras only while the main camera looks within 0.5 deg straight down a world axis. */
  _updateExtras() {
    const d = this._curDir;
    const on = Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)) >= FACE_VIEW_COS;
    this.root.classList.toggle('vc-faceview', on);
    if (!on) { this._face = null; return; }
    const D = snapAxis(d);                                       // axis toward the camera
    const U = snapAxis(this._curUp, D);                          // axis the screen-up points toward
    const R = new THREE.Vector3().crossVectors(U, D);            // axis on the screen-right side (right = up x back)
    const tilt = Math.atan2(U.dot(this._curRight), U.dot(this._curUp));   // roll away from a 90 deg multiple, clockwise
    this._face = { D, U, R, tilt };
    this.trisEl.style.transform = `rotate(${(tilt / DEG).toFixed(2)}deg)`;
    const name = (v) => faceOfAxis(v).name;
    const set = (side, v) => { this.tris[side].title = 'Go to ' + name(v); this.tris[side].setAttribute('aria-label', 'Go to ' + name(v)); };
    set('top', U);
    set('bottom', U.clone().negate());
    set('right', R);
    set('left', R.clone().negate());
  }

  /** Triangle click: show the adjacent face on that side. Side faces keep Z up; over the top / under the bottom pitches. */
  _triClick(side) {
    const f = this._face;
    if (!f) return;
    const dir = side === 'right' ? f.R.clone() : side === 'left' ? f.R.clone().negate()
      : side === 'top' ? f.U.clone() : f.U.clone().negate();
    const up = dir.z === 0 ? new THREE.Vector3(0, 0, 1) : f.D.clone().multiplyScalar(-dir.z);
    this._emitView(dir, up, 'face');
  }

  /** Call every frame with the main camera's quaternion (or the camera itself); the private camera copies its rotation. */
  update(q) {
    if (this._disposed) return;
    if (q && q.quaternion) q = q.quaternion;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (dpr !== this._dpr) {                                     // window moved to a monitor with another scale
      this._dpr = dpr;
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(this.size, this.size);
      this._haveQ = false;
    }
    if (this._haveQ && q.equals(this._lastQ)) return;
    this._lastQ.copy(q);
    this._haveQ = true;
    this._setCamera(q);
    this._updateExtras();
    if (this._pointer && !(this._drag && this._drag.moved)) this._setHover(this._pickAt(this._pointer.x, this._pointer.y), false);
    this._render();
  }

  dispose() {
    if (this._disposed) return;
    this._closeMenu();
    this._disposed = true;
    this.faceMeshes.forEach((m) => { m.geometry.dispose(); if (m.material.map) m.material.map.dispose(); m.material.dispose(); });
    this.regionMeshes.forEach((m) => m.geometry.dispose());
    this._hoverMat.dispose();
    this.edgeLines.geometry.dispose();
    this.edgeLines.material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.root.remove();
  }
}
