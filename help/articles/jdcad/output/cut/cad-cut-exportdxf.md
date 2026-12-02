---
program: jdcad
area: CUT
kind: command
commands: [cut.exportDxf]
keywords: [dxf, nest drawing, export nest]
related: [cad-guide-cut-programs, cad-cut-programs]
order: 63
---
# Export Nest DXF

Export Nest DXF writes a DXF of each nested sheet (inches) into a folder: the sheet's outline on the SHEET layer, every cut with its arcs on the CUT layer, and each part's name on the TEXT layer.

## How to use it
1. Click {{ui:CUT > PROGRAM > EXPORT > Export Nest DXF}}, or right-click a sheet in the browser and pick **Export Nest DXF…** for that sheet alone.
2. Pick the folder.

Holes are written as circles and rounded outlines as polylines with their arcs.
