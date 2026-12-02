// 0.18.0 Appearance (MODIFY > Appearance, key A), asserted in the real app with the pointer as a person uses it:
//  1 A opens the dialog: Apply To, IN THIS DESIGN (what the bodies show: their physical materials' finishes), LIBRARY
//    (JDcad Appearances in folders, My Appearances, Favorites, a search); Close only; the balls are drawn
//  2 a library swatch dragged onto a body in the canvas: the body takes it (one undo step), the drag lights its target,
//    Escape lets go of a drag; Ctrl+Z with the dialog open takes it back and the dialog stays
//  3 onto browser rows: a component (Keep / Remove when something inside has its own), the design's own row
//  4 Faces: a face takes its own (drawn in runs of the body's triangles), kept when its body gets one (Keep), found
//    again after a rebuild; Quality draws the finishes, Performance their plain colours
//  5 EDIT APPEARANCE: live on every body showing it, Cancel puts it back, Done is one step; the library stays as it was
//  6 the swatch menus: Duplicate, Delete (only unused), Select Objects Applied To, Favorites, Copy to My Appearances,
//    Unassign and Delete, Delete All Unused; one In This Design swatch dropped on another replaces it, a library one
//    dropped into In This Design is added
//  7 the browser's and the canvas's Remove Appearance Override; Move/Copy's copy shows its source's; save and open again;
//    the appearance tool beside the open dialog; Close frees the swatch renderer; no console errors
//  8 what the independent functional check found: Escape lets go of a drag for good; a change that changes nothing
//    leaves no undo step; EDIT APPEARANCE waits for Done and its Ctrl+Z keeps the redo list; the tool's refusals; a
//    component's copy shows the component's finish; a face keeps its finish when a dimension moves it far
import { launch } from './harness.mjs';

const h = await launch({ width: 1400, height: 900, theme: 'dark' });
const { page, check } = h;
const watchdog = setTimeout(() => { console.log('FAIL flow34 watchdog'); process.exit(1); }, 900000);
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const idOf = (name) => page.evaluate((name) => { const a = window.jdcad; return [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === name); }, name);
/** What a body shows: where its appearance comes from, the plain look's colour, the material type, its faces' own. */
const showOf = (name) => page.evaluate((name) => {
  const a = window.jdcad, id = [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === name), b = a.vp.bodies.get(id);
  const mats = Array.isArray(b.mesh.material) ? b.mesh.material : [b.mesh.material];
  return { ...a.appearanceOfBody(id), color: mats[0].color.getHexString(), type: mats[0].type, mats: mats.length, groups: b.mesh.geometry.groups.length, faces: b.faceApps ? [...b.faceApps] : [] };
}, name);
const undoLabels = () => page.evaluate(() => window.jdcad.doc.history.undoStack.map((s) => s.label));
const dialogOpen = () => page.evaluate(() => window.jdcad.command?.id === 'appearance' && !!document.querySelector('.cmd-dialog .ap-design'));
/** The dialog drawn again after the last change (it redraws on the next frame; SwiftShader can make that frame late). */
const dialogSettled = () => page.waitForFunction(() => { const c = window.jdcad.command; return !c?.dirty || (!c.frame && !c.dirty.design && !c.dirty.library); }, null, { timeout: 60000 });
const designIds = async () => { await dialogSettled(); return page.evaluate(() => [...document.querySelectorAll('.ap-design .ap-sw')].map((t) => t.dataset.id)); };
/** A swatch's middle on screen (scrolled into view first). */
const swatchAt = async (id, where) => { await dialogSettled(); return page.evaluate(([id, where]) => {
  const t = document.querySelector(`.ap-sw[data-id="${id}"][data-where="${where}"]`);
  if (!t) return null;
  t.scrollIntoView({ block: 'nearest' });
  const r = t.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + 22 };
}, [id, where]); };
/** A model point on screen (inches), where the canvas itself is under the pointer (not a window over it). */
const screenOf = async (p) => {
  const q = await page.evaluate((p) => { const vp = window.jdcad.vp, s = vp.toScreen(p), r = vp.dom.getBoundingClientRect(); const x = r.left + s.x, y = r.top + s.y; return { x, y, bare: document.elementFromPoint(x, y) === vp.dom }; }, p);
  if (!q.bare) throw new Error(`[${p}] is under a window on screen`);
  return q;
};
const rowOf = (sel) => page.evaluate((sel) => { const r = document.querySelector(sel); if (!r) return null; r.scrollIntoView({ block: 'nearest' }); const b = r.getBoundingClientRect(); return { x: b.left + Math.min(90, b.width / 2), y: b.top + b.height / 2 }; }, sel);
/** Drag from a point to another as a person would: press, a little travel, the way there, let go. */
async function drag(from, to, { before = null } = {}) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 6, from.y + 6, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.waitForTimeout(150);
  const seen = before ? await before() : null;
  await page.mouse.up();
  await page.waitForTimeout(300);
  return seen;
}
const askOpen = () => page.evaluate(() => { const m = [...document.querySelectorAll('.modal')].pop(); return m ? { title: m.querySelector('.mh-title')?.textContent, text: m.querySelector('.modal-body')?.textContent, buttons: [...m.querySelectorAll('.modal-foot .btn')].map((b) => b.textContent) } : null; });
const answer = async (label) => {
  const p = await page.evaluate((label) => { const b = [...[...document.querySelectorAll('.modal')].pop().querySelectorAll('.modal-foot .btn')].find((x) => x.textContent === label); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, label);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(400);
};
const menuRows = () => page.evaluate(() => [...(document.querySelector('.menu')?.querySelectorAll('.menu-item') || [])].map((r) => ({ label: r.querySelector('.mi-label').textContent, disabled: r.getAttribute('aria-disabled') === 'true' })));
const clickRow = async (label) => {
  const p = await page.evaluate((label) => { const r = [...document.querySelectorAll('.menu .menu-item')].find((x) => x.querySelector('.mi-label').textContent === label); if (!r) return null; const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, label);
  if (!p) throw new Error(`no menu row ${label}`);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(400);
};
const facesSettled = () => page.waitForFunction(() => window.jdcad._faceTok && !window.jdcad.regen?.running, null, { timeout: 30000 }).then(() => page.waitForTimeout(400));

const SATIN = 'metal.steel.satin', BLACK = 'metal.steel.black-oxide', RED = 'paint.powder.safety-red', BLUE = 'paint.powder.gloss-blue', ZINC = 'metal.plated.zinc-yellow';
try {
  // a galvanized plate at the top level; a stainless block and an aluminum post in a component Frame; a vinyl tab in
  // a component Bracket inside Frame
  const parts = [[{ type: 'rectangle', id: 'p', corner: 'origin', size: [14, 9] }, 0.5, 'st_galv', 'Plate'], [{ type: 'rectangle', id: 'b', corner: [1.5, 3.5], size: [3, 3] }, 3.5, 'ss304', 'Block'],
    [{ type: 'circle', id: 'c', center: [8, 6], diameter: 2 }, 5, 'al6061', 'Post'], [{ type: 'rectangle', id: 't', corner: [10.5, 1], size: [2, 2] }, 1.5, 'vinyl_red', 'Tab']];
  let n = 0;
  for (const [g, d, m, name] of parts) {
    n++;
    await ok('create_sketch', { plane: 'XY', geometry: [g] }, `sketch ${n}`);
    await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: `Sketch${n}` }, d1: d, ...(n > 1 ? { op: 'new' } : {}) } }, `extrude ${name}`);
    await ok('rename', { body: `Body${n}`, name }, `name ${name}`);
    await ok('physical_material', { bodies: [name], material: m }, `${name} is ${m}`);
  }
  await ok('add_feature', { command: 'component.new', inputs: { type: 'bodies', bodies: ['Block', 'Post', 'Tab'], name: 'Frame' } }, 'component Frame');
  await ok('add_feature', { command: 'component.new', inputs: { type: 'bodies', bodies: ['Tab'], name: 'Bracket', parent: 'Frame' } }, 'component Bracket inside Frame');
  await ok('set_view', { view: 'iso' });
  await settle();
  await page.evaluate(() => { const vp = window.jdcad.vp; vp.fitAll(); vp.nav.dist *= 0.85; vp.nav.changed(); });
  await frame();
  const frameId = await page.evaluate(() => window.jdcad.components().find((c) => window.jdcad.compName(c.id) === 'Frame').id);
  const undo0 = (await undoLabels()).length;

  // ---- 1 A opens the dialog
  // MODIFY's menu: Appearance after Physical Material (its order)
  const mod = await page.evaluate(() => { const l = [...document.querySelectorAll('.tb-group-label')].find((e) => e.textContent.startsWith('MODIFY')); const r = l.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(mod.x, mod.y);
  await page.waitForTimeout(300);
  const modRows = (await menuRows()).map((r) => r.label);
  check(modRows.indexOf('Appearance') === modRows.indexOf('Physical Material') + 1, `MODIFY > Appearance, after Physical Material (${modRows.join(', ')})`);
  await page.keyboard.press('Escape');
  const cv = await page.evaluate(() => { const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 40 }; });
  await page.mouse.click(cv.x, cv.y);   // empty canvas: the keys go to the app
  await page.keyboard.press('a');
  await page.waitForFunction(() => window.jdcad.command?.id === 'appearance', null, { timeout: 60000 }); // the swatch balls are drawn first: the software GL can lag
  await page.waitForTimeout(500);
  const d1 = await page.evaluate(() => {
    const dl = document.querySelector('.cmd-dialog');
    return {
      title: dl.querySelector('.fp-title').textContent, icon: !!dl.querySelector('.fp-title .ico-wrap svg'),
      applyTo: [...dl.querySelectorAll('.seg button')].map((b) => `${b.title}${b.classList.contains('on') ? '*' : ''}`),
      groups: [...dl.querySelectorAll('.dgroup-head')].map((g) => g.textContent),
      libraries: [...dl.querySelectorAll('.ap-lib, select.inp')].length && [...dl.querySelector('select.inp').options].map((o) => o.textContent),
      search: dl.querySelector('.ap-search input')?.placeholder, folders: [...dl.querySelectorAll('.ap-folder')].map((r) => r.textContent),
      ok: dl.querySelector('.fpanel-foot .btn.primary').textContent, cancelShown: [...dl.querySelectorAll('.fpanel-foot .btn')].filter((b) => b.style.display !== 'none').length,
      menu: (() => { const W = window.jdcad.cmds.get('appearance'); return { key: W.key, label: W.label }; })(),
    };
  });
  check(d1.title === 'APPEARANCE' && d1.icon, `the APPEARANCE dialog opens on A (${d1.title})`);
  check(d1.applyTo.join('|') === 'Bodies/Components*|Faces', `Apply To: Bodies/Components (on) or Faces (${d1.applyTo.join(', ')})`);
  check(d1.groups.join('|') === 'IN THIS DESIGN|LIBRARY', `IN THIS DESIGN and LIBRARY (${d1.groups.join(', ')})`);
  check(d1.libraries.join('|') === 'AlmostCAD Appearances|My Appearances|Favorites' && d1.search === 'Search', `the libraries and the search (${d1.libraries})`);
  check(d1.folders.join('|') === 'Metal(34)|Paint(12)|Plastic(8)|Rubber(2)|Glass(3)|Other(4)', `the library's folders, closed (${d1.folders.join(', ')})`);
  check(d1.ok === 'Close' && d1.cancelShown === 1, 'Close only (like Measure)');
  check(d1.menu.key === 'a' && d1.menu.label === 'Appearance', 'MODIFY > Appearance, key A');
  const inDesign0 = await designIds();
  check(inDesign0.join('|') === 'metal.galvanized.regular|metal.stainless.2b|metal.aluminum.mill|plastic.vinyl-red', `IN THIS DESIGN: what the bodies show, in browser order (${inDesign0.join(', ')})`);
  await page.waitForFunction(() => [...document.querySelectorAll('.ap-design .ap-ball')].every((i) => /^data:image\/png/.test(i.src)), null, { timeout: 60000 });
  check(true, 'the In This Design balls are drawn');

  // ---- 2 a library swatch onto a body in the canvas
  for (const p of ['Metal', 'Metal/Steel']) { const r = await rowOf(`.ap-folder[data-path="${p}"]`); await page.mouse.click(r.x, r.y); await page.waitForTimeout(250); }
  check(await page.evaluate(() => document.querySelectorAll('.ap-lib .ap-sw').length) === 10, 'Metal > Steel opens: its ten swatches');
  check(await page.evaluate(() => window.jdcad.prefs.appearance.open.join('|')) === 'Metal|Metal/Steel', 'the open folders are remembered');
  const blockTop = await screenOf([3, 5, 3.5]);
  // Escape lets go of a drag: nothing changes, the dialog stays
  let from = await swatchAt(BLACK, 'jdcad');
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 }); await page.mouse.move(blockTop.x, blockTop.y, { steps: 8 });
  const lit = await page.evaluate(() => ({ ghost: !!document.querySelector('.ap-ghost'), hover: (window.jdcad.vp.hl.hover || []).map((x) => x.bodyId) }));
  const blockId = await idOf('Block');
  check(lit.ghost && lit.hover.length === 1 && lit.hover[0] === blockId, 'dragging: a ghost ball, the body under it lit');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(300);
  check(!(await page.evaluate(() => !!document.querySelector('.ap-ghost'))) && await dialogOpen() && (await undoLabels()).length === undo0, 'Escape lets go of the drag: nothing applied, the dialog stays');
  from = await swatchAt(BLACK, 'jdcad');
  await drag(from, blockTop);
  let s = await showOf('Block');
  check(s.id === BLACK && s.source === 'body' && s.color === '1f2124', `dropped on the block: Steel - Black Oxide, its plain colour (${JSON.stringify(s)})`);
  check((await undoLabels()).slice(undo0).join('|') === 'Apply appearance', 'one undo step: Apply appearance');
  check((await designIds()).includes(BLACK) && !(await designIds()).includes('metal.stainless.2b'), 'In This Design: black oxide in, 2B stainless (only the block showed it) out');
  check(await page.evaluate((b) => !!window.jdcad.doc.data.appearances?.[b], BLACK), 'the applied appearance is copied into the design');
  // Ctrl+Z with the dialog open: taken back, the dialog stays
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  s = await showOf('Block');
  check(s.id === 'metal.stainless.2b' && s.source === 'default' && await dialogOpen(), `Ctrl+Z inside the dialog takes it back; the dialog stays (${s.id})`);
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(500);
  check((await showOf('Block')).id === BLACK, 'Ctrl+Y puts it back');

  // ---- 3 browser rows: a component (Keep / Remove), the design's row
  const frameRow = await rowOf(`#browser .tree-row[data-comp="${frameId}"]`);
  from = await swatchAt(BLACK, 'design');
  await page.evaluate(() => { document.querySelector('.ap-search input').value = 'safety red'; document.querySelector('.ap-search input').dispatchEvent(new Event('input')); });
  await page.waitForTimeout(400);
  check((await page.evaluate(() => [...document.querySelectorAll('.ap-lib .ap-sw')].map((t) => t.dataset.id))).join('|') === RED, 'the search narrows the library to Paint - Safety Red');
  from = await swatchAt(RED, 'jdcad');
  const litRow = await drag(from, frameRow, { before: () => page.evaluate(() => document.querySelector('#browser .tree-row.ap-drop')?.textContent) });
  check(/Frame/.test(litRow || ''), `the Frame row lights under the drag (${litRow})`);
  let q = await askOpen();
  check(q?.title === 'Apply appearance' && q.buttons.join('|') === 'Keep|Remove' && /Some parts of Frame have appearances of their own \(1 body\)/.test(q.text), `Keep / Remove asked (${q?.text})`);
  await answer('Keep');
  s = await showOf('Block');
  const post = await showOf('Post');
  check(s.id === BLACK && post.id === RED && post.source === 'component', `Keep: the block keeps black oxide, the post takes the component's red (${post.id}, ${post.source})`);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  check((await showOf('Post')).id === 'metal.aluminum.mill', 'undone');
  await drag(await swatchAt(RED, 'jdcad'), frameRow);
  await answer('Remove');
  check((await showOf('Block')).id === RED && (await showOf('Tab')).id === RED, 'Remove: all of Frame shows red');
  // a closed question applies nothing
  await drag(await swatchAt(RED, 'jdcad'), await rowOf('#browser .tree-row[data-key="root"]'));
  q = await askOpen();
  check(/Some parts of Untitled have appearances of their own \(1 component\)/.test(q?.text || ''), `the design's row: Frame has its own (${q?.text})`);
  await answer('Keep');
  check((await showOf('Plate')).id === RED && (await showOf('Plate')).source === 'top' && (await showOf('Post')).source === 'component', 'dropped on the design\'s row, Keep: the plate (none of its own) shows it, Frame keeps its own');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  check((await showOf('Block')).id === BLACK && (await showOf('Plate')).source === 'default' && (await showOf('Post')).source === 'default', 'two undos: the plate and Frame as before');
  // Frame red again, the block keeping its black oxide (what the next steps start from)
  await drag(await swatchAt(RED, 'jdcad'), frameRow);
  await answer('Keep');
  check((await showOf('Post')).id === RED && (await showOf('Block')).id === BLACK, 'Frame red, the block black oxide');
  await page.evaluate(() => { const i = document.querySelector('.ap-search input'); i.value = ''; i.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(400);

  // ---- 4 Faces
  const faceBtn = await page.evaluate(() => { const b = [...document.querySelectorAll('.cmd-dialog .seg button')].find((x) => x.title === 'Faces'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(faceBtn.x, faceBtn.y);
  check(await page.evaluate(() => window.jdcad.prefs.appearance.applyTo) === 'faces', 'Apply To: Faces (remembered)');
  for (const p of ['Paint']) { const r = await rowOf(`.ap-folder[data-path="${p}"]`); await page.mouse.click(r.x, r.y); await page.waitForTimeout(200); }
  const pp = await rowOf('.ap-folder[data-path="Paint/Powder Coat"]');
  await page.mouse.click(pp.x, pp.y); await page.waitForTimeout(300);
  const plateTop = await screenOf([2.5, 1.2, 0.5]);
  await drag(await swatchAt(BLUE, 'jdcad'), plateTop);
  await facesSettled();
  s = await showOf('Plate');
  check(s.id === 'metal.galvanized.regular' && s.faces.length === 1 && s.faces[0][1] === BLUE && s.mats === 2 && s.groups >= 2, `Faces: the plate's top face takes gloss blue, the rest stays galvanized (${JSON.stringify(s)})`);
  const groupsCover = await page.evaluate((id) => { const g = window.jdcad.vp.bodies.get(id).mesh.geometry; return g.groups.reduce((n, x) => n + x.count, 0) === g.index.count; }, await idOf('Plate'));
  check(groupsCover, 'the face runs cover every triangle once');
  const entry = await page.evaluate((id) => window.jdcad.doc.data.bodies[id].faceAppearances, await idOf('Plate'));
  check(entry?.length === 1 && entry[0].ref.kind === 'face' && entry[0].ref.sig?.t === 'PLANE', 'kept by the face\'s signature');
  // the plate itself given another one: Keep keeps the face
  const bodyBtn = await page.evaluate(() => { const b = [...document.querySelectorAll('.cmd-dialog .seg button')].find((x) => x.title === 'Bodies/Components'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(bodyBtn.x, bodyBtn.y);
  const galFrom = await swatchAt('metal.galvanized.regular', 'design');
  const galSeen = await drag(galFrom, plateTop, { before: () => page.evaluate(() => JSON.stringify({ t: window.jdcad.command?.drag?.target, el: document.elementFromPoint(...window.__pt || [0, 0])?.className })) });
  q = await askOpen();
  if (!q) console.log('DEBUG drop', JSON.stringify(galFrom), JSON.stringify(plateTop), galSeen);
  check(/Some faces of Plate have appearances of their own/.test(q?.text || ''), `the plate with a face of its own: Keep / Remove (${q?.text})`);
  await answer('Keep');
  await facesSettled();
  s = await showOf('Plate');
  check(s.faces.length === 1 && s.faces[0][1] === BLUE, 'Keep: the face stays blue');
  // a rebuild (the plate thicker): the face found again
  await page.evaluate(() => document.querySelector('.cmd-dialog .fpanel-foot .btn.primary').click());
  await page.waitForTimeout(300);
  check(!(await dialogOpen()), 'Close closes it');
  await ok('edit_feature', { feature: 'Extrude1', inputs: { d1: '0.75 in' } }, 'the plate made thicker');
  await settle();
  await facesSettled();
  s = await showOf('Plate');
  check(s.faces.length === 1 && s.faces[0][1] === BLUE, `after the rebuild the top face is found again (${JSON.stringify(s.faces)})`);
  const faceTop = await page.evaluate((id) => { const a = window.jdcad, b = a.vp.bodies.get(id), i = b.faceApps && [...b.faceApps.keys()][0]; const fr = b.data.faceRanges; const s0 = fr[i * 2]; const k = b.data.indices[s0]; return b.data.positions[k * 3 + 2]; }, await idOf('Plate'));
  check(Math.abs(faceTop - 0.75) < 1e-6, `it is still the top face (z ${faceTop})`);

  // Quality: the finishes; Performance: the plain colours
  await ok('display_settings', { action: 'set', graphics_preset: 'quality' });
  await frame();
  const qb = await page.evaluate((id) => { const b = window.jdcad.vp.bodies.get(id); const m = [].concat(b.mesh.material); return m.map((x) => [x.type, x.userData.appearance]); }, await idOf('Plate'));
  check(qb.length === 2 && qb.every(([t]) => t === 'MeshPhysicalMaterial') && qb[1][1] === BLUE, `Quality: the plate and its face in their finishes (${JSON.stringify(qb)})`);
  await ok('display_settings', { action: 'set', graphics_preset: 'performance' });
  await frame();
  check((await showOf('Plate')).type === 'MeshStandardMaterial', 'Performance: the plain look again');

  // ---- 5 EDIT APPEARANCE
  await page.mouse.click(cv.x, cv.y);
  await page.keyboard.press('a');
  await page.waitForFunction(() => window.jdcad.command?.id === 'appearance', null, { timeout: 60000 }); // the swatch balls are drawn first: the software GL can lag
  await page.waitForTimeout(400);
  check(await page.evaluate(() => window.jdcad.prefs.appearance.applyTo === 'bodies' && document.querySelector('.cmd-dialog .seg button.on').title === 'Bodies/Components'), 'Apply To comes back as it was left');
  await page.evaluate(() => { window.__ap = window.jdcad.command; });
  const bo = await swatchAt(BLACK, 'design');
  await page.mouse.dblclick(bo.x, bo.y);
  await page.waitForTimeout(500);
  const ed = await page.evaluate(() => { const e = document.querySelector('.ap-edit'); return e ? { title: e.querySelector('.fp-title').textContent, rows: [...e.querySelectorAll('.drow > label')].filter((l) => l.parentElement.style.display !== 'none' && l.closest('.drow').offsetParent).map((l) => l.textContent), busy: document.querySelector('.cmd-dialog').classList.contains('ap-busy') } : null; });
  check(ed?.title === 'EDIT APPEARANCE' && ed.rows.join('|') === 'Name|Color|Roughness|Type|Metallic|Top Coat|Coat Roughness|Self Illumination', `double-click: EDIT APPEARANCE (${ed?.rows.join(', ')})`);
  check(ed.busy, 'the dialog waits while the editor is open');
  const colorBox = await page.evaluate(() => { const i = document.querySelector('.ap-edit .ap-color .inp'); const r = i.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, v: i.value }; });
  check(colorBox.v === '37, 39, 42', `Color shows R, G, B (${colorBox.v})`);
  await page.mouse.click(colorBox.x, colorBox.y, { clickCount: 3 });
  await page.keyboard.type('200, 30, 30');
  await page.waitForTimeout(300);
  s = await showOf('Block');
  check(s.color === 'a91919' && s.id === BLACK, `live: the block in the new colour at once (${s.color})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check(!(await page.evaluate(() => !!document.querySelector('.ap-edit'))) && (await showOf('Block')).color === '1f2124' && await dialogOpen(), 'Escape: the edit put back, the dialog stays');
  const before5 = (await undoLabels()).length;
  await page.mouse.dblclick(bo.x, bo.y);
  await page.waitForTimeout(400);
  await page.mouse.click(colorBox.x, colorBox.y, { clickCount: 3 });
  await page.keyboard.type('200, 30, 30');
  const rough = await page.evaluate(() => { const i = [...document.querySelectorAll('.ap-edit .drow')].find((r) => r.querySelector('label').textContent === 'Roughness').querySelector('.inp'); const r = i.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(rough.x, rough.y, { clickCount: 3 });
  await page.keyboard.type('0.2');
  await page.evaluate(() => [...document.querySelectorAll('.ap-edit .btn')].find((b) => b.textContent === 'Done').click());
  await page.waitForTimeout(400);
  const labels5 = (await undoLabels()).slice(before5);
  check(labels5.join('|') === 'Edit appearance', `Done: one undo step (${labels5.join(', ')})`);
  const rec5 = await page.evaluate((b) => ({ design: window.jdcad.doc.data.appearances[b], shown: window.jdcad.appearanceRecord(b) }), BLACK);
  check(rec5.design.color === '#c81e1e' && rec5.design.roughness === 0.2, 'the design\'s copy took the edit');
  await page.waitForFunction((b) => { const t = document.querySelector(`.ap-design .ap-sw[data-id="${b}"] img`); return t && /^data:image\/png/.test(t.src); }, BLACK, { timeout: 30000 });

  // ---- 6 the swatch menus
  const rightClickSwatch = async (id, where = 'design') => { const p = await swatchAt(id, where); await page.mouse.click(p.x, p.y, { button: 'right' }); await page.waitForTimeout(300); };
  await rightClickSwatch(BLACK);
  await page.waitForTimeout(300);
  let rows = await menuRows();
  check(rows.map((r) => r.label).join('|') === 'Edit…|Duplicate|Select Objects Applied To|Add to Favorites|Copy to My Appearances|Delete|Unassign and Delete|Delete All Unused', `In This Design's menu (${rows.map((r) => r.label).join(', ')})`);
  check(rows.find((r) => r.label === 'Delete').disabled && !rows.find((r) => r.label === 'Unassign and Delete').disabled && rows.find((r) => r.label === 'Delete All Unused').disabled, 'Delete greyed (in use), Unassign and Delete open, nothing unused');
  await clickRow('Duplicate');
  const dupId = await page.evaluate(() => Object.keys(window.jdcad.doc.data.appearances).find((k) => /^design_/.test(k)));
  check(!!dupId && (await designIds()).includes(dupId) && await page.evaluate((d) => window.jdcad.doc.data.appearances[d].name, dupId) === 'Steel - Black Oxide (1)', 'Duplicate: "Steel - Black Oxide (1)" in In This Design');
  const dup = await swatchAt(dupId, 'design');
  await page.mouse.click(dup.x, dup.y, { button: 'right' });
  await page.waitForTimeout(300);
  rows = await menuRows();
  check(!rows.find((r) => r.label === 'Delete').disabled && !rows.find((r) => r.label === 'Delete All Unused').disabled, 'an unused one: Delete and Delete All Unused open');
  await clickRow('Delete');
  check(!(await designIds()).includes(dupId) && (await undoLabels()).at(-1) === 'Delete appearance', 'Delete: gone (one step)');
  await rightClickSwatch(BLACK);
  await clickRow('Select Objects Applied To');
  check(JSON.stringify(await page.evaluate(() => window.jdcad.selection.map((s) => [s.kind, window.jdcad.doc.bodyState(s.bodyId).name]))) === '[["body","Block"]]', 'Select Objects Applied To: the block');
  await rightClickSwatch(BLACK);
  await clickRow('Add to Favorites');
  await rightClickSwatch(BLACK);
  await clickRow('Copy to My Appearances');
  await page.waitForTimeout(600);
  const toastSaved = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).find((t) => /^Appearance saved: /.test(t)));
  check(!!toastSaved, `Copy to My Appearances: "${toastSaved}"`);
  await page.selectOption('.cmd-dialog select.inp', 'favorites');
  await page.waitForTimeout(400);
  check((await page.evaluate(() => [...document.querySelectorAll('.ap-lib .ap-sw')].map((t) => t.dataset.id))).join('|') === BLACK, 'Favorites: black oxide (as edited)');
  check(await page.evaluate(() => document.querySelector('.ap-lib .ap-sw .ap-cap').textContent) === 'Steel - Black Oxide', 'by its name');
  await page.selectOption('.cmd-dialog select.inp', 'my');
  await page.waitForTimeout(500);
  const my = await page.evaluate(() => [...document.querySelectorAll('.ap-lib .ap-sw')].map((t) => ({ id: t.dataset.id, name: t.title })));
  check(my.length === 1 && /^my_/.test(my[0].id) && my[0].name === 'Steel - Black Oxide', `My Appearances: the copy, an id of its own (${JSON.stringify(my)})`);
  const myt = await swatchAt(my[0].id, 'my');
  await page.mouse.click(myt.x, myt.y, { button: 'right' }); await page.waitForTimeout(300);
  rows = await menuRows();
  check(rows.map((r) => r.label).join('|') === 'Add to Favorites|Delete', `My Appearances' menu in a browser (no folder to show) (${rows.map((r) => r.label).join(', ')})`);
  await clickRow('Delete');
  await page.waitForTimeout(500);
  check(await page.evaluate(() => /No appearances of your own yet/.test(document.querySelector('.ap-lib .ap-empty')?.textContent || '')), 'My Appearances empty again: it says how to fill it');
  await page.selectOption('.cmd-dialog select.inp', 'jdcad');
  await page.waitForTimeout(400);
  // replace: one In This Design swatch dropped on another
  const gal = await swatchAt('metal.galvanized.regular', 'design');
  await drag(await swatchAt(RED, 'design'), gal);
  await facesSettled();
  check((await showOf('Plate')).id === RED && !(await designIds()).includes('metal.galvanized.regular') && (await undoLabels()).at(-1) === 'Replace appearance', 'red dropped on the galvanized In This Design swatch: it replaces it everywhere (the plate)');
  // add: a library swatch dropped into In This Design
  const zincLib = await swatchAt(ZINC, 'jdcad') || (await (async () => { const r = await rowOf('.ap-folder[data-path="Metal/Galvanized and Plated"]'); await page.mouse.click(r.x, r.y); await page.waitForTimeout(300); return swatchAt(ZINC, 'jdcad'); })());
  const area = await page.evaluate(() => { const g = document.querySelector('.ap-design'); g.scrollIntoView({ block: 'nearest' }); const r = g.getBoundingClientRect(); return { x: r.right - 12, y: r.bottom - 8 }; });
  await drag(zincLib, area);
  check((await designIds()).includes(ZINC) && (await undoLabels()).at(-1) === 'Add appearance', 'a library swatch dropped into In This Design is added (unused)');
  const z = await swatchAt(ZINC, 'design');
  await page.mouse.click(z.x, z.y, { button: 'right' }); await page.waitForTimeout(300);
  const zRows = await menuRows();
  await clickRow('Delete All Unused');
  check(!(await designIds()).includes(ZINC), `Delete All Unused takes it out (${zRows.map((r) => `${r.label}${r.disabled ? '(off)' : ''}`).join(', ')}; now ${(await designIds()).join(', ')})`);
  // Unassign and Delete
  await rightClickSwatch(BLACK);
  await clickRow('Unassign and Delete');
  s = await showOf('Block');
  check(s.id === RED && s.source === 'component' && !(await designIds()).includes(BLACK), `Unassign and Delete: the block shows its component's red again (${s.id}, ${s.source})`);

  // ---- 7 the browser's and the canvas's Remove Appearance Override
  await page.evaluate(() => document.querySelector('.cmd-dialog .fpanel-foot .btn.primary').click());
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.__ap.swatches.r === null && window.__ap.swatches.dead), 'Close frees the swatch renderer (its own WebGL context)');
  await page.evaluate((b) => window.jdcad.browser.reveal([{ kind: 'body', bodyId: b }]), blockId);
  await page.waitForTimeout(300);
  const blockRow = await rowOf(`#browser .tree-row[data-body="${blockId}"]`);
  await page.mouse.click(blockRow.x, blockRow.y, { button: 'right' }); await page.waitForTimeout(300);
  rows = await menuRows();
  const iA = rows.findIndex((r) => r.label === 'Appearance…'), iM = rows.findIndex((r) => r.label === 'Physical Material…');
  check(iA === iM + 1 && !rows.some((r) => r.label === 'Remove Appearance Override'), 'the body menu: Appearance… after Physical Material…, no Remove (the block has none of its own)');
  await page.keyboard.press('Escape');
  const frow = await rowOf(`#browser .tree-row[data-comp="${frameId}"]`);
  await page.mouse.click(frow.x, frow.y, { button: 'right' }); await page.waitForTimeout(300);
  rows = await menuRows();
  check(rows.some((r) => r.label === 'Appearance…') && rows.some((r) => r.label === 'Remove Appearance Override'), 'the component menu: Appearance… and Remove Appearance Override');
  await clickRow('Remove Appearance Override');
  check((await showOf('Block')).source === 'default' && (await undoLabels()).at(-1) === 'Remove appearance override', 'Remove Appearance Override on Frame: its bodies show their materials\' again');
  // the canvas: the plate's blue face, right-clicked
  await ok('appearance', { action: 'set', appearance: 'Steel - Satin', bodies: ['Block'] }, 'the tool sets satin on the block');
  await settle();
  const plateTop2 = await screenOf([2.5, 1.2, 0.75]);
  await ok('display_settings', { action: 'set', graphics_preset: 'performance' });
  await page.evaluate(() => window.jdcad.setSelectOpts({ priority: 'face' }));
  await page.mouse.click(plateTop2.x, plateTop2.y, { button: 'right' });
  await page.waitForTimeout(500);
  rows = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => r.querySelector('.mi-label').textContent));
  check(rows.includes('Remove Appearance Override'), `the canvas's right-click on the blue face: Remove Appearance Override (${rows.join(', ')})`);
  await clickRow('Remove Appearance Override');
  await facesSettled();
  check((await showOf('Plate')).faces.length === 0, 'the face shows its body\'s again');
  await page.evaluate(() => window.jdcad.setSelectOpts({ priority: null }));
  await page.keyboard.press('Escape');

  // Move/Copy's copy shows its source's appearance (as it shows its physical material)
  await ok('add_feature', { command: 'move', inputs: { bodies: { body: 'Block' }, type: 'translate', dz: '6 in', copy: true } }, 'a copy of the block, 6" up');
  await settle();
  const copyShows = await page.evaluate((b) => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((k) => k !== b && k.endsWith(`:${b}`)); return id ? a.appearanceOfBody(id) : null; }, blockId);
  check(copyShows?.id === SATIN && copyShows.source === 'body', `the copy shows the block's satin (${JSON.stringify(copyShows)})`);

  // the appearance tool: get, set with keep false, edit, and the library unchanged
  let r = await ok('appearance', { action: 'get', bodies: ['Block', 'Plate'] }, 'appearance get');
  check(r?.targets[0].appearance === 'Steel - Satin' && r.targets[0].from === 'its own' && r.targets[1].appearance === 'Powder Coat - Safety Red' && r.targets[1].from === 'its own', `get: where each comes from (${JSON.stringify(r?.targets)})`);
  r = await ok('appearance', { action: 'get', bodies: ['Post'] }, 'appearance get Post');
  check(r?.targets[0].appearance === 'Aluminum - Mill Finish' && r.targets[0].from === 'its physical material Aluminum 6061-T6', `the post: its physical material's (${JSON.stringify(r?.targets)})`);
  r = await ok('appearance', { action: 'edit', appearance: 'Steel - Satin', color: '10, 20, 30', roughness: 0.9 }, 'appearance edit');
  check(r?.appearance.color === '#0a141e' && r.appearance.roughness === 0.9, 'edit through the tool');
  r = await ok('appearance', { action: 'list', search: 'satin steel' });
  check(r?.library.some((x) => x.id === SATIN && x.folder === 'Metal/Steel') && r.in_this_design.some((x) => x.id === SATIN && x.bodies === 2), `list: the library by the search, In This Design with what shows it (${JSON.stringify(r?.in_this_design)})`);
  check(await page.evaluate((s) => window.jdcad.appearanceRecord(s).color, SATIN) === '#0a141e', 'the design shows its edited copy');
  r = await call('appearance', { action: 'set', appearance: 'no such finish', bodies: ['Block'] });
  check(!r.ok && /no appearance "no such finish"/.test(r.error), `an unknown appearance is refused (${r.error})`);
  r = await call('appearance', { action: 'delete', appearance: 'Steel - Satin' });
  check(!r.ok && /in use/.test(r.error), `delete refuses one in use (${r.error})`);

  // the build-steps web page draws what the plain look shows: the plate's own red, its face's own blue
  await ok('appearance', { action: 'set', appearance: 'Powder Coat - Gloss Blue', faces: [{ body: 'Plate', face: { near: [2.5, 1.2, 0.75] } }] }, 'the plate\'s top face blue again (the tool)');
  const dl = page.waitForEvent('download', { timeout: 120000 });
  r = await call('export', { format: 'build_html', path: '/tmp/flow34-build.html' });
  const file = await (await dl).path();
  const html = (await import('node:fs')).readFileSync(file, 'utf8');
  const runs = /"runs":\[\[0,\d+,"#[0-9a-f]{6}"\][^\]]*\]/.test(html) && html.includes('"#1d4e9c"') && html.includes('"#c4161c"');
  check(r.ok && runs, `the web page carries the plate's runs of colours (${r.ok ? '' : r.error})`);

  // save and open again: everything set comes back
  const text = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (t) => { const a = window.jdcad; await a.loadDoc(a.doc.constructor.parse(t)); }, text);
  await settle();
  await facesSettled();
  check((await showOf('Block')).id === SATIN && await page.evaluate((s) => window.jdcad.appearanceRecord(s).color, SATIN) === '#0a141e', 'opened again: the block\'s satin, as edited');

  // ---- 8 what the independent functional check found (each was a bug before 0.18.0 shipped)
  const steps = async () => (await undoLabels()).length;
  // a drag let go with Escape stays let go while the button is still down
  await page.mouse.click(cv.x, cv.y);
  await page.keyboard.press('a');
  await page.waitForFunction(() => window.jdcad.command?.id === 'appearance', null, { timeout: 60000 }); // the swatch balls are drawn first: the software GL can lag
  await dialogSettled();
  await page.evaluate(() => { const i = document.querySelector('.ap-search input'); i.value = 'safety red'; i.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(400);
  let n8 = await steps();
  from = await swatchAt(RED, 'jdcad');
  const bt8 = await screenOf([3, 5, 3.5]);
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 }); await page.mouse.move(bt8.x, bt8.y, { steps: 8 });
  await page.keyboard.press('Escape');
  await page.mouse.move(bt8.x + 3, bt8.y + 2, { steps: 3 });
  const ghostAgain = await page.evaluate(() => !!document.querySelector('.ap-ghost'));
  await page.mouse.up();
  await page.waitForTimeout(300);
  check(!ghostAgain && await steps() === n8 && (await showOf('Block')).id === SATIN, 'Escape lets go of a drag for good: moving on with the button down and letting go applies nothing');
  // a change that changes nothing leaves no undo step
  await ok('appearance', { action: 'delete_unused' });
  n8 = await steps();
  await ok('appearance', { action: 'set', appearance: 'Steel - Satin', bodies: ['Block'] }, 'satin on the block again');
  r = await ok('appearance', { action: 'delete_unused' });
  await ok('appearance', { action: 'edit', appearance: 'Steel - Satin', roughness: await page.evaluate((s) => window.jdcad.appearanceRecord(s).roughness, SATIN) }, 'an edit to the same value');
  check(r?.deleted === 0 && await steps() === n8, `the finish already there, nothing unused, the same value: no undo steps (${(await undoLabels()).slice(n8).join(', ')})`);
  // EDIT APPEARANCE: the design waits for Done; Ctrl+Z on a slider takes the edit back and leaves the redo list as it was
  await ok('appearance', { action: 'set', appearance: 'Powder Coat - Gloss Blue', bodies: ['Post'] }, 'the post blue (a step to undo)');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  const redo8 = await page.evaluate(() => window.jdcad.doc.history.redoStack.length);
  check(redo8 >= 1 && (await showOf('Post')).id !== BLUE, 'undone: one step to redo');
  await dialogSettled();
  const sat8 = await swatchAt(SATIN, 'design');
  await page.mouse.dblclick(sat8.x, sat8.y);
  await page.waitForFunction(() => !!document.querySelector('.ap-edit'), null, { timeout: 10000 });
  await page.waitForTimeout(300);
  const sl8 = await page.evaluate(() => { const i = document.querySelector('.ap-edit input[type="range"][aria-label="Roughness"]'); const r = i.getBoundingClientRect(); return { x: r.left + 6, y: r.top + r.height / 2 }; });
  await page.mouse.click(sl8.x, sl8.y);
  await page.waitForTimeout(300);
  const rough8 = await page.evaluate((s) => ({ shown: window.jdcad.appearanceRecord(s).roughness, kept: window.jdcad.appearanceSaved(s).roughness }), SATIN);
  check(rough8.shown !== rough8.kept && await page.evaluate(() => window.jdcad.doc.history.redoStack.length) === redo8, `the edit shows at once while the design waits for Done (shown ${rough8.shown}, kept ${rough8.kept})`);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  check(!(await page.evaluate(() => !!document.querySelector('.ap-edit'))) && await page.evaluate((s) => window.jdcad.appearanceRecord(s).roughness, SATIN) === rough8.kept, 'Ctrl+Z on EDIT APPEARANCE\'s slider takes the whole edit back');
  check(await page.evaluate(() => window.jdcad.doc.history.redoStack.length) === redo8, 'and leaves the redo list as it was');
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(500);
  check((await showOf('Post')).id === BLUE, 'Ctrl+Y still redoes the step before the edit');
  // a metal's coat taken off and put back shows no old Coat Roughness; after a click on the editor's note Escape lets
  // the edit go and the Appearance dialog stays
  await dialogSettled();
  const sat9 = await swatchAt(SATIN, 'design');
  await page.mouse.dblclick(sat9.x, sat9.y);
  await page.waitForFunction(() => !!document.querySelector('.ap-edit'), null, { timeout: 10000 });
  const edBox = (label, text) => page.evaluate(([label, text]) => {
    const row = [...document.querySelectorAll('.ap-edit .drow')].find((r) => r.querySelector('label')?.textContent === label);
    const box = row.querySelector('input.inp'); box.focus(); box.value = text; box.dispatchEvent(new Event('input'));
  }, [label, text]);
  const coatRow = () => page.evaluate(() => { const r = [...document.querySelectorAll('.ap-edit .drow')].find((x) => x.querySelector('label')?.textContent === 'Coat Roughness'); return r.style.display === 'none' ? null : r.querySelector('input.inp').value; });
  await edBox('Top Coat', '0.3');
  await edBox('Coat Roughness', '0.6');
  await edBox('Top Coat', '0');
  const hidden9 = await coatRow();
  await edBox('Top Coat', '0.4');
  check(hidden9 === null && await coatRow() === '0', `Coat Roughness hides with the coat and comes back as the record has it (${hidden9}, then ${await coatRow()})`);
  const note9 = await page.evaluate(() => { const n = document.querySelector('.ap-edit .ap-note'); n.scrollIntoView({ block: 'nearest' }); const r = n.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; });
  await page.mouse.click(note9.x, note9.y);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check(!(await page.evaluate(() => !!document.querySelector('.ap-edit'))) && await dialogOpen() && await page.evaluate((s) => window.jdcad.appearanceRecord(s).clearcoat, SATIN) === undefined, 'after a click on the note, Escape lets the edit go and the dialog stays');
  // the tool refuses what the dialog would not offer, and changes nothing (the tab shows its vinyl's own finish)
  n8 = await steps();
  r = await call('appearance', { action: 'delete', appearance: 'Rubber - Black' });
  check(!r.ok && /not in this design/.test(r.error), `delete: a finish the design does not hold is refused (${r.error})`);
  r = await call('appearance', { action: 'unassign_delete', appearance: 'Rubber - Black' });
  check(!r.ok && /not in this design/.test(r.error), `unassign_delete likewise (${r.error})`);
  r = await call('appearance', { action: 'unassign_delete', appearance: 'Vinyl - Red' });
  check(!r.ok && /physical material/.test(r.error) && await steps() === n8, `unassign_delete of a physical material's own finish: nothing to unassign (${r.error})`);
  await page.evaluate(() => document.querySelector('.cmd-dialog .fpanel-foot .btn.primary').click());
  await page.waitForTimeout(300);
  // a copy of a component shows the component's appearance, as a copied body shows its source's
  await ok('appearance', { action: 'set', appearance: 'Powder Coat - Safety Red', components: ['Frame'], keep: false }, 'Frame red, all of it');
  await ok('add_feature', { command: 'move', inputs: { object: 'components', comps: ['Frame'], type: 'translate', dx: 0, dy: 30, dz: 0, copy: true } }, 'Frame copied 30" over');
  await settle();
  r = await ok('appearance', { action: 'get', components: ['Frame (1)'], bodies: ['all'] }, 'the copy\'s appearance');
  const copyComp = r?.targets.find((t) => t.component === 'Frame (1)');
  const copyBodies = r?.targets.filter((t) => t.body && /component Frame \(1\)|component Bracket \(1\)/.test(t.from || '')) || [];
  check(copyComp?.appearance === 'Powder Coat - Safety Red' && /its source Frame/.test(copyComp.from) && copyBodies.length >= 2 && copyBodies.every((t) => t.appearance === 'Powder Coat - Safety Red'), `Frame (1) shows Frame's red, its bodies with it (${JSON.stringify(copyComp)}; ${copyBodies.length} bodies)`);
  await ok('appearance', { action: 'remove', components: ['Frame (1)'] }, 'Remove Appearance Override on the copy');
  r = await ok('appearance', { action: 'get', components: ['Frame (1)', 'Frame'] });
  check(r?.targets[0].appearance === null && r.targets[1].appearance === 'Powder Coat - Safety Red', 'the copy shows nothing of its own then; Frame keeps its red');
  // a face keeps its finish when a dimension moves it far (the plate's end, the plate made 60" long)
  await ok('appearance', { action: 'set', appearance: 'Powder Coat - Gloss Green', faces: [{ body: 'Plate', face: { near: [14, 4.5, 0.375] } }] }, 'the plate\'s +X end green');
  await facesSettled();
  await ok('set_parameter', { name: 'd1', expression: '60 in' }, 'the plate made 60" long');
  await settle();
  await facesSettled();
  const ends = await page.evaluate((id) => {
    const b = window.jdcad.vp.bodies.get(id), out = {};
    for (const [i, ap] of b.faceApps || []) { const fr = b.data.faceRanges, k = b.data.indices[fr[i * 2]]; out[ap] = [b.data.positions[k * 3], b.data.positions[k * 3 + 2]]; }
    return out;
  }, await idOf('Plate'));
  check(Math.abs((ends['paint.powder.gloss-green'] || [0])[0] - 60) < 1e-6 && Math.abs((ends[BLUE] || [0, 0])[1] - 0.75) < 1e-6, `the end (now at 60") is still green and the top still blue (${JSON.stringify(ends)})`);
  await ok('set_parameter', { name: 'd1', expression: '14 in' }, 'and 14" again');
  await settle();
  r = await call('appearance', { action: 'set', appearance: 'METAL.STEEL.SATIN', bodies: ['Block'] });
  check(r.ok, `an id in any case (${r.ok ? '' : r.error})`);
  check(h.logs.length === 0, `no console errors (${h.logs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `flow34 threw: ${e.stack || e.message}`);
} finally {
  clearTimeout(watchdog);
  if (h.logs.length) console.log(h.logs.join('\n'));
  await h.close();
}
