// Motion Chart (round 9, after SolidCraft's motion charts): what each axis of a motion study does over the study's
// seconds — where it is (Position) and how fast it goes (Speed). A study moves each axis in straight steps (valuesAt is
// linear inside a step), so the lines are exact through the steps' starts and ends. Pure; Node-tested.
//
//   chartData(study, ev, {labels, kinds}) -> {seconds, breaks: [t], series: [{param, label, kind, pos: [[s, v]],
//                                            speed: [[s, v]], min, max, smin, smax}]}
//     ev(expr, param) -> number reads a step's from / to (as valuesAt); labels {param: shown name}; kinds {param:
//     'length' | 'angle' | ...}. pos: the value at each break (s = seconds); speed: units per second, held over each
//     stretch between two breaks (two points per stretch, so it draws as steps).
//   niceTicks(min, max, n)          about n round values spanning [min, max]
import { timing, studyParams, valuesAt } from './study.js';

export function chartData(study, ev, { labels = {}, kinds = {} } = {}) {
  const sec = study.seconds;
  const breaks = [...new Set([0, 1, ...timing(study).flatMap((w) => [w.start, w.end])].map((t) => Math.round(t * 1e9) / 1e9))].filter((t) => t >= 0 && t <= 1).sort((a, b) => a - b);
  const vals = breaks.map((t) => valuesAt(study, t, ev));
  const series = [];
  for (const p of studyParams(study)) {
    if (!vals.every((v) => Number.isFinite(v[p]))) continue;
    const pos = breaks.map((t, i) => [t * sec, vals[i][p]]);
    const speed = [];
    for (let i = 0; i + 1 < breaks.length; i++) {
      const dt = (breaks[i + 1] - breaks[i]) * sec;
      const v = dt > 0 ? (vals[i + 1][p] - vals[i][p]) / dt : 0;
      speed.push([breaks[i] * sec, v], [breaks[i + 1] * sec, v]);
    }
    const ys = pos.map((x) => x[1]), ss = speed.map((x) => x[1]);
    series.push({
      param: p, label: labels[p] || p, kind: kinds[p] || 'length', pos, speed,
      min: Math.min(...ys), max: Math.max(...ys), smin: Math.min(0, ...ss), smax: Math.max(0, ...ss),
    });
  }
  return { seconds: sec, breaks, series };
}

/** About n round tick values spanning [min, max] (1, 2, 5 x a power of ten). */
export function niceTicks(min, max, n = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max - min < 1e-9) return [min];
  const raw = (max - min) / Math.max(1, n);
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) || 10 * p;
  const out = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out.map((v) => Math.round(v * 1e9) / 1e9 + 0);
}
