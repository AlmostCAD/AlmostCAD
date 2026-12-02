// src/jdtakeoff/engine/legend.js: the legend's symbols read as templates from a SYMBOL | DESCRIPTION table, and every
// place one is drawn on a plan found by its lines - smaller, turned, mirrored, with a duct through it and its letters
// beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readLegend, findSymbols } from '../src/jdtakeoff/engine/legend.js';
import { pageTables } from '../src/jdtakeoff/engine/grid.js';
import { buildWords } from '../src/jdtakeoff/engine/words.js';

/** A page builder: lines (each its own path) and words as glyphs the word builder reads. */
function pageOf(view = [0, 0, 1000, 800]) {
  const pg = { view, paths: [], segs: [], curves: [], glyphs: [], images: [], fonts: {} };
  const line = (x1, y1, x2, y2, { w = 0.84, color = '#000000' } = {}) => {
    const pi = pg.paths.length;
    pg.paths.push({ s: pg.segs.length, n: 1, c0: pg.curves.length, nc: 0, closed: false, paint: 's', w, color, fill: null, dash: null, oc: null });
    pg.segs.push({ x1, y1, x2, y2, p: pi });
  };
  const poly = (pts, opts) => { for (let i = 0; i + 1 < pts.length; i++) line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], opts); };
  const circle = (cx, cy, r, { w = 0.84 } = {}) => {
    const pi = pg.paths.length;
    pg.paths.push({ s: pg.segs.length, n: 0, c0: pg.curves.length, nc: 4, closed: true, paint: 's', w, color: '#000000', fill: null, dash: null, oc: null });
    const k = 0.5523 * r;
    pg.curves.push({ q: [cx + r, cy, cx + r, cy + k, cx + k, cy + r, cx, cy + r], p: pi }, { q: [cx, cy + r, cx - k, cy + r, cx - r, cy + k, cx - r, cy], p: pi }, { q: [cx - r, cy, cx - r, cy - k, cx - k, cy - r, cx, cy - r], p: pi }, { q: [cx, cy - r, cx + k, cy - r, cx + r, cy - k, cx + r, cy], p: pi });
  };
  const text = (t, x, y, size = 8) => { let ax = x; for (const ch of t) { pg.glyphs.push({ c: ch.charCodeAt(0), f: 'F1', u: ch, ch, x: ax, y, dx: 1, dy: 0, size, adv: size * 0.6, sp: false, oc: null }); ax += size * 0.6; } };
  const page = () => { const { words, lines } = buildWords(pg.glyphs); return { n: 1, pg, words, lines, sheet: { kind: 'legend', views: [] } }; };
  return { pg, line, poly, circle, text, page };
}

/** A fire damper the way a legend draws it: a duct (two long thin walls) with the damper's stem across and a triangle, FD beside. */
function damperAt(b, x, y, s = 1, { duct = true, letters = true, stemLen = 40, turn = 0 } = {}) {
  const R = (px, py) => { const c = Math.cos(turn), sn = Math.sin(turn); return [x + (px * c - py * sn) * s, y + (px * sn + py * c) * s]; };
  const L = (p, q, opts) => b.line(...R(...p), ...R(...q), opts);
  if (duct) { L([-30, -12], [30, -12], { w: 0.24 }); L([-30, 12], [30, 12], { w: 0.24 }); }
  L([0, -stemLen / 2], [0, stemLen / 2]); // the stem
  L([-4, stemLen / 2], [4, stemLen / 2]); L([4, stemLen / 2], [0, stemLen / 2 + 7]); L([0, stemLen / 2 + 7], [-4, stemLen / 2]); // the triangle
  if (letters) { const [tx, ty] = R(6, stemLen / 2 + 2); b.text('FD', tx, ty, 8 * s); }
}

/** The legend sheet: a ruled table SYMBOL | DESCRIPTION with two entries (a fire damper, a thermostat). */
function legendPage() {
  const b = pageOf();
  // the table's rules: a box 100..400 x 500..700, a column line at 220, a head row line at 680
  b.poly([[100, 500], [400, 500], [400, 700], [100, 700], [100, 500]], { w: 0.5 });
  b.line(220, 500, 220, 700, { w: 0.5 });
  b.line(100, 680, 400, 680, { w: 0.5 });
  b.text('SYMBOL', 130, 686); b.text('DESCRIPTION', 250, 686);
  // entry 1: the fire damper, drawn large, in a duct (its drawing centred on its description's line)
  damperAt(b, 160, 628);
  b.text('DUCTWORK - FIRE DAMPER', 230, 640);
  // entry 2: a thermostat: a circle with T in it, a dashed line off it
  b.circle(160, 560, 9);
  b.text('T', 157, 557);
  for (let i = 0; i < 6; i++) b.line(170 + i * 6, 560, 173 + i * 6, 560, { w: 0.48 });
  b.text('THERMOSTAT', 230, 560);
  return b.page();
}

test('readLegend: the entries, their drawings (not the table\'s rules) and their letters', () => {
  const page = legendPage();
  const legend = readLegend(page, { tables: pageTables(page.pg) });
  assert.deepEqual(legend.map((e) => e.name), ['DUCTWORK - FIRE DAMPER', 'THERMOSTAT']);
  const fd = legend[0];
  assert.deepEqual(fd.words, ['FD']);
  assert.ok(fd.items.length >= 6, `the damper's lines and the duct's (${fd.items.length})`);
  assert.ok(!fd.items.some((it) => it.l > 80), 'no table rule in it');
  const t = legend[1];
  assert.deepEqual(t.words, ['T']);
  assert.ok(t.items.some((it) => it.k === 'c'), 'the circle is curves');
});

test('findSymbols: fire dampers on a plan - drawn smaller, turned, mirrored, their stems as long as their ducts - found by the triangle and the letters', () => {
  const lp = legendPage();
  const legend = readLegend(lp, { tables: pageTables(lp.pg) });
  const b = pageOf([0, 0, 1200, 900]);
  // five dampers at 0.7 of the legend's size, ducts of the plan's own pen (1.2), stems of their ducts' widths
  const places = [[200, 200, 0], [400, 200, Math.PI / 2], [600, 200, Math.PI], [200, 500, Math.PI / 4], [800, 500, 0]];
  for (const [x, y, turn] of places) {
    damperAt(b, x, y, 0.7, { duct: false, stemLen: 30, turn });
    b.line(x - 40, y - 10, x + 40, y - 10, { w: 1.2 }); b.line(x - 40, y + 10, x + 40, y + 10, { w: 1.2 }); // the duct in the duct pen
  }
  // a triangle with no letters (an arrow head) and a lone FD word: neither is a damper
  b.line(900, 700, 908, 700); b.line(908, 700, 904, 707); b.line(904, 707, 900, 700);
  b.text('FD', 1000, 100);
  // two thermostats, and a plain circle
  for (const [x, y] of [[300, 700], [500, 700]]) { b.circle(x, y, 9); b.text('T', x - 3, y - 3); }
  b.circle(700, 700, 9);
  const page = b.page();
  const found = findSymbols(page, legend, { ductWidth: 1.2 });
  const fds = found.filter((f) => f.name === 'DUCTWORK - FIRE DAMPER');
  assert.equal(fds.length, 5, `five dampers (${fds.map((f) => `${f.at.map(Math.round)} ${f.hit}/${f.n}`).join('; ')})`);
  for (const [x, y] of places) assert.ok(fds.some((f) => Math.abs(f.at[0] - x) < 15 && Math.abs(f.at[1] - y) < 15), `one at ${x},${y}`);
  assert.ok(fds.every((f) => f.scale > 0.45 && f.scale < 0.8 && f.words.includes('FD')), 'at the plan\'s size, with their letters');
  const ts = found.filter((f) => f.name === 'THERMOSTAT');
  assert.equal(ts.length, 2, `two thermostats, not the plain circle (${ts.length})`);
  assert.ok(!found.some((f) => Math.abs(f.at[0] - 700) < 12 && Math.abs(f.at[1] - 700) < 12), 'the plain circle is nothing');
});

test('findSymbols: a region keeps the search to the view', () => {
  const lp = legendPage();
  const legend = readLegend(lp, { tables: pageTables(lp.pg) });
  const b = pageOf([0, 0, 1200, 900]);
  for (const [x, y] of [[300, 700], [900, 700]]) { b.circle(x, y, 9); b.text('T', x - 3, y - 3); }
  const page = b.page();
  assert.equal(findSymbols(page, legend, { region: [0, 0, 600, 900] }).length, 1);
  assert.equal(findSymbols(page, legend).length, 2);
});
