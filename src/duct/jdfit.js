// DESIGN > DUCT > JDuctCAM Fitting: any fitting JDuctCAM can cut (its whole list, the gap2 families with it), placed in
// the model with JDuctCAM's own 3D of it. The sizes are the fitting's own fields (JDuctCAM's names for them); the 3D
// comes from JDuctCAM (/api/mesh) when the dialog is open and is kept in the feature, so the design opens and builds
// without JDuctCAM; the fitting goes to JDuctCAM with the rest of the duct job (Duct Fittings, Send to JDuctCAM).
//
// Feature: { type: 'jdfit', jtype, roles: { w, d, dia, ... }, opts: { material, gauge, qty }, mesh (packed),
//            place: { point?, dir }, roll, label }
import { FeatureCommand, inputError } from '../commands/feature.js';
import { registerResolvers, ResolveError } from '../doc/resolve.js';
import { fittingsList, fittingSpec, itemFromRoles, fittingLabelOf } from './jdfittings.js';
import { MATERIALS, gaugeT, gaugeTable, DUCT_STANDARDS } from './catalog.js';
import { placeOf, DIRS } from './resolve.js';
import { jdRequest, jdStatus, jdLaunch, refreshFittings } from './jductcam.js';

/** The size fields a JDuctCAM fitting can have (its takeoff roles), in the order the dialog shows them. */
export const ROLES = ['w', 'd', 'dia', 'w2', 'd2', 'dia2', 'l', 'angle', 'offset', 'throat', 'str', 'bl'];
const ROLE_START = { w: 20, d: 12, dia: 12, w2: 16, d2: 10, dia2: 8, l: 24, angle: 45, offset: 6, throat: 4, str: 0, bl: 12 };
const ROLE_WORD = { w: 'Width', d: 'Depth', dia: 'Diameter', w2: 'Width 2', d2: 'Depth 2', dia2: 'Diameter 2', l: 'Length', angle: 'Angle', offset: 'Offset', throat: 'Throat', str: 'Straight', bl: 'Branch length' };
const DIR_OPTS = Object.keys(DIRS).map((k) => ({ value: k, label: { '+X': '+X', '-X': '−X', '+Y': '+Y', '-Y': '−Y', '+Z': '+Z (up)', '-Z': '−Z (down)' }[k] }));
const ROLLS = [{ value: '0', label: '0°' }, { value: '90', label: '90°' }, { value: '180', label: '180°' }, { value: '270', label: '270°' }];
const SHAPE_WORD = { rect: 'rect', round: 'round', oval: 'flat oval', mixed: 'two shapes', flat: 'flat' };

/** What a role starts at for a fitting: its tile's starting value for that field, else the usual size. */
export function roleStart(spec, role) {
  const f = spec.fields.find((x) => x.role === role);
  const d = f && (spec.defaults || []).find((x) => x.key === f.key);
  if (d && typeof d.value === 'number') return d.value;
  if (role === 'angle' && /elbow|bend/i.test(spec.label)) return 90;
  return ROLE_START[role];
}

// ───────────────────────────── the 3D, kept small ─────────────────────────────

/** JDuctCAM's mesh -> the feature's: points welded (JDuctCAM gives every triangle its own three), numbers rounded. */
export function packMesh(m) {
  if (!m || !Array.isArray(m.vertices) || !Array.isArray(m.faces)) throw new Error('AlmostCAM gave no 3D for this fitting');
  const at = new Map(), v = [], f = [], n = [], p = [], names = [];
  const pieceIx = new Map();
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  m.faces.forEach((tri, i) => {
    for (const vi of tri) {
      const q = m.vertices[vi];
      const k = `${r4(q[0])},${r4(q[1])},${r4(q[2])}`;
      if (!at.has(k)) { at.set(k, v.length / 3); v.push(r4(q[0]), r4(q[1]), r4(q[2])); }
      f.push(at.get(k));
    }
    const nn = m.normals?.[i] || [0, 0, 0];
    n.push(Math.round(nn[0] * 1e3) / 1e3, Math.round(nn[1] * 1e3) / 1e3, Math.round(nn[2] * 1e3) / 1e3);
    const name = String(m.pieces?.[i] ?? 'PIECE');
    if (!pieceIx.has(name)) { pieceIx.set(name, names.length); names.push(name); }
    p.push(pieceIx.get(name));
  });
  return { v, f, n, p, names, kind: m.kind || 'true' };
}
/** The feature's mesh -> meshSolid's: { vertices, faces, normals, pieces }. */
export function unpackMesh(m) {
  if (!m || !Array.isArray(m.v) || !Array.isArray(m.f)) return null;
  const vertices = [], faces = [], normals = [], pieces = [];
  for (let i = 0; i + 2 < m.v.length; i += 3) vertices.push([m.v[i], m.v[i + 1], m.v[i + 2]]);
  for (let i = 0, t = 0; i + 2 < m.f.length; i += 3, t++) {
    faces.push([m.f[i], m.f[i + 1], m.f[i + 2]]);
    normals.push([m.n?.[3 * t] ?? 0, m.n?.[3 * t + 1] ?? 0, m.n?.[3 * t + 2] ?? 0]);
    pieces.push(m.names?.[m.p?.[t]] ?? 'PIECE');
  }
  return { vertices, faces, normals, pieces };
}

/** The JDuctCAM job item of a JDuctCAM fitting feature. */
export function jdfitItem(f, name = '') {
  const o = f.opts || {};
  const it = itemFromRoles(f.jtype, f.roles || {}, { params: f.params || {} });
  const mat = o.material || DUCT_STANDARDS.defaults.material;
  return { ...it, gauge: String(o.gauge || DUCT_STANDARDS.defaults.gauge), material: mat, gauge_table: (DUCT_STANDARDS.materials[mat]?.label || 'Galvanized').toUpperCase(), qty: Math.max(1, Math.round(o.qty || 1)), ...(name ? { name } : {}) };
}
/** Its size in words (the takeoff's fields, in the fitting's own order). */
export function jdfitSize(app, f) {
  const spec = fittingSpec(f.jtype);
  if (!spec) return '';
  return spec.fields.filter((x) => f.roles?.[x.role] != null && x.role !== 'angle').slice(0, 4).map((x) => app.fmtLen(f.roles[x.role])).join(' × ');
}

export const JDFIT_RESOLVERS = {
  jdfit: (ctx, f) => {
    if (!f.jtype) throw new ResolveError('No AlmostCAM fitting picked');
    const o = f.opts || {};
    const T = gaugeT(o.material || DUCT_STANDARDS.defaults.material, o.gauge || DUCT_STANDARDS.defaults.gauge);
    const mesh = unpackMesh(f.mesh);
    if (!mesh) throw new ResolveError('This AlmostCAM fitting has no 3D yet: edit it with AlmostCAM running');
    return { id: f.id, type: 'jdfit', jtype: f.jtype, label: f.label || fittingLabelOf(f.jtype), T, mesh, warnings: Array.isArray(f.mesh?.warnings) ? f.mesh.warnings.map(String) : [], place: placeOf(ctx, f), roll: Number(f.roll) || 0, family: fittingSpec(f.jtype)?.shape || 'jductcam' };
  },
};
export function registerJdfitResolvers() { registerResolvers(JDFIT_RESOLVERS); }

// ───────────────────────────── the command ─────────────────────────────

export class JdFitCmd extends FeatureCommand {
  get title() { return this.editing ? 'EDIT ALMOSTCAM FITTING' : 'ALMOSTCAM FITTING'; }

  async build(d, f) {
    const app = this.app;
    this.byAutomation = !!app.automationOpening;
    await refreshFittings(app).catch(() => false);
    const list = fittingsList();
    const first = f?.jtype || (this.byAutomation ? null : app.prefs.jdfitLast) || 'rect_y_branch';
    this.find = d.text('find', 'Find', '', { placeholder: 'y branch, damper, hood…' });
    this.jtype = d.dropdown('jtype', 'Fitting', this.typeOptions(list, ''), fittingSpec(first) ? first : list[0].type);
    // where it goes (as a duct fitting started at a point), then its own sizes
    this.start = d.selection('start', 'Start Point', { filter: new Set(['sketchPoint', 'vertex']), min: 0, prompt: 'Pick where it goes (optional: the origin)' });
    this.dir = d.dropdown('dir', 'Flow Direction', DIR_OPTS, f?.place?.dir || (this.byAutomation ? null : app.prefs.ductDir) || '+X');
    this.roll = d.dropdown('roll', 'Rotate', ROLLS, String(f?.roll ?? 0));
    this.vals = {};
    for (const role of ROLES) {
      const kind = role === 'angle' ? 'angle' : 'length';
      const v = f?.roles?.[role] ?? roleStart(fittingSpec(this.jtype.value) || { fields: [], label: '' }, role) ?? 0;
      this.vals[role] = d.value(role, ROLE_WORD[role], { kind, expr: kind === 'angle' ? `${v} deg` : app.fmtLen(v) });
    }
    this.status = d.info('');
    this.status.style.display = 'none';
    this.startBtn = d.button('Start AlmostCAM', () => this.launch(), { icon: 'app-jductcam' });
    this.startRow = this.startBtn.parentElement;
    this.showStart(false);
    d.group('Material & Quantity', { collapsed: !!f });
    // the shop's last choice for this kind of duct (as a duct fitting's), else the neutral defaults
    const last = this.byAutomation ? {} : (app.prefs.ductLast || {})[this.family()] || {};
    const o = f?.opts || {};
    const mat = o.material || last.material || DUCT_STANDARDS.defaults.material;
    this.material = d.dropdown('material', 'Material', MATERIALS.map((m) => ({ value: m.key, label: m.label })), mat);
    this.gauge = d.dropdown('gauge', 'Gauge', this.gaugeOptions(mat), String(o.gauge || last.gauge || DUCT_STANDARDS.defaults.gauge));
    this.qty = d.value('qty', 'Quantity', { kind: 'count', expr: String(o.qty || 1), hint: false });
    d.endGroup();
    this.mesh = f?.mesh || null;
    this.meshKey = f?.mesh ? this.keyNow() : null;
    if (f?.place?.point?.kind === 'sketchPoint') this.start.items = [{ kind: 'sketchPoint', sketch: f.place.point.sketch, id: f.place.point.id, key: `${f.place.point.sketch}:${f.place.point.id}` }];
    else if (f?.place?.point?.p) this.start.items = [{ kind: 'vertex', p: f.place.point.p, key: `v:${f.place.point.p.join(',')}` }];
    if (this.start.items?.length) this.start.render();
    d.onChange((id) => this.onField(id));
    this.syncFields(!!f);
    this.fetchSoon();
  }

  typeOptions(list, find) {
    const q = String(find || '').trim().toLowerCase();
    const hit = (s) => !q || s.label.toLowerCase().includes(q) || s.type.includes(q.replace(/\s+/g, '_')) || (s.words || []).some((w) => w.includes(q)) || (s.mark || '').toLowerCase() === q;
    return list.filter(hit).map((s) => ({ value: s.type, label: `${s.label}${s.mark ? ` (${s.mark})` : ''} · ${SHAPE_WORD[s.shape] || s.shape || ''}`.replace(/ · $/, '') }));
  }
  /** Which of the shop's remembered choices it takes: a round fitting's or a rectangular one's. */
  family() { return fittingSpec(this.jtype?.value)?.shape === 'round' ? 'round' : 'rect'; }
  showStart(on) { if (this.startRow) this.startRow.style.display = on ? '' : 'none'; }
  gaugeOptions(material) { return gaugeTable(material).map(([g, t]) => ({ value: String(g), label: `${g} ga (${t.toFixed(4)}")` })); }

  /** Only the fitting's own fields show, by its own names. */
  syncFields(keep = false) {
    const spec = fittingSpec(this.jtype.value);
    for (const role of ROLES) {
      const fl = spec?.fields.find((x) => x.role === role);
      this.dlg.show(role, !!fl);
      const lab = this.vals[role].row?.querySelector(':scope > label');
      if (lab) lab.textContent = fl ? fl.label : ROLE_WORD[role];
      if (fl && !keep) {
        const v = roleStart(spec, role) ?? 0;
        this.vals[role].expr = role === 'angle' ? `${v} deg` : this.app.fmtLen(v);
      }
    }
  }

  onField(id) {
    if (id === 'find') {
      const opts = this.typeOptions(fittingsList(), this.find.value);
      const cur = this.jtype.value;
      this.jtype.el.innerHTML = '';
      this.jtype.options = opts;
      for (const o of opts) this.jtype.el.append(Object.assign(document.createElement('option'), { value: o.value, textContent: o.label }));
      if (opts.some((o) => o.value === cur)) this.jtype.value = cur;
      else if (opts.length) { this.jtype.value = opts[0].value; this.syncFields(); }
    }
    if (id === 'jtype') this.syncFields();
    if (id === 'material') {
      const cur = this.gauge.value;
      const opts = this.gaugeOptions(this.material.value);
      this.gauge.el.innerHTML = '';
      this.gauge.options = opts;
      for (const o of opts) this.gauge.el.append(Object.assign(document.createElement('option'), { value: o.value, textContent: o.label }));
      this.gauge.value = opts.some((o) => o.value === cur) ? cur : (opts.find((o) => o.value === '24') || opts[0]).value;
    }
    if (['jtype', 'find', ...ROLES].includes(id)) this.fetchSoon();
  }

  rolesNow() {
    const spec = fittingSpec(this.jtype.value);
    const r = {};
    for (const fl of spec?.fields || []) {
      const inp = this.vals[fl.role];
      if (!inp) continue;
      if (!inp.ok) return null;
      r[fl.role] = Math.round(inp.value * 1e4) / 1e4;
    }
    return r;
  }
  itemNow() {
    const roles = this.rolesNow();
    if (!roles) return null;
    return itemFromRoles(this.jtype.value, roles, { keepStandards: true });
  }
  keyNow() { try { return JSON.stringify(this.itemNow()); } catch { return null; } }

  /** JDuctCAM's 3D for the sizes now (a moment after the last change). */
  fetchSoon() {
    clearTimeout(this._t);
    this._t = setTimeout(() => { this.fetchMesh().catch(() => {}); }, 300);
  }
  async fetchMesh() {
    let item;
    try { item = this.itemNow(); } catch (e) { this.say(e.message, 'error'); this.mesh = null; this.meshKey = null; this.changed(); return false; }
    if (!item) return false;
    const key = JSON.stringify(item);
    if (key === this.meshKey && this.mesh) return true;
    const seq = (this._seq = (this._seq || 0) + 1);
    this.say('Asking AlmostCAM for its 3D…', 'info');
    const r = await jdRequest(this.app, 'POST', '/api/mesh', item);
    if (seq !== this._seq) return false;
    if (!r.ok || !r.json?.vertices) {
      this.mesh = null; this.meshKey = null;
      const down = !r.status;
      this.showStart(down);
      this.say(down ? 'AlmostCAM is not running: its 3D and its checks need it (Start AlmostCAM)' : (r.json?.error || r.json?.message || r.text || `AlmostCAM said no (${r.status})`), 'error');
      this.changed();
      return false;
    }
    this.showStart(false);
    this.mesh = packMesh(r.json);
    // what JDuctCAM says about it (a first article, a stand-in box) is the feature's warning: the dialog's warn line
    this.mesh.warnings = [...(r.json.kind === 'proxy' ? ['AlmostCAM draws no shape for this fitting yet: a stand-in box'] : []), ...(r.json.warnings || [])];
    this.meshKey = key;
    // a fine 3D (a flat oval offset's thousands of facets) takes the geometry engine a while: said, not a hang
    const tris = this.mesh.f.length / 3;
    this.say(tris > 3000 ? `AlmostCAM's 3D of it is fine (${tris.toLocaleString('en-US')} facets): it takes a few seconds to build` : '');
    this.changed();
    return true;
  }
  /** A refusal is the dialog's message (as any command's); while JDuctCAM is asked, a dim line under the sizes says so. */
  say(text, kind) {
    if (kind === 'error') { this.lastError = text; this.status.textContent = ''; this.status.style.display = 'none'; this.dlg.message(text, 'error'); return; }
    this.lastError = '';
    this.status.textContent = text || '';
    this.status.style.display = text ? '' : 'none';
  }
  async launch() {
    try {
      const st = await jdStatus(this.app);
      if (!st.running) await jdLaunch(this.app);
      await refreshFittings(this.app);
      await this.fetchMesh();
    } catch (e) { this.say(e.message, 'error'); }
  }

  placeNow() {
    const it = this.start.items?.[0];
    const dir = this.dir.value || '+X';
    if (!it) return { dir };
    if (it.kind === 'sketchPoint') return { point: { kind: 'sketchPoint', sketch: it.sketch, id: it.id }, dir };
    if (it.p) return { point: { p: it.p }, dir };
    return { dir };
  }
  optsNow() { return { material: this.material.value, gauge: this.gauge.value, qty: this.qty.ok ? Math.max(1, Math.round(this.qty.value)) : 1 }; }

  docForm() {
    const roles = this.rolesNow();
    if (!roles || !this.mesh || this.meshKey !== this.keyNow()) return null;
    return { id: this.editing?.id || '__preview', type: 'jdfit', jtype: this.jtype.value, roles, opts: this.optsNow(), mesh: this.mesh, place: this.placeNow(), roll: Number(this.roll.value) || 0, label: fittingLabelOf(this.jtype.value) };
  }

  async commit() {
    // the 3D for the sizes as they are now, before it goes in (a tool call does not wait for the moment after)
    clearTimeout(this._t);
    if (!(await this.fetchMesh())) throw inputError(this.lastError || 'AlmostCAM gave no 3D for this fitting');
    return super.commit();
  }

  async fill(f) {
    f.jtype = this.jtype.value;
    f.roles = this.rolesNow();
    f.opts = this.optsNow();
    f.mesh = this.mesh;
    f.place = this.placeNow();
    f.roll = Number(this.roll.value) || 0;
    f.label = fittingLabelOf(f.jtype);
    if (this.byAutomation) return;
    // remembered as a duct fitting's: the fitting picked, the flow direction, the metal for its kind of duct
    const p = this.app.prefs;
    p.jdfitLast = f.jtype;
    p.ductDir = this.dir.value;
    p.ductLast = { ...(p.ductLast || {}) };
    p.ductLast[this.family()] = { ...(p.ductLast[this.family()] || {}), gauge: f.opts.gauge, material: f.opts.material };
    this.app.savePrefs();
  }
}

export const JDFIT_COMMAND = {
  id: 'duct.jductcam', label: 'AlmostCAM Fitting', icon: 'app-jductcam', context: 'model', edits: 'jdfit',
  enabled: (app) => app.workspace === 'design',
  tip: 'Any fitting AlmostCAM cuts (Y branches, hoods, plenums, dampers, access doors, offsets...), with AlmostCAM\'s own 3D of it. It goes to AlmostCAM with the duct job.',
  run: async (app, args) => {
    if (app.mode === 'sketch' && !args?.edit) await app.exitSketchMode(true);
    if (app.mode === 'flat') await app.exitFlatPattern();
    const cmd = new JdFitCmd(app, { id: 'duct.jductcam', label: 'AlmostCAM Fitting', icon: 'app-jductcam', featureType: 'jdfit', baseName: 'AlmostCAMFitting' }, args?.edit || null);
    await cmd.start();
  },
};
