// JD Takeoff, the hub's takeoff tab: a drawing set read into a takeoff (the engine, src/jdtakeoff/engine), reviewed on
// screen - every list with its rows marked read or to check; Accept, Edit, Ask AI (the AI on this PC reads one row from
// a picture of the sheet, never counts, and its answer stays marked to check) - and sent on: to JDcad's TAKEOFF
// workspace, to JDuctCAM as a job, or out as CSV. Written with JD PDF's UI kit (dom helpers, icons, theme and classes)
// so it looks and works like the JD PDF tab beside it: ribbon over side panels round the sheet, a status bar.
//
// What is accepted and edited is kept per drawing set as the review goes (host reviews/<key>.json); Read Again keeps it.
import { isWeb } from '../../core/web.js';
import { h, ico, setUiRoot, toast, promptBox, confirmBox, popupMenu, dialog } from '@jdpdf/ui/dom.js';
import { TakeoffRecovery } from './recovery.js';
import { OpenSets, SetSession, tabTip, pathKey } from './sets.js';
import { icon } from '@jdpdf/ui/icons.js';
import { pointAt, findShown, hoverTracker, runLog } from '@jdpdf/ui/showme.js';
import { readSet, ENGINE_VERSION } from '../engine/index.js';
import { isDwg, DWG_NAMES } from '../engine/dwg.js';
import { jductcamItems, takeoffCsv, forJdcad, designTakeoff, sheetDesign, sheetGroups } from '../engine/exports.js';
import { classifyPage, LAYERS, LAYER_IDS, LAYER_INDEX, layerLabel, layerParent } from '../engine/layers.js';
import { hitLayers } from './layerdraw.js';
import { matchFonts, learnGlyphs } from '../engine/fontlearn.js';
import { pdfjs, pdfOptions } from './pdf.js';
import { ocrPage, OCR_FORMAT } from './ocr.js';
import { cachedOcr, sha256Hex } from './ocrcache.js';
import {
  buildModel, effective, setItem, clearItem, cleanReview, newReview, reviewed, sheetChoices, addThread, clearThread, countOf, countWords, SYSTEMS, isGlyphRow,
  fieldError, ocrWords, turnedWords, rowsToCheck, changesList, remapPlanItems, systemOf, doneByAi,
} from './model.js';
import { titledAsPlan } from '../engine/sheets.js';
import { compareSets, changesCsv } from '../engine/compare.js';
import { SetPanel, ListPanel } from './panels.js';
import { STEP_IDS, stepState, withPicks, leftWords } from './steps.js';
import { SheetView } from './sheetview.js';
import { liveAnswer } from './askstream.js';
import { editRowDialog, planViewDialog, pickSheetsDialog, askAiDialog, aiFillDialog, defaultQuestion, scoreAnswer, answerSchema, askMessages, readPlanDialog } from './dialogs.js';
import { exportLayouts, chooseExport } from './exporttemplates.js';
import TAKEOFF_STANDARDS from '../../takeoff/standards.json' with { type: 'json' };
import { parseServer } from '../../core/localai.js';
import { isModelFile, readModelFile, modelTakeoff } from '../../takeoff/modelOpen.js';
import { revitCounts as rvtCounts, revitLine as rvtLine, revitWords as rvtWords, REVIT_FITTINGS as RVT_FITTINGS } from '../engine/ifcTakeoff.js';
import { rvtRead } from '../../io/rvt.js';

const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const basename = (p) => String(p || '').split(/[\\/]/).pop();
const stem = (name) => String(name || 'takeoff').replace(/\.(pdf|dxf|dwg)$/i, '');
/** (0.63.0) An IFC model's schema as the building model window says it. */
const SCHEMA_WORD = { IFC2X3: 'IFC 2x3', IFC4: 'IFC 4', IFC4X1: 'IFC 4.1', IFC4X2: 'IFC 4.2', IFC4X3: 'IFC 4.3', IFC4X3_ADD1: 'IFC 4.3', IFC4X3_ADD2: 'IFC 4.3', IFC4X3_TC1: 'IFC 4.3', IFC4X3_RC4: 'IFC 4.3' };
const PANEL_MIN = 170, PANEL_MAX = 600;
const SHEET_MIN = 320; // the sheet in the centre keeps at least this much: the side panels give way
/** (round 136) The step bar's commands: not ribbon buttons - the bar has them - but listed in Ctrl+K under STEPS. */
const STEP_CMDS = ['step-open', 'step-check', 'step-pick', 'step-takeoff', 'step-shop'];
const STEPS_GROUP = { label: 'STEPS', items: STEP_CMDS };
const DEFAULT_PREFS = { leftW: 300, rightW: 480, aiPort: 1234, aiHost: '', aiModel: '' };

/** JDcad's takeoff standards (src/takeoff/standards.json) with the shop's own numbers over them (Preferences > Takeoff Standards). */
export function takeoffStandards(own) {
  const o = own && typeof own === 'object' ? own : {};
  const out = {};
  for (const [k, v] of Object.entries(TAKEOFF_STANDARDS)) {
    if (k.startsWith('_')) continue;
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...v, ...(o[k] || {}) } : v;
  }
  return out;
}

/** The key a keydown means: 'ctrl+o', 'shift+n', 'f6', 'arrowdown'. */
function keyName(e) {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
  return `${e.ctrlKey || e.metaKey ? 'ctrl+' : ''}${e.altKey ? 'alt+' : ''}${e.shiftKey && e.key.length > 1 ? 'shift+' : e.shiftKey && /[a-z]/.test(k) ? 'shift+' : ''}${k}`;
}

/** The keys of the set tabs (Close Set, Next Set, Previous Set) and Save Review: they also work in a field. */
const SET_KEYS = new Set(['ctrl+w', 'ctrl+pagedown', 'ctrl+pageup', 'ctrl+s']);

/** Lets the screen draw (the busy text) before the reading goes on. */
let lastPaint = 0;
const breathe = () => new Promise((r) => {
  const now = performance.now();
  if (now - lastPaint > 90) { lastPaint = now; setTimeout(r, 16); } else setTimeout(r, 0);
});

/** The ribbon: READ, REVIEW, SEND (the palette names a command by its group). */
const RIBBON = [
  { label: 'READ', items: isWeb() ? ['open', 'reread', 'plan', 'compare'] : ['open', 'reread', 'plan', 'compare', 'get-oda'] }, // (#89 the ODA File Converter: desktop)
  { label: 'SETS', items: ['prev-set', 'next-set', 'close-set'] }, // (0.112.0) the open drawing sets
  { label: 'REVIEW', items: isWeb() ? ['next', 'accept', 'edit'] : ['next', 'accept', 'edit', 'ask', 'ai-fill'] }, // (Ask AI, AI Fill: LM Studio on the PC)
  { label: 'SEND', items: isWeb() ? ['to-jdcad', 'csv', 'csv-layouts', 'changes-csv'] : ['to-jdcad', 'to-jductcam', 'csv', 'csv-layouts', 'changes-csv'] }, // (the web version: no AlmostCAM)
];

export class TakeoffApp {
  constructor({ root, host }) {
    this.host = host;
    this.prefs = { ...DEFAULT_PREFS };
    // (0.112.0) Several drawing sets are open at once, a tab each (sets.js). What belongs to one set - its result, review,
    // the list / row / sheet on show, the layers, the reading under way, AI control's counters (readSeq: the ids of duct
    // runs hold for one read; lastLoad: the last opening's outcome; loading, readSignal: the reading and its stop signal),
    // the set's path, bytes and the sheet a DXF was plotted as, the changes an earlier set shows, savedAt - lives in a
    // SetSession; the fields below (this.set, this.result, ...) are the set on show's (PER_SET: getters on this class).
    this.sets = new OpenSets();
    this.pendingOpen = new Map(); // normalised path -> the open in progress (a second open of it joins the first)
    this.blank = new SetSession(); // what shows while no set is open: the start screen
    this.cur = this.blank;
    this._busy = 0; // work holding the whole page (sending, Ask AI, sorting a sheet into layers)
    this.recovery = new TakeoffRecovery(this); // the crash recovery copies (recovery.js)
    this.root = h('div.jdpdf.jdtakeoff');
    root.appendChild(this.root);
    setUiRoot(this.root);
    this.commands = this.#commands();
  }

  async init() {
    try { this.prefs = { ...DEFAULT_PREFS, ...((await this.host.getPrefs()) || {}) }; } catch { /* defaults */ }
    this.#buildUi();
    this.#tabs();
    // Help (the suite's F1 and Show me): what the pointer is over, the commands run lately
    this.helpHover = hoverTracker(document, (id) => this.commands[id]?.label || '');
    this.helpLog = runLog();
    this.#bindKeys();
    this.#bindDrop();
    this.#fillRecent();
    this.#status();
    this.host.setTitle?.('');
    this.recovery.start();
    return this;
  }

  async savePrefs() {
    try { await this.host.setPrefs(this.prefs); } catch (err) { console.warn('prefs not saved', err); }
  }

  // ───────────────────────────── commands ─────────────────────────────

  #commands() {
    const hasSet = () => !!this.model;
    const hasRow = () => !!this.row();
    // (a change the addendum compare lists is accepted, not edited or asked about: it is the drawing's, not a reading)
    const hasReadRow = () => !!this.row() && this.row().list !== 'changes';
    const hasPlan = () => !!this.result?.plans.length;
    return {
      open: { label: 'Open Drawing Set…', short: 'Open Set', icon: 'open', keys: 'Ctrl+O', run: () => this.openDialog() },
      reread: { label: 'Read Again', short: 'Read Again', icon: 'tk-reread', enabled: hasSet, run: () => this.readAgain() },
      // (0.68.0) a plan the engine did not read: a box dragged round it on the sheet, and its scale
      plan: { label: 'Read a Duct Plan…', short: 'Duct Plan', icon: 'tk-plan', enabled: hasSet, run: () => this.readPlanStart(this.planSheet()) },
      // (round 9, #83) the addendum compare: an earlier set of the same job read and compared with this one
      compare: { label: 'Compare With Earlier Set…', short: 'Compare', icon: 'compare', enabled: hasSet, run: () => this.compareDialog() },
      // (#89) DWG drawings: the ODA File Converter reads them exactly (LibreDWG, which comes with AlmostCAD, otherwise)
      'get-oda': { label: 'Get the ODA File Converter…', short: 'ODA Converter', icon: 'insert-dxf', enabled: () => !!this.host.dwgGetOda, run: () => this.getOda() },
      next: { label: 'Next to Check', short: 'Next Check', icon: 'tk-next', keys: 'N', enabled: hasSet, run: () => this.nextToCheck() },
      accept: { label: 'Accept', short: 'Accept', icon: 'tk-accept', keys: 'A', enabled: hasRow, run: () => this.accept() },
      edit: { label: 'Edit…', short: 'Edit', icon: 'tk-edit', keys: 'F2', enabled: hasReadRow, run: () => this.edit() },
      ask: { label: 'Ask AI…', short: 'Ask AI', icon: 'tk-ask-ai', enabled: hasReadRow, run: () => this.askAi() },
      'ai-fill': { label: 'AI Fill…', short: 'AI Fill', icon: 'tk-ai-fill', enabled: hasSet, run: () => this.aiFill() },
      // (round 136) the step bar's four steps (a command each: the bar's buttons, Ctrl+K and AI control run these)
      'step-open': { label: 'Step 1: Open Set…', short: 'Open Set', icon: 'open', enabled: () => this.stepsNow().steps[0].enabled, run: () => this.run('open') },
      'step-check': { label: 'Step 2: Check Rows', short: 'Check Rows', icon: 'tk-next', enabled: () => this.stepsNow().steps[1].enabled, run: () => this.nextToCheck() },
      'step-pick': { label: 'Step 3: Pick Sheets…', short: 'Pick Sheets', icon: 'tk-plan', enabled: () => this.stepsNow().steps[2].enabled, run: () => this.pickSheets() },
      'step-takeoff': { label: 'Step 4: Send to 3D Takeoff in AlmostCAD', short: '3D Takeoff in AlmostCAD', icon: 'tk-to-jdcad', enabled: () => this.stepsNow().steps[3].enabled, run: () => this.sendPicked('takeoff') },
      'step-shop': { label: 'Step 4: Send to Auto Shop Drawing', short: 'Auto Shop Drawing', icon: 'pages', enabled: () => this.stepsNow().steps[3].enabled, run: () => this.sendPicked('shop') },
      'to-jdcad': { label: 'To AlmostCAD TAKEOFF', short: 'AlmostCAD', icon: 'tk-to-jdcad', enabled: hasPlan, run: () => this.sendToJdcad() },
      'to-jductcam': { label: 'To AlmostCAM', short: 'AlmostCAM', icon: 'tk-to-jductcam', enabled: hasPlan, run: () => this.sendToJductcam() },
      csv: { label: 'Export CSV…', short: 'CSV', icon: 'csv', enabled: hasSet, run: () => this.exportCsv() },
      // your own CSV layouts (0.35.0, exporttemplates.js): the sections, columns and lines at the top you want
      'csv-layouts': { label: 'Export Layouts…', short: 'Layouts', icon: 'tpl-save', run: () => exportLayouts(this).catch((err) => toast(String(err.message || err), 'error')) },
      // (0.112.0) the open drawing sets: a tab each
      'prev-set': { label: 'Previous Set', short: 'Previous Set', icon: 'prev-page', keys: 'Ctrl+PageUp', enabled: () => this.sets.length > 1, run: () => this.stepSet(-1) },
      'next-set': { label: 'Next Set', short: 'Next Set', icon: 'next-page', keys: 'Ctrl+PageDown', enabled: () => this.sets.length > 1, run: () => this.stepSet(1) },
      'close-set': { label: 'Close Set', short: 'Close Set', icon: 'close', keys: 'Ctrl+W', enabled: () => this.sets.length > 0, run: () => this.closeTab() },
      'changes-csv': { label: 'Export Changes CSV…', short: 'Changes', icon: 'csv', enabled: () => !!this.changes?.changes.length, run: () => this.exportChanges() },
    };
  }

  /**
   * What the hub's command palette (Ctrl+K) lists for AlmostTakeoff: each action, the ribbon group it is in, its keys,
   * icon, and whether it can run now and why not.
   */
  paletteCommands() {
    const WHY = { 'get-oda': 'Needs the AlmostCAD desktop app', reread: 'Open a drawing set first', compare: 'Open the revised drawing set first', next: 'Open a drawing set first', csv: 'Open a drawing set first', accept: 'Pick a row in the list first', edit: 'Pick a row in the list first (a change is accepted, not edited)', ask: 'Pick a row in the list first (a change is accepted, not asked about)', plan: 'Open a drawing set first', 'to-jdcad': 'The set has no plan view read: a plan needs its scale read, under the drawing or in the title block - or mark it with Read a Duct Plan', 'to-jductcam': 'The set has no plan view read: a plan needs its scale read, under the drawing or in the title block - or mark it with Read a Duct Plan', 'changes-csv': 'Compare the set with an earlier one first', 'prev-set': 'Open a second drawing set first', 'next-set': 'Open a second drawing set first', 'close-set': 'Open a drawing set first' };
    const out = [];
    const steps = this.stepsNow().steps;
    for (const g of [...RIBBON, STEPS_GROUP]) {
      for (const id of g.items) {
        const c = this.commands[id];
        let ok = !c.enabled || !!c.enabled();
        const busy = this.#blocked(id);
        const why = WHY[id] || (g === STEPS_GROUP ? steps[STEP_CMDS.indexOf(id) < 0 ? 3 : Math.min(STEP_CMDS.indexOf(id), 3)].why : '');
        out.push({ id, label: c.label, where: g.label, keys: c.keys || '', svg: icon(c.icon), enabled: ok && !busy, reason: busy ? 'AlmostTakeoff is busy: wait for it to finish' : ok ? '' : why || 'Not available right now' });
      }
    }
    return out;
  }

  /** A palette pick: -> { ok, reason } (a refusal also said in a toast). */
  /** The hub's palette channel: the list (Ctrl+K), a run, and Help's questions (F1's context, Show me). */
  paletteRequest(req) {
    if (req?.kind === 'run') return this.paletteRun(req.id);
    if (req?.kind === 'help-context') {
      const hov = this.helpHover?.() || null;
      return { area: '', ws: '', mode: this.set ? 'set' : 'empty', hover: hov?.id ? hov : null, recent: this.helpLog?.list() || [], now: Date.now() };
    }
    if (req?.kind === 'help-show') {
      const id = String(req.id || '');
      const c = this.commands[id];
      if (!c) return { ok: false, reason: 'AlmostTakeoff has no such command' };
      const g = RIBBON.find((x) => x.items.includes(id));
      return pointAt(findShown(`.jp-big[data-cmd="${id}"], .tk-step [data-cmd="${id}"]`), { title: c.label.replace(/…$/, ''), text: `${g ? g.label : STEP_CMDS.includes(id) ? 'The step bar' : 'The ribbon'}${c.keys ? ` · ${c.keys}` : ''}` });
    }
    return this.paletteCommands();
  }

  paletteRun(id) {
    const row = this.paletteCommands().find((r) => r.id === id);
    if (!row) return { ok: false, reason: 'AlmostTakeoff has no such command' };
    if (!row.enabled) { toast(`${row.label}: ${row.reason}`); return { ok: false, reason: row.reason }; }
    this.run(id);
    return { ok: true };
  }

  /** Runs a command (when it can run now). */
  async run(id) {
    const c = this.commands[id];
    if (!c || this.#blocked(id) || (c.enabled && !c.enabled())) return;
    this.helpLog?.note(id);
    try {
      await c.run();
    } catch (err) {
      console.error(err);
      toast(String(err?.message || err), 'error');
    }
  }

  /** Whether a command is held back by what is running: nothing but the set's own tabs goes on while the set on show is read. */
  #blocked(id) {
    if (this._busy) return true;
    return !!this.cur.readBusy && id !== 'close-set' && id !== 'next-set' && id !== 'prev-set';
  }

  // ───────────────────────────── the screen ─────────────────────────────

  #buildUi() {
    this.ribbon = this.#ribbon();
    this.viewHost = h('div.jp-viewhost');
    this.view = new SheetView({ onPick: (n, x, y) => this.pickAt(n, x, y), onMenu: (n, x, y, cx, cy) => this.menuAt(n, x, y, cx, cy) });
    this.empty = this.#emptyScreen();
    this.viewHost.append(this.empty, this.view.el);
    this.left = new SetPanel(this);
    this.right = new ListPanel(this);
    this.statusEl = h('div.jp-status');
    this.leftSplit = this.#splitter('left');
    this.rightSplit = this.#splitter('right');
    this.main = h('div.jp-main', this.left.el, this.leftSplit, this.viewHost, this.rightSplit, this.right.el);
    // fixed grid columns, as JD PDF's: a panel never slides into another's column
    [this.left.el, this.leftSplit, this.viewHost, this.rightSplit, this.right.el].forEach((e, i) => { e.style.gridColumn = String(i + 1); e.style.gridRow = '1'; });
    this.tabsEl = h('div.jp-doctabs.tk-settabs'); // (0.112.0) a tab per open drawing set, as AlmostPDF's
    this.root.append(this.ribbon.el, this.tabsEl, this.main, this.statusEl);
    this.#applyPanels();
    new ResizeObserver(() => this.#applyPanels()).observe(this.main);
  }

  /** The ribbon: READ, REVIEW, SEND, each a group of big buttons with a short word under the icon. */
  #ribbon() {
    const groups = RIBBON;
    const buttons = [];
    const panel = h('div.jp-tabpanel');
    for (const g of groups) {
      const btns = h('div.jp-group-btns');
      for (const id of g.items) {
        const c = this.commands[id];
        const b = h('button.jp-big', { title: `${c.label}${c.keys ? ` (${c.keys})` : ''}`, dataset: { cmd: id } }, h('span.jp-big-ico', { html: icon(c.icon) }), h('span.jp-big-label', c.short));
        b.addEventListener('click', () => this.run(id));
        buttons.push({ id, el: b });
        btns.appendChild(b);
      }
      panel.appendChild(h('div.jp-group', { dataset: { group: g.label } }, btns, h('div.jp-group-label', g.label)));
    }
    const panels = h('div.jp-panels', panel);
    // a narrow window: the plain mouse wheel slides the ribbon sideways (as JD PDF's)
    panels.addEventListener('wheel', (e) => {
      if (panels.scrollWidth <= panels.clientWidth || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      panels.scrollLeft += e.deltaY;
    }, { passive: false });
    const bar = this.#stepBar();
    const refresh = () => {
      for (const { id, el } of buttons) {
        const c = this.commands[id];
        el.disabled = this.#blocked(id) || (c.enabled ? !c.enabled() : false);
      }
      bar.refresh();
    };
    refresh();
    return { el: h('div.jp-ribbon', panels, bar.el), refresh };
  }

  #emptyScreen() {
    this.recentEl = h('div.jp-recent');
    return h('div.jp-empty',
      h('div.jp-empty-logo', 'Almost', h('span', 'Takeoff')),
      h('div.jp-empty-sub', 'Drawing sets in: sheets, schedules, plan counts and duct runs out'),
      h('div.jp-empty-btns', h('button.jp-btn.primary', { onclick: () => this.run('open') }, ico('open'), 'Open Drawing Set…')),
      h('div.jp-empty-hint', "A PDF drawing set: its text is read from the set's own fonts, nothing is guessed"),
      this.recentEl);
  }

  async #fillRecent() {
    let list = [];
    try { list = (await this.host.getRecent()) || []; } catch { list = []; }
    this.recentEl.replaceChildren();
    if (!list.length) return;
    this.recentEl.append(h('div.jp-recent-head', 'Recent'));
    for (const r of list.slice(0, 10)) {
      this.recentEl.append(h('button.jp-recent-item', { title: r.path, onclick: () => this.openPath(r.path) }, ico('pages'), h('span', r.name), h('small', r.where ?? r.path)));
    }
  }

  #splitter(side) {
    const s = h('div.jp-split');
    s.addEventListener('pointerdown', (e) => {
      const x0 = e.clientX;
      // a drag sets the widths on show (a narrow window shows less than the set widths): both taken as they show; the
      // panel dragged wider takes room from the sheet first, then from the other panel (down to its minimum), so the
      // sheet keeps its room
      const w0 = side === 'left' ? this.shownW.left : this.shownW.right;
      const other0 = side === 'left' ? this.shownW.right : this.shownW.left;
      let moved = false; // a click with no move changes nothing (the set widths stay for a wider window)
      s.setPointerCapture(e.pointerId);
      const mv = (ev) => {
        const d = ev.clientX - x0;
        if (!d && !moved) return;
        moved = true;
        const free = this.main.clientWidth - 8 - SHEET_MIN; // what both panels may have together
        const w = Math.max(PANEL_MIN, Math.min(PANEL_MAX, free - PANEL_MIN, side === 'left' ? w0 + d : w0 - d));
        const other = Math.max(PANEL_MIN, Math.min(other0, free - w));
        if (side === 'left') { this.prefs.leftW = w; this.prefs.rightW = other; } else { this.prefs.rightW = w; this.prefs.leftW = other; }
        this.#applyPanels();
      };
      const up = () => {
        s.removeEventListener('pointermove', mv);
        s.removeEventListener('pointerup', up);
        if (moved) this.savePrefs();
      };
      s.addEventListener('pointermove', mv);
      s.addEventListener('pointerup', up);
    });
    return s;
  }

  #applyPanels() {
    const p = this.prefs;
    p.leftW = Math.max(PANEL_MIN, Math.min(PANEL_MAX, Number(p.leftW) || DEFAULT_PREFS.leftW));
    p.rightW = Math.max(PANEL_MIN, Math.min(PANEL_MAX, Number(p.rightW) || DEFAULT_PREFS.rightW));
    // a narrow window: the panels give way (their set widths kept for a wider one) so the sheet keeps its room; the cut
    // is shared by what each can give above its minimum, so one at its minimum leaves the cut to the other
    let l = p.leftW, r = p.rightW;
    const room = (this.main.clientWidth || window.innerWidth) - 8 - SHEET_MIN;
    const over = l + r - room;
    if (over > 0) {
      const gl = l - PANEL_MIN, gr = r - PANEL_MIN;
      const cut = Math.min(over, gl + gr);
      const cl = gl + gr > 0 ? Math.round((cut * gl) / (gl + gr)) : 0;
      l -= cl;
      r -= cut - cl;
    }
    this.shownW = { left: l, right: r };
    this.main.style.gridTemplateColumns = `${l}px 4px minmax(0,1fr) 4px ${r}px`;
  }

  /**
   * Busy overlay; returns a function that removes it (done.text('…') changes its words). stop: what Stop (and Esc)
   * does, for work that can take long (Ask AI on a slow PC).
   */
  busy(text, { stop = null, live = false } = {}) {
    const label = h('span', text);
    const halt = stop ? () => { if (this.busyStop === halt) this.busyStop = null; stop(); } : null;
    const btn = halt ? h('button.jp-btn', { title: 'Stop it (Esc)', onclick: halt }, 'Stop') : null;
    // live: the words of an answer as the model writes them, under the label (Ask AI)
    const words = live ? h('div.jp-reply-text.tk-live') : null;
    const el = h('div.jp-busy', h('div.jp-busy-box' + (live ? '.tk-live-box' : ''), h('i.jp-spin'), label, btn, words));
    this.root.appendChild(el);
    this._busy++;
    (this._busyLabels ||= []).push(label);
    if (halt) this.busyStop = halt;
    this.ribbon?.refresh();
    let gone = false;
    const done = () => {
      if (gone) return;
      gone = true;
      el.remove();
      this._busy--;
      this._busyLabels = (this._busyLabels || []).filter((x) => x !== label);
      if (this.busyStop === halt) this.busyStop = null;
      this.ribbon?.refresh();
    };
    done.text = (t) => { label.textContent = t; };
    done.live = (t) => { if (words) { words.textContent = t; words.scrollTop = words.scrollHeight; } };
    return done;
  }

  /**
   * What holds the page, in its overlay's words (AI control names it, 0.118): the latest task, or the reading of the set
   * on show when asked (`reading`). -> words or ''
   */
  busyWhat({ reading = true } = {}) {
    const l = (this._busyLabels || []).at(-1);
    if (l) return l.textContent.trim();
    return reading && this.cur?.readBusy ? String(this.cur.progress || this.cur.readBusy.label?.textContent || '').trim() : '';
  }

  /** The status bar: the sheet on show (its characters read, schedules, plan views, checks), and when the review was saved. */
  #status() {
    const S = this.statusEl;
    S.replaceChildren();
    if (!this.model) {
      S.append(h('span.jp-st-hint', 'Open a drawing set to read its sheets, schedules and plans (Ctrl+O)'));
      return;
    }
    const s = this.model.sheets.find((x) => x.n === this.sheetN) || this.model.sheets[0];
    const sep = () => h('span.jp-st-sep');
    if (!s) {
      S.append(h('span.jp-st-hint', 'No sheet to show'));
    } else if (!s.read) {
      S.append(h('span.jp-st-hint', `${s.number}: ${s.kindWord.toLowerCase()} sheet, not read for the takeoff`));
    } else {
      const full = s.chars.read === s.chars.total;
      const ow = ocrWords(s);
      // a sheet read by OCR alone has no characters a font names: what OCR read stands in their place
      if (!s.chars.total && ow) S.append(h('span.jp-st-hint', `${s.number}: ${ow}`));
      else S.append(h('span.jp-st-hint', `${s.number}: `, full ? null : h('span.jp-sn-mark.warn', '! '), h('b', { class: full ? 'tk-ok' : null }, `${fmt(s.chars.read)} of ${countWords(s.chars.total, 'character')}`), ' read'));
      const scheds = this.result.schedules.filter((x) => x.page === s.n).length;
      const plans = this.result.plans.filter((x) => x.page === s.n).length;
      if (scheds) S.append(sep(), h('span.jp-st-hint', `${scheds} schedule${scheds === 1 ? '' : 's'} found`));
      if (plans) S.append(sep(), h('span.jp-st-hint', `${plans} plan view${plans === 1 ? '' : 's'} counted`));
      if (ow && s.chars.total) S.append(sep(), h('span.jp-st-hint', ow));
      // (engine 1.20) a sheet drawn turned on its page: read, and shown, the right way up
      const tw = turnedWords(s, { short: true });
      if (tw) S.append(sep(), h('span.jp-st-hint', { title: turnedWords(s) }, tw));
    }
    let check = 0;
    for (const l of this.model.lists) for (const r of l.rows) if (r.page === s.n && effective(r, this.review).status === 'check') check++;
    if (check) S.append(sep(), h('span.jp-st-hint', `${check} to check on this sheet`));
    S.append(h('span.jp-st-grow'));
    let all = 0;
    for (const l of this.model.lists) all += countOf(l.rows, this.review).check;
    const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
    S.append(h('span.jp-st-hint', `${n(this.model.sheets.length, 'sheet')} · ${n(this.result.schedules.length, 'schedule')} · ${n(this.result.plans.length, 'plan view')} · ${all ? `${fmt(all)} to check` : 'nothing to check'}`));
    if (this.savedAt) S.append(h('span.jp-st-saved', `Review saved ${this.savedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`));
  }

  #bindKeys() {
    document.addEventListener('keydown', (e) => {
      if (!this.root.isConnected) return;
      const nav = SET_KEYS.has(keyName(e)); // the set tabs' keys work while the set on show is being read
      if (this.busyCount && !(nav && !this._busy && !this.root.querySelector('.jp-shade:not(.jp-picking), .jp-menu'))) {
        if (this.busyStop && keyName(e) === 'escape') { e.preventDefault(); this.busyStop(); }
        return;
      }
      if (this.root.querySelector('.jp-shade:not(.jp-picking)') || this.root.querySelector('.jp-menu')) return; // a dialog or a menu has the keys
      const inField = e.target.closest?.('input, textarea, select, [contenteditable]');
      const k = keyName(e);
      if (inField && k !== 'ctrl+o' && !SET_KEYS.has(k)) return;
      if (k === 'enter' && e.target.closest?.('button')) return; // a focused button is pressed, as anywhere
      const go = (fn) => { e.preventDefault(); fn(); };
      if (k === 'escape' && this.view?.boxing) return go(() => this.view.endBox(true)); // (0.68.0: the box for a plan, cancelled)
      switch (k) {
        case 'ctrl+o': return go(() => this.run('open'));
        case 'ctrl+w': return go(() => this.run('close-set'));
        case 'ctrl+pagedown': return go(() => this.run('next-set'));
        case 'ctrl+pageup': return go(() => this.run('prev-set'));
        case 'n': return go(() => this.run('next'));
        case 'shift+n': return go(() => this.nextToCheck({ back: true }));
        case 'a': return e.repeat ? e.preventDefault() : go(() => this.run('accept')); // held down: one row, not the rows after it
        case 'f2': return go(() => this.run('edit'));
        case 'f6': return go(() => this.view.fit());
        case 'arrowdown': return this.model ? go(() => this.stepRow(1)) : undefined;
        case 'arrowup': return this.model ? go(() => this.stepRow(-1)) : undefined;
        case 'home': return this.model ? go(() => this.stepRow(-Infinity)) : undefined;
        case 'end': return this.model ? go(() => this.stepRow(Infinity)) : undefined;
        case 'enter': return this.row() ? go(() => this.pickRow(this.rowId, { zoom: true })) : undefined;
        case 'escape': return this.rowId ? go(() => this.clearRow()) : undefined;
        default: return undefined;
      }
    });
  }

  /** Nothing in the way of opening another set: no task holding the page, no dialog open (its answer belongs to the set on show). */
  #free() {
    return !this._busy && !this.root.querySelector('.jp-shade:not(.jp-picking), .jp-menu');
  }

  /**
   * Waits until the page is free to open another set; says so once when a dialog or a menu is in the way. The offer of
   * what a crash left (main.js: `offering`, until it is answered) is in the way too.
   */
  async #waitFree(name) {
    if (this.offering) {
      // (the offer is looked up first: its dialog may not be up yet)
      const shown = await Promise.race([this.offering.then(() => false), new Promise((r) => setTimeout(() => r(true), 400))]);
      if (shown && this.offering) toast(`${name} opens when the dialog is closed`);
      while (this.offering) await new Promise((r) => setTimeout(r, 150));
    }
    if (!this._busy && !this.#free()) toast(`${name} opens when the dialog is closed`);
    while (!this.#free()) await new Promise((r) => setTimeout(r, 150));
  }

  /** A PDF dropped on the page is opened (JD PDF's drop look: the page outlined while files are over it). */
  #bindDrop() {
    const r = this.root;
    const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    r.addEventListener('dragover', (e) => {
      if (!files(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      r.classList.add('drop');
    });
    r.addEventListener('dragleave', (e) => { if (!r.contains(e.relatedTarget)) r.classList.remove('drop'); });
    r.addEventListener('drop', async (e) => {
      r.classList.remove('drop');
      if (!files(e)) return;
      e.preventDefault();
      const all = [...(e.dataTransfer?.files || [])];
      const sets = all.filter((x) => /\.(pdf|dxf|dwg|ifc|rvt)$/i.test(x.name));
      if (!sets.length) { toast(`${all[0]?.name || 'That'} is not a drawing set (PDF, DXF, DWG) or a building model (IFC, Revit)`, 'error'); return; }
      // (0.112.0) every drawing set dropped opens as a tab of its own
      for (const f of sets) {
        const p = this.host.pathForFile?.(f) || null;
        if (p) { await this.openPath(p); continue; }
        // no path (a plain browser): the set read from the file itself, once the page is free
        try {
          const bytes = new Uint8Array(await f.arrayBuffer());
          await this.#waitFree(f.name);
          await this.load({ path: f.name, name: f.name, size: f.size, mtime: f.lastModified, bytes });
        } catch (err) { toast(`${f.name} could not be opened: ${err.message}`, 'error'); }
      }
    });
  }

  // ───────────────────────────── opening and reading a set ─────────────────────────────

  async openDialog() {
    let f;
    try { f = await this.host.openSet(); } catch (err) { toast(err.message, 'error'); return; }
    // (#89 a DWG: converted to DXF next, with the busy line up while it is)
    if (f?.convert) { await this.openPath(f.path); return; }
    if (f) await this.load(f);
  }

  /**
   * Opens a set by its path as a tab (a set open already comes up, as it is: Read Again reads it anew;
   * a set handed over while a dialog or a task holds the page opens once it is done: each one, in order; now: opens at once).
   */
  async openPath(p, { lead = '', now = false } = {}) {
    // (a set open already, its file as it was: brought up without reading it)
    const open = this.sets.find(p);
    if (open) { await this.#showOpen(open, lead); return; }
    // (the same path asked for twice at once - another spelling, another case - joins the first: one reading)
    const key = pathKey(p);
    if (this.pendingOpen.has(key)) { await this.pendingOpen.get(key); const now = this.sets.find(p); if (now) await this.#showOpen(now, lead); return; }
    const going = this.#openPath(p, lead, now);
    this.pendingOpen.set(key, going);
    try { await going; } finally { this.pendingOpen.delete(key); }
  }

  async #openPath(p, lead, now) {
    if (!now) await this.#waitFree(basename(p)); // (now: the recovery list asks, and stays up while each set opens behind it)
    // (it may have been opened while this waited for the page to be free)
    const again = this.sets.find(p);
    if (again) { await this.#showOpen(again, lead); return; }
    let f;
    const conv = /\.dwg$/i.test(p) ? await this.#dwgBusy(basename(p)) : null;
    try { f = await this.host.readSet(p); } catch (err) { this.lastOpenError = { path: p, error: `${basename(p)} could not be opened: ${err.message}` }; toast(`${basename(p)} could not be opened: ${err.message}`, 'error'); return; } finally { conv?.(); }
    await this.load(f, { lead });
  }

  /** A set that is open already comes up (what is said of it: the lead, in a toast). */
  async #showOpen(s, lead = '') {
    await this.activate(s);
    if (lead) toast(`${lead}: ${s.label} is open already`);
  }

  /**
   * (0.61.0) The busy line while the host hands a DWG over: converting, when the ODA File Converter is on this PC (it
   * converts it to DXF first); else the DWG itself comes over to be read here.
   */
  async #dwgBusy(name) {
    const have = await Promise.resolve(this.host.dwgConverters?.()).catch(() => null);
    return this.busy(have?.oda ? `Converting ${name} to DXF…` : `Opening ${name}…`);
  }

  /**
   * (#89) What the DXF a DWG was converted to says about its converter: the ODA File Converter, or LibreDWG (and, the
   * first time, where the exact one is to be had) - with the converter's own warnings. (0.61.0) Or read here, by
   * AlmostTakeoff's own DWG reader: which AutoCAD format it was.
   */
  #dwgNote(c, result) {
    const out = [];
    if (c.by === 'oda') out.push('Converted from DWG by the ODA File Converter.');
    else if (c.by === 'builtin') out.push(`Read from DWG${result?.dwg?.name ? ` (${result.dwg.name} format)` : ''} by AlmostTakeoff's own DWG reader.`);
    else {
      out.push('Converted from DWG by LibreDWG, the free converter that comes with AlmostCAD.');
      if (!this.prefs.dwgOdaTold) {
        out.push('For the most exact reading, get the ODA File Converter (READ > ODA Converter): AlmostTakeoff uses it once it is on this PC.');
        this.prefs.dwgOdaTold = true;
        this.savePrefs();
      }
    }
    for (const w of c.warnings || []) out.push(`${w}.`);
    return out;
  }

  /**
   * (#89) Gets the ODA File Converter: its installer downloaded from the Open Design Alliance and started (you install it
   * and accept their license there), or, when that does not work, its download page opened in the browser.
   */
  async getOda() {
    const have = await Promise.resolve(this.host.dwgConverters?.()).catch(() => null);
    if (have?.oda) { toast('The ODA File Converter is on this PC: AlmostTakeoff converts DWG drawings with it.'); return; }
    const done = this.busy('Downloading the ODA File Converter from the Open Design Alliance…');
    let r;
    try { r = await this.host.dwgGetOda(); } finally { done(); }
    if (r?.started) toast('The ODA File Converter\'s installer is open: follow it to install (you accept the Open Design Alliance\'s license there). Then open the DWG again: AlmostTakeoff uses it from then on.');
    else toast(`The ODA File Converter could not be fetched here (${r?.why || 'no answer'}): its download page is open in your browser. Install it from there, then open the DWG again.`, 'error');
  }

  /** Reads the set again from its file (it may have changed; the glyph library may know more now). The review stays. */
  async readAgain({ lead = '', session = null } = {}) {
    const S = session || this.cur; // (pinned: the set this was asked for, whichever tab shows when the file comes back)
    if (!S || !S.set) return;
    let f;
    try {
      const conv = this.host.isDesktop && /\.dwg$/i.test(S.set.path) ? await this.#dwgBusy(S.set.name) : null;
      try { f = this.host.isDesktop ? await this.host.readSet(S.set.path) : { ...S.set, bytes: S.setBytes }; } finally { conv?.(); }
    } catch (err) {
      toast(`${S.set.name} could not be read again: ${err.message}`, 'error');
      return;
    }
    if (!this.sets.byId(S.id)) return; // (its tab was closed meanwhile)
    await this.load(f, { keep: true, lead, session: S });
  }

  /**
   * (round 9, #83) The addendum compare: an earlier set of the same job (the one the takeoff was made from) read and
   * compared with the set open - its revision, an addendum - sheet by sheet (engine/compare.js). What changed becomes
   * the Changes list, each change outlined on this set's sheet and to check until accepted.
   */
  async compareDialog() {
    const S = this.cur; // (pinned)
    if (!S.result) return;
    let f;
    try { f = await this.host.openSet(); } catch (err) { toast(err.message, 'error'); return; }
    if (!f?.bytes) return;
    if (isModelFile(f.name)) { toast('Compare a drawing set with an earlier drawing set: a building model has no sheets to compare', 'error'); return; }
    const done = this.busy(`Reading the earlier set ${f.name}…`);
    let earlier = null;
    try {
      earlier = await this.#read(f.bytes, done);
      done.text('Comparing the two sets…');
      await breathe();
      const { changes, counts } = compareSets(earlier, S.result);
      S.changes = { file: f.name, changes, counts };
      this.#showChanges(S);
      done();
      toast(changes.length ? `Since ${f.name}: ${[['added', 'new'], ['removed', 'gone'], ['resized', 'resized'], ['changed', 'changed'], ['moved', 'moved']].filter(([k]) => counts[k]).map(([k, w]) => `${counts[k]} ${w}`).join(', ')}` : `Nothing changed since ${f.name}`);
    } catch (err) {
      done();
      console.error(err);
      toast(`${f.name} could not be compared: ${err?.message || err}`, 'error');
    } finally {
      if (earlier) earlier.close().catch(() => {});
      this.ribbon.refresh();
      if (this.cur === S) this.#status();
    }
  }

  /** The Changes list put into the review's lists (again: the set read again keeps its compare). */
  #showChanges(S = this.cur) {
    const m = S.model;
    if (!m || !S.changes) return;
    const old = m.listOf.get('changes');
    if (old) { m.lists.splice(m.lists.indexOf(old), 1); for (const r of old.rows) m.byId.delete(r.id); }
    const list = changesList(S.changes.changes, { file: S.changes.file });
    m.lists.push(list);
    m.listOf.set(list.id, list);
    for (const r of list.rows) m.byId.set(r.id, r);
    if (this.cur === S) this.showList(list.id);
  }

  /** The changes as a CSV beside the set. */
  async exportChanges() {
    const S = this.cur;
    if (!S.changes?.changes.length) return;
    const stem = (S.set?.name || 'Set').replace(/\.(pdf|dxf|dwg)$/i, '');
    try {
      const p = await this.host.exportFile({ defaultName: `${stem} changes.csv`, data: `\uFEFF${changesCsv(S.changes.changes)}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }], setPath: S.set?.path || '' });
      if (p) toast(`Changes CSV saved: ${p}`);
    } catch (err) { toast(`The CSV was not saved: ${err.message}`, 'error'); }
  }

  /** The glyph library as the engine reads it. */
  async #glyphLib() {
    let lib = {};
    try { lib = (await this.host.getGlyphs()) || {}; } catch { lib = {}; }
    return { get: (k) => (typeof lib[k] === 'string' ? lib[k] : null) };
  }

  /** Reads the bytes of a set with the engine, the busy text following it. sheetPlans: the plans marked on its sheets. */
  async #read(bytes, done, { sheetPlans = null, signal = null } = {}) {
    const words = { sheets: 'Reading sheet', schedules: 'Reading the schedules', plans: 'Counting on the plans', ocr: 'Reading sheet', plot: 'Plotting the DXF drawing\'s sheets', dwg: 'Reading the DWG drawing' };
    let dwg = false; // (0.61.0: a DWG read here - its plot is the DWG's sheets)
    // a sheet whose text no font names (a scan, text drawn as lines or outlines): OCR on this PC (ocr.js), what it read
    // before kept (ocrcache.js: the set read again skips it)
    let ocr = (a) => ocrPage(a);
    let kept = 0;
    let setHash = null;
    try { setHash = await sha256Hex(bytes); } catch { /* no hash: read as before */ }
    // the words kept by the set's hash
    if (setHash && this.host.ocrGet && this.host.ocrSet) {
      ocr = cachedOcr(ocrPage, { format: OCR_FORMAT, setHash, get: (k) => this.host.ocrGet(k, setHash), set: (k, w) => this.host.ocrSet(k, w, setHash), onHit: () => { kept++; } });
    }
    const res = await readSet(bytes, {
      pdfjs, pdfOptions: pdfOptions(), lib: await this.#glyphLib(),
      ocr, sheetPlans, signal,
      onProgress: (step, d, total) => {
        if (step === 'dwg') dwg = true;
        done.text(step === 'dwg' ? `${words.dwg}…` : step === 'plot' ? (dwg ? 'Plotting the DWG drawing\'s sheets…' : `${words.plot}…`) : step === 'ocr' ? `Reading sheet ${d + 1} of ${total} with OCR${kept ? ' (what was read before is kept)' : ''}…` : d >= total ? `${words[step]}… done` : step === 'sheets' ? `${words[step]} ${d + 1} of ${total}…` : `${words[step]} (${d + 1} of ${total})…`);
        return breathe();
      },
    });
    if (res && typeof res === 'object') res.setHash = setHash;
    return res;
  }

  /**
   * Characters no font of the set names, looked for in the fonts installed on this PC (the same font names them):
   * what is found goes into the glyph library. -> how many were learned
   */
  async #learnFromFonts(result, done) {
    if (!this.host.isDesktop || !result.unknownGlyphs?.length) return 0;
    done.text('Looking for the set\'s fonts on this PC…');
    try {
      const fonts = [...new Set(result.unknownGlyphs.map((u) => u.font).filter(Boolean))];
      const paths = matchFonts(fonts, await this.host.fontNames());
      if (!paths.length) return 0;
      const bytes = [];
      for (const p of paths) {
        try { bytes.push(await this.host.readFont(p)); } catch { /* not readable: the others still count */ }
      }
      const learned = learnGlyphs(result.unknownGlyphs.map((u) => u.key), bytes);
      const n = Object.keys(learned).length;
      if (n) await this.host.addGlyphs(learned);
      return n;
    } catch (err) {
      console.warn('fonts not read', err);
      return 0;
    }
  }

  /**
   * Opens a set: { path, name, size, mtime, bytes }, as a tab of its own - a set open already comes up instead (no second
   * reading), and the reading of one set goes on in the background while another shows (its words are on its tab).
   * keep: the set on show is read again; its list, row and sheet stay when they still exist.
   * lead: words before what was read, in the one toast it raises (the kit's toasts do not stack: one per action).
   */
  async load(f, { keep = false, lead = '', session = null } = {}) {
    if (!f?.bytes) return;
    if (isModelFile(f.name)) { await this.loadModel(f); return; }
    // (0.61.0) a DWG is read here, by AlmostTakeoff's own DWG reader (AutoCAD R13 to the 2018 format); an older one only
    // the desktop app reads (it converts it: LibreDWG or the ODA File Converter)
    if (/\.dwg$/i.test(f.name) && !f.converted) {
      if (!isDwg(f.bytes)) {
        const code = String.fromCharCode(...f.bytes.subarray(0, 6));
        toast(`${f.name} is ${DWG_NAMES[code] ? `an ${DWG_NAMES[code]} drawing` : 'not a DWG this reader knows'}: AlmostTakeoff here reads DWG drawings from AutoCAD R13 (1994) to the 2018 format. Open it in the AlmostCAD desktop app (it converts the others), or open a DXF or a PDF of it.`, 'error');
        return;
      }
      f = { ...f, converted: { from: 'dwg', by: 'builtin', warnings: [] } };
    }
    // which tab: the set on show (read again), the one that holds this file already (brought up), or a new one
    let S = null, fresh = false;
    if (session) S = session; // (a set read in the background again: LibreDWG's conversion)
    else if (keep) S = this.cur;
    else {
      const had = this.sets.find(f.path);
      if (had && (had.loading || had.result)) { await this.#showOpen(had, lead); return; }
      if (had) { S = had; keep = true; } else fresh = true;
    }
    if (fresh) { S = this.sets.open({ path: f.path, name: f.name }).session; S.loading = { since: Date.now(), path: f.path }; } // (marked at once: a second open of it comes up instead of reading it again)
    if (!session) { this.sets.activate(S.id); await this.#show(S); }
    const done = this.#readBusy(S, `Opening ${f.name}…`);
    const was = keep ? { list: S.listId, row: S.rowId, sheet: S.sheetN } : null;
    let result = null;
    const signal = (S.readSignal = { aborted: false }); // (0.87.0) AI control can stop the read
    S.loading = { since: Date.now(), path: f.path };
    S.lastLoad = null;
    this.#tabs();
    const here = () => this.cur === S;
    try {
      // (0.68.0) the plans marked on the set's sheets (Read a Duct Plan, kept in its review) are read with it
      // (0.106.1) the set's path goes with the key: a review kept beside the set when it was marked CUI is carried over
      const reviewOf = async () => this.host.getReview(await this.host.reviewKey(f.path, f.size, f.mtime), f.path);
      let sheetPlans = null;
      try {
        await S.saving;
        sheetPlans = cleanReview(await reviewOf(), ENGINE_VERSION).sheetPlans || null;
      } catch { /* no review kept: none marked */ }
      result = await this.#read(f.bytes, done, { sheetPlans, signal });
      if (!result.pages) throw new Error('the file has no pages');
      const learned = await this.#learnFromFonts(result, done);
      if (learned) {
        await result.close();
        result = null;
        done.text(`Learned ${learned} character${learned === 1 ? '' : 's'} from the fonts on this PC: reading again…`);
        result = await this.#read(f.bytes, done, { sheetPlans, signal });
      }
      done.text('Putting the lists together…');
      await breathe();
      const model = buildModel(result, { file: f.name });
      if (!this.sets.byId(S.id)) { result.close().catch(() => {}); done(); return; } // (its tab was closed meanwhile)
      await S.saving; // the review being written (a change just made) is the one read back
      let key = null, review = newReview(ENGINE_VERSION);
      try {
        key = await this.host.reviewKey(f.path, f.size, f.mtime);
        review = cleanReview(await this.host.getReview(key, f.path), ENGINE_VERSION);
      } catch (err) { console.warn('no review kept', err); }
      // (0.68.0) the same set read again with a plan marked or taken away: the checks stay with their own views
      const unmoved = review;
      if (keep && S.result && S.set?.path === f.path) review = remapPlanItems(review, S.result.plans, result.plans);
      // the set is in: the old one goes
      const old = S.result;
      S.result = result;
      S.model = model;
      S.review = review;
      S.reviewKey = key;
      S.readSeq++; // (0.87.0)
      S.lastLoad = { ok: true };
      S.setHash = result.setHash || null;
      if (review !== unmoved) this.#saveSoon(S, { quiet: true }); // (kept renumbered: the next opening reads the same plans)
      S.set = { path: f.path, name: f.name, size: f.size, mtime: f.mtime, ...(f.converted ? { converted: { ...f.converted, ...(result.dwg ? { version: result.dwg.name } : {}) } } : {}) };
      S.name = f.name;
      S.setBytes = this.host.isDesktop ? null : f.bytes;
      // (#89) a DXF drawing: the PDF its sheets were plotted as goes with a takeoff sent to TAKEOFF (laid under it there)
      S.sheetPdf = result.dxf ? { name: `${stem(f.name)} (from ${f.converted ? 'DWG' : 'DXF'}).pdf`, bytes: result.dxf.pdf } : null;
      S.savedAt = null;
      S.layers.cache.clear();
      S.layers.busy.clear();
      S.layers.ident = null;
      await this.recovery.opened(S);
      // what the lists need is in the model now: the pages' readings go (pdf.js keeps the set to draw its sheets)
      for (let n = 1; n <= result.pages; n++) result.set.forget(n);
      if (old) old.close().catch(() => {});
      done();
      this.host.addRecent?.(f.path, { sheets: result.pages }).catch?.(() => {});
      S.listId = null;
      S.rowId = null;
      S.sheetN = null;
      // (the addendum compare: kept when the same set is read again, gone with another set)
      if (!keep) S.changes = null;
      else if (S.changes) { const list = changesList(S.changes.changes, { file: S.changes.file }); model.lists.push(list); model.listOf.set(list.id, list); for (const r of list.rows) model.byId.set(r.id, r); }
      // what shows first: what was on show before (Read Again), else the first list (its sheet); a set read in the
      // background shows it when its tab comes up
      S.showFirst = was || {};
      if (here()) await this.#show(S, { redraw: true });
      const check = model.lists.reduce((n, l) => n + countOf(l.rows, review).check, 0);
      const ocr = result.flags.filter((flag) => /need OCR|OCR could not/.test(flag)); // (what OCR read is said in the flags list)
      const stale = S.review.staleRuns ? `. The duct runs were read anew by this version: your ${countWords(S.review.staleRuns, 'check')} of them went` : '';
      // (#89) a DXF drawing: what it points at but does not hold, and whether it was plotted with pens of its own
      const outside = result.dxf ? result.flags.filter((flag) => /^The drawing points at /.test(flag)) : [];
      const pens = result.dxf ? result.flags.filter((flag) => /no weights of their own/.test(flag)) : [];
      // (0.61.0) a DWG read here: what of it is another program's own kind, not drawn
      const undrawn = result.dwg ? result.flags.filter((flag) => /of another program's own kind/.test(flag)) : [];
      // (#89) a DWG: which converter made its DXF; with LibreDWG, once, where the exact one is to be had
      const dwgNote = f.converted ? this.#dwgNote(f.converted, result) : [];
      const notes = [...ocr, ...outside, ...pens, ...undrawn, ...dwgNote];
      // (a set read while another shows is named: the toast is about it)
      const named = here() ? lead : `${f.name} is read${lead ? ` (${lead})` : ''}`;
      toast(`${named ? `${named}. ` : ''}Read ${countWords(result.pages, 'sheet')}: ${countWords(result.schedules.length, 'schedule')}, ${countWords(result.plans.length, 'plan view')}, ${check ? `${check} to check` : 'nothing to check'}${stale}${notes.length ? `. ${notes.join(' ')}` : ''}`, ocr.length || outside.length || undrawn.length ? 'error' : '');
    } catch (err) {
      done();
      if (result) result.close().catch(() => {});
      if (!this.sets.byId(S.id)) return; // (its tab was closed: nobody is told)
      S.lastLoad = { ok: false, error: err?.message === 'stopped' ? 'the reading was stopped' : String(err?.message || err) };
      this.lastOpenError = { path: f.path, error: S.lastLoad.error }; // (AI control asks: a tab opened for it goes again)
      S.loading = null;
      if (err?.message === 'stopped') { toast(`Reading ${f.name} was stopped`); if (fresh && !S.result) await this.#dropTab(S); return; }
      // (0.61.0) a DWG AlmostTakeoff's own reader could not read: on the desktop, LibreDWG converts it and it is read again
      if (err?.dwg && f.converted?.by === 'builtin' && this.host.isDesktop && this.host.readSet) {
        const conv = this.busy(`Converting ${f.name} to DXF with LibreDWG…`);
        let g = null, why = '';
        try { g = await this.host.readSet(f.path, { via: 'libredwg' }); } catch (e) { why = e?.message || String(e); } finally { conv(); }
        if (g?.bytes) {
          g.converted = { ...(g.converted || { from: 'dwg', by: 'libredwg' }), warnings: [`AlmostTakeoff's own DWG reader could not read it (${err.message.replace(/^AlmostTakeoff's own DWG reader could not read it \((.*)\)$/, '$1')}): LibreDWG converted it`, ...(g.converted?.warnings || [])] };
          await this.load(g, { keep: true, session: S, lead });
          return;
        }
        console.error(err);
        toast(`${f.name} could not be read: ${err.message}. LibreDWG could not convert it either (${why}).`, 'error');
        if (fresh && !S.result) await this.#dropTab(S);
        return;
      }
      console.error(err);
      toast(`${f.name} could not be read: ${err?.message || err}`, 'error');
      if (fresh && !S.result) await this.#dropTab(S); // (a tab opened for a set that could not be read goes again)
    } finally {
      if (S.readSignal === signal) S.loading = null;
      this.#tabs();
      this.ribbon.refresh();
      this.#status();
    }
  }

  /**
   * A building model (round 9: an IFC file, or a Revit file through the Revit reader): its duct is already exact, so
   * there is nothing to check row by row — the window lists its levels with what each has, and sends a level to
   * AlmostCAD TAKEOFF (it builds it in 3D and runs its checks there) or to AlmostCAM, or saves its CSV.
   */
  async loadModel(f) {
    const done = this.busy(`Opening ${f.name}…`);
    let read;
    try {
      read = await readModelFile(f, { rvtRead: (bytes) => rvtRead(bytes, { root: new URL('../', document.baseURI).href }), onPhase: (t) => done.text(t) });
    } catch (err) {
      done();
      toast(`${f.name} could not be read: ${err?.message || err}`, 'error');
      return;
    } finally { this.ribbon.refresh(); }
    done();
    read.path = f.path;
    this.host.addRecent?.(f.path, { model: true }).catch?.(() => {});
    const levels = read.storeys.map((lv) => ({ lv, t: modelTakeoff(read, lv.id) }));
    // (round 9 #82) the picked level drawn from above under the list: a click on its row draws it
    const plan = h('div.tk-model-plan');
    const legend = h('div.tk-model-legend');
    const trs = [];
    const show = (L) => {
      plan.replaceChildren(modelPlan(L.t));
      legend.replaceChildren(...modelLegend(L.t));
      for (const tr of trs) tr.classList.toggle('selected', tr.level === L);
    };
    const row = (L) => {
      const { lv, t } = L;
      const tr = h('tr', { title: `Draw ${lv.name} below`, onclick: (e) => { if (!e.target.closest('button')) show(L); } },
        h('td', null, lv.kind ? `${lv.name} (${lv.kind.toLowerCase()})` : lv.name), h('td.num', null, fmt(t.runs.length)), h('td.num', null, fmt(t.terminals.length)), h('td.num', null, fmt(t.vavs.length)), h('td.num', null, fmt(t.units.length)),
        h('td', null,
          h('button.jp-btn', { onclick: () => this.sendModel(read, t, 'jdcad') }, 'To AlmostCAD'), ' ',
          h('button.jp-btn', { onclick: () => this.sendModel(read, t, 'jductcam') }, 'To AlmostCAM'), ' ',
          h('button.jp-btn', { onclick: () => this.sendModel(read, t, 'csv') }, 'CSV')));
      tr.level = L;
      trs.push(tr);
      return tr;
    };
    // (0.101.0) the ducts the .rvt reader wrote as boxes, the whole model's: how many came in at their own size, how
    // many from their box only, in the first line; each level's own words of it in the notes, with the level's name when
    // more than one level has them (a line's name, SA-1, is its level's)
    const rc = rvtCounts(read.model.elements.filter((e) => e.kind === 'segment'), read.model.elements);
    const named = levels.filter(({ t }) => t.ifc?.revit).length > 1;
    const flags = [...new Set(levels.flatMap(({ lv, t }) => {
      const own = new Set(t.ifc?.revit ? rvtWords(t.ifc.revit) : []);
      return t.flags.map((x) => (named && own.has(x) && x !== RVT_FITTINGS ? `${lv.name}: ${x}` : x));
    }))];
    const body = h('div.jp-form',
      h('p', null, `Read from the ${read.from === 'rvt' ? 'Revit file' : `IFC model${SCHEMA_WORD[String(read.model.schema).toUpperCase()] ? ` (${SCHEMA_WORD[String(read.model.schema).toUpperCase()]})` : ''}`}: the duct of each level put together into a takeoff${rc ? ` (${rvtLine(rc)})` : ''}. Send a level to AlmostCAD to build it in 3D and check it there.`),
      h('table.tk-model', null, h('thead', null, h('tr', null, ...['Level', 'Duct lines', 'Air devices', 'VAV boxes', 'Units', ''].map((x) => h('th', null, x)))), h('tbody', null, ...levels.map(row))),
      plan, legend,
      flags.length ? h('ul.tk-model-notes', null, ...flags.map((x) => h('li', null, x))) : null);
    show(levels.find(({ t }) => t.runs.length) || levels[0]);
    await dialog({
      title: `Building Model - ${f.name}`, width: 900,
      body,
      buttons: [{ label: 'Close', value: true, primary: true }],
    });
  }

  /** Send a level of a building model on: to AlmostCAD TAKEOFF, to AlmostCAM, or as a CSV. */
  async sendModel(read, t, to) {
    const name = t.job;
    if (to === 'jdcad') {
      const done = this.busy('Sending to AlmostCAD TAKEOFF…');
      try {
        const r = await this.host.sendTakeoff({ setPath: read.path || '', name, json: t });
        done();
        if (r?.ok === false) toast(`AlmostCAD could not open it: ${r.error || 'no answer'}`, 'error');
        else toast(`Sent to AlmostCAD TAKEOFF: ${countWords(t.runs.length, 'duct line')}, ${countWords(t.terminals.length, 'air device')}`);
      } catch (err) { done(); toast(`Not sent to AlmostCAD: ${err.message}`, 'error'); }
      return;
    }
    if (to === 'jductcam') {
      const done = this.busy('Making the AlmostCAM job…');
      try {
        let std = {};
        try { std = takeoffStandards(await this.host.takeoffStd()); } catch { std = takeoffStandards({}); }
        const doc = jductcamItems(t, { standards: std });
        if (!doc.items?.length) { done(); toast(`Nothing to cut in ${name}`, 'error'); return; }
        done.text('Sending to AlmostCAM…');
        const r = await this.host.sendJductcam({ name, doc, setPath: read.path || '' });
        done();
        if (r?.ok) toast(`Sent to AlmostCAM as job "${r.name}": ${fmt(r.items_ok)} of ${countWords(r.items_total, 'piece')} read`);
        else toast(`AlmostCAM did not take it (${r?.error || 'no answer'})${r?.file ? `: the job is saved as ${basename(r.file)}` : ''}`, 'error');
      } catch (err) { done(); toast(`Not sent to AlmostCAM: ${err.message}`, 'error'); }
      return;
    }
    const csv = modelCsv(t);
    try {
      const p = await this.host.exportFile({ defaultName: `${name} takeoff.csv`, data: `\uFEFF${csv}`, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }], setPath: '' });
      if (p) toast(`Takeoff CSV saved: ${p}`);
    } catch (err) { toast(`The CSV was not saved: ${err.message}`, 'error'); }
  }

  // ───────────────────────────── what is on show ─────────────────────────────

  list() {
    return this.listId ? this.model?.listOf.get(this.listId) || null : null;
  }

  row() {
    return this.rowId ? this.model?.byId.get(this.rowId) || null : null;
  }

  /** Shows sheet `n` in the centre (its own list when the one on show has nothing on it). */
  async pickSheet(n) {
    if (!this.model) return;
    const l = this.list();
    if (!l || !l.rows.some((r) => r.page === n)) {
      // a list with rows on this sheet: its schedules first, then the plan lists
      const other = this.model.lists.find((x) => x.group === 'schedules' && x.page === n) || this.model.lists.find((x) => x.rows.some((r) => r.page === n));
      if (other) {
        this.listId = other.id;
        this.aiOnly = false;
        this.rowId = null;
        this.left.refresh();
        this.right.refresh();
      }
    }
    if (this.row()?.page !== n) { this.rowId = null; this.right.showRow(); }
    await this.#showSheet(n, this.list()?.page === n && this.list().group === 'schedules' ? this.list().box : null);
    this.ribbon.refresh();
  }

  async #showSheet(n, ctx = null, { force = false } = {}) {
    const S0 = this.cur; // (another tab may come up while the sheet is drawn: what is drawn belongs to S0)
    const doc = this.result?.set?.doc;
    if (!doc) return;
    const changed = force || this.sheetN !== n;
    this.sheetN = n;
    this.left.markSheet();
    // the sheet by layers when that is on and this is a plan sheet (sorted the first time it shows, kept after)
    let ld = null;
    if (this.layersState().on) {
      try { ld = await this.layersFor(n); } catch (err) { console.error(err); toast(`The sheet could not be sorted into layers: ${err?.message || err}`, 'error'); ld = null; }
    }
    if (this.sheetN !== n || this.cur !== S0) return;
    // (engine 1.20: shown the way the engine read it - a sheet drawn turned on its page, upright)
    const rotation = this.result.sheets?.[n - 1]?.frame?.rotate;
    if (changed || (rotation !== undefined && rotation !== this.view.rot)) await this.view.show(doc, n, { layered: ld, rotation }); else if (this.view.layered !== ld) this.view.setLayered(ld);
    if (this.cur !== S0) return;
    // (a list over several sheets puts the sheet showing's rows first)
    if (changed) { this.layers.ident = null; this.left.refresh(); if ((this.list()?.sheets?.length || 0) > 1) this.right.refresh(); }
    this.#caption();
    this.#marks();
    if (ctx) this.view.reveal(ctx, ctx, { force: changed });
    this.#status();
  }

  /** Shows list `id` on the right (pick: a row of it to pick). */
  async showList(id, { pick = null, aiOnly = false } = {}) {
    const l = this.model?.listOf.get(id);
    if (!l) return;
    this.listId = id;
    this.aiOnly = !!aiOnly; // (0.87.0) only what AI control did
    this.rowId = null;
    this.left.refresh();
    this.right.refresh();
    if (pick) await this.pickRow(pick);
    // (round 7) a plan list stays on the sheet showing when it has rows there (its rows first): Duct runs picked while
    // looking at one plan went to another sheet's
    else if (l.group !== 'schedules' && this.sheetN != null && l.rows.some((r) => r.page === this.sheetN)) await this.#showSheet(this.sheetN);
    else if (l.page != null) await this.#showSheet(l.page, l.group === 'schedules' ? l.box : null);
    this.ribbon.refresh();
  }

  /** Picks a row: its sheet shows with the row outlined (zoom: zoomed to it). */
  async pickRow(id, { zoom = false, reveal = true } = {}) {
    const row = this.model?.byId.get(id);
    if (!row) return;
    if (row.list !== this.listId) {
      this.listId = row.list;
      this.aiOnly = false;
      this.rowId = id;
      this.left.refresh();
      this.right.refresh();
    } else {
      this.rowId = id;
      this.right.showRow();
    }
    // (a change on a sheet only the earlier set has: no page of this set to show)
    if (row.page == null) { this.ribbon.refresh(); return; }
    await this.#showSheet(row.page);
    if (reveal && row.box) this.view.reveal(row.box, this.#ctxOf(row), { force: zoom });
    this.ribbon.refresh();
  }

  clearRow() {
    this.rowId = null;
    this.right.showRow();
    this.#caption();
    this.#marks();
    this.ribbon.refresh();
  }

  /** The row above / below the picked one in the list as it shows. */
  stepRow(d) {
    const order = this.right.order;
    if (!order.length) return;
    const i = order.findIndex((r) => r.id === this.rowId);
    const last = order.length - 1;
    // ±Infinity: the first / last row (Home, End)
    const next = order[!Number.isFinite(d) ? (d > 0 ? last : 0) : i < 0 ? (d > 0 ? 0 : last) : Math.max(0, Math.min(last, i + d))];
    if (next && next.id !== this.rowId) this.pickRow(next.id);
  }

  /** What to see round a row when it is brought into view (sheet points). */
  #ctxOf(row) {
    const b = row.box;
    if (!b) return null;
    const l = this.model.listOf.get(row.list);
    if (l?.group === 'schedules' && l.box) {
      // a schedule row: the table across, a few rows up and down
      const rh = Math.max(4, b[3] - b[1]);
      return [l.box[0], Math.max(l.box[1], b[1] - 8 * rh), l.box[2], Math.min(l.box[3], b[3] + 8 * rh)];
    }
    if (isGlyphRow(row)) { const s = Math.max(b[2] - b[0], b[3] - b[1]) * 14; return [b[0] - s, b[1] - s, b[2] + s, b[3] + s]; }
    const ppf = this.result.plans[row.plan]?.ptPerFt || 9;
    const m = (row.list === 'runs' ? 6 : 14) * ppf;
    return [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
  }

  /** The caption chip: the sheet, and what is outlined on it. */
  #caption() {
    if (!this.model || !this.sheetN) { this.view.setCaption(''); return; }
    const s = this.model.sheets.find((x) => x.n === this.sheetN);
    const row = this.row();
    const l = this.list();
    let what = s?.title || '';
    const id = this.layers.ident;
    const hitWords = id && id.page === this.sheetN && id.hit ? `${layerLabel(id.hit.cls)}${id.symbol ? `: ${id.symbol}` : ''} (${id.hit.kind === 'word' ? 'a word' : 'a line'}; right-click to mark it)` : '';
    if (row && row.page === this.sheetN) what = `${row.label} outlined${hitWords ? ` · ${hitWords}` : ''}`;
    else if (hitWords) what = hitWords;
    else if (l && l.group === 'schedules' && l.page === this.sheetN) what = `${l.title}: pick a row to outline it`;
    this.view.setCaption(`${s?.number || `p. ${this.sheetN}`}${what ? ` · ${what}` : ''}`);
  }

  /** The marks on the sheet: the schedule on show, the picked row (and a run's line). */
  #marks() {
    // (0.68.0) the plans marked on this sheet first (each box with its name and scale), the picked row over them
    const marks = this.sheetPlansOf(this.sheetN).map((m) => ({ box: m.box, cls: 'jp-sn-box title tk-planbox', page: this.sheetN, label: `${m.title} · ${m.scale}` }));
    const l = this.list();
    if (l?.group === 'schedules' && l.box && l.page === this.sheetN) marks.push({ box: l.box, cls: 'jp-sn-box title', page: l.page });
    const r = this.row();
    // a run: its centreline (its box would only trace its own outer legs); anything else: its box
    if (r && r.page === this.sheetN) marks.push(r.line ? { line: r.line, page: r.page } : { box: r.box, cls: 'jp-sn-box num', page: r.page });
    // the line or word identified by a click in the layers (its box)
    const id = this.layers.ident;
    if (id && id.page === this.sheetN && id.box) marks.push({ box: id.box, cls: 'jp-sn-box title', page: id.page });
    this.view.setMarks(marks);
    this.#caption();
  }

  /** A click on the sheet: the row read there (the list on show first, then the smallest). */
  pickAt(n, x, y) {
    if (!this.model) return;
    const tol = Math.max(1.5, 6 / (this.view.z || 1));
    const near = (r) => {
      if (r.page !== n || !r.box) return false;
      if (r.line && r.line.length > 1) {
        for (let i = 0; i + 1 < r.line.length; i++) {
          const [ax, ay] = r.line[i], [bx, by] = r.line[i + 1];
          const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
          if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= tol * 2) return true;
        }
        return false;
      }
      return x >= r.box[0] - tol && x <= r.box[2] + tol && y >= r.box[1] - tol && y <= r.box[3] + tol;
    };
    const hits = [];
    for (const l of this.model.lists) for (const r of l.rows) if (near(r)) hits.push(r);
    const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
    hits.sort((a, b) => (a.list === this.listId ? 0 : 1) - (b.list === this.listId ? 0 : 1) || area(a.box) - area(b.box));
    if (hits[0]) this.pickRow(hits[0].id, { reveal: false });
    else if (this.rowId) this.clearRow();
    this.identifyAt(n, x, y);
  }

  // ───────────────────────────── layers ─────────────────────────────

  /** The layers' state in the review: { on, colour, hidden: [ids], marks: { page: [{ k: 'p' | 'w', i, c }] } }. */
  layersState() {
    if (!this.review) return { on: false, colour: false, hidden: [], marks: {} };
    if (!this.review.layers) this.review.layers = { on: false, colour: false, hidden: [], marks: {} };
    return this.review.layers;
  }

  /** The sheet sorted into layers, when it was (layersFor sorts it): { pg, words, cls, classes, tier, hidden, colour } or null. */
  layeredOf(n) {
    return this.layers.cache.get(n) || null;
  }

  /**
   * Sorts plan sheet `n` into its layers (once; kept for the last few sheets): the page read again (its reading went
   * when the lists were built), classified against what the engine read on it and the marks the reviewer made.
   * -> the layered page, or null (not a plan sheet).
   */
  async layersFor(n) {
    const R = this.result;
    if (!R) return null;
    const plans = R.plans.filter((p) => p.page === n);
    if (!plans.length) return null;
    const had = this.layers.cache.get(n);
    if (had) return had;
    const busy = this.layers.busy.get(n);
    if (busy) return busy;
    const work = (async () => {
      const done = this.busy('Sorting the sheet into layers…');
      try {
        await breathe();
        const page = await R.set.page(n);
        const designs = plans.map((p) => designTakeoff(R, p));
        const ocg = await R.set.layers();
        const L = classifyPage(page, { plans, designs, ocg, schedules: R.schedules });
        if (this.result !== R) return null; // another set opened meanwhile: this sorting is nobody's
        const st = this.layersState();
        const ld = { n, pg: page.pg, words: page.words, cls: { paths: L.paths, words: L.words, glyphs: L.glyphs }, boxes: L.boxes, classes: L.classes, tier: L.tier, symbols: L.symbols || [], hidden: new Set(st.hidden), colour: !!st.colour, read: { paths: L.paths.slice(), words: L.words.slice() } };
        this.#applyLayerMarks(ld);
        R.set.forget(n);
        this.layers.cache.set(n, ld);
        while (this.layers.cache.size > 3) this.layers.cache.delete(this.layers.cache.keys().next().value);
        return ld;
      } finally {
        done();
        if (this.layers.busy.get(n) === work) this.layers.busy.delete(n);
        this.ribbon.refresh();
      }
    })();
    this.layers.busy.set(n, work);
    return work;
  }

  /** The reviewer's marks (a line or word put in another layer) laid over the engine's classes, and the counts redone. */
  #applyLayerMarks(ld) {
    const marks = this.layersState().marks?.[ld.n] || [];
    ld.cls.paths.set(ld.read.paths);
    ld.cls.words.set(ld.read.words);
    for (const m of marks) {
      const ci = LAYER_INDEX.get(m.c);
      if (ci == null) continue;
      // (a mark names its line or word by its index AND what it was - a word's text, a line's place: a page read
      // anew with its words in another order does not put the mark on the wrong one)
      if (m.fp && this.#layerFp(ld, { kind: m.k === 'w' ? 'word' : 'path', i: m.i }) !== m.fp) continue;
      if (m.k === 'p' && m.i < ld.cls.paths.length) ld.cls.paths[m.i] = ci;
      if (m.k === 'w' && m.i < ld.cls.words.length) ld.cls.words[m.i] = ci;
    }
    const counts = new Map();
    for (const ci of ld.cls.paths) counts.set(ci, (counts.get(ci) || 0) + 1);
    for (const ci of ld.cls.words) counts.set(ci, (counts.get(ci) || 0) + 1);
    for (let i = 0; i < (ld.pg.images || []).length; i++) counts.set(LAYER_INDEX.get('image'), (counts.get(LAYER_INDEX.get('image')) || 0) + 1);
    const classes = LAYERS.map(([id, label, parent], ci) => ({ id, label, parent, n: counts.get(ci) || 0 }));
    for (const c of classes) if (c.parent) classes.find((q) => q.id === c.parent).n += c.n;
    ld.classes = classes.filter((c) => c.n > 0 || !c.parent);
    ld.marked = marks.length;
  }

  /** Show as layers on or off (kept in the review). */
  async setLayersOn(on) {
    const st = this.layersState();
    st.on = !!on;
    if (!on) { this.layers.ident = null; this.left.markLayer(null); }
    this.#saveSoon(this.cur, { quiet: true });
    this.left.refresh();
    if (this.sheetN) await this.#showSheet(this.sheetN);
    this.left.refresh();
  }

  /** Color by layer on or off. */
  setLayersColour(colour) {
    const st = this.layersState();
    st.colour = !!colour;
    for (const ld of this.layers.cache.values()) ld.colour = st.colour;
    this.#saveSoon(this.cur, { quiet: true });
    this.#redrawLayers();
    this.left.refresh();
  }

  /** Hides (or shows) layer `id` on every sheet (null: every layer shown again). */
  setLayerHidden(id, hidden) {
    const st = this.layersState();
    const set = new Set(st.hidden);
    if (id == null) set.clear();
    else if (hidden) set.add(id);
    else { set.delete(id); let q = layerParent(id); while (q) { set.delete(q); q = layerParent(q); } }
    st.hidden = [...set];
    for (const ld of this.layers.cache.values()) ld.hidden = new Set(set);
    this.#saveSoon(this.cur, { quiet: true });
    this.#redrawLayers();
    this.left.refresh();
  }

  #redrawLayers() {
    const ld = this.layeredOf(this.sheetN);
    if (this.layersState().on && ld && this.view.layered === ld) this.view.setLayered(ld);
  }

  /** A click on the sheet with layers on: what is drawn there is named (the caption) and marked in the layers list. */
  identifyAt(n, x, y) {
    const ld = this.layersState().on ? this.layeredOf(n) : null;
    const was = this.layers.ident;
    if (!ld) { if (was) { this.layers.ident = null; this.left.markLayer(null); this.#marks(); } return; }
    const tol = Math.max(1.5, 5 / (this.view.z || 1));
    const hit = hitLayers(ld, x, y, tol);
    // a line of a legend symbol: named by the legend
    const sy = hit ? (ld.symbols || []).find((q) => x >= q.box[0] - 1 && x <= q.box[2] + 1 && y >= q.box[1] - 1 && y <= q.box[3] + 1) : null;
    this.layers.ident = hit ? { page: n, hit, box: this.#hitBox(ld, hit), symbol: sy ? sy.name : null } : null;
    this.left.markLayer(hit ? hit.cls : null);
    this.#marks();
  }

  /** What a marked line or word is, apart from its index: a word's text and place, a line's place (rounded). */
  #layerFp(ld, hit) {
    if (hit.kind === 'word') { const w = ld.words[hit.i]; return w ? `${w.t}@${Math.round(w.cx)},${Math.round(w.cy)}` : ''; }
    const b = hit.i < ld.pg.paths.length ? this.#hitBox(ld, hit) : null;
    return b ? b.map((v) => Math.round(v)).join(',') : '';
  }

  /** The box round a hit line or word (sheet points). */
  #hitBox(ld, hit) {
    if (hit.kind === 'word') { const w = ld.words[hit.i]; return [w.x0, Math.min(w.y0, w.y1), w.x1, Math.max(w.y0, w.y1)]; }
    const p = ld.pg.paths[hit.i];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = p.s; k < p.s + p.n; k++) { const s = ld.pg.segs[k]; x0 = Math.min(x0, s.x1, s.x2); x1 = Math.max(x1, s.x1, s.x2); y0 = Math.min(y0, s.y1, s.y2); y1 = Math.max(y1, s.y1, s.y2); }
    for (let k = p.c0; k < p.c0 + p.nc; k++) { const q = ld.pg.curves[k].q; for (let j = 0; j < 8; j += 2) { x0 = Math.min(x0, q[j]); x1 = Math.max(x1, q[j]); y0 = Math.min(y0, q[j + 1]); y1 = Math.max(y1, q[j + 1]); } }
    return x0 === Infinity ? null : [x0, y0, x1, y1];
  }

  /** A right click on the sheet with layers on: hide the layer under the cursor, or mark the line or word as another. */
  menuAt(n, x, y, cx, cy) {
    if (!this.model) return;
    // (0.68.0) a plan marked here: changed or taken away; anywhere: a plan marked here
    const planItems = [
      ...this.sheetPlansOf(n).map((m, i) => ({ m, i })).filter(({ m }) => x >= m.box[0] && x <= m.box[2] && y >= m.box[1] && y <= m.box[3]).flatMap(({ m, i }) => [
        { label: `Change "${m.title}"…`, run: () => this.markPlan(n, m.box, { at: i }) },
        { label: `Stop Reading "${m.title}"`, run: () => this.unmarkPlan(n, i) },
      ]),
      { label: 'Read a Duct Plan Here…', icon: 'tk-plan', run: () => this.readPlanStart(n) },
    ];
    const ld = this.layersState().on ? this.layeredOf(n) : null;
    if (!ld) { popupMenu(planItems, cx, cy, { minWidth: 220 }); return; }
    this.identifyAt(n, x, y);
    const hit = this.layers.ident?.hit;
    if (!hit) { popupMenu(planItems, cx, cy, { minWidth: 220 }); return; }
    // Mark As…: the top-level layers, each parent opening its children (a list of fifty would run off the screen)
    const item = (id, label) => ({ label, checked: hit.cls === id, run: () => this.markLayer(n, hit, id) });
    const sub = [];
    for (const [id, label, parent] of LAYERS) {
      if (id === 'other' || parent) continue;
      const kids = LAYERS.filter((l) => l[2] === id);
      sub.push(kids.length ? { label, sub: kids.map(([kid, kl]) => item(kid, kl)) } : item(id, label));
    }
    popupMenu([
      { header: `${layerLabel(hit.cls)} · ${hit.kind === 'word' ? 'a word' : 'a line'}` },
      { label: `Hide ${layerLabel(hit.cls)}`, icon: 'eye-off', run: () => this.setLayerHidden(hit.cls, true) },
      { label: 'Mark As…', sub },
      '-',
      { label: 'Show All Layers', run: () => this.setLayerHidden(null, false) },
      '-',
      ...planItems,
    ], cx, cy, { minWidth: 220 });
  }

  // ───────────────────────────── plans marked by hand (0.68.0) ─────────────────────────────

  /**
   * The sheet Read a Duct Plan starts on: the one on show when it is a plan sheet or a plan of it was read or could
   * have been, else the first sheet whose plan was not read (its reason said in the sheet list).
   */
  planSheet() {
    const sheets = this.model?.sheets || [];
    const cur = sheets.find((s) => s.n === this.sheetN);
    if (cur && (cur.planWhy || cur.kind === 'plan' || this.result?.plans?.some((p) => p.page === cur.n))) return cur.n;
    return (sheets.find((s) => s.planWhy) || cur || sheets[0])?.n || 1;
  }

  /** The plans marked on sheet n (kept in the review): [{ box, ptPerFt, scale, title, t }]. */
  sheetPlansOf(n) {
    return this.review?.sheetPlans?.[n] || [];
  }

  /**
   * (0.68.0: a one-sheet set, its text drawn as lines, read nothing) Read a Duct Plan: sheet n
   * shown, a box dragged round the plan on it, then its name and scale - read as a duct plan at that scale, whatever its
   * title and the words OCR read say. Kept in the review: Read Again and the next opening read it the same.
   */
  async readPlanStart(n = this.sheetN || 1) {
    if (!this.model) return;
    if (this.sheetN !== n) await this.pickSheet(n);
    if (this.rowId) this.clearRow();
    this.view.fit();
    const s = this.model.sheets.find((x) => x.n === n);
    this.view.startBox({
      hint: `${s?.number || `p. ${n}`} · Drag a box around the duct plan (its drawing, not the title block) · Esc cancels`,
      onDone: (box) => this.markPlan(n, box),
    });
  }

  /** A plan's box on sheet n named and scaled (at: the plan marked there before, changed). */
  async markPlan(n, box, { at = -1 } = {}) {
    const s = this.result?.sheets?.[n - 1];
    const tall = box[3] - box[1];
    const inBox = (s?.views || []).filter((v) => !v.manual && v.tx >= box[0] && v.tx <= box[2] && v.ty >= box[1] - 0.15 * tall && v.ty <= box[3]);
    const named = inBox.find((v) => titledAsPlan(v.title)) || inBox.find((v) => v.ptPerFt) || null;
    const old = at >= 0 ? this.sheetPlansOf(n)[at] || null : null;
    const scaled = inBox.find((v) => v.ptPerFt) || null;
    const number = s?.number || `p. ${n}`;
    const got = await readPlanDialog({
      sheet: number, title: old?.title || named?.title || s?.title || 'Plan', ptPerFt: old?.ptPerFt || scaled?.ptPerFt || 9,
      read: scaled?.scale || '', change: !!old,
    });
    if (!got) return;
    const list = this.sheetPlansOf(n).slice();
    const entry = { box: (old ? old.box : box).map((v) => Math.round(v * 100) / 100), ptPerFt: got.ptPerFt, scale: got.scale, title: got.title, t: new Date().toISOString() };
    if (old) list[at] = entry; else list.push(entry);
    await this.#setSheetPlans(n, list, `${got.title} on ${number} read as a duct plan at ${got.scale}`);
  }

  /** The plan marked `at` on sheet n taken away: the sheet is read as the engine reads it. */
  async unmarkPlan(n, at) {
    const list = this.sheetPlansOf(n).slice();
    const [gone] = list.splice(at, 1);
    if (!gone) return;
    const number = this.model?.sheets.find((x) => x.n === n)?.number || `p. ${n}`;
    await this.#setSheetPlans(n, list, `${gone.title} on ${number} is no longer read as you marked it`);
  }

  /** The plans marked on sheet n set, kept, and the set read again with them. */
  async #setSheetPlans(n, list, lead) {
    const S = this.cur;
    const sp = { ...(this.review?.sheetPlans || {}) };
    if (list.length) sp[n] = list; else delete sp[n];
    const next = { ...this.review };
    if (Object.keys(sp).length) next.sheetPlans = sp; else delete next.sheetPlans;
    this.#setReview(next);
    await S.saving;
    await this.readAgain({ lead, session: S });
  }

  /** The reviewer's word: the line or word `hit` on sheet `n` is of layer `cls` (kept in the review, the sheet drawn again). */
  markLayer(n, hit, cls) {
    const st = this.layersState();
    const k = hit.kind === 'word' ? 'w' : 'p';
    const list = (st.marks[n] || []).filter((m) => !(m.k === k && m.i === hit.i));
    const was = LAYER_IDS[(hit.kind === 'word' ? this.layeredOf(n)?.read.words : this.layeredOf(n)?.read.paths)?.[hit.i]] || null;
    if (cls !== was) list.push({ k, i: hit.i, c: cls, was, fp: this.layeredOf(n) ? this.#layerFp(this.layeredOf(n), hit) : '', t: new Date().toISOString() });
    st.marks = { ...st.marks, [n]: list };
    const ld = this.layeredOf(n);
    if (ld) { this.#applyLayerMarks(ld); if (this.layers.ident?.hit) this.layers.ident.hit.cls = cls; }
    this.#saveSoon();
    this.#redrawLayers();
    this.left.refresh();
    this.left.markLayer(cls);
    this.#caption();
    toast(`Marked as ${layerLabel(cls)}`);
  }

  // ───────────────────────────── the review ─────────────────────────────

  /** The review changed: kept on disk (soon), every place that shows it drawn again. */
  #setReview(next) {
    this.review = next;
    this.#saveSoon();
    this.recovery.bump();
    this.left.refresh();
    this.right.refresh();
    this.#marks();
    this.ribbon.refresh();
    this.#status();
  }

  /**
   * Keeps the review on disk at once (each change, in order): nothing is lost when the tab closes or the set is read
   * again right after a change. `saving` is the chain of writes (load waits for it). A change also counts as review work
   * not saved yet (quiet: a view setting that is not work, like Show as layers).
   */
  #saveSoon(S = this.cur, { quiet = false } = {}) {
    const key = S.reviewKey;
    const data = S.review;
    if (!key) return;
    S.saving = (S.saving || Promise.resolve()).then(async () => {
      try {
        await this.host.setReview(key, data);
        if (key === S.reviewKey) { S.savedAt = new Date(); if (this.cur === S) this.#status(); }
      } catch (err) {
        toast(`The review could not be saved: ${err.message}`, 'error');
      }
    });
  }


  // ───────────────────────────── the step bar (round 136) ─────────────────────────────

  /** Rows still to check, over every list. */
  #toCheckCount() {
    const S = this.cur;
    if (!S?.model) return 0;
    // (the bar refreshes with every ribbon refresh: counted again only when the model or the review is another)
    const c = S._stepCount;
    if (c && c.model === S.model && c.review === S.review) return c.n;
    let n = 0;
    for (const l of S.model.lists) n += countOf(l.rows, S.review).check;
    S._stepCount = { model: S.model, review: S.review, n };
    return n;
  }

  /** The sheets a send offers (with their devices and runs), each with whether the step bar has it picked. */
  pickChoices() {
    const S = this.cur;
    if (!S?.result || !S.review) return [];
    return withPicks(this.sendChoices(), S.review.sendPicks);
  }

  /** The same sheets without their counts (the bar needs how many, not what is on them: no designs are built for every ribbon refresh). */
  #pickGroups() {
    const S = this.cur;
    if (!S?.result || !S.review) return [];
    if (S._stepGroups?.result !== S.result) S._stepGroups = { result: S.result, groups: sheetGroups(S.result.plans).map((g, i) => ({ i, plans: g.plans, sheet: g.sheet })) };
    return withPicks(S._stepGroups.groups, S.review.sendPicks);
  }

  /** The step bar's state now (steps.js). */
  stepsNow() {
    const S = this.cur;
    const reading = S?.readBusy ? String(S.progress || S.readBusy.label?.textContent || 'Reading…').trim() : '';
    return stepState({
      hasSet: !!S?.model, reading, setName: S?.set?.name || '', toCheck: this.#toCheckCount(), sheets: this.#pickGroups(),
      desktop: true, busy: !!this._busy,
    });
  }

  /**
   * The bar over the work area: 1 Open set - 2 Check rows (n left) - 3 Pick sheets - 4 Send to: [3D takeoff in AlmostCAD]
   * [Auto shop drawing]. Built once; refresh() changes the words and marks in place (a focused button keeps its focus).
   */
  #stepBar() {
    const mk = (cmd, id) => {
      const c = this.commands[cmd];
      const text = h('span.tk-step-text');
      const b = h('button.jp-btn.small', { type: 'button', dataset: { cmd }, onclick: () => { if (b.getAttribute('aria-disabled') === 'true') toast(b.dataset.why || 'Not available yet', 'error'); else this.run(cmd); } }, ico(c.icon, 'tk-step-ico'), text);
      return { cmd, id, b, text };
    };
    const bs = { open: mk('step-open', 'open'), check: mk('step-check', 'check'), pick: mk('step-pick', 'pick'), takeoff: mk('step-takeoff', 'send'), shop: mk('step-shop', 'send') };
    const mark = (n) => h('span.tk-step-n', { 'aria-hidden': 'true' }, h('i.jd-dot'), String(n));
    const notes = {}, states = {}, lines = {};
    for (const id of STEP_IDS) {
      notes[id] = h('span.tk-step-note', { id: `tk-step-note-${id}` });
      states[id] = h('span.tk-step-state');
      lines[id] = h('span.tk-step-line', states[id], notes[id]);
    }
    const li = (id, n, ...kids) => h('li.tk-step', { dataset: { step: id } }, n > 1 ? h('span.jp-st-sep', { 'aria-hidden': 'true' }) : null, h('div.tk-step-body', mark(n), h('span.tk-step-btns', ...kids), lines[id]));
    const lis = {
      open: li('open', 1, bs.open.b),
      check: li('check', 2, bs.check.b),
      pick: li('pick', 3, bs.pick.b),
      send: li('send', 4, h('span.tk-step-to', 'Send to:'), bs.takeoff.b, bs.shop.b),
    };
    const el = h('div.jp-steps.tk-steps', { role: 'group', 'aria-label': 'Steps from opening a set to sending it' }, h('ol.tk-steps-list', STEP_IDS.map((id) => lis[id])));
    const WORD = { done: 'done', current: 'current step', waiting: 'not yet' };
    const SHOW = { done: 'Done', current: 'Current', waiting: 'Not yet' };
    const refresh = () => {
      const st = this.stepsNow();
      for (const step of st.steps) {
        const li = lis[step.id];
        li.dataset.state = step.state;
        if (step.state === 'current') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
        li.querySelector('.jd-dot').className = `jd-dot${step.state === 'done' ? ' on' : step.state === 'current' ? ' busy' : ''}`;
        const note = notes[step.id];
        const held = this._busy && step.enabled ? 'AlmostTakeoff is busy: wait for it to finish' : ''; // a send, Ask AI or sorting holds the page
        const noteText = held || step.note;
        note.textContent = noteText;
        note.title = noteText;
        note.className = `tk-step-note${step.id === 'send' && st.sendAnyway && step.enabled && !held ? ' tk-warn' : ''}`;
        states[step.id].textContent = SHOW[step.state];
        const mine = step.id === 'send' ? [bs.takeoff, bs.shop] : [bs[step.id]];
        for (const b of mine) {
          const label = step.id === 'send' ? this.commands[b.cmd].short : step.label;
          b.text.textContent = label;
          const off = !step.enabled || this.#blocked(b.cmd);
          if (off) b.b.setAttribute('aria-disabled', 'true'); else b.b.removeAttribute('aria-disabled');
          b.b.dataset.why = held || step.why || step.note || '';
          b.b.setAttribute('aria-describedby', note.id);
          b.b.classList.toggle('primary', step.state === 'current' && step.enabled);
          b.b.title = `${this.commands[b.cmd].label}${step.why && !step.enabled ? ` (${step.why})` : ''}`;
          b.b.setAttribute('aria-label', step.id === 'send' ? `${label}, send to` : `${label}, ${WORD[step.state]}`);
        }
      }
    };
    return { el, refresh };
  }

  /** Step 3: the sheets to send (a box each), kept with the review. */
  async pickSheets() {
    const set = this.set;
    const choices = this.pickChoices();
    if (!choices.length) { toast('No plan view was read in this set: there is no sheet to pick', 'error'); return; }
    const v = await pickSheetsDialog(choices);
    if (!v || this.set !== set) return;
    await this.applyPicks(v);
  }

  /** Keeps the sheets picked (the first plan view of each) with the review. */
  async applyPicks(picks) {
    this.review = { ...this.review, sendPicks: picks };
    this.#saveSoon(this.cur, { quiet: true });
    this.ribbon.refresh();
  }

  /** The sheets picked (sheetChoices groups), in the set's order. */
  pickedGroups() {
    return this.pickChoices().filter((c) => c.picked);
  }

  /**
   * Step 4: the picked sheets go to AlmostCAD TAKEOFF - one takeoff each - and, for kind 'shop', each then gets its auto shop
   * drawing (AlmostCAD builds every item and makes the drawing, one Undo step). Rows still to check never block: they go
   * as not yet checked and the toast says how many. The sheets after the first open in designs of their own; the first
   * asks AlmostCAD's own question when a takeoff is open there (New Design / Replace It).
   */
  async sendPicked(kind) {
    const groups = this.pickedGroups();
    if (!groups.length) { toast('Pick at least one sheet first (step 3)', 'error'); return; }
    const left = this.#toCheckCount();
    const shop = kind === 'shop';
    let sent = 0, items = 0, shops = 0, last = null;
    for (let i = 0; i < groups.length; i++) {
      const x = await this.sendTakeoffFor(groups[i], { wait: true, newDesign: i > 0, shopDrawing: shop, text: shop ? 'Sending to AlmostCAD and making the shop drawing…' : '' });
      if (x.refused) { toast(x.refused, 'error'); break; }
      if (x.error) { toast(`Not sent to AlmostCAD: ${x.error}`, 'error'); break; }
      const r = x.r || {};
      if (r.ok === false) { toast(`AlmostCAD could not open it: ${r.error || 'no answer'}${r.file ? ` (saved as ${basename(r.file)})` : ''}`, 'error'); break; }
      if (r.cancelled) { toast(`${x.name} was not opened: the takeoff open in AlmostCAD stays`); break; }
      sent++; last = x; items += Number(r.items) || 0;
      if (r.shopDrawing) shops++;
    }
    if (!sent) return;
    const more = groups.length > sent ? ` (${sent} of ${groups.length} sheets: the rest were not sent)` : '';
    const what = sent === 1 ? last.name : `${sent} sheets`;
    const drawing = shop ? (shops ? `${shops === 1 ? ' and its shop drawing is made' : `; ${shops} shop drawings are made`}` : '; nothing was built to draw (a plan with no duct read), so no shop drawing') : '';
    toast(`Sent ${what} to AlmostCAD TAKEOFF${drawing}${more}${left ? `: ${leftWords(left)}` : ''}`);
  }

  /** The next row to check after the picked one (back: the one before), across the lists, round again at the end. */
  nextToCheck({ back = false } = {}) {
    if (!this.model) return;
    const order = [];
    for (const l of this.model.lists) {
      const rows = l.id === this.listId && this.right.order.length ? this.right.order : l.rows;
      for (const r of rows) order.push(r);
    }
    const isCheck = (r) => effective(r, this.review).status === 'check';
    const n = order.length;
    if (!order.some(isCheck)) {
      toast('Nothing left to check: every row was read right or checked');
      return;
    }
    let i = order.findIndex((r) => r.id === this.rowId);
    if (i < 0) {
      // from the start of the list on show
      const first = order.findIndex((r) => r.list === this.listId);
      i = first < 0 ? (back ? 0 : n - 1) : back ? first : first - 1;
    }
    for (let k = 1; k <= n; k++) {
      const r = order[(((i + (back ? -k : k)) % n) + n) % n];
      if (isCheck(r)) { this.pickRow(r.id); return; }
    }
  }

  /** Accept: the row as it reads is right. A row that was to check goes on to the next one. */
  async accept() {
    const row = this.row();
    if (!row) return;
    const e = effective(row, this.review);
    const was = e.status;
    let learned = '';
    if (isGlyphRow(row)) {
      // a character is learned, not accepted: Accept stands for the one typed (or the AI's), which it teaches
      const ch = String(e.cells.char || '').trim();
      if (!ch) { toast('A character is learned, not accepted: type the character it is (Edit, F2)', 'error'); return; }
      if (ch !== row.cells.char) {
        if (!(await this.#teach(row, ch, { quiet: true }))) return;
        learned = `"${ch}" learned: Read Again reads it on every sheet`;
      }
    }
    this.#setReview(setItem(this.review, row, { s: 'accepted', omit: false, by: null }));
    const more = was === 'check' && this.model.lists.some((l) => l.rows.some((r) => effective(r, this.review).status === 'check'));
    if (more) this.nextToCheck();
    // one toast: what was learned, and that the last row to check is done
    const last = was === 'check' && !more ? 'That was the last one to check' : '';
    if (learned || last) toast([learned, last].filter(Boolean).join('. '));
  }

  async edit() {
    const row = this.row();
    if (!row) return;
    const set = this.set;
    const v = await editRowDialog(this, row);
    if (!v || this.set !== set) return;
    if (v === 'reset') { this.resetRow(row.id); return; }
    if (v === 'forget') { await this.#forget(row); return; }
    if (isGlyphRow(row) && v.cells.char && !(await this.#teach(row, v.cells.char))) return;
    this.#setReview(setItem(this.review, row, { s: 'edited', cells: v.cells, omit: v.omit, ai: null, by: null }));
  }

  /** A glyph's character into the glyph library (for every set). quiet: the caller says so. -> whether it went in */
  async #teach(row, ch, { quiet = false } = {}) {
    try {
      await this.host.addGlyphs({ [row.key]: ch });
      if (!quiet) toast(`"${ch}" learned: Read Again reads it on every sheet`);
      return true;
    } catch (err) {
      toast(`The glyph library was not changed: ${err.message}`, 'error');
      return false;
    }
  }

  /** A character the glyph library read, taken out of it (taught wrong): the set is read again and shows it as not read. */
  async #forget(row) {
    const S = this.cur;
    try {
      await this.host.removeGlyphs([row.key]);
    } catch (err) {
      toast(`The glyph library was not changed: ${err.message}`, 'error');
      return;
    }
    // its rows forgotten in the review too (the character typed for it when it was not read, and this one)
    if (this.cur !== S) { if (!this.sets.byId(S.id)) return; await this.activate(S); }
    this.#setReview(clearItem(clearItem(this.review, { id: `g:${row.key}` }), { id: `gl:${row.key}` }));
    await this.readAgain({ lead: `"${row.cells.char}" forgotten`, session: S });
  }

  /** Back to the reading for a row (its edits and status forgotten). */
  resetRow(id) {
    const row = this.model?.byId.get(id);
    if (!row) return;
    this.#setReview(clearItem(this.review, row));
  }

  /**
   * The AI's values for a row, made safe: a system it names, and every other value only when it passes the checks a
   * value typed in Edit passes (a number where a number goes, a size that reads, a type on the schedule).
   * -> { cells, left: [why each value was left out] }
   */
  #aiCells(row, values) {
    const cells = {}, left = [];
    for (const f of row.fields) {
      let v = String(values?.[f.key] ?? '').trim();
      if (!v) continue;
      if (f.type === 'sys') { const s = systemOf(v); if (s) cells[f.key] = s; else left.push(`${f.label}: "${v}" is no system`); continue; }
      if (f.type === 'char') v = [...v].slice(0, 2).join('');
      const err = fieldError(f, v, row, { airTypes: this.result?.airTypes || null });
      if (err) left.push(err);
      else cells[f.key] = v;
    }
    return { cells, left };
  }

  /**
   * The AI servers as Ask AI and AI Fill see them: the models at the worker's server (the suite's Local AI settings,
   * else this tab's own Server… prompt), the text embedding models left out. -> { models, skipped, port, host, error }
   */
  async #aiServer() {
    let models = [], skipped = 0, port = this.prefs.aiPort || 1234, host = this.prefs.aiHost || '', error = '', model = '';
    try {
      const r = await this.host.aiModels();
      const all = r.models || [];
      models = all.filter((m) => !/embed/i.test(m.id)); // a text embedding model cannot read a picture: not offered
      skipped = all.length - models.length;
      port = r.port || port;
      host = r.host && r.host !== '127.0.0.1' ? r.host : '';
      model = r.model || '';
    } catch (err) { error = err.message; }
    return { models, skipped, port, host, error, model };
  }

  /** Ask AI > Server… / AI Fill > Server…: the worker's server, kept for every program (ai.json) and this tab. */
  async #aiServerPrompt(host, port) {
    const t = await promptBox('AI Server', "The port of LM Studio's server on this PC (Developer tab), or machine:port for a server on the shop's network (e.g. 192.168.1.20:1234)", host ? `${host}:${port}` : String(port));
    if (t == null) return false;
    const r = parseServer(t);
    if (r.error) { toast(r.error, 'error'); return false; }
    this.prefs.aiPort = r.port;
    this.prefs.aiHost = r.host;
    await this.savePrefs();
    try { await this.host.aiSetServer?.({ host: r.host, port: r.port }); } catch (err) { toast(err.message, 'error'); return false; }
    return true;
  }

  /**
   * One row asked of the worker: a picture of it on its sheet, its own question, and what the row reads now (the
   * engine's reading as corrected so far; a score passes the engine's reading alone, so the worker never sees the
   * person's answer). -> { values, sure, note } | null (no picture / no answer)
   */
  async #askRow(row, model, signal, cells = null) {
    await this.#showSheet(row.page);
    let pic = null;
    try { pic = await this.view.picture(row.box); } catch (err) { console.warn(err); }
    if (!pic) return null;
    const read = cells || effective(row, this.review).cells;
    const r = await Promise.race([this.host.aiAsk({ id: signal.id, model, messages: askMessages(row, read, defaultQuestion(row), pic.dataUrl), schema: answerSchema(row), maxTokens: 1500 }), signal.stopped]);
    const ans = r.answer && typeof r.answer === 'object' ? r.answer : null;
    if (!ans) return null;
    return { values: Object.fromEntries(row.fields.map((f) => [f.key, String(ans.values?.[f.key] ?? '').trim()])), sure: !!ans.sure, note: String(ans.note || ''), model: r.model || model };
  }

  /**
   * AI Fill: the worker reads every row still to check on the open sheet, one picture at a time, and fills what it
   * can (marked as from the AI: still to check until Accept) - or, Score: it is asked the rows the person corrected
   * by hand and its answers are scored against those corrections (the score kept with the Local AI settings).
   */
  async aiFill() {
    if (!this.model) return;
    if (!this.host.isDesktop) { toast('AI Fill needs the AlmostCAD desktop app (LM Studio on this PC)', 'error'); return; }
    const set = this.set;
    const sheet = this.sheetN;
    const toCheck = () => rowsToCheck(this.model, this.review).filter((r) => r.page === sheet && r.box);
    const corrected = () => { const out = []; for (const l of this.model.lists) for (const r of l.rows) { const it = this.review.items?.[r.id]; if (it && it.s === 'edited' && !it.ai && it.cells && Object.keys(it.cells).length && r.box) out.push([r, it.cells]); } return out; };
    for (;;) {
      const sv = await this.#aiServer();
      const model = (sv.models.find((m) => m.id === sv.model) || sv.models.find((m) => m.id === this.prefs.aiModel) || sv.models[0] || {}).id || '';
      const sheetName = this.model.sheets.find((x) => x.n === sheet);
      const v = await aiFillDialog(this, { toCheck: toCheck().length, corrected: corrected().length, sheet: sheetName ? sheetName.number || `p. ${sheet}` : '', models: sv.models, model, host: sv.host, port: sv.port, error: sv.error, skipped: sv.skipped });
      if (!v || this.set !== set) return;
      if (v.port) { await this.#aiServerPrompt(sv.host, sv.port); continue; }
      const picked = (v.fill || v.score).model;
      if (!picked) { toast('Load a model in LM Studio first', 'error'); continue; }
      if (this.prefs.aiModel !== picked) { this.prefs.aiModel = picked; this.savePrefs(); }
      const id = `fill-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      let stop;
      const stopped = new Promise((_, reject) => { stop = () => { this.host.aiCancel?.(id).catch?.(() => {}); reject(Object.assign(new Error('stopped'), { stopped: true })); }; });
      stopped.catch(() => {});
      const signal = { id, stopped };
      const done = this.busy(v.fill ? 'AI Fill…' : 'Scoring…', { stop: () => stop() });
      let scored = null;
      try {
        if (v.fill) await this.#aiFillRows(toCheck(), picked, signal, done);
        else scored = await this.#aiScoreRows(corrected(), picked, signal, done);
      } catch (err) {
        if (err.stopped) toast(v.fill ? 'AI Fill stopped: the rows done so far are kept' : 'Scoring stopped');
        else toast(`AI Fill could not go on: ${err.message}`, 'error');
      } finally {
        done();
      }
      // the score went through every sheet: back to the one that was open
      if (!v.fill && this.set === set && this.sheetN !== sheet) await this.#showSheet(sheet);
      if (scored) await this.#aiScoreDialog(scored);
      return;
    }
  }

  async #aiFillRows(rows, model, signal, done) {
    let filled = 0, blank = 0, skipped = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      done.text(`AI Fill: ${row.label} (${i + 1} of ${rows.length})…`);
      const a = await this.#askRow(row, model, signal);
      if (!a) { skipped++; continue; }
      const { cells, left } = this.#aiCells(row, a.values);
      if (left.length) console.warn('[ai fill]', row.label, left.join('; ')); // a value that does not read is left out
      if (!Object.keys(cells).length) { blank++; continue; }
      this.#setReview(setItem(this.review, row, { s: 'edited', cells, omit: false, ai: { model: a.model, at: new Date().toISOString() }, by: null }));
      filled++;
    }
    const rest = [blank ? `${blank} left blank` : '', skipped ? `${skipped} skipped (no picture or no answer)` : ''].filter(Boolean);
    if (filled) toast(`Filled ${countWords(filled, 'row')}${rest.length ? `, ${rest.join(', ')}` : ''}: check them, then Accept`);
    else toast(`Nothing filled: ${rest.join(', ') || 'no rows'}`, 'error');
  }

  async #aiScoreRows(pairs, model, signal, done) {
    const total = { right: 0, wrong: 0, blank: 0 };
    const rows = [];
    for (let i = 0; i < pairs.length; i++) {
      const [row, cells] = pairs[i];
      done.text(`Scoring: ${row.label} (${i + 1} of ${pairs.length})…`);
      const a = await this.#askRow(row, model, signal, row.cells); // the engine's reading, never the person's correction
      const s = scoreAnswer(row, cells, a ? a.values : {});
      for (const k of ['right', 'wrong', 'blank']) total[k] += s[k];
      rows.push({ row, s });
    }
    return { model, total, rows, n: pairs.length };
  }

  /** The score shown: the totals, every corrected value against the AI's, Keep This Score (kept with the Local AI settings). */
  async #aiScoreDialog({ model, total, rows, n }) {
    const all = total.right + total.wrong + total.blank;
    const ev = { model, right: total.right, total: all, blank: total.blank, at: new Date().toISOString(), set: this.set?.name || '' };
    const body = h('div.jp-form',
      h('div.jp-dlg-text', h('b', `${model} read ${total.right} of ${countWords(all, 'corrected value')} right`), h('br'), h('small', `${countWords(total.wrong, 'value')} wrong, ${countWords(total.blank, 'value')} left blank, on ${countWords(n, 'row')} you corrected. When most come out right, AI Fill is worth running on your sets; when they do not, keep checking row by row or try another model.`)),
      h('div.jp-mlist', rows.flatMap(({ row, s }) => s.fields.map((f) => h(`div.jp-mrow.tk-score.${f.kind}`, h('span.tk-mark', f.kind === 'right' ? '✓' : f.kind === 'blank' ? '–' : '✗'), h('span', `${row.label} · ${f.label}`), h('span', `you: ${f.want}`), h('span', f.kind === 'blank' ? 'AI: nothing' : `AI: ${f.got}`))))));
    const keep = await dialog({ title: 'AI Score', body, buttons: [{ label: 'Keep This Score', value: true, primary: true }, { label: 'Close', value: null }] });
    if (keep) { try { await this.host.aiSetEval?.(ev); toast('The score is kept with the Local AI settings (Preferences > Local AI)'); } catch (err) { toast(err.message, 'error'); } }
  }

  /** Ask AI: LM Studio on this PC reads the picked row from a picture of the sheet. Its answer is a suggestion only. */
  async askAi() {
    const row = this.row();
    if (!row) return;
    if (!this.host.isDesktop) { toast('Ask AI needs the AlmostCAD desktop app (LM Studio on this PC)', 'error'); return; }
    if (!row.box) { toast('This row has no place on its sheet to show the AI', 'error'); return; }
    await this.#showSheet(row.page);
    let pic = null;
    const wait = this.busy('Taking a picture of the sheet…');
    try { pic = await this.view.picture(row.box); } catch (err) { console.warn(err); } finally { wait(); }
    if (!pic) { toast('The sheet could not be drawn for the AI', 'error'); return; }
    const set = this.set; // the set the question is about (an answer is dropped if another one is open by then)
    let { models, skipped, port, host, error, model: served } = await this.#aiServer();
    const listModels = async () => { ({ models, skipped, port, host, error, model: served } = await this.#aiServer()); };
    const vision = (m) => /qwen.*vl|vl.*qwen/i.test(m.id) || /\bvl\b|vision|llava|pixtral|minicpm-?v|gemma-?3/i.test(m.id);
    let model = (models.find((m) => m.id === served) || models.find((m) => m.id === this.prefs.aiModel) || models.find(vision) || models[0] || {}).id || '';
    let lastAnswer = null, draft = null; // draft: the question as last typed, kept across Port… and a failed ask
    let notice = ''; // how the last question ended when it did not finish (quiet, cut short): shown under Model, once
    for (;;) {
      const v = await askAiDialog(this, row, { picture: pic.canvas, models, skipped, port, host, error, notice, model, thread: this.review.threads?.[row.id] || [], lastAnswer, question: draft });
      notice = '';
      if (!v || this.set !== set) return;
      if (v.use) {
        const { cells, left } = this.#aiCells(row, v.use.values);
        if (!Object.keys(cells).length) { toast(`The answer has no value to use${left.length ? `: ${left.join('; ')}` : ''}`, 'error'); return; }
        this.#setReview(setItem(this.review, row, { s: 'edited', cells, omit: false, ai: { model: v.use.model, at: v.use.at }, by: null }));
        if (left.length) toast(`The AI's answer is in the row, but for what does not read (${left.join('; ')}): check it, then Accept`, 'error');
        else toast("The AI's answer is in the row: check it, then Accept");
        return;
      }
      if (v.reset) {
        // Start Over: this row's earlier questions and answers are forgotten (the next question goes to the model alone);
        // asked first, like replacing or deleting a saved layout
        if (v.model) model = v.model;
        draft = v.question;
        const n = (this.review.threads?.[row.id] || []).length;
        if (!(await confirmBox('Start over?', `Forget ${n === 1 ? 'the earlier question and answer' : `the ${n} earlier questions and answers`} for ${row.label}? The next question goes to the AI on its own.`, 'Start Over', true))) continue;
        this.#setReview(clearThread(this.review, row));
        this.#saveSoon();
        lastAnswer = null; error = '';
        toast('Started over: the earlier questions and answers are forgotten');
        continue;
      }
      if (v.port) {
        // where the AI server answers: a port on this PC, or machine:port on the shop's network (kept for every program)
        if (v.model) model = v.model;
        draft = v.question;
        if (!(await this.#aiServerPrompt(host, port))) continue;
        await listModels();
        if (!models.some((m) => m.id === model)) model = (models.find(vision) || models[0] || {}).id || '';
        continue;
      }
      const q = v.ask;
      draft = q.question;
      if (!q.model) { error = 'no model is loaded in LM Studio'; continue; }
      model = q.model;
      if (this.prefs.aiModel !== model) { this.prefs.aiModel = model; this.savePrefs(); }
      // Stop (or Esc): a local model can take minutes; what it wrote so far stays in the thread, marked stopped
      const id = `ask-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      let stop;
      const stopped = new Promise((_, reject) => { stop = () => { this.host.aiCancel?.(id).catch?.(() => {}); reject(Object.assign(new Error('stopped'), { stopped: true })); }; });
      stopped.catch(() => {});
      const done = this.busy(`Asking ${model} on this PC…`, { stop: () => stop(), live: true });
      // the words as they are written (a server that does not stream gives the whole answer at the end); what came is kept
      let written = '';
      const onChunk = (c) => { written = liveAnswer(row, c.text, c.thinking); done.live(written); };
      // an answer that did not finish goes in the thread as far as it got, marked
      const keepPartial = (end) => {
        if (!written || written === 'Thinking…') return false;
        this.review = addThread(this.review, row, { q: q.question, a: written, model, at: new Date().toISOString(), end });
        this.#saveSoon();
        return true;
      };
      try {
        const e = effective(row, this.review);
        const earlier = this.review.threads?.[row.id] || [];
        const r = await Promise.race([this.host.aiAsk({ id, model, messages: askMessages(row, e.cells, q.question, pic.dataUrl, earlier), schema: answerSchema(row), maxTokens: 1500, onChunk }), stopped]);
        if (r.ended && r.ended !== 'done') {
          // the model went quiet, or LM Studio hung up: what came is kept
          if (r.raw && !written) written = liveAnswer(row, r.raw);
          const kept = keepPartial(r.ended === 'idle' ? 'quiet' : r.ended === 'cut' ? 'cut' : 'stopped');
          const secs = Math.round(r.idleSec || 0);
          // said in the window under Model, like the other ways a question fails (the kept words are in the list, marked)
          if (r.ended === 'stopped') toast('Ask AI stopped');
          else notice = r.ended === 'idle'
            ? `${model} went quiet: nothing came from it for ${countWords(secs, 'second')}${kept ? '. What it wrote so far is kept above' : '. It may still be loading in LM Studio'}`
            : `LM Studio stopped answering in the middle${kept ? ': what it wrote so far is kept above' : ''}`;
          lastAnswer = null;
          continue;
        }
        const ans = r.answer && typeof r.answer === 'object' ? r.answer : null;
        const values = Object.fromEntries(row.fields.map((f) => [f.key, String(ans?.values?.[f.key] ?? '').trim()]));
        const at = new Date().toISOString();
        const text = ans
          ? [...row.fields.map((f) => `${f.label}: ${values[f.key] || '—'}`), ans.note ? `Note: ${ans.note}` : '', `Sure: ${ans.sure ? 'yes' : 'no'}`].filter(Boolean).join('\n')
          : `No answer in the form asked for. It said: ${r.raw || 'nothing'}`;
        this.review = addThread(this.review, row, { q: q.question, a: text, model: r.model || model, at });
        this.#saveSoon();
        lastAnswer = ans ? { values, model: r.model || model, at } : null;
        error = '';
      } catch (err) {
        // stopped by hand: what came so far is kept, marked; no error to show, the question stays typed
        error = err.stopped ? '' : err.message;
        if (err.stopped) { keepPartial('stopped'); toast('Ask AI stopped'); }
        lastAnswer = null;
      } finally {
        done();
      }
    }
  }

  // ───────────────────────────── AI control (ui/automation.js) ─────────────────────────────

  /** Stops the set being read (the engine stops at its next sheet or step). -> whether a read was running */
  stopRead() {
    if (!this.loading || !this.readSignal) return false;
    this.readSignal.aborted = true;
    return true;
  }

  /** The review replaced (a change made for AI control): kept on disk at once, every place that shows it drawn again. */
  async applyReview(next) {
    this.#setReview(next);
    await this.saving;
  }

  /**
   * Lets go of an open set, the one on show by default (AI control's close; no question: its review stays on disk as it
   * is; 0.118: any open set by its session, the tab on show stays when it is another). -> whether there was a set
   */
  async closeSet(S = this.cur) {
    if (!S || !this.sets.byId(S.id)) return false;
    if (S === this.cur && !this.set && !this.result) return false;
    await this.#dropTab(S);
    return true;
  }

  // ───────────────────────────── the open sets: tabs (0.112.0) ─────────────────────────────

  /** The reading's overlay for set S (up while it shows; its words are on its tab too). -> done(), with done.text(words) */
  #readBusy(S, text) {
    const label = h('span', text);
    const el = h('div.jp-busy.tk-read', h('div.jp-busy-box', h('i.jp-spin'), label));
    const rec = { el, label };
    S.readBusy = rec;
    S.progress = text;
    if (this.cur === S) this.main.appendChild(el);
    this.ribbon?.refresh();
    let gone = false;
    const done = () => {
      if (gone) return;
      gone = true;
      el.remove();
      if (S.readBusy === rec) S.readBusy = null;
      S.progress = '';
      this.ribbon?.refresh();
      this.#tabs();
    };
    done.text = (t) => { label.textContent = t; S.progress = t; this.#tabProgress(S); if (this.cur === S) this.ribbon?.refresh(); };
    done.live = () => {};
    return done;
  }

  /** The tabs: a tab per open set (the name cut with an ellipsis, the whole name and path in its tooltip; a spinner while it is read), the + tab. */
  #tabs() {
    const el = this.tabsEl;
    if (!el) return;
    el.setAttribute('role', 'tablist');
    el.setAttribute('aria-label', 'Open drawing sets');
    el.replaceChildren();
    for (const s of this.sets.list) {
      const t = h('div.jp-doctab', { class: `jp-doctab${s === this.cur ? ' active' : ''}`, dataset: { id: s.id }, title: tabTip(s), role: 'tab', 'aria-selected': s === this.cur ? 'true' : 'false', onclick: () => this.switchTab(s) },
        h('span.jp-doctab-name', s.label), s.reading ? h('i.jp-spin.tk-tabspin') : null,
        h('button.jp-doctab-x', { title: 'Close Set (Ctrl+W)', 'aria-label': `Close ${s.label}`, html: ico('close').innerHTML, onclick: (e) => { e.stopPropagation(); this.closeTab(s); } }));
      t.addEventListener('auxclick', (e) => { if (e.button === 1) this.closeTab(s); });
      el.appendChild(t);
    }
    el.appendChild(h('button.jp-doctab-add', { title: 'Open Drawing Set (Ctrl+O)', 'aria-label': 'Open Drawing Set', html: ico('plus').innerHTML, onclick: () => this.run('open') }));
    el.style.display = this.sets.length ? '' : 'none';
  }

  /** The words a tab's tooltip holds changed (a reading's progress). */
  #tabProgress(S) {
    this.tabsEl?.querySelector(`.jp-doctab[data-id="${S.id}"]`)?.setAttribute('title', tabTip(S));
  }

  /** A click on a tab: that set comes up (not while a task or a dialog holds the page). */
  async switchTab(s) {
    if (s === this.cur || this._busy || this.root.querySelector('.jp-shade:not(.jp-picking), .jp-menu')) return;
    await this.activate(s);
  }

  /** Brings an open set's tab up (waits for a dialog to close). */
  async activate(s) {
    if (!s || !this.sets.byId(s.id)) return;
    if (s !== this.cur) await this.#waitFree(s.label);
    if (!this.sets.byId(s.id)) return;
    this.sets.activate(s.id);
    await this.#show(s);
  }

  /** Next Set / Previous Set: the tab after / before the one showing, round again at the ends. */
  async stepSet(d = 1) {
    const s = this.sets.step(d);
    if (s) await this.activate(s);
  }

  /**
   * Puts set S on show: the page's per-set fields are S's from now on, and the screen is drawn from them - the sheet where
   * it was (zoom and place), the list, row, sort and scroll, the layers, the reading's overlay when S is being read.
   * redraw: S was already on show and its reading just came in.
   */
  async #show(S, { redraw = false } = {}) {
    const prev = this.cur;
    if (prev === S && !redraw) { this.#tabs(); return; }
    if (prev !== S) {
      // where the set that shows now stands, for when its tab comes back
      if (prev.result && this.view.pg) prev.place = this.view.place();
      prev.scroll = { sheets: this.left.list.scrollTop, found: this.left.found.scrollTop, rows: this.right.table.scrollTop };
      prev.sort = this.right.sort;
      prev.readBusy?.el.remove();
      if (this.view.boxing) this.view.endBox(true);
      this.cur = S;
      if (S.readBusy) this.main.appendChild(S.readBusy.el);
    }
    const first = S.showFirst;
    S.showFirst = null;
    this.view.clear();
    this.empty.style.display = S.result ? 'none' : '';
    this.host.setTitle?.(S.set ? S.set.name : '');
    this.right.sort = redraw && first ? { key: null, dir: 1 } : S.sort || { key: null, dir: 1 };
    this.right.shownList = S.model?.listOf.get(S.listId) || null; // (the list's sort is kept: refresh drops it when another list shows)
    this.left.refresh();
    this.right.refresh();
    if (S.result && S.model) {
      if (first) await this.#showInitial(S, first);
      else if (S.sheetN != null) {
        await this.#showSheet(S.sheetN, null, { force: true });
        if (this.cur === S && S.place && !redraw) this.view.setPlace(S.place);
      }
      if (this.cur === S && !first) { this.left.list.scrollTop = S.scroll.sheets; this.left.found.scrollTop = S.scroll.found; this.right.table.scrollTop = S.scroll.rows; }
    }
    this.#tabs();
    this.ribbon.refresh();
    this.#status();
  }

  /** What shows first when a set comes in: what was on show before (Read Again), else the first list (its sheet). */
  async #showInitial(S, was) {
    const model = S.model;
    const list = (was?.list && model.listOf.get(was.list)) || model.lists[0] || null;
    if (list) await this.showList(list.id, { pick: was?.row && model.byId.get(was.row)?.list === list.id ? was.row : null });
    else await this.pickSheet(was?.sheet && model.sheets.some((s) => s.n === was.sheet) ? was.sheet : 1);
  }

  /** A set's tab goes: what it holds is let go of (its review stays on disk) and the next tab, or the start screen, shows. */
  async #dropTab(S) {
    if (S.readSignal) S.readSignal.aborted = true; // (a reading under way stops at its next step)
    const wasCur = this.cur === S;
    const { next } = this.sets.close(S.id);
    if (wasCur) await this.#show(next || this.blank);
    if (!this.sets.length) this.#fillRecent(); // (the start screen's list of recent sets is as the sets just opened left it)
    S.readBusy?.el.remove();
    S.readBusy = null;
    await S.saving;
    const old = S.result;
    S.result = null; S.model = null;
    S.layers.cache.clear(); S.layers.busy.clear(); S.layers.ident = null;
    if (old) old.close().catch(() => {});
    await this.recovery.release(S);
    this.#tabs();
    this.ribbon.refresh();
    this.#status();
  }

  /**
   * Close Set: the tab's set is let go of (the review is kept as it goes: nothing to ask). -> whether it closed
   */
  async closeTab(S = this.cur) {
    if (!S || !this.sets.byId(S.id)) return false;
    if (this._busy) return false;
    await this.#dropTab(S);
    return true;
  }

  /** (0.87.0) AI control's values for a row, made safe (a system it names, the rest only when it passes the checks Edit's does). -> { cells, left } */
  aiCellsFor(row, values) {
    return this.#aiCells(row, values);
  }

  /** The list on show, with only what AI control did (or all of it). */
  setAiOnly(on) {
    this.aiOnly = !!on;
    this.right.refresh();
    this.left.refresh();
  }

  // ───────────────────────────── sending it on ─────────────────────────────

  /**
   * The sheet a send takes (asked when the set has more than one): a sheet's plan views are one takeoff, a view at
   * another scale on it one of its own. -> { i, plans } | 'all' | null
   */
  async #sheetFor(verb, { allowAll = false } = {}) {
    const choices = sheetChoices(this.result, reviewed(this.result, this.review, { file: this.set.name }).designs);
    if (!choices.length) { toast('No plan view was read: there is no takeoff to send', 'error'); return null; }
    if (choices.length === 1 && !allowAll) return choices[0];
    // the sheet on show, else the one sent last
    const onShow = this.result.plans.findIndex((p, i) => this.row()?.plan === i || (!this.row() && p.page === this.sheetN));
    const plan = onShow >= 0 ? onShow : this.review.sendView?.plan ?? 0;
    const current = Math.max(0, choices.findIndex((c) => c.plans.includes(plan)));
    if (choices.length === 1) return choices[0];
    const v = await planViewDialog(choices, { verb, current, allowAll, note: 'Each sheet is one takeoff: its plan views together, where they are drawn. A view drawn at another scale is a takeoff of its own.' });
    if (v == null) return null;
    if (v === 'all') return 'all';
    this.review = { ...this.review, sendView: { plan: choices[v].plans[0] } }; this.#saveSoon(this.cur, { quiet: true });
    return choices[v];
  }

  /** A name for what is sent: the set and the sheet ("Sample Set M-101 First Floor"; one view: the view's title). */
  #sendName(g, S = this.cur) {
    const plan = S.result.plans[g.plans[0]];
    const title = String((g.plans.length > 1 ? plan?.sheetTitle || g.plans.map((pi) => S.result.plans[pi].view.title).join(' + ') : plan?.view?.title) || '').replace(/\s+/g, ' ').trim();
    return `${stem(S.set.name)} ${plan?.sheet || ''}${title ? ` ${title}` : ''}`.replace(/\s+/g, ' ').trim();
  }

  /** The sheet's takeoff as the review left it: its plan views' designs put together (sheetDesign). */
  #sheetTakeoff(g, designs, S = this.cur) {
    return sheetDesign(g.plans.map((pi) => ({ plan: S.result.plans[pi], design: designs[pi] })).filter((x) => x.design), { file: S.set.name });
  }

  async sendToJdcad() {
    const g = await this.#sheetFor('Send to AlmostCAD');
    if (g == null) return;
    const x = await this.sendTakeoffFor(g);
    if (x.refused) { toast(x.refused, 'error'); return; }
    if (x.error) { toast(`Not sent to AlmostCAD: ${x.error}`, 'error'); return; }
    const { r, design, bare } = x;
    const where = r?.file ? ` (saved as ${basename(r.file)}${r.inDocuments ? ' in Documents: the set\'s folder could not be written' : ''})` : '';
    if (r?.ok === false) toast(`AlmostCAD could not open it: ${r.error || 'no answer'}${where}`, 'error');
    else if (r?.queued === 'recovery') toast(`Sent to AlmostCAD: it opens in TAKEOFF once AlmostCAD's Recover Unsaved Work is answered${where}`);
    else if (r?.queued === 'asked') toast(`Sent to AlmostCAD: a takeoff is open there, so it asks first whether to open this one in a new design${where}`);
    else if (bare) toast(`Sent to AlmostCAD TAKEOFF: its sheet, with nothing read from it to build - take it off over the sheet there${where}`);
    else toast(`Sent to AlmostCAD TAKEOFF: ${countWords(r?.items ?? design.runs.length + design.terminals.length, 'item')}${where}`);
  }

  /**
   * (0.87.0) Sends sheet group `g` (sheetChoices) to AlmostCAD TAKEOFF - no dialog, no toast: what the person's Send and AI
   * control's send share. -> { refused } | { error } | { r (the host's answer), design, bare, name }
   */
  async sendTakeoffFor(g, { wait = false, newDesign = false, shopDrawing = false, text = '' } = {}) {
    const S = this.cur; // (pinned: this set's takeoff goes, whichever tab shows when the answer comes)
    const { designs } = reviewed(S.result, S.review, { file: S.set.name });
    const design = this.#sheetTakeoff(g, designs, S);
    // a plan view with no duct run read (drawn as a picture) or none left goes with its sheet alone, to be taken off
    // over it there (round 7: the picture view's own note sent the user to TAKEOFF, and the send refused it)
    const bare = !design?.runs?.length && !design?.terminals?.length;
    if (bare && !design?.sheet) return { refused: `Nothing to send to AlmostCAD: no duct run of ${this.#sendName(g, S)} is in the takeoff` };
    const done = this.busy(text || 'Sending to AlmostCAD TAKEOFF…');
    try {
      // the air devices joined to the ducts the way TAKEOFF builds them (runouts as the diffusers' feeds)
      // (a browser has no file beside the set: the set itself goes along for its sheet - the web hub hands both over)
      const json = forJdcad(design, S.result.airTypes || {});
      // (#89) a DXF's takeoff lies on the PDF its sheet was plotted as: written beside the takeoff (the web: handed over)
      const pdf = S.sheetPdf;
      if (pdf && json.sheet) json.sheet = { ...json.sheet, file: pdf.name };
      const r = await this.host.sendTakeoff({
        setPath: S.set.path, name: this.#sendName(g, S), json,
        ...(wait || newDesign || shopDrawing ? { wait, newDesign, shopDrawing } : {}),
        ...(this.host.isDesktop ? (pdf ? { sheetPdf: { name: pdf.name, bytes: pdf.bytes } } : {}) : { set: pdf ? { name: pdf.name, bytes: pdf.bytes } : { name: S.set.name, bytes: S.setBytes } }),
      });
      done();
      return { r, design, bare, name: this.#sendName(g, S) };
    } catch (err) {
      done();
      return { error: err.message };
    }
  }

  /** (0.87.0) The sheets a send offers (sheetChoices of the reviewed designs). */
  sendChoices() {
    const S = this.cur;
    return sheetChoices(S.result, reviewed(S.result, S.review, { file: S.set.name }).designs);
  }

  /** (0.87.0) The takeoff of sheet group `g` as the JSON AlmostCAD TAKEOFF opens (text), for a file. -> string | null (nothing to send) */
  takeoffJsonFor(g) {
    const S = this.cur;
    const { designs } = reviewed(S.result, S.review, { file: S.set.name });
    const design = this.#sheetTakeoff(g, designs, S);
    if (!design?.runs?.length && !design?.terminals?.length && !design?.sheet) return null;
    const json = forJdcad(design, S.result.airTypes || {});
    if (S.sheetPdf && json.sheet) json.sheet = { ...json.sheet, file: S.sheetPdf.name };
    return JSON.stringify(json, null, 1);
  }

  /** (0.87.0) The standard CSV of the set as the review leaves it (with the byte order mark Excel wants). */
  csvTextFor() {
    const S = this.cur;
    const { result, designs } = reviewed(S.result, S.review, { file: S.set.name });
    return `﻿${takeoffCsv(result, { file: S.set.name, designs })}`;
  }

  async sendToJductcam() {
    const pick = await this.#sheetFor('Send to AlmostCAM', { allowAll: true });
    if (pick == null) return;
    const x = await this.sendJductcamFor(pick);
    if (x.refused) { toast(x.refused, 'error'); return; }
    if (x.error) { toast(`Not sent to AlmostCAM: ${x.error}`, 'error'); return; }
    const { r } = x;
    if (r?.ok) {
      const look = (r.item_errors || 0) + (r.items_asked || 0);
      toast(`Sent to AlmostCAM as job "${r.name}": ${fmt(r.items_ok)} of ${countWords(r.items_total, 'piece')} read${look ? `, ${look} to look at there` : ''}${r.opened ? '' : ' (FILE > OPEN opens it)'}`);
    } else {
      const kept = r?.file ? `: the job is saved as ${basename(r.file)} ${r.inDocuments ? 'in Documents (the set\'s folder could not be written)' : 'beside the set'}, for FILE > IMPORT in AlmostCAM` : r?.fileError ? `, and the job could not be saved as a file either (${r.fileError})` : '';
      toast(`AlmostCAM did not take it (${r?.error || 'no answer'})${kept}`, 'error');
    }
  }

  /**
   * (0.87.0) The AlmostCAM job of a sheet group (or 'all' of them), made but not sent: -> { refused } | { doc, name }
   * (what the person's Send to AlmostCAM, AI control's send and its job file export share)
   */
  async jductcamJobFor(pick) {
    const S = this.cur; // (pinned: this set's takeoff goes, whichever tab shows when the answer comes)
    let std = {};
    try { std = takeoffStandards(await this.host.takeoffStd()); } catch { std = takeoffStandards({}); }
    const { designs } = reviewed(S.result, S.review, { file: S.set.name });
    // the sheets with duct runs left in the takeoff (one with none is skipped: nothing of it to cut)
    const groups = (pick === 'all' ? sheetChoices(S.result, designs) : [pick])
      .map((g) => ({ g, d: this.#sheetTakeoff(g, designs, S) })).filter((x) => x.d?.runs?.length);
    // each piece of a job of several sheets is named after its sheet (and its first view's mark, or its number, when
    // the sheet is two takeoffs: views at two scales)
    const prefix = new Map();
    for (const { g } of groups) {
      const plan = S.result.plans[g.plans[0]];
      const same = groups.filter((x) => S.result.plans[x.g.plans[0]].sheet === plan.sheet).map((x) => x.g);
      prefix.set(g, same.length > 1 ? `${plan.sheet} ${plan.view.mark && same.every((k) => k === g || S.result.plans[k.plans[0]].view.mark !== plan.view.mark) ? plan.view.mark : same.indexOf(g) + 1}` : plan.sheet);
    }
    let doc = null;
    for (const { g, d } of groups) {
      const j = jductcamItems(forJdcad(d, S.result.airTypes || {}), { standards: std });
      if (!doc) { doc = { ...j, items: [], specials: [] }; if (pick === 'all') doc.proj = stem(S.set.name); }
      const pre = pick === 'all' ? `${prefix.get(g)} ` : '';
      doc.items.push(...j.items.map((it) => ({ ...it, name: `${pre}${it.name}` })));
      doc.specials.push(...j.specials);
    }
    if (!doc?.items.length) return { refused: pick === 'all' ? 'Nothing to cut: no duct run of any plan view is in the takeoff' : `Nothing to cut: no duct run of ${this.#sendName(pick, S)} is in the takeoff` };
    return { doc, name: pick === 'all' ? stem(S.set.name) : this.#sendName(pick, S) };
  }

  /** (0.87.0) Sends the AlmostCAM job of `pick` - no dialog, no toast. -> { refused } | { error } | { r (the host's answer) } */
  async sendJductcamFor(pick) {
    const S = this.cur; // (pinned: this set's takeoff goes, whichever tab shows when the answer comes)
    const done = this.busy('Making the AlmostCAM job…');
    try {
      const job = await this.jductcamJobFor(pick);
      if (job.refused) { done(); return { refused: job.refused }; }
      done.text('Sending to AlmostCAM…');
      const r = await this.host.sendJductcam({ name: job.name, doc: job.doc, setPath: S.set.path });
      done();
      return { r };
    } catch (err) {
      done();
      return { error: err.message };
    }
  }

  async exportCsv() {
    // a layout of your own when there are any (exporttemplates.js), else the standard CSV straight away
    const S = this.cur;
    let own = 'standard';
    try { own = await chooseExport(this); } catch (err) { toast(`Export layout: ${err.message || err}`, 'error'); return; }
    if (!own) return;
    const { result, designs } = reviewed(S.result, S.review, { file: S.set.name });
    const body = own === 'standard' ? takeoffCsv(result, { file: S.set.name, designs }) : own.text;
    const text = `﻿${body}`; // a BOM: Excel reads it as UTF-8 (as every CSV JDcad writes)
    try {
      const p = await this.host.exportFile({ defaultName: own === 'standard' ? `${stem(S.set.name)} takeoff.csv` : own.name, data: text, filters: [{ name: 'CSV (*.csv)', extensions: ['csv'] }], setPath: this.set.path });
      if (p) toast(`Takeoff CSV saved${own === 'standard' ? '' : ` (${own.layout})`}: ${p}`);
    } catch (err) {
      toast(`The CSV was not saved: ${err.message}`, 'error');
    }
  }
}

// the set on show's fields (see the constructor)
const PER_SET = ['set', 'setBytes', 'sheetPdf', 'result', 'model', 'review', 'reviewKey', 'setHash', 'listId', 'rowId', 'sheetN', 'savedAt', 'readSeq', 'lastLoad', 'loading', 'readSignal', 'aiOnly', 'layers', 'changes', 'saving'];
for (const k of PER_SET) Object.defineProperty(TakeoffApp.prototype, k, { get() { return this.cur[k]; }, set(v) { this.cur[k] = v; }, configurable: true });
/** Work holding the page (a dialog's task) and the reading of the set on show: another set's reading does not hold this one. */
Object.defineProperty(TakeoffApp.prototype, 'busyCount', { get() { return this._busy + (this.cur.readBusy ? 1 : 0); }, configurable: true });

const SVGNS = 'http://www.w3.org/2000/svg';
const PLAN_SYS = { SA: 'sa', RA: 'ra', EA: 'ea' };
const PLAN_WORD = { sa: 'Supply', ra: 'Return', ea: 'Exhaust', other: 'Outside air or transfer' };

/**
 * (round 9 #82) A building model level's takeoff drawn from above: each duct line piece by piece at its width, in its
 * system's colour; the boxes, units and air devices (their faces; one open to the plenum dashed); each runout and flex
 * thin from its tap to its device. In feet, north up; each piece names itself on hover. -> an <svg>
 */
export function modelPlan(t) {
  const el = (tag, attrs = {}, tip = null) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, String(v));
    if (tip) { const ti = document.createElementNS(SVGNS, 'title'); ti.textContent = tip; e.append(ti); }
    return e;
  };
  const cls = (sys) => PLAN_SYS[sys] || 'other';
  const inch = (s) => (Array.isArray(s) && s.length ? s[0] / 12 : 0.5);
  const sizeText = (s) => (!s ? '' : s.length === 1 ? `${s[0]}Ø` : `${s[0]}x${s[1]}${s[2] === 'o' ? ' FO' : ''}`);
  // the drawing's extent (y turned: north up)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x, y, r = 0) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, -y - r); y1 = Math.max(y1, -y + r); };
  for (const r of t.runs) for (const p of r.pts) grow(p[0], p[1], 1);
  for (const d of t.terminals) grow(d.xy[0], d.xy[1], 1.5);
  for (const v of t.vavs) grow(v.xy[0], v.xy[1], 1.5);
  for (const u of t.units) grow(u.xy[0], u.xy[1], Math.max(u.size?.l || 24, u.size?.w || 24) / 24);
  if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = 10; y1 = 10; }
  const pad = Math.max(2, 0.03 * Math.max(x1 - x0, y1 - y0));
  const svg = el('svg', { class: 'tk-plan', viewBox: `${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`, preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': `${t.job}: ${t.runs.length} duct lines from above` });
  // units and boxes under the duct
  for (const u of t.units) {
    const w = (u.size?.l || 24) / 12, d = (u.size?.w || 24) / 12;
    svg.append(el('rect', { class: 'tk-plan-unit', x: u.xy[0] - w / 2, y: -u.xy[1] - d / 2, width: w, height: d }, `${u.tag} (${u.type === 'AHU' ? 'air handler' : u.type === 'FAN' ? 'fan' : 'unit'})`));
  }
  for (const r of t.runs) {
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const s = r.sizes[Math.min(i, r.sizes.length - 1)];
      const [a, b] = [r.pts[i], r.pts[i + 1]];
      svg.append(el('line', { class: `tk-plan-duct ${cls(r.sys)}`, x1: a[0], y1: -a[1], x2: b[0], y2: -b[1], 'stroke-width': Math.max(0.25, inch(s)) }, `${r.id} ${sizeText(s)}`));
    }
  }
  for (const d of t.terminals) {
    if (d.feed) svg.append(el('polyline', { class: 'tk-plan-feed', points: [d.feed.tap, ...(d.feed.path || []), d.xy].map((p) => `${p[0]},${-p[1]}`).join(' ') }));
  }
  for (const v of t.vavs) {
    const ang = (Math.atan2(-(v.dir?.[1] ?? 0), v.dir?.[0] ?? -1) * 180) / Math.PI;
    svg.append(el('rect', { class: 'tk-plan-box', x: v.xy[0] - 1.25, y: -v.xy[1] - 0.75, width: 2.5, height: 1.5, transform: `rotate(${ang} ${v.xy[0]} ${-v.xy[1]})` }, `${v.tag}${v.inlet ? ` (${v.inlet}" inlet)` : ''}`));
  }
  for (const d of t.terminals) {
    const f = t.air_types?.[d.type]?.face_in;
    const w = (Array.isArray(f) ? f[0] : 24) / 12, h2 = (Array.isArray(f) ? f[1] : 24) / 12;
    svg.append(el('rect', { class: `tk-plan-dev ${cls(d.sys)}${d.plenum ? ' plenum' : ''}`, x: d.xy[0] - w / 2, y: -d.xy[1] - h2 / 2, width: w, height: h2 }, `${d.tag}${d.plenum ? ' (open to the plenum)' : ''}`));
  }
  return svg;
}

/** The systems a level's drawing shows, each with its colour (modelPlan). -> [elements] */
export function modelLegend(t) {
  const seen = new Set([...t.runs.map((r) => PLAN_SYS[r.sys] || 'other'), ...t.terminals.map((d) => PLAN_SYS[d.sys] || 'other')]);
  const out = ['sa', 'ra', 'ea', 'other'].filter((k) => seen.has(k)).map((k) => h('span.tk-model-key', null, h(`i.${k}`), PLAN_WORD[k]));
  if (t.terminals.some((d) => d.plenum)) out.push(h('span.tk-model-key', null, h('i.plenum'), 'Open to the plenum'));
  return out;
}

/** A building model level's takeoff as a CSV: its duct lines (piece by piece, with lengths), air devices, boxes and units. */
export function modelCsv(t) {
  const cell = (v) => { const x = String(v ?? ''); return /[",\n]/.test(x) || /^[=+\-@]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  // (sizes as AlmostTakeoff's other CSVs write them: 10Ø, 24×12, 30×14 FO)
  const size = (s) => (!s ? '' : s.length === 1 ? `${s[0]}Ø` : `${s[0]}×${s[1]}${s[2] === 'o' ? ' FO' : ''}`);
  const rows = [['Kind', 'Name', 'System', 'Size', 'Length (ft)', 'Height (ft)', 'Type', 'X (ft)', 'Y (ft)']];
  for (const r of t.runs) {
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const L = Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
      rows.push(['Duct', r.id, r.sys, size(r.sizes[Math.min(i, r.sizes.length - 1)]), L.toFixed(2), (r.zs[Math.min(i, r.zs.length - 1)] ?? '').toString(), '', r.pts[i][0], r.pts[i][1]]);
    }
  }
  for (const d of t.terminals) rows.push(['Air device', d.tag, d.sys, '', '', '', t.air_types[d.type]?.text || d.type, d.xy[0], d.xy[1]]);
  for (const v of t.vavs) rows.push(['VAV box', v.tag, 'SA', v.inlet ? `${v.inlet}" inlet` : '', '', v.z ?? '', '', v.xy[0], v.xy[1]]);
  for (const u of t.units) rows.push(['Unit', u.tag, '', '', '', u.z ?? '', u.type, u.xy[0], u.xy[1]]);
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
