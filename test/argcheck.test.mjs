// (0.118.0 B8x) Every AI tool refuses an argument it does not know (src/automation/argcheck.js), from its own schema, in
// one place: Automation.call and the MCP bridge. A key spelled wrong used to be dropped and the call answered "ok" with
// nothing done (edit_sketch {add_geometry: [...]}). The keys a handler takes that its schema does not list are named in
// ALSO_ACCEPTED; every literal tool call the unit tests and e2e flows make still passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TOOLS } from '../src/automation/tools.js';
import { TAKEOFF_TOOLS } from '../src/automation/takeoff-tools.js';
import { PDF_TOOLS } from '../src/automation/pdf-tools.js';
import { unknownArgs, ALSO_ACCEPTED, NESTED_ALSO } from '../src/automation/argcheck.js';

const T = (n) => TOOLS.find((t) => t.name === n);

test('a key the tool does not take is refused, with what it takes and the key it most likely meant', () => {
  const r = unknownArgs(T('edit_sketch'), { sketch: 'Sketch1', add_geometry: [{ type: 'point', at: [1, 1] }] });
  assert.match(r, /^edit_sketch: unknown argument "add_geometry" \(did you mean "geometry"\?\)/);
  assert.match(r, /Nothing was done/);
  for (const k of Object.keys(T('edit_sketch').inputSchema.properties)) assert.ok(r.includes(k), `it lists ${k}`);
  assert.ok(!/\.$/.test(r), 'no full stop at the end');
  // a slip of a letter or two
  assert.match(unknownArgs(T('add_feature'), { comand: 'extrude', inputs: {} }), /"comand" \(did you mean "command"\?\)/);
  // nothing near: no guess
  assert.match(unknownArgs(T('get_body'), { body: 'Body1', zzz: 1 }), /unknown argument "zzz"\. Nothing/);
  // two at once
  assert.match(unknownArgs(T('component'), { action: 'paste_new', componant: 'Nut:1', moves: [0, 1, 0] }), /unknown arguments "componant" \(did you mean "component"\?\), "moves" \(did you mean "move"\?\)/);
  // a tool of no arguments
  assert.match(unknownArgs(T('get_state'), { detail: true }), /get_state takes no arguments/);
});

test('known keys pass, and so do the ones a handler takes that its schema does not list', () => {
  assert.equal(unknownArgs(T('edit_sketch'), { sketch: 'Sketch1', geometry: [] }), null);
  assert.equal(unknownArgs(T('get_state'), {}), null);
  assert.equal(unknownArgs(T('shop'), { action: 'state', id: 'brake' }), null);
  assert.equal(unknownArgs(T('scene_settings'), { aperture: 4 }), null);
  assert.equal(unknownArgs(T('drawing_sheet'), { action: 'read_spec', path: 'x.pdf', bytes: new Uint8Array(1) }), null);
  assert.equal(unknownArgs(T('export'), { format: 'flat_dxf', align: false }), null, 'export lists align now');
  assert.equal(unknownArgs(null, { anything: 1 }), null, 'no tool: nothing to check against');
});

test('ALSO_ACCEPTED names real tools and keys their schemas do not already list', () => {
  for (const [name, keys] of Object.entries(ALSO_ACCEPTED)) {
    const t = T(name);
    assert.ok(t, `${name} is a tool`);
    for (const k of keys) assert.ok(!Object.hasOwn(t.inputSchema.properties, k), `${name}.${k} is not in its schema already`);
  }
});

test('AlmostTakeoff\'s and AlmostPDF\'s tools refuse an unknown key too (the bridge checks every tool)', () => {
  const tk = TAKEOFF_TOOLS.find((t) => t.name === 'almosttakeoff'), pdf = PDF_TOOLS.find((t) => t.name === 'almostpdf');
  assert.equal(unknownArgs(tk, { action: 'status' }), null);
  assert.match(unknownArgs(tk, { action: 'status', pages: [1] }), /almosttakeoff: unknown argument "pages"/);
  assert.match(unknownArgs(pdf, { action: 'open', paths: 'x' }), /unknown argument "paths" \(did you mean "path"\?\)/);
  const src = fs.readFileSync('src/automation/bridge.js', 'utf8');
  assert.match(src, /unknownArgs\(TOOL_BY_NAME\.get\(name\)/, 'the bridge checks before it forwards a call');
  assert.match(fs.readFileSync('src/automation/api.js', 'utf8'), /unknownArgs\(TOOL_BY_NAME\.get\(entry\.method\), params\)/, 'and Automation.call');
});

// ---------------------------------------------------------------- every literal call in test/ and e2e/
/** The text of the balanced {...} starting at s[i] (strings, templates and comments skipped), or null. */
function objectAt(s, i) {
  let d = 0;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (c === '"' || c === '\'' || c === '`') { for (k++; k < s.length && s[k] !== c; k++) if (s[k] === '\\') k++; continue; }
    if (c === '/' && s[k + 1] === '/') { k = s.indexOf('\n', k); if (k < 0) return null; continue; }
    if (c === '/' && s[k + 1] === '*') { k = s.indexOf('*/', k) + 1; if (k <= 0) return null; continue; }
    if (c === '{' || c === '[' || c === '(') d++;
    else if (c === '}' || c === ']' || c === ')') { d--; if (!d) return s.slice(i, k + 1); }
  }
  return null;
}
/** The top-level pieces of a literal's text between its brackets, split at its commas. */
function piecesOf(lit) {
  const body = lit.slice(1, -1);
  let d = 0, start = 0;
  const parts = [];
  for (let k = 0; k < body.length; k++) {
    const c = body[k];
    if (c === '"' || c === '\'' || c === '`') { for (k++; k < body.length && body[k] !== c; k++) if (body[k] === '\\') k++; continue; }
    if (c === '/' && body[k + 1] === '/') { const e = body.indexOf('\n', k); k = e < 0 ? body.length : e; continue; }
    if (c === '/' && body[k + 1] === '*') { k = body.indexOf('*/', k) + 1; continue; }
    if ('{[('.includes(c)) d++;
    else if ('}])'.includes(c)) d--;
    else if (c === ',' && !d) { parts.push(body.slice(start, k)); start = k + 1; }
  }
  parts.push(body.slice(start));
  return parts.map((p) => p.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').trim()).filter(Boolean);
}
/** The top-level keys of an object literal's text (spreads and computed keys left out). */
function keysOf(obj) {
  return Object.keys(skeletonOf(obj));
}
/**
 * (0.118.1 B9) An object literal's text as an object of its keys: a value that is an object or array literal itself
 * kept (its keys, its items), anything else true - for the nested key check (argcheck.js reads inside them).
 */
function skeletonOf(lit) {
  const t = lit.trim();
  if (t.startsWith('[')) return piecesOf(t).map((p) => (p.startsWith('{') || p.startsWith('[') ? skeletonOf(p) : true));
  if (!t.startsWith('{')) return true;
  const out = {};
  for (const p of piecesOf(t)) {
    if (p.startsWith('...') || p.startsWith('[')) continue;
    const m = /^(?:'([^']*)'|"([^"]*)"|([A-Za-z_$][\w$]*))\s*(:|$)/.exec(p);
    if (!m) continue;
    const v = m[4] === ':' ? p.slice(m[0].length).trim() : '';
    out[m[1] ?? m[2] ?? m[3]] = /^[{[]/.test(v) && /[}\]]$/.test(v) ? skeletonOf(v) : true;
  }
  return out;
}

test('every literal tool call in test/ and e2e/ takes only keys its tool knows', () => {
  const tools = new Map(TOOLS.map((t) => [t.name, t]));
  const names = [...tools.keys()].sort((a, b) => b.length - a.length).join('|');
  // the helpers the suites call tools through: ok / call / fails / refused / tool / bad / callRaw / q, automation.call
  const re = new RegExp(`(?:(?<![\\w.$])(?:ok|call|fails|refused|tool|bad|callRaw|q)|automation\\.call)\\(\\s*(?:app,\\s*)?(['"])(${names})\\1\\s*,\\s*\\{`, 'g');
  let calls = 0;
  const wrong = [];
  for (const dir of ['test', 'e2e']) {
    for (const f of fs.readdirSync(dir).filter((x) => /\.m?js$/.test(x))) {
      const s = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const m of s.matchAll(re)) {
        const obj = objectAt(s, m.index + m[0].length - 1);
        if (!obj) continue;
        calls++;
        const args = skeletonOf(obj); // (0.118.1 B9) nested objects and list items too
        const why = unknownArgs(tools.get(m[2]), args);
        if (why) wrong.push(`${dir}/${f}:${s.slice(0, m.index).split('\n').length}: ${why.split('. Nothing')[0]}`);
      }
    }
  }
  assert.ok(calls > 1000, `the suites' tool calls were found (${calls})`);
  assert.deepEqual(wrong, [], 'calls with a key their tool does not take');
});

// ---------------------------------------------------------------- 0.118.1 B9: keys inside
test('a key spelled wrong inside a nested object or a list item the schema describes is refused, by its path', () => {
  // the 0.118.0 check was top level only: drawing_dimensions edit {index: 1, bogus: 1} answered changed: 1, nothing changed
  const r = unknownArgs(T('drawing_dimensions'), { action: 'edit', dims: [{ index: 1, bogus: 1 }] });
  assert.match(r, /^drawing_dimensions: unknown key "dims\[0\]\.bogus"\. Nothing was done\. dims\[\.\.\.\] takes: view, type, a, b/);
  assert.ok(!/\.$/.test(r), 'no full stop at the end');
  // an add's misspelled text_position, in the second item: its own index, and the key it most likely meant
  assert.match(unknownArgs(T('drawing_dimensions'), { action: 'add', dims: [{ view: 'TOP', a: [0, 0, 0], b: [1, 0, 0] }, { view: 'TOP', a: [0, 0, 0], b: [1, 0, 0], text_postion: 'above' }] }), /"dims\[1\]\.text_postion" \(did you mean "dims\[1\]\.text_position"\?\)/);
  // dims of indexes (precision / restore) are not objects: nothing to check inside
  assert.equal(unknownArgs(T('drawing_dimensions'), { action: 'restore', dims: [1, 2] }), null);
  // a sketch's geometry and constraints, a nested object (form size), two places at once
  assert.match(unknownArgs(T('create_sketch'), { plane: 'XY', geometry: [{ type: 'line', from: [0, 0], too: [1, 1] }] }), /"geometry\[0\]\.too" \(did you mean "geometry\[0\]\.to"\?\)/);
  assert.match(unknownArgs(T('form'), { action: 'create', primitive: 'box', size: { l: 1, wdth: 2 } }), /unknown key "size\.wdth"/);
  const two = unknownArgs(T('edit_sketch'), { sketch: 'Sketch1', constraints: [{ type: 'fix', ab: 'p' }], dimensions: [{ a: 'l', value: 1, valeu: 2 }] });
  assert.match(two, /unknown keys "constraints\[0\]\.ab".*"dimensions\[0\]\.valeu"/);
  assert.match(two, /constraints\[\.\.\.\] takes: type, a, b, line; dimensions\[\.\.\.\] takes: a, b, value, type/);
});

test('the keys a handler takes inside that its schema does not list pass (NESTED_ALSO), and a top-level slip is named first', () => {
  assert.equal(unknownArgs(T('create_sketch'), { plane: 'XY', geometry: [{ type: 'point', position: [1, 1] }, { type: 'line', from: [0, 0], to: [1, 0], horizontal: true, auto_constrain: false }], constraints: [{ type: 'fix', target: 'p' }] }), null);
  assert.equal(unknownArgs(T('motion'), { action: 'create', steps: [{ param: 'A', from: '0', to: '90' }] }), null);
  assert.equal(unknownArgs(T('takeoff'), { action: 'zones', zones: [{ id: 'z1', name: 'Z1', rooms: [101], makeupPct: 10 }] }), null);
  assert.equal(unknownArgs(T('display_settings'), { action: 'set', effects: { 'Ground Shadow': true } }), null, 'effects take the menu\'s own words');
  assert.match(unknownArgs(T('drawing_dimensions'), { actoin: 'edit', dims: [{ bogus: 1 }] }), /unknown argument "actoin"/);
  for (const [tool, places] of Object.entries(NESTED_ALSO)) {
    assert.ok(T(tool), `${tool} is a tool`);
    for (const [where, keys] of Object.entries(places)) {
      // the place is in the schema and describes keys there; the extra keys are not already among them
      let node = T(tool).inputSchema;
      for (const part of where.split('.')) { const k = part.replace(/\[\]$/, ''); node = node.properties[k]; if (part.endsWith('[]')) node = node.items; }
      assert.ok(node?.properties, `${tool} ${where} describes its keys`);
      if (keys !== '*') for (const k of keys) assert.ok(!Object.hasOwn(node.properties, k), `${tool} ${where}.${k} is not in its schema already`);
    }
  }
});

test('the suites\' literal calls are read inside too (skeletonOf keeps nested objects and list items)', () => {
  const sk = skeletonOf("{ action: 'edit', dims: [{ index: 1, bogus: x }, 3], drawing: name, ...more }");
  assert.deepEqual(sk, { action: true, dims: [{ index: true, bogus: true }, true], drawing: true });
  assert.match(unknownArgs(T('drawing_dimensions'), sk), /"dims\[0\]\.bogus"/);
});
