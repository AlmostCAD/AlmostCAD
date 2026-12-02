---
program: jdcad
area: DESIGN
kind: command
commands: [export.sketchDxf]
keywords: [save sketch as dxf, plasma dxf, laser dxf, cut file, flat dxf, dxf export]
related: [cad-insert-dxf, cad-fab-package]
order: 104
---
# Export Sketch as DXF

Export Sketch as DXF saves one sketch as a 2D .dxf file, in inches, for a plasma table or a laser.

## How to use it
1. Open the sketch to send, or finish it. If no sketch is open, the last sketch in the design is used.
2. Click **Export Sketch as DXF...**.
3. Pick a name and folder. The file name starts as the sketch name.
4. AlmostCAD says "Sketch DXF saved:" and the path.

If the design has no sketch, it says "No sketch to export".

## Tips
- Construction lines go on their own layer in the file.
- You can also right-click a sketch in the browser and pick **Save as DXF**.
- For flat patterns of sheet metal, see the Flat Pattern DXF in the File menu under **Export**.

## Where it is
{{ui:DESIGN › SOLID › EXPORT}} (open the menu under the group name) and {{ui:DESIGN › SKETCH › INSERT}}

{{show:export.sketchDxf}}
