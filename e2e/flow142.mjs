// 0.118.0 (B7) Move/Copy of hardware through AI control never calls a good solid broken: a hex nut made a component,
// pasted as linked copies (with a move), turned 90 / 180 degrees about X and Z through the origin and moved, by
// Free Move and by Rotate, the copy and the move kept with the right volume and box every time - also when the
// geometry engine is due a quiet memory restart right after the step (the restart that used to come in between the
// step and its measuring: "a shape that is not a whole solid" and the step taken back); and Measure and a dialog's
// OK done by hand straight after a restart wait for the design to be rebuilt in the new engine.
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const near = (a, b, tol = 1e-4) => Math.abs(a - b) <= tol;
const nearBox = (row, min, max) => !!row && min.every((v, k) => near(row.min[k], v)) && max.every((v, k) => near(row.max[k], v));
// every change from here on past the engine's memory limit: a quiet restart is due after each step
const dueRestart = () => page.evaluate(() => { window.jdcad._heapLimitForTests = 1; window.jdcad._freshenOff = false; });

try {
  // a heavy hex nut, 3/4-10: 1 1/4 in across the flats, 23/32 in thick, a 13/16 in hole, its center on the origin
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'polygon', sides: 6, center: [0, 0], across_flats: 1.25, rotation: 0 }, { type: 'circle', center: [0, 0], diameter: 0.8125 }] }, 'the nut sketch');
  const sk = (await ok('get_state'))?.sketches?.at(-1)?.name;
  const ex = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk, contains: [0.5, 0] }, d1: 0.71875, op: 'new' } }, 'the nut');
  await ok('rename', { body: ex?.bodies_created?.[0], name: 'HEAVY HEX NUT 3/4-10' });
  await ok('component', { action: 'from_bodies', bodies: ['HEAVY HEX NUT 3/4-10'] }, 'the nut made a component');
  await ok('component', { action: 'rename', component: ex?.bodies_created?.[0] ? 'HEAVY HEX NUT 3/4-10' : '', name: 'Nut' });
  const v0 = ex?.bodies?.[0]?.volume_in3;
  const R = 1.25 / Math.sqrt(3), F = 1.25 / 2; // center to corner (along X: the sketch's first corner), center to flat (Y)
  check(v0 > 0.4 && v0 < 0.6, `the nut's volume (${v0})`);

  const kStart = await page.evaluate(() => window.jdcad.kernel.restarts);
  // linked copies pasted with a move, each step followed by a quiet restart
  for (const [k, mv] of [[2, [72, 0, 0]], [3, [0, 48, 6.5]], [4, [-36.25, 12.125, 0]]]) {
    await dueRestart();
    const p = await ok('component', { action: 'paste', component: 'Nut:1', move: mv }, `paste Nut:${k} moved ${mv}`);
    check(p?.linked_copies?.[0] === `Nut:${k}`, `the copy is Nut:${k} (${JSON.stringify(p)})`);
  }
  check(await page.evaluate(() => window.jdcad.kernel.restarts) > kStart, 'quiet restarts came between the steps');
  // turned about X and Z through the origin and moved (Free Move), and by Rotate
  const turns = [
    { comp: 'Nut:2', inputs: { type: 'free', pivot: [0, 0, 0], ax: 90, dz: 12 }, min: [72 - R, -0.71875, 12 - F], max: [72 + R, 0, 12 + F], label: '90 about X, up 12' },
    { comp: 'Nut:3', inputs: { type: 'free', pivot: [0, 0, 0], az: 180, dx: 6 }, min: [6 - R, -48 - F, 6.5], max: [6 + R, -48 + F, 6.5 + 0.71875], label: '180 about Z, over 6' },
    { comp: 'Nut:4', inputs: { type: 'rotate', axis: 'X', angle: 180 }, min: [-36.25 - R, -12.125 - F, -0.71875], max: [-36.25 + R, -12.125 + F, 0], label: 'Rotate 180 about X' },
    { comp: 'Nut:2', inputs: { type: 'free', pivot: [0, 0, 0], az: 90, ax: 90, dx: 1.5 }, label: 'a second turn on Nut:2' },
  ];
  for (const t of turns) {
    await dueRestart();
    const r = await ok('add_feature', { command: 'move', inputs: { comps: [t.comp], ...t.inputs } }, `${t.comp}: ${t.label}`);
    const row = r?.bodies?.[0];
    check(row && near(row.volume_in3, v0, 1e-6), `${t.comp}: the volume after the move (${row?.volume_in3} of ${v0})`);
    if (t.min) check(nearBox(row, t.min, t.max), `${t.comp}: where it lands (${JSON.stringify(row?.min)} ${JSON.stringify(row?.max)})`);
  }
  // Move/Copy with Create Copy of a copy, turned 90 about X
  await dueRestart();
  const cp = await ok('add_feature', { command: 'move', inputs: { comps: ['Nut:3'], type: 'free', pivot: [0, 0, 0], ax: 90, dy: 2, copy: true } }, 'Create Copy of Nut:3, 90 about X');
  check(cp?.bodies?.length === 1 && near(cp.bodies[0].volume_in3, v0, 1e-6), `the copy's volume (${JSON.stringify(cp?.bodies)})`);
  check(nearBox(cp?.bodies?.[0], [6 - R, -5.21875, -48 - F], [6 + R, -4.5, -48 + F]), `where the copy lands (${JSON.stringify(cp?.bodies?.[0])})`);
  await page.evaluate(() => { window.jdcad._heapLimitForTests = null; window.jdcad._freshenOff = false; });
  const st = await ok('get_state');
  check(st?.timeline?.every((t) => t.status === 'ok'), `every step is good (${JSON.stringify(st?.timeline?.filter((t) => t.status !== 'ok'))})`);
  check(st?.bodies?.length === 5, `the nut, its three copies and the copy made (${st?.bodies?.length})`);
  // ---------------------------------------------------------------- by hand, straight after a restart
  // (0.118.0 B7 follow-up) a new engine started and the design not yet rebuilt in it: Measure, then a dialog command's
  // OK, done at once by hand, wait for the design (they used to ask an engine with nothing in it)
  const nutId = await page.evaluate(() => { const a = window.jdcad; return [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === 'HEAVY HEX NUT 3/4-10'); });
  const meas = await page.evaluate(async (id) => {
    const a = window.jdcad;
    const r0 = a.kernel.restarts;
    a.kernel.restart('memory', { quiet: true }); // not waited for
    const readyAt = a.kernel.ready;
    await a.runCommand('measure');
    const cmd = a.command;
    cmd.dlg.pickItem({ kind: 'body', bodyId: id });
    await cmd.measure();
    const text = cmd.out.textContent;
    await a.cancelCommand();
    return { text, readyAt, restarted: a.kernel.restarts === r0 + 1, readyNow: a.kernel.ready };
  }, nutId);
  check(meas.restarted && meas.readyAt === false, `a restart was under way when Measure opened (${JSON.stringify(meas)})`);
  check(/Volume\s*0\.5999 in³/.test(meas.text) && !/No such body/.test(meas.text), `Measure waited for the design: the nut's volume (${meas.text.slice(0, 120)})`);
  check(meas.readyNow === true, 'the engine holds the design after it');
  const okRun = await page.evaluate(async () => {
    const a = window.jdcad, api = a.automation;
    a.kernel.restart('memory', { quiet: true });
    // Move/Copy opened by hand and OK pressed at once: Nut:4 up 2 in
    await api.openCommand('move');
    const cmd = a.command;
    await api.applyInputs(cmd, { comps: ['Nut:4'], type: 'translate', dz: 2 });
    await api.pressOK(cmd);
    await a.kernel.engineReady();
    await api.settle();
    const f = a.doc.features.at(-1);
    const st = a.regen.status.get(f.id);
    const id = [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === 'HEAVY HEX NUT 3/4-10' && (a.bodyList || []).find((b) => b.id === k)?.comp && a.compLabel?.((a.bodyList || []).find((b) => b.id === k).comp) === 'Nut:4');
    const mp = id ? await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: id }) : null;
    return { type: f.type, status: st?.status, message: st?.message || '', volume: mp?.volume, min: mp?.bbox?.min, max: mp?.bbox?.max, bad: [...a.regen.status.values()].filter((x) => x.status === 'error').length };
  });
  check(okRun.type === 'move' && okRun.status === 'ok' && okRun.bad === 0, `the OK went through on the rebuilt design (${JSON.stringify(okRun)})`);
  check(near(okRun.volume, v0, 1e-6) && near(okRun.min?.[2], 2 - 0.71875) && near(okRun.max?.[2], 2), `Nut:4 moved up 2 in, whole (${JSON.stringify(okRun)})`);

  const errs = h.logs.filter((l) => /\[pageerror\]|Uncaught/.test(l));
  check(errs.length === 0, `no page errors (${errs.slice(0, 2).join(' | ')})`);
} catch (e) {
  check(false, `flow142 threw: ${e.stack || e.message}`);
} finally {
  await h.close();
}
