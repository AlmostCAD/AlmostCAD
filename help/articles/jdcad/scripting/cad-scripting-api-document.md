---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.document, document.save, document.open, document.create, document.list]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 132
---

# almost.document

Designs: save, open, start a new one, list the ones open.

## almost.document.save

Save the design to its own file; with a path ending in .ac3d, the person picks the folder it goes in (path gives the file's name). A design that was never saved needs a path.

```
function save(path?: string): Promise<any>;
```

## almost.document.open

Open a design file in a tab of its own: the person picks the file (a script opens nothing by its own path).

```
function open(path: string): Promise<any>;
```

## almost.document.create

A new design in a tab of its own.

```
function create(name?: string): Promise<any>;
```

## almost.document.list

The designs open, a tab each.

```
function list(): Promise<any>;
```

See also: [Scripting API reference](help:cad-scripting-api).
