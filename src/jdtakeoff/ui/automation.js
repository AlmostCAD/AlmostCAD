// AI control for AlmostTakeoff (0.87.0): the page's side of the MCP tool `almosttakeoff` (src/automation/takeoff-tools.js). The main
// process (electron/takeoffcall.cjs) routes a call here on the 'jdtakeoff:automation' channel after it has refused
// what never reaches an AI (the work edition, a file that is not a drawing set). This file answers the rest: an open
// opens and reads the set it names (0.106.1: no question to the person, no look for markings). (0.112.0) Several
// sets are open at once, a tab each: an open adds a tab (a set open already is brought up), every other action works on
// the set on show, and state lists the open sets.
//
// What an AI may change in the review (0.87.0):
//   - accept counts as checked and is marked AI (item.by = 'ai'); reject leaves a row out, marked AI; fix puts values in
//     that stay "to check" and marked AI until the PERSON accepts them (item.ai, as the local Ask AI does)
//   - an AI never overwrites a row the person checked, edited or left out, never accepts values an AI wrote, never
//     learns a character (the glyph rows) or decides a change since an earlier set; reset takes back only its own
// Not imported here: dom.js (the pure modules stay Node-testable); the page hands toast and dialog titles in.
import { effective, setItem, clearItem, isGlyphRow, countOf, reviewed, aiCount } from './model.js';
import {
  findList, findSheet, sheetKey, sheetsAnswer, listsAnswer, plansAnswer, rowsAnswer, rowAnswer, toCheckAnswer, flagsAnswer,
} from './automation-answers.js';

export const ACTIONS = ['state', 'open', 'read', 'stop', 'close', 'switch', 'sheets', 'lists', 'plans', 'rows', 'row', 'to_check', 'flags', 'snapshot', 'accept', 'reject', 'fix', 'reset', 'send', 'export', 'save', 'steps', 'pick'];
/** What it says while a set is being opened or read for it. */
export const READING_WORDS = 'AlmostTakeoff is reading the set. Call state with wait: 20 again.';
const NO_SET_WORDS = 'No drawing set is open. Call open with the absolute path of a drawing set (PDF) on this PC.';
const HOLD_MAX = 25000; // state: the longest it holds a call, ms
const IDS_MAX = 200;
const MATCH_MAX = 1000;
const AI_NAME = 'AI control';

const ok = (result) => ({ ok: true, result });
const fail = (error) => ({ ok: false, error });
const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const same = (a, b) => norm(a) === norm(b);
const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const absolute = (p) => /^([A-Za-z]:[\\/]|\\\\|\/)/.test(String(p || ''));
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class TakeoffAutomation {
  /** deps: { toast(text, kind), dialogTitle() -> the open dialog's title or null, sleep(ms), now() } */
  constructor(app, deps = {}) {
    this.app = app;
    this.toast = deps.toast || (() => {});
    this.dialogTitle = deps.dialogTitle || (() => { const e = app.root?.querySelector?.('.jp-shade .jp-dlg-head span'); return e ? e.textContent : null; });
    this.sleep = deps.sleep || defaultSleep;
    this.now = deps.now || Date.now;
    this.job = null; // the opening or reading AI control started: { kind, path, pending, error }
    this.last = null; // how the last job ended: { ok, error }
    this.chain = Promise.resolve();
  }

  async call(params) {
    const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
    const action = p.action === undefined || p.action === null || p.action === '' ? 'state' : String(p.action);
    if (!ACTIONS.includes(action)) return fail(`Unknown action "${action}". The actions are: ${ACTIONS.join(', ')}.`);
    try {
      if (action === 'state') return await this.#state(p);
      if (action === 'stop') return this.#stop();
      // (one at a time: a change and the look at it do not cross)
      const turn = this.chain.then(() => this.#run(action, p));
      this.chain = turn.catch(() => {});
      return await turn;
    } catch (err) {
      return fail(`AlmostTakeoff could not do that: ${err?.message || err}`);
    }
  }

  #run(action, p) {
    switch (action) {
      case 'open': return this.#open(p);
      case 'read': return this.#read();
      case 'close': return this.#close(p);
      case 'switch': return this.#switch(p);
      case 'save': return this.#save();
      default: break;
    }
    const no = this.#access();
    if (no) return no;
    switch (action) {
      case 'sheets': return this.#answer(sheetsAnswer(this.app.model, p));
      case 'lists': return ok({ read: this.app.readSeq, ...listsAnswer(this.app.model, this.app.review) });
      case 'plans': return ok(plansAnswer(this.app.result, this.app.model, this.app.review, reviewed(this.app.result, this.app.review, { file: this.app.set.name }).designs));
      case 'rows': return this.#answer({ read: this.app.readSeq, ...rowsAnswer(this.app.model, this.app.review, p) });
      case 'row': return this.#answer({ read: this.app.readSeq, ...rowAnswer(this.app.model, this.app.review, p.id) });
      case 'to_check': return this.#answer({ read: this.app.readSeq, ...toCheckAnswer(this.app.model, this.app.review, p) });
      case 'flags': return ok(flagsAnswer(this.app.result, this.app.model, this.app.review));
      case 'snapshot': return this.#snapshot(p);
      case 'accept': return this.#decide('accept', p);
      case 'reject': return this.#decide('reject', p);
      case 'reset': return this.#decide('reset', p);
      case 'fix': return this.#fix(p);
      case 'send': return this.#send(p);
      case 'steps': return ok(this.#steps());
      case 'pick': return this.#pick(p);
      case 'export': return this.#export(p);
      default: return fail(`Unknown action "${action}".`);
    }
  }

  #answer(a) { return a.error ? fail(a.error) : ok(a); }

  /**
   * Whether there is a set to answer about. -> null (yes) | a refusal.
   */
  #access() {
    const a = this.app;
    if (this.job?.pending) return fail(READING_WORDS);
    if (a.loading) return fail('A drawing set is being read on the person\'s screen. Call state with wait: 20.');
    if (!a.set || !a.result || !a.model) return fail(NO_SET_WORDS);
    return null;
  }

  /**
   * A change waits for the person's screen to be free: nothing open over it, nothing running. Both are named, with the
   * fix (0.118: open said only "a dialog or a task"). reading: a reading of the set on show counts (open and switch: no,
   * a set is read in its own tab). -> null | a refusal
   */
  #free({ reading = true } = {}) {
    const a = this.app;
    const dlg = this.dialogTitle();
    if (dlg) return fail(`A dialog is open on the person's screen in AlmostTakeoff ("${String(dlg).slice(0, 80)}"): it has to be answered or closed first. Ask the person to, then call again.`);
    if ((reading ? a.busyCount : a._busy) > 0) {
      const what = String(a.busyWhat?.({ reading }) || '').slice(0, 80);
      return fail(`AlmostTakeoff is busy on the person's screen: a task is running${what ? ` ("${what}")` : ''}. Wait for it to end (or ask the person to stop it: Stop or Esc), then call again.`);
    }
    return null;
  }

  /**
   * An open set by its id (state's sets), its path or its name (0.118: two sets of one name from two folders could not be
   * told apart). -> { set } | { error }
   */
  #setOf(ref) {
    const a = this.app;
    const r = String(ref ?? '').trim();
    const list = a.sets.list;
    const words = () => list.map((x) => `${x.id} "${x.label}" (${x.set?.path || x.path})`).join('; ') || 'none';
    let s = a.sets.byId(r) || a.sets.find(r);
    if (!s) {
      const by = list.filter((x) => x.label.toLowerCase() === r.toLowerCase());
      if (by.length > 1) return { error: `${by.length} open sets are named "${r}": ${by.map((x) => `${x.id} (${x.set?.path || x.path})`).join(', ')}. Give its id or its path.` };
      s = by[0] || null;
    }
    if (!s) return { error: `No open set is "${r}". The open sets: ${words()}. Give an id, a path or a name from state's sets.` };
    return { set: s };
  }

  // ───────────────────────────── state, open, read, stop, close, save ─────────────────────────────

  async #state(p) {
    const wait = Math.min(HOLD_MAX, Math.max(0, Number(p.wait) || 0) * 1000);
    const t0 = this.now();
    // (a held call returns as soon as the reading ends)
    while (wait && (this.job?.pending || this.app.loading) && this.now() - t0 < wait) await this.sleep(250);
    const a = this.app;
    if (this.job?.pending) return ok({ state: 'reading', message: READING_WORDS });
    if (a.loading) return ok({ open: true, reading: true, next: 'A drawing set is being read on the person\'s screen. Call state with wait: 20.' });
    const out = {};
    if (this.last && !this.last.ok) out.last = { ok: false, error: this.last.error };
    const sets = this.#sets();
    if (!a.set || !a.result) return ok({ open: false, ...(sets.length ? { sets } : {}), ...out, next: sets.length ? 'The set on show is not read yet. Call state with wait: 20, or open a path.' : NO_SET_WORDS });
    const c = a.model.lists.reduce((n, l) => { const k = countOf(l.rows, a.review); return { rows: n.rows + k.total, check: n.check + k.check, ai: n.ai + aiCount(l.rows, a.review) }; }, { rows: 0, check: 0, ai: 0 });
    return ok({
      open: true, name: a.set.name, read: a.readSeq, sheets: a.model.sheets.length, schedules: a.result.schedules.length, plan_views: a.result.plans.length,
      rows: c.rows, to_check: c.check, by_ai: c.ai, sets, ...out,
      next: c.check ? 'to_check lists the rows still to check; snapshot shows a sheet or a row.' : 'Nothing is left to check. send or export takes it on.',
    });
  }

  /** The sets open, each with its tab's state (the one on show is the one every other action works on). */
  #sets() {
    const a = this.app;
    return a.sets.list.map((s) => ({ id: s.id, name: s.label, path: s.set?.path || s.path, ...(s === a.cur ? { active: true } : {}), ...(s.reading ? { reading: true } : {}) }));
  }

  /** open: a set opens as a tab of its own; one that is open already is brought up (no new reading). */
  async #open(p) {
    const a = this.app;
    const file = String(p.path || '');
    if (!file) return fail('open needs path: the absolute path of a drawing set (PDF, DXF or DWG) on this PC.');
    if (this.job?.pending) return fail(READING_WORDS);
    // (0.118: the dialog or the task is named, with the fix, as every other action does)
    const busy = this.#free({ reading: false });
    if (busy) return busy;
    const had = a.sets.find(file);
    // the same set again: its tab comes up, no new reading
    if (had) { await a.activate(had); return this.#state({}); }
    this.#job({ kind: 'open', path: file, run: () => a.openPath(file) });
    return ok({ state: 'reading', message: READING_WORDS });
  }

  #read() {
    const a = this.app;
    const no = this.#access();
    if (no) return no;
    const busy = this.#free();
    if (busy) return busy;
    this.#job({ kind: 'read', path: a.set.path, run: () => a.readAgain({ lead: 'AI control' }) });
    return ok({ state: 'reading', message: READING_WORDS });
  }

  /** Runs a reading in the background; the answer to state comes when it ends. */
  #job({ kind, path, run }) {
    const a = this.app;
    const job = { kind, path, pending: true, error: null };
    this.job = job;
    this.last = null;
    a.lastLoad = null;
    (async () => {
      try { await run(); } catch (err) { job.error = err?.message || String(err); }
      try {
        if (!job.error) {
          // (the set's own tab says how its reading ended: the person may have another tab on show by now)
          const S = a.sets.find(path);
          if (!(S && S.lastLoad?.ok && S.set && S.result)) job.error = S?.lastLoad?.error || (a.lastOpenError && same(a.lastOpenError.path, path) ? a.lastOpenError.error : '') || a.lastLoad?.error || 'The drawing set could not be read.';
        }
      } catch (err) { job.error = err?.message || String(err); }
      job.pending = false;
      this.last = job.error ? { ok: false, error: String(job.error).slice(0, 300) } : { ok: true };
    })();
  }

  #stop() {
    if (!this.job?.pending) return ok({ stopped: false, message: 'AI control is not reading a drawing set now.' });
    const was = this.app.stopRead();
    return ok({ stopped: was, message: was ? 'Stopping: the reading ends at its next step. Call state.' : 'Nothing to stop.' });
  }

  /** close: the set on show, or the open set named by set (its id, path or name) or path. */
  async #close(p = {}) {
    const a = this.app;
    const ref = p.set ?? p.path;
    if (ref !== undefined && ref !== null && String(ref).trim() !== '') {
      const { set: S, error } = this.#setOf(ref);
      if (error) return fail(error);
      if (this.job?.pending && same(this.job.path, S.path)) return fail(READING_WORDS);
      const busy = this.#free({ reading: S === a.cur });
      if (busy) return busy;
      await a.closeSet(S);
      this.last = null;
      return ok({ closed: true, name: S.label, path: S.set?.path || S.path, message: `${S.label} is closed; what was checked is saved with it.`, sets: this.#sets() });
    }
    if (this.job?.pending) return fail(READING_WORDS);
    const no = this.#access();
    if (no) return no;
    const busy = this.#free();
    if (busy) return busy;
    await a.closeSet();
    this.last = null;
    return ok({ closed: true, message: 'The drawing set on show is closed; what was checked is saved with it.', sets: this.#sets() });
  }

  /** switch: an open set's tab comes up by its id, path or name (set, or path); every other action then works on it. */
  async #switch(p = {}) {
    const a = this.app;
    const ref = p.set ?? p.path;
    if (ref === undefined || ref === null || String(ref).trim() === '') return fail(`switch needs set: an open set's id, path or name (state lists them under sets: ${a.sets.list.map((x) => x.id).join(', ') || 'none open'}).`);
    const { set: S, error } = this.#setOf(ref);
    if (error) return fail(error);
    const busy = this.#free({ reading: false });
    if (busy) return busy;
    if (S !== a.cur) await a.activate(S);
    return this.#state({});
  }

  async #save() {
    const no = this.#access();
    if (no) return no;
    await this.app.saving;
    return ok({ saved: true, message: 'The review is saved on disk.' });
  }

  // ───────────────────────────── looking ─────────────────────────────

  async #snapshot(p) {
    const a = this.app;
    const busy = this.#free();
    if (busy) return busy;
    let row = null, n = null;
    if (p.id) {
      row = a.model.byId.get(String(p.id));
      if (!row) return fail(`There is no item "${p.id}". rows and to_check give ids.`);
      n = row.page;
    } else {
      const s = findSheet(a.model, { sheet: p.sheet, page: Number.isInteger(p.page) ? p.page : undefined });
      if (!s) return fail(p.sheet || p.page ? `There is no sheet "${p.sheet ?? p.page}". sheets lists them.` : 'snapshot needs id (a row), sheet (its number, "M-101") or page (1 is the first).');
      n = s.n;
    }
    if (n == null) return fail('That item is on a sheet the open set does not have.');
    let box = null;
    if (p.box !== undefined) {
      if (!Array.isArray(p.box) || p.box.length !== 4 || !p.box.every(Number.isFinite)) return fail('box must be [x0, y0, x1, y1] in sheet points.');
      box = [Math.min(p.box[0], p.box[2]), Math.min(p.box[1], p.box[3]), Math.max(p.box[0], p.box[2]), Math.max(p.box[1], p.box[3])];
    }
    const px = Math.min(1600, Math.max(200, Math.floor(Number(p.max_px)) || 1100));
    if (row) await a.pickRow(row.id, { reveal: false }); else await a.pickSheet(n);
    // (a row's picture outlines it in orange; a box is looked at plain, the sheet whole when neither is given)
    const target = box || (row?.box && row.box.length === 4 ? row.box : null);
    const pic = await a.view.picture(target, { px, maxPx: px, whole: !target });
    if (!pic) return fail('The sheet could not be drawn.');
    const sheet = a.model.sheets.find((s) => s.n === n);
    return ok({
      image: String(pic.dataUrl).replace(/^data:[^,]*,/, ''), mime: 'image/png', width: pic.canvas.width, height: pic.canvas.height,
      page: n, sheet: sheet?.number, ...(target ? { box: target.map((v) => Math.round(v * 10) / 10) } : {}), ...(row ? { id: row.id } : {}),
    });
  }

  // ───────────────────────────── reviewing ─────────────────────────────

  /** The rows an accept / reject / reset names: by ids, or by what matches. -> { rows } | a refusal */
  #target(p, verb) {
    const a = this.app;
    if (p.all_matching === true) {
      if (verb === 'reset') return fail('reset takes ids.');
      if (!p.list) return fail(`${verb} with all_matching needs list (a list id from lists).`);
      const l = findList(a.model, p.list);
      if (!l) return fail(`There is no list "${p.list}". lists gives the ids.`);
      const key = p.sheet ? sheetKey(p.sheet) : '';
      if (key && !findSheet(a.model, { sheet: p.sheet })) return fail(`There is no sheet "${p.sheet}". sheets lists them.`);
      const status = p.status || 'check';
      const rows = l.rows.filter((r) => (!key || sheetKey(r.sheet) === key) && effective(r, a.review).status === status);
      if (rows.length > MATCH_MAX) return fail(`${rows.length} rows match: at most ${MATCH_MAX} at a time. Narrow it with sheet.`);
      return { rows };
    }
    if (!Array.isArray(p.ids) || !p.ids.length) return fail(`${verb} needs ids (item ids from rows or to_check), or all_matching: true with list.`);
    if (p.ids.length > IDS_MAX) return fail(`At most ${IDS_MAX} ids at a time.`);
    const rows = [];
    const missing = [];
    for (const id of p.ids) { const r = a.model.byId.get(String(id)); if (r) rows.push(r); else missing.push(String(id)); }
    // (run ids change when the set is read again: the counter says which reading the ids came from)
    const runs = p.ids.some((id) => /^p\d+:r:/.test(String(id)));
    if (p.read === undefined || p.read === null) {
      if (runs) return fail(`Duct run ids change each time the set is read: pass read (now ${a.readSeq}) from the answer the ids came from.`);
    } else if (Number(p.read) !== a.readSeq) {
      return fail(`The set was read again since those ids were given (read is ${a.readSeq} now, you gave ${p.read}). Get the ids again with rows or to_check.`);
    }
    return { rows, missing };
  }

  /** accept | reject | reset, row by row: the person's own work is never touched. */
  async #decide(verb, p) {
    const a = this.app;
    const busy = this.#free();
    if (busy) return busy;
    const t = this.#target(p, verb);
    if (t.ok === false) return t;
    let review = a.review;
    let done = 0;
    const skipped = [];
    for (const id of t.missing || []) skipped.push({ id, why: 'there is no such item' });
    for (const row of t.rows) {
      const it = review.items?.[row.id] || null;
      const e = effective(row, review);
      const skip = (why) => skipped.push({ id: row.id, why });
      if (isGlyphRow(row) || row.list === 'changes') { skip(row.list === 'changes' ? 'a change since the earlier set: the person decides' : 'a character is learned by the person, not by AI'); continue; }
      if (it && it.by !== 'ai') { skip('the person already checked, edited or left it out'); continue; }
      if (verb === 'reset') {
        if (!it) { skip('nothing was done to it'); continue; }
        review = clearItem(review, row);
        done++;
        continue;
      }
      if (verb === 'accept') {
        if (it?.ai) { skip('its values are from AI: the person accepts those'); continue; }
        if (!it && e.status === 'omitted') { skip('left out as existing work: the person decides'); continue; }
        if (it && it.s === 'accepted' && !it.omit) { skip('already accepted by AI'); continue; }
        review = setItem(review, row, { s: 'accepted', omit: false, by: 'ai' });
        done++;
        continue;
      }
      // reject
      if (it?.omit) { skip('already left out by AI'); continue; }
      if (!it && e.status === 'omitted') { skip('already left out'); continue; }
      review = setItem(review, row, { s: 'edited', omit: true, by: 'ai' });
      done++;
    }
    if (done) {
      await a.applyReview(review);
      this.toast(`AI control ${verb === 'accept' ? 'checked' : verb === 'reject' ? 'left out' : 'took back its work on'} ${done} row${done === 1 ? '' : 's'}. They are marked AI on the review list.`);
    }
    const left = a.model.lists.reduce((n, l) => n + countOf(l.rows, a.review).check, 0);
    return ok({ [verb === 'accept' ? 'accepted' : verb === 'reject' ? 'left_out' : 'reset']: done, skipped: skipped.slice(0, 20), skipped_total: skipped.length, to_check_left: left, read: a.readSeq });
  }

  async #fix(p) {
    const a = this.app;
    const busy = this.#free();
    if (busy) return busy;
    if (!p.id) return fail('fix needs id (an item id from rows or to_check) and values {key: text}; row gives the keys that can be changed.');
    if (!p.values || typeof p.values !== 'object' || Array.isArray(p.values) || !Object.keys(p.values).length) return fail('fix needs values: {key: text}; row gives the keys that can be changed.');
    const t = this.#target({ ids: [p.id], read: p.read }, 'fix');
    if (t.ok === false) return t;
    const row = t.rows[0];
    if (!row) return fail(`There is no item "${p.id}". rows and to_check give ids.`);
    if (isGlyphRow(row) || row.list === 'changes') return fail(row.list === 'changes' ? 'A change since the earlier set is the person\'s to decide.' : 'A character is learned by the person, not by AI.');
    const it = a.review.items?.[row.id] || null;
    if (it && it.by !== 'ai') return fail('The person already checked, edited or left out this row: AI control does not overwrite that.');
    if (!row.fields.length) return fail('Nothing on this row can be changed (row lists what can).');
    const keys = new Set(row.fields.map((f) => f.key));
    const unknown = Object.keys(p.values).filter((k) => !keys.has(k));
    const { cells, left } = a.aiCellsFor(row, p.values);
    const why = [...unknown.map((k) => `${k}: no such value on this row (${[...keys].join(', ')})`), ...left];
    if (!Object.keys(cells).length) return fail(`Nothing was changed: ${why.join('; ') || 'no value given'}.`);
    await a.applyReview(setItem(a.review, row, { s: 'edited', cells, omit: false, ai: { model: AI_NAME, at: new Date(this.now()).toISOString() }, by: 'ai' }));
    this.toast(`AI control changed ${row.label}. It stays to check, marked AI, until you accept it.`);
    return ok({ id: row.id, changed: Object.keys(cells), left: why, status: 'check', note: 'It stays to check and marked AI until the person accepts it; it goes out as not yet checked.', read: a.readSeq });
  }

  // ───────────────────────────── sending and exporting ─────────────────────────────

  /** The takeoff group (a sheet's plan views together) a send names. -> { g } | a refusal */
  #group(p, { allowAll = false } = {}) {
    const a = this.app;
    if (allowAll && String(p.sheet || '').toLowerCase() === 'all') return { g: 'all' };
    const choices = a.sendChoices();
    if (!choices.length) return fail('No plan view was read in this set, so there is no takeoff to send. plans lists the plan views.');
    let pick = choices;
    if (p.sheet) {
      pick = choices.filter((c) => sheetKey(c.sheet) === sheetKey(p.sheet));
      if (!pick.length) return fail(`There is no takeoff for sheet "${p.sheet}". plans lists them (sheet and group).`);
    }
    if (Number.isInteger(p.group)) {
      pick = pick.filter((c) => c.i === p.group);
      if (!pick.length) return fail(`There is no takeoff group ${p.group}${p.sheet ? ` on sheet ${p.sheet}` : ''}. plans lists them.`);
    }
    if (pick.length > 1) return fail(`${p.sheet ? `Sheet ${p.sheet} has` : 'The set has'} ${pick.length} takeoffs: pass sheet${p.sheet ? ' and group' : ''} (plans lists them: ${pick.slice(0, 6).map((c) => `${c.sheet} group ${c.i}`).join(', ')}).`);
    return { g: pick[0] };
  }

  #unchecked() {
    const a = this.app;
    return a.model.lists.reduce((n, l) => n + countOf(l.rows, a.review).check, 0);
  }

  /** The step bar's state (steps.js), as the person's screen shows it. */
  #steps() {
    const st = this.app.stepsNow();
    const picked = this.app.pickChoices();
    return {
      current_step: st.current, rows_to_check: st.toCheck, sheets_found: st.found, sheets_picked: st.picked,
      steps: st.steps.map((x) => ({ step: x.n, name: x.label, state: x.state, can_press: x.enabled, ...(x.note ? { note: x.note } : {}), ...(x.why && !x.enabled ? { why_not: x.why } : {}) })),
      sheets: picked.map((c) => ({ sheet: c.sheet, group: c.i, label: c.label, picked: c.picked })),
      ...(st.sendAnyway ? { send_anyway: `${st.toCheck} rows are still to check: a send goes on, they go out as not yet checked` } : {}),
    };
  }

  /** Step 3 by AI control: the sheets (numbers) a send takes. */
  async #pick(p) {
    const a = this.app;
    const busy = this.#free();
    if (busy) return busy;
    const all = a.pickChoices();
    if (!all.length) return fail('No plan view was read in this set, so there is no sheet to pick. plans lists the plan views.');
    if (!Array.isArray(p.sheets)) return fail('pick needs sheets: an array of sheet numbers ("M-101"), "all" for every sheet, or [] for none. steps lists them.');
    const want = p.sheets.map((x) => String(x));
    const keys = new Set();
    if (want.some((x) => x.toLowerCase() === 'all')) for (const c of all) keys.add(c.plans[0]);
    else for (const w of want) {
      const hit = all.filter((c) => sheetKey(c.sheet) === sheetKey(w));
      if (!hit.length) return fail(`There is no sheet "${w}" with a plan view. steps lists them (${all.slice(0, 8).map((c) => c.sheet).join(', ')}).`);
      for (const c of hit) keys.add(c.plans[0]);
    }
    await a.applyPicks([...keys]);
    return ok(this.#steps());
  }

  async #send(p) {
    const a = this.app;
    const busy = this.#free();
    if (busy) return busy;
    if (p.to !== 'takeoff' && p.to !== 'shop_drawing' && p.to !== 'almostcam') return fail('send needs to: "takeoff" (AlmostCAD TAKEOFF), "shop_drawing" (TAKEOFF, then the auto shop drawing) or "almostcam".');
    if (p.to === 'takeoff' || p.to === 'shop_drawing') {
      const shop = p.to === 'shop_drawing';
      // no sheet named: the sheets step 3 of the step bar picked (every sheet when none was picked: #group asks which when
      // there are several)
      const picked = !p.sheet && Array.isArray(a.review?.sendPicks) ? a.pickedGroups() : [];
      let groups;
      if (picked.length) groups = picked;
      else { const t = this.#group(p); if (t.ok === false) return t; groups = [t.g]; }
      const sent = [];
      let waiting = '';
      for (let i = 0; i < groups.length; i++) {
        // (several sheets: each waits for the one before to be open, in a design of its own after the first)
        const x = await a.sendTakeoffFor(groups[i], { wait: groups.length > 1, newDesign: i > 0, shopDrawing: shop });
        if (x.refused) return fail(x.refused);
        if (x.error) return fail(`Not sent to AlmostCAD: ${x.error}`);
        const r = x.r || {};
        if (r.ok === false) return fail(`AlmostCAD could not open it: ${r.error || 'no answer'}${r.file ? ` (the takeoff is saved as ${baseName(r.file)} beside the set)` : ''}`);
        if (r.cancelled) { waiting = `the person kept the takeoff open in AlmostCAD: ${x.name} was not opened`; break; }
        if (r.queued) waiting = r.queued === 'asked' ? `a takeoff is open in AlmostCAD: it asks the person first${shop ? ', then makes the shop drawing' : ''}` : 'AlmostCAD opens it once its recovery question is answered';
        sent.push({ name: x.name, file: r.file ? baseName(r.file) : undefined, ...(r.shopDrawing ? { shop_drawing: r.shopDrawing } : {}) });
      }
      if (!sent.length) return fail(waiting || 'Nothing was sent.');
      this.toast(`AI control sent ${sent.map((x) => x.name).join(', ')} to AlmostCAD TAKEOFF${shop ? ' and asked for the shop drawing' : ''}.`);
      return ok({
        sent: p.to, ...(sent.length === 1 ? sent[0] : { sheets: sent }), ...(waiting ? { waiting } : {}),
        still_to_check: this.#unchecked(), note: 'Rows still to check, and values from AI, go out as not yet checked. AlmostCAD is in front: use the takeoff tool on it.',
      });
    }
    const t = this.#group(p, { allowAll: true });
    if (t.ok === false) return t;
    const x = await a.sendJductcamFor(t.g);
    if (x.refused) return fail(x.refused);
    if (x.error) return fail(`Not sent to AlmostCAM: ${x.error}`);
    const r = x.r || {};
    if (!r.ok) return fail(`AlmostCAM did not take it: ${r.error || 'no answer'}${r.file ? ` (the job is saved as ${baseName(r.file)} beside the set, for FILE > IMPORT in AlmostCAM)` : ''}`);
    this.toast(`AI control sent job "${r.name}" to AlmostCAM.`);
    return ok({ sent: 'almostcam', job: r.name, pieces: r.items_total, read_ok: r.items_ok, to_look_at: (r.item_errors || 0) + (r.items_asked || 0), still_to_check: this.#unchecked() });
  }

  async #export(p) {
    const a = this.app;
    const busy = this.#free();
    if (busy) return busy;
    const format = p.format;
    if (!['csv', 'takeoff_json', 'job_json'].includes(format)) return fail('export needs format: csv, takeoff_json or job_json.');
    if (!p.path || !absolute(p.path)) return fail('export needs path: the absolute path of the file to write (C:\\...\\name.csv or .json).');
    const want = format === 'csv' ? /\.csv$/i : /\.json$/i;
    if (!want.test(p.path)) return fail(`A ${format} file is named .${format === 'csv' ? 'csv' : 'json'}.`);
    let data;
    if (format === 'csv') data = a.csvTextFor();
    else if (format === 'takeoff_json') {
      const t = this.#group(p);
      if (t.ok === false) return t;
      data = a.takeoffJsonFor(t.g);
      if (!data) return fail('Nothing to write: no duct run or air device of that sheet is in the takeoff.');
    } else {
      const t = this.#group(p, { allowAll: true });
      if (t.ok === false) return t;
      const job = await a.jductcamJobFor(t.g);
      if (job.refused) return fail(job.refused);
      data = JSON.stringify(job.doc, null, 1);
    }
    try {
      const w = await a.host.writeFile({ path: p.path, data, overwrite: p.overwrite === true });
      return ok({ written: baseName(w.path || p.path), bytes: w.size, still_to_check: this.#unchecked() });
    } catch (err) {
      const m = String(err?.message || err);
      return fail(/already exists/.test(m) ? `${baseName(p.path)} already exists: pass overwrite: true to replace it, or name another file.` : `The file was not written: ${m}`);
    }
  }
}

/**
 * What the page answers: only AlmostTakeoff's own tool, for the desktop app. { method, params } -> { ok, result } | { ok: false, error }
 */
export function takeoffGate(app, auto) {
  return async (msg) => {
    if (!msg || msg.method !== 'almosttakeoff') return fail('AlmostTakeoff answers the almosttakeoff tool only.');
    if (!app.host?.isDesktop) return fail('AI control reads drawing sets in the AlmostCAD desktop app.');
    return auto.call(msg.params);
  };
}
