// INSERT > Insert McMaster-Carr Part (0.10): a part from McMaster-Carr's catalog by its number. JDCAD opens the part's
// page in the user's own web browser — McMaster-Carr's terms do not allow showing their pages inside another program
// or fetching from their site — he downloads the 3-D STEP there, and JDCAD picks the file up from his Downloads folder
// (or he chooses a file he has). Then it is placed like Insert Part: on round hole edges, hole walls, faces or sketch
// points, anchored to the part it goes into, named "<number> <description>", counted in the bill of materials.
import { FeatureCommand, inputError } from './feature.js';
import { InsertPartCmd } from './parts.js';
import { FreeHandle, ALONG_OPTIONS, writeFreeParams } from './freeplace.js';
import { h, iconEl } from '../ui/dom.js';
import { host, ALL_FILTER } from '../io/host.js';
import { assetKey } from '../doc/document.js';
import { parsePartNumber, mcmasterUrl, fromFileName, stepTextOf, MCMASTER_PART } from '../parts/mcmaster.js';

const STEP_FILTERS = [{ name: 'STEP or zip (*.step, *.stp, *.zip)', extensions: ['step', 'stp', 'zip'] }, ALL_FILTER];
const INFO = 'Your web browser opens that part\'s page. Download the 3-D STEP there; AlmostCAD picks it up from your Downloads folder.';
const INFO_WEB = 'Your web browser opens that part\'s page. Download the 3-D STEP there, then Choose File… to bring it in.';
// the rows that wait for a file (Part Number, the buttons and the two lines come first)
const PART_ROWS = ['description', 'at', 'flip', 'angle', 'offset', 'anchor'];
// (0.107.0) POSITION's inputs wait for the file too (its group is shown with the rows when the part is free)

/** A file that could not be read, and what to do instead. */
const unreadable = (name, e) => `Could not read ${name}: ${String(e?.message || e).replace(/\.$/, '')}. Download the part's 3-D STEP (or its zip) and use that.`;

export class InsertMcMasterCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    this.byAutomation = !!app.automationOpening;
    const last = this.byAutomation ? {} : (app.prefs.mcmaster || {});
    this.file = null;          // {name, text, key, info}
    this.descByHand = !!f;     // a description typed (or kept from the part being edited) is not replaced by a file's
    this.reading = 0;
    this.pn = d.text('partNumber', 'Part Number', f?.pn || '', { placeholder: 'e.g. 91251A540' });
    this.pn.hint = 'The McMaster-Carr part number (91251A540): the newest STEP or zip with that number in its name in the Downloads folder is used';
    this.pn.first = true; // a tool call's number (and file) come before the placements
    // automation: the number, then the file it names (found in the Downloads folder)
    this.pn.apply = async (v) => {
      this.pn.value = String(v ?? '').trim();
      this.dlg._changed('partNumber');
      await this.findDownload({ quiet: true });
    };
    const btn = (label, icon, onclick) => h('button', { class: 'btn small', onclick }, iconEl(icon), label);
    this.openBtn = btn('Open on McMaster-Carr', 'link', () => this.openPage());
    const chooseBtn = btn('Choose File…', 'open', () => this.chooseFile());
    const buttons = d.custom(h('div', { class: 'btn-row' }, this.openBtn, chooseBtn));
    d.info(host.isDesktop ? INFO : INFO_WEB);
    this.status = d.info('');
    this.status.style.display = 'none';
    // the file, as an input: OK stays off until there is one
    this.dlg.inputs.set('file', { id: 'file', type: 'custom', label: 'File', valid: () => !!this.file, row: buttons });
    this.desc = d.text('description', 'Description', f?.desc || '', { placeholder: 'e.g. Socket Head Screw' });
    this.at = d.selection('at', 'Placement', {
      filter: new Set(['edge', 'face', 'sketchPoint']), multi: true, prompt: 'Select holes, faces or sketch points, or none', min: 0,
      describe: (it) => `${it.length} place${it.length > 1 ? 's' : ''}`,
    });
    // (0.107.0) with nothing picked the part goes in free, at POSITION (the origin to start), as Insert Part's does
    const free0 = f?.at?.[0]?.kind === 'free' ? f.at[0] : null;
    this.posGroup = d.group('POSITION');
    this.px = d.value('x', 'X', { kind: 'length', expr: this.exprOf(free0, 'xParam', '0 in') });
    this.py = d.value('y', 'Y', { kind: 'length', expr: this.exprOf(free0, 'yParam', '0 in') });
    this.pz = d.value('z', 'Z', { kind: 'length', expr: this.exprOf(free0, 'zParam', '0 in') });
    this.along = d.dropdown('along', 'Points Along', ALONG_OPTIONS, free0?.along || '+Z');
    // for a tool call: these place the part when at is left out (the part is free); with at given they are ignored
    this.px.hint = 'Free part (at left out): X of the point it goes at (inches or an expression; default 0)';
    this.py.hint = 'Free part (at left out): Y of the point it goes at (default 0)';
    this.pz.hint = 'Free part (at left out): Z of the point it goes at (default 0; Z is up)';
    this.along.hint = 'Free part (at left out): the way the part\'s axis points: +Z (default), -Z, +X, -X, +Y or -Y';
    d.endGroup();
    this.free = new FreeHandle(this, [this.px, this.py, this.pz], () => !!this.file && this.isFree());
    this.flip = d.check('flip', 'Flip Direction', !!f?.flip);
    this.angle = d.value('angle', 'Rotation', { kind: 'angle', expr: this.exprOf(f, 'angleParam', '0 deg') });
    this.offset = d.value('offset', 'Offset', { kind: 'length', expr: this.exprOf(f, 'offsetParam', '0 in') });
    // what is inserted rides on the part it goes into; on unless turned off last time (remembered like Insert Part's)
    this.anchor = d.check('anchor', 'Anchor to Part', f ? !!f.anchor : last.anchor !== false);
    this.anchor.row.querySelector(':scope > label').title = 'The part rides on the part it goes into: when that part moves, it moves too';
    if (f) {
      this.at.set((f.at || []).filter((a) => a.kind !== 'free').map((a) => (a.kind === 'edge' || a.kind === 'face' ? { ...a, bodyId: a.body } : a.kind === 'sketchPoint' ? { kind: 'sketchPoint', sketch: a.sketch, id: a.id, key: `${a.sketch}:${a.id}` } : a)));
      const text = app.doc.asset(f.asset);
      if (text) await this.useText(f.fileName || f.pn || 'part.step', text, { keep: true });
      const why = this.problem();
      if (why) this.dlg.message(why, 'error');
    } else {
      const pre = app.selection.filter((s) => s.kind === 'edge' || s.kind === 'face' || s.kind === 'sketchPoint');
      if (pre.length) this.at.set(pre);
    }
    d.onChange((id) => {
      if (id === 'description') this.descByHand = true;
      if (id === 'partNumber') this.pnChanged();
      if (id === 'at') this.layout();
    });
    // a download that finishes while the dialog is open is the part (desktop: the Downloads folder is watched)
    try {
      this.offs.push(host.onCadDownload((file) => { this.downloaded(file); }));
      host.watchCadDownloads().catch(() => {});
      this.offs.push(() => { Promise.resolve().then(() => host.unwatchCadDownloads()).catch(() => {}); });
    } catch (e) {
      // a desktop shell older than this page has no Downloads folder to watch: Choose File… still works
      console.warn('[mcmaster]', e.message);
    }
    this.layout();
    // a number already typed (edit, automation, remembered): its download may be there already
    if (!f && this.pnValue()) this.findDownload({ quiet: true });
  }

  /** Nothing picked: the part is free (POSITION). */
  isFree() { return !this.at.items.length; }
  updateManips() { this.free?.sync(); }
  freeEntry() { return { kind: 'free', xParam: this.px.value, yParam: this.py.value, zParam: this.pz.value, along: this.along.value }; }

  pnValue() { return parsePartNumber(this.pn.value); }

  /**
   * The rows that place the part show once there is a file. Until then Placement takes no clicks (a hidden input never
   * picks); holes picked before the command started stay picked: the part goes there.
   */
  layout() {
    const free = this.isFree();
    for (const id of PART_ROWS) this.dlg.show(id, !!this.file && !(free && id === 'anchor'));
    this.posGroup.show(!!this.file && free);
    if (this.dlg.activeSel !== (this.file ? this.at : null)) this.dlg.activateSelection(this.file ? this.at : null);
    this.dlg.refresh();
  }

  say(text) {
    this.status.textContent = text || '';
    this.status.style.display = text ? '' : 'none';
  }

  /**
   * What keeps OK off beyond a missing input: a typed number that is not the loaded file's (said once typing pauses,
   * see findDownload); for a tool call, no file yet (what to give).
   */
  problem() {
    const pn = this.pnValue();
    if (this.file) {
      // the file of one part under another part's number would put the wrong number on the part and in the BOM
      const own = this.filePn();
      return pn && own && own !== pn ? `This file is ${own}, not ${pn}: download the 3-D STEP of ${pn}, or type ${own} back` : null;
    }
    if (!this.byAutomation) return null;
    return pn
      ? `No STEP file for ${pn} in the Downloads folder: ask the user to open ${pn} with Open on McMaster-Carr and download the 3-D STEP there, or give file (a path to the STEP or zip)`
      : 'Give partNumber (the McMaster-Carr number) or file (a path to the STEP or zip the user downloaded)';
  }

  /** The number in the loaded file's name (null: it carries none). */
  filePn() { return this.file ? fromFileName(this.file.name).pn : null; }

  /** The part's number: the one typed, else the file's own. */
  partNumber() { return this.pnValue() || this.filePn() || ''; }

  /** A problem is said once typing has paused (findDownload), and goes when its cause does. */
  changed(id) {
    if (this.dlg && !this.problem() && /^This file is /.test(this.dlg.msgEl.textContent)) this.dlg.message('');
    super.changed(id);
  }

  // ------------------------------------------------------------------ getting the file
  async openPage() {
    const pn = this.pnValue();
    const url = mcmasterUrl(pn);
    try {
      await host.openExternal(url);
      // an earlier launch failure goes (a reason OK is off stays)
      if (/^The web browser did not open/.test(this.dlg.msgEl.textContent)) this.dlg.message('');
    } catch (e) {
      this.dlg.message(`The web browser did not open (${String(e?.message || e).replace(/\.$/, '')}): open ${url.replace(/^https:\/\//, '')} in it yourself and download the 3-D STEP there.`, 'error');
      return;
    }
    if (host.isDesktop && !this.file) this.say(`Waiting for the 3-D STEP${pn ? ` of ${pn}` : ''} in your Downloads folder…`);
  }

  async chooseFile() {
    let r;
    try { r = await host.importFile({ filters: STEP_FILTERS, binary: true }); } catch (e) { this.dlg.message(unreadable('the file', e), 'error'); return; }
    if (r) await this.useFile(r);
  }

  /**
   * The newest download with the number in its name replaces the file in (or brings the first one). A file that
   * carries another number stays, and OK stays off until the number and the file agree (problem()).
   */
  async findDownload({ quiet = false } = {}) {
    const pn = this.pnValue();
    if (!pn) {
      // no number (yet): nothing to wait for
      if (!quiet && !this.file) this.say('');
      return false;
    }
    const own = this.filePn();
    if (this.file && (!own || own === pn)) return false;
    let list = [];
    try { list = await host.cadDownloads({ match: pn }); } catch { list = []; }
    if (pn !== this.pnValue()) return false; // typed on meanwhile
    const hit = list.find((x) => fromFileName(x.name).pn === pn);
    if (hit) {
      await this.readDownload(hit);
      return !!this.file && this.filePn() === pn;
    }
    if (quiet) return false;
    if (this.file) this.dlg.message(this.problem(), 'error');
    else this.say(host.isDesktop ? `${pn} is not in your Downloads folder yet: Open on McMaster-Carr and download the 3-D STEP.` : `${pn}: Choose File… once its 3-D STEP is downloaded.`);
    return false;
  }

  pnChanged() {
    clearTimeout(this.pnTimer);
    this.pnTimer = setTimeout(() => { this.findDownload(); }, 700);
  }

  /** A file finished downloading while the dialog is open: it is the part (the newest one wins). */
  async downloaded(file) {
    if (!this.dlg?.el?.isConnected) return;
    await this.readDownload(file);
  }

  async readDownload(file) {
    let r;
    try { r = await host.readCadFile(file.path); } catch (e) { this.dlg.message(unreadable(file.name, e), 'error'); return; }
    await this.useFile(r);
  }

  /** {name, bytes | text}: read the STEP (a zip's STEP), study it in the kernel, show what it is. */
  async useFile(r) {
    let text, inner = null;
    try {
      if (typeof r.text === 'string') text = r.text;
      else ({ text, inner } = await stepTextOf(r.name, r.bytes));
    } catch (e) {
      this.dlg.message(unreadable(r.name, e), 'error');
      if (this.byAutomation) throw inputError(`file: ${r.name}: ${e.message}`);
      return;
    }
    await this.useText(inner || r.name, text);
  }

  async useText(name, text, { keep = false } = {}) {
    const seq = ++this.reading;
    const key = assetKey(text);
    let info;
    this.say(`Reading ${name}…`);
    try { info = await this.app.kernel.call('inspectMcm', { text, key }); } catch (e) {
      if (seq !== this.reading) return;
      this.say(this.file ? this.file.said : '');
      this.dlg.message(unreadable(name, e), 'error');
      if (this.byAutomation) throw inputError(`file: ${name}: ${e.message}`);
      return;
    }
    if (seq !== this.reading || !this.dlg?.el?.isConnected) return;
    this.file = { name, text, key, info, said: `Got it: ${name}${info.text ? ` · ${info.text}` : ''}` };
    const meta = fromFileName(name);
    if (!keep) {
      // the file's number is the part's (written the catalog's way); its words, unless a description was typed
      if (meta.pn) this.pn.value = meta.pn;
      else if (this.pnValue()) this.pn.value = this.pnValue();
      if (meta.desc && !this.descByHand) this.desc.value = meta.desc;
    }
    this.dlg.message('');
    this.say(this.file.said);
    this.layout();
    this.changed('file');
  }

  // ------------------------------------------------------------------ the feature
  atDoc(items) { return InsertPartCmd.prototype.atDoc.call(this, items); }

  /** Placement takes round hole edges, faces and sketch points (Insert Part's rule). */
  acceptPick(sel, it) { return InsertPartCmd.prototype.acceptPick.call(this, sel, it); }

  docForm() {
    if (!this.file || this.problem()) return null;
    const free = this.isFree();
    return {
      id: this.editing?.id || '__preview', type: 'mcm', data: this.file.text, asset: this.file.key, pn: this.partNumber(),
      desc: this.desc.value.trim(), fileName: this.file.name, at: free ? [this.freeEntry()] : this.atDoc(this.at.items), flip: this.flip.value,
      angleParam: this.angle.value, offsetParam: this.offset.value, anchor: !free && this.anchor.value, _pos: free ? this.free.pos() : null,
    };
  }

  async fill(f, doc) {
    if (!this.file) throw inputError('Download the part\'s 3-D STEP first (or Choose File…)');
    const why = this.problem();
    if (why) throw inputError(why);
    const items = this.at.items;
    const free = this.isFree();
    const refs = await this.refs(items.filter((i) => i.kind === 'edge' || i.kind === 'face'));
    let k = 0;
    if (free) {
      f.at = [{
        ...writeFreeParams(this, f, doc, f.at?.[0], [['xParam', this.px, 'length', 'Part position X'], ['yParam', this.py, 'length', 'Part position Y'], ['zParam', this.pz, 'length', 'Part position Z']]),
        along: this.along.value,
      }];
    } else f.at = items.map((i) => {
      if (i.kind === 'edge' || i.kind === 'face') {
        const r = refs[k++];
        return i.kind === 'face' ? { kind: 'face', body: r.body, sig: r.sig, p: i.p || null } : { kind: 'edge', body: r.body, sig: r.sig };
      }
      if (i.kind === 'sketchPoint') return { kind: 'sketchPoint', sketch: i.sketch, id: i.id };
      return { kind: 'origin' };
    });
    // the file is kept once in the design (not in every undo step)
    f.asset = doc.putAsset(this.file.text);
    delete f.data;
    f.pn = this.partNumber();
    f.desc = this.desc.value.trim();
    f.fileName = this.file.name;
    f.flip = this.flip.value;
    f.anchor = !free && this.anchor.value;
    this.param(f, doc, 'angleParam', this.angle, 'angle', 'Part rotation');
    this.param(f, doc, 'offsetParam', this.offset, 'length', 'Part offset');
    if (!this.byAutomation && !this.editing) {
      if (!free) this.app.prefs.mcmaster = { ...(this.app.prefs.mcmaster || {}), anchor: f.anchor };
      this.app.savePrefs();
    }
  }

  /** The timeline names it by its number: 91251A540, 91251A540 (1)... */
  afterAdd(f, doc) {
    const base = f.pn || MCMASTER_PART;
    const taken = (n) => doc.features.some((x) => x.id !== f.id && x.name.toLowerCase() === n.toLowerCase());
    let name = base;
    for (let i = 1; taken(name); i++) name = `${base} (${i})`;
    f.name = name;
  }

  /** The file for a tool call: a path the user's download is at. */
  automationInputs() {
    return [{
      id: 'file', label: 'File', type: 'text', value: this.file?.name || '', first: true,
      hint: 'Absolute path of a STEP (.step, .stp) or zip file the user downloaded from McMaster-Carr (without it: the newest one with partNumber in its name in the Downloads folder)',
      apply: async (v) => {
        let r;
        try { r = await host.readCadFile(String(v ?? '').trim()); } catch (e) { throw inputError(`file: ${e.message}`); }
        const asked = this.pnValue();
        await this.useFile(r);
        // a number given with the file must be the file's (else the part would carry the wrong one)
        const own = this.filePn();
        if (asked && own && own !== asked) throw inputError(`file: ${this.file.name} is ${own}, not ${asked} (give the file of ${asked}, or partNumber ${own})`);
      },
    }];
  }
}
