// 0.118.0 (B5) through the real chain: Electron AlmostCAD (throw-away profile) -> its loopback endpoint -> the page,
// driven by the MCP bridge Electron runs as Node, as Claude Desktop starts it. Made-up parts only.
//   - RECOVER UNSAVED WORK up at start: a change is refused with the window's name and what to ask the person
//   - JDCAD_TOOLS / JDCAD_SHORT_INSTRUCTIONS: the bridge lists the sets asked and refuses a tool left out
//   - scripts: an add-in that did not start says why; a script asking a question is refused at once, the bridge goes on
//   - Insert Mesh by AI reads an STL in mm whatever the person last picked; Convert Mesh and a second insert keep names
//     apart; a single-line text with align center / middle sits with its middle on `at`
//   - PRINT: the edge margin raised for a 6 mm brim (the G-code passes), limits, empty / misspelled macros refused,
//     plate 2 sliced and written, an existing file refused without overwrite
//   - CUT: a part named after its body, part_gap 0 and tries 0 refused, a gauge for plate refused in words, an out of
//     date nest gives no corners
//   - RENDER: scene_settings' list, a render refused at once with no graphics card for it, a GIF at 60 asked is made at
//     50 and plays as long as asked
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-b5.mjs        (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { Doc } = await import('../src/doc/document.js');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
// no --enable-unsafe-webgpu: RENDER's path tracer has no card here (what a PC without one sees)
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'b5-'));
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'b5o-'));
const infoFile = path.join(profile, 'automation.json');
const script = path.join(profile, 'mcp', 'jdcad-mcp.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 250) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

// ── the profile: a design a crash left, the person's last mesh unit (inches), two scripts ──
const left = new Doc();
left.data.name = 'Skid Frame';
fs.mkdirSync(path.join(profile, 'autosave'), { recursive: true });
fs.writeFileSync(path.join(profile, 'autosave', `${left.data.id}.ac3d`), left.serialize());
fs.writeFileSync(path.join(profile, 'autosave', `${left.data.id}.meta.json`), JSON.stringify({ name: 'Skid Frame', path: '', time: Date.now() - 60000, pid: 2 ** 22 - 3 }));
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ fileFormats: { meshUnits: 'in' }, scripts: { startup: { 'Bad Start': true } } }));
const scripts = path.join(profile, 'Scripts and AddIns');
const putScript = (name, manifest, code) => {
  fs.mkdirSync(path.join(scripts, name), { recursive: true });
  fs.writeFileSync(path.join(scripts, name, 'manifest.json'), JSON.stringify({ name, version: '1.0.0', description: 'test', author: 'test', main: `${name}.js`, ...manifest }));
  fs.writeFileSync(path.join(scripts, name, `${name}.js`), code);
};
putScript('Ask Me', { type: 'script' }, "async function run() { return await almost.ui.confirm('Go?', 'Make the part?'); }");
putScript('Bad Start', { type: 'addin', commands: [] }, "throw new Error('no table set up');");

const app = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, HOME: profile, JDCAD_DOCUMENTS_DIR: path.join(profile, 'Documents') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
app.stdout.on('data', (d) => { log += d; });
app.stderr.on('data', (d) => { log += d; });

async function bridge(env = {}) {
  const client = new Client({ name: 'electron-b5', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: ELECTRON, args: [script], stderr: 'pipe', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile, ...env } });
  await client.connect(transport);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 600000 });
    if (r.isError) return { ok: false, error: r.content?.[0]?.text };
    const text = r.content.find((c) => c.type === 'text')?.text;
    return { ok: true, result: text ? JSON.parse(text) : null };
  };
  return { client, call };
}

let browser = null;
const clients = [];
try {
  const info = await until(() => { try { const i = JSON.parse(fs.readFileSync(infoFile, 'utf8')); return i.port ? i : null; } catch { return null; } }, 60000);
  check(!!info, 'endpoint up');
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  const { client, call } = await bridge();
  clients.push(client);
  const r0 = await until(async () => { const x = await call('get_state'); return x.ok ? x : null; }, 90000);
  check(!!r0, 'get_state through the bridge');
  const ctx = browser.contexts()[0];
  const cad = await until(() => ctx.pages().find((p) => /^app:\/\/jdcad\/index\.html/.test(p.url())) || null, 30000);
  const ev = (fn, a) => cad.evaluate(fn, a);

  // ── 9: RECOVER UNSAVED WORK ──
  await cad.waitForSelector('.rec-modal .rec-row', { timeout: 30000 });
  let r = await call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', corner: 'origin', size: [2, 1] }] });
  check(!r.ok && /"RECOVER UNSAVED WORK" window open: it offers "Skid Frame".*the person's: ask them to pick Open Recovered, Open Last Saved or Discard for each design \(or Later/.test(r.error), `a change is refused naming the window and what to ask (${r.error})`);
  r = await call('get_state');
  check(r.ok && /RECOVER UNSAVED WORK.*ask them/.test(r.result.user_activity || ''), `get_state answers and says so (${r.result?.user_activity})`);
  await cad.click('.rec-modal .modal-foot button');
  await cad.waitForFunction(() => !document.querySelector('.rec-modal'), null, { timeout: 10000 });

  // ── 22: the tools offered ──
  {
    const b = await bridge({ JDCAD_TOOLS: 'model,print', JDCAD_SHORT_INSTRUCTIONS: '1' });
    clients.push(b.client);
    const names = (await b.client.listTools()).tools.map((t) => t.name);
    check(names.length === 18 && names.includes('print') && names.includes('create_sketch') && names.includes('get_state') && !names.includes('cam') && !names.includes('almostpdf'), `JDCAD_TOOLS=model,print: ${names.length} tools (core, model, print)`);
    check((b.client.getInstructions() || '').length < 1500, `short instructions (${(b.client.getInstructions() || '').length} characters)`);
    const x = await b.call('cam', { action: 'state' });
    check(!x.ok && /"cam" is not offered on this connection/.test(x.error), `a tool left out is refused (${x.error})`);
    const y = await b.call('get_state');
    check(y.ok, 'an offered tool runs');
    const all = await client.listTools();
    check(all.tools.length === 65 && (client.getInstructions() || '').length > 20000, `no JDCAD_TOOLS: every tool and the full instructions (${all.tools.length})`);
  }

  // ── 10, 13: scripts ──
  r = await call('scripts', { action: 'list' });
  const bad = r.result?.add_ins?.find((a) => a.name === 'Bad Start');
  check(bad && bad.running === false && /no table set up/.test(bad.did_not_start || ''), `an add-in that did not start says why (${JSON.stringify(bad)})`);
  let t0 = Date.now();
  r = await call('scripts', { action: 'run', name: 'Ask Me', confirmed_by_person: true });
  check(!r.ok && /almost\.ui\.confirm \(a question\) waits for the person/.test(r.error) && Date.now() - t0 < 15000, `a script asking a question is refused at once (${Date.now() - t0} ms: ${r.error})`);
  check(await ev(() => !document.querySelector('.modal-back:not(.nonmodal)')), 'no question was put up');
  t0 = Date.now();
  r = await call('get_state');
  check(r.ok && Date.now() - t0 < 10000, 'the next call answers');

  // ── 1, 2: meshes ──
  r = await call('add_feature', { command: 'box', inputs: { w: '2 in', l: '1 in', h: '1/2 in', op: 'new' }, name: 'Block' });
  const boxBody = r.result?.bodies_created?.[0];
  check(r.ok && !!boxBody, `a block (${r.ok ? boxBody : r.error})`);
  const stl = path.join(out, 'Lug.stl');
  r = await call('export', { format: 'stl', path: stl, bodies: [boxBody], units: 'mm' });
  check(r.ok && fs.existsSync(stl), 'exported in mm');
  r = await call('add_feature', { command: 'insert.mesh', inputs: { file: stl } });
  const m1 = r.result?.bodies_created?.[0];
  let b1 = await call('get_body', { body: m1 });
  const size = b1.result?.bbox?.size || [];
  check(b1.ok && Math.abs(Math.max(...size) - 2) < 0.01, `insert.mesh by AI reads it in mm, not the inches the person last picked (${size})`);
  check(await ev(() => window.jdcad.prefs.fileFormats?.meshUnits === 'in'), 'and the person\'s last unit stays theirs');
  r = await call('add_feature', { command: 'insert.mesh', inputs: { file: stl } });
  const m2 = r.result?.bodies_created?.[0];
  r = await call('add_feature', { command: 'mesh.convert', inputs: { bodies: [m1], keep: true } });
  const s1 = r.result?.bodies_created?.[0];
  r = await call('add_feature', { command: 'mesh.convert', inputs: { bodies: [m2] } });
  const s2 = r.result?.bodies_created?.[0];
  const st = (await call('get_state')).result;
  const names = st.bodies.map((b) => b.name);
  const nameOf = new Map();
  for (const id of [boxBody, m1, m2, s1, s2]) nameOf.set(id, (await call('get_body', { body: id })).result?.name);
  const nm = (id) => nameOf.get(id);
  check(new Set(names).size === names.length, `every body has a name of its own (${names.join(', ')})`);
  check(nm(m1) === 'Lug' && nm(s1) === 'Lug (3)' && nm(s2) === 'Lug (2)', `solids named after their mesh bodies (${nm(m1)}, ${nm(s1)}, ${nm(s2)})`);

  // ── 11: one line of text, centered on `at` ──
  r = await call('create_sketch', { plane: 'XY', geometry: [{ type: 'text', id: 't', text: 'P1', at: [5, 5], height: 0.5, align: 'center', valign: 'middle' }] });
  check(r.ok, `text sketch (${r.ok ? '' : r.error})`);
  const mid = await ev((name) => {
    const f = window.jdcad.doc.features.find((x) => x.name === name);
    const e = Object.values(f.sk.ents).find((x) => x.t === 'text');
    const P = (id) => f.sk.ents[id];
    return [(P(e.p0).x + P(e.p2).x) / 2, (P(e.p0).y + P(e.p2).y) / 2];
  }, r.result?.sketch);
  check(Math.abs(mid[0] - 5) < 1e-6 && Math.abs(mid[1] - 5) < 1e-6, `its middle on at (${mid})`);
  await call('undo');

  // ── 3-6, 8, 47: PRINT ──
  const decks = [];
  for (const n of ['Deck A', 'Deck B']) decks.push((await call('add_feature', { command: 'box', inputs: { w: '6 in', l: '6 in', h: '1/4 in', op: 'new' }, name: n })).result?.bodies_created?.[0]);
  r = await call('print', { action: 'settings', settings: { adhesion: 'brim', brimWidth: 6, edge: 5 } });
  check(r.ok, `brim 6 mm, edge 5 mm (${r.ok ? '' : r.error})`);
  r = await call('print', { action: 'add_parts', bodies: [boxBody] });
  check(r.ok, `a part on the plate (${r.ok ? '' : r.error})`);
  r = await call('print', { action: 'arrange' });
  check(r.ok && r.result.edge_used_mm > 6 && /Edge Margin raised to .* in \(.* mm\): the brim reaches/.test(r.result.note || ''), `arrange raises the margin for the brim (${JSON.stringify(r.result)})`);
  r = await call('print', { action: 'slice' });
  check(r.ok && r.result.gcode_check.ok && r.result.gcode_check.moves_outside_bed === 0, `the G-code passes: nothing off the bed (${r.ok ? JSON.stringify(r.result.gcode_check.problems) : r.error})`);
  r = await call('print', { action: 'supports', density: 500 });
  check(!r.ok && /Support Density: 5 to 100 percent \(not 500\)/.test(r.error), `density 500 refused (${r.error})`);
  r = await call('print', { action: 'set_printer', profile: { name: 'Shop Printer', end: '' } });
  check(!r.ok && /End G-code is empty/.test(r.error), `an empty end macro refused (${r.error})`);
  r = await call('print', { action: 'set_printer', profile: { name: 'Shop Printer', start: 'PRINT_START EXTRUDER={nozle_temp}' } });
  check(!r.ok && /\{nozle_temp\} is not a word/.test(r.error), `a misspelled word refused (${r.error})`);
  const blockName = nm(boxBody);
  r = await call('print', { action: 'split', part: blockName, pins: 20 });
  check(!r.ok && /pins: a whole number from 0 to 12 \(not 20\)/.test(r.error), `20 pins refused (${r.error})`);
  r = await call('print', { action: 'plates' });
  check(r.ok && r.result.plates.length === 1, 'one plate');
  r = await call('print', { action: 'slice', plate: 2 });
  check(!r.ok && /plate: 1 \(the design has one plate\)/.test(r.error), `plate 2 of 1 refused (${r.error})`);
  const gc = path.join(out, 'Block.gcode');
  r = await call('print', { action: 'export_gcode', path: gc });
  check(r.ok && fs.existsSync(gc), `export_gcode (${r.ok ? '' : r.error})`);
  r = await call('print', { action: 'export_gcode', path: gc });
  check(!r.ok && /exists: pass overwrite: true to write over it/.test(r.error), `an existing file is refused (${r.error})`);
  r = await call('print', { action: 'export_gcode', path: gc, overwrite: true });
  check(r.ok, 'with overwrite: written');
  const p3 = path.join(out, 'Block.3mf');
  fs.writeFileSync(p3, 'old');
  r = await call('print', { action: 'export_3mf', path: p3 });
  check(!r.ok && /exists/.test(r.error) && fs.readFileSync(p3, 'utf8') === 'old', 'export_3mf: an existing file refused and left alone');
  // two 6 in decks and the block: two plates; plate 2 sliced and written
  r = await call('print', { action: 'add_parts', bodies: decks });
  r = await call('print', { action: 'arrange' });
  r = await call('print', { action: 'plates' });
  check(r.ok && r.result.plates.length === 2, `two plates (${JSON.stringify(r.result?.plates)})`);
  r = await call('print', { action: 'export_gcode', plate: 2, path: path.join(out, 'Plate 2.gcode') });
  check(r.ok && fs.existsSync(path.join(out, 'Plate 2.gcode')), `plate 2 sliced and written (${r.ok ? '' : r.error})`);
  r = await call('print', { action: 'plates' });
  check(r.ok && r.result.current_plate === 2 && r.result.plates[1].shown, 'plate 2 shown');
  await call('print', { action: 'close' });

  // ── 39, 41-46: CUT ──
  r = await call('cut', { action: 'add_parts', parts: [{ from: boxBody, quantity: 2 }] });
  check(r.ok && r.result.added[0]?.name === blockName && !/^Part/.test(blockName), `a part named after its body (${JSON.stringify(r.result?.added || r.error)})`);
  r = await call('cut', { action: 'nest', part_gap: 0 });
  check(!r.ok && /part_gap: 0\.0625 to 4 inches \(not 0\)/.test(r.error), `part_gap 0 refused (${r.error})`);
  r = await call('cut', { action: 'nest', tries: 0 });
  check(!r.ok && /tries: a whole number from 1 to 100 \(not 0\)/.test(r.error), `tries 0 refused (${r.error})`);
  r = await call('cut', { action: 'add_parts', parts: [{ from: boxBody, material: 'Carbon steel plate', thickness: '16 ga' }] });
  check(!r.ok && /is not given in gauges here: give its thickness in inches/.test(r.error) && !/\(\)/.test(r.error), `a gauge for plate refused in words (${r.error})`);
  r = await call('cut', { action: 'nest', time_limit_s: 1 });
  check(r.ok && r.result.nests.length >= 1, `nested (${r.ok ? '' : r.error})`);
  {
    const sh = r.result?.nests?.[0]?.sheets?.[0];
    const a = sh?.parts?.[0];
    if (sh?.parts?.length > 1) {
      const m = await call('cut', { action: 'move_part', sheet: 1, index: 1, x: a.x, y: a.y });
      check(!m.ok && m.error.includes(`It cannot stand there: on ${blockName}`), `the refusal keeps the part's name as it is (${m.error})`);
    } else check(false, `two parts on the sheet to move (${JSON.stringify(sh)})`);
  }
  await call('edit_feature', { feature: 'Block', inputs: { w: '3 in' } });
  r = await call('cut', { action: 'state' });
  const n0 = r.result?.nests?.[0];
  check(r.ok && n0?.out_of_date && n0.positions && n0.sheets.every((s) => s.parts.every((p) => p.x === undefined)), `an out-of-date nest gives no corners (${JSON.stringify(n0?.sheets?.[0]?.parts?.[0])})`);
  await call('cut', { action: 'close' });

  // ── 35-37: RENDER ──
  r = await call('scene_settings', { action: 'set' });
  check(!r.ok && /dof, focus_distance or f_stop/.test(r.error), `nothing to change lists every setting (${r.error})`);
  t0 = Date.now();
  r = await call('render_to_file', { action: 'start', size: '720p', samples: 4 });
  check(!r.ok && Date.now() - t0 < 30000 && /Render/.test(r.error), `no card for it: refused now, not queued (${r.error})`);
  r = await call('render_to_file', { action: 'list' });
  check(r.ok && r.result.queue.length === 0, 'nothing left in the queue');
  const gif = path.join(out, 'Turn.gif');
  r = await call('publish_video', { source: 'turntable', seconds: 0.5, size: '720p', fps: 60, format: 'gif', path: gif });
  check(r.ok && r.result.fps === 50 && r.result.seconds === 0.5 && /at most 50 frames a second/.test(r.result.note || ''), `a GIF at 60 is made at 50 and says so (${JSON.stringify(r.ok ? r.result : r.error)})`);
  if (fs.existsSync(gif)) {
    const b = fs.readFileSync(gif);
    let total = 0;
    for (let i = 0; i + 5 < b.length; i++) if (b[i] === 0x21 && b[i + 1] === 0xf9 && b[i + 2] === 4) total += b[i + 4] | (b[i + 5] << 8);
    check(total === 50, `the GIF's frames play 0.50 s (${total / 100} s)`);
  }

  const errs = log.split('\n').filter((l) => /pageerror|Uncaught/.test(l));
  check(errs.length === 0, `no page errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
  console.log(log.slice(-3000));
} finally {
  for (const c of clients) await c.close().catch(() => {});
  await browser?.close().catch(() => {});
  app.kill('SIGKILL');
  await sleep(500);
  fs.rmSync(profile, { recursive: true, force: true });
  fs.rmSync(out, { recursive: true, force: true });
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
