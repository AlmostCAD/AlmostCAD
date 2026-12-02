// MANUFACTURE (CAM): the turning operations (2-axis lathe, pure). x is the radius (the post writes diameters), z along
// the spindle (+ toward the tailstock, 0 at the WCS origin); a turning tool's point is its imaginary tip (the nose's
// centre less its radius both ways), a groove or part blade's its front (+Z) corner, a drill's its point.
//   tface        face the front down to the model in steps
//   trough       roughing passes along -Z, each stopping at the profile, then a pass along the profile (stock left)
//   tfinish      the front face and the profile in one pass with the finishing tool
//   tgroove      grooves the turning tools cannot reach (walls steeper than their trailing angle), plunged and finished
//   tthread      single point threading: passes of equal area down the flank (written as a threading cycle)
//   tdrill       on center, with pecks
//   tpart        the part cut off at its back
import { radiusAt } from './model.js';
import { simplify } from './grid.js';
import { timeline, jawsOf } from './sim.js';
import { threadRow, nearestThread } from '../parts/threads.js';

export const TURN_OPS = ['tface', 'trough', 'tfinish', 'tgroove', 'tthread', 'tdrill', 'tpart'];

/** The radius a turning tool can follow going toward the chuck: no descent steeper than its trailing angle. */
export function reachOf(tp, trailDeg, z0, z1, dz = tp.dz) {
  const n = Math.max(2, Math.round((z1 - z0) / dz) + 1);
  const out = new Float32Array(n);
  const s = Math.tan((Math.max(0.5, trailDeg) * Math.PI) / 180) * dz;
  for (let i = n - 1; i >= 0; i--) {
    const z = z0 + i * dz;
    const r = radiusAt(tp, z);
    out[i] = i === n - 1 ? r : Math.max(r, out[i + 1] - s);
  }
  return { z0, dz, n, R: out };
}
const at = (pr, z) => { const f = (z - pr.z0) / pr.dz; if (f <= 0) return pr.R[0]; if (f >= pr.n - 1) return pr.R[pr.n - 1]; const k = Math.floor(f), t = f - k; return pr.R[k] * (1 - t) + pr.R[k + 1] * t; };
/** The lowest tip x a nose of radius rn may have at tip z without cutting under the profile `pr` (+ leave). */
function tipMin(pr, rn, z, leave) {
  const zc = z + rn;
  let best = -Infinity;
  const n = 12;
  for (let i = -n; i <= n; i++) {
    const dz = (rn * i) / n;
    const v = at(pr, zc + dz) + leave + Math.sqrt(Math.max(0, rn * rn - dz * dz));
    if (v > best) best = v;
  }
  return best - rn;
}

/**
 * The tip's path along a profile from z0 down to z1 (every 0.005"), with the points between found by halving where the
 * path jumps across a shoulder (0.121: a straight move between a point in a groove and one on top of the wall behind it
 * cut the wall's corner). at(z) -> the tip's x at z.
 */
export function profilePath(at, z0, z1, step = 0.005) {
  const pts = [];
  const fill = (a, b, depth) => {
    const dz = Math.abs(b[1] - a[1]);
    if (depth > 12 || dz < 2e-5 || Math.abs(b[0] - a[0]) <= 2 * dz + 0.0002) { pts.push(b); return; }
    const zm = (a[1] + b[1]) / 2;
    const m = [at(zm), zm];
    fill(a, m, depth + 1); fill(m, b, depth + 1);
  };
  let prev = [at(z0), z0];
  pts.push(prev);
  for (let z = z0 - step; z >= z1 - 1e-9; z -= step) { const q = [at(z), z]; fill(prev, q, 0); prev = q; }
  return pts;
}

export function turnOp(ctx, P, tool, feeds, machine = null) {
  const tp = ctx.turn;
  const warnings = [];
  if (!tool) throw new Error('No tool: pick one (Tool)');
  // (0.118.1 B9) a bar thinner than the part (a stock diameter set too small): the passes start inside the part
  let partR = 0;
  for (const r of tp.R || []) if (r > partR) partR = r;
  if (tp.rStock < partR - 1e-4) warnings.push(`The bar (${(2 * tp.rStock).toFixed(4)}" diameter) is thinner than the part (${(2 * partR).toFixed(4)}"): set the setup's stock diameter at least that big, or leave it blank for the part's size plus radial stock`);
  const moves = [];
  const mf = { css: !!feeds.css, sfm: feeds.sfm, maxRpm: Math.min(feeds.maxRpm || 3000, P.maxRpm || Infinity), rpm: feeds.rpm };
  const rapid = (x, z) => moves.push({ k: 'rapid', x, y: 0, z });
  const feed = (x, z, ipr = feeds.ipr, f = 'cut') => moves.push({ k: 'feed', x, y: 0, z, ipr, f, ...mf });
  const xSafe = tp.rStock + (P.clearance ?? 0.1);
  const zFront = Math.max(tp.zFront, ctx.box.z1);
  const zSafe = zFront + (P.clearance ?? 0.1);
  const leaveX = P.leaveR || 0, leaveZ = P.leaveA || 0;
  // the profile runs on past the part's back by the overrun (the part off takes it)
  const zEnd = P.zEnd ?? ctx.box.z0 - (P.overrun ?? 0.06);
  const rn = tool.noseR || 0;
  const info = {};
  rapid(xSafe, zSafe);
  switch (P.type) {
    case 'tface': {
      const target = ctx.box.z1 + leaveZ;
      const step = P.stepdown || feeds.doc || 0.05;
      const n = Math.max(1, Math.ceil((tp.zFront - target) / step - 1e-9));
      const xEnd = -rn - (P.pastCenter ?? 0.01);
      for (let i = 1; i <= n; i++) {
        const z = tp.zFront - ((tp.zFront - target) * i) / n;
        rapid(xSafe, z);
        feed(xEnd, z);
        feed(xEnd + 0.02, z + 0.02, feeds.ipr, 'link');
        rapid(xSafe, z + 0.02);
      }
      info.passes = n;
      break;
    }
    case 'trough': {
      const pr = reachOf(tp, tool.trail ?? 5, zEnd, ctx.box.z1);
      const doc = P.stepdown || feeds.doc || 0.08;
      const minX = tipMin(pr, rn, zEnd, leaveX);
      let passes = 0;
      const stopOf = (x) => {
        // from the front toward the chuck until the profile rises to the pass
        for (let z = zSafe; z >= zEnd - 1e-9; z -= 0.002) if (z <= ctx.box.z1 + leaveZ + 1e-9 && tipMin(pr, rn, z - leaveZ, leaveX) > x + 1e-6) return z + 0.002;
        return zEnd + leaveZ;
      };
      let minAll = minX;
      for (let z = zEnd; z <= ctx.box.z1; z += 0.01) minAll = Math.min(minAll, tipMin(pr, rn, z, leaveX));
      for (let i = 1; i < 2000; i++) {
        let xp = tp.rStock - i * doc;
        const lastPass = xp <= minAll + 1e-6;
        if (lastPass) xp = minAll;
        const zs = stopOf(xp);
        if (zs < zSafe - 1e-6) {
          rapid(xp + 0.02, zSafe);
          rapid(xp, zSafe);
          feed(xp, zs);
          feed(xp + 0.02, zs + 0.02, feeds.ipr, 'link');
          rapid(xp + 0.02, zSafe);
          passes++;
        }
        if (lastPass) break;
      }
      // along the profile, leaving the finish stock
      const pts = profilePath((z) => tipMin(pr, rn, z - leaveZ, leaveX), ctx.box.z1 + leaveZ, zEnd);
      const s = simplify(pts, P.tolerance || 0.0005);
      rapid(s[0][0] + 0.05, zSafe);
      rapid(s[0][0] + 0.05, s[0][1] + 0.05);
      for (const [x, z] of s) feed(x, z);
      feed(Math.min(xSafe, s[s.length - 1][0] + 0.05), s[s.length - 1][1], feeds.ipr, 'link');
      rapid(xSafe, s[s.length - 1][1]);
      rapid(xSafe, zSafe);
      info.passes = passes + 1;
      break;
    }
    case 'tfinish': {
      const pr = reachOf(tp, tool.trail ?? 52, zEnd, ctx.box.z1);
      const zF = ctx.box.z1 + leaveZ;
      // the front face from the middle out, then the profile
      rapid(-rn, zSafe);
      feed(-rn, zF, feeds.ipr, 'lead');
      const x0 = tipMin(pr, rn, zF - 0.001, leaveX);
      const pts = [[x0, zF], ...profilePath((z) => tipMin(pr, rn, z, leaveX), zF - 0.005, zEnd)];
      const s = simplify(pts, P.tolerance || 0.0005);
      for (const [x, z] of s) feed(x, z);
      const last = s[s.length - 1];
      feed(Math.min(xSafe, last[0] + 0.05), last[1], feeds.ipr, 'link');
      rapid(xSafe, last[1]);
      rapid(xSafe, zSafe);
      info.passes = 1;
      break;
    }
    case 'tgroove': {
      const w = tool.width || 0.125;
      const grooves = groovesOf(ctx, P);
      if (!grooves.length) { warnings.push('No groove on the profile: none of its walls is steeper than the turning tools can follow'); break; }
      // the blade comes in along Z above the bar and down to just over the profile under its whole width (0.121: it came
      // along Z at the groove's opening and its back ran into the shoulder in front of the groove)
      const clearX = (z0, z1) => { let m = 0; for (let zz = z0 - 0.005; zz <= z1 + 0.005; zz += tp.dz) m = Math.max(m, radiusAt(tp, zz)); return Math.min(xSafe, m + leaveX + (P.clearance ?? 0.05)); };
      let cur = null;
      const goTo = (z) => {
        const xIn = clearX(z - w, z);
        if (!cur) { rapid(xSafe, z); rapid(xIn, z); }
        else { const xm = Math.max(cur.x, clearX(Math.min(cur.z, z) - w, Math.max(cur.z, z))); if (cur.x < xm - 1e-9) rapid(xm, cur.z); rapid(xm, z); if (xm > xIn + 1e-9) rapid(xIn, z); }
        cur = { x: xIn, z };
        return xIn;
      };
      for (const gv of grooves) {
        const width = gv.z1 - gv.z0;
        if (w > width + 1e-4) { warnings.push(`A groove ${width.toFixed(4)}" wide is narrower than the ${w}" blade`); continue; }
        const floor = gv.floor + leaveX;
        const peck = P.peck || 0;
        const plunge = (z) => {
          const xIn = goTo(z);
          if (peck > 0) { for (let x = xIn - peck; x > floor; x -= peck) { feed(Math.max(floor, x), z); rapid(Math.max(floor, x) + 0.01, z); } }
          feed(floor, z);
          rapid(xIn, z);
        };
        rapid(xSafe, zSafe);
        // roughing plunges from the front wall back, 80% of the blade apart, the last on the back wall
        const zs = [];
        for (let z = gv.z1 - leaveZ; z > gv.z0 + w + leaveZ + 1e-9; z -= 0.8 * w) zs.push(z);
        zs.push(gv.z0 + w + leaveZ);
        for (const z of zs) plunge(z);
        // finish: down the front wall, along the floor, up the back wall
        goTo(gv.z1);
        feed(gv.floor, gv.z1, feeds.ipr, 'finish');
        feed(gv.floor, gv.z0 + w, feeds.ipr, 'finish');
        feed(clearX(gv.z0, gv.z0 + w), gv.z0 + w, feeds.ipr, 'link');
        rapid(xSafe, gv.z0 + w);
        rapid(xSafe, zSafe);
        cur = null;
      }
      info.grooves = grooves.length;
      break;
    }
    case 'tthread': {
      const zS = P.zStart ?? ctx.box.z1;
      const L = P.length || threadLength(ctx, zS);
      const zE = zS - L;
      const od = 2 * radiusAt(tp, zS - Math.min(L / 2, 0.05));
      const designation = P.designation || nearestThread('unified', od, false);
      const row = designation ? threadRow('unified', designation) || threadRow('metric', designation) : null;
      if (!row) { warnings.push(`No thread in the library fits a ${od.toFixed(4)}" diameter: name the thread`); break; }
      if (Math.abs(row.d - od) > 0.02) warnings.push(`The diameter there is ${od.toFixed(4)}", ${row.designation} wants ${row.d.toFixed(4)}"`);
      const depth = (row.d - row.minorExt) / 2;
      const first = P.firstCut || Math.min(depth / 3, 0.012);
      const tm = { css: false, rpm: feeds.threadRpm || 500 };
      const xs = row.d / 2 + 0.05, zs = zS + 3 * row.pitch;
      const cuts = [];
      for (let k = 1; ; k++) { const d = Math.min(depth, first * Math.sqrt(k)); cuts.push(d); if (d >= depth - 1e-9) break; if (k > 60) break; }
      for (let i = 0; i < (P.spring ?? 1); i++) cuts.push(depth);
      moves.push({ k: 'tcycle', x: row.d / 2 - depth, z: zE, zStart: zs, xStart: xs, pitch: row.pitch, depth, first, minDepth: P.minCut ?? 0.002, spring: P.spring ?? 1, angle: 60, passes: cuts.length, designation: row.designation, major: row.d });
      for (const d of cuts) {
        const shift = (d - cuts[0]) * Math.tan((29.5 * Math.PI) / 180);
        moves.push({ k: 'rapid', x: xs, y: 0, z: zs - shift, inCycle: true });
        moves.push({ k: 'rapid', x: row.d / 2 - d, y: 0, z: zs - shift, inCycle: true });
        moves.push({ k: 'thread', x: row.d / 2 - d, y: 0, z: zE, pitch: row.pitch, ipr: row.pitch, ...tm, inCycle: true });
        moves.push({ k: 'rapid', x: xs, y: 0, z: zE, inCycle: true });
      }
      moves.push({ k: 'rapid', x: xs, y: 0, z: zs });
      info.designation = row.designation; info.passes = cuts.length; info.zone = [zE, zS];
      // the thread is the cut asked for: the model's diameter is smooth
      info.allow = { zone: [zE - 0.01, zS + 0.01] };
      break;
    }
    case 'tdrill': {
      const bore = tp.bores.slice().sort((a, b) => a.z0 - b.z0)[0];
      const depth = P.depth || (bore ? ctx.box.z1 - bore.z0 : 0);
      if (!(depth > 0)) { warnings.push('No hole on the axis: give the depth to drill'); break; }
      const tipLen = tool.tip ? ((tool.d || 0.25) / 2) / Math.tan(((tool.tip / 2) * Math.PI) / 180) : 0;
      const through = bore && bore.z0 <= ctx.box.z0 + 1e-3;
      const z = ctx.box.z1 - depth - (through || P.fullDiameter ? tipLen : 0) - (through ? (P.breakthrough ?? 0.02) : 0);
      rapid(0, zSafe);
      moves.push({ k: 'cycle', cyc: P.peck > 0 ? 'peck' : 'drill', x: 0, y: 0, z, r: zFront + 0.1, top: zFront, q: P.peck || 0, ret: 'r', retract: zSafe, f: 'plunge', F: Math.max(0.1, feeds.ipr * (feeds.rpm || 1000)), ipr: feeds.ipr, rpm: feeds.rpm, lathe: true, d: tool.d });
      rapid(0, zSafe);
      info.depth = depth;
      // a center hole the model leaves out is the cut asked for
      if (!bore) info.allow = { skip: true };
      break;
    }
    case 'tpart': {
      const w = tool.width || 0.125;
      const z = P.z ?? ctx.box.z0;        // the blade's front corner on the part's back face
      const xEnd = P.toX ?? -0.01;
      const peck = P.peck || 0;
      rapid(xSafe, z);
      let x = tp.rStock + 0.02;
      const slow = Math.max(0.1, P.slowAt ?? 0.1);
      if (peck > 0) {
        while (x - peck > xEnd + slow) { x -= peck; feed(x, z); rapid(x + 0.01, z); }
      }
      feed(xEnd + slow, z);
      feed(xEnd, z, feeds.ipr * 0.5);
      rapid(xSafe, z);
      rapid(xSafe, zSafe);
      info.at = z; info.width = w;
      break;
    }
    default: throw new Error(`Unknown turning operation "${P.type}"`);
  }
  // the chuck's jaws (0.121): a move whose tool reaches into them is said here, as Generate makes it
  const J = jawsOf(ctx, machine);
  if (J) {
    const ext = tool.type === 'groove' || tool.type === 'part' ? (tool.width || 0.125) : tool.type === 'ldrill' ? 0 : (tool.noseR || 0.03);
    const hit = moves.find((m) => m.x !== undefined && m.k !== 'tcycle' && m.z - ext < J.face - 1e-4 && m.x < J.od / 2);
    if (hit) warnings.push(`The tool reaches into the chuck's jaws at Z${(hit.z - ext).toFixed(4)} (they hold the bar's last ${J.grip.toFixed(4)}" from Z${J.face.toFixed(4)} back): give the setup more Back Offset (Grip)`);
  }
  const tl = timeline([{ tool, moves }], null, { lathe: true });
  const stats = { time: tl.duration, cutTime: tl.steps.filter((s) => s.m.k !== 'rapid').reduce((t, s) => t + s.t1 - s.t0, 0) };
  stats.rapidTime = stats.time - stats.cutTime;
  return { moves, warnings, info, stats, heights: { xSafe, zSafe } };
}

/** The grooves on the profile: stretches the turning tools cannot reach (walls steeper than `reach` degrees). */
export function groovesOf(ctx, P = {}) {
  const tp = ctx.turn;
  // what the roughing insert can follow toward the chuck: a dip it cannot follow that rises again behind is a groove
  const pr = reachOf(tp, P.reachAngle ?? 5, ctx.box.z0, ctx.box.z1);
  const out = [];
  let cur = null;
  for (let i = 0; i < pr.n; i++) {
    const z = pr.z0 + i * pr.dz;
    const r = radiusAt(tp, z);
    const deep = pr.R[i] - r > 0.003;
    if (deep) { if (!cur) cur = { z0: z, z1: z, floor: r, top: pr.R[i] }; cur.z1 = z; cur.floor = Math.min(cur.floor, r); cur.top = Math.max(cur.top, pr.R[i]); }
    else if (cur) { out.push(cur); cur = null; }
  }
  // a dip still open at the part's back end is no groove (a back taper, the end of the part)
  return out.map((g) => ({ ...g, z0: g.z0 - pr.dz, z1: g.z1 + pr.dz })).filter((g) => g.z1 - g.z0 > 0.01 && g.z0 > ctx.box.z0 + 2 * pr.dz);
}

/** How long the front's straight diameter runs (a thread's default length). */
function threadLength(ctx, zS) {
  const tp = ctx.turn;
  const r0 = radiusAt(tp, zS - 0.01);
  let z = zS - 0.01;
  while (z > ctx.box.z0 && Math.abs(radiusAt(tp, z) - r0) < 0.002) z -= 0.005;
  return Math.max(0.1, zS - z - 0.01);
}
