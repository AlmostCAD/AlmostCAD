// Decals, the app side: each Decal step's picture drawn over its faces in the viewport (as children of its body, so it
// moves with the body in an exploded view, a storyboard or a component drag, and hides with it) and handed to the path
// tracer as items with the picture (render data textures). The picture lives in the design (doc.assets, a data URL),
// read once per design and kept as a texture.
//
//   app.decals.rebuild()          after a rebuild (the faces are found again in the last state: a later step that changed
//                                 the body keeps the decal on its face)
//   app.decals.preview(form)      the Decal dialog's decal shown while it is edited (null: off)
//   app.decals.renderItems()      [{id, mesh: {positions, normals, uvs, indices}, offset, matrix?, material: {map}}]
//   app.decals.renderTextures()   [{id, width, height, data}] the pictures those items name (rows bottom first)
import * as THREE from 'three';
import { decalFrame, decalMesh, chainFaces } from './decalMesh.js';
import { paramVal, registerResolvers } from '../doc/resolve.js';
import DEF from './data/render-defaults.json' with { type: 'json' };

/** The resolver: the step's numbers from its parameters (the kernel checks its faces). */
export const DECAL_RESOLVERS = {
  decal: (ctx, f) => {
    const d = ctx.doc;
    return {
      id: f.id, type: 'decal', name: f.name, faces: f.faces || [], at: f.at || null,
      w: paramVal(d, f.wParam, 'Width'), h: paramVal(d, f.hParam, 'Height'),
      u: paramVal(d, f.uParam, 'Offset X') ?? 0, v: paramVal(d, f.vParam, 'Offset Y') ?? 0,
      rot: paramVal(d, f.rotParam, 'Rotation') ?? 0, opacity: paramVal(d, f.opacityParam, 'Opacity') ?? 1,
      chain: !!f.chain, flip: !!f.flip,
    };
  },
};
registerResolvers(DECAL_RESOLVERS);

/** A decal step's placement in numbers: {u, v, w, h, rot (radians), flip, opacity} (null when a value cannot be read). */
export function placeOf(doc, f) {
  try {
    const r = DECAL_RESOLVERS.decal({ doc }, f);
    return { u: r.u, v: r.v, w: r.w, h: r.h, rot: (r.rot * Math.PI) / 180, flip: r.flip, opacity: Math.max(0, Math.min(1, r.opacity)) };
  } catch { return null; }
}

/** Read a picture's data URL: {img, width, height}; refused in words when it is not a PNG or JPG picture. */
export function loadPicture(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ img, width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('The picture could not be read (a PNG or JPG file)'));
    img.src = url;
  });
}

export class DecalLayer {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.pics = new Map();       // asset key -> Promise<{tex, width, height, rgba (rows bottom first)}>
    this.shown = [];             // [{f, bodyId, mesh (three), data (decalMesh), asset, opacity}]
    this.previewed = null;
    this.tok = 0;
    this.runs = 0;           // rebuilds of the model seen: a decal is found again after each
    this.key = '';
    app.on('regen', () => { this.runs++; this.schedule(); });
    app.on('docLoaded', () => { this.runs++; this.schedule(); });
    // a change that leaves the model alone (an undo of a name, a decal hidden): only when a decal step changed
    for (const ev of ['docRestored', 'display']) app.on(ev, () => { if (this.stepsKey() !== this.key) this.schedule(); });
  }

  /** What the decals shown depend on, besides the bodies (rebuilt with every 'regen'). */
  stepsKey() {
    const doc = this.app.doc;
    return JSON.stringify([this.runs, doc.marker, this.steps().map((f) => [f.id, f.faces, f.at, f.asset, f.chain, f.flip, placeOf(doc, f)])]);
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.rebuild().catch((e) => console.warn('[decals]', e)); }, 30);
  }

  /** The design's decal steps that show: on the timeline before the marker, not suppressed, not hidden. */
  steps() {
    const doc = this.app.doc;
    return doc.features.slice(0, doc.marker).filter((f) => f.type === 'decal' && !f.suppressed && !f.hidden);
  }

  /** A picture as a texture (the viewport) and as RGBA rows bottom first (the path tracer). */
  picture(asset) {
    let p = this.pics.get(asset);
    if (!p) {
      const url = this.app.doc.asset(asset);
      p = (url ? loadPicture(url) : Promise.reject(new Error('The decal\'s picture is not in this design'))).then(({ img, width, height }) => {
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        // the tracer's copy: at most 2048 a side, rows from the bottom (V up, as the decal's picture coordinates)
        const k = Math.min(1, 2048 / Math.max(width, height));
        const W = Math.max(1, Math.round(width * k)), H = Math.max(1, Math.round(height * k));
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const g = c.getContext('2d');
        g.translate(0, H); g.scale(1, -1);
        g.drawImage(img, 0, 0, W, H);
        const rgba = new Uint8Array(g.getImageData(0, 0, W, H).data.buffer);
        return { tex, width, height, rgba, W, H };
      });
      this.pics.set(asset, p);
      p.catch(() => this.pics.delete(asset));
    }
    return p;
  }

  /** Find each step's faces in the last state, build its triangles on its body, and draw them. */
  async rebuild() {
    const tok = ++this.tok;
    this.key = this.stepsKey();
    const app = this.app;
    const index = app.doc.marker - 1;
    const want = [];
    for (const f of this.steps()) {
      const st = app.regen.status.get(f.id);
      if (!st || st.status === 'error' || st.status === 'suppressed' || st.status === 'rolled') continue;
      const place = placeOf(app.doc, f);
      if (!place || !f.asset) continue;
      try {
        const found = (await app.kernel.call('resolveRefs', { index, refs: f.faces || [] })).filter(Boolean);
        if (!found.length) continue;
        const bodyId = found[0].bodyId;
        const faces = found.filter((x) => x.bodyId === bodyId).map((x) => x.i);
        const topo = await app.kernel.call('topoSigs', { index, bodyId });
        want.push({ f, bodyId, faces, sig: topo.faces[faces[0]], place });
      } catch (e) { console.warn('[decals] faces', e); }
      if (tok !== this.tok) return;
    }
    const built = [];
    for (const w of want) {
      try { built.push(await this.make(w)); } catch (e) { console.warn('[decals]', e); }
      if (tok !== this.tok) return;
    }
    this.clearShown();
    this.shown = built.filter(Boolean);
    for (const s of this.shown) this.attach(s);
    this.vp.requestRender();
    app.emit('decals');
  }

  /** One decal's triangles and material: {f, bodyId, data, mesh, asset, opacity}, or null when it lands on nothing. */
  async make({ f, bodyId, faces, sig, place, at = f.at }) {
    const b = this.vp.bodies.get(bodyId);
    if (!b || !sig || !Array.isArray(at)) return null;
    // a face that moved since the decal was put on it (a later step): the point moves with the face's middle
    let p = at;
    if (sig.t === 'PLANE' && Array.isArray(f.ac) && Array.isArray(sig.c)) p = at.map((v, k) => v + sig.c[k] - f.ac[k]);
    const fr = decalFrame(sig, p);
    const set = f.chain ? chainFaces(b.data, b.triFace, faces) : new Set(faces);
    const data = decalMesh(b.data, b.triFace, set, fr, place, { lift: DEF.decal.lift * Math.max(1, (this.vp.sceneSphere?.radius || 12) / 48) });
    const pic = await this.picture(f.asset);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
    geo.computeBoundingSphere();
    const mat = new THREE.MeshPhysicalMaterial({
      map: pic.tex, transparent: true, opacity: place.opacity, roughness: 0.55, metalness: 0, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.FrontSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    mesh.userData = { noPick: true, decal: f.id };
    return { f, bodyId, data, mesh, asset: f.asset, opacity: place.opacity, frame: fr, place, faces: [...set] };
  }

  attach(s) {
    const b = this.vp.bodies.get(s.bodyId);
    if (b) b.group.add(s.mesh);
  }
  clearShown() {
    for (const s of this.shown) { s.mesh.parent?.remove(s.mesh); s.mesh.geometry.dispose(); s.mesh.material.dispose(); }
    this.shown = [];
  }

  /**
   * The Decal dialog's decal while it is edited (no undo step): form = {f (the step as it would be), bodyId, faces
   * (indices in the last state), sig, place} or null. The step being edited is left out of what is shown meanwhile.
   */
  async preview(form) {
    const tok = (this._ptok = (this._ptok || 0) + 1);
    let s = null;
    if (form) { try { s = await this.make(form); } catch (e) { console.warn('[decals] preview', e); } }
    if (tok !== this._ptok) { if (s) { s.mesh.geometry.dispose(); s.mesh.material.dispose(); } return null; }
    if (this.previewed) { this.previewed.mesh.parent?.remove(this.previewed.mesh); this.previewed.mesh.geometry.dispose(); this.previewed.mesh.material.dispose(); }
    this.previewed = s;
    const editing = form?.f?.id;
    for (const x of this.shown) x.mesh.visible = !(editing && x.f.id === editing);
    if (s) this.attach(s);
    this.vp.requestRender();
    return s;
  }

  /** What the path tracer draws: the decals as items (their body's offset), each with its picture. */
  renderItems() {
    const out = [];
    const list = [...this.shown.filter((s) => s.mesh.visible), ...(this.previewed ? [this.previewed] : [])];
    for (const s of list) {
      const b = this.vp.bodies.get(s.bodyId);
      if (!b || !b.group.visible || !s.data.triangles) continue;
      b.group.updateMatrixWorld(true);
      out.push({
        id: `decal:${s.f.id}`,
        mesh: { positions: s.data.positions, normals: s.data.normals, uvs: s.data.uvs, indices: s.data.indices, key: s.data },
        matrix: b.group.matrixWorld.elements.slice(),
        material: { color: '#ffffff', roughness: 0.55, metalness: 0, map: `pic:${s.asset}`, opacity: s.opacity },
      });
    }
    return out;
  }

  /** The pictures renderItems name, ready (waited for). */
  async renderTextures() {
    const keys = [...new Set([...this.shown, ...(this.previewed ? [this.previewed] : [])].map((s) => s.asset))];
    const out = [];
    for (const k of keys) {
      try { const p = await this.picture(k); out.push({ id: `pic:${k}`, width: p.W, height: p.H, data: p.rgba }); } catch { /* left out */ }
    }
    return out;
  }

  // ------------------------------------------------------------------ the browser
  /** The Decals folder (DESIGN and RENDER): a row per Decal step; its eye shows or hides it, double-click edits it. */
  browserSection(B, showMenu) {
    const app = this.app;
    const list = app.doc.features.filter((f) => f.type === 'decal');
    if (!list.length) return;
    if (B.open.decals === undefined) B.open.decals = true;
    B.row({ depth: 1, key: 'decals', label: 'Decals', icon: 'folder' });
    if (!B.open.decals) return;
    for (const f of list) {
      const st = app.regen.status.get(f.id)?.status;
      B.row({
        depth: 2, key: `decal:${f.id}`, label: f.name, icon: 'decal', vis: !f.hidden, rolled: f.suppressed || st === 'rolled',
        status: st === 'error' ? 'error' : st === 'warn' ? 'warn' : undefined,
        onVis: (v) => app.editState(v ? `Show ${f.name}` : `Hide ${f.name}`, (doc) => { const g = doc.feature(f.id); if (g) g.hidden = !v; }),
        onDbl: () => app.editFeature?.(f.id),
        onMenu: (e) => showMenu([
          { label: 'Edit Decal…', icon: 'edit', action: () => app.editFeature?.(f.id) },
          { label: f.hidden ? 'Show' : 'Hide', icon: f.hidden ? 'eye' : 'eye-off', action: () => app.editState(f.hidden ? `Show ${f.name}` : `Hide ${f.name}`, (doc) => { const g = doc.feature(f.id); if (g) g.hidden = !f.hidden; }) },
          { label: f.suppressed ? 'Unsuppress' : 'Suppress', icon: 'eye-off', action: () => app.suppressFeatures([f.id], !f.suppressed) },
          { label: 'Delete', icon: 'trash', action: () => app.deleteFeatures([f.id]) },
        ], { x: e.clientX, y: e.clientY }),
      });
    }
  }
}
