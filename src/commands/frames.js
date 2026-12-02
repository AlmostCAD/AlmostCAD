// STEEL tab commands: Insert Frame (with a section picker + placement grid), end treatments (Miter, Trim to
// Frame, Trim/Extend to Face, Notch, Lengthen/Shorten), Base Plate / End Cap, Gusset.
import { FeatureCommand, quickRefs, inputError } from './feature.js';
import { h, toast } from '../ui/dom.js';
import { frameLibrary, sectionPayload, DEFAULT_SIZES, BAR_FAMILIES } from '../frames/library.js';
import { segStart, segEnd, arcSweep } from '../frames/sections.js';
import { FreeHandle, MEMBER_DIR_OPTIONS, writeFreeParams } from './freeplace.js';

const CORNER_OPTIONS = [
  { value: 'miter', label: 'Miter' },
  { value: 'butt-long', label: 'Butt – long runs through' },
  { value: 'butt-short', label: 'Butt – short runs through' },
  { value: 'none', label: 'None (square ends)' },
];

/** Frame bodies of the current model. */
const isMember = (app, bodyId) => (app.bodyList || []).some((b) => b.id === bodyId && b.kind === 'frame' && b.member);
const isFrameBody = (app, bodyId) => (app.bodyList || []).some((b) => b.id === bodyId && b.kind === 'frame');

// ------------------------------------------------------------------ section picker
/** SVG path data of a section loop (lines + arcs), y flipped for screen. */
function loopPath(loop, sx, ox, oy) {
  let d = '';
  loop.forEach((s, i) => {
    const p0 = segStart(s), p1 = segEnd(s);
    if (i === 0) d += `M${(ox + p0[0] * sx).toFixed(2)} ${(oy - p0[1] * sx).toFixed(2)}`;
    if (s.type === 'line') d += ` L${(ox + p1[0] * sx).toFixed(2)} ${(oy - p1[1] * sx).toFixed(2)}`;
    else {
      const sw = arcSweep(s);
      const large = Math.abs(sw) > Math.PI ? 1 : 0;
      const sweep = sw > 0 ? 0 : 1; // y flipped
      if (Math.abs(Math.abs(sw) - Math.PI * 2) < 1e-6) {
        const mx = s.c[0] - (p0[0] - s.c[0]), my = s.c[1] - (p0[1] - s.c[1]);
        d += ` A${(s.r * sx).toFixed(2)} ${(s.r * sx).toFixed(2)} 0 0 ${sweep} ${(ox + mx * sx).toFixed(2)} ${(oy - my * sx).toFixed(2)}`;
      }
      d += ` A${(s.r * sx).toFixed(2)} ${(s.r * sx).toFixed(2)} 0 ${large} ${sweep} ${(ox + p1[0] * sx).toFixed(2)} ${(oy - p1[1] * sx).toFixed(2)}`;
    }
  });
  return `${d} Z`;
}

/**
 * Section picker: family + filterable size list + bar-stock custom dims + an SVG preview with the 9-point
 * placement grid (plus centroid / heel). state: {family, name, dims, anchor, rotation(deg), mirror}.
 */
export function sectionPicker(app, state, onChange) {
  const lib = frameLibrary();
  const famSel = h('select', { class: 'inp' }, lib.families().map((f) => h('option', { value: f.key }, f.label)));
  const filter = h('input', { class: 'inp', placeholder: 'Filter sizes (e.g. 3x3)', spellcheck: 'false' });
  const sizeSel = h('select', { class: 'inp sp-sizes', size: 7 });
  const info = h('div', { class: 'sp-info' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 168 168');
  svg.classList.add('sp-svg');
  const svgTip = 'Click a point to set where the section sits on the path line. Up is the sketch normal. On a closed path the right side faces inside the loop: a left point keeps the section inside, a right point puts it outside.';
  const fillSizes = () => {
    const q = filter.value.trim().toUpperCase().replace(/\s+/g, '');
    const names = lib.sizes(state.family).filter((n) => !q || n.toUpperCase().replace(/\s+/g, '').includes(q));
    sizeSel.innerHTML = '';
    for (const n of names) sizeSel.append(h('option', { value: n }, n.replace(/X/g, 'x')));
    if (names.includes(state.name)) sizeSel.value = state.name;
    requestAnimationFrame(centerSel);
  };
  // keep the chosen size in the middle of the list rather than at its bottom edge
  const centerSel = () => {
    const i = sizeSel.selectedIndex;
    if (i < 0 || !sizeSel.options.length) return;
    const oh = sizeSel.scrollHeight / sizeSel.options.length;
    sizeSel.scrollTop = Math.max(0, i * oh - sizeSel.clientHeight / 2 + oh / 2);
  };
  const draw = () => {
    const sec = sectionPayload({ name: state.name });
    svg.innerHTML = '';
    if (!sec) { info.textContent = ''; return; }
    const span = Math.max(sec.bbox.max[0] - sec.bbox.min[0], sec.bbox.max[1] - sec.bbox.min[1]);
    const sx = 102 / Math.max(span, 1e-6);
    const g = document.createElementNS(svg.namespaceURI, 'g');
    const rot = -(state.rotation || 0);
    g.setAttribute('transform', `rotate(${rot} 84 84)${state.mirror ? ' translate(168 0) scale(-1 1)' : ''}`);
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', [sec.outer, ...sec.holes].map((lp) => loopPath(lp, sx, 84, 84)).join(' '));
    path.setAttribute('fill-rule', 'evenodd');
    path.classList.add('sp-shape');
    g.append(path);
    const anchors = { ...sec.anchors };
    for (const [k, p] of Object.entries(anchors)) {
      if (k === 'center' && anchors.centroid && Math.hypot(anchors.centroid[0], anchors.centroid[1]) < 1e-6 && k !== state.anchor) { /* draw center */ }
      const c = document.createElementNS(svg.namespaceURI, 'circle');
      c.setAttribute('cx', (84 + p[0] * sx).toFixed(2));
      c.setAttribute('cy', (84 - p[1] * sx).toFixed(2));
      c.setAttribute('r', k === state.anchor ? 6 : 4.2);
      c.classList.add('sp-anchor');
      if (k === 'centroid') c.classList.add('centroid');
      if (k === state.anchor) c.classList.add('on');
      const tt = document.createElementNS(svg.namespaceURI, 'title');
      tt.textContent = k;
      c.append(tt);
      c.addEventListener('click', () => { state.anchor = k; draw(); onChange(); });
      g.append(c);
    }
    // "up" marker: the section's +Y is the sketch normal of the path
    const up = document.createElementNS(svg.namespaceURI, 'g');
    up.classList.add('sp-up');
    up.innerHTML = '<path d="M9 24 V6 M5 10.5 L9 5.5 L13 10.5"/><text x="15" y="13">up</text>';
    const tt = document.createElementNS(svg.namespaceURI, 'title');
    tt.textContent = svgTip;
    svg.append(tt, g, up);
    info.textContent = `${sec.label} · ${sec.wpf.toFixed(2)} lb/ft · ${app.fmtLen(sec.depth)} × ${app.fmtLen(sec.width)} · ${state.anchor}`;
    info.title = sec.desc || ''; // strut and T-slot: what the part number is (gauge, punched back)
  };
  famSel.value = state.family;
  famSel.onchange = () => {
    state.family = famSel.value;
    const sizes = lib.sizes(state.family);
    state.name = DEFAULT_SIZES[state.family] && sizes.includes(DEFAULT_SIZES[state.family]) ? DEFAULT_SIZES[state.family] : sizes[Math.min(sizes.length - 1, Math.floor(sizes.length / 3))];
    filter.value = '';
    fillSizes(); draw(); onChange();
  };
  filter.oninput = () => { fillSizes(); };
  sizeSel.onchange = () => { state.name = sizeSel.value; draw(); onChange(); };
  fillSizes(); draw();
  const el = h('div', { class: 'section-picker' },
    h('div', { class: 'sp-row' }, famSel),
    h('div', { class: 'sp-row' }, filter),
    h('div', { class: 'sp-grid' }, sizeSel, svg),
    info);
  /** Choose a size by name (automation): the family follows the size. Returns false for an unknown size. */
  const setSize = (name) => {
    const rec = lib.get(String(name ?? ''));
    if (!rec) return false;
    state.family = rec.family;
    state.name = rec.name;
    famSel.value = state.family;
    filter.value = '';
    fillSizes(); draw(); onChange();
    return true;
  };
  /** Choose the placement point (automation). Returns false when the section has no such point. */
  const setAnchor = (key) => {
    const sec = sectionPayload({ name: state.name });
    const k = Object.keys(sec?.anchors || {}).find((a) => a.toLowerCase() === String(key ?? '').toLowerCase());
    if (!k) return false;
    state.anchor = k;
    draw(); onChange();
    return true;
  };
  return { el, redraw: draw, state, setSize, setAnchor };
}

/** (0.86.0) Up to 10 library sizes like a name that is not one: its family's letters, then its first number. */
function sizesLike(lib, v) {
  const s = String(v ?? '').toUpperCase().replace(/\s+/g, '');
  const fam = (s.match(/^[A-Z]+/) || [''])[0];
  if (!fam) return [];
  const flat = (n) => String(n).toUpperCase().replace(/\s+/g, '');
  const pool = lib.families().filter((f) => !f.custom).flatMap((f) => lib.sizes(f.key)).filter((n) => {
    const m = flat(n).match(/^[A-Z]+/);
    return m && m[0] === fam;
  });
  const lead = (s.match(/^[A-Z]+(\d+(?:\.\d+)?)/) || [])[1];
  const near = lead ? pool.filter((n) => (flat(n).match(/^[A-Z]+(\d+(?:\.\d+)?)/) || [])[1] === lead) : [];
  return (near.length ? near : pool).slice(0, 10);
}

// ------------------------------------------------------------------ insert frame
export class FrameCmd extends FeatureCommand {
  async build(d, f) {
    const app = this.app;
    // (0.107.0) the path is optional: with nothing picked the member is free, from Start X / Y / Z in a direction, Length long
    this.path = d.selection('path', 'Path', { filter: new Set(['sketchLine', 'edge']), multi: true, prompt: 'Select sketch lines or edges, or none', min: 0, describe: (it) => `${it.length} member${it.length > 1 ? 's' : ''}` });
    this.byAutomation = !!app.automationOpening;
    const free0 = f?.path?.[0]?.kind === 'free' ? f.path[0] : null;
    this.freeGroup = d.group('FREE MEMBER');
    this.fx = d.value('startX', 'Start X', { kind: 'length', expr: this.exprOf(free0, 'xParam', '0 in') });
    this.fy = d.value('startY', 'Start Y', { kind: 'length', expr: this.exprOf(free0, 'yParam', '0 in') });
    this.fz = d.value('startZ', 'Start Z', { kind: 'length', expr: this.exprOf(free0, 'zParam', '0 in') });
    this.fdir = d.dropdown('direction', 'Direction', MEMBER_DIR_OPTIONS, free0?.dir || '+X');
    this.flen = d.value('length', 'Length', { kind: 'length', expr: free0 ? this.exprOf(free0, 'lenParam', '48 in') : (this.byAutomation ? '48 in' : (app.prefs.frameFreeLen || '48 in')) });
    // for a tool call: these make a free member when path is left out; with path given they are ignored
    this.fx.hint = 'Free member (path left out): X of its start point (inches or an expression; default 0)';
    this.fy.hint = 'Free member (path left out): Y of its start point (default 0)';
    this.fz.hint = 'Free member (path left out): Z of its start point (default 0; Z is up)';
    this.fdir.hint = 'Free member (path left out): the way it runs from its start: +X (default), -X, +Y, -Y, +Z or -Z';
    this.flen.hint = 'Free member (path left out): its length (default 48 in, or the last one used)';
    d.endGroup();
    this.free = new FreeHandle(this, [this.fx, this.fy, this.fz], () => this.isFree());
    const lib = frameLibrary();
    const rec0 = f?.section?.name ? lib.get(f.section.name) : null;
    // a tool call starts from the defaults and leaves the remembered section alone
    const mem = this.byAutomation ? {} : app.prefs;
    const fam = rec0?.family || mem.frameFamily || 'HSSR';
    this.sp = { family: fam, name: rec0?.name || mem.frameSize || DEFAULT_SIZES[fam], anchor: f ? (f.anchor || 'center') : (mem.frameAnchor || 'center'), rotation: 0, mirror: !!f?.mirror };
    this.picker = sectionPicker(app, this.sp, () => this.dlg._changed('section'));
    d.custom(this.picker.el);
    this.dlg.inputs.set('section', { id: 'section', type: 'custom', valid: () => !!sectionPayload({ name: this.sp.name }), row: this.picker.el });
    this.rot = d.value('rot', 'Rotation', { kind: 'angle', expr: this.exprOf(f, 'rotParam', '0 deg') });
    this.offX = d.value('offX', 'Offset X', { kind: 'length', expr: this.exprOf(f, 'offXParam', '0 in') });
    this.offY = d.value('offY', 'Offset Y', { kind: 'length', expr: this.exprOf(f, 'offYParam', '0 in') });
    this.mirror = d.check('mirror', 'Mirror Section', !!f?.mirror);
    this.ext0 = d.value('ext0', 'Extend Start', { kind: 'length', expr: this.exprOf(f, 'ext0Param', '0 in') });
    this.ext1 = d.value('ext1', 'Extend End', { kind: 'length', expr: this.exprOf(f, 'ext1Param', '0 in') });
    this.corners = d.dropdown('corners', 'Corners', CORNER_OPTIONS, f ? (f.corners || 'none') : (mem.frameCorners || 'miter'));
    this.cgap = d.value('cgap', 'Corner Gap', { kind: 'length', expr: this.exprOf(f, 'cornerGapParam', '0 in') });
    if (f) this.path.set((f.path || []).filter((p) => p.kind !== 'free').map((p) => (p.kind === 'edge' ? { ...p, bodyId: p.body } : { kind: 'sketchCurve', sketch: p.sketch, id: p.id, t: 'line', key: `${p.sketch}:${p.id}` })));
    const syncCorners = () => d.show('cgap', this.corners.value !== 'none');
    syncCorners();
    this.freeGroup.show(this.isFree());
    d.onChange((id) => {
      if (id === 'rot' || id === 'mirror') { this.sp.rotation = this.rot.ok ? this.rot.value : 0; this.sp.mirror = this.mirror.value; this.picker.redraw(); }
      if (id === 'corners') syncCorners();
      if (id === 'path') this.freeGroup.show(this.isFree());
    });
    this.sp.rotation = this.rot.ok ? this.rot.value : 0;
    this.picker.redraw();
  }
  /** Nothing picked: a free member (FREE MEMBER). */
  isFree() { return !this.path.items.length; }
  updateManips() { this.free?.sync(); }
  freeEntry() { return { kind: 'free', xParam: this.fx.value, yParam: this.fy.value, zParam: this.fz.value, dir: this.fdir.value, lenParam: this.flen.value }; }
  pathDoc(items) {
    return items.map((i) => (i.kind === 'edge' ? (i.sig ? { kind: 'edge', body: i.body || i.bodyId, sig: i.sig } : { kind: 'edge', body: i.bodyId, index: i.i }) : { kind: 'sketchLine', sketch: i.sketch, id: i.id }));
  }
  /** The section picker as plain inputs for automation (the MCP bridge): size by name and placement point (apply(v) sets one). */
  automationInputs() {
    const sec = sectionPayload({ name: this.sp.name });
    return [
      {
        id: 'section', label: 'Section', type: 'text', value: this.sp.name, first: true,
        hint: 'Steel size by name, e.g. HSS3X3X1/4, HSS2X2X3/16, L2X2X1/4, W8X31, C6X8.2, Pipe2STD, FB1/4X2, PL1/2X6 (family follows the size)',
        apply: (v) => {
          if (this.picker.setSize(v)) return;
          // (0.86.0) the sizes like the one asked for (an AI guessed at the name and was told only examples)
          const like = sizesLike(frameLibrary(), v);
          throw inputError(`Section: unknown steel size "${v}". ${like.length ? `Sizes like it: ${like.join(', ')}` : 'e.g. HSS3X3X1/4, L2X2X1/4, W8X31, C6X8.2, Pipe2STD'} (flat bar, square bar, round bar and plate take any size: FB1/4X2, SB1, RB3/4, PL1/2X6)`);
        },
      },
      {
        id: 'anchor', label: 'Placement Point', type: 'dropdown', value: this.sp.anchor,
        options: Object.keys(sec?.anchors || {}).map((k) => ({ value: k, label: k })),
        hint: 'Where the section sits on the path line (center, the 8 edge points, centroid...)',
        apply: (v) => { if (!this.picker.setAnchor(v)) throw inputError(`Placement Point: "${v}" is not one of ${Object.keys(sectionPayload({ name: this.sp.name })?.anchors || {}).join(', ')}`); },
      },
    ];
  }
  docForm() {
    const free = this.isFree();
    return {
      id: this.editing?.id || '__preview', type: 'frame', path: free ? [this.freeEntry()] : this.pathDoc(this.path.items), _pos: free ? this.free.pos() : null,
      section: { name: this.sp.name }, anchor: this.sp.anchor, mirror: this.mirror.value,
      rotParam: this.rot.value, offXParam: this.offX.value, offYParam: this.offY.value, ext0Param: this.ext0.value, ext1Param: this.ext1.value,
      corners: this.corners.value, cornerGapParam: this.cgap.value,
    };
  }
  async fill(f, doc) {
    const edges = await this.refs(this.path.items.filter((i) => i.kind === 'edge'));
    let k = 0;
    if (this.isFree()) {
      f.path = [{
        ...writeFreeParams(this, f, doc, f.path?.[0], [['xParam', this.fx, 'length', 'Frame start X'], ['yParam', this.fy, 'length', 'Frame start Y'], ['zParam', this.fz, 'length', 'Frame start Z'], ['lenParam', this.flen, 'length', 'Frame length']]),
        dir: this.fdir.value,
      }];
      if (!this.byAutomation) this.app.prefs.frameFreeLen = this.flen.expr;
    } else f.path = this.path.items.map((i) => (i.kind === 'edge' ? { ...edges[k++], kind: 'edge' } : { kind: 'sketchLine', sketch: i.sketch, id: i.id }));
    f.section = { name: this.sp.name };
    f.anchor = this.sp.anchor; f.mirror = this.mirror.value;
    this.param(f, doc, 'rotParam', this.rot, 'angle', 'Frame rotation');
    this.param(f, doc, 'offXParam', this.offX, 'length', 'Frame offset X');
    this.param(f, doc, 'offYParam', this.offY, 'length', 'Frame offset Y');
    this.param(f, doc, 'ext0Param', this.ext0, 'length', 'Frame extend start');
    this.param(f, doc, 'ext1Param', this.ext1, 'length', 'Frame extend end');
    f.corners = this.corners.value;
    if (f.corners !== 'none') this.param(f, doc, 'cornerGapParam', this.cgap, 'length', 'Frame corner gap');
    // remember the last section and corner treatment the way the program remembers command settings
    if (!this.byAutomation) {
      Object.assign(this.app.prefs, { frameFamily: this.sp.family, frameSize: this.sp.name, frameCorners: f.corners, frameAnchor: this.sp.anchor });
      this.app.savePrefs();
    }
  }
  afterAdd(f, doc) {
    if (this.app.prefs.autoHideSketch === false) return;
    for (const p of f.path || []) if (p.sketch) doc.data.sketchVis[p.sketch] = false;
  }
}

// ------------------------------------------------------------------ member selection helpers
function memberSel(d, id, label, { multi = true, prompt = 'Select frame members' } = {}) {
  return d.selection(id, label, { filter: new Set(['body']), multi, prompt, describe: (it) => `${it.length} member${it.length > 1 ? 's' : ''}` });
}
const bodyIds = (sel) => sel.items.map((i) => i.bodyId);
const asItems = (ids) => (ids || []).map((b) => ({ kind: 'body', bodyId: typeof b === 'string' ? b : b.body, p: typeof b === 'string' ? undefined : b.p }));

class MemberCommand extends FeatureCommand {
  acceptPick(sel, it) {
    if (it.kind !== 'body') return false;
    const ok = sel.plates ? isFrameBody(this.app, it.bodyId) : isMember(this.app, it.bodyId);
    if (!ok) toast(sel.plates ? 'Pick a frame member or plate' : 'Pick a frame member (made by Insert Frame)', 'info', 1800);
    return ok;
  }
}

// ------------------------------------------------------------------ miter
export class MiterCmd extends MemberCommand {
  async build(d, f) {
    this.sel = memberSel(d, 'members', 'Members', { prompt: 'Select the two members of a corner' });
    this.gap = d.value('gap', 'Gap', { kind: 'length', expr: this.exprOf(f, 'gapParam', '0 in') });
    if (f) this.sel.set(asItems(f.members));
  }
  docForm() { if (this.sel.items.length !== 2) return null; return { id: this.editing?.id || '__preview', type: 'frameMiter', members: bodyIds(this.sel), gapParam: this.gap.value }; }
  async fill(f, doc) { f.members = bodyIds(this.sel); this.param(f, doc, 'gapParam', this.gap, 'length', 'Miter gap'); }
}

// ------------------------------------------------------------------ trim to frame
export class TrimToCmd extends MemberCommand {
  async build(d, f) {
    this.sel = memberSel(d, 'members', 'Members to Trim', { prompt: 'Select members to trim / extend' });
    this.target = memberSel(d, 'target', 'Trim to Member', { multi: false, prompt: 'Select the member they butt against' });
    this.gap = d.value('gap', 'Gap', { kind: 'length', expr: this.exprOf(f, 'gapParam', '0 in') });
    if (f) { this.sel.set(asItems(f.members)); if (f.target) this.target.set(asItems([f.target])); }
  }
  docForm() { if (!this.sel.items.length || !this.target.items.length) return null; return { id: this.editing?.id || '__preview', type: 'frameTrimTo', members: bodyIds(this.sel), target: this.target.items[0].bodyId, gapParam: this.gap.value }; }
  async fill(f, doc) { f.members = bodyIds(this.sel); f.target = this.target.items[0].bodyId; this.param(f, doc, 'gapParam', this.gap, 'length', 'Trim gap'); }
}

// ------------------------------------------------------------------ trim / extend to face
export class TrimFaceCmd extends MemberCommand {
  async build(d, f) {
    this.sel = memberSel(d, 'members', 'Members', { prompt: 'Select members to trim / extend' });
    this.face = d.selection('face', 'Face / Plane', { filter: new Set(['face', 'plane']), prompt: 'Select a planar face or plane' });
    this.off = d.value('off', 'Offset', { kind: 'length', expr: this.exprOf(f, 'offsetParam', '0 in') });
    if (f) {
      this.sel.set(asItems(f.members));
      if (f.face) this.face.set([{ ...f.face, kind: 'face', bodyId: f.face.body }]);
      else if (f.plane) this.face.set([{ kind: 'plane', ref: f.plane, key: `plane:${f.plane.kind}:${f.plane.name || f.plane.id || ''}${f.plane.comp ? `@${f.plane.comp}` : ''}` }]);
    }
  }
  acceptPick(sel, it) { if (sel.id === 'face') return it.kind === 'face' || it.kind === 'plane'; return super.acceptPick(sel, it); }
  planeOf(it) { if (it.kind === 'plane') return it.ref.kind === 'origin' ? { kind: 'origin', name: it.ref.name, ...(it.ref.comp ? { comp: it.ref.comp } : {}) } : { kind: 'cplane', id: it.ref.id }; return null; }
  docForm() {
    if (!this.sel.items.length || !this.face.items.length) return null;
    const it = this.face.items[0];
    return { id: this.editing?.id || '__preview', type: 'frameTrimFace', members: bodyIds(this.sel), face: it.kind === 'face' ? quickRefs([it])[0] : null, plane: this.planeOf(it), offsetParam: this.off.value };
  }
  async fill(f, doc) {
    f.members = bodyIds(this.sel);
    const it = this.face.items[0];
    f.face = it.kind === 'face' ? (await this.refs([it]))[0] : null;
    f.plane = this.planeOf(it);
    this.param(f, doc, 'offsetParam', this.off, 'length', 'Trim offset');
  }
}

// ------------------------------------------------------------------ notch
export class NotchCmd extends MemberCommand {
  async build(d, f) {
    this.sel = memberSel(d, 'members', 'Members to Notch', { prompt: 'Select members to notch (cope)' });
    this.tool = memberSel(d, 'tool', 'Notching Member', { multi: false, prompt: 'Select the member that cuts the notch' });
    this.shape = d.dropdown('shape', 'Notch Shape', [{ value: 'box', label: 'Bounding box' }, { value: 'profile', label: 'Member profile' }], f?.shape || 'box');
    this.clr = d.value('clr', 'Clearance', { kind: 'length', expr: this.exprOf(f, 'clearanceParam', '1/16 in') });
    if (f) { this.sel.set(asItems(f.members)); if (f.tool) this.tool.set(asItems([f.tool])); }
  }
  docForm() { if (!this.sel.items.length || !this.tool.items.length) return null; return { id: this.editing?.id || '__preview', type: 'frameNotch', members: bodyIds(this.sel), tool: this.tool.items[0].bodyId, shape: this.shape.value, clearanceParam: this.clr.value }; }
  async fill(f, doc) { f.members = bodyIds(this.sel); f.tool = this.tool.items[0].bodyId; f.shape = this.shape.value; this.param(f, doc, 'clearanceParam', this.clr, 'length', 'Notch clearance'); }
}

// ------------------------------------------------------------------ lengthen / shorten
export class LengthCmd extends MemberCommand {
  async build(d, f) {
    this.sel = memberSel(d, 'members', 'Members', { prompt: 'Pick members near the end to change' });
    this.end = d.dropdown('end', 'End', [{ value: 'pick', label: 'End nearest the pick' }, { value: 'start', label: 'Start' }, { value: 'end', label: 'End' }, { value: 'both', label: 'Both ends' }], f?.end || 'pick');
    this.dist = d.value('dist', 'Distance', { kind: 'length', expr: this.exprOf(f, 'distanceParam', '1 in') });
    d.info('Positive lengthens, negative shortens.');
    if (f) this.sel.set(asItems(f.members));
  }
  docForm() { if (!this.sel.items.length) return null; return { id: this.editing?.id || '__preview', type: 'frameLength', members: this.sel.items.map((i) => ({ body: i.bodyId, p: i.p })), end: this.end.value, distanceParam: this.dist.value }; }
  async fill(f, doc) { f.members = this.sel.items.map((i) => ({ body: i.bodyId, p: i.p })); f.end = this.end.value; this.param(f, doc, 'distanceParam', this.dist, 'length', 'Lengthen distance'); }
}

// ------------------------------------------------------------------ base plate / end cap
export class PlateCmd extends MemberCommand {
  async build(d, f) {
    this.sel = memberSel(d, 'member', 'Member End', { multi: false, prompt: 'Pick a member near the end that gets the plate' });
    this.t = d.value('t', 'Thickness', { kind: 'length', expr: this.exprOf(f, 'tParam', '1/2 in') });
    this.w = d.value('w', 'Width', { kind: 'length', expr: this.exprOf(f, 'wParam', '8 in') });
    this.l = d.value('l', 'Length', { kind: 'length', expr: this.exprOf(f, 'lParam', '8 in') });
    this.rot = d.value('rot', 'Rotation', { kind: 'angle', expr: this.exprOf(f, 'rotParam', '0 deg') });
    this.inset = d.value('inset', 'Inset (end cap)', { kind: 'length', expr: this.exprOf(f, 'insetParam', '0 in') });
    this.holes = d.dropdown('holes', 'Holes', [{ value: '0', label: 'None' }, { value: '1', label: '1 (center)' }, { value: '2', label: '2' }, { value: '4', label: '4 (corners)' }], String(f?.holeCount ?? 4));
    this.dia = d.value('dia', 'Hole Diameter', { kind: 'length', expr: this.exprOf(f, 'holeDiaParam', '13/16 in') });
    this.edge = d.value('edge', 'Edge Distance', { kind: 'length', expr: this.exprOf(f, 'holeEdgeParam', '1 1/4 in') });
    if (f?.member) this.sel.set([{ kind: 'body', bodyId: f.member, p: f.pick }]);
    const sync = () => { const n = +this.holes.value; d.show('dia', n > 0); d.show('edge', n > 1); };
    sync(); d.onChange(sync);
  }
  /**
   * (0.86.0) For automation: the end by name. The dialog takes the end nearest the click on the member; a tool call
   * named the member with no point, so only the start of its line could get a plate.
   */
  automationInputs() {
    return [{
      id: 'end', label: 'End', type: 'dropdown', value: 'pick', afterSelections: true,
      options: [{ value: 'start', label: 'start' }, { value: 'end', label: 'end' }],
      hint: 'Which end of the member gets the plate: "start" (the first point of its line) or "end" (the last). Without it, the end nearest the point the member is picked at ({"body": ..., "near": [x,y,z]}), the start when no point is given.',
      apply: (v) => {
        const want = String(v ?? '').trim().toLowerCase();
        if (want !== 'start' && want !== 'end') throw inputError(`End: "${v}" is not one of start, end`);
        const it = this.sel.items[0];
        if (!it) throw inputError('End: give the member too');
        const m = (this.app.bodyList || []).find((b) => b.id === it.bodyId)?.member;
        if (!m) throw inputError('End: the member has no line to take the end of');
        this.sel.set([{ ...it, p: want === 'start' ? m.a : m.b }]);
      },
    }];
  }
  docForm() {
    if (!this.sel.items.length) return null;
    const it = this.sel.items[0];
    return {
      id: this.editing?.id || '__preview', type: 'framePlate', member: it.bodyId, pick: it.p, tParam: this.t.value, wParam: this.w.value, lParam: this.l.value,
      rotParam: this.rot.value, insetParam: this.inset.value, holeCount: +this.holes.value, holeDiaParam: this.dia.value, holeEdgeParam: this.edge.value,
    };
  }
  async fill(f, doc) {
    const it = this.sel.items[0];
    f.member = it.bodyId; f.pick = it.p; f.holeCount = +this.holes.value;
    this.param(f, doc, 'tParam', this.t, 'length', 'Plate thickness');
    this.param(f, doc, 'wParam', this.w, 'length', 'Plate width');
    this.param(f, doc, 'lParam', this.l, 'length', 'Plate length');
    this.param(f, doc, 'rotParam', this.rot, 'angle', 'Plate rotation');
    this.param(f, doc, 'insetParam', this.inset, 'length', 'Plate inset');
    if (f.holeCount) { this.param(f, doc, 'holeDiaParam', this.dia, 'length', 'Hole diameter'); this.param(f, doc, 'holeEdgeParam', this.edge, 'length', 'Hole edge distance'); }
  }
}

// ------------------------------------------------------------------ gusset
export class GussetCmd extends MemberCommand {
  async build(d, f) {
    this.sel = memberSel(d, 'members', 'Members', { prompt: 'Select the two members of the corner' });
    this.d1 = d.value('d1', 'Leg 1', { kind: 'length', expr: this.exprOf(f, 'd1Param', '4 in') });
    this.d2 = d.value('d2', 'Leg 2', { kind: 'length', expr: this.exprOf(f, 'd2Param', '4 in') });
    this.t = d.value('t', 'Thickness', { kind: 'length', expr: this.exprOf(f, 'tParam', '3/8 in') });
    this.clip = d.value('clip', 'Corner Clip', { kind: 'length', expr: this.exprOf(f, 'clipParam', '1/2 in') });
    this.off = d.value('off', 'Offset', { kind: 'length', expr: this.exprOf(f, 'offsetParam', '0 in') });
    if (f) this.sel.set(asItems(f.members));
  }
  docForm() {
    if (this.sel.items.length !== 2) return null;
    return { id: this.editing?.id || '__preview', type: 'frameGusset', members: bodyIds(this.sel), d1Param: this.d1.value, d2Param: this.d2.value, tParam: this.t.value, clipParam: this.clip.value, offsetParam: this.off.value };
  }
  async fill(f, doc) {
    f.members = bodyIds(this.sel);
    this.param(f, doc, 'd1Param', this.d1, 'length', 'Gusset leg 1');
    this.param(f, doc, 'd2Param', this.d2, 'length', 'Gusset leg 2');
    this.param(f, doc, 'tParam', this.t, 'length', 'Gusset thickness');
    this.param(f, doc, 'clipParam', this.clip, 'length', 'Gusset corner clip');
    this.param(f, doc, 'offsetParam', this.off, 'length', 'Gusset offset');
  }
}

export { BAR_FAMILIES };
