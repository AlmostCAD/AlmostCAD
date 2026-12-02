// MANUFACTURE (CAM): post processing - a setup's toolpaths written as the program a control reads (pure). The posts
// are data (data/posts.json): generic Fanuc, Haas, LinuxCNC and GRBL mills and a generic Fanuc lathe. Inch (G20) unless
// asked; the program number, a tool list, tool changes (T M06, G43 H), the spindle and coolant, the work offset (G54..),
// arcs as G02 / G03 with I J (helixes with Z), the cutter compensation (G41 / G42 D, G40), canned drilling cycles where
// the post has them (else written out as moves); a lathe's X in diameters, G96 / G50 surface speed, G76 threading.
//
//   POSTS, postOf(id)
//   postSetup(setup, items, post, opts) -> { text, warnings, lines }
//     items = [{ name, type, tool, feeds { rpm, sfm, maxRpm, css }, coolant, moves }] in order
import POSTS_JSON from './data/posts.json' with { type: 'json' };
import { cycleMoves } from './sim.js';

export const POSTS = POSTS_JSON.posts;
export const postOf = (id) => POSTS.find((p) => p.id === id) || null;

const MM = 25.4;
/** A number as the post writes it: its decimals, no trailing zeros, a trailing point on whole numbers where asked. */
export function fmtNum(v, post, scale = 1) {
  let s = (Math.round(v * scale * 10 ** post.decimals) / 10 ** post.decimals).toFixed(post.decimals);
  if (s.includes('.')) s = s.replace(/0+$/, '');
  if (s.endsWith('.')) s = post.trailingDot ? s : s.slice(0, -1);
  if (s === '-0' || s === '-0.') s = post.trailingDot ? '0.' : '0';
  if (post.trailingDot && !s.includes('.')) s += '.';
  return s;
}
const comment = (t) => `(${String(t).toUpperCase().replace(/°/g, ' DEG').replace(/"/g, ' IN').replace(/[^\x20-\x7E]/g, '').replace(/[()]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60)})`;
const two = (n) => String(n).padStart(2, '0');

export function postSetup(setup, items, post, { units = 'in', programNumber = 1001, name = '', wcs = 54, machine = null } = {}) {
  if (!post) throw new Error('No post chosen');
  const lathe = post.kind === 'turn';
  if (lathe !== (setup.kind === 'turn')) throw new Error(`The ${post.name} post writes ${lathe ? 'lathe' : 'mill'} programs: the setup is a ${setup.kind === 'turn' ? 'turning' : 'milling'} setup`);
  // a control with no cutter compensation (GRBL) cannot run G41 / G42: refused, not written for the machine to stop on (0.118)
  if (post.cutterComp === false) {
    const under = items.filter((it) => it.moves?.some((m) => m.comp === 'left' || m.comp === 'right'));
    if (under.length) throw new Error(`The ${post.name} post has no cutter compensation (G41 / G42): ${under.map((it) => it.name).join(', ')} ${under.length === 1 ? 'has' : 'have'} Compensation set to In control or Wear. Set Compensation to In computer, or pick another post`);
  }
  const sc = units === 'mm' ? MM : 1;
  const out = [];
  const warnings = [];
  let seq = 0;
  const emit = (s) => { out.push(post.lineNumbers && s && !s.startsWith('%') && !s.startsWith('(') && !/^O\d/.test(s) ? `N${(seq += 10)} ${s}` : s); };
  const n = (v) => fmtNum(v, post, sc);
  const fe = (v) => fmtNum(v, { ...post, decimals: lathe ? 4 : (units === 'mm' ? 0 : 1) }, sc);
  if (post.percent) emit('%');
  if (post.programNumber) emit(`O${String(Math.max(1, Math.min(9999, Math.round(programNumber)))).padStart(4, '0')}${name ? ` ${comment(name)}` : ''}`);
  else if (name) emit(comment(name));
  // the tool list
  const seen = new Set();
  for (const it of items) {
    if (!it.tool || seen.has(it.tool.number)) continue;
    seen.add(it.tool.number);
    if (post.toolComment) emit(comment(`T${it.tool.number} ${it.tool.desc || it.tool.type}${it.tool.d ? ` D${fmtNum(it.tool.d, { ...post, trailingDot: false })}` : ''}`));
  }
  emit(units === 'mm' ? 'G21' : 'G20');
  emit(post.safeStart);
  let toolNow = null;
  const st = { x: null, y: null, z: null, g: null, f: null, comp: false };
  const reset = () => { st.x = st.y = st.z = st.g = st.f = null; };
  // the machine's limits (0.121): a spindle speed or a feed past them is written at the limit, and said
  const maxRpm = machine?.maxRpm || Infinity, maxFeed = machine?.maxFeed || Infinity;
  const held = (v, max, what, it) => { if (v > max) { warnings.push(`${it.name}: the ${what} ${Math.round(v)} is past the machine's ${Math.round(max)}: written as ${Math.round(max)}`); return max; } return v; };
  for (const it0 of items) {
    const tool = it0.tool;
    let it = it0;
    if (!lathe && it.moves.some((m) => m.F > maxFeed)) { held(Math.max(...it.moves.map((m) => m.F || 0)), maxFeed, 'feed (in/min)', it); it = { ...it, moves: it.moves.map((m) => (m.F > maxFeed ? { ...m, F: maxFeed } : m)) }; }
    const f0 = it.feeds || {};
    it = { ...it, feeds: { ...f0, ...(f0.rpm ? { rpm: held(f0.rpm, maxRpm, 'spindle speed (rpm)', it) } : {}), ...(f0.maxRpm ? { maxRpm: Math.min(f0.maxRpm, maxRpm) } : {}), ...(f0.threadRpm ? { threadRpm: Math.min(f0.threadRpm, maxRpm) } : {}) } };
    emit(comment(it.name));
    const change = toolNow !== tool.number;
    if (change) {
      if (toolNow !== null) endTool(emit, post, lathe);
      if (lathe) emit(`T${two(tool.number)}${two(tool.number)}${post.toolComment ? ` ${comment(tool.desc || tool.type)}` : ''}`);
      else if (post.toolChange) emit(post.toolChange.replace('{T}', tool.number));
      else { emit(comment(`Change to T${tool.number} ${tool.desc || ''}`)); emit(`T${tool.number}`); emit(post.manualToolChange || 'M00'); }
      toolNow = tool.number;
      reset();
    }
    // the spindle
    const f = it.feeds || {};
    if (lathe) {
      if (f.css) { emit(`G50 S${Math.round(f.maxRpm || 3000)}`); emit(`G96 S${Math.round(f.sfm || 500)} M03`); }
      else emit(`G97 S${Math.round(f.rpm || f.threadRpm || 500)} M03`);
    } else {
      emit(`S${Math.round(f.rpm || 1000)} M03`);
      if (change || it0 === items[0]) emit(`G${wcs}`);
    }
    const cool = post.coolant?.[it.coolant || 'off'];
    if (it.coolant && it.coolant !== 'off') { if (cool) emit(cool); else warnings.push(`The ${post.name} post has no ${it.coolant} coolant code: left out`); }
    let first = true;
    let inCycle = null;
    const cycEnd = () => { if (inCycle) { emit('G80'); inCycle = null; reset(); } };
    for (const m of it.moves) {
      if (m.inCycle && post.cannedCycles && lathe) continue;           // passes the threading cycle writes itself
      if (m.k === 'tcycle') {
        if (!post.cannedCycles) continue;
        cycEnd();
        emit(`G00 X${n(m.xStart * 2)} Z${n(m.zStart)}`);
        emit(`G76 P${two(m.spring)}${two(0)}${two(m.angle)} Q${Math.round(m.minDepth * 10000)} R${n(0.001)}`);
        emit(`G76 X${n(m.x * 2)} Z${n(m.z)} R0. P${Math.round(m.depth * 10000)} Q${Math.round(m.first * 10000)} F${fmtNum(m.pitch, { ...post, decimals: 5 }, sc)}`);
        st.x = m.xStart; st.z = m.zStart; st.g = 0;
        continue;
      }
      if (m.k === 'cycle') {
        if (!post.cannedCycles || (m.cyc === 'tap' && post.id === 'linuxcnc')) {
          cycEnd();
          if (m.cyc === 'tap' && !post.cannedCycles) { warnings.push(`The ${post.name} post has no tapping: the taps were left out (tap them by hand)`); continue; }
          if (m.cyc === 'tap') {
            // a rigid tap as the control's synchronized motion
            emit(`G00 X${n(m.x)} Y${n(m.y)}`); emit(`G00 Z${n(m.r)}`);
            emit(`G33.1 Z${n(m.z)} K${fmtNum(m.F / Math.max(1, f.rpm || 1), { ...post, decimals: 5 }, sc)}`);
            emit(`G00 Z${n(m.ret === 'initial' ? m.retract : m.r)}`);
            reset();
            continue;
          }
          for (const c of cycleMoves(m, [st.x ?? m.x, st.y ?? m.y, st.z ?? m.retract])) {
            if (c.k === 'dwell') { emit(`G04 P${post.id === 'grbl' || post.id === 'linuxcnc' ? fmtNum(c.s, { ...post, decimals: 3, trailingDot: false }) : Math.round(c.s * 1000)}`); continue; }
            writeMove(emit, st, { ...c, F: m.F }, n, fe, false);
          }
          continue;
        }
        if (lathe) {
          // on center: a peck cycle along Z
          cycEnd();
          emit(`G00 X0. Z${n(m.r)}`);
          if (m.q > 0) { emit(`G74 R${n(0.02)}`); emit(`G74 Z${n(m.z)} Q${Math.round(m.q * 10000)} F${fe(m.ipr || 0.004)}`); }
          else { emit(`G01 Z${n(m.z)} F${fe(m.ipr || 0.004)}`); emit(`G00 Z${n(m.r)}`); }
          st.x = 0; st.z = m.r; st.g = 0;
          continue;
        }
        const code = { drill: 81, dwell: 82, peck: 83, chipbreak: 73, tap: 84, bore: 85, boreStop: 86 }[m.cyc];
        const key = `${code}|${m.z}|${m.r}|${m.q}|${m.p}|${m.F}|${m.ret}`;
        if (first || st.z === null) { emit(`G00 X${n(m.x)} Y${n(m.y)}`); emit(post.lengthOffset ? `G43 Z${n(m.retract)} H${two(tool.number)}` : `G00 Z${n(m.retract)}`); first = false; }
        if (inCycle !== key) {
          if (inCycle) emit('G80');
          const words = [`G${m.ret === 'initial' ? 98 : 99}`, `G${code}`, `X${n(m.x)}`, `Y${n(m.y)}`, `Z${n(m.z)}`, `R${n(m.r)}`];
          if (m.q) words.push(`Q${n(m.q)}`);
          if (m.p) words.push(`P${post.id === 'linuxcnc' ? fmtNum(m.p, { ...post, decimals: 3, trailingDot: false }) : Math.round(m.p * 1000)}`);
          if (code === 84 && post.id === 'fanuc') emit(`M29 S${Math.round(f.rpm || 300)}`);
          words.push(`F${fe(m.F)}`);
          emit(words.join(' '));
          inCycle = key;
        } else emit(`X${n(m.x)} Y${n(m.y)}`);
        st.x = m.x; st.y = m.y;
        continue;
      }
      cycEnd();
      if (lathe) {
        const words = [];
        if (m.k === 'thread') { words.push('G32'); st.g = 32; }
        else { const g = m.k === 'rapid' ? 0 : 1; if (st.g !== g) words.push(g ? 'G01' : 'G00'); st.g = g; }
        if (st.x === null || Math.abs(m.x - st.x) > 1e-7) words.push(`X${n(m.x * 2)}`);
        if (st.z === null || Math.abs(m.z - st.z) > 1e-7) words.push(`Z${n(m.z)}`);
        const fv = m.k === 'thread' ? m.pitch : m.ipr;
        if (m.k !== 'rapid' && fv && st.f !== fv) { words.push(`F${fmtNum(fv, { ...post, decimals: m.k === 'thread' ? 5 : 4 }, sc)}`); st.f = fv; }
        st.x = m.x; st.z = m.z;
        if (words.length > (st.g === 32 ? 1 : 0) || words.some((w) => /^[XZ]/.test(w))) emit(words.join(' '));
        continue;
      }
      if (first) {
        // the first move: over the start at the clearance height, the tool's length offset on the way down
        emit(`G00 X${n(m.x)} Y${n(m.y)}`);
        if (post.lengthOffset) emit(`G43 Z${n(m.z)} H${two(tool.number)}`); else emit(`G00 Z${n(m.z)}`);
        st.x = m.x; st.y = m.y; st.z = m.z; st.g = 0;
        first = false;
        continue;
      }
      writeMove(emit, st, m, n, fe, true, tool, post);
    }
    cycEnd();
    if (st.comp) { emit('G40'); st.comp = false; }
    if (it.coolant && it.coolant !== 'off' && post.coolant?.off) emit(post.coolant.off);
  }
  if (toolNow !== null) endTool(emit, post, lathe, true);
  for (const l of post.end) emit(l);
  if (post.percent) emit('%');
  return { text: `${out.join('\n')}\n`, warnings, lines: out.length };
}

function endTool(emit, post, lathe, last = false) {
  if (post.spindleStop) emit(post.spindleStop);
  if (lathe) { if (post.home) emit(post.home); }
  else if (post.endTool) { emit(post.endTool); if (/G91/.test(post.endTool)) emit('G90'); }
  if (!last && post.optionalStop) emit(post.optionalStop);
}

/** A rapid, a feed or an arc (I J from its start), modal words left out when they hold. */
function writeMove(emit, st, m, n, fe, arcs = true, tool = null, post = null) {
  const words = [];
  if (m.comp && m.comp !== 'off' && tool) words.push(`${m.comp === 'left' ? 'G41' : 'G42'} D${two(tool.number)}`);
  if (m.comp === 'off') words.push('G40');
  let g = m.k === 'rapid' ? 0 : 1;
  if (m.arc && arcs) g = m.arc.cw ? 2 : 3;
  const gw = g === 0 ? 'G00' : g === 1 ? 'G01' : g === 2 ? 'G02' : 'G03';
  if (st.g !== g || g >= 2) words.push(gw);
  const from = [st.x, st.y, st.z];
  // the arc's centre from where the control is (the written, rounded point), its end rounded the same way
  const rd = (v) => { const t = n(v); return t === null ? v : parseFloat(t.endsWith('.') ? `${t}0` : t); };
  const moved = (a, b) => a === null || Math.abs(a - b) > 1e-7;
  if (moved(st.x, m.x) || g >= 2) words.push(`X${n(m.x)}`);
  if (moved(st.y, m.y) || g >= 2) words.push(`Y${n(m.y)}`);
  if (moved(st.z, m.z)) words.push(`Z${n(m.z)}`);
  if (g >= 2) { words.push(`I${n(m.arc.c[0] - from[0])}`); words.push(`J${n(m.arc.c[1] - from[1])}`); }
  if (g !== 0 && m.F && st.f !== m.F) { words.push(`F${fe(m.F)}`); st.f = m.F; }
  st.g = g; st.x = rd(m.x); st.y = rd(m.y); st.z = rd(m.z);
  if (m.comp && m.comp !== 'off') st.comp = true;
  if (m.comp === 'off') st.comp = false;
  if (words.some((w) => /^[XYZIJ]/.test(w))) emit(words.join(' '));
  else if (words.length && words.some((w) => /^G4[012]/.test(w))) emit(words.join(' '));
}
