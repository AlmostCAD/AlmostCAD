// Decal (RENDER > SETUP > Decal, DESIGN > INSERT > Decal): a picture laid on faces of a body. It changes no shape, so it
// goes through the kernel only to find its faces in the state it is built on (by their names or shapes, as every pick is)
// and to say what the first one is (flat or round: its signature, which the picture's frame is made from). The app draws
// the picture over those faces (src/render/decals.js); a face that is gone is said in words, as for any step.
import { DECAL_SURFACES } from '../../render/decalMesh.js';

export function decal(ctx) {
  const f = ctx.f;
  const refs = Array.isArray(f.faces) ? f.faces : [];
  if (!refs.length) throw new Error('Select the face the decal goes on');
  // the first face carries the picture's frame: it must be there
  const first = ctx.ref.faceInfo(refs[0]);
  if (!DECAL_SURFACES.has(first.sig?.t)) throw new Error('A decal goes on a flat face or a round one (a cylinder): pick one of those first');
  const faces = [{ bodyId: first.bodyId, i: first.index }];
  // the others are a wish: one that is gone is left out and said
  for (const ref of refs.slice(1)) {
    try {
      const r = ctx.ref.faceInfo(ref);
      if (r.bodyId !== first.bodyId) { ctx.warnings.push('A decal lies on one body: the faces of another body were left out'); continue; }
      if (!faces.some((x) => x.i === r.index)) faces.push({ bodyId: r.bodyId, i: r.index });
    } catch (e) {
      if (!e?.lostRef) throw e;
      ctx.lost.push({ ...e.lostRef, ref });
    }
  }
  if (!(f.w > 0) || !(f.h > 0)) throw new Error('Width and Height: more than zero');
  if (!(f.opacity >= 0 && f.opacity <= 1)) throw new Error('Opacity: 0 (see-through) to 1');
  ctx.result.decal = { bodyId: first.bodyId, faces, sig: first.sig };
}

export const DECAL_FEATURES = { decal };
