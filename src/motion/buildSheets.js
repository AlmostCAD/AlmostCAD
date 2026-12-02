// Build sheets (Stage 13b): the build steps printed 11 x 17 landscape, like the shop drawings. A cover with the design
// pulled apart and the list of steps; the bill of materials; then one page per step: the picture (the steps before it
// in place, the step's own parts orange and pulled out, trail lines to where they go), PARTS THIS STEP and its note.
// Pure (no DOM): the pictures come in as PNG data URLs (buildExport.js takes them off the viewport); host.printPdf turns
// the HTML into the PDF. Written like the other printed reports (cut list, bill of materials, fab check).
//
//   PICTURE                          the picture box of the cover and step pages (inches) and the pixels per inch
//   buildSheetsHTML(data) -> html    data: {docName, date, cover, steps: [{name, note, parts, picture, apart, trails}],
//                                    bom}; parts: [{item, qty, desc, detail}]; bom: [{label, rows: [{item, qty, desc,
//                                    detail, material}]}]; apart: the step's parts are drawn pulled out (trails: with
//                                    trail lines)
//   buildSheetsJob(data)  -> host.printPdf / printPdfTo options (17 x 11, one page box per sheet)

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const SHEET = { w: 17, h: 11 };
/** The picture box (page less its .4" edges, the heading and the 4.8" column beside it) and the pixels per inch taken. */
export const PICTURE = { w: 11.1, h: 9.5, dpi: 150 };
const BOM_ROWS = 30;   // rows a bill of materials page holds (a section heading counts as a row)
const STEP_ROWS = 34;  // steps the cover lists beside the picture; more go on pages of their own
const PART_ROWS = 28;  // parts a step page lists; more are counted under the table

const pieces = (parts) => parts.reduce((n, p) => n + (Number(p.qty) || 0), 0);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const CSS = `@page{size:${SHEET.w}in ${SHEET.h}in;margin:0}
*{box-sizing:border-box} html,body{margin:0;padding:0;background:#fff}
body{font:11px/1.35 "Segoe UI",Arial,sans-serif;color:#111}
.pg{width:${SHEET.w}in;height:${SHEET.h}in;padding:.4in;display:flex;flex-direction:column;overflow:hidden;page-break-after:always;break-after:page}
.pg:last-child{page-break-after:auto;break-after:auto}
.hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:10px;flex:none}
.hd h1{font-size:18px;margin:0;letter-spacing:.06em} .hd .meta{text-align:right;color:#333}
.bd{flex:1;display:flex;gap:.3in;min-height:0}
.pic{width:${PICTURE.w}in;height:${PICTURE.h}in;flex:none;display:flex;align-items:center;justify-content:center}
.pic img{display:block;max-width:100%;max-height:100%}
.side{flex:1;min-width:0;overflow:hidden}
h2{font-size:13px;margin:0 0 6px;letter-spacing:.05em} h2.next{margin-top:16px}
table{border-collapse:collapse;width:100%} th,td{border:1px solid #777;padding:3px 6px;text-align:left;vertical-align:top}
th{background:#e8e8e8;font-weight:600} td.n,th.n{text-align:right;white-space:nowrap}
tr.grp td{font-weight:700;background:#f0f0f0;letter-spacing:.05em} tfoot td{font-weight:600;background:#f4f4f4}
.key{display:flex;gap:6px;align-items:flex-start;margin-top:8px;color:#333} .sw{width:12px;height:12px;flex:none;margin-top:1px;background:#f08a24}
.nt{white-space:pre-wrap;font-size:12px;line-height:1.45} .more{color:#444;margin-top:4px} .hint{color:#444;margin-top:8px}`;

const page = (title, sub, meta, body) => `<div class="pg"><div class="hd"><div><h1>${esc(title)}</h1><div>${esc(sub)}</div></div><div class="meta">${meta.map(esc).join('<br>')}</div></div>${body}</div>`;
const picture = (src) => `<div class="pic">${src ? `<img src="${src}" alt="">` : ''}</div>`;

/** The bill of materials as table rows (section headings included), cut into pages of BOM_ROWS. */
function bomPages(bom) {
  const rows = [];
  for (const sec of bom) {
    rows.push(`<tr class="grp"><td colspan="5">${esc(sec.label)}</td></tr>`);
    for (const r of sec.rows) rows.push(`<tr><td class="n">${esc(r.item)}</td><td class="n">${esc(r.qty)}</td><td>${esc(r.desc)}</td><td>${esc(r.detail)}</td><td>${esc(r.material)}</td></tr>`);
  }
  const pages = [];
  for (let i = 0; i < rows.length; i += BOM_ROWS) pages.push(rows.slice(i, i + BOM_ROWS));
  return pages;
}

/** What the orange in a step's picture means: pulled out (and the dashed lines) only when the step's parts are. */
const keyText = (s) => `Orange: the parts this step puts on${s.apart ? `, shown pulled out${s.trails ? '; the dashed lines show where they go' : ''}` : ''}.`;

const stepRows = (steps, from = 0, to = steps.length) => steps.slice(from, to)
  .map((s, i) => `<tr><td class="n">${from + i + 1}</td><td>${esc(s.name)}</td><td class="n">${pieces(s.parts)}</td></tr>`).join('');
const stepTable = (rows) => `<table><thead><tr><th class="n">Step</th><th>What goes on</th><th class="n">Pieces</th></tr></thead><tbody>${rows}</tbody></table>`;

export function buildSheetsHTML({ docName = 'Untitled', date = new Date(), cover = '', steps = [], bom = [] } = {}) {
  const d = date instanceof Date ? date : new Date(date);
  const when = d.toLocaleDateString();
  const n = steps.length;
  const total = bom.reduce((t, sec) => t + pieces(sec.rows), 0);
  const counts = `${plural(n, 'step')} · ${plural(total, 'piece')}`;
  const out = [];

  // the cover: the design pulled apart, and the steps beside it (on pages of their own when there are many)
  const bomList = bomPages(bom);
  const bomAt = bomList.length ? 2 + (n > STEP_ROWS ? Math.ceil(n / (STEP_ROWS * 2)) : 0) : 0; // step list pages hold two columns
  const bomHint = bomAt ? `<div class="hint">The bill of materials is on page ${bomAt}${bomList.length > 1 ? `–${bomAt + bomList.length - 1}` : ''}.</div>` : '';
  const listed = n <= STEP_ROWS;
  out.push(page('BUILD INSTRUCTIONS', docName, [when, counts], `<div class="bd">${picture(cover)}<div class="side">
    <h2>STEPS</h2>${listed ? stepTable(stepRows(steps)) : `<div class="more">${plural(n, 'step')}: the list is on the next page${n > STEP_ROWS * 2 ? 's' : ''}.</div>`}${bomHint}</div></div>`));
  if (!listed) {
    for (let i = 0; i < n; i += STEP_ROWS * 2) {
      // two columns of steps a page
      const col = (a) => (a < n ? stepTable(stepRows(steps, a, Math.min(n, a + STEP_ROWS))) : '');
      out.push(page('BUILD INSTRUCTIONS', docName, [when, i ? 'Steps (continued)' : 'Steps'], `<div class="bd"><div class="side"><h2>STEPS</h2>${col(i)}</div><div class="side"><h2>&nbsp;</h2>${col(i + STEP_ROWS)}</div></div>`));
    }
  }

  // the bill of materials
  bomList.forEach((rows, i) => {
    const foot = i === bomList.length - 1 ? `<tfoot><tr><td></td><td class="n">${total}</td><td colspan="3">Total</td></tr></tfoot>` : '';
    out.push(page('BILL OF MATERIALS', docName, [when, `${plural(total, 'piece')}${bomList.length > 1 ? ` · page ${i + 1} of ${bomList.length}` : ''}`],
      `<table><thead><tr><th class="n">Item</th><th class="n">Qty</th><th>Description</th><th>Detail</th><th>Material</th></tr></thead><tbody>${rows.join('')}</tbody>${foot}</table>`));
  });

  // a page per step
  steps.forEach((s, i) => {
    const shown = s.parts.slice(0, PART_ROWS);
    const rest = s.parts.slice(PART_ROWS);
    const parts = s.parts.length
      ? `<table><thead><tr><th class="n">Item</th><th class="n">Qty</th><th>Description</th><th>Detail</th></tr></thead><tbody>${shown.map((r) => `<tr><td class="n">${esc(r.item)}</td><td class="n">${esc(r.qty)}</td><td>${esc(r.desc)}</td><td>${esc(r.detail)}</td></tr>`).join('')}</tbody></table>
        ${rest.length ? `<div class="more">+ ${plural(rest.length, 'more item')} (${plural(pieces(rest), 'piece')}): see the bill of materials.</div>` : ''}`
      : '<div class="more">Nothing to count in this step.</div>';
    const note = String(s.note || '').trim();
    out.push(page(`STEP ${i + 1} OF ${n}`, s.name, [docName, `${when} · ${plural(pieces(s.parts), 'piece')}`], `<div class="bd">${picture(s.picture)}<div class="side">
      <h2>PARTS THIS STEP</h2>${parts}
      <div class="key"><span class="sw"></span><span>${esc(keyText(s))}</span></div>
      ${note ? `<h2 class="next">NOTE</h2><div class="nt">${esc(note)}</div>` : ''}</div></div>`));
  });

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(docName)} – Build Instructions</title><style>${CSS}</style></head><body>${out.join('')}</body></html>`;
}

/** host.printPdf options: 17 x 11 pages, no printer margins (each sheet is its own page box). */
export function buildSheetsJob(data) {
  const html = buildSheetsHTML(data);
  return {
    html, pageSize: { width: Math.round(SHEET.w * 25400), height: Math.round(SHEET.h * 25400) }, landscape: true, preferCSSPageSize: true,
    margins: { top: 0, right: 0, bottom: 0, left: 0 }, defaultName: `${data.docName || 'Untitled'} build instructions.pdf`,
    pages: (html.match(/class="pg"/g) || []).length,
  };
}
