// (0.113.0 c114i) A STEP assembly made from part STEP files (as another CAD program writes one: a top product, a next
// assembly usage for each placed part, its placement as an item-defined transformation): made-up parts only.
//
//   stepAssembly(name, parts: [{ name, text (a one-part STEP file) }], uses: [{ part: index, at: [x,y,z], z?, x?, name? }])
//   -> STEP text (the parts' own length unit)

export function stepAssembly(name, parts, uses) {
  let next = 1;
  const out = [];
  const ent = (body) => { const id = next++; out.push(`#${id}=${body};`); return id; };
  const info = parts.map((p) => {
    const data = p.text.slice(p.text.search(/\bDATA\s*;/i)).replace(/^DATA\s*;/i, '').replace(/ENDSEC\s*;[\s\S]*$/i, '');
    const base = next - 1;
    let maxId = 0;
    // every #id shifted past the ids taken so far (one entity a statement)
    const shifted = data.replace(/#(\d+)/g, (_, n) => { maxId = Math.max(maxId, Number(n)); return `#${Number(n) + base}`; });
    out.push(shifted.trim());
    next = base + maxId + 1;
    const pd = Number(/#(\d+)\s*=\s*PRODUCT_DEFINITION\s*\(/.exec(shifted)[1]);
    const sdr = /SHAPE_DEFINITION_REPRESENTATION\s*\(\s*#\d+\s*,\s*#(\d+)\s*\)/.exec(shifted);
    const rep = Number(sdr[1]);
    const ctx = Number(new RegExp(`#${rep}\\s*=\\s*[A-Z_]*SHAPE_REPRESENTATION\\s*\\([^;]*,\\s*#(\\d+)\\s*\\)\\s*;`).exec(shifted)[1]);
    // the part's product named as asked
    return { pd, rep, ctx, name: p.name, shifted };
  });
  // rename each part's product
  let all = out.join('\n');
  for (const p of info) {
    const prodRef = new RegExp(`#${p.pd}\\s*=\\s*PRODUCT_DEFINITION\\s*\\([^,]*,[^,]*,\\s*#(\\d+)`).exec(all);
    const pdf = Number(prodRef[1]);
    const prod = Number(new RegExp(`#${pdf}\\s*=\\s*PRODUCT_DEFINITION_FORMATION[A-Z_]*\\s*\\([^,]*,[^,]*,\\s*#(\\d+)`).exec(all)[1]);
    all = all.replace(new RegExp(`(#${prod}\\s*=\\s*PRODUCT\\s*\\()'[^']*'\\s*,\\s*'[^']*'`), `$1'${p.name}','${p.name}'`);
  }
  out.length = 0;
  out.push(all);
  const ctx = info[0].ctx;
  const appCtx = ent("APPLICATION_CONTEXT('core data for automotive mechanical design processes')");
  const pctx = ent(`PRODUCT_CONTEXT('',#${appCtx},'mechanical')`);
  const prod = ent(`PRODUCT('${name}','${name}','',(#${pctx}))`);
  const pdf = ent(`PRODUCT_DEFINITION_FORMATION('','',#${prod})`);
  const pdc = ent(`PRODUCT_DEFINITION_CONTEXT('part definition',#${appCtx},'design')`);
  const pd = ent(`PRODUCT_DEFINITION('design','',#${pdf},#${pdc})`);
  const pds = ent(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);
  const pt = (p) => ent(`CARTESIAN_POINT('',(${p.map((v) => v.toFixed(6)).join(',')}))`);
  const dr = (d) => ent(`DIRECTION('',(${d.map((v) => v.toFixed(9)).join(',')}))`);
  const ax = (o, z = [0, 0, 1], x = [1, 0, 0]) => ent(`AXIS2_PLACEMENT_3D('',#${pt(o)},#${dr(z)},#${dr(x)})`);
  const origin = ax([0, 0, 0]);
  const placed = uses.map((u) => ({ u, a: ax(u.at, u.z, u.x) }));
  const asmRep = ent(`SHAPE_REPRESENTATION('',(#${origin}${placed.map((p) => `,#${p.a}`).join('')}),#${ctx})`);
  ent(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${asmRep})`);
  placed.forEach(({ u, a }, k) => {
    const p = info[u.part];
    const nauo = ent(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${k + 1}','${u.name || `${p.name}:${k + 1}`}','',#${pd},#${p.pd},$)`);
    const npds = ent(`PRODUCT_DEFINITION_SHAPE('','',#${nauo})`);
    const own = ax([0, 0, 0]);
    const idt = ent(`ITEM_DEFINED_TRANSFORMATION('','',#${own},#${a})`);
    const rr = ent(`(REPRESENTATION_RELATIONSHIP('','',#${p.rep},#${asmRep})REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(#${idt})SHAPE_REPRESENTATION_RELATIONSHIP())`);
    ent(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(#${rr},#${npds})`);
  });
  const head = parts[0].text.slice(0, parts[0].text.search(/\bDATA\s*;/i));
  return `${head}DATA;\n${out.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}
