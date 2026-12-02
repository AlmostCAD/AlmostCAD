---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.duct, duct.add, duct.openings]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 130
---

# almost.duct

Duct fittings, connected opening to opening.

## almost.duct.add

A duct fitting ("straight", "radiusElbow", "tee", "transition" ... or "duct.straight"): conn is the opening it goes on.

```
function add(command: string, inputs: object, options?: object): Promise<any>;
```

## almost.duct.openings

A fitting's openings: which way each faces, its size and what is on it.

```
function openings(body: string): Promise<any[]>;
```

See also: [Scripting API reference](help:cad-scripting-api).
