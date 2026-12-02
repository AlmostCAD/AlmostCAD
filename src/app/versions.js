// Version history (0.113.0 c114v): every Save keeps the version it replaces, on the person's own drive.
//   - the design file always holds the latest version; the one a Save replaces goes into the versions folder beside it
//     (a hidden "<name>.versions" folder, or one folder for all designs set in Preferences > Versions), numbered v1, v2 ...,
//     with its date, who saved it (the Windows user name), a description (asked for on Save when Preferences say so) and a
//     small picture of the model. At most N versions are kept besides the latest (Preferences, 50); milestones forever
//   - File > Version History… (and a design tab's right-click): the VERSION HISTORY panel lists the versions newest first;
//     Open (an older version in a tab of its own, read-only, "<name> v7"), Promote (that version becomes the latest; the
//     design as it is now is kept as a version too), Compare (two versions in the viewport, the differences listed:
//     versionCompare.js), Save Copy As…, Make Milestone (named, starred, never pruned) and Delete Version (asks; never the
//     latest)
//   - a version opened read-only changes nothing: commands that change the design are refused with what to do instead
//   - a recovered design saves as a new version ("Recovered unsaved work")
// The rules are pure in src/doc/versions.js; the folder is read and written by the host (electron/versions.cjs, or the
// browser's own storage on the web).
import * as THREE from 'three';
import { h, toast, ask, iconEl, promptText, showMenu } from '../ui/dom.js';
import { host } from '../io/host.js';
import { Doc } from '../doc/document.js';
import { uid } from '../core/events.js';
import { designName, SAVE_FILTER, isDesignFile } from '../io/designfile.js';
import { samePath, findOpen } from '../doc/openDocs.js';
import { capturePicture, ONLY_BODIES, turnTo } from '../view/capture.js';
import { shopPanel, section, hint, button, runSection, fill } from '../shop/panel.js';
import { whenWords } from './recovery.js';
import { openCompare, closeCompare } from './versionCompare.js';
import {
  versionPrefs, cleanIndex, planSave, planPromote, planDelete, setMilestone, versionRows, versionTabName, rowTitle, rowSub,
  topNumber, entryOf, versionFile,
} from '../doc/versions.js';

/** The picture kept with each version (pixels). */
export const THUMB_W = 160, THUMB_H = 120;
/** What a recovered design's version says when no description is given. */
export const RECOVERED_NOTE = 'Recovered unsaved work';

/** The desktop shell has the versions calls (an older shell, or a test's stand-in, may not): else versions are skipped. */
export function versionsAvailable() {
  if (!host.isDesktop) return true;
  return typeof globalThis.jdcadHost?.versionsList === 'function';
}

/** The design file a design's versions belong to: its own, or (a version opened read-only) the one it came from. */
export function sourceOf(doc) {
  if (!doc) return { path: null, name: '' };
  if (doc.readOnly) return { path: doc.readOnly.path, name: doc.readOnly.name };
  return { path: doc.path || null, name: doc.name };
}

/** Why a command cannot run on a version opened read-only (null: it can). Commands that only look go on. */
export function readOnlyWords(doc) {
  return `${doc.name} is an older version, open read-only: Promote it in Version History to make it the latest, or Save Copy As to work on a copy`;
}
const LOOKS_ONLY = new Set(['edit.copy', 'motion.home']);
// commands for any workspace that still change the design: refused on a read-only version before they start
const CHANGES_ANYWHERE = new Set(['delete']);

export function installVersions(App) {
  const P = App.prototype;

  P.versionSettings = function () { return versionPrefs(this.prefs); };
  const where = (app, path) => ({ path, folder: app.versionSettings().folder });

  /** A command refused on a read-only version: its words, or null. */
  P.readOnlyRefusal = function (c) {
    if (!this.doc?.readOnly || !c) return null;
    if ((c.context === 'any' && !CHANGES_ANYWHERE.has(c.id)) || LOOKS_ONLY.has(c.id)) return null;
    return readOnlyWords(this.doc);
  };
  /** Throws (in words) when the design shown is a version opened read-only: commit / editState ask first. */
  P.assertWritable = function () {
    if (this.doc?.readOnly) { const e = new Error(readOnlyWords(this.doc)); e.readOnly = true; throw e; }
  };

  /** A small picture of the model as it is drawn now (the design shown, in DESIGN or RENDER), else ''. */
  P.versionPicture = function (doc) {
    try {
      if (doc !== this.doc || this.mode !== 'model' || !['design', 'render'].includes(this.workspace) || !this.vp.bodies.size) return '';
      if (this.versionCompare) return '';
      const vp = this.vp;
      return capturePicture(vp, {
        width: THUMB_W, height: THUMB_H, background: null, hide: ONLY_BODIES, plain: true,
        setup: () => {
          turnTo(vp.nav, 'iso');
          const box = new THREE.Box3();
          for (const b of vp.bodies.values()) if (b.group.visible) box.expandByObject(b.mesh);
          if (box.isEmpty()) vp.fitAll(); else vp.fitBox(box);
        },
      });
    } catch (e) {
      console.warn('version picture', e);
      return '';
    }
  };

  /**
   * The description of the version a Save makes: asked for when Preferences > Versions say so (not on a quiet Save:
   * Save All, the AI), else the design's own note (a recovered design's). -> words, or null (the question cancelled:
   * nothing is saved).
   */
  P.askVersionNote = async function (doc, { quiet = false } = {}) {
    const vs = this.versionSettings();
    const note = doc._versionNote || '';
    if (quiet || !vs.ask || vs.keep === 0 || !versionsAvailable()) return note;
    const r = await promptText('Save version', 'Description', note);
    return r === null ? null : r.trim();
  };

  /**
   * Saves `text` to `path` through write() keeping the file it replaces as a version (versions on, a design file):
   * the replaced file is copied into the versions folder first, then the design written, then the picture and the
   * index. Keeping a version never stops the Save: a failure is said and the design is saved. -> the new latest's number,
   * or null (versions off, or not kept). opts: desc, write (async: writes the design), fresh (a Save As: the file there
   * was just written, nothing to keep).
   */
  P.saveVersioned = async function (doc, path, text, { desc = '', write, fresh = false } = {}) {
    const vs = this.versionSettings();
    const on = vs.keep > 0 && versionsAvailable() && isDesignFile(path);
    if (!on) { if (!fresh) await write(); return null; }
    const at = where(this, path);
    let info = null;
    try { info = await host.versionsList(at); } catch (e) { info = null; toast(`Versions could not be read: ${e.message || e}`, 'warn', 5000); }
    if (!info) { if (!fresh) await write(); return null; }
    const name = designName(path);
    const pic = this.versionPicture(doc);
    let plan = planSave(info.index, { exists: !fresh && info.exists, mtime: info.mtime, user: info.user, desc, thumb: !!pic, keep: vs.keep, path, name });
    if (plan.keepAs) {
      try {
        const r = await host.versionsKeep({ ...at, n: plan.keepAs, text: doc._versionText });
        if (!r?.kept) plan = planSave(info.index, { exists: false, user: info.user, desc, thumb: !!pic, keep: vs.keep, path, name });
      } catch (e) {
        toast(`The version this Save replaces could not be kept: ${e.message || e}`, 'warn', 6000);
        plan = planSave(info.index, { exists: false, user: info.user, desc, thumb: !!pic, keep: vs.keep, path, name });
      }
    }
    if (!fresh) await write();
    try {
      await host.versionsWrite({ ...at, files: pic ? [{ name: plan.latest.thumb, dataUrl: pic }] : [], remove: plan.remove, index: plan.index, ...(host.isDesktop ? {} : { latestText: text }) });
    } catch (e) {
      toast(`Saved, but the version list could not be written: ${e.message || e}`, 'warn', 6000);
    }
    doc._versionText = host.isDesktop ? undefined : text;
    doc._versionNote = '';
    this.emit('versions', { path });
    return plan.latest.n;
  };

  // ------------------------------------------------------------------ opening, promoting, deleting
  /** The versions of a design file as they stand: { info, index } (a file saved before versions: its one row). */
  P.readVersions = async function (path, name = designName(path)) {
    const info = await host.versionsList(where(this, path));
    const index = cleanIndex(info.index, path, name);
    if (!index.latest && info.exists) index.latest = { n: topNumber(index) + 1, time: info.mtime || 0, user: '', desc: '', thumb: '', milestone: false, mname: '' };
    return { info, index };
  };

  /** A version's design text (the latest: the design file itself). */
  P.versionText = async function (path, n, index) {
    const latest = index?.latest?.n === n;
    return (await host.versionsRead({ ...where(this, path), name: latest ? 'latest' : versionFile(n) })).text;
  };

  /** Open version n of a design file: the latest opens the design itself; an older one read-only in a tab of its own. */
  P.openVersion = async function (path, n, { index = null } = {}) {
    const name = designName(path);
    index ||= (await this.readVersions(path, name)).index;
    if (!entryOf(index, n)) throw new Error(`${name} has no version ${n}`);
    if (index.latest?.n === n) {
      const open = findOpen(this.docs, path);
      if (open) { await this.activateDoc(open); return open; }
      const f = host.isDesktop ? await host.openPath(path) : { path, name: `${name}.ac3d`, text: await this.versionText(path, n, index) };
      return this.openDocument(f);
    }
    const already = (this.docs || []).find((d) => d.readOnly && samePath(d.readOnly.path, path) && d.readOnly.n === n);
    if (already) { await this.activateDoc(already); return already; }
    const text = await this.versionText(path, n, index);
    const doc = Doc.parse(text);
    doc.data.id = uid('doc'); // never the design's own id (its recovery copy, the AI's tab ids)
    doc.data.name = versionTabName(name, n);
    doc.readOnly = { path, n, name };
    doc.edited = true; // (a version tab never gives way to the next design opened)
    await this.addDoc(doc);
    toast(`${doc.name} is open read-only`, 'info', 2500);
    return doc;
  };

  /** Why version k of the design at `path` cannot be promoted now (unsaved changes, versions off), or null. */
  P.promoteBlock = function (path, k) {
    const open = findOpen(this.docs, path);
    if (open?.dirty) return `${open.name} has unsaved changes: save or undo them first, then promote v${k}`;
    if (this.versionSettings().keep === 0) return 'Versions are off (Preferences > Versions): turn them on to promote one';
    return null;
  };

  /**
   * Version k becomes the latest: the design as it is now is kept as a version, k's design is saved as the next number
   * ("Promoted from v<k>"). The design open in a tab is shown as promoted. Refused while it has unsaved changes.
   * -> the new latest's number.
   */
  P.promoteVersion = async function (path, k) {
    const name = designName(path);
    const open = findOpen(this.docs, path);
    const why = this.promoteBlock(path, k);
    if (why) throw new Error(why);
    const at = where(this, path);
    const { info, index } = await this.readVersions(path, name);
    const text = await this.versionText(path, k, index);
    const plan = planPromote(index, k, { exists: info.exists, mtime: info.mtime, user: info.user, keep: this.versionSettings().keep, path, name });
    if (plan.keepAs) await host.versionsKeep({ ...at, n: plan.keepAs, text: open?._versionText });
    await host.saveFile({ path, text });
    await host.versionsWrite({ ...at, files: plan.copyThumb ? [{ name: plan.copyThumb[1], copy: plan.copyThumb[0] }] : [], remove: plan.remove, index: plan.index, ...(host.isDesktop ? {} : { latestText: text }) });
    if (open) await this.reloadDoc(open, text);
    this.emit('versions', { path });
    return plan.latest.n;
  };

  /** A design open in a tab takes new contents from its file (Promote): its tab, file and id stay. */
  P.reloadDoc = function (doc, text) {
    return this._docQueue(async () => {
      const nd = Doc.parse(text);
      nd.path = doc.path;
      nd.data.name = doc.data.name;
      nd.data.id = doc.data.id;
      nd._versionText = host.isDesktop ? undefined : text;
      const i = this.docs.indexOf(doc);
      if (i < 0) return;
      if (doc === this.doc) {
        this.dropShown(doc);
        this.docs.splice(i, 1, nd);
        await this._showDoc(nd, { fit: false });
      } else {
        this.dropShown(doc);
        this.docs.splice(i, 1, nd);
        this.renderDocTabs();
      }
    });
  };

  /** Delete older version k (never the latest). */
  P.deleteVersion = async function (path, k) {
    const { index } = await this.readVersions(path);
    const plan = planDelete(index, k);
    await host.versionsWrite({ ...where(this, path), remove: plan.remove, index: plan.index });
    this.emit('versions', { path });
  };

  /** Version k made a milestone named `mname` (on) or not. */
  P.markMilestone = async function (path, k, on, mname = '') {
    const { index } = await this.readVersions(path);
    const next = setMilestone(index, k, on, mname);
    await host.versionsWrite({ ...where(this, path), index: next });
    this.emit('versions', { path });
    return entryOf(next, k);
  };

  /** Version k saved as a design of its own (a file the person names). -> the path, or null (cancelled). */
  P.saveVersionCopy = async function (path, k, index = null) {
    const name = designName(path);
    index ||= (await this.readVersions(path, name)).index;
    const d = Doc.parse(await this.versionText(path, k, index));
    d.data.id = uid('doc');
    d.data.name = versionTabName(name, k);
    const r = await host.saveFileAs({ defaultName: `${versionTabName(name, k)}.ac3d`, text: d.serialize(), filters: [SAVE_FILTER] });
    if (!r) return null;
    if (r.path) host.addRecent(r.path);
    toast(`Design saved: ${r.path || r.name}`, 'ok', 3000);
    return r.path || r.name;
  };

  // ------------------------------------------------------------------ the panel and the menus
  P.openVersionHistory = function () {
    this._versionPanel ||= new VersionPanel(this);
    return this._versionPanel.open();
  };

  /** A design tab's right-click: Version History… (its own), Save, Close Tab. */
  P.docTabMenu = function (e, t) {
    if (t.kind !== 'model') return;
    e.preventDefault();
    const doc = t.doc;
    const show = async () => { if (doc !== this.doc) await this.activateDoc(doc); };
    showMenu([
      { label: 'Version History…', icon: 'versions', action: async () => { await show(); this.runCommand('file.versions'); } },
      { label: 'Save', icon: 'save', disabled: !!doc.readOnly, tooltip: doc.readOnly ? 'An older version opened read-only is not saved: Save Copy As in Version History' : '', action: () => this.saveDoc(doc) },
      { sep: true },
      { label: 'Close Tab', icon: 'close', action: () => this.closeDocument(doc) },
    ], { x: e.clientX, y: e.clientY });
  };
}

/** VERSION HISTORY: the versions of the design shown, newest first, and what can be done with the one picked. */
class VersionPanel {
  constructor(app) {
    this.app = app;
    this.panel = null;
    this.path = null;
    this.picked = null;
    this.second = null;
    this.state = null;
    app.on('docShown', () => { if (this.shown) this.refresh(); });
    app.on('versions', () => { if (this.shown) this.refresh(); });
  }

  get shown() { return !!this.panel?.shown; }

  ensure() {
    if (!this.panel) this.panel = shopPanel(this.app, { id: 'versions', title: 'VERSION HISTORY', key: 'versions', minW: 320, minH: 220 });
    return this.panel;
  }

  async open() {
    this.ensure().show();
    await this.refresh();
  }

  async refresh() {
    const app = this.app;
    const src = sourceOf(app.doc);
    if (!samePath(src.path, this.path)) { this.picked = null; this.second = null; }
    this.path = src.path;
    this.name = src.name;
    if (!src.path) { this.state = null; this.render(); return; }
    const seq = (this._seq = (this._seq || 0) + 1);
    try {
      const { info, index } = await app.readVersions(src.path, src.name);
      if (seq !== this._seq) return;
      this.state = { info, index, rows: versionRows(index) };
      if (this.picked && !entryOf(index, this.picked)) this.picked = null;
      if (this.second && !entryOf(index, this.second)) this.second = null;
      // a version open read-only comes up picked
      if (!this.picked && app.doc.readOnly) this.picked = app.doc.readOnly.n;
    } catch (e) {
      if (seq !== this._seq) return;
      this.state = { error: e.message || String(e), rows: [] };
    }
    this.render();
  }

  render() {
    const p = this.ensure();
    const app = this.app;
    if (!this.path) {
      fill(p.body, hint('Save the design to start its version history. Every Save after that keeps the version it replaces.'));
      return;
    }
    const st = this.state;
    if (!st) { fill(p.body, hint('Reading the versions…')); return; }
    if (st.error) { fill(p.body, hint(`The versions could not be read: ${st.error}`)); return; }
    const rows = st.rows;
    const vs = app.versionSettings();
    const ms = rows.filter((r) => r.milestone).length;
    const counts = h('div', { class: 'tk-counts' },
      h('span', null, `${this.name} · ${rows.length} version${rows.length === 1 ? '' : 's'}${ms ? ` · ${ms} milestone${ms === 1 ? '' : 's'}` : ''}`),
      vs.keep === 0 ? h('span', null, 'Off in Preferences') : null);
    const list = h('div', { class: 'rec-list vh-list', role: 'listbox', 'aria-label': 'Versions' });
    for (const r of rows) list.append(this.row(r, st.info.thumbs || {}));
    const sec = section('VERSIONS', rows.length ? list : hint('No versions yet: the next Save keeps the first one.'));
    const pr = this.picked ? rows.find((r) => r.n === this.picked) : null;
    const pick = (msg) => (pr ? null : msg);
    const why = {
      open: pick('Pick a version first'),
      promote: pick('Pick a version first') || (pr.latest ? 'It is the latest version already' : vs.keep === 0 ? 'Versions are off (Preferences > Versions)' : null),
      compare: this.comparePair() ? null : 'Pick an older version to compare with the latest, or Ctrl+click a second version',
      copy: pick('Pick a version first'),
      milestone: pick('Pick a version first'),
      del: pick('Pick a version first') || (pr.latest ? 'The latest version is the design file itself: it cannot be deleted' : null),
    };
    const btn = (label, icon, fn, key, tip, opts) => button(label, icon, () => this.run(fn), !!why[key], why[key] || tip, opts);
    fill(p.body, counts, sec,
      runSection(h('div', { class: 'btn-row' },
        btn('Open', 'open', () => this.doOpen(pr), 'open', pr?.latest ? 'Open the design itself' : 'Open this version in a tab of its own, read-only', { primary: true }),
        btn('Promote', 'version-promote', () => this.doPromote(pr), 'promote', 'Make this version the latest; the design as it is now is kept as a version too'),
        btn('Compare', 'versions-compare', () => this.doCompare(), 'compare', 'Show two versions side by side or over each other, with what changed listed'),
        btn('Save Copy As…', 'save-as', () => app.saveVersionCopy(this.path, pr.n, st.index), 'copy', 'Save this version as a design of its own'),
        btn(pr?.milestone ? 'Remove Milestone' : 'Make Milestone…', pr?.milestone ? 'star-off' : 'star', () => this.doMilestone(pr), 'milestone', pr?.milestone ? 'An ordinary version again: it can be pruned' : 'Name this version and star it: a milestone is never pruned'),
        btn('Delete Version', 'trash', () => this.doDelete(pr), 'del', 'Delete this version from the versions folder'))));
    p.body.querySelector('.vh-row.sel')?.scrollIntoView({ block: 'nearest' });
    // 0.114.0: a row worked with the keys keeps the focus through the list drawn again
    if (this.focusN != null) { p.body.querySelector(`.vh-row[data-n="${this.focusN}"]`)?.focus(); this.focusN = null; }
  }

  row(r, thumbs) {
    const pic = r.thumb && thumbs[r.thumb] ? h('img', { src: thumbs[r.thumb], alt: '', width: 64, height: 48 }) : iconEl('file-menu', 'rec-ico');
    const sel = r.n === this.picked, sec = r.n === this.second;
    const el = h('div', { class: `rec-row vh-row${sel ? ' sel' : ''}${sec ? ' sel2' : ''}`, role: 'option', 'aria-selected': sel || sec ? 'true' : 'false', dataset: { n: String(r.n) }, tabindex: '0' },
      h('div', { class: 'tk-page-pic vh-pic' }, pic),
      h('div', { class: 'rec-text' },
        h('div', { class: 'rec-name' }, r.milestone ? iconEl('star', 'vh-star') : null, rowTitle(r)),
        h('div', { class: 'rec-sub', title: rowSub(r, whenWords) || undefined }, rowSub(r, whenWords) || 'No description')));
    el.addEventListener('click', (e) => {
      if ((e.ctrlKey || e.shiftKey || e.metaKey) && this.picked && this.picked !== r.n) this.second = this.second === r.n ? null : r.n;
      else { this.picked = r.n; if (this.second === r.n) this.second = null; }
      this.render();
    });
    el.addEventListener('dblclick', () => { this.picked = r.n; this.run(() => this.doOpen(r)); });
    el.addEventListener('keydown', (e) => {
      // 0.114.0: the keys - arrows (Home / End) move the picked row, Space picks, Ctrl+Space or Shift+Enter picks the
      // second version for Compare, Enter opens; Tab then reaches Compare, Promote, Save Copy As, Milestone and Delete
      const keyNav = (n) => { e.preventDefault(); e.stopPropagation(); this.focusN = n; this.render(); };
      const ns = (this.state?.rows || []).map((x) => x.n), at = ns.indexOf(r.n);
      if ((e.key === 'Enter' && e.shiftKey) || (e.key === ' ' && (e.ctrlKey || e.metaKey))) {
        if (this.picked && this.picked !== r.n) this.second = this.second === r.n ? null : r.n;
        else { this.picked = r.n; if (this.second === r.n) this.second = null; }
        keyNav(r.n);
      } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.picked = r.n; this.run(() => this.doOpen(r)); }
      else if (e.key === ' ') { this.picked = r.n; if (this.second === r.n) this.second = null; keyNav(r.n); }
      else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) && ns.length) {
        const k = e.key === 'Home' ? 0 : e.key === 'End' ? ns.length - 1 : Math.max(0, Math.min(ns.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
        this.picked = ns[k];
        if (this.second === ns[k]) this.second = null;
        keyNav(ns[k]);
      }
    });
    return el;
  }

  /** The two versions Compare shows, older first: the two picked, or the one picked and the latest. */
  comparePair() {
    const st = this.state;
    if (!st?.index || !this.picked) return null;
    const other = this.second || (st.index.latest && st.index.latest.n !== this.picked ? st.index.latest.n : null);
    if (!other) return null;
    return [Math.min(this.picked, other), Math.max(this.picked, other)];
  }

  async run(fn) {
    if (this.busy) return;
    this.busy = true;
    try { await fn(); } catch (e) { toast(e.message || String(e), 'error', 6000); } finally { this.busy = false; }
  }

  async doOpen(r) { if (r) await this.app.openVersion(this.path, r.n, { index: this.state.index }); }

  async doPromote(r) {
    // (0.114.0) refused before it asks: the design has unsaved changes (or versions are off)
    const why = this.app.promoteBlock(this.path, r.n);
    if (why) { toast(why, 'warn', 6000); return; }
    const top = topNumber(this.state.index);
    const a = await ask('Promote version', `v${r.n} becomes the latest version of ${this.name} (v${top + 1}). The design as it is now is kept as a version too.`,
      [{ key: 'ok', label: 'Promote', primary: true }, { key: 'cancel', label: 'Cancel' }]);
    if (a !== 'ok') return;
    const n = await this.app.promoteVersion(this.path, r.n);
    this.picked = n;
    toast(`v${r.n} promoted: it is v${n}, the latest`, 'ok', 3000);
  }

  async doCompare() {
    const pair = this.comparePair();
    if (!pair) return;
    await openCompare(this.app, { path: this.path, name: this.name, a: pair[0], b: pair[1], index: this.state.index });
  }

  async doMilestone(r) {
    if (r.milestone) {
      await this.app.markMilestone(this.path, r.n, false);
      toast(`v${r.n} is no longer a milestone`, 'info', 2500);
      return;
    }
    const nm = await promptText('Make milestone', 'Name', r.desc || `v${r.n}`);
    if (nm === null) return;
    const e = await this.app.markMilestone(this.path, r.n, true, nm);
    toast(`v${r.n} is a milestone: ${e.mname}`, 'ok', 2500);
  }

  async doDelete(r) {
    const a = await ask('Delete version', `Delete v${r.n} of ${this.name}?${r.milestone ? ' It is a milestone.' : ''} It cannot be brought back.`,
      [{ key: 'ok', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }]);
    if (a !== 'ok') return;
    await this.app.deleteVersion(this.path, r.n);
    if (this.picked === r.n) this.picked = null;
    toast(`v${r.n} deleted`, 'info', 2500);
  }
}

export { closeCompare };
