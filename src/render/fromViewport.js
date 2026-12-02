// RENDER: what the viewport shows, as items for buildSceneData (src/render/scene.js). Reads the viewport's bodies (and
// a workspace's own group, e.g. the TAKEOFF duct) without changing anything; the arrays are copied later by
// buildSceneData, never shared.

/** sRGB hex of a three.js Color ('#rrggbb'). */
function hexOf(c) { return `#${c.getHexString()}`; }

/**
 * Items for buildSceneData from the viewport.
 * opts.appearanceOf(body) -> material record (glTF-named fields, sRGB hex colours), else the mesh material's colour,
 * metalness and roughness are used. A body with faces of their own (b.faceApps) is one item per appearance, each with
 * its faces' triangles; opts.recordOf(appearance id) -> their material record (else the material drawing them).
 * opts.groups: names of workspace groups to include when visible (e.g. ['takeoff', 'shop']).
 */
export function itemsFromViewport(vp, { appearanceOf = null, recordOf = null, groups = [] } = {}) {
  const items = [];
  const plain = (m) => ({ color: hexOf(m.color), metalness: m.metalness ?? 0, roughness: m.roughness ?? 0.5 });
  if (vp.groups.bodies.visible) {
    for (const b of vp.bodies.values()) {
      if (!b.group.visible || !b.mesh.visible || !b.data?.positions?.length) continue;
      const mats = Array.isArray(b.mesh.material) ? b.mesh.material : [b.mesh.material];
      const material = appearanceOf?.(b) ?? plain(mats[0]);
      const offset = vp.bodyOffset(b.id);
      if (!b.faceApps?.size) {
        items.push({ id: b.id, mesh: { positions: b.data.positions, normals: b.data.normals, indices: b.data.indices, key: b.data }, offset, material });
        continue;
      }
      // faces with appearances of their own: the body's triangles split by the appearance each one shows ('' = the body's)
      const runs = new Map();
      const idx = b.data.indices, tf = b.triFace;
      for (let t = 0; t < tf.length; t++) {
        const app = b.faceApps.get(tf[t]) || '';
        let list = runs.get(app);
        if (!list) runs.set(app, (list = []));
        list.push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]);
      }
      for (const [app, list] of runs) {
        const m = app ? (recordOf?.(app) ?? plain(mats.find((x) => x?.userData?.appearance === app) || mats[0])) : material;
        items.push({
          id: app ? `${b.id}#${app}` : b.id,
          mesh: { positions: b.data.positions, normals: b.data.normals, indices: Uint32Array.from(list), key: `${b.id}#${app}` },
          offset,
          material: m,
        });
      }
    }
  }
  for (const name of groups) {
    const g = vp.groups[name];
    if (!g || !g.visible) continue;
    g.updateMatrixWorld(true);
    g.traverseVisible((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const mat = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!mat || mat.transparent && mat.opacity < 0.5 || mat.visible === false || !mat.color) return;
      const geo = o.geometry;
      items.push({
        id: `${name}:${o.uuid}`,
        mesh: {
          positions: geo.attributes.position.array,
          normals: geo.attributes.normal?.array ?? null,
          indices: geo.index?.array ?? null,
          key: geo,
        },
        matrix: o.matrixWorld.elements.slice(),
        material: { color: hexOf(mat.color), metalness: mat.metalness ?? 0, roughness: mat.roughness ?? 0.5, ...(mat.side === 2 ? { doubleSided: true } : {}) },
      });
    });
  }
  return items;
}

/** The viewport camera as camera data for buildSceneData (JDcad world: inches, Z up). */
export function cameraFromViewport(vp) {
  const c = vp.nav.camera;
  c.updateMatrixWorld();
  const out = {
    type: c.isOrthographicCamera ? 'orthographic' : 'perspective',
    matrix: c.matrixWorld.elements.slice(),
    near: c.near,
    far: c.far,
    zoom: c.zoom,
  };
  if (c.isOrthographicCamera) Object.assign(out, { left: c.left, right: c.right, top: c.top, bottom: c.bottom });
  else Object.assign(out, { fov: c.fov, aspect: c.aspect });
  return out;
}
