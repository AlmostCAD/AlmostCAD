// The new AlmostPDF's, AlmostVector's and AlmostTakeoff's web builds (WebAssembly apps, built in their own repos) as the hub carries
// them: dist/almostpdf-rs/, dist/almostvector-rs/ and dist/almosttakeoff-rs/. The hub's pages run under a policy that refuses inline script, and each build's
// index.html starts the app from one inline <script type="module">: `moveInlineModule` takes that script out into a file and
// points the page at it. One helper for the three apps (tools/apdf-web.mjs, tools/avec-web.mjs and tools/atk-web.mjs name each one's settings).
import fs from 'node:fs';
import path from 'node:path';

/** The inline module scripts of `html` (no src) go to `file`; -> { html, js } (js '' when there was none). */
export function moveInlineModule(html, file = 'start.js') {
  const bodies = [];
  const out = String(html).replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (all, attrs, body) => {
    if (/\bsrc\s*=/i.test(attrs) || !/\btype\s*=\s*["']module["']/i.test(attrs) || !body.trim()) return all;
    bodies.push(body.trim());
    return bodies.length === 1 ? `<script type="module" src="./${file}"></script>` : '';
  });
  return { html: out, js: bodies.length ? `${bodies.join('\n\n')}\n` : '' };
}

/** Where a web build is: the folder `envVar` names, else ../<sibling>/<sub> beside this repo (sub: dist/web); '' when there is none. */
export function findWebBuild(root, env = process.env, { envVar = 'APDF_WEB_DIR', sibling = 'almostpdf-rs', sub = 'dist/web' } = {}) {
  const cands = [env[envVar], path.join(root, '..', sibling, ...sub.split('/'))].filter(Boolean).map((d) => path.resolve(d));
  return cands.find((d) => fs.existsSync(path.join(d, 'index.html'))) || '';
}

/**
 * Copies the build to `out` (its test page host.html left behind), its inline start-up script moved to start.js.
 * -> true when it was copied, false when there is no build (the hub then says the new engine is not installed).
 */
export function copyWebBuild(src, out) {
  if (!src) return false;
  fs.rmSync(out, { recursive: true, force: true });
  // (its own test page and the build tool's lock file stay behind)
  fs.cpSync(src, out, { recursive: true, filter: (f) => !['host.html', '.trunk-lock'].includes(path.basename(f)) });
  const idx = path.join(out, 'index.html');
  const { html, js } = moveInlineModule(fs.readFileSync(idx, 'utf8'));
  if (!js) throw new Error(`${idx} has no inline module script to move (the web build changed: tools/rs-web.mjs)`);
  fs.writeFileSync(idx, html);
  fs.writeFileSync(path.join(out, 'start.js'), js);
  return true;
}
