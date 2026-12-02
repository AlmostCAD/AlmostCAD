// Ground Shadow (Display Settings > Effects): a soft shadow on the ground under the design, the technique of
// three.js's "contact shadows" example (MIT): the bodies seen from below by an orthographic camera through a depth
// material that darkens with nearness to the ground, blurred, shown on a plane at the foot of the design. It is worked
// out again only when the bodies change (markDirty), never per frame: orbiting costs nothing. JDcad is Z up: the plane
// lies in XY at the lowest point of the bodies shown.
//
// How soft: like the shade under a part lit by a whole overhead sky, the blur follows how tall the design is (a flat
// plate gets a tight shadow, a cabinet a wide one), bounded by its size on the ground; the plane reaches just past where
// the blur fades, so the picture's texels are spent where the shadow is.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { HorizontalBlurShader } from 'three/examples/jsm/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/examples/jsm/shaders/VerticalBlurShader.js';

const SIZE = 512;
/** The 9-tap blur's spread is about 2.6 taps (its weights fall to 0.31 of the centre at 4 taps). */
const TAP_SIGMA = 2.6;

/**
 * The blur's spread (world units, a standard deviation) for a design of this size: from its height, bounded by its
 * narrower side on the ground (a 40 ft duct run a foot square shades like a foot cube, not like forty). Pure, tested.
 */
export function shadowSoftness(size) {
  const foot = Math.max(Math.min(size.x, size.y), 1e-3);
  const fromHeight = 0.25 * Math.min(size.z, 0.35 * foot); // 0.6 left an open design (a frame on two blocks) almost no shadow
  return Math.min(Math.max(fromHeight, 0.03 * foot), 0.25 * foot);
}

/** Blur steps (world units) whose passes add up to the spread `sigma`: growing steps, never wider than 6 texels. */
export function blurSteps(sigma, texel, maxPasses = 12) {
  const steps = [];
  let need = (sigma / TAP_SIGMA) ** 2;
  for (let k = 1; need > 1e-12 && steps.length < maxPasses; k++) {
    const s = Math.min(Math.min(k, 6) * texel, Math.sqrt(need));
    steps.push(s);
    need -= s * s;
  }
  return steps;
}

export class GroundShadow {
  constructor(vp, { darkness = 1.8, opacity = 0.85, softness = 1 } = {}) {
    this.vp = vp;
    this.softness = softness;   // a multiplier on shadowSoftness
    this.group = new THREE.Group();
    this.group.name = 'groundShadow';
    this.group.visible = false;
    this.group.userData.noAO = true;
    this.rt = new THREE.WebGLRenderTarget(SIZE, SIZE);
    this.rt.texture.generateMipmaps = false;
    this.rtBlur = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false });
    this.rtBlur.texture.generateMipmaps = false;
    this.plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.rt.texture, transparent: true, opacity, depthWrite: false, toneMapped: false }));
    this.plane.renderOrder = -1;
    this.plane.userData.noPick = true;
    this.plane.raycast = () => {};
    this.group.add(this.plane);
    this.cam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1);
    this.cam.rotation.x = Math.PI;   // looks up (+Z) from the ground; its picture's up is -Y
    this.group.add(this.cam);
    // black, as opaque as the surface is near the ground; the surface nearest the ground wins
    const dm = new THREE.MeshDepthMaterial();
    dm.userData.darkness = { value: darkness };
    dm.onBeforeCompile = (shader) => {
      shader.uniforms.darkness = dm.userData.darkness;
      shader.fragmentShader = `uniform float darkness;\n${shader.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );', 'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );')}`;
    };
    dm.side = THREE.DoubleSide;
    this.depthMaterial = dm;
    this.hBlur = new THREE.ShaderMaterial(HorizontalBlurShader);
    this.hBlur.depthTest = false;
    this.vBlur = new THREE.ShaderMaterial(VerticalBlurShader);
    this.vBlur.depthTest = false;
    this.quad = new FullScreenQuad(this.hBlur);
    this.dirty = true;
    this.enabled = false;
    this.box = null;
    this.offset = 0;
  }

  markDirty() { this.dirty = true; }

  /** RENDER's Scene Settings > Ground > Offset: the ground this many inches above the lowest point shown (below: negative). */
  setOffset(inches) {
    const o = Number.isFinite(inches) ? inches : 0;
    if (o !== this.offset) { this.offset = o; this.dirty = true; }
  }

  setEnabled(on) {
    this.enabled = !!on;
    this.group.visible = this.enabled && !!this.box;
    this.dirty = true;
  }

  /** A command's preview bodies shown (a fillet's, a move's: App.showPreview), which stand where they will be. */
  previewBodies() {
    const g = this.vp.groups.preview;
    return g && g.visible ? g.children.filter((c) => c.visible && c.userData.preview) : [];
  }

  /** The box of the bodies shown (where they are shown) and of a command's preview bodies, or null. */
  bodiesBox() {
    const vp = this.vp;
    if (!vp.groups.bodies.visible) return null;
    const box = new THREE.Box3();
    for (const b of vp.bodies.values()) {
      if (!b.group.visible || !b.mesh.visible || !b.mesh.geometry.boundingBox) continue;
      const o = vp.bodyOffset(b.id);
      box.union(b.mesh.geometry.boundingBox.clone().translate(new THREE.Vector3(o[0], o[1], o[2])));
    }
    for (const g of this.previewBodies()) g.traverse((o) => { if (o.isMesh && o.visible && !o.isLineSegments2 && !o.isLine2) box.expandByObject(o); });
    return box.isEmpty() ? null : box;
  }

  /** Work the shadow out again if the bodies changed (called before a frame is drawn). */
  update(renderer, scene) {
    if (!this.enabled) { this.group.visible = false; return; }
    if (!this.dirty) return;
    this.dirty = false;
    const box = this.box = this.bodiesBox();
    if (!box) { this.group.visible = false; return; }
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, 1e-3);
    const sigma = shadowSoftness(size) * this.softness;
    const margin = 3.2 * sigma + 0.01 * span;
    const w = size.x + 2 * margin, hgt = size.y + 2 * margin;
    const c = box.getCenter(new THREE.Vector3());
    // a hair under the lowest point, so the plane never fights the faces the part stands on (RENDER's ground offset
    // moves it up or down from there)
    this.group.position.set(c.x, c.y, box.min.z + this.offset - Math.max(1e-3, span * 2e-4));
    this.group.updateMatrixWorld(true);
    this.plane.scale.set(w, -hgt, 1);   // the camera looks up: its picture is upside down in Y
    const reach = Math.max(span * 0.35, Math.min(size.z, span) * 0.6, 0.05) + Math.max(0, -this.offset);
    Object.assign(this.cam, { left: -w / 2, right: w / 2, top: hgt / 2, bottom: -hgt / 2, near: 0, far: reach });
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld(true);
    this.group.visible = false;

    // only the bodies and a command's preview bodies, without their edge lines; bodies drawn faded (outside the active
    // component) cast none, though the ground stays where all the bodies shown put it
    const vp = this.vp;
    const hidden = [];
    const previews = this.previewBodies();
    for (const [k, g] of Object.entries(vp.groups)) if (k !== 'bodies' && !(k === 'preview' && previews.length) && g.visible) { g.visible = false; hidden.push(g); }
    if (previews.length) {
      for (const c of vp.groups.preview.children) if (c.visible && !previews.includes(c)) { c.visible = false; hidden.push(c); }
      for (const g of previews) g.traverse((o) => { if (o !== g && o.visible && (o.isLine || o.isLineSegments2 || o.isLine2 || o.isPoints)) { o.visible = false; hidden.push(o); } });
    }
    const edges = [];
    for (const b of vp.bodies.values()) {
      if (b.edges.visible) { b.edges.visible = false; edges.push(b.edges); }
      if (vp.ghost.has(b.id) && b.group.visible) { b.group.visible = false; hidden.push(b.group); }
    }
    const bg = scene.background, ov = scene.overrideMaterial;
    scene.background = null;
    scene.overrideMaterial = this.depthMaterial;
    const prevTarget = renderer.getRenderTarget();
    const clearAlpha = renderer.getClearAlpha();
    const clearColor = renderer.getClearColor(new THREE.Color());
    const tm = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, this.cam);
    scene.overrideMaterial = ov;
    scene.background = bg;
    for (const g of hidden) g.visible = true;
    for (const e of edges) e.visible = true;
    for (const s of blurSteps(sigma, Math.min(w, hgt) / SIZE)) this.blurOnce(renderer, s / w, s / hgt);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(clearColor, clearAlpha);
    renderer.toneMapping = tm;
    this.group.visible = true;
  }

  /** One blur pass: across into rtBlur, then up and down back into rt (steps in texture units). */
  blurOnce(renderer, du, dv) {
    this.quad.material = this.hBlur;
    this.hBlur.uniforms.tDiffuse.value = this.rt.texture;
    this.hBlur.uniforms.h.value = du;
    renderer.setRenderTarget(this.rtBlur);
    this.quad.render(renderer);
    this.quad.material = this.vBlur;
    this.vBlur.uniforms.tDiffuse.value = this.rtBlur.texture;
    this.vBlur.uniforms.v.value = dv;
    renderer.setRenderTarget(this.rt);
    this.quad.render(renderer);
  }

  dispose() {
    this.rt.dispose(); this.rtBlur.dispose();
    this.plane.geometry.dispose(); this.plane.material.dispose();
    this.depthMaterial.dispose(); this.hBlur.dispose(); this.vBlur.dispose();
    this.quad.dispose();
  }
}
