// TAKEOFF workspace (renderer UI): the takeoff engine's work rebuilt in 3D as it reads — over the sheet it reads
// from, item by item (the units, the mains, box by box with their branches and diffusers, the return), each one
// shop-real (duct with its joints and fittings, VAV boxes, diffusers and grilles in the ceiling, flex, rooftop units)
// and checked as it lands: connections, the ceiling, duct lines crashing into each other, air flow, counts against
// the schedules. App.setWorkspace calls activate / deactivate; the App routes the canvas's pointer events, the keys
// and the browser tree here through app.workspaceViews.takeoff. The takeoff is the document's (doc.data.takeoff), so
// Undo / Redo are the design's.
//
//   doc.data.takeoff = { job (job.js), count (items read: the first `count` of the reading order), file, sheet:
//                        { asset (a one-page PDF, base64), name, file, srcPage, originPt, ptPerFt, rotationDeg,
//                        pageBox } }
//   the stand-in engine replays the reading order on the SHOP workspace's Player and bar (an item a beat); the
//   real engine adds what it reads through the automation tool (addPart: on the end of the order, built at once)
import { keepShopNumbers, camNumbers } from '../drawings/shoppieces.js';
import { createShopDrawing } from '../drawings/shopdrawing.js';
import { beginGroup, endGroup } from '../scripting/undo.js';
import * as THREE from 'three';
import { h, iconEl, toast, showMenu, ask, modal, tooltip } from '../ui/dom.js';
import { host } from '../io/host.js';
import { COLORS } from '../view/viewport.js';
import { Player, clock } from '../shop/player.js';
import { ShopBar } from '../shop/bar.js';
import { shopPanel, section, infoRows, hint, button, speedSeg, checkRows, stepRows, runSection, fill } from '../shop/panel.js';
import { normalizeJob, normalizePart, mergeJob, findItem, SYSTEMS, sysKeyOf } from './job.js';
import { runChecks, tally, CHECK_WORDS, checkList, kindsRun, nothingFound, readingNotesOf } from './checks.js';
import { TakeoffModel, orderKeys, replayTimes, countAt, itemInfo, itemStatus, takeoffCsv, runSizes, itemSig, SEC_PER_ITEM, SPEEDS, builtHangers } from './engine.js';
import { layoutHangers, hangerSigs, keepHangers } from './hangers.js';
import { getHangerTables, hangerTablesWhy } from './hangertables.js';
import { buildModel } from './geometry.js';
import { solveHeights } from './elevate.js';
import { tidyAuto, addDamperAt } from './edit.js';
import { DAMPER_WORDS } from './ratedwalls.js';
import { ratedRows } from './ratedui.js';
import { openNet } from './fittingModel.js';
import { TakeoffModify } from './modify.js';
import { jobToDesign } from './job.js';
import { jductcamFromJob } from './jductcam.js';
import { isWeb } from '../core/web.js';
import { MODEL_FILTERS, isModelFile, readModelFile, modelTakeoff, rvtLine } from './modelOpen.js';
import { rvtRead } from '../io/rvt.js';
import { corrections, summaryText, correctionRecords, newRecords, toJsonl, latestRecords } from './corrections.js';
import { refreshFittings } from '../duct/jductcam.js';
import { modelExtent } from './geometry.js';
import { TakeoffScene } from './render.js';
import { TakeoffModels } from './models.js';
import { sheetPages } from '../sheet/underlay.js';
import { SheetUnder, sheetPage, LineUpPicker, confirmLineUp, lineUpToast } from '../sheet/under.js';
import { pickSheetFile } from '../sheet/dialog.js';
import { calOf, scaleWords, swapPage, sheetFileNames, takeoffPage, sameSheet } from '../sheet/calib.js';
import { takeoffStandards } from './std.js';

const KIND_ICON = { equipment: 'tk-rtu', vav: 'tk-vav' };
const CHECK_KINDS = Object.keys(CHECK_WORDS);
const CHECK_EVERY_MS = 160;   // while it plays, the checks run at most this often
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
// the checks' severities in the words the project's checks use (the Fab Check, the fab_check tool)
const SEV_NAME = { error: 'error', warn: 'warning', info: 'note' };
/** A takeoff's file name as its name ("Sample Set M-101 First Floor.takeoff.json" -> "Sample Set M-101 First Floor"). */
export const takeoffName = (file) => String(file || '').split(/[\\/]/).pop().replace(/\.takeoff\.json$|\.json$/i, '').trim();

/** The standards the takeoff uses: standards.json with the shop's own numbers (Preferences > Takeoff Standards). */
export { takeoffStandards };

/** The checks the shop runs (Preferences > Takeoff Standards; all of them unless turned off). */
export function takeoffKinds(prefs) {
  const on = prefs?.takeoff?.checks || {};
  return new Set(CHECK_KINDS.filter((k) => on[k] !== false));
}

// the show / put away group of the takeoff's units (beside the systems' SA, RA ...)
const UNITS = 'UNITS';

export class TakeoffWorkspace {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.scene = new TakeoffScene(app.vp);
    // (0.94.0) other trades' models loaded in, see-through, checked against the duct (models.js)
    this.models = new TakeoffModels(this);
    // (0.106.0) the sheet under the takeoff is the shared one (src/sheet/under.js, BUILDING lays one under each level)
    this.sheetUnder = new SheetUnder(app, { busy: true });
    this.sheet = this.sheetUnder.underlay;
    // (0.64.0) the background sheet: the architect's ceiling plan under the takeoff, for a shop drawing's background
    this.backUnder = new SheetUnder(app, { overlay: true, words: 'background sheet' });
    this.backUnderlay = this.backUnder.underlay;
    this.backShown = true;
    this.player = new Player();
    this.bar = new ShopBar(app, this.player, { id: 'takeoff-bar' });
    this.panel = shopPanel(app, { id: 'takeoff-panel', title: 'TAKEOFF', key: 'takeoff-panel', minW: 300, minH: 360, onClose: () => { this.panelClosed = true; } });
    this.active = false;
    this.job = null;
    this.tm = null;
    this.order = [];
    this.shown = 0;            // items in the 3D view (the first `shown` of the order)
    this.problems = [];
    this.status = new Map();
    this.sel = null;           // the item picked
    this.hover = null;
    this.pickedProblem = null; // the problem picked (its ring stands out)
    this.filter = 'all';       // the panel's list: 'all' items or 'problems'
    this.speed = 4;
    this.showTags = true;
    this.systemsHidden = new Set();
    this.hangersShown = true;  // (0.91.0) the hangers in the 3D view (SETTINGS > DISPLAY > Hangers)
    this.hangerList = [];      // the built lines' hangers as hangers.js works them out (checks, PROPERTIES, the view)
    this.tags = [];
    this.lining = null;        // Line Up the Sheet in progress
    this.mod = new TakeoffModify(this);   // MODIFY: picking fittings, PROPERTIES, the edit tools
    this.std = takeoffStandards(app.prefs);
    this.kinds = takeoffKinds(app.prefs);
    this.stdSig = JSON.stringify(app.prefs?.takeoff || {});
    this.player.on('time', () => this.onTime());
    this.player.on('state', (on) => this.onPlayState(on));
    this.player.on('end', () => this.onPlayState(false));
    this.player.on('speed', (k) => { this.speed = k; this.syncPanel(); });
    // tags that land on each other: the more important one stays (the picked problem, errors, then the rest)
    this.vp.on('afterRender', () => this.declutter());
    app.on('docLoaded', () => this.fromDoc());
    app.on('docRestored', () => this.fromDoc());
    app.on('prefs', () => {
      // Preferences put the design's grid back: here it stays away (it comes back on leaving when it is on)
      if (this.active) {
        if (this.saved) this.saved.grid = this.vp.showGrid;
        this.vp.showGrid = false;
        this.vp.markSceneDirty();
      }
      this.unitsChanged();
      const sig = JSON.stringify(this.app.prefs?.takeoff || {});
      if (sig === this.stdSig) return;
      this.stdSig = sig;
      this.std = takeoffStandards(this.app.prefs);
      this.kinds = takeoffKinds(this.app.prefs);
      this.rebuild();
    });
    // the document's units (DESIGN's Units…): the words with lengths in them are written again
    app.on('display', () => this.unitsChanged());
    this.lastFmt = this.fmtSig();
  }

  // ================================================================== the document
  get data() { return this.app.doc.data.takeoff || null; }
  get total() { return this.order.length; }
  get count() { return this.shown; }

  /** Read the takeoff from the document again (opened, undone, redone). */
  fromDoc() {
    const d = this.data;
    let changed = false;
    // a placing tool's preview over the takeoff goes first: the document is the takeoff (an undo while a tool previews
    // must not bring back the takeoff from before it)
    if (this.previewing) this.showJob(null);
    // the document says where the takeoff is: nothing read here goes back into it
    this.restoring = true;
    clearTimeout(this.commitTimer);
    try {
      this.player.pause();
      const jobSig = d?.job ? JSON.stringify(d.job) : '';
      changed = jobSig !== this.jobSig;
      // the same takeoff edited (MODIFY, an undo of an edit): only the items the edit touched are built again, and what
      // is picked stays picked
      const edited = changed && this.job && d?.job && this.job.name === d.job.name && (this.data?.file || '') === (this.fileWas || '');
      this.fileWas = this.data?.file || '';
      if (edited) {
        this.jobSig = jobSig;
        this.setJob(d.job, Math.min(d.count ?? 0, orderKeys(d.job).length));
        this.now = null;
        this.loadPlayer(this.shown);
        // an undo / redo: what is picked and gone lets go, PROPERTIES shows the job as it is now
        if (!this.mod.applying) this.mod.revalidate();
      } else {
        if (changed) {
          this.jobSig = jobSig;
          this.job = d?.job || null;
          this.order = this.job ? orderKeys(this.job) : [];
          this.tm = this.job ? new TakeoffModel(this.job, this.std) : null;
          this.fullExtent = null;
          this.scene.clear();
          this.shown = 0;
          this.sel = null;
          this.pickedProblem = null;
          this.problems = [];
          this.mod.endTool();
          this.mod.picks = [];
          this.mod.hover = null;
          // PROPERTIES lets go of what was picked in the takeoff before (round 7: it kept showing the other takeoff's
          // unit and its ducts after a takeoff sent took its place)
          this.mod.renderProps();
        }
        this.now = null;
        this.loadPlayer(Math.min(d?.count ?? 0, this.total));
      }
    } finally {
      this.restoring = false;
    }
    this.readingAt(null);
    // a new takeoff (or none): the old one's findings, rings and tags go (nothing read yet runs no check by itself)
    if (changed) this.runChecksNow();
    this.updateBox();
    this.loadSheet();
    // (0.94.0) the other trades' models as the design has them; what the checks see of them changed (an undo, a
    // design opened): the checks again
    this.models.sync();
    if (!changed && this.models.checkSig() !== this.modelsSig) this.runChecksNow();
    this.panelState = null;
    this.syncPanel();
    if (this.active) this.app.browser.render();
  }

  /**
   * Put a job on screen in place of the one shown (an edit, its undo, or a preview while Move runs): the items whose
   * model would be built the same keep theirs (itemSig), the others are built again; `count` items shown.
   */
  setJob(job, count, { checks = true } = {}) {
    const old = this.job, oldTm = this.tm;
    const order = orderKeys(job);
    const tm = new TakeoffModel(job, this.std);
    const same = new Set();
    if (old && oldTm) {
      for (const k of order) {
        if (oldTm.cache.has(k) && itemSig(old, k) === itemSig(job, k)) { tm.cache.set(k, oldTm.cache.get(k)); same.add(k); }
      }
    }
    const shownBefore = new Set(this.order.slice(0, this.shown));
    const shownNow = new Set(order.slice(0, count));
    for (const k of shownBefore) if (!shownNow.has(k) || !same.has(k)) this.scene.removeItem(k);
    this.job = job;
    this.order = order;
    this.tm = tm;
    this.fullExtent = null;
    for (const k of order.slice(0, count)) if (!this.scene.items.has(k)) this.addToScene(k);
    this.shown = count;
    if (this.sel && !this.isBuilt(this.sel)) this.sel = null;
    if (checks) this.runChecksNow();
    this.updateBox();
  }

  /**
   * A job shown for a moment (Move / Copy's preview) without going into the document; null puts the document's back.
   */
  showJob(job, { checks = true } = {}) {
    // (0.70.0) a tool run on a shop drawing's sheet: the sheet draws what it would make (drawings/ducthost.js), the
    // takeoff and its 3D view stay as they are
    if (this.mod?.onSheet && !this.active) { this.mod.onSheet.sheetPreview(job, { checks }); return; }
    if (job) {
      if (!this.previewing) this.previewing = { job: this.job, count: this.shown, order: this.order };
      // what was built and what the preview adds (round 7: a placing tool's new duct lines sit amid the others in the
      // order - counted to the old count, the last of the takeoff went out of sight while the pointer was over a duct)
      const was = this.previewing, built = new Set(was.order.slice(0, was.count)), known = new Set(was.order);
      let count = 0;
      orderKeys(job).forEach((k, i) => { if (built.has(k) || !known.has(k)) count = i + 1; });
      // checks: a move's preview is checked as it goes (a clash shows while dragging); a placing tool's is not (the
      // stub it would place is no open-end problem) - the takeoff's own stay
      was.checks = checks;
      this.setJob(job, count, { checks });
      return;
    }
    const was = this.previewing;
    if (!was) return;
    this.previewing = null;
    this.setJob(was.job, was.count);
  }

  // ================================================================== hangers (0.91.0)
  /**
   * Lay Out Hangers: every built duct line's hangers (or `runs`' only) laid out at the shop's spacing, the ones placed
   * or moved by hand kept - one undo step. -> { hangers, lines, special } or null.
   */
  layoutHangersNow(runs = null) {
    // (no hanger tables entered: refuse in plain words, never lay out hangers that cannot be sized)
    if (!getHangerTables()) { const why = hangerTablesWhy(); if (this.mod) this.mod.lastWhy = why; toast(why, 'error', 7000); return null; }
    if (!this.job || !this.shown) { toast('Build the takeoff first (BUILD > Build All)', 'info', 3000); return null; }
    this.endPreview();
    const built = new Set(this.order.slice(0, this.shown));
    const lines = runs ? runs.filter((id) => built.has(`run:${id}`)) : this.job.runs.filter((r) => built.has(`run:${r.id}`) && !r.leftOut).map((r) => r.id);
    if (!lines.length) { toast('No built duct line to hang', 'info', 2500); return null; }
    const model = buildModel(this.job, { standards: this.std });
    // (the person's own date, not the UTC one)
    const d0 = new Date();
    const today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
    const label = runs ? `Lay Out Hangers on ${lines.length === 1 ? lines[0] : `${lines.length} lines`}` : 'Lay Out Hangers';
    // (the layout is the edit: the keeping-up after it has nothing left to do)
    this.noHangerKeep = true;
    let res;
    try {
      res = this.mod.apply(label, (job) => {
        const items = layoutHangers(job, model, this.std, { runs: lines, built });
        job.hangers = { items, laid: today, ...(runs ? (job.hangers?.all ? { all: true } : {}) : { all: true }) };
        return { ok: true, made: [] };
      }, { picks: () => this.mod.picks.filter((p) => !p.ref?.hanger) });
    } finally { this.noHangerKeep = false; }
    const mine = this.hangerList.filter((x) => lines.includes(x.run));
    const special = mine.filter((x) => x.special).length;
    const out = { hangers: mine.length, lines: lines.length, special };
    if (res || this.mod.lastNoop) toast(`${mine.length} hanger${mine.length === 1 ? '' : 's'} on ${lines.length} duct line${lines.length === 1 ? '' : 's'}${special ? ` - ${special} past SMACNA's tables: see CHECK` : ''}`, special ? 'warn' : 'info', 4000);
    return res || this.mod.lastNoop ? out : null;
  }

  /** Show or put away the hangers in the 3D view. */
  setHangersShown(on) {
    this.hangersShown = !!on;
    this.scene.setHangersShown(this.hangersShown);
    if (this.active) this.app.browser.render();
  }

  /** Rebuild everything from the job (the standards changed: sizes of fittings, the checks' numbers). */
  rebuild() {
    if (!this.job) return;
    const k = this.shown;
    this.tm = new TakeoffModel(this.job, this.std);
    this.fullExtent = null;
    this.scene.clear();
    this.shown = 0;
    this.showCount(k, { force: true });
    this.updateBox();
  }

  /** An undoable change to the takeoff in the document (app.editState: the model is not touched, no regeneration). */
  edit(label, fn) {
    this.app.editState(label, (doc) => {
      if (!doc.data.takeoff) doc.data.takeoff = { job: null, count: 0 };
      // (0.65.0) a shop drawing's piece numbers stay with their pieces: kept as they show before the edit (a drawing that
      // kept none yet), and a new piece takes the next number on its sheet - in this same undo step
      const std = this.std || {};
      try { keepShopNumbers(doc.data, std, { unpinned: true }); } catch (e) { console.error(e); }
      // (0.91.0) the hangers laid out ride with the edit: each duct line it changes is laid out again (hangers.js)
      const sigs = doc.data.takeoff?.job?.hangers ? hangerSigs(doc.data.takeoff.job, std) : null;
      fn(doc.data.takeoff, doc.data);
      try {
        const t = doc.data.takeoff;
        if (sigs && t?.job?.hangers && !this.noHangerKeep) keepHangers(t.job, sigs, std, { built: new Set(orderKeys(t.job).slice(0, t.count ?? 0)) });
      } catch (e) { console.error(e); }
      try { keepShopNumbers(doc.data, std); } catch (e) { console.error(e); }
    });
    this.scheduleCorrectionLog();
  }

  /**
   * The correction log (0.32.0): a little after each edit, every correction against what the engine read that is not
   * logged yet goes to userData/jdtakeoff/corrections/<takeoff>.jsonl (corrections.js correctionRecords, one typed
   * JSON line each, with its reason code) - what the engine's training and its eval read. Best effort: a log that
   * cannot be written never stops an edit. The first log of a takeoff reads the file back so a correction logged in an
   * earlier session is not logged twice.
   */
  scheduleCorrectionLog(delay = 1500) {
    clearTimeout(this.logTimer);
    this.logTimer = setTimeout(() => { this.logCorrections().catch(() => {}); }, delay);
  }

  correctionsKey() { return this.fileStem(); }

  async logCorrections() {
    if (!this.job || this.restoring) return null;
    const read = this.engineRead();
    if (!read) return null;
    const key = this.correctionsKey();
    if (this.loggedKey !== key) {
      this.loggedKey = key;
      this.logged = new Set();
      try {
        const was = latestRecords(await host.correctionsRead(key));
        for (const r of was) this.logged.add(`${r.kind}|${r.item}|${JSON.stringify(r.after ?? null)}`);
      } catch { /* no log yet, or none readable */ }
    }
    const info = await host.appInfo().catch(() => ({}));
    const recs = correctionRecords(read, this.job, {
      set: this.data?.sheet?.file || this.data?.file || '', sheet: this.data?.sheet?.name || this.job.sheet?.name || '', view: this.job.name || '',
      engine: read.engine || this.data?.engine || '', app: `AlmostCAD ${info.version || ''}`.trim(),
    });
    const fresh = newRecords(recs, this.logged);
    if (!fresh.length) return { logged: 0 };
    const r = await host.correctionsLog({ key, text: toJsonl(fresh) });
    return { logged: fresh.length, ...(r || {}) };
  }

  /** The document's lengths for the words: building lengths in ft-in when it shows fractional inches, to 1/2". */
  get fmt() {
    const app = this.app;
    const frac = (app.doc.settings.displayFormat || app.prefs.displayFormat || 'fractional') === 'fractional';
    return { long: (v) => app.fmtLen(v, { denom: 2, ...(frac ? { format: 'architectural' } : {}) }), short: (v) => app.fmtLen(v, { denom: 2 }) };
  }

  /** The document's display format as a key (a change writes the words again). */
  fmtSig() {
    const a = this.app, st = a.doc.settings;
    return `${st.displayFormat || a.prefs.displayFormat || 'fractional'}|${st.denom || a.prefs.denom || ''}|${st.decimals ?? a.prefs.decimals ?? ''}`;
  }

  /** The display format changed: the checks' words, the tags, the panel and the tree are written again. */
  unitsChanged() {
    const sig = this.fmtSig();
    if (sig === this.lastFmt) return;
    this.lastFmt = sig;
    if (!this.job) return;
    this.runChecksNow();
    this.panelState = null;
    this.syncPanel();
    if (this.now) this.readingAt(this.now);
  }

  /**
   * Undo / Redo are coming (App.undo): a run of the player, or a scrub still settling, goes into the document first, so
   * the Undo takes back what was just done.
   */
  settle() {
    if (this.player.playing) this.player.pause();
    else if (this.commitTimer) this.commitCount();
  }

  /** The panel comes back with the next thing done here (Close only puts it away until then). */
  showPanel() {
    if (!this.panelClosed) return;
    this.panelClosed = false;
    this.panelState = null;
    this.syncPanel();
  }

  /** SETTINGS > DISPLAY > Takeoff Panel. */
  setPanelShown(on) {
    if (on) { this.showPanel(); return; }
    this.panelClosed = true;
    this.panel.hide();
  }

  /** What the replay has read goes into the document (one Undo step for a run of the player). */
  commitCount() {
    clearTimeout(this.commitTimer);
    this.commitTimer = null;
    if (this.player.playing) return;   // the run goes in when it stops
    // the reading a takeoff's open started (it plays at once) is part of the open, so one Undo takes the open back
    // (round 7: "Replace It: Undo brings the one here back" took two); a step or a play after it is a step of its own
    const d = this.data;
    if (!d || !this.job) return;
    const was = d.count ?? 0, now = this.shown;
    if (was === now) return;
    // (taken when something is read: a pause with nothing read yet leaves it for the run that reads)
    const fold = this.foldReading;
    this.foldReading = false;
    const label = now === 0 ? 'Reset' : now === this.total && now - was > 1 ? 'Build all' : now > was ? `Read ${now - was} item${now - was === 1 ? '' : 's'}` : `Back to ${now} item${now === 1 ? '' : 's'}`;
    if (fold) this.editOrFold(label, (t) => { t.count = now; });
    else this.edit(label, (t) => { t.count = now; });
  }

  /**
   * An edit that goes into the takeoff's Open step while nothing else was done since it (the sheet it came with, the
   * reading it started): one Undo takes the open back (round 7: "Replace It: Undo brings the one here back" took two or
   * three, the first only un-reading the new takeoff).
   */
  editOrFold(label, fn) {
    const doc = this.app.doc, h = doc.history;
    if (!this.openStep || h.undoStack[h.undoStack.length - 1] !== this.openStep) { this.edit(label, fn); return; }
    if (!doc.data.takeoff) doc.data.takeoff = { job: null, count: 0 };
    fn(doc.data.takeoff);
    doc.touch(label);
    this.app.refreshToolbarState?.();
  }

  // ================================================================== opening a takeoff and its sheet
  /** Open a takeoff (a parsed JSON in the design or engine shape); play: start reading it. */
  async openTakeoff(obj, { name = '', play = true, path = '', freshSheet = false } = {}) {
    // the duct lines with no heights of their own: tight under the structure, the smaller dropping under the bigger
    // where they cross (elevate.js); heights the takeoff gives stay
    const read = normalizeJob(obj, { standards: this.std });
    // a takeoff saved here opens as it was left: JDcad's own drops are taken out and made again the same
    tidyAuto(read);
    openNet(read);   // (the connections it reads kept: the tees it names, the guesses it made)
    const job = solveHeights(read, { standards: this.std }).job;
    // (round 7: one with nothing left in it - every run the reading made deleted - opens over its sheet, to draw on)
    if (!orderKeys(job).length && !job.sheet) throw new Error('Nothing in this takeoff to build: no duct runs (two points or more), boxes, diffusers, grilles or units');
    if (this.app.workspace !== 'takeoff') await this.app.setWorkspace('takeoff');
    // what the engine read, kept as it was (CHECK > Engine Corrections compares the takeoff as corrected with it): a
    // takeoff saved here carries it (engine_read); a document asset, out of the undo steps
    const engineRead = obj?.engine_read && Array.isArray(obj.engine_read.runs) ? obj.engine_read : job;
    const doc = this.app.doc;
    const readKey = doc.putAsset(JSON.stringify(engineRead));
    // a design with nothing in it, never saved, takes the takeoff's name (Save As offers it; "Untitled" said nothing of
    // which takeoff it holds)
    // (round 136: and one that took the name of the takeoff that was here takes the new one's: after a second load the tab
    // still read the first file)
    const was = this.job ? takeoffName(this.data?.file) : '';
    if (!doc.path && !doc.features.length && takeoffName(name) && ((doc.name === 'Untitled' && !this.job) || (was && doc.name === was))) doc.data.name = takeoffName(name);
    // (AI control, freshSheet: a takeoff opened over another takeoff drops that one's sheet unless it names the same sheet -
    // by hand a sheet opened first stays under the takeoff opened next)
    let dropped = false;
    this.edit('Open takeoff', (t) => {
      dropped = !!(freshSheet && this.job && t.sheet && !sameSheet(t.sheet, job.sheet));
      t.job = job;
      t.count = 0;
      t.file = name || '';
      t.read = readKey;
      if (dropped) delete t.sheet;
      // a sheet already open stays when the new takeoff says nothing of its own
      if (t.sheet && job.sheet && (job.sheet.originPt || job.sheet.ptPerFt)) Object.assign(t.sheet, sheetPlacement(job.sheet));
    });
    // (the sheet it comes with and the reading it starts go into this step: editOrFold)
    this.openStep = doc.history.undoStack[doc.history.undoStack.length - 1] || null;
    this.foldReading = !!play;
    this.fromDoc();
    this.showPanel();
    // its sheet: the page of its own drawing set it was read from, or its PDF found next to the takeoff file
    this.sheetNote = (await this.sheetForTakeoff(job, path)) || (dropped ? 'dropped' : null);
    // (nothing to build - a plan drawn as a picture, taken off by hand: the sheet from above, to draw over)
    if (!this.total && this.data?.sheet) this.vp.nav.setView(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), { face: true, instant: true });
    this.fitAll();
    if (play && this.total) { this.player.setSpeed(this.speed); this.player.play(); }
    return job;
  }

  /**
   * A takeoff just opened, and its sheet (job.sheet: name, file, page): a sheet under it that is another page of the
   * same drawing set is turned to the takeoff's page (read again from the set's file, in the desktop app); with no
   * sheet open, the takeoff's PDF next to the takeoff file (takeoffPath) is opened at its page. -> 'swapped' |
   * 'other-page' (said, not done) | 'found' | null
   */
  async sheetForTakeoff(job, takeoffPath = '') {
    const js = job.sheet;
    if (!js) return null;
    const s = this.data?.sheet;
    const said = js.name ? ` (${js.name})` : '';
    if (s) {
      const pg = swapPage(s, js);
      if (!pg) return null;
      if (s.path && host.isDesktop) {
        try {
          const f = await host.readPdfFile(s.path);
          await this.openSheet(f.bytes, { file: s.file, path: s.path, page: pg, withOpen: true });
          toast(`The sheet under the takeoff is now page ${pg} of ${s.file}${said}: the page the takeoff was read from`, 'ok', 6000);
          return 'swapped';
        } catch { /* the set moved or is gone: said below */ }
      }
      toast(`This takeoff was read from page ${pg} of ${s.file}${said}; the sheet under it is page ${s.srcPage}. SHEETS > Open Sheet and pick page ${pg}.`, 'warn', 10000);
      return 'other-page';
    }
    if (!takeoffPath || !isAbsPath(takeoffPath) || !host.isDesktop) return null;
    const dir = takeoffPath.replace(/[\\/][^\\/]*$/, '');
    const sep = takeoffPath.includes('\\') ? '\\' : '/';
    for (const n of sheetFileNames(js)) {
      const p = `${dir}${sep}${n}`;
      if (!(await host.fileExists(p).catch(() => false))) continue;
      try {
        const f = await host.readPdfFile(p);
        const pages = await sheetPages(f.bytes);
        // a set says nothing of which page unless the takeoff does
        const page = pages.length === 1 ? 1 : js.page && js.page <= pages.length ? js.page : null;
        if (!page) continue;
        await this.openSheet(f.bytes, { file: f.name, path: f.path, page, pages, withOpen: true });
        toast(`${js.name || f.name} is under the takeoff (${f.name}${pages.length > 1 ? `, page ${page}` : ''})`, 'ok', 5000);
        return 'found';
      } catch (e) {
        toast(`${n} is next to the takeoff but could not be opened: ${e.message}`, 'error', 6000);
        return null;
      }
    }
    return null;
  }

  /**
   * A takeoff JD Takeoff sent (the hub's JD Takeoff tab writes it beside its drawing set): opened like Open Takeoff…,
   * its sheet found next to it. Refused, with what to do, while the user is in the middle of something here (a window
   * waiting for an answer, a sketch, a command dialog). -> { name, items, sheet }
   */
  async openTakeoffPath(p, opts = {}) {
    // AlmostCAD's own Recover Unsaved Work, offered at its start, is up: the takeoff opens once it is answered (round 7:
    // a takeoff sent as AlmostCAD started was refused - "close it, then send again" - for a window it had opened itself)
    const later = this.afterRecoveryOffer(() => this.openTakeoffPath(p, opts), String(p).split(/[\\/]/).pop());
    if (later) return later;
    await this.readyForSent();
    const f = await host.openPath(p);
    let obj;
    try { obj = JSON.parse(f.text); } catch { throw new Error(`${f.name} is not a takeoff file (it is not JSON)`); }
    const open = async () => {
      const group = opts.shopDrawing ? beginGroup(this.app.doc.history) : null; // (the design's history as it is: the send and the drawing fold into one step)
      const job = await this.openTakeoff(obj, { name: f.name || '', path: f.path || p });
      // (a plan view nothing was read from - drawn as a picture - comes with its sheet alone: drawn over by hand)
      if (this.total) toast(`${job.name}: ${this.total} items to read (from AlmostTakeoff)`, 'ok', 3000);
      else toast(`${job.name}: nothing read from its plan to build - take it off over the sheet (DUCT tab)`, 'info', 6000);
      const named = job.sheet?.name || job.sheet?.file;
      if (!this.data?.sheet && named) toast(`Open its sheet (${named}${job.sheet.page ? `, page ${job.sheet.page}` : ''}) to see the takeoff over it: SHEETS > Open Sheet`, 'info', 6000);
      const shop = opts.shopDrawing ? await this.autoShopDrawing(group) : null;
      return { name: job.name, items: this.total, sheet: this.sheetNote || null, ...(shop ? { shopDrawing: shop } : {}) };
    };
    return this.openSent(takeoffName(f.name) || 'The takeoff', open, opts);
  }

  /**
   * (round 136, the step bar's send) A takeoff arriving: opened here when no takeoff is, else (opts.newDesign) in a design
   * of its own with no question - the second sheet of one send - else the question (askThenOpen).
   */
  async openSent(name, open, opts = {}) {
    if (!this.job) return open();
    if (opts.newDesign) { await this.app.newDocument(); return open(); }
    return this.askThenOpen(name, open, { wait: !!opts.wait });
  }

  /**
   * (round 136) The auto shop drawing of the takeoff just opened: every item built, then the shop drawing the way
   * DRAWING > New Shop Drawing makes it with its first answers (the bottom title strip, 1/4" scale, the takeoff's sheet
   * under it, as many sheets as the job takes). The open, the build and the drawing are ONE undo step (group: scripting/undo.js beginGroup, taken before the open): Undo takes the
   * whole send back. -> { name, sheets } | null (nothing to build: a plan drawn as a picture)
   */
  async autoShopDrawing(group = null) {
    const app = this.app;
    if (!this.job || !this.total) return null;
    this.buildAll();
    const last = app.prefs.shopDrawing || {};
    const dw = await createShopDrawing(app, { sheet: 'bottom', scale: 1 / 48, split: true, title: last.title || '', dwgNo: last.dwgNo || 'SD-101', drawn: last.drawn || '', label: last.label || 'DUCTWORK PLAN' });
    // the steps since the group began (the open, the build, the drawing) fold into one, as a script's commands do (scripting/undo.js):
    // the history before the send stays as it was, and one Undo takes the open, the build and the drawing back
    if (group) endGroup(group, 'Send to shop drawing');
    toast(`${dw.name}: ${dw.sheets.length} sheet${dw.sheets.length === 1 ? '' : 's'} made from the takeoff (one Undo takes it back)`, 'ok', 5000);
    return { name: dw.name, sheets: dw.sheets.length };
  }

  /**
   * A takeoff about to open while another is open here: asked first, for the one here gives way (round 7: a takeoff
   * sent from AlmostTakeoff took the place of the corrected one open here with no word - only Undo brought it back).
   * New Design opens it in a design of its own (the design here saved or let go, as its own Save question asks);
   * Replace It opens it here in place of the other (Undo brings that one back). -> true (open it) | false (cancelled)
   */
  async makeRoomFor(name) {
    if (!this.job) return true;
    const here = takeoffName(this.data?.file) || this.job.name || 'a takeoff';
    const unsaved = this.app.doc.dirty ? ' (with changes not saved)' : '';
    const r = await ask('A takeoff is open', `This design has a takeoff in it: ${here}${unsaved}.\n\nOpen ${name} in a new design, or here in place of it? (Undo brings the one here back.)`, [
      { key: 'new', label: 'New Design', primary: true }, { key: 'here', label: 'Replace It' }, { key: 'cancel', label: 'Cancel' }]);
    if (r === 'here') return true;
    return r === 'new' ? this.app.newDocument() : false;
  }

  /**
   * A takeoff sent while another is open here: AlmostCAD asks first (makeRoomFor) and the sender is answered at once
   * (the hub waits two minutes, and a Save As can take longer); open() runs on the answer, its failure a toast.
   * -> { name, items: null, queued: 'asked' }
   */
  askThenOpen(name, open, { wait = false } = {}) {
    const going = (async () => {
      if (await this.makeRoomFor(name)) return open();
      toast(`${name} was not opened: the takeoff here stays`, 'info', 5000);
      return { name, cancelled: true };
    })();
    // (wait - the step bar's send: the sender hears after the answer, with what opened, the shop drawing too)
    if (wait) return going;
    going.catch((e) => toast(`${name} could not be opened: ${e.message}`, 'error', 6000));
    return { name, items: null, queued: 'asked' };
  }

  /**
   * While the start-up offer of what a crash left (RECOVER UNSAVED WORK) is up, a sent takeoff waits for its answer:
   * open() then runs (its failure a toast) and this answers at once. -> { name, queued } | null (nothing in the way)
   */
  afterRecoveryOffer(open, name) {
    const offer = this.app.recoveryOffer;
    if (!offer) return null;
    offer.then(() => open()).catch((e) => toast(`${name} could not be opened: ${e.message}`, 'error', 6000));
    return { name, items: null, queued: 'recovery' };
  }

  /** Refused, with what to do, while the user is in the middle of something here; a command with no dialog is ended. */
  async readyForSent() {
    const app = this.app;
    const modal = document.querySelector('.modal-back:not(.nonmodal)');
    if (modal) throw new Error(`AlmostCAD has the "${modal.querySelector('.mh-title')?.textContent || 'dialog'}" window open: close it, then send again`);
    if (app.mode === 'sketch') throw new Error(`${app.sketch?.feature?.name || 'A sketch'} is open for editing in AlmostCAD: finish the sketch (Finish Sketch), then send again`);
    if (app.command?.dlg) throw new Error(`The ${app.command.def?.label || 'current'} command is open in AlmostCAD: finish or cancel it, then send again`);
    if (app.command) await app.cancelCommand();
  }

  /**
   * A takeoff AlmostTakeoff sent in the web version (no file in between: the web hub hands it over, src/web/webhub.js)
   * with the drawing set it was read from: opened like Open Takeoff…, its sheet put under it at its page.
   * -> { name, items, sheet }
   */
  async openTakeoffSent({ name = '', json, set = null, opts = {} } = {}) {
    const later = this.afterRecoveryOffer(() => this.openTakeoffSent({ name, json, set, opts }), name || 'The takeoff');
    if (later) return later;
    await this.readyForSent();
    const obj = typeof json === 'string' ? JSON.parse(json) : json;
    const open = async () => {
      const group = opts?.shopDrawing ? beginGroup(this.app.doc.history) : null;
      const job = await this.openTakeoff(obj, { name: `${name || 'Takeoff'}.takeoff.json`, path: '' });
      // (a plan view nothing was read from - drawn as a picture - comes with its sheet alone: drawn over by hand)
      if (this.total) toast(`${job.name}: ${this.total} items to read (from AlmostTakeoff)`, 'ok', 3000);
      else toast(`${job.name}: nothing read from its plan to build - take it off over the sheet (DUCT tab)`, 'info', 6000);
      if (set?.bytes && job.sheet && !this.data?.sheet) {
        try {
          const pages = await sheetPages(set.bytes);
          const page = pages.length === 1 ? 1 : job.sheet.page && job.sheet.page <= pages.length ? job.sheet.page : null;
          if (page) await this.openSheet(set.bytes, { file: set.name || job.sheet.file || '', path: '', page, pages, withOpen: true });
        } catch (e) {
          toast(`The drawing set could not be put under the takeoff: ${e.message}`, 'error', 6000);
        }
      }
      const shop = opts?.shopDrawing ? await this.autoShopDrawing(group) : null;
      return { name: job.name, items: this.total, sheet: this.sheetNote || null, ...(shop ? { shopDrawing: shop } : {}) };
    };
    return this.openSent(name || 'The takeoff', open, opts || {});
  }

  /**
   * Open Takeoff… from the ribbon: a .json from AlmostTakeoff or a design takeoff, or a building model (round 9: an IFC
   * file, or a .rvt file through its reader) whose duct is put together into a takeoff, one level at a time.
   */
  async openTakeoffFile() {
    const f = await host.importFile({ filters: [{ name: 'Takeoff or building model (*.json, *.ifc, *.rvt)', extensions: ['json', 'ifc', 'rvt'] }, { name: 'Takeoff (*.json)', extensions: ['json'] }, ...MODEL_FILTERS.slice(1), { name: 'All files', extensions: ['*'] }], binary: true });
    if (!f) return;
    if (isModelFile(f.name)) { await this.openModelFile(f); return; }
    let obj;
    const text = f.text ?? (f.bytes ? new TextDecoder('utf-8').decode(f.bytes).replace(/^\uFEFF/, '') : '');
    try { obj = JSON.parse(text); } catch { toast(`${f.name} is not a takeoff file (it is not JSON)`, 'error'); return; }
    try {
      if (!(await this.makeRoomFor(takeoffName(f.name) || 'the takeoff'))) return;
      const job = await this.openTakeoff(obj, { name: f.name || '', path: f.path || '' });
      toast(`${job.name}: ${this.total} items to read`, 'ok', 2500);
      const named = job.sheet?.name || job.sheet?.file;
      if (!this.data?.sheet && named) toast(`Open its sheet (${named}${job.sheet.page ? `, page ${job.sheet.page}` : ''}) to see the takeoff over it: SHEETS > Open Sheet`, 'info', 6000);
    } catch (e) {
      toast(e.message, 'error', 5000);
    }
  }

  /** A building model (.ifc / .rvt) as a takeoff: its duct put together, the level asked when it has several. */
  async openModelFile(f) {
    const busy = toast(`Reading ${f.name}…`, 'info', 60000);
    let read;
    try {
      read = await readModelFile(f, { rvtRead: (bytes) => rvtRead(bytes), onPhase: (t) => { if (busy) busy.textContent = t; } });
    } catch (e) { busy?.remove(); toast(e.message || String(e), 'error', 6000); return; }
    busy?.remove();
    let lv = read.storeys[0];
    if (read.storeys.length > 1) {
      const key = await ask('WHICH LEVEL', `${f.name} has duct on ${read.storeys.length} levels. Which one do you take off?`, [
        ...read.storeys.slice(0, 6).map((s, i) => ({ key: String(i), label: `${s.name} (${s.ducts} duct pieces)`, primary: i === 0 })), { key: 'cancel', label: 'Cancel' }]);
      if (key === 'cancel') return;
      lv = read.storeys[Number(key)];
    }
    const design = modelTakeoff(read, lv.id);
    try {
      if (!(await this.makeRoomFor(design.job))) return;
      const job = await this.openTakeoff(design, { name: `${design.job}.takeoff.json`, path: '' });
      // (0.101.0) the ducts the .rvt reader wrote as boxes: how many at their own size, how many from their box only
      const rv = design.ifc?.revit;
      toast(`${job.name}: ${design.runs.length} duct lines, ${design.terminals.length} air devices, ${design.vavs.length} boxes read from the ${read.from === 'rvt' ? 'Revit file' : 'IFC model'}${rv ? `; ${rvtLine(rv)}` : ''}`, rv?.box ? 'warn' : 'ok', rv ? 7000 : 4000);
    } catch (e) {
      toast(e.message, 'error', 5000);
    }
  }

  /** Open Sheet… from the ribbon: the PDF the takeoff was read from (one page of it is kept with the design). */
  async openSheetFile() {
    const got = await pickSheetFile({
      fmt: this.fmt.short,
      dialog: (set, f) => {
        const want = this.job?.sheet;
        const n = set.pages.length;
        // the takeoff's own page of its set is picked from the start (a set the takeoff does not name: nothing is)
        const ours = takeoffPage(want, f.name, n);
        return { page: n === 1 ? 1 : ours, sheetName: ours ? want.name : '', ptPerFt: calOf(want)?.ptPerFt || null };
      },
    });
    if (!got) return;
    await this.openSheet(got.file.bytes, { file: got.file.name, path: got.file.path || '', page: got.choice.page, ptPerFt: got.choice.ptPerFt, pages: got.pages });
  }

  /**
   * Put a sheet under the takeoff: bytes (the PDF), page (1-based), the scale (ptPerFt; else the takeoff's), where
   * the plan origin sits on the page (originPt; else the takeoff's, else the page centred under the takeoff).
   */
  async openSheet(bytes, { file = 'Sheet.pdf', path = '', page = 1, ptPerFt = null, originPt = null, rotationDeg = null, pages = null, withOpen = false } = {}) {
    if (this.app.workspace !== 'takeoff') await this.app.setWorkspace('takeoff');
    const kept = await sheetPage(this.app.doc, bytes, page, pages);
    ({ pages, page } = kept);
    const { pg, asset } = kept;
    // the takeoff's own placement when this is its page (or its page saved as a PDF of its own)
    const jp = this.job?.sheet?.page || 1;   // a takeoff that does not say: its page 1
    const fromJob = this.job?.sheet && (jp === page || (pages.length === 1 && jp > 1)) ? calOf(this.job.sheet) : null;
    const ppf = ptPerFt > 0 ? ptPerFt : fromJob?.ptPerFt || 9;
    let origin = Array.isArray(originPt) ? originPt : fromJob && this.job.sheet.originPt ? fromJob.originPt : null;
    if (!origin) {
      // no placement known: the page's middle under the takeoff's middle (Line Up the Sheet puts it right)
      const ext = this.tm ? modelExtent(this.tm.model(this.order)) : null;
      const mid = ext ? [(ext.min[0] + ext.max[0]) / 2, (ext.min[1] + ext.max[1]) / 2] : [0, 0];
      origin = [pg.x0 + pg.w / 2 - (mid[0] / 12) * ppf, pg.y0 + pg.h / 2 - (mid[1] / 12) * ppf];
    }
    const name = this.job?.sheet?.name && fromJob ? this.job.sheet.name : (file || 'Sheet').replace(/\.pdf$/i, '') + (pages.length > 1 ? ` p${page}` : '');
    // (the sheet a takeoff came with goes into its Open step: withOpen)
    (withOpen ? this.editOrFold.bind(this) : this.edit.bind(this))('Open sheet', (t) => {
      // srcCount / path: a page of a drawing set (another page of it can be read again, in the desktop app)
      t.sheet = { asset, name, file, srcPage: page, srcCount: pages.length, ...(isAbsPath(path) ? { path } : {}), originPt: origin, ptPerFt: ppf, rotationDeg: rotationDeg ?? (fromJob?.rotationDeg || 0), pageBox: [pg.x0, pg.y0, pg.x0 + pg.w, pg.y0 + pg.h], ...(fromJob && this.job.sheet.viewPt ? { viewBox: this.job.sheet.viewPt.slice() } : {}) };
    });
    await this.loadSheet({ force: true });
    if (!this.job) this.fitAll();
    return this.data.sheet;
  }

  /** True when the sheet on screen is the document's sheet, at its placement (a new one is drawn behind the old). */
  get sheetDrawn() { return this.sheetUnder.drawn; }

  /**
   * The sheet's lines in plan inches, indexed for drawing duct over the sheet (sheet/snap.js, round 7): read the first
   * time they are asked for (a few seconds on a big sheet: null until then), again when the sheet or its placement
   * changes.
   */
  sheetSnapIndex() { return this.sheetUnder.snapIndex(this.data?.sheet); }

  /** Draw the document's sheet (again when its placement changed or the takeoff grew past what was drawn). */
  async loadSheet({ force = false } = {}) {
    this.loadBackSheet({ force }).catch((e) => console.error(e));
    const r = await this.sheetUnder.load(this.data?.sheet, {
      box: this.extentBox(), force, shown: this.sheetShown !== false,
      onDrawn: () => {
        this.updateBox();
        this.panelState = null;
        this.syncPanel();
        if (this.active) this.app.browser.render();
      },
    });
    if (r === 'none') this.updateBox();
  }

  // ================================================================== the background sheet (0.64.0)
  /**
   * Draw the background sheet (the architect's ceiling plan a shop drawing can be drawn over: SHEETS > Open Background
   * Sheet) over the takeoff's sheet, seen through; again when its placement changed or the takeoff grew past it.
   */
  async loadBackSheet({ force = false } = {}) {
    await this.backUnder.load(this.data?.backSheet, {
      box: this.extentBox(), force, shown: this.backShown !== false,
      onDrawn: () => { this.updateBox(); if (this.active) this.app.browser.render(); },
    });
  }

  /**
   * Open Background Sheet…: another sheet under the takeoff - the architect's reflected ceiling plan of the same area,
   * most often - that a shop drawing's duct plan can be drawn over (DRAWING: Edit View > Background). It lies at first
   * where the takeoff's sheet lies when the two pages are one size and one scale (a set's sheets share their layout),
   * else its middle under the takeoff's; Line Up the Background Sheet puts two of its points where they belong.
   */
  async openBackSheetFile() {
    if (!this.data) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    const got = await pickSheetFile({
      fmt: this.fmt.short,
      dialog: (set) => ({
        page: set.pages.length === 1 ? 1 : null, ptPerFt: null, scaleAt: calOf(this.data.sheet)?.ptPerFt || 9,
        title: 'OPEN BACKGROUND SHEET',
        hint: 'The architect\'s ceiling plan of the same area (or any sheet) under the takeoff: a shop drawing\'s duct plan can be drawn over it. Pick its page and its scale. If it does not sit right, SHEETS > Line Up the Background Sheet puts two of its points where they belong.',
      }),
    });
    if (!got) return;
    const { file: f, choice, pages } = got;
    const { pg, asset } = await sheetPage(this.app.doc, f.bytes, choice.page, pages);
    const main = this.data.sheet, mc = calOf(main);
    const pb = main?.pageBox;
    const sameSize = pb && Math.abs(pb[2] - pb[0] - pg.w) < 2 && Math.abs(pb[3] - pb[1] - pg.h) < 2;
    const sameScale = mc && Math.abs(mc.ptPerFt - choice.ptPerFt) / mc.ptPerFt < 0.005;
    let originPt, rotationDeg = 0;
    if (sameSize && sameScale) {
      originPt = [mc.originPt[0] - pb[0] + pg.x0, mc.originPt[1] - pb[1] + pg.y0];
      rotationDeg = mc.rotationDeg || 0;
    } else {
      const ext = this.extentBox();
      const mid = ext ? [(ext.min[0] + ext.max[0]) / 2, (ext.min[1] + ext.max[1]) / 2] : [0, 0];
      originPt = [pg.x0 + pg.w / 2 - (mid[0] / 12) * choice.ptPerFt, pg.y0 + pg.h / 2 - (mid[1] / 12) * choice.ptPerFt];
    }
    const name = (f.name || 'Sheet').replace(/\.pdf$/i, '') + (pages.length > 1 ? ` p${choice.page}` : '');
    this.edit('Open background sheet', (t) => {
      t.backSheet = { asset, name, file: f.name, srcPage: choice.page, srcCount: pages.length, originPt, ptPerFt: choice.ptPerFt, rotationDeg, pageBox: [pg.x0, pg.y0, pg.x0 + pg.w, pg.y0 + pg.h] };
    });
    this.backShown = true;
    await this.loadBackSheet({ force: true });
    toast(sameSize && sameScale
      ? 'The background sheet lies where the takeoff\'s sheet does (the same paper and scale). If it does not sit right, SHEETS > Line Up the Background Sheet.'
      : 'The background sheet is under the takeoff, its middle under the takeoff\'s: SHEETS > Line Up the Background Sheet puts two of its points where they belong.', 'ok', 6000);
  }

  setBackShown(on) {
    this.backShown = !!on;
    this.backUnderlay.setShown(this.backShown);
    this.app.browser.render();
  }

  /** Take the background sheet out of the design (a shop drawing drawn over it goes back to the takeoff's sheet). */
  removeBackSheet() {
    if (!this.data?.backSheet) return;
    this.edit('Remove background sheet', (t) => { delete t.backSheet; });
    this.loadBackSheet({ force: true });
    toast('The background sheet is gone (Undo brings it back)', 'info', 3000);
  }

  /**
   * What the view fits, orbits about and clips to here: the whole takeoff (what is read and what is still to come) and
   * the sheet under it (the viewport reads it from the group's userData.box).
   */
  updateBox() {
    const b = new THREE.Box3();
    const e = this.extentBox();
    if (e) b.union(new THREE.Box3(new THREE.Vector3(...e.min), new THREE.Vector3(...e.max)));
    if (this.sheet.mesh) b.union(new THREE.Box3().setFromObject(this.sheet.mesh));
    // (0.94.0) the other trades' models shown
    const mb = this.models?.box();
    if (mb) b.union(mb);
    this.vp.groups.takeoff.userData.box = b.isEmpty() ? null : b;
    this.vp.markSceneDirty();
  }

  /** The whole takeoff's plan box (what is read and what is still to come), inches, or null. */
  extentBox() {
    if (!this.tm || !this.total) return null;
    if (!this.fullExtent) this.fullExtent = modelExtent(this.tm.model(this.order));
    return this.fullExtent;
  }

  /** Take the takeoff (and its sheet) out of the design. */
  async removeTakeoff({ asked = false } = {}) {
    if (!this.data) return;
    if (!asked) {
      const r = await ask('Remove takeoff', this.data.models?.length ? 'Take the takeoff, its sheet and the models loaded in out of this design? (Undo brings them back.)' : 'Take the takeoff and its sheet out of this design? (Undo brings them back.)', [{ key: 'ok', label: 'Remove Takeoff', primary: true }, { key: 'cancel', label: 'Cancel' }]);
      if (r !== 'ok') return;
    }
    this.player.pause();
    this.edit('Remove takeoff', () => { delete this.app.doc.data.takeoff; });
    this.fromDoc();
  }

  // ================================================================== the engine adding what it reads
  /**
   * The engine read something (a piece of a takeoff in either shape): it goes on the end of the reading order and is
   * built at once. -> { added: [item keys], problems: [the problems about them] }
   */
  addPart(obj) {
    const part = normalizePart(obj, { standards: this.std });
    const base = this.job ? JSON.parse(JSON.stringify(this.job)) : normalizePart({}, { standards: this.std });
    const merged = mergeJob(base, part);
    const { added } = merged;
    if (!added.length) return { added: [], problems: [] };
    // the heights worked out again with what was added (JDcad's own drops taken out first)
    tidyAuto(merged.job);
    openNet(merged.job);
    const job = solveHeights(merged.job, { standards: this.std }).job;
    this.player.pause();
    const total = orderKeys(job).length;
    // (what the engine read grows with it: the corrections are against everything it read)
    let readKey = this.data?.read || null;
    try {
      const was = this.engineRead() || normalizePart({}, { standards: this.std });
      const rm = mergeJob(was, part).job;
      tidyAuto(rm); openNet(rm);
      readKey = this.app.doc.putAsset(JSON.stringify(solveHeights(rm, { standards: this.std }).job));
    } catch { /* the corrections keep what they had */ }
    this.edit(added.length === 1 ? `Add ${added[0].split(':').slice(1).join(':')}` : `Add ${added.length} items`, (t) => { t.job = job; t.count = total; if (readKey) t.read = readKey; });
    this.fromDoc();
    this.now = added[added.length - 1];
    this.refreshStates();
    const set = new Set(added);
    return { added, problems: this.problems.filter((p) => p.items?.some((k) => set.has(k))) };
  }

  // ================================================================== the replay (the stand-in engine)
  loadPlayer(count) {
    const n = this.total;
    const { duration, marks } = replayTimes(n, SEC_PER_ITEM);
    this.loadingPlayer = true;
    this.player.load({
      duration, marks: marks.map((m) => ({ t: m.t, label: this.order[m.i] })), label: 'Takeoff', speeds: SPEEDS, speed: this.speed,
      apply: (t) => this.showCount(countAt(t, n)),
    });
    this.player.seek(count * SEC_PER_ITEM);
    this.loadingPlayer = false;
    this.renderBar();
    this.syncPanel();
  }

  onTime() {
    if (this.loadingPlayer || this.restoring) return;
    // a step, a scrub or a jump while it stands still: into the document once it settles
    if (!this.player.playing) { clearTimeout(this.commitTimer); this.commitTimer = setTimeout(() => this.commitCount(), 350); }
    this.bar.setRight?.(this.barRight());
  }

  onPlayState(playing) {
    if (!playing) {
      this.now = null;
      this.sheet.setReading(null);
      this.placeNowTag(null);
      this.runChecksNow();
      if (!this.restoring && !this.loadingPlayer) this.commitCount();
    }
    this.syncPanel();
    this.renderBar();
  }

  play() {
    if (!this.total) { toast(this.job ? 'Nothing in this takeoff to build' : 'Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return; }
    if (this.app.workspace !== 'takeoff') this.app.setWorkspace('takeoff');
    this.showPanel();
    this.player.setSpeed(this.speed);
    this.player.toggle();
  }
  // a step, Build All and Reset are each an Undo step of their own (a scrub of the bar settles into one); after a step
  // either way the item last read wears the "Reading" tag, after a jump nothing does
  step({ commit = true } = {}) {
    if (!this.total) return;
    this.showPanel();
    const was = this.shown;
    this.player.next();
    if (this.shown > was) this.markNow(this.order[this.shown - 1]);
    if (commit) this.commitCount();
  }
  stepBack() { if (this.total) { this.player.prev(); this.markNow(this.order[this.shown - 1] || null); this.commitCount(); } }
  buildAll() { if (this.total) { this.player.last(); this.markNow(null); this.commitCount(); } }
  startOver() { if (this.total) { this.player.first(); this.markNow(null); this.commitCount(); } }
  markNow(key) { this.now = key; this.refreshStates(); this.readingAt(key); this.syncPanel(); }
  setSpeed(k) { this.speed = k; this.player.setSpeed(k); }

  /** Show the first k items of the order (adding and taking away only what changed). */
  showCount(k, { force = false } = {}) {
    k = Math.max(0, Math.min(this.total, k));
    if (k === this.shown && !force) return;
    for (let i = this.shown; i < k; i++) this.addToScene(this.order[i]);
    for (let i = k; i < this.shown; i++) this.scene.removeItem(this.order[i]);
    this.shown = k;
    if (this.sel && !this.isBuilt(this.sel)) this.sel = null;
    this.now = this.player.playing ? this.order[k - 1] || null : null;
    this.readingAt(this.now);
    if (this.player.playing) {
      const t = performance.now();
      if (!this.lastCheck || t - this.lastCheck > CHECK_EVERY_MS) this.runChecksNow();
      else { clearTimeout(this.checkTimer); this.checkTimer = setTimeout(() => this.runChecksNow(), CHECK_EVERY_MS); }
    } else this.runChecksNow();
    if (k && !this.sheet.covers(this.extentBox())) this.loadSheet();
  }

  addToScene(key) {
    const kind = key.slice(0, key.indexOf(':'));
    const it = findItem(this.job, kind, key.slice(kind.length + 1));
    // (units are shown or put away together: the Units folder's eye)
    const sys = kind === 'run' || kind === 'terminal' ? it?.sys || 'SA' : kind === 'equipment' ? UNITS : 'SA';
    // (round 8) a line of its own system (a boiler's flue) is shown or put away with its own folder; one left out of the
    // takeoff is drawn faded
    const vis = kind === 'run' && it ? sysKeyOf(it) : sys;
    this.scene.setItem(key, this.tm.item(key), sys, { vis, out: kind === 'run' && !!it?.leftOut });
    if (this.systemsHidden.has(vis)) this.scene.setSystemShown(vis, false);
  }

  isBuilt(key) {
    // (0.91.0) a hanger: its duct line built
    if (typeof key === 'string' && key.startsWith('hanger:')) {
      const h = this.job?.hangers?.items?.find((x) => x.id === key.slice(7));
      return !!h && this.isBuilt(`run:${h.run}`);
    }
    const i = this.order.indexOf(key); return i >= 0 && i < this.shown;
  }

  /** The engine reading an item: its outline on the sheet and its tag. */
  readingAt(key) {
    if (!key || !this.active) { this.sheet.setReading(null); this.placeNowTag(null); return; }
    const box = this.scene.itemBox(key);
    this.sheet.setReading(box && !box.isEmpty() ? { min: [box.min.x, box.min.y], max: [box.max.x, box.max.y] } : null);
    this.placeNowTag(key, box);
  }

  /** The takeoff itself back on screen when a tool's preview is (what is sent, saved or listed is never a preview). */
  endPreview() { if (this.previewing) this.showJob(null); }

  // ================================================================== the checks
  runChecksNow() {
    clearTimeout(this.checkTimer);
    // (a placing tool's preview is not checked: the takeoff's own problems stay until it goes)
    if (this.previewing && this.previewing.checks === false) return;
    this.lastCheck = performance.now();
    this.modelsSig = this.models.checkSig();
    if (!this.job || !this.shown) { this.problems = []; this.status = new Map(); this.hangerList = []; this.scene.setHangers([]); this.afterChecks(); return; }
    const built = this.order.slice(0, this.shown);
    try {
      this.checked = this.tm.model(built);
      this.problems = runChecks(this.job, this.checked, { built: new Set(built), complete: this.shown === this.total, standards: this.std, kinds: this.kinds, fmt: this.fmt, linked: this.models.forChecks(), clash: this.models.clashSettings, cache: this.models.cache });
    } catch (e) {
      console.error(e);
      this.problems = [];
    }
    // (0.91.0) the hangers of what is built, worked out from their duct as it is now
    try { this.hangerList = (this.checked && builtHangers(this.job, this.checked, new Set(built), this.std)) || []; } catch (e) { console.error(e); this.hangerList = []; }
    this.scene.setHangers(this.hangerList, { look: this.mod?.hangerLook?.() });
    this.status = itemStatus(this.problems);
    this.spotStates();
    if (this.pickedProblem && !this.problems.some((p) => p.key === this.pickedProblem)) this.pickedProblem = null;
    this.afterChecks();
  }

  afterChecks() {
    this.refreshStates();
    if (this.active) this.bar.setRight(this.barRight());
    this.scene.setMarks(this.problems.filter((p) => p.sev !== 'info' && p.at).map((p) => ({ ...p, picked: p.key === this.pickedProblem })));
    this.placeTagsFor();
    this.syncPanel();
    if (this.active) this.browserSoon();
  }

  browserSoon() {
    if (this.browserTimer) return;
    this.browserTimer = setTimeout(() => { this.browserTimer = null; if (this.active) this.app.browser.render(); }, this.player.playing ? 400 : 0);
  }

  /**
   * Where each problem shows on the model: a problem at one piece (a crash, duct too low) tints that piece; any other
   * the whole item. -> this.whole: Map(item -> sev), this.spots: Map(item -> Map(piece number in the item -> sev))
   */
  spotStates() {
    const rank = { warn: 1, error: 2 };
    const worse = (a, b) => ((rank[b] || 0) > (rank[a] || 0) ? b : a);
    this.whole = new Map();
    this.spots = new Map();
    for (const p of this.problems) {
      if (p.sev === 'info') continue;
      (p.items || []).forEach((k, i) => {
        const idx = p.pieces ? p.pieces[i] : undefined;
        const obj = idx >= 0 ? this.checked?.pieces[idx] : null;
        const local = obj && obj.key === k ? this.tm.item(k).pieces.indexOf(obj) : -1;
        if (local < 0) { this.whole.set(k, worse(this.whole.get(k), p.sev)); return; }
        if (!this.spots.has(k)) this.spots.set(k, new Map());
        const m = this.spots.get(k);
        m.set(local, worse(m.get(local), p.sev));
      });
    }
  }

  /**
   * Each built item's look: picked or under the pointer (the whole item, or one fitting of it: MODIFY's picks), being
   * read now; else its problems (whole, or at a piece).
   */
  refreshStates() {
    for (let i = 0; i < this.shown; i++) {
      const k = this.order[i];
      const st = this.whole?.get(k);
      const look = this.mod.look(k);
      const s = look.whole || (k === this.now ? 'now' : null) || st || null;
      let spots = null;
      if (!(s === 'sel' || s === 'now' || s === 'hover')) {
        spots = new Map(this.spots?.get(k) || []);
        for (const [p, v] of look.spots) spots.set(p, v);
        if (!spots.size) spots = null;
      }
      this.scene.setState(k, s, spots);
    }
    // (0.91.0) the hangers picked and under the pointer
    this.scene.setHangerLook(this.mod?.hangerLook?.());
    // the connectors of what is picked or under the pointer follow (connectors.js)
    this.mod?.drawConnectors?.();
  }

  // ================================================================== picking, going to things
  /** Pick an item whole (the list, the browser, a problem); null lets go of what is picked. */
  select(key, { fly = false } = {}) {
    const ok = key && this.isBuilt(key);
    this.mod.setPicks(ok ? this.mod.levelPicks({ key, ref: null }, 1) : [], { fly });
  }
  /** Items picked as wholes (a duct line, a device, a box): in place of what is picked, or added to it. */
  pickKeys(keys, { add = false } = {}) {
    const list = keys.filter((k) => this.isBuilt(k)).flatMap((k) => this.mod.levelPicks({ key: k, ref: null }, 1));
    const kept = add ? this.mod.picks.filter((q) => !list.some((p) => p.key === q.key)) : [];
    this.mod.setPicks([...kept, ...list]);
  }
  /** A click on a browser row: Ctrl+click adds it to what is picked (or takes it out), Shift+click picks the rows from
   * the last one clicked to it, a plain click picks it alone. shown: the rows' keys in the order shown. */
  treePick(key, e, shown = []) {
    const was = this.treeAnchor;
    this.treeAnchor = key;
    if (e?.shiftKey && was && shown.includes(was) && shown.includes(key)) {
      const [a, b] = [shown.indexOf(was), shown.indexOf(key)].sort((x, y) => x - y);
      this.treeAnchor = was;
      this.pickKeys(shown.slice(a, b + 1), { add: !!(e.ctrlKey || e.metaKey) });
      return;
    }
    if (e?.ctrlKey || e?.metaKey) {
      if (this.mod.picks.some((p) => p.key === key)) { this.mod.setPicks(this.mod.picks.filter((p) => p.key !== key)); return; }
      this.pickKeys([key], { add: true });
      return;
    }
    this.select(key);
  }
  /** What is picked changed (MODIFY's picks): the list, the browser and the look follow. */
  afterPick({ fly = false } = {}) {
    if (this.sel) { this.showPanel(); this.revealInTree(this.sel); }
    this.refreshStates();
    if (fly && this.sel) this.focusItem(this.sel);
    this.syncPanel();
    if (this.active) {
      this.app.browser.render();
      if (this.sel) this.app.browser.el?.querySelector('.tree-row.selected')?.scrollIntoView({ block: 'nearest' });
    }
  }

  /** Open the browser's folders down to an item's row. */
  revealInTree(key) {
    const kind = key.slice(0, key.indexOf(':'));
    const it = findItem(this.job, kind, key.slice(kind.length + 1));
    const sys = kind === 'run' || kind === 'terminal' ? it?.sys || 'SA' : 'SA';
    const open = this.app.browser.open;
    open.tkRoot = true;
    open[`tkSys_${sys}`] = true;
    if (kind === 'vav') open[`tkVav_${sys}`] = true;
    if (kind === 'terminal') open[`tkTerm_${sys}`] = true;
  }

  focusItem(key) {
    const b = this.scene.itemBox(key);
    if (!b || b.isEmpty()) return;
    const s = b.getBoundingSphere(new THREE.Sphere());
    this.vp.nav.fitSphere(s.center, Math.max(36, s.radius * 1.6));
    this.vp.requestRender();
  }

  /** Go to a problem: its items picked, the view on the spot, its ring lit (null lets go of the one picked). */
  goToProblem(p) {
    // (0.94.0) a clash with another trade's model: the element it hits lit
    this.models.highlight(p?.link || null);
    if (!p) {
      this.pickedProblem = null;
      this.select(null);
      this.afterChecks();
      return;
    }
    this.showPanel();
    this.pickedProblem = p.key;
    const first = p.items?.find((k) => this.isBuilt(k)) || null;
    this.mod.picks = first ? this.mod.levelPicks({ key: first, ref: null }, 1) : [];
    this.sel = first;
    this.mod.renderProps();
    this.refreshStates();
    this.scene.setMarks(this.problems.filter((q) => q.sev !== 'info' && q.at).map((q) => ({ ...q, picked: q.key === this.pickedProblem })));
    if (p.at) this.vp.nav.fitSphere(new THREE.Vector3(...p.at), 15 * 12);
    else if (first) this.focusItem(first);
    this.placeTagsFor();
    this.syncPanel();
    if (this.active) this.app.browser.render();
    this.vp.requestRender();
  }

  /** The next problem after the one picked (errors and warnings first, in the list's order). */
  nextProblem(dir = 1) {
    const list = this.problems.filter((p) => p.sev !== 'info');
    const pool = list.length ? list : this.problems;
    if (!pool.length) { toast(this.shown ? this.nothingFoundText() : 'Nothing built yet', 'info', 1800); return null; }
    const i = pool.findIndex((p) => p.key === this.pickedProblem);
    const p = i < 0 ? pool[dir > 0 ? 0 : pool.length - 1] : pool[(i + dir + pool.length) % pool.length];
    this.filter = 'problems';
    this.goToProblem(p);
    return p;
  }

  /** What to say when the checks found nothing (all built, still reading, or every check turned off). */
  nothingFoundText() {
    return nothingFound({ complete: this.shown >= this.total, anyKind: kindsRun(this.job, this.kinds, { trades: this.models.anyShown(), rated: this.models.anyWalls() }).length > 0 });
  }

  fitAll() {
    this.vp.markSceneDirty();
    this.vp.updateSceneSphere();
    this.vp.fitAll();
  }

  /** The takeoff from above and a little in front (Home here). */
  overview() {
    this.vp.nav.setView(new THREE.Vector3(0.35, -0.9, 1.1), new THREE.Vector3(0, 0, 1), { instant: true, face: false });
    this.fitAll();
  }

  // ================================================================== the canvas (routed by the App)
  pointerDown(info) {
    if (info.button !== 0) return false;
    // (every press the takeoff takes keeps the pointer till it is let go: a connector's drag let go over PROPERTIES
    // never ended before - round 7, the end stayed on the pointer with the button up)
    const capture = () => { try { this.vp.dom.setPointerCapture(info.e.pointerId); } catch { /* */ } };
    // a drag of the Move handle
    if (this.mod.tool?.pointerDown?.(info)) { this.press = { x0: info.x, y0: info.y, manip: true }; capture(); return true; }
    // a press on a duct end's (a box's, an air device's) connector: its drag
    if (!this.lining && this.mod.connectorDown(info)) { this.press = { x0: info.x, y0: info.y, manip: true }; capture(); return true; }
    // a press on a piece: a drag moves it (drag.js), a click picks it
    const piece = !this.lining && this.mod.pieceDown(info);
    this.press = { x0: info.x, y0: info.y, piece };
    capture();
    return true;
  }
  pointerMove(info) {
    if (this.lining) { this.vp.dom.style.cursor = 'crosshair'; return true; }
    if (this.press && !this.mod.tool) {
      // pressed on a piece and moved: it is dragged from here on (its tool takes the moves and the let-go)
      if (this.press.piece && this.mod.pieceMove(info)) this.press.manip = true;
      return true;
    }
    // what is under the pointer (a fitting, or its whole line with Tab), or the tool running
    return this.mod.pointerMove(info);
  }
  pointerUp(info) {
    const pr = this.press;
    this.press = null;
    this.mod.pressed = null;
    try { this.vp.dom.releasePointerCapture(info.e.pointerId); } catch { /* */ }
    if (pr?.manip) { this.mod.tool?.up?.(info); return; }
    if (!pr || Math.hypot(info.x - pr.x0, info.y - pr.y0) > 5) return;
    if (this.lining) { this.linePick(info); return; }
    this.mod.click(info);
  }
  dblclick(info) {
    if (this.mod.tool) return true;
    const hit = this.mod.hitAt(info.x, info.y);
    // a double-click picks the whole line and goes to it
    if (hit) { this.mod.setPicks(this.mod.levelPicks(hit, 1), { fly: true }); return true; }
    return false;
  }
  rightClick(info) {
    if (this.mod.tool) return;
    const hit = this.mod.hitAt(info.x, info.y);
    if (hit && !this.mod.picks.some((p) => p.key === hit.key)) this.mod.setPicks(this.mod.levelPicks(hit));
  }
  pointerLeave() {
    this.mod.leave();
    this.vp.dom.style.cursor = '';
  }

  key(e) {
    const k = e.key;
    // Ctrl+C / Ctrl+V: the duct lines picked copied, pasted where the pointer is (MODIFY)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && this.job && !this.lining && (k === 'c' || k === 'C' || k === 'v' || k === 'V')) {
      if (k === 'c' || k === 'C') { if (!this.mod.tool) this.mod.copyPicked(); } else this.mod.startPaste();
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === 'Escape') {
      if (this.lining) { this.endLineUp('Line up cancelled'); return true; }
      if (this.mod.tool) { this.mod.endTool(); return true; }
      if (this.player.playing) { this.player.pause(); return true; }
      if (this.pickedProblem || this.sel || this.mod.picks.length) { this.pickedProblem = null; this.select(null); this.afterChecks(); return true; }
      return false;
    }
    // MODIFY's keys: Tab (the whole line), Delete, M (move), C (copy), and a tool's own (Enter, Backspace)
    if (this.mod.key(e)) return true;
    if (!this.total) return false;
    if (k === ' ') { this.play(); return true; }
    if (k === 'ArrowRight') { this.step(); return true; }
    if (k === 'ArrowLeft') { this.stepBack(); return true; }
    if (k === 'Home') { this.startOver(); return true; }
    if (k === 'End') { this.buildAll(); return true; }
    return false;
  }

  // ================================================================== Line Up the Sheet
  /** Two points on the sheet and where each belongs on the takeoff: the sheet moves, turns and scales onto them. */
  startLineUp(which = 'sheet') {
    if (which === 'back' && !this.data?.backSheet) { toast('Open a background sheet first (SHEETS > Open Background Sheet)', 'info'); return; }
    if (which !== 'back' && !this.data?.sheet) { toast('Open a sheet first (SHEETS > Open Sheet)', 'info'); return; }
    this.player.pause();
    if (which === 'back' && this.backShown === false) this.setBackShown(true);
    this.lining = new LineUpPicker(which);
    this.lineHint();
  }
  lineHint() { this.app.updateHint(this.lining.hint()); }
  async linePick(info) {
    // on the takeoff: the duct under the pointer (its plan spot), else the sheet's plane
    let p = null;
    if (this.lining.onPlan) {
      const hit = this.vp.raycastPoint(info.x, info.y);
      if (hit && this.scene.pick(info.x, info.y)) p = [hit.x, hit.y];
    }
    if (!p) p = this.sheet.planAt(info.x, info.y);
    if (!p) return;
    if (!this.lining.add(p)) { this.lineHint(); return; }
    const back = this.lining.which === 'back';
    const was = calOf(back ? this.data.backSheet : this.data.sheet);
    const cal = this.lining.cal(was);
    if (!cal) { this.endLineUp('The two points are on one spot: pick two points apart'); return; }
    this.endLineUp(null);
    // a scale far from the sheet's, or a big turn, is most often a mis-click: asked before it is done
    // (the background sheet: the architect's scale is its own, so only a big turn is asked about)
    if (!await confirmLineUp(was, cal, { back })) return;
    if (back) {
      this.edit('Line up the background sheet', (t) => { Object.assign(t.backSheet, cal); });
      this.loadBackSheet({ force: true });
    } else {
      this.edit('Line up the sheet', (t) => { Object.assign(t.sheet, cal); });
      this.loadSheet({ force: true });
    }
    lineUpToast(cal, { back });
  }
  endLineUp(msg) {
    this.lining = null;
    this.app.updateHint('');
    this.vp.dom.style.cursor = '';
    if (msg) toast(msg, 'info', 2500);
  }

  setSheetShown(on) {
    this.sheetShown = !!on;
    this.sheet.setShown(this.sheetShown);
    this.app.browser.render();
  }
  setTags(on) {
    this.showTags = !!on;
    this.placeTagsFor();
  }
  setSystemShown(sys, shown) {
    if (shown) this.systemsHidden.delete(sys); else this.systemsHidden.add(sys);
    this.scene.setSystemShown(sys, shown);
    this.app.browser.render();
  }

  // ================================================================== tags in the 3D view
  clearTags() { for (const t of this.tags) t.remove(); this.tags = []; }

  /** A tag on each problem (errors and warnings; with Problem Tags off, the picked one alone), the picked one first. */
  placeTagsFor() {
    this.clearTags();
    if (!this.active) return;
    const rank = (p) => (p.key === this.pickedProblem ? 0 : p.sev === 'error' ? 1 : 2);
    const list = this.problems.filter((p) => p.sev !== 'info' && p.at && (this.showTags || p.key === this.pickedProblem)).sort((a, b) => rank(a) - rank(b));
    for (const p of list) {
      const picked = p.key === this.pickedProblem;
      const el = h('div', { class: `shop-lbl tk-tag lifted ${p.sev}${picked ? ' picked' : ''}` }, h('div', { class: 'sl-name' }, p.text), p.sub ? h('div', { class: 'sl-sub' }, p.sub) : null);
      // the tag above its ring with a short leader down to it: what the problem is about stays in sight (round 7)
      const tag = this.vp.addLabel(el, new THREE.Vector3(p.at[0], p.at[1], p.at[2]), { lift: (p.r || 20) + 1 });
      tag.rank = rank(p);
      this.tags.push(tag);
    }
  }

  /** Tags that would lie on each other: the first kept (the item read now, the picked problem, errors), the rest hide. */
  declutter() {
    if (!this.active || (!this.tags.length && !this.nowTag)) return;
    const kept = [];
    const over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    for (const t of [this.nowTag, ...this.tags]) {
      const el = t?.rec?.el;
      if (!el || el.style.display === 'none') continue;
      el.classList.remove('covered');
      const r = el.getBoundingClientRect();
      if (kept.some((k) => over(k, r))) el.classList.add('covered');
      else kept.push(r);
    }
  }
  placeNowTag(key, box) {
    this.nowTag?.remove();
    this.nowTag = null;
    if (!key || !this.active) return;
    const info = itemInfo(this.job, key, { fmt: this.fmt });
    const el = h('div', { class: 'shop-lbl tk-tag now' }, h('div', { class: 'sl-name' }, this.data?.sheet ? `Reading "${info.title}" on the sheet` : `Reading "${info.title}"`), h('div', { class: 'sl-sub' }, info.sub));
    const top = box && !box.isEmpty() ? new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.max.z + 18) : new THREE.Vector3();
    this.nowTag = this.vp.addLabel(el, top);
  }
  // ================================================================== activation
  async activate() {
    const app = this.app, vp = this.vp;
    this.active = true;
    app.ui.main.closest('#app')?.classList.add('takeoff-mode');
    // the design steps aside: its bodies, sketches, construction and marks are put away whole
    this.saved = { groups: {}, grid: vp.showGrid, view: this.viewState(), home: vp.nav.home };
    for (const g of ['bodies', 'construct', 'sketch', 'trails', 'overlay', 'highlight', 'preview', 'gizmo']) {
      this.saved.groups[g] = vp.groups[g].visible;
      vp.groups[g].visible = false;
    }
    vp.showGrid = false;
    vp.groups.takeoff.visible = true;
    vp.nav.home = this.home || null;
    if (!this.data && !this.jobSig) this.fromDoc();
    // JDuctCAM's own fitting list when it is running (the Type lists show its newest fittings); quietly, no start
    // (the desktop asks through its shell; a browser page keeps the copy rather than knock on a port that is not there)
    if (host.isDesktop) refreshFittings(app).then((took) => { if (took && this.active) this.mod?.renderProps(); }).catch(() => {});
    this.panelClosed = false;
    this.panelState = null;
    this.unitsChanged();
    if (this.view) app.restoreView(this.view);
    else this.overview();
    this.renderBar();
    this.syncPanel();
    this.afterChecks();
    this.mod.renderProps();
    app.browser.render();
    vp.markSceneDirty();
  }

  async deactivate() {
    const app = this.app, vp = this.vp;
    this.player.pause();
    if (this.lining) this.endLineUp(null);
    this.mod.endTool();
    this.mod.leave();
    this.mod.props.hide();
    this.view = this.viewState();
    this.home = vp.nav.home;
    this.active = false;
    this.clearTags();
    this.placeNowTag(null);
    this.sheet.setReading(null);
    this.panel.hide();
    vp.groups.takeoff.visible = false;
    for (const [g, v] of Object.entries(this.saved?.groups || {})) vp.groups[g].visible = v;
    vp.showGrid = this.saved?.grid ?? true;
    vp.nav.home = this.saved?.home ?? null;
    if (this.saved?.view) app.restoreView(this.saved.view);
    this.bar.clear();
    app.ui.main.closest('#app')?.classList.remove('takeoff-mode');
    app.browser.render();
    vp.markSceneDirty();
  }

  viewState() {
    const nav = this.vp.nav;
    return { q: nav.quaternion().toArray(), target: nav.target.toArray(), dist: nav.dist, ortho: nav.orthoNow };
  }

  // ================================================================== the bar
  barRight() {
    if (!this.total) return this.job ? 'Nothing in this takeoff to build' : 'No takeoff open — SHEETS > Open Takeoff';
    const t = tally(this.problems);
    return `${this.shown} of ${this.total} items${t.error || t.warn ? ` · ${t.error} problem${t.error === 1 ? '' : 's'} · ${t.warn} to check` : ''}`;
  }
  renderBar() {
    if (!this.active) return;
    this.bar.showScrubber({ name: 'Takeoff', right: this.barRight() });
  }

  // ================================================================== the TAKEOFF panel
  syncPanel() {
    if (!this.active) return;
    if (this.panelClosed) { this.panel.hide(); return; }
    // the list's rows follow the count without building the panel again while it plays; anything else the panel
    // shows (the findings, how much is built: none / some / all, the checks that run, the sheet) builds it again
    const key = this.panelKey(), was = this.panelState;
    if (this.panel.shown && was && Object.keys(key).every((k) => was[k] === key[k])) {
      this.updatePanelLive();
      return;
    }
    this.renderPanel();
  }

  panelKey() {
    const s = this.data?.sheet;
    return {
      n: this.total, filter: this.filter, job: this.jobSig, sel: this.sel, pp: this.pickedProblem, probSig: this.probSig(),
      stage: !this.shown ? 0 : this.shown < this.total ? 1 : 2, kinds: [...this.kinds].join(), sheet: s ? `${s.name}|${s.ptPerFt}` : '', fmt: this.lastFmt,
    };
  }

  /** Show the panel (when it is not) as the user left it: folded stays folded. */
  showKeepFold() {
    const p = this.panel;
    if (p.shown) return;
    const folded = p.el.classList.contains('collapsed');
    p.show();
    p.el.classList.toggle('collapsed', folded);
  }

  probSig() { return this.problems.map((p) => p.key + p.sev).join('|'); }

  /** (0.104.0) A problem's fix (Add Fire Damper on a Rated walls row): the damper in its line at the wall, one undo step; a refusal says why. */
  fixProblem(pp) {
    const f = pp?.fix;
    if (!f?.do) { toast(f?.refuse || 'This row has no fix', 'info', 3500); return null; }
    const trial = JSON.parse(JSON.stringify(this.job));
    const pre = addDamperAt(trial, f);
    if (!pre.ok) { toast(pre.why, 'error', 3500); return null; }
    const word = DAMPER_WORDS[f.type] || 'damper';
    return this.mod.apply(`Add ${word} in ${f.run}`, (j) => addDamperAt(j, f));
  }

  renderPanel() {
    const p = this.panel;
    this.panelState = this.panelKey();
    if (!this.job) {
      this.ui = null;
      p.setTitle('TAKEOFF');
      fill(p.body,
        hint('Open a takeoff to see it built in 3D over its sheet, item by item, and checked as it goes.'),
        section(null, h('div', { class: 'btn-row' },
          button('Open Takeoff…', 'tk-open', () => this.openTakeoffFile(), false, 'A takeoff from AlmostTakeoff (.json), or a building model: IFC (.ifc) or Revit (.rvt)', { primary: true }),
          button('Open Sheet…', 'tk-sheet', () => this.openSheetFile(), false, 'The plan the takeoff was read from (PDF)'))));
      this.showKeepFold();
      return;
    }
    const s = this.data?.sheet;
    const fmt = this.fmt;
    const u = this.ui = {};
    u.status = h('span', { class: 'bs-where' });
    u.playBtn = button('Play', 'tl-play', () => this.play(), false, 'Play the takeoff: read it item by item and build each one (Space)', { primary: true });
    u.speed = speedSeg(SPEEDS, this.speed, (k) => this.setSpeed(k));
    u.built = h('span');
    u.probs = h('span');
    // the list: everything taken off, or what the checks found (and, once all is built, the checks that passed)
    const segBtn = (key, label, tip) => {
      const b = h('button', { class: this.filter === key ? 'on' : '', onclick: () => { this.filter = key; this.renderPanel(); } }, label);
      tooltip(b, { title: tip });
      return b;
    };
    const seg = h('div', { class: 'seg tk-filter' },
      segBtn('all', 'All', 'Everything taken off, in the order it is read'),
      segBtn('problems', 'Problems', 'What the checks found (and the checks that passed, once everything is built)'));
    // under the list: the words for what is picked (the problem's detail; the item's sizes and what is wrong with it)
    const why = hint('');
    let list, title;
    if (this.filter === 'problems') {
      title = 'CHECKS';
      const complete = this.shown >= this.total;
      const rows = this.shown ? checkList(this.problems, { job: this.job, kinds: this.kinds, complete, trades: this.models.anyShown(), rated: this.models.anyWalls() }) : [];
      list = rows.length ? checkRows(rows, { onPick: (c) => this.goToProblem(c ? this.problems.find((q) => q.key === c.key) : null), selected: this.pickedProblem }).el
        : hint(this.shown ? this.nothingFoundText() : 'Nothing built yet.');
      const pp = this.problems.find((q) => q.key === this.pickedProblem);
      if (pp) why.textContent = pp.sub || pp.text;
      // (0.94.0) a clash with another trade's model: fine as it is (accepted: a note), or checked again
      if (pp?.link) {
        const on = !!pp.link.accepted;
        why.append(h('div', null, button(on ? 'Not Accepted' : 'Accept', on ? 'undo' : 'check', () => this.models.accept(pp.link.key, !on), false, on ? 'Check it again: it goes back among the clashes' : 'It is fine as it is: from now on a note in CHECKS, and the check remembers it with the design')));
      }
      // (0.104.0) a duct through a rated wall with no damper: the damper put in where it goes through, or why it cannot be
      if (pp?.fix) {
        const f = pp.fix;
        const word = DAMPER_WORDS[f.type] ? DAMPER_WORDS[f.type] : 'damper';
        const label = f.type === 'smoke_damper' ? 'Add Smoke Damper' : f.type === 'fire_smoke_damper' ? 'Add Combination Fire / Smoke Damper' : 'Add Fire Damper';
        why.append(h('div', null, f.do ? button(label, 'duct-damper', () => this.fixProblem(pp), false, `Put a ${word} in ${f.run} where it goes through the wall (one undo step; its length is Standards > Accessories)`) : h('span', { class: 'sl-hint' }, f.refuse)));
      }
    } else {
      title = 'TAKEN OFF AND BUILT';
      const rows = stepRows(this.order.map((k) => {
        const info = itemInfo(this.job, k, { fmt });
        return { label: info.title, badge: badgeOf(this.job, k), icon: iconOf(this.job, k), title: info.sub ? `${info.word} · ${info.sub}` : info.word, status: this.status.get(k) };
      }), {
        // a built item is picked; one not built yet is read up to (the takeoff builds to it)
        onPick: (i) => { if (i >= this.shown) this.player.goMark(i); this.select(this.order[i]); },
      });
      u.rows = rows;
      list = rows.el;
      if (this.sel) {
        const info = itemInfo(this.job, this.sel, { fmt });
        why.textContent = '';
        why.append(h('div', null, `${info.title} · ${info.word}${info.sub ? ` · ${info.sub}` : ''}`),
          ...this.problems.filter((q) => q.items?.includes(this.sel) && q.sev !== 'info').map((q) => h('div', null, `${q.sev === 'error' ? 'Error' : 'Warning'}: ${q.text}`)));
      }
    }
    if (!why.textContent) why.style.display = 'none';
    const listSec = section(title, list, why);
    listSec.classList.add('tk-list');
    u.goBtn = button('Go to Problem', 'tk-next', () => this.nextProblem(1), !this.problems.length, 'The next problem the checks found: the view goes there');
    p.setTitle(this.player.playing ? 'TAKEOFF · READING' : 'TAKEOFF');
    // the design's rows: the sheet being read and its scale, then what is built and what the checks found
    const jobTip = [this.job.name, this.job.number, this.data?.file].filter(Boolean).join(' · ');
    fill(p.body,
      infoRows([
        ['Reading', s ? s.name : this.job.sheet?.name ? `${this.job.sheet.name} (not open) — SHEETS > Open Sheet` : 'No sheet — SHEETS > Open Sheet', jobTip],
        s ? ['Scale', scaleWords(s.ptPerFt)] : null,
      ]),
      h('div', { class: 'tk-counts' }, u.built, u.probs),
      h('div', { class: 'tk-filter-row' }, seg),
      listSec,
      this.readingNotes(),
      legend(),
      runSection(
        h('div', { class: 'btn-row' }, u.playBtn,
          button('Step', 'tl-next', () => this.step(), false, 'To the next item (→; ← goes back one)'),
          u.goBtn,
          u.speed.el),
        u.status));
    this.showKeepFold();
    this.updatePanelLive();
    // the picked row in sight in the list
    listSec.querySelector('.tree-row.selected, .sp-check.sel')?.scrollIntoView({ block: 'nearest' });
  }

  /**
   * FROM THE READING (round 7): what the engine said about the sheet as it read it - what it left out and why (units'
   * outlines, pipes, existing air devices on a renovation), the guesses it made - folded, as SCOPE is. Null with none.
   */
  readingNotes() {
    const notes = readingNotesOf(this.job);
    if (!notes.length) return null;
    const sec = section('FROM THE READING', ...notes.map((t) => hint(t)));
    return this.mod ? this.mod.fold(sec, 'readNotesOpen', 'What AlmostTakeoff said as it read the sheet: what it left out and why') : sec;
  }

  /** The parts of the panel that change as it plays: counts, the row being read, the Play button, the status. */
  updatePanelLive() {
    const u = this.ui;
    if (!u?.built) return;
    const t = tally(this.problems);
    u.built.textContent = `${this.shown} of ${this.total} items built`;
    u.probs.textContent = `${t.error} problem${t.error === 1 ? '' : 's'} · ${t.warn} to check${t.info ? ` · ${t.info} note${t.info === 1 ? '' : 's'}` : ''}`;
    const playing = this.player.playing;
    u.playBtn.replaceChildren(iconEl(playing ? 'tl-pause' : 'tl-play'), playing ? 'Pause' : 'Play');
    u.speed.set(this.speed);
    const now = playing ? this.order[Math.max(0, this.shown - 1)] : null;
    const where = playing && now ? `reading ${itemInfo(this.job, now).title}` : this.shown >= this.total ? 'done' : this.shown ? 'paused' : 'not started';
    u.status.textContent = !this.total ? '' : `${clock(this.player.t)} / ${clock(this.player.duration)} · ${where}`;
    this.panel.setTitle(playing ? 'TAKEOFF · READING' : 'TAKEOFF');
    if (u.rows) {
      // the picked item, else the one being read (while it plays, or the item a step just read)
      const cur = this.sel ? this.order.indexOf(this.sel) : this.now ? this.order.indexOf(this.now) : -1;
      u.rows.setCurrent(cur, this.shown - 1);
      if (playing && u.rows.rows[this.shown - 1]) u.rows.rows[this.shown - 1].scrollIntoView({ block: 'nearest' });
    }
  }

  // ================================================================== the browser tree
  renderBrowser(B) {
    B.open.tkRoot ??= true;
    B.open.tkSheets ??= true;
    B.open.tkProblems ??= true;
    const job = this.job;
    B.row({ key: 'tkRoot', label: job ? job.name : 'Takeoff', icon: 'takeoff', radio: true, onDbl: () => this.overview(), onMenu: (e) => showMenu(this.rootMenu(), { x: e.clientX, y: e.clientY }) });
    if (!B.open.tkRoot) return;
    const s = this.data?.sheet;
    const bs = this.data?.backSheet;
    const sheetMenu = (e) => showMenu([
      { label: 'Open Sheet…', icon: 'tk-sheet', action: () => this.openSheetFile() },
      { label: 'Line Up the Sheet', icon: 'tk-align', action: () => this.startLineUp(), disabled: !s },
      { sep: true },
      { label: 'Open Background Sheet…', icon: 'tk-backsheet', action: () => this.openBackSheetFile(), disabled: !this.data },
    ], { x: e.clientX, y: e.clientY });
    B.row({ depth: 1, key: 'tkSheets', label: 'Sheets', icon: 'folder', onMenu: sheetMenu });
    if (B.open.tkSheets) {
      if (s) B.row({ depth: 2, label: s.name, icon: 'dw-sheet', badge: scaleWords(s.ptPerFt), vis: this.sheetShown !== false, onVis: (v) => this.setSheetShown(v), onDbl: () => this.fitAll(), onMenu: (e) => showMenu([
        { label: 'Line Up the Sheet', icon: 'tk-align', action: () => this.startLineUp() },
        { label: this.sheetShown !== false ? 'Hide' : 'Show', icon: this.sheetShown !== false ? 'eye-off' : 'eye', action: () => this.setSheetShown(this.sheetShown === false) },
        { sep: true },
        { label: 'Open Sheet…', icon: 'tk-sheet', action: () => this.openSheetFile() },
      ], { x: e.clientX, y: e.clientY }) });
      else B.row({ depth: 2, label: 'No sheet', icon: 'dw-sheet', onMenu: sheetMenu });
      // (0.64.0) the background sheet a shop drawing can be drawn over
      if (bs) B.row({ depth: 2, label: bs.name, icon: 'tk-backsheet', badge: 'background', vis: this.backShown !== false, onVis: (v) => this.setBackShown(v), onDbl: () => this.fitAll(), onMenu: (e) => showMenu([
        { label: 'Line Up the Background Sheet', icon: 'tk-align', action: () => this.startLineUp('back') },
        { label: this.backShown !== false ? 'Hide' : 'Show', icon: this.backShown !== false ? 'eye-off' : 'eye', action: () => this.setBackShown(this.backShown === false) },
        { sep: true },
        { label: 'Open Background Sheet…', icon: 'tk-backsheet', action: () => this.openBackSheetFile() },
        { label: 'Remove Background Sheet', icon: 'delete', action: () => this.removeBackSheet() },
      ], { x: e.clientX, y: e.clientY }) });
    }
    // (0.94.0) other trades' models loaded in: a row a model, its trades under it
    if (this.data) this.models.rows(B, 1);
    if (this.data && this.job) ratedRows(this, B, 1);
    if (!job) return;
    // (0.91.0) the hangers: shown or put away, laid out again from here
    if (job.hangers) {
      const n = this.hangerList.length, special = this.hangerList.filter((x) => x.special).length;
      B.row({ depth: 1, label: 'Hangers', icon: 'tk-hanger', badge: String(n), status: special ? 'warn' : undefined, vis: this.hangersShown, onVis: (v) => this.setHangersShown(v), onMenu: (e) => showMenu([
        { label: 'Lay Out Hangers', icon: 'tk-hanger', action: () => this.layoutHangersNow() },
        { label: this.hangersShown ? 'Hide' : 'Show', icon: this.hangersShown ? 'eye-off' : 'eye', action: () => this.setHangersShown(!this.hangersShown) },
        { sep: true },
        { label: 'Hanger Settings…', icon: 'gear', action: () => this.app.runCommand('takeoff.hangerSettings') },
      ], { x: e.clientX, y: e.clientY }) });
    }
    const built = this.order.slice(0, this.shown);
    const bySys = new Map();
    // (the units in a folder of their own: a fan coil is no supply duct - round 7)
    const unitList = [];
    for (const k of built) {
      const kind = k.slice(0, k.indexOf(':'));
      const it = findItem(job, kind, k.slice(kind.length + 1));
      if (kind === 'equipment') { unitList.push({ k, kind, it }); continue; }
      // (round 8: a line of its own system - a boiler's flue - in a folder of its own beside its air system's)
      const sys = kind === 'run' && it ? sysKeyOf(it) : kind === 'terminal' ? it?.sys || 'SA' : 'SA';
      if (!bySys.has(sys)) bySys.set(sys, []);
      bySys.get(sys).push({ k, kind, it });
    }
    const fmt = this.fmt;
    // the rows in the order shown: Shift+click picks from the last row clicked to this one (round 7: 29 existing
    // diffusers to take out of a takeoff, one Ctrl+click on the canvas at a time)
    const shownKeys = [];
    const picked = new Set(this.mod.picks.map((p) => p.key));
    const itemRow = (depth, { k }) => {
      const info = itemInfo(job, k, { fmt });
      const st = this.status.get(k);
      shownKeys.push(k);
      const r = B.row({
        depth, label: info.title, icon: iconOf(job, k), badge: badgeOf(job, k), status: st === 'error' || st === 'warn' ? st : undefined,
        onClick: (e) => this.treePick(k, e, shownKeys), onDbl: () => this.select(k, { fly: true }),
        onMenu: (e) => { if (!picked.has(k)) this.select(k); showMenu(this.itemMenu(k), { x: e.clientX, y: e.clientY }); },
      });
      r.title = `${info.word}${info.sub ? ` · ${info.sub}` : ''} (Ctrl+click adds it to what is picked, Shift+click a range)`;
      if (k === this.sel || picked.has(k)) r.classList.add('selected');
    };
    // a folder's menu: pick all in it (then Delete, Copy... act on them all); (round 8) its duct lines left out of the
    // takeoff or put back in it, all at once
    const folderMenu = (label, keys) => (e) => {
      const lines = keys.filter((k) => k.startsWith('run:')).map((k) => k.slice(4));
      const allOut = lines.length && lines.every((id) => findItem(job, 'run', id)?.leftOut);
      showMenu([
      { label: `Pick All ${keys.length}`, icon: 'select', action: () => this.pickKeys(keys) },
      { label: `Add All ${keys.length} to What Is Picked`, icon: 'select', action: () => this.pickKeys(keys, { add: true }) },
      // (worded like the menu's other items: "All 1" too)
      ...(lines.length ? [{ sep: true }, allOut
        ? { label: `Put All ${lines.length} Back in the Takeoff`, icon: 'check', action: () => this.mod.leaveOut(lines, false) }
        : { label: `Leave All ${lines.length} Out of the Takeoff`, icon: 'minus', action: () => this.mod.leaveOut(lines, true) }] : []),
      { sep: true },
      { label: `Delete All ${keys.length}…`, icon: 'delete', action: async () => {
        if ((await ask('DELETE', `Delete all ${keys.length} in ${label}? (Undo brings them back.)`, [{ key: 'ok', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }])) !== 'ok') return;
        this.pickKeys(keys);
        this.mod.deletePicked();
      } },
    ], { x: e.clientX, y: e.clientY });
    };
    if (unitList.length) {
      B.open.tkUnits ??= true;
      // (round 7: shown or put away like a system - a rooftop unit over its risers hides the duct under it in the top view)
      B.row({ depth: 1, key: 'tkUnits', label: 'Units', icon: 'folder', badge: String(unitList.length), vis: !this.systemsHidden.has(UNITS), onVis: (v) => this.setSystemShown(UNITS, v), onMenu: folderMenu('Units', unitList.map((x) => x.k)) });
      if (B.open.tkUnits) for (const e of unitList) itemRow(2, e);
    }
    // (round 8) each air system's folder, then the folders of lines with a system of their own under it (Boiler flue (EA))
    const groups = Object.keys(SYSTEMS).flatMap((code) => [code, ...[...bySys.keys()].filter((g) => g.startsWith(`${code}|`)).sort()]);
    for (const sys of groups) {
      const list = bySys.get(sys);
      if (!list) continue;
      const code = sys.split('|')[0], own = sys.includes('|') ? sys.slice(code.length + 1) : null;
      const key = `tkSys_${sys}`;
      B.open[key] ??= true;
      const sysLabel = `${own || SYSTEMS[code].label} (${code})`;
      B.row({ depth: 1, key, label: sysLabel, icon: 'folder', badge: String(list.length), vis: !this.systemsHidden.has(sys), onVis: (v) => this.setSystemShown(sys, v), onMenu: folderMenu(sysLabel, list.map((x) => x.k)) });
      if (!B.open[key]) continue;
      for (const e of list.filter((x) => x.kind === 'run')) itemRow(2, e);
      for (const [kind, label, open] of [['vav', 'VAV boxes', 'tkVav'], ['terminal', sys === 'SA' ? 'Diffusers + flex' : `${SYSTEMS[code].label} grilles`, `tkTerm_${sys}`]]) {
        const sub = list.filter((x) => x.kind === kind);
        if (!sub.length) continue;
        const fk = kind === 'vav' ? `${open}_${sys}` : open;
        B.open[fk] ??= false;
        B.row({ depth: 2, key: fk, label, icon: 'folder', badge: String(sub.length), onMenu: folderMenu(label, sub.map((x) => x.k)) });
        if (B.open[fk]) for (const e of sub) itemRow(3, e);
      }
    }
    // what the checks found, in the counts' words: problems (errors), to check (warnings), notes
    for (const [sev, key, label, icon] of [['error', 'tkProblems', 'Problems', 'error'], ['warn', 'tkToCheck', 'To check', 'warning'], ['info', 'tkNotes', 'Notes', 'info']]) {
      const list = this.problems.filter((p) => p.sev === sev);
      if (!list.length && sev !== 'error') continue;
      B.open[key] ??= sev !== 'info';
      B.row({ depth: 1, key, label, icon: 'folder', badge: String(list.length) });
      if (!B.open[key]) continue;
      for (const p of list) {
        // (0.94.0) a clash with another trade's model: accepted from its right-click too
        const onMenu = p.link ? (e) => showMenu([
          { label: 'Go There', icon: 'fit', action: () => this.goToProblem(p) },
          { label: p.link.accepted ? 'Not Accepted' : 'Accept', icon: p.link.accepted ? 'undo' : 'check', action: () => this.models.accept(p.link.key, !p.link.accepted) },
          { sep: true },
          { label: 'Clash Check…', icon: 'interference', action: () => this.app.runCommand('takeoff.clashCheck') },
        ], { x: e.clientX, y: e.clientY }) : undefined;
        const r = B.row({ depth: 2, label: p.text, icon, onClick: () => this.goToProblem(p.key === this.pickedProblem ? null : p), onDbl: () => this.goToProblem(p), onMenu });
        r.classList.add('tk-prob', p.sev);
        r.title = p.sub || p.text;
        if (p.key === this.pickedProblem) r.classList.add('selected');
      }
    }
  }

  rootMenu() {
    return [
      { label: 'Open Takeoff…', icon: 'tk-open', action: () => this.openTakeoffFile() },
      { label: 'Open Sheet…', icon: 'tk-sheet', action: () => this.openSheetFile() },
      { label: 'Load Model…', icon: 'tk-model', action: () => this.app.runCommand('takeoff.loadModel'), disabled: !this.data },
      { sep: true },
      { label: this.player.playing ? 'Pause' : 'Play', icon: this.player.playing ? 'tk-pause' : 'tk-build', action: () => this.play(), disabled: !this.total },
      { label: 'Build All', icon: 'tk-all', action: () => this.buildAll(), disabled: !this.total },
      { label: 'Reset', icon: 'tk-restart', action: () => this.startOver(), disabled: !this.total },
      { sep: true },
      { label: 'Heights…', icon: 'duct-offset', action: () => this.mod.heightsDialog(), disabled: !this.job },
      { label: 'Clash Check…', icon: 'interference', action: () => this.app.runCommand('takeoff.clashCheck'), disabled: !this.job || !this.data?.models?.length },
      { sep: true },
      ...(isWeb() ? [] : [{ label: 'Send to AlmostCAM', icon: 'send-jductcam', action: () => this.sendJductcam(), disabled: !this.shown }]),
      { label: 'Send to Design', icon: 'send-design', action: () => this.app.runCommand('takeoff.design'), disabled: !this.shown },
      { label: 'Export Takeoff List…', icon: 'tk-csv', action: () => this.exportCsv(), disabled: !this.shown },
      { label: 'Export IFC…', icon: 'tk-ifc', action: () => this.app.runCommand('takeoff.ifc'), disabled: !this.shown },
      { label: 'Save Takeoff…', icon: 'save', action: () => this.saveTakeoffJson(), disabled: !this.job },
      { sep: true },
      { label: 'Remove Takeoff…', icon: 'delete', action: () => this.removeTakeoff(), disabled: !this.data },
    ];
  }
  itemMenu(k) {
    const i = this.order.indexOf(k);
    const built = this.isBuilt(k);
    return [
      { label: 'Go There', icon: 'fit', action: () => this.select(k, { fly: true }) },
      { label: 'Read Up to Here', icon: 'tl-play', action: () => this.player.goMark(i) },
      { sep: true },
      { label: 'Move', icon: 'move-translate', disabled: !built, action: () => { this.select(k); this.mod.startMove(false); } },
      { label: 'Copy', icon: 'copy', disabled: !built || !k.startsWith('run:'), action: () => { this.select(k); this.mod.startMove(true); } },
      // (round 8) a duct line left out of the takeoff (not this shop's work), or put back
      ...(k.startsWith('run:') ? [findItem(this.job, 'run', k.slice(4))?.leftOut
        ? { label: 'Put Back in the Takeoff', icon: 'check', disabled: !built, action: () => this.mod.leaveOut([k.slice(4)], false) }
        : { label: 'Leave Out of the Takeoff', icon: 'minus', disabled: !built, action: () => this.mod.leaveOut([k.slice(4)], true) }] : []),
      { label: 'Delete', icon: 'delete', disabled: !built, action: () => { this.select(k); this.mod.deletePicked(); } },
    ];
  }

  // ================================================================== the takeoff list
  csvText() {
    this.endPreview();
    const built = this.order.slice(0, this.shown);
    return takeoffCsv(this.job, this.tm.model(built), built, this.problems, { fmt: this.fmt, standards: this.std });
  }
  async exportCsv() {
    if (!this.shown) { toast('Nothing built yet', 'info'); return null; }
    const name = `${(this.job.name || 'Takeoff').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()} takeoff list.csv`;
    try {
      // leading BOM so Excel reads the CSV as UTF-8 (the ×, → and Ø in sizes)
      const path = await host.exportFile({ defaultName: name, data: `\uFEFF${this.csvText()}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }] });
      if (path) toast(`Takeoff list saved: ${path}`, 'ok');
      return path;
    } catch (e) {
      toast(`Export failed: ${e.message}`, 'error');
      return null;
    }
  }

  // ================================================================== sending the edited takeoff
  /** The takeoff's name for files and jobs. */
  fileStem() { return (this.job?.name || 'Takeoff').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim(); }

  /** What the engine read (job.js shape), kept when the takeoff opened; null for a takeoff opened before 0.31.1. */
  engineRead() {
    const t = this.app.doc.asset(this.data?.read);
    try { return t ? JSON.parse(t) : null; } catch { return null; }
  }

  /**
   * A takeoff opened before AlmostCAD kept what the engine read: the takeoff file the engine wrote, asked for and kept in
   * the design from then on (one undo step) - for Engine Corrections and (0.76.0) DRAWING's Changes from Contract.
   * -> the reading (job.js shape) or null
   */
  async keepEngineRead({ title = 'What AlmostTakeoff read', why = 'to compare the takeoff with' } = {}) {
    if (!this.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
    const go = await ask(title, `This takeoff was opened before AlmostCAD kept what the engine read. Open the takeoff file the engine wrote (.json) ${why}; it is kept in the design from then on (one undo step).`, [{ key: 'pick', label: 'Open File…', primary: true }, { key: 'cancel', label: 'Cancel' }]);
    if (go !== 'pick') return null;
    const f = await host.openFile({ filters: [{ name: 'Takeoff (*.json)', extensions: ['json'] }] });
    if (!f) return null;
    let read;
    try {
      const r0 = normalizeJob(JSON.parse(f.text), { standards: this.std });
      tidyAuto(r0); openNet(r0);
      read = solveHeights(r0, { standards: this.std }).job;
    } catch (e) { toast(`That is not a takeoff: ${e.message}`, 'error', 4000); return null; }
    // kept from now on
    const key = this.app.doc.putAsset(JSON.stringify(read));
    this.edit('Keep the engine\'s reading', (t) => { t.read = key; });
    return read;
  }

  /**
   * CHECK > Engine Corrections: what was corrected against what the engine read (corrections.js), saved as a file for
   * the engine's training. A takeoff opened before AlmostCAD kept the reading: the takeoff file the engine wrote is
   * asked for.
   */
  async exportCorrections() {
    this.endPreview();
    if (!this.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
    const read = this.engineRead() || await this.keepEngineRead({ title: 'Engine corrections', why: 'to compare your corrections with' });
    if (!read) return null;
    const rec = corrections(read, this.job);
    const info = await host.appInfo().catch(() => ({}));
    const records = correctionRecords(read, this.job, { set: this.data?.sheet?.file || this.data?.file || '', sheet: this.data?.sheet?.name || this.job.sheet?.name || '', view: this.job.name || '', engine: read.engine || '', app: `AlmostCAD ${info.version || ''}`.trim() });
    const out = {
      format: 'almostcad-engine-corrections', version: 2, app: `AlmostCAD ${info.version || ''}`.trim(), made: new Date().toISOString(),
      takeoff: this.data?.file || this.job.name || '', sheet: this.data?.sheet?.name || this.job.sheet?.name || '',
      summary: rec.summary, items: rec.items, records, read, corrected: this.job,
    };
    try {
      const path = await host.exportFile({ defaultName: `${this.fileStem()} engine corrections.json`, data: JSON.stringify(out, null, 1), filters: [{ name: 'Engine corrections (*.json)', extensions: ['json'] }] });
      if (path) toast(`Engine corrections saved: ${path} (${summaryText(rec.summary)})`, 'ok', 5000);
      return path;
    } catch (e) {
      toast(`Export failed: ${e.message}`, 'error');
      return null;
    }
  }

  /** Save Takeoff…: the takeoff with its edits as a .json (JD Takeoff's design shape, feet), to open again here. */
  async saveTakeoffJson() {
    this.endPreview();
    if (!this.job) { toast('Open a takeoff first (SHEETS > Open Takeoff)', 'info'); return null; }
    try {
      const read = this.engineRead();
      const path = await host.exportFile({ defaultName: `${this.fileStem()} takeoff.json`, data: JSON.stringify({ ...jobToDesign(this.job), ...(read ? { engine_read: read } : {}) }, null, 1), filters: [{ name: 'Takeoff (*.json)', extensions: ['json'] }] });
      if (path) toast(`Takeoff saved: ${path}`, 'ok');
      return path;
    } catch (e) {
      toast(`The takeoff was not saved: ${e.message}`, 'error');
      return null;
    }
  }

  /** The JDuctCAM job of what is built: its fittings as edited (offsets with their rise, deleted pieces gone). */
  jductcamDoc() {
    this.endPreview();
    const built = new Set(this.order.slice(0, this.shown));
    // (0.65.0) with the shop drawing's piece numbers: each numbered piece its own item, its number and its sheet's
    let numbers = null;
    try { numbers = camNumbers(this.app.doc.data, this.std || {}); } catch (e) { console.error(e); }
    return jductcamFromJob(this.job, { standards: this.std, built, jobNo: this.job.number || this.fileStem(), proj: this.job.name, sheetName: this.data?.sheet?.name || this.job.sheet?.name || '', from: `AlmostCAD TAKEOFF (${this.data?.file || this.job.name})`, numbers });
  }

  /** Send to JDuctCAM: the job opens in JDuctCAM's tab; not running, the job is saved as a file to import there. */
  async sendJductcam() {
    if (!this.shown) { toast('Nothing built yet: build the takeoff first (BUILD > Build All)', 'info'); return null; }
    const doc = this.jductcamDoc();
    if (!doc.items.length) { toast('Nothing to cut: no duct built', 'info'); return null; }
    const busy = toast('Sending to AlmostCAM…', 'info', 120000);
    let r = null;
    try { r = await host.jductcamSendJob({ name: this.fileStem(), doc }); } catch (e) { r = { ok: false, error: e.message }; }
    busy?.remove?.();
    if (r?.ok) {
      const look = (r.item_errors || 0) + (r.items_asked || 0);
      toast(`Sent to AlmostCAM as job "${r.name}": ${r.items_ok} of ${r.items_total} pieces read${look ? `, ${look} to look at there` : ''}${r.opened ? '' : ' (FILE > OPEN opens it)'}`, 'ok', 6000);
      return r;
    }
    // JDuctCAM not there: the job as a file for its FILE > IMPORT
    toast(`AlmostCAM did not take it (${r?.error || 'no answer'}): save the job to import it there`, 'warn', 5000);
    try {
      const path = await host.exportFile({ defaultName: `${this.fileStem()}.jductcam.json`, data: JSON.stringify(doc, null, 1), filters: [{ name: 'AlmostCAM job (*.json)', extensions: ['json'] }] });
      if (path) toast(`AlmostCAM job saved: ${path} (FILE > IMPORT in AlmostCAM)`, 'ok', 6000);
      return { ok: false, file: path, error: r?.error };
    } catch (e) {
      toast(`The job was not saved: ${e.message}`, 'error');
      return null;
    }
  }

  // ================================================================== the automation (the takeoff tool)
  report({ items = true } = {}) {
    const d = this.data;
    const t = tally(this.problems);
    const out = {
      takeoff: this.job ? { name: this.job.name, number: this.job.number || undefined, file: d?.file || undefined, items: this.total, read: this.shown, playing: !!this.player.playing, speed: this.speed } : null,
      sheet: d?.sheet ? { name: d.sheet.name, file: d.sheet.file, page: d.sheet.srcPage, pages: d.sheet.srcCount || 1, scale: scaleWords(d.sheet.ptPerFt), pt_per_ft: +(+d.sheet.ptPerFt).toFixed(4), origin_pt: d.sheet.originPt.map((v) => +(+v).toFixed(2)), rotation_deg: +(+(d.sheet.rotationDeg || 0)).toFixed(3) } : null,
      problems: { errors: t.error, warnings: t.warn, notes: t.info, by_kind: t.byKind },
      checks_on: [...this.kinds],
    };
    if (this.sel) out.picked = itemInfo(this.job, this.sel, { fmt: this.fmt });
    if (items && this.job) out.order = this.order.map((k, i) => ({ item: k, ...(i < this.shown ? { read: true } : {}), ...(this.status.get(k) ? { status: SEV_NAME[this.status.get(k)] } : {}) }));
    return out;
  }
}

// ───────────────────────────── panel pieces ─────────────────────────────

/** The list's badge for an item: a run's sizes (round 8: "left out" when left out of the takeoff), a box's cfm, a diffuser's type and cfm. */
function badgeOf(job, key) {
  const kind = key.slice(0, key.indexOf(':'));
  const it = findItem(job, kind, key.slice(kind.length + 1));
  if (!it) return '';
  if (kind === 'run') return it.leftOut ? [runSizes(it), 'left out'].filter(Boolean).join(' · ') : runSizes(it);
  if (kind === 'vav' || kind === 'equipment') return it.cfm ? `${Math.round(it.cfm).toLocaleString('en-US')} cfm` : '';
  if (kind === 'terminal') return [it.type, it.cfm ? `${it.cfm} cfm` : ''].filter(Boolean).join(' · ');
  return '';
}

function iconOf(job, key) {
  const kind = key.slice(0, key.indexOf(':'));
  if (KIND_ICON[kind]) return KIND_ICON[kind];
  const it = findItem(job, kind, key.slice(kind.length + 1));
  if (kind === 'terminal') return it?.kind === 'grille' ? 'tk-grille' : 'tk-diffuser';
  const shape = it?.segs?.[0]?.size?.shape;
  return shape === 'round' ? 'duct-round-straight' : shape === 'oval' ? 'duct-oval' : 'duct-straight';
}

/** What the colours mean (the mockup's legend under the list). */
function legend() {
  const sw = (c, label, cls = '') => h('span', { class: `tk-lg${cls}` }, h('span', { class: 'tk-sw', style: { background: hex(c) } }), label);
  return h('div', { class: 'tk-legend' }, sw(COLORS.supply, 'Supply'), sw(COLORS.return, 'Return'), sw(COLORS.buildingNow, 'Building now'), sw(COLORS.check, 'Check'), sw(COLORS.problem, 'Problem'));
}

/** A file's full path on this PC (C:\\…, \\\\server\\…, /…), not a bare name. */
const isAbsPath = (p) => typeof p === 'string' && /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(p);

/** A placement from a takeoff's sheet over the one in the document (what the takeoff does not say is kept). */
function sheetPlacement(js) {
  const c = calOf(js);
  const out = {};
  if (c?.ptPerFt) out.ptPerFt = c.ptPerFt;
  if (c && js.originPt) out.originPt = c.originPt;
  if (c && js.rotationDeg != null) out.rotationDeg = c.rotationDeg;
  return out;
}
