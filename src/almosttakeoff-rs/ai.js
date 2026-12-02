// AI control of the new AlmostTakeoff (the MCP tool `almosttakeoff`, routed by the hub to this tab's page on 'jdtakeoff:automation':
// electron/takeoffcall.cjs decides first what never reaches the page). The program answers the tool's actions itself through its
// control channel (`tool.call`: the review's own AI actions on the sets open in its window), but it has no files in a browser: what
// touches a file is done here, through the hub's bridge, the way the person's own actions are (host.js):
//   open (path)       the set read by the hub and handed to the program with the review kept beside it; answers at once
//   read              the set on show opened again (its answers saved first, and handed back with it)
//   stop              the reading under way stopped (the program's Stop: the set is not opened; a Read Again keeps the set as it was)
//   state             while the program reads, "reading" (wait: up to 25 s); else the program's own answer
//   save              the answers written beside the set now
//   close             the answers written first, then the program lets go of the set
//   send (takeoff)    the sheet's takeoff from the program, handed to AlmostCAD TAKEOFF (written beside the set)
//   export (path)     csv or takeoff_json from the program, written at the path (never over a file unless overwrite)
// Everything else is the program's `tool.call` as it is. Pure: the program, the hub and the clock are injected (Node-tested in
// test/almosttakeoff-rs.test.mjs).
//
// deps: {
//   request(method, params) -> Promise (the program's window.almosttakeoff.request: its result, or an Error with its words),
//   openPath(path) -> Promise (the set read by the hub and handed over: host.js openSet),
//   pathOf(path) -> the file a set open in the program came from, by the path the program lists for it ('' when none: a set
//     that came from no file),
//   flush() -> Promise<[{ name, file }]> (the answers of every changed set written beside it: host.js),
//   writeFile({ path, data, overwrite }) -> Promise, sendTakeoff({ setPath, name, json }) -> Promise<{ file, ... }>,
//   almostcamJob(sheet | 'all', group?) -> Promise<{ refused } | { doc, name }> (the AlmostCAM job, made as the classic page makes it),
//   sendAlmostcam(sheet | 'all', group?) -> Promise<{ refused } | { error } | { r: the hub's answer, name }>,
//   sleep(ms), now() }

/** What it says while a set is being read (the classic page's words). */
export const READING_WORDS = 'AlmostTakeoff is reading the set. Call state with wait: 20 again.';

const fail = (error) => ({ ok: false, error: String(error || 'AlmostTakeoff failed') });
const ok = (result) => ({ ok: true, result });
const words = (err) => String((err && err.message) || err).replace(/^Error: /, '');
const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const isAbs = (p) => /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(String(p || ''));

/** The bytes of a result the program hands over (`data`, else `base64`) as text. */
export function textOf(r) {
  if (r && r.data && typeof r.data.length === 'number') return new TextDecoder().decode(r.data);
  if (r && typeof r.base64 === 'string') return new TextDecoder().decode(Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0)));
  return '';
}

export function createTakeoffAi(deps) {
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now || (() => Date.now());
  const tool = (name, args) => deps.request('tool.call', { name, args });

  /** The window's state; while it reads and `wait` (seconds, at most 25) is given, held until the reading ends. */
  async function windowState(wait) {
    const until = now() + Math.min(25, Math.max(0, Number(wait) || 0)) * 1000;
    let st = await deps.request('state', {});
    while (st && st.reading && now() < until) {
      await sleep(250);
      st = await deps.request('state', {});
    }
    return st || {};
  }

  /** The set on show: { id, name, path } (path '' when it came from no file), or null. */
  async function shown() {
    const st = await deps.request('state', {});
    const s = (st.sets || []).find((x) => x.active) || null;
    return s ? { id: s.id, name: s.name, path: deps.pathOf(s.path || '') } : null;
  }

  async function open(p) {
    const file = String(p.path || '');
    const st = await deps.request('state', {});
    if (st.reading) return fail(READING_WORDS);
    // a set that is open already comes to the front, it is not read again
    const already = (st.sets || []).find((s) => deps.pathOf(s.path || '').toLowerCase() === file.toLowerCase());
    if (already) {
      await tool('switch', { set: already.id });
      return ok({ state: 'open', set: already.id, name: already.name, note: 'That set is open already: it is on show now (it was not read again).' });
    }
    await deps.flush();
    await deps.openPath(file);
    return ok({ state: 'reading', name: baseName(file), message: READING_WORDS });
  }

  async function exportTo(p) {
    const format = String(p.format || '');
    if (!['csv', 'takeoff_json', 'job_json'].includes(format)) return fail('export needs format: csv, takeoff_json or job_json.');
    const path = String(p.path || '');
    if (!path || !isAbs(path)) return fail('export needs path: the absolute path of the file to write (C:\\...\\name.csv or .json).');
    const ext = format === 'csv' ? 'csv' : 'json';
    if (!path.toLowerCase().endsWith(`.${ext}`)) return fail(`A ${format} file is named .${ext}.`);
    if (format === 'takeoff_json' && !p.sheet) return fail('takeoff_json needs sheet: the number of a sheet with a plan view ("M-101"; sheets lists them).');
    if (format === 'job_json') {
      if (!p.sheet) return fail('job_json needs sheet: a sheet\'s number ("M-101"), or "all".');
      const job = await deps.almostcamJob(String(p.sheet), Number.isInteger(p.group) ? p.group : undefined);
      if (job.refused) return fail(job.refused);
      try {
        await deps.writeFile({ path, data: JSON.stringify(job.doc, null, 1), overwrite: p.overwrite === true });
      } catch (err) {
        return fail(`Not written: ${words(err)}`);
      }
      return ok({ written: baseName(path), path, format, pieces: job.doc.items.length });
    }
    const r = await deps.request('export', { kind: format === 'csv' ? 'csv' : 'almostcad', ...(p.sheet ? { sheet: String(p.sheet) } : {}) });
    try {
      await deps.writeFile({ path, data: textOf(r), overwrite: p.overwrite === true });
    } catch (err) {
      return fail(`Not written: ${words(err)}`);
    }
    return ok({ written: baseName(path), path, format, bytes: r.bytes });
  }

  async function send(p) {
    if (p.to === 'almostcam') {
      if (!p.sheet) return fail('send to almostcam needs sheet: a sheet\'s number ("M-101"), or "all".');
      const x = await deps.sendAlmostcam(String(p.sheet), Number.isInteger(p.group) ? p.group : undefined);
      if (x.refused) return fail(x.refused);
      if (x.error) return fail(`Not sent to AlmostCAM: ${x.error}`);
      const r = x.r || {};
      if (!r.ok) return fail(`AlmostCAM did not take it: ${r.error || 'no answer'}${r.file ? ` (the job is saved as ${baseName(r.file)} beside the set, for FILE > IMPORT in AlmostCAM)` : ''}`);
      const left = await tool('to_check', { limit: 1 }).catch(() => null);
      return ok({ sent: 'almostcam', job: r.name, pieces: r.items_total, read_ok: r.items_ok, to_look_at: (r.item_errors || 0) + (r.items_asked || 0), still_to_check: left && Number.isFinite(left.total) ? left.total : undefined });
    }
    if (p.to !== 'takeoff') return fail('send needs to: "takeoff" (AlmostCAD TAKEOFF) or "almostcam".');
    if (!p.sheet) return fail('send needs sheet: the number of a sheet with a plan view ("M-101"; sheets lists them).');
    const s = await shown();
    if (!s) return fail('No drawing set is open in AlmostTakeoff. Call open with the absolute path of a drawing set (PDF) on this PC.');
    if (!s.path) return fail('That set came from no file on this PC: its takeoff has no folder to go beside.');
    const r = await deps.request('export', { kind: 'almostcad', sheet: String(p.sheet), set: s.id });
    const name = String(r.name || '').replace(/\.takeoff\.json$/i, '') || baseName(s.path).replace(/\.[^.]+$/, '');
    const left = await tool('to_check', { limit: 1 }).catch(() => null);
    const sent = await deps.sendTakeoff({ setPath: s.path, name, json: textOf(r) });
    return ok({
      sent: 'takeoff', name, file: baseName(sent && sent.file), ...(sent && sent.inDocuments ? { in_documents: true } : {}),
      still_to_check: left && Number.isFinite(left.total) ? left.total : undefined,
      note: 'Rows still to check, and values from AI, go out as not yet checked. AlmostCAD TAKEOFF opens it now.',
    });
  }

  /** One call: { method: 'almosttakeoff', params } -> { ok: true, result } | { ok: false, error }. */
  async function call(req) {
    const p = req && req.params && typeof req.params === 'object' ? req.params : {};
    const action = String(p.action || 'state');
    const { action: _a, ...args } = p;
    try {
      switch (action) {
        case 'state': {
          const st = await windowState(p.wait);
          if (st.reading) return ok({ state: 'reading', message: READING_WORDS, done: st.reading.done, total: st.reading.total });
          const r = await tool('state', {});
          return ok(st.error ? { ...r, last: { ok: false, error: st.error } } : r);
        }
        case 'open': return await open(p);
        case 'read': {
          const s = await shown();
          if (!s) return fail('No drawing set is open in AlmostTakeoff. Call open with the absolute path of a drawing set (PDF) on this PC.');
          if (!s.path) return fail('That set came from no file on this PC: open it again by its path.');
          await deps.flush();
          await deps.openPath(s.path);
          return ok({ state: 'reading', name: s.name, message: READING_WORDS });
        }
        case 'stop': {
          const st = await deps.request('state', {});
          if (!st.reading) return ok({ stopped: false, message: 'AI control is not reading a drawing set now.' });
          await deps.request('execute', { command: 'set.stop' });
          return ok({ stopped: true, message: 'Stopped: the set was not opened (a set read again stays as it was). Call state.' });
        }
        case 'save': {
          const st = await deps.request('state', {});
          if (st.reading) return fail(READING_WORDS);
          const s = (st.sets || []).find((x) => x.active);
          if (!s) return fail('No drawing set is open in AlmostTakeoff.');
          const done = await deps.flush();
          const own = deps.pathOf(s.path || '');
          const file = (done.find((d) => d.path === own) || {}).file || (own ? `${baseName(own)}.review.json` : '');
          return ok({ saved: true, ...(file ? { file: baseName(file) } : {}), message: 'The review is saved beside the set.' });
        }
        case 'close': {
          await deps.flush();
          return ok(await tool('close', args));
        }
        case 'send': return await send(p);
        case 'export': return await exportTo(p);
        default: {
          const r = await tool(action, args);
          return ok(r);
        }
      }
    } catch (err) {
      return fail(words(err));
    }
  }

  return { call };
}
