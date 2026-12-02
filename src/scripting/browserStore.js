// Scripts and add-ins (0.113.0 c115a): the scripts folder of a browser (the web version and the tests): every script
// and add-in kept in the page's localStorage (an in-memory copy when storage is blocked), the same calls as the
// desktop's electron/scripts.cjs. A browser opens no editor (scriptsEdit -> { opened: false }: the window's own editor
// is used) and reaches no network for a script. Nothing touches localStorage until a call.

const KEY = 'almost.scripts.v1';
const NAME_OK = /^[A-Za-z0-9][A-Za-z0-9 _.()+-]{0,63}$/;
const FOLDER = 'Browser storage › Scripts and AddIns';

export function browserScripts() {
  let mem = null;
  const ls = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
  const load = () => {
    if (mem) return mem;
    try { mem = JSON.parse(ls()?.getItem(KEY) || 'null'); } catch { mem = null; }
    if (!mem || typeof mem !== 'object') mem = { folders: {}, seeded: [] };
    mem.folders ||= {}; mem.seeded ||= [];
    return mem;
  };
  const save = () => { try { ls()?.setItem(KEY, JSON.stringify(mem)); } catch { /* kept in memory for this page */ } };
  const name = (n) => {
    const s = String(n ?? '').trim();
    if (!NAME_OK.test(s) || /\.$|\.\./.test(s)) throw new Error(`"${s}" is not a script name`);
    return s;
  };
  const folder = (n) => {
    const f = load().folders[name(n)];
    if (!f) throw new Error(`No script or add-in named "${n}"`);
    return f;
  };
  const file = (f) => {
    const s = String(f ?? '');
    if (!s || s.startsWith('/') || s.startsWith('\\') || /(^|[\\/])\.\.([\\/]|$)/.test(s)) throw new Error(`"${s}" is not a file of the script`);
    return s;
  };
  const create = ({ name: n, files } = {}) => {
    const s = name(n);
    const m = load();
    if (Object.keys(m.folders).some((x) => x.toLowerCase() === s.toLowerCase())) return { exists: true };
    m.folders[s] = { files: {} };
    for (const [f, t] of Object.entries(files && typeof files === 'object' ? files : {})) m.folders[s].files[file(f)] = String(t);
    save();
    return { created: true, dir: `${FOLDER} › ${s}` };
  };
  return {
    async scriptsList() {
      const m = load();
      const items = Object.keys(m.folders).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
        .map((n) => ({ name: n, dir: `${FOLDER} › ${n}`, manifest: m.folders[n].files['manifest.json'] ?? null }));
      return { folder: FOLDER, items };
    },
    async scriptsRead({ name: n, file: f } = {}) {
      const t = folder(n).files[file(f)];
      if (typeof t !== 'string') throw new Error(`${n} has no file ${f}`);
      return { path: `${n}/${f}`, text: t };
    },
    async scriptsWrite({ name: n, file: f, text } = {}) {
      folder(n).files[file(f)] = String(text ?? '');
      save();
      return { path: `${n}/${f}` };
    },
    async scriptsCreate(o) { return create(o); },
    async scriptsRemove({ name: n } = {}) {
      folder(n);
      delete load().folders[name(n)];
      save();
      return { trashed: false, path: n };
    },
    async scriptsEdit() { return { opened: false }; },
    async scriptsFolder() { return { opened: false }; },
    async scriptsSeed({ samples } = {}) {
      const m = load();
      const added = [];
      for (const s of Array.isArray(samples) ? samples : []) {
        const n = name(s?.name);
        if (m.seeded.includes(n)) continue;
        if (create({ name: n, files: s.files }).created) added.push(n);
        m.seeded.push(n);
      }
      save();
      return { added };
    },
    async scriptsFetch() { throw new Error('A script in a browser cannot reach the network: it needs the AlmostCAD desktop app'); },
  };
}
