---
program: jdcad
area: DESIGN
kind: command
commands: [export.3mf]
keywords: [3mf, 3d print, slicer, printer file, mesh, units, object names, components]
related: [cad-export-stl, cad-export-obj, cad-insert-mesh]
order: 106
---
# Export 3MF

Export 3MF saves bodies or components as a 3MF file for 3D printing. A 3MF keeps its unit and each object's name, so the printer's program shows the parts by name and at their size.

## How to use it
1. Click **Export 3MF...**. The **EXPORT 3MF** dialog opens.
2. Pick the bodies in **Bodies**, or pick none to send every body you can see.
3. Set the options. The line at the bottom says how many bodies and triangles the file will hold.
4. Click **Save...**, pick a name and folder. AlmostCAD says "3MF saved:" and the path.

## Options
- **Structure**: **One Object per Body**, or **Components as Objects** (the bodies of each component make one object named after the component).
- **Units**: **Millimeter** at first; the dialog keeps what you used last. The unit is written in the file.
- **Refinement**: **Coarse**, **Medium**, **Fine** or **Custom** (**Surface Deviation** and **Normal Deviation**), as in [Export STL](cmd:export.stl).

## Where it is
{{ui:DESIGN › MESH › EXPORT}} · {{ui:DESIGN › SOLID › EXPORT}} (open the menu under the group name) · {{ui:DESIGN › UTILITIES › EXPORT}} · File menu › Export

{{show:export.3mf}}
