// GENERATIVE DESIGN > EXPLORE: the study's outcomes in one window — a gallery of pictures (each with its mass, least
// safety factor, stress, displacement, method, material and solve time) or a scatter plot of two of those numbers, with
// filters by method and material and a sort; the outcome picked turned in a view of its own with its iteration slider
// (the shape at each step of its run); two picked (Ctrl+click) side by side, turned together. The window draws with its
// own renderers, let go when it closes.
import * as THREE from 'three';
import { h, modal, toast, setFromToken, themeToken } from '../ui/dom.js';
import { COLORS } from '../view/viewport.js';
import { infoRows } from '../shop/panel.js';
import { fmtSf, fmtKsi, fmtIn, fmtMove } from '../sim/results.js';
import { gradeRow } from '../sim/solidRun.js';
import { METHODS } from '../sim/topo/mfg.js';
import { stepSurface, outcomeWarnings } from '../sim/topo/generative.js';
import { activeGen, methodWords } from './study.js';
import { outcomeName, fmtLbs, fmtSec } from './workspace.js';

const W = 300, H = 240, TW = 128, TH = 96;
/** The numbers an outcome is sorted and plotted by: key -> {label, of(rec), fmt, better: 'low' | 'high'}. */
export const MEASURES = Object.freeze({
  mass: { label: 'Mass', of: (r) => r.numbers?.mass, fmt: fmtLbs, better: 'low' },
  sf: { label: 'Safety factor', of: (r) => r.numbers?.leastSf, fmt: fmtSf, better: 'high' },
  stress: { label: 'Stress', of: (r) => r.numbers?.maxVm, fmt: fmtKsi, better: 'low' },
  move: { label: 'Displacement', of: (r) => r.numbers?.maxMove, fmt: fmtMove, better: 'low' },
  time: { label: 'Solve time', of: (r) => r.seconds, fmt: fmtSec, better: 'low' },
});

/** The outcome's facts as rows (the gallery's caption, the panel, the AI's list). */
export function outcomeFacts(rec, fmtLen = (v) => `${v} in`, st = null) {
  const n = rec.numbers || {};
  const method = st?.methods?.find((m) => m.id === rec.method);
  // (0.116.0 m116) an outcome that came apart says so and why, with no numbers; a safety factor asked and not reached
  // says why; the element size the check used (SIMULATION at that Element Size gives these numbers)
  const sfAsked = st?.objective?.kind === 'minMass' ? st.objective.sf : null;
  // (c1181s) an outcome that yields (SF under 1) or misses its mass target says so first
  const warn = outcomeWarnings(n, st?.objective);
  const yields = warn.find((w) => w.key === 'yields'), massOff = warn.find((w) => w.key === 'mass');
  const massAsked = n.massAsked ?? (st?.objective?.kind === 'maxStiffness' ? st.objective.mass : null);
  return [
    ...(n.failed ? [['Failed', n.failed, 'The outcome cannot carry the loads as made: it has no safety factor. Generate again with a higher safety factor or a finer resolution']] : []),
    ...(yields ? [['Yields', yields.words, 'A safety factor under 1: the largest stress is over the material\'s yield, so the part bends for good under the loads']] : []),
    ...(massOff ? [[`Target mass ${fmtLbs(massAsked)}`, `missed: ${massOff.words}`, 'Maximize Stiffness makes the stiffest shape at the mass asked: this one came out more than 10% off it']] : []),
    ['Mass', n.mass !== undefined ? fmtLbs(n.mass) : null],
    ['Safety factor', n.failed ? 'none (failed)' : n.leastSf !== undefined && n.leastSf !== null ? `${fmtSf(n.leastSf)}${n.estimated ? ' (estimated)' : ''}${yields ? ' (yields)' : ''}` : null, 'Yield over the largest von Mises stress, the outcome\'s shape studied again in every load case'],
    ...(n.joined?.length ? [['Joined', n.joined.join(', '), 'The run had not joined these preserve bodies to the supports yet: a member through the densest part of the field was added before the check (more steps let the run shape it)']] : []),
    ...(n.targetMissed ? [[`Target SF ${sfAsked ?? ''}`.trim(), `not reached: ${n.targetMissed}`, 'Minimize Mass looks for the least mass within 2% of the safety factor asked']] : []),
    ...(n.checkSize > 0 && !n.failed ? [['Checked on', `${fmtLen(n.checkSize)} elements${n.coarse?.size ? ` (SF ${fmtSf(n.coarse.leastSf)} on ${fmtLen(n.coarse.size)})` : ''}`, 'The element size of the outcome\'s static stress check: set it as the Element Size in SIMULATION\'s Mesh Settings to get the same numbers on the exported shape']] : []),
    ['Stress', n.maxVm ? fmtKsi(n.maxVm) : null, 'The largest von Mises stress'],
    ['Displacement', n.maxMove !== undefined && n.maxMove !== null ? fmtMove(n.maxMove) : null, 'The most it moves'],
    ['Method', method ? methodWords(method, fmtLen) : METHODS[rec.kind]?.label || rec.kind],
    ['Material', gradeRow(rec.material)?.name || rec.material],
    ['Solve time', fmtSec(rec.seconds || 0), `${rec.iterations} steps${rec.converged ? '' : ', stopped at the most steps'}`],
    ['Made for', rec.check?.ok === false ? `${METHODS[rec.kind]?.label}: ${rec.check.bad || 'some'} brick${rec.check.bad === 1 ? '' : 's'} off` : METHODS[rec.kind]?.label, 'The method\'s own check of the outcome (no overhang past the angle, no undercut, the same all through the plate)'],
  ];
}

/** Filter and sort outcome records. */
export function sortOutcomes(recs, { method = 'all', material = 'all', sort = 'mass' } = {}) {
  const m = MEASURES[sort] || MEASURES.mass;
  return recs.filter((r) => (method === 'all' || r.kind === method) && (material === 'all' || r.material === material))
    .sort((a, b) => { const x = m.of(a) ?? Infinity, y = m.of(b) ?? Infinity; return m.better === 'high' ? y - x : x - y; });
}

const fit = (geo) => { geo.computeBoundingBox(); const b = geo.boundingBox; return { c: b.getCenter(new THREE.Vector3()), d: b.getSize(new THREE.Vector3()).length() || 1 }; };
const meshOf = (surf, color) => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(surf.positions, 3));
  geo.setIndex(new THREE.BufferAttribute(surf.indices, 1));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
};
const sceneOf = () => { const s = new THREE.Scene(); s.add(new THREE.AmbientLight(0xffffff, 0.75)); const d = new THREE.DirectionalLight(0xffffff, 0.9); d.position.set(1, -1.5, 2); s.add(d); return s; };

/** Open Explore on the active study (an outcome picked when given). */
export async function openExplore(app, { outcome = null } = {}) {
  const ws = app.genWs, st = activeGen(app.doc.data);
  const fmtLen = (v) => app.fmtLen(v);
  const recs = st?.outcomes || [];
  if (!recs.length) { toast('No outcomes yet: DEFINE > GENERATE > Generate makes them', 'info'); return null; }
  for (const r of recs) { try { await ws.outcome(r); } catch (e) { toast(`${outcomeName(r)}: ${e.message}`, 'error'); } }
  const bg = setFromToken(new THREE.Color(), '--panel-solid');
  const steel = COLORS.simShape;
  // the pictures: one small renderer, each outcome drawn once from the same turn
  const thumbs = new Map();
  {
    const c = document.createElement('canvas');
    c.width = TW; c.height = TH;
    let r = null;
    try { r = new THREE.WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true }); } catch { r = null; }
    if (r) {
      r.setPixelRatio(1); r.setSize(TW, TH, false); r.setClearColor(bg, 1);
      const cam = new THREE.PerspectiveCamera(30, TW / TH, 0.01, 1e5);
      for (const rec of recs) {
        const o = ws.cache.get(rec.id);
        if (!o) continue;
        const sc = sceneOf(), m = meshOf(o.surface, steel);
        sc.add(m);
        const { c: ctr, d } = fit(m.geometry);
        cam.position.set(ctr.x + d * 0.9, ctr.y - d * 1.3, ctr.z + d * 0.9); cam.up.set(0, 0, 1); cam.lookAt(ctr); cam.near = d / 100; cam.far = d * 10; cam.updateProjectionMatrix();
        r.render(sc, cam);
        thumbs.set(rec.id, c.toDataURL('image/png'));
        m.geometry.dispose(); m.material.dispose();
      }
      r.dispose(); r.forceContextLoss?.();
    }
  }
  const methods = [...new Set(recs.map((r) => r.kind))], materials = [...new Set(recs.map((r) => r.material))];
  const sel = (label, opts, value) => { const s = h('select', { class: 'inp', 'aria-label': label }, opts.map(([v, t]) => h('option', { value: v }, t))); s.value = value; return s; };
  const fMethod = sel('Method', [['all', 'All methods'], ...methods.map((k) => [k, METHODS[k]?.label || k])], 'all');
  const fMat = sel('Material', [['all', 'All materials'], ...materials.map((k) => [k, gradeRow(k)?.name || k])], 'all');
  const fSort = sel('Sort by', Object.entries(MEASURES).map(([k, m]) => [k, m.label]), 'mass');
  const fView = sel('View', [['gallery', 'Gallery'], ['scatter', 'Scatter plot']], 'gallery');
  const fX = sel('Plot across', Object.entries(MEASURES).map(([k, m]) => [k, m.label]), 'mass');
  const fY = sel('Plot up', Object.entries(MEASURES).map(([k, m]) => [k, m.label]), 'sf');
  const xyRow = h('span', { class: 'gen-xy' }, h('label', null, 'Across'), fX, h('label', null, 'Up'), fY);
  const gallery = h('div', { class: 'tk-pages gen-gallery' });
  const plot = h('canvas', { class: 'gen-plot', width: '420', height: '260', 'aria-label': 'Outcomes plotted' });
  const view = h('canvas', { class: 'sim-cmp-canvas gen-view', width: String(2 * W), height: String(H) });
  const slider = h('input', { type: 'range', class: 'gen-slider', min: '1', max: '1', value: '1', step: '1', 'aria-label': 'Iteration' });
  const sliderWords = h('span', { class: 'gen-slider-words' });
  const facts = h('div', { class: 'gen-facts' });
  const capA = h('div', { class: 'sim-cmp-cap' }), capB = h('div', { class: 'sim-cmp-cap' });
  const caps = h('div', { class: 'sim-cmp-caps' }, capA, capB);
  const btnShow = h('button', { class: 'btn', type: 'button', title: 'Show the picked outcome in the canvas, at the step shown' }, 'Show in Canvas');
  const btnExport = h('button', { class: 'btn', type: 'button', title: 'Bring the picked outcome into the design, or save it as a file' }, 'Export Outcome…');
  const body = h('div', { class: 'sim-cmp gen-explore' },
    h('div', { class: 'sim-cmp-row' }, h('label', null, 'Show'), fMethod, fMat, h('label', null, 'Sort by'), fSort, h('label', null, 'View'), fView, xyRow),
    h('div', { class: 'gen-explore-main' }, gallery, plot),
    view,
    h('div', { class: 'sim-cmp-row gen-step-row' }, h('label', null, 'Iteration'), slider, sliderWords),
    caps, facts,
    h('div', { class: 'gen-btns' }, btnShow, btnExport));
  // the big view: one outcome, or two side by side
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true, preserveDrawingBuffer: true }); } catch (e) { toast(`Explore could not draw: ${e.message || e}`, 'error'); return null; }
  renderer.setPixelRatio(1); renderer.setSize(2 * W, H, false); renderer.setScissorTest(true);
  const scenes = [sceneOf(), sceneOf()];
  const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 1e5);
  const orbit = { target: new THREE.Vector3(), dist: 10, theta: -Math.PI / 3, phi: Math.PI / 3 };
  let picked = [], step = null;
  const pickRec = (id) => recs.find((r) => r.id === id);
  const draw = () => {
    const two = picked.length === 2;
    const vw = two ? W : 2 * W;
    cam.aspect = vw / H;
    const sp = new THREE.Vector3(Math.sin(orbit.phi) * Math.cos(orbit.theta), Math.sin(orbit.phi) * Math.sin(orbit.theta), Math.cos(orbit.phi));
    cam.position.copy(orbit.target).addScaledVector(sp, orbit.dist); cam.up.set(0, 0, 1); cam.lookAt(orbit.target); cam.near = orbit.dist / 1000; cam.far = orbit.dist * 100; cam.updateProjectionMatrix();
    for (let k = 0; k < (two ? 2 : 1); k++) {
      renderer.setViewport(k * vw, 0, vw, H); renderer.setScissor(k * vw, 0, vw, H); renderer.setClearColor(bg, 1);
      renderer.render(scenes[k], cam);
    }
    if (!two) { renderer.setViewport(0, 0, 2 * W, H); renderer.setScissor(0, 0, 2 * W, H); }
  };
  const surfAt = (o, n) => (n === null || n >= o.snapshots.length + 1 ? o.surface : (o._steps ||= new Map()).get(n) || o._steps.set(n, stepSurface(o.lite, o.snapshots[n - 1], { share: o.history?.[n - 1]?.mass })).get(n));
  const fillView = () => {
    const recsP = picked.map(pickRec).filter(Boolean);
    const box = new THREE.Box3();
    scenes.forEach((sc, k) => {
      for (const o of [...sc.children]) if (!o.isLight) { sc.remove(o); o.geometry?.dispose?.(); o.material?.dispose?.(); }
      const rec = recsP[k];
      const o = rec && ws.cache.get(rec.id);
      if (!o) return;
      const m = meshOf(surfAt(o, recsP.length === 1 ? step : null), steel);
      sc.add(m);
      m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox);
    });
    if (!box.isEmpty()) { box.getCenter(orbit.target); orbit.dist = box.getSize(new THREE.Vector3()).length() * 1.9; }
    const one = recsP.length === 1 ? ws.cache.get(recsP[0].id) : null;
    slider.disabled = !one;
    if (one) {
      const n = one.snapshots.length;
      slider.max = String(n + 1);
      slider.value = String(step === null ? n + 1 : step);
      sliderWords.textContent = step === null || step > n ? `The outcome (after ${n} steps)` : `Step ${step} of ${n}: ${Math.round((one.history[step - 1]?.mass ?? 0) * 1000) / 10}% of the space kept`;
    } else sliderWords.textContent = recsP.length === 2 ? 'Two outcomes: the slider steps one at a time' : 'Pick an outcome';
    capA.replaceChildren(...(recsP[0] ? [h('b', null, outcomeName(recsP[0])), ...outcomeFacts(recsP[0], fmtLen, st).slice(0, 4).filter((r) => r[1]).map((r) => h('div', null, `${r[0]} ${r[1]}`))] : []));
    capB.replaceChildren(...(recsP[1] ? [h('b', null, outcomeName(recsP[1])), ...outcomeFacts(recsP[1], fmtLen, st).slice(0, 4).filter((r) => r[1]).map((r) => h('div', null, `${r[0]} ${r[1]}`))] : []));
    caps.style.display = recsP.length === 2 ? '' : 'none';
    facts.replaceChildren(recsP.length === 1 ? infoRows(outcomeFacts(recsP[0], fmtLen, st)) : '');
    btnShow.disabled = recsP.length !== 1; btnExport.disabled = recsP.length !== 1;
    draw();
  };
  const pick = (id, add) => {
    if (add && picked.length && !picked.includes(id)) picked = [picked[picked.length - 1], id];
    else picked = [id];
    step = null;
    for (const t of gallery.children) t.classList.toggle('picked', picked.includes(t.dataset.id));
    fillView(); drawPlot();
  };
  const list = () => sortOutcomes(recs, { method: fMethod.value, material: fMat.value, sort: fSort.value });
  const fillGallery = () => {
    gallery.replaceChildren(...list().map((r) => {
      const n = r.numbers || {};
      const t = h('div', { class: `tk-page${picked.includes(r.id) ? ' picked' : ''}`, tabindex: '0', title: `${outcomeName(r)}\nCtrl+click: compare with the one picked`, dataset: { id: r.id } },
        thumbs.has(r.id) ? h('img', { class: 'tk-page-pic', src: thumbs.get(r.id), alt: outcomeName(r), width: String(TW), height: String(TH) }) : h('div', { class: 'tk-page-pic' }),
        h('div', { class: 'tk-page-cap gen-cap' }, h('b', null, outcomeName(r)), h('span', null, `${n.mass !== undefined ? fmtLbs(n.mass) : '?'}${outcomeWarnings(n, st?.objective).some((w) => w.key === 'mass') ? ' (off target)' : ''} · SF ${n.failed ? 'failed' : n.leastSf ? `${fmtSf(n.leastSf)}${n.leastSf < 1 ? ' (yields)' : n.targetMissed ? ' (target not reached)' : ''}` : '?'}`), h('span', null, `${n.maxVm ? fmtKsi(n.maxVm) : '?'} · ${n.maxMove !== undefined ? fmtMove(n.maxMove) : '?'} · ${fmtSec(r.seconds || 0)}`)));
      t.onclick = (e) => pick(r.id, e.ctrlKey || e.metaKey || e.shiftKey);
      t.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); pick(r.id, e.ctrlKey || e.shiftKey); } };
      return t;
    }));
  };
  // the scatter plot: the filtered outcomes, the picked ones marked
  let plotPts = [];
  const drawPlot = () => {
    const g = plot.getContext('2d'), Wp = plot.width, Hp = plot.height, pad = 42;
    const mx = MEASURES[fX.value], my = MEASURES[fY.value];
    g.clearRect(0, 0, Wp, Hp);
    const col = (v) => themeToken(v);
    g.strokeStyle = col('--border'); g.fillStyle = col('--text-dim'); g.font = '11px Segoe UI, sans-serif';
    g.beginPath(); g.moveTo(pad, 8); g.lineTo(pad, Hp - pad); g.lineTo(Wp - 8, Hp - pad); g.stroke();
    const rs = list().filter((r) => Number.isFinite(mx.of(r)) && Number.isFinite(my.of(r)));
    const xs = rs.map(mx.of), ys = rs.map(my.of);
    const lo = (a) => Math.min(...a), hi = (a) => Math.max(...a);
    const x0 = rs.length ? lo(xs) : 0, x1 = rs.length ? hi(xs) : 1, y0 = rs.length ? lo(ys) : 0, y1 = rs.length ? hi(ys) : 1;
    const X = (v) => pad + ((v - x0) / (x1 - x0 || 1)) * (Wp - pad - 20) + (x1 === x0 ? (Wp - pad - 20) / 2 : 0);
    const Y = (v) => Hp - pad - ((v - y0) / (y1 - y0 || 1)) * (Hp - pad - 20) - (y1 === y0 ? (Hp - pad - 20) / 2 : 0);
    g.textAlign = 'center'; g.fillText(`${mx.label}${rs.length ? `: ${mx.fmt(x0)} to ${mx.fmt(x1)}` : ''}`, (Wp + pad) / 2, Hp - 12);
    g.save(); g.translate(12, (Hp - pad) / 2); g.rotate(-Math.PI / 2); g.fillText(`${my.label}${rs.length ? `: ${my.fmt(y0)} to ${my.fmt(y1)}` : ''}`, 0, 0); g.restore();
    plotPts = rs.map((r, i) => ({ id: r.id, x: X(xs[i]), y: Y(ys[i]) }));
    for (const p of plotPts) {
      const on = picked.includes(p.id);
      g.fillStyle = on ? col('--yellow') : col('--accent');
      g.beginPath(); g.arc(p.x, p.y, on ? 6 : 4.5, 0, Math.PI * 2); g.fill();
    }
  };
  plot.addEventListener('click', (e) => {
    const r = plot.getBoundingClientRect(), sx = plot.width / r.width, sy = plot.height / r.height;
    const x = (e.clientX - r.left) * sx, y = (e.clientY - r.top) * sy;
    let best = null, bd = 12;
    for (const p of plotPts) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    if (best) pick(best.id, e.ctrlKey || e.metaKey || e.shiftKey);
  });
  plot.addEventListener('mousemove', (e) => {
    const r = plot.getBoundingClientRect(), x = (e.clientX - r.left) * (plot.width / r.width), y = (e.clientY - r.top) * (plot.height / r.height);
    const p = plotPts.find((q) => Math.hypot(q.x - x, q.y - y) < 8);
    plot.title = p ? outcomeName(pickRec(p.id)) : '';
  });
  const showView = () => {
    const sc = fView.value === 'scatter';
    gallery.style.display = sc ? 'none' : ''; plot.style.display = sc ? '' : 'none'; xyRow.style.display = sc ? '' : 'none';
    if (sc) drawPlot();
  };
  for (const s of [fMethod, fMat, fSort]) s.addEventListener('change', () => { fillGallery(); drawPlot(); });
  for (const s of [fX, fY]) s.addEventListener('change', drawPlot);
  fView.addEventListener('change', showView);
  slider.addEventListener('input', () => {
    const one = picked.length === 1 ? ws.cache.get(picked[0]) : null;
    if (!one) return;
    const v = +slider.value;
    step = v > one.snapshots.length ? null : v;
    fillView();
  });
  btnShow.onclick = () => { const r = pickRec(picked[0]); if (r) ws.show(r, step); };
  btnExport.onclick = () => { const r = pickRec(picked[0]); if (r) { m.close(); app.runCommand('gen.export', { outcome: r.id }); } };
  // a drag turns the view, the wheel zooms it
  let drag = null;
  view.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; view.setPointerCapture(e.pointerId); });
  view.addEventListener('pointermove', (e) => { if (!drag) return; orbit.theta -= (e.clientX - drag.x) * 0.01; orbit.phi = Math.min(Math.PI - 0.05, Math.max(0.05, orbit.phi - (e.clientY - drag.y) * 0.01)); drag = { x: e.clientX, y: e.clientY }; draw(); });
  view.addEventListener('pointerup', () => { drag = null; });
  view.addEventListener('wheel', (e) => { e.preventDefault(); orbit.dist *= e.deltaY > 0 ? 1.1 : 1 / 1.1; draw(); }, { passive: false });
  const m = modal({
    title: 'EXPLORE', key: 'modal:EXPLORE', width: 2 * W + 40, body,
    buttons: [{ label: 'Close' }],
    onClose: () => { renderer.dispose(); renderer.forceContextLoss?.(); for (const sc of scenes) sc.traverse((c) => { c.geometry?.dispose?.(); c.material?.dispose?.(); }); },
  });
  fillGallery(); showView();
  const first = (outcome && pickRec(outcome)) || list()[0];
  if (first) pick(first.id, false);
  return {
    ...m, gallery, plot, view, slider,
    pick, get picked() { return picked.slice(); }, setStep: (n) => { step = n; fillView(); },
    set: (k, v) => { const s = { method: fMethod, material: fMat, sort: fSort, view: fView, x: fX, y: fY }[k]; s.value = v; s.dispatchEvent(new Event('change')); },
    list,
  };
}
