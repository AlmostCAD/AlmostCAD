// Preferences, document units, and Change Parameters dialogs.
import { motionRoute, setJointValue, jointMoveWords } from '../motion/paramMove.js'; // 0.114.0
import { AUTOSAVE_CHOICES } from '../app/recovery.js';
// --- 0.113.0 c114v --- version history
import { KEEP_CHOICES, versionPrefs } from '../doc/versions.js';
import { h, iconEl, modal, toast } from './dom.js';
import { NAV_SCHEMES } from '../view/navigation.js';
import { isValidParamName } from '../core/expr.js';
import { host } from '../io/host.js';
import { isWeb } from '../core/web.js';
import { clone } from '../core/events.js';
import { parseLength, formatLength } from '../core/units.js';
import { PROCESSES, machineLabel } from '../fab/rules.js';
import { STANDARDS as SHEET_STANDARDS } from '../sheet/rules.js';
import { resetWindows } from './winframe.js';
import { feedProblem, checkWords } from '../core/updatefeed.js';
import TAKEOFF_STD from '../takeoff/standards.json' with { type: 'json' };
import { CHECK_WORDS } from '../takeoff/checks.js';
import { LINEAR_PRECISIONS, ANGULAR_PRECISIONS, linearPrecisionText, angularPrecisionText } from '../drawings/model.js';
import { GAUGE_CLASSES, classKey, parseGauges, gaugeText } from '../drawings/gauges.js';
import { pressureWords } from '../drawings/shoptables.js';
import { TOOL_SETS, TOOL_SET_WORDS } from '../automation/toolsets.js'; // 0.118.0
import { JOBS as AI_JOBS, DEFAULT_AI, IDLE_SEC_DEFAULT, IDLE_SEC_MIN, IDLE_SEC_MAX, parseServer, serverText, evalWords, EXPERT_CHOICES } from '../core/localai.js';

/** Preferences dialog, opened at `start` (a page name) or General. */
export function openPreferences(app, start = 'General', opts = {}) {
  const p = { ...app.prefs };
  p.fab = clone(app.prefs.fab || {}); // edited here, applied by OK
  p.takeoff = clone(app.prefs.takeoff || {});
  p.versions = { ...versionPrefs(app.prefs) }; // --- 0.113.0 c114v ---
  const aiWasOn = app.prefs.aiControl !== false;
  const toolsWas = JSON.stringify([app.prefs.aiTools || null, !!app.prefs.aiShortInstructions]); // (0.118.0) Tools offered
  // Local AI: the suite's settings (every program reads them), not AlmostCAD's prefs - read once here, written by OK
  const ai = { cfg: null, was: '', loading: isWeb() ? Promise.resolve(DEFAULT_AI()) : host.aiConfig().catch(() => DEFAULT_AI()) };
  ai.loading.then((c) => { ai.cfg = c; ai.was = JSON.stringify(c); });
  const pages = {
    General: () => [
      h('h3', null, 'Navigation'),
      row('Pan, Zoom, Orbit shortcuts', select(Object.entries(NAV_SCHEMES).map(([k, v]) => [k, v.label]), p.navScheme, (v) => { p.navScheme = v; })),
      row('Default orbit type', select([['constrained', 'Constrained Orbit'], ['free', 'Free Orbit']], p.orbit, (v) => { p.orbit = v; })),
      check('Enable camera pivot (orbit around the point under the cursor)', p.cameraPivot, (v) => { p.cameraPivot = v; }),
      check('Reverse zoom direction', p.reverseZoom, (v) => { p.reverseZoom = v; }),
      check('Smooth orbit glide (artifact style)', p.glide, (v) => { p.glide = v; }),
      check('Animate view transitions', p.animateViews, (v) => { p.animateViews = v; }),
      row('Default camera', select([['orthographic', 'Orthographic'], ['perspective', 'Perspective'], ['perspectiveOrtho', 'Perspective with Ortho Faces']], p.camera, (v) => { p.camera = v; })),
      h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
        'Current mouse mapping: ', describeScheme(p.navScheme)),
      h('h3', null, 'Interface'),
      row('Theme', select([['device', 'Match Windows (AlmostCAD Dark / Light Gray)'], ['dark', 'AlmostCAD Dark'], ['light', 'Light Gray']], p.theme, (v) => { p.theme = v; })),
      check('Marking menu on right-click', p.marking, (v) => { p.marking = v; }),
      row('Windows', h('div', null, h('button', {
        class: 'btn small',
        onclick: () => { resetWindows(); toast('Every window is back in its default place and size', 'ok', 2500); },
      }, 'Reset sizes and positions'))),
      h('h3', null, 'Design'),
      check('Auto hide sketch on feature creation', p.autoHideSketch, (v) => { p.autoHideSketch = v; }),
    ],
    'Units & Display': () => [
      h('h3', null, 'Default display for new designs'),
      row('Length display', select([['fractional', 'Fractional inches  (9 27/32")'], ['decimal', 'Decimal inches  (9.844 in)'], ['architectural', "Architectural  (0'-9 27/32\")"], ['mm', 'Millimeters']], p.displayFormat, (v) => { p.displayFormat = v; })),
      row('Fraction precision', select([['16', '1/16'], ['32', '1/32'], ['64', '1/64'], ['128', '1/128']], String(p.denom), (v) => { p.denom = +v; })),
      row('Decimal places', select([['2', '0.00'], ['3', '0.000'], ['4', '0.0000']], String(p.decimals), (v) => { p.decimals = +v; })),
    ],
    // Preferences > Drawing: what a new drawing starts with (each drawing's Document Settings change its own)
    Drawing: () => [
      h('h3', null, 'Default for new drawings'),
      row('Linear Dimension Precision', select(LINEAR_PRECISIONS.map((d) => [String(d), linearPrecisionText(d)]), String(p.drawingDenom), (v) => { p.drawingDenom = +v; })),
      row('Angular Dimension Precision', select(ANGULAR_PRECISIONS.map((d) => [String(d), angularPrecisionText(d)]), String(p.drawingAngDecimals), (v) => { p.drawingAngDecimals = +v; })),
    ],
    Duct: () => [
      h('h3', null, 'AlmostCAM (cutting program on this PC)'),
      row('AlmostCAM folder', text(p.jductcamFolder || '', 'Folder with ductcam_ui.py (blank = look on the Desktop)', (v) => { p.jductcamFolder = v.trim(); })),
      row('Port', text(String(p.jductcamPort || 8474), '8474', (v) => { const n = parseInt(v, 10); p.jductcamPort = n > 0 && n < 65536 ? n : 8474; })),
      row('Python', text(p.jductcamPython || '', 'python (default)', (v) => { p.jductcamPython = v.trim(); })),
      camEngineRow(p),
      h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
        'AlmostCAD sends the duct fittings to AlmostCAM for flat patterns, the nest and cut programs. Every allowance, notch and seam number stays in AlmostCAM\'s shop standards.'),
    ],
    'Shop Machines': () => shopMachinesPage(p),
    'Takeoff Standards': () => takeoffPage(p),
    'AI Control': () => aiControlPage(p),
    'Local AI': () => localAiPage(p, ai),
    Updates: () => {
      const now = !!opts.check; // opened by Help > Check for Updates…: check once, at once
      opts.check = false;
      return updatesPage(p, now, app.prefs.updateFeed || '');
    },
    Graphics: () => [
      row('Mesh quality', select([['0.6', 'Performance'], ['1', 'Balanced'], ['1.8', 'Quality']], String(p.meshQuality), (v) => { p.meshQuality = +v; })),
      row('Auto-save every', select(AUTOSAVE_CHOICES.map(([v, w]) => [String(v), w]), String(p.autosaveMinutes), (v) => { p.autosaveMinutes = +v; })),
    ],
    // --- 0.113.0 c114v --- version history (app/versions.js): every Save keeps the version it replaces
    Versions: () => [
      h('h3', null, 'Version history'),
      row('Versions kept', select(KEEP_CHOICES.map(([v, w]) => [String(v), w]), String(p.versions.keep), (v) => { p.versions.keep = +v; })),
      check('Ask for a description on Save', p.versions.ask, (v) => { p.versions.ask = v; }),
      isWeb() ? null : row('Versions folder', text(p.versions.folder, 'Blank = a hidden folder beside each design', (v) => { p.versions.folder = v.trim(); })),
      h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
        'Every Save keeps the version it replaces, with its date, who saved it and a small picture. Past the number kept, the oldest go on Save; milestones are kept whatever the number. Off keeps no new versions and leaves the ones kept as they are.'),
    ].filter(Boolean),
  };
  // the web version: no AlmostCAM (Duct), no AI control, no models on the PC, no updates (the site is the newest) - core/web.js
  if (isWeb()) for (const k of ['Duct', 'AI Control', 'Local AI', 'Updates']) delete pages[k];
  let page = pages[start] ? start : 'General';
  const nav = h('div', { class: 'prefs-nav' });
  const body = h('div', { class: 'prefs-page' });
  const show = (k) => {
    page = k;
    nav.innerHTML = '';
    for (const key of Object.keys(pages)) nav.append(h('div', { class: key === page ? 'on' : '', onclick: () => show(key) }, key));
    body.innerHTML = '';
    body.append(...pages[k]());
  };
  show(page);
  // (0.91.0) opened at one section of the page (TAKEOFF's Hanger Settings…: Takeoff Standards > Hangers)
  if (opts.section) setTimeout(() => body.querySelector(`[data-sec="${opts.section}"]`)?.scrollIntoView({ block: 'start' }), 0);
  modal({
    title: 'PREFERENCES', body: h('div', { class: 'prefs' }, nav, body), width: 780,
    buttons: [
      { label: 'Restore Default Navigation', action: () => { Object.assign(p, { navScheme: 'standard', orbit: 'constrained', cameraPivot: true, reverseZoom: false, camera: 'perspectiveOrtho', animateViews: false, glide: false }); show(page); return false; } },
      {
        label: 'OK', primary: true,
        action: () => {
          const bad = isWeb() ? null : feedProblem(p.updateFeed);
          if (bad) { toast(bad, 'error', 7000); return false; }
          // --- 0.113.0 c114v --- the versions folder is a full path or blank
          if (p.versions.folder && !/^([A-Za-z]:[\\/]|\\\\|\/)/.test(p.versions.folder)) { toast('Versions folder: give a full path (C:\\...), or leave it blank for a hidden folder beside each design', 'error', 7000); show('Versions'); return false; }
          Object.assign(app.prefs, p); app.applyPrefs(); app.savePrefs();
          const aiOn = p.aiControl !== false;
          if (!isWeb() && aiOn !== aiWasOn) host.automationSetEnabled(aiOn).catch((e) => toast(e.message, 'error', 6000));
          if (!isWeb() && JSON.stringify([p.aiTools || null, !!p.aiShortInstructions]) !== toolsWas) {
            host.automationSetTools({ tools: p.aiTools || null, short: !!p.aiShortInstructions })
              .then((r) => { if (r?.results?.some((x) => x.changed)) toast('Tools offered changed in Claude Desktop: quit Claude Desktop and open it again to use them', 'ok', 7000); })
              .catch((e) => toast(e.message, 'error', 6000));
          }
          if (!isWeb() && ai.cfg && JSON.stringify(ai.cfg) !== ai.was) host.aiSetConfig(ai.cfg).catch((e) => toast(e.message, 'error', 6000));
        },
      },
      { label: 'Cancel' },
    ],
  });
}

/**
 * AI Control page: Claude (through the Claude Desktop app) driving JDCAD on this PC. A work copy (electron/edition.cjs)
 * answers locked: the switch stays off and cannot be turned on, and nothing offers to touch Claude Desktop.
 */
function aiControlPage(p) {
  const status = statusLine();
  const claude = statusLine();
  const toggle = check('Let Claude drive AlmostCAD through the Claude Desktop app', p.aiControl !== false, (v) => { p.aiControl = v; });
  const render = (st) => {
    status.innerHTML = '';
    claude.innerHTML = '';
    if (!st) {
      status.append(h('span', { class: 'jd-dot busy' }), h('span', null, 'Checking AI control…'));
      return;
    }
    if (st.locked) {
      const cb = toggle.querySelector('input');
      cb.checked = false;
      cb.disabled = true;
      status.append(h('span', { class: 'jd-dot off' }), h('span', null, `Off · ${st.reason || 'switched off in this version'}`));
      claude.append(h('span', { class: 'jd-dot off' }), h('span', null, 'Not used: cloud AI cannot reach this copy'));
      return;
    }
    if (!st.available) {
      status.append(h('span', { class: 'jd-dot warn' }), h('span', null, st.reason || 'AI control needs the AlmostCAD desktop app'));
      return;
    }
    const calls = st.calls || 0;
    if (st.enabled) status.append(h('span', { class: 'jd-dot on' }), h('span', null, `On · ${calls} call${calls === 1 ? '' : 's'} from Claude this session`));
    else status.append(h('span', { class: 'jd-dot off' }), h('span', null, 'Off'));
    const added = (st.claude || []).filter((c) => c.added);
    if (added.length) {
      claude.append(h('span', { class: 'jd-dot on' }), h('span', { title: added.map((c) => c.file).join('\n') }, 'AlmostCAD is added to Claude Desktop'));
      return;
    }
    claude.append(h('span', { class: 'jd-dot off' }), h('span', null, 'Not added yet'),
      h('button', {
        class: 'btn small', style: { marginLeft: '8px' },
        onclick: async () => {
          claude.innerHTML = '';
          claude.append(h('span', { class: 'jd-dot busy' }), h('span', null, 'Adding AlmostCAD to Claude Desktop…'));
          try {
            const r = await host.automationInstallClaude();
            const changed = r.results.some((x) => x.changed);
            toast(changed ? 'AlmostCAD is added to Claude Desktop. Quit Claude Desktop and open it again to use it.' : 'AlmostCAD was already added to Claude Desktop', 'ok', 7000);
            render(r.status);
          } catch (err) {
            toast(err.message, 'error', 6000);
            host.automationStatus().then(render).catch((e) => render({ available: false, reason: e.message }));
          }
        },
      }, iconEl('link'), 'Add to Claude Desktop'));
  };
  render(null);
  host.automationStatus().then(render).catch((e) => render({ available: false, reason: e.message }));
  // (0.118.0) Tools offered: every tool (the default), or chosen sets for a model with little room (a local model run
  // through another AI app, or a smaller one): written into the Claude Desktop entry (JDCAD_TOOLS, JDCAD_SHORT_INSTRUCTIONS)
  const setsBox = h('div', { class: 'ai-sets', style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 12px', margin: '4px 0 4px 8px' } },
    ...Object.keys(TOOL_SETS).map((k) => check(TOOL_SET_WORDS[k], (p.aiTools || []).includes(k), (v) => {
      const now = new Set(p.aiTools || []);
      if (v) now.add(k); else now.delete(k);
      p.aiTools = Object.keys(TOOL_SETS).filter((x) => now.has(x));
    })));
  const which = select([['all', 'All Tools'], ['sets', 'Chosen Sets']], p.aiTools?.length ? 'sets' : 'all', (v) => {
    if (v === 'all') p.aiTools = null; else if (!p.aiTools?.length) { p.aiTools = ['core', 'model']; setsBox.querySelectorAll('input').forEach((cb, i) => { cb.checked = i < 2; }); }
    setsBox.style.display = v === 'sets' ? 'grid' : 'none';
  });
  setsBox.style.display = p.aiTools?.length ? 'grid' : 'none';
  return [
    h('h3', null, 'Claude (AI control)'),
    toggle,
    row('Status', status),
    h('h3', null, 'Claude Desktop'),
    row('Connection', claude),
    row('Tools offered', which),
    setsBox,
    check('Short instructions (for a local model with little room)', !!p.aiShortInstructions, (v) => { p.aiShortInstructions = v; }),
    h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
      'All Tools offers every tool, as before. Chosen Sets offers only the sets ticked (each set but AlmostPDF and AlmostTakeoff brings the Core tools with it), so a model with little room reads less. AlmostCAD writes the choice into its Claude Desktop entry when you press OK; quit Claude Desktop and open it again to use it.'),
    h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
      'After adding AlmostCAD, quit Claude Desktop and open it again. Claude can then sketch, model, check and export in AlmostCAD, and starts AlmostCAD when it is closed. Every change Claude makes goes on the timeline and undoes with Ctrl+Z. Only programs on this PC can reach AlmostCAD.'),
  ];
}

/**
 * Local AI page: the models on this PC (or the shop's network) that AlmostTakeoff's Ask AI / AI Fill and the suite's
 * agent ask - the brain and the worker, each a server and a model, tested on demand; Set Up Models downloads and
 * loads them through LM Studio; the worker's last score on the person's corrections.
 */
function localAiPage(p, ai) {
  const lines = { brain: statusLine(), worker: statusLine() };
  const setupLine = statusLine();
  const models = { brain: [], worker: [] }; // what the last Test listed at each server
  const selects = {};
  const inputs = {};
  const dot = (line, kind, text, tip) => { line.innerHTML = ''; line.append(h('span', { class: `jd-dot${kind ? ` ${kind}` : ''}` }), h('span', { title: tip || null }, text)); };
  const fillModels = (job) => {
    const s = selects[job];
    const cur = ai.cfg[job].model;
    s.innerHTML = '';
    const ids = models[job].map((m) => m.id);
    if (cur && !ids.includes(cur)) ids.unshift(cur);
    if (!ids.length) s.append(h('option', { value: '' }, 'Test the server to list its models'));
    else s.append(h('option', { value: '' }, 'The first that fits (automatic)'), ...ids.map((id) => h('option', { value: id }, id)));
    s.value = cur || '';
  };
  const test = async (job, btn) => {
    btn.disabled = true;
    dot(lines[job], 'busy', 'Checking…');
    try {
      const r = await host.aiTest(job, ai.cfg[job]); // the server as typed; nothing is written before OK
      models[job] = r.models;
      fillModels(job);
      // loaded = what LM Studio says is loaded (0.4+); an older one lists what it has, embeddings left out
      const n = r.loaded ? r.loaded.length : r.models.length - r.models.filter((m) => /embed/i.test(m.id)).length;
      dot(lines[job], n ? 'on' : 'warn', `${r.version ? `LM Studio ${r.version}` : 'LM Studio'} at ${r.host === '127.0.0.1' ? 'this PC' : r.host}:${r.port} · ${n} model${n === 1 ? '' : 's'} loaded${r.model ? ` · asks ${r.model}` : r.loaded ? ' · load one in LM Studio (16k context), or Set Up Models…' : ' · load one in LM Studio'}`);
    } catch (err) {
      dot(lines[job], 'warn', String(err.message || err).replace(/\.$/, ''), err.message);
      toast(err.message, 'error', 6000);
    } finally {
      btn.disabled = false;
    }
  };
  // the Server box: a port or machine:port, parsed as typed (shopBox: red while it does not read, the last good value kept)
  const serverRow = (job) => {
    inputs[job] = shopBox(serverText(ai.cfg[job]), 'Blank = LM Studio on this PC, port 1234', (t) => { const r = parseServer(t); if (r.error) { inputs[job].title = r.error; return null; } inputs[job].title = ''; return r; }, (r) => {
      const v = r || { host: '', port: 1234 };
      ai.cfg[job].host = v.host; ai.cfg[job].port = v.port;
    });
    return row('Server', inputs[job]);
  };
  // Give up after: seconds with nothing from the AI before a question ends (every program reads it); a whole number, 1 to 600
  const idleRow = () => {
    const tip = 'Seconds with nothing from the AI before a question ends (Ask AI and the Brain panel keep what came)';
    // (written like the other boxes with a standard: blank and the standard as its hint until a time is set)
    const set = ai.cfg.idleSec != null && ai.cfg.idleSec !== IDLE_SEC_DEFAULT;
    const box = shopBox(set ? String(ai.cfg.idleSec) : '', `${IDLE_SEC_DEFAULT} (standard)`, (t) => { const n = Number(t); const ok = /^\d+$/.test(t) && n >= IDLE_SEC_MIN && n <= IDLE_SEC_MAX; box.title = ok ? tip : `A whole number of seconds, ${IDLE_SEC_MIN} to ${IDLE_SEC_MAX}`; return ok ? n : null; }, (v) => { ai.cfg.idleSec = v ?? IDLE_SEC_DEFAULT; });
    box.title = tip;
    return row('Give up after (seconds)', box);
  };
  const modelRow = (job) => {
    selects[job] = select([['', '…']], '', (v) => { ai.cfg[job].model = v; });
    fillModels(job);
    return row('Model', selects[job]);
  };
  const testBtns = {};
  const statusRow = (job) => {
    const btn = (testBtns[job] = h('button', { class: 'btn small', style: { marginLeft: '8px', flexShrink: 0 }, onclick: () => test(job, btn) }, iconEl('check'), 'Test'));
    dot(lines[job], '', 'Not tested yet');
    return row('Status', h('div', { style: { display: 'flex', alignItems: 'center' } }, lines[job], btn));
  };
  // Set Up Models: LM Studio downloads what is missing and loads each job's model where it belongs (electron/ai.cjs)
  let setupOff = null;
  const setupBtn = h('button', {
    class: 'btn small',
    style: { flexShrink: 0 },
    onclick: async () => {
      if (setupOff) { host.aiSetupCancel(); dot(setupLine, 'busy', 'Stopping…'); return; }
      setupBtn.innerHTML = ''; setupBtn.append(iconEl('close'), 'Stop');
      for (const b of Object.values(testBtns)) b.disabled = true;
      dot(setupLine, 'busy', 'Starting…');
      setupOff = host.onAiProgress((m) => dot(setupLine, m.step === 'done' ? 'on' : 'busy', m.text));
      try {
        // the servers and the expert share as typed on the page go with it (nothing else is written before OK)
        const cfg = await host.aiSetup({ cpuExperts: ai.cfg.brain.cpuExperts, servers: { brain: { host: ai.cfg.brain.host, port: ai.cfg.brain.port }, worker: { host: ai.cfg.worker.host, port: ai.cfg.worker.port } } });
        Object.assign(ai.cfg, cfg);
        ai.was = JSON.stringify(ai.cfg); // Set Up wrote them; OK writes again only for what changes after
        for (const job of Object.keys(lines)) { inputs[job].value = serverText(ai.cfg[job]); fillModels(job); }
        toast('The models are loaded: Ask AI and AI Fill can use them now', 'ok', 6000);
      } catch (err) {
        dot(setupLine, 'warn', String(err.message || err).replace(/\.$/, ''), err.message);
        toast(err.message, 'error', 6000);
      } finally {
        setupOff?.(); setupOff = null;
        for (const b of Object.values(testBtns)) b.disabled = false;
        setupBtn.innerHTML = ''; setupBtn.append(iconEl('ai-models'), 'Set Up Models…');
      }
    },
  }, iconEl('ai-models'), 'Set Up Models…');
  const whereLine = statusLine();
  dot(whereLine, 'busy', 'Looking at this PC\'s cards…');
  host.aiRecommend().then((r) => {
    dot(whereLine, r.gpus?.length ? 'on' : 'warn', r.why);
    // the Expert layers box follows the card while the setting is still the default (a 24 GB card: 40%, not 60%)
    const rec = Number(r.brain?.cpuExperts);
    if (r.brain?.on && Number.isFinite(rec)) { ai.rec = rec; applyRec(); }
  }).catch((e) => dot(whereLine, 'warn', e.message));
  // the card's share, while the person has not chosen one (the setting is still the default); whichever comes first
  const applyRec = () => {
    if (!ai.cfg || ai.rec === undefined || ai.cfg.brain.cpuExperts !== DEFAULT_AI().brain.cpuExperts || ai.rec === ai.cfg.brain.cpuExperts) return;
    ai.cfg.brain.cpuExperts = ai.rec;
    ai.expertBox?.(String(ai.rec));
  };
  dot(setupLine, '', 'Downloads what is missing, loads each model where it belongs');
  const page = (cfg) => {
    ai.cfg = cfg;
    applyRec();
    return [
      h('h3', null, 'Local AI (models on this PC or the shop\'s network)'),
      row('This PC', whereLine),
      row('', h('div', { style: { display: 'flex', alignItems: 'center' } }, setupBtn, h('span', { style: { marginLeft: '8px' } }, setupLine))),
      h('h3', null, `Brain (${AI_JOBS.brain})`),
      serverRow('brain'),
      modelRow('brain'),
      row('Expert layers', (() => { const sel = select(EXPERT_CHOICES, String(cfg.brain.cpuExperts), (v) => { cfg.brain.cpuExperts = Number(v); }); ai.expertBox = (v) => { sel.value = v; }; return sel; })()),
      statusRow('brain'),
      h('h3', null, `Worker (${AI_JOBS.worker})`),
      serverRow('worker'),
      modelRow('worker'),
      statusRow('worker'),
      row('Score', h('span', null, evalWords(cfg.eval))),
      h('h3', null, 'Waiting (how long to wait for the AI)'),
      idleRow(),
      h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
        'Set Up Models… downloads Qwen 3.5 35B-A3B (the brain) and Qwen 3.5 9B (the worker) through LM Studio and loads them where they belong; another model loaded in LM Studio can be picked in the Model box after Test. Nothing of a drawing leaves the shop: a server is LM Studio on this PC or a machine on the shop\'s own network, never an address on the internet. The worker\'s answers fill a row only as a suggestion you Accept; the score says how it did on the rows you corrected yourself.'),
    ];
  };
  if (ai.cfg) return page(ai.cfg);
  // the settings are still being read: the rows appear when they are
  const holder = h('div', null, statusLine());
  holder.firstChild.append(h('span', { class: 'jd-dot busy' }), h('span', null, 'Reading the settings…'));
  ai.loading.then((cfg) => { holder.innerHTML = ''; holder.append(...page(cfg)); });
  return [holder];
}
function statusLine() { return h('div', { style: { display: 'flex', alignItems: 'center', gap: '2px' } }); }

/** A check's result in a toast (src/core/updatefeed.js words). */
function checkToast(v) {
  const w = checkWords(v);
  if (w) toast(w.text, w.kind, w.ms);
}

/** Updates page: JDcad checks for a new version by itself, downloads it quietly and asks before it installs (Home). */
function updatesPage(p, checkNow = false, savedFeed = '') {
  const status = statusLine();
  const installed = h('span');
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const words = (m) => String(m || '').replace(/\.$/, ''); // a status line, not a sentence (the AI Control page's way)
  const render = (v) => {
    status.innerHTML = '';
    if (!v) {
      status.append(h('span', { class: 'jd-dot busy' }), h('span', null, 'Checking…'));
      return;
    }
    installed.textContent = v.installed ? `AlmostCAD ${v.installed}` : 'AlmostCAD';
    const line = (dot, text, tip) => status.append(h('span', { class: `jd-dot${dot ? ` ${dot}` : ''}` }), h('span', { title: tip || null }, text));
    switch (v.status) {
      case 'off': line('warn', words(v.message) || 'This copy cannot update itself'); break;
      case 'checking': line('busy', 'Checking…'); break;
      case 'none': line('on', v.checkedAt ? `Up to date (checked ${time(v.checkedAt)})` : 'Up to date'); break;
      case 'downloading': line('busy', `Downloading ${v.version} · ${v.percent}%`); break;
      case 'ready': line('on', `${v.version} is ready: Restart and Update on Home`); break;
      case 'error': line('warn', words(v.message), v.message); break;
      default: line('', 'Not checked yet');
    }
  };
  render(null);
  const refresh = () => host.updateStatus().then(render).catch((e) => render({ status: 'error', message: e.message }));
  refresh();
  // follows a download while the page shows
  const timer = setInterval(() => { if (!status.isConnected) clearInterval(timer); else refresh(); }, 1000);
  const checkBtn = h('button', {
    class: 'btn small',
    onclick: async () => {
      const bad = feedProblem(p.updateFeed);
      if (bad) { toast(bad, 'error', 7000); return; }
      // the check reads the saved update address (never one from a page): a new one is kept by OK first
      if ((p.updateFeed || '') !== savedFeed) { toast('Press OK to keep the new update address, then check for updates', 'warn', 6000); return; }
      checkBtn.disabled = true;
      render({ status: 'checking' });
      try {
        const v = await host.updateCheck({ channel: p.updateChannel || 'latest' });
        checkToast(v);
        if (v && !v.failed) render(v);
        else refresh();
      } catch (err) {
        toast(err.message, 'error', 6000);
        refresh();
      } finally {
        checkBtn.disabled = false;
      }
    },
  }, iconEl('update'), 'Check for Updates');
  if (checkNow) setTimeout(() => checkBtn.click(), 0); // Help > Check for Updates…
  return [
    h('h3', null, 'Updates'),
    check('Check for updates automatically', p.updateAuto !== false, (v) => { p.updateAuto = v; }),
    row('Status', status),
    row('Installed', installed),
    row('', h('div', null, checkBtn)),
    h('h3', null, 'Where updates come from'),
    row('Versions for', select([['latest', 'Everyone'], ['beta', 'Testers (early versions)']], p.updateChannel === 'beta' ? 'beta' : 'latest', (v) => { p.updateChannel = v; })),
    row('Update address', text(p.updateFeed || '', 'Blank = the address AlmostCAD came with', (v) => { p.updateFeed = v.trim(); })),
    h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
      'AlmostCAD checks 10 seconds after it starts and every 4 hours, downloads a new version in the background and never installs it by itself: Home shows Restart and Update when it is ready. Testers get early versions as well as everyone\'s.'),
  ];
}

/** Shop Machines page: the shop's machines and their limits and speeds, for the Fab Check and the SHOP workspace (blank = not checked / generic). */
function shopMachinesPage(p) {
  const f = p.fab;
  const set = (key, field, v) => {
    const o = { ...(f[key] || {}) };
    if (v === null || v === undefined) delete o[field]; else o[field] = v;
    if (Object.keys(o).length) f[key] = o; else delete f[key];
  };
  // older preferences ({process, table}) open as that machine (on this copy: Cancel leaves them as they were)
  if (!f.cutting && (f.process || f.table)) {
    const id = PROCESSES.some((x) => x.id === f.process) ? f.process : PROCESSES[0].id;
    f.cutting = { [id]: { ...(f.table || {}), ...(f.process === id ? { on: true } : {}) } };
    delete f.process; delete f.table;
  }
  const cut = (id, field, v) => {
    const all = { ...(f.cutting || {}) };
    const o = { ...(all[id] || {}) };
    if (v === null || v === undefined) delete o[field]; else o[field] = v;
    if (Object.keys(o).length) all[id] = o; else delete all[id];
    if (Object.keys(all).length) f.cutting = all; else delete f.cutting;
  };
  const sized = (o) => o?.x > 0 && o?.y > 0;
  // one section per cutting machine; In use follows the size until it is ticked or unticked by hand
  const cutting = PROCESSES.flatMap((x) => {
    const c = f.cutting?.[x.id] || {};
    const size = x.id === 'punch' ? 'Sheet size' : 'Cutting area';
    const box = check('In use', c.on ?? sized(c), (v) => cut(x.id, 'on', v));
    const cb = box.querySelector('input');
    const sizeSet = (field) => (v) => {
      cut(x.id, field, v);
      const o = f.cutting?.[x.id];
      if (o?.on === undefined) cb.checked = !!sized(o);
    };
    // a plasma or laser table's speeds: how long a program runs in the SHOP workspace's Toolpath Check
    const speeds = x.id === 'punch' ? [] : [
      row('Rapid speed (in/min)', numberBox(c.rapid, (v) => cut(x.id, 'rapid', v))),
      row('Pierce time (seconds)', numberBox(c.pierce, (v) => cut(x.id, 'pierce', v))),
    ];
    return [
      h('h3', null, machineLabel(x.id)),
      row(`${size} length`, lengthBox(c.x, sizeSet('x'))),
      row(`${size} width`, lengthBox(c.y, sizeSet('y'))),
      ...speeds,
      box,
    ];
  });
  // the duct shop's forming machines: what the SHOP workspace's simulations and checks use (blank = generic)
  const former = (key, label) => [
    h('h3', null, label),
    row('Roll stations', numberBox(f[key]?.stations, (v) => set(key, 'stations', v === null ? null : Math.round(v)))),
    row('Thickest sheet', lengthBox(f[key]?.maxT, (v) => set(key, 'maxT', v), { gauge: true })),
    row('Feed speed (ft/min)', numberBox(f[key]?.feedFpm, (v) => set(key, 'feedFpm', v))),
  ];
  return [
    ...cutting,
    h('h3', null, 'Press brake'),
    row('Bending length', lengthBox(f.brake?.length, (v) => set('brake', 'length', v))),
    row('Tonnage (US tons)', numberBox(f.brake?.tons, (v) => set('brake', 'tons', v))),
    row('V die openings', diesBox(f.brake?.dies, (v) => set('brake', 'dies', v))),
    h('h3', null, 'Shear'),
    row('Blade length', lengthBox(f.shear?.length, (v) => set('shear', 'length', v))),
    row('Rated thickness (mild steel)', lengthBox(f.shear?.mild, (v) => set('shear', 'mild', v), { gauge: true })),
    ...former('tdc', 'TDC machine'),
    ...former('pittsburgh', 'Pittsburgh machine'),
    ...former('edger', 'Edger'),
    ...former('beader', 'Beader'),
    h('h3', null, 'Rolls'),
    row('Roll length', lengthBox(f.rolls?.length, (v) => set('rolls', 'length', v))),
    row('Thickest sheet', lengthBox(f.rolls?.maxT, (v) => set('rolls', 'maxT', v), { gauge: true })),
    row('Feed speed (ft/min)', numberBox(f.rolls?.feedFpm, (v) => set('rolls', 'feedFpm', v))),
    h('h3', null, 'Welding table'),
    row('Welding speed (in/min)', numberBox(f.weld?.travel, (v) => set('weld', 'travel', v))),
    h('h3', null, 'Spot welder'),
    row('Throat depth', lengthBox(f.spotWelder?.throat, (v) => set('spotWelder', 'throat', v))),
    h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
      'Leave a machine blank if you don\'t have it: the Fab Check skips its checks, and the SHOP workspace shows a generic one (its speeds generic too). Uncheck In use to keep a machine\'s numbers but leave it out of the checks (one still being set up). The first cutting machine in use is the main one; a part only another one can cut gets a note saying which. Until the V dies are entered, the die for each thickness is estimated at 8 x T (10 x T over 1/2"), the published air-bending rule. Type sizes the usual way (10 ft, 1/4, 3/8 in). Shears are rated in mild steel; stainless is checked at about 60% of the rating.'),
  ];
}

/**
 * Takeoff Standards page: the numbers the TAKEOFF workspace builds and checks a takeoff with (blank = the standard
 * shown) and which checks run. Kept in prefs.takeoff: { std: { group: { field: value } }, checks: { kind: false } }.
 */
function takeoffPage(p) {
  const t = p.takeoff;
  const put = (group, field) => (v) => {
    const all = { ...(t.std || {}) };
    const o = { ...(all[group] || {}) };
    if (v === null) delete o[field]; else o[field] = v;
    if (Object.keys(o).length) all[group] = o; else delete all[group];
    if (Object.keys(all).length) t.std = all; else delete t.std;
  };
  const has = (v) => Number.isFinite(v) && v >= 0;
  // a plain number (fpm, degrees, a multiple, a percent): the standard and its unit in the empty box; typed with its
  // unit or as a fraction too (2500 fpm, 20°, 10%, 1 1/2)
  const num = (group, field, label, unit = '') => {
    const def = TAKEOFF_STD[group]?.[field], cur = t.std?.[group]?.[field];
    const withUnit = (v) => `${v}${unit === '°' || unit === '%' ? unit : unit ? ` ${unit}` : ''}`;
    const parse = (x) => positive(plainNumber(unit ? x.replace(new RegExp(`\\s*(${unit === '°' ? '°|deg(rees)?' : unit === '%' ? '%|percent' : unit})\\s*$`, 'i'), '') : x));
    return row(label, shopBox(cur > 0 ? withUnit(cur) : '', `${withUnit(def)} (standard)`, parse, put(group, field)));
  };
  // a length typed the usual way (2, 1/2, 5 ft); kept in inches, or in feet with { feet: true } (where a number with no
  // unit is feet, the field's own unit: 6, 1/2, 1 1/2); zero allowed with { zero: true }; at least `min` inches
  const len = (group, field, label, { feet = false, zero = false, min = 0 } = {}) => {
    const k = feet ? 12 : 1;
    const def = TAKEOFF_STD[group]?.[field], cur = t.std?.[group]?.[field];
    const shown = (v) => (feet ? formatLength(v * k, { format: 'architectural', denom: 16 }) : inchText(v));
    const parse = (x) => {
      const v = feet && !/['"a-z]/i.test(x) ? parseLength(x) * 12 : parseLength(x);
      if (min && v < min) return null;
      return zero ? (has(v) ? v / k : null) : (positive(v) === null ? null : v / k);
    };
    return row(label, shopBox(has(cur) && (zero || cur > 0) ? shown(cur) : '', `${shown(def)} (standard)`, parse, put(group, field)));
  };
  const kinds = [['connection', 'open ends, taps that miss, boxes and diffusers not fed'], ['ceiling', 'under the structure, over the ceiling'], ['clash', 'two separate duct lines in one place'], ['trades', 'duct that hits or comes close to another trade\'s model loaded in'], ['airflow', 'boxes against their diffusers, air speed, duct sizing'], ['count', 'boxes, air devices, rooms'], ['hangers', 'spacing, sizes past SMACNA\'s tables, rods through other duct'], ['makeup', 'a zone\'s make-up air against its exhaust'], ['rated', 'a duct through a rated wall with no damper']];
  // (0.91.0) a choice among words: blank (the standard) when it is the standard's
  const pick = (group, field, label, opts, { asNumber = false } = {}) => {
    const def = TAKEOFF_STD[group]?.[field], cur = t.std?.[group]?.[field];
    return row(label, select(opts, String(cur ?? def), (v) => put(group, field)(String(v) === String(def) ? null : asNumber ? Number(v) : v)));
  };
  return [
    h('h3', null, 'Checks the takeoff runs'),
    ...kinds.map(([k, what]) => check(`${CHECK_WORDS[k]} (${what})`, t.checks?.[k] !== false, (v) => {
      const c = { ...(t.checks || {}) };
      if (v) delete c[k]; else c[k] = false;
      if (Object.keys(c).length) t.checks = c; else delete t.checks;
    })),
    h('h3', null, 'Air speed (fpm, highest)'),
    num('velocityFpm', 'supplyUpstream', 'Supply ahead of boxes', 'fpm'),
    num('velocityFpm', 'supplyDownstream', 'Supply after boxes', 'fpm'),
    num('velocityFpm', 'return', 'Return', 'fpm'),
    num('velocityFpm', 'exhaust', 'Exhaust', 'fpm'),
    num('velocityFpm', 'outside', 'Outside air', 'fpm'),
    num('velocityFpm', 'runout', 'Runouts to diffusers', 'fpm'),
    // (round 9) the duct sizing check's equal friction rates (checks.js, sizing.js)
    h('h3', null, 'Duct sizing (inches of water lost per 100 ft)'),
    num('frictionInWg', 'supplyUpstream', 'Supply ahead of boxes'),
    num('frictionInWg', 'supplyDownstream', 'Supply after boxes'),
    num('frictionInWg', 'return', 'Return'),
    num('frictionInWg', 'exhaust', 'Exhaust'),
    num('frictionInWg', 'outside', 'Outside air'),
    num('frictionInWg', 'overPct', 'Undersized past the rate by', '%'),
    num('frictionInWg', 'lowShare', 'Oversized under this share of the rate'),
    h('h3', null, 'Fittings'),
    num('transitionDeg', 'diverging', 'Transition getting bigger', '°'),
    num('transitionDeg', 'converging', 'Transition getting smaller', '°'),
    num('elbowRadius', 'rect', 'Radius elbow, rectangular (x width)'),
    num('elbowRadius', 'round', 'Radius elbow, round (x diameter)'),
    num('offsetDeg', 'value', 'Offset (going up or down)', '°'),
    // (round 8) a jog in plan: one piece (an offset transition) up to this slope and this long, else two elbows
    num('planOffset', 'maxDeg', 'Offset in plan, one piece up to', '°'),
    len('planOffset', 'maxIn', 'Offset in plan, one piece as long as'),
    len('jointIn', 'value', 'Straight duct between joints', { min: 12 }),
    len('accessoryIn', 'damper', 'Volume damper (along the duct)'),
    len('accessoryIn', 'fireDamper', 'Fire damper sleeve'),
    len('accessoryIn', 'accessDoor', 'Straight with an access door'),
    len('accessoryIn', 'splitter', 'Straight with a splitter'),
    len('accessoryIn', 'flexConnector', 'Flex connector at a fan'),
    check('A flex connector where a duct meets a fan or an air handler', t.std?.fanFlex?.value !== false, (v) => {
      const std = { ...(t.std || {}) };
      if (v) delete std.fanFlex; else std.fanFlex = { value: false };
      if (Object.keys(std).length) t.std = std; else delete t.std;
    }),
    // (0.104.0) a loss coefficient the shop types for a kind of fitting: Pressure Drop uses it instead of a calculated one
    h('h3', null, 'Fitting losses (C, blank = calculated)'),
    ...[['elbow', 'Elbow'], ['transition', 'Size change'], ['tee_run', 'Run past a tee'], ['tee_branch', 'Branch off a tee'], ['tap_run', 'Run past a tap'], ['tap_branch', 'Branch off a tap']]
      .map(([k, label]) => row(label, shopBox(Number.isFinite(t.std?.fittingLoss?.[k]) ? String(t.std.fittingLoss[k]) : '', 'calculated', (x) => positive(plainNumber(x)), put('fittingLoss', k)))),
    // (round 8) a lined duct's liner when the job's spec says none, and the drawings' sizes clear inside
    h('h3', null, 'Duct liner'),
    len('liner', 'thicknessIn', 'Liner (when the job says none)'),
    num('roughnessMm', 'linerFacedMm', 'Faced liner roughness', 'mm'),
    num('roughnessMm', 'linerSprayedMm', 'Spray-coated liner roughness', 'mm'),
    check('Duct sizes on drawings are clear inside (a lined duct\'s sheet metal grows by its liner)', t.std?.liner?.clearInside !== false, (v) => {
      const std = { ...(t.std || {}) };
      const o = { ...(std.liner || {}) };
      if (v) delete o.clearInside; else o.clearInside = false;
      if (Object.keys(o).length) std.liner = o; else delete std.liner;
      if (Object.keys(std).length) t.std = std; else delete t.std;
    }),
    // (0.104.0) how far a zone's make-up air may be from what it should be before the check warns
    h('h3', null, 'Make-up air'),
    num('makeupAir', 'toleranceCfm', 'Make-up band, either way', 'cfm'),
    // (0.104.0) which rated walls need a damper where a duct goes through, how far from the wall one may sit, the thickness of a wall marked by hand
    h('h3', null, 'Rated walls'),
    num('ratedWall', 'minMinutes', 'Walls rated at least (0: every one)', 'min'),
    len('ratedWall', 'reachIn', 'Damper may sit from the wall', { zero: true }),
    len('ratedWall', 'thicknessIn', 'Wall marked by hand: thickness'),
    h('h3', null, 'Room and limits'),
    len('clearanceIn', 'ceiling', 'Duct bottom over the ceiling', { zero: true }),
    len('clearanceIn', 'structure', 'Duct top under the structure', { zero: true }),
    len('clearanceIn', 'between', 'Between two duct lines that cross', { zero: true }),
    len('ceilingFt', 'value', 'Ceiling (no height given)', { feet: true }),
    len('plenumIn', 'value', 'Ceiling to structure (no height given)'),
    len('defaultDuctGapIn', 'value', 'Duct over ceiling (no height given)', { zero: true }),
    num('airflowTolerancePct', 'value', 'Box against its diffusers (%)', '%'),
    len('flexMaxFt', 'value', 'Longest flex', { feet: true }),
    len('clashIn', 'tight', 'Overlap left out under', { zero: true }),
    len('clashIn', 'crash', 'Overlap that is a crash'),
    // (0.91.0) the shop's hangers (hangers.js): SMACNA's tables size them, these are the shop's choices
    h('h3', { 'data-sec': 'hangers' }, 'Hangers'),
    pick('hangers', 'rectType', 'Rectangular and flat oval duct', [['trapeze', 'Trapeze: two rods and a strut or angle under it'], ['strap', 'Straps: a pair up its sides']]),
    pick('hangers', 'rectSpacingFt', 'Rectangular spacing', [['10', '10 ft'], ['8', '8 ft'], ['5', '5 ft'], ['4', '4 ft']], { asNumber: true }),
    pick('hangers', 'roundType', 'Round duct', [['band', 'A band and a rod (over 36": two, a trapeze)'], ['strap', 'Straps']]),
    len('hangers', 'roundSpacingFt', 'Round spacing (12 ft at most)', { feet: true }),
    pick('hangers', 'member', 'Trapeze', [['strut', 'Strut: the lightest that carries it'], ['angle', 'Angle: the lightest that carries it']]),
    pick('hangers', 'minRodIn', 'Smallest rod', [['0.25', '1/4"'], ['0.375', '3/8"'], ['0.5', '1/2"']], { asNumber: true }),
    len('hangers', 'rodOutIn', 'Rods out from the duct (6" max)'),
    len('hangers', 'strutPastIn', 'Strut past each rod', { zero: true }),
    len('hangers', 'rodBelowIn', 'Rod past the strut', { zero: true }),
    len('hangers', 'strapTopIn', 'Strap past the structure', { zero: true }),
    len('hangers', 'endIn', 'Last hanger in from a free end'),
    row('What holds a rod up', shopBox(t.std?.hangers?.upper || '', `${TAKEOFF_STD.hangers.upper} (standard)`, (x) => (x.trim() ? x.trim().slice(0, 40) : null), put('hangers', 'upper'))),
    h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
      'TAKEOFF > MODIFY > Lay Out Hangers hangs every duct line: a hanger within 2 ft of each elbow and 4 ft of each branch (SMACNA S4.0), 36 in. at most past the last one at a free end, the rest evenly at the spacing. Each is sized from your hanger tables (TAKEOFF > Hangers > Hanger Tables…): rods and straps by half the duct\'s perimeter and the spacing (rectangular) or by the diameter (round), the trapeze by the members and loads for the duct it carries. With no tables entered, no hanger is sized. A tighter spacing from the job\'s spec (Read Spec) wins. What holds a rod up (a beam clamp, an insert, an anchor) is the word the takeoff list counts.'),
    // (0.74.0) the shop's gauge by duct width for each pressure class: what the Shop Drawing Check holds a piece to
    // (gauges.js; prefs.takeoff.gauges keeps each class's line)
    h('h3', null, 'Gauge by duct width (Shop Drawing Check)'),
    ...GAUGE_CLASSES.map((c) => {
      const key = classKey(c);
      return row(`${pressureWords(c)} class`, shopBox(t.gauges?.[key] || '', 'not checked', (x) => { const r = parseGauges(x); return r?.length ? gaugeText(r) : null; }, (v) => {
        const g = { ...(t.gauges || {}) };
        if (v === null) delete g[key]; else g[key] = v;
        if (Object.keys(g).length) t.gauges = g; else delete t.gauges;
      }));
    }),
    h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
      'Your shop\'s gauge for each pressure class (either sign), by a duct\'s longest side or a round\'s diameter in inches: a gauge, the word to and the widest side it is used up to, then the next; a last gauge alone is for anything wider. It is written like 24 to 30, 22 to 54, 20, with your shop\'s own numbers. Blank: that class is not checked. The Shop Drawing Check on a sheet lists the pieces thinner than this.'),
    h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '6px', lineHeight: 1.5 } },
      'Blank uses the standard shown (design guidance and typical catalog sizes — check them against your jobs and your shop). Type sizes the usual way (2, 1/2, 5 ft); the longest flex is in feet when no unit is typed. The air speeds are the highest the checks let through before saying so; a transition\'s angle is its steepest side off the duct, and at that angle it needs the length the check works out; the fittings in the 3D view are drawn with these numbers. A takeoff that gives its own joint length keeps it; the duct over the ceiling is used, when a takeoff is opened, for duct it gives no height.'),
  ];
}

const inchText = (v) => formatLength(v, { format: 'fractional', denom: 64 });
/** Steel sheet gauge -> thickness (the sheet standards' steel table): "10 ga", "10 gauge", "16 gage". */
function gaugeThickness(t) {
  const m = /^#?(\d{1,2})\s*(ga|gauge|gage)\.?$/i.exec(t.trim());
  if (!m) return NaN;
  const row = SHEET_STANDARDS.materials.find((x) => x.id === 'galv')?.gauges.find(([g]) => g === String(+m[1]));
  return row ? row[1] : NaN;
}
/**
 * A box for a shop number: blank = not set (on(null)); anything else must read through `parse` (else marked bad, the
 * last good value kept). The page's text() box with its input read through `parse` and the bad mark.
 */
function shopBox(shown, placeholder, parse, on) {
  const i = text(shown, placeholder, () => {});
  i.oninput = () => {
    const t = i.value.trim();
    if (!t) { i.classList.remove('bad'); on(null); return; }
    let v = null;
    try { v = parse(t); } catch { v = null; }
    i.classList.toggle('bad', v === null);
    if (v !== null) on(v);
  };
  return i;
}
const positive = (v) => (Number.isFinite(v) && v > 0 ? v : null);
/** A number as the shop writes one: 2500, 1.5, 3/4, 1 1/2 (NaN otherwise). */
function plainNumber(t) {
  const m = /^\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:\s+(\d+)\/(\d+))?|(\d+)\/(\d+))\s*$/.exec(t);
  if (!m) return NaN;
  if (m[4]) return +m[5] ? +m[4] / +m[5] : NaN;
  return +m[1] + (m[2] ? (+m[3] ? +m[2] / +m[3] : NaN) : 0);
}
/** A length: "10 ft", "60", "1/4" (and gauge numbers like "10 ga" when asked). */
function lengthBox(value, on, { gauge = false } = {}) {
  return shopBox(value > 0 ? inchText(value) : '', gauge ? 'not set — e.g. 10 ga or 1/4' : 'not set', (t) => positive(gauge && gaugeThickness(t) > 0 ? gaugeThickness(t) : parseLength(t)), on);
}
function numberBox(value, on) {
  return shopBox(value > 0 ? String(value) : '', 'not set', (t) => positive(Number(t)), on);
}
/** V die openings as a list: "1/4, 3/8, 1/2, 7/8". */
function diesBox(value, on) {
  return shopBox((value || []).map((v) => inchText(v).replace(/"$/, '')).join(', '), 'not set — e.g. 1/4, 3/8, 1/2', (t) => {
    const vals = t.split(/[,;]+/).map((x) => x.trim()).filter(Boolean).map((x) => positive(parseLength(x)));
    return vals.length && vals.every((v) => v !== null) ? [...new Set(vals)].sort((a, b) => a - b) : null;
  }, on);
}

function describeScheme(k) {
  const s = NAV_SCHEMES[k] || NAV_SCHEMES.standard;
  return `Orbit: ${s.orbit} · Pan: ${s.pan} · Zoom: ${s.zoom}`;
}
/**
 * (c132) Preferences > Duct > AlmostCAM engine: Classic (Python, the default) or New (preview) (the Rust engine). Offered only
 * when this copy carries the new engine (app:info almostcamNew); takes effect the next time the AlmostCAM tab starts it.
 */
function camEngineRow(p) {
  const box = h('div', { class: 'cam-engine' });
  if (isWeb()) return box;
  host.appInfo().then((info) => {
    if (!info || !info.almostcamNew) return;
    const def = info.almostcamEngineDefault === 'preview' ? 'preview' : 'classic';
    box.append(
      row('AlmostCAM engine', select([['classic', 'Classic'], ['preview', 'New (preview)']], p.jductcamEngine === 'preview' || p.jductcamEngine === 'classic' ? p.jductcamEngine : def, (v) => { p.jductcamEngine = v; })),
      h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px', marginTop: '2px', lineHeight: 1.5 } },
        'The new engine runs the same AlmostCAM page without Python. It is used the next time the AlmostCAM tab starts AlmostCAM.'),
    );
  }).catch(() => {});
  return box;
}
function row(label, control) { return h('div', { class: 'drow' }, h('label', null, label), control); }
function select(opts, value, on) {
  const s = h('select', { class: 'inp' }, opts.map(([v, l]) => h('option', { value: v }, l)));
  s.value = value;
  s.onchange = () => on(s.value);
  return s;
}
function text(value, placeholder, on) {
  const i = h('input', { class: 'inp', value, placeholder, spellcheck: 'false' });
  i.oninput = () => on(i.value);
  return i;
}
function check(label, value, on) {
  const cb = h('input', { type: 'checkbox' });
  cb.checked = !!value;
  cb.onchange = () => on(cb.checked);
  return h('label', { class: 'chk' }, cb, h('span', null, label));
}

/** Document units dialog. */
export function openUnits(app) {
  const s = { ...app.doc.settings };
  const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', minWidth: '360px' } },
    row('Length display', select([['fractional', 'Fractional inches'], ['decimal', 'Decimal inches'], ['architectural', 'Architectural (ft-in)'], ['mm', 'Millimeters']], s.displayFormat, (v) => { s.displayFormat = v; })),
    row('Fraction precision', select([['16', '1/16'], ['32', '1/32'], ['64', '1/64'], ['128', '1/128']], String(s.denom), (v) => { s.denom = +v; })),
    row('Decimal places', select([['2', '2'], ['3', '3'], ['4', '4']], String(s.decimals), (v) => { s.decimals = +v; })),
    h('div', { style: { color: 'var(--text-dim)', fontSize: '11.5px' } }, 'Design units are inches. Type any unit in a value box (mm, ft, 2\'-6 1/2") and it converts.'));
  modal({
    title: 'DOCUMENT SETTINGS — UNITS', body, width: 460,
    buttons: [{ label: 'OK', primary: true, action: async () => { await app.commit('Units', (doc) => { Object.assign(doc.data.settings, s); }, app.doc.features.length); app.emit('display'); app.sketch?.render(); } }, { label: 'Cancel' }],
  });
}

/** Change Parameters dialog (user + model parameters). */
export function openParameters(app) {
  const doc = app.doc;
  const table = h('table', { class: 'ptable' });
  const wrap = h('div', { class: 'ptable-wrap' }, table);
  const render = () => {
    table.innerHTML = '';
    table.append(h('tr', null, ...['Name', 'Expression', 'Value', 'Comment', ''].map((t) => h('th', null, t))));
    const vals = doc.evalParams();
    const params = Object.entries(doc.data.params);
    const user = params.filter(([, p]) => p.user);
    const model = params.filter(([, p]) => !p.user);
    table.append(h('tr', { class: 'grp' }, h('td', { colspan: 5 }, `User Parameters (${user.length})`)));
    for (const [name, p] of user) table.append(paramRow(name, p, vals, true));
    // add row
    const nName = h('input', { class: 'inp', placeholder: 'Name' });
    const nExpr = h('input', { class: 'inp', placeholder: 'Expression, e.g. 24 in' });
    const nKind = h('select', { class: 'inp' }, h('option', { value: 'length' }, 'Length'), h('option', { value: 'angle' }, 'Angle'), h('option', { value: 'scalar' }, 'No units'), h('option', { value: 'text' }, 'Text')); // (0.113.0 c114c: text parameters)
    const add = h('button', { class: 'btn small', onclick: async () => {
      const name = nName.value.trim(), expr = nExpr.value.trim() || (nKind.value === 'text' ? "''" : '0');
      if (!isValidParamName(name)) { toast('Invalid parameter name', 'error'); return; }
      if (doc.param(name)) { toast('That name already exists', 'error'); return; }
      try { await app.commit('Add parameter', (d) => d.setUserParam(name, expr, nKind.value), doc.features.length); render(); }
      catch (e) { toast(e.message, 'error'); }
    } }, iconEl('plus'), ' Add');
    table.append(h('tr', null, h('td', null, nName), h('td', null, nExpr), h('td', null, nKind), h('td', null), h('td', null, add)));
    // model params grouped by owner feature
    const byOwner = new Map();
    for (const [name, p] of model) {
      const k = p.owner || '';
      if (!byOwner.has(k)) byOwner.set(k, []);
      byOwner.get(k).push([name, p]);
    }
    for (const [owner, list] of byOwner) {
      const f = doc.feature(owner);
      table.append(h('tr', { class: 'grp' }, h('td', { colspan: 5 }, f ? f.name : 'Other')));
      for (const [name, p] of list) table.append(paramRow(name, p, vals, false));
    }
  };
  const paramRow = (name, p, vals, user) => {
    const v = vals.get(name);
    const expr = h('input', { class: `inp${v?.error ? ' bad' : ''}`, value: p.expr, title: v?.error || '' });
    const valCell = h('td', { class: 'num' }, v?.error ? '—' : (p.kind === 'text' ? v.text : p.kind === 'length' ? app.fmtLen(v.value) : p.kind === 'angle' ? app.fmtAng(v.value) : String(+v.value.toFixed(4))));
    expr.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') expr.blur(); });
    expr.addEventListener('change', async () => {
      // (0.114.0) a joint's motion moves as a drag moves it: through the Motion Link that drives it, stopping at contact
      const route = p.kind !== 'text' ? motionRoute(app, name) : null;
      if (route) {
        let v;
        try { v = doc.evalExpr(expr.value, p.kind); } catch (e) { expr.classList.add('bad'); toast(`${name}: ${e.message}`, 'error'); return; }
        const r = await setJointValue(app, name, v, `Change ${name}`);
        const words = jointMoveWords(app, name, r, (x, nm) => (doc.param(nm)?.kind === 'angle' ? app.fmtAng(x) : app.fmtLen(x)));
        if (r.link) toast(words, 'info', 6000);
        render();
        return;
      }
      const t = doc.tryParamExpr(name, expr.value);
      if (!t.ok) { expr.classList.add('bad'); expr.title = t.error; toast(`${name}: ${t.error}`, 'error'); return; }
      const from = Math.max(0, doc.firstFeatureUsing([name]));
      await app.commit(`Change ${name}`, (d) => d.setParamExpr(name, expr.value), from);
      render();
    });
    const comment = h('input', { class: 'inp', value: p.comment || '' });
    comment.addEventListener('change', () => { p.comment = comment.value; doc.dirty = true; });
    const del = user ? h('button', { class: 'btn small', title: 'Delete', onclick: async () => {
      const users = Object.entries(doc.data.params).filter(([k, q]) => k !== name && q.expr.match(new RegExp(`\\b${name}\\b`)));
      if (users.length) { toast(`${name} is used by ${users.map((u) => u[0]).join(', ')}`, 'error'); return; }
      await app.commit('Delete parameter', (d) => d.deleteParam(name), doc.features.length); render();
    } }, iconEl('trash')) : null;
    const nameEl = user ? h('input', { class: 'inp', value: name }) : h('span', null, name);
    if (user) nameEl.addEventListener('change', async () => {
      try { await app.commit('Rename parameter', (d) => d.renameParam(name, nameEl.value.trim()), 0); render(); }
      catch (e) { toast(e.message, 'error'); nameEl.value = name; }
    });
    return h('tr', null, h('td', null, nameEl), h('td', null, expr), valCell, h('td', null, comment), h('td', null, del));
  };
  render();
  modal({ title: 'PARAMETERS', body: wrap, width: 900, buttons: [{ label: 'Done', primary: true }] });
}
