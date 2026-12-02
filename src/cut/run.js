// CUT workspace (0.116.0): a nest made for the design's parts (one nest per material and thickness), pure apart from
// the time it takes (nestAsync gives the page a moment between tries).
//
//   nestPlan(data, prefs, geomOf, { keys, settings }) -> { jobs: [{ key, group, input, refused, missing }], none }
//   nestRecords(plan, { onProgress, stop, quick }) -> [nest record for doc.js putNest]
import { nestAsync, MIN_PART_GAP } from './nest.js';
import { groupsOf, settingsOf, stockFor, machineOf, stockWords } from './doc.js';

/**
 * What each nest is made from: the parts of each material and thickness (those whose outline could be worked out),
 * the stock it may use, the nest settings. geomOf(id) -> { geom, sig, error } | undefined.
 */
export function nestPlan(data, prefs, geomOf, { keys = null, settings = null } = {}) {
  const st = { ...settingsOf(data), ...(settings || {}) };
  const machine = machineOf(prefs, st.machine);
  const jobs = [];
  for (const g of groupsOf(data).values()) {
    if (keys && !keys.includes(g.key)) continue;
    const parts = [], missing = [];
    for (const p of g.parts) {
      const r = geomOf(p.id);
      if (!r?.geom) { missing.push({ id: p.id, name: p.name, why: r?.error || 'its outline is still being worked out' }); continue; }
      parts.push({ id: p.id, name: p.name, geom: r.geom, qty: p.qty, grain: p.grain, priority: p.priority });
    }
    const { stock, refused } = stockFor(prefs, { material: g.material, T: g.T, sizes: st.sizes, remnantsFirst: st.remnantsFirst, bed: machine.bed });
    jobs.push({
      key: g.key, group: g, refused, missing, machine,
      words: stockWords(g.material, g.T, g.gauge),
      input: { parts, stock, gap: Math.max(MIN_PART_GAP, Number(st.gap) || 0), margin: st.margin, step: st.step, inHoles: st.inHoles, timeLimit: Math.max(0.2, st.timeLimit) * 1000, tries: st.tries, sepOffset: machine.sepOffset ?? 0.125 },
      settings: st,
    });
  }
  return { jobs, none: !jobs.length, sigOf: (id) => geomOf(id)?.sig ?? null };
}

/** Make the nests of a plan: a record a job (no stock or no parts: a record that says so). */
export async function nestRecords(plan, { onProgress = null, stop = null, quick = false } = {}) {
  const out = [];
  let k = 0;
  for (const job of plan.jobs) {
    k++;
    const input = quick ? { ...job.input, timeLimit: Math.min(job.input.timeLimit, 600), tries: Math.min(job.input.tries, 3) } : job.input;
    let res;
    if (!input.parts.length || !input.stock.length) res = { sheets: [], left: input.parts.map((p) => ({ id: p.id, count: p.qty })), util: 0, partArea: 0, usedArea: 0, tries: 0, ms: 0 };
    else res = await nestAsync(input, { onProgress: (p) => onProgress?.({ ...p, job: k, jobs: plan.jobs.length, words: job.words }), stop });
    const sigs = {};
    for (const p of job.group.parts) {
      const q = input.parts.find((x) => x.id === p.id);
      sigs[p.id] = { sig: q ? plan.sigOf?.(p.id) ?? null : null, qty: p.qty, grain: p.grain, priority: p.priority };
    }
    out.push({
      key: job.key, material: job.group.material, T: job.group.T, gauge: job.group.gauge || null, machine: job.machine.id,
      settings: { gap: input.gap, margin: input.margin, step: input.step, inHoles: input.inHoles, remnantsFirst: job.settings.remnantsFirst, sizes: job.settings.sizes },
      sigs, made: new Date().toISOString(),
      sheets: res.sheets.map((s) => ({ ...s, stock: { id: s.stock.id, name: s.stock.name, kind: s.stock.kind, w: s.stock.w, h: s.stock.h, outline: s.stock.outline || null, remnant: s.stock.remnant || null } })),
      left: res.left, util: res.util, tries: res.tries, ms: res.ms,
      notes: [
        ...job.missing.map((m) => `${m.name} was left out: ${m.why}`),
        ...(!input.stock.length ? [`No stock for ${job.words}${job.refused.length ? ` (${job.refused.join('; ')})` : ''}: add it in Stock Library`] : []),
      ],
    });
  }
  return out;
}
