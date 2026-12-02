// RENDER: procedural lighting environments, generated on the CPU from a small JSON recipe into an equirectangular
// RGBA float image. No image files, so no third-party licence and nothing to download; the same image lights the
// realistic viewport (through PMREM) and the path tracer (which samples the equirect directly).
//
// The image is in the render frame (Y up) and follows three.js's equirect convention: u = atan2(z, x) / 2pi + 0.5,
// v = asin(y) / pi + 0.5, row 0 = straight down. Recipes are written in JDcad's own terms instead: azimuth 0 = from
// the front (JDcad -Y, where the Front view stands), 90 = from the right (+X); elevation 90 = straight overhead (+Z).
//
// Radiance values are linear and relative (1 = a white card lit by the sky alone reads near 1): the exposure and
// brightness controls scale them, nothing here claims real lux.
//
// Pure: no DOM, no three.js.

const D2R = Math.PI / 180;

/** A recipe direction (azimuth, elevation in degrees, JDcad terms) as a render-frame unit vector. */
export function recipeDir(azDeg, elDeg) {
  const az = azDeg * D2R, el = elDeg * D2R;
  // JDcad: [sin(az)cos(el), -cos(az)cos(el), sin(el)] -> render frame [x, z, -y]
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}

/** A render-frame direction as recipe angles {az, el} in degrees (az in [-180, 180]). */
export function dirAngles(d) {
  return { az: Math.atan2(d[0], d[2]) / D2R, el: Math.asin(Math.max(-1, Math.min(1, d[1]))) / D2R };
}

/** The render-frame direction at the centre of pixel (i, j) of a w x h equirect image. */
export function pixelDir(i, j, w, h) {
  const lon = ((i + 0.5) / w - 0.5) * 2 * Math.PI;        // atan2(z, x)
  const lat = ((j + 0.5) / h - 0.5) * Math.PI;            // asin(y)
  const c = Math.cos(lat);
  return [c * Math.cos(lon), Math.sin(lat), c * Math.sin(lon)];
}

const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Linear radiance of the recipe's backdrop (the gradient) towards render-frame direction d. */
function backdrop(sky, d) {
  const y = d[1];
  if (y >= 0) return lerp3(sky.horizon, sky.top, Math.pow(y, sky.exponent ?? 0.6));
  // below the horizon: the floor colour, with a narrow soft band so the horizon is not a hard line
  return lerp3(sky.horizon, sky.bottom, smooth(0, sky.band ?? 0.08, -y));
}

/** How much of light L covers direction d (0 to 1, soft edge). */
function coverage(L, d) {
  const { az, el } = dirAngles(d);
  let daz = az - L.azimuth;
  daz -= 360 * Math.round(daz / 360);
  const del = el - L.elevation;
  const soft = Math.max(0.01, L.softness ?? 1.5);
  if (L.shape === 'disc') {
    // angular distance on the sphere
    const c = recipeDir(L.azimuth, L.elevation);
    const ang = Math.acos(Math.max(-1, Math.min(1, c[0] * d[0] + c[1] * d[1] + c[2] * d[2]))) / D2R;
    return 1 - smooth(L.size / 2 - soft / 2, L.size / 2 + soft / 2, ang);
  }
  // rect: width along the azimuth (shrunk towards the poles), height along the elevation
  const wx = Math.abs(daz) * Math.cos(el * D2R);
  const fx = 1 - smooth(L.width / 2 - soft / 2, L.width / 2 + soft / 2, wx);
  const fy = 1 - smooth(L.height / 2 - soft / 2, L.height / 2 + soft / 2, Math.abs(del));
  return fx * fy;
}

/**
 * Generate an environment. recipe: {
 *   sky: {top, horizon, bottom: [r, g, b] linear, exponent?, band?},
 *   lights: [{shape: 'rect' | 'disc', azimuth, elevation (deg), width, height (deg, rect) | size (deg, disc),
 *             radiance: [r, g, b] linear, softness? (deg)}],
 *   gain?: overall multiplier, targetUp?: see generateNormalized, dome?: see RECIPES (the viewport's, not used here) }
 * Returns {width, height, data: Float32Array RGBA}.
 */
export function generateEnvironment(recipe, width = 1024, height = 512) {
  const data = new Float32Array(width * height * 4);
  const lights = recipe.lights || [];
  const gain = recipe.gain ?? 1;
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const d = pixelDir(i, j, width, height);
      let c = backdrop(recipe.sky, d);
      for (const L of lights) {
        const f = coverage(L, d);
        if (f > 0) c = [c[0] + L.radiance[0] * f, c[1] + L.radiance[1] * f, c[2] + L.radiance[2] * f];
      }
      const o = (j * width + i) * 4;
      data[o] = c[0] * gain; data[o + 1] = c[1] * gain; data[o + 2] = c[2] * gain; data[o + 3] = 1;
    }
  }
  return { width, height, data };
}

/** Mean radiance of an equirect image over the whole sphere (solid-angle weighted), [r, g, b]. */
export function meanRadiance(img) {
  const { width: w, height: h, data } = img;
  const s = [0, 0, 0];
  let wsum = 0;
  for (let j = 0; j < h; j++) {
    const wt = Math.cos(((j + 0.5) / h - 0.5) * Math.PI);
    for (let i = 0; i < w; i++) {
      const o = (j * w + i) * 4;
      s[0] += data[o] * wt; s[1] += data[o + 1] * wt; s[2] += data[o + 2] * wt;
      wsum += wt;
    }
  }
  return s.map((v) => v / wsum);
}

/** Irradiance on a surface facing render-frame direction n (cosine weighted over the hemisphere), [r, g, b]. */
export function irradiance(img, n) {
  const { width: w, height: h, data } = img;
  const s = [0, 0, 0];
  const dLon = 2 * Math.PI / w, dLat = Math.PI / h;
  for (let j = 0; j < h; j++) {
    const lat = ((j + 0.5) / h - 0.5) * Math.PI;
    const dA = Math.cos(lat) * dLon * dLat;
    for (let i = 0; i < w; i++) {
      const d = pixelDir(i, j, w, h);
      const cos = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
      if (cos <= 0) continue;
      const o = (j * w + i) * 4;
      s[0] += data[o] * cos * dA; s[1] += data[o + 1] * cos * dA; s[2] += data[o + 2] * cos * dA;
    }
  }
  return s;
}

/**
 * An environment scaled so a face looking straight up receives `targetUp` (relative irradiance, luminance): every
 * environment then lights a part about as brightly, whatever its recipe's raw numbers. Measured on a small copy.
 */
export function generateNormalized(recipe, width = 1024, height = 512) {
  const img = generateEnvironment(recipe, width, height);
  if (!recipe.targetUp) return img;
  const probe = generateEnvironment(recipe, 128, 64);
  const e = irradiance(probe, [0, 1, 0]);
  const lum = 0.2126 * e[0] + 0.7152 * e[1] + 0.0722 * e[2];
  if (!(lum > 0)) return img;
  const k = recipe.targetUp / lum;
  for (let i = 0; i < img.data.length; i += 4) { img.data[i] *= k; img.data[i + 1] *= k; img.data[i + 2] *= k; }
  return img;
}

/**
 * The Design workspace's environments (Display Settings > Environment), drawn from recipes
 * (no photo files). Photo Booth is the default.
 */
export const DISPLAY_ENVIRONMENTS = [
  { id: 'photoBooth', label: 'Photo Booth' },
  { id: 'greyRoom', label: 'Grey Room' },
  { id: 'darkSky', label: 'Dark Sky' },
  { id: 'tranquilityBlue', label: 'Tranquility Blue' },
  { id: 'infinityPool', label: 'Infinity Pool' },
  { id: 'riverRubicon', label: 'River Rubicon' },
];

/**
 * The built-in recipes. Values are relative linear radiance. Tuned so finishes read: softboxes several times the walls,
 * a floor darker than the walls (a shiny side face seen from above mirrors the floor), and floor-standing strip lights
 * that reach below the horizon so side faces of metal parts catch a bright band that moves as the view turns.
 * targetUp: see generateNormalized. dome: how bright the environment looks behind the design when Environment Dome is
 * on (a multiplier on the picture only; lighting is unchanged), so Photo Booth's backdrop reads white.
 */
export const RECIPES = {
  // white studio: a big overhead softbox, a tall key strip front left, a fill strip front right, a rim behind and two
  // narrow kickers; light walls, a grey floor
  photoBooth: {
    targetUp: 3.2,
    dome: 2.45,
    sky: { top: [0.85, 0.85, 0.86], horizon: [0.58, 0.58, 0.59], bottom: [0.34, 0.34, 0.35], exponent: 0.7, band: 0.9 },
    lights: [
      { shape: 'rect', azimuth: 0, elevation: 76, width: 60, height: 40, radiance: [6, 6, 6], softness: 4 },
      { shape: 'rect', azimuth: -55, elevation: 6, width: 14, height: 62, radiance: [8, 8, 8], softness: 3 },
      { shape: 'rect', azimuth: 60, elevation: 4, width: 10, height: 56, radiance: [3.2, 3.2, 3.25], softness: 3 },
      { shape: 'rect', azimuth: 180, elevation: 30, width: 50, height: 16, radiance: [5, 5, 5], softness: 3 },
      { shape: 'rect', azimuth: 120, elevation: 0, width: 8, height: 50, radiance: [2.5, 2.5, 2.5], softness: 3 },
      { shape: 'rect', azimuth: -130, elevation: 2, width: 8, height: 50, radiance: [2.5, 2.5, 2.5], softness: 3 },
    ],
  },
  // a neutral grey room: a ceiling panel, a window to the left, a dim strip to the right
  greyRoom: {
    targetUp: 2.9,
    dome: 1.4,
    sky: { top: [0.5, 0.5, 0.51], horizon: [0.36, 0.36, 0.37], bottom: [0.2, 0.2, 0.205], exponent: 0.7, band: 0.9 },
    lights: [
      { shape: 'rect', azimuth: 0, elevation: 82, width: 50, height: 50, radiance: [5, 5, 5], softness: 4 },
      { shape: 'rect', azimuth: -90, elevation: 14, width: 36, height: 30, radiance: [4.6, 4.7, 5], softness: 3 },
      { shape: 'rect', azimuth: 70, elevation: 4, width: 10, height: 50, radiance: [2, 2, 2], softness: 3 },
    ],
  },
  // night: a dark sky with a glow at the horizon, one strong key, a cool rim and two low strips; high contrast
  darkSky: {
    targetUp: 2.6,
    dome: 1,
    sky: { top: [0.025, 0.03, 0.06], horizon: [0.2, 0.21, 0.26], bottom: [0.07, 0.07, 0.08], exponent: 0.45, band: 0.5 },
    lights: [
      { shape: 'rect', azimuth: -35, elevation: 45, width: 30, height: 26, radiance: [14, 14, 14], softness: 4 },
      { shape: 'rect', azimuth: 150, elevation: 18, width: 12, height: 56, radiance: [7, 8, 10], softness: 3 },
      { shape: 'rect', azimuth: 60, elevation: 0, width: 12, height: 50, radiance: [3, 3.2, 4], softness: 3 },
      { shape: 'rect', azimuth: -110, elevation: 0, width: 10, height: 50, radiance: [2, 2.1, 2.6], softness: 3 },
    ],
  },
  // a calm blue sky with a soft sun, pale ground
  tranquilityBlue: {
    targetUp: 3.0,
    dome: 1,
    sky: { top: [0.3, 0.45, 0.72], horizon: [0.78, 0.84, 0.9], bottom: [0.34, 0.36, 0.39], exponent: 0.55, band: 0.5 },
    lights: [{ shape: 'disc', azimuth: -30, elevation: 55, size: 10, radiance: [60, 58, 54], softness: 3 }],
  },
  // bright sky over water: a small, strong sun
  infinityPool: {
    targetUp: 3.2,
    dome: 1,
    sky: { top: [0.28, 0.48, 0.82], horizon: [0.88, 0.92, 0.96], bottom: [0.2, 0.28, 0.34], exponent: 0.5, band: 0.4 },
    lights: [{ shape: 'disc', azimuth: 40, elevation: 40, size: 6, radiance: [110, 105, 95], softness: 2 }],
  },
  // warm afternoon outdoors: blue sky, earth below, low sun
  riverRubicon: {
    targetUp: 3.0,
    dome: 1,
    sky: { top: [0.42, 0.58, 0.85], horizon: [0.82, 0.84, 0.82], bottom: [0.24, 0.23, 0.2], exponent: 0.55, band: 0.45 },
    lights: [{ shape: 'disc', azimuth: -60, elevation: 32, size: 5, radiance: [130, 115, 90], softness: 2 }],
  },
  // ---- RENDER's studio environments (Scene Settings > Environment Library; JDcad's own
  // recipes)
  // a mid-grey studio with crisp-edged strips: highlights with hard edges on polished metal
  sharpHighlights: {
    targetUp: 3.0,
    dome: 1.6,
    sky: { top: [0.32, 0.32, 0.32], horizon: [0.24, 0.24, 0.24], bottom: [0.12, 0.12, 0.12], exponent: 0.8, band: 0.6 },
    lights: [
      { shape: 'rect', azimuth: -45, elevation: 20, width: 9, height: 55, radiance: [26, 26, 26], softness: 0.5 },
      { shape: 'rect', azimuth: 55, elevation: 15, width: 7, height: 50, radiance: [12, 12, 12.3], softness: 0.5 },
      { shape: 'rect', azimuth: 10, elevation: 72, width: 36, height: 12, radiance: [16, 16, 16], softness: 0.5 },
      { shape: 'rect', azimuth: 175, elevation: 28, width: 30, height: 9, radiance: [18, 18, 18], softness: 0.5 },
    ],
  },
  // big diffuse boxes in a light room: soft shading, low contrast
  softLight: {
    targetUp: 3.2,
    dome: 1.9,
    sky: { top: [0.82, 0.82, 0.82], horizon: [0.66, 0.66, 0.66], bottom: [0.4, 0.4, 0.4], exponent: 0.8, band: 0.9 },
    lights: [
      { shape: 'rect', azimuth: 0, elevation: 65, width: 100, height: 50, radiance: [3.2, 3.2, 3.2], softness: 14 },
      { shape: 'rect', azimuth: -70, elevation: 15, width: 50, height: 50, radiance: [2.6, 2.6, 2.6], softness: 12 },
      { shape: 'rect', azimuth: 70, elevation: 15, width: 40, height: 45, radiance: [1.8, 1.8, 1.8], softness: 12 },
    ],
  },
  // a warm studio (warm-white, mild: metals keep their colour): key front left, a top box, a rim behind
  warmLight: {
    targetUp: 3.0,
    dome: 1.8,
    sky: { top: [0.62, 0.575, 0.52], horizon: [0.5, 0.46, 0.415], bottom: [0.27, 0.25, 0.225], exponent: 0.8, band: 0.8 },
    lights: [
      { shape: 'rect', azimuth: -40, elevation: 30, width: 28, height: 40, radiance: [12, 11.1, 10], softness: 4 },
      { shape: 'rect', azimuth: 0, elevation: 75, width: 50, height: 30, radiance: [6, 5.55, 5], softness: 6 },
      { shape: 'rect', azimuth: 160, elevation: 25, width: 40, height: 14, radiance: [8, 7.4, 6.65], softness: 3 },
    ],
  },
  // a cool studio (daylight shade, mild): key front right, a top box, a rim behind
  coolLight: {
    targetUp: 3.0,
    dome: 1.8,
    sky: { top: [0.53, 0.56, 0.61], horizon: [0.44, 0.46, 0.5], bottom: [0.22, 0.23, 0.25], exponent: 0.8, band: 0.8 },
    lights: [
      { shape: 'rect', azimuth: 40, elevation: 30, width: 28, height: 40, radiance: [10.2, 10.9, 12], softness: 4 },
      { shape: 'rect', azimuth: 0, elevation: 75, width: 50, height: 30, radiance: [5.1, 5.45, 6], softness: 6 },
      { shape: 'rect', azimuth: -160, elevation: 25, width: 40, height: 14, radiance: [6.8, 7.25, 8], softness: 3 },
    ],
  },
  // a dim room under a ceiling of square panels all around: shiny parts show the grid from any side, curves show how
  // they bend; grey walls so faces that mirror them still read
  gridLight: {
    targetUp: 2.8,
    dome: 1.2,
    sky: { top: [0.2, 0.2, 0.2], horizon: [0.26, 0.26, 0.26], bottom: [0.13, 0.13, 0.13], exponent: 0.8, band: 0.6 },
    lights: [
      ...[[36, 12], [54, 8], [70, 4]].flatMap(([elevation, n], r) => Array.from({ length: n }, (_, k) => ({
        shape: 'rect', azimuth: -180 + (360 / n) * k + (r % 2 ? 180 / n : 0), elevation, width: 12, height: 9, radiance: [10, 10, 10], softness: 0.6,
      }))),
      { shape: 'disc', azimuth: 0, elevation: 90, size: 10, radiance: [10, 10, 10], softness: 0.6 },
      { shape: 'rect', azimuth: 0, elevation: 5, width: 60, height: 4, radiance: [6, 6, 6], softness: 0.6 },
    ],
  },
  // a dark room lit from behind and the sides: bright outlines on the edges, a weak front fill
  rimHighlights: {
    targetUp: 2.4,
    dome: 1,
    sky: { top: [0.08, 0.08, 0.08], horizon: [0.13, 0.13, 0.13], bottom: [0.05, 0.05, 0.05], exponent: 0.8, band: 0.6 },
    lights: [
      // low strips behind on both sides (about the part's height, as a photographer sets rim lights): they outline the
      // sides without flooding faces that look up
      { shape: 'rect', azimuth: -140, elevation: 0, width: 6, height: 24, radiance: [9, 9, 9], softness: 1 },
      { shape: 'rect', azimuth: 140, elevation: 0, width: 6, height: 24, radiance: [9, 9, 9], softness: 1 },
      { shape: 'rect', azimuth: 180, elevation: 50, width: 40, height: 6, radiance: [14, 14, 14], softness: 1 },
      { shape: 'rect', azimuth: 0, elevation: 25, width: 40, height: 25, radiance: [2.6, 2.6, 2.6], softness: 8 },
    ],
  },
  // a soft white studio: big overhead softbox, two tall strips left and right, a light grey sweep
  studio: {
    sky: { top: [0.9, 0.9, 0.92], horizon: [0.62, 0.63, 0.65], bottom: [0.32, 0.32, 0.33], exponent: 0.7 },
    lights: [
      { shape: 'rect', azimuth: 0, elevation: 70, width: 60, height: 30, radiance: [14, 14, 14], softness: 3 },
      { shape: 'rect', azimuth: -70, elevation: 20, width: 14, height: 40, radiance: [9, 9, 9], softness: 2 },
      { shape: 'rect', azimuth: 75, elevation: 25, width: 10, height: 36, radiance: [6, 6, 6.3], softness: 2 },
    ],
  },
  // dark room, one key light: for checks that need a known light direction
  dark: {
    sky: { top: [0.02, 0.02, 0.02], horizon: [0.015, 0.015, 0.015], bottom: [0.005, 0.005, 0.005] },
    lights: [{ shape: 'disc', azimuth: 0, elevation: 89, size: 20, radiance: [40, 40, 40], softness: 2 }],
  },
};
