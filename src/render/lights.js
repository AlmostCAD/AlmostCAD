// Scene lights (RENDER > SETUP > Scene Light): point, spot, area (a rectangle) and directional lights placed in the scene,
// kept with the design (doc.data.lights) and used by both the viewport's realistic look and the path tracer. Pure (no DOM,
// no three.js): the records, their words, their colour (a colour or a colour temperature in kelvin) and the physical
// numbers each renderer takes.
//
//   doc.data.lights = [{ id, name, kind: 'point' | 'spot' | 'area' | 'directional', on, at: [x, y, z] (inches),
//                        aim: [x, y, z] (the point it shines at: spot, area, directional), colorMode: 'color' | 'kelvin',
//                        color: '#rrggbb', kelvin, intensity (lm: point / spot / area; lx: directional),
//                        angle (degrees, the spot's whole cone), falloff (0..1, how much of the cone fades), width, height
//                        (inches, the area light) }]
//
// Light is RELATIVE, as the scene's brightness is (sceneSettings.js): the environment at 1000 lx lights a face looking up
// with 3 of the renderers' units, so 1 lx is UNITS_PER_LUX of them in both the viewport and the tracer.
import DEF from './data/render-defaults.json' with { type: 'json' };

export const LIGHT_KINDS = Object.freeze(['point', 'spot', 'area', 'directional']);
export const LIGHT_DEFAULTS = DEF.lights;
/** The renderers' units per lux (the environment at 1000 lx gives a face looking up 3.0: envfile ENV_TARGET_UP). */
export const UNITS_PER_LUX = 3 / 1000;
export const METRES_PER_INCH = 0.0254;
const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

const num = (v, lo, hi, fb) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
const vec = (v, fb) => (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? v.map((x) => Math.max(-1e6, Math.min(1e6, x))) : fb);

/** A light's words: 'Point Light' ... */
export const kindLabel = (kind) => LIGHT_DEFAULTS[kind]?.label || 'Light';
/** Its intensity's unit: 'lm' (point, spot, area) or 'lx' (directional). */
export const intensityUnit = (kind) => LIGHT_DEFAULTS[kind]?.unit || 'lm';
/** Does the kind shine one way (an aim point)? */
export const aims = (kind) => kind === 'spot' || kind === 'area' || kind === 'directional';

/** A new light of this kind at `at`, aimed at `aim` (default: straight down to the ground under it). */
export function newLight(kind, { id, name, at = [0, 0, 48], aim = null } = {}) {
  const d = LIGHT_DEFAULTS[kind] || LIGHT_DEFAULTS.point;
  const k = LIGHT_DEFAULTS[kind] ? kind : 'point';
  return cleanLight({
    id, name: name || kindLabel(k), kind: k, on: true, at, aim: aim || [at[0], at[1], 0],
    colorMode: 'color', color: DEF.lightColor, kelvin: DEF.kelvin, intensity: d.intensity,
    angle: LIGHT_DEFAULTS.spot.angle, falloff: LIGHT_DEFAULTS.spot.falloff,
    width: LIGHT_DEFAULTS.area.width, height: LIGHT_DEFAULTS.area.height,
  });
}

/** One light with every field present and in range (unknown keys dropped), or null when it is not a light. */
export function cleanLight(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  // only the record's own fields count (never one an object inherits)
  const o = Object.fromEntries(Object.entries(raw));
  const kind = LIGHT_KINDS.includes(o.kind) ? o.kind : null;
  if (!kind) return null;
  const d = LIGHT_DEFAULTS[kind];
  const at = vec(o.at, [0, 0, 48]);
  let aim = vec(o.aim, [at[0], at[1], 0]);
  // an aim on the light itself shines nowhere: straight down
  if (Math.hypot(aim[0] - at[0], aim[1] - at[1], aim[2] - at[2]) < 1e-6) aim = [at[0], at[1], at[2] - 1];
  const [aLo, aHi] = DEF.spotAngleRange, [sLo, sHi] = DEF.areaSideRange, [kLo, kHi] = DEF.kelvinRange;
  return {
    id: typeof o.id === 'string' && ID.test(o.id) ? o.id : 'light',
    name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 80) : kindLabel(kind),
    kind,
    on: o.on !== false,
    at,
    aim,
    colorMode: o.colorMode === 'kelvin' ? 'kelvin' : 'color',
    color: typeof o.color === 'string' && HEX.test(o.color) ? o.color.toLowerCase() : DEF.lightColor,
    kelvin: Math.round(num(o.kelvin, kLo, kHi, DEF.kelvin)),
    intensity: num(o.intensity, d.range[0], d.range[1], d.intensity),
    angle: num(o.angle, aLo, aHi, LIGHT_DEFAULTS.spot.angle),
    falloff: num(o.falloff, 0, 1, LIGHT_DEFAULTS.spot.falloff),
    width: num(o.width, sLo, sHi, LIGHT_DEFAULTS.area.width),
    height: num(o.height, sLo, sHi, LIGHT_DEFAULTS.area.height),
  };
}

/** The design's lights, cleaned (bad entries dropped, ids made unique). */
export function cleanLights(list) {
  const out = [];
  const seen = new Set();
  for (const o of Array.isArray(list) ? list : []) {
    const l = cleanLight(o);
    if (!l) continue;
    let id = l.id, n = 2;
    while (seen.has(id)) id = `${l.id}-${n++}`;
    seen.add(id);
    out.push({ ...l, id });
  }
  return out;
}

/** The next free name for a light of this kind: "Point Light 1", "Point Light 2" ... */
export function nextLightName(lights, kind) {
  const base = kindLabel(kind);
  const used = new Set((lights || []).map((l) => l.name));
  for (let i = 1; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}

// ------------------------------------------------------------------ colour
/**
 * A colour temperature (kelvin) as sRGB '#rrggbb': the usual fit to the black body's colour (warm under 6600 K, blue
 * above), good to a few percent between 1000 and 12000 K.
 */
export function kelvinToHex(k) {
  const t = Math.min(DEF.kelvinRange[1], Math.max(DEF.kelvinRange[0], Number(k) || DEF.kelvin)) / 100;
  let r, g, b;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * (t - 60) ** -0.1332047592;
    g = 288.1221695283 * (t - 60) ** -0.0755148492;
    b = 255;
  }
  const c = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
/** The colour the light shines: its colour, or its temperature's. */
export const lightHex = (l) => (l.colorMode === 'kelvin' ? kelvinToHex(l.kelvin) : l.color);

// ------------------------------------------------------------------ the renderers' numbers
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
export const lightDir = (l) => norm(sub(l.aim, l.at));

/**
 * The three.js-style intensity a light of this record takes, in a world measured in metres: point / spot candela
 * (lm / 4 pi; a spot's lm / pi, three's convention), an area light's nits (lm / (pi x its area in m2)), a directional
 * light's lux; all times UNITS_PER_LUX (the scene's relative light).
 */
export function physicalIntensity(l) {
  const I = Math.max(0, l.intensity);
  let v;
  if (l.kind === 'point') v = I / (4 * Math.PI);
  else if (l.kind === 'spot') v = I / Math.PI;
  else if (l.kind === 'area') {
    const a = Math.max(1e-6, l.width * METRES_PER_INCH * l.height * METRES_PER_INCH);
    v = I / (Math.PI * a);
  } else v = I;
  return v * UNITS_PER_LUX;
}

/**
 * The same light in a world measured in INCHES (the viewport): point and spot light fall off with the square of the
 * distance, which is (1 / 0.0254)^2 times larger in inches, so their intensity is that much larger; an area light's
 * nits and a directional light's lux do not depend on the unit (three's area light takes width and height in inches).
 */
export function viewportIntensity(l) {
  const v = physicalIntensity(l);
  return l.kind === 'point' || l.kind === 'spot' ? v / (METRES_PER_INCH * METRES_PER_INCH) : v;
}

/**
 * The lights that shine, as render data in the render frame (metres, Y up: scene.js's frame) for the path tracer:
 * [{kind, position, target, color, intensity, angle (radians, half cone), penumbra, width, height (metres)}].
 */
export function lightsToRender(lights, toPoint) {
  return cleanLights(lights).filter((l) => l.on && l.intensity > 0).map((l) => ({
    id: l.id,
    kind: l.kind,
    position: toPoint(l.at),
    target: toPoint(l.aim),
    color: lightHex(l),
    intensity: physicalIntensity(l),
    angle: (l.angle * Math.PI) / 360,
    penumbra: l.falloff,
    width: l.width * METRES_PER_INCH,
    height: l.height * METRES_PER_INCH,
  }));
}

/** What changed between two lights, as the undo step's words ('Edit Point Light 1'), or null. */
export function lightChange(a, b) {
  if (!a) return `Add ${b.name}`;
  if (!b) return `Delete ${a.name}`;
  const A = JSON.stringify(cleanLight(a)), B = JSON.stringify(cleanLight(b));
  if (A === B) return null;
  if (a.on !== b.on && JSON.stringify({ ...cleanLight(a), on: b.on }) === B) return `${b.on ? 'Turn on' : 'Turn off'} ${b.name}`;
  return `Edit ${b.name}`;
}

/** The light's line in the browser and the tool: "Spot Light 1 · 1600 lm · 4000 K". */
export function lightSummary(l) {
  const color = l.colorMode === 'kelvin' ? `${l.kelvin} K` : l.color;
  return `${l.name} · ${Math.round(l.intensity)} ${intensityUnit(l.kind)} · ${color}${l.on ? '' : ' · off'}`;
}
