---
program: jdcad
area: DESIGN
kind: command
commands: [insert.dxf]
keywords: [import dxf, bring in dxf, dxf file, plasma file, cad file import, autocad drawing]
related: [cad-insert-step, cad-export-sketchdxf, cad-sketch-create]
order: 100
---
# Insert DXF

Insert DXF brings a .dxf file into the design as sketch lines.

## How to use it
1. If you want the lines in an existing sketch, open that sketch first. Otherwise you get a new sketch.
2. Click **Insert DXF...** and pick a .dxf file.
3. The lines are added. If you were in a sketch, they go in it. If not, a new sketch on the XY plane is made.

## Tips
- AlmostCAD reads the units written in the file, so an inch or millimeter drawing comes in the right size. If the file has no units written in it, it is read as inches. A millimeter drawing like that comes in too small, so set its units in the other program first.
- Lines on the ETCH, TEXT and bend layers become construction lines, so they do not make shapes.
- If the file has nothing AlmostCAD can read, it says "No geometry found in the DXF". If the file is broken, it says "Could not read DXF".
- To send a sketch out as a .dxf, use [Export Sketch as DXF](cmd:export.sketchDxf).

## Where it is
{{ui:DESIGN › SOLID › INSERT}} and {{ui:DESIGN › SKETCH › INSERT}}

{{show:insert.dxf}}
