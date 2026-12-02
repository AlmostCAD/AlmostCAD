// RENDER, the GPU side: builds a three.js scene from render scene data (src/render/scene.js) and drives the WebGPU path
// tracer (three-gpu-pathtracer) on its own canvas. Bundled on its own (three/webgpu has its own copy of three's core),
// so nothing crosses from the app but plain data: the render frame (metres, Y up), typed arrays it owns, numbers.

import * as THREE from 'three/webgpu';
import { MeshBVH, SAH } from 'three-mesh-bvh';
import { WebGPUPathTracer, OIDNDenoiser } from 'three-gpu-pathtracer/webgpu';
import { PhysicalCamera } from 'three-gpu-pathtracer/src/objects/PhysicalCamera.js';
import { initUNetFromURL } from 'oidn-webgpu';

/** What this computer's WebGPU offers: {ok, reason?, adapter: {vendor, architecture, description, fallback}, limits, features}. */
export async function probeGPU({ allowFallback = false } = {}) {
  if (typeof navigator === 'undefined' || !navigator.gpu) return { ok: false, reason: 'no-webgpu' };
  let a = null;
  try { a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch (e) { return { ok: false, reason: `adapter-error: ${e.message}` }; }
  if (!a) return { ok: false, reason: 'no-adapter' };
  const i = a.info || {};
  const fallback = !!(i.isFallbackAdapter ?? a.isFallbackAdapter);
  const L = a.limits;
  const out = {
    ok: !fallback || allowFallback,
    adapter: { vendor: i.vendor || '', architecture: i.architecture || '', device: i.device || '', description: i.description || '', fallback },
    limits: {
      maxBufferSize: L.maxBufferSize,
      maxStorageBufferBindingSize: L.maxStorageBufferBindingSize,
      maxTextureDimension2D: L.maxTextureDimension2D,
      maxStorageBuffersPerShaderStage: L.maxStorageBuffersPerShaderStage,
      maxComputeWorkgroupStorageSize: L.maxComputeWorkgroupStorageSize,
    },
    features: [...a.features].sort(),
  };
  if (!out.ok) out.reason = 'fallback-adapter';
  return out;
}

const TONE = { none: THREE.NoToneMapping, neutral: THREE.NeutralToneMapping, agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping };

/** A material record (glTF-named fields, sRGB hex colours) as a three.js physical material. */
export function toThreeMaterial(r) {
  const m = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(r.color), metalness: r.metalness ?? 0, roughness: r.roughness ?? 0.5 });
  for (const k of ['ior', 'clearcoat', 'clearcoatRoughness', 'anisotropy', 'anisotropyRotation', 'transmission', 'thickness', 'emissiveIntensity', 'specularIntensity', 'sheen', 'sheenRoughness', 'iridescence', 'iridescenceIOR', 'opacity', 'attenuationDistance']) {
    if (r[k] !== undefined) m[k] = r[k];
  }
  if (r.emissive) m.emissive = new THREE.Color(r.emissive);
  if (r.sheenColor) m.sheenColor = new THREE.Color(r.sheenColor);
  if (r.specularColor) m.specularColor = new THREE.Color(r.specularColor);
  if (r.attenuationColor) m.attenuationColor = new THREE.Color(r.attenuationColor);
  if ((r.opacity ?? 1) < 1) m.transparent = true;
  // opaque CAD solids: both sides, so a flipped triangle never leaks light; see-through ones keep their real side
  m.side = (r.transmission ?? 0) > 0 && !r.doubleSided ? THREE.FrontSide : THREE.DoubleSide;
  return m;
}

/** An environment image ({width, height, data: Float32Array RGBA}, from envgen) as an equirect half-float texture. */
export function environmentTexture(img) {
  const n = img.width * img.height * 4;
  const u16 = new Uint16Array(n);
  for (let i = 0; i < n; i++) u16[i] = THREE.DataUtils.toHalfFloat(img.data[i]);
  const t = new THREE.DataTexture(u16, img.width, img.height, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** A camera from camera data (render frame), at the given render aspect. dof: {fStop, focusDistance (m)} or null. */
export function cameraFromData(c, aspect, dof = null) {
  let cam;
  if (c.type === 'orthographic') {
    // keep the vertical extent, fit the width to the render's aspect
    const h = (c.top - c.bottom) / 2, cy = (c.top + c.bottom) / 2, cx = (c.left + c.right) / 2;
    cam = new THREE.OrthographicCamera(cx - h * aspect, cx + h * aspect, cy + h, cy - h, c.near, c.far);
  } else if (dof) {
    cam = new PhysicalCamera(c.fov, aspect, c.near, c.far);
    cam.fStop = dof.fStop;
    cam.focusDistance = dof.focusDistance;
    cam.apertureBlades = dof.apertureBlades ?? 0;
  } else {
    cam = new THREE.PerspectiveCamera(c.fov, aspect, c.near, c.far);
  }
  cam.zoom = c.zoom ?? 1;
  const m = new THREE.Matrix4().fromArray(c.matrix);
  m.decompose(cam.position, cam.quaternion, cam.scale);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  return cam;
}

/**
 * A three.js scene from render scene data. opts.ground: {color, roughness, metalness} adds a floor under everything
 * (the tracer has no shadow catcher; the floor is what the shadows fall on). Returns {scene, geometries, meshes, ground}.
 */
export function buildThreeScene(data, { ground = null } = {}) {
  const scene = new THREE.Scene();
  const geometries = data.meshes.map((m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    if (m.normals) g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
    if (m.uvs) g.setAttribute('uv', new THREE.BufferAttribute(m.uvs, 2));   // (0.113.0 c115r) a decal's picture
    g.setIndex(new THREE.BufferAttribute(m.indices, 1));
    if (!m.normals) g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  });
  const materials = data.materials.map(toThreeMaterial);
  // (0.113.0 c115r) decal pictures and scene lights
  const textures = new Map((data.textures || []).map((t) => [t.id, pictureTexture(t)]));
  data.materials.forEach((r, i) => { const t = r.map && textures.get(r.map); if (t) { materials[i].map = t; materials[i].transparent = true; materials[i].alphaTest = 0.01; materials[i].side = THREE.DoubleSide; } });
  for (const l of data.lights || []) addLight(scene, l);
  const meshes = [];
  for (const it of data.items) {
    const mesh = new THREE.Mesh(geometries[it.mesh], materials[it.material]);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.fromArray(it.matrix);
    mesh.userData.itemId = it.id;
    scene.add(mesh);
    meshes.push(mesh);
  }
  let floor = null;
  if (ground && data.bounds) {
    const b = data.bounds;
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
    const size = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    floor = new THREE.Mesh(g, toThreeMaterial({ color: ground.color ?? '#9a9ea3', roughness: ground.roughness ?? 0.65, metalness: ground.metalness ?? 0 }));
    floor.scale.set(size * 40 + 1, 1, size * 40 + 1);
    floor.position.set(cx, b.min[1] - (ground.gap ?? 0), cz);
    floor.updateMatrix();
    floor.userData.ground = true;
    scene.add(floor);
  }
  scene.updateMatrixWorld(true);
  return { scene, geometries, materials, meshes, ground: floor, textures: [...textures.values()] };
}

// --- 0.113.0 c115r ---
/** A decal's picture (RGBA bytes, sRGB) as a texture. */
export function pictureTexture(t) {
  const tex = new THREE.DataTexture(t.data, t.width, t.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** A scene light (render data, src/render/lights.js lightsToRender) into the scene: the tracer collects them. */
export function addLight(scene, l) {
  const color = new THREE.Color(l.color);
  const p = new THREE.Vector3(...l.position), q = new THREE.Vector3(...l.target);
  let light;
  if (l.kind === 'point') light = new THREE.PointLight(color, l.intensity, 0, 2);
  else if (l.kind === 'spot') { light = new THREE.SpotLight(color, l.intensity, 0, l.angle, l.penumbra, 2); light.radius = 0.02; }
  else if (l.kind === 'area') light = new THREE.RectAreaLight(color, l.intensity, l.width, l.height);
  else light = new THREE.DirectionalLight(color, l.intensity);
  light.position.copy(p);
  if (l.kind === 'area') light.lookAt(q);
  else if (light.target) { light.target.position.copy(q); scene.add(light.target); }
  light.userData.lightId = l.id;
  scene.add(light);
  return light;
}

/** Build the path tracer's geometry BVHs ahead of setScene (the tracer's own options), so setScene only packs them. */
export function prebuildBVHs(scene) {
  const seen = new Set();
  scene.traverse((o) => {
    if (!o.isMesh || seen.has(o.geometry)) return;
    seen.add(o.geometry);
    if (!o.geometry.boundsTree) o.geometry.boundsTree = new MeshBVH(o.geometry, { strategy: SAH, targetLeafSize: 5 });
  });
  return seen.size;
}

/**
 * One path-traced view on its own canvas. Create with RenderSession.create({canvas, width, height, probe}); then
 * setScene(data, {environment, background, ground, camera, dof}), sample() each frame, snapshot() for a picture.
 */
export class RenderSession {
  static async create({ canvas, width, height, probe, toneMapping = 'neutral', exposure = 1, onDeviceLost = null }) {
    const s = new RenderSession();
    s.width = width; s.height = height;
    const L = probe?.limits || {};
    s.renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: false,
      alpha: true,
      // the tracer keeps every vertex of the scene in one storage buffer: ask for what the card really has, not the
      // 128 MiB default
      requiredLimits: L.maxStorageBufferBindingSize ? { maxBufferSize: L.maxBufferSize, maxStorageBufferBindingSize: L.maxStorageBufferBindingSize } : {},
    });
    await s.renderer.init();
    s.renderer.setPixelRatio(1);
    s.renderer.setSize(width, height, false);
    s.renderer.toneMapping = TONE[toneMapping] ?? THREE.NeutralToneMapping;
    s.renderer.toneMappingExposure = exposure;
    s.lost = null;
    // three reports a lost device except one destroyed on purpose; a driver reset (Windows' 2-second watchdog) comes
    // through here with reason 'unknown'
    s.renderer.onDeviceLost = (info) => { s.lost = { message: info?.message || '', reason: info?.reason || '' }; onDeviceLost?.(s.lost); };
    s.anyLoss = null;
    s.renderer.backend.device?.lost.then((info) => { s.anyLoss = { reason: info.reason || '', message: info.message || '' }; });
    s.tracer = new WebGPUPathTracer(s.renderer);
    s.tracer.synchronizeRenderSize = false;
    s.tracer.setSize(width, height);
    // a bench / final render wants every frame to count: no preview phase, no fade
    s.tracer.renderDelay = 0;
    s.tracer.fadeDuration = 0;
    s.tracer.dynamicLowRes = false;
    s.tracer.minSamples = 1;
    return s;
  }

  get device() { return this.renderer?.backend?.device || null; }

  /** Wait for everything sent to the GPU so far (timing a call honestly). */
  async idle() { const d = this.device; if (d) await d.queue.onSubmittedWorkDone(); }

  setSize(w, h) {
    this.width = w; this.height = h;
    this.renderer.setSize(w, h, false);
    this.tracer.setSize(w, h);
    if (this.camera?.isPerspectiveCamera) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.tracer.updateCamera(); }
    this.tracer.reset();
  }

  /**
   * opts: {environment: envgen image (null: keep the one set), background: 'environment' | '#rrggbb' | null, envIntensity,
   * backgroundIntensity, rotation (radians about up), ground, camera, dof}. Returns timings (ms).
   */
  setScene(data, { environment = null, background = 'environment', envIntensity = 1, backgroundIntensity = envIntensity, rotation = 0, ground = { color: '#9a9ea3' }, camera = null, dof = null } = {}) {
    const t0 = performance.now();
    const built = buildThreeScene(data, { ground });
    const t1 = performance.now();
    const unique = prebuildBVHs(built.scene);
    const t2 = performance.now();
    if (environment) {
      this.envTexture?.dispose?.();
      this.envTexture = environmentTexture(environment);
    }
    if (this.envTexture) {
      built.scene.environment = this.envTexture;
      built.scene.environmentIntensity = envIntensity;
      built.scene.environmentRotation.set(0, rotation, 0);
    }
    if (background === 'environment' && this.envTexture) { built.scene.background = this.envTexture; built.scene.backgroundIntensity = backgroundIntensity; built.scene.backgroundRotation.set(0, rotation, 0); }
    else if (typeof background === 'string' && background.startsWith('#')) built.scene.background = new THREE.Color(background);
    else built.scene.background = null;
    const camData = camera || data.camera;
    this.camera = cameraFromData(camData, this.width / this.height, dof);
    const t3 = performance.now();
    this.tracer.setScene(built.scene, this.camera);
    const t4 = performance.now();
    // the scene before (an in-canvas render builds a new one at every change): its geometry and materials freed
    const old = this.built;
    this.built = built;
    if (old) {
      for (const g of old.geometries) g.dispose();
      for (const m of old.materials) m.dispose();
      for (const t of old.textures || []) t.dispose();
      old.ground?.geometry?.dispose();
      old.ground?.material?.dispose();
    }
    return { buildMs: t1 - t0, bvhMs: t2 - t1, uniqueGeometries: unique, setSceneMs: t4 - t3, totalMs: t4 - t0 };
  }

  sample() { this.tracer.renderSample(); }

  // ---------------------------------------------------------------- in the canvas (R3): one session, kept up to date
  /** Interactive: a change previews at low resolution for `delay` ms, then fills in at full size, fading over. */
  interactive({ delay = 150, fade = 200 } = {}) {
    const t = this.tracer;
    t.renderDelay = delay;
    t.fadeDuration = fade;
    t.dynamicLowRes = true;
    t.minSamples = 1;
  }

  /** Stop accumulating at this many samples per pixel (0: never stop); the denoiser runs once it stops. */
  setMaxSamples(n) { this.tracer.maxSamples = Math.max(0, Math.round(n) || 0); }

  /** The picture's exposure (tone mapping's multiplier): applied as it is shown, the samples stay. */
  setExposure(v) { this.renderer.toneMappingExposure = Math.max(0, v); }

  /**
   * The environment that lights the scene (an envgen image, or null to keep the one set), how bright it lights, its turn
   * about the up axis (radians) and the background: 'environment' (the picture, at backgroundIntensity) or null (none:
   * see-through, the page behind shows).
   */
  setEnvironment(img, { intensity = 1, rotation = 0, background = 'environment', backgroundIntensity = intensity } = {}) {
    const scene = this.built?.scene;
    if (!scene) return;
    if (img) {
      this.envTexture?.dispose?.();
      this.envTexture = environmentTexture(img);
    }
    scene.environment = this.envTexture || null;
    scene.environmentIntensity = intensity;
    scene.environmentRotation.set(0, rotation, 0);
    if (background === 'environment' && this.envTexture) {
      scene.background = this.envTexture;
      scene.backgroundIntensity = backgroundIntensity;
      scene.backgroundRotation.set(0, rotation, 0);
    } else scene.background = null;
    this.tracer.updateEnvironment();
  }

  /** The view moved: the same scene through the camera (camera data in the render frame); the picture starts again. */
  setCamera(camData, dof = null) {
    if (!this.camera || !this.built) return;
    const next = cameraFromData(camData, this.width / this.height, dof);
    // a camera of another kind (perspective / orthographic) is a new camera for the tracer
    if (next.type !== this.camera.type) { this.camera = next; this.tracer.setCamera(next); this.tracer.reset(); return; }
    const c = this.camera;
    c.position.copy(next.position); c.quaternion.copy(next.quaternion); c.scale.copy(next.scale);
    for (const k of ['fov', 'aspect', 'near', 'far', 'zoom', 'left', 'right', 'top', 'bottom', 'fStop', 'focusDistance']) if (next[k] !== undefined) c[k] = next[k];
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
    this.tracer.updateCamera();
  }

  /** Per-pixel sample counts {min, max, avg, samplesPerSecond}. */
  counts() { return this.tracer.getSampleCountsAsync(); }

  /** The picture on the canvas right now, as a 2D canvas (copied in the same task the tracer presented it). */
  snapshot() {
    const was = this.tracer.pause;
    this.tracer.pause = true;
    this.tracer.renderSample();          // presents the current image again without adding samples
    const c = document.createElement('canvas');
    c.width = this.width; c.height = this.height;
    c.getContext('2d').drawImage(this.renderer.domElement, 0, 0);
    this.tracer.pause = was;
    return c;
  }

  /** Attach Open Image Denoise (runs once maxSamples is reached). urls: {aux, color}. */
  setDenoiser(urls, { maxTileSize = null } = {}) {
    if (!urls) { this.tracer.setDenoiser(null); this.denoiser = null; return null; }
    this.denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: urls.aux, colorWeightsUrl: urls.color, useAuxiliaryBuffers: true, ...(maxTileSize ? { maxTileSize } : {}) });
    this.tracer.setDenoiser(this.denoiser);
    return this.denoiser;
  }

  dispose() {
    try { this.tracer?.dispose(); } catch { /* the device may be gone */ }
    try { this.envTexture?.dispose?.(); } catch { /* idem */ }
    try { this.renderer?.dispose(); } catch { /* idem */ }
    this.tracer = null; this.renderer = null;
  }
}

export { THREE };
