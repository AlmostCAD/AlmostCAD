// The building engine, loaded (0.105.0). The engine is a vendored bundle (vendor/bim/bim.js, Apache-2.0: vendor/bim/SOURCE.txt
// says where it is from and its SHA-256); like the Revit reader (vendor/rvt, src/io/rvtWorker.js) it is loaded at run time with
// import(), never bundled into app.js: the building worker and the page each load it once, when a building is first read or shown.
//
//   loadEngine({ base }?) -> Promise<engine>   the bundle's exports (see tools/bim-entry.ts), with install() already called
//       base: the app's folder (dist/: where vendor/bim/ is) as a URL or string, or the URL of bim.js itself. Left out: in
//       Node (the tests, tools) the repo's vendor/bim/bim.js; in a page or worker the folder of the page.
//   engineUrl(base?) -> the URL import() takes
//   engineLoaded() -> the engine if it is loaded already, else null
//
// Not guessed: nothing. A bundle that is missing, or that does not export what BUILDING needs, is an error in words
// ("The building engine is missing ..."), never a quiet empty result.
const NEEDED = ['install', 'readIfcSource', 'readStep', 'planIfcImport', 'landImport', 'elementSolid', 'GeometryReader', 'lengthScale', 'ceilingHeightAt', 'IFC_IMPORT_RULE_POINT', 'activePackSet', 'asRevision', 'DEFAULT_SETTINGS', 'importElementId', 'exportIfc', 'planCommit', 'commandSchema', 'withUpgradePolicy', 'planGraphicsContext', 'planGraphicsOf', 'graphicSegments', 'lineJoinsOf', 'starterElementTypes', 'roomAt', 'previewRoomFromWalls', 'noRoomWords', 'spaceAt', 'FIRE_RESISTANCE_KEY', 'DOOR_FIRE_RATING_KEY', 'DOOR_OPERATION_KEY', 'ratingHours', 'stairGeometry'];

const inNode = () => !!(globalThis.process?.versions?.node) && typeof globalThis.window === 'undefined' && typeof globalThis.WorkerGlobalScope === 'undefined';

export function engineUrl(base) {
  if (base) {
    const s = String(base?.href || base);
    return /bim\.js(\?.*)?$/.test(s) ? s : new URL('vendor/bim/bim.js', s.endsWith('/') ? s : `${s.replace(/[^/]*$/, '')}`).href;
  }
  if (inNode()) return new URL('../../vendor/bim/bim.js', import.meta.url).href;
  const root = globalThis.document?.baseURI || globalThis.location?.href;
  return new URL('vendor/bim/bim.js', root).href;
}

let loaded = null, loading = null;
export const engineLoaded = () => loaded;

export function loadEngine({ base } = {}) {
  if (loaded) return Promise.resolve(loaded);
  if (!loading) {
    loading = (async () => {
      let B;
      try { B = await import(/* webpackIgnore: true */ engineUrl(base)); } catch (e) { throw new Error(`The building engine is missing or could not start (vendor/bim/bim.js): ${String(e?.message || e).replace(/mutiny\s*bim/gi, 'the building engine')}`); }
      const lacks = NEEDED.filter((k) => !(k in B));
      if (lacks.length) throw new Error(`The building engine is missing ${lacks.join(', ')}: run node tools/vendor-bim.mjs again`);
      B.install();
      loaded = B;
      return B;
    })();
    loading.catch(() => { loading = null; });
  }
  return loading;
}
