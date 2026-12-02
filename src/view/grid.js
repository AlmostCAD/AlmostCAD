// Adaptive ground grid on the XY plane (Z-up), drawn with a shader so line widths stay crisp at any zoom.
import * as THREE from 'three';

const STEPS = [
  [1 / 16, 1 / 4], [1 / 8, 1 / 2], [1 / 4, 1], [1 / 2, 2], [1, 12], [3, 12], [6, 24], [12, 48],
  [24, 120], [48, 240], [120, 600], [240, 1200], [600, 3000], [1200, 6000],
];

export class Grid {
  constructor() {
    this.uniforms = {
      uMinor: { value: 1 },
      uMajor: { value: 12 },
      uColor: { value: new THREE.Color(0xffffff) },
      uMinorAlpha: { value: 0.1 },
      uMajorAlpha: { value: 0.22 },
      uFade: { value: 500 },
      uCenter: { value: new THREE.Vector3() },
      uPlaneMat: { value: new THREE.Matrix4() },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      extensions: { derivatives: true },
      vertexShader: /* glsl */`
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */`
        uniform float uMinor; uniform float uMajor; uniform vec3 uColor;
        uniform float uMinorAlpha; uniform float uMajorAlpha; uniform float uFade; uniform vec3 uCenter;
        varying vec3 vWorld;
        float gridLine(vec2 p, float s) {
          vec2 c = p / s;
          vec2 g = abs(fract(c - 0.5) - 0.5) / fwidth(c);
          float l = min(g.x, g.y);
          return 1.0 - min(l, 1.0);
        }
        void main() {
          vec2 p = vWorld.xy;
          float minor = gridLine(p, uMinor);
          float major = gridLine(p, uMajor);
          float d = length(vWorld - uCenter);
          float fade = 1.0 - smoothstep(uFade * 0.55, uFade, d);
          float a = max(minor * uMinorAlpha, major * uMajorAlpha) * fade;
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    this.mesh.userData.noPick = true;

    // X (red) and Y (green) axis lines on the ground
    const axGeo = new THREE.BufferGeometry();
    axGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0], 3));
    axGeo.setAttribute('color', new THREE.Float32BufferAttribute([0.85, 0.25, 0.25, 0.85, 0.25, 0.25, 0.3, 0.7, 0.3, 0.3, 0.7, 0.3], 3));
    this.axes = new THREE.LineSegments(axGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false }));
    this.axes.renderOrder = -9;
    this.axes.frustumCulled = false;
    this.axes.userData.noPick = true;
    this.group = new THREE.Group();
    this.group.add(this.mesh, this.axes);
  }

  setTheme(theme) {
    if (theme === 'light') {
      this.uniforms.uColor.value.set(0x30404f);
      this.uniforms.uMinorAlpha.value = 0.09; this.uniforms.uMajorAlpha.value = 0.2;
    } else {
      this.uniforms.uColor.value.set(0xffffff);
      this.uniforms.uMinorAlpha.value = 0.07; this.uniforms.uMajorAlpha.value = 0.17;
    }
  }

  /** Update spacing/extent from the navigator state. */
  update(nav) {
    const wpp = nav.worldPerPixel(nav.target);
    let pick = STEPS[STEPS.length - 1];
    for (const s of STEPS) { if (s[0] / wpp >= 14) { pick = s; break; } }
    this.uniforms.uMinor.value = pick[0];
    this.uniforms.uMajor.value = pick[1];
    const extent = Math.max(nav.dist * 6, pick[1] * 20);
    const c = nav.target;
    const snap = pick[1];
    const cx = Math.round(c.x / snap) * snap, cy = Math.round(c.y / snap) * snap;
    this.mesh.position.set(cx, cy, 0);
    this.mesh.scale.set(extent * 2, extent * 2, 1);
    this.uniforms.uCenter.value.set(c.x, c.y, 0);
    this.uniforms.uFade.value = extent;
    this.axes.scale.set(extent, extent, 1);
    this.axes.position.set(0, 0, 0);
    this.minor = pick[0];
  }
}
