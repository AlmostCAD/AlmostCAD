---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.parameters, parameters.set, parameters.remove, parameters.list]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 126
---

# almost.parameters

User parameters: make, change, delete and list them.

## almost.parameters.set

Make or change a user parameter: set("W", "24 in", "duct width"); set("Tilt", "30 deg") makes an angle; kind (a new one): "length" (default), "angle", "count", "scalar" or "text".

```
function set(name: string, expression: string | number, comment?: string, kind?: 'length' | 'angle' | 'count' | 'scalar' | 'text'): Promise<any>;
```

## almost.parameters.remove

Delete a user parameter.

```
function remove(name: string): Promise<any>;
```

## almost.parameters.list

The user parameters: [{ name, expression, value, kind, display (lengths only), error, comment }].

```
function list(): Promise<any[]>;
```

See also: [Scripting API reference](help:cad-scripting-api).
