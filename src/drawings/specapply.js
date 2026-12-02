// What the spec says, taken into the job (0.90.0, Read the spec; pure, Node-tested): each finding of specread.js goes to a
// row of the duct construction table (or every row, or the job's standards), the person picks what to accept, and Accept
// puts it into the takeoff job's standards (job.spec.duct, kept with the takeoff and in its design file) and every
// construction table on the drawings - one undo step. A new construction table is filled from the job's standards
// (shoptables.js withSpec); the Shop Drawing Check and TAKEOFF's checks read the gauge, flex and damper rules, and
// (0.91.0) TAKEOFF's Lay Out Hangers the hanger spacing when it is tighter than the shop's.
//
//   specRows(job, data) -> the construction rows the spec fills: the drawings' first construction table's, else the
//       takeoff's own (shoptables.js constructionRows)
//   targetsFor(f, rows) -> [{ key, label }] where a finding can go: 'row:<name>', 'sys:SA' (every supply row), 'all'
//       (every row), 'job' (the job's standards), '' (left out)
//   planSpec(read, { job, data, choices }) -> plan: { items, rows, std, note, changes }
//     choices: { [finding id]: { on, to } , note (the note under the table as the person typed it) }
//     items: [{ id, f, words, to, on, conflict, same, why }] the list's rows: where each goes (to) and whether it is
//       ticked (on: the person's, else on unless it is left out, in conflict with another or changes nothing)
//     rows: [{ system, was: { cells }, now: { cells }, from: { cell: finding id } }] the table after Accept
//     std: job.spec.duct after Accept; note: { text, from: [finding ids] } | null; changes: how many things Accept changes
//   applySpec(job, data, plan, { file, at }) -> { tables, cells }: the plan put into the job (a copy the caller keeps) and
//       the drawings' construction tables (data.drawings, in place)
//   ductStd(job) -> job.spec.duct or null; stdLines(std) -> [{ what, words, from }] the job's spec values, in words
//
// job.spec.duct: { file, at (the date read), rows: { [row name]: { pressure, seal, rect, round, oval, test } }, note,
//   gauge ('26': no duct lighter), gauges: { range, rows: [{ upTo, gauge }] }, flexFt, dampers: { runouts, branches },
//   hangers: { spacingFt, roundFt, page } (0.91.0), from: { [what]: { page, label, words } } } - what: 'row:<name>:<cell>',
//   'note', 'gauge', 'gauges', 'flex', 'dampers', 'hangers'
import { pressureWords, rowSystem, pressureValue } from './shoptables.js';
import { constructionRows } from './shoptables.js';
import { inRange, findingWords, rangeWords, ftIn, hangerWords, SPEC_SYSTEMS } from './specread.js';

export const CELLS = ['pressure', 'seal', 'rect', 'round', 'oval', 'test'];
const SYS_WORD = { SA: 'supply', RA: 'return', EA: 'exhaust', OA: 'outside air', TA: 'transfer' };
const SHAPE_CELLS = ['rect', 'round', 'oval'];
/** The findings that go to the job's standards, not to the table's rows. */
const JOB_KINDS = ['gauge', 'gauges', 'flex', 'damper', 'hangers'];

/** The job's spec values (Read Spec), or null. */
export const ductStd = (job) => (job?.spec?.duct && typeof job.spec.duct === 'object' ? job.spec.duct : null);

/** The construction rows the spec fills (see the header). */
export function specRows(job, data) {
  for (const d of data?.drawings || []) for (const s of d.sheets || []) for (const t of s.tables || []) {
    if (t.kind === 'construction' && Array.isArray(t.rows) && t.rows.length) return t.rows.map((r) => ({ ...r }));
  }
  return constructionRows(job);
}

const rowsInfo = (rows) => rows.map((r) => ({ r, s: rowSystem(r.system) }));

/** Where a finding can go (see the header). */
export function targetsFor(f, rows) {
  const out = [];
  if (JOB_KINDS.includes(f.kind)) {
    out.push({ key: 'job', label: "The job's standards" });
    out.push({ key: '', label: 'Leave out' });
    return out;
  }
  if (f.kind === 'test' || f.kind === 'scoped') out.push({ key: 'all', label: f.kind === 'test' ? 'The rows it tests' : 'Each row by its class' });
  else out.push({ key: 'all', label: 'Every row' });
  const sa = rowsInfo(rows).filter((x) => x.s.sys === 'SA');
  if (f.kind === 'system' && sa.length > 1) out.push({ key: 'sys:SA', label: 'Every supply row' });
  if (f.kind === 'system') for (const r of rows) out.push({ key: `row:${r.system}`, label: r.system });
  out.push({ key: '', label: 'Leave out' });
  return out;
}

/** Where a finding goes when the person has not said: { to, why } (why: what leaves it out). */
export function defaultTarget(f, rows) {
  if (['gauge', 'gauges'].includes(f.kind)) return f.other || (f.sys && f.kind === 'gauge') ? { to: '', why: `for ${f.other || SYS_WORD[f.sys] || 'one system'} only` } : { to: 'job', why: '' };
  if (f.kind === 'flex' || f.kind === 'damper' || f.kind === 'hangers') return { to: 'job', why: '' };
  if (f.kind === 'test' || f.kind === 'scoped') return { to: 'all', why: '' };
  if (f.other) return { to: '', why: `the table has no row for ${f.other}` };
  if (f.sys === 'ALL') return { to: 'all', why: '' };
  if (!f.sys) return { to: '', why: 'the spec does not say which system' };
  const info = rowsInfo(rows);
  const mine = info.filter((x) => x.s.sys === f.sys);
  if (!mine.length) return { to: '', why: `this takeoff has no ${SYS_WORD[f.sys]} row` };
  const plain = mine.find((x) => !x.s.side && !x.s.own);
  if (f.sys !== 'SA') return { to: `row:${(plain || mine[0]).r.system}`, why: '' };
  const up = mine.find((x) => x.s.side === 'up'), down = mine.find((x) => x.s.side === 'down');
  if (f.side === 'up') return up ? { to: `row:${up.r.system}`, why: '' } : { to: '', why: 'this takeoff has no VAV boxes (no SUPPLY UPSTREAM OF VAV BOXES row)' };
  if (f.side === 'down') return down ? { to: `row:${down.r.system}`, why: '' } : plain ? { to: `row:${plain.r.system}`, why: '' } : { to: '', why: 'no supply row downstream of the boxes' };
  if (f.side === 'cv') return plain ? { to: `row:${plain.r.system}`, why: '' } : { to: '', why: 'this takeoff has VAV boxes: the constant volume class is not its' };
  if (plain) return { to: `row:${plain.r.system}`, why: '' };
  return { to: up && down ? 'sys:SA' : `row:${mine[0].r.system}`, why: '' };
}

/** The rows a target reaches. */
function rowsOf(to, info) {
  if (to === 'all') return info;
  if (to?.startsWith('sys:')) return info.filter((x) => x.s.sys === to.slice(4));
  if (to?.startsWith('row:')) return info.filter((x) => x.r.system === to.slice(4));
  return [];
}

/** A pressure as the table writes it, with the sign the spec gave (0: either way, written ±). */
function pressureCell(p, rowSys) {
  if (!p) return '';
  const sign = p.sign === 0 ? 0 : p.sign == null ? (rowSys === 'RA' || rowSys === 'EA' || rowSys === 'OA' ? -1 : 1) : p.sign;
  return sign === 0 ? `±${pressureWords(p.v)}` : pressureWords(sign * p.v);
}

/** The test pressure a row is tested at, as the table writes it ('' when the spec names none). */
function testCell(t, rowPressure) {
  const p = t.pressure;
  if (!p) return '';
  if (p.how === 'value') return pressureWords(p.v);
  if (p.how === 'design') return 'MAX. DESIGN';
  const v = Math.abs(pressureValue(rowPressure));
  if (!Number.isFinite(v)) return '';
  return pressureWords(Math.round(v * (p.times || 1) * 100) / 100);
}

/** Whether a test's scope takes a row (its system, its side of the boxes, its pressure class). */
const tests = (sc, x, pressure) => (sc.sys == null || sc.sys === x.s.sys) && (sc.side == null || x.s.side == null || sc.side === x.s.side) && inRange(sc.range, pressureValue(pressure));

/** The note under the table from the leakage tests accepted, in the sheet's capitals. */
export function testNote(list) {
  const parts = [];
  for (const t of list) {
    const sec = /^(.+?)\s+-\s+\d+$/.exec(t.label || '')?.[1] || (t.section || '').split(' ').slice(0, 3).join(' ');
    const sc = t.scopes.map((s) => `${s.percent != null ? `${s.percent}% OF ` : ''}${s.sys ? SYS_WORD[s.sys].toUpperCase() : 'DUCT'}${s.side === 'up' ? ' UPSTREAM OF THE VAV BOXES' : s.side === 'down' ? ' DOWNSTREAM OF THE VAV BOXES' : ''}${s.range ? ` ${rangeWords(s.range).toUpperCase()}` : ''}`);
    const at = !t.pressure ? '' : t.pressure.how === 'class' ? (t.pressure.times ? `, AT ${t.pressure.times} TIMES ITS PRESSURE CLASS` : ', AT ITS PRESSURE CLASS') : t.pressure.how === 'design' ? ', AT THE SYSTEM\'S MAXIMUM DESIGN PRESSURE' : `, AT ${pressureWords(t.pressure.v)}`;
    const lead = `LEAKAGE TEST${sec ? ` PER SPECIFICATION SECTION ${sec}` : ''}`;
    const notes = t.notes.map((n) => n.replace(/\s+/g, ' ').trim().toUpperCase().replace(/\.$/, ''));
    const said = `${lead}${sc.length ? `: ${sc.join('; ')}` : ''}${at}`;
    parts.push(`${said}${said.endsWith('.') ? '' : '.'}${notes.length ? ` ${notes.join('. ')}.` : ''}`);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 600);
}

/** The plan: where each finding goes, the table after Accept and the job's standards (see the header). */
export function planSpec(read, { job, data, choices = {} } = {}) {
  const rows = specRows(job, data);
  const info = rowsInfo(rows);
  const old = ductStd(job) || {};
  const findings = read?.findings || [];
  const items = findings.map((f) => {
    const d = defaultTarget(f, rows);
    const c = choices[f.id] || {};
    const to = c.to !== undefined ? c.to : d.to;
    return { id: f.id, f, words: findingWords(f), to, why: c.to !== undefined && c.to ? '' : d.why, own: c.on, on: false, conflict: false, same: false };
  });
  // a cell two findings give different values for: both wait for the person's pick
  const claims = new Map(); // `${row}|${cell}` -> [{ item, value }]
  const claim = (it, x, cell, value) => {
    const k = `${x.r.system}|${cell}`;
    if (!claims.has(k)) claims.set(k, []);
    claims.get(k).push({ it, value });
  };
  for (const it of items) {
    const f = it.f;
    if (f.kind !== 'system' || !it.to || it.to === 'job') continue;
    for (const x of rowsOf(it.to, info)) {
      const v = f.values || {};
      if (v.pressure) claim(it, x, 'pressure', pressureCell(v.pressure, x.s.sys));
      for (const k of ['seal', ...SHAPE_CELLS]) if (v[k]) claim(it, x, k, v[k]);
    }
  }
  const spec = (it) => (it.to?.startsWith('row:') ? 3 : it.to?.startsWith('sys:') ? 2 : 1);
  for (const list of claims.values()) {
    // (only findings of the same reach compete: a row's own value is meant over "every row")
    const top = Math.max(...list.map((c) => spec(c.it)));
    const same = list.filter((c) => spec(c.it) === top);
    if (new Set(same.map((c) => c.value)).size > 1) for (const c of same) c.it.conflict = true;
  }
  // the test findings and the job's standards compete too: two flex lengths, two lightest gauges
  const byKind = (k) => items.filter((it) => it.f.kind === k && it.to === 'job');
  const differ = (list, key) => new Set(list.map((it) => key(it.f))).size > 1;
  for (const [k, key] of [['flex', (f) => f.ft], ['gauge', (f) => f.gauge], ['gauges', (f) => JSON.stringify(f.rows)], ['hangers', (f) => `${f.ft ?? ''}|${f.roundFt ?? ''}`]]) {
    const list = byKind(k);
    if (differ(list, key)) for (const it of list) it.conflict = true;
  }

  // the table after: each row's cells, the most particular finding winning (a row's own, then every supply row, then
  // every row and the classes by pressure range), and the job's standards
  const now = rows.map((r) => ({ system: r.system, was: Object.fromEntries(CELLS.map((k) => [k, String(r[k] ?? '')])), now: Object.fromEntries(CELLS.map((k) => [k, String(r[k] ?? '')])), from: {} }));
  const std = {
    ...(old.rows ? { rows: JSON.parse(JSON.stringify(old.rows)) } : {}), ...(old.note ? { note: old.note } : {}), ...(old.gauge ? { gauge: old.gauge } : {}),
    ...(old.gauges ? { gauges: JSON.parse(JSON.stringify(old.gauges)) } : {}), ...(old.flexFt ? { flexFt: old.flexFt } : {}), ...(old.dampers ? { dampers: { ...old.dampers } } : {}),
    ...(old.hangers ? { hangers: { ...old.hangers } } : {}),
    from: { ...(old.from || {}) },
  };
  const fromOf = (f) => ({ page: f.page, label: f.label || '', words: String(f.text || '').slice(0, 240) });
  // whether a finding is ticked: the person's word, else it goes somewhere, competes with nothing and changes something
  const decide = (it, changes) => {
    it.same = !!it.to && !changes;
    it.on = it.own !== undefined ? !!it.own && !!it.to : !!it.to && !it.conflict && changes;
    return it.on;
  };
  // what a finding sets, on the table being worked out (apply false: whether it would change anything)
  const setCells = (it, cellsOf, apply) => {
    const f = it.f;
    let changes = false;
    const put = (idx, cell, value) => {
      if (!value || !cellsOf.includes(cell)) return;
      const row = now[idx];
      const kept = old.rows?.[row.system]?.[cell];
      if (row.now[cell] !== value || kept !== value) changes = true;
      if (apply) { row.now[cell] = value; row.from[cell] = f.id; }
    };
    if (f.kind === 'system') {
      const v = f.values || {};
      for (const x of rowsOf(it.to, info)) {
        const idx = info.indexOf(x);
        if (v.pressure) put(idx, 'pressure', pressureCell(v.pressure, x.s.sys));
        for (const k of ['seal', ...SHAPE_CELLS]) if (v[k]) put(idx, k, v[k]);
      }
    } else if (f.kind === 'scoped') {
      info.forEach((x, idx) => {
        if (f.sys && x.s.sys !== f.sys) return;
        const pv = pressureValue(now[idx].now.pressure);
        for (const cell of f.what === 'seal' ? ['seal'] : SHAPE_CELLS) {
          const fits = (r) => f.what === 'seal' || !r.shapes?.length || r.shapes.includes(cell);
          const hit = f.rules.find((r) => fits(r) && !r.rest && (!r.range || inRange(r.range, pv))) || f.rules.find((r) => fits(r) && r.rest) || null;
          if (hit) put(idx, cell, String(hit.value));
        }
      });
    } else if (f.kind === 'test') {
      info.forEach((x, idx) => {
        if (f.scopes.some((sc) => tests(sc, x, now[idx].now.pressure))) put(idx, 'test', testCell(f, now[idx].now.pressure));
      });
    }
    return changes;
  };
  const least = (list) => [...list].sort((a, b) => spec(a) - spec(b));
  const systems = least(items.filter((it) => it.f.kind === 'system'));
  // 1. the systems' pressures (the classes by range and the tests read them); each system finding decided here once,
  //    on everything it sets
  for (const it of systems) {
    if (!it.to || it.to === 'job') { decide(it, false); continue; }
    if (decide(it, setCells(it, CELLS, false))) setCells(it, ['pressure'], true);
  }
  // 2. the classes by pressure range, then 3. each system's own seal and leakage classes over them
  for (const it of items.filter((x) => x.f.kind === 'scoped')) {
    if (!it.to) { decide(it, false); continue; }
    if (decide(it, setCells(it, CELLS, false))) setCells(it, CELLS, true);
  }
  for (const it of systems) if (it.on) setCells(it, ['seal', ...SHAPE_CELLS], true);
  // 4. the leakage tests (at the rows' pressures)
  for (const it of items.filter((x) => x.f.kind === 'test')) {
    if (!it.to) { decide(it, false); continue; }
    if (decide(it, setCells(it, ['test'], false))) setCells(it, ['test'], true);
  }
  // 5. the job's standards
  for (const it of items.filter((x) => JOB_KINDS.includes(x.f.kind))) {
    const f = it.f;
    if (it.to !== 'job') { decide(it, false); continue; }
    let ch = false;
    if (f.kind === 'flex') ch = old.flexFt !== f.ft;
    if (f.kind === 'gauge') ch = old.gauge !== f.gauge;
    if (f.kind === 'gauges') ch = JSON.stringify(old.gauges?.rows) !== JSON.stringify(f.rows) || JSON.stringify(old.gauges?.range || null) !== JSON.stringify(f.range || null);
    if (f.kind === 'damper') ch = !(old.dampers?.runouts === !!f.runouts && old.dampers?.branches === !!f.branches);
    if (f.kind === 'hangers') ch = (old.hangers?.spacingFt ?? null) !== (f.ft ?? null) || (old.hangers?.roundFt ?? null) !== (f.roundFt ?? null);
    if (!decide(it, ch)) continue;
    if (f.kind === 'flex') { std.flexFt = f.ft; std.from.flex = fromOf(f); }
    if (f.kind === 'gauge') { std.gauge = f.gauge; std.from.gauge = fromOf(f); }
    if (f.kind === 'gauges') { std.gauges = { range: f.range || null, rows: f.rows.map((r) => ({ upTo: Number.isFinite(r.upTo) ? r.upTo : null, gauge: r.gauge })) }; std.from.gauges = fromOf(f); }
    if (f.kind === 'damper') { std.dampers = { runouts: !!f.runouts, branches: !!f.branches }; std.from.dampers = fromOf(f); }
    if (f.kind === 'hangers') { std.hangers = { ...(f.ft ? { spacingFt: f.ft } : {}), ...(f.roundFt ? { roundFt: f.roundFt } : {}), page: f.page }; std.from.hangers = fromOf(f); }
  }
  // the rows the accepted findings set, kept by the row's name; where each came from
  const byId = new Map(items.map((it) => [it.id, it]));
  for (const row of now) {
    for (const cell of CELLS) {
      const id = row.from[cell];
      if (!id || !byId.get(id)?.on) continue;
      std.rows ||= {};
      std.rows[row.system] = { ...(std.rows[row.system] || {}), [cell]: row.now[cell] };
      std.from[`row:${row.system}:${cell}`] = fromOf(byId.get(id).f);
    }
  }
  // the note under the table: the accepted tests in words (the person's own words when typed)
  const tested = items.filter((it) => it.on && it.f.kind === 'test');
  let note = null;
  if (typeof choices.note === 'string') note = { text: choices.note.trim(), from: tested.map((it) => it.id) };
  else if (tested.length) note = { text: testNote(tested.map((it) => it.f)), from: tested.map((it) => it.id) };
  if (note && note.text) { std.note = note.text; if (tested[0]) std.from.note = fromOf(tested[0].f); }
  const changes = now.reduce((k, r) => k + CELLS.filter((c) => r.from[c] && byId.get(r.from[c])?.on && r.now[c] !== r.was[c]).length, 0)
    + items.filter((it) => it.on && it.to === 'job').length + (note && note.text && note.text !== (old.note || '') ? 1 : 0);
  // (a cell set by a finding not ticked shows what it was)
  for (const row of now) for (const cell of CELLS) { const id = row.from[cell]; if (id && !byId.get(id)?.on) { row.now[cell] = row.was[cell]; delete row.from[cell]; } }
  return { items, rows: now, std, note, changes };
}

/** Accept: the plan into the job (job.spec.duct) and every construction table of the drawings (see the header). */
export function applySpec(job, data, plan, { file = '', at = '' } = {}) {
  const std = { ...plan.std, ...(file ? { file } : {}), ...(at ? { at } : {}) };
  if (!std.rows || !Object.keys(std.rows).length) delete std.rows;
  if (!Object.keys(std.from || {}).length) delete std.from;
  job.spec = { ...(job.spec || {}), duct: std };
  let tables = 0, cells = 0;
  const planned = plan.rows.map((r) => ({ r, s: rowSystem(r.system) }));
  for (const d of data?.drawings || []) {
    for (const s of d.sheets || []) {
      for (const t of s.tables || []) {
        if (t.kind !== 'construction' || !Array.isArray(t.rows)) continue;
        let n = 0;
        for (const row of t.rows) {
          const rs = rowSystem(row.system);
          const p = planned.find((x) => x.r.system === row.system) || planned.find((x) => x.s.sys && x.s.sys === rs.sys && x.s.side === rs.side && x.s.own === rs.own);
          if (!p) continue;
          for (const cell of CELLS) {
            if (!p.r.from[cell]) continue;
            if (row[cell] !== p.r.now[cell]) { row[cell] = p.r.now[cell]; n++; }
          }
        }
        if (plan.note?.text && t.note !== plan.note.text) { t.note = plan.note.text; n++; }
        if (n) { tables++; cells += n; }
      }
    }
  }
  return { tables, cells };
}

/** The job's spec values in words, for the list of what the job holds: [{ what, words, from }]. */
export function stdLines(std) {
  if (!std) return [];
  const out = [];
  const f = std.from || {};
  for (const [name, v] of Object.entries(std.rows || {})) {
    const parts = [];
    if (v.pressure) parts.push(v.pressure);
    if (v.seal) parts.push(`seal ${v.seal}`);
    const lk = SHAPE_CELLS.filter((k) => v[k]);
    if (lk.length) parts.push(`leakage ${lk.map((k) => `${k === 'rect' ? 'rect.' : k === 'oval' ? 'flat oval' : 'round'} ${v[k]}`).join(', ')}`);
    if (v.test) parts.push(`test ${v.test}`);
    const src = Object.keys(f).find((k) => k.startsWith(`row:${name}:`));
    out.push({ what: name, words: parts.join(' · '), from: src ? f[src] : null });
  }
  if (std.note) out.push({ what: 'NOTE UNDER THE TABLE', words: std.note, from: f.note || null });
  if (std.gauge) out.push({ what: 'LIGHTEST GAUGE', words: `No duct lighter than ${std.gauge} ga`, from: f.gauge || null });
  if (std.gauges?.rows?.length) out.push({ what: 'GAUGE BY WIDTH', words: `${std.gauges.rows.map((r) => (Number.isFinite(r.upTo) ? `${r.gauge} ga to ${r.upTo}"` : `${r.gauge} ga over`)).join(', ')}${std.gauges.range ? ` (${rangeWords(std.gauges.range)})` : ''}`, from: f.gauges || null });
  if (std.flexFt) out.push({ what: 'LONGEST FLEX', words: ftIn(std.flexFt), from: f.flex || null });
  if (std.dampers) out.push({ what: 'VOLUME DAMPERS', words: std.dampers.branches ? 'At every branch take-off and in every runout' : 'In every runout', from: f.dampers || null });
  if (std.hangers) out.push({ what: 'HANGER SPACING', words: hangerWords(std.hangers.spacingFt, std.hangers.roundFt), from: f.hangers || null });
  return out;
}

/** The systems the spec reader knows (for the AI's answers). */
export const SYSTEMS = SPEC_SYSTEMS;
