// Reusable UI steps for e2e tests.
export function steps(page) {
  const scr = (p) => page.evaluate((p) => { const s = window.jdcad.vp.toScreen(p); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
  const click = async (p, opts = {}) => {
    const s = await scr(p);
    const mods = opts.modifiers || [];
    for (const m of mods) await page.keyboard.down(m);
    await page.mouse.move(s.x, s.y); await page.waitForTimeout(50);
    await page.mouse.click(s.x, s.y, { button: opts.button || 'left', clickCount: opts.clickCount || 1 });
    for (const m of mods) await page.keyboard.up(m);
    await page.waitForTimeout(100);
  };
  const run = (id, args) => page.evaluate(([id, args]) => window.jdcad.runCommand(id, args), [id, args]);
  const state = () => page.evaluate(() => ({ mode: window.jdcad.mode, feats: window.jdcad.doc.features.map(f => f.type + ':' + (window.jdcad.regen.status.get(f.id)?.status || '?') + (window.jdcad.regen.status.get(f.id)?.message ? '(' + window.jdcad.regen.status.get(f.id).message + ')' : '')), bodies: window.jdcad.vp.bodies.size, cmd: window.jdcad.command?.id || null }));
  const setField = async (label, text) => {
    const inp = await page.$(`.cmd-dialog .drow:has(label[title="${label}"]) input`);
    await inp.click({ clickCount: 3 });
    await page.keyboard.press('Control+A');
    await inp.type(text);
    await page.waitForTimeout(500);
  };
  const setSelect = async (label, value) => {
    await page.selectOption(`.cmd-dialog .drow:has(label[title="${label}"]) select`, value);
    await page.waitForTimeout(400);
  };
  const ok = async () => { await page.click('.cmd-dialog .btn.primary'); await page.waitForTimeout(1200); };
  const iso = () => page.evaluate(() => { const THREE = window.jdcad.vp.nav.target.constructor; window.jdcad.vp.nav.setView(new THREE(1, -1, 1), new THREE(0, 0, 1), { face: false }); window.jdcad.vp.fitAll(); });
  const vol = (i = 0) => page.evaluate(async (i) => { const app = window.jdcad; const id = [...app.vp.bodies.keys()][i]; return id ? (await app.kernel.call('massProps', { index: app.doc.marker - 1, bodyId: id })).volume : null; }, i);
  /** Sketch a rectangle on XY from (x0,y0) to (x1,y1) with exact dims W x H, then extrude by D. */
  const box = async (W, H, D, plane = [4, 3, 0]) => {
    await run('sketch.create'); await page.waitForTimeout(250);
    await click(plane); await page.waitForTimeout(600);
    await run('sk.rect');
    await click([0, 0, 0]); await click([W * 0.8, H * 0.8, 0]);
    await page.keyboard.press('Escape');
    // set exact dims through the API (dimension tool path is covered elsewhere)
    await page.evaluate(([W, H]) => {
      const ed = window.jdcad.sketch; const sk = ed.sk;
      const lines = Object.entries(sk.ents).filter(([k, e]) => e.t === 'line');
      const hl = lines.find(([k, e]) => sk.cons.some((c) => c.t === 'horizontal' && c.a === k));
      const vl = lines.find(([k, e]) => sk.cons.some((c) => c.t === 'vertical' && c.a === k));
      ed.begin('dims');
      const p1 = window.jdcad.doc.newParam(`${W} in`, 'length', ed.feature.id);
      const p2 = window.jdcad.doc.newParam(`${H} in`, 'length', ed.feature.id);
      sk.dims.push({ id: 'dW', t: 'distance', a: hl[0], param: p1 }, { id: 'dH', t: 'distance', a: vl[0], param: p2 });
      ed.solve();
    }, [W, H]);
    await run('sketch.finish'); await page.waitForTimeout(700);
    await run('extrude'); await page.waitForTimeout(250);
    await click([W / 2, H / 2, 0]); await page.waitForTimeout(400);
    await setField('Distance', String(D));
    await ok();
  };
  return { scr, click, run, state, setField, setSelect, ok, iso, vol, box };
}
