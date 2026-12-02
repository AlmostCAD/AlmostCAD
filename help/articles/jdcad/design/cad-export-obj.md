---
program: jdcad
area: DESIGN
kind: command
commands: [export.obj]
keywords: [obj, wavefront, mesh, export obj, render program]
related: [cad-export-stl, cad-export-3mf]
order: 107
---
# Export OBJ

Export OBJ saves bodies as an OBJ mesh file, a group for each body named after it.

## How to use it
1. Click **Export OBJ...**. The **EXPORT OBJ** dialog opens.
2. Pick the bodies in **Bodies**, or pick none to send every body you can see.
3. Set **Units** and **Refinement** (as in [Export STL](cmd:export.stl)). The line at the bottom says how many triangles the file will hold.
4. Click **Save...**, pick a name and folder. AlmostCAD says "OBJ saved:" and the path.

## Tips
- An OBJ file carries no unit: it is written in **Millimeter** at first, the unit [Insert Mesh](cmd:insert.mesh) reads one in. Tell whoever gets it if you pick another.

## Where it is
{{ui:DESIGN › MESH › EXPORT}} (open the menu under the group name) · {{ui:DESIGN › SOLID › EXPORT}} · {{ui:DESIGN › UTILITIES › EXPORT}} · File menu › Export

{{show:export.obj}}
