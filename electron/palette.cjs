'use strict';
/**
 * The hub's command palette (Ctrl+K, the e-hub batch): one search over the program showing — AlmostCAD's commands in
 * every workspace, AlmostPDF's tools, AlmostTakeoff's actions — plus the programs to switch to and the recent files.
 * It is a view of its own laid over the program's (app://jdcad/palette.html, electron/palette-preload.cjs: the program
 * views lie over anything the hub page draws), filled by main from what the program's page lists ('host:palette',
 * 'jdpdf:palette', 'jdtakeoff:palette': { kind: 'list' } -> commands, { kind: 'run', id, ws } -> { ok, reason }).
 * Recent picks are remembered per program in hub.json (`palette.recent`). Pure helpers here, for node:test.
 */

const MAX_RECENT = 8;
const MAX_TEXT = 160;
/** The programs whose page lists its commands, and the channel it is asked on. */
const PALETTE_CHANNEL = { jdcad: 'host:palette', jdpdf: 'jdpdf:palette', jdvector: 'jdvector:palette', takeoff: 'jdtakeoff:palette' };
/** Words beside each program's name (so "pdf", "duct" or "takeoff" finds the right one). */
const PROGRAM_WORDS = {
  jdcad: ['cad', 'design', '3d', 'model', 'sheet metal', 'drawing'],
  jductcam: ['cam', 'duct', 'nest', 'plasma', 'gcode', 'cut'],
  takeoff: ['takeoff', 'drawing set', 'estimate', 'read plans'],
  jdpdf: ['pdf', 'markup', 'plans', 'sheets'],
  jdvector: ['vector', 'draw', 'svg', 'dxf', 'plasma', 'arc'],
};

/** The words that name each program outright: a query with one lifts its Switch To row over the commands. */
const PROGRAM_NAMES = { jdcad: ['cad'], jductcam: ['cam'], takeoff: ['takeoff'], jdpdf: ['pdf'], jdvector: ['vector'] };

/** hub.json's palette memo, cleaned: { recent: { [program]: [command ids] } }. */
function cleanPaletteMemo(v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const rec = o.recent && typeof o.recent === 'object' && !Array.isArray(o.recent) ? o.recent : {};
  const recent = {};
  for (const id of Object.keys(PROGRAM_WORDS)) {
    const list = Array.isArray(rec[id]) ? rec[id].filter((k) => typeof k === 'string' && k && k.length <= 120) : [];
    if (list.length) recent[id] = [...new Set(list)].slice(0, MAX_RECENT);
  }
  return { recent };
}

/** The memo with `key` picked last in `program` (a new object). */
function rememberPick(memo, program, key) {
  const m = cleanPaletteMemo(memo);
  if (!PROGRAM_WORDS[program] || typeof key !== 'string' || !key) return m;
  m.recent[program] = [key, ...(m.recent[program] || []).filter((k) => k !== key)].slice(0, MAX_RECENT);
  return m;
}

/** Where the palette sits in the window's content: a box near the top, centred (TAB_H = the tab strip). */
function paletteBounds({ width, height }, tabH = 34) {
  const w = Math.max(320, Math.min(660, width - 40));
  const top = tabH + Math.max(8, Math.min(48, Math.round((height - tabH) * 0.08)));
  const h = Math.max(200, Math.min(470, height - top - 16));
  return { x: Math.round((width - w) / 2), y: top, width: Math.min(w, Math.max(0, width)), height: Math.min(h, Math.max(0, height - top)) };
}

const txt = (v, n = MAX_TEXT) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** An icon a page sends: an <svg> with nothing that runs (no script, no on* handlers, no external references). */
function cleanSvg(s) {
  if (typeof s !== 'string' || s.length > 20000) return '';
  const t = s.trim();
  if (!/^<svg[\s>]/i.test(t) || !/<\/svg>\s*$/i.test(t)) return '';
  if (/<script|<foreignobject|\son\w+\s*=|javascript:|href\s*=\s*["']?(?!#)/i.test(t)) return '';
  return t;
}

/** A page's command list, cleaned: [{ key, id, ws, label, where, keys, words, enabled, reason, icon, svg }]. */
function cleanCommands(list, program) {
  const out = [];
  const seen = new Set();
  for (const c of Array.isArray(list) ? list.slice(0, 2000) : []) {
    if (!c || typeof c !== 'object') continue;
    const id = txt(c.id, 120);
    const label = txt(c.label);
    if (!id || !label) continue;
    const ws = txt(c.ws, 40);
    const key = `${program}:${ws ? `${ws}/` : ''}${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      kind: 'command', program, key, id, ws, label, where: txt(c.where), keys: txt(c.keys, 40),
      words: Array.isArray(c.words) ? c.words.map((w) => txt(w, 40)).filter(Boolean).slice(0, 12) : [],
      enabled: c.enabled !== false, reason: c.enabled === false ? txt(c.reason, 200) || 'Not available right now' : '',
      icon: txt(c.icon, 60), svg: cleanSvg(c.svg), tip: txt(c.tip, 300),
      // a page may sink its rows (AlmostCAD's shop fitting numbers: below a command that matches as well)
      ...(Number.isFinite(c.boost) ? { boost: Math.max(-6, Math.min(4, c.boost)) } : {}),
    });
  }
  return out;
}

/** The "Switch To" rows: Home and every program (open ones say Switch to, the rest Open). */
function programEntries(programs, active) {
  const out = [{ kind: 'program', key: 'program:home', id: 'home', label: 'Home', where: 'Choose a program', keys: '', words: ['start', 'programs'], enabled: active !== 'home', reason: active === 'home' ? 'Home is showing' : '' }];
  for (const p of programs || []) {
    if (p.kind === 'soon') continue;
    const showing = p.id === active;
    out.push({
      kind: 'program', key: `program:${p.id}`, id: p.id, label: `${p.open ? 'Switch to' : 'Open'} ${p.name}`, where: p.open ? 'Open tab' : 'Starts its tab',
      keys: '', words: PROGRAM_WORDS[p.id] || [], names: [p.name, ...(PROGRAM_NAMES[p.id] || [])], enabled: !showing, reason: showing ? `${p.name} is showing` : '',
    });
  }
  return out;
}

/** The "Open Recent" rows: each program's recent files, newest first, a path once. */
function fileEntries(byProgram, names) {
  const out = [];
  const seen = new Set();
  for (const [program, list] of Object.entries(byProgram || {})) {
    for (const f of list || []) {
      if (!f || typeof f.path !== 'string' || seen.has(f.path.toLowerCase())) continue;
      seen.add(f.path.toLowerCase());
      out.push({ kind: 'file', key: `file:${program}:${f.path}`, id: f.path, program, label: f.name || f.path.split(/[\\/]/).pop(), where: `${names[program] || program} · ${f.path}`, keys: '', words: [names[program] || ''], enabled: true, reason: '', time: Number(f.time) || 0 });
    }
  }
  return out.sort((a, b) => b.time - a.time);
}

module.exports = { PALETTE_CHANNEL, PROGRAM_WORDS, PROGRAM_NAMES, MAX_RECENT, cleanPaletteMemo, rememberPick, paletteBounds, cleanSvg, cleanCommands, programEntries, fileEntries };
