---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.sheetMetal, sheetMetal.flange, sheetMetal.flatPattern]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 129
---

# almost.sheetMetal

Sheet metal flanges and flat patterns.

## almost.sheetMetal.flange

A sheet metal flange (the sm.flange command): a base flange from a sketch, or flanges on edges.

```
function flange(inputs: object, options?: object): Promise<any>;
```

## almost.sheetMetal.flatPattern

Unfold a sheet metal body: its blank size, bends and warnings.

```
function flatPattern(body: string): Promise<any>;
```

See also: [Scripting API reference](help:cad-scripting-api).
