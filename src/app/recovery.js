// Autosave and crash recovery in AlmostCAD (the e-hub batch). Built on the autosave that was there (a copy of a design
// with unsaved changes in %APPDATA%\AlmostCAD\autosave, written through a temp file and a rename):
//   - a recovery copy every minute while there is something new (Preferences > Auto-save every, 1 minute by default),
//     and at once when the hub shows another tab; each copy carries the design's name and the file it was last saved to
//   - a clean save takes the copy away, and so does closing with Don't Save (the hub asks, or a design's tab closed); so a
//     copy found at start-up is work a crash (or a killed program) left. Since 0.112.0 every open design (a tab each)
//     keeps its own copy, and each one recovered opens in a tab of its own
//   - at start-up RECOVER UNSAVED WORK lists each such design: Open Recovered (the copy, unsaved, saving back to its
//     file), Open Last Saved (the file as it was last saved; the copy goes), Discard; Later keeps them for next time
//     (File > Recover Unsaved Work… opens the list again)
import { h, toast, modal, iconEl } from '../ui/dom.js';
import { host } from '../io/host.js';
import { Doc } from '../doc/document.js';
import { designName } from '../io/designfile.js';

/** Minutes between recovery copies when the preference is not set (Preferences > Auto-save every). */
export const RECOVERY_MINUTES = 1;
/** The Auto-save choices (minutes; 0 = Off). */
export const AUTOSAVE_CHOICES = [[0, 'Off'], [1, '1 minute'], [2, '2 minutes'], [5, '5 minutes'], [10, '10 minutes']];

/**
 * Preferences saved before the recovery copies came: the old 5-minute default becomes a copy every minute (Off stays
 * off). In place; -> true when it changed something (then the preferences are saved).
 */
export function migrateAutosavePref(p) {
  if (!p || p.recoveryV2) return false;
  p.recoveryV2 = true;
  if (Number(p.autosaveMinutes) > RECOVERY_MINUTES) p.autosaveMinutes = RECOVERY_MINUTES;
  return true;
}

/** "Today 3:42 PM", "Oct 20 3:42 PM": when a copy was written, in words. Pure (now given for tests). */
export function whenWords(time, now = Date.now()) {
  const d = new Date(time);
  if (!Number.isFinite(d.getTime())) return '';
  const t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const n = new Date(now);
  if (d.toDateString() === n.toDateString()) return `Today ${t}`;
  const y = new Date(now - 86400000);
  if (d.toDateString() === y.toDateString()) return `Yesterday ${t}`;
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${t}`;
}

/**
 * What a recovered copy holds, in a few words, so copies with the same name tell apart (round 7: two rows both
 * "Untitled", one a takeoff of a floor plan): its takeoff ("takeoff M201 ... · 28 duct lines"), else ''.
 */
export function copyWhat(text) {
  let d = null;
  try { d = JSON.parse(text); } catch { return ''; }
  const data = d?.data || d;
  const job = data?.takeoff?.job;
  if (!job) return '';
  const n = Array.isArray(job.runs) ? job.runs.length : 0;
  return `takeoff ${String(job.name || job.sheet?.name || '').trim() || 'with no name'}${n ? ` · ${n} duct line${n === 1 ? '' : 's'}` : ''}`;
}

/** The copies to offer: every one but those of the designs open now (an id or a list of ids), newest first. Pure. */
export function copiesToOffer(list, openIds) {
  const open = new Set((Array.isArray(openIds) ? openIds : [openIds]).filter(Boolean));
  return (Array.isArray(list) ? list : []).filter((c) => c && c.id && !open.has(c.id) && typeof c.text === 'string').sort((a, b) => b.time - a.time);
}

export function installRecovery(App) {
  const P = App.prototype;

  /** The open designs (0.112.0: one per tab), else the one design. */
  const openDocs = (app) => (app.docs?.length ? app.docs : app.doc ? [app.doc] : []);

  /** Counts a design's changes (default: the one shown), so its copy is written only when there is something new. */
  P.watchRecovery = function (doc = this.doc) {
    if (!doc || doc._recWatched) return;
    doc._recWatched = true;
    doc._recGen = 1;
    doc._recWritten = 0;
    doc.on('changed', () => { doc._recGen++; });
  };

  /** Writes a copy of every open design with unsaved changes not in its last copy. -> true when one was written. */
  P.writeRecovery = async function () {
    let any = false;
    for (const d of openDocs(this)) {
      if (!d?.dirty || d._recWritten === d._recGen) continue;
      const gen = d._recGen;
      try {
        const r = await host.autosaveWrite({ id: d.data.id, text: d.serialize(), name: d.name, path: d.path || '' });
        if (r === null) continue; // browser storage blocked: nothing kept
        d._recWritten = gen;
        any = true;
      } catch (e) {
        console.warn('recovery copy not written', e);
      }
    }
    return any;
  };

  /** Takes the recovery copy of a design away (default: the one shown). */
  P.clearRecovery = async function (id = this.doc?.data?.id) {
    if (!id) return;
    try { await host.autosaveClear(id); } catch { /* none, or the folder is gone */ }
    for (const d of openDocs(this)) if (d.data?.id === id) d._recWritten = 0;
  };

  /** The timer (Preferences > Auto-save every: minutes, 0 = off). */
  P.setupAutosave = function () {
    clearInterval(this._autosave);
    this._autosave = null;
    const m = Number(this.prefs.autosaveMinutes);
    if (!(m > 0)) return;
    this._autosave = setInterval(() => { this.writeRecovery(); }, m * 60000);
  };

  /** What the hub asks: 'now' (another tab is shown) writes the copy, 'discard' (closed with Don't Save) takes it away. */
  P.recoveryRequest = async function (kind) {
    if (kind === 'discard') { for (const d of openDocs(this)) await this.clearRecovery(d.data?.id); return true; }
    return this.writeRecovery();
  };

  /** At start-up, and from File > Recover Unsaved Work…: the copies a crash left, one row each. */
  P.offerRecovery = async function ({ quiet = true } = {}) {
    let list = [];
    try { list = copiesToOffer(await host.autosaveList(), openDocs(this).map((d) => d.data?.id)); } catch { list = []; }
    if (!list.length) { if (!quiet) toast('There is no unsaved work to recover', 'info', 2500); return null; }
    return openRecoveryDialog(this, list);
  };
}

/** RECOVER UNSAVED WORK: a row per design with Open Recovered / Open Last Saved / Discard; Later keeps the rest. */
async function openRecoveryDialog(app, list) {
  const rows = h('div', { class: 'rec-list' });
  const left = new Set(list.map((c) => c.id));
  let m = null;
  const done = (id) => {
    left.delete(id);
    rows.querySelector(`[data-id="${CSS.escape(id)}"]`)?.remove();
    if (!left.size) m?.close();
  };
  const exists = new Map();
  await Promise.all(list.map(async (c) => {
    let ok = false;
    try { ok = !!c.path && !!(await host.fileExists(c.path)); } catch { ok = false; }
    exists.set(c.id, ok);
  }));
  for (const c of list) {
    let name = c.name;
    if (!name) { try { name = Doc.parse(c.text).name; } catch { name = 'Untitled'; } }
    const saved = c.path ? (exists.get(c.id) ? c.path : `${c.path} (not found)`) : 'Never saved';
    const openRecovered = h('button', { class: 'btn small primary', title: 'Open the recovered copy: it is unsaved until you save it' }, 'Open Recovered');
    const openSaved = h('button', { class: 'btn small', title: exists.get(c.id) ? `Open ${c.path} as it was last saved (the recovered changes go)` : 'The design was never saved, or its file is not there' }, 'Open Last Saved');
    openSaved.disabled = !exists.get(c.id);
    const discard = h('button', { class: 'btn small', title: 'Throw the recovered changes away' }, 'Discard');
    openRecovered.onclick = async () => {
      let doc;
      try { doc = Doc.parse(c.text); } catch (e) { toast(`The recovered copy of ${name} could not be read: ${e.message}`, 'error', 5000); return; }
      doc.path = c.path || null;
      doc.data.name = designName(name);
      doc.dirty = true;
      doc.edited = true;
      doc._versionNote = 'Recovered unsaved work'; // --- 0.113.0 c114v --- its Save is a version that says so
      // (0.112.0) each design recovered opens in a tab of its own; the list stays up for the others
      done(c.id);
      await app.addDoc(doc);
      toast(`${name} recovered: save it to keep it`, 'ok', 4000);
    };
    openSaved.onclick = async () => {
      let f;
      try { f = await host.openPath(c.path); } catch (e) { toast(`${c.path} could not be opened: ${e.message}`, 'error', 5000); return; }
      await app.clearRecovery(c.id);
      done(c.id);
      await app.openDocument(f);
    };
    discard.onclick = async () => { await app.clearRecovery(c.id); done(c.id); };
    rows.append(h('div', { class: 'rec-row', dataset: { id: c.id } },
      iconEl('file-menu', 'rec-ico'),
      h('div', { class: 'rec-text' }, h('div', { class: 'rec-name' }, name), h('div', { class: 'rec-sub', title: saved }, `Recovered ${whenWords(c.time)} · ${saved}${copyWhat(c.text) ? ` · ${copyWhat(c.text)}` : ''}`)),
      h('div', { class: 'rec-btns' }, openRecovered, openSaved, discard)));
  }
  const body = h('div', { class: 'rec-body' },
    h('div', { class: 'rec-lead' }, list.length === 1 ? 'AlmostCAD closed before this design was saved. Choose what to do with it.' : 'AlmostCAD closed before these designs were saved. Choose what to do with each.'),
    rows);
  // (while it is up, what is sent to AlmostCAD waits for it: app.recoveryOffer, settled when it closes)
  let closed;
  const offer = new Promise((r) => { closed = r; });
  m = modal({
    title: 'RECOVER UNSAVED WORK', key: 'modal:RECOVER UNSAVED WORK', body, width: 640, cls: 'rec-modal', buttons: [{ label: 'Later' }],
    onClose: () => { if (app.recoveryOffer === offer) app.recoveryOffer = null; closed(); },
  });
  app.recoveryOffer = offer;
  setTimeout(() => m.el.querySelector('.rec-row .btn.primary')?.focus(), 0);
  return m;
}
