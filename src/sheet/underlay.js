// The sheet under a plan (src/sheet/, shared by TAKEOFF and BUILDING since 0.106.0): the sheet the takeoff was read from, lying under it in the 3D view (at the level's floor, z = 0 or the elevation given)
// so the duct JDcad builds stands over the duct drawn on the sheet. The plan view it was read from (or, not known, the
// page) and the takeoff with a margin are drawn, at a size the graphics card takes; when the takeoff grows past it the
// sheet is drawn again. The PDF reading (pdf.js, pdf-lib) is its own script, loaded the first time a sheet is opened
// (pdfsheet.js).
import * as THREE from 'three';
import { COLORS } from '../view/viewport.js';
import { toPlan, toPt, regionFor } from './calib.js';

let pdfMod = null;
/** The PDF side (dist/takeoff-pdf.js), loaded once. */
async function pdf() {
  if (!pdfMod) {
    pdfMod = await import(new URL('takeoff-pdf.js', location.href).href);
    pdfMod.configure('jdpdf/');
  }
  return pdfMod;
}
/** Every page's box (points) and rotation. */
export async function sheetPages(bytes) { return (await pdf()).pages(bytes); }
/** A shop drawing's background (0.64.0): the page's architecture, as AlmostTakeoff sorts it (pdfsheet.js pageBackground). */
export async function sheetBackground(bytes, n = 1, o = {}) { return (await pdf()).pageBackground(bytes, n, o); }
/** A PDF of one page (what the design keeps). */
export async function sheetOnePage(bytes, n) { return (await pdf()).onePage(bytes, n); }
/** A drawing set kept open to show its pages (Open Sheet's page pictures): { pages, paper(w, h), draw(n, canvas), close() }. */
export async function sheetSet(bytes) { return (await pdf()).openSet(bytes); }
/** (0.90.0, Read Spec) A spec PDF's text lines, page by page (pdfsheet.js specText). */
export async function specPdfText(bytes, o = {}) { return (await pdf()).specText(bytes, o); }
/** The lines the sheet's page draws (its own points): drawing duct over the sheet snaps to them. */
export async function sheetLines(bytes, n = 1) { return (await pdf()).pageLines(bytes, n); }

/** Uint8Array <-> base64 (a design keeps its sheet as text). */
export function toBase64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
export function fromBase64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const MARGIN = 20 * 12;   // the sheet drawn this far past the takeoff (inches)

export class SheetUnderlay {
  /**
   * overlay (0.64.0): a second sheet over the takeoff's (the background sheet), seen through so both read.
   * (0.106.0) For a second owner: `parent` (the viewport group it hangs in; TAKEOFF's by default), `name`, `elevation`
   * (inches above the plan's zero: BUILDING's level), `opacity` (0 to 1; the overlay's 0.6, else 1).
   */
  constructor(vp, { overlay = false, parent = null, name = null, elevation = 0, opacity = null } = {}) {
    this.vp = vp;
    this.overlay = !!overlay;
    this.group = new THREE.Group();
    this.group.name = name || (overlay ? 'takeoff-backsheet' : 'takeoff-sheet');
    this.group.position.z = elevation || 0;
    this.elevation = elevation || 0;
    this.opacity = opacity ?? (overlay ? 0.6 : 1);
    (parent || vp.groups.takeoff).add(this.group);
    this.mesh = null;
    this.region = null;     // the page region drawn [x0, y0, x1, y1] (points)
    this.cal = null;
    this.reading = null;
    this.token = 0;
    this.shown = true;
    this.key = null;        // what the drawn mesh shows (the caller's key for that sheet and placement)
  }

  get loaded() { return !!this.mesh; }

  /**
   * Draw the sheet: bytes (a one-page PDF), page, cal (its placement), box (the takeoff's plan extent, inches: only
   * the page under it is drawn; null = the whole page, pageBox [x0, y0, x1, y1] points); key = what this is (kept as
   * `this.key` once it is the sheet drawn: an older sheet stays on screen while a new one is drawn).
   */
  async show({ bytes, page = 1, cal, box = null, pageBox = null, viewBox = null, key = null }) {
    const token = ++this.token;
    const maxTex = Math.min(6144, this.vp.renderer?.capabilities?.maxTextureSize || 4096);
    // (round 7) all of the plan view the takeoff was read from, too - where nothing is taken off yet is still to take
    // off (a partial plan's gym with no duct read in it had no sheet under it); a takeoff that does not say: the page
    const view = Array.isArray(viewBox) && viewBox.length === 4 ? viewBox : pageBox;
    // (nothing taken off yet - a plan drawn as a picture: its plan view, not the whole page round it)
    let region = box ? regionFor(cal, box, MARGIN) : view;
    if (region && view) region = [Math.min(region[0], view[0]), Math.min(region[1], view[1]), Math.max(region[2], view[2]), Math.max(region[3], view[3])];
    if (pageBox && region) region = [Math.max(region[0], pageBox[0]), Math.max(region[1], pageBox[1]), Math.min(region[2], pageBox[2]), Math.min(region[3], pageBox[3])];
    if (!region || !(region[2] > region[0] && region[3] > region[1])) region = pageBox;
    if (!region) throw new Error('Nothing of the sheet is under the takeoff');
    const r = await (await pdf()).renderRegion(bytes, page, region, maxTex);
    if (token !== this.token) return false;   // drawn again meanwhile
    this.clearMesh();
    const tex = new THREE.CanvasTexture(r.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.vp.renderer?.capabilities?.getMaxAnisotropy?.() || 1;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    const [x0, y0, x1, y1] = r.region;
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((p) => toPlan(cal, p));
    const pos = corners.flatMap((p) => [p[0], p[1], 0]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    // the paper toned down a little (a white sheet under a dark scene glares), drawn under everything else
    const see = this.opacity < 1;
    const m = this.overlay
      // (the background sheet: over the takeoff's sheet, a little blue and seen through, so the two line up by eye)
      ? new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false, transparent: true, opacity: this.opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 })
      : new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4, ...(see ? { transparent: true, opacity: this.opacity, depthWrite: false } : {}) });
    if (this.overlay) m.color.setRGB(0.74, 0.82, 0.98); else m.color.setScalar(0.86);
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = this.overlay ? 'backsheet' : 'sheet';
    this.mesh.userData.noPick = true;
    this.mesh.renderOrder = this.overlay ? 0 : -1;
    // the sheet's edge, so where the drawing stops reads against the background
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(corners.map((p) => new THREE.Vector3(p[0], p[1], 0.05))), new THREE.LineBasicMaterial({ color: COLORS.sheetFrame }));
    edge.userData.noPick = true;
    this.mesh.add(edge);
    this.mesh.visible = this.shown;
    this.group.add(this.mesh);
    this.region = r.region;
    this.cal = cal;
    this.pageBox = pageBox;
    this.key = key;
    this.vp.markSceneDirty();
    return true;
  }

  /** True when the drawn part of the page still covers the plan box (with half the margin to spare). */
  covers(box) {
    if (!this.region || !this.cal || !box) return true;
    const want = regionFor(this.cal, box, MARGIN / 2);
    const pb = this.pageBox || [-Infinity, -Infinity, Infinity, Infinity];
    const need = [Math.max(want[0], pb[0]), Math.max(want[1], pb[1]), Math.min(want[2], pb[2]), Math.min(want[3], pb[3])];
    const r = this.region;
    return need[0] >= r[0] - 0.5 && need[1] >= r[1] - 0.5 && need[2] <= r[2] + 0.5 && need[3] <= r[3] + 0.5;
  }

  /** How seen-through the sheet is (0 to 1), at once, also on the mesh drawn. */
  setOpacity(o) {
    this.opacity = Math.min(1, Math.max(0, +o));
    const m = this.mesh?.material;
    if (m) {
      const see = this.overlay || this.opacity < 1;
      m.transparent = see; m.opacity = this.opacity; m.depthWrite = !see; m.needsUpdate = true;
    }
    this.vp.markSceneDirty();
  }

  /** The level the sheet lies at (inches): the whole group, its outline and the reading box with it. */
  setElevation(z) {
    this.elevation = +z || 0;
    this.group.position.z = this.elevation;
    this.vp.markSceneDirty();
  }

  setShown(on) {
    this.shown = !!on;
    if (this.mesh) this.mesh.visible = this.shown;
    if (this.reading) this.reading.visible = this.shown;
    this.vp.markSceneDirty();
  }

  /** Outline what the engine is reading on the sheet: a plan box { min, max } (inches) or null. */
  setReading(box) {
    if (this.reading) { this.group.remove(this.reading); this.reading.traverse((o) => o.geometry?.dispose()); this.reading = null; }
    if (!box) { this.vp.requestRender(); return; }
    const pad = 8, w = 3;
    const x0 = box.min[0] - pad, y0 = box.min[1] - pad, x1 = box.max[0] + pad, y1 = box.max[1] + pad;
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: COLORS.buildingNow, transparent: true, opacity: 0.9, depthWrite: false });
    const bar = (cx, cy, sx, sy) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sy), mat); m.position.set(cx, cy, 0.3); m.userData.noPick = true; g.add(m); };
    bar((x0 + x1) / 2, y0, x1 - x0 + w, w);
    bar((x0 + x1) / 2, y1, x1 - x0 + w, w);
    bar(x0, (y0 + y1) / 2, w, y1 - y0 + w);
    bar(x1, (y0 + y1) / 2, w, y1 - y0 + w);
    g.visible = this.shown;
    this.reading = g;
    this.group.add(g);
    this.vp.requestRender();
  }

  /** Where the pointer meets the sheet's plane (z = its elevation, 0 for TAKEOFF): plan [x, y] inches, or null (looking along it). */
  planAt(x, y) {
    const ray = this.vp.raycaster(x, y).ray;
    const hit = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -this.elevation), new THREE.Vector3());
    return hit ? [hit.x, hit.y] : null;
  }

  /** A plan point's place on the page (points) with the placement shown. */
  pagePoint(p) { return this.cal ? toPt(this.cal, p) : null; }

  clearMesh() {
    if (!this.mesh) return;
    this.group.remove(this.mesh);
    this.mesh.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
    this.mesh = null;
    this.region = null;
    this.key = null;
    this.vp.markSceneDirty();
  }

  clear() {
    this.token++;
    this.clearMesh();
    this.setReading(null);
    this.cal = null;
  }
}
