// AlmostTakeoff's open drawing sets (the file tabs): the list of what is open, which one shows, and the questions asked
// of it - is this set open already, which tab comes up when one closes, which is next.
// Pure (Node-tested, test/jdtakeoff-sets.test.mjs): the page (app.js) keeps one SetSession per entry and draws the tabs.

/** A path as two spellings of it compare: slashes one way, case folded (Windows paths), no trailing slash. */
export const pathKey = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

let nextId = 1;

/**
 * What one open set holds. The page's per-set fields (the result, the review and its undo, the list / row / sheet on
 * show, the layers, the reading in progress, the recovery copy's counters) live here; the page reads and writes the one
 * of the set on show through its own getters, so a set read in the background fills its own session while another shows.
 */
export class SetSession {
  constructor({ path = '', name = '' } = {}) {
    this.id = `set${nextId++}`;
    this.path = String(path || '');
    this.name = String(name || '');
    this.set = null; // { path, name, size, mtime } once read
    this.setBytes = null;
    this.sheetPdf = null;
    this.result = null;
    this.model = null;
    this.review = null;
    this.reviewKey = null;
    this.setHash = null;
    this.listId = null;
    this.rowId = null;
    this.sheetN = null;
    this.changes = null;
    this.savedAt = null;
    this.aiOnly = false;
    this.layers = { cache: new Map(), ident: null, busy: new Map(), folded: new Set() };
    this.saving = null;
    this.readSeq = 0;
    this.lastLoad = null;
    this.loading = null; // { since, path } while a read runs
    this.readSignal = null;
    this.readBusy = null; // the reading's overlay (shown while this set shows) and its words
    this.progress = ''; // the reading's words, on the tab
    this.place = null; // the sheet's zoom and position when another tab came up
    this.sort = { key: null, dir: 1 }; // the list's sort
    this.scroll = { sheets: 0, found: 0, rows: 0 };
    this.recGen = 0; // the recovery copy's counters (recovery.js)
    this.recWritten = 0;
    this.recId = null;
  }


  /** The name the tab shows. */
  get label() { return (this.set && this.set.name) || this.name || 'Drawing set'; }

  /** A reading is under way. */
  get reading() { return !!this.loading; }
}

/** The open sets, in tab order, and the one showing. */
export class OpenSets {
  constructor() {
    this.list = [];
    this.activeId = null;
  }

  get length() { return this.list.length; }

  get active() { return this.list.find((s) => s.id === this.activeId) || null; }

  byId(id) { return this.list.find((s) => s.id === id) || null; }

  /** The open set with this path (two spellings of one path are one set), or null. */
  find(path) {
    const k = pathKey(path);
    return k ? this.list.find((s) => pathKey(s.path) === k) || null : null;
  }

  /**
   * Opens `path` as a tab at the end: a set that is open already is not opened twice (its session comes back,
   * existed: true). The one opened is the active one.
   * -> { session, existed }
   */
  open({ path, name }) {
    const had = this.find(path);
    if (had) { this.activeId = had.id; return { session: had, existed: true }; }
    const session = new SetSession({ path, name });
    this.list.push(session);
    this.activeId = session.id;
    return { session, existed: false };
  }

  /** Makes a set the active one. -> the session, or null when it is not open. */
  activate(id) {
    const s = this.byId(id);
    if (s) this.activeId = s.id;
    return s;
  }

  /**
   * Closes a set. The tab that comes up: the one that was to its right, else the one to its left, else none (the start
   * screen). -> { next: session | null, closed }
   */
  close(id) {
    const i = this.list.findIndex((s) => s.id === id);
    if (i < 0) return { next: this.active, closed: null };
    const [closed] = this.list.splice(i, 1);
    if (this.activeId === id) this.activeId = (this.list[i] || this.list[i - 1] || null)?.id || null;
    return { next: this.active, closed };
  }

  /** The set after (d = 1) or before (d = -1) the active one, going round; null when there is no other. */
  step(d = 1) {
    if (this.list.length < 2) return null;
    const i = Math.max(0, this.list.findIndex((s) => s.id === this.activeId));
    const n = this.list.length;
    return this.list[(((i + (d < 0 ? -1 : 1)) % n) + n) % n];
  }

}

/** The tab's tooltip: the whole name and path, what is going on. */
export function tabTip(s) {
  const lines = [s.label];
  if (s.path && s.path !== s.label) lines.push(s.path);
  if (s.reading) lines.push(s.progress || 'Reading…');
  return lines.join('\n');
}
