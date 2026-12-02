// MANUFACTURE (CAM): the simulation (pure). A mill's stock is a height map on the setup's grid (each cell's top: what a
// 3-axis tool leaves, exactly, seen down its axis); a lathe's is the bar's radius every few thousandths along Z (and a
// bore's). The tool removes what it sweeps; the run notes collisions - the tool's holder or shank in the material, the
// tool or holder in a fixture (the chuck on a lathe), a rapid into the stock, a move past the machine's travel - and
// keeps a time line for playing it back. compare*() measure the stock left against the model.
//
//   timeline(program, machine)      program = [{ op, tool, moves }] -> { steps: [{ t0, t1, i (op), m (move), from }], duration }
//   new MillSim(ctx).run(program, { upTo }) / .reset()        .S (stock tops), .events
//   new TurnSim(ctx).run(program, { upTo })                   .R (radius by z), .Ri (bore), .events
//   compareMill(ctx, S, { leave }) / compareTurn(ctx, sim, { leave, skip })
import { NONE, cx, cy } from './grid.js';
import { shapeAt } from './mill.js';
import { radiusAt } from './model.js';
import { gaugeLength } from './tools.js';
import { arcLen } from './toolpath.js';
import { compensate } from './comp.js';
import { threadRow } from '../parts/threads.js';

const TAU = Math.PI * 2;

/** Points along a move (arcs by chords no longer than `step`). from: [x, y, z]. */
export function movePoints(from, m, step) {
  const out = [];
  if (m.arc) {
    const [ccx, ccy] = m.arc.c;
    const r = Math.hypot(from[0] - ccx, from[1] - ccy);
    const a0 = Math.atan2(from[1] - ccy, from[0] - ccx), a1 = Math.atan2(m.y - ccy, m.x - ccx);
    let sw = m.arc.cw ? a0 - a1 : a1 - a0;
    sw = ((sw % TAU) + TAU) % TAU;
    if (sw < 1e-9) sw = TAU;
    // chords within 0.00001" of the arc (a tool's edge stays on the circle it cuts)
    const maxA = r > 1e-5 ? 2 * Math.acos(Math.max(-1, 1 - 1e-5 / r)) : Math.PI;
    const n = Math.max(2, Math.ceil((r * sw) / step), Math.ceil(sw / maxA));
    for (let i = 1; i <= n; i++) {
      const a = a0 + (m.arc.cw ? -1 : 1) * (sw * i) / n;
      out.push([ccx + r * Math.cos(a), ccy + r * Math.sin(a), from[2] + ((m.z - from[2]) * i) / n]);
    }
    return out;
  }
  const L = Math.hypot(m.x - from[0], m.y - from[1], m.z - from[2]);
  const n = Math.max(1, Math.ceil(L / step));
  for (let i = 1; i <= n; i++) out.push([from[0] + ((m.x - from[0]) * i) / n, from[1] + ((m.y - from[1]) * i) / n, from[2] + ((m.z - from[2]) * i) / n]);
  return out;
}

/** A canned cycle's strokes as plain moves (rapid to R, feed to the bottom (pecks), out): what the control does. */
export function cycleMoves(c, at) {
  const out = [];
  const startZ = Math.max(at?.[2] ?? c.retract ?? c.r, c.r);
  out.push({ k: 'rapid', x: c.x, y: c.y, z: startZ });
  out.push({ k: 'rapid', x: c.x, y: c.y, z: c.r });
  const F = c.F || 10;
  if ((c.cyc === 'peck' || c.cyc === 'chipbreak') && c.q > 0) {
    let z = c.r;
    let depth = Math.min(c.r, c.top ?? c.r);
    while (z > c.z + 1e-9) {
      const next = Math.max(c.z, (z === c.r ? depth : z) - c.q);
      out.push({ k: 'feed', x: c.x, y: c.y, z: next, F });
      z = next;
      if (z > c.z + 1e-9) {
        out.push({ k: 'rapid', x: c.x, y: c.y, z: c.cyc === 'peck' ? c.r : z + 0.02 });
        out.push({ k: 'rapid', x: c.x, y: c.y, z: z + 0.01 });
      }
    }
  } else out.push({ k: 'feed', x: c.x, y: c.y, z: c.z, F });
  if (c.p) out.push({ k: 'dwell', s: c.p, x: c.x, y: c.y, z: c.z });
  const back = c.ret === 'initial' ? (c.retract ?? c.r) : c.r;
  out.push(c.cyc === 'tap' || c.cyc === 'bore' ? { k: 'feed', x: c.x, y: c.y, z: c.r, F } : { k: 'rapid', x: c.x, y: c.y, z: c.r });
  if (back > c.r) out.push({ k: 'rapid', x: c.x, y: c.y, z: back });
  return out;
}

/**
 * The program as one time line of moves (cycles opened into their strokes), seconds from the start: a tool change
 * between operations takes the machine's tool change time.
 */
export function timeline(program, machine, { lathe = false } = {}) {
  const steps = [];
  let t = 0, at = null, lastTool = null;
  const rapid = machine?.rapid || 500;
  program.forEach((p, i) => {
    if (lastTool !== null && p.tool?.number !== lastTool) t += machine?.toolChange || 0;
    lastTool = p.tool?.number ?? null;
    for (const m0 of p.moves) {
      const list = m0.k === 'cycle' ? cycleMoves(m0, at) : [m0];
      for (const m of list) {
        if (m.k === 'dwell') { steps.push({ t0: t, t1: t + (m.s || 0), i, m, from: at || [m.x, m.y, m.z] }); t += m.s || 0; continue; }
        if (m.k !== 'rapid' && m.k !== 'feed' && m.k !== 'thread') continue;
        const from = at || [m.x, m.y, m.z];
        let dt;
        if (m.k === 'rapid') dt = (Math.max(Math.abs(m.x - from[0]), Math.abs((m.y ?? 0) - (from[1] ?? 0)), Math.abs(m.z - from[2])) / rapid) * 60;
        else {
          const L = m.arc ? arcLen(from, m) : Math.hypot(m.x - from[0], (m.y ?? 0) - (from[1] ?? 0), m.z - from[2]);
          let ipm = m.F || 1;
          if (lathe && m.ipr) {
            // a feed per turn at the spindle speed there (constant surface speed held to the top speed)
            const rad = Math.max(0.05, (Math.abs(m.x) + Math.abs(from[0])) / 2);
            const rpm = m.css ? Math.min(m.maxRpm || 3000, (m.sfm * 3.82) / (2 * rad)) : (m.rpm || 500);
            ipm = Math.max(0.05, m.ipr * rpm);
          }
          dt = (L / Math.max(0.05, ipm)) * 60;
        }
        steps.push({ t0: t, t1: t + dt, i, m, from });
        t += dt;
        at = [m.x, m.y ?? 0, m.z];
      }
    }
  });
  return { steps, duration: t };
}

// ------------------------------------------------------------------ the mill
const TOL = 0.002;          // the model gouge check's tolerance (inches, across and down)
const BLK = 16;             // cells a side of the blocks whose highest point lets a move above them skip its cells

/**
 * What one program item may cut past the model (0.121): { depth (down, a chamfer's leg, a drill's point), r (the
 * envelope's radius when it is not the tool's: a thread mill's teeth reach past the hole the model has), skip (an
 * engraving along a curve: every move is the cut asked for), zone ([z0, z1] on a lathe: the thread) } - from the
 * operation itself (its info.allow).
 */
export const allowOf = (item) => item?.info?.allow || null;

/** The program a simulation plays: each item's tool centres (the control's compensation worked out) and its allowance. */
export function simProgram(items, { lathe = false } = {}) {
  return items.map((it) => {
    const R = !lathe && it.P?.comp === 'control' ? (it.tool?.d || 0) / 2 : 0;
    return { tool: it.tool, moves: R > 0 ? compensate(it.moves, R).moves : it.moves, allow: allowOf(it) };
  });
}

export class MillSim {
  /** only: 'gouge' - nothing is cut: every move is checked against the model alone (Generate's check). */
  constructor(ctx, machine = null, place = null, { only = null } = {}) {
    this.ctx = ctx;
    this.g = ctx.g;
    this.machine = machine;
    this.place = place;      // where the WCS's origin sits in the machine: { x, y, zTable (table top under the WCS origin) }
    this.only = only;
    const g = this.g;
    this.bnx = Math.ceil(g.nx / BLK); this.bny = Math.ceil(g.ny / BLK);
    // each block's highest model or fixture point (they never change)
    this.BMF = new Float32Array(this.bnx * this.bny).fill(NONE);
    this.BM = new Float32Array(this.bnx * this.bny).fill(NONE);
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const b = Math.floor(j / BLK) * this.bnx + Math.floor(i / BLK), k = j * g.nx + i;
      const m = ctx.M[k];
      if (m > this.BM[b]) this.BM[b] = m;
      const v = Math.max(m, ctx.F[k]);
      if (v > this.BMF[b]) this.BMF[b] = v;
    }
    this.reset();
  }
  reset() {
    const g = this.g;
    this.S = Float32Array.from(this.ctx.S0);
    this.Sg = Float32Array.from(this.ctx.S0);      // the stock as cut by moves that may not pass the model (the gouge measure)
    this.BS = new Float32Array(this.bnx * this.bny).fill(NONE);
    this.dirty = new Uint8Array(this.bnx * this.bny);
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const b = Math.floor(j / BLK) * this.bnx + Math.floor(i / BLK); const v = this.S[j * g.nx + i]; if (v > this.BS[b]) this.BS[b] = v; }
    this.zBottom = this.ctx.stock.box.z0;
    this.events = [];
    this.said = new Set();
    this.gouges = new Map();   // op -> { depth, at, t, event }
    this.travelWorst = new Map(); // (0.118.1 B9) op -> the furthest past the X / Y travel
    this.done = 0;          // steps applied
    this.toolNow = null;
  }
  note(kind, step, at, text) {
    const key = `${kind}|${step.i}`;
    if (this.said.has(key)) return null;
    this.said.add(key);
    const e = { kind, op: step.i, t: step.t0, at: at.map((v) => Math.round(v * 10000) / 10000), text };
    this.events.push(e);
    return e;
  }
  /**
   * (0.118.1 B9) Past the X / Y travel: one event an operation, saying the limit and how far past it the program goes
   * (the furthest it went), in the machine's own X and Y (where the setup's placement puts the WCS).
   */
  noteTravel(step, p, X, Y) {
    const m = this.machine;
    const past = (v, max) => (v < 0 ? v : v > max ? v - max : 0);
    const key = `travel|${step.i}`;
    let w = this.travelWorst?.get(key);
    if (!w) {
      (this.travelWorst ||= new Map()).set(key, w = { x: 0, y: 0, X: null, Y: null, e: this.note('travel', step, p, '') });
      if (!w.e) return;
    }
    const dx = past(X, m.travel.x), dy = past(Y, m.travel.y);
    let moved = false;
    if (Math.abs(dx) > Math.abs(w.x)) { w.x = dx; w.X = X; moved = true; }
    if (Math.abs(dy) > Math.abs(w.y)) { w.y = dy; w.Y = Y; moved = true; }
    if (!moved || !w.e) return;
    const f = (v) => String(Math.round(v * 10000) / 10000);
    const say = (ax, d, v, max) => `${ax} travel by ${f(Math.abs(d))}": the table moves ${ax} 0" to ${max}", the program goes to ${ax} ${f(v)}"`;
    const parts = [];
    if (w.x) parts.push(say('X', w.x, w.X, m.travel.x));
    if (w.y) parts.push(say('Y', w.y, w.Y, m.travel.y));
    w.e.text = `Past the machine's ${parts.join('; and its ')}`;
    w.e.at = p.map((v) => Math.round(v * 10000) / 10000);
  }
  /** The deepest a step's tool went into the model: one event per operation, its depth the most it went. */
  noteGouge(step, p, depth) {
    const have = this.gouges.get(step.i);
    if (have && have.depth >= depth) return;
    const text = `The tool cuts into the model ${depth.toFixed(4)}" (more than the ${TOL}" allowed)`;
    if (!have) { const e = this.note('gouge', step, p, text); this.gouges.set(step.i, { depth, at: p.slice(), t: step.t0, event: e }); return; }
    // the event says where it goes deepest
    have.depth = depth; have.at = p.slice();
    if (have.event) { have.event.text = text; have.event.at = p.map((v) => Math.round(v * 10000) / 10000); }
  }
  /** The highest stock (unless gouge only), model or fixture point in the blocks under a box. */
  topIn(x0, x1, y0, y1) {
    const g = this.g;
    const bi0 = Math.max(0, Math.floor((x0 - g.x0) / g.res / BLK)), bi1 = Math.min(this.bnx - 1, Math.floor((x1 - g.x0) / g.res / BLK));
    const bj0 = Math.max(0, Math.floor((y0 - g.y0) / g.res / BLK)), bj1 = Math.min(this.bny - 1, Math.floor((y1 - g.y0) / g.res / BLK));
    let top = NONE;
    for (let bj = bj0; bj <= bj1; bj++) for (let bi = bi0; bi <= bi1; bi++) {
      const b = bj * this.bnx + bi;
      if (this.only !== 'gouge') {
        if (this.dirty[b]) this.refresh(b);
        if (this.BS[b] > top) top = this.BS[b];
        if (this.BMF[b] > top) top = this.BMF[b];
      } else if (this.BM[b] > top) top = this.BM[b];
    }
    return top;
  }
  refresh(b) {
    const g = this.g, bi = b % this.bnx, bj = (b - bi) / this.bnx;
    let v = NONE;
    for (let j = bj * BLK; j < Math.min(g.ny, bj * BLK + BLK); j++) for (let i = bi * BLK; i < Math.min(g.nx, bi * BLK + BLK); i++) { const s = this.S[j * g.nx + i]; if (s > v) v = s; }
    this.BS[b] = v; this.dirty[b] = 0;
  }
  /**
   * The tool's profile for a program item: its surface height above the tip at a distance from its axis (cone tools by
   * their point), the radius it cuts (a tap: its tap drill, the hole it is fed into), the gouge envelope's radius and
   * how far down it may go past the model.
   */
  profileOf(tool, allow = null) {
    if (this._profTool === tool && this._profAllow === allow) return this._prof;
    let R = (tool.d || 0.25) / 2;
    if (tool.type === 'tap') { const row = threadRow('unified', tool.thread) || threadRow('metric', tool.thread); if (row?.tapDrillDia) R = Math.min(R, row.tapDrillDia / 2); }
    const cone = tool.type === 'drill' || tool.type === 'spot' || tool.type === 'chamfer';
    const tanH = Math.tan((((tool.tip || 118) / 2) * Math.PI) / 180);
    const tipR = (tool.tipD || 0) / 2;
    const Rg = Math.max(0, Math.min(R, allow?.r ?? R) - TOL);
    // the gouge envelope: the tool's own shape shrunk the tolerance all round (a ball by its radius, a cone square to
    // its side): a tool sliding past a wall is measured by how far it goes in, not by how tall the wall is
    const sinH = Math.sin(Math.atan(tanH));
    const fg = cone ? (rho) => Math.max(0, rho - tipR) / tanH + TOL / Math.max(0.05, sinH) : tool.type === 'flat' || tool.type === 'tap' ? () => TOL : (rho) => TOL + shapeAt(tool, Math.min(rho, Rg), -TOL);
    this._profTool = tool; this._profAllow = allow;
    this._prof = { R, f: cone ? (rho) => Math.max(0, rho - tipR) / tanH : tool.type === 'flat' || tool.type === 'tap' ? null : (rho) => shapeAt(tool, rho), fg, Rg2: Rg * Rg, allowZ: (allow?.depth || 0), skip: !!allow?.skip };
    return this._prof;
  }
  /** The tool at (x, y, tip z): what it cuts (every cell centre under it, by its true distance), and what it should not touch. */
  at(tool, p, step, rapid, prof) {
    const g = this.g, S = this.S, Sg = this.Sg, M = this.ctx.M, Fx = this.ctx.F;
    const { R, f, fg, Rg2, allowZ, skip } = prof;
    // nothing under the tool reaches up to its tip: nothing cut, nothing touched
    if (p[2] > this.topIn(p[0] - R, p[0] + R, p[1] - R, p[1] + R) + 1e-4) return;
    const only = this.only === 'gouge';
    const i0 = Math.max(0, Math.ceil((p[0] - R - g.x0) / g.res - 0.5)), i1 = Math.min(g.nx - 1, Math.floor((p[0] + R - g.x0) / g.res - 0.5));
    const j0 = Math.max(0, Math.ceil((p[1] - R - g.y0) / g.res - 0.5)), j1 = Math.min(g.ny - 1, Math.floor((p[1] + R - g.y0) / g.res - 0.5));
    let cutDeep = -Infinity, gouge = 0, fixture = false;
    const R2 = R * R + 1e-12;
    for (let j = j0; j <= j1; j++) {
      const dy = g.y0 + (j + 0.5) * g.res - p[1];
      const row = j * g.nx;
      for (let i = i0; i <= i1; i++) {
        const dx = g.x0 + (i + 0.5) * g.res - p[0];
        const d2 = dx * dx + dy * dy;
        if (d2 > R2) continue;
        const k = row + i;
        const zt = f ? p[2] + f(Math.sqrt(d2)) : p[2];
        if (!only) {
          if (S[k] > zt + 1e-4) { if (S[k] - zt > cutDeep) cutDeep = S[k] - zt; S[k] = zt; this.dirty[Math.floor(j / BLK) * this.bnx + Math.floor(i / BLK)] = 1; }
          if (Fx[k] > NONE / 2 && Fx[k] > zt + 1e-4) fixture = true;
        }
        // the model: inside the envelope (less the tolerance) nothing may stand above the tool past what it may cut
        if (!skip && d2 <= Rg2) {
          const rho = Math.sqrt(d2);
          const zg = p[2] + fg(rho) + allowZ;
          const d = M[k] - zg;
          if (d > 0) {
            // how far in: down into the tool, or in from its side, whichever is less (a wall grazed is not as deep as it
            // is tall); the gouge stock keeps the same number, so Most gouged and the check say the same
            const pen = Math.min(d, Math.sqrt(Rg2) - rho) + TOL;
            if (pen > gouge) gouge = pen;
            if (Sg[k] > M[k] - pen) Sg[k] = M[k] - pen;
          } else if (Sg[k] > zg) Sg[k] = zg;
        }
      }
    }
    if (fixture) this.note('fixture', step, p, 'The tool runs into a fixture');
    if (gouge > 0) this.noteGouge(step, p, gouge);
    if (only) return;
    if (cutDeep > 0 && rapid) this.note('rapid', step, p, 'A rapid move goes into the stock');
    if (cutDeep > (tool.fluteLen || 1) + 1e-3) this.note('shank', step, p, `The tool cuts ${cutDeep.toFixed(3)}" deep, more than its ${tool.fluteLen}" flutes: its shank rubs`);
  }
  /** The holder (and the shank above the flutes) against the stock and the fixtures, at a point. */
  holderCheck(tool, p, step) {
    const g = this.g, S = this.S, Fx = this.ctx.F;
    const hb = p[2] + (tool.stickout || tool.len || 2);
    const hr = (tool.holder?.d || 1.5) / 2;
    // block by block: a block whose highest point is under the holder is skipped (0.121: every cell under the holder
    // was read every 16 steps - most of a 3D simulation's time)
    const bi0 = Math.max(0, Math.floor((p[0] - hr - g.x0) / g.res / BLK)), bi1 = Math.min(this.bnx - 1, Math.floor((p[0] + hr - g.x0) / g.res / BLK));
    const bj0 = Math.max(0, Math.floor((p[1] - hr - g.y0) / g.res / BLK)), bj1 = Math.min(this.bny - 1, Math.floor((p[1] + hr - g.y0) / g.res / BLK));
    const hr2 = hr * hr;
    for (let bj = bj0; bj <= bj1; bj++) for (let bi = bi0; bi <= bi1; bi++) {
      const b = bj * this.bnx + bi;
      if (this.dirty[b]) this.refresh(b);
      if (Math.max(this.BS[b], this.BMF[b]) <= hb + 1e-4) continue;
      for (let j = bj * BLK; j < Math.min(g.ny, bj * BLK + BLK); j++) {
        const dy = g.y0 + (j + 0.5) * g.res - p[1];
        if (dy * dy > hr2) continue;
        for (let i = bi * BLK; i < Math.min(g.nx, bi * BLK + BLK); i++) {
          const dx = g.x0 + (i + 0.5) * g.res - p[0];
          if (dx * dx + dy * dy > hr2) continue;
          const k = j * g.nx + i;
          const top = Math.max(S[k], Fx[k]);
          if (top > hb + 1e-4) { this.note(Fx[k] > S[k] ? 'fixture' : 'holder', step, p, Fx[k] > S[k] ? 'The holder runs into a fixture' : 'The holder runs into the stock'); return; }
        }
      }
    }
  }
  travelCheck(tool, p, step) {
    const m = this.machine, pl = this.place;
    if (!m || !pl) return;
    const X = pl.x + p[0], Y = pl.y + p[1];
    const nose = pl.zTable + p[2] + gaugeLength(tool);       // the spindle nose over the table
    const [nmin, nmax] = m.noseToTable || [0, Infinity];
    if (X < -1e-6 || X > m.travel.x + 1e-6 || Y < -1e-6 || Y > m.travel.y + 1e-6) this.noteTravel(step, p, X, Y);
    else if (nose < nmin - 1e-6 || nose > nmax + 1e-6) this.note('travel', step, p, nose < nmin ? 'The spindle would go lower than the machine allows (Z travel)' : 'The tool cannot reach this low: the spindle is at the top of its Z travel');
  }
  /** Apply the time line's steps up to time t (or all), in order; going back starts again. */
  run(tl, program, { upTo = Infinity } = {}) {
    if (this._tl !== tl || (this.done > 0 && tl.steps[this.done - 1]?.t1 > upTo + 1e-9)) { this.reset(); this._tl = tl; }
    const step = this.g.res * 0.75;
    const only = this.only === 'gouge';
    for (; this.done < tl.steps.length; this.done++) {
      const s = tl.steps[this.done];
      if (s.t1 > upTo + 1e-9) break;
      const item = program[s.i];
      const tool = item.tool;
      if (!tool || s.m.k === 'dwell') continue;
      const rapid = s.m.k === 'rapid';
      const prof = this.profileOf(tool, item.allow || (tool.type === 'threadmill' ? { skip: true } : null));
      const pts = movePoints(s.from, s.m, Math.max(step, 1e-3));
      let n = 0;
      this.at(tool, s.from, s, rapid, prof);
      for (const p of pts) {
        this.at(tool, p, s, rapid, prof);
        if (!only && n++ % 16 === 0) { this.holderCheck(tool, p, s); this.travelCheck(tool, p, s); }
      }
      if (only) continue;
      this.holderCheck(tool, pts[pts.length - 1], s);
      this.travelCheck(tool, pts[pts.length - 1], s);
    }
    return this;
  }
}

/**
 * Generate's check (0.121): one operation's moves (the control's compensation worked out) against the model alone.
 * -> { depth (the most it goes in past the tolerance, 0 none), at, moves } in the WCS.
 */
export function gougeCheck(ctx, P, tool, moves, allow = null) {
  if (allow?.skip) return { depth: 0 };
  const lathe = ctx.kind === 'turn';
  const R = !lathe && P?.comp === 'control' ? (tool.d || 0) / 2 : 0;
  const mv = R > 0 ? compensate(moves, R).moves : moves;
  const program = [{ tool, moves: mv, allow }];
  const tl = timeline(program, null, { lathe });
  const sim = lathe ? new TurnSim(ctx, null, { only: 'gouge' }).run(tl, program) : new MillSim(ctx, null, null, { only: 'gouge' }).run(tl, program);
  const g = sim.gouges.get(0);
  return g ? { depth: g.depth, at: g.at } : { depth: 0 };
}

/**
 * The stock left against the model plus the stock to leave, at every cell centre over the stock: within tol, left over
 * (more than tol of material above it) and gouged (cut below it). Cells nearer a wall than `wall` are counted on their
 * own (inside corners a round tool cannot reach). -> { samples, within, over, gouge, maxOver, maxGouge, overAway, ... }
 */
export function compareMill(ctx, S, { leave = 0, tol = 0.002, wall = 0, Sg = null } = {}) {
  const { g, M, S0 } = ctx;
  // how far each cell is from a step in the model (a wall), for the inside-corner count
  const nearWall = new Uint8Array(g.N);
  if (wall > 0) {
    const rc = Math.ceil(wall / g.res);
    const steps = [];
    for (let k = 0; k < g.N; k++) {
      if (S0[k] <= NONE / 2) continue;
      const i = k % g.nx;
      const m = M[k];
      for (const q of [k - 1, k + 1, k - g.nx, k + g.nx]) {
        if (q < 0 || q >= g.N || (q === k - 1 && i === 0) || (q === k + 1 && i === g.nx - 1)) continue;
        if (Math.abs(M[q] - m) > 0.01) { steps.push(k); break; }
      }
    }
    for (const k of steps) {
      const i0 = k % g.nx, j0 = Math.floor(k / g.nx);
      for (let dj = -rc; dj <= rc; dj++) for (let di = -rc; di <= rc; di++) {
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i >= g.nx || j >= g.ny || Math.hypot(di, dj) > rc) continue;
        nearWall[j * g.nx + i] = 1;
      }
    }
  }
  const zb = ctx.stock.box.z0;
  let n = 0, within = 0, over = 0, gouge = 0, maxOver = 0, maxGouge = 0, nAway = 0, withinAway = 0, maxOverAway = 0, sumAbs = 0;
  for (let k = 0; k < g.N; k++) {
    if (S0[k] <= NONE / 2) continue;
    const want = M[k] > NONE / 2 ? M[k] + leave : zb;    // off the model: cut down to the stock's bottom (through)
    const have = Math.max(S[k], zb);
    const d = have - Math.max(want, zb);
    // gouged: below the model, as cut by the moves that may not pass it (a chamfer, a thread, an engraving apart)
    const dg = M[k] > NONE / 2 ? Math.max(Sg ? Sg[k] : S[k], zb) - M[k] : 0;
    n++;
    sumAbs += Math.abs(d);
    if (dg < -tol) { gouge++; maxGouge = Math.max(maxGouge, -dg); }
    else if (Math.abs(d) <= tol || d < 0) within++;
    else { over++; maxOver = Math.max(maxOver, d); }
    if (!nearWall[k]) { nAway++; if (Math.abs(d) <= tol) withinAway++; else if (d > 0) maxOverAway = Math.max(maxOverAway, d); }
  }
  return { samples: n, within, over, gouge, maxOver, maxGouge, meanAbs: n ? sumAbs / n : 0, samplesAway: nAway, withinAway, maxOverAway, tol, leave };
}

/**
 * How far from a wall the inside corners a program leaves reach: the largest end mill's radius (a mill), the largest
 * turning insert's nose radius (a lathe). The stock-left measure counts the cells nearer a wall than this on their own.
 */
export function cornerReach(items, lathe) {
  let r = 0;
  for (const it of items) {
    const t = it.tool || {};
    if (lathe) { if (t.type === 'turn' || t.type === 'finish') r = Math.max(r, t.noseR || 0); }
    else if (['flat', 'bull', 'ball'].includes(t.type)) r = Math.max(r, (t.d || 0) / 2);
  }
  return r || (lathe ? 0.03 : 0.125);
}

// ------------------------------------------------------------------ the lathe
export class TurnSim {
  /** only: 'gouge' - nothing is cut: every move is checked against the model's profile alone (Generate's check). */
  constructor(ctx, machine = null, { only = null } = {}) {
    this.ctx = ctx;
    this.tp = ctx.turn;
    this.machine = machine;
    this.only = only;
    this.dz = 0.002;
    this.z0 = this.tp.zBack;
    this.n = Math.max(2, Math.round((this.tp.zFront - this.tp.zBack) / this.dz) + 1);
    this.jaws = jawsOf(ctx, machine);
    this.reset();
  }
  reset() {
    this.R = new Float32Array(this.n).fill(this.tp.rStock);
    this.Rg = new Float32Array(this.n).fill(this.tp.rStock);   // the bar as cut by moves that may not pass the model
    this.Ri = new Float32Array(this.n).fill(0);
    this.parted = null;
    this.events = [];
    this.said = new Set();
    this.gouges = new Map();
    this.done = 0;
  }
  note(kind, step, at, text) {
    const key = `${kind}|${step.i}`;
    if (this.said.has(key)) return null;
    this.said.add(key);
    const e = { kind, op: step.i, t: step.t0, at: at.map((v) => Math.round(v * 10000) / 10000), text };
    this.events.push(e);
    return e;
  }
  noteGouge(step, p, depth) { return MillSim.prototype.noteGouge.call(this, step, p, depth); }
  zi(z) { return Math.round((z - this.z0) / this.dz); }
  /** The model's outside radius at z, and its bore's (0 none); null off the part. */
  modelAt(z) {
    const b = this.ctx.box;
    if (z < b.z0 + this.dz / 2 || z > b.z1 - this.dz / 2) return null;
    const bore = this.tp.bores.find((q) => z >= q.z0 - 1e-6 && z <= q.z1 + 1e-6);
    return { r: radiusAt(this.tp, z), ri: bore ? bore.r : 0 };
  }
  /** The tool's reference point at (x radius, z): turning tools by their nose (the point is the nose's centre minus the radius both ways), groove and part blades by their front corner, drills on the axis. */
  at(tool, p, step, rapid, allow = null) {
    const [x, , z] = p;
    const R = this.R, Rg = this.Rg, only = this.only === 'gouge';
    const zone = allow?.zone || null, skip = !!allow?.skip;
    let cut = 0, gouge = 0;
    // inside: the tool's edge less the tolerance along Z as well as across (a blade's side, the nose)
    const lower = (k, v, inside = true) => {
      if (k < 0 || k >= this.n) return;
      if (!only && R[k] > v + 1e-4 && R[k] > this.Ri[k]) { cut = Math.max(cut, R[k] - v); R[k] = Math.max(v, 0); }
      const zz = this.z0 + k * this.dz;
      if (!inside || skip || (zone && zz >= zone[0] - 1e-6 && zz <= zone[1] + 1e-6)) return;
      if (Rg[k] > v) Rg[k] = Math.max(v, 0);
      const m = this.modelAt(zz);
      if (m && m.r - v > TOL && m.r - v > gouge) gouge = m.r - v;
    };
    if (tool.type === 'ldrill') {
      const r = (tool.d || 0.25) / 2;
      const tanH = Math.tan((((tool.tip || 118) / 2) * Math.PI) / 180);
      for (let k = Math.max(0, this.zi(z)); k < this.n; k++) {
        const zz = this.z0 + k * this.dz;
        const rr = Math.min(r, (zz - z) * tanH);
        if (rr > this.Ri[k] + 1e-4) { if (this.R[k] > this.Ri[k]) cut = 1; if (!only) this.Ri[k] = rr; }
        if (skip) continue;
        const m = this.modelAt(zz);
        if (m && m.r > 0 && rr - m.ri > TOL && rr - m.ri > gouge) gouge = rr - m.ri;
      }
    } else if (tool.type === 'groove' || tool.type === 'part') {
      const w = tool.width || 0.125;
      for (let k = Math.ceil((z - w - this.z0) / this.dz - 1e-6); k <= Math.floor((z - this.z0) / this.dz - 1e-6); k++) { const zz = this.z0 + k * this.dz; lower(k, x, zz >= z - w + TOL && zz <= z - TOL); }
      if (!only && tool.type === 'part' && x <= 0.002) {
        const kz = this.zi(z - w);
        if (this.parted === null || kz > this.parted) this.parted = this.z0 + Math.max(0, kz) * this.dz;
      }
    } else if (tool.type === 'lthread') {
      lower(this.zi(z), x);
    } else {
      const rn = tool.noseR || 0.03;
      const xc = x + rn, zc = z + rn;    // the nose's centre (the point given is the imaginary tip)
      for (let k = this.zi(zc - rn); k <= this.zi(zc + rn); k++) {
        const dz = this.z0 + k * this.dz - zc;
        if (Math.abs(dz) > rn) continue;
        const xb = xc - Math.sqrt(rn * rn - dz * dz);
        lower(k, xb, false);
        // the gouge measure: the nose less the tolerance all round
        const rt = rn - TOL;
        if (Math.abs(dz) <= rt) lower(k, xc - Math.sqrt(rt * rt - dz * dz) + 0, true);
      }
    }
    if (gouge > 0) this.noteGouge(step, p, gouge);
    if (only) return;
    if (cut > 1e-3 && rapid) this.note('rapid', step, p, 'A rapid move goes into the stock');
    // the chuck: its jaws grip the back of the bar (the grip: as much of the bar behind the part as the jaws are long)
    const J = this.jaws;
    if (J) {
      const extent = tool.type === 'groove' || tool.type === 'part' ? (tool.width || 0.125) : tool.type === 'ldrill' ? 0 : (tool.noseR || 0.03);
      if (z - extent < J.face - 1e-4 && x < J.od / 2) this.note('fixture', step, p, 'The tool runs into the chuck');
    }
    const tr = this.machine?.travel;
    if (tr && (x > tr.x + 1e-6 || z < -tr.z - 1e-6)) this.note('travel', step, p, `Past the machine's travel (X ${tr.x}" on the radius, Z ${tr.z}")`);
  }
  run(tl, program, { upTo = Infinity } = {}) {
    if (this._tl !== tl || (this.done > 0 && tl.steps[this.done - 1]?.t1 > upTo + 1e-9)) { this.reset(); this._tl = tl; }
    for (; this.done < tl.steps.length; this.done++) {
      const s = tl.steps[this.done];
      if (s.t1 > upTo + 1e-9) break;
      const item = program[s.i];
      const tool = item.tool;
      if (!tool || s.m.k === 'dwell') continue;
      const allow = item.allow || (tool.type === 'lthread' ? { skip: true } : null);
      if (s.m.k === 'thread') {
        // a threading pass: the insert's point along the thread at its depth
        for (let z = s.m.z; z <= s.from[2]; z += this.dz) this.at(tool, [s.m.x, 0, z], s, false, allow);
        continue;
      }
      const pts = movePoints(s.from, { ...s.m, y: 0 }, this.dz);
      for (const p of pts) this.at(tool, p, s, s.m.k === 'rapid', allow);
    }
    return this;
  }
}

/**
 * The chuck's jaws on a setup's bar (0.121): they hold the bar's back, as much of it as they are long but no more than
 * the bar left behind the part (the stock's Back Offset, its grip). -> { face (z of their front), grip, od } or null.
 */
export function jawsOf(ctx, machine) {
  const ch = machine?.chuck;
  if (!ch || !ctx.turn) return null;
  const back = Math.max(0, ctx.box.z0 - ctx.turn.zBack);
  const grip = Math.min(ch.jawLength || 1, back);
  return { face: ctx.turn.zBack + grip, grip, od: ch.od || 10, jawLength: ch.jawLength || 1 };
}

/** The bar left against the model's profile plus the stock to leave, every 0.002" along the part (skip: z ranges left out). */
export function compareTurn(ctx, sim, { leave = 0, tol = 0.002, skip = [], wall = 0 } = {}) {
  const tp = ctx.turn;
  // the shoulders (a step in the radius): samples on them are the wall's, those within `wall` of them the inside corners
  const steps = [];
  for (let z = ctx.box.z0; z <= ctx.box.z1; z += tp.dz) if (Math.abs(radiusAt(tp, z + tp.dz) - radiusAt(tp, z - tp.dz)) > 0.01) steps.push(z);
  const nearStep = (z, d) => steps.some((s) => Math.abs(s - z) <= d + 1e-9);
  let n = 0, within = 0, over = 0, under = 0, maxOver = 0, maxUnder = 0, nAway = 0, withinAway = 0, maxAway = 0;
  for (let k = 0; k < sim.n; k++) {
    const z = sim.z0 + k * sim.dz;
    if (z < ctx.box.z0 + sim.dz / 2 || z > ctx.box.z1 - sim.dz / 2) continue;      // the part's end faces are its own (faced, parted)
    if (skip.some(([a, b]) => z >= a - 1e-9 && z <= b + 1e-9)) continue;
    if (nearStep(z, sim.dz * 1.01)) continue;
    const want = radiusAt(tp, z) + leave;
    const d = sim.R[k] - want;
    // cut under the model: measured on the bar as the moves that may not pass the model left it (a thread's own zone apart)
    const dg = (sim.Rg ? sim.Rg[k] : sim.R[k]) - radiusAt(tp, z);
    n++;
    if (dg < -tol) { under++; maxUnder = Math.max(maxUnder, -dg); }
    else if (Math.abs(d) <= tol || d < 0) within++;
    else { over++; maxOver = Math.max(maxOver, d); }
    if (!nearStep(z, wall)) { nAway++; if (Math.abs(d) <= tol) withinAway++; else maxAway = Math.max(maxAway, Math.abs(d)); }
  }
  // past the front face: faced off
  let front = 0;
  for (let k = 0; k < sim.n; k++) { const z = sim.z0 + k * sim.dz; if (z > ctx.box.z1 + tol && sim.R[k] > 1e-3) front = Math.max(front, z - ctx.box.z1); }
  return { samples: n, within, over, under, maxOver, maxUnder, samplesAway: nAway, withinAway, maxAway, frontLeft: front, parted: sim.parted, tol, leave };
}
