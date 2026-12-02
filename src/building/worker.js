// BUILDING's worker (0.105.0): reads an architect's model and builds what is drawn, off the UI thread (a big file takes
// minutes). One worker a job, ended afterwards (the memory a big model takes is given back); a cancel is the page ending
// the worker (a read cannot be interrupted from inside itself). Bundled as dist/building-worker.js.
//   in:  { type: 'open', bytes: Uint8Array (the IFC text, UTF-8), name, file, root: URL of the app's folder (dist/), shapes?: true }
//        { type: 'show', building, shapes: [{ id, positions, indices, box }], root }     a saved building: display only
//   out: { type: 'progress', stage }                       any number of times
//        { ok: true, building, data (clash.js unpackModel's), ms }   the answer; the arrays in `data` are moved, not copied
//        { ok: false, error }
import { loadEngine } from './engine.js';
import { readBuilding, scrub } from './read.js';
import { packDisplay } from './display.js';

const say = (stage) => self.postMessage({ type: 'progress', stage });
self.onmessage = async (e) => {
  const m = e.data || {};
  try {
    const t0 = Date.now();
    const B = await loadEngine({ base: m.root });
    let building = m.building, shapes = m.shapes;
    if (m.type === 'open') {
      const text = new TextDecoder('utf-8').decode(m.bytes);
      ({ building, shapes } = await readBuilding(text, { engine: B, name: m.name, file: m.file, shapes: m.shapes !== false, onProgress: say }));
    } else if (m.type !== 'show') throw new Error('unknown job');
    say('Drawing');
    const { data, transfer } = packDisplay(building, shapes || [], B);
    self.postMessage({ ok: true, building: m.type === 'open' ? building : undefined, data, ms: Date.now() - t0 }, transfer);
  } catch (err) {
    self.postMessage({ ok: false, error: scrub(err?.message || err) });
  }
};
