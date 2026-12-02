// BRAIN panel (0.37.0, decision 19): ask the local brain model, in plain words, to look at or change the design or
// the takeoff. A floating canvas panel written like the SHOP panels (shopPanel: head, body, foot): a status line
// (which model answers), a transcript of what the brain did (the ask, each tool call and its result, its words), a
// question row when the brain asks the person, and the ask row in the foot (Send / Stop). The loop is
// src/app/brain.js over src/core/agentloop.js; every change the brain makes is one undo step. The panel's open state
// is a preference (prefs.brainOpen), like the Sliders panel's.
import { h, iconEl, toast } from './dom.js';
import { shopPanel, runSection, hint, button } from '../shop/panel.js';
import { openPreferences } from './prefs.js';
import { isWeb } from '../core/web.js';
import { host } from '../io/host.js';
import { runBrain, brainStatus } from '../app/brain.js';

const ROW_ICON = { ask: 'user', call: 'info', result: 'check', error: 'error', words: 'brain', note: 'info' };
const ROW_SEV = { ask: 'info', call: 'info', result: 'ok', error: 'error', words: 'info', note: 'info' };
const MAX_ROWS = 200;      // rows kept on screen (the oldest go first)
const HISTORY_TURNS = 6;   // earlier asks and answers the brain is reminded of (a follow-up makes sense)

/** A transcript row: the check rows' shape (icon + text), one of six kinds (a note: Stopped, Skipped). */
function transcriptRow(kind, text, title) {
  const ic = iconEl(ROW_ICON[kind] || 'info', `cl-ic fab-sev ${ROW_SEV[kind] || 'info'}`);
  return h('div', { class: `sp-check br-row br-${kind}`, title: title || undefined }, ic, h('span', { class: 'sp-text' }, text));
}

/** A tool call as the transcript writes it: "set_size SA-3 → 14x10"; "add_feature hole → points h1, h2, h3 +1, dia 3/8 in". */
const callWords = (name, args) => {
  if (name === 'ask_person') return `asks: ${args?.question ?? ''}`;
  // a list of things with a type or an id (sketch geometry, hole points) is named by them: "rectangle plate", "h1, h2, h3 +1"
  const named = (x) => (x && typeof x === 'object' ? [x.type || x.kind, x.id || x.name || x.point || x.run].filter(Boolean).join(' ') : '');
  const short = (v) => (Array.isArray(v)
    ? (v.some((x) => typeof x === 'object') ? (v.every(named) ? `${v.slice(0, 3).map(named).join(', ')}${v.length > 3 ? ` +${v.length - 3}` : ''}` : `×${v.length}`) : v.length > 3 ? `×${v.length}` : `[${v.map(short).join(', ')}]`)
    : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k} ${short(x)}`).join(', ') : String(v));
  const vals = Object.values(args || {}).map((v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).map(([k, x]) => `${k} ${short(x)}`).join(', ') : short(v)));
  const line = vals.length ? `${name} ${vals.join(' → ')}` : name;
  return line.length > 140 ? `${line.slice(0, 137)}…` : line;
};

/** A tool's result in one line (the transcript shows the first of it; the whole text is its tip). */
const resultWords = (text) => { const s = String(text || '').replace(/\s+/g, ' ').trim() || '(nothing came back)'; return s.length > 160 ? `${s.slice(0, 157)}…` : s; };
/** The loop's reasons start lowercase; a row starts with a capital and ends with a full stop. */
const sentence = (t) => { const s = String(t || '').trim(); return s ? s[0].toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.') : s; };

export class BrainPanel {
  constructor(app) {
    this.app = app;
    this.open = !!app.prefs.brainOpen;
    this.running = null;   // { signal } while an ask runs
    this.asking = null;    // { resolve } while the brain waits on the person
    this.history = [];     // earlier turns, as the model reads them
    this.status = null;    // the last brainStatus()
    this.live = null;      // the row the brain's words are written into as they come: { row, text, words }
    this.p = shopPanel(app, { id: 'brain', title: 'BRAIN', key: 'brain', minW: 260, minH: 160, onClose: () => this.setOpen(false) });
    this.p.el.classList.add('brain-panel');
    // the status line under the head
    this.dot = h('span', { class: 'jd-dot' });
    this.statusText = h('span', { class: 'br-status-text' });
    this.skipped = false;  // the person clicked Skip: the run's end is theirs, not an error
    this.prefsBtn = h('button', { class: 'btn small', onclick: () => openPreferences(app, 'Local AI') }, 'Local AI…');
    this.statusEl = h('div', { class: 'br-status' }, this.dot, this.statusText, this.prefsBtn);
    this.list = h('div', { class: 'sp-checks br-list' });
    this.empty = hint('Nothing asked yet — type what you want done below.');
    this.p.body.append(this.statusEl, this.empty, this.list);
    // the question row (shown while the brain asks), then the ask row, in the foot
    this.answerBox = h('input', { class: 'inp', type: 'text', placeholder: 'Your answer', spellcheck: 'true' });
    this.question = hint('');
    this.answerBtn = button('Answer', 'tl-play', () => this.answer(this.answerBox.value), false, 'Send your answer to the brain', { primary: true });
    this.skipBtn = button('Skip', 'close', () => this.answer(null), false, 'Stop here: the brain goes no further with this ask');
    this.questionRow = h('div', { class: 'br-question', style: { display: 'none' } }, this.question, h('div', { class: 'btn-row' }, this.answerBox, this.answerBtn, this.skipBtn));
    this.askBox = h('input', { class: 'inp', type: 'text', placeholder: 'What to do, e.g. make SA-3 14x10', spellcheck: 'true' });
    this.sendBtn = button('Send', 'tl-play', () => this.send(), false, 'Ask the brain (Enter)', { primary: true });
    this.stopBtn = button('Stop', 'close', () => this.stop(), false, 'Stop the brain: the words so far and what it changed stay (Ctrl+Z takes it back)');
    this.stopBtn.style.display = 'none';
    this.note = hint('Every change is one undo step (Ctrl+Z).');
    this.p.foot.append(runSection(this.questionRow, h('div', { class: 'btn-row br-ask' }, this.askBox, this.sendBtn, this.stopBtn), this.note));
    // Enter sends or answers; Escape skips a question; nothing in the boxes reaches the single-key shortcuts
    for (const box of [this.askBox, this.answerBox]) {
      box.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); if (box === this.askBox) this.send(); else this.answer(this.answerBox.value); }
        if (e.key === 'Escape' && box === this.answerBox) { e.preventDefault(); this.answer(null); }
        // Ctrl+Z in an empty box is the design's undo (the note under the box promises it), not the box's
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' && !box.value && !this.running) { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); }
      });
      box.addEventListener('keyup', (e) => e.stopPropagation());
    }
    if (this.open) this.p.show();
    for (const ev of ['workspace', 'docLoaded']) app.on(ev, () => { if (this.open) this.refreshStatus(); });
    // Preferences > Local AI written (the write follows the event): the status line follows
    app.on('prefs', () => { if (this.open) setTimeout(() => this.refreshStatus(), 600); });
    this.p.el.addEventListener('pointerdown', () => { if (this.open && !this.running && !this.status?.ready) this.refreshStatus(); });
    if (this.open) this.refreshStatus();
  }

  // ------------------------------------------------------------------ open / close
  toggle() {
    if (this.open && this.p.el.classList.contains('collapsed')) { this.p.el.classList.remove('collapsed'); return; }
    this.setOpen(!this.open);
  }

  setOpen(v) {
    this.open = !!v;
    if (this.open) this.p.show(); else this.p.hide();
    document.getElementById('app')?.classList.toggle('brain-open', this.open);
    if (!!this.app.prefs.brainOpen !== this.open) { this.app.prefs.brainOpen = this.open; this.app.savePrefs(); }
    if (this.open) { this.refreshStatus(); this.askBox.focus(); }
  }

  // ------------------------------------------------------------------ the status line
  async refreshStatus() {
    if (this.running) return;
    if (isWeb()) { this.setStatus('off', 'The brain needs the AlmostCAD desktop app', false); return; }
    this.status = await brainStatus();
    const s = this.status;
    const where = s.server.includes(':') ? `the AI server at ${s.server}` : `LM Studio on this PC, port ${s.server}`;
    // no model named: the first that fits is picked at each ask; the button is the way to set one up
    if (s.ready) this.setStatus('on', `${s.model || 'The first model that fits'} · ${where}`, !s.model);
    else this.setStatus('warn', 'No brain model is set: Preferences > Local AI', true);
    this.sendBtn.disabled = !s.ready;
  }

  setStatus(dot, text, prefsButton) {
    this.dot.className = `jd-dot ${dot}`;
    this.statusText.textContent = text;
    this.statusText.title = text;
    this.prefsBtn.style.display = prefsButton ? '' : 'none';
  }

  // ------------------------------------------------------------------ the transcript
  addRow(kind, text, title) {
    this.empty.style.display = 'none';
    this.list.append(transcriptRow(kind, text, title));
    while (this.list.children.length > MAX_ROWS) this.list.firstChild.remove();
    this.list.lastChild.scrollIntoView({ block: 'nearest' });
  }

  // The brain's words as LM Studio writes them (0.100): one live row; the finished step replaces it
  onWords({ text, thinking }) {
    if (!this.running) return;
    const words = String(text || '').trim();
    if (!words && !thinking) return;
    if (!this.live) {
      this.addRow('words', words || 'Thinking…');
      this.live = { row: this.list.lastChild, text: this.list.lastChild.querySelector('.sp-text'), words: false };
      this.live.row.classList.add('br-live');
    }
    if (words) { this.live.text.textContent = words; this.live.words = true; } else if (!this.live.words) this.live.text.textContent = 'Thinking…';
    this.live.row.scrollIntoView({ block: 'nearest' });
  }

  /** The live row is done: the words stay as they are (kept = true: a stopped or cut-off answer), else it goes (a "Thinking…" sign, or a step replaces it). */
  endLive(keep) {
    const l = this.live;
    if (!l) return;
    this.live = null;
    if (keep && l.words) l.row.classList.remove('br-live'); else l.row.remove();
    if (!this.list.children.length) this.empty.style.display = '';
  }

  onStep(s) {
    // the finished step replaces the live text: the final words take the live row, a tool call's rows follow it
    if (this.live && s.kind === 'words' && s.text) { this.live.text.textContent = s.text; this.live.row.classList.remove('br-live'); this.live = null; return; }
    this.endLive(false);
    if (s.kind === 'call') this.addRow('call', callWords(s.name, s.args), JSON.stringify(s.args || {}).slice(0, 2000));
    else if (s.kind === 'result') this.addRow('result', resultWords(s.text), s.text.slice(0, 2000));
    else if (s.kind === 'error') this.addRow('error', s.ran ? `${s.name}: ${s.error}` : `${s.name} called wrongly: ${s.error}`);
    else if (s.kind === 'words' && s.text) this.addRow('words', s.text);
  }

  // ------------------------------------------------------------------ an ask
  async send() {
    const ask = this.askBox.value.trim();
    if (!ask || this.running) return;
    if (!this.status?.ready) { await this.refreshStatus(); if (!this.status?.ready) return; }
    const app = this.app;
    if (app.command) { toast('Finish or cancel the open command first: the brain waits for the design', 'info'); return; }
    if (app.mode === 'sketch') { toast('Finish the sketch first: the brain waits for the design', 'info'); return; }
    this.askBox.value = '';
    this.addRow('ask', ask);
    const signal = { aborted: false };
    this.running = { signal };
    this.skipped = false;
    this.setBusy(true);
    let r = null;
    try {
      r = await runBrain(app, ask, { onStep: (s) => this.onStep(s), onWords: (w) => this.onWords(w), askPerson: (q) => this.askPerson(q), signal, history: this.history.slice(-HISTORY_TURNS * 2) });
      if (r.stopped) { this.addRow('error', sentence(r.why || 'The brain stopped')); this.setStatus('warn', 'Stopped.', false); }
      else this.setStatus('on', `${this.status.model || 'The first model that fits'} · ${r.calls} call${r.calls === 1 ? '' : 's'}`, !this.status.model);
      this.history.push({ role: 'user', content: ask }, { role: 'assistant', content: r.answer || (r.why ? `(stopped: ${r.why})` : '(stopped)') });
    } catch (e) {
      // the words that came before a stop, a quiet model or a hang-up stay in the transcript
      if (this.live?.words) this.endLive(true);
      else { this.endLive(false); if (e && e.partial) this.addRow('words', e.partial); }
      // Stop: the loop's own stop, or the request cut in the main process while the model thought
      if ((e && e.stopped) || signal.aborted || this.skipped) { this.addRow('note', this.skipped ? 'Skipped.' : signal.aborted ? 'Stopped.' : sentence(e.message)); this.setStatus('warn', this.skipped ? 'Skipped.' : 'Stopped.', false); }
      else {
        this.addRow('error', e.message || String(e));
        this.setStatus('warn', 'The brain did not answer', false);
        toast(e.message || String(e), 'error', 6000);
      }
      this.history.push({ role: 'user', content: ask }, { role: 'assistant', content: e && e.partial ? `${e.partial} (stopped)` : '(stopped)' });
    } finally {
      this.endLive(false);
      this.running = null;
      this.hideQuestion();
      this.setBusy(false);
    }
  }

  setBusy(on) {
    if (on) this.setStatus('busy', 'Working…', false);
    this.sendBtn.disabled = on || !this.status?.ready;
    this.sendBtn.style.display = on ? 'none' : '';
    this.stopBtn.style.display = on ? '' : 'none';
    this.stopBtn.disabled = false;
    // read-only, not disabled: the focus stays in the box, so typing never reaches the hotkeys; nothing takes the focus back at the end
    this.askBox.readOnly = on;
  }

  stop() {
    if (!this.running) return;
    this.running.signal.aborted = true;
    this.stopBtn.disabled = true;
    this.setStatus('busy', 'Stopping…', false);
    host.aiChatCancel?.().catch(() => {});
    if (this.asking) this.answer(null);
  }

  // ------------------------------------------------------------------ the brain's question
  askPerson(q) {
    this.question.textContent = q;
    this.answerBox.value = '';
    this.questionRow.style.display = '';
    this.setStatus('warn', 'The brain asks you', false);
    this.answerBox.focus();
    return new Promise((resolve) => { this.asking = { resolve }; });
  }

  answer(text) {
    if (!this.asking) return;
    if (text != null && !String(text).trim()) { this.answerBox.focus(); return; } // nothing typed: the question stays
    const a = text == null ? null : String(text).trim();
    if (a === null) { this.skipped = true; this.setStatus('busy', 'Stopping…', false); }
    const { resolve } = this.asking;
    this.asking = null;
    this.hideQuestion();
    if (a) { this.addRow('ask', a); this.setStatus('busy', 'Working…', false); }
    resolve(a);
  }

  hideQuestion() {
    this.questionRow.style.display = 'none';
    if (this.asking) { const { resolve } = this.asking; this.asking = null; resolve(null); }
  }
}
