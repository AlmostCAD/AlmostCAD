// "Open-source licenses": the licenses of the open-source parts AlmostCAD is built from, shown in a window. The text is
// THIRD-PARTY-NOTICES.txt, written by the build (tools/notices.mjs) beside the pages and shipped with the program.
import { h, modal, toast } from './dom.js';

export const NOTICES_URL = 'THIRD-PARTY-NOTICES.txt';

/** The notices text (fetched beside the page); throws a sentence when it cannot be read. */
export async function loadNotices(base = (typeof location !== 'undefined' ? location.href : '')) {
  let res;
  try { res = await fetch(new URL(NOTICES_URL, base)); } catch (e) { throw new Error(`The license notices could not be read (${e.message}).`); }
  if (!res.ok) throw new Error(`The license notices could not be read (${res.status}).`);
  return res.text();
}

/** Show the notices in a window. */
export async function showLicenses() {
  let text;
  try { text = await loadNotices(); } catch (e) { toast(e.message, 'error'); return null; }
  const pre = h('pre', { class: 'lic-text', tabindex: '0', 'aria-label': 'Open-source licenses' });
  pre.textContent = text;
  return modal({ title: 'OPEN-SOURCE LICENSES', width: 820, cls: 'lic-modal', body: h('div', { class: 'lic-dlg' }, h('div', { class: 'sl-hint' }, 'AlmostCAD is free software under the Apache License 2.0. It is built with the open-source parts below; each keeps its own license.'), pre), buttons: [{ label: 'Close' }] });
}
