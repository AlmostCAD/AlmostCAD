// SIMULATION: runs a solid study's solve (src/sim/solid/job.js) in a worker (dist/sim-worker.js) with progress and
// cancel; where there is no Worker (Node, the tests), in this thread.
import { runSolidJob } from './solid/job.js';

export class SolveCancelled extends Error { constructor() { super('Solve cancelled'); this.name = 'SolveCancelled'; } }

const hasWorker = () => typeof Worker !== 'undefined' && typeof document !== 'undefined';

/** Solve a job: -> result. onProgress(stage, share, extra); signal: an AbortSignal (Cancel). */
export function runJob(job, { onProgress, signal, transfer = [] } = {}) {
  if (!hasWorker()) {
    return new Promise((resolve, reject) => {
      try { resolve(runSolidJob(job, { onProgress })); } catch (e) { reject(e); }
    });
  }
  return new Promise((resolve, reject) => {
    let w;
    try { w = new Worker(new URL('sim-worker.js', document.baseURI), { type: 'module' }); } catch (e) { reject(new Error(`The solver could not start: ${e.message || e}`)); return; }
    const done = (fn, v) => { signal?.removeEventListener?.('abort', onAbort); w.terminate(); fn(v); };
    const onAbort = () => done(reject, new SolveCancelled());
    if (signal?.aborted) { w.terminate(); reject(new SolveCancelled()); return; }
    signal?.addEventListener?.('abort', onAbort);
    w.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === 'progress') { try { onProgress?.(m.stage, m.share, m); } catch { /* the view's own trouble */ } return; }
      if (m.type === 'done') done(resolve, m.result);
      else done(reject, new Error(m.error || 'The solve stopped'));
    };
    w.onerror = (e) => done(reject, new Error(e.message || 'The solver stopped'));
    w.postMessage({ job }, transfer);
  });
}
