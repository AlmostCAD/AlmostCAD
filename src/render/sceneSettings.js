// RENDER's Scene Settings (Setup > Scene Settings): the lighting environment, its brightness and rotation, the
// background, the ground plane, the camera (type, focal length, exposure) and the picture's aspect ratio. They belong to
// the design (doc.data.scene); Save As Defaults keeps a set in the preferences for every design that has none of its own.
// SCENE_DEFAULTS are JDcad's own values (1000 lx, grey 178, Perspective, 90 mm, Sharp Highlights) with the ground plane on.
//
// Units: lengths in inches, angles in radians (degrees only in the boxes), brightness in lux and exposure in EV — both
// RELATIVE (1000 lx at EV_REF draws as DESIGN's Quality look does; nothing here claims a calibrated camera). A higher
// exposure value darkens the picture, as a camera's does.
//
// Pure: no DOM, no three.js.

export const LUX_REF = 1000;
/** The exposure value that draws 1000 lx as DESIGN's Quality look (an incident-light meter's reading of 1000 lx at ISO 100). */
export const EV_REF = 8.6;

export const SCENE_DEFAULTS = Object.freeze({
  environment: 'sharpHighlights',
  brightness: 1000,          // lx
  rotation: 0,               // radians about the up axis
  background: 'color',       // 'color' | 'environment'
  color: '#b2b2b2',          // the solid background: 178, 178, 178
  ground: true,              // Ground Plane: the soft shadow under the design
  groundOffset: 0,           // inches above the lowest point of what is shown (negative: below it)
  camera: 'perspective',     // 'perspective' | 'orthographic'
  focalLength: 90,           // mm, a 35 mm camera's lens (the picture's height is the 24 mm side)
  exposure: EV_REF,          // EV
  aspect: 'viewport',        // ASPECTS id
  aspectW: 16,               // Custom: the ratio's two sides
  aspectH: 9,
  // --- 0.113.0 c115r --- depth of field (the path tracer's camera): off by default
  dof: false,
  focusDistance: 48,         // inches from the camera to what is sharp
  fStop: 4,                  // the aperture: a smaller number blurs more
});

/** What a box or a tool may set (the sliders cover the usual part of it: SLIDERS). */
export const LIMITS = Object.freeze({
  brightness: [0, 100000],
  rotation: [-Math.PI, Math.PI],
  groundOffset: [-10000, 10000],
  focalLength: [5, 1000],
  exposure: [-15, 25],
  aspectSide: [0.01, 10000],
  focusDistance: [0.1, 100000],   // (0.113.0 c115r)
  fStop: [0.5, 64],
});
/** A custom picture is at most ten times as wide as it is tall, or as tall as it is wide (a hairline frame shows nothing). */
export const ASPECT_LIMIT = 10;
/** The sliders: brightness and focal length move on a log scale (1000 lx sits in the middle of a usable range). */
export const SLIDERS = Object.freeze({
  brightness: { min: 10, max: 100000, log: true },
  rotation: { min: -180, max: 180 },
  focalLength: { min: 10, max: 300, log: true },
  exposure: { min: -15, max: 25 },
});

export const ASPECTS = Object.freeze([
  { id: 'viewport', label: 'Current Viewport' },
  { id: '1:1', label: '1:1' },
  { id: '4:3', label: '4:3' },
  { id: '16:9', label: '16:9' },
  { id: '5:4', label: '5:4' },
  { id: '4:5', label: '4:5' },
  { id: 'custom', label: 'Custom' },
]);
const ASPECT_IDS = new Set(ASPECTS.map((a) => a.id));

export const BACKGROUNDS = Object.freeze([{ id: 'color', label: 'Solid Color' }, { id: 'environment', label: 'Environment' }]);
export const CAMERAS = Object.freeze([{ id: 'perspective', label: 'Perspective' }, { id: 'orthographic', label: 'Orthographic' }]);

/** A built-in environment's id (envgen.js recipe or a bundled file) or a file of My Environments ('my:<file name>'). */
export const ENV_ID = /^(?:[A-Za-z][A-Za-z0-9]{0,63}|my:[^\\/:*?"<>|\u0000-\u001f]{1,160}\.(?:hdr|exr))$/i;

const num = (v, lo, hi, fb) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
const HEX = /^#[0-9a-f]{6}$/i;

/**
 * A complete scene from anything (a design's field, the preferences, a tool's input): every field checked and kept in
 * range, unknown keys dropped, missing ones from `base`.
 */
export function cleanScene(o, base = SCENE_DEFAULTS) {
  const s = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  const b = base === SCENE_DEFAULTS ? SCENE_DEFAULTS : cleanScene(base);
  const own = (k) => Object.hasOwn(s, k);
  const out = {
    environment: own('environment') && typeof s.environment === 'string' && ENV_ID.test(s.environment) && s.environment !== '__proto__' ? s.environment : b.environment,
    brightness: num(own('brightness') ? s.brightness : undefined, ...LIMITS.brightness, b.brightness),
    rotation: wrapAngle(num(own('rotation') ? s.rotation : undefined, -1e6, 1e6, b.rotation)),
    background: own('background') && BACKGROUNDS.some((x) => x.id === s.background) ? s.background : b.background,
    color: own('color') && typeof s.color === 'string' && HEX.test(s.color) ? s.color.toLowerCase() : b.color,
    ground: own('ground') && typeof s.ground === 'boolean' ? s.ground : b.ground,
    groundOffset: num(own('groundOffset') ? s.groundOffset : undefined, ...LIMITS.groundOffset, b.groundOffset),
    camera: own('camera') && CAMERAS.some((x) => x.id === s.camera) ? s.camera : b.camera,
    focalLength: num(own('focalLength') ? s.focalLength : undefined, ...LIMITS.focalLength, b.focalLength),
    exposure: num(own('exposure') ? s.exposure : undefined, ...LIMITS.exposure, b.exposure),
    aspect: own('aspect') && typeof s.aspect === 'string' && ASPECT_IDS.has(s.aspect) ? s.aspect : b.aspect,
    aspectW: num(own('aspectW') ? s.aspectW : undefined, ...LIMITS.aspectSide, b.aspectW),
    aspectH: num(own('aspectH') ? s.aspectH : undefined, ...LIMITS.aspectSide, b.aspectH),
    dof: own('dof') && typeof s.dof === 'boolean' ? s.dof : b.dof,
    focusDistance: num(own('focusDistance') ? s.focusDistance : undefined, ...LIMITS.focusDistance, b.focusDistance),
    fStop: num(own('fStop') ? s.fStop : undefined, ...LIMITS.fStop, b.fStop),
  };
  // the custom proportions within 1:10 .. 10:1 (the longer side kept, the other brought in)
  const lo = LIMITS.aspectSide[0], r = out.aspectW / out.aspectH;
  if (r > ASPECT_LIMIT) { out.aspectH = out.aspectW / ASPECT_LIMIT; if (out.aspectH < lo) { out.aspectH = lo; out.aspectW = lo * ASPECT_LIMIT; } }
  else if (r < 1 / ASPECT_LIMIT) { out.aspectW = out.aspectH / ASPECT_LIMIT; if (out.aspectW < lo) { out.aspectW = lo; out.aspectH = lo * ASPECT_LIMIT; } }
  return out;
}

/** An angle within -pi..pi: one already there stays as it is (-180° stays -180°), others are turned into (-pi, pi]. */
export function wrapAngle(a) {
  if (!Number.isFinite(a)) return 0;
  if (a >= -Math.PI && a <= Math.PI) return Math.abs(a) < 1e-12 ? 0 : a;
  let r = a % (2 * Math.PI);
  if (r > Math.PI) r -= 2 * Math.PI;
  if (r <= -Math.PI) r += 2 * Math.PI;
  return Math.abs(r) < 1e-12 ? 0 : r;
}

/** The fields that differ between two scenes (both cleaned). */
export function sceneChanges(a, b) {
  const A = cleanScene(a), B = cleanScene(b);
  return Object.keys(SCENE_DEFAULTS).filter((k) => (typeof A[k] === 'number' ? Math.abs(A[k] - B[k]) > 1e-9 : A[k] !== B[k]));
}

const UNDO_WORDS = {
  environment: 'Change environment', brightness: 'Change brightness', rotation: 'Change rotation', background: 'Change background',
  color: 'Change background color', ground: 'Change ground plane', groundOffset: 'Change ground offset', camera: 'Change camera',
  focalLength: 'Change focal length', exposure: 'Change exposure', aspect: 'Change aspect ratio', aspectW: 'Change aspect ratio',
  aspectH: 'Change aspect ratio',
  dof: 'Change depth of field', focusDistance: 'Change focus distance', fStop: 'Change aperture',
};
/** The undo step's words for a change of these fields. */
export function changeLabel(keys) {
  const words = [...new Set(keys.map((k) => UNDO_WORDS[k]).filter(Boolean))];
  return words.length === 1 ? words[0] : 'Change scene settings';
}

// ------------------------------------------------------------------ light and exposure
/** How much brighter the environment lights the design than at 1000 lx. */
export const lightScale = (scene) => Math.max(0, scene.brightness) / LUX_REF;
/** The picture's exposure as a multiplier on the light (1 at EV_REF; one EV up halves it). */
export const exposureScale = (scene) => 2 ** (EV_REF - scene.exposure);

// ------------------------------------------------------------------ camera and frame
const D2R = Math.PI / 180;
/** A lens's vertical field of view (degrees) on a 35 mm camera: the picture's height is the 24 mm side. */
export const lensFov = (focalMm) => 2 * Math.atan(12 / Math.max(1e-3, focalMm)) / D2R;
/** The focal length (mm) that gives this vertical field of view (degrees). */
export const focalForFov = (fovDeg) => 12 / Math.tan(Math.max(1e-6, fovDeg) * D2R / 2);

/** The picture's proportions (width / height) for a canvas of these proportions. */
export function aspectRatio(scene, canvasRatio = 16 / 9) {
  if (scene.aspect === 'viewport') return canvasRatio > 0 ? canvasRatio : 16 / 9;
  if (scene.aspect === 'custom') return scene.aspectW / scene.aspectH;
  const [w, h] = scene.aspect.split(':').map(Number);
  return w / h;
}

/** The frame (the picture) inside a canvas of width x height pixels: {x, y, w, h}, centred, as large as fits. */
export function frameRect(width, height, ratio) {
  const W = Math.max(1, width), H = Math.max(1, height);
  if (!(ratio > 0)) return { x: 0, y: 0, w: W, h: H };
  let w = W, h = W / ratio;
  if (h > H) { h = H; w = H * ratio; }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/**
 * The canvas camera's vertical field of view (degrees) so that the frame's height spans the lens's: when the frame is
 * shorter than the canvas the camera sees more above and below it.
 */
export function cameraFov(scene, width, height) {
  const lens = lensFov(scene.focalLength);
  const fr = frameRect(width, height, aspectRatio(scene, width / Math.max(1, height)));
  const k = Math.max(1, height) / Math.max(1e-6, fr.h);
  return 2 * Math.atan(Math.tan(lens * D2R / 2) * k) / D2R;
}

/** The camera distance that keeps what the view shows the same size when its field of view goes from `fromDeg` to `toDeg`. */
export const keepFraming = (dist, fromDeg, toDeg) => dist * Math.tan(fromDeg * D2R / 2) / Math.tan(toDeg * D2R / 2);

// ------------------------------------------------------------------ boxes and sliders
const round = (v, d) => { const k = 10 ** d; return Math.round(v * k) / k; };
const trimNum = (v, d) => String(round(v, d));
const unitRe = (u) => new RegExp(`^\\s*([-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?)\\s*(?:${u})?\\s*$`, 'i');

export const fmtLux = (v) => `${trimNum(v, v < 10 ? 2 : 0)} lx`;
export const fmtFocal = (v) => `${trimNum(v, 1)} mm`;
export const fmtEV = (v) => `${trimNum(v, 1)} EV`;
export const fmtDeg = (rad) => `${trimNum(rad / D2R, 1)}°`;
export const fmtFStop = (v) => `f/${trimNum(v, 1)}`;

/** A box's text as a number in its unit, or null. kind: 'lux' | 'focal' | 'ev' | 'deg' (returns radians) | 'ratio'. */
export function parseBox(kind, text) {
  const t = String(text ?? '');
  const re = { lux: unitRe('lx|lux'), focal: unitRe('mm'), ev: unitRe('ev'), deg: unitRe('°|deg|degrees?'), ratio: unitRe('') }[kind];
  if (kind === 'fstop') { const f = /^\s*(?:f\s*\/?\s*)?((?:\d+\.?\d*|\.\d+))\s*$/i.exec(t); return f ? Number(f[1]) : null; }
  const m = re && re.exec(t);
  if (!m) return null;
  const v = Number(m[1]);
  if (!Number.isFinite(v)) return null;
  return kind === 'deg' ? v * D2R : v;
}

/** A value's place on its slider (0..1) and back: SLIDERS[key]. Values out of the slider's range sit at its ends. */
export function toSlider(key, v) {
  const s = SLIDERS[key];
  const x = key === 'rotation' ? v / D2R : v;
  if (s.log) return Math.min(1, Math.max(0, Math.log(Math.max(s.min, x) / s.min) / Math.log(s.max / s.min)));
  return Math.min(1, Math.max(0, (x - s.min) / (s.max - s.min)));
}
export function fromSlider(key, t) {
  const s = SLIDERS[key];
  const u = Math.min(1, Math.max(0, t));
  let x = s.log ? s.min * (s.max / s.min) ** u : s.min + (s.max - s.min) * u;
  // round to what the box shows, so a slider never writes more digits than you can read
  if (key === 'brightness') x = x < 10 ? round(x, 2) : x < 1000 ? Math.round(x) : Math.round(x / 10) * 10;
  else if (key === 'focalLength') x = round(x, x < 50 ? 1 : 0);
  else x = round(x, 1);
  return key === 'rotation' ? x * D2R : x;
}

// ------------------------------------------------------------------ Capture Image sizes
const NAMED_169 = new Map([[1280, 'HD'], [1920, 'Full HD'], [3840, '4K']]);
export const MAX_CAPTURE = 4096;   // a side: 4096 x 4096 with MSAA is about 0.5 GB of GPU memory

/**
 * The sizes Capture Image offers for a picture of this ratio: the frame as it is on screen, then 1280, 1920 and 3840 wide
 * (the 16:9 ones named as screens are), then Custom. [{id, label, w, h}]
 */
export function captureSizes(ratio, viewW, viewH) {
  const r = ratio > 0 ? ratio : 16 / 9;
  const is169 = Math.abs(r - 16 / 9) < 1e-3;
  const view = captureFit(r, { w: viewW });
  const out = [{ id: 'view', label: `Current View (${view.w} x ${view.h})`, w: view.w, h: view.h }];
  // each as it will be saved: a tall frame's 3840 wide is brought down to 4096 tall
  for (const w of [1280, 1920, 3840]) {
    const f = captureFit(r, { w });
    out.push({ id: String(w), label: `${f.w} x ${f.h}${is169 && NAMED_169.has(w) ? ` (${NAMED_169.get(w)})` : ''}`, w: f.w, h: f.h });
  }
  out.push({ id: 'custom', label: 'Custom', w: 0, h: 0 });
  return out;
}

/** The smallest side of a picture. */
export const MIN_CAPTURE = 16;
/**
 * A picture's size in these proportions from one side ({w} or {h}): both sides kept within MIN_CAPTURE..MAX_CAPTURE
 * (the side given gives way when the other would leave it). Proportions past MAX / MIN (never a scene's) clamp each side.
 */
export function captureFit(ratio, { w = null, h = null }) {
  const r = ratio > 0 && Number.isFinite(ratio) ? ratio : 16 / 9;
  const lo = MIN_CAPTURE, hi = MAX_CAPTURE;
  let W = w != null ? Number(w) : Number(h) * r;
  if (!Number.isFinite(W)) W = 1920;
  const wMin = Math.max(lo, lo * r), wMax = Math.min(hi, hi * r);
  if (wMin <= wMax) W = Math.min(wMax, Math.max(wMin, W));
  const clampPx = (v) => Math.max(lo, Math.min(hi, Math.round(v)));
  return { w: clampPx(W), h: clampPx(W / r) };
}

// --- 0.113.0 c115r --- depth of field
/**
 * The path tracer's depth of field for a scene: null when it is off or the camera is orthographic, else {fStop,
 * focusDistance (metres), apertureBlades}. The tracer's camera is a 35 mm camera with the scene's lens.
 */
export function dofFor(scene, metresPerInch = 0.0254) {
  if (!scene?.dof || scene.camera === 'orthographic') return null;
  return { fStop: scene.fStop, focusDistance: scene.focusDistance * metresPerInch, apertureBlades: 0 };
}
