// A made-up IFC file written line by line, for the tests of the IFC mesh reader and the clash check (0.94.0).
export const R = (x) => (typeof x === 'string' ? x : Number.isInteger(x) ? `${x}.` : String(x));

/** A STEP file written line by line: add(type, ...attributes) -> '#id'; text() the whole file. */
export class Step {
  constructor(schema = 'IFC4') { this.lines = []; this.n = 0; this.schema = schema; }
  add(type, ...args) { const id = ++this.n; this.lines.push(`#${id}=${type}(${args.join(',')});`); return `#${id}`; }
  text() { return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('t.ifc','',(''),(''),'','','');\nFILE_SCHEMA(('${this.schema}'));\nENDSEC;\nDATA;\n${this.lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`; }
  pt(...c) { return this.add('IFCCARTESIANPOINT', `(${c.map(R).join(',')})`); }
  dir(...c) { return this.add('IFCDIRECTION', `(${c.map(R).join(',')})`); }
  ax3(o = [0, 0, 0], z = null, x = null) { return this.add('IFCAXIS2PLACEMENT3D', this.pt(...o), z ? this.dir(...z) : '$', x ? this.dir(...x) : '$'); }
  ax2(o = [0, 0], x = null) { return this.add('IFCAXIS2PLACEMENT2D', this.pt(...o), x ? this.dir(...x) : '$'); }
  lp(rel = '$', o = [0, 0, 0], z = null, x = null) { return this.add('IFCLOCALPLACEMENT', rel, this.ax3(o, z, x)); }
  units(len = 'mm', angle = 'rad') {
    const L = len === 'mm' ? this.add('IFCSIUNIT', '*', '.LENGTHUNIT.', '.MILLI.', '.METRE.')
      : len === 'm' ? this.add('IFCSIUNIT', '*', '.LENGTHUNIT.', '$', '.METRE.')
        : this.add('IFCCONVERSIONBASEDUNIT', this.add('IFCDIMENSIONALEXPONENTS', 1, 0, 0, 0, 0, 0, 0), '.LENGTHUNIT.', `'${len.name}'`, this.add('IFCMEASUREWITHUNIT', `IFCLENGTHMEASURE(${R(len.m)})`, this.add('IFCSIUNIT', '*', '.LENGTHUNIT.', '$', '.METRE.')));
    const A = angle === 'rad' ? this.add('IFCSIUNIT', '*', '.PLANEANGLEUNIT.', '$', '.RADIAN.')
      : this.add('IFCCONVERSIONBASEDUNIT', this.add('IFCDIMENSIONALEXPONENTS', 0, 0, 0, 0, 0, 0, 0), '.PLANEANGLEUNIT.', "'DEGREE'", this.add('IFCMEASUREWITHUNIT', 'IFCPLANEANGLEMEASURE(0.0174532925199433)', this.add('IFCSIUNIT', '*', '.PLANEANGLEUNIT.', '$', '.RADIAN.')));
    return this.add('IFCUNITASSIGNMENT', `(${L},${A})`);
  }
  /** An element with a body of these items. */
  el(cls, name, plc, items, { rep = 'Body', objType = '$', tag = '$' } = {}) {
    const sr = this.add('IFCSHAPEREPRESENTATION', '$', `'${rep}'`, "'SweptSolid'", `(${items.join(',')})`);
    return this.add(cls, `'g${this.n}'`, '$', `'${name}'`, '$', objType === '$' ? '$' : `'${objType}'`, plc, this.add('IFCPRODUCTDEFINITIONSHAPE', '$', '$', `(${sr})`), tag === '$' ? '$' : `'${tag}'`, '$');
  }
  extrude(prof, depth, o = [0, 0, 0], z = null, x = null, d = [0, 0, 1]) { return this.add('IFCEXTRUDEDAREASOLID', prof, this.ax3(o, z, x), this.dir(...d), R(depth)); }
  rect(w, h, o = [0, 0]) { return this.add('IFCRECTANGLEPROFILEDEF', '.AREA.', '$', this.ax2(o), R(w), R(h)); }
  polyline(pts) { return this.add('IFCPOLYLINE', `(${pts.map((p) => this.pt(...p)).join(',')})`); }
}
