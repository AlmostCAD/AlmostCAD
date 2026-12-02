// STEEL toolset registration: frame commands, the STEEL tab, resolvers, the cut
// list (window, browser folder, live refresh after every regenerate), body icons/names and the marking menu ring.
import { addDesignTab } from '../commands/index.js';
import { FrameCmd, MiterCmd, TrimToCmd, TrimFaceCmd, NotchCmd, LengthCmd, PlateCmd, GussetCmd } from '../commands/frames.js';
import { registerFrameResolvers } from './resolve.js';
import { groupCutList, familyIcon, FRAME_STANDARDS } from './cutlist.js';
import { openCutList } from '../ui/cutList.js';
import { showMenu } from '../ui/dom.js';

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

export const FRAME_COMMANDS = [
  feature(FrameCmd, { id: 'fr.insert', label: 'Insert Frame', icon: 'fr-insert', featureType: 'frame', baseName: 'Frame', edits: 'frame', tip: 'Place structural members (AISC W, C, L, HSS, pipe, bar) along sketch lines or straight edges, or one free member by its start, direction and length, with mitered or butted corners.' }),
  feature(MiterCmd, { id: 'fr.miter', label: 'Miter', icon: 'fr-miter', featureType: 'frameMiter', baseName: 'Miter', edits: 'frameMiter', tip: 'Miter the corner where two members meet (optional gap).' }),
  feature(TrimToCmd, { id: 'fr.trimTo', label: 'Trim to Member', icon: 'fr-trim-extend', featureType: 'frameTrimTo', baseName: 'TrimToMember', edits: 'frameTrimTo', tip: 'Butt members against another member: their ends are trimmed or extended to its face.' }),
  feature(TrimFaceCmd, { id: 'fr.trimFace', label: 'Trim/Extend to Face', icon: 'fr-trim-extend', featureType: 'frameTrimFace', baseName: 'TrimToFace', edits: 'frameTrimFace', tip: 'Trim or extend member ends to a planar face or a plane (with offset).' }),
  feature(NotchCmd, { id: 'fr.notch', label: 'Notch', icon: 'fr-notch', featureType: 'frameNotch', baseName: 'Notch', edits: 'frameNotch', tip: 'Cope members around another member (its bounding box plus clearance, or its exact profile).' }),
  feature(LengthCmd, { id: 'fr.length', label: 'Lengthen/Shorten', icon: 'fr-lengthen', featureType: 'frameLength', baseName: 'Lengthen', edits: 'frameLength', tip: 'Change a member length at one or both ends; mitered and trimmed ends keep their shape.' }),
  feature(PlateCmd, { id: 'fr.plate', label: 'Base Plate / End Cap', icon: 'fr-baseplate', featureType: 'framePlate', baseName: 'Plate', edits: 'framePlate', tip: 'Plate on a member end with 0, 1, 2 or 4 bolt holes; inset it for an end cap.' }),
  feature(GussetCmd, { id: 'fr.gusset', label: 'Gusset', icon: 'fr-gusset', featureType: 'frameGusset', baseName: 'Gusset', edits: 'frameGusset', tip: 'Triangular gusset in the inside corner of two members (corner clip for the weld).' }),
  { id: 'fr.cutlist', label: 'Cut List', icon: 'fr-cutlist', context: 'any', noRepeat: true, tip: 'Members grouped by section, length and end angles; plates; stock to order. Export CSV or print.', run: (app) => openCutList(app) },
];

export const STEEL_TAB = {
  id: 'steel', label: 'STEEL', groups: [
    { label: 'CREATE', buttons: ['sketch.create', 'fr.insert', 'fr.plate', 'fr.gusset'], menu: ['sketch.create', '-', 'fr.insert', '-', 'fr.plate', 'fr.gusset', '-', 'extrude', 'hole', 'pattern.rect', 'pattern.circ', 'mirror'] },
    { label: 'MODIFY', buttons: ['fr.miter', 'fr.trimTo', 'fr.trimFace', 'fr.notch', 'fr.length'], menu: ['fr.miter', 'fr.trimTo', 'fr.trimFace', 'fr.notch', 'fr.length', '-', 'presspull', 'fillet', 'chamfer', 'combine', 'move', '-', 'parameters', 'delete'] },
    { label: 'CONSTRUCT', buttons: ['plane.offset'], menu: ['plane.offset', 'plane.angle', 'plane.mid', 'plane.3pt', '-', 'axis.edge', 'axis.cyl', 'axis.2pt'] },
    { label: 'INSPECT', buttons: ['measure', 'fr.cutlist'], menu: ['measure', 'section', '-', 'fr.cutlist'] },
    { label: 'INSERT', buttons: ['insert.dxf'], menu: ['insert.dxf', 'insert.step'] },
    { label: 'EXPORT', buttons: ['export.step'], menu: ['fr.cutlist', 'export.step', 'export.stl'] },
  ],
};

export function registerFrameTools(app) {
  app.register(FRAME_COMMANDS);
  addDesignTab(STEEL_TAB, 'sheet');
  registerFrameResolvers();

  // cut list rows for the current model state (frame bodies only), refreshed after every regenerate
  app.cutList = [];
  let seq = 0;
  app.refreshCutList = async () => {
    const my = ++seq;
    let rows = [];
    if ((app.bodyList || []).some((b) => b.kind === 'frame')) {
      try { rows = (await app.kernel.call('cutList', { index: app.doc.marker - 1 })).rows || []; } catch (e) { console.warn('[cut list]', e); }
    }
    if (my !== seq) return app.cutList; // a newer refresh is on its way
    for (const r of rows) r.name = app.doc.bodyState(r.bodyId).name || r.bodyId;
    const changed = JSON.stringify(rows) !== JSON.stringify(app.cutList);
    app.cutList = rows;
    if (changed) { app.emit('cutlist', rows); app.browser?.render(); }
    return rows;
  };
  app.on('regenerated', () => { app.refreshCutList(); });
  app.on('docLoaded', () => { app.cutList = []; });

  // unique, readable names for members and plates: "HSS3x3x3/16 (1)", "PL 1/2 x 8 x 8 (1)", "Gusset (1)"
  app.bodyNamers = app.bodyNamers || [];
  app.bodyNamers.push((b, doc) => {
    if (b.kind !== 'frame' || !b.nameHint) return null;
    const c = doc.data.counters;
    const key = `frame:${b.nameHint}`;
    c[key] = (c[key] || 0) + 1;
    return `${b.nameHint} (${c[key]})`;
  });
  app.bodyIconFor = ((prev) => (b) => {
    if (b.kind === 'frame') return familyIcon(b.meta?.frame?.family, b.meta?.plate?.kind || null);
    return prev ? prev(b) : null;
  })(app.bodyIconFor);

  // browser: Cut List folder — items select their bodies
  app.browserSections = app.browserSections || [];
  app.browserSections.push((panel) => {
    const rows = app.cutList || [];
    if (!rows.length) return;
    const g = groupCutList(rows, { denom: FRAME_STANDARDS.lengthDenom || 16 });
    panel.row({
      depth: 1, key: 'cutlist', label: `Cut List (${g.totals.pieces})`, icon: 'fr-cutlist', onDbl: () => openCutList(app),
      onMenu: (e) => showMenu([{ label: 'Open Cut List…', icon: 'fr-cutlist', action: () => openCutList(app) }], { x: e.clientX, y: e.clientY }),
    });
    if (panel.open.cutlist === false) return;
    for (const it of g.items) {
      const what = it.kind === 'member' ? `${it.label} · ${app.fmtLen(it.length, { denom: FRAME_STANDARDS.lengthDenom || 16 })}` : it.label;
      panel.row({
        depth: 2, label: `${what}  (${it.qty})`, icon: it.kind === 'member' ? familyIcon(it.family) : familyIcon(null, /gusset/.test(it.label) ? 'gusset' : 'plate'),
        onClick: () => { app.setSelection(it.bodyIds.filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id }))); app.vp.requestRender(); },
        onDbl: () => openCutList(app),
      });
    }
  });

  // marking menu ring on the STEEL tab
  app.markingRings = app.markingRings || {};
  app.markingRings['tab:steel'] = { ring: ['repeat', 'delete', 'fr.miter', 'undo', 'redo', 'fr.trimTo', 'fr.insert', 'sketch.create'], list: ['fr.insert', 'fr.miter', 'fr.trimTo', 'fr.trimFace', 'fr.notch', 'fr.length', 'fr.plate', 'fr.gusset', 'fr.cutlist'] };
}
