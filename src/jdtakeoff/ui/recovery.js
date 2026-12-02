// AlmostTakeoff's crash recovery (the e-hub batch). Its work — the review of a drawing set — is kept on disk as it is
// done (each change at once, through a temp file and a rename), so a crash loses no check. What a crash does lose is
// where the work stood: which set was open, the review as the page held it (also when its last write failed), the
// list, row and sheet on show. That is the recovery copy: written every 60 s while something changed and when the hub
// shows another tab (userData/jdtakeoff/recovery, electron/recovery.cjs), taken away when the tab or the window closes
// cleanly. At the next start RECOVER UNSAVED WORK (the kit's dialog, JDPDF src/ui/recovery.js) offers it: Open
// Recovered (the set with that review, at that row), Open Last Saved (the set with its review as kept on disk), Discard.
import { recoveryDialog, whenWords, RECOVERY_SECONDS } from '@jdpdf/ui/recovery.js';
import { toast } from '@jdpdf/ui/dom.js';

/** A recovery copy's id for a set's review key (one copy per set). */
export const takeoffRecoveryId = (key) => `takeoff-${String(key || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 60) || 'set'}`;

/** What the copy holds (pure, Node-tested): the set, its review, where it was. */
export function takeoffCopy(app) {
  if (!app?.set || !app.reviewKey) return null;
  return {
    v: 1, set: { path: app.set.path, name: app.set.name, size: app.set.size, mtime: app.set.mtime }, key: app.reviewKey,
    review: app.review, list: app.listId || null, row: app.rowId || null, sheet: app.sheetN || null,
  };
}

/** A copy read back, or null when it is not one. */
export function readTakeoffCopy(text) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || o.v !== 1 || !o.set || typeof o.set.path !== 'string' || typeof o.key !== 'string') return null;
  return o;
}

export class TakeoffRecovery {
  constructor(app) {
    this.app = app;
    this.host = app.host;
    this.timer = null;
  }

  get available() { return typeof this.host.recoveryWrite === 'function'; }

  /** The sets open (one copy each). */
  #sessions() { return this.app.sets?.list || []; }

  start() {
    if (!this.available || this.timer) return;
    this.timer = setInterval(() => { this.write(); }, RECOVERY_SECONDS * 1000);
  }

  /** Something the copy of a set holds changed (its review, the set): the set on show unless one is named. */
  bump(s = this.app.cur) { if (s) s.recGen++; }

  /** A set was opened (or let go of): the copy kept for what it was before goes when its id changed, this one's is due. */
  async opened(s = this.app.cur) {
    if (!s) return;
    const id = s.set && s.reviewKey ? takeoffRecoveryId(s.reviewKey) : null;
    if (s.recId && s.recId !== id) await this.clear(s.recId);
    s.recId = id;
    this.bump(s);
  }

  /** A set's tab closed: its copy goes. */
  async release(s) {
    if (!s) return;
    const id = s.recId;
    s.recId = null;
    s.recWritten = s.recGen;
    await this.clear(id);
  }

  /** Writes the copy of every open set that changed since its last one. -> true when one was written. */
  async write() {
    if (!this.available) return false;
    let any = false;
    for (const s of this.#sessions()) {
      if (s.recWritten === s.recGen) continue;
      const copy = takeoffCopy(s);
      if (!copy) continue;
      const gen = s.recGen;
      try {
        await this.host.recoveryWrite({ id: takeoffRecoveryId(copy.key), name: copy.set.name, path: copy.set.path, data: JSON.stringify(copy) });
        s.recWritten = gen;
        any = true;
      } catch (err) {
        console.warn('recovery copy not written', err);
      }
    }
    return any;
  }

  /** Takes a copy away (a settings-folder id). */
  async clear(id) {
    if (!this.available || !id) return;
    try { await this.host.recoveryClear(id); } catch { /* none */ }
    for (const s of this.#sessions()) if (s.recId === id) s.recWritten = -1;
  }

  /** What the hub asks: 'now' (another tab shows) writes the copies, 'discard' (closed cleanly) takes every one away. */
  async request(kind) {
    if (kind === 'discard') {
      for (const s of this.#sessions()) { await this.clear(s.recId); s.recWritten = s.recGen; }
      return true;
    }
    return this.write();
  }

  /** At start-up: the copy a crash left (none: nothing shows). */
  async offer() {
    if (!this.available) return null;
    let list = [];
    try { list = (await this.host.recoveryList()) || []; } catch { list = []; }
    const open = new Set(this.#sessions().map((s) => s.recId).filter(Boolean));
    list = list.filter((c) => c && c.id && !open.has(c.id));
    if (!list.length) return null;
    const app = this.app;
    const rows = list.map((c) => ({
      id: c.id, name: c.name || 'Drawing set', sub: `Recovered ${whenWords(c.time)} · ${c.path || 'its file is not known'}`, canOpenSaved: !!c.path,
      savedTip: 'Open the set with its review as it was last kept (the recovered copy goes)',
      openRecovered: async () => {
        const r = await this.host.recoveryRead(c.id);
        const copy = r && readTakeoffCopy(r.text);
        if (!copy) throw new Error(`The recovered copy of ${c.name || 'the set'} could not be read`);
        // (the list stays up: each set opens behind it, as a tab, and its row goes; the list closes with its last row)
        // the review as the page held it goes back in its place, then the set opens on it, where it was
        try { await this.host.setReview(copy.key, copy.review); } catch (err) { toast(`The review could not be put back: ${err.message}`, 'error'); }
        await app.openPath(copy.set.path, { lead: `${copy.set.name} recovered`, now: true });
        // (each one comes back as a tab of its own; the one just opened is the set on show)
        if (app.set && app.model && app.set.path === copy.set.path) {
          if (copy.row && app.model.byId.get(copy.row)) await app.pickRow(copy.row);
          else if (copy.sheet && app.model.sheets.some((s) => s.n === copy.sheet)) await app.pickSheet(copy.sheet);
        }
        await this.host.recoveryClear(c.id);
        return true;
      },
      openSaved: async () => {
        await this.host.recoveryClear(c.id);
        await app.openPath(c.path, { now: true });
        return true;
      },
      discard: () => this.host.recoveryClear(c.id),
    }));
    return recoveryDialog({
      lead: rows.length === 1 ? 'AlmostTakeoff closed while this drawing set was open. Its checks are kept as they are made; open it where you were, or as it was last kept.' : 'AlmostTakeoff closed while these drawing sets were open. Choose what to do with each.',
      rows,
    });
  }
}
