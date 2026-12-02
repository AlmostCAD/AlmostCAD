// MANUFACTURE (CAM): the toolpath worker (dist/cam-worker.js). The page sends a setup's model once (by its key) and
// then each operation's numbers; the worker keeps the setup's context (the grid, the model's height map, the level
// fields) between operations and answers with the moves. {id, method, args} -> {id, ok, result | error}.
import { buildContext } from './model.js';
import { generateOp } from './generate.js';

const ctxs = new Map();   // setup key -> context (the last few)

self.onmessage = (ev) => {
  const { id, method, args } = ev.data || {};
  try {
    if (method === 'model') {
      if (!ctxs.has(args.key)) {
        if (ctxs.size > 3) ctxs.delete(ctxs.keys().next().value);
        ctxs.set(args.key, buildContext(args.setup, args.bodies, { pad: args.pad }));
      }
      self.postMessage({ id, ok: true, result: { key: args.key } });
      return;
    }
    if (method === 'generate') {
      const ctx = ctxs.get(args.key);
      if (!ctx) { self.postMessage({ id, ok: false, error: 'stale', stale: true }); return; }
      const r = generateOp(ctx, args.P, args.tool, args.feeds, args.machine, args.place || null);
      self.postMessage({ id, ok: true, result: r });
      return;
    }
    self.postMessage({ id, ok: false, error: `Unknown method ${method}` });
  } catch (e) {
    self.postMessage({ id, ok: false, error: e?.message || String(e) });
  }
};
