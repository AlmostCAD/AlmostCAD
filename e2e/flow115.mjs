// flow115 (0.108.0): DESIGN's sketch drawing cue as a person sees it: a Line drawn level (red: tint, run-on, symbol, the Length and
// Angle boxes on the dimension and the arc), plumb (green), free (no colour), perpendicular to the line before (its symbol), a
// typed length and a typed angle below the X axis, Esc; 3-Point Rectangle's first edge; Sketch Dimension's live preview.
// E2E_THEME=light runs it in the light theme; SHOTS=<dir> writes pictures there.
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';
const h = await launch();
const { page } = h;
const S = steps(page);
const shotDir = process.env.SHOTS;
const pic = async (name) => { if (shotDir) await page.screenshot({ path: `${shotDir}/${name}-${process.env.E2E_THEME || 'dark'}.png`, timeout: 120000 }); };
const RED = 0xe0533f, GREEN = 0x3aa655;
try {
  const move = async (p) => { const s = await S.scr(p); await page.mouse.move(s.x, s.y, { steps: 3 }); await page.waitForTimeout(180); };
  const cue = () => page.evaluate(() => {
    const ed = window.jdcad.sketch, c = ed?.tool?.cue;
    const hud = document.querySelector('.hud');
    const boxes = hud ? [...hud.querySelectorAll('input')].map((i) => { const r = i.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, kind: i.dataset.kind, v: i.value }; }) : [];
    const pg = ed?.vp.dom.getBoundingClientRect();
    const col = (g) => g.children.filter((o) => o.material?.color).map((o) => o.material.color.getHex());
    const run = c?.lines.find((l) => l.role === 'run');
    const toS = (p) => { const s = ed.scr(p); return { x: s.x + pg.left, y: s.y + pg.top }; };
    return {
      has: !!c, tint: c?.tint || null, glyph: c?.glyph?.kind || null, run: !!run, lines: c ? c.lines.map((l) => l.role) : [],
      runEnd: run ? toS(run.pts[1]) : null, view: ed?.viewBoxUV(), glyphEls: [...document.querySelectorAll('.cue-glyph')].map((e) => e.dataset.kind),
      onCue: !!hud?.classList.contains('on-cue'), boxes, lenAt: c?.length ? toS(c.length.at) : null, angAt: c?.angle ? toS(c.angle.at) : null,
      angle: c?.angle ? { v: c.angle.value, side: c.angle.side } : null, cueColors: col(ed.cueGroup), groupColors: col(ed.group), hasTool: !!ed.tool,
      cueChildren: ed.cueGroup.children.length,
    };
  });

  await S.run('sketch.create'); await page.waitForTimeout(250);
  await S.click([4, 3, 0]); await page.waitForTimeout(600);

  // ---- Line: level
  await S.run('sk.line');
  await S.click([-6, -2, 0]);
  await move([0, -2.12, 0]);
  let c = await cue();
  h.check(c.has && c.tint === '#e0533f', `level: the line takes the red (${c.tint})`);
  h.check(c.run && c.cueColors.includes(RED), 'level: a red run-on line is drawn');
  const vb = c.view;
  h.check(c.runEnd && c.runEnd.x > 1500, `level: the run-on reaches the canvas's edge (x ${Math.round(c.runEnd?.x)})`);
  h.check(c.glyph === 'horizontal' && c.glyphEls.includes('horizontal'), 'level: the Horizontal symbol sits beside it');
  h.check(c.onCue && c.boxes.length === 2, 'level: Length and Angle boxes are on the cue');
  h.check(c.lenAt && Math.hypot(c.boxes[0].x - c.lenAt.x, c.boxes[0].y - c.lenAt.y) < 3, 'level: the Length box is centred on the dimension');
  h.check(c.angAt && Math.hypot(c.boxes[1].x - c.angAt.x, c.boxes[1].y - c.angAt.y) < 3, 'level: the Angle box is centred on the angle spot');
  h.check(c.boxes[1].v === '0 deg', `level: the angle reads 0 (${c.boxes[1].v})`);
  h.check(c.groupColors.includes(RED), 'level: the rubber band is drawn red');
  await pic('line-level');

  // ---- plumb
  await move([-6.1, 4, 0]);
  c = await cue();
  h.check(c.tint === '#3aa655' && c.glyph === 'vertical' && c.run && c.cueColors.includes(GREEN), `plumb: green, run-on, Vertical symbol (${c.tint} ${c.glyph})`);
  h.check(c.boxes[1]?.v === '90 deg', `plumb: the angle reads 90 (${c.boxes[1]?.v})`);
  await pic('line-plumb');

  // ---- free
  await move([-1, 3, 0]);
  c = await cue();
  h.check(c.has && !c.tint && !c.run && !c.glyph, 'free: no tint, no run-on, no symbol');
  h.check(!c.cueColors.includes(RED) && !c.cueColors.includes(GREEN) && !c.groupColors.includes(RED) && !c.groupColors.includes(GREEN), 'free: nothing red or green');
  h.check(c.onCue && c.boxes.length === 2 && c.angle && c.angle.v > 0, 'free: the boxes still sit on the dimension and the arc');
  await pic('line-free');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  c = await cue();
  h.check(!c.hasTool && c.cueChildren === 0 && c.glyphEls.length === 0 && c.boxes.length === 0, 'Esc: the cue, symbol and boxes are gone');

  // ---- perpendicular to the line before
  await S.run('sk.line');
  await S.click([-8, -6, 0]); await S.click([-4, -3, 0]);
  await move([-5.52, -1.02, 0]); // from (-4,-3) the perpendicular to (4,3) runs (-1.5, 2): (-5.5, -1)
  c = await cue();
  h.check(c.glyph === 'perpendicular' && c.glyphEls.includes('perpendicular') && !c.tint, `perpendicular: its symbol, no colour (${c.glyph}, ${c.tint})`);
  await pic('line-perp');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);

  // ---- a typed length and a typed angle below the X axis
  await S.run('sk.line');
  await S.click([2, -7, 0]);
  await move([6, -9, 0]);
  await page.keyboard.type('3'); await page.waitForTimeout(100);
  await page.keyboard.press('Tab'); await page.waitForTimeout(80);
  await page.keyboard.type('30'); await page.waitForTimeout(250);
  const typed = await page.evaluate(() => { const t = window.jdcad.sketch.tool; return { uv: t.cur.uv, a: t.anchor, side: t.side }; });
  const ex = Math.cos(Math.PI / 6) * 3, ey = -Math.sin(Math.PI / 6) * 3;
  h.check(Math.abs(typed.uv[0] - typed.a[0] - ex) < 1e-6 && Math.abs(typed.uv[1] - typed.a[1] - ey) < 1e-6, `typed 3 at 30 with the pointer below: the line goes below the X axis (${typed.uv.map((x) => x.toFixed(3))})`);
  c = await cue();
  h.check(c.boxes.length === 2 && c.boxes[0].v.startsWith('3') && c.boxes[1].v === '30', `typed: the boxes hold what was typed (${c.boxes.map((b) => b.v)})`);
  await pic('line-typed');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  const made = await page.evaluate(() => { const ed = window.jdcad.sketch; const ls = Object.values(ed.sk.ents).filter((e) => e.t === 'line'); const l = ls[ls.length - 1]; const p1 = ed.sk.ents[l.p1], p2 = ed.sk.ents[l.p2]; return { p1: [p1.x, p1.y], p2: [p2.x, p2.y], dims: ed.sk.dims.map((d) => d.t) }; });
  h.check(made.p2[1] < made.p1[1] - 1.4 && Math.abs(Math.hypot(made.p2[0] - made.p1[0], made.p2[1] - made.p1[1]) - 3) < 1e-6, 'typed: the line was made below the start, 3 long');
  // typed exactly 0: level constraint
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await S.run('sk.line');
  await S.click([-8, -9, 0]);
  await move([-4, -10, 0]);
  await page.keyboard.type('2'); await page.keyboard.press('Tab'); await page.keyboard.type('0'); await page.waitForTimeout(200);
  c = await cue();
  h.check(c.tint === '#e0533f' && c.glyph === 'horizontal', 'typed 0 degrees: level, red');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  h.check(await page.evaluate(() => window.jdcad.sketch.sk.cons.some((k) => k.t === 'horizontal')), 'typed 0 degrees: the Horizontal constraint is made');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);

  // ---- 3-Point Rectangle's first edge
  await S.run('sk.rect3');
  await S.click([-12, 6, 0]);
  await move([-6, 6.1, 0]);
  c = await cue();
  h.check(c.tint === '#e0533f' && c.glyph === 'horizontal' && c.run && c.boxes.length === 0, '3-Point Rectangle: the first edge level is red, with the symbol, and no boxes');
  await pic('rect3-level');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  // 2-Point Rectangle: no colours
  await S.run('sk.rect');
  await S.click([8, 5, 0]);
  await move([12, 8, 0]);
  c = await cue();
  h.check(!c.has && !c.cueColors.length && !c.groupColors.includes(RED) && !c.groupColors.includes(GREEN), '2-Point Rectangle: no cue, no red or green');
  h.check(c.boxes.length === 2 && !c.onCue, '2-Point Rectangle: Width and Height stay by the pointer');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);

  // ---- Sketch Dimension: a live preview
  await S.run('sk.line');
  await S.click([8, -8, 0]); await S.click([12, -6, 0]); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await S.run('sk.dim');
  await S.click([8, -8, 0]); await S.click([12, -6, 0]);
  await move([10, -3, 0]);
  const dimInfo = () => page.evaluate(() => { const ed = window.jdcad.sketch; return { t: ed.tool.pending?.t, colors: ed.group.children.filter((o) => o.material?.color).map((o) => o.material.color.getHex()), dim: ed.colors.dim, word: !!document.querySelector('.dimlbl.cue-word[data-role="preview"]') }; });
  let d = await dimInfo();
  h.check(d.t === 'hdistance' && d.colors.includes(RED) && d.word, `Sketch Dimension: a horizontal dimension is previewed red (${d.t})`);
  await pic('dim-horizontal');
  await move([15, -7, 0]);
  d = await dimInfo();
  h.check(d.t === 'vdistance' && d.colors.includes(GREEN) && !d.colors.includes(RED), `Sketch Dimension: a vertical dimension is previewed green (${d.t})`);
  await pic('dim-vertical');
  await move([11, -9.6, 0]); await move([9, -5, 0]);
  await move([8.2, -7.0, 0]); // inside both ranges: an aligned one
  d = await dimInfo();
  h.check(d.t === 'distance' && d.colors.includes(d.dim) && !d.colors.includes(RED) && !d.colors.includes(GREEN), `Sketch Dimension: any other is in the dimension colour (${d.t})`);
  await pic('dim-aligned');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  h.check(await page.evaluate(() => !document.querySelector('.dimlbl.cue-word')), 'Sketch Dimension: Esc takes the preview away');

  h.check(h.logs.filter((l) => !/Electron Security/.test(l)).length === 0, `no console errors ${JSON.stringify(h.logs.slice(0, 3))}`);
} catch (e) { console.log('ERR', e.stack); process.exitCode = 1; }
await h.close();
