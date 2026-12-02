// BUILDING's API for the screens and the tools (0.105.0; B2 builds the screens, B3 the TAKEOFF link and the AI tool).
// Everything here is in model units (mm) with the unit named, unless a function says inches. The design of each call is
// in B1-API.md (the scratchpad notes) and the headers of the files it re-exports.
//
//   openBuilding({ bytes, name, path? }, { onProgress(stage), signal, root, inWorker }) -> Promise<Opened>
//       bytes: the .ifc or .rvt file's bytes; the kind is told by name (.rvt: the Revit reader (src/io/rvt.js) makes the IFC first).
//       Opened = { building, prepared (clash.js's model: trades, elements, origin), categories (display.categoriesOf), note }
//       A cancel (signal aborted) ends the worker and rejects with BuildingCancelled. Without a Worker (Node, tests) it runs here.
//   showBuilding(building, shapes, { root }) -> Promise<{ prepared, categories }>   a saved or already read building, drawn again
//   closeBuilding()                    nothing to release today (the worker ends with its job); kept for the screens' symmetry
//   ...and, re-exported: levelsOf, listElements, propertiesOf, roomsOf (props.js); packBuilding, unpackBuilding, saveToDoc,
//   loadFromDoc, shapesOfPrepared, SHAPE_CAP (save.js); categoriesOf, KIND_COLORS, tradeLabel (display.js); elementAt,
//   elementGeometry (clash.js: a pick's triangle -> its element index -> prepared.elements[k].id -> propertiesOf); KINDS, KIND_LABEL
import { unpackModel } from '../takeoff/clash.js';
import { rvtRead } from '../io/rvt.js';
import { readBuilding, BuildingCancelled, scrub } from './read.js';
import { prepareDisplay, categoriesOf } from './display.js';
import { loadEngine } from './engine.js';

export { levelsOf, listElements, propertiesOf, roomsOf, outlineAreaSqM } from './props.js';
export { packBuilding, unpackBuilding, saveToDoc, loadFromDoc, shapesOfPrepared, SHAPE_CAP } from './save.js';
export { categoriesOf, KIND_COLORS, tradeLabel, meshesOf, prepareDisplay } from './display.js';
export { elementAt, elementGeometry } from '../takeoff/clash.js';
export { readBuilding, BuildingCancelled, KINDS, KIND_LABEL, KIND_SINGULAR, interiorPoint, MM_PER_IN } from './read.js';
export { loadEngine } from './engine.js';
// the live model (0.106.0; B1): the drawing layer under the tools. See B1-API.md.
export { Live, createLive, newBuilding, DEFAULT_LEVELS, execOn, openingRedraw, typeChange, reportOf, CHECKPOINT_EVERY, BAKE_AT } from './live.js';
export { LivePlan, DEFAULT_CUT_MM } from './plan.js';
export { LiveDisplay, meshesOfView } from './livedisplay.js';
export { exportBuildingIfc } from './ifcout.js';
export { starterTypes, typeCommands, sizeOfType, TYPE_NOTE } from './types.js';

const hasWorker = () => typeof Worker !== 'undefined' && typeof document !== 'undefined';

function runWorker(msg, transfer, { onProgress, signal, root, timeoutMs = 20 * 60 * 1000 }) {
  return new Promise((resolve, reject) => {
    let w;
    try { w = new Worker(new URL('building-worker.js', root), { type: 'module' }); } catch (e) { reject(new Error(`The building reader could not start: ${e.message || e}`)); return; }
    let timer = null;
    const done = (fn, v) => { clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); w.terminate(); fn(v); };
    const onAbort = () => done(reject, new BuildingCancelled());
    if (signal?.aborted) { w.terminate(); reject(new BuildingCancelled()); return; }
    signal?.addEventListener?.('abort', onAbort);
    timer = setTimeout(() => done(reject, new Error('Reading the building took more than 20 minutes')), timeoutMs);
    w.onmessage = (e) => {
      if (e.data?.type === 'progress') { try { onProgress?.(e.data.stage); } catch { /* ignore */ } return; }
      if (e.data?.ok) done(resolve, e.data); else done(reject, new Error(scrub(e.data?.error) || 'it could not be read'));
    };
    w.onerror = (e) => done(reject, new Error(e.message || 'the building reader stopped'));
    w.postMessage({ ...msg, root }, transfer);
  });
}

/** Reads a model; an error that reaches a person never carries the engine's name (the worker scrubs its own, this the page thread's). */
export async function openBuilding(file, opts = {}) {
  try { return await openBuildingRaw(file, opts); } catch (e) {
    if (e?.name === 'BuildingCancelled' || e instanceof BuildingCancelled || !e?.message) throw e;
    const clean = scrub(e.message);
    if (clean === e.message) throw e;
    const err = new Error(clean);
    err.name = e.name;
    throw err;
  }
}
async function openBuildingRaw({ bytes, name = '', path = null }, opts = {}) {
  const root = opts.root || globalThis.document?.baseURI;
  let note = null;
  let u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (/\.rvt$/i.test(name || path || '')) {
    opts.onProgress?.('Reading the .rvt model');
    const r = await rvtRead(u8, { root });
    u8 = new TextEncoder().encode(r.ifc);
    note = r.note || null;
  }
  const file = path || name || '';
  const title = String(name || path || '').replace(/^.*[\\/]/, '').replace(/\.(ifc|rvt)$/i, '');
  if ((opts.inWorker ?? hasWorker())) {
    const own = u8.slice(); // (the caller keeps its bytes: Read Again uses them)
    const a = await runWorker({ type: 'open', bytes: own, name: title, file, shapes: opts.shapes !== false }, [own.buffer], { ...opts, root });
    const prepared = unpackModel(a.data);
    return { building: a.building, prepared, categories: categoriesOf(prepared), note };
  }
  const B = await loadEngine({ base: root });
  const { building, shapes } = await readBuilding(new TextDecoder('utf-8').decode(u8), { engine: B, name: title, file, shapes: opts.shapes !== false, onProgress: opts.onProgress, isCancelled: () => opts.signal?.aborted === true });
  const prepared = prepareDisplay(building, shapes, B);
  return { building, prepared, categories: categoriesOf(prepared), note, shapes };
}

export async function showBuilding(building, shapes, opts = {}) {
  const root = opts.root || globalThis.document?.baseURI;
  if ((opts.inWorker ?? hasWorker())) {
    const a = await runWorker({ type: 'show', building, shapes }, [], { ...opts, root }); // (copied, not moved: the caller may save the shapes again)
    const prepared = unpackModel(a.data);
    return { prepared, categories: categoriesOf(prepared) };
  }
  const B = await loadEngine({ base: root });
  const prepared = prepareDisplay(building, shapes, B);
  return { prepared, categories: categoriesOf(prepared) };
}
export const closeBuilding = () => {};
