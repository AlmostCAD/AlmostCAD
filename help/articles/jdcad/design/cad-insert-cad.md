---
program: jdcad
area: DESIGN
kind: command
commands: [insert.cad]
keywords: [iges, igs, brep, step, stp, import cad file, other cad program, bring in a part, assembly, vendor model, surfaces]
related: [cad-insert-step, cad-insert-mesh, cad-export-iges, cad-guide-other-cad]
order: 102
---
# Insert CAD File

Insert CAD File brings a part or an assembly from another CAD program into the design: a STEP file (.step, .stp), an IGES file (.igs, .iges) or a BREP file (.brep, .brp).

## How to use it
1. Click **Insert CAD File...** (open the menu under **INSERT**).
2. Pick the file. The **INSERT CAD FILE** dialog opens and reads it.
3. The line under **Choose File...** says what the file holds: how many solids, or for an assembly how many parts, placed parts and components, and its size.
4. Set the options below, look at the preview, and click **OK**.

## Options
- **Choose File...**: pick another file.
- **Units** (IGES and BREP): the unit the file's numbers are in. An IGES file names its own unit, so **From File** is the first choice. A BREP file carries no unit: **Millimeter** is the default, and the unit you pick is kept for the next BREP.
- **Keep Assembly Structure** (a STEP assembly): each part and subassembly comes in as a component with its name and where the file places it. A part used four times is read once and placed four times. Turn it off to get plain bodies.

## What comes in
- Each solid is a body named after its part (or the file).
- IGES surfaces are sewn together. Where they close, you get a solid. If they do not close, the step turns yellow and says the surfaces came in as surfaces.
- Flat faces, holes and round faces come in as true planes, cylinders, cones and spheres, so holes are holes and Measure gives true sizes.
- A copy of the file is kept inside your .ac3d file.

## Edit it later
Double-click the step in the timeline to open the dialog again: change the units, turn the assembly structure on or off, or pick a newer copy of the file.

## Tips
- A file AlmostCAD cannot read says "Could not read" and why.
- A mesh (STL, OBJ, 3MF) goes in with [Insert Mesh](cmd:insert.mesh).
- You can also open the file by itself with **File › Open...**: it opens as a new design.

## Where it is
{{ui:DESIGN › SOLID › INSERT}} (open the menu under the group name) · {{ui:DESIGN › MESH › INSERT}} · {{ui:DESIGN › UTILITIES › IMPORT}} · File menu › Insert

{{show:insert.cad}}
