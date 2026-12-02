// Scripts and add-ins (0.113.0 c115a): the TEXT COMMANDS panel - a one-line JavaScript console with the `almost` object
// (the same sandbox as scripts), its history (Up / Down), each line's answer and error, and what every script and
// add-in writes with console.log. Written like the BRAIN panel (src/ui/brainPanel.js): a shopPanel with the transcript
// in its body and the line and its Run / Stop in the foot. Each line's changes to the design are one undo step.
import { h, iconEl } from '../ui/dom.js';
import { shopPanel, runSection, hint, button } from '../shop/panel.js';
import { CONSOLE } from './host.js';

const ROW_ICON = { line: 'chevron-right', value: 'check', log: 'info', info: 'info', warn: 'warning', error: 'error', note: 'info' };
const ROW_SEV = { line: 'info', value: 'ok', log: 'info', info: 'info', warn: 'warn', error: 'error', note: 'info' };
const MAX_ROWS = 200;      // rows kept on screen (the oldest go first)
const HISTORY = 50;        // lines Up / Down walk back through

export class TextCommandsPanel {
  constructor(app, scripting) {
    this.app = app;
    this.scripting = scripting;
    this.open = !!app.prefs.textCommandsOpen;
    this.history = [];
    this.at = -1;            // where Up / Down are in the history (-1: the line being typed)
    this.draft = '';
    this.p = shopPanel(app, { id: 'text-commands', title: 'TEXT COMMANDS', key: 'text-commands', minW: 280, minH: 160, onClose: () => this.setOpen(false) });
    this.p.el.classList.add('tc-panel');
    this.list = h('div', { class: 'sp-checks tc-list', role: 'log', 'aria-label': 'Text Commands output' });
    this.empty = hint('Type JavaScript below and press Enter, e.g. await almost.state(). What scripts and add-ins print shows here too.');
    this.p.body.append(this.empty, this.list);
    this.box = h('input', { class: 'inp', type: 'text', placeholder: 'await almost.bodies.get("Body1")', spellcheck: 'false', 'aria-label': 'Text command' });
    this.runBtn = button('Run', 'tl-play', () => this.run(), false, 'Run the line (Enter)', { primary: true });
    this.stopBtn = button('Stop', 'close', () => this.scripting.stopConsole(), false, 'Stop the line running: what it changed so far stays (Ctrl+Z takes it back)');
    this.stopBtn.style.display = 'none';
    this.clearBtn = button('Clear', 'trash', () => this.clear(), false, 'Clear what the panel shows');
    this.note = hint('Each line is one undo step (Ctrl+Z). Up and Down go through the lines run.');
    this.p.foot.append(runSection(h('div', { class: 'btn-row tc-input' }, this.box, this.runBtn, this.stopBtn, this.clearBtn), this.note));
    this.box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); this.run(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); this.walk(e.key === 'ArrowUp' ? 1 : -1); }
      else if (e.key === 'Escape' && this.box.value) { e.preventDefault(); this.box.value = ''; this.at = -1; }
      // Ctrl+Z in an empty box is the design's undo (the note under the box promises it), not the box's
      else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' && !this.box.value && !this.running) { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); }
    });
    this.box.addEventListener('keyup', (e) => e.stopPropagation());
    // what scripts and add-ins print, and the console's own lines
    scripting.on((ev) => {
      if (ev.type !== 'log' || ev.session === CONSOLE && ev.level === 'value') return;
      const who = ev.session === CONSOLE ? '' : `${ev.session}: `;
      this.addRow(ev.level === 'error' ? 'error' : ev.level === 'warn' ? 'warn' : 'log', `${who}${ev.text}`);
    });
    if (this.open) this.p.show();
  }

  // ------------------------------------------------------------------ open / close
  toggle() {
    if (this.open && this.p.el.classList.contains('collapsed')) { this.p.el.classList.remove('collapsed'); return; }
    this.setOpen(!this.open);
  }
  setOpen(v) {
    this.open = !!v;
    if (this.open) this.p.show(); else this.p.hide();
    if (!!this.app.prefs.textCommandsOpen !== this.open) { this.app.prefs.textCommandsOpen = this.open; this.app.savePrefs?.(); }
    if (this.open) this.box.focus();
  }

  // ------------------------------------------------------------------ the transcript
  addRow(kind, text) {
    this.empty.style.display = 'none';
    const t = String(text);
    const short = t.length > 4000 ? `${t.slice(0, 4000)}…` : t;
    this.list.append(h('div', { class: `sp-check tc-row tc-${kind}`, title: t.length > 300 ? t.slice(0, 3000) : undefined },
      iconEl(ROW_ICON[kind] || 'info', `cl-ic fab-sev ${ROW_SEV[kind] || 'info'}`), h('span', { class: 'sp-text' }, short)));
    while (this.list.children.length > MAX_ROWS) this.list.firstChild.remove();
    this.list.lastChild.scrollIntoView({ block: 'nearest' });
  }
  clear() { this.list.replaceChildren(); this.empty.style.display = ''; }

  walk(dir) {
    if (!this.history.length) return;
    if (this.at === -1) this.draft = this.box.value;
    this.at = Math.max(-1, Math.min(this.history.length - 1, this.at + dir));
    this.box.value = this.at === -1 ? this.draft : this.history[this.history.length - 1 - this.at];
  }

  // ------------------------------------------------------------------ a line
  async run() {
    const line = this.box.value.trim();
    if (!line || this.running) return;
    if (this.history[this.history.length - 1] !== line) this.history.push(line);
    if (this.history.length > HISTORY) this.history.shift();
    this.at = -1;
    this.box.value = '';
    this.addRow('line', line);
    this.running = true;
    this.box.readOnly = true;
    this.runBtn.style.display = 'none';
    this.stopBtn.style.display = '';
    try {
      const v = await this.scripting.consoleEval(line);
      this.addRow('value', v === undefined ? 'undefined' : String(v));
    } catch (e) {
      this.addRow('error', e?.message || String(e));
    } finally {
      this.running = false;
      this.box.readOnly = false;
      this.runBtn.style.display = '';
      this.stopBtn.style.display = 'none';
      this.box.focus();
    }
  }
}
