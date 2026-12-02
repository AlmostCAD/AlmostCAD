// The AI control's `cut` tool (0.116.0): the CUT workspace by words. Parts are added from the design's references (a
// sheet metal body, a plate's face, a sketch profile) or a DXF file on this PC; nests are made per material and
// thickness; parts are moved, turned and swapped by hand with the same clearance checks as a drag; programs, nest DXFs,
// the sheet report and the part labels are written to paths. Every change to the design's cutting data is one undo
// step; the stock and the machines are the shop's settings.
import { resolveItems } from '../automation/refs.js';
import { AutomationError, checkPath } from '../automation/paths.js';
import { host } from '../io/host.js';
import { partsOf, nestsOf, materialOf, thicknessesOf, MATERIALS, stockPrefs, stockWords, SIZES, sizeOf, machineOf, MACHINE_IDS, settingsOf, editPart, removeParts, SOURCE_WORDS, snapThickness } from './doc.js';
import { addParts, runNest, writePrograms, exportDxfs, reportFor, labelsFor, printJob, keepRemnants, toolpathCheck, bendSequence, programText, leftOutWords } from './actions.js';
import { dxfParts } from './sources.js';
import { partArea, partBox, placePart } from './geom.js';
import { CUT, lowerFirst } from './workspace.js';
import { MIN_PART_GAP } from './nest.js';

const fail = (m) => { throw new AutomationError(m); };
const r3 = (v) => Math.round(v * 1000) / 1000;
export const CUT_ACTIONS = ['state', 'open', 'close', 'show', 'add_parts', 'edit_part', 'remove_parts', 'nest', 'move_part', 'rotate_part', 'swap_parts', 'program', 'write_programs', 'export_dxf', 'report', 'labels', 'stock', 'set_stock', 'keep_remnants', 'machines', 'set_machine', 'toolpath', 'bend'];

/** (0.118.0) A body's name as the browser shows it (the engine's list carries none: Add Parts named every part "Part"). */
const bodyNameOf = (app, id) => app.doc.data.bodies?.[id]?.name || app.vp?.bodies?.get(id)?.name || null;

/** A part by its name or id. */
function partByRef(app, ref) {
  const k = String(ref ?? '').trim().toLowerCase();
  const p = partsOf(app.doc.data).find((x) => x.id === ref || x.name.toLowerCase() === k);
  if (!p) fail(`part: no part named "${ref}" (state lists them)`);
  return p;
}
/** A nest by its material words, its key or its id; the only nest when there is one and none is named. */
function nestByRef(app, ref) {
  const all = nestsOf(app.doc.data);
  if (!all.length) fail('Nothing is nested yet: action "nest" first');
  if (ref === undefined || ref === null || ref === '') { if (all.length === 1) return all[0]; fail(`nest: name one of ${all.map((n) => `"${stockWords(n.material, n.T, n.gauge)}"`).join(', ')}`); }
  const k = String(ref).trim().toLowerCase();
  const n = all.find((x) => x.id === ref || x.key === ref || stockWords(x.material, x.T, x.gauge).toLowerCase() === k);
  if (!n) fail(`nest: no nest "${ref}" (state lists them)`);
  return n;
}
/** A thickness from words: a gauge ("24 ga", 24), inches (0.0598, "3/16 in"), or "auto" (the design's). */
function thicknessOf(api, material, v) {
  if (v === undefined || v === null || v === 'auto' || v === '') return 'auto';
  const list = thicknessesOf(material);
  const s = String(v).trim().toLowerCase();
  const ga = /^(\d+)\s*(ga|gauge)?$/.exec(s);
  if (ga && (s.includes('ga') || Number(ga[1]) >= 8)) {
    const t = list.find((x) => x.gauge === ga[1]);
    if (!t) {
      // (0.118.0) a material with no gauges (carbon steel plate): said so, with its thicknesses, not an empty "()"
      const gauges = list.filter((x) => x.gauge).map((x) => x.gauge);
      fail(gauges.length ? `thickness: ${ga[1]} ga is not a gauge of ${materialOf(material).name} (${gauges.join(', ')})`
        : `thickness: ${materialOf(material).name} is not given in gauges here: give its thickness in inches (${list.map((x) => `${x.T}`).slice(0, 12).join(', ')}${list.length > 12 ? ', ...' : ''}) or "auto"`);
    }
    return t.T;
  }
  let T;
  try { T = typeof v === 'number' ? v : api.app.doc.evalExpr(String(v), 'length'); } catch { fail(`thickness: "${v}" is not a gauge or a thickness`); }
  if (!(T > 0 && T < 2)) fail(`thickness: "${v}" is not a gauge or a thickness`);
  return T;
}

/** Where a placed part's box starts on its sheet (x, y: its lower left corner, inches), as move_part takes it. */
function cornerOf(w, q) {
  const g = w.geomOf(q.id);
  if (!g) return { x: r3(q.x), y: r3(q.y) };
  const b = partBox(placePart(g, q));
  return { x: r3(b.x0), y: r3(b.y0) };
}

/** What the tool says the workspace holds. */
function stateOf(app) {
  const w = app.cutWs;
  const parts = partsOf(app.doc.data).map((p) => {
    const g = w.geom.get(p.id);
    return {
      name: p.name, source: SOURCE_WORDS[p.src?.kind] || p.src?.kind, quantity: p.qty, material: materialOf(p.material)?.name, thickness: p.T, gauge: p.gauge, rotation: p.grain, priority: p.priority,
      ...(p.Tauto ? { thickness_from: 'design' } : {}),
      ...(g?.geom ? { size_in: (() => { const b = partBox(g.geom); return [r3(b.x1 - b.x0), r3(b.y1 - b.y0)]; })() } : {}),
      ...(g?.error ? { problem: g.error } : {}),
      ...(g?.geom ? { area_sq_in: r3(partArea(g.geom)) } : {}),
    };
  });
  const nests = nestsOf(app.doc.data).map((n) => {
    const stale = w.staleOf(n) || null;
    // (0.118.0) an out-of-date nest's places were for the parts as they were: the changed outlines put there gave
    // corners off the sheet (negative x). No corner then, and the answer says to nest again
    return {
      nest: stockWords(n.material, n.T, n.gauge), machine: machineOf(app.prefs, n.machine).label, utilization: r3(n.util),
      out_of_date: stale,
      sheets: n.sheets.map((s, k) => ({ sheet: k + 1, stock: s.stock.kind === 'coil' ? `coil ${s.stock.h}" wide, ${r3(s.length)}" long` : s.stock.name, kind: s.stock.kind, utilization: r3(s.util),
        parts: s.placed.map((q, i) => ({ index: i, part: w.nameOf(q.id), ...(stale ? {} : cornerOf(w, q)), rotation: r3(q.a) })) })),
      ...(stale ? { positions: 'Left out while the nest is out of date (the parts changed since it was made): nest again (action "nest") for where each part goes' } : {}),
      left_over: n.left.map((l) => ({ part: w.nameOf(l.id), count: l.count })),
      settings: n.settings, notes: n.notes || [],
    };
  });
  const st = settingsOf(app.doc.data);
  return { workspace: app.workspace, shown: app.workspace === CUT ? w.show : null, parts, nests, settings: { part_gap: st.gap, edge_margin: st.margin, rotation_step: st.step, parts_in_holes: st.inHoles, remnants_first: st.remnantsFirst, time_limit_s: st.timeLimit, tries: st.tries, machine: st.machine, sheets: st.sizes || 'all' } };
}

export async function cutTool(api, o = {}) {
  const app = api.app;
  const w = app.cutWs;
  if (!w) fail('The CUT workspace is not loaded');
  const action = o.action ?? 'state';
  if (!CUT_ACTIONS.includes(action)) fail(`action: one of ${CUT_ACTIONS.join(', ')}`);
  if (action === 'state') { await api.settle(); await w.refreshGeometry(); return stateOf(app); }
  await api.prepare({ design: false });
  if (action === 'close') { await app.setWorkspace('design'); return { workspace: 'design' }; }
  if (app.workspace !== CUT) await app.setWorkspace(CUT);
  await w.refreshGeometry();
  if (action === 'open') return stateOf(app);
  if (action === 'show') {
    if (!['nest', 'design'].includes(o.view)) fail('view: "nest" or "design"');
    await w.setShow(o.view);
    return { shown: w.show };
  }

  if (action === 'add_parts') {
    const items = [];
    const list = Array.isArray(o.parts) ? o.parts : fail('parts: a list of { from (a body, a face or a sketch profile reference) | dxf (a .dxf path), name?, quantity?, material?, thickness?, rotation?, priority? }');
    for (const [k, p] of list.entries()) {
      const what = `parts[${k}]`;
      const material = materialOf(p.material ?? 'galv')?.id || fail(`${what}.material: one of ${MATERIALS.map((m) => m.name).join(', ')}`);
      const common = { qty: p.quantity ?? 1, material, T: thicknessOf(api, material, p.thickness), grain: p.rotation ?? 'free', priority: p.priority ?? 5 };
      if (!['free', '0-180', 'none'].includes(common.grain)) fail(`${what}.rotation: free, 0-180 or none`);
      if (p.dxf) {
        const path = checkPath(p.dxf, ['.dxf']);
        let f;
        try { f = await host.openPath(path); } catch (e) { fail(`${what}.dxf: ${e.message || e}`); }
        const parsed = dxfParts(f.text);
        if (!parsed.parts.length) fail(`${what}.dxf: ${f.name} has no closed outline on a cut layer`);
        const asset = app.doc.putAsset(f.text);
        const base = (p.name || f.name.replace(/\.dxf$/i, '')).trim();
        parsed.parts.forEach((_, i) => items.push({ ...common, src: { kind: 'dxf', asset, file: f.name, index: i }, name: parsed.parts.length > 1 ? `${base} ${i + 1}` : base }));
        continue;
      }
      if (p.from === undefined) fail(`${what}: give "from" (a body, a face or a sketch profile) or "dxf" (a path)`);
      const got = await resolveItems(app, p.from, { accept: new Set(['body', 'face', 'profile']), what: `${what}.from` });
      for (const it of got) {
        if (it.kind === 'body') {
          const b = app.bodyList.find((x) => x.id === it.bodyId);
          // a sheet metal body: its flat pattern; any other body: the flat plate it is, on its biggest flat face
          items.push({ ...common, src: b?.kind === 'sheet' ? { kind: 'flat', body: it.bodyId } : { kind: 'face', body: it.bodyId, face: null }, name: p.name || bodyNameOf(app, it.bodyId) || 'Part' });
        } else if (it.kind === 'face') {
          const ref = await app.refFor(it, app.doc.marker - 1);
          items.push({ ...common, src: { kind: 'face', body: it.bodyId, face: { kind: 'face', sig: ref.sig, ...(ref.pm ? { pm: ref.pm } : {}), ...(ref.nm ? { nm: ref.nm } : {}) } }, name: p.name || bodyNameOf(app, it.bodyId) || 'Plate' });
        } else if (it.kind === 'profile') items.push({ ...common, src: { kind: 'profile', sketch: it.sketch, key: it.key }, name: p.name || app.doc.feature(it.sketch)?.name || 'Profile' });
        else fail(`${what}.from: a body, a face or a sketch profile`);
      }
    }
    let added;
    try { added = await addParts(app, items); } catch (e) { fail(e.message); }
    return { added: added.map((p) => ({ name: p.name, material: materialOf(p.material).name, thickness: p.T, gauge: p.gauge, quantity: p.qty })), parts: stateOf(app).parts };
  }

  if (action === 'edit_part') {
    const p = partByRef(app, o.part);
    const material = o.material !== undefined ? (materialOf(o.material)?.id || fail(`material: one of ${MATERIALS.map((m) => m.name).join(', ')}`)) : p.material;
    const fields = { material };
    if (o.thickness !== undefined) {
      const T = thicknessOf(api, material, o.thickness);
      if (T === 'auto') {
        // the design's thickness again (a flat pattern or a plate): the part follows it from now on
        const dT = w.geom.get(p.id)?.T;
        if (!(dT > 0)) fail(`thickness: ${p.name} has no thickness in the design (a sketch profile or a DXF outline): give a gauge or a thickness`);
        Object.assign(fields, snapThickness(material, dT), { Tauto: true });
      } else { fields.T = T; fields.gauge = thicknessesOf(material).find((x) => Math.abs(x.T - T) < 1e-6)?.gauge ?? null; }
    }
    else if (material !== p.material) fail('thickness: give it with a new material');
    if (o.quantity !== undefined) fields.qty = o.quantity;
    if (o.rotation !== undefined) fields.grain = o.rotation;
    if (o.priority !== undefined) fields.priority = o.priority;
    if (o.name !== undefined) fields.name = o.name;
    try { app.editState(`Edit ${p.name}`, (doc) => editPart(doc.data, p.id, fields)); } catch (e) { fail(e.message); }
    return { part: stateOf(app).parts.find((x) => x.name === (partsOf(app.doc.data).find((q) => q.id === p.id).name)) };
  }

  if (action === 'remove_parts') {
    const ids = [].concat(o.parts ?? fail('parts: the names of the parts to take off the list')).map((r) => partByRef(app, r).id);
    app.editState(ids.length === 1 ? 'Delete Part' : 'Delete Parts', (doc) => removeParts(doc.data, ids));
    return { parts: stateOf(app).parts };
  }

  if (action === 'nest') {
    const settings = {};
    if (o.part_gap !== undefined) settings.gap = Number(o.part_gap);
    if (o.edge_margin !== undefined) settings.margin = Number(o.edge_margin);
    if (o.rotation_step !== undefined) settings.step = Number(o.rotation_step);
    if (o.parts_in_holes !== undefined) settings.inHoles = !!o.parts_in_holes;
    if (o.remnants_first !== undefined) settings.remnantsFirst = !!o.remnants_first;
    if (o.time_limit_s !== undefined) settings.timeLimit = Number(o.time_limit_s);
    if (o.tries !== undefined) settings.tries = Math.round(Number(o.tries));
    if (o.machine !== undefined) { if (!MACHINE_IDS.includes(o.machine)) fail(`machine: one of ${MACHINE_IDS.join(', ')}`); settings.machine = o.machine; }
    if (o.sheets !== undefined) {
      const ids = o.sheets === 'all' ? null : [].concat(o.sheets).map((s) => (sizeOf(s) ? s : fail(`sheets: "all" or sizes from ${SIZES.map((z) => z.id).join(', ')}`)));
      settings.sizes = ids;
    }
    // (0.118.0) a gap of 0 stacked parts on each other: at least the cut's own width (1/16 in)
    if (settings.gap !== undefined && !(settings.gap >= MIN_PART_GAP && settings.gap <= 4)) fail(`part_gap: ${MIN_PART_GAP} to 4 inches (not ${o.part_gap}): parts closer than the cut's width (1/16 in) run into each other's cut; 0.25 is the shop's usual gap`);
    if (settings.tries !== undefined && !(Number.isInteger(settings.tries) && settings.tries >= 1 && settings.tries <= 100)) fail(`tries: a whole number from 1 to 100 (not ${o.tries})`);
    if (settings.margin !== undefined && !(settings.margin >= 0 && settings.margin <= 6)) fail('edge_margin: 0 to 6 inches');
    if (settings.step !== undefined && ![90, 45, 30, 15].includes(settings.step)) fail('rotation_step: 90, 45, 30 or 15');
    if (settings.timeLimit !== undefined && !(settings.timeLimit >= 1 && settings.timeLimit <= 120)) fail('time_limit_s: 1 to 120');
    const keys = o.nest !== undefined ? [nestByRef(app, o.nest).key] : null;
    try { await runNest(app, { keys, settings: Object.keys(settings).length ? settings : null }); } catch (e) { fail(e.message); }
    if (w.show !== 'nest') await w.setShow('nest');
    return { nests: stateOf(app).nests };
  }

  const n = ['move_part', 'rotate_part', 'swap_parts', 'program', 'toolpath'].includes(action) ? nestByRef(app, o.nest) : null;
  const sheetOf = (v, what = 'sheet') => { const k = Math.round(Number(v ?? 1)) - 1; if (!(k >= 0 && k < n.sheets.length)) fail(`${what}: 1 to ${n.sheets.length}`); return k; };
  const placedOf = (k, v, what = 'index') => { const i = Math.round(Number(v)); if (!(i >= 0 && i < n.sheets[k].placed.length)) fail(`${what}: 0 to ${n.sheets[k].placed.length - 1} (state lists each sheet's parts)`); return i; };

  if (action === 'move_part') {
    const k = sheetOf(o.sheet), i = placedOf(k, o.index);
    const q = n.sheets[k].placed[i];
    const c = cornerOf(w, q);
    const cx = o.x !== undefined ? Number(o.x) : c.x, cy = o.y !== undefined ? Number(o.y) : c.y;
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) fail('x, y: where its lower left corner goes on the sheet (inches)');
    const g = w.geomOf(q.id);
    if (!g) fail('Its outline is still being worked out');
    const b = partBox(placePart(g, q));
    const x = q.x + cx - b.x0, y = q.y + cy - b.y0;
    const why = w.problemAtPose({ n, k, pk: i, q }, { x, y, a: q.a });
    if (why) fail(`It cannot stand there: ${lowerFirst(why)}`);
    w.placeAt(n.id, k, i, { x, y }, `Move ${w.nameOf(q.id)}`);
    return { moved: { part: w.nameOf(q.id), x: r3(cx), y: r3(cy) } };
  }
  if (action === 'rotate_part') {
    const k = sheetOf(o.sheet), i = placedOf(k, o.index);
    w.picked = [{ nestId: n.id, k, pk: i }];
    if (!w.rotatePicked(o.back ? -1 : 1)) fail(`It did not turn: ${w.lastWhy || 'no room at the next turn'}`);
    const q = nestsOf(app.doc.data).find((x) => x.id === n.id).sheets[k].placed[i];
    return { rotated: { part: w.nameOf(q.id), rotation: r3(q.a), ...cornerOf(w, q) } };
  }
  if (action === 'swap_parts') {
    const ka = sheetOf(o.sheet), ia = placedOf(ka, o.index);
    const kb = sheetOf(o.other_sheet ?? o.sheet, 'other_sheet'), ib = placedOf(kb, o.other_index, 'other_index');
    w.picked = [{ nestId: n.id, k: ka, pk: ia }, { nestId: n.id, k: kb, pk: ib }];
    if (!w.swapPicked()) fail('They do not swap: one would not stand clear at the other\'s place');
    return { swapped: true };
  }
  if (action === 'program') {
    const k = sheetOf(o.sheet);
    try { const r = programText(app, n, k); return { machine: machineOf(app.prefs, n.machine).label, feed: r.feed, feed_from: r.from, program: r.text, ...(r.leftOut.length ? { left_out: leftOutWords(r.leftOut) } : {}) }; } catch (e) { fail(e.message); }
  }
  if (action === 'toolpath') {
    const k = sheetOf(o.sheet);
    try { await toolpathCheck(app, n.id, k); } catch (e) { fail(e.message); }
    return { workspace: app.workspace, check: app.shopWs?.report?.().simulation || null };
  }
  const nestIds = o.nests !== undefined ? [].concat(o.nests).map((r) => nestByRef(app, r).id) : null;
  if (action === 'write_programs' || action === 'export_dxf') {
    if (!o.folder) fail('folder: an absolute folder on this PC');
    const fn = action === 'write_programs' ? writePrograms : exportDxfs;
    try { return await fn(app, { nests: nestIds, folder: String(o.folder), overwrite: o.overwrite === true, ask: false }); } catch (e) { fail(e.message); }
  }
  if (action === 'report' || action === 'labels') {
    const path = checkPath(o.path, ['.pdf']);
    let job;
    try { job = action === 'report' ? reportFor(app, { nests: nestIds }) : labelsFor(app, { nests: nestIds }); } catch (e) { fail(e.message); }
    try { return { path: await printJob(job, { path, overwrite: o.overwrite === true }), pages: job.sheets ?? undefined, labels: job.labels ?? undefined }; } catch (e) { fail(e.message || String(e)); }
  }
  if (action === 'stock') {
    const st = stockPrefs(app.prefs);
    return {
      sizes: SIZES.map((z) => ({ id: z.id, name: z.name, kind: z.kind })),
      library: st.library.map((r) => ({ size: r.size, material: r.material === '*' ? 'any' : materialOf(r.material)?.name, thickness: r.T ?? 'any', on_hand: r.onHand ?? 'not counted' })),
      remnants: st.remnants.map((r) => ({ name: r.name, material: materialOf(r.material)?.name, thickness: r.T, w: r3(r.w), h: r3(r.h), shaped: !!r.outline })),
    };
  }
  if (action === 'set_stock') {
    const rows = Array.isArray(o.library) ? o.library : fail('library: a list of { size, material ("any" or a name), thickness ("any", a gauge or inches), on_hand (a count or null) }');
    const lib = rows.map((r, i) => {
      if (!sizeOf(r.size)) fail(`library[${i}].size: one of ${SIZES.map((z) => z.id).join(', ')}`);
      const m = r.material === undefined || r.material === 'any' ? '*' : (materialOf(r.material)?.id || fail(`library[${i}].material: "any" or a material`));
      const T = r.thickness === undefined || r.thickness === 'any' ? null : (m === '*' ? fail(`library[${i}].thickness: name the material first`) : thicknessOf(api, m, r.thickness));
      const onHand = r.on_hand === undefined || r.on_hand === null ? null : Math.round(Number(r.on_hand));
      if (onHand !== null && !(onHand >= 0)) fail(`library[${i}].on_hand: a count or null`);
      return { id: `lib${i + 1}`, size: r.size, material: m, T: T === 'auto' ? null : T, onHand };
    });
    app.prefs.cutStock = { library: lib, remnants: o.clear_remnants ? [] : stockPrefs(app.prefs).remnants };
    app.savePrefs();
    app.emit('prefs', app.prefs);
    return cutTool(api, { action: 'stock' });
  }
  if (action === 'keep_remnants') {
    try {
      const r = keepRemnants(app, { nests: nestIds, shape: o.shape === 'shape', minSize: o.min_size ?? undefined, takeOff: o.take_off !== false });
      return { kept: r.kept.map((x) => ({ name: x.name, w: r3(x.w), h: r3(x.h), shaped: !!x.outline })), used: r.used };
    } catch (e) { fail(e.message); }
  }
  if (action === 'machines') return { machines: MACHINE_IDS.map((id) => { const m = machineOf(app.prefs, id); return { id, label: m.label, post: m.post || 'not set up', bed: m.bed, park: m.park, leads: !!m.leads, lead_in: m.leadIn, lead_out: m.leadOut, feeds: m.feeds }; }) };
  if (action === 'set_machine') {
    const id = o.machine ?? 'plasma';
    if (!MACHINE_IDS.includes(id)) fail(`machine: one of ${MACHINE_IDS.join(', ')}`);
    const m = machineOf(app.prefs, id);
    const own = { ...(app.prefs.cutMachines?.[id] || { leads: !!m.leads, leadIn: m.leadIn, leadOut: m.leadOut, feeds: m.feeds }) };
    if (o.leads !== undefined) own.leads = !!o.leads;
    if (o.lead_in !== undefined) { if (!(o.lead_in >= 0 && o.lead_in <= 2)) fail('lead_in: 0 to 2 inches'); own.leadIn = o.lead_in; }
    if (o.lead_out !== undefined) { if (!(o.lead_out >= 0 && o.lead_out <= 2)) fail('lead_out: 0 to 2 inches'); own.leadOut = o.lead_out; }
    if (o.feed !== undefined) {
      const mat = materialOf(o.material)?.id || fail('material: the material the feed is for');
      const T = thicknessOf(api, mat, o.thickness);
      if (T === 'auto') fail('thickness: the gauge or thickness the feed is for');
      if (!(o.feed > 0 && o.feed <= 2000)) fail('feed: inches per minute, more than 0');
      const feeds = { ...(own.feeds || {}) };
      feeds[mat] = [...(feeds[mat] || []).filter((r) => Math.abs(r[0] - T) >= 1e-6), [T, o.feed]].sort((a, b) => a[0] - b[0]);
      own.feeds = feeds;
    }
    app.prefs.cutMachines = { ...(app.prefs.cutMachines || {}), [id]: own };
    app.savePrefs();
    app.emit('prefs', app.prefs);
    return cutTool(api, { action: 'machines' });
  }
  if (action === 'bend') {
    try { return await bendSequence(app, partByRef(app, o.part).id); } catch (e) { fail(e.message); }
  }
  return null;
}

