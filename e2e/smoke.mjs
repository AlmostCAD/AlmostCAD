import { launch } from './harness.mjs';
const h = await launch();
await h.shot('01-boot');
console.log('logs:', h.logs.join('\n') || '(none)');
const info = await h.page.evaluate(() => ({ tabs: [...document.querySelectorAll('.tb-tab')].map(t => t.textContent), bodies: window.jdcad.vp.bodies.size, feats: window.jdcad.doc.features.length }));
console.log(JSON.stringify(info));
h.check(info.tabs.join() === 'SOLID,SURFACE,SHEET METAL,STEEL,DUCT,MESH,UTILITIES', 'toolbar tabs'); // (0.113.0 c114i: MESH; c118f: SURFACE)
h.check(info.bodies === 0 && info.feats === 0, 'empty design at start');
h.check(h.logs.length === 0, 'no console errors or warnings');
await h.close();
