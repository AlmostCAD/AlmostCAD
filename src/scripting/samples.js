// Scripts and add-ins (0.113.0 c115a): the two sample add-ins AlmostCAD puts in the scripts folder the first time it
// starts (off: Run, or Run on Startup, turns them on). Each is the files of its folder: manifest.json and its .js.
//   Bolt Circle   holes on a bolt circle (a sketch of circles, or Hole features through) from the bolt circle's diameter,
//                 the hole's, how many and the start angle, on a flat face or a plane
//   Plate Marker  a part number as sketch Text in the middle of a face (needs sketch Text, in since 0.113.0)

const BOLT_CIRCLE_ICON = '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="10" fill="none" stroke="#7a8794" stroke-width="1.2" stroke-dasharray="3 2.4"/>'
  + '<circle cx="16" cy="6" r="2.6" fill="#f08a24" stroke="#4a5560" stroke-width="1"/><circle cx="24.7" cy="21" r="2.6" fill="#f08a24" stroke="#4a5560" stroke-width="1"/>'
  + '<circle cx="7.3" cy="21" r="2.6" fill="#f08a24" stroke="#4a5560" stroke-width="1"/><circle cx="16" cy="16" r="1.2" fill="#2f8fd8"/></svg>';
const PLATE_MARKER_ICON = '<svg viewBox="0 0 32 32"><rect x="3" y="7" width="26" height="18" rx="2" fill="#d9dde2" stroke="#4a5560" stroke-width="1.2"/>'
  + '<path d="M8 20V12L11 17L14 12V20M18 12H24M21 12V20" fill="none" stroke="#2f8fd8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const BOLT_CIRCLE_JS = `/// <reference path="almost.d.ts" />
// Bolt Circle: a sample AlmostCAD add-in. Its command (UTILITIES > ADD-INS > Bolt Circle) asks for a flat face or a
// plane, the center (a round edge or a point; left empty: the middle of the face, or the plane's origin), the bolt
// circle's diameter, the hole's, how many holes and where the first one starts, then makes a sketch of the circles
// (or Hole features through the part). Lengths and angles take expressions and parameters ("BC / 2", "30 deg").

const ICON = ${JSON.stringify(BOLT_CIRCLE_ICON)};

async function run() {
  await almost.ui.addCommand({
    id: 'boltCircle',
    label: 'Bolt Circle',
    tooltip: 'Holes evenly spaced on a bolt circle: a sketch of circles, or holes through the part.',
    icon: ICON,
    run: boltCircle,
  });
}

async function boltCircle() {
  const v = await almost.ui.dialog({
    title: 'Bolt Circle',
    fields: [
      { id: 'plane', label: 'Face or Plane', type: 'selection', select: ['face', 'plane'], prompt: 'Select a flat face or a plane' },
      { id: 'center', label: 'Center', type: 'selection', select: ['edge', 'vertex', 'sketchPoint'], optional: true, prompt: 'Select a round edge or a point (empty: the middle)' },
      { id: 'boltDia', label: 'Bolt Circle Diameter', type: 'length', value: '4 in' },
      { id: 'holeDia', label: 'Hole Diameter', type: 'length', value: '1/2 in' },
      { id: 'count', label: 'Number of Holes', type: 'count', value: 6 },
      { id: 'start', label: 'Start Angle', type: 'angle', value: '0 deg' },
      { id: 'make', label: 'Make', type: 'choice', options: [{ value: 'sketch', label: 'Sketch circles' }, { value: 'holes', label: 'Holes through' }], value: 'sketch' },
    ],
    validate: (v) => {
      if (!(v.count >= 2)) return 'Give at least 2 holes';
      if (v.count > 360) return 'Give 360 holes or fewer';
      if (!(v.boltDia > 0)) return 'Give a bolt circle diameter greater than zero';
      if (!(v.holeDia > 0)) return 'Give a hole diameter greater than zero';
      if (v.boltDia * Math.sin(Math.PI / v.count) <= v.holeDia) return 'The holes would run into each other: fewer holes, a smaller hole or a bigger bolt circle';
      if (v.make === 'holes' && v.plane.length && v.plane[0].kind !== 'face') return 'Holes through need a face of a part: pick a face, or make sketch circles';
      return null;
    },
  });
  if (!v) return;                                   // Cancel
  const P = v.plane[0];
  const onFace = typeof P === 'object' && P.face !== undefined;
  const planeRef = onFace ? { body: P.body, face: P.face } : P;
  // the center in the model: a round edge's center, a point, else the face's middle (a plane: its origin)
  const c = v.center[0];
  const at = (c && (c.center || c.point || c.at)) || (onFace ? P.center : null);
  // an empty sketch first: its answer says where the sketch plane is (origin, u and v axes)
  const sk = await almost.sketch.create({ plane: planeRef, geometry: [] });
  const f = sk.plane;
  const d = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const rel = at ? [at[0] - f.origin[0], at[1] - f.origin[1], at[2] - f.origin[2]] : [0, 0, 0];
  const cu = d(rel, f.u_axis), cv = d(rel, f.v_axis);
  const R = v.boltDia / 2;
  /** @type {object[]} */
  const geometry = [{ type: 'circle', id: 'boltCircle', center: [cu, cv], diameter: v.$expr.boltDia, construction: true }];
  for (let i = 0; i < v.count; i++) {
    const a = (v.start + (360 * i) / v.count) * Math.PI / 180;
    const p = [cu + R * Math.cos(a), cv + R * Math.sin(a)];
    geometry.push(v.make === 'holes' ? { type: 'point', id: 'h' + (i + 1), at: p } : { type: 'circle', id: 'h' + (i + 1), center: p, diameter: v.$expr.holeDia });
  }
  await almost.sketch.edit(sk.sketch, { geometry });
  if (v.make === 'holes') {
    await almost.features.add('hole', { points: { sketch: sk.sketch, points: 'all' }, kind: 'simple', dia: v.$expr.holeDia, extent: 'all' });
  }
  almost.ui.toast(v.count + ' holes on a ' + v.$expr.boltDia + ' bolt circle', 'ok');
}
`;

const PLATE_MARKER_JS = `/// <reference path="almost.d.ts" />
// Plate Marker: a sample AlmostCAD add-in. Its command (UTILITIES > ADD-INS > Plate Marker) puts a part number as
// sketch Text in the middle of a flat face - for the etch layer of a plate's flat pattern or a marked part. Left
// empty, the part number is the body's name. It needs sketch Text (manifest.json "needs": ["sketch-text"]).

const ICON = ${JSON.stringify(PLATE_MARKER_ICON)};

async function run() {
  await almost.ui.addCommand({
    id: 'plateMarker',
    label: 'Plate Marker',
    tooltip: 'A part number as sketch text in the middle of a face (empty: the body\\'s name).',
    icon: ICON,
    run: plateMarker,
  });
}

async function plateMarker() {
  const v = await almost.ui.dialog({
    title: 'Plate Marker',
    fields: [
      { id: 'face', label: 'Face', type: 'selection', select: ['face'], prompt: 'Select the flat face to mark' },
      { id: 'text', label: 'Part Number', type: 'text', value: '', tooltip: 'Left empty: the body\\'s name' },
      { id: 'height', label: 'Text Height', type: 'length', value: '1/2 in' },
      { id: 'angle', label: 'Angle', type: 'angle', value: '0 deg' },
    ],
    validate: (v) => (v.height > 0 ? null : 'Give a text height greater than zero'),
  });
  if (!v) return;
  const F = v.face[0];
  if (F.type && F.type !== 'PLANE') throw new Error('Pick a flat face: that one is ' + F.type.toLowerCase());
  const text = v.text.trim() || F.body;
  await almost.sketch.create({
    plane: { body: F.body, face: F.face },
    geometry: [{ type: 'text', id: 'mark', text, at: { world: F.center }, height: v.$expr.height, angle: v.angle, align: 'center', valign: 'middle' }],
  });
  almost.ui.toast('Marked ' + F.body + ' with ' + text, 'ok');
}
`;

const manifest = (o) => `${JSON.stringify(o, null, 2)}\n`;

export const SAMPLES = Object.freeze([
  {
    name: 'Bolt Circle',
    files: {
      'manifest.json': manifest({ name: 'Bolt Circle', type: 'addin', version: '1.0.0', description: 'Holes evenly spaced on a bolt circle, from its diameter, the hole size, how many and the start angle.', author: 'AlmostCAD sample', main: 'Bolt Circle.js', commands: [{ id: 'boltCircle', label: 'Bolt Circle' }] }),
      'Bolt Circle.js': BOLT_CIRCLE_JS,
    },
  },
  {
    name: 'Plate Marker',
    files: {
      'manifest.json': manifest({ name: 'Plate Marker', type: 'addin', version: '1.0.0', description: 'A part number as sketch text in the middle of a face.', author: 'AlmostCAD sample', main: 'Plate Marker.js', commands: [{ id: 'plateMarker', label: 'Plate Marker' }], needs: ['sketch-text'] }),
      'Plate Marker.js': PLATE_MARKER_JS,
    },
  },
]);
