// Capture Image (RENDER > IN-CANVAS RENDER): the picture RENDER shows — what is inside the Aspect Ratio frame, in the
// scene's look — drawn off screen at any size (src/view/capture.js puts the view back before the next frame), as PNG or
// JPG bytes. The frame's height spans the lens (the canvas's camera sees more around a short frame): the picture's
// camera takes the lens's own field of view. A Solid Color background is the canvas's (the window paints it behind a
// see-through canvas), so the picture is laid on that colour; Transparent leaves it out (PNG: the ground shadow stays as
// a see-through shade) and an Environment background is left out of it too.
import { capturePicture, ONLY_BODIES } from '../view/capture.js';
import * as S from './sceneSettings.js';

/** The picture's bytes: {width, height (pixels), transparent, format: 'png' | 'jpg'} -> Uint8Array. */
export async function captureRender(app, { width, height, transparent = false, format = 'png' } = {}) {
  const ws = app.renderWs, vp = app.vp, nav = vp.nav;
  if (!ws?.active) throw new Error('Capture Image works in the RENDER workspace');
  const W = Math.round(width), H = Math.round(height);
  if (!(W >= 16 && H >= 16 && W <= S.MAX_CAPTURE && H <= S.MAX_CAPTURE)) throw new Error(`a picture is 16 to ${S.MAX_CAPTURE} pixels on each side`);
  const gl = vp.renderer.capabilities;
  const most = Math.min(gl.maxTextureSize || S.MAX_CAPTURE, gl.maxRenderbufferSize || S.MAX_CAPTURE);
  if (W > most || H > most) throw new Error(`this graphics card draws at most ${most} pixels on a side`);
  // a picture from a file still loading would come out in the one before it: wait for it
  await ws.settled();
  const s = ws.scene();
  const jpg = format === 'jpg';
  const saved = { fov: nav.prefs.fov, bg: vp.scene.background };
  const url = capturePicture(vp, {
    width: W, height: H,
    background: transparent && !jpg ? null : s.background === 'color' ? s.color : null,
    hide: ONLY_BODIES,
    type: jpg ? 'image/jpeg' : 'image/png',
    setup: () => {
      nav.prefs.fov = S.lensFov(s.focalLength);
      if (transparent && !jpg) vp.scene.background = null;
      nav.applyToCameras();
      vp.realistic?.shadow.markDirty();
    },
    restore: () => {
      nav.prefs.fov = saved.fov;
      vp.scene.background = saved.bg;
    },
  });
  const b64 = url.slice(url.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
