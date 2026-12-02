// Duct fittings: build a connected run (straight -> radius elbow -> straight -> transition -> sq-to-round -> round ->
// gored elbow), a tap on the first straight (cuts its opening), edit the first length (the run follows), the info card,
// the Duct Fittings window and the JDuctCAM hand-off against a stand-in JDuctCAM (flat patterns, nest preview,
// generate, job file).
import fs from 'node:fs';
import http from 'node:http';
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

// ---- stand-in JDuctCAM on 127.0.0.1:8474 (CORS on, since the browser test page calls it directly)
const posted = [];
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' }); res.end(JSON.stringify(obj)); };
    if (req.method === 'OPTIONS') { send(204, {}); return; }
    if (req.method === 'POST') posted.push([req.url, JSON.parse(body || '{}')]);
    if (req.url === '/api/options') {
      send(200, { version: 'mock-1', supported_types: ['straight_rect', 'radius_elbow', 'transition_rect', 'square_to_round', 'straight_round', 'gore_elbow', 'rect_tap'], license: { status: 'licensed' }, ends: [], seams: [], weights: {}, profile: { neutral: false } });
      return;
    }
    if (req.url === '/api/blank') {
      const it = JSON.parse(body);
      const W = (it.width || 10) + 3.25, H = (it.length || 12) + 2.25;
      send(200, { blanks: [
        { name: 'L1', W, H, pts: [[0, 0], [W, 0], [W, H], [0, H]], bends: [[W * 0.6, 0, W * 0.6, H]] },
        { name: 'L2', W, H, pts: [[0, 0], [W, 0], [W, H - 1], [W - 1, H], [0, H]], bends: [[W * 0.4, 0, W * 0.4, H]] }], warnings: ['mock blanks'] });
      return;
    }
    if (req.url === '/api/preview') {
      const job = JSON.parse(body);
      send(200, { coil_width: 60, weight_lb: 61.4, notes: [], programs: [], sheets: [{ index: 0, used_length: 96, utilisation: 64.2, separation_x: 96.1,
        placements: job.items.map((it, i) => ({ name: 'L1', item: it.name, pts: [[i * 14, 1], [i * 14 + 12, 1], [i * 14 + 12, 40], [i * 14, 40]], bbox: [i * 14, 1, i * 14 + 12, 40] })) }] });
      return;
    }
    if (req.url === '/api/generate') { send(200, { files: [{ rel: '4321/4321-1.cnc', name: '4321-1.cnc', size: 1000 }], out_dir: '/tmp/jd-out/4321' }); return; }
    send(404, { error: 'no route' });
  });
});
await new Promise((r) => mock.listen(8474, '127.0.0.1', r));

const h = await launch();
const { page } = h;
const S = steps(page);
fs.mkdirSync('scratch/shots', { recursive: true });
let ok = true;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) ok = false; };
const st = () => page.evaluate(() => { const a = window.jdcad; return { feats: a.doc.features.map((f) => `${f.type}${f.fit ? `/${f.fit}` : ''}:${a.regen.status.get(f.id)?.status || '?'}${a.regen.status.get(f.id)?.message ? `(${a.regen.status.get(f.id).message})` : ''}`), bodies: a.vp.bodies.size }; });
const settle = async (ms = 900) => {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => !window.jdcad.regen.running && !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
};
const waitPreview = () => page.waitForFunction(() => window.jdcad.vp.groups.preview.children.length > 0 && !window.jdcad._previewBusy, null, { timeout: 30000 }).catch(() => console.log('(no preview)'));
const lastFeature = () => page.evaluate(() => window.jdcad.doc.features[window.jdcad.doc.features.length - 1].id);
const ends = (id) => page.evaluate((id) => window.jdcad.bodyList.find((b) => b.id === id)?.meta?.duct?.ends, id);
const connDesc = () => page.textContent('.cmd-dialog .selinp .si-text');
const fit = () => page.evaluate(() => window.jdcad.vp.fitAll());
const near = (a, b, t = 1e-4) => Math.abs(a - b) <= t;

try {
  await page.evaluate(() => window.jdcad.setTab('duct'));
  await page.waitForTimeout(300);
  await h.shot('f8_tab');

  // ---- straight 20x12x48 flowing +X (nothing to connect to yet)
  await S.run('duct.straight'); await page.waitForTimeout(500);
  await waitPreview();
  await h.shot('f8_straight_dialog');
  await S.ok(); await settle();
  const s1 = await lastFeature();
  check((await ends(s1))?.length === 2, 'straight has two openings');

  // ---- radius elbow: picks up the straight's outlet by itself, sizes follow (20 x 12)
  await S.run('duct.radiusElbow'); await page.waitForTimeout(600);
  const d1 = await connDesc();
  check(/Side B/.test(d1) && /20/.test(d1), `elbow connects to the straight's Side B automatically ("${d1}")`);
  const wExpr = await page.inputValue('.cmd-dialog .drow:has(label[title="Width (in turn)"]) input');
  check(/20/.test(wExpr), `elbow width follows the opening (${wExpr})`);
  await waitPreview();
  await S.ok(); await settle();
  const e1 = await lastFeature();

  // ---- straight 36 on the elbow, transition to 14x8, sq-to-round to 10, round 36, gored elbow turning up
  await S.run('duct.straight'); await page.waitForTimeout(500);
  await S.setField('Length', '36 in');
  await S.ok(); await settle();
  const s2 = await lastFeature();
  await S.run('duct.transition'); await page.waitForTimeout(500);
  await S.setField('Width B', '14 in'); await S.setField('Depth B', '8 in');
  await S.ok(); await settle();
  await S.run('duct.sqToRound'); await page.waitForTimeout(500);
  const sqW = await page.inputValue('.cmd-dialog .drow:has(label[title="Base Width"]) input');
  check(/14/.test(sqW), `sq-to-round base follows the 14x8 opening (${sqW})`);
  await S.setField('Round Dia', '10 in');
  await S.ok(); await settle();
  await S.run('duct.roundStraight'); await page.waitForTimeout(500);
  const rd = await page.inputValue('.cmd-dialog .drow:has(label[title="Diameter"]) input');
  check(/10/.test(rd), `round duct follows the 10" opening (${rd})`);
  await S.setField('Length', '36 in');
  await S.ok(); await settle();
  await S.run('duct.goreElbow'); await page.waitForTimeout(500);
  await S.setSelect('Turn', '90');
  await waitPreview();
  await S.ok(); await settle();
  const g1 = await lastFeature();
  console.log('run', JSON.stringify(await st()));
  const featsOk = (await st()).feats.every((f) => /:ok$/.test(f));
  check(featsOk, 'every fitting of the run regenerates ok');
  const ge = await ends(g1);
  check(ge && ge[1].n[2] > 0.99, `the gored elbow turned up (outlet normal ${ge && ge[1].n.map((x) => x.toFixed(2))})`);

  // ---- a tap on top of the first straight cuts its opening
  await S.iso(); await fit(); await page.waitForTimeout(300);
  const vol0 = await S.vol(0);
  await S.run('duct.tap'); await page.waitForTimeout(400);
  const T = await page.evaluate((id) => window.jdcad.bodyList.find((b) => b.id === id).meta.duct.T, s1);
  await S.click([24, 0, 6 + T]);
  await page.waitForTimeout(600);
  await waitPreview();
  await S.ok(); await settle();
  const vol1 = await page.evaluate(async (id) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: id })).volume; }, s1);
  check(near(vol1, vol0 - 10 * 6 * T, 1e-3), `tap opening cut in the straight (${vol0.toFixed(4)} -> ${vol1.toFixed(4)})`);
  await S.iso(); await fit(); await page.waitForTimeout(500);
  await h.shot('f8_run');

  // ---- edit the first straight 48 -> 60: everything downstream moves 12" along +X
  const before = (await ends(s2))[0].o;
  await page.evaluate((id) => window.jdcad.editFeature(id), s1); await page.waitForTimeout(700);
  await S.setField('Length', '60 in');
  await S.ok(); await settle(1500);
  const after = (await ends(s2))[0].o;
  check(near(after[0] - before[0], 12) && near(after[1], before[1]) && near(after[2], before[2]), `the run follows the edit (${before.map((x) => x.toFixed(2))} -> ${after.map((x) => x.toFixed(2))})`);
  console.log('after edit', JSON.stringify(await st()));

  // ---- info card of the selected elbow
  await page.evaluate((id) => window.jdcad.setSelection([{ kind: 'body', bodyId: id }]), e1);
  await page.waitForTimeout(800);
  const card = await page.textContent('.duct-card').catch(() => '');
  check(/Elbow 1/i.test(card) && /DRIVE on the depth sides/.test(card) && /lb/.test(card), `info card: ${card.replace(/\s+/g, ' ').slice(0, 160)}`);
  await h.shot('f8_card');
  await page.evaluate(() => window.jdcad.setSelection([]));

  // ---- Duct Fittings window + JDuctCAM hand-off (stand-in server)
  await page.evaluate(() => window.jdcad.runCommand('duct.list')); await page.waitForTimeout(1200);
  const nRows = await page.$$eval('.dl-table tbody tr', (r) => r.length);
  check(nRows === 8, `duct list shows the 8 fittings (${nRows})`);
  const status = await page.textContent('.dl-status');
  check(/mock-1 running/.test(status), `JDuctCAM status: ${status}`);
  await page.fill('.dl-job', '4321'); await page.dispatchEvent('.dl-job', 'change');
  await page.click('.duct-list-modal .modal-foot button:text("Preview Nest")'); await page.waitForTimeout(1500);
  const pv = posted.find((p) => p[0] === '/api/preview');
  check(pv && pv[1].job === '4321' && pv[1].items.length === 8, `nest preview posted job 4321 with ${pv?.[1].items.length} items`);
  const types = pv?.[1].items.map((i) => i.type).join(',');
  console.log('item types', types);
  check(/straight_rect,radius_elbow,straight_rect,transition_rect,square_to_round,straight_round,gore_elbow,rect_tap/.test(types), 'items are in timeline order with JDuctCAM types');
  const it0 = pv?.[1].items[0];
  check(it0 && it0.width === 20 && it0.depth === 12 && it0.length === 60 && it0.end_a === 's_and_drive' && it0.seam === 'pittsburgh' && it0.gauge === '24', `straight item: ${JSON.stringify(it0).slice(0, 200)}`);
  const sheetCount = await page.$$eval('.dl-sheet', (s) => s.length);
  check(sheetCount === 1, 'nest preview draws the sheet');
  await h.shot('f8_list');
  await page.click('.duct-list-modal .modal-foot button:text("Generate in AlmostCAM")'); await page.waitForTimeout(1000);
  check(posted.some((p) => p[0] === '/api/generate'), 'Generate posted the job to JDuctCAM');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('.duct-list-modal .modal-foot button:text("Save Job File…")')]);
  const jobPath = 'scratch/shots/f8_job.json';
  await dl.saveAs(jobPath);
  const job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
  check(job.job === '4321' && job.items.length === 8 && job.items[6].fit_params.pieces === 5, `job file: ${job.items.length} items, job ${job.job}`);
  // flat patterns of the first row
  await page.click('.dl-table tbody tr:nth-child(2)');
  await page.click('.duct-list-modal .modal-foot button:text("Flat Patterns…")'); await page.waitForTimeout(1500);
  const cards = await page.$$eval('.df-card', (c) => c.length);
  check(cards === 2, `flat patterns window shows JDuctCAM's 2 blanks (${cards})`);
  const bl = posted.filter((p) => p[0] === '/api/blank').pop();
  check(bl && bl[1].type === 'radius_elbow' && bl[1].fit_params.throat === 4, `blank request for the elbow: ${JSON.stringify(bl?.[1]).slice(0, 160)}`);
  await h.shot('f8_flats');
} catch (e) {
  ok = false;
  console.error('FLOW ERROR', e);
  await h.shot('f8_error').catch(() => {});
} finally {
  console.log(h.logs.filter((l) => !/DevTools|favicon/.test(l)).join('\n'));
  console.log(ok ? 'FLOW8 OK' : 'FLOW8 FAILED');
  if (!ok) process.exitCode = 1; // a thrown flow fails the run (it printed FAILED with exit 0 before)
  await h.close();
  mock.close();
}
