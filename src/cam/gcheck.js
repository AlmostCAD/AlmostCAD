// MANUFACTURE (CAM): every program checked as the machine would run it (pure). The posted text is read back - G00 /
// G01 / G02 / G03 (I J), G17 / G18, G20 / G21, G90 / G91, G41 / G42 / G40, G43 H, T M06, the canned drilling cycles
// (G81 G82 G83 G73 G84 G85 G86, G98 / G99, G80), a lathe's diameters, G32, G74 and G76 - then played on the setup's
// stock (the backplot) and checked:
//   it stays in the machine's travel          cut moves inside the stock plus the tool
//   no rapid into the stock (below retract)   the holder and the fixtures missed
//   every arc closed (its end on its circle)  the tool numbers match the setup's tools (T, H, D)
//   no move into the model (0.121: the tool's envelope, the control's compensation worked out, what an operation may
//   cut past the model allowed - a chamfer's leg, a thread, an engraving); G33.1 (a rigid tap) read as the tap it is
//
//   readProgram(text, { lathe }) -> { segments: [{ T, moves }], tools: [{ T, H, D, line }], warnings, units, ended }
//   checkProgram(text, ctx, { tools, machine, place, lathe }) -> { checks: [{ sev, text, line }], time, segments }
import { stripComments, readWords } from '../shop/gcode.js';
import { MillSim, TurnSim, timeline } from './sim.js';
import { compensate } from './comp.js';

const MM = 25.4;
const ARC_TOL = 0.0005;

export function readProgram(text, { lathe = false } = {}) {
  const rows = String(text ?? '').split(/\r\n|\r|\n/);
  const warnings = [];
  const segments = [];
  const tools = [];
  const st = { x: 0, y: 0, z: lathe ? 0 : 0, abs: true, scale: 1, motion: 0, F: 0, cyc: null, ret: 98, initZ: 0, T: null, H: null, D: null, comp: 0, css: false, sfm: 0, rpm: 0, maxRpm: 0, cycR: null, cycZ: null, cycQ: 0, cycP: 0 };
  let units = null, ended = false;
  let seg = null;
  let g76 = null;
  let g74r = 0.02;
  const pos = () => [st.x, st.y, st.z];
  // a control with no tool changer (M06 nowhere): a T word alone calls the tool
  const noM6 = !lathe && !rows.some((r) => /\bM0?6\b/i.test(stripComments(r)));
  const push = (m) => { if (!seg) { seg = { T: st.T, moves: [] }; segments.push(seg); } seg.moves.push(m); };
  for (let n = 0; n < rows.length; n++) {
    const line = n + 1;
    if (/^\s*%/.test(rows[n])) continue;
    const { words, rest } = readWords(stripComments(rows[n]));
    if (ended) { if (words.length) warnings.push({ line, text: 'Text after the end of the program was not read' }); break; }
    if (rest) warnings.push({ line, text: `Could not read "${rest}"` });
    if (!words.length) continue;
    const gs = [], ms = [], ax = {};
    for (const w of words) { if (w.letter === 'G') gs.push(w.v); else if (w.letter === 'M') ms.push(w.v); else ax[w.letter] = w.v; }
    for (const g of gs) {
      if (g === 20) { units = units || 'in'; st.scale = 1; }
      else if (g === 21) { units = units || 'mm'; st.scale = 1 / MM; }
    }
    let motion = null, cycNow = null, g76now = false, g74now = false, g50 = false, dwell = false, rigidTap = false;
    for (const g of gs) {
      if ([0, 1, 2, 3].includes(g)) motion = g;
      else if (g === 32) motion = 32;
      else if (g === 90) st.abs = true;
      else if (g === 91) st.abs = false;
      else if (g === 98 || g === 99) st.ret = g;
      else if (g === 80) st.cyc = null;
      else if ([73, 81, 82, 83, 84, 85, 86].includes(g)) cycNow = g;
      else if (g === 41 || g === 42) st.comp = g;
      else if (g === 40) st.comp = 0;
      else if (g === 43) st.H = ax.H ?? st.H;
      else if (g === 49) st.H = null;
      else if (g === 76) g76now = true;
      else if (g === 74) g74now = true;
      else if (g === 96) st.css = true;
      else if (g === 97) st.css = false;
      else if (g === 50) g50 = true;
      else if (g === 4) dwell = true;
      else if (Math.abs(g - 33.1) < 1e-6) rigidTap = true;
      else if (g === 28 || g === 53) { /* home / machine coordinates: a move to the machine's zero, read as going up and out of the way */ motion = 'home'; }
    }
    if (ax.D !== undefined) st.D = ax.D;
    if (ax.F !== undefined) st.F = ax.F * (lathe ? 1 : st.scale);
    if (ax.S !== undefined) { if (g50) st.maxRpm = ax.S; else if (st.css) st.sfm = ax.S; else st.rpm = ax.S; }
    if (ax.T !== undefined) {
      if (lathe) { const T = Math.floor(ax.T / 100) || ax.T; const off = ax.T % 100; st.T = T; tools.push({ T, H: off, D: null, line }); seg = null; }
      else if (ms.includes(6) || noM6) { st.T = ax.T; tools.push({ T: ax.T, H: null, D: null, line }); seg = null; }
      else st.nextT = ax.T;
    }
    if (ms.includes(6) && ax.T === undefined && st.nextT !== undefined) { st.T = st.nextT; tools.push({ T: st.T, H: null, D: null, line }); seg = null; }
    if (gs.includes(43) && tools.length) tools[tools.length - 1].H = ax.H;
    if ((gs.includes(41) || gs.includes(42)) && tools.length) tools[tools.length - 1].D = ax.D ?? st.D;
    if (cycNow !== null) { st.cyc = cycNow; st.initZ = st.z; st.cycR = ax.R !== undefined ? ax.R * st.scale : st.cycR; st.cycZ = ax.Z !== undefined ? ax.Z * st.scale : st.cycZ; st.cycQ = ax.Q !== undefined ? ax.Q * st.scale : st.cycQ; st.cycP = ax.P !== undefined ? ax.P : st.cycP; }
    if (motion !== null && motion !== 'home') { st.motion = motion; if (st.cyc && cycNow === null) st.cyc = null; }
    const sc = st.scale;
    const toX = ax.X !== undefined ? (lathe ? (ax.X * sc) / 2 : ax.X * sc) : null;
    const toY = ax.Y !== undefined ? ax.Y * sc : null;
    const toZ = ax.Z !== undefined ? ax.Z * sc : null;
    if (motion === 'home') {
      // G28 / G53: up to the machine's home (out of the way): the Z up only as far as the program's highest point
      if (toZ !== null || gs.includes(28)) { st.z = Math.max(st.z, st.homeZ ?? st.z); }
      continue;
    }
    if (dwell) { push({ k: 'dwell', s: (ax.P ?? 0) / (ax.P > 50 ? 1000 : 1), line }); continue; }
    if (lathe && g76now) {
      if (ax.X === undefined) { g76 = { first: true }; continue; }
      // the second line: the thread's root, its end, depth (P) and first cut (Q) in 0.0001"
      const depth = (ax.P || 0) / 10000, first = (ax.Q || 0) / 10000, pitch = st.F;
      const xs = st.x, zs = st.z, root = toX;
      const xMajor = root + depth;
      for (let k = 1; k < 200; k++) {
        const d = Math.min(depth, first * Math.sqrt(k));
        const sh = (d - first) * Math.tan((29.5 * Math.PI) / 180);
        push({ k: 'rapid', x: xs, y: 0, z: zs - sh, line });
        push({ k: 'rapid', x: xMajor - d, y: 0, z: zs - sh, line });
        push({ k: 'thread', x: xMajor - d, y: 0, z: toZ, pitch, ipr: pitch, rpm: st.rpm || 500, line });
        push({ k: 'rapid', x: xs, y: 0, z: toZ, line });
        push({ k: 'rapid', x: xs, y: 0, z: zs, line });
        if (d >= depth - 1e-9) break;
      }
      st.x = xs; st.z = zs; g76 = null;
      continue;
    }
    if (lathe && g74now) {
      if (ax.Z === undefined) { g74r = (ax.R ?? 0.02) * sc; continue; }
      push({ k: 'cycle', cyc: 'peck', x: 0, y: 0, z: toZ, r: st.z, top: st.z, q: (ax.Q || 0) / 10000, ret: 'r', retract: st.z, F: st.F * (st.rpm || 1000), ipr: st.F, line });
      continue;
    }
    const hasMove = toX !== null || toY !== null || toZ !== null;
    if (rigidTap && !lathe) {
      // G33.1 Z K: down to Z in step with the spindle, then back up to where it started (a rigid tap)
      const x = toX ?? st.x, y = toY ?? st.y;
      push({ k: 'cycle', cyc: 'tap', x, y, z: toZ ?? st.z, r: st.z, top: st.z, q: 0, p: 0, ret: 'r', retract: st.z, F: (ax.K ?? 0) * sc * (st.rpm || 1), line });
      st.x = x; st.y = y;
      continue;
    }
    if (st.cyc && hasMove && !lathe) {
      const x = toX ?? st.x, y = toY ?? st.y;
      const cyc = { 81: 'drill', 82: 'dwell', 83: 'peck', 73: 'chipbreak', 84: 'tap', 85: 'bore', 86: 'boreStop' }[st.cyc];
      push({ k: 'cycle', cyc, x, y, z: st.cycZ, r: st.cycR, top: st.cycR, q: st.cycQ, p: (st.cycP || 0) / 1000, ret: st.ret === 98 ? 'initial' : 'r', retract: st.initZ, F: st.F, line });
      st.x = x; st.y = y; st.z = st.ret === 98 ? st.initZ : st.cycR;
      continue;
    }
    if (hasMove) {
      const from = pos();
      const to = [toX ?? (st.abs ? st.x : st.x), toY ?? st.y, toZ ?? st.z];
      if (!st.abs) { if (toX !== null) to[0] = st.x + toX; if (toY !== null) to[1] = st.y + toY; if (toZ !== null) to[2] = st.z + toZ; }
      const m = { k: st.motion === 0 ? 'rapid' : st.motion === 32 ? 'thread' : 'feed', x: to[0], y: lathe ? 0 : to[1], z: to[2], F: st.F, line };
      if (lathe && m.k !== 'rapid') { m.ipr = st.F; m.css = st.css; m.sfm = st.sfm; m.maxRpm = st.maxRpm || 3000; m.rpm = st.rpm; if (m.k === 'thread') m.pitch = st.F; }
      if (!lathe && (st.motion === 2 || st.motion === 3)) {
        const c = [from[0] + (ax.I ?? 0) * sc, from[1] + (ax.J ?? 0) * sc];
        const r0 = Math.hypot(from[0] - c[0], from[1] - c[1]), r1 = Math.hypot(to[0] - c[0], to[1] - c[1]);
        if (Math.abs(r1 - r0) > ARC_TOL) warnings.push({ line, text: `An arc does not close: its end is ${Math.abs(r1 - r0).toFixed(4)}" off its circle`, arc: true });
        if (ax.I === undefined && ax.J === undefined) warnings.push({ line, text: 'An arc with no I or J', arc: true });
        m.arc = { c, cw: st.motion === 2 };
      }
      if (!lathe && (gs.includes(41) || gs.includes(42))) m.comp = gs.includes(41) ? 'left' : 'right';
      else if (!lathe && gs.includes(40) && st.compWas) m.comp = 'off';
      st.compWas = st.comp;
      push(m);
      st.x = to[0]; st.y = to[1]; st.z = to[2];
      st.homeZ = Math.max(st.homeZ ?? -Infinity, st.z);
    }
    if (ms.includes(30) || ms.includes(2)) ended = true;
  }
  return { segments, tools, warnings, units: units || 'in', ended };
}

/**
 * What a setup's operations tell the check about each tool (0.121): what it may cut past the model (the operations'
 * own allowances, merged) and the radius its compensation offsets by (in control: the tool's radius; wear: 0).
 * items: programOf's [{ tool, P, info }] -> { allow: Map(T -> allow), compR: Map(T -> R) }
 */
export function checkMaps(items) {
  const allow = new Map(), compR = new Map();
  for (const it of items) {
    const T = it.tool?.number;
    if (T === undefined) continue;
    const a = it.info?.allow || null, have = allow.has(T) ? allow.get(T) : undefined;
    if (have === undefined) allow.set(T, a);
    else if (have && a) allow.set(T, { skip: have.skip || a.skip, depth: Math.max(have.depth || 0, a.depth || 0), ...(have.r !== undefined || a.r !== undefined ? { r: Math.min(have.r ?? Infinity, a.r ?? Infinity) } : {}), ...(have.zone || a.zone ? { zone: [Math.min(have.zone?.[0] ?? Infinity, a.zone?.[0] ?? Infinity), Math.max(have.zone?.[1] ?? -Infinity, a.zone?.[1] ?? -Infinity)] } : {}) });
    else allow.set(T, null);
    if (it.P?.comp === 'control') compR.set(T, (it.tool.d || 0) / 2);
    else if (it.P?.comp === 'wear') compR.set(T, 0);
  }
  return { allow, compR };
}

/**
 * The program read back and played on the setup's stock: the checks a person reads before it goes to the machine.
 * tools: the setup's tools by number; place: where the WCS sits in the machine (mill).
 */
export function checkProgram(text, ctx, { tools, machine, place = null, lathe = false, allow = null, compR = null } = {}) {
  const r = readProgram(text, { lathe });
  const checks = [];
  const add = (sev, t, line) => checks.push({ sev, text: t, ...(line ? { line } : {}) });
  for (const w of r.warnings.slice(0, 20)) add(w.arc ? 'error' : 'warn', w.text, w.line);
  if (!r.ended) add('error', 'The program never ends (no M30 / M02)');
  if (r.units !== 'in') add('info', 'The program is in millimeters (G21)');
  // the tool numbers
  const byNum = new Map((tools || []).map((t) => [t.number, t]));
  for (const t of r.tools) {
    if (!byNum.has(t.T)) add('error', `T${t.T} is not one of the setup's tools`, t.line);
    if (t.H !== null && t.H !== undefined && t.H !== t.T) add('error', `T${t.T} takes the length offset H${t.H}: another tool's`, t.line);
    if (t.D !== null && t.D !== undefined && t.D !== t.T) add('warn', `T${t.T} takes the diameter offset D${t.D}: another tool's`, t.line);
  }
  if (!r.tools.length) add('error', 'No tool is called (T)');
  // the backplot: played on the stock
  // the tool where the control puts it: its compensation (the D register: the tool's radius, or what the setup's
  // operations say - wear only: 0) worked out; what each tool's operations may cut past the model
  const program = r.segments.map((s) => {
    const tool = byNum.get(s.T) || null;
    const R = lathe || !tool ? 0 : (compR?.get?.(s.T) ?? (tool.d || 0) / 2);
    const c = compensate(s.moves, R);
    for (const pr of c.problems.slice(0, 5)) add('error', pr.text, pr.line);
    return { tool, moves: c.moves, allow: allow?.get?.(s.T) || null };
  });
  const tl = timeline(program, machine, { lathe });
  let sim;
  if (lathe) sim = new TurnSim(ctx, machine).run(tl, program);
  else sim = new MillSim(ctx, machine, place).run(tl, program);
  const words = { rapid: 'error', holder: 'error', fixture: 'error', shank: 'warn', travel: 'error', gouge: 'error' };
  for (const e of sim.events) add(words[e.kind] || 'warn', `${e.text} at X${e.at[0]} ${lathe ? '' : `Y${e.at[1]} `}Z${e.at[2]}`);
  // cut moves inside the stock plus the tool
  let outside = 0, firstLine = null;
  const sb = ctx.stock.box;
  for (const seg of program) {
    const t = seg.tool;
    if (!t) continue;
    // the stock plus the tool and a little room for leads (a lead-out under the control's compensation runs out further)
    const D = (lathe ? (t.width || t.noseR * 2 || 0.1) : (t.d || 0.25)) + 0.25;
    for (const m of seg.moves) {
      if (m.k !== 'feed' && m.k !== 'cycle' && m.k !== 'thread') continue;
      let out;
      if (lathe) out = m.x > ctx.turn.rStock + D + 1e-6 || m.z < ctx.turn.zBack - 1e-6 || m.z > ctx.turn.zFront + D + 1e-6;
      else out = m.x < sb.x0 - D - 1e-6 || m.x > sb.x1 + D + 1e-6 || m.y < sb.y0 - D - 1e-6 || m.y > sb.y1 + D + 1e-6 || m.z < sb.z0 - D - 1e-6 || (m.k !== 'cycle' && m.z > sb.z1 + 1 + 1e-6);
      if (out) { outside++; firstLine = firstLine ?? m.line; }
    }
  }
  if (outside) add('error', `${outside} cutting move${outside === 1 ? '' : 's'} outside the stock and the tool`, firstLine);
  const errors = checks.filter((c) => c.sev === 'error').length;
  if (!errors) add('ok', `Checked: ${r.tools.length} tool${r.tools.length === 1 ? '' : 's'}, ${tl.steps.length} moves played on the stock, nothing out of place`);
  return { checks, time: tl.duration, segments: r.segments, sim, errors };
}
