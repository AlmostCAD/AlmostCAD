// Dragging a piece of the takeoff straight off the duct (0.30: smooth and easy to adjust branch runs -
// elbows stay square, the ducts on each side stretch). Pressing on a piece and moving the pointer moves it:
//   - a straight goes sideways (square to itself): the ducts on each side stretch, its elbows stay as they are
//   - an elbow moves both its legs sideways (each square to itself): its corner follows the pointer
//   - a tap slides its whole branch along the main; a transition, an offset or a damper slides along its duct
//   - an end (a cap, an open end, a riser, a drop) stretches or shortens its own straight
//   - a whole line (Tab), a box or an air device moves anywhere in plan, what is on it coming along
// The real duct is drawn as it goes (a preview of the edited takeoff: ws.showJob), the distance is in the hint, it lands
// on 1/16" (Shift: free), Esc puts it back; letting go is one undo step (TakeoffModify.apply: checked, heights worked
// out). A press that does not move is a click (it picks), so nothing changes by accident.
import { snapTo } from '../core/units.js';
import { move, shiftStraight } from './edit.js';
import { typedLength } from './place.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const DRAG_PX = 5;          // the pointer moves this far before a press becomes a drag
const STEP = 1 / 16;        // where a drag lands (Shift: free), as Move's
const unit2 = (v) => { const L = Math.hypot(v[0], v[1]); return L > 1e-9 ? [v[0] / L, v[1] / L] : null; };
const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1];

/**
 * How a reference is dragged: { refs, mode, ... } or null (it is not dragged: a tee, a unit on its curb, a line that is
 * not built). Pure, on the job: refs are what move() is given; the mode says how the pointer's plan movement is turned
 * into the move (see moveFor).
 */
export function dragPlan(job, ref) {
  if (!ref) return null;
  if (ref.terminal) return { refs: [{ terminal: ref.terminal, part: 'device' }], mode: 'free', what: ref.terminal };
  if (ref.vav) return { refs: [{ vav: ref.vav }], mode: 'free', what: ref.vav };
  if (ref.equipment) return null;
  const r = job.runs.find((x) => x.id === ref.run);
  if (!r) return null;
  const n = r.pts.length;
  const dirOf = (i) => unit2([r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]]);
  switch (ref.kind) {
    case 'line': return { refs: [{ run: r.id, kind: 'line' }], mode: 'free', what: r.id };
    case 'straight':
    case 'joint': {
      const u = dirOf(ref.seg);
      return u ? { refs: [{ run: r.id, kind: 'straight', seg: ref.seg }], mode: 'across', n: [-u[1], u[0]], what: `${r.id}'s straight` } : null;
    }
    case 'elbow': {
      const k = ref.vtx;
      if (k < 1 || k > n - 2) return null;
      const a = dirOf(k - 1), b = dirOf(k);
      if (!a || !b || Math.abs(a[0] * b[1] - a[1] * b[0]) < 1e-6) return null;
      return { refs: [{ run: r.id, kind: 'straight', seg: k - 1 }, { run: r.id, kind: 'straight', seg: k }], mode: 'corner', na: [-a[1], a[0]], nb: [-b[1], b[0]], what: `${r.id}'s elbow` };
    }
    case 'collar': return { refs: [{ run: r.id, kind: 'collar', which: ref.which }], mode: 'free', what: `${r.id}'s tap`, note: 'slides along the main' };
    case 'transition':
    case 'offset':
    case 'accessory': return { refs: [ref], mode: 'free', what: `${r.id}'s ${ref.kind}`, note: 'slides along the duct' };
    case 'cap':
    case 'riser':
    case 'drop': {
      const w = ref.which || 'end';
      const u = w === 'start' ? dirOf(0) : dirOf(n - 2);
      return u ? { refs: [{ run: r.id, kind: ref.kind, which: w }], mode: 'along', u, what: `${r.id}'s ${w}` } : null;
    }
    default: return null;
  }
}

/** The move a drag of d (plan inches) makes on a job, by its plan; free: no 1/16" landing. -> edit result */
export function moveFor(job, plan, d, { free = false } = {}) {
  const snap = (x) => (free ? x : snapTo(x, STEP));
  if (plan.mode === 'across') {
    const t = snap(dot2(d, plan.n));
    return shiftStraight(job, plan.refs[0], [plan.n[0] * t, plan.n[1] * t]);
  }
  if (plan.mode === 'along') {
    const t = snap(dot2(d, plan.u));
    return move(job, plan.refs, [plan.u[0] * t, plan.u[1] * t, 0]);
  }
  if (plan.mode === 'corner') {
    // each leg sideways by its own share: the corner goes where the pointer is, the legs keep their directions
    const ta = snap(dot2(d, plan.na)), tb = snap(dot2(d, plan.nb));
    let res = { ok: true, made: [], before: 0 };
    if (ta) { res = shiftStraight(job, plan.refs[0], [plan.na[0] * ta, plan.na[1] * ta]); if (res.ok === false) return res; }
    // (a jog put in before the first leg makes the second one's index one more)
    if (tb) res = shiftStraight(job, { ...plan.refs[1], seg: plan.refs[1].seg + (res.before || 0) }, [plan.nb[0] * tb, plan.nb[1] * tb]);
    return res;
  }
  return move(job, plan.refs, [snap(d[0]), snap(d[1]), 0]);
}

/** How far a drag of d moves, in the plan's own terms (inches; for the hint). */
export function dragDistance(plan, d, { free = false } = {}) {
  const snap = (x) => (free ? x : snapTo(x, STEP));
  if (plan.mode === 'across') return Math.abs(snap(dot2(d, plan.n)));
  if (plan.mode === 'along') return Math.abs(snap(dot2(d, plan.u)));
  if (plan.mode === 'corner') return Math.hypot(snap(dot2(d, plan.na)), snap(dot2(d, plan.nb)));
  return Math.hypot(snap(d[0]), snap(d[1]));
}

export const dragMethods = {
  /** A press on a piece that drags (true: the press is kept until it moves or lets go). */
  pieceDown(info) {
    this.pressed = null;
    if (this.tool) return false;
    const hit = this.hitAt(info.x, info.y);
    if (!hit) return false;
    // what is dragged: what is picked when the press is on it, else the piece at the Tab level the pointer shows
    const list = this.picks.some((p) => p.key === hit.key && sameKey(p.ref, hit.ref)) && this.picks.length === 1 ? this.picks : this.levelPicks(hit);
    if (list.length !== 1) return false;
    const plan = this.job && dragPlan(this.job, list[0].ref);
    if (!plan) return false;
    this.pressed = { hit, pick: list[0], plan, x0: info.x, y0: info.y, z: hit.point[2] };
    return true;
  },

  /** The pointer moved while pressed on a piece: past a few pixels it becomes a drag (true: it is one now). */
  pieceMove(info) {
    const p = this.pressed;
    if (!p || this.tool) return false;
    if (Math.hypot(info.x - p.x0, info.y - p.y0) < DRAG_PX) return false;
    this.pressed = null;
    this.startPieceDrag(p, info);
    return true;
  },

  startPieceDrag(p, info) {
    const ws = this.ws;
    this.endTool();
    const s0 = this.planAt(p.x0, p.y0, p.z);
    if (!s0) return;
    // what is dragged is picked, so PROPERTIES and the browser show it
    if (!this.isPicked(p.pick)) this.setPicks([p.pick]);
    const base = clone(ws.job);
    const plan = p.plan;
    const tool = { kind: 'piece-drag', d: [0, 0], free: false, ok: false, frame: 0 };
    const label = () => {
      const dist = dragDistance(plan, tool.d, { free: tool.free });
      return `${ws.fmt.long(dist)}`;
    };
    const preview = () => {
      tool.frame = 0;
      const job = clone(base);
      const res = moveFor(job, plan, tool.d, { free: tool.free });
      tool.ok = res.ok !== false;
      if (tool.ok) ws.showJob(job);
      this.app.updateHint(tool.ok
        ? `${plan.what} ${plan.note || 'moves'} ${label()} — let go to keep it (Shift: off the 1/16" steps, Esc puts it back)`
        : `${res.why || 'It does not go there'} (Esc puts it back)`);
    };
    tool.move = (inf) => {
      // over a panel: it goes back where it was while the pointer is there (let go there: nothing moves)
      tool.off = !this.overCanvas(inf);
      if (tool.off) {
        if (tool.frame) { cancelAnimationFrame(tool.frame); tool.frame = 0; }
        tool.ok = false;
        ws.showJob(null);
        this.app.updateHint(`Over a panel — let go to leave ${plan.what} where it was (Esc puts it back)`);
        return;
      }
      const q = this.planAt(inf.x, inf.y, p.z);
      if (!q) return;
      tool.d = [q[0] - s0[0], q[1] - s0[1]];
      tool.free = !!inf.e?.shiftKey;
      this.vp.dom.style.cursor = 'grabbing';
      // one preview a frame however fast the pointer goes
      if (!tool.frame) tool.frame = requestAnimationFrame(preview);
    };
    tool.up = (inf) => {
      // (where the pointer let go: a quick flick lands there, not at the last move seen)
      if (inf) tool.move(inf);
      if (tool.frame) { cancelAnimationFrame(tool.frame); preview(); }
      const d = tool.d, free = tool.free, ok = tool.ok && !tool.off;
      tool.keep = true;
      this.endTool();
      if (ok && dragDistance(plan, d, { free }) >= 1e-9) this.apply(`Move ${plan.what}`, (job) => moveFor(job, plan, d, { free }));
      // what is under the pointer now, and its hint (not the drag's "let go to keep it" any more)
      if (inf) this.pointerMove(inf); else this.app.updateHint('');
    };
    // (0.71.0, update B2) a distance typed while dragging (the temporary dimension): Enter moves it that far the way it
    // is being dragged - square to a straight, along an end's line, else the way the pointer went
    const way = () => {
      const d = tool.d, L = Math.hypot(d[0], d[1]);
      if (L < 1e-9) return null;
      const axis = plan.mode === 'across' ? plan.n : plan.mode === 'along' ? plan.u : null;
      if (!axis) return [d[0] / L, d[1] / L];
      const s = Math.sign(d[0] * axis[0] + d[1] * axis[1]) || 1;
      return [axis[0] * s, axis[1] * s];
    };
    const typed = typedLength(this, {
      last: () => s0,
      toward: way,
      push: (q) => {
        const d = [q[0] - s0[0], q[1] - s0[1]];
        tool.keep = true;
        this.endTool();
        this.apply(`Move ${plan.what}`, (job) => moveFor(job, plan, d, { free: true }));
      },
    });
    tool.key = (e) => {
      if (typed.key(e)) return true;
      if (e.key === 'Shift') { tool.free = true; if (!tool.off) preview(); return true; }
      return false;
    };
    tool.end = () => {
      if (tool.frame) cancelAnimationFrame(tool.frame);
      ws.showJob(null);
    };
    this.tool = tool;
    this.vp.dom.style.cursor = 'grabbing';
    tool.move(info);
  },
};

/** Two references to the same piece (the hit's and a pick's: the fields a drag cares about). */
function sameKey(a, b) {
  return ['run', 'kind', 'seg', 'vtx', 'which', 'acc', 'vav', 'terminal', 'equipment'].every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));
}

/** Can a piece under the pointer be dragged (for the cursor and the hint)? */
export function draggable(job, ref) {
  return !!(job && dragPlan(job, ref));
}

