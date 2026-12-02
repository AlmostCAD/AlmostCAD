// In-canvas Render (R3 of the render plan; RENDER > IN-CANVAS RENDER > In-canvas Render): RENDER's view path
// traced on the graphics card over the canvas - light bouncing between the parts, true reflections, soft shadows -
// refining sample by sample while nothing changes, and denoised (Open Image Denoise) when it reaches its samples. A
// change starts it over: the view turned or zoomed (a quick low-resolution picture while it moves), the design, an
// appearance, a part shown or hidden, the exploded view, Scene Settings, the window's size.
//
// The GPU side (three/webgpu, three-gpu-pathtracer, oidn-webgpu: src/render/gpu/session.js) is a bundle of its own,
// dist/render-gpu.js, loaded the first time it is used; nothing crosses but plain data (src/render/scene.js's copy of the
// design: metres, Y up). The picture is its own canvas laid over the viewport's (which goes see-through: picking and
// the view's mouse work on as before, through it).
//
//   app.inCanvas.on                 rendering (or starting)
//   app.inCanvas.start() / stop() / toggle()
//   app.inCanvas.setQuality(id)     'draft' | 'good' | 'final' (prefs.inCanvasQuality): the samples it stops at
//   app.inCanvas.setPaused(p)       hold the picture as it is (Resume carries on)
//   app.inCanvas.status()           { on, state, samples, max, seconds, denoised, size, adapter, problem }
//   app.inCanvas.picture(opts)      the picture now as PNG / JPG bytes (Capture Image while it renders)
import { h, toast, iconEl } from '../ui/dom.js';
import { itemsFromViewport, cameraFromViewport } from './fromViewport.js';
import { buildSceneData, cameraToRender } from './scene.js';
import { RECIPES, generateNormalized } from './envgen.js';
import { builtinEnvironment } from './environments.js';
// --- 0.113.0 c115r --- scene lights, decals and depth of field in the tracer
import { toRenderPoint } from './scene.js';
import { dofFor } from './sceneSettings.js';

export const QUALITIES = Object.freeze([
  { id: 'draft', label: 'Draft', samples: 64 },
  { id: 'good', label: 'Good', samples: 256 },
  { id: 'final', label: 'Final', samples: 1024 },
]);
const qualityOf = (id) => QUALITIES.find((q) => q.id === id) || QUALITIES[1];
const MAX_SIDE = 1920;         // the picture's longest side (pixels): more is slower to fill in than it is sharper
const REBUILD_MS = 250;        // a burst of changes (a slider dragged, a rebuild's events) builds the scene once
const COUNT_MS = 400;          // how often the samples are read back for the bar (it costs a GPU read)
const GROUND = '#9a9ea3';      // the floor under an environment background (the tracer has no shadow catcher)
const METRES_PER_INCH = 0.0254;

/** Seconds as the bar shows them: 0:07, 1:32. */
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The picture's size for a canvas of w x h CSS pixels: never more than MAX_SIDE on its longest side. */
export function pictureSize(w, h, max = MAX_SIDE) {
  const W = Math.max(16, Math.round(w)), H = Math.max(16, Math.round(h));
  const k = Math.min(1, max / Math.max(W, H));
  return { width: Math.max(16, Math.round(W * k)), height: Math.max(16, Math.round(H * k)) };
}

/** The bar's words for a status: "Rendering 37 of 256 samples · 0:14", "Done: 256 samples · 1:02 · denoised". */
export function statusText(st) {
  if (st.problem) return st.problem;
  if (st.state === 'starting') return 'Starting the in-canvas render…';
  if (st.state === 'building') return 'Getting the scene ready…';
  const n = Math.min(st.samples, st.max);
  const t = clock(st.seconds);
  if (st.state === 'paused') return `Paused at ${n} of ${st.max} samples · ${t}`;
  if (st.state === 'done') return `Done: ${st.max} samples · ${t}${st.denoised ? ' · denoised' : ''}`;
  if (st.state === 'denoising') return `Denoising · ${st.max} samples · ${t}`;
  return `Rendering ${n} of ${st.max} samples · ${t}`;
}

export class InCanvasRender {
  constructor(app) {
    this.app = app;
    this.on = false;
    this.state = 'off';          // off | starting | building | rendering | denoising | done | paused
    this.paused = false;
    this.problem = null;
    this.session = null;
    this.gpu = null;             // the GPU bundle's exports, once loaded
    this.probe = null;
    this.canvas = null;
    this.bar = null;
    this.offs = [];
    this.envKey = null;
    this.envImages = new Map();  // recipe key -> envgen image (the tracer's own size)
    this.noDenoiser = false;     // the denoiser lost this card's device once: left out until AlmostCAD starts again
    this.samples = 0;
    this.denoised = false;
    this.t0 = 0;
    this.raf = 0;
    this.rebuildTimer = 0;
    this.lastCount = 0;
    this.sceneKey = '';
  }

  quality() { return qualityOf(this.app.prefs.inCanvasQuality); }

  status() {
    return {
      on: this.on, state: this.state, samples: this.samples, max: this.quality().samples,
      seconds: this.t0 ? (performance.now() - this.t0) / 1000 : 0, denoised: this.denoised,
      size: this.session ? { width: this.session.width, height: this.session.height } : null,
      adapter: this.probe?.adapter || null, problem: this.problem,
    };
  }

  async toggle() { if (this.on) this.stop(); else await this.start(); }

  /** Start: the GPU found, the tracer made, the scene built, the canvas laid over the view. Resolves true when it runs. */
  async start() {
    const app = this.app;
    if (this.on) return true;
    if (!app.renderWs?.active) throw new Error('In-canvas Render works in the RENDER workspace');
    this.on = true;
    this.problem = null;
    this.state = 'starting';
    this.mount();
    this.refresh();
    try {
      if (!this.gpu) this.gpu = await import(/* the GPU bundle, beside app.js */ new URL('render-gpu.js', location.href).href);
      if (!this.on) return false;
      // (a software adapter only for the tests: a PC with a graphics card uses that)
      const allowFallback = !!globalThis.__JDCAD_RENDER_FALLBACK__;
      this.probe = await this.gpu.probeGPU({ allowFallback });
      if (!this.probe.ok) throw Object.assign(new Error(this.probeMessage(this.probe)), { quiet: true });
      if (!this.on) return false;
      const { width, height } = this.size();
      this.session = await this.gpu.RenderSession.create({
        canvas: this.canvas, width, height, probe: this.probe, toneMapping: 'neutral',
        onDeviceLost: (info) => this.lost(info),
      });
      if (!this.on) { this.disposeSession(); return false; }
      this.session.interactive();
      this.session.setMaxSamples(this.quality().samples);
      // (the denoiser left out after it lost this card's device once: see lost())
      if (!this.noDenoiser) {
        try { this.session.setDenoiser({ aux: new URL('oidn/rt_hdr_alb_nrm.tza', location.href).href, color: new URL('oidn/rt_hdr.tza', location.href).href }); } catch (e) { console.warn('[in-canvas] no denoiser', e); }
      }
      this.listen();
      await this.build();
      app.ui.canvasWrap.classList.add('ic-on');
      this.loop();
      app.emit('inCanvas', this.status());
      return true;
    } catch (e) {
      if (!e.quiet) console.error('[in-canvas]', e);
      const msg = e.quiet ? e.message : `In-canvas Render could not start: ${e.message || e}`;
      this.stop();
      toast(msg, 'warn', 7000);
      this.problem = msg;
      app.emit('inCanvas', this.status());
      return false;
    }
  }

  /** Stop: the tracer freed, the canvas taken away, the view as it was. */
  stop() {
    const app = this.app;
    const was = this.on;
    this.on = false;
    this.state = 'off';
    this.paused = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.rebuildTimer);
    for (const off of this.offs.splice(0)) { try { off(); } catch { /* gone */ } }
    this.disposeSession();
    this.canvas?.remove();
    this.canvas = null;
    this.bar?.remove();
    this.bar = null;
    app.ui.canvasWrap.classList.remove('ic-on', 'ic-cmd');
    this.samples = 0;
    this.denoised = false;
    this.t0 = 0;
    this.sceneKey = '';
    app.vp?.requestRender();
    if (was) app.emit('inCanvas', this.status());
    app.refreshToolbarState?.();
  }

  disposeSession() {
    try { this.session?.dispose(); } catch { /* the device may be gone */ }
    this.session = null;
  }

  probeMessage(p) {
    const name = p.adapter?.description || p.adapter?.vendor || '';
    if (p.reason === 'no-webgpu') return 'In-canvas Render needs WebGPU, which this copy of AlmostCAD cannot use here. Capture Image still saves the picture RENDER shows.';
    if (p.reason === 'fallback-adapter') return `In-canvas Render needs a graphics card: this PC offers only a software one${name ? ` (${name})` : ''}.`;
    return `In-canvas Render found no graphics card it can use (${p.reason || 'no adapter'}).`;
  }

  lost(info) {
    if (!this.on) return;
    // lost while the denoiser ran: this card cannot run it, so the next start finishes without it (until AlmostCAD starts
    // again) and says so
    const denoising = this.state === 'denoising' || !!this.session?.denoiser?.running;
    if (denoising) this.noDenoiser = true;
    const why = info?.message ? ` (${info.message})` : '';
    const msg = denoising
      ? `The graphics card stopped the in-canvas render while it was denoising${why}. Turn In-canvas Render on again: it will finish without the denoiser.`
      : `The graphics card stopped the in-canvas render${why}. Turn In-canvas Render on again to carry on.`;
    this.stop();
    this.problem = msg;
    toast(msg, 'warn', 8000);
    this.app.emit('inCanvas', this.status());
  }

  // ------------------------------------------------------------------ on the canvas
  mount() {
    const wrap = this.app.ui.canvasWrap;
    if (!this.canvas) {
      this.canvas = h('canvas', { class: 'ic-canvas', 'aria-hidden': 'true' });
      wrap.append(this.canvas);
    }
    if (!this.bar) {
      this.bar = h('div', { class: 'ic-bar' });
      wrap.append(this.bar);
    }
  }

  /** The picture's size: the canvas's, capped (CSS pixels: the tracer fills in a 4K screen's pixels no sharper). */
  size() {
    const vp = this.app.vp;
    return pictureSize(vp.width || this.app.ui.canvasWrap.clientWidth, vp.height || this.app.ui.canvasWrap.clientHeight);
  }

  /** The bar at the top of the picture: how far it is, Pause / Resume, the quality, Stop. */
  refresh() {
    if (!this.bar) return;
    const st = this.status();
    const q = this.quality();
    this.bar.textContent = '';
    const dot = h('span', { class: `ic-dot ${st.state}` });
    const text = h('span', { class: 'ic-text' }, statusText(st));
    const busy = ['rendering', 'denoising', 'building', 'starting'].includes(st.state);
    const pause = h('button', { class: 'ic-btn', title: this.paused ? 'Carry on rendering' : 'Hold the picture as it is', disabled: !this.session || st.state === 'done' }, this.paused ? 'Resume' : 'Pause');
    pause.onclick = () => this.setPaused(!this.paused);
    const sel = h('select', { class: 'ic-q', title: 'How far it renders before it stops and denoises' },
      ...QUALITIES.map((x) => h('option', { value: x.id, ...(x.id === q.id ? { selected: true } : {}) }, `${x.label} (${x.samples})`)));
    sel.onchange = () => this.setQuality(sel.value);
    const stop = h('button', { class: 'ic-btn ic-x', title: 'Stop the in-canvas render' }, iconEl('close', 'ic-xi'));
    stop.onclick = () => { this.stop(); this.app.refreshToolbarState?.(); };
    this.bar.append(dot, text, pause, sel, stop);
    this.bar.classList.toggle('busy', busy);
  }

  setQuality(id) {
    const q = qualityOf(id);
    this.app.prefs.inCanvasQuality = q.id;
    this.app.savePrefs?.();
    if (this.session) {
      this.session.setMaxSamples(q.samples);
      this.denoised = false;
      // fewer samples than it has: done at once (the denoiser runs on what is there); more: it carries on
      if (this.state === 'done' || this.state === 'denoising') this.state = 'rendering';
      this.loop();
    }
    this.refresh();
    this.app.emit('inCanvas', this.status());
  }

  setPaused(p) {
    this.paused = !!p;
    if (this.session) this.session.tracer.pause = this.paused;
    if (this.on && this.state !== 'done') this.state = this.paused ? 'paused' : 'rendering';
    if (!this.paused) this.loop();
    this.refresh();
    this.app.emit('inCanvas', this.status());
  }

  // ------------------------------------------------------------------ what it shows
  /** Start over after a change: the counts back to zero, the loop running. */
  restart() {
    if (!this.session) return;
    // a change starts the picture over (held or not)
    this.paused = false;
    this.session.tracer.pause = false;
    this.samples = 0;
    this.denoised = false;
    this.t0 = performance.now();
    if (this.state !== 'building') this.state = 'rendering';
    this.loop();
  }

  listen() {
    const app = this.app, vp = app.vp;
    const on = (src, ev, fn) => this.offs.push(src.on(ev, fn));
    // the view moved: the same scene through the new camera
    on(vp, 'view', () => this.viewMoved());
    // anything that can change what is shown: build the scene again (once for a burst of events)
    for (const ev of ['display', 'regen', 'scene', 'faceAppearances', 'appearancePreview', 'explode', 'docLoaded', 'visibility', 'lights', 'decals']) on(app, ev, () => this.changed());
    // leaving RENDER (or a design closed) stops it
    on(app, 'workspace', () => { if (!app.renderWs?.active) this.stop(); });
    // a command open (Move/Copy, Appearance): the view shows again with its handles; closed: the picture carries on
    on(app, 'command', () => this.commandChanged());
    const ro = new ResizeObserver(() => this.resized());
    ro.observe(app.ui.canvasWrap);
    this.offs.push(() => ro.disconnect());
  }

  /** A command open hides the picture so the view's handles show (Capture Image, which saves the picture, does not). */
  commandHides() { const c = this.app.command; return !!c && c.id !== 'render.capture'; }

  commandChanged() {
    const open = this.commandHides();
    this.app.ui.canvasWrap.classList.toggle('ic-cmd', open);
    if (!open) this.changed();
  }

  viewMoved() {
    if (!this.session || this.state === 'building') return;
    try {
      this.session.setCamera(cameraToRender(cameraFromViewport(this.app.vp)), dofFor(this.app.renderWs.scene()));
      this.restart();
    } catch (e) { console.warn('[in-canvas] camera', e); }
  }

  resized() {
    if (!this.session) return;
    const { width, height } = this.size();
    if (width === this.session.width && height === this.session.height) return;
    this.session.setSize(width, height);
    this.viewMoved();
  }

  changed() {
    if (!this.session) return;
    clearTimeout(this.rebuildTimer);
    this.rebuildTimer = setTimeout(() => { this.build().catch((e) => console.warn('[in-canvas] build', e)); }, REBUILD_MS);
  }

  /** The tracer's environment for the scene's look: a file's picture as RENDER read it, a recipe drawn at the tracer's size. */
  environmentOf(look) {
    if (look.envImage) return { key: `file:${look.environment}`, image: look.envImage, dome: 1 };
    const b = builtinEnvironment(look.environment);
    const key = RECIPES[look.environment] ? look.environment : (b?.recipe && RECIPES[b.recipe] ? b.recipe : 'photoBooth');
    let image = this.envImages.get(key);
    if (!image) {
      image = generateNormalized(RECIPES[key], 2048, 1024);
      this.envImages.clear();
      this.envImages.set(key, image);
    }
    return { key, image, dome: RECIPES[key].dome ?? 1 };
  }

  /** The scene as RENDER shows it now, handed to the tracer (skipped when nothing in it changed). */
  async build() {
    if (!this.session || !this.on) return;
    const app = this.app, vp = app.vp, ws = app.renderWs;
    const look = ws.look();
    const scene = ws.scene();
    const items = itemsFromViewport(vp, {
      appearanceOf: (b) => app.appearanceRecord?.(app.appearanceShown?.(b.id)) || null,
      recordOf: (id) => app.appearanceRecord?.(id) || null,
    });
    // (0.113.0 c115r) the decals (their pictures), the scene lights, depth of field
    items.push(...(app.decals?.renderItems() || []));
    const textures = (await app.decals?.renderTextures()) || [];
    if (!this.session || !this.on) return;
    const lights = app.lights?.renderData((p) => toRenderPoint(p)) || [];
    const dof = dofFor(scene);
    const env = this.environmentOf(look);
    const sc = look.scene || {};
    const light = Math.max(0, sc.light ?? 1);
    const bg = look.effects?.environmentDome ? 'environment' : null;
    const ground = look.effects?.groundShadow
      ? { color: bg ? GROUND : scene.color, roughness: 0.8, gap: -(sc.groundOffset || 0) * METRES_PER_INCH }
      : null;
    const key = sceneKey(items, { env: env.key, light, rot: sc.rotation || 0, bg, ground, exposure: sc.exposure, lights, dof, tex: textures.map((t) => t.id) });
    this.session.setExposure(sc.exposure ?? 1);
    if (key === this.sceneKey && this.envKey === env.key) { this.viewMoved(); return; }
    this.state = 'building';
    this.refresh();
    // a frame for the bar to show "Getting the scene ready" before the build holds the page
    await new Promise((r) => requestAnimationFrame(() => r()));
    if (!this.session || !this.on) return;
    const data = buildSceneData({ items, camera: cameraFromViewport(vp), lights, textures });
    this.session.setScene(data, {
      environment: this.envKey === env.key ? null : env.image,
      envIntensity: light, backgroundIntensity: env.dome * light, rotation: sc.rotation || 0,
      background: bg, ground, dof,
    });
    this.envKey = env.key;
    this.sceneKey = key;
    this.stats = data.stats;
    this.state = this.paused ? 'paused' : 'rendering';
    this.restart();
    this.app.emit('inCanvas', this.status());
  }

  // ------------------------------------------------------------------ the loop
  loop() {
    if (this.raf || !this.on) return;
    const step = async () => {
      this.raf = 0;
      const s = this.session;
      if (!s || !this.on) return;
      if (this.state === 'building') { this.raf = requestAnimationFrame(step); return; }
      // a command open: the view is shown; the picture waits (the command's end builds it again)
      if (this.commandHides()) return;
      if (!this.t0) this.t0 = performance.now();
      try { s.sample(); } catch (e) { console.warn('[in-canvas] sample', e); }
      const now = performance.now();
      if (now - this.lastCount > COUNT_MS) {
        this.lastCount = now;
        try {
          const c = await s.counts();
          if (this.session !== s) return;
          this.samples = Math.round(c.min);
        } catch { /* a reset came in between */ }
        const max = this.quality().samples;
        const den = s.denoiser;
        if (this.samples >= max) {
          if (den && !den.complete) this.state = 'denoising';
          else { this.state = 'done'; this.denoised = !!den?.complete; }
        } else if (!this.paused) this.state = 'rendering';
        this.refresh();
        this.app.emit('inCanvas', this.status());
      }
      // done (denoised, or nothing to denoise): shown once more, then the card rests until something changes
      if (this.state === 'done') { try { s.sample(); } catch { /* gone */ } return; }
      if (this.paused) return;
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------ Capture Image
  /** The size Capture Image saves while it renders: the Aspect Ratio frame's part of the picture, in its pixels. */
  pictureFrame() {
    if (!this.session) return null;
    const ws = this.app.renderWs, vp = this.app.vp;
    const k = this.session.width / Math.max(1, vp.width || this.session.width);
    const f = ws.frame();
    const x = Math.max(0, Math.round(f.x * k)), y = Math.max(0, Math.round(f.y * k));
    return { x, y, w: Math.min(this.session.width - x, Math.round(f.w * k)), h: Math.min(this.session.height - y, Math.round(f.h * k)) };
  }

  /**
   * The picture as it is now (Capture Image while it renders): PNG or JPG bytes of the Aspect Ratio frame's part, at the
   * render's own size. transparent (PNG): the background left out; else the scene's solid colour is laid in behind.
   */
  async picture({ format = 'png', transparent = false } = {}) {
    if (!this.session) throw new Error('The in-canvas render is not running');
    const c = this.session.snapshot();
    const fr = this.pictureFrame() || { x: 0, y: 0, w: c.width, h: c.height };
    const out = document.createElement('canvas');
    out.width = fr.w; out.height = fr.h;
    const g = out.getContext('2d');
    const s = this.app.renderWs.scene();
    if (format === 'jpg' || !transparent) {
      // no see-through: what the canvas shows behind the render (the solid colour) is laid in
      g.fillStyle = s.background === 'color' ? s.color : '#000';
      g.fillRect(0, 0, fr.w, fr.h);
    }
    g.drawImage(c, fr.x, fr.y, fr.w, fr.h, 0, 0, fr.w, fr.h);
    const blob = await new Promise((r) => out.toBlob(r, format === 'jpg' ? 'image/jpeg' : 'image/png', 0.92));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: fr.w, height: fr.h };
  }
}

/** What the tracer was given, in one string: the same items (meshes by identity, materials, places) and set-up = no rebuild. */
const ids = new WeakMap();
let seq = 0;
const idOf = (o) => { if (!o || typeof o !== 'object') return String(o); let v = ids.get(o); if (!v) { v = ++seq; ids.set(o, v); } return v; };
export function sceneKey(items, setup) {
  const parts = items.map((it) => `${it.id}|${idOf(it.mesh?.key ?? it.mesh)}|${(it.offset || []).join(',')}|${(it.matrix || []).join(',')}|${JSON.stringify(it.material)}`);
  return `${JSON.stringify(setup)}#${parts.join(';')}`;
}
