---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.components, components.add, components.assign, components.run]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 127
---

# almost.components

Components: make them, put bodies in them, activate, ground, show and hide them.

## almost.components.add

A new component: { type: "empty" | "bodies", bodies, name, parent, activate }.

```
function add(inputs: object): Promise<any>;
```

## almost.components.assign

Move bodies into a component.

```
function assign(bodies: string | string[], component: string): Promise<any>;
```

## almost.components.run

activate, ground, unground, show, hide, isolate, unisolate, rename, delete, from_bodies, paste, paste_new: run(action, { component, name, bodies, parent, move }).

```
function run(action: string, options?: object): Promise<any>;
```

See also: [Scripting API reference](help:cad-scripting-api).
