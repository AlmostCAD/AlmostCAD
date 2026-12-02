// SHOP workspace: TOOLPATH CHECK — a cutting program played on the plasma / laser table. The sheet lies on the slats,
// the program's cuts are drawn on it (what is still to cut, what is cut glowing, rapids dashed), the gantry, carriage
// and torch follow the program as it plays, and the panel lists what the program does (parts, pierces, lengths, the
// time it takes) and the checks (gcode.js: on the sheet, holes first, rapids over cut parts, open cuts ...). A
// finding's pin marks where it happens and the player jumps there.
//   The program: a file the shop opens (Open Program…), a piece of the job (its flat pattern — a sheet metal part's
//   from the kernel, a duct fitting's blanks from JDuctCAM — nested on a sheet and written the compact way, post.js),
//   or a sample sheet of generic duct pieces.
import * as THREE from 'three';
import { h, toast, promptText } from '../../ui/dom.js';
import { host } from '../../io/host.js';
import { Sim, simMat } from './base.js';
import { parseGcode, analyzeProgram, stateAt, arcPoints } from '../gcode.js';
import { nestParts, writeProgram, SAMPLE_PARTS } from '../post.js';
import { shopSpeeds } from '../layout.js';
import { infoRows, section, button, speedSeg, checkRows, hint, fill, runSection } from '../panel.js';
import { clock } from '../player.js';
import { pieceFlats } from '../pieces.js';

const SAMPLE_T = 0.0276;          // 24 ga galvanized: the sample sheet's thickness (display)
const LIFT = 0.6;                 // the torch rides this much higher on a rapid (display)
const DIALECT = { compact: 'Plasma', cam: 'CAM post', generic: 'G-code' };
const SEV = { ok: 'ok', info: 'info', warn: 'warn', error: 'error' };

const inch = (v, d = 1) => `${Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}"`;

export class ToolpathSim extends Sim {
  static id = 'toolpath';
  static title = 'TOOLPATH CHECK';
  static types = ['plasma', 'laser'];
  static runLabel = 'Check Toolpath';
  static tip = 'Play a cutting program on this table and check it';
  static zoom = 0.85;
  static minW = 320;

  get flowSpeed() { return 16; }

  async start() {
    this.keepRest();
    const p = this.params;
    // the table's whole bed, or the sheet typed in Sheet… (kept when the check starts again)
    this.sheet = this.opts.sheet ? { ...this.opts.sheet } : { x: 0, y: 0, w: p.bedX, h: p.bedY };
    this.T = this.opts.piece?.T || SAMPLE_T;
    this.note = '';
    const src = await this.source();
    if (!src || this.dead) return false;       // closed while the piece's blanks were read
    this.load(src);
    return true;
  }

  /** The program to play: { text, name, from: 'file' | 'piece' | 'sample' }. */
  async source() {
    const o = this.opts;
    if (o.file) return { text: o.file.text, name: o.file.name, from: 'file' };
    if (o.piece) {
      const parts = await this.pieceParts(o.piece);
      if (parts?.length) return this.nested(parts, `${o.piece.name}`, 'piece');
      return this.nested(SAMPLE_PARTS, 'Sample sheet', 'sample');
    }
    return this.nested(SAMPLE_PARTS, 'Sample sheet', 'sample');
  }

  /** The flat parts of a piece (its flat pattern, its JDuctCAM blanks, approximate blanks), or null. */
  async pieceParts(piece) {
    const r = await pieceFlats(this.app, piece);
    if (r.note) this.note = r.note;
    if (!r.flats.length) { this.note = `${r.note || `${piece.name} has no blanks to cut`}. Showing a sample sheet.`; return null; }
    return r.flats.map((f) => ({ name: f.name, outer: f.outer, holes: f.holes || [] }));
  }

  /** Parts nested on this table's sheet and written as a program. */
  nested(parts, name, from) {
    const nest = nestParts(parts, this.sheet);
    if (nest.left.length) this.note = `${this.note ? `${this.note} ` : ''}${nest.left.length} piece${nest.left.length === 1 ? '' : 's'} did not fit on the ${this.sheetText()} sheet: ${nest.left.join(', ')}.`;
    return { text: writeProgram(nest.placed, { name, sheet: this.sheet }), name: from === 'sample' ? name : `${name} (nested by AlmostCAD)`, from };
  }

  sheetText() { return `${Math.round(this.sheet.h * 1000) / 1000}" x ${Math.round(this.sheet.w * 1000) / 1000}"`; }

  /** Read the program, check it, draw it and load the player. */
  load(src) {
    this.src = src;
    this.clearScene();
    const sp = shopSpeeds(this.entry.type, this.app.prefs);
    this.speeds = sp;
    const parsed = parseGcode(src.text);
    this.parsed = parsed;
    const an = analyzeProgram(parsed, { sheet: this.sheet, rapidSpeed: sp.rapid, pierceTime: sp.pierce });
    this.an = an;
    if (!an.moves.length) { toast('Nothing to cut in that program', 'warn'); }
    this.buildScene();
    this.player.load({
      duration: an.timeline.total || 0,
      marks: this.partMarks(),
      apply: (t) => this.show(t),
      label: 'Toolpath',
      speeds: [1, 4, 16],
      speed: 4,
    });
    this.renderPanel();
    this.ws.renderBar();
  }

  clearScene() {
    for (const o of [...this.objects]) this.remove(o);
    for (const l of [...this.labels]) l.remove();
    this.clearPins();
    this.partLabel = null;
  }

  /** Program (x, y) at height dz over the slats -> machine coordinates. */
  P(x, y, dz = 0) {
    const o = this.model.frames.work.origin;
    return [o[0] + x, o[1] + y, o[2] + dz];
  }

  buildScene() {
    const an = this.an;
    const T = this.T;
    // the sheet on the slats
    const s = this.sheet;
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, T), simMat('stock', { metal: 0.6, rough: 0.4 }));
    sheet.position.set(...this.P(s.x + s.w / 2, s.y + s.h / 2, T / 2));
    sheet.name = 'sheet';
    this.add(sheet);
    // the cuts in the order they are made (each piece with its start and end time), and the rapids
    const z = T + 0.03;
    const cut = [], times = [], rapid = [];
    const tl = new Map(an.timeline.map((e) => [e.i, e]));
    an.moves.forEach((m, i) => {
      if (m.type !== 'move') return;
      const pts = m.arc ? [m.from, ...arcPoints(m.from, m.arc)] : [m.from, m.to];
      if (m.kind === 'rapid' && !m.torch) {
        for (let k = 0; k + 1 < pts.length; k++) rapid.push(...this.P(pts[k][0], pts[k][1], z), ...this.P(pts[k + 1][0], pts[k + 1][1], z));
        return;
      }
      const e = tl.get(i);
      let len = 0;
      const segLen = [];
      for (let k = 0; k + 1 < pts.length; k++) { const d = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]); segLen.push(d); len += d; }
      let acc = 0;
      for (let k = 0; k + 1 < pts.length; k++) {
        cut.push(...this.P(pts[k][0], pts[k][1], z), ...this.P(pts[k + 1][0], pts[k + 1][1], z));
        acc += segLen[k];
        times.push(e ? e.t0 + (e.t1 - e.t0) * (len > 0 ? acc / len : 1) : 0);
      }
    });
    this.cutTimes = times;
    if (cut.length) {
      this.lines(cut, 'pathTodo', 1.6, { renderOrder: 5 });
      this.done = this.lines(cut, 'cutGlow', 2.6, { renderOrder: 6 });
      this.done.geometry.instanceCount = 0;
    } else this.done = null;
    if (rapid.length) this.lines(rapid, 'pathRapid', 1.2, { dashed: true, dashSize: 0.8, gapSize: 0.6, renderOrder: 5, opacity: 0.85 });
    // which part each move belongs to, and where each part is
    this.moveToPart = new Int32Array(an.moves.length).fill(-1);
    an.parts.forEach((p, k) => {
      for (const cid of [p.outer, ...p.holes]) for (const i of an.contours[cid]?.moves || []) this.moveToPart[i] = k;
    });
    this.partLabel = an.parts.length ? this.label(['', ''], this.P(0, 0, 6), 'shop-step') : null;
    if (this.partLabel) this.partLabel.el.classList.add('hidden');
  }

  /** Step marks: where each part's first pierce starts. */
  partMarks() {
    const an = this.an;
    const tl = new Map(an.timeline.map((e) => [e.i, e]));
    const marks = [];
    an.parts.forEach((p, k) => {
      let t = Infinity;
      for (const cid of [p.outer, ...p.holes]) {
        const c = an.contours[cid];
        if (!c) continue;
        const first = c.moves[0];
        // the pierce just before the contour's first cut
        for (let i = first; i >= Math.max(0, first - 3); i--) { const e = tl.get(i); if (e && (an.moves[i].type === 'pierce' || i === first)) t = Math.min(t, e.t0); }
      }
      if (Number.isFinite(t)) marks.push({ t, label: `Part ${k + 1}` });
    });
    return marks.sort((a, b) => a.t - b.t);
  }

  /** Where the table is at time t. */
  show(t) {
    const an = this.an;
    const st = stateAt(an, t);
    const T = this.T;
    this.model.set({ x: st.pos[0], y: st.pos[1], z: st.torch ? T : T + LIFT, torch: !!st.torch });
    if (this.done) {
      let lo = 0, hi = this.cutTimes.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (this.cutTimes[mid] <= t + 1e-9) lo = mid + 1; else hi = mid; }
      this.done.geometry.instanceCount = lo;
    }
    const k = st.i >= 0 ? this.moveToPart[st.i] : -1;
    if (this.partLabel) {
      const p = k >= 0 ? an.parts[k] : null;
      if (p && st.torch) {
        const b = an.contours[p.outer]?.bbox;
        if (b) this.partLabel.set(this.P((b.minX + b.maxX) / 2, b.maxY, T + 2));
        this.partLabel.el.firstChild.textContent = `Part ${k + 1} of ${an.parts.length}`;
        this.partLabel.el.lastChild.textContent = 'cutting';
        this.partLabel.el.classList.remove('hidden');
      } else this.partLabel.el.classList.add('hidden');
    }
    this.syncPanel(t);
    this.vp.requestRender();
  }

  // ------------------------------------------------------------------ the panel
  renderPanel() {
    const an = this.an, s = an.stats, sp = this.speeds, p = this.panel;
    const tm = s.time;
    const pierces = s.pierces;
    const timeText = tm.total !== null
      ? `${clock(tm.total)} (cut ${clock(tm.cut + (tm.travel || 0))} · pierce ${clock(tm.pierce)} · rapid ${clock(tm.rapid)})`
      : `${clock(an.timeline.total)} at 100 in/min — the program sets no feed`;
    const speedNote = `${sp.fromShop.rapid ? '' : 'generic '}rapid ${Math.round(sp.rapid)} in/min, ${sp.fromShop.pierce ? '' : 'generic '}pierce ${sp.pierce} s`;
    p.setTitle('TOOLPATH CHECK');
    const checks = an.checks.map((c) => ({ key: c.id, sev: SEV[c.sev] || 'info', text: c.title, at: c.at, full: c.text, lines: c.lines }));
    this.why = hint('');
    const rows = checkRows(checks, { onPick: (c) => this.pick(c) });
    this.speedCtl = speedSeg([1, 4, 16], this.player.speed, (k) => this.player.setSpeed(k));
    this.status = h('span', { class: 'bs-where' });
    fill(p.body,
      infoRows([
        ['File', `${this.src.name} · ${DIALECT[this.parsed.dialect] || 'G-code'}`],
        ['Machine', this.machineText()],
        ['Sheet', `${this.sheetText()}${this.opts.piece?.metal ? ` · ${this.opts.piece.metal}` : ''}`],
        ['Parts / pierces', `${s.parts} / ${pierces}`],
        ['Cut length', inch(s.cutLength + s.travelLength)],
        ['Rapid travel', inch(s.rapidLength)],
        ['Time', timeText, `Times at the program's feed; ${speedNote}`],
      ]),
      this.note ? hint(this.note) : null,
      section('CHECKS', rows.el, this.why),
      section(null,
        h('div', { class: 'btn-row' },
          button('Open Program…', 'shop-program', () => this.openFile(), false, 'A .nc / .cnc / .tap program from your CNC software, AlmostCAM or a CAM post'),
          button('Sheet…', 'edit', () => this.editSheet(), false, 'The size of the sheet the program cuts'),
          this.src.from !== 'sample' ? button('Sample Sheet', 'shop-nest', () => this.sample(), false, 'A sheet of generic duct pieces') : null)),
      runSection(
        h('div', { class: 'btn-row' },
          button('Run', 'tl-play', () => this.player.play(), false, 'Play the program (Space)', { primary: true }),
          button('Step', 'tl-next', () => this.player.next(), false, 'To the next part (→)'),
          button('Stop', 'shop-stop', () => this.player.first(), false, 'Stop and go back to the start'),
          this.speedCtl.el),
        this.status),
    );
    this.rows = rows;
    this.why.style.display = 'none';
    p.show();
    this.syncPanel(this.player.t);
  }

  syncPanel(t) {
    if (!this.status) return;
    const an = this.an;
    const k = this.player.markIndex(t);
    this.status.textContent = `${clock(t)} / ${clock(this.player.duration)} · ${k >= 0 ? `part ${Math.min(k + 1, an.parts.length)} of ${an.parts.length}` : 'not started'}`;
    this.speedCtl?.set(this.player.speed);
  }

  onPlayer(ev) { if (ev === 'state' || ev === 'load') this.syncPanel(this.player.t); }

  /** A finding picked: its pin, its words, and the program played to where it happens. */
  pick(c) {
    this.clearPins();
    if (!c) { this.why.style.display = 'none'; return; }
    this.why.textContent = c.full || c.text;
    this.why.style.display = '';
    if (c.at) this.pin(this.P(c.at[0], c.at[1], this.T + 0.2), c.sev === 'error' ? 'error' : c.sev === 'warn' ? 'warn' : 'info');
    const line = c.lines?.[0];
    if (line) {
      const i = this.an.moves.findIndex((m) => m.line === line);
      const e = this.an.timeline.find((x) => x.i === i);
      if (e) { this.player.pause(); this.player.seek(e.t0); }
    }
    this.vp.requestRender();
  }

  /** Back to the sample sheet of generic duct pieces. */
  sample() {
    this.opts = { ...this.opts, file: null, piece: null };
    this.note = '';
    this.load(this.nested(SAMPLE_PARTS, 'Sample sheet', 'sample'));
  }

  async openFile() {
    const f = await host.openFile({ filters: [{ name: 'Cutting programs', extensions: ['nc', 'cnc', 'tap', 'txt', 'gcode', 'ngc', 'eia'] }, { name: 'All files', extensions: ['*'] }] });
    if (!f?.text || this.dead) return;          // nothing picked, or the check was closed meanwhile
    this.opts = { ...this.opts, file: { name: f.name, text: f.text }, piece: null };
    this.note = '';
    this.load({ text: f.text, name: f.name, from: 'file' });
  }

  async editSheet() {
    const r = await promptText('Sheet size', 'Width x length (inches)', `${this.sheet.h} x ${this.sheet.w}`);
    if (!r || this.dead) return;
    const m = /^\s*([\d.]+)\s*"?\s*[x×,]\s*([\d.]+)\s*"?\s*$/.exec(r);
    if (!m) { toast('Type the sheet as width x length, e.g. 48 x 120', 'warn'); return; }
    const a = +m[1], b = +m[2];
    if (!(a > 0 && b > 0)) return;
    this.sheet = { x: 0, y: 0, w: Math.max(a, b), h: Math.min(a, b) };
    this.opts = { ...this.opts, sheet: { ...this.sheet } };
    if (this.src.from === 'file') this.load(this.src);
    else { const s = await this.source(); if (s && !this.dead) this.load(s); }
  }

  renderBar() {
    this.ws.bar.showScrubber({ name: 'Toolpath', right: this.src ? this.src.name : '' });
  }

  stop() {
    this.clearScene();
    this.status = null;
    super.stop();
  }
}

