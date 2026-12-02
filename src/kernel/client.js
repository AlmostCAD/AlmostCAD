// Main-thread RPC client for the geometry worker.
//
// When the worker answers {fatal: true} (OpenCascade stopped part way through: out of stack or memory), that engine
// is done for: the client starts a new worker, initialises it as the first one was, and calls onRestart (the app
// rebuilds the design in it). Calls made meanwhile wait for the new engine; the call that failed is rejected with an
// error carrying `fatal` (and `pair` when it was a crash check's two parts) so its caller can try again.

/**
 * OpenCascade keeps a few hundred kilobytes of every boolean (common, fuse, cut) for good in this build, and its heap
 * never shrinks: past this the app starts a new engine at a quiet moment (and a crash check between two places),
 * long before the 4 GB a WebAssembly heap can reach. On one PC the engine broke a little past 3 GB.
 */
export const KERNEL_HEAP_LIMIT = 1536 * 1048576;

export class KernelClient {
  constructor(url) {
    this.url = url;
    this.seq = 0;
    this.pending = new Map();
    this.initArgs = null;
    this.restarting = null;  // a promise while a new worker starts
    this.restarts = 0;
    this.onRestart = null;   // async (why, {quiet}) => {}: the app rebuilds the design in the new engine
    this.rebuilt = Promise.resolve(); // after a restart: resolves when the app has rebuilt the design
    this.rebuilding = false; // (0.118.0 B7) from a restart until the design is rebuilt in the new engine
    this._rebuildTok = 0;
    this.start();
  }

  start() {
    const w = new Worker(this.url, { type: 'module' });
    this.worker = w;
    w.onmessage = (ev) => {
      if (this.worker !== w) return; // an answer from the engine that was let go
      // (c120m) how far a long step is (a big mesh's Reduce, Remesh, Repair): no answer, a note for the page
      if (ev.data?.progress) { try { this.onProgress?.(ev.data.progress); } catch { /* the page's own */ } return; }
      const { id, ok, result, error, stack, fatal, pair } = ev.data;
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      if (ok) { p.resolve(result); return; }
      const e = new Error(error);
      e.workerStack = stack;
      // (culprit: this is the call the engine stopped on; the others rejected with fatal were only waiting for it)
      if (fatal) { e.fatal = true; e.culprit = true; if (pair) e.pair = pair; this.restart(error); }
      p.reject(e);
    };
    w.onerror = (e) => {
      if (this.worker !== w) return;
      console.error('[kernel worker]', e);
      for (const p of this.pending.values()) p.reject(new Error(e.message || 'Kernel worker crashed'));
      this.pending.clear();
    };
  }

  /**
   * Let the broken engine go and start a new one (once, however many calls failed). Resolves when it is ready; the
   * app's rebuild (onRestart) follows, and `rebuilt` resolves when that is done too.
   */
  restart(why = 'The geometry engine stopped', { quiet = false } = {}) {
    if (this.restarting) return this.restarting;
    this.restarts++;
    const old = this.worker;
    // everything still waiting on the old engine fails the same way (it would never answer properly)
    for (const p of this.pending.values()) { const e = new Error(why); e.fatal = true; p.reject(e); }
    this.pending.clear();
    this.restarting = (async () => {
      try { old.terminate(); } catch { /* gone */ }
      this.start();
      if (this.initArgs) await this.send('init', this.initArgs);
    })().finally(() => { this.restarting = null; });
    // the rebuild runs once the new engine is up, outside `restarting`: its own calls must not wait on it
    // (0.118.0 B7) until it is done every other call waits (call): the new engine has nothing in it before that, and a
    // measure, a preview or a command's OK asked then answered "No such body" or worked on an empty design. The
    // rebuild's own calls go through callForRebuild
    const tok = ++this._rebuildTok;
    this.rebuilding = true;
    this.rebuilt = this.restarting.then(() => this.onRestart?.(why, { quiet })).catch((e) => console.error('[kernel restart]', e))
      .finally(() => { if (this._rebuildTok === tok) this.rebuilding = false; });
    return this.restarting;
  }

  /** (0.118.0 B7) Whether the engine has the design in it now (no new engine starting, no rebuild going on). */
  get ready() { return !this.restarting && !this.rebuilding; }

  /** (0.118.0 B7) Resolves once the engine has the design in it: a new engine started and the design rebuilt in it. */
  async engineReady() {
    for (let g = 0; g < 16 && !this.ready; g++) {
      if (this.restarting) await this.waitReady();
      if (this.rebuilding) await this.rebuilt;
    }
  }

  send(method, args = {}, transfer = []) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, method, args }, transfer);
    });
  }

  async call(method, args = {}, transfer = []) {
    if (method === 'init') this.initArgs = args;
    // (c119w) AlmostCAD's window is built while the engine starts: a call made before it is in waits for it (the
    // engine answers "Kernel not ready" to anything asked before init is done)
    else if (this.initDone) await this.initDone;
    // a call made while a new engine starts waits for it, and for the design to be rebuilt in it (0.118.0 B7)
    if (!this.ready) await this.engineReady();
    const p = this.send(method, args, transfer);
    if (method === 'init') this.initDone = p.then(() => {}, () => {});
    return p;
  }

  /**
   * (0.118.0 B7) A call of the rebuild itself (the regenerator's): waits only for the new engine to start, not for the
   * rebuild it is part of.
   */
  async callForRebuild(method, args = {}, transfer = []) {
    if (this.restarting) await this.waitReady();
    return this.send(method, args, transfer);
  }

  /** Resolves once no new engine is starting (after a restart, once it is initialised). */
  async waitReady() {
    while (this.restarting) {
      const r = this.restarting;
      try { await r; } catch { /* */ }
      if (this.restarting === r) break;
    }
  }

  get busy() { return this.pending.size > 0; }
}
