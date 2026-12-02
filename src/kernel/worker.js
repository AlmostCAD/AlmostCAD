// JDCAD geometry worker: RPC wrapper around the engine.
// main posts {id, method, args}; worker replies {id, ok, result} or {id, ok:false, error}.
//
// A fatal error (OpenCascade ran out of stack or memory part way through: isFatal) leaves the engine's state half
// changed, and on a user's PC every later operation failed until JDcad was closed. So after one, or after any error
// when the engine no longer passes its health check, this worker answers every call with {fatal: true} and touches
// OpenCascade no more: the client (KernelClient) starts a new worker and the app rebuilds the design in it.
import { handlers, isReady, fatalError, healthy } from './engine.js';
import { isFatal } from './occ.js';

let poisoned = null; // why this engine cannot be used any more

const failed = (r) => !!r && (r.status === 'error' || r.result?.status === 'error');
const poison = (why) => { poisoned = poisoned || why; return poisoned; };

self.onmessage = async (ev) => {
  const { id, method, args } = ev.data || {};
  if (poisoned) { self.postMessage({ id, ok: false, fatal: true, error: poisoned }); return; }
  const h = handlers[method];
  if (!h) { self.postMessage({ id, ok: false, error: `Unknown method ${method}` }); return; }
  if (!isReady() && method !== 'init') { self.postMessage({ id, ok: false, error: 'Kernel not ready' }); return; }
  try {
    let r = await h(args || {});
    // a feature's error status can hide a fatal error the builder caught
    const f = fatalError();
    if (f || (failed(r) && !healthy())) {
      self.postMessage({ id, ok: false, fatal: true, error: poison(`The geometry engine stopped part way (${f ? f.message : 'it no longer works'})`) });
      return;
    }
    let transfer = [];
    if (r && r.transfer && Object.prototype.hasOwnProperty.call(r, 'result')) { transfer = r.transfer; r = r.result; }
    self.postMessage({ id, ok: true, result: r }, transfer);
  } catch (e) {
    if (isFatal(e) || fatalError() || !healthy()) {
      self.postMessage({ id, ok: false, fatal: true, error: poison(`The geometry engine stopped part way (${e?.message || e})`), pair: e?.pair, stack: e?.stack });
      return;
    }
    self.postMessage({ id, ok: false, error: e?.message || String(e), stack: e?.stack });
  }
};
