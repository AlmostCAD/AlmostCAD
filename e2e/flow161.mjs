// Open-source licenses (c135): Help > Open-source licenses opens the notices that ship with the program
// (dist/THIRD-PARTY-NOTICES.txt, made by the build from every bundle): the window names the Apache license for AlmostCAD
// itself, the kernel's LGPL notice with its source, and the packages the program is built from; no console errors.
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, logs } = h;
try {
  await page.evaluate(() => [...document.querySelectorAll(".ab-right .ab-btn")].filter((b) => b.offsetParent)[1].click());
  await page.waitForTimeout(400);
  const items = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item, .menu [role="menuitem"]')].map((e) => e.textContent.trim()));
  check(items.some((t) => t.startsWith('Open-source licenses')), `the Help menu lists Open-source licenses (${items.slice(0, 8).join(' | ')})`);
  await page.evaluate(() => { const it = [...document.querySelectorAll('.menu .menu-item, .menu [role="menuitem"]')].find((e) => e.textContent.trim().startsWith('Open-source licenses')); it?.click(); });
  await page.waitForSelector('.lic-modal .lic-text', { timeout: 15000 });
  const text = await page.evaluate(() => document.querySelector('.lic-modal .lic-text').textContent);
  check(text.length > 100000, `the notices are the whole file (${text.length} characters)`);
  check(/Open CASCADE/.test(text) && /Lesser General Public License/.test(text), 'the kernel\'s LGPL notice is in it');
  check(/github\.com\/Open-Cascade-SAS\/OCCT/.test(text), 'with where its source is');
  check(/Permission is hereby granted, free of charge/.test(text), 'and the MIT licenses of the packages');
  check(/Apache License 2\.0|Apache-2\.0/.test(text), 'and the Apache ones');
  check(await page.evaluate(() => /Apache License 2\.0/.test(document.querySelector('.lic-modal .sl-hint')?.textContent || '')), 'the window says AlmostCAD itself is under the Apache License 2.0');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(await page.evaluate(() => !document.querySelector('.lic-modal')), 'Escape closes it');
  const lic = await page.evaluate(async () => (await fetch('LICENSE')).ok && (await fetch('NOTICE')).ok);
  check(lic, 'LICENSE and NOTICE are served beside the notices');
  check(logs.length === 0, `no console errors (${logs.slice(0, 2).join(' / ')})`);
} finally { await h.close(); }
