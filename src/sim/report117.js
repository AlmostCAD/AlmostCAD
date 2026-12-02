// The report of the c117s studies (printable HTML, Letter portrait; SIMULATION > RESULTS > Report…): solid static
// stress, thermal, thermal stress, vibration, buckling, shape optimization, and a frame's vibration and buckling. The
// study (its bodies and materials, supports, loads, heat, mesh), the results in numbers (each mode's frequency or load
// multiple), the mesh and the solve, and what the study does not cover. Pure; styled like the frame study's report.
import { fmtSf, fmtKsi, fmtIn, fmtMove, bandOf, ASD_OMEGA } from './results.js';
import { typeLabel, isSolid, itemWords, SOLID_NOTE, fmtHz, fmtF, fmtFactor, allItems } from './solidStudy.js';
import MATERIALS from './materials.json' with { type: 'json' };

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const trim = (v, d) => String(Math.round(v * 10 ** d) / 10 ** d);
const pct = (v) => `${trim(v * 100, 1)}%`;
const LIST_HEAD = { supports: 'Supports', loads: 'Loads', thermal: 'Thermal loads', contacts: 'Contacts', 'mesh.refine': 'Local mesh refinement', 'shape.preserve': 'Preserve regions', 'shape.obstacles': 'Obstacle regions', 'shape.symmetry': 'Symmetry planes' };

/** run: the solved run; opts: {docName, date, study, stale, names: {bodyId: name}} */
export function studyReportHTML(run, { docName = 'Untitled', date = new Date(), study = null, stale = false, names = null } = {}) {
  const d = date instanceof Date ? date : new Date(date);
  const nm = names || run.names || {};
  const nameOf = (id) => nm[id] || id;
  const type = run.type;
  const title = `${typeLabel(study || { type })}`.toUpperCase();
  const rows = [];
  const sm = run.summary || {};
  let head = '';
  if (run.modes) {
    const isB = type === 'buckling';
    head = isB
      ? (run.modes.length ? `Least load multiple: ${esc(fmtFactor(run.modes[0].factor))}${run.modes[0].factor < 1 ? ' — it buckles under these loads.' : ' — the loads times this buckle it.'}` : esc(run.note || 'No buckling mode found under these loads.'))
      : (run.modes.length ? `First natural frequency: ${esc(fmtHz(run.modes[0].hz))}` : 'No modes found.');
    rows.push(`<table><thead><tr><th>Mode</th><th>${isB ? 'Load multiple' : 'Frequency'}</th>${!isB && run.modes[0]?.participation ? '<th>Mass moving X</th><th>Y</th><th>Z</th>' : ''}</tr></thead><tbody>${run.modes.map((m, i) => `<tr${isB && m.factor < 1 ? ' class="fail"' : ''}><td>${i + 1}</td><td class="n">${esc(isB ? fmtFactor(m.factor) : fmtHz(m.hz))}</td>${!isB && m.participation ? m.participation.map((p) => `<td class="n">${esc(pct(p))}</td>`).join('') : ''}</tr>`).join('')}</tbody></table>`);
  }
  if (run.kind === 'solid') {
    const kv = [];
    if (sm.leastSf !== undefined && type !== 'buckling') { const b = bandOf(sm.leastSf); head = `Least safety factor (against yield): ${esc(fmtSf(sm.leastSf))} — ${b === 'fail' ? 'the metal yields: it does not hold' : b === 'close' ? `it holds, with less margin than ${ASD_OMEGA}` : 'it holds with room to spare'}.`; }
    if (sm.maxVm !== undefined) kv.push(['Von Mises stress, most', fmtKsi(sm.maxVm)]);
    if (sm.maxMove !== undefined) kv.push(['Displacement, most', fmtMove(sm.maxMove)]);
    if (sm.minT !== undefined) kv.push(['Temperature', `${fmtF(sm.minT)} to ${fmtF(sm.maxT)}`]);
    if (sm.maxFlux !== undefined) kv.push(['Heat flux, most', `${trim(sm.maxFlux, 1)} BTU/hr·ft²`]);
    if (sm.reactions) kv.push(['Reaction', `${trim(Math.hypot(...sm.reactions), 1)} lb`]);
    if (sm.weight > 0) kv.push(['Weight', `${trim(sm.weight, 2)} lb`]);
    if (sm.mass !== undefined && type === 'modal') kv.push(['Weight', `${trim(sm.weight, 2)} lb`]);
    if (type === 'shape') {
      head = `Shape optimization: ${esc(pct(sm.massShare))} of the design space kept (target ${esc(pct(sm.target))}).`;
      kv.push(['Stiffness gained', `${trim(sm.first / Math.max(sm.compliance, 1e-30), 2)} x the start's`], ['Steps', `${sm.iterations}${sm.converged ? ', settled' : ', stopped at the most'}`], ['Shape volume', `${trim(sm.shapeVolume, 2)} in³`]);
    }
    if (kv.length) rows.push(`<table><tbody>${kv.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`);
    const info = run.mesh?.info;
    if (info) rows.push(`<h2>MESH AND SOLVE</h2><div>${esc(`${info.elements.toLocaleString()} 10-node tetrahedra, ${info.nodes.toLocaleString()} nodes, element size ${fmtIn(info.size)}; the mesh holds ${pct(info.volume / (info.volumeCad || info.volume))} of the bodies' volume. Meshed in ${trim(info.seconds, 1)} s, solved in ${trim(run.solveSeconds ?? run.seconds, 1)} s (${run.method === 'direct' ? 'direct' : run.method === 'optimizer' ? 'optimizer' : `${run.iterations} iterations`}).`)}</div>`);
  }
  const study1 = [];
  if (study && isSolid(study)) {
    study1.push(`<div>Bodies: ${esc((run.bodyIds || []).map(nameOf).join(', ') || '-')}</div>`);
    if (study.selfWeight) study1.push('<div>Own weight: on</div>');
    if (study.ref !== undefined && type === 'thermalStress') study1.push(`<div>Stress-free temperature: ${esc(fmtF(study.ref))}</div>`);
    const by = new Map();
    for (const { item, list } of allItems(study)) { if (!by.has(list)) by.set(list, []); by.get(list).push(item); }
    for (const [list, items] of by) study1.push(`<div>${esc(LIST_HEAD[list] || list)}</div><ul>${items.map((it) => `<li>${esc(itemWords(it, list, nameOf))}</li>`).join('')}</ul>`);
  } else if (study) {
    study1.push(`<div>Frame members, ${study.free ? 'held by nothing (free)' : `${(study.supports || []).length} support${(study.supports || []).length === 1 ? '' : 's'}`}; own weight ${study.selfWeight !== false ? 'on' : 'off'}</div>`);
  }
  const mats = (run.materials || []).map((m) => {
    const g = MATERIALS.grades.find((x) => x.key === m.key);
    const t = g?.thermal;
    return `<div class="rule"><b>${esc(m.name)}</b>: E ${esc(g?.E_ksi)} ksi${g?.Fy_ksi ? `, Fy ${esc(g.Fy_ksi)} ksi` : ''}, density ${esc(trim(m.density, 4))} lb/in³${t ? `, conductivity ${esc(t.k_btu_hr_ft_F)} BTU/hr·ft·°F, expansion ${esc(t.alpha_uin_in_F)} µin/in·°F` : ''}${t?.verify || g?.verify ? ' <span class="vf">*</span>' : ''}</div>`;
  }).join('');
  const note = run.kind === 'frame'
    ? (type === 'buckling' ? 'Linear buckling of the frame members (each cut in eight; the static solve\'s axial forces make the stress stiffness). Real frames buckle sooner: use a margin. It does not check a beam\'s sideways buckling or local buckling of thin walls.' : 'Natural frequencies of the frame members (each cut in eight, consistent mass of the steel only: add what they carry as a load does not count here).')
    : SOLID_NOTE[type] || '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docName)} – ${esc(typeLabel(study || { type }))}</title><style>
  *{box-sizing:border-box} body{font:11px/1.4 "Segoe UI",Arial,sans-serif;color:#111;margin:0;padding:.4in}
  .hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:8px}
  .hd h1{font-size:18px;margin:0;letter-spacing:.06em} .hd .meta{text-align:right;color:#333}
  .least{font-size:13px;font-weight:600;margin:6px 0} .note{color:#444;margin:2px 0} .stale{color:#8a5a00;font-weight:600}
  table{border-collapse:collapse;width:100%;margin-top:8px} th,td{border:1px solid #777;padding:3px 6px;text-align:left;vertical-align:top}
  th{background:#e8e8e8;font-weight:600} td.n{text-align:right;white-space:nowrap} tr.fail td{color:#b00000}
  .vf{color:#8a5a00;font-weight:700} h2{font-size:13px;margin:16px 0 6px;letter-spacing:.05em}
  .rule{margin:0 0 7px} ul{margin:4px 0 0 18px;padding:0}
  </style></head><body>
  <div class="hd"><div><h1>${esc(title)}</h1><div>${esc(docName)}${study ? ` · ${esc(study.name)}` : ''}</div></div><div class="meta">${esc(d.toLocaleDateString())}<br>${run.kind === 'frame' ? 'Frame members' : 'Solid bodies'}</div></div>
  ${stale ? '<div class="stale">The study or the model changed after it was solved: these results are out of date.</div>' : ''}
  ${run.lost ? `<div class="stale">${run.lost} picked face${run.lost === 1 ? ' was' : 's were'} gone from the model and left out.</div>` : ''}
  <div class="least">${head}</div>
  ${rows.join('')}
  <h2>THE STUDY</h2>${study1.join('')}
  ${mats ? `<h2>MATERIALS</h2>${mats}` : ''}
  <h2>WHAT IT COVERS</h2><div class="note">${esc(note)}</div>
  ${mats.includes('class="vf"') ? '<div class="note"><span class="vf">*</span> typical values with thin backing: confirm them for this material.</div>' : ''}
  </body></html>`;
}
