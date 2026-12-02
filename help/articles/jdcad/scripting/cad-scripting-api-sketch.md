---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.sketch, sketch.create, sketch.edit, sketch.get]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 122
---

# almost.sketch

Sketches: make one on a plane or a flat face, add to it, read it.

## almost.sketch.create

A new sketch on a plane or a flat face with its geometry, constraints and dimensions (the create_sketch call): { plane, name, geometry, constraints, dimensions }. Its answer gives the sketch's name and plane (origin, u_axis, v_axis).

```
function create(spec: object): Promise<any>;
```

## almost.sketch.edit

Add to or change a sketch: { geometry, constraints, dimensions, delete, set_dimensions }.

```
function edit(sketch: string, spec: object): Promise<any>;
```

## almost.sketch.get

A sketch's geometry, dimensions and profiles.

```
function get(sketch: string): Promise<any>;
```

See also: [Scripting API reference](help:cad-scripting-api).
