---
program: jdcad
area: DESIGN
kind: command
commands: [export.brep]
keywords: [brep, brp, export brep, geometry kernel file]
related: [cad-export-iges, cad-export-step, cad-insert-cad]
order: 105
---
# Export BREP

Export BREP saves bodies as a BREP file (.brep), the geometry engine's own file kind.

## How to use it
1. Pick the bodies to send. If you pick none, every body you can see is sent.
2. Click **Export BREP...** (open the menu under **EXPORT**).
3. Pick a name and folder.
4. AlmostCAD says "BREP saved:" and the path.

## Tips
- A BREP file carries no unit. AlmostCAD writes it in millimeters, the unit BREP files are usually read in. [Insert CAD File](cmd:insert.cad) reads a BREP in millimeters unless you pick another unit.
- Mesh bodies are left out.

## Where it is
{{ui:DESIGN › SOLID › EXPORT}} (open the menu under the group name) · {{ui:DESIGN › UTILITIES › EXPORT}} · File menu › Export

{{show:export.brep}}
