// Scripts and add-ins (0.113.0 c115a): the host side. A ScriptHost runs each script, add-in and the Text Commands line
// in a sandbox of its own (src/scripting/sandbox.js in a Web Worker) and serves the sandbox's `almost` calls:
//   - the AI-control tools' operations (apimap.js TOOL_CALLS -> app.automation's methods, queued with the AI's calls;
//     a script run BY an AI tool call runs inside that call, so its calls go straight through),
//   - the ribbon (add-in commands in a tab's group, "ADD-INS" by default), dialogs built like the app's own
//     (src/scripting/dialog.js), the selection, toasts, files the person picks, the network (asked once per add-in),
//   - events (a design opened / saved / about to close, the selection changed, a command finished).
// Every change to the design one invocation makes (a script's run, an add-in command, an event handler, a Text Commands
// line) is folded into ONE undo step (undo.js), or one per almost.transaction(). Each invocation has a time limit (the
// manifest's timeLimitSeconds, 60 s by default) that stops while a dialog or file picker waits for the person; a sandbox
// over its limit, or one the person stops, is ended (Worker.terminate).
import { TOOL_NAMES } from '../automation/tools.js';
import { TOOL_CALLS, API_PATHS, WAITS_ON_PERSON, EVENTS } from './apimap.js';
import { beginGroup, endGroup } from './undo.js';
import { readManifest, missingNeed, commandIdOk, TIME_LIMIT, NEEDS, kindWord } from './manifest.js';
import { sandboxSource } from './sandbox.js';
import { fileGuard, OPEN_FILTER } from '../io/host.js';

export const CONSOLE = '<console>';
const STOP_LIMIT_MS = 5000;     // stop() gets this long before its sandbox is ended
const CLOSE_WAIT_MS = 3000;     // beforeClose handlers: at most this long, all together
const OUTPUT_KEEP = 200;        // lines of output kept per script

/** A script's error with where it happened: "Bolt Circle.js, line 12: x is not defined". */
export class ScriptError extends Error {
  constructor(e, session) {
    const file = e?.file ? String(e.file).split('/').pop() : null;
    // a syntax error says its column too (0.115.0 fix)
    const col = e?.name === 'SyntaxError' && e?.col ? `, column ${e.col}` : '';
    const at = file && file !== '<console>.js' ? `${file}, line ${e.line}${col}` : file ? `line ${e.line}${col}` : null;
    super(`${at ? `${at}: ` : ''}${e?.message ?? e}`);
    this.name = 'ScriptError';
    this.file = e?.file || null; this.line = e?.line || null; this.col = e?.col || null;
    this.script = session?.name || null;
    this.stackText = e?.stack || '';
  }
}

/** The browser's sandbox: a dedicated worker from a blob (it keeps the page's policy: no network). */
export function webWorker() {
  const url = URL.createObjectURL(new Blob([sandboxSource('web')], { type: 'text/javascript' }));
  const w = new Worker(url, { name: 'almost-script' });
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return w;
}

/** A face / edge / body ... pick as the API writes it ({ body, face }, { sketch, curve } ...). */
export function refOfItem(app, it, sigs = null) {
  const bodyName = (id) => app.doc.bodyState?.(id)?.name || id;
  const r3 = (v) => (Array.isArray(v) ? v.map((x) => Math.round(x * 1e6) / 1e6) : v);
  switch (it?.kind) {
    case 'face': {
      const s = sigs?.faces?.[it.i];
      return { body: bodyName(it.bodyId), face: it.i, ...(it.p ? { point: r3(it.p) } : {}), ...(s ? { type: s.t, center: r3(s.c), ...(s.n ? { normal: r3(s.n) } : {}) } : {}) };
    }
    case 'edge': {
      const s = sigs?.edges?.[it.i];
      return { body: bodyName(it.bodyId), edge: it.i, ...(it.p ? { point: r3(it.p) } : {}), ...(s ? { type: s.t, ...(s.r !== undefined ? { center: r3(s.cc), radius: r3(s.r) } : {}) } : {}) };
    }
    case 'vertex': return { body: bodyName(it.bodyId), vertex: it.i, ...(it.p ? { point: r3(it.p) } : {}) };
    case 'body': return { body: bodyName(it.bodyId), ...(it.p ? { point: r3(it.p) } : {}) };
    case 'comp': return { component: app.compLabel?.(it.comp) || it.comp };
    case 'sketchCurve': case 'sketchLine': return { sketch: app.doc.feature?.(it.sketch)?.name || it.sketch, curve: it.id };
    case 'sketchPoint': return { sketch: app.doc.feature?.(it.sketch)?.name || it.sketch, point: it.id, ...(it.p ? { at: r3(it.p) } : {}) };
    case 'profile': {
      const regions = app.regen?.sketches?.get(it.sketch)?.regions || [];
      const k = regions.findIndex((r) => r.key === it.key);
      return { sketch: app.doc.feature?.(it.sketch)?.name || it.sketch, region: k >= 0 ? k : 0 };
    }
    case 'plane': {
      const ref = it.ref || {};
      if (ref.kind === 'origin') return ref.comp ? { plane: ref.name, component: app.compLabel?.(ref.comp) || ref.comp } : ref.name;
      return { plane: app.doc.feature?.(ref.id)?.name || ref.id };
    }
    case 'axis': {
      const ref = it.ref || {};
      if (ref.kind === 'origin') return ref.name;
      return { axis: app.doc.feature?.(ref.id)?.name || ref.id };
    }
    case 'point': return { point: r3(it.p) };
    default: return null;
  }
}

/** One running sandbox: a script while it runs, an add-in while it is on, or the Text Commands console. */
class Session {
  constructor(hostRef, { name, kind, manifest = null, file = null, viaTool = false }) {
    this.host = hostRef;
    this.name = name;
    this.kind = kind;             // 'script' | 'addin' | 'console'
    this.manifest = manifest;
    this.file = file;             // its sourceURL: "<name>/<main>"
    this.viaTool = viaTool;       // started by an AI tool call: its calls run inside that call
    this.limitMs = (manifest?.timeLimitSeconds ?? TIME_LIMIT) * 1000;
    this.pending = new Map();     // callId -> { resolve, reject, left, since, timer, what }
    this.commands = new Map();    // add-in command id -> app command id
    this.listens = new Set();
    this.waiting = 0;             // calls waiting for the person (the clocks stop)
    this.seq = 0;
    this.output = [];
    this.dead = false;
    this.busy = new Set();        // command ids running now
    this.labels = new Map();      // add-in command id -> its label (its undo step's name)
    this.grants = { files: new Set(), folders: new Set() }; // 0.115.0 fix: what the person picked for it (its only files)
  }

  async start() {
    const w = this.host.createWorker();
    this.worker = w;
    const ready = new Promise((resolve, reject) => {
      this._ready = resolve;
      this._readyFail = reject;
    });
    w.onmessage = (e) => this.onMessage(e?.data ?? e);
    w.onerror = (e) => {
      e?.preventDefault?.();
      const err = new ScriptError({ message: e?.message || 'the sandbox stopped' }, this);
      this._readyFail?.(err);
      this.kill(err.message);
    };
    w.postMessage({ t: 'init', api: API_PATHS, info: this.host.infoFor(this) });
    let t;
    await Promise.race([ready, new Promise((_, bad) => { t = setTimeout(() => bad(new Error('the sandbox did not start')), 15000); })]).finally(() => clearTimeout(t));
  }

  onMessage(m) {
    if (!m || typeof m !== 'object' || this.dead) return;
    if (m.t === 'ready') { this._ready?.(); this._ready = null; return; }
    if (m.t === 'log') { this.host.log(this, m.level, String(m.text ?? '')); return; }
    if (m.t === 'call') { this.host.serveCall(this, m); return; }
    if (m.t === 'unhandled') { this.host.unhandled(this, new ScriptError(m.error, this)); return; }
    if (m.t === 'done') {
      const p = this.pending.get(m.callId);
      if (!p) return;
      this.pending.delete(m.callId);
      clearTimeout(p.timer);
      if (m.ok) p.resolve(m.value); else p.reject(new ScriptError(m.error, this));
    }
  }

  /** Run something in the sandbox; resolves its value, rejects a ScriptError. */
  invoke(kind, name, args = [], { limitMs = this.limitMs, always = false } = {}) {
    if (this.dead) return Promise.reject(new ScriptError({ message: `${this.name} is not running` }, this));
    const callId = ++this.seq;
    return new Promise((resolve, reject) => {
      // always: its clock runs even while a dialog waits for the person (a dialog's validate)
      const p = { resolve, reject, left: limitMs, since: Date.now(), timer: null, what: kind === 'command' ? name : kind, always, limitMs };
      this.pending.set(callId, p);
      if (!this.waiting || always) this.arm(p);
      this.worker.postMessage({ t: 'invoke', callId, kind, name, args });
    });
  }

  arm(p) {
    p.since = Date.now();
    clearTimeout(p.timer);
    p.timer = setTimeout(() => {
      const s = Math.round(p.limitMs / 1000);
      this.kill(`${this.name} took longer than ${s} s (its time limit) and was stopped${this.kind === 'console' ? '' : ': a loop that never ends? (manifest.json "timeLimitSeconds" gives it longer)'}`);
    }, Math.max(1, p.left));
  }

  /** A call waits for the person: every clock of this sandbox stops until it is answered. */
  waitStart() {
    if (this.waiting++ === 0) for (const p of this.pending.values()) if (!p.always) { clearTimeout(p.timer); p.left -= Date.now() - p.since; }
  }
  waitEnd() {
    if (--this.waiting === 0) for (const p of this.pending.values()) if (!p.always) this.arm(p);
  }

  /** End the sandbox now: what was waiting fails with `why`. */
  kill(why = `${this.name} was stopped`) {
    if (this.dead) return;
    this.dead = true;
    try { this.worker?.terminate(); } catch { /* gone already */ }
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new ScriptError({ message: why }, this)); }
    this.pending.clear();
    this.host.ended(this, why);
  }
}

export class ScriptHost {
  /**
   * app: the App. store: the host's scripts* calls (src/io/host.js). createWorker(): a Worker-like
   * { postMessage, onmessage, onerror, terminate } (the tests give a Node worker thread).
   */
  constructor(app, { store, createWorker = webWorker, ask = null, toast = null, dialog = null, ribbon = null } = {}) {
    this.app = app;
    this.store = store;
    this.createWorker = createWorker;
    this.ui = { ask, toast, dialog, ribbon };   // the window parts (src/scripting/index.js gives them; tests stub them)
    this.sessions = new Map();
    this.group = null;            // the undo step being gathered: { depth, label, token, tx }
    this.listeners = new Set();   // output and state watchers (the Text Commands panel, the window)
    this.items = [];              // the last list read
  }

  // ------------------------------------------------------------------ what is installed
  /** The scripts and add-ins in the folder: [{ name, type, manifest | null, problem, needs, running }]. */
  async list() {
    let raw = [];
    try { raw = (await this.store.scriptsList())?.items || []; } catch (e) { throw new Error(`The scripts folder could not be read: ${e.message || e}`); }
    this.items = raw.map((r) => {
      let manifest = null, problem = null;
      try { manifest = readManifest(r.manifest ?? '{}', r.name); } catch (e) { problem = e.message; }
      if (!problem && r.manifest == null) problem = 'manifest.json is missing';
      return {
        name: r.name, dir: r.dir || null, type: manifest?.type || (r.type === 'addin' ? 'addin' : 'script'), manifest, problem,
        missing: manifest ? missingNeed(manifest, this.app) : null, running: this.sessions.has(r.name),
        trouble: this.sessions.get(r.name)?.trouble || null,
        startError: this.sessions.has(r.name) ? null : (this.startErrors?.get(r.name) || null), // (0.118.0) why it did not start
        startup: !!this.settings().startup[r.name],
      };
    });
    return this.items;
  }

  async item(name) {
    const want = String(name ?? '').trim().toLowerCase();
    const list = await this.list();
    const it = list.find((x) => x.name.toLowerCase() === want);
    if (!it) throw new Error(`No script or add-in named "${name}" (${list.length ? `there are: ${list.map((x) => x.name).join(', ')}` : 'the folder is empty'})`);
    return it;
  }

  settings() {
    const p = this.app.prefs || (this.app.prefs = {});
    const s = (p.scripts && typeof p.scripts === 'object') ? p.scripts : (p.scripts = {});
    s.startup = s.startup && typeof s.startup === 'object' ? s.startup : {};
    s.network = s.network && typeof s.network === 'object' ? s.network : {};
    return s;
  }
  saveSettings() { try { this.app.savePrefs?.(); } catch { /* kept for this run */ } }

  setStartup(name, on) {
    const s = this.settings();
    if (on) s.startup[name] = true; else delete s.startup[name];
    this.saveSettings();
    this.changed();
  }

  infoFor(s) {
    return {
      name: s.name, kind: s.kind, version: s.manifest?.version || null, app: this.version || this.app.version || null, // (0.118.0) boot keeps it on the host (scripting.version)
      capabilities: Object.keys(NEEDS).filter((k) => NEEDS[k].has(this.app)), events: Object.keys(EVENTS),
    };
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  changed() { for (const fn of this.listeners) { try { fn({ type: 'state' }); } catch { /* a watcher's own trouble */ } } }
  log(s, level, text) {
    s.output.push({ level, text });
    if (s.output.length > OUTPUT_KEEP) s.output.shift();
    for (const fn of this.listeners) { try { fn({ type: 'log', session: s.name, kind: s.kind, level, text }); } catch { /* ignore */ } }
  }
  isRunning(name) { return this.sessions.has(name); }

  async readCode(it) {
    const r = await this.store.scriptsRead({ name: it.name, file: it.manifest.main });
    if (typeof r?.text !== 'string') throw new Error(`${it.name}: ${it.manifest.main} could not be read`);
    return r.text;
  }

  // ------------------------------------------------------------------ scripts
  /**
   * Run a script once: its top-level code, then run(). -> { value, output: [lines] }. Its changes are one undo step
   * named after it. viaTool: started by the AI's scripts tool (its calls run inside that tool call).
   */
  async runScript(name, { viaTool = false } = {}) {
    const it = await this.item(name);
    if (it.problem) throw new Error(`${it.name}: ${it.problem}`);
    if (it.type !== 'script') throw new Error(`${it.name} is an add-in: start it with Run on the Add-Ins tab`);
    if (it.missing) throw new Error(`${it.name}: ${it.missing}`);
    if (this.sessions.has(it.name)) throw new Error(`${it.name} is already running`);
    const code = await this.readCode(it);
    const s = new Session(this, { name: it.name, kind: 'script', manifest: it.manifest, file: `${it.name}/${it.manifest.main}`, viaTool });
    this.sessions.set(it.name, s);
    this.changed();
    try {
      await s.start();
      const value = await this.grouped(it.name, () => s.invoke('run', null, [code, s.file, true]));
      return { value, output: s.output.map((o) => o.text) };
    } finally {
      s.kill(`${it.name} ended`);
    }
  }

  /** Stop a running script or add-in (an add-in's stop() runs first, for up to 5 s). */
  async stop(name) {
    const s = this.sessions.get(name);
    if (!s) return false;
    if (s.kind === 'addin' && !s.dead) {
      try { await s.invoke('stop', null, [], { limitMs: STOP_LIMIT_MS }); } catch (e) { if (!s.dead) this.report(s, e); }
    }
    s.kill(`${name} was stopped`);
    return true;
  }

  // ------------------------------------------------------------------ add-ins
  async startAddIn(name) {
    const it = await this.item(name);
    if (it.problem) throw new Error(`${it.name}: ${it.problem}`);
    if (it.type !== 'addin') throw new Error(`${it.name} is a script: run it on the Scripts tab`);
    if (it.missing) throw new Error(`${it.name}: ${it.missing}`);
    if (this.sessions.has(it.name)) return false;
    const code = await this.readCode(it);
    const s = new Session(this, { name: it.name, kind: 'addin', manifest: it.manifest, file: `${it.name}/${it.manifest.main}` });
    this.sessions.set(it.name, s);
    this.changed();
    (this.startErrors ||= new Map()).delete(it.name);
    try {
      await s.start();
      await this.grouped(it.name, () => s.invoke('run', null, [code, s.file, true]));
    } catch (e) {
      s.kill(`${it.name} did not start`);
      this.startErrors.set(it.name, String(e?.message || e)); // (0.118.0) kept for the list (the AI's and the window's)
      throw e;
    }
    return true;
  }

  /** At start-up: the add-ins with Run on Startup ticked. -> [{ name, error }] for the ones that did not start. */
  async startup() {
    const out = [];
    let list = [];
    try { list = await this.list(); } catch (e) { return [{ name: '', error: e.message }]; }
    for (const it of list) {
      if (!it.startup || it.type !== 'addin') continue;
      try { await this.startAddIn(it.name); } catch (e) { out.push({ name: it.name, error: e.message }); }
    }
    return out;
  }

  /** A session ended (it finished, was stopped or went over its time): its commands come off the ribbon. */
  ended(s, why) {
    if (this.sessions.get(s.name) === s) this.sessions.delete(s.name);
    for (const full of s.commands.values()) this.ui.ribbon?.remove(full);
    s.commands.clear();
    if (s.dialogOpen) this.ui.dialog?.close?.(s);
    // (what was waiting fails with `why`: the caller reports it, and its undo step is folded as it stands)
    this.changed();
  }

  // ------------------------------------------------------------------ the Text Commands console
  async consoleEval(line) {
    let s = this.sessions.get(CONSOLE);
    if (!s || s.dead) {
      s = new Session(this, { name: CONSOLE, kind: 'console', file: '<console>.js' });
      this.sessions.set(CONSOLE, s);
      await s.start();
    }
    return this.grouped('Text command', () => s.invoke('eval', null, [String(line)]));
  }
  stopConsole() { const s = this.sessions.get(CONSOLE); if (s) s.kill('The text command was stopped'); }
  consoleBusy() { return (this.sessions.get(CONSOLE)?.pending.size || 0) > 0; }

  // ------------------------------------------------------------------ one undo step per invocation
  async grouped(label, fn) {
    const g = this.openGroup(label);
    try { return await fn(); } finally { await this.settle(); if (this.group === g) this.closeGroup(); }
  }
  /** The undo step being gathered (a new one, or one more invocation in the one open). */
  openGroup(label) {
    if (this.group) { this.group.depth++; return this.group; }
    this.group = { depth: 1, label, token: beginGroup(this.app.doc.history), tx: 0, txLabel: null };
    return this.group;
  }
  closeGroup() {
    const g = this.group;
    if (!g || --g.depth > 0) return;
    endGroup(g.token, g.txLabel || g.label);
    this.group = null;
    this.app.refreshToolbarState?.();
  }
  txBegin(label) {
    const g = this.group;
    if (!g) return;
    if (g.tx++ > 0) return;
    endGroup(g.token, g.label);                // what came before is the command's own step
    g.txLabel = label || g.label;
    g.token = beginGroup(this.app.doc.history);
  }
  txEnd() {
    const g = this.group;
    if (!g || g.tx === 0) return;
    if (--g.tx > 0) return;
    endGroup(g.token, g.txLabel);
    g.txLabel = null;
    g.token = beginGroup(this.app.doc.history);
  }
  async settle() { try { await this.app.automation?.settle?.(); } catch { /* the rebuild's own trouble */ } }

  // ------------------------------------------------------------------ files (0.115.0 fix: no raw paths)
  // A script names no file of its own choosing: it reaches the files the person picked for it (almost.files.open /
  // files.save, and the windows a path given to almost.document.save / document.open / exportFile /
  // drawings.exportFile opens), the folders the person picked for it, and the designs already open. Every host call
  // that reads or writes by path while one of its calls runs is checked here (src/io/host.js fileGuard).
  grant(s, p, kind = 'file') {
    const k = normPath(p);
    if (k) (kind === 'folder' ? s.grants.folders : s.grants.files).add(k);
  }
  mayReach(s, p) {
    const k = normPath(p);
    if (!k) return true;
    if (s.grants.files.has(k)) return true;
    for (const d of s.grants.folders) if (k.startsWith(`${d}/`)) return true;
    const open = [this.app.doc, ...(this.app.docs || [])].map((d) => normPath(d?.path)).filter(Boolean);
    return open.includes(k);
  }
  checkFile(s, p, mode) {
    if (this.mayReach(s, p)) return;
    const name = String(p).split(/[\\/]/).pop();
    throw new Error(`${s.name} cannot ${mode === 'w' ? 'write' : 'read'} "${name}": a script reaches only the files the person picks for it (almost.files.open, almost.files.save; a path given to almost.document.save, almost.document.open or almost.exportFile asks the person first)`);
  }
  /** Run fn with the file guard on for session s (the calls it makes reach only what s may). */
  async guarded(s, fn) {
    const prev = { check: fileGuard.check, picked: fileGuard.picked };
    fileGuard.check = (p, mode) => this.checkFile(s, p, mode);
    fileGuard.picked = (p, kind) => this.grant(s, p, kind);
    try { return await fn(); } finally { fileGuard.check = prev.check; fileGuard.picked = prev.picked; }
  }
  /**
   * A path a script gave to a call that writes (save, export): kept when the person picked it already, else the
   * person picks the folder (the file keeps the script's name). -> the path to write
   */
  async askWrite(s, p, what) {
    if (this.mayReach(s, p)) return p;
    const name = String(p).split(/[\\/]/).pop();
    if (!name) throw new Error(`${what}: give the file's name`);
    this.noWait(s, `Writing ${name} (the person picks its folder)`);
    s.waitStart();
    let dir;
    try { dir = await this.store.pickFolder({ title: `${s.name}: choose the folder for ${name}` }); } finally { if (!s.dead) s.waitEnd(); }
    if (!dir) throw new Error(`${name} was not written: no folder was chosen (a script writes only where the person picks)`);
    this.grant(s, dir, 'folder');
    const sep = /\\/.test(dir) ? '\\' : '/';
    return `${String(dir).replace(/[\\/]+$/, '')}${sep}${name}`;
  }
  /** A design a script asks to open: the person picks it (the script's path is not opened by itself). */
  async askOpen(s, p) {
    if (p && this.mayReach(s, p)) return p;
    this.noWait(s, 'Opening a design (the person picks it)');
    s.waitStart();
    let r;
    try { r = await this.store.openFile({ filters: [OPEN_FILTER] }); } finally { if (!s.dead) s.waitEnd(); }
    if (!r?.path) throw new Error('No design was opened: the person chose none (a script opens only what the person picks)');
    this.grant(s, r.path);
    return r.path;
  }

  // ------------------------------------------------------------------ the calls
  /** An AI-control tool's operation, queued behind the AI's own calls (inside them when the script runs for one). */
  tool(s, name, params = {}) {
    const auto = this.app.automation;
    if (!auto) return Promise.reject(new Error('AI control is not ready yet'));
    const run = async () => {
      if (name === 'scripts') throw new Error('A script cannot run scripts');
      if (!TOOL_NAMES.includes(name) || typeof auto[name] !== 'function') throw new Error(`No tool "${name}" (almost.tools.call takes the AI-control tool names: ${TOOL_NAMES.slice(0, 8).join(', ')} ...)`);
      const p = params && typeof params === 'object' ? params : {};
      const call = () => (typeof auto.runTool === 'function' ? auto.runTool(name, p) : auto[name](p));
      return (await (s ? this.guarded(s, call) : call())) ?? {};
    };
    if (s?.viaTool) return run();
    const p = auto.queue.then(run, run);
    auto.queue = p.catch(() => {});
    return p;
  }

  async serveCall(s, m) {
    const { id, path } = m;
    const args = Array.isArray(m.args) ? m.args : [];
    const waits = WAITS_ON_PERSON.has(path);
    let out;
    if (waits) s.waitStart();
    try {
      if (!API_PATHS.includes(path)) throw new Error(`almost.${path} is not part of the API`);
      out = { ok: true, value: await this.serve(s, path, args) };
    } catch (e) {
      out = { ok: false, error: e?.message || String(e) };
    } finally {
      if (waits && !s.dead) s.waitEnd();
    }
    if (!s.dead) {
      try { s.worker.postMessage({ t: 'reply', id, ...out }); } catch (e) { s.worker.postMessage({ t: 'reply', id, ok: false, error: `the answer could not be handed over: ${e.message}` }); }
    }
  }

  /**
   * (0.118.0) A script the AI's scripts tool runs cannot open a window that waits for the person (a confirm, a dialog,
   * a file or folder window, the network question): nobody answers it, the tool call never ends and every later AI call
   * waits behind it. Refused at once instead, with what to do.
   */
  noWait(s, what) {
    if (!s?.viaTool) return;
    throw new Error(`${what} waits for the person, and ${s.name} was run through AI control, where nobody can answer it: ask the person to run ${s.name} from UTILITIES > ADD-INS > Scripts and Add-Ins (Run)`);
  }

  async serve(s, path, args) {
    const app = this.app;
    if (Object.hasOwn(TOOL_CALLS, path)) {
      const [tool, params] = TOOL_CALLS[path](...args);
      // 0.115.0 fix: a path the script names is the person's to pick (a folder for a save, the design for an open)
      if ((path === 'document.save' || path === 'exportFile' || path === 'drawings.exportFile') && params.path) params.path = await this.askWrite(s, params.path, `almost.${path}`);
      if (path === 'document.open') params.path = await this.askOpen(s, params.path);
      return this.tool(s, tool, params);
    }
    switch (path) {
      case 'tools.call': return this.tool(s, String(args[0] ?? ''), args[1]);
      case 'evaluate': {
        const kind = ['length', 'angle', 'count', 'scalar'].includes(args[1]) ? args[1] : 'length';
        const v = app.doc.evalExpr(String(args[0] ?? ''), kind);
        if (!Number.isFinite(v)) throw new Error(`"${args[0]}" does not work out to a number`);
        return v;
      }
      case 'parameters.list': return (await this.tool(s, 'get_state', {})).parameters || [];
      case 'duct.openings': {
        const b = await this.tool(s, 'get_body', { body: args[0] });
        if (!b.duct?.ends) throw new Error(`${args[0]} is not a duct fitting`);
        return b.duct.ends;
      }
      case 'selection.get': return this.selectionRefs(app.selection || [], true);
      case 'selection.set': {
        const { resolveItems } = await import('../automation/refs.js');
        const list = args[0] === undefined || args[0] === null ? [] : [].concat(args[0]);
        const items = list.length ? await resolveItems(app, list, { what: 'selection' }) : [];
        app.setSelection(items);
        return items.length;
      }
      case 'ui.addCommand': return this.addCommand(s, args[0] || {});
      case 'ui.removeCommand': {
        const full = s.commands.get(String(args[0]));
        if (!full) return false;
        this.ui.ribbon?.remove(full);
        s.commands.delete(String(args[0]));
        return true;
      }
      case 'ui.dialog': {
        if (!this.ui.dialog) throw new Error('Dialogs are not available here');
        this.noWait(s, 'almost.ui.dialog (a dialog)');
        s.dialogOpen = true;
        try { return await this.ui.dialog.show(s, args[0] || {}); } finally { s.dialogOpen = false; }
      }
      case 'ui.toast': {
        const kind = ['info', 'ok', 'warn', 'error'].includes(args[1]) ? args[1] : 'info';
        this.ui.toast?.(String(args[0] ?? '').slice(0, 400), kind, Math.max(1500, Math.min(15000, Number(args[2]) || 3800)));
        return true;
      }
      case 'ui.confirm': {
        this.noWait(s, 'almost.ui.confirm (a question)');
        const r = await this.ui.ask?.(String(args[0] ?? s.name).slice(0, 80).toUpperCase(), String(args[1] ?? '').slice(0, 2000),
          [{ key: 'ok', label: String(args[2] || 'OK').slice(0, 30), primary: true }, { key: 'cancel', label: 'Cancel' }]);
        return r === 'ok';
      }
      case 'files.open': {
        this.noWait(s, 'almost.files.open (a file window)');
        const o = args[0] && typeof args[0] === 'object' ? args[0] : {};
        const r = await this.store.openFile({ filters: fileFilters(o.filters) });
        if (r?.path) this.grant(s, r.path);
        return r ? { name: r.name, path: r.path || null, text: r.text } : null;
      }
      case 'files.save': {
        const o = args[0] && typeof args[0] === 'object' ? args[0] : {};
        if (typeof o.text !== 'string') throw new Error('almost.files.save({ name, text }): text is the file\'s words');
        this.noWait(s, 'almost.files.save (a file window)');
        const r = await this.store.saveFileAs({ defaultName: String(o.name || 'Untitled.txt'), text: o.text, filters: fileFilters(o.filters) });
        if (r?.path) this.grant(s, r.path);
        return r ? { name: r.name || null, path: r.path || null } : null;
      }
      case 'net.fetch': return this.fetch(s, args[0], args[1]);
      case 'events.listen': {
        const n = String(args[0]);
        if (!Object.hasOwn(EVENTS, n)) throw new Error(`No event "${n}" (events: ${Object.keys(EVENTS).join(', ')})`);
        if (args[1] === false) s.listens.delete(n); else s.listens.add(n);
        return true;
      }
      case 'tx.begin': this.txBegin(String(args[0] || '')); return true;
      case 'tx.end': await this.settle(); this.txEnd(); return true;
      default: throw new Error(`almost.${path} is not part of the API`);
    }
  }

  /** Picks as references; `full` adds what each face / edge is (its centre, normal, radius). */
  async selectionRefs(items, full = false) {
    const out = [];
    let topo = null;
    for (const it of items) {
      let sigs = null;
      if (full && (it.kind === 'face' || it.kind === 'edge') && it.bodyId) {
        try {
          if (!topo) { const { Topology } = await import('../automation/refs.js'); topo = new Topology(this.app); }
          sigs = await topo.sigs(it.bodyId);
        } catch { sigs = null; }
      }
      const r = refOfItem(this.app, it, sigs);
      if (r !== null) out.push(r);
    }
    return out;
  }

  // ------------------------------------------------------------------ the network (only for an add-in that asks)
  async fetch(s, url, opts = {}) {
    const m = s.manifest;
    if (!m?.permissions?.includes('network')) throw new Error(`${s.name} does not ask for the network: add "permissions": ["network"] to its manifest.json`);
    const set = this.settings();
    let said = set.network[s.name];
    if (said !== 'allow' && said !== 'deny') {
      this.noWait(s, `The network question (may ${s.name} reach the internet?)`);
      const r = await this.ui.ask?.('NETWORK', `${s.name} wants to reach the internet (${String(url).slice(0, 120)}).\nAllow it? AlmostCAD remembers your answer for this ${kindWord(m.type)}.`,
        [{ key: 'allow', label: 'Allow', primary: true }, { key: 'deny', label: "Don't Allow" }]);
      said = r === 'allow' ? 'allow' : 'deny';
      set.network[s.name] = said;
      this.saveSettings();
    }
    if (said !== 'allow') throw new Error(`${s.name} is not allowed the network (Scripts and Add-Ins > Details changes that)`);
    const u = String(url ?? '');
    if (!/^https?:\/\//i.test(u)) throw new Error('almost.net.fetch: an http:// or https:// address');
    const o = opts && typeof opts === 'object' ? opts : {};
    return this.store.scriptsFetch({ name: s.name, url: u, method: String(o.method || 'GET').toUpperCase(), headers: o.headers && typeof o.headers === 'object' ? o.headers : {}, body: typeof o.body === 'string' ? o.body : undefined });
  }

  // ------------------------------------------------------------------ add-in commands on the ribbon
  addCommand(s, spec) {
    if (s.kind !== 'addin') throw new Error(`${s.kind === 'console' ? 'Text Commands' : 'A script'} cannot put commands on the ribbon: an add-in does (manifest.json "type": "addin")`);
    const id = String(spec.id ?? '');
    if (!commandIdOk(id)) throw new Error(`almost.ui.addCommand: "id" is letters, digits, _ - . and starts with a letter (got "${id}")`);
    if (!String(spec.label ?? '').trim()) throw new Error(`almost.ui.addCommand: "${id}" needs a label`);
    if (!this.ui.ribbon) throw new Error('The ribbon is not available here');
    if (s.commands.has(id)) this.ui.ribbon.remove(s.commands.get(id));
    const full = this.ui.ribbon.add(s, { ...spec, id }, () => this.runCommand(s, id, full));
    s.commands.set(id, full);
    s.labels.set(id, String(spec.label).trim().slice(0, 40));
    return full;
  }

  /** An add-in's command clicked: its run() in the sandbox, its changes one undo step named after the command. */
  async runCommand(s, id, full) {
    const label = s.labels.get(id) || id;
    if (s.dead) { this.ui.toast?.(`${s.name} is not running`, 'error'); return; }
    if (s.busy.has(id)) { this.ui.toast?.(`${label} is still running`, 'info'); return; }
    s.busy.add(id);
    let how = 'ok';
    try {
      await this.grouped(label, () => s.invoke('command', id, []));
    } catch (e) {
      how = 'cancel';
      this.report(s, e);
    } finally {
      s.busy.delete(id);
      this.emit('commandFinished', { id: full, label, how });
    }
  }

  /** An error of a script or add-in the window started (it may have ended already): a toast and a Text Commands row. */
  reportError(name, e) {
    const msg = e?.message || String(e);
    for (const fn of this.listeners) { try { fn({ type: 'log', session: name, kind: 'script', level: 'error', text: msg }); } catch { /* ignore */ } }
    this.ui.toast?.(`${name}: ${msg}`, 'error', 8000);
  }

  /**
   * A call the script did not wait for was refused (0.115.0 fix: an add-in's addCommand naming a tab that is not there
   * went by in silence): a toast, a Text Commands row, and the add-in's line in the window says it while it runs.
   */
  unhandled(s, e) {
    s.trouble = e.message;
    this.report(s, e);
    this.changed();
  }

  /** A script's error: a toast with the file and line, and the line in its output. */
  report(s, e) {
    const msg = e instanceof ScriptError ? e.message : (e?.message || String(e));
    this.log(s, 'error', msg);
    this.ui.toast?.(`${s.name}: ${msg}`, 'error', 8000);
  }

  // ------------------------------------------------------------------ events
  /** An app event to every add-in that listens for it (each handler's changes one undo step). */
  emit(name, data) {
    const runs = [];
    for (const s of [...this.sessions.values()]) {
      if (s.dead || !s.listens.has(name)) continue;
      runs.push(this.grouped(`${s.name}`, () => s.invoke('event', name, [data])).catch((e) => this.report(s, e)));
    }
    return Promise.all(runs);
  }

  /** Before a design closes: the add-ins' beforeClose handlers, waited for (3 s at most). */
  async beforeClose(doc) {
    if (![...this.sessions.values()].some((s) => s.listens.has('beforeClose'))) return;
    let t;
    await Promise.race([this.emit('beforeClose', { name: doc?.name || '', file: doc?.path || null, unsaved: !!doc?.dirty }), new Promise((r) => { t = setTimeout(r, CLOSE_WAIT_MS); })]);
    clearTimeout(t);
  }

  // ------------------------------------------------------------------ the AI's scripts tool
  async toolCall({ action = 'list', name, confirmed_by_person: confirmed } = {}) {
    if (action === 'list') {
      const list = await this.list();
      const row = (it) => ({
        name: it.name, ...(it.manifest ? { version: it.manifest.version, description: it.manifest.description || undefined, author: it.manifest.author || undefined } : {}),
        ...(it.problem ? { problem: it.problem } : {}), ...(it.missing ? { cannot_run: it.missing } : {}),
      });
      return {
        scripts: list.filter((x) => x.type === 'script').map(row),
        add_ins: list.filter((x) => x.type === 'addin').map((it) => ({ ...row(it), running: it.running, ...(!it.running && it.startError ? { did_not_start: it.startError } : {}), ...(it.running && it.trouble ? { trouble: it.trouble } : {}), run_on_startup: it.startup, commands: (it.manifest?.commands || []).map((c) => c.label) })),
        folder: (await this.folderPath()) || undefined,
      };
    }
    if (action === 'run') {
      if (!name) throw new Error('name: the script to run (scripts action "list" names them)');
      if (confirmed !== true) throw new Error('Running a script is the person\'s decision: call this only when they asked for that script to run, with confirmed_by_person: true');
      try {
        const r = await this.runScript(name, { viaTool: true });
        return { ran: (await this.item(name)).name, ...(r.value !== undefined && r.value !== null ? { result: r.value } : {}), output: r.output, undo: 'Its changes are one undo step (undo takes the whole run back).' };
      } catch (e) {
        throw new Error(e instanceof ScriptError ? `${name} failed: ${e.message}` : e.message);
      }
    }
    throw new Error('action: "list" or "run"');
  }

  async folderPath() { try { return (await this.store.scriptsList())?.folder || null; } catch { return null; } }
}

/** A path as the file guard compares it: forward slashes, no "." / ".." parts, no trailing slash, lower case. */
export function normPath(p) {
  if (typeof p !== 'string' || !p.trim()) return '';
  const s = p.trim().replace(/\\/g, '/');
  const lead = /^\/\//.test(s) ? '//' : s.startsWith('/') ? '/' : '';
  const out = [];
  for (const part of s.slice(lead.length).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { out.pop(); continue; }
    out.push(part);
  }
  return (lead + out.join('/')).toLowerCase();
}

/** File filters a script gives ([{ name, extensions }] or ["csv", "txt"]) as the host's; none: every file. */
function fileFilters(f) {
  if (!f) return [{ name: 'All files', extensions: ['*'] }];
  const list = [].concat(f).map((x) => (typeof x === 'string' ? { name: `${x.toUpperCase()} files`, extensions: [x.replace(/^\./, '')] } : x && typeof x === 'object' ? { name: String(x.name || 'Files'), extensions: [].concat(x.extensions || ['*']).map((e) => String(e).replace(/^\./, '')) } : null)).filter(Boolean);
  return list.length ? list : [{ name: 'All files', extensions: ['*'] }];
}
