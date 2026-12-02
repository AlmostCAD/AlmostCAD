// The DRAWING workspace's drafting commands (0.72.0, update B3): every drafting tool of drafttools.js as a command, the
// DRAFT tab they sit on, Line Style and Color for the drafting picked, and the window a drafting item is edited in.
import { modal, h, toast, showMenu } from '../ui/dom.js';
import { startDraft, pickedDrafts } from './drafttools.js';
import { startModify, setPinned, createSimilar } from './draftmodify.js';
import { setMode, draftingSettings } from './draftstatus.js';
import { MODES } from './draftinput.js';
import { LINE_STYLES, STYLE_IDS, DRAFT_COLORS, SYMBOLS, SYMBOL_IDS, KIND_LABELS } from './draft.js';
import { HATCH_PATTERNS, PATTERN_IDS } from './draftfill.js';

const ws = (app) => app.drawingWs;
const inDrawing = (app) => app.workspace === 'drawing' && !!ws(app)?.drawing;
const DW = 'drawing';
const hasPicked = (app) => inDrawing(app) && pickedDrafts(app).length > 0;
const tool = (id, label, icon, key, tip, extra = {}) => ({
  id: `dw.dl.${id}`, label, icon, context: DW, enabled: inDrawing, run: (app, a) => startDraft(app, id, a || {}), tip, ...(key ? { key } : {}), ...extra,
});

export const DRAFT_COMMANDS = [
  // lines
  tool('line', 'Line', 'line', 'DL', 'Draw lines on the sheet: click each point or type a length (10\'6", 3\'<45). Chain carries on from the last point; Offset and Radius options; Shift keeps it straight.'),
  tool('pline', 'Polyline', 'dl-polyline', 'PL', 'One line of straights and arcs (PL): A for an arc, L for a straight, C to close it.'),
  tool('arc3', 'Arc - 3 Point', 'arc-3pt', '', 'An arc through three points: its start, a point on it, its end.'),
  tool('arcSER', 'Arc - Start-End-Radius', 'arc-3pt', '', 'Click the arc\'s ends, then move to its size.'),
  tool('arcCenter', 'Arc - Center-Ends', 'arc-center', '', 'Click the center, where the arc starts, then where it ends: it runs the way you move.'),
  tool('arcTangent', 'Arc - Tangent End', 'arc-tangent', '', 'An arc carrying on from the end of a drafting line or arc.'),
  tool('arcFillet', 'Arc - Fillet', 'sketch-fillet', '', 'An arc between two drafting lines, the lines cut back to it.'),
  tool('spline', 'Spline', 'spline', '', 'A smooth curve through the points clicked.'),
  tool('freehand', 'Freehand', 'dl-freehand', 'SK', 'Press and draw by hand.'),
  // shapes
  tool('rect', 'Rectangle', 'rect-2pt', 'REC', 'A rectangle from two corners (REC), or type width,height; rounded corners with Radius.'),
  tool('rect3', 'Rectangle - 3 Point', 'rect-3pt', '', 'A rectangle at any angle: one side\'s two ends, then its width.'),
  tool('rectCenter', 'Rectangle - Center', 'rect-center', '', 'A rectangle from its center and a corner.'),
  tool('polygon', 'Polygon', 'polygon', 'POL', 'A regular polygon (POL): its sides, then the center and a corner or the middle of a side.'),
  tool('circle', 'Circle', 'circle-center', 'CI', 'A circle from its center and radius (CI); with Radius on, a click places it.'),
  tool('circle2', 'Circle - 2 Point', 'circle-2pt', '', 'A circle from the two ends of a diameter.'),
  tool('circle3', 'Circle - 3 Point', 'circle-3pt', '', 'A circle through three points.'),
  tool('circleTTR', 'Circle - Tangent', 'circle-tangent', '', 'A circle of a radius touching two lines, circles or arcs.'),
  tool('ellipse', 'Ellipse', 'dl-ellipse', 'EL', 'An ellipse (EL): its center, one axis end, then how wide the other way.'),
  tool('ellipseArc', 'Partial Ellipse', 'dl-ellipse-arc', '', 'Part of an ellipse: the ellipse, then where it starts and ends.'),
  tool('slot', 'Slot', 'slot', '', 'A slot: the centers of its two ends, then how wide.'),
  tool('donut', 'Donut', 'dl-donut', 'DO', 'Filled rings and dots (DO): the inside and outside diameters, then a click a donut.'),
  // construction
  tool('point', 'Point', 'point', 'PO', 'A point mark where you click (PO).'),
  tool('xline', 'Construction Line', 'construction', 'XL', 'Lines running right across the sheet through a point (XL), to line things up.'),
  tool('ray', 'Ray', 'dl-ray', 'RAY', 'Lines from a point on out to the sheet\'s edge (RAY).'),
  tool('refplane', 'Reference Plane', 'dl-refplane', 'RP', 'A green dashed line to work to (RP); it never prints.'),
  tool('pickLines', 'Pick Lines', 'dl-pick-lines', '', 'Click a duct\'s side, a wall, a grid line or a view\'s edge: a drafting line is drawn on it, Offset off it.'),
  tool('divide', 'Divide', 'dl-divide', 'DIV', 'Points that split a drafting line, arc or curve into equal parts (DIV).'),
  tool('measure', 'Measure', 'dl-measure', '', 'Points every length along a drafting line, arc or curve.'),
  // detail
  tool('arrow', 'Arrow', 'dl-arrow', '', 'An arrow: its tail, then its point; heads filled, open, a dot or a tick.'),
  tool('dline', 'Double Line', 'dl-dline', '', 'Two lines a width apart along the path clicked, closed at the ends or open.'),
  tool('breakline', 'Break Line', 'dl-breakline', '', 'A break line with its zigzag in the middle.'),
  tool('matchline', 'Match Line', 'dl-matchline', '', 'A heavy dash-dot match line with its words (MATCH LINE - SEE SHEET ...).'),
  tool('insulation', 'Insulation', 'dl-insulation', '', 'Batt insulation drawn along a line, as thick as its width.'),
  // regions
  tool('region', 'Filled Region', 'dl-region', 'FR', 'A region filled solid or with a pattern (FR): drawn round, picked inside, or a closed shape picked.'),
  tool('hatch', 'Hatch', 'dl-hatch', 'BH', 'Hatch an area (BH): click inside it; patterns, their scale and angle.'),
  tool('mask', 'Masking Region', 'dl-mask', 'MR', 'A white region that hides what is under it on the sheet (MR).'),
  tool('boundary', 'Boundary', 'dl-boundary', 'BO', 'Click inside a closed area: a closed polyline round it (BO).'),
  // symbols
  tool('symbol', 'Symbol', 'dl-symbol', 'SY', 'The symbols gallery (SY): north arrow, hanger, trapeze, volume damper, fire damper, access door, turning vanes, flex duct.'),
  ...SYMBOL_IDS.map((k) => ({
    id: `dw.dl.sym.${k}`, label: SYMBOLS[k].label, icon: 'dl-symbol', context: DW, enabled: inDrawing,
    run: (app) => startDraft(app, 'symbol', { sym: k }), tip: `Put a ${SYMBOLS[k].label.toLowerCase()} symbol on the sheet.`,
  })),
  // the drafting picked
  { id: 'dw.dl.style', label: 'Line Style', icon: 'dw-line-style', context: DW, enabled: hasPicked, noRepeat: true, run: (app) => styleMenu(app), tip: 'The line style of the drafting picked: thin, medium, wide, hidden, center, phantom, dashed or overhead.' },
  { id: 'dw.dl.color', label: 'Draft Color', icon: 'appearance', context: DW, enabled: hasPicked, noRepeat: true, run: (app) => colorMenu(app), tip: 'The color of the drafting picked.' },
];

// (0.73.0, update B4) the drafting's MODIFY and MEASURE tools (draftmodify.js), Pin / Unpin / Create Similar, the drafting
// aids as commands (the palette finds them; their F keys work anywhere on the sheet) and the Drafting Settings. A key
// shares with the duct's MODIFY tools (MV, CO, RO, MM, DM, AL, OF, AR, TR, SL, PN, UP, CS) is shared: ductsheet.js sends it
// to the drafting's tool when the drafting is picked, or nothing is and the DRAFT tab is up.
const mtool = (id, label, icon, key, tip, extra = {}) => ({
  id: `dw.dm.${id}`, label, icon, context: DW, enabled: inDrawing, run: (app, a) => startModify(app, id, a || {}), tip, ...(key ? { key } : {}), ...extra,
});
const shared = { sharedKey: true };
DRAFT_COMMANDS.push(
  mtool('move', 'Move', 'move-translate', 'MV', 'Move the drafting picked: click the point it moves from, then where it goes, or type how far (MV).', shared),
  mtool('copy', 'Copy', 'copy', 'CO', 'Copies of the drafting picked: the point they are copied from, then where each goes (CO).', shared),
  mtool('rotate', 'Rotate', 'move-rotate', 'RO', 'Turn the drafting picked about its middle (Space: the center), by two clicks or a typed angle (RO).', shared),
  mtool('mirrorPick', 'Mirror - Pick Axis', 'sketch-mirror', 'MM', 'Mirror the drafting picked about a line you click: drafting, a duct, a wall or a grid line (MM).', shared),
  mtool('mirrorDraw', 'Mirror - Draw Axis', 'sketch-mirror', 'DM', 'Mirror the drafting picked about a line you draw with two clicks (DM).', shared),
  mtool('scale', 'Scale', 'sketch-scale', 'RE', 'Make the drafting picked bigger or smaller about a base point: a scale typed, or by two lengths (RE).'),
  mtool('align', 'Align', 'tk-align', 'AL', 'Line a drafting line up with another line: click the line to line up with, then the drafting line (AL).', shared),
  mtool('offset', 'Offset', 'sketch-offset', 'OF', 'A copy of a drafting line, arc, circle or polyline the distance off it, on the side the pointer is (OF).', shared),
  mtool('array', 'Array', 'sketch-pattern-rect', 'AR', 'Copies of the drafting picked in rows and columns, round a center, or along a path (AR).', shared),
  mtool('trim', 'Trim', 'trim', 'TM', 'Click the piece of drafting to cut away: every line on the sheet cuts it. Shift: extend.'),
  mtool('extend', 'Extend', 'extend', 'EX', 'Click near the end of a drafting line or arc: it runs on to the first line it meets. Shift: trim.'),
  mtool('trimSingle', 'Trim/Extend Single Element', 'trim', '', 'Click the boundary, then the drafting to trim or extend to it on the part that stays.'),
  mtool('trimMulti', 'Trim/Extend Multiple Elements', 'trim', '', 'Click the boundary, then each drafting line to trim or extend to it on the part that stays.'),
  mtool('corner', 'Trim/Extend to Corner', 'extend', 'TR', 'Click two drafting lines on the parts that stay: each runs on, or is cut back, to the corner (TR).', shared),
  mtool('break', 'Break', 'break', 'BR', 'Click a drafting line where the break starts and where it ends: the part between goes (BR).'),
  mtool('breakAt', 'Break at Point', 'break', 'SL', 'Click a drafting line, arc or polyline where it splits in two.', shared),
  mtool('splitGap', 'Split with Gap', 'break', '', 'Click a drafting line where a gap of the width is cut out.'),
  mtool('fillet', 'Fillet', 'sketch-fillet', 'FL', 'Round the corner between two drafting lines (or two sides of a polyline) with an arc of the radius (FL).'),
  mtool('chamfer', 'Chamfer', 'chamfer', 'CHA', 'Cut the corner between two drafting lines off the two distances back (CHA).'),
  mtool('blend', 'Blend Curve', 'spline', '', 'A smooth curve joining the ends of two drafting lines, arcs or polylines.'),
  mtool('stretch', 'Stretch', 'move-p2p', '', 'A window over ends of drafting, then from a point to a point: the ends inside move, what crosses stretches.'),
  mtool('lengthen', 'Lengthen', 'extend', 'LEN', 'Make a drafting line or arc longer or shorter at the end clicked: by a delta, a percent, a total or dragged (LEN).'),
  mtool('join', 'Join', 'joint', 'JO', 'Drafting lines and arcs that meet end to end made one line, arc or polyline (JO).'),
  mtool('explode', 'Explode', 'explode', '', 'Polylines, regions, double lines and symbols taken apart into lines, arcs and circles.'),
  mtool('reverse', 'Reverse', 'move-rotate', '', 'Drafting lines, arcs, polylines and splines run the other way.'),
  mtool('overkill', 'Overkill', 'appearance-remove', '', 'Drafting lines drawn twice over each other taken out, overlapping ones of a style made one.'),
  mtool('pedit', 'Edit Polyline', 'dl-polyline', 'PE', 'Add and take out a polyline\'s points, straighten a side or make it an arc, close it, join what touches it (PE).'),
  mtool('linework', 'Linework', 'dw-line-style', 'LW', 'Click lines to give them a line style: drafting, and a duct plan\'s background lines (or hide them) on this sheet (LW).'),
  mtool('match', 'Match Properties', 'appearance', 'MA', 'Click drafting to copy its look from, then drafting to give it to: line style, color, a region\'s pattern (MA).', shared),
  mtool('measure', 'Measure', 'measure', 'DI', 'Measure distances on the sheet in real feet: point to point, a chain, across and up (DI).'),
  mtool('measureAngle', 'Measure Angle', 'plane-angle', '', 'The angle between two legs: a point on one, the corner, a point on the other.', { run: (app) => startModify(app, 'measure', { mode: 'angle' }) }),
  mtool('measureArea', 'Measure Area', 'measure', 'AA', 'An area and its perimeter in square feet: clicked round, or picked inside (AA).', { run: (app) => startModify(app, 'measure', { mode: 'area' }) }),
  mtool('measureObject', 'Measure Object', 'measure', '', 'The length of a drafting line, arc, circle or a duct\'s center line; an arc\'s or circle\'s radius.', { run: (app) => startModify(app, 'measure', { mode: 'object' }) }),
  { id: 'dw.dm.pin', label: 'Pin Drafting', icon: 'pin', context: DW, enabled: hasPicked, noRepeat: true, key: 'PN', sharedKey: true, run: (app) => setPinned(app, true), tip: 'Pin the drafting picked: it is not moved, changed or deleted until it is unpinned (PN).' },
  { id: 'dw.dm.unpin', label: 'Unpin Drafting', icon: 'unpin', context: DW, enabled: hasPicked, noRepeat: true, key: 'UP', sharedKey: true, run: (app) => setPinned(app, false), tip: 'Unpin the drafting picked (UP).' },
  { id: 'dw.dm.similar', label: 'Create Similar (Drafting)', icon: 'copy', context: DW, enabled: hasPicked, noRepeat: true, key: 'CS', sharedKey: true, run: (app) => createSimilar(app), tip: 'The tool that drew the drafting picked, with its line style and color (CS).' },
  { id: 'dw.draftSettings', label: 'Drafting Settings', icon: 'gear', context: DW, enabled: inDrawing, noRepeat: true, run: (app) => draftingSettings(app), tip: 'Which object snaps run, the polar tracking angle and the grid\'s spacing.' },
  ...MODES.map((m) => ({ id: `dw.mode.${m.id}`, label: { grid: 'Grid', gsnap: 'Grid Snap', ortho: 'Ortho', polar: 'Polar Tracking', osnap: 'Object Snaps', otrack: 'Object Snap Tracking', dyn: 'Dynamic Input' }[m.id], icon: 'gear', context: DW, enabled: inDrawing, noRepeat: true, key: m.key, sharedKey: true, run: (app) => setMode(app, m.id), tip: `${m.tip}.` })),
);

/** The keys typed on the sheet (ductsheet.js SHEET_KEYS takes them in): the tool's command (shared ones: ductsheet.js). */
export const DRAFT_KEYS = Object.fromEntries(DRAFT_COMMANDS.filter((c) => typeof c.key === 'string' && c.key.length > 1 && !c.sharedKey).map((c) => [c.key, { label: c.label, cmd: c.id }]));

/** Where the pointer was last (a menu opened from a key or the ribbon). */
const at = (app) => app.pointerClient?.() || { x: 400, y: 300 };

function styleMenu(app) {
  const list = pickedDrafts(app);
  if (!list.length) { toast('Pick drafting on the sheet first', 'info'); return; }
  const w = ws(app);
  const set = (k) => w.edit('Line Style', () => { for (const d of list) { if (d.kind === 'region') d.edge = k; else d.style = k; } }, { recompute: false });
  const p = at(app);
  showMenu(STYLE_IDS.map((k) => ({ label: LINE_STYLES[k].label, checked: (list[0].kind === 'region' ? list[0].edge : list[0].style) === k, action: () => set(k) }))
    .concat(list.some((d) => d.kind === 'region') ? [{ sep: true }, { label: 'No Boundary Line', action: () => set('none') }] : []), { x: p.x, y: p.y });
}

function colorMenu(app) {
  const list = pickedDrafts(app);
  if (!list.length) { toast('Pick drafting on the sheet first', 'info'); return; }
  const w = ws(app);
  const p = at(app);
  showMenu(DRAFT_COLORS.map((c) => ({
    label: c.label, checked: (list[0].color || '#000000') === c.id,
    action: () => w.edit('Color', () => { for (const d of list) { if (c.id === '#000000') delete d.color; else d.color = c.id; } }, { recompute: false }),
  })), { x: p.x, y: p.y });
}

// ------------------------------------------------------------------------------------------ edit

/**
 * A drafting item's window (double-click, Edit…): its line style and color, and what is its own - a match line's
 * words, a region's pattern, a symbol's size and angle, a point's look, an arrow's heads, widths.
 */
export function editDraft(app, d) {
  const w = ws(app);
  const rows = [];
  const row = (label, el) => { rows.push(h('div', { class: 'drow' }, h('label', null, label), el)); return el; };
  const sel = (opts, v) => { const s = h('select', { class: 'inp' }, opts.map((o) => h('option', { value: o.value }, o.label))); s.value = v; return s; };
  const inp = (v, ph = '') => h('input', { class: 'inp', value: v, placeholder: ph });
  const fmt = (v) => app.fmtLen(v);
  const lenOf = (el, dflt) => { try { const v = app.doc.evalExpr(el.value || '0', 'length'); return Number.isFinite(v) ? v : dflt; } catch { return dflt; } };
  const E = {};
  const isRegion = d.kind === 'region';
  if (d.kind !== 'refplane' && d.kind !== 'point' && d.kind !== 'donut' && d.kind !== 'matchline') {
    const opts = (isRegion ? [{ value: 'none', label: 'None (no line)' }] : []).concat(STYLE_IDS.map((k) => ({ value: k, label: LINE_STYLES[k].label })));
    E.style = row(isRegion ? 'Boundary Line' : 'Line Style', sel(opts, isRegion ? (d.edge || 'none') : (d.style || 'thin')));
  }
  if (d.kind !== 'refplane') E.color = row('Color', sel(DRAFT_COLORS.map((c) => ({ value: c.id, label: c.label })), d.color || '#000000'));
  if (isRegion && !d.mask) {
    E.fill = row('Pattern', sel(PATTERN_IDS.map((k) => ({ value: k, label: HATCH_PATTERNS[k].label })), d.fill || 'solid'));
    E.pscale = row('Pattern Scale', inp(String(d.pscale ?? 1)));
    E.pang = row('Pattern Angle (degrees)', inp(String(d.pang ?? 0)));
  }
  if (d.kind === 'matchline') E.text = row('Words', inp(d.text ?? ''));
  if (d.kind === 'refplane') E.name = row('Name', inp(d.name ?? '', 'Optional'));
  if (d.kind === 'point') E.look = row('Looks Like', sel([{ value: 'cross', label: 'A cross' }, { value: 'dot', label: 'A dot' }, { value: 'x', label: 'An X' }, { value: 'circle', label: 'A circle with a cross' }], d.look || 'cross'));
  if (d.kind === 'arrow') {
    E.ends = row('Heads', sel([{ value: 'end', label: 'At the end' }, { value: 'both', label: 'At both ends' }], d.ends || 'end'));
    E.head = row('Head', sel([{ value: 'filled', label: 'Filled' }, { value: 'open', label: 'Open' }, { value: 'dot', label: 'Dot' }, { value: 'tick', label: 'Tick' }], d.head || 'filled'));
    E.size = row('Head Size (paper)', inp(fmt(d.size ?? 0.125)));
  }
  if (d.kind === 'donut') { E.r0 = row('Inside Diameter', inp(fmt((d.r0 || 0) * 2))); E.r1 = row('Outside Diameter', inp(fmt((d.r1 || 0) * 2))); }
  if (d.kind === 'dline') {
    E.w = row('Width', inp(fmt(d.w || 12)));
    E.just = row('Drawn By', sel([{ value: 'center', label: 'Its middle' }, { value: 'left', label: 'Its left side' }, { value: 'right', label: 'Its right side' }], d.just || 'center'));
    E.caps = row('Ends', sel([{ value: 'both', label: 'Closed at both ends' }, { value: 'none', label: 'Open' }, { value: 'start', label: 'Closed at the start' }, { value: 'end', label: 'Closed at the end' }], d.caps || 'both'));
  }
  if (d.kind === 'insulation') E.w = row('Width (thickness)', inp(fmt(d.w || 2)));
  if (d.kind === 'breakline') E.size = row('Zigzag Size (paper)', inp(fmt(d.size ?? 0.25)));
  if (d.kind === 'circle') E.r = row('Radius', inp(fmt(d.r)));
  if (d.kind === 'spline' || (d.kind === 'pline' && !d.shape)) { E.closed = h('input', { type: 'checkbox' }); E.closed.checked = !!d.closed; row('Closed', E.closed); }
  if (d.kind === 'symbol') {
    const S = SYMBOLS[d.sym];
    E.sym = row('Symbol', sel(SYMBOL_IDS.map((k) => ({ value: k, label: SYMBOLS[k].label })), d.sym));
    E.size = row(S?.sizeLabel || 'Size', inp(fmt(d.size ?? S?.size ?? 1)));
    E.ang = row('Angle (degrees)', inp(String(Math.round((d.ang || 0) * 100) / 100)));
    E.flip = h('input', { type: 'checkbox' }); E.flip.checked = !!d.flip; row('Flip', E.flip);
    if (S?.twoPoint) E.len = row('Length', inp(fmt(d.len || 0)));
  }
  const title = (d.kind === 'region' ? (d.mask ? 'MASKING REGION' : 'FILLED REGION') : (KIND_LABELS[d.kind] || 'DRAFTING')).toUpperCase();
  modal({
    title, width: 420, body: h('div', null, rows),
    buttons: [{ label: 'OK', primary: true, action: () => w.edit(`Edit ${KIND_LABELS[d.kind] || 'Drafting'}`, () => {
      if (E.style) { if (isRegion) d.edge = E.style.value; else d.style = E.style.value; }
      if (E.color) { if (E.color.value === '#000000') delete d.color; else d.color = E.color.value; }
      if (E.fill) d.fill = E.fill.value;
      if (E.pscale) { const v = Number(E.pscale.value); if (v > 0 && v !== 1) d.pscale = v; else delete d.pscale; }
      if (E.pang) { const v = Number(E.pang.value); if (Number.isFinite(v) && v) d.pang = v; else delete d.pang; }
      if (E.text) d.text = E.text.value.trim();
      if (E.name) { const v = E.name.value.trim(); if (v) d.name = v; else delete d.name; }
      if (E.look) d.look = E.look.value;
      if (E.ends) d.ends = E.ends.value;
      if (E.head) d.head = E.head.value;
      if (E.size) d.size = lenOf(E.size, d.size);
      if (E.r0) d.r0 = Math.max(0, lenOf(E.r0, (d.r0 || 0) * 2) / 2);
      if (E.r1) d.r1 = Math.max(d.r0 || 0, lenOf(E.r1, (d.r1 || 0) * 2) / 2);
      if (E.w) d.w = Math.max(1e-3, lenOf(E.w, d.w));
      if (E.just) d.just = E.just.value;
      if (E.caps) d.caps = E.caps.value;
      if (E.r) d.r = Math.max(1e-6, lenOf(E.r, d.r));
      if (E.closed) d.closed = E.closed.checked;
      if (E.sym) d.sym = E.sym.value;
      if (E.ang) { const v = Number(E.ang.value); if (Number.isFinite(v)) d.ang = v; }
      if (E.flip) { if (E.flip.checked) d.flip = true; else delete d.flip; }
      if (E.len) d.len = Math.max(1e-3, lenOf(E.len, d.len));
    }, { recompute: false }) }, { label: 'Cancel' }],
  });
}

// ------------------------------------------------------------------------------------------ the tab

/** DRAWING's DRAFT tab: Draw panel and Detail panel. */
export const DRAFT_TAB = {
  id: 'dwdraft', label: 'DRAFT', groups: [
    { label: 'LINES', buttons: ['dw.dl.line', 'dw.dl.pline', 'dw.dl.arc3', 'dw.dl.spline'], menu: ['dw.dl.line', 'dw.dl.pline', '-', 'dw.dl.arc3', 'dw.dl.arcSER', 'dw.dl.arcCenter', 'dw.dl.arcTangent', 'dw.dl.arcFillet', '-', 'dw.dl.spline', 'dw.dl.freehand', 'dw.dl.pickLines'] },
    { label: 'SHAPES', buttons: ['dw.dl.rect', 'dw.dl.circle', 'dw.dl.polygon', 'dw.dl.ellipse'], menu: ['dw.dl.rect', 'dw.dl.rect3', 'dw.dl.rectCenter', '-', 'dw.dl.circle', 'dw.dl.circle2', 'dw.dl.circle3', 'dw.dl.circleTTR', '-', 'dw.dl.polygon', 'dw.dl.ellipse', 'dw.dl.ellipseArc', 'dw.dl.slot', 'dw.dl.donut'] },
    { label: 'DETAIL', buttons: ['dw.dl.arrow', 'dw.dl.dline', 'dw.dl.breakline', 'dw.dl.matchline'], menu: ['dw.dl.arrow', 'dw.dl.dline', 'dw.dl.breakline', 'dw.dl.matchline', 'dw.dl.insulation'] },
    { label: 'REGION', buttons: ['dw.dl.region', 'dw.dl.hatch', 'dw.dl.mask'], menu: ['dw.dl.region', 'dw.dl.hatch', 'dw.dl.mask', '-', 'dw.dl.boundary'] },
    { label: 'CONSTRUCT', buttons: ['dw.dl.xline', 'dw.dl.refplane', 'dw.dl.point'], menu: ['dw.dl.xline', 'dw.dl.ray', 'dw.dl.refplane', '-', 'dw.dl.point', 'dw.dl.divide', 'dw.dl.measure'] },
    { label: 'SYMBOLS', buttons: ['dw.dl.symbol'], menu: ['dw.dl.symbol', '-', ...SYMBOL_IDS.map((k) => `dw.dl.sym.${k}`)] },
    { label: 'STYLE', buttons: ['dw.dl.style', 'dw.dl.color'], menu: ['dw.dl.style', 'dw.dl.color', '-', 'dw.draftSettings'] },
    // (0.73.0, update B4)
    { label: 'MODIFY', buttons: ['dw.dm.move', 'dw.dm.copy', 'dw.dm.rotate', 'dw.dm.offset'], menu: [
      'dw.dm.move', 'dw.dm.copy', 'dw.dm.rotate', 'dw.dm.mirrorPick', 'dw.dm.mirrorDraw', 'dw.dm.scale', 'dw.dm.align', '-', 'dw.dm.offset', 'dw.dm.array', '-',
      'dw.dm.stretch', 'dw.dm.lengthen', '-', 'dw.dm.match', 'dw.dm.linework', '-', 'dw.dm.pin', 'dw.dm.unpin', 'dw.dm.similar'] },
    { label: 'TRIM', buttons: ['dw.dm.trim', 'dw.dm.extend', 'dw.dm.fillet', 'dw.dm.breakAt'], menu: [
      'dw.dm.trim', 'dw.dm.extend', 'dw.dm.trimSingle', 'dw.dm.trimMulti', 'dw.dm.corner', '-', 'dw.dm.break', 'dw.dm.breakAt', 'dw.dm.splitGap', '-',
      'dw.dm.fillet', 'dw.dm.chamfer', 'dw.dm.blend', '-', 'dw.dm.join', 'dw.dm.explode', 'dw.dm.reverse', 'dw.dm.overkill', 'dw.dm.pedit'] },
    { label: 'MEASURE', buttons: ['dw.dm.measure'], menu: ['dw.dm.measure', 'dw.dm.measureAngle', 'dw.dm.measureArea', 'dw.dm.measureObject', '-', ...MODES.map((m) => `dw.mode.${m.id}`), 'dw.draftSettings'] },
  ],
};
