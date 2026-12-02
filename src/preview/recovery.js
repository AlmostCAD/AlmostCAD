// Recovery copies of unsaved work for the new programs (the AlmostPDF and AlmostVector previews), the way the classic pages keep
// theirs (JD PDF's src/ui/recovery.js; the hub's store is electron/recovery.cjs): a copy of every document with unsaved changes,
// written every 60 s while there is something new and when the hub shows another tab ('now'), taken away when the document is
// saved, closed cleanly or thrown away ('discard'). The program has no copies of its own: the host asks it for each changed
// document's bytes (AlmostPDF: doc.export; AlmostVector: document.serialize). At the next start the copies a crash left are
// offered back (offerRows: the rows of the kit's RECOVER UNSAVED WORK dialog); a recovered document is unsaved until it is saved.
// Pure: the program, the store and the clock are injected (Node-tested in test/preview-recovery.test.mjs).
//
// deps: {
//   kind: 'pdf' | 'avec' (the copies' id prefix),
//   docs(why) -> Promise<[{ key, name, dirty, readable? }]> (the program's open documents; key: what bytesOf takes; why: 'tick' for
//     the 60 s pass, 'now' when the hub asks; readable: false = not to be read on this pass, its copy kept as it is),
//   bytesOf(key) -> Promise<Uint8Array> (a document's bytes as it is now, unsaved changes in),
//   pathOf(name, key) -> the file the host knows the document by (its key tells two of one name apart) ('' when none),
//   store: { write({ id, name, path, data }), list() -> [{ id, name, path, time }], read(id) -> { bytes } | null, clear(id) },
//   openRecovered({ name, path, bytes }) -> Promise<key | null> (open those bytes in the program),
//   openSaved(path) -> Promise<boolean>, now() }

/** Seconds between recovery copies (the classic pages' RECOVERY_SECONDS). */
export const RECOVERY_SECONDS = 60;

/** A cheap checksum of a document's bytes: every byte up to 1 MB, then a stride of it, and the length. */
export function signature(b) {
  let h = 2166136261;
  const step = b.length > 1048576 ? Math.ceil(b.length / 1048576) : 1;
  for (let i = 0; i < b.length; i += step) h = Math.imul(h ^ b[i], 16777619);
  return `${b.length}:${(h >>> 0).toString(16)}`;
}

export function createRecovery(deps) {
  const now = deps.now || (() => Date.now());
  const ids = new Map(); // a document's key -> its copy's id
  const written = new Map(); // a document's key -> the signature its copy holds
  const recovered = new Set(); // keys of documents opened from a copy: unsaved until saved, whatever the program says
  let running = null;
  const newId = () => `${deps.kind}-${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  async function clearKey(key) {
    const id = ids.get(key);
    ids.delete(key);
    written.delete(key);
    recovered.delete(key);
    if (id) { try { await deps.store.clear(id); } catch { /* none there */ } }
  }

  /** One pass: each changed document's copy written when it changed since; the copies of saved and closed documents go. -> how many written */
  async function writeAll(why = 'tick') {
    if (running) return running;
    running = (async () => {
      let n = 0;
      let docs;
      try { docs = await deps.docs(why); } catch { return 0; }
      const open = new Map(docs.map((d) => [d.key, d]));
      for (const key of [...ids.keys()]) {
        const d = open.get(key);
        if (!d || (!d.dirty && !recovered.has(key))) await clearKey(key); // saved, or closed cleanly
      }
      for (const d of docs) {
        if (!d.dirty || d.readable === false) continue;
        try {
          const bytes = await deps.bytesOf(d.key);
          if (!bytes || !bytes.length) continue;
          const sig = signature(bytes);
          if (written.get(d.key) === sig) continue;
          if (!ids.has(d.key)) ids.set(d.key, newId());
          await deps.store.write({ id: ids.get(d.key), name: d.name, path: deps.pathOf(d.name, d.key) || '', data: bytes });
          written.set(d.key, sig);
          recovered.delete(d.key); // (its copy is the program's own work now: it goes when the program says it is saved)
          n++;
        } catch (err) {
          console.warn(`recovery copy of ${d.name} not written`, err);
        }
      }
      return n;
    })();
    try { return await running; } finally { running = null; }
  }

  /** The hub's request: 'now' writes the copies (another tab shows), 'discard' takes them all away (closed with Don't Save). */
  async function request(kind) {
    if (kind === 'discard') {
      for (const key of [...ids.keys()]) await clearKey(key);
      return true;
    }
    return (await writeAll('now')) > 0;
  }

  /** A document was saved (the host wrote it): its copy goes, and a recovered one is saved now. */
  async function saved(key) { if (ids.has(key) || recovered.has(key)) await clearKey(key); }

  /** Is this document one opened from a copy and not saved since (the program takes it for unchanged)? */
  const isRecovered = (key) => recovered.has(key);

  /**
   * The copies a crash left (none written by this page): the rows of RECOVER UNSAVED WORK, each { id, name, path, time,
   * canOpenSaved, openRecovered(), openSaved(), discard() } (an action -> true when its row is done).
   */
  async function offerRows() {
    let list = [];
    try { list = (await deps.store.list()) || []; } catch { list = []; }
    const mine = new Set(ids.values());
    return list.filter((c) => c && c.id && !mine.has(c.id)).map((c) => {
      const name = c.name || (deps.kind === 'pdf' ? 'Untitled.pdf' : 'Untitled.avec');
      return {
        id: c.id, name, path: c.path || '', time: c.time, canOpenSaved: !!c.path,
        openRecovered: async () => {
          const r = await deps.store.read(c.id);
          if (!r || !r.bytes) throw new Error(`The recovered copy of ${name} could not be read`);
          const key = await deps.openRecovered({ name, path: c.path || '', bytes: r.bytes });
          if (key === null || key === undefined) return false;
          // the copy stays until the recovered work is saved (a crash meanwhile offers it again)
          ids.set(key, c.id);
          written.set(key, signature(r.bytes));
          recovered.add(key);
          return true;
        },
        openSaved: async () => {
          if (!c.path || !(await deps.openSaved(c.path))) return false;
          await deps.store.clear(c.id);
          return true;
        },
        discard: async () => { await deps.store.clear(c.id); return true; },
      };
    });
  }

  return { writeAll, request, saved, isRecovered, offerRows, ids };
}
