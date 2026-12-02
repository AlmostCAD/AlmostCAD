// Your own templates in AlmostCAD (0.35.0): the library window shared by drawing and design templates - cards with a
// picture, pick one (or manage them: rename, describe, delete, save a copy, bring one in, open the folder). The files
// are the suite's template library (src/io/templates.js, electron/templates.cjs) through the host's templates* calls.
import { h, modal, toast, ask, promptText } from './dom.js';
import { host } from '../io/host.js';
import { checkTemplate, makeTemplate } from '../io/templates.js';

/**
 * The library of one kind. mode 'pick' resolves the chosen template (its whole file) or null; 'manage' has no pick
 * button and resolves null. o: { title, okLabel, emptyText, extraTools: [{ label, run(close) }] }.
 */
export function templateLibrary(kind, mode = 'pick', o = {}) {
  return new Promise((resolve) => {
    let picked = null;
    let list = [];
    let result = null;
    const grid = h('div', { class: 'tpl-grid', role: 'listbox', 'aria-label': 'Templates' });
    const info = h('div', { class: 'tpl-info' });
    const tools = h('div', { class: 'tpl-tools' });
    let win = null;
    const choose = (t) => {
      picked = t;
      for (const c of grid.querySelectorAll('.tpl-card')) {
        const on = c.dataset.file === t?.file;
        c.classList.toggle('on', on);
        c.setAttribute('aria-selected', on ? 'true' : 'false');
      }
      info.replaceChildren(...(t ? [h('b', null, t.name), h('div', null, t.description || 'No description'), h('small', null, t.modified ? `Saved ${new Date(t.modified).toLocaleString()}` : '')] : []));
      for (const b of tools.querySelectorAll('[data-needs]')) b.disabled = !t;
    };
    const fill = async (select = null) => {
      let problem = '';
      try { list = (await host.templatesList(kind)).items || []; } catch (e) { list = []; problem = `The templates could not be read: ${e.message || e}`; }
      grid.replaceChildren();
      if (!list.length) grid.append(h('div', { class: 'tpl-empty' }, problem || o.emptyText || 'No templates yet.'));
      for (const t of list) {
        const card = h('button', { class: 'tpl-card', role: 'option', 'aria-selected': 'false', title: t.description || t.name, dataset: { file: t.file } },
          t.preview ? h('img', { src: t.preview, alt: '' }) : h('div', { class: 'tpl-noimg' }, 'TEMPLATE'),
          h('span', { class: 'tpl-name' }, t.name));
        card.addEventListener('click', () => choose(t));
        if (mode === 'pick') card.addEventListener('dblclick', async () => { choose(t); if (await pick()) win?.close(); });
        grid.append(card);
      }
      choose(list.find((t) => t.file === select) || list[0] || null);
    };
    const pick = async () => {
      if (!picked) { toast('Pick a template', 'info'); return false; }
      try {
        result = checkTemplate(await host.templatesRead(kind, picked.file), kind);
        result.file = picked.file;
      } catch (e) { toast(`The template could not be read: ${e.message || e}`, 'error', 6000); return false; }
      return true;
    };
    const btn = (label, fn, needs = true) => h('button', { class: 'btn small', dataset: needs ? { needs: '1' } : {}, onclick: async () => {
      try { await fn(); } catch (e) { toast(`${label.replace('…', '')}: ${e.message || e}`, 'error', 6000); }
    } }, label);
    tools.append(
      btn('Rename…', async () => {
        const n = (await promptText('RENAME TEMPLATE', 'Name', picked.name))?.trim();
        if (!n || n === picked.name) return;
        const t = await host.templatesRead(kind, picked.file);
        const r = await host.templatesSave({ ...t, name: n, modified: new Date().toISOString() }, { file: picked.file });
        if (r?.exists) { toast(`A template called "${n}" is already saved`, 'error', 5000); return; }
        await fill(r.file);
      }),
      btn('Description…', async () => {
        const t = await host.templatesRead(kind, picked.file);
        const d = await promptText('TEMPLATE DESCRIPTION', 'What it is for', t.description || '');
        if (d == null) return;
        await host.templatesSave({ ...t, description: d.trim(), modified: new Date().toISOString() }, { file: picked.file, overwrite: true });
        await fill(picked.file);
      }),
      btn('Delete', async () => {
        if ((await ask('DELETE TEMPLATE', `Delete "${picked.name}"?${host.isDesktop ? ' It goes to the Recycle Bin.' : ''}`, [{ key: 'ok', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }])) !== 'ok') return;
        await host.templatesDelete(kind, picked.file);
        await fill();
      }),
      btn('Save a Copy…', async () => { await host.templatesExport(kind, picked.file); }),
      btn('Bring In…', async () => {
        const r = await host.templatesImport(kind);
        if (r?.errors?.length) toast(r.errors.join('\n'), 'error', 8000);
        if (r?.files?.length) await fill(r.files[0]);
      }, false),
      ...(host.isDesktop ? [btn('Open Folder', async () => { await host.templatesFolder(kind); }, false)] : []),
      ...(o.extraTools || []).map((x) => btn(x.label, async () => { await x.run(() => win?.close(), picked); await fill(picked?.file); }, !!x.needs)),
    );
    win = modal({
      title: o.title || 'TEMPLATES', width: 680, key: `templates:${kind}:${mode}`,
      body: h('div', { class: 'tpl-box' }, grid, info, tools),
      buttons: mode === 'pick' ? [{ label: o.okLabel || 'Use Template', primary: true, action: () => pick() }, { label: 'Cancel' }] : [{ label: 'Close', primary: true }],
      onClose: () => resolve(result),
    });
    fill(o.select || null);
  });
}

/**
 * Saves a template, asking before one of the same name is replaced. Resolves the file saved or null. tpl is
 * makeTemplate's input ({ kind, name, description, program, preview, data }).
 */
export async function saveTemplate(tpl) {
  const t = makeTemplate(tpl);
  let r = await host.templatesSave(t);
  if (r?.exists) {
    if ((await ask('REPLACE TEMPLATE', `A template called "${t.name}" is already saved. Replace it?`, [{ key: 'ok', label: 'Replace', primary: true }, { key: 'cancel', label: 'Cancel' }])) !== 'ok') return null;
    r = await host.templatesSave(t, { overwrite: true });
  }
  return r?.file || null;
}

/** An SVG string as a small PNG data URL (a template's picture); '' when the browser cannot draw it. */
export async function svgPreview(svg, width = 220) {
  try {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = url; });
      const r = (img.naturalHeight || 1) / (img.naturalWidth || 1);
      const c = document.createElement('canvas');
      c.width = width; c.height = Math.max(1, Math.round(width * r));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    } finally { URL.revokeObjectURL(url); }
  } catch { return ''; }
}

/** A canvas (a design's viewport) as a small PNG data URL; '' when it cannot be read. */
export function canvasPreview(canvas, width = 220) {
  try {
    if (!canvas?.width) return '';
    const c = document.createElement('canvas');
    c.width = width; c.height = Math.max(1, Math.round((width * canvas.height) / canvas.width));
    c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } catch { return ''; }
}
