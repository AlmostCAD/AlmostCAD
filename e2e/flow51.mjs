// Preferences > Local AI (0.36.0), in the browser with a stub host: the page between AI Control and Updates, the
// Brain and Worker sections (Server, Model, Expert layers, Status + Test), Set Up Models with its progress, the score
// line; a server off the shop's network refused; Test lists the models and picks the job's; OK writes the settings
// only when they changed; the web version has no such page. Dark and light; no console errors.
import { launch } from './harness.mjs';

const STUB = () => {
  const stub = {};
  for (const n of ['openFile', 'openPath', 'saveFile', 'saveFileAs', 'exportFile', 'importFile', 'pickFolder', 'fileExists', 'getRecent', 'addRecent', 'clearRecent', 'getPrefs', 'setPrefs', 'autosaveWrite', 'autosaveList', 'autosaveClear', 'myAppearancesList', 'myAppearanceSave', 'myAppearanceDelete', 'myEnvironmentsList', 'myEnvironmentAdd', 'myEnvironmentRead', 'myEnvironmentDelete', 'readEnvironmentFile', 'appInfo', 'showItemInFolder', 'openExternal', 'setTitle', 'setDirty', 'printPdf', 'writeFile', 'printPdfTo', 'updateStatus', 'updateCheck', 'automationSetEnabled', 'automationInstallClaude', 'onAutomationCall', 'onOpenTakeoff', 'jductcamRequest', 'jductcamFind', 'jductcamLaunch', 'jductcamSendJob', 'cadDownloads', 'watchCadDownloads', 'unwatchCadDownloads', 'onCadDownload', 'readCadFile', 'readPdfFile', 'onOpenFile', 'onRequestDirtyState', 'onRequestSave', 'onRecoveryRequest', 'onPaletteRequest', 'rendererReady', 'bootProgress', 'correctionsLog', 'correctionsRead', 'openHelp', 'templatesList', 'templatesRead', 'templatesSave', 'templatesDelete', 'templatesImport', 'templatesExport', 'templatesFolder']) stub[n] = async () => null;
  stub.getRecent = async () => [];
  stub.getPrefs = async () => ({});
  stub.autosaveList = async () => [];
  stub.myAppearancesList = async () => [];
  stub.myEnvironmentsList = async () => [];
  stub.templatesList = async () => [];
  stub.appInfo = async () => ({ version: '0.36.0', platform: 'win32' });
  stub.updateStatus = async () => ({ status: 'none', installed: '0.36.0' });
  stub.automationStatus = async () => ({ available: true, enabled: false, calls: 0, claude: [] });
  const calls = (window.__ai = { calls: [], cfg: { brain: { host: '', port: 1234, model: '', cpuExperts: 0.6 }, worker: { host: '', port: 1234, model: '' }, eval: null }, progress: null });
  stub.aiConfig = async () => { calls.calls.push(['config']); return JSON.parse(JSON.stringify(calls.cfg)); };
  stub.aiSetConfig = async (c) => { calls.calls.push(['setConfig', JSON.parse(JSON.stringify(c))]); calls.cfg = c; return c; };
  stub.aiSetJob = async (job, patch) => { calls.calls.push(['setJob', job, JSON.parse(JSON.stringify(patch))]); Object.assign(calls.cfg[job], patch); return calls.cfg; };
  stub.aiSetEval = async (e) => { calls.cfg.eval = e; return calls.cfg; };
  stub.aiTest = async (job, typed) => {
    calls.calls.push(['test', job, JSON.parse(JSON.stringify(typed || null))]);
    const j = typed || calls.cfg[job];
    if (j.host === '10.0.0.9') throw new Error('nothing answers on port 1234 at 10.0.0.9');
    return { ok: true, ms: 12, version: '0.4.25', models: [{ id: 'qwen3.5-35b-a3b_moe' }, { id: 'qwen/qwen3.5-9b' }, { id: 'qwen/qwen3.8-27b' }, { id: 'text-embedding-nomic' }], loaded: ['qwen3.5-35b-a3b_moe', 'qwen/qwen3.5-9b'], model: job === 'brain' ? 'qwen3.5-35b-a3b_moe' : 'qwen/qwen3.5-9b', host: j.host || '127.0.0.1', port: j.port };
  };
  stub.aiRecommend = async () => ({ gpus: [{ name: 'NVIDIA GeForce RTX 3090', vramMb: 24576 }], brain: { on: true, cpuExperts: 0.4 }, worker: { on: true }, together: true, why: 'RTX 3090 (24 GB): the brain (40% of its experts in RAM) and the worker, both loaded' });
  stub.aiSetup = async (o) => {
    calls.calls.push(['setup', o]);
    for (const [step, text] of [['lmstudio', 'LM Studio 0.4.25 answers'], ['brain', 'Downloading Qwen3.5 35B-A3B (MoE)… 40%'], ['brain', 'Qwen3.5 35B-A3B (MoE) loaded as "brain"'], ['worker', 'Qwen3.5 9B loaded as "worker"'], ['done', 'Ready: brain, worker']]) {
      await new Promise((r) => setTimeout(r, 120));
      calls.progress?.({ step, text });
    }
    calls.cfg = { brain: { ...calls.cfg.brain, ...(o.servers?.brain || {}), model: 'brain', cpuExperts: o.cpuExperts }, worker: { ...calls.cfg.worker, ...(o.servers?.worker || {}), model: 'worker' }, eval: null };
    return JSON.parse(JSON.stringify(calls.cfg));
  };
  stub.aiSetupCancel = async () => false;
  stub.onAiProgress = (fn) => { calls.progress = fn; return () => { calls.progress = null; }; };
  window.jdcadHost = stub;
};

for (const theme of ['dark', 'light']) {
  const { page, check, shot, close, logs } = await launch({ theme });
  await page.evaluate(STUB);
  await page.evaluate(() => { window.jdcad.runCommand('prefs'); });
  await page.waitForSelector('.modal .prefs-nav', { timeout: 10000 });
  const nav = await page.evaluate(() => [...document.querySelectorAll('.modal .prefs-nav > div')].map((d) => d.textContent.trim()));
  const iA = nav.indexOf('AI Control'), iL = nav.indexOf('Local AI'), iU = nav.indexOf('Updates');
  check(iL === iA + 1 && iU === iL + 1, `a Local AI page between AI Control and Updates (${nav.join(', ')})`);
  await page.evaluate(() => [...document.querySelectorAll('.modal .prefs-nav > div')].find((d) => d.textContent.trim() === 'Local AI').click());
  await page.waitForFunction(() => document.querySelectorAll('.modal .prefs-page h3').length >= 3, null, { timeout: 5000 });
  await page.waitForTimeout(300);
  const p = await page.evaluate(() => ({
    heads: [...document.querySelectorAll('.modal .prefs-page h3')].map((x) => x.textContent),
    labels: [...document.querySelectorAll('.modal .prefs-page .drow > label')].map((x) => x.textContent),
    inputs: [...document.querySelectorAll('.modal .prefs-page input.inp')].map((i) => [i.value, i.placeholder]),
    dots: [...document.querySelectorAll('.modal .prefs-page .jd-dot')].map((d) => d.className),
    status: [...document.querySelectorAll('.modal .prefs-page .drow')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
    buttons: [...document.querySelectorAll('.modal .prefs-page button.btn')].map((b) => b.textContent),
    experts: [...document.querySelectorAll('.modal .prefs-page .drow')].find((r) => r.querySelector('label')?.textContent === 'Expert layers')?.querySelector('select')?.value,
  }));
  check(JSON.stringify(p.heads) === JSON.stringify(['Local AI (models on this PC or the shop\'s network)', 'Brain (the big model that plans and calls the tools)', 'Worker (reads a piece of a sheet and fills a row)', 'Waiting (how long to wait for the AI)']), `the heads name the jobs (${p.heads.join(' | ')})`);
  check(JSON.stringify(p.labels) === JSON.stringify(['This PC', '', 'Server', 'Model', 'Expert layers', 'Status', 'Server', 'Model', 'Status', 'Score', 'Give up after (seconds)']), `the rows (${p.labels.join(', ')})`);
  check(p.inputs.length === 3 && p.inputs.slice(0, 2).every((i) => i[0] === '1234' && /Blank = LM Studio on this PC, port 1234/.test(i[1])), `two Server boxes showing the port, the placeholder says what blank means (${JSON.stringify(p.inputs)})`);
  check(p.inputs[2][0] === '' && p.inputs[2][1] === '60 (standard)', `Give up after starts blank with the standard 60 as its hint, like the other boxes with a standard (${JSON.stringify(p.inputs[2])})`);
  check(/RTX 3090 \(24 GB\): the brain \(40%/.test(p.status[0]), `This PC says what runs where (${p.status[0]})`);
  check(JSON.stringify(p.buttons) === JSON.stringify(['Set Up Models…', 'Test', 'Test']), `the buttons: Set Up Models…, Test, Test (${p.buttons})`);
  check(/Not scored yet: AlmostTakeoff > REVIEW > AI Fill > Score it on the rows you corrected/.test(p.status[9]), `the score line before any score (${p.status[9]})`);
  check(p.status[5].includes('Not tested yet') && p.status[8].includes('Not tested yet'), 'both statuses start Not tested yet');
  check(p.experts === '0.4', `the brain's expert layers follow the card while the setting is the default: a 3090 = 40% (${p.experts})`);
  await shot(`flow51-${theme}-page`);

  // a server off the shop's network is refused in the box (bad, with the reason as its tip)
  await page.fill('.modal .prefs-page input.inp >> nth=0', '8.8.8.8:1234');
  await page.waitForTimeout(100);
  const bad = await page.evaluate(() => { const i = document.querySelector('.modal .prefs-page input.inp'); return [i.classList.contains('bad'), i.title]; });
  check(bad[0] && /shop's network/.test(bad[1]), `an internet address is refused in the Server box (${bad[1]})`);
  await page.fill('.modal .prefs-page input.inp >> nth=0', '192.168.1.20:1234');
  await page.waitForTimeout(100);
  check(await page.evaluate(() => !document.querySelector('.modal .prefs-page input.inp').classList.contains('bad') && window.__ai.cfg.brain.host === ''), 'a LAN address is taken (nothing written before OK)');

  // Test: the server as typed is kept, its models listed, the job's model picked
  await page.click('.modal .prefs-page button.btn:has-text("Test") >> nth=0');
  await page.waitForFunction(() => /LM Studio 0.4.25 at 192.168.1.20:1234/.test(document.querySelectorAll('.modal .prefs-page .drow')[5].textContent), null, { timeout: 5000 });
  const t = await page.evaluate(() => ({
    line: document.querySelectorAll('.modal .prefs-page .drow')[5].textContent.replace(/\s+/g, ' ').trim(),
    options: [...document.querySelectorAll('.modal .prefs-page select.inp')[0].options].map((o) => o.textContent),
    calls: window.__ai.calls.filter((c) => c[0] === 'setJob' || c[0] === 'test').map((c) => c.slice(0, 2).join(':')),
    typed: window.__ai.calls.find((c) => c[0] === 'test')?.[2]?.host,
  }));
  check(/2 models loaded · asks qwen3.5-35b-a3b_moe/.test(t.line), `Test counts what is loaded (not the downloaded 27B, not the embedding one) and names the brain's (${t.line})`);
  check(t.options.includes('qwen3.5-35b-a3b_moe') && t.options[0] === 'The first that fits (automatic)', `the Model box offers the loaded models (${t.options.join(', ')})`);
  check(t.calls.join(',') === 'test:brain' && t.typed === '192.168.1.20', `Test asks with the server as typed and writes nothing (${t.calls}, ${t.typed})`);
  await shot(`flow51-${theme}-tested`);

  // Set Up Models: the progress on its line, the models named afterwards
  await page.click('.modal .prefs-page button.btn:has-text("Set Up Models…")');
  await page.waitForFunction(() => document.querySelector('.modal .prefs-page button.btn').textContent === 'Stop', null, { timeout: 3000 });
  await page.waitForFunction(() => /Ready: brain, worker/.test(document.querySelectorAll('.modal .prefs-page .drow')[1].textContent), null, { timeout: 10000 });
  const s = await page.evaluate(() => ({
    btn: document.querySelector('.modal .prefs-page button.btn').textContent,
    brainModel: document.querySelectorAll('.modal .prefs-page select.inp')[0].value, workerModel: document.querySelectorAll('.modal .prefs-page select.inp')[2].value,
    setup: window.__ai.calls.find((c) => c[0] === 'setup')?.[1], toast: [...document.querySelectorAll('.toast')].map((x) => x.textContent).join('|'),
  }));
  check(s.btn === 'Set Up Models…' && s.brainModel === 'brain' && s.workerModel === 'worker', `after Set Up the models are "brain" and "worker" (${s.brainModel}, ${s.workerModel}; button ${s.btn})`);
  check(s.setup && s.setup.cpuExperts === 0.4 && s.setup.servers?.brain?.host === '192.168.1.20', `Set Up takes the card's expert-layer share and the servers as typed along (${JSON.stringify(s.setup)})`);
  check(/The models are loaded: Ask AI and AI Fill can use them now/.test(s.toast), 'the toast says the models are ready');

  // Give up after: a whole number of seconds from 1 to 600, the others refused in the box with the reason as its tip
  const idleBox = async (v) => { await page.fill('.modal .prefs-page input.inp >> nth=2', v); await page.waitForTimeout(80); return page.evaluate(() => { const i = document.querySelectorAll('.modal .prefs-page input.inp')[2]; return [i.classList.contains('bad'), i.title, window.__ai.cfg.idleSec]; }); };
  for (const v of ['0', '601', '1.5', 'abc', '-3']) { const r = await idleBox(v); check(r[0] && /whole number of seconds, 1 to 600/.test(r[1]), `Give up after refuses ${v} (${r[1]})`); }
  for (const v of ['1', '600', '90']) { const r = await idleBox(v); check(!r[0], `Give up after takes ${v}`); }
  await shot(`flow51-${theme}-idle`);
  // OK writes the settings once, as edited
  await page.evaluate(() => [...document.querySelectorAll('.modal .prefs-page select.inp')][1].value = '0.2');
  await page.evaluate(() => { const sel = [...document.querySelectorAll('.modal .prefs-page select.inp')][1]; sel.dispatchEvent(new Event('change')); });
  await page.click('.modal .btn.primary');
  await page.waitForTimeout(300);
  const w = await page.evaluate(() => ({ writes: window.__ai.calls.filter((c) => c[0] === 'setConfig'), jobs: window.__ai.calls.filter((c) => c[0] === 'setJob').length }));
  check(w.writes.length === 1 && w.writes[0][1].brain.cpuExperts === 0.2 && w.writes[0][1].brain.host === '192.168.1.20' && w.writes[0][1].idleSec === 90 && w.jobs === 0, `OK writes the settings once with what was changed; nothing else wrote them (${JSON.stringify(w.writes[0]?.[1]?.brain)}, ${w.jobs} job writes)`);
  if (logs.length) console.log(logs.join('\n'));
  check(!logs.length, `no console errors (${theme})`);
  await close();
}
console.log('flow51 done');
