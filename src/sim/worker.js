// SIMULATION's solver worker (dist/sim-worker.js): one solve a worker, off the page's thread. The page posts the job
// (src/sim/solid/job.js), hears progress, and gets the result back with its arrays moved, not copied. Cancel = the
// page ends the worker (src/sim/solidClient.js).
import { runSolidJob, transferablesOf } from './solid/job.js';
// --- c117g --- a generative design outcome runs here too, each step's shape sent as it comes
import { runGenerativeJob, generativeTransferables } from './topo/generative.js';

let last = 0;
self.onmessage = (e) => {
  const { job } = e.data || {};
  if (job?.type === 'generative') {
    try {
      const result = runGenerativeJob(job, {
        onProgress: (stage, share, extra) => {
          const t = Date.now();
          if (t - last < 150 && share > 0 && share < 1) return;
          last = t;
          self.postMessage({ type: 'progress', stage, share, it: extra?.it });
        },
        onIteration: (it, density, step, lite) => {
          const d = density.slice();
          // the mesh goes once, copied (the outcome keeps its own)
          self.postMessage({ type: 'iteration', it, density: d, step, lite: lite ? { nodes: lite.nodes.slice(), tets: lite.tets.slice(), faces: lite.faces.slice(), normals: lite.normals.slice() } : undefined }, [d.buffer]);
        },
      });
      self.postMessage({ type: 'done', result }, generativeTransferables(result));
    } catch (err) {
      self.postMessage({ type: 'error', error: err?.message || String(err) });
    }
    return;
  }
  // --- end c117g ---
  try {
    const result = runSolidJob(job, {
      onProgress: (stage, share, extra) => {
        const t = Date.now();
        // at most a few messages a second (a stage change always goes)
        if (t - last < 150 && share > 0 && share < 1) return;
        last = t;
        self.postMessage({ type: 'progress', stage, share, it: extra?.it, res: extra?.res });
      },
    });
    self.postMessage({ type: 'done', result }, transferablesOf(result));
  } catch (err) {
    self.postMessage({ type: 'error', error: err?.message || String(err) });
  }
};
