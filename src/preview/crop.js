// The part of a picture an AI app asked to look at, in the new programs' host pages (their programs render whole pages and
// artboards): cut out and scaled down with a canvas.

/** A picture's part [x0, y0, x1, y1] (pixels), no longer than maxPx on its longer side, as a PNG (base64): through a canvas here. */
export async function cropPng(b64, box, maxPx) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const [x0, y0] = [Math.max(0, box[0]), Math.max(0, box[1])];
  const w = Math.max(1, Math.min(bmp.width, box[2]) - x0), h = Math.max(1, Math.min(bmp.height, box[3]) - y0);
  const k = Math.min(1, maxPx / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  canvas.getContext('2d').drawImage(bmp, x0, y0, w, h, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return { base64: canvas.toDataURL('image/png').split(',')[1], width: canvas.width, height: canvas.height };
}
