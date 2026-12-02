// The headless TAKEOFF workspace for the takeoff AI tests (test/takeoff-ai.test.mjs). Tests for the `takeoff` AI-control tool (src/automation/api.js: the takeoff action dispatcher, takeoffEdit, takeoffPieces):
// what an AI is told and what it is refused with. The TAKEOFF workspace needs a screen, so these run the real api.js
// on a headless stand-in for it (HeadlessWs: the real openTakeoff / addPart / report / step of workspace.js and the
// real TakeoffModify.apply, with the scene, the panel and the player's clock left out). Made-up takeoffs only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

// (api.js reaches a .json import that only the bundler reads; the Node test hands it the same file)
registerHooks({
  resolve(spec, ctx, next) { return spec.endsWith('.json') ? next(spec, { ...ctx, importAttributes: { type: 'json' } }) : next(spec, ctx); },
  load(url, ctx, next) { return url.endsWith('.json') ? next(url, { ...ctx, importAttributes: { type: 'json' }, format: 'json' }) : next(url, ctx); },
});
const { Automation } = await import('../../src/automation/api.js');
const { TakeoffWorkspace, takeoffKinds } = await import('../../src/takeoff/workspace.js');
const { TakeoffModify } = await import('../../src/takeoff/modify.js');
const { TakeoffModel, orderKeys, SEC_PER_ITEM } = await import('../../src/takeoff/engine.js');
const { runChecks, tally } = await import('../../src/takeoff/checks.js');
const { itemStatus } = await import('../../src/takeoff/engine.js');
export const { host } = await import('../../src/io/host.js');

export const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const STD = read('../../src/takeoff/standards.json');
export const CONNECT = read('./takeoff-connect.json');
export const clone = (o) => JSON.parse(JSON.stringify(o));

/** The TAKEOFF workspace without a screen: the parts api.js reaches, with the real methods of workspace.js where they run headless. */
export class HeadlessWs {
  constructor() {
    const ws = this;
    this.std = STD;
    this.kinds = takeoffKinds({});
    this.speed = 4;
    this.job = null; this.tm = null; this.order = []; this.shown = 0; this.problems = []; this.status = new Map();
    this.sel = null; this.sheetNote = null;
    this.panelClosed = false;
    this.sheetLoads = [];
    const doc = { path: '', name: 'Untitled', features: [], data: {}, history: { undoStack: [] }, assets: [], putAsset(t) { this.assets.push(t); return `a${this.assets.length}`; } };
    this.app = { workspace: 'takeoff', doc, prefs: {}, async setWorkspace(w) { this.workspace = w; }, editState(label, fn) { fn(doc); } };
    // (the clock: play reads the first item at once, the rest takes time)
    this.player = {
      playing: false, pause() { this.playing = false; }, setSpeed() {}, play() { this.playing = true; ws.shown = Math.min(ws.total, 1); },
      next() { ws.shown = Math.min(ws.total, ws.shown + 1); }, last() { ws.shown = ws.total; ws.runChecksNow(); }, first() { ws.shown = 0; ws.runChecksNow(); },
      seek(t) { ws.shown = Math.min(ws.total, Math.round(t / SEC_PER_ITEM)); ws.runChecksNow(); },
    };
    const mod = Object.create(TakeoffModify.prototype);
    Object.assign(mod, { ws, app: this.app, picks: [], renderProps() {}, valid: () => true, refind: () => null, onSheet: null });
    this.mod = mod;
  }
  get data() { return this.app.doc.data.takeoff || null; }
  get total() { return this.order.length; }
  edit(label, fn) { const d = this.app.doc.data; if (!d.takeoff) d.takeoff = { job: null, count: 0 }; fn(d.takeoff, d); }
  fromDoc() {
    const d = this.data;
    this.job = d?.job || null;
    this.order = this.job ? orderKeys(this.job) : [];
    this.tm = this.job ? new TakeoffModel(this.job, this.std) : null;
    this.shown = Math.min(d?.count ?? 0, this.total);
    this.sel = null;
    this.runChecksNow();
  }
  runChecksNow() {
    if (!this.job || !this.shown) { this.problems = []; this.status = new Map(); return; }
    const built = this.order.slice(0, this.shown);
    this.problems = runChecks(this.job, this.tm.model(built), { built: new Set(built), complete: this.shown === this.total, standards: this.std, kinds: this.kinds });
    this.status = itemStatus(this.problems);
  }
  commitCount() { if (this.data && this.job) this.data.count = this.shown; }
  afterPick() {}
  showPanel() {}
  fitAll() {}
  refreshStates() {}
  async removeTakeoff() { this.player.pause(); delete this.app.doc.data.takeoff; this.fromDoc(); }
  async openSheet(bytes, o) { this.edit('Open sheet', (t) => { t.sheet = { name: o.file.replace(/\.pdf$/i, ''), file: o.file, srcPage: o.page || 1, srcCount: 1, originPt: o.originPt || [0, 0], ptPerFt: o.ptPerFt || 9, rotationDeg: 0 }; }); this.sheetLoads.push(o.file); }
}
for (const m of ['openTakeoff', 'addPart', 'report', 'step', 'buildAll', 'startOver', 'isBuilt', 'sheetForTakeoff', 'setSpeed', 'play', 'engineRead', 'markNow', 'endPreview']) {
  HeadlessWs.prototype[m] = TakeoffWorkspace.prototype[m];
}
HeadlessWs.prototype.markNow = function () {};

/** An Automation on a headless TAKEOFF workspace: api(args) -> the answer, or throws the refusal's words. */
export function setup() {
  const w = new HeadlessWs();
  const auto = new Automation({ takeoffWs: w, workspace: 'takeoff', emit() {} });
  auto.prepare = async () => {};
  const api = (args) => auto.takeoff(args);
  const refusal = async (args) => { try { await api(args); } catch (e) { return e.message; } assert.fail(`not refused: ${JSON.stringify(args)}`); };
  return { w, api, refusal };
}
export async function loaded(job = CONNECT, { all = true } = {}) {
  const s = setup();
  await s.api({ action: 'load', takeoff: clone(job), play: false });
  if (all) await s.api({ action: 'all' });
  return s;
}

