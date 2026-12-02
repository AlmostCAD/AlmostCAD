// Read Spec (0.90.0, the shop drawing plan's update 6): DRAWING > TABLES (and DUCT > CHECK) and TAKEOFF > SETTINGS >
// STANDARDS. Open the job's Division 23 duct sections (or the whole project manual) and AlmostCAD lists what they say a
// shop drawing carries - each system's pressure, seal and leakage classes, the leakage tests, the lightest gauge or a
// gauge by duct width, the longest flex, where volume dampers go, the hanger spacing (0.91.0) - each with its page, the
// page shown beside the list
// with the spec's words lit. Tick what to take, say which row of the construction table each goes to, look at the table
// as it will be, and Accept: the takeoff job's standards and every construction table, one undo step. A plain search of
// the spec's words (specread.js), on this PC: no AI.
//
//   readSpecCmd(app, { file })   the dialog (the takeoff must be open: its standards keep what is accepted); file:
//     { name, path, bytes } read at once, as Open Spec PDF reads one (a command's argument)
import { h, iconEl, modal, toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import { sheetSet } from '../sheet/underlay.js';
import { planSpec, targetsFor, stdLines, ductStd } from './specapply.js';
import { readSpecBytes, acceptSpec } from './specops.js';
import { findingWhat } from './specread.js';

const GROUPS = [
  ['system', 'CLASSES BY SYSTEM'], ['scoped', 'CLASSES BY PRESSURE CLASS'], ['test', 'LEAKAGE TESTS'], ['job', "THE JOB'S STANDARDS"],
];
const groupOf = (f) => (f.kind === 'system' || f.kind === 'scoped' || f.kind === 'test' ? f.kind : 'job');
const COLS = [['pressure', 'PRESSURE'], ['seal', 'SEAL'], ['rect', 'RECT.'], ['round', 'ROUND'], ['oval', 'FLAT OVAL'], ['test', 'TEST']];
const stop = (e) => { if (e.key !== 'Escape') e.stopPropagation(); };
const pageWords = (f) => `p. ${f.page}${f.label ? ` (${f.label})` : ''}`;
/** The finding the list shows first (its groups' order). */
const firstOf = (r) => GROUPS.map(([k]) => (r?.findings || []).find((f) => groupOf(f) === k)).find(Boolean) || null;

/** Read Spec (see the header). */
export async function readSpecCmd(app, a = {}) {
  const tw = app.takeoffWs;
  if (!tw?.job) { toast("Read Spec keeps what you accept in the takeoff's standards: open the design's takeoff in TAKEOFF first", 'info', 4500); return; }
  const last = app._specRead || null; // (the spec read last this session: shown again)
  const st = { file: last?.file || null, read: last?.read || null, choices: {}, note: undefined, picked: null, zoom: 1, set: null, setFor: null, reading: false, stopped: false, plan: null };

  const head = h('div', { class: 'sr-head' });
  const list = h('div', { class: 'ptable-wrap sr-list' });
  const noteBox = h('div', { class: 'sr-note' });
  const after = h('div', { class: 'sr-after' });
  const pvTitle = h('span', { class: 'sr-pv-title' }, '');
  const pvPage = h('div', { class: 'sr-page' });
  const pv = h('div', { class: 'sr-pv' }, pvPage);
  const btn = (label, icon, onclick, title) => { const b = h('button', { class: 'btn small', title }, icon ? iconEl(icon) : null, label); b.addEventListener('click', onclick); return b; };
  const prev = btn('', 'chevron-left', () => turn(-1), 'The page before');
  const next = btn('', 'chevron-right', () => turn(1), 'The page after');
  const zout = btn('', 'minus', () => zoomBy(1 / 1.4), 'Smaller');
  const zin = btn('', 'plus', () => zoomBy(1.4), 'Bigger');
  const right = h('div', { class: 'sr-right' }, h('div', { class: 'sr-pv-bar' }, pvTitle, h('span', { class: 'sr-pv-btns' }, prev, next, zout, zin)), pv);
  const left = h('div', { class: 'sr-left' }, list, noteBox, after);
  const tip = h('div', { class: 'dw-tip' }, 'A plain search of the spec\'s own words, on this PC: no AI. Accepted values go into the takeoff\'s standards (kept with the design and its takeoff file) and every construction table; a new construction table comes filled from them. The Shop Drawing Check and TAKEOFF\'s checks use the gauge, flex and damper rules, and Lay Out Hangers the hanger spacing where it is tighter than the shop\'s.');
  const body = h('div', { class: 'sr-dlg' }, head, h('div', { class: 'sr-main' }, left, right), tip);
  let acceptBtn = null;
  let shownPage = null, shownBoxes = [];
  let drawToken = 0;

  const plan = () => {
    if (!st.read) return null;
    const choices = { ...st.choices, ...(st.note !== undefined ? { note: st.note } : {}) };
    st.plan = planSpec(st.read, { job: tw.job, data: app.doc.data, choices });
    return st.plan;
  };

  // ── the head: the file, its sections, what could not be read
  const renderHead = () => {
    const open = btn(st.file ? 'Open Another PDF…' : 'Open Spec PDF…', 'open', () => pick(), 'The job\'s Division 23 duct sections, or the whole project manual');
    const kids = [];
    // (what the job holds, beside the spec read: its values and Clear Them)
    const toggle = st.read ? btn(st.jobView ? `Back to ${st.file?.name || 'the Spec'}` : "The Job's Values", st.jobView ? 'chevron-left' : null, () => { st.jobView = !st.jobView; refresh(); }, st.jobView ? 'The findings of the spec read' : 'What the job holds from its spec so far (Clear Them takes it out)') : null;
    if (st.jobView) {
      kids.push(h('div', { class: 'sr-file' }, h('b', null, "THE JOB'S SPEC VALUES"), toggle, open));
      head.replaceChildren(...kids);
      return;
    }
    if (!st.file) {
      kids.push(h('div', { class: 'sr-file' }, h('span', { class: 'sr-dim' }, 'Open the job\'s Division 23 duct sections (Metal Ducts, Air Duct Accessories, Flexible Ducts...) or the whole project manual.'), open));
    } else {
      const r = st.read;
      kids.push(h('div', { class: 'sr-file' }, h('b', null, st.file.name), h('span', { class: 'sr-dim' }, r ? ` · ${r.pages} page${r.pages === 1 ? '' : 's'} · ${r.findings.length} found` : ''), toggle, open));
      if (r) {
        const read = r.sections.filter((s) => s.read), skipped = r.sections.filter((s) => !s.read);
        if (read.length) kids.push(h('div', { class: 'sr-secs' }, ...read.map((s) => h('span', { class: 'sr-chip', title: `Pages ${s.from}-${s.to}` }, `${s.no} ${s.title}`.trim())),
          skipped.length ? h('span', { class: 'sr-dim', title: skipped.map((s) => `${s.no} ${s.title}`).join('\n') }, ` · ${skipped.length} other section${skipped.length === 1 ? '' : 's'} not read (not duct)`) : null));
        else if (!r.sections.length) kids.push(h('div', { class: 'sr-dim' }, 'No section numbers in this PDF: every page was read.'));
        const warn = [];
        // (a scan OCR could not read: a blank page between sections is no warning)
        if (r.scanned?.length) { const n = r.scanned; warn.push(`${n.length} page${n.length === 1 ? ' is' : 's are'} a scan OCR could not read: ${n.slice(0, 12).join(', ')}${n.length > 12 ? '…' : ''}. Look at ${n.length === 1 ? 'it' : 'them'} yourself.`); }
        if (r.ocrd?.length) warn.push(`${r.ocrd.length === 1 ? 'Page' : 'Pages'} ${r.ocrd.slice(0, 12).join(', ')}${r.ocrd.length > 12 ? '…' : ''} had no text (a scan) and ${r.ocrd.length === 1 ? 'was' : 'were'} read by OCR: check what ${r.ocrd.length === 1 ? 'it gives' : 'they give'} against the page.`);
        if (r.unknown?.length) warn.push(`Page${r.unknown.length === 1 ? '' : 's'} ${r.unknown.slice(0, 12).join(', ')} ha${r.unknown.length === 1 ? 's' : 've'} letters no font names: check ${r.unknown.length === 1 ? 'it' : 'them'} against the PDF.`);
        if (warn.length) kids.push(h('div', { class: 'sr-warn' }, ...warn.map((w) => h('div', null, iconEl('warning'), w))));
      }
    }
    head.replaceChildren(...kids);
  };

  // ── the list: a row a finding, by kind; then what was found and not read
  const renderList = () => {
    const p = st.plan;
    if (!st.read || st.jobView) {
      const std = ductStd(tw.job);
      const lines = stdLines(std);
      const rows = lines.map((l) => h('tr', null, h('td', null, l.what), h('td', null, l.words), h('td', { class: 'num' }, l.from ? `p. ${l.from.page}${l.from.label ? ` (${l.from.label})` : ''}` : '')));
      list.replaceChildren(h('table', { class: 'ptable sr-table' },
        h('tr', null, ...[std?.file ? `THIS JOB'S SPEC VALUES (${std.file}${std.at ? `, ${std.at}` : ''})` : "THIS JOB'S SPEC VALUES", '', ''].map((x) => h('th', null, x))),
        ...(rows.length ? rows : [h('tr', null, h('td', { colspan: 3, class: 'sr-dim' }, 'None yet: open the spec and accept what it says.'))])));
      if (std) {
        const clear = btn('Clear Them', 'trash', () => clearStd(), 'Take the spec values out of the job (the construction tables keep what they show)');
        list.append(h('div', { class: 'dw-inline' }, clear));
      }
      return;
    }
    const rows = [];
    const byGroup = new Map(GROUPS.map(([k]) => [k, []]));
    for (const it of p.items) byGroup.get(groupOf(it.f)).push(it);
    for (const [k, title] of GROUPS) {
      const its = byGroup.get(k);
      if (!its.length) continue;
      rows.push(h('tr', { class: 'grp' }, h('td', { colspan: 4 }, title)));
      for (const it of its) rows.push(rowOf(it));
    }
    if (st.read.said.length) {
      rows.push(h('tr', { class: 'grp' }, h('td', { colspan: 4 }, 'FOUND, NOT READ: CHECK THESE YOURSELF')));
      st.read.said.forEach((s, i) => {
        const tr = h('tr', { class: `sr-row sr-said${st.picked === `said${i}` ? ' sel' : ''}` }, h('td', null, iconEl('info')), h('td', { colspan: 2 }, h('div', { class: 'sr-words' }, s.text)), h('td', { class: 'num' }, `p. ${s.page}`));
        tr.addEventListener('click', () => pickRow(`said${i}`, s.page, s.boxes));
        rows.push(tr);
      });
    }
    if (!p.items.length && !st.read.said.length) rows.push(h('tr', null, h('td', { colspan: 4, class: 'sr-dim' }, 'Nothing about duct classes, tests, gauges, flex, dampers or hanger spacing was found in this PDF.')));
    const all = btn('All', null, () => { for (const it of p.items) if (it.to) st.choices[it.id] = { ...(st.choices[it.id] || {}), on: true }; refresh(); }, 'Tick every finding that goes somewhere');
    const none = btn('None', null, () => { for (const it of p.items) st.choices[it.id] = { ...(st.choices[it.id] || {}), on: false }; refresh(); }, 'Untick them all');
    const keep = list.scrollTop;
    list.replaceChildren(h('table', { class: 'ptable sr-table' }, h('tr', null, ...['', 'From the spec', 'Goes to', 'Page'].map((x) => h('th', null, x))), ...rows));
    list.scrollTop = keep;
    if (p.items.length) list.append(h('div', { class: 'dw-inline sr-allnone' }, all, none));
  };

  const rowOf = (it) => {
    const f = it.f;
    const cb = h('input', { type: 'checkbox', 'aria-label': `Accept: ${findingWhat(f)}` });
    cb.checked = it.on;
    cb.disabled = !it.to;
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => { st.choices[it.id] = { ...(st.choices[it.id] || {}), on: cb.checked }; refresh(); });
    const sel = h('select', { class: 'inp', 'aria-label': 'Where it goes' }, ...targetsFor(f, st.plan.rows.map((r) => ({ system: r.system }))).map((t) => h('option', { value: t.key }, t.label)));
    sel.value = it.to || '';
    sel.addEventListener('click', (e) => e.stopPropagation());
    sel.addEventListener('keydown', stop);
    sel.addEventListener('change', () => { st.choices[it.id] = { to: sel.value, on: !!sel.value }; refresh(); });
    const note = it.conflict ? h('span', { class: 'sr-flag' }, iconEl('warning'), 'Another finding gives this row a different value: pick one')
      : it.same ? h('span', { class: 'sr-dim' }, 'The job has this already')
        : it.why ? h('span', { class: 'sr-dim' }, `Left out: ${it.why}`)
          : f.ocr ? h('span', { class: 'sr-flag' }, iconEl('warning'), 'Read by OCR: check it against the page') : null;
    const tr = h('tr', { class: `sr-row${st.picked === it.id ? ' sel' : ''}${it.on ? '' : ' off'}` },
      h('td', null, cb),
      h('td', null, h('div', { class: 'sr-what' }, findingWhat(f)), h('div', { class: 'sr-val' }, it.words), note, h('div', { class: 'sr-words', title: f.text }, f.text)),
      h('td', null, sel),
      h('td', { class: 'num' }, h('a', { class: 'sr-pg', title: 'Show the page' }, pageWords(f))));
    tr.addEventListener('click', () => pickRow(it.id, f.page, f.boxes));
    return tr;
  };

  // ── the note under the table (the accepted tests), to read and change
  const renderNote = () => {
    const p = st.plan;
    if (st.jobView || (!p?.note && st.note === undefined)) { noteBox.replaceChildren(); return; }
    const ta = h('textarea', { class: 'inp', rows: 3, spellcheck: 'false', 'aria-label': 'The note under the table' });
    ta.value = st.note !== undefined ? st.note : p.note?.text || '';
    ta.addEventListener('keydown', stop);
    ta.addEventListener('input', () => { st.note = ta.value; });
    ta.addEventListener('change', () => { st.note = ta.value; refresh({ keepNote: true }); });
    const reset = st.note !== undefined ? btn('As the Spec Says', null, () => { st.note = undefined; refresh(); }, 'The note written again from the tests ticked') : null;
    noteBox.replaceChildren(...[h('div', { class: 'sr-sub' }, 'NOTE UNDER THE CONSTRUCTION TABLE'), ta, reset ? h('div', { class: 'dw-inline' }, reset) : null].filter(Boolean));
  };

  // ── the construction table as it will be
  const renderAfter = () => {
    const p = st.plan;
    if (!p || st.jobView) { after.replaceChildren(); return; }
    const head2 = h('tr', null, h('th', null, 'DUCT SYSTEM'), ...COLS.map(([, w]) => h('th', null, w)));
    const rows = p.rows.map((r) => h('tr', null, h('td', null, r.system), ...COLS.map(([k]) => {
      const changed = r.from[k] && r.now[k] !== r.was[k];
      return h('td', { class: changed ? 'sr-new' : '', title: changed ? `Was: ${r.was[k] || '(blank)'}` : '' }, r.now[k] || '');
    })));
    const tables = (app.doc.data.drawings || []).reduce((k, d) => k + d.sheets.reduce((m, s) => m + (s.tables || []).filter((t) => t.kind === 'construction').length, 0), 0);
    after.replaceChildren(h('div', { class: 'sr-sub' }, `THE CONSTRUCTION TABLE AFTER ACCEPT${tables ? ` (${tables} on the drawings)` : ' (none on the drawings yet: a new one comes filled)'}`),
      h('div', { class: 'ptable-wrap sr-afterwrap' }, h('table', { class: 'ptable sr-table sr-ct' }, head2, ...rows)));
  };

  const refresh = ({ keepNote = false } = {}) => {
    plan();
    renderHead();
    renderList();
    if (!keepNote) renderNote();
    renderAfter();
    if (acceptBtn) {
      const n = st.plan?.changes || 0;
      acceptBtn.textContent = n ? `Accept (${n})` : 'Accept';
      acceptBtn.disabled = !st.read || st.jobView || !n;
    }
  };

  // ── the page beside the list, the spec's words lit
  const pickRow = (id, page, boxes) => {
    st.picked = id;
    for (const tr of list.querySelectorAll('tr.sr-row')) tr.classList.remove('sel');
    renderList();
    showPage(page, boxes);
  };
  const turn = (d) => {
    if (!st.read || shownPage == null) return;
    const n = Math.min(st.read.pages, Math.max(1, shownPage + d));
    if (n !== shownPage) showPage(n, shownBoxes);
  };
  const zoomBy = (k) => { st.zoom = Math.min(4, Math.max(0.6, st.zoom * k)); if (shownPage != null) showPage(shownPage, shownBoxes, { keepScroll: true }); };
  async function showPage(n, boxes, { keepScroll = false } = {}) {
    if (!st.file?.bytes) return;
    shownPage = n;
    shownBoxes = boxes || [];
    const my = ++drawToken;
    const label = st.read?.findings.find((f) => f.page === n)?.label || st.read?.said.find((s) => s.page === n)?.label || '';
    pvTitle.textContent = `Page ${n} of ${st.read?.pages || '?'}${label ? ` · ${label}` : ''}`;
    try {
      if (!st.set || st.setFor !== st.file) {
        try { st.set?.close(); } catch { /* let go */ }
        st.set = await sheetSet(st.file.bytes);
        st.setFor = st.file;
      }
      if (my !== drawToken) return;
      const p = st.set.pages[n - 1];
      if (!p) return;
      const turned = (p.rotate || 0) % 180 !== 0;
      const pw = turned ? p.h : p.w, ph = turned ? p.w : p.h;
      const W = Math.max(240, (pv.clientWidth || 460) - 18) * st.zoom;
      const k = W / pw;
      const canvas = st.set.paper(W, ph * k);
      const hits = (boxes || []).filter((b) => b.n === n).map((b) => h('div', { class: 'sr-hit', style: { left: `${b.box[0] * k - 3}px`, top: `${b.box[1] * k - 2}px`, width: `${(b.box[2] - b.box[0]) * k + 6}px`, height: `${(b.box[3] - b.box[1]) * k + 4}px` } }));
      const scroll = [pv.scrollLeft, pv.scrollTop];
      pvPage.replaceChildren(canvas, ...hits);
      pvPage.style.width = `${W}px`;
      await st.set.draw(n, canvas);
      if (my !== drawToken) return;
      if (keepScroll) [pv.scrollLeft, pv.scrollTop] = scroll;
      else if (hits[0]) pv.scrollTop = Math.max(0, parseFloat(hits[0].style.top) - 60);
      else pv.scrollTop = 0;
    } catch (e) {
      console.error(e);
      pvPage.replaceChildren(h('div', { class: 'sr-dim' }, `The page could not be shown: ${e.message || e}`));
    }
  }

  // ── a PDF read
  async function pick() {
    if (st.reading) return;
    const f = await host.importFile({ filters: [{ name: 'PDF (*.pdf)', extensions: ['pdf'] }], binary: true });
    if (!f?.bytes) return;
    await readFile(f);
  }
  async function readFile(f) {
    st.reading = true;
    st.stopped = false;
    const stopBtn = btn('Stop', 'close', () => { st.stopped = true; }, 'Stop reading: what was read so far is listed');
    const status = h('span', { class: 'sr-dim' }, `Reading ${f.name}…`);
    head.replaceChildren(h('div', { class: 'sr-file' }, status, stopBtn));
    list.replaceChildren();
    after.replaceChildren();
    noteBox.replaceChildren();
    if (acceptBtn) acceptBtn.disabled = true;
    try {
      const r = await readSpecBytes(f.bytes, { name: f.name, onPage: (n, N, o) => { status.textContent = `Reading ${f.name}: page ${n} of ${N}${o?.ocr ? ' (a scan: OCR)' : ''}…`; }, stop: () => st.stopped });
      st.file = { name: f.name, path: f.path || '', bytes: f.bytes };
      st.read = r;
      st.choices = {};
      st.note = undefined;
      st.jobView = false;
      app._specRead = { file: st.file, read: r };
      const f0 = firstOf(r);
      st.picked = f0?.id || null;
      refresh();
      if (r.stoppedAt) toast(`Stopped after page ${r.stoppedAt}: what was read is listed`, 'info', 3500);
      if (f0) showPage(f0.page, f0.boxes);
      else if (r.pages) showPage(1, []);
    } catch (e) {
      console.error(e);
      toast(`${f.name} could not be read as a PDF: ${e.message || e}`, 'error', 6000);
      refresh();
    } finally { st.reading = false; }
  }

  const clearStd = () => {
    tw.edit('Clear spec values', (t) => {
      const job = JSON.parse(JSON.stringify(t.job));
      if (job.spec) { delete job.spec.duct; if (!Object.keys(job.spec).length) delete job.spec; }
      t.job = job;
    });
    tw.fromDoc();
    app.drawingWs?.ductEdited?.();
    toast('The spec values are out of the job (Undo puts them back)', 'info', 3000);
    refresh();
  };

  const accept = async () => {
    if (!st.read) return false;
    const name = st.file?.name || '';
    let r;
    try {
      r = await acceptSpec(app, st.read, { choices: st.choices, note: st.note, file: name });
    } catch (e) {
      console.error(e);
      toast(`Accept: ${e.message || e}`, 'error', 6000);
      return false;
    }
    if (r.nothing) { toast('Nothing to accept: tick what to take into the job', 'info', 3000); return false; }
    const n = r.plan.items.filter((it) => it.on).length;
    toast(`Accepted ${n} from ${name}${r.out.tables ? `: ${r.out.tables} construction table${r.out.tables === 1 ? '' : 's'} filled in` : ''}`, 'ok', 4000);
    return true;
  };

  modal({
    title: 'READ SPEC', key: 'modal:READ SPEC', width: 1180, body,
    buttons: [
      { label: 'Accept', primary: true, action: async () => (await accept()) ? undefined : false },
      { label: 'Close' },
    ],
    onClose: () => { drawToken++; try { st.set?.close(); } catch { /* let go */ } st.set = null; },
  });
  acceptBtn = body.closest('.modal')?.querySelector('.modal-foot .btn.primary') || null;
  refresh();
  if (a?.file?.bytes) { await readFile({ name: a.file.name || 'Spec.pdf', path: a.file.path || '', bytes: a.file.bytes instanceof Uint8Array ? a.file.bytes : new Uint8Array(a.file.bytes) }); return; }
  if (st.read) {
    const f0 = firstOf(st.read);
    st.picked = f0?.id || null;
    renderList();
    if (f0) showPage(f0.page, f0.boxes);
  }
}

