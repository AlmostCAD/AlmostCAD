// Fab check report (printable HTML, Letter portrait): the findings part by part, the rules behind them with their
// sources, and — in a fab package — what the package holds. Pure; styled like the bill of materials print.
import { FAB_RULES, processLabel, machineLabel } from './rules.js';
import { formatLength } from '../core/units.js';

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SEV = { error: 'Error', warn: 'Warning', info: 'Note' };

/** Findings grouped by the part they are on (the first body), worst part first. */
export function groupByPart(issues, nameOf) {
  const order = { error: 0, warn: 1, info: 2 };
  const groups = new Map();
  for (const i of issues) {
    const id = i.bodies[0] || '';
    if (!groups.has(id)) groups.set(id, { id, name: nameOf(id), issues: [] });
    groups.get(id).issues.push(i);
  }
  const worst = (g) => Math.min(...g.issues.map((i) => order[i.sev]));
  return [...groups.values()]
    .map((g) => ({ ...g, issues: [...g.issues].sort((a, b) => order[a.sev] - order[b.sev]) }))
    .sort((a, b) => worst(a) - worst(b) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** A machine size the way the shop says it: feet and inches from a foot up (10'-0"), fractions under (1/4"). */
export function machineSize(v) {
  if (v >= 12 - 1e-9) return formatLength(v, { format: 'architectural', denom: 16 });
  return Math.abs(v * 64 - Math.round(v * 64)) < 0.05 ? formatLength(v, { format: 'fractional', denom: 64 }) : `${+v.toFixed(4)}"`;
}

/** What the shop's machines say (or that they are not entered yet). */
export function machinesText(summary, machines) {
  const m = machineSize;
  const parts = [];
  const cutters = machines?.cutters || [];
  if (cutters.length) {
    for (const c of cutters) parts.push(`${machineLabel(c.process).toLowerCase()}${c.x ? ` ${m(c.y)} × ${m(c.x)}` : ''}${c.on ? '' : ' (not in use)'}`);
  } else parts.push(`${processLabel(summary.process)} cutting`);
  if (machines?.brake) {
    const b = machines.brake;
    parts.push(`press brake${b.length ? ` ${m(b.length)}` : ''}${b.tons ? ` ${b.tons} tons` : ''}${b.dies.length ? `, dies ${b.dies.map(m).join(' ')}` : ''}`);
  }
  if (machines?.shear) parts.push(`shear${machines.shear.length ? ` ${m(machines.shear.length)}` : ''}${machines.shear.mild ? `, ${m(machines.shear.mild)} mild steel` : ''}`);
  const missing = [];
  if (!cutters.some((c) => c.on && c.x)) missing.push('cutting table');
  if (!machines?.brake) missing.push('press brake');
  if (!machines?.shear) missing.push('shear');
  return { line: parts.join(' · '), missing };
}

export function fabReportHTML(result, { docName = 'Untitled', date = new Date(), nameOf = (id) => id, machines = null, contents = null } = {}) {
  const { issues, summary } = result;
  const d = date instanceof Date ? date : new Date(date);
  const groups = groupByPart(issues, nameOf);
  const rows = groups.map((g) => `<tr class="grp"><td colspan="3">${esc(g.name)}</td></tr>${g.issues.map((i) => `<tr class="${i.sev}">
    <td class="sev">${SEV[i.sev]}</td><td>${esc(i.title)}${i.verify ? ' <span class="vf">*</span>' : ''}</td><td>${esc(i.text)}</td></tr>`).join('')}`).join('');
  const fired = [...new Set(issues.map((i) => i.rule))].filter((r) => FAB_RULES.rules[r]);
  const srcOf = (id) => FAB_RULES.sources.find((s) => s.id === id);
  const rules = fired.map((r) => {
    const R = FAB_RULES.rules[r];
    const src = R.src.map(srcOf).filter(Boolean);
    return `<div class="rule"><b>${esc(R.title)}</b>${R.verify ? ' <span class="vf">*</span>' : ''} — ${esc(R.explain)}
      ${src.length ? `<div class="src">Sources: ${src.map((s) => `${esc(s.publisher || '')}${s.publisher ? ', ' : ''}<i>${esc(s.title)}</i> (${esc(s.url)})`).join('; ')}</div>` : ''}</div>`;
  }).join('');
  const m = machinesText(summary, machines);
  const counts = `${summary.errors} error${summary.errors === 1 ? '' : 's'} · ${summary.warnings} warning${summary.warnings === 1 ? '' : 's'} · ${summary.parts} part${summary.parts === 1 ? '' : 's'} checked`;
  const notes = [];
  if (summary.dieEstimated) notes.push(`Press brake dies are estimated at 8 x T (10 x T over 1/2") until the shop's V dies are entered in Preferences > Shop Machines.`);
  if (m.missing.length) notes.push(`Not checked until entered in Preferences > Shop Machines: ${m.missing.join(', ')}.`);
  if (!summary.interference) notes.push('Interference between parts was not checked.');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docName)} – Fab Check</title><style>
  *{box-sizing:border-box} body{font:11px/1.4 "Segoe UI",Arial,sans-serif;color:#111;margin:0;padding:.4in}
  .hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:8px}
  .hd h1{font-size:18px;margin:0;letter-spacing:.06em} .hd .meta{text-align:right;color:#333}
  .mach{margin:0 0 8px;color:#222} .note{color:#444;margin:2px 0}
  table{border-collapse:collapse;width:100%;margin-top:8px} th,td{border:1px solid #777;padding:3px 6px;text-align:left;vertical-align:top}
  th{background:#e8e8e8;font-weight:600} tr.grp td{font-weight:700;background:#f0f0f0;letter-spacing:.03em}
  td.sev{white-space:nowrap;font-weight:600} tr.error td.sev{color:#b00000} tr.warn td.sev{color:#8a5a00} tr.info td.sev{color:#333}
  .vf{color:#8a5a00;font-weight:700} h2{font-size:13px;margin:16px 0 6px;letter-spacing:.05em}
  .rule{margin:0 0 7px} .src{color:#444;font-size:10px;margin-top:2px;word-break:break-word}
  .ok{margin-top:10px;font-size:13px;font-weight:600} ul{margin:4px 0 0 18px;padding:0}
  </style></head><body>
  <div class="hd"><div><h1>FAB CHECK</h1><div>${esc(docName)}</div></div><div class="meta">${esc(d.toLocaleDateString())}<br>${esc(counts)}</div></div>
  <div class="mach">Shop: ${esc(m.line)}</div>
  ${notes.map((n) => `<div class="note">${esc(n)}</div>`).join('')}
  ${issues.length ? `<table><thead><tr><th>Severity</th><th>Check</th><th>What to fix</th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="ok">No problems found.</div>'}
  ${fired.length ? `<h2>WHY</h2>${rules}<div class="note"><span class="vf">*</span> published sources disagree or rest on one source: confirm with your own tooling.</div>` : ''}
  ${contents?.length ? `<h2>PACKAGE</h2><ul>${contents.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
  </body></html>`;
}
