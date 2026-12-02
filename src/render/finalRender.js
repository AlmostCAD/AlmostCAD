// Render (RENDER > RENDER > Render): the scene path traced at a set size to a set quality (samples) or for a set time, as
// a local render queued behind the others, each with its progress and Cancel; the finished picture (PNG or JPG) goes into
// the design's Render Gallery (src/ui/renderGallery.js). The scene is taken when the render is queued (the design, the
// view, the scene, the lights, the decals): changing the design afterwards does not change a render waiting its turn.
//
//   app.renderQueue.add(plan, {name}) -> job     planJob (renderJobs.js) checked the plan
//   app.renderQueue.cancel(id) / jobs / gallery() / galleryPicture(id) / deleteRender(id)
//   events: 'renderJobs' (a job's progress), 'renderGallery' (the gallery changed)
import { itemsFromViewport, cameraFromViewport } from './fromViewport.js';
import { buildSceneData, toRenderPoint } from './scene.js';
import * as S from './sceneSettings.js';
import { cleanRenders, nextRenderName, toBase64, fromBase64, GALLERY_KEEP } from './renderJobs.js';
import { uid } from '../core/events.js';
import { toast } from '../ui/dom.js';

const COUNT_MS = 500;
const GROUND = '#9a9ea3';
const METRES_PER_INCH = 0.0254;
const THUMB = 176;

export class RenderQueue {
  constructor(app) {
    this.app = app;
    this.jobs = [];          // {id, name, plan, state, samples, max, seconds, elapsed, problem, scene (taken), …}
    this.running = null;
    app.on('docLoaded', () => app.emit('renderGallery'));
  }

  // ------------------------------------------------------------------ the gallery (kept with the design)
  gallery() {
    const doc = this.app.doc;
    return cleanRenders(doc.renders, (k) => doc.assets.has(k));
  }
  /** A render's picture: {bytes, mime}. */
  galleryPicture(id) {
    const r = this.gallery().find((x) => x.id === id || x.name === id);
    if (!r) throw new Error(`There is no render "${id}" in this design's gallery`);
    return { record: r, bytes: fromBase64(this.app.doc.asset(r.asset)), mime: r.format === 'jpg' ? 'image/jpeg' : 'image/png' };
  }
  /** Delete a render from the gallery (the design changes: saved without it). */
  deleteRender(id) {
    const doc = this.app.doc;
    const r = this.gallery().find((x) => x.id === id || x.name === id);
    if (!r) throw new Error(`There is no render "${id}" in this design's gallery`);
    doc.renders = doc.renders.filter((x) => x.id !== r.id);
    if (!doc.renders.some((x) => x.asset === r.asset)) doc.assets.delete(r.asset);
    doc.touch('Delete render');
    this.app.emit('renderGallery');
    return r;
  }
  rename(id, name) {
    const doc = this.app.doc;
    const n = String(name ?? '').trim();
    if (!n) throw new Error('Name: a name');
    const r = doc.renders.find((x) => x.id === id);
    if (!r) throw new Error(`There is no render "${id}"`);
    if (doc.renders.some((x) => x !== r && x.name === n)) throw new Error(`Name: "${n}" names another render`);
    r.name = n.slice(0, 80);
    doc.touch('Rename render');
    this.app.emit('renderGallery');
  }

  // ------------------------------------------------------------------ the queue
  /** Queue a render of the scene as it is now. */
  async add(plan, { name = null } = {}) {
    const app = this.app;
    if (!app.renderWs?.active) throw new Error('Render works in the RENDER workspace');
    // (0.118.0) a PC whose graphics card cannot path-trace is told now, not by a queued render that fails later
    const probe = await this.probeGpu();
    if (!probe.ok) throw Object.assign(new Error(this.app.inCanvas.probeMessage(probe).replace('In-canvas Render', 'Render')), { noGpu: true });
    const taken = await this.takeScene(plan);
    const used = [...this.gallery(), ...this.jobs.filter((j) => !['done', 'cancelled', 'failed'].includes(j.state))];
    const job = {
      id: uid('render').replace(/[^A-Za-z0-9_-]/g, ''), name: name || nextRenderName(used), plan, state: 'queued',
      samples: 0, max: plan.samples, seconds: plan.seconds, elapsed: 0, problem: null, taken, queuedAt: Date.now(),
      doc: app.doc,
    };
    this.jobs.push(job);
    this.places();
    this.changed(job);
    this.next();
    return job;
  }

  cancel(id) {
    const j = this.jobs.find((x) => x.id === id || x.name === id);
    if (!j) throw new Error(`There is no render "${id}" in the queue`);
    if (['done', 'cancelled', 'failed'].includes(j.state)) return j;
    j.cancelled = true;
    if (j !== this.running) { j.state = 'cancelled'; this.places(); this.changed(j); }
    return j;
  }
  /** Finished, cancelled and failed renders leave the list. */
  clearFinished() {
    this.jobs = this.jobs.filter((j) => !['done', 'cancelled', 'failed'].includes(j.state));
    this.app.emit('renderJobs', null);
  }
  active() { return this.jobs.filter((j) => !['done', 'cancelled', 'failed'].includes(j.state)); }

  /** (0.118.0) What the graphics card offers for Render (WebGPU), asked once: {ok, reason, adapter}. */
  async probeGpu() {
    if (this._probe) return this._probe;
    const ic = this.app.inCanvas;
    if (!ic.gpu) ic.gpu = await import(/* the GPU bundle, beside app.js */ new URL('render-gpu.js', location.href).href);
    const p = await ic.gpu.probeGPU({ allowFallback: !!globalThis.__JDCAD_RENDER_FALLBACK__ });
    if (p.ok) this._probe = p; // a card that is not there now may be after a driver update: asked again next time
    return p;
  }

  places() {
    let k = 0;
    for (const j of this.jobs) if (j.state === 'queued') j.place = ++k + (this.running ? 1 : 0);
  }
  changed(job) { this.app.emit('renderJobs', job); }

  /** Everything the render needs, copied now: the scene data, the environment, the camera at the picture's proportions. */
  async takeScene(plan) {
    const app = this.app, vp = app.vp, ws = app.renderWs;
    await ws.settled();
    const look = ws.look();
    const scene = ws.scene();
    const items = itemsFromViewport(vp, {
      appearanceOf: (b) => app.appearanceRecord?.(app.appearanceShown?.(b.id)) || null,
      recordOf: (id) => app.appearanceRecord?.(id) || null,
    });
    items.push(...(app.decals?.renderItems() || []));
    const textures = (await app.decals?.renderTextures()) || [];
    const lights = app.lights?.renderData((p) => toRenderPoint(p)) || [];
    const cam = cameraFromViewport(vp);
    // the picture's camera: the lens's own field of view (as Capture Image), at the picture's proportions
    if (cam.type === 'perspective') { cam.fov = S.lensFov(scene.focalLength); cam.aspect = plan.w / plan.h; }
    const data = buildSceneData({ items, camera: cam, lights, textures });
    const env = app.inCanvas.environmentOf(look);
    const sc = look.scene || {};
    const light = Math.max(0, sc.light ?? 1);
    const bg = look.effects?.environmentDome ? 'environment' : null;
    const ground = look.effects?.groundShadow ? { color: bg ? GROUND : scene.color, roughness: 0.8, gap: -(sc.groundOffset || 0) * METRES_PER_INCH } : null;
    return {
      data, env, ground, bg, exposure: sc.exposure ?? 1, light, rotation: sc.rotation || 0, dof: S.dofFor(scene),
      solid: scene.background === 'color' ? scene.color : null,
    };
  }

  async next() {
    if (this.running) return;
    const job = this.jobs.find((j) => j.state === 'queued');
    if (!job) return;
    this.running = job;
    this.places();
    try { await this.run(job); } catch (e) {
      if (job.state !== 'cancelled') {
        job.state = 'failed';
        job.problem = e.quiet ? e.message : `The render could not finish: ${e.message || e}`;
        if (!e.quiet) console.error('[render]', e);
        toast(`${job.name}: ${job.problem}`, 'warn', 7000);
      }
    } finally {
      this.running = null;
      job.taken = null;
      this.places();
      this.changed(job);
      this.next();
    }
  }

  async run(job) {
    const app = this.app, ic = app.inCanvas;
    const t = job.taken, plan = job.plan;
    job.state = 'starting';
    this.changed(job);
    const probe = await this.probeGpu();
    if (!probe.ok) throw Object.assign(new Error(ic.probeMessage(probe).replace('In-canvas Render', 'Render')), { quiet: true });
    if (job.cancelled) { job.state = 'cancelled'; return; }
    const canvas = document.createElement('canvas');
    let lost = null;
    const s = await ic.gpu.RenderSession.create({ canvas, width: plan.w, height: plan.h, probe, toneMapping: 'neutral', onDeviceLost: (info) => { lost = info; } });
    try {
      s.setMaxSamples(plan.samples);
      if (plan.denoise && !ic.noDenoiser) {
        try { s.setDenoiser({ aux: new URL('oidn/rt_hdr_alb_nrm.tza', location.href).href, color: new URL('oidn/rt_hdr.tza', location.href).href }); } catch (e) { console.warn('[render] no denoiser', e); }
      }
      s.setScene(t.data, {
        environment: t.env.image, envIntensity: t.light, backgroundIntensity: t.env.dome * t.light, rotation: t.rotation,
        background: t.bg, ground: t.ground, dof: t.dof,
      });
      s.setExposure(t.exposure);
      job.state = 'rendering';
      const t0 = performance.now();
      let lastCount = 0, stopAt = null;
      this.changed(job);
      for (;;) {
        if (job.cancelled) { job.state = 'cancelled'; return; }
        if (lost) throw new Error(`the graphics card stopped it${lost.message ? ` (${lost.message})` : ''}`);
        s.sample();
        const now = performance.now();
        job.elapsed = (now - t0) / 1000;
        if (now - lastCount > COUNT_MS) {
          lastCount = now;
          try { const c = await s.counts(); job.samples = Math.round(c.min); } catch { /* a reset in between */ }
          // a time limit: what it has at the end is the picture (the denoiser runs on it)
          if (plan.seconds && job.elapsed >= plan.seconds && stopAt === null) { stopAt = Math.max(1, job.samples); s.setMaxSamples(stopAt); job.max = stopAt; }
          const max = stopAt ?? plan.samples;
          if (job.samples >= max) {
            const den = s.denoiser;
            if (den && !den.complete) job.state = 'denoising';
            else { job.denoised = !!den?.complete; break; }
          }
          this.changed(job);
        }
        await new Promise((r) => setTimeout(r, 0));
      }
      s.sample();
      const pic = s.snapshot();
      const bytes = await this.encode(pic, plan.format, t.solid);
      const thumb = this.thumb(pic, t.solid);
      if (job.cancelled) { job.state = 'cancelled'; return; }
      this.keep(job, bytes, thumb);
      job.state = 'done';
      toast(`${job.name} is done: it is in the Render Gallery`, 'ok', 3500);
    } finally {
      try { s.dispose(); } catch { /* gone */ }
    }
  }

  /** The finished picture as file bytes: PNG keeps the see-through background, JPG gets the solid colour (or white). */
  async encode(c, format, solid) {
    const out = document.createElement('canvas');
    out.width = c.width; out.height = c.height;
    const g = out.getContext('2d');
    if (format === 'jpg' || solid) { g.fillStyle = solid || '#ffffff'; g.fillRect(0, 0, out.width, out.height); }
    g.drawImage(c, 0, 0);
    const blob = await new Promise((r) => out.toBlob(r, format === 'jpg' ? 'image/jpeg' : 'image/png', 0.92));
    return new Uint8Array(await blob.arrayBuffer());
  }
  thumb(c, solid) {
    const k = THUMB / Math.max(c.width, c.height);
    const t = document.createElement('canvas');
    t.width = Math.max(1, Math.round(c.width * k)); t.height = Math.max(1, Math.round(c.height * k));
    const g = t.getContext('2d');
    g.fillStyle = solid || '#ffffff';
    g.fillRect(0, 0, t.width, t.height);
    g.drawImage(c, 0, 0, t.width, t.height);
    return t.toDataURL('image/jpeg', 0.8);
  }

  /** Into the design it was made from (still open: its tab may have changed meanwhile): the oldest past the limit go. */
  keep(job, bytes, thumb) {
    const doc = job.doc || this.app.doc;
    const asset = doc.putAsset(toBase64(bytes));
    doc.renders = [...(doc.renders || []), {
      id: job.id, name: job.name, at: new Date().toISOString(), w: job.plan.w, h: job.plan.h, format: job.plan.format,
      samples: job.samples, seconds: Math.round(job.elapsed), denoised: !!job.denoised, asset, thumb,
    }];
    while (doc.renders.length > GALLERY_KEEP) {
      const old = doc.renders.shift();
      if (!doc.renders.some((x) => x.asset === old.asset)) doc.assets.delete(old.asset);
    }
    doc.touch('Render');
    this.app.emit('renderGallery');
  }
}
