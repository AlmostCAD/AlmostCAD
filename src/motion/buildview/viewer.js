// The build instructions web page's viewer (Stage 13b). JDCAD writes one .html file (buildPage.js) with the design's
// meshes, the steps, the parts each step puts on and its note (window.JDCAD_BUILD) and this script; the page opens
// offline in any browser, on a phone or a PC. It draws the design with WebGL — no libraries, so the file stays small —
// and plays the steps the way the BUILD STEPS panel does: Overview = everything pulled apart; step k = the steps before
// it in place, the step's own parts orange, flying in from where the exploded view has them, the later steps not on yet.
//   turn: drag, one finger   zoom: wheel, pinch   move: right-drag, Shift-drag, two fingers
//   frame it again: Fit, double-click, double-tap   steps: Back / Next / Play, the step list, arrow keys, Space
// Bundled by build.mjs on its own (an IIFE, minified, for older phone browsers too) and written into the page by
// buildExport.js.
import { stepState } from '../steps.js';

const FLY_MS = 900;   // a step's parts fly in over this long (as in JDCAD's player)
const HOLD_MS = 1300; // Play: how long a step stays before the next one comes
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const EDGE_PX = 1.25, TRAIL_PX = 1.4; // line widths (CSS pixels), as the app draws them
// light from +X, +Y, +Z and from -X, -Y, -Z (JDCAD's room light measured on its screen, less its headlight)
const AMB_P = [0.62, 0.79, 1.08], AMB_N = [0.41, 0.33, 0.40];

const D = window.JDCAD_BUILD;
const $ = (id) => document.getElementById(id);

// ================================================================== the model
function bytesOf(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
const hexRGB = (h) => { const v = parseInt(String(h).replace('#', ''), 16); return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; };
const lin = (c) => c.map((x) => Math.pow(x, 2.2));

const BIN = bytesOf(D.bin || '');
const QMIN = D.q.min, QSTEP = D.q.step;
const BODIES = D.bodies.map((b, i) => ({
  i, name: b.name, color: lin(hexRGB(b.color)), off: b.off || [0, 0, 0], box: b.box,
  // faces with appearances of their own: runs of its index list, each drawn in its colour
  runs: Array.isArray(b.runs) ? b.runs.map(([first, count, c]) => [first, count, lin(hexRGB(c))]) : null,
  pos: new Uint16Array(BIN.buffer, b.pos[0], b.pos[1] * 3),
  nrm: new Int8Array(BIN.buffer, b.nrm, b.pos[1] * 3),
  idx: b.idx[2] === 4 ? new Uint32Array(BIN.buffer, b.idx[0], b.idx[1]) : new Uint16Array(BIN.buffer, b.idx[0], b.idx[1]),
  edg: new Uint16Array(BIN.buffer, b.edg[0], b.edg[1] * 3),
}));
const STEPS = D.steps;
const N = STEPS.length;
const COL = { edge: hexRGB(D.colors?.edge || '#15191d'), trail: hexRGB(D.colors?.trail || '#7a8794'), now: lin(hexRGB(D.colors?.now || '#f08a24')) };
const moved = (b) => !!(b.off[0] || b.off[1] || b.off[2]);

// ================================================================== small vector math
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addS = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lenV = (a) => Math.hypot(a[0], a[1], a[2]);

// ================================================================== the camera (Z up, turntable like JDCAD's)
const cam = {
  yaw: D.view?.yaw ?? Math.PI / 4, pitch: D.view?.pitch ?? 0.955,
  fov: ((D.view?.fov || 30) * Math.PI) / 180, ortho: !!D.view?.ortho,
  target: [0, 0, 0], dist: 100,
};
let W = 1, H = 1, DPR = 1; // drawing buffer pixels / device pixels per CSS pixel
const SCENE = { c: [0, 0, 0], r: 10, ext: 12 };

function axes() {
  const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw), sp = Math.sin(cam.pitch), cp = Math.cos(cam.pitch);
  return { f: [-sy * sp, cy * sp, -cp], u: [-sy * cp, cy * cp, sp], r: [cy, sy, 0] };
}

/** View and projection matrices (column-major), the world -> view rotation, the near plane. */
function matrices() {
  const { f, u, r } = axes();
  const eye = addS(cam.target, f, -cam.dist);
  const view = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, eye), -dot(u, eye), dot(f, eye), 1];
  const aspect = W / Math.max(1, H);
  const reach = lenV(sub(eye, SCENE.c)) + SCENE.r * 1.5 + 25;
  let proj, near = 0;
  if (cam.ortho) {
    const hh = cam.dist * Math.tan(cam.fov / 2), hw = hh * aspect;
    const n = -reach, fz = reach;
    proj = [1 / hw, 0, 0, 0, 0, 1 / hh, 0, 0, 0, 0, -2 / (fz - n), 0, 0, 0, -(fz + n) / (fz - n), 1];
  } else {
    near = Math.max(Math.min(cam.dist / 400, reach / 5000), 0.002);
    const far = reach + cam.dist;
    const t = 1 / Math.tan(cam.fov / 2), nf = 1 / (near - far);
    proj = [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  }
  return { view, proj, near, f, u, r };
}

/** A model point on the screen: normalized device coordinates. */
function project(m, p) {
  const v = m.view, P = m.proj;
  const x = v[0] * p[0] + v[4] * p[1] + v[8] * p[2] + v[12];
  const y = v[1] * p[0] + v[5] * p[1] + v[9] * p[2] + v[13];
  const z = v[2] * p[0] + v[6] * p[1] + v[10] * p[2] + v[14];
  const cx = P[0] * x + P[4] * y + P[8] * z + P[12];
  const cy = P[1] * x + P[5] * y + P[9] * z + P[13];
  const cw = P[3] * x + P[7] * y + P[11] * z + P[15];
  return [cx / cw, cy / cw];
}

/** Frame the camera on points (model inches), tight for the window's proportions. */
function fitPoints(pts, margin = 0.1) {
  if (!pts.length) return;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  const r = Math.max(lenV(sub(hi, lo)) / 2, 0.25);
  const aspect = W / Math.max(1, H);
  const fovMin = aspect < 1 ? 2 * Math.atan(Math.tan(cam.fov / 2) * aspect) : cam.fov;
  cam.target = c;
  cam.dist = (r * 1.08) / Math.sin(fovMin / 2);
  for (let it = 0; it < 8; it++) {
    const m = matrices();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) {
      const s = project(m, p);
      x0 = Math.min(x0, s[0]); x1 = Math.max(x1, s[0]); y0 = Math.min(y0, s[1]); y1 = Math.max(y1, s[1]);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const need = Math.max((x1 - x0) / 2, (y1 - y0) / 2) / (1 - margin);
    if (!(need > 1e-9) || !Number.isFinite(need)) break;
    const hh = cam.dist * Math.tan(cam.fov / 2), hw = hh * aspect;
    cam.target = addS(addS(cam.target, m.r, cx * hw), m.u, cy * hh);
    cam.dist = Math.max(cam.dist * need, cam.ortho ? 1e-3 : r * 1.05);
    if (Math.abs(need - 1) < 0.002 && Math.abs(cx) < 0.002 && Math.abs(cy) < 0.002) break;
  }
}

// ================================================================== what shows at the step
let k = 0;        // the step shown (0 = the overview)
let u = 1;        // how far the step's parts have flown in (1 = in place)
let fly = null;   // {t0}
let playing = false, timer = 0;

/** Per body: {show, tint, t} (t = how far out it is drawn, 0..1 of its exploded offset). */
function stateOf(step, flown) {
  if (step === 0 || !N) return BODIES.map(() => ({ show: true, tint: false, t: 1 }));
  const st = stepState(STEPS, step);
  return BODIES.map((b) => (st.later.has(b.i) ? { show: false, tint: false, t: 0 }
    : st.now.has(b.i) ? { show: true, tint: true, t: 1 - flown } : { show: true, tint: false, t: 0 }));
}

/** Box corners of the bodies shown where they are shown, and where the moved ones sit (trail lines start there). */
function cornersOf(state) {
  const pts = [];
  const add = (bb, o) => {
    for (let i = 0; i < 8; i++) pts.push([(i & 1 ? bb[3] : bb[0]) + o[0], (i & 2 ? bb[4] : bb[1]) + o[1], (i & 4 ? bb[5] : bb[2]) + o[2]]);
  };
  BODIES.forEach((b, i) => {
    const s = state[i];
    if (!s.show) return;
    add(b.box, b.off.map((v) => v * s.t));
    if (D.trails && s.t > 0 && moved(b)) add(b.box, [0, 0, 0]);
  });
  return pts;
}

/** Trail lines (as JDCAD draws them): one per piece moving — bodies moved by the same amount whose boxes touch. */
let piecesCache = null;
function piecesOf(step) {
  if (piecesCache && piecesCache.step === step) return piecesCache.list;
  const st = stateOf(step, 0);
  const list = BODIES.filter((b, i) => st[i].show && st[i].t > 0 && moved(b));
  const key = (b) => b.off.map((v) => Math.round(v * 1000)).join(',');
  const parent = list.map((_, i) => i);
  const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const touch = (a, b, pad) => [0, 1, 2].every((j) => a[j] - pad <= b[j + 3] && b[j] - pad <= a[j + 3]);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) if (key(list[i]) === key(list[j]) && touch(list[i].box, list[j].box, 0.02)) parent[root(j)] = root(i);
  }
  const groups = new Map();
  list.forEach((b, i) => {
    const r = root(i);
    if (!groups.has(r)) groups.set(r, { off: b.off, lo: [...b.box.slice(0, 3)], hi: [...b.box.slice(3)] });
    const g = groups.get(r);
    for (let j = 0; j < 3; j++) { g.lo[j] = Math.min(g.lo[j], b.box[j]); g.hi[j] = Math.max(g.hi[j], b.box[j + 3]); }
  });
  const out = [...groups.values()].map((g) => ({ off: g.off, c: [0, 1, 2].map((j) => (g.lo[j] + g.hi[j]) / 2) }));
  piecesCache = { step, list: out };
  return out;
}

// ================================================================== WebGL
const canvas = $('gl');
let gl = null, GL2 = false, uintOK = false, progMesh = null, progLine = null, quadIdx = null, trailBuf = null, lost = false;

const MESH_VS = `
attribute vec3 aPos;
attribute vec3 aNrm;
uniform mat4 uView;
uniform mat4 uProj;
uniform vec3 uQmin;
uniform vec3 uQstep;
uniform vec3 uOff;
varying vec3 vN;
varying vec3 vP;
void main() {
  vec3 p = uQmin + aPos * uQstep + uOff;
  vN = aNrm;
  vP = p;
  gl_Position = uProj * (uView * vec4(p, 1.0));
}`;
// JDCAD's light, matched on its own screen at the usual three-quarter views: the room it reflects as an "ambient cube"
// (how much light comes from each of the six directions, mixed by the normal), plus the headlight from the camera
const MESH_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec3 uColor;
uniform vec3 uAmbP;
uniform vec3 uAmbN;
uniform vec3 uL;
uniform vec3 uEye;
uniform vec3 uFwd;
uniform float uOrtho;
varying vec3 vN;
varying vec3 vP;
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 v = uOrtho > 0.5 ? -uFwd : normalize(uEye - vP);
  float amb = dot(n * n, mix(uAmbN, uAmbP, step(0.0, n)));
  float d = max(dot(n, uL), 0.0);
  float s = pow(max(dot(n, normalize(uL + v)), 0.0), 40.0) * 0.04;
  vec3 c = uColor * (amb + 0.144 * d) + vec3(s);
  gl_FragColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;
const LINE_VS = `
attribute vec3 aA;
attribute vec3 aB;
attribute vec2 aC;
uniform mat4 uView;
uniform mat4 uProj;
uniform vec3 uOff;
uniform vec2 uRes;
uniform float uWidth;
uniform float uNear;
varying float vDist;
void main() {
  vec4 a = uView * vec4(aA + uOff, 1.0);
  vec4 b = uView * vec4(aB + uOff, 1.0);
  vDist = aC.x * distance(aA, aB);
  if (uNear > 0.0) {
    float zn = -uNear;
    if (a.z > zn && b.z > zn) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    if (a.z > zn) a.xyz = mix(a.xyz, b.xyz, (zn - a.z) / (b.z - a.z));
    else if (b.z > zn) b.xyz = mix(b.xyz, a.xyz, (zn - b.z) / (a.z - b.z));
  }
  vec4 ca = uProj * a;
  vec4 cb = uProj * b;
  vec2 sa = ca.xy / ca.w * uRes * 0.5;
  vec2 sb = cb.xy / cb.w * uRes * 0.5;
  vec2 dir = sb - sa;
  float L = length(dir);
  dir = L > 1e-5 ? dir / L : vec2(1.0, 0.0);
  vec2 side = vec2(-dir.y, dir.x);
  vec4 c = aC.x < 0.5 ? ca : cb;
  vec2 px = (side * aC.y + dir * (aC.x < 0.5 ? -1.0 : 1.0)) * uWidth * 0.5;
  c.xy += px / (uRes * 0.5) * c.w;
  gl_Position = c;
}`;
const LINE_FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec4 uColor;
uniform vec2 uDash;
varying float vDist;
void main() {
  if (uDash.x > 0.0 && mod(vDist, uDash.x + uDash.y) > uDash.x) discard;
  gl_FragColor = vec4(uColor.rgb * uColor.a, uColor.a);
}`;

function compile(vs, fs, attrs) {
  const mk = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  attrs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || 'program');
  const uni = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); uni[info.name] = gl.getUniformLocation(p, info.name); }
  return { p, uni };
}

function buffer(target, data) {
  const b = gl.createBuffer();
  gl.bindBuffer(target, b);
  gl.bufferData(target, data, gl.STATIC_DRAW);
  return b;
}

const QUAD_SEGS = 16384; // segments a 16-bit index buffer of quads reaches (4 corners each)

/** Fat line corners for segments [ax, ay, az, bx, by, bz, ...] (model inches): 4 corners x (A, B, end, side). */
function lineCorners(seg) {
  const n = seg.length / 6;
  const f = new Float32Array(n * 32);
  for (let s = 0; s < n; s++) {
    for (let c = 0; c < 4; c++) {
      const o = s * 32 + c * 8;
      for (let j = 0; j < 6; j++) f[o + j] = seg[s * 6 + j];
      f[o + 6] = c >> 1;          // 0: the A end, 1: the B end
      f[o + 7] = c & 1 ? 1 : -1;  // which side
    }
  }
  return f;
}

function setupGL() {
  const opts = { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default' };
  gl = canvas.getContext('webgl2', opts);
  GL2 = !!gl;
  if (!gl) gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
  if (!gl) return false;
  return initGL();
}

function initGL() {
  uintOK = GL2 || !!gl.getExtension('OES_element_index_uint');
  progMesh = compile(MESH_VS, MESH_FS, ['aPos', 'aNrm']);
  progLine = compile(LINE_VS, LINE_FS, ['aA', 'aB', 'aC']);
  const qi = new Uint16Array(QUAD_SEGS * 6);
  for (let s = 0; s < QUAD_SEGS; s++) qi.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4 + 2, s * 4 + 1, s * 4 + 3], s * 6);
  quadIdx = buffer(gl.ELEMENT_ARRAY_BUFFER, qi);
  trailBuf = gl.createBuffer();
  for (const b of BODIES) {
    let pos = b.pos, nrm = b.nrm, idx = b.idx;
    b.drawArrays = false;
    if (idx instanceof Uint32Array && !uintOK) {
      // an old WebGL 1 without 32-bit indices: the triangles' corners one after another
      const p2 = new Uint16Array(idx.length * 3), n2 = new Int8Array(idx.length * 3);
      for (let i = 0; i < idx.length; i++) for (let j = 0; j < 3; j++) { p2[i * 3 + j] = pos[idx[i] * 3 + j]; n2[i * 3 + j] = nrm[idx[i] * 3 + j]; }
      pos = p2; nrm = n2; b.drawArrays = true;
    }
    b.vbo = buffer(gl.ARRAY_BUFFER, pos);
    b.nbo = buffer(gl.ARRAY_BUFFER, nrm);
    b.count = idx.length;
    b.itype = idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    b.ibo = b.drawArrays ? null : buffer(gl.ELEMENT_ARRAY_BUFFER, idx);
    const e = b.edg;
    const seg = new Float32Array(e.length);
    for (let i = 0; i < e.length; i++) seg[i] = QMIN[i % 3] + e[i] * QSTEP[i % 3];
    b.segs = seg.length / 6;
    b.lbo = b.segs ? buffer(gl.ARRAY_BUFFER, lineCorners(seg)) : null;
  }
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.CULL_FACE);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return true;
}

function drawLines(buf, segs, off, color, alpha, widthPx, dash) {
  const L = progLine;
  gl.uniform3f(L.uni.uOff, off[0], off[1], off[2]);
  gl.uniform4f(L.uni.uColor, color[0], color[1], color[2], alpha);
  gl.uniform1f(L.uni.uWidth, widthPx * DPR);
  gl.uniform2f(L.uni.uDash, dash ? dash[0] : 0, dash ? dash[1] : 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  for (let s0 = 0; s0 < segs; s0 += QUAD_SEGS) {
    const n = Math.min(QUAD_SEGS, segs - s0), base = s0 * 128;
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, base);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, base + 12);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, base + 24);
    gl.drawElements(gl.TRIANGLES, n * 6, gl.UNSIGNED_SHORT, 0);
  }
}

function draw() {
  if (!gl || lost) return;
  resize();
  gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const m = matrices();
  const state = stateOf(k, u);
  // the headlight: from the camera, aimed a little below where it looks (as JDCAD's)
  const l = [-m.f[0] * 10, -m.f[1] * 10, -m.f[2] * 10 + 2];
  const ll = lenV(l);
  const eye = addS(cam.target, m.f, -cam.dist);

  // bodies
  const M = progMesh;
  gl.useProgram(M.p);
  gl.uniformMatrix4fv(M.uni.uView, false, m.view);
  gl.uniformMatrix4fv(M.uni.uProj, false, m.proj);
  gl.uniform3f(M.uni.uL, l[0] / ll, l[1] / ll, l[2] / ll);
  gl.uniform3f(M.uni.uEye, eye[0], eye[1], eye[2]);
  gl.uniform3f(M.uni.uFwd, m.f[0], m.f[1], m.f[2]);
  gl.uniform3f(M.uni.uAmbP, AMB_P[0], AMB_P[1], AMB_P[2]);
  gl.uniform3f(M.uni.uAmbN, AMB_N[0], AMB_N[1], AMB_N[2]);
  gl.uniform1f(M.uni.uOrtho, cam.ortho ? 1 : 0);
  gl.uniform3f(M.uni.uQmin, QMIN[0], QMIN[1], QMIN[2]);
  gl.uniform3f(M.uni.uQstep, QSTEP[0], QSTEP[1], QSTEP[2]);
  gl.enableVertexAttribArray(0);
  gl.enableVertexAttribArray(1);
  gl.disableVertexAttribArray(2);
  gl.enable(gl.POLYGON_OFFSET_FILL);
  gl.polygonOffset(1, 2);
  gl.disable(gl.BLEND);
  BODIES.forEach((b, i) => {
    const s = state[i];
    if (!s.show || !b.count) return;
    gl.uniform3f(M.uni.uOff, b.off[0] * s.t, b.off[1] * s.t, b.off[2] * s.t);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.vbo);
    gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.nbo);
    gl.vertexAttribPointer(1, 3, gl.BYTE, true, 0, 0);
    if (!b.drawArrays) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ibo);
    const draw = (first, count) => {
      if (b.drawArrays) gl.drawArrays(gl.TRIANGLES, first, count);
      else gl.drawElements(gl.TRIANGLES, count, b.itype, first * (b.itype === gl.UNSIGNED_INT ? 4 : 2));
    };
    // the parts a step puts on are all orange; else each run of faces in its own colour
    const runs = !s.tint && b.runs ? b.runs : [[0, b.count, s.tint ? COL.now : b.color]];
    for (const [first, count, c] of runs) {
      gl.uniform3f(M.uni.uColor, c[0], c[1], c[2]);
      draw(first, count);
    }
  });
  gl.disable(gl.POLYGON_OFFSET_FILL);

  // edges and trail lines
  const L = progLine;
  gl.useProgram(L.p);
  gl.uniformMatrix4fv(L.uni.uView, false, m.view);
  gl.uniformMatrix4fv(L.uni.uProj, false, m.proj);
  gl.uniform2f(L.uni.uRes, W, H);
  gl.uniform1f(L.uni.uNear, m.near);
  gl.enableVertexAttribArray(2);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIdx);
  gl.enable(gl.BLEND);
  BODIES.forEach((b, i) => {
    const s = state[i];
    if (!s.show || !b.lbo) return;
    drawLines(b.lbo, b.segs, b.off.map((v) => v * s.t), COL.edge, 0.92, EDGE_PX, null);
  });
  if (D.trails) {
    const pieces = piecesOf(k);
    const t = k === 0 ? 1 : 1 - u;
    if (pieces.length && t > 0) {
      const seg = [];
      for (const p of pieces) seg.push(...p.c, ...addS(p.c, p.off, t));
      gl.bindBuffer(gl.ARRAY_BUFFER, trailBuf);
      gl.bufferData(gl.ARRAY_BUFFER, lineCorners(seg), gl.DYNAMIC_DRAW);
      const dash = Math.min(2, Math.max(0.04, SCENE.ext / 90));
      drawLines(trailBuf, pieces.length, [0, 0, 0], COL.trail, 1, TRAIL_PX, [dash, dash * 0.7]);
    }
  }
  gl.disable(gl.BLEND);
}

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(canvas.clientWidth * DPR)), h = Math.max(1, Math.round(canvas.clientHeight * DPR));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  W = w; H = h;
}

let raf = 0;
function invalidate() { if (!raf) raf = requestAnimationFrame(frame); }
function frame() {
  raf = 0;
  if (fly) {
    const t = Math.min(1, (performance.now() - fly.t0) / FLY_MS);
    u = t >= 1 ? 1 : ease(t);
    if (t >= 1) fly = null; else invalidate();
  }
  draw();
}

// ================================================================== the steps
function go(to, { animate = true } = {}) {
  const t = Math.max(0, Math.min(N, Math.round(to)));
  const forward = t > k;
  k = t;
  if (animate && forward && k > 0) { u = 0; fly = { t0: performance.now() }; } else { u = 1; fly = null; }
  render();
  invalidate();
}
function play() {
  if (!N) return;
  if (k >= N) go(0, { animate: false });
  playing = true;
  advance();
  render();
}
function pause() {
  clearTimeout(timer);
  timer = 0;
  if (!playing) return;
  playing = false;
  render();
}
function advance() {
  if (!playing) return;
  if (k >= N) { pause(); return; }
  go(k + 1);
  timer = setTimeout(advance, FLY_MS + HOLD_MS);
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

function partsRows(tbody, rows) {
  for (const r of rows) {
    const tr = el('tr');
    tr.append(el('td', 'n', String(r.item ?? '')), el('td', 'n', String(r.qty ?? '')));
    const td = el('td', null, r.desc || '');
    if (r.detail) td.append(el('div', 'det', r.detail));
    tr.append(td);
    tbody.append(tr);
  }
}

const rows = [];
function buildList() {
  const list = $('list');
  const row = (i, label, icon, badge) => {
    const r = el('div', 'row');
    r.setAttribute('role', 'button');
    r.tabIndex = 0;
    const ic = el('span', 'ri');
    ic.innerHTML = icon || '';
    r.append(ic, el('span', 'rn', label));
    if (badge) r.append(el('span', 'rb', badge));
    r.onclick = () => { pause(); go(i); };
    r.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pause(); go(i); } };
    list.append(r);
    rows.push(r);
  };
  row(0, 'Overview', D.icons?.explode);
  STEPS.forEach((s, i) => row(i + 1, `${i + 1}. ${s.name}`, s.other ? D.icons?.bodies : D.icons?.['build-step'], String(s.bodies.length)));
}

let shownK = -1;
function render() {
  const s = k > 0 ? STEPS[k - 1] : null;
  $('where').textContent = k === 0 ? `Overview · ${plural(N, 'step')}` : `Step ${k} of ${N}`;
  $('sname').textContent = s ? s.name : D.name;
  $('first').disabled = k === 0;
  $('back').disabled = k === 0;
  $('next').disabled = k >= N;
  $('last').disabled = k >= N;
  const pb = $('play');
  pb.disabled = !N;
  pb.classList.toggle('on', playing);
  pb.title = playing ? 'Pause' : 'Play the steps';
  pb.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  rows.forEach((r, i) => r.classList.toggle('on', i === k));
  if (shownK === k) return;
  shownK = k;
  // the parts: the step's, or everything at the overview
  const tb = $('parts');
  tb.textContent = '';
  if (s) {
    $('partsHead').textContent = 'PARTS THIS STEP';
    if (s.parts.length) partsRows(tb, s.parts);
    else { const tr = el('tr'); const td = el('td', null, 'Nothing to count in this step.'); td.colSpan = 3; tr.append(td); tb.append(tr); }
  } else {
    $('partsHead').textContent = 'ALL PARTS';
    for (const sec of D.all || []) {
      const tr = el('tr', 'grp');
      const td = el('td', null, sec.label);
      td.colSpan = 3;
      tr.append(td);
      tb.append(tr);
      partsRows(tb, sec.rows);
    }
  }
  const apart = !!s && s.bodies.some((i) => moved(BODIES[i]));
  $('key').hidden = !s;
  $('keyText').textContent = `Orange: the parts this step puts on${apart ? `; they fly in to where they go${D.trails ? ' along the dashed lines' : ''}` : ''}.`;
  const note = s ? String(s.note || '').trim() : '';
  $('noteSec').hidden = !note;
  $('note').textContent = note;
}

// ================================================================== turning, zooming, moving
function orbit(dx, dy) {
  cam.yaw -= dx * 0.008;
  cam.pitch = Math.max(0.001, Math.min(Math.PI - 0.001, cam.pitch - dy * 0.008));
  invalidate();
}
function pan(dx, dy) {
  const { r, u: up } = axes();
  const wpp = (2 * cam.dist * Math.tan(cam.fov / 2)) / Math.max(1, canvas.clientHeight);
  cam.target = addS(addS(cam.target, r, -dx * wpp), up, dy * wpp);
  invalidate();
}
/** Zoom by `s` (> 1 = out) about the point under (x, y) (CSS pixels in the canvas). */
function zoomAt(x, y, s) {
  const lo = SCENE.r * 0.01, hi = SCENE.r * 60;
  const d2 = Math.max(lo, Math.min(hi, cam.dist * s));
  s = d2 / cam.dist;
  const { r, u: up } = axes();
  const hh = cam.dist * Math.tan(cam.fov / 2), hw = hh * (canvas.clientWidth / Math.max(1, canvas.clientHeight));
  const nx = (x / Math.max(1, canvas.clientWidth)) * 2 - 1, ny = 1 - (y / Math.max(1, canvas.clientHeight)) * 2;
  const p = addS(addS(cam.target, r, nx * hw), up, ny * hh);
  cam.target = addS(p, sub(cam.target, p), s);
  cam.dist = d2;
  invalidate();
}
function fit() {
  resize();
  fitPoints(cornersOf(stateOf(k, 1)));
  invalidate();
}

const pts = new Map();
let mode = null, pinch = null, lastTap = null;
const local = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
function hintGone() { $('vhint').classList.add('gone'); }

canvas.addEventListener('pointerdown', (e) => {
  canvas.focus({ preventScroll: true });
  canvas.setPointerCapture?.(e.pointerId);
  pts.set(e.pointerId, local(e));
  hintGone();
  if (pts.size >= 2) {
    const [a, b] = [...pts.values()];
    pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    mode = 'pinch';
  } else {
    mode = e.button === 2 || e.button === 1 || e.shiftKey ? 'pan' : 'orbit';
    if (e.pointerType === 'touch') {
      const now = performance.now(), p = local(e);
      if (lastTap && now - lastTap.t < 320 && Math.hypot(p[0] - lastTap.p[0], p[1] - lastTap.p[1]) < 30) { fit(); lastTap = null; } else lastTap = { t: now, p };
    }
  }
  e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  const was = pts.get(e.pointerId);
  if (!was) return;
  const p = local(e);
  pts.set(e.pointerId, p);
  if (mode === 'pinch' && pts.size >= 2) {
    const [a, b] = [...pts.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (pinch.d > 0 && d > 0) zoomAt(m[0], m[1], pinch.d / d);
    pan(m[0] - pinch.m[0], m[1] - pinch.m[1]);
    pinch = { d, m };
  } else if (mode === 'orbit') orbit(p[0] - was[0], p[1] - was[1]);
  else if (mode === 'pan') pan(p[0] - was[0], p[1] - was[1]);
});
const up = (e) => {
  pts.delete(e.pointerId);
  if (pts.size < 2) pinch = null;
  mode = pts.size === 1 ? 'orbit' : null;
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  hintGone();
  const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
  const p = local(e);
  zoomAt(p[0], p[1], Math.exp(Math.max(-1, Math.min(1, dy * 0.0015))));
}, { passive: false });
canvas.addEventListener('dblclick', (e) => { e.preventDefault(); fit(); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ================================================================== buttons and keys
$('first').onclick = () => { pause(); go(0); };
$('back').onclick = () => { pause(); go(k - 1); };
$('next').onclick = () => { pause(); go(k + 1); };
$('last').onclick = () => { pause(); go(N, { animate: false }); };
$('play').onclick = () => (playing ? pause() : play());
$('fit').onclick = fit;
document.addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const t = e.target;
  if (t && t !== canvas && t !== document.body && (t.tagName === 'BUTTON' || t.getAttribute?.('role') === 'button') && (e.key === ' ' || e.key === 'Enter')) return;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') { pause(); go(k + 1); }
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { pause(); go(k - 1); }
  else if (e.key === 'Home') { pause(); go(0); }
  else if (e.key === 'End') { pause(); go(N, { animate: false }); }
  else if (e.key === ' ') { if (playing) pause(); else play(); }
  else if (e.key === 'f' || e.key === 'F') fit();
  else return;
  e.preventDefault();
});

// ================================================================== start
(function start() {
  // the scene's size (the clip range and how far the zoom goes): everything, put together and pulled apart
  const span = (pts) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) for (let j = 0; j < 3; j++) { if (p[j] < lo[j]) lo[j] = p[j]; if (p[j] > hi[j]) hi[j] = p[j]; }
    return pts.length ? { lo, hi } : null;
  };
  const home = [];
  for (const b of BODIES) home.push([b.box[0], b.box[1], b.box[2]], [b.box[3], b.box[4], b.box[5]]);
  const all = span(cornersOf(stateOf(0, 1)).concat(home));
  if (all) {
    SCENE.c = [0, 1, 2].map((j) => (all.lo[j] + all.hi[j]) / 2);
    SCENE.r = Math.max(lenV(sub(all.hi, all.lo)) / 2, 1);
  }
  // the trail dashes are sized on the design put together, as in JDCAD
  const h = span(home);
  SCENE.ext = (h && lenV(sub(h.hi, h.lo))) || 12;
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) $('vhint').textContent = 'Drag to turn · pinch to zoom · two fingers to move · double-tap to fit';
  buildList();
  render();
  let ok = false;
  try { ok = setupGL(); } catch (err) { ok = false; console.error(err); }
  if (!ok) {
    $('nogl').hidden = false;
    $('vhint').hidden = true;
    $('fit').hidden = true;
    return;
  }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; try { initGL(); invalidate(); } catch (err) { console.error(err); } });
  resize();
  fit();
  const ro = window.ResizeObserver ? new ResizeObserver(() => invalidate()) : null;
  if (ro) ro.observe(canvas); else window.addEventListener('resize', invalidate);
})();
