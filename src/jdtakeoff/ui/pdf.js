// pdf.js for the JD Takeoff page: the same build JD PDF uses (its worker and data files are served from JD PDF's folder
// beside this page, dist/jdpdf/), the legacy build so it runs in any Chromium.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

export { pdfjs };

let base = null;

/** Where JD PDF's pdf.js files are (`dir` relative to this page; '../jdpdf/' in the app). */
export function configurePdfjs(dir = '../jdpdf/') {
  base = new URL(dir, globalThis.location?.href || 'file:///').href;
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.js', base).href;
}

/** getDocument options with pdf.js's data files (character maps, standard fonts, image decoders, colour profiles). */
export function pdfOptions() {
  if (!base) configurePdfjs();
  return {
    cMapUrl: new URL('pdfjs/cmaps/', base).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('pdfjs/standard_fonts/', base).href,
    wasmUrl: new URL('pdfjs/wasm/', base).href,
    iccUrl: new URL('pdfjs/iccs/', base).href,
    useSystemFonts: true,
  };
}
