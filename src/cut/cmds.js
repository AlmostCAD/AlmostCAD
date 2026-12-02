// The CUT workspace's dialogs (0.116.0), written the way SIMULATION's are (src/sim/simcmds.js): FeatureCommand dialogs
// with no timeline step; what they keep is the design's cutting data, one undo step (app.editState). Stock Library,
// Cut Machines and Keep Remnants change the shop's settings (its stock, its machines), which no Undo takes back.
//   Add Parts / Part Properties   parts from the design (flat patterns, plate faces, sketch profiles) or DXF files
//   Nest                          the nest settings, previewed while the dialog is open
//   Stock Library                 the sheet sizes on hand per material and thickness, the remnants kept
//   Cut Machines                  the plasma and laser tables: feeds, lead-ins / lead-outs
//   Keep Remnants                 each sheet's offcut into the stock library
import { FeatureCommand, inputError } from '../commands/feature.js';
import { h, toast, iconEl } from '../ui/dom.js';
import { host } from '../io/host.js';
import { MATERIALS, thicknessesOf, materialOf, partsOf, GRAIN_WORDS, SOURCE_WORDS, PRIORITY_DEFAULT, settingsOf, stockPrefs, SIZES, sizeOf, MACHINE_IDS, machineOf, MACHINES, STOCK, editPart, stockWords, fracIn } from './doc.js';
import { dxfParts, partGeometry } from './sources.js';
import { addParts, runNest, keepRemnants, thicknessFor } from './actions.js';
import { nestPlan, nestRecords } from './run.js';
import { loopPath } from './output.js';
import { partBox } from './geom.js';
import { MIN_PART_GAP } from './nest.js';
import { uid } from '../core/events.js';

const wsOf = (app) => app.cutWs;
// a click on a part picks the face under the pointer (a sheet metal body's face stands for its flat pattern); the
// browser's body rows give whole bodies (takesBodies)
const PART_FILTER = new Set(['face', 'profile']);
const GRAIN_OPTIONS = Object.entries(GRAIN_WORDS).map(([value, label]) => ({ value, label }));
const PRIORITY_OPTIONS = Array.from({ length: 9 }, (_, i) => ({ value: String(i + 1), label: i === 0 ? '1 (first)' : i === 8 ? '9 (last)' : i + 1 === PRIORITY_DEFAULT ? `${i + 1} (normal)` : String(i + 1) }));
const MATERIAL_OPTIONS = MATERIALS.map((m) => ({ value: m.id, label: m.name }));

/** A dropdown's options put in again (a thickness list that follows its material). */
function setOptions(inp, options, value) {
  inp.el.replaceChildren(...options.map((o) => h('option', { value: o.value }, o.label)));
  inp.options = options;
  inp.value = options.some((o) => o.value === value) ? value : options[0]?.value ?? '';
}
const thicknessOptions = (material, auto) => [
  ...(auto ? [{ value: 'auto', label: 'From the design' }] : []),
  ...thicknessesOf(material).map((t) => ({ value: String(t.T), label: t.label })),
];

/** The base of CUT's dialogs: no timeline step; picks show as DESIGN shows them. */
class CutDialog extends FeatureCommand {
  constructor(app, def) { super(app, def, null); }
  get title() { return (this.editItem ? `EDIT ${this.def.label}` : this.def.label).toUpperCase(); }
  get editItem() { return null; }
  async cancel() { this.cleanup(); }
}

// ------------------------------------------------------------------ Add Parts / Part Properties
export class PartsCmd extends CutDialog {
  get editItem() { const id = this.args?.edit; return id ? partsOf(this.app.doc.data).find((p) => p.id === id) || null : null; }
  get title() { return this.editItem ? 'EDIT PART PROPERTIES' : 'ADD PARTS'; }

  async start() {
    const w = wsOf(this.app);
    // the design is where its parts are picked: shown while the dialog is open, the nest after
    this.backTo = null;
    if (!this.editItem && w?.active && w.show === 'nest') { this.backTo = 'nest'; await w.setShow('design'); }
    this.files = [];
    await super.start();
  }

  async build(d) {
    const ed = this.editItem;
    if (!ed) {
      this.objects = d.selection('objects', 'Objects', { filter: PART_FILTER, multi: true, min: 0, prompt: 'Select sheet metal parts, plate faces or sketch profiles', describe: (it) => `${it.length} selected` });
      d.button('From DXF File…', () => this.openDxf(), { icon: 'cut-dxf' });
      this.fileInfo = d.info('');
    } else {
      d.info(`${SOURCE_WORDS[ed.src?.kind] || 'Part'}${ed.src?.file ? `: ${ed.src.file}` : ''}`);
    }
    this.name = d.text('name', 'Name', ed?.name || '', { placeholder: ed ? '' : 'From the design or the file' });
    this.qty = d.value('qty', 'Quantity', { kind: 'count', expr: String(ed?.qty ?? 1) });
    this.material = d.dropdown('material', 'Material', MATERIAL_OPTIONS, ed?.material || 'galv');
    // a flat pattern or a plate may take its thickness from the design (and follow it); editing one offers it again
    const auto = !ed || ed.src?.kind === 'flat' || ed.src?.kind === 'face';
    this.thickness = d.dropdown('thickness', 'Thickness', thicknessOptions(ed?.material || 'galv', auto), ed ? (ed.Tauto ? 'auto' : String(ed.T)) : 'auto');
    this.material.onChange = () => setOptions(this.thickness, thicknessOptions(this.material.value, auto), this.thickness.value);
    this.grain = d.dropdown('grain', 'Rotation', GRAIN_OPTIONS, ed?.grain || 'free');
    this.priority = d.dropdown('priority', 'Priority', PRIORITY_OPTIONS, String(ed?.priority ?? PRIORITY_DEFAULT));
    this.thumbs = h('div', { class: 'cut-thumbs' });
    d.custom(this.thumbs);
    d.info(ed ? 'A change here makes its nest out of date: nest it again.' : 'A sheet metal body adds its flat pattern; a face adds the flat plate it lies on (its thickness with it); a sketch profile adds its outline and holes. The part keeps its link: when the design changes, the part changes with it.');
  }

  /** Bodies from the browser's rows: a sheet metal body is its flat pattern, any other the plate it is. */
  takesBodies() { return true; }
  /** What a pick stands for: a face of a sheet metal body is that body (its flat pattern); a face of a plate stays the face. */
  acceptPick(sel, it) {
    if (it.kind === 'face') {
      const b = this.app.bodyList?.find((x) => x.id === it.bodyId);
      if (b?.kind === 'sheet') { for (const k of Object.keys(it)) delete it[k]; Object.assign(it, { kind: 'body', bodyId: b.id }); }
    }
    return true;
  }
  /** A sheet metal body lights whole while a face of it is under the pointer. */
  hoverFor(sel, it) {
    if (it?.kind === 'face' && this.app.bodyList?.find((x) => x.id === it.bodyId)?.kind === 'sheet') return { kind: 'body', bodyId: it.bodyId };
    return it && it.bodyId ? it : null;
  }

  problem() {
    if (this.editItem) return null;
    return (this.objects?.items.length || this.files.length) ? null : 'Select what to cut, or open a DXF file';
  }

  async openDxf() {
    const f = await host.importFile({ filters: [{ name: 'DXF (*.dxf)', extensions: ['dxf'] }], binary: false });
    if (!f) return;
    let parsed;
    try { parsed = dxfParts(f.text); } catch (e) { toast(`Could not read the DXF: ${e.message || e}`, 'error'); return; }
    if (!parsed.parts.length) { toast(`${f.name} has no closed outline on a cut layer`, 'warn', 4000); return; }
    this.files.push({ name: f.name, text: f.text, count: parsed.parts.length, parsed });
    this.fileInfo.textContent = this.files.map((x) => `${x.name}: ${x.count} outline${x.count === 1 ? '' : 's'}`).join(' · ');
    this.dlg._changed('objects');
  }

  /** What OK adds: [{ src, name }] from the picks and the files. */
  async sources() {
    const app = this.app;
    const out = [];
    for (const it of this.objects?.items || []) {
      const bname = app.doc.bodyState?.(it.bodyId)?.name || app.bodyList?.find((b) => b.id === it.bodyId)?.name;
      if (it.kind === 'body') {
        const sheet = app.bodyList?.find((b) => b.id === it.bodyId)?.kind === 'sheet';
        out.push({ src: sheet ? { kind: 'flat', body: it.bodyId } : { kind: 'face', body: it.bodyId, face: null }, name: bname || (sheet ? 'Part' : 'Plate') });
      }
      else if (it.kind === 'face') {
        const ref = await app.refFor(it, app.doc.marker - 1);
        out.push({ src: { kind: 'face', body: it.bodyId, face: { kind: 'face', sig: ref.sig, ...(ref.pm ? { pm: ref.pm } : {}), ...(ref.nm ? { nm: ref.nm } : {}) } }, name: bname || 'Plate' });
      } else if (it.kind === 'profile') out.push({ src: { kind: 'profile', sketch: it.sketch, key: it.key }, name: app.doc.feature(it.sketch)?.name || 'Profile' });
    }
    for (const f of this.files) {
      const asset = app.doc.putAsset(f.text);
      const base = f.name.replace(/\.dxf$/i, '');
      for (let i = 0; i < f.count; i++) out.push({ src: { kind: 'dxf', asset, file: f.name, index: i }, name: f.count > 1 ? `${base} ${i + 1}` : base });
    }
    return out;
  }

  changed(id) {
    if (!this.dlg) return;
    if (id === 'material' || id === 'objects' || id === undefined) this.drawThumbs();
    this.dlg.message('');
  }

  /** The preview: each part's outline, small, as it will be cut. */
  async drawThumbs() {
    const tok = (this._thumbTok = (this._thumbTok || 0) + 1);
    const app = this.app;
    let list = [];
    if (this.editItem) list = [{ src: this.editItem.src, name: this.editItem.name }];
    else {
      for (const it of this.objects?.items || []) {
        if (it.kind === 'body') list.push({ src: app.bodyList?.find((b) => b.id === it.bodyId)?.kind === 'sheet' ? { kind: 'flat', body: it.bodyId } : { kind: 'face', body: it.bodyId, face: null }, name: '' });
        else if (it.kind === 'face') list.push({ src: { kind: 'face', body: it.bodyId, face: { kind: 'face', index: it.i } }, name: '', faceItem: it });
        else if (it.kind === 'profile') list.push({ src: { kind: 'profile', sketch: it.sketch, key: it.key }, name: '' });
      }
      for (const f of this.files) f.parsed.parts.forEach((p) => list.push({ geom: p }));
    }
    const cells = [];
    for (const s of list.slice(0, 24)) {
      let g = s.geom, words = '';
      if (!g) {
        let src = s.src;
        if (s.faceItem) { try { const ref = await app.refFor(s.faceItem, app.doc.marker - 1); src = { ...src, face: { kind: 'face', sig: ref.sig } }; } catch { /* */ } }
        const r = await partGeometry(app, { src });
        if (tok !== this._thumbTok) return;
        if (r.error) { cells.push(h('div', { class: 'cut-thumb bad', title: r.error }, h('span', null, r.error))); continue; }
        g = r.geom;
        if (r.T) words = ` · ${fracIn(r.T)}`;
      }
      const b = partBox(g);
      const size = `${Math.round((b.x1 - b.x0) * 1000) / 1000}" x ${Math.round((b.y1 - b.y0) * 1000) / 1000}"${words}`;
      const pad = Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.04;
      const svg = `<svg viewBox="${b.x0 - pad} ${-b.y1 - pad} ${b.x1 - b.x0 + 2 * pad} ${b.y1 - b.y0 + 2 * pad}" preserveAspectRatio="xMidYMid meet"><path d="${[g.outer, ...g.holes].map(loopPath).join(' ')}" fill-rule="evenodd" vector-effect="non-scaling-stroke"/></svg>`;
      const cell = h('div', { class: 'cut-thumb', title: size });
      cell.innerHTML = svg;
      cell.append(h('span', null, size));
      cells.push(cell);
    }
    if (tok !== this._thumbTok) return;
    this.thumbs.replaceChildren(...cells);
  }

  async commit() {
    const app = this.app;
    const qty = Math.round(this.qty.value);
    if (!(qty >= 1 && qty <= 10000)) throw inputError('Quantity: a whole number from 1 to 10,000');
    const common = { qty, material: this.material.value, T: this.thickness.value, grain: this.grain.value, priority: Number(this.priority.value) };
    const ed = this.editItem;
    if (ed) {
      const name = this.name.value.trim() || ed.name;
      try {
        const th = thicknessFor(common.material, common.T, wsOf(app)?.geom.get(ed.id)?.T ?? ed.T);
        app.editState(`Edit ${ed.name}`, (doc) => editPart(doc.data, ed.id, { ...common, ...th, name }));
      } catch (e) { throw inputError(e.message); }
      this.cleanup();
      wsOf(app)?.refresh();
      return;
    }
    const srcs = await this.sources();
    if (!srcs.length) throw inputError('Select what to cut, or open a DXF file');
    const name = this.name.value.trim();
    const items = srcs.map((s, i) => ({ ...s, ...common, name: name ? (srcs.length > 1 ? `${name} ${i + 1}` : name) : s.name }));
    let added;
    try { added = await addParts(app, items); } catch (e) { throw inputError(e.message); }
    this.cleanup();
    toast(`${added.length} part${added.length === 1 ? '' : 's'} added: Nest when the list is ready`, 'ok', 3500);
    if (this.backTo) await wsOf(app)?.setShow(this.backTo);
  }

  async cancel() {
    this.cleanup();
    if (this.backTo) await wsOf(this.app)?.setShow(this.backTo);
  }
}

// ------------------------------------------------------------------ Nest
export class NestCmd extends CutDialog {
  async start() {
    const w = wsOf(this.app);
    if (!partsOf(this.app.doc.data).length) { toast('No parts to nest: add parts first (NEST > PARTS > Add Parts)', 'info', 4000); return; }
    if (w.show !== 'nest') await w.setShow('nest');
    await w.refreshGeometry();
    await super.start();
  }

  async build(d) {
    const s = settingsOf(this.app.doc.data);
    this.machine = d.dropdown('machine', 'Machine', MACHINE_IDS.map((id) => ({ value: id, label: machineOf(this.app.prefs, id).label + (machineOf(this.app.prefs, id).post ? '' : ' (not set up)') })), s.machine);
    this.sizes = d.dropdown('sizes', 'Sheets', [{ value: 'all', label: 'Every size in the stock library' }, ...SIZES.map((z) => ({ value: z.id, label: `${z.name} only` }))], s.sizes?.length === 1 ? s.sizes[0] : 'all');
    this.remnants = d.check('remnants', 'Remnants First', s.remnantsFirst !== false);
    this.gap = d.value('gap', 'Part Gap', { kind: 'length', expr: `${s.gap} in` });
    this.margin = d.value('margin', 'Edge Margin', { kind: 'length', expr: `${s.margin} in` });
    this.step = d.dropdown('step', 'Rotation Step', [90, 45, 30, 15].map((v) => ({ value: String(v), label: `${v}°` })), String(s.step));
    this.inHoles = d.check('inHoles', 'Parts in Holes', s.inHoles !== false);
    this.time = d.value('time', 'Time Limit (s)', { kind: 'count', expr: String(s.timeLimit) });
    this.tries = d.value('tries', 'Tries', { kind: 'count', expr: String(s.tries) });
    d.info('One nest per material and thickness. Parts never share a cut line (common-line cutting is off). The best of the tries within the time limit is kept.');
    this.status = d.info('');
  }

  settings() {
    const gap = this.gap.value, margin = this.margin.value, time = Math.round(this.time.value), tries = Math.round(this.tries.value);
    if (!(gap >= MIN_PART_GAP && gap <= 4)) throw inputError('Part Gap: 1/16" to 4" (parts closer than the cut\'s width run into each other\'s cut)');
    if (!(margin >= 0 && margin <= 6)) throw inputError('Edge Margin: 0 to 6"');
    if (!(time >= 1 && time <= 120)) throw inputError('Time Limit: 1 to 120 seconds');
    if (!(tries >= 1 && tries <= 100)) throw inputError('Tries: 1 to 100');
    return { machine: this.machine.value, sizes: this.sizes.value === 'all' ? null : [this.sizes.value], remnantsFirst: this.remnants.value, gap, margin, step: Number(this.step.value), inHoles: this.inHoles.value, timeLimit: time, tries };
  }

  /** The preview: a quick nest of every material and thickness, drawn on the canvas while the dialog is open. */
  changed() {
    if (!this.dlg) return;
    clearTimeout(this._t);
    let st;
    try { st = this.settings(); this.dlg.message(''); } catch (e) { this.dlg.message(e.message, 'error'); return; }
    this._t = setTimeout(async () => {
      const tok = (this._tok = (this._tok || 0) + 1);
      const w = wsOf(this.app);
      this.status.textContent = 'Nesting a preview…';
      const plan = nestPlan(this.app.doc.data, this.app.prefs, (id) => w.geom.get(id), { settings: st });
      const recs = await nestRecords(plan, { quick: true, stop: () => tok !== this._tok });
      if (tok !== this._tok || !this.dlg) return;
      w.preview = recs.map((r, i) => ({ id: `preview${i}`, ...r }));
      w.current = w.preview[0]?.id || null;
      w.picked = [];
      w.refresh();
      const sheets = recs.reduce((t, r) => t + r.sheets.length, 0), left = recs.reduce((t, r) => t + r.left.reduce((s, l) => s + l.count, 0), 0);
      this.status.textContent = `Preview: ${sheets} sheet${sheets === 1 ? '' : 's'}${left ? `, ${left} part${left === 1 ? '' : 's'} left over` : ''}. OK nests for the full time limit.`;
    }, 250);
  }

  async commit() {
    const st = this.settings();
    const app = this.app;
    this._tok = (this._tok || 0) + 1;
    this.status.textContent = 'Nesting…';
    this.dlg.okBtn.disabled = true;
    let recs;
    try {
      recs = await runNest(app, { settings: st, onProgress: (p) => { this.status.textContent = `Nesting ${p.words} (${p.job} of ${p.jobs}): try ${p.tries} of ${p.of}, ${p.sheets} sheet${p.sheets === 1 ? '' : 's'}`; } });
    } catch (e) { this.dlg.okBtn.disabled = false; throw inputError(e.message); }
    this.cleanup();
    const sheets = recs.reduce((t, r) => t + r.sheets.length, 0), left = recs.reduce((t, r) => t + r.left.reduce((s, l) => s + l.count, 0), 0);
    toast(`${recs.length} nest${recs.length === 1 ? '' : 's'}, ${sheets} sheet${sheets === 1 ? '' : 's'}${left ? `; ${left} part${left === 1 ? '' : 's'} left over` : ''}`, left ? 'warn' : 'ok', 4000);
  }

  cleanup() {
    clearTimeout(this._t);
    const w = wsOf(this.app);
    if (w) { w.preview = null; w.current = null; }
    super.cleanup();
    w?.refresh();
    this.app.browser.render();
  }
}

// ------------------------------------------------------------------ Stock Library
export class StockCmd extends CutDialog {
  async build(d) {
    const st = stockPrefs(this.app.prefs);
    this.rows = st.library.map((r) => ({ ...r }));
    this.remnants = st.remnants.map((r) => ({ ...r }));
    this.table = h('div', { class: 'cut-stock' });
    d.custom(this.table);
    d.button('Add Size', () => { this.rows.push({ id: uid('lib'), size: SIZES[0].id, material: '*', T: null, onHand: null }); this.render(); this.dlg._changed('rows'); }, { icon: 'plus' });
    this.remBox = h('div', { class: 'cut-stock' });
    d.custom(this.remBox);
    d.info('On hand blank: not counted (as many as a nest needs). A row for one material and thickness counts over an "Any" row of the same size. Keep Remnants adds the offcuts a nest leaves; a nest of their material and thickness uses them first. Saved in your settings (Undo does not take it back).');
    this.render();
  }

  render() {
    const sel = (opts, v, on) => { const s = h('select', { class: 'inp' }, opts.map((o) => h('option', { value: o.value }, o.label))); s.value = v; s.onchange = () => on(s.value); return s; };
    const head = h('div', { class: 'cut-st-row cut-st-head' }, h('span', null, 'Size'), h('span', null, 'Material'), h('span', null, 'Thickness'), h('span', null, 'On hand'), h('span'));
    const rows = this.rows.map((r, i) => {
      const thick = [{ value: '', label: 'Any' }, ...(r.material === '*' ? [] : thicknessesOf(r.material).map((t) => ({ value: String(t.T), label: t.label })))];
      const n = h('input', { class: 'inp', value: r.onHand ?? '', placeholder: 'not counted', inputmode: 'numeric' });
      n.oninput = () => { const t = n.value.trim(); const v = Number(t); n.classList.toggle('bad', !!t && !(Number.isInteger(v) && v >= 0)); r.onHand = t === '' ? null : v; this.dlg._changed('rows'); };
      return h('div', { class: 'cut-st-row' },
        sel(SIZES.map((z) => ({ value: z.id, label: z.name })), r.size, (v) => { r.size = v; }),
        sel([{ value: '*', label: 'Any' }, ...MATERIAL_OPTIONS], r.material, (v) => { r.material = v; r.T = null; this.render(); }),
        sel(thick, r.T === null ? '' : String(r.T), (v) => { r.T = v === '' ? null : Number(v); }),
        n,
        h('button', { class: 'btn small', title: 'Remove this size', onclick: () => { this.rows.splice(i, 1); this.render(); this.dlg._changed('rows'); } }, iconEl('delete')));
    });
    this.table.replaceChildren(head, ...rows);
    const rem = this.remnants.map((r, i) => h('div', { class: 'cut-st-rem' },
      h('span', null, `${r.name} · ${stockWords(r.material, r.T, r.gauge)}`),
      h('button', { class: 'btn small', title: 'Remove this remnant', onclick: () => { this.remnants.splice(i, 1); this.render(); } }, iconEl('delete'))));
    this.remBox.replaceChildren(h('div', { class: 'cut-st-title' }, `REMNANTS (${this.remnants.length})`), ...(rem.length ? rem : [h('div', { class: 'cut-st-none' }, 'None kept yet')]));
  }

  problem() {
    if (this.rows?.some((r) => r.onHand !== null && !(Number.isInteger(r.onHand) && r.onHand >= 0))) return 'On hand: a whole number, or blank';
    return null;
  }

  async commit() {
    if (this.problem()) throw inputError(this.problem());
    this.app.prefs.cutStock = { library: this.rows, remnants: this.remnants };
    this.app.savePrefs();
    this.app.emit('prefs', this.app.prefs);
    this.cleanup();
    toast('Stock library saved', 'ok', 2000);
  }
}

// ------------------------------------------------------------------ Cut Machines
export class MachinesCmd extends CutDialog {
  async build(d) {
    const prefs = this.app.prefs;
    this.which = d.dropdown('machine', 'Machine', MACHINE_IDS.map((id) => ({ value: id, label: MACHINES.machines[id].label })), this.args?.machine || 'plasma');
    this.post = d.info('');
    this.leads = d.check('leads', 'Lead-ins / Lead-outs', false);
    this.leadIn = d.value('leadIn', 'Lead-in', { kind: 'length', expr: '0.25 in' });
    this.leadOut = d.value('leadOut', 'Lead-out', { kind: 'length', expr: '0.125 in' });
    this.material = d.dropdown('material', 'Feeds For', MATERIAL_OPTIONS, 'galv');
    this.feeds = h('div', { class: 'cut-feeds' });
    d.custom(this.feeds);
    d.info('Feeds in inches per minute per thickness: the program\'s one F word. The table\'s control offsets the torch for the kerf, so the programs cut the outlines as drawn. Saved in your settings.');
    this.edits = {};
    for (const id of MACHINE_IDS) { const m = machineOf(prefs, id); this.edits[id] = { leads: !!m.leads, leadIn: m.leadIn, leadOut: m.leadOut, feeds: JSON.parse(JSON.stringify(m.feeds || {})) }; }
    this.load();
    this.which.onChange = () => this.load();
    this.material.onChange = () => this.renderFeeds();
  }

  load() {
    const id = this.which.value, e = this.edits[id], m = MACHINES.machines[id];
    this.post.textContent = m.post ? `Writes the ${m.post === 'compact' ? 'Plasma' : m.post} dialect: G90 G70, one feed, pierce on a corner, arcs with I J, park at X${m.park[0]} Y${m.park[1]}.` : 'Not set up: its post (the controller it writes for) is not chosen yet. It nests and plays in the Toolpath Check, but writes no program until the shop sets it up.';
    this.leads.value = e.leads;
    this.leadIn.setExpr(`${e.leadIn} in`);
    this.leadOut.setExpr(`${e.leadOut} in`);
    this.renderFeeds();
  }

  renderFeeds() {
    const id = this.which.value, mat = this.material.value, e = this.edits[id];
    const rows = thicknessesOf(mat).map((t) => {
      const row = (e.feeds[mat] || []).find((r) => Math.abs(r[0] - t.T) < 1e-6);
      const inp = h('input', { class: 'inp', value: row ? row[1] : '', placeholder: String(machineOf(this.app.prefs, id).feed), inputmode: 'numeric' });
      inp.oninput = () => {
        const v = Number(inp.value);
        const list = (e.feeds[mat] ||= []).filter((r) => Math.abs(r[0] - t.T) >= 1e-6);
        if (inp.value.trim() && v > 0) list.push([t.T, v]);
        e.feeds[mat] = list.sort((a, b) => a[0] - b[0]);
        inp.classList.toggle('bad', !!inp.value.trim() && !(v > 0));
      };
      return h('div', { class: 'cut-feed-row' }, h('span', null, t.label), inp);
    });
    this.feeds.replaceChildren(...rows);
  }

  changed(id) {
    if (!this.dlg || !this.edits) return;
    const e = this.edits[this.which.value];
    if (id === 'leads') e.leads = this.leads.value;
    if (id === 'leadIn' && this.leadIn.ok) e.leadIn = this.leadIn.value;
    if (id === 'leadOut' && this.leadOut.ok) e.leadOut = this.leadOut.value;
    this.dlg.show('leadIn', this.leads.value);
    this.dlg.show('leadOut', this.leads.value);
  }

  async commit() {
    for (const e of Object.values(this.edits)) if (!(e.leadIn >= 0 && e.leadIn <= 2 && e.leadOut >= 0 && e.leadOut <= 2)) throw inputError('Lead-in and lead-out: 0 to 2"');
    this.app.prefs.cutMachines = this.edits;
    this.app.savePrefs();
    this.app.emit('prefs', this.app.prefs);
    this.cleanup();
    toast('Cut machines saved', 'ok', 2000);
  }
}

// ------------------------------------------------------------------ Keep Remnants
export class RemnantsCmd extends CutDialog {
  async start() {
    if (!this.app.doc.data.cut?.nests?.length) { toast('Nothing is nested yet: Nest first', 'info'); return; }
    await super.start();
  }
  async build(d) {
    this.shape = d.dropdown('shape', 'Shape', [{ value: 'rect', label: 'Rectangle past the parts' }, { value: 'shape', label: 'As the parts leave it' }], 'rect');
    this.min = d.value('min', 'Least Size', { kind: 'length', expr: `${STOCK.remnants.minSize} in` });
    this.takeOff = d.check('takeOff', 'Take Sheets Off Stock', true);
    d.info('Each sheet\'s offcut goes into the stock library for its material and thickness, and the next nest of it uses the remnants first. Sheets cut come off the stock on hand where it is counted; a remnant cut is used up. Saved in your settings (Undo does not take it back). Coil keeps no remnant: it goes on.');
  }
  async commit() {
    const min = this.min.value;
    if (!(min > 0 && min <= 120)) throw inputError('Least Size: more than 0 and up to 120"');
    const r = keepRemnants(this.app, { nests: this.args?.nests || null, shape: this.shape.value === 'shape', minSize: min, takeOff: this.takeOff.value });
    this.cleanup();
    toast(r.kept.length ? `${r.kept.length} remnant${r.kept.length === 1 ? '' : 's'} kept in the stock library` : `No offcut of ${min}" or more to keep`, r.kept.length ? 'ok' : 'info', 3500);
    this.app.browser.render();
  }
}
