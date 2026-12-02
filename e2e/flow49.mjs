// Design templates (0.35.0): File > Save as Template (a user parameter asked for), File > New from Template (the
// library, the parameter answered, a new unsaved design with the template's features and the new value); no errors.
import fs from 'node:fs';
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
page.setDefaultTimeout(20000);
const S = steps(page);
fs.mkdirSync('scratch/shots', { recursive: true });
const settle = async (ms = 900) => {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => !window.jdcad.regen.running && !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
};
const top = '.modal-back:last-child .modal';
const open = (id) => page.evaluate((id) => { window.jdcad.runCommand(id); }, id);

try {
  await page.evaluate(() => window.jdcad.setTab('duct'));
  await S.run('duct.straight'); await page.waitForTimeout(500); await S.ok(); await settle();
  await page.evaluate(() => window.jdcad.commit('Parameter', (d) => { d.setUserParam('RunWidth', '24 in', 'length', 'duct width'); }));
  await settle();
  const feats = await page.evaluate(() => window.jdcad.doc.features.length);

  // ------------------------------------------------------------ Save as Template
  await open('file.saveTemplate'); await page.waitForTimeout(400);
  await page.fill(`${top} .drow:has(label:text-is("Name")) input`, 'Duct Run Start');
  await page.fill(`${top} .drow:has(label:text-is("Description")) textarea`, 'One straight to start a run');
  check(await page.locator(`${top} .tpl-asks input[type=checkbox]`).count() === 1, 'the user parameter is offered to be asked for');
  await h.shot('f49_save');
  await page.click(`${top} .btn.primary`);
  await page.waitForTimeout(1200);

  // ------------------------------------------------------------ New from Template
  await open('file.newFromTemplate'); await page.waitForTimeout(600);
  check(await page.locator(`${top} .tpl-card`).count() === 1, 'the library shows the design template');
  const img = await page.locator(`${top} .tpl-card img`).count();
  check(img === 1, 'with a picture of the design');
  await h.shot('f49_library');
  await page.click(`${top} .btn.primary`);
  await page.waitForTimeout(600);
  // the design has changes: the discard question first
  if (await page.locator(`${top} button:text-is("Don't Save")`).count()) await page.click(`${top} button:text-is("Don't Save")`);
  await page.waitForSelector(`${top} .drow:has(label:text-is("RunWidth")) input`);
  check(await page.locator(`${top} .drow:has(label:text-is("RunWidth")) input`).inputValue() === '24 in', 'RunWidth starts at the template\'s value');
  await page.fill(`${top} .drow:has(label:text-is("Design name")) input`, 'JOB 1042 run');
  await page.fill(`${top} .drow:has(label:text-is("RunWidth")) input`, '30 in');
  await h.shot('f49_values');
  await page.click(`${top} .btn.primary`);
  await settle(1500);
  const d = await page.evaluate(() => ({ name: window.jdcad.doc.name, path: window.jdcad.doc.path, dirty: window.jdcad.doc.dirty, feats: window.jdcad.doc.features.length, w: window.jdcad.doc.paramValue('RunWidth'), bodies: window.jdcad.vp.bodies.size }));
  check(d.name === 'JOB 1042 run' && !d.path && d.dirty, `a new unsaved design with its own name (${JSON.stringify(d)})`);
  check(d.feats === feats && d.bodies >= 1, 'the template\'s features, rebuilt');
  check(Math.abs(d.w - 30) < 1e-9, 'RunWidth is the value typed');

  const errs = h.logs.filter((l) => /pageerror|\[error\]/.test(l));
  check(!errs.length, `no page errors (${errs.join(' | ').slice(0, 400)})`);
} catch (e) {
  console.log('FAIL exception', e);
  process.exitCode = 1;
  await h.shot('f49_error').catch(() => {});
} finally {
  await h.close();
}
