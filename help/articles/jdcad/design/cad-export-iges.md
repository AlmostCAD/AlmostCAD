---
program: jdcad
area: DESIGN
kind: command
commands: [export.iges]
keywords: [iges, igs, export iges, send to another cad program, surfaces, trimmed surfaces]
related: [cad-export-step, cad-export-brep, cad-insert-cad, cad-guide-other-cad]
order: 104
---
# Export IGES

Export IGES saves bodies as an IGES file (.igs) for programs that ask for IGES.

## How to use it
1. Pick the bodies to send. If you pick none, every body you can see is sent.
2. Click **Export IGES...** (open the menu under **EXPORT**).
3. Pick a name and folder. The file name starts as the design name.
4. AlmostCAD says "IGES saved:" and the path.

## What is in the file
- Each face of each body is a trimmed surface, in inches.
- Flat faces, holes, round faces and fillets are written exactly. Reading the file back in AlmostCAD gives the same faces and volume.
- Mesh bodies are left out (the message says how many). Send them with [Export STL](cmd:export.stl), [Export OBJ](cmd:export.obj) or [Export 3MF](cmd:export.3mf).

## Tips
- STEP keeps more (part names, assemblies): use [Export STEP](cmd:export.step) when the other program reads it.

## Where it is
{{ui:DESIGN › SOLID › EXPORT}} (open the menu under the group name) · {{ui:DESIGN › UTILITIES › EXPORT}} · File menu › Export

{{show:export.iges}}
