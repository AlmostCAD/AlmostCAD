// SHEET METAL toolset registration: commands, the SHEET METAL tab, the FLAT PATTERN environment, resolvers,
// browser rows, body menu items and marking menu rings.
import { addDesignTab, WORKSPACES } from '../commands/index.js';
import { FlangeCmd, HemCmd, ContourFlangeCmd, BendCmd, RipCmd, ConvertCmd, UnfoldCmd, RefoldCmd, CornerClosureCmd, startFlatPattern } from '../commands/sheet.js';
import { registerSheetResolvers } from './resolve.js';
import { installFlatPattern } from './flat.js';
import { openSheetRules } from '../ui/sheetRules.js';
import { toast, showMenu } from '../ui/dom.js';

const designOnly = (app) => app.workspace === 'design';

function feature(Cls, def) {
  return {
    context: 'model',
    enabled: designOnly,
    ...def,
    run: async (app, args) => {
      if (app.mode === 'sketch' && !args?.edit) await app.exitSketchMode(true);
      if (app.mode === 'flat') await app.exitFlatPattern();
      const cmd = new Cls(app, { id: def.id, label: def.label, icon: def.icon, featureType: def.featureType, baseName: def.baseName }, args?.edit || null);
      await cmd.start();
    },
  };
}

export const SHEET_COMMANDS = [
  feature(FlangeCmd, { id: 'sm.flange', label: 'Flange', icon: 'sm-flange', featureType: 'smFlange', baseName: 'Flange', edits: 'smFlange', tip: 'Base flange from a closed profile, or flanges on sheet edges (height, angle, bend position, reliefs and mitered corners from the rule).' }),
  feature(ContourFlangeCmd, { id: 'sm.contour', label: 'Contour Flange', icon: 'sm-contour-flange', featureType: 'smContour', baseName: 'ContourFlange', edits: 'smContour', tip: 'Sheet from an open profile of lines and arcs; sharp corners get the rule bend radius.' }),
  feature(HemCmd, { id: 'sm.hem', label: 'Hem', icon: 'sm-hem', featureType: 'smHem', baseName: 'Hem', edits: 'smHem', tip: 'Fold sheet edges back on themselves: Flat, Open, Rolled, Teardrop, Rope or Double hems.' }),
  feature(BendCmd, { id: 'sm.bend', label: 'Bend', icon: 'sm-bend', featureType: 'smBend', baseName: 'Bend', edits: 'smBend', tip: 'Bend a flat sheet face along a sketch line.' }),
  feature(UnfoldCmd, { id: 'sm.unfold', label: 'Unfold', icon: 'sm-unfold', featureType: 'smUnfold', baseName: 'Unfold', edits: 'smUnfold', tip: 'Lay the sheet flat in the timeline so you can sketch and cut across bends, then Refold.' }),
  feature(RefoldCmd, { id: 'sm.refold', label: 'Refold', icon: 'sm-refold', featureType: 'smRefold', baseName: 'Refold', edits: 'smRefold', tip: 'Fold an unfolded sheet back up, carrying the cuts made while flat.' }),
  feature(RipCmd, { id: 'sm.rip', label: 'Rip', icon: 'sm-rip', featureType: 'smRip', baseName: 'Rip', edits: 'smRip', tip: 'Cut a gap along a corner edge so the walls can unfold.' }),
  feature(CornerClosureCmd, { id: 'sm.corner', label: 'Corner Closure', icon: 'sm-corner', featureType: 'smCorner', baseName: 'CornerClosure', edits: 'smCorner', tip: 'Close the corner where two flanges meet: a symmetric gap, or one flange over the other (open or half-open corners).' }),
  feature(ConvertCmd, { id: 'sm.convert', label: 'Convert to Sheet Metal', icon: 'sm-convert', featureType: 'smConvert', baseName: 'ConvertToSheetMetal', edits: 'smConvert', tip: 'Make a uniform-thickness body sheet metal; sharp edges become bends.' }),
  {
    id: 'sm.flat', label: 'Create Flat Pattern', icon: 'sm-flat-pattern', context: 'model', enabled: designOnly, noRepeat: true,
    tip: 'Unfold a sheet metal body onto a stationary face. Export the blank as DXF from the flat pattern.',
    run: async (app) => { if (app.mode === 'sketch') await app.exitSketchMode(true); startFlatPattern(app); },
  },
  { id: 'sm.rules', label: 'Sheet Metal Rules', icon: 'sm-rules', context: 'any', noRepeat: true, tip: 'Thickness, K factor, bend radius, reliefs and gaps (design + shop library).', run: (app) => openSheetRules(app) },
  {
    id: 'sm.exportDxf', label: 'Export Flat Pattern DXF…', icon: 'export-dxf', context: 'any', noRepeat: true,
    run: async (app, args) => {
      if (app.mode === 'flat') { await app.exportFlatDXF(); return; }
      const sel = app.selection.find((s) => s.bodyId && (app.bodyList || []).find((b) => b.id === s.bodyId)?.kind === 'sheet');
      const id = args?.bodyId || sel?.bodyId || (app.bodyList || []).filter((b) => b.kind === 'sheet').map((b) => b.id)[0];
      if (!id) { toast('No sheet metal body to export', 'warn'); return; }
      await app.exportFlatDXF(id);
    },
  },
  { id: 'flat.exportDxf', label: 'Export DXF…', icon: 'export-dxf', context: 'flat', noRepeat: true, run: (app) => app.exportFlatDXF() },
  { id: 'flat.finish', label: 'Finish Flat Pattern', icon: 'sm-flat-pattern', context: 'flat', finish: true, noRepeat: true, run: (app) => app.exitFlatPattern() },
];

export const SHEET_TAB = {
  id: 'sheet', label: 'SHEET METAL', groups: [
    { label: 'CREATE', buttons: ['sketch.create', 'sm.flange', 'sm.contour', 'sm.hem', 'sm.flat'], menu: ['sketch.create', '-', 'sm.flange', 'sm.contour', 'sm.hem', '-', 'extrude', 'hole', 'pattern.rect', 'pattern.circ', 'mirror', '-', 'sm.flat'] },
    { label: 'MODIFY', buttons: ['sm.bend', 'sm.unfold', 'sm.refold', 'sm.rip', 'sm.corner', 'sm.convert', 'sm.rules'], menu: ['sm.bend', 'sm.unfold', 'sm.refold', 'sm.rip', 'sm.corner', 'sm.convert', '-', 'presspull', 'fillet', 'chamfer', 'combine', 'move', '-', 'sm.rules', 'parameters', 'computeAll', 'delete'] },
    { label: 'CONSTRUCT', buttons: ['plane.offset'], menu: ['plane.offset', 'plane.angle', 'plane.mid', 'plane.3pt', '-', 'axis.edge', 'axis.cyl', 'axis.2pt'] },
    { label: 'INSPECT', buttons: ['measure', 'section'], menu: ['measure', 'section'] },
    { label: 'INSERT', buttons: ['insert.dxf'], menu: ['insert.dxf', 'insert.step'] },
    { label: 'EXPORT', buttons: ['sm.exportDxf'], menu: ['sm.exportDxf', 'export.step', 'export.stl'] },
  ],
};

export const FLAT_TAB = {
  id: 'flat', label: 'FLAT PATTERN', contextual: true, groups: [
    { label: 'EXPORT', buttons: ['flat.exportDxf'], menu: ['flat.exportDxf'] },
    { label: 'INSPECT', buttons: ['measure'], menu: ['measure'] },
    { label: 'SETUP', buttons: ['sm.rules'], menu: ['sm.rules'] },
    { label: 'FINISH', buttons: ['flat.finish'] },
  ],
};

export function registerSheetMetal(app) {
  app.register(SHEET_COMMANDS);
  addDesignTab(SHEET_TAB, 'solid');
  WORKSPACES.design.modeTabs = { ...(WORKSPACES.design.modeTabs || {}), flat: FLAT_TAB };
  registerSheetResolvers();
  installFlatPattern(app.constructor);
  // regenerate -> refresh an open flat pattern
  app.on('regenerated', () => { if (app.mode === 'flat') app.refreshFlat(); });
  app.on('docLoaded', () => { if (app.mode === 'flat') app.exitFlatPattern(); });
  // body context menu
  app.bodyMenuExtras.push((bodyId, info) => (info?.kind === 'sheet' ? [
    { sep: true },
    { label: 'Create Flat Pattern', icon: 'sm-flat-pattern', action: () => app.enterFlatPattern(bodyId) },
    { label: 'Export Flat Pattern DXF…', icon: 'export-dxf', action: () => app.exportFlatDXF(bodyId) },
  ] : []));
  // browser rows
  app.browserSections = app.browserSections || [];
  app.browserSections.push((panel) => {
    const fps = app.doc.data.flatPatterns || {};
    const keys = Object.keys(fps);
    if (!keys.length) return;
    panel.row({ depth: 1, key: 'flats', label: 'Flat Patterns', icon: 'folder' });
    if (panel.open.flats === false) return;
    for (const k of keys) {
      const live = [...app.vp.bodies.keys()].find((id) => app.flatKey(id) === k);
      const name = live ? app.doc.bodyState(live).name : '(body removed)';
      panel.row({
        depth: 2, label: `Flat Pattern – ${name}`, icon: 'sm-flat-pattern', status: live ? null : 'warn',
        onDbl: () => { if (live) app.enterFlatPattern(live); },
        onMenu: (e) => showMenu([
          { label: 'Open Flat Pattern', icon: 'sm-flat-pattern', disabled: !live, action: () => app.enterFlatPattern(live) },
          { label: 'Export DXF…', icon: 'export-dxf', disabled: !live, action: () => app.exportFlatDXF(live) },
          { sep: true },
          { label: 'Delete', icon: 'trash', action: () => { if (app.mode === 'flat' && app.flat?.key === k) app.exitFlatPattern(); delete fps[k]; app.doc.touch('flat'); panel.render(); } },
        ], { x: e.clientX, y: e.clientY }),
      });
    }
  });
  // bend lines on unfolded bodies (model view)
  app.on('display', () => drawUnfoldBends(app));
  app.on('mode', () => drawUnfoldBends(app));
  // marking menu in the flat pattern
  app.markingRings = app.markingRings || {};
  app.markingRings.flat = { ring: ['flat.finish', 'flat.exportDxf', 'measure', 'sm.rules', 'undo', 'redo', null, null], list: ['flat.exportDxf', 'flat.finish'] };
}

/** Dashed bend centerlines (and extents) on bodies that are currently unfolded in the timeline. */
function drawUnfoldBends(app) {
  const vp = app.vp;
  const g = vp.groups.overlay;
  for (const c of [...g.children]) if (c.userData.unfoldBends) { g.remove(c); vp.disposeObject(c); }
  if (app.mode !== 'model') return;
  for (const b of app.bodyList || []) {
    if (!b.unfoldBends?.length) continue;
    const vb = vp.bodies.get(b.id);
    if (!vb || !vb.visible) continue;
    const up = [], dn = [], ext = [];
    for (const bd of b.unfoldBends) {
      (bd.up ? up : dn).push(...bd.center[0], ...bd.center[1]);
      ext.push(...bd.start[0], ...bd.start[1], ...bd.end[0], ...bd.end[1]);
    }
    const add = (pos, color, w, dashed) => {
      if (!pos.length) return;
      const l = vp.fatLines(pos, color, w, dashed ? { dashed: true, dashSize: 0.25, gapSize: 0.12, renderOrder: 7, depthTest: false } : { opacity: 0.7, renderOrder: 6, depthTest: false });
      l.userData.unfoldBends = true;
      g.add(vp.follow(l, b.id)); // pulled apart with its body in an exploded view
    };
    add(ext, 0x8a949e, 1, false);
    add(up, 0x2fa84f, 1.6, true);
    add(dn, 0xd9622b, 1.6, true);
  }
  vp.requestRender();
}
