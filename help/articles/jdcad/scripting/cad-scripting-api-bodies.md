---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.bodies, bodies.get, bodies.find, bodies.rename, bodies.setVisible, bodies.material, bodies.appearance]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 125
---

# almost.bodies

Bodies: their sizes, faces and edges, names, visibility, materials and finishes.

## almost.bodies.get

A body's size, volume, material, faces and edges (a duct fitting's openings too).

```
function get(body: string): Promise<any>;
```

## almost.bodies.find

A body's faces, edges or vertices with their indices and geometry: { body, kind: "face" | "edge" | "vertex", near, normal, direction, type, limit }.

```
function find(options: object): Promise<any>;
```

## almost.bodies.rename

Give a body a new name.

```
function rename(body: string, name: string): Promise<any>;
```

## almost.bodies.setVisible

Show or hide bodies.

```
function setVisible(bodies: string | string[], visible?: boolean): Promise<any>;
```

## almost.bodies.material

Set the physical material of bodies (steel, galvanized, aluminum ...).

```
function material(bodies: string | string[], material: string): Promise<any>;
```

## almost.bodies.appearance

Set or take off finishes (the appearance call): { action, appearance, bodies, faces ... }.

```
function appearance(options: object): Promise<any>;
```

See also: [Scripting API reference](help:cad-scripting-api).
