// DECAL (RENDER > SETUP > Decal, DESIGN > INSERT > Decal): a picture (PNG or JPG, see-through parts kept) put on a face
// of a body, or wrapped across faces (Chain Faces: faces running smoothly into each other; a round face wraps it): a
// nameplate, a logo on a unit, a label round a duct. It goes where the face was clicked; the handle moves it across the
// face (arrows, square) and turns it (the ring), the arrow at its side sizes it. Opacity, Mirror. A step on the timeline
// (Edit, Suppress, undo as one step); the picture is kept inside the design.
import { FeatureCommand, inputError, restorePicks, quickRefs } from './feature.js';
import { TriadManip, ArrowManip } from '../view/manipulators.js';
import { h, iconEl, toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import { decalFrame, framePoint, DECAL_SURFACES } from '../render/decalMesh.js';
import { loadPicture } from '../render/decals.js';
import DEF from '../render/data/render-defaults.json' with { type: 'json' };

const MAX_BYTES = 32 * 1024 * 1024;
const LEN_STEP = 1 / 16;
const snap = (v, step) => (step ? Math.round(v / step) * step : v);
const PICTURE_FILTERS = [{ name: 'Pictures (PNG, JPG)', extensions: ['png', 'jpg', 'jpeg'] }];

/** Bytes of a PNG or JPG -> a data URL (refused in words when they are neither). */
export function pictureUrl(bytes, name = 'The file') {
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error(`${name} is empty`);
  if (bytes.length > MAX_BYTES) throw new Error(`${name} is over 32 MB: save a smaller picture`);
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!png && !jpg) throw new Error(`${name} is not a PNG or JPG picture`);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return `data:image/${png ? 'png' : 'jpeg'};base64,${btoa(s)}`;
}

export class DecalCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    const ex = (field, fb) => this.exprOf(f, field, fb);
    this.pic = f ? { url: app.doc.asset(f.asset), name: f.fileName || 'Picture', w: f.imgW || 1, h: f.imgH || 1 } : null;
    // the picture: Choose Picture… and its name (the tool hands a path or a data URL)
    const nameEl = h('span', { class: 'si-text' }, this.pic ? this.pic.name : 'No picture yet');
    const choose = h('button', { class: 'btn small', onclick: () => this.choosePicture() }, iconEl('decal'), 'Choose Picture…');
    const box = h('div', { class: 'dc-pic' }, choose, nameEl);
    this.picName = nameEl;
    const row = d.custom(box, 'Picture');
    const picInp = {
      id: 'image', type: 'picture', el: choose, row, label: 'Picture', first: true,
      valid: () => !!this.pic?.url,
      apply: async (v) => { await this.setPictureFrom(v); },
    };
    d._add(picInp);
    this.faces = d.selection('faces', 'Faces', {
      filter: new Set(['face']), multi: true, prompt: 'Select the face the decal goes on',
      describe: (it) => `${it.length} face${it.length > 1 ? 's' : ''}`,
    });
    this.chain = d.check('chain', 'Chain Faces', f ? !!f.chain : true);
    this.w = d.value('w', 'Width', { kind: 'length', expr: ex('wParam', app.fmtLen(DEF.decal.width)) });
    this.keep = d.check('keepRatio', 'Keep Proportions', f ? f.keepRatio !== false : true);
    this.hgt = d.value('h', 'Height', { kind: 'length', expr: ex('hParam', app.fmtLen(DEF.decal.width)) });
    this.u = d.value('u', 'Offset X', { kind: 'length', expr: ex('uParam', '0 in') });
    this.v = d.value('v', 'Offset Y', { kind: 'length', expr: ex('vParam', '0 in') });
    this.rot = d.value('rot', 'Rotation', { kind: 'angle', expr: ex('rotParam', '0 deg') });
    this.opacity = d.value('opacity', 'Opacity', { kind: 'scalar', expr: ex('opacityParam', String(DEF.decal.opacityDefault)), step: 0.1 });
    this.flip = d.check('flip', 'Mirror', !!f?.flip);
    d.info('Click the face where the decal goes. Drag the arrows or the square to move it across the face, the ring to turn it, the arrow at its side to size it. Opacity 1 shows the picture as it is, 0 not at all.');
    this.at = f?.at || null;
    if (f) await restorePicks(this, this.faces, f.faces);
    const f0 = this.faces.items[0];
    this._atFace = f0 ? `${f0.bodyId}:${f0.i}` : null;
    d.onChange((id) => {
      if (id === 'w' && this.keep.value) this.followRatio();
      if (id === 'keepRatio') { this.hgt.el.disabled = this.keep.value; if (this.keep.value) this.followRatio(); }
      if (id === 'faces') this.facesChanged();
    });
    this.hgt.el.disabled = this.keep.value;
  }

  /** The tool's extra input: at [x, y, z], the point on the first face the decal goes (default: the face's middle). */
  automationInputs() {
    return [{
      id: 'at', type: 'point', label: 'At', afterSelections: true, valid: () => true,
      apply: (v) => {
        if (!Array.isArray(v) || v.length !== 3) throw inputError('at: a point [x, y, z] on the face (inches)');
        const p = v.map((x) => (typeof x === 'number' ? x : this.app.doc.evalExpr(String(x), 'length')));
        if (!p.every(Number.isFinite)) throw inputError('at: a point [x, y, z] on the face (inches)');
        this.at = p;
        this.dlg._changed('at');
      },
    }];
  }

  get hint() { return this.pic?.url ? this.dlg?.activeSel?.prompt : 'Choose the picture first (Choose Picture…), then click the face it goes on'; }
  set hint(v) { this._hint = v; }

  /** Height follows Width by the picture's proportions. */
  followRatio() {
    if (!this.pic || !this.w.ok) return;
    this.hgt.expr = this.app.fmtLen(Math.round((this.w.value * this.pic.h) / this.pic.w * 1000) / 1000);
  }

  async choosePicture() {
    let f = null;
    try { f = await host.importFile({ filters: PICTURE_FILTERS, binary: true }); } catch (e) { toast(`Could not read the picture: ${e.message || e}`, 'error'); return; }
    if (!f) return;
    try { await this.setPicture(pictureUrl(f.bytes, f.name), f.name); } catch (e) { this.dlg.message(e.message, 'error'); }
  }

  /** The tool's picture: an absolute path to a .png / .jpg on this PC, or a data URL. */
  async setPictureFrom(v) {
    const s = String(v ?? '').trim();
    if (/^data:image\/(png|jpe?g);base64,/i.test(s)) { await this.setPicture(s, 'Picture'); return; }
    if (!/\.(png|jpe?g)$/i.test(s)) throw inputError('image: an absolute path to a .png or .jpg file, or a data URL ("data:image/png;base64,...")');
    let r;
    try { r = await host.readImageFile(s); } catch (e) { throw inputError(`image: ${e.message || e}`); }
    try { await this.setPicture(pictureUrl(r.bytes, r.name), r.name); } catch (e) { throw inputError(`image: ${e.message}`); }
  }

  async setPicture(url, name) {
    const p = await loadPicture(url);
    if (!(p.width >= 1 && p.height >= 1)) throw new Error(`${name} has no pixels`);
    this.pic = { url, name, w: p.width, h: p.height };
    this.picName.textContent = name;
    this.picName.title = `${name} (${p.width} x ${p.height} pixels)`;
    if (this.keep.value) this.followRatio();
    this.dlg._changed('image');
  }

  /** A new first face: the decal goes where it was clicked. */
  facesChanged() {
    const first = this.faces.items[0];
    const key = first ? `${first.bodyId}:${first.i}` : null;
    if (first && Array.isArray(first.p)) this.at = first.p.slice();
    else if (key !== this._atFace) this.at = null;   // another face, no point clicked: its middle (see showDecal)
    this._atFace = key;
    this._sig = null;
  }

  /** The first face's signature in the state the decal is built on (asked of the kernel once per face). */
  async sigOf(it) {
    const key = `${it.bodyId}:${it.i}:${this.index()}`;
    if (this._sig?.key === key) return this._sig.sig;
    const topo = await this.app.kernel.call('topoSigs', { index: this.index() - 1, bodyId: it.bodyId });
    const sig = topo.faces[it.i];
    this._sig = { key, sig };
    return sig;
  }

  place() {
    if (![this.w, this.hgt, this.u, this.v, this.rot, this.opacity].every((x) => x.ok)) return null;
    return { u: this.u.value, v: this.v.value, w: this.w.value, h: this.hgt.value, rot: (this.rot.value * Math.PI) / 180, flip: this.flip.value, opacity: Math.max(0, Math.min(1, this.opacity.value)) };
  }

  problem() {
    if (!this.w) return null;
    if (this.w.ok && !(this.w.value > 0)) return 'Width: more than zero';
    if (this.hgt.ok && !(this.hgt.value > 0)) return 'Height: more than zero';
    if (this.opacity.ok && !(this.opacity.value >= 0 && this.opacity.value <= 1)) return 'Opacity: 0 (see-through) to 1';
    return null;
  }

  docForm() {
    if (!this.pic?.url || !this.faces.items.length || this.problem()) return null;
    const pl = this.place();
    if (!pl) return null;
    return {
      id: this.editing?.id || '__preview', type: 'decal', name: 'Decal', faces: quickRefs(this.faces.items), at: this.at || [0, 0, 0],
      wParam: pl.w, hParam: pl.h, uParam: pl.u, vParam: pl.v, rotParam: this.rot.value, opacityParam: pl.opacity,
      chain: this.chain.value, flip: this.flip.value,
    };
  }

  changed(id) {
    super.changed(id);
    if (!this.dlg) return;
    const p = this.problem();
    if (p) this.dlg.message(p, 'error');
    this.showDecal().catch((e) => console.warn('[decal] preview', e));
  }

  /** The decal as the dialog has it, drawn on the face (and the handles on it). */
  async showDecal() {
    const tok = (this._show = (this._show || 0) + 1);
    const it = this.faces.items[0];
    const pl = this.place();
    if (!it || !this.pic?.url || !pl || this.problem()) { await this.app.decals.preview(null); this.dropHandles(); return; }
    let sig;
    try { sig = await this.sigOf(it); } catch { sig = null; }
    if (tok !== this._show) return;
    if (!this.at && sig?.c) this.at = sig.c.slice();
    if (!sig || !DECAL_SURFACES.has(sig.t)) {
      this.dlg.message('A decal goes on a flat face or a round one (a cylinder): pick one of those first', 'error');
      await this.app.decals.preview(null);
      this.dropHandles();
      return;
    }
    const asset = this.previewAsset();
    const f = { id: this.editing?.id || '__preview', asset, at: this.at, chain: this.chain.value, ac: sig.c };
    const faces = this.faces.items.filter((x) => x.bodyId === it.bodyId).map((x) => x.i);
    await this.app.decals.preview({ f, bodyId: it.bodyId, faces, sig, place: pl, at: this.at });
    if (tok !== this._show) return;
    this.frame = decalFrame(sig, this.at);
    this.syncHandles(pl);
  }

  /** The picture as a preview asset (kept in the design's assets only on OK; previews share it by its key). */
  previewAsset() {
    const doc = this.app.doc;
    if (!this._pa || this._pa.url !== this.pic.url) this._pa = { url: this.pic.url, key: doc.putAsset(this.pic.url) };
    return this._pa.key;
  }

  // ------------------------------------------------------------------ the handles
  syncHandles(pl) {
    const fr = this.frame;
    if (!fr) return;
    const c = framePoint(fr, pl, 0.5, 0.5);
    const frame = { o: c, x: fr.right, y: fr.up, z: fr.n };
    if (!this.mover) {
      this.mover = new TriadManip(this.app, {
        frame, parts: { arrows: [0, 1], planes: [2], rings: [2], center: false },
        onStart: () => { this.drag0 = { u: this.u.value, v: this.v.value, rot: this.rot.value }; },
        onDrag: (hd, v, info) => this.dragMove(hd, v, info),
        onEnd: () => { this.drag0 = null; },
      });
      this.manips.push(this.mover);
    } else this.mover.set(frame);
    const ca = Math.cos(pl.rot), sa = Math.sin(pl.rot);
    const dir = fr.right.map((x, k) => x * ca + fr.up[k] * sa);
    if (!this.sizer) {
      this.sizer = new ArrowManip(this.app, {
        origin: c, dir, value: pl.w / 2, // the handle colour, as the other size arrows
        onDrag: (val) => { if (val > 0.01) { this.w.expr = this.app.fmtLen(snap(val * 2, LEN_STEP)); if (this.keep.value) this.followRatio(); this.changed('w'); } },
      });
      this.manips.push(this.sizer);
    } else if (!this.sizer.dragging) this.sizer.set(pl.w / 2, c, dir);
  }
  dropHandles() {
    for (const m of [this.mover, this.sizer]) if (m) m.dispose();
    this.manips = this.manips.filter((m) => m !== this.mover && m !== this.sizer);
    this.mover = this.sizer = null;
  }

  dragMove(hd, v, info) {
    const s = this.drag0;
    if (!s) return;
    if (hd.kind === 'ring') {
      this.rot.expr = `${info?.shift ? Math.round((s.rot + v[0]) * 10) / 10 : Math.round(s.rot + v[0])} deg`;
    } else {
      const step = info?.shift ? 0 : LEN_STEP;
      const along = hd.kind === 'axis' ? (hd.axes[0] === 0 ? [v[0], 0] : [0, v[0]]) : [v[0], v[1]];
      this.u.expr = this.app.fmtLen(snap(s.u + along[0], step));
      this.v.expr = this.app.fmtLen(snap(s.v + along[1], step));
    }
    this.changed('u');
  }

  // ------------------------------------------------------------------ OK
  async fill(f, doc, editing) {
    const p = this.problem();
    if (p) throw inputError(p);
    if (!this.pic?.url) throw inputError('Picture: choose the picture first (Choose Picture…)');
    if (!this.faces.items.length) throw inputError('Faces: select the face the decal goes on');
    const it = this.faces.items[0];
    const sig = await this.sigOf(it);
    // a face given without a point (the tool, a pick by the browser): its middle
    if (!this.at && sig?.c) this.at = sig.c.slice();
    if (!this.at) throw inputError('Faces: click the face where the decal goes');
    if (!sig || !DECAL_SURFACES.has(sig.t)) throw inputError('A decal goes on a flat face or a round one (a cylinder): pick one of those first');
    f.faces = await this.refs(this.faces.items);
    f.at = this.at.slice();
    f.ac = sig.c.slice();
    f.asset = doc.putAsset(this.pic.url);
    f.fileName = this.pic.name;
    f.imgW = this.pic.w; f.imgH = this.pic.h;
    f.chain = !!this.chain.value;
    f.flip = !!this.flip.value;
    f.keepRatio = !!this.keep.value;
    this.param(f, doc, 'wParam', this.w, 'length', 'Decal width');
    this.param(f, doc, 'hParam', this.hgt, 'length', 'Decal height');
    this.param(f, doc, 'uParam', this.u, 'length', 'Decal offset X');
    this.param(f, doc, 'vParam', this.v, 'length', 'Decal offset Y');
    this.param(f, doc, 'rotParam', this.rot, 'angle', 'Decal rotation');
    this.param(f, doc, 'opacityParam', this.opacity, 'scalar', 'Decal opacity');
    if (!editing) f.hidden = false;
  }

  cleanup() {
    this.app.decals?.preview(null);
    this.dropHandles();
    super.cleanup();
    this.app.decals?.schedule();
  }
}
