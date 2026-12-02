// MOTION CHART window (round 9, non-modal like CRASH CHECK): a motion study's axes over its seconds, one strip each —
// Position (where the axis is) or Speed (how fast it goes, per second) — with the playhead where the study stands now
// (it follows Play, the Sliders panel and a drag). Click or drag in the chart to move the study there (one undo step,
// as the Sliders panel's slider). When the study's last Crash Check is at hand, its crashes show as red bands and its
// close calls as yellow marks. The numbers are src/motion/chart.js.
import { h, modal, toast, moveModal } from './dom.js';
import { chartData, niceTicks } from '../motion/chart.js';
import { machineAxes, axisColor } from '../motion/values.js';
import { bodyName } from '../fab/run.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, String(v));
  for (const k of kids) if (k) e.append(typeof k === 'string' ? document.createTextNode(k) : k);
  return e;
};
const COLOR = { red: 'var(--red)', green: 'var(--green)', blue: 'var(--accent)', orange: 'var(--orange)' };
const CYCLE = ['var(--accent)', 'var(--orange)', 'var(--green)', 'var(--red)', 'var(--yellow)'];
const W = 600, LEFT = 74, RIGHT = 14, STRIP = 74, GAP = 12, TOP = 8, AXIS = 22;

let current = null;

/** Open the chart of a study (its id or name; the study in use when none is given). */
export function openMotionChart(app, key = null) {
  const mo = app.motion;
  const study = key ? mo?.get(key) : mo?.studyInUse();
  if (!study) { toast(key ? `There is no motion study "${key}"` : 'No motion study yet — make one with Motion Study on the SOLID tab.', 'info'); return null; }
  const problems = mo.problems(study);
  if (problems.length) { toast(`${study.name}: ${problems[0].text}`, 'error'); return null; }
  if (current) current.close();

  const axes = machineAxes(app.doc);
  const labels = {}, kinds = {}, colors = {};
  let k = 0;
  for (const p of study.steps.map((s) => s.param)) {
    if (labels[p]) continue;
    const a = axes.find((x) => x.param === p);
    labels[p] = a ? a.letter : p;
    kinds[p] = app.doc.param(p)?.kind || 'length';
    colors[p] = COLOR[axisColor(labels[p])] || CYCLE[k++ % CYCLE.length];
  }
  const data = chartData(study, mo.evaluator(), { labels, kinds });
  const st = { mode: 'pos', hoverS: null, drag: null };
  const val = (v, kind) => (kind === 'angle' ? `${Math.round(v * 10) / 10}°` : kind === 'length' ? app.fmtLen(v) : `${Math.round(v * 1000) / 1000}`);
  const rate = (v, kind) => (kind === 'angle' ? `${Math.round(v * 10) / 10}°/s` : kind === 'length' ? `${app.fmtLen(v)}/s` : `${Math.round(v * 1000) / 1000}/s`);
  const secText = (s) => `${Math.round(s * 100) / 100} s`;

  const n = data.series.length;
  const H = TOP + n * STRIP + Math.max(0, n - 1) * GAP + AXIS;
  const plotW = W - LEFT - RIGHT;
  const xOf = (s) => LEFT + (s / data.seconds) * plotW;
  const sOf = (x) => Math.min(data.seconds, Math.max(0, ((x - LEFT) / plotW) * data.seconds));
  const svg = svgEl('svg', { class: 'mc-svg', viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `${study.name}: the axes over ${secText(data.seconds)}` });
  const readout = h('div', { class: 'mc-read' });
  const seg = h('div', { class: 'seg mc-seg' },
    ...[['pos', 'Position'], ['speed', 'Speed']].map(([v, t]) => {
      const b = h('button', { class: v === st.mode ? 'on' : '', 'aria-pressed': String(v === st.mode), onclick: () => { st.mode = v; for (const x of seg.children) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); } draw(); } }, t);
      return b;
    }));

  const playhead = svgEl('line', { class: 'mc-play', y1: TOP, y2: H - AXIS });
  const hoverLine = svgEl('line', { class: 'mc-hover', y1: TOP, y2: H - AXIS, visibility: 'hidden' });

  function draw() {
    svg.replaceChildren();
    // the last crash check of this study: crashes as bands, close calls as marks (on every strip)
    const chk = mo.lastCheck?.id === study.id ? mo.lastCheck.res : null;
    data.series.forEach((sr, i) => {
      const y0 = TOP + i * (STRIP + GAP), y1 = y0 + STRIP;
      const speed = st.mode === 'speed';
      const pts = speed ? sr.speed : sr.pos;
      let lo = speed ? sr.smin : sr.min, hi = speed ? sr.smax : sr.max;
      if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
      const pad = (hi - lo) * 0.08;
      lo -= pad; hi += pad;
      const yOf = (v) => y1 - ((v - lo) / (hi - lo)) * STRIP;
      svg.append(svgEl('rect', { class: 'mc-strip', x: LEFT, y: y0, width: plotW, height: STRIP }));
      if (chk) {
        for (const c of chk.crashes || []) svg.append(svgEl('rect', { class: 'mc-crash', x: xOf(c.from * data.seconds), y: y0, width: Math.max(2, (c.to - c.from) * plotW), height: STRIP }, svgEl('title', {}, `Crash: ${bodyName(app, c.a)} → ${bodyName(app, c.b)}`)));
        for (const c of chk.close || []) svg.append(svgEl('line', { class: 'mc-close', x1: xOf(c.t * data.seconds), x2: xOf(c.t * data.seconds), y1: y0, y2: y1 }, svgEl('title', {}, `${bodyName(app, c.a)} ${c.touches ? 'touches' : `within ${app.fmtLen(c.d)} of`} ${bodyName(app, c.b)}`)));
      }
      for (const v of niceTicks(lo + pad, hi - pad, 3)) {
        const y = yOf(v);
        svg.append(svgEl('line', { class: 'mc-grid', x1: LEFT, x2: LEFT + plotW, y1: y, y2: y }));
        svg.append(svgEl('text', { class: 'mc-tick', x: LEFT - 6, y: y + 3.5, 'text-anchor': 'end' }, speed ? rate(v, sr.kind) : val(v, sr.kind)));
      }
      if (speed) svg.append(svgEl('line', { class: 'mc-zero', x1: LEFT, x2: LEFT + plotW, y1: yOf(0), y2: yOf(0) }));
      svg.append(svgEl('polyline', { class: 'mc-line', points: pts.map(([s, v]) => `${xOf(s).toFixed(1)},${yOf(v).toFixed(1)}`).join(' '), style: `stroke:${colors[sr.param]}` }));
      svg.append(svgEl('text', { class: 'mc-name', x: 6, y: y0 + 14, style: `fill:${colors[sr.param]}` }, sr.label));
    });
    // seconds along the bottom
    const yb = H - AXIS;
    for (const s of niceTicks(0, data.seconds, 6)) {
      svg.append(svgEl('line', { class: 'mc-grid', x1: xOf(s), x2: xOf(s), y1: yb, y2: yb + 4 }));
      svg.append(svgEl('text', { class: 'mc-tick', x: xOf(s), y: yb + 16, 'text-anchor': 'middle' }, secText(s)));
    }
    svg.append(hoverLine, playhead);
    placePlayhead();
  }

  /** The values at s seconds, in words. */
  function valuesText(s) {
    const t = s / data.seconds;
    const v = mo.valuesAt(study, t);
    return data.series.map((sr) => {
      if (st.mode === 'speed') {
        const seg2 = sr.speed.findIndex(([a], j) => j % 2 === 0 && s >= a - 1e-9 && s <= (sr.speed[j + 1]?.[0] ?? a) + 1e-9);
        return `${sr.label} ${rate(seg2 >= 0 ? sr.speed[seg2][1] : 0, sr.kind)}`;
      }
      return `${sr.label} ${val(v[sr.param], sr.kind)}`;
    }).join(' · ');
  }

  function placePlayhead() {
    const t = mo.tNow(study);
    if (t === null || t === undefined) { playhead.setAttribute('visibility', 'hidden'); readout.textContent = `${study.name} is off its path (an axis was moved by hand): click the chart to put it back on it.`; return; }
    const x = xOf(t * data.seconds);
    playhead.setAttribute('x1', x); playhead.setAttribute('x2', x);
    playhead.setAttribute('visibility', 'visible');
    if (st.hoverS === null) readout.textContent = `${secText(t * data.seconds)} — ${valuesText(t * data.seconds)}`;
  }
  let raf = 0;
  const follow = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; placePlayhead(); }); };

  const local = (e) => { const r = svg.getBoundingClientRect(); return (e.clientX - r.left) * (W / r.width); };
  svg.addEventListener('pointermove', (e) => {
    const x = local(e);
    if (st.drag) { mo.scrub(study, sOf(x) / data.seconds); return; }
    if (x < LEFT || x > LEFT + plotW) { st.hoverS = null; hoverLine.setAttribute('visibility', 'hidden'); placePlayhead(); return; }
    st.hoverS = sOf(x);
    hoverLine.setAttribute('x1', x); hoverLine.setAttribute('x2', x); hoverLine.setAttribute('visibility', 'visible');
    readout.textContent = `${secText(st.hoverS)} — ${valuesText(st.hoverS)}`;
  });
  svg.addEventListener('pointerleave', () => { st.hoverS = null; hoverLine.setAttribute('visibility', 'hidden'); placePlayhead(); });
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const why = app.sliders?.blocked();
    if (why) { toast(why.replace('to use the sliders', 'to move the study'), 'warn'); return; }
    mo.pause();
    app.live.begin(`Move ${study.name}`);
    st.drag = true;
    try { svg.setPointerCapture(e.pointerId); } catch { /* */ }
    mo.scrub(study, sOf(local(e)) / data.seconds);
  });
  const endDrag = () => { if (!st.drag) return; st.drag = false; app.live.end(); };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  draw();
  const body = h('div', { class: 'mc' }, h('div', { class: 'mc-head' }, seg, h('span', { class: 'mc-sum' }, `${data.series.length} ${data.series.length === 1 ? 'axis' : 'axes'} over ${secText(data.seconds)}`)), svg, readout);
  const place = (el) => {
    const r0 = el.getBoundingClientRect();
    const navTop = app.ui?.navbar?.getBoundingClientRect().top || window.innerHeight;
    moveModal(el, 0, Math.max(0, navTop - 12 - r0.bottom));
  };
  const m = modal({
    title: `MOTION CHART — ${study.name}`, body, width: W + 40, cls: 'mc-modal', place,
    buttons: [{ label: 'Close', primary: true }],
    onClose: () => { endDrag(); offs.forEach((f) => f()); if (raf) cancelAnimationFrame(raf); if (current === handle) current = null; },
  });
  m.el.parentElement.classList.add('nonmodal');
  const offs = [app.on('liveParam', follow), app.on('motionPlay', follow), app.on('regen', follow), app.on('docLoaded', () => m.close()), app.on('crashChecked', () => draw())];
  const handle = { close: m.close, el: m.el, data, draw, mode: () => st.mode };
  current = handle;
  return handle;
}
