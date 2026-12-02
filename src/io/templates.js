// Your own templates (0.35.0): what a template file holds, its fill-in fields, and the web version's library. The
// desktop keeps them as files (Documents\AlmostCAD\Templates\<kind>\<name>.actemplate, electron/templates.cjs); the
// web version in the browser's store (the same for every program of the suite: one site). AlmostPDF keeps a copy of
// this file (its src/templates.js: test/templates-copy.test.mjs keeps them the same).
//
//   makeTemplate({ kind, name, description, program, preview, data }) -> the file's JSON
//   checkTemplate(t, kind) -> t, or throws in words
//   fieldsOf(text) -> ['Job', 'Date'] the [Field] marks in a text; fillFields(text, values) -> the text filled;
//   autoValue(field) -> today's date for [Date], the time for [Time]... ('' for the rest)
//   browserTemplates(store) -> the host's templates* calls over a key-value store (src/io/webstore.js)

export const KINDS = { pdf: 'PDF Pages', drawing: 'Drawings', design: 'Designs', takeoff: 'Takeoff Exports' };
export const FORMAT = 'almost-template';
export const EXT = '.actemplate';

export function makeTemplate({ kind, name, description = '', program = '', preview = '', data = {} } = {}) {
  if (!KINDS[kind]) throw new TypeError(`unknown template kind "${kind}"`);
  const n = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!n) throw new Error('Give the template a name');
  const now = new Date().toISOString();
  return { format: FORMAT, version: 1, kind, name: n.slice(0, 100), description: String(description || '').slice(0, 2000), created: now, modified: now, program, preview: typeof preview === 'string' && preview.startsWith('data:image/') ? preview : '', data };
}

export function checkTemplate(t, kind = null) {
  if (!t || typeof t !== 'object' || t.format !== FORMAT) throw new Error('This is not an AlmostCAD template file');
  if (kind && t.kind !== kind) throw new Error(`This template is for ${({ pdf: 'AlmostPDF pages', drawing: 'AlmostCAD drawings', design: 'AlmostCAD designs', takeoff: 'AlmostTakeoff exports' })[t.kind] || t.kind}`);
  if (typeof t.name !== 'string' || !t.name.trim()) throw new Error('The template has no name');
  if (!t.data || typeof t.data !== 'object') throw new Error('The template is empty');
  return t;
}

/** A template's name as a file name (the same rule as electron/templates.cjs fileNameFor). */
export function fileNameFor(name) {
  let base = String(name ?? '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 100);
  if (!base) base = 'Template';
  if (base.startsWith('.') || /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i.test(base.split('.')[0].trim())) base = `_${base}`;
  return `${base}${EXT}`;
}

// ───────────────────────────── fill-in fields: [Job Name], [Date] ─────────────────────────────

const FIELD = /\[([A-Za-z][A-Za-z0-9 #&/._-]{0,40})\]/g;

/** The [Field] marks in a text, each once, in order. */
export function fieldsOf(text) {
  const out = [];
  for (const m of String(text ?? '').matchAll(FIELD)) if (!out.includes(m[1].trim())) out.push(m[1].trim());
  return out;
}

/** The text with each [Field] filled from values (a field with no value stays as it was). */
export function fillFields(text, values = {}) {
  return String(text ?? '').replace(FIELD, (all, f) => (Object.prototype.hasOwnProperty.call(values, f.trim()) && values[f.trim()] !== '' ? String(values[f.trim()]) : all));
}

/** What a field fills with by itself: [Date] today (MM/DD/YYYY), [Time], [Year]; '' for the rest. */
export function autoValue(field, now = new Date()) {
  const f = String(field).toLowerCase();
  const p2 = (n) => String(n).padStart(2, '0');
  if (f === 'date' || f === 'today') return `${p2(now.getMonth() + 1)}/${p2(now.getDate())}/${now.getFullYear()}`;
  if (f === 'time') return `${now.getHours() % 12 || 12}:${p2(now.getMinutes())} ${now.getHours() < 12 ? 'AM' : 'PM'}`;
  if (f === 'year') return String(now.getFullYear());
  return '';
}

// ───────────────────────────── the web version's library ─────────────────────────────

/**
 * The host's templates* calls over a key-value store ({ get, set, del, entries }): key `almost.template.<kind>.<file>`.
 * Bringing one in and saving a copy use the browser's file picker and a download.
 */
export function browserTemplates(store) {
  const key = (kind, file) => `almost.template.${kind}.${file}`;
  const pick = () => new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = EXT;
    input.multiple = true;
    input.onchange = async () => resolve(await Promise.all([...(input.files || [])].map(async (f) => ({ name: f.name, text: await f.text() }))));
    input.click();
  });
  return {
    async templatesList(kind) {
      const items = (await store.entries(`almost.template.${kind}.`)).map(([k, t]) => ({ file: k.slice(`almost.template.${kind}.`.length), name: t.name, description: t.description || '', created: t.created || '', modified: t.modified || '', program: t.program || '', preview: t.preview || '', size: 0 }));
      return { folder: '', items: items.sort((a, b) => a.name.localeCompare(b.name)), problems: [] };
    },
    async templatesRead(kind, file) {
      const t = await store.get(key(kind, file));
      if (!t) throw new Error('That template is no longer here');
      return checkTemplate(t, kind);
    },
    async templatesSave(t, { overwrite = false, file = null } = {}) {
      checkTemplate(t);
      const want = fileNameFor(t.name);
      const there = await store.get(key(t.kind, want));
      if (there && !overwrite && file !== want) return { exists: true, file: want };
      if (!(await store.set(key(t.kind, want), t))) throw new Error('This browser did not keep the template (its storage is full or blocked)');
      if (file && file !== want) await store.del(key(t.kind, file));
      return { file: want };
    },
    async templatesDelete(kind, file) {
      await store.del(key(kind, file));
      return { trashed: false };
    },
    async templatesImport(kind) {
      const files = [];
      const errors = [];
      for (const f of await pick()) {
        try {
          const t = checkTemplate(JSON.parse(f.text), kind);
          let want = fileNameFor(t.name);
          for (let k = 2; await store.get(key(kind, want)); k++) want = fileNameFor(`${t.name} (${k})`);
          await store.set(key(kind, want), t);
          files.push(want);
        } catch (err) {
          errors.push(`${f.name}: ${err.message || err}`);
        }
      }
      return { files, errors };
    },
    async templatesExport(kind, file) {
      const t = await store.get(key(kind, file));
      if (!t) return null;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(t)], { type: 'application/json' }));
      a.download = file;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      return { path: file };
    },
    async templatesFolder() {
      return null; // (the web version keeps them in the browser: no folder to show)
    },
  };
}
