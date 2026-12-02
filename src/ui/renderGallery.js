// RENDER GALLERY panel (RENDER > RENDER > Render Gallery): the renders running and waiting (each with its progress and
// Cancel) and the finished pictures of this design (kept with it). A picture: click picks it, double-click opens it;
// Open, Save As… and Delete act on the picked one (also on a picture's right-click menu).
import { h, iconEl, showMenu, modal, toast, ask, promptText } from './dom.js';
import { frameWindow } from './winframe.js';
import { host } from '../io/host.js';
import { jobText, jobFraction, renderCaption } from '../render/renderJobs.js';

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

export class RenderGallery {
  constructor(app) {
    this.app = app;
    this.open = false;
    this.picked = null;
    this.body = h('div', { class: 'fpanel-body' });
    const head = h('div', { class: 'fpanel-head' }, h('span', { class: 'fp-title' }, 'RENDER GALLERY'),
      h('span', { class: 'fp-btn', title: 'Collapse', onclick: () => this.el.classList.toggle('collapsed') }, iconEl('chevron-down')),
      h('span', { class: 'fp-btn', title: 'Close', onclick: () => this.setOpen(false) }, iconEl('close')));
    this.el = h('div', { id: 'rgallery', class: 'fpanel' }, head, this.body);
    this.el.style.display = 'none';
    app.ui.canvasWrap.append(this.el);
    frameWindow(this.el, head, { key: 'rgallery', minW: 240, minH: 110 });
    app.on('renderGallery', () => this.render());
    app.on('renderJobs', (j) => { if (j && this.jobEls?.has(j.id) && this.sameJobs()) this.syncJob(j); else this.render(); });
    app.on('docLoaded', () => { this.picked = null; this.render(); });
    app.on('workspace', () => { if (this.open) this.el.style.display = app.workspace === 'render' ? '' : 'none'; });
  }

  toggle() {
    if (this.open && this.el.classList.contains('collapsed')) { this.el.classList.remove('collapsed'); return; }
    this.setOpen(!this.open);
  }
  setOpen(v) {
    this.open = !!v;
    this.el.style.display = this.open && this.app.workspace === 'render' ? '' : 'none';
    if (this.open) { this.el.classList.remove('collapsed'); this.render(); }
  }

  sameJobs() { return JSON.stringify(this.app.renderQueue.jobs.map((j) => j.id)) === this.jobKey; }

  render() {
    if (!this.open) return;
    const app = this.app, q = app.renderQueue;
    const body = this.body;
    body.innerHTML = '';
    this.jobEls = new Map();
    this.jobKey = JSON.stringify(q.jobs.map((j) => j.id));
    if (q.jobs.length) {
      const list = h('div', { class: 'rg-jobs' });
      for (const j of q.jobs) {
        const bar = h('div', { class: 'rg-bar' }, h('div', { class: 'rg-fill' }));
        const words = h('div', { class: 'rg-words' });
        const cancel = h('button', { class: 'btn small', title: `Stop ${j.name}`, onclick: () => { try { q.cancel(j.id); } catch (e) { toast(e.message, 'warn'); } } }, 'Cancel');
        const row = h('div', { class: 'rg-job' }, h('div', { class: 'rg-name' }, j.name, h('span', { class: 'rg-size' }, ` ${j.plan.w} x ${j.plan.h}`)), bar, h('div', { class: 'rg-line' }, words, cancel));
        list.append(row);
        this.jobEls.set(j.id, { row, bar, words, cancel });
        this.syncJob(j);
      }
      const done = q.jobs.some((j) => ['done', 'cancelled', 'failed'].includes(j.state));
      body.append(list);
      if (done) body.append(h('div', { class: 'btn-row' }, h('button', { class: 'btn small', onclick: () => q.clearFinished() }, 'Clear Finished')));
    }
    const pics = q.gallery();
    if (this.picked && !pics.some((r) => r.id === this.picked)) this.picked = null;
    if (!pics.length) {
      if (!q.jobs.length) body.append(h('div', { class: 'sl-hint' }, 'No renders yet: Render (RENDER > RENDER) traces the scene at the size and quality you pick, and its picture comes here.'));
      return;
    }
    body.append(h('div', { class: 'sl-hint' }, `${plural(pics.length, 'render')} in this design`));
    const grid = h('div', { class: 'tk-pages rg-pics' });
    for (const r of [...pics].reverse()) {
      const tile = h('div', { class: `tk-page${r.id === this.picked ? ' picked' : ''}`, tabindex: '0', role: 'button', 'aria-label': `${r.name}, ${renderCaption(r)}`, title: `${r.name}\n${renderCaption(r)}${r.denoised ? ' · denoised' : ''}\n${r.format.toUpperCase()}${r.at ? ` · ${new Date(r.at).toLocaleString()}` : ''}` },
        h('div', { class: 'tk-page-pic' }, h('img', { src: r.thumb || '', alt: '' })),
        h('div', { class: 'tk-page-cap' }, r.name));
      tile.onclick = () => { this.picked = r.id; this.render(); };
      tile.ondblclick = () => this.openPicture(r.id);
      tile.onkeydown = (e) => { if (e.key === 'Enter') { e.stopPropagation(); this.openPicture(r.id); } };
      tile.oncontextmenu = (e) => { e.preventDefault(); this.picked = r.id; this.render(); showMenu(this.menu(r), { x: e.clientX, y: e.clientY }); };
      grid.append(tile);
    }
    body.append(grid);
    const pickedRec = pics.find((r) => r.id === this.picked);
    const btn = (label, icon, fn) => { const b = h('button', { class: 'btn small', onclick: fn }, iconEl(icon), label); b.disabled = !pickedRec; if (!pickedRec) b.title = 'Pick a render first'; return b; };
    body.append(h('div', { class: 'btn-row' },
      btn('Open…', 'capture-image', () => this.openPicture(this.picked)),
      btn('Save As…', 'export', () => this.saveAs(this.picked)),
      btn('Delete', 'trash', () => this.remove(this.picked))));
  }

  menu(r) {
    return [
      { label: 'Open…', icon: 'capture-image', action: () => this.openPicture(r.id) },
      { label: 'Save As…', icon: 'export', action: () => this.saveAs(r.id) },
      { label: 'Rename…', icon: 'edit', action: () => this.renameRender(r.id) },
      { label: 'Delete', icon: 'trash', action: () => this.remove(r.id) },
    ];
  }

  syncJob(j) {
    const e = this.jobEls?.get(j.id);
    if (!e) return;
    e.words.textContent = jobText(j);
    e.bar.firstChild.style.width = `${Math.round(jobFraction(j) * 100)}%`;
    e.row.classList.toggle('rg-failed', j.state === 'failed');
    const over = ['done', 'cancelled', 'failed'].includes(j.state);
    e.cancel.disabled = over || !!j.cancelled;
  }

  /** The picture at its size (fitted to the window), with Save As… and Delete. */
  openPicture(id) {
    let p;
    try { p = this.app.renderQueue.galleryPicture(id); } catch (e) { toast(e.message, 'warn'); return null; }
    const url = URL.createObjectURL(new Blob([p.bytes], { type: p.mime }));
    const img = h('img', { class: 'rg-full', src: url, alt: p.record.name });
    const m = modal({
      title: p.record.name.toUpperCase(), key: 'modal:RENDER PICTURE', width: 900, cls: 'rg-view',
      body: h('div', { class: 'rg-view-body' }, img, h('div', { class: 'sl-hint' }, `${renderCaption(p.record)}${p.record.denoised ? ' · denoised' : ''} · ${p.record.format.toUpperCase()}`)),
      onClose: () => URL.revokeObjectURL(url),
      buttons: [
        { label: 'Save As…', action: async () => { await this.saveAs(id); return false; } },
        { label: 'Delete', action: async () => { const ok = await this.remove(id); return ok ? undefined : false; } },
        { label: 'Close', primary: true },
      ],
    });
    return m;
  }

  async saveAs(id) {
    let p;
    try { p = this.app.renderQueue.galleryPicture(id); } catch (e) { toast(e.message, 'warn'); return null; }
    const ext = p.record.format === 'jpg' ? 'jpg' : 'png';
    try {
      const path = await host.exportFile({ defaultName: `${this.app.doc.name} ${p.record.name}.${ext}`, data: p.bytes, filters: [{ name: ext === 'jpg' ? 'JPG picture' : 'PNG picture', extensions: [ext] }] });
      if (path) toast(`Image saved: ${path}`, 'ok', 4000);
      return path || null;
    } catch (e) { toast(`Export failed: ${e.message || e}`, 'error'); return null; }
  }

  async remove(id) {
    const r = this.app.renderQueue.gallery().find((x) => x.id === id);
    if (!r) return false;
    const k = await ask('Delete render', `Delete ${r.name} from this design's Render Gallery? It is not on your PC unless you saved it with Save As….`, [{ key: 'delete', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }]);
    if (k !== 'delete') return false;
    this.app.renderQueue.deleteRender(id);
    toast(`${r.name} deleted`, 'info', 2500);
    return true;
  }

  async renameRender(id) {
    const r = this.app.renderQueue.gallery().find((x) => x.id === id);
    if (!r) return;
    const n = (await promptText('Rename render', 'Name', r.name))?.trim();
    if (!n || n === r.name) return;
    try { this.app.renderQueue.rename(id, n); } catch (e) { toast(e.message, 'warn'); }
  }
}
