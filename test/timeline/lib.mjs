// Opening a design in Node the way the app does (0.103.0's timeline tests and the fixture maker): Doc.parse, the real
// Regenerator with the document's resolvers, sketches solved by planegcs, the kernel's handlers called as the worker
// calls them (copies in, copies out). Only functions here: node --test runs every file under test/.
import path from 'node:path';

/**
 * The modules of a source tree (root: the folder holding src/ and node_modules/; another version's tree can be given),
 * the kernel and the sketch solver started. -> { Doc, Regenerator, handlers, root }
 */
export async function loadTree(root) {
  const m = (p) => import(path.join(root, p));
  const [{ Doc }, { Regenerator }, { handlers }, solver, sheet] = await Promise.all([
    m('src/doc/document.js'), m('src/doc/regen.js'), m('src/kernel/engine.js'), m('src/sketch/solver.js'), m('src/sheet/resolve.js'),
  ]);
  if (!loadTree.ready?.has(root)) {
    await handlers.init({ wasmUrl: path.join(root, 'node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
    await solver.initSolver(path.join(root, 'node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm'));
    sheet.registerSheetResolvers();
    (loadTree.ready ||= new Set()).add(root);
  }
  return { Doc, Regenerator, handlers, root };
}

/** A stand-in for the app around a document: what the Regenerator asks of it. */
export function standIn(tree, doc) {
  const app = {
    doc, prefs: {}, emit() {}, applyDisplay() {},
    faultText: null,
    kernel: {
      async call(name, args) {
        let r = await tree.handlers[name](structuredClone(args));
        if (r && r.transfer && Object.hasOwn(r, 'result')) r = r.result;
        return r === undefined ? r : structuredClone(r);
      },
    },
  };
  app.regen = new tree.Regenerator(app);
  return app;
}

/** Open a saved design's text as the app does (the first rebuild learns the names of older picks). -> app */
export async function openText(tree, text) {
  const doc = tree.Doc.parse(text);
  const app = standIn(tree, doc);
  app.regen.learn = true;
  await quiet(() => app.regen.run(0, { full: true }));
  return app;
}

/** What a design is after its rebuild: each step's status, each body's numbers (volume, area, centre, box, counts). */
export async function measure(tree, app) {
  const doc = app.doc;
  const steps = doc.features.map((f) => ({ id: f.id, name: f.name, type: f.type, status: app.regen.status.get(f.id)?.status || null }));
  const index = doc.marker - 1;
  const all = tree.handlers.display({ index, quality: 0.3 }).result.all;
  const bodies = [];
  for (const b of all) {
    const mp = await tree.handlers.massProps({ index, bodyId: b.id });
    const ts = tree.handlers.topoSigs({ index, bodyId: b.id });
    bodies.push({ id: b.id, kind: b.kind, volume: mp.volume, area: mp.area, center: mp.center, bbox: mp.bbox, faces: ts.faces.length, edges: ts.edges.length });
  }
  bodies.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { steps, bodies };
}

/** Run fn with the kernel's console notes muted (a failed step logs its OpenCascade reason). */
export async function quiet(fn) {
  const warn = console.warn, log = console.log;
  console.warn = () => {}; console.log = () => {};
  try { return await fn(); } finally { console.warn = warn; console.log = log; }
}
