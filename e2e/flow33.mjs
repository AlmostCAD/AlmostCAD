// 0.17.0 Display Settings (Graphics Preset, Environment, Effects), asserted in the real app:
//  1 the program starts in Performance, the plain look it always had; Environment and Effects are greyed in the menu
//  2 Quality from the menu: the environment lights the design (Neutral tone mapping, no headlight), bodies in the finish
//    of their physical material, the ground shadow worked out under them, ambient occlusion, anti-aliasing; saved
//  3 an environment pick; the Effects check list stays open while ticking and makes the preset Custom; each effect
//    switches its part of the drawing (dome behind the design, ground shadow, ambient occlusion, anti-aliasing)
//  4 a physical material changed while Quality is on shows its finish at once; hiding a body takes its shadow away
//  5 the display_settings tool (get / set, refusals that change nothing) and a snapshot in the look that is on
//  6 the look comes back after a reload; Performance puts the plain look back exactly (same pixels, in 3); no undo steps
//  7 (the 0.17.0 verifier's findings) switching looks or environments leaks no GPU textures; faded bodies cast no ground shadow; the tool
//    takes no word inherited from Object; Display Settings > Ground Grid is saved
import { launch } from './harness.mjs';

const h = await launch({ width: 1400, height: 860, theme: 'dark' });
const { page, check } = h;
const watchdog = setTimeout(() => { console.log('FAIL flow33 watchdog'); process.exit(1); }, 840000);
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

// the menu, driven by the pointer as a person would
const rowAt = (label, level) => page.evaluate(([label, level]) => {
  const m = document.querySelectorAll('.menu')[level];
  const row = [...(m?.children || [])].find((r) => r.querySelector('.mi-label')?.textContent === label);
  if (!row) return null;
  const b = row.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2, disabled: row.getAttribute('aria-disabled') === 'true', checked: row.classList.contains('checked'), title: row.title };
}, [label, level]);
const menus = () => page.evaluate(() => document.querySelectorAll('.menu').length);
const rows = (level) => page.evaluate((level) => [...(document.querySelectorAll('.menu')[level]?.querySelectorAll('.menu-item') || [])].map((r) => ({ label: r.querySelector('.mi-label').textContent, checked: r.classList.contains('checked'), disabled: r.getAttribute('aria-disabled') === 'true', title: r.title })), level);
const hover = async (label, level = 0) => { const p = await rowAt(label, level); if (!p) throw new Error(`no row ${label}`); await page.mouse.move(p.x, p.y); await page.waitForTimeout(400); };
const click = async (label, level = 0) => { const p = await rowAt(label, level); if (!p) throw new Error(`no row ${label}`); await page.mouse.click(p.x, p.y); await page.waitForTimeout(350); };
const openMenu = async () => {
  const b = await page.evaluate(() => { const r = window.jdcad.navbar.dispBtn.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await page.mouse.move(b[0], b[1]);
  await page.mouse.click(b[0], b[1]);
  await page.waitForTimeout(350);
};
const escape = async () => { for (let i = 0; i < 5 && await menus(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(150); } };

// what the viewport draws with
const look = () => page.evaluate(() => {
  const a = window.jdcad, vp = a.vp, R = vp.realistic, s = vp.scene;
  return {
    preset: a.lookState().preset, environment: a.lookState().environment, effects: a.lookState().effects, prefs: { graphicsPreset: a.prefs.graphicsPreset, environment: a.prefs.environment },
    realisticOn: !!vp.realisticOn, toneMapping: vp.renderer.toneMapping, envIsRoom: s.environment === vp.roomEnv, envIntensity: s.environmentIntensity,
    envIs: R ? [...R.envs.entries()].find(([, e]) => e.pmrem === s.environment)?.[0] ?? null : null,
    background: !!s.background, backgroundIsEnv: !!(R && s.background && [...R.envs.values()].some((e) => e.equirect === s.background)), backgroundIntensity: s.backgroundIntensity,
    headlight: vp.headlight.visible, hemi: vp.hemiLight.visible,
    ao: R?.aoPass ? R.aoPass.enabled : null, samples: R?.composer ? R.composer.renderTarget1.samples : null,
    shadow: R ? { enabled: R.shadow.enabled, shown: R.shadow.group.visible } : null,
  };
});
const finishOf = (name) => page.evaluate((name) => {
  const a = window.jdcad, id = [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === name), b = a.vp.bodies.get(id);
  return { type: b.mesh.material.type, appearance: b.mesh.material.userData.appearance ?? null, color: b.mesh.material.color.getHexString() };
}, name);
/** The shadow picture's darkest texel and how much of it is shaded (what the ground shows under the design). */
const shadowPic = () => page.evaluate(() => {
  const vp = window.jdcad.vp, s = vp.realistic.shadow;
  const px = new Uint8Array(512 * 512 * 4);
  vp.renderer.readRenderTargetPixels(s.rt, 0, 0, 512, 512, px);
  let max = 0, n = 0;
  for (let i = 3; i < px.length; i += 4) { if (px[i] > max) max = px[i]; if (px[i] > 8) n++; }
  return { max, shaded: n / (512 * 512), z: s.group.position.z, box: s.box ? [s.box.min.x, s.box.min.y, s.box.max.x, s.box.max.y].map((v) => +v.toFixed(3)) : null };
});
const canvasHash = () => page.evaluate(async () => {
  const vp = window.jdcad.vp;
  vp.render();
  const url = vp.dom.toDataURL('image/png');
  const buf = new TextEncoder().encode(url);
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
});
const undoDepth = () => page.evaluate(() => window.jdcad.doc.history.undoStack.length);

try {
  // a plate with a stainless block and an aluminum post on it, a red vinyl block, and one body with no material
  const parts = [[{ type: 'rectangle', id: 'p', corner: 'origin', size: [14, 9] }, 0.5, 'st_galv', 'Plate'], [{ type: 'rectangle', id: 'b', corner: [1.5, 3.5], size: [3, 3] }, 3.5, 'ss304', 'Block'],
    [{ type: 'circle', id: 'c', center: [8, 6], diameter: 2 }, 5, 'al6061', 'Post'], [{ type: 'rectangle', id: 'r', corner: [5.2, 1], size: [2.2, 2.2] }, 2.2, 'vinyl_red', 'Red'],
    [{ type: 'rectangle', id: 'k', corner: [10.5, 5.5], size: [2.5, 2.5] }, 1.6, null, 'Plain']];
  let n = 0;
  for (const [g, d, m, name] of parts) {
    n++;
    await ok('create_sketch', { plane: 'XY', geometry: [g] }, `sketch ${n}`);
    await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: `Sketch${n}` }, d1: d, ...(n > 1 ? { op: 'new' } : {}) } }, `extrude ${name}`);
    await ok('rename', { body: `Body${n}`, name }, `name ${name}`);
    if (m) await ok('physical_material', { bodies: [name], material: m }, `${name} is ${m}`);
  }
  await ok('set_view', { view: 'iso' });
  await settle();
  await frame();

  // ---- 1 Performance: the plain look
  let L = await look();
  check(L.preset === 'performance' && !L.realisticOn && L.envIsRoom && L.toneMapping === 0 && L.headlight && L.hemi, `starts in Performance, the plain look (${JSON.stringify(L)})`);
  check((await finishOf('Block')).type === 'MeshStandardMaterial', 'bodies draw with the plain material');
  const plainHash = await canvasHash();
  const undo0 = await undoDepth();
  await openMenu();
  const top = await rows(0);
  check(top.map((r) => r.label).join('|') === 'Visual Style|Environment|Effects|Camera|Graphics Preset|Ground Grid|Save Named View', `the menu's rows (${top.map((r) => r.label).join(', ')})`);
  check(top[1].disabled && top[2].disabled && !top[0].disabled && !top[3].disabled && !top[4].disabled, 'Environment and Effects are greyed in Performance');
  await hover('Environment');
  check(await menus() === 1, 'a greyed Environment opens nothing');
  await hover('Graphics Preset');
  const presets = await rows(1);
  check(presets.map((r) => `${r.label}${r.checked ? '*' : ''}`).join('|') === 'Performance*|Quality|Custom', `Graphics Preset: Performance ticked (${presets.map((r) => r.label).join(', ')})`);
  check(presets.every((r) => /^[A-Z].*\.$/.test(r.title)), 'each preset says what it draws');

  // ---- 2 Quality
  await click('Quality', 1);
  await frame();
  check(await menus() === 0, 'a pick closes the menu');
  L = await look();
  check(L.preset === 'quality' && L.realisticOn && !L.envIsRoom && L.envIs === 'photoBooth' && L.toneMapping === 7, `Quality: lit by Photo Booth, Neutral tone mapping (${L.envIs}, ${L.toneMapping})`);
  check(!L.headlight && !L.hemi && !L.background && L.ao === true && L.samples === 4 && L.shadow.enabled && L.shadow.shown, `Quality: no headlight, no dome, ambient occlusion, anti-aliasing, ground shadow (${JSON.stringify(L)})`);
  check(L.prefs.graphicsPreset === 'quality', 'Quality is saved in the settings');
  const fb = await finishOf('Block'), fp = await finishOf('Plate'), fpost = await finishOf('Post'), fr = await finishOf('Red'), fn = await finishOf('Plain');
  check(fb.type === 'MeshPhysicalMaterial' && fb.appearance === 'metal.stainless.2b' && fb.color === 'd6d1cb', `the stainless block shows 2B stainless (${JSON.stringify(fb)})`);
  check(fp.appearance === 'metal.galvanized.regular' && fpost.appearance === 'metal.aluminum.mill' && fr.appearance === 'plastic.vinyl-red', `galvanized plate, mill aluminum post, red vinyl (${fp.appearance}, ${fpost.appearance}, ${fr.appearance})`);
  check(fn.appearance === 'metal.steel.satin', `a body with no material shows satin steel (${fn.appearance})`);
  const sp = await shadowPic();
  check(sp.max > 200 && sp.shaded > 0.2 && Math.abs(sp.z) < 0.01, `the ground shadow is worked out under the design (darkest ${sp.max}, ${(sp.shaded * 100).toFixed(0)} % shaded, at z ${sp.z.toFixed(4)})`);

  // ---- 3 environment, the Effects check list, Custom
  await openMenu();
  check(!(await rowAt('Environment', 0)).disabled && !(await rowAt('Effects', 0)).disabled, 'Environment and Effects open in Quality');
  await hover('Environment');
  const envs = await rows(1);
  check(envs.map((r) => `${r.label}${r.checked ? '*' : ''}`).join('|') === 'Photo Booth*|Grey Room|Dark Sky|Tranquility Blue|Infinity Pool|River Rubicon', `the six environments, Photo Booth ticked (${envs.map((r) => r.label).join(', ')})`);
  await click('Dark Sky', 1);
  await frame();
  L = await look();
  check(L.envIs === 'darkSky' && L.preset === 'quality' && L.prefs.environment === 'darkSky', `Dark Sky lights the design, still Quality (${L.envIs})`);
  await openMenu();
  await hover('Effects');
  let fx = await rows(1);
  check(fx.map((r) => `${r.label}${r.checked ? '*' : ''}`).join('|') === 'Environment Dome|Ground Shadow*|Ambient Occlusion*|Anti-Aliasing*', `Quality's effects ticked (${fx.map((r) => `${r.label}${r.checked ? '*' : ''}`).join(', ')})`);
  await click('Environment Dome', 1);
  await frame();
  check(await menus() === 2, 'the Effects list stays open while ticking');
  fx = await rows(1);
  L = await look();
  check(fx[0].checked && L.preset === 'custom' && L.background && L.backgroundIsEnv && L.backgroundIntensity === 1, `Environment Dome on: the environment behind the design, the preset is Custom (${L.preset}, dome ${L.backgroundIntensity})`);
  await click('Ambient Occlusion', 1);
  await click('Anti-Aliasing', 1);
  await click('Ground Shadow', 1);
  await frame();
  L = await look();
  fx = await rows(1);
  check(await menus() === 2 && !fx[1].checked && !fx[2].checked && !fx[3].checked, 'three more ticks, the list still open, their ticks off');
  check(L.ao === false && L.samples === 0 && L.shadow.enabled === false && L.shadow.shown === false, `ambient occlusion, anti-aliasing and the ground shadow are off (${JSON.stringify({ ao: L.ao, samples: L.samples, shadow: L.shadow })})`);
  await escape();
  await openMenu();
  await hover('Graphics Preset');
  check((await rows(1)).map((r) => `${r.label}${r.checked ? '*' : ''}`).join('|') === 'Performance|Quality|Custom*', 'Graphics Preset shows Custom');
  await escape();
  // Quality from Custom: Quality's own effects again, Custom keeps the user's for next time
  await call('display_settings', { action: 'set', graphics_preset: 'quality' });
  L = await look();
  check(L.ao === true && L.samples === 4 && L.shadow.shown && !L.background, 'back to Quality: its own effects');
  const custom = await ok('display_settings', { action: 'set', graphics_preset: 'custom' });
  check(custom && custom.effects.environment_dome === true && custom.effects.ambient_occlusion === false && custom.effects.ground_shadow === false, `Custom keeps the effects ticked for it (${JSON.stringify(custom?.effects)})`);
  // Performance from the menu: the plain look back exactly (nothing in the design changed since the first picture)
  await openMenu();
  await hover('Graphics Preset');
  await click('Performance', 1);
  await page.mouse.move(3, 3);
  await frame();
  L = await look();
  check(L.preset === 'performance' && !L.realisticOn && L.envIsRoom && L.envIntensity === 0.55 && L.toneMapping === 0 && L.headlight && L.hemi && !L.background && L.shadow.shown === false, `Performance: the plain look back (${JSON.stringify(L)})`);
  check((await finishOf('Block')).type === 'MeshStandardMaterial', 'bodies draw with the plain material again');
  check(await page.evaluate(() => { const R = window.jdcad.vp.realistic; return R.composer.renderTarget1.width === 1 && R.composer.renderTarget2.width === 1 && R.aoPass.gtaoRenderTarget.width === 1 && R.aoPass.pdRenderTarget.width === 1; }), 'Performance gives Quality\'s canvas-sized GPU targets back (shrunk to a pixel)');
  check(await canvasHash() === plainHash, 'the view is drawn exactly as before Quality (same pixels)');
  check(await undoDepth() === undo0, 'the looks, environments and effects picked are not undo steps');

  // ---- 4 a physical material changed while Quality is on; a hidden body takes its shadow away
  await ok('display_settings', { action: 'set', graphics_preset: 'quality', environment: 'Photo Booth' });
  await ok('physical_material', { bodies: ['Plain'], material: 'brass360' }, 'the plain block becomes brass');
  await settle();
  await frame();
  check((await finishOf('Plain')).appearance === 'metal.brass.satin', 'it shows satin brass at once');
  // bodies drawn faded (outside the active component) cast no ground shadow; the ground stays where it was
  const full = await shadowPic();
  await page.evaluate(() => { const a = window.jdcad; a.vp.setGhosted([...a.vp.bodies.keys()].filter((k) => a.doc.bodyState(k).name !== 'Post')); });
  await frame();
  const ghosted = await shadowPic();
  check(ghosted.box?.join() === full.box?.join() && ghosted.shaded < full.shaded * 0.5, `faded bodies cast no shadow, the ground stays (${(full.shaded * 100).toFixed(0)} % -> ${(ghosted.shaded * 100).toFixed(0)} %, box ${ghosted.box})`);
  await page.evaluate(() => window.jdcad.vp.setGhosted([]));
  await frame();
  const before = await shadowPic();
  check(Math.abs(before.shaded - full.shaded) < 0.01, 'the shadow comes back when nothing is faded');
  await ok('set_visibility', { bodies: ['Plate'], visible: false });
  await frame();
  const after = await shadowPic();
  check(before.box?.join() === '0,0,14,9' && after.box && after.box[0] > 1 && after.box[2] < 14, `hiding the plate takes its shadow away: the shadow is under what is shown (${before.box} -> ${after.box})`);
  await ok('set_visibility', { bodies: ['Plate'], visible: true });
  await frame();

  // ---- 5 the display_settings tool
  const undo5 = await undoDepth();
  const got = await ok('display_settings', {});
  check(got && got.graphics_preset === 'quality' && got.environment === 'Photo Booth' && got.choices.environments.length === 6 && got.choices.graphics_presets.length === 3 && got.visual_style === 'shaded_edges', `get (${JSON.stringify(got && { p: got.graphics_preset, e: got.environment, v: got.visual_style, c: got.camera })})`);
  const r1 = await call('display_settings', { action: 'set', graphics_preset: 'performance', effects: { ambient_occlusion: true } });
  check(!r1.ok && /Performance preset draws no effects/.test(r1.error), `effects with Performance are refused (${r1.error})`);
  const r2 = await call('display_settings', { action: 'set', graphics_preset: 'custom', environment: 'Moon Base' });
  check(!r2.ok && /environment: one of Photo Booth/.test(r2.error) && (await look()).preset === 'quality', `an unknown environment is refused and nothing changes (${r2.error})`);
  const r3 = await call('display_settings', { action: 'set', effects: { bloom: true } });
  check(!r3.ok && /bloom is not one of/.test(r3.error), 'an unknown effect is refused');
  const lookBefore = JSON.stringify(await look());
  for (const bad of [{ graphics_preset: 'custom', effects: { constructor: true } }, { effects: { toString: false } }, { visual_style: 'toString' }, { camera: 'constructor' }, { graphics_preset: '__proto__' }]) {
    const r = await call('display_settings', { action: 'set', ...bad });
    check(!r.ok && JSON.stringify(await look()) === lookBefore, `a word inherited from Object is refused and changes nothing (${JSON.stringify(bad)}: ${r.error})`);
  }
  const vsNow = await page.evaluate(() => [typeof window.jdcad.visualStyle, typeof window.jdcad.vp.nav.prefs.camera]);
  check(vsNow.every((t) => t === 'string' || t === 'undefined'), `the visual style and camera stay words (${vsNow})`);
  const words = await ok('display_settings', { action: 'set', graphics_preset: 'Quality', visual_style: 'Shaded with Visible Edges Only', camera: 'Perspective with Ortho Faces' });
  check(words && words.graphics_preset === 'quality' && words.visual_style === 'shaded_edges' && words.camera === 'perspective_ortho_faces', `any case, and the menu's own words (${JSON.stringify(words && [words.graphics_preset, words.visual_style, words.camera])})`);
  const set = await ok('display_settings', { action: 'set', environment: 'grey_room', effects: { environment_dome: true }, visual_style: 'shaded', camera: 'perspective' });
  check(set && set.graphics_preset === 'custom' && set.environment === 'Grey Room' && set.effects.environment_dome && set.visual_style === 'shaded' && set.camera === 'perspective', `set: an effect from Quality makes Custom; the words are the set's (${JSON.stringify(set && { p: set.graphics_preset, e: set.environment, v: set.visual_style, c: set.camera })})`);
  L = await look();
  check(L.envIs === 'greyRoom' && L.backgroundIntensity === 1.4, `Grey Room's dome (${L.backgroundIntensity})`);
  const snap = await ok('snapshot', { view: 'iso', width: 400, height: 300 });
  check(snap && snap.image.length > 2000 && (await look()).realisticOn, 'a snapshot in the look that is on; the screen keeps it');
  // the dome shows through an orthographic camera too (0.19: three.js draws a panorama only through a perspective camera;
  // the view draws it through a twin looking the same way): the snapshot's corner is Grey Room's wall, not its white fill
  await ok('display_settings', { action: 'set', camera: 'orthographic' });
  const orthoSnap = await ok('snapshot', { view: 'iso', width: 200, height: 150 });
  const orthoCorner = orthoSnap ? await page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return [...g.getImageData(2, 2, 1, 1).data];
  }, orthoSnap.image) : null;
  check(orthoCorner && orthoCorner[0] < 235 && orthoCorner[0] > 60, `Orthographic: the dome drawn behind the design (corner ${JSON.stringify(orthoCorner)})`);
  await ok('display_settings', { action: 'set', camera: 'perspective' });
  await ok('display_settings', { action: 'set', visual_style: 'shaded_edges', camera: 'perspective_ortho_faces' });
  check(await page.evaluate(() => window.jdcad.viewcube?.cameraMode ?? 'perspectiveOrtho') === 'perspectiveOrtho', 'the ViewCube follows the camera');
  check(await undoDepth() === undo5, 'none of the tool\'s settings is an undo step');

  // ---- 7 no GPU textures left behind by switching looks; Ground Grid is saved
  const tex = () => page.evaluate(() => window.jdcad.vp.renderer.info.memory.textures);
  await call('display_settings', { action: 'set', graphics_preset: 'quality' });
  await frame();
  const t0 = await tex();
  for (let i = 0; i < 4; i++) {
    await call('display_settings', { action: 'set', effects: { anti_aliasing: false } });
    await frame();
    await call('display_settings', { action: 'set', graphics_preset: 'performance' });
    await frame();
    await call('display_settings', { action: 'set', graphics_preset: 'quality' });
    await frame();
  }
  const t1 = await tex();
  check(t1 <= t0 + 2, `switching Anti-Aliasing and Performance / Quality four times leaves no textures behind (${t0} -> ${t1})`);
  // one environment is kept on the GPU and another is drawn when picked: going round the six (dome on, so the backdrop
  // is on the GPU too) twice must leave no textures behind (a PMREM freed by its texture alone stayed on the GPU)
  const sixEnvs = ['Photo Booth', 'Grey Room', 'Dark Sky', 'Tranquility Blue', 'Infinity Pool', 'River Rubicon'];
  await call('display_settings', { action: 'set', graphics_preset: 'custom', effects: { environment_dome: true } });
  for (const name of sixEnvs) { await call('display_settings', { action: 'set', environment: name }); await frame(); }
  const t2 = await tex();
  for (let round = 0; round < 2; round++) for (const name of sixEnvs) { await call('display_settings', { action: 'set', environment: name }); await frame(); }
  const t3 = await tex();
  const kept = await page.evaluate(() => window.jdcad.vp.realistic.envs.size);
  check(t3 <= t2 + 1 && kept === 1, `going round the six environments twice leaves no textures behind (${t2} -> ${t3}), one environment kept (${kept})`);
  await call('display_settings', { action: 'set', graphics_preset: 'quality', environment: 'Photo Booth' });
  await frame();
  await openMenu();
  await click('Ground Grid', 0);
  const grid = await page.evaluate(() => ({ shown: window.jdcad.vp.showGrid, saved: window.jdcad.prefs.showGrid }));
  check(grid.shown === false && grid.saved === false, `Display Settings > Ground Grid hides the grid and saves it (${JSON.stringify(grid)})`);
  await openMenu();
  await click('Ground Grid', 0);
  check(await page.evaluate(() => window.jdcad.vp.showGrid && window.jdcad.prefs.showGrid), 'and shows it again');
  await call('display_settings', { action: 'set', graphics_preset: 'custom', environment: 'Grey Room', effects: { environment_dome: true } });
  const beforeReload = await look();

  // ---- 6 a reload brings the look back; Performance puts the plain look back exactly
  // (the page's load event never came under the software GPU, even in 120 s, while the app itself booted: wait for the
  // document, then for the app)
  // (the design is unsaved - the flow built it - so the page's leave-warning (beforeunload) asks; a person closing without
  // saving answers Leave: accept it, or Playwright dismisses it and the reload never happens)
  // (a standing listener, not page.once: under once the accepted reload never committed in this harness, five runs in a
  // row, while the same accept from a standing listener reloads at once; the app asks exactly one question either way)
  page.on('dialog', (d) => d.accept().catch(() => {}));
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.jdcad && !document.getElementById('app').classList.contains('booting'), null, { timeout: 120000 });
  await page.waitForTimeout(500);
  // the flow ran past the 1-minute recovery copy: a reload is a close without saving, so RECOVER UNSAVED WORK may ask
  if (await page.$('.rec-modal')) {
    await page.click('.rec-modal .rec-row button:has-text("Discard")');
    await page.waitForFunction(() => !document.querySelector('.rec-modal'), null, { timeout: 5000 });
  }
  L = await look();
  check(L.preset === 'custom' && L.environment === 'greyRoom' && L.realisticOn && JSON.stringify(L.effects) === JSON.stringify(beforeReload.effects) && L.background && L.samples === beforeReload.samples,
    `after a reload: Custom, Grey Room, the same effects (${JSON.stringify({ p: L.preset, e: L.environment, fx: L.effects })})`);
  await openMenu();
  await hover('Graphics Preset');
  check((await rows(1)).map((r) => `${r.label}${r.checked ? '*' : ''}`).join('|') === 'Performance|Quality|Custom*', 'the menu shows Custom after the reload');
  await click('Performance', 1);
  L = await look();
  check(L.preset === 'performance' && !L.realisticOn && L.envIsRoom && L.prefs.graphicsPreset === 'performance', 'Performance picked after the reload');

  const errs = h.logs.filter((l) => /\[pageerror\]|Uncaught|\[error\]/.test(l));
  check(errs.length === 0, `no page errors (${errs.slice(0, 2).join(' | ')})`);
} catch (e) {
  check(false, `flow33 threw: ${e.stack || e.message}`);
} finally {
  clearTimeout(watchdog);
  await h.close();
}
