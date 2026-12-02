// 0.15.1 the geometry engine stays well, and a part's drawing shows it as made:
//  - rebuilds free the old shapes at once (engine stats: freed, the heap); a crash check leaves the engine working
//  - an engine that stopped part way (out of stack / memory) is replaced and the design rebuilt, with a toast; a quiet
//    restart (memory) says nothing; a crash check whose pair stopped the engine starts over without it and says so
//  - a lever turned by its axis is drawn as made (its dimensions do not change while the study moves); an assembly
//    drawing shows the parts where they stand; drawing_dimensions add keeps the dimensions it can place
//  - projected views are named by where they look from (no two SIDE VIEWs: the right of a SIDE VIEW is the BACK VIEW)
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check, near } = h;
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const kstats = () => page.evaluate(() => window.jdcad.kernel.call('stats'));
const lastToast = () => page.evaluate(() => [...document.querySelectorAll('#toasts .toast')].pop()?.textContent || '');
const bodyId = (n) => page.evaluate((n) => { const a = window.jdcad; return [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === n); }, n);

try {
  // ---------------------------------------------------------------- a post, a slide and a lever that swings
  const box = async (name, corner, size, dist) => {
    await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: name, corner, size }] }, `sketch ${name}`);
    const sk = (await ok('get_state'))?.sketches?.at(-1)?.name;
    const r = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk }, d1: dist, op: 'new' } }, `extrude ${name}`);
    await ok('rename', { body: r?.bodies_created?.[0], name }, `name ${name}`);
  };
  await box('Post', [7.5, 1], [1, 1], 3);
  await box('Slide', [0, 1.5], [3, 1], 1);
  await box('Lever', [3, 1.5], [0.25, 4], 0.5);
  await ok('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: 'Slide' }, { body: 'Lever' }], kind: 'linear', axis: 'X', letter: 'Insert', pos: 0, min: 0, max: 5, home: 0 } }, 'Insert axis');
  await ok('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: 'Lever' }], kind: 'rotary', axis: { body: 'Slide', edge: { near: [3, 1.5, 0.5] } }, letter: 'Handle', posA: 0, minA: -120, maxA: 30, homeA: 0 } }, 'Handle axis');
  await ok('motion', { action: 'set', name: 'Install', seconds: 2, steps: [{ axis: 'Insert', from: '0 in', to: '4 in', time: 50 }, { axis: 'Handle Axis', from: '0 deg', to: '-90 deg', time: 50 }] }, 'study');

  // ---------------------------------------------------------------- rebuilds free the old shapes
  let s0 = await kstats();
  for (const at of [10, 30, 50, 70, 90, 0]) await ok('motion', { action: 'move', name: 'Install', at }, `move ${at} %`);
  let s1 = await kstats();
  check(s1.freed - s0.freed >= 6, `the study's rebuilds freed the shapes they replaced (${s1.freed - s0.freed})`);
  check(s1.states > 0 && s1.bodies === 3, `the engine holds the design (${s1.states} states, ${s1.bodies} bodies)`);
  let cc = await ok('crash_check', { name: 'Install' });
  check(cc?.positions_checked >= 61, `crash check ran (${cc?.positions_checked} places, ${cc?.crashes?.length} crashes)`);
  s1 = await kstats();
  check(s1.heap < 1536 * 1048576, `the heap after a crash check (${(s1.heap / 1048576).toFixed(0)} MB)`);
  const crashes0 = JSON.stringify(cc?.crashes?.map((c) => c.parts));

  // ---------------------------------------------------------------- an engine that stops part way is replaced
  const r0 = await page.evaluate(() => window.jdcad.kernel.restarts);
  const fatal = await page.evaluate(() => window.jdcad.kernel.call('__fatalForTests').then(() => 'answered', (e) => (e.fatal ? 'fatal' : `error ${e.message}`)));
  check(fatal === 'fatal', `a stopped engine answers fatal (${fatal})`);
  await page.evaluate(async () => { await window.jdcad.kernel.waitReady(); await window.jdcad.kernel.rebuilt; });
  check(await page.evaluate(() => window.jdcad.kernel.restarts) === r0 + 1, 'a new engine was started');
  const t1 = await lastToast();
  check(/geometry engine ran out of room and was restarted/.test(t1) && /being rebuilt in the new one; nothing is lost/.test(t1), `the toast says so (${t1})`);
  let st = await ok('get_state');
  check(st?.bodies?.length === 3 && st.timeline.every((t) => t.status === 'ok'), `the design was rebuilt in it (${st?.bodies?.length} bodies)`);
  s1 = await kstats();
  check(s1.states === st.timeline.length, `the new engine holds every feature (${s1.states} of ${st.timeline.length})`);
  check(await page.evaluate(() => window.jdcad.vp.bodies.size) === 3, 'the bodies are on screen');
  // modelling goes on
  await ok('motion', { action: 'move', name: 'Install', at: 40 }, 'the study still moves');

  // a quiet restart (the memory one): no toast, the design rebuilt
  const toasts = await page.evaluate(() => document.querySelectorAll('#toasts .toast').length);
  await page.evaluate(async () => { await window.jdcad.kernel.restart('memory', { quiet: true }); await window.jdcad.kernel.rebuilt; });
  check(await page.evaluate(() => document.querySelectorAll('#toasts .toast').length) <= toasts, 'a quiet restart says nothing');
  st = await ok('get_state');
  check(st?.bodies?.length === 3 && st.timeline.every((t) => t.status === 'ok'), 'and rebuilds the design');

  // the memory guard: past the limit a rebuild gets a new engine quietly (no toast) and the design is rebuilt in it; a
  // design that by itself takes most of the limit is not freshened again (else every change would restart the engine)
  const rq = await page.evaluate(() => window.jdcad.kernel.restarts);
  const toastsQ = await page.evaluate(() => document.querySelectorAll('#toasts .toast').length);
  await page.evaluate(() => { window.jdcad._heapLimitForTests = 1; });
  await ok('motion', { action: 'move', name: 'Install', at: 30 }, 'a change past the limit');
  await page.waitForFunction((r) => window.jdcad.kernel.restarts === r + 1 && !window.jdcad.kernel.restarting, rq, { timeout: 60000 });
  await page.evaluate(async () => { await window.jdcad.kernel.rebuilt; });
  await page.waitForFunction(() => window.jdcad._freshenOff === true, null, { timeout: 30000 });
  check(await page.evaluate(() => document.querySelectorAll('#toasts .toast').length) <= toastsQ, 'the guard\'s restart says nothing');
  st = await ok('get_state');
  check(st?.bodies?.length === 3 && st.timeline.every((t) => t.status === 'ok'), 'the design is rebuilt in the new engine');
  await ok('motion', { action: 'move', name: 'Install', at: 50 }, 'another change');
  await ok('motion', { action: 'move', name: 'Install', at: 60 }, 'and another');
  await page.waitForTimeout(1500);
  check(await page.evaluate(() => window.jdcad.kernel.restarts) === rq + 1, 'a design that big by itself is not restarted again and again');
  await page.evaluate(() => { window.jdcad._heapLimitForTests = null; window.jdcad._freshenOff = false; });

  // a crash check whose pair stops the engine: it starts over without that pair and says so
  const rP = await page.evaluate(() => window.jdcad.kernel.restarts);
  const [lever, post] = [await bodyId('Lever'), await bodyId('Post')];
  await page.evaluate(([a, b]) => window.jdcad.kernel.call('__fatalForTests', { a, b }), [lever, post]);
  cc = await ok('crash_check', { name: 'Install' });
  check(JSON.stringify(cc?.not_worked_out?.map((x) => x.parts)) === JSON.stringify([['Lever', 'Post']]) || JSON.stringify(cc?.not_worked_out?.map((x) => x.parts)) === JSON.stringify([['Post', 'Lever']]), `the pair is reported (${JSON.stringify(cc?.not_worked_out)})`);
  check(cc?.positions_checked >= 61, `the check ran to the end (${cc?.positions_checked} places)`);
  check(!(cc?.crashes || []).some((c) => c.parts.includes('Lever') && c.parts.includes('Post')), 'without that pair');
  check(await page.evaluate(() => window.jdcad.kernel.restarts) === rP + 1, 'in a new engine');
  // the next check (a new engine) has the pair again
  cc = await ok('crash_check', { name: 'Install' });
  check(!cc?.not_worked_out && JSON.stringify(cc?.crashes?.map((c) => c.parts)) === crashes0, `the next check is as the first (${JSON.stringify(cc?.crashes?.map((c) => c.parts))})`);
  // MOTION > Crash Check (the menu: the study in use; 0.15.0 failed here with "mo.current is not a function") says so in
  // its window
  await page.evaluate(([a, b]) => window.jdcad.kernel.call('__fatalForTests', { a, b }), [lever, post]);
  await page.evaluate(() => { window.jdcad.runCommand('motion.crash'); });
  await page.waitForSelector('.modal .crash', { timeout: 10000 });
  await page.waitForFunction(() => /positions checked/.test(document.querySelector('.modal .crash .cl-sum')?.textContent || ''), null, { timeout: 300000 });
  const whyText = await page.evaluate(() => document.querySelector('.modal .crash .fab-why')?.textContent || '');
  check(/(Lever and Post|Post and Lever) could not be worked out \(the geometry engine stopped on that pair\): check it by eye\./.test(whyText), `the window names the pair not worked out (${whyText})`);
  check(await page.evaluate(() => document.querySelector('.modal .crash .fab-why b:last-of-type')?.textContent || '').then((t) => /Lever|Post/.test(t)), 'the pair in bold, as the study name');
  const noneText = await page.evaluate(() => document.querySelector('.modal .crash .fab-none')?.textContent || '');
  check(noneText === 'No crashes among the pairs it could work out.', `the empty list does not claim nothing runs into anything (${noneText})`);
  await page.evaluate(() => [...document.querySelectorAll('.crash-modal button, .modal button')].find((b) => b.textContent.trim() === 'Close')?.click());
  await page.waitForFunction(() => !document.querySelector('.modal .crash'), null, { timeout: 10000 });

  // a change that stops the engine every time it is built: rebuilt twice in a new engine, then left for the user to
  // undo (it does not go round for good); the undo puts the whole design in the engine again
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'st', corner: [0, 8], size: [1, 1] }] }, 'sketch Stopper');
  const skS = (await ok('get_state'))?.sketches?.at(-1)?.name;
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: skS }, d1: 1, op: 'new' } }, 'the change that will stop it');
  const stopper = await page.evaluate(() => window.jdcad.doc.features.at(-1).id);
  const rA = await page.evaluate(() => window.jdcad.kernel.restarts);
  await page.evaluate((id) => { window.jdcad.kernel.initArgs.fatalFeature = id; }, stopper);
  await page.evaluate(() => window.jdcad.kernel.call('__fatalForTests').catch(() => null));
  await page.waitForFunction((r) => window.jdcad.kernel.restarts >= r + 3 && !window.jdcad.kernel.restarting, rA, { timeout: 120000 });
  await page.evaluate(async () => { await window.jdcad.kernel.rebuilt; });
  await page.waitForTimeout(2500);
  check(await page.evaluate(() => window.jdcad.kernel.restarts) === rA + 3, 'the rebuild stopped the new engine twice: no more rebuilding by itself');
  const t2 = await lastToast();
  check(/keeps stopping on this design/.test(t2) && /Undo the last change/.test(t2), `the toast says so (${t2})`);
  await page.evaluate(() => { window.jdcad.kernel.initArgs.fatalFeature = null; });
  await ok('undo', {}, 'undo the change');
  st = await ok('get_state');
  check(st?.bodies?.length === 3 && st.timeline.every((t) => t.status === 'ok'), `the undo rebuilt the whole design (${st?.bodies?.length} bodies, ${st?.timeline?.map((t) => t.status).join(' ')})`);
  s1 = await kstats();
  check(s1.states === st.timeline.length, `the engine holds every feature again (${s1.states} of ${st.timeline.length})`);
  check(await page.evaluate(() => window.jdcad.kernel.restarts) === rA + 3, 'without stopping it');
  // and the next stop is an ordinary one again: rebuilt, with the ordinary toast
  await page.evaluate(() => window.jdcad.kernel.call('__fatalForTests').catch(() => null));
  await page.evaluate(async () => { await window.jdcad.kernel.waitReady(); await window.jdcad.kernel.rebuilt; });
  check(/ran out of room and was restarted/.test(await lastToast()), 'the next stop is rebuilt as before');
  st = await ok('get_state');
  check(st?.bodies?.length === 3, 'with the design in it');

  // ---------------------------------------------------------------- a part's drawing shows it as made
  await ok('motion', { action: 'move', name: 'Install', at: 75 }, 'the lever half way over');
  const dw = await ok('create_drawing', { name: 'Lever', bodies: ['Lever'], base_view: 'top', top: false, side: true, iso: false, dimensions: true });
  const dims = async () => ((await ok('drawing_dimensions', { action: 'list', drawing: 'Lever' }))?.dimensions || []).map((d) => `${d.view}|${d.direction || d.kind}|${d.text}`).sort();
  const at75 = await dims();
  check(at75.some((x) => /\|horizontal\|1\/4/.test(x)) && at75.some((x) => /\|vertical\|4/.test(x)), `drawn as made, square: 1/4 x 4 (${at75.join(', ')})`);
  await ok('motion', { action: 'move', name: 'Install', at: 20 }, 'the study moves on');
  const at20 = await dims();
  check(JSON.stringify(at20) === JSON.stringify(at75), 'its dimensions do not change while the study moves');
  // a point given where the lever stands now is found on the sheet (the view knows the move). At 75 % the slide is in
  // 4" and the lever turned 45 deg about the slide's corner edge (7, 1.5); its bounding box says which way
  await ok('motion', { action: 'move', name: 'Install', at: 75 }, 'back over');
  const lv = await ok('get_body', { body: 'Lever' });
  check(!!lv?.bbox, `the lever as it stands (${JSON.stringify(lv?.bbox)})`);
  const phi = ((lv?.bbox?.max?.[0] ?? 0) > 9 ? -45 : 45) * Math.PI / 180;
  const now = (x, y, z) => [7 + x * Math.cos(phi) - y * Math.sin(phi), 1.5 + x * Math.sin(phi) + y * Math.cos(phi), z];
  const quarters = (l) => l.filter((x) => x === 'TOP VIEW|horizontal|1/4').length;
  const add = await call('drawing_dimensions', { action: 'add', drawing: 'Lever', dims: [
    { view: 'TOP VIEW', type: 'linear', a: now(0, 0, 0.5), b: now(0.25, 0, 0.5), direction: 'horizontal', side: 'above' },
    { view: 'TOP VIEW', type: 'linear', a: [99, 99, 99], b: now(0.25, 0, 0.5) },
  ] });
  check(add.ok && add.result.added === 1 && add.result.not_added?.length === 1 && add.result.not_added[0].index === 1, `add keeps the one it can place and reports the other (${add.ok ? JSON.stringify({ added: add.result.added, not_added: add.result.not_added }) : add.error})`);
  const afterAdd = await dims();
  check(quarters(afterAdd) === quarters(at75) + 1, `the one given where the lever stands reads 1/4 on the sheet (${afterAdd.join(', ')})`);
  // points given as made (where the part was modelled) are found too
  const asMade = await call('drawing_dimensions', { action: 'add', drawing: 'Lever', dims: [{ view: 'TOP VIEW', type: 'linear', a: [3, 5.5, 0.5], b: [3.25, 5.5, 0.5], direction: 'horizontal', side: 'below' }] });
  check(asMade.ok && asMade.result.added === 1 && !asMade.result.not_added, `points given as made are found (${asMade.ok ? asMade.result.added : asMade.error})`);
  check(quarters(await dims()) === quarters(at75) + 2, 'and read 1/4');
  // an assembly drawing: the parts where they stand (the lever turned)
  const asm = await ok('create_drawing', { name: 'Lever and slide', bodies: ['Lever', 'Slide'], base_view: 'top', top: false, side: false, iso: false, dimensions: false });
  check(!!asm, 'an assembly drawing');

  // ---------------------------------------------------------------- views named by where they look from
  // (0.28: each part's drawing is a sheet of the design's drawing, found by its name)
  const labels = async (name) => page.evaluate((n) => (window.jdcad.doc.data.drawings || []).flatMap((d) => d.sheets).find((x) => x.name === n)?.views.map((v) => v.label), name);
  await ok('create_drawing', { name: 'Post from the right', bodies: ['Post'], base_view: 'right', top: true, side: true, iso: true });
  const r1 = await labels('Post from the right');
  check(JSON.stringify(r1) === JSON.stringify(['SIDE VIEW', 'TOP VIEW', 'BACK VIEW', 'ISO VIEW']), `base right: SIDE, TOP, BACK, ISO (${r1})`);
  await ok('create_drawing', { name: 'Post from the top', bodies: ['Post'], base_view: 'top', top: true, side: true, iso: false });
  const r2 = await labels('Post from the top');
  check(JSON.stringify(r2) === JSON.stringify(['TOP VIEW', 'BACK VIEW', 'SIDE VIEW']), `base top: TOP, BACK, SIDE (${r2})`);
  await ok('create_drawing', { name: 'Post from the front', bodies: ['Post'], base_view: 'front', top: true, side: true, iso: false });
  const r3 = await labels('Post from the front');
  check(JSON.stringify(r3) === JSON.stringify(['FRONT VIEW', 'TOP VIEW', 'SIDE VIEW']), `base front: as before (${r3})`);
  // Edit View turning the base view: it and its projected views are named again by where they look from; a name typed
  // by hand stays
  const viewsOf = (name) => page.evaluate((n) => (window.jdcad.doc.data.drawings || []).flatMap((d) => d.sheets).find((x) => x.name === n).views.map((v) => ({ id: v.id, type: v.type })), name);
  const editView = async (id, set) => {
    await page.evaluate((i) => { window.jdcad.runCommand('drawing.editItem', { id: i }); }, id);
    await page.waitForSelector('.modal .dw-edit', { timeout: 10000 });
    await page.evaluate((s) => {
      const m = document.querySelector('.modal .dw-edit');
      const row = (label) => [...m.querySelectorAll('.drow')].find((r) => r.querySelector('label')?.textContent.trim() === label);
      if (s.orient) { const el = row('Orientation').querySelector('select'); el.value = s.orient; el.dispatchEvent(new Event('change')); }
      if (s.label) { const el = row('Label').querySelector('input'); el.value = s.label; el.dispatchEvent(new Event('input')); }
      [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === 'OK').click();
    }, set);
    await page.waitForFunction(() => !document.querySelector('.modal .dw-edit'), null, { timeout: 10000 });
  };
  const fv = await viewsOf('Post from the front');
  await editView(fv.find((v) => v.type === 'base').id, { orient: 'right' });
  const r4 = await labels('Post from the front');
  check(JSON.stringify(r4) === JSON.stringify(['SIDE VIEW', 'TOP VIEW', 'BACK VIEW']), `turned to the right: SIDE, TOP, BACK (${r4})`);
  await editView(fv[1].id, { label: 'PLAN' });
  await editView(fv.find((v) => v.type === 'base').id, { orient: 'front' });
  const r5 = await labels('Post from the front');
  check(JSON.stringify(r5) === JSON.stringify(['FRONT VIEW', 'PLAN', 'SIDE VIEW']), `turned back to the front; the name typed by hand stays (${r5})`);

  const errs = h.logs.filter((l) => /\[pageerror\]|Uncaught/.test(l));
  check(errs.length === 0, `no page errors (${errs.slice(0, 2).join(' | ')})`);
} catch (e) {
  check(false, `flow30 threw: ${e.stack || e.message}`);
} finally {
  await h.close();
}
