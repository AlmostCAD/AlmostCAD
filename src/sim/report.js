// The frame study's report (printable HTML, Letter portrait; SIMULATION > RESULTS > Report…): the study (supports,
// loads, pinned ends, grades), the least safety factor and why, each member's results, and what the check does not
// cover. Pure; styled like the Fab Check's print (src/fab/report.js).
import { leastWords, fmtSf, fmtSpan, fmtKsi, fmtIn, fmtMove, fmtLb, whereOn, bandOf, CHECK_NOTE, ASD_OMEGA, loadWords } from './results.js';
import { STUDY_KINDS } from './doc.js';
import MATERIALS from './materials.json' with { type: 'json' };

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const BAND = { fail: 'Does not hold', close: `Under ${ASD_OMEGA}`, ok: 'Holds', none: '-' };
const xyz = (p) => p.map((v) => `${Math.round(v * 100) / 100}`).join(', ');

/**
 * run: solveStudy's result (with .results); opts: {docName, date, study, members, gradeOf(member) -> grade row, stale}
 */
export function simReportHTML(run, { docName = 'Untitled', date = new Date(), study = null, members = [], gradeOf = () => null, stale = false } = {}) {
  const d = date instanceof Date ? date : new Date(date);
  const res = run.results;
  const least = leastWords(res);
  const byId = new Map(members.map((m) => [m.bodyId, m]));
  const rows = [...res.values()].sort((a, b) => a.sf - b.sf).map((r) => {
    const g = gradeOf(byId.get(r.bodyId) || { bodyId: r.bodyId });
    const band = bandOf(r.sf);
    return `<tr class="${band}"><td>${esc(r.role)} ${esc(r.name)}</td><td>${esc(g?.name || '-')}</td><td class="n">${esc(fmtSf(r.sf))}</td><td class="sev">${esc(BAND[band])}</td>
      <td>${esc(r.why === 'buckling under compression' ? 'buckling' : `${r.why === 'shear' ? 'shear' : 'bending, axial'}, ${whereOn(r, r.sfAt)}`)}</td>
      <td class="n">${esc(fmtKsi(r.sigma))}</td><td class="n">${esc(r.role === 'Column' ? '-' : fmtSpan(r.span))}</td><td class="n">${esc(fmtMove(r.maxMove))}</td>
      <td class="n">${r.compression > 0.5 ? `${esc(fmtLb(r.compression))} C` : r.tension > 0.5 ? `${esc(fmtLb(r.tension))} T` : '-'}</td></tr>`;
  }).join('');
  const sup = (study?.supports || []).map((s) => `<li>${esc(STUDY_KINDS[s.kind])} at ${esc(xyz(s.at))}</li>`).join('');
  const lds = (study?.loads || []).map((l) => `<li>${esc(loadWords(l, { member: (id) => byId.get(id) || null }))}</li>`).join('');
  const ends = (study?.ends || []).map((e) => `<li>${esc(byId.get(e.member)?.label || 'Member')}: ${e.end === 'both' ? 'both ends' : e.end === 'a' ? 'its start' : 'its end'}</li>`).join('');
  const issues = (run.issues || []).map((i) => `<div class="note">${esc(i.text)}</div>`).join('');
  const grades = [...new Set([...res.keys()].map((id) => gradeOf(byId.get(id) || { bodyId: id })).filter(Boolean))];
  const srcOf = (id) => MATERIALS.sources.find((s) => s.id === id);
  const gradeLines = grades.map((g) => {
    const src = (Array.isArray(g.src) ? g.src : [g.src]).map(srcOf).filter(Boolean);
    return `<div class="rule"><b>${esc(g.name)}</b>: Fy ${esc(g.Fy_ksi)} ksi, E ${esc(g.E_ksi)} ksi${g.verify ? ' <span class="vf">*</span>' : ''}${src.length ? `<div class="src">Sources: ${src.map((s) => `${esc(s.publisher || '')}${s.publisher ? ', ' : ''}<i>${esc(s.title)}</i>${s.url ? ` (${esc(s.url)})` : ''}`).join('; ')}</div>` : ''}</div>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docName)} – Frame Study</title><style>
  *{box-sizing:border-box} body{font:11px/1.4 "Segoe UI",Arial,sans-serif;color:#111;margin:0;padding:.4in}
  .hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:8px}
  .hd h1{font-size:18px;margin:0;letter-spacing:.06em} .hd .meta{text-align:right;color:#333}
  .least{font-size:13px;font-weight:600;margin:6px 0} .note{color:#444;margin:2px 0} .stale{color:#8a5a00;font-weight:600}
  table{border-collapse:collapse;width:100%;margin-top:8px} th,td{border:1px solid #777;padding:3px 6px;text-align:left;vertical-align:top}
  th{background:#e8e8e8;font-weight:600} td.n{text-align:right;white-space:nowrap}
  td.sev{white-space:nowrap;font-weight:600} tr.fail td.sev{color:#b00000} tr.close td.sev{color:#8a5a00} tr.ok td.sev{color:#1d6b33}
  .vf{color:#8a5a00;font-weight:700} h2{font-size:13px;margin:16px 0 6px;letter-spacing:.05em}
  .rule{margin:0 0 7px} .src{color:#444;font-size:10px;margin-top:2px;word-break:break-word} ul{margin:4px 0 0 18px;padding:0}
  </style></head><body>
  <div class="hd"><div><h1>FRAME STUDY</h1><div>${esc(docName)}${study ? ` · ${esc(study.name)}` : ''}</div></div><div class="meta">${esc(d.toLocaleDateString())}<br>${res.size} member${res.size === 1 ? '' : 's'} checked</div></div>
  ${stale ? '<div class="stale">The study or the frame changed after it was solved: these results are out of date.</div>' : ''}
  <div class="least">${esc(least.text)}</div>
  ${issues}
  <table><thead><tr><th>Member</th><th>Grade</th><th>Safety factor</th><th></th><th>Set by</th><th>Stress</th><th>Sag</th><th>Moves</th><th>Axial</th></tr></thead><tbody>${rows}</tbody></table>
  <h2>THE STUDY</h2>
  <div>Own weight: ${study?.selfWeight !== false ? 'on' : 'off'}</div>
  ${sup ? `<div>Supports</div><ul>${sup}</ul>` : ''}
  ${lds ? `<div>Loads</div><ul>${lds}</ul>` : ''}
  ${ends ? `<div>Pinned ends</div><ul>${ends}</ul>` : ''}
  <h2>GRADES</h2>${gradeLines}
  <h2>WHAT IT CHECKS</h2>
  <div class="note">${esc(CHECK_NOTE)} Safety factor: the yield strength over the stress (shear against Fy/√3), and a column's buckling strength (AISC 360 E3, its length between joints, K = 1) over its squeeze. AISC's allowable strength design asks ${ASD_OMEGA} of yielding, bending and compression.</div>
  ${grades.some((g) => g.verify) ? '<div class="note"><span class="vf">*</span> published sources disagree or rest on one source: confirm the grade\'s numbers.</div>' : ''}
  </body></html>`;
}
