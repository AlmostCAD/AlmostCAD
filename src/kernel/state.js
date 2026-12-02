// Modeling state after a feature: bodies (OCCT shapes), construction geometry and sketch frames.
// States are copy-on-write: a new state shallow-copies the maps of the previous one; shapes are
// never mutated in place (every OCCT operation returns a new shape).

export class State {
  constructor(prev = null) {
    this.bodies = new Map(prev ? prev.bodies : []);   // id -> {id, shape, kind, meta, nameHint}
    this.planes = new Map(prev ? prev.planes : []);   // id -> frame {o,x,y,n}
    this.axes = new Map(prev ? prev.axes : []);       // id -> {o, d}
    this.points = new Map(prev ? prev.points : []);   // id -> [x,y,z]
    this.sketches = new Map(prev ? prev.sketches : []); // sketchId -> {frame}
    // components (0.9): id -> {id, name, parent, m} (m: the component's placement, a 4x4 column-major matrix that
    // starts as its parent's and follows every move of the component); owner: feature id -> the component it
    // belongs to (sketches, construction planes / axes / points move with their component)
    this.comps = new Map(prev ? prev.comps : []);
    this.owner = new Map(prev ? prev.owner : []);
    this.jorigins = new Map(prev ? prev.jorigins : []); // 0.113.0 c114j: joint origin id -> {comp, local frame}
    // --- 0.113.0 c114i --- mesh bodies (Insert Mesh): id -> {id, name, comp, pos, idx}; not OCCT shapes (features/meshes.js)
    this.meshes = new Map(prev ? prev.meshes : []);
    this.version = prev ? prev.version + 1 : 0;
  }
  body(id) { return this.bodies.get(id) || null; }
  setBody(id, rec) { this.bodies.set(id, { ...rec, id }); }
  removeBody(id) { this.bodies.delete(id); }
  comp(id) { return (id && this.comps.get(id)) || null; }
  /** A component and every component inside it (ids). */
  subtree(ids) {
    const out = new Set(ids.filter((id) => this.comps.has(id)));
    let grew = true;
    while (grew) { grew = false; for (const c of this.comps.values()) if (!out.has(c.id) && out.has(c.parent)) { out.add(c.id); grew = true; } }
    return out;
  }
}
