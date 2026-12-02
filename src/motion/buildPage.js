// The build instructions web page (Stage 13b): one .html file with the design's meshes, the steps, the parts each step
// puts on and its note, and the viewer script (buildview/viewer.js) — all inline, so it opens offline in any browser,
// on a phone or a PC, and can be mailed or texted as one file. Pure (no DOM): buildExport.js hands it the bodies and the
// viewer's code.
//
//   packModel(bodies) -> {q, bin, bodies}   bodies: [{name, color, off, positions, normals, indices, edges, runs?}] (model
//                        inches, Float32Arrays as the viewport keeps them; edges = segment end points). Positions and
//                        edge points are stored as 16-bit steps of the whole model's box, normals as bytes, indices as
//                        16 or 32 bits, one base64 string for all (`bin`); each body keeps its byte offsets and box.
//                        runs: a body with faces of their own appearances, [[first index, index count, '#rrggbb']]
//                        covering its index list (each face's colour, the body's colour between them).
//   buildPageHTML(data, viewerJs) -> html   data: {name, date, model, steps: [{name, note, bodies: [index], parts}],
//                        all: [{label, rows}], trails, view: {yaw, pitch, fov, ortho}, colors, icons}

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** base64 of bytes (browser and Node). */
export function toBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * A body's faces with appearances of their own as runs of its index list: [[first index, index count, '#rrggbb']] —
 * neighbouring triangles of one colour in one run, every triangle in one (the body's colour between its faces').
 * triFace: the face of each triangle; faceApps: Map face -> appearance id; colorOf(id) -> '#rrggbb'.
 */
export function faceRuns(triFace, faceApps, baseHex, colorOf) {
  const runs = [];
  const seen = new Map();
  const colorAt = (t) => {
    const a = faceApps.get(triFace[t]);
    if (!a) return baseHex;
    if (!seen.has(a)) seen.set(a, colorOf(a));
    return seen.get(a);
  };
  let start = 0, cur = null;
  for (let t = 0; t <= triFace.length; t++) {
    const c = t < triFace.length ? colorAt(t) : null;
    if (c !== cur) { if (cur !== null) runs.push([start * 3, (t - start) * 3, cur]); start = t; cur = c; }
  }
  return runs;
}

export function packModel(list) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const grow = (a) => {
    for (let i = 0; i < a.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = a[i + k];
        if (v < min[k]) min[k] = v;
        if (v > max[k]) max[k] = v;
      }
    }
  };
  for (const b of list) { grow(b.positions); grow(b.edges); }
  for (let k = 0; k < 3; k++) if (!Number.isFinite(min[k])) { min[k] = 0; max[k] = 0; }
  const step = [0, 1, 2].map((k) => (max[k] - min[k]) / 65535 || 1);

  const chunks = [];
  let size = 0;
  const put = (typed) => {
    const pad = (4 - (size % 4)) % 4; // every block starts on 4 bytes (16 / 32-bit views)
    if (pad) { chunks.push(new Uint8Array(pad)); size += pad; }
    const at = size;
    chunks.push(new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength));
    size += typed.byteLength;
    return at;
  };
  const quant = (a) => {
    const out = new Uint16Array(a.length);
    for (let i = 0; i < a.length; i++) {
      const k = i % 3;
      out[i] = Math.max(0, Math.min(65535, Math.round((a[i] - min[k]) / step[k])));
    }
    return out;
  };
  const r4 = (v) => Math.round(v * 1e4) / 1e4;

  const bodies = list.map((b) => {
    const nv = b.positions.length / 3;
    const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < b.positions.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = b.positions[i + k];
        if (v < bb[k]) bb[k] = v;
        if (v > bb[k + 3]) bb[k + 3] = v;
      }
    }
    if (!nv) bb.fill(0);
    const pos = put(quant(b.positions));
    const n8 = new Int8Array(b.normals.length);
    for (let i = 0; i < n8.length; i++) n8[i] = Math.max(-127, Math.min(127, Math.round(b.normals[i] * 127)));
    const nrm = put(n8);
    const wide = nv > 65535;
    const ix = wide ? Uint32Array.from(b.indices) : Uint16Array.from(b.indices);
    const idx = put(ix);
    const edg = put(quant(b.edges));
    return {
      name: b.name, color: b.color, off: (b.off || [0, 0, 0]).map(r4), box: bb.map(r4),
      pos: [pos, nv], nrm, idx: [idx, ix.length, wide ? 4 : 2], edg: [edg, b.edges.length / 3],
      // faces with appearances of their own: runs of the index list [first, count, '#rrggbb'] drawn in their colours
      ...(Array.isArray(b.runs) && b.runs.length ? { runs: b.runs.map(([first, count, color]) => [first, count, color]) } : {}),
    };
  });
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return { q: { min, step }, bin: toBase64(all), bodies };
}

/** Theme colours: the app's (src/styles/app.css) — light by default, dark when the phone or PC is set to dark. */
const THEME_LIGHT = `--app-bg:#dfe3e8;--bar-bg:#e8ebef;--panel-solid:#fafbfc;--panel-head:#eef1f4;--border:#d3d9df;--border-strong:#b9c2cc;
--text:#24303b;--text-dim:#5a6876;--text-faint:#8a96a3;--accent:#0a84d0;--accent-strong:#0670b3;--accent-soft:rgba(10,132,208,.16);
--orange:#f08a24;--hover:rgba(0,0,0,.06);--press:rgba(0,0,0,.11);--tb-bg2:#eef0f3;--canvas-top:#ffffff;--canvas-bot:#cfd8e1;
--label-bg:rgba(255,255,255,.95);--label-text:#1d2833;color-scheme:light`;
const THEME_DARK = `--app-bg:#06080d;--bar-bg:#090c12;--panel-solid:#0b0f16;--panel-head:#111720;--border:#1b2330;--border-strong:#2b3647;
--text:#e3e9f1;--text-dim:#95a5b9;--text-faint:#617288;--accent:#2f8fd8;--accent-strong:#1f7ac0;--accent-soft:rgba(47,143,216,.22);
--orange:#f08a24;--hover:rgba(130,170,220,.09);--press:rgba(130,170,220,.16);--tb-bg2:#10151d;--canvas-top:#1a2333;--canvas-bot:#05070b;
--label-bg:rgba(8,11,17,.92);--label-text:#f2f5f8;color-scheme:dark`;

const CSS = `:root{${THEME_LIGHT}}
@media (prefers-color-scheme:dark){:root{${THEME_DARK}}}
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{background:var(--app-bg);color:var(--text);font:400 13px/1.4 "Segoe UI","Artifakt Element",system-ui,-apple-system,Roboto,Arial,sans-serif;display:flex;flex-direction:column;height:100vh;height:100dvh;overflow:hidden}
button{font:inherit;color:inherit}
svg.ico{width:100%;height:100%;display:block;overflow:visible}
.top{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;padding:8px 14px 7px;background:var(--bar-bg);border-bottom:1px solid var(--border);flex:none}
.top h1{margin:0;font-size:13px;letter-spacing:.06em;font-weight:700}
.top .nm{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.top .meta{color:var(--text-dim);font-size:12px;text-align:right;white-space:nowrap}
main{flex:1;display:flex;min-height:0}
.view{position:relative;flex:1;min-width:0;background:linear-gradient(var(--canvas-top),var(--canvas-bot))}
.view canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none}
.vbtns{position:absolute;right:10px;top:10px;display:flex;gap:4px}
.vb{width:40px;height:40px;padding:8px;border-radius:4px;border:1px solid var(--border);background:var(--panel-solid);cursor:pointer}
.vb:hover{border-color:var(--text-faint);background:var(--hover)}
.vhint{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);max-width:calc(100% - 20px);padding:4px 12px;border-radius:4px;border:1px solid var(--border);background:var(--label-bg);color:var(--label-text);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;transition:opacity .4s}
.vhint.gone{opacity:0}
.nogl{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;color:var(--text-dim)}
.nogl[hidden]{display:none}
aside{width:340px;flex:none;display:flex;flex-direction:column;gap:2px;padding:10px 12px 14px;background:var(--panel-solid);border-left:1px solid var(--border);overflow-y:auto}
.cur{padding:2px 0 6px}
.where{color:var(--text-dim);font-size:12px}
.sname{font-size:15px;font-weight:600;line-height:1.3;margin-top:2px;overflow-wrap:anywhere}
.player{display:flex;gap:6px;padding-bottom:8px}
.pb{height:40px;min-width:40px;padding:0 10px;border-radius:4px;border:1px solid var(--border-strong);background:var(--tb-bg2);display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;font-weight:600}
.pb:hover{border-color:var(--text-faint);background:var(--hover)} .pb:active{background:var(--press)}
.pb .ico{width:16px;height:16px;flex:none}
.pb.wide{flex:1}
.pb.primary{background:var(--accent);border-color:var(--accent);color:#fff} .pb.primary:hover{background:var(--accent-strong)}
.pb[disabled]{opacity:.45;cursor:default;pointer-events:none}
.pb .p-pause{display:none} .pb.on .p-play{display:none} .pb.on .p-pause{display:block}
.sec{border-top:1px solid var(--border);padding-top:4px;margin-top:4px}
.sec[hidden]{display:none}
h2{margin:0 0 3px;height:24px;display:flex;align-items:center;font-size:11px;font-weight:700;letter-spacing:.04em;color:var(--text-dim)}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th{background:var(--panel-head);color:var(--text-dim);font-weight:600;font-size:11px;text-align:left;padding:5px 8px;border-bottom:1px solid var(--border);white-space:nowrap}
td{padding:4px 8px;border-bottom:1px solid var(--border);vertical-align:top}
.n{text-align:right;white-space:nowrap;width:1%}
tr.grp td{font-weight:700;background:var(--tb-bg2);color:var(--text-dim)}
.det{color:var(--text-dim);font-size:12px}
.key{display:flex;gap:6px;align-items:flex-start;margin-top:6px;color:var(--text-dim);font-size:12px}
.key[hidden]{display:none}
.sw{width:12px;height:12px;flex:none;margin-top:2px;border-radius:2px;background:var(--orange)}
.note{white-space:pre-wrap;line-height:1.45;overflow-wrap:anywhere}
.list{margin:0 -12px}
.row{display:flex;align-items:center;min-height:24px;padding:3px 12px;cursor:pointer}
.row:hover{background:var(--hover)}
.row.on{background:var(--accent-soft)}
.row .ri{width:18px;height:18px;flex:none;margin:0 5px 0 2px}
.row .rn{min-width:0;overflow-wrap:anywhere}
.row .rb{color:var(--text-faint);font-size:11px;flex:none;margin-left:6px}
.foot{margin-top:auto;padding-top:12px;color:var(--text-faint);font-size:11px}
@media (max-width:760px),(max-height:520px) and (max-width:1000px){
  body{height:auto;min-height:100%;overflow:auto}
  main{flex-direction:column}
  .view{flex:none;height:56vh;min-height:260px}
  aside{width:auto;border-left:0;border-top:1px solid var(--border);overflow:visible}
  .player{position:sticky;top:0;z-index:2;background:var(--panel-solid);padding-top:6px;margin-top:-6px}
  .vhint{white-space:normal;text-align:center;width:max-content}
}
@media (pointer:coarse){.row{min-height:40px}}`;

/** The page: header, the 3D view, the step column (filled in by the viewer from window.JDCAD_BUILD). */
export function buildPageHTML(data, viewerJs) {
  const I = data.icons || {};
  const ico = (k, cls = '') => (I[k] ? I[k].replace('<svg', `<svg class="ico${cls ? ` ${cls}` : ''}" aria-hidden="true" focusable="false"`) : '');
  // the data and the script go inside <script>: nothing in them may close it
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const js = String(viewerJs || '').replace(/<\/(script)/gi, '<\\/$1');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="generator" content="AlmostCAD">
<title>${esc(data.name)} – Build Instructions</title>
<style>${CSS}</style>
</head><body>
<header class="top"><div style="min-width:0"><h1>BUILD INSTRUCTIONS</h1><div class="nm">${esc(data.name)}</div></div><div class="meta">${esc(data.date)}</div></header>
<main>
<section class="view" id="view">
<canvas id="gl" tabindex="0" aria-label="3D model of ${esc(data.name)}"></canvas>
<div class="vbtns"><button class="vb" id="fit" title="Fit: the whole model in the window" aria-label="Fit">${ico('fit')}</button></div>
<div class="vhint" id="vhint">Drag to turn · scroll to zoom · right-drag to move · double-click to fit</div>
<div class="nogl" id="nogl" hidden>This browser cannot show the 3D model (WebGL is turned off). The steps and their parts are listed here.</div>
</section>
<aside id="side">
<div class="cur"><div class="where" id="where"></div><div class="sname" id="sname"></div></div>
<div class="player">
<button class="pb" id="first" title="Overview: everything pulled apart" aria-label="Overview">${ico('tl-first')}</button>
<button class="pb wide" id="back" title="Back one step" aria-label="Back">${ico('tl-prev')}<span>Back</span></button>
<button class="pb" id="play" title="Play the steps" aria-label="Play">${ico('tl-play', 'p-play')}${ico('tl-pause', 'p-pause')}</button>
<button class="pb wide primary" id="next" title="Next step" aria-label="Next"><span>Next</span>${ico('tl-next')}</button>
<button class="pb" id="last" title="Last step" aria-label="Last step">${ico('tl-last')}</button>
</div>
<div class="sec"><h2 id="partsHead">PARTS THIS STEP</h2><table><thead><tr><th class="n">Item</th><th class="n">Qty</th><th>Description</th></tr></thead><tbody id="parts"></tbody></table>
<div class="key" id="key"><span class="sw"></span><span id="keyText">Orange: the parts this step puts on.</span></div></div>
<div class="sec" id="noteSec" hidden><h2>NOTE</h2><div class="note" id="note"></div></div>
<div class="sec"><h2>STEPS</h2><div class="list" id="list"></div></div>
<div class="foot">Made with AlmostCAD · ${esc(data.date)}</div>
</aside>
</main>
<script>window.JDCAD_BUILD=${json};</script>
<script>${js}</script>
</body></html>
`;
}
