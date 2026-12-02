---
program: jdcad
area: DESIGN
kind: reference
keywords: [almost.drawings, drawings.create, drawings.dimensions, drawings.sheet, drawings.layout, drawings.exportFile]
related: [cad-scripting-api, cad-guide-writing-scripts]
order: 131
---

# almost.drawings

Shop drawings: make them, dimension them, write them as PDF or DXF.

## almost.drawings.create

A shop drawing of the design or of some bodies: { name, bodies, dimensions, parts_list ... }.

```
function create(options?: object): Promise<any>;
```

## almost.drawings.dimensions

Dimensions on a drawing: { action: "auto" ..., drawing, sheet }.

```
function dimensions(options?: object): Promise<any>;
```

## almost.drawings.sheet

Work a drawing's sheets (the drawing_sheet call).

```
function sheet(options: object): Promise<any>;
```

## almost.drawings.layout

Lay out a part drawing's sheet (the drawing_layout call): { action: "list" | "add_view" | "edit_view" | "delete_view" | "balloon" | "title_block" | "note", ... }.

```
function layout(options: object): Promise<any>;
```

## almost.drawings.exportFile

Write a drawing as a PDF or DXF: { format, path, drawing, sheet, overwrite }. The person picks the folder (path gives the file's name).

```
function exportFile(options: object): Promise<any>;
```

See also: [Scripting API reference](help:cad-scripting-api).
