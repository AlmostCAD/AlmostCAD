// The Help page (0.34.0): search, the contents, articles, walkthroughs, What's New, shortcuts and the glossary, for
// the whole suite. Two ways to show (the hub decides): a panel beside the program you are working in
// (F1 or the strip's ?), on what you are doing, and the Help Center, a tab of its own with the contents beside the
// page. Show me lights the real button in its program; a walkthrough's steps tick themselves off as you do them.
//
// The head keeps a round slot on its left for the program's own helper (an animated figure, added later): .hp-presenter.
import { h, ico, toast } from '@jdpdf/ui/dom.js';
import { buildIndex, search, words, stem } from '../search.js';
import { renderBlocks, inlineNodes, keyCaps, uiPath, showButton } from './render.js';
import { stepDone } from '../walk.js';

const PROGRAM_NAMES = { suite: 'The suite', jdcad: 'AlmostCAD', takeoff: 'AlmostTakeoff', jdpdf: 'AlmostPDF', jdvector: 'AlmostVector', jductcam: 'AlmostCAM' };
const KIND_NAMES = { start: 'Getting started', guide: 'Guide', command: 'Command', walkthrough: 'Walkthrough', troubleshoot: 'Troubleshooting', reference: 'Reference', version: "What's New", term: 'Glossary' };
const KIND_ICON = { start: 'hp-start', guide: 'hp-book', command: 'hp-cmd', walkthrough: 'hp-steps', troubleshoot: 'hp-wrench', reference: 'hp-book', version: 'hp-new', term: 'hp-words' };
/** The kind filters over results: the choices a person narrows a search with. */
const FILTERS = [
  { id: '', label: 'All' },
  { id: 'guide', label: 'Guides', kinds: ['start', 'guide', 'reference'] },
  { id: 'command', label: 'Commands', kinds: ['command'] },
  { id: 'walkthrough', label: 'Walkthroughs', kinds: ['walkthrough'] },
  { id: 'troubleshoot', label: 'Troubleshooting', kinds: ['troubleshoot'] },
  { id: 'more', label: "What's New & words", kinds: ['version', 'term'] },
];
const STORE = 'almost.help';

const load = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { return {}; } };
const save = (v) => { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch { /* kept for this visit only */ } };

/** Text with the query's words marked (as the search reads them: stems, the last word as a start). */
function marked(text, qwords) {
  const s = String(text || '');
  if (!qwords?.length) return [s];
  const stems = qwords.map(stem);
  const out = [];
  let at = 0;
  const re = /[A-Za-z0-9Øø]+/g;
  let m;
  while ((m = re.exec(s))) {
    const w = words(m[0]).map(stem);
    if (!w.some((x) => stems.some((q) => x === q || (q.length >= 3 && x.startsWith(q))))) continue;
    if (m.index > at) out.push(s.slice(at, m.index));
    out.push(h('mark.hp-mark', m[0]));
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}
/** A snippet with its marks ({ text, marks: [[a, b]] }). */
function snippetNodes(sn) {
  if (!sn?.text) return [];
  const out = [];
  let at = 0;
  for (const [a, b] of sn.marks || []) {
    if (a > at) out.push(sn.text.slice(at, a));
    out.push(h('mark.hp-mark', sn.text.slice(a, b)));
    at = b;
  }
  out.push(sn.text.slice(at));
  return out;
}

export class HelpApp {
  constructor({ root, host, kb }) {
    this.root = root;
    this.host = host;
    this.kb = kb;
    this.docs = kb.docs || [];
    this.byId = new Map(this.docs.map((d) => [d.id, d]));
    this.ix = buildIndex(this.docs, { synonyms: kb.synonyms || [] });
    // a command -> its page (an article that explains it ahead of the page made from its tooltip)
    this.byCmd = new Map();
    for (const d of [...this.docs].sort((a, b) => (a.generated ? 1 : 0) - (b.generated ? 1 : 0))) {
      if (d.kind !== 'command') continue;
      for (const c of d.cmds || []) { const k = `${c.program}:${c.id}`; if (!this.byCmd.has(k)) this.byCmd.set(k, d.id); }
    }
    this.mode = 'center';
    this.ctx = { program: '', area: '', hover: null };
    this.view = { t: 'home' };
    this.back = [];
    this.fwd = [];
    this.filter = '';
    this.scope = 'all';
    this.walk = null; // { doc, i, t0, done: Set, timer }
    this.memo = load();
    this.open = new Set(); // the contents' open programs and areas ("jdcad", "jdcad|DESIGN")
    this.#build();
    this.render();
  }

  // ───────────────────────────── the frame ─────────────────────────────

  #build() {
    this.root.classList.add('hp-root');
    this.presenter = h('div.hp-presenter', { 'aria-hidden': 'true', title: '' });
    this.whereEl = h('div.hp-where');
    const title = h('div.hp-titles', h('div.hp-title', 'Help'), this.whereEl);
    const btn = (icon, tip, fn) => { const b = h('button.jp-iconbtn.hp-hbtn', { title: tip, 'aria-label': tip }, ico(icon)); b.addEventListener('click', fn); return b; };
    this.backBtn = btn('hp-back', 'Back (Alt+Left)', () => this.goBack());
    this.fwdBtn = btn('hp-fwd', 'Forward (Alt+Right)', () => this.goFwd());
    this.homeBtn = btn('hp-home', 'Help home', () => this.go({ t: 'home' }));
    this.modeBtn = btn('hp-center', 'Open in Help Center', () => this.setMode(this.mode === 'panel' ? 'center' : 'panel'));
    this.closeBtn = btn('close', 'Close Help', () => this.host.setMode?.('off'));
    const head = h('div.hp-head', this.presenter, title, h('div.hp-hbtns', this.backBtn, this.fwdBtn, this.homeBtn, this.modeBtn, this.closeBtn));

    this.input = h('input.jp-input.hp-input', { type: 'search', placeholder: 'Search help', 'aria-label': 'Search help', spellcheck: false, autocomplete: 'off' });
    this.input.addEventListener('input', () => this.#onType());
    this.input.addEventListener('keydown', (e) => this.#onSearchKey(e));
    const sIco = h('span.hp-sico', ico('search'));
    this.scopeEl = h('div.hp-scope');
    const searchRow = h('div.hp-searchrow', h('div.hp-sbox', sIco, this.input), this.scopeEl);

    this.nav = h('nav.hp-nav', { 'aria-label': 'Contents' });
    this.main = h('main.hp-main', { tabindex: '-1' });
    this.walkBar = h('div.hp-walk', { hidden: true, role: 'status', 'aria-live': 'polite' });
    const col = h('div.hp-col', this.main, this.walkBar);
    this.body = h('div.hp-body', this.nav, col);
    this.root.replaceChildren(head, searchRow, this.body);

    this.root.addEventListener('keydown', (e) => {
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); this.goBack(); }
      else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); this.goFwd(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); this.input.focus(); this.input.select(); }
      else if (e.key === 'Escape' && e.target !== this.input && this.mode === 'panel') this.host.setMode?.('off');
    });
  }

  /** The hub shows the page: where the person is and what they asked for (F1 on a button, the ? button, a link). */
  show(d) {
    const mode = d.mode === 'panel' ? 'panel' : 'center';
    this.mode = mode;
    this.ctx = { program: d.program && PROGRAM_NAMES[d.program] && d.program !== 'suite' ? d.program : '', area: d.area || '', hover: d.hover || null };
    this.scope = 'all';
    if (!d.keep) {
      const hoverDoc = d.hover?.id ? this.docForCommand(d.hover.id, this.ctx.program) : '';
      if (d.list && ['walkthroughs', 'shortcuts', 'whatsnew', 'glossary', 'contents'].includes(d.list)) this.go({ t: 'list', list: d.list }, { fresh: true });
      else if (d.topic && this.byId.has(d.topic)) this.go({ t: 'doc', id: d.topic }, { fresh: true });
      else if (hoverDoc) this.go({ t: 'doc', id: hoverDoc }, { fresh: true });
      else if (d.query) { this.input.value = d.query; this.go({ t: 'results', q: d.query }, { fresh: true }); }
      else this.go({ t: 'home' }, { fresh: true });
    } else { this.render(); return; } // (where you are changed: the page stays, the keyboard stays with the program)
    setTimeout(() => { if (this.view.t !== 'doc') this.input.focus(); else this.main.focus(); }, 0);
  }

  setMode(mode) {
    this.mode = mode;
    this.render();
    this.host.setMode?.(mode);
  }

  // ───────────────────────────── where to go ─────────────────────────────

  docForCommand(id, program) {
    const p = program || this.ctx.program || 'jdcad';
    const m = /^(jdcad|takeoff|jdpdf|jdvector|jductcam):(.+)$/.exec(String(id));
    const key = m ? `${m[1]}:${m[2]}` : `${p}:${id}`;
    return this.byCmd.get(key) || '';
  }

  go(view, { fresh = false, replace = false } = {}) {
    if (!replace && !fresh && this.view && JSON.stringify(this.view) !== JSON.stringify(view)) { this.back.push({ ...this.view, scroll: this.main.scrollTop }); this.fwd = []; }
    if (fresh && JSON.stringify(this.view) !== JSON.stringify(view)) { this.back.push({ ...this.view, scroll: this.main.scrollTop }); this.fwd = []; }
    if (this.back.length > 60) this.back.shift();
    this.view = view;
    if (view.t === 'doc') this.#remember(view.id);
    if (view.t !== 'results') this.filter = '';
    this.render();
    this.main.scrollTop = view.scroll || 0;
  }
  goBack() { if (!this.back.length) return; this.fwd.push({ ...this.view, scroll: this.main.scrollTop }); this.view = this.back.pop(); this.#syncInput(); this.render(); this.main.scrollTop = this.view.scroll || 0; }
  goFwd() { if (!this.fwd.length) return; this.back.push({ ...this.view, scroll: this.main.scrollTop }); this.view = this.fwd.pop(); this.#syncInput(); this.render(); this.main.scrollTop = this.view.scroll || 0; }
  #syncInput() { this.input.value = this.view.t === 'results' ? this.view.q : ''; }

  openDoc(id) {
    if (!this.byId.has(id)) { toast('That article is not in this version of Help', 'error'); return; }
    this.input.value = '';
    this.go({ t: 'doc', id });
  }
  openCommand(ref, program) {
    const id = this.docForCommand(ref, program || this.#docProgram());
    if (id) this.openDoc(id);
    else toast('That command has no Help page yet', 'error');
  }
  #docProgram() { const d = this.view.t === 'doc' ? this.byId.get(this.view.id) : null; return d?.program && d.program !== 'suite' ? d.program : this.ctx.program; }

  async showMe(target, program) {
    const m = /^(jdcad|takeoff|jdpdf|jdvector|jductcam):(.+)$/.exec(String(target));
    const prog = m ? m[1] : program || this.#docProgram() || 'jdcad';
    const id = m ? m[2] : String(target);
    let r = null;
    // (the command's label goes along: the new programs find their button by it when their ids differ)
    const label = this.docs.flatMap((d) => d.cmds || []).find((c) => c.program === prog && c.id === id)?.label || '';
    try { r = await this.host.showMe?.(prog, id, label); } catch (e) { r = { ok: false, reason: String(e?.message || e) }; }
    if (!r || r.ok === false) toast(r?.reason || 'Show me could not find that button', 'error');
    return r;
  }

  #remember(id) {
    const list = [id, ...(this.memo.recent || []).filter((x) => x !== id)].slice(0, 8);
    this.memo.recent = list;
    save(this.memo);
  }

  // ───────────────────────────── search ─────────────────────────────

  #onType() {
    const q = this.input.value;
    if (!q.trim()) { if (this.view.t === 'results') this.go(this.back.length ? this.back[this.back.length - 1] : { t: 'home' }, { replace: true }); return; }
    // typing refines the same search: one history step, not one per letter
    this.active = 0;
    if (this.view.t === 'results') { this.view = { t: 'results', q }; this.render(); }
    else this.go({ t: 'results', q });
  }
  #onSearchKey(e) {
    const rows = [...this.main.querySelectorAll('.hp-rrow')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!rows.length) return;
      e.preventDefault();
      this.active = Math.max(0, Math.min(rows.length - 1, (this.active || 0) + (e.key === 'ArrowDown' ? 1 : -1)));
      rows.forEach((r, i) => r.classList.toggle('active', i === this.active));
      rows[this.active].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const r = rows[this.active || 0];
      if (r) this.openDoc(r.dataset.id);
    } else if (e.key === 'Escape') {
      if (this.input.value) { e.preventDefault(); e.stopPropagation(); this.input.value = ''; this.#onType(); }
      else if (this.mode === 'panel') this.host.setMode?.('off');
    }
  }

  /** The search, as the page runs it (tests call it too). */
  find(q, { filter = this.filter, scope = this.scope } = {}) {
    const f = FILTERS.find((x) => x.id === filter);
    const r = search(this.ix, q, { program: this.ctx.program, area: this.ctx.area, limit: 60, kinds: f?.kinds || null });
    if (scope !== 'all' && this.ctx.program) r.results = r.results.filter((x) => x.doc.program === this.ctx.program || x.doc.program === 'suite');
    return r;
  }

  // ───────────────────────────── drawing ─────────────────────────────

  render() {
    this.root.classList.toggle('panel', this.mode === 'panel');
    this.root.classList.toggle('center', this.mode === 'center');
    this.modeBtn.replaceChildren(ico(this.mode === 'panel' ? 'hp-center' : 'hp-dock'));
    const mt = this.mode === 'panel' ? 'Open in Help Center' : 'Dock beside my work';
    this.modeBtn.title = mt;
    this.modeBtn.setAttribute('aria-label', mt);
    this.modeBtn.hidden = this.host.kind === 'alone';
    this.closeBtn.hidden = this.host.kind === 'alone';
    this.backBtn.disabled = !this.back.length;
    this.fwdBtn.disabled = !this.fwd.length;
    const p = this.ctx.program;
    this.whereEl.textContent = p ? `${PROGRAM_NAMES[p]}${this.ctx.area ? ` › ${this.ctx.area}` : ''}` : 'AlmostCAD suite';
    this.#renderScope();
    if (this.mode === 'center') this.#renderNav();
    else this.nav.replaceChildren();
    const v = this.view;
    let page;
    if (v.t === 'results') page = this.#results(v.q);
    else if (v.t === 'doc') page = this.#doc(v.id);
    else if (v.t === 'list') page = this.#list(v.list, v);
    else page = this.#home();
    this.main.replaceChildren(...[].concat(page));
    this.#renderWalk();
  }

  #renderScope() {
    const p = this.ctx.program;
    if (!p) { this.scopeEl.replaceChildren(); return; }
    const chip = (id, label) => {
      const b = h(`button.jp-chip.hp-scopechip${this.scope === id ? '' : '.st-all'}`, { 'aria-pressed': this.scope === id ? 'true' : 'false' }, label);
      b.addEventListener('click', () => { this.scope = id; this.render(); });
      return b;
    };
    this.scopeEl.replaceChildren(chip('all', 'Everything'), chip('here', `Only ${PROGRAM_NAMES[p]}`));
  }

  // the Help Center's contents: the suite's pages, then each program with its areas (the program you are in open)
  #renderNav() {
    const cur = this.view.t === 'doc' ? this.view.id : '';
    const curDoc = cur ? this.byId.get(cur) : null;
    const row = (label, icon, onclick, { active = false, depth = 0, count = null, caret = null } = {}) => {
      const b = h(`button.hp-nrow${active ? '.active' : ''}`, { style: { paddingLeft: `${8 + depth * 16}px` }, 'aria-expanded': caret === null ? null : caret ? 'true' : 'false' },
        caret === null ? (icon ? ico(icon) : h('span.hp-nsp')) : h(`span.hp-caret${caret ? '.open' : ''}`, ico('hp-right')),
        h('span.hp-nlabel', label), count != null ? h('small', String(count)) : null);
      b.addEventListener('click', onclick);
      return b;
    };
    const out = [h('div.jp-props-sec.hp-nhead', 'Help')];
    out.push(row('Help home', 'hp-home', () => this.go({ t: 'home' }), { active: this.view.t === 'home' }));
    out.push(row('Walkthroughs', 'hp-steps', () => this.go({ t: 'list', list: 'walkthroughs' }), { active: this.view.list === 'walkthroughs' }));
    out.push(row("What's New", 'hp-new', () => this.go({ t: 'list', list: 'whatsnew' }), { active: this.view.list === 'whatsnew' || curDoc?.kind === 'version' }));
    out.push(row('Keyboard shortcuts', 'hp-keys', () => this.go({ t: 'list', list: 'shortcuts' }), { active: this.view.list === 'shortcuts' }));
    out.push(row('Glossary', 'hp-words', () => this.go({ t: 'list', list: 'glossary' }), { active: this.view.list === 'glossary' || curDoc?.kind === 'term' }));
    out.push(h('div.jp-props-sec.hp-nhead', 'Contents'));
    for (const prog of this.kb.nav || []) {
      const pk = prog.program;
      const isOpen = this.open.has(pk) || (curDoc && curDoc.program === pk) || (!this.open.size && pk === (this.ctx.program || 'suite'));
      out.push(row(prog.name, null, () => { if (this.open.has(pk)) this.open.delete(pk); else this.open.add(pk); this.render(); }, { caret: !!isOpen, count: prog.areas.reduce((n, a) => n + a.docs.length, 0) }));
      if (!isOpen) continue;
      for (const area of prog.areas) {
        const ak = `${pk}|${area.name}`;
        const aOpen = this.open.has(ak) || (curDoc && curDoc.program === pk && area.docs.includes(cur));
        out.push(row(area.name, null, () => { if (this.open.has(ak)) this.open.delete(ak); else this.open.add(ak); this.render(); }, { depth: 1, caret: !!aOpen, count: area.docs.length }));
        if (!aOpen) continue;
        for (const id of area.docs) {
          const d = this.byId.get(id);
          if (!d) continue;
          out.push(row(d.title, null, () => this.openDoc(id), { depth: 2, active: id === cur }));
        }
      }
    }
    this.nav.replaceChildren(...out);
    const act = this.nav.querySelector('.hp-nrow.active');
    if (act) requestAnimationFrame(() => act.scrollIntoView({ block: 'nearest' }));
  }

  /** A row for a document in a list (results, related, recent, an area). */
  #docRow(d, { qwords = null, snippet = null, cls = '' } = {}) {
    const where = [...new Set([PROGRAM_NAMES[d.program] || '', d.area && d.area !== "What's New" && d.area !== 'Glossary' ? d.area : '', KIND_NAMES[d.kind] || ''].filter(Boolean))].join(' · ');
    const b = h(`button.hp-rrow${cls ? `.${cls}` : ''}`, { dataset: { id: d.id } },
      h('span.hp-rico', ico(KIND_ICON[d.kind] || 'hp-book')),
      h('span.hp-rmain',
        h('span.hp-rtitle', qwords ? marked(d.title, qwords) : d.title),
        h('span.hp-rmeta', where),
        snippet ? h('span.hp-rsnip', snippetNodes(snippet)) : d.summary ? h('span.hp-rsnip', d.summary) : null));
    b.addEventListener('click', () => this.openDoc(d.id));
    return b;
  }

  // ---------------------------------------------------------------- home
  #home() {
    const p = this.ctx.program;
    const out = [];
    if (!this.docs.length) return h('div.hp-page', h('div.jp-empty-list', 'Help could not load its articles. Update or reinstall AlmostCAD; the rest of the suite works as before.'));
    const start = this.byId.get(`${{ jdcad: 'cad', takeoff: 'tk', jdpdf: 'pdf', jdvector: 'vec', jductcam: 'cam' }[p] || 'suite'}-getting-started`) || this.byId.get('suite-getting-started');
    out.push(h('div.hp-hello', h('div.hp-hello-t', p ? `Help for ${PROGRAM_NAMES[p]}` : 'How can we help?'),
      h('div.hp-hello-s', 'Search above, pick a topic, or press F1 over any button to read about it.')));
    // the tiles: the ways in
    const tile = (icon, label, sub, fn) => { const b = h('button.hp-tile', ico(icon), h('span.hp-tile-t', label), h('span.hp-tile-s', sub)); b.addEventListener('click', fn); return b; };
    const latest = this.docs.find((d) => d.kind === 'version');
    out.push(h('div.hp-tiles',
      start ? tile('hp-start', 'Getting started', 'Start here', () => this.openDoc(start.id)) : null,
      tile('hp-steps', 'Walkthroughs', 'Step by step, as you work', () => this.go({ t: 'list', list: 'walkthroughs' })),
      tile('hp-new', "What's New", latest ? `Newest: ${latest.version}` : 'Every update', () => this.go({ t: 'list', list: 'whatsnew' })),
      tile('hp-keys', 'Shortcuts', 'Every key, every program', () => this.go({ t: 'list', list: 'shortcuts' })),
      tile('hp-words', 'Glossary', 'Shop and program words', () => this.go({ t: 'list', list: 'glossary' })),
      tile('hp-book', 'All topics', 'The contents', () => this.go({ t: 'list', list: 'contents' }))));
    // what you are doing: the area's articles (guides first)
    if (p) {
      const here = this.docs.filter((d) => d.program === p && !d.generated && ['start', 'guide', 'walkthrough', 'troubleshoot'].includes(d.kind) && (!this.ctx.area || !d.area || d.area.toLowerCase() === this.ctx.area.toLowerCase()))
        .sort((a, b) => (a.kind === 'start' ? -1 : 0) - (b.kind === 'start' ? -1 : 0) || a.order - b.order).slice(0, 6);
      if (here.length) out.push(h('div.jp-props-sec.hp-sec', `In ${this.ctx.area || PROGRAM_NAMES[p]}`), h('div.hp-rlist', here.map((d) => this.#docRow(d))));
    }
    const recent = (this.memo.recent || []).map((id) => this.byId.get(id)).filter(Boolean).slice(0, 5);
    if (recent.length) out.push(h('div.jp-props-sec.hp-sec', 'Recently read'), h('div.hp-rlist', recent.map((d) => this.#docRow(d))));
    const fix = this.docs.filter((d) => d.kind === 'troubleshoot' && (!p || d.program === p || d.program === 'suite')).slice(0, 4);
    if (fix.length) out.push(h('div.jp-props-sec.hp-sec', 'Something not right?'), h('div.hp-rlist', fix.map((d) => this.#docRow(d))));
    return h('div.hp-page.hp-home', out);
  }

  // ---------------------------------------------------------------- results
  #results(q) {
    const r = this.find(q);
    this.lastResults = r;
    const filters = h('div.hp-filters', FILTERS.map((f) => {
      const b = h(`button.jp-chip.hp-fchip${this.filter === f.id ? '' : '.st-all'}`, { 'aria-pressed': this.filter === f.id ? 'true' : 'false' }, f.label);
      b.addEventListener('click', () => { this.filter = f.id; this.active = 0; this.render(); });
      return b;
    }));
    const out = [filters];
    if (!r.results.length) {
      const box = h('div.jp-empty-list.hp-none', h('div', `Nothing found for “${q.trim()}”.`));
      if (r.didYouMean) {
        const a = h('a.hp-link', { href: '#' }, r.didYouMean);
        a.addEventListener('click', (e) => { e.preventDefault(); this.input.value = r.didYouMean; this.view = { t: 'results', q: r.didYouMean }; this.render(); });
        box.append(h('div.hp-dym', 'Did you mean ', a, '?'));
      }
      if (this.filter) {
        const a = h('a.hp-link', { href: '#' }, 'search everything');
        a.addEventListener('click', (e) => { e.preventDefault(); this.filter = ''; this.render(); });
        box.append(h('div', 'Only ', FILTERS.find((f) => f.id === this.filter)?.label.toLowerCase(), ' were searched: ', a, '.'));
      }
      box.append(h('div.hp-hint', 'Try fewer words, the name on the button, or browse '), this.#linkTo('all topics', () => this.go({ t: 'list', list: 'contents' })));
      out.push(box);
      return h('div.hp-page', out);
    }
    const count = h('div.hp-count', `${r.results.length === 60 ? '60+' : r.results.length} result${r.results.length === 1 ? '' : 's'}`);
    if (r.didYouMean) {
      const a = h('a.hp-link', { href: '#' }, r.didYouMean);
      a.addEventListener('click', (e) => { e.preventDefault(); this.input.value = r.didYouMean; this.view = { t: 'results', q: r.didYouMean }; this.render(); });
      count.append(h('span.hp-dym', ' · Did you mean ', a, '?'));
    }
    out.push(count);
    const list = h('div.hp-rlist.hp-results', r.results.map((x, i) => this.#docRow(x.doc, { qwords: r.tokens, snippet: x.snippet, cls: i === (this.active || 0) ? 'active' : '' })));
    out.push(list);
    return h('div.hp-page', out);
  }

  #linkTo(text, fn) {
    const a = h('a.hp-link', { href: '#' }, text);
    a.addEventListener('click', (e) => { e.preventDefault(); fn(); });
    return a;
  }

  // ---------------------------------------------------------------- an article
  #ctx() {
    const docProgram = this.#docProgram();
    return {
      openDoc: (id) => this.openDoc(id),
      openCommand: (id) => this.openCommand(id, docProgram),
      openLink: (url) => (this.host.openLink ? this.host.openLink(url) : window.open(url, '_blank', 'noopener')),
      showMe: (target) => this.showMe(target, docProgram),
      image: (src) => (/^(https?:|data:)/.test(src) ? src : `images/${String(src).replace(/^images\//, '')}`),
    };
  }

  #doc(id) {
    const d = this.byId.get(id);
    if (!d) return h('div.jp-empty-list', 'That article is not in this version of Help.');
    const ctx = this.#ctx();
    const out = [];
    // where it is in the contents
    const crumbs = h('div.hp-crumbs');
    const prog = PROGRAM_NAMES[d.program] || '';
    crumbs.append(this.#linkTo(prog, () => { this.open.add(d.program); this.go({ t: 'list', list: 'contents', program: d.program }); }));
    if (d.kind === 'version') crumbs.append(h('span.hp-uisep', '›'), this.#linkTo("What's New", () => this.go({ t: 'list', list: 'whatsnew' })));
    else if (d.kind === 'term') crumbs.append(h('span.hp-uisep', '›'), this.#linkTo('Glossary', () => this.go({ t: 'list', list: 'glossary' })));
    else if (d.area) crumbs.append(h('span.hp-uisep', '›'), this.#linkTo(d.area, () => this.go({ t: 'list', list: 'area', program: d.program, area: d.area })));
    out.push(crumbs);
    out.push(h('h1.hp-h1', d.title), h('div.hp-kind', ico(KIND_ICON[d.kind] || 'hp-book'), KIND_NAMES[d.kind] || '', d.date ? ` · ${d.date}` : ''));
    // a command page: the command as the program shows it (its name, keys, where it lives, Show me)
    if (d.kind === 'command' && d.cmds?.length) {
      for (const c of d.cmds) {
        const card = h('div.hp-cmdcard',
          h('div.hp-cmdtop', h('b', c.label.replace(/…$/, '')), c.keys ? keyCaps(c.keys) : null),
          c.where ? h('div.hp-cmdwhere', uiPath(c.where)) : null,
          c.program !== 'jductcam' ? h('div.hp-cmdbtns', showButton(`${c.program}:${c.id}`, 'Show me', ctx)) : null);
        out.push(card);
      }
    }
    if (d.blocks) out.push(h('div.hp-article', renderBlocks(d.blocks, ctx)));
    else if (d.kind === 'command') {
      // a page made from the command's tooltip (no article explains it yet)
      out.push(h('div.hp-article', d.summary ? h('p', d.summary) : null,
        h('p.hp-faint', 'This page comes from the command\'s own tooltip. Hover the button in the program for the same words.')));
    }
    if (d.kind === 'walkthrough') out.push(this.#walkSteps(d));
    // the commands a guide uses
    if (d.kind !== 'command' && d.cmds?.length) {
      out.push(h('div.jp-props-sec.hp-sec', 'Commands on this page'), h('div.hp-cmdlist', d.cmds.map((c) => {
        const b = h('button.hp-cmdchip', c.label.replace(/…$/, ''), c.keys ? h('small', c.keys) : null);
        b.addEventListener('click', () => this.openCommand(`${c.program}:${c.id}`));
        return b;
      })));
    }
    const related = (d.related || []).map((r) => this.byId.get(r)).filter(Boolean);
    if (related.length) out.push(h('div.jp-props-sec.hp-sec', 'Related'), h('div.hp-rlist', related.map((x) => this.#docRow(x))));
    out.push(this.#feedback(d));
    return h('article.hp-page.hp-docpage', out);
  }

  #feedback(d) {
    const said = this.memo.helpful?.[d.id];
    const box = h('div.hp-feedback');
    if (said != null) {
      box.append(h('span', said ? 'Thanks: glad it helped.' : 'Thanks for saying. This page will get better.'));
      return box;
    }
    const vote = (yes) => {
      this.memo.helpful = { ...(this.memo.helpful || {}), [d.id]: yes };
      save(this.memo);
      this.render();
    };
    const yes = h('button.jp-btn.small', ico('hp-yes'), 'Yes');
    const no = h('button.jp-btn.small', ico('hp-no'), 'No');
    yes.addEventListener('click', () => vote(true));
    no.addEventListener('click', () => vote(false));
    box.append(h('span', 'Was this helpful?'), yes, no);
    return box;
  }

  // ---------------------------------------------------------------- lists: contents, an area, What's New, shortcuts, glossary, walkthroughs
  #list(list, v) {
    if (list === 'whatsnew') {
      const vs = this.docs.filter((d) => d.kind === 'version');
      return h('div.hp-page', h('h1.hp-h1', "What's New"), h('div.hp-kind', 'Every update of the suite, newest first'),
        h('div.hp-rlist', vs.map((d) => this.#docRow(d))));
    }
    if (list === 'glossary') {
      const terms = this.docs.filter((d) => d.kind === 'term').sort((a, b) => a.title.localeCompare(b.title));
      const out = [h('h1.hp-h1', 'Glossary'), h('div.hp-kind', 'Shop words and program words, A to Z')];
      if (!terms.length) out.push(h('div.jp-empty-list', 'No words yet.'));
      let letter = '';
      const ctx = this.#ctx();
      for (const t of terms) {
        const L = t.title[0].toUpperCase();
        if (L !== letter) { letter = L; out.push(h('div.hp-letter', L)); }
        const row = h('div.hp-term', h('b', t.title), t.aliases?.length ? h('small', ` (${t.aliases.join(', ')})`) : null,
          h('div.hp-termdef', t.blocks ? inlineNodes(t.blocks[0].inl, ctx) : t.summary),
          (t.related || []).length ? h('div.hp-termsee', 'See ', (t.related || []).map((r, i) => { const x = this.byId.get(r); return x ? [i ? ', ' : '', this.#linkTo(x.title, () => this.openDoc(r))] : null; })) : null);
        out.push(row);
      }
      return h('div.hp-page', out);
    }
    if (list === 'shortcuts') return this.#shortcuts();
    if (list === 'walkthroughs') {
      const ws = this.docs.filter((d) => d.kind === 'walkthrough');
      return h('div.hp-page', h('h1.hp-h1', 'Walkthroughs'), h('div.hp-kind', 'Help walks you through a job one step at a time, beside your work'),
        ws.length ? h('div.hp-rlist', ws.map((d) => this.#docRow(d))) : h('div.jp-empty-list', 'No walkthroughs yet.'));
    }
    if (list === 'area') {
      const prog = (this.kb.nav || []).find((p) => p.program === v.program);
      const area = prog?.areas.find((a) => a.name === v.area);
      const docs = (area?.docs || []).map((id) => this.byId.get(id)).filter(Boolean);
      return h('div.hp-page', h('div.hp-crumbs', this.#linkTo(PROGRAM_NAMES[v.program] || '', () => this.go({ t: 'list', list: 'contents', program: v.program }))),
        h('h1.hp-h1', v.area), h('div.hp-rlist', docs.map((d) => this.#docRow(d))));
    }
    // the contents (the panel's way in; the Help Center has it beside the page too)
    const out = [h('h1.hp-h1', 'All topics')];
    for (const prog of this.kb.nav || []) {
      if (v.program && prog.program !== v.program) continue;
      out.push(h('div.hp-progh', prog.name));
      out.push(h('div.hp-areas', prog.areas.map((a) => {
        const b = h('button.hp-area', h('span', a.name), h('small', `${a.docs.length}`));
        b.addEventListener('click', () => this.go({ t: 'list', list: 'area', program: prog.program, area: a.name }));
        return b;
      })));
    }
    if (v.program) out.push(h('div.hp-hint', this.#linkTo('Every program', () => this.go({ t: 'list', list: 'contents' }))));
    return h('div.hp-page', out);
  }

  #shortcuts() {
    const out = [h('h1.hp-h1', 'Keyboard shortcuts'), h('div.hp-kind', 'The keys of every command, as each program shows them')];
    const hub = [['Search Commands (Ctrl+K)', 'Ctrl+K'], ['Help on what you point at', 'F1'], ['Next tab', 'Ctrl+Tab'], ['Previous tab', 'Ctrl+Shift+Tab']];
    out.push(h('div.hp-progh', 'The hub'), h('div.hp-tablewrap', h('table.hp-table.hp-keys-t', h('tbody', hub.map(([l, k]) => h('tr', h('td', l), h('td', keyCaps(k)), h('td')))))));
    for (const p of ['jdcad', 'takeoff', 'jdpdf', 'jdvector']) {
      const rows = [];
      const seen = new Set();
      for (const d of this.docs) {
        for (const c of d.cmds || []) {
          if (c.program !== p || !c.keys || seen.has(c.id)) continue;
          seen.add(c.id);
          rows.push(c);
        }
      }
      if (!rows.length) continue;
      rows.sort((a, b) => String(a.where).localeCompare(String(b.where)) || a.label.localeCompare(b.label));
      out.push(h('div.hp-progh', PROGRAM_NAMES[p]), h('div.hp-tablewrap', h('table.hp-table.hp-keys-t', h('tbody', rows.map((c) => {
        const tr = h('tr.hp-click', { tabindex: '0', role: 'link', 'aria-label': `${c.label.replace(/…$/, '')}: open its page` }, h('td', c.label.replace(/…$/, '')), h('td', keyCaps(c.keys)), h('td.hp-faint', c.where || ''));
        tr.addEventListener('click', () => this.openCommand(`${p}:${c.id}`));
        tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.openCommand(`${p}:${c.id}`); });
        return tr;
      })))));
    }
    return h('div.hp-page', out);
  }

  // ───────────────────────────── walkthroughs ─────────────────────────────

  #walkSteps(d) {
    const ctx = this.#ctx();
    const running = this.walk?.doc === d.id;
    const start = h('button.jp-btn.primary', ico('hp-start'), running ? 'Restart walkthrough' : 'Start walkthrough');
    start.addEventListener('click', () => this.startWalk(d.id));
    const ol = h('ol.hp-steps', d.steps.map((s, i) => h(`li${running && this.walk.i === i ? '.cur' : ''}${running && this.walk.done.has(i) ? '.done' : ''}`,
      h('span', inlineNodes(s.text, ctx)), s.more ? h('div.hp-faint', inlineNodes(s.more, ctx)) : null)));
    return h('div.hp-walkbox', ol, h('div.hp-showrow', start));
  }

  startWalk(id) {
    const d = this.byId.get(id);
    if (!d?.steps?.length) return;
    this.stopWalk();
    this.walk = { doc: id, i: 0, t0: 0, done: new Set(), timer: 0 };
    // beside the work: a walkthrough is done in the program, so the panel is where it lives
    if (this.mode === 'center' && this.host.kind !== 'alone') this.setMode('panel');
    this.#stepStart();
    this.render();
  }
  stopWalk() {
    if (this.walk?.timer) clearInterval(this.walk.timer);
    this.walk = null;
    this.render();
  }
  async #stepStart() {
    const w = this.walk;
    if (!w) return;
    const s = this.byId.get(w.doc).steps[w.i];
    w.t0 = 0;
    const c = await this.host.context?.(s.program).catch?.(() => null);
    if (this.walk !== w) return;
    w.t0 = c?.now || Date.now();
    if (w.timer) clearInterval(w.timer);
    if (s.done) w.timer = setInterval(() => this.#check(w), 700);
    if (s.show) this.showMe(s.show, s.program);
  }
  async #check(w) {
    if (this.walk !== w) return;
    const d = this.byId.get(w.doc);
    const s = d.steps[w.i];
    let c = null;
    try { c = await this.host.context?.(s.program); } catch { c = null; }
    if (!c || this.walk !== w || d.steps[w.i] !== s) return;
    if (stepDone(s.done, c, w.t0)) {
      w.done.add(w.i);
      clearInterval(w.timer);
      w.timer = 0;
      this.render();
      setTimeout(() => { if (this.walk === w && w.i < d.steps.length - 1 && w.done.has(w.i)) this.stepTo(w.i + 1); }, 700);
    }
  }
  stepTo(i) {
    const w = this.walk;
    if (!w) return;
    const d = this.byId.get(w.doc);
    if (i < 0 || i >= d.steps.length) return;
    w.i = i;
    this.#stepStart();
    this.render();
  }

  #renderWalk() {
    const w = this.walk;
    this.walkBar.hidden = !w;
    if (!w) { this.walkBar.replaceChildren(); return; }
    const d = this.byId.get(w.doc);
    const s = d.steps[w.i];
    const ctx = this.#ctx();
    const last = w.i === d.steps.length - 1;
    const prev = h('button.jp-btn.small', 'Back');
    prev.disabled = w.i === 0;
    prev.addEventListener('click', () => this.stepTo(w.i - 1));
    const next = h('button.jp-btn.small.primary', last ? 'Finish' : 'Next');
    next.addEventListener('click', () => (last ? this.#finishWalk() : this.stepTo(w.i + 1)));
    const stop = h('button.jp-iconbtn.hp-hbtn', { title: 'Stop the walkthrough', 'aria-label': 'Stop the walkthrough' }, ico('close'));
    stop.addEventListener('click', () => this.stopWalk());
    const title = h('a.hp-link', { href: '#' }, d.title);
    title.addEventListener('click', (e) => { e.preventDefault(); this.openDoc(d.id); });
    this.walkBar.replaceChildren(
      h('div.hp-walkhead', h('span.hp-walkn', `Step ${w.i + 1} of ${d.steps.length}`), title, stop),
      h('div.hp-walkbar', h('i', { style: { width: `${((w.i + (w.done.has(w.i) ? 1 : 0)) / d.steps.length) * 100}%` } })),
      h(`div.hp-walktext${w.done.has(w.i) ? '.done' : ''}`, w.done.has(w.i) ? ico('check') : null, h('span', inlineNodes(s.text, ctx))),
      s.more ? h('div.hp-faint.hp-walkmore', inlineNodes(s.more, ctx)) : null,
      h('div.hp-walkbtns', s.show ? showButton(s.show.includes(':') ? s.show : `${s.program}:${s.show}`, 'Show me', ctx, true) : null,
        s.done && !w.done.has(w.i) ? h('span.hp-faint.hp-waiting', 'Do it in the program: this step ticks itself off') : null, h('span.hp-grow'), prev, next));
  }
  #finishWalk() {
    const d = this.byId.get(this.walk.doc);
    this.stopWalk();
    toast(`${d.title}: done`);
  }
}
