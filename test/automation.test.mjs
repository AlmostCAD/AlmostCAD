// AI control (MCP bridge) tests: declarative sketches (sketchgen), the loopback endpoint and Claude Desktop config
// helpers (electron/automation.cjs), and the bundled bridge (dist/mcp/jdcad-mcp.cjs) spoken to over real MCP stdio.
import test from 'node:test';
import { PDF_DIR } from './helpers/siblings.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { newSketchData } from '../src/sketch/model.js';
import { initSolver, solveSketch } from '../src/sketch/solver.js';
import { findRegions } from '../src/sketch/profiles.js';
import { profileCurves } from '../src/sketch/model.js';
import { applySketchSpec, SketchSpecError } from '../src/automation/sketchgen.js';
import { outerRegions } from '../src/automation/refs.js';
import { TOOLS, TOOL_NAMES, SERVER_INSTRUCTIONS } from '../src/automation/tools.js';
import { TAKEOFF_TOOLS, TAKEOFF_ACTIONS } from '../src/automation/takeoff-tools.js';
import { PDF_TOOLS, PDF_ACTIONS } from '../src/automation/pdf-tools.js';
import { VECTOR_TOOLS, VECTOR_ACTIONS } from '../src/automation/vector-tools.js';
import { ACTIONS as PAGE_ACTIONS } from '../src/jdtakeoff/ui/automation.js';
import { appExe } from '../src/automation/appexe.js';

const require = createRequire(import.meta.url);
const auto = require('../electron/automation.cjs');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BRIDGE = path.join(ROOT, 'dist', 'mcp', 'jdcad-mcp.cjs');

await initSolver(fileURLToPath(new URL('../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm', import.meta.url)));

/** Runs fn with stdout muted (planegcs prints diagnostics). */
function quiet(fn) {
  const w = process.stdout.write;
  process.stdout.write = () => true;
  try { return fn(); } finally { process.stdout.write = w; }
}

// ───────────────────────────── sketchgen ─────────────────────────────

/** A sketch built from a spec with plain-number expressions; params recorded in `params`. */
function build(spec, sk = newSketchData(), names = {}) {
  const params = new Map();
  let n = 0;
  const env = {
    names,
    len: (e) => { const v = parseFloat(e); if (!Number.isFinite(v)) throw new Error(`bad ${e}`); return v; },
    ang: (e) => parseFloat(e),
    newParam: (expr, kind) => { const name = `d${++n}`; params.set(name, { expr, kind, value: parseFloat(expr) }); return name; },
  };
  const r = applySketchSpec(sk, spec, env);
  const dimValue = (d) => params.get(d.param)?.value;
  return { sk, r, params, dimValue };
}

const pt = (sk, id) => [sk.ents[id].x, sk.ents[id].y];
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test('sketchgen: corner rectangle at the origin gets H/V constraints, two driving dims and named sides', () => {
  const { sk, r, params } = build({ geometry: [{ type: 'rectangle', id: 'plate', corner: 'origin', size: [12, 6] }] });
  assert.equal(r.names['plate.p1'], '_o', 'the start corner is the shared origin point');
  assert.deepEqual(['plate.bottom', 'plate.right', 'plate.top', 'plate.left'].map((k) => sk.ents[r.names[k]].t), ['line', 'line', 'line', 'line']);
  assert.equal(sk.cons.filter((c) => c.t === 'horizontal').length, 2);
  assert.equal(sk.cons.filter((c) => c.t === 'vertical').length, 2);
  assert.equal(r.dims.length, 2);
  assert.deepEqual([...params.values()].map((p) => p.expr), ['12 in', '6 in']);
  assert.deepEqual(pt(sk, r.names['plate.p3']), [12, 6]);
});

test('sketchgen: the solver drives a rectangle to its dimensions; one region of the right area', () => {
  const { sk, r, params, dimValue } = build({ geometry: [{ type: 'rectangle', id: 'r', corner: 'origin', size: [10, 4] }] });
  params.get(sk.dims[0].param).value = 14; // change the width parameter: geometry must follow
  const s = quiet(() => solveSketch(sk, dimValue));
  assert.ok(s.ok);
  near(pt(sk, r.names['r.p2'])[0], 14);
  near(pt(sk, r.names['r.p3'])[1], 4);
  const regions = findRegions(profileCurves(sk));
  assert.equal(regions.length, 1);
  near(regions[0].area, 56, 1e-6);
});

test('sketchgen: center rectangle, circle hole and slot; outer region keeps holes open', () => {
  const { sk, r, dimValue } = build({
    geometry: [
      { type: 'rectangle', id: 'p', center: [0, 0], size: [8, 4] },
      { type: 'circle', id: 'h', center: [-2, 0], diameter: 1 },
      { type: 'slot', id: 's', from: [1, 0], to: [3, 0], width: 0.5 },
    ],
  });
  assert.equal(sk.cons.filter((c) => c.t === 'midpoint').length, 2, 'center rectangle: center at both diagonal midpoints');
  assert.equal(sk.cons.filter((c) => c.t === 'tangent').length, 4, 'slot: arcs tangent to both sides');
  assert.equal(sk.dims.find((d) => d.a === r.names.h).t, 'diameter');
  quiet(() => solveSketch(sk, dimValue));
  const regions = findRegions(profileCurves(sk));
  assert.equal(regions.length, 3, 'plate face + circle + slot');
  const outer = outerRegions(regions);
  assert.equal(outer.length, 1);
  const slotArea = 2 * 0.5 + Math.PI * 0.25 * 0.25;
  near(outer[0].area, 32 - Math.PI * 0.25 - slotArea, 1e-4);
});

test('sketchgen: lines share points by name; constraints and smart dimensions by type', () => {
  const { sk, r } = build({
    geometry: [
      { type: 'line', id: 'a', from: [0, 0], to: [4, 0] },
      { type: 'line', id: 'b', from: 'a.end', to: [4, 3] },
      { type: 'line', id: 'c', from: 'b.end', to: 'a.start' },
      { type: 'arc', id: 'arc', center: [10, 0], radius: 2, start_angle: 0, end_angle: 90 },
      { type: 'polygon', id: 'hex', center: [20, 0], sides: 6, across_flats: 2 },
    ],
    constraints: [{ type: 'perpendicular', a: 'a', b: 'b' }],
    dimensions: [
      { a: 'a', value: 4 },
      { a: 'a', b: 'c', value: 36.87 },
      { a: 'a.start', b: 'b.end', type: 'vertical', value: '3 in' },
      { a: 'hex.center', b: 'a', value: 0 },
    ],
  });
  assert.equal(sk.ents[r.names.b].p1, sk.ents[r.names.a].p2, 'shared point');
  assert.equal(sk.ents[r.names.c].p2, sk.ents[r.names.a].p1, 'closed triangle');
  const types = sk.dims.map((d) => d.t);
  assert.ok(types.includes('angle'));
  assert.ok(types.includes('vdistance'));
  assert.ok(types.includes('pldistance'));
  assert.equal(sk.ents[r.names.arc].t, 'arc');
  assert.equal(sk.cons.filter((c) => c.t === 'equal').length >= 5, true, 'polygon sides equal');
  const hexR = 1 / Math.cos(Math.PI / 6);
  near(Math.hypot(...pt(sk, r.names['hex.p0']).map((v, i) => v - [20, 0][i])), hexR, 1e-9);
});

test('sketchgen: bad references and shapes fail with the item named', () => {
  assert.throws(() => build({ geometry: [{ type: 'line', from: 'nope', to: [1, 1] }] }), (e) => e instanceof SketchSpecError && /geometry\[0\].*unknown reference "nope"/.test(e.message));
  assert.throws(() => build({ geometry: [{ type: 'rectangle', corner: [0, 0], size: [0, 2] }] }), /no area/);
  assert.throws(() => build({ geometry: [{ type: 'circle', center: [0, 0] }] }), /radius/);
  assert.throws(() => build({ geometry: [{ type: 'blob' }] }), /unknown geometry type/);
  assert.throws(() => build({ geometry: [{ type: 'line', id: 'l', from: [0, 0], to: [1, 0] }], constraints: [{ type: 'midpoint', a: 'l', b: 'l' }] }), /constraints\[0\]/);
});

test('sketchgen: deleting by name removes dependent constraints and reports dimension params', () => {
  const first = build({ geometry: [{ type: 'rectangle', id: 'r', corner: [0, 0], size: [4, 2] }, { type: 'circle', id: 'c', center: [2, 1], radius: 0.25 }] });
  const { sk, r } = build({ delete: ['c'] }, first.sk, first.r.names);
  assert.equal(sk.ents[first.r.names.c], undefined);
  assert.equal(r.names.c, undefined, 'the name goes with the entity');
  assert.equal(r.removedParams.length, 1, 'the radius dimension parameter is reported for deletion');
  assert.ok(r.names['r.left'], 'other names stay');
});

// ───────────────────────────── tool list ─────────────────────────────

test('tools: 61 uniquely named tools with object input schemas and instructions', () => {
  assert.equal(TOOLS.length, 62); // (0.113.0) + scripts (c115a), drawing_symbols (c115d), scene_light, render_to_file, storyboard, publish_video (c115r); (0.116.0) + cut (c116n), surface_analysis (c118f), form (c119t); (0.117.0) + print (c120m), cam (c121c); (0.118.0) + drawing_layout (c118v)
  assert.ok(TOOL_NAMES.includes('drawing_sheet') && TOOL_NAMES.includes('drawing_annotate') && TOOL_NAMES.includes('drawing_dimensions') && TOOL_NAMES.includes('scene_settings') && TOOL_NAMES.includes('capture_image') && TOOL_NAMES.includes('in_canvas_render'));
  assert.ok(TOOL_NAMES.includes('find_part') && TOOL_NAMES.includes('bill_of_materials') && TOOL_NAMES.includes('explode') && TOOL_NAMES.includes('component') && TOOL_NAMES.includes('shop') && TOOL_NAMES.includes('takeoff') && TOOL_NAMES.includes('display_settings') && TOOL_NAMES.includes('appearance') && TOOL_NAMES.includes('simulation'));
  assert.equal(new Set(TOOL_NAMES).size, TOOL_NAMES.length);
  for (const t of TOOLS) {
    assert.match(t.name, /^[a-z_]+$/);
    assert.equal(t.inputSchema.type, 'object');
    assert.ok(t.description.length > 20, t.name);
  }
  assert.match(SERVER_INSTRUCTIONS, /Z-up/);
  assert.match(SERVER_INSTRUCTIONS, /part\.insert/);
  assert.match(SERVER_INSTRUCTIONS, /explode pulls the design apart/);
  assert.match(SERVER_INSTRUCTIONS, /display_settings switches the view's look/);
  assert.match(SERVER_INSTRUCTIONS, /appearance sets finishes \(Appearance/);
  assert.match(SERVER_INSTRUCTIONS, /Components: a design can be split/);
  assert.match(SERVER_INSTRUCTIONS, /"component": "Bracket"/);
  assert.match(SERVER_INSTRUCTIONS, /Shop floor: the shop tool/);
  assert.match(SERVER_INSTRUCTIONS, /Takeoff: the takeoff tool/);
  assert.match(SERVER_INSTRUCTIONS, /Shop drawings: the drawing_sheet tool/);
  assert.match(SERVER_INSTRUCTIONS, /Pictures \(RENDER\): scene_settings/);
  assert.match(SERVER_INSTRUCTIONS, /Frame studies \(SIMULATION, for frames\): the simulation tool/);
  // (0.102.0) the six hem types and Corner Closure
  assert.match(SERVER_INSTRUCTIONS, /sm\.hem folds sheet edges back; hemType "flat", "open", "rolled", "teardrop", "rope" or "double"/);
  assert.match(SERVER_INSTRUCTIONS, /sm\.corner closes the corner where two flanges meet/);
  // the fillet's Radius Type and a failure naming its edges
  assert.match(SERVER_INSTRUCTIONS, /Fillets: add_feature fillet takes edges and r \(Radius\) — its Radius Type is type: "constant"/);
  // (0.113.0) the new edge types, threads and face edits
  assert.match(SERVER_INSTRUCTIONS, /Edges, threads and face edits \(0\.113\.0\): fillet also takes type "asymmetric"/);
  for (const w of ['filletType "rule"', 'type "angle"', 'thread: faces', 'tap "simple", "tapped"', 'placement "face"', 'splitbody:', 'splitface:', 'scale: entities', 'draft: plane', 'offsetface:', 'replaceface:']) assert.ok(SERVER_INSTRUCTIONS.includes(w), w);
  assert.match(SERVER_INSTRUCTIONS, /"variable" \(rStart and rEnd/);
  assert.match(SERVER_INSTRUCTIONS, /names them \(edges that broke it/);
  assert.match(SERVER_INSTRUCTIONS, /give fr\.insert rot "90 deg" to stand it up/);
});

test('0.87.0 almosttakeoff: one more tool beside AlmostCAD\'s 50, not a method of AlmostCAD; the actions agree everywhere', async () => {
  assert.equal(TAKEOFF_TOOLS.length, 1);
  assert.equal(TOOLS.length + TAKEOFF_TOOLS.length + PDF_TOOLS.length + VECTOR_TOOLS.length, 65); // (0.113.0) + scripts (c115a), drawing_symbols (c115d), four render / animation tools (c115r); (0.116.0) + cut (c116n), surface_analysis (c118f), form (c119t); (0.117.0) + print (c120m), cam (c121c); (0.118.0) + drawing_layout (c118v); (0.125.0) + almostvector
  assert.ok(!TOOL_NAMES.includes('almosttakeoff'), 'AlmostCAD\'s own Automation does not take it');
  const t = TAKEOFF_TOOLS[0];
  assert.equal(t.name, 'almosttakeoff');
  assert.equal(t.inputSchema.type, 'object');
  for (const [k, v] of Object.entries(t.inputSchema.properties)) assert.ok(v.description && v.description.length > 10, `${k} is described`);
  assert.deepEqual(t.inputSchema.properties.action.enum, TAKEOFF_ACTIONS);
  assert.deepEqual(PAGE_ACTIONS, TAKEOFF_ACTIONS, 'the page answers every action the tool lists');
  const main = createRequire(import.meta.url)('../electron/takeoffcall.cjs');
  assert.deepEqual(main.ACTIONS, TAKEOFF_ACTIONS, 'the main process routes every action the tool lists');
  // a set is read whole: the tool says so, and has no page subset
  assert.match(t.description, /read whole/);
  assert.ok(!('pages' in t.inputSchema.properties));
  assert.match(TOOLS.find((x) => x.name === 'takeoff').description, /almosttakeoff tool/);
  assert.match(SERVER_INSTRUCTIONS, /Reading drawing sets: the almosttakeoff tool/);
});

/** AlmostPDF's repo beside this one (test/helpers/siblings.mjs), or null. */
function jdpdfDir() {
  return fs.existsSync(path.join(PDF_DIR, 'src/ui/automation.js')) ? PDF_DIR : null;
}

test('0.89.0 almostpdf: one more tool (52 in all since 0.105.0), not a method of AlmostCAD; the enum is the main process\'s ACTIONS; the bridge lists it', () => {
  assert.equal(PDF_TOOLS.length, 1);
  assert.equal(TOOLS.length + TAKEOFF_TOOLS.length + PDF_TOOLS.length + VECTOR_TOOLS.length, 65); // (0.113.0) + scripts (c115a), drawing_symbols (c115d), four render / animation tools (c115r); (0.116.0) + cut (c116n), surface_analysis (c118f), form (c119t); (0.117.0) + print (c120m), cam (c121c); (0.118.0) + drawing_layout (c118v); (0.125.0) + almostvector
  assert.ok(!TOOL_NAMES.includes('almostpdf'), 'AlmostCAD\'s own Automation does not take it');
  const t = PDF_TOOLS[0];
  assert.equal(t.name, 'almostpdf');
  assert.equal(t.inputSchema.type, 'object');
  assert.ok(t.description.length > 200);
  for (const [k, v] of Object.entries(t.inputSchema.properties)) assert.ok(v.description && v.description.length > 10, `${k} is described`);
  assert.deepEqual(t.inputSchema.properties.action.enum, PDF_ACTIONS);
  const main = createRequire(import.meta.url)('../electron/pdfcall.cjs');
  assert.deepEqual(main.ACTIONS, PDF_ACTIONS, 'the main process routes every action the tool lists');
  assert.deepEqual(t.inputSchema.properties.action.enum, main.ACTIONS);
  assert.equal(new Set(PDF_ACTIONS).size, PDF_ACTIONS.length);
  for (const a of main.FRONT) assert.ok(PDF_ACTIONS.includes(a), a);
  // (0.106.1) open opens the PDF it names: no question, no CUI mark, no look for CUI markings
  assert.match(t.description, /"open" \(path: the absolute path of a PDF on this PC\) opens that PDF in AlmostPDF's tab and reads it; nothing is asked of the person first/);
  assert.doesNotMatch(t.description, /CUI|Let AI read|2 minutes|checking/);
  assert.ok(!('wait' in t.inputSchema.properties), 'state has no wait: it only held a call while a file was looked at for CUI markings');
  assert.match(t.description, /confirmed_by_person/);
  // a place is _paper, and the schema has the geometry fields the page reads
  for (const k of ['pts_paper', 'rect_paper', 'at_paper', 'box_paper', 'confirmed_by_person', 'overwrite']) assert.ok(k in t.inputSchema.properties, k);
  const bridge = fs.readFileSync(new URL('../src/automation/bridge.js', import.meta.url), 'utf8');
  assert.match(bridge, /import \{ PDF_TOOLS \} from '\.\/pdf-tools\.js'/);
  assert.match(bridge, /ALL_TOOLS = \[\.\.\.TOOLS, \.\.\.TAKEOFF_TOOLS, \.\.\.PDF_TOOLS, \.\.\.VECTOR_TOOLS\]/);
});

test('0.125.0 almostvector: one more tool, not a method of AlmostCAD; the enum is the main process\'s ACTIONS and the page\'s; the bridge lists it', async () => {
  assert.equal(VECTOR_TOOLS.length, 1);
  assert.ok(!TOOL_NAMES.includes('almostvector'), 'AlmostCAD\'s own Automation does not take it');
  const t = VECTOR_TOOLS[0];
  assert.equal(t.name, 'almostvector');
  assert.equal(t.inputSchema.type, 'object');
  for (const [k, v] of Object.entries(t.inputSchema.properties)) assert.ok(v.description && v.description.length > 10, `${k} is described`);
  const main = createRequire(import.meta.url)('../electron/vectorcall.cjs');
  assert.deepEqual(t.inputSchema.properties.action.enum, VECTOR_ACTIONS);
  assert.deepEqual(main.ACTIONS, VECTOR_ACTIONS, 'the main process routes every action the tool lists');
  const { ACTIONS: PAGE } = await import('../src/almostvector-rs/ai.js');
  assert.deepEqual(PAGE, VECTOR_ACTIONS, 'the page answers every action the tool lists');
  for (const a of main.FRONT) assert.ok(VECTOR_ACTIONS.includes(a), a);
  assert.match(t.description, /confirmed_by_person/);
  assert.match(t.description, /new AlmostVector only/);
  for (const k of ['pts_in', 'rect_in', 'center_in', 'radius_in', 'box_in', 'at_in', 'segments', 'confirmed_by_person', 'overwrite']) assert.ok(k in t.inputSchema.properties, k);
});

test('0.89.0 almostpdf: the page\'s actions and kinds are the tool\'s', (t) => {
  const dir = jdpdfDir();
  if (!dir) { t.skip('AlmostPDF\'s repo is not beside this one (set JDPDF_DIR)'); return; }
  const page = fs.readFileSync(path.join(dir, 'src/ui/automation.js'), 'utf8');
  // the page's actions are the tool's
  const acts = /export const ACTIONS = (\[[^\]]*\]);/.exec(page);
  assert.ok(acts, 'the page lists its actions');
  assert.deepEqual(new Function(`return ${acts[1]};`)(), PDF_ACTIONS);
  // every kind of markup the tool offers is one the page adds (a kind offered and refused is a lie to the AI)
  const kinds = /export const ADD_TYPES = \{([\s\S]*?)\n\};/.exec(page);
  assert.ok(kinds, 'the page lists the markups it adds');
  const pageKinds = [...kinds[1].matchAll(/(\w+): \[/g)].map((x) => x[1]);
  assert.deepEqual([...PDF_TOOLS[0].inputSchema.properties.type.enum].sort(), [...pageKinds].sort());
  // (0.126.0) every list read offers is one the page reads (stamps and symbols were read but not in the enum)
  const lists = /const LISTS = (\[[^\]]*\]);/.exec(page);
  assert.ok(lists, 'the page lists what read reads');
  assert.deepEqual([...PDF_TOOLS[0].inputSchema.properties.lists.items.enum].sort(), [...new Function(`return ${lists[1]};`)()].sort());
});

test('0.126.0 almostpdf: the new AlmostPDF answers every action, list, markup kind and status the tool offers, and refuses none of them', async () => {
  const ai = await import('../src/almostpdf-rs/ai.js');
  const props = PDF_TOOLS[0].inputSchema.properties;
  assert.deepEqual(ai.ACTIONS, PDF_ACTIONS, 'the page answers every action the tool lists');
  assert.deepEqual([...props.type.enum].sort(), [...ai.ADD_KINDS].sort(), 'markup add makes every kind the tool offers');
  assert.deepEqual([...props.lists.items.enum].sort(), [...ai.LISTS].sort(), 'read reads every list the tool offers');
  assert.deepEqual(props.status.enum, ai.STATUSES, 'every review status the tool offers');
  assert.deepEqual(Object.keys(ai.STATUS_TO).sort(), [...props.status.enum].sort(), 'each status has the program\'s own');
  // a kind, status or list offered and then refused is a lie to the AI: the new one refuses none now
  assert.deepEqual(Object.keys(ai.NOT_YET), []);
  for (const k of [...props.type.enum, ...props.status.enum, ...props.lists.items.enum]) assert.ok(!Object.hasOwn(ai.NOT_YET, k), `${k} is not refused`);
});

// ───────────────────────────── endpoint ─────────────────────────────

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-ai-')); }

function req(port, { method = 'GET', url = '/health', token, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const h = { ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    if (data) { h['Content-Type'] = h['Content-Type'] || 'application/json'; h['Content-Length'] = data.length; }
    const r = http.request({ host: '127.0.0.1', port, method, path: url, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { let json = null; try { json = JSON.parse(Buffer.concat(chunks).toString()); } catch { json = null; } resolve({ status: res.statusCode, json }); });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

test('endpoint: token, origin and host checks; /call forwards; 503 while not ready; info file lifecycle', async () => {
  const dir = tmpdir();
  const file = path.join(dir, 'automation.json');
  let ready = false;
  const calls = [];
  const srv = auto.createAutomationServer({ file, version: '9.9.9', isReady: () => ready, call: async (m, p) => { calls.push([m, p]); return m === 'boom' ? { ok: false, error: 'kaboom' } : { ok: true, result: { echo: p } }; } });
  const st = await srv.start();
  const info = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(info.enabled, true);
  assert.equal(info.port, st.port);
  assert.equal(info.pid, process.pid);
  assert.match(info.token, /^[0-9a-f]{64}$/);
  const { port, token } = info;
  assert.equal((await req(port)).status, 401, 'no token');
  assert.equal((await req(port, { token: 'x'.repeat(64) })).status, 401, 'wrong token');
  assert.equal((await req(port, { token, headers: { Origin: 'https://evil.example' } })).status, 403, 'browser origin');
  assert.equal((await req(port, { token, headers: { Host: 'evil.example' } })).status, 403, 'rebinding host');
  const h = await req(port, { token });
  assert.deepEqual([h.status, h.json.app, h.json.version, h.json.ready], [200, 'JDCAD', '9.9.9', false]);
  assert.equal((await req(port, { method: 'POST', url: '/call', token, body: { method: 'get_state', params: {} } })).status, 503, 'not ready yet');
  ready = true;
  const ok = await req(port, { method: 'POST', url: '/call', token, body: { method: 'get_state', params: { a: 1 } } });
  assert.deepEqual(ok.json, { ok: true, result: { echo: { a: 1 } } });
  const bad = await req(port, { method: 'POST', url: '/call', token, body: { method: 'boom' } });
  assert.deepEqual([bad.status, bad.json.ok, bad.json.error], [200, false, 'kaboom']);
  assert.equal((await req(port, { method: 'POST', url: '/call', token, body: 'not json' })).status, 400);
  assert.equal((await req(port, { method: 'POST', url: '/call', token, body: { params: {} } })).status, 400, 'method missing');
  assert.equal((await req(port, { method: 'POST', url: '/call', token, headers: { 'Content-Type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await req(port, { method: 'POST', url: '/call', token, body: { method: 'x', params: { pad: 'x'.repeat(auto.MAX_BODY) } } }).catch(() => ({ status: 413 }))).status, 413);
  assert.equal(srv.status().calls, 2);
  assert.equal(srv.status().errors, 1);
  await srv.stop();
  const off = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(off.enabled, false);
  assert.equal(off.token, undefined, 'no token while off');
  await assert.rejects(req(port, { token }), 'the port is closed');
  await srv.start();
  const again = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.notEqual(again.token, token, 'a fresh token on every start');
  srv.remove();
  assert.equal(fs.existsSync(file), false, 'removed on quit');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ───────────────────────────── Claude Desktop config ─────────────────────────────

test('claude config: created when missing, merged with a backup, refused when broken, idempotent', async () => {
  const dir = tmpdir();
  const file = path.join(dir, 'Claude', 'claude_desktop_config.json');
  const entry = auto.bridgeEntry({ exe: 'C:\\JDCAD\\JDCAD.exe', script: 'C:\\AppData\\JDCAD\\mcp\\jdcad-mcp.cjs', infoFile: 'C:\\AppData\\JDCAD\\automation.json' });
  assert.deepEqual(entry.env, { ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: 'C:\\AppData\\JDCAD\\automation.json' });
  const r1 = await auto.addToClaudeConfig(file, entry);
  assert.deepEqual([r1.changed, r1.backup], [true, null]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { mcpServers: { jdcad: entry } });
  assert.equal(auto.hasEntry(file, entry), true);
  // another server and other settings survive; the old file is backed up
  fs.writeFileSync(file, `\uFEFF${JSON.stringify({ globalShortcut: 'Ctrl+Space', mcpServers: { other: { command: 'other-mcp' } } })}`);
  const r2 = await auto.addToClaudeConfig(file, entry, { now: new Date('2026-10-03T12:00:00Z') });
  assert.equal(r2.changed, true);
  assert.ok(r2.backup.endsWith('.jdcad-backup-2026-10-03T12-00-00-000Z'));
  const merged = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(merged.mcpServers).sort(), ['jdcad', 'other']);
  assert.equal(merged.globalShortcut, 'Ctrl+Space');
  assert.ok(fs.readFileSync(r2.backup, 'utf8').includes('other-mcp'));
  const r3 = await auto.addToClaudeConfig(file, entry);
  assert.equal(r3.changed, false, 'nothing to do the second time');
  fs.writeFileSync(file, '{ "mcpServers": { oops');
  await assert.rejects(auto.addToClaudeConfig(file, entry), /not valid JSON/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ "mcpServers": { oops', 'a broken file is left alone');
  // candidate locations: installer build + Microsoft Store packages
  const c = auto.claudeConfigCandidates({ appData: 'C:\\Users\\j\\AppData\\Roaming', localAppData: 'C:\\Users\\j\\AppData\\Local', platform: 'win32', readdir: () => ['Claude_pzs8sxrjxfjjc', 'Microsoft.Paint_1'] });
  assert.equal(c.length, 2);
  assert.ok(c[1].includes('Claude_pzs8sxrjxfjjc') && c[1].endsWith('claude_desktop_config.json'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('bridge script install copies only when changed', async () => {
  const dir = tmpdir();
  const src = path.join(dir, 'a.cjs');
  const dst = path.join(dir, 'mcp', 'b.cjs');
  fs.writeFileSync(src, 'one');
  assert.equal((await auto.installBridgeScript(src, dst)).updated, true);
  assert.equal((await auto.installBridgeScript(src, dst)).updated, false);
  fs.writeFileSync(src, 'two');
  assert.equal((await auto.installBridgeScript(src, dst)).updated, true);
  assert.equal(fs.readFileSync(dst, 'utf8'), 'two');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ───────────────────────────── the bundled bridge over MCP stdio ─────────────────────────────

test('bridge: lists the tools, forwards calls, returns snapshots as images and errors as isError', { skip: !fs.existsSync(BRIDGE) && 'run node build.mjs first' }, async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const dir = tmpdir();
  const file = path.join(dir, 'automation.json');
  const seen = [];
  const srv = auto.createAutomationServer({
    file, version: '1.2.3', isReady: () => true,
    call: async (method, params) => {
      seen.push(method);
      if (method === 'snapshot') return { ok: true, result: { image: Buffer.from('png').toString('base64'), mime: 'image/png', width: 10, height: 8, view: params.view } };
      if (method === 'get_body') return { ok: false, error: 'No body named "Nope"' };
      return { ok: true, result: { method, params } };
    },
  });
  await srv.start();
  const client = new Client({ name: 'test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [BRIDGE], env: { ...process.env, JDCAD_AUTOMATION_FILE: file }, stderr: 'pipe' });
  await client.connect(transport);
  try {
    assert.match(client.getInstructions() || '', /AlmostCAD/);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name), [...TOOL_NAMES, 'almosttakeoff', 'almostpdf', 'almostvector'], 'AlmostCAD\'s own, then AlmostTakeoff\'s, AlmostPDF\'s and AlmostVector\'s one each');
    const r = await client.callTool({ name: 'get_state', arguments: {} });
    assert.equal(r.isError, undefined);
    assert.deepEqual(JSON.parse(r.content[0].text), { method: 'get_state', params: {} });
    const img = await client.callTool({ name: 'snapshot', arguments: { view: 'top' } });
    assert.equal(img.content[0].type, 'image');
    assert.equal(img.content[0].mimeType, 'image/png');
    assert.equal(Buffer.from(img.content[0].data, 'base64').toString(), 'png');
    assert.deepEqual(JSON.parse(img.content[1].text), { width: 10, height: 8, view: 'top' });
    const err = await client.callTool({ name: 'get_body', arguments: { body: 'Nope' } });
    assert.equal(err.isError, true);
    assert.equal(err.content[0].text, 'No body named "Nope"');
    // (0.87.0) AlmostTakeoff's tool goes through the same endpoint, a picture back as an image
    const tk = await client.callTool({ name: 'almosttakeoff', arguments: { action: 'state' } });
    assert.equal(tk.isError, undefined);
    assert.deepEqual(JSON.parse(tk.content[0].text), { method: 'almosttakeoff', params: { action: 'state' } });
    const unknown = await client.callTool({ name: 'format_disk', arguments: {} });
    assert.equal(unknown.isError, true);
    assert.deepEqual(seen, ['get_state', 'snapshot', 'get_body', 'almosttakeoff'], 'unknown tools never reach JDCAD');
    // AI control switched off in JDCAD: a clear message, nothing forwarded
    await srv.stop();
    const off = await client.callTool({ name: 'get_state', arguments: {} });
    assert.equal(off.isError, true);
    assert.match(off.content[0].text, /AI control is turned off/);
  } finally {
    await client.close();
    srv.remove();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bridge: starts JDCAD when it is not running and waits for it', { skip: !fs.existsSync(BRIDGE) && 'run node build.mjs first' }, async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const dir = tmpdir();
  const file = path.join(dir, 'automation.json');
  const marker = path.join(dir, 'started.txt');
  // a stand-in "JDCAD": starts the real endpoint after a delay, answers get_state, records that it was started
  const fake = path.join(dir, 'fake-jdcad.cjs');
  fs.writeFileSync(fake, `
    const auto = require(${JSON.stringify(path.join(ROOT, 'electron', 'automation.cjs'))});
    require('fs').writeFileSync(${JSON.stringify(marker)}, String(process.pid));
    setTimeout(async () => {
      const s = auto.createAutomationServer({ file: ${JSON.stringify(file)}, version: 'fake', call: async (m) => ({ ok: true, result: { from: 'fake', m } }) });
      await s.start();
      setTimeout(() => { s.remove(); process.exit(0); }, 15000);
    }, 700);
  `);
  const client = new Client({ name: 'test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [BRIDGE], stderr: 'pipe',
    env: { ...process.env, JDCAD_AUTOMATION_FILE: file, JDCAD_EXE: process.execPath, JDCAD_LAUNCH_ARGS: JSON.stringify([fake]), JDCAD_START_TIMEOUT_MS: '20000' },
  });
  await client.connect(transport);
  try {
    assert.equal(fs.existsSync(marker), false, 'listing tools does not start JDCAD');
    await client.listTools();
    assert.equal(fs.existsSync(marker), false);
    const r = await client.callTool({ name: 'get_state', arguments: {} });
    assert.equal(r.isError, undefined, r.content?.[0]?.text);
    assert.deepEqual(JSON.parse(r.content[0].text), { from: 'fake', m: 'get_state' });
    assert.equal(fs.existsSync(marker), true, 'the first tool call started it');
  } finally {
    await client.close();
    try { process.kill(Number(fs.readFileSync(marker, 'utf8'))); } catch { /* already gone */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('0.85.0: the info file names the program; the bridge finds AlmostCAD.exe when Node.js runs it', async () => {
  const dir = tmpdir();
  try {
    const file = path.join(dir, 'automation.json');
    const srv = auto.createAutomationServer({ file, version: '9.9.9', exe: 'C:\\Programs\\AlmostCAD\\AlmostCAD.exe', call: async () => ({ ok: true, result: {} }) });
    await srv.start();
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).exe, 'C:\\Programs\\AlmostCAD\\AlmostCAD.exe');
    await srv.stop();
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).exe, 'C:\\Programs\\AlmostCAD\\AlmostCAD.exe', 'kept after it stops: the bridge starts it from there');
    const plain = auto.createAutomationServer({ file: path.join(dir, 'b.json'), version: '9.9.9', call: async () => ({ ok: true, result: {} }) });
    await plain.start();
    assert.equal('exe' in JSON.parse(fs.readFileSync(path.join(dir, 'b.json'), 'utf8')), false, 'a dev run writes none');
    await plain.stop();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const yes = () => true, no = () => false;
  assert.equal(appExe({ env: { JDCAD_EXE: '/x/AlmostCAD' }, versions: {}, execPath: '/usr/bin/node' }), '/x/AlmostCAD', 'JDCAD_EXE first');
  assert.equal(appExe({ env: {}, versions: { electron: '41.0.0' }, execPath: 'C:\\A\\AlmostCAD.exe' }), 'C:\\A\\AlmostCAD.exe', 'run by AlmostCAD.exe itself');
  assert.equal(appExe({ env: {}, versions: {}, execPath: 'C:\\node\\node.exe', info: { exe: 'D:\\AC\\AlmostCAD.exe' }, exists: yes, platform: 'win32' }), 'D:\\AC\\AlmostCAD.exe', 'node.exe: the one automation.json names');
  assert.equal(appExe({ env: { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, versions: {}, execPath: 'C:\\node\\node.exe', info: {}, exists: (f) => f.endsWith('AlmostCAD.exe'), platform: 'win32' }),
    'C:\\Users\\u\\AppData\\Local\\Programs\\AlmostCAD\\AlmostCAD.exe', 'else the usual install place');
  assert.equal(appExe({ env: {}, versions: {}, execPath: '/usr/bin/node', info: { exe: '/gone' }, exists: no, platform: 'linux' }), null, 'none: the bridge says to open AlmostCAD');
  assert.equal(appExe({ env: {}, versions: {}, execPath: 'C:\\node\\node.exe', info: null, saved: { exe: 'E:\\Apps\\AlmostCAD.exe' }, exists: yes, platform: 'win32' }), 'E:\\Apps\\AlmostCAD.exe', 'AlmostCAD closed: app.json beside the bridge');
});

test('0.85.0: the duct directions name real bodies, toward and the openings', () => {
  assert.doesNotMatch(SERVER_INSTRUCTIONS, /Duct1/);
  assert.match(SERVER_INSTRUCTIONS, /"body": "Straight 1", "end": "b"/);
  assert.match(SERVER_INSTRUCTIONS, /bodies_created/);
  assert.match(SERVER_INSTRUCTIONS, /toward \("\+X" \.\.\. "-Z", "up", "down"\)/);
  assert.match(SERVER_INSTRUCTIONS, /lists the fitting's openings/);
  assert.match(SERVER_INSTRUCTIONS, /refuses an opening that already has a fitting/);
});


test('0.103.0: the document tool\'s compute_all and edit_sketch\'s plane (Redefine Sketch Plane): the schemas, their words and the Automation agree', () => {
  const doc = TOOLS.find((x) => x.name === 'document');
  assert.ok(doc.inputSchema.properties.action.enum.includes('compute_all'));
  assert.match(doc.description, /compute_all \(MODIFY > Compute All, Ctrl\+B\)/);
  const es = TOOLS.find((x) => x.name === 'edit_sketch'), cs = TOOLS.find((x) => x.name === 'create_sketch');
  assert.ok(es.inputSchema.properties.plane, 'edit_sketch takes plane');
  // the plane in create_sketch's own words, made before the sketch
  assert.match(es.inputSchema.properties.plane.description, /^Redefine Sketch Plane: "XY" \| "XZ" \| "YZ" \| \{"plane": "Plane1"\} \| a planar face \{"body": "Body1", "face": \{\.\.\.\}\}, made before the sketch in the timeline\.$/);
  assert.ok(cs.inputSchema.properties.plane.description.startsWith('"XY" | "XZ" | "YZ" | {"plane": "Plane1"} | a planar face {"body": "Body1", "face": {...}}'));
  assert.match(es.description, /plane is Redefine Sketch Plane/);
  assert.match(es.description, /a sketch whose face is gone/);
  const api = fs.readFileSync(fileURLToPath(new URL('../src/automation/api.js', import.meta.url)), 'utf8');
  assert.match(api, /\n  async edit_sketch\(\{ sketch, plane, /, 'edit_sketch takes it');
  assert.match(api, /await app\.commit\('Redefine Sketch Plane', /, 'one undo step, the command\'s own name');
  assert.match(api, /if \(action === 'compute_all'\) \{/);
});

test('0.103.0: Redefine Sketch Plane refuses a construction plane for its real reason (after, suppressed, failed), one helper for the dialog and the AI', async () => {
  const { cplaneRefusal } = await import('../src/commands/sketch.js');
  const fs_ = [{ id: 'p1', name: 'Plane1' }, { id: 's1', name: 'Sketch1' }, { id: 'p2', name: 'Plane2' }, { id: 'p3', name: 'Plane3' }];
  const st = new Map();
  const app = { doc: { features: fs_, feature: (id) => fs_.find((x) => x.id === id), featureIndex: (id) => fs_.findIndex((x) => x.id === id) }, regen: { status: st } };
  const sk = fs_[1];
  assert.equal(cplaneRefusal(app, sk, 'p1'), null);
  assert.equal(cplaneRefusal(app, sk, 'p2'), 'Plane2 comes after Sketch1 in the timeline');
  fs_[0].suppressed = true;
  assert.equal(cplaneRefusal(app, sk, 'p1'), 'Plane1 is suppressed');
  fs_[0].suppressed = false; st.set('p1', { status: 'error' });
  assert.equal(cplaneRefusal(app, sk, 'p1'), 'Plane1 failed');
  assert.equal(cplaneRefusal(app, sk, 'zz'), 'That plane was deleted');
  const api = fs.readFileSync(fileURLToPath(new URL('../src/automation/api.js', import.meta.url)), 'utf8');
  assert.match(api, /plane: \$\{why\}: \$\{.*give a plane that is on/);
});

test('0.88.0 drawing_sheet: the tool\'s actions, its schema and the Automation method agree', () => {
  const t = TOOLS.find((x) => x.name === 'drawing_sheet');
  // (0.92.0) section: a section through the takeoff on a duct plan
  assert.deepEqual(t.inputSchema.properties.action.enum, ['read', 'new_shop', 'add_sheet', 'set_title', 'plan_view', 'section', 'edit_view', 'crop', 'table', 'renumber', 'set_number', 'check', 'delete', 'export', 'read_spec', 'accept_spec', 'spec']);
  assert.equal(t.inputSchema.type, 'object');
  for (const [k, v] of Object.entries(t.inputSchema.properties)) assert.ok(v.description && v.description.length > 8, `${k} is described`);
  for (const a of t.inputSchema.properties.action.enum) assert.ok(t.description.includes(`"${a}"`), `the description teaches ${a}`);
  assert.match(t.description, /_paper/);
  assert.match(t.description, /_plan/);
  assert.match(t.description, /1\/4" = 1'-0"/);
  const api = fs.readFileSync(fileURLToPath(new URL('../src/automation/api.js', import.meta.url)), 'utf8');
  assert.match(api, /\n  async drawing_sheet\(/, 'a method of the Automation (the renderer\'s api.js)');
  // (0.90.0) the method's own list of actions is the schema's
  const own = /async drawing_sheet\(o = \{\}\) \{\n\s+const ACTIONS = (\[[^\]]*\]);/.exec(api);
  assert.ok(own, 'the method lists its actions');
  assert.deepEqual(JSON.parse(own[1].replace(/'/g, '"')), t.inputSchema.properties.action.enum);
  assert.ok(TOOL_NAMES.includes('drawing_sheet'), 'the Automation takes it by name');
});

test('0.90.0 read_spec: only through the main process\'s gates (the PDF\'s bytes come with the call), never a path the page reads', () => {
  const main = fs.readFileSync(fileURLToPath(new URL('../electron/main.cjs', import.meta.url)), 'utf8');
  assert.match(main, /method === 'drawing_sheet' && params\?\.action === 'read_spec' \? callSpec\(params\)/, 'main routes every read_spec through callSpec');
  assert.match(main, /async function callSpec\(params\) \{[\s\S]{0,200}const g = await callPdf\.gate\(p\.path\);\n\s+if \(!g\.ok\) return g;/, 'callSpec asks the gate first');
  assert.match(main, /bytes: new Uint8Array\(bytes\.buffer, bytes\.byteOffset, bytes\.byteLength\)/, 'and hands the page the file it read itself');
  const api = fs.readFileSync(fileURLToPath(new URL('../src/automation/api.js', import.meta.url)), 'utf8');
  assert.match(api, /if \(!\(o\.bytes instanceof Uint8Array\)\) fail\('read_spec needs path/, 'the page reads no path: bytes or a refusal');
  assert.match(api, /if \(!last\?\.viaAi\) fail\('accept_spec takes what read_spec found/, 'accept_spec takes only what read_spec (through the gates) found');
});

test('0.88.0 drawing_annotate: the tool\'s actions, its schema and the Automation method agree; issuing stays the person\'s', () => {
  const t = TOOLS.find((x) => x.name === 'drawing_annotate');
  assert.deepEqual(t.inputSchema.properties.action.enum, ['label', 'tag', 'tag_all', 'spot', 'dim', 'quick_dim', 'note', 'align', 'draft', 'cloud', 'cloud_changes', 'issue_preview', 'issue']);
  assert.equal(t.inputSchema.type, 'object');
  assert.deepEqual(t.inputSchema.required, ['action']);
  for (const [k, v] of Object.entries(t.inputSchema.properties)) assert.ok(v.description && v.description.length > 8, `${k} is described`);
  for (const a of t.inputSchema.properties.action.enum) assert.ok(t.description.includes(`"${a}"`), `the description teaches ${a}`);
  assert.match(t.description, /_paper/);
  assert.match(t.description, /_plan/);
  assert.match(t.description, /PERSON'S decision/);
  assert.match(t.description, /confirmed_by_person/);
  assert.match(SERVER_INSTRUCTIONS, /Annotating the sheets: the drawing_annotate tool/);
  assert.ok(t.inputSchema.properties.confirmed_by_person && t.inputSchema.properties.rev && t.inputSchema.properties.date && t.inputSchema.properties.desc && t.inputSchema.properties.by);
  assert.match(fs.readFileSync(fileURLToPath(new URL('../src/automation/api.js', import.meta.url)), 'utf8'), /\n  async drawing_annotate\(/, 'a method of the Automation (the renderer\'s api.js)');
  assert.ok(TOOL_NAMES.includes('drawing_annotate'));
  assert.ok(TOOLS.find((x) => x.name === 'drawing_sheet').inputSchema.properties.lists.items.enum.includes('refs'), 'drawing_sheet read lists the refs a dimension takes');
});

test('0.104.0 takeoff: pressure reads Pressure Drop, air sets its air and fittings; both are described like their neighbours', () => {
  const t = TOOLS.find((x) => x.name === 'takeoff');
  const acts = t.inputSchema.properties.action.enum;
  assert.ok(acts.includes('pressure') && acts.includes('air'));
  for (const k of ['altitude_ft', 'temp_f', 'fittings']) assert.ok(t.inputSchema.properties[k], k);
  assert.match(t.description, /"pressure" \(0\.104\.0, CHECK > AIR > Pressure Drop/);
  assert.match(t.description, /"air" \(0\.104\.0\)/);
  assert.ok(acts.includes('zones') && acts.includes('makeup'));
  for (const k of ['winter_outdoor_f', 'indoor_f', 'zones']) assert.ok(t.inputSchema.properties[k], k);
  assert.match(t.description, /"zones" \(0\.104\.0, CHECK > AIR > Make-Up Air/);
  assert.match(t.description, /"makeup" \(0\.104\.0\)/);
  assert.ok(t.inputSchema.properties.kinds.items.enum.includes('makeup'));
  // (0.104.0) rated walls
  assert.ok(acts.includes('rated_walls') && acts.includes('fix_rated'));
  assert.ok(t.inputSchema.properties.walls && t.inputSchema.properties.kinds.items.enum.includes('rated'));
  assert.match(t.description, /"rated_walls" \(0\.104\.0, CHECK > COORDINATE > Rated Walls\)/);
  assert.equal(TOOLS.length, 62); // (0.113.0) + scripts (c115a), drawing_symbols (c115d), scene_light, render_to_file, storyboard, publish_video (c115r); (0.116.0) + cut (c116n), surface_analysis (c118f), form (c119t); (0.117.0) + print (c120m), cam (c121c); (0.118.0) + drawing_layout (c118v)
});

test('0.107.0: the tool words say how a part and a frame member go in free (x / y / z / along, startX / direction / length)', () => {
  assert.match(SERVER_INSTRUCTIONS, /FREE: leave at out and the part goes in where x, y, z say/);
  assert.match(SERVER_INSTRUCTIONS, /free part rides on nothing/);
  assert.match(SERVER_INSTRUCTIONS, /FREE member: startX \/ startY \/ startZ/);
  assert.match(SERVER_INSTRUCTIONS, /direction \("\+X" default/);
  assert.match(SERVER_INSTRUCTIONS, /with at left out the part is free/);
});

test('0.112.0 the AI tool (designs in tabs): get_state lists every open design; document takes list / switch / close; new and open no longer refuse', async () => {
  const { TOOLS } = await import('../src/automation/tools.js');
  const doc = TOOLS.find((x) => x.name === 'document');
  // (0.113.0: c114v's version actions follow them, then c114c's configuration actions; tested below)
  assert.deepEqual(doc.inputSchema.properties.action.enum.slice(0, 7), ['new', 'open', 'save', 'compute_all', 'list', 'switch', 'close']);
  for (const k of ['id', 'save', 'discard_unsaved', 'name', 'path']) assert.ok(doc.inputSchema.properties[k], k);
  assert.match(doc.description, /a tab each/);
  assert.match(doc.description, /discard_unsaved is not needed for new \/ open/);
  const gs = TOOLS.find((x) => x.name === 'get_state');
  assert.match(gs.description, /documents \(every design open, a tab each/);
  const api = fs.readFileSync(fileURLToPath(new URL('../src/automation/api.js', import.meta.url)), 'utf8');
  assert.match(api, /documents: docRows\(app\),/);
  assert.ok(!/has unsaved changes\. Save it first \(document action "save"\)/.test(api), 'the old refusal is gone');
  assert.match(api, /if \(action === 'switch'\)/);
  assert.match(api, /if \(action === 'close'\)/);
});

test('0.113.0 (c113p) add_feature words for patterns of every object type, the new shapes and construction match the dialogs', () => {
  for (const w of ['"objects"', '"feats"', '"compute"', '"comps"', '"suppress"', '"skip"', 'pattern.path', '"orient"', 'pipe:', '"hollow"', '"wall"', 'sphere:', 'torus:', '"position"', 'rib / web:', '"thick"', 'emboss:', '"wrap"', 'thicken:', 'plane.tangent', 'plane.path', 'plane.2edges', 'axis.perpPoint', 'point.vertex', 'point.edgePlane', 'Point1']) {
    assert.ok(SERVER_INSTRUCTIONS.includes(w), `the instructions name ${w}`);
  }
  // every input id the words give is an input of its dialog
  const src = (f) => fs.readFileSync(fileURLToPath(new URL(`../src/commands/${f}`, import.meta.url)), 'utf8');
  const pat = src('patterns113.js'), shp = src('shapes113.js'), con = src('construct113.js');
  for (const id of ['objects', 'bodies', 'feats', 'faces', 'comps', 'compute', 'suppress', 'path', 'n', 'd', 'spacing', 'start', 'orient']) assert.match(pat, new RegExp(`d\\.(dropdown|selection|value|check)\\('${id}'`), `pattern input ${id}`);
  assert.match(pat, /id: 'skip', label: 'Suppressed Copies'/);
  for (const id of ['path', 'section', 'size', 'hollow', 'wall', 'distance', 'plane', 'center', 'dia', 'd1', 'd2', 'position', 'curves', 'thick', 't', 'depth', 'profiles', 'face', 'mode', 'wrap', 'dx', 'dy', 'angle', 'faces', 'dir', 'flip', 'op']) assert.match(shp, new RegExp(`d\\.(dropdown|selection|value|check)\\('${id}'`), `shape input ${id}`);
  for (const id of ['face', 'angle', 'ref', 'path', 'atType', 'at', 'atLength', 'a', 'b', 'point', 'g', 'axis', 'plane']) assert.match(con, new RegExp(`d\\.(dropdown|selection|value|check)\\('${id}'`), `construction input ${id}`);
});

test('0.113.0 (c114j) the component tool\'s assembly actions and the add_feature words for the assembly commands match the dialogs', () => {
  const t = TOOLS.find((x) => x.name === 'component');
  const acts = t.inputSchema.properties.action.enum;
  for (const a of ['insert_design', 'linked_designs', 'get_latest', 'break_link', 'derive', 'interference', 'contact_sets']) assert.ok(acts.includes(a), a);
  for (const k of ['path', 'sketches', 'parameters', 'components', 'coincident', 'enabled']) assert.ok(t.inputSchema.properties[k], k);
  for (const w of ['"insert_design"', '"linked_designs"', '"get_latest"', '"break_link"', '"derive"', '"interference"', '"contact_sets"', 'volume_in3', 'rigidgroup (comps', 'joint.origin (o2', '{"joint_origin": name}', 'constrain (ctype "tangent" | "center"', 'motionlink (j1, k1', 'a1A', 'a2L', 'offA', 'reverse', 'contact.new (members']) assert.ok(t.description.includes(w), `the component tool names ${w}`);
  assert.equal(TOOLS.length, 62, 'no new tool: the component tool carries them');
  const src = fs.readFileSync(fileURLToPath(new URL('../src/commands/asm114.js', import.meta.url)), 'utf8');
  for (const id of ['comps', 'members', 'ctype', 'g1', 'g2', 'offset', 'flip', 'limits', 'min', 'max', 'rest', 'o2', 'angle', 'ox', 'oy', 'oz', 'offL', 'offA', 'reverse']) assert.match(src, new RegExp(`d\\.(dropdown|selection|value|check)\\('${id}'`), `input ${id}`);
  // the two sides of a motion link: j1 / j2, k1 / k2, a1L / a1A, a2L / a2A (made by one helper)
  assert.match(src, /d\.dropdown\(`j\$\{n\}`/); assert.match(src, /d\.dropdown\(`k\$\{n\}`/); assert.match(src, /d\.value\(`a\$\{n\}L`/); assert.match(src, /d\.value\(`a\$\{n\}A`/);
  const api = fs.readFileSync(fileURLToPath(new URL('../src/automation/api.js', import.meta.url)), 'utf8');
  assert.match(api, /if \(ASM114_ACTIONS\.includes\(action\)\) return asm114Action/);
  const refs = fs.readFileSync(fileURLToPath(new URL('../src/automation/refs.js', import.meta.url)), 'utf8');
  assert.match(refs, /v\.joint_origin !== undefined/);
});

// ───────────────────────────── 0.113.0 c113s: the sketch's new curves, text and AutoConstrain ─────────────────────────────
import { readFont as readTtf } from '../src/jdtakeoff/engine/truetype.js';
import { planAutoConstrain as planAuto } from '../src/sketch/autoconstrain.js';

test('0.113.0 sketchgen: ellipse, elliptical arc, conic, control point spline and a midpoint line, with their names and dimensions', () => {
  const { sk, r, dimValue } = build({
    geometry: [
      { type: 'ellipse', id: 'e', center: [0, 0], major_radius: 3, minor_radius: 1.5, angle: 30 },
      { type: 'elliptical_arc', id: 'ea', center: [10, 0], major_radius: 2, minor_radius: 1, start_angle: 0, end_angle: 180 },
      { type: 'conic', id: 'k', start: [0, 5], end: [4, 5], shoulder: [2, 8], rho: 0.7 },
      { type: 'control_spline', id: 's', points: [[0, -5], [2, -3], [4, -6], [6, -4]] },
      { type: 'line', id: 'm', midpoint: [20, 0], to: [22, 1] },
    ],
  });
  for (const n of ['e', 'e.center', 'e.major', 'e.minor', 'e.major_axis', 'e.minor_axis', 'ea.start', 'ea.end', 'k.shoulder', 's.p3', 'm.mid']) assert.ok(r.names[n], n);
  assert.equal(sk.ents[r.names.e].t, 'ellipse');
  assert.equal(sk.ents[r.names.ea].t, 'earc');
  assert.equal(sk.ents[r.names.k].rho, 0.7);
  assert.equal(sk.dims.filter((d) => d.t === 'majorRadius').length, 2);
  const s = quiet(() => solveSketch(sk, dimValue));
  assert.equal(s.ok, true);
  const m = sk.ents[r.names.m];
  near((sk.ents[m.p1].x + sk.ents[m.p2].x) / 2, 20); near((sk.ents[m.p1].y + sk.ents[m.p2].y) / 2, 0);
  assert.ok(sk.cons.some((c) => c.t === 'midpoint' && c.a === r.names['m.mid']));
  assert.throws(() => build({ geometry: [{ type: 'ellipse', major_radius: 1, minor_radius: 2 }] }), /minor radius .* smaller/);
  assert.throws(() => build({ geometry: [{ type: 'conic', start: [0, 0], end: [2, 0], shoulder: [1, 0] }] }), /on the line between/);
  assert.throws(() => build({ geometry: [{ type: 'conic', start: [0, 0], end: [2, 0], shoulder: [1, 1], rho: 1 }] }), /rho/);
});

test('0.113.0 sketchgen: constraints and dimensions on the new kinds; a point on an ellipse, a line tangent to it', () => {
  const { sk, r, dimValue } = build({
    geometry: [
      { type: 'ellipse', id: 'e', center: 'origin', major_radius: 3, minor_radius: 1.5, dimension: false },
      { type: 'point', id: 'q', at: [2, 2] },
      { type: 'line', id: 'l', from: [-5, 2.2], to: [5, 2.4] },
    ],
    constraints: [
      { type: 'horizontal', a: 'e.major_axis' }, { type: 'coincident', a: 'q', b: 'e' }, { type: 'tangent', a: 'l', b: 'e' }, { type: 'horizontal', a: 'l' },
    ],
    dimensions: [{ a: 'e', value: 3, type: 'major_radius' }, { a: 'e', value: 1.5, type: 'minor_radius' }],
  });
  const s = quiet(() => solveSketch(sk, dimValue));
  assert.equal(s.ok, true);
  const q = pt(sk, r.names.q);
  near(q[0] ** 2 / 9 + q[1] ** 2 / 2.25, 1, 1e-6);
  near(Math.abs(pt(sk, sk.ents[r.names.l].p1)[1]), 1.5, 1e-6);
  assert.throws(() => build({ geometry: [{ type: 'ellipse', id: 'e', major_radius: 2, minor_radius: 1 }], dimensions: [{ a: 'e', value: 1, type: 'diameter' }] }), /major_radius" or "minor_radius/);
  assert.throws(() => build({ geometry: [{ type: 'ellipse', id: 'e', major_radius: 2, minor_radius: 1 }, { type: 'line', id: 'l', from: [0, 5], to: [1, 5] }], constraints: [{ type: 'parallel', a: 'l', b: 'e' }] }), /ellipse takes Coincident, Concentric and Tangent/);
});

test('0.113.0 sketchgen: text (single line and multi-line) with its height parameter; explode_text; profiles of its letters', () => {
  const ttf = readTtf(fs.readFileSync(new URL('../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url)));
  const font = () => ({ ttf, italicMade: false });
  const params = new Map();
  const env = { names: {}, len: (e) => parseFloat(e), ang: (e) => parseFloat(e), newParam: (expr, kind) => { const n = `d${params.size + 1}`; params.set(n, expr); return n; }, font };
  const sk = newSketchData();
  const r = applySketchSpec(sk, { geometry: [
    { type: 'text', id: 't', text: 'Oe', at: [0, 0], height: 1 },
    { type: 'text', id: 'm', text: 'A\nB', at: [5, 0], corner2: [9, 3], align: 'center' },
  ] }, env);
  const t = sk.ents[r.names.t];
  assert.equal(t.t, 'text'); assert.equal(t.mode, 'single'); assert.equal(params.get(t.hp), '1 in');
  assert.equal(sk.ents[r.names.m].mode, 'multi');
  for (const n of ['t.p1', 't.p4', 't.bottom', 't.left']) assert.ok(r.names[n], n);
  const regions = findRegions(profileCurves(sk));
  const outer = outerRegions(regions);
  assert.ok(outer.length >= 4, 'the letters (not the holes in O and e)');
  assert.throws(() => applySketchSpec(newSketchData(), { geometry: [{ type: 'text', text: 'x' }] }, { ...env, font: undefined }), /needs its font/);
  const r2 = applySketchSpec(sk, { explode_text: ['t'] }, { ...env, names: r.names });
  assert.equal(sk.ents[r.names.t], undefined);
  assert.ok(r2.created.length > 10);
  assert.ok(r2.removedParams.includes(t.hp));
  assert.throws(() => applySketchSpec(sk, { explode_text: ['m.bottom'] }, { ...env, names: r.names }), /is not a text/);
});

test('0.113.0 the tool words: create_sketch / edit_sketch take the new kinds, text, major / minor radius, auto_constrain and explode_text', () => {
  const props = (name) => TOOLS.find((t) => t.name === name).inputSchema.properties;
  for (const name of ['create_sketch', 'edit_sketch']) {
    const p = props(name);
    assert.deepEqual(p.geometry.items.properties.type.enum.slice(-5), ['ellipse', 'elliptical_arc', 'conic', 'control_spline', 'text']);
    for (const k of ['midpoint', 'major_axis_end', 'shoulder', 'corner2', 'major_radius', 'minor_radius', 'angle', 'height', 'rho', 'text', 'font', 'bold', 'italic', 'spacing', 'align', 'valign', 'fit']) assert.ok(p.geometry.items.properties[k], `${name}: ${k}`);
    assert.ok(p.dimensions.items.properties.type.enum.includes('major_radius') && p.dimensions.items.properties.type.enum.includes('minor_radius'));
    assert.ok(p.auto_constrain && p.explode_text, name);
  }
  const api = fs.readFileSync(new URL('../src/automation/api.js', import.meta.url), 'utf8');
  assert.match(api, /auto_constrain: auto = null, explode_text: explode = \[\]/);
  assert.match(api, /if \(gen\?\.auto\) out\.auto_constrain = gen\.auto;/);
  // what auto_constrain does is AutoConstrain's plan (src/automation/sketch113.js)
  assert.match(fs.readFileSync(new URL('../src/automation/sketch113.js', import.meta.url), 'utf8'), /planAutoConstrain\(sk, dimValue, \{ tol, angTol, kinds, dims: !!o\.dimensions \}\)/);
  assert.equal(typeof planAuto, 'function');
});

test('0.113.0 (c114c) configurations: document config_*, component insert_configured / configuration, export configurations, text parameters', async () => {
  const { CONFIG_DOC_ACTIONS, CONFIG_ASPECTS } = await import('../src/automation/configTool.js');
  const doc = TOOLS.find((x) => x.name === 'document');
  assert.deepEqual(doc.inputSchema.properties.action.enum.slice(12), CONFIG_DOC_ACTIONS, 'the schema lists every action the tool runs (after the 7 file actions and the 5 version actions)');
  for (const a of CONFIG_DOC_ACTIONS) assert.ok(doc.description.includes(`"${a}"`), `the description teaches ${a}`);
  assert.deepEqual(doc.inputSchema.properties.aspect.enum, Object.keys(CONFIG_ASPECTS));
  for (const k of ['copy_of', 'part_number', 'description', 'aspect', 'targets', 'column', 'value', 'cells', 'rules', 'csv', 'component']) assert.ok(doc.inputSchema.properties[k]?.description, k);
  const comp = TOOLS.find((x) => x.name === 'component');
  assert.ok(comp.inputSchema.properties.action.enum.includes('insert_configured') && comp.inputSchema.properties.action.enum.includes('configuration'));
  assert.ok(comp.inputSchema.properties.path && comp.inputSchema.properties.configuration);
  assert.match(comp.description, /"insert_configured"/);
  const ex = TOOLS.find((x) => x.name === 'export');
  assert.ok(ex.inputSchema.properties.format.enum.includes('configurations'));
  assert.deepEqual(ex.inputSchema.properties.files.items.enum, ['step', 'stl', 'flat_dxf']);
  assert.ok(TOOLS.find((x) => x.name === 'set_parameter').inputSchema.properties.kind.enum.includes('text'));
  assert.match(TOOLS.find((x) => x.name === 'get_state').description, /configuration: the active configuration/);
  const api = fs.readFileSync(fileURLToPath(new URL('../src/automation/api.js', import.meta.url)), 'utf8');
  assert.match(api, /if \(String\(action\)\.startsWith\('config_'\)\) return configDocument\(this, arguments\[0\]\);/);
  assert.match(api, /if \(action === 'insert_configured' \|\| action === 'configuration'\) return configComponent\(this, arguments\[0\]\);/);
  assert.match(api, /if \(format === 'configurations'\) return configExport\(this, arguments\[0\]\);/);
  assert.match(api, /\.\.\.configState\(app\),/);
  assert.equal(TOOLS.length, 62, 'no new tool: the words went into document, component and export');
});

test('0.113.0 version history in the document tool: list versions, open one read-only, make a milestone; promote / delete only with the user\'s word', async () => {
  const { TOOLS } = await import('../src/automation/tools.js');
  const doc = TOOLS.find((x) => x.name === 'document');
  // (the configuration actions, c114c, follow these)
  assert.deepEqual(doc.inputSchema.properties.action.enum.slice(0, 12), ['new', 'open', 'save', 'compute_all', 'list', 'switch', 'close', 'versions', 'open_version', 'milestone', 'promote_version', 'delete_version']);
  for (const k of ['version', 'description', 'milestone_name', 'user_confirmed']) assert.ok(doc.inputSchema.properties[k]?.description, k);
  assert.match(doc.description, /every save keeps the version it replaces/);
  assert.match(doc.description, /only when the user said so, with user_confirmed: true/);
  assert.match(doc.description, /read-only/);
  const api = fs.readFileSync(fileURLToPath(new URL('../src/automation/api.js', import.meta.url)), 'utf8');
  assert.match(api, /if \(\['versions', 'open_version', 'milestone', 'promote_version', 'delete_version'\]\.includes\(action\)\) return this\.versionAction/);
  assert.match(api, /if \(user_confirmed !== true\) fail\(/, 'promote and delete refuse without the user\'s yes');
  assert.match(api, /await app\.saveVersioned\(app\.doc, app\.doc\.path, text, \{ desc,/, 'the AI\'s save keeps a version as Ctrl+S does');
  assert.match(api, /read_only: true, version_of: d\.readOnly\.path/, 'a version open read-only is said in the document list');
  assert.equal(TOOLS.length, 62, 'no new tool: the document tool carries it');
});

// --- 0.113.0 c114i --- the file formats: export takes iges / brep / 3mf / obj and stl's refinement; document open and
// add_feature (insert.cad, insert.step, insert.mesh, mesh.convert) take the new files
test('0.113.0 file formats: export\'s formats and mesh options in its schema; the instructions teach the new commands', async () => {
  const { TOOLS: T, SERVER_INSTRUCTIONS: SI } = await import('../src/automation/tools.js');
  const ex = T.find((x) => x.name === 'export');
  for (const f of ['iges', 'brep', 'stl', '3mf', 'obj']) {
    assert.ok(ex.inputSchema.properties.format.enum.includes(f), f);
    assert.ok(ex.description.includes(f), `the description names ${f}`);
  }
  assert.deepEqual(ex.inputSchema.properties.refinement.enum, ['coarse', 'medium', 'fine', 'custom']);
  assert.deepEqual(ex.inputSchema.properties.stl_format.enum, ['binary', 'ascii']);
  assert.deepEqual(ex.inputSchema.properties.structure.enum, ['bodies', 'components']);
  assert.deepEqual(ex.inputSchema.properties.units.enum, ['in', 'mm', 'cm', 'm', 'ft']);
  assert.ok(ex.inputSchema.properties.deviation && ex.inputSchema.properties.normal_deviation);
  const doc = T.find((x) => x.name === 'document');
  assert.match(doc.description, /STEP, IGES, BREP, STL, OBJ or 3MF file opens as a new design/);
  for (const c of ['insert.cad', 'insert.step', 'insert.mesh', 'mesh.convert']) assert.ok(SI.includes(c), c);
  const { NEW_EXPORT_FORMATS, FOREIGN_EXTS } = await import('../src/automation/fileformat-tools.js');
  assert.deepEqual(NEW_EXPORT_FORMATS, ['iges', 'brep', 'stl', '3mf', 'obj']);
  for (const x of ['.step', '.stp', '.igs', '.iges', '.brep', '.stl', '.obj', '.3mf']) assert.ok(FOREIGN_EXTS.includes(x), x);
  assert.ok(!FOREIGN_EXTS.includes('.ac3d'));
});

// ───────────────────────────── 0.114.0 (round 2 merge): the schema four branches added words to ─────────────────────────────
test('0.114.0 the merged AI schema: one description per tool, no value twice in a list, every action / format named in its tool\'s description, shared keys say every action that uses them', async () => {
  const { TOOLS: T } = await import('../src/automation/tools.js');
  assert.equal(T.length, 62, 'no new tool that round (the words went into document, component, export, add_feature and the sketch tools); 0.118.0: + drawing_layout');
  assert.equal(new Set(T.map((t) => t.name)).size, T.length, 'tool names are unique');
  const walk = (o, at) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o.enum)) assert.equal(new Set(o.enum).size, o.enum.length, `${at}: a value listed twice`);
    for (const [k, v] of Object.entries(o)) walk(v, `${at}.${k}`);
  };
  for (const t of T) {
    assert.equal(typeof t.description, 'string', `${t.name}: one description`);
    walk(t.inputSchema, t.name);
    for (const [k, p] of Object.entries(t.inputSchema.properties || {})) if (p.description !== undefined) assert.equal(typeof p.description, 'string', `${t.name}.${k}`);
  }
  const tool = (n) => T.find((t) => t.name === n);
  for (const [n, key] of [['document', 'action'], ['component', 'action'], ['export', 'format']]) {
    const t = tool(n);
    for (const a of t.inputSchema.properties[key].enum) assert.ok(t.description.includes(a), `${n}: the description names ${a}`);
  }
  // one action name, one meaning: the linked design and the configured design are two actions
  const comp = tool('component');
  assert.ok(comp.inputSchema.properties.action.enum.includes('insert_design') && comp.inputSchema.properties.action.enum.includes('insert_configured'));
  assert.match(comp.inputSchema.properties.path.description, /insert_design \/ derive \(\.ac3d\) and insert_configured/);
  assert.match(comp.inputSchema.properties.parent.description, /insert_configured/);
  assert.match(tool('document').inputSchema.properties.description.description, /save \(and close with save\).*config_add/);
  const src = fs.readFileSync(fileURLToPath(new URL('../src/automation/tools.js', import.meta.url)), 'utf8');
  assert.ok(!/description: \{ type: 'string', description: 'config_add/.test(src), 'config_add does not define the document tool\'s description key again');
});

// --- 0.113.0 c115a --- the scripts tool: list the person's scripts and add-ins, run one only on their word
test('0.113.0 scripts: one tool, list and run, run only with confirmed_by_person; the words say it is the person\'s decision', () => {
  const t = TOOLS.find((x) => x.name === 'scripts');
  assert.ok(t);
  assert.deepEqual(t.inputSchema.properties.action.enum, ['list', 'run']);
  assert.deepEqual(t.inputSchema.required, ['action']);
  assert.equal(t.inputSchema.properties.confirmed_by_person.type, 'boolean');
  assert.equal(t.inputSchema.properties.name.type, 'string');
  assert.match(t.description, /PERSON'S decision, like saving/);
  assert.match(t.description, /one undo step/);
});

// (0.113.0 c115d) drawing_symbols: the shop drawing symbols, tolerances, hole notes and tables and the new views
test('drawing_symbols: its actions and the words of its schema', () => {
  const t = TOOLS.find((x) => x.name === 'drawing_symbols');
  assert.ok(t, 'the tool is listed');
  const P = t.inputSchema.properties;
  assert.deepEqual(P.action.enum, ['list', 'holes', 'tolerance', 'default_tolerance', 'gdt_frame', 'datum', 'surface', 'edge', 'weld', 'hole_note', 'chamfer_note', 'hole_table', 'edit', 'delete', 'aux_view', 'break_view', 'crop_view', 'exploded_view']);
  assert.deepEqual(P.tolerance.anyOf[1].properties.kind.enum, ['none', 'symmetric', 'deviation', 'limits', 'basic', 'reference', 'fit']);
  assert.deepEqual(P.style.enum, ['jagged', 'straight', 'curved']);
  assert.deepEqual(P.shape.enum, ['rect', 'circle', 'outline']);
  for (const w of ['fillet', 'bevel', 'plug', 'spot', 'seam', 'all_around', 'field', 'tail', 'stagger', 'H7/g6', 'RC1-RC9', 'position', 'datums', 'composite']) assert.ok(t.description.includes(w), `the description names ${w}`);
});
// --- 0.116.0 c116n --- the CUT workspace's tool
test('0.116.0 the cut tool: its actions and words, the nest settings, the server instructions say how to use it', () => {
  const t = TOOLS.find((x) => x.name === 'cut');
  assert.ok(t, 'the cut tool is listed');
  const p = t.inputSchema.properties;
  assert.deepEqual(p.action.enum, ['state', 'open', 'close', 'show', 'add_parts', 'edit_part', 'remove_parts', 'nest', 'move_part', 'rotate_part', 'swap_parts', 'program', 'write_programs', 'export_dxf', 'report', 'labels', 'stock', 'set_stock', 'keep_remnants', 'machines', 'set_machine', 'toolpath', 'bend']);
  for (const w of ['parts', 'part', 'quantity', 'material', 'thickness', 'rotation', 'priority', 'nest', 'nests', 'part_gap', 'edge_margin', 'rotation_step', 'parts_in_holes', 'remnants_first', 'sheets', 'time_limit_s', 'tries', 'machine', 'sheet', 'index', 'other_sheet', 'other_index', 'x', 'y', 'back', 'folder', 'path', 'overwrite', 'library', 'clear_remnants', 'shape', 'min_size', 'take_off', 'leads', 'lead_in', 'lead_out', 'feed', 'view']) assert.ok(p[w], `the word ${w}`);
  assert.deepEqual(p.rotation.enum, ['free', '0-180', 'none']);
  assert.deepEqual(p.rotation_step.enum, [90, 45, 30, 15]);
  assert.deepEqual(p.machine.enum, ['plasma', 'laser']);
  assert.match(t.description, /one per material and thickness/);
  assert.match(t.description, /not set up/);
  assert.match(SERVER_INSTRUCTIONS, /Cutting \(CUT\): the cut tool/);
});
// --- end 0.116.0 c116n ---
test('c117s: the simulation tool takes the other study types, a solid study\'s setup and its results', async () => {
  const p = TOOLS.find((t) => t.name === 'simulation').inputSchema.properties;
  for (const a of ['add_pressure', 'add_thermal', 'set_mesh', 'set_contact', 'add_preserve', 'add_obstacle', 'add_symmetry', 'set_study', 'probe', 'compare', 'export_shape']) assert.ok(p.action.enum.includes(a), a);
  assert.deepEqual(p.type.enum, ['static', 'modal', 'thermal', 'thermal_stress', 'buckling', 'shape']);
  assert.deepEqual(p.model.enum, ['frame', 'solid']);
  for (const k of ['faces', 'bodies', 'psi', 'thermal', 'temperature_f', 'film', 'ambient_f', 'btu_hr', 'emissivity', 'radial', 'axial', 'tangential', 'size', 'curvature', 'local_size', 'contact', 'distance', 'plane', 'modes', 'free', 'ref_f', 'target', 'iterations', 'mode', 'animate', 'threshold', 'point', 'studies']) assert.ok(p[k], k);
  assert.ok(p.kind.enum.includes('pin') && p.kind.enum.includes('frictionless') && p.direction.enum.includes('normal'));
  assert.ok(['temperature', 'heat_flux', 'modes', 'shape'].every((r) => p.result.enum.includes(r)));
  assert.match(SERVER_INSTRUCTIONS, /Other studies \(SIMULATION, c117s\): new_study takes type/);
  const { studyTypeOf, SIM117_ACTIONS } = await import('../src/automation/sim117.js');
  assert.equal(studyTypeOf('thermal_stress'), 'thermalStress');
  assert.equal(studyTypeOf('Structural Buckling'), 'buckling');
  assert.equal(studyTypeOf(undefined), 'static');
  assert.throws(() => studyTypeOf('fatigue'), /type: one of static, modal, thermal, thermal_stress, buckling, shape/);
  assert.ok(SIM117_ACTIONS.every((a) => p.action.enum.includes(a)));
});

// --- 0.113.0 c117g --- generative design through the simulation tool
test('c117g: the simulation tool makes and runs a generative study (gen_* actions and their words)', async () => {
  const { GEN117_ACTIONS } = await import('../src/automation/gen117.js');
  const p = TOOLS.find((t) => t.name === 'simulation').inputSchema.properties;
  for (const a of GEN117_ACTIONS) assert.ok(p.action.enum.includes(a), a);
  assert.deepEqual(GEN117_ACTIONS, ['gen_state', 'gen_open', 'gen_new_study', 'gen_set', 'gen_case', 'gen_add_constraint', 'gen_add_load', 'gen_remove', 'gen_generate', 'gen_outcomes', 'gen_export']);
  for (const w of ['preserve', 'obstacles', 'obstacle_offset', 'starting_shape', 'objective', 'safety_factor', 'mass_lb', 'displacement_in', 'materials', 'methods', 'resolution', 'case', 'new', 'gravity', 'load', 'moment_inlb', 'axis', 'outcome', 'step', 'as']) assert.ok(p[w], w);
});

// ───────────────────────────── 0.113.0 c118f: surface bodies, the SURFACE tab and the analyses ─────────────────────────────
test('0.113.0 (c118f) add_feature words for the SURFACE steps match their dialogs; surface_analysis is a tool with its actions', () => {
  for (const w of ['surf.extrude', 'surf.revolve', 'surf.sweep', 'surf.loft', 'surf.patch', 'surf.ruled', 'surf.offset', 'surf.boundaryFill', 'surf.trim', 'surf.untrim', 'surf.extend', 'surf.stitch', 'surf.unstitch', 'surf.reverseNormal', 'surf.deleteFace', 'surf.flat', 'kind "surface"', 'surface_analysis']) {
    assert.ok(SERVER_INSTRUCTIONS.includes(w), `the instructions name ${w}`);
  }
  const cmds = fs.readFileSync(fileURLToPath(new URL('../src/surface/commands.js', import.meta.url)), 'utf8');
  for (const id of ['profiles', 'chain', 'mode', 'd1', 'd2', 'flip', 'dirRef', 'op', 'axis', 'angle1', 'angle2', 'path', 'orientation', 'sections', 'rails', 'closed', 'ruled', 'boundary', 'continuity', 'edges', 'type2', 'd', 'angle', 'alternate', 'faces', 'tools', 'all', 'removeTools', 'tool', 'remove', 'loop', 'extend', 'extType', 'bodies', 'tol', 'solid', 'pick', 'each', 'heal', 'body', 'plane', 'dx', 'dy']) {
    assert.match(cmds, new RegExp(`d\\.(dropdown|selection|value|check)\\('${id}'`), `surface input ${id}`);
  }
  const t = TOOLS.find((x) => x.name === 'surface_analysis');
  assert.deepEqual(t.inputSchema.properties.action.enum, ['list', 'add', 'edit', 'show', 'hide', 'delete']);
  assert.deepEqual(t.inputSchema.properties.type.enum, ['zebra', 'curvature', 'comb', 'draft', 'iso', 'min_radius']);
  for (const o of ['direction', 'density', 'lock', 'kind', 'radius', 'scale', 'angle', 'pull', 'u', 'v']) assert.ok(t.inputSchema.properties.options.properties[o], `option ${o}`);
  // the tool is a method of AlmostCAD's Automation (added by src/surface/automation.js)
  const auto = fs.readFileSync(fileURLToPath(new URL('../src/surface/automation.js', import.meta.url)), 'utf8');
  assert.match(auto, /Automation\.prototype\.surface_analysis = async function/);
  // a surface body's summary gives its area, not a volume
  const api = fs.readFileSync(fileURLToPath(new URL('../src/automation/api.js', import.meta.url)), 'utf8');
  assert.match(api, /mp\.surface \? \{ surface: true, area_in2: r6\(mp\.area\) \}/);
});

// --- 0.113.0 c119t --- the form tool (FORM mode through the AI control)
test('0.113.0 c119t the form tool: create / edit / get, the primitives, the edits, symmetry and accuracy in its schema', () => {
  const t = TOOLS.find((x) => x.name === 'form');
  assert.ok(t, 'the form tool is listed');
  const p = t.inputSchema.properties;
  assert.deepEqual(p.action.enum, ['create', 'edit', 'get']);
  assert.deepEqual(p.primitive.enum, ['box', 'plane', 'cylinder', 'sphere', 'torus', 'quadball']);
  assert.deepEqual(p.symmetry.enum, ['none', 'mirror', 'circular']);
  assert.deepEqual(p.accuracy.enum, ['standard', 'fine', 'finest']);
  for (const k of ['feature', 'name', 'size', 'faces', 'plane', 'center', 'mirror', 'edits', 'keep_on_error']) assert.ok(p[k], k);
  for (const op of ['move', 'turn', 'scale', 'crease', 'uncrease', 'insert_edge', 'subdivide', 'extrude', 'fill_hole', 'bridge', 'weld', 'unweld', 'bevel', 'slide', 'flatten', 'thicken', 'freeze', 'unfreeze', 'delete', 'interpolate', 'make_uniform', 'make_quads', 'repair', 'symmetry']) assert.match(t.description, new RegExp(`"op": "${op}"|"${op}"`), op);
  const src = fs.readFileSync(new URL('../src/automation/form.js', import.meta.url), 'utf8');
  assert.match(src, /Automation\.prototype\.form = async function/);
  assert.match(fs.readFileSync(new URL('../src/automation/api.js', import.meta.url), 'utf8'), /if \(app\.mode === 'form'\) fail\(/);
});
// --- end 0.113.0 c119t ---

// --- 0.116.0 m116 --- the round 5-7 merge: simulation's promote_mesh; generative's mesh export now real; the form's open
// form a surface body; one description per tool and no key twice across the three branches' words
test('0.116.0 (m116) the simulation tool promotes a shape to a mesh body; gen_export mesh is a real mesh body; form says an open form becomes a surface', async () => {
  const sim = TOOLS.find((t) => t.name === 'simulation');
  assert.ok(sim.inputSchema.properties.action.enum.includes('promote_mesh'));
  assert.match(sim.description, /"promote_mesh" \(name\): the optimized shape at the threshold shown put in the design as a mesh body/);
  assert.match(sim.description, /mesh \(a mesh body: Convert Mesh makes it a solid\)/);
  assert.ok(!/where the build has them/.test(sim.description));
  assert.match(sim.inputSchema.properties.name.description, /promote_mesh/);
  assert.match(SERVER_INSTRUCTIONS, /promote_mesh \(the shape a mesh body of the design\)/);
  const { SIM117_ACTIONS } = await import('../src/automation/sim117.js');
  assert.ok(SIM117_ACTIONS.includes('promote_mesh'));
  const form = TOOLS.find((t) => t.name === 'form');
  assert.match(form.description, /A form with open edges becomes a surface body/);
  assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length);
  for (const n of ['simulation', 'form', 'surface_analysis']) assert.equal(TOOLS.filter((t) => t.name === n).length, 1, `${n} once`);
});

// --- c120m --- the MESH tools (add_feature words in the instructions) and the print tool
test('c120m: the MESH tools are taught; the print tool and its actions', async () => {
  const { TOOLS: T, SERVER_INSTRUCTIONS: SI } = await import('../src/automation/tools.js');
  for (const c of ['mesh.repair', 'mesh.groups', 'mesh.remesh', 'mesh.reduce', 'mesh.planeCut', 'mesh.eraseFill', 'mesh.smooth', 'mesh.shell', 'mesh.close', 'mesh.reverse', 'mesh.separate', 'mesh.combine']) assert.ok(SI.includes(c), c);
  for (const w of ['stitchTol', 'piecePct', 'maxHole', 'keepSharp', 'cutType', 'pinDia', 'pinDepth', 'pinGap', 'hole_points', 'holeDia', 'method faceted (default) or prismatic', 'groupAngle']) assert.ok(SI.includes(w), w);
  const pr = T.find((x) => x.name === 'print');
  const { PRINT_ACTIONS } = await import('../src/print/ai.js');
  assert.deepEqual(pr.inputSchema.properties.action.enum, PRINT_ACTIONS);
  for (const a of PRINT_ACTIONS.filter((x) => x !== 'state')) assert.ok(pr.description.includes(`"${a}"`) || pr.description.includes(`${a} `) || pr.description.includes(`"${a.split('_')[0]}`), a);
  for (const k of ['prefer', 'angles', 'plate_only', 'rotation_step', 'pins', 'pin_diameter', 'path']) assert.ok(pr.inputSchema.properties[k], k);
  assert.match(SI, /PRINT_START \/ PRINT_END/);
});

// --- c121c --- the MANUFACTURE workspace's tool
test('cam: one tool for MANUFACTURE - setups, tools, operations, generate, simulate, post, setup sheet', async () => {
  const { TOOLS } = await import('../src/automation/tools.js');
  const { CAM_ACTIONS } = await import('../src/cam/ai.js');
  const { OP_TYPES } = await import('../src/cam/doc.js');
  const t = TOOLS.find((x) => x.name === 'cam');
  assert.ok(t, 'the cam tool');
  assert.deepEqual(t.inputSchema.properties.action.enum, CAM_ACTIONS);
  for (const w of ['create_setup', 'add_operation', 'generate', 'simulate', 'post', 'setup_sheet', 'fields', 'save_tool']) assert.ok(CAM_ACTIONS.includes(w), w);
  for (const ty of OP_TYPES) assert.ok(t.description.includes(ty), `the description names ${ty}`);
  for (const p of ['setup', 'operation', 'type', 'tool', 'params', 'faces', 'edges', 'heights', 'feeds', 'coolant', 'post', 'save_with_errors', 'path', 'wcs', 'stock', 'model', 'fixtures', 'placement']) assert.ok(t.inputSchema.properties[p], p);
  // (c121c fix round) inches only: no units to pick; the gouge check and the refused numbers are in the words
  assert.ok(!t.inputSchema.properties.units, 'no units: the programs are in inches');
  for (const w of ['gouge', 'save_with_errors', 'errors', 'G33.1']) assert.ok(t.description.includes(w), w);
  const { Automation } = await import('../src/automation/api.js').catch(() => ({}));
  if (Automation) assert.equal(typeof Automation.prototype.cam, 'function');
});
// --- end c121c ---
