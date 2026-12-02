// Scripts and add-ins (0.113.0 c115a): the sandbox a script runs in. `sandboxMain` is the whole program of a Web Worker
// (made from a blob, so it keeps AlmostCAD's page policy: no network, no inline pages) and it is written to stand alone:
// it is turned into the worker's source with Function.prototype.toString, so it uses nothing from outside its body.
//
// Inside, a script sees the `almost` object and console, and nothing else that reaches out: the worker's fetch,
// XMLHttpRequest, WebSocket, importScripts, nested workers, IndexedDB, caches and BroadcastChannel are taken away
// before the script's first line runs, and the worker's own postMessage with them (only this file keeps it).
//
// Messages (structured clone):
//   host -> worker  { t: 'init', api: [paths], info }            the API's call paths ("sketch.create", ...)
//                   { t: 'invoke', callId, kind, name, args }    kind: run (args: code, file) | eval (a Text Commands line)
//                                                                | command | event | validate | stop
//                   { t: 'reply', id, ok, value, error }         the answer to a call
//   worker -> host  { t: 'ready' } { t: 'call', id, path, args } { t: 'log', level, text }
//                   { t: 'done', callId, ok, value, error: { message, name, file, line, col, stack } }
//                   { t: 'unhandled', error }   a refused call the script did not wait for

/** The worker's program. io: { post(msg), listen(fn), global } (a Web Worker: self; the Node tests: a worker thread). */
export function sandboxMain(io) {
  const post = io.post;
  const g = io.global;
  // ---- take away what reaches out (own properties and the prototype chain: a worker defines them on its prototypes)
  const GONE = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'importScripts', 'Worker',
    'SharedWorker', 'BroadcastChannel', 'indexedDB', 'caches', 'postMessage', 'Request', 'Response', 'Notification', 'FileSystemHandle', 'navigator'];
  for (const k of GONE) {
    for (let o = g; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
      try {
        const d = Object.getOwnPropertyDescriptor(o, k);
        if (d && d.configurable) delete o[k];
        else if (d && d.writable) o[k] = undefined;
      } catch { /* not ours to take */ }
    }
  }
  // ---- talking to AlmostCAD
  let seq = 0;
  const waits = new Map();
  const handlers = { command: new Map(), event: new Map(), validate: new Map() };
  let mod = null;           // { run, stop } of the script or add-in
  const clean = (v, depth = 0) => {
    // what goes back to AlmostCAD: plain data (functions, cycles and class objects are said in words)
    if (v === undefined || v === null || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return v;
    if (typeof v === 'bigint') return String(v);
    if (typeof v === 'function') return `[function ${v.name || ''}]`.replace(' ]', ']');
    if (depth > 12) return '[…]';
    if (Array.isArray(v)) return v.slice(0, 10000).map((x) => clean(x, depth + 1));
    if (v instanceof Error) return { error: v.message };
    if (typeof v === 'object') { const o = {}; for (const k of Object.keys(v).slice(0, 2000)) o[k] = clean(v[k], depth + 1); return o; }
    return String(v);
  };
  const call = (path, args) => {
    // where the script made the call (0.115.0 fix: a refused call says the script's file and line, not the sandbox's)
    const site = new Error();
    return new Promise((resolve, reject) => {
      const id = ++seq;
      waits.set(id, { resolve, reject, site });
      post({ t: 'call', id, path, args: clean(args) });
    });
  };
  const show = (v) => {
    if (typeof v === 'string') return v;
    if (v === undefined) return 'undefined';
    if (typeof v === 'function') return `[function ${v.name || '(anonymous)'}]`;
    try { const s = JSON.stringify(v, null, 2); return s === undefined ? String(v) : s; } catch { return String(v); }
  };
  const log = (level) => (...a) => { const text = a.map(show).join(' '); post({ t: 'log', level, text: text.length > 20000 ? `${text.slice(0, 20000)}…` : text }); };
  const console = { log: log('log'), info: log('info'), warn: log('warn'), error: log('error'), debug: log('log') };
  /** Where an error happened in the script: its file, line and column (the stack's first frame in a script's file). */
  const files = ['<console>.js'];
  const where = (e, prefix) => {
    for (const ln of String(e?.stack || '').split('\n')) {
      for (const f of files) {
        const k = ln.indexOf(`${f}:`);
        if (k < 0) continue;
        const m = /^(\d+):(\d+)/.exec(ln.slice(k + f.length + 1));
        if (!m) continue;
        const line = Number(m[1]);
        let col = Number(m[2]);
        if (line === 1 && prefix && f !== '<console>.js') col = Math.max(1, col - prefix);
        return { file: f.replace(/%20/g, ' '), line, col };
      }
    }
    return {};
  };
  const errorOf = (e, prefix, at = null) => ({
    message: String(e?.message ?? e), name: String(e?.name || 'Error'), ...(at || where(e, prefix)),
    stack: String(e?.stack || '').split('\n').slice(0, 8).join('\n'),
  });
  /**
   * Where a syntax error is (0.115.0 fix: the engine says only what is wrong). The script is compiled again a line
   * at a time, never run: the first line after which the error is the script's own (not "the end came too soon") is
   * the error's line, and the first character of that line that brings it is its column. -> { line, col } | null
   */
  const syntaxAt = (code, wrap, msg) => {
    const early = (e) => /end of (input|script)|unterminated (template|regular|comment)|missing \} in compound/i.test(String(e?.message));
    const fails = (src) => { try { (0, eval)(`${wrap}${src}`); return null; } catch (e) { return e instanceof SyntaxError ? e : null; } };
    const lines = String(code).split('\n');
    let acc = '';
    for (let i = 0; i < lines.length; i++) {
      const before = acc;
      acc += (i ? '\n' : '') + lines[i];
      // (the same words as the whole script's error: a line cut short can make an error of its own, "Missing initializer")
      const e = fails(acc);
      if (!e || early(e) || e.message !== msg) continue;
      for (let c = 0; c <= lines[i].length; c++) {
        const f = fails(before + (i ? '\n' : '') + lines[i].slice(0, c));
        if (f && f.message === msg) return { line: i + 1, col: Math.max(1, c) };
      }
      return { line: i + 1, col: 1 };
    }
    return null;
  };
  // ---- the almost object: every path the host serves, plus what lives here (handlers, transactions)
  const almost = {};
  const place = (path, fn) => {
    const parts = path.split('.');
    let o = almost;
    for (const p of parts.slice(0, -1)) o = o[p] ||= {};
    o[parts[parts.length - 1]] = fn;
  };
  const LOCAL = {
    'ui.addCommand': (spec) => {
      if (!spec || typeof spec !== 'object') throw new TypeError('almost.ui.addCommand({ id, label, run })');
      if (typeof spec.run !== 'function') throw new TypeError(`almost.ui.addCommand: "${spec.id}" needs run: () => { ... }`);
      const { run, ...rest } = spec;
      return call('ui.addCommand', [rest]).then((r) => { handlers.command.set(String(spec.id), run); return r; });
    },
    'ui.removeCommand': (id) => call('ui.removeCommand', [id]).then((r) => { handlers.command.delete(String(id)); return r; }),
    'ui.dialog': (spec) => {
      if (!spec || typeof spec !== 'object') throw new TypeError('almost.ui.dialog({ title, fields: [...] })');
      const { validate, ...rest } = spec;
      const key = `d${++seq}`;
      if (typeof validate === 'function') handlers.validate.set(key, validate);
      return call('ui.dialog', [{ ...rest, validates: typeof validate === 'function', key }]).finally(() => handlers.validate.delete(key));
    },
    'events.on': (name, fn) => {
      if (typeof fn !== 'function') throw new TypeError('almost.events.on(name, (data) => { ... })');
      const n = String(name);
      if (!handlers.event.has(n)) handlers.event.set(n, new Set());
      handlers.event.get(n).add(fn);
      const ready = call('events.listen', [n, true]);
      const off = () => {
        const s = handlers.event.get(n);
        if (s) { s.delete(fn); if (!s.size) { handlers.event.delete(n); call('events.listen', [n, false]).catch(() => {}); } }
      };
      off.ready = ready;
      return off;
    },
    'events.off': (name) => { handlers.event.delete(String(name)); return call('events.listen', [String(name), false]); },
    transaction: async (label, fn) => {
      if (typeof label === 'function') { fn = label; label = ''; }
      if (typeof fn !== 'function') throw new TypeError('almost.transaction(label, async () => { ... })');
      await call('tx.begin', [String(label || '')]);
      try { return await fn(); } finally { await call('tx.end', []); }
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, Math.max(0, Math.min(600000, Number(ms) || 0)))),
  };
  const finish = (callId, ok, value, error) => post({ t: 'done', callId, ok, ...(ok ? { value: clean(value) } : { error }) });
  const PREFIX = '(async function (almost, console) {';
  const active = new Set();   // the invocations running now (a refusal no one waited for fails them)
  async function invoke(m) {
    const { callId, kind, name, args = [] } = m;
    const inv = { err: null };
    active.add(inv);
    try {
      let value;
      if (kind === 'run') {
        const [code, name, start] = args;
        // a sourceURL ends at a space: "Bolt Circle/Bolt Circle.js" goes in as Bolt%20Circle/... (said back with spaces)
        const file = String(name).replace(/ /g, '%20');
        if (!files.includes(file)) files.unshift(file);
        // the script's own lines keep their numbers: the wrapper sits on its first line
        const body = `${PREFIX}${code}\n;return { run: typeof run === 'function' ? run : undefined, stop: typeof stop === 'function' ? stop : undefined };\n})\n//# sourceURL=${file}`;
        const make = (0, eval)(body);
        mod = await make(almost, console);
        if (start !== false && mod.run) value = await mod.run();
      } else if (kind === 'eval') {
        const line = String(args[0] ?? '');
        g.almost = almost; g.console = console;
        const src = `${line}\n//# sourceURL=<console>.js`;
        if (/\bawait\b/.test(line)) {
          let f;
          try { f = (0, eval)(`(async () => (${line}\n))()\n//# sourceURL=<console>.js`); } catch (e) {
            if (!(e instanceof SyntaxError)) throw e;
            f = (0, eval)(`(async () => {${line}\n})()\n//# sourceURL=<console>.js`);
          }
          value = await f;
        } else value = await (0, eval)(src);
        value = show(value);
      } else if (kind === 'stop') {
        if (mod?.stop) value = await mod.stop();
      } else if (kind === 'command') {
        const fn = handlers.command.get(name);
        if (!fn) throw new Error(`No command "${name}" in this add-in`);
        value = await fn(...args);
      } else if (kind === 'event') {
        for (const fn of [...(handlers.event.get(name) || [])]) await fn(...args);
      } else if (kind === 'validate') {
        const fn = handlers.validate.get(name);
        value = fn ? await fn(...args) : null;
        value = value === undefined || value === null || value === true || value === '' ? null : String(value === false ? 'Not valid' : value);
      } else throw new Error(`unknown invoke ${kind}`);
      // the calls it made without waiting are waited for, and one of them refused fails it (0.115.0 fix)
      if (kind !== 'eval' && kind !== 'validate') {
        while (waits.size && !inv.err) await new Promise((r) => setTimeout(r, 10));
        await new Promise((r) => setTimeout(r, 25)); // (the engine says a promise no one waited for in a task of its own)
        if (inv.err) throw inv.err;
      }
      active.delete(inv);
      finish(callId, true, value);
    } catch (e) {
      active.delete(inv);
      let at = null;
      if (e instanceof SyntaxError && !where(e).file) {
        // a syntax error in the script's file (run) or the Text Commands line (eval)
        const code = kind === 'run' ? String(args[0] ?? '') : String(args[0] ?? '');
        const loc = syntaxAt(code, kind === 'run' ? PREFIX : '(async () => {', e.message);
        if (loc) at = { file: kind === 'run' ? String(args[1] ?? '').replace(/%20/g, ' ') : '<console>.js', ...loc };
      }
      finish(callId, false, undefined, errorOf(e, kind === 'run' ? PREFIX.length : 0, at));
    }
  }
  // a call the script did not wait for and that was refused (an add-in's addCommand without await): said, with where
  io.onUnhandled?.((e) => {
    if (active.size) { for (const inv of active) inv.err ??= e; return; }
    post({ t: 'unhandled', error: errorOf(e, PREFIX.length) });
  });
  io.listen((m) => {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'init') {
      for (const p of m.api || []) place(p, Object.hasOwn(LOCAL, p) ? LOCAL[p] : (...a) => call(p, a));
      for (const [p, fn] of Object.entries(LOCAL)) if (!(m.api || []).includes(p)) place(p, fn);
      almost.info = { ...(m.info || {}) };
      // what a script sees is frozen all the way down (0.115.0 fix: almost.ui and the rest were open to change)
      const freeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) freeze(v); } return o; };
      freeze(almost);
      Object.freeze(console);
      post({ t: 'ready' });
    } else if (m.t === 'reply') {
      const w = waits.get(m.id);
      if (!w) return;
      waits.delete(m.id);
      if (m.ok) w.resolve(m.value);
      else {
        const msg = String(m.error || 'failed');
        const err = Object.assign(new Error(msg), { name: 'AlmostError' });
        try { err.stack = `AlmostError: ${msg}\n${String(w.site?.stack || '').split('\n').slice(1).join('\n')}`; } catch { /* kept as it is */ }
        w.reject(err);
      }
    } else if (m.t === 'invoke') invoke(m);
  });
}

/** The worker's source text (a blob URL's contents, or a Node worker thread's eval code). */
export function sandboxSource(kind = 'web') {
  const fn = sandboxMain.toString();
  if (kind === 'node') return `const { parentPort } = require('node:worker_threads');\n(${fn})({ post: (m) => parentPort.postMessage(m), listen: (f) => parentPort.on('message', f), onUnhandled: (f) => process.on('unhandledRejection', f), global: globalThis });\n`;
  // the worker's own postMessage and listener live inside one closure (0.115.0 fix: as top-level consts a script's
  // global eval reached them as __post / __add)
  return `"use strict";\n(() => {\nconst post = self.postMessage.bind(self), add = self.addEventListener.bind(self);\n(${fn})({ post: (m) => post(m), listen: (f) => add('message', (e) => f(e.data)), onUnhandled: (f) => add('unhandledrejection', (e) => { e.preventDefault(); f(e.reason); }), global: self });\n})();\n`;
}
