// (0.113.0 c114j) The app's side of the assembly upgrades, put in by installAsm114 (src/app.js):
//   - contact sets (app.contact: motion/contact.js) and their toast
//   - joint origins drawn in the canvas (a red / green / blue mark each, its size kept on screen) and picked by Joint's
//     snap boxes (app.jointOriginAt, app.jointOriginItem)
//   - the browser's RELATIONSHIPS folder (Joint Origins, Rigid Groups, Motion Links, Contact Sets, Constraints) and a
//     linked design's mark on its component's row (app.compMark114)
//   - the right-click extras on those steps (app.featureMenu114): Get Latest / Break Link, Dissolve Rigid Group,
//     Enable / Disable Contact Sets
//   - the linked files watched (app/xref.js watchLinks)
import * as THREE from 'three';
import { toast, showMenu } from '../ui/dom.js';
import { ContactGuard } from '../motion/contact.js';
import { DragContact } from '../motion/contactDrag.js';
import { watchLinks, getLatest, breakLink, isLinked, xrefOfComp } from './xref.js';
import { dissolveRigidGroup, setContact } from '../commands/asm114.js';

const PICK_PX = 12;
const COLS = [0xd9483b, 0x3aa655, 0x2f8fd8];

export function installAsm114(app) {
  app.contact = new ContactGuard(app);
  app.dragContact = new DragContact(app); // 0.114.0: contact sets in Component Drag too
  let lastToast = 0;
  app.toastContact = (m) => { const t = performance.now(); if (t - lastToast > 2500) { lastToast = t; toast(m, 'info', 3500); } };
  app.on('contactStop', () => app.browser?.render?.());

  // ------------------------------------------------------------------ joint origins in the canvas
  const group = new THREE.Group();
  group.name = 'joint-origins';
  app.vp.groups.overlay.add(group);
  app.jointOrigins = [];   // [{ id, name, comp, frame }] where they stand at the marker
  const shown = (j) => {
    if (app.workspace !== 'design' || app.mode !== 'model') return false;
    if (app.doc.data.joVis?.[j.id] === false) return false;
    return !j.comp || (app.compShown?.(j.comp) ?? true);
  };
  const draw = () => {
    for (const o of [...group.children]) { group.remove(o); app.vp.disposeObject?.(o); }
    for (const j of app.jointOrigins) {
      if (!shown(j)) continue;
      const o = j.frame.o;
      const size = 26 * app.vp.nav.worldPerPixel(new THREE.Vector3(...o));
      [j.frame.x, j.frame.y, j.frame.z].forEach((d, k) => {
        const l = app.vp.fatLines([...o, o[0] + d[0] * size, o[1] + d[1] * size, o[2] + d[2] * size], COLS[k], 2.4, { depthTest: false, renderOrder: 997 });
        l.userData.jo = j.id;
        group.add(l);
      });
    }
    app.vp.requestRender();
  };
  app.drawJointOrigins = draw;
  const refresh = async () => {
    const doc = app.doc;
    if (!doc.features.some((f) => f.type === 'jorigin')) { if (app.jointOrigins.length) { app.jointOrigins = []; draw(); } return; }
    try { app.jointOrigins = await app.kernel.call('jointOrigins', { index: doc.marker - 1 }); } catch { app.jointOrigins = []; }
    if (app.doc === doc) draw();
  };
  app.on('regen', refresh);
  app.on('docLoaded', () => { app.jointOrigins = []; draw(); });
  app.on('mode', draw);
  app.on('workspace', draw);
  app.on('visibility', draw);
  app.vp.on('view', () => { if (app.jointOrigins.length) draw(); });

  /** A joint origin as a snap box's item (Joint, As-Built Joint, Joint Origin's own place). */
  app.jointOriginItem = (id) => {
    const j = app.jointOrigins.find((x) => x.id === id);
    const f = app.doc.feature(id);
    const name = f?.name || j?.name || 'Joint origin';
    const it = { kind: 'snap', snap: { kind: 'jorigin', id }, frame: j?.frame || null, what: `Joint origin ${name}`, comp: j?.comp ?? f?.onComp ?? null, bodyId: null, key: `snap:jo:${id}` };
    it.compName = it.comp ? app.compLabel(it.comp) : 'Top level';
    it.ready = Promise.resolve(it);
    return it;
  };
  /** The joint origin whose mark is under the pointer (within PICK_PX of its point), as a snap item, or null. */
  app.jointOriginAt = (info) => {
    let best = null;
    for (const j of app.jointOrigins) {
      if (!shown(j)) continue;
      const s = app.vp.toScreen(j.frame.o);
      const d = Math.hypot(s.x - info.x, s.y - info.y);
      if (d <= PICK_PX && (!best || d < best.d)) best = { j, d };
    }
    return best ? app.jointOriginItem(best.j.id) : null;
  };

  // ------------------------------------------------------------------ the browser
  app.compMark114 = (c) => {
    const f = xrefOfComp(app, c.id);
    if (!f) return null;
    if (!isLinked(f)) return null;
    if (app._xrefChanged?.has(f.id)) return { icon: 'warning', title: `${f.fileName} changed: right-click and Get Latest to bring the change in` };
    return { icon: 'link', title: `Linked to the design ${f.fileName}${f.path ? ` (${f.path})` : ''}: it updates when that design changes` };
  };
  app.on('xrefStatus', () => app.browser?.render?.());

  app.browserSections ||= [];
  app.browserSections.push((B) => {
    const doc = app.doc;
    const kinds = [
      ['jorigin', 'Joint Origins', 'joint-origin'], ['rigidgroup', 'Rigid Groups', 'rigid-group'], ['motionlink', 'Motion Links', 'motion-link'],
      ['contactset', 'Contact Sets', 'contact-set'], ['aconstraint', 'Constraints', 'constrain'], ['xref', 'Linked Designs', 'insert-design'], ['derive', 'Derived', 'derive'],
    ];
    const lists = kinds.map(([t, label, icon]) => [t, label, icon, doc.features.filter((f) => f.type === t)]).filter((x) => x[3].length);
    if (!lists.length) return;
    if (B.open.relationships === undefined) B.open.relationships = true;
    B.row({ depth: 1, key: 'relationships', label: 'Relationships', icon: 'folder' });
    if (!B.open.relationships) return;
    for (const [t, label, icon, list] of lists) {
      const k = `rel:${t}`;
      if (B.open[k] === undefined) B.open[k] = true;
      const extra = t === 'contactset' ? ` (${doc.data.contactOn ? 'on' : 'off'})` : '';
      B.row({ depth: 2, key: k, label: `${label}${extra}`, icon: 'folder' });
      if (!B.open[k]) continue;
      for (const f of list) {
        const rolled = doc.featureIndex(f.id) >= doc.marker;
        const st = app.regen.status.get(f.id)?.status;
        const row = {
          depth: 3, key: null, label: f.name, icon, rolled, status: st === 'error' ? 'error' : st === 'warn' ? 'warn' : null,
          onDbl: () => app.editFeature(f.id),
          onMenu: (e) => showMenu(app.featureMenu(f), { x: e.clientX, y: e.clientY }),
        };
        if (t === 'jorigin') {
          row.vis = doc.data.joVis?.[f.id] !== false;
          row.onVis = (v) => { (doc.data.joVis ||= {})[f.id] = v; draw(); B.render(); };
          // a joint dialog's snap box takes it
          row.onClick = () => { const cmd = app.command; const box = cmd?.snapBox?.(); if (box) { const it = app.jointOriginItem(f.id); if (cmd.acceptPick(box, it)) cmd.dlg.pickItem(it); } };
        }
        if ((t === 'xref' || t === 'derive') && isLinked(f)) row.mark = app._xrefChanged?.has(f.id) ? { icon: 'warning', title: `${f.fileName} changed: Get Latest brings the change in` } : { icon: 'link', title: `Linked to ${f.fileName}` };
        B.row(row);
      }
    }
  });

  // ------------------------------------------------------------------ right-click extras
  app.featureMenu114 = (f) => {
    if (f.type === 'xref' || f.type === 'derive') {
      if (!isLinked(f)) return [];
      return [
        { label: 'Get Latest', icon: 'get-latest', action: () => getLatest(app, { ids: [f.id], force: true }) },
        { label: 'Break Link', icon: 'break-link', action: () => breakLink(app, f.id) },
      ];
    }
    if (f.type === 'rigidgroup') return [{ label: 'Dissolve Rigid Group', icon: 'rigid-group-dissolve', action: () => dissolveRigidGroup(app, f.id) }];
    if (f.type === 'contactset') return [app.doc.data.contactOn ? { label: 'Disable Contact Sets', icon: 'contact-off', action: () => setContact(app, false) } : { label: 'Enable Contact Sets', icon: 'contact-on', action: () => setContact(app, true) }];
    return [];
  };
  // a linked design's component row: its right-click carries Get Latest / Break Link too
  app.compMenu114 = (c) => {
    const f = xrefOfComp(app, c);
    return f && isLinked(f) ? [{ sep: true }, ...app.featureMenu114(f)] : [];
  };

  watchLinks(app);
}
