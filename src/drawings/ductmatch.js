// DRAWING's speed-ups for the takeoff's duct on a sheet (0.81.0, update E1): Match Properties copies one piece's size, height and
// system onto others (MA), and Select All Instances picks every piece of a size on the sheet (SA):
//
//   matchTool(app)   Match Properties (MA): the piece to match (the one picked, else the
//                    first one clicked), then each piece clicked takes its size, its height (bottom, middle or top) and
//                    its system - whichever the dialog says - in one undo step each (TAKEOFF's edits: edit.js resize,
//                    setElevation, scopes.js setScope); Whole Line does a piece's whole duct line
//   selectAllInstances(app, { scope })   Select All Instances: every piece like the one picked - the same kind
//                    and size (an elbow its turn too, a transition both sizes, an accessory its type), an air device its
//                    type, a box its inlet, a unit its type - on this sheet's duct plans ('view': Visible in View,
//                    SA) or in the whole takeoff ('project': In Entire Project)
//   instanceSig(job, ref, piece) -> string | null   (pure) what makes two picks instances of one another
//   matchValues(job, ref, p, std) -> { size, z, bottom, top, system, seg } | null   (pure) what a piece gives Match
import { toast } from '../ui/dom.js';
import { CommandDialog } from '../ui/dialog.js';
import { sizeText, runSystemLabel, segMetal } from '../takeoff/job.js';
import { resize, setElevation } from '../takeoff/edit.js';
import { setScope } from '../takeoff/scopes.js';
import { itemMarkup } from './ductsheet.js';

const ws = (app) => app.drawingWs;
/** A size in words, whatever shape it came in (a box's inlet may be a bare number). */
const st = (x) => { if (x == null) return ''; if (typeof x === 'number') return String(x); try { return sizeText(x); } catch { return JSON.stringify(x); } };
const deg = (a) => Math.round((Math.abs(a) * 180) / Math.PI);
const runOf = (job, id) => (job?.runs || []).find((r) => r.id === id) || null;

/** The straight of a run nearest plan point p (its index), or the run's first when p is not given. */
function nearestSeg(run, p) {
  if (!p || !Array.isArray(run?.pts) || run.pts.length < 2) return 0;
  let best = 0, bd = Infinity;
  for (let i = 0; i + 1 < run.pts.length; i++) {
    const a = run.pts[i], b = run.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    const d = Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** The straight a duct ref stands on: its own (a straight), the one nearer p (a fitting at a run point), the first. */
function segOf(run, ref, p) {
  if (!run?.segs?.length) return null;
  if (Number.isInteger(ref.seg) && run.segs[ref.seg]) return ref.seg;
  if (Number.isInteger(ref.vtx)) {
    const k = ref.vtx, cand = [k - 1, k].filter((i) => run.segs[i]);
    if (cand.length === 1 || !p) return cand[0] ?? 0;
    return nearestSeg(run, p) === k ? k : k - 1;
  }
  return p ? nearestSeg(run, p) : 0;
}

/** What a duct piece gives Match Properties (see the header): null for what is not a duct line's. */
export function matchValues(job, ref, p = null, std = null) {
  const run = ref?.run ? runOf(job, ref.run) : null;
  if (!run) return null;
  const seg = segOf(run, ref, p);
  const s = seg != null ? run.segs[seg] : null;
  if (!s?.size) return null;
  let d = s.size.d ?? s.size.w;
  try { d = segMetal(job, run, seg, std).size.d ?? d; } catch { /* its clear size */ }
  const z = Number.isFinite(s.z) ? s.z : null;
  return { seg, size: { ...s.size }, z, bottom: z != null ? z - d / 2 : null, top: z != null ? z + d / 2 : null, system: runSystemLabel(run) || run.sys || '' };
}

/** What makes two picks instances of one another (see the header): a string, or null for what has none. */
export function instanceSig(job, ref, piece = null) {
  if (!ref) return null;
  if (ref.terminal) {
    if (ref.part && ref.part !== 'device') return null;
    const t = (job?.terminals || []).find((x) => x.tag === ref.terminal);
    return t ? `terminal|${t.type || t.kind || ''}` : null;
  }
  if (ref.vav) {
    const v = (job?.vavs || []).find((x) => x.tag === ref.vav);
    return v ? `vav|${v.inlet ? st(v.inlet) : v.size ? st(v.size) : ''}|${v.dual ? 'dual' : ''}` : null;
  }
  if (ref.equipment) {
    const e = (job?.equipment || []).find((x) => x.tag === ref.equipment);
    return e ? `equipment|${e.type || e.kind || ''}` : null;
  }
  const run = ref.run ? runOf(job, ref.run) : null;
  if (!run) return null;
  // (a whole line: its sizes first to last, a size running on through elbows and joints counted once)
  if (ref.kind === 'line') return `line|${run.segs.map((s) => st(s.size)).filter((x, i, a) => i === 0 || x !== a[i - 1]).join('>')}`;
  if (ref.kind === 'straight') return run.segs[ref.seg] ? `straight|${st(run.segs[ref.seg].size)}` : null;
  const k = ref.vtx;
  const a = Number.isInteger(k) ? run.segs[k - 1]?.size : null, b = Number.isInteger(k) ? run.segs[k]?.size : null;
  const sz = (x) => st(x);
  if (ref.kind === 'elbow') return `elbow|${sz(a || b)}|${piece?.angle != null ? deg(piece.angle) : ''}`;
  // (a transition either way round is the one fitting)
  if (ref.kind === 'transition' || ref.kind === 'offset') return `${ref.kind}|${[sz(a), sz(b)].sort().join('>')}`;
  if (ref.kind === 'accessory') return `accessory|${piece?.acc?.type || piece?.type || ''}|${sz(piece?.size)}`;
  const one = piece?.size ? sz(piece.size) : sz(a || b || run.segs[0]?.size);
  return `${ref.kind}|${one}`;
}

/** An instanceSig in the shop's words, for the toast: "16×12 straight", "16×12 elbow (90°)", "air device of type A". */
export function sigWords(sig) {
  const [k, a = '', b = ''] = String(sig || '').split('|');
  const to = (x) => x.split('>').join(' to ');
  if (k === 'terminal') return `air device of type ${a || '(none)'}`;
  if (k === 'vav') return `box with a ${/^\d+(\.\d+)?$/.test(a) ? `${a}"` : a} inlet${b ? ' (dual duct)' : ''}`;
  if (k === 'equipment') return `unit of type ${a || '(none)'}`;
  if (k === 'line') return `duct line of ${to(a)}`;
  if (k === 'elbow') return `${a} elbow${b ? ` (${b}°)` : ''}`;
  if (k === 'transition' || k === 'offset') return `${to(a)} ${k}`;
  if (k === 'accessory') return [a, b].filter(Boolean).join(' ') || 'accessory';
  return `${a} ${k}`.trim();
}

/** Does a plan box [x0, y0, x1, y1] show on one of this sheet's duct plans (overlap what it shows)? */
function onSheet(w, bb) {
  if (!Array.isArray(bb)) return false;
  for (const v of w.sheet?.views || []) {
    if (v.type !== 'plan') continue;
    const b = w.viewData?.get(v.id)?.bbox;
    if (Array.isArray(b) && bb[0] <= b[2] && bb[2] >= b[0] && bb[1] <= b[3] && bb[3] >= b[1]) return true;
  }
  return false;
}

/** Select All Instances (see the header). */
export function selectAllInstances(app, { scope = 'view' } = {}) {
  const w = ws(app), mod = w?.ductMod?.();
  if (!mod) { toast('There is no takeoff on this design\'s sheets', 'info', 2500); return false; }
  const src = mod.picks[0];
  if (!src) { toast('Pick a piece first, then Select All Instances', 'info', 2500); return false; }
  const job = mod.job;
  const sig = instanceSig(job, src.ref, mod.pieceOf(src.ref));
  if (!sig) { toast('That has no instances to pick', 'info', 2500); return false; }
  const T = scope === 'project' ? (w.engine.pickOfTakeoff() || []) : (w.ductTargets() || []);
  const seen = new Set(), out = [];
  for (const t of T) {
    if (scope !== 'project' && !onSheet(w, t.bb)) continue;
    if (instanceSig(job, t.ref, mod.pieceOf(t.ref)) !== sig) continue;
    const k = `${t.key}|${JSON.stringify(t.ref)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ key: t.key, ref: t.ref });
  }
  if (!out.length) { toast('None of them shows on this sheet', 'info', 2500); return false; }
  mod.setPicks(out);
  w.renderOverlay?.();
  toast(`${out.length} picked: every ${sigWords(sig)}${scope === 'project' ? ' in the takeoff' : ' on this sheet'}`, 'ok', 2500);
  return true;
}

/** A dialog's box or list gives the keys back to the sheet once changed. */
function blurInputs() {
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'SELECT' || (ae.tagName === 'INPUT' && ae.type === 'checkbox'))) ae.blur();
}

/** Match Properties (see the header). Esc: another piece to match; with none, ends. */
export function matchTool(app) {
  const w = ws(app), mod = w?.ductMod?.();
  if (!mod) { toast('There is no takeoff on this design\'s sheets', 'info', 2500); return; }
  if (!w.sheet?.views.some((v) => v.type === 'plan')) { toast('This sheet has no duct plan: open a sheet with one', 'info', 3000); return; }
  const P = (w.matchPrefs ||= { size: true, height: true, system: true, at: 'bottom', line: false });
  const std = w.app.takeoffWs?.std || null;
  let src = null, hover = null;
  // the piece picked when it starts is the one to match
  const one = mod.picks.length === 1 && mod.picks[0].ref?.run ? mod.picks[0] : null;
  if (one) {
    const v = matchValues(mod.job, one.ref, null, std);
    if (v) src = { ref: one.ref, key: one.key, v, target: (w.ductTargets() || []).find((t) => t.key === one.key && JSON.stringify(t.ref) === JSON.stringify(one.ref)) || null };
  }
  const L = (x) => (x == null ? '' : w.app.takeoffWs?.fmt?.long ? w.app.takeoffWs.fmt.long(x) : `${Math.round(x)}"`);
  const hintNow = () => w.hint(src ? `Match Properties: click the pieces to change (Esc: another piece to match)` : 'Match Properties: click the duct piece to match');
  const dlg = new CommandDialog(app, {
    title: 'MATCH PROPERTIES', icon: 'dw-match-duct', okLabel: 'Done',
    onOK: () => { w.endTool(); return true; },
    onCancel: () => w.endTool(),
  });
  const cSize = dlg.check('size', 'Size', P.size);
  const cHeight = dlg.check('height', 'Height', P.height);
  const at = dlg.seg('at', 'Height by', [{ value: 'bottom', label: 'Bottom' }, { value: 'middle', label: 'Middle' }, { value: 'top', label: 'Top' }], P.at);
  const cSys = dlg.check('system', 'System', P.system);
  const cLine = dlg.check('line', 'Whole Line', P.line);
  const info = dlg.info('');
  const say = () => {
    const t = src ? `Matching ${src.ref.run}: ${st(src.v.size)}${src.v.bottom != null ? `, B=${L(src.v.bottom)}` : ''}${src.v.system ? `, ${src.v.system}` : ''}.` : 'Click the duct piece to match, then each piece to change. Whole Line changes the clicked piece\'s whole duct line.';
    if (info) info.textContent = t;
  };
  say();
  dlg.onChange(() => {
    P.size = cSize.value; P.height = cHeight.value; P.at = at.value; P.system = cSys.value; P.line = cLine.value;
    dlg.show('at', P.height);
    blurInputs();
  });
  dlg.show('at', P.height);
  const ductAt = (q) => { const hit = w.ductAt(q); return hit && hit.ref?.run ? hit : null; };
  const apply = (hit) => {
    const s = src.v;
    const ref = P.line ? { run: hit.ref.run, kind: 'line' } : hit.ref;
    if (!P.size && !P.height && !P.system) { toast('Tick Size, Height or System to match', 'info', 2200); return; }
    // (a tee is where its ducts meet: their size and height are its own)
    if (ref.kind === 'tee') { toast('A tee follows the ducts on it: click a duct beside it, or tick Whole Line', 'info', 3000); return; }
    const res = mod.apply(`Match Properties: ${mod.nameOf({ ref })}`, (j) => {
      if (P.size) {
        const r = resize(j, ref, s.size, {});
        if (r && r.ok === false && !(ref.kind === 'tee' || ref.kind === 'collar')) return r;
      }
      if (P.height) {
        const value = P.at === 'top' ? s.top : P.at === 'middle' ? s.z : s.bottom;
        if (value != null) {
          const r = setElevation(j, [ref], value, { at: P.at, std });
          if (r && r.ok === false) return r;
        }
      }
      if (P.system && s.system) {
        const r = setScope(j, [{ run: ref.run, kind: 'line' }], 'system', s.system);
        if (r && r.ok === false && r.reason) return { ok: false, why: r.reason };
      }
      return { ok: true };
    }, { picks: () => [] });
    if (!res) return;
    // (a line given another system takes its name - apply's own toast says "RA-2 is SA-4 now")
    const named = mod.job?.runs.some((r) => r.id === ref.run) ? ref.run : 'Matched';
    toast(`${named}: ${[P.size ? st(s.size) : '', P.height && s.bottom != null ? `${P.at === 'top' ? 'T' : P.at === 'middle' ? 'CL' : 'B'}=${L(P.at === 'top' ? s.top : P.at === 'middle' ? s.z : s.bottom)}` : '', P.system ? s.system : ''].filter(Boolean).join(', ')}`, 'ok', 1500);
  };
  const tool = {
    id: 'dw.ductMatch', hint: '',
    move(q) { hover = ductAt(q); w.wrap.style.cursor = hover ? 'copy' : ''; },
    down() {},
    up(q) {
      const hit = ductAt(q);
      if (!hit) { toast('Click a duct piece on a duct plan', 'info', 1800); return; }
      if (!src) {
        const v = matchValues(mod.job, hit.ref, hit.p, std);
        if (!v) { toast('That piece has no size to match', 'info', 2000); return; }
        src = { ref: hit.ref, key: hit.key, v, target: hit.target };
        say(); hintNow();
        return;
      }
      apply(hit);
    },
    escape() { if (src) { src = null; say(); hintNow(); return true; } return false; },
    overlay() {
      const k = 1 / (96 * w.zoom);
      let s = '';
      const X = (view) => w.xfs.get(view.id);
      if (src?.target) for (const v of w.sheet.views.filter((x) => x.type === 'plan')) { const x = X(v); if (x) s += itemMarkup(src.target.item, x, '#e05a00', 2.4 * k, 0.16); }
      if (hover) s += itemMarkup(hover.target.item, hover.X, '#2f8fd8', 1.8 * k, 0.1);
      return s;
    },
    cancel() { w.wrap.style.cursor = ''; dlg.close(true); },
  };
  w.clearHoverForTool?.();
  w.startTool(tool);
  hintNow();
}
