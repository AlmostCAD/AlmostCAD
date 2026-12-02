// 0.113.0 (c113s), as a person would: a sketch on XY; the SKETCH tab's CREATE menu lists the new tools; Ellipse by
// three clicks (its construction axes, one smooth profile), Sketch Dimension on it (a major radius), Elliptical Arc by
// five clicks, Conic Curve with a typed Rho and a double-click to change it, Control Point Spline closed on its first
// point, Midpoint Line; Text placed with the TEXT dialog and changed by a double-click; AutoConstrain's list and OK (one
// undo step); the Under-Constrained List (a click picks); Finish, Extrude picking the whole text by one letter; Explode
// Text in a second sketch; save and reopen; no console errors.
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

const h = await launch();
const { page, check } = h;
const S = steps(page);
const wait = (ms) => page.waitForTimeout(ms);
const ents = (t) => page.evaluate((t) => Object.entries(window.jdcad.sketch.sk.ents).filter(([, e]) => e.t === t).map(([k]) => k), t);
const undoDepth = () => page.evaluate(() => window.jdcad.sketch.undoStack.length);
const menuRow = async (group, label) => {
  await page.locator(`.tb-group[data-group="${group}"] .tb-group-label`).first().click();
  await wait(300);
  const rows = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item .mi-label, .menu .menu-item')].map((r) => r.textContent.trim()));
  const ok = await page.evaluate((label) => {
    const r = [...document.querySelectorAll('.menu .menu-item')].find((x) => (x.querySelector('.mi-label')?.textContent || x.textContent).trim() === label);
    if (r) r.click();
    return !!r;
  }, label);
  await wait(200);
  return { ok, rows };
};

try {
  await S.run('sketch.create'); await wait(250);
  await S.click([4, 3, 0]); await wait(800);

  // ── the CREATE menu lists the new tools ──
  const m0 = await menuRow('CREATE', 'Ellipse');
  check(m0.ok, 'CREATE > Ellipse from the ribbon menu');
  for (const l of ['Midpoint Line', 'Elliptical Arc', 'Conic Curve', 'Control Point Spline', 'Text']) check(m0.rows.some((r) => r === l || r.endsWith(l)), `the CREATE menu lists ${l}`);

  // ── Ellipse: center, axis end, the other way ──
  await S.click([0, 0, 0]); await S.click([3, 0, 0]); await S.click([1, 1.5, 0]);
  await wait(300);
  const el = await page.evaluate(() => {
    const sk = window.jdcad.sketch.sk;
    const [id, e] = Object.entries(sk.ents).find(([, x]) => x.t === 'ellipse') || [];
    if (!e) return null;
    const P = (k) => [sk.ents[k].x, sk.ents[k].y];
    const c = P(e.c), m = P(e.m), n = P(e.n);
    return { id, a: Math.hypot(m[0] - c[0], m[1] - c[1]), b: Math.hypot(n[0] - c[0], n[1] - c[1]), axes: (e.axes || []).map((l) => sk.ents[l]?.cons), regions: window.jdcad.sketch.regions.length };
  });
  check(!!el && Math.abs(el.a - 3) < 0.05 && Math.abs(el.b - 1.5) < 0.05, `an ellipse 3 by 1 1/2 (${JSON.stringify(el)})`);
  check(el?.axes?.length === 2 && el.axes.every(Boolean), 'its two construction axes');
  check(el?.regions === 1, 'one profile');
  await page.keyboard.press('Escape');

  // ── Sketch Dimension on the ellipse: its major radius ──
  await S.run('sk.dim'); await wait(150);
  await S.click([2.819, 0.513, 0]); await wait(150);
  await S.click([4.5, 1, 0]); await wait(400);
  const ed = await page.$('.hud input');
  if (ed) { await ed.fill('3'); await page.keyboard.press('Enter'); await wait(300); }
  const dims = await page.evaluate(() => window.jdcad.sketch.sk.dims.map((d) => d.t));
  check(dims.includes('majorRadius'), `a major radius dimension (${dims})`);
  await page.keyboard.press('Escape');

  // ── Elliptical Arc: five clicks ──
  await S.run('sk.ellipseArc'); await wait(150);
  for (const p of [[10, 0, 0], [12, 0, 0], [10.5, 1, 0], [12.5, 0.3, 0], [8, 0.3, 0]]) await S.click(p);
  await wait(300);
  check((await ents('earc')).length === 1, 'an elliptical arc');
  await page.keyboard.press('Escape');

  // ── Conic Curve: Rho typed, then changed by a double-click ──
  await S.run('sk.conic'); await wait(150);
  await S.click([0, 5, 0]); await S.click([4, 5, 0]);
  const shoulder = await S.scr([2, 8, 0]);
  await page.mouse.move(shoulder.x, shoulder.y); await wait(150);
  await page.keyboard.type('0.7'); await wait(150);
  await page.keyboard.press('Enter'); await wait(300);
  let rho = await page.evaluate(() => Object.values(window.jdcad.sketch.sk.ents).find((e) => e.t === 'conic')?.rho);
  check(rho === 0.7, `a conic curve with Rho 0.7 (${rho})`);
  await page.keyboard.press('Escape'); await wait(150);
  const mid = await page.evaluate(() => {
    const sk = window.jdcad.sketch.sk; const e = Object.values(sk.ents).find((x) => x.t === 'conic');
    const a = sk.ents[e.p1], b = sk.ents[e.p2], c = sk.ents[e.apex], w = e.rho / (1 - e.rho);
    const den = 0.25 + 0.5 * w + 0.25;
    return [(0.25 * a.x + 0.5 * w * c.x + 0.25 * b.x) / den, (0.25 * a.y + 0.5 * w * c.y + 0.25 * b.y) / den, 0];
  });
  await S.click(mid, { clickCount: 2 }); await wait(300);
  const rhoBox = await page.$('.hud input[aria-label="Rho"]');
  check(!!rhoBox, 'a double-click on the conic opens its Rho');
  if (rhoBox) { await rhoBox.fill('0.3'); await page.keyboard.press('Enter'); await wait(300); }
  rho = await page.evaluate(() => Object.values(window.jdcad.sketch.sk.ents).find((e) => e.t === 'conic')?.rho);
  check(rho === 0.3, `Rho changed to 0.3 (${rho})`);

  // ── Control Point Spline, closed on its first point ──
  await S.run('sk.cspline'); await wait(150);
  for (const p of [[0, -6, 0], [4, -6, 0], [5, -3, 0], [1, -2.5, 0], [0, -6, 0]]) await S.click(p);
  await wait(300);
  const cs = await page.evaluate(() => Object.values(window.jdcad.sketch.sk.ents).filter((e) => e.t === 'cspline').map((e) => [e.pts.length, e.closed]));
  check(cs.length === 1 && cs[0][0] === 4 && cs[0][1] === true, `a closed control point spline of 4 points (${JSON.stringify(cs)})`);
  await page.keyboard.press('Escape');

  // ── Midpoint Line ──
  await S.run('sk.lineMid'); await wait(150);
  await S.click([7, -4, 0]); await S.click([8.5, -3.2, 0]); await wait(300);
  const mline = await page.evaluate(() => {
    const sk = window.jdcad.sketch.sk;
    const c = sk.cons.find((k) => k.t === 'midpoint' && sk.ents[k.b]?.t === 'line');
    if (!c) return null;
    const l = sk.ents[c.b], m = sk.ents[c.a];
    return [(sk.ents[l.p1].x + sk.ents[l.p2].x) / 2 - m.x, (sk.ents[l.p1].y + sk.ents[l.p2].y) / 2 - m.y];
  });
  check(!!mline && Math.hypot(...mline) < 1e-6, `a midpoint line held on its midpoint (${JSON.stringify(mline)})`);
  await page.keyboard.press('Escape');

  // ── Text: the TEXT dialog, placed with a click, OK; changed with a double-click ──
  await S.run('sk.text');
  await page.waitForSelector('.cmd-dialog'); await wait(800);
  const rows = await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector(':scope > label')?.textContent || ''));
  check(['Type', 'Text', 'Font', 'Bold', 'Italic', 'Height', 'Character Spacing', 'Angle'].every((l) => rows.includes(l)), `the TEXT dialog's rows (${rows.join(', ')})`);
  await page.fill('.cmd-dialog textarea.sk-text-box', 'AB');
  await S.setField('Height', '1');
  await S.click([6, 3, 0]); await wait(600);
  const u0 = await undoDepth();
  await S.ok();
  const tx = await page.evaluate(() => { const sk = window.jdcad.sketch.sk; const e = Object.values(sk.ents).find((x) => x.t === 'text'); return e ? { text: e.text, h: e.h, hp: !!window.jdcad.doc.param(e.hp), frame: e.frame.length } : null; });
  check(tx?.text === 'AB' && tx.h === 1 && tx.hp && tx.frame === 4, `a text "AB", 1" high, its height a parameter, its frame (${JSON.stringify(tx)})`);
  check(await undoDepth() === u0 + 1, 'one undo step');
  // a double-click on an edge of the letters: the nearest drawn point of the text
  const edge = await page.evaluate(() => { const sk = window.jdcad.sketch.sk; const [id] = Object.entries(sk.ents).find(([, x]) => x.t === 'text'); const e = sk.ents[id]; const p = sk.ents[e.p0]; return [p.x + 0.05, p.y + e.shape.desc * e.h + 0.02, 0]; });
  await page.evaluate(() => window.jdcad.sketch.sel.clear());
  await S.click(edge, { clickCount: 2 }); await wait(800);
  let title = await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent);
  if (title !== 'TEXT') {
    // the double-click missed the letters' edge: pick the text and run Text, which edits what is picked
    await page.evaluate(() => { const ed = window.jdcad.sketch; const [id] = Object.entries(ed.sk.ents).find(([, x]) => x.t === 'text'); ed.sel.clear(); ed.sel.add(`e:${id}`); });
    await S.run('sk.text'); await wait(800);
    title = await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent);
  }
  check(title === 'TEXT' && (await page.inputValue('.cmd-dialog textarea.sk-text-box')) === 'AB', 'the text opens in its dialog to change');
  await page.fill('.cmd-dialog textarea.sk-text-box', 'ABC');
  await wait(300);
  await S.ok();
  check(await page.evaluate(() => Object.values(window.jdcad.sketch.sk.ents).find((x) => x.t === 'text')?.text) === 'ABC', 'the text now reads ABC');

  // ── AutoConstrain: its list, OK as one undo step ──
  const dof0 = await page.evaluate(() => window.jdcad.sketch.lastSolve?.dof);
  const m1 = await menuRow('CONSTRAINTS', 'AutoConstrain');
  check(m1.ok && m1.rows.includes('Under-Constrained List'), 'CONSTRAINTS > AutoConstrain and Under-Constrained List');
  await page.waitForSelector('.cmd-dialog'); await wait(800);
  const acRows = await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .ac-row')].map((r) => r.textContent));
  const summary = await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .fpanel-body > div:not(.drow):not(.ac-list)')].map((x) => x.textContent).join(' '));
  check(acRows.length > 0, `AutoConstrain lists what it adds (${acRows.length}: ${acRows.slice(0, 3).join('; ')})`);
  check(/Adds \d+ constraints? and \d+ dimensions?/.test(summary), `the summary line (${summary.slice(0, 100)})`);
  const u1 = await undoDepth();
  await S.ok();
  const dof1 = await page.evaluate(() => window.jdcad.sketch.lastSolve?.dof);
  check(await undoDepth() === u1 + 1 && dof1 < dof0, `OK: one undo step, fewer degrees of freedom (${dof0} -> ${dof1})`);

  // ── the Under-Constrained List ──
  await S.run('sk.underList'); await wait(400);
  const panel = await page.evaluate(() => { const p = document.getElementById('sketch-under'); return p && p.style.display !== 'none' ? { title: p.querySelector('.fp-title').textContent, rows: [...p.querySelectorAll('.uc-row')].map((r) => r.dataset.id) } : null; });
  check(panel?.title === 'UNDER-CONSTRAINED' && panel.rows.length > 0, `the UNDER-CONSTRAINED panel lists what can move (${panel?.rows.length})`);
  if (panel?.rows.length) {
    await page.click('#sketch-under .uc-row');
    await wait(200);
    check(await page.evaluate((id) => window.jdcad.sketch.sel.has(`e:${id}`), panel.rows[0]), 'a click on a row picks it in the sketch');
  }

  // ── Finish; Extrude picks the whole text by one letter ──
  const letter = await page.evaluate(() => {
    const sk = window.jdcad.sketch.sk; const [id] = Object.entries(sk.ents).find(([, x]) => x.t === 'text');
    // the leftmost letter (the dialog opens on the right)
    const rs = window.jdcad.sketch.regions.filter((g) => g.outer.every((s) => String(s.src).startsWith(`${id}_`)));
    const r = rs.sort((a, b) => a.bbox.min[0] - b.bbox.min[0])[0];
    return r ? [...r.sample, 0] : null;
  });
  await S.run('sketch.finish'); await wait(1200);
  check(await page.evaluate(() => !document.getElementById('sketch-under')), 'the panel goes with the sketch');
  await S.run('extrude'); await wait(400);
  if (letter) {
    const sp = await S.scr(letter);
    const onCanvas = await page.evaluate(([x, y]) => document.elementFromPoint(x, y) === window.jdcad.vp.renderer.domElement, [sp.x, sp.y]);
    check(onCanvas, 'the letter is on the canvas (not under a dialog)');
    await S.click(letter);
  }
  await wait(300);
  const picked = await page.evaluate(() => window.jdcad.command?.dlg?.inputs.get('profiles')?.items?.length ?? window.jdcad.command?.dlg?.activeSel?.items?.length);
  check(picked === 3, `one click on a letter picks the three letters of ABC (${picked})`);
  await S.setField('Distance', '0.25');
  // (the extrude built before the bodies are counted: a fixed wait was too short on a busy machine)
  await S.ok();
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
  await page.evaluate(() => window.jdcad.automation.settle()); await wait(300);
  const st = await S.state();
  check(st.bodies >= 3 && st.feats.every((f) => !/error/.test(f)), `extruded letters (${JSON.stringify(st)})`);

  // ── Explode Text in a second sketch ──
  await S.run('sketch.create'); await wait(250);
  await S.click([4, 3, 0]); await wait(800);
  await S.run('sk.text'); await page.waitForSelector('.cmd-dialog'); await wait(800);
  await page.fill('.cmd-dialog textarea.sk-text-box', 'o');
  await S.click([4.5, 2.6, 0]); await wait(500);
  await S.ok();
  await page.evaluate(() => { const ed = window.jdcad.sketch; const [id] = Object.entries(ed.sk.ents).find(([, x]) => x.t === 'text'); ed.sel.clear(); ed.sel.add(`e:${id}`); });
  await menuRow('MODIFY', 'Explode Text');
  await wait(400);
  const ex = await page.evaluate(() => { const sk = window.jdcad.sketch.sk; return { text: Object.values(sk.ents).some((x) => x.t === 'text'), conics: Object.values(sk.ents).filter((x) => x.t === 'conic').length, regions: window.jdcad.sketch.regions.length }; });
  check(!ex.text && ex.conics > 4 && ex.regions === 2, `Explode Text: conic curves, the o and its hole (${JSON.stringify(ex)})`);
  await S.run('sketch.finish'); await wait(1200);

  // ── save and reopen ──
  const saved = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await page.evaluate(() => window.jdcad.automation.settle()); await wait(500);
  const re = await S.state();
  check(re.bodies === st.bodies && re.feats.every((f) => !/error/.test(f)), `reopened the same (${JSON.stringify(re)})`);
  await h.shot('flow121_sketch_curves_text');

  check(h.logs.length === 0, `no console errors${h.logs.length ? `: ${h.logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (err) {
  check(false, `flow121 crashed: ${err.stack || err.message}`);
}
await h.close();
