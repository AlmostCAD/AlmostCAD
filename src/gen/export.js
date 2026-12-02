// GENERATIVE DESIGN > Export Outcome: an outcome brought into the design, or saved as a file.
//   Solid Body      the outcome's shape a body of the design (a 'genshape' step: src/kernel/features/gen.js), one undo step
//   Mesh Body       the same triangles as a mesh body, where the build has mesh bodies (the mesh import's Convert Mesh
//                   makes it a solid its own way): offered only then
//   STL File…       the shape as a binary STL (inches)
//   Sketch Profile  a 2-axis cutting outcome's fitted profile (lines, arcs, holes as circles) as a sketch on the origin
//                   plane square to the cut, extruded to the plate's thickness at the plate's place
//   DXF File…       that profile for the cutting table (true arcs and circles; inches)
import { FeatureCommand, inputError } from '../commands/feature.js';
import { toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import { uid } from '../core/events.js';
import { stlBinary } from '../sim/topo/shape.js';
import { profileDXF, profileCounts } from '../sim/topo/profile.js';
import { activeGen } from './study.js';
import { outcomeName } from './workspace.js';

export const EXPORT_AS = Object.freeze({ solid: 'Solid Body', mesh: 'Mesh Body', stl: 'STL File', sketch: 'Sketch Profile', dxf: 'DXF File' });
/** Mesh bodies are in the build when the mesh import's Convert Mesh is. */
export const hasMeshBodies = (app) => !!(app.cmds?.get?.('mesh.convert'));
/** What an outcome can be exported as. */
export function exportKinds(app, rec) {
  const out = ['solid'];
  if (hasMeshBodies(app)) out.push('mesh');
  out.push('stl');
  if (rec?.kind === 'cut2') out.push('sketch', 'dxf');
  return out;
}

const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const bytesOf = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
/** The surface as the outcome step keeps it (src/kernel/features/gen.js unpackSurface). */
export const packSurface = (surf, name) => JSON.stringify({ name, p: b64(bytesOf(Float32Array.from(surf.positions))), i: b64(bytesOf(Uint32Array.from(surf.indices))) });

const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Export one outcome: -> what was made ({feature} | {path} | {sketch, extrude}) or null (a file not saved). */
export async function exportOutcome(app, rec, as, { name = null, path = null, overwrite = false } = {}) {
  const ws = app.genWs, st = activeGen(app.doc.data);
  const o = await ws.outcome(rec);
  const nm = (name || rec.name || outcomeName(rec)).trim();
  const kinds = exportKinds(app, rec);
  if (!kinds.includes(as)) throw new Error(as === 'mesh' ? 'Mesh bodies are not in this build: export it as a Solid Body or an STL file' : as === 'sketch' || as === 'dxf' ? 'Only a 2-Axis Cutting outcome has a flat profile' : `Export as one of: ${kinds.map((k) => EXPORT_AS[k]).join(', ')}`);
  const file = async (data, ext, filter) => {
    if (path) { const r = await host.writeFile({ path, data, overwrite }); return r?.path || path; }
    return host.exportFile({ defaultName: `${safeName(`${app.doc.name} ${nm}`)}.${ext}`, data, filters: [filter] });
  };
  if (as === 'stl') return { path: await file(stlBinary(o.surface, `${app.doc.name} ${nm}`), 'stl', { name: 'STL mesh (*.stl)', extensions: ['stl'] }) };
  if (as === 'dxf') return { path: await file(profileDXF(o.profile), 'dxf', { name: 'DXF (*.dxf)', extensions: ['dxf'] }) };
  if (as === 'solid' || as === 'mesh') {
    let fid = null;
    await app.commit(`Export Outcome ${nm}`, (doc) => {
      const f = { id: uid('gen'), type: 'genshape', name: nm, as, asset: doc.putAsset(packSurface(o.surface, nm)), study: st?.id, outcome: rec.id };
      doc.addFeature(f);
      fid = f.id;
    }, app.doc.marker);
    return { feature: fid };
  }
  // the profile as a sketch, extruded to the plate
  const pr = o.profile;
  const plane = ['YZ', 'XZ', 'XY'][pr.axis];
  const { frame } = await app.kernel.call('frame', { index: app.doc.marker, plane: { kind: 'origin', name: plane } });
  const p = (pr.axis + 1) % 3, q = (pr.axis + 2) % 3;
  const to2 = (uv) => { const P = [0, 0, 0]; P[p] = uv[0]; P[q] = uv[1]; P[pr.axis] = 0; const d = P.map((v, k) => v - frame.o[k]); return [d[0] * frame.x[0] + d[1] * frame.x[1] + d[2] * frame.x[2], d[0] * frame.y[0] + d[1] * frame.y[1] + d[2] * frame.y[2]]; };
  // the sketch's handedness against the profile's: an arc's turn flips when the sketch looks from the other side
  const flip = frame.n[pr.axis] < 0;
  const geometry = [];
  let k = 0, v = 0;
  for (const loop of pr.loops) {
    const runs = loop.items.filter((it) => it.kind !== 'circle');
    for (const it of loop.items) if (it.kind === 'circle') geometry.push({ type: 'circle', id: `g${k++}`, center: to2(it.c), radius: it.r, dimension: false });
    if (!runs.length) continue;
    // one point a corner, shared by the pieces either side of it (the loop closes on its own points)
    const ids = runs.map((it) => { const id = `v${v++}`; geometry.push({ type: 'point', id, at: to2(it.a) }); return id; });
    runs.forEach((it, i) => {
      const a = ids[i], b = ids[(i + 1) % ids.length];
      if (it.kind === 'line') geometry.push({ type: 'line', id: `g${k++}`, from: a, to: b });
      else geometry.push({ type: 'arc', id: `g${k++}`, center: to2(it.c), start: a, end: b, clockwise: it.ccw === flip, dimension: false });
    });
  }
  // the sketch and the extrude are made the way the AI tools make them (they take DESIGN for it): once Export Outcome's
  // own dialog is gone, and GENERATIVE DESIGN is shown again after
  for (let k = 0; k < 40 && app.command; k++) await new Promise((r) => setTimeout(r, 50));
  const back = app.workspace;
  const call = async (method, params) => {
    // inside a tool call already (the AI's gen_export): straight to the tool, not behind itself in the queue
    if (app.automation.active) return app.automation[method](params);
    const r = await app.automation.call(method, params);
    if (!r.ok) throw new Error(r.error?.message || r.error || `${method} failed`);
    return r.result;
  };
  let sk, ex, sname;
  try {
    sname = app.doc.nextName(safeName(`${nm} profile`).replace(/[^A-Za-z0-9 _-]/g, '') || 'Profile');
    sk = await call('create_sketch', { plane, name: sname, geometry });
    // the plate from s0 to s1 along the cut: started at the near face along the sketch's normal
    const t = pr.s1 - pr.s0, up = frame.n[pr.axis] > 0;
    const start = up ? pr.s0 : -pr.s1;
    ex = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sname }, d1: `${t} in`, op: 'new', ...(Math.abs(start) > 1e-9 ? { start: 'offset', offset: `${start} in` } : {}) }, name: app.doc.nextName(safeName(`${nm} plate`).replace(/[^A-Za-z0-9 _-]/g, '') || 'Plate') });
  } finally {
    if (back && app.workspace !== back) await app.setWorkspace(back);
  }
  return { sketch: sk?.sketch || sname, extrude: ex?.feature || ex?.name || null, counts: profileCounts(pr) };
}

export class ExportOutcomeCmd extends FeatureCommand {
  constructor(app, def) { super(app, def, null); }
  async build(d) {
    const st = activeGen(this.app.doc.data);
    this.recs = st?.outcomes || [];
    const pre = this.args?.outcome && this.recs.some((r) => r.id === this.args.outcome) ? this.args.outcome : this.app.genWs?.shown?.id && this.recs.some((r) => r.id === this.app.genWs.shown.id) ? this.app.genWs.shown.id : this.recs[0]?.id;
    this.outcome = d.dropdown('outcome', 'Outcome', this.recs.map((r) => ({ value: r.id, label: r.name || outcomeName(r) })), pre);
    this.as = d.dropdown('as', 'Export As', Object.entries(EXPORT_AS).map(([value, label]) => ({ value, label })), this.args?.as || 'solid');
    this.info = d.info('');
  }
  problem() { return this.recs?.length ? null : 'No outcomes yet: Generate makes them'; }
  rec() { return this.recs.find((r) => r.id === this.outcome.value) || null; }
  update() {
    const rec = this.rec(), kinds = exportKinds(this.app, rec);
    // a choice the outcome cannot take is shown greyed, with why
    for (const o of this.as.el?.querySelectorAll?.('option') || []) {
      o.disabled = !kinds.includes(o.value);
      o.title = o.disabled ? (o.value === 'mesh' ? 'Mesh bodies are not in this build' : 'Only a 2-Axis Cutting outcome has a flat profile') : '';
    }
    if (!kinds.includes(this.as.value)) this.as.value = 'solid';
    const words = {
      solid: 'A body of the design: the outcome\'s smooth shape, flat faces merged. Model the part again over it, or use it as it is.',
      mesh: 'A mesh body of the design (its triangles as they are): Convert Mesh makes it a solid.',
      stl: 'An STL file (inches) for a printer or another program.',
      sketch: 'A sketch of the cut profile (lines, arcs, holes as circles) on the origin plane square to the cut, extruded to the plate\'s thickness where the plate is.',
      dxf: 'A DXF of the profile for the cutting table: true arcs and circles, inches, on layer CUT.',
    }[this.as.value];
    const c = rec?.kind === 'cut2' && this.app.genWs?.cache.get(rec.id)?.profile ? profileCounts(this.app.genWs.cache.get(rec.id).profile) : null;
    if (this.info) this.info.textContent = `${words}${c ? ` Profile: ${c.lines} line${c.lines === 1 ? '' : 's'}, ${c.arcs} arc${c.arcs === 1 ? '' : 's'}, ${c.circles} circle${c.circles === 1 ? '' : 's'}.` : ''}`;
  }
  changed() {
    if (!this.dlg) return;
    const rec = this.rec();
    if (rec && !this.app.genWs.cache.has(rec.id)) this.app.genWs.outcome(rec).then(() => this.update()).catch(() => {});
    this.update();
    this.dlg.message('');
  }
  async commit() {
    const rec = this.rec();
    if (!rec) throw inputError('Outcome: pick one');
    const as = this.as.value;
    if (!exportKinds(this.app, rec).includes(as)) throw inputError(`Export As: ${EXPORT_AS[as]} is not offered for this outcome`);
    this.cleanup();
    // the export runs once the dialog has let go (a sketch profile is made by the tools that refuse while a command is open)
    setTimeout(() => this.run(rec, as), 0);
  }
  async run(rec, as) {
    try {
      const r = await exportOutcome(this.app, rec, as);
      if (this.app.genWs) this.app.genWs.lastExport = { ok: true, as, ...r };
      if (r?.path) toast(`${as === 'dxf' ? 'DXF' : 'STL'} saved: ${r.path}`, 'ok', 4000);
      else if (r?.feature) toast(`${rec.name || outcomeName(rec)}: a body of the design now (DESIGN shows it)`, 'ok', 4000);
      else if (r?.sketch) toast(`${rec.name || outcomeName(rec)}: its profile sketched and extruded`, 'ok', 4000);
    } catch (e) {
      if (this.app.genWs) this.app.genWs.lastExport = { ok: false, as, error: e.message || String(e) };
      toast(`Export failed: ${e.message || e}`, 'error');
    }
  }
  async cancel() { this.cleanup(); }
}
