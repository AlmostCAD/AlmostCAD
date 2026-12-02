---
program: jdcad
area: DRAWING
kind: command
commands: [dw.exportDxf]
keywords: [dxf, cad file, autocad, export sheet, send sheet, layers, dwg]
related: [cad-guide-drawing-export, cad-dw-exportpdf, cad-ref-file-formats]
order: 250
---
# Export Sheet DXF…

Export Sheet DXF… saves the sheet you have open as a DXF file, in paper inches, with layers.

## How to use it
1. Open the sheet you want.
2. Click **Export Sheet DXF…**.
3. Choose where to save it. The file name starts as "Drawing name - Sheet name.dxf".
4. A message shows "Drawing DXF saved:" and the path. If lines were cleaned up, the message says how many.

## What is in the file
- Sizes are in inches. The corner of the paper is 0,0 at the bottom left.
- Layers: BORDER, TITLE, HEADING, VISIBLE, HIDDEN (dashed), TANGENT, BEND (center line), HATCH, DIM, DIMTEXT, NOTES, NOTES_RED, BALLOONS, TABLES, MARKS and VIEWLABELS.
- Hatching is real lines, 45 degrees, 0.1 inch apart.
- Duplicate, overlapping and zero-length lines are cleaned up on the way out.

## What is left out
- The logo image.
- Line weights and bold type.
- Stacked fractions. In a DXF the text is one line: 10 11/16, 36 1/16in, Ø2 1/2.

## Tips
- It exports only the open sheet. Switch sheets and export again for the next one.
- Detail views keep only what is inside their circle.
- To cut a flat blank, send the flat pattern DXF from the sheet metal tools instead. See [exporting](help:cad-guide-files-insert-export).

## Where it is
{{ui:DRAWING › DRAWING › EXPORT}}

{{show:dw.exportDxf}}
