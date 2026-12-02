// SIMULATION > RESULTS > Compare: two studies' results side by side in one window, seen from the same angle (a drag
// in either turns both, the wheel zooms both), each with its name, its result's legend words and its key numbers.
// A study not solved yet in this session is solved first (the progress window shows it). The window draws with its
// own renderer, let go when it closes.
import * as THREE from 'three';
import { h, modal, toast, setFromToken } from '../ui/dom.js';
import { activeStudy } from './doc.js';
import { typeLabel } from './solidStudy.js';
import { resultObject, resultsOf, SOLID_RESULTS } from './solidView.js';
import { fmtHz, fmtF, fmtFactor } from './solidStudy.js';
import { fmtSf, fmtKsi, fmtIn, fmtMove, BAND_COLORS } from './results.js';
import { movedLine } from './glyphs.js';

const W = 380, H = 300;

/** The key numbers of a run in words (under its picture, and the AI's compare). */
export function runFacts(run) {
  if (!run?.ok) return ['Not solved'];
  if (run.kind === 'frame' && run.results) {
    let least = Infinity, move = 0;
    for (const r of run.results.values()) { least = Math.min(least, r.sf); move = Math.max(move, r.maxMove); }
    return [`Least safety factor ${fmtSf(least)}`, `Moves ${fmtMove(move)} most`];
  }
  if (run.modes) return run.modes.slice(0, 4).map((m, i) => `Mode ${i + 1}: ${m.hz !== undefined ? fmtHz(m.hz) : `loads x ${fmtFactor(m.factor)}`}`);
  const s = run.summary || {};
  const out = [];
  if (s.leastSf !== undefined) out.push(`Least safety factor ${fmtSf(s.leastSf)}`);
  if (s.maxVm !== undefined) out.push(`Stress ${fmtKsi(s.maxVm)} most`);
  if (s.maxMove !== undefined) out.push(`Moves ${fmtMove(s.maxMove)} most`);
  if (s.maxT !== undefined) out.push(`${fmtF(s.minT)} to ${fmtF(s.maxT)}`);
  if (s.massShare !== undefined) out.push(`Mass kept ${Math.round(s.massShare * 1000) / 10}%`);
  return out;
}

/** A run as something to draw: a solid run's coloured surface, a frame's members as lines (moved), or nothing. */
function objectOf(run, kind, diag) {
  if (!run?.ok) return null;
  if (run.kind === 'solid') return resultObject(run, kind, 0, { diag });
  const g = new THREE.Group();
  if (run.modes) {
    const m = run.modes[0];
    for (const st of m?.shape?.values() || []) g.add(movedLine(st.map((s) => s.p.map((v, k) => v + s.d[k] * diag * 0.1)), diag * 0.01));
    return g;
  }
  for (const r of (run.results || new Map()).values()) {
    if (!r.stations.length) continue;
    const pts = r.stations.map((s) => new THREE.Vector3(...s.p));
    const color = new THREE.Color(r.sf < 1 ? BAND_COLORS.fail : r.sf < 1.67 ? BAND_COLORS.close : BAND_COLORS.ok);
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color })));
  }
  return g;
}

/** Open Compare: two studies (the active one and the next by default). */
export async function openCompare(app, { a = null, b = null } = {}) {
  const ws = app.simWs;
  const studies = app.doc.data.simulation?.studies || [];
  if (studies.length < 2) { toast('Compare needs two studies: New Study makes another', 'info'); return null; }
  const act = activeStudy(app.doc.data);
  let A = studies.find((s) => s.id === a) || act, B = studies.find((s) => s.id === b) || studies.find((s) => s !== A);
  const pickA = h('select', { class: 'inp', 'aria-label': 'First study' }, studies.map((s) => h('option', { value: s.id }, s.name)));
  const pickB = h('select', { class: 'inp', 'aria-label': 'Second study' }, studies.map((s) => h('option', { value: s.id }, s.name)));
  pickA.value = A.id; pickB.value = B.id;
  const pickR = h('select', { class: 'inp', 'aria-label': 'Result' });
  const canvas = h('canvas', { class: 'sim-cmp-canvas', width: String(2 * W), height: String(H), tabindex: '0', role: 'img', 'aria-label': 'The two studies side by side', title: 'Drag to turn both, the wheel zooms both. With the keys: arrows turn, + and - zoom, Home puts the view back.' });
  const capA = h('div', { class: 'sim-cmp-cap' }), capB = h('div', { class: 'sim-cmp-cap' });
  const body = h('div', { class: 'sim-cmp' },
    h('div', { class: 'sim-cmp-row' }, h('label', null, 'Studies'), pickA, pickB, h('label', null, 'Result'), pickR),
    canvas, h('div', { class: 'sim-cmp-caps' }, capA, capB));
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); } catch (e) { toast(`Compare failed: ${e.message || e}`, 'error'); return null; }
  renderer.setPixelRatio(1);
  renderer.setSize(2 * W, H, false);
  renderer.setScissorTest(true);
  const scenes = [new THREE.Scene(), new THREE.Scene()];
  for (const sc of scenes) { sc.add(new THREE.AmbientLight(0xffffff, 0.75)); const d = new THREE.DirectionalLight(0xffffff, 0.9); d.position.set(1, -1.5, 2); sc.add(d); }
  const cam = app.vp.nav.camera.clone();
  cam.aspect = W / H;
  const view = { target: new THREE.Vector3(), dist: 100, theta: -Math.PI / 4, phi: Math.PI / 3 };
  const bg = setFromToken(new THREE.Color(), '--panel-solid');
  const place = () => {
    const sp = new THREE.Vector3(Math.sin(view.phi) * Math.cos(view.theta), Math.sin(view.phi) * Math.sin(view.theta), Math.cos(view.phi));
    if (cam.isPerspectiveCamera) { cam.position.copy(view.target).addScaledVector(sp, view.dist); cam.near = view.dist / 1000; cam.far = view.dist * 100; } else { cam.position.copy(view.target).addScaledVector(sp, view.dist); const hh = view.dist * 0.5; cam.left = -hh * (W / H); cam.right = hh * (W / H); cam.top = hh; cam.bottom = -hh; cam.near = -view.dist * 10; cam.far = view.dist * 10; }
    cam.up.set(0, 0, 1);
    cam.lookAt(view.target);
    cam.updateProjectionMatrix();
  };
  const draw = () => {
    place();
    for (let k = 0; k < 2; k++) {
      renderer.setViewport(k * W, 0, W, H);
      renderer.setScissor(k * W, 0, W, H);
      renderer.setClearColor(bg, 1);
      renderer.render(scenes[k], cam);
    }
  };
  const runOf = (st) => (ws.runs.get(st.id)?.ok ? ws.runs.get(st.id) : null);
  const fill = async () => {
    A = studies.find((s) => s.id === pickA.value); B = studies.find((s) => s.id === pickB.value);
    // a study with no results yet is solved now
    for (const st of [A, B]) if (!runOf(st)) { await ws.solveStudy(st, { show: false }); if (!m.el.isConnected) return; }
    const ra = runOf(A), rb = runOf(B);
    const kinds = [...new Set([...resultsOf(ra), ...resultsOf(rb), ...(ra?.results || rb?.results ? ['sf'] : [])])];
    const was = pickR.value;
    pickR.replaceChildren(...kinds.map((k) => h('option', { value: k }, SOLID_RESULTS[k]?.label || k)));
    if (kinds.includes(was)) pickR.value = was;
    const kind = pickR.value || kinds[0];
    // one size for both: the larger
    const box = new THREE.Box3();
    let diag = 10;
    for (const r of [ra, rb]) { const N = r?.mesh?.nodes; if (N) for (let i = 0; i < N.length; i += 3) box.expandByPoint(new THREE.Vector3(N[i], N[i + 1], N[i + 2])); }
    for (const r of [ra, rb]) if (r?.results) for (const mr of r.results.values()) for (const s of mr.stations) box.expandByPoint(new THREE.Vector3(...s.p));
    for (const r of [ra, rb]) if (r?.modes?.[0]?.shape instanceof Map) for (const st of r.modes[0].shape.values()) for (const s of st) box.expandByPoint(new THREE.Vector3(...s.p));
    if (!box.isEmpty()) { diag = box.getSize(new THREE.Vector3()).length() || 10; box.getCenter(view.target); view.dist = diag * 1.6; }
    home = { theta: view.theta, phi: view.phi, dist: view.dist };
    [ra, rb].forEach((r, k) => {
      const sc = scenes[k];
      for (const o of [...sc.children]) if (!o.isLight) { sc.remove(o); o.traverse?.((c) => c.geometry?.dispose?.()); }
      const obj = objectOf(r, resultsOf(r).includes(kind) ? kind : resultsOf(r)[0], diag);
      if (obj) sc.add(obj);
    });
    capA.replaceChildren(h('b', null, `${A.name} (${typeLabel(A)})`), ...runFacts(ra).map((t) => h('div', null, t)));
    capB.replaceChildren(h('b', null, `${B.name} (${typeLabel(B)})`), ...runFacts(rb).map((t) => h('div', null, t)));
    draw();
  };
  // a drag turns both, the wheel zooms both
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (!drag) return; view.theta -= (e.clientX - drag.x) * 0.01; view.phi = Math.min(Math.PI - 0.05, Math.max(0.05, view.phi - (e.clientY - drag.y) * 0.01)); drag = { x: e.clientX, y: e.clientY }; draw(); });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.dist *= e.deltaY > 0 ? 1.1 : 1 / 1.1; draw(); }, { passive: false });
  // (0.116.0 m116) the keys turn and zoom both too: arrows turn (Shift: finer), + / - zoom, Home the view it opened with
  let home = null;
  canvas.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.05 : 0.2;
    const k = e.key;
    if (k === 'ArrowLeft') view.theta += step; else if (k === 'ArrowRight') view.theta -= step;
    else if (k === 'ArrowUp') view.phi = Math.max(0.05, view.phi - step); else if (k === 'ArrowDown') view.phi = Math.min(Math.PI - 0.05, view.phi + step);
    else if (k === '+' || k === '=') view.dist /= 1.1; else if (k === '-' || k === '_') view.dist *= 1.1;
    else if (k === 'Home' && home) Object.assign(view, { theta: home.theta, phi: home.phi, dist: home.dist });
    else return;
    e.preventDefault(); e.stopPropagation();
    draw();
  });
  const m = modal({
    title: 'COMPARE', key: 'modal:COMPARE', width: 2 * W + 40, body,
    buttons: [{ label: 'Close' }],
    onClose: () => { renderer.dispose(); renderer.forceContextLoss?.(); for (const sc of scenes) sc.traverse((c) => c.geometry?.dispose?.()); },
  });
  for (const s of [pickA, pickB, pickR]) s.addEventListener('change', () => { fill(); });
  await fill();
  return { ...m, canvas, fill, draw, view, get studies() { return [A, B]; } };
}
