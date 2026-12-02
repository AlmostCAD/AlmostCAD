---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.selection, selection.get, selection.set]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 133
---

# almost.selection

What is picked in the canvas.

## almost.selection.get

What is picked now, as PickRef references (a face's center and normal, a round edge's center and radius).

```
function get(): Promise<PickRef[]>;
```

## almost.selection.set

PickRef these (an empty list picks nothing).

```
function set(refs: Ref[]): Promise<number>;
```

See also: [Scripting API reference](help:cad-scripting-api).
